#!/usr/bin/env node
/* 批次三九一 验收探针（性能优化第二批·运行时交互性能剖析）
   [测什么] 登录后八条交互路径的墙钟耗时（各 3 次取中位）+ CDP Profiler 函数级
     自耗归属（定位到函数锚点）：
       A nav-dash2mod    仪表盘→模块页（侧栏真实点击→.active+2rAF）
       B open-node       目录树点节点→renderKnowledge 链（zf:node-open 事件+2rAF）
       C nav-know2inbox  节点页→资料页
       D nav-inbox2dash  资料页→仪表盘
       E search-first    全局搜索首搜（input→#searchResults 首次重绘）
       F search-second   全局搜索次搜（换关键词同口径）
       G tree-toggle     目录树展开/折叠点击
       H refresh-all     ZF_MOD.api.refresh()（loadAll 11 路 RPC + renderAll 全量重渲，
                         资料页列表加载的完整路径；JS 自耗与网络等待可分离——Profiler
                         只采 JS，RPC 等待不进函数归属）
   [跑法] node tools/perf_interact_b391.cjs [baseURL|local] [次数]
     默认 local（内置静态伺服当前仓库，随机端口）+ 3 次；输出逐次明细 +
     PERF_B391_MEDIAN <case> wall=<n> 中位行 + 每 case Top8 函数自耗表。
   [口径] 与批388 同机同代理（--proxy-server=127.0.0.1:12388，loopback 绕行）；
     真实 Supabase 产库只读（唯一副作用=openNode 固有 node_open 遥测，与冒烟同口径）。 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const { resolveChrome } = require(path.join(__dirname, '..', 'tests', 'smoke', 'chrome_path.cjs'));

const ARG_BASE = process.argv[2] || 'local';
const RUNS = Math.max(1, Number(process.argv[3]) || 3);
const EMAIL = process.env.SMOKE_EMAIL || '2033855837@qq.com';
const PASSWORD = process.env.SMOKE_PASSWORD || 'mm2022';
const ROOT = path.join(__dirname, '..');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.md': 'text/plain; charset=utf-8' };
function serve(root) {
  const s = http.createServer((req, res) => {
    const p = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    fs.readFile(p.endsWith('/') ? p + 'index.html' : p, (e, buf) => {
      if (e) { res.writeHead(404); res.end('nf'); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(buf);
    });
  });
  return new Promise(r => s.listen(0, '127.0.0.1', () => r({ srv: s, port: s.address().port })));
}

/* CDP Profiler 聚合：①自耗（samples[i] 耗时=timeDeltas[i]，归到节点）；
   ②归属——每个样本沿父链上溯到最近的命名应用 JS 帧（排除原生帧与 (program)/(idle)/(gc)），
   回答「这些原生 DOM 开销是谁触发的」。 */
function aggregate(profile) {
  const byId = {};
  (profile.nodes || []).forEach(n => { byId[n.id] = n; });
  const parent = {};
  (profile.nodes || []).forEach(n => (n.children || []).forEach(c => { parent[c] = n.id; }));
  const self = {}, owner = {};
  const samples = profile.samples || [], deltas = profile.timeDeltas || [];
  const NATIVE = /^\((program|idle|garbage collector|anonymous)\)$/;
  for (let i = 0; i < samples.length; i++) {
    const n = byId[samples[i]];
    if (!n) continue;
    const ms = (deltas[i] || 0) / 1000; /* μs→ms */
    const cf = n.callFrame;
    const key = (cf.functionName || '(匿名)') + ' @' + (cf.url || '').split('/').slice(-1)[0] + ':' + (cf.lineNumber + 1);
    self[key] = (self[key] || 0) + ms;
    /* 上溯最近命名应用帧 */
    let cur = n, own = null, hops = 0;
    while (cur && hops++ < 60) {
      const f = cur.callFrame.functionName || '';
      const u = cur.callFrame.url || '';
      if (f && !NATIVE.test(f) && /app\.js|mod-[^/]*\.js|index\.html/.test(u)) {
        own = f + ' @' + u.split('/').slice(-1)[0] + ':' + (cur.callFrame.lineNumber + 1);
        break;
      }
      cur = byId[parent[cur.id]];
    }
    if (own) owner[own] = (owner[own] || 0) + ms;
  }
  const fmt = o => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 8)
    .map(([k, v]) => ({ fn: k, ms: Math.round(v * 10) / 10 }));
  return { self: fmt(self), owner: fmt(owner) };
}

