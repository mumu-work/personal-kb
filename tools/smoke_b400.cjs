/* 批次四零零冒烟：挂载体验整备（BUG-312 关闭钮常驻 / BUG-313 大类↔版块联动 / BUG-314 挂载与管理分视图）
   本地桩：HTTP 静态服 + RPC/会话桩 + /rest/v1/mount_links 表桩（与 smoke_b355/b359 同基座）。

   夹具（页面前置播种，确定性）：
   - mount_links 三行：批400云端-面试（面试文件）、批400云端-项目（项目文件）、
     六西格玛 · 第一章（six-sigma-ch1.html，学习文件——预置后 b359 不再自动播种，条数可断言）
   - IndexedDB zf.mounts.v1 三条本地挂载：批400本地-面试（cat-preset-interview）、
     批400本地-学习（cat-preset-study）、批400本地-未分类（__uncat，负面断言不上版块）

   T0【源码锚】app.js 注册 'b400'；mod-b400.js 锚（zfB400Head/data-b400-tab/CAT2PAGE/ZF_B400/zfB400Box_）；
      manifest 含 app/mod-b400.js；index.html 冻结（len=290394 / sha256 272fa844…，批397 default-deny 修复后版本）
   T1【BUG-312】吸顶头 #zfB400Head computed position=sticky，标题与 #zfExtCancel 原节点搬入；
      面板滚到底后关闭钮 getBoundingClientRect 仍在面板可视盒内、elementFromPoint 命中，
      真实坐标点击 → 面板关闭（BUG-205 前置判据：计算样式+渲染高度+视口内盒，再点击）
   T2【BUG-314·批410 新口径】页面双入口按钮（「挂载 HTML」/「已挂载管理」）各直达视图；面板零 tab、
      两条互切文字链接；管理视图标题「已挂载页面管理」+ 说明行；点回「挂载 HTML」还原 add 视图；
      来源文案四条逐字断言（含公开/私有徽标说明）
   T3【BUG-313】三版块各断言：面试复盘盒（云端+本地 2 条）、项目库盒（1 条）、
      知识库首页盒（云端+本地 2 条）；盒子插在 .page-heading 之后；未分类条目三盒均无；
      计数恒等于盒内 chip 实数（不重复计数错乱）
   T4【打开链路一致】版块盒云端 chip 点击 → window.open 收到该条目 URL（b355 直开链路）；
      本地 chip 点击 → b262 详情层 #zfB262Detail 打开（data-ext-open 链路）
   T5【幂等】ZF_B400.repaint() 后盒内 chip 节点身份不变（签名+DOM 实况双校验零重写）、计数不变
   T6【防自激】ZF_B400.tripped()===false；repaint+setup 触发后 2s 内 body 突变总数 <100
      （b368 教训基线：自激时 264/s）
   T7【未登录】独立无会话 profile：模块照常初始化，三盒在场、各「0 条」、空态文案可见（计数恒写）
   T8【零 JS 异常】两 profile 合计零 pageerror / 零 console.error

   跑法：node tools/smoke_b400.cjs（SMOKE_DIST 默认 .. 即仓库根）
       红控 SMOKE_DIST=<修复前基线目录>：T0 锚红字面复现，交互用例（HAVE 门控）逐条记预期红。 */
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let APPJS = '', MB400 = '', MANIFEST = '', INDEX = null;
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { MB400 = fs.readFileSync(path.join(DIST, 'app', 'mod-b400.js'), 'utf8'); } catch (e) { }
try { MANIFEST = fs.readFileSync(path.join(DIST, 'app', 'mod-manifest-b388.json'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9750 + Math.floor(Math.random() * 100)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const wait = ms => new Promise(r => setTimeout(r, ms));

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 2, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.31', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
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
    { id: 'n4000000-0000-4000-8000-0000000000n1', module_id: 'm4000000-0000-4000-8000-0000000000m1', parent_id: null, number: '1', title: '冒烟节点', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: 'm4000000-0000-4000-8000-0000000000m1', name: '冒烟模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: 'n4000000-0000-4000-8000-0000000000n1', node_role: '普通', rev: 1 }];
  return [];
}

/* ---- mount_links 表桩（同 b355/b359 基座） ---- */
function rowFull(r) {
  return Object.assign({ user_id: 'u1', sort: 0, description: '', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, r);
}
const DB = { rows: [
  rowFull({ id: 'ml-b400-1-0000-4000-8000-00000000000a', name: '批400云端-面试', url: 'courseware/b400-iv.html', category: '面试文件' }),
  rowFull({ id: 'ml-b400-2-0000-4000-8000-00000000000a', name: '批400云端-项目', url: 'courseware/b400-pj.html', category: '项目文件' }),
  /* 预置六西格玛行 → b359 跳过自动播种，学习文件条数可确定性断言 */
  rowFull({ id: 'ml-b400-3-0000-4000-8000-00000000000a', name: '六西格玛 · 第一章', url: 'six-sigma-ch1.html', category: '学习文件' })
] };
function mountLinks(req, res, u) {
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  let b = '';
  req.on('data', c => b += c);
  req.on('end', () => {
    const q = u.split('?')[1] || '';
    const idm = q.match(/id=eq\.([^&]+)/);
    if (req.method === 'GET') return J(DB.rows);
    if (req.method === 'POST') {
      let r = b ? JSON.parse(b) : null;
      const arr = Array.isArray(r) ? r : [r];
      const out = arr.map(x => { const row = rowFull(Object.assign({}, x, { id: 'ml-b400-n-0000-4000-8000-00000000000a' })); DB.rows.push(row); return row; });
      return J(out);
    }
    if (req.method === 'PATCH') {
      const id = idm ? decodeURIComponent(idm[1]) : '';
      const p = b ? JSON.parse(b) : {};
      const out = [];
      DB.rows.forEach((row, i) => { if (row.id === id) { DB.rows[i] = Object.assign({}, row, p, { updated_at: new Date().toISOString() }); out.push(DB.rows[i]); } });
      return J(out);
    }
    if (req.method === 'DELETE') {
      const id = idm ? decodeURIComponent(idm[1]) : '';
      DB.rows = DB.rows.filter(r => r.id !== id);
      res.writeHead(204); return res.end();
    }
    J({ error: 'method ' + req.method });
  });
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
  if (u === '/rest/v1/mount_links') return mountLinks(req, res, req.url);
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
let fails = 0;
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };

async function ready(p) {
  try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
  try { await p.waitForFunction(() => window.ZF_B400 && window.ZF_B400.version === 'b400', { timeout: 8000 }); } catch (e) { }
  await wait(1000);
}
function mkErrs(p, errs) {
  p.on('pageerror', e => errs.push('pageerror:' + e.message));
  p.on('console', m2 => { if (m2.type() === 'error' && m2.text().indexOf('Failed to load resource') < 0) errs.push('console:' + m2.text()); });
}
function seedSession() {
  localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
}
function seedOpenIntercept() {
  window.__opens = [];
  window.open = function () { window.__opens.push(Array.prototype.slice.call(arguments)); return { closed: false, close: function () {}, focus: function () {} }; };
}
/* IDB 播种三条本地挂载（面试/学习/未分类），随后 reload 冷启动 */
function seedIdb() {
  return (async () => {
    const db = await new Promise((res, rej) => { const rq = indexedDB.open('zf.mounts.v1', 1); rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
    await new Promise((res, rej) => {
      const tx = db.transaction(['meta', 'blobs'], 'readwrite');
      const blob = new Blob(['<html><body>b400</body></html>'], { type: 'text/html' });
      [['b400loc-iv', '批400本地-面试', 'cat-preset-interview'],
       ['b400loc-study', '批400本地-学习', 'cat-preset-study'],
       ['b400loc-uncat', '批400本地-未分类', '__uncat']].forEach(r => {
        tx.objectStore('meta').put({ id: r[0], name: r[1], size: 100, at: Date.now(), mime: 'text/html', cat: r[2] });
        tx.objectStore('blobs').put(blob, r[0]);
      });
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
  })();
}
/* 版块盒快照 */
function boxSnap(catId) {
  const box = document.querySelector('#zfB400Box_' + catId);
  if (!box) return null;
  const chips = Array.from(box.querySelectorAll('.zf-b400-boxchips .zf-ext-chip')).map(c => {
    const sp = c.querySelector('span:last-child');
    return { name: sp ? sp.textContent : c.textContent, cloud: !!c.getAttribute('data-b355-open'), local: !!c.getAttribute('data-ext-open'), priv: !!c.getAttribute('data-b368-open') };
  });
  const heading = box.parentElement ? box.parentElement.querySelector('.page-heading') : null;
  const between = []; let betweenOk = true;
  if (heading) { let n = heading.nextElementSibling; while (n && n !== box) { between.push(n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + (n.classList && n.classList.contains('zf-b410-intro') ? '.zf-b410-intro' : '')); if (!(n.classList && n.classList.contains('zf-b410-intro')) && !(n.id === 'zfModAdmin' || (n.querySelector && n.querySelector('#zfModEdit')))) betweenOk = false; n = n.nextElementSibling; } }
  return {
    present: true,
    afterHeading: !!(heading && (heading.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING) && betweenOk),
    between: between,
    count: box.querySelector('.zf-b400-boxcount') ? box.querySelector('.zf-b400-boxcount').textContent : null,
    emptyHidden: box.querySelector('.zf-b400-boxempty') ? box.querySelector('.zf-b400-boxempty').hidden : null,
    chips: chips
  };
}
/* BUG-205 前置判据 + 真实坐标点击：先量计算样式+渲染高度+视口内盒+命中，再 mouse.click */
async function realClick(p, sel, tag) {
  const pre = await p.evaluate(s => {
    const el = document.querySelector(s);
    if (!el) return { found: false };
    el.scrollIntoView({ behavior: 'instant', block: 'center' });
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    return {
      found: true, display: cs.display, visibility: cs.visibility,
      w: r.width, h: r.height,
      inVp: cx >= 0 && cy >= 0 && cx <= innerWidth && cy <= innerHeight,
      hitSelf: !!(hit && (hit === el || el.contains(hit))),
      hitDesc: hit ? (hit.tagName + (hit.id ? '#' + hit.id : '') + (hit.className ? '.' + String(hit.className).split(' ').join('.') : '') + (hit.textContent||'').trim().slice(0,20)) : null,
      x: cx, y: cy
    };
  }, sel);
  if (!pre.found || pre.display === 'none' || pre.visibility === 'hidden' || pre.h <= 0 || !pre.inVp || !pre.hitSelf) {
    return { clicked: false, pre: pre, tag: tag };
  }
  await p.mouse.click(pre.x, pre.y);
  return { clicked: true, pre: pre, tag: tag };
}

(async () => {
  await new Promise(r => srv.listen(PORT, r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], protocolTimeout: 900000 });

  /* ---- T0 源码锚 ---- */
  ok('T0a src-appjs-register-b400', APPJS.indexOf("'b400'") >= 0, 'app.js ZF_MOD_FILES 缺 b400 注册行');
  ok('T0b src-mod-b400-anchors', !!MB400 && MB400.indexOf('zfB400Head') >= 0 && MB400.indexOf('data-b400-tab') >= 0 && MB400.indexOf('CAT2PAGE') >= 0 && MB400.indexOf('ZF_B400') >= 0 && MB400.indexOf('zfB400Box_') >= 0, 'mod-b400.js 缺核心锚');
  ok('T0c src-manifest-has-b400', MANIFEST.indexOf('"app/mod-b400.js"') >= 0, 'mod-manifest-b388.json 未收 app/mod-b400.js');
  ok('T0d index-frozen', INDEX && INDEX.length === 290394 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('272fa844') === 0, INDEX ? 'len=' + INDEX.length : 'no index');
  const HAVE = !!MB400 && APPJS.indexOf("'b400'") >= 0;

  /* ================= profile A：登录态全链 ================= */
  const pA = await b.newPage(); await pA.setViewport({ width: 1440, height: 500 }); /* 矮视口强制面板溢出滚动（T1） */
  const errsA = []; mkErrs(pA, errsA);
  await pA.evaluateOnNewDocument(seedSession);
  await pA.evaluateOnNewDocument(seedOpenIntercept);
  await pA.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await ready(pA);
  /* IDB 播种 → reload 冷启动（让本地挂载进 extLoad 与 b400 首绘） */
  await pA.evaluate(seedIdb);
  await pA.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
  await ready(pA);
  try { await pA.waitForFunction(() => window.ZF_B355 && window.ZF_B355.loaded && window.ZF_B355.loaded(), { timeout: 8000 }); } catch (e) { }
  try { await pA.waitForFunction(() => !!document.querySelector('#zfB368Wrap'), { timeout: 8000 }); } catch (e) { }
  await wait(1200);

  if (HAVE) {
    /* ---- T1 BUG-312：吸顶关闭钮 ---- */
    await pA.evaluate(() => { const b = document.querySelector('#zfExtOpenPanel'); if (b) b.click(); });
    await wait(800);
    const t1a = await pA.evaluate(() => {
      const pn = document.querySelector('#zfExtPanel');
      const head = document.querySelector('#zfB400Head');
      if (!pn || !head) return { head: false };
      const title = document.querySelector('#zfExtPanelTitle');
      const cancel = document.querySelector('#zfExtCancel');
      return {
        head: true,
        pos: getComputedStyle(head).position,
        inPanel: head.parentElement === pn,
        titleIn: !!(title && head.contains(title)),
        cancelIn: !!(cancel && head.contains(cancel))
      };
    });
    ok('T1a sticky-head-with-title-cancel', t1a.head && t1a.pos === 'sticky' && t1a.inPanel && t1a.titleIn && t1a.cancelIn, JSON.stringify(t1a));
    /* 滚到底 → 关闭钮仍在面板可视盒内 → 真实点击关闭 */
    const t1pre = await pA.evaluate(() => {
      const pn = document.querySelector('#zfExtPanel');
      pn.scrollTop = pn.scrollHeight;
      const cancel = document.querySelector('#zfExtCancel');
      const pr = pn.getBoundingClientRect();
      const r = cancel.getBoundingClientRect();
      const cs = getComputedStyle(cancel);
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        scrollable: pn.scrollHeight > pn.clientHeight,
        scrolledTop: pn.scrollTop,
        display: cs.display, h: r.height,
        withinPanel: r.top >= pr.top - 1 && r.bottom <= pr.bottom + 1 && r.left >= pr.left - 1 && r.right <= pr.right + 1,
        withinVp: r.top >= 0 && r.bottom <= innerHeight,
        hitSelf: !!(hit && (hit === cancel || cancel.contains(hit))),
        x: r.left + r.width / 2, y: r.top + r.height / 2
      };
    });
    ok('T1b cancel-visible-at-scroll-bottom', t1pre.scrollable && t1pre.scrolledTop > 0 && t1pre.h > 0 && t1pre.withinPanel && t1pre.withinVp && t1pre.hitSelf, JSON.stringify(t1pre));
    if (t1pre.hitSelf) { await pA.mouse.click(t1pre.x, t1pre.y); await wait(500); }
    const t1c = await pA.evaluate(() => ({ panelHidden: document.querySelector('#zfExtPanel').hidden === true }));
    ok('T1c click-cancel-closes-panel', t1pre.hitSelf && t1c.panelHidden === true, JSON.stringify(t1c));

    /* ---- T2 BUG-314（批410 新口径）：页面双入口按钮直达视图 + 面板互切链接 + 来源文案 ---- */
    /* T2a 面板关着：条上双入口在场可见、各带 title（用户第一眼所见，面板此时未开） */
    const t2a = await pA.evaluate(() => {
      const strip = document.querySelector('#zfExtStrip');
      const open = document.querySelector('#zfExtOpenPanel');
      const mg = document.querySelector('#zfB410ManageBtn');
      const pn = document.querySelector('#zfExtPanel');
      return {
        openText: open ? open.textContent.trim() : null,
        openVisible: !!(open && open.getBoundingClientRect().height > 0),
        mgText: mg ? mg.textContent.trim() : null,
        mgVisible: !!(mg && strip && strip.contains(mg) && mg.getBoundingClientRect().height > 0),
        mgTitled: !!(mg && mg.title),
        panelHidden: pn ? pn.hidden === true : null
      };
    });
    ok('T2a entry-buttons-visible-when-closed', t2a.openText === '挂载 HTML' && t2a.openVisible && t2a.mgText === '已挂载管理' && t2a.mgVisible && t2a.mgTitled && t2a.panelHidden === true, JSON.stringify(t2a));
    /* 打开面板（默认 add 视图、零 tab、两条互切文字链接） */
    await pA.evaluate(() => { const b = document.querySelector('#zfExtOpenPanel'); if (b) b.click(); });
    await wait(700);
    const t2a2 = await pA.evaluate(() => {
      const pick = document.querySelector('#zfExtPick');
      const rowsShell = document.querySelector('#zfExtRows') ? document.querySelector('#zfExtRows').parentElement : null;
      return {
        tabsInPanel: document.querySelectorAll('#zfExtPanel .zf-b400-tab').length,
        swapLinks: document.querySelectorAll('#zfExtPanel [data-b410-switch]').length,
        tab: window.ZF_B400 ? window.ZF_B400.tab() : null,
        title: document.querySelector('#zfExtPanelTitle') ? document.querySelector('#zfExtPanelTitle').textContent : null,
        pickVisible: !!(pick && !pick.hidden && getComputedStyle(pick).display !== 'none' && pick.getBoundingClientRect().height > 0),
        rowsHidden: !!(rowsShell && rowsShell.hidden === true && getComputedStyle(rowsShell).display === 'none')
      };
    });
    ok('T2a2 panel-default-add-zero-tabs', t2a2.tabsInPanel === 0 && t2a2.swapLinks === 2 && t2a2.tab === 'add' && t2a2.title === '挂载 HTML 页面' && t2a2.pickVisible && t2a2.rowsHidden, JSON.stringify(t2a2));
    /* T2b 先关面板 → 真实坐标点击条上「已挂载管理」→ 面板直开管理视图（批410 主诉求） */
    await pA.evaluate(() => { const c = document.querySelector('#zfExtCancel'); if (c) c.click(); });
    await wait(400);
    const t2click = await realClick(pA, '#zfB410ManageBtn', 'manage-entry-btn');
    await wait(700);
    const t2b = await pA.evaluate(() => {
      const pn = document.querySelector('#zfExtPanel');
      const pick = document.querySelector('#zfExtPick');
      const rowsShell = document.querySelector('#zfExtRows') ? document.querySelector('#zfExtRows').parentElement : null;
      const rs = rowsShell ? getComputedStyle(rowsShell) : null;
      const mn = document.querySelector('#zfExtPanel .zf-b410-mnote');
      const mgLink = document.querySelector('#zfExtPanel [data-b410-switch="manage"]');
      return {
        panelOpen: !!(pn && pn.hidden !== true),
        tab: window.ZF_B400 ? window.ZF_B400.tab() : null,
        title: document.querySelector('#zfExtPanelTitle') ? document.querySelector('#zfExtPanelTitle').textContent : null,
        rowsVisible: !!(rowsShell && !rowsShell.hidden && rs.display !== 'none' && rowsShell.getBoundingClientRect().height > 0),
        pickHidden: !!(pick && pick.hidden === true && getComputedStyle(pick).display === 'none'),
        mnote: mn ? { present: true, text: mn.textContent, visible: !!(mn.getBoundingClientRect().height > 0), manageTagged: mn.getAttribute('data-b400-view') === 'manage' } : { present: false },
        mgLinkHidden: !!(mgLink && mgLink.hidden === true)
      };
    });
    ok('T2b manage-btn-direct-opens-manage', t2click.clicked && t2b.panelOpen && t2b.tab === 'manage' && t2b.title === '已挂载页面管理' && t2b.rowsVisible && t2b.pickHidden
      && t2b.mnote.present && t2b.mnote.visible && t2b.mnote.manageTagged && t2b.mnote.text.indexOf('改名') >= 0 && t2b.mgLinkHidden, JSON.stringify({ click: t2click, t2b: t2b }));
    /* 管理视图下关闭钮仍常驻（BUG-312 × BUG-314 交叉点） */
    const t2e = await pA.evaluate(() => {
      const cancel = document.querySelector('#zfExtCancel');
      const r = cancel.getBoundingClientRect();
      return { visible: r.height > 0 && getComputedStyle(cancel).display !== 'none' };
    });
    ok('T2e cancel-stays-in-manage-view', t2e.visible === true, JSON.stringify(t2e));
    const t2c = await pA.evaluate(() => {
      const note = document.querySelector('#zfExtPanel .zf-ext-note:not(.zf-b410-mnote)');
      const t = note ? note.textContent : '';
      return {
        marked: note ? note.getAttribute('data-b400-note') === '1' : false,
        badge: t.indexOf('公开=任何人可打开') >= 0,
        l1: t.indexOf('文件存在本机浏览器') >= 0,
        l2: t.indexOf('只把链接记录在本机浏览器') >= 0,
        l3: t.indexOf('清单记在服务器上') >= 0,
        l4: t.indexOf('文件本体进私有存储桶') >= 0
      };
    });
    ok('T2c note-four-source-lines', t2c.marked && t2c.badge && t2c.l1 && t2c.l2 && t2c.l3 && t2c.l4, JSON.stringify(t2c));
    /* 面板内互切链接（批410：文字链接替代 tab） */
    const t2f1 = await realClick(pA, '#zfExtPanel [data-b410-switch="add"]', 'swap-to-add');
    await wait(400);
    const t2f1r = await pA.evaluate(() => {
      const pick = document.querySelector('#zfExtPick');
      const mn = document.querySelector('#zfExtPanel .zf-b410-mnote');
      return { tab: window.ZF_B400.tab(), title: document.querySelector('#zfExtPanelTitle').textContent, pickVisible: !!(pick && !pick.hidden && pick.getBoundingClientRect().height > 0), mnHidden: !!(mn && mn.hidden === true) };
    });
    ok('T2f swap-link-to-add', t2f1.clicked && t2f1r.tab === 'add' && t2f1r.title === '挂载 HTML 页面' && t2f1r.pickVisible && t2f1r.mnHidden, JSON.stringify(t2f1r));
    const t2f2 = await realClick(pA, '#zfExtPanel [data-b410-switch="manage"]', 'swap-to-manage');
    await wait(400);
    const t2f2r = await pA.evaluate(() => ({ tab: window.ZF_B400.tab(), title: document.querySelector('#zfExtPanelTitle').textContent }));
    ok('T2f2 swap-link-to-manage', t2f2.clicked && t2f2r.tab === 'manage' && t2f2r.title === '已挂载页面管理', JSON.stringify(t2f2r));
    /* T2d 关面板 → 真实坐标点击条上「挂载 HTML」入口 → 还原 add 视图（各入口直达各自视图） */
    await pA.evaluate(() => { const c = document.querySelector('#zfExtCancel'); if (c) c.click(); });
    await wait(400);
    const t2click2 = await realClick(pA, '#zfExtOpenPanel', 'add-entry-btn');
    await wait(700);
    const t2d = await pA.evaluate(() => {
      const pick = document.querySelector('#zfExtPick');
      const rowsShell = document.querySelector('#zfExtRows') ? document.querySelector('#zfExtRows').parentElement : null;
      return {
        tab: window.ZF_B400 ? window.ZF_B400.tab() : null,
        title: document.querySelector('#zfExtPanelTitle') ? document.querySelector('#zfExtPanelTitle').textContent : null,
        pickVisible: !!(pick && !pick.hidden && pick.getBoundingClientRect().height > 0),
        rowsHidden: !!(rowsShell && rowsShell.hidden === true)
      };
    });
    ok('T2d add-entry-restores-add-view', t2click2.clicked && t2d.tab === 'add' && t2d.title === '挂载 HTML 页面' && t2d.pickVisible && t2d.rowsHidden, JSON.stringify({ click: t2click2, t2d: t2d }));
    /* 关面板，恢复正常视口高度 */
    await pA.evaluate(() => { const c = document.querySelector('#zfExtCancel'); if (c) c.click(); });
    await pA.setViewport({ width: 1440, height: 900 });
    await wait(400);

    /* ---- T3 BUG-313：三版块联动盒 ---- */
    await pA.evaluate(() => window.ZF_B400.repaint());
    await wait(600);
    const nav = async route => {
      await pA.evaluate(r => { const it = document.querySelector('.nav-item[data-route="' + r + '"]'); if (it) it.click(); }, route);
      await wait(600);
    };
    await nav('interviews');
    const t3a = await pA.evaluate(boxSnap, 'cat-preset-interview');
    const t3aNames = t3a ? t3a.chips.map(c => c.name) : [];
    ok('T3a interviews-box-2chips', !!t3a && t3a.afterHeading && t3a.count === '2 条' && t3a.chips.length === 2
      && t3aNames.indexOf('批400云端-面试') >= 0 && t3aNames.indexOf('批400本地-面试') >= 0
      && t3a.chips.some(c => c.cloud) && t3a.chips.some(c => c.local) && t3a.emptyHidden === true, JSON.stringify(t3a));
    await nav('projects');
    const t3b = await pA.evaluate(boxSnap, 'cat-preset-project');
    ok('T3b projects-box-1chip', !!t3b && t3b.afterHeading && t3b.count === '1 条' && t3b.chips.length === 1 && t3b.chips[0].name === '批400云端-项目' && t3b.chips[0].cloud === true, JSON.stringify(t3b));
    await nav('module');
    const t3c = await pA.evaluate(boxSnap, 'cat-preset-study');
    const t3cNames = t3c ? t3c.chips.map(c => c.name) : [];
    ok('T3c module-box-2chips', !!t3c && t3c.afterHeading && t3c.count === '2 条' && t3cNames.indexOf('六西格玛 · 第一章') >= 0 && t3cNames.indexOf('批400本地-学习') >= 0, JSON.stringify(t3c));
    const t3d = await pA.evaluate(() => {
      const all = Array.from(document.querySelectorAll('.zf-b400-catbox .zf-ext-chip span:last-child')).map(s => s.textContent);
      return { uncatAnywhere: all.indexOf('批400本地-未分类') >= 0, boxCount: document.querySelectorAll('.zf-b400-catbox').length };
    });
    ok('T3d uncat-not-on-pages', t3d.uncatAnywhere === false && t3d.boxCount === 3, JSON.stringify(t3d));
    /* 与首页总览并存：总览 chips 未被破坏，盒计数之和=条目总数（无重复计数错乱） */
    const t3e = await pA.evaluate(() => {
      const boxes = window.ZF_B400.boxes();
      const sum = boxes.reduce((a, x) => a + x.chips, 0);
      const ovChips = document.querySelectorAll('#zfExtChips .zf-ext-chip').length;
      const shelfChips = document.querySelectorAll('#zfExtShelfList .zf-ext-chip').length;
      return { boxes: boxes, sum: sum, ovChips: ovChips, shelfChips: shelfChips };
    });
    ok('T3f boxes-coexist-with-overview', t3e.sum === 5 && t3e.ovChips >= 5 && t3e.shelfChips >= 5 && t3e.boxes.every(x => x.present), JSON.stringify(t3e));

    /* ---- T4 打开链路一致 ---- */
    await nav('interviews');
    const t4pre = await pA.evaluate(() => {
      window.__opens = [];
      const chip = document.querySelector('#zfB400Box_cat-preset-interview .zf-ext-chip[data-b355-open]');
      if (!chip) return { chip: false };
      chip.scrollIntoView({ behavior: 'instant', block: 'center' });
      const r = chip.getBoundingClientRect();
      return { chip: true, h: r.height, inVp: r.top >= 0 && r.bottom <= innerHeight };
    });
    if (t4pre.chip) {
      await pA.evaluate(() => { const chip = document.querySelector('#zfB400Box_cat-preset-interview .zf-ext-chip[data-b355-open]'); chip.click(); });
      await wait(600);
    }
    const t4a = await pA.evaluate(() => ({ opens: window.__opens }));
    ok('T4a cloud-chip-opens-url', t4pre.chip && t4a.opens.length >= 1 && String(t4a.opens[0][0]).indexOf('courseware/b400-iv.html') >= 0, JSON.stringify(t4a));
    const t4b0 = await pA.evaluate(() => {
      const chip = document.querySelector('#zfB400Box_cat-preset-interview .zf-ext-chip[data-ext-open]');
      if (!chip) return { chip: false };
      chip.scrollIntoView({ behavior: 'instant', block: 'center' });
      chip.click();
      return { chip: true };
    });
    await wait(800);
    const t4b = await pA.evaluate(() => ({
      detailOpen: !!document.getElementById('zfB262Detail') && document.getElementById('zfB262Detail').hidden !== true,
      opensAfter: window.__opens.length
    }));
    ok('T4b local-chip-opens-b262-detail', t4b0.chip && t4b.detailOpen === true, JSON.stringify(t4b));

    /* ---- T5 幂等：repaint 零重写 ---- */
    await pA.evaluate(() => { const d = document.getElementById('zfB262Detail'); if (d && !d.hidden) { const x = d.querySelector('[data-close],.zf-ext-del,#zfB262Close'); if (x) x.click(); else d.hidden = true; } });
    await nav('module');
    const t5a = await pA.evaluate(() => {
      const box = document.querySelector('#zfB400Box_cat-preset-study');
      const chip = box.querySelector('.zf-ext-chip');
      window.__b400chip = chip;
      const cnt = box.querySelector('.zf-b400-boxcount').textContent;
      window.ZF_B400.repaint();
      return { cnt: cnt };
    });
    await wait(700);
    const t5b = await pA.evaluate(() => {
      const box = document.querySelector('#zfB400Box_cat-preset-study');
      const chip = box.querySelector('.zf-ext-chip');
      return { sameNode: chip === window.__b400chip, cnt: box.querySelector('.zf-b400-boxcount').textContent, chips: box.querySelectorAll('.zf-ext-chip').length };
    });
    ok('T5 repaint-idempotent', t5a.cnt === '2 条' && t5b.sameNode === true && t5b.cnt === '2 条' && t5b.chips === 2, JSON.stringify({ t5a: t5a, t5b: t5b }));

    /* ---- T6 防自激 ---- */
    await pA.evaluate(() => {
      window.__mut = 0;
      window.__mo = new MutationObserver(ms => { window.__mut += ms.length; });
      window.__mo.observe(document.body, { childList: true, subtree: true, attributes: true });
      window.ZF_B400.repaint();
      window.ZF_B400.setup();
    });
    await wait(2000);
    const t6 = await pA.evaluate(() => {
      try { window.__mo.disconnect(); } catch (e) { }
      return { mut: window.__mut, tripped: window.ZF_B400.tripped() };
    });
    ok('T6a no-self-excitation-trip', t6.tripped === false, JSON.stringify(t6));
    ok('T6b mutation-rate-low', t6.mut < 100, 'mut/2s=' + t6.mut);
  } else {
    ['T1a sticky-head-with-title-cancel','T1b cancel-visible-at-scroll-bottom','T1c click-cancel-closes-panel','T2a entry-buttons-visible-when-closed','T2a2 panel-default-add-zero-tabs','T2b manage-btn-direct-opens-manage','T2c note-four-source-lines','T2d add-entry-restores-add-view','T2e cancel-stays-in-manage-view','T2f swap-link-to-add','T2f2 swap-link-to-manage','T3a interviews-box-2chips','T3b projects-box-1chip','T3c module-box-2chips','T3d uncat-not-on-pages','T3f boxes-coexist-with-overview','T4a cloud-chip-opens-url','T4b local-chip-opens-b262-detail','T5 repaint-idempotent','T6a no-self-excitation-trip','T6b mutation-rate-low'].forEach(function (n) {
      ok(n, false, '红控基线无 b400 模块（预期红）');
    });
  }
  await b.close();

  /* ================= profile C：未登录（零态恒写 + 无会话回归） ================= */
  const bC = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], protocolTimeout: 900000 });
  const pC = await bC.newPage(); await pC.setViewport({ width: 1440, height: 900 });
  const errsC = []; mkErrs(pC, errsC);
  await pC.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await ready(pC);
  await wait(1500);
  if (HAVE) {
    const t7 = await pC.evaluate(() => {
      if (!window.ZF_B400) return { probe: false };
      const boxes = window.ZF_B400.boxes();
      const empties = Array.from(document.querySelectorAll('.zf-b400-catbox .zf-b400-boxempty')).map(e => ({ hidden: e.hidden, text: e.textContent.slice(0, 18) }));
      return { probe: true, boxes: boxes, empties: empties, tripped: window.ZF_B400.tripped() };
    });
    ok('T7a unauthed-boxes-zero-state', t7.probe && t7.boxes.length === 3 && t7.boxes.every(x => x.present && x.count === '0 条' && x.chips === 0) && t7.empties.length === 3 && t7.empties.every(e => e.hidden === false), JSON.stringify(t7));
    ok('T7b unauthed-no-trip', t7.tripped === false, 'tripped=' + t7.tripped);
  } else {
    ok('T7a unauthed-boxes-zero-state', false, '红控基线无 b400 模块（预期红）');
    ok('T7b unauthed-no-trip', false, '红控基线无 b400 模块（预期红）');
  }
  ok('T7c unauthed-zero-js-errors', errsC.length === 0, errsC.join(' || ').slice(0, 300));
  await bC.close();

  /* ---- T8 零 JS 异常（两 profile 合计） ---- */
  ok('T8 zero-js-errors', errsA.length === 0, errsA.join(' || ').slice(0, 300));

  srv.close();
  console.log(out.join('\n'));
  console.log((fails ? 'SMOKE_B400_FAIL ' + fails : 'SMOKE_B400_PASS') + ' (' + out.length + ' checks)');
  process.exit(fails ? 1 : 0);
})();
