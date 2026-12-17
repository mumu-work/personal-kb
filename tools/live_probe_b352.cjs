#!/usr/bin/env node
/* tools/live_probe_b352.cjs — 批352 线上只读实测探针（BUG-293/294/295/296/297 五项 + 防回归）
 *
 * 用法：node tools/live_probe_b352.cjs
 *   CP1 BUG-295 M4-F14 全局搜索：面试问答命中行的「前往：」文案应为「问题详情」（不得为「搜索结果」）
 *   CP2 BUG-296 M5-F12 通用事件流水：状态变更流水面板不得出现误导性「共 0 条 / 暂无状态变更记录」
 *   CP3 BUG-293 M1-F12 全库体检：各分组计数可点开明细清单 → 点条目跳转对应节点
 *   CP4 BUG-294 M3-F24 右侧栏/快照卡：320px 快照页 scrollWidth ≤ clientWidth；1440px 模块页右栏 ∈[280,320]
 *   CP5 BUG-297 M6-F07 产出物：两次冷启动首渲染不得出现「需 SQL #30 支持」陈旧预展文案
 *   CP6 防回归：搜索命中跳转可用（BUG-253/295 域）、≤1380px 大纲仍收起（拍板项）、事件面板仍有行渲染
 *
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
const out = [];
function ok(id, name, cond, detail) {
  const line = (cond ? '[PASS] ' : '[FAIL] ') + id + ' ' + name +
    (cond ? '' : ' | ' + String(detail == null ? '' : detail).slice(0, 500));
  out.push(line); console.log(line); if (!cond) fails++; return !!cond;
}
function info(id, name, detail) {
  const line = '[INFO] ' + id + ' ' + name + ' | ' + String(detail == null ? '' : detail).slice(0, 500);
  out.push(line); console.log(line);
}
function loadPuppeteer() {
  for (const c of ['/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core', 'puppeteer-core', 'puppeteer']) {
    try { return require(c); } catch (e) { /* next */ }
  }
  throw new Error('puppeteer-core 不可用');
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 登录（锁屏卡 → 解锁 → 等 ZF_MOD.ready） */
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

/* 装「陈旧文案」观测器：任何把 'SQL #30' 写进 DOM 的动作都记下来（含首渲染竞态窗口） */
async function installStaleWatcher(p) {
  await p.evaluate(() => {
    window.__B352_STALE = [];
    window.__B352_SEQ = [];
    if (window.__B352_OBS) { window.__B352_OBS.disconnect(); window.__B352_OBS = null; }
    if (window.__B352_SAMPLER) { clearInterval(window.__B352_SAMPLER); window.__B352_SAMPLER = null; }
    var mo = new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        var nodes = [];
        if (m.addedNodes) Array.prototype.slice.call(m.addedNodes).forEach(function (n) { nodes.push(n); });
        if (m.target && m.target.nodeType === 3 && m.target.parentNode) nodes.push(m.target.parentNode);
        nodes.forEach(function (n) {
          var t = (n && n.textContent) || '';
          if (t.indexOf('SQL #30') >= 0) {
            window.__B352_STALE.push({ t: t.slice(0, 160), at: Date.now() });
          }
        });
      });
    });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    window.__B352_OBS = mo;
    /* 产出物区文本序列采样（100ms 一次，去重相邻）——抓首渲染竞态窗口 */
    window.__B352_SAMPLER = setInterval(function () {
      var el = document.querySelector('#zfM6xDelivSecDb') || document.querySelector('#zfM6xDelivSec');
      var t = el ? String(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120) : '';
      var seq = window.__B352_SEQ;
      if (!seq.length || seq[seq.length - 1].t !== t) seq.push({ t: t, at: Date.now() });
    }, 100);
  });
}

/* 导航：用外壳 ZF_UI.navigate（app.js 内部已包装），并校验目标页确实可见 */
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

