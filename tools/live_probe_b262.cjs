#!/usr/bin/env node
/* tools/live_probe_b262.cjs — 批次262 线上启动探针（免登录）：
 * 模块挂载（app.js + ZF_MOD 链 + mod-b262 → window.ZF_B262 探针就位）+ 零 JS 异常 */
'use strict';
function loadPuppeteer() {
  const candidates = ['/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core'];
  for (const c of candidates) { try { return require(c); } catch (e) {} }
  throw new Error('puppeteer-core 不可用');
}
const puppeteer = loadPuppeteer();
(async () => {
  const b = await puppeteer.launch({ executablePath: process.env.SMOKE_CHROME || '/usr/bin/chromium-browser',
    headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], protocolTimeout: 120000 });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e).slice(0, 120)));
  p.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text().slice(0, 120)); });
  await p.goto('https://mumu-work.github.io/personal-kb/', { waitUntil: 'domcontentloaded', timeout: 90000 });
  const st = await p.waitForFunction(() => {
    const zfb = window.ZF_B262;
    return window.ZF_API && window.ZF_MOD && zfb && typeof zfb.openDetail === 'function' && zfb.version;
  }, { timeout: 90000 }).then(() => true).catch(() => false);
  const info = st ? await p.evaluate(() => ({
    b262: window.ZF_B262.version,
    modCount: (window.ZF_MOD && window.ZF_MOD._state && Object.keys(window.ZF_MOD._state.mods || {}).length) || 'n/a',
    locked: document.body.classList.contains('zf-locked')
  })) : null;
  const domOk = await p.evaluate(() => !!document.querySelector('#zfExtRows') || !!document.querySelector('#zfExtDo') || document.body.innerHTML.includes('挂载')).catch(() => false);
  console.log('module-ready=' + st, info ? JSON.stringify(info) : '', 'mount-dom-trace=' + domOk, 'jsErrs=' + errs.length);
  errs.slice(0, 5).forEach(x => console.log('ERR: ' + x));
  process.exit(st && errs.length === 0 ? 0 : 1);
})().catch(e => { console.error('PROBE ERROR ' + e.message); process.exit(1); });
