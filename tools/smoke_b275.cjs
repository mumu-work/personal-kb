/* 批次二七五 冒烟（BUG-262 合并弹窗「保留方」下拉误选 + BUG-263 冲突文案主体错位/丢选择）
   BUG-262 根因：openMergeModal 占位项只 disabled 不 selected——浏览器自动选中首个未禁用项（selectedIndex=1），
   doMerge 的 !target 空值守卫（原 mod-b91.js:801）UI 不可达，用户不改选即误并进列表首项（批254 首程已实发）。
   修法：mergeTargetOptions 占位项 selected+disabled（默认空态守卫可达）+ paintMergeSummary「源 → 保留方」实时摘要。
   BUG-263 根因：fn_node_merge 的 p_expect_rev 版本比对实际锚定【被合并方/源】（2026-12-15 线上只读探针：
   源 rev26/保留方 rev12 提交 expect 999999 → {conflict:true,currentRev:26}；批254 事故后源 rev=5、保留方恒 0），
   文案却断言「保留方已被他人修改」；且冲突分支先 Uclose 再 refresh（丢弃用户已选保留方）。
   修法：rev 显式改从源取（生产实际由 mod-b94 中央包装从 v_node_ext 注入源 rev——本冒烟按生产链路验证）；
   冲突两路（mod-b94 转抛的 rev-conflict 错误 / 理论 resolve 路）统一：弹窗不关、S.mergeKeep 记忆选择
   （重开复选）、按钮复位、文案主体=被合并方。

   T0a【区分】源码锚：app/mod-b91.js 含 BUG-262/BUG-263 注释 + mergeTargetOptions/paintMergeSummary/zfConflict
   T0b【两侧不变量】app.js 注册行含 'b91'
   T0c【两侧不变量】index.html 冻结基线未动（289,862 B + sha256 d61e0c21…）
   T1【区分·验收1】开弹窗默认 selectedIndex=0、value 空、占位 disabled——旧版 selectedIndex=1（缺陷字面复现）；
       直接点确认被守卫拦截（toast 请选择保留方节点 + 零 fn_node_merge 写入 + 弹窗保持打开）
   T2【区分·验收3】#zfB91MergeSummary 初始显「源 → （未选保留方…）」；选中后实时变「1 源节点 → 2 保留候选一」——旧版无摘要元素
   T3【两侧不变量·验收2】正常合并：fn_node_merge 收到 p_source=源/p_target=保留候选一/p_keep_blocks/p_expect_rev=源 rev3
       （v_node_ext 注入，锚定源）；toast 合并完成；弹窗关闭；合并后定位到保留方节点
   T4【区分·验收4】构造冲突（桩回 {conflict:true,currentRev:4}，走 mod-b94 rev-conflict 错误路）：
       弹窗不关、下拉仍选中保留候选二、toast「被合并方已被他人修改」——旧版弹窗已关+文案主体错（字面复现）；
       取消后重开弹窗：保留候选二复选（S.mergeKeep 记忆，摘要方向正确）
   T5【区分·验收4续】冲突后重试成功：b94 已按 currentRev 对齐缓存 → p_expect_rev=4 重试通过、弹窗关闭
   T6【两侧不变量·验收5】防回归：合并到自身被拦截（toast+零写入）；全程零 JS 异常

   跑法：node tools/smoke_b275.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=/tmp/dist_b275_pre（git archive 7c5da9d 构造），T0a/T1/T2/T4/T5 预期红
       且全程不中断，T0b/T0c/T3/T6 两侧皆绿 */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let MB91 = '', APPJS = '', INDEX = '';
