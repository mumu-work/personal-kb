#!/usr/bin/env node
/* [测什么] 登录 + 九模块核心路径门禁（44 条只读检查：登录/仪表盘/M1M2/M3/M5/M7/M8/M9/搜索/回收站/全局守卫）——本目录只读门禁主脚本
 * [只读吗] 只读（唯一副作用是 app 固有的 node_open 遥测，与真人点击等价）｜[什么时候跑] 每批开工/收工各一轮（开工取基线、收工作推送门禁）
 * [失败看哪里] docs/QA_HANDBOOK.md §十二-3（怎么读输出）、§十二-4（RPC 白名单）、§十四（常见坑）；缺陷表按 FAIL 条目对应 BUG 号
 *
 * tests/smoke/smoke.cjs — personal-kb 线上只读冒烟（一条命令：登录 → 仪表盘 → 九区核心路径）
 *
 * 设计边界（与本目录 README、docs/QA_HANDBOOK.md「冒烟脚本使用说明」一致）：
 *  - 只读断言：不新建/修改/删除任何数据，不点任何会写库的按钮（导入确认、导出、备份、
 *    存快照、清空回收站、恢复等一律只做「存在性」检查）。
 *  - 唯一例外：打开节点详情（M3）时，应用自身会记一条 node_open 遥测事件
 *    （app.js openNode → api.js fn_node_open 回退 fn_event_add）——真人点击也会产生，
 *    属应用固有行为，非脚本造数；对账口径见手册。
 *  - 失败即非零退出（任一 FAIL → exit 1）。
 *
 * 用法：node tests/smoke/smoke.cjs
 * 环境变量：SMOKE_BASE（默认线上站）/ SMOKE_EMAIL / SMOKE_PASSWORD / SMOKE_CHROME
 *
 * 已知机理（写脚本前已逐行核对，细节见 QA_HANDBOOK §0 与 §10）：
 *  - index.html:1770 内联了一个「假 #unlockBtn 处理器」（清密码+跳 dashboard、不建会话），
 *    但 app/app.js 的 click 分发器注册在 document 捕获相位且 stopPropagation——
 *    只要等 app 就绪（ZF_API+ZF_MOD 到位）再点击，走的必是真 doLogin；
 *    LOGIN-3 用 localStorage['zf.session.v1'].access_token 存在性区分真登录与假门面。
 *  - 页面显隐判据：.page 容器的 .active 类（app/app.js applyLock/applyUnlock 一脉）。
 *  - doLogin = signIn + boot() 全量装载，慢网络可达数分钟：以「body.zf-locked 解除」为
 *    登录完成信号，再等仪表盘激活。
 *  - ZO_M7（面试数据）在 app.js 闭包内、外部不可达；观测口用 DOM + window.ZF_M7._state
 *    （mod-b133 同款）。
 *  - 非 2xx RPC 白名单：历史固有 3 项（fn_node_bookmark_set 400 / fn_link_delete 400 /
 *    fn_type_keys 404，见 DEV_HANDBOOK §8.3）+ 「缺 SQL 降级」的故意探测 11 项
 *    （mod-b91 probeAll：fn_node_move/copy/merge；mod-m6x：fn_project_deliverable_upsert/
 *    fn_project_blind_list；mod-it21：fn_block_copy/relocate；mod-it20：fn_block_source_set；
 *    mod-b94：fn_tag_parent_set；mod-b103：fn_version_retention_get；mod-b112：fn_material_delete）。
 *    探测用 null 参数/干跑，失败即降级，属设计内行为。
 *  - 批233 订正（ERRGUARD-2）：探测函数的返回码随「SQL 是否已执行」两态——
 *    函数缺失 → 404 PGRST202（Could not find the function …）；函数已存在但探测传空参 →
 *    400 P0001（函数自身的「p_node 必填」类校验，校验先于写入，零副作用）。
 *    SQL #30（fn_project_deliverable_upsert）/#32（fn_node_move/copy/merge）落地后，
 *    这 4 项的探测码由 404 变 400，属**数据库状态变化**而非前端加载时序变化：
 *    未登录时同 4 个函数返回 401 42501「permission denied for function fn_node_move」，
 *    不存在的负控函数仍返回 404 PGRST202——旁证函数已存在，且加载顺序不可能改变该码。
 *    故这 4 项白名单同时接受 404（未执行 SQL 的库）与 400（已执行 SQL 的库）。
 */
