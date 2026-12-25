/* 批次二七四 冒烟（BUG-259 同一条目二次转出后撤回入口消失）
   根因：mod-b76 renderLedger 的 withdrawn[object_id] 判定按「pid 全历史是否存在过撤回」（批次115 连坐）——
   任一 reopen/pending_undo 留痕后该 pid 所有台账行永久灰显+disabled，与本次转出动作无关，
   二次转出（撤回→再转出，同 pid 第二笔 pending_convert/pending_material）的撤回入口被 UI 吞掉。
   修法：withdrawn 判定改为时间轴跟随——只有发生在【本笔转出之后】的撤回留痕才置灰本笔；
   历史更早的转出行为不连坐；服务端撤回通道零改动。

   T0a【区分】源码锚：app/mod-b76.js 含 BUG-259 注释与 undoAt 时间轴判定
   T0b【两侧不变量】app.js 注册行含 'b76'
   T0c【两侧不变量】index.html 冻结基线未动（290,394 B + sha256 272fa844…；批413 校准：批388 冻结替换后实测尺寸，见批402 工程卫生）
   T1 【区分·验收1】pid A「转出→撤回→再次转出」：第一笔行灰显禁点「已撤回」，第二笔（最新）行
       「已处理」+ 撤回按钮可点不置灰 —— 旧版两行全灰（字面复现缺陷）
   T2 【区分·验收2】点第二笔的撤回：fn_pending_reopen 收到该 pid、fn_event_add 落 pending_undo
       留痕、toast「已撤回：…」、台账重渲后该行灰显 —— 全链与第一笔撤回行为一致
   T3 【两侧不变量·验收3】从未撤回/只转出过一次的条目：撤回入口可点不置灰（BUG-201/202 回归域不回退）
   T4 【区分·验收4】pid C 三笔转出夹两笔撤回（已撤回、已失效混合）：历史两行灰显、仅最新一笔可撤回
   T5 【区分】活动撤回按钮总数 = 3（A 第二笔 / B 唯一一笔 / C 最新一笔）—— 旧版 = 1（仅 B）
   T6 【两侧不变量】全程零 JS 异常

   跑法：node tools/smoke_b259.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=/tmp/dist_b259_pre（git archive 428618c 构造），T0a/T1/T2/T4/T5 预期红
       且全程不中断，T0b/T0c/T3/T6 两侧皆绿 */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let MB76 = '', APPJS = '', INDEX = '';
