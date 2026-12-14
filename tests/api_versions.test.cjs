#!/usr/bin/env node
/* tests/api_versions.test.cjs — BUG-241 快照窗口取数逻辑单测（零网络、零浏览器、只读）
 *
 * 被测对象：app/api.js 的 ZF_API.versions(moduleId, limit) 与 versionTombstones()（内部）。
 * 桩化 window / SB（SB.rpc 由用例接管），因此不需要登录、不连 Supabase，也不写任何库。
 *
 * 覆盖矩阵（旧函数 = ≤schema 4.24「先按 p_limit 取行再剔墓碑」；新函数 = SQL #43「先剔墓碑再 limit」）：
 *  1) 墓碑 4 + 旧函数  → 请求 p_limit=50+1+4，本地 slice 回满 50；
 *  2) 墓碑 0 + 旧函数  → 请求 p_limit=51，回满 50（BUG-239 行为不回归）；
 *  3) 墓碑 4 + 新函数  → 回 min(p_limit,active)，仍截成 50（放大不过冲）；
 *  4) retention 缺失（PGRST202）→ 退回 n+1 兜底、不抛错、条数不越过 n；
 *  5) 库内活跃数不足 n → 如实返回实际条数，不补齐、不伪造；
 *  6) 并发调用只探一次墓碑（in-flight 合并），且 p_module 原样透传；
 *  7) 保护范围：n 缺省/非法值仍按 50；n 上限 500 不被放大绕开。
 *
 * 用法：node tests/api_versions.test.cjs   （任一用例失败 → 非零退出）
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* API_SRC_PATH 可在本地回归时指向历史版本（如 git show 出的修复前 api.js）做红/绿对照 */
const API_SRC = process.env.API_SRC_PATH || path.join(__dirname, '..', 'app', 'api.js');

/* 加载 api.js 到隔离 vm：root(window) 与 SB 均为桩 */
function loadApi(opts) {
  const o = opts || {};
  const sandbox = {};
  sandbox.window = sandbox;
  sandbox.ZF_CONFIG = { SUPABASE_URL: 'https://stub.local', SUPABASE_KEY: 'stub-key' };
  sandbox.Event = function (t) { this.type = t; };
  sandbox.dispatchEvent = function () {};
  sandbox.SB = {
    session: { access_token: 'stub-token', expires_at: Date.now() + 3600 * 1000 },
    configure: function () {},
    signOut: function () {},
    refresh: function () { return Promise.resolve(true); },
    table: function () { return Promise.resolve([]); },
    rpc: o.rpc
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(API_SRC, 'utf8'), sandbox, { filename: 'app/api.js' });
  if (!sandbox.ZF_API) throw new Error('api.js 未暴露 window.ZF_API');
  return { api: sandbox.ZF_API, sandbox: sandbox };
}

/* 旧 fn_version_list 仿真：p_limit 取行、再剔窗内墓碑，且带 off-by-one（实测回 p_limit-1 行） */
function oldList(tombInWindow, activeTotal) {
  return function (fn, args) {
    if (fn === 'fn_version_retention_get') {
      return Promise.resolve({ keep: null, total: 279, active: 275, tombstoned: tombInWindow, milestones: 1 });
    }
    if (fn !== 'fn_version_list') return Promise.reject(new Error('unexpected fn ' + fn));
    const p = Number(args && args.p_limit) || 50;
    const raw = Math.max(p - 1, 0);                         /* off-by-one（BUG-239 实测口径） */
    const rows = Math.max(Math.min(raw - tombInWindow, activeTotal), 0);
    const items = [];
    for (let i = 0; i < rows; i++) items.push({ id: 'v' + i, created_at: '2026-12-14T00:00:00+00:00', kind: 'auto' });
    return Promise.resolve({ count: items.length, items: items, module: args && args.p_module || null });
  };
}

/* 新 fn_version_list 仿真（SQL #43）：先剔墓碑再 limit → 回 min(p_limit, active) */
function newList(respLimit, activeTotal) {
  return function (fn, args) {
    if (fn === 'fn_version_retention_get') {
      return Promise.resolve({ keep: null, total: 279, active: activeTotal, tombstoned: 4, milestones: 1 });
    }
    if (fn !== 'fn_version_list') return Promise.reject(new Error('unexpected fn ' + fn));
    let want = Math.min(Number(args && args.p_limit) || 50, activeTotal);
    if (respLimit != null) { /* 用于仿真「实现仍只回 p_limit-1」的过渡态 */ want = Math.min(want, respLimit); }
    const items = [];
    for (let i = 0; i < want; i++) items.push({ id: 'n' + i, created_at: '2026-12-14T00:00:00+00:00', kind: 'manual' });
    return Promise.resolve({ count: items.length, items: items, module: args && args.p_module || null });
  };
}

const cases = [];
function test(id, name, fn) { cases.push({ id: id, name: name, fn: fn }); }

