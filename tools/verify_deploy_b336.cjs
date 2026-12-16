#!/usr/bin/env node
/* tools/verify_deploy_b336.cjs — 批327 部署健康核验（BUG-285 修复上线后）
 *
 * 三段：
 *   A. 全量可服务文件 HEAD content-length vs 仓库字节（Accept-Encoding: identity，避开压缩长度）
 *   B. 关键文件在线字节 sha256 vs 仓库字节 sha256（Range 分片 131072B 逐片拉取后拼接）
 *   C. 启动探针：真实加载站点，统计 pageerror / console error，并检查 ZF_MOD 宿主就绪
 *
 * 环境变量：PROBE_BASE / PROBE_CHROME
 * 跑法：node tools/verify_deploy_b336.cjs
 */
'use strict';
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const BASE = process.env.PROBE_BASE || 'https://mumu-work.github.io/personal-kb/';
const CHROME = process.env.PROBE_CHROME || '/usr/bin/chromium-browser';
const CHUNK = 131072;

const out = [];
let fails = 0;
function check(id, name, cond, detail) {
  const line = (cond ? '[PASS] ' : '[FAIL] ') + id + ' ' + name + (cond ? '' : ' | ' + String(detail == null ? '' : detail).slice(0, 600));
  out.push(line); console.log(line);
  if (!cond) fails++;
  return !!cond;
}
function curlBuf(args) {
  return new Promise((resolve, reject) => {
    execFile('curl', ['-sS', '--max-time', '30'].concat(args), { maxBuffer: 64 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) return reject(new Error('curl: ' + (stderr || err.message)));
        resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout));
      });
  });
}
async function headInfo(rel) {
  const buf = await curlBuf(['-I', '-H', 'Accept-Encoding: identity', BASE + rel]);
  const text = buf.toString('latin1');
  const status = (text.match(/^HTTP\/[\d.]+ (\d{3})/gm) || []).pop();
  const code = status ? parseInt(status.split(' ')[1], 10) : 0;
  const m = text.match(/content-length:\s*(\d+)/i);
  return { code, len: m ? parseInt(m[1], 10) : -1 };
}
async function shaOnline(rel, expectLen) {
  const h = crypto.createHash('sha256');
  let got = 0, chunks = 0;
  while (got < expectLen) {
    const end = Math.min(got + CHUNK, expectLen) - 1;
    const buf = await curlBuf(['-H', 'Accept-Encoding: identity', '-H', 'Range: bytes=' + got + '-' + end, BASE + rel]);
    if (!buf.length) break;
    h.update(buf); got += buf.length; chunks++;
  }
  return { sha: h.digest('hex'), got, chunks };
}
function shaLocal(rel) {
  const b = fs.readFileSync(path.join(ROOT, rel));
  return { sha: crypto.createHash('sha256').update(b).digest('hex'), len: b.length };
}

/* ---------- 文件清单：站点所有可服务静态文件 ---------- */
function listTracked(dir, acc) {
  acc = acc || [];
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = dir ? dir + '/' + e.name : e.name;
    if (e.isDirectory()) listTracked(rel, acc);
    else acc.push(rel);
  }
  return acc;
}

