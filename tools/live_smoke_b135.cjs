/* 批次一三五 线上验证：M3-F17 全选拆分契约（BUG-206 修复）+ M3-F18 合并降级形态
   真实站点 + 真实库：建夹具模块/节点/区块 → 全选拆分 → 逐字节/唯一性/归属断言 → 合并降级形态 → 清理夹具 */
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const fs = require('fs');
const out = [];
const ok = (n, c, d) => { const l = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 400) : ''); out.push(l); console.log(l); };
const FIX1 = '一二三四五六七八九十一二三四五六七八九一二三四五六七'; /* 26 字纯文本 */
(async () => {
  const auth = JSON.parse(fs.readFileSync('/tmp/b135_auth.json', 'utf8'));
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium-browser', headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process']
  });
  const p = await browser.newPage();
  await p.setViewport({ width: 1440, height: 900 });
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror:' + e.message));
  await p.evaluateOnNewDocument((a) => {
    localStorage.setItem('zf.session.v1', JSON.stringify({
      access_token: a.access_token, refresh_token: a.refresh_token,
      expires_at: Date.now() + 86400000, user: a.user
    }));
    /* RPC 调用旁路记录（BUG-206 契约证据：relocate 调用 + 零空存 + 零复制） */
    window.__RPC = []; window.__TOASTS = [];
    document.addEventListener('DOMNodeInserted', function (e) {
      var t = e.target;
      if (t && t.classList && t.classList.contains('toast')) window.__TOASTS.push((t.textContent || '').slice(0, 120));
    });
    const of = window.fetch;
    window.fetch = function (url, opt) {
      try {
        const u = String(url);
        if (u.indexOf('/rpc/') >= 0) window.__RPC.push({ fn: u.split('/rpc/')[1].split('?')[0], body: JSON.parse((opt && opt.body) || '{}') });
      } catch (e) { }
      return of.apply(this, arguments);
    };
  }, auth);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function go(hash) {
    await p.goto('https://mumu-work.github.io/personal-kb/' + hash, { waitUntil: 'domcontentloaded', timeout: 300000 });
    try { await p.waitForFunction(() => window.ZF_MOD && ZF_MOD.ready === true, { timeout: 240000 }); } catch (e) { out.push('WARN READY_TIMEOUT'); }
    await sleep(1500);
  }
  const waitFn = async (fn, ms) => { try { await p.waitForFunction(fn, { timeout: ms || 8000 }); return true; } catch (e) { return false; } };
  const openNode = async (nid) => { await p.evaluate(id => window.ZF_MOD.api.openNode(id), nid); await sleep(1200); };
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

  let MID = null, N1 = null, N2 = null, B1 = null, B2 = null, childId = null;
  try {
    /* L1 门面上线 */
    await go('#/');
    const f1 = await p.evaluate(() => window.ZF_B91 ? { v: window.ZF_B91.version, ready: window.ZF_B91.ready } : null);
    ok('L1 ZF_B91 门面上线 version=b91 ready=true', !!f1 && f1.v === 'b91' && f1.ready === true, JSON.stringify(f1));

    /* L2 夹具：模块 + 节点 N1（含 B1=26字「我的理解」）+ 节点 N2（含 B2，供合并弹窗勾选） */
    const fx = await p.evaluate(async (fix1) => {
      const A = window.ZF_MOD.api.API || window.ZF_API;
      const m = await A.createModule('批135验收夹具C-可删', 'live smoke b135');
      const n1 = await A.createNode({ moduleId: m.id, title: '批135C拆分源节点', number: 'B135-1' });
      const b1 = await A.createBlock(n1.id, { type: '我的理解', title: null, content: fix1 });
      const n2 = await A.createNode({ moduleId: m.id, title: '批135C合并源节点', number: 'B135-2' });
      const b2 = await A.createBlock(n2.id, { type: '问答对', title: null, content: '合并勾选块内容甲乙丙' });
      return { mid: m.id, n1: n1.id, b1: (b1.id || (b1.block && b1.block.id)), n2: n2.id, b2: (b2.id || (b2.block && b2.block.id)) };
    }, FIX1);
    MID = fx.mid; N1 = fx.n1; B1 = fx.b1; N2 = fx.n2; B2 = fx.b2;
    ok('L2 夹具建好（模块/两节点/两区块）', !!(MID && N1 && B1 && N2 && B2), JSON.stringify(fx));
    await p.evaluate(() => window.ZF_MOD.api.refresh ? window.ZF_MOD.api.refresh() : null);
    await sleep(800);

    /* L3 全选拆分（BUG-206 契约场景）：选 B1 全文 → 浮动按钮 → 弹窗 → 确认 */
    await openNode(N1);
    const hostOk = await waitFn(new Function('return !!document.querySelector(\'#page-knowledge .block-content[data-block-id="' + B1 + '"]\')'), 15000);
    const mark = await p.evaluate(() => window.__RPC.length);
    const sel = hostOk ? await selectRange(B1, 0, FIX1.length) : 'NO_HOST';
    const btnUp = sel === 'OK' ? await waitFn(() => { const x = document.querySelector('#zfB91SplitBtn'); return x && x.style.display === 'block'; }, 8000) : false;
    if (btnUp) {
      await p.evaluate(() => document.querySelector('#zfB91SplitBtn').click());
      await waitFn(() => !!document.querySelector('#zfB91Split'), 6000);
      await p.evaluate(() => { const c = document.querySelector('#zfB91Split [data-b91-act="split-confirm"]'); if (c) c.click(); });
      /* 慢网络下逐个 RPC 可能 10s+：等 fn_block_relocate 出现（完成信号），再等刷新落盘 */
      await waitFn(new Function('return window.__RPC.some(c => c.fn === "fn_block_relocate")'), 150000);
      await sleep(5000);
    }
    const calls = await p.evaluate(m => window.__RPC.slice(m), mark);
    const reloc = calls.filter(c => c.fn === 'fn_block_relocate' && c.body.p_block === B1);
    const saveEmpty = calls.filter(c => c.fn === 'fn_block_save' && (c.body.p_content === '' || c.body.p_content == null));
    const createDup = calls.filter(c => c.fn === 'fn_block_create' && String(c.body.p_content || '').indexOf(FIX1) >= 0);
    childId = reloc.length ? reloc[0].body.p_node : null;
    const allFns = calls.map(c => c.fn);
    const toasts = await p.evaluate(() => window.__TOASTS.slice(-6));
    ok('L3 全选拆分走 fn_block_relocate 整块迁移（零空存、零复制新建）',
      btnUp && reloc.length === 1 && !!childId && saveEmpty.length === 0 && createDup.length === 0,
      JSON.stringify({ sel, btnUp, reloc: reloc.length, saveEmpty: saveEmpty.length, createDup: createDup.length, fns: allFns, toasts }));

    /* L4 终态契约断言：子节点挂 N1 下 + B1 归属子节点 + 内容逐字节不变 + 全库仅 1 份 */
    const st = await p.evaluate(async (a) => {
      const A = window.ZF_MOD.api.API || window.ZF_API;
      const kids = (await A.nodes()).filter(n => n.parent_id === a.n1 && !n.deleted_at);
      const childBlocks = a.child ? await A.blocks(a.child) : [];
      const all = await A.allBlocks();
      const dup = all.filter(x => !x.deleted_at && String(x.content || '').indexOf(a.fix1) >= 0);
      const n1Blocks = await A.blocks(a.n1);
      return {
        kidIsChild: kids.some(k => k.id === a.child),
        b1: childBlocks.find(b => b.id === a.b1) || null,
        dupCount: dup.length,
        n1EmptyBlocks: n1Blocks.filter(b => !String(b.content || '').trim()).length
      };
    }, { n1: N1, child: childId, b1: B1, fix1: FIX1 });
    ok('L4 契约终态：新子节点挂原节点下 + B1 逐字节迁入（内容/归属）+ 全库仅 1 份 + 原节点无空块残留',
      !!st && st.kidIsChild === true && !!st.b1 && st.b1.content === FIX1 && st.dupCount === 1 && st.n1EmptyBlocks === 0,
      JSON.stringify(st));

    /* L5 合并降级形态（SQL #32 未执行）：N2 节点页 → 合并入口 → 表单照常 + 横幅 + 确认置灰 */
    await openNode(N2);
    const mg0 = await p.evaluate(() => { const b = document.querySelector('[data-b91-act="merge-open"]'); if (b) { b.click(); return true; } return false; });
    await waitFn(() => !!document.querySelector('#zfB91Merge'), 6000);
    await sleep(2500); /* 等 probe 返回（产库 fn_node_merge PGRST202） */
    const mg = await p.evaluate(() => {
      const m = document.querySelector('#zfB91Merge');
      if (!m) return null;
      const banner = m.querySelector('#zfB91MergeDegraded');
      const cfm = m.querySelector('[data-b91-act="merge-confirm"]');
      const sel2 = m.querySelector('#zfB91MergeTarget');
      const keeps = m.querySelectorAll('.zfB91Keep');
      return {
        open: true, hasSelect: !!sel2,
        banner: banner ? (banner.textContent || '').slice(0, 60) : null,
        cfmDisabled: cfm ? cfm.disabled : null,
        cfmTitle: cfm ? cfm.title : null,
        keeps: keeps.length,
        canUncheck: (() => { if (!keeps.length) return null; keeps[0].checked = false; return keeps[0].checked === false; })()
      };
    });
    ok('L5 合并降级：表单照常（select+勾选项）+ 横幅含 SQL #32 + 确认置灰带提示 + 勾选可交互',
      mg0 && !!mg && mg.hasSelect && mg.banner && mg.banner.indexOf('SQL #32') >= 0 &&
      mg.cfmDisabled === true && /SQL #32/.test(mg.cfmTitle || '') && mg.keeps >= 1 && mg.canUncheck === true,
      JSON.stringify(mg));

    ok('L6 零 JS 异常', errs.length === 0, errs.join('|').slice(0, 300));
  } catch (e) {
    ok('L0 运行期异常', false, String(e && e.message || e).slice(0, 300));
  } finally {
    /* 夹具清理（best-effort）：区块删除 → 节点回收 → 模块删除 */
    try {
      const cl = await p.evaluate(async (a) => {
        const A = window.ZF_MOD.api.API || window.ZF_API;
        const r = [];
        for (const b of [a.b1, a.b2]) { try { await A.blockDelete(b); r.push('blk ok'); } catch (e) { r.push('blk ' + (e && e.message)); } }
        for (const n of [a.child, a.n1, a.n2]) { if (!n) continue; try { await A.trashNode(n); r.push('node ok'); } catch (e) { r.push('node ' + (e && e.message)); } }
        try { await A.deleteModule(a.mid); r.push('mod ok'); } catch (e) { r.push('mod ' + (e && e.message)); }
        return r;
      }, { b1: B1, b2: B2, child: childId, n1: N1, n2: N2, mid: MID });
      console.log('CLEANUP: ' + JSON.stringify(cl));
    } catch (e) { console.log('CLEANUP_ERR ' + (e && e.message)); }
  }
  const fails = out.filter(l => l.indexOf('FAIL') === 0).length;
  console.log(fails ? ('LIVE FAILS: ' + fails) : 'LIVE_ALL_PASS');
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
