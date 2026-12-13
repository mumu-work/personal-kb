/* 批次二〇五s·二轮修复 线上验证（KM 二轮复验路径 + 可见性前置判据方法论）：
   KM 实测路径：干净重载 → 状态与快照 → 状态变更流水 → 全部事件：先量可见性 → 点「加载更早」→ 翻到底，计数与 REST 真值对账。
   可见性前置判据（KM 确立，本轮起执行）：断言按钮/续接区可用前必须量 getComputedStyle(display≠none)+渲染高度>0，
   再用真实 puppeteer click（对 display:none 元素抛错=天然可点击性判据）——evaluate 里 btn.click() 对隐藏元素照点不误（批205r 漏检教训）。
   R1 常速·状态流水：未就绪期零违规 + 可见性 + 真实点击 + 连翻到底（fullCount≥测前真值、计数「共 N 条（库内全量）」）；
   R2 常速·全部事件（本轮主修复视图）：可见性（allBar/按钮/续接区 display≠none 且 h>0）→ 真实点击 → 翻页途中计数「已加载 N 条」
      逐页刷新（N2>N1）→ 连翻到底 reachedEnd、「共 N 条（库内全量）」N=fullCount≥真值、原生200+续接=fullCount 交叉核对；
   R3 常速·状态流水复验（回归不破）；R4 慢节奏·状态流水（request interception 只延迟 supabase REST 6s）；R5 慢节奏·全部事件视图。
   真实站点 + 真实库，全程只读不造夹具；产库总量测前 REST count=exact 取真值（导航自写 node_open 会涨，用 ≥ 对账）。 */
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const fs = require('fs');
const https = require('https');
const out = [];
const ok = (n, c, d) => { const l = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(l); console.log(l); };
function restTotal(tok) {
  return new Promise((res, rej) => {
    const req = https.request({
      host: 'ikpksxfhngikgcnbqger.supabase.co', path: '/rest/v1/v_events?select=id&order=created_at.desc',
      headers: { apikey: 'sb_publishable_kYNu03t2Wl3QfAlh4YBLdA__MzyJ8u3', Authorization: 'Bearer ' + tok, Prefer: 'count=exact', 'Range-Unit': 'items', Range: '0-0' }
    }, (r) => { r.resume(); const cr = r.headers['content-range'] || ''; const m = cr.match(/\/(\d+)/); res(m ? +m[1] : -1); });
    req.on('error', rej); req.end();
  });
}
(async () => {
  const auth = JSON.parse(fs.readFileSync('/tmp/b205_auth.json', 'utf8'));
  const total0 = await restTotal(auth.access_token);
  console.log('  [info] 产库 v_events 测前总量=' + total0);
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'] });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const errs = [];
  const sec$ = '#page-snapshots [data-tab-panel-id="events"] > section';
  const SITE = 'https://mumu-work.github.io/personal-kb/';

  /* 可见性测量（KM 前置判据）：computed display/visibility + 渲染高度 */
  async function measureVis(p, tag) {
    return p.evaluate((sel) => {
      const meas = el => {
        if (!el) return null;
        const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
        return { display: cs.display, vis: cs.visibility, h: Math.round(r.height) };
      };
      const sec = document.querySelector(sel);
      return {
        bar: meas(sec && sec.querySelector('#zfB205AllBar')),
        btn: meas(sec && sec.querySelector('#zfB205AllBar [data-b205-more]')),
        more: meas(sec && sec.querySelector('#zfB205AllMore')),
        moreRows: sec ? sec.querySelectorAll('#zfB205AllMore .zfb205-row').length : -1
      };
    }, sec$).catch(() => null);
  }

  /* 一轮干净重载：slow=true 时只延迟 REST；view=all 时切全部事件视图。
     按钮出现后先量可见性（vis），再真实 p.click（不再 evaluate click）。 */
  async function round(tag, opts) {
    const p = await browser.newPage();
    await p.setViewport({ width: 1440, height: 900 });
    await p.setCacheEnabled(false); // 真·干净重载
    p.on('pageerror', e => errs.push(tag + ' pageerror:' + e.message));
    p.on('console', m => { if (m.type() === 'error' && m.text().indexOf('Failed to load resource') < 0) errs.push(tag + ' console:' + m.text()); });
    if (opts.slow) {
      /* 只延迟 REST 数据、不延迟脚本，人为放大竞态窗口（CDP 全网节流会延迟 43 个脚本更甚于 REST：R4 旧版教训） */
      await p.setRequestInterception(true);
      p.on('request', (req) => {
        if (req.url().indexOf('supabase.co') >= 0) setTimeout(() => req.continue().catch(() => { }), 6000);
        else req.continue().catch(() => { });
      });
    }
    await p.evaluateOnNewDocument((a) => {
      try { localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: a.access_token, refresh_token: a.refresh_token, expires_at: Date.now() + 86400000, user: a.user })); } catch (e) {}
    }, auth);
    await p.goto(SITE + '?v=' + Date.now() + '#snapshots', { waitUntil: 'domcontentloaded', timeout: 300000 });
    try { await p.waitForFunction(() => window.ZF_MOD && ZF_MOD.ready === true, { timeout: 240000 }); } catch (e) { out.push('WARN ' + tag + ' READY_TIMEOUT'); }
    await p.evaluate(() => { const b = document.querySelector('.subnav-btn[data-tab-target="events"]'); if (b) b.click(); });
    if (opts.view === 'all') {
      try { await p.waitForFunction(() => !!document.querySelector('#zfb75Sw button[data-v="all"]'), { timeout: 60000 }); } catch (e) { }
      await p.evaluate(() => { const b = document.querySelector('#zfb75Sw button[data-v="all"]'); if (b) b.click(); });
    }
    const barSel = opts.view === 'all' ? sec$ + ' #zfB205AllBar' : sec$ + ' #zfB205FlowBar';
    /* 轮询取证：按钮出现前，未就绪期绝不显示「已到最早记录」 */
    const r = { violations: 0, sawWait: false, buttonAt: -1, samples: 0, firstBarTxt: null };
    const t0 = Date.now();
    while (Date.now() - t0 < 45000) {
      const s = await p.evaluate((sel) => {
        if (!window.ZF_B205) return { btn: false, barTxt: null };
        const pr = window.ZF_B205.probe();
        const bar = document.querySelector(sel);
        return {
          btn: !!document.querySelector(sel + ' [data-b205-more]'),
          barTxt: bar ? (bar.textContent || '').trim() : null,
          ready: pr.ready, baseCount: pr.baseCount, atEnd: pr.atEnd, reachedEnd: pr.reachedEnd
        };
      }, barSel).catch(() => null);
      if (s) {
        r.samples++;
        if (r.firstBarTxt === null && s.barTxt) r.firstBarTxt = s.barTxt;
        if (s.barTxt && s.barTxt.indexOf('\u5df2\u5230\u6700\u65e9\u8bb0\u5f55') >= 0 && s.reachedEnd !== true) r.violations++;
        if (s.barTxt && s.barTxt.indexOf('\u6d41\u6c34\u52a0\u8f7d\u4e2d') >= 0) r.sawWait = true;
        if (s.btn) { r.buttonAt = Date.now() - t0; break; }
      }
      await sleep(700);
    }
    /* 先量可见性，再真实点击（puppeteer click 对 display:none 抛错=可点击性判据） */
    r.vis = null; r.clicked = false; r.clickErr = ''; r.prAfter = null;
    if (r.buttonAt >= 0) {
      if (opts.view === 'all') r.vis = await measureVis(p, tag);
      else r.vis = await p.evaluate((sel) => {
        const meas = el => { if (!el) return null; const cs = getComputedStyle(el); const rr = el.getBoundingClientRect(); return { display: cs.display, h: Math.round(rr.height) }; };
        const sec = document.querySelector(sel);
        return { bar: meas(sec && sec.querySelector('#zfB205FlowBar')), btn: meas(sec && sec.querySelector('#zfB205FlowBar [data-b205-more]')) };
      }, sec$).catch(() => null);
      try { await p.click(barSel + ' [data-b205-more]'); r.clicked = true; } catch (e) { r.clickErr = String(e && e.message || e); }
      try { await p.waitForFunction(() => window.ZF_B205 && window.ZF_B205.probe().fetches >= 1, { timeout: 30000 }); } catch (e) { }
      await sleep(600);
      r.prAfter = await p.evaluate(() => window.ZF_B205 ? window.ZF_B205.probe() : null);
    }
    return { p, r };
  }
  const visOk = v => !!(v && v.bar && v.btn && v.bar.display !== 'none' && v.bar.h > 0 && v.btn.display !== 'none' && v.btn.h > 0);
  const readCount = (p) => p.evaluate((sel) => {
    const c = document.querySelector(sel + ' #zfb75Count');
    const sec = document.querySelector(sel);
    return {
      count: c ? (c.textContent || '').trim() : null,
      allNativeRows: sec ? sec.querySelectorAll('#zfb75Rows .zfb75-row').length : -1,
      allMoreRows: sec ? sec.querySelectorAll('#zfB205AllMore .zfb205-row').length : -1
    };
  }, sec$);

  try {
    /* ========== R1 常速·状态变更流水：干净重载 → 可见性 → 真实点击 → 连翻到底 ========== */
    const { p: p1, r: r1 } = await round('R1', {});
    ok('R1a 常速重载·未就绪期零违规、按钮出现（' + r1.buttonAt + 'ms）、可见性(display≠none,h>0)、真实点击成功',
      !!(r1.violations === 0 && r1.buttonAt >= 0 && visOk(r1.vis) && r1.clicked), JSON.stringify({ violations: r1.violations, buttonAt: r1.buttonAt, vis: r1.vis, clicked: r1.clicked, clickErr: r1.clickErr }));
    let prEnd = null, barEnd = null;
    if (r1.clicked) {
      await p1.evaluate(async () => {
        if (!window.ZF_B205) return;
        for (let i = 0; i < 25; i++) { const more = await window.ZF_B205.loadOlder(); if (!more) break; }
      });
      try { await p1.waitForFunction(() => window.ZF_B205 && window.ZF_B205.probe().reachedEnd === true, { timeout: 60000 }); } catch (e) { }
      await sleep(800);
      prEnd = await p1.evaluate(() => window.ZF_B205 ? window.ZF_B205.probe() : null);
      barEnd = await p1.evaluate((sel) => { const b = document.querySelector(sel); return b ? (b.textContent || '').trim() : null; }, sec$ + ' #zfB205FlowBar');
    }
    ok('R1b 连翻到底：reachedEnd、fullCount≥测前真值（' + total0 + '）、「库内共 N 条」N=fullCount',
      !!(prEnd && prEnd.reachedEnd === true && prEnd.fullCount >= total0 &&
        barEnd && barEnd.indexOf('\u5e93\u5185\u5171 ' + prEnd.fullCount + ' \u6761') >= 0),
      JSON.stringify({ reachedEnd: prEnd && prEnd.reachedEnd, fullCount: prEnd && prEnd.fullCount, total0, barEnd }));
    await p1.close();

    /* ========== R2 常速·全部事件视图（KM 二轮主修复视图：可见性→真实点击→计数口径→翻到底对账） ========== */
    const { p: p2, r: r2 } = await round('R2', { view: 'all' });
    ok('R2a 全部视图可见性（KM 前置判据）：allBar/按钮/续接区 computed display≠none 且渲染高度>0、续接行>0',
      !!(visOk(r2.vis) && r2.vis && r2.vis.more && r2.vis.more.display !== 'none' && r2.vis.more.h > 0 && r2.vis.moreRows > 0),
      JSON.stringify(r2.vis));
    ok('R2b 真实点击「加载更早 200 条」成功（display:none 会抛错）：fetches≥1、fullCount>500',
      !!(r2.clicked && r2.prAfter && r2.prAfter.fetches >= 1 && r2.prAfter.fullCount > 500),
      JSON.stringify({ clicked: r2.clicked, clickErr: r2.clickErr, fetches: r2.prAfter && r2.prAfter.fetches, fullCount: r2.prAfter && r2.prAfter.fullCount }));
    /* 翻页途中计数新口径：「已加载 N1 条」；再翻一页「已加载 N2 条」N2>N1 */
    const c1 = await readCount(p2);
    const n1 = r2.prAfter ? r2.prAfter.fullCount : -1;
    ok('R2c 翻页途中计数新口径：#zfb75Count 显「已加载 ' + n1 + ' 条」（=fullCount，不停滞 500）',
      !!(c1.count && n1 > 0 && c1.count.indexOf('\u5df2\u52a0\u8f7d ' + n1 + ' \u6761') >= 0), JSON.stringify(c1));
    await p2.evaluate(async () => { if (window.ZF_B205) await window.ZF_B205.loadOlder(); });
    await sleep(700);
    const pr2b = await p2.evaluate(() => window.ZF_B205 ? window.ZF_B205.probe() : null);
    const c2 = await readCount(p2);
    const n2 = pr2b ? pr2b.fullCount : -1;
    ok('R2d 口径随翻页刷新：第二页后显「已加载 ' + n2 + ' 条」且 N2>N1（' + n1 + '→' + n2 + '）',
      !!(c2.count && n2 > n1 && c2.count.indexOf('\u5df2\u52a0\u8f7d ' + n2 + ' \u6761') >= 0), JSON.stringify({ n1, n2, c2 }));
    /* 连翻到底：计数与 REST 真值对账 + 行数交叉核对 */
    await p2.evaluate(async () => {
      if (!window.ZF_B205) return;
      for (let i = 0; i < 30; i++) { const more = await window.ZF_B205.loadOlder(); if (!more) break; }
    });
    try { await p2.waitForFunction(() => window.ZF_B205 && window.ZF_B205.probe().reachedEnd === true, { timeout: 90000 }); } catch (e) { }
    await sleep(900);
    const pr2End = await p2.evaluate(() => window.ZF_B205 ? window.ZF_B205.probe() : null);
    const cEnd = await readCount(p2);
    ok('R2e 翻到底：reachedEnd、「共 N 条（库内全量）」N=fullCount≥测前真值（' + total0 + '）、原生200+续接=fullCount',
      !!(pr2End && pr2End.reachedEnd === true && pr2End.fullCount >= total0 &&
        cEnd.count && cEnd.count.indexOf('\u5171 ' + pr2End.fullCount + ' \u6761\uff08\u5e93\u5185\u5168\u91cf\uff09') >= 0 &&
        cEnd.allNativeRows + cEnd.allMoreRows === pr2End.fullCount),
      JSON.stringify({ reachedEnd: pr2End && pr2End.reachedEnd, fullCount: pr2End && pr2End.fullCount, total0, cEnd }));
    await p2.close();

    /* ========== R3 常速·状态变更流水（复验，流水视图回归不破） ========== */
    const { p: p3, r: r3 } = await round('R3', {});
    ok('R3 常速重载·状态流水（复验）：未就绪期零违规、按钮出现（' + r3.buttonAt + 'ms）、可见性、真实点击 fetches≥1',
      !!(r3.violations === 0 && r3.buttonAt >= 0 && visOk(r3.vis) && r3.clicked && r3.prAfter && r3.prAfter.fetches >= 1),
      JSON.stringify({ violations: r3.violations, buttonAt: r3.buttonAt, clicked: r3.clicked, fetches: r3.prAfter && r3.prAfter.fetches }));
    await p3.close();

    /* ========== R4 慢节奏·状态变更流水（只延迟 REST 6s） ========== */
    const { p: p4, r: r4 } = await round('R4', { slow: true });
    ok('R4 慢节奏重载·状态流水：未就绪期零违规、见到「流水加载中…」、按钮出现（' + r4.buttonAt + 'ms）、可见性、真实点击 fetches≥1',
      !!(r4.violations === 0 && r4.buttonAt >= 0 && r4.sawWait && visOk(r4.vis) && r4.clicked && r4.prAfter && r4.prAfter.fetches >= 1),
      JSON.stringify({ violations: r4.violations, sawWait: r4.sawWait, buttonAt: r4.buttonAt, clicked: r4.clicked }));
    await p4.close();

    /* ========== R5 慢节奏·全部事件视图 ========== */
    const { p: p5, r: r5 } = await round('R5', { slow: true, view: 'all' });
    ok('R5 慢节奏重载·全部视图：未就绪期零违规、按钮出现（' + r5.buttonAt + 'ms）、可见性、真实点击 fetches≥1（sawWait=' + r5.sawWait + ' 观察项）',
      !!(r5.violations === 0 && r5.buttonAt >= 0 && visOk(r5.vis) && r5.vis.more && r5.vis.more.display !== 'none' && r5.clicked && r5.prAfter && r5.prAfter.fetches >= 1),
      JSON.stringify({ violations: r5.violations, sawWait: r5.sawWait, buttonAt: r5.buttonAt, vis: r5.vis, clicked: r5.clicked }));
    await p5.close();

    ok('L6 五轮累计零 JS 异常', errs.length === 0, errs.join(' | '));
  } catch (e) { ok('FATAL', false, e.message); }
  await browser.close();
  const fails = out.filter(l => l.indexOf('FAIL') === 0).length;
  console.log(fails === 0 ? 'LIVE_SMOKE_PASS' : 'LIVE_SMOKE_FAIL(' + fails + ')');
  process.exit(fails === 0 ? 0 : 1);
})();
