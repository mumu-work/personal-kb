#!/usr/bin/env node
/* tools/dbg_b352_deliv.cjs — 批352 定点调试：项目详情产出物区为何不出现（只读）
   每 500ms 采样一次 ZF_M6.view() / ZF_M6X2.probe() / DOM 状态，直到 25s */
'use strict';
const BASE = process.env.PROBE_BASE || 'https://mumu-work.github.io/personal-kb/';
const EMAIL = '2033855837@qq.com';
const PASSWORD = 'mm2022';
const CHROME = '/usr/bin/chromium-browser';
const PROXY = 'http://127.0.0.1:12388';
const sleep = ms => new Promise(r => setTimeout(r, ms));
function loadPuppeteer() {
  for (const c of ['/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core', 'puppeteer-core', 'puppeteer']) {
    try { return require(c); } catch (e) { /* next */ }
  }
  throw new Error('puppeteer-core 不可用');
}
(async () => {
  const puppeteer = loadPuppeteer();
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process',
      '--proxy-server=' + PROXY, '--proxy-bypass-list=*.supabase.co'],
    protocolTimeout: 900000
  });
  const p = await browser.newPage();
  await p.setViewport({ width: 1440, height: 900 });
  const logs = [];
  p.on('console', m => { const t = m.text(); if (/mod-m6x|m6x|b352|Error|error/i.test(t)) logs.push('[' + m.type() + '] ' + t.slice(0, 200)); });
  p.on('pageerror', e => logs.push('[pageerror] ' + String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 300000 });
  await p.waitForFunction(() => !!(window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput')), { timeout: 300000 });
  await p.type('#lockEmailInput', EMAIL);
  await p.type('#lockPasswordInput', PASSWORD);
  await p.click('#unlockBtn');
  await p.waitForFunction(() => !document.body.classList.contains('zf-locked'), { timeout: 900000 });
  await p.waitForFunction(() => !!(window.ZF_MOD && window.ZF_MOD.ready === true), { timeout: 300000 });
  await sleep(2500);
  await p.evaluate(() => { try { window.ZF_UI.navigate('projects'); } catch (e) {} });
  await sleep(1500);
  /* 等项目行出现（最多 40s） */
  let rowOk = true;
  try {
    await p.waitForFunction(() => document.querySelectorAll('#page-projects .zf-m6-row[data-zf-m6-open]').length > 0, { timeout: 40000 });
  } catch (e) { rowOk = false; }
  const rowN = await p.evaluate(() => document.querySelectorAll('#page-projects .zf-m6-row[data-zf-m6-open]').length);
  console.log('项目行数 rowN=' + rowN + ' rowOk=' + rowOk);
  await p.evaluate(() => { const r = document.querySelector('#page-projects .zf-m6-row[data-zf-m6-open]'); if (r) r.click(); });
  for (let i = 0; i < 50; i++) {
    await sleep(500);
    const s = await p.evaluate(() => {
      const host = document.querySelector('#zfM6Detail');
      const secs = host ? Array.prototype.slice.call(host.querySelectorAll('.zf-m6-sec')) : [];
      const h3s = secs.map(x => { const h = x.querySelector('h3'); return h ? h.textContent.trim().slice(0, 24) : '(no h3)'; });
      let view = null; try { view = window.ZF_M6 && window.ZF_M6.view ? window.ZF_M6.view() : null; } catch (e) { view = 'ERR:' + e; }
      let probe = null; try { probe = window.ZF_M6X2 && window.ZF_M6X2.probe ? window.ZF_M6X2.probe() : null; } catch (e) { probe = 'ERR'; }
      let st = null; try { const s2 = window.ZF_M6X2 && window.ZF_M6X2._state; st = s2 ? { pid: s2.deliv && s2.deliv.pid, loading: s2.deliv && s2.deliv.loading, ver: s2.deliv && s2.deliv.ver, err: !!(s2.deliv && s2.deliv.err), items: s2.deliv && s2.deliv.items && s2.deliv.items.length } : null; } catch (e) {}
      return {
        hash: location.hash,
        view: view ? (view.kind + ':' + String(view.id || '').slice(0, 8)) : view,
        probe: probe,
        delivState: st,
        hostChildren: host ? host.children.length : -1,
        secCount: secs.length,
        h3s: h3s,
        dbSec: !!document.querySelector('#zfM6xDelivSecDb'),
        prevSec: !!document.querySelector('#zfM6xDelivSec'),
        pendingAttr: (function () { const e2 = document.querySelector('#zfM6xDelivSec'); return e2 ? e2.getAttribute('data-zf-m6x-state') : null; })(),
        dbText: (function () { const e2 = document.querySelector('#zfM6xDelivSecDb'); return e2 ? e2.textContent.replace(/\s+/g, ' ').trim().slice(0, 80) : null; })()
      };
    });
    console.log('t=' + ((i + 1) * 0.5).toFixed(1) + 's ' + JSON.stringify(s));
    if (s.dbSec) { console.log('>>> 已进入逐条追踪模式，停止采样'); break; }
  }
  console.log('--- 控制台/异常 ---');
  console.log(logs.slice(0, 30).join('\n'));
  await browser.close();
})().catch(e => { console.error('FATAL', e); process.exit(2); });
