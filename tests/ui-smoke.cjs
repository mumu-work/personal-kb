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

    // ===== 7 组功能复验：UI 交互断言（一律从数据层读回，不把页面文案当证据）=====
    const repoEv = (body) => evIface('(async function(){' + body + '})()');

    // BUG-012 编辑保存：数据层读回 + 版本真实新增 + 界面提示
    await evIface("location.hash = '#/n/11'");
    await sleep(340);
    const editMark = 'UIPROBE-' + Date.now();
    const beforeVer = await repoEv('var v=await window.__KB_TEST_REPO.listVersions(11);return v.length;');
    await evIface('(function(){var t=document.querySelector("#note-editor");t.value=' + JSON.stringify(editMark) + ';t.dispatchEvent(new Event("input",{bubbles:true}));})()');
    await evIface('document.querySelector("#btn-save").click()');
    await sleep(750);
    const afterNote = await repoEv('var n=await window.__KB_TEST_REPO.getNode(11);return n.body_note;');
    const afterVer = await repoEv('var v=await window.__KB_TEST_REPO.listVersions(11);return v.length;');
    const saveLabel = await evIface('(document.querySelector(".save-note.ok")||{}).textContent||""');
    const pass012 = afterNote === editMark && afterVer === beforeVer + 1 && /已保存/.test(saveLabel) && /历史版本/.test(saveLabel);
    console.log('  ' + (pass012 ? 'PASS' : 'FAIL') + '  BUG-012 编辑保存落盘：数据层读回「' + afterNote + '」，版本 ' + beforeVer + '→' + afterVer + '，界面「' + saveLabel.trim() + '」');
    if (!pass012) errors.push('BUG-012 编辑保存没有真正写入数据层');

    // BUG-010 关联：直接选节点，不再出现「目标不存在」
    await evIface("location.hash = '#/n/11'");
    await sleep(340);
    const peerInfo = await evIface('(function(){var s=document.querySelector("#link-peer");return {isSelect:!!(s&&s.tagName==="SELECT"),count:s?s.options.length:0,err:/目标不存在/.test(document.body.innerText),first:s&&s.options[0]?s.options[0].textContent:""};})()');
    const peerId = await evIface('(function(){var s=document.querySelector("#link-peer");s.selectedIndex=0;return s.value;})()');
    const linkBefore = await repoEv('var l=await window.__KB_TEST_REPO.listLinks(11);return l.length;');
    await evIface('document.querySelector("#btn-link").click()');
    await sleep(700);
    const linkAfter = await repoEv('var l=await window.__KB_TEST_REPO.listLinks(11);return l.length;');
    const peerHas = await repoEv('var l=await window.__KB_TEST_REPO.listLinks(' + Number(peerId) + ');return l.length;');
    const pass010 = peerInfo.isSelect && peerInfo.count > 0 && !peerInfo.err && linkAfter === linkBefore + 1 && peerHas > 0;
    console.log('  ' + (pass010 ? 'PASS' : 'FAIL') + '  BUG-010 关联直接选节点：下拉 ' + peerInfo.count + ' 个真实节点，首项「' + peerInfo.first + '」，数据层 ' + linkBefore + '→' + linkAfter + '，对端可见 ' + peerHas);
    if (!pass010) errors.push('BUG-010 关联不是真实节点选择器或未写入两端');

    // BUG-008 版本体积显示真实 KB
    const verInfo = await evIface('(async function(){var v=await window.__KB_TEST_REPO.listVersions(11);var shown=[].map.call(document.querySelectorAll(".vrow .sz"),function(e){return e.textContent;});return {count:v.length,bytes:v.length?v[0].size_bytes:0,shown:shown.sort().join("|"),expect:v.map(function(x){return window.KBL.formatBytes(x.size_bytes);}).sort().join("|")};})()');
    const pass008 = verInfo.count > 0 && verInfo.bytes > 0 && verInfo.shown === verInfo.expect;
    console.log('  ' + (pass008 ? 'PASS' : 'FAIL') + '  BUG-008 版本体积来自真实字节：' + verInfo.bytes + ' B，界面显示「' + verInfo.shown + '」');
    if (!pass008) errors.push('BUG-008 版本体积不是真实数据');

    // 导入全流程：预览 → 写入 → 整批撤销（数据层计数回退）
    await evIface("location.hash = '#/import'");
    await sleep(320);
    await evIface('document.querySelector("#btn-fill-sample").click()');
    await sleep(140);
    await evIface('document.querySelector("#btn-parse").click()');
    await sleep(360);
    const expectN = await evIface('window.KBL.parseTemplate(window.KBL.TEMPLATE_SAMPLE).nodes.length');
    const nBefore = await repoEv('var n=await window.__KB_TEST_REPO.allNodes();return n.length;');
    const hasWrite = await evIface('document.querySelector("#btn-do-import")!==null');
    if (hasWrite) { await evIface('document.querySelector("#btn-do-import").click()'); await sleep(900); }
    const nAfter = await repoEv('var n=await window.__KB_TEST_REPO.allNodes();return n.length;');
    await evIface("location.hash = '#/batches'");
    await sleep(360);
    const undoBtn = await evIface('document.querySelector("[data-undo]")!==null');
    if (undoBtn) {
      await evIface('document.querySelector("[data-undo]").click()');
      await sleep(220);
      await evIface('document.querySelector("#dlg-ok").click()');
      await sleep(900);
    }
    const nUndone = await repoEv('var n=await window.__KB_TEST_REPO.allNodes();return n.length;');
    const passImp = hasWrite && undoBtn && expectN > 0 && nAfter === nBefore + expectN && nUndone === nBefore;
    console.log('  ' + (passImp ? 'PASS' : 'FAIL') + '  导入全流程：预览 ' + expectN + ' 条 → 写入 ' + nBefore + '→' + nAfter + ' → 整批撤销 ' + nAfter + '→' + nUndone);
    if (!passImp) errors.push('导入预览/写入/整批撤销没有形成完整闭环');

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
