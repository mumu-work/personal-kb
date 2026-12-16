#!/usr/bin/env node
/* [测什么] M5「保存进度快照」按钮复位（三入口共用处理器 / 成功·连点·失败·超时四分支复位 / 落库后 toast 版本号对账）
 * [只读吗] 写入，真实写 1 条快照（2)~5) 桩化 window.ZF_API.createVersion 零写入，仅 6) 真写 1 条）｜[什么时候跑] 保存快照按钮、zoSaveSnapshot/snapBusySet 复位逻辑改动后（写入型，已移至 tests/interactive/，不进只读冒烟门禁）
 * [失败看哪里] docs/QA_HANDBOOK.md §十二-3（怎么读输出）、§十四-5（加载期/写后口径）；缺陷表 BUG-242（含 BUG-218 打标回退条目）
 *
 * tests/interactive/snapshot_save_button_check.cjs — BUG-242（M5 快照「保存进度快照」按钮首次保存后卡死 disabled+aria-busy）专项冒烟
 *
 * 断言的修复口径（批次244）：
 *  1) 入口盘点：三个 [data-save-snapshot]（#page-module / #page-knowledge / #page-snapshots）共用
 *     app.js zoSaveSnapshot；旧实现复位 q('[data-save-snapshot]') 只命中文档序第一个（模块页），
 *     点另外两颗后永不复位 —— 本用例先固化这条空间前提，再逐颗验收复位；
 *  2) 成功分支：点击任一入口后 ≤0.5s 内三颗按钮同时 disabled+aria-busy（busy 面统一），
 *     落库后 ≤6s 内三颗全部复位（disabled=false、aria-busy 移除、title 清空）；
 *  3) 连点受理：复位后 zoBusy 已释放，第二次点击仍进处理器（桩计数 +1），不被静默吞掉；
 *  4) 失败分支：写入 reject → 按钮复位 + toast 明示「保存失败…按钮已恢复，可重试」；
 *  5) 超时分支：写入永不 settle → ≤SNAP_WRITE_TIMEOUT+5s 后按钮复位 + toast 明示超时与刷新路径；
 *  6) 真实链路：唯一一次真实写入（快照页按钮）→ toast 含「已落库（版本 …）」、按钮复位、
 *     D.versions 首条 id 与 toast 版本号一致（落库 + 重绘同源）；
 *  7) 收尾无残留：三颗按钮全部可用、全页无 aria-busy，运行期零 pageerror / 零 console error。
 *
 * 写入边界：2)~5) 把 window.ZF_API.createVersion 临时替换为桩（零写入，结束前还原），
 *           只有 6) 真写 1 条快照（换来端到端证据；QA 既有副作用数据 76eeda59 等不动）。
 * 用法：node tests/interactive/snapshot_save_button_check.cjs
 * 环境变量：SMOKE_BASE / SMOKE_EMAIL / SMOKE_PASSWORD / SMOKE_CHROME（默认同 smoke.cjs）
 */
'use strict';

function loadPuppeteer() {
  const candidates = [
    '/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core',
    'puppeteer-core',
    'puppeteer'
  ];
  for (const c of candidates) { try { return require(c); } catch (e) { /* next */ } }
  throw new Error('puppeteer-core 不可用：请确认运行环境已安装');
}

const BASE = process.env.SMOKE_BASE || 'https://mumu-work.github.io/personal-kb/';
const EMAIL = process.env.SMOKE_EMAIL || '2033855837@qq.com';
const PASSWORD = process.env.SMOKE_PASSWORD || 'mm2022';
const CHROME = process.env.SMOKE_CHROME || '/usr/bin/chromium-browser';

const out = [];
let fails = 0;
function check(mod, id, name, cond, detail) {
  const line = (cond ? '[PASS] ' : '[FAIL] ') + mod + '-' + id + ' ' + name +
    (cond ? '' : ' | ' + String(detail == null ? '' : detail).slice(0, 400));
  out.push(line);
  console.log(line);
  if (!cond) fails++;
  return !!cond;
}

