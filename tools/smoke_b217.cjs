/* 批次二一七 冒烟（任务 7718941453254134809）：M5 快照域收口（BUG-217/218/219/220 + BUG-194）
   改动：app/mod-b103.js（其他 chip/kindOf 归一/空态/窗口口径/createVersion 包装）、
         app/mod-b75.js（paintAll 去重）、app/mod-b205.js（universeAll 去重 + fillBar totalOverride）
   mock：fn_version_list 7 条窗口（total=265）——manual×2 / auto×2 / pre-delete×2 / 误标行×1
         （kind=manual 但 label=「自动快照（导入后）」）；v_events 23 条含 3 条连续重复「改：排序」（同对象同时间戳）
   T0  【区分】源码断言：b103 含 data-kind="other"/__zfb103 包装/改投 auto；b75/b205 含 dedupSortConsecutive
   T0b 【两侧不变量】index.html 冻结基线未动（289,862 B + sha256 d61e0c21…5724f）
   T1  【区分·BUG-217】五 chip 齐全且计数对账闭合：全部7=手动2+自动3+里程碑0+其他2
       （红控：无「其他」chip，误标行计入手动 → 3+2+0=5≠7 对不上账，字面复现 BUG-217）
   T2  【区分·BUG-220 存量】误标行卡片 kind 文本归一显示「· auto」（红控：「· manual」名实不符字面复现）
   T3  【区分·BUG-217】点「其他」chip → 恰好 2 张 pre-delete 卡可见
   T4  【区分·BUG-220b】点「里程碑」(0 张) → #zfB103KindEmpty 空态文案「当前类型暂无快照」（红控：无空态）
   T5  【区分·BUG-219】窗口口径提示 #zfB103Win「本窗口为最近 7 条 · 库内共 265 条」（红控：无该提示）
   T6  【区分·BUG-220 写侧】createVersion('自动快照（导入后）') → fn_create_version 收到 p_kind='auto'
       （红控：p_kind='manual'）
   T7  【区分·BUG-218】模块页上下文（#page-module.active + current.moduleId）createVersion('进度快照')
       → fn_version_scope 收到 {p_version:'v217-mock-new', p_module:MID}（红控：未调用）；
       T7b 负例：页面不在模块页（moduleId 滞留）→ fn_version_scope 不再被调
   T8  【区分·BUG-194】全部事件视图：原生行 21（23 条去重后）、计数含「共 21 条」（红控：23 行/共 23 条）
   T9  【区分·BUG-194】探针 fullCount=23（库内原始）/ uniCount=21（去重宇宙），
       操作条见底「库内共 21 条」（uniTotal 口径；红控：23 条）
   T10 【两侧不变量】状态视图正常 + 全程零 JS 异常
   跑法：node tools/smoke_b217.cjs（SMOKE_DIST 默认 .. 即仓库根；
       红控 SMOKE_DIST=/tmp/dist_pre217——git archive 修复前 HEAD 构造，预期 T1~T9 红、T0b/T10 绿、全程无中断） */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let SRC103 = '', SRC75 = '', SRC205 = '', INDEX = '';
