/* 批次一四二 冒烟（任务 7718792744239369159）：BUG-226 路径C 历史回退深链 + BUG-236 双态横幅重复（mod-b139 原地修，零 SQL，index.html 冻结未动）
   T0 【区分】源码断言：mod-b139.js 含 replayPopDeep / B228.deduped / staleB（clearResidue 双摘）；app.js 注册 'b139'
   T0b【两侧不变量】index.html 冻结基线未动（289,862 B + sha256 d61e0c21…5724f）
   T1 【区分·BUG-226 路径C】深链进详情 → 点侧栏切 dashboard（pointerdown 使 userActed=true，boot 接管按设计停手——QA 现场同态）
       → history.back() → 详情页重新 active + hash 恢复 #project-detail/<id> + 标题复位 + probe.replay.fired≥1
       （dist_before：popstate 被冻结外壳兜回 dashboard 且 pushState 改写 hash，停留仪表盘——BUG-226 路径C 字面复现）
   T2 【两侧不变量·BUG-226 路径A】整页深链 #project-detail/<id> 冷载入 → 详情 active + hash 保持（boot 窗口接管，两侧皆绿）
   T3 【两侧不变量·BUG-228 回归】归档+已删除双态项目 → 横幅删除态口径（含 已删除/失效，不含 归档不失效）
   T4 【区分·BUG-236 去重】构造双横幅并存态（竞态产物）→ render 广播驱动 sweep → 只剩 1 条且为 #zfM6xArchiveBanner
       删除态 + probe.banner.deduped≥1（dist_before：data-b139-deleted 早退永不去重，2 条残留）
   T5 【两侧绿·BUG-227 回归 + BUG-236 伴生】双横幅并存态 → 打开不存在 id → 空态 + 标题复位 + 动作区清空 + 两条横幅全摘
       （dist_before 的 || 单摘靠渲染 sweep 反复触发逐轮各摘一条、终态同样收敛，故终态断言两侧皆绿；去重的区分性由 T4 承载）
       （dist_before：clearResidue 的 || 短路只摘 #zfM6xArchiveBanner，#zfB139DeletedBanner 残留）
   T6 【区分】ZF_B139 门面 probe 新增 replay 区 + banner.deduped 字段
   T7 【两侧不变量】全程零 JS 异常
   跑法：node tools/smoke_b142.cjs（SMOKE_DIST 默认 .. 即仓库根；
       红控 SMOKE_DIST=../../dist_before（dist_before 与 personal-kb 同级，相对 tools/ 须上两级；
       路径错了会静默 404 全站、红控假红——批127 教训），T0/T1/T4/T6 预期红且全程不中断，T0b/T2/T3/T5/T7 两侧皆绿） */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let SRC = '', APPJS = '', INDEX = '';
