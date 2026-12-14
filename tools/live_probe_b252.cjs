#!/usr/bin/env node
/* tools/live_probe_b252.cjs — 批次258 线上启动探针（免登录）：
 * 模块链到 b252（window.ZF_B252 探针就位、resolve/toast 双包装已生效）+ 零 JS 异常。
 * 用法：node tools/live_probe_b252.cjs   （SMOKE_CHROME 可注入 wrapper 绕代理）
 * 判据：module-ready=true 且 jsErrs=0 才 exit 0。 */
'use strict';
function loadPuppeteer() {
  const candidates = ['/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core'];
  for (const c of candidates) { try { return require(c); } catch (e) { } }
  throw new Error('puppeteer-core 不可用');
}
const puppeteer = loadPuppeteer();
(async () => {
  const b = await puppeteer.launch({ executablePath: process.env.SMOKE_CHROME || '/usr/bin/chromium-browser',
    headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'], protocolTimeout: 120000 });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e).slice(0, 140)));
  p.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text().slice(0, 140)); });
  await p.goto('https://mumu-work.github.io/personal-kb/', { waitUntil: 'domcontentloaded', timeout: 120000 });
  const st = await p.waitForFunction(() => {
    const z = window.ZF_B252;
    return window.ZF_API && window.ZF_MOD && window.ZF_MOD.ready === true && z && typeof z.probe === 'function';
  }, { timeout: 120000 }).then(() => true).catch(() => false);
  const info = st ? await p.evaluate(() => { const z = window.ZF_B252.probe(); return {
    version: z.version, mounted: z.mounted, resolveWrapped: z.resolveWrapped, toastWrapped: z.toastWrapped,
    pendingN: z.pendingN, locked: document.body.classList.contains('zf-locked'),
    modsLoaded: Object.keys((window.ZF_MOD && window.ZF_MOD.modules) || {}).length }; }) : null;
  const modListed = await p.evaluate(() => Array.prototype.indexOf.call(
    Array.from(document.querySelectorAll('script[src]')).map(s => s.getAttribute('src')), 'app/mod-b252.js') >= 0).catch(() => false);
  console.log('module-ready=' + st, info ? JSON.stringify(info) : '', 'mod-script-listed=' + modListed, 'jsErrs=' + errs.length);
  errs.slice(0, 5).forEach(x => console.log('ERR: ' + x));
  await b.close();
  process.exit(st && errs.length === 0 ? 0 : 1);
})().catch(e => { console.error('PROBE ERROR ' + e.message); process.exit(1); });
