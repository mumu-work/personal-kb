/* 知返 · M2 目录树 · 节点结构路径口径（批次三四四 / CP2 / M2-F03）
   ─────────────────────────────────────────────────────────────────────
   口径（批次二十四定下的单向规则，见 docs/DATA_DICTIONARY.md §7 nodes.path）：
     nodes.path 只承载「结构路径」（面包屑），格式 = 模块名 / 祖先「编号 标题」 / 自身「编号 标题」；
     用户手填的「位置说明」永远不进 path —— 它落该节点自己的「位置说明」区块（BUG-090 已解耦）。

   修复前的事实（批344 线上实测，2026-12-16）：
     · app.js 建节点固定传 path:null（BUG-090 把「位置说明」输入框与 path 解耦后，调用点显式写死 null）；
     · fn_node_create 收到 p_path=null 时服务端不派生 —— 实测新节点落库 path=null；
     · → M2-F03 验收标准「新建后父节点子节点数 +1、路径正确」中的「路径正确」不成立。

   本模块做前向修复（零 SQL、零 index.html 改动、app.js 只加一行注册）：
     包装 ZF_API.createNode —— 调用方没给 path 时，按「模块名 + 祖先链(parent_id) + 自身」派生 p_path 再落库；
     派生只认 parent_id 祖先链与节点自身的编号/标题，绝不取用户填的「位置说明」文本；
     祖先链在缓存里取不到（父节点未随本轮 loadAll 进来）时退化为「模块名 / 自身」，仍不掺任何用户文本。

   刻意不做（留给下一批，避免批量写库）：
     · 不调用 fn_nodes_rebuild_path 批量回填历史 null 行 —— 那是产库批量写，需另行授权；
     · 不改 app.js 既有面包屑渲染（对种子节点本就存在「模块名 + 完整 path」的重复展示，属既有观感问题）。
*/
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-m2] 加载器未就绪，M2 结构路径口径模块放弃初始化'); return; }
  var SEP = ' / ';

  /* ---------- 纯读工具 ---------- */

  function zfM2NodeById(D, id) {
    if (!id) return null;
    var ns = (D && D.nodes) || [];
    for (var i = 0; i < ns.length; i++) { if (String(ns[i].id) === String(id)) return ns[i]; }
    return null;
  }

  function zfM2ModuleName(D, moduleId) {
    var ms = (D && D.modules) || [];
    for (var i = 0; i < ms.length; i++) {
      if (String(ms[i].module_id) === String(moduleId)) return ms[i].name || '';
    }
    return '';
  }

  /* 结构标签：'编号 标题'（无编号则只有标题）——与线上既有 path 的书写格式一致 */
  function zfM2StructuralLabel(node) {
    if (!node) return '';
    var num = node.number ? String(node.number).trim() : '';
    var title = node.title ? String(node.title).trim() : '';
    if (num && title) return num + ' ' + title;
    return num || title;
  }

  /* 祖先链（自根到直接父级）——只认 parent_id，不解析 path 文本 */
  function zfM2AncestorChain(D, node) {
    var chain = [], cur = node, guard = 0;
    while (cur && cur.parent_id && guard++ < 64) {
      var p = zfM2NodeById(D, cur.parent_id);
      if (!p) break;
      chain.unshift(p);
      cur = p;
    }
    return chain;
  }

  /* 结构路径（唯一权威口径）：模块名 / 祖先链 / 自身 */
  function zfM2StructuralPath(D, node) {
    if (!node) return null;
    var parts = [];
    var mname = zfM2ModuleName(D, node.module_id);
    if (mname) parts.push(mname);
    var chain = zfM2AncestorChain(D, node);
    for (var i = 0; i < chain.length; i++) {
      var lb = zfM2StructuralLabel(chain[i]);
      if (lb) parts.push(lb);
    }
    var self = zfM2StructuralLabel(node);
    if (self) parts.push(self);
    return parts.length ? parts.join(SEP) : null;
  }

  /* 为「尚未落库」的节点派生结构路径：自身用传入的编号/标题代替，祖先链取缓存里的 parent_id 链 */
  function zfM2DeriveCreatePath(D, opts) {
    var o = opts || {};
    var parent = o.parentId ? zfM2NodeById(D, o.parentId) : null;
    var moduleId = o.moduleId || (parent && parent.module_id) || null;
    var pseudo = {
      module_id: moduleId,
      parent_id: parent ? parent.id : null,
      number: o.number || null,
      title: o.title || ''
    };
    return zfM2StructuralPath(D, pseudo);
  }

  /* ---------- 前向修复：createNode 补 p_path ---------- */

  function zfM2InstallCreateNodeWrapper() {
    var api = window.ZF_API;
    if (!api || typeof api.createNode !== 'function') return false;
    if (api.createNode.__zfM2) return true;
    var orig = api.createNode;
    function zfM2CreateNodeWithPath(o) {
      var opts = o || {};
      var send = {};
      for (var k in opts) { if (Object.prototype.hasOwnProperty.call(opts, k)) send[k] = opts[k]; }
      if (!send.path) {
        var D = (ZM.api && ZM.api.D) || null;
        var derived = null;
        try { derived = zfM2DeriveCreatePath(D, send); } catch (e) { derived = null; }
        if (derived) send.path = derived;
      }
      return orig.call(api, send);
    }
    zfM2CreateNodeWithPath.__zfM2 = true;
    zfM2CreateNodeWithPath.__zfM2Origin = orig;
    api.createNode = zfM2CreateNodeWithPath;
    return true;
  }

  /* ---------- 探针（供冒烟与线上自测取证） ---------- */

  function zfM2Probe() {
    var D = (ZM.api && ZM.api.D) || null;
    var api = window.ZF_API;
    var sample = null;
    var ns = (D && D.nodes) || [];
    for (var i = 0; i < ns.length; i++) {
      if (ns[i] && ns[i].parent_id) { sample = ns[i]; break; }
    }
    return {
      version: 'b344',
      wrapperInstalled: !!(api && api.createNode && api.createNode.__zfM2),
      moduleCount: ((D && D.modules) || []).length,
      nodeCount: ns.length,
      sampleNodeId: sample ? sample.id : null,
      sampleStructuralPath: sample ? zfM2StructuralPath(D, sample) : null,
      sampleStoredPath: sample ? (sample.path || null) : null
    };
  }

  window.ZF_M2 = {
    version: 'b344',
    structuralPath: function (node) { return zfM2StructuralPath((ZM.api && ZM.api.D) || null, node); },
    deriveCreatePath: function (opts) { return zfM2DeriveCreatePath((ZM.api && ZM.api.D) || null, opts); },
    probe: zfM2Probe
  };

  ZM.define('m2', {
    init: function () {
      var ok = zfM2InstallCreateNodeWrapper();
      if (!ok) console.error('[mod-m2] 未找到 ZF_API.createNode，结构路径派生未生效');
    }
  });
})();
