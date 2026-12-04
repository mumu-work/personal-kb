/**
 * Supabase 链路冒烟：真实账号登录 -> 应用壳 -> 各表读取状态。
 *
 * 用法：node tests/sb-smoke.cjs <email> <password>
 * 密码只从命令行/环境变量传入，不写进仓库。
 * 跑前先在本地起静态服务：python -m http.server 8099
 */
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const URL_ = process.env.KB_URL || 'http://127.0.0.1:8099/index.html';
const OUT = path.join(os.tmpdir(), 'kb-sb');
const PROFILE = path.join(os.tmpdir(), 'kb-sb-profile');
fs.mkdirSync(OUT, { recursive: true });
const EMAIL = process.argv[2] || process.env.KB_EMAIL || '';
const PASS = process.argv[3] || process.env.KB_PASS || '';
const CANDIDATES = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe'
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let id = 0;
    const pending = new Map();
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.method === 'Runtime.exceptionThrown') { const d=m.params.exceptionDetails; console.log('EXCEPTION: '+((d.exception&&d.exception.description)||d.text||'').slice(0,400)); }
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') { console.log('CONSOLE_ERR: '+m.params.args.map(function(a){return a.value||a.description||'';}).join(' ').slice(0,300)); }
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

(async function main() {
  const browser = CANDIDATES.find((p) => fs.existsSync(p));
  if (!browser) { console.error('找不到浏览器'); process.exit(1); }
  if (!EMAIL || !PASS) { console.error('用法：node tests/sb-smoke.cjs <email> <password>'); process.exit(1); }
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const port = 9600 + Math.floor(Math.random() * 90);
  const proc = spawn(browser, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--no-sandbox', '--remote-debugging-port=' + port, '--user-data-dir=' + PROFILE,
    '--window-size=1280,900'
  ], { stdio: 'ignore' });
  let c;
  const say = (ok, msg) => console.log((ok ? 'PASS' : 'FAIL') + '  ' + msg);
  try {
    let page;
    for (let i = 0; i < 80 && !page; i++) {
      try {
        const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
        page = list.find((t) => t.type === 'page' && !/^devtools/.test(t.url));
      } catch (e) { /* wait */ }
      if (!page) await sleep(300);
    }
    c = await connect(page.webSocketDebuggerUrl);
    await c.send('Runtime.enable');
    await c.send('Page.enable');
    await c.send('Page.navigate', { url: URL_ });
    const ev = async (expr) => {
      const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) return { __err: (r.exceptionDetails.exception || {}).description || r.exceptionDetails.text };
      return r.result.value;
    };

    let gate = false;
    for (let i = 0; i < 120; i++) {
      await sleep(400);
      if (await ev('document.querySelector("#gate-signin") !== null')) { gate = true; break; }
    }
    say(gate, '登录门渲染（Supabase 版）');
    if (!gate) throw new Error('登录门没出来：' + JSON.stringify(await ev('document.body.innerText.slice(0,200)')));

    const sdk = await ev('JSON.stringify({backend:window.KB_BACKEND, hasAuth:!!(window.KBCloud&&window.KBCloud.auth), hasQ:!!window.KBQSupabase, hasRepo:!!window.KBRSB, err:window.KB_INIT_ERROR||null})');
    say(/supabase/.test(sdk) && /"hasAuth":true/.test(sdk), 'SDK 初始化 ' + sdk);

    await ev('document.querySelector("#gate-email").value=' + JSON.stringify(EMAIL));
    await ev('document.querySelector("#gate-pass").value=' + JSON.stringify(PASS));
    await ev('document.querySelector("#gate-signin").click()');

    let shell = false;
    for (let i = 0; i < 50; i++) {
      await sleep(400);
      if (await ev('document.querySelector(".side") !== null')) { shell = true; break; }
    }
    const shot1 = await c.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, 'after-login.png'), Buffer.from(shot1.data, 'base64'));

    if (!shell) {
      const err = await ev('(document.querySelector(".gate-err")||{}).textContent||""');
      say(false, '登录后没进应用壳。页面提示：' + err);
      const sess = await ev('(async function(){var g=await window.KBCloud.auth.getSession();return g&&g.data&&g.data.session?{uid:g.data.session.user&&g.data.session.user.id}:null;})()');
      console.log('  会话状态：' + JSON.stringify(sess));
      throw new Error('应用壳未渲染');
    }

    say(true, '邮箱+密码登录成功，进入应用壳');
    const info = await ev(`(function(){
      var cards = document.querySelectorAll('.card').length;
      var navs = document.querySelectorAll('.side .nav-item, .side nav a, .side nav button').length;
      var txt = (document.querySelector('#view')||{}).innerText || '';
      return { cards: cards, navs: navs, sample: txt.slice(0, 160).replace(/\\s+/g, ' ') };
    })()`);
    say(info.cards > 0, '首页模块卡 ' + info.cards + ' 个，文本：' + info.sample);

    const data = await ev(`(async function(){
      var q = window.KBQSupabase.createSupabaseQuery(window.KBCloud.auth, window.KB_CONFIG);
      var out = {};
      var tables = ['modules','nodes','blocks','relations','pending_items','config'];
      for (var i=0;i<tables.length;i++){
        try { var r = await q.select(tables[i], {limit:1}); out[tables[i]] = 'ok:'+r.length; }
        catch(e){ out[tables[i]] = 'ERR:'+(e.code||'')+' '+(e.message||'').slice(0,60); }
      }
      try { var s = await q.rpc('fn_stats', {}); out.fn_stats = 'ok:'+JSON.stringify(s).slice(0,80); }
      catch(e){ out.fn_stats = 'ERR:'+(e.message||'').slice(0,60); }
      return out;
    })()`);
    Object.keys(data).forEach(function (k) {
      console.log('   ' + (String(data[k]).indexOf('ERR') === 0 ? '✗' : '✓') + ' ' + k + ' -> ' + data[k]);
    });
  } catch (e) {
    console.error('ERR ' + e.message);
    process.exitCode = 1;
  } finally {
    try { if (c) c.close(); } catch (e) {}
    try { proc.kill(); } catch (e) {}
    await sleep(500);
    try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
  }
})();
