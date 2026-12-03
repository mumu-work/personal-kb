/**
 * 数据持久化端到端测试：关掉浏览器再重新打开，数据是否还在。
 * 使用独立的临时浏览器配置目录，绝不碰你日常使用的那份 localStorage。
 * 运行：node tests/persistence-check.cjs
 */
const { spawn, execSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');

const ROOT = path.resolve(__dirname, '..');
const PAGE = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
const PROFILE = path.join(os.tmpdir(), 'kb-persist-profile');

/** 每次启动换一个端口，避免上次进程留下的 TIME_WAIT 把端口占死 */
const freePort = () => 9500 + Math.floor(Math.random() * 400);

const EDGE_CANDIDATES = [
  process.env.EDGE_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe'
].filter(Boolean);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findBrowser() {
  for (const p of EDGE_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function launch(browser, port) {
  return spawn(browser, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--no-sandbox',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + PROFILE,
    '--window-size=1280,860',
    PAGE
  ], { stdio: 'ignore' });
}

function kill(proc) {
  try { proc.kill(); } catch (e) { /* ignore */ }
  try { execSync('taskkill /PID ' + proc.pid + ' /T /F', { stdio: 'ignore' }); } catch (e) { /* ignore */ }
}

const waitExit = (proc, ms) => new Promise((resolve) => {
  if (proc.exitCode !== null) return resolve(true);
  const timer = setTimeout(() => resolve(false), ms);
  proc.once('exit', () => { clearTimeout(timer); resolve(true); });
});

/** 优雅关闭：让浏览器自己把 localStorage 写完磁盘再退，强杀会丢数据 */
async function shutdown(c, proc) {
  try { await c.send('Browser.close'); } catch (e) { /* 已经断开也无妨 */ }
  const ok = await waitExit(proc, 6000);
  if (!ok) kill(proc);
  await sleep(600);
}

async function attach(port) {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch('http://127.0.0.1:' + port + '/json/list');
      const list = await res.json();
      const page = list.find((t) => t.type === 'page' && /index\.html/.test(t.url));
      if (page && page.webSocketDebuggerUrl) return page;
    } catch (e) { /* 尚未就绪 */ }
    await sleep(300);
  }
  throw new Error('无法连接浏览器调试端口');
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { ok, fail } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? fail(new Error(msg.error.message)) : ok(msg.result);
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

async function evalIn(c, expr) {
  const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('页面异常：' + r.exceptionDetails.text);
  return r.result.value;
}

(async () => {
  const browser = findBrowser();
  if (!browser) {
    console.log('  SKIP  本机未找到 Chrome/Edge，跳过端到端持久化测试');
    return;
  }

  // 每次从干净配置开始，保证结论可复现
  fs.rmSync(PROFILE, { recursive: true, force: true });
  let port = freePort();
  let proc = launch(browser, port);
  let c = null;

  try {
    const target = await attach(port);
    c = await connect(target.webSocketDebuggerUrl);
    await c.send('Runtime.enable');
    await sleep(700);

    // 第一步：模拟用户新建模块与节点
    const created = await evalIn(c, `(function(){
      var s = KBCore.createCore(localStorage);
      var m = s.createModule({ name: '持久化探针模块', intro: '自动化测试创建' });
      var n = s.createNode({ moduleId: m.id, title: '1.1 探针节点' });
      s.setStatus(n.id, 'done');
      s.setBookmark(m.id, n.id, '下次继续');
      return { moduleId: m.id, nodeId: n.id, count: s.listModules().length, nodes: s.listNodes(m.id).length };
    })()`);
    assert.strictEqual(created.count, 1, '应有 1 个模块');
    assert.strictEqual(created.nodes, 1, '应有 1 个节点');

    // 第二步：关掉浏览器（模拟「今天下班」）
    await shutdown(c, proc);
    c = null;

    // 第三步：重新启动一个全新进程、同一份配置目录
    port = freePort();
    proc = launch(browser, port);
    const target2 = await attach(port);
    c = await connect(target2.webSocketDebuggerUrl);
    await c.send('Runtime.enable');
    await sleep(800);

    const reopened = await evalIn(c, `(function(){
      var s = KBCore.createCore(localStorage);
      var mods = s.listModules();
      var nodes = mods.length ? s.listNodes(mods[0].id) : [];
      return {
        count: mods.length,
        firstId: mods.length ? mods[0].id : null,
        nodes: nodes.length,
        title: nodes.length ? nodes[0].title : '',
        code: nodes.length ? nodes[0].code : '',
        status: nodes.length ? nodes[0].status : '',
        bookmark: mods.length ? s.getBookmark(mods[0].id) : null
      };
    })()`);

    assert.strictEqual(reopened.count, 1, '重开后模块丢了');
    assert.strictEqual(reopened.firstId, created.moduleId, '重开后模块 ID 变了');
    assert.strictEqual(reopened.nodes, 1, '重开后节点丢了');
    assert.strictEqual(reopened.title, '探针节点', '标题不对（编号应被剥离）');
    assert.strictEqual(reopened.code, '1.1', '编号丢了');
    assert.strictEqual(reopened.status, 'done', '整理状态丢了');
    assert.strictEqual(reopened.bookmark.nodeId, created.nodeId, '书签丢了');

    // 第四步：导出 JSON 再导入，验证数据可带走
    const roundTrip = await evalIn(c, `(function(){
      var s = KBCore.createCore(localStorage);
      var dump = s.exportJSON();
      var r = s.importJSON(dump);
      return { modules: r.modules, nodes: r.nodes, total: s.listModules().length };
    })()`);
    assert.strictEqual(roundTrip.modules, 1, '导出模块数不对');
    assert.strictEqual(roundTrip.nodes, 1, '导出节点数不对');
    assert.strictEqual(roundTrip.total, 1, '导入后模块数不应变化');

    console.log('  PASS  模块+节点+状态+书签：关掉浏览器重开全部还在');
    console.log('  PASS  导出 JSON 再导入，结构不重复');
    console.log('\n2/2 通过');
  } catch (err) {
    console.log('  FAIL  ' + (err && err.message ? err.message : err));
    console.log('\n0/2 通过');
    process.exitCode = 1;
  } finally {
    if (c) await shutdown(c, proc);
    else kill(proc);
    await sleep(400);
    try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* 清理失败不影响结论 */ }
  }
})();
