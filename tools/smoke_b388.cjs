/* 批次三八八 冒烟（性能优化·冷启动多通道提速：boot-b388 引导器 + loadMods v2 文本泵）
   本地桩：主服（静态 + Supabase RPC/REST/Auth 桩，同 b336 口径）+ 双通道桩 A/B
   （CORS *，模拟 jsDelivr 多域名；支持整通道 500 / 单文件字节污染 / 延迟挂起）。

   T0【源码锚】index.html 换引导器一行；app.js 泵锚；boot 锚；清单 67 文件（批400 +mod-b400）且与磁盘 sha256 全一致
   T1【多通道快乐路径】ZF_B388_LANES 双桩 → ready；probe done=66/failed=0；
      laneOk.A=1（app.js 独占通道0）+laneOk.B=66；执行序==ZF_MOD_FILES 注册序；
      65 模块全挂载；零 script[src^="app/mod-"]；零 JS 异常（含 console）
   T2【整通道失败降级】A 全 500 → app.js 落 B；done=67、fallbacks≥1、ready、65 模块
   T3【sha256 失配拒执行】mod-b384 双通道同长污染 → 拒执行、failed=1、63 模块、
      ready 仍到（失败隔离：单模块全通道败不拖死整体）
   T4【清单 404 整体降级】manifest 404 → degraded='manifest-fetch' + 原生 script[src]
      链（app.js+65 mod 标签）→ ready、65 模块（与批388 前逐字节同语义）
   T5【SLOW banner 机制保留】ZF_MOD_SLOW_MS=100 + 通道挂起 2.5s → 横幅出现；
      恢复后 ready、横幅自动撤（BUG-265/281 语义不回归）
   T6【不变量】各场景零 pageerror

   跑法：node tools/smoke_b388.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=<修复前基线目录>（git archive d5356bac 构造）：
       T0/T1a-c/T1f/T2/T4 预期红且全程不中断（T5 为机制保留用例，基线也可能绿，无区分义务）。 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const { resolveChrome } = require(path.join(__dirname, '..', 'tests', 'smoke', 'chrome_path.cjs'));
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
const read = p => { try { return fs.readFileSync(p); } catch (e) { return null; } };
const INDEX = read(path.join(DIST, 'index.html'));
const APPJS = read(path.join(DIST, 'app', 'app.js'));
const BOOT = read(path.join(DIST, 'app', 'boot-b388.js'));
const MANIFEST_RAW = read(path.join(DIST, 'app', 'mod-manifest-b388.json'));
const MANIFEST = MANIFEST_RAW ? JSON.parse(MANIFEST_RAW.toString('utf8')) : null;
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const wait = ms => new Promise(r => setTimeout(r, ms));

const PORT = 9870 + Math.floor(Math.random() * 20);
const PA = PORT + 30, PB = PORT + 60;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

/* ---- 通道桩行为控制（每场景开页前重置） ---- */
const ctl = { failA: false, failB: false, corrupt: {}, holdModsMs: 0, manifest404: false };

/* ---- Supabase 桩（同 b336 口径，够 app 完整进 dashboard） ---- */
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const M_A = 'm388a000-0000-4000-8000-0000000000a1';
const N_A1 = 'n388a000-0000-4000-8000-00000000a1';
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
    { id: N_A1, module_id: M_A, parent_id: null, number: '1', title: '批388节点', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: M_A, name: '批388模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: N_A1, node_role: '普通', rev: 1 }];
  return [];
}

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u === '/app/mod-manifest-b388.json' && ctl.manifest404) { res.writeHead(404); return res.end('nf'); }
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

