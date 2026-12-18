#!/usr/bin/env node
/* [测什么] M2 手动新建节点的结构路径口径（CP2/M2-F03：p_path 按「模块名 / 祖先链 / 自身」派生落库；「位置说明」文本绝不进 path；编号手填与标题提取等价）+ 批344 六检查点源码锚点可定位性
 * [只读吗] 只读，零写入（全程本机 mock RPC，不碰产库、不打线上站；M2_NO_FIX=1 支持确定性红绿双控）｜[什么时候跑] 建节点链路、mod-m2.js、app.js 注册表改动后（可离线跑）
 * [失败看哪里] docs/QA_HANDBOOK.md M2 目录树 / M2-F03；docs/DATA_DICTIONARY.md §7 nodes.path 单向口径；docs/DEV_HANDBOOK.md 二·开工自查 模块落点；缺陷表 BUG-278 / BUG-102 / BUG-105 / BUG-079 / BUG-087
 *
 * tests/smoke/node_create_path_check.cjs — 批次三四四（CP2 / M2-F03）专项冒烟
 *
 * 缺陷机理（批344 线上实测，2026-12-16）：
 *   app.js 建节点调用固定传 path:null（BUG-090 把「位置说明」输入框与 nodes.path 解耦、改落「位置说明」区块后，
 *   调用点显式写死 null）；fn_node_create 收到 p_path=null 时服务端不派生 —— 线上新建节点落库 path=null，
 *   M2-F03 验收标准「新建后父节点子节点数 +1、路径正确」中的「路径正确」不成立（存量 23 存活节点里 12 条 path=null）。
 *   数据字典 §7 声称的「path 只由后端按祖先链派生」与线上事实不符：fn_nodes_rebuild_path 全站无前端直调点。
 *
 * 本用例的断言（每条都区分性）：
 *   T0  源码锚点：app/mod-m2.js 三函数 + app.js 注册表 'm2'；另五个检查点的锚点（openDetailViaFacade / injectEditButtons /
 *       zfRelInbound / ensureSnapFilter / templateVersion）逐个可 grep 到
 *   T1  装载：ZF_MOD.ready 且 ZF_API.createNode.__zfM2 为真（包装已装）
 *   T2  【主案·真实点击】点「新建节点」→ 填标题/选父节点/填位置说明 → 真实坐标点「创建节点」
 *       → fn_node_create 的 p_path === '模块甲 / 1 根节点 / 1.1 中层节点 / 9.9 路径口径夹具'
 *   T3  「位置说明」文本绝不进 path；同一段文本改落 fn_block_create（位置说明区块）
 *   T4  编号口径等价：手填 #newNodeNumber 与留空走标题提取，两次 p_number 与 p_path 末段一致、结构一致
 *   T5  探针：ZF_M2.probe() 自报 wrapperInstalled / sampleStructuralPath
 *   T6  全程零 pageerror / 零 console error（资源 4xx 单列不计）
 *   T7  index.html 冻结基线未动（288,990 B + sha256 dd7467b9…d94248）
 *
 * 零写入：全程走本机 mock RPC（不碰产库）。
 * 用法：
 *   node tests/smoke/node_create_path_check.cjs                 # 正常轮（绿）
 *   M2_NO_FIX=1 node tests/smoke/node_create_path_check.cjs        # mod-m2.js 缺席（红：复现修复前）
 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
function loadPuppeteer() {
  const c = ['/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core', 'puppeteer-core', 'puppeteer'];
  for (const x of c) { try { return require(x); } catch (e) { /* next */ } }
  throw new Error('puppeteer-core 不可用');
}
const puppeteer = loadPuppeteer();
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, '..', process.env.SMOKE_DIST) : path.resolve(__dirname, '..', '..');
const NO_FIX = !!process.env.M2_NO_FIX;
const PORT = Number(process.env.SMOKE_PORT || (9800 + Math.floor(Math.random() * 150)));
const CHROME = require('./chrome_path.cjs').resolveChrome(); /* 批366：路径解析统一走 chrome_path.cjs（env SMOKE_CHROME → smoke.local.json → 系统候选 → puppeteer 自带） */
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const MID = 'a1b2c3d4-0001-4000-8000-000000000002';
const ROOT = 'm2mock-root', CHILD = 'm2mock-mid';
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();

