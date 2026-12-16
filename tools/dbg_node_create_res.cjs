/* dbg_node_create_res.cjs —— 产库 fn_node_create 可用性零残留判定
   背景：早前探针用 mod.id（模块对象无 id 字段，只有 module_id）传 moduleId，导致 p_module=undefined
   被 JSON 丢弃 → PostgREST 按 6 参签名找不到函数 → 误报「fn_node_create 不可调用」。
   本脚本用「必然失败的入参」验证函数**是否被解析并执行**，避免造出残留节点。
   只读为主：期望两次探针都因校验/外键报错而不落库。 */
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
    const mod = (D.modules || [])[0];
    res.moduleKeys = mod ? Object.keys(mod).slice(0, 20) : null;
    res.moduleId = mod ? (mod.module_id || null) : null;
    res.nodesBefore = (D.nodes || []).length;

    /* 探1：模块 id 指向不存在的 uuid —— 若函数被解析并执行，应报外键/模块不存在，而不是 PGRST202/42501 */
    try {
      const x = await A.createNode({
        moduleId: '00000000-0000-0000-0000-000000000000',
        parentId: null, number: null, title: 'B285签名探针-应不落库', path: null,
        status: '未整理', mastery: '未学'
      });
      res.probe1 = { outcome: 'RETURNED', value: JSON.stringify(x).slice(0, 260) };
      res.probe1NodeId = x && (x.id || x.node_id);
    } catch (e) {
      res.probe1 = { outcome: 'ERROR', msg: String((e && e.message) || e).slice(0, 320), code: e && e.code };
    }

    /* 探2：真实模块 id + 空标题 —— 若函数被解析并执行，应报标题必填，而不是 PGRST202/42501 */
    try {
      const x = await A.createNode({
        moduleId: res.moduleId, parentId: null, number: null, title: '', path: null,
        status: '未整理', mastery: '未学'
      });
      res.probe2 = { outcome: 'RETURNED', value: JSON.stringify(x).slice(0, 260) };
      res.probe2NodeId = x && (x.id || x.node_id);
    } catch (e) {
      res.probe2 = { outcome: 'ERROR', msg: String((e && e.message) || e).slice(0, 320), code: e && e.code };
    }

    /* 残留核对：探1/探2 若真的落库（RETURNED），立刻软删 */
    const D2 = window.ZF_MOD.api.D;
    const ids = [res.probe1NodeId, res.probe2NodeId].filter(Boolean);
    res.trashed = [];
    for (const nid of ids) {
      try { await A.trashNode(nid); res.trashed.push(nid); } catch (e) { res.trashed.push(nid + ':ERR ' + String((e && e.message) || e).slice(0, 120)); }
    }
    return res;
  });
  console.log(JSON.stringify(r, null, 2));

  /* 落库核对：探针标题的节点是否进了库（active 或回收站） */
  const residue = await p.evaluate(async () => {
    const A = window.ZF_API, D = window.ZF_MOD.api.D;
    const hit = (D.nodes || []).filter(n => String(n.title || '').indexOf('B285签名探针') === 0)
      .map(n => ({ id: n.id, title: n.title, deleted: !!n.deleted_at }));
    let trash = [];
    try { trash = (await A.trashNodes()).map(n => ({ id: n.id, title: n.title })); } catch (e) {}
    return { hit, trashTitles: trash.map(t => t.title).filter(x => String(x || '').indexOf('B285') === 0) };
  });
  console.log('RESIDUE:', JSON.stringify(residue));
  await b.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
