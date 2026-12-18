/* 批次三八一冒烟：BUG-309 fn_node_copy 改名流查重（前端契约）+ BUG-308 mod-b359 播种幂等加固
   本地桩：HTTP 静态服 + RPC/会话桩 + /rest/v1/mount_links 表桩（与 smoke_b359.cjs 同基座）。

   T0【源码锚】mod-b359.js 含 srvSeedRows 定义与插前查/插后对账调用、批381 注记；
      mod-b91.js 既有「重号」分支锚仍在（本批不改 b91）；手册含批次381 锚节；
      SQL #53 终稿已入库留档（sql/053_* 存在、全仓无 zf53_rename_guard 草稿标记）
   T1【BUG-309 前端契约】fn_node_copy 桩：dry_run 回 conflicts（编号「9」）、实跑回
      HTTP 400 P0001「编号重号：…「9」…」。驱动 b91 复制弹窗：预检→改名框人为改成「9」
      →确认复制→断言：toast 含「重号」与「9」、实跑 renames={src:{number:'9'}}、
      预检自动重跑（新 dry_run 调用）、按钮恢复（disabled=false + 文案「确认复制」）
   T2【BUG-308 双会话竞态】桩侧 POST 屏障：扣住会话A 的播种 POST，直至会话B 发出
      插前实况查询（srvSeedRows 特征 GET）——落被扣行后再应答（B 必见服务端已有 1 行）；
      旧版 B 无插前查询、会直发第二笔 POST 触发释放（字面复现双播种）。
      断言：全程仅 1 笔 POST、桩库终态恰 1 条种子行、B 收编置 flag、零 DELETE
   T3【服务端已有种子收编】桩库预置 1 条种子行、全新浏览器（无本地 flag）→
      零 POST、flag 置位、内置隐藏（回归：与旧版同行为）
   T4【正常播种回归】空桩库、全新浏览器 → 恰 1 笔 POST（载荷五要素齐）、
      flag 置位、ZF_B359_HIDE_BUILTIN=true
   T5【dedupeNow 自愈回归】桩库预置 2 条种子行（created_at 一早一晚）→
      零 POST、恰 1 笔 DELETE（删晚留早）、终态 1 条=最早一条
   T6【零 JS 异常】全部浏览器实例合计

   跑法：node tools/smoke_b381.cjs（SMOKE_DIST 默认 .. 即仓库根）
       红控 SMOKE_DIST=<修复前基线目录>：T0 静态锚红；T2 红（旧版 2 笔 POST）；
       T1/T3/T4/T5 为 b91 既有契约与 b359 既有行为回归，预期基线上同绿（非区分用例）。 */
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let MB359 = '', MB91 = '', HANDBOOK = '';
try { MB359 = fs.readFileSync(path.join(DIST, 'app', 'mod-b359.js'), 'utf8'); } catch (e) { }
try { MB91 = fs.readFileSync(path.join(DIST, 'app', 'mod-b91.js'), 'utf8'); } catch (e) { }
try { HANDBOOK = fs.readFileSync(path.join(DIST, 'docs', 'DEV_HANDBOOK.md'), 'utf8'); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9850 + Math.floor(Math.random() * 80)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const wait = ms => new Promise(r => setTimeout(r, ms));
const NODE_ID = 'n3590000-0000-4000-8000-0000000000n1';
const SEED_URL = 'six-sigma-ch1.html';

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 2, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.31', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 }, fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_module_impact: { nodes: 2, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 1, active: 1, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 }
};
function pick(view) {
  if (view === 'v_nodes') return [
    { id: NODE_ID, module_id: 'm3590000-0000-4000-8000-0000000000m1', parent_id: null, number: '1', title: '冒烟节点', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: 'm3590000-0000-4000-8000-0000000000m1', name: '冒烟模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: NODE_ID, node_role: '普通', rev: 1 }];
  return [];
}

/* ---- fn_node_copy 契约桩（T1）：dry_run 报 conflicts、实跑 P0001 重号 raise ---- */
const copyCalls = [];
const RAISE_MSG = '编号重号：改名编号「9」在目标位置与同父同模块既有节点重号，请改用其它编号';
function nodeCopyRpc(res, bodyText) {
  let b = {}; try { b = JSON.parse(bodyText || '{}'); } catch (e) { }
  copyCalls.push({ dry: !!b.p_dry_run, renames: b.p_renames === undefined ? 'undef' : b.p_renames });
  if (b.p_dry_run) {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ nodeCount: 1, blockCount: 0,
      conflicts: [{ node: b.p_node, number: '9', conflictTitle: '既有同号节点' }] }));
  }
  /* 实跑：SQL #53 注入块的形态——P0001 raise，文案含「重号」与冲突编号 */
  res.writeHead(400, { 'content-type': 'application/json' });
  return res.end(JSON.stringify({ code: 'P0001', message: RAISE_MSG, details: null, hint: null }));
}