try { SRC103 = fs.readFileSync(path.join(DIST, 'app', 'mod-b103.js'), 'utf8'); } catch (e) { }
try { SRC75 = fs.readFileSync(path.join(DIST, 'app', 'mod-b75.js'), 'utf8'); } catch (e) { }
try { SRC205 = fs.readFileSync(path.join(DIST, 'app', 'mod-b205.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9700 + Math.floor(Math.random() * 200)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const MID = 'm2170000-0000-4000-8000-0000000000a1';
const N_A = 'n2170000-0000-4000-8000-0000000000a1';

/* ---------- 快照窗口（7 条，total=265；无里程碑行——对齐产库「里程碑 0」观测） ---------- */
const VERSIONS = [
  { id: 'v2170001', kind: 'manual', label: '进度快照', is_milestone: false, node_count: 3, block_count: 5, scope_module: null, created_at: iso(3600e3) },
  { id: 'v2170002', kind: 'auto', label: '导入前自动存档', is_milestone: false, node_count: 3, block_count: 5, scope_module: null, created_at: iso(7200e3) },
  { id: 'v2170003', kind: 'manual', label: '自动快照（导入后）', is_milestone: false, node_count: 3, block_count: 5, scope_module: null, created_at: iso(10800e3) }, /* BUG-220 存量误标行 */
  { id: 'v2170004', kind: 'pre-delete', label: '删除模块前自动存档', is_milestone: false, node_count: 9, block_count: 9, scope_module: null, created_at: iso(14400e3) },
  { id: 'v2170005', kind: 'pre-delete', label: '删除模块前自动存档', is_milestone: false, node_count: 9, block_count: 9, scope_module: null, created_at: iso(18000e3) },
  { id: 'v2170006', kind: 'auto', label: '导入后自动存档', is_milestone: false, node_count: 3, block_count: 5, scope_module: null, created_at: iso(21600e3) },
  { id: 'v2170007', kind: 'manual', label: '进度快照·二', is_milestone: false, node_count: 4, block_count: 6, scope_module: null, created_at: iso(25200e3) }
];

/* ---------- 23 条事件（desc，i=0 最新；i=1..3 为同对象同时间戳连续重复「改：排序」→ 去重后 21） ---------- */
const EVENTS = [];
for (let i = 0; i < 23; i++) {
  const id = 'e2170000-0000-4000-8000-' + String(i).padStart(12, '0');
  if (i >= 1 && i <= 3) { /* 重复簇：三条完全相同的排序事件（产库实测形态：同 object_id + 同微秒时间戳） */
    EVENTS.push({ id, object_type: 'block', object_id: 'b217-dup', action: 'update', detail: { nodeId: N_A, type: '文本', changed: ['sortIndex'] }, created_at: iso(3600e3) });
  } else if (i % 4 === 0) EVENTS.push({ id, object_type: 'node', object_id: N_A, action: 'node_status', detail: { status: '已整理', old_status: '未整理' }, created_at: iso(i * 3600e3) });
  else if (i % 4 === 1) EVENTS.push({ id, object_type: 'node', object_id: N_A, action: 'node_open', detail: {}, created_at: iso(i * 3600e3) });
  else if (i % 4 === 2) EVENTS.push({ id, object_type: 'block', object_id: 'b' + id.slice(1), action: 'create', detail: { nodeId: N_A, type: '文本' }, created_at: iso(i * 3600e3) });
  else EVENTS.push({ id, object_type: 'block', object_id: 'b' + id.slice(1), action: 'update', detail: { nodeId: N_A, type: '文本', changed: ['content'] }, created_at: iso(i * 3600e3) });
}

const RPC_CALLS = []; /* 写侧断言账本：{fn, args} */
function pick(view, query) {
  const qy = decodeURIComponent(query || '');
  if (view === 'v_events') {
    let rows = EVENTS;
    const mLte = qy.match(/created_at=lte\.([^&]+)/);
    if (mLte) rows = rows.filter(e => e.created_at <= mLte[1]);
    const mLim = qy.match(/limit=(\d+)/);
    if (mLim) rows = rows.slice(0, Number(mLim[1]));
    return rows;
  }
  if (view === 'v_nodes') {
    if (/deleted_at=not\.is\.null/.test(qy)) return [];
    return [{ id: N_A, module_id: MID, parent_id: null, number: '1', title: '存活节点甲', sort_index: 1, rev: 1,
      status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  }
  if (view === 'v_module_stats') return [
    { module_id: MID, name: '模块甲', intro: 'x', node_count: 1, block_count: 0, done_count: 0, progress: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: N_A, node_role: '普通', rev: 1 }];
  return [];
}
const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 1, blocks: 0, relations: 0, pendingItems: 0, versions: 7, statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 }, fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_project_blind_list: { items: [], total: 0 },
  fn_version_list: (args) => { /* total 恒为库内全量（BUG-219 口径提示依赖）；窗口按 p_limit 切片 */
    const n = Math.min(Math.max(Number(args && args.p_limit) || 50, 1), 500);
    return { items: VERSIONS.slice(0, n), total: 265 };
  },
  fn_create_version: () => ({ id: 'v217-mock-new', bytes: 100, createdAt: iso(0) }),
  fn_version_scope: () => ({ ok: true })
};

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    return readBody(bd => {
      let args = {}; try { args = JSON.parse(bd || '{}'); } catch (e) { }
      RPC_CALLS.push({ fn, args });
      if (fn === 'fn_version_retention_get') return J({ code: 'PGRST202', message: 'function not found' }, 404); /* SQL #35 未执行（产库现状） */
      const r = RPCS[fn];
      return J(typeof r === 'function' ? r(args) : (r || { ok: true }));
    });
  }
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') return J({});
    const view = u.split('/rest/v1/')[1];
    return J(pick(view, req.url) || []);
  }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
});

