/* 知返 · 批次二三六（M4 域收口修复批）
   BUG-214：关联枢纽「当前取数节点」指示条 + 切换节点入口 + 空类型组入边提示
            —— 枢纽六个类型组按 current.nodeId 只收出边、入边统一进「被引用」组（批次五十三 ARCH-13 口径）；
            从首页直入枢纽时 current.nodeId 是「最近打开的节点」，用户并不知情 → 假空态 + 计数口径自相矛盾
            （129b 旁证：节点 2.1 枢纽「矛盾待裁决 0 暂无」但「被引用 1」挂着同一条矛盾待裁决）。
            修法=不改变取数口径，把它显性化：枢纽顶部常驻「当前取数节点：X」+ select 直切 + 「查看该节点」；
            五个类型组为空但该节点确有此类型入边时，空态下补一行「另有 N 条此类型入边，见「被引用」组」。
   BUG-216：关联删除入口三处（枢纽行内 / 节点页关联卡片 / 「编辑关联说明」弹窗脚）+ 二次确认弹窗，
            走 api.js 既有包装 deleteRelation → fn_relation_delete(p_relation)。零新 SQL（fn_relation_delete 已在库，
            假 id 探测 P0001「关联不存在」业务错，非 PGRST202）。删除后 refresh + 关一并开着的编辑弹窗；
            「关联不存在」按已删处理（陈旧行）刷新收口。
   运行时注入，index.html 冻结不动；app.js 仅注册行。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-b236] 加载器未就绪，批次二三六放弃初始化'); return; }

  var A = null; /* MF.api：q/qa/D/current/API/toast/nodeById/moduleNodes/openNode/refresh/render */
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function errText(e) { return String((e && (e.message || e.hint || e.details)) || e || '未知错误').slice(0, 200); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function isMissingFn(e) { return !!(e && (e.code === 'PGRST202' || e.status === 404)); }
  /* 与 app.js renderRelations 同源分组映射（写死复制；GROUP_OF 为闭包内部量不可达） */
  var GROUP_OF = { '上游依赖': 0, '下游延伸': 1, '对比辨析': 2, '跨模块协同': 2, '矛盾待裁决': 3, '实战案例应用': 4, '面试考察记录': 4 };
  var TYPE_GROUP_TITLES = ['上游依赖', '下游延伸', '跨模块 / 对比', '矛盾待裁决', '项目与面试'];

  /* ===================== BUG-214：枢纽取数节点指示条 ===================== */
  var barSig = '';
  function relRoot() { return q('#page-relations'); }

  function currentNode() {
    var id = A.current && A.current.nodeId;
    return id ? (A.nodeById ? A.nodeById(id) : null) : null;
  }

  function inboundByGroup() {
    var counts = [0, 0, 0, 0, 0];
    var nid = A.current && A.current.nodeId;
    if (!nid) return counts;
    (A.D.relations || []).forEach(function (r) {
      if (r.to_node === nid && r.from_node !== nid && GROUP_OF[r.type] !== undefined) counts[GROUP_OF[r.type]]++;
    });
    return counts;
  }

  function paintNodeBar(bar) {
    var node = currentNode();
    var nid = node ? node.id : '';
    var sig = String(nid) + '|' + (A.D.relations || []).length + '|' + (A.D.active || []).length;
    if (sig === barSig) return; /* 幂等防抖：mutation 风暴中不重绘 */
    barSig = sig;
    var inb = inboundByGroup();
    var inbTxt = node ? ('<span class="zf-b236-note">类型组只看该节点的出边；指向它的入边共 ' + inb.reduce(function (a, b) { return a + b; }, 0) + ' 条，统一在「被引用」组。</span>') : '';
    var label = node ? ((node.number ? esc(node.number + ' ') : '') + esc(node.title || '')) : '未选定节点';
    var head = node
      ? '<span class="zf-b236-k">当前取数节点：</span><strong class="zf-b236-cur">' + label + '</strong>'
      : '<span class="zf-b236-k">未选定节点（总览视角）：</span><span class="zf-b236-note">六个类型组显示全部出边；要按某个节点看它的关联，请先在知识库打开该节点，或在此切换：</span>';
    bar.innerHTML = head + inbTxt +
      '<select id="zfB236NodeSel" class="select zf-b236-sel" aria-label="切换取数节点"><option value="">' + (node ? '切换取数节点…' : '选择节点…') + '</option></select>' +
      (node ? '<button type="button" class="btn btn-sm zf-b236-go" data-b236-act="goto">查看该节点</button>' : '');
    var sel = q('#zfB236NodeSel', bar);
    if (sel) { buildNodeOptions(sel, nid); }
  }

  function buildNodeOptions(sel, currentId) {
    var mods = (A.D.modulesActive && A.D.modulesActive.length ? A.D.modulesActive : (A.D.modules || []));
    mods.forEach(function (m) {
      var og = document.createElement('optgroup');
      og.label = (m.name || '未命名模块') + (m.archived_at ? '（已归档）' : '');
      (A.moduleNodes ? A.moduleNodes(m.module_id) : []).forEach(function (n) {
        var o = document.createElement('option');
        o.value = n.id;
        o.textContent = (n.number ? n.number + ' ' : '') + (n.title || '');
        if (currentId && String(n.id) === String(currentId)) { o.disabled = true; o.textContent = '· ' + o.textContent + '（当前）'; }
        og.appendChild(o);
      });
      if (og.children.length) sel.appendChild(og);
    });
  }

  function ensureNodeBar() {
    var root = relRoot();
    if (!root) return;
    var host = q('[data-tab-panel-id="overview"]', root);
    if (!host) return;
    var bar = q('#zfB236NodeBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'zfB236NodeBar';
      bar.className = 'zf-b236-bar';
      host.insertBefore(bar, host.firstChild);
    }
    try { paintNodeBar(bar); } catch (e) { console.error('[mod-b236] 节点条渲染失败', e); }
  }

  /* 129b 旁证收口：类型组空态下补「有 N 条此类型入边」提示，消解 0 vs 被引用1 的口径矛盾 */
  function patchEmptyGroupHints() {
    var root = relRoot();
    if (!root || !A.current.nodeId) return;
    var groups = qa('.relation-group', root);
    var inb = inboundByGroup();
    groups.forEach(function (g, i) {
      if (i >= 5) return; /* 只处理五个类型组；第 6 组是被引用 */
      var list = q('.relation-list', g);
      if (!list) return;
      var hasReal = qa('.relation-list-item', list).length;
      var old = q('.zf-b236-inhint', list);
      if (hasReal) { if (old) old.parentNode.removeChild(old); return; }
      if (inb[i] > 0) {
        if (old) { old.textContent = '本组只看出边；该节点另有 ' + inb[i] + ' 条此类型的入边，见「被引用」组'; return; }
        var d = document.createElement('div');
        d.className = 'zf-rel-empty zf-b236-inhint';
        d.setAttribute('aria-disabled', 'true');
        d.style.color = 'var(--text-3,#6b7280)';
        d.textContent = '本组只看出边；该节点另有 ' + inb[i] + ' 条此类型的入边，见「被引用」组';
        list.appendChild(d);
      } else if (old) { old.parentNode.removeChild(old); }
    });
  }

  function onSwitchNode() {
    var sel = q('#zfB236NodeSel');
    if (!sel) return;
    var id = sel.value;
    sel.value = '';
    if (!id) return;
    var n = A.nodeById(id);
    if (!n) { A.toast('该节点已不存在，请刷新后重试'); return; }
    A.current.nodeId = n.id;
    A.current.moduleId = n.module_id;
    A.toast('枢纽已切换为按「' + ((n.number ? n.number + ' ' : '') + (n.title || '')) + '」取数');
    barSig = ''; /* 强制重绘 */
    try { A.render(); } catch (e) { console.error('[mod-b236] 切换节点重渲染失败', e); }
  }

  /* ===================== BUG-216：关联删除入口三处 ===================== */
  var lastEditRelId = null; /* 「编辑关联说明」弹窗当前编辑的关联 id（it14 editing 闭包量不可达，靠点击捕获） */

  function relById(relId) {
    return (A.D.relations || []).filter(function (x) { return String(x.id) === String(relId); })[0];
  }
  function relLabel(r) {
    if (!r) return '';
    return (r.from_title || r.from_number || '来源') + ' → ' + (r.to_title || r.to_number || '目标') + '（' + r.type + '）';
  }

  function confirmDelete(relId) {
    var r = relById(relId);
    var u = ZM.u || {};
    if (!u.openModal) { A.toast('弹窗组件未就绪'); return; }
    var wrap = u.openModal('zfB236DelModal', '删除关联',
      '<p style="margin:0 0 8px;font-size:13px;line-height:1.7">确定删除关联<strong>' + esc(' ' + relLabel(r) + ' ') + '</strong>吗？</p>' +
      '<p style="margin:0;font-size:12px;line-height:1.7;color:var(--red,#b42318)">删除后不可恢复；两端节点、区块与其他关联均不受影响，关联说明一并移除。</p>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">' +
      '<button type="button" class="zfmod-btn" data-b236-del="no">取消</button>' +
      '<button type="button" class="zfmod-btn" style="background:var(--red,#b42318);border-color:var(--red,#b42318);color:#fff" data-b236-del="yes">删除</button></div>');
    wrap.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-b236-del]') : null;
      if (!b) return;
      if (b.getAttribute('data-b236-del') === 'no') { u.close('zfB236DelModal'); return; }
      b.disabled = true; b.textContent = '删除中…';
      A.API.deleteRelation(relId).then(function (res) {
        u.close('zfB236DelModal');
        var em = q('#zfRelEditModal'); if (em) em.hidden = true; /* 编辑弹窗若开着一并关 */
        lastEditRelId = null;
        return A.refresh().then(function () { A.toast('关联已删除，两端同步移除'); });
      }).catch(function (e) {
        b.disabled = false; b.textContent = '删除';
        if (errText(e).indexOf('关联不存在') >= 0) {
          /* 陈旧行：别处刚删过 → 按已删收口 */
          u.close('zfB236DelModal');
          var em2 = q('#zfRelEditModal'); if (em2) em2.hidden = true;
          lastEditRelId = null;
          return A.refresh().then(function () { A.toast('这条关联已不存在（可能刚被删除），列表已刷新'); });
        }
        if (isMissingFn(e)) { A.toast('删除接口未就绪（fn_relation_delete 不存在）'); return; }
        A.toast('删除失败：' + errText(e));
      });
    });
  }

  function injectDeleteButtons() {
    /* ① + ③：枢纽行内与节点页关联卡片——所有 [data-rel-id] 条目（it14 编辑按钮同宿主） */
    qa('[data-rel-id]').forEach(function (el) {
      if (q('[data-zf-b236-del]', el)) return;
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'btn small zf-b236-delbtn';
      b.textContent = '删除';
      b.setAttribute('data-zf-b236-del', el.getAttribute('data-rel-id'));
      el.appendChild(b);
    });
    /* ②：「编辑关联说明」弹窗脚补「删除关联」（it14 懒创建，observer 兜底注入） */
    var m = q('#zfRelEditModal');
    if (m && !q('[data-zf-b236-edit-del]', m)) {
      var foot = q('.modal-foot', m);
      if (foot) {
        var bd = document.createElement('button');
        bd.type = 'button'; bd.className = 'btn zf-b236-editdel';
        bd.textContent = '删除关联';
        bd.setAttribute('data-zf-b236-edit-del', '1');
        foot.insertBefore(bd, foot.firstChild);
      }
    }
  }

  /* ===================== 公共触发器（it14 同款三通道） ===================== */
  function safeRun() {
    try { injectDeleteButtons(); } catch (e) { console.error('[mod-b236] 删除按钮注入失败', e); }
    try { ensureNodeBar(); patchEmptyGroupHints(); } catch (e) { console.error('[mod-b236] 节点条注入失败', e); }
  }

  ZM.define('b236', {
    init: function (api) {
      A = api;
      if (ZM.u && ZM.u.style) {
        ZM.u.style('zf-b236-style',
          /* 批403（BUG-315）：节点条样式对齐页面 subnav 语言——10px 圆角→12px（同 subnav）、
             边框回退色对齐 --line 实值 #e3e6df、内边距 10px 14px→8px 12px（同 it23 筛选条，两条视觉一体） */
          '.zf-b236-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 14px;padding:8px 12px;border:1px solid var(--line,#e3e6df);border-radius:12px;background:var(--surface,#fffefa);font-size:13px}' +
          '.zf-b236-k{color:var(--text-3,#6b7280)}' +
          '.zf-b236-cur{color:var(--text,#111827)}' +
          '.zf-b236-note{color:var(--text-3,#6b7280);font-size:12px}' +
          '.zf-b236-sel{max-width:260px;min-width:180px;font-size:12px}' +
          '.zf-b236-go{flex:none}' +
          '.zf-b236-delbtn{margin-left:6px;flex:none;border-color:var(--red-soft,#fecdd6);color:var(--red,#b42318)}' +
          '.zf-b236-editdel{border-color:var(--red-soft,#fecdd6);color:var(--red,#b42318)}' +
          '@media(max-width:640px){.zf-b236-bar{font-size:12px}.zf-b236-sel{flex:1 1 100%;max-width:none}}');
      }
      /* 删除按钮点击（行内 + 弹窗脚） */
      document.addEventListener('click', function (e) {
        var t = e.target;
        var b = t && t.closest ? t.closest('[data-zf-b236-del]') : null;
        if (b) { e.preventDefault(); e.stopPropagation(); confirmDelete(b.getAttribute('data-zf-b236-del')); return; }
        var ed = t && t.closest ? t.closest('[data-zf-b236-edit-del]') : null;
        if (ed) {
          e.preventDefault(); e.stopPropagation();
          if (!lastEditRelId) { A.toast('未捕获到正在编辑的关联，请从列表行内的「删除」按钮操作'); return; }
          confirmDelete(lastEditRelId);
          return;
        }
        /* 捕获 it14 编辑按钮点击 → 记录当前编辑的关联 id（供弹窗脚删除用） */
        var eb = t && t.closest ? t.closest('[data-zf-rel-edit]') : null;
        if (eb) lastEditRelId = eb.getAttribute('data-zf-rel-edit');
      }, true);
      /* select 切换节点 */
      document.addEventListener('change', function (e) {
        if (e.target && e.target.id === 'zfB236NodeSel') onSwitchNode();
      }, true);
      var safeInject = safeRun;
      ZM.on('render', safeInject);
      document.addEventListener('zf:node-open', function () { safeInject(); });
      window.addEventListener('hashchange', function () { setTimeout(safeInject, 0); });
      window.addEventListener('popstate', function () { setTimeout(safeInject, 0); });
      if (typeof MutationObserver !== 'undefined') {
        var obsTimer = null;
        var obs = new MutationObserver(function () {
          if (obsTimer) return;
          obsTimer = setTimeout(function () { obsTimer = null; safeInject(); }, 60);
        });
        obs.observe(document.body, { childList: true, subtree: true });
      }
      if (ZM.ready) safeInject();
      /* 供冒烟/线上探针 */
      window.ZF_B236 = {
        version: 'b236',
        barSig: function () { return barSig; },
        lastEditRelId: function () { return lastEditRelId; },
        inboundByGroup: inboundByGroup,
        repaint: function () { barSig = ''; ensureNodeBar(); patchEmptyGroupHints(); }
      };
    }
  });
})();
