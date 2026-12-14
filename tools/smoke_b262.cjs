/* 批次二六二 冒烟（M8-F13 增强：挂载条目「名称 + 知识说明」+ 点击开详情不直接跳转）
   本地桩（与 tools/smoke_b250.cjs 同款：本地 HTTP 静态服 + RPC/会话桩，全部写操作只落浏览器 IndexedDB）。

   T0【区分·源码锚】app.js ZF_MOD_FILES 含 'b262' 注册行；mod-b262.js 在位含拦截锚（data-ext-open /
      zf.mounts.v1 / zf-ext-desc / zfB262Detail）；index.html 冻结基线未动（289,862 B + sha256 d61e0c21…）
   T1【区分】横条引导文案已改「点一下看名称和知识说明」（旧版「点一下就在新标签页打开」）
   T2【区分】挂载面板出现「知识说明」字段（#zfExtDescWrap + #zfExtDesc textarea），随选文件显隐
   T3【区分·主场景】上传带说明的 html → 列表两行结构：strong 名称 + .zf-ext-desc 说明文本
   T4【区分·核心】点击条目「打开」→ 出 #zfB262Detail 详情（名称/说明/大小/上传时间）且零新开标签页（旧版直接 window.open）
   T5【区分】详情内「在新标签页打开」→ 真开新标签页（blob: URL）
   T6【区分·降级】再传一份不带说明的 → 该行 .zf-ext-desc 显「—」不报错
   T7【区分·内置同口径】点六西格玛内置 chip → 详情开、说明只读「—」、保存钮隐藏
   T8【两侧不变量】清理后回到 1 个（内置 1 个）挂载，零 JS 异常
   T9【BUG-260】chips/挂载架悬浮 title 给说明全文：T9a 67 字 title=全文 67 字无省略号（旧版 61=60 截断+…，红控字面复现）；
      T9b 17 字 title 行为不变；T9c 详情层 67/67 全文不受影响；T9d 夹具长度自检；T9e 列表行高不变+.zf-ext-desc 单行省略 CSS 未动

   跑法：node tools/smoke_b262.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=<修复前基线目录>（git show d2a6193 构造），T0/T1/T2/T3/T4/T5/T6/T7 预期红且全程不中断，T8 绿。
       BUG-260 红控=仅回退 mod-b262.js title 行（d.slice(0,60)+'…'）：T9a 红（title 61 字）且全程不中断，其余绿。 */
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let APPJS = '', MB262 = '', INDEX = null;
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { MB262 = fs.readFileSync(path.join(DIST, 'app', 'mod-b262.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9650 + Math.floor(Math.random() * 100)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const wait = ms => new Promise(r => setTimeout(r, ms));

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 2, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 }, fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_module_impact: { nodes: 2, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 1, active: 1, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 }
};
function pick(view) {
  if (view === 'v_nodes') return [
    { id: 'n2620000-0000-4000-8000-0000000000n1', module_id: 'm2620000-0000-4000-8000-0000000000m1', parent_id: null, number: '1', title: '冒烟节点', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: 'm2620000-0000-4000-8000-0000000000m1', name: '冒烟模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: 'n2620000-0000-4000-8000-0000000000n1', node_role: '普通', rev: 1 }];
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

const out = [];
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };
let fails = 0;

(async () => {
  /* 冒烟夹具 html（带标签以过 app.js extPick 的内容嗅探） */
  const fx = path.join(os.tmpdir(), 'smoke_b262_page.html');
  fs.writeFileSync(fx, '<!DOCTYPE html><html><head><meta charset="utf-8"><title>b262</title></head><body><h1>批次二六二冒烟页面</h1><p>挂载详情冒烟</p></body></html>', 'utf8');

  await new Promise(r => srv.listen(PORT, r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], protocolTimeout: 900000 });
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
  const errs = [];
  let tabs = 0;
  p.on('pageerror', e => errs.push('pageerror:' + e.message));
  p.on('console', m2 => { if (m2.type() === 'error' && m2.text().indexOf('Failed to load resource') < 0) errs.push('console:' + m2.text()); });
  b.on('targetcreated', () => tabs++);
  await p.evaluateOnNewDocument(() => {
    localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
  });

  /* ---- T0 源码锚 ---- */
  ok('T0a src-appjs-register', APPJS.indexOf("'b262'") >= 0, 'app.js ZF_MOD_FILES 缺 b262 注册行');
  ok('T0b src-mod-b262-anchors', !!MB262 && MB262.indexOf('zf.mounts.v1') >= 0 && MB262.indexOf('[data-ext-open]') >= 0 && MB262.indexOf('zf-ext-desc') >= 0 && MB262.indexOf('#zfB262Detail') >= 0, 'mod-b262.js 缺核心锚（拦截/详情/两行/IDB）');
  ok('T0c index-frozen', INDEX && INDEX.length === 289862 && crypto.createHash('sha256').update(INDEX).digest('hex').indexOf('d61e0c21') === 0, INDEX ? 'len=' + INDEX.length : 'no index');

  await p.goto('http://localhost:' + PORT + '/#dashboard', { waitUntil: 'networkidle2', timeout: 30000 });
  try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
  await wait(1200);

  /* ---- T1 横条引导文案 ---- */
  const t1 = await p.evaluate(() => {
    const s = document.querySelector('#zfExtStrip .zf-ext-head small');
    const chip = document.querySelector('#zfExtChips [data-ext-open]');
    return { hint: s ? s.textContent.trim() : null, chipOk: !!chip, chipId: chip ? chip.getAttribute('data-ext-open') : null };
  });
  ok('T1 strip-hint-rewritten', /点一下看名称和知识说明/.test(t1.hint || '') && /详情里再新标签打开/.test(t1.hint || ''), 'hint=' + t1.hint);
  ok('T1 builtin-chip-present', t1.chipOk && t1.chipId === 'builtin:six-sigma-ch1', JSON.stringify(t1));

  /* ---- 打开挂载面板 ---- */
  await p.click('#zfExtOpenPanel');
  await wait(500);
  const panelOn = await p.evaluate(() => {
    const pn = document.querySelector('#zfExtPanel');
    return { open: !!(pn && pn.hidden === false), file: !!document.querySelector('#zfExtFile') };
  });
  ok('T2a panel-open', panelOn.open && panelOn.file, JSON.stringify(panelOn));

  /* ---- T2 说明字段在位且初始隐藏 ---- */
  const t2 = await p.evaluate(() => {
    const dw = document.querySelector('#zfExtDescWrap'), ta = document.querySelector('#zfExtDesc'), lab = document.querySelector('#zfExtDescWrap label');
    return { wrap: !!dw, on: dw ? dw.getAttribute('data-on') : null, ta: !!ta, label: lab ? lab.textContent : null };
  });
  ok('T2b desc-field-present', t2.wrap && t2.ta && /知识说明/.test(t2.label || ''), JSON.stringify(t2));
  ok('T2c desc-field-hidden-until-file', t2.on === '0', 'data-on=' + t2.on + '（未选文件时应隐藏）');

  /* ---- T3 上传带说明的 html → 两行结构 ---- */
  const fileInput = await p.$('#zfExtFile');
  await fileInput.uploadFile(fx);
  await wait(700); /* FileReader 嗅探 + nameWrap 点亮 + 说明块同步 */
  const t3a = await p.evaluate(() => {
    const dw = document.querySelector('#zfExtDescWrap');
    return { on: dw ? dw.getAttribute('data-on') : null };
  });
  ok('T3a desc-field-shows-with-file', t3a.on === '1', 'data-on=' + t3a.on);
  await p.evaluate(() => {
    const n = document.querySelector('#zfExtName'); if (n) n.value = '批次262冒烟挂载A';
    const d = document.querySelector('#zfExtDesc'); if (d) d.value = '这是一条带知识说明的冒烟挂载';
  });
  await p.click('#zfExtDo');
  await wait(1600); /* extDoUpload 落库 + repaint + attachDesc 补写说明 */
  const t3 = await p.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('#zfExtRows .zf-ext-row'));
    const hit = rows.filter(r => {
      const s = r.querySelector('.zf-ext-rowcopy strong');
      return s && s.textContent === '批次262冒烟挂载A';
    })[0];
    if (!hit) return { found: false };
    const em = hit.querySelector('.zf-ext-desc');
    return { found: true, desc: em ? em.textContent : null, hasDel: !!hit.querySelector('[data-ext-del]') };
  });
  ok('T3b row-two-lines', t3.found && t3.desc === '这是一条带知识说明的冒烟挂载', JSON.stringify(t3) + '（旧版无说明行）');

  /* ---- T4 点条目「打开」→ 详情层，零新标签页 ---- */
  const before = tabs;
  if (t3.found) {
    await p.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#zfExtRows .zf-ext-row'));
      const hit = rows.filter(r => {
        const s = r.querySelector('.zf-ext-rowcopy strong');
        return s && s.textContent === '批次262冒烟挂载A';
      })[0];
      if (hit) hit.querySelector('[data-ext-open]').click();
    });
  }
  await wait(900);
  const t4 = await p.evaluate(() => {
    const d = document.querySelector('#zfB262Detail');
    const name = document.querySelector('#zfB262Name');
    const ta = document.querySelector('#zfB262Desc');
    const meta = document.querySelector('#zfB262Meta');
    return {
      open: !!(d && d.hidden === false), name: name ? name.textContent : null,
      desc: ta ? ta.value : null, meta: meta ? meta.textContent : null,
      openBtn: !!document.querySelector('#zfB262Open'), saveBtn: !!document.querySelector('#zfB262Save')
    };
  });
  ok('T4a detail-open-not-jump', t4.open && t4.name === '批次262冒烟挂载A' && t4.desc === '这是一条带知识说明的冒烟挂载', JSON.stringify(t4).slice(0, 220));
  ok('T4b detail-meta-full', /本地挂载/.test(t4.meta || '') && /B/.test(t4.meta || '') && /上传于/.test(t4.meta || '') && /仅存本机/.test(t4.meta || ''), 'meta=' + t4.meta);
  ok('T4c no-new-tab', tabs === before, 'tabs ' + before + '->' + tabs + '（旧版点名称直接新标签打开）');

  /* ---- T5 详情内「在新标签页打开」→ 真开新标签 ---- */
  await p.evaluate(() => { const b = document.querySelector('#zfB262Open'); if (b) b.click(); });
  await wait(1500);
  ok('T5 open-in-tab-from-detail', tabs === before + 1, 'tabs ' + before + '->' + tabs);
  /* 关掉新开的 blob: 标签页（夺回焦点，避免后续主页面交互被节流卡死） */
  await p.evaluate(() => { try { if (window.ZF_B262 && window.ZF_B262.closeDetail) window.ZF_B262.closeDetail(); } catch (e) {} });
  const extraPages = (await b.pages()).filter(x => x !== p);
  for (const xp of extraPages) { try { await xp.close({ runBeforeUnload: false }); } catch (e) { } }
  try { await p.bringToFront(); } catch (e) { }
  await wait(600);

  /* ---- T6 不带说明的第二份 → 「—」降级 ---- */
  const fi2 = await p.$('#zfExtFile');
  await fi2.uploadFile(fx);
  await wait(700);
  await p.evaluate(() => {
    const n = document.querySelector('#zfExtName'); if (n) n.value = '批次262冒烟挂载B';
    const d = document.querySelector('#zfExtDesc'); if (d) d.value = '';
  });
  await p.click('#zfExtDo');
  await wait(1600);
  const t6 = await p.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('#zfExtRows .zf-ext-row'));
    const hit = rows.filter(r => {
      const s = r.querySelector('.zf-ext-rowcopy strong');
      return s && s.textContent === '批次262冒烟挂载B';
    })[0];
    if (!hit) return { found: false };
    const em = hit.querySelector('.zf-ext-desc');
    return { found: true, desc: em ? em.textContent : null };
  });
  ok('T6 legacy-no-desc-dash', t6.found && t6.desc === '—', JSON.stringify(t6));

  /* ---- T7 内置六西格玛 chip → 详情同口径（「—」只读） ---- */
  await p.evaluate(() => {
    const chip = document.querySelector('#zfExtChips [data-ext-open="builtin:six-sigma-ch1"]');
    if (chip) chip.click();
  });
  await wait(800);
  const t7 = await p.evaluate(() => {
    const d = document.querySelector('#zfB262Detail');
    const name = document.querySelector('#zfB262Name');
    const dt = document.querySelector('#zfB262DescText');
    const ta = document.querySelector('#zfB262Desc');
    const sv = document.querySelector('#zfB262Save');
    return { open: !!(d && d.hidden === false), name: name ? name.textContent : null,
      text: dt ? dt.textContent : null, taHidden: ta ? ta.hidden : null, saveHidden: sv ? sv.hidden : null };
  });
  ok('T7 builtin-detail-same-rule', t7.open && t7.name === '六西格玛 · 第一章' && t7.text === '—' && t7.saveHidden === true, JSON.stringify(t7));
  await p.evaluate(() => { const b = document.querySelector('#zfB262Close'); if (b) b.click(); });
  await wait(200);

  /* ---- T9 BUG-260：chips 悬浮 title 给说明全文——67 字不截断无省略号；17 字行为不变；详情层全文不受影响；列表行高/单行省略 CSS 不变 ---- */
  const DESC67 = '本页讲透六西格玛第一章核心框架与落地要点，包含定义测量分析改进控制五步流程及常用质量工具清单，适合课前预习和考前快速回顾与自测补缺用。';
  const DESC17 = '第一章入门讲义，零基础也能看懂哦！';
  /* 上传挂载 C（67 字说明） */
  const fi3 = await p.$('#zfExtFile');
  await fi3.uploadFile(fx);
  await wait(700);
  await p.evaluate((desc) => {
    const n = document.querySelector('#zfExtName'); if (n) n.value = '批次262冒烟挂载C';
    const d = document.querySelector('#zfExtDesc'); if (d) d.value = desc;
  }, DESC67);
  await p.click('#zfExtDo');
  await wait(1600);
  /* 上传挂载 D（17 字说明） */
  const fi4 = await p.$('#zfExtFile');
  await fi4.uploadFile(fx);
  await wait(700);
  await p.evaluate((desc) => {
    const n = document.querySelector('#zfExtName'); if (n) n.value = '批次262冒烟挂载D';
    const d = document.querySelector('#zfExtDesc'); if (d) d.value = desc;
  }, DESC17);
  await p.click('#zfExtDo');
  await wait(1600);
  const t9 = await p.evaluate(() => {
    const chipOf = (sel, name) => Array.from(document.querySelectorAll(sel + ' [data-ext-open]'))
      .filter(c => c.textContent.indexOf(name) >= 0)[0];
    const rowOf = (name) => Array.from(document.querySelectorAll('#zfExtRows .zf-ext-row'))
      .filter(r => { const s = r.querySelector('.zf-ext-rowcopy strong'); return s && s.textContent === name; })[0];
    const chipC = chipOf('#zfExtChips', '批次262冒烟挂载C');
    const shelfC = chipOf('#zfExtShelfList', '批次262冒烟挂载C');
    const chipD = chipOf('#zfExtChips', '批次262冒烟挂载D');
    const rowA = rowOf('批次262冒烟挂载A'), rowC = rowOf('批次262冒烟挂载C');
    const emC = rowC ? rowC.querySelector('.zf-ext-desc') : null;
    const cs = emC ? getComputedStyle(emC) : null;
    return {
      titleC: chipC ? chipC.getAttribute('title') : null,
      titleShelfC: shelfC ? shelfC.getAttribute('title') : null,
      titleD: chipD ? chipD.getAttribute('title') : null,
      hA: rowA ? rowA.offsetHeight : -1, hC: rowC ? rowC.offsetHeight : -1,
      ws: cs ? cs.whiteSpace : null, to: cs ? cs.textOverflow : null, ov: cs ? cs.overflow : null
    };
  });
  ok('T9a chip-title-67-full', t9.titleC === DESC67 && t9.titleShelfC === DESC67 && DESC67.length === 67,
    'titleC=' + JSON.stringify(t9.titleC && t9.titleC.length) + '（旧版 61=60+省略号）shelf=' + JSON.stringify(t9.titleShelfC && t9.titleShelfC.length));
  ok('T9b chip-title-17-unchanged', t9.titleD === DESC17 && DESC17.length === 17, 'titleD=' + JSON.stringify(t9.titleD));
  ok('T9e row-css-height-unchanged', t9.hA > 0 && t9.hA === t9.hC && t9.ws === 'nowrap' && t9.to === 'ellipsis' && t9.ov === 'hidden',
    JSON.stringify({ hA: t9.hA, hC: t9.hC, ws: t9.ws, to: t9.to, ov: t9.ov }));
  /* T9c/d 详情层全文不受影响（67/67） */
  await p.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('#zfExtRows .zf-ext-row'));
    const hit = rows.filter(r => { const s = r.querySelector('.zf-ext-rowcopy strong'); return s && s.textContent === '批次262冒烟挂载C'; })[0];
    if (hit) hit.querySelector('[data-ext-open]').click();
  });
  await wait(800);
  const t9d = await p.evaluate(() => {
    const d = document.querySelector('#zfB262Detail'), ta = document.querySelector('#zfB262Desc');
    return { open: !!(d && d.hidden === false), desc: ta ? ta.value : null };
  });
  ok('T9c detail-still-full-67', t9d.open && t9d.desc === DESC67, 'detail desc len=' + (t9d.desc && t9d.desc.length));
  ok('T9d fixture-len-self-check', DESC67.length === 67 && DESC17.length === 17, 'fixture ' + DESC67.length + '/' + DESC17.length);
  await p.evaluate(() => { const b = document.querySelector('#zfB262Close'); if (b) b.click(); });
  await wait(300);

  /* ---- T8 清理：删掉全部冒烟挂载，回到 1 个（内置） ---- */
  await p.evaluate(async () => {
    const rm = () => Array.from(document.querySelectorAll('#zfExtRows .zf-ext-del'));
    for (let guard = 0; guard < 8; guard++) {
      const btns = rm().filter(b => !b.hidden);
      const first = btns[0];
      if (!first) break;
      first.click(); /* armed */
      await new Promise(r => setTimeout(r, 150));
      const same = rm()[0];
      if (same) same.click(); /* confirm */
      await new Promise(r => setTimeout(r, 500));
    }
  });
  await wait(800);
  const t8 = await p.evaluate(() => {
    const cnt = document.querySelector('#zfExtCount');
    return { count: cnt ? cnt.textContent : null, rows: document.querySelectorAll('#zfExtRows .zf-ext-row').length };
  });
  ok('T8a cleanup-restored', /1 个/.test(t8.count || '') && t8.rows === 1, JSON.stringify(t8));
  ok('T8b zero-js-errors', errs.length === 0, errs.join(' || ').slice(0, 300));

  await b.close(); srv.close();
  try { fs.unlinkSync(fx); } catch (e) { }
  console.log(out.join('\n'));
  console.log((fails ? 'SMOKE_B262_FAIL ' + fails : 'SMOKE_B262_PASS') + ' (' + (out.length) + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
