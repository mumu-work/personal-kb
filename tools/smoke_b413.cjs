/* 批次413 冒烟（BUG-320 收件箱「转出记录」台账再读取路径间歇超时）
   根因（QA 主任务评论 7723087497114160060）：初次载入读台账 5/5 成功，点「刷新」/撤销
   触发的再读取 5 次失败 4 次，18s 超时报「转出记录读取失败：…本次操作结果未确认」——
   ① renderLedger 挂 body 级 MO 的 sync 链（120ms debounce），撤销/转出后 renderAll 风暴
   里旧版无在途守卫、每次 sync 无条件发一条 v_events 读，18s 超时窗内堆成并发扇出，
   打满后端连接池（「再读取时机响应不稳」的自伤面）；② 纯读路径沿用写路径
   「操作结果未确认」文案属误导（转出/撤回实际早已成功）；③ 超时无重试。

   三层修法：① 有界重试（isTimeoutErr 类，指数退避 1.2s→3s 至多 2 次；403/404 不重试）
             ② 在途守卫（ledgerBusy + ledgerWant 合并，风暴收敛后至多补读一次）
             ③ 文案纠偏（90s 内有转出/撤回成功 →「操作本身已成功」；否则 →「读取超时，点刷新重试」；
                两条路径均不再出现「操作结果未确认」）

   断言组（【区分】=旧版红控预期红，【两侧】=两侧皆绿）：
   T0a【区分】mod-b76.js 源码锚：BUG-320 / readLedgerWithRetry / ledgerBusy / lastOpOkAt / isTimeoutErr
   T0b【区分】api.js read(view, query, opts) 三参透传锚（批413 注释）
   T0c【区分】sb.js S.table(name, query, opts) 三参锚
   T0d【两侧】app.js 注册行含 'b76'
   T6a【两侧】初始载入路径回归：正常夹具下台账 6 行照常渲染（初始载入不回归）
   T6b【区分】初始载入后 ZF_BT76.state.ledgerReads.n >= 1（新探针在位）
   T1 【区分】超时重试链路：桩前 2 次 v_events 挂起，ledgerTimeoutMs=400 注入 → 重试 2 次后成功，
        retries>=2、行数恢复 6
   T2 【区分】在途合并（桩侧请求计数，两侧可比）：1 条挂起在途窗口内连触发 sync×8 + 刷新按钮 +
        renderLedger(false) —— 新树桩只见 2~4 条（busy 合并），旧版每触发一条扇出（红）
   T3a【区分】文案纠偏·近操作：挂死 + lastOpOkAt 新鲜 →「操作本身已成功」且无「操作结果未确认」
   T3b【区分】文案纠偏·无近期操作：挂死 + lastOpOkAt 陈旧 →「台账读取超时」且无「操作结果未确认」
   T4 【两侧】确定性失败（403）不重试且保持「转出记录读取失败：」原口径（retries 不增）
   T5 【区分·验收】连续 10 次点「刷新」按钮（桩每 3 条请求挂死一条 >18s）：成功率 >= 9/10
        —— 新树被重试救活；旧版命中点击 18s 超时出误导文案（红）
   T7 【两侧】全程零 JS 异常

   跑法：node tools/smoke_b413.cjs（SMOKE_DIST 默认 .. 即仓库根）；
        红控 SMOKE_DIST=/tmp/dist_b413_pre（git archive cf5b756f 构造），T0a/T0b/T0c/T1/T2/T3a/T3b/T5/T6b
        预期红且全程不中断，T0d/T4/T6a/T7 两侧皆绿 */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let MB76 = '', APPJS = '', APIJS = '', SBJS = '';
