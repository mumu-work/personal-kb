/* [测什么] 批345 双缺陷复验：BUG-290（M4-F13-① 跨端建链后「↩ 被引用」组免刷新自动出现，
 *          双页面双写路：界面「建立关联」+ 页内 RPC 直写，两条都要求对端 ≤12s 内自出现）+
 *          BUG-291（M4-F13-③ 未连接提及页签按验收收口：disabled + 「即将支持」+ 真实点击无反应不注入面板）；
 *          附带核对批342 次发现：界面建链目标精确命中存疑（目标=批次追溯链路 应生成正式关联而非待连接）。
 * [只读吗] 写入：建/删夹具关联（note 前缀 B345-夹具）各 ≤2 条，收尾经 finally 全量清退（含 UI 探针可能产生的待连接）。
 *          跑前自清同前缀历史孤儿夹具，幂等可重跑。
 * [失败看哪里] 缺陷表 BUG-290 / BUG-291；DEV_HANDBOOK 批次345 锚节；mod-b290.js / mod-it04.js 头注。
 * 跑法：node tools/live_check_b345.cjs            （线上）
 *       SMOKE_BASE=http://127.0.0.1:9977/ node tools/live_check_b345.cjs   （本地 serve dist）
 * 环境变量同 tests/smoke（SMOKE_BASE / SMOKE_EMAIL / SMOKE_PASSWORD / SMOKE_CHROME）。 */
'use strict';

function loadPuppeteer() {
  const candidates = [
    '/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core',
    'puppeteer-core',
    'puppeteer'
  ];
  for (const c of candidates) { try { return require(c); } catch (e) { /* try next */ } }
  throw new Error('puppeteer-core 不可用');
}

const BASE = process.env.SMOKE_BASE || 'https://mumu-work.github.io/personal-kb/';
const EMAIL = process.env.SMOKE_EMAIL || '2033855837@qq.com';
const PASSWORD = process.env.SMOKE_PASSWORD || 'mm2022';
const CHROME = process.env.SMOKE_CHROME || '/usr/bin/chromium-browser';
const MARK = 'B345-夹具-';
const N31 = 'b1b2c3d4-0001-4000-8000-000000000302'; /* 3.1 节拍与瓶颈工序 */
const N41 = 'b1b2c3d4-0001-4000-8000-000000000402'; /* 4.1 批次追溯链路 */

let fails = 0;
function check(id, name, cond, detail) {
  console.log((cond ? '[PASS] ' : '[FAIL] ') + id + ' ' + name + (cond ? '' : ' | ' + String(detail == null ? '' : detail).slice(0, 400)));
  if (!cond) fails++;
  return !!cond;
}

async function wf(p, fn, ms) {
  try { await p.waitForFunction(fn, { timeout: ms, polling: 500 }); return true; }
  catch (e) { return false; }
}

/* 真实坐标点击前：先量计算样式 + 渲染高度 + 视口内盒（KM 可见性前置判据） */
async function visPre(p, sel) {
  return p.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return { found: false };
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      found: true, display: cs.display, pointerEvents: cs.pointerEvents,
      disabled: !!el.disabled, w: r.width, h: r.height,
      cx: r.left + r.width / 2, cy: r.top + r.height / 2,
      inViewport: r.width > 0 && r.height > 0 && r.top >= 0 && r.left >= 0 &&
        r.bottom <= (window.innerHeight || 0) && r.right <= (window.innerWidth || 0),
      text: (el.textContent || '').trim()
    };
  }, sel);
}
async function realClick(p, sel) {
  const v = await visPre(p, sel);
  if (!v.found || !v.inViewport) return { clicked: false, vis: v };
  const hit = await p.evaluate((x, y) => {
    const el = document.elementFromPoint(x, y);
    return el ? (el.tagName + (el.id ? '#' + el.id : '') + '>' + (el.textContent || '').trim().slice(0, 30)) : 'null';
  }, v.cx, v.cy);
  await p.mouse.click(v.cx, v.cy);
  return { clicked: true, vis: v, preHit: hit };
}

