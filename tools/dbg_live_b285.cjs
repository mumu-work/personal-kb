/* dbg_live_b285.cjs —— 诊断产库 RPC 可用面（OpenAPI 清单 + 写函数探）+ 造夹具用
   目的：查清 fn_node_create 为何 "schema cache" 报错，并确认 fn_link_create / fn_relation_create 可用。 */
'use strict';
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const BASE = 'https://mumu-work.github.io/personal-kb/';
const EMAIL = '2033855837@qq.com', PASSWORD = 'mm2022';
const CHROME = '/usr/bin/chromium-browser';
function wait(ms) { return new Promise(r => setTimeout(r, ms)); }
(async () => {
  const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'], protocolTimeout: 900000 });
  const p = await b.newPage();
  const wf = async (fn, ms) => { try { await p.waitForFunction(fn, { timeout: ms, polling: 300 }); return true; } catch (e) { return false; } };
  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 300000 });
  await wf(() => !!(window.ZF_API && document.querySelector('#lockEmailInput')), 240000);
  await p.type('#lockEmailInput', EMAIL); await p.type('#lockPasswordInput', PASSWORD);
  await p.click('#unlockBtn');
  await wf(() => !document.body.classList.contains('zf-locked'), 600000);
  await wf(() => !!(window.ZF_MOD && window.ZF_MOD.ready === true), 240000);
  await wait(3000);

  const r = await p.evaluate(async () => {
    const res = {};
    const A = window.ZF_API, D = window.ZF_MOD.api.D;
    const cfg = (window.ZF_CONFIG || {});
    const base = String(cfg.url || cfg.supabaseUrl || '').replace(/\/$/, '');
    res.base = base;

    /* 1) 拉 PostgREST OpenAPI 清单：看 fn_* 的真实签名 */
    try {
      const resp = await fetch(base + '/rest/v1/', { headers: { apikey: cfg.key || cfg.publishableKey || cfg.anonKey } });
      res.specStatus = resp.status;
      const spec = await resp.json();
      const paths = Object.keys(spec.paths || {});
      res.rpcCount = paths.filter(p => p.startsWith('/rpc/')).length;
      res.fnNodeCreate = paths.filter(p => /node_create/.test(p));
      res.fnLink = paths.filter(p => /link/.test(p));
      res.fnRelation = paths.filter(p => /relation/.test(p));
    } catch (e) { res.specErr = String(e && e.message || e).slice(0, 200); }

    /* 2) 当前库内待连接现状 */
    try { const ls = await A.links(); res.links = (ls || []).map(l => ({ id: l.id, t: l.target_text, from: l.from_node, type: l.type })); }
    catch (e) { res.linksErr = String(e && e.message || e).slice(0, 200); }

    /* 3) 写函数探：fn_link_create / fn_relation_create 是否可用 */
    const mod = (D.modules || [])[0], src = (D.active || [])[0];
    try { const x = await A.linkCreate({ from: src.id, targetText: 'B285诊断待连接', type: '下游延伸', note: 'B285 dbg' }); res.linkCreate = 'OK ' + JSON.stringify(x).slice(0, 200); res.linkCreated = x; }
    catch (e) { res.linkCreate = 'ERR ' + String(e && e.message || e).slice(0, 220); }
    return res;
  });
  console.log(JSON.stringify(r, null, 2));

  /* 4) 若 linkCreate 成功，立刻清掉 */
  if (r.linkCreated) {
    const c = await p.evaluate(async () => {
      const A = window.ZF_API;
      try { const x = await A.linkDelete({ from: null, targetText: 'B285诊断待连接', type: '下游延伸' }); return 'OK ' + JSON.stringify(x).slice(0,150); }
      catch (e) { return 'ERR ' + String(e && e.message || e).slice(0, 200); }
    });
    console.log('cleanup link:', c);
  }
  await b.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
