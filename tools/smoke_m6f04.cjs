/* 批次133(M6-F04) 冒烟（任务 7718696319467916566）：
   ① M6-F04 落地边界历史轨迹视图（项目详情页读 v_events action=project_landing_change，倒序，旧档→新档+时间）
   ② 顺手修文案：mod-it18 事件标签「切换项目着陆页」→「变更落地边界」
   T0 【区分】源码断言：mod-project.js 含 landingHistory/action=eq.project_landing_change/变更历史；
       mod-it18.js 含「变更落地边界」且不含「切换项目着陆页」
   T1 【区分】两条历史：P1 详情页「变更历史（共 2 条）」+ 行「方案已提出 → 方案通过评审」「未标注 → 方案已提出」
   T2 【区分】倒序：新行（方案通过评审）在旧行（方案已提出）之前 + 行内时间戳渲染（fmtDT 截16位）
   T3 【区分】空历史：P2 详情页显示「暂无变更历史」空态
   T4 【区分】读取失败降级：P3（v_events 500）显示「变更历史暂时读取失败」且当前取值仍渲染
   T5 【区分】文案统一：快照页状态流水 project_landing_change 标签渲染为「变更落地边界」
   T6 【两侧不变量】详情页其它区块不劣化（项目档案 + 量化结果区块仍在）
   T7 【两侧不变量】全程零 JS 异常
   跑法：node tools/smoke_m6f04.cjs（SMOKE_DIST 默认 ..；红控 SMOKE_DIST=../../dist_before
   ——相对本文件所在 tools/ 解析，写 ../dist_before 会静默 404 全站假红），
   T0~T5 预期红且全程不中断，T6/T7 两侧皆绿） */
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let SRC_P = '', SRC_I = '';
try { SRC_P = fs.readFileSync(path.join(DIST, 'app', 'mod-project.js'), 'utf8'); } catch (e) { }
try { SRC_I = fs.readFileSync(path.join(DIST, 'app', 'mod-it18.js'), 'utf8'); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9700 + Math.floor(Math.random() * 200)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();

const P1 = 'f0410000-0000-4000-8000-0000000000a1';   /* 有 2 条历史 */
const P2 = 'f0420000-0000-4000-8000-0000000000a2';   /* 从未变更 */
const P3 = 'f0430000-0000-4000-8000-0000000000a3';   /* v_events 读取失败 */

const PROJECTS = [
  { id: P1, name: '项目甲·有历史', company: '测试公司', role_label: '主导', landing_label: '方案通过评审',
    landing_changed_at: iso(1000e3), start_date: '2026-01-01', end_date: null, updated_at: iso(500e3),
    archived_at: null, progress: '推进中', background: 'bg', responsibility: 'resp', solution: 'sol',
    deliverables: 'del', progress_note: 'pn', retrospect: 'retro', result_natures: [] },
  { id: P2, name: '项目乙·无历史', company: '测试公司', role_label: null, landing_label: '方案已提出',
    landing_changed_at: null, start_date: null, end_date: null, updated_at: iso(500e3),
    archived_at: null, progress: '推进中', background: '', responsibility: '', solution: '',
    deliverables: '', progress_note: '', retrospect: '', result_natures: [] },
  { id: P3, name: '项目丙·事件读取失败', company: '测试公司', role_label: null, landing_label: '已上线验收',
    landing_changed_at: iso(2000e3), start_date: null, end_date: null, updated_at: iso(500e3),
    archived_at: null, progress: '推进中', background: '', responsibility: '', solution: '',
    deliverables: '', progress_note: '', retrospect: '', result_natures: [] }
];
/* v_events：P1 两条 project_landing_change（desc：新在前）+ 一条全局流水用 */
const EVENTS = [
  { id: 'e04-1', object_type: 'project', object_id: P1, action: 'project_landing_change',
    detail: { old_status: '方案已提出', new_status: '方案通过评审', via: 'fn_project_upsert', at: iso(1000e3), name: '项目甲·有历史' },
    created_at: iso(1000e3) },
  { id: 'e04-2', object_type: 'project', object_id: P1, action: 'project_landing_change',
    detail: { old_status: null, new_status: '方案已提出', via: 'fn_project_upsert', at: iso(2000e3), name: '项目甲·有历史' },
    created_at: iso(2000e3) }
];

const RPCS = {
  fn_stats: () => ({ modules: 0, nodes: 0, blocks: 0, relations: 0, pendingItems: 0, versions: 0, statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 }, fn_version_list: { items: [] },
  fn_search: { groups: {}, items: [], total: 0 }, fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] }
};

