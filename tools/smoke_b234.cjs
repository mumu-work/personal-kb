/* 批次二三四 冒烟（任务 7718980051257036003）：BUG-061 搜索面试问答合并+跳转载体 / BUG-208 真实导航后动态抽屉残留 / BUG-194 同对象非相邻排序事件去重
   T0  【区分】源码断言：三处修复锚点齐备（app.js 面试合并分支 / mod-b112 真实导航侦测 / b75+b205+it18 按对象锚点去重）
   T0b 【两侧不变量】index.html 冻结基线未动（289,862 B + sha256 d61e0c21…）
   T1  【区分·BUG-061】搜索「面试」→ 面试问答桶 = 2（fn_search 的问答 1 条 + fn_interview_search 的面试问题 1 条）
   T2  【区分·BUG-061 跳转载体】点面试行 → 深链 #interviews/q/<id>（旧版合并分支不进 → 该行不存在 → 跳转载体不成立）
   T3  【区分·BUG-208】标签库抽屉打开 → 真实导航（键盘 Enter 激活侧边栏 data-route，绕过遮罩命中测试、命中冻结页裸 navigate）→ 抽屉零残留
   T3b 【区分·BUG-208 popstate】标签库抽屉打开 → 浏览器后退（真实 popstate）→ 抽屉零残留
   T4  【区分·BUG-194】5 条同批事件（3 个对象·同一时间戳·同对象的重复被别的对象隔开）→ 全部事件视图显示 3 行
   T5  【区分·BUG-194 计数同源】ZF_B205.probe() → fullCount=5 / uniCount=3
   T6  【两侧不变量】全程零 JS 异常
   跑法：node tools/smoke_b234.cjs（SMOKE_DIST 默认 .. 即仓库根；
       红控 SMOKE_DIST=/tmp/dist_b234_pre（路径错会静默 404 全站假红，批127 教训）→ T0/T1/T2/T3/T3b/T4/T5 预期红（7 红），T0b/T6 两侧皆绿） */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let SRC_APP = '', SRC_B112 = '', SRC_B75 = '', SRC_B205 = '', SRC_IT18 = '', INDEX = '';
