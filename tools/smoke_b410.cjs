/* 批410 冒烟：BUG-319 三诉求专项断言（挂载/管理双入口直达 + 全站去备注腔 + 板块介绍与小按钮 title 覆盖）
   本地桩：HTTP 静态服 + RPC/会话桩（与 audit_b410 同基座，测试账号零服务端写入）。

   T0【源码锚】mod-b400.js 批410 锚（zfB410ManageBtn/PAGE_INTROS/paintPageIntro/DASH_INTROS/SEL_TITLES/applyTitles/attachTitleMo/zf-b410-mnote）；
      mod-tag.js「打开标签库」新文案锚（旧「打开标签库管理（改名 / 合并 / 删除 / 0 使用筛选）」不得回潮）；
      app.js 与 index.html 字节冻结（sha256 对照 manifest / len=290394）——本批 app.js 零改动。
   T1【诉求①】条上双按钮各直达：#zfExtOpenPanel「挂载 HTML」→ add 视图；#zfB410ManageBtn「已挂载管理」→ manage 视图；
      面板零 .zf-b400-tab；管理视图标题「已挂载页面管理」+ 说明行（打开/改名/改大类/删除）。
   T2【诉求②】渲染后括号罗列扫描：13 页 + 面板两视图全部可见 button/[role=button]/chip 文本，
      「（…·…）」「（…/…）」功能罗列零命中；mod-tag 按钮标签恰为「打开标签库」。
   T3【诉求③】介绍覆盖：dashboard 三卡 .zf-b410-intro；面试复盘/项目库/知识库首页/收件箱/关联枢纽页顶一句话；
      #nodeModuleIntro 空态兜底句；strip 说明行徽标口径句。
   T4【诉求③】小按钮 title 覆盖：枚举全部可见有文本无 title 的按钮，全部落在 SELF_EVIDENT 白名单（文字自明者）内。
   T5【防回潮】BUG-312 关闭钮常驻、BUG-313 三版块盒在场、BUG-314 双视图、观察者未熔断。
   T8【零 JS 异常】零 pageerror / 零 console.error。

   跑法：node tools/smoke_b410.cjs（SMOKE_DIST 默认 .. 即仓库根）
        红控 SMOKE_DIST=<修复前基线目录>：T0 锚红字面复现，交互用例（HAVE 门控）预期红。
   证据：/tmp/b410_evidence.json（括号扫描命中、白名单外无 title 清单、各页介绍）——交付评论引用。 */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let MB400 = '', MTAG = '', APPJS = '', MANIFEST = '', INDEX = null;