try { MB76 = fs.readFileSync(path.join(DIST, 'app', 'mod-b76.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { APIJS = fs.readFileSync(path.join(DIST, 'app', 'api.js'), 'utf8'); } catch (e) { }
try { SBJS = fs.readFileSync(path.join(DIST, 'app', 'sb.js'), 'utf8'); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9950 + Math.floor(Math.random() * 200)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();

/* ---------- 夹具：v_events（object_type=pending），沿用 smoke_b259 口径 ----------
   pid A：转出(t-5h) → 撤回(t-4h) → 再次转出(t-1h)；pid B：只转出一次(t-3h)；
   pid C：转出→撤回→转出→撤回→转出(t-10h..t-6h)。台账 keep = A2 + B1 + C3 = 6 行 */
const MOD = 'm4130000-0000-4000-8000-0000000000m1';
const N1 = 'n4130000-0000-4000-8000-0000000000n01';
const BLK = 'b4130000-0000-4000-8000-0000000000b01';
const PA = 'p4130000-0000-4000-8000-0000000000p1';
const PB = 'p4130000-0000-4000-8000-0000000000p2';
const PC = 'p4130000-0000-4000-8000-0000000000p3';
let evSeq = 100;
const ev = (pid, action, at, detail) => ({
  id: 'e413000' + (evSeq++) + '-0000-4000-8000-0000000000e1',
  object_type: 'pending', object_id: pid, action: action,
  detail: detail || {}, created_at: at
});
const EVENTS = [
  ev(PC, 'pending_convert', iso(10 * 3600e3), { mode: 'node', nodeId: N1, title: 'C-第一笔新建节点', text: 'C-第一笔转出原文' }),
  ev(PC, 'pending_undo', iso(9 * 3600e3), { at: iso(9 * 3600e3) }),
  ev(PC, 'pending_convert', iso(8 * 3600e3), { mode: 'block', nodeId: N1, blockId: BLK, title: 'C-第二笔补充', text: 'C-第二笔转出原文' }),
  ev(PC, 'pending_undo', iso(7 * 3600e3), { at: iso(7 * 3600e3) }),
  ev(PC, 'pending_convert', iso(6 * 3600e3), { mode: 'block', nodeId: N1, blockId: BLK, title: 'C-第三笔补充', text: 'C-第三笔转出原文' }),
  ev(PA, 'pending_convert', iso(5 * 3600e3), { mode: 'block', nodeId: N1, blockId: BLK, title: 'A-第一笔补充', text: 'A-第一笔转出原文' }),
  ev(PA, 'pending_undo', iso(4 * 3600e3), { at: iso(4 * 3600e3) }),
  ev(PA, 'pending_convert', iso(1 * 3600e3), { mode: 'block', nodeId: N1, blockId: BLK, title: 'A-第二笔补充', text: 'A-第二笔转出原文' }),
  ev(PB, 'pending_convert', iso(3 * 3600e3), { mode: 'material', materialId: 'mt4130000-0000-4000-8000-0000000000t1', title: 'B-资料', text: 'B-唯一一笔转出原文' })
];

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 1, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.26', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 }, fn_node_open: { ok: true },
  fn_relation_repairs: { items: [] }, fn_attachment_list: { total: 0, items: [] },
  fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_relation_extra_keys: () => ({ keys: ['confidence'] }),
  fn_version_retention_get: () => ({ keep: 20, total: 0, active: 0, tombstoned: 0, milestones: 0 }),
  fn_version_list: () => ({ items: [] }),
  fn_pending_reopen: () => ({ ok: true, reopened: true, previous: 'resolve', remaining: 0,
    rolledBack: { mode: 'block', block: 'rolledBack', blockId: BLK, nodeId: N1 } }),
  fn_event_add: (body) => {
    EVENTS.push(ev(String((body && body.p_id) || ''), String((body && body.p_action) || ''), new Date().toISOString(),
      (body && body.p_detail) || {}));
    return { ok: true };
  }
};

/* ---------- 桩侧故障注入（BUG-320 专用）----------
   failMode 由测试用 evaluate 经 HTTP 无法改——桩在 Node 侧，用 /__setfail 控制端点切换。
   模式：
     null                     —— 全正常
     { mode:'hangFirst', n }  —— 前 n 条 v_events 请求挂死不回（>前端超时）
     { mode:'hangAll' }       —— 所有 v_events 请求挂死
     { mode:'code', code }    —— v_events 立即回该状态码（确定性失败，不重试）
     { mode:'mod', m }        —— 全局 v_events 序号 % m === 0 的请求挂死（间歇注入） */
let failMode = null;
let evReqSeq = 0;
const evReqLog = [];

function pick(view, url) {
  if (view.indexOf('v_events') === 0) return EVENTS.slice().sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  if (view.indexOf('v_nodes') === 0) return [
    { id: N1, module_id: MOD, parent_id: null, number: '1', title: '夹具节点一', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view.indexOf('v_module_stats') === 0) return [
    { module_id: MOD, name: '夹具模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view.indexOf('v_node_ext') === 0) return [{ id: N1, node_role: '普通', rev: 1 }];
  return [];
}

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u === '/__setfail') {
    return readBody(b => {
      try {
        failMode = b ? JSON.parse(b) : null;
        if (failMode) failMode.base = evReqSeq; /* 注入生效点：模式序号相对本次设置，不受初始载入请求推高影响 */
        return J({ ok: true, mode: failMode });
      } catch (e) { return J({ ok: false }, 400); }
    });
  }
  if (u === '/__getfail') return J({ failMode, evReqSeq, evReqLog: evReqLog.slice() });
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    return readBody(b => {
      try {
        let body = null; try { body = b ? JSON.parse(b) : null; } catch (e) { }
        const r = RPCS[fn];
        return J(typeof r === 'function' ? r(body) : (r || { ok: true }));
      } catch (e) {
        return J({ code: 'P0001', message: String((e && e.message) || e) }, 500);
      }
    });
  }
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') return J({});
    const view = u.split('/rest/v1/')[1];
    if (view.indexOf('v_events') === 0) {
      evReqSeq++; evReqLog.push(evReqSeq);
      const fm = failMode;
      if (fm) {
        const rel = evReqSeq - (fm.base || 0);
        if (fm.mode === 'code') return J({ code: '42501', message: 'RLS denied' }, fm.code);
        if (fm.mode === 'hangAll') return;                      /* 挂死：不回，前端超时兜底 */
        if (fm.mode === 'hangFirst' && rel <= fm.n) return;      /* 本次设置后的前 n 条挂死 */
        if (fm.mode === 'mod' && rel % fm.m === 0) return;       /* 本次设置后每 m 条间歇挂死 */
      }
    }
    return J(pick(view, req.url) || []);
  }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
});

const out = [];
let fails = 0;
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };

const setFail = async (p, mode) => {
  const r = await p.evaluate(async (m) => {
    const res = await fetch('/__setfail', { method: 'POST', headers: { 'content-type': 'application/json' }, body: m === null ? '' : JSON.stringify(m) });
    return res.json();
  }, mode);
  return r;
};
const getFail = async (p) => p.evaluate(async () => (await (await fetch('/__getfail')).json()));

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
    /* 强制 b388 引导走 origin（本地静态服）车道：默认车道表 jsd-gcore 先试，会按 manifest.commit
       从 jsdelivr CDN 拉线上钉版旧文件——本地树改动根本不生效（沙箱直连外网可达，CDN 必成功）。
       红控树 manifest 与文件自洽，注入后同样只走本地。 */
    window.ZF_B388_LANES = [{ id: 'origin', base: '' }];
  });

  /* ---- T0 源码锚 ---- */
  ok('T0a src-mod-b76-bug320', MB76.indexOf('BUG-320') >= 0 && MB76.indexOf('readLedgerWithRetry') >= 0 &&
    MB76.indexOf('ledgerBusy') >= 0 && MB76.indexOf('lastOpOkAt') >= 0 && MB76.indexOf('isTimeoutErr') >= 0,
    'app/mod-b76.js 缺 BUG-320 治理锚（旧版：无重试/无在途守卫/误导文案）');
  ok('T0b src-api-read-3args', APIJS.indexOf('read(view, query, opts)') >= 0 && APIJS.indexOf('批413') >= 0,
    'app/api.js 缺 read(view, query, opts) 三参透传锚');
  ok('T0c src-sb-table-3args', SBJS.indexOf('S.table = function (name, query, opts)') >= 0,
    'app/sb.js 缺 S.table(name, query, opts) 三参锚');
  ok('T0d src-appjs-register', APPJS.indexOf("'b76'") >= 0, 'app.js 未注册 b76');

  /* ---- 初始载入（failMode=null，全正常）---- */
  await p.goto('http://localhost:' + PORT + '/#pending', { waitUntil: 'networkidle2', timeout: 30000 });
  try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
  await p.waitForFunction(() => {
    const l = document.getElementById('zfB76LedgerList');
    return l && l.querySelectorAll('.zf-b76-lg-row').length >= 6;
  }, { timeout: 15000 }).catch(() => { });
  await wait(600);
  const initRows = await p.evaluate(() => document.querySelectorAll('#zfB76LedgerList .zf-b76-lg-row').length);
  ok('T6a initial-load-rows-6', initRows === 6, 'rows=' + initRows + '（初始载入路径回归域）');
  const initN = await p.evaluate(() => (window.ZF_BT76 && ZF_BT76.state && ZF_BT76.state.ledgerReads) ? ZF_BT76.state.ledgerReads.n : null);
  ok('T6b initial-probe-n>=1', initN !== null && initN >= 1, 'ledgerReads.n=' + JSON.stringify(initN) + '（旧版：无探针）');

  /* 用例间起点闸：等上一轮链（含初始载入 MO 尾巴链）闭合——busy 在途时注入/触发会被合并进
     want，且在途请求是注入前发出的（18s 默认超时），断言窗口内链永不闭合（首轮 T1 实红教训） */
  const waitIdle = () => p.waitForFunction(() => window.ZF_BT76 && ZF_BT76.state && !ZF_BT76.state.ledgerBusy, { timeout: 12000 }).catch(() => { });

  /* ---- 探针注入：缩短超时与重试间隔（仅本套件用，注入点 state.ledgerTimeoutMs）---- */
  const injectTune = () => p.evaluate(() => {
    if (!(window.ZF_BT76 && ZF_BT76.state)) return false;
    ZF_BT76.state.ledgerTimeoutMs = 400;         /* 单次读取 400ms 超时（代替 sb.js 默认 18s） */
    ZF_BT76.state.ledgerRetryDelays = [150, 300]; /* 重试退避 150ms → 300ms（代替线上 1.2s → 3s） */
    return true;
  });
  await waitIdle();
  const injected = await injectTune();
  const ledgerText = () => p.evaluate(() => {
    const l = document.getElementById('zfB76LedgerList');
    return l ? String(l.textContent || '') : '';
  });
  const probe = () => p.evaluate(() => {
    if (!(window.ZF_BT76 && ZF_BT76.state && ZF_BT76.state.ledgerReads)) return { old: true };
    const r = ZF_BT76.state.ledgerReads;
    return { old: false, n: r.n, retries: r.retries, fails: r.fails, busy: !!ZF_BT76.state.ledgerBusy };
  });
  const evReqCount = async () => (await getFail(p)).evReqSeq;

  /* ---- T1 超时重试链路：前 2 条挂死 → 重试 2 次后成功 ---- */
  await setFail(p, { mode: 'hangFirst', n: 2 });
  const before1 = await evReqCount();
  await p.evaluate(() => { if (window.ZF_BT76 && ZF_BT76.renderLedger) ZF_BT76.renderLedger(true); });
  /* 等重试链特征：retries>=2 且链已闭合——初始载入的 6 行常驻 DOM，
     只看行数会立即假满足（首轮 T1 实红教训：probe 在第 1 次尝试在途时就读了） */
  let t1chain = false;
  try {
    await p.waitForFunction(() => {
      const s = window.ZF_BT76 && ZF_BT76.state;
      if (!s || !s.ledgerReads) return false;
      return s.ledgerReads.retries >= 2 && !s.ledgerBusy;
    }, { timeout: 8000 });
    t1chain = true;
  } catch (e) { }
  await wait(300);
  const rows1 = await p.evaluate(() => document.querySelectorAll('#zfB76LedgerList .zf-b76-lg-row').length);
  const after1 = await evReqCount();
  const pr1 = await probe();
  ok('T1a retry-renders-rows', t1chain === true && rows1 === 6, 'chain=' + t1chain + ' rows=' + rows1 + '（重试链未恢复渲染）');
  ok('T1b retry-retries>=2', injected && pr1.old === false && pr1.retries >= 2,
    'probe=' + JSON.stringify(pr1) + '（旧版：无重试，18s 超时前必红）');
  ok('T1c retry-req-delta', after1 - before1 >= 3, 'reqDelta=' + (after1 - before1) + '（1 次初始 + 2 次重试）');
  await setFail(p, null);
  await wait(200);

  /* ---- T2 在途合并（桩侧请求计数，两侧可比）---- */
  await waitIdle();
  await setFail(p, { mode: 'hangFirst', n: 1 }); /* 第 1 条挂死：制造在途窗口 */
  const before2 = await evReqCount();
  await p.evaluate(() => {
    if (window.ZF_BT76 && ZF_BT76.renderLedger) ZF_BT76.renderLedger(true); /* 进入在途（400ms 超时窗内） */
  });
  await wait(80); /* 确保请求已发出、busy 已置位 */
  await p.evaluate(() => {
    /* 在途窗口内高频触发：8 次 sync（MO 风暴等价）+ 1 次刷新按钮 + 1 次 renderLedger(false) */
    for (let i = 0; i < 8; i++) { if (window.ZF_BT76 && ZF_BT76.sync) ZF_BT76.sync(); }
    const btn = document.querySelector('[data-b76-act="ledger-refresh"]');
    if (btn) btn.click();
    if (window.ZF_BT76 && ZF_BT76.renderLedger) ZF_BT76.renderLedger(false);
  });
  await wait(3500); /* 新树：400ms 超时→150ms 重试→成功→want 补读；旧树：挂的 1 条 3.5s 后仍未回、扇出请求已全部发出 */
  const after2 = await evReqCount();
  const delta2 = after2 - before2;
  console.log('  [T2] 桩侧 v_events 请求增量 =', delta2, '（旧版预期 ~11：无在途守卫每次 sync 各发一条）');
  ok('T2 busy-merge-delta<=6', delta2 <= 6, '桩侧 v_events 请求增量=' + delta2 + '（含渲染后 MO 尾巴读 1-2 条的正常收敛；旧版：每次 sync 无条件各发一条，扇出 14+）');
  await setFail(p, null);
  await p.evaluate(() => { if (window.ZF_BT76 && ZF_BT76.renderLedger) ZF_BT76.renderLedger(true); });
  await wait(1000);

  /* ---- T3a 文案纠偏·近操作（挂死 + lastOpOkAt 新鲜）---- */
  await waitIdle();
  await setFail(p, { mode: 'hangAll' });
  await p.evaluate(() => {
    if (window.ZF_BT76 && ZF_BT76.state) ZF_BT76.state.lastOpOkAt = Date.now(); /* 刚转出/撤回成功 */
    if (window.ZF_BT76 && ZF_BT76.renderLedger) ZF_BT76.renderLedger(true);
  });
  let t3aTxt = '';
  try {
    await p.waitForFunction(() => {
      const l = document.getElementById('zfB76LedgerList');
      const t = l ? String(l.textContent || '') : '';
      return t.indexOf('超时') >= 0 || t.indexOf('失败') >= 0;
    }, { timeout: 6000 });
    t3aTxt = await ledgerText();
  } catch (e) { t3aTxt = await ledgerText(); }
  ok('T3a msg-recent-op-ok', t3aTxt.indexOf('操作本身已成功') >= 0 && t3aTxt.indexOf('未确认') < 0,
    'text="' + t3aTxt.slice(0, 120) + '"（旧版：『本次操作结果未确认』误导口径）');

  /* ---- T3b 文案纠偏·无近期操作（挂死 + lastOpOkAt 陈旧）---- */
  await p.evaluate(() => {
    if (window.ZF_BT76 && ZF_BT76.state) ZF_BT76.state.lastOpOkAt = Date.now() - 200000; /* 无近期操作 */
    if (window.ZF_BT76 && ZF_BT76.renderLedger) ZF_BT76.renderLedger(true);
  });
  let t3bTxt = '';
  try {
    await p.waitForFunction(() => {
      const l = document.getElementById('zfB76LedgerList');
      const t = l ? String(l.textContent || '') : '';
      return t.indexOf('读取超时') >= 0;
    }, { timeout: 6000 });
    t3bTxt = await ledgerText();
  } catch (e) { t3bTxt = await ledgerText(); }
  ok('T3b msg-plain-timeout', t3bTxt.indexOf('台账读取超时') >= 0 && t3bTxt.indexOf('未确认') < 0 && t3bTxt.indexOf('操作本身已成功') < 0,
    'text="' + t3bTxt.slice(0, 120) + '"');
  ok('T3c msg-no-unconfirmed-anywhere', t3aTxt.indexOf('未确认') < 0 && t3bTxt.indexOf('未确认') < 0, '任一路径仍出现「未确认」误导口径');
  await setFail(p, null);

  /* ---- T4 确定性失败（403）不重试、保持原口径 ---- */
  await waitIdle();
  const pr4before = await probe();
  await setFail(p, { mode: 'code', code: 403 });
  await p.evaluate(() => { if (window.ZF_BT76 && ZF_BT76.renderLedger) ZF_BT76.renderLedger(true); });
  let t4Txt = '';
  try {
    await p.waitForFunction(() => {
      const l = document.getElementById('zfB76LedgerList');
      const t = l ? String(l.textContent || '') : '';
      return t.indexOf('读取失败') >= 0;
    }, { timeout: 4000 });
    t4Txt = await ledgerText();
  } catch (e) { t4Txt = await ledgerText(); }
  const pr4after = await probe();
  const retriesBefore = pr4before.old ? null : pr4before.retries;
  const retriesAfter = pr4after.old ? null : pr4after.retries;
  ok('T4a deterministic-no-retry', retriesAfter === null ? true : (retriesAfter === retriesBefore),
    'retries ' + JSON.stringify(retriesBefore) + '→' + JSON.stringify(retriesAfter) + '（确定性失败重试无意义）');
  ok('T4b deterministic-original-msg', t4Txt.indexOf('转出记录读取失败') === 0 && t4Txt.indexOf('未确认') < 0,
    'text="' + t4Txt.slice(0, 120) + '"');
  await setFail(p, null);
  await p.evaluate(() => { if (window.ZF_BT76 && ZF_BT76.renderLedger) ZF_BT76.renderLedger(true); });
  await wait(2500);

  /* ---- T5 连续 10 次点「刷新」按钮（间歇挂死注入）成功率 >= 9/10 ---- */
  await setFail(p, { mode: 'mod', m: 3 }); /* 每 3 条请求挂死一条：新树 400ms 超时→重试救活；旧版 18s 超时→误导文案 */
  let success = 0; const t5detail = [];
  for (let i = 0; i < 10; i++) {
    const clicked = await p.evaluate(() => {
      const btn = document.querySelector('[data-b76-act="ledger-refresh"]');
      if (!btn) return false; btn.click(); return true;
    });
    let good = false;
    try {
      await p.waitForFunction(() => {
        const l = document.getElementById('zfB76LedgerList');
        if (!l) return false;
        const t = String(l.textContent || '');
        return l.querySelectorAll('.zf-b76-lg-row').length >= 6 && t.indexOf('超时') < 0 && t.indexOf('失败') < 0;
      }, { timeout: 8000 });
      good = true;
    } catch (e) { }
    if (clicked && good) success++;
    t5detail.push((clicked ? 'Y' : 'N') + (good ? '+F' : '-f'));
  }
  ok('T5 refresh-10-success>=9', success >= 9, 'success=' + success + '/10 [' + t5detail.join(' ') + ']（旧版：命中挂起点击 18s 超时→失败）');
  await setFail(p, null);

  /* ---- 收尾 ---- */
  ok('T7 zero-js-errors', errs.length === 0, errs.join(';').slice(0, 240));
  await b.close(); srv.close();
  console.log('\n==== smoke_b413 ' + (fails ? fails + ' FAIL' : 'ALL PASS') + ' ====');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
