/* 批次二三六 冒烟（任务 7718941484942101493）：BUG-214 枢纽取数节点指示/切换 + BUG-216 关联删除三处入口（mod-b236，零 SQL，index.html 冻结未动）
   T0 【区分】源码断言：mod-b236.js 存在且含 zfB236NodeBar/confirmDelete/inboundByGroup；app.js 注册 'b236'
   T0b【两侧不变量】index.html 冻结基线未动（289,862 B + sha256 d61e0c21…）
   T1 【区分·BUG-214 假空态】openNode 甲(1 节点甲)后进枢纽 → #zfB236NodeBar 常驻且显示「当前取数节点：1 节点甲」；
       矛盾待裁决组计数 0（旧版无节点条=假空态无从感知取数口径，本条验「指示」）
   T2 【区分·BUG-214 切换】select 直切 2.2 → bar 强改「2.2 节点乙二」+ 矛盾组计数 1（旧版无切换入口，red）
   T3 【区分·BUG-214 129b 旁证】切 2.1 → 矛盾组计数 0 但空态下出现「另有 1 条此类型入边，见『被引用』组」提示
       + 被引用组计数 2（旧版空态只有「暂无矛盾待裁决」、0 与被引用 2 自相矛盾，red）
   T4 【区分·BUG-216 行内入口】枢纽行（含被引用组行）[data-zf-b236-del] 删除按钮齐备；点删除 → zfB236DelModal 二次确认
       → 取消 → 关联仍在
   T5 【区分·BUG-216 编辑弹窗脚】点行内「编辑」→ #zfRelEditModal 弹窗脚有「删除关联」→ 点开二次确认（含两端标题与类型）
   T6 【区分·BUG-216 删除链路】对上游依赖关联走完整删除 → mock fn_relation_delete 收到 p_relation → 刷新后行消失 + 被引用计数 1
   T7 【两侧不变量】it14 编辑按钮回归仍在（[data-zf-rel-edit]）
   T8 【两侧不变量】ZF_B236 门面（version=b236）+ 全程零 JS 异常
   跑法：node tools/smoke_b236.cjs（SMOKE_DIST 默认 .. 即仓库根；
       红控 SMOKE_DIST=../../dist_before（相对 tools/ 上两级——路径错会静默 404 全站假红，批127 教训），
       T0/T1/T2/T3/T4/T5/T6 预期红且全程不中断，T0b/T7/T8 两侧皆绿） */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let SRC = '', APPJS = '', INDEX = '';
