#!/usr/bin/env node
/* [测什么] M5 快照归属打标（模块页存快照发 fn_version_scope / b103 缺席窗口复现 / 里程碑·自动快照·双重闸零打标）
 * [只读吗] 只读，零写入（全程本机 mock RPC，不碰产库、不打线上站；支持 B246_NO_B103 确定性红绿双控）｜[什么时候跑] 快照归属打标、模块装载链、api.js createVersion 改动后（可离线跑）
 * [失败看哪里] docs/QA_HANDBOOK.md §十二-3、§十四-2（快照口径）；缺陷表 BUG-246（BUG-218 回退）/ DEV_HANDBOOK 四·缺陷模式第 19 条
 *
 * tests/smoke/snapshot_scope_mock_check.cjs — BUG-246 专项冒烟（批次244：BUG-218 回退——模块页「存快照」不再自动打标）
 *
 * 缺陷机理（批次243 QA 实测；本站点线上复现见交付评论）：
 *   自动归属打标原本只装在 mod-b103 的 wrapCreateVersion 里，而 b103 是 ZF_MOD_FILES 第 38 位；
 *   「清空会话后直达模块页 → 存快照」会落进「包装尚未安装」的窗口 —— createVersion 走 api.js 原始实现，
 *   记录正常落库（fn_create_version 200 + id），但全程零 fn_version_scope 请求、scope_module=null。
 *
 * 本用例把该时序窗口做成确定性态（B246_NO_B103=1：请求 mod-b103.js 回 404，等价「模块链尚未执行到 b103」），
 * 于是同一断言在修复前后可区分红绿，不靠抢秒。
 *
 * 断言（每条都区分性）：
 *   U0  源码：api.js 内建 scopeCtxId + fn_version_scope + `__zfScope` 标记；b103 见 `__zfScope` 即跳过二次包装
 *   U1  【主案·b103 缺席】ZF_API.createVersion('进度快照',false) → 发出 fn_version_scope，p_module=当前模块
 *       （红控：旧 api.js 零 scope 请求，字面复现批次243）
 *   U2  【主案·真实点击】同一 b103 缺席态，真实坐标点模块页 [data-save-snapshot] →
 *       fn_create_version 先发、fn_version_scope 后发，p_version=创建返回 id（红控：只发 create）
 *   U3  【T7b 反向】页面不在模块页（moduleId 滞留，快照页 active）→ 零 scope（防误标不回退）
 *   U4  【里程碑】milestone=true → 零 scope（口径：里程碑参与全库、归属事后改）
 *   U5  【BUG-220 写侧】label「自动快照（导入后）」→ p_kind='auto' 且零 scope（导入后不打模块归属）
 *   U6  【双重闸】moduleId 为 null → 零 scope
 *   U7  【探针】__zfb103 就绪（内建期即 true）+ 打标来源可辨
 *   U8  全程零 pageerror / 零 console error（资源 4xx 单列不计）
 *   U9  index.html 冻结基线未动
 *
 * 零写入：全程走本机 mock RPC（不碰产库）。
 * 用法：
 *   node tests/smoke/snapshot_scope_mock_check.cjs                # b103 正常装载
 *   B246_NO_B103=1 node tests/smoke/snapshot_scope_mock_check.cjs # b103 缺席（复现装载窗口）
 * 红控：
 *   SMOKE_DIST=../dist_b246_pre B246_NO_B103=1 node tests/smoke/snapshot_scope_mock_check.cjs   # 修复前 → U1/U2 红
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
const NO_B103 = !!process.env.B246_NO_B103;
const PORT = Number(process.env.SMOKE_PORT || (9700 + Math.floor(Math.random() * 200)));
const CHROME = require('./chrome_path.cjs').resolveChrome(); /* 批366：路径解析统一走 chrome_path.cjs（env SMOKE_CHROME → smoke.local.json → 系统候选 → puppeteer 自带） */
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const MID = 'a1b2c3d4-0001-4000-8000-000000000002';
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
let SRC_API = '', SRC103 = '', INDEX = null;
try { SRC_API = fs.readFileSync(path.join(DIST, 'app', 'api.js'), 'utf8'); } catch (e) { /* 缺文件按断言回红 */ }
try { SRC103 = fs.readFileSync(path.join(DIST, 'app', 'mod-b103.js'), 'utf8'); } catch (e) { /* 同上 */ }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { /* 同上 */ }