async function login(p) {
  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const gate = await wf(p, () => !!(window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput')), 240000);
  if (!gate) return false;
  await p.type('#lockEmailInput', EMAIL);
  await p.type('#lockPasswordInput', PASSWORD);
  await p.click('#unlockBtn');
  const unlocked = await wf(p, () => !document.body.classList.contains('zf-locked'), 600000);
  if (!unlocked) return false;
  return wf(p, () => !!(window.ZF_MOD && window.ZF_MOD.ready === true && window.ZF_MOD.api &&
    window.ZF_MOD.api.D && window.ZF_MOD.api.D.stats != null), 240000);
}

(async () => {
  const puppeteer = loadPuppeteer();
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'],
    protocolTimeout: 900000
  });

  const pA = await browser.newPage();
  await pA.setViewport({ width: 1440, height: 900 });
  const pageErrs = [];
  pA.on('pageerror', e => pageErrs.push('A:' + String((e && e.message) || e)));

  const t0 = Date.now();
  const loginOk = await login(pA);
  check('T0', '页面 A 登录并就绪（zf-locked 解除 + ZF_MOD.ready + D.stats 装载）', loginOk, 'loginOk=' + loginOk);
  if (!loginOk) { console.log('LIVE_CHECK_B345_FAILS: login'); await browser.close(); process.exit(1); }

  /* ---- 夹具自清（历史孤儿：note 以 B345-夹具- 开头的关联 / 目标为批次追溯链路的 B345 待连接） ---- */
  await pA.evaluate(async (MARK, N31) => {
    try {
      const rels = await window.ZF_API.relations();
      for (const r of (rels || [])) {
        if (String(r.note || '').indexOf(MARK) === 0) {
          try { await window.ZF_API.deleteRelation(r.id); } catch (e) {}
        }
      }
      const links = await window.ZF_API.links();
      for (const l of (links || [])) {
        if (String(l.note || '').indexOf(MARK) === 0) {
          try { await window.ZF_API.linkDelete({ from: l.from_node, targetText: l.target_text, type: l.type }); } catch (e) {}
        }
      }
    } catch (e) {}
  }, MARK, N31);

  /* ---- 页面 B（同浏览器上下文、同会话）：取数节点 4.1，停在关系页 ---- */
  const pB = await browser.newPage();
  await pB.setViewport({ width: 1440, height: 900 });
  pB.on('pageerror', e => pageErrs.push('B:' + String((e && e.message) || e)));
  await pB.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const bReady = await wf(pB, () => !!(window.ZF_MOD && window.ZF_MOD.ready === true && window.ZF_MOD.api &&
    window.ZF_MOD.api.D && window.ZF_MOD.api.D.stats != null), 300000);
  check('T1', '页面 B 同会话免登就绪（ZF_MOD.ready + D.stats）', bReady, 'bReady=' + bReady);

  /* A 取数节点 3.1、B 取数节点 4.1，双双停在关系页 */
  async function openRelations(p, nid) {
    await p.evaluate(async (id) => {
      const A = window.ZF_MOD.api;
      A.openNode(id);
      A.nav('relations');
    }, nid);
    return wf(p, () => {
      const g = document.querySelector('#zfRelInbound');
      return !!(g && document.querySelector('#page-relations') &&
        document.querySelector('#page-relations').classList.contains('active'));
    }, 60000);
  }
  const aRel = await openRelations(pA, N31);
  const bRel = await openRelations(pB, N41);
  check('T2', '双端就位：A=3.1 关系页 / B=4.1 关系页（#zfRelInbound 在场且页面激活）', aRel && bRel, 'aRel=' + aRel + ' bRel=' + bRel);

  const bCountBefore = await pB.evaluate(() => {
    const g = document.querySelector('#zfRelInbound');
    const sm = g && g.querySelector('.relation-group-head small');
    return sm ? sm.textContent.trim() : null;
  });

  /* ================= BUG-291：未连接提及页签验收口径 ================= */
  const tabVis = await visPre(pA, '#zfTabUnconnected');
  check('T3', 'BUG-291 页签存在且禁用（disabled=true，标「即将支持」）',
    tabVis.found && tabVis.disabled === true && tabVis.text.indexOf('即将支持') >= 0,
    JSON.stringify(tabVis));
  const panelBefore = await pA.evaluate(() => !!document.getElementById('zfIt04Panel'));
  let clickRes = { clicked: false };
  if (tabVis.found && tabVis.inViewport) clickRes = await realClick(pA, '#zfTabUnconnected');
  await new Promise(r => setTimeout(r, 1200));
  const after = await pA.evaluate(() => ({
    panel: !!document.getElementById('zfIt04Panel'),
    active: (document.getElementById('zfTabUnconnected') || {}).className || '',
    disabled: !!(document.getElementById('zfTabUnconnected') || {}).disabled,
    text: ((document.getElementById('zfTabUnconnected') || {}).textContent || '').trim()
  }));
  check('T4', 'BUG-291 真实点击后无反应：无 it04 候选面板注入、页签未激活、保持禁用',
    clickRes.clicked && !panelBefore && !after.panel && after.active.indexOf('active') < 0 &&
    after.disabled === true && after.text.indexOf('即将支持') >= 0,
    JSON.stringify({ clicked: clickRes.clicked, preHit: clickRes.preHit, panelBefore, after }));

  /* ================= BUG-290 写路①：界面「建立关联」（兼核批342 次发现） ================= */
  const modalOpened = await pA.evaluate(async () => {
    const btn = document.querySelector('[data-open="relationModal"]');
    if (!btn) return false;
    btn.click();
    await new Promise(r => setTimeout(r, 300));
    const m = document.getElementById('relationModal');
    return !!(m && !m.hidden);
  });
  check('T5', '界面探针：建立关联弹窗可打开', modalOpened, 'modalOpened=' + modalOpened);

  let uiOutcome = 'unknown';
  if (modalOpened) {
    await pA.evaluate(() => {
      const m = document.getElementById('relationModal');
      const selOf = (labelText) => {
        const lb = Array.prototype.slice.call(m.querySelectorAll('label.field')).filter(l => {
          const sp = l.querySelector('span');
          return sp && sp.textContent.replace(/\s/g, '').indexOf(labelText) === 0;
        })[0];
        return lb ? lb.querySelector('select') : null;
      };
      const tt = selOf('目标类型');
      if (tt) { tt.value = '跨模块节点'; tt.dispatchEvent(new Event('change', { bubbles: true })); }
      const ty = m.querySelector('#relationType');
      if (ty) { ty.value = '跨模块协同'; ty.dispatchEvent(new Event('change', { bubbles: true })); }
      m.querySelector('#relationTarget').value = '批次追溯链路';
    });
    await pA.evaluate((note) => {
      document.querySelector('#relationModal #relationDesc').value = note;
    }, MARK + 'UI-' + t0);
    /* 真实坐标点保存：弹窗高于视口时先把按钮滚进视口（KM 可见性前置：量→滚→再量→点） */
    await pA.evaluate(() => {
      const b = document.querySelector('#saveRelationBtn');
      if (b) b.scrollIntoView({ block: 'center', inline: 'center' });
    });
    await new Promise(r => setTimeout(r, 300));
    const sv = await visPre(pA, '#saveRelationBtn');
    if (sv.found && sv.inViewport) await pA.mouse.click(sv.cx, sv.cy);
    else uiOutcome = 'saveBtn-not-in-viewport:' + JSON.stringify(sv);
    /* 观察 8s：toast / 弹窗关闭 / 可能的去重三选弹窗 */
    let dupHandled = false;
    for (let i = 0; i < 16; i++) {
      await new Promise(r => setTimeout(r, 500));
      const st = await pA.evaluate(() => {
        const m = document.getElementById('relationModal');
        const dup = document.querySelector('[data-zf23-dup="create"]');
        const toasts = Array.prototype.slice.call(document.querySelectorAll('.toast, [class*="toast"]'))
          .map(t => (t.textContent || '').trim()).filter(Boolean);
        return { modalOpen: !!(m && !m.hidden), dup: !!dup, toasts };
      });
      if (st.dup && !dupHandled) {
        dupHandled = true;
        await pA.evaluate(() => { document.querySelector('[data-zf23-dup="create"]').click(); });
        continue;
      }
      if (!st.modalOpen || st.toasts.length) {
        uiOutcome = JSON.stringify({ modalOpen: st.modalOpen, toasts: st.toasts, dupHandled });
        break;
      }
    }
    /* 落库口径核对：正式关联 or 待连接 */
    const dbChk = await pA.evaluate(async (MARK) => {
      const rels = await window.ZF_API.relations();
      const links = await window.ZF_API.links();
      return {
        rel: (rels || []).filter(r => String(r.note || '').indexOf(MARK + 'UI-') === 0)
          .map(r => ({ id: r.id, from: r.from_node, to: r.to_node, type: r.type })),
        link: (links || []).filter(l => String(l.note || '').indexOf(MARK + 'UI-') === 0)
          .map(l => ({ from: l.from_node, target: l.target_text, type: l.type }))
      };
    }, MARK);
    check('T6', '批342 次发现核对：目标精确命中（批次追溯链路）应生成正式关联而非待连接',
      dbChk.rel.length === 1 && dbChk.link.length === 0,
      JSON.stringify({ uiOutcome, dbChk }));

    /* 对端免刷新出现（BUG-290 写路①）：B 页零重载轮询被引用组文本 */
    const bSawUI2 = await (async () => {
      const deadline = Date.now() + 12000;
      while (Date.now() < deadline) {
        const hit = await pB.evaluate((marker) => {
          const g = document.querySelector('#zfRelInbound');
          return !!(g && (g.textContent || '').indexOf(marker) >= 0);
        }, MARK + 'UI-' + t0);
        if (hit) return true;
        await new Promise(r => setTimeout(r, 500));
      }
      return false;
    })();
    check('T7', 'BUG-290 写路①：A 端界面建链 → B 端被引用组免刷新自动出现（≤12s，页面零重载）',
      bSawUI2, 'bSawUI2=' + bSawUI2 + ' bCountBefore=' + bCountBefore);
  }

  /* ================= BUG-290 写路②：页内 RPC 直写（模拟 REST/他端） ================= */
  const rpcRes = await pA.evaluate(async (MARK, t0, N31, N41) => {
    try {
      const r = await window.ZF_API.createRelation({
        from: N41, to: N31, type: '上游依赖', note: MARK + 'RPC-' + t0
      });
      return { ok: true, id: r && r.id, duplicate: r && r.duplicate === true };
    } catch (e) { return { ok: false, err: String((e && e.message) || e) }; }
  }, MARK, t0, N31, N41);
  check('T8', '写路②夹具建立：RPC 建链 4.1 → 3.1（上游依赖）', rpcRes.ok, JSON.stringify(rpcRes));

  const aSawRPC = await (async () => {
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      const hit = await pA.evaluate((marker) => {
        const g = document.querySelector('#zfRelInbound');
        return !!(g && (g.textContent || '').indexOf(marker) >= 0);
      }, MARK + 'RPC-' + t0);
      if (hit) return true;
      await new Promise(r => setTimeout(r, 500));
    }
    return false;
  })();
  check('T9', 'BUG-290 写路②：RPC 建链 → A 端被引用组免刷新自动出现（≤12s，页面零重载）',
    aSawRPC, 'aSawRPC=' + aSawRPC);

  /* B 端反向同样应看到出边（同一份 v_relations 签名） */
  const bSawRPC = await (async () => {
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      const hit = await pB.evaluate((marker) => {
        const root = document.querySelector('#page-relations');
        return !!(root && (root.textContent || '').indexOf(marker) >= 0);
      }, MARK + 'RPC-' + t0);
      if (hit) return true;
      await new Promise(r => setTimeout(r, 500));
    }
    return false;
  })();
  check('T10', 'BUG-290 写路②对侧：B 端关系页（4.1 出边分组）同拍出现该条', bSawRPC, 'bSawRPC=' + bSawRPC);

  /* ---- 收尾：夹具全量清退（含 UI 探针可能产生的待连接） ---- */
  const cleaned = await pA.evaluate(async (MARK) => {
    const out = { relDel: 0, linkDel: 0, errs: [] };
    try {
      const rels = await window.ZF_API.relations();
      for (const r of (rels || [])) {
        if (String(r.note || '').indexOf(MARK) === 0) {
          try { await window.ZF_API.deleteRelation(r.id); out.relDel++; }
          catch (e) { out.errs.push('rel:' + String((e && e.message) || e)); }
        }
      }
      const links = await window.ZF_API.links();
      for (const l of (links || [])) {
        if (String(l.note || '').indexOf(MARK) === 0) {
          try { await window.ZF_API.linkDelete({ from: l.from_node, targetText: l.target_text, type: l.type }); out.linkDel++; }
          catch (e) { out.errs.push('link:' + String((e && e.message) || e)); }
        }
      }
    } catch (e) { out.errs.push('outer:' + String((e && e.message) || e)); }
    return out;
  }, MARK);
  /* 清退后回读库面无残留 */
  const residue = await pA.evaluate(async (MARK) => {
    const rels = await window.ZF_API.relations();
    const links = await window.ZF_API.links();
    return {
      rel: (rels || []).filter(r => String(r.note || '').indexOf(MARK) === 0).length,
      link: (links || []).filter(l => String(l.note || '').indexOf(MARK) === 0).length
    };
  }, MARK);
  check('T11', '夹具清退：库面 B345- 前缀零残留（rel=0 link=0）',
    residue.rel === 0 && residue.link === 0, JSON.stringify({ cleaned, residue }));

  check('T12', '全程零未捕获 JS 异常（双页 pageerror=0）', pageErrs.length === 0, pageErrs.join(' | ').slice(0, 400));

  await browser.close();
  console.log(fails === 0 ? 'LIVE_CHECK_B345_PASS (12 checks)' : ('LIVE_CHECK_B345_FAILS: ' + fails + '/12'));
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('LIVE_CHECK_B345_ERROR', e); process.exit(2); });
