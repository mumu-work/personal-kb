#!/usr/bin/env node
/* tools/live_check_b377.cjs — 批377 BUG-306 线上全链自测（真库 · 只读零造数）
 * 验证：登录态打开私有 HTML 素材（六西格玛·第一章 / six-sigma-ch1.html）经新渲染通道
 *   签名 → 同页 fetch 字节 → Blob(text/html) → blob: 同源 URL 新标签渲染真实页面。
 * 检查点：
 *   L0  平台事实复核：签名 URL 响应 content-type=text/plain + nosniff + CSP sandbox + ACAO:*
 *       （BUG-306 根因，curl 直连取证；同时取真值字节数 1,390,728B 供 L3 对账）
 *   L1  本地伺服【修复后工作树】+ 真 Supabase 后端，登录 + ZF_MOD.ready
 *   L2  ZF_B368.openBuiltin() → 新标签 blob: 同源 URL 渲染出真实页面
 *       （title=「六西格玛（红书）1-9章 · 8岁都能听懂的学习营」非空 + h1 结构元素在位）
 *   L3  字节一致：ZF_B368.lastBlob().bytes === 1,390,728 === Node 侧 curl 签名真值
 *   L4  未登录侧零回退：独立 browser context 不登录 → openBuiltin() 返回 false、零新标签、零异常
 *   L5  主链全程零 JS 异常
 * 环境变量：PROBE_PORT / PROBE_EMAIL / PROBE_PASSWORD / PROBE_CHROME / PROBE_PROXY
 * 跑法：node tools/live_check_b377.cjs（仓库根为被测产物，须为修复后工作树）
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PROBE_PORT) || 0; /* 0=随机端口（9931 等常被占用，不硬编码） */
const EMAIL = process.env.PROBE_EMAIL || '2033855837@qq.com';
const PASSWORD = process.env.PROBE_PASSWORD || 'mm2022';
const CHROME = process.env.PROBE_CHROME || '/usr/bin/chromium-browser';
const PROXY = process.env.PROBE_PROXY || 'http://127.0.0.1:12388';
const SUPA = 'https://ikpksxfhngikgcnbqger.supabase.co';
const ANON = 'sb_publishable_kYNu03t2Wl3QfAlh4YBLdA__MzyJ8u3';
const PRIV_PATH = 'six-sigma-ch1.html';
const EXPECT_TITLE = '六西格玛（红书）1-9章 · 8岁都能听懂的学习营';

const out = [];
let fails = 0;
function ok(id, name, cond, detail) {
  const line = (cond ? '[PASS] ' : '[FAIL] ') + id + ' ' + name +
    (cond ? '' : ' | ' + String(detail == null ? '' : detail).slice(0, 600));
  out.push(line);
  console.log(line);
  if (!cond) fails++;
  return !!cond;
}
function info(s) { console.log('   ' + s); }

let TOKEN = null;
function curl(args, binary) {
  return new Promise((resolve, reject) => {
    execFile('curl', ['-sS', '--noproxy', '*', '--max-time', '60'].concat(args),
      { maxBuffer: 16 * 1024 * 1024, encoding: binary ? 'buffer' : 'utf8' }, (err, stdout, stderr) => {
        if (err) return reject(new Error('curl: ' + (stderr || err.message)));
        resolve(stdout);
      });
  });
}
async function grant() {
  const body = await curl(['-X', 'POST', SUPA + '/auth/v1/token?grant_type=password',
    '-H', 'apikey: ' + ANON, '-H', 'Content-Type: application/json',
    '-d', JSON.stringify({ email: EMAIL, password: PASSWORD })]);
  const j = JSON.parse(body);
  if (!j.access_token) throw new Error('auth 失败: ' + String(body).slice(0, 200));
  TOKEN = j.access_token;
}

function loadPuppeteer() {
  const candidates = [
    '/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core',
    '/opt/fnm/node-versions/v22.22.0/installation/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core',
    'puppeteer-core', 'puppeteer'
  ];
  for (const c of candidates) { try { return require(c); } catch (e) {} }
  throw new Error('puppeteer-core 不可用');
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.md': 'text/plain; charset=utf-8' };
function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((rq, rs) => {
      let rel = decodeURIComponent((rq.url || '/').split('?')[0]);
      if (rel === '/') rel = '/index.html';
      const fp = path.join(ROOT, rel.replace(/^\/+/, ''));
      if (!fp.startsWith(ROOT) || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) {
        rs.writeHead(404); rs.end('nf'); return;
      }
      rs.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' });
      fs.createReadStream(fp).pipe(rs);
    });
    srv.listen(PORT, '127.0.0.1', () => resolve(srv));
  });
}