const RPC = [];
const VERSIONS = [{ id: 'v246mock1', kind: 'manual', label: '进度快照', is_milestone: false, node_count: 1, block_count: 1, scope_module: MID, created_at: iso(3600e3) }];
function pick(view, qy0) {
  const qy = decodeURIComponent(qy0 || '');
  if (view === 'v_module_stats') return [{ module_id: MID, name: '模块甲', intro: 'x', node_count: 1, block_count: 0, done_count: 0, progress: 0, sort_index: 1 }];
  if (view === 'v_nodes') return [{ id: 'n246mock1', module_id: MID, parent_id: null, number: '1', title: '节点甲', sort_index: 1, rev: 1, status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_node_ext') return [{ id: 'n246mock1', node_role: '普通', rev: 1 }];
  return [];   /* v_events / 其余视图空集 */
}
const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 1, blocks: 0, relations: 0, pendingItems: 0, versions: 1, statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(86400e3) }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 }, fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_project_blind_list: { items: [], total: 0 },
  fn_version_list: () => ({ count: VERSIONS.length, items: VERSIONS, module: null }),
  fn_create_version: () => ({ id: 'v246-mock-new', bytes: 100, createdAt: iso(0) }),
  fn_version_scope: () => ({ ok: true })
};

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const body = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  /* 时序窗口模拟：b103 回 404，等价「模块链尚未执行到 b103」——createVersion 只剩 api.js 原实现 */
  if (NO_B103 && u === '/app/mod-b103.js') { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('nf'); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    return body(bd => {
      const args = JSON.parse(bd || '{}') || {};
      RPC.push({ fn, args, at: Date.now() });
      if (fn === 'fn_version_retention_get') return J({ code: 'PGRST202', message: 'function not found' }, 404);
      const r = RPCS[fn];
      return J(typeof r === 'function' ? r(args) : (r || { ok: true }));
    });
  }
  if (u.startsWith('/rest/v1/')) { if (req.method !== 'GET') return J({}); return J(pick(u.split('/rest/v1/')[1], req.url)); }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
});