/* 轮询等待条件成立（替代固定 sleep：线上数据/模块加载时延波动大，固定等待会误判） */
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
    console.log('== 批352 线上实测探针开始 ' + new Date().toISOString() + ' 站点：' + BASE + ' ==');
    await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 300000 });
    await installStaleWatcher(p);
    await login(p);

    /* ---------- CP1 BUG-295：搜索面试问答命中的 dest 文案 ---------- */
    {
      const term = await p.evaluate(async () => {
        try {
          const r = await window.ZF_API.ivSearch('a');
          const items = (r && Array.isArray(r.items)) ? r.items : [];
          for (const it of items) {
            const t = String(it.question || it.title || '');
            if (t.length >= 2) return t.slice(0, 6);
          }
          if (items.length) return String(items[0].question || '').slice(0, 6);
        } catch (e) {}
        return '';
      });
      const navOk = await navTo(p, 'search', '#page-search');
      info('CP1', '搜索页导航', 'navOk=' + navOk + ' term=' + JSON.stringify(term));
      if (!term) {
        info('CP1', '面试检索词', '未取到可用面试检索词，跳过渲染断言');
      } else {
        await p.evaluate(t => {
          const inp = document.querySelector('#mainSearchInput');
          if (!inp) return;
          inp.focus();
          inp.value = t;
          inp.dispatchEvent(new Event('input', { bubbles: true }));
        }, term);
        await waitFor(p, () => document.querySelectorAll('#searchResults .search-result:not([data-zf-tpl])').length > 0,
          60000, 'CP1 搜索结果渲染');
        const rows = await p.evaluate(() => {
          const res = [];
          document.querySelectorAll('#searchResults .search-result').forEach(el => {
            if (el.hasAttribute('data-zf-tpl')) return;
            const badge = el.querySelector('.result-title .badge');
            const path = el.querySelector('.result-path span');
            res.push({
              type: badge ? badge.textContent.trim() : '',
              path: path ? path.textContent.trim() : ''
            });
          });
          return res;
        });
        const ivRows = rows.filter(r => r.type === '面试问题' || r.type === '问答');
        info('CP1', '命中行样本', JSON.stringify(rows.slice(0, 8)));
        ok('CP1', '检索到面试问答命中行（用例前提）', ivRows.length > 0, 'rows=' + rows.length);
        if (ivRows.length) {
          const bad = ivRows.filter(r => r.path.indexOf('问题详情') < 0);
          ok('CP1', '面试问答命中行「前往：问题详情」（BUG-295）', bad.length === 0,
            '异常行=' + JSON.stringify(bad.slice(0, 3)));
        }
      }
    }

    /* ---------- CP2 BUG-296：状态变更流水面板计数口径 ---------- */
    {
      const navOk = await navTo(p, 'snapshots', '#page-snapshots');
      info('CP2', '快照页导航', 'navOk=' + navOk);
      await p.evaluate(() => {
        const btn = document.querySelector('#page-snapshots .subnav-btn[data-tab-target="events"]');
        if (btn) btn.click();
      });
      await waitFor(p, () => {
        const c = document.querySelector('#zfFlowCount');
        return !!(c && c.textContent.trim());
      }, 60000, 'CP2 事件流水面板读数就绪');
      const st = await p.evaluate(() => {
        const cnt = document.querySelector('#zfFlowCount');
        const empty = document.querySelector('#zfFlowEmpty');
        const bar = document.querySelector('#zfB205FlowBar');
        const rows = document.querySelectorAll('#page-snapshots [data-tab-panel-id="events"] .event-row:not([data-zf-tpl])').length;
        let probe = null;
        try { probe = window.ZF_B205 ? window.ZF_B205.probe() : null; } catch (e) { probe = { err: String(e) }; }
        let devLen = -1;
        try { devLen = (window.ZF_MOD && window.ZF_MOD.api && window.ZF_MOD.api.D && window.ZF_MOD.api.D.events) ? window.ZF_MOD.api.D.events.length : -1; } catch (e) {}
        return {
          count: cnt ? cnt.textContent.trim() : null,
          empty: empty ? empty.textContent.trim() : null,
          bar: bar ? bar.textContent.trim() : null,
          rows: rows, probe: probe, devLen: devLen,
          visible: (function () { const el = document.querySelector('#page-snapshots'); return el ? el.classList.contains('active') : false; })()
        };
      });
      info('CP2', '事件流水面板读数', JSON.stringify(st));
      ok('CP2', '快照页确实处于可见激活态（用例前提）', st.visible === true, 'visible=' + st.visible);
      ok('CP2', '状态变更流水面板不出现误导性「共 0 条」计数', !(st.count && /共\s*0\s*条/.test(st.count)),
        'count=' + st.count);
      ok('CP2', '空态不得声称「暂无状态变更记录」（窗口非全量时）',
        !(st.empty && st.empty.indexOf('暂无状态变更记录') >= 0 && st.probe && st.probe.atEnd === false),
        'empty=' + st.empty + ' atEnd=' + (st.probe && st.probe.atEnd));
      ok('CP2', '存在「加载更早」扩窗入口或见底说明', !!(st.bar && /加载更早|已到最早记录/.test(st.bar)),
        'bar=' + st.bar);
      ok('CP2', '事件窗口基线为 200 条（批352）', st.devLen >= 200, 'devLen=' + st.devLen);
    }

    /* ---------- CP3 BUG-293：全库体检条带计数可点开明细 ---------- */
    {
      const navOk = await navTo(p, 'dashboard', '#page-dashboard');
      /* 等体检条带被 mod-b352 重铺成 chip（模块脚本加载有抖动，最多等 120s） */
      await waitFor(p, () => document.querySelectorAll('#page-dashboard .coverage-strip [data-zf-b352-act="open"]').length >= 7,
        120000, 'CP3 体检条带 chip 渲染');
      const cov = await p.evaluate(() => {
        const sc = document.querySelector('#page-dashboard .coverage-strip');
        if (!sc) return null;
        const chips = sc.querySelectorAll('[data-zf-b352-act="open"]');
        return {
          text: sc.textContent.trim().slice(0, 300),
          clickable: chips.length,
          chipLabels: Array.prototype.slice.call(chips).map(c => c.textContent.trim()),
          visible: (function () { const el = document.querySelector('#page-dashboard'); return el ? el.classList.contains('active') : false; })()
        };
      });
      info('CP3', '体检条带读数', JSON.stringify(cov));
      ok('CP3', '首页处于可见激活态（用例前提）', !!cov && cov.visible === true, 'visible=' + (cov && cov.visible));
      ok('CP3', '体检条带各分组计数为可点元素（BUG-293）', !!cov && cov.clickable >= 7,
        'clickable=' + (cov && cov.clickable) + ' labels=' + JSON.stringify(cov && cov.chipLabels));
      if (cov && cov.clickable > 0) {
        const opened = await p.evaluate(() => {
          const el = document.querySelector('#page-dashboard .coverage-strip [data-zf-b352-act="open"]');
          if (!el) return { clicked: false };
          el.click();
          return { clicked: true, act: el.getAttribute('data-zf-b352-act'), key: el.getAttribute('data-zf-b352-key'), label: el.textContent.trim() };
        });
        await waitFor(p, () => !!document.querySelector('.zfmod-backdrop'), 15000, 'CP3 明细弹层打开');
        const modal = await p.evaluate(() => {
          const m = document.querySelector('.zfmod-backdrop');
          if (!m) return null;
          const body = m.querySelector('.zfmod-body');
          const items = body ? body.querySelectorAll('[data-zf-b352-act="jump"]').length : 0;
          const first = body ? body.querySelector('[data-zf-b352-act="jump"]') : null;
          return {
            title: m.querySelector('h2') ? m.querySelector('h2').textContent.trim() : '',
            items: items,
            firstText: first ? first.textContent.trim().slice(0, 80) : '',
            bodyText: body ? body.textContent.trim().slice(0, 160) : ''
          };
        });
        info('CP3', '明细弹层读数', JSON.stringify({ opened, modal }));
        ok('CP3', '点击计数弹出明细清单（条目 ≥1）', !!modal && modal.items > 0,
          'items=' + (modal && modal.items) + ' body=' + (modal && modal.bodyText));
        if (modal && modal.items > 0) {
          const jumped = await p.evaluate(() => {
            const it = document.querySelector('.zfmod-backdrop [data-zf-b352-act="jump"]');
            if (!it) return { clicked: false };
            it.click();
            return { clicked: true, key: it.getAttribute('data-zf-b352-key') };
          });
          await waitFor(p, () => {
            const ids = Array.prototype.slice.call(document.querySelectorAll('.page.active')).map(e => e.id).join(',');
            return !document.querySelector('.zfmod-backdrop') && ids && !/dashboard/.test(ids);
          }, 25000, 'CP3 条目点击后跳转');
          const after = await p.evaluate(() => ({
            active: Array.prototype.slice.call(document.querySelectorAll('.page.active')).map(e => e.id).join(','),
            hash: location.hash,
            modalOpen: !!document.querySelector('.zfmod-backdrop')
          }));
          info('CP3', '条目点击后跳转读数', JSON.stringify({ jumped, after }));
          ok('CP3', '点击明细条目跳转对应节点（离开弹层并进入知识页）',
            jumped.clicked && !after.modalOpen && /knowledge|module/.test(after.active + after.hash),
            'after=' + JSON.stringify(after));
        }
      }
    }

    /* ---------- CP4 BUG-294：320px 快照页溢出 + 1440px 右栏宽度 + 窄屏拍板项 ---------- */
    {
      await p.setViewport({ width: 320, height: 720 });
      await sleep(600);
      const navOk = await navTo(p, 'snapshots', '#page-snapshots');
      /* 切到「进度快照」页签——快照卡只在该页签可见（events 页签下快照卡宽 0，量不到真实溢出） */
      await p.evaluate(() => {
        const btn = document.querySelector('#page-snapshots .subnav-btn[data-tab-target="snapshots"]');
        if (btn) btn.click();
      });
      await sleep(2500);
      const narrow = await p.evaluate(() => {
        const de = document.documentElement;
        const page = document.querySelector('#page-snapshots');
        const offenders = [];
        if (page) {
          page.querySelectorAll('*').forEach(el => {
            const r = el.getBoundingClientRect();
            if (r.width > de.clientWidth + 1 && r.width > 0) {
              offenders.push({
                tag: el.tagName.toLowerCase(),
                cls: (el.className && String(el.className).slice(0, 50)) || '',
                w: Math.round(r.width), left: Math.round(r.left)
              });
            }
          });
        }
        const cards = Array.prototype.slice.call(document.querySelectorAll('#page-snapshots .snapshot-card'))
          .map(el => Math.round(el.getBoundingClientRect().width));
        return {
          active: page ? page.classList.contains('active') : false,
          clientWidth: de.clientWidth,
          scrollWidth: de.scrollWidth,
          bodyScrollWidth: document.body.scrollWidth,
          cardCount: cards.length,
          cardWidths: cards.slice(0, 6),
          offenders: offenders.slice(0, 8)
        };
      });
      info('CP4', '320px 快照页读数', JSON.stringify(narrow));
      ok('CP4', '320px 快照页已激活（用例前提）', narrow.active === true, 'active=' + narrow.active);
      ok('CP4', '320px 快照页已渲染快照卡（用例前提）', narrow.cardCount > 0, 'cardCount=' + narrow.cardCount);
      ok('CP4', '320px 快照页无文档级横向滚动（scrollWidth ≤ clientWidth）',
        narrow.scrollWidth <= narrow.clientWidth,
        'scrollWidth=' + narrow.scrollWidth + ' clientWidth=' + narrow.clientWidth +
        ' offenders=' + JSON.stringify(narrow.offenders));

      await p.setViewport({ width: 1440, height: 900 });
      await sleep(600);
      const navMod = await navTo(p, 'module', '#page-module');
      await sleep(2500);
      const wide = await p.evaluate(() => {
        const grid = document.querySelector('#page-module .module-home-grid');
        if (!grid) return null;
        const cs = getComputedStyle(grid);
        const kids = Array.prototype.slice.call(grid.children).map(el => {
          const r = el.getBoundingClientRect();
          return { cls: String(el.className).slice(0, 40), w: Math.round(r.width * 100) / 100 };
        });
        return {
          tpl: cs.gridTemplateColumns, kids: kids, gap: cs.gap,
          active: (function () { const el = document.querySelector('#page-module'); return el ? el.classList.contains('active') : false; })()
        };
      });
      info('CP4', '1440px 模块页右栏读数', JSON.stringify(wide));
      ok('CP4', '模块页已激活（用例前提）', !!(wide && wide.active), 'navOk=' + navMod + ' active=' + (wide && wide.active));
      const rightW = wide && wide.kids.length > 1 ? wide.kids[wide.kids.length - 1].w : null;
      ok('CP4', '1440px 模块页右栏宽度 ∈[280,320]',
        rightW != null && rightW >= 280 && rightW <= 320, 'rightW=' + rightW + ' tpl=' + (wide && wide.tpl));

      /* 防回归：≤1380px 收起大纲（用户拍板，决策卡 7719842958358399943） */
      await p.setViewport({ width: 1280, height: 900 });
      await sleep(800);
      const narrowOutline = await p.evaluate(() => {
        const op = document.querySelector('.outline-panel');
        return {
          outline: op ? getComputedStyle(op).display : 'none-found',
          knowledgeTpl: (function () {
            const kl = document.querySelector('.knowledge-layout');
            return kl ? getComputedStyle(kl).gridTemplateColumns : null;
          })()
        };
      });
      info('CP4', '1280px 大纲收起读数', JSON.stringify(narrowOutline));
      ok('CP4', '≤1380px 大纲仍收起（拍板项未回归）', narrowOutline.outline === 'none',
        'outline.display=' + narrowOutline.outline);
      await p.setViewport({ width: 1440, height: 900 });
      await sleep(600);
    }

    /* ---------- CP5 BUG-297：项目详情首渲染无陈旧预展文案（两次冷启动） ---------- */
    for (let round = 1; round <= 2; round++) {
      if (round === 2) {
        await p.setViewport({ width: 1440, height: 900 });
        await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 300000 });
        await installStaleWatcher(p);   /* 冷启动：观测器先于任何渲染装上 */
        await login(p);
      }
      const navOk = await navTo(p, 'projects', '#page-projects');
      await waitFor(p, () => document.querySelectorAll('#page-projects .zf-m6-row[data-zf-m6-open]').length > 0,
        90000, 'CP5 第' + round + '次冷启动项目列表渲染');
      const rowInfo = await p.evaluate(() => {
        const rows = document.querySelectorAll('#page-projects .zf-m6-row[data-zf-m6-open]');
        if (!rows.length) return { n: 0 };
        const r = rows[0];
        return { n: rows.length, id: r.getAttribute('data-zf-m6-open'), text: r.textContent.trim().slice(0, 60) };
      });
      info('CP5', '第' + round + '次冷启动项目列表', JSON.stringify({ navOk, rowInfo }));
      if (!rowInfo.n) {
        ok('CP5', '第' + round + '次冷启动：项目列表有可打开行（用例前提）', false, 'rows=0');
        continue;
      }
      await p.evaluate(() => {
        const r = document.querySelector('#page-projects .zf-m6-row[data-zf-m6-open]');
        if (r) r.click();
      });
      /* 打开详情后高频采样产出物区文本（抓首渲染竞态窗口） */
      let opened = false;
      try {
        await p.waitForFunction(() => {
          const el = document.querySelector('#zfM6Detail');
          return !!(el && el.querySelectorAll('.zf-m6-sec').length);
        }, { timeout: 90000 });
        opened = true;
      } catch (e) { opened = false; }
      /* 等「关键产出物」母区与产出物区（探测中占位 or 逐条追踪）就位——不再用固定 sleep 判成败 */
      const hasDelivSec = await waitFor(p, () => {
        const host = document.querySelector('#zfM6Detail');
        const hasTarget = !!(host && Array.prototype.slice.call(host.querySelectorAll('.zf-m6-sec h3'))
          .some(h => /关键产出物/.test(h.textContent)));
        const hasRegion = !!(document.querySelector('#zfM6xDelivSecDb') || document.querySelector('#zfM6xDelivSec'));
        return hasTarget && hasRegion;
      }, 90000, 'CP5 第' + round + '次冷启动产出物区就位');
      await sleep(1500);
      const res = await p.evaluate(() => {
        const db = document.querySelector('#zfM6xDelivSecDb');
        const prev = document.querySelector('#zfM6xDelivSec');
        let probe = null;
        try { probe = window.ZF_M6X2 && window.ZF_M6X2.probe ? window.ZF_M6X2.probe() : null; } catch (e) {}
        return {
          staleCount: (window.__B352_STALE || []).length,
          staleSample: (window.__B352_STALE || []).slice(0, 3),
          seq: (window.__B352_SEQ || []).map(x => x.t),
          dbExists: !!db,
          dbText: db ? db.textContent.replace(/\s+/g, ' ').trim().slice(0, 140) : null,
          prevExists: !!prev,
          prevText: prev ? prev.textContent.replace(/\s+/g, ' ').trim().slice(0, 140) : null,
          probe: probe
        };
      });
      info('CP5', '第' + round + '次冷启动读数', JSON.stringify({ opened, hasDelivSec, res }));
      ok('CP5', '第' + round + '次冷启动：项目详情已打开（用例前提）', opened === true, 'opened=' + opened);
      ok('CP5', '第' + round + '次冷启动：DOM 全程未出现「SQL #30」陈旧文案', res.staleCount === 0,
        'stale=' + JSON.stringify(res.staleSample));
      const seqHasStale = (res.seq || []).some(t => t.indexOf('SQL #30') >= 0);
      ok('CP5', '第' + round + '次冷启动：产出物区文本序列不含陈旧文案', !seqHasStale,
        'seq=' + JSON.stringify((res.seq || []).slice(0, 6)));
      ok('CP5', '第' + round + '次冷启动：探测完成落到逐条追踪（已接库）模式',
        res.dbExists === true && /逐条追踪/.test(res.dbText || ''),
        'db=' + res.dbExists + ' text=' + res.dbText + ' probe=' + JSON.stringify(res.probe));
      if (res.prevExists) {
        ok('CP5', '第' + round + '次冷启动：预展区文案不含「需 SQL #30」',
          (res.prevText || '').indexOf('SQL #30') < 0, 'prevText=' + res.prevText);
      }
    }

    /* ---------- CP5b BUG-297 竞态场景：探测被延迟时首渲染落哪一支 ---------- */
    {
      await p.setRequestInterception(true);
      const handler = async (req) => {
        try {
          if (req.url().indexOf('fn_project_deliverable_upsert') >= 0) await sleep(45000);
          await req.continue();
        } catch (e) { try { await req.abort(); } catch (e2) {} }
      };
      p.on('request', handler);
      await p.setViewport({ width: 1440, height: 900 });
      await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 300000 });
      await installStaleWatcher(p);
      await login(p);
      const navOk = await navTo(p, 'projects', '#page-projects');
      /* 等项目行渲染（探测请求被延迟 45s 时，列表请求同样会慢，必须等而不是固定 sleep） */
      await waitFor(p, () => document.querySelectorAll('#page-projects .zf-m6-row[data-zf-m6-open]').length > 0,
        90000, 'CP5b 项目列表渲染');
      const rowN = await p.evaluate(() => document.querySelectorAll('#page-projects .zf-m6-row[data-zf-m6-open]').length);
      await p.evaluate(() => {
        const r = document.querySelector('#page-projects .zf-m6-row[data-zf-m6-open]');
        if (r) r.click();
      });
      /* 竞态窗口：探测 RPC 被延迟 45s，产出物区应落「探测中」占位（不得落陈旧预展） */
      await waitFor(p, () => {
        const host = document.querySelector('#zfM6Detail');
        const hasTarget = !!(host && Array.prototype.slice.call(host.querySelectorAll('.zf-m6-sec h3'))
          .some(h => /关键产出物/.test(h.textContent)));
        const pending = (function () {
          const el = document.querySelector('#zfM6xDelivSec');
          return !!(el && (el.getAttribute('data-zf-m6x-state') === 'probing' || /探测中/.test(el.textContent)));
        })();
        const dbMode = !!document.querySelector('#zfM6xDelivSecDb');
        return hasTarget && (pending || dbMode);
      }, 60000, 'CP5b 竞态窗口产出物区就位');
      await sleep(1000);
      const race = await p.evaluate(() => ({
        stale: (window.__B352_STALE || []).length,
        staleSample: (window.__B352_STALE || []).slice(0, 2),
        seq: (window.__B352_SEQ || []).map(x => x.t),
        pending: (window.__B352_SEQ || []).some(x => x.t.indexOf('探测中') >= 0),
        dbMode: !!document.querySelector('#zfM6xDelivSecDb'),
        prevText: (function () {
          const el = document.querySelector('#zfM6xDelivSec');
          return el ? el.textContent.replace(/\s+/g, ' ').trim().slice(0, 140) : null;
        })()
      }));
      info('CP5b', '探测延迟竞态读数', JSON.stringify({ navOk, rowN, race }));
      ok('CP5b', '竞态窗口内 DOM 未出现「SQL #30」陈旧文案', race.stale === 0, 'stale=' + JSON.stringify(race.staleSample));
      ok('CP5b', '竞态窗口内产出物区落「探测中」占位或逐条追踪，绝不落陈旧预展',
        race.pending === true || race.dbMode === true, 'pending=' + race.pending + ' dbMode=' + race.dbMode + ' seq=' + JSON.stringify(race.seq.slice(0, 4)));
      p.off('request', handler);
      await p.setRequestInterception(false);
    }

    /* ---------- CP6 防回归：搜索命中跳转（BUG-253/295 域） ---------- */
    {
      await navTo(p, 'search', '#page-search');
      const term = await p.evaluate(() => {
        const inp = document.querySelector('#mainSearchInput');
        if (!inp) return '';
        inp.focus(); inp.value = '一'; inp.dispatchEvent(new Event('input', { bubbles: true }));
        return '一';
      });
      await waitFor(p, () => document.querySelectorAll('#searchResults .search-result:not([data-zf-tpl])').length > 0,
        60000, 'CP6 搜索结果渲染');
      const jumpRes = await p.evaluate(() => {
        const rows = document.querySelectorAll('#searchResults .search-result:not([data-zf-tpl])');
        if (!rows.length) return { n: 0 };
        const before = Array.prototype.slice.call(document.querySelectorAll('.page.active')).map(e => e.id).join(',');
        rows[0].click();
        return { n: rows.length, before: before, text: rows[0].textContent.trim().slice(0, 60) };
      });
      await sleep(2500);
      const after = await p.evaluate(() => ({
        active: Array.prototype.slice.call(document.querySelectorAll('.page.active')).map(e => e.id).join(','),
        hash: location.hash,
        nodeBlocks: document.querySelectorAll('#page-knowledge .node-block, #page-knowledge [data-node-id]').length
      }));
      info('CP6', '搜索命中跳转读数', JSON.stringify({ term, jumpRes, after }));
      ok('CP6', '搜索命中行可点击并跳转（BUG-253/295 域未回退）',
        jumpRes.n > 0 && after.active !== 'page-search', 'after=' + JSON.stringify(after));
    }

    ok('PAGE', '全程零未捕获 JS 异常', pageErrs.length === 0, pageErrs.join(' | '));
  } catch (e) {
    ok('FATAL', '探针执行未抛异常', false, String((e && e.stack) || e).slice(0, 600));
  } finally {
    try { await browser.close(); } catch (e) {}
  }
  console.log('\n== 批352 探针结束：失败 ' + fails + ' 条 ==');
  process.exit(fails ? 1 : 0);
})();
