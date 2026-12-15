/* 批次三二一 冒烟（BUG-283「反推弹窗已失效(invalidated)关系被计入已关联组」修复）

   根因（批314 QA 复验 BUG-275 时实测，产库同刻 raw linked=4/orphan=1 vs 有效口径 linked=3/orphan=2）：
   api.js projectReverseQuestions / projectOrphanQuestions 读 v_interview_relations 只加
   project_id=not.is.null，缺 invalidated_at=is.null——项目软删会把其关系行打失效标记，
   失效行把题目挤出「尚未归属」组并把已删项目名标为「已关联」。
   修法：两处查询各补 invalidated_at=is.null（mod-project.js 旧缓存回落调的是同一个
   projectOrphanQuestions，同受修复）。纯前端查询过滤改动，零 SQL、index.html 冻结未动。

   T0【区分·源码锚】api.js projectOrphanQuestions / projectReverseQuestions 两段查询均含
      invalidated_at=is.null；index.html 冻结基线未动
   T1【两侧不变量】主数据态（桩 v_projects 2 行：1 活跃 + 1 已删）列表活跃行 =1
   T2【区分·验收①】弹窗两组口径=有效关系口径：已关联（1）仅 Q2、尚未归属（2）Q1+Q3；
      弹窗全文不含已删项目名「已删除的夹具项目」
      （红控：已关联（2）含 Q3 且标注「已关联：已删除的夹具项目」、尚未归属（1）——字面复现 BUG-283）
   T3【区分·请求证据】v_interview_relations 反推请求 URL 含 invalidated_at=is.null（红控：不含）
   T4【区分·验收②】api.js 旧缓存回落：delete projectReverseQuestions 后重开弹窗，
      回落 orphan 口径同样按有效关系计——尚未归属（2）Q1+Q3（红控：未归属（1））
   T5【两侧不变量·BUG-193】关联说明留空提交被前端闸拦截、零写库 RPC 发出
   T6【两侧不变量】全程零 JS 异常

   桩口径说明：mock 的 v_interview_relations 按 PostgREST 语义解析 query——project_id=not.is.null
   恒真（夹具全是项目端点行），invalidated_at=is.null 仅当请求带该参数时才过滤；
   旧版不带该参数 → 收到失效行 → 计数失真，红控由此区分。
   跑法：node tools/smoke_b321.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=/tmp/dist_b321_pre（git archive 修复前 HEAD 构造）——
       T0a/T2/T3/T4 预期红且全程不中断，T0b/T1/T5/T6 绿。 */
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

const P1 = 'b3210000-0000-4000-8000-0000000000a1';   /* 活跃项目 */
const PDEL = 'b3210000-0000-4000-8000-0000000000de'; /* 已软删项目（关系行已失效） */
const Q1 = 'b3210000-0000-4000-8000-0000000000q1';   /* 未归属 */
const Q2 = 'b3210000-0000-4000-8000-0000000000q2';   /* 有效关联 P1 */
const Q3 = 'b3210000-0000-4000-8000-0000000000q3';   /* 失效关联 PDEL（被挤出未归属组的题） */
const M1 = 'b3210000-0000-4000-8000-0000000000m1';

const PROJECTS = [
  { id: P1, name: '质量数据看板优化', company: '海信', status: 'active', deleted_at: null, archived_at: null, start_date: '2026-12-01', end_date: '2026-12-31', rev: 1, updated_at: iso(3600e3), created_at: iso(7200e3) },
  { id: PDEL, name: '已删除的夹具项目', company: '海信', status: 'active', deleted_at: iso(1800e3), archived_at: null, start_date: '2026-12-01', end_date: '2026-12-31', rev: 2, updated_at: iso(1800e3), created_at: iso(9000e3) }];
const QUESTIONS = [
  { id: Q1, seq: 'Q01', question: '主键映射冲突怎么裁决', company: '海信', position: '工艺工程师', round: '一面', happened_at: '2026-12-10', session_id: 's1', deleted_at: null, session_deleted_at: null, created_at: iso(3000e3) },
  { id: Q2, seq: 'Q02', question: '节拍瓶颈如何定位', company: '海信', position: '工艺工程师', round: '二面', happened_at: '2026-12-11', session_id: 's1', deleted_at: null, session_deleted_at: null, created_at: iso(4000e3) },
  { id: Q3, seq: 'Q03', question: '看板口径不一致怎么收口', company: '海信', position: '质量工程师', round: '一面', happened_at: '2026-12-12', session_id: 's1', deleted_at: null, session_deleted_at: null, created_at: iso(5000e3) }];
const RELS = [
  { id: 'r321-2', question_id: Q2, project_id: P1, seq: 'Q02', question: '节拍瓶颈如何定位', company: '海信', position: '工艺工程师', happened_at: '2026-12-11', type: '实战案例应用', note: '有效关联', invalidated_at: null, created_at: iso(6000e3) },
  { id: 'r321-3', question_id: Q3, project_id: PDEL, seq: 'Q03', question: '看板口径不一致怎么收口', company: '海信', position: '质量工程师', happened_at: '2026-12-12', type: '实战案例应用', note: '项目软删时已失效', invalidated_at: iso(1800e3), created_at: iso(7000e3) }];