/* ---- mount_links 表桩（与 smoke_b359 同基座）+ 批381 POST 屏障（T2 竞态编排） ---- */
let DB = { rows: [] };
const posts = [], patches = [], deletes = [];
let rowSeq = 0;
/* HOLD：T2 竞态屏障。taken=已扣住一笔 POST（未落库未应答）；
   他端插前实况查询（srvSeedRows 特征 select=id,name）到来 → 先落库再放行，
   保证该查询必见服务端已有一条（新代码收编路径）；旧版无插前查询，
   第二笔 POST 到来同样先放行进人（旧版双播种字面复现）。 */
const HOLD = { on: false, taken: false, released: false, heldRow: null, heldRes: null };
function commitHeld() {
  if (!HOLD.taken || HOLD.released) return;
  DB.rows.push(HOLD.heldRow);
  HOLD.heldRes.writeHead(200, { 'content-type': 'application/json' });
  HOLD.heldRes.end(JSON.stringify([HOLD.heldRow]));
  HOLD.released = true;
}
setInterval(() => { if (HOLD.taken && !HOLD.released) commitHeld(); }, 30000); /* 兜底防悬挂 */
function rowFull(r) {
  return Object.assign({ user_id: 'u1', sort: 0, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, r);
}
function mkRow(r) {
  return rowFull(Object.assign({}, r, { id: 'ml381-' + (++rowSeq) + '-0000-4000-8000-00000000000a' }));
}
function mountLinks(req, res, u) {
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  let b = '';
  req.on('data', c => b += c);
  req.on('end', () => {
    const q = u.split('?')[1] || '';
    const idm = q.match(/id=eq\.([^&]+)/);
    if (req.method === 'GET') {
      /* T2：会话B 的插前实况查询到来 → 落被扣行再放行，保证其看到服务端已有 1 条 */
      if (HOLD.on && HOLD.taken && !HOLD.released && q.indexOf('select=id,name') === 0) commitHeld();
      return J(DB.rows);
    }
    if (req.method === 'POST') {
      let r = b ? JSON.parse(b) : null;
      const arr = Array.isArray(r) ? r : [r];
      posts.push({ body: arr[0] });
      if (HOLD.on && !HOLD.taken) {
        /* 扣住第一笔 POST：不落库、不应答，等他端查询/第二笔 POST 触发放行 */
        HOLD.taken = true;
        HOLD.heldRow = mkRow(arr[0]);
        HOLD.heldRes = res;
        return;
      }
      if (HOLD.on && HOLD.taken && !HOLD.released) commitHeld(); /* 旧版第二笔 POST：先放行第一笔 */
      const out = arr.map(x => { const row = mkRow(x); DB.rows.push(row); return row; });
      return J(out);
    }
    if (req.method === 'PATCH') {
      const id = idm ? decodeURIComponent(idm[1]) : '';
      const p = b ? JSON.parse(b) : {};
      patches.push({ id: id, body: p });
      const out = [];
      DB.rows.forEach((row, i) => { if (row.id === id) { DB.rows[i] = Object.assign({}, row, p, { updated_at: new Date().toISOString() }); out.push(DB.rows[i]); } });
      return J(out);
    }
    if (req.method === 'DELETE') {
      const id = idm ? decodeURIComponent(idm[1]) : '';
      deletes.push({ id: id });
      DB.rows = DB.rows.filter(r => r.id !== id);
      res.writeHead(204); return res.end();
    }
    J({ error: 'method ' + req.method });
  });
}

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u === '/rest/v1/rpc/fn_node_copy') return readBody(b => nodeCopyRpc(res, b));
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    return readBody(b => { const r = RPCS[fn]; J(typeof r === 'function' ? r(b) : (r || { ok: true })); });
  }
  if (u === '/rest/v1/mount_links') return mountLinks(req, res, req.url);
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') return J({});
    return J(pick(u.split('/rest/v1/')[1]) || []);
  }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
});

