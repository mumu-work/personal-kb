#!/usr/bin/env node
/* [测什么] 批366 三合一：①M2-F10 总览 stats-grid 计数可点明细（展开/收起/跳转/空态/项目卡不响应）
 *          ②OBS-B357-1 登录提示即刻清空（跳变 ≤2s 清场）③BUG-302 复制编号自动「-副本」+ 预检文案如实化
 * [只读吗] 只读——fn_node_copy 全程页内桩拦截（捕获 p_renames、返回固定结果），其余请求放行真库；
 *          唯一副作用是 app 固有的 node_open 遥测（与真人点击等价）。
 * [什么时候跑] 批366 改动后；红绿双控：对修前 dist（git archive）跑应见 T20/T21/T30 红。
 * [失败看哪里] docs/DEV_HANDBOOK.md 批次366 锚节；缺陷表 BUG-302 / OBS-B357-1 / 需求 M2-F10。
 *
 * 用法：node tools/smoke_b366.cjs            —— 测当前 repo 树
 *       DIST=/tmp/dist_b366_pre node tools/smoke_b366.cjs   —— 红控（修前基线）
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const DIST = process.env.DIST || path.join(__dirname, '..');
const PORT = 9700 + Math.floor(Math.random() * 250);
const BASE = 'http://127.0.0.1:' + PORT + '/';
const EMAIL = process.env.SMOKE_EMAIL || '2033855837@qq.com';
const PASSWORD = process.env.SMOKE_PASSWORD || 'mm2022';

function loadPuppeteer() {
  const c = ['/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core', 'puppeteer-core', 'puppeteer'];
  for (const m of c) { try { return require(m); } catch (e) {} }
  throw new Error('puppeteer-core 不可用');
}
const CHROME = require('../tests/smoke/chrome_path.cjs').resolveChrome();

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.md': 'text/markdown' };
function serve() {
  return new Promise((res) => {
    const srv = http.createServer((req, rsp) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
      const fp = path.join(DIST, p);
      if (!fp.startsWith(path.resolve(DIST)) || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) {
        rsp.writeHead(404); rsp.end('nf'); return;
      }
      rsp.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
      fs.createReadStream(fp).pipe(rsp);
    });
    srv.listen(PORT, '127.0.0.1', () => res(srv));
  });
}

const out = [];
let fails = 0;
function check(id, name, cond, detail) {
  const line = (cond ? '[PASS] ' : '[FAIL] ') + id + ' ' + name + (cond ? '' : ' | ' + String(detail == null ? '' : detail).slice(0, 300));
  out.push(line); console.log(line);
  if (!cond) fails++;
  return !!cond;
}

(async () => {
  const srv = await serve();
  const puppeteer = loadPuppeteer();
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'], protocolTimeout: 600000
  });
  const p = await browser.newPage();
  await p.setViewport({ width: 1440, height: 900 });
  const pageErrs = [];
  p.on('pageerror', e => pageErrs.push(String((e && e.message) || e)));

  /* fn_node_copy 页内桩：捕获 p_renames、按 dry_run/实跑返回固定结果；window.__MOCK_CONFLICT 切冲突场景 */
  await p.evaluateOnNewDocument(() => {
    window.__COPY_CALLS = [];
    window.__MOCK_CONFLICT = false;
    const of = window.fetch;
    window.fetch = function (url, opts) {
      const u = String(url);
      if (u.indexOf('/rpc/fn_node_copy') >= 0) {
        let body = {};
        try { body = JSON.parse((opts && opts.body) || '{}'); } catch (e) {}
        window.__COPY_CALLS.push({ dry: !!body.p_dry_run, renames: body.p_renames === undefined ? 'undef' : body.p_renames, node: body.p_node });
        const dry = !!body.p_dry_run;
        const resp = dry
          ? { nodeCount: 2, blockCount: 3, conflicts: window.__MOCK_CONFLICT ? [{ node: body.p_node, number: 'B361-1', conflictTitle: '既有同号节点' }] : [] }
          : { copied: true, nodeCount: 2, blockCount: 3, rootId: body.p_node };
        return Promise.resolve(new Response(JSON.stringify(resp), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }
      return of.apply(this, arguments);
    };
  });

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const wf = async (fn, timeout, arg) => { try { await p.waitForFunction(fn, { timeout }, arg); return true; } catch (e) { return false; } };

  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const booted = await wf(() => !!(window.ZF_API && window.ZF_MOD), 60000);
  check('T0', '壳就绪（ZF_API+ZF_MOD）', booted);

  /* ---------- OBS-B357-1：锁屏态预注入提示块 → 登录 → 计时清场 ---------- */
  await p.evaluate(() => {
    const host = document.body;
    let btn = document.createElement('button'); btn.id = 'zfB355Do'; btn.disabled = true; host.appendChild(btn);
    let msg = document.createElement('div'); msg.id = 'zfB355Msg'; msg.textContent = '登录后可使用云端链接清单'; host.appendChild(msg);
  });
  const t0 = Date.now();
  await wf(() => !!document.querySelector('#lockEmailInput'), 30000);
  await p.evaluate((em, pw) => {
    const e = document.querySelector('#lockEmailInput'), w = document.querySelector('#lockPasswordInput');
    if (e) { e.value = em; e.dispatchEvent(new Event('input', { bubbles: true })); }
    if (w) { w.value = pw; w.dispatchEvent(new Event('input', { bubbles: true })); }
  }, EMAIL, PASSWORD);
  await p.evaluate(() => { const b = document.querySelector('#unlockBtn'); if (b) b.click(); });
  /* 清空时刻 = 提示文本变为非 HINT_LOGIN 的最早采样点（从点击登录起计时）。
     必须先测清空再等解锁——body.zf-locked 解除发生在 boot() 全量装载之后（约 6s），
     先等解锁再测会把「登录瞬间已清」误测成「解锁时刻才清」（首轮实踩）。 */
  let clearMs = -1;
  const poll0 = Date.now();
  while (Date.now() - poll0 < 25000) {
    const cleared = await p.evaluate(() => {
      const m = document.querySelector('#zfB355Msg');
      return m ? (m.textContent || '').trim() !== '登录后可使用云端链接清单' : true;
    });
    if (cleared) { clearMs = Date.now() - t0; break; }
    await sleep(120);
  }
  const unlocked = await wf(() => !document.body.classList.contains('zf-locked'), 120000);
  check('T10a', '登录完成（锁解除）', unlocked);
  check('T10b', '登录提示即刻清空（≤2000ms；QA 实测修前 7500~8900ms）', clearMs >= 0 && clearMs <= 2000, 'clearMs=' + clearMs);

  /* 等仪表盘与模块加载收敛 */
  await wf(() => document.querySelector('#page-dashboard') && document.querySelector('#page-dashboard').classList.contains('active'), 90000);
  await wf(() => window.ZF_B366 && window.ZF_B366.ready === true, 90000).then(ok => check('T0b', 'mod-b366 就绪', ok));
  await sleep(1500);

  /* ---------- M2-F10：stats-grid 计数可点明细 ---------- */
  const dashInfo = await p.evaluate(() => {
    const d = window.ZF_MOD.api.D;
    return { pendLen: (d.pending || []).length, nodeLen: (d.active || []).length };
  });
  /* 待确认卡：点击展开 */
  const clickCard = async (label) => {
    return p.evaluate((lb) => {
      const cards = Array.from(document.querySelectorAll('#page-dashboard .stats-grid .stat-card'));
      const c = cards.find(x => { const s = x.querySelector('.stat-copy span'); return s && s.textContent.trim() === lb; });
      if (!c) return false;
      c.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = c.getBoundingClientRect();
      c.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }));
      return true;
    }, label);
  };
  check('T1a', '点击「待确认问题」卡', await clickCard('待确认问题'));
  const panelOK = await wf(() => !!document.querySelector('#zfB366Panel'), 8000);
  check('T1b', '明细面板展开', panelOK);
  const pendItems = await p.evaluate(() => document.querySelectorAll('#zfB366Panel .zf-b366-item').length);
  if (dashInfo.pendLen > 0) {
    check('T1c', '待确认条目数与 D.pending 同源一致', pendItems === dashInfo.pendLen, 'panel=' + pendItems + ' D=' + dashInfo.pendLen);
  } else {
    const emptyTxt = await p.evaluate(() => { const e = document.querySelector('#zfB366Panel .zf-b366-empty'); return e ? e.textContent : ''; });
    check('T1c', '空态文案（库内无待确认）', emptyTxt.indexOf('没有') >= 0, emptyTxt);
  }
  /* 面板标题计数与卡片 strong 同源 */
  const cntMatch = await p.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('#page-dashboard .stats-grid .stat-card'));
    const c = cards.find(x => { const s = x.querySelector('.stat-copy span'); return s && s.textContent.trim() === '待确认问题'; });
    const strong = c && c.querySelector('strong') ? c.querySelector('strong').textContent.trim() : '?';
    const pc = document.querySelector('#zfB366Panel .zf-b366-panel-count');
    return pc ? pc.textContent.indexOf(strong) >= 0 : false;
  });
  check('T1d', '面板计数与卡片计数同源', cntMatch);
  /* 条目跳转（有条目时点第一条） */
  if (dashInfo.pendLen > 0) {
    await p.evaluate(() => { const it = document.querySelector('#zfB366Panel .zf-b366-item'); if (it) it.click(); });
    await sleep(2500);
    const jumped = await p.evaluate(() => {
      const k = document.querySelector('#page-knowledge'), pd = document.querySelector('#page-pending');
      return !!((k && k.classList.contains('active')) || (pd && pd.classList.contains('active')));
    });
    check('T2', '条目点击跳转（节点页或待确认页激活）', jumped);
    await p.evaluate(() => { const n = document.querySelector('.nav-item[data-route="dashboard"]'); if (n) n.click(); });
    await sleep(1200);
  }
  /* 再点同卡收起 */
  await clickCard('待确认问题');
  await sleep(400);
  const collapsed = await p.evaluate(() => !document.querySelector('#zfB366Panel'));
  check('T3', '再点同卡收起面板', collapsed);
  /* 空态（本机置空 D.pending，不动库） */
  await p.evaluate(() => { window.ZF_MOD.api.D.pending = []; });
  await clickCard('待确认问题');
  await sleep(400);
  const emptyTxt2 = await p.evaluate(() => { const e = document.querySelector('#zfB366Panel .zf-b366-empty'); return e ? e.textContent : ''; });
  check('T4', '空态文案（本机置空 D.pending）', emptyTxt2.indexOf('没有') >= 0, emptyTxt2);
  await p.evaluate(() => { const x = document.querySelector('#zfB366Panel [data-zf-b366-act="close"]'); if (x) x.click(); });
  /* 知识节点卡可点、项目卡不响应 */
  await clickCard('知识节点');
  await sleep(400);
  const nodeItems = await p.evaluate(() => document.querySelectorAll('#zfB366Panel .zf-b366-item').length);
  check('T5', '知识节点卡展开（条目数=active 节点数）', nodeItems === dashInfo.nodeLen, 'panel=' + nodeItems + ' D=' + dashInfo.nodeLen);
  await clickCard('知识节点'); await sleep(300);
  await clickCard('项目与实战案例');
  await sleep(300);
  const projNoPanel = await p.evaluate(() => !document.querySelector('#zfB366Panel'));
  check('T6', '项目卡（硬编码 0、无同源口径）不响应', projNoPanel);

  /* ---------- BUG-302：复制编号自动后缀 + 预检文案 ---------- */
  const node = await p.evaluate(() => {
    const d = window.ZF_MOD.api.D;
    const n = (d.active || []).find(x => x.number);
    return n ? { id: n.id, number: String(n.number) } : null;
  });
  check('T20a', '取到带编号节点', !!node, JSON.stringify(node));
  if (node) {
    await p.evaluate((id) => { window.ZF_MOD.api.openNode(id); }, node.id);
    await sleep(2500);
    /* 打开复制弹窗（b91 注入的入口按钮） */
    const opened = await wf(() => { const b = document.querySelector('[data-b91-act="copy-open"]'); if (b) { b.click(); return true; } return false; }, 15000);
    check('T20b', '复制弹窗打开', opened);
    /* 等预检渲染并修补（liveCopyProbe dry_run 桩即回） */
    const planPatched = await wf(() => {
      const pl = document.querySelector('#zfB91CopyPlan');
      return !!(pl && pl.textContent.indexOf('-副本') >= 0 && pl.textContent.indexOf('编号无重号，可直接复制') < 0);
    }, 15000);
    const planTxt = await p.evaluate(() => { const pl = document.querySelector('#zfB91CopyPlan'); return pl ? pl.textContent : ''; });
    check('T20', '预检文案如实化（含自动命名预告、不含旧「无重号」措辞）', planPatched, planTxt.slice(0, 160));
    /* 确认复制 → 桩捕获 p_renames */
    await p.evaluate(() => { const b = document.querySelector('[data-b91-act="copy-confirm"]'); if (b) b.click(); });
    await sleep(3000);
    const realCalls = await p.evaluate(() => window.__COPY_CALLS.filter(c => !c.dry));
    const last = realCalls[realCalls.length - 1];
    const expect = {}; expect[node.id] = { number: node.number + '-副本' };
    check('T21', '实跑自动注入「-副本」renames', !!(last && last.renames && last.renames[node.id] && last.renames[node.id].number === node.number + '-副本'),
      JSON.stringify(last && last.renames) + ' expect ' + JSON.stringify(expect));
    /* conflicts 场景不干预（b91 用户改名流程原样）。
       注意：liveCopyProbe（开窗 dry_run）只 renderCopyPlan、不写 ctx.pre，
       必须先点「预检」（doCopyPrecheck 才写 ctx.pre）让 conflicts 进入 doCopy 判定，
       否则确认时 conflicts 为空、b91 改名流根本不会触发（首轮实测实踩）。 */
    await p.evaluate(() => { window.__MOCK_CONFLICT = true; window.__COPY_CALLS = []; });
    await p.evaluate((id) => { window.ZF_MOD.api.openNode(id); }, node.id);
    await sleep(2000);
    await wf(() => { const b = document.querySelector('[data-b91-act="copy-open"]'); if (b) { b.click(); return true; } return false; }, 15000);
    await p.evaluate(() => { const b = document.querySelector('[data-b91-act="copy-precheck"]'); if (b) b.click(); });
    await wf(() => { const pl = document.querySelector('#zfB91CopyPlan'); return !!(pl && pl.textContent.indexOf('重号') >= 0); }, 15000);
    const renameVisible = await p.evaluate(() => !!document.querySelector('#zfB91CopyNewNumber'));
    check('T22a', '重号场景改名输入框仍在（b91 流程原样）', renameVisible);
    await p.evaluate(() => { const b = document.querySelector('[data-b91-act="copy-confirm"]'); if (b) b.click(); });
    await sleep(3000);
    const cCalls = await p.evaluate(() => window.__COPY_CALLS.filter(c => !c.dry));
    const cLast = cCalls[cCalls.length - 1];
    /* b91 改名流程：renames 来自用户输入框（预填值=冲突编号「B361-1」+'-副本'），
       b366 不得覆盖也不得清空——断言值须等于输入框预填值，而非源编号自动后缀「4-副本」 */
    check('T22b', '重号场景 renames 走用户改名流（b366 未干预）',
      !!(cLast && cLast.renames && cLast.renames[node.id] && cLast.renames[node.id].number === 'B361-1-副本'),
      JSON.stringify(cLast && cLast.renames));
  }

  check('T90', '零未捕获异常（pageerror）', pageErrs.length === 0, pageErrs.slice(0, 3).join(' ; '));

  await browser.close();
  srv.close();
  console.log(fails === 0 ? 'SMOKE_B366 ALL PASS (' + out.length + ' checks)' : 'SMOKE_B366 FAILS: ' + fails + '/' + out.length);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
