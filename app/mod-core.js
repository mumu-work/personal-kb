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
    /* 批246（BUG-245）：后开浮层永远压先开。冻结页 .modal-backdrop z:100 会整体压死基线
       z:80 的 U.openModal 抽屉——入口B 场景「编辑关联说明」弹窗开着时，二次确认弹窗的
       确认/取消全部被 z:100 遮罩拦截、点击永远到不了按钮（elementFromPoint 命中 backdrop）。
       开窗时按「在场可见浮层（.zfmod-backdrop/.modal-backdrop，[hidden] 排除）的 computed
       z-index 最大值 +1」内联提层；无更高层在场时不设内联（保持 CSS 基线 80：单抽屉、
       侧栏 z:60 压盖语义与 BUG-208 残留行为均零变化）。toast 容器 z:150 恒在顶，不参与。 */
    var zTop = 80;
    qa('.zfmod-backdrop, .modal-backdrop').forEach(function (el) {
      if (el === wrap || el.hidden) return;
      var z = parseInt(window.getComputedStyle(el).zIndex || '', 10);
      if (!isNaN(z) && z > zTop) zTop = z;
    });
    if (zTop > 80) wrap.style.zIndex = String(zTop + 1);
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

  /* ---------- 原生日期/时间选择器守卫（批次134 施工线1：BUG-221/BUG-215） ----------
     背景：Chromium 原生 picker 气泡内的鼠标点击在部分环境（含 QA 自动化链路）会穿透
     分发到气泡下方的页面元素；气泡溢出 .modal 边界时穿透点击命中 .modal-backdrop，
     触发「外侧点击关闭」，弹窗连同已填字段一并丢失（复现取证见批次134 交付评论）。
     机制：pointerdown 落在日期/时间输入框 → 挂起（picker 可能正在打开）；
     该输入框 input/change（真实选取或键盘分段录入）、Escape/Enter/Tab 键、
     或 pointerdown 落在弹窗内容区（.modal/.zfmod-modal 内）→ 解除。挂起期上限 5 分钟自然过期。
     挂起期间命中 backdrop 的点击由 U.pickerSuppressClick() 判定（只读）；
     遮罩/页面 pointerdown 在挂起中只置 releaseOnClick 标记，解除延后到本手势 click 派发
     完成之后（穿透点击即气泡关闭信号，避免后续真实 backdrop 点击被连吃）——
     BUG-234：真实鼠标慢按「按下→停→抬起」跨多个 JS 任务，批次134 的 pointerdown 后
     setTimeout(0) 会先于 click 触发、守卫提前失效穿透关窗，故改为 click 后解除。
     真实浏览器下 picker 内点击不分发到页面、选取触发 change 解除，正常外侧点击关闭不受影响。 */
  var PICKER = { armedAt: 0, releaseOnClick: false };
  var DATE_INPUT_SEL = 'input[type="date"],input[type="datetime-local"],input[type="month"],input[type="week"],input[type="time"]';
  function isDateInput(t) { return !!(t && t.matches && t.matches(DATE_INPUT_SEL)); }
  document.addEventListener('pointerdown', function (e) {
    var t = e.target;
    if (isDateInput(t)) { PICKER.armedAt = Date.now(); PICKER.releaseOnClick = false; return; }
    if (t && t.closest && t.closest('.modal, .zfmod-modal')) { PICKER.armedAt = 0; PICKER.releaseOnClick = false; return; }
    /* 落在遮罩/页面的点击且挂起中 = picker 穿透·关闭序列：本次手势全程保持挂起（同一次 click
       可能依次触发捕获/冒泡多个关闭监听，须全部看到挂起态），解除延后到 click 之后（BUG-234） */
    if (PICKER.armedAt) { PICKER.releaseOnClick = true; return; }
    PICKER.releaseOnClick = false;
  }, true);
  /* BUG-234：解除只在「挂起期外侧手势的 click 派发完成之后」进行——本监听内不同步解除，
     保证同一 click 上其余守卫咨询（b134x 捕获拦截、mod-project 站内判定）都仍看到挂起态；
     手势未产生 click（拖出窗口/取消）时标记残留，由下一次 pointerdown 各分支显式清理，
     5 分钟自然过期兜底（pickerArmed 口径不变）。 */
  document.addEventListener('click', function () {
    if (!PICKER.releaseOnClick) return;
    PICKER.releaseOnClick = false;
    setTimeout(function () { PICKER.armedAt = 0; }, 0);
  }, true);
  /* keydown 只在 Escape（放弃）/Enter（选定，随后 change 兜底）/Tab（移出关 picker）时解除；
     数字键录入由下方 input 事件解除——picker 打开期间的方向键导航不应误解除 */
  document.addEventListener('keydown', function (e) {
    if (e && (e.key === 'Escape' || e.key === 'Enter' || e.key === 'Tab')) PICKER.armedAt = 0;
  }, true);
  document.addEventListener('input', function (e) { if (isDateInput(e.target)) PICKER.armedAt = 0; }, true);
  document.addEventListener('change', function (e) { if (isDateInput(e.target)) PICKER.armedAt = 0; }, true);
  U.pickerArmed = function () { return PICKER.armedAt > 0 && (Date.now() - PICKER.armedAt) < 300000; };
  /* 外侧点击关闭判定专用：true = 本次点击视为 picker 气泡交互，调用方不得关弹窗。
     只读不解除——解除由上方 click 捕获监听的派发后 setTimeout 负责（同一事件多处咨询须一致，BUG-234） */
  U.pickerSuppressClick = function () { return U.pickerArmed(); };

  /* 批次138（BUG-235）：遮罩穿透拦截前移到 mod-core——批次134 把该监听放在 mod-b134x，
     而 b134x 位于 ZF_MOD_FILES 串行加载链队尾（QA 环境实测登录后约 72 秒才注册完成），
     注册窗口内 #relationModal / M7 zoIvModal* 等非 M6 弹窗在 picker 挂起期慢按遮罩仍失守
     （BUG-234 同类）。本监听只读 U.pickerSuppressClick()、不依赖任何其它模块，
     与注册顺序无关，并入 core 后随串行链首模块装载即生效，守护真空窗口收敛为
     「core 文件本身加载」这一跳。被守护对象（index.html 静态弹窗 / M7 动态弹窗 /
     U.openModal 抽屉）的关窗监听全部是元素级冒泡，document 捕获相位拦停天然先于它们
     触发，不受本监听注册时刻影响；mod-project 的 M6 两条站内 pickerSuppress 兜底不变。 */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.classList) return;
    if (!t.classList.contains('modal-backdrop') && !t.classList.contains('zfmod-backdrop')) return;
    /* picker 挂起期命中遮罩 = 穿透点击，拦停；解除由上方 click 捕获监听在派发完成后进行（BUG-234） */
    if (U.pickerSuppressClick()) {
      e.stopPropagation();
      e.preventDefault();
    }
  }, true);
  /* 探针：core 已安装遮罩拦截（b134x 据此转为纯探针上报；冒烟据此判定早期窗口守护就位） */
  U.pickerBackdropGuard = true;

  ZM.define('core', { init: function () {} });
})();
