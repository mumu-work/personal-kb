#!/usr/bin/env node
/* tools/probe_b352_jump.cjs — 批352 BUG-293 明细清单跳转三分支复跑（资料 / 待确认 / 节点）
 *
 * 主探针 tools/live_probe_b352.cjs 的 CP3 只点了「关联节点」分支；本脚本补齐另外两条分支：
 *   ① 资料类条目 → 跳收件箱并点开对应资料条目
 *   ② 待确认类条目 → 跳待确认清单（或直接打开对应节点）
 *   ③ 节点类条目 → 跳知识页（复跑主探针结论）
 * 纪律：全程只读（不写库、不改数据）；仅登录 + 页面导航 + DOM 读数。
 * 环境变量：PROBE_BASE / PROBE_EMAIL / PROBE_PASSWORD / PROBE_CHROME / PROBE_PROXY
 */
'use strict';

const BASE = process.env.PROBE_BASE || 'https://mumu-work.github.io/personal-kb/';
const EMAIL = process.env.PROBE_EMAIL || '2033855837@qq.com';
const PASSWORD = process.env.PROBE_PASSWORD || 'mm2022';
const CHROME = process.env.PROBE_CHROME || '/usr/bin/chromium-browser';
const PROXY = process.env.PROBE_PROXY || 'http://127.0.0.1:12388';

