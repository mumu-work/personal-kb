#!/usr/bin/env node
/* tools/live_selftest_b252.cjs — 批次258 线上三症状自测（真实站点 + 真实账号 + 真实坐标点击）
   步骤：登录 → 造一条「收件箱」调试夹具（自测专用文案）→ ③ 点「跳回出处」看落点是否给出目标信息
        → ①② 点「标记已确认」看 400ms 内总数是否下降、行是否落定、toast 是否如实 → 复核库内回到 3 条 block
        → 夹具由「确认」这一步自动清理（若中途失败则 fn_pending_delete 兜底清理）
   判据逐项打印 STEP 行；任一步失败 exit 1 并打印原因。SMOKE_CHROME 可注入 wrapper 绕代理。 */
'use strict';
const fs = require('fs');
function loadPuppeteer() {
  const c = ['/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core'];
  for (const x of c) { try { return require(x); } catch (e) { } }
  throw new Error('puppeteer-core 不可用');
}
const puppeteer = loadPuppeteer();
const SITE = 'https://mumu-work.github.io/personal-kb/';
const EMAIL = '2033855837@qq.com', PWD = 'mm2022';
const FIX_TEXT = 'B258自测夹具：待确认修复验证（确认后自动清理）';
const lines = []; let bad = 0; let cleanup = null;
const log = (k, okv, d) => { const s = (okv ? 'PASS ' : 'FAIL ') + k + (d !== undefined ? ' | ' + String(d).slice(0, 400) : ''); lines.push(s); console.log(s); if (!okv) bad++; };

