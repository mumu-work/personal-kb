#!/usr/bin/env node
/* [测什么] 登录/请求层超时兜底（18s ZF_TIMEOUT / 合成挂死 22s 内 lockError+busy 复位 / 慢 10s 504 不误触发 / 真实登录回归）
 * [只读吗] 只读，零写入（拦截只发生在页内 fetch 层；真实登录为既有账号正常会话）｜[什么时候跑] sb.js 超时/刷新、登录流程、请求层改动后
 * [失败看哪里] docs/QA_HANDBOOK.md §十二-1（专项脚本口径）；缺陷表 BUG-257
 *
 * tests/smoke/login_timeout_fallback_check.cjs — BUG-257（登录/请求层无超时兜底，平台抖动时静默卡死）专项冒烟
 *
 * 断言目标（批次265 修复口径）：
 *  1) 探针：window.SB.TIMEOUT_MS 存在且落在 15000~20000（可调常量 18s）；
 *  2) 合成挂死（拦截 /auth/v1/token 永不响应）：点「登录并进入」后 ≤22s 内
 *     #lockError 出现明确错误文案（「…重试」类，且绝不误报「邮箱或密码错误」）、
 *     #unlockBtn busy 态复位（disabled=false）、可再次点击重试；
 *  3) 慢响应不误触发（拦截 token 延迟 10s 回 504）：错误在 ~10s 出现（<18s 超时线），
 *     文案走 st>=500 分支「服务暂时不可用，请稍后重试」，busy 复位；
 *  4) 请求层直测（拦截 /rest/v1/rpc/* 永不响应）：SB.rpc 在 ~18s 以 code='ZF_TIMEOUT'、
 *     status=0、unconfirmed=true 拒出，文案只说「未收到服务响应」不暗示成败；
 *  5) 正常登录回归：不拦截真实登录进 dashboard。Supabase 抖动/沙箱出口受限时记
 *     [BLOCKED] 不计 FAIL（派单口径：真实登录不通如实记录，不死等）。
 *
 * 只读边界：拦截仅发生在页内 fetch 层，不写库；真实登录为既有账号正常会话。
 * 用法：node tests/smoke/login_timeout_fallback_check.cjs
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
const CHROME = require('./chrome_path.cjs').resolveChrome(); /* 批366：路径解析统一走 chrome_path.cjs（env SMOKE_CHROME → smoke.local.json → 系统候选 → puppeteer 自带） */

let fails = 0;
function check(mod, id, name, cond, detail) {
  const line = (cond ? '[PASS] ' : '[FAIL] ') + mod + '-' + id + ' ' + name +
    (cond ? '' : ' | ' + String(detail == null ? '' : detail).slice(0, 400));
  console.log(line);
  if (!cond) fails++;
  return !!cond;
}
function blocked(mod, id, name, detail) {
  console.log('[BLOCKED] ' + mod + '-' + id + ' ' + name + ' | ' + String(detail == null ? '' : detail).slice(0, 400));
}