const srv = http.createServer((req, res) => {
  const parts = req.url.split('?');
  const u = parts[0];
  const qs = new URLSearchParams(parts[1] || '');
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    let b = ''; req.on('data', c => b += c); req.on('end', () => { const r = RPCS[fn]; return J(typeof r === 'function' ? r() : (r || { ok: true })); });
    return;
  }
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') return J({});
    const view = u.split('/rest/v1/')[1];
    if (view === 'v_events') {
      const oid = qs.get('object_id');
      const pid = oid ? oid.replace(/^eq\./, '') : null;
      if (pid === P3) return J({ code: '500', message: 'mock v_events outage' }, 500);
      let rows = EVENTS.slice();
      if (pid) rows = rows.filter(r => r.object_id === pid);
      const act = qs.get('action');
      if (act) rows = rows.filter(r => r.action === act.replace(/^eq\./, ''));
      rows.sort((a, b2) => (a.created_at < b2.created_at ? 1 : -1));
      const lim = Number((qs.get('limit') || '40'));
      return J(rows.slice(0, lim));
    }
    if (view === 'v_projects') {
      const idq = qs.get('id');
      if (idq) return J(PROJECTS.filter(x => x.id === idq.replace(/^eq\./, '')));
      return J(PROJECTS);
    }
    /* v_project_results / project_results / relations / v_nodes / v_links / v_materials 等一律空 */
    return J([]);
  }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
});

