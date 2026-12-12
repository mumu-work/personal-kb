/* 批次六十四 · mod-it19（批次60 新发现#4）：待连接「删除」入口
   配套 SQL #24 fn_link_delete（三元组定位，与 fn_link_create 幂等键同口径）。
   降级：SQL #24 未执行时（PGRST202/404）提示「删除功能未就绪」，不报错不残留；
   执行后无需改前端——渲染钩子里的轻量探测自动恢复可用（与 #22/#23 同模式）。
   零表直写：删除只走 RPC；UI 每行注入「删除」，二次确认后执行。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) return;

  var state = { ready: null, probing: false, bound: false };
  var PANEL_SEL = '#page-relations [data-tab-panel-id="pending"]';

  function A() { return ZM.api || {}; }
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(m) { var a = A(); if (a.toast) a.toast(m); }
  function isMissingFn(e) { return !!(e && (e.code === 'PGRST202' || e.status === 404)); }

  function ensureStyle() {
    if (q('#zf19Style')) return;
    var st = document.createElement('style');
    st.id = 'zf19Style';
    st.textContent =
      '.zf19-del{color:var(--red,#b42318)}' +
      '.zf19-off{opacity:.55}' +
      '.zf19-hint{margin:6px 0 0;font-size:12px;color:var(--muted,#667085)}' +
      '.zf19-modal-actions{display:flex;gap:10px;justify-content:flex-end;margin-top:14px}' +
      '.zf19-modal-actions button{padding:7px 14px;border-radius:8px;border:1px solid var(--line,#e4e7ec);background:#fff;cursor:pointer;font-size:13px}' +
      '.zf19-modal-actions .zf19-danger{background:var(--red,#b42318);border-color:var(--red,#b42318);color:#fff}';
    document.head.appendChild(st);
  }

  /* 轻量探测：p_from=null 命中函数内参数校验（报「来源节点不能为空」= 函数存在）；
     PGRST202/404 = 函数不存在（SQL #24 未执行）。只读无副作用。 */
  function probe() {
    if (state.probing) return Promise.resolve(state.ready);
    state.probing = true;
    return A().API.linkDelete({ from: null, targetText: '', type: '' })
      .then(function () { state.ready = true; })
      .catch(function (e) { state.ready = !isMissingFn(e); })
      .then(function () {
        state.probing = false;
        paintAffordance();
        return state.ready;
      });
  }

  function panel() { return q(PANEL_SEL); }

  /* 每行注入「删除」（二次确认）；行由 app.js 每次渲染重克隆，故每次渲染重注入 */
  function inject() {
    var pp = panel();
    if (!pp) return;
    var D = A().D || {};
    var links = D.links || [];
    qa('.full-list-item', pp).forEach(function (row, i) {
      if (q('[data-zo-link-delete]', row)) return;
      if (!links[i]) return;
      var btns = qa('.btn', row);
      var anchor = btns[1] || btns[0];
      if (!anchor || !anchor.parentNode) return;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn zf19-del' + (state.ready === false ? ' zf19-off' : '');
      b.textContent = '删除';
      b.dataset.zoLinkDelete = String(i);
      if (state.ready === false) b.title = '删除功能未就绪（数据层 SQL #24 未执行）';
      anchor.parentNode.insertBefore(b, anchor.nextSibling);
    });
    paintHint();
  }

  function paintHint() {
    var pp = panel();
    if (!pp) return;
    var old = q('.zf19-hint', pp);
    if (state.ready === false) {
      if (!old) {
        old = document.createElement('p');
        old.className = 'zf19-hint';
        var host = q('.full-list', pp) || pp;
        host.insertBefore(old, host.firstChild);
      }
      old.textContent = '删除功能未就绪（数据层 SQL #24 未执行），待连接暂不能删除';
    } else if (old) {
      old.parentNode.removeChild(old);
    }
  }

  function paintAffordance() {
    var pp = panel();
    if (!pp) return;
    qa('[data-zo-link-delete]', pp).forEach(function (b) {
      if (state.ready === false) {
        b.classList.add('zf19-off');
        b.title = '删除功能未就绪（数据层 SQL #24 未执行）';
      } else {
        b.classList.remove('zf19-off');
        b.removeAttribute('title');
      }
    });
    paintHint();
  }

  function confirmDelete(l, idx) {
    var u = ZM.u || {};   /* mod-core 公共层：openModal(id,title,html)/close(id)；冻结页 window.ZF_UI.openModal(id) 只开既有弹层、无返回，不能用 */
    if (!u.openModal) { toast('弹窗组件未就绪'); return; }
    var wrap = u.openModal('zf19DelModal', '删除待连接',
      '<p style="margin:0;font-size:13px;line-height:1.7">确定删除待连接「<strong>' + esc(l.target_text) + '</strong>」（' + esc(l.type || '上游依赖') + '）吗？</p>' +
      '<p class="zf19-hint" style="color:var(--red,#b42318)">删除后不可恢复；只删这条待连接，不影响任何节点与已建关联。</p>' +
      '<div class="zf19-modal-actions">' +
      '<button type="button" data-zf19-del="no">取消</button>' +
      '<button type="button" class="zf19-danger" data-zf19-del="yes">删除</button></div>');
    wrap.addEventListener('click', function (e) {
      var b = e.target.closest('[data-zf19-del]');
      if (!b) return;
      if (b.getAttribute('data-zf19-del') === 'no') { u.close('zf19DelModal'); return; }
      b.disabled = true; b.textContent = '删除中…';
      doDelete(l).then(function () {
        u.close('zf19DelModal');
        var a = A();
        if (a.refresh) a.refresh();
      });
    });
  }

  function doDelete(l) {
    return A().API.linkDelete({ from: l.from_node, targetText: l.target_text, type: l.type || '上游依赖' })
      .then(function (r) {
        r = (r && r.data !== undefined && typeof r.data === 'object') ? r.data : r;
        if (r && r.missing) { toast('该待连接已不存在（可能刚被处理）'); return; }
        state.ready = true;
        toast('已删除待连接「' + (l.target_text || '') + '」');
      })
      .catch(function (e) {
        if (isMissingFn(e)) {
          state.ready = false;
          paintAffordance();
          toast('删除功能未就绪（数据层 SQL #24 未执行），待连接暂不能删除');
          return;
        }
        toast('删除失败：' + String((e && e.message) || e));
      });
  }

  function onClick(e) {
    var b = e.target && e.target.closest ? e.target.closest('[data-zo-link-delete]') : null;
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    var D = A().D || {};
    var l = (D.links || [])[Number(b.dataset.zoLinkDelete)];
    if (!l) { toast('这条待连接已不存在，请刷新后重试'); return; }
    if (state.ready === false) {
      /* 降级中：先重探测（用户可能刚执行完 SQL #24），仍未就绪才提示 */
      probe().then(function (ok) {
        if (ok) confirmDelete(l, Number(b.dataset.zoLinkDelete));
        else toast('删除功能未就绪（数据层 SQL #24 未执行），待连接暂不能删除');
      });
      return;
    }
    confirmDelete(l, Number(b.dataset.zoLinkDelete));
  }

  ZM.define('it19', {
    init: function () {
      ensureStyle();
      if (!state.bound) {
        state.bound = true;
        document.addEventListener('click', onClick, true);
      }
      ZM.on('render', function () {
        setTimeout(function () {
          try {
            inject();
            if (state.ready !== true && panel() && ((A().D || {}).links || []).length) probe();
          } catch (e) { console.error('[mod-it19]', e); }
        }, 0);
      });
    }
  });

  /* 冒烟探针（只读） */
  window.ZF_LK19 = {
    version: 'b64',
    state: state,
    inject: inject,
    probe: probe
  };
})();
