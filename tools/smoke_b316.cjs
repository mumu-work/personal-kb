/* 批次三一六 冒烟（BUG-278 真实点击项目行未落 project_open 修复 + BUG-280/281 核查佐证）

   根因（批303 QA 定位）：app/mod-project.js bind() 的 document 捕获监听直调闭包内私有
   openDetail，绕过 mod-b302 装在 window.ZF_M6.openDetail 上的 project_open 发射包装。
   修法：bind() 点击/键盘两路改经 openDetailViaFacade → window.ZF_M6.openDetail 门面
   （门面未就位时回落私有实现，行为等价）。

   T0【区分·源码锚】mod-project.js 含 openDetailViaFacade 且 bind 两路调用在位；
      index.html 冻结基线 289,862 字节未动；app.js 仍注册 b302
   T1【区分·验收主路径】真实坐标点击项目行 [data-zf-m6-open]（先量可见性再点）→
      桩收到 fn_event_add p_action=project_open、p_id=该项目（恰 1 次）+ hash 跳 #project-detail/<id>
   T2【区分】键盘 Enter 打开第二行项目 → 同样发射 project_open（不同对象，不受去重影响）
   T3【区分·验收①】点击后回 dashboard：「最近打开」栏首行 = 打开项目「该项目」
      （红控基线：无事件落库，首行停留在旧 node_open —— 字面复现 BUG-278 现象）
   T4【两侧不变量】b302 包装链不回退：ZF_M6.openDetail 带 __zfb302 标记；
      真实点击树节点 → fn_node_open 落桩；ZF_M7.openQuestion 仍发射 interview_open
   T5【两侧不变量】门面缺席回落：delete window.ZF_M6 后点击项目行仍正常跳转、零异常
   T6【两侧不变量】全程零 JS 异常

   跑法：node tools/smoke_b316.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=<修复前基线目录>（如 /tmp/dist_b316_pre，git archive/改前快照构造），
       T0a/T1/T2/T3 预期红且全程不中断，T4/T5/T6 绿。 */
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let APPJS = '', MPROJ = '', INDEX = null;
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { MPROJ = fs.readFileSync(path.join(DIST, 'app', 'mod-project.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9850 + Math.floor(Math.random() * 100)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const wait = ms => new Promise(r => setTimeout(r, ms));

const N1 = 'n3160000-0000-4000-8000-0000000000n1';
const N2 = 'n3160000-0000-4000-8000-0000000000n2';
const P1 = 'p3160000-0000-4000-8000-0000000000p1';
const P2 = 'p3160000-0000-4000-8000-0000000000p2';
const Q1 = 'q3160000-0000-4000-8000-0000000000q1';
const M1 = 'm3160000-0000-4000-8000-0000000000m1';

/* 事件窗口（新→旧）；桩写操作会 unshift 进来。
   首条非探针打开类 = e01 node_open —— 红控基线下点击项目行不落事件，首行停在这条（字面复现）。 */
const EVENTS = [
  { id: 'e01', action: 'node_open', object_type: 'nodes', object_id: N1, created_at: iso(60e3), detail: { route: 'knowledge', nodeTitle: 'OEE 指标口径' } },
  { id: 'e02', action: 'update', object_type: 'node', object_id: N1, created_at: iso(120e3), detail: { nodeTitle: 'OEE 指标口径', field: 'bookmark_note' } },
  { id: 'e03', action: 'project_open', object_type: 'project', object_id: 'p3160000-0000-4000-8000-0000000000p9', created_at: iso(180e3), detail: { route: 'projects', title: '历史项目' } },
  { id: 'e04', action: 'interview_open', object_type: 'interview', object_id: Q1, created_at: iso(240e3), detail: { route: 'interviews', title: '主键映射冲突怎么裁决' } },
  { id: 'e05', action: 'project_open', object_type: 'project', object_id: '00000000-0000-0000-0000-000000000000', created_at: iso(30e3), detail: { probe: true } }
];
const EVENT_CALLS = []; /* fn_event_add / fn_node_open 落桩记录 */

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 2, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 },
  fn_node_open: (b) => { const p = JSON.parse(b || '{}');
    EVENTS.unshift({ id: 'eN' + EVENTS.length, action: 'node_open', object_type: 'nodes', object_id: p.p_node, created_at: new Date().toISOString(), detail: p.p_detail || {} });
    EVENT_CALLS.push({ fn: 'fn_node_open', body: p }); return { ok: true }; },
  fn_event_add: (b) => { const p = JSON.parse(b || '{}');
    EVENTS.unshift({ id: 'eX' + EVENTS.length, action: p.p_action, object_type: p.p_object, object_id: p.p_id, created_at: new Date().toISOString(), detail: p.p_detail || {} });
    EVENT_CALLS.push({ fn: 'fn_event_add', body: p }); return { ok: true }; },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_module_impact: { nodes: 2, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 2, active: 2, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 }
};
function pick(view) {
  if (view === 'v_nodes') return [
    { id: N1, module_id: M1, parent_id: null, number: '1', title: 'OEE 指标口径', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
    { id: N2, module_id: M1, parent_id: null, number: '2', title: '停机时间口径', sort_index: 2, rev: 1, status: '在学', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: M1, name: '冒烟模块', intro: 'x', node_count: 2, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: N1, node_role: '普通', rev: 1 }, { id: N2, node_role: '普通', rev: 1 }];
  if (view === 'v_events') return EVENTS.slice(0, 60);
  if (view === 'v_projects') return [
    { id: P1, name: '质量数据看板优化', company: '海信', status: 'active', deleted_at: null, archived_at: null, start_date: '2026-12-01', end_date: '2026-12-31', rev: 1, updated_at: iso(3600e3), created_at: iso(7200e3) },
    { id: P2, name: '换型节拍压降', company: '海信', status: 'active', deleted_at: null, archived_at: null, start_date: '2026-12-05', end_date: '2026-12-30', rev: 1, updated_at: iso(7200e3), created_at: iso(8200e3) }];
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
    return readBody(b => { const r = RPCS[fn]; J(typeof r === 'function' ? r(b) : (r || { ok: true })); });
  }
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') return J({});
    return J(pick(u.split('/rest/v1/')[1]) || []);
  }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
});

