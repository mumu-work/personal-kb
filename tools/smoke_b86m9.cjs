/* 批次M9（本批）冒烟：M9-F13 逐节点策略覆盖 + M9-F22 备份提醒与提前（app/mod-b86.js）
   T0 【区分】源码断言：mod-b86.js 含 M9-F13/M9-F22 标记、BACKUP_DAYS=7、ZF_B86_APPLY_PLAN_OVERRIDES 钩子；app.js 注册 'b86'
   T1 【区分·F13】导入预览 2 行 → 逐节点例外面板应显示 0 行（未动过的行不是例外；旧实现把每行都当例外）
   T2 【区分·F13】开「替换模板涉及的区块」+ 点「完全替换」→ 全局默认=replace 且未动行跟随（仍 0 例外）
   T3 【区分·F13】单独把第 2 行改成「填补」→ 面板显示 1 行例外并列出该行 → 确认写入 → 2 次 fn_apply_import
        （未动行按 replace、例外行单独成批 fill），回执写「按单行策略分 2 批写入」
   T4 【区分·F22】上次备份 7 天 → 不弹；8 天 → 弹且文案写「距离上次备份已经 8 天」
   T5 【区分·F22】「知道了」→ 横幅消失；重载后仍不弹（本次不再弹）
   T6 【区分·F22】已导入但从未备份 → 主动建议备份（「你已经导入过内容」）；不被上一轮「知道了」吞掉
   T7 【区分·F22】点「现在备份」→ fn_backup_full 被调；服务端统计滞后时横幅也不复现
   T8 【两侧不变量】全程零 JS 异常
   跑法：node tools/smoke_b86m9.cjs
   红控：SMOKE_DIST=/tmp/dist_before（HEAD 版 mod-b86.js）→ T1~T3、T6~T7 预期红，T4/T5/T8 绿 */
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(process.env.SMOKE_DIST) : path.join(__dirname, '..');
let SRC = '', APPJS = '';
try { SRC = fs.readFileSync(path.join(DIST, 'app', 'mod-b86.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9800 + Math.floor(Math.random() * 150)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const DAY = 86400e3;
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const MID = 'm086m900-0000-4000-8000-0000000000a1';
const N_A = 'n086m900-0000-4000-8000-0000000000a1';

const FIXTURE = [
  '# 夹具模块甲',
  '# 1.1 首节点',
  '[原大纲] 首节点正文',
  '# 1.2 次节点',
  '[原大纲] 次节点正文'
].join('\n');

const NODES = [
  { id: N_A, module_id: MID, parent_id: null, number: '1', title: '既有节点甲', sort_index: 1, rev: 1,
    status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }
];

/* 可变夹具状态：备份时间 / 批次（决定「已导入过」判定） */
const LET = { lastBackupAt: iso(1 * 3600e3), batches: [] };

/* RPC 调用台账 */
const CALLS = [];
let batchSeq = 0;
const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 1, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: LET.lastBackupAt, lastBackupBytes: 2048 }),
  fn_batch_list: () => ({ items: LET.batches }),
  fn_pending_list: () => ({ items: [], total: 0 }),
  fn_pending_handled_list: () => ({ items: [] }),
  fn_pending_deleted_list: () => ({ items: [] }),
  fn_version_list: () => ({ items: [] }),
  fn_search: () => ({ groups: {}, items: [], total: 0 }),
  fn_review_due_list: () => ({ items: [], total: 0 }),
  fn_tag_list: () => ({ total: 0, zeroUse: 0, items: [] }),
  fn_node_open: () => ({ ok: true }),
  fn_interview_search: () => ({ total: 0, items: [] }),
  fn_relation_repairs: () => ({ items: [] }),
  fn_material_reveal: () => ({ body: '' }),
  fn_apply_import: () => ({ batchId: 'b086m900-0000-4000-8000-' + String(++batchSeq).padStart(12, '0'), skipped: 0, conflicts: [] }),
  fn_batch_set_template: () => ({ ok: true }),
  fn_create_version: () => ({ id: 'v086m900-0000-4000-8000-000000000001', kind: 'manual' }),
  /* 服务端统计故意不更新（模拟 fn_stats 滞后）→ 只有本地时钟兜得住 */
  fn_backup_full: () => ({
    at: new Date().toISOString(), bytes: 4096, rings: 0, payload: { tables: {} },
    manifest: { schema: 'zf.backup/1', schemaVersion: '4.24', tables: [{ name: 'nodes', rows: 1, bytes: 10, sha256: 'x' }] },
    versionId: 'v086m900-0000-4000-8000-000000000002', backupHash: 'h', restorable: true, maskedBlocks: 0
  })
};
function pick(view) {
  if (view === 'v_module_stats') return [
    { module_id: MID, name: '模块甲', intro: 'x', node_count: 1, block_count: 0, done_count: 0, progress: 0, sort_index: 1 }];
  if (view === 'v_nodes') return NODES;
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
    return readBody(bd => {
      let args = {}; try { args = JSON.parse(bd || '{}'); } catch (e) { }
      CALLS.push({ fn: fn, args: args });
      const r = RPCS[fn];
      return J(typeof r === 'function' ? r(args) : (r !== undefined ? r : { ok: true }));
    });
  }
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') { CALLS.push({ fn: 'REST_WRITE:' + req.method + ':' + u, args: {} }); return J({}); }
    return J(pick(u.split('/rest/v1/')[1]));
  }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
});

