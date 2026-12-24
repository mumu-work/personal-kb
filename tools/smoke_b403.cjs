#!/usr/bin/env node
/* 批403 · BUG-315/316 合并修复批 —— 沙盒冒烟（本地桩，同 b388 口径）
 *
 * 桩：单服（静态 + Supabase RPC/REST/Auth 桩 + config.js 覆盖）+ ZF_B388_LANES origin-only
 *     （本地改动直通，manifest sha256 与磁盘一致）。
 *
 * 断言族：
 *   T0  源码锚（app.js 4 处 / it23 2 处 / b236 1 处，grep 字面）
 *   T1  BUG-316：新建模块后导航落 dashboard（navLog）；
 *       BUG-043 赋值语义保留（module 页标题 == 新模块名 ⇒ current.moduleId 指向新模块）
 *   T2  BUG-316：新模块卡高亮（.zf-just-created + 「刚刚创建」徽标）+ 全量卡片 ≥2
 *   T3  BUG-316：模块页「← 返回模块列表」注入（data-route/可见/位置/幂等两次）
 *   T4  BUG-315：it23 筛选条不在 .relation-overview grid 内、在 grid 之前；grid 直子仍 6 组
 *   T5  BUG-315：筛选条计算样式对齐（radius 12px / 边框 1px / surface 底）+ b236 节点条同口径
 *   T6  零 pageerror
 *
 * 跑法：node tools/smoke_b403.cjs（SMOKE_DIST 默认仓库根，可用绝对路径指基线树做红控）。
 * 红控预期（基线树）：T1a（建后不回列表）、T2a/b（无高亮无徽标）、T3a-e（无返回钮）、
 *       T4b/c/d（条在 grid 内、grid 直子 7）、T5a/c（radius 非 12/无底）、T5d（b236 radius 10）红；
 *       T0 全红；T2c/T4e/T6 与基线一致为绿。 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const { resolveChrome } = require(path.join(__dirname, '..', 'tests', 'smoke', 'chrome_path.cjs'));
const DIST = process.env.SMOKE_DIST ? path.resolve(process.env.SMOKE_DIST) : path.join(__dirname, '..');
const read = p => { try { return fs.readFileSync(p, 'utf8'); } catch (e) { return null; } };
const SRC_APP = read(path.join(DIST, 'app', 'app.js'));
const SRC_IT23 = read(path.join(DIST, 'app', 'mod-it23.js'));
const SRC_B236 = read(path.join(DIST, 'app', 'mod-b236.js'));
const wait = ms => new Promise(r => setTimeout(r, ms));

const PORT = 9870 + Math.floor(Math.random() * 40);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();

/* ---- Supabase 桩数据（state 可变：fn_module_create 会追加，v_module_stats 随之回新卡） ---- */
const M_A = 'm403a000-0000-4000-8000-0000000000a1';
const N_A1 = 'n403a000-0000-4000-8000-00000000a1';
let MOD_SEQ = 0;
const state = {
  modules: [
    { module_id: M_A, name: '批403基准模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 },
  ],
};
const RPCS = {
  fn_stats: () => ({ modules: state.modules.length, nodes: 1, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.35', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_module_create: b => {
    const p = JSON.parse(b || '{}');
    MOD_SEQ++;
    const id = 'm403new' + MOD_SEQ + '-0000-4000-8000-00000000b' + MOD_SEQ;
    state.modules.push({ module_id: id, name: String(p.p_name || ''), intro: String(p.p_intro || ''), node_count: 0, block_count: 0, done_count: 0, sort_index: state.modules.length });
    return { id: id, ok: true };
  },
  fn_module_update: { ok: true },
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] },
  fn_pending_handled_list: { items: [] }, fn_pending_deleted_list: { items: [] },
  fn_review_due_list: { items: [], total: 0 }, fn_search: { groups: {}, items: [], total: 0 },
  fn_relation_repairs: { items: [] }, fn_interview_search: { total: 0, items: [] },
  fn_module_impact: { nodes: 0, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_attachment_list: () => ({ total: 0, items: [], storageReady: true }),
};
function pick(view) {
  if (view === 'v_module_stats') return state.modules.map(m => JSON.parse(JSON.stringify(m)));
  if (view === 'v_nodes') return [
    { id: N_A1, module_id: M_A, parent_id: null, number: '1', title: '批403节点', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_node_ext') return [{ id: N_A1, node_role: '普通', rev: 1 }];
  return [];
}

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/storage/v1/')) return J({});
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    return readBody(b => { const r = RPCS[fn]; J(typeof r === 'function' ? r(b) : (r || { ok: true })); });
  }
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') return J({});
    return J(pick(u.split('/rest/v1/')[1].split('?')[0]) || []);
  }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
});
srv.listen(PORT, '127.0.0.1');