test('B241-U1', '墓碑4 + 旧函数：p_limit=50+1+4、回满 50 条', async () => {
  const rec = [];
  const rpc = oldList(4, 275);
  const { api } = loadApi({ rpc: function (fn, args) { rec.push([fn, args]); return rpc(fn, args); } });
  const rows = await api.versions(null, 50);
  const listReq = rec.filter(r => r[0] === 'fn_version_list');
  return { pass: rows.length === 50 && listReq.length === 1 && listReq[0][1].p_limit === 55,
    detail: 'rows=' + rows.length + ' p_limit=' + (listReq[0] && listReq[0][1].p_limit) };
});

test('B241-U2', '墓碑0 + 旧函数：p_limit=51、回满 50 条（BUG-239 不回归）', async () => {
  const rec = [];
  const rpc = oldList(0, 60);
  const { api } = loadApi({ rpc: function (fn, args) { rec.push([fn, args]); return rpc(fn, args); } });
  const rows = await api.versions(null, 50);
  const p = rec.filter(r => r[0] === 'fn_version_list')[0][1].p_limit;
  return { pass: rows.length === 50 && p === 51, detail: 'rows=' + rows.length + ' p_limit=' + p };
});

test('B241-U3', '墓碑4 + 新函数：仍截成 50 条（放大不过冲）', async () => {
  const { api } = loadApi({ rpc: newList(null, 275) });
  const rows = await api.versions(null, 50);
  return { pass: rows.length === 50, detail: 'rows=' + rows.length };
});

test('B241-U4', 'retention 缺失（PGRST202）：退回 n+1、不抛错、不越过 n', async () => {
  const rec = [];
  const base = oldList(4, 275);
  const { api } = loadApi({
    rpc: function (fn, args) {
      rec.push([fn, args]);
      if (fn === 'fn_version_retention_get') {
        const e = new Error('Could not find the function public.fn_version_retention_get');
        e.status = 404; e.code = 'PGRST202'; e.body = { code: 'PGRST202' };
        return Promise.reject(e);
      }
      return base(fn, args);
    }
  });
  let rows;
  try { rows = await api.versions(null, 50); } catch (e) { return { pass: false, detail: '抛出异常：' + e.message }; }
  const p = rec.filter(r => r[0] === 'fn_version_list')[0][1].p_limit;
  return { pass: rows.length > 0 && rows.length <= 50 && p === 51, detail: 'rows=' + rows.length + ' p_limit=' + p };
});

test('B241-U5', '库内活跃数 < n：如实返回实际条数，不补齐', async () => {
  const { api } = loadApi({ rpc: newList(null, 7) });
  const rows = await api.versions(null, 50);
  return { pass: rows.length === 7, detail: 'rows=' + rows.length };
});

test('B241-U6', '并发调用只探一次墓碑；p_module 原样透传', async () => {
  let probes = 0;
  const modReq = [];
  const base = oldList(4, 275);
  const { api } = loadApi({
    rpc: function (fn, args) {
      if (fn === 'fn_version_retention_get') probes += 1;
      if (fn === 'fn_version_list') modReq.push(args && args.p_module);
      return base(fn, args);
    }
  });
  await Promise.all([api.versions('mod-1', 50), api.versions('mod-1', 50)]);
  return { pass: probes === 1 && modReq.length === 2 && modReq.every(m => m === 'mod-1'),
    detail: 'probes=' + probes + ' modules=' + JSON.stringify(modReq) };
});

test('B241-U7', 'n 缺省/非法值按 50；n 上限 500 不被放大绕开（仍 slice 到 500）', async () => {
  const def = loadApi({ rpc: newList(null, 900), api: null });
  const a = await def.api.versions(null, null);
  const b = await def.api.versions(null, 0);
  const big = loadApi({ rpc: newList(null, 900) });
  const c = await big.api.versions(null, 100000);
  return { pass: a.length === 50 && b.length === 50 && c.length === 500,
    detail: 'null=' + a.length + ' zero=' + b.length + ' 100000=' + c.length };
});

(async () => {
  let fails = 0;
  console.log('== BUG-241 api.versions 单测 ' + new Date().toISOString() + ' ==');
  for (const c of cases) {
    let r;
    try { r = await c.fn(); } catch (e) { r = { pass: false, detail: '异常：' + ((e && e.message) || e) }; }
    if (!r.pass) fails += 1;
    console.log((r.pass ? '[PASS] ' : '[FAIL] ') + c.id + ' ' + c.name + (r.pass ? '' : ' | ' + r.detail));
  }
  console.log('\n' + (fails === 0 ? 'API VERSIONS UNIT ALL PASS (' + cases.length + ' cases)'
    : 'API VERSIONS UNIT FAILS: ' + fails + '/' + cases.length));
  process.exit(fails ? 1 : 0);
})();
