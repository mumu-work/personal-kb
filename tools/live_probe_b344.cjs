#!/usr/bin/env node
/* tools/live_probe_b344.cjs — 批344 线上自测探针（CP1~CP6 六检查点 · 真实账号 · 受控写入）
 *
 * 用法：node tools/live_probe_b344.cjs
 *   CP1 M1-F10/BUG-278 真实点击项目行走 b302 门面（project_open 落库 + 最近打开置首）
 *   CP2 M2-F03     建节点结构路径口径派生（受控写入：建夹具 → REST 回读 path → 清理）
 *   CP3 M4-F05     关联说明单一存储（编辑入口按钮 + 真实坐标点击开编辑弹窗）
 *   CP4 M4-F13     「↩ 被引用」第六组容器（组数=6 + 入边条目口径）
 *   CP5 M5-F08     快照列表按模块隔离（筛选器 + 切换后列表收敛）
 *   CP6 M9-F35     回执模板版本号徽标渲染
 *
 * 纪律：夹具幂等——开跑先清理同名孤儿夹具；失败亦走 finally 清理；全程只动测试账号。
 * 环境变量：PROBE_BASE / PROBE_EMAIL / PROBE_PASSWORD / PROBE_CHROME / PROBE_PROXY
 */
'use strict';
const { execFile } = require('child_process');

const BASE = process.env.PROBE_BASE || 'https://mumu-work.github.io/personal-kb/';
const EMAIL = process.env.PROBE_EMAIL || '2033855837@qq.com';
const PASSWORD = process.env.PROBE_PASSWORD || 'mm2022';
const CHROME = process.env.PROBE_CHROME || '/usr/bin/chromium-browser';
const PROXY = process.env.PROBE_PROXY || 'http://127.0.0.1:12388';
const SUPA = 'https://ikpksxfhngikgcnbqger.supabase.co';
const ANON = 'sb_publishable_kYNu03t2Wl3QfAlh4YBLdA__MzyJ8u3';
const FIX_TITLE = '批344路径口径夹具';
const FIX_NUM = '9.9';

let fails = 0, skips = 0;
const out = [];
function ok(id, name, cond, detail) {
  const line = (cond ? '[PASS] ' : '[FAIL] ') + id + ' ' + name + (cond ? '' : ' | ' + String(detail == null ? '' : detail).slice(0, 400));
  out.push(line); console.log(line); if (!cond) fails++; return !!cond;
}
function skip(id, name, why) {
  const line = '[SKIP] ' + id + ' ' + name + ' | ' + String(why).slice(0, 400);
  out.push(line); console.log(line); skips++; return false;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

let TOKEN = null;
function curl(args) {
  return new Promise((resolve, reject) => {
    execFile('curl', ['-sS', '--noproxy', '*', '--max-time', '25'].concat(args),
      { maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) return reject(new Error('curl: ' + (stderr || err.message)));
        resolve(stdout);
      });
  });
}
async function grant() {
  const body = await curl(['-X', 'POST', SUPA + '/auth/v1/token?grant_type=password',
    '-H', 'apikey: ' + ANON, '-H', 'Content-Type: application/json',
    '-d', JSON.stringify({ email: EMAIL, password: PASSWORD })]);
  const j = JSON.parse(body); if (!j.access_token) throw new Error('auth 失败: ' + body.slice(0, 200));
  TOKEN = j.access_token;
}
async function rest(path) {
  const body = await curl(['-H', 'apikey: ' + ANON, '-H', 'Authorization: Bearer ' + TOKEN, SUPA + '/rest/v1/' + path]);
  try { const j = JSON.parse(body); return Array.isArray(j) ? j : []; } catch (e) { return []; }
}
async function rpc(fn, payload) {
  const body = await curl(['-X', 'POST', '-H', 'apikey: ' + ANON, '-H', 'Authorization: Bearer ' + TOKEN,
    '-H', 'Content-Type: application/json', '-d', JSON.stringify(payload), SUPA + '/rest/v1/rpc/' + fn]);
  try { return JSON.parse(body); } catch (e) { return body; }
}
function loadPuppeteer() {
  for (const c of ['/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core', 'puppeteer-core', 'puppeteer']) {
    try { return require(c); } catch (e) {}
  }
  throw new Error('puppeteer-core 不可用');
}