(async () => {
  const puppeteer = loadPuppeteer();
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'],
    protocolTimeout: 300000
  });
  const p = await browser.newPage();
  await p.setViewport({ width: 1440, height: 900 });

  const pageErrs = [];
  p.on('pageerror', e => pageErrs.push(String((e && e.message) || e)));

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /* 请求拦截：初始放行；各场景用 setInterceptor 整换监听（hang=永不响应 / fast504=立即504 /
     slow1s504=延迟1s回504 / slow504=延迟10s回504 / pass=放行）。
     跨域合成响应必须带 CORS 头并放行 OPTIONS 预检，否则 fetch 拿到的是 TypeError 而非 504 状态。 */
  const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': '*'
  };
  const respond504 = (req) => {
    if (req.method() === 'OPTIONS') {
      req.respond({ status: 204, headers: CORS, body: '' }).catch(() => {});
      return;
    }
    req.respond({
      status: 504, contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ message: 'gateway timeout' })
    }).catch(() => {});
  };
  await p.setRequestInterception(true);
  const setInterceptor = (kind) => {
    p.removeAllListeners('request');
    p.on('request', req => {
      const u = req.url();
      const isToken = u.indexOf('/auth/v1/token') >= 0;
      const isRpc = u.indexOf('/rest/v1/rpc/') >= 0;
      const isAuth = u.indexOf('/auth/v1/') >= 0;
      if (kind === 'hang' && (isToken || isRpc)) return; /* 永不响应，模拟平台挂死 */
      if (kind === 'hangAll' && (isRpc || isAuth)) return;
      if (kind === 'fast504' && isToken) { respond504(req); return; }
      if (kind === 'slow1s504' && isToken) { setTimeout(() => respond504(req), 1000); return; }
      if (kind === 'slow504' && isToken) { setTimeout(() => respond504(req), 10000); return; }
      req.continue().catch(() => {});
    });
  };
  setInterceptor('pass');

  const lockErr = () => p.evaluate(() => {
    const n = document.querySelector('#lockError');
    return n ? String(n.textContent || '') : null;
  });
  const btnDisabled = () => p.evaluate(() => {
    const b = document.querySelector('#unlockBtn');
    return b ? !!b.disabled : null;
  });
  /* 轮询等待 lockError 非空，返回出现耗时（ms），超时返回 -1 */
  const waitErr = async (capMs) => {
    const t0 = Date.now();
    while (Date.now() - t0 < capMs) {
      const v = await lockErr();
      if (v) return Date.now() - t0;
      await sleep(200);
    }
    return -1;
  };
  const fillAndClick = async () => {
    await p.evaluate(() => {
      const n = document.querySelector('#lockError'); if (n) n.textContent = '';
      const e = document.querySelector('#lockEmailInput'); if (e) e.value = '';
      const w = document.querySelector('#lockPasswordInput'); if (w) w.value = '';
    });
    await p.type('#lockEmailInput', EMAIL);
    await p.type('#lockPasswordInput', PASSWORD);
    await p.click('#unlockBtn');
  };

  try {
    console.log('== BUG-257 专项冒烟开始 ' + new Date().toISOString() + ' 站点：' + BASE + ' ==');
    await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const ready = await p.waitForFunction(
      () => window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput'),
      { timeout: 90000 }
    ).then(() => true).catch(() => false);
    if (!ready) {
      check('B257', '0', '登录闸就绪（ZF_API/ZF_MOD/#lockEmailInput）', false, '90s 未就绪');
      throw new Error('abort');
    }
    check('B257', '0', '登录闸就绪（ZF_API/ZF_MOD/#lockEmailInput）', true);

    /* 1) 超时常量探针 */
    const tms = await p.evaluate(() => (window.SB && window.SB.TIMEOUT_MS) || 0);
    check('B257', '1', 'SB.TIMEOUT_MS 探针存在且落 15~20s', tms >= 15000 && tms <= 20000, 'TIMEOUT_MS=' + tms);

    /* 2) 合成挂死：token 请求永不响应 → ≤22s 明确报错 + busy 复位 */
    setInterceptor('hang');
    await fillAndClick();
    await sleep(300);
    const busyWhileHung = await btnDisabled();
    const dtHang = await waitErr(24000);
    check('B257', '2a', '挂死时请求进行中按钮为 busy 态', busyWhileHung === true, 'disabled=' + busyWhileHung);
    check('B257', '2b', '合成挂死 ≤22s 内 lockError 出现明确错误', dtHang > 0 && dtHang <= 22000, 'dt=' + dtHang + 'ms');
    const msgHang = (await lockErr()) || '';
    check('B257', '2c', '挂死文案为「…重试」类且不误报密码错误',
      /重试/.test(msgHang) && !/邮箱或密码错误/.test(msgHang), 'lockError=' + msgHang);
    check('B257', '2d', '挂死报错后 busy 态复位（按钮可点）', (await btnDisabled()) === false);

    /* 2e) 可重试：先切 token 延迟 1s 回 504（留出可观测的 busy 窗口）再点击，错误更新且 busy 再复位 */
    setInterceptor('slow1s504');
    await p.click('#unlockBtn');
    let busyRetry = false;
    for (let i = 0; i < 20 && !busyRetry; i++) { busyRetry = (await btnDisabled()) === true; if (!busyRetry) await sleep(50); }
    const dtRetry = await waitErr(10000);
    check('B257', '2e', '可重试：再次点击重新进入 busy', busyRetry === true, 'disabled=' + busyRetry);
    check('B257', '2f', '重试后请求落地、错误更新、busy 复位',
      dtRetry > 0 && (await btnDisabled()) === false, 'dt=' + dtRetry + 'ms disabled=' + (await btnDisabled()));

    /* 3) 慢响应不误触发：token 延迟 10s 回 504 → ~10s 出 st>=500 文案，不走超时分支 */
    setInterceptor('slow504');
    await fillAndClick();
    const dtSlow = await waitErr(20000);
    const msgSlow = (await lockErr()) || '';
    check('B257', '3a', '慢响应（10s）在超时线（18s）前出结果，不误触发超时', dtSlow >= 8000 && dtSlow <= 16000, 'dt=' + dtSlow + 'ms');
    check('B257', '3b', '慢响应 504 走「服务暂时不可用」分支且 busy 复位',
      /服务暂时不可用/.test(msgSlow) && (await btnDisabled()) === false, 'lockError=' + msgSlow + ' disabled=' + (await btnDisabled()));

    /* 4) 请求层直测：rpc 永不响应 → ~18s 以 ZF_TIMEOUT 拒出，文案不暗示成败 */
    setInterceptor('hangAll');
    const rpcProbe = await p.evaluate(async () => {
      const t0 = Date.now();
      try {
        await window.SB.rpc('fn_stats', {});
        return { ok: false, why: 'resolved', dt: Date.now() - t0 };
      } catch (e) {
        return {
          ok: true, dt: Date.now() - t0, code: e && e.code, status: e && e.status,
          unconfirmed: !!(e && e.unconfirmed), msg: String((e && e.message) || e)
        };
      }
    });
    check('B257', '4a', 'rpc 挂死 ~18s 以 ZF_TIMEOUT 拒出',
      rpcProbe.ok && rpcProbe.code === 'ZF_TIMEOUT' && rpcProbe.dt >= 15000 && rpcProbe.dt <= 24000,
      JSON.stringify(rpcProbe).slice(0, 300));
    check('B257', '4b', 'ZF_TIMEOUT 文案只说「未收到响应」不暗示成败',
      rpcProbe.ok && /未收到服务响应/.test(rpcProbe.msg) && !/已保存|已删除|成功/.test(rpcProbe.msg),
      'msg=' + rpcProbe.msg);

    /* 5) 正常登录回归（真实网络；不可达记 BLOCKED） */
    setInterceptor('pass');
    await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p.waitForFunction(
      () => window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput'),
      { timeout: 90000 }
    ).catch(() => {});
    await fillAndClick();
    const loggedIn = await p.waitForFunction(
      () => !document.body.classList.contains('zf-locked'),
      { timeout: 120000 }
    ).then(() => true).catch(() => false);
    if (loggedIn) {
      const dash = await p.waitForFunction(() => {
        const el = document.querySelector('#page-dashboard');
        return !!(el && el.classList.contains('active'));
      }, { timeout: 90000 }).then(() => true).catch(() => false);
      check('B257', '5', '正常登录回归：进入 dashboard', dash, dash ? '' : 'zf-locked 已解除但 dashboard 未激活');
    } else {
      const msg = (await lockErr()) || '(lockError 为空)';
      blocked('B257', '5', '正常登录回归', '真实登录 120s 未通（Supabase 抖动/沙箱出口受限），lockError=' + msg);
    }

    /* 6) 页内零未处理异常（AbortError/ZF_TIMEOUT 不得泄漏为 pageerror） */
    const leaked = pageErrs.filter(s => /AbortError|ZF_TIMEOUT|signal is aborted/i.test(s));
    check('B257', '6', '超时不产生未处理页级异常', leaked.length === 0, leaked.join(' | ').slice(0, 300));
  } catch (e) {
    if (String((e && e.message) || e) !== 'abort') {
      check('B257', 'X', '脚本异常中断', false, String((e && e.stack) || e).slice(0, 400));
    }
  } finally {
    await browser.close().catch(() => {});
  }

  console.log('== BUG-257 专项冒烟结束，FAIL=' + fails + ' ==');
  process.exit(fails ? 1 : 0);
})();
