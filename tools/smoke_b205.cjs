/* 批次二〇五 冒烟（任务 7718675524662528972）：BUG-205 操作流水面板扩窗（mod-b205 新增，零 SQL，index.html 冻结未动）
   mock：v_events 700 条（每小时 1 条，i=0 最新；i%4==1 → node_status 流事件 175 条；支持 limit 与 created_at=lte keyset）
   T0 【区分】源码断言：mod-b205.js 含 loadOlder / zfB205FlowBar / created_at=lte.（keyset）；app.js 注册 'b205'
   T0b【两侧不变量】index.html 冻结基线未动（289,862 B + sha256 d61e0c21…5724f）
   T1 【区分】状态视图初始：probe.baseCount=40（b75 未拉取）+ #zfB205FlowBar 存在且按钮「加载更早 200 条」
       （dist_before：无 ZF_B205/无操作条 → 红）
   T2 【区分】点「加载更早」→ fetches=1、fullCount=239（40+200−边界去重1）、续接 10 行（流事件 60−原生 50）、
       计数「共 60 条」、续接首行=events[201]（流事件第 51 条，远在 40 条窗口以外，字面证据）
   T3 【区分】降级：stub API.read 拒 lte 查询 → 点按钮 → 「加载失败」+重试；恢复 → 点重试 → fetches=2、fullCount=438
       （不炸不白屏，原生行仍在）
   T4 【区分】连续翻页到底 → reachedEnd、fullCount=700、操作条「已到最早记录 · 库内共 700 条」、
       续接 125 行（175−50）、计数「共 175 条」、续接含 events[697]（最旧流事件）时间戳
   T5 【区分】全部事件视图：原生 200 行 + 续接 500 行、「仅显示前」提示已移除、
       #zfb75Count「共 700 条（库内全量）」、续接含 events[699]（最旧一条）时间戳
   T6 【两侧不变量】切回状态视图，前 10 行（40 窗内最新流事件）时间戳与强文案逐字一致（40 条以内显示无回归）
   T7 【区分】探针 ZF_B205：version=b205、fetches=4、atEnd=true
   T8 【两侧不变量】全程零 JS 异常
   T9  【区分】首屏竞态·状态视图（KM 验收打回复现：/__race?ms=4000 只延迟 v_events 非 lte 初始窗）：
       T9a 延迟中（基窗 0 条）atEnd=false、操作条绝不显示「已到最早记录」、显示「流水加载中…」（旧版首帧 initCount=0
           落定 → atEnd 永真 → 假「已到最早记录」+ 按钮消失且不自愈 → 红）；
       T9b 数据到达后自愈：按钮「加载更早 200 条」出现、atEnd=false、无假计数「库内共」；
       T9c 翻页功能正常：fetches=1、fullCount=239
   T10 【区分】首屏竞态·全部事件视图（KM 实测同锁死）：T10a 延迟中同口径（#zfB205AllBar 无「已到最早记录」、atEnd=false）；
       T10b b75 500 窗就绪后按钮出现、点击翻页 allMoreRows>0
   T11 【两侧不变量】竞态两轮零 JS 异常
   —— 批次二〇五s（KM 二轮复验打回：全部事件视图翻页入口恒隐藏 + 计数口径 + 空库边角）——
   T12 【区分】全部视图可见性（KM 前置判据方法论：先量计算样式与渲染高度，再真实点击）：
       T12a allBar/按钮/续接区 computed display≠none 且渲染高度>0、续接行>0
           （红控：注入 CSS 的 :not(.zfb75-all) 误配外层 #page-snapshots → 规则恒成立 → DOM 有按钮但 display:none、渲染高度 0，字面复现）；
       T12b 真实 puppeteer click（对 display:none 元素抛错=天然可点击性判据）→ fetches=1
   T13 【区分】翻页途中计数新口径（附带项1）：点一次后 #zfb75Count 显「已加载 699 条」（500 基窗+200−锚点去重1）
       （红控：改写只在 reachedEnd 触发 → 停滞在原生「共 500 条（库内最近 500 条）」）
   T14 【区分】空库边角（附带项2，/__empty?on=1）：拉取完成 0 行直接判到底——操作条「已到最早记录 · 库内共 0 条」、
       atEnd=true、不永显「流水加载中…」（红控：atEnd 永 false → 永 loading）
   T15 【两侧不变量】可见性/空库两轮零 JS 异常
   跑法：node tools/smoke_b205.cjs（SMOKE_DIST 默认 .. 即仓库根；
       红控 SMOKE_DIST=../../dist_before（dist_before 与 personal-kb 同级，相对 tools/ 须上两级；
       路径错了会静默 404 全站、红控假红——批127 教训）且全程不中断。双基线实测（批205s）：
       红控A dist_before=00f3867（批205 原版，竞态+CSS 双缺陷）：T9a/T9b/T9c/T10a/T10b（竞态锁死字面复现）+
         T12a（DOM 有按钮但 display:none、h=0、moreRows=300 字面复现）/T12b（click 抛 not clickable）/T13（计数停滞
         「共 500 条（库内最近 500 条）」）红；T14 绿属预期——旧版无 baseReady 守卫、initCount 首帧落定 0 碰巧判到底（非区分）；
       红控B dist_205r=16e4dbb（线上版，仅 CSS/计数/空库三缺陷）：T12a/T12b/T13/T14（「流水加载中…」永 loading 字面复现）红、
         T9a~T10b 绿（竞态已修）；T0~T8/T0b/T11/T15 两基线皆绿） */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let SRC = '', APPJS = '', INDEX = '';
