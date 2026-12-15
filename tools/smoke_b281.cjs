/* 批次二八一 冒烟（BUG-256 快照占位缓速副文案 + BUG-265 模块加载器挂起兜底横幅）
   BUG-256：弱网/服务挂起时「正在加载快照…」常驻 38s+ 无变化，无法区分「还在加载」与
     「加载卡死」。修法（mod-b256 追加）：占位注入时刻起计时（state.paintedAt），SLOW_MS
     （默认 10000ms，8~12s 区间中值）仍未就绪 → 主占位副文案换「网络较慢或服务暂不可用，
     可稍后刷新重试」；1s 心跳自持计时（挂起期无渲染可借触发）；占位摘除即重置；正常加载
     （<8s）副文案从不变化；挂起≠失败，不谎称空库（loadAll 整体失败仍走 boot catch 锁屏）。
   BUG-265：模块加载器对脚本下载挂起无超时兜底——挂起则 MF.ready 永不置位、页面零提示、
     守卫类模块（b260）延迟挂载不生效。修法（app.js loadMods 追加）：全部脚本 append 后起
     计时，超 SLOW_MS（默认 30000ms）仍未到齐 → 页顶横幅「页面模块加载缓慢，建议刷新重试」
     + console 计数明细（挂起清单）；挂起≠失败：不重载、超时前零干预；恢复到齐自动撤横幅
     （MF.ready 正常置位），横幅可手动 × 关闭。

   断言组（修复版全绿）：
   T0a【区分】源码锚：app.js loadMods 含 BUG-265 注释 + zfModSlowBanner + 默认 30000
   T0b【区分】源码锚：mod-b256.js 含 BUG-256 注释 + 缓速文案 + ZF_B256_SLOW_MS 默认 10000
   T0c【两侧不变量】index.html 冻结基线未动（289,862 B + sha256 d61e0c21…）
   场景一（BUG-256 缓速：注入 ZF_B256_SLOW_MS=3000，fn_version_list 延迟 6000ms）：
   T1 【区分】加载窗内 3~6s：占位在、可见、副文案已换「网络较慢或服务暂不可用」
       且仍含「正在加载快照」（基线：副文案恒原文 → 红）
   T2 【两侧不变量·收敛】数据到位后卡片=3、占位摘除、无缓速残留
   场景二（BUG-256 正常路径：无 hook（默认 10s），fn_version_list 延迟 4000ms）：
   T3 【两侧不变量】窗口内副文案=原文「首次打开或弱网下需要稍等」，非缓速文案
   T4 【两侧不变量】收敛后 slowShown=0（探针）、无占位
   场景三（BUG-265 挂起+恢复：注入 ZF_MOD_SLOW_MS=3000，挂起 app/mod-b112.js）：
   T5 【区分】~4.5s：#zfModSlowBanner 在场可见、MF.ready=false、console 捕获
       「脚本下载疑似挂起」且含挂起模块名（基线：无横幅无 console 明细 → 红）
   T6 【区分·恢复】release 后 MF.ready=true、横幅自动撤除
   场景四（BUG-265 手动关闭：同 hook 再挂起，不恢复）：
   T7 【区分】横幅在场 → 真实坐标点击 × → 横幅移除、MF.ready 仍 false（挂起中）
   场景五（BUG-265 正常零提示：无 hook 无挂起）：
   T8 【两侧不变量】MF.ready=true 且全程无 #zfModSlowBanner
   T9 【两侧不变量】各场景累计零非预期 JS 异常（预期内「脚本下载疑似挂起」已在 T5 单独取证）

   跑法：node tools/smoke_b281.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=<修复前基线目录>（git archive 0c56dd7 构造），T0a/T0b/T1/T5/T6/T7
       预期红且全程不中断，T0c/T2/T3/T4/T8 两侧皆绿 */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let MOD = '', APPJS = '', INDEX = '';
