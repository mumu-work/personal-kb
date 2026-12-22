/* 批次三九七 冒烟（BUG-311 未登录首屏外壳闪屏：默认锁定态修复）
   本地桩：主服（静态 + Supabase RPC/REST/Auth 桩，同 b388 口径）+ 页内 10ms 采样器逐帧记录首屏。
   修复=index.html 冻结 body 首帧即带 zf-locked + 静态 gate 样式（#zfGateStyleStatic，镜像 app.js
   ensureGateStyle 注入规则）；有会话路径由 boot()→applyUnlock() 解锁，app.js 零改动。

   T0【源码锚】index.html body 初始类 zf-locked；静态 gate 样式块在场（规则镜像）
   T1【未登录首帧锁定】无会话打开首页，10ms 采样全程：
      T1a 闪屏帧=0（任何帧不得「外壳可见且未锁」）
      T1b 首个带 body 帧 locked=true 且 sidebar/topbar computed display=none
      T1c 未锁期间无非 lock 页可见=0
      T1d settle：locked=true、可见页=page-lock、appjs 到达执行（showLock 生效）
      T1e 零 pageerror / 零 console error
   T2【登录解锁回归】桩凭据登录 → zf-locked 解除、侧栏 flex、ready、64 模块挂载
   T3【b388 语义保留】未降级、probe done=66 failed=0、零原生标签（多通道主路径零变化）

   跑法：node tools/smoke_b397.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=<修复前基线目录>：T1a/T1b/T1d 预期红（闪屏字面复现），其余无区分义务。 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const { resolveChrome } = require(path.join(__dirname, '..', 'tests', 'smoke', 'chrome_path.cjs'));
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
const read = p => { try { return fs.readFileSync(p); } catch (e) { return null; } };
const INDEX = read(path.join(DIST, 'index.html'));
const wait = ms => new Promise(r => setTimeout(r, ms));

const PORT = 9410 + Math.floor(Math.random() * 30);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

/* ---- Supabase 桩（同 b388 口径，够 app 完整进 dashboard） ---- */
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const M_A = 'm397a000-0000-4000-8000-0000000000a1';
const N_A1 = 'n397a000-0000-4000-8000-00000000a1';
const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 1, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.35', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] },
  fn_pending_handled_list: { items: [] }, fn_pending_deleted_list: { items: [] },
  fn_review_due_list: { items: [], total: 0 }, fn_search: { groups: {}, items: [], total: 0 },
  fn_relation_repairs: { items: [] }, fn_interview_search: { total: 0, items: [] },
  fn_module_impact: { nodes: 1, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_attachment_list: () => ({ total: 0, items: [], storageReady: true }),
};
function pick(view) {
  if (view === 'v_nodes') return [
    { id: N_A1, module_id: M_A, parent_id: null, number: '1', title: '批397节点', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: M_A, name: '批397模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: N_A1, node_role: '普通', rev: 1 }];
  return [];
}

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://127.0.0.1:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/storage/v1/')) return J({});
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    return readBody(b => { const r = RPCS[fn]; J(typeof r === 'function' ? r(b) : (r || { ok: true })); });
  }
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') return J({});
    return J(pick(u.split('/rest/v1/')[1].split('?')[0]) || []);
  }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
});

/* 页内 10ms 采样器：从文档起始逐帧记录锁定态 / 外壳可见性 / 可见页 / 引导器与应用到达 */
const SAMPLER = function () {
  window.__t0 = Date.now();
  window.__frames = [];
  setInterval(function () {
    var r = { t: Date.now() - window.__t0 };
    try {
      if (!document.body) { r.noBody = true; }
      else {
        r.locked = document.body.classList.contains('zf-locked');
        var sb = document.querySelector('#sidebar');
        var tb = document.querySelector('.topbar');
        r.sidebar = sb ? getComputedStyle(sb).display : 'absent';
        r.topbar = tb ? getComputedStyle(tb).display : 'absent';
        r.pages = [];
        document.querySelectorAll('.page').forEach(function (p) {
          if (getComputedStyle(p).display !== 'none') r.pages.push(p.id);
        });
      }
      r.b388 = !!(window.ZF_B388);
      r.appjs = !!(window.ZF_MOD);
    } catch (e) { r.err = String(e); }
    window.__frames.push(r);
  }, 10);
};

const out = []; let fails = 0;
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };

(async () => {
  await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
  const IDX = INDEX ? INDEX.toString('utf8') : '';
  ok('T0a 源码锚：index.html body 初始类 zf-locked（default-deny 首帧）', /<body class="zf-locked">/.test(IDX), 'body 标签缺初始类');
  ok('T0b 源码锚：静态 gate 样式块在场（#zfGateStyleStatic + 外壳隐藏规则镜像）', /id="zfGateStyleStatic"/.test(IDX) && /body\.zf-locked #sidebar,\s*body\.zf-locked \.topbar,\s*body\.zf-locked \.mobile-backdrop/.test(IDX), '静态 gate 样式缺失或规则不镜像');

  const browser = await puppeteer.launch({
    executablePath: await resolveChrome(),
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process', `--user-data-dir=/tmp/b397-smoke-${Date.now()}`],
    protocolTimeout: 900000
  });
  const page = await browser.newPage();
  const jsErrs = [], consoleErrs = [];
  page.on('pageerror', e => jsErrs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/net::|favicon|404/.test(m.text())) consoleErrs.push(m.text()); });
  /* 单通道 origin 覆写：避开外网抖动，主路径语义与多通道一致（b388 自身行为归 smoke_b388 覆盖） */
  await page.evaluateOnNewDocument(() => {
    window.ZF_B388_LANES = [{ id: 'origin', base: '' }];
    window.ZF_B388_TIMEOUT_MS = 60000;
  });
  await page.evaluateOnNewDocument(SAMPLER);
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await wait(6000); /* 覆盖 b388 拉取窗口全程（未登录定格锁屏） */
  const frames = await page.evaluate(() => window.__frames);
  const real = frames.filter(f => !f.noBody);
  const flash = real.filter(f => !f.locked && (f.sidebar !== 'none' && f.sidebar !== 'absent' || f.topbar !== 'none' && f.topbar !== 'absent'));
  const flashPages = real.filter(f => !f.locked && (f.pages || []).some(p => p !== 'page-lock'));
  const first = real[0] || {};
  const settle = real[real.length - 1] || {};

  ok('T1a 闪屏帧=0（任何采样帧外壳不得可见且未锁）', flash.length === 0, '闪屏帧=' + flash.length + (flash.length ? ' 首帧 ' + JSON.stringify(flash[0]) : ''));
  ok('T1b 首个带 body 帧即锁定：locked=true 且 sidebar/topbar display=none', first.locked === true && first.sidebar === 'none' && first.topbar === 'none', JSON.stringify(first));
  ok('T1c 未锁期间无非 lock 页可见（0）', flashPages.length === 0, '帧数=' + flashPages.length);
  ok('T1d settle：locked=true、可见页=page-lock、app.js 到达执行', settle.locked === true && (settle.pages || []).join(',') === 'page-lock' && settle.appjs === true, JSON.stringify(settle));

  /* ---- T2：登录解锁回归（同页续行，未登录采样已定格锁屏） ---- */
  await page.waitForFunction(() => window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput'), { timeout: 60000 });
  await page.waitForFunction(() => !document.body.classList.contains('zf-locked') || location.hash === '#lock', { timeout: 60000 });
  const lockedBefore = await page.evaluate(() => document.body.classList.contains('zf-locked'));
  if (lockedBefore) {
    await page.type('#lockEmailInput', 'a@b.c'); await page.type('#lockPasswordInput', 'x');
    await page.waitForSelector('#unlockBtn', { visible: true, timeout: 30000 });
    await page.evaluate(() => document.querySelector('#unlockBtn').click());
    await page.waitForFunction(() => !document.body.classList.contains('zf-locked'), { timeout: 60000 });
  }
  await page.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 120000 });
  await wait(800); /* mod-project 在 ready 后执行，留一拍 */
  const s2 = await page.evaluate(() => {
    const sb = document.querySelector('#sidebar');
    const ZB = window.ZF_B388 || null;
    return {
      locked: document.body.classList.contains('zf-locked'),
      sidebar: sb ? getComputedStyle(sb).display : 'absent',
      modKeys: Object.keys(window.ZF_MOD.modules || {}).length,
      degraded: ZB ? ZB.degraded : 'NO_ZB',
      probe: ZB && ZB.probe ? ZB.probe() : null,
      nativeAppTag: !!document.querySelector('script[src="app/app.js"]'),
      nativeModTags: document.querySelectorAll('script[src^="app/mod-"]').length
    };
  });
  ok('T2a 登录解锁：zf-locked 解除 + 侧栏恢复 flex', s2.locked === false && s2.sidebar === 'flex', JSON.stringify({ locked: s2.locked, sidebar: s2.sidebar }));
  ok('T2b 登录后 ready + 64 模块全挂载', s2.modKeys === 64, 'modKeys=' + s2.modKeys);
  ok('T3a b388 未降级 + probe 66 全成 0 失败', s2.degraded === false && s2.probe && s2.probe.done === 66 && s2.probe.failed === 0, JSON.stringify({ degraded: s2.degraded, probe: s2.probe }));
  ok('T3b 零原生标签（多通道主路径零变化）', s2.nativeAppTag === false && s2.nativeModTags === 0, JSON.stringify({ nativeAppTag: s2.nativeAppTag, nativeModTags: s2.nativeModTags }));
  ok('T1e 零 pageerror / 零 console error（含登录后）', jsErrs.length === 0 && consoleErrs.length === 0, 'jsErrs=' + jsErrs.length + ' consoleErrs=' + consoleErrs.length + ' ' + (jsErrs[0] || consoleErrs[0] || ''));

  await browser.close();
  srv.close();
  console.log(fails === 0 ? 'SMOKE_B397_ALL_PASS' : 'SMOKE_B397_FAIL count=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('SMOKE_B397_FATAL', e); process.exit(1); });