try { SRC = fs.readFileSync(path.join(DIST, 'app', 'mod-b236.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9700 + Math.floor(Math.random() * 200)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const M1 = 'm2360000-0000-4000-8000-000000000001';
const M2 = 'm2360000-0000-4000-8000-000000000002';
const N_A = 'n2360000-0000-4000-8000-00000000a01'; /* 1 节点甲（模块一）——「最近打开的不是目标节点」*/
const N_21 = 'n2360000-0000-4000-8000-00000000b21'; /* 2.1 节点乙一（模块二）*/
const N_22 = 'n2360000-0000-4000-8000-00000000b22'; /* 2.2 节点乙二（模块二）*/
const R_CONFLICT = 'r2360000-0000-4000-8000-0000000c01'; /* 矛盾待裁决 2.2→2.1（B176 夹具同构）*/
const R_UP = 'r2360000-0000-4000-8000-0000000c02';        /* 上游依赖 1→2.1 */

const NODES = [
  { id: N_A, module_id: M1, parent_id: null, number: '1', title: '节点甲', sort_index: 1, rev: 1,
    status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
  { id: N_21, module_id: M2, parent_id: null, number: '2.1', title: '节点乙一', sort_index: 1, rev: 1,
    status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
  { id: N_22, module_id: M2, parent_id: null, number: '2.2', title: '节点乙二', sort_index: 2, rev: 1,
    status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }
];
let RELS = [
  { id: R_CONFLICT, type: '矛盾待裁决', from_node: N_22, to_node: N_21, note: 'B176同构夹具（验后删除）',
    from_title: '节点乙二', to_title: '节点乙一', from_number: '2.2', to_number: '2.1',
    extra: {}, created_at: iso(86400e3), note_updated_at: null, invalidated_at: null, invalidated_reason: null,
    verdict: null, verdict_at: null, dimension: null, dims: null, interface: null },
  { id: R_UP, type: '上游依赖', from_node: N_A, to_node: N_21, note: '甲依赖乙一',
    from_title: '节点甲', to_title: '节点乙一', from_number: '1', to_number: '2.1',
    extra: {}, created_at: iso(9 * 86400e3), note_updated_at: null, invalidated_at: null, invalidated_reason: null,
    verdict: null, verdict_at: null, dimension: null, dims: null, interface: null }
];
const delCalls = [];
const RPCS = {
  fn_stats: () => ({ modules: 2, nodes: 3, blocks: 0, relations: 2, pendingItems: 0, versions: 0, statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 }, fn_version_list: { items: [] },
  fn_search: { groups: {}, items: [], total: 0 }, fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_module_impact: { nodes: 3, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_relation_extra_keys: () => ({ keys: ['conflict', 'a_value', 'b_value', 'deadline', 'confidence', 'meta', 'verdict', 'verdict_at'] }),
  fn_relation_delete: (body) => { delCalls.push(body); RELS = RELS.filter(r => String(r.id) !== String(body && body.p_relation)); return { ok: true, deleted: true }; },
  fn_relation_update: () => ({ ok: true }),
  fn_relation_extra_set: () => ({ ok: true })
};
function pick(view, query) {
  const qy = query || '';
  if (view === 'v_nodes') {
    if (/deleted_at=not\.is\.null/.test(qy)) return [];
    return NODES;
  }
  if (view === 'v_module_stats') return [
    { module_id: M1, name: '模块一', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 },
    { module_id: M2, name: '模块二', intro: 'y', node_count: 2, block_count: 0, done_count: 0, sort_index: 2 }];
  if (view === 'v_node_ext') return NODES.map(n => ({ id: n.id, node_role: '普通', rev: n.rev }));
  if (view === 'v_relations') return RELS.slice().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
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
  ok('T0 src-mod-b236', SRC.indexOf('zfB236NodeBar') >= 0 && SRC.indexOf('confirmDelete') >= 0 && SRC.indexOf('inboundByGroup') >= 0, 'mod-b236.js 缺关键锚');
  ok('T0 src-register', APPJS.indexOf("'b236'") >= 0, 'app.js 未注册 b236');
  ok('T0b index-frozen', INDEX && INDEX.length === 289862 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('d61e0c21') === 0, INDEX ? 'len=' + INDEX.length : 'no index');

  async function gotoPage(hash) {
    await p.goto(`http://localhost:${PORT}/${hash}`, { waitUntil: 'networkidle2', timeout: 30000 });
    try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
    await wait(900);
  }
  const txt = sel => p.$eval(sel, e => e.textContent.trim()).catch(() => null);
  const groupCount = name => p.evaluate((gname) => {
    const gs = Array.from(document.querySelectorAll('#page-relations .relation-group'));
    for (const g of gs) {
      const h = g.querySelector('.relation-group-head h3');
      if (h && h.textContent.indexOf(gname) >= 0) { const sm = g.querySelector('.relation-group-head small'); return sm ? sm.textContent : null; }
    }
    return null;
  }, name).catch(() => null);

  await gotoPage('#dashboard');
  /* 先打开节点甲 → current.nodeId=甲（「最近打开的不是目标」场景），再从枢纽直入 */
  await p.evaluate((nid) => { window.ZF_MOD.api.openNode(nid); }, N_A);
  await wait(1200);
  await p.evaluate(() => { window.ZF_MOD.api.nav('relations'); });
  await wait(1200);
  const barA = await p.$('#zfB236NodeBar');
  const barTxt = barA ? await txt('#zfB236NodeBar') : null;
  ok('T1 bar-exists', !!barA, '无 #zfB236NodeBar');
  ok('T1 bar-cur-node', !!barTxt && barTxt.indexOf('当前取数节点') >= 0 && barTxt.indexOf('1 节点甲') >= 0, barTxt);
  ok('T1 conflict-group-0', (await groupCount('矛盾待裁决')) === '0', '矛盾组计数≠0');
  const selEl = await p.$('#zfB236NodeSel');
  ok('T1 sel-exists', !!selEl, '无切换 select');

  /* T2 切换到 2.2 → 矛盾组 1 */
  if (selEl) {
    await p.select('#zfB236NodeSel', N_22);
    await wait(1500);
    const barTxt2 = await txt('#zfB236NodeBar');
    ok('T2 bar-switched', !!barTxt2 && barTxt2.indexOf('2.2 节点乙二') >= 0, barTxt2);
    ok('T2 conflict-group-1', (await groupCount('矛盾待裁决')) === '1', '切 2.2 后矛盾组计数≠1');
  } else { ok('T2 bar-switched', false, 'skip'); ok('T2 conflict-group-1', false, 'skip'); }

  /* T3 切换到 2.1 → 矛盾组 0 + 入边提示；被引用 2 */
  const selEl2 = await p.$('#zfB236NodeSel');
  if (selEl2) {
    await p.select('#zfB236NodeSel', N_21);
    await wait(1500);
    const hint = await p.$eval('#page-relations .relation-group .zf-b236-inhint', e => e.textContent).catch(() => null);
    ok('T3 conflict-group-0', (await groupCount('矛盾待裁决')) === '0', '切 2.1 后矛盾组计数≠0');
    ok('T3 inbound-hint', !!hint && hint.indexOf('另有 1 条此类型的入边') >= 0 && hint.indexOf('被引用') >= 0, hint);
    ok('T3 inbound-count-2', (await groupCount('被引用')) === '2', '被引用组计数≠2');
  } else { ok('T3 conflict-group-0', false, 'skip'); ok('T3 inbound-hint', false, 'skip'); ok('T3 inbound-count-2', false, 'skip'); }

  /* T4 行内删除按钮 + 二次确认取消 */
  const delBtn = await p.$('#page-relations [data-zf-b236-del]');
  ok('T4 row-del-btn', !!delBtn, '行内无删除按钮');
  if (delBtn) {
    await delBtn.click();
    await wait(500);
    const modal = await p.$('#zfB236DelModal');
    const mtxt = modal ? await (await p.$('#zfB236DelModal')).evaluate(e => e.textContent) : null;
    ok('T4 confirm-modal', !!modal && mtxt.indexOf('删除关联') >= 0 && mtxt.indexOf('不可恢复') >= 0, mtxt);
    const noBtn = await p.$('#zfB236DelModal [data-b236-del="no"]');
    if (noBtn) { await noBtn.click(); await wait(400); }
    const modalGone = !(await p.$('#zfB236DelModal'));
    const still = await p.evaluate((rid) => (window.ZF_MOD.api.D.relations || []).some(r => String(r.id) === rid), R_CONFLICT);
    ok('T4 cancel-keeps', modalGone && still, '取消后关联应仍在');
  } else { ok('T4 confirm-modal', false, 'skip'); ok('T4 cancel-keeps', false, 'skip'); }

  /* T5 编辑弹窗脚「删除关联」 */
  const editBtn = await p.$('#page-relations [data-zf-rel-edit]');
  ok('T7 it14-edit-regression', !!editBtn, 'it14 编辑按钮回归缺失');
  let modalFootDel = false;
  if (editBtn) {
    await editBtn.click();
    await wait(800);
    const em = await p.$('#zfRelEditModal');
    if (em) {
      const footDel = await p.$('#zfRelEditModal [data-zf-b236-edit-del]');
      if (footDel) {
        await footDel.click();
        await wait(500);
        const m2 = await p.$('#zfB236DelModal');
        const m2txt = m2 ? await m2.evaluate(e => e.textContent) : null;
        modalFootDel = !!m2 && m2txt.indexOf('节点乙') >= 0 && (m2txt.indexOf('→') >= 0);
        if (m2) { const nb = await p.$('#zfB236DelModal [data-b236-del="no"]'); if (nb) { await nb.click(); await wait(300); } }
      }
      const closeBtn = await p.$('#zfRelEditModal [data-zf-rel-edit-close]');
      if (closeBtn) { await closeBtn.click(); }
    }
  }
  ok('T5 editmodal-del', modalFootDel, '编辑弹窗脚删除链路不通');
  /* 强制清场：编辑弹窗与删除确认弹窗务必关净，避免遮罩挡住 T6 的行内点击 */
  await p.evaluate(() => {
    const em = document.getElementById('zfRelEditModal'); if (em) em.hidden = true;
    const dm = document.getElementById('zfB236DelModal'); if (dm && dm.parentNode) dm.parentNode.removeChild(dm);
  });
  await wait(400);

  /* T6 完整删除上游依赖关联（真实点删按钮→确认→RPC→刷新） */
  const before = (await p.evaluate(() => (window.ZF_MOD.api.D.relations || []).length));
  const delBtn2 = await p.$('#page-relations [data-zf-b236-del="' + R_UP + '"]');
  if (delBtn2) {
    await delBtn2.click(); await wait(400);
    const yes = await p.$('#zfB236DelModal [data-b236-del="yes"]');
    if (yes) { await yes.click(); await wait(1600); }
  }
  const afterDel = await p.evaluate(() => (window.ZF_MOD.api.D.relations || []).length);
  ok('T6 rpc-called', delCalls.some(c => String(c && c.p_relation) === R_UP), JSON.stringify(delCalls));
  ok('T6 row-gone', afterDel === before - 1, 'before=' + before + ' after=' + afterDel);
  ok('T6 inbound-count-1', (await groupCount('被引用')) === '1', '删除后被引用计数≠1');

  /* T8 门面 + 零异常 */
  const ver = await p.evaluate(() => (window.ZF_B236 && window.ZF_B236.version) || null);
  ok('T8 facade', ver === 'b236', ver);
  ok('T8 zero-js-errors', errs.length === 0, errs.join(' || ').slice(0, 300));

  await b.close(); srv.close();
  console.log(out.join('\n'));
  console.log((fails ? 'SMOKE_B236_FAIL ' + fails : 'SMOKE_B236_PASS') + ' (' + (out.length) + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
