const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const fs = require('fs');
const FIX1 = '一二三四五六七八九十一二三四五六七八九一二三四五六七';
(async () => {
  const auth = JSON.parse(fs.readFileSync('/tmp/b135_auth.json', 'utf8'));
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'] });
  const p = await browser.newPage();
  p.on('pageerror', e => console.log('PAGEERR', e.message));
  await p.evaluateOnNewDocument((a) => {
    localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: a.access_token, refresh_token: a.refresh_token, expires_at: Date.now() + 86400000, user: a.user }));
  }, auth);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  await p.goto('https://mumu-work.github.io/personal-kb/#/', { waitUntil: 'domcontentloaded', timeout: 300000 });
  await p.waitForFunction(() => window.ZF_MOD && ZF_MOD.ready === true, { timeout: 240000 });
  await sleep(1500);
  const fx = await p.evaluate(async (fix1) => {
    const A = window.ZF_MOD.api.API || window.ZF_API;
    window.__DBG = [];
    for (const fn of ['createNode', 'blockRelocateTo']) {
      const orig = A[fn];
      A[fn] = function () {
        window.__DBG.push([fn + ' CALL', JSON.stringify(Array.from(arguments)).slice(0, 120)]);
        return orig.apply(this, arguments).then(
          r => { window.__DBG.push([fn + ' OK', JSON.stringify(r).slice(0, 150)]); return r; },
          e => { window.__DBG.push([fn + ' ERR', (e && e.message) || String(e)]); throw e; });
      };
    }
    const m = await A.createModule('批135诊断夹具D-可删', 'dbg');
    const n1 = await A.createNode({ moduleId: m.id, title: '批135D诊断节点', number: 'D1' });
    const b1 = await A.createBlock(n1.id, { type: '我的理解', title: null, content: fix1 });
    return { mid: m.id, n1: n1.id, b1: b1.id || (b1.block && b1.block.id) };
  }, FIX1);
  console.log('FIXTURE', JSON.stringify(fx));
  await p.evaluate(() => window.ZF_MOD.api.refresh && window.ZF_MOD.api.refresh());
  await sleep(1000);
  await p.evaluate(id => window.ZF_MOD.api.openNode(id), fx.n1);
  await sleep(1500);
  const sel = await p.evaluate((a) => {
    const host = document.querySelector('#page-knowledge .block-content[data-block-id="' + a + '"]');
    if (!host) return 'NO_HOST';
    const walker = document.createTreeWalker(host, 4, null);
    let acc = 0, n, sp = null, ep = null;
    const total = (host.textContent || '').length;
    while ((n = walker.nextNode())) {
      const len = (n.nodeValue || '').length;
      if (!sp) sp = { node: n, offset: 0 };
      if (acc + len >= total) { ep = { node: n, offset: len }; break; }
      acc += len;
    }
    const r = document.createRange(); r.setStart(sp.node, sp.offset); r.setEnd(ep.node, ep.offset);
    const s2 = window.getSelection(); s2.removeAllRanges(); s2.addRange(r);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    return 'OK';
  }, fx.b1);
  console.log('SEL', sel);
  await sleep(800);
  await p.evaluate(() => { const x = document.querySelector('#zfB91SplitBtn'); if (x) x.click(); });
  await sleep(1200);
  const modal = await p.evaluate(() => !!document.querySelector('#zfB91Split'));
  console.log('MODAL', modal);
  await p.evaluate(() => { const c = document.querySelector('#zfB91Split [data-b91-act="split-confirm"]'); if (c) c.click(); });
  for (let i = 0; i < 14; i++) {
    await sleep(5000);
    const st = await p.evaluate(() => ({
      dbg: window.__DBG,
      toasts: Array.from(document.querySelectorAll('#toastContainer .toast')).map(t => t.textContent),
      modalOpen: !!document.querySelector('#zfB91Split:not([hidden])'),
      btn: (document.querySelector('#zfB91Split [data-b91-act="split-confirm"]') || {}).textContent || null
    }));
    console.log('T' + (i * 5 + 5), JSON.stringify(st));
    if (st.dbg.some(d => d[0] === 'blockRelocateTo OK' || d[0] === 'createNode ERR' || d[0] === 'blockRelocateTo ERR')) break;
  }
  await browser.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
