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

    // 第一步：模拟用户新建两条记录
    const created = await evalIn(c, `(function(){
      var s = KBStore.createStore(localStorage);
      var a = s.createNote({ title: '持久化探针 A', content: '第一次写入', type: 'work', tags: '测试' });
      var b = s.createNote({ title: '持久化探针 B', content: '第一次写入', type: 'interview', tags: '测试 复盘' });
      return { ids: [a.id, b.id], count: s.listNotes().length };
    })()`);
    assert.deepStrictEqual(created.count, 2, '写入后应有 2 条');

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
      var s = KBStore.createStore(localStorage);
      var list = s.listNotes();
      return {
        count: list.length,
        titles: list.map(function(n){ return n.title; }),
        firstId: list.length ? list[0].id : null,
        counts: s.counts()
      };
    })()`);

    assert.strictEqual(reopened.count, 2, '重开后条数丢了');
    assert.deepStrictEqual(reopened.titles.sort(), ['持久化探针 A', '持久化探针 B'], '重开后标题不对');
    assert.ok(created.ids.includes(reopened.firstId), '重开后 id 与写入时不一致');
    assert.strictEqual(reopened.counts.byType.interview, 1, '类型统计丢失');

    // 第四步：导出 JSON 再导入，验证数据可带走
    const roundTrip = await evalIn(c, `(function(){
      var s = KBStore.createStore(localStorage);
      var dump = s.exportData();
      var obj = JSON.parse(dump);
      var r = s.importData(dump);
      return { exported: obj.notes.length, added: r.added, updated: r.updated, total: r.total };
    })()`);
    assert.strictEqual(roundTrip.exported, 2, '导出条数不对');
    assert.strictEqual(roundTrip.total, 2, '重复导入产生了副本');

    console.log('  PASS  新建 2 条 → 关闭浏览器 → 重开仍是 2 条且内容一致');
    console.log('  PASS  导出 JSON 再导入不产生副本（按 id 合并）');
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