srv.listen(PORT, '127.0.0.1');

const out = [];
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };
let fails = 0;

(async () => {
  /* ---- T0 源码锚（不进浏览器） ---- */
  const bindSeg = MPROJ.slice(MPROJ.indexOf('function bind()'), MPROJ.indexOf('function bind()') + 3000);
  ok('T0a mod-project.js 含 openDetailViaFacade 且 bind 两路经门面',
    MPROJ.includes('function openDetailViaFacade(') &&
    (bindSeg.match(/openDetailViaFacade\(/g) || []).length >= 2,
    String((bindSeg.match(/openDetailViaFacade\(/g) || []).length));
  ok('T0b app.js 注册 b302（包装方未摘）', /'b302'/.test(APPJS));
  ok('T0c index.html 冻结基线未动', INDEX && INDEX.length === 289862, INDEX && INDEX.length);

  const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const jsErrs = [];
  page.on('pageerror', e => jsErrs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/net::|favicon|404/.test(m.text())) jsErrs.push('console: ' + m.text()); });

  await page.goto('http://localhost:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  /* 登录（桩 auth） */
  await page.waitForFunction(() => window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput'), { timeout: 60000 });
  await page.type('#lockEmailInput', 'a@b.c');
  await page.type('#lockPasswordInput', 'x');
  await page.click('#unlockBtn');
  await page.waitForFunction(() => !document.body.classList.contains('zf-locked'), { timeout: 60000 });
  await page.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 120000 });
  /* b302 包装就位（init 1.2s 兜底 + render 自愈重包；mod-project 尾注入后须等下一拍） */
  await page.evaluate(() => { location.hash = '#dashboard'; });
  await page.evaluate(() => { try { window.ZF_MOD.api.nav('dashboard'); } catch (e) {} });
  await page.waitForFunction(() => !!(window.ZF_M6 && window.ZF_M6.openDetail && window.ZF_M6.openDetail.__zfb302), { timeout: 30000 })
    .catch(() => {});

  /* ---- T4a 包装链不回退（前置判据，先取） ---- */
  const wrap = await page.evaluate(() => ({
    m6: !!(window.ZF_M6 && window.ZF_M6.openDetail && window.ZF_M6.openDetail.__zfb302),
    m7q: !!(window.ZF_M7 && window.ZF_M7.openQuestion && window.ZF_M7.openQuestion.__zfb302),
    m7s: !!(window.ZF_M7 && window.ZF_M7.openSession && window.ZF_M7.openSession.__zfb302)
  }));
  ok('T4a ZF_M6.openDetail / ZF_M7.openQuestion/openSession 包装在位', wrap.m6 && wrap.m7q && wrap.m7s, JSON.stringify(wrap));

  /* ---- 进项目列表 ---- */
  await page.evaluate(() => { location.hash = '#projects'; });
  await page.waitForFunction(() => document.querySelectorAll('[data-zf-m6-open]').length >= 2, { timeout: 30000 });
  await wait(500);

  /* ---- T1 真实坐标点击项目行（先量可见性再点） ---- */
  const row1 = await page.evaluate((pid) => {
    const el = document.querySelector('[data-zf-m6-open="' + pid + '"]');
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height,
      visible: st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0,
      hitSelf: !!(hit && (hit === el || el.contains(hit))) };
  }, P1);
  ok('T1a 项目行可见且坐标命中自身（前置判据）', !!(row1 && row1.visible && row1.hitSelf), JSON.stringify(row1));
  const before1 = EVENT_CALLS.length;
  if (row1 && row1.visible) await page.mouse.click(row1.x, row1.y);
  await wait(900);
  const st1 = await page.evaluate(() => ({ hash: location.hash, detailActive: !!document.querySelector('#page-project-detail.active') }));
  const calls1 = EVENT_CALLS.slice(before1).filter(c => c.fn === 'fn_event_add' && c.body.p_action === 'project_open' && c.body.p_id === P1);
  ok('T1b 真实点击后跳转 #project-detail/<id>', st1.hash === '#project-detail/' + P1 && st1.detailActive, JSON.stringify(st1));
  ok('T1c 真实点击落 project_open（恰 1 次、对象正确）', calls1.length === 1 && calls1[0].body.p_object === 'project',
    JSON.stringify(EVENT_CALLS.slice(before1).map(c => c.body)));

  /* ---- T2 键盘 Enter 打开第二行项目 ---- */
  await page.evaluate(() => { location.hash = '#projects'; });
  await page.waitForFunction(() => document.querySelectorAll('[data-zf-m6-open]').length >= 2, { timeout: 30000 });
  await wait(400);
  const before2 = EVENT_CALLS.length;
  await page.evaluate((pid) => {
    const el = document.querySelector('[data-zf-m6-open="' + pid + '"]');
    if (el) el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  }, P2);
  await wait(900);
  const st2 = await page.evaluate(() => ({ hash: location.hash }));
  const calls2 = EVENT_CALLS.slice(before2).filter(c => c.fn === 'fn_event_add' && c.body.p_action === 'project_open' && c.body.p_id === P2);
  ok('T2 键盘 Enter 打开亦落 project_open（P2）', st2.hash === '#project-detail/' + P2 && calls2.length === 1,
    JSON.stringify({ hash: st2.hash, calls: EVENT_CALLS.slice(before2).map(c => c.body) }));

  /* ---- T3 回 dashboard：打开栏首行 = 该项目 ---- */
  await page.evaluate(() => { location.hash = '#dashboard'; });
  await page.evaluate(() => { try { window.ZF_MOD.api.nav('dashboard'); } catch (e) {} });
  await wait(1500); /* observeDash class 翻转 → paint + refresh */
  const g3 = await page.evaluate(() => {
    const list = document.querySelector('#page-dashboard .activity-list');
    const rows = Array.from((list && list.querySelectorAll('.activity-item .activity-copy span')) || []).map(c => c.textContent || '');
    return rows;
  });
  /* T1 点 P1、T2 点 P2 —— 最新落库应为 P2，P1 紧随其后（红控基线：首行停留旧 node_open） */
  ok('T3 打开栏首行 = 最后点击的项目（P2 置首位、P1 次位）',
    g3.length > 1 && g3[0].indexOf('打开项目「换型节拍压降」') === 0 && g3[1].indexOf('打开项目「质量数据看板优化」') === 0,
    JSON.stringify(g3.slice(0, 3)));

  /* ---- T4b/c 不变量：node_open / interview_open 路径不回退 ---- */
  await page.evaluate(() => { location.hash = '#knowledge'; });
  await page.evaluate(() => { try { window.ZF_MOD.api.nav('knowledge'); } catch (e) {} });
  await page.waitForFunction(() => document.querySelectorAll('.tree-node').length > 0, { timeout: 30000 }).catch(() => {});
  await wait(500);
  /* node_open「换了才写」：当前节点默认已是首行，须点最后一个树节点保证换对象 */
  const tn = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('.tree-node'));
    const el = els[els.length - 1];
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, count: els.length,
      cur: (window.ZF_MOD && window.ZF_MOD.api && window.ZF_MOD.api.current) ? window.ZF_MOD.api.current.nodeId : '',
      visible: st.display !== 'none' && r.width > 0 && r.height > 0 };
  });
  const before4 = EVENT_CALLS.length;
  if (tn && tn.visible) await page.mouse.click(tn.x, tn.y);
  await wait(900);
  const nodeCalls = EVENT_CALLS.slice(before4).filter(c => c.fn === 'fn_node_open');
  ok('T4b 真实点击树节点仍走 fn_node_open（node_open 路径不回退）', !!(tn && tn.visible) && nodeCalls.length >= 1,
    JSON.stringify({ tn: tn, calls: EVENT_CALLS.slice(before4).map(c => c.fn) }));
  const before4c = EVENT_CALLS.length;
  await page.evaluate(() => { try { window.ZF_M7.openQuestion('q3160000-0000-4000-8000-0000000000q1'); } catch (e) {} });
  await wait(600);
  const ivCalls = EVENT_CALLS.slice(before4c).filter(c => c.fn === 'fn_event_add' && c.body.p_action === 'interview_open');
  ok('T4c ZF_M7.openQuestion 仍发射 interview_open（批302 路径不回退）', ivCalls.length === 1,
    JSON.stringify(EVENT_CALLS.slice(before4c).map(c => c.body)));

  /* ---- T5 门面缺席回落（删 ZF_M6 后点击仍跳转、零异常） ---- */
  await page.evaluate(() => { try { delete window.ZF_M6; } catch (e) { window.ZF_M6 = undefined; } });
  await page.evaluate(() => { location.hash = '#projects'; });
  await wait(600);
  const row5 = await page.evaluate((pid) => {
    const el = document.querySelector('[data-zf-m6-open="' + pid + '"]');
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, visible: r.width > 0 && r.height > 0 };
  }, P1);
  const errBefore = jsErrs.length;
  if (row5 && row5.visible) await page.mouse.click(row5.x, row5.y);
  await wait(900);
  const st5 = await page.evaluate(() => ({ hash: location.hash }));
  ok('T5 门面缺席时回落私有实现、点击仍跳转且零新增异常',
    !!(row5 && row5.visible) && st5.hash === '#project-detail/' + P1 && jsErrs.length === errBefore,
    JSON.stringify({ row5: row5, hash: st5.hash, newErrs: jsErrs.slice(errBefore) }));

  /* ---- T6 全程零 JS 异常 ---- */
  ok('T6 全程零 JS 异常', jsErrs.length === 0, jsErrs.slice(0, 3).join(' || '));

  await browser.close();
  srv.close();
  console.log(fails === 0 ? 'SMOKE_B316_ALL_PASS (' + out.length + ' 断言)' : 'SMOKE_B316_FAILS=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('SMOKE_B316_CRASH', e); try { srv.close(); } catch (_) {} process.exit(2); });