/* ---- 通道桩（CORS *，模拟 jsDelivr 多域名） ---- */
function lane(id, port, failFlag) {
  return http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    const CORS = { 'access-control-allow-origin': '*', 'content-type': 'text/javascript' };
    const serve = () => {
      if (ctl[failFlag]) { res.writeHead(500, CORS); return res.end('lane-down'); }
      const f = path.join(DIST, u);
      fs.readFile(f, (e, d) => {
        if (e) { res.writeHead(404, CORS); return res.end('nf'); }
        if (ctl.corrupt[u] && d.length > 10) { d = Buffer.from(d); d[5] = d[5] ^ 0xff; } /* 同长污染：专测 sha256 路径 */
        res.writeHead(200, CORS); res.end(d);
      });
    };
    if (ctl.holdModsMs > 0 && /^\/app\/mod-[^/]*\.js$/.test(u)) setTimeout(serve, ctl.holdModsMs);
    else serve();
  });
}
const laneA = lane('A', PA, 'failA'), laneB = lane('B', PB, 'failB');
srv.listen(PORT, '127.0.0.1'); laneA.listen(PA, '127.0.0.1'); laneB.listen(PB, '127.0.0.1');

const out = []; let fails = 0;
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };

/* 每场景：开新页 + 注入通道 hook 与执行序记录器 → 登录 → 等 ready → 回采 */
async function scenario(browser, name, pre, hooks) {
  ctl.failA = false; ctl.failB = false; ctl.corrupt = {}; ctl.holdModsMs = 0; ctl.manifest404 = false;
  if (pre) pre();
  const page = await browser.newPage();
  const jsErrs = [], consoleErrs = [];
  page.on('pageerror', e => jsErrs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/net::|favicon|404/.test(m.text())) consoleErrs.push(m.text()); });
  await page.evaluateOnNewDocument((lanes, slowMs) => {
    window.ZF_B388_LANES = lanes;
    if (slowMs > 0) window.ZF_MOD_SLOW_MS = slowMs;
    window.__execOrder = [];
    new MutationObserver(muts => {
      muts.forEach(mu => mu.addedNodes.forEach(nd => {
        if (nd.nodeName === 'SCRIPT' && nd.getAttribute && nd.getAttribute('data-zf-mod')) window.__execOrder.push(nd.getAttribute('data-zf-mod'));
      }));
    }).observe(document, { childList: true, subtree: true });
  }, [{ id: 'A', base: 'http://127.0.0.1:' + PA }, { id: 'B', base: 'http://127.0.0.1:' + PB }], (hooks && hooks.slowMs) || 0);
  await page.goto('http://localhost:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput'), { timeout: 60000 });
  /* 同浏览器后续场景会带上的前场景的 localStorage 会话：已解锁就跳过登录 */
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
  let bannerSeen = false;
  if (hooks && hooks.expectBanner) {
    try {
      await page.waitForFunction(() => !!document.querySelector('#zfModSlowBanner'), { timeout: 8000 });
      bannerSeen = true;
    } catch (e) { }
  }
  await page.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 120000 });
  await wait(800); /* mod-project 在 ready 后执行，留一拍 */
  const s = await page.evaluate(() => {
    const ZB = window.ZF_B388 || null;
    return {
      ready: window.ZF_MOD.ready,
      modKeys: Object.keys(window.ZF_MOD.modules || {}).length,
      hasB384: !!(window.ZF_MOD.modules || {}).b384,
      degraded: ZB ? ZB.degraded : 'NO_ZB',
      probe: ZB && ZB.probe ? ZB.probe() : null,
      execOrder: window.__execOrder || [],
      nativeModTags: document.querySelectorAll('script[src^="app/mod-"]').length,
      nativeAppTag: !!document.querySelector('script[src="app/app.js"]'),
      projInline: !!document.querySelector('script[data-zf-mod="app/mod-project.js"]'),
      bannerNow: !!document.querySelector('#zfModSlowBanner')
    };
  });
  await page.close();
  return { s, jsErrs, consoleErrs, bannerSeen };
}

