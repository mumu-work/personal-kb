/* 批次二六〇 冒烟（BUG-253 全局搜索「首搜零结果、清空重搜才出」）
   根因双因子：①命令面板/搜索页对 IME 组词中间态（拼音 zhi）原样发 fn_search；
   ②在途响应无序号守卫，旧词慢响应后到覆写新词结果且不再自愈（截图「搜索「zhi」没有匹配结果」卡死态）。
   修法：mod-b260 = window 捕获相位组词守卫 + API.search 来源分桶序号（旧词迟到吞掉、cmd 失败改画
   「搜索失败…请重试」）+ API.ivSearch 搜索页链按最近请求词比对。

   T0a【区分】源码锚：app/mod-b260.js 存在且含 BUG-253（批次260）注释与三函数锚
   T0b【区分】app.js 注册行含 'b260'
   T0c【两侧不变量】index.html 冻结基线未动（289,862 B + sha256 d61e0c21…）
   T0d【区分】探针 ZF_B260.probe() guardOn/searchWrapped/ivWrapped 全 true
   T1 【区分·IME 守卫】面板组词：z→zh→zhi 中间态 0 RPC、结果区不被中间态覆写；
       提交「指标」后仅 1 次 RPC（词=指标）、标签「搜索「指标」」、2 条结果
   T2 【区分·乱序覆写】面板：先搜「指」（桩延迟 900ms 回 1 条）立即改搜「指标」（30ms 回 2 条）——
       修复后「指」迟到响应被吞，终态标签「指标」2 条；旧版被覆写成「指」1 条
   T3 【区分·失败口径】面板：fn_search 500 → 修复后显「搜索失败…请重试」（data-zf-b260-err），
       旧版画「没有匹配结果」冒充零命中
   T4 【区分·页面链】搜索页：搜「指标」（search 快、ivSearch 慢 1000ms 回 2 条面试题）后改搜
       「指标口径」（全快、0 面试题）——修复后 ivSearch 旧词迟到被吞，终态 1 行无面试题；
       旧版迟到响应把 2 条面试题 merge 进新词 searchRaw，终态 3 行
   T5 【两侧不变量·稳定】同词「指标」清空重搜 ×3：每次标签/条数一致（2 条）
   T6 【两侧不变量】搜索页普通检索「指标」：4 行（1 模块+1 节点+2 面试题），两版一致
   T7 【两侧不变量】全程零 JS 异常

   跑法：node tools/smoke_b260.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=/tmp/dist_b260_pre（git archive d2a6193 构造），T0a/T0b/T0d/T1/T2/T3/T4 预期红
       且全程不中断，T0c/T5/T6/T7 两侧皆绿 */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let MB260 = '', APPJS = '', INDEX = '';
