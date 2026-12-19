#!/usr/bin/env node
/* restore_retrash_and_source_bar_check.cjs — 恢复后再删版本对齐（BUG-268）+ 资料库来源条（BUG-289）双模式自测
 * 环境：本地静态服 + 真实 Supabase + 真实 Chromium（原名 smoke_b384.cjs，批384 自测留档）
 *
 * [测什么] BUG-268：EXT 缓存 primed → 删（注入 rev 成功）→ 恢复（返回体零变化、不带 p_expect_rev）→ 零等待立即再删同一节点（fix=一次成功，pre=rev-conflict 字面复现）；附恢复后父子缓存 rev 与 REST 真值对齐（级联口径）。
 *           BUG-289：#zfB384SrcBar 统计拆分文案与 REST 真值一致、自动同步卡带来源 chip、来源筛选三态（附件同步/人工资料/全部）DOM 显隐正确。
 * [只读吗]｜[什么时候跑] 写入（建节点×3 / 资料×2，测后软删节点、解绑+删除资料并回读零残留）；节点恢复链（fn_node_restore / RESYNC_AFTER）、资料库来源条与来源筛选改动后，批次收工前手动跑 fix 模式。
 * [失败看哪里] QA_HANDBOOK §十四-17（双模式口径与判据）；缺陷表 BUG-268 / BUG-289；输出行 [FAIL] <ID> 后附证据摘要。
 *
 * 用法：FIX_ROOT=<仓库根> node tests/interactive/restore_retrash_and_source_bar_check.cjs fix   —— 修复树，期望 21 项全绿
 *       PRE_ROOT=<修复前树> node tests/interactive/restore_retrash_and_source_bar_check.cjs pre  —— 红控基线，期望 BUG-268 字面复现红 + BUG-289 无来源条红
 * 覆盖：
 *   BUG-268：EXT 缓存 primed → 删（注入 rev 成功）→ 恢复（返回体零变化/不带 p_expect_rev）
 *            → 零等待立即再删同一节点：fix=一次成功，pre=rev-conflict 字面复现；
 *            附带：恢复后父子节点缓存 rev 与 REST 真值对齐（级联口径）。
 *   BUG-289：#zfB384SrcBar 统计拆分文案与 REST 真值一致、自动同步卡带来源 chip、
 *            来源筛选三态（附件同步/人工资料/全部）DOM 显隐正确。
 * 夹具：B384 前缀节点×3（父/子/挂链）+资料×2（自动同步式样/人工式样），测后软删节点、
 *   解绑+删除资料（fn_material_delete 逐字确认），残留如实披露。
 * 溯源：原名 smoke_b384.cjs（批384 自测；云盘留档 19,788 B，file token DRNYbVt9po62osxRQU7c1hqGnNe）；
 *   批387 入库时按 tests 命名约定（文件名写「测什么」，缺陷号只作溯源）改名，脚本逻辑零改动（21 项 fix 断言不变）。
 */
'use strict';
const { execFile } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const MODE = process.argv[2] || 'fix';
const ROOT = MODE === 'fix' ? process.env.FIX_ROOT : process.env.PRE_ROOT;
const PORT = MODE === 'fix' ? 9951 : 9952;
const BASE = 'http://127.0.0.1:' + PORT + '/';
const EMAIL = '2033855837@qq.com';
const PASSWORD = 'mm2022';
const CHROME = '/usr/bin/chromium-browser';
const SUPA = 'https://ikpksxfhngikgcnbqger.supabase.co';
const ANON = 'sb_publishable_kYNu03t2Wl3QfAlh4YBLdA__MzyJ8u3';
const STAMP = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14);
const PT = 'B384' + MODE + '父-' + STAMP, CT = 'B384' + MODE + '子-' + STAMP, LT = 'B384' + MODE + '挂链-' + STAMP;
const MAT_AUTO = 'B384' + MODE + '自动同步资料-' + STAMP;
const MAT_MAN = 'B384' + MODE + '人工资料-' + STAMP;

