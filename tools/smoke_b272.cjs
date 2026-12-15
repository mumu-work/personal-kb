/* 批次二七二 冒烟（M8-F13 扩展：挂载条目自定义命名 + 大类归属 + 大类间移动 + 链接挂载）
   本地桩（与 tools/smoke_b262.cjs 同款：本地 HTTP 静态服 + RPC/会话桩，全部写操作只落浏览器 IndexedDB/localStorage）。

   T0【区分·源码锚】app.js ZF_MOD_FILES 含 'b272' 注册行；mod-b272.js 在位含核心锚
      （zf.mountcats.v1 / zfB272UrlWrap / zf-b272-group / data-b272-toggle）；index.html 冻结基线未动
   T1【区分】挂载面板出现「所属大类」下拉（未分类+预置三类+＋新建大类…共 5 项）、链接挂载区块、大类管理入口
   T2【区分·验收1】上传文件挂载选「学习文件」→ 行落入 学习文件 分组（标题行 名称+1 条），两行说明结构不破坏
   T3【区分·验收1】链接挂载（URL six-sigma-ch1.html + 名称 + 说明 + 面试文件）→ 行落入 面试文件 分组，
      small 显「链接挂载」，计数含「链接 1 个」
   T4【区分·验收1/2】链接条目开详情：编辑区可见（名称/大类预填）、b262 打开钮隐藏换 #zfB272Open、
      点开真开新标签页（URL 直达，非 blob）
   T5【区分·验收2】详情层改名+改大类（→项目文件）保存 → 面板立即移动到新分组、名称同步更新
   T6【区分·验收3】大类管理：重命名（学习文件→学习资料，条目归属跟随）；重名新建被拦截
   T7【区分·验收3】删除大类：删前提示 N 个条目去向；确认后条目移到「未分类」、条目本身保留
   T8【区分·验收4/5】折叠跨刷新记忆 + 存量无 cat 记录迁移归「未分类」（字段不丢、desc 显「—」）
   T8d【BUG-264 批276 回归】冷启动重载后首开（多行态）：分组容器在位、无游离平铺行
   T9【回归·验收6】内置条目详情同口径（编辑区隐藏、说明只读「—」）；文件挂载两行结构在分组内仍在
   T10【两侧不变量】全程零 JS 异常
   T1d/T1e【BUG-264 批276 回归】冷启动首开（1 内置行态）分组标题行在位 + 关闭再重开不丢失

   跑法：node tools/smoke_b272.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=<修复前基线目录>（git archive 构造），T1~T9 预期红且全程不中断，T0c/T10 绿。
       批276 BUG-264 红控基线 = 修复前 HEAD（9229dfb）：T1d/T1e/T8d 红（gheads=0、flat=1 字面复现），其余全绿。 */
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let APPJS = '', MB272 = '', INDEX = null;
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { MB272 = fs.readFileSync(path.join(DIST, 'app', 'mod-b272.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9750 + Math.floor(Math.random() * 100)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const wait = ms => new Promise(r => setTimeout(r, ms));

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 2, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 }, fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_module_impact: { nodes: 2, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 1, active: 1, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 }
};
function pick(view) {
  if (view === 'v_nodes') return [
    { id: 'n2720000-0000-4000-8000-0000000000n1', module_id: 'm2720000-0000-4000-8000-0000000000m1', parent_id: null, number: '1', title: '冒烟节点', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: 'm2720000-0000-4000-8000-0000000000m1', name: '冒烟模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: 'n2720000-0000-4000-8000-0000000000n1', node_role: '普通', rev: 1 }];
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

const out = [];
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };
let fails = 0;

async function openPanel(p) {
  await p.evaluate(() => { const b = document.querySelector('#zfExtOpenPanel'); if (b) b.click(); });
  await wait(700);
}
async function ready(p) {
  try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
  try { await p.waitForFunction(() => window.ZF_B272 && window.ZF_B272.version === 'b272', { timeout: 8000 }); } catch (e) { }
  await wait(1000);
}
/* 面板分组快照：{groups:[{cat,name,count,collapsed,rows:[名称..]}]} */
function groupSnap() {
  const gs = Array.from(document.querySelectorAll('#zfExtRows .zf-b272-group'));
  return {
    grouped: document.querySelector('#zfExtRows') ? document.querySelector('#zfExtRows').getAttribute('data-b272-grouped') : null,
    count: document.querySelector('#zfExtCount') ? document.querySelector('#zfExtCount').textContent : null,
    groups: gs.map(g => {
      const h = g.querySelector('.zf-b272-ghead');
      const body = g.querySelector('.zf-b272-gbody');
      return {
        cat: g.getAttribute('data-cat'),
        name: h && h.querySelector('strong') ? h.querySelector('strong').textContent : null,
        count: h && h.querySelector('small') ? h.querySelector('small').textContent : null,
        collapsed: body ? body.hidden : null,
        rows: Array.from(g.querySelectorAll('.zf-ext-row .zf-ext-rowcopy strong')).map(s => s.textContent)
      };
    })
  };
}

(async () => {
  const fx = path.join(os.tmpdir(), 'smoke_b272_page.html');
  fs.writeFileSync(fx, '<!DOCTYPE html><html><head><meta charset="utf-8"><title>b272</title></head><body><h1>批次二七二冒烟页面</h1><p>挂载大类冒烟</p></body></html>', 'utf8');

  await new Promise(r => srv.listen(PORT, r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], protocolTimeout: 900000 });
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
  const errs = [];
  let tabs = 0;
  p.on('pageerror', e => errs.push('pageerror:' + e.message));
  p.on('console', m2 => { if (m2.type() === 'error' && m2.text().indexOf('Failed to load resource') < 0) errs.push('console:' + m2.text()); });
  b.on('targetcreated', () => tabs++);
  await p.evaluateOnNewDocument(() => {
    localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
  });

  /* ---- T0 源码锚 ---- */
  ok('T0a src-appjs-register', APPJS.indexOf("'b272'") >= 0, 'app.js ZF_MOD_FILES 缺 b272 注册行');
  ok('T0b src-mod-b272-anchors', !!MB272 && MB272.indexOf('zf.mountcats.v1') >= 0 && MB272.indexOf('zfB272UrlWrap') >= 0 && MB272.indexOf('zf-b272-group') >= 0 && MB272.indexOf('data-b272-toggle') >= 0, 'mod-b272.js 缺核心锚（大类存储/链接区/分组/折叠）');
  const HAVE = !!MB272 && APPJS.indexOf("'b272'") >= 0; /* 红控门控：基线无本模块时 T3~T9 记预期红，全程不中断 */
  ok('T0c index-frozen', INDEX && INDEX.length === 289862 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('d61e0c21') === 0, INDEX ? 'len=' + INDEX.length : 'no index');

  await p.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'networkidle2', timeout: 30000 });
  await ready(p);
  await openPanel(p);

  /* ---- T1 面板三件套：大类下拉 / 链接挂载区 / 大类管理 ---- */
  const t1 = await p.evaluate(() => {
    const sel = document.querySelector('#zfExtCatSel');
    const opts = sel ? Array.from(sel.options).map(o => o.textContent) : [];
    return {
      catWrap: !!document.querySelector('#zfExtCatWrap'),
      opts: opts,
      urlBlock: !!document.querySelector('#zfB272UrlWrap'),
      urlFields: !!(document.querySelector('#zfB272Url') && document.querySelector('#zfB272UrlName') && document.querySelector('#zfB272UrlDesc') && document.querySelector('#zfB272UrlCat') && document.querySelector('#zfB272UrlDo')),
      mgr: !!document.querySelector('#zfB272CatsHead')
    };
  });
  ok('T1a cat-select-present', t1.catWrap && t1.opts.length === 5, JSON.stringify(t1.opts)); /* 未分类+三预置+新建入口 = 5 */
  ok('T1b cat-select-options', t1.opts.join('|') === '未分类|面试文件|项目文件|学习文件|＋新建大类…', t1.opts.join('|'));
  ok('T1c url-block-and-manager', t1.urlBlock && t1.urlFields && t1.mgr, JSON.stringify({ urlBlock: t1.urlBlock, urlFields: t1.urlFields, mgr: t1.mgr }));

  /* ---- T1d/T1e【BUG-264 批276 回归】冷启动首开分组（1 内置行态） + 关闭再重开不丢失 ---- */
  /* 冷启动首开时 EXT.ready 常为 false：openExtPanel 的 extPaint 先铺平铺行，extLoad 完成后
     再 extPaint 二次重铺——两次都会整片抹掉分组容器。修复前守卫仅凭 sig+data-b272-grouped
     误判「已分组」跳过重排，gheads=0、内置行平铺（QA 线上 2/3 复现）。 */
  await wait(800); /* 等 extLoad 二次渲染 + observer 重排收敛 */
  const domStat = () => {
    const box = document.querySelector('#zfExtRows');
    if (!box) return { grouped: null, groups: 0, gheads: 0, flat: -1 };
    return {
      grouped: box.getAttribute('data-b272-grouped'),
      groups: box.querySelectorAll('.zf-b272-group').length,
      gheads: box.querySelectorAll('.zf-b272-ghead').length,
      flat: Array.from(box.querySelectorAll('.zf-ext-row')).filter(r => !r.closest('.zf-b272-group')).length
    };
  };
  const t1d = await p.evaluate(domStat);
  ok('T1d cold-first-open-grouped', t1d.grouped === '1' && t1d.groups === 4 && t1d.gheads === 4 && t1d.flat === 0, JSON.stringify(t1d)); /* 3 预置大类（空组保留展示）+ 未分类兜底（内置行）= 4 组 */
  await p.evaluate(() => { const b = document.querySelector('#zfExtCancel'); if (b) b.click(); });
  await wait(400);
  await p.evaluate(() => { const b = document.querySelector('#zfExtOpenPanel'); if (b) b.click(); });
  await wait(800);
  const t1e = await p.evaluate(domStat);
  ok('T1e reopen-grouping-kept', t1e.grouped === '1' && t1e.groups === 4 && t1e.gheads === 4 && t1e.flat === 0, JSON.stringify(t1e)); /* 关闭再重开：extPaint 重铺后必须重建分组（修复前必现丢失） */

  /* ---- T2 上传文件挂载选「学习文件」→ 落入对应分组 ---- */
  const fileInput = await p.$('#zfExtFile');
  await fileInput.uploadFile(fx);
  await wait(700);
  await p.evaluate(() => {
    const n = document.querySelector('#zfExtName'); if (n) n.value = '批次272文件挂载A';
    const d = document.querySelector('#zfExtDesc'); if (d) d.value = '批272冒烟说明A';
    const s = document.querySelector('#zfExtCatSel'); if (s) s.value = 'cat-preset-study';
  });
  await p.click('#zfExtDo');
  await wait(1800); /* extDoUpload 落库 + repaint + attachCat 补写归属 + regroup */
  const t2 = await p.evaluate(groupSnap);
  const gStudy = t2.groups.filter(g => g.cat === 'cat-preset-study')[0];
  ok('T2a grouped-under-study', t2.grouped === '1' && !!gStudy && gStudy.name === '学习文件' && gStudy.count === '1 条' && gStudy.rows.indexOf('批次272文件挂载A') >= 0, JSON.stringify(t2).slice(0, 280));
  const t2b = await p.evaluate(() => {
    const g = document.querySelector('.zf-b272-group[data-cat="cat-preset-study"]');
    const em = g ? g.querySelector('.zf-ext-row .zf-ext-desc') : null;
    return em ? em.textContent : null;
  });
  ok('T2b two-line-desc-kept', t2b === '批272冒烟说明A', 'desc=' + t2b + '（批262 两行结构不破坏）');


  if (HAVE) {
    /* ---- T3 链接挂载：URL + 名称 + 说明 + 面试文件 ---- */
    await p.evaluate(() => {
      document.querySelector('#zfB272Url').value = 'six-sigma-ch1.html';
      document.querySelector('#zfB272UrlName').value = '六西格玛链接版';
      document.querySelector('#zfB272UrlDesc').value = '仓库静态文件链接挂载';
      document.querySelector('#zfB272UrlCat').value = 'cat-preset-interview';
    });
    await p.click('#zfB272UrlDo');
    await wait(1200);
    const t3 = await p.evaluate(groupSnap);
    const gIv = t3.groups.filter(g => g.cat === 'cat-preset-interview')[0];
    ok('T3a url-row-under-interview', !!gIv && gIv.rows.indexOf('六西格玛链接版') >= 0 && /链接 1 个/.test(t3.count || ''), JSON.stringify(t3).slice(0, 280));
    const t3b = await p.evaluate(() => {
      const g = document.querySelector('.zf-b272-group[data-cat="cat-preset-interview"]');
      const small = g ? g.querySelector('.zf-ext-row .zf-ext-rowcopy small') : null;
      const em = g ? g.querySelector('.zf-ext-row .zf-ext-desc') : null;
      return { small: small ? small.textContent : null, desc: em ? em.textContent : null };
    });
    ok('T3b url-row-meta', /链接挂载/.test(t3b.small || '') && /six-sigma-ch1\.html/.test(t3b.small || '') && t3b.desc === '仓库静态文件链接挂载', JSON.stringify(t3b));

    /* ---- T4 链接条目详情：编辑区预填 + b262 打开钮换成 #zfB272Open + 真开新标签 ---- */
    const tabsBefore = tabs;
    await p.evaluate(() => {
      const g = document.querySelector('.zf-b272-group[data-cat="cat-preset-interview"]');
      const btn = g ? g.querySelector('[data-ext-open]') : null;
      if (btn) btn.click();
    });
    await wait(1000);
    const t4 = await p.evaluate(() => {
      const d = document.querySelector('#zfB262Detail');
      const ew = document.querySelector('#zfB272EdWrap');
      return {
        open: !!(d && d.hidden === false),
        edVisible: !!(ew && ew.hidden === false),
        name: (document.querySelector('#zfB272EdName') || {}).value || null,
        cat: (document.querySelector('#zfB272EdCat') || {}).value || null,
        b262OpenHidden: (document.querySelector('#zfB262Open') || {}).hidden,
        b272OpenVisible: !!((document.querySelector('#zfB272Open') || {}).hidden === false),
        meta: document.querySelector('#zfB262Meta') ? document.querySelector('#zfB262Meta').textContent : null
      };
    });
    ok('T4a detail-edit-prefilled', t4.open && t4.edVisible && t4.name === '六西格玛链接版' && t4.cat === 'cat-preset-interview', JSON.stringify(t4).slice(0, 240));
    ok('T4b url-open-button-swapped', t4.b262OpenHidden === true && t4.b272OpenVisible === true && /链接挂载/.test(t4.meta || ''), JSON.stringify({ b262OpenHidden: t4.b262OpenHidden, b272OpenVisible: t4.b272OpenVisible, meta: t4.meta }));
    ok('T4c no-new-tab-yet', tabs === tabsBefore, 'tabs ' + tabsBefore + '->' + tabs);
    await p.evaluate(() => { const b = document.querySelector('#zfB272Open'); if (b) b.click(); });
    await wait(1500);
    ok('T4d url-opens-new-tab', tabs === tabsBefore + 1, 'tabs ' + tabsBefore + '->' + tabs);
    const extraPages = (await b.pages()).filter(x => x !== p);
    let tabUrl = null;
    for (const xp of extraPages) { try { tabUrl = xp.url(); await xp.close({ runBeforeUnload: false }); } catch (e) { } }
    ok('T4e tab-url-direct', /six-sigma-ch1\.html/.test(tabUrl || ''), 'tabUrl=' + tabUrl);
    try { await p.bringToFront(); } catch (e) { }
    await wait(400);

    /* ---- T5 详情层改名 + 改大类（移动） ---- */
    await p.evaluate(() => {
      document.querySelector('#zfB272EdName').value = '六西格玛·仓库版';
      document.querySelector('#zfB272EdCat').value = 'cat-preset-project';
    });
    await p.click('#zfB272EdSave');
    await wait(1200);
    const t5 = await p.evaluate(() => {
      const msg = document.querySelector('#zfB272EdMsg');
      const snap = (function () {
        const gs = Array.from(document.querySelectorAll('#zfExtRows .zf-b272-group'));
        return gs.map(g => ({ cat: g.getAttribute('data-cat'), rows: Array.from(g.querySelectorAll('.zf-ext-rowcopy strong')).map(s => s.textContent) }));
      })();
      const title = document.querySelector('#zfB262Name');
      return { msg: msg ? msg.textContent : null, tone: msg ? msg.getAttribute('data-tone') : null, snap: snap, title: title ? title.textContent : null };
    });
    const gProj = t5.snap.filter(g => g.cat === 'cat-preset-project')[0];
    const gInt = t5.snap.filter(g => g.cat === 'cat-preset-interview')[0] || { rows: [] };
    ok('T5a save-move-ok', t5.tone === 'ok' && t5.title === '六西格玛·仓库版', JSON.stringify({ msg: t5.msg, title: t5.title }));
    ok('T5b moved-to-project-group', !!gProj && gProj.rows.indexOf('六西格玛·仓库版') >= 0 && gInt.rows.indexOf('六西格玛·仓库版') < 0, JSON.stringify(t5.snap)); /* 空大类分组保留展示（0 条），只要求条目离开旧分组 */
    await p.evaluate(() => { const b = document.querySelector('#zfB262Close'); if (b) b.click(); });
    await wait(300);

    /* ---- T6 大类管理：重命名跟随 + 重名拦截 ---- */
    await p.click('#zfB272CatsHead');
    await wait(700);
    const t6a = await p.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#zfB272CatList .zf-b272-catrow'));
      return { rows: rows.length, hasUncat: !!document.querySelector('#zfB272CatList .zf-b272-catrow[data-cat="__uncat"]') };
    });
    ok('T6a manager-lists-cats', t6a.rows === 4 && t6a.hasUncat, JSON.stringify(t6a));
    await p.evaluate(() => {
      const row = document.querySelector('#zfB272CatList .zf-b272-catrow[data-cat="cat-preset-study"]');
      if (row) row.querySelector('.zf-b272-catname').value = '学习资料';
    });
    await p.click('#zfB272CatList .zf-b272-catrow[data-cat="cat-preset-study"] [data-b272-cat-rename]');
    await wait(900);
    const t6b = await p.evaluate(groupSnap);
    const gRenamed = t6b.groups.filter(g => g.cat === 'cat-preset-study')[0];
    ok('T6b rename-follows', !!gRenamed && gRenamed.name === '学习资料' && gRenamed.rows.indexOf('批次272文件挂载A') >= 0, JSON.stringify(t6b.groups).slice(0, 240));
    await p.evaluate(() => { document.querySelector('#zfB272CatNewName').value = '学习资料'; });
    await p.click('#zfB272CatNewDo');
    await wait(500);
    const t6c = await p.evaluate(() => {
      const m = document.querySelector('#zfB272CatMsg');
      const st = window.ZF_B272 ? window.ZF_B272.cats() : [];
      return { msg: m ? m.textContent : null, tone: m ? m.getAttribute('data-tone') : null, cats: st.map(c => c.name) };
    });
    ok('T6c dup-name-blocked', t6c.tone === 'err' && /已有同名大类/.test(t6c.msg || '') && t6c.cats.filter(n => n === '学习资料').length === 1, JSON.stringify(t6c));

    /* ---- T7 删除大类：提示去向 + 条目移「未分类」不连删 ---- */
    await p.click('#zfB272CatList .zf-b272-catrow[data-cat="cat-preset-study"] [data-b272-cat-del]');
    await wait(700);
    const t7a = await p.evaluate(() => {
      const m = document.querySelector('#zfB272CatMsg');
      const btn = document.querySelector('#zfB272CatList .zf-b272-catrow[data-cat="cat-preset-study"] [data-b272-cat-del]');
      return { msg: m ? m.textContent : null, armed: btn ? btn.getAttribute('data-armed') : null };
    });
    ok('T7a delete-warns-destination', t7a.armed === '1' && /1 个条目/.test(t7a.msg || '') && /未分类/.test(t7a.msg || '') && /不会被删/.test(t7a.msg || ''), JSON.stringify(t7a));
    await p.click('#zfB272CatList .zf-b272-catrow[data-cat="cat-preset-study"] [data-b272-cat-del]');
    await wait(1200);
    const t7b = await p.evaluate(groupSnap);
    const gUncat7 = t7b.groups.filter(g => g.cat === '__uncat')[0];
    const studyGone = !t7b.groups.filter(g => g.cat === 'cat-preset-study').length;
    ok('T7b cat-deleted-entry-kept', studyGone && !!gUncat7 && gUncat7.rows.indexOf('批次272文件挂载A') >= 0, JSON.stringify(t7b.groups).slice(0, 240));

    /* ---- T8 折叠跨刷新记忆 + 存量无 cat 记录迁移归「未分类」 ---- */
    await p.evaluate(async () => {
      /* 模拟批262 前存量记录：无 cat、无 desc 字段 */
      const db = await new Promise((res, rej) => { const rq = indexedDB.open('zf.mounts.v1', 1); rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
      await new Promise((res, rej) => {
        const tx = db.transaction(['meta', 'blobs'], 'readwrite');
        tx.objectStore('meta').put({ id: 'mount-legacy272', name: '批262前存量挂载', size: 123, at: Date.now() - 86400000, mime: 'text/html' });
        tx.objectStore('blobs').put(new Blob(['<html><body>legacy</body></html>'], { type: 'text/html' }), 'mount-legacy272');
        tx.oncomplete = res; tx.onerror = () => rej(tx.error);
      });
    });
    await p.evaluate(() => {
      const h = document.querySelector('.zf-b272-group[data-cat="cat-preset-project"] .zf-b272-ghead');
      if (h) h.click();
    });
    await wait(400);
    await p.reload({ waitUntil: 'networkidle2', timeout: 30000 }); /* 同 URL goto 只改 hash 不重载（批次142 教训）；必须真 reload 模拟上一版存量记录冷启动 */
    await ready(p);
    await openPanel(p);
    const t8 = await p.evaluate(groupSnap);
    const gUncat8 = t8.groups.filter(g => g.cat === '__uncat')[0];
    const gProj8 = t8.groups.filter(g => g.cat === 'cat-preset-project')[0];
    ok('T8a legacy-migrated-to-uncat', !!gUncat8 && gUncat8.rows.indexOf('批262前存量挂载') >= 0 && gUncat8.rows.indexOf('批次272文件挂载A') >= 0, JSON.stringify(gUncat8));
    ok('T8b collapse-persisted-across-reload', !!gProj8 && gProj8.collapsed === true && gProj8.rows.indexOf('六西格玛·仓库版') >= 0, JSON.stringify(gProj8));
    const t8c = await p.evaluate(() => {
      const g = document.querySelector('.zf-b272-group[data-cat="__uncat"]');
      if (!g) return null;
      const rows = Array.from(g.querySelectorAll('.zf-ext-row'));
      const hit = rows.filter(r => { const s = r.querySelector('.zf-ext-rowcopy strong'); return s && s.textContent === '批262前存量挂载'; })[0];
      const em = hit ? hit.querySelector('.zf-ext-desc') : null;
      return { found: !!hit, desc: em ? em.textContent : null, hasDel: !!(hit && hit.querySelector('[data-ext-del]')) };
    });
    ok('T8c legacy-fields-intact', t8c && t8c.found && t8c.desc === '—' && t8c.hasDel, JSON.stringify(t8c));
    const t8d = await p.evaluate(() => {
      const box = document.querySelector('#zfExtRows');
      if (!box) return { grouped: null, groups: 0, gheads: 0, flat: -1 };
      return {
        grouped: box.getAttribute('data-b272-grouped'),
        groups: box.querySelectorAll('.zf-b272-group').length,
        gheads: box.querySelectorAll('.zf-b272-ghead').length,
        flat: Array.from(box.querySelectorAll('.zf-ext-row')).filter(r => !r.closest('.zf-b272-group')).length
      };
    });
    ok('T8d cold-reload-open-no-flat', t8d.grouped === '1' && t8d.groups >= 2 && t8d.gheads >= 2 && t8d.flat === 0, JSON.stringify(t8d)); /* BUG-264：多行挂载条目冷启动首开也须分组（T7 已删 study 类，剩 2 预置类 + 未分类） */

    /* ---- T9 内置条目回归：详情同口径（编辑区隐藏、说明只读「—」） ---- */
    await p.evaluate(() => {
      const g = document.querySelector('.zf-b272-group[data-cat="__uncat"]');
      const btn = g ? g.querySelector('[data-ext-open="builtin:six-sigma-ch1"]') : null;
      if (btn) btn.click();
    });
    await wait(900);
    const t9 = await p.evaluate(() => {
      const d = document.querySelector('#zfB262Detail');
      const ew = document.querySelector('#zfB272EdWrap');
      const dt = document.querySelector('#zfB262DescText');
      const sv = document.querySelector('#zfB262Save');
      return {
        open: !!(d && d.hidden === false),
        edHidden: ew ? ew.hidden : null,
        text: dt ? dt.textContent : null,
        saveHidden: sv ? sv.hidden : null
      };
    });
    ok('T9 builtin-detail-same-rule', t9.open && t9.edHidden === true && t9.text === '—' && t9.saveHidden === true, JSON.stringify(t9));
  } else {
    /* 红控基线（无 b272）：交互元素不存在，逐条记预期红（字面复现由 T0a/T0b/T1/T2 承载） */
    ['T3a url-row-under-interview','T3b url-row-meta','T4a detail-edit-prefilled','T4b url-open-button-swapped','T4c no-new-tab-yet','T4d url-opens-new-tab','T4e tab-url-direct','T5a save-move-ok','T5b moved-to-project-group','T6a manager-lists-cats','T6b rename-follows','T6c dup-name-blocked','T7a delete-warns-destination','T7b cat-deleted-entry-kept','T8a legacy-migrated-to-uncat','T8b collapse-persisted-across-reload','T8c legacy-fields-intact','T8d cold-reload-open-no-flat','T9 builtin-detail-same-rule'].forEach(function (n) {
      ok(n, false, '红控基线无 b272 模块（预期红）');
    });
  }
  await p.evaluate(() => { const b = document.querySelector('#zfB262Close'); if (b) b.click(); });
  await wait(300);

  /* ---- T10 全程零 JS 异常 ---- */
  ok('T10 zero-js-errors', errs.length === 0, errs.join(' || ').slice(0, 300));

  await b.close(); srv.close();
  try { fs.unlinkSync(fx); } catch (e) { }
  console.log(out.join('\n'));
  console.log((fails ? 'SMOKE_B272_FAIL ' + fails : 'SMOKE_B272_PASS') + ' (' + (out.length) + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