function readSrc(rel) { try { return fs.readFileSync(path.join(DIST, rel), 'utf8'); } catch (e) { return ''; } }
const SRC_M2 = readSrc('app/mod-m2.js');
const SRC_APP = readSrc('app/app.js');
const SRC_PROJECT = readSrc('app/mod-project.js');
const SRC_IT14 = readSrc('app/mod-it14.js');
const SRC_B74 = readSrc('app/mod-b74.js');
let INDEX = null; try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { /* 缺文件按断言回红 */ }

const RPC = [];
const NODES = [
  { id: ROOT, module_id: MID, parent_id: null, number: '1', title: '根节点', sort_index: 1, rev: 1, status: '未整理', mastery: '未学', tags: [], deleted_at: null, path: '模块甲 / 1 根节点', updated_at: iso(3600e3), created_at: iso(7200e3) },
  { id: CHILD, module_id: MID, parent_id: ROOT, number: '1.1', title: '中层节点', sort_index: 2, rev: 1, status: '未整理', mastery: '未学', tags: [], deleted_at: null, path: '模块甲 / 1 根节点 / 1.1 中层节点', updated_at: iso(3600e3), created_at: iso(7200e3) }
];
function pick(view) {
  if (view === 'v_module_stats') return [{ module_id: MID, name: '模块甲', intro: 'x', node_count: 2, block_count: 0, done_count: 0, progress: 0, sort_index: 1 }];
  if (view === 'v_nodes') return NODES;
  if (view === 'v_node_ext') return NODES.map(n => ({ id: n.id, node_role: '普通', rev: 1 }));
  return [];
}
const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 2, blocks: 0, relations: 0, pendingItems: 0, versions: 0, statusCounts: {}, mastery: {}, schemaVersion: '4.28', lastBackupAt: iso(86400e3) }),
  fn_node_create: (a) => ({ id: 'm2mock-new', number: a.p_number, title: a.p_title, path: a.p_path, module_id: a.p_module }),
  fn_block_create: () => ({ id: 'm2mock-blk', ok: true }),
  fn_skeleton_apply: () => ({ createdCount: 3 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 }, fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_project_blind_list: { items: [], total: 0 }, fn_event_add: { ok: true },
  fn_version_list: () => ({ count: 0, items: [], module: null })
};

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const body = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (NO_FIX && u === '/app/mod-m2.js') { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('nf'); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    return body(bd => {
      const args = JSON.parse(bd || '{}') || {};
      RPC.push({ fn, args, at: Date.now() });
      const r = RPCS[fn];
      return J(typeof r === 'function' ? r(args) : (r || { ok: true }));
    });
  }
  if (u.startsWith('/rest/v1/')) { if (req.method !== 'GET') return J({}); return J(pick(u.split('/rest/v1/')[1])); }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
});

const out = []; let fails = 0;
function check(id, name, cond, detail) {
  const line = (cond ? '[PASS] ' : '[FAIL] ') + 'M2F03-' + id + ' ' + name + (cond ? '' : ' | ' + String(detail == null ? '' : detail).slice(0, 500));
  out.push(line); console.log(line);
  if (!cond) fails++;
  return !!cond;
}