const out = []; let fails = 0;
function ok(id, name, cond, detail) {
  const line = (cond ? '[PASS] ' : '[FAIL] ') + id + ' ' + name +
    (cond ? '' : ' | ' + String(detail == null ? '' : detail).slice(0, 500));
  out.push(line); console.log(line); if (!cond) fails++;
  return !!cond;
}
function info(s) { console.log('   ' + s); }

let TOKEN = null;
function curl(args) {
  return new Promise((resolve, reject) => {
    execFile('curl', ['-sS', '--noproxy', '*', '--max-time', '25'].concat(args),
      { maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) return reject(new Error('curl: ' + (stderr || err.message)));
        resolve(stdout);
      });
  });
}
async function grant() {
  const body = await curl(['-X', 'POST', SUPA + '/auth/v1/token?grant_type=password',
    '-H', 'apikey: ' + ANON, '-H', 'Content-Type: application/json',
    '-d', JSON.stringify({ email: EMAIL, password: PASSWORD })]);
  const j = JSON.parse(body);
  if (!j.access_token) throw new Error('auth 失败: ' + body.slice(0, 200));
  TOKEN = j.access_token;
}
async function rpc(fn, args) {
  const b = await curl(['-X', 'POST', SUPA + '/rest/v1/rpc/' + fn,
    '-H', 'apikey: ' + ANON, '-H', 'Authorization: Bearer ' + TOKEN,
    '-H', 'Content-Type: application/json', '-d', JSON.stringify(args || {})]);
  try { return JSON.parse(b); } catch (e) { return { __raw: b.slice(0, 400) }; }
}
async function rest(p2) {
  const b = await curl(['-H', 'apikey: ' + ANON, '-H', 'Authorization: Bearer ' + TOKEN,
    SUPA + '/rest/v1/' + p2]);
  try { return JSON.parse(b); } catch (e) { return { __parse_error: b.slice(0, 300) }; }
}
async function revOf(id) {
  const r = await rest('v_node_ext?select=id,rev&id=eq.' + id);
  return Array.isArray(r) && r[0] ? r[0].rev : null;
}

