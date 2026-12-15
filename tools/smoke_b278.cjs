/* 批次二七八 冒烟（BUG-266 P0 节点复制双断点 + BUG-267 P2 材料删除签名不一致）
   两个缺陷都先在产库只读实测取证（2026-12-15，登录态 REST 必现）：
   · BUG-266① 签名不匹配：fn_node_copy 真实签名 5 参；mod-b94 REV_TABLE 把 copy 也列进去 →
     有 rev 缓存的节点被注入第 6 参 p_expect_rev → PostgREST 404 PGRST202；
     而空参探测（5 参）回 400 P0001「p_node 必填」→ 旧判据 probe=!isMissingRpc(e)=true → 闸门打开（假就绪）。
   · BUG-266② 函数体 safeupdate：5 参 right 调用也回 400 21000「DELETE requires a WHERE clause」
     （Supabase safeupdate 拦截函数体内无 WHERE 的 DELETE）→ 复制写库必失败；旧判据把 21000 也算就绪。
   · BUG-267 材料删除：fn_material_delete 是 2 参 (p_material, p_confirm)，旧探针/旧调用只传 p_material →
     稳定 404 PGRST202 → 探针恒降级、「删除」永久置灰，写库也必失败。

   本冒烟桩**严格按 PostgREST 语义**回包（不按前端期望回包）：多传 p_expect_rev 就 404、空参就 400 P0001、
   safeupdate 开关打开就 400 21000、材料删除缺 p_confirm 就 404——所以旧版会在此**字面复现**缺陷。

   T0a【区分·源码锚】mod-b94 REV_TABLE 不含 fn_node_copy（仍含 move/merge）；mod-b91 有 isInternalDbErr /
      dbCodeOf / liveCopyProbe；mod-b112 探针二参 + doMatDel 带 p_confirm
   T0b【两侧不变量】index.html 冻结未动（289,862 B + sha256 d61e0c21…）
   T0c【两侧不变量】app.js 仍注册 b91 / b112 / b94
   T1a【区分】开复制弹窗即真实 dry_run 复探：plan 出「将复制 1 个节点」——旧版「预检不可用：数据层…尚未执行」
   T1b【区分】ZF_B91.state.probe.copy=true、probeWhy=ready、确认按钮可点——旧版 false + 置灰
   T1c【区分】dry_run 请求体是真实 5 参、无 p_expect_rev——旧版 6 参（缺陷字面复现）
   T2a【区分】确认复制写库请求体 5 参、p_dry_run=false
   T2b【区分】复制成功 toast「已复制 1 个节点」+ 弹窗关闭——旧版 404 报「数据层尚未执行」
   T3a【区分】safeupdate 21000 下开窗复探 → probe.copy=false、probeWhy=db（内部错误≠缺 SQL）
   T3b【区分】横幅含「内部错误」、**不含**「尚未执行」；按钮置灰「待后台更新后可用」——旧版假就绪开门
   T3c【区分】此态点确认：零写库请求 + 提示含 21000/内部错误（双击透传安全网）——旧版照样发写库请求
   T4a【区分·假就绪实锤】点「重新探测」（空参 400 P0001→函数在）后再实测：仍 DB 错误才关闸，
       state 仍 false/db、按钮仍置灰、toast「内部错误未消除」——旧版此处 probe=true 开门（假就绪）
   T5a【区分】safeupdate 撤销后重探 → state true/ready、按钮可点、plan 恢复
   T5b【区分】此态确认复制成功（写库一次）——形成「修复后可正常」闭环
   T6a【区分】材料探针请求体含 p_confirm 空串（真实二参签名）——旧版只有 p_material
   T6b【区分】资料行「删除」按钮不置灰（无 zf-b112-off、无「待后台更新」title）——旧版恒置灰
   T6c【区分】确认删除请求体 p_confirm === 逐字资料名——旧版无 p_confirm
   T6d【区分】删除成功 toast「资料已删除」+ 弹窗关闭——旧版 matDelFail「待后台更新后可用」
   T7a【两侧不变量】mod-b94 仍给 fn_node_move 注入 p_expect_rev（未过度删除）
   T7b【两侧不变量】全程零 JS 异常

   跑法：node tools/smoke_b278.cjs（SMOKE_DIST 默认 .. 即仓库根）
       红控 SMOKE_DIST=/tmp/dist_b278_pre（git archive 9229dfb 构造）：T0a/T1a/T1b/T1c/T2a/T2b/
       T3a/T3b/T3c/T4a/T5b/T6a/T6b/T6c/T6d 预期红且全程不中断，T0b/T0c/T5a/T7a/T7b 两侧皆绿 */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let MB94 = '', MB91 = '', MB112 = '', APPJS = '', INDEX = null;
