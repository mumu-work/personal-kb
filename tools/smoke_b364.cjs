/* 批次三六四 冒烟（M8-F04① 口径升级：原始资料库「挂标签 + 按标签筛选」）
   本地桩：静态服 + RPC/REST/Storage 桩（全部写操作只落桩内存，不触真库）。

   T0【源码锚】app.js zoMatWholeTags/ZF_MOD_FILES 'b364'；api.js zfTagsParse/materialTagsSet/__b364TagsDropped；
      mod-b364.js ensureTagBar/decorateCards/openTagModal/doTagSave/ZF_B364；mod-b76 zfB76RawTags；index.html 冻结 289,862
   T1【验收①入口】导入中心「整篇进资料库」：#zfMatWholeTags 填「冒烟签一, 冒烟签二」→ fn_material_add 带
      p_tags:["冒烟签一","冒烟签二"]（归一化去重去空格）
   T2【验收②卡片】资料卡 .zf364-tags 渲染标签 chips；无标签卡不渲染 chip；每卡「标签」编辑钮
   T3【验收③筛选】#zfB364TagBar 点标签 chip → DOM 过滤；与类型 chip（doc）组合 = AND
   T4【验收④编辑】点「标签」→ 弹窗预填一行一签 → 保存 → fn_material_tags_set(p_material/p_tags)
   T5【降级·如实】桩侧拒收 p_tags（模拟 SQL #50 未执行的 PGRST202）→ 二次重发不带 p_tags +
      __b364TagsDropped 提示；fn_material_tags_set 拒收 → 弹窗留提示「本次未写入」不冒充成功
   T6【验收①入口B】b76 收件箱「只存为原始资料」弹窗 #zfB76RawTags → p_tags 落桩
   T7【验收⑤旧链路】标签留空 → payload 恰为旧四键（无 p_tags）；4 参直调（it17 附件链同形态）无 p_tags
   T8【建议词】datalist #zfB364TagList = fn_tag_list 词典 ∪ 资料标签
   T9【不变量】全程零 JS 异常

   跑法：node tools/smoke_b364.cjs（SMOKE_DIST 默认 .. 即仓库根）；
       红控 SMOKE_DIST=<修复前基线目录>（git archive 551cd87 构造），T1~T8 预期红且全程不中断，T0/T9 中 T0 红源锚。 */
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let APPJS = '', APIJS = '', MB364 = '', MB76 = '', INDEX = null;
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { APIJS = fs.readFileSync(path.join(DIST, 'app', 'api.js'), 'utf8'); } catch (e) { }
try { MB364 = fs.readFileSync(path.join(DIST, 'app', 'mod-b364.js'), 'utf8'); } catch (e) { }
try { MB76 = fs.readFileSync(path.join(DIST, 'app', 'mod-b76.js'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9850 + Math.floor(Math.random() * 100)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const wait = ms => new Promise(r => setTimeout(r, ms));

const M_A = 'm364mod0-0000-4000-8000-00000000a1';
const N_A1 = 'n364node0-0000-4000-8000-0000000a1';
const MAT_A = 'mat364aa-0000-4000-8000-0000000a1';
const MAT_B = 'mat364bb-0000-4000-8000-0000000b1';
const MAT_C = 'mat364cc-0000-4000-8000-0000000c1';
const MAT_D = 'mat364dd-0000-4000-8000-0000000d1';

const MATS = [
  { id: MAT_A, title: '批364资料甲·行业文档', body: '甲的正文', status: '未拆解', is_sensitive: false, type: 'doc', tags: ['批364甲', '批364乙'], link_count: 0, content_masked: false, created_at: iso(7200e3) },
  { id: MAT_B, title: '批364资料乙·无标签文档', body: '乙的正文', status: '未拆解', is_sensitive: false, type: 'doc', tags: [], link_count: 0, content_masked: false, created_at: iso(5400e3) },
  { id: MAT_C, title: '批364资料丙·图片附件', body: '丙的正文', status: '已拆解', is_sensitive: false, type: 'image', tags: ['批364甲'], link_count: 1, content_masked: false, created_at: iso(3600e3) },
  { id: MAT_D, title: '批364资料丁·笔记记录', body: '丁的正文', status: '未拆解', is_sensitive: false, type: 'note', tags: ['批364乙'], link_count: 0, content_masked: false, created_at: iso(1800e3) }];

const MAT_ADD_CALLS = [];  /* fn_material_add 落桩（成功路径） */
const MAT_REJECTED = [];  /* 被 404 PGRST202 拒收的 p_tags 尝试（红控区分性判据：修复前 0 次） */
const TAGS_SET_CALLS = []; /* fn_material_tags_set 落桩 */
const STUB = { dropPTags: false, dropTagsSet: false }; /* 模拟 SQL #50 未执行：拒收 p_tags / 拒收 tags_set */
const PGRST = fn => JSON.stringify({ code: 'PGRST202', message: 'Could not find the function public.' + fn + ' in schema cache', details: 'No match for named arguments', hint: null });

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 1, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.31', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 }, fn_relation_repairs: { items: [] },
  fn_interview_search: { total: 0, items: [] },
  fn_module_impact: { nodes: 1, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 0, active: 0, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 },
  fn_attachment_list: () => ({ total: 0, items: [], storageReady: true }),
  fn_event_add: (b) => ({ ok: true }),
  fn_node_open: () => ({ ok: true }),
  /* 批364 建议词：节点标签词典（mod-tag 同款 items.name 形态） */
  fn_tag_list: { items: [{ name: '节点词批364' }, { name: '节点词共享' }] },
};
function pick(view) {
  if (view === 'v_nodes') return [
    { id: N_A1, module_id: M_A, parent_id: null, number: '1', title: '批364节点甲', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: M_A, name: '批364模块', intro: 'x', node_count: 1, block_count: 0, done_count: 1, sort_index: 1 }];
  if (view === 'v_materials') return MATS.slice();
  if (view === 'v_node_ext') return [{ id: N_A1, node_role: '普通', rev: 1 }];
  return [];
}

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/storage/v1/')) { return J({}); }
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    return readBody(b => {
      if (fn === 'fn_material_add') {
        let body = {}; try { body = JSON.parse(b || '{}'); } catch (e) { }
        if (STUB.dropPTags && body.p_tags) {
          MAT_REJECTED.push(body);
          res.writeHead(404, { 'content-type': 'application/json' });
          return res.end(PGRST('fn_material_add'));
        }
        MAT_ADD_CALLS.push(body);
        return J({ id: 'mat_new_' + MAT_ADD_CALLS.length, type: body.p_type || 'doc', title: body.p_title, isSensitive: !!body.p_is_sensitive });
      }
      if (fn === 'fn_material_tags_set') {
        if (STUB.dropTagsSet) {
          res.writeHead(404, { 'content-type': 'application/json' });
          return res.end(PGRST('fn_material_tags_set'));
        }
        let body = {}; try { body = JSON.parse(b || '{}'); } catch (e) { }
        TAGS_SET_CALLS.push(body);
        return J({ updated: true, id: body.p_material, tags: body.p_tags });
      }
      const r = RPCS[fn]; J(typeof r === 'function' ? r(b) : (r || { ok: true }));
    });
  }
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') return J({});
    return J(pick(u.split('/rest/v1/')[1].split('?')[0]) || []);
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
  ok('T0a app.js 整篇入库标签输入锚（zfMatWholeTags + ZF_MOD_FILES 注册 b364）',
    APPJS.includes('zfMatWholeTags') && /'b364'/.test(APPJS));
  ok('T0b api.js 归一化与新接口锚（zfTagsParse/materialTagsSet/__b364TagsDropped）',
    APIJS.includes('function zfTagsParse') && APIJS.includes('materialTagsSet') && APIJS.includes('__b364TagsDropped'));
  ok('T0c mod-b364 模块锚（ensureTagBar/decorateCards/openTagModal/doTagSave/ZF_B364）',
    MB364.includes('function ensureTagBar') && MB364.includes('function decorateCards') &&
    MB364.includes('function openTagModal') && MB364.includes('function doTagSave') && MB364.includes('window.ZF_B364'));
  ok('T0d mod-b76 弹窗标签锚（zfB76RawTags + 降级提示）',
    MB76.includes('zfB76RawTags') && MB76.includes('__b364TagsDropped'));
  ok('T0e index.html 冻结基线未动', INDEX && INDEX.length === 289862, INDEX && INDEX.length);

  const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
  const page = await browser.newPage();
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
  ok('T0f mod-b364 模块随加载器就位（ZF_B364 探针在场）',
    await page.evaluate(() => !!(window.ZF_B364 && window.ZF_B364.state)));

  /* ---- 进资料库：nav('inbox') 渲染资料行 → 切「原始资料库」子视图 ---- */
  await page.evaluate(() => { window.ZF_MOD.api.nav('inbox'); });
  await wait(1200);
  await page.click('#resourceTabBtn');   /* 收件箱 → 资料库（只翻 hidden，不触发重渲——标签条须已提前渲染） */
  await wait(600);

  /* ---- T2【验收②】卡片标签显示 + 编辑钮 ---- */
  const cards = () => page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('#resourceView .resource-list .resource-card'))
      .filter(el => !el.hasAttribute('data-zf-tpl'));
    return rows.map(el => {
      const meta = el.querySelector('.zf-mat-meta');
      const cnt = meta ? meta.querySelector('.zf-mat-count') : null;
      return {
        mid: cnt ? cnt.getAttribute('data-zf-mat-count') : '',
        title: (el.querySelector('.resource-copy strong') || {}).textContent || '',
        chips: meta ? Array.from(meta.querySelectorAll('.zf364-chip')).map(c => c.textContent) : null,
        editBtn: meta ? !!meta.querySelector('[data-b364-act="tag-edit"]') : false
      };
    });
  });
  let cs = await cards();
  ok('T2a 资料库 4 张卡（桩 v_materials）', cs.length === 4, JSON.stringify(cs.map(c => c.title)));
  const cA = cs.find(c => c.mid === MAT_A), cB = cs.find(c => c.mid === MAT_B);
  ok('T2b 甲卡显示标签 chips「批364甲/批364乙」',
    cA && cA.chips.join(',') === '批364甲,批364乙' && cA.editBtn, JSON.stringify(cA));
  ok('T2c 无标签卡（乙）无 chip、编辑钮仍在（可补挂）',
    cB && cB.chips.length === 0 && cB.editBtn, JSON.stringify(cB));

  /* ---- T1/T3 前置：标签筛选条在场 ---- */
  const bar = await page.evaluate(() => {
    const bar = document.querySelector('#zfB364TagBar');
    const rv = document.querySelector('#resourceView');
    if (!bar) return { exists: false };
    const chips = Array.from(bar.querySelectorAll('[data-b364-tag]')).map(b => b.getAttribute('data-b364-tag'));
    const labels = Array.from(bar.querySelectorAll('.chip')).map(b => b.textContent.trim());
    return { exists: true, inRv: !!rv.contains(bar), beforeList: !!(bar.previousElementSibling && bar.previousElementSibling.classList.contains('resource-list') === false && bar.nextElementSibling && bar.nextElementSibling.classList.contains('resource-list')), chips, labels };
  });
  ok('T3a #zfB364TagBar 在 #resourceView 内、位于行列表上方',
    bar.exists && bar.inRv && bar.beforeList, JSON.stringify(bar));
  ok('T3b 标签 chips = 全部 + 批364乙×2 + 批364甲×2（真实计数，乙=甲/丁卡、甲=甲/丙卡）',
    !!(bar.exists && bar.chips) && bar.chips.join('|') === '|批364乙|批364甲' && /批364甲 ×2/.test(bar.labels.join(';')) && /批364乙 ×2/.test(bar.labels.join(';')),
    JSON.stringify(bar));

  /* ---- T3【验收③】标签筛选 + 与类型筛选组合（AND） ---- */
  await page.evaluate(() => {
    const b = document.querySelector('#zfB364TagBar [data-b364-tag="批364甲"]');
    if (b) b.click();
  });
  await wait(400);
  const vis = () => page.evaluate(() => Array.from(document.querySelectorAll('#resourceView .resource-list .resource-card'))
    .filter(el => !el.hasAttribute('data-zf-tpl'))
    .map(el => ({ mid: (el.querySelector('.zf-mat-count') || {}).getAttribute ? el.querySelector('.zf-mat-count').getAttribute('data-zf-mat-count') : '', d: el.style.display })));
  let vs = await vis();
  const g = (mid) => { const r = vs.filter(v => v.mid === mid); return r.length ? r[0].d : 'MISSING'; };
  ok('T3c 标签筛「批364甲」→ 甲/丙可见、乙/丁隐藏',
    vs.length === 4 && g(MAT_A) !== 'none' && g(MAT_C) !== 'none' && g(MAT_B) === 'none' && g(MAT_D) === 'none',
    JSON.stringify(vs));
  /* 组合：再点类型 chip「行业文档」→ 宿主重渲只剩 doc 行 → 标签口径下只剩甲 */
  await page.evaluate(() => {
    const c = document.querySelector('#resourceView .filter-chips .chip[data-zf-mat-type="doc"]');
    if (c) c.click();
  });
  await wait(900);
  vs = await vis();
  const vsRows = await page.evaluate(() => document.querySelectorAll('#resourceView .resource-list .resource-card:not([data-zf-tpl])').length);
  ok('T3d 类型「行业文档」×标签「批364甲」组合（AND）→ 仅甲 1 张可见',
    vsRows === 2 && vs.length === 2 && vs.filter(v => v.d !== 'none').length === 1 && vs.filter(v => v.mid === MAT_A)[0].d !== 'none' && vs.filter(v => v.mid === MAT_B)[0].d === 'none',
    JSON.stringify({ vsRows, vs }));
  /* 复位：类型全部 + 标签全部 */
  await page.evaluate(() => {
    const c = document.querySelector('#resourceView .filter-chips .chip[data-zf-mat-type=""]');
    if (c) c.click();
  });
  await wait(900);
  await page.evaluate(() => {
    const b = document.querySelector('#zfB364TagBar [data-b364-tag=""]');
    if (b) b.click();
  });
  await wait(400);
  vs = await vis();
  ok('T3e 复位「全部」×「全部」→ 4 张全部可见',
    vs.length === 4 && vs.every(v => v.d !== 'none'), JSON.stringify(vs));

  /* ---- T4【验收④】补挂标签：编辑弹窗 → fn_material_tags_set ---- */
  await page.evaluate((mid) => {
    const btn = document.querySelector('#resourceView .zf-mat-meta [data-b364-act="tag-edit"][data-b364-mid="' + mid + '"]');
    if (btn) btn.click();
  }, MAT_B);
  await wait(500);
  let modal = await page.evaluate(() => {
    const m = document.querySelector('#zfB364TagModal');
    const t = document.querySelector('#zfB364TagText');
    return { open: !!m && !m.hidden, text: t ? t.value : null, save: !!document.querySelector('#zfB364TagModal [data-b364-act="tag-save"]') };
  });
  ok('T4a 点「标签」→ 弹窗打开、乙卡预填为空（0 个标签）',
    modal.open && modal.text === '' && modal.save, JSON.stringify(modal));
  await page.evaluate(() => { const t = document.querySelector('#zfB364TagText'); if (t) t.value = '新签甲\n新签乙,  新签甲 '; });
  const saveBtn = await page.$('#zfB364TagModal [data-b364-act="tag-save"]');
  if (!saveBtn) ok('T4b 保存按钮在场（弹窗未开则此断言红）', false, 'save button absent');
  else await saveBtn.click();
  await wait(800);
  ok('T4b 保存 → fn_material_tags_set(p_material=乙, p_tags 归一化去重)',
    TAGS_SET_CALLS.length === 1 && TAGS_SET_CALLS[0].p_material === MAT_B &&
    JSON.stringify(TAGS_SET_CALLS[0].p_tags) === JSON.stringify(['新签甲', '新签乙']),
    JSON.stringify(TAGS_SET_CALLS));
  modal = await page.evaluate(() => !document.querySelector('#zfB364TagModal'));
  ok('T4c 保存成功后弹窗关闭', modal, 'modal still open');

  /* ---- T5【降级】fn_material_tags_set 未就绪（模拟 SQL #50 未执行）---- */
  STUB.dropTagsSet = true;
  await page.evaluate((mid) => {
    const btn = document.querySelector('#resourceView .zf-mat-meta [data-b364-act="tag-edit"][data-b364-mid="' + mid + '"]');
    if (btn) btn.click();
  }, MAT_A);
  await wait(500);
  modal = await page.evaluate(() => {
    const t = document.querySelector('#zfB364TagText');
    return { text: t ? t.value : null, open: !!document.querySelector('#zfB364TagModal') };
  });
  ok('T5a 改甲卡标签 → 弹窗预填现有一行一签「批364甲\n批364乙」',
    modal.open && modal.text === '批364甲\n批364乙', JSON.stringify(modal));
  const setBefore = TAGS_SET_CALLS.length;
  await page.evaluate(() => { const t = document.querySelector('#zfB364TagText'); if (t) t.value = '批364甲'; });
  const saveBtn2 = await page.$('#zfB364TagModal [data-b364-act="tag-save"]');
  if (!saveBtn2) ok('T5b 保存按钮在场（弹窗未开则此断言红）', false, 'save button absent');
  else await saveBtn2.click();
  await wait(800);
  const degraded = await page.evaluate(() => {
    const m = document.querySelector('#zfB364TagModal');
    const msg = document.querySelector('#zfB364TagMsg');
    return { open: !!m, msg: msg ? msg.textContent : '' };
  });
  ok('T5b 拒收 → 桩未落任何调用、弹窗不关、留「本次未写入」如实提示（不冒充保存成功）',
    TAGS_SET_CALLS.length === setBefore && degraded.open && /SQL #50 未执行/.test(degraded.msg) && /未写入/.test(degraded.msg),
    JSON.stringify({ calls: TAGS_SET_CALLS.length, degraded }));
  const cancelBtn = await page.$('#zfB364TagModal [data-b364-act="tag-cancel"]');
  if (cancelBtn) await cancelBtn.click();
  await wait(300);
  STUB.dropTagsSet = false;

  /* ---- T1【验收①入口A】导入中心「整篇进资料库」带标签 ---- */
  await page.evaluate(() => { window.ZF_MOD.api.nav('import'); });
  await wait(1000);
  const whole = await page.evaluate(() => !!document.querySelector('#zfMatWholeTags'));
  ok('T1a 导入中心整篇入库表单出现标签输入（#zfMatWholeTags，datalist 建议词）',
    whole && !!(await page.evaluate(() => document.querySelector('#zfMatWholeTags[list="zfB364TagList"]'))));
  await page.evaluate(() => {
    const set = (id, v) => { const el = document.querySelector(id); if (el) el.value = v; return !!el; };
    set('#zfMatWholeTitle', '批364冒烟·整篇入库');
    set('#zfMatWholeBody', '冒烟正文');
    set('#zfMatWholeTags', '冒烟签一, 冒烟签二');
  });
  const addBefore = MAT_ADD_CALLS.length;
  await page.click('#zfMatWholeSave');
  await wait(2000);
  const addA = MAT_ADD_CALLS[addBefore];
  ok('T1b 整篇入库 → fn_material_add 带 p_tags（逗号分隔归一化）',
    MAT_ADD_CALLS.length === addBefore + 1 && addA && addA.p_title === '批364冒烟·整篇入库' &&
    JSON.stringify(addA.p_tags) === JSON.stringify(['冒烟签一', '冒烟签二']) && addA.p_type === 'doc',
    JSON.stringify(addA));

  /* ---- T5【降级】入库带标签但库侧不认 p_tags（PGRST202）→ 降级重发 ---- */
  STUB.dropPTags = true;
  await page.evaluate(() => {
    const set = (id, v) => { const el = document.querySelector(id); if (el) el.value = v; return !!el; };
    set('#zfMatWholeTitle', '批364冒烟·降级入库');
    set('#zfMatWholeBody', '降级正文');
    set('#zfMatWholeTags', '冒烟签三');
  });
  const dropBefore = MAT_ADD_CALLS.length;
  await page.click('#zfMatWholeSave');
  await wait(2000);
  ok('T5c 带标签先被 404 拒收（红控判据：修复前 #zfMatWholeTags 不存在 → 拒收 0 次）',
    MAT_REJECTED.length === 1 && MAT_REJECTED[0].p_tags && JSON.stringify(MAT_REJECTED[0].p_tags) === JSON.stringify(['冒烟签三']) &&
    MAT_REJECTED[0].p_title === '批364冒烟·降级入库',
    JSON.stringify(MAT_REJECTED));
  ok('T5c2 拒收 p_tags → 降级重发一次不带 p_tags（资料照常入库、标签丢弃）',
    MAT_ADD_CALLS.length === dropBefore + 1 && MAT_ADD_CALLS[dropBefore] && !('p_tags' in MAT_ADD_CALLS[dropBefore]) &&
    MAT_ADD_CALLS[dropBefore].p_title === '批364冒烟·降级入库',
    JSON.stringify(MAT_ADD_CALLS[dropBefore]));

  /* ---- T7【验收⑤】旧链路：标签留空 → payload 恰为旧四键 ---- */
  STUB.dropPTags = false;
  await page.evaluate(() => {
    const set = (id, v) => { const el = document.querySelector(id); if (el) el.value = v; return !!el; };
    set('#zfMatWholeTitle', '批364冒烟·旧链路无标签');
    set('#zfMatWholeBody', '旧链路正文');
    set('#zfMatWholeTags', '   ');
  });
  const oldBefore = MAT_ADD_CALLS.length;
  await page.click('#zfMatWholeSave');
  await wait(2000);
  const oldCall = MAT_ADD_CALLS[oldBefore];
  ok('T7a 标签留空（纯空格）→ payload 恰为旧四键（p_title/p_body/p_is_sensitive/p_type，无 p_tags）',
    MAT_ADD_CALLS.length === oldBefore + 1 && oldCall &&
    JSON.stringify(Object.keys(oldCall).sort()) === JSON.stringify(['p_body', 'p_is_sensitive', 'p_title', 'p_type']),
    JSON.stringify(oldCall));
  const apiOld = await page.evaluate(() => window.ZF_MOD.api.API.materialAdd('批364冒烟·四参直调', '四参正文', false, 'image'));
  await wait(300);
  const directCall = MAT_ADD_CALLS[MAT_ADD_CALLS.length - 1];
  ok('T7b 四参直调（it17 附件链同形态）→ 无 p_tags、p_type=image 原样',
    apiOld && apiOld.id && directCall && !('p_tags' in directCall) && directCall.p_type === 'image',
    JSON.stringify(directCall));

  /* ---- T6【验收①入口B】b76 收件箱「只存为原始资料」弹窗带标签 ---- */
  await page.evaluate(() => { window.ZF_MOD.api.nav('inbox'); });
  await wait(1000);
  const showingRes = await page.evaluate(() => !document.querySelector('#resourceView').hidden);
  if (showingRes) { await page.click('#resourceTabBtn'); await wait(300); } /* 切回收件箱视图 */
  await page.evaluate(() => { const i = document.querySelector('#inboxInput'); if (i) i.value = '冒烟原始资料正文（批364）'; });
  const rawBtn = await page.$('[data-b76-act="raw-inbox"]');
  ok('T6a 收件箱「只存为原始资料」入口在场', !!rawBtn);
  if (rawBtn) {
    await rawBtn.click();
    await wait(600);
    const rawModal = await page.evaluate(() => {
      const m = document.querySelector('#zfB76Raw');
      const tags = document.querySelector('#zfB76RawTags');
      return { open: !!m && !m.hidden, tags: !!tags, list: !!(tags && tags.getAttribute('list') === 'zfB364TagList'), title: (document.querySelector('#zfB76RawTitle') || {}).value || '' };
    });
    ok('T6b 弹窗打开、标签输入 #zfB76RawTags 在场（挂 datalist 建议词）',
      rawModal.open && rawModal.tags && rawModal.list, JSON.stringify(rawModal));
    await page.evaluate(() => { const t = document.querySelector('#zfB76RawTags'); if (t) t.value = '冒烟签四'; });
    const rawBefore = MAT_ADD_CALLS.length;
    await page.click('#zfB76RawModal [data-b76-act="raw-save"], #zfB76Raw [data-b76-act="raw-save"]');
    await wait(1500);
    const rawCall = MAT_ADD_CALLS[rawBefore];
    ok('T6c 只存为原始资料 → fn_material_add 带 p_tags:["冒烟签四"]',
      MAT_ADD_CALLS.length === rawBefore + 1 && rawCall && rawCall.p_type === 'doc' &&
      JSON.stringify(rawCall.p_tags) === JSON.stringify(['冒烟签四']),
      JSON.stringify(rawCall));
  }

  /* ---- T8 建议词 datalist = 词典 ∪ 资料标签 ---- */
  const dl = await page.evaluate(() => {
    const d = document.querySelector('#zfB364TagList');
    if (!d) return { exists: false };
    return { exists: true, opts: Array.from(d.querySelectorAll('option')).map(o => o.value) };
  });
  ok('T8 datalist 建议 = 节点词典（节点词批364）∪ 资料标签（批364甲/乙）',
    dl.exists && dl.opts.indexOf('节点词批364') >= 0 && dl.opts.indexOf('批364甲') >= 0 && dl.opts.indexOf('批364乙') >= 0,
    JSON.stringify(dl));

  /* ---- T9 不变量 ---- */
  ok('T9 全程零 JS 异常', jsErrs.length === 0, jsErrs.slice(0, 3).join(' || '));

  await browser.close();
  srv.close();
  console.log(fails === 0 ? 'SMOKE_B364_ALL_PASS (' + out.length + ' 断言)' : 'SMOKE_B364_FAILS=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('SMOKE_B364_CRASH', e); try { srv.close(); } catch (_) {} process.exit(2); });