try { MB91 = fs.readFileSync(path.join(DIST, 'app', 'mod-b91.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9950 + Math.floor(Math.random() * 100)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();

/* ---------- 夹具：同模块三个节点（源/保留候选一/保留候选二）+ 源 1 区块 ----------
   rev 只存在于 v_node_ext（生产 v_nodes 无 rev 列）：源 rev=3 —— 生产链路由 mod-b94 中央包装
   从 EXT 缓存给 fn_node_merge 注入 p_expect_rev（锚定源），本冒烟按同链路验证。 */
const MOD = 'm2750000-0000-4000-8000-0000000000m1';
const SRC = 'n2750000-0000-4000-8000-0000000000s1';
const T1 = 'n2750000-0000-4000-8000-0000000000t1';
const T2 = 'n2750000-0000-4000-8000-0000000000t2';
const BLK = 'b2750000-0000-4000-8000-0000000000b1';
const NODES = [
  { id: SRC, module_id: MOD, parent_id: null, number: '1', title: '源节点', sort_index: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
  { id: T1, module_id: MOD, parent_id: null, number: '2', title: '保留候选一', sort_index: 2, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
  { id: T2, module_id: MOD, parent_id: null, number: '3', title: '保留候选二', sort_index: 3, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }
];
const BLOCKS = [{ id: BLK, node_id: SRC, type: 'text', title: '源区块甲', content: '源内容', sort_index: 0, deleted_at: null, created_at: iso(7200e3), updated_at: iso(3600e3) }];
let EXTREV = [{ id: SRC, node_role: '普通', rev: 3 }];

const mergeCalls = [];
let mergeResponses = [];   /* 队列：显式压入的响应优先；默认成功 */
const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 3, blocks: 1, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.26', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 }, fn_node_open: { ok: true },
  fn_relation_repairs: { items: [] }, fn_attachment_list: { total: 0, items: [] },
  fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_relation_extra_keys: () => ({ keys: ['confidence'] }),
  fn_version_retention_get: () => ({ keep: 20, total: 0, active: 0, tombstoned: 0, milestones: 0 }),
  fn_version_list: () => ({ items: [] }),
  /* 合并桩：null 参数=探测调用（不入账）；真实调用入账并按响应队列回包 */
  fn_node_merge: (body) => {
    if (!body || body.p_source == null) return { ok: true };
    mergeCalls.push(body);
    if (mergeResponses.length) {
      const r = mergeResponses.shift();
      /* 冲突=外部写入者已抬 rev：同步 v_node_ext 桩（模拟他端写入，refresh 重拉后 REV 对齐） */
      if (r && r.conflict === true && typeof r.currentRev === 'number')
        EXTREV = [{ id: body.p_source, node_role: '普通', rev: r.currentRev }];
      return r;
    }
    return { merged: true, keptBlocks: 1, trashedBlocks: 0, childrenMoved: 0, relationsMoved: 0, relationsInvalidated: 0 };
  }
};

function pick(view, url) {
  if (view.indexOf('v_events') === 0) return [];
  if (view.indexOf('v_nodes') === 0) return NODES;
  if (view.indexOf('v_blocks') === 0) return BLOCKS;
  if (view.indexOf('v_module_stats') === 0) return [
    { module_id: MOD, name: '夹具模块', intro: 'x', node_count: 3, block_count: 1, done_count: 0, sort_index: 1 }];
  if (view.indexOf('v_node_ext') === 0) return EXTREV.slice();
  if (view.indexOf('v_block_ext') === 0) return [];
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
    return readBody(b => {
      try {
        let body = null; try { body = b ? JSON.parse(b) : null; } catch (e) { }
        const r = RPCS[fn];
        return J(typeof r === 'function' ? r(body) : (r || { ok: true }));
      } catch (e) {
        return J({ code: 'P0001', message: String((e && e.message) || e) }, 500);
      }
    });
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
let fails = 0;
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };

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
  ok('T0a src-mod-b91-anchors', MB91.indexOf('BUG-262') >= 0 && MB91.indexOf('BUG-263') >= 0 &&
    MB91.indexOf('mergeTargetOptions') >= 0 && MB91.indexOf('paintMergeSummary') >= 0 && MB91.indexOf('zfConflict') >= 0,
    'app/mod-b91.js 缺失或锚不全（旧版：占位只 disabled 不 selected、无摘要、无 zfConflict 分支）');
  ok('T0b src-appjs-register', APPJS.indexOf("'b91'") >= 0, 'app.js 未注册 b91');
  ok('T0c index-frozen', INDEX && INDEX.length === 289862 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('d61e0c21') === 0, INDEX ? 'len=' + INDEX.length : 'no index');

  await p.goto('http://localhost:' + PORT + '/#knowledge', { waitUntil: 'networkidle2', timeout: 30000 });
  try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
  /* 打开源节点 + 注入测试入口（UonAct 走 document 捕获委托，任意 [data-b91-act] 均可达） */
  await p.evaluate((src) => { window.ZF_MOD.api.openNode(src); }, SRC);
  await wait(400);
  const openModal = () => p.evaluate(() => {
    let btn = document.getElementById('zfSmB275Open');
    if (!btn) { btn = document.createElement('button'); btn.id = 'zfSmB275Open'; btn.setAttribute('data-b91-act', 'merge-open'); document.body.appendChild(btn); }
    btn.click();
  });
  const modalOpen = () => p.evaluate(() => !!document.getElementById('zfB91Merge'));
  const selState = () => p.evaluate(() => {
    const s = document.getElementById('zfB91MergeTarget');
    if (!s) return { missing: true };
    const ph = s.options[0];
    return { idx: s.selectedIndex, value: s.value, phText: ph ? ph.textContent.trim() : null, phDisabled: ph ? !!ph.disabled : null, optCount: s.options.length };
  });
  const summary = () => p.evaluate(() => {
    const el = document.getElementById('zfB91MergeSummary');
    return el ? el.textContent : null;
  });
  const pickOpt = val => p.evaluate((v) => {
    const s = document.getElementById('zfB91MergeTarget');
    if (!s) return false;
    s.value = v; s.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }, val);
  const clickConfirm = () => p.evaluate(() => {
    const btn = document.querySelector('#zfB91Merge [data-b91-act="merge-confirm"]');
    if (btn) { btn.click(); return true; }
    return false;
  });
  const clickCancel = () => p.evaluate(() => {
    const btn = document.querySelector('#zfB91Merge [data-b91-act="merge-cancel"]');
    if (btn) { btn.click(); return true; }
    return false;
  });
  const lastToast = () => p.evaluate(() => (window.__toasts || []).slice(-2));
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

  /* ---- T1 验收1：默认空态 + 空值守卫 ---- */
  await openModal(); await wait(300);
  const s1 = await selState();
  ok('T1a placeholder-selected-empty', await modalOpen() && s1.idx === 0 && s1.value === '' && s1.phDisabled === true &&
    String(s1.phText || '').indexOf('请选择保留方') >= 0,
    JSON.stringify(s1) + '（旧版：selectedIndex=1 自动选中首项，守卫不可达——缺陷字面复现）');
  mergeCalls.length = 0;
  const clicked1 = await clickConfirm(); await wait(600);
  const t1 = await lastToast();
  ok('T1b empty-guard-blocks', clicked1 === true && t1.some(t => t.indexOf('请选择保留方') >= 0) && mergeCalls.length === 0 && await modalOpen(),
    'toasts=' + JSON.stringify(t1) + ' mergeCalls=' + mergeCalls.length + ' modalOpen=' + modalOpen());

  /* ---- T2 验收3：源 → 保留方实时摘要 ---- */
  const sum0 = await summary();
  ok('T2a summary-empty-state', sum0 !== null && sum0.indexOf('1 源节点') >= 0 && sum0.indexOf('未选保留方') >= 0,
    'summary=' + JSON.stringify(sum0) + '（旧版：无 #zfB91MergeSummary 元素）');
  const picked1 = await pickOpt(T1); await wait(200);
  const sum1 = await summary();
  const s2 = await selState();
  ok('T2b summary-live-update', picked1 === true && s2.value === T1 && sum1.indexOf('1 源节点') >= 0 && sum1.indexOf('2 保留候选一') >= 0 && sum1.indexOf('→') >= 0,
    'summary=' + JSON.stringify(sum1));

  /* ---- T3 验收2：正常合并全链 ---- */
  mergeCalls.length = 0;
  const clicked2 = await clickConfirm(); await wait(1500);
  const t2 = await lastToast();
  const cur = await p.evaluate(() => window.ZF_MOD.api.current.nodeId);
  ok('T3a merge-rpc-args', clicked2 === true && mergeCalls.length === 1 &&
    mergeCalls[0].p_source === SRC && mergeCalls[0].p_target === T1 &&
    JSON.stringify(mergeCalls[0].p_keep_blocks) === JSON.stringify([BLK]) && mergeCalls[0].p_expect_rev === 3,
    'mergeCalls=' + JSON.stringify(mergeCalls));
  ok('T3b merge-success-flow', await modalOpen() === false && t2.some(t => t.indexOf('合并完成') === 0) && cur === T1,
    'modalOpen=' + modalOpen() + ' toasts=' + JSON.stringify(t2) + ' current=' + cur);

  /* ---- T4 验收4：构造冲突（走 mod-b94 rev-conflict 错误路） ---- */
  await p.evaluate((src) => { window.ZF_MOD.api.openNode(src); }, SRC);
  await wait(300);
  await openModal(); await wait(300);
  const picked2 = await pickOpt(T2); await wait(200);
  mergeCalls.length = 0;
  mergeResponses.push({ conflict: true, currentRev: 4 });
  const clicked3 = await clickConfirm(); await wait(1200);
  const s4 = await selState();
  const t4 = await lastToast();
  const btnState = await p.evaluate(() => {
    const btn = document.querySelector('#zfB91Merge [data-b91-act="merge-confirm"]');
    return btn ? { text: btn.textContent.trim(), disabled: !!btn.disabled } : null;
  });
  ok('T4a conflict-keeps-modal-selection', clicked3 === true && await modalOpen() === true && s4.value === T2 &&
    t4.some(t => t.indexOf('被合并方已被他人修改') >= 0) && btnState && btnState.text === '确认合并' && btnState.disabled === false,
    'modalOpen=' + modalOpen() + ' sel=' + JSON.stringify(s4) + ' toasts=' + JSON.stringify(t4) + ' btn=' + JSON.stringify(btnState) +
    '（旧版：弹窗已关、选择丢弃、文案「保留方已被他人修改」主体错——字面复现）');
  ok('T4b conflict-rev-anchors-source', mergeCalls.length === 1 && mergeCalls[0].p_source === SRC && mergeCalls[0].p_target === T2 && mergeCalls[0].p_expect_rev === 3,
    'mergeCalls=' + JSON.stringify(mergeCalls));
  /* 取消 → 重开：S.mergeKeep 记忆复选（验收4「重开后不丢」） */
  await clickCancel(); await wait(300);
  await openModal(); await wait(300);
  const s4b = await selState();
  const sum4 = await summary();
  ok('T4c reopen-restores-selection', s4b.value === T2 && s4b.idx > 0 && sum4.indexOf('3 保留候选二') >= 0 && sum4.indexOf('1 源节点') >= 0,
    'sel=' + JSON.stringify(s4b) + ' summary=' + JSON.stringify(sum4));

  /* ---- T5 验收4续：冲突后重试成功（b94 已按 currentRev=4 对齐缓存） ---- */
  mergeCalls.length = 0;
  const clicked4 = await clickConfirm(); await wait(1500);
  const t5 = await lastToast();
  ok('T5a retry-after-conflict-succeeds', clicked4 === true && mergeCalls.length === 1 && mergeCalls[0].p_expect_rev === 4 &&
    mergeCalls[0].p_target === T2 && await modalOpen() === false && t5.some(t => t.indexOf('合并完成') === 0),
    'mergeCalls=' + JSON.stringify(mergeCalls) + ' modalOpen=' + modalOpen() + ' toasts=' + JSON.stringify(t5));

  /* ---- T6 验收5：防回归——合并到自身拦截 + 零异常 ---- */
  await p.evaluate((src) => { window.ZF_MOD.api.openNode(src); }, SRC);
  await wait(300);
  await openModal(); await wait(300);
  const s6 = await selState();
  const srcOpt = await p.evaluate((src) => {
    const s = document.getElementById('zfB91MergeTarget');
    return s ? Array.prototype.some.call(s.options, o => o.value === src) : false;
  }, SRC);
  ok('T6a merge-to-self-unreachable', srcOpt === false && s6.optCount === 3 &&
    MB91.indexOf('保留方不能是被合并方自己') >= 0,
    'srcOpt=' + srcOpt + ' optCount=' + s6.optCount + '（源在 inSubtreeOf 过滤内不可选；:802 守卫为兜底不变）');
  ok('T6b zero-js-errors', errs.length === 0, errs.join(';').slice(0, 240));
  await b.close(); srv.close();
  console.log('\n==== smoke_b275 ' + (fails ? fails + ' FAIL' : 'ALL PASS') + ' ====');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