try { MB260 = fs.readFileSync(path.join(DIST, 'app', 'mod-b260.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9750 + Math.floor(Math.random() * 200)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const slow = ms => new Promise(r => setTimeout(r, ms));

/* ---------- 夹具 ---------- */
const MOD = 'm2600000-0000-4000-8000-0000000000m1';
const N1 = 'n2600000-0000-4000-8000-0000000000n01';
const N2 = 'n2600000-0000-4000-8000-0000000000n02';
const N3 = 'n2600000-0000-4000-8000-0000000000n03';
let searchLog = [], ivLog = [];
let searchDelay = {}, ivDelay = {};   /* 词 → 桩延迟 ms（乱序由测试段注入） */
function searchResult(term) {
  const mods = [], nodes = [], others = [];
  if (term === '指' || term === '指标' || term === '指标口径') {
    if (term !== '指标口径') mods.push({ id: MOD, title: '指标体系设计', type: '模块', snippet: '从业务目标拆到可计算指标', moduleId: MOD });
    if (term === '指标') nodes.push({ id: N2, title: '2 指标体系设计方法', type: '知识节点', snippet: '指标体系设计 / 2', nodeId: N2 });
    if (term === '指标口径') nodes.push({ id: N3, title: '2 指标口径与原子指标', type: '知识节点', snippet: '口径与原子指标', nodeId: N3 });
  }
  const items = mods.concat(nodes, others);
  return { items, total: items.length, groups: { modules: mods, nodes, blocks: [], others } };
}
function ivResult(term) {
  if (term === '指标') return { total: 2, items: [
    { questionId: 'q2600000-0000-4000-8000-0000000000q1', sessionId: 's2600000-0000-4000-8000-0000000000s1', question: '夹具面试题：指标如何拆解？', snippet: '先分层再归因' },
    { questionId: 'q2600000-0000-4000-8000-0000000000q2', sessionId: 's2600000-0000-4000-8000-0000000000s1', question: '夹具面试题：指标口径冲突怎么办？', snippet: '以字典为准' }
  ] };
  return { total: 0, items: [] };
}

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 3, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 }, fn_node_open: { ok: true },
  fn_relation_repairs: { items: [] }, fn_attachment_list: { total: 0, items: [] },
  fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_relation_extra_keys: () => ({ keys: ['confidence'] }),
  fn_version_retention_get: () => ({ keep: 20, total: 0, active: 0, tombstoned: 0, milestones: 0 }),
  fn_version_list: () => ({ items: [] }),
  fn_search: (body) => {
    const term = String((body && body.p_q) || '');
    searchLog.push(term);
    if (term === '报错词') return slow(50).then(() => { throw new Error('stub boom'); });
    const d = searchDelay[term] != null ? searchDelay[term] : 30;
    return slow(d).then(() => searchResult(term));
  },
  fn_interview_search: (body) => {
    const term = String((body && (body.p_query || body.p_q)) || ''); /* api.js ivSearch 形参是 p_query */
    ivLog.push(term);
    const d = ivDelay[term] != null ? ivDelay[term] : 20;
    return slow(d).then(() => ivResult(term));
  }
};
function qparams(url) {
  const out = {};
  const qs = String(url).split('?')[1];
  if (qs) qs.split('&').forEach(kv => {
    const i = kv.indexOf('='); if (i > 0) out[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
  });
  return out;
}
function pick(view, url) {
  if (view === 'v_nodes') return [
    { id: N1, module_id: MOD, parent_id: null, number: '1', title: '夹具节点一', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
    { id: N2, module_id: MOD, parent_id: null, number: '2', title: '2 指标体系设计方法', sort_index: 2, rev: 1, status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
    { id: N3, module_id: MOD, parent_id: null, number: '2.1', title: '2 指标口径与原子指标', sort_index: 3, rev: 1, status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: MOD, name: '夹具模块', intro: 'x', node_count: 3, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [
    { id: N1, node_role: '普通', rev: 1 }, { id: N2, node_role: '普通', rev: 1 }, { id: N3, node_role: '普通', rev: 1 }];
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
    return readBody(async b => {
      try {
        const r = RPCS[fn]; let body = null; try { body = b ? JSON.parse(b) : null; } catch (e) { }
        const out2 = typeof r === 'function' ? r(body) : (r || { ok: true });
        const val = (out2 && typeof out2.then === 'function') ? await out2 : out2;
        return J(val);
      } catch (e) {
        return J({ code: 'P0001', message: String((e && e.message) || e) }, 500);
      }
    });
  }
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') return J({});
    return J(pick(u.split('/rest/v1/')[1], req.url) || []);
  }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
});

const out = [];
let fails = 0;
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };

(async () => {
  await new Promise(r => srv.listen(PORT, r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'] });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror:' + e.message));
  p.on('console', m2 => { if (m2.type() === 'error' && m2.text().indexOf('Failed to load resource') < 0) errs.push('console:' + m2.text()); });
  await p.evaluateOnNewDocument(() => {
    localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
  });

  /* ---- T0 源码锚 ---- */
  ok('T0a src-mod-b260', MB260.indexOf('BUG-253') >= 0 && MB260.indexOf('function b260InstallImeGuard(') >= 0 &&
    MB260.indexOf('function wrapSearchSeq(') >= 0 && MB260.indexOf('function wrapIvChain(') >= 0, 'app/mod-b260.js 缺失或锚不全');
  ok('T0b src-appjs-register', APPJS.indexOf("'b260'") >= 0, 'app.js 未注册 b260');
  ok('T0c index-frozen', INDEX && INDEX.length === 289862 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('d61e0c21') === 0, INDEX ? 'len=' + INDEX.length : 'no index');

  await p.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'networkidle2', timeout: 30000 });
  try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
  await wait(900);

  const probe = await p.evaluate(() => (window.ZF_B260 && window.ZF_B260.probe) ? window.ZF_B260.probe() : null);
  ok('T0d probe-mounted', !!(probe && probe.guardOn && probe.searchWrapped && probe.ivWrapped), JSON.stringify(probe));

  /* ---- 命令面板开/输入模拟 ---- */
  async function openPalette() {
    await p.evaluate(() => { document.getElementById('globalSearchBtn').click(); });
    await p.waitForFunction(() => {
      const m = document.getElementById('commandModal');
      return m && !m.hidden && document.querySelector('#commandResults .command-label');
    }, { timeout: 8000 });
    await wait(300);
  }
  async function typeCmd(value, composing) {
    await p.evaluate((v, c) => {
      const el = document.getElementById('commandInput');
      el.focus(); el.value = v;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, isComposing: c, data: v.slice(-1), inputType: c ? 'insertCompositionText' : 'insertText' }));
    }, value, composing);
  }
  const cmdState = () => p.evaluate(() => {
    const host = document.getElementById('commandResults');
    if (!host) return { missing: true };
    const label = host.querySelector('.command-label');
    return {
      label: label ? label.textContent.trim() : null,
      rows: host.querySelectorAll('.command-result').length,
      text: host.textContent.replace(/\s+/g, ' ').trim().slice(0, 140),
      err: !!host.querySelector('[data-zf-b260-err]')
    };
  });
  async function typePage(value) {
    await p.evaluate((v) => {
      const el = document.getElementById('mainSearchInput');
      el.focus(); el.value = v;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, isComposing: false, data: v.slice(-1), inputType: 'insertText' }));
    }, value);
  }
  const pageState = () => p.evaluate(() => {
    const host = document.getElementById('searchResults');
    return {
      rows: host ? host.querySelectorAll('.search-result').length : -1,
      count: (document.getElementById('searchResultCount') || {}).textContent || null,
      text: host ? host.textContent.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
    };
  });

  await openPalette();

  /* ---- T1 IME 组词守卫 ---- */
  searchLog = [];
  await typeCmd('z', true); await typeCmd('zh', true); await typeCmd('zhi', true);
  await wait(400);
  const mid = await cmdState();
  ok('T1 composing-no-rpc', searchLog.length === 0, '组词中间态发出 RPC：' + JSON.stringify(searchLog));
  ok('T1 composing-not-painted', mid.label === '最近访问与推荐', '中间态覆写结果区：' + JSON.stringify(mid));
  await typeCmd('指标', false);
  await p.waitForFunction(() => {
    const l = document.querySelector('#commandResults .command-label');
    return l && l.textContent.indexOf('指标') >= 0;
  }, { timeout: 6000 }).catch(() => { });
  await wait(300);
  const t1 = await cmdState();
  ok('T1 committed-one-rpc', searchLog.length === 1 && searchLog[0] === '指标', 'searchLog=' + JSON.stringify(searchLog));
  ok('T1 committed-painted', t1.label === '搜索「指标」' && t1.rows === 2, JSON.stringify(t1));

  /* ---- T2 乱序覆写 ---- */
  searchLog = []; searchDelay = { '指': 900, '指标': 30 };
  await typeCmd('指', false);
  await wait(50);
  await typeCmd('指标', false);
  await wait(1400);
  const t2 = await cmdState();
  ok('T2 stale-suppressed', t2.label === '搜索「指标」' && t2.rows === 2,
    JSON.stringify(t2) + '（旧版被「指」迟到响应覆写成 1 条）');
  ok('T2 both-fired', searchLog.join(',') === '指,指标', 'searchLog=' + JSON.stringify(searchLog));
  searchDelay = {};

  /* ---- T3 失败不冒充零结果 ---- */
  await typeCmd('报错词', false);
  await wait(600);
  const t3 = await cmdState();
  ok('T3 error-honest', t3.err && /搜索失败/.test(t3.text) && t3.text.indexOf('没有匹配结果') < 0,
    JSON.stringify(t3) + '（旧版画「没有匹配结果」）');

  /* ---- T5 同词清空重搜 ×3 稳定 ---- */
  let t5ok = true, t5detail = [];
  for (let i = 0; i < 3; i++) {
    await typeCmd('', false); await wait(200);
    await typeCmd('指标', false); await wait(500);
    const s = await cmdState();
    t5detail.push(s.label + '/' + s.rows);
    if (s.label !== '搜索「指标」' || s.rows !== 2) t5ok = false;
  }
  ok('T5 stable-research', t5ok, JSON.stringify(t5detail));

  /* 收面板，转搜索页 */
  await p.keyboard.press('Escape');
  await wait(400);
  await p.evaluate(() => { window.ZF_MOD.api.nav('search'); });
  await wait(800);

  /* ---- T6 页面普通检索（两侧不变量）---- */
  searchLog = []; ivLog = []; ivDelay = { '指标': 20 };
  await typePage('指标');
  await p.waitForFunction(() => {
    const c = document.getElementById('searchResultCount');
    return c && c.textContent.trim() !== '0';
  }, { timeout: 8000 }).catch(() => { });
  await wait(500);
  const t6 = await pageState();
  ok('T6 page-normal-search', t6.rows === 4 && t6.count === '4', JSON.stringify(t6));

  /* ---- T4 页面链 ivSearch 旧词迟到 ---- */
  searchLog = []; ivLog = []; searchDelay = {}; ivDelay = { '指标': 1000, '指标口径': 20 };
  await typePage('指标');
  await wait(500); /* 260ms 防抖 + search 30ms 已 resolve，ivSearch(指标) 慢速在途 */
  await typePage('指标口径');
  await wait(1800); /* 新词全链 ~340ms 落笔；旧 ivSearch(指标) ~1290ms 才到达 */
  const t4 = await pageState();
  ok('T4 stale-iv-suppressed', t4.rows === 1 && t4.count === '1' && t4.text.indexOf('夹具面试题') < 0,
    JSON.stringify(t4) + '（旧版被迟到 ivSearch 合并成 3 行含面试题）');
  ivDelay = {};

  ok('T7 zero-js-errors', errs.length === 0, errs.join(' || ').slice(0, 300));

  await b.close(); srv.close();
  console.log(out.join('\n'));
  console.log((fails ? 'SMOKE_B260_FAIL ' + fails : 'SMOKE_B260_PASS') + ' (' + (out.length) + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
