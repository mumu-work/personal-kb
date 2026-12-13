/* 批次一四四 冒烟（任务 7718830808655482131）：BUG-237 登录后自动跳转 + 非受信点击污染 userActed（app.js boot 深链来源 + mod-b139 手势口径，零 SQL，index.html 冻结未动）
   T0 【区分】源码断言：mod-b139.js 含 isTrusted===false 闸 + TK.untrusted 计数 + probe takeover.untrusted；
       app.js boot 深链改取 performance navigation entry（文档初始 URL）+ '#lock' 排除
   T0b【两侧不变量】index.html 冻结基线未动（289,862 B + sha256 d61e0c21…5724f）
   T1 【区分·BUG-237②】全新会话无深链：mock 对 mod-*.js 加 400ms/个 延迟（链 ~18s 就位）→ 锁屏登录（解锁时 b112 未就位，
       其 lock→dashboard 改写掩盖不了）→ 解锁后 3s 观察窗：page-lock 不 active + hash 非 #lock + dashboard active + histLen 增量 ≤1
       （dist_before：boot 把 showLock 推入的 #lock 当深链回放 nav('dashboard')→nav('lock')，卡锁页、histLen +2——QA 现场同态）
   T2 【区分·BUG-237②·深链】全新会话带 #project-detail/<id> 打开 → 登录（链未就位）→ 3s 观察窗：不卡锁页
       （dist_before：bootDeep='#lock' 抢占深链终态，卡锁页；修复侧 boot 直取初始 URL 深链，被壳白名单兜回 dashboard）
   T3 【区分·BUG-237①】T1 页面链就位后：evaluate 派发合成事件（isTrusted=false 的 pointerdown/keydown + el.click()）
       → probe.takeover.userActed 保持 false 且 untrusted≥3（dist_before：userActed 被置真，无 untrusted 字段——BUG-237① 字面复现）
   T4 【两侧不变量】T2 页面链就位后 CDP 真实点击侧栏（isTrusted=true）→ userActed=true（修复①不误伤真实手势，BUG-226 语义保持）
   T5 【两侧不变量】全程零 JS 异常
   T6 【两侧不变量·BUG-226 防回归】T2 深链登录页链就位后：b139 takeover 凭 initId（navigation entry）救回详情页
       （详情 active + hash 恢复 #project-detail/<id> + takeover.fired≥1，两侧皆绿——深链终态不被抢占后的既有救援路径不回退）
   跑法：node tools/smoke_b144.cjs（SMOKE_DIST 默认 .. 即仓库根；红控 SMOKE_DIST=../../dist_before，
       T0/T1/T1b/T2/T3 预期红且全程不中断（实测 5 红：T1b 依赖 T1 终态随红），T0b/T4/T5/T6 两侧皆绿） */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