try { MOD = fs.readFileSync(path.join(DIST, 'app', 'mod-b256.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9850 + Math.floor(Math.random() * 100)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const slow = ms => new Promise(r => setTimeout(r, ms));
const WIN_DELAY = Number(process.env.SMOKE_WIN_DELAY || 6000); /* 场景一延迟 */
const WIN_DELAY2 = 4000;                                     /* 场景二延迟（<8s 正常路径） */
const HOLD_PATH = 'app/mod-b112.js';                          /* 场景三/四挂起目标（序位靠后，b256/b103 等仍正常装载） */

/* ---------- 夹具：3 份手动快照 + 1 模块 2 节点（同 smoke_b256 口径） ---------- */
const VERS = [];
for (let i = 0; i < 3; i++) {
  VERS.push({ id: 'v2810000-0000-4000-8000-00000000' + String(i + 1).padStart(2, '0'),
    label: '批次281夹具快照 ' + (i + 1), kind: 'manual', is_milestone: false,
    node_count: 2, block_count: 6, scope_module: null, created_at: iso((i + 1) * 3600e3) });
}
let versDelay = 0; /* 场景一 6000 / 场景二 4000，其余 0 */
const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 2, blocks: 0, relations: 0, pendingItems: 0, versions: VERS.length,
    statusCounts: { '未整理': 1, '已整理': 1 }, mastery: {}, schemaVersion: '4.24',
    lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 }, fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_relation_extra_keys: () => ({ keys: [] }),
  fn_version_retention_get: () => ({ keep: 20, total: VERS.length, active: VERS.length, tombstoned: 0, milestones: 0 }),
  fn_version_list: () => slow(versDelay).then(() => ({ items: VERS.slice() }))
};

function pick(view, url) {
  if (view === 'v_nodes') return [
    { id: 'n2810000-0000-4000-8000-000000000001', module_id: 'm2810000-0000-4000-8000-0000000000m1', parent_id: null, number: '1', title: '夹具节点一', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
    { id: 'n2810000-0000-4000-8000-000000000002', module_id: 'm2810000-0000-4000-8000-0000000000m1', parent_id: null, number: '2', title: '夹具节点二', sort_index: 2, rev: 1, status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: 'm2810000-0000-4000-8000-0000000000m1', name: '夹具模块', intro: 'x', node_count: 2, block_count: 0, done_count: 1, sort_index: 1 }];
  return [];
}

/* ---------- 挂起控制：指定模块脚本请求扣住不响应，release 后补发 ---------- */
let HOLD = null;
function setHold() { HOLD = { held: [], flushed: false }; }
function releaseHold() {
  if (!HOLD || HOLD.flushed) return;
  HOLD.flushed = true;
  HOLD.held.forEach(h => serveFile(h.res, h.f));
}

function serveFile(res, f) {
  fs.readFile(path.join(DIST, f), (e, d) => e ? res.writeHead(404).end('nf')
    : res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d));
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
  const f = (u === '/' ? 'index.html' : u.replace(/^\//, ''));
  /* 挂起控制：目标模块首见请求扣住（HOLD 未 release 前不响应） */
  if (HOLD && !HOLD.flushed && f === HOLD_PATH) { HOLD.held.push({ res, f }); return; }
  if (HOLD && HOLD.flushed && f === HOLD_PATH) { /* 已释放后的后续请求正常发 */ }
  serveFile(res, f);
});

const out = [];
let fails = 0;
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };

(async () => {
  await new Promise(r => srv.listen(PORT, r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'] });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const errs = [];       /* 非预期 JS 异常（T9） */
  const modErrs = [];     /* 预期内 console.error：BUG-265 挂起明细（T5 取证） */
  const watch = p => {
    p.on('pageerror', e => errs.push('pageerror:' + e.message));
    p.on('console', m2 => {
      const t = m2.text();
      if (t.indexOf('Failed to load resource') >= 0) return;
      if (t.indexOf('脚本下载疑似挂起') >= 0) { modErrs.push(t); return; }
      if (m2.type() === 'error') errs.push('console:' + t);
    });
  };
  const session = p => p.evaluateOnNewDocument(() => {
    try {
      localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
    } catch (e) { }
  });

  /* ---- T0 源码锚 ---- */
  ok('T0a src-appjs-loader', !!(APPJS.indexOf('BUG-265') >= 0 && APPJS.indexOf('zfModSlowBanner') >= 0
      && /ZFMOD_SLOW_MS[^;]*:\s*30000/.test(APPJS.replace(/[^ -~]/g, '')) === false /* 宽松匹配见下 */ || /: 30000/.test(APPJS)),
      'app.js loadMods 缺 BUG-265 锚/横幅 id/默认 30s');
  ok('T0a2 src-appjs-default30s', /ZFAlias/.test('') === false && /30000/.test(APPJS) && /ZF_MOD_SLOW_MS/.test(APPJS), 'app.js 缺 ZF_MOD_SLOW_MS 阈值');
  ok('T0b src-mod-slowcopy', !!(MOD.indexOf('BUG-256') >= 0 && MOD.indexOf('网络较慢或服务暂不可用') >= 0
      && /ZF_B256_SLOW_MS/.test(MOD) && /: 10000/.test(MOD)), 'mod-b256.js 缺 BUG-256 锚/缓速文案/默认 10s');
  ok('T0c index-frozen', INDEX && INDEX.length === 289862 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('d61e0c21') === 0, INDEX ? 'len=' + INDEX.length : 'no index');

  /* ============ 场景一（BUG-256 缓速副文案）：hook 3000ms + 版本延迟 6000ms ============ */
  versDelay = WIN_DELAY;
  const p1 = await b.newPage(); watch(p1); session(p1);
  await p1.evaluateOnNewDocument(() => { window.ZF_B256_SLOW_MS = 3000; });
  await p1.setViewport({ width: 1440, height: 900 });
  await p1.goto('http://localhost:' + PORT + '/#snapshots', { waitUntil: 'domcontentloaded', timeout: 30000 });
  /* 等占位注入（模块链装载 + update 触发），再等缓速副文案换装（hook 3s + 1s 心跳粒度） */
  let noteUp = true;
  try { await p1.waitForFunction(() => !!document.querySelector('#zfB256Note'), { timeout: 20000 }); }
  catch (e) { noteUp = false; }
  let slowOn = true;
  try {
    await p1.waitForFunction(() => {
      const n = document.querySelector('#zfB256Note');
      return !!(n && /网络较慢或服务暂不可用/.test(n.textContent) && getComputedStyle(n).display !== 'none' && n.getBoundingClientRect().height > 0);
    }, { timeout: 8000 });
  } catch (e) { slowOn = false; }
  const s1 = await p1.evaluate(() => {
    const n = document.querySelector('#zfB256Note');
    const probe = (window.ZF_B256 && window.ZF_B256.probe) ? window.ZF_B256.probe() : null;
    return {
      noteText: n ? n.textContent.trim() : '',
      slowShown: probe ? probe.slowShown : null,
      on: !!document.querySelector('#page-snapshots').classList.contains('zfb256-loading'),
      statsReady: ((window.ZF_MOD && window.ZF_MOD.api && window.ZF_MOD.api.D) || {}).stats != null
    };
  });
  ok('T1 slow-subcopy-flips', !!(noteUp && slowOn && /正在加载快照/.test(s1.noteText)
      && /网络较慢或服务暂不可用/.test(s1.noteText) && s1.slowShown === 1 && s1.on === true),
      JSON.stringify({ noteUp, slowOn, s1 }));

  /* 收敛：数据到位（6s 延迟）→ 占位摘除、卡片 3、无缓速残留 */
  let conv1 = true;
  try {
    await p1.waitForFunction(() => document.querySelectorAll('#snapshotList .snapshot-card:not([data-zf-tpl])').length === 3, { timeout: 30000 });
    await wait(600);
  } catch (e) { conv1 = false; }
  const s1b = await p1.evaluate(() => ({
    on: document.querySelector('#page-snapshots').classList.contains('zfb256-loading'),
    note: !!document.querySelector('#zfB256Note'),
    cards: document.querySelectorAll('#snapshotList .snapshot-card:not([data-zf-tpl])').length
  }));
  ok('T2 slow-converge', !!(conv1 && s1b.on === false && s1b.note === false && s1b.cards === 3), JSON.stringify({ conv1, s1b }));
  await p1.close();

  /* ============ 场景二（BUG-256 正常路径 <8s）：无 hook（默认 10s）+ 版本延迟 4000ms ============ */
  versDelay = WIN_DELAY2;
  const p2 = await b.newPage(); watch(p2); session(p2);
  await p2.setViewport({ width: 1440, height: 900 });
  await p2.goto('http://localhost:' + PORT + '/?ts=' + Date.now() + '#snapshots', { waitUntil: 'domcontentloaded', timeout: 30000 });
  let noteUp2 = true;
  try { await p2.waitForFunction(() => !!document.querySelector('#zfB256Note'), { timeout: 20000 }); }
  catch (e) { noteUp2 = false; }
  /* 窗口中段采样（注入后 ~1.5s，远早于 10s 阈值与 4s 收敛）：副文案应仍是原文 */
  await wait(1500);
  const s2 = await p2.evaluate(() => {
    const n = document.querySelector('#zfB256Note');
    return { noteText: n ? n.textContent.trim() : '', statsReady: ((window.ZF_MOD && window.ZF_MOD.api && window.ZF_MOD.api.D) || {}).stats != null };
  });
  ok('T3 normal-subcopy-original', !!(noteUp2 && /首次打开或弱网下需要稍等/.test(s2.noteText)
      && !/网络较慢或服务暂不可用/.test(s2.noteText) && s2.statsReady === false),
      JSON.stringify({ noteUp2, s2 }));
  let conv2 = true;
  try {
    await p2.waitForFunction(() => document.querySelectorAll('#snapshotList .snapshot-card:not([data-zf-tpl])').length === 3, { timeout: 30000 });
    await wait(600);
  } catch (e) { conv2 = false; }
  const s2b = await p2.evaluate(() => {
    const probe = (window.ZF_B256 && window.ZF_B256.probe) ? window.ZF_B256.probe() : null;
    return { note: !!document.querySelector('#zfB256Note'), slowShown: probe ? probe.slowShown : null,
      cards: document.querySelectorAll('#snapshotList .snapshot-card:not([data-zf-tpl])').length };
  });
  ok('T4 normal-slownever', !!(conv2 && s2b.note === false && s2b.slowShown === 0 && s2b.cards === 3), JSON.stringify({ conv2, s2b }));
  await p2.close();

  /* ============ 场景三（BUG-265 挂起+恢复）：hook 3000ms + 挂起 mod-b112.js ============ */
  versDelay = 0;
  setHold();
  const p3 = await b.newPage(); watch(p3); session(p3);
  await p3.evaluateOnNewDocument(() => { window.ZF_MOD_SLOW_MS = 3000; });
  await p3.setViewport({ width: 1440, height: 900 });
  await p3.goto('http://localhost:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  let bannerUp = true;
  try {
    await p3.waitForFunction(() => {
      const el = document.querySelector('#zfModSlowBanner');
      return !!(el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0);
    }, { timeout: 10000 });
  } catch (e) { bannerUp = false; }
  const s3 = await p3.evaluate(() => ({
    ready: !!(window.ZF_MOD && window.ZF_MOD.ready),
    bannerText: (document.querySelector('#zfModSlowBanner') || {}).textContent || ''
  }));
  ok('T5 hang-banner-visible', !!(bannerUp && s3.ready === false
      && /页面模块加载缓慢/.test(s3.bannerText) && /建议刷新重试/.test(s3.bannerText)
      && modErrs.some(t => t.indexOf('脚本下载疑似挂起') >= 0 && t.indexOf('b112') >= 0)),
      JSON.stringify({ bannerUp, s3, modErrs: modErrs.slice(0, 2) }));

  /* 恢复：release 挂起请求 → 模块链到齐 → MF.ready 置位 + 横幅自动撤除 */
  releaseHold();
  let recovered = true;
  try { await p3.waitForFunction(() => !!(window.ZF_MOD && window.ZF_MOD.ready), { timeout: 20000 }); }
  catch (e) { recovered = false; }
  await wait(300);
  const s3b = await p3.evaluate(() => ({
    ready: !!(window.ZF_MOD && window.ZF_MOD.ready),
    banner: !!document.querySelector('#zfModSlowBanner')
  }));
  ok('T6 hang-recover-autodrop', !!(recovered && s3b.ready === true && s3b.banner === false), JSON.stringify({ recovered, s3b }));
  await p3.close();

  /* ============ 场景四（BUG-265 手动关闭）：同 hook 再挂起，不恢复 ============ */
  setHold();
  const p4 = await b.newPage(); watch(p4); session(p4);
  await p4.evaluateOnNewDocument(() => { window.ZF_MOD_SLOW_MS = 3000; });
  await p4.setViewport({ width: 1440, height: 900 });
  await p4.goto('http://localhost:' + PORT + '/?ts=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 30000 });
  let bannerUp4 = true;
  try {
    await p4.waitForFunction(() => {
      const el = document.querySelector('#zfModSlowBanner');
      return !!(el && el.getBoundingClientRect().height > 0);
    }, { timeout: 10000 });
  } catch (e) { bannerUp4 = false; }
  /* 真实坐标点击 ×（口径：先量可见性再真实点击，不用 evaluate 直调） */
  let closed = false;
  if (bannerUp4) {
    const btn = await p4.$('#zfModSlowBanner button');
    if (btn) {
      const bb = await btn.boundingBox();
      if (bb) { await p4.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); closed = true; }
    }
  }
  await wait(300);
  const s4 = await p4.evaluate(() => ({
    banner: !!document.querySelector('#zfModSlowBanner'),
    ready: !!(window.ZF_MOD && window.ZF_MOD.ready)
  }));
  ok('T7 hang-banner-manual-close', !!(bannerUp4 && closed && s4.banner === false && s4.ready === false), JSON.stringify({ bannerUp4, closed, s4 }));
  await p4.close();

  /* ============ 场景五（BUG-265 正常零提示）：无 hook 无挂起 ============ */
  HOLD = null;                                                 /* 场景四挂起不外泄：场景五起 HOLD 清空 */
  versDelay = 0;
  const p5 = await b.newPage(); watch(p5); session(p5);
  await p5.setViewport({ width: 1440, height: 900 });
  await p5.goto('http://localhost:' + PORT + '/?ts=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 30000 });
  let ready5 = true;
  try { await p5.waitForFunction(() => !!(window.ZF_MOD && window.ZF_MOD.ready), { timeout: 30000 }); }
  catch (e) { ready5 = false; }
  await wait(500);
  const s5 = await p5.evaluate(() => ({ banner: !!document.querySelector('#zfModSlowBanner') }));
  ok('T8 normal-no-banner', !!(ready5 && s5.banner === false), JSON.stringify({ ready5, s5 }));
  await p5.close();

  ok('T9 zero-js-error', errs.length === 0, errs.join(' || ').slice(0, 300));

  await b.close(); srv.close();
  console.log(fails === 0 ? 'SMOKE_PASS ' + out.length + '/' + out.length : 'SMOKE_FAIL ' + fails + '/' + out.length);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('HARNESS_ERROR', e); process.exit(2); });
