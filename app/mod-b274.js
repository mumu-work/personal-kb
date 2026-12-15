/* 批次308 · BUG-274：节点编辑入口寄生修复
 * 背景：#editNodeBtn 位于「我的理解」区块头内（index.html:1086）；
 * 节点无该区块时 fillBlock 把 sec.hidden=true，按钮渲染盒 0×0 恒不可达。
 * 生产库评估（2026-12-15 REST 实测）：19 个存活节点中 12 个无「我的理解」区块（8 个零区块），
 * 含 2026-12-04 种子节点（非夹具）；真实可达路径=UI 新建节点空白骨架 / 导入模板无该区块 / 直接 API。
 * 结论：属真缺陷 → 在节点操作栏（.node-title-actions，固定区块、不依赖任何区块存在）
 * 注入恒可达编辑入口 #zfB274EditBtn，点击委派到 #editNodeBtn 的原处理器（单一逻辑源）。
 * 标签/态同步：监听 #editNodeBtn 的 class 变化（编辑态切换）同步文案。
 * b95 的「隐藏区块→空态」救援保持不动；本模块是结构性入口，两路互不依赖。
 * 探针：window.ZF_B274 = { ensure, inject }
 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) return;

  ZM.define('b274', {
    init: function (A) {
      var q = A.q;

      function srcBtn() { return q('#editNodeBtn'); }

      function syncLabel(btn) {
        var src = srcBtn();
        if (!src) return;
        var editing = /\bediting\b/.test(src.className);
        var want = editing ? '保存理解' : '编辑节点';
        if (btn.textContent !== want) btn.textContent = want;
        btn.classList.toggle('zf-b274-editing', editing);
      }

      function inject() {
        var host = q('#page-knowledge .node-title-actions');
        if (!host) return null;
        var btn = q('#zfB274EditBtn');
        if (btn && btn.parentNode === host) { syncLabel(btn); return btn; }
        if (btn) btn.parentNode.removeChild(btn);
        btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'zfB274EditBtn';
        btn.className = 'btn btn-sm btn-ghost';
        btn.textContent = '编辑节点';
        btn.title = '进入/退出节点编辑（等效区块头「编辑」入口；节点无「我的理解」区块时此入口恒可达）';
        btn.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          var src = srcBtn();
          if (src) src.click();
        });
        host.appendChild(btn);
        syncLabel(btn);
        return btn;
      }

      /* 幂等 + 防重渲丢失：知识页重渲染会重建 .node-title-actions */
      function ensure() { inject(); }
      ensure();
      ZM.on('render', function () { ensure(); });
      if (typeof MutationObserver !== 'undefined') {
        var page = q('#page-knowledge');
        if (page) {
          new MutationObserver(function (muts) {
            var touched = false;
            for (var i = 0; i < muts.length; i++) {
              var m = muts[i];
              if (m.type === 'attributes' && m.target && m.target.id === 'editNodeBtn') {
                var btn = q('#zfB274EditBtn');
                if (btn) syncLabel(btn);
                continue;
              }
              touched = true;
            }
            if (touched) ensure();
          }).observe(page, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
        }
      }
      setTimeout(ensure, 300);

      window.ZF_B274 = { ensure: ensure, inject: inject };
    }
  });
})();
