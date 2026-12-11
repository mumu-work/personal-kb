/* 知返 · 模块公共层（批次四十二）
   只放跨模块复用的小工具与浮层骨架；业务逻辑一律留在各自 mod-itXX.js。
   依赖：window.ZF_MOD（app.js 尾部的加载器先于本文件加载）。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-core] 加载器未就绪，模块公共层放弃初始化'); return; }

  var U = ZM.u = {};
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  U.q = q;
  U.qa = qa;

  U.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  /* 样式只注入一次；id 固定，重复渲染不叠加 */
  U.style = function (id, css) {
    if (document.getElementById(id)) return;
    var el = document.createElement('style');
    el.id = id;
    el.textContent = css;
    (document.head || document.documentElement).appendChild(el);
  };

  U.localGet = function (k, dft) {
    try {
      var v = localStorage.getItem('zfmod.' + k);
      return v == null ? dft : JSON.parse(v);
    } catch (e) { return dft; }
  };
  U.localSet = function (k, v) {
    try { localStorage.setItem('zfmod.' + k, JSON.stringify(v)); } catch (e) {}
  };

  /* ---------- 数据读数（只读 ZF_MOD.api.D，同一份引用、永远是最新一轮 loadAll 的结果） ---------- */
  U.nodeOf = function (id) { return ZM.api.nodeById(id) || null; };
  U.label = function (id) {
    var n = U.nodeOf(id);
    return n ? ((n.number ? n.number + ' ' : '') + (n.title || '')) : String(id || '').slice(0, 8);
  };
  U.blocks = function (nodeId) { return ZM.api.blocksOf(nodeId) || []; };
  U.blockById = function (nodeId, bid) {
    var list = U.blocks(nodeId);
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(bid)) return list[i];
    return null;
  };
  /* 当前节点的一跳关系：dir=out（我指向别人）/ in（别人指向我） */
  U.hops = function (nodeId, depth) {
    depth = depth || 1;
    var rels = (ZM.api.D.relations || []);
    var seen = {}; seen[nodeId] = 0;
    var out = [];
    var frontier = [nodeId];
    for (var d = 1; d <= depth; d++) {
      var next = [];
      for (var i = 0; i < rels.length; i++) {
        var r = rels[i];
        var a = r.from_node, b = r.to_node;
        var from = null, to = null;
        if (frontier.indexOf(a) >= 0) { from = a; to = b; }
        else if (frontier.indexOf(b) >= 0) { from = b; to = a; }
        if (!from || !to) continue;
        if (seen[to] != null && seen[to] < d) continue;
        if (seen[to] == null) { seen[to] = d; next.push(to); out.push({ dir: 'edge', node: to, via: from, type: r.type, note: r.note || '', depth: d, rel: r }); }
      }
      frontier = next;
    }
    return out;
  };

  /* HTML → 纯文本（用于正文命中扫描，不做渲染） */
  U.textOf = function (html) {
    if (html == null) return '';
    var tmp = document.createElement('div');
    tmp.innerHTML = String(html);
    return (tmp.textContent || '').replace(/\s+/g, ' ');
  };

  /* ---------- 统一浮层：右侧抽屉 + 可点遮罩关闭；不常驻、不挡正文 ---------- */
  U.style('zfmod-base-style',
    '.zfmod-backdrop{position:fixed;inset:0;z-index:80;background:rgba(15,23,42,.34);display:flex;justify-content:flex-end}' +
    '.zfmod-modal{background:var(--surface,#fff);width:min(560px,100%);height:100%;overflow:auto;box-shadow:-12px 0 40px rgba(15,23,42,.18);display:flex;flex-direction:column;animation:zfmod-in .18s ease-out}' +
    '@keyframes zfmod-in{from{transform:translateX(24px);opacity:.6}to{transform:none;opacity:1}}' +
    '.zfmod-head{position:sticky;top:0;background:var(--surface,#fff);display:flex;align-items:center;gap:10px;padding:14px 18px;border-bottom:1px solid var(--line,#e5e7eb);z-index:1}' +
    '.zfmod-head h2{margin:0;font-size:16px;font-weight:600;flex:1;color:var(--text,#111827)}' +
    '.zfmod-x{border:0;background:transparent;font-size:20px;line-height:1;cursor:pointer;color:var(--text-3,#6b7280);padding:2px 6px;border-radius:6px}' +
    '.zfmod-x:hover{background:var(--surface-2,#f3f4f6)}' +
    '.zfmod-body{padding:16px 18px 22px;display:flex;flex-direction:column;gap:12px}' +
    '.zfmod-note{font-size:12px;color:var(--text-3,#6b7280);line-height:1.6}' +
    '.zfmod-btn{border:1px solid var(--line,#e5e7eb);background:var(--surface,#fff);border-radius:8px;padding:6px 10px;font-size:12px;cursor:pointer;color:var(--text,#111827);white-space:nowrap}' +
    '.zfmod-btn:hover{background:var(--surface-2,#f3f4f6)}' +
    '.zfmod-btn.primary{background:var(--green,#15803d);border-color:var(--green,#15803d);color:#fff}' +
    '.zfmod-btn.primary:hover{filter:brightness(1.05)}' +
    '.zfmod-empty{border:1px dashed var(--line,#e5e7eb);border-radius:10px;padding:18px;text-align:center;font-size:13px;color:var(--text-3,#6b7280)}' +
    '@media(max-width:640px){.zfmod-modal{width:100%;height:auto;max-height:86vh;align-self:flex-end;border-radius:14px 14px 0 0;box-shadow:0 -8px 30px rgba(15,23,42,.18)}}' +
    '@media(max-width:640px){.zfmod-backdrop{align-items:flex-end}}');

  U.closeAll = function () { qa('.zfmod-backdrop').forEach(function (el) { if (el.parentNode) el.parentNode.removeChild(el); }); };
  U.close = function (id) { var el = document.getElementById(id); if (el && el.parentNode) el.parentNode.removeChild(el); };
  U.isOpen = function (id) { return !!document.getElementById(id); };

  U.openModal = function (id, title, bodyHtml, opts) {
    opts = opts || {};
    U.close(id);
    var wrap = document.createElement('div');
    wrap.className = 'zfmod-backdrop';
    wrap.id = id;
    wrap.innerHTML = '<div class="zfmod-modal" role="dialog" aria-modal="true" aria-labelledby="' + U.esc(id) + '-t">' +
      '<div class="zfmod-head"><h2 id="' + U.esc(id) + '-t">' + U.esc(title) + '</h2>' +
      '<button type="button" class="zfmod-x" aria-label="关闭">×</button></div>' +
      '<div class="zfmod-body">' + (bodyHtml || '') + '</div></div>';
    document.body.appendChild(wrap);
    wrap.addEventListener('click', function (e) { if (e.target === wrap) U.close(id); });
    var x = q('.zfmod-x', wrap);
    if (x) x.addEventListener('click', function () { U.close(id); });
    if (!U._escBound) {
      U._escBound = true;
      document.addEventListener('keydown', function (e) { if (e && e.key === 'Escape') U.closeAll(); }, true);
    }
    return wrap;
  };

  /* 委派点击：模块自有元素一律带 data-<ns>-act，不进 app.js 的 DELEGATED 表 */
  U.onAct = function (ns, fn) {
    document.addEventListener('click', function (e) {
      var t = e.target;
      var el = t && t.closest ? t.closest('[data-' + ns + '-act]') : null;
      if (!el) return;
      if (document.body && document.body.classList.contains('zf-locked')) return;
      var act = el.getAttribute('data-' + ns + '-act');
      try { fn(act, el, e); } catch (err) { console.error('[mod:' + ns + ']', err); }
    }, true);
  };

  /* 扩展视图（SQL #19）：v_block_ext / v_node_ext 只放新增字段，按 id 合并；缺失即优雅降级 */
  var EXT = { ready: false, missing: false, block: {}, node: {}, busy: null };
  U.ext = function () { return EXT; };
  U.extLoad = function (force) {
    if (EXT.busy) return EXT.busy;
    if (EXT.ready && !force) return Promise.resolve(EXT);
    function one(view, bucket) {
      return ZM.api.API.read(view).then(function (r) {
        var rows = Array.isArray(r) ? r : ((ZM.api.API.list && ZM.api.API.list(r)) || []);
        for (var i = 0; i < rows.length; i++) if (rows[i] && rows[i].id) bucket[rows[i].id] = rows[i];
      }).catch(function () { EXT.missing = true; });
    }
    EXT.busy = Promise.all([one('v_block_ext', EXT.block), one('v_node_ext', EXT.node)])
      .then(function () { EXT.ready = true; EXT.busy = null; return EXT; });
    return EXT.busy;
  };

  /* 页面可见性：冻结页用 .page / [data-route] 切换，模块只在对应页可见时渲染 */
  U.activeRoute = function () {
    var cur = q('.page.active') || q('.page:not([hidden])');
    return cur ? cur.id : '';
  };
  U.pageShown = function (sel) {
    var el = q(sel);
    if (!el) return false;
    if (el.hidden) return false;
    var st = window.getComputedStyle ? window.getComputedStyle(el) : null;
    return !st || (st.display !== 'none' && st.visibility !== 'hidden');
  };

  ZM.define('core', { init: function () {} });
})();
