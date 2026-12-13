/* 批次一四四 线上实测（任务 7718830808655482131）：BUG-237 修复后线上复测
   L1 全新会话无深链基线：登录 → 60s 观察窗无自动跳转 #import/#snapshots、不卡锁页、userActed 保持 false
   L2 全新会话 #project-detail/<id> 深链：登录 → 60s 观察窗同上 + takeover 救回详情（BUG-226 防回归）
   跑法：node tools/live_smoke_b144.cjs */
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const SITE = 'https://mumu-work.github.io/personal-kb/';
const EMAIL = '2033855837@qq.com', PASS = 'mm2022';
const P_DEEP = '7c0f8ab8-e46a-409e-bbf9-e3285ac04faf'; /* 批次142 既有夹具【验收】批次89测试项目 */
const CHROME = process.env.SMOKE_CHROME || '/usr/bin/chromium-browser';
const out = [];
const ok = (n, c, d) => { out.push((c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 500) : '')); };
const wait = ms => new Promise(r => setTimeout(r, ms));

async function scenario(hash, label) {
  const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'] });
  const errs = [];
  try {
    const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
    p.on('pageerror', e => errs.push('pageerror:' + e.message));
    const wf = (fn, ms) => p.waitForFunction(fn, { timeout: ms || 60000, polling: 500 }).then(() => true).catch(() => false);
    await p.goto(SITE + (hash || ''), { waitUntil: 'domcontentloaded', timeout: 120000 });
    /* 锁屏就绪（模块链慢，等 ZF_API/ZF_MOD/登录框） */
    const gate = await wf(() => !!(window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput') && document.querySelector('#lockEmailInput').offsetParent), 240000);
    if (!gate) { ok(label + ' 锁屏就绪', false, 'gate timeout'); return { errs }; }
    /* 登录前基线 histLen */
    const hist0 = await p.evaluate(() => history.length);
    await p.type('#lockEmailInput', EMAIL); await p.type('#lockPasswordInput', PASS); await wait(300);
    await p.click('#unlockBtn');
    const unlocked = await wf(() => !document.body.classList.contains('zf-locked'), 120000);
    if (!unlocked) { ok(label + ' 解锁', false, 'unlock timeout'); return { errs }; }
    /* 60s 观察窗：每 5s 采样 hash/active/userActed（b139 就位后即读探针） */
    const samples = []; let b139seen = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      const s = await p.evaluate(() => ({
        hash: location.hash, histLen: history.length,
        lock: document.querySelector('#page-lock') && document.querySelector('#page-lock').classList.contains('active'),
        dash: document.querySelector('#page-dashboard') && document.querySelector('#page-dashboard').classList.contains('active'),
        detail: document.querySelector('#page-project-detail') && document.querySelector('#page-project-detail').classList.contains('active'),
        tk: (window.ZF_B139 && window.ZF_B139.probe) ? window.ZF_B139.probe().takeover : null
      })).catch(() => null);
      if (s) { samples.push(s); if (s.tk) b139seen = true; }
      await wait(5000);
    }
    const jumps = samples.filter(s => s.hash.indexOf('#import') === 0 || s.hash.indexOf('#snapshots') === 0);
    /* 首次采样落在解锁过渡窗（zf-locked 已摘、page-lock active 同帧未摘），不计卡锁；第 2 次起须全程无 lock active */
    const lockStuck = samples.slice(1).filter(s => s.lock);
    const uaTrue = samples.filter(s => s.tk && s.tk.userActed === true);
    const lastTk = (samples.filter(s => s.tk).pop() || {}).tk || null;
    const fin = samples[samples.length - 1] || {};
    return { errs, samples: samples.length, hist0, jumps: jumps.length, lockStuck: lockStuck.length,
      uaTrue: uaTrue.length, b139seen, lastTk, fin, histDelta: (fin.histLen || 0) - hist0 };
  } finally { await b.close().catch(() => {}); }
}

(async () => {
  /* L1 无深链基线 */
  const r1 = await scenario('', 'L1');
  ok('L1 无深链基线：60s 窗 12 采样无 #import/#snapshots 自动跳转 + 不卡锁页 + dashboard 终态',
    r1.samples >= 10 && r1.jumps === 0 && r1.lockStuck === 0 && r1.fin.dash === true,
    JSON.stringify({ samples: r1.samples, jumps: r1.jumps, lockStuck: r1.lockStuck, fin: r1.fin, histDelta: r1.histDelta }));
  ok('L1b userActed 保持 false（全程无人工操作，b139 就位后探针）',
    r1.b139seen && r1.uaTrue === 0 && !!(r1.lastTk && r1.lastTk.userActed === false),
    JSON.stringify({ b139seen: r1.b139seen, uaTrue: r1.uaTrue, lastTk: r1.lastTk }));

  /* L2 深链（独立 browser） */
  const r2 = await scenario('#project-detail/' + P_DEEP, 'L2');
  ok('L2 深链会话：60s 窗无 #import/#snapshots 自动跳转 + 不卡锁页',
    r2.samples >= 10 && r2.jumps === 0 && r2.lockStuck === 0,
    JSON.stringify({ samples: r2.samples, jumps: r2.jumps, lockStuck: r2.lockStuck, fin: r2.fin }));
  ok('L2b 深链终态详情页（takeover 救回，fired≥1）——BUG-226 防回归',
    r2.fin.detail === true && r2.fin.hash === '#project-detail/' + P_DEEP && !!(r2.lastTk && r2.lastTk.fired >= 1),
    JSON.stringify({ fin: r2.fin, lastTk: r2.lastTk }));
  ok('L2c userActed 保持 false（全程无人工操作）',
    r2.b139seen && r2.uaTrue === 0 && !!(r2.lastTk && r2.lastTk.userActed === false),
    JSON.stringify({ b139seen: r2.b139seen, uaTrue: r2.uaTrue, lastTk: r2.lastTk }));

  const allErrs = (r1.errs || []).concat(r2.errs || []);
  ok('L3 全程零 JS 异常', allErrs.length === 0, allErrs.join(' | '));
  console.log(out.join('\n'));
  const fails = out.filter(x => x.indexOf('FAIL') === 0).length;
  console.log(fails ? ('LIVE_SMOKE_FAIL ' + fails) : 'LIVE_SMOKE_PASS ' + out.length);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log(out.join('\n')); console.log('RUN_ABORT ' + (e && e.message)); process.exit(1); });
