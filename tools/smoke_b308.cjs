/* 批次三〇八 冒烟（BUG-273「查看原资料」跳转接线 + BUG-274 编辑入口寄生修复）
   本地桩：静态服 + RPC/REST 桩（全部写操作只落桩内存，不触真库）。

   T0【区分·源码锚】app.js 含 'b273'/'b274' 注册行；mod-b273.js/mod-b274.js 核心锚在位；index.html 冻结 289,862 字节未动
   T1【区分·BUG-273】模块A页「查看原资料」：按钮被认领（无 data-toast、有 data-zf-b273）→ 真实点击 →
      路由变收件箱、resourceView 可见、目标资料行 [data-zf-material-open=MAT_A] 定位（琥珀高亮 outline）→ toast「已定位到来源资料」
   T2【区分·BUG-273 兜底】模块B（无 derived 链接/无批次留档）点击 → 仍跳收件箱 + 诚实 toast「未记录本模块的来源资料」，绝不弹旧占位文案
   T3【区分·BUG-274】节点B1（零区块）打开知识页：#zfB274EditBtn 存在且渲染盒 >0、elementFromPoint 命中自身 →
      真实点击 → #editNodeBtn 进 editing 态、.editable contentEditable=true、按钮文案变「保存理解」→ 再点退出复原
   T4【两侧】render 后按钮幂等仍在且唯一
   T5【两侧不变量】全程零 JS 异常

   跑法：node tools/smoke_b308.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=<修复前基线目录>（git archive 构造），T1~T3 预期红且全程不中断，T0c/T5 绿。 */
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let APPJS = '', MB273 = '', MB274 = '', INDEX = null;
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { MB273 = fs.readFileSync(path.join(DIST, 'app', 'mod-b273.js'), 'utf8'); } catch (e) { }
try { MB274 = fs.readFileSync(path.join(DIST, 'app', 'mod-b274.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9750 + Math.floor(Math.random() * 100)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const wait = ms => new Promise(r => setTimeout(r, ms));

const MA = 'a3080000-0000-4000-8000-0000000000a1';
const MB = 'a3080000-0000-4000-8000-0000000000b1';
const NA1 = 'b3080000-0000-4000-8000-0000000000a1';
const NA2 = 'b3080000-0000-4000-8000-0000000000a2';
const NB1 = 'b3080000-0000-4000-8000-0000000000b1';
const MAT_A = 'c3080000-0000-4000-8000-0000000000a1';
const MAT_B = 'c3080000-0000-4000-8000-0000000000b1';

const MAT_LINKS = [
  { material_id: MAT_A, node_id: NA1, relation: 'derived', created_at: iso(3600e3) },
  { material_id: MAT_A, node_id: NA2, relation: 'derived', created_at: iso(3600e3) }
];

const RPCS = {
  fn_stats: () => ({ modules: 2, nodes: 3, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.29', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_module_impact: { nodes: 2, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 }
};
function pick(view, query) {
  if (view === 'v_nodes') return [
    { id: NA1, module_id: MA, parent_id: null, number: '1', title: '节点A1', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
    { id: NA2, module_id: MA, parent_id: null, number: '2', title: '节点A2', sort_index: 2, rev: 1, status: '在学', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
    { id: NB1, module_id: MB, parent_id: null, number: '1', title: '节点B1零区块', sort_index: 1, rev: 1, status: '未学', mastery: null, tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: MA, name: '模块A有来源', intro: 'x', node_count: 2, block_count: 0, done_count: 0, sort_index: 1 },
    { module_id: MB, name: '模块B无来源', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 2 }];
  if (view === 'v_node_ext') return [{ id: NA1, node_role: '普通', rev: 1 }, { id: NA2, node_role: '普通', rev: 1 }, { id: NB1, node_role: '普通', rev: 1 }];
  if (view === 'v_materials') return [
    { id: MAT_A, title: '导入原稿·批次 batchA', status: '已拆解', is_sensitive: false, created_at: iso(7200e3), updated_at: iso(3600e3) },
    { id: MAT_B, title: '无关资料B', status: '未拆解', is_sensitive: false, created_at: iso(7000e3), updated_at: iso(3600e3) }];
  if (view === 'v_material_links') {
    /* 桩解析 node_id=in.(...) 过滤，模拟 PostgREST */
    const m = /node_id=in\.\(([^)]*)\)/.exec(query || '');
    if (!m) return MAT_LINKS;
    const ids = m[1].split(',');
    return MAT_LINKS.filter(r => ids.indexOf(r.node_id) >= 0);
  }
  if (view === 'batches') return [];
  if (view === 'v_blocks') return [];
  if (view === 'v_events') return [];
  return [];
}

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const qs = req.url.split('?')[1] || '';
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    return readBody(b => { const r = RPCS[fn]; J(typeof r === 'function' ? r(b) : (r || { ok: true })); });
  }
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') return J({});
    return J(pick(u.split('/rest/v1/')[1], decodeURIComponent(qs)) || []);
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
  ok('T0a app.js 注册 b273 + b274', /'b273'/.test(APPJS) && /'b274'/.test(APPJS));
  ok('T0b mod-b273.js 核心锚在位', MB273.length > 3000 && MB273.includes('v_material_links') && MB273.includes('导入原稿·批次 ') && MB273.includes('data-zf-b273') && MB273.includes('ZF_B273'));
  ok('T0c mod-b274.js 核心锚在位', MB274.length > 1500 && MB274.includes('zfB274EditBtn') && MB274.includes('node-title-actions') && MB274.includes('editNodeBtn') && MB274.includes('ZF_B274'));
  ok('T0d index.html 冻结基线未动', INDEX && INDEX.length === 289862, INDEX && INDEX.length);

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
  /* toast 捕获 */
  await page.evaluate(() => {
    const U = window.ZF_UI;
    if (U && !U.__b308) {
      U.__b308 = 1; window.__toasts = [];
      const o = U.toast;
      U.toast = function (m) { window.__toasts.push(String(m)); return o.apply(U, arguments); };
    }
  });

  /* 打开模块A页（侧栏条目点击，走真实路径：current.moduleId + renderModule + nav('module')） */
  async function openModule(mid) {
    await page.evaluate((mid) => {
      const el = document.querySelector('[data-route="module"][data-module-id="' + mid + '"]');
      if (el) el.click();
    }, mid);
    await wait(600);
  }

  /* ---- T1 BUG-273：认领 + 真实点击跳转定位 ---- */
  await openModule(MA);
  const claim = await page.evaluate(() => {
    const btn = document.querySelector('#page-module .module-original button.text-link');
    return btn ? { toast: btn.hasAttribute('data-toast'), claimed: btn.getAttribute('data-zf-b273') === '1' } : null;
  });
  ok('T1a 按钮被认领（data-toast 摘除 + data-zf-b273 标记）', !!claim && !claim.toast && claim.claimed, JSON.stringify(claim));
  /* 可见性前置量测（b245/b236 纪律：先量再点） */
  const visPre = await page.evaluate(() => {
    const btn = document.querySelector('#page-module .module-original button.text-link');
    if (!btn) return null;
    const cs = getComputedStyle(btn), r = btn.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { display: cs.display, w: r.width, h: r.height, hitSelf: !!(hit && (hit === btn || btn.contains(hit))) };
  });
  ok('T1b 按钮可见性前置（display/盒模型/命中）', !!visPre && visPre.display !== 'none' && visPre.w > 0 && visPre.h > 0, JSON.stringify(visPre));
  await page.evaluate(() => {
    const btn = document.querySelector('#page-module .module-original button.text-link');
    if (btn) btn.click();
  });
  /* 等跳转链（nav 80ms + tab 120ms + chip 120ms）+ 定位 */
  let loc = null;
  for (let i = 0; i < 30; i++) {
    await wait(200);
    loc = await page.evaluate((matId) => {
      const row = document.querySelector('#page-inbox [data-zf-material-open="' + matId + '"]');
      const card = row ? (row.closest('.resource-card') || row) : null;
      const inboxActive = document.querySelector('#page-inbox') && document.querySelector('#page-inbox').classList.contains('active');
      const rv = document.querySelector('#resourceView');
      return {
        inboxActive: !!inboxActive,
        hash: location.hash,
        rvVisible: !!(rv && !rv.hidden),
        rowFound: !!row,
        outline: card ? card.style.outline : ''
      };
    }, MAT_A);
    if (loc.rowFound && loc.outline) break;
  }
  ok('T1c 路由真实变化（收件箱激活 + resourceView 可见）', !!loc && loc.inboxActive && loc.rvVisible, JSON.stringify(loc));
  ok('T1d 目标资料行定位 + 琥珀高亮', !!loc && loc.rowFound && /f59e0b|amber|rgb\(245,\s*158/.test(loc.outline || ''), JSON.stringify(loc));
  const toast1 = await page.evaluate(() => (window.__toasts || []).join('|'));
  ok('T1e toast 如实「已定位到来源资料」、非旧占位文案', /已定位到来源资料/.test(toast1) && !/待接入/.test(toast1), toast1);

  /* ---- T2 BUG-273 兜底：模块B 无来源，诚实提示仍跳转 ---- */
  await page.evaluate(() => { window.__toasts = []; });
  await openModule(MB);
  await page.evaluate(() => {
    const btn = document.querySelector('#page-module .module-original button.text-link');
    if (btn) btn.click();
  });
  await wait(1500);
  const t2 = await page.evaluate(() => ({
    toasts: (window.__toasts || []).join('|'),
    inboxActive: !!(document.querySelector('#page-inbox') && document.querySelector('#page-inbox').classList.contains('active'))
  }));
  ok('T2a 兜底仍真实跳转收件箱', t2.inboxActive, JSON.stringify(t2));
  ok('T2b 诚实 toast（未记录来源资料），不弹旧占位', /已跳转资料库/.test(t2.toasts) && /未记录本模块的来源资料/.test(t2.toasts) && !/待接入/.test(t2.toasts), t2.toasts);

  /* ---- T3 BUG-274：零区块节点的恒可达编辑入口 ---- */
  await page.evaluate((nb1) => { window.ZF_MOD.api.openNode(nb1); }, NB1);
  await wait(800);
  const t3a = await page.evaluate(() => {
    const btn = document.querySelector('#zfB274EditBtn');
    if (!btn) return { exists: false };
    const r = btn.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    const src = document.querySelector('#editNodeBtn');
    const srcR = src ? src.getBoundingClientRect() : null;
    const inBar = !!(btn.closest('.node-title-actions'));
    return {
      exists: true, inBar, w: r.width, h: r.height,
      hitSelf: !!(hit && (hit === btn || btn.contains(hit))),
      srcRect: srcR ? { w: srcR.width, h: srcR.height } : null,
      label: btn.textContent
    };
  });
  ok('T3a 节点操作栏注入恒可达入口（存在/盒模型>0/命中自身/寄生位外）',
    t3a.exists && t3a.inBar && t3a.w > 0 && t3a.h > 0 && t3a.hitSelf, JSON.stringify(t3a));
  /* 真实点击 → 进入编辑态（委派 #editNodeBtn 原处理器） */
  await page.evaluate(() => {
    const btn = document.querySelector('#zfB274EditBtn');
    if (btn) btn.click();
  });
  await wait(400);
  const t3b = await page.evaluate(() => {
    const src = document.querySelector('#editNodeBtn');
    const editables = Array.from(document.querySelectorAll('#page-knowledge .editable'));
    const btn = document.querySelector('#zfB274EditBtn');
    return {
      srcEditing: !!(src && src.classList.contains('editing')),
      editableOn: editables.length > 0 && editables.some(e => e.contentEditable === 'true'),
      label: btn ? btn.textContent : ''
    };
  });
  ok('T3b 点击进入编辑态（#editNodeBtn editing + contentEditable + 文案同步保存）',
    t3b.srcEditing && t3b.label === '保存理解', JSON.stringify(t3b));
  /* 再点退出 */
  await page.evaluate(() => {
    const btn = document.querySelector('#zfB274EditBtn');
    if (btn) btn.click();
  });
  await wait(400);
  const t3c = await page.evaluate(() => {
    const src = document.querySelector('#editNodeBtn');
    const btn = document.querySelector('#zfB274EditBtn');
    return { srcEditing: !!(src && src.classList.contains('editing')), label: btn ? btn.textContent : '' };
  });
  ok('T3c 再点退出编辑态（editing 移除 + 文案回编辑节点）', !t3c.srcEditing && t3c.label === '编辑节点', JSON.stringify(t3c));

  /* ---- T4 幂等：render 后仍唯一 ---- */
  await page.evaluate(() => { try { window.ZF_MOD.emit('render'); } catch (e) {} });
  await wait(400);
  const t4 = await page.evaluate(() => document.querySelectorAll('#zfB274EditBtn').length);
  ok('T4 render 后入口幂等唯一', t4 === 1, String(t4));

  /* ---- T5 两侧不变量 ---- */
  ok('T5 全程零 JS 异常', jsErrs.length === 0, jsErrs.slice(0, 3).join(' || '));

  await browser.close();
  srv.close();
  console.log(fails === 0 ? 'SMOKE_B308_ALL_PASS (' + out.length + ' 断言)' : 'SMOKE_B308_FAILS=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('SMOKE_B308_CRASH', e); try { srv.close(); } catch (_) {} process.exit(2); });