const MOD_DELAY = Number(process.env.SMOKE_MOD_DELAY || 400);
let SRC = '', APPJS = '', INDEX = '';
try { SRC = fs.readFileSync(path.join(DIST, 'app', 'mod-b139.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9700 + Math.floor(Math.random() * 200)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const MID = 'm1440000-0000-4000-8000-0000000000a1';
const P_ACT = 'p1440000-0000-4000-8000-0000000000a1';
const N_A = 'n1440000-0000-4000-8000-0000000000a1';
const PROJECTS = [
  { id: P_ACT, name: '活跃项目甲', company: '公司甲', role_label: '主导', landing_label: '已上线',
    start_date: '2026-01-01', end_date: '2026-06-30', progress: '推进中',
    background: '背景', responsibility: '职责', solution: '方案', deliverables: '产出',
    progress_note: '进展', retrospect: '复盘', result_count: 0, result_natures: [], landing_changed_at: null,
    archived_at: null, deleted_at: null, created_at: iso(8000e3), updated_at: iso(1000e3) }
];
const NODES = [
  { id: N_A, module_id: MID, parent_id: null, number: '1', title: '存活节点甲', sort_index: 1, rev: 1,
    status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }
];
const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 1, blocks: 0, relations: 0, pendingItems: 0, versions: 0, statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 }, fn_version_list: { items: [] },
  fn_search: { groups: {}, items: [], total: 0 }, fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_module_impact: { nodes: 1, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 1, active: 1, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 }
};
function pick(view, query) {
  const qy = query || '';
  if (view === 'v_projects') {
    const m = qy.match(/id=eq\.([0-9a-zA-Z-]+)/);
    if (m) return PROJECTS.filter(p => p.id === m[1]);
    return PROJECTS;
  }
  if (view === 'v_nodes') {
    if (/deleted_at=not\.is\.null/.test(qy)) return [];
    return NODES;
  }
  if (view === 'v_module_stats') return [
    { module_id: MID, name: '模块甲', intro: 'x', node_count: 1, block_count: 0, done_count: 0, progress: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return NODES.map(n => ({ id: n.id, node_role: '普通', rev: n.rev }));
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
    return readBody(() => { const r = RPCS[fn]; return J(typeof r === 'function' ? r() : (r || { ok: true })); });
  }
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') return J({});
    return J(pick(u.split('/rest/v1/')[1], req.url) || []);
  }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return readBody(() => J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } }));
  const serve = () => {
    const f = path.join(DIST, u === '/' ? 'index.html' : u);
    fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
  };
  /* 模块链延迟：制造「登录时 b112/b139 未就位」的红控窗口（线上慢链路的本地复现） */
  if (/^\/app\/mod-[^/]*\.js$/.test(u)) return setTimeout(serve, MOD_DELAY);
  serve();
});

const out = [];
const ok = (n, c, d) => { out.push((c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 400) : '')); };

