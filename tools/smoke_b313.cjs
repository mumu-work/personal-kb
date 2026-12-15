/* 批次三一三 冒烟（BUG-275「M6-F11 反推入口主数据态不可达且数据源口径相反」修复）

   根因（批312 QA 实测）：①反推入口只在项目库真空态（M6.rows 为空）渲染——mod-project.js
   paintRows 空态分支独有 data-zf-m6-act="reverse"，主数据态（23 个项目）入口数 0；
   ②数据源 projectOrphanQuestions() 按定义剔除已有项目关联的问题，与 M6-F11「反推入口
   带出已关联问题」口径相反。
   修法：①filterBarHtml 工具栏常驻「从面试问题反推项目」入口（document 捕获分发
   data-zf-m6-act=reverse → openReverse，无需额外绑定）；②api.js 新增
   projectReverseQuestions(limit) 返回 {orphan, linked}（linked 行附 linked_projects），
   openReverse 改两组渲染（尚未归属 / 已关联，同一名称 radio 单选），projectOrphanQuestions
   原语义保留、openReverse 对其缺席有回落。零 SQL、index.html 冻结未动。

   T0【区分·源码锚】filterBarHtml 段含 reverse 入口；openReverse 走 projectReverseQuestions
      且渲染「已关联项目的面试问题」组；api.js 含 projectReverseQuestions；index.html 冻结
   T1【区分·验收①】主数据态（桩 2 项目）：工具栏反推入口存在、可见性前置判据通过后
      真实坐标点击 → 反推弹窗打开（红控：found:false 字面复现 BUG-275）
   T2【区分·验收②】弹窗两组齐全：尚未归属（1）+ 已关联（2）、已关联行标注项目名、
      默认选中首个未归属（红控：真空态弹窗只有 orphan 单组、无「已关联」组标题，字面复现口径相反）
   T3【区分·验收③】选「已关联」组的 Q2 → 填名称+说明 → 真实点击提交 → 桩按序收到
      fn_project_upsert → fn_relation_create_to_project(p_question=Q2) → 弹窗关闭
      （红控：Q2 根本不在候选里，选不到）
   T4【两侧不变量·BUG-193】关联说明留空提交 → 前端闸拦截、零写库 RPC 发出
   T5【区分】api.js 旧缓存回落：delete ZF_API.projectReverseQuestions 后重开弹窗仍可用
      （orphan 口径回落、两组标题仍在）
   T6【两侧不变量】全程零 JS 异常

   跑法：node tools/smoke_b313.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=/tmp/dist_b313_pre（git archive 修复前 HEAD 构造）——
       T0a/T0b/T1b/T1c/T2a/T2b/T2c/T3/T5 预期红且全程不中断，T0c/T1a/T4/T6 绿。 */
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let APPJS = '', MPROJ = '', APIJS = '', INDEX = null;
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { MPROJ = fs.readFileSync(path.join(DIST, 'app', 'mod-project.js'), 'utf8'); } catch (e) { }
try { APIJS = fs.readFileSync(path.join(DIST, 'app', 'api.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9850 + Math.floor(Math.random() * 100)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const wait = ms => new Promise(r => setTimeout(r, ms));

const P1 = 'p3130000-0000-4000-8000-0000000000p1';
const P2 = 'p3130000-0000-4000-8000-0000000000p2';
const P3 = 'p3130000-0000-4000-8000-0000000000p3'; /* fn_project_upsert 返回的新项目 */
const Q1 = 'q3130000-0000-4000-8000-0000000000q1'; /* 未归属 */
const Q2 = 'q3130000-0000-4000-8000-0000000000q2'; /* 已关联 P1 */
const Q3 = 'q3130000-0000-4000-8000-0000000000q3'; /* 已关联 P1 */
const M1 = 'm3130000-0000-4000-8000-0000000000m1';

const PROJECTS = [
  { id: P1, name: '质量数据看板优化', company: '海信', status: 'active', deleted_at: null, archived_at: null, start_date: '2026-12-01', end_date: '2026-12-31', rev: 1, updated_at: iso(3600e3), created_at: iso(7200e3) },
  { id: P2, name: '换型节拍压降', company: '海信', status: 'active', deleted_at: null, archived_at: null, start_date: '2026-12-05', end_date: '2026-12-30', rev: 1, updated_at: iso(7200e3), created_at: iso(8200e3) }];
const QUESTIONS = [
  { id: Q1, seq: 'Q01', question: '主键映射冲突怎么裁决', company: '海信', position: '工艺工程师', round: '一面', happened_at: '2026-12-10', session_id: 's1', deleted_at: null, session_deleted_at: null, created_at: iso(3000e3) },
  { id: Q2, seq: 'Q02', question: '节拍瓶颈如何定位', company: '海信', position: '工艺工程师', round: '二面', happened_at: '2026-12-11', session_id: 's1', deleted_at: null, session_deleted_at: null, created_at: iso(4000e3) },
  { id: Q3, seq: 'Q03', question: '看板口径不一致怎么收口', company: '海信', position: '质量工程师', round: '一面', happened_at: '2026-12-12', session_id: 's1', deleted_at: null, session_deleted_at: null, created_at: iso(5000e3) }];
const RELS = [
  { id: 'r313-2', question_id: Q2, project_id: P1, seq: 'Q02', question: '节拍瓶颈如何定位', company: '海信', position: '工艺工程师', happened_at: '2026-12-11', type: '实战案例应用', note: '历史关联', invalidated_at: null, created_at: iso(6000e3) },
  { id: 'r313-3', question_id: Q3, project_id: P1, seq: 'Q03', question: '看板口径不一致怎么收口', company: '海信', position: '质量工程师', happened_at: '2026-12-12', type: '实战案例应用', note: '历史关联', invalidated_at: null, created_at: iso(7000e3) }];
const WCALLS = []; /* 写 RPC 落桩记录（按序） */

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 1, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.30', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_module_impact: { nodes: 1, crossRels: 0, snapshots: 0 },
  fn_project_stats: () => ({ total: PROJECTS.length, active: PROJECTS.length, archived: 0, deleted: 0 }),
  fn_project_blind_list: { items: [], total: 0 },
  fn_project_upsert: (b) => { const p = JSON.parse(b || '{}').p || {};
    const row = { id: P3, name: p.name || '', company: null, status: 'active', deleted_at: null, archived_at: null,
      start_date: null, end_date: null, rev: 1, updated_at: new Date().toISOString(), created_at: new Date().toISOString() };
    PROJECTS.push(row); WCALLS.push({ fn: 'fn_project_upsert', body: p }); return row; },
  fn_relation_create_to_project: (b) => { const p = JSON.parse(b || '{}');
    RELS.push({ id: 'r313-new', question_id: p.p_question, project_id: p.p_project, type: p.p_type, note: p.p_note,
      invalidated_at: null, created_at: new Date().toISOString() });
    WCALLS.push({ fn: 'fn_relation_create_to_project', body: p }); return { ok: true, id: 'r313-new' }; }
};
function pick(view) {
  if (view === 'v_nodes') return [
    { id: 'n3130000-0000-4000-8000-0000000000n1', module_id: M1, parent_id: null, number: '1', title: 'OEE 指标口径', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: M1, name: '冒烟模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: 'n3130000-0000-4000-8000-0000000000n1', node_role: '普通', rev: 1 }];
  if (view === 'v_events') return [];
  if (view === 'v_projects') return PROJECTS.slice();
  if (view === 'v_interview_questions') return QUESTIONS.slice();
  if (view === 'v_interview_relations') return RELS.slice();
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
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 400) : ''); out.push(line); console.log(line); if (!c) fails++; };
let fails = 0;

(async () => {
  /* ---- T0 源码锚（不进浏览器） ---- */
  const fbSeg = MPROJ.slice(MPROJ.indexOf('function filterBarHtml'), MPROJ.indexOf('function bindFilterBar'));
  const rvSeg = MPROJ.slice(MPROJ.indexOf('function openReverse'), MPROJ.indexOf('function submitReverse'));
  ok('T0a 工具栏 filterBarHtml 段含常驻反推入口 data-zf-m6-act="reverse"', fbSeg.includes('data-zf-m6-act="reverse"'), fbSeg.length);
  ok('T0b openReverse 走 projectReverseQuestions 且渲染已关联组；api.js 含新数据源',
    rvSeg.includes('projectReverseQuestions') && rvSeg.includes('已关联项目的面试问题') &&
    APIJS.includes('projectReverseQuestions: function'),
    JSON.stringify({ rvHas: rvSeg.includes('projectReverseQuestions'), grp: rvSeg.includes('已关联项目的面试问题'), api: APIJS.includes('projectReverseQuestions: function') }));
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

  /* ---- 进项目列表（主数据态：桩 2 项目） ---- */
  await page.evaluate(() => { location.hash = '#projects'; });
  await page.waitForFunction(() => document.querySelectorAll('[data-zf-m6-open]').length >= 2, { timeout: 30000 });
  await wait(600);

  /* ---- T1a 主数据态列表渲染（两侧不变量） ---- */
  const rowCount = await page.evaluate(() => document.querySelectorAll('[data-zf-m6-open]').length);
  ok('T1a 主数据态项目列表渲染 ≥2 行', rowCount >= 2, String(rowCount));

  /* ---- T1b 工具栏反推入口可见性前置判据 + 真实点击（验收①） ---- */
  const probe = await page.evaluate(() => {
    const host = document.querySelector('#zfM6List .zf-m6-toolbar');
    const el = host && Array.from(host.querySelectorAll('[data-zf-m6-act="reverse"]'))[0];
    if (!el) return { found: false };
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { found: true, x: r.x + r.width / 2, y: r.y + r.height / 2,
      visible: st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0,
      hitSelf: !!(hit && (hit === el || el.contains(hit))) };
  });
  ok('T1b 主数据态工具栏反推入口存在且可见可命中（验收① 入口）',
    !!(probe && probe.found && probe.visible && probe.hitSelf), JSON.stringify(probe));
  let modalOpen = false;
  if (probe && probe.found && probe.visible) {
    await page.mouse.click(probe.x, probe.y);
    await page.waitForFunction(() => {
      const m = document.querySelector('#zfM6ReverseModal');
      return m && !m.hidden && m.querySelectorAll('input[name="zfM6RvPick"]').length > 0;
    }, { timeout: 15000 }).catch(() => {});
    modalOpen = await page.evaluate(() => {
      const m = document.querySelector('#zfM6ReverseModal');
      return !!(m && !m.hidden && m.querySelectorAll('input[name="zfM6RvPick"]').length > 0);
    });
  }
  ok('T1c 真实点击后反推弹窗打开且候选已加载', modalOpen, JSON.stringify({ modalOpen: modalOpen }));

  /* 红控路径：主数据态无入口 → 切真空态复现「orphan 单组」旧口径，让 T2 字面红 */
  if (!modalOpen) {
    PROJECTS.length = 0;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 120000 }).catch(() => {});
    await page.evaluate(() => { location.hash = '#projects'; });
    await page.waitForFunction(() => document.querySelector('[data-zf-m6-act="reverse"]'), { timeout: 15000 }).catch(() => {});
    await page.evaluate(() => {
      const b = document.querySelector('[data-zf-m6-act="reverse"]');
      if (b) b.click();
    });
    await page.waitForFunction(() => {
      const m = document.querySelector('#zfM6ReverseModal');
      return m && !m.hidden && m.querySelectorAll('input[name="zfM6RvPick"]').length > 0;
    }, { timeout: 15000 }).catch(() => {});
  }

  /* ---- T2 弹窗两组口径（验收②） ---- */
  const grp = await page.evaluate(() => {
    const m = document.querySelector('#zfM6ReverseModal');
    if (!m || m.hidden) return null;
    const heads = Array.from(m.querySelectorAll('.zf-m6-rvgrp')).map(h => h.textContent || '');
    const radios = Array.from(m.querySelectorAll('input[name="zfM6RvPick"]')).map(r => r.value);
    const checked = (m.querySelector('input[name="zfM6RvPick"]:checked') || {}).value || null;
    const linkedNotes = Array.from(m.querySelectorAll('.zf-m6-pick small')).map(s => s.textContent || '').filter(t => t.indexOf('已关联') === 0);
    const listText = (m.querySelector('#zfM6RvList') || {}).textContent || '';
    return { heads: heads, radios: radios, checked: checked, linkedNotes: linkedNotes, listLen: listText.length };
  });
  ok('T2a 两组标题齐全：尚未归属（1）+ 已关联（2）（验收② 分组）',
    !!(grp && grp.heads.length === 2 && grp.heads[0].indexOf('尚未归属项目的面试问题（1）') >= 0 &&
      grp.heads[1].indexOf('已关联项目的面试问题（2）') >= 0),
    JSON.stringify(grp && grp.heads));
  ok('T2b 已关联行标注项目名「质量数据看板优化」（2 行）',
    !!(grp && grp.linkedNotes.length === 2 && grp.linkedNotes.every(t => t.indexOf('质量数据看板优化') > 0)),
    JSON.stringify(grp && grp.linkedNotes));
  ok('T2c 候选共 3 条（Q1+Q2+Q3）且默认选中首个未归属 Q1（两侧口径保持）',
    !!(grp && grp.radios.length === 3 && grp.radios.indexOf(Q1) >= 0 && grp.radios.indexOf(Q2) >= 0 &&
      grp.radios.indexOf(Q3) >= 0 && grp.checked === Q1),
    JSON.stringify(grp && { n: grp.radios.length, checked: grp.checked }));

  /* ---- T3 选已关联 Q2 → 填表 → 真实点击提交 → 落库（验收③） ---- */
  const beforeW = WCALLS.length;
  const q2probe = await page.evaluate((q2) => {
    const m = document.querySelector('#zfM6ReverseModal');
    const r = m && !m.hidden ? m.querySelector('input[name="zfM6RvPick"][value="' + q2 + '"]') : null;
    if (!r) return { found: false };
    const lab = r.closest('label') || r;
    lab.scrollIntoView({ block: 'center' });
    const b = lab.getBoundingClientRect();
    return { found: true, x: b.x + b.width / 2, y: b.y + b.height / 2, visible: b.width > 0 && b.height > 0 };
  }, Q2);
  let t3 = { picked: false, submitted: false };
  if (q2probe && q2probe.found && q2probe.visible) {
    await page.mouse.click(q2probe.x, q2probe.y);
    await wait(200);
    t3.picked = await page.evaluate((q2) => {
      const c = document.querySelector('input[name="zfM6RvPick"]:checked');
      return !!(c && c.value === q2);
    }, Q2);
    await page.type('#zfM6RvName', '批313反推冒烟项目');
    await page.type('#zfM6RvNote', '冒烟关联说明：Q2 再挂新项目');
    /* mod-m6 注入的开始/结束日期必填闸（BUG-238/F02）：等待注入后填值 */
    await page.waitForFunction(() => document.querySelector('#zfM6RvStart') && document.querySelector('#zfM6RvEnd'), { timeout: 10000 }).catch(() => {});
    await page.evaluate(() => {
      [['#zfM6RvStart', '2026-12-01'], ['#zfM6RvEnd', '2026-12-16']].forEach(function (kv) {
        const el = document.querySelector(kv[0]);
        if (el) { el.value = kv[1]; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
      });
    });
    const btn = await page.evaluate(() => {
      const b = document.querySelector('#zfM6RvSubmit');
      if (!b) return null;
      b.scrollIntoView({ block: 'center' });
      const r = b.getBoundingClientRect();
      const st = getComputedStyle(b);
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, disabled: b.disabled,
        visible: st.display !== 'none' && r.width > 0 && r.height > 0 };
    });
    if (btn && btn.visible && !btn.disabled) {
      await page.mouse.click(btn.x, btn.y);
      await page.waitForFunction(() => {
        const m = document.querySelector('#zfM6ReverseModal');
        return m && m.hidden;
      }, { timeout: 15000 }).catch(() => {});
      t3.submitted = true;
    }
    await wait(600);
  }
  const wNew = WCALLS.slice(beforeW);
  const up = wNew.filter(c => c.fn === 'fn_project_upsert');
  const ln = wNew.filter(c => c.fn === 'fn_relation_create_to_project' && c.body.p_question === Q2 && c.body.p_project === P3);
  const modalClosed = await page.evaluate(() => {
    const m = document.querySelector('#zfM6ReverseModal');
    return !!(m && m.hidden);
  });
  ok('T3 选已关联 Q2 反推落库：fn_project_upsert→fn_relation_create_to_project(Q2→新项目) 按序恰各 1 次、弹窗关闭（验收③）',
    !!(t3.picked && t3.submitted && up.length === 1 && ln.length === 1 && ln[0].body.p_note === '冒烟关联说明：Q2 再挂新项目' && modalClosed),
    JSON.stringify({ t3: t3, w: wNew.map(c => c.fn), modalClosed: modalClosed }));

  /* ---- T4 BUG-193 不变量：关联说明留空 → 前端闸拦截零写库 ---- */
  const btn4 = await page.evaluate(() => {
    const b = document.querySelector('#zfM6List .zf-m6-toolbar [data-zf-m6-act="reverse"]') ||
      document.querySelector('[data-zf-m6-act="reverse"]');
    return !!b;
  });
  let t4Blocked = false, t4Msg = '';
  const beforeW4 = WCALLS.length;
  if (btn4) {
    await page.evaluate(() => { location.hash = '#projects'; });
    await wait(500);
    await page.evaluate(() => {
      const b = document.querySelector('#zfM6List .zf-m6-toolbar [data-zf-m6-act="reverse"]') ||
        document.querySelector('[data-zf-m6-act="reverse"]');
      if (b) b.click();
    });
    await page.waitForFunction(() => {
      const m = document.querySelector('#zfM6ReverseModal');
      return m && !m.hidden && m.querySelectorAll('input[name="zfM6RvPick"]').length > 0;
    }, { timeout: 15000 }).catch(() => {});
    await page.evaluate(() => {
      const n = document.querySelector('#zfM6RvName'); if (n) n.value = '闸冒烟项目';
      const t = document.querySelector('#zfM6RvNote'); if (t) t.value = '';
    });
    await page.evaluate(() => { const b = document.querySelector('#zfM6RvSubmit'); if (b) b.click(); });
    await wait(400);
    const r4 = await page.evaluate(() => {
      const e = document.querySelector('#zfM6RvErr');
      return { msg: e ? (e.textContent || '') : '', hidden: e ? e.hidden : true };
    });
    t4Msg = r4.msg; t4Blocked = r4.msg.indexOf('关联说明必填') >= 0;
  }
  ok('T4 关联说明留空被前端闸拦截（BUG-193 口径不回退）、零写库 RPC',
    !!(btn4 && t4Blocked && WCALLS.length === beforeW4),
    JSON.stringify({ btn4: btn4, msg: t4Msg, newWrites: WCALLS.length - beforeW4 }));
  /* 关掉弹窗 */
  await page.evaluate(() => {
    const m = document.querySelector('#zfM6ReverseModal');
    const c = m && m.querySelector('[data-zf-m6-close]');
    if (c) c.click();
  });
  await wait(300);

  /* ---- T5 api.js 旧缓存回落：删 projectReverseQuestions 后弹窗仍可用 ---- */
  let t5 = { opened: false, heads: [], orphanNote: false };
  if (btn4) {
    await page.evaluate(() => { try { delete window.ZF_API.projectReverseQuestions; } catch (e) { window.ZF_API.projectReverseQuestions = undefined; } });
    await page.evaluate(() => {
      const b = document.querySelector('#zfM6List .zf-m6-toolbar [data-zf-m6-act="reverse"]');
      if (b) b.click();
    });
    await page.waitForFunction(() => {
      const m = document.querySelector('#zfM6ReverseModal');
      return m && !m.hidden && (m.querySelectorAll('input[name="zfM6RvPick"]').length > 0 ||
        (m.querySelector('#zfM6RvList') || {}).textContent);
    }, { timeout: 15000 }).catch(() => {});
    t5 = await page.evaluate(() => {
      const m = document.querySelector('#zfM6ReverseModal');
      if (!m || m.hidden) return { opened: false, heads: [], orphanNote: false };
      const heads = Array.from(m.querySelectorAll('.zf-m6-rvgrp')).map(h => h.textContent || '');
      const radios = m.querySelectorAll('input[name="zfM6RvPick"]').length;
      const txt = (m.querySelector('#zfM6RvList') || {}).textContent || '';
      return { opened: true, heads: heads, radios: radios, orphanNote: txt.indexOf('还没有问题挂到项目') >= 0 };
    });
  }
  ok('T5 projectReverseQuestions 缺席时回落 orphan 口径、弹窗不失效（两组标题仍在、未归属仅剩 Q1 一条、已关联组空提示）',
    !!(t5.opened && t5.heads.length === 2 && t5.radios === 1 && t5.orphanNote),
    JSON.stringify(t5));

  /* ---- T6 全程零 JS 异常 ---- */
  ok('T6 全程零 JS 异常', jsErrs.length === 0, jsErrs.slice(0, 3).join(' || '));

  await browser.close();
  srv.close();
  console.log(fails === 0 ? 'SMOKE_B313_ALL_PASS (' + out.length + ' 断言)' : 'SMOKE_B313_FAILS=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('SMOKE_B313_CRASH', e); try { srv.close(); } catch (_) {} process.exit(2); });
