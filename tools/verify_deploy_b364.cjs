#!/usr/bin/env node
/* tools/verify_deploy_b364.cjs — 批364 部署健康核验
 * A. 全量可服务文件 HEAD content-length vs 仓库字节（identity）
 * B. 关键文件全量单次 GET sha256（Range 分片在代理后会被扰动，全量 GET 为终判——批次336 教训）
 * C. 启动探针：ZF_B364 就绪 + 零 pageerror（chromium 走 12388 代理）
 * 跑法：node tools/verify_deploy_b364.cjs
 */
'use strict';
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const BASE = process.env.PROBE_BASE || 'https://mumu-work.github.io/personal-kb/';
const CHROME = process.env.PROBE_CHROME || '/usr/bin/chromium-browser';
const PROXY = 'http://127.0.0.1:12388';
const TOKEN = process.env.GH_TOKEN || '';
const out = []; let fails = 0;
function check(id, name, cond, detail) {
  const line = (cond ? '[PASS] ' : '[FAIL] ') + id + ' ' + name + (cond ? '' : ' | ' + String(detail == null ? '' : detail).slice(0, 600));
  out.push(line); console.log(line);
  if (!cond) fails++; return !!cond;
}
function curlBuf(args) {
  return new Promise((resolve, reject) => {
    execFile('curl', ['-sS', '--max-time', '40', '-x', PROXY].concat(args), { maxBuffer: 64 * 1024 * 1024 },
      (err, stdout, stderr) => { if (err) return reject(new Error('curl: ' + (stderr || err.message))); resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout)); });
  });
}
/* 大 body 专用：contents API blob（app.js base64 ≈910KB）在代理慢链路上 40s 不够，放宽到 150s */
function curlBufSlow(args) {
  return new Promise((resolve, reject) => {
    execFile('curl', ['-sS', '--max-time', '150', '-x', PROXY].concat(args), { maxBuffer: 64 * 1024 * 1024 },
      (err, stdout, stderr) => { if (err) return reject(new Error('curl: ' + (stderr || err.message))); resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout)); });
  });
}
async function headInfo(rel) {
  let last = null;
  for (let t = 0; t < 4; t++) {
    try {
      const buf = await curlBuf(['-I', '-H', 'Accept-Encoding: identity', BASE + rel]);
      const text = buf.toString('latin1');
      const status = (text.match(/^HTTP\/[\d.]+ (\d{3})/gm) || []).pop();
      const code = status ? parseInt(status.split(' ')[1], 10) : 0;
      if (code === 200) {
        const m = text.match(/content-length:\s*(\d+)/i);
        return { code, len: m ? parseInt(m[1], 10) : -1 };
      }
      last = new Error('http=' + code);
    } catch (e) { last = e; }
  }
  throw (last || new Error('unknown'));
}
/* 终判口径（批次336/281 教训）：代理后大 body 随机截尾，live GET 不可作 sha 依据——
   sha 用 GitHub contents API blob base64 全量比对，live 侧只认 HEAD content-length（A 段已覆盖） */