(async () => {
  await new Promise(r => srv.listen(PORT, r));
  const b = await puppeteer.launch({ executablePath: process.env.SMOKE_CHROME || '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'] });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const errs = [];
  function hookPage(p) {
    p.on('pageerror', e => errs.push('pageerror:' + e.message));
    p.on('console', m2 => { if (m2.type() === 'error' && m2.text().indexOf('Failed to load resource') < 0) errs.push('console:' + m2.text()); });
  }
  async function waitFn(p, fn, ms) { try { await p.waitForFunction(fn, { timeout: ms || 6000 }); return true; } catch (e) { return false; } }

  /* 全新会话登录（无 localStorage 会话注入）：锁屏 → 填凭据 → CDP 真实点击解锁；
     返回解锁瞬间的 histLen 基线与解锁后 3s 观察窗状态 */
  async function freshLogin(p, hash) {
    await p.goto('http://localhost:' + PORT + '/' + (hash || ''), { waitUntil: 'domcontentloaded', timeout: 30000 });
    const lockReady = await waitFn(p, () => {
      const pg = document.querySelector('#page-lock');
      const em = document.querySelector('#lockEmailInput');
      const bt = document.querySelector('#unlockBtn');
      return !!(pg && pg.classList.contains('active') && em && em.offsetParent && bt && bt.offsetParent);
    }, 15000);
    if (!lockReady) {
      const diag = await p.evaluate(() => ({
        hash: location.hash, bodyCls: document.body.className,
        active: (document.querySelector('.page.active') || {}).id || null,
        em: !!(document.querySelector('#lockEmailInput') || {}).offsetParent,
        bt: !!(document.querySelector('#unlockBtn') || {}).offsetParent,
        api: typeof window.ZF_API
      }));
      throw new Error('锁屏未就绪: ' + JSON.stringify(diag));
    }
    await wait(800);
    const hist0 = await p.evaluate(() => history.length);
    await p.type('#lockEmailInput', 'a@b.c');
    await p.type('#lockPasswordInput', 'x');
    await wait(200);
    try {
      await p.click('#unlockBtn');
    } catch (eClick) {
      const diag2 = await p.evaluate(() => ({
        hash: location.hash, bodyCls: document.body.className,
        active: (document.querySelector('.page.active') || {}).id || null,
        btBox: (function () { const b = document.querySelector('#unlockBtn'); if (!b) return 'gone'; const r = b.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].join(','); })(),
        btDisabled: (document.querySelector('#unlockBtn') || {}).disabled,
        cover: (function () { const b = document.querySelector('#unlockBtn'); if (!b) return null; const r = b.getBoundingClientRect(); const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return el ? (el.tagName + '.' + el.className + '#' + el.id) : 'null'; })()
      }));
      console.log('CLICK_FAIL_DIAG', JSON.stringify(diag2), 'ERRS:', JSON.stringify(errs));
      throw eClick;
    }
    await waitFn(p, () => !document.body.classList.contains('zf-locked'), 15000);
    /* 解锁后 3s 观察窗（模块链延迟 400ms×N，此窗内 b112/b139 未就位） */
    await wait(3000);
    const s = await p.evaluate(() => ({
      hash: location.hash, histLen: history.length,
      lockActive: !!(document.querySelector('#page-lock') || {}).classList && document.querySelector('#page-lock').classList.contains('active'),
      dashActive: !!(document.querySelector('#page-dashboard') || {}).classList && document.querySelector('#page-dashboard').classList.contains('active'),
      bodyLocked: document.body.classList.contains('zf-locked')
    }));
    s.histDelta = s.histLen - hist0;
    return s;
  }
  const waitChain = (p) => waitFn(p, () => window.ZF_MOD && window.ZF_MOD.ready === true && typeof window.ZF_B139 === 'object', 60000);

  let b2 = null;
  try {
    /* ========== T0 源码静态断言（区分性） ========== */
    const t0 = {
      modExists: SRC.length > 0,
      isTrustedGate: (SRC.match(/isTrusted === false/g) || []).length >= 2,
      untrusted: SRC.indexOf('TK.untrusted') >= 0,
      probeUntrusted: SRC.indexOf('untrusted: TK.untrusted') >= 0,
      bootNavEntry: APPJS.indexOf("performance.getEntriesByType('navigation')") >= 0,
      bootLockExcl: /h === '#lock'\) h = '';/.test(APPJS)
    };
    ok('T0 源码：b139 含 isTrusted 闸×2（手势采集 + click 计数） + untrusted 计数/探针字段；app.js boot 深链取 navigation entry + 排除 #lock',
      t0.modExists && t0.isTrustedGate && t0.untrusted && t0.probeUntrusted && t0.bootNavEntry && t0.bootLockExcl, JSON.stringify(t0));

    /* ========== T0b index.html 冻结基线未动（两侧不变量） ========== */
    const ihash = INDEX.length ? crypto.createHash('sha256').update(INDEX).digest('hex') : null;
    ok('T0b index.html 冻结基线未动（289,862 B + sha256 d61e0c21…5724f）',
      INDEX.length === 289862 && ihash === 'd61e0c218591a944f0c37882ae17e48f196366fbee140d579560f9b3f655724f',
      'bytes=' + INDEX.length + ' sha256=' + ihash);

    /* ========== T1 全新会话无深链登录 → 无操作不自动跳转（区分·BUG-237②） ========== */
    const p1 = await b.newPage(); await p1.setViewport({ width: 1440, height: 900 }); hookPage(p1);
    const s1 = await freshLogin(p1, '');
    ok('T1 登录后 3s 观察窗：不卡锁页（page-lock 不 active + hash 非 #lock）+ dashboard active + histLen 增量 ≤1',
      !s1.lockActive && s1.hash !== '#lock' && s1.dashActive && !s1.bodyLocked && s1.histDelta <= 1,
      JSON.stringify(s1));

    /* ---- T1 页面：等链就位后再观察 2s，确认无延迟触发的二次跳转（BUG-237 概率性来源观察） ---- */
    const chainOk1 = await waitChain(p1);
    await wait(2000);
    const s1b = await p1.evaluate(() => ({
      hash: location.hash,
      lockActive: document.querySelector('#page-lock').classList.contains('active'),
      dashActive: document.querySelector('#page-dashboard').classList.contains('active')
    }));
    ok('T1b 链就位后再观察 2s：仍稳定 dashboard、无二次自动跳转',
      chainOk1 && s1b.dashActive && !s1b.lockActive && s1b.hash === '#dashboard', JSON.stringify({ chainOk1, s1b }));

    /* ========== T3 合成事件不污染 userActed（区分·BUG-237①，复用 T1 页面） ========== */
    const syn = await p1.evaluate(() => {
      const r = { dispatched: 0, clickTrusted: null };
      try {
        document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); r.dispatched++;
        document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'a' })); r.dispatched++;
        const btn = document.querySelector('#parseImportBtn');
        if (btn) { btn.click(); r.dispatched++; r.clickTrusted = null; }
      } catch (e) { r.err = String(e); }
      return r;
    });
    await wait(400);
    const pr3 = await p1.evaluate(() => window.ZF_B139 ? window.ZF_B139.probe().takeover : null);
    ok('T3 合成 pointerdown/keydown/el.click()（isTrusted=false）→ userActed 保持 false 且 untrusted≥3',
      syn.dispatched >= 3 && !!pr3 && pr3.userActed === false && typeof pr3.untrusted === 'number' && pr3.untrusted >= 3,
      JSON.stringify({ syn, pr3 }));

    /* ========== T2 全新会话深链登录 → 深链终态不被 #lock 抢占（区分·BUG-237②） ========== */
    /* --single-process 下同浏览器第二个标签页渲染异常（实测），深链场景独立 browser 实例 */
    b2 = await puppeteer.launch({ executablePath: process.env.SMOKE_CHROME || '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'] });
    const p2 = await b2.newPage(); await p2.setViewport({ width: 1440, height: 900 }); hookPage(p2);
    const s2 = await freshLogin(p2, '#project-detail/' + P_ACT);
    ok('T2 深链登录后 3s 观察窗：不卡锁页（hash 非 #lock、page-lock 不 active）',
      !s2.lockActive && s2.hash !== '#lock' && !s2.bodyLocked, JSON.stringify(s2));

    /* ========== T6 BUG-226 防回归：链就位后 takeover 凭 initId 救回详情（两侧不变量） ========== */
    const chainOk2 = await waitChain(p2);
    const t6ok = await waitFn(p2, () => {
      const pg = document.querySelector('#page-project-detail');
      return pg && pg.classList.contains('active') && location.hash.indexOf('#project-detail/') === 0;
    }, 25000);
    await wait(600);
    const s6 = await p2.evaluate(() => ({
      hash: location.hash,
      detailActive: document.querySelector('#page-project-detail').classList.contains('active'),
      title: (document.querySelector('#projectPageTitle') || {}).textContent || null,
      tk: window.ZF_B139 ? window.ZF_B139.probe().takeover : null
    }));
    ok('T6 深链登录页链就位后 takeover 救回详情（active + hash 恢复 + fired≥1）——BUG-226 防回归',
      chainOk2 && t6ok && s6.detailActive && s6.hash === '#project-detail/' + P_ACT &&
      s6.title === '活跃项目甲' && !!(s6.tk && s6.tk.fired >= 1),
      JSON.stringify({ chainOk2, t6ok, s6 }));

    /* ========== T4 真实手势仍置 userActed（两侧不变量，复用 T2 页面） ========== */
    await p2.click('.nav-item[data-route="dashboard"]');
    await wait(500);
    const pr4 = await p2.evaluate(() => window.ZF_B139 ? window.ZF_B139.probe().takeover : null);
    ok('T4 CDP 真实点击侧栏（isTrusted=true）→ userActed=true（修复①不误伤真实手势）',
      !!(pr4 && pr4.userActed === true), JSON.stringify(pr4));

    /* ========== T5 全程零 JS 异常（两侧不变量） ========== */
    ok('T5 全程零 JS 异常', errs.length === 0, errs.join(' | '));
  } catch (e) {
    ok('RUN 异常中断', false, String(e && e.stack || e));
  }
  await b.close(); if (b2) await b2.close(); srv.close();
  console.log(out.join('\n'));
  const fails = out.filter(x => x.indexOf('FAIL') === 0).length;
  console.log(fails ? ('SMOKE_FAIL ' + fails) : 'SMOKE_PASS ' + out.length);
  process.exit(fails ? 1 : 0);
})();
