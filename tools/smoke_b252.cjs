/* 批次二五八 冒烟（BUG-252 待确认域三症状）
   现场：①收件箱/状态位类条目点「标记已确认」无可见结果（行还在、按钮仍可点、总数不减）；
   ②误报「标记失败」（RPC 已成功，渲染链抛 Maximum call stack size exceeded 掉进 zoResolve 的 catch）；
   ③「跳回出处」只送到页面，落点无目标信息（zoJump 对 inbox 类找的是 #pendingFullList，永远找不到行）。

   本冒烟用本地桩（http + 假 RPC）覆盖三条可观察边界，不重放线上渲染链异常本身
   （异常根因在 app.js 闭包内、离线不可复现；已在前任报告与模块头如实披露）：
   ①「链路慢/坏时总数不减」——桩把确认后的 fn_pending_list 再取延迟 1500ms，
      修复版在 RPC 成功即刻掉数（乐观确认），旧版要等链路回来才掉 → 400ms 处区分；
   ②「catch 反向动作」——桩保留一条已确认条目继续出现在 fn_pending_list（服务端滞后），
      行被 app 重渲染回来后，修复版 guard 把按钮压回「已确认 ✓ 禁用」，旧版回到可点；
      toast 口径：修复版把「标记失败：Maximum call stack…」改写成如实提示，真实失败（权限）原样显示；
   ③「跳转落点」——收件箱条目点「跳回出处」，修复版在 #inboxView .inbox-item 高亮 + 定位提示，
      旧版落点是 app 自带的「该条在清单里未定位到行」。

   T0a【区分】源码锚：app/mod-b252.js 含 BUG-252 与 wrapResolve/onResolved/wrapToast/anchor
   T0b【区分】app.js 注册行含 'b252'
   T0c【两侧不变量】index.html 冻结基线（289,862 B + sha256 d61e0c21…）
   T0d【区分】探针 ZF_B252.probe() resolveWrapped/toastWrapped 皆 true、D.pending=5
   T1 【两侧不变量】基线渲染：导航徽标 5、chips 全部5/节点区块1/状态位1/收件箱3
   T2 【区分·症状①②】收件箱条目真实坐标点击「标记已确认」，链路延迟 1500ms：
       400ms 处修复版 D.pending=4 + 导航徽标 4 + chips 已收敛；旧版仍 5 / 5
   T3 【区分·症状②】服务端滞后把已确认行重渲染回来：修复版 guard 压回「已确认 ✓」禁用；
       旧版行/按钮回到可点
   T4 【区分·症状②】成功窗口内「标记失败：Maximum call stack size exceeded」被改写为如实提示；
       真实失败（权限不足）原样显示，不掩盖
   T5 【区分·症状③】收件箱条目「跳回出处」：修复版 #inboxView .inbox-item 命中 .zfb252-hit +
       锚定/定位提示、吞掉 app 的「未定位到行」；旧版只有误导 toast、零高亮
   T6 【两侧不变量】失败路径不假成功：RPC 报错时 D.pending 不动、失败 toast 照原样
   T7 【区分·症状①②】已确认行再点一次：提示「这一条已确认，无需重复操作」，不再发 RPC
   T8 【两侧不变量】全程零 pageerror

   跑法：node tools/smoke_b252.cjs（SMOKE_DIST 默认 .. 即仓库根）
       红控：git archive 469d3bc 到 /tmp/dist_b252_pre 后 SMOKE_DIST=/tmp/dist_b252_pre node tools/smoke_b252.cjs
       预期 T0a/T0b/T0d/T2/T3/T4/T5/T7 红、T0c/T1/T6/T8 绿 */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let MB252 = '', APPJS = '', INDEX = '';
