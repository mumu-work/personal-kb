/* 批次一三五（BUG-224 修复批 · 施工线1）：M6-F09 盲区面板补「转新节点」动作
   背景：项目页「待确认清单（盲区回写）」面板（mod-m6x）只有 确认归属 / 驳回 / 手动登记 三个动作，
        缺 M6-F09 要求的「转新节点」目标（缺陷表 BUG-224 / reczz28l0p2b1v1t）。
   方案（零新 SQL、不改 mod-m6x.js）：
     ① 两态各补一个「转新节点」按钮——本机态面板 #zfM6xBlindPanel（SQL #31 未执行降级）与
        库端面板 #zfM6xBlindPanelDb（批次114 接线，SQL #31 执行后激活），按钮注入到每条
        .zf-m6-item 的 .zf-m6-itemacts，沿用面板既有 zf-m6-btn 风格；
     ② 点击开 ZM.u.openModal 弹窗：所属模块 / 父节点（随模块联动）/ 节点标题（预填条目名）/
        正文（预填条目备注）；确认后走既有节点创建通路 fn_node_create（+fn_block_create 落正文），
        条目带来源项目时再走 fn_project_link_node（#17 既有，产库在线）回链来源项目；
     ③ 条目按既有 resolve 语义移出待处理：本机态写 localStorage resolved（经 ZF_M6X2.resolveBlindItem，
        并补记 nodeId 便于追溯）；库端态走 fn_project_blind_resolve 契约（p_action='assign'，
        p_note 记新节点标题与 id），批次114 的 RPC 探测接线不在本批返工；
     ④ 条目无来源项目时跳过回链并在 toast 如实说明；全程禁止直写表。
   依赖门面：window.ZF_M6X2（mod-m6x 暴露 readBlindItems/resolveBlindItem/_state.blind/scan）。
   探针：window.ZF_B224 = { version, inject, openTonode, _state }。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) return;
  if (window.ZF_B224) return;

  function q(sel, root) { return (root || document).querySelector(sel); }
  function qa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(v) {
    if (ZM.u && ZM.u.esc) return ZM.u.esc(v);
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function A() { return ZM.api && ZM.api.API; }
  function U() { return ZM.u || {}; }
  function toast(m) { try { ZM.api.toast(m); } catch (e) { console.error(e); } }
  function errText(e) {
    var b = (e && e.body) || {};
    var m = e && (e.userMessage || e.message || b.message || b.hint || b.details);
    m = String(m || '').trim();
    return m.length > 150 ? m.slice(0, 150) + '…' : (m || '未知原因');
  }
  function m6x() { return window.ZF_M6X2 || null; }

  var S = { wrapped: false, delegated: false, lastConvert: null };

  /* ---------- 条目数据（本机态 / 库端态） ---------- */
  function localItem(bid) {
    var m = m6x();
    if (!m || typeof m.readBlindItems !== 'function') return null;
    var its = m.readBlindItems() || [];
    for (var i = 0; i < its.length; i++) if (String(its[i].id) === String(bid)) return its[i];
    return null;
  }
  function dbItem(bid) {
    var m = m6x();
    var its = (m && m._state && m._state.blind && m._state.blind.items) || [];
    for (var i = 0; i < its.length; i++) if (String(its[i].id) === String(bid)) return its[i];
    return null;
  }

  /* ---------- ① 按钮注入（幂等，两态面板各自识别） ---------- */
  function ensureBtn(row, bid, mode) {
    if (row.querySelector('[data-zf-b224-act="tonode"]')) return;
    var acts = q('.zf-m6-itemacts', row);
    if (!acts) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'zf-m6-btn';
    btn.style.minHeight = '36px';
    btn.setAttribute('data-zf-b224-act', 'tonode');
    btn.setAttribute('data-bid', bid);
    btn.setAttribute('data-mode', mode);
    btn.textContent = '转新节点';
    btn.title = '一键把该条目转为新知识节点并回链来源项目';
    acts.appendChild(btn);
  }
  function inject() {
    /* 本机态：行内既有「确认归属」按钮（blind-resolve）带 data-bid */
    qa('#zfM6xBlindPanel .zf-m6-item').forEach(function (row) {
      var anchor = row.querySelector('[data-zf-m6x-act="blind-resolve"]');
      if (!anchor) return;
      ensureBtn(row, anchor.getAttribute('data-bid'), 'local');
    });
    /* 库端态：行内既有「确认归属」按钮（blind-assign-db）带 data-bid */
    qa('#zfM6xBlindPanelDb .zf-m6-item').forEach(function (row) {
      var anchor = row.querySelector('[data-zf-m6x-act="blind-assign-db"]');
      if (!anchor) return;
      ensureBtn(row, anchor.getAttribute('data-bid'), 'db');
    });
  }

  /* ---------- 模块 / 父节点选项（复用 mod-b76 验证过的 D 缓存口径） ---------- */
  function activeModules() {
    var D = (ZM.api && ZM.api.D) || {};
    return D.modulesActive || D.modules || [];
  }
  function activeNodes() { return ((ZM.api && ZM.api.D) || {}).active || []; }
  function moduleOptionsHtml(selectedId) {
    var out = [];
    activeModules().forEach(function (m) {
      out.push('<option value="' + esc(m.module_id) + '"' + (String(m.module_id) === String(selectedId) ? ' selected' : '') + '>' + esc(m.name) + '</option>');
    });
    if (!out.length) out.push('<option value="">（当前没有可用模块）</option>');
    return out.join('');
  }
  function parentOptionsHtml(moduleId) {
    var out = ['<option value="">（作为模块下的顶层节点）</option>'];
    activeNodes().forEach(function (n) {
      if (String(n.module_id) !== String(moduleId)) return;
      out.push('<option value="' + esc(n.id) + '">' + esc((n.number ? n.number + ' ' : '') + (n.title || '')) + '</option>');
    });
    return out.join('');
  }

  /* ---------- ② 转新节点弹窗 ---------- */
  var MODAL_ID = 'zfB224Modal';
  var REL_TYPES = ['上游依赖', '下游延伸', '对比辨析', '跨模块协同', '实战案例应用', '面试考察记录', '矛盾待裁决'];

  function openTonode(bid, mode) {
    var item = mode === 'db' ? dbItem(bid) : localItem(bid);
    if (!item) { toast('这条条目已不在待确认清单'); return; }
    var title = String(item.title || '').trim();
    var note = String(item.note || '');
    var pid = mode === 'db' ? (item.project_id || '') : (item.projectId || '');
    var pname = mode === 'db'
      ? (item.project_name_current || item.project_name || '')
      : (item.projectName || '');
    var firstMod = (activeModules()[0] || {}).module_id || '';
    var linkSec = pid
      ? '<div class="zf-b76-row"><label>回链来源项目</label><span style="font-size:12px">' + esc(pname || '（未命名项目）') + '</span></div>' +
        '<div class="zf-b76-row"><label>关联类型</label><select id="zfB224LType">' +
        REL_TYPES.map(function (t) { return '<option value="' + esc(t) + '"' + (t === '实战案例应用' ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select></div>' +
        '<div class="zf-b76-row"><label>关联说明（必填）</label><input id="zfB224LNote" type="text" maxlength="200" value="' + esc('盲区回写：条目「' + title + '」转新节点') + '" /></div>'
      : '<div class="zf-b76-row"><label>回链来源项目</label><span style="font-size:12px;color:var(--muted,#7b8781)">该条目无来源项目，只建节点、不回链</span></div>';
    var body = '' +
      '<div class="zf-b76-exit">' +
      '<div class="zf-b76-exit-h"><b>转为新知识节点</b>' +
      '<span>新建一个知识节点并把条目备注写进去；条目随后按「确认归属」语义移出待处理。</span></div>' +
      '<div class="zf-b76-row"><label>所属模块</label><select id="zfB224Mod">' + moduleOptionsHtml('') + '</select></div>' +
      '<div class="zf-b76-row"><label>父节点</label><select id="zfB224Parent">' + parentOptionsHtml(firstMod) + '</select></div>' +
      '<div class="zf-b76-row"><label>节点标题</label><input id="zfB224Title" type="text" maxlength="80" value="' + esc(title.slice(0, 80)) + '" /></div>' +
      '<div class="zf-b76-row"><label>节点正文</label><textarea id="zfB224Text" rows="3">' + esc(note) + '</textarea></div>' +
      linkSec +
      '<div class="zf-b76-actions"><button type="button" class="zf-m6-btn primary" data-zf-b224-act="confirm" data-bid="' + esc(bid) + '" data-mode="' + esc(mode) + '" style="min-height:36px">转为新节点</button></div>' +
      '</div>';
    U().openModal(MODAL_ID, '盲区条目转新节点', body);
  }

  function val(sel) { var el = q(sel); return el ? String(el.value == null ? '' : el.value) : ''; }

  /* 本机态 resolve：沿用 mod-m6x 既有语义（resolved=true），补记 nodeId 便于追溯 */
  function markLocalResolved(bid, nid) {
    var m = m6x();
    if (!m || typeof m.resolveBlindItem !== 'function' || !m.resolveBlindItem(bid)) {
      throw new Error('条目已不在本机待确认清单');
    }
    try {
      var its = m.readBlindItems() || [];
      its.forEach(function (it) { if (String(it.id) === String(bid)) it.nodeId = nid; });
      localStorage.setItem('zf_m6_blind_items', JSON.stringify(its));
    } catch (e) { /* 追溯字段写不进不阻塞主流程 */ }
  }

  function afterResolveRefresh(mode) {
    var m = m6x();
    if (!m) return;
    if (mode === 'db' && m._state && m._state.blind) m._state.blind.loaded = false;
    if (typeof m.scan === 'function') m.scan();
  }

  function doConvert(btn) {
    var bid = btn.getAttribute('data-bid');
    var mode = btn.getAttribute('data-mode') === 'db' ? 'db' : 'local';
    var moduleId = val('#zfB224Mod');
    var parentId = val('#zfB224Parent') || null;
    var title = val('#zfB224Title').trim();
    var text = val('#zfB224Text');
    var linkType = val('#zfB224LType');
    var linkNote = val('#zfB224LNote').trim();
    var item = mode === 'db' ? dbItem(bid) : localItem(bid);
    var pid = item ? (mode === 'db' ? (item.project_id || '') : (item.projectId || '')) : '';
    if (!item) { toast('这条条目已不在待确认清单'); U().close(MODAL_ID); return; }
    if (!moduleId) { toast('先选所属模块'); return; }
    if (!title) { toast('节点标题不能为空'); return; }
    if (pid && !linkNote) { toast('回链来源项目的关联说明必填'); return; }
    btn.disabled = true;
    var nid = null;
    A().createNode({ moduleId: moduleId, parentId: parentId, number: null, title: title, path: null, status: '未整理', mastery: '未学' })
      .then(function (node) {
        nid = (node && (node.id || node.node_id)) || '';
        if (!nid) throw new Error('新建节点没有返回节点标识');
        if (!String(text).trim()) return null;
        return A().createBlock(nid, { type: '原大纲', title: null, content: text, sensitive: false });
      })
      .then(function () {
        if (!pid) return null;
        return A().projectLinkNode(pid, nid, linkType || '实战案例应用', linkNote);
      })
      .then(function () {
        if (mode === 'db') {
          return A().blindResolve(bid, 'assign', '已转新节点：' + title + '（' + nid + '）');
        }
        markLocalResolved(bid, nid);
        return null;
      })
      .then(function () {
        S.lastConvert = { bid: bid, mode: mode, nodeId: nid, projectId: pid || null, at: new Date().toISOString() };
        U().close(MODAL_ID);
        toast('已转新节点「' + title + '」' + (pid ? '，已回链来源项目' : '（条目无来源项目，未回链）') + '，条目移出待处理');
        afterResolveRefresh(mode);
        return ZM.api.refresh().catch(function () { return null; });
      })
      .catch(function (e) {
        btn.disabled = false;
        toast('转新节点失败：' + errText(e));
      });
  }

  /* ---------- 事件委托（命名空间独立，不进 m6x 的 data-zf-m6x-act 链） ---------- */
  function bindDelegation() {
    if (S.delegated) return;
    S.delegated = true;
    document.addEventListener('click', function (ev) {
      var el = ev.target && ev.target.closest ? ev.target.closest('[data-zf-b224-act]') : null;
      if (!el) return;
      var act = el.getAttribute('data-zf-b224-act');
      if (act === 'tonode') { ev.preventDefault(); openTonode(el.getAttribute('data-bid'), el.getAttribute('data-mode')); return; }
      if (act === 'confirm') { ev.preventDefault(); doConvert(el); return; }
    });
    /* 父节点下拉随所属模块联动 */
    document.addEventListener('change', function (ev) {
      var el = ev.target;
      if (!el || el.id !== 'zfB224Mod') return;
      var psel = q('#zfB224Parent');
      if (psel) psel.innerHTML = parentOptionsHtml(el.value);
    });
  }

  /* m6x 每次 scan 可能整体重绘面板（innerHTML），包一层 scan 保证按钮即时回补；
     另有独立 observer 兜底库端异步重绘（blindDbLoad 之后的二次 scan 也会被包到）。 */
  function wrapScan() {
    if (S.wrapped) return;
    var m = m6x();
    if (!m || typeof m.scan !== 'function') return;
    S.wrapped = true;
    var orig = m.scan;
    m.scan = function () {
      var r = orig.apply(this, arguments);
      try { inject(); } catch (e) { console.error('[mod:b224]', e); }
      return r;
    };
  }

  /* 弹窗布局类沿用 mod-b76 的视觉规范；b76 样式缺席时自注一份等价最小集，保证本模块独立可用 */
  function ensureStyle() {
    var has = false;
    for (var i = 0; i < document.styleSheets.length; i++) {
      try {
        var rules = document.styleSheets[i].cssRules;
        for (var j = 0; j < rules.length; j++) {
          if (rules[j].selectorText && rules[j].selectorText.indexOf('.zf-b76-exit') === 0) { has = true; break; }
        }
      } catch (e) { /* 跨域样式表读不到规则，跳过 */ }
      if (has) break;
    }
    if (has) return;
    var st = document.createElement('style');
    st.id = 'zf-b224-style';
    st.textContent =
      '.zf-b76-exit{border:1px solid var(--line,#e5e7eb);border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:9px;background:var(--surface,#fff)}' +
      '.zf-b76-exit-h{display:flex;flex-direction:column;gap:2px}.zf-b76-exit-h span{font-size:12px;color:var(--muted,#7b8781)}' +
      '.zf-b76-row{display:flex;align-items:center;gap:8px}.zf-b76-row label{min-width:88px;font-size:12px;color:var(--text-2,#42524c)}' +
      '.zf-b76-row select,.zf-b76-row input,.zf-b76-row textarea{flex:1;padding:6px 8px;border:1px solid var(--line,#e5e7eb);border-radius:8px;font-size:13px}' +
      '.zf-b76-actions{display:flex;justify-content:flex-end;gap:8px}';
    document.head.appendChild(st);
  }

  var obs = null;
  function init() {
    ensureStyle();
    bindDelegation();
    wrapScan();
    if (!obs && window.MutationObserver) {
      var scheduled = false;
      obs = new MutationObserver(function () {
        if (scheduled) return;
        scheduled = true;
        setTimeout(function () { scheduled = false; wrapScan(); inject(); }, 150);
      });
      obs.observe(document.body, { childList: true, subtree: true });
    }
    inject();
  }

  window.ZF_B224 = {
    version: 'b224',
    inject: inject,
    openTonode: openTonode,
    _state: S
  };

  ZM.define('b224', { init: init });
})();