/* ---------- 静态服（进程内，退出即收） ---------- */
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.md': 'text/plain' };
function serve(root, port) {
  const srv = http.createServer((req, res) => {
    let p2 = decodeURIComponent(req.url.split('?')[0]);
    if (p2 === '/') p2 = '/index.html';
    const fp = path.join(root, path.normalize(p2).replace(/^([/\\])+/, ''));
    fs.readFile(fp, (err, data) => {
      if (err) { res.writeHead(404); res.end('nf'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
      res.end(data);
    });
  });
  return new Promise((resolve) => srv.listen(port, '127.0.0.1', () => resolve(srv)));
}

function loadPuppeteer() {
  const candidates = [
    '/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core',
    'puppeteer-core', 'puppeteer'
  ];
  for (const c of candidates) { try { return require(c); } catch (e) {} }
  throw new Error('puppeteer-core 不可用');
}

(async () => {
  if (!ROOT) { console.log('ABORT 需设 FIX_ROOT/PRE_ROOT'); process.exit(2); }
  const srv = await serve(ROOT, PORT);
  await grant();
  console.log('== smoke_b384 mode=' + MODE + ' root=' + ROOT + ' stamp=' + STAMP + ' ==');

  /* ---------- 夹具：父子节点 + 挂链节点 + 两条资料（自动同步式样/人工式样） ---------- */
  const mods = await rest('v_module_stats?select=module_id,name&limit=3');
  const MOD = Array.isArray(mods) && mods[0] && mods[0].module_id;
  if (!MOD) { console.log('ABORT 无模块'); process.exit(2); }
  const mkNode = async (title, parent) => {
    const r = await rpc('fn_node_create', { p_module: MOD, p_parent: parent || null, p_number: null, p_title: title, p_path: null, p_status: '未整理', p_mastery: '未学' });
    return r && (r.id || r.node_id || (r.node && r.node.id));
  };
  const PID = await mkNode(PT, null);
  const CID = await mkNode(CT, PID);
  const LID = await mkNode(LT, null);
  ok('PRE-NODES', '夹具节点×3（父/子/挂链）创建', !!(PID && CID && LID), JSON.stringify([PID, CID, LID]));
  if (!PID || !CID || !LID) { console.log('ABORT'); process.exit(2); }

  const am = await rpc('fn_material_add', {
    p_title: MAT_AUTO,
    p_body: '附件 ' + MAT_AUTO + '.png · 123 KB · image/png；由节点附件上传自动同步（附件登记成功后写入资料库）。',
    p_is_sensitive: false, p_type: 'image'
  });
  const AMID = am && (am.id || am.material_id || (am.material && am.material.id));
  const mm = await rpc('fn_material_add', { p_title: MAT_MAN, p_body: '人工录入的拆解资料正文（' + STAMP + '）。', p_is_sensitive: false, p_type: 'note' });
  const MMID = mm && (mm.id || mm.material_id || (mm.material && mm.material.id));
  ok('PRE-MATS', '夹具资料×2 创建（自动同步式样带固定短语 / 人工式样）', !!(AMID && MMID), JSON.stringify([am, mm]).slice(0, 300));
  const lk1 = await rpc('fn_material_link', { p_material: AMID, p_node: LID, p_relation: 'derived', p_note: '附件同步：' + MAT_AUTO });
  const lk2 = await rpc('fn_material_link', { p_material: MMID, p_node: LID, p_relation: 'derived', p_note: '人工拆解' });
  info('links: ' + JSON.stringify([lk1, lk2]).slice(0, 200));

  /* 期望统计（REST 真值，建夹具后口径） */
  const mats = await rest('v_materials?select=id,title,body,status&limit=500');
  const list = Array.isArray(mats) ? mats : [];
  const isAutoRow = (m) => /由节点附件上传自动同步/.test(m.body || '');
  const EXP = {
    total: list.length,
    auto: list.filter(isAutoRow).length,
    manual: list.filter(m => !isAutoRow(m)).length,
    splitN: list.filter(m => m.status === '已拆解').length,
    splitAuto: list.filter(m => m.status === '已拆解' && isAutoRow(m)).length,
    splitManual: list.filter(m => m.status === '已拆解' && !isAutoRow(m)).length
  };
  info('EXP=' + JSON.stringify(EXP));
  ok('PRE-STAT', '夹具资料落入「已拆解」拆分口径（自动+1、人工+1）',
    EXP.splitAuto >= 1 && EXP.splitManual >= 1, JSON.stringify(EXP));

  /* ---------- 浏览器 ---------- */
  const puppeteer = loadPuppeteer();
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new', protocolTimeout: 900000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process', '--disable-gpu']
  });
  const p = await browser.newPage();
  await p.setViewport({ width: 1440, height: 900 });
  const jsErrs = [];
  p.on('pageerror', e => jsErrs.push(String((e && e.message) || e)));
  const restorePayloads = [];
  p.on('request', rq => {
    if (/fn_node_restore/.test(rq.url())) {
      try { restorePayloads.push(JSON.parse(rq.postData() || '{}')); } catch (e) {}
    }
  });
  const wf = (fn, timeout, ...rest2) => p.waitForFunction.apply(p, [fn, { timeout }].concat(rest2)).then(() => true).catch(() => false);
  function measure(sel) {
    return p.evaluate(s => {
      const el = document.querySelector(s);
      if (!el) return null;
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return { x: r.x + r.width / 2, y: r.y + r.height / 2,
        visible: st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0 };
    }, sel);
  }

  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 240000 });
  const gate = await wf(() => !!(window.ZF_API && document.querySelector('#lockEmailInput')), 240000);
  if (gate) {
    const locked = await p.evaluate(() => document.body.classList.contains('zf-locked'));
    if (locked) {
      await p.type('#lockEmailInput', EMAIL);
      await p.type('#lockPasswordInput', PASSWORD);
      await p.click('#unlockBtn');
    }
  }
  const ready = await wf(() => !document.body.classList.contains('zf-locked'), 300000) &&
    await wf(() => !!(window.ZF_MOD && window.ZF_MOD.ready === true && window.ZF_MOD.api &&
      window.ZF_MOD.api.D && Array.isArray(window.ZF_MOD.api.D.modules)), 300000);
  ok('READY', '登录 + ZF_MOD.ready + 数据装载', ready);
  if (!ready) { await browser.close(); srv.close(); console.log('ABORT'); process.exit(2); }

  /* ---------- BUG-268：删→恢复→零等待再删 ---------- */
  const probe0 = await p.evaluate(() => ({
    hasTable: !!(window.ZF_B94 && window.ZF_B94.RESYNC_AFTER),
    restoreInAfter: !!(window.ZF_B94 && window.ZF_B94.RESYNC_AFTER && window.ZF_B94.RESYNC_AFTER.fn_node_restore),
    restoreInRev: !!(window.ZF_B94 && window.ZF_B94.REV_TABLE && window.ZF_B94.REV_TABLE.fn_node_restore)
  }));
  if (MODE === 'fix') {
    ok('T0-TABLE', '修复树：RESYNC_AFTER 注册 fn_node_restore 且 REV_TABLE 不含 restore（不注入）',
      probe0.hasTable && probe0.restoreInAfter && !probe0.restoreInRev, JSON.stringify(probe0));
  } else {
    ok('R0-TABLE', '红控：基线无 RESYNC_AFTER、REV_TABLE 不含 restore（修复前形态）',
      !probe0.hasTable && !probe0.restoreInRev, JSON.stringify(probe0));
  }

  const flow = await p.evaluate(async (pid, cid) => {
    const o = {};
    await window.ZF_MOD.u.extLoad(true);                 /* 缓存 primed（等价于 boot 后常态） */
    o.revPre = window.ZF_B94.revOf('node', pid);
    o.trash1 = await SB.rpc('fn_node_trash', { p_node: pid });
    o.revAfterTrash = window.ZF_B94.revOf('node', pid);
    o.restore = await SB.rpc('fn_node_restore', { p_node: pid });
    o.revAfterRestoreP = window.ZF_B94.revOf('node', pid);
    o.revAfterRestoreC = window.ZF_B94.revOf('node', cid);
    return o;
  }, PID, CID);
  /* 恢复后、再删前的 REST 真值（再删会再次进位 rev，必须在此刻采样） */
  const restRevP = await revOf(PID);
  const restRevC = await revOf(CID);
  const flow2 = await p.evaluate(async (pid) => {
    const o = {};
    try { o.trash2 = await SB.rpc('fn_node_trash', { p_node: pid }); }
    catch (e) { o.trash2err = { code: e.code || null, message: String(e.message || e), zfConflict: !!e.zfConflict }; }
    return o;
  }, PID);
  Object.assign(flow, flow2);
  info('flow=' + JSON.stringify(flow).slice(0, 600) + ' restRev P/C=' + restRevP + '/' + restRevC);

  ok('T1-PRIMED', 'EXT 缓存 primed：父节点 rev 可读（数值）', typeof flow.revPre === 'number', JSON.stringify(flow.revPre));
  ok('T2-TRASH1', '第一次删除成功（级联 trashed=2）', !!(flow.trash1 && flow.trash1.trashed === 2), JSON.stringify(flow.trash1).slice(0, 200));
  ok('T3-RESTORE-SHAPE', '恢复返回体零变化（restored=2 + revivedRelations 字段在）',
    !!(flow.restore && flow.restore.restored === 2 && flow.restore.revivedRelations !== undefined),
    JSON.stringify(flow.restore).slice(0, 200));
  ok('T4-NO-INJECT', '恢复请求未携带 p_expect_rev（签名无此参，注入即 PGRST202）',
    restorePayloads.length >= 1 && restorePayloads.every(pl => !('p_expect_rev' in pl)),
    JSON.stringify(restorePayloads).slice(0, 200));
  if (MODE === 'fix') {
    ok('T5-CACHE-ALIGN', '恢复后缓存 rev 与 REST 真值对齐（父+子级联）',
      flow.revAfterRestoreP === restRevP && flow.revAfterRestoreC === restRevC,
      JSON.stringify({ cacheP: flow.revAfterRestoreP, restP: restRevP, cacheC: flow.revAfterRestoreC, restC: restRevC }));
    ok('T6-RETRASH-OK', '验收核心：恢复后零等待立即再删同一节点一次成功（无版本冲突误报）',
      !!(flow.trash2 && flow.trash2.trashed === 2) && !flow.trash2err,
      JSON.stringify({ trash2: flow.trash2, err: flow.trash2err }).slice(0, 300));
  } else {
    ok('R1-LITERAL', '红控字面复现：恢复后立即再删报 rev-conflict「该内容已被另一处修改」',
      !!(flow.trash2err && flow.trash2err.code === 'rev-conflict' && flow.trash2err.message === '该内容已被另一处修改'),
      JSON.stringify({ trash2: flow.trash2, err: flow.trash2err }).slice(0, 300));
    ok('R1b-CACHE-STALE', '红控：恢复后缓存 rev 落后于 REST 真值（父）',
      typeof flow.revAfterRestoreP === 'number' && flow.revAfterRestoreP < restRevP,
      JSON.stringify({ cacheP: flow.revAfterRestoreP, restP: restRevP }));
  }

  /* ---------- BUG-289：来源标记 + 统计拆分 + 筛选 ---------- */
  await p.evaluate(() => { location.hash = '#inbox'; });
  await wf(() => {
    const pg = document.querySelector('#page-inbox');
    return !!(pg && pg.classList.contains('active'));
  }, 60000);
  const tabM = await measure('#resourceTabBtn');
  if (tabM && tabM.visible) await p.mouse.click(tabM.x, tabM.y);
  const rvShown = await wf(() => {
    const rv = document.querySelector('#resourceView');
    return !!(rv && !rv.hidden);
  }, 60000);
  ok('M0-OPEN', '资料库（resourceView）打开', rvShown);

  const bar = await p.evaluate((amid, mmid) => {
    const barEl = document.querySelector('#zfB384SrcBar');
    const cardOf = (mid) => {
      const cnt = document.querySelector('[data-zf-mat-count="' + mid + '"]');
      return cnt ? cnt.closest('.resource-card') : null;
    };
    const ac = cardOf(amid), mc = cardOf(mmid);
    return {
      barExists: !!barEl,
      barText: barEl ? barEl.textContent.replace(/\s+/g, ' ') : null,
      autoMarked: !!(ac && ac.querySelector('.zf384-src')),
      autoMarkText: ac && ac.querySelector('.zf384-src') ? ac.querySelector('.zf384-src').textContent : null,
      manMarked: !!(mc && mc.querySelector('.zf384-src')),
      b364Bar: !!document.querySelector('#zfB364TagBar')
    };
  }, AMID, MMID);
  info('bar=' + JSON.stringify(bar).slice(0, 500));

  if (MODE === 'fix') {
    ok('M1-BAR', '来源条存在且拆分统计与 REST 真值一致（已拆解 N＝人工 X · 附件同步 Y）',
      bar.barExists && bar.barText.indexOf('已拆解 ' + EXP.splitN + ' 条＝人工拆解 ' + EXP.splitManual + ' · 附件同步 ' + EXP.splitAuto) >= 0,
      JSON.stringify({ barText: bar.barText, EXP }));
    ok('M1b-CHIPS', '来源 chips 计数与 REST 真值一致（全部/人工资料/附件同步）',
      bar.barText.indexOf('全部 ' + EXP.total) >= 0 && bar.barText.indexOf('人工资料 ' + EXP.manual) >= 0 &&
      bar.barText.indexOf('附件同步 ' + EXP.auto) >= 0, JSON.stringify({ barText: bar.barText, EXP }));
    ok('M2-MARK', '自动同步卡带可见来源标记「附件自动同步」，人工卡不带',
      bar.autoMarked && bar.autoMarkText === '附件自动同步' && !bar.manMarked, JSON.stringify(bar));
    ok('M2b-COEXIST', '与 b364 标签条并存（两过滤层同屏）', bar.b364Bar);

    /* 筛选三态 */
    const clickChip = async (v) => {
      await p.evaluate((vv) => {
        const chip = document.querySelector('#zfB384SrcBar [data-b384-src="' + vv + '"]');
        if (chip) chip.click();
      }, v);
      await new Promise(r => setTimeout(r, 400));
    };
    const visState = () => p.evaluate((amid, mmid) => {
      const cardOf = (mid) => {
        const cnt = document.querySelector('[data-zf-mat-count="' + mid + '"]');
        return cnt ? cnt.closest('.resource-card') : null;
      };
      const st = (el) => {
        if (!el) return 'missing';
        if (el.hasAttribute('data-b384-hide')) return 'hidden';
        const cs = getComputedStyle(el);
        return cs.display === 'none' ? 'css-hidden' : 'visible';
      };
      return { auto: st(cardOf(amid)), man: st(cardOf(mmid)) };
    }, AMID, MMID);

    await clickChip('auto');
    const sAuto = await visState();
    ok('M3-FILTER-AUTO', '筛选「附件同步」：自动卡可见、人工卡被排除', sAuto.auto === 'visible' && sAuto.man === 'hidden', JSON.stringify(sAuto));
    await clickChip('manual');
    const sMan = await visState();
    ok('M4-FILTER-MANUAL', '筛选「人工资料」：人工卡可见、自动卡被排除', sMan.man === 'visible' && sMan.auto === 'hidden', JSON.stringify(sMan));
    await clickChip('');
    const sAll = await visState();
    ok('M5-FILTER-ALL', '回「全部」：两卡均可见', sAll.auto === 'visible' && sAll.man === 'visible', JSON.stringify(sAll));
  } else {
    ok('R2-NOBAR', '红控：基线无来源条 #zfB384SrcBar', !bar.barExists);
    ok('R3-NOMARK', '红控：基线自动同步卡无来源标记 .zf384-src', !bar.autoMarked);
  }

  const errs = jsErrs.filter(e => !/favicon|net::/i.test(e));
  ok('Z-JSERR', '全程零未捕获 JS 异常', errs.length === 0, errs.slice(0, 3).join(' | '));

  /* ---------- 清理 ---------- */
  await browser.close(); srv.close();
  const unlink1 = await rpc('fn_material_unlink', { p_material: AMID, p_node: LID });
  const unlink2 = await rpc('fn_material_unlink', { p_material: MMID, p_node: LID });
  const del1 = await rpc('fn_material_delete', { p_material: AMID, p_confirm: MAT_AUTO });
  const del2 = await rpc('fn_material_delete', { p_material: MMID, p_confirm: MAT_MAN });
  const restP2 = await revOf(PID);  /* 当前 rev（pre 红控下 trash2 未发生，需先读 rev） */
  /* 父/子节点终态：fix 已软删；pre 需补删一次 */
  if (MODE === 'pre') await rpc('fn_node_trash', { p_node: PID, p_expect_rev: restP2 });
  const restL = await revOf(LID);
  await rpc('fn_node_trash', { p_node: LID, p_expect_rev: restL });
  const matsAfter = await rest('v_materials?select=id,title&limit=500');
  const left = (Array.isArray(matsAfter) ? matsAfter : []).filter(m => /B384/.test(m.title || ''));
  ok('CLEAN', '资料夹具已解绑+删除，库内零 B384 资料残留',
    left.length === 0 && !(del1 && del1.deleted === false) && !(del2 && del2.deleted === false),
    JSON.stringify({ left, del1, del2, unlink1, unlink2 }).slice(0, 400));
  info('节点夹具（父 ' + PT + ' / 挂链 ' + LT + '）软删留回收站，30 天保留期，到期可 purge');

  console.log('== smoke_b384 mode=' + MODE + ' DONE fails=' + fails + ' ==');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
