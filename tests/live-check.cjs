/**
 * 线上验证：打开已发布的地址，确认
 *   1) 页面能开（不被白名单/Origin 拦住）
 *   2) 云 SDK 初始化成功
 *   3) 未登录时读不到任何数据（RLS 生效，不是前端遮挡）
 * 运行：node tests/live-check.cjs https://xxx/?sharecode=...
 */
'use strict';

const { spawn, execSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const URL_ARG = process.argv[2] || 'https://zhifan-kb-67938.app.workbuddy.host/';
const OUT = path.join(os.tmpdir(), 'kb-ui');
const PROFILE = path.join(os.tmpdir(), 'kb-live-profile');
const CANDIDATES = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe'
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findBrowser() {
  for (const p of CANDIDATES) if (fs.existsSync(p)) return p;
  return null;
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let id = 0;
    const pending = new Map();
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) {
        const { ok, fail } = pending.get(m.id);
        pending.delete(m.id);
        m.error ? fail(new Error(m.error.message)) : ok(m.result);
      }
    };
    ws.onerror = reject;
    ws.onopen = () => resolve({
      send: (method, params) => new Promise((ok, fail) => {
        const mid = ++id;
        pending.set(mid, { ok, fail });
        ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
      }),
      close: () => ws.close()
    });
  });
}

async function attach(port) {
  for (let i = 0; i < 80; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      const page = list.find((t) => t.type === 'page' && !/^devtools/.test(t.url));
      if (page) return page;
    } catch (e) { /* 等待 */ }
    await sleep(300);
  }
  throw new Error('连不上调试端口');
}

(async function main() {
  const browser = findBrowser();
  if (!browser) { console.error('找不到 Edge/Chrome'); process.exit(0); }
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });

  const port = 9700 + Math.floor(Math.random() * 200);
  const proc = spawn(browser, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--no-sandbox', '--hide-scrollbars',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + PROFILE,
    '--window-size=1440,1000',
    URL_ARG
  ], { stdio: 'ignore' });

  let c;
  let failed = 0;
  const say = (ok, msg) => {
    console.log('  ' + (ok ? 'PASS' : 'FAIL') + '  ' + msg);
    if (!ok) failed++;
  };

  try {
    const target = await attach(port);
    c = await connect(target.webSocketDebuggerUrl);
    await c.send('Runtime.enable');
    await c.send('Page.enable');
    await c.send('Page.navigate', { url: URL_ARG });

    const ev0 = async (expr) => {
      const r = await c.send('Runtime.evaluate', {
        expression: expr, returnByValue: true, awaitPromise: true
      });
      if (r.exceptionDetails) return null;
      return r.result.value;
    };

    // 等页面真正就绪，不能只看 <title>（title 是静态的，会瞬间命中）。
    // 站点带 sharecode 时会先 403 再跳转，页面可能经历一次重载：
    // 那一刻 window.KBCloud 可能短暂存在但 database 还没挂上，取到的是半成品。
    // 因此要求 database.from 真的可用，且连续两次检测稳定才算就绪。
    const isReady = () => '(function(){' +
      'var t=/知返/.test(document.title||"");' +
      'var c=window.KBCloud;' +
      'var db=!!(c && c.database && typeof c.database.from === "function");' +
      'var painted=document.querySelector(".gate-card")!==null || document.querySelector(".side")!==null;' +
      'return t && db && painted;' +
      '})()';
    let title = '';
    let ready = false;
    let stable = 0;
    for (let i = 0; i < 80; i++) {
      await sleep(300);
      title = (await ev0('document.title')) || '';
      if (await ev0(isReady())) {
        stable++;
        if (stable >= 2) { ready = true; break; }
      } else {
        stable = 0;
      }
    }
    if (!ready) {
      const where = await ev0('location.href');
      console.log('        未就绪，当前地址：' + where + '，title=' + title);
    }

    const ev = async (expr) => {
      const r = await c.send('Runtime.evaluate', {
        expression: expr, returnByValue: true, awaitPromise: true
      });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' +
        (r.exceptionDetails.exception && r.exceptionDetails.exception.description || ''));
      return r.result.value;
    };

    const title2 = await ev('document.title');
    say(/知返/.test(title2), '入口可打开，标题=' + title2);

    const sdkInfo = await ev('JSON.stringify({t: typeof window.KBCloud, keys: Object.keys(window.KBCloud || {}), err: window.KB_INIT_ERROR || null, g: typeof window.WorkBuddyCloud})');
    const sdk = JSON.parse(sdkInfo || '{}');
    say(sdk.t === 'object' || sdk.t === 'function', '云 SDK 初始化成功 ' + sdkInfo);

    const gate = await ev('document.querySelector(".gate-card") !== null');
    say(gate, '未登录时停在登录页（没有放行到应用壳）');
    say(!(await ev('document.querySelector(".side") !== null')), '未登录时看不到侧栏与任何数据');

    // 访问口令/身份由服务端判定：未登录直接查库，应被 RLS 过滤成空
    const leak = await ev(`(async function(){
      if (!window.KBCloud || !window.KBCloud.database) return { crashed: true };
      try {
        var r = await window.KBCloud.database.from('modules').select('*').limit(5);
        if (r.error) return { crashed: false, error: r.error.code || r.error.message, rows: 0 };
        return { crashed: false, error: null, rows: (r.data || []).length };
      } catch (e) { return { crashed: true, thrown: String(e.message || e) }; }
    })()`);
    say(!leak.crashed && (!!leak.error || leak.rows === 0),
      '未登录直接查库拿不到任何行（rows=' + leak.rows + (leak.error ? '，错误=' + leak.error : '') + '）');

    // 未登录写库必须被拒绝。注意：SDK 未初始化时抛的是 TypeError，
    // 那是"没连上"不是"被拒绝"，必须分开判定，否则是假阳性。
    const write = await ev(`(async function(){
      if (!window.KBCloud || !window.KBCloud.database) return { crashed: true };
      try {
        var r = await window.KBCloud.database.from('modules').insert({ name: 'PROBE-UNAUTH' }).select();
        return { crashed: false, error: r.error ? (r.error.code || r.error.message) : null, rows: (r.data || []).length };
      } catch (e) { return { crashed: true, thrown: String(e.message || e) }; }
    })()`);
    say(!write.crashed && (!!write.error || write.rows === 0),
      '未登录写库被拒绝 ' + JSON.stringify(write));

    const shot = await c.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, 'live-gate.png'), Buffer.from(shot.data, 'base64'));

    console.log('\n' + (failed ? failed + ' 项未通过' : '线上验证全部通过'));
    if (failed) process.exitCode = 1;
  } catch (e) {
    console.error('FAIL ' + e.message);
    process.exitCode = 1;
  } finally {
    if (c) { try { await c.send('Browser.close'); } catch (e) { /* ignore */ } }
    await sleep(400);
    try { proc.kill(); } catch (e) { /* ignore */ }
    try { execSync('taskkill /PID ' + proc.pid + ' /T /F', { stdio: 'ignore' }); } catch (e) { /* ignore */ }
    try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
})();
