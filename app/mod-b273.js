/* 批次308 · BUG-273：模块页原始总大纲区「查看原资料」跳转接线
 * 背景：index.html:1042 按钮是 data-toast 占位（只弹「资料详情页待接入（缺口清单）」）。
 * 本模块认领该按钮（摘 data-toast），真实跳转到资料库（收件箱·资料 Tab）并定位同一条记录：
 *   解析来源：当前模块全部节点（含已删，节点删除不抹来源谱系）→ v_material_links(relation='derived') 反查资料（按命中数取众数）
 *   回退：batches.created_module_ids → b113 留档资料「导入原稿·批次 <batch_id>」
 *   兜底：仍跳收件箱，toast 如实说明未定位到来源资料（不弹旧占位文案）
 * 定位：行内 [data-zf-material-open]/[data-reveal-material] 锚点 → scrollIntoView + 琥珀高亮 2.4s
 * 渲染纪律：幂等注入 + MutationObserver 防重建丢失（b272 教训）。
 * 探针：window.ZF_B273 = { ensure, resolveByLinks, resolveByBatch }
 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) return;

  ZM.define('b273', {
    init: function (A) {
      var q = A.q, qa = A.qa, D = A.D, current = A.current, API = A.API, toast = A.toast, nav = A.nav;
      var HL_MS = 2400;

      /* 找到被认领的按钮（幂等）：#page-module .module-original 内第一个 text-link */
      function findBtn() {
        var sec = q('#page-module .module-original');
        if (!sec) return null;
        var btn = sec.querySelector('button.text-link');
        if (!btn) return null;
        if (btn.getAttribute('data-zf-b273') === '1') return btn;
        if (btn.hasAttribute('data-toast')) {
          btn.removeAttribute('data-toast');
          btn.setAttribute('data-zf-b273', '1');
          btn.addEventListener('click', onClick);
        }
        return btn;
      }

      /* 当前模块全部节点 id 列表（含已删除：节点删除不抹掉模块的来源谱系，
         产库实测 derived 链接节点可能已被后续批次清掉） */
      function moduleNodeIds() {
        var modId = current && current.moduleId;
        if (!modId) return null;
        var ids = [];
        var nodes = (D && D.nodes) || [];
        for (var i = 0; i < nodes.length; i++) {
          var n = nodes[i];
          if (!n) continue;
          if (n.module_id !== modId) continue;
          ids.push(n.id);
        }
        return { moduleId: modId, nodeIds: ids };
      }

      /* 主解析：v_material_links derived 反查 → 命中数最多的资料 */
      function resolveByLinks(nodeIds) {
        if (!API || !API.read || !nodeIds.length) return Promise.resolve(null);
        var qs = 'select=material_id,node_id,relation&relation=eq.derived&node_id=in.(' + nodeIds.join(',') + ')';
        return API.read('v_material_links', qs).then(function (rows) {
          rows = rows || [];
          var cnt = {}, mid = null, best = 0;
          rows.forEach(function (r) {
            if (!r || !r.material_id) return;
            cnt[r.material_id] = (cnt[r.material_id] || 0) + 1;
            if (cnt[r.material_id] > best) { best = cnt[r.material_id]; mid = r.material_id; }
          });
          return mid;
        }).catch(function () { return null; });
      }

      /* 回退：batches.created_module_ids 包含当前模块 → 标题含批次号的留档资料；
         先查 D.batches 缓存（随 loadAll 已拉），没有再 REST（权限不通时 catch 归 null） */
      function resolveByBatch(moduleId) {
        if (!moduleId) return Promise.resolve(null);
        function pickBatch(rows) {
          rows = rows || [];
          for (var i = 0; i < rows.length; i++) {
            var b = rows[i];
            var ids = b && b.created_module_ids;
            if (Array.isArray(ids) && ids.indexOf(moduleId) >= 0) return b.id;
          }
          return null;
        }
        function pickMaterial(bId) {
          if (!bId) return null;
          var prefix = '导入原稿·批次 ' + bId;
          var mats = (D && D.materials) || [];
          for (var i = 0; i < mats.length; i++) {
            var m = mats[i];
            if (m && m.title && m.title.indexOf(prefix) === 0) return m.id;
          }
          return null;
        }
        var cached = pickBatch((D && D.batches) || []);
        var found = pickMaterial(cached);
        if (found) return Promise.resolve(found);
        if (!API || !API.read) return Promise.resolve(null);
        return API.read('batches', 'select=id&created_module_ids=cs.{' + moduleId + '}').then(function (rows) {
          var bId = (rows && rows[0]) ? rows[0].id : null;
          if (!bId) return null;
          var hit = pickMaterial(bId);
          if (hit) return hit;
          var prefix = '导入原稿·批次 ' + bId;
          return API.read('materials', 'select=id,title&title=like.' + encodeURIComponent(prefix) + '*').then(function (ms) {
            return (ms && ms[0]) ? ms[0].id : null;
          }).catch(function () { return null; });
        }).catch(function () { return null; });
      }

      /* 跳转并定位 */
      function locate(materialId) {
        return new Promise(function (resolve) {
          nav('inbox');
          setTimeout(function () {
            var tabBtn = q('#resourceTabBtn');
            if (tabBtn) tabBtn.click();
            setTimeout(function () {
              if (!materialId) return resolve(false);
              /* 确保「全部资料」chip，避免类型过滤把目标行滤掉；
                 属性由 zoB18Init 运行时注入，未注入时按文案兜底 */
              var chipAll = q('#page-inbox [data-zf-mat-type=""]') ||
                qa('#page-inbox .filter-chips .chip').filter(function (c) {
                  return (c.textContent || '').trim().indexOf('全部资料') === 0;
                })[0];
              if (chipAll && !chipAll.classList.contains('active')) chipAll.click();
              setTimeout(function () {
                var row = q('#page-inbox [data-zf-material-open="' + materialId + '"]') ||
                          q('#page-inbox [data-reveal-material="' + materialId + '"]');
                if (!row) return resolve(false);
                var card = row.closest('.resource-card') || row;
                card.scrollIntoView({ block: 'center', behavior: 'smooth' });
                var oldOutline = card.style.outline;
                var oldShadow = card.style.boxShadow;
                card.style.outline = '2px solid #f59e0b';
                card.style.boxShadow = '0 0 0 4px rgba(245,158,11,.25)';
                setTimeout(function () {
                  card.style.outline = oldOutline;
                  card.style.boxShadow = oldShadow;
                }, HL_MS);
                resolve(true);
              }, 120);
            }, 120);
          }, 80);
        });
      }

      function onClick(ev) {
        if (ev) { ev.preventDefault(); ev.stopPropagation(); }
        var info = moduleNodeIds();
        if (!info) {
          toast('模块上下文未就绪，请稍后重试');
          return;
        }
        var materialId = null;
        resolveByLinks(info.nodeIds).then(function (mid) {
          if (mid) return mid;
          return resolveByBatch(info.moduleId);
        }).then(function (mid) {
          materialId = mid;
          return locate(materialId);
        }).then(function (okFlag) {
          if (okFlag) {
            toast('已定位到来源资料');
          } else if (materialId) {
            toast('已跳转资料库；该资料可能不在当前列表页');
          } else {
            toast('已跳转资料库；库内未记录本模块的来源资料');
          }
        }).catch(function () {
          locate(null);
          toast('已跳转资料库；来源资料查询失败');
        });
      }

      /* 幂等注入 + 渲染钩子：模块页重渲染后按钮可能被重建（innerHTML 覆盖） */
      function ensure() { findBtn(); }
      ensure();
      ZM.on('render', function () { ensure(); });
      if (typeof MutationObserver !== 'undefined') {
        var host = q('#page-module');
        if (host) {
          new MutationObserver(function () { ensure(); })
            .observe(host, { childList: true, subtree: true });
        }
      }
      setTimeout(ensure, 300);

      window.ZF_B273 = { ensure: ensure, resolveByLinks: resolveByLinks, resolveByBatch: resolveByBatch };
    }
  });
})();
