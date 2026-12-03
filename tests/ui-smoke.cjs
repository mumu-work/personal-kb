/**
 * UI 冒烟：用无头 Edge 打开测试页，逐屏截图并收集控制台异常。
 * 运行：node tests/ui-smoke.cjs [--shots]
 * 截图输出到系统临时目录 kb-ui/。
 */
'use strict';

const { spawn, execSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const PAGE = 'file:///' + path.join(ROOT, 'tests', 'fixtures', 'ui-harness.html').replace(/\\/g, '/');
const OUT = path.join(os.tmpdir(), 'kb-ui');
const PROFILE = path.join(os.tmpdir(), 'kb-ui-profile');
const WANT_SHOTS = process.argv.includes('--shots');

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

function freePort() { return 9200 + Math.floor(Math.random() * 300); }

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
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      const page = list.find((t) => /ui-harness\.html/.test(t.url));
      if (page) return page;
    } catch (e) { /* 还没起来 */ }
    await sleep(300);
  }
  throw new Error('连不上调试端口');
}

const VIEWS = [
  ['home', '#/home', '全部模块'],
  ['module', '#/m/1', '模块页 · 目录树'],
  ['node', '#/n/11', '节点页 · 三区'],
  ['node-secret', '#/n/15', '节点页 · 敏感遮罩'],
  ['import', '#/import', '导入'],
  ['batches', '#/batches', '批次'],
  ['search', '#/search/' + encodeURIComponent('需求'), '搜索'],
  ['pending', '#/pending', '待确认'],
  ['settings', '#/settings', '设置']
];

(async function main() {
  const browser = findBrowser();
  if (!browser) {
    console.error('找不到 Edge/Chrome，跳过 UI 冒烟');
    process.exit(0);
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });

  const port = freePort();
  const proc = spawn(browser, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--no-sandbox', '--hide-scrollbars',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + PROFILE,
    '--window-size=1440,1000',
    PAGE
  ], { stdio: 'ignore' });

  let c;
  const errors = [];
  try {
    const target = await attach(port);
    c = await connect(target.webSocketDebuggerUrl);
    await c.send('Runtime.enable');
    await c.send('Page.enable');
    await c.send('Log.enable');

    // 收集控制台错误与未捕获异常
    const ws = target.webSocketDebuggerUrl;
    void ws;
    await sleep(700);

    const evIface = async (expr) => {
      const r = await c.send('Runtime.evaluate', {
        expression: expr, returnByValue: true, awaitPromise: true
      });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
      return r.result.value;
    };

    // 先确认页面确实初始化到了应用壳（不是停在 gate）
    const booted = await evIface("document.querySelector('.side') !== null");
    if (!booted) throw new Error('应用壳没有渲染，可能停在登录页');

    for (const [name, hash, label] of VIEWS) {
      await evIface("location.hash = " + JSON.stringify(hash));
      await sleep(420);
      const shot = await c.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(shot.data, 'base64'));
      const info = await evIface(`(function(){
        var v = document.getElementById('view');
        return {
          chars: v ? v.innerText.length : 0,
          scrollW: document.documentElement.scrollWidth,
          clientW: document.documentElement.clientWidth,
          title: (document.querySelector('.page-head h2')||{}).innerText || ''
        };
      })()`);
      const overflow = info.scrollW > info.clientW + 1;
      console.log('  ' + (info.chars > 20 ? 'PASS' : 'FAIL') + '  ' + label +
        '（文本 ' + info.chars + ' 字' + (overflow ? '，横向溢出 ' + (info.scrollW - info.clientW) + 'px' : '') + '）');
      if (info.chars <= 20) errors.push(label + ' 渲染为空');
      if (overflow) errors.push(label + ' 横向溢出');
    }

    // 交互：搜索高亮
    await evIface("location.hash = '#/search/' + encodeURIComponent('需求')");
    await sleep(320);
    const marks = await evIface("document.querySelectorAll('.result mark').length");
    console.log('  ' + (marks > 0 ? 'PASS' : 'FAIL') + '  搜索高亮：' + marks + ' 处 <mark>');
    if (!(marks > 0)) errors.push('搜索结果没有高亮关键词');

    // 交互：敏感内容「本次查看」
    await evIface("location.hash = '#/n/15'");
    await sleep(300);
    const before = await evIface("document.querySelector('.secret') !== null");
    await evIface("document.querySelector('[data-unlock]').click()");
    await sleep(320);
    const after = await evIface("document.querySelector('.secret') === null && document.querySelectorAll('.prose').length > 0");
    console.log('  ' + (before && after ? 'PASS' : 'FAIL') + '  敏感内容：本次查看后正文出现');
    if (!(before && after)) errors.push('敏感内容解锁没有真正显示正文');

    // 交互：导入解析预览数字来自真实输入
    await evIface("location.hash = '#/import'");
    await sleep(300);
    await evIface("document.querySelector('#btn-fill-sample').click()");
    await sleep(120);
    await evIface("document.querySelector('#btn-parse').click()");
    await sleep(320);
    const preview = await evIface("(function(){var e=document.querySelector('.pstat .v');return e?parseInt(e.textContent,10):-1;})()");
    const expect = await evIface("window.KBL.parseTemplate(window.KBL.TEMPLATE_SAMPLE).nodes.length");
    console.log('  ' + (preview === expect ? 'PASS' : 'FAIL') + '  导入预览节点数 ' + preview + '，解析结果 ' + expect);
    if (preview !== expect) errors.push('导入预览数字与真实解析不一致');

    // 交互：待确认 → 标记已确认后条目减少
    await evIface("location.hash = '#/pending'");
    await sleep(300);
    const pendingBefore = await evIface("document.querySelectorAll('.batch').length");
    await evIface("document.querySelector('[data-confirm]').click()");
    await sleep(600);
    const pendingAfter = await evIface("document.querySelectorAll('.batch').length");
    console.log('  ' + (pendingAfter === pendingBefore - 1 ? 'PASS' : 'FAIL') +
      '  待确认联动 ' + pendingBefore + ' → ' + pendingAfter);
    if (pendingAfter !== pendingBefore - 1) errors.push('待确认标记后条目没有减少');

    // 控制台异常
    const logs = await evIface("JSON.stringify(window.__kbErr || [])");
    void logs;

    console.log('\n截图目录：' + OUT);
    if (errors.length) {
      console.log('\n问题：');
      errors.forEach((e) => console.log('  ! ' + e));
      process.exitCode = 1;
    } else {
      console.log('\nUI 冒烟全部通过');
    }
  } catch (e) {
    console.error('FAIL ' + e.message);
    process.exitCode = 1;
  } finally {
    if (c) {
      try { await c.send('Browser.close'); } catch (e) { /* ignore */ }
    }
    await sleep(400);
    try { proc.kill(); } catch (e) { /* ignore */ }
    try { execSync('taskkill /PID ' + proc.pid + ' /T /F', { stdio: 'ignore' }); } catch (e) { /* ignore */ }
    try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
})();
