/* 批次二五〇 冒烟（BUG-244 + BUG-247 两处轻微缺陷合并修复）
   BUG-244（M6/M7 问题页「关联知识节点与项目」分区口径）：v_interview_relations 项目端点行（node_id 空、
     project_id 非空）被 mod-project wrapIvRelations 分流后，M7 分区标题只数节点行——1 条项目关联时标题
     仍写「0 条」且空态文案「还没关联知识节点或项目」与计数口径不一致。修法：分流时同步留存节点行
     （M6.qNodeRels），m6QGroupPaint 重入时同拍修标题计数（节点+项目）与空态文案（仅挂项目时改述）。
   BUG-247（M5 快照页删除瞬时口径）：doDelete 摘卡后 chips/窗口提示只在 decorate()（整刷后）重算，
     删除成功到重绘完成之间「卡片 49 / chips 全部 50 / 提示 50」三者差 1。修法：摘卡同拍
     applyKindFilter() + 缓存规则 active 乐观 -1（refreshRule 真值随后覆盖）。

   BUG-244 组（M7 问题页）：
   T0a【区分】源码锚：mod-project.js 含 qNodeRels 留存 + BUG-244 注释块
   T0b【区分】源码锚：mod-b103.js doDelete 含 BUG-247 注释块 + applyKindFilter 同拍调用
   T0c【两侧不变量】index.html 冻结基线未动（289,862 B + sha256 d61e0c21…）
   T1 【区分·主场景】Q1 仅 1 条项目关联 0 节点：标题徽章「1 条」（旧版 0 条）、空态改述
       「暂无知识节点关联…已挂 1 个项目关联」（旧版仍是「还没关联知识节点或项目」）、#zfM6QGroup「1 个项目」
   T2 【区分·混合】Q2 2 节点 + 1 项目关联：徽章「3 条」（旧版 2 条）、无空态、分组「1 个项目」
   T3 【两侧不变量·双零】Q3 无任何关联：徽章「0 条」、空态保留原文案、分组「0 个项目」
   BUG-247 组（M5 快照页，50 张满窗夹具）：
   T5 【两侧不变量】初始满窗：卡片 50、chips「全部 50」、窗口提示「本窗口仅显示库内最近 50 条」
   T6 【区分·瞬时段】删除 1 条后 ~600ms（刷新的 fn_version_list 桩延迟 1400ms 拉开窗口）：
       卡片 49 且 chips「全部 49」且提示「共 49 条」三者同拍收敛（旧版：chips 仍「全部 50」、提示仍写 50）
   T7 【两侧不变量·整刷后】~3.5s 收敛态：卡片 49 / chips「全部 49」/ 提示「共 49 条」（旧版最终也收敛）
   T8 【两侧不变量】fn_version_delete 收到 {p_version, p_confirm:'DELETE'} 且确认弹窗关闭
   T9 【两侧不变量】全程零 JS 异常

   跑法：node tools/smoke_b250.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=<修复前基线目录>（git show ff73889 构造），T1/T2/T6 预期红且全程不中断，
       T0a/T0b 在基线上因无源码锚也红（源码级红），T0c/T3/T5/T7/T8/T9 两侧皆绿 */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let MPROJ = '', MB103 = '', APPJS = '', INDEX = '';
