/* 批次一三五 冒烟（任务 7718663802459278613）：
   ① BUG-206/M3-F17 全选拆分契约修复（fn_block_save 拒存空正文 → 全选改走 fn_block_relocate 整块迁移）
   ② M3-F17 补缺：部分选区富文本 DOM 级拆分保格式 + 守恒断言前置
   ③ M3-F18 合并降级形态改造（整窗替换 → 表单照常+横幅+确认置灰+重新探测就地切换）
   T0 【区分】源码断言：mod-b91.js 含 htmlSplitParts/applyMergeDegraded/blockRelocateTo + SQL #32；app.js 注册 'b91'
   T1 【区分】BUG-206 契约（全选拆分）：B1 全选拆分 → fn_block_relocate(p_block=B1, p_node=新子节点)、
       无 fn_block_create 复制、无 saveBlock('')；B1 内容逐字节不变且全库仅 1 份；新子节点挂在原节点下
       （dist_before：createBlock 复制 + saveBlock('') 撞 P0001 → 内容重复 2 份——BUG-206 字面复现）
   T2 【区分】富文本部分选区保格式：B2=<p>第一段甲</p><p>第二段乙</p> 选 textContent[3,6)「甲第二」→
       新块 content 含 <p 标记、原块余文含 <p 标记；文字守恒 拆出=选区原文 且 余下=头+尾
       （dist_before：纯文本切片 → 新块无标记，格式丢失）
   T3 【两侧不变量】纯文本部分选区回归：B3=26 字母选 [5,10)「fghij」→ 新块 fghij、原块 abcde…z、拼接===原文
   T4 【区分】合并降级形态：fn_node_merge 404 → 弹窗仍有保留方 select + 区块勾选 + 横幅含 SQL #32 + 确认置灰
       （dist_before：整窗替换为降级文案，无任何表单控件）
   T5 【区分】重新探测就地切换：点「重新探测」后弹窗保持打开且表单仍在（仍 404 仍置灰）
       （dist_before：重新探测后弹窗被关闭）
   T6 【两侧不变量】块内选区 → 「拆分为子节点」浮动按钮出现
   T7 【区分】降级态下合并表单可交互：保留方可选中 N2、区块勾选可取消（交互照常，仅写库置灰）
   T8 【两侧不变量】全程零 JS 异常
   跑法：node tools/smoke_b206.cjs（SMOKE_DIST 默认 ..；红控 SMOKE_DIST=../dist_before，
   T0/T1/T2/T4/T5/T7 预期红且全程不中断，T3/T6/T8 两侧皆绿） */