const out = [];
let fails = 0;
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };
const pageErrs = [];
function mkErrs(p) {
  p.on('pageerror', e => pageErrs.push('pageerror:' + e.message));
  p.on('console', m2 => { if (m2.type() === 'error' && m2.text().indexOf('Failed to load resource') < 0) pageErrs.push('console:' + m2.text()); });
}
async function ready(p, probe) {
  try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 30000 }); } catch (e) { }
  try { await p.waitForFunction((pr) => window.ZF_B359 && window.ZF_B359.version === 'b359', { timeout: 10000 }, probe); } catch (e) { }
  await wait(800);
}
function seedLogin(p) {
  return p.evaluateOnNewDocument(() => {
    localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
  });
}
async function freshBrowser() {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], protocolTimeout: 600000 });
  const p = await b.newPage();
  await p.setViewport({ width: 1440, height: 900 });
  mkErrs(p);
  await seedLogin(p);
  return { b, p };
}
function seedRowsInDb() {
  return DB.rows.filter(r => /(^|\/)six-sigma-ch1\.html$/i.test(String(r.url || '')));
}
async function flagOf(p) {
  return p.evaluate(() => { try { return JSON.parse(localStorage.getItem('zf.b359.v1') || 'null'); } catch (e) { return null; } });
}

(async () => {
  await new Promise(r => srv.listen(PORT, r));

  /* ================= T0 源码锚 ================= */
  ok('T0a', MB359.indexOf('function srvSeedRows(') >= 0, 'mod-b359 缺 srvSeedRows 定义');
  ok('T0b', (MB359.match(/srvSeedRows\(\)\.then/g) || []).length >= 2, 'srvSeedRows 插前查/插后对账调用不足 2 处');
  ok('T0c', MB359.indexOf('批381 BUG-308') >= 0, 'mod-b359 缺批381注记');
  ok('T0d', MB91.indexOf("if (m.indexOf('重号') >= 0)") >= 0 && MB91.indexOf('doCopyPrecheck();') >= 0, 'b91 既有重号分支锚丢失（本批不改 b91）');
  ok('T0e', HANDBOOK.indexOf('批次381 新增锚') >= 0 && HANDBOOK.indexOf('conflicts 检测口径') >= 0, '手册缺批次381锚节');
  let sqlInRepo = false, markerInRepo = false;
  try {
    const sqlDir = path.join(DIST, 'sql');
    if (fs.existsSync(sqlDir)) sqlInRepo = fs.readdirSync(sqlDir).some(f => /^053_/.test(f));
    const grepTargets = ['app', 'sql', 'index.html'];
    grepTargets.forEach(t => {
      const p2 = path.join(DIST, t);
      if (!fs.existsSync(p2)) return;
      const walk = (fp) => {
        const st = fs.statSync(fp);
        if (st.isDirectory()) return fs.readdirSync(fp).forEach(x => walk(path.join(fp, x)));
        if (/\.(js|html)$/.test(fp) && fs.readFileSync(fp, 'utf8').indexOf('zf53_rename_guard') >= 0) markerInRepo = true;
      };
      walk(p2);
    });
  } catch (e) { }
  ok('T0f', sqlInRepo && !markerInRepo, 'SQL #53 终稿应在仓库且无草稿标记（sqlInRepo=' + sqlInRepo + ', marker=' + markerInRepo + '）');

  /* ================= T1 BUG-309 前端契约：服务端 raise → b91 重号分支 ================= */
  {
    const { b, p } = await freshBrowser();
    await p.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'networkidle2', timeout: 60000 });
    await ready(p);
    const opened = await p.evaluate((id) => { window.ZF_MOD.api.openNode(id); return true; }, NODE_ID);
    await wait(2500);
    const btnOpen = await p.waitForFunction(() => { const b2 = document.querySelector('[data-b91-act="copy-open"]'); if (b2) { b2.click(); return true; } return false; }, { timeout: 20000 }).then(() => true).catch(() => false);
    ok('T1a', opened && btnOpen, '复制弹窗打开失败');
    /* 预检（写 ctx.pre）→ 改名区出现（预填「9-副本」） */
    await p.waitForFunction(() => { const b2 = document.querySelector('[data-b91-act="copy-precheck"]'); if (b2) { b2.click(); return true; } return false; }, { timeout: 15000 }).catch(() => { });
    const rnShown = await p.waitForFunction(() => !!document.querySelector('#zfB91CopyNewNumber'), { timeout: 15000 }).then(() => true).catch(() => false);
    ok('T1b', rnShown, '重号改名区未出现');
    /* 用户人为把改名框改成同父同模块已存在编号「9」（BUG-309 的 QA 复现形态） */
    await p.evaluate(() => { const i = document.querySelector('#zfB91CopyNewNumber'); if (i) { i.value = '9'; i.dispatchEvent(new Event('input', { bubbles: true })); } });
    const dryBefore = copyCalls.filter(c => c.dry).length;
    await p.evaluate(() => { const b2 = document.querySelector('#zfB91Copy [data-b91-act="copy-confirm"]'); if (b2) b2.click(); });
    /* 等服务端 raise 后分支落定：toast 含重号 + 预检重跑（dry 调用数 +1）+ 按钮恢复 */
    const raised = await p.waitForFunction((msg) => {
      const t = Array.from(document.querySelectorAll('.toast-container .toast')).map(x => x.textContent || '').join('|');
      return t.indexOf('重号') >= 0 && t.indexOf('「9」') >= 0;
    }, { timeout: 15000 }).then(() => true).catch(() => false);
    ok('T1c', raised, '服务端 raise 后 toast 未含「重号」与冲突编号');
    await wait(1500);
    const realCalls = copyCalls.filter(c => !c.dry);
    const lastReal = realCalls[realCalls.length - 1];
    ok('T1d', !!(lastReal && lastReal.renames && lastReal.renames[NODE_ID] && lastReal.renames[NODE_ID].number === '9'),
      '实跑 renames 未携带用户显式编号「9」：' + JSON.stringify(lastReal && lastReal.renames));
    const dryAfter = copyCalls.filter(c => c.dry).length;
    ok('T1e', dryAfter > dryBefore, '重号分支未自动重跑预检（dry ' + dryBefore + '→' + dryAfter + '）');
    const btnState = await p.evaluate(() => {
      const b2 = document.querySelector('#zfB91Copy [data-b91-act="copy-confirm"]');
      return b2 ? { disabled: b2.disabled, text: (b2.textContent || '').trim() } : null;
    });
    ok('T1f', !!(btnState && btnState.disabled === false && btnState.text === '确认复制'),
      '按钮未恢复：' + JSON.stringify(btnState));
    /* 改名区在重跑的预检里仍在（冲突仍在），弹窗未关 */
    const stillOpen = await p.evaluate(() => !!document.querySelector('#zfB91CopyNewNumber'));
    ok('T1g', stillOpen, '重跑预检后改名区应仍在（冲突未消）');
    await b.close();
  }

  /* ================= T2 BUG-308 双会话竞态：零重复种子 ================= */
  {
    DB.rows = []; posts.length = 0; deletes.length = 0; patches.length = 0;
    HOLD.on = true; HOLD.taken = false; HOLD.released = false;
    const A = await freshBrowser();
    await A.p.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'networkidle2', timeout: 60000 });
    await ready(A.p);
    /* 等会话A 的播种 POST 被屏障扣住（新代码：插前查过后才发 POST；旧代码：直接发 POST） */
    let heldOk = true;
    try { await A.p.waitForFunction(() => false, { timeout: 1 }); } catch (e) { } /* noop */
    const t0 = Date.now();
    while (posts.length < 1 && Date.now() - t0 < 25000) await wait(200);
    ok('T2a', posts.length >= 1, '会话A 未发起播种 POST（屏障无对象）');
    /* 会话B 全新浏览器进场：b355 首拉看到 0 行（A 的 POST 被扣未落库）→ 旧版双播种的竞态窗 */
    const B = await freshBrowser();
    await B.p.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'networkidle2', timeout: 60000 });
    await ready(B.p);
    /* 等屏障释放（新代码：B 的插前实况查询触发；旧代码：B 的第二笔 POST 触发） */
    const t1 = Date.now();
    while (!HOLD.released && Date.now() - t1 < 30000) await wait(250);
    await wait(4000); /* 收编/对账/自愈链落定 */
    ok('T2b', HOLD.released, '屏障 30s 未释放（B 既未插前查询也未再 POST——异常路径）');
    ok('T2c', posts.length === 1, '竞态窗内出现第二笔播种 POST（双播种）：posts=' + posts.length);
    ok('T2d', seedRowsInDb().length === 1, '桩库终态种子行数≠1：' + seedRowsInDb().length);
    ok('T2e', deletes.length === 0, '新代码不应走到 DELETE 自愈（收编路径零删除）：deletes=' + deletes.length);
    const flagB = await flagOf(B.p), flagA = await flagOf(A.p);
    ok('T2f', !!(flagB && flagB.seeded === true), '会话B 未收编置 flag：' + JSON.stringify(flagB));
    ok('T2g', !!(flagA && flagA.seeded === true), '会话A 未置 flag：' + JSON.stringify(flagA));
    await A.b.close(); await B.b.close();
    HOLD.on = false;
  }

  /* ================= T3 服务端已有种子 → 收编不播（回归） ================= */
  {
    DB.rows = [mkRow({ name: '六西格玛 · 第一章', url: SEED_URL, description: '', category: '学习文件', sort: 0, created_at: iso(3600e3) })];
    posts.length = 0; deletes.length = 0;
    const { b, p } = await freshBrowser();
    await p.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'networkidle2', timeout: 60000 });
    await ready(p);
    await wait(4000);
    ok('T3a', posts.length === 0, '服务端已有种子仍发 POST：posts=' + posts.length);
    ok('T3b', seedRowsInDb().length === 1, '种子行数异常：' + seedRowsInDb().length);
    const f = await flagOf(p);
    ok('T3c', !!(f && f.seeded === true), '未收编置 flag：' + JSON.stringify(f));
    const hidden = await p.evaluate(() => window.ZF_B359 && window.ZF_B359.hidden());
    ok('T3d', hidden === true, '内置项未隐藏');
    await b.close();
  }

  /* ================= T4 正常播种回归 ================= */
  {
    DB.rows = []; posts.length = 0; deletes.length = 0;
    const { b, p } = await freshBrowser();
    await p.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'networkidle2', timeout: 60000 });
    await ready(p);
    await wait(5000);
    ok('T4a', posts.length === 1, '正常路径 POST 数≠1：' + posts.length);
    const pl = posts[0] && posts[0].body || {};
    ok('T4b', pl.name === '六西格玛 · 第一章' && pl.url === SEED_URL && pl.category === '学习文件',
      '播种载荷五要素不符：' + JSON.stringify(pl));
    ok('T4c', seedRowsInDb().length === 1, '播种后种子行数≠1：' + seedRowsInDb().length);
    const f = await flagOf(p);
    ok('T4d', !!(f && f.seeded === true), '未置 flag：' + JSON.stringify(f));
    const hidden = await p.evaluate(() => window.ZF_B359 && window.ZF_B359.hidden());
    ok('T4e', hidden === true, '内置项未隐藏');
    await b.close();
  }

  /* ================= T5 dedupeNow 自愈回归：预置 2 条 → 删晚留早 ================= */
  {
    const early = mkRow({ name: '六西格玛 · 第一章', url: SEED_URL, category: '学习文件', sort: 0, created_at: iso(7200e3) });
    const late = mkRow({ name: '六西格玛 · 第一章', url: SEED_URL, category: '学习文件', sort: 0, created_at: iso(3600e3) });
    DB.rows = [early, late]; posts.length = 0; deletes.length = 0;
    const { b, p } = await freshBrowser();
    await p.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'networkidle2', timeout: 60000 });
    await ready(p);
    await wait(5000);
    ok('T5a', posts.length === 0, '双种子场景不应再 POST：posts=' + posts.length);
    ok('T5b', deletes.length === 1, 'dedupeNow 未发 DELETE：deletes=' + deletes.length);
    const left = seedRowsInDb();
    ok('T5c', left.length === 1 && left[0].id === early.id, '终态应留最早一条：' + JSON.stringify(left.map(r => r.id)) + ' early=' + early.id);
    await b.close();
  }

  /* ================= T6 零 JS 异常 ================= */
  ok('T6', pageErrs.length === 0, pageErrs.slice(0, 4).join(' ; '));

  srv.close();
  console.log(fails === 0 ? 'SMOKE_B381 ALL PASS (' + out.length + ' checks)' : 'SMOKE_B381 FAILS: ' + fails + '/' + out.length);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