(async () => {
  const b = await puppeteer.launch({ executablePath: process.env.SMOKE_CHROME || '/usr/bin/chromium-browser',
    headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'], protocolTimeout: 240000 });
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
  const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 140)));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  let fixtureId = '';

  async function clickReal(sel) {
    const info = await p.evaluate((s) => {
      const el = document.querySelector(s);
      if (!el) return { missing: true };
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      return { w: Math.round(r.width), h: Math.round(r.height), cx, cy,
        inView: cx > 0 && cy > 0 && cx < innerWidth && cy < innerHeight,
        hitSelf: !!(hit && (hit === el || el.contains(hit))), text: (el.textContent || '').trim().slice(0, 24) };
    }, sel);
    if (info.missing) return info;
    info.clickable = info.w > 0 && info.h > 0 && info.inView && info.hitSelf;
    if (info.clickable) await p.mouse.click(info.cx, info.cy);
    return info;
  }

  await p.evaluateOnNewDocument(() => {
    const of = window.fetch;
    window.fetch = function (input, init) {
      const u = typeof input === 'string' ? input : (input && input.url) || '';
      if (!/ikpksxfhngikgcnbqger\.supabase\.co/.test(u)) return of.apply(this, arguments);
      let n = 0;
      const go = () => new Promise((res, rej) => {
        n++;
        const ac = new AbortController();
        const t = setTimeout(() => ac.abort(), 15000);
        of(input, Object.assign({}, init || {}, { signal: ac.signal }))
          .then(r => { clearTimeout(t); res(r); })
          .catch(e => { clearTimeout(t); if (n < 5) setTimeout(() => go().then(res, rej), 500); else rej(e); });
      });
      return go();
    };
  });
  await p.evaluateOnNewDocument(() => {
    window.__toasts = [];
    document.addEventListener('DOMContentLoaded', () => {
      const c = document.getElementById('toastContainer');
      if (!c) return;
      const rec = () => Array.prototype.forEach.call(c.querySelectorAll('.toast span'), s => {
        if (!s.__zfLogged) { s.__zfLogged = 1; window.__toasts.push(String(s.textContent)); }
      });
      new MutationObserver(rec).observe(c, { childList: true, subtree: true, characterData: true });
    });
  });
  await p.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 300000 });
  try { await p.waitForFunction(() => window.ZF_B252 && typeof window.ZF_B252.probe === 'function', { timeout: 120000 }); } catch (e) { }
  log('S0 module-mounted', await p.evaluate(() => !!(window.ZF_B252 && window.ZF_B252.probe().mounted)));

  /* 登录：真实输入 + 真实坐标点 #unlockBtn */
  await p.waitForSelector('#lockEmailInput', { timeout: 200000 });
  await p.type('#lockEmailInput', EMAIL, { delay: 8 });
  await p.type('#lockPasswordInput', PWD, { delay: 8 });
  const cLogin = await clickReal('#unlockBtn');
  log('S1 login-click', !!cLogin.clickable, JSON.stringify(cLogin));
  const booted = await p.waitForFunction(() => {
    const A = window.ZF_API, D = window.ZF_MOD && window.ZF_MOD.api && window.ZF_MOD.api.D;
    return !document.body.classList.contains('zf-locked') && D && D.stats && Array.isArray(D.pending);
  }, { timeout: 300000 }).then(() => true).catch(() => false);
  const base = booted ? await p.evaluate(() => ({ pendingN: window.ZF_MOD.api.D.pending.length,
    nav: (document.getElementById('navPendingCount') || {}).textContent || null,
    ids: window.ZF_MOD.api.D.pending.map(x => x.sourceType) })) : null;
  log('S2 booted+data', booted, JSON.stringify(base));
  if (!booted) { await b.close(); process.exit(1); }

  /* 造夹具：一条收件箱待确认（自测专用文案；确认即清理） */
  /* 幂等前置：清掉历史中断遗留的自测夹具 */
  const orphans = await p.evaluate(async () => {
    try {
      const l = await window.ZF_API.pending();
      const out = [];
      for (const x of l) {
        if (JSON.stringify(x).indexOf('B258自测夹具') >= 0) {
          try { await window.ZF_API.deletePending(x.id, 'B258 自测孤儿兜底清理'); out.push(x.id); } catch (e) { }
        }
      }
      return out;
    } catch (e) { return ['ERR:' + ((e && e.message) || String(e))]; }
  });
  log('S3pre orphan-clean', true, JSON.stringify(orphans));

  const add = await p.evaluate(async (t) => {
    try { const r = await window.ZF_API.inboxAdd(t, '批次258 三症状自测，非真实内容'); return { ok: true, r: r }; }
    catch (e) { return { ok: false, err: (e && e.message) || String(e) }; }
  }, FIX_TEXT);
  fixtureId = String((add.r && (add.r.id || (add.r.item && add.r.item.id))) || '');
  log('S3 fixture-added', add.ok, JSON.stringify(add).slice(0, 260) + ' id=' + fixtureId);
  cleanup = async () => { if (!fixtureId) return; try { await p.evaluate(async (id) => { try { await window.ZF_API.deletePending(id, 'B258 自测中断兜底清理'); } catch (e) { } }, fixtureId); } catch (e) { } };
  await p.evaluate(() => window.ZF_MOD.api.refresh());
  await p.waitForFunction((t) => !!Array.prototype.find.call(document.querySelectorAll('#pendingFullList .full-list-item'),
    r => r.textContent.indexOf(t) >= 0), { timeout: 120000 }, FIX_TEXT).catch(() => { });
  await wait(300);
  const rows = await p.evaluate((t) => Array.prototype.filter.call(document.querySelectorAll('#pendingFullList .full-list-item'),
    r => r.textContent.indexOf(t) >= 0).map(r => ({ pid: r.getAttribute('data-zf-pending-id'), done: r.getAttribute('data-zfb252-done'),
      btn: (r.querySelector('[data-resolve-pending]') || {}).textContent, jump: !!r.querySelector('[data-jump-node][data-jump-pending]') })), FIX_TEXT);
  if (!fixtureId && rows[0]) fixtureId = rows[0].pid || '';
  log('S4 fixture-row', rows.length === 1, JSON.stringify(rows) + ' fixtureId=' + fixtureId);

  /* ③ 跳回出处：落点必须给出目标信息（收件箱行高亮 + 定位提示） */
  const rowSel = '#pendingFullList .full-list-item[data-zf-pending-id="' + fixtureId + '"]';
  await p.evaluate(() => { window.ZF_MOD.api.nav('pending'); });
  await wait(400);
  const before3 = await p.evaluate(() => (window.__toasts || []).length);
  const c3 = await clickReal(rowSel + ' [data-jump-node][data-jump-pending]');
  log('S5 jump-click', !!c3.clickable, JSON.stringify(c3));
  let hitRow = false, pb3 = null;
  for (let i = 0; i < 14; i++) {
    await wait(80);
    const r = await p.evaluate((pid) => {
      const btn = document.querySelector('#inboxView [data-resolve-pending="' + pid + '"]');
      const el = btn ? btn.closest('.inbox-item') : null;
      return { hit: !!el && el.classList.contains('zfb252-hit'), page: (document.querySelector('.page.active') || {}).id,
        toasts: (window.__toasts || []).slice(-4) };
    }, fixtureId);
    pb3 = await p.evaluate(() => { const z = window.ZF_B252.probe(); return { anchors: z.anchors, lastAnchor: z.lastAnchor, suppressed: z.suppressedToasts }; });
    if (r.hit) { hitRow = true; log('S6 jump-anchor', true, 'page=' + r.page + ' toasts=' + JSON.stringify(r.toasts) + ' anchors=' + pb3.anchors + ' ' + JSON.stringify(pb3.lastAnchor)); break; }
  }
  if (!hitRow) log('S6 jump-anchor', false, 'no .zfb252-hit in #inboxView; toasts=' + JSON.stringify(await p.evaluate(() => window.__toasts)) + ' anchors=' + (pb3 && pb3.anchors));

  /* ①② 标记已确认：400ms 内总数必须下降、行落定、toast 如实 */
  await p.evaluate(() => { window.ZF_MOD.api.nav('pending'); });
  await wait(400);
  const pre = await p.evaluate(() => ({ nav: (document.getElementById('navPendingCount') || {}).textContent,
    chipsAll: (document.querySelector('#pendingFilters .chip[data-pending-filter="all"]') || {}).textContent,
    n: window.ZF_MOD.api.D.pending.length }));
  const c4 = await clickReal(rowSel + ' [data-resolve-pending]');
  log('S7 confirm-click', !!c4.clickable, JSON.stringify(c4));
  let dropped = null;
  for (let i = 0; i < 24; i++) {
    await wait(50);
    const s = await p.evaluate((pid) => ({ nav: (document.getElementById('navPendingCount') || {}).textContent,
      chipsAll: (document.querySelector('#pendingFilters .chip[data-pending-filter="all"]') || {}).textContent,
      n: window.ZF_MOD.api.D.pending.length,
      still: window.ZF_MOD.api.D.pending.some(x => String(x.id) === String(pid)),
      toasts: (window.__toasts || []).slice(-4) }), fixtureId);
    if (i === 6) dropped = dropped || s;        /* 约 350ms 取样 */
    if (!s.still && s.n === pre.n - 1) { dropped = s; break; }
  }
  await wait(2500);
  const post = await p.evaluate((pid) => {
    const z = window.ZF_B252.probe();
    return { nav: (document.getElementById('navPendingCount') || {}).textContent,
      chipsAll: (document.querySelector('#pendingFilters .chip[data-pending-filter="all"]') || {}).textContent,
      n: window.ZF_MOD.api.D.pending.length, confirmed: z.confirmed, rewritten: z.rewrittenToasts,
      lastToast: z.lastToast, row: (() => { const r = document.querySelector('#pendingFullList .full-list-item[data-zf-pending-id="' + pid + '"]');
        return r ? { done: r.getAttribute('data-zfb252-done'), btn: (r.querySelector('[data-resolve-pending]') || {}).textContent } : null; })(),
      toasts: (window.__toasts || []).slice(-6) };
  }, fixtureId);
  log('S8 optimistic-drop-400ms', !!(dropped && dropped.n === pre.n - 1 && !dropped.still),
    'pre=' + JSON.stringify(pre) + ' at400ms=' + JSON.stringify(dropped));
  log('S9 settled-honest-toast', post.n === pre.n - 1 && post.toasts.some(t => /已确认该条/.test(t)) &&
    !post.toasts.some(t => /标记失败[:：]/.test(t)), 'post=' + JSON.stringify(post));

  /* 库内复核：回到基线 3 条 block，夹具已随确认清理 */
  const after = await p.evaluate(async () => {
    try { const r = await window.ZF_API.pending(); return { total: (r || []).length, types: (r || []).map(x => x.sourceType) }; }
    catch (e) { return { err: (e && e.message) || String(e) }; }
  });
  log('S10 db-after', after && after.total === 3 && after.types.every(t => t === 'block'), JSON.stringify(after));
  log('S11 zero-pageerror', errs.length === 0, errs.join(' || '));

  if (!post.n === pre.n - 1) { /* noop */ }
  await b.close();
  console.log(lines.join('\n'));
  console.log((bad ? 'LIVE_B252_FAIL ' + bad : 'LIVE_B252_PASS') + ' (' + lines.length + ' checks)');
  process.exit(bad ? 1 : 0);
})().catch(async e => { try { if (cleanup) { await cleanup(); console.log('CLEANUP orphan-removed'); } } catch (x) { } console.error('FATAL ' + (e && e.message)); console.log(lines.join('\n')); process.exit(1); });
