/* tools/smoke_b407.cjs — 批407 验收脚本（BUG-317 侧栏可达性门禁 + BUG-318 版块盒 chip title 口径）
   本地桩：HTTP 静态服 + RPC/会话桩 + /rest/v1/mount_links 表桩（与 smoke_b400 同基座）。

   夹具（页面前置播种，确定性）：
   - IndexedDB zf.mounts.v1 四条本地挂载（面试×2：一有说明/一无说明、项目、学习）
   - mount_links 三行云端条目（面试文件 / 项目文件 / 学习文件）

   T0【源码锚】mod-b400.js 内 BUG-318 修复锚（descOf / 「点开看详情」/ title 分支）；
      index.html 冻结（len=290394 / sha256 272fa844…——侧栏 CSS 全在 index.html 内联 <style>，
      批407 不动 index.html ⇒ ≤1080px 抽屉行为逐字未变）。
   T1【BUG-318】三版块盒 chip 全部带非空 title；本地 chip 按 b262 口径（有说明显说明、
      无说明显「点开看详情」）、云端 chip 按 b355 口径（类别 · 链接）；
      并与首页总览 #zfExtChips 同条目 title 逐字比对（“与总览同口径”的直接证据）。
   T2【BUG-317】侧栏可达性门禁（BUG-205 前置判据：先量计算样式 + 渲染高度 + 视口内盒 +
      elementFromPoint 命中，再真实坐标点击）：
      ≤1080px：#mobileMenu 可见可命中 → 真实点击 → body.sidebar-open → nav-item 左边界进入视口
      → 真实点击遮罩 → 抽屉关闭；>1080px：侧栏 position 非 fixed 且 nav-item 直接在视口内。
      另断言：无 localStorage 持久化折叠键、初始 body 无 sidebar-open ⇒ 非持久化折叠态。
   T3【零 JS 异常】零 pageerror / 零 console.error（资源 400 探针不计）。

   跑法：node tools/smoke_b407.cjs（SMOKE_DIST 默认 .. 即仓库根）
       红控 SMOKE_DIST=<修复前基线目录>：T0/T1 红字面复现（BUG-318 修前无 title），T2 全绿
       （证明批407 未改侧栏布局，BUG-317 结论与修复前一致）。 */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
