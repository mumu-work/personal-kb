/* 批次二〇五·竞态修复 线上验证（KM 验收打回复验路径）：BUG-205 首屏竞态
   KM 复现路径：干净重载（多次，含慢节奏）→ 状态与快照 → 状态变更流水 → 连续翻页到底。
   五轮干净重载（每轮全新页面 + 禁缓存 + ?v=时间戳）：R1~R3 常速、R4~R5 慢节奏（request interception 只延迟 supabase REST 6s 模拟 KM 8 秒慢节奏——只延迟数据不延迟脚本，人为放大竞态窗口）。
   每轮轮询（700ms）取证：①「加载更早」按钮必须最终出现（≤45s）；②基窗未就绪期间操作条绝不显示「已到最早记录」
   （violation 判定：bar 含「已到最早记录」且 probe().reachedEnd!==true）。
   R1 连翻到底：reachedEnd、fullCount≥测前 REST 真值、「库内共 N 条」N=fullCount；
   R2/R5 覆盖全部事件视图（KM 实测同锁死：停留「库内最近 500 条」翻不动）；R2~R5 翻 1 页即可。
   真实站点 + 真实库，全程只读不造夹具；产库总量测前 REST count=exact 取真值（导航自写 node_open 会涨）。 */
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

  /* 一轮干净重载：slow=true 时 CDP 节流；view=all 时切全部事件视图
     返回 { violations, sawWait, buttonAt(ms, -1=未出现), clicked, prAfter } */
  async function round(tag, opts) {
    const p = await browser.newPage();
    await p.setViewport({ width: 1440, height: 900 });
    await p.setCacheEnabled(false); // 真·干净重载
    p.on('pageerror', e => errs.push(tag + ' pageerror:' + e.message));
    p.on('console', m => { if (m.type() === 'error' && m.text().indexOf('Failed to load resource') < 0) errs.push(tag + ' console:' + m.text()); });
    if (opts.slow) {
      /* KM「8 秒慢节奏」= 用户先于数据到达页面——只延迟 REST 数据、不延迟脚本，人为放大竞态窗口
         （CDP 全网节流会延迟 43 个脚本更甚于 REST，数据反而先就绪、窗口反转：R4 实测教训） */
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
    /* 翻页 */
    r.clicked = false; r.prAfter = null;
    if (r.buttonAt >= 0) {
      r.clicked = await p.evaluate((sel) => {
        const b = document.querySelector(sel + ' [data-b205-more]');
        if (b) { b.click(); return true; } return false;
      }, barSel);
      try { await p.waitForFunction(() => window.ZF_B205 && window.ZF_B205.probe().fetches >= 1, { timeout: 30000 }); } catch (e) { }
      await sleep(600);
      r.prAfter = await p.evaluate(() => window.ZF_B205 ? window.ZF_B205.probe() : null);
    }
    return { p, r };
  }

  try {
    /* ========== R1 常速·状态变更流水：干净重载 → 按钮出现 → 连翻到底 ========== */
    const { p: p1, r: r1 } = await round('R1', {});
    ok('R1a 常速重载·未就绪期零违规（无「已到最早记录」假文案）且按钮出现（' + r1.buttonAt + 'ms）',
      r1.violations === 0 && r1.buttonAt >= 0, JSON.stringify(r1));
    let prEnd = null, barEnd = null;
    if (r1.buttonAt >= 0) {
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
        barEnd && barEnd.indexOf('库内共 ' + prEnd.fullCount + ' 条') >= 0),
      JSON.stringify({ reachedEnd: prEnd && prEnd.reachedEnd, fullCount: prEnd && prEnd.fullCount, total0, barEnd }));
    await p1.close();

    /* ========== R2 常速·全部事件视图（KM 实测同锁死视图） ========== */
    const { p: p2, r: r2 } = await round('R2', { view: 'all' });
    ok('R2 常速重载·全部视图：未就绪期零违规、按钮出现（' + r2.buttonAt + 'ms）、翻页 fetches≥1 且 fullCount>500',
      !!(r2.violations === 0 && r2.buttonAt >= 0 && r2.prAfter && r2.prAfter.fetches >= 1 && r2.prAfter.fullCount > 500),
      JSON.stringify(r2));
    await p2.close();

    /* ========== R3 常速·状态变更流水（第二次干净重载，竞态概率复验） ========== */
    const { p: p3, r: r3 } = await round('R3', {});
    ok('R3 常速重载·状态流水（复验）：未就绪期零违规、按钮出现（' + r3.buttonAt + 'ms）、翻页 fetches≥1',
      !!(r3.violations === 0 && r3.buttonAt >= 0 && r3.prAfter && r3.prAfter.fetches >= 1),
      JSON.stringify(r3));
    await p3.close();

    /* ========== R4 慢节奏·状态变更流水（CDP 节流 2500ms，模拟 KM 8 秒慢节奏） ========== */
    const { p: p4, r: r4 } = await round('R4', { slow: true });
    ok('R4 慢节奏重载·状态流水：未就绪期零违规、见到「流水加载中…」等待文案、按钮出现（' + r4.buttonAt + 'ms）、翻页 fetches≥1',
      !!(r4.violations === 0 && r4.buttonAt >= 0 && r4.sawWait && r4.prAfter && r4.prAfter.fetches >= 1),
      JSON.stringify(r4));
    await p4.close();

    /* ========== R5 慢节奏·全部事件视图 ========== */
    const { p: p5, r: r5 } = await round('R5', { slow: true, view: 'all' });
    ok('R5 慢节奏重载·全部视图：未就绪期零违规、按钮出现（' + r5.buttonAt + 'ms）、翻页 fetches≥1（sawWait=' + r5.sawWait + ' 观察项：allBar 注入依赖原生 paintAll 调用时机）',
      !!(r5.violations === 0 && r5.buttonAt >= 0 && r5.prAfter && r5.prAfter.fetches >= 1),
      JSON.stringify(r5));
    await p5.close();

    ok('L6 五轮累计零 JS 异常', errs.length === 0, errs.join(' | '));
  } catch (e) { ok('FATAL', false, e.message); }
  await browser.close();
  const fails = out.filter(l => l.indexOf('FAIL') === 0).length;
  console.log(fails === 0 ? 'LIVE_SMOKE_PASS' : 'LIVE_SMOKE_FAIL(' + fails + ')');
  process.exit(fails === 0 ? 0 : 1);
})();
