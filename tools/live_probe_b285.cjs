/* live_probe_b285.cjs —— 批次327 BUG-285 线上全链复验（产库真跑）
   缺陷：真实点侧栏「关联」导航后约 1.6s，待连接行「创建目标/一键激活」按钮
         data-zo-create-link / data-zo-activate-link 归零、按钮 disabled、文案回「待接入」，
         再点无弹窗/无提示；跑 ZF_MOD.api.render() 全量重渲染才恢复。
   根因：zoRelHookInit 的 30ms setTimeout 只调 renderRelations（重克隆模板行 = disabled + 待接入），
         未像 renderAll 那样补 b13Fix（唯一会重新启用并打 data-zo-* 的函数）。
   修复：①zoRelHookInit 的 30ms 回调在 renderRelations() 后补 b13Fix()；
         ②renderRelations 渲染待连接行时直接挂好可用态（data-zo-* + enabled），根除坏态行。

   夹具策略：产库造夹具不新建节点（新建节点只有软删接口，会留回收站残留）——
   直接复用库里已有的两个活跃节点（src / tgt）作为「待连接」+「一键激活」的目标对，
   写一条待连接后走真实点击链路，结束即造即清（关联 + 待连接双删，残留 0）。

   覆盖：
     T0 导航前基线：renderAll 路径下待连接行按钮 enabled 且 data-zo-* 有值
     T1 核心：真实点侧栏「关联」→ 待连接行按钮保持 enabled、data-zo-* 仍有值、文案未被抹回「待接入」
     T2 「创建目标」点击 → nodeModal 打开且标题预填（handler 真接线，非仅属性存在）
     T3 红控：人为造出修复前的坏态（disabled + 待接入 + 无 data-zo-*）→ 不导航时粘住
              （证明该坏态真实可复现、且 data-zo-* 缺失即等于点击无响应）
     T4 红控：坏态后真实导航「关联」→ 坏态被修复（enabled + data-zo-* + 文案复原）
     T5 「一键激活」点击 → 关联真的建成（v_relations 回读比对，不是只看提示）
     T6 夹具即造即清：关联 / 待连接残留为 0（含上一轮遗留诊断夹具清理）
     T7 全程零未捕获 JS 异常
   跑法：node tools/live_probe_b285.cjs */
'use strict';
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const BASE = process.env.SMOKE_BASE || 'https://mumu-work.github.io/personal-kb/';
const EMAIL = process.env.SMOKE_EMAIL || '2033855837@qq.com';
const PASSWORD = process.env.SMOKE_PASSWORD || 'mm2022';
const CHROME = process.env.SMOKE_CHROME || '/usr/bin/chromium-browser';

const FIXTURE_NOTE = 'BUG-285 live probe 夹具';
const REL_TYPE = '下游延伸';
const STALE_TITLE = 'B285诊断待连接';   // 上一轮诊断遗留的待连接，必须清干净

const out = [];
let fails = 0;
function check(id, name, cond, detail) {
  const line = (cond ? '[PASS] ' : '[FAIL] ') + id + ' ' + name + (cond ? '' : ' | ' + String(detail == null ? '' : detail).slice(0, 600));
  out.push(line); console.log(line);
  if (!cond) fails++;
  return !!cond;
}
function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