let fails = 0;
function ok(id, name, cond, detail) {
  const line = (cond ? '[PASS] ' : '[FAIL] ') + id + ' ' + name +
    (cond ? '' : ' | ' + String(detail == null ? '' : detail).slice(0, 500));
  console.log(line); if (!cond) fails++;
}
function info(id, name, detail) {
  console.log('[INFO] ' + id + ' ' + name + ' | ' + String(detail == null ? '' : detail).slice(0, 500));
}
function loadPuppeteer() {
  for (const c of ['/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core', 'puppeteer-core', 'puppeteer']) {
    try { return require(c); } catch (e) { /* next */ }
  }
  throw new Error('puppeteer-core 不可用');
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function login(p) {
  await p.waitForFunction(() => !!(window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput')),
    { timeout: 300000 });
  await p.type('#lockEmailInput', EMAIL);
  await p.type('#lockPasswordInput', PASSWORD);
  await p.click('#unlockBtn');
  await p.waitForFunction(() => !document.body.classList.contains('zf-locked'), { timeout: 900000 });
  await p.waitForFunction(() => !!(window.ZF_MOD && window.ZF_MOD.ready === true), { timeout: 300000 });
  await sleep(2000);
}
async function navTo(p, route, pageId) {
  const r = await p.evaluate(rt => {
    try { window.ZF_UI.navigate(rt); return true; } catch (e) { return false; }
  }, route);
  if (!r) return false;
  try {
    await p.waitForFunction(id => {
      const el = document.querySelector(id);
      if (!el || !el.classList.contains('active')) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }, { timeout: 60000 }, pageId);
  } catch (e) { return false; }
  await sleep(900);
  return true;
}
async function waitFor(p, fn, timeout, label) {
  try {
    await p.waitForFunction(fn, { timeout: timeout, polling: 250 });
    return true;
  } catch (e) {
    info('WAIT', label || '条件未满足', 'timeout=' + timeout + 'ms');
    return false;
  }
}
/* 点某个 chip → 开明细 → 点第 1 条 → 读落地页 */
async function branch(p, key, label) {
  const chipOk = await p.evaluate(k => {
    const el = document.querySelector('#page-dashboard .coverage-strip [data-zf-b352-act="open"][data-zf-b352-key="' + k + '"]');
    if (!el) return false;
    el.click();
    return true;
  }, key);
  ok('J1-' + label, '计数 chip 存在并可点（key=' + key + '）', chipOk);
  const modalOk = await waitFor(p, () => !!document.querySelector('.zfmod-modal, [id="zfB352Detail"]'),
    15000, '明细弹层打开（key=' + key + '）');
  ok('J1-' + label, '点击计数打开明细清单', modalOk);
  const read = await p.evaluate(() => {
    const m = document.querySelector('.zfmod-modal, [id="zfB352Detail"]');
    const items = document.querySelectorAll('[data-zf-b352-act="jump"]');
    return {
      title: m ? String(m.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60) : null,
      items: items.length,
      firstText: items.length ? String(items[0].textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80) : null
    };
  });
  info('J1-' + label, '明细读数', JSON.stringify(read));
  ok('J1-' + label, '明细清单有条目', read.items > 0, JSON.stringify(read));
  if (!read.items) { await p.evaluate(() => { const x = document.querySelector('[data-zf-b352-act="close"]'); if (x) x.click(); }); return; }
  const before = await p.evaluate(() => Array.prototype.slice.call(document.querySelectorAll('.page.active')).map(e => e.id).join(','));
  await p.evaluate(() => { const it = document.querySelector('[data-zf-b352-act="jump"]'); if (it) it.click(); });
  await sleep(2500);
  const after = await p.evaluate(() => ({
    active: Array.prototype.slice.call(document.querySelectorAll('.page.active')).map(e => e.id).join(','),
    hash: location.hash,
    modalOpen: !!document.querySelector('.zfmod-backdrop'),
    matBtns: document.querySelectorAll('[data-zf-material-open]').length,
    toast: (function () {
      const t = document.querySelector('.toast, .zf-toast, [class*="toast"]');
      return t ? String(t.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120) : '';
    })()
  }));
  info('J1-' + label, '跳转读数', JSON.stringify({ before: before, after: after }));
  return after;
}

(async () => {
  const puppeteer = loadPuppeteer();
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process',
      '--proxy-server=' + PROXY, '--proxy-bypass-list=*.supabase.co'],
    protocolTimeout: 900000
  });
  const p = await browser.newPage();
  await p.setViewport({ width: 1440, height: 900 });
  const pageErrs = [];
  p.on('pageerror', e => pageErrs.push(String((e && e.message) || e)));

  try {
    console.log('== 批352 明细跳转三分支复跑 ' + new Date().toISOString() + ' 站点：' + BASE + ' ==');
    await p.goto(BASE + '?ts=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 300000 });
    await login(p);
    await navTo(p, 'dashboard', '#page-dashboard');
    await waitFor(p, () => !!document.querySelector('#page-dashboard .coverage-strip [data-zf-b352-act="open"]'),
      120000, '体检条带 chip 渲染');

    /* ① 节点类 */
    const nodeAfter = await branch(p, 'nodes', 'nodes');
    ok('J2-nodes', '节点类条目跳转知识页且关闭弹层',
      !!(nodeAfter && nodeAfter.active.indexOf('page-knowledge') >= 0 && !nodeAfter.modalOpen),
      JSON.stringify(nodeAfter));

    /* ② 资料类 */
    await navTo(p, 'dashboard', '#page-dashboard');
    await waitFor(p, () => !!document.querySelector('#page-dashboard .coverage-strip [data-zf-b352-act="open"][data-zf-b352-key="materials"]'),
      60000, '资料 chip 渲染');
    const matAfter = await branch(p, 'materials', 'materials');
    ok('J2-materials', '资料类条目跳到收件箱并关闭弹层',
      !!(matAfter && matAfter.active.indexOf('page-inbox') >= 0 && !matAfter.modalOpen),
      JSON.stringify(matAfter));
    ok('J2-materials', '资料类跳转未报「找不到对应条目」toast',
      !!(matAfter && matAfter.toast.indexOf('没有找到对应条目') < 0), JSON.stringify(matAfter));

    /* ③ 待确认类 */
    await navTo(p, 'dashboard', '#page-dashboard');
    await waitFor(p, () => !!document.querySelector('#page-dashboard .coverage-strip [data-zf-b352-act="open"][data-zf-b352-key="pending"]'),
      60000, '待确认 chip 渲染');
    const pendAfter = await branch(p, 'pending', 'pending');
    ok('J2-pending', '待确认类条目跳转（待确认页或节点页）且关闭弹层',
      !!(pendAfter && !pendAfter.modalOpen && (pendAfter.active.indexOf('page-pending') >= 0 || pendAfter.active.indexOf('page-knowledge') >= 0)),
      JSON.stringify(pendAfter));

    ok('PAGE', '全程零未捕获 JS 异常', pageErrs.length === 0, JSON.stringify(pageErrs.slice(0, 3)));
  } catch (e) {
    ok('PAGE', '探针执行无异常', false, String(e && e.stack || e));
  } finally {
    try { await browser.close(); } catch (e) { /* ignore */ }
  }
  console.log('== 批352 明细跳转三分支复跑结束：失败 ' + fails + ' 条 ==');
  process.exit(fails ? 1 : 0);
})();
