/* 批次二九二 冒烟（BUG-271 openNode 慢网就绪守卫 + BUG-272 blockTrash 命名误导）
   缺陷271：慢网（单模块拉取 4-6s）页面刷新后立即打开节点，openNode 链对
     D.active（undefined）取 .filter 抛 TypeError；根因=var D 字面量不含
     active/modulesActive，只在 loadAll 内赋值，boot 的 await 链未走完时页面已可交互。
   修法：①app.js var D 字面量补 active: []/modulesActive: []（t=0 兜住）；
     ②app/mod-b271.js（ZF_MOD_FILES 首位）——就绪判据 D.modules/D.nodes 非空数组
     （D.blocks 恒对象不作判据）：包装 ZM.api.openNode + document 捕获相位拦截
     openNode 入口点击（树节点/目录行/data-* 跳转/命令面板结果），未就绪排队
     （.command-result 无 id 者仅截停提示），就绪后 render 广播/500ms 轮询自动
     重放；就绪后零干预。
   缺陷272：ZF_API.blockTrash 实为 v_block_trash 只读列表（参数被忽略），真实删除
     是 blockDelete→fn_block_delete；改名 blockTrashList + blockTrash 保留 deprecated
     别名（同一实现），app.js 调用点 zoBlockTrashRender 同步更新。

   断言组（修复版全绿；红控基线 T0a/T0b/T0c/T0e/T1/T2/T3/T4/T5 预期红且全程不中断）：
   T0a【区分】app.js ZF_MOD_FILES 首位注册 'b271'
   T0b【区分】app/mod-b271.js 含 BUG-271 注释/queueOpen/ZF_B271 锚
   T0c【区分】app.js var D 字面量含 active: [] 与 modulesActive: []
   T0d【不变量】index.html 冻结（289,862 B + sha256 d61e0c21…）
   T0e【区分】api.js blockTrashList+@deprecated；app.js 用 API.blockTrashList( 且无 API.blockTrash( 裸调
   场景（v_nodes 全量拉取延迟 WIN_DELAY 拉开加载窗，命令面板路径真实点击）：
   T1 【区分·窗口】命令面板搜夹具→点结果：无 TypeError pageerror 且 current.nodeId 未动
       （基线：字面复现 Cannot read properties of undefined (reading 'filter')）
   T2 【区分·窗口】出现「仍在加载」降级 toast 且 probe.blocked≥1
   T3 【区分·窗口】ZM.api.openNode(n1) 不抛且入队（probe.queued=n1, guarded≥1）
   T4 【区分·窗口】合成 .tree-node[data-node-id=n2] 真实点击：截停入队（queued=n2）、
       current.nodeId 未动（基线：无探针、无入队）
   T5 【区分·收敛】数据到位自动重放：current.nodeId=n2、replayed≥1、queued 清空、
       出现「已打开」toast（基线：current.nodeId 恒空 → 红）
   T6 【不变量】就绪后包装直通：ZM.api.openNode(n1) 正常开出、guarded 计数不再增长
   T7 【不变量】就绪后真实树节点点击直通（零干预）：current.nodeId=n2、无「仍在加载」
   T8/T9【BUG-272】blockTrashList/blockTrash 均为函数；两调用等价（各发 1 次
       v_block_trash 只读 GET，order=trashed_at.desc&limit=50），零 fn_block_delete
   T10【不变量】全程零 JS 异常

   跑法：node tools/smoke_b292.cjs（SMOKE_DIST 默认 .. 即仓库根，可 SMOKE_WIN_DELAY 调窗宽）；
       红控 SMOKE_DIST=<修复前基线目录>（git archive 基线 commit 构造）。 */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let APPJS = '', APIJS = '', MOD = '', INDEX = null;
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { APIJS = fs.readFileSync(path.join(DIST, 'app', 'api.js'), 'utf8'); } catch (e) { }
try { MOD = fs.readFileSync(path.join(DIST, 'app', 'mod-b271.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9850 + Math.floor(Math.random() * 100)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const slow = ms => new Promise(r => setTimeout(r, ms));
const WIN_DELAY = Number(process.env.SMOKE_WIN_DELAY || 5000);

const N1 = 'n2920000-0000-4000-8000-000000000001', N2 = 'n2920000-0000-4000-8000-000000000002';
const M1 = 'm2920000-0000-4000-8000-0000000000m1';
const TRASH_ROW = { id: 'blk2920000-0000-4000-8000-000000000t1', node_id: N1, title: '夹具区块一（回收站）', kind: '文本', trashed_at: iso(3600e3) };

/* ---------- 夹具：1 模块 2 节点 + 回收站 1 区块 ---------- */
const NODES = [
  { id: N1, module_id: M1, parent_id: null, number: '1', title: '夹具节点一', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, module_name: '夹具模块', path: '夹具模块', updated_at: iso(3600e3), created_at: iso(7200e3) },
  { id: N2, module_id: M1, parent_id: null, number: '2', title: '夹具节点二', sort_index: 2, rev: 1, status: '未整理', mastery: '未学', tags: [], deleted_at: null, module_name: '夹具模块', path: '夹具模块', updated_at: iso(3600e3), created_at: iso(7200e3) }
];
const MODS = [{ module_id: M1, name: '夹具模块', intro: '慢网守卫夹具', node_count: 2, block_count: 0, done_count: 1, sort_index: 1, archived_at: null }];

const REQLOG = [];   /* 全部 /rest/v1 请求流水（BUG-272 断言用） */
let blockDeleteCalls = 0;

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 2, blocks: 0, relations: 0, pendingItems: 0, versions: 1,
    statusCounts: { '已整理': 1, '未整理': 1 }, mastery: {}, schemaVersion: '4.24',
    lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, total: 1, items: [{ title: '夹具节点一', type: '节点', snippet: '慢网守卫夹具', nodeId: N1 }] },
  fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_relation_extra_keys: () => ({ keys: [] }),
  fn_version_retention_get: () => ({ keep: 20, total: 1, active: 1, tombstoned: 0, milestones: 0 }),
  fn_version_list: () => ({ items: [{ id: 'v2920000-0000-4000-8000-000000000001', label: '批次292夹具快照', kind: 'manual', is_milestone: false, node_count: 2, block_count: 0, scope_module: null, created_at: iso(3600e3) }] }),
  fn_block_delete: function () { blockDeleteCalls++; return { ok: true }; }
};

function pick(view, url) {
  /* v_nodes：schema 探测（select=id&limit=1）立即回；全量拉取（select=*）延迟
     WIN_DELAY —— loadAll 的 Promise.all 卡在节点清单上，D.modules/D.nodes 维持字面量 */
  if (view === 'v_nodes') {
    if (url.indexOf('select=*') >= 0) { REQLOG.push({ m: 'GET', p: view, q: url, slow: WIN_DELAY }); return slow(WIN_DELAY).then(() => NODES); }
    REQLOG.push({ m: 'GET', p: view, q: url }); return Promise.resolve([{ id: N1 }]);
  }
  REQLOG.push({ m: 'GET', p: view, q: url });
  if (view === 'v_module_stats') return Promise.resolve(MODS);
  if (view === 'v_block_trash') return Promise.resolve([Object.assign({}, TRASH_ROW)]);
  return Promise.resolve([]);
}

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    return readBody(async b => { REQLOG.push({ m: 'POST', p: 'rpc/' + fn, q: u });
      const r = RPCS[fn]; let body = null; try { body = b ? JSON.parse(b) : null; } catch (e) { }
      const out = typeof r === 'function' ? r(body) : (r || { ok: true });
      const val = (out && typeof out.then === 'function') ? await out : out;
      return J(val); });
  }
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') return J({});
    const view = u.split('/rest/v1/')[1];
    return pick(view, req.url).then(v => J(v));
  }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
});

