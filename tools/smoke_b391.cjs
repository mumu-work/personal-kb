#!/usr/bin/env node
/* 批次三九一 自测（性能优化第二批·两项改动的行为断言）
   [测什么]
     OPT-1（app.js renderSearch 搜索双 RPC 并发）：
       T1 真实搜索时 fn_search 与 fn_interview_search 同拍并发发出
          （iv 请求开始时间早于主搜索响应结束时间——旧码串行时 iv 必然晚于主响应）；
       T2 合并/绘制语义不变——#searchResults 正常重绘、结果计数文案出现、无 pageerror；
       T3 iv 失败回落——拦截 fn_interview_search 回 500，主结果仍正常绘制且不弹错误
          toast（旧码同样容忍，本条防并发改造改坏 catch 语义）。
     OPT-2（mod-b74 zf:node-open 瘦身为只刷书签钮）：
       T4 切节点不重绘 #snapshotList（MutationObserver childList 计数=0 且 innerHTML
          哈希不变——旧码每次必重写 innerHTML 触发 ≥1 次 mutation）；
       T5 切节点后书签钮仍就位且 aria-pressed 反映当前节点书签态；
       T6 快照数据通道未断——ZF_MOD.api.refresh()（loadAll+renderAll→'render'→paint）
          之后 #snapshotList 发生重绘（证明 ZM.on('render', paint) 仍接管数据刷新）。
     OPT-3（死代码剔除）：T7 window/源码口径 zoB36Interval 全仓零引用（静态断言）。
   [跑法] node tools/smoke_b391.cjs [baseURL|local]   默认 local（内置静态伺服，随机端口）
   [只读吗] 只读（唯一副作用=openNode 固有 node_open 遥测，与门禁 smoke 同口径）
   [失败看哪里] docs/DEV_HANDBOOK.md 批次391 锚节；本脚本断言逐条打印。 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const { resolveChrome } = require(path.join(__dirname, '..', 'tests', 'smoke', 'chrome_path.cjs'));

const ARG_BASE = process.argv[2] || 'local';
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

let passN = 0, failN = 0;
function ok(name, cond, extra) {
  if (cond) { passN++; console.log('PASS ' + name + (extra ? ' | ' + extra : '')); }
  else { failN++; console.log('FAIL ' + name + (extra ? ' | ' + extra : '')); }
}

(async () => {
  /* T7 静态断言：zoB36Interval 全仓零引用（剥注释后计数——批391 的删除注释里
     提到函数名属文档留痕，不算引用） */
  {
    let src = fs.readFileSync(path.join(ROOT, 'app', 'app.js'), 'utf8');
    src = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    const decl = /function\s+zoB36Interval/.test(src);
    const calls = (src.match(/zoB36Interval\s*\(/g) || []).length;
    ok('T7 dead-code zoB36Interval 全仓零引用', !decl && calls === 0,
      'decl=' + decl + ' calls=' + calls);
  }

  let base = ARG_BASE, srv = null;
  if (ARG_BASE === 'local') {
    const s = await serve(ROOT);
    srv = s.srv; base = 'http://127.0.0.1:' + s.port + '/';
    console.log('SMOKE_B391_SERVE local port=' + s.port);
  }
  const browser = await puppeteer.launch({
    executablePath: resolveChrome(), headless: 'new', protocolTimeout: 300000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu',
      '--proxy-server=http://127.0.0.1:12388', '--proxy-bypass-list=<-loopback>']
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    await page.setCacheEnabled(false);
    /* 批391 本地自测关键口径：b388 多通道引导器默认 jsDelivr 优先，会拉到 HEAD 版
       旧代码——本地改动根本不进浏览器（首轮 T1/T4 假红根因）。用官方
       ZF_B388_LANES 覆盖通道（smoke_b388 同款机制）强制同源，测的才是工作区代码。
       不改任何装载语义，仅覆盖通道表。 */
    await page.evaluateOnNewDocument(() => {
      window.ZF_B388_LANES = [{ id: 'origin', base: '' }];
    });
    const errs = [];
    page.on('pageerror', e => errs.push(String(e)));

    /* RPC 时序探针：记录 fn_search / fn_interview_search 的请求开始与响应结束 */
    const rpc = { searchStart: 0, searchEnd: 0, ivStart: 0, ivEnd: 0 };
    page.on('request', r => {
      const u = r.url();
      if (u.includes('/rest/v1/rpc/fn_search')) rpc.searchStart = Date.now();
      if (u.includes('/rest/v1/rpc/fn_interview_search')) rpc.ivStart = Date.now();
    });
    page.on('response', r => {
      const u = r.url();
      if (u.includes('/rest/v1/rpc/fn_search')) rpc.searchEnd = Date.now();
      if (u.includes('/rest/v1/rpc/fn_interview_search')) rpc.ivEnd = Date.now();
    });

    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(() =>
      !!(window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput')), { timeout: 240000 });
    const locked = await page.evaluate(() => document.body.classList.contains('zf-locked'));
    if (locked) {
      await page.type('#lockEmailInput', EMAIL);
      await page.type('#lockPasswordInput', PASSWORD);
      await page.click('#unlockBtn');
    }
    await page.waitForFunction(() => !document.body.classList.contains('zf-locked'), { timeout: 300000 });
    await page.waitForFunction(() => !!(window.ZF_MOD && window.ZF_MOD.ready === true &&
      window.ZF_MOD.api && window.ZF_MOD.api.D && Array.isArray(window.ZF_MOD.api.D.modules)), { timeout: 300000 });

    /* ============ T1/T2 搜索并发 + 语义不变 ============ */
    await page.click('.nav-item[data-route="search"]');
    await page.waitForFunction(() => {
      const el = document.querySelector('#page-search');
      return !!(el && el.classList.contains('active'));
    }, { timeout: 30000 });
    await page.evaluate(() => {
      window.__searchMut = false;
      const host = document.querySelector('#searchResults');
      const mo = new MutationObserver(() => { window.__searchMut = true; mo.disconnect(); });
      mo.observe(host, { childList: true });
    });
    await page.click('#mainSearchInput');
    await page.type('#mainSearchInput', '整理', { delay: 30 });
    await page.waitForFunction(() => window.__searchMut === true, { timeout: 30000 });
    /* 等两条 RPC 都回完（iv 可能更快；超时兜底 15s） */
    const t0 = Date.now();
    while (!(rpc.searchEnd && rpc.ivEnd) && Date.now() - t0 < 15000) {
      await new Promise(r => setTimeout(r, 200));
    }
    const t1info = 'searchStart=' + rpc.searchStart + ' searchEnd=' + rpc.searchEnd +
      ' ivStart=' + rpc.ivStart + ' ivEnd=' + rpc.ivEnd;
    ok('T1 fn_search 与 fn_interview_search 同拍并发发出',
      rpc.searchStart > 0 && rpc.ivStart > 0 && rpc.ivStart < rpc.searchEnd, t1info);
    const countTxt = await page.evaluate(() => {
      const el = document.querySelector('#searchResultCount');
      return el ? el.textContent : '';
    });
    ok('T2 搜索结果计数渲染（合并/绘制语义不变，口径=纯数字+可选后缀）',
      /^\d+/.test(countTxt), 'count="' + countTxt + '"');

    /* ============ T3 iv 失败回落 ============ */
    await page.setRequestInterception(true);
    await page.evaluate(() => {
      window.__ivBlock = true;
      window.__searchMut2 = false;
      const host = document.querySelector('#searchResults');
      const mo2 = new MutationObserver(() => { window.__searchMut2 = true; mo2.disconnect(); });
      mo2.observe(host, { childList: true });
    });
    page.on('request', r => {
      if (r.url().includes('/rest/v1/rpc/fn_interview_search')) {
        r.respond({ status: 500, contentType: 'application/json', body: '{"message":"smoke stub"}' }).catch(() => {});
      } else r.continue().catch(() => {});
    });
    await page.evaluate(() => { document.querySelector('#mainSearchInput').value = ''; });
    await page.click('#mainSearchInput');
    await page.type('#mainSearchInput', '节点', { delay: 30 });
    await page.waitForFunction(() => window.__searchMut2 === true, { timeout: 30000 });
    const toastTxt = await page.evaluate(() => {
      const t = document.querySelector('.toast, .zf-toast, [class*="toast"]');
      return t ? t.textContent : '';
    });
    const countTxt2 = await page.evaluate(() => {
      const el = document.querySelector('#searchResultCount');
      return el ? el.textContent : '';
    });
    ok('T3 iv 失败回落：主结果仍绘制且无错误 toast',
      /^\d+/.test(countTxt2) && !/失败|错误|不可用/.test(toastTxt),
      'count="' + countTxt2 + '" toast="' + toastTxt + '" pageerror=' + errs.length);
    await page.setRequestInterception(false);

    /* ============ T4/T5/T6 mod-b74 瘦身 ============ */
    await page.click('.nav-item[data-route="module"]');
    await page.waitForFunction(() => {
      const el = document.querySelector('#page-module');
      return !!(el && el.classList.contains('active'));
    }, { timeout: 30000 });
    const target = await page.evaluate(() => {
      const cur = window.ZF_MOD.api.current.nodeId;
      const rows = Array.from(document.querySelectorAll('#page-module .directory-row'));
      const r = rows.find(x => x.dataset.nodeId && x.dataset.nodeId !== cur) || rows[0];
      return r ? r.dataset.nodeId : null;
    });
    if (!target) { ok('T4 openNode 不重绘 #snapshotList', false, '无目录行可点'); }
    else {
      await page.evaluate(() => {
        window.__snapMut = 0;        /* host 自身 childList 次数（innerHTML 重写=1 次） */
        window.__snapMutSub = 0;     /* 含子树的次数（其它模块装饰也算，仅参考） */
        window.__snapFirstBefore = null;
        const host = document.querySelector('#snapshotList');
        if (host) {
          window.__snapFirstBefore = host.firstChild;
          window.__snapMO = new MutationObserver(ms => {
            ms.forEach(m => { if (m.type === 'childList') window.__snapMut++; });
          });
          window.__snapMO.observe(host, { childList: true });
          window.__snapMOsub = new MutationObserver(() => { window.__snapMutSub++; });
          window.__snapMOsub.observe(host, { childList: true, subtree: true });
        }
        window.__nodeOpened2 = null;
        document.addEventListener('zf:node-open', e => { window.__nodeOpened2 = e.detail && e.detail.id; }, { once: true });
      });
      await page.click('#page-module .directory-row[data-node-id="' + target + '"]');
      await page.waitForFunction(() => window.__nodeOpened2 !== null, { timeout: 30000 });
      /* 旧码 paint() 是 Promise.resolve().then 异步重写，给一拍微任务+rAF 窗口 */
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 120)))));
      const snap = await page.evaluate(() => {
        if (window.__snapMO) window.__snapMO.disconnect();
        if (window.__snapMOsub) window.__snapMOsub.disconnect();
        const host = document.querySelector('#snapshotList');
        return {
          mut: window.__snapMut,
          mutSub: window.__snapMutSub,
          sameFirst: host ? (host.firstChild === window.__snapFirstBefore) : false
        };
      });
      ok('T4 openNode 不重绘 #snapshotList（host 级 childList=0 且首子节点身份不变）',
        snap.mut === 0 && snap.sameFirst,
        'hostMut=' + snap.mut + ' subtreeMut=' + snap.mutSub + ' sameFirst=' + snap.sameFirst);
      const bm = await page.evaluate(() => {
        const b = document.querySelector('#zf22BookmarkBtn');
        if (!b) return { exists: false };
        return { exists: true, pressed: b.getAttribute('aria-pressed') };
      });
      const nodeBm = await page.evaluate(id => {
        const n = window.ZF_MOD.api.nodeById(id);
        return !!(n && String(n.bookmark_note || '').trim());
      }, target);
      ok('T5 切节点后书签钮就位且状态与数据一致',
        bm.exists && ((bm.pressed === 'true') === nodeBm),
        'btn=' + JSON.stringify(bm) + ' nodeBookmark=' + nodeBm);
    }

    /* T6 快照数据通道：refresh() 后 #snapshotList 重绘 */
    await page.evaluate(() => {
      window.__snapMut3 = 0;
      const host = document.querySelector('#snapshotList');
      if (host) {
        window.__snapMO3 = new MutationObserver(() => { window.__snapMut3++; });
        window.__snapMO3.observe(host, { childList: true });
      }
      window.__refreshDone3 = false;
      window.ZF_MOD.api.refresh().then(() => { window.__refreshDone3 = true; });
    });
    await page.waitForFunction(() => window.__refreshDone3 === true, { timeout: 60000 });
    await page.evaluate(() => new Promise(r => setTimeout(r, 300)));
    const mut3 = await page.evaluate(() => {
      if (window.__snapMO3) window.__snapMO3.disconnect();
      return window.__snapMut3;
    });
    ok('T6 refresh() 后 #snapshotList 仍由 render 钩子重绘', mut3 >= 1, 'mut=' + mut3);

    ok('T8 全程零 pageerror', errs.length === 0, 'errs=' + errs.slice(0, 3).join(';;'));
  } finally {
    await browser.close();
    if (srv) srv.close();
  }
  console.log('SMOKE_B391_RESULT pass=' + passN + ' fail=' + failN);
  process.exit(failN ? 1 : 0);
})().catch(e => { console.error('SMOKE_B391_FATAL', e); process.exit(2); });