(async () => {
  /* ---- T0 源码锚（不进浏览器） ---- */
  ok('T0a index.html 引导器一行（boot-b388.js 替换 app.js 静态标签）',
    INDEX && INDEX.includes('<script src="app/boot-b388.js"></script>') && !INDEX.includes('<script src="app/app.js"></script>'));
  ok('T0b app.js 文本泵锚（ZF_B388/PRE.take/data-zf-mod + 原生路径保留）',
    APPJS && APPJS.includes('window.ZF_B388') && APPJS.includes('PRE.take') && APPJS.includes('data-zf-mod') && APPJS.includes("s.async = false;   /* 非 async：按插入顺序执行（下载并行、执行有序） */"));
  ok('T0c boot-b388.js 锚（清单/sha256/降级链/take）',
    BOOT && BOOT.includes('mod-manifest-b388.json') && BOOT.includes('sha256') && BOOT.includes('nativeAppJs') && BOOT.includes('ZB.take'));
  let maniOk = false, maniDetail = '';
  if (MANIFEST && MANIFEST.files) {
    const keys = Object.keys(MANIFEST.files);
    const bad = keys.filter(rel => {
      const d = read(path.join(DIST, rel));
      return !d || d.length !== MANIFEST.files[rel].s || sha(d) !== MANIFEST.files[rel].h;
    });
    maniOk = keys.length === 67 && bad.length === 0 && /^[0-9a-f]{40}$/.test(MANIFEST.commit || '');
    maniDetail = 'files=' + keys.length + ' bad=' + JSON.stringify(bad) + ' commit=' + MANIFEST.commit;
  } else maniDetail = 'manifest missing/unparseable';
  ok('T0d 清单 67 文件且与磁盘逐文件 sha256/尺寸一致（含 commit 戳）', maniOk, maniDetail);
  ok('T0e app.js mod-project 注入器 v2 锚（ready 后 take 内联 / 原生兜底）',
    APPJS && /ZF_MOD\.ready\) go\(\);/.test(APPJS) && APPJS.includes("PRE.take('app/mod-project.js'"));

  const browser = await puppeteer.launch({ executablePath: resolveChrome(), headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });

  /* ---- T1 多通道快乐路径 ---- */
  let r = await scenario(browser, 'T1');
  const p1 = r.s.probe || {};
  ok('T1a probe：未降级、67 文件全成、0 失败', r.s.degraded === false && p1.files === 67 && p1.done === 67 && p1.failed === 0, JSON.stringify({ degraded: r.s.degraded, probe: p1 }));
  ok('T1b 通道分布：app.js 独占 A（1）、模块+project 全走 B（66）——多通道真实生效',
    p1.laneOk && p1.laneOk.A === 1 && p1.laneOk.B === 66, JSON.stringify(p1.laneOk));
  const expectOrder = MANIFEST ? MANIFEST.mods : [];
  const gotMods = r.s.execOrder.filter(x => x !== 'app/mod-project.js');
  ok('T1c 执行序 == ZF_MOD_FILES 注册序（65 模块逐一比对）',
    JSON.stringify(gotMods) === JSON.stringify(expectOrder), 'got=' + gotMods.length + ' exp=' + expectOrder.length + ' firstDiff=' + gotMods.find((x, i) => x !== expectOrder[i]));
  ok('T1d 65 模块全挂载（ZF_MOD.modules 键数）', r.s.modKeys === 65, 'keys=' + r.s.modKeys);
  ok('T1e mod-project 经 ready 后内联执行', r.s.projInline === true);
  ok('T1f 零原生模块标签（未走回退路径）+ skew=false', r.s.nativeModTags === 0 && r.s.nativeAppTag === false && p1.skew === false, JSON.stringify({ nativeModTags: r.s.nativeModTags, nativeAppTag: r.s.nativeAppTag, skew: p1.skew }));
  ok('T1g 零 JS 异常（含 console error）', r.jsErrs.length === 0 && r.consoleErrs.length === 0, JSON.stringify(r.jsErrs.concat(r.consoleErrs).slice(0, 3)));

  /* ---- T2 整通道失败降级 ---- */
  r = await scenario(browser, 'T2', () => { ctl.failA = true; });
  const p2 = r.s.probe || {};
  ok('T2a A 通道全灭 → app.js 落 B：done=67、failed=0、ready', p2.done === 67 && p2.failed === 0 && r.s.ready === true, JSON.stringify(p2));
  ok('T2b 降级计数：fallbacks≥1 且 B 承担全部 67', p2.fallbacks >= 1 && p2.laneOk && p2.laneOk.B === 67 && !p2.laneOk.A, JSON.stringify({ fallbacks: p2.fallbacks, laneOk: p2.laneOk }));
  ok('T2c 65 模块全挂载 + 零 pageerror', r.s.modKeys === 65 && r.jsErrs.length === 0, 'keys=' + r.s.modKeys + ' errs=' + JSON.stringify(r.jsErrs.slice(0, 2)));

  /* ---- T3 sha256 失配拒执行（失败隔离） ---- */
  r = await scenario(browser, 'T3', () => { ctl.corrupt = { '/app/mod-b384.js': true }; });
  const p3 = r.s.probe || {};
  ok('T3a mod-b384 双通道同长污染 → 拒执行：failed=1、done=66', p3.failed === 1 && p3.done === 66, JSON.stringify(p3));
  ok('T3b b384 未注册、其余 64 模块挂载、ready 仍到（单模块全通道败不拖死整体）',
    r.s.hasB384 === false && r.s.modKeys === 64 && r.s.ready === true, JSON.stringify({ hasB384: r.s.hasB384, keys: r.s.modKeys, ready: r.s.ready }));
  ok('T3c 零 pageerror（console.error 属预期留痕）', r.jsErrs.length === 0, JSON.stringify(r.jsErrs.slice(0, 2)));

  /* ---- T4 清单 404 整体降级（与批388 前同语义） ---- */
  r = await scenario(browser, 'T4', () => { ctl.manifest404 = true; });
  ok('T4a degraded=manifest-fetch + 原生 app.js 标签', r.s.degraded === 'manifest-fetch' && r.s.nativeAppTag === true, JSON.stringify({ degraded: r.s.degraded, nativeAppTag: r.s.nativeAppTag }));
  ok('T4b 原生模块标签链（65 mod + mod-project = 66 枚）+ ready + 65 模块挂载', r.s.nativeModTags === 66 && r.s.ready === true && r.s.modKeys === 65, JSON.stringify({ nativeModTags: r.s.nativeModTags, keys: r.s.modKeys }));
  ok('T4c 零 pageerror', r.jsErrs.length === 0, JSON.stringify(r.jsErrs.slice(0, 2)));

  /* ---- T5 SLOW banner 机制保留（BUG-265/281 语义） ---- */
  /* 挂起 600ms：>SLOW_MS(100) 必触发横幅；且 67 文件 ÷ 浏览器单源 6 连接 ≈ 11 波 × 0.6s ≈ 6.6s
     < boot 单通道 12s 超时（ZF_B388_TIMEOUT_MS），恢复后全量成功（2500ms 会让后排队请求
     超 12s 被 abort 落失败——那是 T3 已覆盖的语义，非本用例目的） */
  r = await scenario(browser, 'T5', () => { ctl.holdModsMs = 600; }, { slowMs: 100, expectBanner: true });
  ok('T5a 通道挂起 600ms + SLOW_MS=100 → #zfModSlowBanner 出现', r.bannerSeen === true);
  ok('T5b 恢复后 ready 到、横幅自动撤', r.s.ready === true && r.s.bannerNow === false, JSON.stringify({ ready: r.s.ready, bannerNow: r.s.bannerNow }));
  ok('T5c 挂起恢复后 65 模块全挂载 + 零 pageerror', r.s.modKeys === 65 && r.jsErrs.length === 0, 'keys=' + r.s.modKeys);

  await browser.close();
  srv.close(); laneA.close(); laneB.close();
  console.log(fails === 0 ? 'SMOKE_B388_ALL_PASS' : 'SMOKE_B388_FAILS=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('SMOKE_B388_FATAL', e); try { process.exit(2); } catch (_) { } });