/* 等 blob: 新标签并回读渲染证据 */
async function blobTabInfo(browser, known, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < (timeoutMs || 30000)) {
    const ts = browser.targets().filter(t => t.type() === 'page' && known.indexOf(t) < 0 && t.url().indexOf('blob:') === 0);
    if (ts.length) {
      try {
        const pg = await ts[ts.length - 1].page();
        if (pg) {
          await pg.waitForFunction(() => document && document.title && document.title.length > 0, { timeout: 20000 }).catch(() => {});
          const infoObj = await pg.evaluate(() => ({
            url: location.href,
            title: document.title,
            h1Count: document.querySelectorAll('h1').length,
            h1First: (document.querySelector('h1') || {}).textContent || null,
            bodyBytes: (document.documentElement.outerHTML || '').length
          }));
          return infoObj;
        }
      } catch (e) { return { error: String(e) }; }
    }
    await new Promise(r => setTimeout(r, 250));
  }
  return null;
}

(async () => {
  console.log('== live_check_b377 ' + new Date().toISOString() + ' ==');
  await grant();

  /* ---------- L0 平台事实复核 + 真值字节数（curl 直连，与浏览器无关） ---------- */
  const signRes = await curl(['-X', 'POST', SUPA + '/storage/v1/object/sign/kb-materials/' + PRIV_PATH,
    '-H', 'apikey: ' + ANON, '-H', 'Authorization: Bearer ' + TOKEN,
    '-H', 'Content-Type: application/json', '-d', JSON.stringify({ expiresIn: 300 })]);
  const signedURL = JSON.parse(signRes).signedURL;
  ok('L0-SIGN', 'REST 签名受理（signedURL 在位，鉴权口径不变）', !!signedURL, String(signRes).slice(0, 200));
  const hdr = await curl(['-sS', '-D', '-', '-o', '/dev/null', SUPA + '/storage/v1' + signedURL]);
  ok('L0-PLAIN', '平台事实：签名 URL 响应 content-type=text/plain + nosniff + CSP sandbox（BUG-306 根因复核）',
    /content-type:\s*text\/plain/i.test(hdr) && /x-content-type-options:\s*nosniff/i.test(hdr) && /content-security-policy:[^\n]*sandbox/i.test(hdr),
    hdr.slice(0, 500));
  ok('L0-CORS', '平台事实：响应带 access-control-allow-origin:*（同页 fetch 字节通道可行前提）',
    /access-control-allow-origin:\s*\*/i.test(hdr), hdr.slice(0, 500));
  const trueBytes = await curl([SUPA + '/storage/v1' + signedURL], true);
  const TRUE_N = trueBytes.length;
  ok('L0-BYTES', '真值字节数 === 1,390,728B（QA 记录口径复核）', TRUE_N === 1390728, 'actual=' + TRUE_N);

  /* ---------- L1 本地伺服修复后工作树 + 真后端登录 ---------- */
  const srv = await serve();
  const port = srv.address().port;
  const BASE = 'http://127.0.0.1:' + port + '/';
  info('本地伺服修复后工作树：' + BASE + '（后端=真 Supabase）');

  const puppeteer = loadPuppeteer();
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new', protocolTimeout: 600000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process', '--disable-gpu',
      '--proxy-server=' + PROXY, '--proxy-bypass-list=*.supabase.co;127.0.0.1;localhost']
  });
  const p = await browser.newPage();
  await p.setViewport({ width: 1440, height: 900 });
  const jsErrs = [];
  p.on('pageerror', e => jsErrs.push(String((e && e.message) || e)));
  const wf = (fn, timeout, ...rest) => p.waitForFunction.apply(p, [fn, { timeout: timeout }].concat(rest)).then(() => true).catch(() => false);

  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const gate = await wf(() => !!(window.ZF_API && document.querySelector('#lockEmailInput')), 120000);
  if (gate) {
    const locked = await p.evaluate(() => document.body.classList.contains('zf-locked'));
    if (locked) {
      await p.evaluate(() => { document.querySelector('#lockEmailInput').value = ''; });
      await p.type('#lockEmailInput', EMAIL);
      await p.type('#lockPasswordInput', PASSWORD);
      await p.click('#unlockBtn');
    }
  }
  const unlocked = await wf(() => !document.body.classList.contains('zf-locked'), 300000);
  const ready = unlocked && await wf(() =>
    !!(window.ZF_MOD && window.ZF_MOD.ready === true && window.ZF_MOD.api &&
      window.ZF_MOD.api.D && Array.isArray(window.ZF_MOD.api.D.modules) &&
      window.ZF_B368 && typeof window.ZF_B368.openBuiltin === 'function'), 300000);
  ok('L1-READY', '登录 + ZF_MOD.ready + ZF_B368.openBuiltin 探针就绪（修复后工作树 × 真后端）', ready);
  if (!ready) { await browser.close(); srv.close(); console.log('ABORT 未就绪'); process.exit(2); }

  /* ---------- L2/L3 登录态 openBuiltin → blob: 渲染 + 字节对账 ---------- */
  const known0 = browser.targets();
  await p.evaluate(() => window.ZF_B368.openBuiltin());
  const tab = await blobTabInfo(browser, known0, 60000);
  ok('L2-BLOB', '新标签以 blob: 同源 URL 打开（不再直接导航签名地址）',
    !!tab && typeof tab.url === 'string' && tab.url.indexOf('blob:') === 0 && tab.url.indexOf('blob:' + BASE.replace(/\/$/, '')) === 0,
    'tab=' + JSON.stringify(tab && { url: tab.url }));
  ok('L2-RENDER', 'blob 页渲染出真实页面（title 非空=「' + EXPECT_TITLE + '」+ h1 结构元素在位）',
    !!tab && tab.title === EXPECT_TITLE && tab.h1Count >= 1 && !!tab.h1First && tab.h1First.indexOf('六西格玛') >= 0,
    'tab=' + JSON.stringify(tab));
  const lastBlob = await p.evaluate(() => (window.ZF_B368 && typeof window.ZF_B368.lastBlob === 'function') ? window.ZF_B368.lastBlob() : null).catch(() => null);
  ok('L3-BYTES', '字节一致：lastBlob.bytes === 真值 ' + TRUE_N + 'B（path=' + PRIV_PATH + '）',
    !!lastBlob && lastBlob.path === PRIV_PATH && lastBlob.bytes === TRUE_N && lastBlob.bytes === 1390728,
    JSON.stringify(lastBlob));

  /* ---------- L4 未登录侧零回退（独立浏览器实例，不登录） ----------
   * --single-process 下多 browser context 会断 CDP（实测），故独立起第二个实例 */
  const browser2 = await puppeteer.launch({
    executablePath: CHROME, headless: 'new', protocolTimeout: 600000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process', '--disable-gpu',
      '--proxy-server=' + PROXY, '--proxy-bypass-list=*.supabase.co;127.0.0.1;localhost']
  });
  const p2 = await browser2.newPage();
  const jsErrs2 = [];
  p2.on('pageerror', e => jsErrs2.push(String((e && e.message) || e)));
  await p2.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const anonReady = await p2.waitForFunction(() =>
    !!(window.ZF_B368 && typeof window.ZF_B368.openBuiltin === 'function'), { timeout: 300000 }).then(() => true).catch(() => false);
  const knownA = browser2.targets();
  const anonRet = anonReady ? await p2.evaluate(() => window.ZF_B368.openBuiltin()) : 'PROBE_NOT_READY';
  await new Promise(r => setTimeout(r, 3000));
  const anonNewTabs = browser2.targets().filter(t => t.type() === 'page' && knownA.indexOf(t) < 0);
  ok('L4-ANON', '未登录侧零回退：openBuiltin() 返回 false + 零新标签（签名零调用、未降级直连）',
    anonReady === true && anonRet === false && anonNewTabs.length === 0,
    JSON.stringify({ anonReady: anonReady, ret: anonRet, newTabs: anonNewTabs.length }));
  ok('L4-ANONERR', '未登录侧零 JS 异常', jsErrs2.length === 0, JSON.stringify(jsErrs2.slice(0, 3)));
  await browser2.close().catch(() => {});

  /* ---------- L5 主链零 JS 异常 ---------- */
  ok('L5-NOERR', '登录侧主链全程零 JS 异常', jsErrs.length === 0, JSON.stringify(jsErrs.slice(0, 3)));

  await browser.close();
  srv.close();
  console.log(fails === 0 ? 'LIVE_CHECK_B377_PASS' : 'LIVE_CHECK_B377_FAILS=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
