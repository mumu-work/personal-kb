/* 批次二八四 冒烟（BUG-261 启动窗内命令面板被状态刷新连带自动隐藏）
   根因（线上只读探针 live_probe_b284.cjs 坐实）：登录完成后 loadAll/模块链未稳的启动窗内
     用户 Ctrl+K 打开 #commandModal，boot() 收尾的程序化 nav('dashboard')/深链回放走冻结页
     navigate()（其内部 closeModals() 对 .modal-backdrop 一刀切），把面板连带 hidden——
     面板瞬现即收；启动稳定后无此问题。
   修法（app.js boot 域）：新增 bootNavKeepModals(fn)——boot 内导航前快照在场可见的
     .modal-backdrop，导航后原样恢复显隐并还原焦点；boot 外导航行为零变化
     （不改冻结页、不动 closeModals 本体；BUG-250/251 占位契约与 BUG-256/265 失败出口不触碰）。

   断言组（修复版全绿）：
   T0a【区分】源码锚：app.js 含 BUG-261 注释 + bootNavKeepModals
   T0b【两侧不变量】index.html 冻结基线未动（289,862 B + sha256 d61e0c21…）
   场景一（启动窗：fn_stats 延迟 3000ms 构造 loadAll 未稳窗口）：
   T1 【区分】窗口内 Ctrl+K 面板打开并出搜索结果；boot 收尾 nav('dashboard')（hash 落
       #dashboard）后面板仍 hidden=false 且其后 6s 采样恒 false（基线：nav 即刻 hidden=true → 红）
   T2 【区分】nav 后焦点还原在 #commandInput（基线：面板已关、焦点丢失 → 红）
   场景二（启动窗外交互不回归，同页续作）：
   T3 【两侧不变量】Esc 关闭面板（hidden=true）
   T4 【两侧不变量】再次 Ctrl+K 重新打开
   T5 【两侧不变量】稳定后驻留 ≥3s 不被任何刷新关闭
   T6 【两侧不变量】输入关键词走 fn_search 渲染「搜索「…」」结果
   T7 【两侧不变量】点击结果项：面板关闭（既有选择语义不变）
   场景三（BUG-250/251 契约不回归：fn_version_list 延迟 6000ms + #snapshots 深链）：
   T8 【两侧不变量】加载窗内 b256 占位 #zfB256Note 在场可见 + zfb256-loading 类在位
   T9 【两侧不变量】收敛后卡片=3、占位摘除、加载类移除
   T10【两侧不变量】全程零非预期 JS 异常

   跑法：node tools/smoke_b284.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=<修复前基线目录>（git archive <修复前 HEAD> 构造），T1/T2 预期红且
       全程不中断，其余两侧皆绿 */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let APPJS = '', INDEX = '';
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9850 + Math.floor(Math.random() * 100)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const slow = ms => new Promise(r => setTimeout(r, ms));

/* ---------- 夹具：1 模块 2 节点 + 3 份手动快照（同 smoke_b281 口径） ---------- */
const N1 = 'n2810000-0000-4000-8000-000000000001', N2 = 'n2810000-0000-4000-8000-000000000002';
const VERS = [];
for (let i = 0; i < 3; i++) {
  VERS.push({ id: 'v2840000-0000-4000-8000-00000000' + String(i + 1).padStart(2, '0'),
    label: '批次284夹具快照 ' + (i + 1), kind: 'manual', is_milestone: false,
    node_count: 2, block_count: 6, scope_module: null, created_at: iso((i + 1) * 3600e3) });
}
let statsDelay = 0;   /* 场景一 3000：loadAll 未稳窗口 */
let versDelay = 0;    /* 场景三 6000：快照加载窗 */
const RPCS = {
  fn_stats: () => slow(statsDelay).then(() => ({ modules: 1, nodes: 2, blocks: 0, relations: 0, pendingItems: 0, versions: VERS.length,
    statusCounts: { '未整理': 1, '已整理': 1 }, mastery: {}, schemaVersion: '4.24',
    lastBackupAt: iso(86400e3), lastBackupBytes: 1000 })),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: (b) => ({ groups: {}, total: 1, items: [{ title: '1 夹具节点一', type: '节点', snippet: '夹具命中', nodeId: N1, moduleId: null, route: null }] }),
  fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_relation_extra_keys: () => ({ keys: [] }),
  fn_version_retention_get: () => ({ keep: 20, total: VERS.length, active: VERS.length, tombstoned: 0, milestones: 0 }),
  fn_version_list: () => slow(versDelay).then(() => ({ items: VERS.slice() }))
};

