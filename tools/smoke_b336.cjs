/* 批次三三六 冒烟（三合一：BUG-277 切模块树/正文不同步 + BUG-286 面试打开入口绕门面 + BUG-287 附件同步资料库）
   本地桩：静态服 + RPC/REST/Storage 桩（全部写操作只落桩内存，不触真库）。

   T0【源码锚】app.js zoResetNodeToModule/renderKnowledgeEmptyState/zoS336/zoQ336；mod-it17 syncMaterial+fn_material_add；
      mod-project preBindMarked；mod-it15 无 data-block-id 清 btools；index.html 冻结 290,394
   T1【区分·BUG-277】点 M_A 模块卡 → nodeId 复位首节点、树 2 行带 active、#nodeTitle 切新模块首节点
   T2【区分·BUG-277】点 M_B 空模块卡 → nodeId=null、树 0 行、#nodeTitle 空态「「M_B」暂无节点」、区块隐藏
   T3【区分·BUG-277】归属校验：current.nodeId 残留他模块节点 + render() → 回落（M_B 回 null 空态 / M_A 回首节点）
   T4【区分·BUG-277 并入观察】待确认区块进 DOM：N_A2 的 type='待确认' block 渲染 .zf-b336-qb + 徽标合并计数
   T5【区分·BUG-277 并入观察】无 data-block-id 的区块内 .zf15-btools 被清（残留会被清掉，改错节点属性防线）
   T6【区分·BUG-287】真实上传链（点上传按钮 → file chooser → storage POST → fn_attachment_register）：
      fn_material_add（p_title=附件名、p_type=image）+ fn_material_link（p_node、relation=derived）落桩
   T7【区分·BUG-286】真实点击 data-m7-act=open-session 元素 → fn_event_add interview_open 落库（轻量复验，详测 smoke_b302 T8）
   T8【不变量】全程零 JS 异常

   跑法：node tools/smoke_b336.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=<修复前基线目录>（git archive f5c9c36 构造），T1~T7 预期红且全程不中断，T0/T8 绿。 */
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let APPJS = '', MIT17 = '', MPROJ = '', MIT15 = '', INDEX = null;
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { MIT17 = fs.readFileSync(path.join(DIST, 'app', 'mod-it17.js'), 'utf8'); } catch (e) { }
try { MPROJ = fs.readFileSync(path.join(DIST, 'app', 'mod-project.js'), 'utf8'); } catch (e) { }
try { MIT15 = fs.readFileSync(path.join(DIST, 'app', 'mod-it15.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9850 + Math.floor(Math.random() * 100)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const wait = ms => new Promise(r => setTimeout(r, ms));

const M_A = 'm336a000-0000-4000-8000-0000000000a1';
const M_B = 'm336b000-0000-4000-8000-0000000000b1';
const N_A1 = 'n336a000-0000-4000-8000-00000000a1';
const N_A2 = 'n336a000-0000-4000-8000-00000000a2';
const S36 = 's3360000-0000-4000-8000-0000000000s1';
const MAT_ID = 'mat33600-0000-4000-8000-00000000m1';

const ATT_CALLS = [];   /* fn_attachment_register 落桩 */
const MAT_CALLS = [];   /* fn_material_add / fn_material_link 落桩 */
const EVENT_CALLS = []; /* fn_event_add 落桩 */

const RPCS = {
  fn_stats: () => ({ modules: 2, nodes: 2, blocks: 1, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 }, fn_relation_repairs: { items: [] },
  fn_interview_search: { total: 0, items: [] },
  fn_module_impact: { nodes: 2, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_attachment_list: () => ({ total: 0, items: [], storageReady: true }),
  fn_attachment_register: (b) => { ATT_CALLS.push(JSON.parse(b || '{}')); return { ok: true }; },
  fn_material_add: (b) => { MAT_CALLS.push({ fn: 'fn_material_add', body: JSON.parse(b || '{}') }); return { id: MAT_ID }; },
  fn_material_link: (b) => { MAT_CALLS.push({ fn: 'fn_material_link', body: JSON.parse(b || '{}') }); return { ok: true }; },
  fn_event_add: (b) => { EVENT_CALLS.push(JSON.parse(b || '{}')); return { ok: true }; },
  fn_node_open: () => ({ ok: true }),
};
function pick(view) {
  if (view === 'v_nodes') return [
    { id: N_A1, module_id: M_A, parent_id: null, number: '1', title: '批336节点甲', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
    { id: N_A2, module_id: M_A, parent_id: null, number: '2', title: '批336节点乙', sort_index: 2, rev: 1, status: '在学', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: M_A, name: '批336模块甲', intro: 'x', node_count: 2, block_count: 1, done_count: 1, sort_index: 1 },
    { module_id: M_B, name: '批336空模块', intro: 'y', node_count: 0, block_count: 0, done_count: 0, sort_index: 2 }];
  if (view === 'v_node_ext') return [{ id: N_A1, node_role: '普通', rev: 1 }, { id: N_A2, node_role: '普通', rev: 1 }];
  if (view === 'v_blocks') return [
    { id: 'bk336001', node_id: N_A2, type: '待确认', title: '口径争议点', content: 'XX 指标与 YY 口径不一致，待与工艺确认后落结论。', sort_index: 1, rev: 1, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_events') return [];
  return [];
}

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/storage/v1/')) { return J({}); } /* 桩：上传/删除一律 200 */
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

srv.listen(PORT, '127.0.0.1');

const out = [];
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };
let fails = 0;

(async () => {
  /* ---- T0 源码锚（不进浏览器） ---- */
  ok('T0a app.js 切模块复位锚（zoResetNodeToModule/renderKnowledgeEmptyState/门面分发 zoS336/zoQ336）',
    APPJS.includes('function zoResetNodeToModule') && APPJS.includes('function renderKnowledgeEmptyState') &&
    APPJS.includes('zoS336') && APPJS.includes('zoQ336'));
  ok('T0b mod-it17 附件同步锚（syncMaterial + fn_material_add/fn_material_link）',
    MIT17.includes('function syncMaterial') && MIT17.includes('fn_material_add') && MIT17.includes('fn_material_link'));
  ok('T0c mod-project hookM7 标记转移锚（preBindMarked）', MPROJ.includes('preBindMarked'));
  ok('T0d mod-it15 btools 清理锚', MIT15.length > 0 && /function pruneStaleBtools/.test(MIT15) && /pruneStaleBtools\(\); \/\* 批336/.test(MIT15));
  ok('T0e index.html 冻结基线未动', INDEX && INDEX.length === 290394, INDEX && INDEX.length);

  const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
  const page = await browser.newPage();
  const jsErrs = [];
  page.on('pageerror', e => jsErrs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/net::|favicon|404/.test(m.text())) jsErrs.push('console: ' + m.text()); });

  await page.goto('http://localhost:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput'), { timeout: 60000 });
  await page.type('#lockEmailInput', 'a@b.c');
  await page.type('#lockPasswordInput', 'x');
  await page.click('#unlockBtn');
  await page.waitForFunction(() => !document.body.classList.contains('zf-locked'), { timeout: 60000 });
  await page.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 120000 });
  await page.evaluate(() => { window.ZF_MOD.api.nav('dashboard'); });
  await wait(1500);

  const state = () => page.evaluate(() => {
    const api = window.ZF_MOD.api;
    const tree = document.querySelector('#page-knowledge .tree-list');
    return {
      moduleId: api.current.moduleId, nodeId: api.current.nodeId,
      treeRows: tree ? tree.querySelectorAll('.tree-node').length : -1,
      treeActive: tree && tree.querySelector('.tree-node.active') ? tree.querySelector('.tree-node.active').dataset.nodeId : null,
      nodeTitle: (document.querySelector('#nodeTitle') || {}).textContent || '',
      nodeModule: (document.querySelector('#nodeModuleName') || {}).textContent || '',
      blocksHidden: Array.from(document.querySelectorAll('#page-knowledge .knowledge-block')).map(b => ({ hid: !!b.hidden, bid: b.getAttribute('data-block-id') || '' }))
    };
  });

  /* ---- T1 点 M_A 模块卡：复位到首节点，树/正文同步。前置 nodeId=N_A2 制造残留，
     修复前点卡只换 moduleId 不清 nodeId → 渲染乙；修复后复位首节点甲 ---- */
  await page.evaluate((nid) => { window.ZF_MOD.api.current.nodeId = nid; }, N_A2);
  await page.evaluate((mid) => {
    const card = document.querySelector('#page-dashboard .module-grid .module-card[data-module-id="' + mid + '"]');
    if (card) card.click();
  }, M_A);
  await wait(600);
  let s = await state();
  ok('T1a 点 M_A 卡 → nodeId 复位首节点 N_A1、树 2 行、active 在首节点',
    s.moduleId === M_A && s.nodeId === N_A1 && s.treeRows === 2 && s.treeActive === N_A1,
    JSON.stringify(s));
  ok('T1b #nodeTitle 切到新模块首节点正文', /批336节点甲/.test(s.nodeTitle), JSON.stringify(s.nodeTitle));

  /* ---- T2 点 M_B 空模块卡：空态清理 ---- */
  await page.evaluate(() => { window.ZF_MOD.api.nav('dashboard'); });
  await wait(400);
  await page.evaluate((mid) => {
    const card = document.querySelector('#page-dashboard .module-grid .module-card[data-module-id="' + mid + '"]');
    if (card) card.click();
  }, M_B);
  await wait(600);
  s = await state();
  ok('T2a 点 M_B 空模块卡 → nodeId=null、树 0 行', s.moduleId === M_B && s.nodeId === null && s.treeRows === 0, JSON.stringify(s));
  ok('T2b #nodeTitle 空态「「批336空模块」暂无节点」', /「批336空模块」暂无节点/.test(s.nodeTitle), JSON.stringify(s.nodeTitle));
  ok('T2c 空态下所有区块均无残留 data-block-id（防跨节点串写；非固定区块允许显示但内容已清空）',
    s.blocksHidden.length > 0 && s.blocksHidden.every(b => !b.bid) && s.blocksHidden.filter(b => b.hid).length >= 5, JSON.stringify(s.blocksHidden));

  /* ---- T3 归属校验：nodeId 残留他模块节点 → render() 回落 ---- */
  await page.evaluate(() => {
    const api = window.ZF_MOD.api;
    api.current.moduleId = 'm336b000-0000-4000-8000-0000000000b1';
    api.current.nodeId = 'n336a000-0000-4000-8000-00000000a1'; /* 残留：属 M_A */
    api.render();
  });
  await wait(600);
  s = await state();
  ok('T3a 残留他模块 nodeId → renderKnowledge 校验回落空态（M_B 无首节点）',
    s.nodeId === null && /「批336空模块」暂无节点/.test(s.nodeTitle), JSON.stringify(s));
  await page.evaluate(() => {
    const api = window.ZF_MOD.api;
    api.current.moduleId = 'm336a000-0000-4000-8000-0000000000a1';
    api.current.nodeId = 'not-a-node-336'; /* 残留：不存在 */
    api.render();
  });
  await wait(600);
  s = await state();
  ok('T3b 残留不存在 nodeId → 回落 M_A 首节点', s.nodeId === N_A1 && /批336节点甲/.test(s.nodeTitle), JSON.stringify(s));
  /* ---- T3c 跨模块 openNode 同步 moduleId（线上 tests/smoke M3-2 实证回归防线）---- */
  await page.evaluate(() => {
    const api = window.ZF_MOD.api;
    api.current.moduleId = 'm336b000-0000-4000-8000-0000000000b1'; /* 停在空模块 M_B */
    api.current.nodeId = null;
    api.render();
  });
  await wait(400);
  await page.evaluate((nid) => { window.ZF_MOD.api.openNode(nid); }, N_A1); /* 属 M_A 的节点 */
  await wait(800);
  s = await state();
  ok('T3c 跨模块 openNode → moduleId 同步为 M_A、nodeId=N_A1、树 2 行、标题=节点甲',
    s.moduleId === M_A && s.nodeId === N_A1 && s.treeRows === 2 && /批336节点甲/.test(s.nodeTitle), JSON.stringify(s));

  /* ---- T4 待确认区块进 DOM（D.blocks 有、DOM 此前无）---- */
  await page.evaluate((nid) => { window.ZF_MOD.api.openNode(nid); }, N_A2);
  await wait(800);
  const qb = await page.evaluate(() => {
    const sec = document.querySelector('#block-pending');
    const rows = sec ? sec.querySelectorAll('.zf-b336-qb').length : -1;
    const badge = sec ? ((sec.querySelector('.block-head .badge') || {}).textContent || '') : '';
    return { rows, badge };
  });
  ok('T4a N_A2 待确认区块渲染进 DOM（.zf-b336-qb 1 行）', qb.rows === 1, JSON.stringify(qb));
  ok('T4b 徽标合并计数（D.pending 0 + 待确认区块 1 = 1 条）', /1\s*条/.test(qb.badge), JSON.stringify(qb));

  /* ---- T5 无 data-block-id 的区块内 .zf15-btools 被清 ---- */
  await page.evaluate(() => {
    /* 切空模块（区块隐藏+解绑 data-block-id），塞假 btools，render() 后 it15 应清掉 */
    window.ZF_MOD.api.current.moduleId = 'm336b000-0000-4000-8000-0000000000b1';
    window.ZF_MOD.api.render();
  });
  await wait(600);
  const t5b = await page.evaluate(() => {
    const sec = document.querySelector('#block-pending');
    if (!sec) return { seeded: false };
    const el = document.createElement('div');
    el.className = 'zf15-btools'; el.textContent = 't5fake';
    sec.appendChild(el);
    window.ZF_MOD.api.render();
    return { seeded: true };
  });
  await wait(600);
  const t5c = await page.evaluate(() => {
    const secs = Array.from(document.querySelectorAll('#page-knowledge .knowledge-block'));
    return secs.map(sec => ({ bid: sec.getAttribute('data-block-id') || '', btools: sec.querySelectorAll('.zf15-btools').length }));
  });
  ok('T5 无 data-block-id 区块内 .zf15-btools 残留被 render 清掉',
    t5b.seeded && t5c.every(x => x.bid || x.btools === 0), JSON.stringify(t5c));

  /* ---- T6 BUG-287 真实上传链 → 附件同步资料库 ---- */
  await page.evaluate((nid) => { window.ZF_MOD.api.current.moduleId = 'm336a000-0000-4000-8000-0000000000a1'; window.ZF_MOD.api.openNode(nid); }, N_A2);
  await wait(1500); /* 等 it17 refresh → ST.status OK → 上传按钮注入 */
  const btn = await page.$('#page-knowledge [data-zf17-act="pick"]');
  if (!btn) {
    ok('T6a 上传按钮在场（it17 status OK）', false, 'pick button not found');
  } else {
    ok('T6a 上传按钮在场（it17 status OK）', true);
    const tmpf = path.join(os.tmpdir(), 'b336att.png');
    fs.writeFileSync(tmpf, Buffer.from('89504e470d0a1a0a0000000d494844520000000100000001080600000' + '05f19c47', 'hex')); /* 1x1 PNG 头 */
    const attBefore = ATT_CALLS.length;
    const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 8000 }), btn.click()]);
    await chooser.accept([tmpf]);
    await wait(3000); /* storage 上传 → register → syncMaterial 异步链 */
    const reg = ATT_CALLS.slice(attBefore);
    const adds = MAT_CALLS.filter(c => c.fn === 'fn_material_add');
    const links = MAT_CALLS.filter(c => c.fn === 'fn_material_link');
    ok('T6b 上传链落 fn_attachment_register', reg.length === 1 && reg[0].p_node === N_A2, JSON.stringify(reg));
    ok('T6c 附件登记成功 → fn_material_add（标题=附件名、p_type=image）',
      adds.length === 1 && adds[0].body.p_title === 'b336att.png' && adds[0].body.p_type === 'image',
      JSON.stringify(adds.map(c => c.body)));
    ok('T6d 资料写入 → fn_material_link 挂到上传节点（relation=derived）',
      links.length === 1 && links[0].body.p_node === N_A2 && links[0].body.p_relation === 'derived' && links[0].body.p_material === MAT_ID,
      JSON.stringify(links.map(c => c.body)));
  }

  /* ---- T7 BUG-286 轻量复验：真实点击 open-session → interview_open 落库 ---- */
  const evBefore = EVENT_CALLS.length;
  await page.evaluate((sid) => {
    const el = document.createElement('div');
    el.id = 'zfT7Row';
    el.setAttribute('data-m7-act', 'open-session');
    el.setAttribute('data-m7-id', sid);
    el.textContent = 'T7 冒烟场次行';
    el.style.cssText = 'position:fixed;top:8px;left:8px;z-index:9999;padding:6px;background:#fff;cursor:pointer';
    document.body.appendChild(el);
  }, S36);
  await page.click('#zfT7Row');
  await wait(900);
  const ivCalls = EVENT_CALLS.slice(evBefore).filter(c => c.p_action === 'interview_open' && c.p_id === S36);
  ok('T7 真实点击 open-session → interview_open 落库（经 b302 门面）',
    ivCalls.length === 1 && ivCalls[0].p_object === 'interview', JSON.stringify(EVENT_CALLS.slice(evBefore)));

  /* ---- T8 不变量 ---- */
  ok('T8 全程零 JS 异常', jsErrs.length === 0, jsErrs.slice(0, 3).join(' || '));

  await browser.close();
  srv.close();
  console.log(fails === 0 ? 'SMOKE_B336_ALL_PASS (' + out.length + ' 断言)' : 'SMOKE_B336_FAILS=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('SMOKE_B336_CRASH', e); try { srv.close(); } catch (_) {} process.exit(2); });
