/* 批次三〇二 冒烟（M1-F10 最近足迹两栏「最近打开/最近修改」真实现 + BUG-180 一并核）
   本地桩：静态服 + RPC/REST 桩（全部写操作只落桩内存，不触真库）。

   T0【区分·源码锚】app.js ZF_MOD_FILES 含 'b302' 注册行；mod-b302.js 在位含核心锚
      （fn_event_add / project_open / interview_open / data-footprint / ZF_B302 探针）；
      index.html 冻结基线 289,862 字节未动
   T1【区分】dashboard 打开栏接管：chips 被克隆重绑（data-zfB302=1）、ZF_B302 探针就位、
      打开栏首行「打开节点…」、栏内零修改类动作（新增/更新/状态更新）
   T2【区分·验收②】切「最近修改」：只含 create/update/status 服务端落库事件，
      node_open / reveal / delete 一律排除；状态行显「旧→新」；对象类别齐（节点·项目·面试）
   T3【区分·验收①】新打开进打开栏首位：桩侧追加 node_open 后 refresh(true) 重绘，
      首行即新打开节点
   T4【区分】detail.probe===true 探针行两栏均不渲染（批302 开发探针留痕口径）
   T5【区分】打开入口包装：ZF_M6.openDetail / ZF_M7.openQuestion 带 __zfb302 标记；
      调 openDetail('p302…') 桩收到 fn_event_add(p_action='project_open')；
      调 openQuestion('q302…') 桩收到 fn_event_add(p_action='interview_open')；
      同类同对象连开第二次不重复发射
   T6【区分】演示脚本失效：切栏不再出现「隐藏第 3 条」的冻结演示行为（列表由模块全量重绘）
   T7【两侧不变量】全程零 JS 异常；dashboard 其它分区（待确认列表等）仍在

   跑法：node tools/smoke_b302.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=<修复前基线目录>（git archive 构造），T1~T6 预期红且全程不中断，T0b/T7 绿。 */
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let APPJS = '', MB302 = '', INDEX = null;
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { MB302 = fs.readFileSync(path.join(DIST, 'app', 'mod-b302.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9750 + Math.floor(Math.random() * 100)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const wait = ms => new Promise(r => setTimeout(r, ms));

const N1 = 'n3020000-0000-4000-8000-0000000000n1';
const N2 = 'n3020000-0000-4000-8000-0000000000n2';
const P1 = 'p3020000-0000-4000-8000-0000000000p1';
const Q1 = 'q3020000-0000-4000-8000-0000000000q1';
const M1 = 'm3020000-0000-4000-8000-0000000000m1';

/* 事件窗口（新→旧）；桩写操作会 unshift 进来 */
const EVENTS = [
  { id: 'e01', action: 'node_open', object_type: 'nodes', object_id: N1, created_at: iso(60e3), detail: { route: 'knowledge', nodeTitle: 'OEE 指标口径' } },
  { id: 'e02', action: 'update', object_type: 'node', object_id: N1, created_at: iso(120e3), detail: { nodeTitle: 'OEE 指标口径', field: 'bookmark_note' } },
  { id: 'e03', action: 'project_open', object_type: 'project', object_id: P1, created_at: iso(180e3), detail: { route: 'projects', title: '质量数据看板优化' } },
  { id: 'e04', action: 'status', object_type: 'node', object_id: N2, created_at: iso(240e3), detail: { nodeTitle: '停机时间口径', old_status: '未学', new_status: '在学' } },
  { id: 'e05', action: 'interview_open', object_type: 'interview', object_id: Q1, created_at: iso(300e3), detail: { route: 'interviews', title: '主键映射冲突怎么裁决' } },
  { id: 'e06', action: 'create', object_type: 'block', object_id: N1, created_at: iso(360e3), detail: { nodeTitle: 'OEE 指标口径' } },
  { id: 'e07', action: 'delete', object_type: 'node', object_id: N2, created_at: iso(420e3), detail: { nodeTitle: '停机时间口径' } },
  { id: 'e08', action: 'reveal', object_type: 'block', object_id: N1, created_at: iso(480e3), detail: {} },
  { id: 'e09', action: 'project_open', object_type: 'project', object_id: '00000000-0000-0000-0000-000000000000', created_at: iso(30e3), detail: { probe: true } },
  { id: 'e10', action: 'create', object_type: 'project', object_id: P1, created_at: iso(540e3), detail: { title: '质量数据看板优化' } },
  { id: 'e11', action: 'update', object_type: 'interview', object_id: Q1, created_at: iso(600e3), detail: { title: '主键映射冲突怎么裁决' } }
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
  fn_project_stats: { total: 1, active: 1, archived: 0, deleted: 0 },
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
  if (view === 'v_interview_sessions') return [
    { id: 's3020000-0000-4000-8000-0000000000s1', title: '冒烟面试场次', happened_at: iso(7200e3), company: '海信', tags: [], deleted_at: null, created_at: iso(7200e3), updated_at: iso(3600e3) }];
  if (view === 'v_interview_questions') return [
    { id: 'q3020000-0000-4000-8000-0000000000q1', session_id: 's3020000-0000-4000-8000-0000000000s1', seq: 1, question: '主键映射冲突怎么裁决', deleted_at: null, created_at: iso(7200e3), updated_at: iso(3600e3) }];
  if (view === 'v_projects') return [
    { id: P1, name: '质量数据看板优化', company: '海信', status: 'active', deleted_at: null, archived_at: null, start_date: '2026-12-01', end_date: '2026-12-31', rev: 1, updated_at: iso(3600e3), created_at: iso(7200e3) }];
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
  ok('T0a app.js 注册 b302', /'b302'/.test(APPJS));
  ok('T0b mod-b302.js 核心锚在位', MB302.length > 5000 && MB302.includes('fn_event_add') && MB302.includes('project_open') && MB302.includes('interview_open') && MB302.includes('data-footprint') && MB302.includes('ZF_B302'));
  ok('T0c index.html 冻结基线未动', INDEX && INDEX.length === 289862, INDEX && INDEX.length);

  const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
  const page = await browser.newPage();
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
  /* 确保 dashboard 在场 */
  await page.evaluate(() => { location.hash = '#dashboard'; });
  await page.evaluate(() => { try { window.ZF_MOD.api.nav('dashboard'); } catch (e) {} });
  await wait(2500); /* 等模块 observer + 首次 refresh(true)（init 1.2s 延时） */

  const grab = () => page.evaluate(() => {
    const list = document.querySelector('#page-dashboard .activity-list');
    const rows = Array.from((list && list.querySelectorAll('.activity-item .activity-copy')) || []).map(c => ({
      label: (c.querySelector('span') || {}).textContent || '',
      sub: (c.querySelector('small') || {}).textContent || ''
    }));
    const note = list && list.querySelector('.position-note') ? list.querySelector('.position-note').textContent : '';
    const chips = Array.from(document.querySelectorAll('#page-dashboard [data-footprint]')).map(c => ({
      mode: c.dataset.footprint, bound: c.dataset.zfB302 === '1', active: c.classList.contains('active')
    }));
    return { rows, note, chips, probe: !!window.ZF_B302, mode: window.ZF_B302 ? window.ZF_B302.mode() : '' };
  });

  /* ---- T1 打开栏接管 ---- */
  let g = await grab();
  ok('T1a chips 克隆重绑 + 探针就位', g.probe && g.chips.length === 2 && g.chips.every(c => c.bound), JSON.stringify({ probe: g.probe, chips: g.chips }));
  ok('T1b 打开栏首行是打开类事件', g.rows.length > 0 && /^打开(节点|项目|面试)「/.test(g.rows[0].label), JSON.stringify(g.rows[0] || null));
  ok('T1c 打开栏零修改类动作', g.rows.length > 0 && g.rows.every(r => !/^(新增|更新|状态更新)/.test(r.label)), JSON.stringify(g.rows.map(r => r.label)));
  ok('T1d 打开栏覆盖节点·项目·面试三类', ['打开节点', '打开项目', '打开面试'].every(k => g.rows.some(r => r.label.indexOf(k) === 0)), JSON.stringify(g.rows.map(r => r.label)));

  /* ---- T2 修改栏（验收②）---- */
  await page.evaluate(() => {
    const chip = document.querySelector('#page-dashboard [data-footprint="modified"]');
    if (chip) chip.click();
  });
  await wait(400);
  g = await grab();
  ok('T2a 修改栏只含保存成功事件（无 node_open/reveal/delete 对应行）',
    g.rows.length > 0 && g.rows.every(r => !/^打开/.test(r.label) && r.label.indexOf('揭示') < 0 && r.label.indexOf('删除') < 0),
    JSON.stringify(g.rows.map(r => r.label)));
  ok('T2b 状态行显旧→新', g.rows.some(r => r.label.indexOf('未学→在学') >= 0), JSON.stringify(g.rows.map(r => r.label)));
  ok('T2c 修改栏对象类别齐（节点·项目·面试）', ['节点「', '项目「', '面试「'].every(k => g.rows.some(r => r.label.indexOf(k) >= 0)), JSON.stringify(g.rows.map(r => r.label)));
  ok('T2d mode()=modified', g.mode === 'modified', g.mode);

  /* ---- T3 验收①：新打开进打开栏首位 ---- */
  await page.evaluate(() => {
    /* 桩侧追加一条最新 node_open（走 app.js 既有 API.nodeOpen 链路） */
    return window.ZF_MOD.api.API.nodeOpen('n3020000-0000-4000-8000-0000000000n2', { route: 'knowledge', nodeTitle: '停机时间口径' });
  });
  await wait(300);
  await page.evaluate(() => {
    const chip = document.querySelector('#page-dashboard [data-footprint="open"]');
    if (chip) chip.click();
    return window.ZF_B302 ? window.ZF_B302.refresh(true) : null; /* 红控基线无探针：返 null 不炸，断言自然红 */
  });
  await wait(800);
  g = await grab();
  ok('T3 新打开进打开栏首位', g.rows.length > 0 && g.rows[0].label.indexOf('打开节点「停机时间口径」') === 0, JSON.stringify(g.rows[0] || null));

  /* ---- T4 探针行跳过 ---- */
  const allLabels = g.rows.map(r => r.label).join('|');
  const g2 = await page.evaluate(() => window.ZF_B302 ? window.ZF_B302.classify('open', (window.ZF_B302._state.events || [])) : null);
  ok('T4 detail.probe 行两栏均不渲染',
    allLabels.indexOf('00000000') < 0 && !(g2 || []).some(r => r.label.indexOf('00000000') >= 0),
    JSON.stringify((g2 || []).map(r => r.label)));

  /* ---- T5 打开入口包装与发射 ---- */
  const wrap = await page.evaluate(() => ({
    m6: !!(window.ZF_M6 && window.ZF_M6.openDetail && window.ZF_M6.openDetail.__zfb302),
    m7q: !!(window.ZF_M7 && window.ZF_M7.openQuestion && window.ZF_M7.openQuestion.__zfb302),
    m7s: !!(window.ZF_M7 && window.ZF_M7.openSession && window.ZF_M7.openSession.__zfb302)
  }));
  ok('T5a ZF_M6.openDetail / ZF_M7.openQuestion/openSession 已包装', wrap.m6 && wrap.m7q && wrap.m7s, JSON.stringify(wrap));
  /* 播种 M6 项目行缓存（未访问项目页时 rows 为空，title 解析走这里） */
  await page.evaluate(() => {
    try {
      if (window.ZF_M6 && window.ZF_M6._state) {
        window.ZF_M6._state.rows = [{ id: 'p3020000-0000-4000-8000-0000000000p1', name: '质量数据看板优化', company: '海信' }];
      }
    } catch (e) {}
  });
  const before = EVENT_CALLS.length;
  await page.evaluate(() => { try { window.ZF_M6.openDetail('p3020000-0000-4000-8000-0000000000p1'); } catch (e) {} });
  await wait(600);
  await page.evaluate(() => { try { window.ZF_M7.openQuestion('q3020000-0000-4000-8000-0000000000q1'); } catch (e) {} });
  await wait(600);
  /* 同类同对象连开第二次 → 不重复发射 */
  await page.evaluate(() => { try { window.ZF_M6.openDetail('p3020000-0000-4000-8000-0000000000p1'); } catch (e) {} });
  await wait(600);
  const calls = EVENT_CALLS.slice(before).filter(c => c.fn === 'fn_event_add');
  const projCalls = calls.filter(c => c.body.p_action === 'project_open' && c.body.p_id === 'p3020000-0000-4000-8000-0000000000p1');
  const ivCalls = calls.filter(c => c.body.p_action === 'interview_open' && c.body.p_id === 'q3020000-0000-4000-8000-0000000000q1');
  ok('T5b openDetail 发射 project_open（含标题与路由）', projCalls.length === 1 && projCalls[0].body.p_object === 'project' && projCalls[0].body.p_detail && projCalls[0].body.p_detail.title === '质量数据看板优化' && projCalls[0].body.p_detail.route === 'projects', JSON.stringify(calls.map(c => c.body)));
  ok('T5c openQuestion 发射 interview_open', ivCalls.length === 1 && ivCalls[0].body.p_object === 'interview', JSON.stringify(calls.map(c => c.body)));
  ok('T5d 同类同对象连开不重复落库', projCalls.length === 1, JSON.stringify(projCalls));
  /* T5e BUG-110 修复项②（批307）：detail 显式携带 source_page 且与 route 同值（服务端 SQL #48 触发器据此回填 events.source_page 列） */
  ok('T5e 打开事件 detail 显式携带 source_page（=route）',
     projCalls.length === 1 && projCalls[0].body.p_detail.source_page === 'projects' &&
     ivCalls.length === 1 && ivCalls[0].body.p_detail.source_page === 'interviews',
     JSON.stringify(calls.map(c => c.body)));

  /* ---- T6 演示脚本失效（切栏不再「隐藏第 3 条」）---- */
  await page.evaluate(() => {
    const chip = document.querySelector('#page-dashboard [data-footprint="open"]');
    if (chip) chip.click();
  });
  await wait(400);
  const vis = await page.evaluate(() => {
    const items = Array.from(document.querySelectorAll('#page-dashboard .activity-list .activity-item'));
    return { total: items.length, hidden: items.filter(i => i.hidden).length };
  });
  ok('T6 切栏后列表全量重绘、无演示脚本残留隐藏', vis.total > 0 && vis.hidden === 0, JSON.stringify(vis));

  /* ---- T8（批336 · BUG-286）真实分发路径：三处真实入口经 m7Act/mod-project 委托必须落 interview_open ----
     背景：app.js m7Act case 'open-session'/'open-question' 原直调私有 m7OpenSession/m7OpenQuestion，
     绕过 mod-b302 门面包装 → 真实点击零 interview_open 落库。本组用真实 puppeteer click 走
     document 捕获委托链（DELEGATED ['[data-m7-act]'] + mod-project ['[data-zf-m6-act]']），
     红控基线（修复前）预期 T8a/T8b 红（直调绕门面零发射），T8c 视 mod-project 链路而定。 */
  const S36 = 's3360000-0000-4000-8000-0000000000s1';
  const Q36 = 'q3360000-0000-4000-8000-0000000000q1';
  async function realClick(sel, attr) {
    /* 可见性前置判据（KM 方法论）：先量 computed display + 高度，再真实点击 */
    const vis = await page.evaluate((s) => {
      const el = document.querySelector(s);
      if (!el) return { found: false };
      const cs = getComputedStyle(el);
      return { found: true, display: cs.display, h: el.getBoundingClientRect().height };
    }, sel);
    if (!vis.found || vis.display === 'none' || vis.h <= 0) return { vis, clicked: false };
    await page.click(sel);
    await wait(700);
    return { vis, clicked: true };
  }
  let t8 = { pre: EVENT_CALLS.filter(c => c.fn === 'fn_event_add').length, emitted: [] };

  /* T8a 入口①：面试库场次行（data-m7-act=open-session） */
  await page.evaluate((sid) => {
    const host = document.body;
    const el = document.createElement('div');
    el.id = 'zfT8aRow';
    el.setAttribute('class', 'zf-iv-row');
    el.setAttribute('data-m7-act', 'open-session');
    el.setAttribute('data-m7-id', sid);
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.textContent = 'T8a 冒烟场次行'; el.style.cssText = 'position:fixed;top:8px;left:8px;z-index:9999;padding:6px;background:#fff;cursor:pointer';
    host.appendChild(el);
  }, S36);
  let r8a = await realClick('#zfT8aRow');
  await page.evaluate(() => { const el = document.querySelector('#zfT8aRow'); if (el) el.remove(); }); /* 防与后续注入元素坐标重叠（zf-iv-row 类外边距撑大命中框） */
  t8.emitted = EVENT_CALLS.filter(c => c.fn === 'fn_event_add' && c.body.p_action === 'interview_open' && c.body.p_id === S36);
  ok('T8a 入口① 场次行真实点击 → interview_open 落库（经 b302 门面）',
    r8a.clicked && t8.emitted.length === 1 && t8.emitted[0].body.p_object === 'interview',
    JSON.stringify({ clicked: r8a.clicked, calls: t8.emitted.map(c => c.body) }));

  /* T8b 入口②：题目正文段落（data-m7-act=open-question） */
  await page.evaluate((qid) => {
    const host = document.querySelector('#page-interviews') || document.body;
    const el = document.createElement('p');
    el.id = 'zfT8bRow';
    el.setAttribute('data-m7-act', 'open-question');
    el.setAttribute('data-m7-id', qid);
    el.textContent = 'T8b 题目正文段落'; el.style.cssText = 'position:fixed;top:48px;left:8px;z-index:9999;padding:6px;background:#fff;cursor:pointer';
    host.appendChild(el);
  }, Q36);
  await page.evaluate(() => {
    window.__clickActs = [];
    document.addEventListener('click', function (e) {
      const el = e.target && e.target.closest ? e.target.closest('[data-m7-act]') : null;
      window.__clickActs.push(el ? el.dataset.m7Act : ('none:' + (e.target && (e.target.id || e.target.className || e.target.tagName))));
    }, true);
    window.__m7State = () => ({ m7: !!window.ZF_M7, oq: typeof (window.ZF_M7 && window.ZF_M7.openQuestion), spy: window.ZF_M7 && window.ZF_M7.openQuestion === window.__spyFn });
    window.__spyQ = [];
    const orig = window.ZF_M7.openQuestion;
    window.__spyFn = function () { window.__spyQ.push(Array.from(arguments)); return orig.apply(this, arguments); };
    window.ZF_M7.openQuestion = window.__spyFn;
    window.ZF_M7.openQuestion.__zfb302 = orig.__zfb302;
  });
  let r8b = await realClick('#zfT8bRow');
  await page.evaluate(() => { const el = document.querySelector('#zfT8bRow'); if (el) el.remove(); });
  const spyQ = await page.evaluate(() => window.__spyQ || []);
  const dbgQ = await page.evaluate(() => ({ acts: window.__clickActs, st: window.__m7State() }));
  t8.emitted = EVENT_CALLS.filter(c => c.fn === 'fn_event_add' && c.body.p_action === 'interview_open' && c.body.p_id === Q36);
  ok('T8b 入口② 题目段落真实点击 → interview_open 落库（经 b302 门面）',
    r8b.clicked && t8.emitted.length === 1 && t8.emitted[0].body.p_object === 'interview',
    JSON.stringify({ clicked: r8b.clicked, spyQ: spyQ, dbg: dbgQ, calls: t8.emitted.map(c => c.body) }));

  /* T8c 入口③：项目详情「被引用的面试问题」链接（data-zf-m6-act=open-question，mod-project 委托链） */
  await page.evaluate((qid) => {
    const host = document.body;
    const el = document.createElement('b');
    el.id = 'zfT8cRow';
    el.setAttribute('data-zf-m6-act', 'open-question');
    el.setAttribute('data-q', qid);
    el.textContent = 'T8c 被引用的面试问题'; el.style.cssText = 'position:fixed;top:88px;left:8px;z-index:9999;padding:6px;background:#fff;cursor:pointer';
    host.appendChild(el);
  }, Q36 + 'b');
  let r8c = await realClick('#zfT8cRow');
  await page.evaluate(() => { const el = document.querySelector('#zfT8cRow'); if (el) el.remove(); });
  t8.emitted = EVENT_CALLS.filter(c => c.fn === 'fn_event_add' && c.body.p_action === 'interview_open' && c.body.p_id === Q36 + 'b');
  ok('T8c 入口③ 项目详情引用链接真实点击 → interview_open 落库（mod-project → 门面）',
    r8c.clicked && t8.emitted.length === 1 && t8.emitted[0].body.p_object === 'interview',
    JSON.stringify({ clicked: r8c.clicked, calls: t8.emitted.map(c => c.body) }));

  /* T8d 分发后门面发射器完好（重绘/导航未破坏委托与包装链） */
  const wrap8 = await page.evaluate(() => ({
    m7s: !!(window.ZF_M7 && window.ZF_M7.openSession && window.ZF_M7.openSession.__zfb302),
    m7q: !!(window.ZF_M7 && window.ZF_M7.openQuestion && window.ZF_M7.openQuestion.__zfb302)
  }));
  ok('T8d 三入口分发后门面包装标记仍在位', wrap8.m7s && wrap8.m7q, JSON.stringify(wrap8));

  /* ---- T7 两侧不变量 ---- */
  const dash = await page.evaluate(() => ({
    pending: !!document.querySelector('#page-dashboard .pending-list'),
    heading: (document.querySelector('#page-dashboard h2') || {}).textContent || ''
  }));
  ok('T7a dashboard 其它分区在位', dash.pending, JSON.stringify(dash));
  ok('T7b 全程零 JS 异常', jsErrs.length === 0, jsErrs.slice(0, 3).join(' || '));

  await browser.close();
  srv.close();
  console.log(fails === 0 ? 'SMOKE_B302_ALL_PASS (' + out.length + ' 断言)' : 'SMOKE_B302_FAILS=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('SMOKE_B302_CRASH', e); try { srv.close(); } catch (_) {} process.exit(2); });
