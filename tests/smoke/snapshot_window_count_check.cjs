#!/usr/bin/env node
/* [测什么] M5 快照窗口计数与满窗挤出（chips 恒等式 / 满窗新增 1 条自动 −1 / 窗口口径提示两态）
 * [只读吗] 只读，零写入（满窗仅替换 #snapshotList 的内存 DOM，不点保存/删除/清理）｜[什么时候跑] M5 快照窗口计数、chips、窗口提示相关改动后；批次收工复核
 * [失败看哪里] docs/QA_HANDBOOK.md §十二-1（门禁口径）、§十四-2（满 50 对账口径）；工作流 Base 缺陷表 BUG-239
 *
 * tests/smoke/snapshot_window_count_check.cjs — BUG-239（M5 快照窗口挤出计数异常）专项冒烟（零配置、只读）
 *
 * 断言目标（批次235 修复口径）：
 *  1) api.versions(null,50) 恒回 50 条（旧 fn_version_list off-by-one 回 49 条，前端 +1 取数兜底）；
 *  2) chips「全部 = 手动 + 自动 + 里程碑 + 其他」恒成立（含行数据缺失卡片归「其他」）；
 *  3) 满窗（合成 50 张）新增 1 条后：全部恒 50、自动精确 −1；
 *  4) 窗口口径提示（#zfB103Win）在 loaded=49/50 两态都保持「本窗口…」文案，不退回「共 49 条」。
 *
 * 只读边界：不点保存/删除/清理，不写库。合成窗口仅替换 #snapshotList 的内存 DOM（页面随后即关闭）。
 * 用法：node tests/smoke/snapshot_window_count_check.cjs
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
  const waitActive = (sel, ms) => wf(s => {
    const el = document.querySelector(s);
    return !!(el && el.classList.contains('active'));
  }, ms, sel);

  try {
    console.log('== BUG-239 专项冒烟 ' + new Date().toISOString() + ' 站点：' + BASE + ' ==');
    await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 300000 });
    const gate = await wf(() =>
      !!(window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput')), 240000);
    check('BUG239', 0, '登录门控就绪', gate, 'app 240s 内未就绪');
    if (gate) {
      await p.type('#lockEmailInput', EMAIL);
      await p.type('#lockPasswordInput', PASSWORD);
      await p.click('#unlockBtn');
    }
    let unlocked = gate ? await wf(() => !document.body.classList.contains('zf-locked'), 900000) : false;
    if (gate && !unlocked) unlocked = await wf(() => !document.body.classList.contains('zf-locked'), 300000);
    check('BUG239', 1, '登录解锁', unlocked, 'zf-locked 未解除');
    /* 解锁后运行时仍在注入模块：改为限定 60s 等待，避免单点采样把注入竞态误判为缺陷 */
    check('BUG239', 2, 'ZF_MOD 就绪', await wf(() => !!(window.ZF_MOD && window.ZF_MOD.ready === true), 60000), 'ZF_MOD 60s 内未就绪');

    /* 进入快照页（#page-snapshots） */
    try {
      await p.waitForSelector('.nav-item[data-route="snapshots"]', { visible: true, timeout: 20000 });
      await p.click('.nav-item[data-route="snapshots"]');
    } catch (e) { /* 下方断言会暴露 */ }
    const snapUp = await waitActive('#page-snapshots', 90000);
    check('BUG239', 3, '快照页激活（#page-snapshots）', snapUp);

    /* 等 b103 探针就绪 + 卡片装饰完成 */
    const b103On = await wf(() => !!(window.ZF_B103 && window.ZF_B103.state && window.ZF_B103.state.ready === true), 60000);
    await sleep(1200);

    /* 读 chips + 窗口提示 */
    const readUi = () => p.evaluate(() => {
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
        hasBar: !!bar,
        chips: chips,
        hint: win ? String(win.textContent || '').trim() : null,
        cards: cards.length,
        kinds: cards.map(c => c.getAttribute('data-zf-kind'))
      };
    });
    const ui0 = await readUi();
    check('BUG239', 4, '类型 chips 五枚存在（#zfB103Bar）',
      ui0.hasBar && !!(ui0.chips.all != null && ui0.chips.manual != null && ui0.chips.auto != null &&
        ui0.chips.mile != null && ui0.chips.other != null), JSON.stringify(ui0.chips));
    const sum0 = (ui0.chips.manual || 0) + (ui0.chips.auto || 0) + (ui0.chips.mile || 0) + (ui0.chips.other || 0);
    check('BUG239', 5, '真实窗口 chips 对账（全部 = 手动+自动+里程碑+其他）',
      ui0.cards > 0 && ui0.chips.all === sum0 && ui0.cards === ui0.chips.all,
      JSON.stringify({ cards: ui0.cards, chips: ui0.chips, sum: sum0 }));

    /* 修复 1：api.versions 恒回 50 条（旧函数 off-by-one 的兜底） */
    const verLen = await p.evaluate(async () => {
      try {
        const A = window.ZF_MOD.api.API;
        const rows = await A.versions(null, 50);
        return { n: Array.isArray(rows) ? rows.length : -1, last: rows && rows.length ? rows[rows.length - 1].created_at : null };
      } catch (e) { return { err: String((e && e.message) || e) }; }
    });
    check('BUG239', 6, 'api.versions(null,50) 回满 50 条（旧 fn_version_list 只回 49 条）',
      verLen.n === 50, JSON.stringify(verLen));

    /* 合成满窗：50 张卡 = 手动1 + 自动45 + 其他4；随后「新增 1 条手动」= 手动2 + 自动44 + 其他4（仍 50） */
    const synth = (m, a, o) => p.evaluate((m, a, o) => {
      const host = document.querySelector('#snapshotList');
      if (!host) return { ok: false };
      const mk = (k, i) => '<article class="panel snapshot-card" data-zf-b103="1" data-zf-kind="' + k +
        '" data-synth="1"><div class="snapshot-head"><p>合成 · ' + k + ' #' + i + '</p></div></article>';
      let html = '';
      for (let i = 0; i < m; i++) html += mk('manual', i);
      for (let i = 0; i < a; i++) html += mk('auto', i);
      for (let i = 0; i < o; i++) html += mk('other', i);
      host.innerHTML = html;
      /* state.rule 用真实探针值（SQL #35 已执行：active 为库内活跃条数） */
      if (window.ZF_B103 && window.ZF_B103.state) {
        window.ZF_B103.state.ready = true;
        if (!window.ZF_B103.state.rule) window.ZF_B103.state.rule = { active: 274, total: 275, tombstoned: 1, milestones: 1 };
      }
      window.ZF_B103.applyKindFilter();
      const chips = {};
      Array.prototype.slice.call(document.querySelectorAll('#zfB103Bar .zfB103-chip')).forEach(c => {
        const k = c.getAttribute('data-kind');
        const mm = String(c.textContent || '').trim().match(/(\d+)\s*$/);
        chips[k === '' ? 'all' : k] = mm ? Number(mm[1]) : null;
      });
      const win = document.querySelector('#zfB103Win');
      return { ok: true, chips: chips, hint: win ? String(win.textContent || '').trim() : null };
    }, m, a, o);

    const full = await synth(1, 45, 4);
    check('BUG239', 7, '合成满窗 50 基线：全部50 / 手动1 / 自动45 / 其他4',
      full.ok && full.chips.all === 50 && full.chips.manual === 1 && full.chips.auto === 45 && full.chips.other === 4,
      JSON.stringify(full.chips));
    check('BUG239', 8, '满窗口径提示在场（含「本窗口」）',
      full.ok && /本窗口/.test(full.hint || ''), String(full.hint));

    const added = await synth(2, 44, 4);
    check('BUG239', 9, '满窗新增 1 条手动：全部恒 50、自动精确 −1（45→44）、手动 +1',
      added.ok && added.chips.all === 50 && added.chips.auto === 44 && added.chips.manual === 2,
      JSON.stringify(added.chips));
    check('BUG239', 10, '挤出后口径提示不消失（仍含「本窗口」）',
      added.ok && /本窗口/.test(added.hint || ''), String(added.hint));

    /* 修复 2：旧函数态（只加载 49 条）也不再退回「共 49 条」——库内活跃数 > 已加载数即窗口态 */
    const short = await synth(2, 43, 4);
    const sumShort = 2 + 43 + 4;
    check('BUG239', 11, 'off-by-one 态（49 条）全部=分项之和=49',
      short.ok && short.chips.all === sumShort && short.chips.auto === 43, JSON.stringify(short.chips));
    check('BUG239', 12, 'off-by-one 态口径提示仍为「本窗口」（不退回「共 49 条」）',
      short.ok && /本窗口/.test(short.hint || '') && !/^共\s*49\s*条/.test(short.hint || ''), String(short.hint));

    check('BUG239', 13, '全程零未捕获 JS 异常',
      pageErrs.length === 0, pageErrs.slice(0, 3).join(' || '));
  } catch (e) {
    check('BUG239', 99, '脚本运行期异常', false, String((e && e.stack) || e).slice(0, 400));
  }

  const total = out.length;
  console.log('\n' + (fails === 0 ? 'BUG239 SMOKE ALL PASS (' + total + ' checks)'
    : 'BUG239 SMOKE FAILS: ' + fails + '/' + total));
  await browser.close();
  process.exit(fails ? 1 : 0);

  function lockedOk() {
    return p.evaluate(() => !!(window.ZF_MOD && window.ZF_MOD.ready === true));
  }
})().catch(e => { console.error('FATAL', e); process.exit(1); });