try { SRC_APP = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { SRC_B112 = fs.readFileSync(path.join(DIST, 'app', 'mod-b112.js'), 'utf8'); } catch (e) { }
try { SRC_B75 = fs.readFileSync(path.join(DIST, 'app', 'mod-b75.js'), 'utf8'); } catch (e) { }
try { SRC_B205 = fs.readFileSync(path.join(DIST, 'app', 'mod-b205.js'), 'utf8'); } catch (e) { }
try { SRC_IT18 = fs.readFileSync(path.join(DIST, 'app', 'mod-it18.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9800 + Math.floor(Math.random() * 150)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();

const M1 = 'm2340000-0000-4000-8000-000000000001';
const N1 = 'n2340000-0000-4000-8000-0000000000a1';
const N2 = 'n2340000-0000-4000-8000-0000000000a2';
const N3 = 'n2340000-0000-4000-8000-0000000000a3';
const IV_Q = 'ivq23400-0000-4000-8000-000000000001';
const IV_S = 'ivs23400-0000-4000-8000-000000000001';

/* BUG-194 复刻夹具：同一时间戳 5 条 update，原大纲×2 / 我的理解×2 / 自定义×1，
   同对象的两次写入被别的对象的行隔开（秒差 0 < 10s）→ 旧版相邻去重漏判，正确口径应显 3 条 */
const EV_TS = '2026-12-14T01:43:30.650304Z';
const EVENTS = [
  { id: 'ev23401', object_type: 'node', object_id: N1, action: 'update', created_at: EV_TS, detail: { changed: ['sortIndex'], nodeId: N1 } },
  { id: 'ev23402', object_type: 'node', object_id: N2, action: 'update', created_at: EV_TS, detail: { changed: ['sortIndex'], nodeId: N2 } },
  { id: 'ev23403', object_type: 'node', object_id: N1, action: 'update', created_at: EV_TS, detail: { changed: ['sortIndex'], nodeId: N1 } },
  { id: 'ev23404', object_type: 'node', object_id: N3, action: 'update', created_at: EV_TS, detail: { changed: ['sortIndex'], nodeId: N3 } },
  { id: 'ev23405', object_type: 'node', object_id: N2, action: 'update', created_at: EV_TS, detail: { changed: ['sortIndex'], nodeId: N2 } }
];
const NODES = [
  { id: N1, module_id: M1, parent_id: null, number: '1', title: '原大纲', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
  { id: N2, module_id: M1, parent_id: null, number: '2', title: '我的理解', sort_index: 2, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
  { id: N3, module_id: M1, parent_id: null, number: '3', title: '自定义', sort_index: 3, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }
];
const QUESTION = {
  id: IV_Q, session_id: IV_S, seq: 1, question: '面试问题命中', standard_answer: '标准答案正文',
  company: '某公司', position: '后端', round: '一面', created_at: iso(3600e3),
  standard_answer_id: null, standard_answer_version: null
};

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 3, blocks: 0, relations: 0, pendingItems: 0, versions: 0, statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 }, fn_version_list: [],
  fn_node_open: { ok: true },
  /* BUG-061：fn_search 的 others 组里 1 条「问答」命中（服务端口径） */
  fn_search: () => ({
    items: [], query: '面试', counts: {},
    groups: {
      modules: [], nodes: [], blocks: [],
      others: [{ id: 'qa23401', type: '问答', field: '面试问答', route: 'interviews', title: '问答命中（fn_search）', snippet: '问答摘要' }]
    }
  }),
  /* BUG-061：fn_interview_search 返回 jsonb 对象 {items:[…]}（不是数组）——旧版按 iv.length 判断，合并分支永不进入 */
  fn_interview_search: () => ({
    items: [{
      id: IV_Q, seq: 1, type: '面试问题', field: '问题正文', round: '一面', route: 'interview-question',
      company: '某公司', snippet: '答案摘要（fn_interview_search）', position: '后端',
      question: '面试问题命中', sessionId: IV_S, happenedAt: iso(3600e3)
    }],
    limit: 30, query: '面试', route: '/interviews/q/{id}', total: 1, offset: 0
  }),
  fn_tag_list: { items: [], total: 0, zeroUse: 0 },
  fn_module_impact: { nodes: 3, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_relation_extra_keys: () => ({ keys: ['conflict', 'a_value', 'b_value', 'deadline', 'confidence', 'meta', 'verdict', 'verdict_at'] }),
  fn_relation_repairs: { items: [] }, fn_attachment_list: { total: 0, items: [] }
};
function pick(view, query) {
  const qy = query || '';
  if (view === 'v_nodes') { if (/deleted_at=not\.is\.null/.test(qy)) return []; return NODES; }
  if (view === 'v_module_stats') return [{ module_id: M1, name: '模块一', intro: 'x', node_count: 3, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return NODES.map(n => ({ id: n.id, node_role: '普通', rev: n.rev }));
  if (view === 'v_events') return EVENTS;
  if (view === 'v_interview_questions') return [QUESTION];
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
    return readBody(b => { const r = RPCS[fn]; let body = null; try { body = b ? JSON.parse(b) : null; } catch (e) { }
      return J(typeof r === 'function' ? r(body) : (r || { ok: true })); });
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
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };
let fails = 0;

/* 量计算样式 + 视口盒，再按坐标真点（不用 evaluate 直调） */
async function measure(page, sel) {
  return await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const st = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height,
      vis: st.visibility, disp: st.display, op: st.opacity
    };
  }, sel).catch(() => null);
}
async function realClick(page, sel) {
  await page.evaluate((s) => { const el = document.querySelector(s); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' }); }, sel).catch(() => { });
  await new Promise(r => setTimeout(r, 200));
  const m = await measure(page, sel);
  if (!m) return false;
  if (m.vis === 'hidden' || m.disp === 'none' || String(m.op) === '0' || m.w < 2 || m.h < 2) return false;
  await page.mouse.click(m.x, m.y);
  return true;
}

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

  /* ---- T0 源码断言 ---- */
  const has61 = SRC_APP.indexOf('Array.isArray(iv.items)') >= 0 && SRC_APP.indexOf('qitem.snippet') >= 0;
  const has208 = SRC_B112.indexOf('bindRealNavDetector') >= 0 && SRC_B112.indexOf('__zfB112NavDetect') >= 0 && SRC_B112.indexOf('zfmod-backdrop') >= 0;
  const has194 = ['SRC_B75', 'SRC_B205', 'SRC_IT18'].every(k => { const s = eval(k); return s.indexOf('lastKept[oid]') >= 0; });
  ok('T0 src-3fixes', has61 && has208 && has194, '61=' + has61 + ' 208=' + has208 + ' 194=' + has194);
  ok('T0b index-frozen', INDEX && INDEX.length === 289862 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('d61e0c21') === 0, INDEX ? 'len=' + INDEX.length : 'no index');

  async function gotoPage(hash) {
    await p.goto(`http://localhost:${PORT}/${hash}`, { waitUntil: 'networkidle2', timeout: 30000 });
    try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 25000 }); } catch (e) { }
    await wait(1200);
  }
  const pageId = () => p.evaluate(() => { const el = document.querySelector('.page.active'); return el ? el.id : ''; });
  const hash = () => p.evaluate(() => location.hash);

  /* ================= T1 / T2：BUG-061 ================= */
  await gotoPage('#search');
  await p.click('#mainSearchInput').catch(() => { });
  await p.type('#mainSearchInput', '面试', { delay: 40 });
  await wait(2200);
  const bucket = await p.evaluate(() => {
    const gs = Array.from(document.querySelectorAll('#searchResults .zf-search-group'));
    for (const g of gs) {
      const nm = g.querySelector('.zf-sg-name');
      if (nm && nm.textContent.trim() === '面试问答') {
        const c = g.querySelector('.zf-sg-count');
        return c ? c.textContent.trim() : null;
      }
    }
    return null;
  });
  ok('T1 bucket-count-2', bucket === '2', '面试问答桶计数=' + bucket);
  const hasIvRow = await p.evaluate(() => Array.from(document.querySelectorAll('#searchResults .result-title strong')).some(e => e.textContent.trim() === '面试问题命中'));
  ok('T1 iv-row-rendered', hasIvRow, '未渲染面试问题行');

  /* T2 点面试行 → 深链 */
  const clickedIv = await p.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('#searchResults .search-result'));
    const hit = rows.find(r => { const s = r.querySelector('.result-title strong'); return s && s.textContent.trim() === '面试问题命中'; });
    if (!hit) return false;
    hit.setAttribute('data-b234-ivrow', '1');
    return true;
  });
  let jumped = false;
  if (clickedIv) { jumped = await realClick(p, '#searchResults .search-result[data-b234-ivrow="1"]'); }
  await wait(1800);
  const h2 = await hash();
  ok('T2 jump-deeplink', jumped && h2.indexOf('#interviews/q/' + IV_Q) === 0, 'hash=' + h2 + ' clicked=' + jumped);

  /* ================= T3 / T3b：BUG-208 ================= */
  await gotoPage('#snapshots');
  const drawerSel = '#zf80Drawer';
  /* 打开标签库抽屉（优先真实点击侧边栏「标签库」入口） */
  let opened = await realClick(p, '#zf80NavItem');
  if (!opened) { await p.evaluate(() => { try { window.ZF_LK80 && window.ZF_LK80.openLib(); } catch (e) { } }); await wait(600); }
  const drawerOpen1 = await p.evaluate(() => !!document.getElementById('zf80Drawer'));
  ok('T3 drawer-opened', drawerOpen1, '抽屉未打开');

  /* 真实导航：键盘 Enter 激活侧边栏 data-route（真实键盘输入 → 命中冻结页裸 navigate 委托） */
  const navSel = await p.evaluate(() => {
    const cur = document.querySelector('.page.active');
    const curId = cur ? cur.id : '';
    const items = Array.from(document.querySelectorAll('.sidebar .nav-item[data-route]'));
    const it = items.find(x => x.closest('.nav-item') && !x.classList.contains('active') && x.getBoundingClientRect().width > 0);
    return it ? (it.getAttribute('data-route') ? ('.sidebar .nav-item[data-route="' + it.getAttribute('data-route') + '"]') : '') : '';
  });
  const beforeRoute = await pageId();
  if (navSel) {
    await p.focus(navSel).catch(() => { });
    await p.keyboard.press('Enter');
    await wait(1500);
  }
  const afterRoute = await pageId();
  const residue1 = await p.evaluate(() => {
    const el = document.getElementById('zf80Drawer');
    if (!el) return 0;
    const st = getComputedStyle(el);
    return (st.display === 'none' || st.visibility === 'hidden') ? 0 : 1;
  });
  ok('T3 nav-then-no-residue', afterRoute !== beforeRoute && residue1 === 0, 'before=' + beforeRoute + ' after=' + afterRoute + ' residue=' + residue1);

  /* T3b 抽屉再开 → 浏览器后退（真实 popstate）→ 零残留 */
  opened = await realClick(p, '#zf80NavItem');
  if (!opened) { await p.evaluate(() => { try { window.ZF_LK80 && window.ZF_LK80.openLib(); } catch (e) { } }); await wait(600); }
  const drawerOpen2 = await p.evaluate(() => !!document.getElementById('zf80Drawer'));
  const before2 = await pageId();
  await p.goBack({ waitUntil: 'load', timeout: 15000 }).catch(() => { });
  await wait(1500);
  const after2 = await pageId();
  const residue2 = await p.evaluate(() => {
    const el = document.getElementById('zf80Drawer');
    if (!el) return 0;
    const st = getComputedStyle(el);
    return (st.display === 'none' || st.visibility === 'hidden') ? 0 : 1;
  });
  ok('T3b popstate-no-residue', drawerOpen2 && after2 !== before2 && residue2 === 0, 'opened=' + drawerOpen2 + ' before=' + before2 + ' after=' + after2 + ' residue=' + residue2);

  /* ================= T4 / T5：BUG-194 ================= */
  await gotoPage('#snapshots');
  /* 事件面板在 index.html 里带 hidden（状态与快照页 → 「状态变更流水」子页签才展开），
     隐藏祖先下按钮 getBoundingClientRect 宽高为 0 → 坐标点击无法命中 → 必须先真实点子页签 */
  try { await p.waitForFunction(() => !!document.getElementById('zfb75Sw'), { timeout: 8000 }); } catch (e) { }
  const tabClicked = await realClick(p, '.subnav-btn[data-tab-target="events"]');
  await wait(800);
  const switched = await realClick(p, '#zfb75Sw button[data-v="all"]');
  await wait(2500);
  const rowCount = await p.evaluate(() => document.querySelectorAll('#zfb75Rows .zfb75-row').length);
  const cntTxt = await p.evaluate(() => { const c = document.getElementById('zfb75Count'); return c ? c.textContent.trim() : null; });
  const panelShown = await p.evaluate(() => { const el = document.querySelector('#page-snapshots [data-tab-panel-id="events"]'); return el ? !el.hidden : null; });
  ok('T4 rows-5to3', switched && rowCount === 3, '行数=' + rowCount + ' 计数=' + cntTxt + ' 页签=' + tabClicked + ' 面板展开=' + panelShown);

  const probe = await p.evaluate(() => { try { return window.ZF_B205 ? window.ZF_B205.probe() : null; } catch (e) { return { err: String(e) }; } });
  ok('T5 probe-5-3', !!probe && probe.fullCount === 5 && probe.uniCount === 3, JSON.stringify(probe && { fullCount: probe.fullCount, uniCount: probe.uniCount, err: probe.err }));

  ok('T6 zero-js-errors', errs.length === 0, errs.join(' || ').slice(0, 300));

  await b.close(); srv.close();
  console.log(out.join('\n'));
  console.log((fails ? 'SMOKE_B234_FAIL ' + fails : 'SMOKE_B234_PASS') + ' (' + (out.length) + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