try { MB400 = fs.readFileSync(path.join(DIST, 'app', 'mod-b400.js'), 'utf8'); } catch (e) { }
try { MTAG = fs.readFileSync(path.join(DIST, 'app', 'mod-tag.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { MANIFEST = fs.readFileSync(path.join(DIST, 'app', 'mod-manifest-b388.json'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const HAVE = !!MB400 && MB400.indexOf('zfB410ManageBtn') >= 0 && !!APPJS;
const PORT = Number(process.env.SMOKE_PORT || (9850 + Math.floor(Math.random() * 80)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const wait = ms => new Promise(r => setTimeout(r, ms));
const out = []; let fails = 0;
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 400) : ''); out.push(line); console.log(line); if (!c) fails++; };

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 2, blocks: 0, relations: 0, pendingItems: 0, versions: 0, statusCounts: {}, mastery: {}, schemaVersion: '4.31', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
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
  if (view === 'v_nodes') return [{ id: 'n4100000-0000-4000-8000-0000000000n1', module_id: 'm4100000-0000-4000-8000-0000000000m1', parent_id: null, number: '1', title: '冒烟节点', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [{ module_id: 'm4100000-0000-4000-8000-0000000000m1', name: '冒烟模块', intro: '', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: 'n4100000-0000-4000-8000-0000000000n1', node_role: '普通', rev: 1 }];
  return [];
}
const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/rest/v1/rpc/')) { const fn = u.split('/rest/v1/rpc/')[1]; let b = ''; req.on('data', c => b += c); req.on('end', () => { const r = RPCS[fn]; return J(typeof r === 'function' ? r(b) : (r || { ok: true })); }); return; }
  if (u === '/rest/v1/mount_links') return J([]);
  if (u.startsWith('/rest/v1/')) { if (req.method !== 'GET') return J({}); return J(pick(u.split('/rest/v1/')[1]) || []); }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
});

/* 文字自明白名单：无 title 但按钮文本即动作/名目，悬停说明不必要（任务书口径「无 title 且无文字自明者」才须补） */
const SELF_EVIDENT = ['新建模块', '新建节点', '保存', '取消', '关闭', '删除', '编辑', '搜索', '复制', '确认', '返回', '展开', '收起', '全部', '上一步', '下一步', '刷新', '重置', '全选', '清空', '上传', '下载', '清除筛选'];

(async () => {
  await new Promise(r => srv.listen(PORT, r));

  /* ---- T0 源码锚 ---- */
  const sha = s => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
  let mf = null; try { mf = JSON.parse(MANIFEST); } catch (e) { }
  const appSha = APPJS ? sha(APPJS) : '';
  const b400Sha = MB400 ? sha(MB400) : '';
  ok('T0a src-mod-b400-b410-anchors', HAVE
    && MB400.indexOf('zfB410ManageBtn') >= 0 && MB400.indexOf('PAGE_INTROS') >= 0 && MB400.indexOf('paintPageIntro') >= 0
    && MB400.indexOf('DASH_INTROS') >= 0 && MB400.indexOf('SEL_TITLES') >= 0 && MB400.indexOf('applyTitles') >= 0
    && MB400.indexOf('attachTitleMo') >= 0 && MB400.indexOf('zf-b410-mnote') >= 0 && MB400.indexOf('已挂载管理') >= 0, 'mod-b400.js 缺批410 锚');
  ok('T0b src-mod-tag-plain-label', !!MTAG && MTAG.indexOf('>打开标签库</button>') >= 0 && MTAG.indexOf('（改名 / 合并 / 删除') < 0, 'mod-tag.js 标签库按钮文案未去备注腔');
  ok('T0c appjs-frozen-by-manifest', !!mf && mf.files && mf.files['app/app.js'] && mf.files['app/app.js'].h === appSha, 'app.js sha 与 manifest 不一致（本批须零改动）: ' + appSha.slice(0, 8));
  ok('T0d mod-b400-in-manifest', !!mf && mf.files && mf.files['app/mod-b400.js'] && mf.files['app/mod-b400.js'].h === b400Sha, 'mod-b400.js sha 与 manifest 不一致（改后必须重生成 manifest）');
  ok('T0e index-frozen', !!INDEX && INDEX.length === 290394, INDEX ? 'len=' + INDEX.length : 'no index');

  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], protocolTimeout: 900000 });
  const p = await b.newPage();
  await p.setViewport({ width: 1440, height: 900 });
  const errs = []; let cerrs = 0;
  p.on('pageerror', e => errs.push('pageerror:' + e.message));
  p.on('console', m => { if (m.type() === 'error') cerrs++; });
  await p.evaluateOnNewDocument(() => {
    localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
    window.open = function () { return { closed: false, close: function () {}, focus: function () {} }; };
  });
  await p.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'domcontentloaded', timeout: 60000 });
  try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 30000 }); } catch (e) { }
  await wait(2500);

  if (HAVE) {
    /* ---- T1 诉求①：双按钮直达 ---- */
    const t1a = await p.evaluate(() => {
      const strip = document.querySelector('#zfExtStrip');
      const open = document.querySelector('#zfExtOpenPanel');
      const mg = document.querySelector('#zfB410ManageBtn');
      const pn = document.querySelector('#zfExtPanel');
      return {
        openText: open ? open.textContent.trim() : null,
        mgText: mg ? mg.textContent.trim() : null, mgTitled: !!(mg && mg.title), inStrip: !!(mg && strip && strip.contains(mg)),
        panelHidden: pn ? pn.hidden === true : null
      };
    });
    ok('T1a two-entry-buttons-on-page', t1a.openText === '挂载 HTML' && t1a.mgText === '已挂载管理' && t1a.mgTitled && t1a.inStrip && t1a.panelHidden === true, JSON.stringify(t1a));
    await p.evaluate(() => { const x = document.getElementById('zfB410ManageBtn'); if (x) x.click(); });
    await wait(800);
    const t1b = await p.evaluate(() => {
      const mn = document.querySelector('#zfExtPanel .zf-b410-mnote');
      return {
        tab: window.ZF_B400 ? window.ZF_B400.tab() : null,
        title: document.querySelector('#zfExtPanelTitle') ? document.querySelector('#zfExtPanelTitle').textContent : null,
        tabsInPanel: document.querySelectorAll('#zfExtPanel .zf-b400-tab').length,
        swapLinks: document.querySelectorAll('#zfExtPanel [data-b410-switch]').length,
        mnText: mn ? mn.textContent : null, mnVis: !!(mn && mn.getBoundingClientRect().height > 0)
      };
    });
    ok('T1b manage-entry-direct-to-manage-view', t1b.tab === 'manage' && t1b.title === '已挂载页面管理' && t1b.tabsInPanel === 0 && t1b.swapLinks === 2
      && t1b.mnVis && t1b.mnText && t1b.mnText.indexOf('改名') >= 0 && t1b.mnText.indexOf('删除') >= 0, JSON.stringify(t1b));
    await p.evaluate(() => { const c = document.querySelector('#zfExtCancel'); if (c) c.click(); });
    await wait(400);
    await p.evaluate(() => { const x = document.getElementById('zfExtOpenPanel'); if (x) x.click(); });
    await wait(700);
    const t1c = await p.evaluate(() => ({
      tab: window.ZF_B400 ? window.ZF_B400.tab() : null,
      title: document.querySelector('#zfExtPanelTitle') ? document.querySelector('#zfExtPanelTitle').textContent : null
    }));
    ok('T1c mount-entry-direct-to-add-view', t1c.tab === 'add' && t1c.title === '挂载 HTML 页面', JSON.stringify(t1c));
    await p.evaluate(() => { const c = document.querySelector('#zfExtCancel'); if (c) c.click(); });
    await wait(300);

    /* ---- T2 诉求②：渲染后括号功能罗列全站扫描（13 页 + 面板两视图） ---- */
    const PAGES = ['dashboard', 'knowledge', 'relations', 'pending', 'projects', 'interviews', 'inbox', 'module', 'snapshots', 'import', 'data', 'search', 'recycle'];
    const scanAll = [];
    for (const route of PAGES) {
      await p.evaluate(r => { const it = document.querySelector('.nav-item[data-route="' + r + '"]'); if (it) it.click(); else if (window.ZF_UI && window.ZF_UI.navigate) window.ZF_UI.navigate(r); }, route);
      await wait(1300);
      const hits = await p.evaluate(() => {
        const pg = document.querySelector('.page.active') || document.body;
        const vis = el => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
        const txt = el => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        const flagged = [];
        Array.from(pg.querySelectorAll('button,[role="button"],.zf-ext-chip,.chip')).filter(vis).forEach(el => {
          const t = txt(el);
          if (/[（(][^（）()]*[·／\/][^（）()]*[）)]/.test(t)) flagged.push(t.slice(0, 60));
        });
        return flagged;
      });
      scanAll.push({ route: route, hits: hits });
    }
    /* 面板两视图补扫 */
    await p.evaluate(() => { const it = document.querySelector('.nav-item[data-route="dashboard"]'); if (it) it.click(); });
    await wait(700);
    await p.evaluate(() => { const x = document.getElementById('zfExtOpenPanel'); if (x) x.click(); });
    await wait(800);
    const addHits = await p.evaluate(() => {
      const vis = el => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && r.height > 0; };
      const flagged = [];
      Array.from(document.querySelectorAll('#zfExtPanel button, #zfExtPanel [role="button"]')).filter(vis).forEach(el => {
        const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        if (/[（(][^（）()]*[·／\/][^（）()]*[）)]/.test(t)) flagged.push(t.slice(0, 60));
      });
      return flagged;
    });
    await p.evaluate(() => { window.ZF_B400 && window.ZF_B400.setTab && window.ZF_B400.setTab('manage'); });
    await wait(600);
    const mgHits = await p.evaluate(() => {
      const vis = el => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && r.height > 0; };
      const flagged = [];
      Array.from(document.querySelectorAll('#zfExtPanel button, #zfExtPanel [role="button"]')).filter(vis).forEach(el => {
        const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        if (/[（(][^（）()]*[·／\/][^（）()]*[）)]/.test(t)) flagged.push(t.slice(0, 60));
      });
      return flagged;
    });
    const t2hits = scanAll.reduce((a, x) => a.concat(x.hits), []).concat(addHits).concat(mgHits);
    ok('T2 zero-bracket-enumeration-labels', t2hits.length === 0, JSON.stringify({ perPage: scanAll, panel: { add: addHits, manage: mgHits } }));

    /* ---- T3 诉求③：介绍覆盖 ---- */
    const t3 = { dashIntros: 0, pages: {}, nodeIntro: null, stripNote: null };
    const intros = {};
    for (const route of PAGES) {
      await p.evaluate(r => { const it = document.querySelector('.nav-item[data-route="' + r + '"]'); if (it) it.click(); }, route);
      await wait(1100);
      const r = await p.evaluate(() => {
        const pg = document.querySelector('.page.active');
        const els = pg ? Array.from(pg.querySelectorAll('.zf-b410-intro')).map(e => e.textContent.trim()) : [];
        const ni = document.querySelector('#nodeModuleIntro');
        return { n: els.length, texts: els, vis: pg ? Array.from(pg.querySelectorAll('.zf-b410-intro')).filter(e => e.getBoundingClientRect().height > 0).length : 0, nodeIntro: ni ? ni.textContent.trim() : null };
      });
      intros[route] = r;
    }
    t3.dashIntros = intros.dashboard.n;
    t3.pages = { interviews: intros.interviews, projects: intros.projects, module: intros.module, inbox: intros.inbox, relations: intros.relations };
    t3.nodeIntro = intros.module.nodeIntro;
    const stripNote = await p.evaluate(() => { const s = document.querySelector('#zfExtStrip small'); return s ? s.textContent : null; });
    t3.stripNote = stripNote;
    ok('T3a dashboard-three-card-intros', t3.dashIntros === 3 && intros.dashboard.vis === 3, JSON.stringify(intros.dashboard));
    ok('T3b five-section-page-intros',
      t3.pages.interviews.n === 1 && t3.pages.interviews.vis === 1 && t3.pages.interviews.texts[0].indexOf('面试') >= 0
      && t3.pages.projects.n === 1 && t3.pages.projects.vis === 1 && t3.pages.projects.texts[0].indexOf('项目') >= 0
      && t3.pages.module.n === 1 && t3.pages.module.vis === 1 && t3.pages.module.texts[0].indexOf('知识库首页') === 0
      && t3.pages.inbox.n === 1 && t3.pages.inbox.vis === 1 && t3.pages.inbox.texts[0].indexOf('收件箱') >= 0
      && t3.pages.relations.n === 1 && t3.pages.relations.vis === 1 && t3.pages.relations.texts[0].indexOf('关联枢纽') >= 0, JSON.stringify(t3.pages));
    ok('T3c node-module-intro-fallback', t3.nodeIntro === '这个模块还没写说明。模块页左侧是节点目录树，右侧是节点内容：从这里开始浏览和整理知识。', JSON.stringify(t3.nodeIntro));
    ok('T3d strip-note-badge-explainer', !!stripNote && stripNote.indexOf('公开=任何人可打开') >= 0 && stripNote.indexOf('私有=要登录才能打开') >= 0, JSON.stringify(stripNote));

    /* ---- T4 诉求③：小按钮 title 覆盖枚举（无 title 有文本者 ⊆ 文字自明白名单） ---- */
    const untitled = {};
    for (const route of PAGES) {
      await p.evaluate(r => { const it = document.querySelector('.nav-item[data-route="' + r + '"]'); if (it) it.click(); }, route);
      await wait(900);
      const list = await p.evaluate(() => {
        const pg = document.querySelector('.page.active') || document.body;
        const vis = el => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
        const res = [];
        Array.from(pg.querySelectorAll('button,[role="button"],.zf-ext-chip')).filter(vis).forEach(el => {
          if (el.getAttribute('title') || el.closest('[title]')) return;
          const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
          if (t && t.length <= 30) res.push(t.slice(0, 30));
        });
        return Array.from(new Set(res));
      });
      untitled[route] = list;
    }
    /* 面板两视图补扫 */
    await p.evaluate(() => { const it = document.querySelector('.nav-item[data-route="dashboard"]'); if (it) it.click(); });
    await wait(600);
    await p.evaluate(() => { const x = document.getElementById('zfExtOpenPanel'); if (x) x.click(); });
    await wait(700);
    untitled['panel-add'] = await p.evaluate(() => {
      const vis = el => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && r.height > 0; };
      const res = [];
      Array.from(document.querySelectorAll('#zfExtPanel button')).filter(vis).forEach(el => {
        if (el.getAttribute('title') || el.closest('[title]')) return;
        const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
        if (t) res.push(t.slice(0, 30));
      });
      return Array.from(new Set(res));
    });
    await p.evaluate(() => { window.ZF_B400 && window.ZF_B400.setTab && window.ZF_B400.setTab('manage'); });
    await wait(600);
    untitled['panel-manage'] = await p.evaluate(() => {
      const vis = el => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && r.height > 0; };
      const res = [];
      Array.from(document.querySelectorAll('#zfExtPanel button')).filter(vis).forEach(el => {
        if (el.getAttribute('title') || el.closest('[title]')) return;
        const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
        if (t) res.push(t.slice(0, 30));
      });
      return Array.from(new Set(res));
    });
    const flat = Object.keys(untitled).reduce((a, k) => a.concat(untitled[k].map(x => k + '|' + x)), []);
    const offWhitelist = flat.filter(x => SELF_EVIDENT.indexOf(x.split('|')[1]) < 0);
    ok('T4 untitled-buttons-all-self-evident', offWhitelist.length === 0, JSON.stringify({ flat: flat, offWhitelist: offWhitelist }));

    /* ---- T5 防回潮 ---- */
    const t5 = await p.evaluate(() => {
      const cancel = document.querySelector('#zfExtCancel');
      return {
        cancelPresent: !!cancel,
        cancelVis: !!(cancel && cancel.getBoundingClientRect().height > 0),
        boxes: document.querySelectorAll('.zf-b400-catbox').length,
        tripped: window.ZF_B400 ? window.ZF_B400.tripped() : null
      };
    });
    ok('T5 no-regression-312-313-314', t5.cancelPresent && t5.cancelVis && t5.boxes === 3 && t5.tripped === false, JSON.stringify(t5));
    await p.evaluate(() => { const c = document.querySelector('#zfExtCancel'); if (c) c.click(); });
    await wait(300);

    /* ---- T8 零 JS 异常 ---- */
    ok('T8 zero-js-errors', errs.length === 0 && cerrs === 0, 'errs=' + JSON.stringify(errs.slice(0, 3)) + ' cerrs=' + cerrs);

    fs.writeFileSync('/tmp/b410_evidence.json', JSON.stringify({ t2_perPage: scanAll, panelHits: { add: addHits, manage: mgHits }, untitled: untitled, offWhitelist: offWhitelist, intros: intros, stripNote: stripNote, errs: errs }, null, 1));
  } else {
    ['T0a src-mod-b400-b410-anchors', 'T0b src-mod-tag-plain-label', 'T0c appjs-frozen-by-manifest', 'T0d mod-b400-in-manifest', 'T0e index-frozen',
      'T1a two-entry-buttons-on-page', 'T1b manage-entry-direct-to-manage-view', 'T1c mount-entry-direct-to-add-view',
      'T2 zero-bracket-enumeration-labels', 'T3a dashboard-three-card-intros', 'T3b five-section-page-intros', 'T3c node-module-intro-fallback', 'T3d strip-note-badge-explainer',
      'T4 untitled-buttons-all-self-evident', 'T5 no-regression-312-313-314', 'T8 zero-js-errors'].forEach(function (n) {
      ok(n, false, '红控基线无批410 实现（预期红）');
    });
  }
  await b.close(); srv.close();
  console.log((fails ? 'SMOKE_B410_FAIL ' + fails : 'SMOKE_B410_PASS') + ' (' + out.length + ' checks)');
  process.exit(fails ? 1 : 0);
})();
