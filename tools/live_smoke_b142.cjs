/* live_smoke_b142.cjs —— 批次142 线上实测（真实登录 https://mumu-work.github.io/personal-kb/）
   BUG-226 三路径深链 + BUG-236 双态横幅。只读操作（打开页面/history.back），不造数。
   L1 路径A 全新会话整页深链 → 详情 active + hash 保持 + 标题正确
   L2 路径B 详情页刷新 → 详情仍 active
   L3 路径C 详情→侧栏 knowledge→history.back() → 详情重放 active + hash 恢复 + probe.replay.fired≥1
   L4 双态（归档+已删除）项目 → 详情页横幅恰 1 条且为删除态口径（无夹具则如实 SKIP 不判绿）
   L5 全程零未捕获 JS 异常
   跑法：node tools/live_smoke_b142.cjs */
'use strict';
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const BASE = process.env.SMOKE_BASE || 'https://mumu-work.github.io/personal-kb/';
const EMAIL = process.env.SMOKE_EMAIL || '2033855837@qq.com';
const PASSWORD = process.env.SMOKE_PASSWORD || 'mm2022';
const CHROME = process.env.SMOKE_CHROME || '/usr/bin/chromium-browser';
const out = [], errs = [], consoles = [];
function ok(name, cond, detail) {
  out.push((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : (detail ? ' | ' + String(detail).slice(0, 500) : '')));
}
function wait(ms) { return new Promise(r => setTimeout(r, ms)); }
(async () => {
  const b = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1440,900']
  });
  const p = await b.newPage();
  await p.setViewport({ width: 1440, height: 900 });
  p.on('pageerror', e => errs.push(String(e && e.message || e)));
  p.on('console', m => { const t = m.text(); if (/b139|warn|error/i.test(t)) consoles.push(m.type() + ': ' + t.slice(0, 200)); });
  const dbg = async (tag) => {
    try {
      const d = await p.evaluate(() => ({
        hash: location.hash, locked: document.body.classList.contains('zf-locked'),
        m6: typeof window.ZF_M6, b139: typeof window.ZF_B139,
        probe: window.ZF_B139 ? window.ZF_B139.probe() : null
      }));
      out.push('DBG ' + tag + ' ' + JSON.stringify(d).slice(0, 700));
    } catch (e) { out.push('DBG ' + tag + ' evaluate failed: ' + e.message); }
  };
  const wf = async (fn, ms, arg) => {
    try { await p.waitForFunction(fn, { timeout: ms || 60000, polling: 500 }, arg); return true; }
    catch (e) { out.push('DBG wf 早败: ' + String(e && e.message || e).slice(0, 160)); return false; }
  };
  /* 模块链为 43 个顺序 script，github.io 慢链路上 b139（链尾）实测 +109s 就位；
     整页加载/刷新都会重启链，每个依赖 b139 的断言前必须先等它就位 */
  const waitB139 = async (ms) => wf(() =>
    typeof window.ZF_B139 === 'object' && window.ZF_B139.version === 'b139' &&
    !!(window.ZF_B139.probe && window.ZF_B139.probe().replay), ms || 600000);
  const detailState = () => p.evaluate(() => {
    const pg = document.querySelector('#page-project-detail');
    const act = pg && pg.classList.contains('active');
    const t = document.querySelector('#projectPageTitle');
    return {
      hash: location.hash, active: !!act,
      dashActive: !!document.querySelector('#page-dashboard.active'),
      title: t ? t.textContent.trim() : null,
      nArc: document.querySelectorAll('#zfM6xArchiveBanner').length,
      nOwn: document.querySelectorAll('#zfB139DeletedBanner').length
    };
  });
  try {
    /* ---------- 登录（口径同 tests/smoke/smoke.cjs） ---------- */
    await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 300000 });
    const gate = await wf(() => !!(window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput')), 240000);
    ok('L0 登录门控就绪', gate);
    if (gate) {
      await p.type('#lockEmailInput', EMAIL);
      await p.type('#lockPasswordInput', PASSWORD);
      await p.click('#unlockBtn');
    }
    let unlocked = gate ? await wf(() => !document.body.classList.contains('zf-locked'), 900000) : false;
    if (gate && !unlocked) unlocked = await wf(() => !document.body.classList.contains('zf-locked'), 300000);
    ok('L0b 登录解锁（zf-locked 解除）', unlocked);

    /* ---------- 夹具现查（不造数）：活跃项目 + 双态项目 ---------- */
    const fx = unlocked ? await p.evaluate(async () => {
      const rows = await window.ZF_API.projects();
      const act = rows.find(r => !r.archived_at && !r.deleted_at);
      const dual = rows.find(r => r.archived_at && r.deleted_at);
      return { total: rows.length,
        act: act ? { id: act.id, name: act.name } : null,
        dual: dual ? { id: dual.id, name: dual.name } : null };
    }) : null;
    ok('L0c 项目夹具现查（活跃项目存在）', !!(fx && fx.act), JSON.stringify(fx));
    const b139ok0 = await waitB139();
    ok('L0d b139 模块链就位（含 replay 探针）', b139ok0);

    if (unlocked && fx && fx.act) {
      const A = fx.act;
      /* ---------- L1 路径A：全新会话整页深链 ---------- */
      await p.goto('about:blank');
      await p.goto(BASE + '#project-detail/' + A.id, { waitUntil: 'domcontentloaded', timeout: 300000 });
      await waitB139();
      const a1 = await wf((id) => {
        const pg = document.querySelector('#page-project-detail');
        const t = document.querySelector('#projectPageTitle');
        return !!(pg && pg.classList.contains('active') &&
          location.hash.indexOf('#project-detail/' + id) === 0 &&
          t && t.textContent.trim().length > 1 && t.textContent.trim() !== '项目档案');
      }, 120000, A.id);
      const s1 = await detailState();
      if (!a1) await dbg('L1');
      ok('L1 路径A 整页深链 → 详情 active + hash 保持 + 标题=' + A.name,
        a1 && s1.title === A.name, JSON.stringify(s1));

      /* ---------- L2 路径B：详情页刷新 ---------- */
      await p.reload({ waitUntil: 'domcontentloaded', timeout: 300000 });
      await waitB139();
      const b2 = await wf((id) => {
        const pg = document.querySelector('#page-project-detail');
        const t = document.querySelector('#projectPageTitle');
        return !!(pg && pg.classList.contains('active') &&
          location.hash.indexOf('#project-detail/' + id) === 0 &&
          t && t.textContent.trim().length > 1 && t.textContent.trim() !== '项目档案');
      }, 120000, A.id);
      const s2 = await detailState();
      if (!b2) await dbg('L2');
      ok('L2 路径B 详情页刷新 → 详情仍 active + 标题正确', b2 && s2.title === A.name, JSON.stringify(s2));

      /* ---------- L3 路径C：详情→#knowledge→history.back() ---------- */
      const nodeId = await p.evaluate(async () => {
        const A2 = (window.ZF_MOD && window.ZF_MOD.api && window.ZF_MOD.api.API) || window.ZF_API;
        const ns = await A2.nodes();
        const live = ns.filter(n => !n.deleted_at);
        return live.length ? live[0].id : null;
      });
      if (nodeId) await p.evaluate(id => window.ZF_MOD.api.openNode(id), nodeId);
      const kw = await wf(() => {
        const pg = document.querySelector('#page-knowledge');
        return !!(pg && pg.classList.contains('active') && location.hash.indexOf('#knowledge') === 0);
      }, 90000);
      await p.evaluate(() => history.back());
      const c1 = await wf((id) => {
        const pg = document.querySelector('#page-project-detail');
        const t = document.querySelector('#projectPageTitle');
        return !!(pg && pg.classList.contains('active') &&
          location.hash.indexOf('#project-detail/' + id) === 0 &&
          t && t.textContent.trim().length > 1 && t.textContent.trim() !== '项目档案');
      }, 60000, A.id);
      await wait(800);
      const s3 = await detailState();
      const pr3 = await p.evaluate(() => window.ZF_B139 ? window.ZF_B139.probe() : null);
      ok('L3 路径C 详情→knowledge→back → 详情重放 active + hash 恢复 + replay.fired≥1',
        kw && c1 && s3.title === A.name && !!(pr3 && pr3.replay && pr3.replay.fired >= 1),
        JSON.stringify({ kw, s3, replay: pr3 && pr3.replay }));

      /* ---------- L4 双态横幅（有夹具才测） ---------- */
      if (fx.dual) {
        await p.evaluate((id) => window.ZF_M6.openDetail(id), fx.dual.id);
        const d1 = await wf(() => {
          const a = document.querySelector('#zfM6xArchiveBanner');
          const o = document.querySelector('#zfB139DeletedBanner');
          const txt = ((a && a.textContent) || '') + ((o && o.textContent) || '');
          return txt.indexOf('已删除') >= 0;
        }, 60000);
        await wait(800);
        const s4 = await detailState();
        const txt = await p.evaluate(() => {
          const a = document.querySelector('#zfM6xArchiveBanner');
          const o = document.querySelector('#zfB139DeletedBanner');
          return ((a && a.textContent) || '') + '|' + ((o && o.textContent) || '');
        });
        ok('L4 双态项目 → 横幅恰 1 条且删除态口径（' + fx.dual.name + '）',
          d1 && (s4.nArc + s4.nOwn) === 1 && txt.indexOf('已删除') >= 0 && txt.indexOf('归档不失效') < 0,
          JSON.stringify({ nArc: s4.nArc, nOwn: s4.nOwn, txt: txt.slice(0, 160) }));
      } else {
        out.push('SKIP L4 产库无归档+已删除双态项目夹具（如实跳过，未判绿）');
      }
    }
    if (consoles.length) out.push('DBG consoles: ' + JSON.stringify(consoles.slice(0, 10)));
    /* ---------- L5 零 JS 异常 ---------- */
    ok('L5 全程零未捕获 JS 异常', errs.length === 0, errs.join(' | '));
  } catch (e) {
    ok('FATAL 异常中断', false, String(e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(out.join('\n'));
  const fails = out.filter(l => l.indexOf('FAIL') === 0).length;
  console.log(fails === 0 ? 'LIVE_SMOKE_PASS' : ('LIVE_SMOKE_FAILS=' + fails));
  process.exit(fails === 0 ? 0 : 1);
})();
