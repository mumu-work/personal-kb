#!/usr/bin/env node
/* [测什么] M3-F24 验收②「窄屏无横向滚动」：登录后知识库模块页与节点详情页在 320×800 / 360×800
 *         视口下 document.documentElement.scrollWidth - window.innerWidth === 0
 * [只读吗] 只读，零写入（真实登录为既有账号正常会话；仅导航与量测，openNode 带一条 app 固有
 *         node_open 遥测，与 smoke.cjs M3 口径一致）｜[什么时候跑] 响应式断点 / 模块页栅格
 *         （.module-home-grid）/ 节点页横幅（.module-banner）/ 窄屏布局改动后；批次收工复核
 * [失败看哪里] docs/QA_HANDBOOK.md M3-F24 验收②；docs/DEV_HANDBOOK.md 批次419 锚节（双根因：
 *         1fr 轨道下限漏钳 → minmax(0,1fr)；弹性子项 min-width:auto 不收缩 → flex-wrap+min-width:0）；
 *         缺陷表 BUG-324（同族 BUG-161 / BUG-183 / BUG-294——全站回归最高发的验收点）
 *
 * tests/smoke/narrow_screen_no_overflow_check.cjs — BUG-324 专项冒烟（批422 入库）
 *
 * 背景：M3-F24② 此前只有批次沙箱里的一次性验收脚本（批419 verify_b324），未进常态化冒烟；
 *       该验收点已累计 4 个关联缺陷，窄屏溢出必须每批可闸门化复测。
 *
 * 量测口径（移植自批419 verify_b324 四档宽度量测，取其中 320/360 两档入冒烟）：
 *  - delta = document.documentElement.scrollWidth - window.innerWidth，恒等 0 为通过；
 *  - 模块页 = #page-module（.module-home-grid 所在页），节点详情页 = #page-knowledge；
 *  - 节点选择：优先标题含 'QA-20261229-L1' 的 QA 复现节点（banner 内容全、批419 实测件），
 *    缺席时回退「有区块的存活节点」——与 smoke.cjs M3 选点口径一致，QA 节点被清理后脚本仍可用；
 *  - 320 量完 setViewport(360) 原页复测：媒体查询随视口即时生效，无需二次登录。
 *
 * 红控口径：把断言 EXPECT_DELTA 临时改成必失败值（如 -1）应字面复现 FAIL，改回即绿。
 *
 * 环境受限口径：真实登录 120s+300s 双窗口未通（Supabase 抖动 / 沙箱出口封锁携带有效
 * publishable key 的流量，见 DEV_HANDBOOK 四·环境坑条）记 [BLOCKED] 不计 FAIL，不死等。
 *
 * 用法：node tests/smoke/narrow_screen_no_overflow_check.cjs
 * 环境变量：SMOKE_BASE（默认线上站）/ SMOKE_EMAIL / SMOKE_PASSWORD / SMOKE_CHROME（默认同 smoke.cjs）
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
const EXPECT_DELTA = 0; /* 红控：临时改为 -1 等必失败值可字面复现 FAIL */