try { SRC = fs.readFileSync(path.join(DIST, 'app', 'mod-b139.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9700 + Math.floor(Math.random() * 200)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const MID = 'm1420000-0000-4000-8000-0000000000a1';
const P_ACT = 'p1420000-0000-4000-8000-0000000000a1';
const P_ARC = 'p1420000-0000-4000-8000-0000000000a2';
const P_DUAL = 'p1420000-0000-4000-8000-0000000000a3';
const P_NONE = 'p1420000-0000-4000-8000-0000000000ee';
const N_A = 'n1420000-0000-4000-8000-0000000000a1';

function proj(id, name, archivedAt, deletedAt) {
  return { id: id, name: name, company: '公司甲', role_label: '主导', landing_label: '已上线',
    start_date: '2026-01-01', end_date: '2026-06-30', progress: '推进中',
    background: '背景', responsibility: '职责', solution: '方案', deliverables: '产出',
    progress_note: '进展', retrospect: '复盘',
    result_count: 0, result_natures: [], landing_changed_at: null,
    archived_at: archivedAt, deleted_at: deletedAt, created_at: iso(8000e3), updated_at: iso(1000e3) };
}
const PROJECTS = [
  proj(P_ACT, '活跃项目甲', null, null),
  proj(P_ARC, '归档项目乙', iso(3 * 86400e3), null),
  proj(P_DUAL, '双态项目丁', iso(5 * 86400e3), iso(2 * 86400e3))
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
  fn_project_stats: { total: 3, active: 1, archived: 1, deleted: 1 },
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
  async function gotoPage(hash) {
    await p.goto(`http://localhost:${PORT}/${hash}`, { waitUntil: 'networkidle2', timeout: 30000 });
    try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
    await wait(800);
  }
  async function waitFn(fn, ms) { try { await p.waitForFunction(fn, { timeout: ms || 6000 }); return true; } catch (e) { return false; } }
  const detailState = () => p.evaluate(() => ({
    hash: location.hash,
    active: !!(document.querySelector('#page-project-detail') || {}).classList && document.querySelector('#page-project-detail').classList.contains('active'),
    dashActive: !!(document.querySelector('#page-dashboard') || {}).classList && document.querySelector('#page-dashboard').classList.contains('active'),
    title: (document.querySelector('#projectPageTitle') || {}).textContent || null,
    acts: ((document.querySelector('#page-project-detail .page-actions') || {}).innerHTML || ''),
    nArc: document.querySelectorAll('#zfM6Detail #zfM6xArchiveBanner').length,
    nOwn: document.querySelectorAll('#zfM6Detail #zfB139DeletedBanner').length,
    banner: (document.querySelector('#zfM6xArchiveBanner') || {}).textContent || null,
    bannerDel: (document.querySelector('#zfB139DeletedBanner') || {}).textContent || null,
    empty: (document.querySelector('#zfM6Detail .zf-m6-empty strong') || {}).textContent || null
  }));
  /* 构造双横幅并存态（= BUG-236 竞态产物）：缺哪条补哪条，逐字模拟两模块各自的注入结果 */
  const forceDoubleBanner = () => p.evaluate(() => {
    const host = document.querySelector('#zfM6Detail');
    if (!host || !host.firstChild) return 'no-host';
    if (!host.querySelector('#zfM6xArchiveBanner')) {
      const a = document.createElement('div');
      a.id = 'zfM6xArchiveBanner'; a.setAttribute('data-b139-deleted', '1');
      a.textContent = '🗑 项目已删除（构造双横幅态）';
      host.insertBefore(a, host.firstChild);
    }
    if (!host.querySelector('#zfB139DeletedBanner')) {
      const d = document.createElement('div');
      d.id = 'zfB139DeletedBanner'; d.setAttribute('data-b139-deleted', '1');
      d.textContent = '🗑 项目已删除（构造双横幅态）';
      host.insertBefore(d, host.firstChild);
    }
    return 'ok';
  });
  const emitRender = () => p.evaluate(() => {
    if (window.ZF_MOD && typeof window.ZF_MOD.emit === 'function') { window.ZF_MOD.emit('render'); return 'emit'; }
    const d = document.createElement('i'); document.body.appendChild(d); d.remove(); return 'mut';
  });

  try {
    /* ========== T0 源码静态断言（区分性） ========== */
    const t0 = {
      modExists: SRC.length > 0,
      replay: SRC.indexOf('function replayPopDeep(') >= 0,
      dedupe: SRC.indexOf('B228.deduped') >= 0,
      clearBoth: SRC.indexOf('staleB') >= 0,
      registered: /'b139'/.test(APPJS)
    };
    ok('T0 源码：mod-b139 含 replayPopDeep + deduped + clearResidue 双摘（staleB） + app.js 注册',
      t0.modExists && t0.replay && t0.dedupe && t0.clearBoth && t0.registered, JSON.stringify(t0));

    /* ========== T0b index.html 冻结基线未动（两侧不变量） ========== */
    const ihash = INDEX.length ? crypto.createHash('sha256').update(INDEX).digest('hex') : null;
    ok('T0b index.html 冻结基线未动（289,862 B + sha256 d61e0c21…5724f）',
      INDEX.length === 289862 && ihash === 'd61e0c218591a944f0c37882ae17e48f196366fbee140d579560f9b3f655724f',
      'bytes=' + INDEX.length + ' sha256=' + ihash);

    /* ========== T2 路径A：整页深链冷启动（两侧不变量） ========== */
    await gotoPage('#project-detail/' + P_ACT);
    const t2ok = await waitFn(() => {
      const pg = document.querySelector('#page-project-detail');
      return pg && pg.classList.contains('active') && location.hash.indexOf('#project-detail/') === 0;
    }, 25000);
    await waitFn(() => {
      const t = document.querySelector('#projectPageTitle');
      return t && t.textContent === '活跃项目甲';
    }, 10000);
    await wait(600);
    const s2 = await detailState();
    ok('T2 路径A 整页深链 → 详情页 active + hash 保持 + 标题=活跃项目甲',
      t2ok && s2.active && s2.hash === '#project-detail/' + P_ACT && s2.title === '活跃项目甲',
      JSON.stringify(s2));

    /* ========== T1 路径C：历史回退深链（区分性·BUG-226） ========== */
    /* 点侧栏切 dashboard：pointerdown 使 b139 boot 接管 userActed=true（QA 现场同态） */
    await p.click('.nav-item[data-route="dashboard"]');
    const t1dash = await waitFn(() => {
      const pg = document.querySelector('#page-dashboard');
      return pg && pg.classList.contains('active') && location.hash === '#dashboard';
    }, 8000);
    const t1pre = await p.evaluate(() => window.ZF_B139 ? window.ZF_B139.probe().takeover.userActed : null);
    await p.evaluate(() => history.back());
    const t1ok = await waitFn(() => {
      const pg = document.querySelector('#page-project-detail');
      return pg && pg.classList.contains('active') && location.hash.indexOf('#project-detail/') === 0;
    }, 10000);
    await waitFn(() => {
      const t = document.querySelector('#projectPageTitle');
      return t && t.textContent === '活跃项目甲';
    }, 8000);
    await wait(400);
    const s1 = await detailState();
    const pr1 = await p.evaluate(() => window.ZF_B139 ? window.ZF_B139.probe() : null);
    ok('T1 路径C 详情→dashboard→history.back() → 详情重放 active + hash 恢复 + replay.fired≥1',
      t1dash && t1pre === true && t1ok && s1.active && s1.hash === '#project-detail/' + P_ACT &&
      s1.title === '活跃项目甲' && !!(pr1 && pr1.replay && pr1.replay.fired >= 1),
      JSON.stringify({ t1dash, userActed: t1pre, t1ok, s1, replay: pr1 && pr1.replay }));

    /* ========== T3 双态横幅删除态口径（两侧不变量·BUG-228 回归） ========== */
    await p.evaluate((pid) => window.ZF_M6.openDetail(pid), P_DUAL);
    await waitFn(() => {
      const bn = document.querySelector('#zfM6Detail #zfM6xArchiveBanner, #zfM6Detail #zfB139DeletedBanner');
      return bn && (bn.textContent || '').indexOf('已删除') >= 0;
    }, 10000);
    await wait(600);
    const s3 = await detailState();
    const t3txt = (s3.banner || '') + '|' + (s3.bannerDel || '');
    ok('T3 双态项目横幅为删除态口径（含 已删除/失效，不含 归档不失效）',
      t3txt.indexOf('已删除') >= 0 && t3txt.indexOf('失效') >= 0 && t3txt.indexOf('归档不失效') < 0,
      JSON.stringify(s3));

    /* ========== T4 双横幅去重（区分性·BUG-236） ========== */
    const t4pre = await forceDoubleBanner();
    await emitRender();
    await wait(500);
    await emitRender();
    await wait(500);
    const s4 = await detailState();
    const pr4 = await p.evaluate(() => window.ZF_B139 ? window.ZF_B139.probe() : null);
    ok('T4 双横幅并存态经 sweep 去重 → 只剩 1 条（#zfM6xArchiveBanner 删除态）+ deduped≥1',
      t4pre === 'ok' && (s4.nArc + s4.nOwn) === 1 && s4.nArc === 1 &&
      (s4.banner || '').indexOf('已删除') >= 0 &&
      !!(pr4 && pr4.banner && pr4.banner.deduped >= 1),
      JSON.stringify({ t4pre, nArc: s4.nArc, nOwn: s4.nOwn, deduped: pr4 && pr4.banner && pr4.banner.deduped }));

    /* ========== T5 空态清残留两条都摘（两侧绿：BUG-227 回归网；BUG-236 去重区分性见 T4） ========== */
    await forceDoubleBanner(); /* 修复侧会先被去重成 1 条，不影响终态断言；红控侧保持 2 条进空态 */
    await p.evaluate((pid) => window.ZF_M6.openDetail(pid), P_NONE);
    await waitFn(() => {
      const st = document.querySelector('#zfM6Detail .zf-m6-empty strong');
      return st && (st.textContent || '').indexOf('项目不存在') >= 0;
    }, 10000);
    await wait(600);
    const s5 = await detailState();
    ok('T5 打开不存在项目 → 空态 + 标题复位「项目档案」+ 动作区清空 + 两条横幅全摘',
      !!s5.empty && s5.empty.indexOf('项目不存在') >= 0 &&
      s5.title === '项目档案' && s5.acts === '' && s5.nArc === 0 && s5.nOwn === 0,
      JSON.stringify(s5));

    /* ========== T6 门面探针新区（区分性） ========== */
    const pr6 = await p.evaluate(() => window.ZF_B139 ? window.ZF_B139.probe() : null);
    ok('T6 ZF_B139 probe 含 replay 区与 banner.deduped 字段',
      !!(pr6 && pr6.replay && typeof pr6.replay.fired === 'number' &&
        pr6.banner && typeof pr6.banner.deduped === 'number'),
      JSON.stringify(pr6));

    /* ========== T7 零 JS 异常（两侧不变量） ========== */
    ok('T7 零 JS 异常', errs.length === 0, errs.join(' | '));
  } catch (e) {
    ok('FATAL 异常中断', false, String(e && e.stack || e));
    try {
      const dbg = await p.evaluate(() => ({ m6: typeof window.ZF_M6, b139: typeof window.ZF_B139, hash: location.hash, locked: document.body.classList.contains('zf-locked'),
        ready: !!(window.ZF_MOD && window.ZF_MOD.ready) }));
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
