/* 批次二四六 冒烟（BUG-245 入口B 确认弹窗被编辑弹窗遮罩 z:100 压盖，真实点击全落遮罩，删除流程死胡同）
   修法（方案①，mod-core U.openModal）：开窗时按「在场可见浮层（.zfmod-backdrop/.modal-backdrop，[hidden] 排除）
   computed z-index 最大值 +1」内联提层——后开浮层永远压先开；无更高层在场时保持 CSS 基线 80（单抽屉/侧栏语义零变化）。

   T0 【区分】源码断言：mod-core.js U.openModal 含 BUG-245 提层逻辑（zTop 扫描 + 内联 zIndex）
   T0b【两侧不变量】index.html 冻结基线未动（289,862 B + sha256 d61e0c21…）
   T1 【区分·可见性前置判据】入口B：编辑弹窗开着 → 脚注「删除关联」→ #zfB236DelModal 出现，
       其 computed z-index > 100（旧版恒 80）；取消/删除按钮 elementFromPoint 中心命中按钮自身
       （旧版命中 .modal-backdrop=编辑弹窗遮罩，真实点击全被拦截）；display≠none 且渲染高度>0
   T2 【区分·取消链路】真实坐标点「取消」→ 确认弹窗关闭，#zfRelEditModal 仍开着（回到编辑弹窗不卡死）
   T3 【区分·入口B 全链路】再开确认弹窗 → 真实坐标点「删除」→ fn_relation_delete 收到 p_relation →
       确认弹窗与编辑弹窗均关闭 → 刷新后关联消失
   T4 【区分·入口A 回归】行内删除真实坐标点击全链路 → fn_relation_delete → 行消失；此时编辑弹窗在 DOM
       但 [hidden] → 确认弹窗 computed z-index 应为 '80'（提层不对 hidden 层误伤，基线语义不变）
   T5 【区分·层级机制】通用叠放：冻结弹窗可见时 U.openModal 新抽屉 computed z-index = 101；
       无冻结弹窗时新抽屉 computed z-index = '80'（不设内联）；新抽屉 elementFromPoint 命中自身
   T6 【两侧不变量】ZF_B236 门面在位 + it14 编辑按钮回归 + 全程零 JS 异常

   跑法：node tools/smoke_b246.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=../../dist_b246_pre（相对 tools/ 上两级，先复制修复前基线），
       T1/T2/T3/T4/T5 预期红且全程不中断，T0/T0b/T6 两侧皆绿 */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let SRC = '', APPJS = '', INDEX = '';
