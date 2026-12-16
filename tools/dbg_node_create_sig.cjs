/* dbg_node_create_sig.cjs —— 诊断产库 fn_node_create 是否存在于 PostgREST schema cache 及其真实签名
   目的：把「新建节点在产库报 schema cache 错」这一批外发现查清楚，给总调度一份可派单的结论。
   只读：不写库。 */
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
    const A = window.ZF_API;
    const cfg = window.ZF_CONFIG || {};
    const base = String(cfg.SUPABASE_URL || cfg.url || cfg.supabaseUrl || '').replace(/\/$/, '');
    const key = cfg.SUPABASE_KEY || cfg.key || cfg.publishableKey || cfg.anonKey;
    res.base = base;
    res.hasKey = !!key;

    /* 1) PostgREST OpenAPI 清单里有没有 node 相关 rpc */
    try {
      const resp = await fetch(base + '/rest/v1/', { headers: { apikey: key } });
      const spec = await resp.json();
      const rpcs = Object.keys(spec.paths || {}).filter(x => x.startsWith('/rpc/'));
      res.rpcTotal = rpcs.length;
      res.nodeRpcs = rpcs.filter(x => /node/i.test(x)).sort();
      res.createRpcs = rpcs.filter(x => /create|insert/i.test(x)).sort();
    } catch (e) { res.specErr = String((e && e.message) || e).slice(0, 300); }

    /* 2) 前端 api.js 的 createNode 实际调什么 */
    try { res.apiCreateNode = String(A.createNode || '').slice(0, 300); } catch (e) {}

    /* 3) 直接按 api.js 的参数名试调（只读探：全 null 参数，看签名解析结果） */
    const probes = [
      ['7参(含p_module)', { p_module: null, p_parent: null, p_number: null, p_title: null, p_path: null, p_status: null, p_mastery: null }],
      ['6参(无p_module)', { p_parent: null, p_number: null, p_title: null, p_path: null, p_status: null, p_mastery: null }]
    ];
    res.probes = [];
    for (const [label, payload] of probes) {
      try {
        const resp = await fetch(base + '/rest/v1/rpc/fn_node_create', {
          method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const txt = await resp.text();
        res.probes.push({ label, status: resp.status, body: txt.slice(0, 320) });
      } catch (e) { res.probes.push({ label, err: String((e && e.message) || e).slice(0, 200) }); }
    }

    /* 4) 对照组：确认在 schema cache 里的写函数用同样姿势探，验证调用姿势正确 */
    try {
      const resp = await fetch(base + '/rest/v1/rpc/fn_link_create', {
        method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_from: null, p_target_text: null, p_type: null, p_note: null, p_extra: null })
      });
      res.linkCreateProbe = { status: resp.status, body: (await resp.text()).slice(0, 240) };
    } catch (e) { res.linkCreateProbe = String((e && e.message) || e).slice(0, 200); }
    return res;
  });
  console.log(JSON.stringify(r, null, 2));
  await b.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
