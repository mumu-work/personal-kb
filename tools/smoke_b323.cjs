/* 批次三二三 冒烟（BUG-284「M7-F01 整场总结已入库但详情页重开不渲染」修复）

   根因（批310 QA 补验批C 实测，qa1b/qa1c/qa1d 三次独立运行一致）：保存入库链路全通
   （fn_interview_session_summary_set 200、REST v_interview_session_ext 回读含标记），但
   reload 重开详情页后 [data-b134-summary] 空态「还没写整场复盘总结」+「未填」徽标常驻
   （等待 12s 不渲染）——mod-b134.js paintDetail() 只走 summaryOf() 读 S.ext 缓存，而
   extLoad(true) 仅在编辑弹窗 inject() 路径触发；详情页初始化后从不重探 ext。
   修法：paintDetail 前补 ensureExt()——在途去重 + 失败退避重试（上限 3 次），
   ext 就绪/终态后回调重绘详情页总结区。纯前端，零 SQL、index.html 冻结未动、
   app.js/api.js 零改动。

   T0【区分·源码锚】mod-b134.js paintDetail 段内含 ensureExt() 调用；index.html 冻结基线未动
   T1【两侧不变量】首开详情（库内无总结）：[data-b134-summary] 空态 +「未填」徽标（不谎称已入库）
   T2【两侧不变量·保存链路不破坏】编辑弹窗写总结→保存：fn_interview_session_summary_set
      收到 p_summary=全文；详情区直接渲染全文、无「未填」/「本机暂存·未入库」徽标
   T3【区分·核心验收】reload 重开详情页：[data-b134-summary] 直接渲染已入库全文、
      无「未填」徽标、无「本机暂存」徽标
      （红控：空态「还没写整场复盘总结」+「未填」徽标常驻——字面复现 QA 观察）
   T4【区分·请求证据】reload 后 v_interview_session_ext 请求 ≥1 次且含 select=id,review_summary
      （红控：0 次）；且同一详情驻留期间不因 MO 抖动重复刷请求（≤2 次/轮）
   T5【两侧不变量·编辑预填回归】reload 后开编辑弹窗：#zoIvSReviewSummary 预填=已入库全文
   T6【区分·失败边界】ext 连续失败（PGRST205）：详情空态「未填」诚实保持、尝试恰 3 次
      （1+2 退避）后停探、零 JS 异常；随后放开拦截开编辑弹窗（extLoad(true) 强制重探）
      恢复 → 关窗后详情渲染全文（自愈链路成立）
   T7【两侧不变量】全程零 JS 异常

   跑法：node tools/smoke_b323.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=/tmp/dist_b323_pre（git archive 修复前 HEAD 构造）——
       T0a/T3/T4/T6 预期红且全程不中断，T0b/T1/T2/T5/T7 绿。 */
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let M134 = '', INDEX = null;
try { M134 = fs.readFileSync(path.join(DIST, 'app', 'mod-b134.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9850 + Math.floor(Math.random() * 100)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const wait = ms => new Promise(r => setTimeout(r, ms));

const M1 = 'b3230000-0000-4000-8000-0000000000m1';
const S1 = 'b3230000-0000-4000-8000-0000000000s1';
const Q1 = 'b3230000-0000-4000-8000-0000000000q1';
const SUM_TEXT = '整场节奏前半段被追问带着走，对节拍瓶颈的量化证据准备不足；下次先把三条产线的 OEE 口径对齐，再进细节追问。';

const SESSION = {
  id: S1, company: '海信', industry: '家电', position: '工艺工程师', round: '一面',
  happened_at: iso(86400e3 * 3), result: '待结果', my_choice: '',
  review_focus: '产线节拍', review_highlight: '', review_weak: '', review_fit: '',
  tags: [], progress: '复盘中', rev: 1, deleted_at: null,
  created_at: iso(86400e3 * 4), updated_at: iso(3600e3)
};
const QUESTION = {
  id: Q1, seq: 'Q01', question: '节拍瓶颈如何定位', answer: '', upgraded_answer: '',
  note: '', session_id: S1, company: '海信', position: '工艺工程师', round: '一面',
  happened_at: '2026-12-10', speakable: '能讲且有例子', relation_count: 0, tags: [],
  standard_answer_id: null, standard_answer_version: null, deleted_at: null,
  session_deleted_at: null, created_at: iso(3000e3)
};
/* 服务端 ext 真值：初始空（未写过总结）；fn_interview_session_summary_set 落桩后回填 */
const EXT = {};

const WCALLS = [];   /* 写 RPC 落桩记录（按序） */
const REQLOG = [];   /* v_interview_session_ext 请求完整 URL（含 query） */

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 1, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.30', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_module_impact: { nodes: 1, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_interview_session_summary_set: (body) => {
    const p = JSON.parse(body || '{}');
    WCALLS.push({ fn: 'fn_interview_session_summary_set', p_session: p.p_session, p_summary: p.p_summary });
    EXT[String(p.p_session)] = String(p.p_summary == null ? '' : p.p_summary);
    return { review_summary: EXT[String(p.p_session)] };
  }
};
function pick(view, qs) {
  if (view === 'v_nodes') return [
    { id: 'b3230000-0000-4000-8000-0000000000n1', module_id: M1, parent_id: null, number: '1', title: 'OEE 指标口径', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: M1, name: '冒烟模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: 'b3230000-0000-4000-8000-0000000000n1', node_role: '普通', rev: 1 }];
  if (view === 'v_events') return [];
  if (view === 'v_projects') return [];
  if (view === 'v_interview_sessions') return [Object.assign({}, SESSION)];
  if (view === 'v_interview_questions') return [Object.assign({}, QUESTION)];
  if (view === 'v_interview_relations') return [];
  if (view === 'v_interview_session_ext') {
    return Object.keys(EXT).map(id => ({ id: id, review_summary: EXT[id] }));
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
    if (view === 'v_interview_session_ext') REQLOG.push(qs);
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

async function boot(page, jsErrs) {
  await page.goto('http://localhost:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput'), { timeout: 60000 });
  await page.type('#lockEmailInput', 'a@b.c');
  await page.type('#lockPasswordInput', 'x');
  await page.click('#unlockBtn');
  await page.waitForFunction(() => !document.body.classList.contains('zf-locked'), { timeout: 60000 });
  await page.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 120000 });
}

/* 打开面试详情页并等待 b134 总结节出现（空态或内容态都算出现）。
   reload 后 hash 仍是 #interviews/<id> 时 boot 深链会直渲详情——优先复用该路径
   （更贴近「重开详情页」验收场景），否则走列表行点击进入。 */
async function openDetail(page) {
  const direct = await page.evaluate(() =>
    !!document.querySelector('#interviewMain .zf-iv-detail [data-b134-summary]'));
  if (direct) return;
  await page.evaluate(() => { location.hash = '#interviews'; });
  try {
    await page.waitForFunction(() => document.querySelectorAll('.zf-iv-row[data-m7-act="open-session"]').length >= 1, { timeout: 20000 });
  } catch (e) {
    /* hash 原值相同不触发路由时兜底直调 */
    await page.evaluate(() => { try { window.ZF_M7.openList(); } catch (_) {} });
    await page.waitForFunction(() => document.querySelectorAll('.zf-iv-row[data-m7-act="open-session"]').length >= 1, { timeout: 20000 });
  }
  await page.evaluate(() => {
    const r = document.querySelector('.zf-iv-row[data-m7-act="open-session"]');
    if (r) r.click();
  });
  await page.waitForFunction(() => {
    return !!document.querySelector('#interviewMain .zf-iv-detail [data-b134-summary]');
  }, { timeout: 30000 });
}

/* 读总结节实况 */
function detailState() {
  const sec = document.querySelector('#interviewMain .zf-iv-detail [data-b134-summary]');
  if (!sec) return { found: false };
  const h3 = sec.querySelector('h3');
  const txt = (sec.querySelector('.b134-detailtext') || {}).textContent || '';
  return {
    found: true,
    text: txt,
    h3: h3 ? h3.textContent : '',
    hasUnfilled: !!(h3 && Array.from(h3.querySelectorAll('.zf-iv-badge')).some(b => (b.textContent || '').indexOf('未填') >= 0)),
    hasLocalBadge: !!sec.querySelector('.zf-iv-badge.amber'),
    hasEmpty: !!sec.querySelector('.zf-iv-empty')
  };
}

(async () => {
  /* ---- T0 源码锚（不进浏览器） ---- */
  const pdSeg = M134.slice(M134.indexOf('function paintDetail('), M134.indexOf('var old = q('));
  ok('T0a mod-b134.js paintDetail 段内含 ensureExt() 调用（源码锚）',
    pdSeg.indexOf('ensureExt(') >= 0, pdSeg.slice(0, 120));
  ok('T0b index.html 冻结基线未动', INDEX && INDEX.length === 289862, INDEX && INDEX.length);

  const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const jsErrs = [];
  page.on('pageerror', e => jsErrs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/net::|favicon|404/.test(m.text())) jsErrs.push('console: ' + m.text()); });

  await boot(page, jsErrs);
  await openDetail(page);

  /* ---- T1 首开详情：库内无总结 → 空态「未填」（两侧不变量，不谎称已入库） ---- */
  const t1 = await page.evaluate(detailState);
  ok('T1 首开详情（库内无总结）：[data-b134-summary] 空态 +「未填」徽标（不谎称已入库）',
    !!(t1.found && t1.hasEmpty && t1.hasUnfilled && !t1.text && !t1.hasLocalBadge),
    JSON.stringify(t1));

  /* ---- T2 保存链路不破坏：编辑弹窗写总结 → 保存 → 详情直接渲染 ---- */
  await page.evaluate(() => {
    const b = document.querySelector('#interviewMain .zf-iv-detail [data-m7-act="edit-session"]');
    if (b) b.click();
  });
  await page.waitForFunction(() => {
    const m = document.querySelector('#zoIvModalSession');
    return m && !m.hidden && m.querySelector('#zoIvSReviewSummary');
  }, { timeout: 15000 });
  await page.evaluate(() => { document.querySelector('#zoIvSReviewSummary').value = ''; });
  await page.type('#zoIvSReviewSummary', SUM_TEXT);
  await page.evaluate(() => {
    const m = document.querySelector('#zoIvModalSession');
    const b = m.querySelector('[data-m7-act="save-session"]');
    if (b) b.click();
  });
  await page.waitForFunction(() => {
    const sec = document.querySelector('#interviewMain .zf-iv-detail [data-b134-summary]');
    return sec && sec.querySelector('.b134-detailtext');
  }, { timeout: 15000 });
  const wHit = WCALLS.filter(w => w.fn === 'fn_interview_session_summary_set' && w.p_session === S1 && w.p_summary === SUM_TEXT);
  const t2 = await page.evaluate(detailState);
  ok('T2 保存链路不破坏：fn_interview_session_summary_set 收到全文，详情直接渲染、无「未填」/「本机暂存」徽标',
    !!(wHit.length === 1 && t2.found && t2.text === SUM_TEXT && !t2.hasUnfilled && !t2.hasLocalBadge && !t2.hasEmpty),
    JSON.stringify({ writes: wHit.length, text: t2.text && t2.text.slice(0, 30), hasUnfilled: t2.hasUnfilled, hasLocalBadge: t2.hasLocalBadge }));

  /* ---- T3【核心验收】reload 重开详情页 → 直接渲染已入库全文 ---- */
  const extReqBefore = REQLOG.length;
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.ZF_API && window.ZF_MOD, { timeout: 60000 });
  const relock = await page.evaluate(() => document.body.classList.contains('zf-locked'));
  if (relock) {
    await page.waitForFunction(() => document.querySelector('#lockEmailInput'), { timeout: 60000 });
    await page.type('#lockEmailInput', 'a@b.c');
    await page.type('#lockPasswordInput', 'x');
    await page.click('#unlockBtn');
    await page.waitForFunction(() => !document.body.classList.contains('zf-locked'), { timeout: 60000 });
  }
  await page.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 120000 });
  await openDetail(page);
  /* 等待就绪重绘（fix 路径 extLoad→paintDetail 回调）；红控这里 15s 超时落空、随后断言仍空态 */
  await page.waitForFunction(() => {
    const sec = document.querySelector('#interviewMain .zf-iv-detail [data-b134-summary]');
    const t = (sec && sec.querySelector('.b134-detailtext') || {}).textContent || '';
    return t.length > 0;
  }, { timeout: 15000 }).catch(() => {});
  const t3 = await page.evaluate(detailState);
  ok('T3 reload 重开详情页直接渲染已入库全文、无「未填」/「本机暂存」徽标（核心验收）',
    !!(t3.found && t3.text === SUM_TEXT && !t3.hasUnfilled && !t3.hasLocalBadge && !t3.hasEmpty),
    JSON.stringify(t3));

  /* ---- T4 请求证据：reload 后 v_interview_session_ext 被重探且不过度 ---- */
  const extReqAfter = REQLOG.length;
  const t4delta = extReqAfter - extReqBefore;
  const t4okSel = REQLOG.slice(extReqBefore).every(qs => qs.indexOf('select=id%2Creview_summary') >= 0 || qs.indexOf('select=id,review_summary') >= 0);
  ok('T4 reload 后 v_interview_session_ext 重探 ≥1 次（含 select=id,review_summary）且不因 MO 抖动刷请求（≤2）',
    t4delta >= 1 && t4delta <= 2 && t4okSel,
    JSON.stringify({ delta: t4delta, reqs: REQLOG.slice(extReqBefore) }));

  /* ---- T5 编辑预填回归：reload 后开编辑弹窗预填=已入库全文 ---- */
  await page.evaluate(() => {
    const b = document.querySelector('#interviewMain .zf-iv-detail [data-m7-act="edit-session"]');
    if (b) b.click();
  });
  await page.waitForFunction(() => {
    const m = document.querySelector('#zoIvModalSession');
    const ta = m && m.querySelector('#zoIvSReviewSummary');
    return m && !m.hidden && ta && ta.value;
  }, { timeout: 15000 }).catch(() => {});
  const t5 = await page.evaluate(() => {
    const ta = document.querySelector('#zoIvSReviewSummary');
    return ta ? ta.value : null;
  });
  ok('T5 编辑弹窗预填回归：reload 后开窗预填=已入库全文', t5 === SUM_TEXT, JSON.stringify(t5 && t5.slice(0, 30)));
  await page.evaluate(() => {
    const m = document.querySelector('#zoIvModalSession');
    const b = m && m.querySelector('[data-m7-act="close-modal"]');
    if (b) b.click();
  });
  await wait(400);

  /* ---- T6 失败边界：ext 连续失败 3 次（1+2 退避）→ 空态诚实保持 → 放开后经编辑弹窗自愈 ---- */
  await page.setRequestInterception(true);
  let extAttempts = 0, extBlocked = true;
  page.on('request', (req) => {
    if (req.url().indexOf('/rest/v1/v_interview_session_ext') >= 0 && extBlocked) {
      extAttempts++;
      req.respond({ status: 404, contentType: 'application/json',
        body: JSON.stringify({ code: 'PGRST205', message: "Could not find the table 'public.v_interview_session_ext' in the schema cache" }) });
    } else { req.continue(); }
  });
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.ZF_API && window.ZF_MOD, { timeout: 60000 });
  await page.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 120000 });
  await openDetail(page);
  /* 等退避重试收敛（0s/2s/4s 三拍 + 余量） */
  await wait(9000);
  const t6a = await page.evaluate(detailState);
  ok('T6a ext 连续失败：详情空态「未填」诚实保持、尝试恰 3 次后停探（不谎称已入库、不无限刷请求）',
    !!(t6a.found && t6a.hasEmpty && t6a.hasUnfilled && extAttempts === 3),
    JSON.stringify({ attempts: extAttempts, hasEmpty: t6a.hasEmpty, hasUnfilled: t6a.hasUnfilled, text: t6a.text }));
  extBlocked = false;
  await page.evaluate(() => {
    const b = document.querySelector('#interviewMain .zf-iv-detail [data-m7-act="edit-session"]');
    if (b) b.click();
  });
  await page.waitForFunction(() => {
    const m = document.querySelector('#zoIvModalSession');
    const ta = m && m.querySelector('#zoIvSReviewSummary');
    return m && !m.hidden && ta && ta.value;
  }, { timeout: 15000 }).catch(() => {});
  const t6b = await page.evaluate(() => {
    const ta = document.querySelector('#zoIvSReviewSummary');
    return ta ? ta.value : null;
  });
  await page.evaluate(() => {
    const m = document.querySelector('#zoIvModalSession');
    const b = m && m.querySelector('[data-m7-act="close-modal"]');
    if (b) b.click();
  });
  await page.waitForFunction(() => {
    const sec = document.querySelector('#interviewMain .zf-iv-detail [data-b134-summary]');
    const t = (sec && sec.querySelector('.b134-detailtext') || {}).textContent || '';
    return t.length > 0;
  }, { timeout: 15000 }).catch(() => {});
  const t6c = await page.evaluate(detailState);
  ok('T6b 放开后经编辑弹窗 extLoad(true) 自愈：预填=全文、关窗后详情渲染全文',
    !!(t6b === SUM_TEXT && t6c.found && t6c.text === SUM_TEXT && !t6c.hasUnfilled && !t6c.hasLocalBadge),
    JSON.stringify({ prefill: t6b && t6b.slice(0, 30), text: t6c.text && t6c.text.slice(0, 30), hasUnfilled: t6c.hasUnfilled }));

  /* ---- T7 全程零 JS 异常 ---- */
  ok('T7 全程零 JS 异常', jsErrs.length === 0, jsErrs.slice(0, 3).join(' || '));

  await browser.close();
  srv.close();
  console.log(fails === 0 ? 'SMOKE_B323_ALL_PASS (' + out.length + ' 断言)' : 'SMOKE_B323_FAILS=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('SMOKE_B323_CRASH', e); try { srv.close(); } catch (_) {} process.exit(2); });