try { MPROJ = fs.readFileSync(path.join(DIST, 'app', 'mod-project.js'), 'utf8'); } catch (e) { }
try { MB103 = fs.readFileSync(path.join(DIST, 'app', 'mod-b103.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9750 + Math.floor(Math.random() * 200)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const slow = ms => new Promise(r => setTimeout(r, ms));

/* ---------- BUG-244 夹具：1 场次 3 问，关联按问分布 ---------- */
const SID = 's2500000-0000-4000-8000-0000000000s1';
const Q1 = 'q2500000-0000-4000-8000-0000000000q1'; /* 仅 1 项目关联（主场景） */
const Q2 = 'q2500000-0000-4000-8000-0000000000q2'; /* 2 节点 + 1 项目 */
const Q3 = 'q2500000-0000-4000-8000-0000000000q3'; /* 双零 */
const P1 = 'pj250000-0000-4000-8000-0000000000p1';
const N1 = 'n2500000-0000-4000-8000-0000000000n01';
const N2 = 'n2500000-0000-4000-8000-0000000000n02';
const QS = [
  { id: Q1, session_id: SID, seq: 1, question: '批次250 夹具问题一（仅项目关联）', intent: '口径核对',
    company: '夹具公司', position: '工程师', round: '一面', happened_at: iso(3600e3),
    original_answer: '原始回答一', upgrade_answer: '', speakable: '未练', thread_topic: '', prev_question_id: null,
    standard_answer_id: null, standard_answer_version: '', tags: [], created_at: iso(7200e3), deleted_at: null },
  { id: Q2, session_id: SID, seq: 2, question: '批次250 夹具问题二（节点+项目混合）', intent: '混合口径',
    company: '夹具公司', position: '工程师', round: '一面', happened_at: iso(3600e3),
    original_answer: '原始回答二', upgrade_answer: '', speakable: '未练', thread_topic: '', prev_question_id: Q1,
    standard_answer_id: null, standard_answer_version: '', tags: [], created_at: iso(7200e3), deleted_at: null },
  { id: Q3, session_id: SID, seq: 3, question: '批次250 夹具问题三（无关联）', intent: '双零不变量',
    company: '夹具公司', position: '工程师', round: '一面', happened_at: iso(3600e3),
    original_answer: '原始回答三', upgrade_answer: '', speakable: '未练', thread_topic: '', prev_question_id: Q2,
    standard_answer_id: null, standard_answer_version: '', tags: [], created_at: iso(7200e3), deleted_at: null }
];
let IREL = [
  { id: 'r2500000-0000-4000-8000-00000000p01', question_id: Q1, node_id: null, project_id: P1,
    project_name: '批次250夹具项目', type: '面试考察记录', note: '', invalidated_at: null, created_at: iso(5000e3) },
  { id: 'r2500000-0000-4000-8000-00000000p02', question_id: Q2, node_id: null, project_id: P1,
    project_name: '批次250夹具项目', type: '面试考察记录', note: '', invalidated_at: null, created_at: iso(5000e3) },
  { id: 'r2500000-0000-4000-8000-00000000n01', question_id: Q2, node_id: N1, project_id: null,
    node_number: '1', node_title: '夹具节点一', type: '上游依赖', note: '', invalidated_at: null, created_at: iso(6000e3) },
  { id: 'r2500000-0000-4000-8000-00000000n02', question_id: Q2, node_id: N2, project_id: null,
    node_number: '2.1', node_title: '夹具节点二', type: '对比辨析', note: '', invalidated_at: null, created_at: iso(7000e3) }
];

/* ---------- BUG-247 夹具：50 份快照（满窗），删除 1 份后变 49 ---------- */
const VERS = [];
for (let i = 0; i < 50; i++) {
  VERS.push({ id: 'v2500000-0000-4000-8000-00000000' + String(i + 1).padStart(2, '0'),
    label: '批次250夹具快照 ' + (i + 1), kind: 'manual', is_milestone: false,
    node_count: 3, block_count: 12, scope_module: null, created_at: iso((60 - i) * 3600e3) });
}
let vDeleted = false;
const liveVers = () => VERS.slice();
const delCalls = [];

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 2, blocks: 0, relations: 0, pendingItems: 0, versions: liveVers().length,
    statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 }, fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_module_impact: { nodes: 2, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 1, active: 1, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_relation_extra_keys: () => ({ keys: ['conflict', 'a_value', 'b_value', 'deadline', 'confidence', 'meta', 'verdict', 'verdict_at'] }),
  fn_relation_delete: () => ({ ok: true }),
  fn_version_retention_get: () => ({ keep: 20, total: liveVers().length, active: liveVers().length, tombstoned: 0, milestones: 0 }),
  fn_version_delete: (body) => {
    delCalls.push(body);
    if (body && String(body.p_confirm) === 'DELETE' && String(body.p_version)) {
      vDeleted = true;
      const i = VERS.findIndex(v => String(v.id) === String(body.p_version));
      if (i >= 0) VERS.splice(i, 1); /* 真删：后续 retention_get/version_list 均回 49 */
    }
    return { ok: true, deleted: true };
  },
  /* 满窗删除后的整刷：延迟 1400ms 拉开「瞬时态 vs 收敛态」观测窗 */
  fn_version_list: () => vDeleted ? slow(1400).then(() => ({ items: liveVers() })) : ({ items: liveVers() })
};
function qparams(url) {
  const out = {};
  const qs = String(url).split('?')[1];
  if (qs) qs.split('&').forEach(kv => {
    const i = kv.indexOf('='); if (i > 0) out[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
  });
  return out;
}
function pick(view, url) {
  const P = qparams(url);
  if (view === 'v_interview_questions') {
    let rows = QS.slice();
    if (P.id) rows = rows.filter(x => String(x.id) === String(P.id.replace(/^eq\./, '')));
    if (P.session_id) rows = rows.filter(x => String(x.session_id) === String(P.session_id.replace(/^eq\./, '')));
    return rows;
  }
  if (view === 'v_interview_relations') {
    let rows = IREL.slice();
    if (P.question_id) rows = rows.filter(x => String(x.question_id) === String(P.question_id.replace(/^eq\./, '')));
    if (P.node_id) rows = rows.filter(x => String(x.node_id) === String(P.node_id.replace(/^eq\./, '')));
    rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    return rows;
  }
  if (view === 'v_interview_answers') return [];
  if (view === 'v_nodes') return [
    { id: N1, module_id: 'm2500000-0000-4000-8000-0000000000m1', parent_id: null, number: '1', title: '夹具节点一', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
    { id: N2, module_id: 'm2500000-0000-4000-8000-0000000000m1', parent_id: null, number: '2.1', title: '夹具节点二', sort_index: 2, rev: 1, status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: 'm2500000-0000-4000-8000-0000000000m1', name: '夹具模块', intro: 'x', node_count: 2, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [
    { id: N1, node_role: '普通', rev: 1 }, { id: N2, node_role: '普通', rev: 1 }];
  if (view === 'v_relations') return [];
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
    return readBody(async b => { const r = RPCS[fn]; let body = null; try { body = b ? JSON.parse(b) : null; } catch (e) { }
      const out = typeof r === 'function' ? r(body) : (r || { ok: true });
      const val = (out && typeof out.then === 'function') ? await out : out;
      return J(val); });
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

  /* ---- T0 源码锚 ---- */
  ok('T0a src-mod-project-qNodeRels', MPROJ.indexOf('qNodeRels') >= 0 && MPROJ.indexOf('BUG-244（批次250）') >= 0, 'mod-project.js 缺 BUG-244 分流留存锚');
  ok('T0b src-mod-b103-same-tick', MB103.indexOf('BUG-247（批次250）') >= 0 && /applyKindFilter\(\);\s*\n\s*afterWrite/.test(MB103), 'mod-b103.js doDelete 缺同拍重算锚');
  ok('T0c index-frozen', INDEX && INDEX.length === 289862 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('d61e0c21') === 0, INDEX ? 'len=' + INDEX.length : 'no index');

  async function gotoPage(hash) {
    await p.goto('http://localhost:' + PORT + '/' + hash, { waitUntil: 'networkidle2', timeout: 30000 });
    try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
    await wait(900);
  }
  await gotoPage('#dashboard');

  /* ---- M7 问题页关系区快照（badge / 空态 / ★项目关联分组） ---- */
  async function relSec(qid) {
    await p.evaluate((id) => { window.ZF_M7.openQuestion(id); }, qid);
    await wait(2600); /* openQuestion 包装四拍 0/300/900/2000ms + 1.5s 轮询兜底 */
    return p.evaluate(() => {
      const host = document.querySelector('#zoIvQWrap');
      if (!host) return { found: false, why: 'no wrap' };
      let sec = null;
      host.querySelectorAll('.zf-iv-sec').forEach(s => {
        const h = s.querySelector('h3');
        if (h && h.textContent.indexOf('关联知识节点') === 0) sec = s;
      });
      if (!sec) return { found: false, why: 'no sec' };
      const badge = sec.querySelector('h3 .zf-iv-badge');
      const empty = sec.querySelector('.zf-iv-empty');
      const grp = sec.querySelector('#zfM6QGroup');
      const gbadge = grp && grp.querySelector('.zf-m6-badge');
      return {
        found: true,
        badge: badge ? badge.textContent.trim() : null,
        empty: empty ? empty.textContent.trim() : null,
        grpBadge: gbadge ? gbadge.textContent.trim() : null,
        grpOn: !!grp
      };
    }).catch(e => ({ found: false, why: String(e) }));
  }

  /* ---- T1 BUG-244 主场景：仅 1 条项目关联 ---- */
  const s1 = await relSec(Q1);
  ok('T1 badge-count-1', s1.found && s1.badge === '1 条', JSON.stringify(s1).slice(0, 200) + '（旧版只数节点行显 0 条）');
  ok('T1 empty-rewritten', s1.found && /暂无知识节点关联/.test(s1.empty || '') && /已挂 1 个项目关联/.test(s1.empty || ''),
    'empty=' + String(s1.empty && s1.empty.slice(0, 60)) + '（旧版仍「还没关联知识节点或项目」）');
  ok('T1 qgroup-1-project', s1.found && s1.grpOn && s1.grpBadge === '1 个项目', 'grpBadge=' + s1.grpBadge);

  /* ---- T2 BUG-244 混合：2 节点 + 1 项目 ---- */
  const s2 = await relSec(Q2);
  ok('T2 badge-count-3', s2.found && s2.badge === '3 条', JSON.stringify(s2).slice(0, 200) + '（旧版只数节点行显 2 条）');
  ok('T2 no-empty-when-rels', s2.found && !s2.empty, '存在空态：' + String(s2.empty && s2.empty.slice(0, 60)));
  ok('T2 qgroup-1-project', s2.found && s2.grpBadge === '1 个项目', 'grpBadge=' + s2.grpBadge);

  /* ---- T3 双零不变量 ---- */
  const s3 = await relSec(Q3);
  ok('T3 zero-rels-invariant', s3.found && s3.badge === '0 条' && /还没关联知识节点或项目/.test(s3.empty || '') && s3.grpBadge === '0 个项目',
    JSON.stringify(s3).slice(0, 200));

  /* ---- BUG-247：M5 快照页满窗删除瞬时口径 ---- */
  await p.evaluate(() => { window.ZF_MOD.api.nav('snapshots'); });
  await p.waitForFunction(() => document.querySelectorAll('#snapshotList .snapshot-card:not([data-zf-tpl])').length === 50, { timeout: 15000 }).catch(() => { });
  await wait(1200); /* decorate → 删除按钮 + chips + 窗口提示就位 */
  const snapState = () => p.evaluate(() => ({
    cards: document.querySelectorAll('#snapshotList .snapshot-card:not([data-zf-tpl])').length,
    chipAll: (document.querySelector('#zfB103Bar .zfB103-chip[data-kind=""]') || {}).textContent || null,
    win: (document.querySelector('#zfB103Win') || {}).textContent || null,
    modal: !!document.querySelector('#zfB103DelModal')
  })).catch(e => ({ err: String(e) }));

  const init = await snapState();
  ok('T5 initial-full-window', init.cards === 50 && /全部 50/.test(init.chipAll || '') && /本窗口仅显示库内最近 50 条/.test(init.win || ''),
    JSON.stringify(init).slice(0, 200));

  const delBtn = await p.$('#snapshotList .snapshot-card .zfB103Del');
  ok('T8 del-button-ready', !!delBtn, '删除按钮未渲染（SQL #35 就绪态异常）');
  if (delBtn) {
    const targetVid = await p.evaluate(el => el.getAttribute('data-vid'), delBtn);
    await delBtn.click(); await wait(600);
    const goBtn = await p.$('#zfB103DelModal [data-b103-act="del-go"]');
    ok('T8 confirm-modal-open', !!goBtn, '确认弹窗未打开');
    if (goBtn) {
      /* T6 判据改进：600ms 固定等待会落在旧版 MutationObserver→decorateSoon(60ms 去抖) 的重算之后，
         两版皆绿无区分性。改为页面内 MutationObserver 微任务探针：#snapshotList 首次 childList 变更
         （摘卡）回调即捕获——该回调排在摘卡同步块（含修复版的同拍 applyKindFilter）之后的微任务检查点、
         又在旧版 60ms 去抖 decorate 之前，时序确定：修复版 chips/提示已收敛，旧版仍是旧值。 */
      const probe = p.evaluate(() => new Promise(resolve => {
        const host = document.querySelector('#snapshotList');
        if (!host) { resolve({ err: 'no host' }); return; }
        const mo = new MutationObserver(() => {
          mo.disconnect();
          resolve({
            cards: document.querySelectorAll('#snapshotList .snapshot-card:not([data-zf-tpl])').length,
            chipAll: (document.querySelector('#zfB103Bar .zfB103-chip[data-kind=""]') || {}).textContent || null,
            win: (document.querySelector('#zfB103Win') || {}).textContent || null
          });
        });
        mo.observe(host, { childList: true });
        setTimeout(() => resolve({ timeout: true }), 5000);
      }));
      const t0 = Date.now();
      await goBtn.click();
      const tran = await probe;
      ok('T6 transient-same-tick-49', tran && tran.cards === 49 && /全部 49/.test(tran.chipAll || '') && /共 49 条/.test(tran.win || ''),
        't+' + (Date.now() - t0) + 'ms ' + JSON.stringify(tran).slice(0, 240) + '（旧版：chips 仍「全部 50」、提示仍写 50）');
      ok('T8 modal-closed', !(await p.$('#zfB103DelModal')), '确认弹窗未关闭');
      ok('T8 rpc-payload', delCalls.length === 1 && String(delCalls[0] && delCalls[0].p_version) === String(targetVid) && delCalls[0].p_confirm === 'DELETE',
        JSON.stringify(delCalls));
      await wait(600);
      const mid = await snapState(); /* 不变量：两版在去抖 decorate 后都已收敛（含整刷前） */
      ok('T6b debounce-converged', mid.cards === 49 && /全部 49/.test(mid.chipAll || '') && /共 49 条/.test(mid.win || ''),
        JSON.stringify(mid).slice(0, 200));
      await wait(3500); /* 整刷（延迟桩）+ 重装饰收敛 */
      const fin = await snapState();
      ok('T7 converged-after-refresh', fin.cards === 49 && /全部 49/.test(fin.chipAll || '') && /共 49 条/.test(fin.win || ''),
        JSON.stringify(fin).slice(0, 200));
    } else {
      ok('T6 transient-same-tick-49', false, '无确认按钮'); ok('T8 modal-closed', false, 'skip');
      ok('T8 rpc-payload', false, 'skip'); ok('T6b debounce-converged', false, 'skip');
      ok('T7 converged-after-refresh', false, 'skip');
    }
  } else {
    ok('T8 confirm-modal-open', false, 'skip');
    ['T6 transient-same-tick-49', 'T8 modal-closed', 'T8 rpc-payload', 'T7 converged-after-refresh'].forEach(n => ok(n, false, 'skip'));
  }

  ok('T9 zero-js-errors', errs.length === 0, errs.join(' || ').slice(0, 300));

  await b.close(); srv.close();
  console.log(out.join('\n'));
  console.log((fails ? 'SMOKE_B250_FAIL ' + fails : 'SMOKE_B250_PASS') + ' (' + (out.length) + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
