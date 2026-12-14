/* 批次二五六 冒烟（BUG-250/251 快照页加载期空态口径 · 加载中占位）
   缺陷：快照页整页 reload 的启动空窗内（boot await 链未走完），列表区空白或「尚无快照」、
     状态分布恒「—」、b103 类型 chips 全「0」——易被误读为「库里没有快照/数据丢失」。
   修法：新增 app/mod-b256.js（ZF_MOD_FILES 第二位注册）——数据未就绪且快照页在场时给
     #page-snapshots 加 zfb256-loading 类：#snapshotList 注入「正在加载快照…」占位、chips
     整排隐藏换「快照加载中…」、分布数字/进度条隐藏换「加载中…」；就绪（D.stats!=null
     或已渲染真实卡片）即摘类让位，真·空库恢复原生「尚无快照」。

   断言组（修复版全绿）：
   T0a【区分】源码锚：app.js 注册表含 'b256' 行
   T0b【区分】源码锚：app/mod-b256.js 含 BUG-250/251 注释与 zfb256-loading 类名
   T0c【两侧不变量】index.html 冻结基线未动（289,862 B + sha256 d61e0c21…）
   场景一（3 份快照夹具，fn_version_list 延迟 4000ms 拉开加载窗）：
   T1 【区分·窗口】加载窗内：ZF_B256 探针在、zfb256-loading 类在、#zfB256Note 可见
       且文案「正在加载快照…」（修复前：无探针/无类/无占位——列表区空白）
   T2 【区分·窗口】chips 条出现后：chip 计算样式 visibility=hidden 且 #zfB256BarHint
       可见「快照加载中…」（修复前：chips 可见且「全部 0」）
   T3 【区分·窗口】分布数字计算样式 visibility=hidden 且 #zfB256DistHint 在场
       （修复前：数字可见且恒「—」）
   T4 【两侧不变量·收敛】数据到位后：类已摘、占位已除、卡片=3、chips「全部 3」可见、
       分布数字可见且非「—」
   场景二（空库夹具 reload）：
   T5 【两侧不变量·真空库】类不在、占位不在、原生「尚无快照」空态可见（如实）
   T6 【两侧不变量】两场景全程零 JS 异常

   跑法：node tools/smoke_b256.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=<修复前基线目录>（git archive HEAD 构造），T0a/T0b/T1/T2/T3 预期红
       且全程不中断，T0c/T4/T5/T6 两侧皆绿 */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let MOD = '', APPJS = '', INDEX = '';