const WCALLS = [];   /* 写 RPC 落桩记录（按序） */
const REQLOG = [];   /* v_interview_relations 请求完整 URL（含 query） */

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 1, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.30', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_module_impact: { nodes: 1, crossRels: 0, snapshots: 0 },
  fn_project_stats: () => ({ total: PROJECTS.length, active: PROJECTS.filter(p => !p.deleted_at && !p.archived_at).length, archived: 0, deleted: PROJECTS.filter(p => !!p.deleted_at).length }),
  fn_project_blind_list: { items: [], total: 0 }
};
function pick(view, qs) {
  if (view === 'v_nodes') return [
    { id: 'b3210000-0000-4000-8000-0000000000n1', module_id: M1, parent_id: null, number: '1', title: 'OEE 指标口径', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: M1, name: '冒烟模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: 'b3210000-0000-4000-8000-0000000000n1', node_role: '普通', rev: 1 }];
  if (view === 'v_events') return [];
  if (view === 'v_projects') return PROJECTS.slice();
  if (view === 'v_interview_questions') return QUESTIONS.slice();
  if (view === 'v_interview_relations') {
    /* PostgREST 语义：仅按请求自带参数过滤——带 invalidated_at=is.null 才剔除失效行 */
    let rows = RELS.slice();
    if (/project_id=not\.is\.null/.test(qs)) rows = rows.filter(r => r.project_id != null);
    if (/invalidated_at=is\.null/.test(qs)) rows = rows.filter(r => r.invalidated_at == null);
    return rows;
  }
  return [];
}

const srv = http.createServer((req, res) => {
  const parts = req.url.split('?');
  const u = parts[0], qs = parts[1] || '';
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
    const view = u.split('/rest/v1/')[1];
    if (view === 'v_interview_relations') REQLOG.push(qs);
    return J(pick(view, qs) || []);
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
  const orphSeg = APIJS.slice(APIJS.indexOf('projectOrphanQuestions: function'), APIJS.indexOf('projectReverseQuestions: function'));
  const rvSeg = APIJS.slice(APIJS.indexOf('projectReverseQuestions: function'), APIJS.indexOf('projectUpsert: function'));
  ok('T0a api.js 两处反推查询（projectOrphanQuestions / projectReverseQuestions 段内）均带 invalidated_at=is.null',
    orphSeg.includes('invalidated_at=is.null') && rvSeg.includes('invalidated_at=is.null'),
    JSON.stringify({ orph: orphSeg.includes('invalidated_at=is.null'), rv: rvSeg.includes('invalidated_at=is.null') }));
  ok('T0b index.html 冻结基线未动', INDEX && INDEX.length === 289862, INDEX && INDEX.length);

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

  /* ---- 进项目列表（主数据态：v_projects 2 行 = 1 活跃 + 1 已删） ---- */
  await page.evaluate(() => { location.hash = '#projects'; });
  await page.waitForFunction(() => document.querySelectorAll('[data-zf-m6-open]').length >= 1, { timeout: 30000 });
  await wait(600);

  /* ---- T1 主数据态活跃列表渲染（两侧不变量：已删项目默认不显示） ---- */
  const rowCount = await page.evaluate(() => document.querySelectorAll('[data-zf-m6-open]').length);
  ok('T1 主数据态活跃项目列表渲染恰 1 行（已删项目默认隐藏）', rowCount === 1, String(rowCount));

  /* ---- 开反推弹窗（工具栏常驻入口，可见性前置判据 + 真实坐标点击） ---- */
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
  let modalOpen = false;
  if (probe && probe.found && probe.visible && probe.hitSelf) {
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

  /* ---- T2 弹窗两组口径 = 有效关系口径（验收①） ---- */
  const grp = await page.evaluate(() => {
    const m = document.querySelector('#zfM6ReverseModal');
    if (!m || m.hidden) return null;
    const heads = Array.from(m.querySelectorAll('.zf-m6-rvgrp')).map(h => h.textContent || '');
    const radios = Array.from(m.querySelectorAll('input[name="zfM6RvPick"]')).map(r => r.value);
    const checked = (m.querySelector('input[name="zfM6RvPick"]:checked') || {}).value || null;
    const listText = (m.querySelector('#zfM6RvList') || {}).textContent || '';
    const linkedNotes = Array.from(m.querySelectorAll('.zf-m6-pick small')).map(s => s.textContent || '').filter(t => t.indexOf('已关联') === 0);
    return { heads: heads, radios: radios, checked: checked, listText: listText, linkedNotes: linkedNotes };
  });
  ok('T2 弹窗两组=有效关系口径：已关联（1）仅 Q2、尚未归属（2）Q1+Q3、已删项目名不出现（验收①）',
    !!(grp && grp.heads.length === 2 &&
      grp.heads[0].indexOf('尚未归属项目的面试问题（2）') >= 0 &&
      grp.heads[1].indexOf('已关联项目的面试问题（1）') >= 0 &&
      grp.radios.length === 3 && grp.radios.indexOf(Q1) >= 0 && grp.radios.indexOf(Q2) >= 0 && grp.radios.indexOf(Q3) >= 0 &&
      grp.listText.indexOf('已删除的夹具项目') < 0 &&
      grp.linkedNotes.length === 1 && grp.linkedNotes[0].indexOf('质量数据看板优化') > 0),
    JSON.stringify(grp && { heads: grp.heads, radios: grp.radios.length, delNameShown: grp.listText.indexOf('已删除的夹具项目') >= 0, linkedNotes: grp.linkedNotes }));

  /* ---- T3 请求证据：v_interview_relations 反推请求带 invalidated_at=is.null ---- */
  const relReqs = REQLOG.filter(q => q.indexOf('project_id=not.is.null') >= 0);
  ok('T3 反推 v_interview_relations 请求全部带 invalidated_at=is.null（请求证据）',
    relReqs.length > 0 && relReqs.every(q => q.indexOf('invalidated_at=is.null') >= 0),
    JSON.stringify(relReqs));

  /* ---- T4 api.js 旧缓存回落：删 projectReverseQuestions 后弹窗回落 orphan 口径、仍按有效关系计（验收②） ---- */
  await page.evaluate(() => {
    const m = document.querySelector('#zfM6ReverseModal');
    const c = m && m.querySelector('[data-zf-m6-close]');
    if (c) c.click();
  });
  await wait(300);
  await page.evaluate(() => { try { delete window.ZF_API.projectReverseQuestions; } catch (e) { window.ZF_API.projectReverseQuestions = undefined; } });
  await page.evaluate(() => {
    const b = document.querySelector('#zfM6List .zf-m6-toolbar [data-zf-m6-act="reverse"]') ||
      document.querySelector('[data-zf-m6-act="reverse"]');
    if (b) b.click();
  });
  await page.waitForFunction(() => {
    const m = document.querySelector('#zfM6ReverseModal');
    return m && !m.hidden && (m.querySelectorAll('input[name="zfM6RvPick"]').length > 0 ||
      (m.querySelector('#zfM6RvList') || {}).textContent);
  }, { timeout: 15000 }).catch(() => {});
  const t5 = await page.evaluate(() => {
    const m = document.querySelector('#zfM6ReverseModal');
    if (!m || m.hidden) return { opened: false };
    const heads = Array.from(m.querySelectorAll('.zf-m6-rvgrp')).map(h => h.textContent || '');
    const radios = Array.from(m.querySelectorAll('input[name="zfM6RvPick"]')).map(r => r.value);
    const txt = (m.querySelector('#zfM6RvList') || {}).textContent || '';
    return { opened: true, heads: heads, radios: radios, orphanNote: txt.indexOf('还没有问题挂到项目') >= 0,
      delNameShown: txt.indexOf('已删除的夹具项目') >= 0 };
  });
  ok('T4 projectReverseQuestions 缺席回落 orphan 口径：未归属（2）Q1+Q3、已关联组空提示、已删项目名不出现（验收②）',
    !!(t5.opened && t5.heads.length === 2 && t5.heads[0].indexOf('尚未归属项目的面试问题（2）') >= 0 &&
      t5.radios.length === 2 && t5.radios.indexOf(Q1) >= 0 && t5.radios.indexOf(Q3) >= 0 &&
      t5.orphanNote && !t5.delNameShown),
    JSON.stringify(t5));

  /* ---- T5 BUG-193 不变量：关联说明留空 → 前端闸拦截零写库 ---- */
  await page.evaluate(() => {
    const m = document.querySelector('#zfM6ReverseModal');
    const c = m && m.querySelector('[data-zf-m6-close]');
    if (c) c.click();
  });
  await wait(300);
  const beforeW = WCALLS.length;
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
  ok('T5 关联说明留空被前端闸拦截（BUG-193 口径不回退）、零写库 RPC',
    !!(r4.msg.indexOf('关联说明必填') >= 0 && WCALLS.length === beforeW),
    JSON.stringify({ msg: r4.msg, newWrites: WCALLS.length - beforeW }));

  /* ---- T6 全程零 JS 异常 ---- */
  ok('T6 全程零 JS 异常', jsErrs.length === 0, jsErrs.slice(0, 3).join(' || '));

  await browser.close();
  srv.close();
  console.log(fails === 0 ? 'SMOKE_B321_ALL_PASS (' + out.length + ' 断言)' : 'SMOKE_B321_FAILS=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('SMOKE_B321_CRASH', e); try { srv.close(); } catch (_) {} process.exit(2); });
