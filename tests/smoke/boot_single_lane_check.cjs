#!/usr/bin/env node
/* [测什么] b388 引导器单车道运行（BUG-310）：ZF_B388_LANES 覆写为单车道（源站自测模式）时，
 *   车道轮换安全跳过——不出现 start-error 降级、ZF_B388.degraded 不置位、67 文件全走单车道、
 *   执行序保持注册序；多车道分派表达式源码锚保留（多车道路径零变化）。
 * [只读吗] 只读（全程本机静态服 + Supabase 桩 + 单通道桩，不碰产库、不打线上站，可离线跑）
 * ｜[什么时候跑] app/boot-b388.js 车道分派 / 引导器降级链改动后；批次收工复核
 * [失败看哪里] docs/DEV_HANDBOOK.md 批次394 锚节；QA 手册 §十二-3；缺陷表 BUG-310
 *
 * 红控：SMOKE_DIST=<修复前基线树>（如 git archive df13bcf3）时 T0a/T1a/T1b/T1c/T1d 预期红
 *   （degraded='start-error' + '[b388] start 异常' 字面复现批392 QA 观察），全程不中断。
 * 跑法：node tests/smoke/boot_single_lane_check.cjs（SMOKE_DIST 默认 .. 即仓库根）
 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const { resolveChrome } = require('./chrome_path.cjs');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..', '..');
const read = p => { try { return fs.readFileSync(p); } catch (e) { return null; } };
const BOOT = read(path.join(DIST, 'app', 'boot-b388.js'));
const MANIFEST_RAW = read(path.join(DIST, 'app', 'mod-manifest-b388.json'));
const MANIFEST = MANIFEST_RAW ? JSON.parse(MANIFEST_RAW.toString('utf8')) : null;
const wait = ms => new Promise(r => setTimeout(r, ms));

const PORT = 9840 + Math.floor(Math.random() * 20);
const PS = PORT + 40;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

/* ---- Supabase 桩（同 smoke_b388 口径，够 app 完整进 dashboard） ---- */
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const M_A = 'm394a000-0000-4000-8000-0000000000a1';
const N_A1 = 'n394a000-0000-4000-8000-00000000a1';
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
    { id: N_A1, module_id: M_A, parent_id: null, number: '1', title: '批394节点', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: M_A, name: '批394模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: N_A1, node_role: '普通', rev: 1 }];
  return [];
}

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/storage/v1/')) return J({});
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    return readBody(() => { const r = RPCS[fn]; J(typeof r === 'function' ? r() : (r || { ok: true })); });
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

/* ---- 单通道桩（CORS *；BUG-310 的「源站自测模式」等价物：ZF_B388_LANES 只有它一条） ---- */
const laneS = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const CORS = { 'access-control-allow-origin': '*', 'content-type': 'text/javascript' };
  const f = path.join(DIST, u);
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404, CORS); return res.end('nf'); }
    res.writeHead(200, CORS); res.end(d);
  });
});
srv.listen(PORT, '127.0.0.1'); laneS.listen(PS, '127.0.0.1');

const out = []; let fails = 0;
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };

(async () => {
  /* ---- T0 源码锚（不进浏览器） ---- */
  ok('T0a 修复锚：start() 车道分派含单车道短路（lanes.length < 2 固定首通道）',
    BOOT && /lanes\.length < 2\) \? 0 : \(1 \+ \(i % \(lanes\.length - 1\)\)/.test(BOOT.toString('utf8')));
  ok('T0b 回归锚：多车道分派表达式原样保留（轮换口径零变化）',
    BOOT && BOOT.toString('utf8').includes('(1 + (i % (lanes.length - 1)))'));

  const browser = await puppeteer.launch({ executablePath: resolveChrome(), headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
  const page = await browser.newPage();
  const jsErrs = [], consoleErrs = [], consoleAll = [];
  page.on('pageerror', e => jsErrs.push(String(e)));
  page.on('console', m => {
    consoleAll.push(m.type() + ':' + m.text());
    if (m.type() === 'error' && !/net::|favicon|404/.test(m.text())) consoleErrs.push(m.text());
  });
  await page.evaluateOnNewDocument(laneBase => {
    window.ZF_B388_LANES = [{ id: 'S', base: laneBase }]; /* 单车道覆写：BUG-310 触发配置 */
    window.__execOrder = [];
    new MutationObserver(muts => {
      muts.forEach(mu => mu.addedNodes.forEach(nd => {
        if (nd.nodeName === 'SCRIPT' && nd.getAttribute && nd.getAttribute('data-zf-mod')) window.__execOrder.push(nd.getAttribute('data-zf-mod'));
      }));
    }).observe(document, { childList: true, subtree: true });
  }, 'http://127.0.0.1:' + PS);
  await page.goto('http://localhost:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput'), { timeout: 60000 });
  /* 批397（BUG-311）：body 默认带 zf-locked（default-deny 首帧锁定），瞬时快照会把
     「boot 在途的已登录页」误判成未登录——先等会话判定落地再快照：
     无会话→showLock→applyLock→hash '#lock'（start() 同步段完成）；有会话→boot()→applyUnlock 移除类。 */
  await page.waitForFunction(() => !document.body.classList.contains('zf-locked') || location.hash === '#lock', { timeout: 60000 });
  const locked = await page.evaluate(() => document.body.classList.contains('zf-locked'));
  if (locked) {
    await page.type('#lockEmailInput', 'a@b.c'); await page.type('#lockPasswordInput', 'x');
    await page.waitForSelector('#unlockBtn', { visible: true, timeout: 30000 });
    await page.evaluate(() => document.querySelector('#unlockBtn').click());
    await page.waitForFunction(() => !document.body.classList.contains('zf-locked'), { timeout: 60000 });
  }
  await page.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 120000 });
  await wait(800); /* mod-project 在 ready 后执行，留一拍 */
  const s = await page.evaluate(() => {
    const ZB = window.ZF_B388 || null;
    return {
      ready: window.ZF_MOD.ready,
      modKeys: Object.keys(window.ZF_MOD.modules || {}).length,
      degraded: ZB ? ZB.degraded : 'NO_ZB',
      probe: ZB && ZB.probe ? ZB.probe() : null,
      execOrder: window.__execOrder || [],
      nativeModTags: document.querySelectorAll('script[src^="app/mod-"]').length,
      nativeAppTag: !!document.querySelector('script[src="app/app.js"]'),
      projInline: !!document.querySelector('script[data-zf-mod="app/mod-project.js"]')
    };
  });
  await page.close();
  await browser.close();

  /* ---- T1 单车道全链（BUG-310 验收） ---- */
  const p = s.probe || {};
  const startErr = consoleAll.filter(t => /\[b388\] start 异常/.test(t));
  ok('T1a 无 start 异常日志 + degraded 不置位（修复前红：degraded=start-error）',
    startErr.length === 0 && s.degraded === false, JSON.stringify({ degraded: s.degraded, startErr: startErr.slice(0, 2) }));
  ok('T1b probe：67 文件全成、0 失败、未降级', p.files === 67 && p.done === 67 && p.failed === 0, JSON.stringify(p));
  ok('T1c 轮换安全跳过：laneOk 恰一键 S 且承担全部 67（app.js 与模块同走单车道）',
    p.laneOk && Object.keys(p.laneOk).length === 1 && p.laneOk.S === 67, JSON.stringify(p.laneOk));
  ok('T1d 泵机路径生效：零原生标签 + mod-project 内联 + skew=false',
    s.nativeModTags === 0 && s.nativeAppTag === false && s.projInline === true && p.skew === false,
    JSON.stringify({ nativeModTags: s.nativeModTags, nativeAppTag: s.nativeAppTag, projInline: s.projInline, skew: p.skew }));
  const expectOrder = MANIFEST ? MANIFEST.mods : [];
  const gotMods = s.execOrder.filter(x => x !== 'app/mod-project.js');
  ok('T1e 执行序 == ZF_MOD_FILES 注册序（65 模块逐一比对）+ 65 模块全挂载 + ready',
    JSON.stringify(gotMods) === JSON.stringify(expectOrder) && s.modKeys === 65 && s.ready === true,
    'got=' + gotMods.length + ' keys=' + s.modKeys + ' ready=' + s.ready);
  ok('T1f 零 JS 异常（含 console error）', jsErrs.length === 0 && consoleErrs.length === 0, JSON.stringify(jsErrs.concat(consoleErrs).slice(0, 3)));

  srv.close(); laneS.close();
  console.log(fails === 0 ? 'BOOT_SINGLE_LANE_ALL_PASS' : 'BOOT_SINGLE_LANE_FAILS=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('BOOT_SINGLE_LANE_FATAL', e); try { process.exit(2); } catch (_) { } });