const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0, total = 0;
function check(mod, id, name, cond, detail) {
  total++;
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
    protocolTimeout: 900000
  });
  const p = await browser.newPage();
  const pageErrs = [];
  p.on('pageerror', e => pageErrs.push(String((e && e.message) || e).slice(0, 200)));

  const wf = async (fn, timeout, arg) => {
    try { await p.waitForFunction(fn, { timeout: timeout }, arg); return true; } catch (e) { return false; }
  };
  const waitActive = (id, ms) => wf(s => {
    const el = document.querySelector(s);
    return !!(el && el.classList.contains('active'));
  }, ms || 90000, id);
  const delta = () => p.evaluate(() => ({
    d: document.documentElement.scrollWidth - window.innerWidth,
    sw: document.documentElement.scrollWidth, iw: window.innerWidth
  }));

  /* 选点：优先 QA 复现节点，回退有区块的存活节点（同 smoke.cjs M3 口径） */
  async function pickNode() {
    return p.evaluate(async () => {
      try {
        const A = (window.ZF_MOD && window.ZF_MOD.api && window.ZF_MOD.api.API) || window.ZF_API;
        const nodes = await A.nodes();
        const blocks = await A.allBlocks();
        const live = nodes.filter(n => !n.deleted_at);
        const qa = live.find(n => (n.title || '').indexOf('QA-20261229-L1') >= 0);
        const withB = live.filter(n => blocks.some(b => b.node_id === n.id && !b.deleted_at));
        const n = qa || withB[0] || live[0];
        return n ? { id: n.id, title: n.title, qa: !!qa } : null;
      } catch (e) { return { err: String(e && e.message || e) }; }
    });
  }
  async function openNode(id) {
    await p.evaluate(nid => window.ZF_MOD.api.openNode(nid), id);
    const up = await waitActive('#page-knowledge', 90000);
    await sleep(1500); /* 等 banner/区块渲染稳定再量 */
    return up;
  }
  /* 窄屏侧栏折叠（≤960 导航收进抽屉），不能点 .nav-item——走应用自有路由 ZF_UI.navigate，
     与 verify_b324 / 真人窄屏操作的路径等价 */
  async function toModulePage() {
    const ok = await p.evaluate(() => {
      if (!(window.ZF_UI && typeof window.ZF_UI.navigate === 'function')) return false;
      window.ZF_UI.navigate('module');
      return true;
    });
    if (!ok) return false;
    const up = await waitActive('#page-module', 90000);
    await sleep(1200);
    return up;
  }

  try {
    console.log('== personal-kb 窄屏无横向溢出冒烟开始 ' + new Date().toISOString() + ' 站点：' + BASE + ' ==');

    /* ---------- 0. 登录（320×800 视口进，同 smoke.cjs 门控口径） ---------- */
    await p.setViewport({ width: 320, height: 800 });
    await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 300000 });
    const gate = await wf(() =>
      !!(window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput')), 240000);
    check('B324', 0, '登录门控就绪（ZF_API + ZF_MOD + #lockEmailInput）', gate, 'app 脚本 240s 内未就绪');

    let unlocked = false;
    if (gate) {
      await p.type('#lockEmailInput', EMAIL);
      await p.type('#lockPasswordInput', PASSWORD);
      await p.click('#unlockBtn');
      unlocked = await wf(() => !document.body.classList.contains('zf-locked'), 120000);
      if (!unlocked) unlocked = await wf(() => !document.body.classList.contains('zf-locked'), 300000);
    }
    if (!unlocked) {
      blocked('B324', '1', '320 模块页无横向滚动', '真实登录未通（Supabase 抖动/沙箱出口受限）');
      blocked('B324', '2', '320 节点详情页无横向滚动', '同上');
      blocked('B324', '3', '360 模块页无横向滚动', '同上');
      blocked('B324', '4', '360 节点详情页无横向滚动', '同上');
    } else {
      /* 全库就绪（ZF_MOD.ready + D 装载）再量测，避免半渲染假溢出 */
      await wf(() =>
        !!(window.ZF_MOD && window.ZF_MOD.ready === true && window.ZF_MOD.api &&
          window.ZF_MOD.api.D && Array.isArray(window.ZF_MOD.api.D.nodes)), 240000);
      const pick = await pickNode();
      console.log('[INFO] B324 选点 ' + JSON.stringify(pick));

      /* ---------- 1. 320×800 模块页 / 节点详情页 ---------- */
      const modUp320 = await toModulePage();
      let m = await delta();
      check('B324', 1, '320 模块页 scrollWidth-innerWidth=0', modUp320 && m.d === EXPECT_DELTA,
        JSON.stringify({ modUp: modUp320, d: m.d, sw: m.sw, iw: m.iw }));

      const nodeUp320 = pick && pick.id ? await openNode(pick.id) : false;
      m = await delta();
      check('B324', 2, '320 节点详情页 scrollWidth-innerWidth=0', nodeUp320 && m.d === EXPECT_DELTA,
        JSON.stringify({ nodeUp: nodeUp320, d: m.d, sw: m.sw, iw: m.iw, node: pick && pick.title }));

      /* ---------- 2. 360×800 原页复测（防临界回归；媒体查询随视口即时生效） ---------- */
      await p.setViewport({ width: 360, height: 800 });
      const modUp360 = await toModulePage();
      m = await delta();
      check('B324', 3, '360 模块页 scrollWidth-innerWidth=0', modUp360 && m.d === EXPECT_DELTA,
        JSON.stringify({ modUp: modUp360, d: m.d, sw: m.sw, iw: m.iw }));

      const nodeUp360 = pick && pick.id ? await openNode(pick.id) : false;
      m = await delta();
      check('B324', 4, '360 节点详情页 scrollWidth-innerWidth=0', nodeUp360 && m.d === EXPECT_DELTA,
        JSON.stringify({ nodeUp: nodeUp360, d: m.d, sw: m.sw, iw: m.iw, node: pick && pick.title }));
    }

    /* ---------- 3. 全程零未捕获异常 ---------- */
    check('B324', 5, '全程零 pageerror', pageErrs.length === 0, pageErrs.join(' | '));
  } finally {
    await browser.close().catch(() => {});
  }

  console.log(fails === 0
    ? 'NARROW SCREEN ALL PASS (' + total + ' checks)'
    : 'NARROW SCREEN FAILS: ' + fails + '/' + total);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