function pick(view, url) {
  if (view === 'v_nodes') return [
    { id: N1, module_id: 'm2810000-0000-4000-8000-0000000000m1', parent_id: null, number: '1', title: '夹具节点一', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
    { id: N2, module_id: 'm2810000-0000-4000-8000-0000000000m1', parent_id: null, number: '2', title: '夹具节点二', sort_index: 2, rev: 1, status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: 'm2810000-0000-4000-8000-0000000000m1', name: '夹具模块', intro: 'x', node_count: 2, block_count: 0, done_count: 1, sort_index: 1 }];
  return [];
}

function serveFile(res, f) {
  fs.readFile(path.join(DIST, f), (e, d) => e ? res.writeHead(404).end('nf')
    : res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d));
}

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    return readBody(async b => { const r = RPCS[fn]; let body = null; try { body = b ? JSON.parse(b) : null; } catch (e) { }
      const out = typeof r === 'function' ? r(body) : (r || { ok: true });
      const val = (out && typeof out.then === 'function') ? await out : out;
      return J(val); });
  }
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') return J({});
    return J(pick(u.split('/rest/v1/')[1], req.url) || []);
  }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = (u === '/' ? 'index.html' : u.replace(/^\//, ''));
  serveFile(res, f);
});

const out = [];
let fails = 0;
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 400) : ''); out.push(line); console.log(line); if (!c) fails++; };

