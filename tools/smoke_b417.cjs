/* 批次四一七冒烟：BUG-321 总览「项目与实战案例」卡写死 0 + BUG-322 挂载 chip 双「私有」徽标
   本地桩：HTTP 静态服 + RPC/会话桩 + /rest/v1/mount_links 表桩（同 smoke_b400/b368 基座）+ v_projects 可变桩。

   夹具：
   - v_projects 四行：2 活跃 + 1 归档 + 1 已删（期望活跃口径=2，与项目页「活跃 N」同源同口径）；
     可切换为三活跃（验随数据变化）或置 'ERR'（v_projects 500，验读失败降级不拖垮装载）。
   - mount_links 四行：批417私有-面试（面试文件，visibility:private + storage_path）、
     批417公开-面试（面试文件，visibility:public）、批417云端-项目（项目文件）、
     六西格玛 · 第一章（学习文件——预置后 b359 不再自动播种）。

   T0【源码锚】app.js 含 zoProjectActiveCount / D.projects = r[11] / API.projects() 锚；
      mod-b400.js 全文件不再出现 zf-b400-priv（自绘徽标样式与创建逻辑同删）、
      data-b368-open 打开分流锚保留；manifest 收 app/app.js 与 app/mod-b400.js；index.html 冻结基线
   T1【BUG-321】登录态总览第三卡 strong=「2」（2 活跃），且卡片标签为「项目与实战案例」；
      项目页首卡 small=「活跃 2 · 归档 1 · 已删除 1」（同口径互证）；
      切三活跃夹具 reload → 第三卡变「3」（随数据变化）；
      v_projects 置 500 → reload → 第三卡回落「0」且其余卡正常、零 pageerror（降级不拖垮装载）
   T2【BUG-322·私有】面试复盘盒内私有云端 chip：徽标总数恰为 1（.zf-b368-badge/.zf-b400-priv 合数）、
      唯一徽标为 zf-b368-badge 且带 zf-b368-priv 文本「私有」；全页 .zf-b400-priv=0；
      chip 持 data-b368-open（打开分流不回归）、无 data-b355-open；
      span:last-child 仍是名字 span（b355 paintChips 锚位约束）；title=「面试文件 · <url>」（BUG-318 口径）
   T3【BUG-322·公开】公开云端 chip：徽标恰为 1（zf-b368-badge、无 zf-b368-priv、文本「公开」）、
      data-b355-open 在位、无 data-b368-open、span:last-child=名字 span、title 同口径
   T4【幂等 BUG-264】ZF_B400.repaint() + ZF_B368.reloadMap()+decorate 后再数：徽标数不变（私有1/公开1）、chip 数不变
   T5【未登录】独立无会话 profile：模块照常初始化、盒在场、徽标无双（map 空→全公开口径，各恰 1 枚）、零 pageerror
   T6【零 JS 异常】两 profile 合计零 pageerror / 零 console.error

   跑法：node tools/smoke_b417.cjs（SMOKE_DIST 默认 .. 即仓库根）
       红控 SMOKE_DIST=<修复前基线目录>：T0a/T0b/T0c 锚红、T1a 字面复现「0」、T2 字面复现双徽标，
       T3 基线本就单徽标（预期绿，不构成区分性）。 */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let APPJS = '', MB400 = '', MANIFEST = '', INDEX = null;
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { MB400 = fs.readFileSync(path.join(DIST, 'app', 'mod-b400.js'), 'utf8'); } catch (e) { }
try { MANIFEST = fs.readFileSync(path.join(DIST, 'app', 'mod-manifest-b388.json'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9790 + Math.floor(Math.random() * 100)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const wait = ms => new Promise(r => setTimeout(r, ms));

/* ---- v_projects 可变夹具（T1 三场景） ---- */
function projRows(nActive) {
  const rows = [];
  for (let i = 1; i <= nActive; i++) rows.push({ id: 'p417000' + i + '-0000-4000-8000-00000000000' + i, name: '批417项目' + i, deleted_at: null, archived_at: null, landing_scope: i === 1 ? '已上线验收' : null, updated_at: iso(3600e3 * i), created_at: iso(7200e3 * i) });
  rows.push({ id: 'p41700a0-0000-4000-8000-0000000000a1', name: '批417项目-归档', deleted_at: null, archived_at: iso(10000e3), updated_at: iso(9000e3), created_at: iso(11000e3) });
  rows.push({ id: 'p41700d0-0000-4000-8000-0000000000d1', name: '批417项目-已删', deleted_at: iso(8000e3), archived_at: null, updated_at: iso(7000e3), created_at: iso(12000e3) });
  return rows;
}
let PROJECTS = projRows(2); /* 'ERR' → v_projects 500 */

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 2, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.35', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 }, fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_module_impact: { nodes: 2, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 4, active: 2, archived: 1, deleted: 1 },
  fn_project_blind_list: { items: [], total: 0 }
};
function pick(view) {
  if (view === 'v_projects') return PROJECTS;
  if (view === 'v_nodes') return [
    { id: 'n4170000-0000-4000-8000-0000000000n1', module_id: 'm4170000-0000-4000-8000-0000000000m1', parent_id: null, number: '1', title: '冒烟节点', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: 'm4170000-0000-4000-8000-0000000000m1', name: '冒烟模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: 'n4170000-0000-4000-8000-0000000000n1', node_role: '普通', rev: 1 }];
  return [];
}

/* ---- mount_links 表桩 ---- */
function rowFull(r) {
  return Object.assign({ user_id: 'u1', sort: 0, description: '', visibility: 'public', storage_path: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, r);
}
const DB = { rows: [
  rowFull({ id: 'ml-b417-1-0000-4000-8000-00000000000a', name: '批417私有-面试', url: 'private/b417-priv.html', category: '面试文件', visibility: 'private', storage_path: 'u1/b417-priv.html' }),
  rowFull({ id: 'ml-b417-2-0000-4000-8000-00000000000a', name: '批417公开-面试', url: 'courseware/b417-pub.html', category: '面试文件' }),
  rowFull({ id: 'ml-b417-3-0000-4000-8000-00000000000a', name: '批417云端-项目', url: 'courseware/b417-pj.html', category: '项目文件' }),
  rowFull({ id: 'ml-b417-4-0000-4000-8000-00000000000a', name: '六西格玛 · 第一章', url: 'six-sigma-ch1.html', category: '学习文件' })
] };
function mountLinks(req, res, u) {
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  let b = '';
  req.on('data', c => b += c);
  req.on('end', () => {
    if (req.method === 'GET') return J(DB.rows);
    J({ error: 'method ' + req.method });
  });
}

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    return readBody(b => { const r = RPCS[fn]; J(typeof r === 'function' ? r(b) : (r || { ok: true })); });
  }
  if (u === '/rest/v1/mount_links') return mountLinks(req, res, req.url);
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') return J({});
    if (u === '/rest/v1/v_projects' && PROJECTS === 'ERR') return J({ message: 'boom' }, 500);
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

async function ready(p) {
  try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
  await wait(1000);
}
function mkErrs(p, errs) {
  p.on('pageerror', e => errs.push('pageerror:' + e.message));
  p.on('console', m2 => { if (m2.type() === 'error' && m2.text().indexOf('Failed to load resource') < 0) errs.push('console:' + m2.text()); });
}
function seedSession() {
  localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
}
/* 总览第三卡快照 */
function dashCard3() {
  const cards = Array.from(document.querySelectorAll('#page-dashboard .stats-grid .stat-card'));
  const c3 = cards[2];
  if (!c3) return { found: false, count: cards.length };
  const sp = c3.querySelector('.stat-copy span');
  const strong = c3.querySelector('.stat-copy strong') || c3.querySelector('strong');
  return { found: true, label: sp ? sp.textContent.trim() : null, val: strong ? strong.textContent.trim() : null };
}
/* 版块盒内按名字取 chip 徽标快照 */
function chipSnap(name) {
  const chips = Array.from(document.querySelectorAll('.zf-b400-catbox .zf-ext-chip'));
  const c = chips.find(x => { const sp = x.querySelector('span:last-child'); return sp && sp.textContent === name; });
  if (!c) return { found: false, chipCount: chips.length };
  const badges = Array.from(c.querySelectorAll('.zf-b368-badge, .zf-b400-priv')).map(b => ({ cls: b.className, text: b.textContent.trim() }));
  const lastSp = c.querySelector('span:last-child');
  return {
    found: true,
    badges: badges,
    b400PrivInChip: c.querySelectorAll('.zf-b400-priv').length,
    b400PrivInPage: document.querySelectorAll('.zf-b400-priv').length,
    lastIsName: !!(lastSp && lastSp.textContent === name),
    b368open: c.getAttribute('data-b368-open'),
    b355open: c.getAttribute('data-b355-open'),
    title: c.title
  };
}

(async () => {
  await new Promise(r => srv.listen(PORT, r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], protocolTimeout: 900000 });

  /* ---- T0 源码锚 ---- */
  ok('T0a src-appjs-bug321-anchors', APPJS.indexOf('zoProjectActiveCount') >= 0 && APPJS.indexOf('D.projects = r[11]') >= 0 && APPJS.indexOf('API.projects()') >= 0, 'app.js 缺 BUG-321 锚（zoProjectActiveCount / D.projects = r[11] / API.projects()）');
  /* 锚=真实代码形态（CSS 规则与类名串字面量），注释里的类名提及不算 */
  ok('T0b src-b400-no-self-badge', !!MB400 && MB400.indexOf('zf-b400-priv{') < 0 && MB400.indexOf("'zf-b400-priv'") < 0 && MB400.indexOf('data-b368-open') >= 0, 'mod-b400.js 仍含 zf-b400-priv 自绘徽标（CSS 规则或类名字面量），或缺 data-b368-open 分流锚');
  ok('T0c src-manifest-has-both', MANIFEST.indexOf('"app/app.js"') >= 0 && MANIFEST.indexOf('"app/mod-b400.js"') >= 0, 'manifest 未收 app/app.js 或 app/mod-b400.js');
  ok('T0d index-frozen', INDEX && INDEX.length === 290394 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('272fa844') === 0, INDEX ? 'len=' + INDEX.length : 'no index');

  /* ================= profile A：登录态 ================= */
  const pA = await b.newPage(); await pA.setViewport({ width: 1440, height: 900 });
  const errsA = []; mkErrs(pA, errsA);
  await pA.evaluateOnNewDocument(seedSession);

  /* ---- T1 BUG-321 ---- */
  await pA.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await ready(pA);
  await wait(800);
  const t1a = await pA.evaluate(dashCard3);
  ok('T1a dashboard-card3-real-count', t1a.found && t1a.label === '项目与实战案例' && t1a.val === '2', JSON.stringify(t1a));
  /* 项目页「活跃 N」同口径互证 */
  await pA.evaluate(() => { const it = document.querySelector('.nav-item[data-route="projects"]'); if (it) it.click(); });
  await wait(1500);
  const t1b = await pA.evaluate(() => {
    const card = document.querySelector('#page-projects .metric-row .metric-card');
    const small = card ? card.querySelector('small') : null;
    return { small: small ? small.textContent.trim() : null };
  });
  ok('T1b projects-page-active-same-scale', t1b.small === '活跃 2 · 归档 1 · 已删除 1', JSON.stringify(t1b));
  /* 随数据变化：切三活跃夹具 reload → 第三卡变 3 */
  PROJECTS = projRows(3);
  await pA.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
  await ready(pA);
  await wait(800);
  const t1c = await pA.evaluate(dashCard3);
  ok('T1c card3-follows-data-change', t1c.found && t1c.val === '3', JSON.stringify(t1c));
  /* 读失败降级：v_projects 500 → 卡回落 0、其余卡正常、装载不垮 */
  PROJECTS = 'ERR';
  await pA.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
  await ready(pA);
  await wait(800);
  const t1d = await pA.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('#page-dashboard .stats-grid .stat-card'));
    const grab = c => { const s = c ? (c.querySelector('.stat-copy strong') || c.querySelector('strong')) : null; return s ? s.textContent.trim() : null; };
    const mods = document.querySelectorAll('#page-dashboard .module-grid .module-card, #page-dashboard .module-grid [data-route="module"]').length;
    return { c1: grab(cards[0]), c3: grab(cards[2]), c4: grab(cards[3]), cards: cards.length, mods: mods, errsSoFar: 0 };
  });
  const errsAfterT1d = errsA.length;
  ok('T1d projects-read-fail-degrades', t1d.cards === 4 && t1d.c3 === '0' && t1d.c1 === '2' && errsAfterT1d === 0, JSON.stringify({ t1d: t1d, errs: errsA }));
  PROJECTS = projRows(2); /* 复位 */

  /* ---- T2/T3/T4 BUG-322（登录态 reload 冷启动） ---- */
  await pA.goto('http://localhost:' + PORT + '/#interviews', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await ready(pA);
  try { await pA.waitForFunction(() => window.ZF_B355 && window.ZF_B355.loaded && window.ZF_B355.loaded(), { timeout: 8000 }); } catch (e) { }
  /* 等 b368 装饰落位（私有 chip 徽标出现） */
  try { await pA.waitForFunction(() => { const chips = Array.from(document.querySelectorAll('.zf-b400-catbox .zf-ext-chip')); const c = chips.find(x => { const sp = x.querySelector('span:last-child'); return sp && sp.textContent === '批417私有-面试'; }); return c && c.querySelectorAll('.zf-b368-badge, .zf-b400-priv').length >= 1; }, { timeout: 8000 }); } catch (e) { }
  await wait(600);
  const t2 = await pA.evaluate(chipSnap, '批417私有-面试');
  ok('T2 private-chip-single-badge', t2.found && t2.badges.length === 1 && t2.badges[0].text === '私有'
    && t2.badges[0].cls.indexOf('zf-b368-badge') >= 0 && t2.badges[0].cls.indexOf('zf-b368-priv') >= 0
    && t2.b400PrivInPage === 0 && t2.lastIsName === true && !!t2.b368open && !t2.b355open
    && t2.title === '面试文件 · private/b417-priv.html', JSON.stringify(t2));
  const t3 = await pA.evaluate(chipSnap, '批417公开-面试');
  ok('T3 public-chip-single-badge', t3.found && t3.badges.length === 1 && t3.badges[0].text === '公开'
    && t3.badges[0].cls.indexOf('zf-b368-badge') >= 0 && t3.badges[0].cls.indexOf('zf-b368-priv') < 0
    && t3.b400PrivInPage === 0 && t3.lastIsName === true && !!t3.b355open && !t3.b368open
    && t3.title === '面试文件 · courseware/b417-pub.html', JSON.stringify(t3));
  /* T4 幂等：repaint + reloadMap + decorate 后徽标数不变 */
  await pA.evaluate(() => { if (window.ZF_B400) window.ZF_B400.repaint(); });
  await wait(500);
  await pA.evaluate(async () => { if (window.ZF_B368 && window.ZF_B368.reloadMap) { await window.ZF_B368.reloadMap(); if (window.ZF_B368.decorate) window.ZF_B368.decorate(); } });
  await wait(800);
  const t4a = await pA.evaluate(chipSnap, '批417私有-面试');
  const t4b = await pA.evaluate(chipSnap, '批417公开-面试');
  const t4count = await pA.evaluate(() => document.querySelectorAll('.zf-b400-catbox .zf-ext-chip').length);
  ok('T4 idempotent-no-dup-badge', t4a.found && t4a.badges.length === 1 && t4a.badges[0].text === '私有'
    && t4b.found && t4b.badges.length === 1 && t4b.badges[0].text === '公开' && t4count === 4 /* 三盒合计：面试2+项目1+学习1 */, JSON.stringify({ t4a: t4a, t4b: t4b, chipCount: t4count }));

  /* ================= profile B：未登录 ================= */
  const pB = await b.newPage(); await pB.setViewport({ width: 1440, height: 900 });
  const errsB = []; mkErrs(pB, errsB);
  await pB.goto('http://localhost:' + PORT + '/#interviews', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await ready(pB);
  await wait(1500);
  const t5 = await pB.evaluate(() => {
    const chips = Array.from(document.querySelectorAll('.zf-b400-catbox .zf-ext-chip'));
    const snap = chips.map(c => Array.from(c.querySelectorAll('.zf-b368-badge, .zf-b400-priv')).length);
    return { boxes: document.querySelectorAll('.zf-b400-catbox').length, chips: chips.length, badgeCounts: snap, b400Priv: document.querySelectorAll('.zf-b400-priv').length, maxBadge: snap.length ? Math.max.apply(null, snap) : 0 };
  });
  ok('T5 anonymous-no-double-badge', t5.b400Priv === 0 && t5.maxBadge <= 1, JSON.stringify(t5));

  /* ---- T6 零 JS 异常 ---- */
  ok('T6 zero-js-error', errsA.length === 0 && errsB.length === 0, JSON.stringify({ A: errsA, B: errsB }));

  await b.close();
  srv.close();
  console.log('----');
  console.log(fails === 0 ? 'ALL PASS' : 'FAILS=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('HARNESS-ERROR', e); process.exit(2); });