(async () => {
  const puppeteer = loadPuppeteer();
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    defaultViewport: { width: 1280, height: 900 }
  });
  const p = await browser.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  p.on('pageerror', e => pageErrors.push(String(e && e.message || e)));
  p.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)); });
  /* 资源级 4xx/5xx 不算 JS 异常：单独记 URL，用于交付评论里说明「非本批引入的既有噪音」 */
  const http4xx = [];
  p.on('response', r => {
    const st = r.status();
    if (st >= 400) http4xx.push(st + ' ' + r.url().replace(/[?&](apikey|access_token)=[^&]*/g, '$1=***').slice(0, 160));
  });

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const wf = async (fn, timeout, arg) => { try { await p.waitForFunction(fn, { timeout }, arg); return true; } catch (e) { return false; } };

  /* 三个入口的按钮态快照 */
  const btnState = () => p.evaluate(() => Array.prototype.map.call(document.querySelectorAll('[data-save-snapshot]'), b => ({
    page: (b.closest('.page') || {}).id || '(无)',
    text: (b.textContent || '').replace(/\s+/g, '').trim(),
    disabled: !!b.disabled,
    busy: b.getAttribute('aria-busy'),
    title: b.getAttribute('title')
  })));
  const allBusy = st => st.length === 3 && st.every(x => x.disabled && x.busy === 'true');
  const allIdle = st => st.length === 3 && st.every(x => !x.disabled && x.busy == null);

  const clickPage = pageId => p.evaluate(pid => {
    const b = document.querySelector('#' + pid + ' [data-save-snapshot]');
    if (!b) return { ok: false };
    b.click();
    return { ok: true, disabled: b.disabled, busy: b.getAttribute('aria-busy'), title: b.getAttribute('title') };
  }, pageId);

  /* 桩化写入：mode = 'ok' | 'reject' | 'hang' */
  const stubWrite = mode => p.evaluate(m => {
    if (!window.__b242orig) window.__b242orig = window.ZF_API.createVersion;
    window.__stubCalls = 0;
    const s = function () {
      window.__stubCalls += 1;
      if (m === 'reject') return Promise.reject(new Error('模拟写入失败'));
      if (m === 'hang') return new Promise(function () {});
      /* 成功桩延迟 1200ms 结算：写流程的 busy 面需要可观测窗口（真实写入耗时百毫秒级，
         若桩即时 resolve，抓取时已复位，无法验证「三颗同时进入 busy」） */
      return new Promise(function (res) { setTimeout(function () { res({ id: 'stub00000b242', ok: true }); }, 1200); });
    };
    s.__zfb103 = 1;                      /* 让 b103 wrapCreateVersion 跳过再包装 */
    window.ZF_API.createVersion = s;
  }, mode);
  const restoreWrite = () => p.evaluate(() => {
    if (window.__b242orig) window.ZF_API.createVersion = window.__b242orig;
  });
  const stubCalls = () => p.evaluate(() => window.__stubCalls || 0);

  /* 等 toast 文案命中（toast 2.9s 自动移除，故短间隔轮询） */
  const waitToast = async (re, timeout) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const txt = await p.evaluate(() => {
        const host = document.querySelector('#toastContainer');
        return host ? host.textContent || '' : '';
      });
      if (re.test(txt)) return txt.replace(/\s+/g, ' ').slice(0, 200);
      await sleep(120);
    }
    return null;
  };
  const clearToasts = () => p.evaluate(() => { const h = document.querySelector('#toastContainer'); if (h) h.innerHTML = ''; });

  try {
    console.log('== personal-kb BUG-242 专项冒烟 ' + new Date().toISOString() + ' 站点：' + BASE + ' ==');
    await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 300000 });
    const gate = await wf(() => !!(window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput')), 240000);
    check('B242', 0, '登录门控就绪', gate, 'app 脚本未就绪');
    if (gate) {
      await p.type('#lockEmailInput', EMAIL);
      await p.type('#lockPasswordInput', PASSWORD);
      await p.click('#unlockBtn');
    }
    let unlocked = gate ? await wf(() => !document.body.classList.contains('zf-locked'), 900000) : false;
    if (gate && !unlocked) unlocked = await wf(() => !document.body.classList.contains('zf-locked'), 300000);
    const ready = unlocked ? await wf(() =>
      !!(window.ZF_MOD && window.ZF_MOD.ready === true && window.ZF_MOD.api && window.ZF_MOD.api.D), 240000) : false;
    check('B242', 0.1, '登录解锁并全库就绪（ZF_MOD.ready）', unlocked && ready, 'unlocked=' + unlocked + ' ready=' + ready);

    /* ---------- 1. 入口盘点：三个按钮、文档序第一个是模块页 ---------- */
    await p.evaluate(() => { location.hash = '#snapshots'; });
    await wf(() => { const pg = document.querySelector('#page-snapshots'); return !!(pg && pg.classList.contains('active')); }, 90000);
    await sleep(800);
    const inv = await btnState();
    const order = inv.map(x => x.page).join('|');
    const firstIsModule = inv.length > 0 && inv[0].page === 'page-module';
    check('B242', 1, '快照入口三处齐备且文档序第一个在模块页（旧复位只命中它）',
      inv.length === 3 && inv[1].page === 'page-knowledge' && inv[2].page === 'page-snapshots' && firstIsModule,
      'order=' + order + ' firstIsModule=' + firstIsModule);

    /* ---------- 2. 成功分支：快照页按钮 → 全量 busy → 全量复位 ---------- */
    await stubWrite('ok');
    await clearToasts();
    const c1 = await clickPage('page-snapshots');
    const st1 = await btnState();
    check('B242', 2, '点击快照页按钮后三颗入口同时进入 busy 态（disabled+aria-busy+title）',
      c1.ok && allBusy(st1) && st1.every(x => /正在保存/.test(x.title || '')), JSON.stringify(st1));
    const reset1 = await wf(() => {
      const bs = Array.prototype.slice.call(document.querySelectorAll('[data-save-snapshot]'));
      return bs.length === 3 && bs.every(b => !b.disabled && !b.hasAttribute('aria-busy') && !b.hasAttribute('title'));
    }, 6000);
    check('B242', 3, '落库后 ≤6s 三颗入口全部复位（BUG-242 主症状消除）', reset1, JSON.stringify(await btnState()));

    /* ---------- 3. 连点受理：复位后 zoBusy 已释放 ---------- */
    await clickPage('page-snapshots');
    await sleep(200);
    const calls2 = await stubCalls();
    const reset2 = await wf(() => {
      const b = document.querySelector('#page-snapshots [data-save-snapshot]');
      return !!(b && !b.disabled && !b.hasAttribute('aria-busy'));
    }, 6000);
    check('B242', 4, '复位后第二次点击仍进处理器（不被 zoBusy 静默吞掉）', calls2 === 2 && reset2, 'calls=' + calls2 + ' reset=' + reset2);

    /* 红控用：B242_STOP_AFTER=4 时到此收工（修复前代码应在此判红，且不触发真实写入） */
    if (process.env.B242_STOP_AFTER && Number(process.env.B242_STOP_AFTER) <= 4) {
      await restoreWrite();
      throw new Error('B242_STOP_AFTER=' + process.env.B242_STOP_AFTER + ' 提前收工（红控用）');
    }

    /* ---------- 4. 节点页 / 模块页两颗入口同样复位（防「只修一处」） ---------- */
    await clickPage('page-knowledge');
    await sleep(200);
    const st4 = await btnState();
    const reset4 = await wf(() => {
      const b = document.querySelector('#page-knowledge [data-save-snapshot]');
      return !!(b && !b.disabled && !b.hasAttribute('aria-busy'));
    }, 6000);
    check('B242', 5, '节点页「存快照」按钮 busy→复位（第二个入口不再漏复位）',
      allBusy(st4) && reset4 && (await stubCalls()) === 3, JSON.stringify(st4) + ' calls=' + (await stubCalls()));

    await clickPage('page-module');
    await sleep(200);
    const reset5 = await wf(() => {
      const b = document.querySelector('#page-module [data-save-snapshot]');
      return !!(b && !b.disabled && !b.hasAttribute('aria-busy'));
    }, 6000);
    check('B242', 6, '模块页「存快照」按钮 busy→复位（三个入口全覆盖）',
      reset5 && (await stubCalls()) === 4, 'calls=' + (await stubCalls()));

    /* ---------- 5. 失败分支：reject → 复位 + 可见原因与重试路径 ---------- */
    await stubWrite('reject');
    await clearToasts();
    await clickPage('page-snapshots');
    const failToast = await waitToast(/快照保存失败.*按钮已恢复/, 8000);
    const reset6 = await wf(() => {
      const b = document.querySelector('#page-snapshots [data-save-snapshot]');
      return !!(b && !b.disabled && !b.hasAttribute('aria-busy'));
    }, 6000);
    check('B242', 7, '写入失败分支：按钮复位且 toast 给出原因与重试路径', !!failToast && reset6,
      'toast=' + failToast + ' reset=' + reset6);

    /* ---------- 6. 超时分支：永不 settle → 30s 兜底复位 + 明示刷新路径 ---------- */
    await stubWrite('hang');
    await clearToasts();
    const t0 = Date.now();
    await clickPage('page-snapshots');
    const st7 = await btnState();
    const hangToast = await waitToast(/快照保存超时.*刷新/, 40000);
    const reset7 = await wf(() => {
      const b = document.querySelector('#page-snapshots [data-save-snapshot]');
      return !!(b && !b.disabled && !b.hasAttribute('aria-busy'));
    }, 5000);
    const elapsed = Math.round((Date.now() - t0) / 1000);
    check('B242', 8, '写入挂起分支：≤35s 超时兜底复位并明示「可能已落库，请刷新」',
      allBusy(st7) && !!hangToast && reset7 && elapsed <= 35,
      'elapsed=' + elapsed + 's toast=' + hangToast + ' reset=' + reset7);

    /* ---------- 7. 真实链路：唯一一次真实写入 ---------- */
    await restoreWrite();
    await clearToasts();
    const before = await p.evaluate(() => (window.ZF_MOD.api.D.versions || []).length);
    const clickReal = await clickPage('page-snapshots');
    const okToast = await waitToast(/进度快照已落库/, 120000);
    const verOnToast = (okToast || '').match(/版本\s*([0-9a-f]{8})/);
    const reset8 = await wf(() => {
      const b = document.querySelector('#page-snapshots [data-save-snapshot]');
      return !!(b && !b.disabled && !b.hasAttribute('aria-busy'));
    }, 10000);
    const after = await (async () => {
      /* 复位先于 loadAll/重绘发生（修复实现的 finish 在写成功即复位），D.versions 首条要等重绘完成再读，
         最多等 20s；读到 toast 版本号即通过 */
      const vid = verOnToast ? verOnToast[1] : null;
      if (vid) {
        await wf(v => {
          const first = ((window.ZF_MOD.api.D.versions || [])[0] || {}).id || '';
          return String(first).slice(0, 8) === v;
        }, 20000, vid);
      }
      return p.evaluate(() => {
        const D = window.ZF_MOD.api.D;
        const first = (D.versions || [])[0] || {};
        return { n: (D.versions || []).length, firstId: first.id || null, firstCreated: first.created_at || null };
      });
    })();
    const idMatch = !!(verOnToast && after.firstId && String(after.firstId).slice(0, 8) === verOnToast[1]);
    check('B242', 9, '真实保存：toast 报版本号、按钮复位、D.versions 首条即新版本（落库与重绘同源）',
      clickReal.ok && !!okToast && reset8 && idMatch && after.n >= before,
      'toast=' + okToast + ' reset=' + reset8 + ' firstId=' + after.firstId + ' n=' + before + '->' + after.n);

    /* ---------- 8. 收尾无残留 ---------- */
    await sleep(600);
    const finalSt = await btnState();
    const anyBusyPage = await p.evaluate(() => document.querySelectorAll('[aria-busy="true"]').length);
    const clean = allIdle(finalSt) && anyBusyPage === 0;
    check('B242', 10, '收尾：三颗入口全部可用、全页零 aria-busy「true」', clean,
      JSON.stringify(finalSt) + ' ariaBusyPage=' + anyBusyPage);
    /* console 里的 "Failed to load resource" 是浏览器对 HTTP 4xx/5xx 的记账，不是 JS 异常；
       真 JS 异常看 pageerror 与非资源类 console error。资源 4xx 的 URL 一并打出来，供交付说明。 */
    const resConsoleErr = consoleErrors.filter(x => /Failed to load resource/i.test(x));
    const jsConsoleErr = consoleErrors.filter(x => !/Failed to load resource/i.test(x));
    check('B242', 11, '运行期零 JS 异常（pageerror = 0 且无非资源类 console error）',
      pageErrors.length === 0 && jsConsoleErr.length === 0,
      'pageerror=' + JSON.stringify(pageErrors.slice(0, 3)) +
      ' jsConsoleError=' + JSON.stringify(jsConsoleErr.slice(0, 3)) +
      ' | 资源4xx=' + resConsoleErr.length + ' 条：' + JSON.stringify(http4xx.slice(0, 6)));
    console.log('  [INFO] 资源级 4xx/5xx 请求（非 JS 异常，' + http4xx.length + ' 条）：' + JSON.stringify(http4xx.slice(0, 8)));

    await p.evaluate(() => { location.hash = '#dashboard'; }).catch(() => {});
  } catch (e) {
    check('B242', 'E', '脚本执行未抛出异常', false, (e && e.stack) || e);
  } finally {
    console.log('---- 汇总：' + (out.length - fails) + '/' + out.length + ' 通过，' + fails + ' 失败 ----');
    await browser.close();
    process.exit(fails ? 1 : 0);
  }
})();
