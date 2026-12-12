/* 批次六十四 · mod-it19（批次60 新发现#4）：待连接「删除」入口
   配套 SQL #24 fn_link_delete（三元组定位，与 fn_link_create 幂等键同口径）。
   降级：SQL #24 未执行时（PGRST202/404）提示「删除功能未就绪」，不报错不残留；
   执行后无需改前端——渲染钩子里的轻量探测自动恢复可用（与 #22/#23 同模式）。
   零表直写：删除只走 RPC；UI 每行注入「删除」，二次确认后执行。

   批次七十三 · BUG-179（严重）：待连接删除入口改为三态门禁——
     未探测（ready=null）：入口禁用 + 明示「探测中」，探测完成前不产生任何删除动作；
     未就绪（ready=false）：入口禁用 + 明示原因（数据层 fn_link_delete 未执行）；
     已就绪（ready=true） ：入口可用。
   红线：删除只走 RPC fn_link_delete；任何状态都不允许降级直删 pending_links 表。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) return;

  var state = { ready: null, probing: false, bound: false };
  /* BUG-179 三态：'未探测' | '未就绪' | '已就绪' */
  function phase() {
    if (state.ready === true) return '已就绪';
    if (state.ready === false) return '未就绪';
    return '未探测';
  }
  function phaseReason() {
    if (state.ready === true) return '';
    if (state.ready === false) return '删除功能未就绪（数据层 fn_link_delete 未执行），暂不能删除；删除只走 RPC，不做表直删';
    return '删除功能探测中，探测完成前暂不能删除（删除只走 RPC fn_link_delete）';
  }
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
      '.zf19-off{opacity:.5;cursor:not-allowed;pointer-events:none}' +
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
      b.className = 'btn zf19-del';
      b.textContent = '删除';
      b.dataset.zoLinkDelete = String(i);
      /* BUG-179：三态门禁——只有「已就绪」才可用，其余两态真禁用（disabled）并明示原因 */
      if (state.ready !== true) {
        b.disabled = true;
        b.setAttribute('aria-disabled', 'true');
        b.classList.add('zf19-off');
        b.title = phaseReason();
      }
      anchor.parentNode.insertBefore(b, anchor.nextSibling);
    });
    paintHint();
  }

  function paintHint() {
    var pp = panel();
    if (!pp) return;
    var old = q('.zf19-hint', pp);
    if (state.ready !== true) {
      if (!old) {
        old = document.createElement('p');
        old.className = 'zf19-hint';
        var host = q('.full-list', pp) || pp;
        host.insertBefore(old, host.firstChild);
      }
      var txt = phaseReason();
      if (old.textContent !== txt) old.textContent = txt;
      if (old.getAttribute('data-zf19-phase') !== phase()) old.setAttribute('data-zf19-phase', phase());
    } else if (old) {
      old.parentNode.removeChild(old);
    }
  }

  function paintAffordance() {
    var pp = panel();
    if (!pp) return;
    qa('[data-zo-link-delete]', pp).forEach(function (b) {
      if (state.ready !== true) {
        b.disabled = true;
        b.setAttribute('aria-disabled', 'true');
        b.classList.add('zf19-off');
        b.title = phaseReason();
      } else {
        b.disabled = false;
        b.removeAttribute('aria-disabled');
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
          /* BUG-179：RPC 缺失 → 回到「未就绪」态并禁用入口；不降级直删表 */
          state.ready = false;
          paintAffordance();
          toast(phaseReason());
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
    /* BUG-179：仅「已就绪」可进入删除确认；未探测 / 未就绪一律阻断，并按状态给出原因。
       阻断期间绝不触碰表，绝不降级直删 pending_links。 */
    if (state.ready !== true) {
      if (state.ready === null) {
        toast(phaseReason());
        probe().then(function (ok) {
          if (ok) toast('删除功能已就绪，可再次点击删除');
        });
      } else {
        toast(phaseReason());
      }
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
      /* 批次七十三（BUG-179 配套）：QA #418-1 的导航钩子会重新 renderRelations()，
         待连接列表整段重渲染会把注入的「删除」按钮冲掉 → 这里用 MutationObserver 兜底补注入。
         inject() 幂等（行内已有按钮就跳过），paintHint 文本不变就不重写，故观察器自收敛、不成环。 */
      if (typeof MutationObserver !== 'undefined') {
        var obsTimer = null;
        var obs = new MutationObserver(function () {
          if (obsTimer) return;
          obsTimer = setTimeout(function () {
            obsTimer = null;
            try { inject(); } catch (e) { console.error('[mod-it19] 兜底注入失败', e); }
          }, 60);
        });
        var startObs = function () {
          var pp = panel();
          if (!pp) { setTimeout(startObs, 300); return; }
          try { obs.observe(pp, { childList: true, subtree: true }); } catch (e) {}
        };
        startObs();
      }
    }
  });

  /* 冒烟探针（只读） */
  window.ZF_LK19 = {
    version: 'b73',
    state: state,
    inject: inject,
    probe: probe,
    phase: phase,
    phaseReason: phaseReason
  };
})();