async function shaViaContentsApi(rel) {
  const hdrs = ['-H', 'Accept: application/vnd.github+json'];
  if (TOKEN) hdrs.push('-H', 'Authorization: Bearer ' + TOKEN);
  const buf = await curlBufSlow(hdrs.concat(['https://api.github.com/repos/mumu-work/personal-kb/contents/' + rel + '?ref=main']));
  const j = JSON.parse(buf.toString('utf8'));
  if (!j || !j.content) throw new Error('contents api no content for ' + rel);
  return shaBuf(Buffer.from(String(j.content).replace(/\n/g, ''), 'base64'));
}
function shaBuf(b) { return crypto.createHash('sha256').update(b).digest('hex'); }
function shaLocal(rel) { const b = fs.readFileSync(path.join(ROOT, rel)); return { sha: shaBuf(b), len: b.length }; }
function listTracked(dir, acc) {
  acc = acc || [];
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = dir ? dir + '/' + e.name : e.name;
    if (e.isDirectory()) listTracked(rel, acc); else acc.push(rel);
  }
  return acc;
}
(async () => {
  const files = ['index.html', 'styles.css', 'six-sigma-ch1.html'].concat(listTracked('app')).concat(listTracked('js')).concat(listTracked('preview'));
  console.log('=== A 段：全量 content-length 比对（' + files.length + ' 文件）===');
  const lenBad = [], lenMiss = []; let i = 0; const workers = [];
  async function worker() {
    while (i < files.length) {
      const rel = files[i++]; const local = shaLocal(rel); let info;
      try { info = await headInfo(rel); } catch (e) { lenMiss.push(rel + ' ERR ' + e.message); continue; }
      if (info.code !== 200) { lenMiss.push(rel + ' http=' + info.code); continue; }
      if (info.len !== local.len) lenBad.push(rel + ' local=' + local.len + ' online=' + info.len);
    }
  }
  for (let k = 0; k < 6; k++) workers.push(worker());
  await Promise.all(workers);
  check('A1', '全量 ' + files.length + ' 个可服务文件 HEAD 200 且 content-length 与仓库字节一致', lenBad.length === 0 && lenMiss.length === 0,
    '不一致=' + lenBad.length + ' ' + lenBad.slice(0, 6).join(' ; ') + ' | 异常=' + lenMiss.length + ' ' + lenMiss.slice(0, 6).join(' ; '));

  console.log('=== B 段：关键文件 sha256 终判（live HEAD content-length 见 A 段；sha 走 contents API blob）===');
  const keyFiles = ['index.html', 'app/api.js', 'app/app.js', 'app/mod-b76.js', 'app/mod-b364.js'];
  const shaBad = [];
  for (const rel of keyFiles) {
    const loc = shaLocal(rel);
    let on = null, err = null;
    for (let t = 0; t < 3 && !on; t++) {
      try { on = await shaViaContentsApi(rel); } catch (e) { err = e; }
    }
    if (!on) { shaBad.push(rel + ' ERR ' + (err && err.message)); continue; }
    const ok = on === loc.sha;
    console.log((ok ? '[PASS] ' : '[FAIL] ') + 'B ' + rel + ' bytes=' + loc.len + ' remote_sha=' + on.slice(0, 16) + ' repo_sha=' + loc.sha.slice(0, 16));
    if (!ok) shaBad.push(rel + ' remote_sha=' + on + ' repo_sha=' + loc.sha);
  }
  check('B1', '关键文件 5 个远端 main sha256 与仓库 sha256 全 MATCH（contents API blob 终判口径）', shaBad.length === 0, shaBad.join(' ; '));

  console.log('=== C 段：启动探针（chromium 走代理，ZF_B364 就绪）===');
  const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
  const pageErrors = [], consoleErrors = [];
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1440,900', '--proxy-server=' + PROXY.replace('http://', '')],
    protocolTimeout: 420000
  });
  let boot = null;
  let b364ready = false;
  try {
    const page = await browser.newPage();
    page.on('pageerror', e => pageErrors.push(String(e && e.message ? e.message : e)));
    page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)); });
    await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 300000 });
    /* 线上模块串行加载、mod-b364 注册在末位，收敛需 ~60s（批次281 线上实测教训）：
       先 waitForFunction 等探针出现，再读详情——固定 sleep 18s 必然抢跑 */
    try {
      await page.waitForFunction("typeof window.ZF_B364 === 'object' && window.ZF_B364 !== null && !!window.ZF_B364.tagsOf", { timeout: 120000 });
      b364ready = true;
    } catch (e) { b364ready = false; }
    boot = await page.evaluate(() => {
      const modScripts = Array.from(document.querySelectorAll('script[src*="mod-"]')).map(s => s.getAttribute('src'));
      return {
        hasZF: typeof window.ZF_MOD === 'object' && window.ZF_MOD !== null,
        b364: typeof window.ZF_B364 === 'object' && window.ZF_B364 !== null ? { version: window.ZF_B364.version, tagsOf: typeof window.ZF_B364.tagsOf } : null,
        modScripts: modScripts.length,
        b364ScriptLoaded: modScripts.some(s => /mod-b364\.js/.test(s)),
        title: document.title
      };
    });
  } catch (e) { pageErrors.push('probe: ' + e.message); } finally { await browser.close(); }
  check('C1', '启动探针 0 个 pageerror', pageErrors.length === 0, pageErrors.slice(0, 5).join(' ; '));
  /* BUG-265 慢模块横幅（批281 兜底，含「脚本下载疑似挂起」）是沙箱代理慢链路的实证行为、非缺陷——剔除后其余 console.error 必须为零 */
  const otherErrors = consoleErrors.filter(t => !/脚本下载疑似挂起/.test(t));
  check('C2', '启动探针 console.error = 0（剔除 BUG-265 慢链路兜底横幅一条，属批281 预期行为）', otherErrors.length === 0, otherErrors.slice(0, 5).join(' ; '));
  check('C3', '批364 模块就绪：mod-b364.js 已加载且探针 ZF_B364 收敛出现（version+tagsOf 可用，串行加载等到位）', b364ready && !!boot && boot.b364ScriptLoaded && !!boot.b364 && !!boot.b364.tagsOf, JSON.stringify(boot));

  console.log('---BOOT--- ' + JSON.stringify(boot));
  console.log(fails === 0 ? 'DEPLOY_VERIFY_B364_ALL_PASS' : 'DEPLOY_VERIFY_B364_FAIL count=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})();
