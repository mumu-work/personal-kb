#!/usr/bin/env node
/* tools/probe_b352_cp6.cjs — 批352 CP6 单独复跑（防回归：全局搜索命中跳转）
 *
 * 用途：批352 主探针 tools/live_probe_b352.cjs 的 CP6（搜索命中行可点并跳转）若因会话中途
 *      掉线回到锁屏页（active=page-lock）而假红，用本脚本「重新登录 + 只跑 CP6」复跑取证。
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
    console.log('== 批352 CP6 单独复跑 ' + new Date().toISOString() + ' 站点：' + BASE + ' ==');
    await p.goto(BASE + '?ts=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 300000 });
    await login(p);

    const navOk = await navTo(p, 'search', '#page-search');
    ok('CP6a', '搜索页可导航且可见', navOk);
    const locked = await p.evaluate(() => document.body.classList.contains('zf-locked'));
    ok('CP6a', '登录态有效（未回落锁屏）', !locked);

    await p.evaluate(() => {
      const inp = document.querySelector('#mainSearchInput');
      if (!inp) return;
      inp.focus(); inp.value = '一'; inp.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const rendered = await waitFor(p, () => document.querySelectorAll('#searchResults .search-result:not([data-zf-tpl])').length > 0,
      60000, 'CP6 搜索结果渲染');
    ok('CP6a', '搜索结果已渲染', rendered);

    const jumpRes = await p.evaluate(() => {
      const rows = document.querySelectorAll('#searchResults .search-result:not([data-zf-tpl])');
      if (!rows.length) return { n: 0 };
      const before = Array.prototype.slice.call(document.querySelectorAll('.page.active')).map(e => e.id).join(',');
      const text = String(rows[0].textContent || '').trim().slice(0, 80);
      rows[0].click();
      return { n: rows.length, before: before, text: text };
    });
    await sleep(3000);
    const after = await p.evaluate(() => ({
      active: Array.prototype.slice.call(document.querySelectorAll('.page.active')).map(e => e.id).join(','),
      hash: location.hash,
      locked: document.body.classList.contains('zf-locked'),
      nodeBlocks: document.querySelectorAll('#page-knowledge .node-block, #page-knowledge [data-node-id]').length
    }));
    info('CP6a', '搜索命中跳转读数', JSON.stringify({ jumpRes, after }));
    ok('CP6a', '搜索命中行可点击并跳转（BUG-253/295 域未回退）',
      jumpRes.n > 0 && after.active !== 'page-search' && !after.locked,
      'after=' + JSON.stringify(after));

    /* 面试问答命中行文案复验（BUG-295 直接证据） */
    const ivRes = await p.evaluate(async () => {
      try {
        const r = await window.ZF_API.ivSearch('a');
        const items = (r && Array.isArray(r.items)) ? r.items : [];
        let term = '';
        for (const it of items) {
          const t = String(it.question || it.title || '');
          if (t.length >= 2) { term = t.slice(0, 6); break; }
        }
        return { total: items.length, term: term };
      } catch (e) { return { total: -1, term: '', err: String(e && e.message || e) }; }
    });
    if (ivRes.term) {
      await navTo(p, 'search', '#page-search');
      await p.evaluate(t => {
        const inp = document.querySelector('#mainSearchInput');
        if (!inp) return;
        inp.focus(); inp.value = t; inp.dispatchEvent(new Event('input', { bubbles: true }));
      }, ivRes.term);
      await waitFor(p, () => document.querySelectorAll('#searchResults .search-result:not([data-zf-tpl])').length > 0,
        60000, 'CP6 面试检索结果渲染');
      const ivPaths = await p.evaluate(() => Array.prototype.slice
        .call(document.querySelectorAll('#searchResults .search-result:not([data-zf-tpl])'))
        .map(e => String(e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200)));
      const ivHit = ivPaths.filter(t => t.indexOf('面试问答') >= 0);
      info('CP6b', '面试问答命中行文案', JSON.stringify(ivHit.slice(0, 3)));
      ok('CP6b', '面试问答命中行「前往：问题详情」且无「前往：搜索结果」',
        ivHit.length > 0 && ivHit.every(t => t.indexOf('前往：问题详情') >= 0 && t.indexOf('前往：搜索结果') < 0),
        JSON.stringify(ivHit.slice(0, 3)));
    } else {
      info('CP6b', '面试检索词', '未取到可用面试检索词，跳过');
    }

    ok('PAGE', '全程零未捕获 JS 异常', pageErrs.length === 0, JSON.stringify(pageErrs.slice(0, 3)));
  } catch (e) {
    ok('PAGE', '探针执行无异常', false, String(e && e.stack || e));
  } finally {
    try { await browser.close(); } catch (e) { /* ignore */ }
  }
  console.log('== 批352 CP6 单独复跑结束：失败 ' + fails + ' 条 ==');
  process.exit(fails ? 1 : 0);
})();
