/* 批次三一八 冒烟（BUG-282：①「矛盾待裁决」编辑弹窗 verdict 字段静态注陈旧
   ——白名单已放行、值已落库后仍显示「（白名单待放开，未放行时暂不落库）」；
   ②probeExtraKeys 取键逻辑失效——fn_relation_extra_keys 返回纯字符串数组，
   旧写法先取 r.keys（数组的 .keys 是 Array.prototype.keys 方法，真值），
   keys 落成函数体、indexOf 抛 TypeError 被 catch 吞掉：verdictAllowed 永停 null、
   extraKeys[t] 存函数（JSON 序列化显 {}），探测链路整体未生效。）

   修法（app/mod-it23.js 三处）：
   ① buildFieldContainer 静态注改按 state.verdictAllowed!==true 条件渲染 + 加 .zf23-sqlonly-note 标记；
   ② probeExtraKeys 判定改先 Array.isArray，对象形态再确认 .keys/.items 确为数组；
      探测落地后调 refreshSqlOnlyNotes() 原地切显隐（不重建容器、不动已填值）；
   ③ 探针导出补 probeExtraKeys / refreshSqlOnlyNotes。

   T0【区分·源码锚】mod-it23.js 含新锚（zf23-sqlonly-note / Array.isArray(r) ? r /
      refreshSqlOnlyNotes / probeExtraKeys 导出）；index.html 冻结 289,862 字节；app.js 无 'b318' 注册行
   T1【区分·探测链路】登录就绪后 verdictAllowed===true 且 extraKeys['矛盾待裁决']
      为含 verdict/verdict_at 的数组（红控：null + 函数体，序列化 {}）
   T2【区分·验收①】打开矛盾待裁决关联编辑弹窗：裁决结论/裁决时间字段在、
      可见静态注 0 条、容器文本不含「白名单待放开」（红控：静态注恒渲染 → 红）
   T3【两侧不变量·验收②】填裁决结论+裁决时间保存 → fn_relation_extra_set 收到
      verdict/verdict_at（落库链路真通；红控下 null 路径同样透传 → 两侧绿）
   T4【区分·降级回归】桩切回未放行键集复探 → verdictAllowed===false、静态注重现、
      保存时 verdict 两键被剥离（红控：probeExtraKeys 未导出/verdictAllowed 停 null → 红）
   T5【区分·再放行原地刷新】桩切回放行键集复探 → verdictAllowed===true、
      既有静态注节点 display 切 none（不重建容器）
   T6【两侧不变量】全程零 JS 异常

   跑法：node tools/smoke_b318.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=<修复前基线目录>（/tmp/dist_b318_pre），
       T0a/T1/T2/T4/T5 预期红且全程不中断，T3/T6 绿。 */
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let APPJS = '', IT23 = '', INDEX = null;
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { IT23 = fs.readFileSync(path.join(DIST, 'app', 'mod-it23.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9850 + Math.floor(Math.random() * 100)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const wait = ms => new Promise(r => setTimeout(r, ms));

const N1 = 'n3180000-0000-4000-8000-0000000000n1';
const N2 = 'n3180000-0000-4000-8000-0000000000n2';
const M1 = 'm3180000-0000-4000-8000-0000000000m1';
const R1 = 'r3180000-0000-4000-8000-0000000000r1';

/* 白名单桩（可变）：初始=产库现行已放行形态（BUG-197 SQL #27 实证 8 键） */
let EXTRA_KEYS = ['conflict', 'a_value', 'b_value', 'deadline', 'confidence', 'meta', 'verdict', 'verdict_at'];
const EXTRA_SET_CALLS = []; /* fn_relation_extra_set 落桩记录 */

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 2, blocks: 0, relations: 1, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_module_impact: { nodes: 2, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_relation_extra_keys: () => EXTRA_KEYS.slice(),
  fn_relation_extra_set: (b) => { const p = JSON.parse(b || '{}'); EXTRA_SET_CALLS.push(p); return { ok: true }; }
};
function pick(view) {
  if (view === 'v_nodes') return [
    { id: N1, module_id: M1, parent_id: null, number: '1', title: 'OEE 指标口径', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
    { id: N2, module_id: M1, parent_id: null, number: '2', title: '停机时间口径', sort_index: 2, rev: 1, status: '在学', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: M1, name: '冒烟模块', intro: 'x', node_count: 2, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: N1, node_role: '普通', rev: 1 }, { id: N2, node_role: '普通', rev: 1 }];
  if (view === 'v_events') return [];
  if (view === 'v_relations') return [
    { id: R1, from_node: N1, to_node: N2, from_title: 'OEE 指标口径', to_title: '停机时间口径',
      type: '矛盾待裁决', note: '停机口径冲突待裁决', extra: { conflict: '停机口径', a_value: '含微停', b_value: '不含微停' },
      invalidated_at: null, created_at: iso(3600e3), updated_at: iso(3600e3) }];
  return [];
}

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    return readBody(b => { const r = RPCS[fn]; J(typeof r === 'function' ? r(b) : (r || { ok: true })); });
  }
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') return J({});
    return J(pick(u.split('/rest/v1/')[1]) || []);
  }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
});