let resolveChrome = null;
try { resolveChrome = require('../tests/smoke/chrome_path.cjs').resolveChrome; } catch (e) { }
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let MB400 = '', INDEX = null, MANIFEST = '';
try { MB400 = fs.readFileSync(path.join(DIST, 'app', 'mod-b400.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
try { MANIFEST = fs.readFileSync(path.join(DIST, 'app', 'mod-manifest-b388.json'), 'utf8'); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9870 + Math.floor(Math.random() * 90)));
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
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { items: [], zeroUse: 0, items: [] },
  fn_module_impact: { nodes: 2, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 1, active: 1, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [] }
};
function pick(view) {
  if (view === 'v_nodes') return [
    { id: 'n4070000-0000-4000-8000-0000000000n1', module_id: 'm4070000-0000-4000-8000-0000000000m1', parent_id: null, number: '1', title: '冒烟节点', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: 'm4070000-0000-4000-8000-0000000000m1', name: '冒烟模块', intro: 'x', node_count: 1, block_count: 0, done_count: 1, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: 'n4070000-0000-4000-8000-0000000000n1', node_role: '普通', rev: 1 }];
  return [];
}

/* ---- mount_links 表桩（同 b355/b359/b400 基座） ---- */
function rowFull(r) {
  return Object.assign({ user_id: 'u1', sort: 0, description: '', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, r);
}
const DB = { rows: [
  rowFull({ id: 'ml-b407-1-0000-4000-8000-00000000000a', name: '批407云端-面试', url: 'courseware/b407-iv.html', category: '面试文件' }),
  rowFull({ id: 'ml-b407-2-0000-4000-8000-00000000000a', name: '批407云端-项目', url: 'courseware/b407-pj.html', category: '项目文件' }),
  rowFull({ id: 'ml-b407-3-0000-4000-8000-00000000000a', name: '六西格玛 · 第一章', url: 'six-sigma-ch1.html', category: '学习文件' })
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
      const out = arr.map(x => { const row = rowFull(Object.assign({}, x, { id: 'ml-b407-n-0000-4000-8000-00000000000a' })); DB.rows.push(row); return row; });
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
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 400) : ''); out.push(line); console.log(line); if (!c) fails++; };

async function ready(p) {
  try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 30000 }); } catch (e) { }
  try { await p.waitForFunction(() => window.ZF_B400 && window.ZF_B400.version === 'b400', { timeout: 15000 }); } catch (e) { }
  try { await p.waitForFunction(() => !document.body.classList.contains('zf-locked'), { timeout: 20000 }); } catch (e) { }
  await wait(800);
}
function mkErrs(p, errs) {
  p.on('pageerror', e => errs.push('pageerror:' + e.message));
  p.on('console', m2 => { if (m2.type() === 'error' && m2.text().indexOf('Failed to load resource') < 0) errs.push('console:' + m2.text()); });
}
function seedSession() {
  localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, email: 'a@b.c' }));
}
/* IDB 播种四条本地挂载：面试×2（一有说明/一无说明）、项目、学习 */
function seedIdb() {
  return (async () => {
    const db = await new Promise((res, rej) => { const rq = indexedDB.open('zf.mounts.v1', 1); rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
    await new Promise((res, rej) => {
      const tx = db.transaction(['meta', 'blobs'], 'readwrite');
      const blob = new Blob(['<html><body>b407</body></html>'], { type: 'text/html' });
      const rows = [
        { id: 'b407loc-iv-desc', name: '批407本地-面试-有说明', size: 100, at: Date.now(), mime: 'text/html', cat: 'cat-preset-interview', desc: '批407 自测说明（面试）' },
        { id: 'b407loc-iv-nodesc', name: '批407本地-面试-无说明', size: 100, at: Date.now(), mime: 'text/html', cat: 'cat-preset-interview' },
        { id: 'b407loc-pj', name: '批407本地-项目', size: 100, at: Date.now(), mime: 'text/html', cat: 'cat-preset-project', desc: '批407 自测说明（项目）' },
        { id: 'b407loc-study', name: '批407本地-学习', size: 100, at: Date.now(), mime: 'text/html', cat: 'cat-preset-study' }
      ];
      rows.forEach(r => { tx.objectStore('meta').put(r); tx.objectStore('blobs').put(blob, r.id); });
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
  })();
}
/* 版块盒 chip 快照（带 title） */
function boxChips(catId) {
  const box = document.querySelector('#zfB400Box_' + catId);
  if (!box) return null;
  return Array.from(box.querySelectorAll('.zf-b400-boxchips .zf-ext-chip')).map(c => ({
    id: c.getAttribute('data-ext-open') || c.getAttribute('data-b355-open') || c.getAttribute('data-b368-open'),
    local: !!c.getAttribute('data-ext-open'),
    cloud: !!c.getAttribute('data-b355-open') || !!c.getAttribute('data-b368-open'),
    title: c.getAttribute('title'),
    titleProp: c.title
  }));
}
function overviewChips() {
  return Array.from(document.querySelectorAll('#zfExtChips .zf-ext-chip')).map(c => ({
    id: c.getAttribute('data-ext-open') || c.getAttribute('data-b355-open') || c.getAttribute('data-b368-open'),
    local: !!c.getAttribute('data-ext-open'),
    cloud: !!c.getAttribute('data-b355-open') || !!c.getAttribute('data-b368-open'),
    title: c.getAttribute('title')
  }));
}

/* ---- BUG-205 前置判据 + 真实坐标点击 ---- */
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
      w: r.width, h: r.height, offH: el.offsetHeight, offW: el.offsetWidth,
      inVp: cx >= 0 && cy >= 0 && cx <= innerWidth && cy <= innerHeight,
      hitSelf: !!(hit && (hit === el || el.contains(hit))),
      x: cx, y: cy
    };
  }, sel);
  if (!pre.found || pre.display === 'none' || pre.visibility === 'hidden' || pre.offH <= 0 || !pre.inVp || !pre.hitSelf) {
    return { clicked: false, pre: pre, tag: tag };
  }
  await p.mouse.click(pre.x, pre.y);
  return { clicked: true, pre: pre, tag: tag };
}
/* 侧栏快照：计算样式 + 渲染高度 + 视口内盒（BUG-317 判据） */
function sidebarSnap() {
  const sb = document.querySelector('#sidebar');
  const ni = document.querySelector('#sidebar .nav-item') || document.querySelector('#sidebar .nav-item');
  const mm = document.querySelector('#mobileMenu');
  const bd = document.querySelector('#mobileBackdrop');
  const cs = sb ? getComputedStyle(sb) : null;
  const cm = mm ? getComputedStyle(mm) : null;
  const cb = bd ? getComputedStyle(bd) : null;
  const rect = e => { if (!e) return null; const r = e.getBoundingClientRect(); return { left: +r.left.toFixed(2), right: +r.right.toFixed(2), top: +r.top.toFixed(2), bottom: +r.bottom.toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2) }; };
  const menuRect = mm ? mm.getBoundingClientRect() : null;
  let menuHit = null;
  if (menuRect && menuRect.width > 0 && menuRect.height > 0) {
    const cx = menuRect.left + menuRect.width / 2, cy = menuRect.top + menuRect.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    menuHit = { cx: cx, cy: cy, self: !!(hit && (hit === mm || mm.contains(hit))), tag: hit ? (hit.tagName + (hit.id ? '#' + hit.id : '')) : null };
  }
  let navHit = null;
  if (ni) {
    const r = ni.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      const cx = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1), cy = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1);
      const hit = document.elementFromPoint(cx, cy);
      navHit = { self: !!(hit && (hit === ni || ni.contains(hit))), tag: hit ? (hit.tagName + (hit.id ? '#' + hit.id : '') + (hit.className ? '.' + String(hit.className).split(' ')[0] : '')) : null };
    }
  }
  /* 侧栏可达性判据：逐个 nav-item 做命中测试——首个 nav-item 可能被工作区切换按钮覆盖
     （侧栏顶部 workspace-switch 浮层），单点判据会误判；取“至少一个 nav-item 可命中”。 */
  let navAny = null;
  Array.prototype.slice.call(document.querySelectorAll('#sidebar .nav-item')).forEach(function (el) {
    if (navAny) return;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const cx = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1), cy = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1);
    const hit = document.elementFromPoint(cx, cy);
    if (hit && (hit === el || el.contains(hit))) navAny = { self: true, tag: hit.tagName + (hit.id ? '#' + hit.id : '') + '.' + String(el.className).split(' ')[0] };
  });
  const lsKeys = [];
  try { for (var i = 0; i < localStorage.length; i++) lsKeys.push(localStorage.key(i)); } catch (e) { }
  return {
    bodyClass: document.body.className,
    locked: document.body.classList.contains('zf-locked'),
    sidebar: cs ? { position: cs.position, transform: cs.transform, display: cs.display, width: cs.width } : null,
    sidebarRect: rect(sb),
    navRect: rect(ni),
    navHit: navHit,
    navAny: navAny,
    menu: cm ? { display: cm.display, visibility: cm.visibility, opacity: cm.opacity, offsetH: mm.offsetHeight, offsetW: mm.offsetWidth, rect: rect(mm) } : null,
    menuHit: menuHit,
    backdrop: cb ? { display: cb.display, zIndex: cb.zIndex, rect: rect(bd) } : null,
    lsKeys: lsKeys
  };
}