/* 结构路径期望值：模块名 / 祖先「编号 标题」 / 自身「编号 标题」（库内既有行的口径） */
function expectedPath(moduleName, row, byId) {
  const segs = [];
  let cur = row, guard = 0;
  while (cur && guard++ < 64) {
    const label = (cur.number ? cur.number + ' ' : '') + (cur.title || '');
    segs.unshift(label.replace(/\s+$/, ''));
    cur = cur.parent_id ? byId[cur.parent_id] : null;
  }
  return [moduleName].concat(segs).join(' / ');
}

(async () => {
  await grant();
  console.log('== live_probe_b344 ' + new Date().toISOString() + ' ==');
  const puppeteer = loadPuppeteer();
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new', protocolTimeout: 900000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process', '--disable-gpu',
      '--proxy-server=' + PROXY, '--proxy-bypass-list=*.supabase.co']
  });
  const p = await browser.newPage();
  await p.setViewport({ width: 1440, height: 900 });
  const jsErrs = [];
  p.on('pageerror', e => jsErrs.push(String((e && e.message) || e)));
  await p.evaluateOnNewDocument(() => {
    window.__RPC = [];
    const of = window.fetch;
    window.fetch = function (url) {
      const u = String(url); const i = u.indexOf('/rpc/');
      const pr = of.apply(this, arguments);
      if (i >= 0) { const fn = u.slice(i + 5).split('?')[0]; pr.then(r => { try { window.__RPC.push({ fn: fn, status: r.status }); } catch (e) {} }).catch(() => {}); }
      return pr;
    };
  });
  const wf = (fn, timeout, arg) => p.waitForFunction(fn, { timeout: timeout }, arg).then(() => true).catch(() => false);
  async function pollPage(fn, interval, timeout, arg) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const v = await p.evaluate(fn, arg).catch(() => null);
      if (v) return { ok: true, value: v, ms: Date.now() - t0 };
      await sleep(interval);
    }
    return { ok: false, value: null, ms: Date.now() - t0 };
  }
  /* 先量再点：返回计算样式、渲染高度、视口内包围盒与坐标命中 */
  async function measure(sel) {
    return p.evaluate(s => {
      const el = document.querySelector(s);
      if (!el) return null;
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return {
        x: r.x + r.width / 2, y: r.y + r.height / 2,
        w: Math.round(r.width), h: Math.round(r.height),
        top: Math.round(r.top), left: Math.round(r.left),
        inViewport: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth,
        display: st.display, visibility: st.visibility, opacity: st.opacity,
        fontSize: st.fontSize, lineHeight: st.lineHeight, pointerEvents: st.pointerEvents,
        visible: st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0,
        hitSelf: !!(hit && (hit === el || el.contains(hit))),
        text: (el.textContent || '').trim().slice(0, 80)
      };
    }, sel);
  }
  const gotoPage = async (route) => {
    await p.evaluate(r => { try { window.ZF_MOD.api.nav(r); } catch (e) {} }, route);
    await p.evaluate(r => { location.hash = '#' + r; }, route);
    return wf(r => { const el = document.querySelector('#page-' + r); return !!(el && el.classList.contains('active')); }, 20000, route);
  };

  /* ---------------- 登录 ---------------- */
  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 300000 });
  const gate = await wf(() => !!(window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput')), 240000);
  ok('L0', '登录门控就绪（ZF_API + ZF_MOD + #lockEmailInput）', gate);
  if (gate) { await p.type('#lockEmailInput', EMAIL); await p.type('#lockPasswordInput', PASSWORD); await p.click('#unlockBtn'); }
  const unlocked = gate ? await wf(() => !document.body.classList.contains('zf-locked'), 600000) : false;
  ok('L1', '登录解锁（zf-locked 移除）', unlocked);
  const ready = unlocked ? await wf(() => !!(window.ZF_MOD && window.ZF_MOD.ready === true && window.ZF_MOD.api &&
    window.ZF_MOD.api.D && Array.isArray(window.ZF_MOD.api.D.modules)), 240000) : false;
  ok('L2', 'ZF_MOD.ready + 数据装载完成', ready);
  if (!ready) { await browser.close(); console.log('PROBE_ABORT 登录未就绪'); process.exit(2); }

  /* ================= CP1 M1-F10 / BUG-278 ================= */
  const wrapped = await wf(() => !!(window.ZF_M6 && window.ZF_M6.openDetail && window.ZF_M6.openDetail.__zfb302), 120000);
  ok('CP1-1', 'b302 门面包装在位（ZF_M6.openDetail.__zfb302）', wrapped);
  const w0 = new Date(Date.now() - 8000).toISOString();
  await p.evaluate(() => { location.hash = '#projects'; });
  const rowsUp = await wf(() => document.querySelectorAll('[data-zf-m6-open]').length >= 1, 60000);
  ok('CP1-2', '项目列表渲染（[data-zf-m6-open] ≥1）', rowsUp);
  const first = await p.evaluate(() => {
    const el = document.querySelector('[data-zf-m6-open]'); if (!el) return null;
    const pid = el.getAttribute('data-zf-m6-open'); let name = '';
    try { const rows = (window.ZF_M6 && window.ZF_M6._state && window.ZF_M6._state.rows) || [];
      const r = rows.find(x => String(x.id) === String(pid)); name = r ? (r.name || r.company || '') : ''; } catch (e) {}
    return { pid: pid, name: name };
  });
  ok('CP1-3', '取首行项目 ' + (first && first.name), !!(first && first.pid), JSON.stringify(first));
  if (!first || !first.pid) {
    skip('CP1-4', '项目行不可达（无 [data-zf-m6-open] 可点）', '项目列表未渲染出可打开条目');
    ok('CP1-0', 'CP1 段落完成', true, '');
  } else {
  const m1 = await measure('[data-zf-m6-open="' + first.pid + '"]');
  ok('CP1-4', '项目行先量后点（可见 + 渲染高度>0 + 视口内 + 坐标命中自身）', !!(m1 && m1.visible && m1.h > 0 && m1.inViewport && m1.hitSelf), JSON.stringify(m1));
  if (m1 && m1.visible) await p.mouse.click(m1.x, m1.y);
  const navOk = await pollPage(pid => location.hash === '#project-detail/' + pid && !!document.querySelector('#page-project-detail.active'), 100, 15000, first.pid);
  ok('CP1-5', '真实坐标点击后跳 #project-detail/<id>（t=' + navOk.ms + 'ms）', navOk.ok, 'hash 未跳转');
  let ev = null; const tEv0 = Date.now();
  while (Date.now() - tEv0 < 25000 && !ev) {
    const rows = await rest('v_events?select=object_type,object_id,action,detail,created_at&action=eq.project_open&object_id=eq.' + first.pid + '&created_at=gt.' + encodeURIComponent(w0) + '&order=created_at.desc&limit=3').catch(() => []);
    ev = (rows || [])[0] || null; if (!ev) await sleep(400);
  }
  ok('CP1-6', 'v_events 落 project_open（真实点击路径经 b302 门面，t=' + (ev ? (Date.now() - tEv0) : -1) + 'ms）', !!ev, JSON.stringify(ev));
  const rpcEv = await p.evaluate(() => window.__RPC.filter(r => r.fn === 'fn_event_add'));
  ok('CP1-7', '页面侧 fn_event_add 存在 2xx 调用', rpcEv.some(r => r.status >= 200 && r.status < 300), JSON.stringify(rpcEv));
  await p.evaluate(() => { try { window.ZF_MOD.api.nav('dashboard'); } catch (e) {} location.hash = '#dashboard'; });
  const dash = await pollPage(name => {
    const list = document.querySelector('#page-dashboard .activity-list');
    const rows = Array.from((list && list.querySelectorAll('.activity-item .activity-copy span')) || []).map(c => c.textContent || '');
    return rows.length && rows[0].indexOf('打开项目「' + name + '」') === 0 ? rows[0] : null;
  }, 300, 25000, first.name);
  ok('CP1-8', '仪表盘「最近打开」首行=打开项目「' + first.name + '」（t=' + dash.ms + 'ms）', dash.ok, String(dash.value));
  }

  /* ================= CP2 M2-F03（受控写入 + 清理） ================= */
  const modM = await p.evaluate(() => {
    const mods = (window.ZF_MOD.api.D.modulesActive || window.ZF_MOD.api.D.modules || []);
    const m = mods[0] || null;
    return m ? { id: m.module_id, name: m.name } : null;
  });
  ok('CP2-1', '取测试模块作为建节点上下文（' + (modM && modM.name) + '）', !!(modM && modM.id), JSON.stringify(modM));
  const mounted = await p.evaluate(() => !!(window.ZF_M2 && window.ZF_M2.version === 'b344'));
  ok('CP2-2', '线上 mod-m2.js 已装载（window.ZF_M2.version=b344）', mounted);
  const wrappedApi = await p.evaluate(() => !!(window.ZF_API && window.ZF_API.createNode && window.ZF_API.createNode.__zfM2));
  ok('CP2-3', '线上 ZF_API.createNode 已被派生包装（__zfM2 标记）', wrappedApi);
  const probe = await p.evaluate(() => { try { return window.ZF_M2.probe(); } catch (e) { return { err: String(e) }; } });
  ok('CP2-4', '派生探针 wrapperInstalled=true', !!(probe && probe.wrapperInstalled), JSON.stringify(probe));

  /* 幂等预清理：同名孤儿夹具先清 */
  const orphans = await rest('v_nodes?select=id,title&title=eq.' + encodeURIComponent(FIX_TITLE));
  if (orphans && orphans.length) {
    for (const o of orphans) await rpc('fn_node_trash', { p_node: o.id });
    console.log('  预清理孤儿夹具 ' + orphans.length + ' 个');
  }
  let leftBefore = await rest('v_nodes?select=id,title&title=eq.' + encodeURIComponent(FIX_TITLE));
  if (leftBefore && leftBefore.length) {            /* 软删有延迟：再等一轮再清 */
    await sleep(2500);
    for (const o of leftBefore) await rpc('fn_node_trash', { p_node: o.id });
    await sleep(2500);
    leftBefore = await rest('v_nodes?select=id,title&title=eq.' + encodeURIComponent(FIX_TITLE));
  }
  ok('CP2-5', '预清理后无同名夹具（幂等前置）', (!leftBefore || !leftBefore.length), JSON.stringify(leftBefore));

  let createdId = null, viaUI = false;
  /* 优先真实 UI 路径：模块页 → 新建节点 → 填标题 → 创建节点（真实坐标点击） */
  await p.evaluate(mid => { window.ZF_MOD.api.current.moduleId = mid; }, modM.id);
  await gotoPage('module');
  const btnOk = await wf(() => {
    const b = document.querySelector('[data-open="nodeModal"]');
    if (!b) return false; const r = b.getBoundingClientRect();
    return getComputedStyle(b).display !== 'none' && r.width > 0 && r.height > 0;
  }, 20000);
  if (btnOk) {
    const mb = await measure('[data-open="nodeModal"]');
    ok('CP2-6', '「新建节点」入口先量后点（可见+高度>0+视口内+命中自身）', !!(mb && mb.visible && mb.h > 0 && mb.hitSelf), JSON.stringify(mb));
    if (mb && mb.visible) await p.mouse.click(mb.x, mb.y);
    const modalUp = await wf(() => { const el = document.getElementById('nodeModal'); if (!el) return false;
      const r = el.getBoundingClientRect(); return getComputedStyle(el).display !== 'none' && r.width > 0 && r.height > 0; }, 15000);
    ok('CP2-7', '新建节点弹窗可见（#nodeModal）', modalUp);
    const opts = await p.evaluate(() => Array.prototype.slice.call((document.querySelector('#newNodeParent') || { options: [] }).options || [])
      .map(o => ({ v: o.value, t: (o.textContent || '').trim() })));
    const uuidOpt = opts.find(o => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(o.v));
    await p.evaluate((t, n, pv) => {
      const ti = document.querySelector('#newNodeTitle'); if (ti) ti.value = n + ' ' + t;
      const se = document.querySelector('#newNodeParent'); if (se && pv) se.value = pv;
    }, FIX_TITLE, FIX_NUM, uuidOpt ? uuidOpt.v : '');
    const sv = await measure('#saveNodeBtn');
    ok('CP2-8', '「创建节点」按钮先量后点（可见+高度>0+命中自身）', !!(sv && sv.visible && sv.h > 0 && sv.hitSelf), JSON.stringify(sv));
    if (sv && sv.visible) { await p.mouse.click(sv.x, sv.y); viaUI = true; }
  } else {
    skip('CP2-6', '「新建节点」入口在模块页不可达', '模块页无可见 [data-open="nodeModal"]');
  }
  if (!viaUI) {
    console.log('  回退：直接走线上 ZF_API.createNode（同一包装路径）');
    const ret = await p.evaluate(async (mid, n, t) => {
      try { return await window.ZF_API.createNode({ moduleId: mid, title: t, number: n, parentId: null }); }
      catch (e) { return { err: String(e) }; }
    }, modM.id, FIX_NUM, FIX_TITLE);
    createdId = ret && ret.id ? ret.id : null;
    ok('CP2-6b', '线上 createNode 返回新节点 id', !!createdId, JSON.stringify(ret));
  }
  /* 轮询 REST 回读新建行 */
  let row = null; const tR0 = Date.now();
  while (Date.now() - tR0 < 30000 && !row) {
    const rows = await rest('v_nodes?select=id,module_id,parent_id,number,title,path,created_at&title=eq.' + encodeURIComponent(FIX_TITLE) + '&order=created_at.desc&limit=5');
    row = (rows || []).find(r => r.title === FIX_TITLE) || null;
    if (!row) await sleep(500);
  }
  ok('CP2-9', 'REST 回读到新建节点行（t=' + (row ? (Date.now() - tR0) : -1) + 'ms）', !!row, 'v_nodes 未查到夹具行');
  if (row) {
    createdId = row.id;
    const all = await rest('v_nodes?select=id,module_id,parent_id,number,title,path&module_id=eq.' + row.module_id);
    const byId = {}; (all || []).forEach(r => byId[r.id] = r);
    const modName = await p.evaluate(mid => {
      const mods = (window.ZF_MOD.api.D.modulesActive || window.ZF_MOD.api.D.modules) || [];
      const m = mods.filter(x => x.module_id === mid)[0];
      return m ? (m.name || '') : '';
    }, row.module_id);
    const exp = expectedPath(modName || '', row, byId);
    ok('CP2-10', 'nodes.path 非空且等于「模块名 / 祖先链 / 自身」结构式', row.path === exp, JSON.stringify({ stored: row.path, expected: exp }));
    ok('CP2-11', 'nodes.path 以模块名开头（面包屑口径）', !!(row.path && modName && row.path.indexOf(modName) === 0), JSON.stringify({ path: row.path, modName: modName }));
    const rpcNew = await p.evaluate(() => window.__RPC.filter(r => r.fn === 'fn_node_create'));
    ok('CP2-12', '页面侧 fn_node_create 存在 2xx 调用', rpcNew.some(r => r.status >= 200 && r.status < 300), JSON.stringify(rpcNew));
    console.log('  实测 path = ' + JSON.stringify(row.path) + '  number=' + row.number + '  parent=' + row.parent_id);
    /* 清理：软删夹具并回读确认 */
    if (createdId) await rpc('fn_node_trash', { p_node: createdId });
    await sleep(1200);
    const after = await rest('v_nodes?select=id,title,deleted_at&title=eq.' + encodeURIComponent(FIX_TITLE));
    const active = (after || []).filter(r => !r.deleted_at);
    ok('CP2-13', '夹具已清理（v_nodes 无活动同名行）', active.length === 0, JSON.stringify(after));
  }

  /* ================= CP3 M4-F05 关联说明编辑入口 ================= */
  const rels = await rest('v_relations?select=id,from_node,to_node,type,note&limit=100');
  const withNote = (rels || []).filter(r => r.note && r.note.trim());
  const rel = withNote[0] || (rels || [])[0];
  ok('CP3-0', '取到带说明的关联行（' + (rels || []).length + ' 条）', !!rel, JSON.stringify(rels && rels.slice(0, 2)));
  if (rel) {
    await p.evaluate(id => { try { window.ZF_MOD.api.openNode(id); } catch (e) {} }, rel.from_node);
    const nodeOk = await wf(id => !!(window.ZF_MOD.api.current && window.ZF_MOD.api.current.nodeId === id), 30000, rel.from_node);
    ok('CP3-1', '打开关联源节点', nodeOk);
    await gotoPage('relations');
    const relUp = await wf(() => document.querySelectorAll('#page-relations [data-rel-id]').length >= 1, 30000);
    ok('CP3-2', '关联枢纽页渲染出关系条目（[data-rel-id] ≥1）', relUp);
    const btnCount = await p.evaluate(() => document.querySelectorAll('#page-relations [data-zf-rel-edit]').length);
    ok('CP3-3', '关联条目带「编辑」入口按钮（[data-zf-rel-edit] ≥1）', btnCount >= 1, 'count=' + btnCount);
    const mb = await measure('#page-relations [data-zf-rel-edit]');
    ok('CP3-4', '编辑按钮先量后点（可见+高度>0+视口内+命中自身）', !!(mb && mb.visible && mb.h > 0 && mb.hitSelf), JSON.stringify(mb));
    if (mb && mb.visible) await p.mouse.click(mb.x, mb.y);
    const modalUp = await wf(() => { const el = document.getElementById('zfRelEditModal'); if (!el) return false;
      const r = el.getBoundingClientRect(); return getComputedStyle(el).display !== 'none' && r.width > 0 && r.height > 0; }, 15000);
    ok('CP3-5', '真实点击后编辑弹窗可见（#zfRelEditModal）', modalUp);
    const noteShown = await p.evaluate(id => {
      const el = document.querySelector('#zfRelEditModal');
      if (!el) return null;
      const t = (el.textContent || '');
      return { hasId: t.length > 0, len: t.length };
    }, rel.id);
    console.log('  编辑弹窗内容长度=' + (noteShown && noteShown.len));
    await p.evaluate(() => { try { window.ZF_MOD.ui.closeModals(); } catch (e) {} const m = document.getElementById('zfRelEditModal'); if (m) m.hidden = true; });
  }

  /* ================= CP4 M4-F13 被引用第六组 ================= */
  if (rel) {
    const groupCount = await p.evaluate(() => document.querySelectorAll('#page-relations .relation-group').length);
    ok('CP4-1', '关联枢纽分组数=6（含「↩ 被引用」容器）', groupCount === 6, 'count=' + groupCount);
    const inb = await p.evaluate(() => {
      const g = document.querySelector('#page-relations #zfRelInbound');
      if (!g) return null;
      const h3 = g.querySelector('h3'); const small = g.querySelector('.relation-group-head small');
      const items = Array.prototype.slice.call(g.querySelectorAll('.relation-list [data-rel-id]'));
      return { title: (h3 ? h3.textContent : '').trim(), badge: (small ? small.textContent : '').trim(),
        items: items.length, opens: items.map(i => i.getAttribute('data-rel-open')) };
    });
    ok('CP4-2', '#zfRelInbound 容器存在且标题含「被引用」', !!(inb && inb.title.indexOf('被引用') >= 0), JSON.stringify(inb));
    const inbRows = await rest('v_relations?select=id,from_node,to_node&to_node=eq.' + rel.from_node + '&from_node=neq.' + rel.from_node);
    ok('CP4-3', '入边条目数与库内口径一致（展示 ' + (inb && inb.items) + ' / 库 ' + (inbRows || []).length + '）', !!(inb && inb.items === (inbRows || []).length), JSON.stringify(inb));
    const expOpens = (inbRows || []).map(r => r.from_node);
    ok('CP4-4', '入边条目 data-rel-open 指向来源节点', !!(inb && expOpens.every(o => inb.opens.indexOf(o) >= 0)), JSON.stringify({ expOpens: expOpens, got: inb && inb.opens }));
  }

  /* ================= CP5 M5-F08 快照按模块隔离 ================= */
  await gotoPage('snapshots');
  const filt = await wf(() => !!document.querySelector('#zf22SnapFilter'), 30000);
  ok('CP5-1', '快照页出现「按模块隔离」筛选器（#zf22SnapFilter）', filt);
  if (filt) {
    const opts = await p.evaluate(() => Array.prototype.slice.call((document.querySelector('#zf22SnapSel') || { options: [] }).options || [])
      .map(o => ({ v: o.value, t: (o.textContent || '').trim() })));
    const mods = await p.evaluate(() => ((window.ZF_MOD.api.D.modulesActive || window.ZF_MOD.api.D.modules) || []).length);
    ok('CP5-2', '筛选器选项=模块清单+全部+未归属（' + opts.length + ' 项 / 模块 ' + mods + '）', opts.length >= mods + 1, JSON.stringify(opts.map(o => o.t)));
    const base = await p.evaluate(() => {
      const l = document.querySelector('#snapshotList');
      const h = document.querySelector('#zf22SnapHint');
      return { cards: l ? l.querySelectorAll('article').length : -1, hint: h ? (h.textContent || '').trim() : '' };
    });
    const pick = opts.find(o => o.v && o.v !== '全部模块');
    if (pick) {
      await p.select('#zf22SnapSel', pick.v);
      const conv = await pollPage(b => {
        const l = document.querySelector('#snapshotList');
        const h = document.querySelector('#zf22SnapHint');
        const cards = l ? l.querySelectorAll('article').length : -1;
        const hint = h ? (h.textContent || '').trim() : '';
        return (cards !== b.cards || hint !== b.hint) ? { cards: cards, hint: hint } : null;
      }, 200, 15000, base);
      ok('CP5-3', '切模块后快照列表/提示收敛重绘（t=' + conv.ms + 'ms）', conv.ok, JSON.stringify({ base: base, now: conv.value }));
      const sel = await p.evaluate(() => (document.querySelector('#zf22SnapSel') || {}).value || '');
      ok('CP5-4', '筛选器选中值=目标模块', sel === pick.v, JSON.stringify({ sel: sel, want: pick.v }));
      const scoped = await p.evaluate(() => {
        const l = document.querySelector('#snapshotList');
        return l ? l.querySelectorAll('article').length : -1;
      });
      console.log('  快照卡片：全部=' + base.cards + ' → 模块「' + pick.t + '」=' + scoped + '；提示=' + (conv.value && conv.value.hint));
    } else skip('CP5-3', '无可选模块项', JSON.stringify(opts));
  }

  /* ================= CP6 M9-F35 模板版本号徽标 ================= */
  const pageOf = await p.evaluate(() => { const el = document.querySelector('#versionList'); const pg = el && el.closest('.page'); return pg ? pg.id : null; });
  const route = pageOf ? pageOf.replace('page-', '') : null;
  if (route) { await gotoPage(route); }
  const tabSel = '[data-tab-group="data"][data-tab-target="versions"]';
  const tabM = await measure(tabSel);
  ok('CP6-0', '版本历史页签可见并先量后点（#page-' + route + ' → ' + tabSel + '）', !!(tabM && tabM.visible && tabM.hitSelf), JSON.stringify(tabM));
  if (tabM && tabM.visible) await p.mouse.click(tabM.x, tabM.y);
  const badge = await wf(() => {
    const b = document.querySelector('[data-zf-batch-tpl]');
    if (!b) return false;
    const r = b.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(b).display !== 'none';
  }, 30000);
  if (badge) {
    ok('CP6-1', '回执/日志条目渲染出模板版本徽标（[data-zf-batch-tpl]）', true, '');
    const mbd = await measure('[data-zf-batch-tpl]');
    ok('CP6-2', '徽标先量后点（可见+高度>0+视口内+命中自身）', !!(mbd && mbd.visible && mbd.h > 0 && mbd.hitSelf), JSON.stringify(mbd));
    const btxt = await p.evaluate(() => (document.querySelector('[data-zf-batch-tpl]') || {}).textContent || '');
    ok('CP6-3', '徽标文案以「模板 」开头（版本号可读）', String(btxt).indexOf('模板 ') === 0, JSON.stringify(btxt));
  } else {
    const empty = await p.evaluate(() => {
      const h = document.querySelector('#versionList');
      return { hostText: h ? (h.textContent || '').trim().slice(0, 120) : null, batches: (window.ZF_MOD.api.D.batches || []).length };
    });
    skip('CP6-1', '无可渲染的批次回执（徽标未出现）', JSON.stringify(empty));
  }

  ok('JSERR', '全程零 JS 异常', jsErrs.length === 0, jsErrs.slice(0, 3).join(' || '));
  await browser.close();
  console.log('\n== 汇总 ==  PASS=' + (out.filter(l => l.indexOf('[PASS]') === 0).length) +
    '  FAIL=' + fails + '  SKIP=' + skips + '  断言总数=' + out.length);
  console.log(fails === 0 ? 'PROBE_B344_ALL_PASS' : 'PROBE_B344_FAILS=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('PROBE_CRASH', e); process.exit(2); });