srv.listen(PORT, '127.0.0.1');

const out = [];
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };
let fails = 0;

(async () => {
  /* ---- T0 源码锚（不进浏览器） ---- */
  ok('T0a mod-it23.js 三处修复锚在位',
    IT23.includes('zf23-sqlonly-note') &&
    IT23.includes('Array.isArray(r) ? r') &&
    IT23.includes('function refreshSqlOnlyNotes(') &&
    IT23.includes('probeExtraKeys: probeExtraKeys') &&
    IT23.includes('state.verdictAllowed !== true'),
    'anchors=' + ['zf23-sqlonly-note', 'Array.isArray(r) ? r', 'function refreshSqlOnlyNotes(', 'probeExtraKeys: probeExtraKeys', 'state.verdictAllowed !== true'].map(a => IT23.includes(a)).join(','));
  ok('T0b app.js 未新增 b318 注册行（本批零注册改动）', !/'b318'/.test(APPJS));
  ok('T0c index.html 冻结基线未动', INDEX && INDEX.length === 289862, INDEX && INDEX.length);

  const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const jsErrs = [];
  page.on('pageerror', e => jsErrs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/net::|favicon|404/.test(m.text())) jsErrs.push('console: ' + m.text()); });

  await page.goto('http://localhost:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput'), { timeout: 60000 });
  await page.type('#lockEmailInput', 'a@b.c');
  await page.type('#lockPasswordInput', 'x');
  await page.click('#unlockBtn');
  await page.waitForFunction(() => !document.body.classList.contains('zf-locked'), { timeout: 60000 });
  await page.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 120000 });

  /* ---- T1 探测链路（区分） ---- */
  await page.waitForFunction(() => window.ZF_LK23 && window.ZF_LK23.state, { timeout: 60000 });
  await page.waitForFunction(() => window.ZF_LK23.state.verdictAllowed !== null, { timeout: 30000 }).catch(() => {});
  const probe = await page.evaluate(() => {
    const st = window.ZF_LK23.state;
    const ek = st.extraKeys && st.extraKeys['矛盾待裁决'];
    return { verdictAllowed: st.verdictAllowed, isArr: Array.isArray(ek),
      keysSer: JSON.stringify(st.extraKeys || null),
      hasVerdict: Array.isArray(ek) && ek.indexOf('verdict') >= 0 && ek.indexOf('verdict_at') >= 0 };
  });
  ok('T1a 探测落地 verdictAllowed===true（白名单已放行）', probe.verdictAllowed === true, JSON.stringify(probe));
  ok('T1b extraKeys[矛盾待裁决] 为含 verdict/verdict_at 的数组（非函数体/非{}）', probe.isArr && probe.hasVerdict, probe.keysSer);

  /* ---- 打开矛盾待裁决关联编辑弹窗 ---- */
  async function openEditModal() {
    await page.evaluate(() => { location.hash = '#relations'; });
    await page.evaluate(() => { try { window.ZF_MOD.api.nav('relations'); } catch (e) {} });
    await page.waitForFunction((rid) => !!document.querySelector('[data-zf-rel-edit="' + rid + '"]'), { timeout: 30000 }, R1);
    await wait(400);
    /* 同一 rid 可能有多处入口（节点页卡片 0×0 隐藏实例 + 关联枢纽可见实例），
       必须挑可见且坐标命中自身的那个，否则点击落空、弹窗永不打开（批318 冒烟首轮实踩） */
    const btn = await page.evaluate((rid) => {
      const els = Array.from(document.querySelectorAll('[data-zf-rel-edit="' + rid + '"]'));
      let best = null;
      for (const el of els) {
        el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect();
        const st = getComputedStyle(el);
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        const info = { x: r.x + r.width / 2, y: r.y + r.height / 2,
          visible: st.display !== 'none' && r.width > 0 && r.height > 0,
          hitSelf: !!(hit && (hit === el || el.contains(hit))) };
        if (info.visible && info.hitSelf) return info;
        if (!best && info.visible) best = info;
      }
      return best;
    }, R1);
    if (btn && btn.visible) await page.mouse.click(btn.x, btn.y);
    await page.waitForFunction(() => {
      const m = document.querySelector('#zfRelEditModal');
      return m && !m.hidden && m.querySelector('#zf23fld_verdict');
    }, { timeout: 30000 });
    await wait(200);
    return btn;
  }
  const btnInfo = await openEditModal();
  ok('T2a 编辑按钮可见且坐标命中自身（前置判据）', !!(btnInfo && btnInfo.visible && btnInfo.hitSelf), JSON.stringify(btnInfo));

  /* ---- T2 静态注（区分） ---- */
  const note = await page.evaluate(() => {
    const m = document.querySelector('#zfRelEditModal');
    const cont = m && m.querySelector('.zf23-type-fields');
    const ems = Array.from((cont && cont.querySelectorAll('.zf23-sqlonly-note')) || []);
    const vis = ems.filter(e => { const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.width > 0; });
    const legacy = cont ? Array.from(cont.querySelectorAll('em')).filter(e => (e.textContent || '').indexOf('白名单待放开') >= 0 && getComputedStyle(e).display !== 'none') : [];
    return { hasVerdictFld: !!m.querySelector('#zf23fld_verdict'), hasVerdictAtFld: !!m.querySelector('#zf23fld_verdict_at'),
      noteCount: ems.length, visibleNotes: vis.length, legacyVisible: legacy.length,
      containerHasStaleText: cont ? (cont.textContent || '').indexOf('白名单待放开') >= 0 : null };
  });
  ok('T2b 裁决结论/裁决时间字段注入', note.hasVerdictFld && note.hasVerdictAtFld, JSON.stringify(note));
  ok('T2c 放行后静态注不再显示（0 条可见 + 容器无陈旧文案）',
    note.visibleNotes === 0 && note.legacyVisible === 0 && note.containerHasStaleText === false,
    JSON.stringify(note));

  /* ---- T3 verdict 落库链路（两侧不变量·验收②） ---- */
  await page.evaluate(() => {
    document.querySelector('#zf23fld_verdict').value = '口径以含微停为准，B 方口径废止';
    document.querySelector('#zf23fld_verdict_at').value = '2026-12-16';
  });
  const setBefore = EXTRA_SET_CALLS.length;
  await page.click('#zfRelEditSave');
  /* BUG-281 口径：成功收敛在 refresh 链尾，轮询等待而非当帧采样 */
  await page.waitForFunction(() => {
    const m = document.querySelector('#zfRelEditModal');
    return m && m.hidden;
  }, { timeout: 15000 }).catch(() => {});
  await wait(500);
  const t3calls = EXTRA_SET_CALLS.slice(setBefore);
  const t3hit = t3calls.filter(c => c.p_relation === R1 && c.p_extra && c.p_extra.verdict && c.p_extra.verdict_at);
  ok('T3 保存后 fn_relation_extra_set 收到 verdict/verdict_at（落库链路真通）',
    t3hit.length === 1 && t3hit[0].p_extra.verdict === '口径以含微停为准，B 方口径废止' && t3hit[0].p_extra.verdict_at === '2026-12-16',
    JSON.stringify(t3calls));

  /* ---- T4 降级回归：桩切回未放行键集（区分） ---- */
  EXTRA_KEYS = ['conflict', 'a_value', 'b_value', 'deadline', 'confidence', 'meta'];
  const t4probeOK = await page.evaluate(() => {
    if (typeof window.ZF_LK23.probeExtraKeys !== 'function') return { exported: false };
    return window.ZF_LK23.probeExtraKeys().then(() => ({ exported: true, verdictAllowed: window.ZF_LK23.state.verdictAllowed }));
  });
  ok('T4a 复探未放行键集 → verdictAllowed===false', !!(t4probeOK.exported && t4probeOK.verdictAllowed === false), JSON.stringify(t4probeOK));
  await openEditModal();
  const note4 = await page.evaluate(() => {
    const cont = document.querySelector('#zfRelEditModal .zf23-type-fields');
    const ems = cont ? Array.from(cont.querySelectorAll('em')).filter(e => (e.textContent || '').indexOf('白名单待放开') >= 0) : [];
    const vis = ems.filter(e => getComputedStyle(e).display !== 'none');
    return { total: ems.length, visible: vis.length };
  });
  ok('T4b 未放行时静态注重新显示', note4.visible === 2, JSON.stringify(note4));
  await page.evaluate(() => {
    document.querySelector('#zf23fld_verdict').value = '不应落库的结论';
    document.querySelector('#zf23fld_verdict_at').value = '2026-12-16';
  });
  const setBefore4 = EXTRA_SET_CALLS.length;
  await page.click('#zfRelEditSave');
  await page.waitForFunction(() => {
    const m = document.querySelector('#zfRelEditModal');
    return m && m.hidden;
  }, { timeout: 15000 }).catch(() => {});
  await wait(500);
  const t4calls = EXTRA_SET_CALLS.slice(setBefore4);
  const t4bad = t4calls.filter(c => c.p_extra && ('verdict' in c.p_extra || 'verdict_at' in c.p_extra));
  ok('T4c 未放行时 verdict 两键被剥离、其余键照常落库',
    t4calls.length === 1 && t4bad.length === 0 && t4calls[0].p_extra && !!t4calls[0].p_extra.conflict,
    JSON.stringify(t4calls));

  /* ---- T5 再放行：原地刷新既有注节点（区分） ----
     T4 结束态：verdictAllowed===false、弹窗已关。先以未放行态重开弹窗（注节点存在），
     再把桩切回放行键集复探 → refreshSqlOnlyNotes 应把既有 2 个注节点原地切 display:none。 */
  await openEditModal(); /* 未放行态容器：注节点存在（2 个 .zf23-sqlonly-note） */
  EXTRA_KEYS = ['conflict', 'a_value', 'b_value', 'deadline', 'confidence', 'meta', 'verdict', 'verdict_at'];
  const t5 = await page.evaluate(() => {
    if (typeof window.ZF_LK23.probeExtraKeys !== 'function') return { exported: false };
    return window.ZF_LK23.probeExtraKeys().then(() => {
      const ems = Array.from(document.querySelectorAll('#zfRelEditModal .zf23-sqlonly-note'));
      return { exported: true, verdictAllowed: window.ZF_LK23.state.verdictAllowed,
        noteCount: ems.length, hidden: ems.filter(e => getComputedStyle(e).display === 'none').length };
    });
  });
  ok('T5 复探放行 → verdictAllowed===true 且既有注节点原地切 display:none（不重建容器）',
    !!(t5.exported && t5.verdictAllowed === true && t5.noteCount === 2 && t5.hidden === 2), JSON.stringify(t5));

  /* ---- T6 全程零 JS 异常 ---- */
  ok('T6 全程零 JS 异常', jsErrs.length === 0, jsErrs.slice(0, 3).join(' || '));

  await browser.close();
  srv.close();
  console.log(fails === 0 ? 'SMOKE_B318_ALL_PASS (' + out.length + ' 断言)' : 'SMOKE_B318_FAILS=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('SMOKE_B318_CRASH', e); try { srv.close(); } catch (_) {} process.exit(2); });
