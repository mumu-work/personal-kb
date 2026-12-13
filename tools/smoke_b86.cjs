/* 批次M8重跑 冒烟（任务 7718663880934706113）：M8-F09 原始资料转目录 + M8-F10 收件箱老化与分流（mod-b86 既有实现复验）
   T0 【区分】源码断言：mod-b86.js 存在且含 F09/F10 标记；app.js 注册 'b86'
   T1 【区分·F09】资料卡「按模板拆分为知识目录」→ 预览 3 节点 → 确认 → 3 次 fn_node_create + fn_material_split 带 3 id
       + 结果「与预览一致 ✓」+ 拆出清单；原文保留（拆分过程零 fn_material_update/delete、零 materials REST 写）
   T2 【区分·F10】首页老化面板「2 条」（40/45 天老化 2 条、3 天新条目不计）→ 点开 → 只勾 P1 批量转资料
       → fn_material_add + fn_pending_resolve(P1) → 面板计数即时变「1 条」
   T3 【区分·F10】再点开 → P3 批量转节点 → fn_node_create + fn_block_create(原大纲) + fn_pending_resolve(P3) → 面板「0 条」
   T4 【两侧不变量】全程零 JS 异常
   跑法：node tools/smoke_b86.cjs；红控 SMOKE_DIST=../../dist_before（T0/T1/T2/T3 预期红，T4 两侧皆绿） */
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let SRC = '', APPJS = '';
try { SRC = fs.readFileSync(path.join(DIST, 'app', 'mod-b86.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9700 + Math.floor(Math.random() * 200)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const MID = 'm0860000-0000-4000-8000-0000000000a1';
const N_A = 'n0860000-0000-4000-8000-0000000000a1';
const MAT1 = 'a0860000-0000-4000-8000-0000000000a1';
const P1 = 'e0860000-0000-4000-8000-0000000000a1'; /* 老化 40 天 → 转资料 */
const P2 = 'e0860000-0000-4000-8000-0000000000a2'; /* 3 天新条目 → 不计入老化 */
const P3 = 'e0860000-0000-4000-8000-0000000000a3'; /* 老化 45 天 → 转节点 */

const MAT_BODY = '# 1 第一章\n[原大纲] 第一章正文\n## 1.1 小节一\n[原大纲] 小节一内容\n# 2 第二章\n[原大纲] 第二章正文';
const MATERIALS = [
  { id: MAT1, title: 'b86r夹具·长文资料', body: MAT_BODY, is_sensitive: false, status: '未拆解',
    material_type: 'doc', tags: [], created_at: iso(50 * 86400e3), updated_at: iso(50 * 86400e3) }
];
const NODES = [
  { id: N_A, module_id: MID, parent_id: null, number: '1', title: '既有节点甲', sort_index: 1, rev: 1,
    status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }
];
const PENDING = [
  { id: P1, source_type: 'inbox', text: 'b86r夹具·老化条目一：空调装配注意事项', handled_as: null, deleted_at: null, created_at: iso(40 * 86400e3) },
  { id: P2, source_type: 'inbox', text: 'b86r夹具·新条目不老化', handled_as: null, deleted_at: null, created_at: iso(3 * 86400e3) },
  { id: P3, source_type: 'inbox', text: 'b86r夹具·老化条目三：焊接参数记录', handled_as: null, deleted_at: null, created_at: iso(45 * 86400e3) }
];

/* RPC 调用台账（断言写路径用） */
const CALLS = [];
let nodeSeq = 0;
const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 1, blocks: 0, relations: 0, pendingItems: 3, versions: 0, statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(3600e3), lastBackupBytes: 1000 }),
  fn_pending_list: () => ({ items: PENDING.filter(x => !x.__gone), total: PENDING.length }),
  fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 }, fn_version_list: { items: [] },
  fn_search: { groups: {}, items: [], total: 0 }, fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_node_create: (a) => ({ id: 'n086new0-0000-4000-8000-' + String(++nodeSeq).padStart(12, '0'), module_id: a.p_module, parent_id: a.p_parent, number: a.p_number, title: a.p_title, status: a.p_status }),
  fn_block_create: (a) => ({ id: 'b086new0-0000-4000-8000-0000' + String(nodeSeq).padStart(8, '0'), ok: true }),
  fn_material_split: (a) => ({ ok: true, created: (a.p_node_ids || []).length }),
  fn_material_add: (a) => ({ id: 'a086new0-0000-4000-8000-0000000000a1', title: a.p_title }),
  fn_pending_resolve: (a) => { const it = PENDING.filter(x => x.id === a.p_item)[0]; if (it) it.__gone = true; return { ok: true }; }
};
function pick(view, query) {
  const qy = query || '';
  if (view === 'v_module_stats') return [
    { module_id: MID, name: '模块甲', intro: 'x', node_count: 1, block_count: 0, done_count: 0, progress: 0, sort_index: 1 }];
  if (view === 'v_nodes') {
    if (/deleted_at=not\.is\.null/.test(qy)) return [];
    return NODES;
  }
  if (view === 'v_materials') return MATERIALS;
  if (view === 'v_node_ext') return NODES.map(n => ({ id: n.id, node_role: '普通', rev: n.rev }));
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
    return readBody(bd => {
      let args = {}; try { args = JSON.parse(bd || '{}'); } catch (e) { }
      CALLS.push({ fn: fn, args: args });
      const r = RPCS[fn];
      return J(typeof r === 'function' ? r(args) : (r !== undefined ? r : { ok: true }));
    });
  }
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') { CALLS.push({ fn: 'REST_WRITE:' + req.method + ':' + u, args: {} }); return J({}); }
    return J(pick(u.split('/rest/v1/')[1], req.url) || []);
  }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
});

