/* 批次135(BUG-238) 冒烟（任务 7718906977178373322）：
   M6-F02 两日期必填校验在「首次编辑保存」可被绕过——mod-m6 的 projectUpsert 包装挂在
   ZF_MOD_FILES 顺序链中段，mod-project.js 在 app.js 尾独立注入先于链执行，首次开表单
   保存存在时序真空（首存 RPC 实发 created:false，次存才被包装拦下）。
   修复：两日期必填闸原生落进 mod-project.js submitForm（与表单同生同灭，不依赖模块挂载
   时序）；表单日期标签原生带「（必填）」；mod-m6 包装保留作统一兜底。
   T0 【区分】源码断言：mod-project.js submitForm 内含 M6-F02 必填闸 + 日期标签带（必填）
   T1 【区分】竞态窗首存：mod-m6.js 延迟 8s（链未到 m6、包装未挂载，ZF_M6X 不存在取证），
       开编辑表单清空日期保存 → 拦截 + 零 fn_project_upsert 实发 + 弹窗不关
       （红控字面复现 BUG-238：RPC 实发 1 次）
   T2 【两侧不变量】链完成（m6 挂载）后第二次保存仍拦截、零新增 RPC（修复不劣化次存行为）
   T3 【两侧不变量】填齐两日期保存放行：RPC 实发 +1、弹窗关闭
   T4 【两侧不变量】起>止仍拦截（既有原生校验不劣化）
   T5 【两侧不变量】全程零 JS 异常
   可见性前置判据（KM 205s 教训）：点击前先量 getComputedStyle display + 渲染高度，再真实 click。
   跑法：node tools/smoke_b238.cjs（SMOKE_DIST 默认 ..；红控 SMOKE_DIST=../../dist_before
   ——相对本文件所在 tools/ 解析）。红控预期：T0/T1 红且全程不中断，T2~T5 两侧皆绿 */
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let SRC_P = '';
try { SRC_P = fs.readFileSync(path.join(DIST, 'app', 'mod-project.js'), 'utf8'); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9700 + Math.floor(Math.random() * 200)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const M6_DELAY_MS = 8000;   /* mod-m6.js 响应延迟：模拟链中段未挂载窗口 */

const P2 = 'f0420000-0000-4000-8000-0000000000a2';   /* 无日期项目（BUG-238 同款） */
const PROJECTS = [
  { id: P2, name: '项目乙·无日期', company: '测试公司', role_label: null, landing_label: '方案已提出',
    landing_changed_at: null, start_date: null, end_date: null, updated_at: iso(500e3),
    archived_at: null, progress: '推进中', background: '', responsibility: '', solution: '',
    deliverables: '', progress_note: '', retrospect: '', result_natures: [] }
];
const EVENTS = [];
const RPC_COUNT = {};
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
  if (u === '/__rpc_count') return J(RPC_COUNT);
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u === '/app/mod-m6.js') {
    /* 竞态注入：延迟 m6 响应，整个顺序链卡在中段（m6x/b91/.../b205 同步未到） */
    const f = path.join(DIST, 'app', 'mod-m6.js');
    return setTimeout(() => {
      fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': 'text/javascript' }).end(d)));
    }, M6_DELAY_MS);
  }
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    let b = ''; req.on('data', c => b += c); req.on('end', () => {
      RPC_COUNT[fn] = (RPC_COUNT[fn] || 0) + 1;
      if (fn === 'fn_project_upsert') {
        let p = {}; try { p = (JSON.parse(b || '{}').p) || {}; } catch (e) { }
        return J({ id: p.id || 'f0490000-0000-4000-8000-0000000000a9', created: !p.id });
      }
      const r = RPCS[fn]; return J(typeof r === 'function' ? r() : (r || { ok: true }));
    });
    return;
  }
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') return J({});
    const view = u.split('/rest/v1/')[1];
    if (view === 'v_events') return J(EVENTS);
    if (view === 'v_projects') {
      const idq = qs.get('id');
      if (idq) return J(PROJECTS.filter(x => x.id === idq.replace(/^eq\./, '')));
      return J(PROJECTS);
    }
    return J([]);
  }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
});