const out = []; let fails = 0;
function check(id, name, cond, detail) {
  const line = (cond ? '[PASS] ' : '[FAIL] ') + 'B246-' + id + ' ' + name + (cond ? '' : ' | ' + String(detail == null ? '' : detail).slice(0, 500));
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
  const scopeCalls = () => RPC.filter(c => c.fn === 'fn_version_scope');
  const lastScope = () => scopeCalls().slice(-1)[0];

  try {
    console.log('== BUG-246 专项冒烟 ' + new Date().toISOString() + ' DIST=' + DIST + ' NO_B103=' + NO_B103 + ' ==');

    /* ---------- U0 源码区分性 ---------- */
    const src = {
      apiCtx: SRC_API.indexOf('function scopeCtxId(') >= 0,
      apiScope: SRC_API.indexOf('fn_version_scope') >= 0,
      apiFlag: SRC_API.indexOf('API.createVersion.__zfScope = 1') >= 0,
      b103Skip: SRC103.indexOf('api.createVersion.__zfScope') >= 0
    };
    check('U0', '源码：api.js 内建 scopeCtxId + fn_version_scope + __zfScope；b103 见 __zfScope 跳过二次包装',
      src.apiCtx && src.apiScope && src.apiFlag && src.b103Skip, JSON.stringify(src));

    /* ---------- 开页（b103 缺席态下模块链有 1 个加载失败，ready 仍为 true） ---------- */
    await p.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'networkidle2', timeout: 30000 });
    await wf(() => !!(window.ZF_API && window.ZF_MOD && window.ZF_MOD.ready === true), 40000);
    await wait(600);

    /* toast 存活 2.9s 即自动移除（index.html toast() 定时器），等到 3s 再读必然是空的；
       用 MutationObserver 把每条 toast 文案留档，避免用「读当前 DOM」的方式误判保存是否成功。 */
    await p.evaluate(() => {
      window.__B246_TOASTS = [];
      var tc = document.querySelector('#toastContainer');
      if (!tc) { return; }
      new MutationObserver(function (muts) {
        muts.forEach(function (m) {
          Array.prototype.forEach.call(m.addedNodes || [], function (n) {
            var t = n && n.textContent ? n.textContent : '';
            if (t) { window.__B246_TOASTS.push(t); }
          });
        });
      }).observe(tc, { childList: true });
    });

    /* 复现口径：模块页在场 + current.moduleId 指向该模块（等价「直达模块页」） */
    const setup = (pageId, mid) => p.evaluate((pid, m) => {
      document.querySelectorAll('.page').forEach(pg => pg.classList.remove('active'));
      const pg = document.querySelector('#' + pid); if (pg) pg.classList.add('active');
      window.ZF_MOD.api.current.moduleId = m;
      return { active: !!document.querySelector('#' + pid + '.active'), mid: window.ZF_MOD.api.current.moduleId };
    }, pageId, mid);

    /* ---------- U1 主案：b103 缺席时直接经数据层 createVersion ---------- */
    await setup('page-module', MID);
    RPC.length = 0;
    const u1 = await p.evaluate(() => window.ZF_API.createVersion('进度快照', false));
    await wait(400);
    check('U1', '【主案】b103 缺席时 createVersion 仍发出 fn_version_scope（p_module=当前模块）',
      !!(lastScope() && lastScope().args && lastScope().args.p_version === 'v246-mock-new' && lastScope().args.p_module === MID),
      'create回=' + JSON.stringify(u1) + ' scope=' + JSON.stringify(lastScope() || null) + ' 全部RPC=' + JSON.stringify(RPC.map(c => c.fn)));
    await p.evaluate(() => { try { window.ZF_MOD.api.current.moduleId = null; } catch (e) { /* 忽略 */ } });

    /* ---------- U2 主案：真实坐标点击模块页「存快照」，create 先发 scope 后发 ---------- */
    await setup('page-module', MID);
    RPC.length = 0;
    const btn = await p.$('#page-module [data-save-snapshot]');
    check('U2a', '模块页「存快照」按钮存在（前置）', !!btn, 'btn=' + !!btn);
    if (btn) {
      const box = await btn.boundingBox();
      check('U2b', '按钮可见（rect 非空，真实坐标点击前置）', !!(box && box.width > 0 && box.height > 0), JSON.stringify(box));
      if (box) {
        await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await wait(3000);
        const seq = RPC.filter(c => c.fn === 'fn_create_version' || c.fn === 'fn_version_scope').map(c => c.fn);
        check('U2c', '真实点击链路：fn_create_version → fn_version_scope 依次发出（b103 未装载也打标）',
          seq.indexOf('fn_create_version') >= 0 && seq.indexOf('fn_version_scope') > seq.indexOf('fn_create_version'),
          'seq=' + JSON.stringify(seq));
        check('U2d', '打标参数取自创建返回的 id + 当前模块',
          !!(lastScope() && lastScope().args && lastScope().args.p_version === 'v246-mock-new' && lastScope().args.p_module === MID),
          JSON.stringify(lastScope() || null));
        const toast = await p.evaluate(() => (window.__B246_TOASTS || []).join(' || '));
        check('U2e', '创建本身成功且提示落库（打标不阻断创建）', /已落库/.test(toast), 'toast=' + String(toast).slice(0, 160));
      }
    }
    await p.evaluate(() => { try { window.ZF_MOD.api.current.moduleId = null; } catch (e) { /* 忽略 */ } });

    /* ---------- U3 T7b 反向：非模块页（moduleId 滞留）不得误标 ---------- */
    await p.evaluate(() => {
      document.querySelectorAll('.page').forEach(pg => pg.classList.remove('active'));
      const pg = document.querySelector('#page-snapshots'); if (pg) pg.classList.add('active');
      window.ZF_MOD.api.current.moduleId = 'a1b2c3d4-0001-4000-8000-000000000002'; /* 滞留值，故意不置空 */
    });
    RPC.length = 0;
    await p.evaluate(() => window.ZF_API.createVersion('进度快照', false));
    await wait(500);
    check('U3', '【T7b 反向】快照页 active + moduleId 滞留 → 零 fn_version_scope（不误标）',
      scopeCalls().length === 0, 'scope=' + JSON.stringify(scopeCalls()));

    /* ---------- U4 里程碑不打模块归属 ---------- */
    await setup('page-module', MID);
    RPC.length = 0;
    await p.evaluate(() => window.ZF_API.createVersion('手动里程碑', true));
    await wait(400);
    check('U4', 'milestone=true → 零 fn_version_scope（里程碑参与全库，归属事后改）',
      scopeCalls().length === 0, 'scope=' + JSON.stringify(scopeCalls()));

    /* ---------- U5 导入后自动快照：kind=auto 且不打标 ---------- */
    RPC.length = 0;
    await p.evaluate(() => window.ZF_API.createVersion('自动快照（导入后）', false));
    await wait(400);
    const cv = RPC.filter(c => c.fn === 'fn_create_version').pop();
    check('U5', 'label「自动快照（导入后）」→ p_kind=auto 且零 scope（BUG-220 写侧口径不回退）',
      !!(cv && cv.args && cv.args.p_kind === 'auto') && scopeCalls().length === 0,
      'create=' + JSON.stringify(cv || null) + ' scope=' + JSON.stringify(scopeCalls()));

    /* ---------- U6 moduleId 置空 → 零 scope ---------- */
    await setup('page-module', null);
    RPC.length = 0;
    await p.evaluate(() => window.ZF_API.createVersion('进度快照', false));
    await wait(400);
    check('U6', 'moduleId=null → 零 scope（双重闸第一道不回退）', scopeCalls().length === 0,
      'scope=' + JSON.stringify(scopeCalls()));

    /* ---------- U7 探针 ---------- */
    const probe = await p.evaluate(() => ({
      flag: !!(window.ZF_API && window.ZF_API.createVersion && window.ZF_API.createVersion.__zfb103),
      scopeSrc: window.ZF_B103_SCOPE || null,
      builtin: !!(window.ZF_API && window.ZF_API.createVersion && window.ZF_API.createVersion.__zfScope),
      ready: !!(window.ZF_MOD && window.ZF_MOD.ready)
    }));
    /* b103 被 404 掉的那一轮，b103 脚本根本没执行 ⇒ __zfb103 不可能为 true，判据只能是「打标已内建」；
       正常轮则必须同时满足 __zfb103 就绪 + 来源可辨。 */
    check('U7', (NO_B103 ? '探针（b103 缺席轮）：打标内建在数据层 __zfScope，不依赖 b103 装载' : '探针：__zfb103 就绪（内建期即 true）+ 来源可辨（builtin-api / fallback-wrap）'),
      NO_B103 ? (probe.builtin === true && probe.ready === true) : (probe.flag && (probe.builtin || probe.scopeSrc === 'fallback-wrap')),
      JSON.stringify(probe));

    /* ---------- U8 零 JS 异常 ---------- */
    /* 缺席轮里「mod-b103.js 加载失败 + 模块链 1 个失败已跳过」是本用例刻意制造的时序态（404 模拟），
       属于预期噪声，不计为缺陷；其余异常一律不允许。 */
    const isSimulated = t => NO_B103 && /mod-b103\.js|1 个模块加载失败/.test(t);
    const realErrs = errs.filter(e => !isSimulated(e));
    check('U8', '全程零 pageerror / 零 console error（模拟态噪声与资源 4xx 单列不计）', realErrs.length === 0, JSON.stringify(realErrs.slice(0, 6)));

    /* ---------- U9 index.html 冻结基线（批377 BUG-307：相对断言，免每次集成变更手工刷基线） ---------- */
    let head = null;
    try { head = require('child_process').execSync('git show HEAD:index.html', { cwd: path.resolve(__dirname, '..', '..'), maxBuffer: 4 * 1024 * 1024 }); } catch (e) { /* git 不可读 */ }
    let WT = null; try { WT = fs.readFileSync(path.resolve(__dirname, '..', '..', 'index.html')); } catch (e) { /* 缺文件按红 */ }
    const wtSha = WT ? crypto.createHash('sha256').update(WT).digest('hex') : null;
    const headSha = head ? crypto.createHash('sha256').update(head).digest('hex') : null;
    check('U9', 'index.html 冻结基线未动（相对断言：工作树与 git HEAD 逐字节一致）',
      !!WT && !!head && WT.length === head.length && wtSha === headSha,
      'wtBytes=' + (WT ? WT.length : -1) + ' headBytes=' + (head ? head.length : -1) + ' wtSha256=' + wtSha + ' headSha256=' + headSha);
  } catch (e) {
    check('X', '用例执行未中断', false, String((e && e.message) || e));
  }
  console.log('\n== 结果：' + (fails ? fails + ' 项 FAIL' : '全部 PASS') + '（' + out.length + ' 断言）==');
  await b.close(); srv.close();
  process.exit(fails ? 1 : 0);
})();