(async () => {
  let base = ARG_BASE, srv = null;
  if (ARG_BASE === 'local') {
    const s = await serve(ROOT);
    srv = s.srv; base = 'http://127.0.0.1:' + s.port + '/';
    console.log('PERF_B391_SERVE local port=' + s.port);
  }
  const browser = await puppeteer.launch({
    executablePath: resolveChrome(), headless: 'new', protocolTimeout: 300000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu',
      '--proxy-server=http://127.0.0.1:12388', '--proxy-bypass-list=<-loopback>']
  });
  const results = {};
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    await page.setCacheEnabled(false);
    /* 测工作区代码（而非 jsDelivr 钉版 HEAD）时置 ZF_B391_ORIGIN_ONLY=1：
       用官方 ZF_B388_LANES 覆盖通道强制同源。基线（默认 CDN）与改后
       （origin）测的都是交互期墙钟，文件取数通道不影响交互期计时口径。 */
    if (process.env.ZF_B391_ORIGIN_ONLY === '1') {
      await page.evaluateOnNewDocument(() => {
        window.ZF_B388_LANES = [{ id: 'origin', base: '' }];
      });
      console.log('PERF_B391_LANES origin-only（测工作区代码）');
    }
    const errs = [];
    page.on('pageerror', e => errs.push(String(e)));
    const cdp = await page.createCDPSession();
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 });

    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 120000 });
    const gate = await page.waitForFunction(() =>
      !!(window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput')), { timeout: 240000 }).then(() => true).catch(() => false);
    if (!gate) throw new Error('登录门控未就绪');
    /* 已解锁（同浏览器复用会话）则跳过登录流（批388 坑③口径） */
    const locked = await page.evaluate(() => document.body.classList.contains('zf-locked'));
    if (locked) {
      await page.type('#lockEmailInput', EMAIL);
      await page.type('#lockPasswordInput', PASSWORD);
      await page.click('#unlockBtn');
    }
    await page.waitForFunction(() => !document.body.classList.contains('zf-locked'), { timeout: 300000 });
    await page.waitForFunction(() => !!(window.ZF_MOD && window.ZF_MOD.ready === true &&
      window.ZF_MOD.api && window.ZF_MOD.api.D && Array.isArray(window.ZF_MOD.api.D.modules)), { timeout: 300000 });
    /* 仪表盘就位（bootNavKeepModals 兜回口径：等 navigate 真实发生） */
    await page.waitForFunction(() => {
      const el = document.querySelector('#page-dashboard');
      return !!(el && el.classList.contains('active'));
    }, { timeout: 120000 }).catch(async () => {
      await page.click('.nav-item[data-route="dashboard"]');
    });

    const dStats = await page.evaluate(() => {
      const D = window.ZF_MOD.api.D;
      return { nodes: (D.nodes || []).length, active: (D.active || []).length, modules: (D.modulesActive || []).length, materials: (D.materials || []).length, mods: Object.keys(window.ZF_MOD.modules || {}).length };
    });
    console.log('PERF_B391_DATA ' + JSON.stringify(dStats));

    /* 通用：2 次 rAF 落地（绘制提交） */
    const raf2 = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))));
    const waitActive = sel => page.waitForFunction(s => {
      const el = document.querySelector(s);
      return !!(el && el.classList.contains('active'));
    }, { timeout: 30000 }, sel);

    async function timed(caseId, actionFn, settleFn) {
      await cdp.send('Profiler.start');
      const t0 = Date.now();
      await actionFn();
      await settleFn();
      await raf2();
      const wall = Date.now() - t0;
      const { profile } = await cdp.send('Profiler.stop');
      (results[caseId] = results[caseId] || { runs: [], agg: {}, own: {} }).runs.push(wall);
      const a = aggregate(profile);
      a.self.forEach(t => { results[caseId].agg[t.fn] = (results[caseId].agg[t.fn] || 0) + t.ms; });
      a.owner.forEach(t => { results[caseId].own[t.fn] = (results[caseId].own[t.fn] || 0) + t.ms; });
      console.log('PERF_B391_RUN case=' + caseId + ' wall=' + wall + ' top=' + a.self.slice(0, 3).map(t => t.fn.split(' @')[0] + '(' + t.ms + 'ms)').join(', '));
      return wall;
    }

    /* 预装 node-open 事件记录 */
    await page.evaluate(() => {
      window.__nodeOpened = null;
      document.addEventListener('zf:node-open', e => { window.__nodeOpened = e.detail && e.detail.id; });
    });

    for (let round = 1; round <= RUNS; round++) {
      console.log('--- round ' + round + ' ---');
      /* A 仪表盘→模块页 */
      await timed('A-nav-dash2mod',
        () => page.click('.nav-item[data-route="module"]'),
        () => waitActive('#page-module'));
      /* B 模块页目录行点节点→正文（每次换一个非当前节点，真实用户路径） */
      const target = await page.evaluate(() => {
        const cur = window.ZF_MOD.api.current.nodeId;
        const rows = Array.from(document.querySelectorAll('#page-module .directory-row'));
        const r = rows.find(x => x.dataset.nodeId && x.dataset.nodeId !== cur) || rows[0];
        return r ? r.dataset.nodeId : null;
      });
      if (target) {
        await timed('B-open-node',
          () => page.click('#page-module .directory-row[data-node-id="' + target + '"]'),
          () => page.waitForFunction(id => window.__nodeOpened === id, { timeout: 30000 }, target));
      } else console.log('PERF_B391_RUN case=B-open-node SKIP 无目录行');
      /* G 目录树展开/折叠（knowledge 页激活态，真实点击折叠钮） */
      const tgPrev = await page.evaluate(() => {
        const t = document.querySelector('#page-knowledge .zf-tree-toggle');
        return t ? t.getAttribute('aria-expanded') : null;
      });
      if (tgPrev !== null) {
        await timed('G-tree-toggle',
          () => page.click('#page-knowledge .zf-tree-toggle'),
          () => page.waitForFunction(prev => {
            const t = document.querySelector('#page-knowledge .zf-tree-toggle');
            return t && t.getAttribute('aria-expanded') !== prev;
          }, { timeout: 15000 }, tgPrev));
      } else console.log('PERF_B391_RUN case=G-tree-toggle SKIP 无折叠节点');
      /* C 节点页→资料页 */
      await timed('C-nav-know2inbox',
        () => page.click('.nav-item[data-route="inbox"]'),
        () => waitActive('#page-inbox'));
      /* D 资料页→仪表盘 */
      await timed('D-nav-inbox2dash',
        () => page.click('.nav-item[data-route="dashboard"]'),
        () => waitActive('#page-dashboard'));
      /* E/F 全局搜索首搜/次搜（先进搜索页） */
      await page.click('.nav-item[data-route="search"]');
      await waitActive('#page-search');
      const kw = round === 1 ? ['整理', 'OEE'] : ['节点', '快照'];
      for (const [caseId, word] of [['E-search-first', kw[0]], ['F-search-second', kw[1]]]) {
        await page.evaluate(() => { document.querySelector('#mainSearchInput').value = ''; });
        await page.evaluate(() => {
          window.__searchMut = false;
          const host = document.querySelector('#searchResults');
          const mo = new MutationObserver(() => { window.__searchMut = true; mo.disconnect(); });
          mo.observe(host, { childList: true });
        });
        await timed(caseId,
          async () => {
            await page.click('#mainSearchInput');
            await page.type('#mainSearchInput', word, { delay: 30 });
          },
          () => page.waitForFunction(() => window.__searchMut === true, { timeout: 30000 }));
      }
      /* H refresh-all（loadAll + renderAll 全链，资料列表加载完整路径） */
      await timed('H-refresh-all',
        () => page.evaluate(() => { window.__refreshDone = false; window.ZF_MOD.api.refresh().then(() => { window.__refreshDone = true; }); }),
        () => page.waitForFunction(() => window.__refreshDone === true, { timeout: 60000 }));
      await page.click('.nav-item[data-route="dashboard"]');
      await waitActive('#page-dashboard');
    }

    console.log('======== 中位数与函数归属 ========');
    Object.keys(results).forEach(k => {
      const r = results[k];
      const sorted = r.runs.slice().sort((a, b) => a - b);
      const med = sorted[Math.floor((sorted.length - 1) / 2)];
      const top = Object.entries(r.agg).sort((a, b) => b[1] - a[1]).slice(0, 8)
        .map(([fn, ms]) => fn + ' = ' + (Math.round(ms / r.runs.length * 10) / 10) + 'ms/次').join(' | ');
      const own = Object.entries(r.own).sort((a, b) => b[1] - a[1]).slice(0, 8)
        .map(([fn, ms]) => fn + ' = ' + (Math.round(ms / r.runs.length * 10) / 10) + 'ms/次').join(' | ');
      console.log('PERF_B391_MEDIAN case=' + k + ' wall=' + med + ' runs=' + r.runs.join(','));
      console.log('PERF_B391_TOP   case=' + k + ' ' + top);
      console.log('PERF_B391_OWNER case=' + k + ' ' + own);
    });
    console.log('PERF_B391_ERRS pageerror=' + errs.length + (errs.length ? ' :: ' + errs.slice(0, 3).join(' ;; ') : ''));
  } finally {
    await browser.close();
    if (srv) srv.close();
  }
  process.exit(0);
})().catch(e => { console.error('PERF_B391_FATAL', e); process.exit(2); });