const http = require('http'), fs = require('fs'), path = require('path');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let SRC = '', APPJS = '';
try { SRC = fs.readFileSync(path.join(DIST, 'app', 'mod-b91.js'), 'utf8'); } catch (e) { }
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
const PORT = Number(process.env.SMOKE_PORT || (9700 + Math.floor(Math.random() * 200)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const MID = 'm2060000-0000-4000-8000-0000000000a1';
const N1 = 'a2060000-0000-4000-8000-0000000000a1';
const N2 = 'a2060000-0000-4000-8000-0000000000a2';
const B1 = 'b2060000-0000-4000-8000-0000000000b1';
const B2 = 'b2060000-0000-4000-8000-0000000000b2';
const B3 = 'b2060000-0000-4000-8000-0000000000b3';
const FIX1 = '一二三四五六七八九十一二三四五六七八九一二三四五六七';   /* 26 字纯文本 */
const FIX2 = '<p>第一段甲</p><p>第二段乙</p>';                        /* 富文本，textContent=第一段甲第二段乙(8字) */
const FIX2T = '第一段甲第二段乙';
const FIX3 = 'abcdefghijklmnopqrstuvwxyz';                          /* 26 字母纯文本 */
const stripTags = s => String(s == null ? '' : s).replace(/<[^>]*>/g, '');

const NODES = [
  { id: N1, module_id: MID, parent_id: null, number: '1', title: '拆分源节点甲', sort_index: 1, rev: 3,
    status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) },
  { id: N2, module_id: MID, parent_id: null, number: '2', title: '合并接收方乙', sort_index: 2, rev: 1,
    status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }
];
const BLOCKS = [
  { id: B1, node_id: N1, type: '我的理解', title: null, content: FIX1, sort_index: 1, rev: 1,
    is_sensitive: false, deleted_at: null, updated_at: iso(1000e3) },
  /* 批135修：app.js renderKnowledge 单字段类型（SINGLE_FIELD_TYPES）只渲染首条区块（blockByType 取 [0]），
     同类型多区块只有第一条有 .block-content[data-block-id] 宿主——夹具三块须用三种类型 */
  { id: B2, node_id: N1, type: '例子与案例', title: null, content: FIX2, sort_index: 2, rev: 1,
    is_sensitive: false, deleted_at: null, updated_at: iso(1000e3) },
  { id: B3, node_id: N1, type: '问答对', title: null, content: FIX3, sort_index: 3, rev: 1,
    is_sensitive: false, deleted_at: null, updated_at: iso(1000e3) }
];

const CALLS = [];
let seqN = 0, seqB = 0;
const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: NODES.filter(n => !n.deleted_at).length, blocks: BLOCKS.filter(b => !b.__deleted).length, relations: 0, pendingItems: 0, versions: 0, statusCounts: {}, mastery: {}, schemaVersion: '4.24', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 }, fn_version_list: { items: [] },
  fn_search: { groups: {}, items: [], total: 0 }, fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_module_impact: { nodes: 2, crossRels: 0, snapshots: 0 }
};
function pick(view) {
  if (view === 'v_nodes') return NODES.filter(n => !n.deleted_at);
  if (view === 'v_module_stats') return [
    { module_id: MID, name: '模块甲', intro: 'x', node_count: NODES.filter(n => !n.deleted_at).length, block_count: BLOCKS.filter(b => !b.__deleted).length, done_count: 0, progress: 0, sort_index: 1 }];
  if (view === 'v_blocks') return BLOCKS.filter(b => !b.__deleted);
  if (view === 'v_node_ext') return NODES.filter(n => !n.deleted_at).map(n => ({ id: n.id, node_role: '普通', rev: n.rev }));
  return [];
}

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/__calls') return J({ calls: CALLS });
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    /* SQL #32 三函数未执行 → PGRST202（探测降级路径） */
    if (fn === 'fn_node_move' || fn === 'fn_node_copy' || fn === 'fn_node_merge') {
      return readBody(bd => { CALLS.push({ fn: fn, body: JSON.parse(bd || '{}') }); return J({ code: 'PGRST202', message: 'Could not find the function public.' + fn + ' in the schema cache' }, 404); });
    }
    if (fn === 'fn_node_create') return readBody(bd => {
      const body = JSON.parse(bd || '{}'); CALLS.push({ fn: fn, body: body });
      const id = 'c2060000-0000-4000-8000-' + String(++seqN).padStart(12, '0');
      NODES.push({ id: id, module_id: body.p_module, parent_id: body.p_parent || null, number: body.p_number || '', title: body.p_title || '', sort_index: 90 + seqN, rev: 1, status: '未整理', mastery: '未学', tags: [], deleted_at: null, updated_at: iso(0), created_at: iso(0) });
      return J({ ok: true, id: id });
    });
    if (fn === 'fn_block_create') return readBody(bd => {
      const body = JSON.parse(bd || '{}'); CALLS.push({ fn: fn, body: body });
      const id = 'd2060000-0000-4000-8000-' + String(++seqB).padStart(12, '0');
      BLOCKS.push({ id: id, node_id: body.p_node, type: body.p_type || '我的理解', title: body.p_title || null, content: body.p_content || '', sort_index: 90 + seqB, rev: 1, is_sensitive: false, deleted_at: null, updated_at: iso(0) });
      return J({ ok: true, id: id });
    });
    if (fn === 'fn_block_save') return readBody(bd => {
      const body = JSON.parse(bd || '{}'); CALLS.push({ fn: fn, body: body });
      /* 产库真实守卫（BUG-206 根因）：拒存空正文 */
      if (body.p_content === '') return J({ code: 'P0001', message: '区块内容不能为空；确需清空请用「删除区块」' }, 400);
      const blk = BLOCKS.filter(x => x.id === body.p_block)[0];
      if (!blk) return J({ code: 'P0001', message: '区块不存在' }, 400);
      blk.content = body.p_content; blk.rev++;
      return J({ ok: true, id: blk.id, rev: blk.rev });
    });
    if (fn === 'fn_block_relocate') return readBody(bd => {
      const body = JSON.parse(bd || '{}'); CALLS.push({ fn: fn, body: body });
      const blk = BLOCKS.filter(x => x.id === body.p_block)[0];
      if (!blk) return J({ code: 'P0001', message: '区块不存在' }, 400);
      blk.node_id = body.p_node; blk.rev++;
      return J({ ok: true, id: blk.id, nodeId: blk.node_id, rev: blk.rev });
    });
    return readBody(() => { const r = RPCS[fn]; return J(typeof r === 'function' ? r() : (r || { ok: true })); });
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
const ok = (n, c, d) => { out.push((c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 400) : '')); };
const get = (p2) => new Promise((res2, rej) => http.get({ host: 'localhost', port: PORT, path: p2 }, r => { let b = ''; r.on('data', c => b += c); r.on('end', () => res2(JSON.parse(b))); }).on('error', rej));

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
  const openNode = async (nid) => {
    await p.evaluate(id => window.ZF_MOD.api.openNode(id), nid);
    await wait(800);
  };
  /* 在指定区块内按 textContent 偏移建立选区并派发 mouseup（触发拆分浮动按钮） */
  const selectRange = (bid, start, end) => p.evaluate((a, s2, e2) => {
    const host = document.querySelector('#page-knowledge .block-content[data-block-id="' + a + '"]');
    if (!host) return 'NO_HOST';
    const walker = document.createTreeWalker(host, 4, null);
    let acc = 0, n, sp = null, ep = null;
    while ((n = walker.nextNode())) {
      const len = (n.nodeValue || '').length;
      if (!sp && acc + len >= s2) sp = { node: n, offset: s2 - acc };
      if (acc + len >= e2) { ep = { node: n, offset: e2 - acc }; break; }
      acc += len;
    }
    if (!sp || !ep) return 'NO_POINT';
    const r = document.createRange();
    r.setStart(sp.node, sp.offset); r.setEnd(ep.node, ep.offset);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    return 'OK';
  }, bid, start, end);
  const doSplitFlow = async (bid, start, end) => {
    const mark = CALLS.length;
    const sel = await selectRange(bid, start, end);
    if (sel !== 'OK') return { mark: mark, selErr: sel };
    const btnUp = await waitFn(() => {
      const x = document.querySelector('#zfB91SplitBtn');
      return x && x.style.display === 'block';
    }, 6000);
    if (!btnUp) return { mark: mark, selErr: 'NO_FLOAT_BTN' };
    await p.evaluate(() => document.querySelector('#zfB91SplitBtn').click());
    await waitFn(() => !!document.querySelector('#zfB91Split'), 5000);
    await p.evaluate(() => {
      const c = document.querySelector('#zfB91Split [data-b91-act="split-confirm"]');
      if (c) c.click();
    });
    await wait(1800);
    return { mark: mark, selErr: null };
  };

  try {
    /* ========== T0 源码静态断言（区分性） ========== */
    const t0 = {
      modExists: SRC.length > 0,
      domSplit: SRC.indexOf('function htmlSplitParts') >= 0,
      relocate: /blockRelocateTo\(ctx\.blockId/.test(SRC),
      mergeDegraded: SRC.indexOf('function applyMergeDegraded') >= 0 && SRC.indexOf('zfB91MergeDegraded') >= 0,
      sql32: SRC.indexOf('SQL #32') >= 0 && SRC.indexOf('（SQL #30）') < 0,
      registered: /'b91'/.test(APPJS)
    };
    ok('T0 源码：mod-b91 含 DOM级拆分/relocate全选/合并置灰形态/SQL#32 + app.js 注册',
      t0.modExists && t0.domSplit && t0.relocate && t0.mergeDegraded && t0.sql32 && t0.registered, JSON.stringify(t0));

    await gotoPage('#knowledge');
    await openNode(N1);
    await waitFn(new Function('return !!document.querySelector(\'#page-knowledge .block-content[data-block-id="' + B1 + '"]\')'), 8000);

    /* ========== T6 选区 → 拆分浮动按钮出现（两侧不变量） ========== */
    const sel6 = await selectRange(B3, 5, 10);
    const btn6 = await waitFn(() => {
      const x = document.querySelector('#zfB91SplitBtn');
      return x && x.style.display === 'block';
    }, 6000);
    ok('T6 块内选区 → 「拆分为子节点」浮动按钮出现', sel6 === 'OK' && btn6, 'sel6=' + sel6 + ' btn6=' + btn6);
    await p.evaluate(() => { const s = window.getSelection(); if (s) s.removeAllRanges(); });
    await p.evaluate(() => { const x = document.querySelector('#zfB91SplitBtn'); if (x) x.style.display = 'none'; });

    /* ========== T1 BUG-206 契约：全选拆分（区分性） ========== */
    const f1 = await doSplitFlow(B1, 0, FIX1.length);
    const calls1 = CALLS.slice(f1.mark);
    const relocate1 = calls1.filter(c => c.fn === 'fn_block_relocate' && c.body.p_block === B1);
    const create1 = calls1.filter(c => c.fn === 'fn_block_create');
    const saveEmpty1 = calls1.filter(c => c.fn === 'fn_block_save' && c.body.p_content === '');
    const nodeCreate1 = calls1.filter(c => c.fn === 'fn_node_create');
    const newId1 = relocate1.length ? relocate1[0].body.p_node : null;
    const b1Now = BLOCKS.filter(x => x.id === B1)[0];
    const dupCount = BLOCKS.filter(x => !x.__deleted && String(x.content).indexOf(FIX1) >= 0).length;
    const newNode1 = newId1 ? NODES.filter(n => n.id === newId1)[0] : null;
    ok('T1 全选拆分契约：relocate 整块迁移 + 无复制无空存 + 内容全库仅 1 份逐字节不变 + 新子节点挂原节点下',
      !f1.selErr && nodeCreate1.length === 1 && relocate1.length === 1 &&
      create1.length === 0 && saveEmpty1.length === 0 &&
      b1Now.node_id === newId1 && b1Now.content === FIX1 && dupCount === 1 &&
      !!newNode1 && newNode1.parent_id === N1,
      JSON.stringify({ selErr: f1.selErr, reloc: relocate1.length, create: create1.length, saveEmpty: saveEmpty1.length, dup: dupCount, b1Node: b1Now.node_id, parent: newNode1 && newNode1.parent_id }));

    /* ========== T2 富文本部分选区保格式（区分性） ========== */
    await openNode(N1);
    const f2 = await doSplitFlow(B2, 3, 6);   /* textContent[3,6) = 「甲第二」 */
    const calls2 = CALLS.slice(f2.mark);
    const create2 = calls2.filter(c => c.fn === 'fn_block_create');
    const save2 = calls2.filter(c => c.fn === 'fn_block_save' && c.body.p_block === B2);
    const selHtml2 = create2.length ? create2[0].body.p_content : null;
    const remHtml2 = save2.length ? save2[0].body.p_content : null;
    ok('T2 富文本拆分保格式：新块含 <p 标记 + 原块余文含 <p 标记 + 文字守恒（拆出=甲第二 且 余下=第一段段乙）',
      !f2.selErr && create2.length === 1 && save2.length === 1 &&
      selHtml2.indexOf('<p') >= 0 && remHtml2.indexOf('<p') >= 0 &&
      stripTags(selHtml2) === '甲第二' && stripTags(remHtml2) === '第一段' + '段乙',
      JSON.stringify({ selErr: f2.selErr, sel: selHtml2, rem: remHtml2 }));

    /* ========== T3 纯文本部分选区（两侧不变量回归） ========== */
    await openNode(N1);
    const f3 = await doSplitFlow(B3, 5, 10);
    const calls3 = CALLS.slice(f3.mark);
    const create3 = calls3.filter(c => c.fn === 'fn_block_create');
    const save3 = calls3.filter(c => c.fn === 'fn_block_save' && c.body.p_block === B3);
    const sel3 = create3.length ? create3[0].body.p_content : null;
    const rem3 = save3.length ? save3[0].body.p_content : null;
    ok('T3 纯文本部分选区：新块=fghij、原块=abcde…z、拼接===原文（两侧皆应通过）',
      !f3.selErr && sel3 === 'fghij' && rem3 === 'abcde' + 'klmnopqrstuvwxyz' && (rem3.slice(0, 5) + sel3 + rem3.slice(5) === FIX3),
      JSON.stringify({ selErr: f3.selErr, sel: sel3, rem: rem3 }));

    /* ========== T4 合并降级形态（区分性） ========== */
    await openNode(N1);
    await p.evaluate(() => {
      const btn = document.querySelector('[data-b91-act="merge-open"]');
      if (btn) btn.click();
    });
    await waitFn(() => !!document.querySelector('#zfB91Merge'), 5000);
    await waitFn(() => !!document.querySelector('#zfB91MergeDegraded .zf-b91-degraded'), 5000);
    await wait(400);
    const t4 = await p.evaluate(() => {
      const m = document.querySelector('#zfB91Merge');
      if (!m) return { modal: false };
      const sel = m.querySelector('#zfB91MergeTarget');
      const banner = m.querySelector('#zfB91MergeDegraded .zf-b91-degraded');
      const cfm = m.querySelector('[data-b91-act="merge-confirm"]');
      return {
        modal: true,
        hasSelect: !!sel,
        banner: banner ? (banner.textContent || '') : null,
        cfmDisabled: cfm ? cfm.disabled : null,
        cfmTitle: cfm ? (cfm.getAttribute('title') || '') : null,
        keeps: m.querySelectorAll('.zfB91Keep').length
      };
    });
    ok('T4 合并降级形态：表单照常（保留方 select+区块勾选 2 项）+ 横幅含 SQL #32 + 确认置灰带提示',
      t4.modal && t4.hasSelect && !!t4.banner && t4.banner.indexOf('SQL #32') >= 0 &&
      t4.cfmDisabled === true && (t4.cfmTitle || '').indexOf('待后台更新后可用') >= 0 && t4.keeps === 2,
      JSON.stringify(t4));

    /* ========== T7 降级态下合并表单可交互（区分性） ========== */
    const t7 = await p.evaluate((nid2) => {
      const m = document.querySelector('#zfB91Merge');
      if (!m) return { modal: false };
      const sel = m.querySelector('#zfB91MergeTarget');
      const ck = m.querySelector('.zfB91Keep');
      if (!sel || !ck) return { modal: true, hasSelect: !!sel, hasCk: !!ck };
      sel.value = nid2; sel.dispatchEvent(new Event('change', { bubbles: true }));
      ck.checked = false; ck.dispatchEvent(new Event('change', { bubbles: true }));
      return { modal: true, hasSelect: true, hasCk: true, selVal: sel.value, ckChecked: ck.checked };
    }, N2);
    ok('T7 降级态交互照常：保留方可选中 N2 + 区块勾选可取消（仅写库置灰）',
      t7.modal && t7.hasSelect && t7.hasCk && t7.selVal === N2 && t7.ckChecked === false,
      JSON.stringify(t7));

    /* ========== T5 重新探测就地切换不关窗（区分性） ========== */
    await p.evaluate(() => {
      const btn = document.querySelector('#zfB91Merge [data-b91-act="reprobe-merge"]');
      if (btn) btn.click();
    });
    await wait(1200);
    const t5 = await p.evaluate(() => {
      const m = document.querySelector('#zfB91Merge');
      if (!m) return { modal: false };
      const cfm = m.querySelector('[data-b91-act="merge-confirm"]');
      return {
        modal: true,
        hasSelect: !!m.querySelector('#zfB91MergeTarget'),
        banner: !!m.querySelector('#zfB91MergeDegraded .zf-b91-degraded'),
        cfmDisabled: cfm ? cfm.disabled : null
      };
    });
    ok('T5 重新探测（仍 404）后弹窗保持打开 + 表单仍在 + 确认仍置灰',
      t5.modal && t5.hasSelect && t5.banner && t5.cfmDisabled === true, JSON.stringify(t5));
    await p.evaluate(() => {
      const c = document.querySelector('#zfB91Merge [data-b91-act="merge-cancel"]');
      if (c) c.click();
    });

    /* ========== T8 零 JS 异常（两侧不变量） ========== */
    ok('T8 零 JS 异常', errs.length === 0, errs.join(' | '));
  } catch (e) {
    ok('FATAL 异常中断', false, String(e && e.stack || e));
    try {
      const dbg = await p.evaluate(() => ({ zm: typeof window.ZF_MOD, hash: location.hash, locked: document.body.classList.contains('zf-locked') }));
      console.log('DBG ' + JSON.stringify(dbg));
    } catch (e2) { console.log('DBG evaluate failed: ' + e2.message); }
  } finally {
    await b.close();
    srv.close();
  }
  console.log(out.join('\n'));
  const fails = out.filter(l => l.indexOf('FAIL') === 0).length;
  console.log(fails ? ('FAILS: ' + fails) : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