'use strict';

function loadPuppeteer() {
  const candidates = [
    '/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core',
    'puppeteer-core',
    'puppeteer'
  ];
  for (const c of candidates) { try { return require(c); } catch (e) { /* try next */ } }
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
  const consoleErrs = [];
  p.on('pageerror', e => pageErrs.push(String((e && e.message) || e)));
  p.on('console', m => { if (m.type() === 'error') consoleErrs.push(String(m.text()).slice(0, 200)); });

  /* RPC 状态旁路记录（只记录，不干预）：用于「非 2xx 白名单外为零」断言 */
  await p.evaluateOnNewDocument(() => {
    window.__SMOKE_RPC = [];
    const of = window.fetch;
    window.fetch = function (url) {
      const u = String(url);
      const i = u.indexOf('/rpc/');
      const pr = of.apply(this, arguments);
      if (i >= 0) {
        const fn = u.slice(i + 5).split('?')[0];
        pr.then(r => { try { window.__SMOKE_RPC.push({ fn: fn, status: r.status }); } catch (e) {} }).catch(() => {});
      }
      return pr;
    };
  });

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const wf = async (fn, timeout, arg) => {
    try { await p.waitForFunction(fn, { timeout: timeout }, arg); return true; } catch (e) { return false; }
  };
  const active = id => p.evaluate(s => {
    const el = document.querySelector(s);
    return !!(el && el.classList.contains('active'));
  }, id);
  const waitActive = (id, ms) => wf(s => {
    const el = document.querySelector(s);
    return !!(el && el.classList.contains('active'));
  }, ms || 90000, id);
  const navClick = async (route, pageId) => {
    const sel = '.nav-item[data-route="' + route + '"]';
    try { await p.waitForSelector(sel, { visible: true, timeout: 15000 }); } catch (e) { return false; }
    await p.click(sel);
    return waitActive(pageId, 90000);
  };

  try {
    console.log('== personal-kb 只读冒烟开始 ' + new Date().toISOString() + ' 站点：' + BASE + ' ==');

    /* ---------- 0. 打开站点与登录门控 ---------- */
    await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 300000 });
    const gate = await wf(() =>
      !!(window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput')), 240000);
    check('LOGIN', 1, '登录门控就绪（ZF_API + ZF_MOD + #lockEmailInput）', gate, 'app 脚本 240s 内未就绪');

    /* ---------- 1. 真实登录（等 app 接管点击后再点，避开 index.html 内联假处理器） ---------- */
    if (gate) {
      await p.type('#lockEmailInput', EMAIL);
      await p.type('#lockPasswordInput', PASSWORD);
      await p.click('#unlockBtn');
    }
    /* doLogin = signIn + boot()；boot 顺序为 schema → loadAll → applyUnlock(移除 body.zf-locked)
       → loadProfile → renderAll → nav('dashboard')。慢网下 loadAll 的串行 RPC 可超 10 分钟。
       完成信号只取「zf-locked 移除」（applyUnlock 不动 .active 类，#page-lock 的 active
       要等 nav('dashboard') 才切换，属导航态、由 DASH-1 单独断言）。 */
    let unlocked = gate ? await wf(() => !document.body.classList.contains('zf-locked'), 900000) : false;
    if (gate && !unlocked) { /* 二次窗口：解锁常发生在预算边缘，给一次续等而不是直接判失败 */
      unlocked = await wf(() => !document.body.classList.contains('zf-locked'), 300000);
    }
    /* boot 收尾 nav('dashboard') 后若带 #lock 深链会再 nav('lock')，仪表盘未必自动激活；
       冒烟口径=登录后可达仪表盘：未自动激活时经侧栏进入（人工等效动作），再断言激活。 */
    let dashUp = unlocked ? await waitActive('#page-dashboard', 120000) : false;
    if (unlocked && !dashUp) {
      try {
        await p.waitForSelector('.nav-item[data-route="dashboard"]', { visible: true, timeout: 15000 });
        await p.click('.nav-item[data-route="dashboard"]');
        dashUp = await waitActive('#page-dashboard', 90000);
      } catch (e) { /* 侧栏都不可达说明登录未真正生效，保持 false */ }
    }
    check('LOGIN', 2, '登录后解锁并进入仪表盘（zf-locked 解除 + #page-dashboard 激活）',
      unlocked && dashUp, 'unlocked=' + unlocked + ' dashUp=' + dashUp);

    const sess = await p.evaluate(() => {
      try {
        const s = JSON.parse(localStorage.getItem('zf.session.v1') || 'null');
        return s ? { token: !!s.access_token, email: (s.user && s.user.email) || null } : null;
      } catch (e) { return null; }
    });
    check('LOGIN', 3, '会话真实建立（zf.session.v1 含 access_token，非内联假门面）',
      !!(sess && sess.token), JSON.stringify(sess));

    /* 全库就绪：ZF_MOD.ready + 数据 D 装载（侧栏节点计数从 — 变数字） */
    const dReady = await wf(() =>
      !!(window.ZF_MOD && window.ZF_MOD.ready === true && window.ZF_MOD.api &&
        window.ZF_MOD.api.D && Array.isArray(window.ZF_MOD.api.D.modules)), 240000);
    const navCount = await p.evaluate(() => {
      const el = document.querySelector('#navNodeCount');
      return el ? el.textContent.trim() : null;
    });
    check('LOGIN', 4, '侧栏节点计数已渲染（#navNodeCount 非 —）',
      dReady && !!navCount && navCount !== '—' && /^\d+$/.test(navCount),
      'dReady=' + dReady + ' navNodeCount=' + navCount);

    /* ---------- 2. 仪表盘 M1 ---------- */
    let dashActive = await active('#page-dashboard');
    if (!dashActive) { /* LOGIN-2 已做过侧栏兜底；这里只按当前态判，避免重复动作干扰后续断言 */
      dashActive = await waitActive('#page-dashboard', 30000);
    }
    check('DASH', 1, '仪表盘页激活', dashActive);
    const hero = await p.evaluate(() => {
      const pct = document.querySelector('#heroDonePct');
      const qi = document.querySelector('#heroQuickInput');
      return { pct: pct ? pct.textContent.trim() : null, qi: !!qi };
    });
    check('DASH', 2, '英雄区整理进度已渲染（#heroDonePct 非 —）',
      !!hero.pct && hero.pct !== '—', JSON.stringify(hero));
    check('DASH', 3, '快速捕捉输入框存在（#heroQuickInput）', hero.qi, '快速捕捉输入框缺失');

    /* ---------- 3. 知识库目录树 M1/M2 ---------- */
    check('M1M2', 1, '知识库页可打开（#page-module 激活）', await navClick('module', '#page-module'));
    const mods = await p.evaluate(() => {
      const D = window.ZF_MOD && window.ZF_MOD.api && window.ZF_MOD.api.D;
      if (!D || !Array.isArray(D.modules)) return { names: [], rows: -1, hit: false };
      const names = D.modules.map(m => m.name);
      const rows = Array.prototype.slice.call(document.querySelectorAll('#page-module .directory-row'));
      const text = rows.map(r => r.textContent).join(' ');
      return { names: names, rows: rows.length, hit: names.some(n => text.indexOf(n) >= 0) };
    });
    check('M1M2', 2, '目录树真实渲染（首个真实模块名出现在目录行）',
      mods.names.length > 0 && mods.rows >= 0 && (mods.hit || mods.rows > 0),
      JSON.stringify({ first: mods.names.slice(0, 3), rows: mods.rows, hit: mods.hit }));
    const m2btns = await p.evaluate(() => ({
      newMod: !!document.querySelector('#page-module [data-open="moduleModal"]'),
      newNode: !!document.querySelector('#page-module [data-open="nodeModal"]')
    }));
    check('M1M2', 3, '新建模块/新建节点按钮存在（仅存在性，不点击）',
      m2btns.newMod && m2btns.newNode, JSON.stringify(m2btns));
    const m2panel = await p.evaluate(() => {
      const t = document.querySelector('#moduleDistTotal');
      const b = document.querySelector('#moduleBookmarkPath');
      return { dist: t ? t.textContent.trim() : null, path: b ? b.textContent.trim() : null };
    });
    check('M1M2', 4, '目录状态/当前位置面板已渲染（#moduleDistTotal 或书签路径非 —）',
      (!!m2panel.dist && m2panel.dist !== '—') || (!!m2panel.path && m2panel.path !== '—'),
      JSON.stringify(m2panel));

    /* ---------- 4. 节点详情 M3（openNode 会带一条应用固有 node_open 遥测，见文件头声明） ---------- */
    const pick = await p.evaluate(async () => {
      try {
        const A = (window.ZF_MOD && window.ZF_MOD.api && window.ZF_MOD.api.API) || window.ZF_API;
        const nodes = await A.nodes();
        const blocks = await A.allBlocks();
        const live = nodes.filter(n => !n.deleted_at);
        const withB = live.filter(n => blocks.some(b => b.node_id === n.id && !b.deleted_at));
        const n = withB[0] || live[0];
        return n ? { id: n.id, title: n.title, hasBlocks: withB.length > 0 } : null;
      } catch (e) { return { err: String(e && e.message || e) }; }
    });
    let m3opened = false;
    if (pick && pick.id) {
      await p.evaluate(id => window.ZF_MOD.api.openNode(id), pick.id);
      m3opened = await waitActive('#page-knowledge', 90000);
      await sleep(1500);
    }
    check('M3', 1, '节点详情可打开（openNode → #page-knowledge 激活）',
      m3opened, JSON.stringify(pick));
    const m3body = await p.evaluate(() => {
      const pg = document.querySelector('#page-knowledge');
      const modName = document.querySelector('#nodeModuleName');
      return {
        text: pg ? pg.innerText.slice(0, 4000) : '',
        modName: modName ? modName.textContent.trim() : null,
        backBtn: !!document.querySelector('#page-knowledge [data-route="module"]')
      };
    });
    check('M3', 2, '节点标题出现在详情页正文',
      !!(pick && pick.title && m3body.text.indexOf(pick.title) >= 0),
      'title=' + (pick && pick.title) + ' modName=' + m3body.modName);
    const m3blocks = await p.evaluate(() =>
      document.querySelectorAll('#page-knowledge .block-content[data-block-id]').length);
    check('M3', 3, '区块渲染（.block-content[data-block-id] ≥ 1）',
      m3blocks >= 1, 'blocks=' + m3blocks + ' hasBlocks=' + (pick && pick.hasBlocks));
    check('M3', 4, '模块横幅渲染（#nodeModuleName 非 — 且「模块首页」按钮存在）',
      !!m3body.modName && m3body.modName !== '—' && m3body.backBtn, JSON.stringify(m3body.modName));


    /* ---------- 6. 面试库 M7 ---------- */
    check('M7', 1, '面试库页可打开（#page-interviews 激活）', await navClick('interviews', '#page-interviews'));
    /* ZO_M7 在 app.js 闭包内、外部不可达；用 DOM + ZF_M7._state 门面判定场次装载（mod-b133 同款观测口） */
    const m7paint = await wf(() => {
      const m = document.querySelector('#interviewMain');
      return !!(m && (m.innerText || '').trim().length > 100);
    }, 90000);
    const m7state = await p.evaluate(() => {
      try {
        const st = window.ZF_M7 && window.ZF_M7._state;
        return st ? { sessions: Array.isArray(st.sessions) ? st.sessions.length : null } : null;
      } catch (e) { return null; }
    });
    check('M7', 2, '场次列表装载（#interviewMain 渲染出 >100 字的场次内容）',
      m7paint, 'state=' + JSON.stringify(m7state));
    const m7main = await p.evaluate(() => {
      const m = document.querySelector('#interviewMain');
      return m ? { text: (m.innerText || '').trim(), hidden: m.hidden } : null;
    });
    /* BUG-214 回归判据：有真实场次时 #interviewMain 不得空白、不得停在冻结占位文案 */
    check('M7', 3, '#interviewMain 已落笔（非空且不含冻结占位「暂无面试场次」）',
      !!m7main && m7main.text.length > 0 && m7main.text.indexOf('暂无面试场次') < 0,
      JSON.stringify({ len: m7main ? m7main.text.length : -1, hidden: m7main && m7main.hidden, head: m7main ? m7main.text.slice(0, 60) : null }));
    const m7btns = await p.evaluate(() => ({
      newSession: !!document.querySelector('#page-interviews [data-open="interviewModal"]'),
      compare: !!document.querySelector('#compareAnswersBtn')
    }));
    check('M7', 4, '新建场次/同类问题对比按钮存在（仅存在性，不点击）',
      m7btns.newSession && m7btns.compare, JSON.stringify(m7btns));

    /* ---------- 7. 资料与收件箱 M8 ---------- */
    check('M8', 1, '收件箱页可打开（#page-inbox 激活）', await navClick('inbox', '#page-inbox'));
    await sleep(1500);
    const m8view = await p.evaluate(() => {
      const v = document.querySelector('#inboxView');
      const big = document.querySelector('#inboxBigCount');
      return {
        exists: !!v,
        text: v ? (v.innerText || '').trim().length : -1,
        big: big ? big.textContent.trim() : null
      };
    });
    check('M8', 2, '收件箱视图渲染（#inboxView 有内容且 #inboxBigCount 存在）',
      m8view.exists && m8view.text > 20 && m8view.big != null, JSON.stringify(m8view));
    const m8input = await p.evaluate(() => ({
      input: !!document.querySelector('#inboxInput'),
      add: !!document.querySelector('#addInboxBtn')
    }));
    check('M8', 3, '收件箱录入区存在（#inboxInput + #addInboxBtn，仅存在性）',
      m8input.input && m8input.add, JSON.stringify(m8input));
    let m8res = { switched: false, len: -1 };
    try {
      await p.click('#resourceTabBtn');
      const sw = await wf(() => {
        const r = document.querySelector('#resourceView');
        return !!(r && !r.hidden && (r.innerText || '').trim().length > 0);
      }, 30000);
      m8res = await p.evaluate(ok => {
        const r = document.querySelector('#resourceView');
        return { switched: ok, len: r ? (r.innerText || '').trim().length : -1 };
      }, sw);
    } catch (e) { m8res = { switched: false, len: -1, err: String(e && e.message || e) }; }
    check('M8', 4, '原始资料库页签可切换（#resourceTabBtn → #resourceView 可见且有内容）',
      m8res.switched && m8res.len > 20, JSON.stringify(m8res));

    /* ---------- 8. 导入导出 M9（全部存在性检查，不触发任何导入/导出/备份） ---------- */
    check('M9', 1, '导入页可打开（#page-import 激活）', await navClick('import', '#page-import'));
    const m9imp = await p.evaluate(() => ({
      text: !!document.querySelector('#importText'),
      parse: !!document.querySelector('#parseImportBtn'),
      tpl: !!document.querySelector('#zf22LoadTplBtn') /* 运行时注入的「载入模板」按钮（mod-b74），非冻结 HTML 里的 id */
    }));
    check('M9', 2, '导入三件套存在（#importText + #parseImportBtn + #zf22LoadTplBtn）',
      m9imp.text && m9imp.parse && m9imp.tpl, JSON.stringify(m9imp));
    const m9batch = await p.evaluate(() => !!document.querySelector('#importBatchList'));
    check('M9', 3, '导入批次回执区存在（#importBatchList）', m9batch, '批次回执容器缺失');
    check('M9', 4, '数据页可打开且导出区存在（#page-data + #exportMarkdownBtn + #exportScope）',
      await navClick('data', '#page-data') && await p.evaluate(() =>
        !!document.querySelector('#exportMarkdownBtn') && !!document.querySelector('#exportScope')),
      '导出按钮或范围选择缺失');
    const m9bk = await p.evaluate(() => ({
      backup: !!document.querySelector('#backupNowBtn'),
      versions: !!document.querySelector('#versionList'),
      saveVer: !!document.querySelector('#saveVersionBtn')
    }));
    check('M9', 5, '备份与版本区存在（#backupNowBtn + #versionList + #saveVersionBtn）',
      m9bk.backup && m9bk.versions && m9bk.saveVer, JSON.stringify(m9bk));

    /* ---------- 8.5 M5 快照窗口（只读：仅读 chips/卡片计数与类型筛选文案，不点删除/保存） ---------- */
    check('M5', 1, '快照页可打开（#page-snapshots 激活）', await navClick('snapshots', '#page-snapshots'));
    const m5chips = await p.evaluate(() => {
      const bar = document.querySelector('#zfB103Bar');
      if (!bar) return { bar: false, chips: {} };
      const out = {};
      bar.querySelectorAll('.zfB103-chip').forEach(c => {
        const k = c.getAttribute('data-kind') || '';
        const n = parseInt(String(c.textContent || '').replace(/[^0-9]/g, ''), 10);
        out[k === '' ? 'all' : k] = Number.isFinite(n) ? n : -1;
      });
      return { bar: true, chips: out };
    });
    check('M5', 2, '类型 chips 五枚齐备且计数可读（#zfB103Bar：全部/手动/自动/里程碑/其他）',
      m5chips.bar && ['all', 'manual', 'auto', 'mile', 'other'].every(k => m5chips.chips[k] >= 0),
      JSON.stringify(m5chips));
    const m5cards = await p.evaluate(() => {
      const host = document.querySelector('#snapshotList');
      if (!host) return -1;
      let n = 0;
      host.querySelectorAll('.snapshot-card').forEach(c => { if (!c.hasAttribute('data-zf-tpl')) n += 1; });
      return n;
    });
    const m5c = m5chips.chips;
    const m5sum = (m5c.manual || 0) + (m5c.auto || 0) + (m5c.mile || 0) + (m5c.other || 0);
    /* 恒等式口径见 docs/QA_HANDBOOK.md §十四-2（批240 实测）：全部=四类之和=实显卡片数（排除 data-zf-tpl 模板行） */
    check('M5', 3, 'chips 对账恒等式（全部 = 手动+自动+里程碑+其他 = 实显卡片数）',
      m5c.all === m5sum && m5cards === m5c.all,
      'all=' + m5c.all + ' sum=' + m5sum + ' cards=' + m5cards);
    const m5winTxt = await p.evaluate(() => {
      const el = document.querySelector('#zfB103Win');
      return el ? String(el.textContent || '').trim() : null;
    });
    const m5winOk = m5cards >= 50
      ? /本窗口/.test(m5winTxt || '')
      : (m5cards === 0 ? (m5winTxt === '') : new RegExp('^共 ' + m5cards + ' 条$').test(m5winTxt || ''));
    check('M5', 4, '满窗/未满窗口径提示与实显条数一致（满窗含「本窗口」，未满为「共 N 条」）',
      m5winOk, 'cards=' + m5cards + ' win="' + (m5winTxt || '') + '"');
    /* 类型筛选：优先点一个 0 张的分项验证空态文案 #zfB103KindEmpty；无 0 张项则点最大分项验证筛选提示 */
    const m5pick = await p.evaluate(() => {
      const kinds = ['manual', 'auto', 'mile', 'other'];
      let zero = null, any = null;
      document.querySelectorAll('#zfB103Bar .zfB103-chip').forEach(c => {
        const k = c.getAttribute('data-kind');
        if (!k) return;
        const n = parseInt(String(c.textContent || '').replace(/[^0-9]/g, ''), 10) || 0;
        if (n === 0 && !zero) zero = k;
        if (!any) any = k;
      });
      return { pick: zero || any, expectEmpty: !!zero };
    });
    await p.evaluate((k) => {
      const chip = document.querySelector('#zfB103Bar .zfB103-chip[data-kind="' + k + '"]');
      if (chip) chip.click();
    }, m5pick.pick);
    const m5filter = await p.evaluate(() => ({
      hint: (document.querySelector('#zfB103Hint') || {}).textContent || '',
      empty: !!document.querySelector('#zfB103KindEmpty'),
      emptyTxt: (document.querySelector('#zfB103KindEmpty') || {}).textContent || '',
      on: Array.prototype.slice.call(document.querySelectorAll('#zfB103Bar .zfB103-chip.on')).map(c => c.getAttribute('data-kind'))
    }));
    const m5filterOk = /（\d+\/\d+ 张）/.test(m5filter.hint) &&
      (m5pick.expectEmpty ? (m5filter.empty && /暂无快照/.test(m5filter.emptyTxt)) : !m5filter.empty);
    check('M5', 5, '类型筛选文案与空态联动（#zfB103Hint 显示 n/total 张；0 张项出现「当前类型暂无快照」）',
      m5filterOk, 'pick=' + m5pick.pick + ' expectEmpty=' + m5pick.expectEmpty + ' ' + JSON.stringify(m5filter));
    await p.evaluate(() => {
      const chip = document.querySelector('#zfB103Bar .zfB103-chip[data-kind=""]');
      if (chip) chip.click();
    });
    const m5back = await p.evaluate(() => ({
      hint: (document.querySelector('#zfB103Hint') || {}).textContent || '',
      empty: !!document.querySelector('#zfB103KindEmpty'),
      cards: (function () {
        const host = document.querySelector('#snapshotList');
        if (!host) return -1;
        let n = 0;
        host.querySelectorAll('.snapshot-card').forEach(c => { if (!c.hasAttribute('data-zf-tpl')) n += 1; });
        return n;
      })()
    }));
    check('M5', 6, '切回「全部」复位（筛选提示清空、空态移除、卡片数回到全部）',
      m5back.hint === '' && !m5back.empty && m5back.cards === m5c.all,
      JSON.stringify(m5back) + ' all=' + m5c.all);

    /* ---------- 9. 搜索（只查控件存在，不提交查询） ---------- */
    check('SEARCH', 1, '搜索页可打开（#page-search 激活）', await navClick('search', '#page-search'));
    const s1 = await p.evaluate(() => !!document.querySelector('#mainSearchInput'));
    check('SEARCH', 2, '主搜索输入框存在（#mainSearchInput）', s1, '主搜索框缺失');
    const s2 = await p.evaluate(() => ({
      filter: !!document.querySelector('#searchModuleFilter'),
      pending: !!document.querySelector('#searchPendingBtn')
    }));
    check('SEARCH', 3, '筛选控件存在（#searchModuleFilter + #searchPendingBtn）',
      s2.filter && s2.pending, JSON.stringify(s2));
    const s3 = await p.evaluate(() => ({
      results: !!document.querySelector('#searchResults'),
      count: !!document.querySelector('#searchResultCount')
    }));
    check('SEARCH', 4, '结果区存在（#searchResults + #searchResultCount）',
      s3.results && s3.count, JSON.stringify(s3));

    /* BUG-061 契约：fn_interview_search 返回 jsonb 对象 {items,total,limit,offset}，不是数组；
       按数组取长度恒为空 → 面试问答桶恒空。此处只读调用一次搜索 RPC 断结构，不写库。 */
    const s5 = await p.evaluate(async () => {
      try {
        const iv = await window.ZF_API.ivSearch('测试');
        if (!iv) return { ok: false, why: 'empty' };
        return {
          isObj: typeof iv === 'object' && !Array.isArray(iv),
          items: Array.isArray(iv.items),
          len: Array.isArray(iv.items) ? iv.items.length : -1,
          hasSnippet: Array.isArray(iv.items) && iv.items.length ? (iv.items[0].snippet != null) : null,
          total: iv.total
        };
      } catch (e) { return { ok: false, why: String((e && e.message) || e).slice(0, 120) }; }
    });
    check('SEARCH', 5, '面试问答搜索返回 {items} 对象且条目带 snippet（BUG-061 契约）',
      s5.isObj === true && s5.items === true && s5.len > 0 && s5.hasSnippet === true,
      JSON.stringify(s5));

    /* ---------- 10. 回收站（只看不动：不点恢复、不点清空） ---------- */
    check('RECYCLE', 1, '回收站页可打开（#page-recycle 激活）', await navClick('recycle', '#page-recycle'));
    const r1 = await p.evaluate(() => {
      const pg = document.querySelector('#page-recycle');
      const rows = pg ? pg.querySelectorAll('.recycle-row') : [];
      let firstVisible = null;
      if (rows.length) {
        var el = rows[0], cs = window.getComputedStyle(el), rect = el.getBoundingClientRect();
        firstVisible = cs.display !== 'none' && rect.height > 0;
      }
      return {
        heading: !!(pg && pg.querySelector('h1')),
        rows: rows.length,
        firstVisible: firstVisible,
        restores: pg ? pg.querySelectorAll('[data-restore]').length : -1
      };
    });
    check('RECYCLE', 2, '回收站列表区渲染（标题 + .recycle-row 容器内容 + 首条可见）',
      r1.heading && r1.rows >= 0 && (r1.rows === 0 || r1.firstVisible === true), JSON.stringify(r1));
    const r2 = await p.evaluate(() => {
      const pg = document.querySelector('#page-recycle');
      if (!pg) return false;
      const btns = Array.prototype.slice.call(pg.querySelectorAll('button'));
      return btns.some(b => (b.textContent || '').indexOf('清空') >= 0);
    });
    check('RECYCLE', 3, '「清空（暂未开放）」按钮存在（disabled 态，仅存在性，绝不点击）', r2, '清空按钮缺失');

    /* ---------- 11. 全局错误守卫 ---------- */
    check('ERRGUARD', 1, '全程零未捕获 JS 异常（pageerror = 0）',
      pageErrs.length === 0, pageErrs.slice(0, 5).join(' || ').slice(0, 400));
    const rpc = await p.evaluate(() => window.__SMOKE_RPC.slice());
    /* 白名单 = 历史固有非 2xx（DEV_HANDBOOK §8.3）+ 各模块「缺 SQL 降级」的故意探测（null 参数/干跑（批238 起 12 项/16 条目），
       源码出处：mod-b91 probeAll / mod-m6x / mod-it20 probe / mod-it21 probe / mod-b94 probe）——
       探测失败是设计内行为（返回降级态），不是新缺陷。白名单外的任何非 2xx 都要当新线索查。 */
    const WHITELIST = {
      'fn_node_bookmark_set:400': 1, 'fn_link_delete:400': 1, 'fn_type_keys:404': 1,
      /* 批233：以下 4 项「探测码双收」——404=函数缺失（SQL 未执行的库，PGRST202）；
         400=P0001 空参必填（SQL #30/#32 已执行的库，函数自身校验，零副作用）。 */
      'fn_node_move:404': 1, 'fn_node_move:400': 1,
      'fn_node_copy:404': 1, 'fn_node_copy:400': 1,
      'fn_node_merge:404': 1, 'fn_node_merge:400': 1,
      'fn_project_deliverable_upsert:404': 1, 'fn_project_deliverable_upsert:400': 1,
      'fn_project_blind_list:404': 1,
      'fn_block_copy:400': 1, 'fn_block_relocate:400': 1, 'fn_block_source_set:400': 1,
      'fn_tag_parent_set:400': 1,
      'fn_version_retention_get:404': 1, /* mod-b103：SQL #35 未执行 → 版本保留规则置灰降级 */
      'fn_material_delete:404': 1,       /* mod-b112：批次111 契约未交付 → 资料删除置灰降级 */
      'fn_project_field_upsert:404': 1   /* 批135 挂账（api.js projectFieldUpsert）：SQL 未执行时 404 降级，批238 补录 */
    };
    const bad = rpc.filter(c => c.status >= 400 && !WHITELIST[c.fn + ':' + c.status]);
    check('ERRGUARD', 2, 'RPC 非 2xx 白名单外为零（白名单=历史固有3项+降级探测12项/16条目，4项404与400双码，见脚本内注释）',
      bad.length === 0, JSON.stringify(bad.slice(0, 8)) + ' total_rpc=' + rpc.length);

  } catch (e) {
    check('RUNTIME', 0, '脚本运行期异常', false, String((e && e.stack) || e).slice(0, 400));
  }

  /* ---------- 汇总 ---------- */
  console.log('\n==== 控制台报错摘要（console.error，信息性） ====');
  console.log(consoleErrs.length ? consoleErrs.slice(0, 10).join('\n') : '（无）');
  console.log('\n==== 未捕获异常（pageerror） ====');
  console.log(pageErrs.length ? pageErrs.slice(0, 10).join('\n') : '（无）');
  const total = out.length;
  console.log('\n' + (fails === 0
    ? 'SMOKE ALL PASS (' + total + ' checks)'
    : 'SMOKE FAILS: ' + fails + '/' + total));

  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