const out = [];
const ok = (n, c, d) => { out.push((c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 400) : '')); };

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
  async function gotoPage(hash) {
    await p.goto(`http://localhost:${PORT}/${hash}`, { waitUntil: 'networkidle2', timeout: 30000 });
    try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
    await wait(1000);
  }
  async function waitFn(fn, ms) { try { await p.waitForFunction(fn, { timeout: ms || 6000 }); return true; } catch (e) { return false; } }
  /* 打开项目详情并等落地边界区块落笔（返回区块文本） */
  async function openProjDetail(pid) {
    const m6ok = await waitFn(() => !!(window.ZF_M6 && window.ZF_M6.openDetail), 10000);
    if (!m6ok) {
      const diag = await p.evaluate(() => ({
        ZF_M6: !!window.ZF_M6, ZF_MODready: !!(window.ZF_MOD && window.ZF_MOD.ready),
        scripts: document.scripts.length, hash: location.hash
      })).catch(() => 'evaluate failed');
      console.log('DIAG openProjDetail ZF_M6 missing:', JSON.stringify(diag), 'errs:', errs.slice(0, 5).join(' | '));
      return null;
    }
    await p.evaluate(id => window.ZF_M6.openDetail(id), pid);
    const ready = await waitFn(() => {
      const secs = Array.from(document.querySelectorAll('#page-project-detail .zf-m6-sec h3'));
      return secs.some(h => h.textContent.indexOf('落地边界') >= 0) &&
        !document.body.textContent.includes('正在读取项目档案');
    }, 8000);
    if (!ready) return null;
    return p.evaluate(() => {
      const secs = Array.from(document.querySelectorAll('#page-project-detail .zf-m6-sec'));
      const sec = secs.filter(s => { const h = s.querySelector('h3'); return h && h.textContent.indexOf('落地边界') >= 0; })[0];
      return {
        land: sec ? sec.textContent : '',
        all: document.querySelector('#page-project-detail').textContent,
        rows: sec ? Array.from(sec.querySelectorAll('.zf-m6-item .zf-m6-itemmain')).map(x => x.textContent) : []
      };
    });
  }

  try {
    /* ========== T0 源码静态断言（区分性） ========== */
    const t0 = {
      lh: SRC_P.indexOf('function landingHistory') >= 0,
      act: SRC_P.indexOf('action=eq.project_landing_change') >= 0,
      histUi: SRC_P.indexOf('变更历史') >= 0,
      it18New: SRC_I.indexOf('变更落地边界') >= 0,
      it18OldGone: SRC_I.indexOf('切换项目着陆页') < 0
    };
    ok('T0 源码：mod-project 含 landingHistory/v_events过滤/变更历史UI + it18 文案已统一',
      t0.lh && t0.act && t0.histUi && t0.it18New && t0.it18OldGone, JSON.stringify(t0));

    await gotoPage('');

    /* ========== T1/T2 两条历史 + 倒序 + 时间（区分性） ========== */
    const d1 = await openProjDetail(P1);
    const t1 = d1 && d1.land.indexOf('变更历史（共 2 条）') >= 0 &&
      d1.rows.some(r => r.indexOf('方案已提出 → 方案通过评审') >= 0) &&
      d1.rows.some(r => r.indexOf('未标注 → 方案已提出') >= 0);
    ok('T1 两条历史：「变更历史（共 2 条）」+ 旧档→新档两行（含 null→未标注映射）',
      !!t1, d1 ? JSON.stringify({ land: d1.land.slice(0, 200), rows: d1.rows }) : 'detail not ready');
    let t2 = false, t2info = '';
    if (d1 && d1.rows.length >= 2) {
      const iNew = d1.rows.findIndex(r => r.indexOf('方案通过评审') >= 0);
      const iOld = d1.rows.findIndex(r => r.indexOf('未标注 → 方案已提出') >= 0);
      const dtRe = /\d{4}-\d{2}-\d{2} \d{2}:\d{2}/;
      t2 = iNew >= 0 && iOld >= 0 && iNew < iOld && dtRe.test(d1.rows[iNew]) && dtRe.test(d1.rows[iOld]);
      t2info = JSON.stringify({ iNew: iNew, iOld: iOld, rowNew: d1.rows[iNew], rowOld: d1.rows[iOld] });
    }
    ok('T2 倒序（新在前）+ 每行带变更时间', t2, t2info);

    /* ========== T6 其它区块不劣化（两侧不变量） ========== */
    const t6 = d1 && d1.all.indexOf('项目档案') >= 0 && d1.all.indexOf('量化结果') >= 0 &&
      d1.all.indexOf('当前取值') >= 0 && d1.all.indexOf('最近一次变更') >= 0;
    ok('T6 详情页其它区块不劣化（项目档案/量化结果/当前取值KV 仍在）', !!t6,
      d1 ? d1.all.slice(0, 200) : 'detail not ready');

    /* ========== T3 空历史空态（区分性） ========== */
    const d2 = await openProjDetail(P2);
    const t3 = d2 && d2.land.indexOf('暂无变更历史') >= 0 && d2.rows.length === 0;
    ok('T3 空历史：「暂无变更历史」空态且无历史行', !!t3, d2 ? d2.land.slice(0, 200) : 'detail not ready');

    /* ========== T4 读取失败降级（区分性） ========== */
    const d3 = await openProjDetail(P3);
    const t4 = d3 && d3.land.indexOf('变更历史暂时读取失败') >= 0 && d3.land.indexOf('已上线验收') >= 0;
    ok('T4 读取失败降级：「变更历史暂时读取失败」+ 当前取值仍渲染', !!t4, d3 ? d3.land.slice(0, 200) : 'detail not ready');

    /* ========== T5 事件流水文案统一（区分性）——全部事件视图（b75 切换器） ========== */
    await gotoPage('#/snapshots');
    await p.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('[data-tab-target="events"]'))[0];
      if (btn) btn.click();
    });
    const swReady = await waitFn(() => {
      const b2 = document.querySelector('#zfb75Sw button[data-v="all"]');
      return b2 && getComputedStyle(b2).display !== 'none';
    }, 8000);
    if (swReady) {
      await p.evaluate(() => document.querySelector('#zfb75Sw button[data-v="all"]').click());
    }
    const flowReady = swReady && await waitFn(() => document.querySelectorAll('#page-snapshots .zfb75-row').length > 0, 8000);
    const flowTxt = flowReady ? await p.evaluate(() => document.querySelector('#page-snapshots').textContent) : '';
    const t5 = flowReady && flowTxt.indexOf('变更落地边界') >= 0 && flowTxt.indexOf('切换项目着陆页') < 0;
    ok('T5 流水文案：全部事件视图 project_landing_change 渲染为「变更落地边界」', t5,
      JSON.stringify({ swReady: swReady, flowReady: flowReady, snippet: flowTxt.slice(0, 200) }));

    /* ========== T7 全程零 JS 异常（两侧不变量） ========== */
    ok('T7 全程零未捕获 JS 异常', errs.length === 0, errs.join(' ; ').slice(0, 400));
  } catch (e) {
    ok('RUNTIME 脚本运行期异常', false, String((e && e.stack) || e).slice(0, 400));
  }

  await b.close(); srv.close();
  const fails = out.filter(x => x.indexOf('FAIL') === 0).length;
  console.log(out.join('\n'));
  console.log(fails ? 'SMOKE FAIL (' + fails + ')' : 'SMOKE ALL PASS (' + out.length + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