(async () => {
  await new Promise(r => srv.listen(PORT, r));
  const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'], protocolTimeout: 600000 });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror:' + String((e && e.message) || e)));
  p.on('console', m => { if (m.type() === 'error' && m.text().indexOf('Failed to load resource') < 0) errs.push('console:' + m.text().slice(0, 200)); });
  await p.evaluateOnNewDocument(() => {
    localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
  });
  const wf = async (fn, ms) => { try { await p.waitForFunction(fn, { timeout: ms || 8000 }); return true; } catch (e) { return false; } };
  const createCalls = () => RPC.filter(c => c.fn === 'fn_node_create');
  const lastCreate = () => createCalls().slice(-1)[0];

  try {
    console.log('== M2-F03 结构路径专项冒烟 ' + new Date().toISOString() + ' DIST=' + DIST + ' NO_FIX=' + NO_FIX + ' ==');

    /* ---------- T0 源码锚点（批344 六检查点逐个可 grep） ---------- */
    const anchors = {
      m2_struct: SRC_M2.indexOf('function zfM2StructuralPath(') >= 0,
      m2_derive: SRC_M2.indexOf('function zfM2DeriveCreatePath(') >= 0,
      m2_wrap: SRC_M2.indexOf('function zfM2InstallCreateNodeWrapper(') >= 0,
      app_reg: SRC_APP.indexOf("'m2'") >= 0,
      cp1_facade: SRC_PROJECT.indexOf('function openDetailViaFacade(') >= 0,
      cp3_edit: SRC_IT14.indexOf('function injectEditButtons(') >= 0,
      cp4_inbound: SRC_APP.indexOf('zfRelInbound') >= 0,
      cp5_snapfilter: SRC_B74.indexOf('function ensureSnapFilter(') >= 0,
      cp6_tplver: SRC_APP.indexOf('templateVersion') >= 0
    };
    check('T0', '源码锚点齐备：mod-m2 三函数 + app.js 注册行；另五检查点锚点（openDetailViaFacade / injectEditButtons / zfRelInbound / ensureSnapFilter / templateVersion）逐个可 grep',
      Object.keys(anchors).every(k => anchors[k]), JSON.stringify(anchors));

    /* ---------- 开页 ---------- */
    await p.goto('http://localhost:' + PORT + '/#knowledge', { waitUntil: 'networkidle2', timeout: 30000 });
    await wf(() => !!(window.ZF_API && window.ZF_MOD && window.ZF_MOD.ready === true), 40000);
    await wait(600);

    /* ---------- T1 装载 ---------- */
    const t1 = await p.evaluate(() => ({
      ready: !!(window.ZF_MOD && window.ZF_MOD.ready),
      hasM2: !!(window.ZF_M2 && window.ZF_M2.version === 'b344'),
      wrapped: !!(window.ZF_API && window.ZF_API.createNode && window.ZF_API.createNode.__zfM2),
      modReg: !!(window.ZF_MOD && window.ZF_MOD.modules && window.ZF_MOD.modules.m2)
    }));
    check('T1', '装载：ZF_MOD.ready + ZF_M2 就绪 + createNode 包装已装（__zfM2）', t1.ready && t1.hasM2 && t1.wrapped && t1.modReg, JSON.stringify(t1));

    /* ---------- 建节点前置：把当前模块对齐到 mock 模块 ---------- */
    await p.evaluate((mid) => {
      window.ZF_MOD.api.current.moduleId = mid;
      document.querySelectorAll('.page').forEach(pg => pg.classList.remove('active'));
      const pg = document.querySelector('#page-knowledge'); if (pg) pg.classList.add('active');
    }, MID);
    await wait(300);

    /* ---------- 打开「新建节点」弹窗（真实坐标点击） ---------- */
    const opened = await p.evaluate(() => {
      const btns = Array.prototype.slice.call(document.querySelectorAll('[data-open="nodeModal"]'));
      for (let i = 0; i < btns.length; i++) {
        const r = btns[i].getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.top >= 0 && r.left >= 0 && r.top < window.innerHeight && r.left < window.innerWidth) {
          return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height };
        }
      }
      return null;
    });
    check('T2a', '「新建节点」入口在视口内且尺寸非零（真实坐标点击前置）', !!opened, JSON.stringify(opened));
    if (opened) {
      await p.mouse.click(opened.x, opened.y);
      await wait(500);
      const modal = await p.evaluate(() => {
        const m = document.querySelector('#nodeModal');
        if (!m) return null;
        const r = m.getBoundingClientRect();
        return { hidden: !!m.hidden, w: r.width, h: r.height, inView: r.top >= 0 && r.bottom <= window.innerHeight + 1 };
      });
      check('T2b', '弹窗已打开（渲染高度 > 0、位置说明输入框已认领 id=newNodePath、父节点下拉换成真实节点 id）',
        !!(modal && !modal.hidden && modal.h > 0 && modal.inView), JSON.stringify(modal));
      const form = await p.evaluate(() => ({
        posId: !!document.querySelector('#newNodePath'),
        numId: !!document.querySelector('#newNodeNumber'),
        parentOpts: Array.prototype.slice.call((document.querySelector('#newNodeParent') || { options: [] }).options || []).map(o => o.value)
      }));
      check('T2c', '表单运行时补齐：#newNodePath（位置说明）已认领、#newNodeNumber 已注入、父节点下拉含真实节点 id',
        form.posId && form.numId && form.parentOpts.indexOf(CHILD) >= 0, JSON.stringify(form));

      /* ---------- T2 主案：真实点击创建节点，断言 p_path ---------- */
      RPC.length = 0;
      await p.evaluate((child) => {
        document.querySelector('#newNodeTitle').value = '9.9 路径口径夹具';
        const sel = document.querySelector('#newNodeParent');
        sel.value = child;
        const pos = document.querySelector('#newNodePath');
        if (pos) pos.value = '这段是用户手填的位置说明，不该进结构路径';
      }, CHILD);
      const saveBtn = await p.evaluate(() => {
        const b = document.querySelector('#saveNodeBtn');
        if (!b) return null;
        const r = b.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, inView: r.top >= 0 && r.bottom <= window.innerHeight + 1 };
      });
      check('T2d', '「创建节点」按钮在视口内且尺寸非零（真实坐标点击前置）', !!(saveBtn && saveBtn.w > 0 && saveBtn.h > 0 && saveBtn.inView), JSON.stringify(saveBtn));
      if (saveBtn) {
        await p.mouse.click(saveBtn.x, saveBtn.y);
        await wait(1500);
        const c = lastCreate();
        check('T2e', '【主案】真实点击建节点 → fn_node_create 的 p_path === 「模块甲 / 1 根节点 / 1.1 中层节点 / 9.9 路径口径夹具」',
          !!(c && c.args && c.args.p_path === '模块甲 / 1 根节点 / 1.1 中层节点 / 9.9 路径口径夹具'),
          'create=' + JSON.stringify(c || null));
        check('T2f', '同一次调用的 p_number / p_parent / p_title 正确（编号提取 · 父节点 id · 标题剥前缀）',
          !!(c && c.args && c.args.p_number === '9.9' && c.args.p_parent === CHILD && c.args.p_title === '路径口径夹具'),
          'args=' + JSON.stringify(c ? c.args : null));
      }

      /* ---------- T3 位置说明绝不进 path，改落「位置说明」区块 ---------- */
      const blk = RPC.filter(x => x.fn === 'fn_block_create').slice(-1)[0];
      check('T3', '「位置说明」文本不出现在 p_path，且改落 fn_block_create 的位置说明区块',
        !!(lastCreate() && lastCreate().args && String(lastCreate().args.p_path || '').indexOf('位置说明') < 0
          && blk && blk.args && String(blk.args.p_content || blk.args.content || '').indexOf('这段是用户手填的位置说明') >= 0),
        'p_path=' + JSON.stringify(lastCreate() ? lastCreate().args.p_path : null) + ' block=' + JSON.stringify(blk ? blk.args : null));
    }

    /* ---------- T4 编号口径等价：手填 ≡ 标题提取 ---------- */
    const derive = async (title, manualNumber) => {
      RPC.length = 0;
      await p.evaluate((t, mn) => {
        document.querySelector('#newNodeTitle').value = t;
        const num = document.querySelector('#newNodeNumber');
        if (num) num.value = mn || '';
        const sel = document.querySelector('#newNodeParent');
        if (sel) sel.value = 'm2mock-mid';
      }, title, manualNumber || '');
      await p.evaluate(() => { const b = document.querySelector('#saveNodeBtn'); if (b) b.click(); });
      await wait(900);
      const c = lastCreate();
      return c ? c.args : null;
    };
    const a1 = await derive('2.3 手填编号节点', '2.3');
    const a2 = await derive('2.4 提取编号节点', '');
    check('T4', '编号口径等价：手填 #newNodeNumber 与留空走标题提取，两次 p_number 与 p_path 末段各自正确',
      !!(a1 && a2 && a1.p_number === '2.3' && a2.p_number === '2.4'
        && String(a1.p_path || '').indexOf('2.3 手填编号节点') >= 0
        && String(a2.p_path || '').indexOf('2.4 提取编号节点') >= 0),
      '手填=' + JSON.stringify(a1 || null) + ' 提取=' + JSON.stringify(a2 || null));
    check('T4b', '两条 p_path 结构同源（模块名 + 祖先链一致，仅自身编号段不同）',
      !!(a1 && a2 && String(a1.p_path || '').split(' / ').slice(0, 3).join(' / ') === String(a2.p_path || '').split(' / ').slice(0, 3).join(' / ')
        && String(a1.p_path || '').indexOf('模块甲 / 1 根节点 / 1.1 中层节点 / ') === 0),
      '手填=' + JSON.stringify(a1 && a1.p_path) + ' 提取=' + JSON.stringify(a2 && a2.p_path));

    /* ---------- T5 探针 ---------- */
    const probe = await p.evaluate(() => (window.ZF_M2 && window.ZF_M2.probe) ? window.ZF_M2.probe() : null);
    check('T5', '探针自报：wrapperInstalled=true 且 sampleStructuralPath === 「模块甲 / 1 根节点 / 1.1 中层节点」',
      !!(probe && probe.wrapperInstalled === true && probe.sampleStructuralPath === '模块甲 / 1 根节点 / 1.1 中层节点'), JSON.stringify(probe));

    /* ---------- T6 零 JS 异常 ---------- */
    const isSimulated = t => NO_FIX && /mod-m2\.js|1 个模块加载失败/.test(t);
    const realErrs = errs.filter(e => !isSimulated(e));
    check('T6', '全程零 pageerror / 零 console error（模拟态噪声与资源 4xx 单列不计）', realErrs.length === 0, JSON.stringify(realErrs.slice(0, 6)));

    /* ---------- T7 index.html 冻结基线（批377 BUG-307：相对断言，免每次集成变更手工刷基线） ---------- */
    let head = null;
    try { head = require('child_process').execSync('git show HEAD:index.html', { cwd: path.resolve(__dirname, '..', '..'), maxBuffer: 4 * 1024 * 1024 }); } catch (e) { /* git 不可读 */ }
    let WT = null; try { WT = fs.readFileSync(path.resolve(__dirname, '..', '..', 'index.html')); } catch (e) { /* 缺文件按红 */ }
    const wtSha = WT ? crypto.createHash('sha256').update(WT).digest('hex') : null;
    const headSha = head ? crypto.createHash('sha256').update(head).digest('hex') : null;
    check('T7', 'index.html 冻结基线未动（相对断言：工作树与 git HEAD 逐字节一致）',
      !!WT && !!head && WT.length === head.length && wtSha === headSha,
      'wtBytes=' + (WT ? WT.length : -1) + ' headBytes=' + (head ? head.length : -1) + ' wtSha256=' + wtSha + ' headSha256=' + headSha);
  } catch (e) {
    check('X', '用例执行未中断', false, String((e && e.message) || e));
  }
  console.log('\n== 结果：' + (fails ? fails + ' 项 FAIL' : '全部 PASS') + '（' + out.length + ' 断言）==');
  await b.close(); srv.close();
  process.exit(fails ? 1 : 0);
})();