try { MOD = fs.readFileSync(path.join(DIST, 'app', 'mod-b256.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9750 + Math.floor(Math.random() * 200)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const slow = ms => new Promise(r => setTimeout(r, ms));
const WIN_DELAY = Number(process.env.SMOKE_WIN_DELAY || 4000);

/* ---------- 夹具：3 份手动快照 + 1 模块 2 节点 ---------- */
const VERS = [];
for (let i = 0; i < 3; i++) {
  VERS.push({ id: 'v2560000-0000-4000-8000-00000000' + String(i + 1).padStart(2, '0'),
    label: '批次256夹具快照 ' + (i + 1), kind: 'manual', is_milestone: false,
    node_count: 2, block_count: 6, scope_module: null, created_at: iso((i + 1) * 3600e3) });
}
let EMPTY = false; /* 场景二置 true：库内零快照 */
const liveVers = () => EMPTY ? [] : VERS.slice();

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 2, blocks: 0, relations: 0, pendingItems: 0, versions: liveVers().length,
    statusCounts: { '未整理': 1, '已整理': 1 }, mastery: {}, schemaVersion: '4.24',
    lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 }, fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_relation_extra_keys: () => ({ keys: [] }),
  fn_version_retention_get: () => ({ keep: 20, total: liveVers().length, active: liveVers().length, tombstoned: 0, milestones: 0 }),
  /* 加载窗：fn_version_list 延迟 WIN_DELAY ms——boot 的 loadAll 卡在版本这一步，
     期间 D.stats==null（stats 已先回也无妨，loadAll 是 Promise.all 齐才赋值） */
  fn_version_list: () => slow(WIN_DELAY).then(() => ({ items: liveVers() }))
};

function pick(view, url) {
  if (view === 'v_nodes') return [
    { id: 'n2560000-0000-4000-8000-000000000001', module_id: 'm2560000-0000-4000-8000-0000000000m1', parent_id: null, number: '1', title: '夹具节点一', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
    { id: 'n2560000-0000-4000-8000-000000000002', module_id: 'm2560000-0000-4000-8000-0000000000m1', parent_id: null, number: '2', title: '夹具节点二', sort_index: 2, rev: 1, status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: 'm2560000-0000-4000-8000-0000000000m1', name: '夹具模块', intro: 'x', node_count: 2, block_count: 0, done_count: 1, sort_index: 1 }];
  return [];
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
  p.on('pageerror', e => errs.push('pageerror:' + e.message));
  p.on('console', m2 => { if (m2.type() === 'error' && m2.text().indexOf('Failed to load resource') < 0) errs.push('console:' + m2.text()); });
  await p.evaluateOnNewDocument(() => {
    /* about:blank 上 localStorage 不可读（SecurityError），静默跳过即可 */
    try {
      localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
    } catch (e) { }
  });

  /* ---- T0 源码锚 ---- */
  ok('T0a src-appjs-registry', /'b256',/.test(APPJS), 'app.js ZF_MOD_FILES 缺 b256 注册行');
  ok('T0b src-mod-anchor', MOD.indexOf('BUG-250/251') >= 0 && MOD.indexOf('zfb256-loading') >= 0, 'app/mod-b256.js 缺缺陷注释/类名锚');
  ok('T0c index-frozen', INDEX && INDEX.length === 289862 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('d61e0c21') === 0, INDEX ? 'len=' + INDEX.length : 'no index');

  /* ============ 场景一：3 份快照 + 版本接口延迟 4000ms ============ */
  await p.goto('http://localhost:' + PORT + '/#snapshots', { waitUntil: 'domcontentloaded', timeout: 30000 });
  /* 等 b103 chips 条建出（模块链 ready 后 b103 render 钩子建条），此时期仍在加载窗内 */
  let barUp = true;
  try { await p.waitForFunction(() => !!document.querySelector('#zfB103Bar'), { timeout: 20000 }); }
  catch (e) { barUp = false; }
  /* b256 的 chips 提示由快照页子树 MutationObserver（80ms 去抖）补注——等去抖收敛再采样，
     仍远早于版本接口 4000ms 延迟关窗 */
  await wait(400);
  /* 窗口期采样（须仍处在版本接口延迟内；本地链路快，4000ms 窗足够覆盖）。
     断言走 DOM 级采样（不依赖 ZF_B256 探针），修复前基线才能拿到字面证据
     （chips 可见且「全部 0」、分布可见且「—」）而非「探针缺失」式红。 */
  const probe = await p.evaluate(() => (window.ZF_B256 && window.ZF_B256.probe) ? window.ZF_B256.probe() : null);
  const inWindow = await p.evaluate(() => {
    const d = (window.ZF_MOD && window.ZF_MOD.api && window.ZF_MOD.api.D) || {};
    return d.stats == null; /* stats 未赋值 ⇒ 仍在加载窗 */
  });
  const win = await p.evaluate(() => {
    const vis = el => { if (!el) return null; const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
      return { display: cs.display, visibility: cs.visibility, h: Math.round(r.height), text: String(el.textContent || '').trim() }; };
    const page = document.querySelector('#page-snapshots');
    const host = document.querySelector('#snapshotList');
    const note = document.querySelector('#zfB256Note');
    const chip = document.querySelector('#zfB103Bar .zfB103-chip[data-kind=""]');
    const hint = document.querySelector('#zfB256BarHint');
    const distNums = [...document.querySelectorAll('#page-snapshots .distribution-row > span:last-child')];
    const nativeNote = host ? [...host.querySelectorAll('.position-note')].find(n => n.id !== 'zfB256Note' && getComputedStyle(n).display !== 'none') : null;
    return {
      on: !!(page && page.classList.contains('zfb256-loading')),
      note: vis(note), hint: vis(hint), chip: vis(chip),
      dist0: vis(distNums[0] || null),
      distAnyVisible: distNums.some(x => getComputedStyle(x).visibility !== 'hidden'),
      nativeNote: nativeNote ? nativeNote.textContent.trim().slice(0, 40) : null
    };
  });
  ok('T1 window-placeholder', !!(win.on === true && win.note && win.note.display !== 'none'
      && win.note.visibility !== 'hidden' && win.note.h > 0 && /正在加载快照/.test(win.note.text)
      && !win.nativeNote),
      JSON.stringify({ barUp, inWindow, on: win.on, note: win.note, nativeNote: win.nativeNote }));
  ok('T2 window-chips-hidden', !!(win.chip && win.chip.visibility === 'hidden'
      && win.hint && win.hint.visibility !== 'hidden' && win.hint.h > 0 && /快照加载中/.test(win.hint.text)),
      JSON.stringify({ barUp, chip: win.chip, hint: win.hint }));
  ok('T3 window-dist-hidden', !!(win.dist0 && win.dist0.visibility === 'hidden' && win.distAnyVisible === false),
      JSON.stringify({ dist0: win.dist0, distAnyVisible: win.distAnyVisible }));

  /* 收敛：等卡片渲染出来（数据到位 → renderAll → 本模块摘类让位） */
  let converged = true;
  try {
    await p.waitForFunction(() => document.querySelectorAll('#snapshotList .snapshot-card:not([data-zf-tpl])').length === 3, { timeout: 30000 });
    await wait(600);
  } catch (e) { converged = false; }
  const after = await p.evaluate(() => {
    const vis = el => { if (!el) return null; const cs = getComputedStyle(el); return { display: cs.display, visibility: cs.visibility, text: el.textContent }; };
    const chip = document.querySelector('#zfB103Bar .zfB103-chip[data-kind=""]');
    const distNums = [...document.querySelectorAll('#page-snapshots .distribution-row > span:last-child')];
    return {
      on: document.querySelector('#page-snapshots').classList.contains('zfb256-loading'),
      note: !!document.querySelector('#zfB256Note'),
      barHint: !!document.querySelector('#zfB256BarHint'),
      distHint: !!document.querySelector('#zfB256DistHint'),
      cards: document.querySelectorAll('#snapshotList .snapshot-card:not([data-zf-tpl])').length,
      chip: vis(chip),
      dist0: vis(distNums[0]),
      distAllHidden: distNums.every(x => getComputedStyle(x).visibility === 'hidden')
    };
  });
  ok('T4 converge-normal', !!(converged && after.on === false && after.note === false && after.barHint === false
      && after.distHint === false && after.cards === 3
      && after.chip && after.chip.visibility === 'visible' && /全部\s*3/.test(after.chip.text)
      && after.dist0 && after.dist0.visibility === 'visible' && after.dist0.text.trim() !== '—'
      && !after.distAllHidden), JSON.stringify(after));

  /* ============ 场景二：空库（真·零快照）恢复原生空态 ============ */
  EMPTY = true;
  /* 同 URL goto 不触发重载（bfcache/同址短路）——先离开再带时间戳 query 重进，保证 boot 真重跑 */
  await p.goto('about:blank');
  await p.goto('http://localhost:' + PORT + '/?ts=' + Date.now() + '#snapshots', { waitUntil: 'domcontentloaded', timeout: 30000 });
  let emptyReady = true;
  try {
    await p.waitForFunction(() => {
      const d = (window.ZF_MOD && window.ZF_MOD.api && window.ZF_MOD.api.D) || {};
      return d.stats != null;
    }, { timeout: 30000 });
    await wait(900);
  } catch (e) { emptyReady = false; }
  const emptyState = await p.evaluate(() => {
    const host = document.querySelector('#snapshotList');
    const note = host ? [...host.querySelectorAll('.position-note')].find(n => /尚无快照/.test(n.textContent)) : null;
    return {
      on: document.querySelector('#page-snapshots').classList.contains('zfb256-loading'),
      zfNote: !!document.querySelector('#zfB256Note'),
      emptyVisible: !!(note && getComputedStyle(note).display !== 'none' && note.getBoundingClientRect().height > 0),
      cards: document.querySelectorAll('#snapshotList .snapshot-card:not([data-zf-tpl])').length
    };
  });
  ok('T5 empty-library-native', !!(emptyReady && emptyState.on === false && emptyState.zfNote === false
      && emptyState.emptyVisible === true && emptyState.cards === 0), JSON.stringify(emptyState));

  ok('T6 zero-js-error', errs.length === 0, errs.join(' || ').slice(0, 300));

  await b.close(); srv.close();
  console.log(fails === 0 ? 'SMOKE_PASS ' + out.length + '/'+ out.length : 'SMOKE_FAIL ' + fails + '/' + out.length);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('HARNESS_ERROR', e); process.exit(2); });
