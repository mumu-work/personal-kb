#!/usr/bin/env node
/* tools/live_probe_b316.cjs — 批316 线上探针（真实账号、受控写入、测后恢复原状）
 *
 * 用法：node tools/live_probe_b316.cjs <280|281|278>
 *   280  BUG-280 判定：书签保存成功后弹窗关闭时序（真实点击保存 → 轮询弹窗消失 + v_events 落库）
 *        受控写入：在节点 0202 上设临时书签（服务端互斥释放 0201 旧书签），测后 RPC 恢复 0201 原书签
 *   281  BUG-281 判定：角色「索引页→普通」后栏内 tag/下拉重绘时序（page.select 两方向各一次）
 *        受控写入：0202 角色 普通→索引页→普通 一轮，终态=普通（与测前一致）
 *   278  BUG-278 验收：真实坐标点击项目行 → hash 跳 #project-detail + v_events 落 project_open
 *        + 仪表盘「最近打开」首行=该项目（仅部署后运行，依赖部署健康核验先行）
 *
 * 判据（手册缺陷模式 #28「服务端已提交 ≠ 客户端当帧收敛」）：
 *   观察「成功后 UI 收敛」必须轮询到收敛或超上限（本轮上限 15s/30s），禁止当帧采样判缺陷。
 *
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
const N201 = 'b1b2c3d4-0001-4000-8000-000000000201'; /* 指标体系设计方法（原书签持有者） */
const N202 = 'b1b2c3d4-0001-4000-8000-000000000202'; /* 指标口径与原子指标（同模块、无书签） */

const MODE = process.argv[2];
if (!/^(280|281|278)$/.test(MODE || '')) {
  console.error('usage: node tools/live_probe_b316.cjs <280|281|278>');
  process.exit(2);
}

const out = [];
let fails = 0;
function ok(id, name, cond, detail) {
  const line = (cond ? '[PASS] ' : '[FAIL] ') + id + ' ' + name +
    (cond ? '' : ' | ' + String(detail == null ? '' : detail).slice(0, 500));
  out.push(line);
  console.log(line);
  if (!cond) fails++;
  return !!cond;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------------- node 侧 REST（curl 直连 supabase，页面才走代理） ---------------- */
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
  const j = JSON.parse(body);
  if (!j.access_token) throw new Error('auth 失败: ' + body.slice(0, 200));
  TOKEN = j.access_token;
}
async function rest(path) {
  const body = await curl(['-H', 'apikey: ' + ANON, '-H', 'Authorization: Bearer ' + TOKEN,
    SUPA + '/rest/v1/' + path]);
  return JSON.parse(body);
}
async function rpc(fn, payload) {
  const body = await curl(['-X', 'POST', '-H', 'apikey: ' + ANON,
    '-H', 'Authorization: Bearer ' + TOKEN, '-H', 'Content-Type: application/json',
    '-d', JSON.stringify(payload), SUPA + '/rest/v1/rpc/' + fn]);
  try { return JSON.parse(body); } catch (e) { return body; }
}

function loadPuppeteer() {
  const candidates = [
    '/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core',
    'puppeteer-core', 'puppeteer'
  ];
  for (const c of candidates) { try { return require(c); } catch (e) {} }
  throw new Error('puppeteer-core 不可用');
}

