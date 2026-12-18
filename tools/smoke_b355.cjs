/* 批次三五五（批355b）冒烟：mount_links 服务端链接清单（方案A · REST 表直连）
   本地桩：HTTP 静态服 + RPC/会话桩 + /rest/v1/mount_links 表桩（GET/POST/PATCH/DELETE 全真模拟，
   服务端状态存桩内存——「profile A 建 → profile B 见」的跨浏览器同步由第二个浏览器实例回读同一桩库承载）。

   T0【源码锚】app.js ZF_MOD_FILES 含 'b355' 注册行；mod-b355.js 在位含核心锚
      （mount_links / zfB355Wrap / data-b355-open / zf.mountcats.v1）；index.html 冻结基线未动
   T1【验收1·入口】挂载面板出现「云端链接清单」创建区块：URL/名称/描述/大类四要素 + 挂载按钮；
      大类下拉=未分类+三预置+＋新建大类…（与 b272 同键同口径）
   T2【验收1/5·四要素落库 + 与本地挂载并存】先本地文件挂载一条（b272 链路不回退），再云端挂载一条
      （面试文件）→ POST 桩收到 {name,url,description,category} 四要素；两行同组并存、组计数 2 条、
      总计数追加「 · 云端 1 个」、行带「云端」tag、表单清空
   T3【验收2·总览可见】知识总览 #zfExtChips 与资料架 #zfExtShelfList 出现云端 chip（虚线边框 data-b355）
   T4【验收3·在线编辑】编辑弹窗（z:145 压面板）预填四字段；改名+改描述+改大类（→项目文件）保存 →
      PATCH 桩收到三字段；行即时移动分组、chip 名称同步
   T5【验收4·点击跳转】点「打开」真开新标签页，URL 为绝对化后的仓库路径
   T6【验收2/5·跨浏览器】第二个浏览器实例（独立 profile、无本地大类）登录同账号打开面板：
      服务端条目经 REST 回读可见；本地无同名大类 → 临时分组（data-b355-adhoc）兜底不丢条目
   T7【验收3·删除】两次点击 armed 确认 → DELETE 桩收到 id 过滤；行从面板/chip 消失、组计数回落
   T8【验收5·b272 不回退】本地挂载行仍在原分组、分组结构完整（gheads 全在、零平铺游离行）
   T9【两侧不变量】全程零 JS 异常（两个浏览器实例合计）

   跑法：node tools/smoke_b355.cjs（SMOKE_DIST 默认 .. 即仓库根）
       红控 SMOKE_DIST=<修复前基线目录>（git archive 构造，40a2efb 树）：T0a/T0b 红字面复现，
       交互用例（HAVE=false 门控）逐条记预期红，全程不中断。 */
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let APPJS = '', MB355 = '', INDEX = null;
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { MB355 = fs.readFileSync(path.join(DIST, 'app', 'mod-b355.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9850 + Math.floor(Math.random() * 100)));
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
    { id: 'n3550000-0000-4000-8000-0000000000n1', module_id: 'm3550000-0000-4000-8000-0000000000m1', parent_id: null, number: '1', title: '冒烟节点', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: 'm3550000-0000-4000-8000-0000000000m1', name: '冒烟模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: 'n3550000-0000-4000-8000-0000000000n1', node_role: '普通', rev: 1 }];
  return [];
}

/* ---- mount_links 表桩：服务端状态 + 写操作记录（REST 回读双重证据的数据源） ---- */
const DB = { rows: [] }; /* 模拟 SQL #49 生产表 */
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
        const row = rowFull(Object.assign({}, x, { id: 'ml355-' + (++rowSeq) + '-0000-4000-8000-00000000000a' }));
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
  try { await p.waitForFunction(() => window.ZF_B355 && window.ZF_B355.version === 'b355', { timeout: 8000 }); } catch (e) { }
  await wait(1000);
}
function mkErrs(p, errs) {
  p.on('pageerror', e => errs.push('pageerror:' + e.message));
  p.on('console', m2 => { if (m2.type() === 'error' && m2.text().indexOf('Failed to load resource') < 0) errs.push('console:' + m2.text()); });
}
/* 面板分组快照 */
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

(async () => {
  const fx = path.join(os.tmpdir(), 'smoke_b355_page.html');
  fs.writeFileSync(fx, '<!DOCTYPE html><html><head><meta charset="utf-8"><title>b355</title></head><body><h1>批次三五五冒烟页面</h1><p>云端链接清单冒烟</p></body></html>', 'utf8');

  await new Promise(r => srv.listen(PORT, r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], protocolTimeout: 900000 });

  /* ================= profile A（本地挂载 + 云端增删改） ================= */
  const pA = await b.newPage(); await pA.setViewport({ width: 1440, height: 900 });
  const errsA = []; mkErrs(pA, errsA);
  let tabs = 0; b.on('targetcreated', () => tabs++);
  await pA.evaluateOnNewDocument(() => {
    localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
  });

  /* ---- T0 源码锚 ---- */
  ok('T0a src-appjs-register', APPJS.indexOf("'b355'") >= 0, 'app.js ZF_MOD_FILES 缺 b355 注册行');
  ok('T0b src-mod-b355-anchors', !!MB355 && MB355.indexOf('mount_links') >= 0 && MB355.indexOf('zfB355Wrap') >= 0 && MB355.indexOf('data-b355-open') >= 0 && MB355.indexOf('zf.mountcats.v1') >= 0, 'mod-b355.js 缺核心锚');
  ok('T0c index-frozen', INDEX && INDEX.length === 288997 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('974e4187') === 0 /* 批368-续：基线追认批370(a932d24) 合法改动 */, INDEX ? 'len=' + INDEX.length : 'no index');
  const HAVE = !!MB355 && APPJS.indexOf("'b355'") >= 0; /* 红控门控 */

  await pA.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'networkidle2', timeout: 30000 });
  await ready(pA);
  await openPanel(pA);
  await wait(500);

  /* ---- T1 创建区块四要素 ---- */
  const t1 = await pA.evaluate(() => {
    const sel = document.querySelector('#zfB355Cat');
    const opts = sel ? Array.from(sel.options).map(o => o.textContent) : [];
    const head = document.querySelector('#zfB355Wrap .zf-b355-head strong');
    const sub = document.querySelector('#zfB355Wrap .zf-b355-head small');
    return {
      subhead: sub ? sub.textContent : null,
      wrap: !!document.querySelector('#zfB355Wrap'),
      head: head ? head.textContent : null,
      fields: !!(document.querySelector('#zfB355Url') && document.querySelector('#zfB355Name') && document.querySelector('#zfB355Desc') && document.querySelector('#zfB355Cat') && document.querySelector('#zfB355Do')),
      opts: opts,
      btnDisabled: (document.querySelector('#zfB355Do') || {}).disabled
    };
  });
  ok('T1a create-block-present', t1.wrap && t1.fields && t1.btnDisabled === false, JSON.stringify({ wrap: t1.wrap, fields: t1.fields, btnDisabled: t1.btnDisabled }));
  ok('T1b create-block-headline', /云端链接清单/.test(t1.head || '') && t1.subhead && /换浏览器登录同账号也能看到/.test(t1.subhead), 'head=' + t1.head + ' sub=' + t1.subhead);
  ok('T1c cat-select-same-as-b272', t1.opts.join('|') === '未分类|面试文件|项目文件|学习文件|＋新建大类…', t1.opts.join('|'));

  if (HAVE) {
    /* ---- T2a 本地文件挂载先行（b272 链路不回退的现场证据） ---- */
    const fileInput = await pA.$('#zfExtFile');
    await fileInput.uploadFile(fx);
    await wait(700);
    await pA.evaluate(() => {
      const n = document.querySelector('#zfExtName'); if (n) n.value = '批355本地挂载A';
      const d = document.querySelector('#zfExtDesc'); if (d) d.value = '批355本地说明A';
      const s = document.querySelector('#zfExtCatSel'); if (s) s.value = 'cat-preset-interview';
    });
    await pA.click('#zfExtDo');
    await wait(1800);

    /* ---- T2b 云端挂载四要素（验收1） ---- */
    await pA.evaluate(() => {
      document.querySelector('#zfB355Url').value = 'courseware/a.html';
      document.querySelector('#zfB355Name').value = '批355云端链接A';
      document.querySelector('#zfB355Desc').value = '批355冒烟说明';
      document.querySelector('#zfB355Cat').value = '面试文件';
    });
    await pA.click('#zfB355Do');
    await wait(1400);
    const t2 = await pA.evaluate(groupSnap);
    const gIv = t2.groups.filter(g => g.cat === 'cat-preset-interview')[0];
    /* 批359：b359 会先播种「六西格玛 · 第一章」一条（url=six-sigma-ch1.html），按 url 剔除后再数业务 POST */
    const userPosts = posts.filter(x => x.body && x.body.url !== 'six-sigma-ch1.html');
    ok('T2a post-four-fields', userPosts.length === 1 && userPosts[0].body.name === '批355云端链接A' && userPosts[0].body.url === 'courseware/a.html' && userPosts[0].body.description === '批355冒烟说明' && userPosts[0].body.category === '面试文件', JSON.stringify(posts));
    ok('T2b rows-coexist-same-group', !!gIv && gIv.rows.indexOf('批355本地挂载A') >= 0 && gIv.cloud.indexOf('批355云端链接A') >= 0 && gIv.cnt === '2 条', JSON.stringify(gIv).slice(0, 260));
    const t2c = await pA.evaluate(() => {
      const g = document.querySelector('.zf-b272-group[data-cat="cat-preset-interview"]');
      const row = g ? g.querySelector('.zf-ext-row[data-b355="1"]') : null;
      const tag = row ? row.querySelector('.zf-b355-tag') : null;
      const desc = row ? row.querySelector('.zf-ext-desc') : null;
      const small = row ? row.querySelector('.zf-ext-rowcopy small') : null;
      return { tag: tag ? tag.textContent : null, desc: desc ? desc.textContent : null, small: small ? small.textContent : null, count: document.querySelector('#zfExtCount') ? document.querySelector('#zfExtCount').textContent : null, msg: (document.querySelector('#zfB355Msg') || {}).textContent, tone: document.querySelector('#zfB355Msg') ? document.querySelector('#zfB355Msg').getAttribute('data-tone') : null, urlLeft: (document.querySelector('#zfB355Url') || {}).value };
    });
    ok('T2c cloud-tag-desc-count', t2c.tag === '云端' && t2c.desc === '批355冒烟说明' && /云端链接 · courseware\/a\.html/.test(t2c.small || '') && / · 云端 2 个$/.test(t2c.count || ''), JSON.stringify(t2c).slice(0, 260)); /* 批359：播种行计入云端计数 → 2 个 */
    ok('T2d create-msg-and-form-cleared', t2c.tone === 'ok' && /已挂载到云端清单/.test(t2c.msg || '') && t2c.urlLeft === '', JSON.stringify({ msg: t2c.msg, urlLeft: t2c.urlLeft }));

    /* ---- T3 总览 chip + 资料架 chip（验收2·本地侧） ---- */
    const t3 = await pA.evaluate(() => {
      const chip = document.querySelector('#zfExtChips .zf-ext-chip[data-b355="1"]');
      const shelf = document.querySelector('#zfExtShelfList .zf-ext-chip[data-b355="1"]');
      const cs = getComputedStyle(chip);
      return {
        chip: !!chip, chipText: chip ? chip.textContent : null, chipOpen: chip ? chip.getAttribute('data-b355-open') : null,
        shelf: !!shelf, shelfText: shelf ? shelf.textContent : null,
        dashed: cs ? cs.borderTopStyle : null
      };
    });
    ok('T3a overview-chip', t3.chip && /批355云端链接A/.test(t3.chipText || '') && !!t3.chipOpen, JSON.stringify(t3));
    ok('T3b shelf-chip', t3.shelf && /批355云端链接A/.test(t3.shelfText || ''), JSON.stringify(t3));
    ok('T3c chip-dashed-style', t3.dashed === 'dashed', 'borderTopStyle=' + t3.dashed);

    /* ---- T4 编辑：预填 + 改名/描述/大类 → 即时移动分组（验收3） ---- */
    await pA.evaluate(() => {
      const g = document.querySelector('.zf-b272-group[data-cat="cat-preset-interview"]');
      const btn = g ? g.querySelector('[data-b355-edit]') : null;
      if (btn) btn.click();
    });
    await wait(900);
    const t4a = await pA.evaluate(() => {
      const w = document.getElementById('zfB355Edit');
      return {
        open: !!w && w.hidden !== true,
        z: w ? w.style.zIndex : null,
        name: (document.querySelector('#zfB355EdName') || {}).value || null,
        url: (document.querySelector('#zfB355EdUrl') || {}).value || null,
        desc: (document.querySelector('#zfB355EdDesc') || {}).value || null,
        cat: (document.querySelector('#zfB355EdCat') || {}).value || null
      };
    });
    ok('T4a edit-modal-prefilled-z145', t4a.open && t4a.z === '145' && t4a.name === '批355云端链接A' && t4a.url === 'courseware/a.html' && t4a.desc === '批355冒烟说明' && t4a.cat === '面试文件', JSON.stringify(t4a));
    await pA.evaluate(() => {
      document.querySelector('#zfB355EdName').value = '批355云端链接A2';
      document.querySelector('#zfB355EdDesc').value = '批355冒烟说明2';
      document.querySelector('#zfB355EdCat').value = '项目文件';
    });
    await pA.click('#zfB355EdSave');
    await wait(1200);
    const t4 = await pA.evaluate(groupSnap);
    const gProj = t4.groups.filter(g => g.cat === 'cat-preset-project')[0];
    const gIv4 = t4.groups.filter(g => g.cat === 'cat-preset-interview')[0] || { cloud: [], rows: [] };
    ok('T4b patch-three-fields', patches.length === 1 && patches[0].body.name === '批355云端链接A2' && patches[0].body.description === '批355冒烟说明2' && patches[0].body.category === '项目文件', JSON.stringify(patches));
    ok('T4c row-moved-to-project', !!gProj && gProj.cloud.indexOf('批355云端链接A2') >= 0 && gIv4.cloud.indexOf('批355云端链接A2') < 0 && gIv4.rows.indexOf('批355本地挂载A') >= 0 && gIv4.cnt === '1 条' && gProj.cnt === '1 条', JSON.stringify({ gIv4: gIv4, gProj: gProj, sub: { c1: gProj && gProj.cloud.indexOf('批355云端链接A2'), c2: gIv4 && gIv4.cloud.indexOf('批355云端链接A2'), r: gIv4 && gIv4.rows.indexOf('批355本地挂载A') } }));
    const t4d = await pA.evaluate(() => {
      const w = document.getElementById('zfB355Edit');
      const chip = document.querySelector('#zfExtChips .zf-ext-chip[data-b355="1"] span:last-child'); /* 批368：徽标插在名字 span 前，取名字沿用 b355 同款 last-child 锚 */
      return { modalClosed: !w || w.hidden === true, chipText: chip ? chip.textContent : null };
    });
    ok('T4d modal-closed-chip-updated', t4d.modalClosed && t4d.chipText === '批355云端链接A2', JSON.stringify(t4d));

    /* ---- T5 点击跳转（验收4） ---- */
    const tabsBefore = tabs;
    await pA.evaluate(() => {
      const g = document.querySelector('.zf-b272-group[data-cat="cat-preset-project"]');
      const btn = g ? g.querySelector('[data-b355-open]') : null;
      if (btn) btn.click();
    });
    await wait(1500);
    ok('T5a open-opens-new-tab', tabs === tabsBefore + 1, 'tabs ' + tabsBefore + '->' + tabs);
    const extraPages = (await b.pages()).filter(x => x !== pA);
    let tabUrl = null;
    for (const xp of extraPages) { try { tabUrl = xp.url(); await xp.close({ runBeforeUnload: false }); } catch (e) { } }
    ok('T5b tab-url-resolved', /courseware\/a\.html$/.test(tabUrl || ''), 'tabUrl=' + tabUrl);
    try { await pA.bringToFront(); } catch (e) { }
    await wait(300);

    /* ---- T6 跨浏览器：第二实例（无本地大类）REST 回读 + 临时分组兜底 ---- */
    await pA.evaluate(() => {
      document.querySelector('#zfB355Url').value = 'courseware/b.html';
      document.querySelector('#zfB355Name').value = '批355云端链接B';
      document.querySelector('#zfB355Desc').value = '跨浏览器可见';
      document.querySelector('#zfB355Cat').value = '未分类';
    });
    await pA.click('#zfB355Do');
    await wait(1400);
    const userPosts6 = posts.filter(x => x.body && x.body.url !== 'six-sigma-ch1.html');
    ok('T6a second-row-posted', userPosts6.length === 2 && userPosts6[1].body.name === '批355云端链接B' && userPosts6[1].body.category === '未分类', JSON.stringify(posts.map(x => x.body.name)));
    const bB = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], protocolTimeout: 900000 });
    const pB = await bB.newPage(); await pB.setViewport({ width: 1440, height: 900 });
    const errsB = []; mkErrs(pB, errsB);
    await pB.evaluateOnNewDocument(() => {
      /* profile B：全新浏览器——本地无 b272 预置大类（只自建一个），模拟另一台机器 */
      localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
      localStorage.setItem('zf.mountcats.v1', JSON.stringify({ v: 1, cats: [{ id: 'cat-x1', name: '资料夹甲' }], collapsed: {}, seeded: true }));
    });
    await pB.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'networkidle2', timeout: 30000 });
    await ready(pB);
    await openPanel(pB);
    await wait(1200);
    const t6 = await pB.evaluate(groupSnap);
    const adhocProj = t6.groups.filter(g => g.adhoc === '1' && g.cat === 'b355:项目文件')[0];
    const gUncatB = t6.groups.filter(g => g.cat === '__uncat')[0] || { cloud: [] };
    ok('T6b profileB-sees-server-rows', !!adhocProj && adhocProj.cloud.indexOf('批355云端链接A2') >= 0 && gUncatB.cloud.indexOf('批355云端链接B') >= 0, JSON.stringify(t6.groups.map(g => ({ cat: g.cat, adhoc: g.adhoc, cloud: g.cloud }))));
    ok('T6c adhoc-group-reuses-b272-shell', !!(adhocProj && adhocProj.name === '项目文件' && adhocProj.cnt === '1 条'), JSON.stringify(adhocProj).slice(0, 200));
    const t6d = await pB.evaluate(() => {
      /* 批359：播种行也在 chips 里，按名字找 A2 的 chip（首取不再稳定） */
      const spans = Array.from(document.querySelectorAll('#zfExtChips .zf-ext-chip[data-b355="1"] span'));
      const hit = spans.filter(s => /批355云端链接A2/.test(s.textContent));
      return { chip: hit.length === 1 ? hit[0].textContent : null, wrap: !!document.querySelector('#zfB355Wrap') };
    });
    ok('T6d profileB-overview-chip', t6d.chip === '批355云端链接A2' && t6d.wrap, JSON.stringify(t6d));
    /* REST 回读双重证据：桩库服务端状态与 profile A 写入一致（批359 播种行按 url 剔除） */
    const userRows6 = DB.rows.filter(r => r.url !== 'six-sigma-ch1.html');
    ok('T6e server-state-rest-readback', userRows6.length === 2 && userRows6.filter(r => r.name === '批355云端链接A2' && r.category === '项目文件').length === 1 && userRows6.filter(r => r.name === '批355云端链接B' && r.category === '未分类').length === 1, JSON.stringify(DB.rows.map(r => ({ n: r.name, c: r.category }))));
    await bB.close();

    /* ---- T7 删除：两次点击 armed + 桩收 DELETE（验收3） ---- */
    const t7a = await pA.evaluate(() => {
      const g = document.querySelector('.zf-b272-group[data-cat="__uncat"]');
      const btn = g ? g.querySelector('.zf-ext-row[data-b355="1"] [data-b355-del]') : null;
      if (btn) btn.click();
      return { armed: btn ? btn.getAttribute('data-armed') : null, text: btn ? btn.textContent : null };
    });
    await wait(400);
    ok('T7a delete-armed-first-click', t7a.armed === '1' && t7a.text === '确认删除', JSON.stringify(t7a));
    await pA.evaluate(() => {
      const g = document.querySelector('.zf-b272-group[data-cat="__uncat"]');
      const btn = g ? g.querySelector('.zf-ext-row[data-b355="1"] [data-b355-del]') : null;
      if (btn) btn.click();
    });
    await wait(1200);
    const t7 = await pA.evaluate(groupSnap);
    const gUncat7 = t7.groups.filter(g => g.cat === '__uncat')[0] || { cloud: [], rows: [] };
    ok('T7b delete-sent-and-row-gone', deletes.length === 1 && !!deletes[0].id && gUncat7.cloud.indexOf('批355云端链接B') < 0, JSON.stringify({ deletes: deletes.length, id: deletes[0] && deletes[0].id.slice(0, 12), cloud: gUncat7.cloud }));
    const t7c = await pA.evaluate(() => ({
      chips: Array.from(document.querySelectorAll('#zfExtChips .zf-ext-chip[data-b355="1"]')).map(c => c.textContent),
      shelfChips: Array.from(document.querySelectorAll('#zfExtShelfList .zf-ext-chip[data-b355="1"]')).length,
      count: document.querySelector('#zfExtCount') ? document.querySelector('#zfExtCount').textContent : null
    }));
    ok('T7c chips-and-count-updated', t7c.chips.length === 2 && t7c.chips.some(c => /批355云端链接A2/.test(c || '')) && t7c.shelfChips === 2 && / · 云端 2 个$/.test(t7c.count || ''), JSON.stringify(t7c)); /* 批359：播种行 chip 常驻 → 2 条云端 */

    /* ---- T8 b272 本地挂载不回退（验收5·现场不变量） ---- */
    const t8 = await pA.evaluate(() => {
      const box = document.querySelector('#zfExtRows');
      const gIv = document.querySelector('.zf-b272-group[data-cat="cat-preset-interview"]');
      return {
        flat: box ? Array.from(box.querySelectorAll('.zf-ext-row')).filter(r => !r.closest('.zf-b272-group')).length : -1,
        gheads: box ? box.querySelectorAll('.zf-b272-ghead').length : 0,
        localRow: gIv ? Array.from(gIv.querySelectorAll('.zf-ext-rowcopy strong')).map(s => s.textContent) : null,
        catsBtn: !!document.querySelector('#zfB272CatsHead'),
        urlWrap: !!document.querySelector('#zfB272UrlWrap')
      };
    });
    ok('T8a local-mount-intact', t8.flat === 0 && t8.gheads >= 3 && t8.localRow && t8.localRow.indexOf('批355本地挂载A') >= 0, JSON.stringify(t8)); /* 批359：builtin 隐藏后未分类组常空不渲染 → 组数 3（本地面试 + 云端项目 + 云端学习·播种行） */
    ok('T8b b272-ui-intact', t8.catsBtn && t8.urlWrap, JSON.stringify(t8));

    /* ---- T9 零 JS 异常（两实例合计） ---- */
    ok('T9 zero-js-errors', errsA.length === 0 && errsB.length === 0, (errsA.join(' || ') + ' ## ' + errsB.join(' || ')).slice(0, 300));
  } else {
    ['T1a create-block-present','T1b create-block-headline','T1c cat-select-same-as-b272','T2a post-four-fields','T2b rows-coexist-same-group','T2c cloud-tag-desc-count','T2d create-msg-and-form-cleared','T3a overview-chip','T3b shelf-chip','T3c chip-dashed-style','T4a edit-modal-prefilled-z145','T4b patch-three-fields','T4c row-moved-to-project','T4d modal-closed-chip-updated','T5a open-opens-new-tab','T5b tab-url-resolved','T6a second-row-posted','T6b profileB-sees-server-rows','T6c adhoc-group-reuses-b272-shell','T6d profileB-overview-chip','T6e server-state-rest-readback','T7a delete-armed-first-click','T7b delete-sent-and-row-gone','T7c chips-and-count-updated','T8a local-mount-intact','T8b b272-ui-intact','T9 zero-js-errors'].forEach(function (n) {
      ok(n, false, '红控基线无 b355 模块（预期红）');
    });
  }

  await b.close(); srv.close();
  try { fs.unlinkSync(fx); } catch (e) { }
  console.log(out.join('\n'));
  console.log((fails ? 'SMOKE_B355_FAIL ' + fails : 'SMOKE_B355_PASS') + ' (' + (out.length) + ' checks)');
  process.exit(fails ? 1 : 0);
})();