try { MB76 = fs.readFileSync(path.join(DIST, 'app', 'mod-b76.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9750 + Math.floor(Math.random() * 200)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();

/* ---------- 夹具：v_events（object_type=pending）----------
   pid A（验收1/2）：转出(t-5h) → 撤回(t-4h) → 再次转出(t-1h)
   pid B（验收3）：只转出一次、从未撤回(t-3h)
   pid C（验收4）：转出(t-10h) → 撤回(t-9h) → 转出(t-8h) → 撤回(t-7h) → 转出(t-6h) */
const MOD = 'm2590000-0000-4000-8000-0000000000m1';
const N1 = 'n2590000-0000-4000-8000-0000000000n01';
const BLK = 'b2590000-0000-4000-8000-0000000000b01';
const PA = 'p2590000-0000-4000-8000-0000000000p1';
const PB = 'p2590000-0000-4000-8000-0000000000p2';
const PC = 'p2590000-0000-4000-8000-0000000000p3';
let evSeq = 100;
const ev = (pid, action, at, detail) => ({
  id: 'e259000' + (evSeq++) + '-0000-4000-8000-0000000000e1',
  object_type: 'pending', object_id: pid, action: action,
  detail: detail || {}, created_at: at
});
const EVENTS = [
  ev(PC, 'pending_convert', iso(10 * 3600e3), { mode: 'node', nodeId: N1, title: 'C-第一笔新建节点', text: 'C-第一笔转出原文' }),
  ev(PC, 'pending_undo', iso(9 * 3600e3), { at: iso(9 * 3600e3) }),
  ev(PC, 'pending_convert', iso(8 * 3600e3), { mode: 'block', nodeId: N1, blockId: BLK, title: 'C-第二笔补充', text: 'C-第二笔转出原文' }),
  ev(PC, 'pending_undo', iso(7 * 3600e3), { at: iso(7 * 3600e3) }),
  ev(PC, 'pending_convert', iso(6 * 3600e3), { mode: 'block', nodeId: N1, blockId: BLK, title: 'C-第三笔补充', text: 'C-第三笔转出原文' }),
  ev(PA, 'pending_convert', iso(5 * 3600e3), { mode: 'block', nodeId: N1, blockId: BLK, title: 'A-第一笔补充', text: 'A-第一笔转出原文' }),
  ev(PA, 'pending_undo', iso(4 * 3600e3), { at: iso(4 * 3600e3) }),
  ev(PA, 'pending_convert', iso(1 * 3600e3), { mode: 'block', nodeId: N1, blockId: BLK, title: 'A-第二笔补充', text: 'A-第二笔转出原文' }),
  ev(PB, 'pending_convert', iso(3 * 3600e3), { mode: 'material', materialId: 'mt2590000-0000-4000-8000-0000000000t1', title: 'B-资料', text: 'B-唯一一笔转出原文' })
];

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 1, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.26', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 }, fn_node_open: { ok: true },
  fn_relation_repairs: { items: [] }, fn_attachment_list: { total: 0, items: [] },
  fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_relation_extra_keys: () => ({ keys: ['confidence'] }),
  fn_version_retention_get: () => ({ keep: 20, total: 0, active: 0, tombstoned: 0, milestones: 0 }),
  fn_version_list: () => ({ items: [] }),
  /* 撤回链路桩：按验收2 判定 doUndo 全链 */
  fn_pending_reopen: (body) => {
    reopenCalls.push(String((body && body.p_id) || ''));
    return { ok: true, reopened: true, previous: 'resolve', remaining: 0,
      rolledBack: { mode: 'block', block: 'rolledBack', blockId: BLK, nodeId: N1 } };
  },
  fn_event_add: (body) => {
    eventAdds.push(body);
    EVENTS.push(ev(String((body && body.p_id) || ''), String((body && body.p_action) || ''), new Date().toISOString(),
      (body && body.p_detail) || {}));
    return { ok: true };
  }
};
const reopenCalls = [];
const eventAdds = [];

function qparams(url) {
  const out = {};
  const qs = String(url).split('?')[1];
  if (qs) qs.split('&').forEach(kv => {
    const i = kv.indexOf('='); if (i > 0) out[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
  });
  return out;
}
function pick(view, url) {
  if (view.indexOf('v_events') === 0) return EVENTS.slice().sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  if (view.indexOf('v_nodes') === 0) return [
    { id: N1, module_id: MOD, parent_id: null, number: '1', title: '夹具节点一', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view.indexOf('v_module_stats') === 0) return [
    { module_id: MOD, name: '夹具模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view.indexOf('v_node_ext') === 0) return [{ id: N1, node_role: '普通', rev: 1 }];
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
    return readBody(b => {
      try {
        let body = null; try { body = b ? JSON.parse(b) : null; } catch (e) { }
        const r = RPCS[fn];
        return J(typeof r === 'function' ? r(body) : (r || { ok: true }));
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
  ok('T0a src-mod-b76-undoAt', MB76.indexOf('BUG-259') >= 0 && MB76.indexOf('undoAt') >= 0 && MB76.indexOf('function renderLedger') >= 0,
    'app/mod-b76.js 缺失或锚不全（旧版为 withdrawn 连坐判定）');
  ok('T0b src-appjs-register', APPJS.indexOf("'b76'") >= 0, 'app.js 未注册 b76');
  ok('T0c index-frozen', INDEX && INDEX.length === 290394 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('272fa844') === 0, INDEX ? 'len=' + INDEX.length : 'no index');

  await p.goto('http://localhost:' + PORT + '/#pending', { waitUntil: 'networkidle2', timeout: 30000 });
  try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
  await p.evaluate(() => {
    window.__toasts = [];
    const c = document.getElementById('toastContainer');
    if (!c) return;
    const rec = () => Array.prototype.forEach.call(c.querySelectorAll('.toast span'), s => {
      if (!s.__zfLogged) { s.__zfLogged = 1; window.__toasts.push(String(s.textContent)); }
    });
    new MutationObserver(rec).observe(c, { childList: true, subtree: true, characterData: true });
    rec();
  });
  await p.waitForFunction(() => {
    const l = document.getElementById('zfB76LedgerList');
    return l && l.querySelectorAll('.zf-b76-lg-row').length >= 6;
  }, { timeout: 15000 }).catch(() => { });
  await wait(600);

  /* 台账行按原文文本取态：badge 文本 + 按钮态 */
  const rowState = text => p.evaluate((t) => {
    const rows = Array.prototype.slice.call(document.querySelectorAll('#zfB76LedgerList .zf-b76-lg-row'));
    const row = rows.find(r => (r.querySelector('.zf-b76-lg-text') || {}).textContent === t);
    if (!row) return { missing: true, texts: rows.map(r => (r.querySelector('.zf-b76-lg-text') || {}).textContent) };
    const bd = row.querySelector('.badge'), btn = row.querySelector('button');
    return { badge: bd ? bd.textContent.trim() : null,
      btnText: btn ? btn.textContent.trim() : null,
      btnDisabled: btn ? !!btn.disabled : null,
      undo: btn ? btn.getAttribute('data-b76-act') : null };
  }, text);
  const activeUndoCount = () => p.evaluate(() => Array.prototype.slice.call(document.querySelectorAll('#zfB76LedgerList .zf-b76-lg-row button'))
    .filter(btn => btn.getAttribute('data-b76-act') === 'undo' && !btn.disabled).length);

  /* ---- T1 验收1：pid A 第二笔转出显示活动撤回入口 ---- */
  const a1 = await rowState('A-第一笔转出原文');
  const a2 = await rowState('A-第二笔转出原文');
  ok('T1a A-first-row-grey', a1.badge === '已撤回' && a1.btnDisabled === true && a1.btnText === '已撤回', JSON.stringify(a1));
  ok('T1b A-second-row-active', a2.badge === '已处理' && a2.btnDisabled === false && a2.undo === 'undo' && a2.btnText === '撤回',
    JSON.stringify(a2) + '（旧版：连坐置灰 btnDisabled=true，缺陷字面复现）');

  /* ---- T4 验收4：pid C 历史行灰显、仅最新一笔可撤回 ---- */
  const c1 = await rowState('C-第一笔转出原文');
  const c2 = await rowState('C-第二笔转出原文');
  const c3 = await rowState('C-第三笔转出原文');
  ok('T4a C-history-grey', c1.badge === '已撤回' && c1.btnDisabled === true && c2.badge === '已撤回' && c2.btnDisabled === true,
    JSON.stringify([c1, c2]));
  ok('T4b C-latest-active', c3.badge === '已处理' && c3.btnDisabled === false && c3.undo === 'undo',
    JSON.stringify(c3) + '（旧版：三行全灰）');

  /* ---- T3 验收3（两侧不变量）：pid B 只转出一次未撤回，入口不置灰 ---- */
  const b1 = await rowState('B-唯一一笔转出原文');
  ok('T3 B-single-transfer-active', b1.badge === '已处理' && b1.btnDisabled === false && b1.undo === 'undo', JSON.stringify(b1));

  /* ---- T5 活动撤回按钮总数 = 3 ---- */
  const nActive = await activeUndoCount();
  ok('T5 active-undo-total-3', nActive === 3, 'active=' + nActive + '（旧版 active=1，仅 B）');

  /* ---- T2 验收2：点第二笔的撤回，全链与第一笔一致 ---- */
  reopenCalls.length = 0; eventAdds.length = 0;
  const clicked = await p.evaluate(() => {
    const rows = Array.prototype.slice.call(document.querySelectorAll('#zfB76LedgerList .zf-b76-lg-row'));
    const row = rows.find(r => (r.querySelector('.zf-b76-lg-text') || {}).textContent === 'A-第二笔转出原文');
    const btn = row && row.querySelector('button[data-b76-act="undo"]');
    if (btn) { btn.click(); return true; }
    return false;
  });
  await wait(1500);
  const a2After = await rowState('A-第二笔转出原文');
  const toasts = await p.evaluate(() => (window.__toasts || []).slice(-3));
  ok('T2a undo-clicked', clicked === true, '未找到第二笔撤回按钮');
  ok('T2b reopen-called-pid', reopenCalls.length === 1 && reopenCalls[0] === PA, 'reopenCalls=' + JSON.stringify(reopenCalls));
  ok('T2c event-add-pending-undo', eventAdds.length === 1 && eventAdds[0].p_action === 'pending_undo' && eventAdds[0].p_id === PA,
    'eventAdds=' + JSON.stringify(eventAdds.map(x => ({ a: x.p_action, id: x.p_id }))));
  ok('T2d toast-undone', toasts.some(t => t.indexOf('已撤回') === 0), 'toasts=' + JSON.stringify(toasts));
  ok('T2e row-greys-after-undo', a2After.badge === '已撤回' && a2After.btnDisabled === true, JSON.stringify(a2After));
  ok('T2f history-row-still-grey', (await rowState('A-第一笔转出原文')).badge === '已撤回', '');

  ok('T6 zero-js-errors', errs.length === 0, errs.join(';').slice(0, 240));
  await b.close(); srv.close();
  console.log('\n==== smoke_b259 ' + (fails ? fails + ' FAIL' : 'ALL PASS') + ' ====');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