const out = [];
const ok = (n, c, d) => { out.push((c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : '')); };
const callsOf = fn => CALLS.filter(c => c.fn === fn);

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
  async function gotoPage(hash) {
    await p.goto(`http://localhost:${PORT}/${hash}`, { waitUntil: 'networkidle2', timeout: 30000 });
    try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
    await wait(900);
  }
  async function waitFn(fn, ms) { try { await p.waitForFunction(fn, { timeout: ms || 8000 }); return true; } catch (e) { return false; } }
  /* Node 侧轮询台账（闭包常量进不了 page 上下文，批71 教训） */
  async function waitCalls(fn, n, ms) {
    const t0 = Date.now();
    while (Date.now() - t0 < (ms || 10000)) { if (callsOf(fn).length >= n) return true; await wait(200); }
    return false;
  }
  async function clickSel(sel) {
    return p.evaluate(s => { const el = document.querySelector(s); if (!el) return false; el.click(); return true; }, sel);
  }

  try {
    /* ========== T0 源码静态断言（区分性） ========== */
    const t0 = {
      modExists: SRC.length > 0,
      f09: SRC.indexOf('M8-F09') >= 0 && SRC.indexOf('按模板拆分为知识目录') >= 0,
      f10: SRC.indexOf('M8-F10') >= 0 && SRC.indexOf('AGING_DAYS = 30') >= 0,
      splitRPC: SRC.indexOf('materialSplit') >= 0 && SRC.indexOf('createNode') >= 0,
      registered: /'b86'/.test(APPJS)
    };
    ok('T0 源码：mod-b86 存在 + F09/F10 标记 + 写路复用 createNode/materialSplit + app.js 注册',
      t0.modExists && t0.f09 && t0.f10 && t0.splitRPC && t0.registered, JSON.stringify(t0));

    /* ========== T1 F09 资料按模板拆目录（区分性） ========== */
    await gotoPage('#/inbox');
    await waitFn(() => !!document.querySelector('#resourceTabBtn'), 8000);
    await clickSel('#resourceTabBtn');
    await waitFn(() => !!document.querySelector('#resourceView .resource-card'), 8000);
    const hasSplitBtn = await waitFn(() => !!document.querySelector('#resourceView .zf-b86-split-btn'), 10000);
    /* 拆分起点线：之后出现的 materials 写才算拆分路径的改写（渲染期既有统计回写不计） */
    await wait(400);
    const baseline = CALLS.length;
    await clickSel('#resourceView .zf-b86-split-btn');
    const modalUp = await waitFn(() => {
      const m = document.querySelector('#zfB86Split');
      return m && m.textContent.indexOf('3') >= 0 && m.textContent.indexOf('第一章') >= 0;
    }, 8000);
    await clickSel('[data-b86-act="split-confirm"]');
    const resultUp = await waitFn(() => !!document.querySelector('#zfB86SplitResult'), 15000);
    await waitCalls('fn_material_split', 1, 10000);
    await wait(500);
    const resTxt = await p.evaluate(() => (document.querySelector('#zfB86SplitResult') || {}).textContent || '');
    const creates = callsOf('fn_node_create');
    const splits = callsOf('fn_material_split');
    const splitIds = splits.length ? (splits[0].args.p_node_ids || []) : [];
    const splitCalls = CALLS.slice(baseline);
    const matWrites = splitCalls.filter(c => c.fn === 'fn_material_update' || c.fn === 'fn_material_delete' || c.fn.indexOf('REST_WRITE:') === 0 && c.fn.indexOf('materials') >= 0);
    const blockCreates = callsOf('fn_block_create');
    const failedTxt = resTxt.indexOf('没成功');
    ok('T1 F09：拆分按钮→预览 3 节点→确认→3 建节点+3 正文块+split 带 3 id+与预览一致+清单留痕+原文零改写',
      hasSplitBtn && modalUp && resultUp &&
      creates.length === 3 && splitIds.length === 3 &&
      resTxt.indexOf('与预览一致') >= 0 && resTxt.indexOf('第一章') >= 0 &&
      blockCreates.length === 3 && matWrites.length === 0 && failedTxt < 0,
      JSON.stringify({ hasSplitBtn, modalUp, resultUp, creates: creates.length, splitIds: splitIds.length, blocks: blockCreates.length, matWrites: matWrites.map(x => x.fn), failedTxt, res: resTxt.slice(0, 120) }));

    /* ========== T2 F10 老化面板 + 批量转资料 + 计数即时减少（区分性） ========== */
    await gotoPage('#/');
    const panelUp = await waitFn(() => {
      const el = document.querySelector('#zfB86Aging');
      return el && el.textContent.indexOf('2 条') >= 0;
    }, 10000);
    await clickSel('[data-b86-act="aging-open"]');
    const agingModalUp = await waitFn(() => {
      const m = document.querySelector('#zfB86AgingModal');
      return m && m.querySelectorAll('.zf-b86-aging-ck').length === 2;
    }, 8000);
    /* 只勾 P1：先取消全选，再单勾 P1 */
    await clickSel('[data-b86-act="aging-none"]');
    await p.evaluate(id => {
      const ck = document.querySelector('.zf-b86-aging-ck[data-b86-ck="' + id + '"]');
      if (ck) { ck.checked = true; }
    }, P1);
    await clickSel('[data-b86-act="aging-to-material"]');
    await waitCalls('fn_pending_resolve', 1, 10000);
    await wait(600);
    const matAdds = callsOf('fn_material_add');
    const resolves1 = callsOf('fn_pending_resolve');
    const panelAfter1 = await p.evaluate(() => (document.querySelector('#zfB86Aging .zf-b86-aging-count') || {}).textContent || '');
    ok('T2 F10：首页老化面板 2 条（新条目不计）→ 单勾 P1 转资料 → materialAdd+resolve(P1) → 计数即时减为 1 条',
      panelUp && agingModalUp && matAdds.length === 1 && resolves1.length === 1 &&
      resolves1[0].args.p_item === P1 && panelAfter1.trim().indexOf('1 条') === 0,
      JSON.stringify({ panelUp, agingModalUp, matAdds: matAdds.length, resolves: resolves1.map(r => r.args.p_item), panelAfter1 }));

    /* ========== T3 F10 批量转节点路径（区分性） ========== */
    await clickSel('[data-b86-act="aging-open"]');
    await waitFn(() => {
      const m = document.querySelector('#zfB86AgingModal');
      return m && m.querySelectorAll('.zf-b86-aging-ck').length === 1;
    }, 8000);
    const createsBefore = callsOf('fn_node_create').length;
    await clickSel('[data-b86-act="aging-to-node"]');
    await waitCalls('fn_pending_resolve', 2, 10000);
    await wait(600);
    const creates2 = callsOf('fn_node_create');
    const blocks2 = callsOf('fn_block_create');
    const resolves2 = callsOf('fn_pending_resolve');
    const panelAfter2 = await p.evaluate(() => (document.querySelector('#zfB86Aging .zf-b86-aging-count') || {}).textContent || '');
    const nodeBlock = blocks2.filter(c => c.args && c.args.p_type === '原大纲' && /焊接参数记录/.test(c.args.p_content || ''));
    ok('T3 F10：P3 批量转节点 → createNode+createBlock(原大纲含原文)+resolve(P3) → 面板 0 条',
      creates2.length === createsBefore + 1 && nodeBlock.length === 1 &&
      resolves2.length === 2 && resolves2[1].args.p_item === P3 && panelAfter2.trim().indexOf('0 条') === 0,
      JSON.stringify({ creates: creates2.length, nodeBlock: nodeBlock.length, resolves: resolves2.map(r => r.args.p_item), panelAfter2 }));

    /* ========== T4 零 JS 异常（两侧不变量） ========== */
    ok('T4 全程零 JS 异常', errs.length === 0, errs.join(' | ').slice(0, 300));
  } catch (e) {
    ok('EX 冒烟执行异常', false, String(e && e.stack || e).slice(0, 400));
  }

  await b.close(); srv.close();
  const fails = out.filter(x => x.indexOf('FAIL') === 0).length;
  console.log(out.join('\n'));
  console.log(fails ? ('SMOKE_FAIL ' + fails) : 'SMOKE_PASS ' + out.length);
  process.exit(fails ? 1 : 0);
})();