const out = []; let fails = 0;
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };

(async () => {
  /* ---- T0 源码锚 ---- */
  ok('T0a app.js 建后回列表锚', !!SRC_APP && SRC_APP.includes("try { nav('dashboard'); } catch (e) { console.error(e); }"));
  ok('T0b app.js zoMarkJustCreatedModule 定义唯一', (SRC_APP ? (SRC_APP.match(/function zoMarkJustCreatedModule\(/g) || []).length : 0) === 1);
  ok('T0c app.js renderModule 返回钮锚（#zfBackToModules 两处：判据+注入）', (SRC_APP ? (SRC_APP.match(/#zfBackToModules/g) || []).length : 0) === 2);
  ok('T0d app.js BUG-043 赋值语义保留（current.moduleId=r.id 原句）', !!SRC_APP && SRC_APP.includes('current.moduleId = r.id; justCreatedModuleId = r.id;'));
  ok('T0e it23 迁出 grid 锚', !!SRC_IT23 && SRC_IT23.includes('zo23Host.insertBefore(bar, zo23Grid)'));
  ok('T0f it23 样式 12px 圆角锚', !!SRC_IT23 && SRC_IT23.includes('.zf23-filter-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 14px;padding:8px 12px;border:1px solid var(--line,#e3e6df);border-radius:12px'));
  ok('T0g b236 样式 12px 圆角锚', !!SRC_B236 && SRC_B236.includes('.zf-b236-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 14px;padding:8px 12px;border:1px solid var(--line,#e3e6df);border-radius:12px'));

  const browser = await puppeteer.launch({
    executablePath: resolveChrome(),
    args: ['--no-sandbox', '--disable-gpu', '--proxy-server=127.0.0.1:1'],
  });
  const page = await browser.newPage();
  const jsErrs = [];
  page.on('pageerror', e => jsErrs.push(String(e)));
  await page.evaluateOnNewDocument(() => {
    window.ZF_B388_LANES = [{ id: 'origin', base: '' }];
  });
  await page.goto('http://localhost:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput'), { timeout: 60000 });
  const locked = await page.evaluate(() => document.body.classList.contains('zf-locked'));
  if (locked) {
    await page.type('#lockEmailInput', 'a@b.c'); await page.type('#lockPasswordInput', 'x');
    await page.waitForSelector('#unlockBtn', { visible: true, timeout: 30000 });
    await page.evaluate(() => document.querySelector('#unlockBtn').click());
    await page.waitForFunction(() => !document.body.classList.contains('zf-locked'), { timeout: 60000 });
  }
  await page.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 120000 });
  await wait(1200); /* renderAll + it23 渲染钩（30ms）+ b236 safeInject 收敛 */

  /* nav 包装（计数 dashboard 落点） */
  await page.evaluate(() => {
    const U = window.ZF_UI;
    if (U && U.navigate) {
      const prev = U.navigate.bind(U);
      window.__zfNavLog = [];
      U.navigate = function (route) { window.__zfNavLog.push(route); prev(route); };
    }
  });

  /* ---- T1/T2：新建模块（走真实 UI 链：开弹窗→填名→保存） ---- */
  const modName = '批403冒烟模块' + Date.now();
  const opened = await page.evaluate(() => {
    const b = document.querySelector('#page-dashboard [data-open="moduleModal"]');
    if (b) { b.click(); return true; }
    const U = window.ZF_UI; if (U && U.openModal) { U.openModal('moduleModal'); return true; }
    return false;
  });
  if (!opened) { ok('T1 前置：moduleModal 可开', false, '开弹窗失败'); }
  else {
    await page.type('#newModuleName', modName);
    await page.evaluate(() => document.querySelector('#saveModuleBtn').click());
    await page.waitForFunction(() => (window.__zfNavLog || []).indexOf('dashboard') >= 0, { timeout: 30000 }).catch(() => {});
    const navLog = await page.evaluate(() => window.__zfNavLog || []);
    ok('T1a 建后导航落 dashboard', navLog.indexOf('dashboard') >= 0, 'navLog=' + JSON.stringify(navLog));
  }

  const glow = await page.evaluate(() => {
    const card = document.querySelector('#page-dashboard .module-grid .module-card.zf-just-created');
    const badge = document.querySelector('#page-dashboard .module-grid .zf-just-badge');
    const cards = document.querySelectorAll('#page-dashboard .module-grid .module-card').length;
    const pg = document.getElementById('page-dashboard');
    const dashActive = pg && pg.classList.contains('active');
    return { card: !!card, badge: badge ? badge.textContent : '', cards, dashActive };
  });
  ok('T1b 建后 dashboard 页在场', glow.dashActive);
  ok('T2a 新模块卡高亮在场', glow.card);
  ok('T2b 「刚刚创建」徽标', glow.badge === '刚刚创建', 'badge="' + glow.badge + '"');
  ok('T2c 全量模块卡（≥2）', glow.cards >= 2, 'cards=' + glow.cards);

  /* ---- 模块页：BUG-043 语义侧证 + 返回钮 ---- */
  await page.evaluate(() => { const U = window.ZF_UI; if (U && U.navigate) U.navigate('module'); });
  await page.waitForFunction(() => document.getElementById('page-module').classList.contains('active'), { timeout: 10000 }).catch(() => {});
  const modPg = await page.evaluate(() => {
    const h1 = document.querySelector('#page-module .page-heading-copy h1');
    return { title: h1 ? h1.textContent.trim() : '' };
  });
  ok('T1c BUG-043 语义：模块页标题==新模块名（current.moduleId 指向新模块）', modPg.title === modName, 'title="' + modPg.title + '"');

  const bk = await page.evaluate(() => {
    const b = document.getElementById('zfBackToModules');
    if (!b) return { exists: false };
    const r = b.getBoundingClientRect();
    const cs = getComputedStyle(b);
    return { exists: true, route: b.getAttribute('data-route'), visible: r.width > 0 && r.height > 0 && cs.display !== 'none', text: b.textContent.trim() };
  });
  ok('T3a 返回钮注入', bk.exists);
  ok('T3b data-route=dashboard', bk.exists && bk.route === 'dashboard');
  ok('T3c 可见（渲染盒非零）', bk.exists && bk.visible);
  ok('T3d 文案「← 返回模块列表」', bk.exists && bk.text === '← 返回模块列表');

  /* 幂等：再建一个模块 → renderAll 重渲 renderModule → 仍唯一 */
  await page.evaluate(() => { const U = window.ZF_UI; if (U && U.navigate) U.navigate('dashboard'); });
  await wait(300);
  const opened2 = await page.evaluate(() => {
    const b = document.querySelector('#page-dashboard [data-open="moduleModal"]');
    if (b) { b.click(); return true; }
    return false;
  });
  if (opened2) {
    await page.type('#newModuleName', '批403幂等模块' + Date.now());
    await page.evaluate(() => document.querySelector('#saveModuleBtn').click());
    await page.waitForFunction(() => (window.__zfNavLog || []).filter(r => r === 'dashboard').length >= 2, { timeout: 30000 }).catch(() => {});
    await wait(600);
    await page.evaluate(() => { const U = window.ZF_UI; if (U && U.navigate) U.navigate('module'); });
    await wait(300);
  }
  const bkCount = await page.evaluate(() => document.querySelectorAll('#page-module #zfBackToModules').length);
  ok('T3e renderAll 重渲后返回钮仍唯一（幂等）', bkCount === 1, 'count=' + bkCount);
  const glow2 = await page.evaluate(() => {
    const card = document.querySelector('#page-dashboard .module-grid .module-card.zf-just-created');
    return { card: !!card };
  });
  ok('T3f 重渲后新卡高亮重建（glow 钩子）', glow2.card);

  /* ---- T4/T5：relations 页筛选区 ---- */
  await page.evaluate(() => { const U = window.ZF_UI; if (U && U.navigate) U.navigate('relations'); });
  await page.waitForFunction(() => document.getElementById('page-relations').classList.contains('active'), { timeout: 10000 }).catch(() => {});
  await wait(500);
  const fbar = await page.evaluate(() => {
    const bar = document.querySelector('.zf23-filter-bar');
    if (!bar) return { exists: false };
    const grid = document.querySelector('#page-relations .relation-overview');
    const host = document.querySelector('#page-relations [data-tab-panel-id="overview"]');
    const insideGrid = !!(bar.parentNode === grid);
    const barInHost = !!(host && bar.parentNode === host);
    const precedesGrid = !!(grid && (bar.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING));
    const groups = grid ? grid.querySelectorAll(':scope > .relation-group').length : -1;
    const gridChildren = grid ? grid.children.length : -1;
    /* 基线事实：grid 直子 = 6 组 + app.js 既有空态注记 #zfRelEmpty（renderRelations 注入，非本批引入）；
       断言口径 = 组数 6 + 直子里没有任何筛选条混入。 */
    const barInGridKids = grid ? Array.from(grid.children).some(c => c.classList && c.classList.contains('zf23-filter-bar')) : true;
    const cs = getComputedStyle(bar);
    const r = bar.getBoundingClientRect();
    const bbar = document.querySelector('#zfB236NodeBar');
    let bInfo = null;
    if (bbar) { const bcs = getComputedStyle(bbar); const br = bbar.getBoundingClientRect(); bInfo = { radius: bcs.borderRadius, bw: bcs.borderWidth, bg: bcs.backgroundColor, visible: br.width > 0 && br.height > 0 }; }
    return {
      exists: true, insideGrid, barInHost, precedesGrid, groups, gridChildren, barInGridKids,
      radius: cs.borderRadius, bw: cs.borderWidth, bg: cs.backgroundColor,
      w: r.width, h: r.height, visible: r.width > 0 && r.height > 0, bInfo,
    };
  });
  ok('T4a 筛选条在场', fbar.exists);
  if (fbar.exists) {
    ok('T4b 不在 .relation-overview grid 内', !fbar.insideGrid);
    ok('T4c 在 overview 面板内且位于 grid 之前', fbar.barInHost && fbar.precedesGrid);
    ok('T4d grid 直子仍 6 组、无筛选条混入（+1 为基线既有 #zfRelEmpty 空态注记）', fbar.groups === 6 && !fbar.barInGridKids, 'groups=' + fbar.groups + ' gridChildren=' + fbar.gridChildren + ' barInGridKids=' + fbar.barInGridKids);
    ok('T4e 筛选条可见', fbar.visible, Math.round(fbar.w) + 'x' + Math.round(fbar.h));
    ok('T5a 圆角 12px（同 subnav）', fbar.radius === '12px', 'radius=' + fbar.radius);
    ok('T5b 边框 1px（--line）', fbar.bw === '1px', 'bw=' + fbar.bw);
    ok('T5c 背景非透明（surface 底）', fbar.bg !== 'rgba(0, 0, 0, 0)', 'bg=' + fbar.bg);
    if (fbar.bInfo) {
      ok('T5d b236 节点条圆角 12px', fbar.bInfo.radius === '12px', 'radius=' + fbar.bInfo.radius);
      ok('T5e b236 节点条边框 1px / surface 底', fbar.bInfo.bw === '1px' && fbar.bInfo.bg !== 'rgba(0, 0, 0, 0)', 'bw=' + fbar.bInfo.bw + ' bg=' + fbar.bInfo.bg);
    } else {
      console.log('  (b236 节点条不在场——桩态无选中节点时的合法态，跳过 T5d/e)');
    }
  }

  /* ---- T6 ---- */
  ok('T6 零 pageerror', jsErrs.length === 0, jsErrs.slice(0, 3).join(' | '));

  await browser.close();
  srv.close();
  const total = out.length;
  console.log('\nRESULT: pass=' + (total - fails) + ' fail=' + fails + ' total=' + total);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('SMOKE_B403_FATAL', e); process.exit(2); });
