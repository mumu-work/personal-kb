/* 批次三五九冒烟：挂载条目分类/描述体验三件修（内置条目可编辑 + 描述可编辑 + 总览按大类分组）
   本地桩：HTTP 静态服 + RPC/会话桩 + /rest/v1/mount_links 表桩（与 smoke_b355.cjs 同基座；
   「跨浏览器」由第二个/第三个浏览器实例（独立 profile）回读同一桩库承载）。

   T0【源码锚】app.js 注册 'b359' + ZF_B359_HIDE_BUILTIN/extRows 开关 + ZF_EXT_PAINT 导出；
      mod-b359.js 锚（six-sigma-ch1.html / zf.b359.v1 / zf-b359-group）；mod-b272.js 锚（zfB272EdDesc）；
      index.html 冻结基线未动
   T1【验收1·内置收编播种】登录空桩库 → b359 自动 POST 播种 {name:六西格玛 · 第一章,
      url:six-sigma-ch1.html, category:学习文件}；硬编码内置项从 chips/资料架/面板整体消失
      （DOM 零残留）、计数无「内置」段、zf.b359.v1.seeded 置位
   T2【验收1·收编后可编辑】播种行按普通云端条目走 b355 编辑弹窗：改名+加描述+改大类（→项目文件）
      → PATCH 收到三字段、面板行移组
   T3【验收1/③·本地挂载并存+即时分组】本地文件挂载（b272 链路不回退）→ 总览 chip 即时落入
      「面试文件」分组（.zf-b359-group 壳 + 大类小标题）
   T4【验收2·描述编辑】URL 挂载条目开详情层：#zfB272EdWrap 含 #zfB272EdDesc 且回填挂载时描述；
      改描述+改大类保存 → 重载页面重开详情，描述与分组均保留（IndexedDB 持久）
   T5【验收3·总览分组口径】#zfExtChips 与 #zfExtShelfList 的 chips 全部按大类分组：
      组序=本地 cats 顺序（面试文件→项目文件→学习文件），空组不渲染，无游离 chip
   T6【验收3·改类即时重分组】详情层把 URL 挂载条目从项目文件改回面试文件 → 总览 chip 即时移组
   T7【验收1·跨浏览器】第二个浏览器实例（独立 profile）登录同账号：播种行经 REST 回读可见、
      内置项同样隐藏、总览按大类分组；未登录第三实例：硬编码内置项回归兜底显示、不重复播种
   T8【两侧不变量】全程零 JS 异常（三个浏览器实例合计）

   跑法：node tools/smoke_b359.cjs（SMOKE_DIST 默认 .. 即仓库根）
       红控 SMOKE_DIST=<修复前基线目录>：T0 静态锚红字面复现，交互用例（HAVE 门控）逐条记预期红。 */
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let APPJS = '', MB359 = '', MB272 = '', MB355 = '', INDEX = null;
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { MB359 = fs.readFileSync(path.join(DIST, 'app', 'mod-b359.js'), 'utf8'); } catch (e) { }
try { MB272 = fs.readFileSync(path.join(DIST, 'app', 'mod-b272.js'), 'utf8'); } catch (e) { }
try { MB355 = fs.readFileSync(path.join(DIST, 'app', 'mod-b355.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9950 + Math.floor(Math.random() * 100)));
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
    { id: 'n3590000-0000-4000-8000-0000000000n1', module_id: 'm3590000-0000-4000-8000-0000000000m1', parent_id: null, number: '1', title: '冒烟节点', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: 'm3590000-0000-4000-8000-0000000000m1', name: '冒烟模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: 'n3590000-0000-4000-8000-0000000000n1', node_role: '普通', rev: 1 }];
  return [];
}

/* ---- mount_links 表桩（与 smoke_b355 同基座） ---- */
const DB = { rows: [] };
const posts = [], patches = [], deletes = [];
let rowSeq = 0;
function rowFull(r) {
  return Object.assign({ user_id: 'u1', sort: 0, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, r);
}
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
      const out = arr.map(x => {
        const row = rowFull(Object.assign({}, x, { id: 'ml359-' + (++rowSeq) + '-0000-4000-8000-00000000000a' }));
        DB.rows.push(row); return row;
      });
      posts.push({ body: arr[0] });
      return J(out);
    }
    if (req.method === 'PATCH') {
      const id = idm ? decodeURIComponent(idm[1]) : '';
      const p = b ? JSON.parse(b) : {};
      patches.push({ id: id, body: p });
      const out = [];
      DB.rows.forEach((row, i) => { if (row.id === id) { DB.rows[i] = Object.assign({}, row, p, { updated_at: new Date().toISOString() }); out.push(DB.rows[i]); } });
      return J(out);
    }
    if (req.method === 'DELETE') {
      const id = idm ? decodeURIComponent(idm[1]) : '';
      deletes.push({ id: id });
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
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };
let fails = 0;

async function openPanel(p) {
  await p.evaluate(() => { const b = document.querySelector('#zfExtOpenPanel'); if (b) b.click(); });
  await wait(700);
}
async function ready(p) {
  try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
  try { await p.waitForFunction(() => window.ZF_B359 && window.ZF_B359.version === 'b359', { timeout: 8000 }); } catch (e) { }
  await wait(1200);
}
function mkErrs(p, errs) {
  p.on('pageerror', e => errs.push('pageerror:' + e.message));
  p.on('console', m2 => { if (m2.type() === 'error' && m2.text().indexOf('Failed to load resource') < 0) errs.push('console:' + m2.text()); });
}
function groupSnap() {
  const gs = Array.from(document.querySelectorAll('#zfExtRows .zf-b272-group'));
  return {
    count: document.querySelector('#zfExtCount') ? document.querySelector('#zfExtCount').textContent : null,
    groups: gs.map(g => {
      const h = g.querySelector('.zf-b272-ghead');
      const body = g.querySelector('.zf-b272-gbody');
      return {
        cat: g.getAttribute('data-cat'),
        adhoc: g.getAttribute('data-b355-adhoc'),
        name: h && h.querySelector('strong') ? h.querySelector('strong').textContent : null,
        cnt: h && h.querySelector('small') ? h.querySelector('small').textContent : null,
        collapsed: body ? body.hidden : null,
        rows: Array.from(g.querySelectorAll('.zf-ext-row .zf-ext-rowcopy strong')).map(s => s.childNodes[0] ? s.childNodes[0].textContent : s.textContent),
        cloud: Array.from(g.querySelectorAll('.zf-ext-row[data-b355="1"] .zf-ext-rowcopy strong')).map(s => s.childNodes[0] ? s.childNodes[0].textContent : s.textContent)
      };
    })
  };
}
/* 总览分组快照：chips 按大类收拢进 .zf-b359-group */
function ovSnap() {
  function box(sel) {
    const b = document.querySelector(sel);
    if (!b) return null;
    const chips = Array.from(b.querySelectorAll('.zf-ext-chip'));
    const loose = Array.from(b.children).filter(c => c.classList && c.classList.contains('zf-ext-chip')).length;
    const groups = Array.from(b.querySelectorAll('.zf-b359-group')).map(g => ({
      cat: g.getAttribute('data-b359-cat') || '',
      head: g.querySelector('.zf-b359-ghead') ? g.querySelector('.zf-b359-ghead').textContent : null,
      headH: g.querySelector('.zf-b359-ghead') ? g.querySelector('.zf-b359-ghead').getBoundingClientRect().height : 0,
      chips: Array.from(g.querySelectorAll('.zf-ext-chip')).map(c => { const sp = c.querySelector('span:last-child'); return (sp ? sp.textContent : c.textContent).trim(); }) /* 批368：徽标插在名字 span 前，文本取名字 span（b355 同款锚） */
    }));
    return { total: chips.length, loose: loose, groups: groups };
  }
  return { chips: box('#zfExtChips'), shelf: box('#zfExtShelfList') };
}
/* chip → 所在分组大类名（总览定位口径） */
function chipCat(sel, name) {
  const b = document.querySelector(sel);
  if (!b) return null;
  const chips = Array.from(b.querySelectorAll('.zf-ext-chip'));
  for (const c of chips) {
    const sp = c.querySelector('span:last-child');
    if (sp && sp.textContent === name) {
      const g = c.closest('.zf-b359-group');
      return g ? (g.getAttribute('data-b359-cat') || '') : '(loose)';
    }
  }
  return '(none)';
}

(async () => {
  const fx = path.join(os.tmpdir(), 'smoke_b359_page.html');
  fs.writeFileSync(fx, '<!DOCTYPE html><html><head><meta charset="utf-8"><title>b359</title></head><body><h1>批次三五九冒烟页面</h1><p>挂载条目体验三件修</p></body></html>', 'utf8');

  await new Promise(r => srv.listen(PORT, r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], protocolTimeout: 900000 });

  /* ---- T0 源码锚 ---- */
  ok('T0a src-appjs-register-b359', APPJS.indexOf("'b359'") >= 0, 'app.js ZF_MOD_FILES 缺 b359 注册行');
  ok('T0b src-appjs-hide-flag', APPJS.indexOf('ZF_B359_HIDE_BUILTIN') >= 0 && APPJS.indexOf('window.ZF_EXT_PAINT = extPaint') >= 0, 'app.js 缺内置隐藏开关/extPaint 导出');
  ok('T0c src-mod-b359-anchors', !!MB359 && MB359.indexOf('six-sigma-ch1.html') >= 0 && MB359.indexOf('zf.b359.v1') >= 0 && MB359.indexOf('zf-b359-group') >= 0 && MB359.indexOf('ZF_B359_HIDE_BUILTIN') >= 0, 'mod-b359.js 缺核心锚');
  ok('T0d src-mod-b272-desc-field', !!MB272 && MB272.indexOf('zfB272EdDesc') >= 0, 'mod-b272.js 缺 #zfB272EdDesc 描述字段');
  ok('T0e src-mod-b355-loaded-probe', !!MB355 && MB355.indexOf('loaded: function () { return S.rows !== null; }') >= 0, 'mod-b355.js 缺 loaded 探针');
  ok('T0f index-frozen', INDEX && INDEX.length === 288997 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('974e4187') === 0 /* 批368-续：基线追认批370(a932d24) 合法改动 */, INDEX ? 'len=' + INDEX.length : 'no index');
  const HAVE = !!MB359 && APPJS.indexOf("'b359'") >= 0 && !!MB272 && MB272.indexOf('zfB272EdDesc') >= 0;

  /* ================= profile A：播种 + 收编编辑 + 描述编辑 + 分组 ================= */
  const pA = await b.newPage(); await pA.setViewport({ width: 1440, height: 900 });
  const errsA = []; mkErrs(pA, errsA);
  await pA.evaluateOnNewDocument(() => {
    localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
  });
  await pA.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'networkidle2', timeout: 30000 });
  await ready(pA);
  /* 播种评估链（init→600ms 重试→POST→reload）留足窗口 */
  await wait(3500);

  if (HAVE) {
    /* ---- T1 内置收编播种（验收1） ---- */
    const seedPost = posts.find(p => p.body && p.body.url === 'six-sigma-ch1.html');
    ok('T1a seed-auto-posted', !!seedPost && seedPost.body.name === '六西格玛 · 第一章' && seedPost.body.category === '学习文件', JSON.stringify(posts.map(p => p.body && p.body.name)));
    const t1 = await pA.evaluate(() => ({
      hidden: window.ZF_B359 ? window.ZF_B359.hidden() : null,
      seeded: window.ZF_B359 ? window.ZF_B359.seeded() : null,
      builtinChip: !!document.querySelector('#zfExtChips [data-ext-open="builtin:six-sigma-ch1"]'),
      builtinShelf: !!document.querySelector('#zfExtShelfList [data-ext-open="builtin:six-sigma-ch1"]'),
      builtinRow: !!document.querySelector('#zfExtRows [data-ext-open="builtin:six-sigma-ch1"]'),
      count: document.querySelector('#zfExtCount') ? document.querySelector('#zfExtCount').textContent : null
    }));
    ok('T1b builtin-hidden-dom-zero', t1.hidden === true && !t1.builtinChip && !t1.builtinShelf && !t1.builtinRow, JSON.stringify(t1));
    ok('T1c seed-flag-set', t1.seeded === true, 'seeded=' + t1.seeded);
    ok('T1d count-no-builtin-seg', !/内置/.test(t1.count || ''), 'count=' + t1.count);

    /* ---- T2 收编后可编辑（验收1·经 b355 编辑弹窗） ---- */
    await openPanel(pA); await wait(600);
    let t2s = await pA.evaluate(groupSnap);
    const gStudy = t2s.groups.filter(g => g.cat === 'cat-preset-study')[0];
    ok('T2a seed-row-in-study-group', !!gStudy && gStudy.cloud.indexOf('六西格玛 · 第一章') >= 0, JSON.stringify(t2s.groups.map(g => ({ cat: g.cat, cloud: g.cloud }))));
    await pA.evaluate(() => {
      const g = document.querySelector('.zf-b272-group[data-cat="cat-preset-study"]');
      const btn = g ? g.querySelector('.zf-ext-row[data-b355="1"] [data-b355-edit]') : null;
      if (btn) btn.click();
    });
    await wait(900);
    const t2a = await pA.evaluate(() => ({
      open: !!document.getElementById('zfB355Edit') && document.getElementById('zfB355Edit').hidden !== true,
      name: (document.querySelector('#zfB355EdName') || {}).value || null,
      url: (document.querySelector('#zfB355EdUrl') || {}).value || null,
      desc: (document.querySelector('#zfB355EdDesc') || {}).value || null,
      cat: (document.querySelector('#zfB355EdCat') || {}).value || null
    }));
    ok('T2b edit-modal-prefilled', t2a.open && t2a.name === '六西格玛 · 第一章' && t2a.url === 'six-sigma-ch1.html' && t2a.cat === '学习文件', JSON.stringify(t2a));
    await pA.evaluate(() => {
      document.querySelector('#zfB355EdName').value = '六西格玛 · 第一章（绪）';
      document.querySelector('#zfB355EdDesc').value = '六西格玛入门：第一章绪论与基本框架';
      document.querySelector('#zfB355EdCat').value = '项目文件';
    });
    /* 批368：种子行转私有后编辑弹窗由 b368 装饰（b355 保存钮隐藏、b368 保存钮接管，PATCH 同为三字段）；
       无 b368 的基线树回落原生钮 */
    await pA.waitForFunction(() => !!document.querySelector('#zfB355Edit #zfB368EdSave'), { timeout: 3000 }).catch(() => {});
    await pA.evaluate(() => { const b = document.querySelector('#zfB368EdSave') || document.querySelector('#zfB355EdSave'); if (b) b.click(); });
    await wait(1400);
    const t2c = await pA.evaluate(groupSnap);
    const gProj = t2c.groups.filter(g => g.cat === 'cat-preset-project')[0];
    ok('T2c patch-rename-desc-cat', patches.length >= 1 && patches[patches.length - 1].body.name === '六西格玛 · 第一章（绪）' && patches[patches.length - 1].body.description === '六西格玛入门：第一章绪论与基本框架' && patches[patches.length - 1].body.category === '项目文件', JSON.stringify(patches));
    ok('T2d seed-row-moved-to-project', !!gProj && gProj.cloud.indexOf('六西格玛 · 第一章（绪）') >= 0, JSON.stringify(t2c.groups.map(g => ({ cat: g.cat, cloud: g.cloud }))));

    /* ---- T3 本地文件挂载（b272 链路不回退）+ 总览即时分组 ---- */
    const fileInput = await pA.$('#zfExtFile');
    await fileInput.uploadFile(fx);
    await wait(700);
    await pA.evaluate(() => {
      const n = document.querySelector('#zfExtName'); if (n) n.value = '批359本地挂载A';
      const s = document.querySelector('#zfExtCatSel'); if (s) s.value = 'cat-preset-interview';
    });
    await pA.click('#zfExtDo');
    await wait(1800);
    t2s = await pA.evaluate(groupSnap);
    const gIv = t2s.groups.filter(g => g.cat === 'cat-preset-interview')[0];
    ok('T3a local-mount-in-panel', !!gIv && gIv.rows.indexOf('批359本地挂载A') >= 0, JSON.stringify(t2s.groups.map(g => ({ cat: g.cat, rows: g.rows }))));
    const t3 = await pA.evaluate(chipCat, '#zfExtChips', '批359本地挂载A');
    ok('T3b local-chip-grouped-interview', t3 === '面试文件', 'chipCat=' + t3);

    /* ---- T4 描述编辑（验收2·URL 挂载条目） ---- */
    await pA.evaluate(() => {
      document.querySelector('#zfB272Url').value = 'courseware/b359.html';
      document.querySelector('#zfB272UrlName').value = '批359链接挂载A';
      document.querySelector('#zfB272UrlDesc').value = '批359初始说明';
      document.querySelector('#zfB272UrlCat').value = 'cat-preset-study';
    });
    await pA.click('#zfB272UrlDo');
    await wait(1500);
    /* 开该条目详情层（b262 拦截 data-ext-open → 详情层 + b272 编辑区） */
    await pA.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#zfExtRows .zf-ext-row'));
      const row = rows.find(r => (r.querySelector('.zf-ext-rowcopy strong') || {}).textContent === '批359链接挂载A');
      const op = row ? row.querySelector('[data-ext-open]') : null;
      if (op) op.click();
    });
    await wait(900);
    const t4a = await pA.evaluate(() => ({
      detailOpen: !!document.getElementById('zfB262Detail') && document.getElementById('zfB262Detail').hidden !== true,
      edWrap: !!document.querySelector('#zfB272EdWrap') && document.querySelector('#zfB272EdWrap').hidden !== true,
      descField: !!document.querySelector('#zfB272EdDesc'),
      descVal: (document.querySelector('#zfB272EdDesc') || {}).value || null,
      nameVal: (document.querySelector('#zfB272EdName') || {}).value || null,
      catVal: (document.querySelector('#zfB272EdCat') || {}).value || null,
      b262Desc: (document.querySelector('#zfB262Desc') || {}).value || null
    }));
    ok('T4a detail-form-has-desc', t4a.detailOpen && t4a.edWrap && t4a.descField && t4a.descVal === '批359初始说明' && t4a.nameVal === '批359链接挂载A' && t4a.catVal === 'cat-preset-study', JSON.stringify(t4a));
    /* 改描述 + 改大类，保存 */
    await pA.evaluate(() => {
      document.querySelector('#zfB272EdDesc').value = '批359改后说明：描述可反复编辑';
      document.querySelector('#zfB272EdCat').value = 'cat-preset-project';
    });
    await pA.click('#zfB272EdSave');
    await wait(1200);
    const t4b = await pA.evaluate(() => ({
      msg: (document.querySelector('#zfB272EdMsg') || {}).textContent,
      tone: document.querySelector('#zfB272EdMsg') ? document.querySelector('#zfB272EdMsg').getAttribute('data-tone') : null,
      b262Desc: (document.querySelector('#zfB262Desc') || {}).value || null
    }));
    ok('T4b desc-save-msg-ok', t4b.tone === 'ok' && /已保存/.test(t4b.msg || '') && t4b.b262Desc === '批359改后说明：描述可反复编辑', JSON.stringify(t4b));
    /* 重载 → 重开详情：IndexedDB 持久 + 分组保留 */
    await pA.reload({ waitUntil: 'networkidle2', timeout: 30000 });
    await ready(pA); await wait(2500);
    await openPanel(pA); await wait(600);
    await pA.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#zfExtRows .zf-ext-row'));
      const row = rows.find(r => (r.querySelector('.zf-ext-rowcopy strong') || {}).textContent === '批359链接挂载A');
      const op = row ? row.querySelector('[data-ext-open]') : null;
      if (op) op.click();
    });
    await wait(900);
    const t4c = await pA.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#zfExtRows .zf-ext-row'));
      const row = rows.find(r => (r.querySelector('.zf-ext-rowcopy strong') || {}).textContent === '批359链接挂载A');
      return {
        descVal: (document.querySelector('#zfB272EdDesc') || {}).value || null,
        catVal: (document.querySelector('#zfB272EdCat') || {}).value || null,
        rowCat: row ? (row.closest('.zf-b272-group') || {}).getAttribute ? row.closest('.zf-b272-group').getAttribute('data-cat') : null : null
      };
    });
    ok('T4c desc-persist-after-reload', t4c.descVal === '批359改后说明：描述可反复编辑' && t4c.catVal === 'cat-preset-project' && t4c.rowCat === 'cat-preset-project', JSON.stringify(t4c));

    /* ---- T5 总览分组口径（验收3） ---- */
    const t5 = await pA.evaluate(ovSnap);
    const chipsBox = t5.chips;
    const shelfBox = t5.shelf;
    const catOrder = chipsBox.groups.map(g => g.cat);
    const expectOrder = ['面试文件', '项目文件', '学习文件'].filter(n => chipsBox.groups.some(g => g.cat === n));
    ok('T5a chips-grouped-cat-order', chipsBox.loose === 0 && chipsBox.groups.length >= 2 && JSON.stringify(catOrder) === JSON.stringify(expectOrder), JSON.stringify({ loose: chipsBox.loose, catOrder: catOrder, expect: expectOrder }));
    ok('T5b chips-content', chipsBox.groups.filter(g => g.cat === '面试文件')[0] && chipsBox.groups.filter(g => g.cat === '面试文件')[0].chips.indexOf('批359本地挂载A') >= 0 && chipsBox.groups.filter(g => g.cat === '项目文件')[0] && chipsBox.groups.filter(g => g.cat === '项目文件')[0].chips.indexOf('六西格玛 · 第一章（绪）') >= 0 && chipsBox.groups.filter(g => g.cat === '项目文件')[0].chips.indexOf('批359链接挂载A') >= 0, JSON.stringify(chipsBox.groups));
    ok('T5c group-caption-visible', chipsBox.groups.every(g => g.head && g.headH > 0), JSON.stringify(chipsBox.groups.map(g => ({ cat: g.cat, h: g.headH }))));
    ok('T5d shelf-grouped-same', !!shelfBox && shelfBox.loose === 0 && shelfBox.groups.length === chipsBox.groups.length && JSON.stringify(shelfBox.groups.map(g => g.cat)) === JSON.stringify(catOrder), JSON.stringify(shelfBox && shelfBox.groups.map(g => g.cat)));

    /* ---- T6 改类即时重分组（验收3） ---- */
    await pA.evaluate(() => {
      document.querySelector('#zfB272EdDesc').value = '批359改后说明：描述可反复编辑';
      document.querySelector('#zfB272EdCat').value = 'cat-preset-interview';
    });
    await pA.click('#zfB272EdSave');
    await wait(1400);
    const t6 = await pA.evaluate(chipCat, '#zfExtChips', '批359链接挂载A');
    ok('T6a recat-chip-moves-group', t6 === '面试文件', 'chipCat=' + t6);
    const t6b = await pA.evaluate(ovSnap);
    ok('T6b regroup-still-consistent', t6b.chips.loose === 0 && t6b.chips.groups.filter(g => g.cat === '面试文件')[0] && t6b.chips.groups.filter(g => g.cat === '面试文件')[0].chips.length === 2, JSON.stringify(t6b.chips.groups));

    /* ---- T7 跨浏览器：profile B（登录）+ profile C（未登录） ---- */
    const postsBeforeB = posts.length;
    const bB = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], protocolTimeout: 900000 });
    const pB = await bB.newPage(); await pB.setViewport({ width: 1440, height: 900 });
    const errsB = []; mkErrs(pB, errsB);
    await pB.evaluateOnNewDocument(() => {
      localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
    });
    await pB.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'networkidle2', timeout: 30000 });
    await ready(pB); await wait(2500);
    const t7 = await pB.evaluate(ovSnap);
    ok('T7a profileB-sees-seed', t7.chips && t7.chips.groups.some(g => g.chips.indexOf('六西格玛 · 第一章（绪）') >= 0 && g.cat === '项目文件'), JSON.stringify(t7.chips && t7.chips.groups));
    const t7b = await pB.evaluate(() => ({
      hidden: window.ZF_B359 ? window.ZF_B359.hidden() : null,
      builtinChip: !!document.querySelector('#zfExtChips [data-ext-open="builtin:six-sigma-ch1"]'),
      loose: Array.from(document.querySelector('#zfExtChips').children).filter(c => c.classList && c.classList.contains('zf-ext-chip')).length
    }));
    ok('T7b profileB-builtin-hidden-grouped', t7b.hidden === true && !t7b.builtinChip && t7b.loose === 0, JSON.stringify(t7b));
    await bB.close();

    /* ---- T7e 双播种竞态自愈：桩库注入第二条 seed 行（模拟两浏览器并发各播一条），profile D 登录应自愈去重 ---- */
    const deletesBeforeE = deletes.length;
    const dupRow = rowFull({ id: 'ml359-dup-0000-4000-8000-00000000000a', name: '六西格玛 · 第一章', url: 'six-sigma-ch1.html', description: '', category: '项目文件', sort: 0, created_at: '2026-12-18T09:00:00.000Z' });
    const seedRow0 = DB.rows.filter(r => r.url === 'six-sigma-ch1.html')[0];
    if (seedRow0 && !seedRow0.created_at) seedRow0.created_at = '2026-12-18T08:00:00.000Z'; /* 既有 seed 更早 → 保留既有（改名后的（绪）行），删 dup */
    DB.rows.push(dupRow);
    const bD = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], protocolTimeout: 900000 });
    const pD = await bD.newPage(); await pD.setViewport({ width: 1440, height: 900 });
    const errsD = []; mkErrs(pD, errsD);
    await pD.evaluateOnNewDocument(() => {
      localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
    });
    await pD.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'networkidle2', timeout: 30000 });
    await ready(pD); await wait(3000);
    const seedCountE = DB.rows.filter(r => r.url === 'six-sigma-ch1.html').length;
    const dupGone = DB.rows.filter(r => r.id === 'ml359-dup-0000-4000-8000-00000000000a').length === 0;
    const t7e = await pD.evaluate(() => ({
      hidden: window.ZF_B359 ? window.ZF_B359.hidden() : null,
      chipDup: Array.from(document.querySelectorAll('#zfExtChips .zf-ext-chip[data-b355="1"]')).filter(c => /六西格玛 · 第一章$/.test(c.textContent.replace(/\s+/g, ' ').trim())).length
    }));
    ok('T7e dedupe-selfheal', seedCountE === 1 && dupGone && deletes.length === deletesBeforeE + 1 && t7e.hidden === true && t7e.chipDup === 0, JSON.stringify({ seedCountE, dupGone, deletes: deletes.length - deletesBeforeE, t7e }));
    await bD.close();

    const postsBeforeC = posts.length;
    const bC = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], protocolTimeout: 900000 });
    const pC = await bC.newPage(); await pC.setViewport({ width: 1440, height: 900 });
    const errsC = []; mkErrs(pC, errsC);
    await pC.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'networkidle2', timeout: 30000 });
    await ready(pC); await wait(2000);
    const t7c = await pC.evaluate(() => {
      const b = document.querySelector('#zfExtChips');
      let cat = '(none)';
      if (b) {
        for (const c of Array.from(b.querySelectorAll('.zf-ext-chip'))) {
          const sp = c.querySelector('span:last-child');
          if (sp && sp.textContent === '六西格玛 · 第一章') {
            const g = c.closest('.zf-b359-group');
            cat = g ? (g.getAttribute('data-b359-cat') || '') : '(loose)';
            break;
          }
        }
      }
      return {
        hidden: window.ZF_B359 ? window.ZF_B359.hidden() : null,
        builtinChip: !!document.querySelector('#zfExtChips [data-ext-open="builtin:six-sigma-ch1"]'),
        chipCat: cat
      };
    });
    ok('T7c unauthed-builtin-fallback', t7c.hidden === false && t7c.builtinChip === true && t7c.chipCat === '未分类', JSON.stringify(t7c));
    ok('T7d unauthed-no-reseed', posts.length === postsBeforeC && posts.length === postsBeforeB, 'posts=' + posts.length);
    await bC.close();

    /* ---- T8 零 JS 异常（三实例合计） ---- */
    ok('T8 zero-js-errors', errsA.length === 0 && errsB.length === 0 && errsC.length === 0, (errsA.join(' || ') + ' ## ' + errsB.join(' || ') + ' ## ' + errsC.join(' || ')).slice(0, 300));
  } else {
    ['T1a seed-auto-posted','T1b builtin-hidden-dom-zero','T1c seed-flag-set','T1d count-no-builtin-seg','T2a seed-row-in-study-group','T2b edit-modal-prefilled','T2c patch-rename-desc-cat','T2d seed-row-moved-to-project','T3a local-mount-in-panel','T3b local-chip-grouped-interview','T4a detail-form-has-desc','T4b desc-save-msg-ok','T4c desc-persist-after-reload','T5a chips-grouped-cat-order','T5b chips-content','T5c group-caption-visible','T5d shelf-grouped-same','T6a recat-chip-moves-group','T6b regroup-still-consistent','T7a profileB-sees-seed','T7b profileB-builtin-hidden-grouped','T7c unauthed-builtin-fallback','T7d unauthed-no-reseed','T7e dedupe-selfheal','T8 zero-js-errors'].forEach(function (n) {
      ok(n, false, '红控基线无 b359 模块（预期红）');
    });
  }

  await b.close(); srv.close();
  try { fs.unlinkSync(fx); } catch (e) { }
  console.log(out.join('\n'));
  console.log((fails ? 'SMOKE_B359_FAIL ' + fails : 'SMOKE_B359_PASS') + ' (' + (out.length) + ' checks)');
  process.exit(fails ? 1 : 0);
})();