const out = [];
const ok = (n, c, d) => { out.push((c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 400) : '')); };
const callsOf = fn => CALLS.filter(c => c.fn === fn);
/* 面板里的例外行数：新版「逐节点例外：N 行」、旧版「逐行例外：N 行」——用正则兼容两种写法 */
const exCount = txt => { const m = /例外[：:]\s*(\d+)\s*行/.exec(String(txt || '')); return m ? Number(m[1]) : -1; };

(async () => {
  await new Promise(r => srv.listen(PORT, r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'] });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror:' + e.message));
  p.on('console', m2 => {
    if (m2.type() !== 'error') return;
    const t = m2.text();
    if (t.indexOf('Failed to load resource') >= 0) return;
    if (/Download|download/i.test(t)) return;
    errs.push('console:' + t);
  });
  await p.evaluateOnNewDocument(() => {
    try {   /* about:blank 是不透明源，localStorage 不可用 → 跳过，不算 JS 异常 */
      localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
    } catch (e) { }
  });
  /* 手册 §10.2：同 URL 仅变 hash 属 same-document 导航，必须先 about:blank 强制真实重载 */
  async function load(hash) {
    await p.goto('about:blank');
    await p.goto(`http://localhost:${PORT}/${hash}`, { waitUntil: 'networkidle2', timeout: 30000 });
    try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
    await wait(900);
  }
  async function waitFn(fn, ms) { try { await p.waitForFunction(fn, { timeout: ms || 8000 }); return true; } catch (e) { return false; } }
  async function waitCalls(fn, n, ms) {
    const t0 = Date.now();
    while (Date.now() - t0 < (ms || 10000)) { if (callsOf(fn).length >= n) return true; await wait(200); }
    return false;
  }
  async function clickSel(sel) {
    return p.evaluate(s => { const el = document.querySelector(s); if (!el) return false; el.click(); return true; }, sel);
  }
  const panelText = () => p.evaluate(() => (document.querySelector('#zfB86Strategy') || {}).textContent || '');
  const bannerText = () => p.evaluate(() => (document.querySelector('#zfB86BackupBanner') || {}).textContent || '');
  const hasBanner = () => p.evaluate(() => !!document.querySelector('#zfB86BackupBanner'));

  try {
    /* ========== T0 源码静态断言（区分性） ========== */
    const t0 = {
      modExists: SRC.length > 0,
      f13: SRC.indexOf('M9-F13') >= 0 && SRC.indexOf('ZF_B86_APPLY_PLAN_OVERRIDES') >= 0,
      f22: SRC.indexOf('M9-F22') >= 0 && /BACKUP_DAYS\s*=\s*7/.test(SRC),
      registered: /'b86'/.test(APPJS)
    };
    ok('T0 源码：mod-b86 存在 + F13/F22 标记 + BACKUP_DAYS=7 + 逐行策略钩子 + app.js 注册',
      t0.modExists && t0.f13 && t0.f22 && t0.registered, JSON.stringify(t0));

    /* ========== T1~T3 F13 逐节点策略覆盖 ========== */
    LET.lastBackupAt = iso(1 * 3600e3); LET.batches = [];
    await load('#import');
    await p.evaluate(t => {
      const el = document.querySelector('#importText');
      el.value = t;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, FIXTURE);
    await clickSel('#parseImportBtn');
    const rowsUp = await waitFn(() => document.querySelectorAll('#zfPlanEditor tr[data-zf-plan-row]').length >= 2, 12000);
    await waitFn(() => !!document.querySelector('#zfB86Strategy'), 8000);
    const p1 = await panelText();
    ok('T1 F13：预览 2 行 → 逐节点例外面板显示 0 行（没动过的行不是例外）',
      rowsUp && exCount(p1) === 0, JSON.stringify({ rowsUp, panel: p1.slice(0, 160) }));

    /* 开「替换模板涉及的区块」+ 点「完全替换」→ 全局默认应为 replace，未动行跟随 */
    await p.evaluate(() => {
      const rows = document.querySelectorAll('#importPreview .side-effect .switch-row input[type="checkbox"]');
      const cb = rows[1];
      cb.checked = true;
      cb.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await wait(300);
    await p.evaluate(() => {
      const opts = document.querySelectorAll('#strategyOptions .strategy-option');
      opts[2].click();
    });
    await wait(600);
    const g2 = await p.evaluate(() => (window.ZF_B86_INFO && window.ZF_B86_INFO.globalStrategy) ? window.ZF_B86_INFO.globalStrategy() : '');
    const p2 = await panelText();
    const rowVals = await p.evaluate(() => Array.prototype.slice.call(document.querySelectorAll('#zfPlanEditor select[data-zf-plan-strategy]')).map(s => s.value));
    ok('T2 F13：全局默认改「完全替换」→ 全局=replace 且未动过的行跟随（例外仍 0 行）',
      g2 === 'replace' && exCount(p2) === 0 && rowVals.length === 2 && rowVals.every(v => v === 'replace'),
      JSON.stringify({ g2, panel: p2.slice(0, 160), rowVals }));

    /* 单独把第 2 行改成「填补」→ 例外 1 行且面板可见 */
    await p.evaluate(() => {
      const sels = document.querySelectorAll('#zfPlanEditor select[data-zf-plan-strategy]');
      const s = sels[1];
      s.value = 'fill';
      s.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await wait(600);
    const p3 = await panelText();
    const exN = exCount(p3);
    ok('T3 F13：单独改第 2 行为「填补」→ 面板显示 1 行例外并列出该行',
      exN === 1 && /次节点/.test(p3) && /填补/.test(p3), JSON.stringify({ exN, panel: p3.slice(0, 220) }));

    /* 确认写入 → 应拆成 2 批：未动行 replace、例外行 fill */
    const impBefore = callsOf('fn_apply_import').length;
    await clickSel('#confirmImportBtn');
    await waitCalls('fn_apply_import', impBefore + 2, 15000);
    await wait(900);
    const imp = callsOf('fn_apply_import').slice(impBefore);
    const plans = imp.map(c => (c.args.p_plan || {}));
    const strats = plans.map(pl => String(pl.strategy || ''));
    const opTitles = plans.map(pl => (pl.nodeOps || []).map(o => (o.number ? o.number + ' ' : '') + (o.title || '')));
    const receipt = await p.evaluate(() => (document.querySelector('#zfB84Receipt') || {}).textContent || '');
    const repPlan = plans.find(pl => String(pl.strategy) === 'replace');
    const fillPlan = plans.find(pl => String(pl.strategy) === 'fill');
    ok('T4 F13：确认写入 → 2 次 fn_apply_import（未动行 replace / 例外行单独成批 fill），回执写「按单行策略分 2 批写入」',
      imp.length === 2 && strats.indexOf('replace') >= 0 && strats.indexOf('fill') >= 0 &&
      !!repPlan && !!fillPlan && (repPlan.nodeOps || []).length === 1 && (fillPlan.nodeOps || []).length === 1 &&
      /首节点/.test((repPlan.nodeOps || [])[0].title || '') && /次节点/.test((fillPlan.nodeOps || [])[0].title || '') &&
      /按单行策略分\s*2\s*批写入/.test(receipt),
      JSON.stringify({ imp: imp.length, strats, opTitles, receipt: receipt.slice(0, 200) }));

    /* ========== T5~T7 F22 备份提醒与提前 ========== */
    LET.batches = [{ id: 'b086m900-0000-4000-8000-000000000009', created_at: iso(2 * DAY), undone_at: null }];
    /* (a) 上次备份 7 天 → 不弹 */
    LET.lastBackupAt = iso(7 * DAY);
    await load('#import');
    await wait(1200);
    const b7 = await hasBanner();
    const t7 = await bannerText();
    ok('T5 F22：上次备份 7 天 → 不弹提醒（阈值按「超过 7 天」）',
      b7 === false, JSON.stringify({ b7, t7: t7.slice(0, 120) }));

    /* (b) 上次备份 8 天 → 弹，且文案写 8 天 */
    LET.lastBackupAt = iso(8 * DAY);
    await load('#import');
    const b8 = await waitFn(() => !!document.querySelector('#zfB86BackupBanner'), 8000);
    const t8 = await bannerText();
    ok('T6 F22：上次备份 8 天 → 顶部弹提醒，文案写「距离上次备份已经 8 天」',
      b8 && /距离上次备份已经\s*8\s*天/.test(t8), JSON.stringify({ b8, t8: t8.slice(0, 160) }));

    /* (c) 知道了 → 消失；重载后仍不弹 */
    await clickSel('[data-b86-act="backup-dismiss"]');
    await wait(500);
    const goneNow = !(await hasBanner());
    await load('#import');
    await wait(1200);
    const goneReload = !(await hasBanner());
    ok('T7 F22：「知道了」→ 横幅消失，且重载后本次不再弹',
      goneNow && goneReload, JSON.stringify({ goneNow, goneReload }));

    /* (d) 已导入但从未备份 → 主动建议先备份；不被上一轮「知道了」吞掉 */
    LET.lastBackupAt = null;
    await load('#import');
    await wait(1200);
    const bNever = await hasBanner();
    const tNever = await bannerText();
    ok('T8 F22：已导入但从未备份 → 主动建议先备份一次（不被上一轮关闭吞掉）',
      bNever && /你已经导入过内容/.test(tNever), JSON.stringify({ bNever, tNever: tNever.slice(0, 180) }));

    /* (e) 点「现在备份」→ 调 fn_backup_full；服务端统计滞后时横幅不复现 */
    const bkBefore = callsOf('fn_backup_full').length;
    await clickSel('[data-b86-act="backup-now"]');
    await waitCalls('fn_backup_full', bkBefore + 1, 12000);
    await wait(1500);
    const bkAfter = callsOf('fn_backup_full').length;
    const stillThere = await hasBanner();
    ok('T9 F22：点「现在备份」→ fn_backup_full 被调；服务端统计滞后也不复现提醒',
      bkAfter === bkBefore + 1 && stillThere === false,
      JSON.stringify({ bkBefore, bkAfter, stillThere, serverStat: LET.lastBackupAt }));

    /* ========== T10 零 JS 异常（两侧不变量） ========== */
    ok('T10 全程零 JS 异常', errs.length === 0, errs.join(' | ').slice(0, 400));
  } catch (e) {
    ok('EX 冒烟执行异常', false, String(e && e.stack || e).slice(0, 500));
  }

  await b.close(); srv.close();
  const fails = out.filter(x => x.indexOf('FAIL') === 0).length;
  console.log(out.join('\n'));
  console.log(fails ? ('SMOKE_FAIL ' + fails) : 'SMOKE_PASS ' + out.length);
  process.exit(fails ? 1 : 0);
})();