(async () => {
  await grant();
  console.log('== live_probe_b316 mode=' + MODE + ' ' + new Date().toISOString() + ' ==');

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

  /* RPC 状态旁路 + toast 文本全程记录 */
  await p.evaluateOnNewDocument(() => {
    window.__RPC = [];
    window.__TOASTS = [];
    const of = window.fetch;
    window.fetch = function (url) {
      const u = String(url);
      const i = u.indexOf('/rpc/');
      const pr = of.apply(this, arguments);
      if (i >= 0) {
        const fn = u.slice(i + 5).split('?')[0];
        pr.then(r => { try { window.__RPC.push({ t: Date.now(), fn: fn, status: r.status }); } catch (e) {} }).catch(() => {});
      }
      return pr;
    };
    document.addEventListener('DOMContentLoaded', () => {
      const scan = () => {
        document.querySelectorAll('.toast-container .toast').forEach(t => {
          const txt = (t.textContent || '').trim();
          const last = window.__TOASTS[window.__TOASTS.length - 1];
          if (txt && (!last || last.text !== txt)) window.__TOASTS.push({ t: Date.now(), text: txt });
        });
      };
      new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
    });
  });

  const wf = (fn, timeout, arg) => p.waitForFunction(fn, { timeout: timeout }, arg).then(() => true).catch(() => false);
  /* 页面内轮询：每 interval ms 求值一次 fn，真值即返回 {ok, value, ms} */
  async function pollPage(fn, interval, timeout, arg) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const v = await p.evaluate(fn, arg).catch(() => null);
      if (v) return { ok: true, value: v, ms: Date.now() - t0 };
      await sleep(interval);
    }
    return { ok: false, value: null, ms: Date.now() - t0 };
  }
  /* 可见性前置判据（KM 方法论：先量再点） */
  function measure(sel) {
    return p.evaluate(s => {
      const el = document.querySelector(s);
      if (!el) return null;
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return { x: r.x + r.width / 2, y: r.y + r.height / 2,
        visible: st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0,
        hitSelf: !!(hit && (hit === el || el.contains(hit))) };
    }, sel);
  }

  /* ---------- 登录（沿用 tests/smoke 口径：等 app 接管再点，zf-locked 解除为完成信号） ---------- */
  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 300000 });
  const gate = await wf(() => !!(window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput')), 240000);
  ok('LOGIN', '登录门控就绪（ZF_API + ZF_MOD + #lockEmailInput）', gate);
  if (gate) {
    await p.type('#lockEmailInput', EMAIL);
    await p.type('#lockPasswordInput', PASSWORD);
    await p.click('#unlockBtn');
  }
  let unlocked = gate ? await wf(() => !document.body.classList.contains('zf-locked'), 600000) : false;
  ok('UNLOCK', '登录解锁（zf-locked 移除）', unlocked);
  const ready = unlocked ? await wf(() =>
    !!(window.ZF_MOD && window.ZF_MOD.ready === true && window.ZF_MOD.api &&
      window.ZF_MOD.api.D && Array.isArray(window.ZF_MOD.api.D.modules)), 240000) : false;
  ok('READY', 'ZF_MOD.ready + 数据装载完成', ready);
  if (!ready) { await browser.close(); console.log('PROBE_ABORT 登录未就绪'); process.exit(2); }

  const openNode = async (nid) => {
    await p.evaluate(() => { location.hash = '#knowledge'; });
    await p.evaluate(() => { try { window.ZF_MOD.api.nav('knowledge'); } catch (e) {} });
    const done = await p.evaluate(id => {
      try { window.ZF_MOD.api.openNode(id); } catch (e) { return String(e); }
      return null;
    }, nid);
    if (done) { /* 门面不可用时回落：真实点击树节点 */
      const m = await measure('.tree-node[data-node-id="' + nid + '"]');
      if (m && m.visible) await p.mouse.click(m.x, m.y);
    }
    return wf(id => !!(window.ZF_MOD && window.ZF_MOD.api && window.ZF_MOD.api.current &&
      window.ZF_MOD.api.current.nodeId === id), 60000, nid);
  };

  /* ============================== BUG-280 ============================== */
  if (MODE === '280') {
    const preNodes = await rest('v_nodes?id=in.(' + N201 + ',' + N202 + ')&select=id,bookmark_note');
    const bm201 = (preNodes.find(r => r.id === N201) || {}).bookmark_note;
    const bm202 = (preNodes.find(r => r.id === N202) || {}).bookmark_note;
    ok('PRE', '测前状态：0201 持书签「' + bm201 + '」、0202 无书签', !!bm201 && !bm202, JSON.stringify(preNodes));
    const w0 = new Date(Date.now() - 8000).toISOString();

    const opened = await openNode(N202);
    ok('OPEN', '打开节点 0202（指标口径与原子指标）', opened);
    const btnReady = await wf(() => !!document.querySelector('#zf22BookmarkBtn'), 60000);
    ok('BTN', 'b74 接管后书签按钮 #zf22BookmarkBtn 就位', btnReady);
    const bm = await measure('#zf22BookmarkBtn');
    ok('BTNVIS', '书签按钮可见且坐标命中自身', !!(bm && bm.visible && bm.hitSelf), JSON.stringify(bm));
    if (bm && bm.visible) await p.mouse.click(bm.x, bm.y);

    const modalUp = await wf(() => {
      const el = document.getElementById('zf22BookmarkModal');
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return getComputedStyle(el).display !== 'none' && r.width > 0 && r.height > 0;
    }, 30000);
    ok('MODAL', '书签弹窗打开（#zf22BookmarkModal 可见）', modalUp);
    await p.evaluate(() => { const t = document.querySelector('#zf22BmNote'); if (t) t.value = '批316探针临时书签（测后恢复）'; });

    const saveSel = '#zf22BookmarkModal [data-b74-act="bm-set"]';
    const sv = await measure(saveSel);
    ok('SAVEVIS', '保存按钮可见且坐标命中自身（bm-set，含互斥释放语义）', !!(sv && sv.visible && sv.hitSelf), JSON.stringify(sv));
    const toastsBefore = await p.evaluate(() => window.__TOASTS.length);

    const t0 = Date.now();
    if (sv && sv.visible) await p.mouse.click(sv.x, sv.y);

    /* 收敛轮询①：弹窗消失（U.close 是元素移除，50ms 粒度） */
    const tModal = await pollPage(() => !document.getElementById('zf22BookmarkModal'), 50, 15000);
    ok('CLOSE', '保存成功后弹窗收敛关闭（t=' + tModal.ms + 'ms，上限 15000ms）', tModal.ok, 'modal 15s 内未消失');

    /* 收敛轮询②：v_events 落库（400ms 粒度，最多 20s） */
    let evHit = null; const tEv0 = Date.now();
    while (Date.now() - tEv0 < 20000 && !evHit) {
      const rows = await rest('v_events?select=object_type,object_id,action,detail,created_at&created_at=gt.' + encodeURIComponent(w0) + '&order=created_at.desc&limit=10').catch(() => []);
      evHit = (rows || []).find(r => r.object_id === N202 &&
        (String(r.action).indexOf('bookmark') >= 0 || (r.detail && String(r.detail.field || '').indexOf('bookmark') >= 0)));
      if (!evHit) await sleep(400);
    }
    const tEvent = evHit ? (Date.now() - t0) : -1;
    ok('EVENT', 'v_events 落书签变更事件（t=' + tEvent + 'ms）', !!evHit, JSON.stringify(evHit));
    if (evHit) console.log('  事件行: ' + JSON.stringify(evHit).slice(0, 400));

    const rpcCalls = await p.evaluate(() => window.__RPC.filter(r => r.fn === 'fn_node_bookmark_set'));
    /* 首条 400 为 b74 rpcReady 探测（空参干跑，tests/smoke 白名单历史固有）；实存须见 2xx */
    ok('RPC', '页面侧 fn_node_bookmark_set 实存调用成功（存在 2xx；400=就绪探测属白名单）',
      rpcCalls.some(r => r.status >= 200 && r.status < 300), JSON.stringify(rpcCalls));
    const toasts = await p.evaluate(i => window.__TOASTS.slice(i), toastsBefore);
    console.log('  toast 流水: ' + JSON.stringify(toasts.map(t => t.text)));
    ok('TOAST', '出现「已设为当前位置 / 解除旧书签」toast',
      toasts.some(t => t.text.indexOf('已设为当前位置') >= 0), JSON.stringify(toasts));

    /* 恢复：书签还给 0201（服务端互斥自动释放 0202） */
    const rr = await rpc('fn_node_bookmark_set', { p_node: N201, p_note: bm201 });
    const post = await rest('v_nodes?id=in.(' + N201 + ',' + N202 + ')&select=id,bookmark_note');
    const p201 = (post.find(r => r.id === N201) || {}).bookmark_note;
    const p202 = (post.find(r => r.id === N202) || {}).bookmark_note;
    ok('RESTORE', '原状恢复：0201 书签=「' + bm201 + '」、0202 书签已释放',
      p201 === bm201 && !p202, JSON.stringify({ rpcRet: rr, post: post }));

    console.log('TIMING t_click→modal_closed=' + tModal.ms + 'ms  t_click→event_visible_via_REST=' + tEvent + 'ms');
    console.log('VERDICT-280 ' + (tModal.ok && evHit
      ? '弹窗于保存点击后 ' + tModal.ms + 'ms 收敛关闭、事件落库——关闭时序无缺拍，BUG-280 不属实（QA 当帧采样落在服务端往返窗口内）'
      : '弹窗 15s 内未关闭或事件未落库——BUG-280 属实，需修'));
  }

  /* ============================== BUG-281 ============================== */
  if (MODE === '281') {
    const preExt = await rest('v_node_ext?id=eq.' + N202 + '&select=id,node_role,rev');
    ok('PRE', '测前状态：0202 角色=普通', preExt[0] && preExt[0].node_role === '普通', JSON.stringify(preExt));

    const opened = await openNode(N202);
    ok('OPEN', '打开节点 0202', opened);
    const selReady = await wf(() => !!document.querySelector('#zfIt10Bar select[data-it10-role]'), 90000);
    ok('SEL', 'it10 角色下拉就位（#zfIt10Bar）', selReady);
    const base = await p.evaluate(() => ({
      tag: (document.querySelector('#zfIt10Bar .zfmod-tag') || {}).textContent || '',
      val: (document.querySelector('#zfIt10Bar select[data-it10-role]') || {}).value || ''
    }));
    console.log('  基线: ' + JSON.stringify(base));

    /* 普通 → 索引页 */
    const t0 = Date.now();
    await p.select('#zfIt10Bar select[data-it10-role]', '索引页');
    const tIdx = await pollPage(() => {
      const tag = (document.querySelector('#zfIt10Bar .zfmod-tag') || {}).textContent || '';
      const sel = document.querySelector('#zfIt10Bar select[data-it10-role]');
      return (tag.indexOf('索引页') >= 0 && sel && sel.value === '索引页' && !sel.disabled)
        ? { tag: tag, val: sel.value } : null;
    }, 100, 30000);
    ok('TO-INDEX', '改「索引页」后栏内 tag+下拉收敛重绘（t=' + tIdx.ms + 'ms，上限 30s）', tIdx.ok, JSON.stringify(tIdx));

    /* 索引页 → 普通（QA 原方向） */
    const t1 = Date.now();
    await p.select('#zfIt10Bar select[data-it10-role]', '普通');
    const tNor = await pollPage(() => {
      const tag = (document.querySelector('#zfIt10Bar .zfmod-tag') || {}).textContent || '';
      const sel = document.querySelector('#zfIt10Bar select[data-it10-role]');
      return (tag.indexOf('普通节点') >= 0 && sel && sel.value === '普通' && !sel.disabled)
        ? { tag: tag, val: sel.value } : null;
    }, 100, 30000);
    ok('TO-NORMAL', '「索引页→普通」后栏内 tag+下拉收敛重绘（t=' + tNor.ms + 'ms，上限 30s）', tNor.ok, JSON.stringify(tNor));

    const toasts = await p.evaluate(() => window.__TOASTS.map(t => t.text));
    console.log('  toast 流水: ' + JSON.stringify(toasts.slice(-4)));
    const postExt = await rest('v_node_ext?id=eq.' + N202 + '&select=id,node_role,rev');
    ok('FINAL', '终态核验：0202 角色=普通（与测前一致）', postExt[0] && postExt[0].node_role === '普通', JSON.stringify(postExt));

    console.log('TIMING t_change→repaint(普通→索引页)=' + tIdx.ms + 'ms  t_change→repaint(索引页→普通)=' + tNor.ms + 'ms');
    console.log('VERDICT-281 ' + (tIdx.ok && tNor.ok
      ? '两方向变更均在 ' + Math.max(tIdx.ms, tNor.ms) + 'ms 内收敛重绘——重绘链完整，BUG-281 不属实（QA 观察窗短于 refresh 全链耗时）'
      : '变更后 30s 内未收敛——BUG-281 属实，需补 paint'));
  }

  /* ============================== BUG-278（部署后） ============================== */
  if (MODE === '278') {
    const wrapped = await wf(() => !!(window.ZF_M6 && window.ZF_M6.openDetail && window.ZF_M6.openDetail.__zfb302), 120000);
    ok('WRAP', 'b302 包装在位（ZF_M6.openDetail.__zfb302）', wrapped);

    const w0 = new Date(Date.now() - 8000).toISOString();
    await p.evaluate(() => { location.hash = '#projects'; });
    const rowsUp = await wf(() => document.querySelectorAll('[data-zf-m6-open]').length >= 1, 60000);
    ok('LIST', '项目列表渲染（[data-zf-m6-open] ≥1）', rowsUp);
    const first = await p.evaluate(() => {
      const el = document.querySelector('[data-zf-m6-open]');
      if (!el) return null;
      const pid = el.getAttribute('data-zf-m6-open');
      let name = '';
      try {
        const rows = (window.ZF_M6 && window.ZF_M6._state && window.ZF_M6._state.rows) || [];
        const r = rows.find(x => String(x.id) === String(pid));
        name = r ? (r.name || r.company || '') : '';
      } catch (e) {}
      return { pid: pid, name: name };
    });
    ok('PICK', '取首行项目 ' + (first && first.name) + '（' + (first && first.pid || '').slice(0, 8) + '…）', !!(first && first.pid), JSON.stringify(first));

    const m = await measure('[data-zf-m6-open="' + first.pid + '"]');
    ok('VIS', '项目行可见且坐标命中自身（先量再点）', !!(m && m.visible && m.hitSelf), JSON.stringify(m));
    const t0 = Date.now();
    if (m && m.visible) await p.mouse.click(m.x, m.y);

    const nav = await pollPage(pid => location.hash === '#project-detail/' + pid &&
      !!document.querySelector('#page-project-detail.active'), 100, 15000, first.pid);
    ok('NAV', '真实点击后跳转 #project-detail/<id>（t=' + nav.ms + 'ms）', nav.ok, 'hash 未跳转');

    /* v_events 落 project_open（REST 400ms 轮询，上限 25s） */
    let ev = null; const tEv0 = Date.now();
    while (Date.now() - tEv0 < 25000 && !ev) {
      const rows = await rest('v_events?select=object_type,object_id,action,detail,created_at&action=eq.project_open&object_id=eq.' +
        first.pid + '&created_at=gt.' + encodeURIComponent(w0) + '&order=created_at.desc&limit=3').catch(() => []);
      ev = (rows || [])[0] || null;
      if (!ev) await sleep(400);
    }
    const tEvent = ev ? (Date.now() - t0) : -1;
    ok('EVENT', 'v_events 落 project_open（t=' + tEvent + 'ms）', !!ev, JSON.stringify(ev));
    if (ev) console.log('  事件行: ' + JSON.stringify(ev).slice(0, 400));
    const rpcCalls = await p.evaluate(() => window.__RPC.filter(r => r.fn === 'fn_event_add'));
    ok('RPC', '页面侧 fn_event_add 调用成功（存在 2xx）',
      rpcCalls.some(r => r.status >= 200 && r.status < 300), JSON.stringify(rpcCalls));

    /* 仪表盘「最近打开」首行 = 该项目 */
    await p.evaluate(() => { location.hash = '#dashboard'; });
    await p.evaluate(() => { try { window.ZF_MOD.api.nav('dashboard'); } catch (e) {} });
    const dash = await pollPage(name => {
      const list = document.querySelector('#page-dashboard .activity-list');
      const rows = Array.from((list && list.querySelectorAll('.activity-item .activity-copy span')) || [])
        .map(c => c.textContent || '');
      return rows.length && rows[0].indexOf('打开项目「' + name + '」') === 0 ? rows[0] : null;
    }, 300, 25000, first.name);
    ok('DASH', '「最近打开」首行=打开项目「' + first.name + '」（t=' + dash.ms + 'ms）', dash.ok, String(dash.value));

    console.log('TIMING t_click→nav=' + nav.ms + 'ms  t_click→event_via_REST=' + tEvent + 'ms  t_click→dash_first=' + dash.ms + 'ms');
    console.log('VERDICT-278 ' + (nav.ok && ev && dash.ok ? '线上修复生效' : '线上验收未过'));
  }

  ok('JSERR', '全程零 JS 异常', jsErrs.length === 0, jsErrs.slice(0, 3).join(' || '));
  await browser.close();
  console.log(fails === 0 ? 'PROBE_' + MODE + '_ALL_PASS (' + out.length + ' 断言)' : 'PROBE_' + MODE + '_FAILS=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('PROBE_CRASH', e); process.exit(2); });
