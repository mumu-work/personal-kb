/* 批次一三九 冒烟（任务 7718756338011999259）：M6 项目详情四缺陷（mod-b139）
   ① BUG-226 深链/刷新直达项目详情  ② BUG-227 失败空态清残留
   ③ BUG-228 删除态横幅           ④ BUG-229 关联弹窗下拉过滤已删除节点
   T0 【区分】源码断言：mod-b139.js 存在且含四处修复标记；app.js 注册 'b139'
   T1 【区分·BUG-226】整页深链 #project-detail/<P_ACT> 载入 → 详情页 active + hash 保持 + 标题=项目名
       （dist_before：boot 把 hash 改写成 #dashboard、详情容器 display:none——BUG-226 字面复现）
   T2 【区分·BUG-227】先看归档项目（横幅/标题/动作区就位）→ 打开不存在 id →
       空态出现 且 标题复位「项目档案」+ 动作区清空 + 无归档横幅残留
       （dist_before：m6x 读陈旧 M6.detail 把上一项目横幅重注入空态页 + 标题/动作区残留）
   T3 【区分·BUG-228】打开 已归档+已删除 项目 → 横幅为删除态口径（含「已删除」「失效」、不含「归档不失效」）
       （dist_before：横幅仍显示「关联保持有效…（归档不失效）」）
   T3b【两侧不变量】未删除的归档项目 → 横幅保留「归档不失效」原口径
   T4 【区分·BUG-229】+ 关联知识节点 → 下拉只剩 2 个存活节点（无 B82验证节点A，首项=存活节点甲）
       （dist_before：3 个选项含已删除节点）
   T5 【区分】ZF_B139 门面 version='b139' + probe 四区健全
   T6 【两侧不变量】全程零 JS 异常
   跑法：node tools/smoke_b139.cjs （SMOKE_DIST 默认 .. 即仓库根；
       红控 SMOKE_DIST=../../dist_before（dist_before 与 personal-kb 同级，相对 tools/ 须上两级；
       路径错了会静默 404 全站、红控假红——批127 教训），T0/T1/T2/T3/T4/T5 预期红且全程不中断，T3b/T6 两侧皆绿） */
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let SRC = '', APPJS = '';
try { SRC = fs.readFileSync(path.join(DIST, 'app', 'mod-b139.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9700 + Math.floor(Math.random() * 200)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const MID = 'm1390000-0000-4000-8000-0000000000a1';
const P_ACT = 'p1390000-0000-4000-8000-0000000000a1';
const P_ARC = 'p1390000-0000-4000-8000-0000000000a2';
const P_DEL = 'p1390000-0000-4000-8000-0000000000a3';
const P_NONE = 'p1390000-0000-4000-8000-0000000000ee';
const N_A = 'n1390000-0000-4000-8000-0000000000a1';
const N_B = 'n1390000-0000-4000-8000-0000000000a2';
const N_DEL = 'n1390000-0000-4000-8000-0000000000d1';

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
  proj(P_DEL, '删除项目丙', iso(5 * 86400e3), iso(2 * 86400e3))
];
const NODES = [
  { id: N_A, module_id: MID, parent_id: null, number: '1', title: '存活节点甲', sort_index: 1, rev: 1,
    status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
  { id: N_B, module_id: MID, parent_id: null, number: '2', title: '存活节点乙', sort_index: 2, rev: 1,
    status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
  { id: N_DEL, module_id: MID, parent_id: null, number: '3', title: 'B82验证节点A', sort_index: 3, rev: 1,
    status: '未整理', mastery: '未学', tags: [], deleted_at: iso(86400e3), updated_at: iso(3600e3), created_at: iso(7200e3) }
];

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 2, blocks: 0, relations: 0, pendingItems: 0, versions: 0, statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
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
    if (/deleted_at=not\.is\.null/.test(qy)) return NODES.filter(n => n.deleted_at);
    return NODES;
  }
  if (view === 'v_module_stats') return [
    { module_id: MID, name: '模块甲', intro: 'x', node_count: 2, block_count: 0, done_count: 0, progress: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return NODES.filter(n => !n.deleted_at).map(n => ({ id: n.id, node_role: '普通', rev: n.rev }));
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
    title: (document.querySelector('#projectPageTitle') || {}).textContent || null,
    acts: ((document.querySelector('#page-project-detail .page-actions') || {}).innerHTML || ''),
    banner: (document.querySelector('#zfM6xArchiveBanner') || {}).textContent || null,
    bannerDel: (document.querySelector('#zfB139DeletedBanner') || {}).textContent || null,
    empty: (document.querySelector('#zfM6Detail .zf-m6-empty strong') || {}).textContent || null
  }));

  try {
    /* ========== T0 源码静态断言（区分性） ========== */
    const t0 = {
      modExists: SRC.length > 0,
      k226: SRC.indexOf('深链接管') >= 0 && SRC.indexOf('openDetail') >= 0,
      k227: SRC.indexOf('clearResidue') >= 0,
      k228: SRC.indexOf('data-b139-deleted') >= 0,
      k229: SRC.indexOf('filterLinkDropdown') >= 0 && SRC.indexOf('deleted_at') >= 0,
      registered: /'b139'/.test(APPJS)
    };
    ok('T0 源码：mod-b139 存在 + 四修复标记 + app.js 注册',
      t0.modExists && t0.k226 && t0.k227 && t0.k228 && t0.k229 && t0.registered, JSON.stringify(t0));

    /* ========== T1 深链直达（区分性·BUG-226） ========== */
    await gotoPage('#project-detail/' + P_ACT);
    const t1ok = await waitFn(() => {
      const pg = document.querySelector('#page-project-detail');
      return pg && pg.classList.contains('active') && location.hash.indexOf('#project-detail/') === 0;
    }, 20000);
    await waitFn(() => {
      const t = document.querySelector('#projectPageTitle');
      return t && t.textContent === '活跃项目甲';
    }, 10000);
    await wait(600);
    const s1 = await detailState();
    const probe1 = await p.evaluate(() => window.ZF_B139 ? window.ZF_B139.probe() : null);
    ok('T1 深链 #project-detail/<id> 整页载入 → 详情页 active + hash 保持 + 标题=活跃项目甲',
      t1ok && s1.active && s1.hash === '#project-detail/' + P_ACT && s1.title === '活跃项目甲',
      JSON.stringify({ s1, probe: probe1 }));

    /* ========== T2 失败空态无残留（区分性·BUG-227） ========== */
    /* 先打开归档项目乙：横幅/标题/动作区就位 */
    await p.evaluate((pid) => window.ZF_M6.openDetail(pid), P_ARC);
    await waitFn(() => !!document.querySelector('#zfM6xArchiveBanner'), 8000);
    const s2a = await detailState();
    /* 再打开不存在的项目 id */
    await p.evaluate((pid) => window.ZF_M6.openDetail(pid), P_NONE);
    await waitFn(() => {
      const st = document.querySelector('#zfM6Detail .zf-m6-empty strong');
      return st && (st.textContent || '').indexOf('项目不存在') >= 0;
    }, 8000);
    await wait(500);
    const s2b = await detailState();
    ok('T2 打开不存在项目 → 空态 + 标题复位 + 动作区清空 + 无归档横幅残留',
      !!s2a.banner && s2a.banner.indexOf('归档不失效') >= 0 &&
      s2b.empty && s2b.empty.indexOf('项目不存在') >= 0 &&
      s2b.title === '项目档案' && s2b.acts === '' && !s2b.banner && !s2b.bannerDel,
      JSON.stringify({ before: { title: s2a.title, banner: s2a.banner }, after: s2b }));

    /* ========== T3 删除态横幅（区分性·BUG-228） ========== */
    await p.evaluate((pid) => window.ZF_M6.openDetail(pid), P_DEL);
    await waitFn(() => {
      const bn = document.querySelector('#zfM6xArchiveBanner');
      return bn && (bn.textContent || '').length > 0;
    }, 8000);
    await wait(400);
    const s3 = await detailState();
    const bannerTxt = s3.banner || '';
    ok('T3 已归档+已删除项目 → 横幅删除态口径（含 已删除/失效，不含 归档不失效）',
      bannerTxt.indexOf('已删除') >= 0 && bannerTxt.indexOf('失效') >= 0 && bannerTxt.indexOf('归档不失效') < 0,
      JSON.stringify(s3));

    /* ========== T3b 未删除归档项目保留原口径（两侧不变量） ========== */
    await p.evaluate((pid) => window.ZF_M6.openDetail(pid), P_ARC);
    await waitFn(() => !!document.querySelector('#zfM6xArchiveBanner'), 8000);
    await wait(400);
    const s3b = await detailState();
    ok('T3b 未删除归档项目 → 横幅保留「归档不失效」原口径',
      !!s3b.banner && s3b.banner.indexOf('归档不失效') >= 0 && s3b.banner.indexOf('已删除') < 0,
      JSON.stringify(s3b));

    /* ========== T4 关联弹窗下拉过滤（区分性·BUG-229） ========== */
    await p.evaluate((pid) => window.ZF_M6.openDetail(pid), P_ACT);
    await waitFn(() => {
      const t = document.querySelector('#projectPageTitle');
      return t && t.textContent === '活跃项目甲';
    }, 8000);
    await p.evaluate(() => {
      const btn = document.querySelector('[data-zf-m6-act="link-node-new"]');
      if (btn) btn.click();
    });
    const t4marked = await waitFn(() => {
      const sel = document.querySelector('#zfM6LNode');
      return sel && sel.getAttribute('data-b139-done') === '1' && !sel.disabled;
    }, 8000);
    const t4 = await p.evaluate(() => {
      const sel = document.querySelector('#zfM6LNode');
      if (!sel) return null;
      return {
        count: sel.options.length,
        texts: Array.from(sel.options).map(o => o.textContent),
        firstVal: sel.options.length ? sel.options[0].value : null,
        submitDisabled: (document.querySelector('#zfM6LinkSubmit') || {}).disabled
      };
    });
    ok('T4 + 关联知识节点 → 下拉只剩 2 个存活节点（无 B82验证节点A，首项=存活节点甲）',
      t4marked && !!t4 && t4.count === 2 && t4.firstVal === N_A &&
      t4.texts.join('|').indexOf('B82验证节点A') < 0 &&
      t4.texts.join('|').indexOf('存活节点甲') >= 0,
      JSON.stringify({ t4marked, t4, N_A }));

    /* ========== T5 门面探针（区分性） ========== */
    const t5 = await p.evaluate(() => window.ZF_B139 ? window.ZF_B139.probe() : null);
    ok('T5 ZF_B139 门面 version=b139 + probe 四区健全',
      !!t5 && !!t5.takeover && typeof t5.cleared === 'number' && !!t5.banner && !!t5.dropdown &&
      t5.dropdown.seen >= 1 && t5.dropdown.filtered >= 1,
      JSON.stringify(t5));

    /* ========== T6 零 JS 异常（两侧不变量） ========== */
    ok('T6 零 JS 异常', errs.length === 0, errs.join(' | '));
  } catch (e) {
    ok('FATAL 异常中断', false, String(e && e.stack || e));
    try {
      const dbg = await p.evaluate(() => ({ m6: typeof window.ZF_M6, b139: typeof window.ZF_B139, hash: location.hash, locked: document.body.classList.contains('zf-locked'),
        ready: !!(window.ZF_MOD && window.ZF_MOD.ready), mods: window.ZF_MOD ? Object.keys(window.ZF_MOD.modules || {}).length : -1 }));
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
