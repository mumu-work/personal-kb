#!/usr/bin/env node
/* [测什么] M5 快照窗口墓碑回填（p_limit = n+1+tombstoned 放大系数 / 窗口回满 50 / 缺 SQL #35 与 401 降级）
 * [只读吗] 只读，零写入（4)~6) 仅临时替换页内 window.SB.rpc 仿真，结束前还原）｜[什么时候跑] 快照删除、墓碑、窗口回填或 fn_version_retention_get 相关改动后
 * [失败看哪里] docs/QA_HANDBOOK.md §十二-1、§十四-4（tombstones 计入 p_limit 的失败判据）；缺陷表 BUG-241
 *
 * tests/smoke/snapshot_window_tombstone_check.cjs — BUG-241（M5 快照窗口被墓碑占位）专项冒烟（零配置、只读）
 *
 * 断言的修复口径（批次242）：api.js versions() 按 fn_version_retention_get 的 tombstoned 动态放大
 * p_limit（n+1+tombstones）后本地 slice(0,n)，替代批235 的固定 n+1。
 *  1) 放大系数正确：versions(null,50) 实际请求 p_limit = 50 + 1 + tombstoned；
 *  2) 旧函数态（先取行再剔墓碑）窗口回满 50 条（此前恒为 N-墓碑数，产库 47）；
 *  3) 快照页实显卡片 = chips「全部」= 50，且 #zfB103Win 文案与实显条数一致（不再「最近 50 条」却显 47）；
 *  4) SQL #43 新函数态（先剔墓碑再 limit）仿真：回 min(p_limit,active) 时仍截成 50，放大不过冲；
 *  5) 未删除场景（tombstoned=0，旧函数回 p_limit-1）仿真：仍回 50，不回归 BUG-239；
 *  6) 缺 SQL #35 / 401（retention 取不到）仿真：不抛错，退回 BUG-239 的 n+1 兜底（旧函数态 47 条），
 *     且绝不越过 n 条。
 *
 * 只读边界：不点保存/删除/清理，不写库；4)/5)/6) 只临时替换页内 window.SB.rpc（脚本结束前还原，
 * 页面随后关闭），不落任何数据。真实取数断言（1~3）不拦截、不改写响应。
 * 用法：node tests/smoke/snapshot_window_tombstone_check.cjs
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
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'],
    protocolTimeout: 900000
  });
  const p = await browser.newPage();
  await p.setViewport({ width: 1440, height: 900 });
  const pageErrs = [];
  p.on('pageerror', e => pageErrs.push(String((e && e.message) || e)));

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const wf = async (fn, timeout, arg) => {
    try { await p.waitForFunction(fn, { timeout: timeout }, arg); return true; } catch (e) { return false; }
  };

  try {
    console.log('== BUG-241 专项冒烟 ' + new Date().toISOString() + ' 站点：' + BASE + ' ==');
    await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 300000 });
    const gate = await wf(() =>
      !!(window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput')), 240000);
    check('BUG241', 0, '登录门控就绪', gate, 'app 240s 内未就绪');
    if (gate) {
      await p.type('#lockEmailInput', EMAIL);
      await p.type('#lockPasswordInput', PASSWORD);
      await p.click('#unlockBtn');
    }
    const unlocked = gate ? await wf(() => !document.body.classList.contains('zf-locked'), 900000) : false;
    check('BUG241', 1, '登录解锁', unlocked, 'zf-locked 未解除');
    /* 模块注入期不带单点采样：限定等待，避免把注入竞态误判为缺陷（BUG-239 批235 同口径） */
    check('BUG241', 2, 'ZF_MOD 就绪', await wf(() => !!(window.ZF_MOD && window.ZF_MOD.ready === true), 90000), 'ZF_MOD 90s 内未就绪');

    /* 进入快照页 */
    try {
      await p.waitForSelector('.nav-item[data-route="snapshots"]', { visible: true, timeout: 20000 });
      await p.click('.nav-item[data-route="snapshots"]');
    } catch (e) { /* 下方断言暴露 */ }
    const snapUp = await wf(s => {
      const el = document.querySelector(s);
      return !!(el && el.classList.contains('active'));
    }, 90000, '#page-snapshots');
    check('BUG241', 3, '快照页激活（#page-snapshots）', snapUp);
    await p.waitForFunction(() => !!(window.ZF_B103 && window.ZF_B103.state), { timeout: 60000 }).catch(() => {});
    await sleep(1500);

    /* 库内墓碑基线：fn_version_retention_get 的 tombstoned（本批放大系数唯一来源） */
    const ret = await p.evaluate(async () => {
      try { return await window.ZF_MOD.api.API.call('fn_version_retention_get', {}); }
      catch (e) { return { err: String((e && e.message) || e), status: e && e.status, code: e && e.code }; }
    });
    const tomb = (ret && Number(ret.tombstoned)) || 0;
    check('BUG241', 4, '墓碑计数可读（fn_version_retention_get.tombstoned）',
      !!(ret && !ret.err && Number(ret.tombstoned) >= 0), JSON.stringify(ret));

    /* 1) 放大系数：versions(null,50) 实际请求 p_limit = 50+1+tombstoned，且回满 50 */
    const r1 = await p.evaluate(async () => {
      const SB = window.SB, api = window.ZF_MOD.api.API;
      const orig = SB.rpc, seen = [];
      SB.rpc = function (fn, args) {
        if (fn === 'fn_version_list') seen.push(args && args.p_limit);
        return orig.apply(SB, arguments);
      };
      try {
        const rows = await api.versions(null, 50);
        return {
          n: Array.isArray(rows) ? rows.length : -1,
          p: seen,
          firstAt: rows && rows.length ? rows[0].created_at : null,
          lastAt: rows && rows.length ? rows[rows.length - 1].created_at : null,
          desc: !!(rows && rows.length > 1 && rows[0].created_at >= rows[rows.length - 1].created_at)
        };
      } catch (e) { return { err: String((e && e.message) || e) }; }
      finally { SB.rpc = orig; }
    });
    check('BUG241', 5, 'p_limit 按墓碑动态放大（= 50+1+tombstoned）',
      !r1.err && r1.p && r1.p[0] === 50 + 1 + tomb, JSON.stringify({ req: r1, tomb: tomb }));
    check('BUG241', 6, '旧函数态（先取行再剔墓碑）窗口回满 50 条',
      !r1.err && r1.n === 50 && r1.desc, JSON.stringify(r1));

    /* 2) 界面：实显卡片 = chips 全部 = 50，口径提示与实显条数一致 */
    const ui = await p.evaluate(() => {
      const bar = document.querySelector('#zfB103Bar');
      const chips = {};
      if (bar) {
        Array.prototype.slice.call(bar.querySelectorAll('.zfB103-chip')).forEach(c => {
          const k = c.getAttribute('data-kind');
          const m = String(c.textContent || '').trim().match(/(\d+)\s*$/);
          chips[k === '' ? 'all' : k] = m ? Number(m[1]) : null;
        });
      }
      const win = document.querySelector('#zfB103Win');
      const cards = Array.prototype.slice.call(document.querySelectorAll('#snapshotList .snapshot-card'))
        .filter(c => !c.hasAttribute('data-zf-tpl'));
      return {
        chips: chips,
        hint: win ? String(win.textContent || '').trim() : null,
        cards: cards.length,
        dVersions: (window.ZF_MOD.api.D && window.ZF_MOD.api.D.versions || []).length
      };
    });
    const sum = (ui.chips.manual || 0) + (ui.chips.auto || 0) + (ui.chips.mile || 0) + (ui.chips.other || 0);
    check('BUG241', 7, '快照页实显 50 张卡（D.versions 亦 50）',
      ui.cards === 50 && ui.dVersions === 50 && ui.chips.all === 50, JSON.stringify(ui));
    check('BUG241', 8, 'chips 对账（全部 = 手动+自动+里程碑+其他 = 实显卡片数）',
      ui.chips.all === sum && ui.cards === sum, JSON.stringify(ui.chips));
    /* 口径提示：窗口满 50 时必须是「最近 50 条」口径，且不出现与实显不符的「共 47 条」 */
    check('BUG241', 9, '口径提示与实显一致（含「最近 50 条」、无「共 47 条」矛盾文案）',
      /最近\s*50\s*条/.test(ui.hint || '') && !(/共\s*\d+\s*条/.test(ui.hint || '') && !/最近/.test(ui.hint || '')),
      String(ui.hint));

    /* 3) SQL #43 新函数态仿真（先排墓碑再 limit → 回 min(p_limit,active)）：放大后仍截成 50，不过冲 */
    const r3 = await p.evaluate(async () => {
      const SB = window.SB, api = window.ZF_MOD.api.API;
      const orig = SB.rpc;
      SB.rpc = function (fn, args) {
        if (fn === 'fn_version_list') {
          const lim = Number(args && args.p_limit) || 50;
          const items = [];
          for (let i = 0; i < lim; i++) items.push({ id: 'synth-' + i, created_at: '2026-12-14T00:00:00+00:00', kind: 'auto', label: '仿真行' });
          return Promise.resolve({ count: items.length, items: items, module: null });
        }
        return orig.apply(SB, arguments);
      };
      try {
        const rows = await api.versions(null, 50);
        return { n: rows.length };
      } catch (e) { return { err: String((e && e.message) || e) }; }
      finally { SB.rpc = orig; }
    });
    check('BUG241', 10, '新函数态（先剔墓碑再 limit）仿真：仍截成 50，不因放大过冲',
      !r3.err && r3.n === 50, JSON.stringify(r3));

    /* 4) 未删除场景仿真（tombstoned=0 + 旧函数 p_limit-1）：仍回 50，不回归 BUG-239 */
    const r4 = await p.evaluate(async () => {
      const SB = window.SB, api = window.ZF_MOD.api.API;
      const orig = SB.rpc;
      SB.rpc = function (fn, args) {
        if (fn === 'fn_version_retention_get') return Promise.resolve({ keep: null, total: 60, active: 60, tombstoned: 0, milestones: 1 });
        if (fn === 'fn_version_list') {
          const lim = Math.max((Number(args && args.p_limit) || 50) - 1, 0);   /* 旧函数 off-by-one */
          const items = [];
          for (let i = 0; i < lim; i++) items.push({ id: 'synth0-' + i, created_at: '2026-12-14T00:00:00+00:00', kind: 'auto', label: '仿真行' });
          return Promise.resolve({ count: items.length, items: items, module: null });
        }
        return orig.apply(SB, arguments);
      };
      try {
        const rows = await api.versions(null, 50);
        return { n: rows.length };
      } catch (e) { return { err: String((e && e.message) || e) }; }
      finally { SB.rpc = orig; }
    });
    check('BUG241', 11, '未删除场景（tombstoned=0）仿真：旧函数态仍回 50（BUG-239 不回归）',
      !r4.err && r4.n === 50, JSON.stringify(r4));

    /* 5) 缺 SQL #35 / 401 仿真（retention 不存在）：不抛错，退回 n+1 兜底且绝不越过 n 条 */
    const r5 = await p.evaluate(async () => {
      const SB = window.SB, api = window.ZF_MOD.api.API;
      const orig = SB.rpc, seen = [];
      SB.rpc = function (fn, args) {
        if (fn === 'fn_version_retention_get') {
          const e = new Error('Could not find the function public.fn_version_retention_get');
          e.status = 404; e.code = 'PGRST202'; e.body = { code: 'PGRST202' };
          return Promise.reject(e);
        }
        if (fn === 'fn_version_list') seen.push(args && args.p_limit);
        return orig.apply(SB, arguments);
      };
      try {
        const rows = await api.versions(null, 50);
        return { n: rows.length, p: seen };
      } catch (e) { return { err: String((e && e.message) || e), status: e && e.status }; }
      finally { SB.rpc = orig; }
    });
    check('BUG241', 12, '缺 SQL #35 退化：不抛错、退回 n+1 请求且返回不超过 50 条',
      !r5.err && r5.p && r5.p[0] === 51 && r5.n > 0 && r5.n <= 50, JSON.stringify(r5));

    check('BUG241', 13, '全程零未捕获 JS 异常', pageErrs.length === 0, pageErrs.slice(0, 3).join(' || '));
  } catch (e) {
    check('BUG241', 99, '脚本运行期异常', false, String((e && e.stack) || e).slice(0, 400));
  }

  const total = out.length;
  console.log('\n' + (fails === 0 ? 'BUG241 SMOKE ALL PASS (' + total + ' checks)'
    : 'BUG241 SMOKE FAILS: ' + fails + '/' + total));
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