function rpcCount() {
  return new Promise((resolve) => {
    http.get('http://localhost:' + PORT + '/__rpc_count', res => {
      let b = ''; res.on('data', c => b += c); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { resolve({}); } });
    }).on('error', () => resolve({}));
  }).then(c => c.fn_project_upsert || 0);
}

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
  async function waitFn(fn, ms) { try { await p.waitForFunction(fn, { timeout: ms || 6000 }); return true; } catch (e) { return false; } }
  /* KM 可见性前置判据：先量再点（evaluate click 对 display:none 照点不误） */
  async function visibleClick(sel) {
    const vis = await p.evaluate(s => {
      const el = document.querySelector(s);
      if (!el) return { found: false };
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      return { found: true, display: cs.display, visibility: cs.visibility, h: r.height, w: r.width };
    }, sel);
    if (!vis.found || vis.display === 'none' || vis.visibility === 'hidden' || !(vis.h > 0)) return { clicked: false, vis: vis };
    await p.click(sel);
    return { clicked: true, vis: vis };
  }
  async function openEditForm() {
    await p.evaluate(id => window.ZF_M6.openDetail(id), P2);
    const dReady = await waitFn(() => {
      const btn = document.querySelector('[data-zf-m6-act="edit"]');
      return btn && !document.body.textContent.includes('正在读取项目档案');
    }, 8000);
    if (!dReady) return false;
    const c = await visibleClick('[data-zf-m6-act="edit"]');
    if (!c.clicked) return false;
    return waitFn(() => {
      const m = document.querySelector('#zfM6FormModal');
      return m && !m.hidden && document.querySelector('#zfM6FormSubmit');
    }, 6000);
  }

  try {
    /* ========== T0 源码静态断言（区分性） ========== */
    const sfIdx = SRC_P.indexOf('function submitForm()');
    const sfBody = sfIdx >= 0 ? SRC_P.slice(sfIdx, sfIdx + 3000) : '';
    const t0 = {
      guard: sfBody.indexOf('开始日期与结束日期均为必填（M6-F02）') >= 0,
      guardBeforeRpc: sfBody.indexOf('开始日期与结束日期均为必填（M6-F02）') >= 0 &&
        sfBody.indexOf('开始日期与结束日期均为必填（M6-F02）') < sfBody.indexOf('projectUpsert(payload)'),
      labelReq: SRC_P.indexOf("field('开始日期（必填）'") >= 0 && SRC_P.indexOf("field('结束日期（必填）'") >= 0
    };
    ok('T0 源码：submitForm 内含 M6-F02 必填闸（在 projectUpsert 调用之前）+ 日期标签带（必填）',
      t0.guard && t0.guardBeforeRpc && t0.labelReq, JSON.stringify(t0));

    /* ========== T1 竞态窗首存拦截（区分性核心） ========== */
    /* domcontentloaded 即行动，不等 networkidle2（会等满 m6 延迟窗口） */
    await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    const m6Facade = await waitFn(() => !!(window.ZF_M6 && window.ZF_M6.openDetail), 15000);
    const raceProbe = await p.evaluate(() => ({
      m6xAbsent: !window.ZF_M6X,
      wrapAbsent: !!(window.ZF_API && window.ZF_API.projectUpsert && !window.ZF_API.projectUpsert.__zfM6x),
      modReady: !!(window.ZF_MOD && window.ZF_MOD.ready)
    })).catch(() => ({}));
    const formOk = m6Facade && await openEditForm();
    /* 清空两日期（无日期项目本就空，显式清空对齐「同一表单同一数据」语义） */
    if (formOk) await p.evaluate(() => {
      document.querySelector('#zfM6FStart').value = '';
      document.querySelector('#zfM6FEnd').value = '';
    });
    const before1 = await rpcCount();
    const saveBtn1 = formOk && await visibleClick('#zfM6FormSubmit');
    await wait(900);
    const after1 = await rpcCount();
    const t1State = await p.evaluate(() => ({
      err: (document.querySelector('#zfM6FormErr') || {}).textContent || '',
      errShown: !!(document.querySelector('#zfM6FormErr') && !document.querySelector('#zfM6FormErr').hidden),
      modalOpen: !!(document.querySelector('#zfM6FormModal') && !document.querySelector('#zfM6FormModal').hidden)
    })).catch(() => ({}));
    const t1 = m6Facade && raceProbe.m6xAbsent && raceProbe.wrapAbsent && formOk && saveBtn1.clicked &&
      after1 === before1 && t1State.modalOpen && t1State.errShown &&
      t1State.err.indexOf('开始日期与结束日期均为必填') >= 0;
    ok('T1 竞态窗（m6 包装未挂载）首存：拦截 + 零 RPC 实发 + 弹窗不关 + 错误区文案',
      t1, JSON.stringify({ m6Facade: m6Facade, raceProbe: raceProbe, formOk: formOk, saveBtn1: saveBtn1, rpcDelta: after1 - before1, t1State: t1State }));

    /* 旧代码路径：首存已实发、弹窗已关——重开表单对齐 T2 起点 */
    if (!t1State.modalOpen) {
      const reopened = await openEditForm();
      if (reopened) await p.evaluate(() => {
        document.querySelector('#zfM6FStart').value = '';
        document.querySelector('#zfM6FEnd').value = '';
      });
    }

    /* ========== T2 链完成（m6 挂载）后第二次保存仍拦截（两侧不变量·不劣化） ========== */
    const chainDone = await waitFn(() => !!window.ZF_M6X, M6_DELAY_MS + 15000);
    const formOk2 = await p.evaluate(() => {
      const m = document.querySelector('#zfM6FormModal');
      return !!(m && !m.hidden && document.querySelector('#zfM6FormSubmit'));
    });
    const before2 = await rpcCount();
    const saveBtn2 = formOk2 && await visibleClick('#zfM6FormSubmit');
    await wait(900);
    const after2 = await rpcCount();
    const t2State = await p.evaluate(() => ({
      err: (document.querySelector('#zfM6FormErr') || {}).textContent || '',
      modalOpen: !!(document.querySelector('#zfM6FormModal') && !document.querySelector('#zfM6FormModal').hidden),
      wrapped: !!(window.ZF_API && window.ZF_API.projectUpsert && window.ZF_API.projectUpsert.__zfM6x)
    })).catch(() => ({}));
    const t2 = chainDone && formOk2 && saveBtn2.clicked && after2 === before2 && t2State.modalOpen &&
      t2State.err.indexOf('开始日期与结束日期均为必填') >= 0;
    ok('T2 链完成后第二次保存仍拦截（零新增 RPC，不劣化）', t2,
      JSON.stringify({ chainDone: chainDone, formOk2: formOk2, saveBtn2: saveBtn2, rpcDelta: after2 - before2, t2State: t2State }));

    /* ========== T3 填齐日期保存放行（两侧不变量） ========== */
    await p.evaluate(() => {
      document.querySelector('#zfM6FStart').value = '2026-01-05';
      document.querySelector('#zfM6FEnd').value = '2026-02-20';
    });
    const before3 = await rpcCount();
    await visibleClick('#zfM6FormSubmit');
    const closed3 = await waitFn(() => {
      const m = document.querySelector('#zfM6FormModal');
      return !m || m.hidden;
    }, 6000);
    const after3 = await rpcCount();
    ok('T3 填齐两日期保存放行：RPC 实发 +1 且弹窗关闭', after3 === before3 + 1 && closed3,
      JSON.stringify({ rpcDelta: after3 - before3, closed3: closed3 }));

    /* ========== T4 起>止仍拦截（两侧不变量） ========== */
    const formOk4 = await openEditForm();
    if (formOk4) await p.evaluate(() => {
      document.querySelector('#zfM6FStart').value = '2026-03-01';
      document.querySelector('#zfM6FEnd').value = '2026-01-01';
    });
    const before4 = await rpcCount();
    if (formOk4) await visibleClick('#zfM6FormSubmit');
    await wait(900);
    const after4 = await rpcCount();
    const err4 = await p.evaluate(() => (document.querySelector('#zfM6FormErr') || {}).textContent || '').catch(() => '');
    const t4 = formOk4 && after4 === before4 && err4.indexOf('起始日期不能晚于结束日期') >= 0;
    ok('T4 起>止仍原生拦截（既有行为不劣化）', t4,
      JSON.stringify({ formOk4: formOk4, rpcDelta: after4 - before4, err4: err4 }));
    /* 收尾：关弹窗避免遮罩残留 */
    await p.evaluate(() => {
      const c = document.querySelector('#zfM6FormModal [data-zf-m6-close]');
      if (c) c.click();
    });

    /* ========== T5 全程零 JS 异常（两侧不变量） ========== */
    ok('T5 全程零未捕获 JS 异常', errs.length === 0, errs.join(' ; ').slice(0, 400));
  } catch (e) {
    ok('RUNTIME 脚本运行期异常', false, String((e && e.stack) || e).slice(0, 400));
  }

  await b.close(); srv.close();
  const fails = out.filter(x => x.indexOf('FAIL') === 0).length;
  console.log(out.join('\n'));
  console.log(fails ? 'SMOKE FAIL (' + fails + ')' : 'SMOKE ALL PASS (' + out.length + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