(async () => {
  await new Promise(r => srv.listen(PORT, r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'] });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const errs = [];
  const watch = p => {
    p.on('pageerror', e => errs.push('pageerror:' + e.message));
    p.on('console', m2 => {
      const t = m2.text();
      if (t.indexOf('Failed to load resource') >= 0) return;
      if (m2.type() === 'error') errs.push('console:' + t);
    });
  };
  const session = p => p.evaluateOnNewDocument(() => {
    try {
      localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
    } catch (e) { }
  });
  const wf = async (p, fn, ms) => {
    try { await p.waitForFunction(fn, { timeout: ms, polling: 100 }); return true; }
    catch (e) { return false; }
  };
  const cmdState = p => p.evaluate(() => ({
    hidden: document.querySelector('#commandModal').hidden,
    results: document.querySelectorAll('#commandResults .command-result').length,
    focusId: (document.activeElement && document.activeElement.id) || null,
    hash: location.hash
  }));

  /* ---- T0 源码锚 ---- */
  ok('T0a src-appjs-bootkeep', !!(APPJS.indexOf('BUG-261') >= 0 && APPJS.indexOf('bootNavKeepModals') >= 0), 'app.js 缺 BUG-261 锚 / bootNavKeepModals');
  ok('T0b index-frozen', INDEX && INDEX.length === 289862 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('d61e0c21') === 0, INDEX ? 'len=' + INDEX.length : 'no index');

  /* ============ 场景一（启动窗内驻留）：fn_stats 延迟 3000ms ============ */
  statsDelay = 3000;
  const p1 = await b.newPage(); watch(p1); session(p1);
  await p1.setViewport({ width: 1440, height: 900 });
  await p1.goto('http://localhost:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  /* 启动窗内（loadAll 未稳）打开命令面板 */
  await wait(1200);
  await p1.keyboard.down('Control'); await p1.keyboard.press('k'); await p1.keyboard.up('Control');
  const opened = await wf(p1, () => !document.querySelector('#commandModal').hidden, 5000);
  await p1.type('#commandInput', '节点');
  const gotResults = await wf(p1, () => document.querySelectorAll('#commandResults .command-result').length >= 1, 5000);
  ok('T1a open-in-boot-window', !!(opened && gotResults), JSON.stringify({ opened, gotResults }));
  /* 等 boot 收尾 nav（hash 落 #dashboard） */
  const navFired = await wf(p1, () => location.hash === '#dashboard', 20000);
  /* nav 即刻 + 其后 6s 采样：hidden 恒 false */
  const sNow = await cmdState(p1);
  let minVisible = true; const timeline = [];
  for (let i = 0; i < 30; i++) {
    const s = await cmdState(p1);
    timeline.push(s.hidden ? 1 : 0);
    if (s.hidden) minVisible = false;
    await wait(200);
  }
  ok('T1b stays-open-across-boot-nav', !!(navFired && sNow.hidden === false && minVisible),
    JSON.stringify({ navFired, sNow, hiddenTimeline: timeline.join('') }));
  ok('T2 focus-restored', !!(sNow.focusId === 'commandInput'), JSON.stringify(sNow));

  /* ============ 场景二（启动窗外交互不回归，同页续作） ============ */
  await p1.keyboard.press('Escape');
  await wait(300);
  const sEsc = await cmdState(p1);
  ok('T3 esc-closes', sEsc.hidden === true, JSON.stringify(sEsc));
  await p1.keyboard.down('Control'); await p1.keyboard.press('k'); await p1.keyboard.up('Control');
  const reopened = await wf(p1, () => !document.querySelector('#commandModal').hidden, 5000);
  ok('T4 ctrlk-reopens', reopened);
  await wait(3000);
  const sStay = await cmdState(p1);
  ok('T5 stays-open-after-stable', sStay.hidden === false, JSON.stringify(sStay));
  /* 关键词搜索渲染（场景一已输「节点」，追输成「节点一」触发新一轮 fn_search） */
  await p1.type('#commandInput', '一');
  const searched = await wf(p1, () => {
    const l = document.querySelector('#commandResults .command-label');
    return !!(l && l.textContent.indexOf('搜索「节点一」') >= 0 && document.querySelectorAll('#commandResults .command-result').length === 1);
  }, 5000);
  ok('T6 search-renders', searched);
  /* 点击结果项 → 面板关闭（既有语义） */
  await p1.evaluate(() => { const b2 = document.querySelector('#commandResults .command-result'); if (b2) b2.click(); });
  const closedByPick = await wf(p1, () => document.querySelector('#commandModal').hidden, 5000);
  ok('T7 pick-closes', closedByPick);

  /* ============ 场景三（BUG-250/251 契约不回归）：快照加载窗占位/隐藏 ============ */
  versDelay = 6000;
  const p2 = await b.newPage(); watch(p2); session(p2);
  await p2.setViewport({ width: 1440, height: 900 });
  await p2.goto('http://localhost:' + PORT + '/#snapshots', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const placeholderUp = await wf(p2, () => {
    const n = document.querySelector('#zfB256Note');
    return !!(n && getComputedStyle(n).display !== 'none'
      && document.querySelector('#page-snapshots').classList.contains('zfb256-loading'));
  }, 30000);
  ok('T8 b256-placeholder-in-window', placeholderUp);
  const settled = await wf(p2, () => {
    const cards = document.querySelectorAll('#page-snapshots .snapshot-card, #page-snapshots [data-version-id]').length;
    return !document.querySelector('#zfB256Note')
      && !document.querySelector('#page-snapshots').classList.contains('zfb256-loading');
  }, 30000);
  const s3 = await p2.evaluate(() => ({
    cards: document.querySelectorAll('#page-snapshots .snapshot-card, #page-snapshots [data-version-id]').length,
    note: !!document.querySelector('#zfB256Note'),
    loading: document.querySelector('#page-snapshots').classList.contains('zfb256-loading')
  }));
  ok('T9 b256-settles', !!(settled && s3.cards === 3 && !s3.note && !s3.loading), JSON.stringify(s3));

  /* ---- T10 全程零非预期 JS 异常 ---- */
  ok('T10 zero-js-errors', errs.length === 0, errs.join(' || ').slice(0, 400));

  await b.close();
  srv.close();
  console.log(fails === 0 ? 'ALL PASS (' + out.length + ')' : 'FAILS=' + fails + '/' + out.length);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