try { SRC = fs.readFileSync(path.join(DIST, 'app', 'mod-core.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9700 + Math.floor(Math.random() * 200)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const M1 = 'm2460000-0000-4000-8000-000000000001';
const M2 = 'm2460000-0000-4000-8000-000000000002';
const N_A = 'n2460000-0000-4000-8000-0000000000a01'; /* 1 节点甲 */
const N_21 = 'n2460000-0000-4000-8000-0000000000b21'; /* 2.1 节点乙一 */
const R_CONFLICT = 'r2460000-0000-4000-8000-00000000c01'; /* 矛盾待裁决 2.1→1（入口B 删除目标） */
const R_UP = 'r2460000-0000-4000-8000-00000000c02';        /* 上游依赖 1→2.1（入口A 删除目标） */

const NODES = [
  { id: N_A, module_id: M1, parent_id: null, number: '1', title: '节点甲', sort_index: 1, rev: 1,
    status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
  { id: N_21, module_id: M2, parent_id: null, number: '2.1', title: '节点乙一', sort_index: 1, rev: 1,
    status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }
];
let RELS = [
  { id: R_CONFLICT, type: '矛盾待裁决', from_node: N_21, to_node: N_A, note: '批246 夹具（验后删除）',
    from_title: '节点乙一', to_title: '节点甲', from_number: '2.1', to_number: '1',
    extra: {}, created_at: iso(86400e3), note_updated_at: null, invalidated_at: null, invalidated_reason: null,
    verdict: null, verdict_at: null, dimension: null, dims: null, interface: null },
  { id: R_UP, type: '上游依赖', from_node: N_A, to_node: N_21, note: '甲依赖乙一',
    from_title: '节点甲', to_title: '节点乙一', from_number: '1', to_number: '2.1',
    extra: {}, created_at: iso(9 * 86400e3), note_updated_at: null, invalidated_at: null, invalidated_reason: null,
    verdict: null, verdict_at: null, dimension: null, dims: null, interface: null }
];
const delCalls = [];
const RPCS = {
  fn_stats: () => ({ modules: 2, nodes: 2, blocks: 0, relations: 2, pendingItems: 0, versions: 0, statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 }, fn_version_list: [],
  fn_search: { groups: {}, items: [], total: 0 }, fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_module_impact: { nodes: 2, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_relation_extra_keys: () => ({ keys: ['conflict', 'a_value', 'b_value', 'deadline', 'confidence', 'meta', 'verdict', 'verdict_at'] }),
  fn_relation_delete: (body) => { delCalls.push(body); RELS = RELS.filter(r => String(r.id) !== String(body && body.p_relation)); return { ok: true, deleted: true }; },
  fn_relation_update: () => ({ ok: true }),
  fn_relation_extra_set: () => ({ ok: true })
};
function pick(view) {
  if (view === 'v_nodes') return NODES;
  if (view === 'v_module_stats') return [
    { module_id: M1, name: '模块一', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 },
    { module_id: M2, name: '模块二', intro: 'y', node_count: 1, block_count: 0, done_count: 0, sort_index: 2 }];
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
  ok('T0 src-mod-core-zstack', SRC.indexOf('zTop') >= 0 && SRC.indexOf('批246（BUG-245）') >= 0 && SRC.indexOf('wrap.style.zIndex') >= 0, 'mod-core.js U.openModal 缺 BUG-245 提层锚');
  ok('T0 src-register', APPJS.indexOf("'core'") >= 0 || SRC.length > 0, 'core 装载锚');
  ok('T0b index-frozen', INDEX && INDEX.length === 289862 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('d61e0c21') === 0, INDEX ? 'len=' + INDEX.length : 'no index');

  async function gotoPage(hash) {
    await p.goto(`http://localhost:${PORT}/${hash}`, { waitUntil: 'networkidle2', timeout: 30000 });
    try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
    await wait(900);
  }
  const txt = sel => p.$eval(sel, e => e.textContent.trim()).catch(() => null);

  /* 可见性前置判据（KM 口径）：先量计算样式+渲染高度+视口内盒+elementFromPoint 命中，再真实坐标点击 */
  async function visPre(sel) {
    return p.evaluate((s) => {
      const el = document.querySelector(s);
      if (!el) return { found: false };
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      return {
        found: true, display: cs.display, h: Math.round(r.height), w: Math.round(r.width),
        inView: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth,
        hitSelf: !!hit && (hit === el || (el.contains && el.contains(hit))),
        hitTag: hit ? hit.tagName + '.' + (hit.className || '').toString().slice(0, 40) : null,
        cx: Math.round(cx), cy: Math.round(cy), z: cs.zIndex
      };
    }, sel).catch(e => ({ found: false, err: String(e) }));
  }
  async function realClick(sel) {
    const v = await visPre(sel);
    if (!v.found || !v.hitSelf) return { clicked: false, vis: v };
    await p.mouse.click(v.cx, v.cy);
    return { clicked: true, vis: v };
  }

  await gotoPage('#dashboard');
  await p.evaluate(() => { window.ZF_MOD.api.nav('relations'); });
  await wait(1200);

  /* ---- T1 入口B：编辑弹窗开着 → 脚注删除 → 确认弹窗可见性与可点性 ---- */
  const editBtn = await p.$('#page-relations [data-zf-rel-edit="' + R_CONFLICT + '"]');
  ok('T6 it14-edit-regression', !!editBtn, 'it14 编辑按钮回归缺失');
  let visCancel = { found: false }, visYes = { found: false }, zConfirm = '80';
  if (editBtn) {
    await editBtn.click(); await wait(800); /* 编辑弹窗打开（z:100 可见，此层此刻在顶，可直点） */
    const emVisible = await p.$eval('#zfRelEditModal', e => !e.hidden).catch(() => false);
    const footDel = await p.$('#zfRelEditModal [data-zf-b236-edit-del]');
    if (footDel && emVisible) {
      await footDel.click(); await wait(500); /* 脚注「删除关联」→ 确认弹窗 */
      zConfirm = await p.$eval('#zfB236DelModal', e => getComputedStyle(e).zIndex).catch(() => '80');
      visCancel = await visPre('#zfB236DelModal [data-b236-del="no"]');
      visYes = await visPre('#zfB236DelModal [data-b236-del="yes"]');
    }
    ok('T1 confirm-z-over-100', Number(zConfirm) > 100, 'computed z=' + zConfirm + '（旧版恒 80，被编辑弹窗 z:100 压死）');
    ok('T1 cancel-visible-clickable', visCancel.found && visCancel.display !== 'none' && visCancel.h > 0 && visCancel.inView,
      JSON.stringify(visCancel).slice(0, 160));
    ok('T1 cancel-hits-self', visCancel.hitSelf === true, 'elementFromPoint 命中:' + visCancel.hitTag + '（旧版命中 .modal-backdrop）');
    ok('T1 yes-hits-self', visYes.hitSelf === true, 'elementFromPoint 命中:' + visYes.hitTag);

    /* ---- T2 真实坐标点「取消」→ 关确认弹窗，编辑弹窗仍在 ---- */
    if (visCancel.hitSelf) {
      await p.mouse.click(visCancel.cx, visCancel.cy); await wait(500);
      const confirmGone = !(await p.$('#zfB236DelModal'));
      const editStillOpen = await p.$eval('#zfRelEditModal', e => !e.hidden).catch(() => false);
      ok('T2 real-click-cancel-closes', confirmGone && editStillOpen, 'confirmGone=' + confirmGone + ' editStillOpen=' + editStillOpen + '（旧版点击落遮罩，确认弹窗关不掉）');
    } else ok('T2 real-click-cancel-closes', false, '按钮不可点，跳过');

    /* ---- T3 入口B 全链路：再开确认弹窗 → 真实点「删除」→ RPC + 两弹窗均关 + 行消失 ---- */
    {
      const editOpenNow = await p.$eval('#zfRelEditModal', e => !e.hidden).catch(() => false);
      if (editOpenNow) {
        const footDel2 = await p.$('#zfRelEditModal [data-zf-b236-edit-del]');
        if (footDel2) { await footDel2.click(); await wait(500); }
        const visYes2 = await visPre('#zfB236DelModal [data-b236-del="yes"]');
        if (visYes2.hitSelf) { await p.mouse.click(visYes2.cx, visYes2.cy); await wait(1600); }
      }
      const delCalled = delCalls.some(c => String(c && c.p_relation) === R_CONFLICT);
      const confirmGone2 = !(await p.$('#zfB236DelModal'));
      const editClosed = await p.$eval('#zfRelEditModal', e => e.hidden).catch(() => true);
      const relGone = await p.evaluate((rid) => !(window.ZF_MOD.api.D.relations || []).some(r => String(r.id) === rid), R_CONFLICT).catch(() => null);
      ok('T3 rpc-called', delCalled, 'fn_relation_delete 未收到 p_relation（旧版真实点击被遮罩拦截）' + JSON.stringify(delCalls));
      ok('T3 both-modals-closed', confirmGone2 && editClosed, 'confirmGone=' + confirmGone2 + ' editHidden=' + editClosed);
      ok('T3 rel-gone', relGone === true, '关系仍在列表');
    }
    /* 清场：确保编辑弹窗关净（旧版红控下 T2/T3 失败后兜底） */
    await p.evaluate(() => { const em = document.getElementById('zfRelEditModal'); if (em) em.hidden = true; const dm = document.getElementById('zfB236DelModal'); if (dm && dm.parentNode) dm.parentNode.removeChild(dm); });
    await wait(400);
  } else {
    ok('T1 confirm-z-over-100', false, '无编辑按钮'); ok('T1 cancel-visible-clickable', false, 'skip'); ok('T1 cancel-hits-self', false, 'skip'); ok('T1 yes-hits-self', false, 'skip');
    ok('T2 real-click-cancel-closes', false, 'skip'); ok('T3 rpc-called', false, 'skip'); ok('T3 both-modals-closed', false, 'skip'); ok('T3 rel-gone', false, 'skip');
  }

  /* ---- T4 入口A 回归：行内删除真实点击全链路；此时编辑弹窗在 DOM 但 [hidden] → 确认弹窗 z 应为基线 80 ---- */
  const delBtn2 = await p.$('#page-relations [data-zf-b236-del="' + R_UP + '"]');
  if (delBtn2) {
    await delBtn2.click(); await wait(400);
    const zA = await p.$eval('#zfB236DelModal', e => getComputedStyle(e).zIndex).catch(() => '80');
    const visYesA = await visPre('#zfB236DelModal [data-b236-del="yes"]');
    ok('T4 entryA-z-baseline', zA === '80', 'computed z=' + zA + '（hidden 编辑弹窗不应误提层，两侧不变量语义）');
    if (visYesA.hitSelf) { await p.mouse.click(visYesA.cx, visYesA.cy); await wait(1600); }
    const delCalledA = delCalls.some(c => String(c && c.p_relation) === R_UP);
    const relGoneA = await p.evaluate((rid) => !(window.ZF_MOD.api.D.relations || []).some(r => String(r.id) === rid), R_UP).catch(() => null);
    ok('T4 entryA-full-chain', delCalledA && relGoneA === true, 'delCalled=' + delCalledA + ' relGone=' + relGoneA);
  } else { ok('T4 entryA-z-baseline', false, '无行内删除按钮'); ok('T4 entryA-full-chain', false, 'skip'); }

  /* ---- T5 层级机制通用回归：可见冻结弹窗 + U.openModal 新抽屉 → z=101 且可点；无冻结弹窗 → z=80 ---- */
  const zOver = await p.evaluate(() => {
    const em = document.getElementById('zfRelEditModal'); if (em) em.hidden = false; /* 复用编辑弹窗（z:100 可见） */
    const w = window.ZF_MOD.u.openModal('zfB246Probe', '探针', '<p>z 探针</p>');
    const z = getComputedStyle(w).zIndex;
    return { z: z, inline: w.style.zIndex || '' };
  }).catch(e => ({ err: String(e) }));
  ok('T5 open-over-frozen-z101', zOver.z === '101' && zOver.inline === '101', JSON.stringify(zOver));
  const hitProbe = await visPre('#zfB246Probe .zfmod-head h2');
  ok('T5 probe-hits-self', hitProbe.hitSelf === true, 'elementFromPoint 命中:' + hitProbe.hitTag);
  await p.evaluate(() => {
    const dm = document.getElementById('zfB246Probe'); if (dm && dm.parentNode) dm.parentNode.removeChild(dm);
    const em = document.getElementById('zfRelEditModal'); if (em) em.hidden = true;
  });
  await wait(200);
  const zSolo = await p.evaluate(() => {
    const w = window.ZF_MOD.u.openModal('zfB246Solo', '独奏', '<p>独奏</p>');
    const z = getComputedStyle(w).zIndex;
    const dm = document.getElementById('zfB246Solo'); if (dm && dm.parentNode) dm.parentNode.removeChild(dm);
    return z;
  }).catch(e => 'err:' + e);
  ok('T5 solo-z-baseline', zSolo === '80', 'computed z=' + zSolo + '（无更高层在场应保持基线 80）');

  /* ---- T6 门面 + 零异常 ---- */
  const ver = await p.evaluate(() => (window.ZF_B236 && window.ZF_B236.version) || null);
  ok('T6 facade-b236', ver === 'b236', ver);
  ok('T6 zero-js-errors', errs.length === 0, errs.join(' || ').slice(0, 300));

  await b.close(); srv.close();
  console.log(out.join('\n'));
  console.log((fails ? 'SMOKE_B246_FAIL ' + fails : 'SMOKE_B246_PASS') + ' (' + (out.length) + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