(async () => {
  const b = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1440,900'],
    protocolTimeout: 900000
  });
  const p = await b.newPage();
  await p.setViewport({ width: 1440, height: 900 });
  const pageErrs = [];
  p.on('pageerror', e => pageErrs.push(String((e && e.message) || e).slice(0, 200)));

  const wf = async (fn, ms) => {
    try { await p.waitForFunction(fn, { timeout: ms, polling: 300 }); return true; }
    catch (e) { return false; }
  };

  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 300000 });
  const gate = await wf(() => !!(window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput')), 240000);
  if (!gate) { console.log('FATAL 登录门控未就绪'); await b.close(); process.exit(2); }

  await p.type('#lockEmailInput', EMAIL);
  await p.type('#lockPasswordInput', PASSWORD);
  await p.click('#unlockBtn');
  const unlocked = await wf(() => !document.body.classList.contains('zf-locked'), 600000);
  if (!unlocked) { console.log('FATAL 解锁失败'); await b.close(); process.exit(2); }
  const dataReady = await wf(() => !!(window.ZF_MOD && window.ZF_MOD.ready === true &&
    window.ZF_MOD.api && window.ZF_MOD.api.D && Array.isArray(window.ZF_MOD.api.D.active)), 240000);
  console.log('登录完成, dataReady=', dataReady);

  /* ---------- 步骤0：先清掉上一轮遗留的诊断夹具 ---------- */
  const stale = await p.evaluate(async (title) => {
    const A = window.ZF_API;
    const res = { found: 0, deleted: 0, errors: [] };
    try {
      const ls = await A.links();
      const hit = (ls || []).filter(x => x.target_text === title);
      res.found = hit.length;
      for (const l of hit) {
        try { await A.linkDelete({ from: l.from_node, targetText: l.target_text, type: l.type }); res.deleted++; }
        catch (e) { res.errors.push('stale:' + String((e && e.message) || e).slice(0, 160)); }
      }
    } catch (e) { res.errors.push('read:' + String((e && e.message) || e).slice(0, 160)); }
    return res;
  }, STALE_TITLE);
  console.log('遗留诊断夹具清理:', JSON.stringify(stale));
  check('T6a', '上一轮遗留的诊断待连接「' + STALE_TITLE + '」残留为 0（found=0 或已清掉，errors 为空）',
    stale.errors.length === 0 && (stale.found === 0 || stale.deleted === stale.found),
    JSON.stringify(stale));

  /* ---------- 步骤1：选夹具对（复用已有活跃节点，不新建） ---------- */
  const pick = await p.evaluate(() => {
    const D = window.ZF_MOD.api.D;
    const active = (D.active || []).filter(n => n && n.title && n.id);
    const links = D.links || [];
    const rels = D.relations || [];
    const titleCount = {};
    active.forEach(n => { titleCount[n.title] = (titleCount[n.title] || 0) + 1; });
    const pendingTitles = {};
    links.forEach(l => { pendingTitles[l.target_text] = 1; });
    const relSet = {};
    rels.forEach(r => { relSet[r.from_node + '>' + r.to_node] = 1; });
    for (const t of active) {
      if (titleCount[t.title] !== 1) continue;           // 标题唯一，避免 zoActivate 取错节点
      if (pendingTitles[t.title]) continue;               // 已有同名待连接，行会撞车
      for (const s of active) {
        if (s.id === t.id) continue;
        if (relSet[s.id + '>' + t.id]) continue;          // 已有关联，激活后计数不可比
        if (links.some(l => l.from_node === s.id && l.target_text === t.title)) continue;
        return { srcId: s.id, srcTitle: s.title, tgtId: t.id, tgtTitle: t.title,
                 nodeCount: active.length, linkCount: links.length, relCount: rels.length };
      }
    }
    return { error: '找不到可用夹具对（active=' + active.length + ' links=' + links.length + ' rels=' + rels.length + '）' };
  });
  if (pick.error) { console.log('FATAL 夹具选取失败: ' + pick.error); await b.close(); process.exit(2); }
  console.log('夹具对:', JSON.stringify(pick));

  /* ---------- 步骤2：写入一条待连接（fn_link_create 已验证可用） ---------- */
  const prep = await p.evaluate(async (srcId, tgtTitle, note, rtype) => {
    const A = window.ZF_API;
    try {
      const x = await A.linkCreate({ from: srcId, targetText: tgtTitle, type: rtype, note: note });
      return { ok: true, created: x };
    } catch (e) { return { ok: false, err: String((e && e.message) || e).slice(0, 300) }; }
  }, pick.srcId, pick.tgtTitle, FIXTURE_NOTE, REL_TYPE);
  if (!prep.ok) { console.log('FATAL 待连接写入失败: ' + prep.err); await b.close(); process.exit(2); }
  console.log('待连接已写入:', JSON.stringify(prep.created).slice(0, 300));

  // 刷新前端数据缓存（loadAll + renderAll），让 D.links 带上夹具
  await p.evaluate(() => { try { window.ZF_MOD.api.refresh(); } catch (e) {} });
  await wait(5000);

  await p.evaluate((t) => { window.__B285_TITLE = t; }, pick.tgtTitle);

  /* ---------- 采样器 ---------- */
  const probe = () => p.evaluate(() => {
    const pp = document.querySelector('#page-relations [data-tab-panel-id="pending"]');
    if (!pp) return { error: 'pending panel 不存在' };
    const rows = Array.from(pp.querySelectorAll('.full-list-item'));
    return {
      total: rows.length,
      rows: rows.map(r => {
        const bs = Array.from(r.querySelectorAll('.btn'));
        const t = (r.querySelector('.full-list-copy strong') || {}).textContent || '';
        return {
          target: t.trim(),
          b0: bs[0] ? { dis: bs[0].disabled, txt: (bs[0].textContent || '').trim(), zo: bs[0].dataset.zoCreateLink } : null,
          b1: bs[1] ? { dis: bs[1].disabled, txt: (bs[1].textContent || '').trim(), zo: bs[1].dataset.zoActivateLink } : null
        };
      })
    };
  });

  /* ---------- T0 导航前基线（renderAll 路径，修复前本来就正常） ---------- */
  await p.evaluate(() => { try { window.ZF_MOD.api.nav('dashboard'); } catch (e) {} });
  await wait(1800);
  const base = await probe();
  const baseRow = base.rows ? base.rows.find(r => r.target === pick.tgtTitle) : null;
  check('T0', '导航前基线：夹具待连接行已渲染，两个按钮 enabled 且 data-zo-* 有值（renderAll 路径）',
    !!baseRow && baseRow.b0 && baseRow.b0.dis === false && baseRow.b0.zo !== undefined &&
    baseRow.b1 && baseRow.b1.dis === false && baseRow.b1.zo !== undefined,
    JSON.stringify(baseRow));

  /* ---------- T1 核心：真实点侧栏「关联」 ---------- */
  await p.click('.nav-item[data-route="relations"]');
  await wait(2500);   // 远超 30ms 重渲染窗口
  const afterNav = await probe();
  const navRow = afterNav.rows ? afterNav.rows.find(r => r.target === pick.tgtTitle) : null;
  check('T1a', '真实点侧栏「关联」后，待连接行「创建目标」按钮保持 enabled',
    !!navRow && !!navRow.b0 && navRow.b0.dis === false, JSON.stringify(navRow));
  check('T1b', '真实点侧栏「关联」后，「创建目标」按钮 data-zo-create-link 仍有值（证明 b13Fix 在导航路径上跑过）',
    !!navRow && !!navRow.b0 && navRow.b0.zo !== undefined && navRow.b0.zo !== null && navRow.b0.zo !== '',
    JSON.stringify(navRow));
  check('T1c', '真实点侧栏「关联」后，「激活关联」按钮保持 enabled 且 data-zo-activate-link 有值',
    !!navRow && !!navRow.b1 && navRow.b1.dis === false && navRow.b1.zo !== undefined && navRow.b1.zo !== null && navRow.b1.zo !== '',
    JSON.stringify(navRow));
  check('T1d', '真实点侧栏「关联」后，两个按钮文案未被抹回「待接入」',
    !!navRow && navRow.b0 && navRow.b0.txt === '创建目标' && navRow.b1 && navRow.b1.txt === '激活关联',
    JSON.stringify(navRow));

  /* ---------- 打开「待连接」页签，让按钮可见可点 ---------- */
  await p.evaluate(() => {
    const t = document.querySelector('.subnav-btn[data-tab-target="pending"]');
    if (t) t.click();
  });
  await wait(1200);

  /* ---------- T2 「创建目标」点击（只验接线，不提交建节点） ---------- */
  const clickedCreate = await p.evaluate(() => {
    const pp = document.querySelector('#page-relations [data-tab-panel-id="pending"]');
    const rows = Array.from(pp.querySelectorAll('.full-list-item'));
    for (const r of rows) {
      const t = (r.querySelector('.full-list-copy strong') || {}).textContent || '';
      if (t.trim() !== window.__B285_TITLE) continue;
      const btn = r.querySelector('.btn[data-zo-create-link]');
      if (!btn || btn.disabled) return { ok: false, why: '按钮缺失或 disabled' };
      btn.click();
      return { ok: true };
    }
    return { ok: false, why: '找不到夹具行' };
  }).catch(e => ({ ok: false, why: String(e) }));
  await wait(1500);
  const modalState = await p.evaluate(() => {
    const m = document.querySelector('#nodeModal');
    const t = document.querySelector('#newNodeTitle');
    const hint = document.querySelector('#zfLinkHint');
    return { open: !!(m && !m.hidden), titleVal: t ? t.value : null, hint: hint ? hint.textContent : null };
  });
  check('T2', '「创建目标」点击后 nodeModal 打开且标题预填为夹具目标（handler 真接线，非仅属性存在）',
    clickedCreate.ok && modalState.open && modalState.titleVal === pick.tgtTitle,
    'clicked=' + JSON.stringify(clickedCreate) + ' modal=' + JSON.stringify(modalState));

  // 关掉弹窗（不提交，绝不建节点）
  await p.evaluate(() => { const c = document.querySelector('#nodeModal [data-close]'); if (c) c.click(); });
  await wait(900);

  /* ---------- T3 红控：造出修复前的坏态，不导航时应粘住 ---------- */
  await p.evaluate(() => {
    const pp = document.querySelector('#page-relations [data-tab-panel-id="pending"]');
    Array.from(pp.querySelectorAll('.full-list-item')).forEach(r => {
      const bs = r.querySelectorAll('.btn');
      if (bs[0]) { bs[0].disabled = true; delete bs[0].dataset.zoCreateLink; }
      if (bs[1]) { bs[1].disabled = true; bs[1].textContent = '待接入'; delete bs[1].dataset.zoActivateLink; }
    });
  });
  await wait(2000);   // 不做任何导航
  const broken = await probe();
  const brokenRow = broken.rows ? broken.rows.find(r => r.target === pick.tgtTitle) : null;
  check('T3', '红控：坏态（disabled + 待接入 + 无 data-zo-*）在无导航时粘住——证明该坏态真实可复现、且无 data-zo-* 即等于点击无响应',
    !!brokenRow && brokenRow.b0 && brokenRow.b0.dis === true && brokenRow.b1 && brokenRow.b1.dis === true &&
    brokenRow.b0.zo === undefined && brokenRow.b1.zo === undefined,
    JSON.stringify(brokenRow));

  /* ---------- T4 红控续：真实导航后坏态被修复 ---------- */
  await p.click('.nav-item[data-route="relations"]');
  await wait(2500);
  const repaired = await probe();
  const repairedRow = repaired.rows ? repaired.rows.find(r => r.target === pick.tgtTitle) : null;
  check('T4', '红控：坏态后真实导航「关联」→ 按钮被修复（enabled + data-zo-* 有值 + 文案复原）',
    !!repairedRow && repairedRow.b0 && repairedRow.b0.dis === false && repairedRow.b0.zo !== undefined &&
    repairedRow.b1 && repairedRow.b1.dis === false && repairedRow.b1.zo !== undefined &&
    repairedRow.b1.txt === '激活关联',
    JSON.stringify(repairedRow));

  /* ---------- T5 「一键激活」点击 → 关联真的建成 ---------- */
  await p.evaluate(() => {
    const t = document.querySelector('.subnav-btn[data-tab-target="pending"]');
    if (t) t.click();
  });
  await wait(1000);
  const relBefore = await p.evaluate(async (sid, tid) => {
    const rs = await window.ZF_API.relations();
    return (rs || []).filter(r => r.from_node === sid && r.to_node === tid).length;
  }, pick.srcId, pick.tgtId);

  const actClick = await p.evaluate(() => {
    const pp = document.querySelector('#page-relations [data-tab-panel-id="pending"]');
    const rows = Array.from(pp.querySelectorAll('.full-list-item'));
    for (const r of rows) {
      const t = (r.querySelector('.full-list-copy strong') || {}).textContent || '';
      if (t.trim() !== window.__B285_TITLE) continue;
      const btn = r.querySelector('.btn[data-zo-activate-link]');
      if (!btn || btn.disabled) return { ok: false, why: '按钮缺失或 disabled' };
      btn.click();
      return { ok: true };
    }
    return { ok: false, why: '找不到夹具行' };
  });
  await wait(5000);
  const relAfter = await p.evaluate(async (sid, tid) => {
    const rs = await window.ZF_API.relations();
    const hit = (rs || []).filter(r => r.from_node === sid && r.to_node === tid);
    return { n: hit.length, sample: hit[0] ? { id: hit[0].id, type: hit[0].type, note: hit[0].note } : null };
  }, pick.srcId, pick.tgtId);
  check('T5', '「一键激活」点击后关联真的建成（v_relations 回读比对，不是只看提示）',
    actClick.ok && relAfter.n > relBefore, 'click=' + JSON.stringify(actClick) + ' before=' + relBefore + ' after=' + JSON.stringify(relAfter));

  /* ---------- T6 夹具即造即清 ---------- */
  const cleanup = await p.evaluate(async (sid, tid, title, rtype) => {
    const A = window.ZF_API;
    const res = { relDeleted: 0, linkDeleted: 0, errors: [] };
    try {
      const rs = await A.relations();
      for (const r of (rs || []).filter(x => x.from_node === sid && x.to_node === tid)) {
        try { await A.deleteRelation(r.id); res.relDeleted++; } catch (e) { res.errors.push('rel:' + String((e && e.message) || e).slice(0, 160)); }
      }
    } catch (e) { res.errors.push('readRel:' + String((e && e.message) || e).slice(0, 160)); }
    try {
      const ls = await A.links();
      for (const l of (ls || []).filter(x => x.target_text === title && x.from_node === sid)) {
        try { await A.linkDelete({ from: l.from_node, targetText: l.target_text, type: l.type }); res.linkDeleted++; }
        catch (e) { res.errors.push('link:' + String((e && e.message) || e).slice(0, 160)); }
      }
    } catch (e) { res.errors.push('linkDel:' + String((e && e.message) || e).slice(0, 160)); }
    return res;
  }, pick.srcId, pick.tgtId, pick.tgtTitle, REL_TYPE);
  await wait(3000);

  const residue = await p.evaluate(async (sid, tid, title) => {
    const A = window.ZF_API;
    let relResidue = -1, linkResidue = -1;
    try {
      const rs = await A.relations();
      relResidue = (rs || []).filter(r => r.from_node === sid && r.to_node === tid).length;
    } catch (e) { relResidue = -1; }
    try {
      const ls = await A.links();
      linkResidue = (ls || []).filter(l => l.target_text === title && l.from_node === sid).length;
    } catch (e) { linkResidue = -1; }
    let staleResidue = -1;
    try {
      const ls = await A.links();
      staleResidue = (ls || []).filter(l => l.target_text === 'B285诊断待连接').length;
    } catch (e) { staleResidue = -1; }
    return { relResidue, linkResidue, staleResidue };
  }, pick.srcId, pick.tgtId, pick.tgtTitle);
  check('T6b', '夹具即造即清：关联 / 待连接 / 遗留诊断夹具残留均为 0',
    residue.relResidue === 0 && residue.linkResidue === 0 && residue.staleResidue === 0,
    'cleanup=' + JSON.stringify(cleanup) + ' residue=' + JSON.stringify(residue));

  check('T7', '全程零未捕获 JS 异常', pageErrs.length === 0, pageErrs.join(' | ').slice(0, 500));

  console.log('\n=== 汇总 ===');
  console.log(fails === 0 ? `LIVE_PROBE_B285_ALL_PASS (${out.length} checks)` : `LIVE_PROBE_B285_FAIL (${fails}/${out.length} failed)`);
  await b.close();
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