(async () => {
  await new Promise(r => srv.listen(PORT, r));
  const CHROME = resolveChrome ? resolveChrome() : '/usr/bin/chromium-browser';
  const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], protocolTimeout: 900000 });

  /* ---- T0 源码锚 ---- */
  ok('T0a src-mod-b400-core-anchors', !!MB400 && MB400.indexOf('zfB400Head') >= 0 && MB400.indexOf('data-b400-tab') >= 0 && MB400.indexOf('CAT2PAGE') >= 0 && MB400.indexOf('ZF_B400') >= 0 && MB400.indexOf('zfB400Box_') >= 0, 'mod-b400.js 缺核心锚');
  ok('T0b src-bug318-desc-anchor', !!MB400 && MB400.indexOf('function descOf(') >= 0 && MB400.indexOf('点开看详情') >= 0 && MB400.indexOf("entry.desc ? entry.desc : '点开看详情'") >= 0, 'mod-b400.js 缺 BUG-318 title 口径锚（修前无）');
  ok('T0c src-manifest-has-b400', MANIFEST.indexOf('"app/mod-b400.js"') >= 0, 'mod-manifest-b388.json 未收 app/mod-b400.js');
  ok('T0d index-frozen-sidebar-css', INDEX && INDEX.length === 290394 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('272fa844') === 0,
    INDEX ? ('len=' + INDEX.length + ' sha=' + crypto.createHash('sha256').update(INDEX).digest('hex').slice(0, 12)) : 'no index');

  /* ================= profile A：登录态 ================= */
  const pA = await b.newPage();
  const errsA = []; mkErrs(pA, errsA);
  await pA.setViewport({ width: 1440, height: 800 });
  await pA.evaluateOnNewDocument(seedSession);
  await pA.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await ready(pA);
  await pA.evaluate(seedIdb);
  await pA.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
  await ready(pA);
  try { await pA.waitForFunction(() => window.ZF_B355 && window.ZF_B355.loaded && window.ZF_B355.loaded(), { timeout: 10000 }); } catch (e) { }
  try { await pA.waitForFunction(() => !!document.querySelector('#zfB400Box_cat-preset-interview'), { timeout: 10000 }); } catch (e) { }
  await wait(1200);

  /* ---- T1 BUG-318：版块盒 chip title 与总览同口径 ---- */
  const t1 = await pA.evaluate(() => {
    const grab = f => { try { return f(); } catch (e) { return { err: String(e && e.message || e) }; } };
    return grab(() => ({
      iv: window.__b407box ? null : (function () {
        const boxes = {};
        ['cat-preset-interview', 'cat-preset-project', 'cat-preset-study'].forEach(c => {
          const box = document.querySelector('#zfB400Box_' + c);
          boxes[c] = box ? {
            present: true,
            count: box.querySelector('.zf-b400-boxcount') ? box.querySelector('.zf-b400-boxcount').textContent : null,
            chips: Array.from(box.querySelectorAll('.zf-b400-boxchips .zf-ext-chip')).map(c => ({
              id: c.getAttribute('data-ext-open') || c.getAttribute('data-b355-open') || c.getAttribute('data-b368-open'),
              local: !!c.getAttribute('data-ext-open'),
              cloud: !!c.getAttribute('data-b355-open') || !!c.getAttribute('data-b368-open'),
              title: c.getAttribute('title')
            }))
          } : { present: false };
        });
        return boxes;
      })(),
      overview: Array.from(document.querySelectorAll('#zfExtChips .zf-ext-chip')).map(c => ({
        id: c.getAttribute('data-ext-open') || c.getAttribute('data-b355-open') || c.getAttribute('data-b368-open'),
        local: !!c.getAttribute('data-ext-open'),
        cloud: !!c.getAttribute('data-b355-open') || !!c.getAttribute('data-b368-open'),
        title: c.getAttribute('title')
      }))
    }));
  });
  const boxes = t1.iv || {};
  const ivChips = (boxes['cat-preset-interview'] && boxes['cat-preset-interview'].chips) || [];
  const pjChips = (boxes['cat-preset-project'] && boxes['cat-preset-project'].chips) || [];
  const stChips = (boxes['cat-preset-study'] && boxes['cat-preset-study'].chips) || [];

  ok('T1a three-boxes-present', !!boxes['cat-preset-interview'] && !!boxes['cat-preset-project'] && !!boxes['cat-preset-study']
    && boxes['cat-preset-interview'].present && boxes['cat-preset-project'].present && boxes['cat-preset-study'].present, JSON.stringify(Object.keys(boxes)));
  const allBoxChips = ivChips.concat(pjChips, stChips);
  ok('T1b all-box-chips-have-title', allBoxChips.length > 0 && allBoxChips.every(c => typeof c.title === 'string' && c.title.trim().length > 0),
    JSON.stringify(allBoxChips.map(c => ({ id: c.id, title: c.title }))));
  const byId = (arr, id) => (arr || []).filter(c => c.id === id)[0] || null;
  const ivDesc = byId(ivChips, 'b407loc-iv-desc');
  const ivNoDesc = byId(ivChips, 'b407loc-iv-nodesc');
  ok('T1c local-with-desc-title', !!ivDesc && ivDesc.title === '批407 自测说明（面试）', JSON.stringify(ivDesc));
  ok('T1d local-without-desc-title', !!ivNoDesc && ivNoDesc.title === '点开看详情', JSON.stringify(ivNoDesc));
  const ivCloud = ivChips.filter(c => c.cloud)[0] || null;
  ok('T1e cloud-title-category-url', !!ivCloud && ivCloud.title === '面试文件 · courseware/b407-iv.html', JSON.stringify(ivCloud));
  /* 同口径交叉：总览 chip 与版块盒 chip 同条目 title 逐字相同 */
  const ov = t1.overview || [];
  const cross = [];
  allBoxChips.forEach(c => {
    const o = byId(ov, c.id);
    cross.push({ id: c.id, box: c.title, ov: o ? o.title : null, same: !!o && o.title === c.title });
  });
  const crossLocal = cross.filter(c => ov.some(o => o.id === c.id && o.local));
  const crossCloud = cross.filter(c => ov.some(o => o.id === c.id && o.cloud));
  ok('T1f parity-with-overview-local', crossLocal.length > 0 && crossLocal.every(c => c.same), JSON.stringify(crossLocal));
  ok('T1g parity-with-overview-cloud', crossCloud.length > 0 && crossCloud.every(c => c.same), JSON.stringify(crossCloud));
  const studyChip = stChips.filter(c => c.local)[0] || null;
  ok('T1h study-box-local-title', !!studyChip && studyChip.title === '点开看详情', JSON.stringify(studyChip));

  /* ---- T2 BUG-317：侧栏可达性门禁（多宽度） ---- */
  const WIDTHS = [1440, 1180, 1081, 1080, 1000, 961, 960, 900, 320];
  const snap = {};
  for (const W of WIDTHS) {
    await pA.setViewport({ width: W, height: 800 });
    await wait(350);
    const s0 = await pA.evaluate(sidebarSnap);
    snap[W] = { before: s0 };
    if (W <= 1080) {
      /* 抽屉带：入口必须可见可命中 → 真实点击 → 侧栏进入视口 → 点遮罩关闭 */
      const cl = await realClick(pA, '#mobileMenu', 'menu@' + W);
      await wait(420);
      const s1 = await pA.evaluate(sidebarSnap);
      const bdClick = await pA.evaluate(() => {
        const bd = document.querySelector('#mobileBackdrop');
        if (!bd) return { found: false };
        const cs = getComputedStyle(bd);
        const r = bd.getBoundingClientRect();
        const x = Math.min(innerWidth - 8, Math.max(r.left + r.width - 8, 8));
        const y = Math.max(r.top + 8, 8);
        const hit = document.elementFromPoint(x, y);
        return { found: true, display: cs.display, x: x, y: y, hitIsBackdrop: !!(hit && (hit === bd || bd.contains(hit))), tag: hit ? hit.tagName + (hit.id ? '#' + hit.id : '') : null };
      });
      if (bdClick.found && bdClick.display !== 'none' && bdClick.hitIsBackdrop) { await pA.mouse.click(bdClick.x, bdClick.y); }
      await wait(420);
      const s2 = await pA.evaluate(sidebarSnap);
      snap[W].after = s1; snap[W].closed = s2; snap[W].bdClick = bdClick;
      ok('T2-menu-visible-' + W, !!s0.menu && s0.menu.display !== 'none' && s0.menu.visibility !== 'hidden' && s0.menu.offsetH > 0 && !!s0.menuHit && s0.menuHit.self,
        JSON.stringify({ menu: s0.menu, hit: s0.menuHit }));
      ok('T2-menu-click-opens-' + W, cl.clicked && /sidebar-open/.test(s1.bodyClass || '') && !!s1.navRect && s1.navRect.left >= 0,
        JSON.stringify({ clicked: cl.clicked, pre: cl.pre, bodyClass: s1.bodyClass, navRect: s1.navRect }));
      ok('T2-backdrop-click-closes-' + W, !/sidebar-open/.test(s2.bodyClass || '') && !!s2.navRect && s2.navRect.left < 0,
        JSON.stringify({ bd: bdClick, bodyClass: s2.bodyClass, navRect: s2.navRect }));
    } else {
      const s1 = await pA.evaluate(sidebarSnap);
      snap[W].after = s1;
      ok('T2-static-sidebar-' + W, !!s0.sidebar && s0.sidebar.position !== 'fixed' && !!s0.navRect && s0.navRect.left >= 0 && !!s0.navAny && s0.navAny.self,
        JSON.stringify({ sidebar: s0.sidebar, navRect: s0.navRect, navAny: s0.navAny, navHit: s0.navHit }));
      ok('T2-menu-hidden-' + W, !!s0.menu && s0.menu.display === 'none', JSON.stringify(s0.menu));
    }
    ok('T2-no-persisted-collapse-' + W, !/sidebar-open/.test(s0.bodyClass || '') && (s0.lsKeys || []).filter(k => /sidebar|drawer|collapse|nav-open/i.test(String(k))).length === 0,
      JSON.stringify({ bodyClass: s0.bodyClass, lsKeys: s0.lsKeys }));
  }
  /* 961–1180 区间专项（缺陷任务书点名的区间）：侧栏可达 */
  const band = [1180, 1000, 961].map(W => {
    const s = snap[W];
    const reachable = (W > 1080) ? (!!s.before.navRect && s.before.navRect.left >= 0)
      : (!!s.after && /sidebar-open/.test(s.after.bodyClass || '') && !!s.after.navRect && s.after.navRect.left >= 0);
    return { w: W, before: s.before.navRect, after: s.after ? s.after.navRect : null, reachable: reachable };
  });
  ok('T2-band-961-1180-reachable', band.every(x => x.reachable), JSON.stringify(band));

  /* ---- T3 零 JS 异常 ---- */
  ok('T3a zero-pageerror', errsA.filter(e => e.indexOf('pageerror:') === 0).length === 0, JSON.stringify(errsA.filter(e => e.indexOf('pageerror:') === 0)));
  ok('T3b zero-console-error', errsA.filter(e => e.indexOf('console:') === 0).length === 0, JSON.stringify(errsA.filter(e => e.indexOf('console:') === 0)));

  console.log('\n=== summary ===');
  console.log('total=' + out.length + ' pass=' + out.filter(x => x.indexOf('PASS ') === 0).length + ' fail=' + fails);
  await b.close();
  srv.close();
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('SMOKE_B407_CRASH', e && e.stack || e); process.exit(2); });