try { SRC = fs.readFileSync(path.join(DIST, 'app', 'mod-b205.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9700 + Math.floor(Math.random() * 200)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const MID = 'm2050000-0000-4000-8000-0000000000a1';
const N_A = 'n2050000-0000-4000-8000-0000000000a1';

/* ---------- 700 条事件（desc，i=0 最新，每小时一条） ---------- */
const pad2 = x => (x < 10 ? '0' + x : '' + x);
const fmtFull = s => { const t = new Date(s); return t.getFullYear() + '-' + pad2(t.getMonth() + 1) + '-' + pad2(t.getDate()) + ' ' + pad2(t.getHours()) + ':' + pad2(t.getMinutes()); };
const EVENTS = [];
for (let i = 0; i < 700; i++) {
  const id = 'e2050000-0000-4000-8000-' + String(i).padStart(12, '0');
  const ca = iso(i * 3600e3);
  if (i % 4 === 1) EVENTS.push({ id, object_type: 'node', object_id: N_A, action: 'node_status', detail: { status: '已整理', old_status: '未整理' }, created_at: ca });
  else if (i % 4 === 0) EVENTS.push({ id, object_type: 'node', object_id: N_A, action: 'node_open', detail: {}, created_at: ca });
  else if (i % 4 === 2) EVENTS.push({ id, object_type: 'block', object_id: 'b' + id.slice(1), action: 'create', detail: { nodeId: N_A, type: '文本' }, created_at: ca });
  else EVENTS.push({ id, object_type: 'block', object_id: 'b' + id.slice(1), action: 'update', detail: { nodeId: N_A, type: '文本', changed: ['content'] }, created_at: ca });
}
function pick(view, query) {
  const qy = decodeURIComponent(query || '');
  if (view === 'v_events') {
    let rows = emptyDb ? [] : EVENTS;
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
  fn_stats: () => ({ modules: 1, nodes: 1, blocks: 0, relations: 0, pendingItems: 0, versions: 0, statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 }, fn_version_list: { items: [] },
  fn_search: { groups: {}, items: [], total: 0 }, fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_project_blind_list: { items: [], total: 0 }
};

let raceMs = 0; // 竞态模拟：>0 时 v_events 非 lte 初始窗请求延迟 raceMs 毫秒（keyset 翻页不延迟）
let emptyDb = false; // 空库模拟（T14）：true 时 v_events 恒返回 []（含 keyset 翻页）
const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/__race') { raceMs = Number((req.url.match(/ms=(\d+)/) || [])[1] || 0); res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"raceMs":' + raceMs + '}'); }
  if (u === '/__empty') { emptyDb = /on=1/.test(req.url); res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"emptyDb":' + emptyDb + '}'); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    return readBody(() => { const r = RPCS[fn]; return J(typeof r === 'function' ? r() : (r || { ok: true })); });
  }
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') return J({});
    const view = u.split('/rest/v1/')[1];
    const respond = () => J(pick(view, req.url) || []);
    if (view === 'v_events' && raceMs > 0 && req.url.indexOf('lte.') < 0) return setTimeout(respond, raceMs); // 只延迟初始窗
    return respond();
  }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
});