(async () => {
  const files = ['index.html', 'styles.css', 'six-sigma-ch1.html']
    .concat(listTracked('app'))
    .concat(listTracked('js'))
    .concat(listTracked('preview'));

  console.log('=== A 段：全量 content-length 比对（文件数 ' + files.length + '）===');
  const lenBad = [], lenMiss = [];
  let i = 0;
  const workers = [];
  async function worker() {
    while (i < files.length) {
      const rel = files[i++];
      const local = shaLocal(rel);
      let info;
      try { info = await headInfo(rel); } catch (e) { lenMiss.push(rel + ' ERR ' + e.message); continue; }
      if (info.code !== 200) { lenMiss.push(rel + ' http=' + info.code); continue; }
      if (info.len !== local.len) { lenBad.push(rel + ' local=' + local.len + ' online=' + info.len); }
    }
  }
  for (let k = 0; k < 8; k++) workers.push(worker());
  await Promise.all(workers);
  check('A1', '全量 ' + files.length + ' 个可服务文件 HEAD 200 且 content-length 与仓库字节一致',
    lenBad.length === 0 && lenMiss.length === 0,
    '不一致=' + lenBad.length + ' ' + lenBad.slice(0, 6).join(' ; ') + ' | 异常=' + lenMiss.length + ' ' + lenMiss.slice(0, 6).join(' ; '));

  console.log('=== B 段：关键文件在线 sha256 vs 仓库 sha256（Range 分片 ' + CHUNK + 'B）===');
  const keyFiles = ['index.html', 'styles.css', 'app/config.js', 'app/sb.js', 'app/parser.js', 'app/api.js', 'app/app.js', 'app/mod-core.js', 'app/mod-b302.js', 'app/mod-it15.js', 'app/mod-it17.js', 'app/mod-project.js'];
  const shaBad = [];
  for (const rel of keyFiles) {
    const loc = shaLocal(rel);
    let on;
    try { on = await shaOnline(rel, loc.len); } catch (e) { shaBad.push(rel + ' ERR ' + e.message); continue; }
    const okSha = on.sha === loc.sha && on.got === loc.len;
    console.log((okSha ? '[PASS] ' : '[FAIL] ') + 'B ' + rel + ' bytes=' + loc.len + ' chunks=' + on.chunks + ' online_sha=' + on.sha.slice(0, 16) + ' repo_sha=' + loc.sha.slice(0, 16));
    if (!okSha) shaBad.push(rel + ' online_sha=' + on.sha + ' repo_sha=' + loc.sha + ' got=' + on.got + '/' + loc.len);
  }
  check('B1', '关键文件 ' + keyFiles.length + ' 个在线 sha256 与仓库字节 sha256 全部 MATCH', shaBad.length === 0, shaBad.join(' ; '));

  console.log('=== C 段：启动探针（真实加载站点，统计 JS 异常）===');
  const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
  const pageErrors = [], consoleErrors = [];
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1440,900'],
    protocolTimeout: 180000
  });
  let boot = null;
  try {
    const page = await browser.newPage();
    page.on('pageerror', e => pageErrors.push(String(e && e.message ? e.message : e)));
    page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)); });
    page.on('requestfailed', r => { /* 资源请求失败不计 JS 异常 */ });
    await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await new Promise(r => setTimeout(r, 12000));
    boot = await page.evaluate(() => ({
      hasZF: typeof window.ZF_MOD === 'object' && window.ZF_MOD !== null,
      apiFns: window.ZF_MOD && window.ZF_MOD.api ? Object.keys(window.ZF_MOD.api).length : 0,
      routes: document.querySelectorAll('[data-route]').length,
      scripts: Array.from(document.querySelectorAll('script[src]')).map(s => s.getAttribute('src')),
      title: document.title
    }));
  } catch (e) {
    pageErrors.push('probe: ' + e.message);
  } finally {
    await browser.close();
  }
  check('C1', '启动探针 0 个 pageerror（未捕获 JS 异常）', pageErrors.length === 0, pageErrors.slice(0, 5).join(' ; '));
  check('C2', '启动探针 console.error 数 = 0', consoleErrors.length === 0, consoleErrors.slice(0, 5).join(' ; '));
  check('C3', '宿主就绪：ZF_MOD 存在且 api 暴露 ≥ 8 个方法、页面存在可路由入口', !!boot && boot.hasZF && boot.apiFns >= 8 && boot.routes > 0, JSON.stringify(boot));

  console.log('---BOOT--- ' + JSON.stringify(boot));
  console.log(fails === 0 ? 'DEPLOY_VERIFY_B336_ALL_PASS' : 'DEPLOY_VERIFY_B336_FAIL count=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})();
