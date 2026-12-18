#!/usr/bin/env node
/* tools/live_check_b362.cjs — 批362 线上全链实测
 * ① M3-F22 标签定义与使用计数（mod-tag 批80 已接线，本批验收实测）：
 *   验收① 改定义不影响任何节点的标签绑定；验收② 新建节点打标签计数即时+1、删除节点后-1；
 *   验收③ 0 使用标签可一键筛出并批量解绑。
 * ② M8-F04 原始资料库验收②③：
 *   验收② 同名不同内容并存且互不覆盖；验收③ 非敏感就地展开/再点还原、敏感走揭示留痕（A7 口径）；
 *   附带①按标签可筛：v_materials.tags 列现状取证。
 * 夹具：B362 前缀标签×2/节点×1/资料×3，测后全部经应用内写路径清理（fn_tag_delete /
 *   fn_node_trash(恢复后摘标签再软删) / fn_material_delete 逐字确认），残留如实披露。
 * 环境变量：PROBE_BASE / PROBE_EMAIL / PROBE_PASSWORD / PROBE_CHROME / PROBE_PROXY
 * 跑法：node tools/live_check_b362.cjs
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
const STAMP = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14);
const TAGA = 'B362夹具标签A-' + STAMP;
const TAGB = 'B362夹具标签B-' + STAMP;
const DEF1 = '定义一（批362夹具 ' + STAMP + '）';
const DEF2 = '定义二·改后（批362夹具 ' + STAMP + '）';
const NODET = 'B362夹具节点-' + STAMP;
const MATDUP = 'B362同名资料-' + STAMP;
const BODY1 = '正文甲·同名不同内容·第一份（' + STAMP + '）\n用于验收②并存互不覆盖。';
const BODY2 = '正文乙·同名不同内容·第二份（' + STAMP + '）\n内容不同于第一份。';
const MATSENS = 'B362敏感资料-' + STAMP;
const BODYS = '敏感正文·口令/密钥占位（' + STAMP + '）';

const out = [];
let fails = 0;
function ok(id, name, cond, detail) {
  const line = (cond ? '[PASS] ' : '[FAIL] ') + id + ' ' + name +
    (cond ? '' : ' | ' + String(detail == null ? '' : detail).slice(0, 600));
  out.push(line);
  console.log(line);
  if (!cond) fails++;
  return !!cond;
}
function info(s) { console.log('   ' + s); }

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
async function rpc(fn, args) {
  const b = await curl(['-X', 'POST', SUPA + '/rest/v1/rpc/' + fn,
    '-H', 'apikey: ' + ANON, '-H', 'Authorization: Bearer ' + TOKEN,
    '-H', 'Content-Type: application/json', '-d', JSON.stringify(args || {})]);
  try { return JSON.parse(b); } catch (e) { return { __raw: b.slice(0, 400) }; }
}
async function rest(path) {
  const b = await curl(['-H', 'apikey: ' + ANON, '-H', 'Authorization: Bearer ' + TOKEN,
    SUPA + '/rest/v1/' + path]);
  try { return JSON.parse(b); } catch (e) { return { __parse_error: b.slice(0, 300) }; }
}
async function tagList() { return rpc('fn_tag_list', {}); }
function tagOf(r, name) {
  const items = (r && r.items) || [];
  for (let i = 0; i < items.length; i++) if (items[i].name === name) return items[i];
  return null;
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
  console.log('== live_check_b362 ' + new Date().toISOString() + ' stamp=' + STAMP + ' ==');

  /* ---------- 阶段0·REST 预备：夹具标签A(带定义)/B、夹具节点挂标签A ---------- */
  const mods = await rest('v_module_stats?select=module_id,name&limit=5');
  const MOD = Array.isArray(mods) && mods[0] && mods[0].module_id;
  ok('PRE-MOD', '取到一个在库模块（挂夹具节点用）', !!MOD, JSON.stringify(mods).slice(0, 300));
  if (!MOD) { console.log('ABORT 无模块'); process.exit(2); }
  info('夹具模块：' + (mods[0].name || MOD));

  const up1 = await rpc('fn_tag_upsert', { p_name: TAGA, p_definition: DEF1 });
  const up2 = await rpc('fn_tag_upsert', { p_name: TAGB });
  const badUp = (r) => r && (r.code || r.__raw || r.__parse_error);
  ok('PRE-TAGA', 'fn_tag_upsert 建夹具标签A（带一句定义，p_definition 已受理）', !badUp(up1), JSON.stringify(up1).slice(0, 300));
  ok('PRE-TAGB', 'fn_tag_upsert 建夹具标签B（无定义，可选缺省）', !badUp(up2), JSON.stringify(up2).slice(0, 300));

  const tl0 = await tagList();
  const ta0 = tagOf(tl0, TAGA), tb0 = tagOf(tl0, TAGB);
  ok('PRE-LIST', 'fn_tag_list 返回 items/total/zeroUse 且夹具标签在列（A 带定义、usageCount=0）',
    !!(ta0 && tb0 && ta0.definition === DEF1 && Number(ta0.usageCount) === 0 && typeof tl0.zeroUse === 'number'),
    JSON.stringify({ ta0: ta0, tb0: tb0, zeroUse: tl0 && tl0.zeroUse }).slice(0, 400));

  const cn = await rpc('fn_node_create', {
    p_module: MOD, p_parent: null, p_number: null, p_title: NODET, p_path: null,
    p_status: '未整理', p_mastery: '未学'
  });
  const NID = cn && (cn.id || cn.node_id || (cn.node && cn.node.id) || (Array.isArray(cn) && cn[0] && cn[0].id));
  ok('PRE-NODE', 'fn_node_create 建夹具节点', !!NID, JSON.stringify(cn).slice(0, 300));
  if (!NID) { console.log('ABORT 夹具节点创建失败'); process.exit(2); }

  const ut = await rpc('fn_node_update', { p_node: NID, p_patch: { tags: [TAGA] } });
  const tl1 = await tagList();
  const ta1 = tagOf(tl1, TAGA);
  ok('T2-PLUS1', '验收②前半·新建节点打上标签后计数即时 +1（fn_tag_list usageCount 0→1）',
    !!(ta1 && Number(ta1.usageCount) === 1),
    JSON.stringify({ before: ta0 && ta0.usageCount, after: ta1 && ta1.usageCount, upd: ut }).slice(0, 400));

  /* ---------- 阶段1·浏览器：登录 → 标签库抽屉 UI 实测 ---------- */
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
  const wf = (fn, timeout, ...rest) => p.waitForFunction.apply(p, [fn, { timeout: timeout }].concat(rest)).then(() => true).catch(() => false);
  function measure(sel) {
    return p.evaluate(s => {
      const el = document.querySelector(s);
      if (!el) return null;
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return { x: r.x + r.width / 2, y: r.y + r.height / 2,
        visible: st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0,
        hitSelf: !!(hit && (hit === el || el.contains(hit))) };
    }, sel);
  }
  async function boot() {
    await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 300000 });
    const gate = await wf(() => !!(window.ZF_API && document.querySelector('#lockEmailInput')), 240000);
    if (gate) {
      const locked = await p.evaluate(() => document.body.classList.contains('zf-locked'));
      if (locked) {
        await p.evaluate(() => { document.querySelector('#lockEmailInput').value = ''; });
        await p.type('#lockEmailInput', EMAIL);
        await p.type('#lockPasswordInput', PASSWORD);
        await p.click('#unlockBtn');
      }
    }
    const unlocked = await wf(() => !document.body.classList.contains('zf-locked'), 600000);
    const ready = unlocked ? await wf(() =>
      !!(window.ZF_MOD && window.ZF_MOD.ready === true && window.ZF_MOD.api &&
        window.ZF_MOD.api.D && Array.isArray(window.ZF_MOD.api.D.modules)), 240000) : false;
    return ready;
  }

  const ready0 = await boot();
  ok('READY', '登录 + ZF_MOD.ready + 数据装载', ready0);
  if (!ready0) { await browser.close(); console.log('ABORT 登录未就绪'); process.exit(2); }

  /* 开标签库抽屉（侧栏「标签库」入口，mod-tag ensureNav 注入） */
  const navM = await measure('#zf80NavItem');
  ok('UI-NAV', '侧栏「标签库」入口存在且可见可点（mod-tag 已注册加载）', !!(navM && navM.visible), JSON.stringify(navM));
  if (navM && navM.visible) await p.mouse.click(navM.x, navM.y);
  const drawerOpen = await wf(() => {
    const el = document.querySelector('#zf80Panel');
    return !!(el && el.querySelector('.zf80-row'));
  }, 120000);
  ok('UI-DRAWER', '点入口开出标签库抽屉并渲染标签行', drawerOpen);

  /* 验收② UI 侧：计数「被 1 个节点使用」上屏 */
  const rowA = await p.evaluate((name) => {
    const rows = Array.from(document.querySelectorAll('.zf80-row'));
    const row = rows.filter(r => r.getAttribute('data-zf80-name') === name)[0];
    if (!row) return null;
    const cnt = row.querySelector('.zf80-count');
    const def = row.querySelector('.zf80-def');
    return { countText: cnt ? cnt.textContent : null, defVal: def ? def.value : null,
      hidden: row.hidden };
  }, TAGA);
  ok('UI-COUNT1', '验收② UI 侧·标签A 行显示「被 1 个节点使用」（计数随新建节点即时 +1）',
    !!(rowA && rowA.countText && rowA.countText.indexOf('被 1 个节点使用') >= 0), JSON.stringify(rowA));
  ok('UI-DEF-SHOW', '标签A 行的「一句定义」输入框预填已保存的定义（可选字段）',
    !!(rowA && rowA.defVal === DEF1), JSON.stringify(rowA));

  /* 验收①：UI 改定义 → 保存 → 绑定不受影响（REST 复核节点 tags 与计数） */
  await p.evaluate((name, val) => {
    const rows = Array.from(document.querySelectorAll('.zf80-row'));
    const row = rows.filter(r => r.getAttribute('data-zf80-name') === name)[0];
    const inp = row.querySelector('.zf80-def');
    inp.value = val;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  }, TAGA, DEF2);
  const saveM = await p.evaluate((name) => {
    const rows = Array.from(document.querySelectorAll('.zf80-row'));
    const row = rows.filter(r => r.getAttribute('data-zf80-name') === name)[0];
    const btn = row.querySelector('[data-tag-act="save-def"]');
    if (!btn) return null;
    btn.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = btn.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, TAGA);
  if (saveM) await p.mouse.click(saveM.x, saveM.y);
  const defSaved = await wf((name, val) => {
    const rows = Array.from(document.querySelectorAll('.zf80-row'));
    const row = rows.filter(r => r.getAttribute('data-zf80-name') === name)[0];
    const inp = row && row.querySelector('.zf80-def');
    return !!(inp && inp.value === val);
  }, 60000, TAGA, DEF2);
  ok('UI-DEF-SAVE', '点「保存定义」后抽屉重取重画，定义已更新为改后值', defSaved);

  const afterDef = await rest('v_nodes?id=eq.' + NID + '&select=id,tags,deleted_at');
  const tl2 = await tagList();
  const ta2 = tagOf(tl2, TAGA);
  const nodeRow = Array.isArray(afterDef) && afterDef[0];
  ok('T1-DEF-SAFE', '验收①·改定义不影响任何节点的标签绑定（节点 tags 仍含标签A、计数仍 1）',
    !!(nodeRow && Array.isArray(nodeRow.tags) && nodeRow.tags.indexOf(TAGA) >= 0 &&
       ta2 && Number(ta2.usageCount) === 1 && ta2.definition === DEF2),
    JSON.stringify({ node: nodeRow, count: ta2 && ta2.usageCount, def: ta2 && ta2.definition }).slice(0, 400));

  /* 验收③：0 使用筛出——勾「只看 0 使用」后标签A(1 用)隐藏、标签B(0 用)可见 */
  await p.evaluate(() => {
    const cb = document.querySelector('[data-tag-act="zero-only"]');
    if (cb && !cb.checked) cb.click();
  });
  const filt = await wf((a, b) => {
    const rows = Array.from(document.querySelectorAll('.zf80-row'));
    const ra = rows.filter(r => r.getAttribute('data-zf80-name') === a)[0];
    const rb = rows.filter(r => r.getAttribute('data-zf80-name') === b)[0];
    return !!(ra && rb && ra.hidden === true && rb.hidden === false);
  }, 30000, TAGA, TAGB);
  ok('T3-FILTER', '验收③·勾「只看 0 使用标签」：在用标签A 隐藏、0 使用标签B 单独筛出', filt);

  /* 验收③：批量解绑——勾标签B → 批量解绑所选 → 确认 → 标签消失 */
  await p.evaluate((name) => {
    const rows = Array.from(document.querySelectorAll('.zf80-row'));
    const row = rows.filter(r => r.getAttribute('data-zf80-name') === name)[0];
    const cb = row && row.querySelector('[data-tag-act="pick"]');
    if (cb && !cb.checked) cb.click();
  }, TAGB);
  const unbM = await measure('[data-tag-act="unbind"]');
  if (unbM && unbM.visible) await p.mouse.click(unbM.x, unbM.y);
  const cfmM = await wf(() => !!document.querySelector('#zf80Confirm [data-tag-act="confirm-ok"]'), 30000)
    ? await measure('#zf80Confirm [data-tag-act="confirm-ok"]') : null;
  if (cfmM && cfmM.visible) await p.mouse.click(cfmM.x, cfmM.y);
  const tagBGone = await wf((b) => {
    if (!window.ZF_LK80) return false;
    const rows = Array.from(document.querySelectorAll('.zf80-row'));
    return rows.filter(r => r.getAttribute('data-zf80-name') === b).length === 0 &&
      document.querySelectorAll('#zf80Confirm').length === 0;
  }, 60000, TAGB);
  const tl3 = await tagList();
  const tb3 = tagOf(tl3, TAGB);
  ok('T3-BULK', '验收③·勾选 0 使用标签B 批量解绑（fn_tag_delete 逐条）：UI 行消失 + REST 列表已除名',
    tagBGone && !tb3, JSON.stringify({ uiGone: tagBGone, rest: tb3 }).slice(0, 300));

  /* 取消 0 使用筛选，回到全量 */
  await p.evaluate(() => {
    const cb = document.querySelector('[data-tag-act="zero-only"]');
    if (cb && cb.checked) cb.click();
  });

  /* ---------- 阶段2·REST：删节点计数 -1 → 清标签A → 节点摘标签复位 ---------- */
  const tr = await rpc('fn_node_trash', { p_node: NID });
  const tl4 = await tagList();
  const ta4 = tagOf(tl4, TAGA);
  ok('T2-MINUS1', '验收②后半·删除节点后计数 -1（fn_node_trash 后 usageCount 1→0）',
    !!(ta4 && Number(ta4.usageCount) === 0),
    JSON.stringify({ before: 1, after: ta4 && ta4.usageCount, trash: tr }).slice(0, 400));

  const tdA = await rpc('fn_tag_delete', { p_tag: (ta4 && ta4.id) || (ta2 && ta2.id) });
  const tl5 = await tagList();
  ok('CLEAN-TAGA', '清理·fn_tag_delete 删夹具标签A（仅解绑，此时已 0 使用）', !tagOf(tl5, TAGA), JSON.stringify(tdA).slice(0, 200));

  /* 节点复位：恢复 → 摘掉标签（此时标签已删，tags 数组里只是字符串残留，清空） → 再软删 */
  const rs = await rpc('fn_node_restore', { p_node: NID });
  await rpc('fn_node_update', { p_node: NID, p_patch: { tags: [] } });
  const tr2 = await rpc('fn_node_trash', { p_node: NID });
  info('节点复位：restore=' + JSON.stringify(rs).slice(0, 80) + ' re-trash=' + JSON.stringify(tr2).slice(0, 80));

  /* ---------- 阶段3·资料库：同名并存 + 敏感遮蔽（REST 建夹具 → REST 复核） ---------- */
  const m1 = await rpc('fn_material_add', { p_title: MATDUP, p_body: BODY1, p_is_sensitive: false, p_type: 'note' });
  const m2 = await rpc('fn_material_add', { p_title: MATDUP, p_body: BODY2, p_is_sensitive: false, p_type: 'note' });
  const m3 = await rpc('fn_material_add', { p_title: MATSENS, p_body: BODYS, p_is_sensitive: true, p_type: 'note' });
  info('materials add: ' + JSON.stringify([m1, m2, m3]).slice(0, 300));

  const dupRows = await rest('v_materials?title=eq.' + encodeURIComponent(MATDUP) + '&select=id,title,body,is_sensitive,content_masked,material_type,tags&order=created_at.asc');
  const twoOk = Array.isArray(dupRows) && dupRows.length === 2 && dupRows[0].id !== dupRows[1].id;
  const bodies = twoOk ? dupRows.map(r => r.body) : [];
  ok('M2-COEXIST', '验收②·同名不同内容两条并存（2 行、id 不同），库侧不互覆',
    twoOk, JSON.stringify(dupRows).slice(0, 400));
  ok('M2-NOOVERWRITE', '验收②·同名两条正文各自完整（甲≠乙、均与写入一致，后者未覆盖前者）',
    twoOk && bodies.indexOf(BODY1) >= 0 && bodies.indexOf(BODY2) >= 0,
    JSON.stringify(bodies).slice(0, 300));

  const sensRows = await rest('v_materials?title=eq.' + encodeURIComponent(MATSENS) + '&select=id,title,body,is_sensitive,content_masked&limit=5');
  const sRow = Array.isArray(sensRows) && sensRows[0];
  ok('M3-MASK', '验收③敏感侧·v_materials 对敏感行遮蔽正文（body=null + content_masked=true，A7 口径）',
    !!(sRow && sRow.is_sensitive === true && sRow.body == null && sRow.content_masked === true),
    JSON.stringify(sensRows).slice(0, 300));
  const SID = sRow && sRow.id;

  /* ---------- 阶段4·浏览器：资料库 UI 就地展开/还原 + 敏感本次查看 ---------- */
  await p.reload({ waitUntil: 'domcontentloaded', timeout: 300000 });
  /* 重载后立即 hook pushState 计数：boot 尾部 bootNavKeepModals(nav('dashboard')) 的程序化
     导航发生在 ZF_MOD.ready/D.modules 之后（loadProfile+renderAll 之后），只等就绪旗标会在
     这个窗口内抢跑切页、随后被 boot 尾部 nav 兜回 dashboard（批362 实证：page-inbox display:none）。
     等 pushState 计数 ≥1（boot 尾部导航已真正发生）再切页即可彻底避开。 */
  await p.evaluate(() => {
    if (window.ZF_UI && window.ZF_UI.navigate && !window.__zfB362NavHooked) {
      window.__zfB362NavHooked = true; window.__zfB362Navs = 0; window.__zfB362NavLog = [];
      const orig = window.ZF_UI.navigate.bind(window.ZF_UI);
      window.ZF_UI.navigate = function (route) { window.__zfB362Navs = (window.__zfB362Navs || 0) + 1; window.__zfB362NavLog.push(String(route)); return orig(route); };
    }
  });
  const ready1 = await wf(() => !!(window.ZF_MOD && window.ZF_MOD.ready === true), 300000) &&
    await wf(() => !document.body.classList.contains('zf-locked'), 60000) &&
    await wf(() => !!(window.ZF_MOD && window.ZF_MOD.api && window.ZF_MOD.api.D && Array.isArray(window.ZF_MOD.api.D.modules)), 240000);
  const bootNavDone = await wf(() => (window.__zfB362Navs || 0) >= 1, 240000);  /* boot 尾部 nav('dashboard') 已发生 */
  ok('RELOAD', '建资料后重载就绪（会话保持 + 数据装载完成 + boot 尾部导航已发生）', ready1 && bootNavDone,
    'bootNavs=' + (await p.evaluate(() => window.__zfB362Navs || 0)));

  await p.evaluate(() => { location.hash = '#inbox'; });
  const inboxReady = await wf(() => {
    const pg = document.querySelector('#page-inbox');
    return !!(pg && pg.classList.contains('active'));
  }, 60000);
  const tabM = await measure('#resourceTabBtn');
  if (tabM && tabM.visible) await p.mouse.click(tabM.x, tabM.y);
  /* 切页核验：真实点击可能因 html smooth 滚动陈旧坐标点中侧栏导航被带离收件箱——
     双条件校验（仍在收件箱页 + #resourceView 已显示），被带偏则复位 hash 后兜底程序化切页 */
  let tabSwapped = await wf(() => {
    const rv = document.querySelector('#resourceView');
    const pg = document.querySelector('#page-inbox');
    return !!(rv && !rv.hidden && pg && pg.classList.contains('active'));
  }, 20000);
  let tabClickMode = 'mouse';
  if (!tabSwapped) {
    await p.evaluate(() => { location.hash = '#inbox'; });
    await wf(() => {
      const pg = document.querySelector('#page-inbox');
      return !!(pg && pg.classList.contains('active'));
    }, 60000);
    await p.evaluate(() => { const b = document.querySelector('#resourceTabBtn'); if (b) b.click(); });
    tabSwapped = await wf(() => {
      const rv = document.querySelector('#resourceView');
      const pg = document.querySelector('#page-inbox');
      return !!(rv && !rv.hidden && pg && pg.classList.contains('active'));
    }, 20000);
    tabClickMode = 'programmatic-fallback';
  }
  const resReady = await wf(() => {
    const c = document.querySelector('#resourceView .resource-card');
    if (!c) return false;
    const r = c.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }, 120000);
  if (!resReady) {
    const dbg = await p.evaluate(() => {
      const out = [];
      let el = document.querySelector('#resourceView .resource-card');
      const rect = el ? el.getBoundingClientRect() : null;
      while (el && el !== document.documentElement) {
        const st = getComputedStyle(el);
        out.push((el.id ? '#' + el.id : '') + (el.className ? '.' + String(el.className).split(' ').slice(0,3).join('.') : '') +
          ' display=' + st.display + ' vis=' + st.visibility + ' w=' + el.getBoundingClientRect().width);
        el = el.parentElement;
      }
      return { rect: rect ? { x: rect.x, y: rect.y, w: rect.width, h: rect.height } : null, chain: out.slice(0, 12) };
    });
    await p.screenshot({ path: '/tmp/b362_resdbg.png', fullPage: false });
    console.log('[dbg] resReady fail chain:', JSON.stringify(dbg));
  }
  ok('M-INBOX', '进收件箱「资料库」页签，资料卡渲染（视图可见）', inboxReady && resReady, JSON.stringify({ inboxReady: inboxReady, resReady: resReady, tabSwapped: tabSwapped, tabClickMode: tabClickMode }));

  /* 同名两卡同屏（资料卡分批补绘，先等两张都上屏再断言） */
  const dupShown = await wf((title) => {
    const cards = Array.from(document.querySelectorAll('#resourceView .resource-card'));
    return cards.filter(c => (c.textContent || '').indexOf(title) >= 0).length === 2;
  }, 120000, MATDUP);
  const dupCards = await p.evaluate((title) => {
    const cards = Array.from(document.querySelectorAll('#resourceView .resource-card'));
    return cards.filter(c => (c.textContent || '').indexOf(title) >= 0).length;
  }, MATDUP);
  ok('M2-UI-COEXIST', '验收② UI 侧·资料库同屏显示两张同名卡（同名并存用户可见）', dupShown && dupCards === 2, 'cards=' + dupCards);

  /* 非敏感：查看资料→就地展开正文→再点收起还原 */
  const openBtn = await p.evaluate((title, bodyHead) => {
    const cards = Array.from(document.querySelectorAll('#resourceView .resource-card'));
    const card = cards.filter(c => (c.textContent || '').indexOf(title) >= 0 && (c.textContent || '').indexOf(bodyHead) < 0)[0];
    if (!card) return null;
    const btn = card.querySelector('[data-zf-material-open]');
    if (!btn) return { err: '无查看资料按钮' };
    btn.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = btn.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, text: btn.textContent };
  }, MATDUP, '正文甲');
  let openDbg = null;
  if (!(openBtn && openBtn.x)) {
    openDbg = await p.evaluate(() => {
      const rv = document.querySelector('#resourceView');
      const hiddenChain = [];
      let el = document.querySelector('#resourceView .resource-card [data-zf-material-open]');
      while (el && el !== document.body) {
        if (el.hidden) hiddenChain.push(el.id || el.className);
        el = el.parentElement;
      }
      return { rvHidden: rv ? rv.hidden : null, hiddenChain: hiddenChain };
    });
  }
  ok('M3-OPENBTN', '验收③非敏感侧·同名卡上有「查看资料」按钮（非敏感不走揭示）',
    !!(openBtn && openBtn.x), JSON.stringify(openBtn) + (openDbg ? ' dbg=' + JSON.stringify(openDbg) : ''));
  if (openBtn && openBtn.x) await p.mouse.click(openBtn.x, openBtn.y);
  const expanded = await wf((title) => {
    const cards = Array.from(document.querySelectorAll('#resourceView .resource-card'));
    const card = cards.filter(c => (c.textContent || '').indexOf(title) >= 0)[0];
    if (!card) return false;
    const box = card.querySelector('.zf-material-body');
    const btn = card.querySelector('[data-zf-material-open]');
    /* 列表 order=created_at.desc（新在前）：点开的首张同名卡可能是甲或乙，正文为两者任一即真 */
    const txt = box ? (box.textContent || '') : '';
    return !!(box && (txt.indexOf('正文甲') >= 0 || txt.indexOf('正文乙') >= 0) && btn && btn.textContent === '收起正文');
  }, 30000, MATDUP);
  let expDbg = null;
  if (!expanded) {
    expDbg = await p.evaluate((title) => {
      const cards = Array.from(document.querySelectorAll('#resourceView .resource-card'))
        .filter(c => (c.textContent || '').indexOf(title) >= 0);
      return cards.map(c => {
        const btn = c.querySelector('[data-zf-material-open]');
        const box = c.querySelector('.zf-material-body');
        return { btnText: btn ? btn.textContent : null,
          boxText: box ? (box.textContent || '').slice(0, 80) : null,
          openState: btn ? (btn.dataset.zfMaterialOpenState || null) : null };
      });
    }, MATDUP);
  }
  ok('M3-EXPAND', '验收③非敏感侧·点「查看资料」就地展开正文（.zf-material-body 上屏、按钮变「收起正文」）', expanded,
    expDbg ? 'dbg=' + JSON.stringify(expDbg) : '');
  const closeBtnM = await p.evaluate((title) => {
    const cards = Array.from(document.querySelectorAll('#resourceView .resource-card'));
    const card = cards.filter(c => {
      const btn = c.querySelector('[data-zf-material-open]');
      return btn && btn.textContent === '收起正文' && (c.textContent || '').indexOf(title) >= 0;
    })[0];
    if (!card) return null;
    const btn = card.querySelector('[data-zf-material-open]');
    btn.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = btn.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, MATDUP);
  if (closeBtnM) await p.mouse.click(closeBtnM.x, closeBtnM.y);
  const collapsed = await wf((title) => {
    const cards = Array.from(document.querySelectorAll('#resourceView .resource-card'));
    const card = cards.filter(c => (c.textContent || '').indexOf(title) >= 0 &&
      c.querySelector('[data-zf-material-open]'))[0];
    if (!card) return false;
    const btn = card.querySelector('[data-zf-material-open]');
    return !card.querySelector('.zf-material-body') && btn.textContent === '查看资料';
  }, 30000, MATDUP);
  ok('M3-COLLAPSE', '验收③非敏感侧·再点「收起正文」还原（正文块移除、按钮回「查看资料」）', collapsed);

  /* 敏感：展开前正文不在 DOM；点「本次查看」走 fn_material_reveal → 正文上屏 + 徽标留痕 */
  const sensShown = await wf((title) => {
    const cards = Array.from(document.querySelectorAll('#resourceView .resource-card'));
    const card = cards.filter(c => (c.textContent || '').indexOf(title) >= 0)[0];
    return !!(card && card.querySelector('[data-reveal-material]'));
  }, 120000, MATSENS);
  const sensPre = await p.evaluate((title) => {
    const cards = Array.from(document.querySelectorAll('#resourceView .resource-card'));
    const card = cards.filter(c => (c.textContent || '').indexOf(title) >= 0)[0];
    if (!card) return null;
    const btn = card.querySelector('[data-reveal-material]');
    const openBtn2 = card.querySelector('[data-zf-material-open]');
    return { hasReveal: !!btn, hasOpen: !!openBtn2,
      bodyInDom: (card.textContent || '').indexOf('敏感正文') >= 0,
      revealText: btn ? btn.textContent : null };
  }, MATSENS);
  ok('M3-SENS-GATE', '验收③敏感侧·敏感卡无就地展开按钮、正文初始不在 DOM（A7 口令门不变：仅「本次查看」揭示入口）',
    !!(sensShown && sensPre && sensPre.hasReveal && !sensPre.hasOpen && !sensPre.bodyInDom), JSON.stringify({ sensShown: sensShown, sensPre: sensPre }));
  const revM = await p.evaluate((title) => {
    const cards = Array.from(document.querySelectorAll('#resourceView .resource-card'));
    const card = cards.filter(c => (c.textContent || '').indexOf(title) >= 0)[0];
    const btn = card && card.querySelector('[data-reveal-material]');
    if (!btn) return null;
    btn.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = btn.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, MATSENS);
  if (revM) await p.mouse.click(revM.x, revM.y);
  const revealed = await wf((title) => {
    const cards = Array.from(document.querySelectorAll('#resourceView .resource-card'));
    const card = cards.filter(c => (c.textContent || '').indexOf(title) >= 0)[0];
    if (!card) return false;
    const box = card.querySelector('.zf-material-body');
    const badge = card.querySelector('.badge');
    return !!(box && (box.textContent || '').indexOf('敏感正文') >= 0 &&
      badge && (badge.textContent || '').indexOf('留痕') >= 0);
  }, 60000, MATSENS);
  let revDbg = null;
  if (!revealed) {
    revDbg = await p.evaluate((title) => {
      const cards = Array.from(document.querySelectorAll('#resourceView .resource-card'));
      const card = cards.filter(c => (c.textContent || '').indexOf(title) >= 0)[0];
      if (!card) return { card: null };
      const btn = card.querySelector('[data-reveal-material]');
      const box = card.querySelector('.zf-material-body');
      const bdg = card.querySelector('.badge');
      return { btnText: btn ? btn.textContent : null, boxText: box ? (box.textContent || '').slice(0, 60) : null,
        badgeText: bdg ? bdg.textContent : null, cardTextSlice: (card.textContent || '').slice(0, 160) };
    }, MATSENS);
  }
  ok('M3-SENS-REVEAL', '验收③敏感侧·点「本次查看」经 fn_material_reveal 揭示正文 + 徽标「本次可见 · 已留痕」', revealed,
    revDbg ? 'dbg=' + JSON.stringify(revDbg) : '');

  /* ---------- 阶段5·附带①：按标签可筛取证（v_materials.tags 列 + 类型 chips 现状） ---------- */
  const tagCol = await rest('v_materials?select=id,title,tags,material_type&limit=50');
  const withTags = Array.isArray(tagCol) ? tagCol.filter(r => Array.isArray(r.tags) && r.tags.length) : [];
  const withType = Array.isArray(tagCol) ? tagCol.filter(r => r.material_type) : [];
  info('v_materials 50 行样本：有 tags 非空 ' + withTags.length + ' 行、有 material_type ' + withType.length + ' 行');
  const chipsInfo = await p.evaluate(() => {
    const host = document.querySelector('#resourceView .filter-chips');
    if (!host) return null;
    return Array.from(host.querySelectorAll('.chip')).map(c => c.textContent);
  });
  ok('M1-TAGFILTER-EVIDENCE', '附带①·筛选现状取证：类型 chips 在位（' + (chipsInfo ? chipsInfo.length : 0) + ' 枚）；v_materials.tags 列存在（样本非空 ' + withTags.length + ' 行）',
    !!(chipsInfo && chipsInfo.length >= 4), JSON.stringify({ chips: chipsInfo, withTags: withTags.length, withType: withType.length }).slice(0, 400));

  /* ---------- 阶段6·清理资料夹具 ---------- */
  let cleanOk = true;
  const dupIds = twoOk ? dupRows.map(r => r.id) : [];
  for (const id of dupIds.concat(SID ? [SID] : [])) {
    const isSens = id === SID;
    const title = isSens ? MATSENS : MATDUP;
    const d = await rpc('fn_material_delete', { p_material: id, p_confirm: title });
    if (!(d && (d.deleted === true || d.already === true))) { cleanOk = false; info('material delete 异常: ' + id + ' ' + JSON.stringify(d).slice(0, 200)); }
  }
  const leftDup = await rest('v_materials?title=eq.' + encodeURIComponent(MATDUP) + '&select=id');
  const leftSens = await rest('v_materials?title=eq.' + encodeURIComponent(MATSENS) + '&select=id');
  ok('CLEAN-MAT', '清理·三条夹具资料全部经 fn_material_delete 删除（v_materials 查无）',
    cleanOk && Array.isArray(leftDup) && leftDup.length === 0 && Array.isArray(leftSens) && leftSens.length === 0,
    JSON.stringify({ leftDup: leftDup, leftSens: leftSens }).slice(0, 300));

  ok('JSERR', '全程零未捕获 JS 异常', jsErrs.length === 0, jsErrs.join(' | ').slice(0, 400));

  await browser.close();
  console.log('== 残留披露：回收站留软删夹具节点「' + NODET + '」（已摘标签，可在回收站恢复/留存）==');
  console.log(fails === 0 ? 'LIVE_CHECK_B362_PASS (' + out.length + ' checks)' : 'LIVE_CHECK_B362_FAILS: ' + fails + '/' + out.length);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e && e.stack || e); process.exit(2); });