const out = [];
const ok = (n, c, d) => { out.push((c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : '')); };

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
  const probe = () => p.evaluate(() => window.ZF_B205 ? window.ZF_B205.probe() : null);
  const sec$ = '#page-snapshots [data-tab-panel-id="events"] > section';
  const domState = () => p.evaluate((sel) => {
    const sec = document.querySelector(sel);
    if (!sec) return { hasSec: false };
    const barF = sec.querySelector('#zfB205FlowBar');
    const barA = sec.querySelector('#zfB205AllBar');
    return {
      hasSec: true,
      nativeFlowRows: sec.querySelectorAll('.event-row:not(.zfb205-row)').length,
      flowMoreRows: sec.querySelectorAll('#zfB205FlowMore .zfb205-row').length,
      flowBarTxt: barF ? (barF.textContent || '').trim() : null,
      flowMoreHtml: (sec.querySelector('#zfB205FlowMore') || {}).innerHTML || '',
      flowCount: (sec.querySelector('#zfFlowCount') || {}).textContent || null,
      allNativeRows: sec.querySelectorAll('#zfb75Rows .zfb75-row').length,
      allMoreRows: sec.querySelectorAll('#zfB205AllMore .zfb205-row').length,
      allBarTxt: barA ? (barA.textContent || '').trim() : null,
      allMoreHtml: (sec.querySelector('#zfB205AllMore') || {}).innerHTML || '',
      allCount: (sec.querySelector('#zfb75Count') || {}).textContent || null,
      note200: Array.from(sec.querySelectorAll('.zfmod-note')).some(n => (n.textContent || '').trim().indexOf('仅显示前') === 0),
      firstNativeSmalls: Array.from(sec.querySelectorAll('.event-row:not(.zfb205-row) .event-copy small')).slice(0, 10).map(x => x.textContent),
      firstNativeStrongs: Array.from(sec.querySelectorAll('.event-row:not(.zfb205-row) .event-copy strong')).slice(0, 10).map(x => x.textContent)
    };
  }, sec$);

  try {
    /* ========== T0 源码静态断言（区分性） ========== */
    const t0 = {
      modExists: SRC.length > 0,
      loadOlder: SRC.indexOf('function loadOlder(') >= 0,
      bar: SRC.indexOf('zfB205FlowBar') >= 0,
      keyset: SRC.indexOf('created_at=lte.') >= 0,
      registered: /'b205'/.test(APPJS)
    };
    ok('T0 源码：mod-b205 含 loadOlder + zfB205FlowBar + keyset(created_at=lte.) + app.js 注册',
      t0.modExists && t0.loadOlder && t0.bar && t0.keyset && t0.registered, JSON.stringify(t0));

    /* ========== T0b index.html 冻结基线未动（两侧不变量） ========== */
    const ihash = INDEX.length ? crypto.createHash('sha256').update(INDEX).digest('hex') : null;
    ok('T0b index.html 冻结基线未动（289,862 B + sha256 d61e0c21…5724f）',
      INDEX.length === 289862 && ihash === 'd61e0c218591a944f0c37882ae17e48f196366fbee140d579560f9b3f655724f',
      'bytes=' + INDEX.length + ' sha256=' + ihash);

    /* ========== 进「状态变更流水」页签 ========== */
    await p.goto(`http://localhost:${PORT}/#snapshots`, { waitUntil: 'networkidle2', timeout: 30000 });
    try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
    await wait(800);
    await p.click('.subnav-btn[data-tab-target="events"]');
    await waitFn(() => window.ZF_EV && document.querySelectorAll('#page-snapshots [data-tab-panel-id="events"] .event-row').length >= 10, 12000);
    await wait(600);

    /* ========== T1 状态视图初始（区分性） ========== */
    const pr1 = await probe();
    const d1 = await domState();
    ok('T1 初始：baseCount=40 + 操作条存在且按钮「加载更早 200 条」+ 原生 10 行（40 窗内流事件）',
      !!(pr1 && pr1.baseCount === 40 && d1.hasSec && d1.flowBarTxt && d1.flowBarTxt.indexOf('加载更早 200 条') >= 0 &&
        d1.nativeFlowRows === 10),
      JSON.stringify({ pr1, nativeFlowRows: d1.nativeFlowRows, flowBarTxt: d1.flowBarTxt }));

    /* ========== T2 点「加载更早」一页（区分性） ========== */
    const t2clicked = await p.evaluate(() => {
      const btn = document.querySelector('#zfB205FlowBar [data-b205-more]');
      if (btn) { btn.click(); return true; } return false;
    });
    await waitFn(() => window.ZF_B205 && window.ZF_B205.probe().fetches === 1, 10000);
    await wait(500);
    const pr2 = await probe();
    const d2 = await domState();
    ok('T2 翻一页：fetches=1、fullCount=239、续接 10 行、计数「共 60 条」、续接含 40 窗外事件(events[201])时间戳',
      !!(t2clicked && pr2 && pr2.fullCount === 239 && d2.flowMoreRows === 10 &&
        (d2.flowCount || '').indexOf('共 60 条') >= 0 &&
        d2.flowMoreHtml.indexOf(fmtFull(EVENTS[201].created_at)) >= 0),
      JSON.stringify({ t2clicked, fullCount: pr2 && pr2.fullCount, flowMoreRows: d2.flowMoreRows, flowCount: d2.flowCount, want: fmtFull(EVENTS[201].created_at) }));

    /* ========== T3 降级：拉取失败 → 加载失败+重试 → 恢复（区分性） ========== */
    await p.evaluate(() => {
      const api = window.ZF_API;
      api.__origRead205 = api.read;
      api.read = function (v, q) {
        if (q && q.indexOf('created_at=lte.') >= 0) return Promise.reject(new Error('mock 500'));
        return api.__origRead205.apply(api, arguments);
      };
    });
    await p.evaluate(() => { const b = document.querySelector('#zfB205FlowBar [data-b205-more]'); if (b) b.click(); });
    await waitFn(() => window.ZF_B205 && window.ZF_B205.probe().err !== '', 8000);
    await wait(300);
    const d3a = await domState();
    const t3fail = !!(d3a.flowBarTxt && d3a.flowBarTxt.indexOf('加载失败') >= 0 && d3a.flowBarTxt.indexOf('重试') >= 0 &&
      d3a.nativeFlowRows === 50); // 原生行仍在，不白屏
    await p.evaluate(() => {
      const api = window.ZF_API;
      if (api.__origRead205) { api.read = api.__origRead205; delete api.__origRead205; }
      const b = document.querySelector('#zfB205FlowBar [data-b205-retry]'); if (b) b.click();
    });
    await waitFn(() => window.ZF_B205 && window.ZF_B205.probe().fetches === 2, 10000);
    await wait(500);
    const pr3 = await probe();
    ok('T3 降级：拉取失败 →「加载失败」+重试、原生行 50 不白屏；重试成功 fetches=2、fullCount=438',
      !!(t3fail && pr3 && pr3.fetches === 2 && pr3.fullCount === 438 && pr3.err === ''),
      JSON.stringify({ t3fail, barTxt: d3a.flowBarTxt, pr3 }));

    /* ========== T4 连续翻页到底（区分性） ========== */
    await p.evaluate(async () => {
      if (!window.ZF_B205) return false; /* 红控 dist_before 无本模块：守卫防中断（「全程无中断」纪律） */
      for (let i = 0; i < 10; i++) { const more = await window.ZF_B205.loadOlder(); if (!more) break; }
      return true;
    });
    await wait(600);
    const pr4 = await probe();
    const d4 = await domState();
    ok('T4 到底：reachedEnd、fullCount=700、操作条「已到最早记录 · 库内共 700 条」、续接 125 行、计数「共 175 条」、含最旧流事件(events[697])',
      !!(pr4 && pr4.reachedEnd === true && pr4.fullCount === 700 &&
        d4.flowBarTxt && d4.flowBarTxt.indexOf('已到最早记录') >= 0 && d4.flowBarTxt.indexOf('库内共 700 条') >= 0 &&
        d4.flowMoreRows === 125 && (d4.flowCount || '').indexOf('共 175 条') >= 0 &&
        d4.flowMoreHtml.indexOf(fmtFull(EVENTS[697].created_at)) >= 0),
      JSON.stringify({ pr4, barTxt: d4.flowBarTxt, flowMoreRows: d4.flowMoreRows, flowCount: d4.flowCount, want: fmtFull(EVENTS[697].created_at) }));

    /* ========== T5 全部事件视图（区分性） ========== */
    await p.evaluate(() => { const b = document.querySelector('#zfb75Sw button[data-v="all"]'); if (b) b.click(); });
    await waitFn(() => {
      const sec = document.querySelector('#page-snapshots [data-tab-panel-id="events"] > section');
      return sec && sec.classList.contains('zfb75-all') && sec.querySelectorAll('#zfb75Rows .zfb75-row').length >= 200;
    }, 12000);
    await wait(700);
    const pr5 = await probe();
    const d5 = await domState();
    ok('T5 全部事件视图：原生 200 行 + 续接 500 行、「仅显示前」提示移除、计数「共 700 条（库内全量）」、含最旧一条(events[699])',
      !!(pr5 && pr5.view === 'all' && d5.allNativeRows === 200 && d5.allMoreRows === 500 &&
        d5.note200 === false && (d5.allCount || '').indexOf('共 700 条（库内全量）') >= 0 &&
        d5.allMoreHtml.indexOf(fmtFull(EVENTS[699].created_at)) >= 0),
      JSON.stringify({ view: pr5 && pr5.view, allNativeRows: d5.allNativeRows, allMoreRows: d5.allMoreRows, note200: d5.note200, allCount: d5.allCount, want: fmtFull(EVENTS[699].created_at) }));

    /* ========== T6 切回状态视图：前 10 行无回归（两侧不变量） ========== */
    await p.evaluate(() => { const b = document.querySelector('#zfb75Sw button[data-v="status"]'); if (b) b.click(); });
    await waitFn(() => {
      const sec = document.querySelector('#page-snapshots [data-tab-panel-id="events"] > section');
      return sec && !sec.classList.contains('zfb75-all') && sec.querySelectorAll('.event-row:not(.zfb205-row)').length >= 10;
    }, 10000);
    await wait(600);
    const d6 = await domState();
    const wantSmalls = [1, 5, 9, 13, 17, 21, 25, 29, 33, 37].map(i => fmtFull(EVENTS[i].created_at));
    const t6smalls = d6.firstNativeSmalls.every((s, i) => (s || '').indexOf(wantSmalls[i]) >= 0);
    const t6strongs = d6.firstNativeStrongs.every(s => (s || '').indexOf('存活节点甲：整理状态 未整理 → 已整理') >= 0);
    ok('T6 前 10 行（40 窗内最新流事件）时间戳与文案逐字一致（40 条以内显示无回归）',
      !!(d6.firstNativeSmalls.length === 10 && t6smalls && t6strongs),
      JSON.stringify({ smalls: d6.firstNativeSmalls, strongs: d6.firstNativeStrongs, wantSmalls }));

    /* ========== T7 探针（区分性） ========== */
    const pr7 = await probe();
    ok('T7 探针 ZF_B205：version=b205、fetches=4、atEnd=true',
      !!(pr7 && pr7.version === 'b205' && pr7.fetches === 4 && pr7.atEnd === true),
      JSON.stringify(pr7));

    /* ========== T8 零 JS 异常（两侧不变量） ========== */
    ok('T8 零 JS 异常', errs.length === 0, errs.join(' | '));

    /* ========== T9/T10 首屏竞态（区分性，KM 验收打回复现路径） ========== */
    const setRace = ms => new Promise(r => http.get(`http://localhost:${PORT}/__race?ms=${ms}`, res => { res.resume(); res.on('end', r); }));
    async function racePage(errsArr) {
      const pg = await b.newPage(); await pg.setViewport({ width: 1440, height: 900 });
      pg.on('pageerror', e => errsArr.push('pageerror:' + e.message));
      pg.on('console', m2 => { if (m2.type() === 'error' && m2.text().indexOf('Failed to load resource') < 0) errsArr.push('console:' + m2.text()); });
      await pg.evaluateOnNewDocument(() => {
        localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
      });
      await pg.goto(`http://localhost:${PORT}/#snapshots`, { waitUntil: 'domcontentloaded', timeout: 30000 }); // networkidle2 会被挂起的延迟请求卡住
      try { await pg.waitForFunction(() => window.ZF_B205 && window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 25000 }); } catch (e) { }
      await pg.click('.subnav-btn[data-tab-target="events"]').catch(() => { });
      return pg;
    }
    // 延迟窗口内轮询取证：基窗未就绪（baseCount=0）样本下 atEnd 必须 false、操作条绝不显示「已到最早记录」
    async function pollRace(pg, barSel) {
      const acc = { sawPending: false, sawWaitTxt: false, badEndTxt: 0, badAtEnd: 0, badReady: 0, samples: 0 };
      const t0 = Date.now();
      while (Date.now() - t0 < 2600) {
        const smp = await pg.evaluate((sel) => {
          if (!window.ZF_B205) return null; /* 红控守卫：不中断 */
          const pr = window.ZF_B205.probe();
          const bar = document.querySelector(sel);
          return { baseCount: pr.baseCount, atEnd: pr.atEnd, ready: pr.ready, barTxt: bar ? (bar.textContent || '').trim() : null };
        }, barSel).catch(() => null);
        if (smp) {
          acc.samples++;
          if (smp.baseCount === 0) {
            acc.sawPending = true;
            if (smp.ready !== false) acc.badReady++;
            if (smp.atEnd !== false) acc.badAtEnd++;
            if (smp.barTxt && smp.barTxt.indexOf('\u5df2\u5230\u6700\u65e9\u8bb0\u5f55') >= 0) acc.badEndTxt++;
            if (smp.barTxt && smp.barTxt.indexOf('\u6d41\u6c34\u52a0\u8f7d\u4e2d') >= 0) acc.sawWaitTxt = true;
          }
        }
        await wait(250);
      }
      return acc;
    }

    /* ----- T9 状态视图竞态 ----- */
    await setRace(4000);
    const errs2 = [];
    const p2 = await racePage(errs2);
    const race1 = await pollRace(p2, sec$ + ' #zfB205FlowBar');
    ok('T9a 竞态·状态视图延迟中：基窗 0 条时 atEnd=false、绝不显示「已到最早记录」、显示「流水加载中…」',
      !!(race1.sawPending && race1.sawWaitTxt && race1.badEndTxt === 0 && race1.badAtEnd === 0 && race1.badReady === 0), JSON.stringify(race1));

    await p2.waitForFunction(() => window.ZF_B205 && window.ZF_B205.probe().baseCount > 0, { timeout: 15000 }).catch(() => { });
    await wait(700);
    const prR1 = await p2.evaluate(() => window.ZF_B205 ? window.ZF_B205.probe() : null);
    const dR1 = await p2.evaluate((sel) => {
      const bar = document.querySelector(sel + ' #zfB205FlowBar');
      return { barTxt: bar ? (bar.textContent || '').trim() : null, hasMore: !!document.querySelector(sel + ' #zfB205FlowBar [data-b205-more]') };
    }, sec$);
    ok('T9b 竞态·状态视图就绪后自愈：按钮「加载更早 200 条」出现、atEnd=false、无假计数「库内共」',
      !!(prR1 && prR1.baseCount === 40 && prR1.atEnd === false && dR1.hasMore &&
        dR1.barTxt && dR1.barTxt.indexOf('加载更早 200 条') >= 0 && dR1.barTxt.indexOf('库内共') < 0),
      JSON.stringify({ prR1, dR1 }));

    const t9click = await p2.evaluate(() => {
      if (!window.ZF_B205) return false; /* 红控守卫 */
      const btn = document.querySelector('#page-snapshots [data-tab-panel-id="events"] #zfB205FlowBar [data-b205-more]');
      if (btn) { btn.click(); return true; } return false;
    });
    await p2.waitForFunction(() => window.ZF_B205 && window.ZF_B205.probe().fetches === 1, { timeout: 10000 }).catch(() => { });
    await wait(500);
    const prR2 = await p2.evaluate(() => window.ZF_B205 ? window.ZF_B205.probe() : null);
    ok('T9c 竞态·状态视图翻页功能正常：fetches=1、fullCount=239',
      !!(t9click && prR2 && prR2.fetches === 1 && prR2.fullCount === 239), JSON.stringify({ t9click, prR2 }));
    await setRace(0);
    await p2.close();

    /* ----- T10 全部事件视图竞态 ----- */
    await setRace(4000);
    const errs3 = [];
    const p3 = await racePage(errs3);
    await p3.evaluate(() => { const sw = document.querySelector('#zfb75Sw button[data-v="all"]'); if (sw) sw.click(); }).catch(() => { });
    const race2 = await pollRace(p3, sec$ + ' #zfB205AllBar');
    ok('T10a 竞态·全部视图延迟中：基窗 0 条时 atEnd=false、绝不显示「已到最早记录」、显示「流水加载中…」',
      !!(race2.sawPending && race2.sawWaitTxt && race2.badEndTxt === 0 && race2.badAtEnd === 0 && race2.badReady === 0), JSON.stringify(race2));

    await p3.waitForFunction(() => window.ZF_B205 && window.ZF_B205.probe().baseCount > 0, { timeout: 15000 }).catch(() => { });
    await wait(700);
    const t10state = await p3.evaluate((sel) => {
      if (!window.ZF_B205) return null; /* 红控守卫 */
      const pr = window.ZF_B205.probe();
      const bar = document.querySelector(sel + ' #zfB205AllBar');
      const btn = document.querySelector(sel + ' #zfB205AllBar [data-b205-more]');
      const r = { view: pr.view, baseCount: pr.baseCount, atEnd: pr.atEnd, barTxt: bar ? (bar.textContent || '').trim() : null, clicked: false };
      if (btn) { btn.click(); r.clicked = true; }
      return r;
    }, sec$);
    await p3.waitForFunction(() => window.ZF_B205 && window.ZF_B205.probe().fetches === 1, { timeout: 10000 }).catch(() => { });
    await wait(600);
    const t10after = await p3.evaluate((sel) => {
      if (!window.ZF_B205) return null;
      const pr = window.ZF_B205.probe();
      return { fetches: pr.fetches, fullCount: pr.fullCount, allMoreRows: document.querySelectorAll(sel + ' #zfB205AllMore .zfb205-row').length };
    }, sec$);
    ok('T10b 竞态·全部视图就绪后自愈：按钮出现、atEnd=false、点击翻页 fetches=1 且续接行>0',
      !!(t10state && t10state.view === 'all' && t10state.atEnd === false && t10state.clicked &&
        t10state.barTxt && t10state.barTxt.indexOf('加载更早 200 条') >= 0 &&
        t10after && t10after.fetches === 1 && t10after.allMoreRows > 0),
      JSON.stringify({ t10state, t10after }));
    await setRace(0);
    await p3.close();

    /* ========== T11 竞态两轮零 JS 异常（两侧不变量） ========== */
    ok('T11 竞态两轮零 JS 异常', errs2.length === 0 && errs3.length === 0, (errs2.concat(errs3)).join(' | '));

    /* ----- T12 全部视图可见性（KM 前置判据：先量计算样式与渲染高度，再真实点击） ----- */
    const errs4 = [];
    const p4 = await racePage(errs4);
    await p4.waitForFunction(() => window.ZF_B205 && window.ZF_B205.probe().baseCount >= 40, { timeout: 15000 }).catch(() => { });
    await p4.evaluate(() => { const sw = document.querySelector('#zfb75Sw button[data-v="all"]'); if (sw) sw.click(); }).catch(() => { });
    await p4.waitForFunction(() => {
      const sec = document.querySelector('#page-snapshots [data-tab-panel-id="events"] > section');
      return sec && sec.classList.contains('zfb75-all') && sec.querySelector('#zfB205AllBar [data-b205-more]');
    }, { timeout: 12000 }).catch(() => { });
    await wait(600);
    const vis = await p4.evaluate((sel) => {
      if (!window.ZF_B205) return null; /* 红控守卫：不中断 */
      const meas = el => {
        if (!el) return null;
        const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
        return { display: cs.display, vis: cs.visibility, h: Math.round(r.height), w: Math.round(r.width) };
      };
      const sec = document.querySelector(sel);
      return {
        bar: meas(sec && sec.querySelector('#zfB205AllBar')),
        btn: meas(sec && sec.querySelector('#zfB205AllBar [data-b205-more]')),
        more: meas(sec && sec.querySelector('#zfB205AllMore')),
        moreRows: sec ? sec.querySelectorAll('#zfB205AllMore .zfb205-row').length : -1
      };
    }, sec$);
    ok('T12a 全部视图可见性：allBar/按钮/续接区 computed display≠none 且渲染高度>0、续接行>0（红控字面复现 DOM 有按钮但 display:none）',
      !!(vis && vis.bar && vis.btn && vis.more &&
        vis.bar.display !== 'none' && vis.bar.h > 0 &&
        vis.btn.display !== 'none' && vis.btn.h > 0 &&
        vis.more.display !== 'none' && vis.more.h > 0 && vis.moreRows > 0),
      JSON.stringify(vis));

    let t12clicked = false, t12clickErr = '';
    try { await p4.click(sec$ + ' #zfB205AllBar [data-b205-more]'); t12clicked = true; } catch (e) { t12clickErr = String(e && e.message || e); }
    await p4.waitForFunction(() => window.ZF_B205 && window.ZF_B205.probe().fetches === 1, { timeout: 10000 }).catch(() => { });
    await wait(600);
    const pr12 = await p4.evaluate(() => window.ZF_B205 ? window.ZF_B205.probe() : null);
    ok('T12b 真实点击「加载更早 200 条」成功（display:none 时 puppeteer click 抛错）：fetches=1',
      !!(t12clicked && pr12 && pr12.fetches === 1),
      JSON.stringify({ t12clicked, t12clickErr, fetches: pr12 && pr12.fetches }));

    /* ----- T13 翻页途中计数新口径（附带项1） ----- */
    const d13 = await p4.evaluate((sel) => {
      const c = document.querySelector(sel + ' #zfb75Count');
      return { count: c ? (c.textContent || '').trim() : null,
        allMoreRows: document.querySelectorAll(sel + ' #zfB205AllMore .zfb205-row').length };
    }, sec$);
    ok('T13 翻页途中计数新口径：#zfb75Count 显「已加载 699 条」（500 基窗+200−锚点去重1），不停滞在 500',
      !!(d13.count && d13.count.indexOf('\u5df2\u52a0\u8f7d 699 \u6761') >= 0), JSON.stringify(d13));
    await p4.close();

    /* ----- T14 空库边角（附带项2）：拉取完成 0 行直接判到底 ----- */
    await new Promise(r => http.get(`http://localhost:${PORT}/__empty?on=1`, res => { res.resume(); res.on('end', r); }));
    const errs5 = [];
    const p5 = await racePage(errs5);
    await p5.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.api && window.ZF_MOD.api.D && window.ZF_MOD.api.D.stats != null, { timeout: 15000 }).catch(() => { });
    await p5.waitForFunction((sel) => {
      const bar = document.querySelector(sel + ' #zfB205FlowBar');
      return bar && (bar.textContent || '').indexOf('\u5df2\u5230\u6700\u65e9\u8bb0\u5f55') >= 0;
    }, { timeout: 8000 }, sec$).catch(() => { });
    const d14 = await p5.evaluate((sel) => {
      if (!window.ZF_B205) return null; /* 红控守卫 */
      const pr = window.ZF_B205.probe();
      const bar = document.querySelector(sel + ' #zfB205FlowBar');
      return { atEnd: pr.atEnd, barTxt: bar ? (bar.textContent || '').trim() : null };
    }, sec$);
    ok('T14 空库边角：拉取完成 0 行判到底——「已到最早记录 · 库内共 0 条」、atEnd=true、不永显「流水加载中…」',
      !!(d14 && d14.atEnd === true && d14.barTxt &&
        d14.barTxt.indexOf('\u5df2\u5230\u6700\u65e9\u8bb0\u5f55') >= 0 &&
        d14.barTxt.indexOf('\u5e93\u5185\u5171 0 \u6761') >= 0 &&
        d14.barTxt.indexOf('\u6d41\u6c34\u52a0\u8f7d\u4e2d') < 0),
      JSON.stringify(d14));
    await new Promise(r => http.get(`http://localhost:${PORT}/__empty?on=0`, res => { res.resume(); res.on('end', r); }));
    await p5.close();

    /* ========== T15 可见性/空库两轮零 JS 异常（两侧不变量） ========== */
    ok('T15 可见性/空库两轮零 JS 异常', errs4.length === 0 && errs5.length === 0, (errs4.concat(errs5)).join(' | '));
  } catch (e) {
    ok('FATAL 异常中断', false, String(e && e.stack || e));
    try {
      const dbg = await p.evaluate(() => ({
        b205: typeof window.ZF_B205, ev: typeof window.ZF_EV, b75: typeof window.ZF_B75,
        hash: location.hash, ready: !!(window.ZF_MOD && window.ZF_MOD.ready),
        locked: document.body.classList.contains('zf-locked')
      }));
      console.log('DBG ' + JSON.stringify(dbg));
      console.log('DBG_ERRS ' + JSON.stringify(errs.slice(0, 12)));
    } catch (e2) { console.log('DBG evaluate failed: ' + e2.message); }
  } finally {
    await b.close();
    srv.close();
  }
  console.log(out.join('\n'));
  const fails = out.filter(l => l.indexOf('FAIL') === 0).length;
  console.log(fails ? ('FAILS: ' + fails) : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