try { MB94 = fs.readFileSync(path.join(DIST, 'app', 'mod-b94.js'), 'utf8'); } catch (e) { }
try { MB91 = fs.readFileSync(path.join(DIST, 'app', 'mod-b91.js'), 'utf8'); } catch (e) { }
try { MB112 = fs.readFileSync(path.join(DIST, 'app', 'mod-b112.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9750 + Math.floor(Math.random() * 100)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();

const MOD = 'm2780000-0000-4000-8000-0000000000m1';
const SRC = 'n2780000-0000-4000-8000-0000000000s1';
const MAT = 't2780000-0000-4000-8000-0000000000m1';
const MAT_TITLE = '冒烟资料甲';
const NODES = [{ id: SRC, module_id: MOD, parent_id: null, number: '1', title: '复制源节点', sort_index: 1,
  status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
/* rev 只在 v_node_ext（生产 v_nodes 无 rev 列）：源 rev=5 —— b94 中央包装据此给 move 注入 p_expect_rev，
   copy 若也被列入 REV_TABLE 就会多传第 6 参（BUG-266① 的生产链路） */
let EXTREV = [{ id: SRC, node_role: '普通', rev: 5 }];
let SAFEUPDATE = 0;                  /* 1 = fn_node_copy 函数体 safeupdate 拦截（模拟 SQL #46 未执行） */
const copyCalls = [];                /* 全部 fn_node_copy 请求体（探测与写库都在内） */
const copyWrites = [];               /* 真实写库调用（p_dry_run=false） */
const matCalls = [];                 /* 全部 fn_material_delete 请求体 */
const moveCalls = [];
let copyWritten = false;

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 1, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.27', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 }, fn_node_open: { ok: true },
  fn_relation_repairs: { items: [] }, fn_attachment_list: { items: [], total: 0 }, fn_tag_list: { items: [], total: 0, zeroUse: 0 },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 }, fn_project_blind_list: { items: [], total: 0 },
  fn_relation_extra_keys: () => ({ keys: [] }), fn_version_retention_get: () => ({ keep: 20, total: 0 }), fn_version_list: () => ({ items: [] }),
  fn_node_move: (b) => { if (b && b.p_node != null) moveCalls.push(b); return { moved: true }; },
  /* 节点复制：按 PostgREST 真实语义回包（签名/参数/函数体三层各自会炸） */
  fn_node_copy: (b) => {
    const body = b || {};
    const hasRev = Object.prototype.hasOwnProperty.call(body, 'p_expect_rev');
    copyCalls.push({ body: body, hasRev: hasRev });
    if (hasRev) {
      /* 多传函数里不存在的 p_expect_rev：PostgREST 按命名参数找不到匹配签名 */
      return { __status: 404, __json: { code: 'PGRST202', message: 'Could not find the function public.fn_node_copy with parameters p_dry_run, p_expect_rev, p_mode, p_node, p_renames, p_target_parent', details: 'Searched for the function public.fn_node_copy with parameters p_dry_run, p_expect_rev, p_mode, p_node, p_renames, p_target_parent or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache.' } };
    }
    if (body.p_node == null) {
      /* 空参探测：函数存在 → 函数体业务校验先炸 */
      return { __status: 400, __json: { code: 'P0001', message: 'p_node 必填' } };
    }
    if (SAFEUPDATE) {
      /* 函数体首句 delete from _zf30_copy_map; 无 WHERE → supabase safeupdate 拦截 */
      return { __status: 400, __json: { code: '21000', message: 'DELETE requires a WHERE clause' } };
    }
    if (body.p_dry_run) return { nodeCount: 1, blockCount: 0, conflicts: [] };
    copyWrites.push(body); copyWritten = true;
    return { copied: true, nodeCount: 1, blockCount: 0, rootId: 'n2780000-0000-4000-8000-0000000000c9' };
  },
  /* 材料删除：真实 2 参签名 */
  fn_material_delete: (b) => {
    const body = b || {};
    const hasConfirm = Object.prototype.hasOwnProperty.call(body, 'p_confirm');
    matCalls.push(body);
    if (!hasConfirm) {
      return { __status: 404, __json: { code: 'PGRST202', message: 'Searched for the function public.fn_material_delete with parameter p_material or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache.' } };
    }
    if (body.p_material == null) return { id: null, reason: '资料不存在或已删除', already: true, deleted: false };
    if (String(body.p_confirm) !== MAT_TITLE) return { __status: 400, __json: { code: 'P0001', message: '确认名称不一致' } };
    return { id: body.p_material, deleted: true, already: false, storage: [] };
  }
};

function pick(view) {
  if (view.indexOf('v_events') === 0) return [];
  if (view.indexOf('v_nodes') === 0) return NODES;
  if (view.indexOf('v_blocks') === 0) return [];
  if (view.indexOf('v_module_stats') === 0) return [
    { module_id: MOD, name: '夹具模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view.indexOf('v_node_ext') === 0) return EXTREV.slice();
  if (view.indexOf('v_block_ext') === 0) return [];
  if (view.indexOf('v_materials') === 0) return [];
  if (view.indexOf('v_material_links') === 0) return [];
  return [];
}

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/ctl/safeupdate') { SAFEUPDATE = /on=1/.test(req.url) ? 1 : 0; return J({ safeupdate: SAFEUPDATE }); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    return readBody(b => {
      let body = null; try { body = b ? JSON.parse(b) : null; } catch (e) { }
      const r = RPCS[fn];
      const out = typeof r === 'function' ? r(body) : (r || { ok: true });
      if (out && out.__status) return J(out.__json, out.__status);
      return J(out);
    });
  }
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') { if (u.indexOf('v_node_ext') >= 0) return J([{ id: SRC, node_role: '普通', rev: 5 }]); return J([]); }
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
  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'], protocolTimeout: 120000 });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror:' + e.message));
  p.on('console', m2 => { if (m2.type() === 'error' && m2.text().indexOf('Failed to load resource') < 0) errs.push('console:' + m2.text()); });
  await p.evaluateOnNewDocument(() => {
    localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
  });

  /* ---- T0 源码锚 + 冻结面 ---- */
  /* 表体里的注释会解释「为什么把 copy 移除」，注释文字本身含 fn_node_copy 字面——
     锚点校验必须先剥掉块注释，否则把注释当表项（假红）。 */
  const revTable = (MB94.match(/var REV_TABLE = \{[\s\S]*?\};/) || [''])[0].replace(/\/\*[\s\S]*?\*\//g, '');
  ok('T0a src-anchors',
    revTable.length > 0 && revTable.indexOf('fn_node_copy') < 0 &&
    revTable.indexOf('fn_node_move') >= 0 && revTable.indexOf('fn_node_merge') >= 0 &&
    MB91.indexOf('isInternalDbErr') >= 0 && MB91.indexOf('dbCodeOf') >= 0 && MB91.indexOf('liveCopyProbe') >= 0 &&
    MB112.indexOf('p_confirm: \'\'') >= 0 && MB112.indexOf("p_confirm: confirmText") >= 0,
    'REV_TABLE含copy=' + (revTable.indexOf('fn_node_copy') >= 0) + ' b91锚=' + (MB91.indexOf('isInternalDbErr') >= 0) + ' b112锚=' + (MB112.indexOf('p_confirm: confirmText') >= 0));
  ok('T0b index-frozen', INDEX && INDEX.length === 289862 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('d61e0c21') === 0,
    INDEX ? 'len=' + INDEX.length : 'no index');
  ok('T0c appjs-register', APPJS.indexOf("'b91'") >= 0 && APPJS.indexOf("'b112'") >= 0 && APPJS.indexOf("'b94'") >= 0,
    'app.js 注册行缺失');

  await p.goto('http://localhost:' + PORT + '/#knowledge', { waitUntil: 'networkidle2', timeout: 40000 });
  try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 25000 }); } catch (e) { }
  await p.evaluate(() => {
    window.__toasts = [];
    const c = document.getElementById('toastContainer');
    if (!c) return;
    const rec = () => Array.prototype.forEach.call(c.querySelectorAll('.toast span'), s => {
      if (!s.__zfLogged) { s.__zfLogged = 1; window.__toasts.push(String(s.textContent)); }
    });
    new MutationObserver(rec).observe(c, { childList: true, subtree: true, characterData: true });
    rec();
  });
  const lastToast = () => p.evaluate(() => (window.__toasts || []).slice(-3));
  const clickAct = (act, sel) => p.evaluate((a, s) => {
    let btn = s ? document.querySelector(s) : null;
    if (!btn) { btn = document.createElement('button'); btn.id = 'zfSmB278' + a; btn.setAttribute('data-b91-act', a); document.body.appendChild(btn); }
    btn.click(); return true;
  }, act, sel || null);
  const state = () => p.evaluate(() => (window.ZF_B91 && window.ZF_B91.state) || {});
  const btnInfo = () => p.evaluate(() => {
    const btn = document.querySelector('#zfB91Copy [data-b91-act="copy-confirm"]');
    return btn ? { text: btn.textContent.trim(), disabled: !!btn.disabled } : null;
  });
  const banner = () => p.evaluate(() => {
    const el = document.querySelector('#zfB91CopyGate');
    return el ? el.textContent : null;
  });
  const planText = () => p.evaluate(() => {
    const el = document.querySelector('#zfB91CopyPlan');
    return el ? el.textContent : null;
  });
  await p.evaluate((src) => { window.ZF_MOD.api.openNode(src); }, SRC);
  await wait(400);

  /* ---- T1 开窗即实测（dry_run 走真实 5 参） ---- */
  copyCalls.length = 0;
  await clickAct('copy-open'); await wait(900);
  const modalOpen = await p.evaluate(() => !!document.getElementById('zfB91Copy'));
  const plan1 = await planText();
  ok('T1a open-live-dryrun-plan', modalOpen && !!plan1 && plan1.indexOf('将复制') >= 0 && plan1.indexOf('个节点') >= 0,
    'modal=' + modalOpen + ' plan=' + JSON.stringify(plan1) + '（旧版：预检不可用·数据层尚未执行）');
  const st1 = await state(); const btn1 = await btnInfo();
  ok('T1b gate-ready-not-fake', st1.probe && st1.probe.copy === true && st1.probeWhy && st1.probeWhy.copy === 'ready' && btn1 && btn1.disabled === false,
    JSON.stringify(st1) + ' btn=' + JSON.stringify(btn1) + '（旧版：probe=false/置灰）');
  const dry = copyCalls.length ? copyCalls[copyCalls.length - 1] : null;
  ok('T1c dryrun-real-5param', !!dry && dry.hasRev === false && Object.keys(dry.body).sort().join(',') === 'p_dry_run,p_mode,p_node,p_renames,p_target_parent' && dry.body.p_dry_run === true,
    'body=' + JSON.stringify(dry && dry.body) + ' hasRev=' + (dry && dry.hasRev) + '（旧版：注入 p_expect_rev → 404）');

  /* ---- T2 确认复制写库全链 ---- */
  copyWrites.length = 0;
  await clickAct('copy-confirm', '#zfB91Copy [data-b91-act="copy-confirm"]'); await wait(1600);
  const t2 = await lastToast();
  const modalClosed2 = await p.evaluate(() => !document.getElementById('zfB91Copy'));
  const w2 = copyWrites.length ? copyWrites[copyWrites.length - 1] : null;
  ok('T2a write-real-5param', !!w2 && !Object.prototype.hasOwnProperty.call(w2, 'p_expect_rev') && w2.p_dry_run === false && w2.p_node === SRC && copyWrites.length === 1,
    'writes=' + JSON.stringify(copyWrites) + '（旧版：6 参 404）');
  ok('T2b copy-success-toast', modalClosed2 && t2.some(t => t.indexOf('已复制 1 个节点') >= 0),
    'modalClosed=' + modalClosed2 + ' toasts=' + JSON.stringify(t2) + '（旧版：toast 数据层尚未执行）');

  /* ---- T3 safeupdate 21000：内部错误必须关闸（不是缺 SQL，也不是就绪） ---- */
  await p.evaluate(() => fetch('/ctl/safeupdate?on=1'));
  await p.evaluate(() => { window.ZF_B91.state.probe.copy = null; });
  copyCalls.length = 0; copyWrites.length = 0;
  await clickAct('copy-open'); await wait(1200);
  const st3 = await state(); const btn3 = await btnInfo(); const ban3 = await banner(); const plan3 = await planText();
  ok('T3a safeupdate-closed-as-db', st3.probe && st3.probe.copy === false && st3.probeWhy && st3.probeWhy.copy === 'db',
    JSON.stringify(st3) + '（旧版：probe=!isMissingRpc(21000)=true 假就绪）');
  ok('T3b banner-distinguishes-internal', btn3 && btn3.disabled === true && btn3.text === '待后台更新后可用' &&
    !!ban3 && ban3.indexOf('内部错误') >= 0 && ban3.indexOf('尚未执行') < 0 && plan3 && plan3.indexOf('内部错误') >= 0,
    'btn=' + JSON.stringify(btn3) + ' banner=' + JSON.stringify((ban3 || '').slice(0, 120)) + ' plan=' + JSON.stringify(plan3));
  copyWrites.length = 0; await p.evaluate(() => { window.__toasts = []; });
  /* 按钮此时已置灰：disabled 元素的 click 不会派发，需先解禁以模拟「双击透传」，
     验证 doCopy 的写前守卫是否兜住（零写库 + 提示指向内部错误） */
  await p.evaluate(() => { const b = document.querySelector('#zfB91Copy [data-b91-act="copy-confirm"]'); if (b) b.disabled = false; });
  await clickAct('copy-confirm', '#zfB91Copy [data-b91-act="copy-confirm"]'); await wait(800);
  const t3 = await lastToast();
  ok('T3c closed-gate-blocks-write', copyWrites.length === 0 && t3.some(t => t.indexOf('21000') >= 0 || t.indexOf('内部错误') >= 0),
    'writes=' + copyWrites.length + ' toasts=' + JSON.stringify(t3) + '（旧版：假就绪 → 发出写库请求）');

  /* ---- T4 重新探测：空参 P0001 只证「函数在」，仍须实测复探（假就绪实锤点） ---- */
  await clickAct('reprobe-copy', '#zfB91Copy [data-b91-act="reprobe-copy"]'); await wait(1500);
  const st4 = await state(); const btn4 = await btnInfo(); const t4 = await lastToast();
  ok('T4a reprobe-still-closed-on-db', !!st4.probe && st4.probe.copy === false && st4.probeWhy && st4.probeWhy.copy === 'db' &&
    btn4 && btn4.disabled === true && t4.some(t => t.indexOf('内部错误未消除') >= 0),
    JSON.stringify(st4) + ' btn=' + JSON.stringify(btn4) + ' toasts=' + JSON.stringify(t4) + '（旧版：probe=true 开门=假就绪）');

  /* ---- T5 SQL #46 修复后重探 → 复开 → 复制成功（闭环） ---- */
  await p.evaluate(() => fetch('/ctl/safeupdate?on=0'));
  await p.evaluate(() => { window.ZF_B91.state.probe.copy = null; });
  copyCalls.length = 0; copyWrites.length = 0;
  await clickAct('reprobe-copy', '#zfB91Copy [data-b91-act="reprobe-copy"]'); await wait(1500);
  const st5 = await state(); const btn5 = await btnInfo(); const plan5 = await planText();
  ok('T5a reopen-after-fix', !!st5.probe && st5.probe.copy === true && (st5.probeWhy || {}).copy === 'ready' &&
    btn5 && btn5.disabled === false && !!plan5 && plan5.indexOf('将复制') >= 0,
    JSON.stringify(st5) + ' btn=' + JSON.stringify(btn5) + ' plan=' + JSON.stringify(plan5));
  copyWrites.length = 0;
  await clickAct('copy-confirm', '#zfB91Copy [data-b91-act="copy-confirm"]'); await wait(1600);
  const t5 = await lastToast();
  ok('T5b copy-works-after-fix', copyWrites.length === 1 && !Object.prototype.hasOwnProperty.call(copyWrites[0], 'p_expect_rev') &&
    t5.some(t => t.indexOf('已复制 1 个节点') >= 0),
    'writes=' + JSON.stringify(copyWrites) + ' toasts=' + JSON.stringify(t5));

  /* ---- T6 BUG-267 材料删除：二参探针 + 逐字确认名 ---- */
  await p.evaluate((mat, title) => {
    const list = document.querySelector('#resourceView .resource-list');
    if (!list) return;
    list.innerHTML = '<div class="resource-card" id="zfSmB278Mat"><div class="resource-copy"><strong>' + title +
      '</strong><small>未拆解 · 刚刚 · 公开</small></div>' +
      '<button type="button" class="text-link" data-reveal-material="' + mat + '" data-zf-material-open="' + mat + '">查看</button></div>';
    document.dispatchEvent(new Event('zf:node-open'));
  }, MAT, MAT_TITLE);
  await wait(900);
  const delBtn = () => p.evaluate(() => {
    const b = document.querySelector('#zfSmB278Mat [data-b112-act="mat-del"]');
    return b ? { has: true, off: b.classList.contains('zf-b112-off'), title: b.getAttribute('title') || '' } : { has: false };
  });
  const db6 = await delBtn();
  const probeCall = matCalls.length ? matCalls[0] : null;
  ok('T6a probe-two-param', !!probeCall && Object.prototype.hasOwnProperty.call(probeCall, 'p_confirm') && probeCall.p_material === null && probeCall.p_confirm === '',
    'probe=' + JSON.stringify(probeCall) + '（旧版：仅 p_material → 404）');
  ok('T6b delete-btn-enabled', db6.has === true && db6.off === false && db6.title.indexOf('待后台更新') < 0,
    JSON.stringify(db6) + '（旧版：恒置灰+待后台更新提示）');
  await p.evaluate(() => {
    const b = document.querySelector('#zfSmB278Mat [data-b112-act="mat-del"]');
    if (b) b.click();
  });
  await wait(600);
  const modal6 = await p.evaluate(() => !!document.getElementById('zfB112MatDel'));
  const typed6 = await p.evaluate((title) => {
    const inp = document.getElementById('zfB112DelName');
    if (!inp) return false;
    inp.value = title; inp.dispatchEvent(new Event('input', { bubbles: true })); return true;
  }, MAT_TITLE);
  matCalls.length = 0;
  await p.evaluate(() => { const btn = document.getElementById('zfB112DelOk'); if (btn) btn.click(); });
  await wait(1400);
  const confirmCall = matCalls.length ? matCalls[matCalls.length - 1] : null;
  ok('T6c confirm-carries-title', modal6 === true && typed6 === true && !!confirmCall &&
    confirmCall.p_material === MAT && confirmCall.p_confirm === MAT_TITLE,
    'modal=' + modal6 + ' typed=' + typed6 + ' call=' + JSON.stringify(confirmCall) + '（旧版：无 p_confirm → 404）');
  const t6 = await lastToast();
  const modal6Closed = await p.evaluate(() => !document.getElementById('zfB112MatDel'));
  ok('T6d delete-success', modal6Closed === true && t6.some(t => t.indexOf('资料已删除') >= 0),
    'closed=' + modal6Closed + ' toasts=' + JSON.stringify(t6) + '（旧版：matDelFail 待后台更新后可用）');

  /* ---- T7 不变量：b94 未过度删除（move 仍注入）+ 零 JS 异常 ---- */
  moveCalls.length = 0;
  await p.evaluate((src) => { return window.ZF_MOD.api.API.nodeMove(src, null, null); }, SRC);
  await wait(600);
  ok('T7a move-still-injects-rev', moveCalls.length === 1 && moveCalls[0].p_expect_rev === 5,
    'moveCalls=' + JSON.stringify(moveCalls) + '（b94 只该移除 copy，move/merge 注入必须保留）');
  ok('T7b zero-js-errors', errs.length === 0, errs.slice(0, 5).join(' | '));

  console.log('--- SMOKE_B278 SUMMARY: ' + (out.length - fails) + '/' + out.length + ' PASS (fails=' + fails + ') ---');
  await b.close(); srv.close();
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('SMOKE_B278 CRASH ' + (e && e.stack || e)); process.exit(2); });
