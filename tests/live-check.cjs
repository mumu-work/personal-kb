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

    // 等页面真正就绪。带 sharecode 的入口会先 403 再跳转，而且可能在
    // 首屏渲染之后又重载一次；若此时执行断言，Runtime 上下文已销毁，
    // 得到的是 crashed:true 的假失败。因此要求连续多次检测都稳定。
    const isReady = () => '(function(){' +
      'var t=/知返/.test(document.title||"");' +
      'var c=window.KBCloud;' +
      'var db=!!(c && c.database && typeof c.database.from === "function");' +
      'var painted=document.querySelector(".gate-card")!==null || document.querySelector(".side")!==null;' +
      'return t && db && painted;' +
      '})()';
    const waitReady = async (minStable, maxTicks) => {
      let stable = 0;
      for (let i = 0; i < (maxTicks || 80); i++) {
        await sleep(300);
        if (await ev0(isReady())) {
          if (++stable >= (minStable || 4)) return true;
        } else {
          stable = 0;
        }
      }
      return false;
    };
    let readyNow = await waitReady(4, 120);
    if (!readyNow) {
      // 冷启动 / 首次 403 重定向慢：重新导航一次再等，
      // 避免把加载问题继续跑成一串假 FAIL（那会被误读成产品缺陷）。
      await c.send('Page.navigate', { url: URL_ARG });
      readyNow = await waitReady(4, 120);
    }
    if (!readyNow) {
      const where = await ev0('location.href');
      const t = await ev0('document.title');
      throw new Error('站点未就绪（等待超时），当前地址：' + where + '，title：' + t +
        '。这不是功能缺陷，请检查网络后重试。');
    }

    // 断言期间若页面又重载（上下文销毁 / KBCloud 短暂消失），自动等稳定后重试，
    // 避免把加载时序问题误报成产品缺陷。
    const ev = async (expr, tries) => {
      const max = tries || 3;
      for (let k = 0; k < max; k++) {
        const r = await c.send('Runtime.evaluate', {
          expression: expr, returnByValue: true, awaitPromise: true
        });
        const bad = !!r.exceptionDetails;
        const v = bad ? null : r.result.value;
        const crashed = v && typeof v === 'object' && v.crashed === true;
        if (!bad && !crashed) return v;
        if (k === max - 1) {
          if (bad) throw new Error(r.exceptionDetails.text + ' ' +
            (r.exceptionDetails.exception && r.exceptionDetails.exception.description || ''));
          return v;
        }
        await sleep(700);
        await waitReady(3, 60);
      }
    };

    const title2 = await ev('document.title');
    say(/知返/.test(title2), '入口可打开，标题=' + title2);

    const sdkInfo = await ev('JSON.stringify({t: typeof window.KBCloud, keys: Object.keys(window.KBCloud || {}), err: window.KB_INIT_ERROR || null, g: typeof window.WorkBuddyCloud})');
    const sdk = JSON.parse(sdkInfo || '{}');
    say(sdk.t === 'object' || sdk.t === 'function', '云 SDK 初始化成功 ' + sdkInfo);

    const gate = await ev('document.querySelector(".gate-card") !== null');
    say(gate, '未登录时停在登录页（没有放行到应用壳）');

    // 登录门必须是"邮箱 + 密码"，且不能再出现会开独立空身份的第三方入口。
    // 背景：WorkBuddy 账号登录会创建一个没有邮箱的新账号，用户进去看不到原有数据。
    const gateForm = await ev('JSON.stringify({pass:!!document.querySelector("#gate-pass"),email:!!document.querySelector("#gate-email"),signin:!!document.querySelector("#gate-signin"),oauth:!!document.querySelector("#gate-wb")})');
    const gf = JSON.parse(gateForm || '{}');
    say(gf.pass && gf.email && gf.signin && !gf.oauth,
      '登录门为邮箱+密码，且无第三方空账号入口 ' + gateForm);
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