const out = [];
let fails = 0;
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };

(async () => {
  await new Promise(r => srv.listen(PORT, r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'] });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
  const errs = [];
  const filterErrs = () => errs.filter(e => e.indexOf("reading 'filter'") >= 0);
  p.on('pageerror', e => errs.push('pageerror:' + e.message));
  p.on('console', m2 => { if (m2.type() === 'error' && m2.text().indexOf('Failed to load resource') < 0) errs.push('console:' + m2.text()); });
  await p.evaluateOnNewDocument(() => {
    try {
      localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
    } catch (e) { }
  });
  const probe = () => p.evaluate(() => (window.ZF_B271 && window.ZF_B271.probe) ? window.ZF_B271.probe() : null);
  const inWindow = () => p.evaluate(() => {
    const d = (window.ZF_MOD && window.ZF_MOD.api && window.ZF_MOD.api.D) || {};
    return Array.isArray(d.modules) && d.modules.length === 0; /* loadAll 未回 → 仍在窗口 */
  });
  const curNodeId = () => p.evaluate(() => (window.ZF_MOD && window.ZF_MOD.api && window.ZF_MOD.api.current) ? window.ZF_MOD.api.current.nodeId : undefined);

  /* ---- T0 源码锚 ---- */
  ok('T0a src-appjs-registry-first', APPJS.indexOf("'b271'") >= 0 && APPJS.indexOf("'b271'") < APPJS.indexOf("'b133'"), 'app.js ZF_MOD_FILES 缺 b271 首位注册行');
  ok('T0b src-mod-anchor', MOD.indexOf('BUG-271') >= 0 && MOD.indexOf('queueOpen') >= 0 && MOD.indexOf('ZF_B271') >= 0, 'app/mod-b271.js 缺缺陷注释/函数/探针锚');
  const dLine = (APPJS.match(/var D = \{[^\n]*/) || [''])[0];
  ok('T0c src-varD-literal', dLine.indexOf('active: []') >= 0 && dLine.indexOf('modulesActive: []') >= 0, 'var D 字面量缺 active/modulesActive 空键: ' + dLine.slice(0, 120));
  ok('T0d index-frozen', INDEX && INDEX.length === 289862 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('d61e0c21') === 0, INDEX ? 'len=' + INDEX.length : 'no index');
  ok('T0e src-blocktrash-rename', APIJS.indexOf('blockTrashList: function') >= 0 && APIJS.indexOf('@deprecated') >= 0
    && APPJS.indexOf('API.blockTrashList(') >= 0 && !/API\.blockTrash\(/.test(APPJS), 'api.js/app.js blockTrashList 改名或调用点未同步');

  /* ---- 场景：v_nodes 全量延迟 WIN_DELAY 拉开加载窗 ---- */
  await p.goto('http://localhost:' + PORT + '/?ts=' + Date.now() + '#dashboard', { waitUntil: 'domcontentloaded', timeout: 30000 });
  /* toast 记录器：#toastContainer 增删即抓文本 */
  await p.evaluate(() => {
    window.__toasts = [];
    const tc = document.querySelector('#toastContainer');
    if (tc) new MutationObserver(muts => {
      muts.forEach(m => Array.prototype.forEach.call(m.addedNodes, n => {
        if (n && n.className === 'toast') window.__toasts.push(String(n.textContent || '').trim());
      }));
    }).observe(tc, { childList: true });
  });
  /* 窗口内基线：app.js 已解析（ZF_MOD.api.D.modules 为字面量 []），boot 仍在 await 链上 */
  let win = false;
  try { await p.waitForFunction(() => { const d = (window.ZF_MOD && window.ZF_MOD.api && window.ZF_MOD.api.D) || {}; return Array.isArray(d.modules); }, { timeout: 15000 }); win = await inWindow(); } catch (e) { win = false; }
  const pr0 = await probe();

  /* ---- 场景A：命令面板搜「夹具」→ 真实点击结果（QA 复现路径） ---- */
  try {
    const sBtn = await p.waitForSelector('#globalSearchBtn', { timeout: 8000 });
    await sBtn.click();
    await p.waitForFunction(() => { const m = document.querySelector('#commandModal'); return m && !m.hidden; }, { timeout: 5000 });
    await p.focus('#commandInput');
    await p.type('#commandInput', '夹具', { delay: 60 });
    await p.waitForSelector('.command-result', { timeout: 8000 });
    const rBtn = await p.$('.command-result');
    await rBtn.click();
    await wait(700); /* 让可能的后端 pageerror 浮面 */
  } catch (e) { ok('T1 window-cmd-no-throw', false, 'harness: ' + e.message); }
  const fe1 = filterErrs();
  ok('T1 window-cmd-no-throw', win === true && fe1.length === 0 && !(await curNodeId()),
    JSON.stringify({ win, filterErrs: fe1.map(x => x.slice(0, 90)), nodeId: await curNodeId() }));
  const toastsA = await p.evaluate(() => (window.__toasts || []).slice());
  const pr1 = await probe();
  ok('T2 window-cmd-degraded-toast', !!(pr1 && pr1.blocked >= 1 && toastsA.some(t => t.indexOf('仍在加载') >= 0)),
    JSON.stringify({ probe: pr1, toasts: toastsA }));

  /* ---- 场景B：宿主 API 包装（ZM.api.openNode）窗口内调用 ---- */
  let threw = false, errMsg = '';
  try { await p.evaluate(id => window.ZF_MOD.api.openNode(id), N1); } catch (e) { threw = true; errMsg = String(e.message).slice(0, 120); }
  const pr2 = await probe();
  ok('T3 window-api-open-queued', threw === false && !!(pr2 && pr2.queued === N1 && pr2.guarded >= 1),
    JSON.stringify({ threw, errMsg, probe: pr2 }));

  /* ---- 场景C：DOM 捕获层（合成 .tree-node[data-node-id] 真实点击）+ 就绪自动重放 ---- */
  await p.evaluate(id => {
    const btn = document.createElement('button');
    btn.id = 'zfB292SynTree';
    btn.className = 'tree-node';
    btn.dataset.nodeId = id;
    btn.textContent = '夹具节点二（合成入口）';
    btn.style.cssText = 'position:fixed;left:12px;top:12px;width:220px;height:36px;z-index:9999;display:block;';
    document.body.appendChild(btn);
  }, N2);
  const syn = await p.$('#zfB292SynTree');
  await syn.click();
  await wait(300);
  const pr3 = await probe();
  ok('T4 window-dom-capture-queued', !!(pr3 && pr3.queued === N2) && !(await curNodeId()),
    JSON.stringify({ probe: pr3, nodeId: await curNodeId() }));

  /* 收敛：v_nodes 延迟到点 → loadAll 走完 → render 广播 → 自动重放 N2 */
  let rdy = false;
  try { await p.waitForFunction(() => !!(window.ZF_B271 && window.ZF_B271.ready()), { timeout: 25000 }); rdy = true; } catch (e) { rdy = false; }
  await wait(900); /* render 广播/500ms 轮询重放 + toast 落面 */
  const pr4 = await probe();
  const toastsB = await p.evaluate(() => (window.__toasts || []).slice());
  ok('T5 converge-auto-replay', rdy === true && (await curNodeId()) === N2 && !!(pr4 && pr4.replayed >= 1 && pr4.queued == null)
    && toastsB.some(t => t.indexOf('已打开') >= 0 || t.indexOf('已加载') >= 0),
    JSON.stringify({ rdy, nodeId: await curNodeId(), probe: pr4, toasts: toastsB }));
  await p.evaluate(() => { const el = document.querySelector('#zfB292SynTree'); if (el) el.remove(); });

  /* ---- 场景D：就绪后零干预（包装直通 + 真实树节点点击直通） ---- */
  const g0 = pr4 ? pr4.guarded : 0;
  let threw2 = false;
  try { await p.evaluate(id => window.ZF_MOD.api.openNode(id), N1); } catch (e) { threw2 = true; }
  await wait(500);
  const pr5 = await probe();
  ok('T6 ready-api-passthrough', threw2 === false && (await curNodeId()) === N1 && (!pr5 || pr5.guarded === g0),
    JSON.stringify({ threw2, nodeId: await curNodeId(), guarded: pr5 && pr5.guarded, g0 }));
  /* renderTree 已随 renderKnowledge 画出真实 .tree-node；点 N2 行 */
  let treeOk = false, treeDetail = 'no tree';
  try {
    const idx = await p.evaluate(id => {
      const btns = Array.prototype.slice.call(document.querySelectorAll('.tree-node'));
      return btns.findIndex(x => x.getAttribute('data-node-id') === id);
    }, N2);
    if (idx >= 0) {
      const tBefore = await p.evaluate(() => (window.__toasts || []).filter(t => t.indexOf('仍在加载') >= 0).length);
      const handles = await p.$$('.tree-node');
      await handles[idx].click();
      await wait(400);
      const tAfter = await p.evaluate(() => (window.__toasts || []).filter(t => t.indexOf('仍在加载') >= 0).length);
      const prT = await probe();
      treeOk = (await curNodeId()) === N2 && (!prT || prT.guarded === g0) && tAfter === tBefore;
    } else treeDetail = 'tree-node for N2 not found';
  } catch (e) { treeDetail = 'harness: ' + e.message; }
  ok('T7 ready-tree-click-passthrough', treeOk, treeDetail + ' nodeId=' + (await curNodeId()));

  /* ---- 场景E：BUG-272 blockTrashList / blockTrash ---- */
  const t8 = await p.evaluate(() => ({ a: typeof (window.ZF_API && window.ZF_API.blockTrashList), b: typeof (window.ZF_API && window.ZF_API.blockTrash) }));
  ok('T8 b272-both-functions', t8.a === 'function' && t8.b === 'function', JSON.stringify(t8));
  const trashCalls = REQLOG.filter(r => r.p === 'v_block_trash');
  const before = trashCalls.length;
  let rA = null, rB = null, errE = '';
  try { rA = await p.evaluate(() => window.ZF_API.blockTrashList()); rB = await p.evaluate(() => window.ZF_API.blockTrash()); }
  catch (e) { errE = String(e.message).slice(0, 120); }
  const after = REQLOG.filter(r => r.p === 'v_block_trash');
  ok('T9 b272-equivalent-readonly', !errE && rA && rB && JSON.stringify(rA) === JSON.stringify(rB)
    && rA.length === 1 && rA[0].title === TRASH_ROW.title
    && after.length - before === 2 && after.every(r => r.q.indexOf('order=trashed_at.desc') >= 0 && r.q.indexOf('limit=50') >= 0)
    && blockDeleteCalls === 0,
    JSON.stringify({ errE, rA, rB, calls: after.slice(before).map(r => r.q.slice(0, 80)), blockDeleteCalls }));

  ok('T10 zero-js-error', errs.length === 0, errs.join(' || ').slice(0, 300));

  await b.close(); srv.close();
  console.log(fails === 0 ? 'SMOKE_PASS ' + out.length + '/' + out.length : 'SMOKE_FAIL ' + fails + '/' + out.length);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('HARNESS_ERROR', e); process.exit(2); });
