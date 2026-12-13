/* 批次一三九 线上验证:BUG-226 深链直达 / BUG-227 失败空态无残留 / BUG-228 删除态横幅 / BUG-229 关联下拉滤已删
   真实站点+真实库,全程只读不造夹具 */
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const fs = require('fs');
const out = [];
const ok = (n, c, d) => { const l = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(l); console.log(l); };
const DELETED_NODE = '463f06a9-44bb-4059-83d9-a1d1f35f2969'; /* BUG-229 缺陷单实录:B82验证节点A 已删 */
(async () => {
  const auth = JSON.parse(fs.readFileSync('/tmp/b139_auth.json', 'utf8'));
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'] });
  const p = await browser.newPage();
  await p.setViewport({ width: 1440, height: 900 });
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror:' + e.message));
  await p.evaluateOnNewDocument((a) => {
    try { localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: a.access_token, refresh_token: a.refresh_token, expires_at: Date.now() + 86400000, user: a.user })); } catch (e) {} /* about:blank 无存储,忽略 */
  }, auth);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function go(hash) {
    await p.goto('https://mumu-work.github.io/personal-kb/' + hash, { waitUntil: 'domcontentloaded', timeout: 300000 });
    try { await p.waitForFunction(() => window.ZF_MOD && ZF_MOD.ready === true, { timeout: 240000 }); } catch (e) { out.push('WARN READY_TIMEOUT'); }
    await sleep(1500);
  }
  const waitFn = async (fn, ms) => { try { await p.waitForFunction(fn, { timeout: ms || 8000 }); return true; } catch (e) { return false; } };
  try {
    /* L1 门面 */
    await go('#/');
    await waitFn(() => !!window.ZF_B139, 20000);
    const f1 = await p.evaluate(() => window.ZF_B139 ? window.ZF_B139.version : null);
    ok('L1 ZF_B139 门面上线 version=b139', f1 === 'b139', String(f1));

    /* 取项目清单(只读) */
    const projs = await p.evaluate(async () => {
      const A = window.ZF_MOD.api.API || window.ZF_API;
      const r = await A.read('v_projects', 'select=id,name,archived_at,deleted_at');
      return (r && r.items) || r || [];
    });
    const alive = projs.find(x => !x.deleted_at && !x.archived_at);
    const arc = projs.find(x => x.archived_at && !x.deleted_at);
    const del = projs.find(x => x.deleted_at);
    console.log('  [info] projects total=' + projs.length + ' alive=' + (alive && alive.name) + ' arc=' + (arc && arc.name) + ' del=' + (del && del.name));
    if (!alive || !arc) { ok('L0 夹具前置:存活/归档项目各一', false, 'alive=' + !!alive + ' arc=' + !!arc); throw new Error('no fixture'); }

    /* L2 BUG-226 深链直达:整页载入 #project-detail/<id>(about:blank 隔断,同 URL 改 hash 不重载) */
    await p.goto('about:blank');
    await go('#project-detail/' + alive.id);
    const l2ok = await waitFn(() => {
      const pg = document.querySelector('#page-project-detail');
      const vis = pg && (pg.classList.contains('active') || (pg.style.display !== 'none' && pg.offsetParent !== null));
      return vis && location.hash.indexOf('project-detail') >= 0 && document.querySelector('#projectPageTitle') && document.querySelector('#projectPageTitle').textContent.trim().length > 0 && !document.querySelector('#page-project-detail .zf-m6-empty');
    }, 25000);
    const l2 = await p.evaluate(() => ({ hash: location.hash, title: (document.querySelector('#projectPageTitle') || {}).textContent || '' }));
    ok('L2 深链整页载入直达详情(hash 保持+标题正确)', l2ok && l2.title === alive.name, JSON.stringify(l2));

    /* L3 BUG-227 残留:先看归档项目(横幅就位),再开不存在项目 */
    await p.evaluate(id => window.ZF_M6.openDetail(id), arc.id);
    await waitFn(() => document.querySelector('#zfM6xArchiveBanner') || document.querySelector('#zfB139DeletedBanner'), 10000);
    await p.evaluate(() => window.ZF_M6.openDetail('00000000-0000-0000-0000-000000000000'));
    await waitFn(() => document.querySelector('#page-project-detail .zf-m6-empty'), 10000);
    await sleep(500);
    const l3 = await p.evaluate(() => ({
      empty: (document.querySelector('#page-project-detail .zf-m6-empty strong') || {}).textContent || '',
      title: (document.querySelector('#projectPageTitle') || {}).textContent || '',
      actions: (document.querySelector('#page-project-detail .page-actions') || { innerHTML: 'NO_SEL' }).innerHTML,
      banner: !!(document.querySelector('#zfM6xArchiveBanner') || document.querySelector('#zfB139DeletedBanner'))
    }));
    ok('L3 失败空态无残留(标题复位+动作区空+零横幅)', l3.empty.indexOf('不存在') >= 0 && l3.title === '项目档案' && l3.actions === '' && !l3.banner, JSON.stringify(l3));

    /* L4 BUG-228 删除态横幅(双侧不变量:归档未删项目保留归档口径) */
    if (del) {
      await p.evaluate(id => window.ZF_M6.openDetail(id), del.id);
      await waitFn(() => document.querySelector('#zfM6xArchiveBanner, #zfB139DeletedBanner, #page-project-detail .zf-m6-empty'), 10000);
      await sleep(400);
      const l4 = await p.evaluate(() => { const b = document.querySelector('#zfM6xArchiveBanner, #zfB139DeletedBanner'); return b ? b.textContent : (document.querySelector('#page-project-detail .zf-m6-empty') ? 'EMPTY_STATE' : 'NO_BANNER'); });
      ok('L4 已删除项目横幅=删除态口径(含 已删除/失效,不含 归档不失效)', l4 !== 'EMPTY_STATE' && l4 !== 'NO_BANNER' && l4.indexOf('已删除') >= 0 && l4.indexOf('失效') >= 0 && l4.indexOf('归档不失效') < 0, l4.slice(0, 200));
    } else { out.push('SKIP L4 产库 v_projects 无已删除行,删除态横幅线上无法取样'); console.log('SKIP L4 no deleted project'); }
    await p.evaluate(id => window.ZF_M6.openDetail(id), arc.id);
    await p.waitForFunction((nm) => { const t = document.querySelector('#projectPageTitle'); return t && t.textContent === nm; }, { timeout: 15000 }, arc.name).catch(() => {});
    await waitFn(() => document.querySelector('#zfM6xArchiveBanner, #zfB139DeletedBanner'), 10000);
    await sleep(600);
    const l4b = await p.evaluate(() => { const b = document.querySelector('#zfM6xArchiveBanner, #zfB139DeletedBanner'); const t = (document.querySelector('#projectPageTitle') || {}).textContent || ''; return { banner: b ? b.textContent : 'NO_BANNER', title: t }; });
    ok('L4b 未删除归档项目保留「归档不失效」口径', l4b.title === arc.name && l4b.banner.indexOf('归档不失效') >= 0 && l4b.banner.indexOf('已删除') < 0, JSON.stringify(l4b).slice(0, 300));

    /* L5 BUG-229 关联弹窗下拉只含存活节点 */
    await p.evaluate(id => window.ZF_M6.openDetail(id), alive.id);
    await waitFn(() => document.querySelector('[data-zf-m6-act="link-node-new"]'), 10000);
    await p.evaluate(() => { const b = document.querySelector('[data-zf-m6-act="link-node-new"]'); b.scrollIntoView(); b.click(); });
    await waitFn(() => { const s = document.querySelector('#zfM6LNode'); return s && s.options.length > 0; }, 15000);
    await sleep(1200); /* 等 b139 异步过滤落地 */
    const l5 = await p.evaluate(async (deadId) => {
      const s = document.querySelector('#zfM6LNode');
      const opts = Array.from(s.options).map(o => ({ v: o.value, t: o.textContent }));
      const A = window.ZF_MOD.api.API || window.ZF_API;
      const r = await A.nodes(); const nodes = (r && r.items) || r || [];
      const dead = new Set(nodes.filter(n => n.deleted_at).map(n => n.id));
      return { count: opts.length, hasDead: opts.filter(o => dead.has(o.v)).map(o => o.t), hasB82: opts.some(o => o.v === deadId), aliveTotal: nodes.filter(n => !n.deleted_at).length, allTotal: nodes.length };
    }, DELETED_NODE);
    ok('L5 关联下拉零已删节点(不含 B82验证节点A)', l5.count > 0 && l5.hasDead.length === 0 && !l5.hasB82, JSON.stringify(l5));
    console.log('  [info] dropdown options=' + l5.count + ' aliveTotal=' + l5.aliveTotal + ' allTotal=' + l5.allTotal);

    /* L6 探针 */
    const l6 = await p.evaluate(() => { const x = window.ZF_B139.probe(); return { fired: x.takeover.fired, reason: x.takeover.lastReason, cleared: x.cleared, banner: x.banner, dd: x.dropdown }; });
    ok('L6 ZF_B139.probe 四区(takeover 已触发/cleared/banner/dropdown)', l6.fired >= 1 && l6.cleared >= 1 && (l6.banner.patched >= 1 || l6.banner.injected >= 1) && l6.dd.filtered >= 1, JSON.stringify(l6));

    ok('L7 零 JS 异常', errs.length === 0, errs.join(' | '));
  } catch (e) { ok('FATAL', false, e.message); }
  await browser.close();
  const fails = out.filter(l => l.indexOf('FAIL') === 0).length;
  console.log(fails === 0 ? 'LIVE_SMOKE_PASS' : 'LIVE_SMOKE_FAIL(' + fails + ')');
  process.exit(fails === 0 ? 0 : 1);
})();