try { MB252 = fs.readFileSync(path.join(DIST, 'app', 'mod-b252.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9800 + Math.floor(Math.random() * 200)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const slow = ms => new Promise(r => setTimeout(r, ms));

/* ---------- 夹具 ---------- */
const M1 = 'm2520000-0000-4000-8000-0000000000m1';
const N1 = 'n2520000-0000-4000-8000-0000000000n01';
const P_BLK = 'p2520000-0000-4000-8000-0000000000b1';
const P_STA = 'p2520000-0000-4000-8000-0000000000s1';
const P_INB1 = 'p2520000-0000-4000-8000-0000000000i1';
const P_INB2 = 'p2520000-0000-4000-8000-0000000000i2';
const P_LAG = 'p2520000-0000-4000-8000-0000000000l1';
const FIXTURES = [
  { id: P_BLK, sourceType: 'block', nodeId: N1, nodeTitle: '夹具节点甲', nodeNumber: '1', text: '夹具区块待确认：口径定义', createdAt: iso(3600e3) },
  { id: P_STA, sourceType: 'status', nodeId: N1, nodeTitle: '夹具节点甲', nodeNumber: '1', text: '夹具状态位待确认：节点状态改动', createdAt: iso(3000e3) },
  { id: P_INB1, sourceType: 'inbox', nodeId: null, nodeTitle: null, nodeNumber: null, text: '夹具收件箱条目一', createdAt: iso(1800e3) },
  { id: P_INB2, sourceType: 'inbox', nodeId: null, nodeTitle: null, nodeNumber: null, text: '夹具收件箱条目二', createdAt: iso(900e3) },
  { id: P_LAG, sourceType: 'inbox', nodeId: null, nodeTitle: null, nodeNumber: null, text: '夹具收件箱条目三（服务端滞后）', createdAt: iso(300e3) }
];
let resolved = {};          /* 已确认 id（模拟 resolved_at 落库） */
let lagIds = {};            /* 这些 id 即便已确认，fn_pending_list 仍旧返回（模拟服务端滞后） */
let listDelayNext = 0;      /* 下一次 fn_pending_list 的延迟（模拟渲染链慢/坏） */
let failIds = {};           /* 这些 id 的 fn_pending_resolve 抛错（模拟服务端拒绝） */
let rpcLog = [];            /* {fn, args} */
const pendingItems = () => FIXTURES.filter(p => !resolved[p.id] || lagIds[p.id]);

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 1, blocks: 0, relations: 0, pendingItems: pendingItems().length, versions: 0,
    statusCounts: { '待确认': 1 }, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: () => {
    const d = listDelayNext; listDelayNext = 0;
    const body = { items: pendingItems(), total: pendingItems().length };
    return d ? slow(d).then(() => body) : body;
  },
  fn_pending_resolve: (b) => {
    const id = String((b && b.p_item) || '');
    rpcLog.push({ fn: 'fn_pending_resolve', id: id });
    if (failIds[id]) return slow(30).then(() => { throw new Error('权限不足：无权确认该条'); });
    resolved[id] = true;
    listDelayNext = 1500;     /* 确认后紧接着的那次清单重取延迟 1.5s（放大「总数不减」窗口） */
    return { ok: true, remaining: pendingItems().length };
  },
  fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 }, fn_node_open: { ok: true },
  fn_relation_repairs: { items: [] }, fn_attachment_list: { total: 0, items: [] },
  fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_relation_extra_keys: () => ({ keys: ['confidence'] }),
  fn_version_retention_get: () => ({ keep: 20, total: 0, active: 0, tombstoned: 0, milestones: 0 }),
  fn_version_list: () => ({ items: [] })
};
function pick(view) {
  if (view === 'v_nodes') return [
    { id: N1, module_id: M1, parent_id: null, number: '1', title: '夹具节点甲', sort_index: 1, rev: 1, status: '待确认', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: M1, name: '夹具模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: N1, node_role: '普通', rev: 1 }];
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
    return readBody(async b => {
      try {
        const r = RPCS[fn]; let body = null; try { body = b ? JSON.parse(b) : null; } catch (e) { }
        const out2 = typeof r === 'function' ? r(body) : (r || { ok: true });
        const val = (out2 && typeof out2.then === 'function') ? await out2 : out2;
        return J(val);
      } catch (e) {
        return J({ code: 'P0001', message: String((e && e.message) || e) }, 500);
      }
    });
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
let fails = 0;
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 320) : ''); out.push(line); console.log(line); if (!c) fails++; };

(async () => {
  await new Promise(r => srv.listen(PORT, r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'] });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror:' + e.message));
  await p.evaluateOnNewDocument(() => {
    localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
  });

  /* ---- T0 源码锚 ---- */
  ok('T0a src-mod-b252', MB252.indexOf('BUG-252') >= 0 && MB252.indexOf('function wrapResolve') >= 0 &&
    MB252.indexOf('function onResolved') >= 0 && MB252.indexOf('function wrapToast') >= 0 &&
    MB252.indexOf('function anchor(') >= 0, 'app/mod-b252.js 缺失或锚不全');
  ok('T0b src-appjs-register', APPJS.indexOf("'b252'") >= 0, 'app.js 未注册 b252');
  ok('T0c index-frozen', INDEX && INDEX.length === 289862 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('d61e0c21') === 0,
    INDEX ? 'len=' + INDEX.length : 'no index');

  await p.goto('http://localhost:' + PORT + '/#pending', { waitUntil: 'networkidle2', timeout: 30000 });
  try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
  await wait(900);
  /* 记录「用户实际看到的」toast 文案：读展示层 DOM（#toastContainer .toast span），
     在所有包装之后落笔的那一层，避免把入参当成展示值 */
  await p.evaluate(() => {
    window.__toasts = [];
    const c = document.getElementById('toastContainer');
    const rec = () => Array.prototype.forEach.call(c.querySelectorAll('.toast span'), s => {
      if (!s.__zfLogged) { s.__zfLogged = 1; window.__toasts.push(String(s.textContent)); }
    });
    new MutationObserver(rec).observe(c, { childList: true, subtree: true, characterData: true });
    rec();
  });

  const probe = await p.evaluate(() => (window.ZF_B252 && window.ZF_B252.probe) ? window.ZF_B252.probe() : null);
  ok('T0d probe-mounted', !!(probe && probe.resolveWrapped && probe.toastWrapped && probe.pendingN === 5), JSON.stringify(probe));

  const snap = () => p.evaluate(() => {
    const D = window.ZF_MOD && window.ZF_MOD.api && window.ZF_MOD.api.D;
    const chip = f => {
      const c = document.querySelector('#pendingFilters .chip[data-pending-filter="' + f + '"]');
      return c ? c.textContent.trim() : null;
    };
    const row = id => {
      const el = document.querySelector('#pendingFullList .full-list-item[data-zf-pending-id="' + id + '"]');
      if (!el) return null;
      const btn = el.querySelector('[data-resolve-pending]');
      return { present: true, done: el.getAttribute('data-zfb252-done') === '1', btnText: btn ? btn.textContent.trim() : null,
        btnDisabled: btn ? !!btn.disabled : null, jump: !!el.querySelector('[data-jump-node][data-jump-pending]') };
    };
    const inboxRow = id => {
      const btn = document.querySelector('#inboxView [data-resolve-pending="' + id + '"]');
      const el = btn ? btn.closest('.inbox-item') : null;
      return el ? { present: true, hit: el.classList.contains('zfb252-hit') } : null;
    };
    return {
      pendingN: ((D && D.pending) || []).length,
      ids: ((D && D.pending) || []).map(x => x.id),
      navPending: (document.getElementById('navPendingCount') || {}).textContent || null,
      chips: { all: chip('all'), node: chip('node'), status: chip('status'), inbox: chip('inbox') },
      inboxBig: (document.getElementById('inboxBigCount') || {}).textContent || null,
      rowLag: row('p2520000-0000-4000-8000-0000000000l1'),
      rowInb2: row('p2520000-0000-4000-8000-0000000000i2'),
      inboxRowInb2: inboxRow('p2520000-0000-4000-8000-0000000000i2'),
      activePage: (document.querySelector('.page.active') || {}).id || null,
      toasts: (window.__toasts || []).slice(-6)
    };
  });
  const zprobe = () => p.evaluate(() => (window.ZF_B252 && window.ZF_B252.probe) ? window.ZF_B252.probe() : null);

  /* 真实坐标点击：先量可见性（尺寸 / 在视口内 / elementFromPoint 命中自身），再做鼠标点击 */
  async function clickReal(sel) {
    const info = await p.evaluate((s) => {
      const el = document.querySelector(s);
      if (!el) return { missing: true };
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      return { w: Math.round(r.width), h: Math.round(r.height), cx, cy,
        inView: cx > 0 && cy > 0 && cx < innerWidth && cy < innerHeight,
        hitSelf: !!(hit && (hit === el || el.contains(hit))), text: (el.textContent || '').trim().slice(0, 24) };
    }, sel);
    if (info.missing) return info;
    info.clickable = info.w > 0 && info.h > 0 && info.inView && info.hitSelf;
    if (info.clickable) await p.mouse.click(info.cx, info.cy);
    return info;
  }

  /* ---- T1 基线渲染（两侧不变量） ---- */
  await p.evaluate(() => { window.ZF_MOD.api.nav('pending'); });
  await wait(400);
  let s0 = await snap();
  ok('T1 baseline-counts', s0.navPending === '5' && s0.chips.all === '全部 5' &&
    s0.chips.node === '节点区块 1' && s0.chips.status === '状态位 1' && s0.chips.inbox === '收件箱 3',
    JSON.stringify(s0.chips) + ' nav=' + s0.navPending);

  /* ---- T2 症状①②：真实坐标点「标记已确认」（收件箱条目），链路延迟 1.5s ---- */
  const cx1 = await clickReal('#pendingFullList .full-list-item[data-zf-pending-id="' + P_INB1 + '"] [data-resolve-pending]');
  ok('T2 click-visible', !!cx1.clickable, JSON.stringify(cx1) + '（先量可见性再点，不做 evaluate 直调）');
  let hit400 = null;
  for (let i = 0; i < 16; i++) {
    await wait(50);                      /* 400ms 内观察：修复版此刻应已掉数 */
    const s = await snap();
    if (s.navPending === '4') { hit400 = s; break; }
    if (i === 7) hit400 = s;             /* 约 400ms 处取样 */
  }
  const sv = hit400 || await snap();
  ok('T2 optimistic-decrement', sv.navPending === '4' && sv.chips.all === '全部 4' && sv.chips.inbox === '收件箱 2' && sv.ids.indexOf(P_INB1) < 0,
    '400ms 处 nav=' + sv.navPending + ' chips=' + JSON.stringify(sv.chips) + ' ids=' + sv.ids.join(',') + '（旧版仍 5/5，行仍在）');
  ok('T2 rpc-fired', rpcLog.filter(x => x.fn === 'fn_pending_resolve' && x.id === P_INB1).length === 1, JSON.stringify(rpcLog));

  /* 等链路回来（1.5s 延迟那份清单），确认落定后仍不反弹 */
  await wait(2200);
  const s1 = await snap();
  ok('T2 settled-no-rebound', s1.navPending === '4' && s1.ids.indexOf(P_INB1) < 0 &&
    s1.toasts.some(t => /已确认该条/.test(t)), 'nav=' + s1.navPending + ' ids=' + s1.ids.join(',') + ' toasts=' + JSON.stringify(s1.toasts));

  /* ---- T3 症状②：服务端滞后把已确认行重渲染回来，guard 必须压回「已确认 ✓」 ---- */
  resolved[P_LAG] = true; lagIds[P_LAG] = true;      /* 让该条确认后仍留在 fn_pending_list 里 */
  const cx2 = await clickReal('#pendingFullList .full-list-item[data-zf-pending-id="' + P_LAG + '"] [data-resolve-pending]');
  ok('T3 click-visible', !!cx2.clickable, JSON.stringify(cx2));
  await wait(2600);                                   /* 覆盖 app 重渲染 + guard 250ms 重贴 */
  const s2 = await snap(), pb2 = await zprobe();
  ok('T3 guard-repress', !!(s2.rowLag && s2.rowLag.present && s2.rowLag.done && s2.rowLag.btnDisabled && s2.rowLag.btnText === '已确认 ✓'),
    JSON.stringify(s2.rowLag) + '（旧版行/按钮回到可点）');
  ok('T3 probe-doneRows', !!(pb2 && pb2.doneRows >= 1), JSON.stringify(pb2 && { doneRows: pb2.doneRows, confirmed: pb2.confirmed }));

  /* ---- T4 症状②：误报 toast 改写 / 真实失败不掩盖 ---- */
  await p.evaluate(() => { window.ZF_UI.toast('标记失败：Maximum call stack size exceeded'); });
  await wait(120);
  const pb4 = await zprobe();
  const s4 = await snap();
  ok('T4 stack-toast-rewritten', !!(pb4 && pb4.rewrittenToasts >= 1) &&
    s4.toasts.some(t => /已确认该条；页面刷新未完成/.test(t)) && !s4.toasts.some(t => /标记失败[:：]Maximum/.test(t)),
    'toasts=' + JSON.stringify(s4.toasts) + ' rewritten=' + (pb4 && pb4.rewrittenToasts));
  await p.evaluate(() => { window.ZF_UI.toast('标记失败：权限不足：无权确认该条'); });
  await wait(120);
  const s4b = await snap();
  ok('T4 real-failure-passthrough', s4b.toasts.some(t => /标记失败：权限不足/.test(t)),
    'toasts=' + JSON.stringify(s4b.toasts));

  /* ---- T6 失败路径不假成功：RPC 报错时 D.pending 不动 ---- */
  const before6 = await snap();
  failIds[P_STA] = true;
  await p.evaluate(() => { window.ZF_MOD.api.nav('pending'); });
  await wait(300);
  const cx6 = await clickReal('#pendingFullList .full-list-item[data-zf-pending-id="' + P_STA + '"] [data-resolve-pending]');
  await wait(1200);
  const s6 = await snap();
  ok('T6 failure-no-local-mutation', s6.ids.indexOf(P_STA) >= 0 && s6.navPending === before6.navPending &&
    s6.toasts.some(t => /标记失败：权限不足/.test(t)), 'ids=' + s6.ids.join(',') + ' nav=' + s6.navPending + ' toasts=' + JSON.stringify(s6.toasts));
  delete failIds[P_STA];

  /* ---- T5 症状③：收件箱条目「跳回出处」落点锚定 ---- */
  await p.evaluate(() => { window.ZF_MOD.api.nav('pending'); });
  await wait(400);
  const s5pre = await snap();
  ok('T5 jump-btn-present', !!(s5pre.rowInb2 && s5pre.rowInb2.jump), JSON.stringify(s5pre.rowInb2));
  const cx5 = await clickReal('#pendingFullList .full-list-item[data-zf-pending-id="' + P_INB2 + '"] [data-jump-node][data-jump-pending]');
  ok('T5 click-visible', !!cx5.clickable, JSON.stringify(cx5));
  let s5 = null, pb5 = null, hitRow = false;
  for (let i = 0; i < 12; i++) {
    await wait(80);
    s5 = await snap(); pb5 = await zprobe();
    if (s5.inboxRowInb2 && s5.inboxRowInb2.hit) { hitRow = true; break; }
  }
  s5 = s5 || await snap(); pb5 = pb5 || await zprobe();
  ok('T5 anchored-in-inbox', hitRow && !!(pb5 && pb5.anchors >= 1 && pb5.lastAnchor && pb5.lastAnchor.pid === P_INB2 && pb5.lastAnchor.type === 'inbox'),
    'hit=' + hitRow + ' inboxRow=' + JSON.stringify(s5.inboxRowInb2) + ' lastAnchor=' + JSON.stringify(pb5 && pb5.lastAnchor));
  ok('T5 anchor-toast', s5.toasts.some(t => /已定位到目标条目/.test(t)) && !s5.toasts.some(t => /未定位到行/.test(t)),
    'toasts=' + JSON.stringify(s5.toasts));
  /* 跳转窗口内，app 自带的「未定位到行 / 已不在清单中」误导提示必须被吞（这里直接打一发同一文案到展示层） */
  await p.evaluate(() => { window.ZF_UI.toast('该条在清单里未定位到行，已回到待确认页'); });
  await wait(150);
  const s5b = await snap(), pb5b = await zprobe();
  ok('T5 misleading-toast-suppressed', !!(pb5b && pb5b.suppressedToasts >= 1) && !s5b.toasts.some(t => /未定位到行/.test(t)),
    'suppressed=' + (pb5b && pb5b.suppressedToasts) + ' toasts=' + JSON.stringify(s5b.toasts) + '（旧版会原样冒出「该条在清单里未定位到行」）');
  ok('T5 landed-on-inbox-page', s5.activePage === 'page-inbox', s5.activePage);

  /* ---- T7 已确认行再点一次：不重复发 RPC ---- */
  await p.evaluate(() => { window.ZF_MOD.api.nav('pending'); });
  await wait(300);
  const beforeRpc = rpcLog.filter(x => x.fn === 'fn_pending_resolve').length;
  const cx7 = await clickReal('#pendingFullList .full-list-item[data-zf-pending-id="' + P_LAG + '"] [data-resolve-pending]');
  await wait(300);
  const s7 = await snap();
  const afterRpc = rpcLog.filter(x => x.fn === 'fn_pending_resolve').length;
  ok('T7 no-double-submit', afterRpc === beforeRpc && !!(s7.rowLag && s7.rowLag.done && s7.rowLag.btnDisabled),
    'rpc ' + beforeRpc + '→' + afterRpc + ' row=' + JSON.stringify(s7.rowLag) + ' click=' + JSON.stringify(cx7) +
    '（旧版按钮可点，再点会发第二个 fn_pending_resolve）');

  /* ---- T8 零 JS 异常（两侧不变量） ---- */
  ok('T8 zero-pageerror', errs.length === 0, errs.join(' || ').slice(0, 300));

  await b.close(); srv.close();
  console.log(out.join('\n'));
  console.log((fails ? 'SMOKE_B252_FAIL ' + fails : 'SMOKE_B252_PASS') + ' (' + out.length + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