const out = [];
const ok = (n, c, d) => { out.push((c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 400) : '')); };

(async () => {
  await new Promise(r => srv.listen(PORT, r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'] });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror:' + e.message));
  p.on('console', m2 => { if (m2.type() === 'error' && m2.text().indexOf('Failed to load resource') < 0) errs.push('console:' + m2.text()); });
  await p.evaluateOnNewDocument(() => {
    localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
  });
  async function waitFn(fn, ms) { try { await p.waitForFunction(fn, { timeout: ms || 8000 }); return true; } catch (e) { return false; } }

  try {
    /* ========== T0 源码静态断言（区分性） ========== */
    const t0 = {
      b103other: SRC103.indexOf('data-kind="other"') >= 0,
      b103wrap: SRC103.indexOf('__zfb103') >= 0,
      b103auto: SRC103.indexOf("p_kind: 'auto'") >= 0,
      b103win: SRC103.indexOf('zfB103Win') >= 0,
      b103empty: SRC103.indexOf('zfB103KindEmpty') >= 0,
      b75dedup: SRC75.indexOf('dedupSortConsecutive') >= 0,
      b205dedup: SRC205.indexOf('universeAll') >= 0
    };
    ok('T0 源码：b103 含其他chip/包装/改投auto/窗口提示/空态 + b75/b205 含去重',
      t0.b103other && t0.b103wrap && t0.b103auto && t0.b103win && t0.b103empty && t0.b75dedup && t0.b205dedup, JSON.stringify(t0));

    /* ========== T0b index.html 冻结基线（两侧不变量） ========== */
    const ihash = INDEX.length ? crypto.createHash('sha256').update(INDEX).digest('hex') : null;
    ok('T0b index.html 冻结基线未动（289,862 B + sha256 d61e0c21…5724f）',
      INDEX.length === 289862 && ihash === 'd61e0c218591a944f0c37882ae17e48f196366fbee140d579560f9b3f655724f',
      'bytes=' + INDEX.length + ' sha256=' + ihash);

    /* ========== 进「状态与快照」页 → 快照页签 ========== */
    await p.goto(`http://localhost:${PORT}/#snapshots`, { waitUntil: 'networkidle2', timeout: 30000 });
    try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
    await wait(800);
    await p.click('.subnav-btn[data-tab-target="snapshots"]');
    await waitFn(() => document.querySelectorAll('#snapshotList .snapshot-card:not([data-zf-tpl])').length >= 7, 12000);
    await waitFn(() => !!document.querySelector('#zfB103Bar'), 8000);
    await wait(800);

    /* ========== T1 chips 对账（BUG-217，区分性） ========== */
    const chips = await p.evaluate(() => {
      const o = {};
      document.querySelectorAll('#zfB103Bar .zfB103-chip').forEach(c => { o[c.getAttribute('data-kind')] = c.textContent.trim(); });
      return o;
    });
    const chipNum = s => { const m = String(s || '').match(/(\d+)\s*$/); return m ? Number(m[1]) : -1; };
    const nAll = chipNum(chips['']), nMan = chipNum(chips.manual), nAuto = chipNum(chips.auto), nMile = chipNum(chips.mile), nOther = chipNum(chips.other);
    ok('T1 五 chip 对账闭合：全部7=手动2+自动3+里程碑0+其他2（pre-delete 有 chip 承载）',
      chips.other !== undefined && nAll === 7 && nMan === 2 && nAuto === 3 && nMile === 0 && nOther === 2 && (nMan + nAuto + nMile + nOther) === nAll,
      JSON.stringify(chips));

    /* ========== T2 误标行归一显示（BUG-220 存量，区分性） ========== */
    const t2 = await p.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('#snapshotList .snapshot-card'));
      const c = cards.find(x => {
        const h = x.querySelector('.snapshot-head h3');
        return h && h.textContent.trim() === '自动快照（导入后）';
      });
      if (!c) return { found: false };
      const pEl = c.querySelector('.snapshot-head p');
      return { found: true, kind: c.getAttribute('data-zf-kind'), text: pEl ? pEl.textContent.trim() : '' };
    });
    ok('T2 误标行（kind=manual·label=自动快照（导入后））归一：data-zf-kind=auto 且 kind 文本「· auto」',
      !!(t2.found && t2.kind === 'auto' && /·\s*auto$/.test(t2.text)), JSON.stringify(t2));

    /* ========== T3 「其他」chip 承载 pre-delete（BUG-217，区分性） ========== */
    await p.evaluate(() => { const c = document.querySelector('#zfB103Bar .zfB103-chip[data-kind="other"]'); if (c) c.click(); });
    await wait(500);
    const t3 = await p.evaluate(() => {
      const vis = Array.from(document.querySelectorAll('#snapshotList .snapshot-card')).filter(c => c.style.display !== 'none');
      return { n: vis.length, titles: vis.map(c => (c.querySelector('.snapshot-head h3') || {}).textContent || '') };
    });
    ok('T3 点「其他」→ 恰好 2 张 pre-delete 卡可见（删除模块前自动存档）',
      t3.n === 2 && t3.titles.every(t => t.indexOf('删除模块前自动存档') >= 0), JSON.stringify(t3));

    /* ========== T4 空态文案（BUG-220b，区分性） ========== */
    await p.evaluate(() => { const c = document.querySelector('#zfB103Bar .zfB103-chip[data-kind="mile"]'); if (c) c.click(); });
    await wait(500);
    const t4 = await p.evaluate(() => {
      const n = document.querySelector('#zfB103KindEmpty');
      const visCards = Array.from(document.querySelectorAll('#snapshotList .snapshot-card')).filter(c => c.style.display !== 'none').length;
      return { note: n ? n.textContent.trim() : null, visCards };
    });
    ok('T4 点「里程碑」(0 张) → 空态「当前类型暂无快照」+ 0 卡可见（红控：无空态）',
      !!(t4.note && t4.note.indexOf('当前类型暂无快照') >= 0 && t4.visCards === 0), JSON.stringify(t4));

    /* ========== T5 窗口口径提示（BUG-219，区分性） ========== */
    await p.evaluate(() => { const c = document.querySelector('#zfB103Bar .zfB103-chip[data-kind=""]'); if (c) c.click(); });
    await waitFn(() => { const el = document.querySelector('#zfB103Win'); return el && el.textContent.indexOf('库内共 265 条') >= 0; }, 6000);
    const t5 = await p.evaluate(() => { const el = document.querySelector('#zfB103Win'); return el ? el.textContent.trim() : null; });
    ok('T5 窗口口径提示：「本窗口为最近 7 条 · 库内共 265 条」（total 经 fn_version_list p_limit=1 另取）',
      !!(t5 && t5.indexOf('本窗口为最近 7 条') >= 0 && t5.indexOf('库内共 265 条') >= 0), JSON.stringify({ t5 }));

    /* ========== T6 写侧 BUG-220：导入 label 改投 auto（区分性） ========== */
    RPC_CALLS.length = 0;
    await p.evaluate(() => window.ZF_API.createVersion('自动快照（导入后）', false));
    await wait(400);
    const t6call = RPC_CALLS.filter(c => c.fn === 'fn_create_version').pop();
    ok('T6 createVersion(「自动快照（导入后）」) → fn_create_version p_kind=auto（红控：manual）',
      !!(t6call && t6call.args && t6call.args.p_kind === 'auto'), JSON.stringify(t6call || null));

    /* ========== T7 写侧 BUG-218：模块页自动打标 + T7b 滞留负例（区分性） ========== */
    RPC_CALLS.length = 0;
    await p.evaluate((mid) => {
      const cur = window.ZF_MOD.api.current;
      cur.moduleId = mid; /* 模拟模块页上下文 */
      document.querySelectorAll('.page').forEach(pg => pg.classList.remove('active'));
      document.querySelector('#page-module').classList.add('active');
    }, MID);
    await p.evaluate(() => window.ZF_API.createVersion('进度快照', false));
    await wait(500);
    const t7scope = RPC_CALLS.filter(c => c.fn === 'fn_version_scope').pop();
    ok('T7 模块页存快照 → fn_version_scope {p_version:v217-mock-new, p_module:MID} 自动打标',
      !!(t7scope && t7scope.args && t7scope.args.p_version === 'v217-mock-new' && t7scope.args.p_module === MID),
      JSON.stringify(t7scope || null));
    await p.evaluate(() => {
      document.querySelectorAll('.page').forEach(pg => pg.classList.remove('active'));
      document.querySelector('#page-snapshots').classList.add('active'); /* moduleId 滞留但页面不在模块页 */
    });
    await p.evaluate(() => window.ZF_API.createVersion('进度快照', false));
    await wait(400);
    const t7b = RPC_CALLS.filter(c => c.fn === 'fn_version_scope').length;
    ok('T7b 负例：离开模块页（moduleId 滞留）→ fn_version_scope 不再被调（防误打标）',
      t7b === 1, 'scope calls=' + t7b);
    await p.evaluate(() => { try { window.ZF_MOD.api.current.moduleId = null; } catch (e) { } });

    /* ========== T8/T9 BUG-194：全部事件视图去重 ========== */
    await p.click('.subnav-btn[data-tab-target="events"]');
    await waitFn(() => document.querySelectorAll('#page-snapshots [data-tab-panel-id="events"] .event-row').length >= 1, 10000);
    await wait(500);
    await p.evaluate(() => { const btn = document.querySelector('#zfb75Sw button[data-v="all"]'); if (btn) btn.click(); });
    await waitFn(() => {
      const sec = document.querySelector('#page-snapshots [data-tab-panel-id="events"] > section');
      return sec && sec.classList.contains('zfb75-all') && sec.querySelectorAll('#zfb75Rows .zfb75-row').length >= 1;
    }, 10000);
    await wait(800);
    const t8 = await p.evaluate(() => {
      const sec = document.querySelector('#page-snapshots [data-tab-panel-id="events"] > section');
      return {
        rows: sec.querySelectorAll('#zfb75Rows .zfb75-row').length,
        count: (sec.querySelector('#zfb75Count') || {}).textContent || null,
        bar: (sec.querySelector('#zfB205AllBar') || {}).textContent || null
      };
    });
    ok('T8 全部事件视图去重：原生 21 行（23 条含 3 条连续重复 sortIndex 去重为 1）、计数含「共 21 条」（红控：23 行/共 23 条）',
      !!(t8.rows === 21 && t8.count && t8.count.indexOf('共 21 条') >= 0), JSON.stringify(t8));
    const pr9 = await p.evaluate(() => window.ZF_B205 ? window.ZF_B205.probe() : null);
    ok('T9 探针 fullCount=23（库内原始）/ uniCount=21（去重宇宙）+ 操作条「库内共 21 条」（红控：23）',
      !!(pr9 && pr9.fullCount === 23 && pr9.uniCount === 21 && t8.bar && t8.bar.indexOf('库内共 21 条') >= 0),
      JSON.stringify({ pr9: pr9 && { fullCount: pr9.fullCount, uniCount: pr9.uniCount }, bar: t8.bar }));

    /* ========== T10 状态视图正常 + 零 JS 异常（两侧不变量） ========== */
    await p.evaluate(() => { const btn = document.querySelector('#zfb75Sw button[data-v="status"]'); if (btn) btn.click(); });
    await waitFn(() => {
      const sec = document.querySelector('#page-snapshots [data-tab-panel-id="events"] > section');
      return sec && !sec.classList.contains('zfb75-all') && sec.querySelectorAll('.event-row').length >= 1;
    }, 8000);
    const t10 = await p.evaluate(() => {
      const sec = document.querySelector('#page-snapshots [data-tab-panel-id="events"] > section');
      return { rows: sec.querySelectorAll('.event-row').length, count: (sec.querySelector('#zfFlowCount') || {}).textContent || null };
    });
    ok('T10 状态视图正常（流事件行在、计数在）+ 全程零 JS 异常',
      t10.rows >= 1 && !!t10.count && errs.length === 0, JSON.stringify({ t10, errs: errs.slice(0, 3) }));
  } catch (e) {
    ok('FATAL 中断（红控纪律：全程不得中断）', false, String(e && e.stack || e));
  }

  await b.close(); srv.close();
  out.forEach(l => console.log(l));
  const fails = out.filter(l => l.indexOf('FAIL') === 0).length;
  console.log(fails === 0 ? '\nSMOKE ALL PASS (' + out.length + ' checks)' : '\nSMOKE FAIL: ' + fails + '/' + out.length);
  process.exit(fails ? 1 : 0);
})();
