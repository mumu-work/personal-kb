/* 知返 · 批次七十二（M3-F11 富文本表格行列增删 + M3-F16 区块级编辑痕迹 + BUG-181 节点界面删除入口 + BUG-183 右栏 390px 溢出修复，零新 SQL）

   ① M3-F11（富文本表格）：批次二十八已解决插入 2×2 与保存渲染一致，本批补「行列增删」——
      向编辑态工具条（.zf-rt-toolbar，仅编辑态存在，验收②阅读态无编辑控件天然满足）注入
      行+/行−/列+/列− 四键，操作光标所在单元格的表格；结果是普通 DOM 编辑，
      保存仍走既有 zoRichDump 白名单序列化（table/tr/td/th 全在名单内），不碰保存链路。
   ② M3-F16（区块级编辑痕迹）：
      · 每区块头下注入「更新于 X」（数据 = v_blocks.updated_at，既有列，select=* 已含）；
      · 节点级「最近变更」分区：最近 5 次区块级事件摘要，数据源 = 既有 events 体系
        （D.events = v_events，tg_blocks_event 触发器 create/update/delete，detail={nodeId,type,changed}），
        渲染复用批次六十三 window.ZF_EV（classify 判 block 类 + label 中文文案），不另造流水。
        按 S1 只存摘要事件、不保存全文旧版；events 不含操作人字段（单用户知识库，
        「谁改的」恒为本人，多人协作时需库侧补 actor 列，本批不做）。
   ③ BUG-181：节点页标题区「更多节点操作」桩按钮（index.html data-toast 占位）接管为
      删除入口——二次确认弹窗列子树节点数、注明 30 天回收站可整棵恢复；
      写路径只走 api.js 既有 API.trashNode（fn_node_trash RPC，级联软删），
      成功后清 current.nodeId → loadAll 整刷（列表/计数同步）→ 导航父节点或总览。
   ④ BUG-183：≤480px 视口 .block-head/.block-actions 不换行 + .it03-wrap 不收缩导致
      横向溢出 141px，运行时 CSS 修复（index.html 保持冻结）：允许换行、it03 独占一行。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD; if (!ZM) return;
  var U = ZM.u || {};
  var VER = 'b72';

  function A() { return ZM.api || {}; }
  function q(s, r) { return (U.q || function (a, b) { return (b || document).querySelector(a); })(s, r); }
  function qa(s, r) { return (U.qa || function (a, b) { return Array.prototype.slice.call((b || document).querySelectorAll(a)); })(s, r); }
  function esc(s) {
    return U.esc ? U.esc(s) : String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function toast(m) { try { A().toast && A().toast(m); } catch (e) {} }
  function pageActive() { return U.pageShown ? U.pageShown('#page-knowledge') : !!q('#page-knowledge'); }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtTime(isoStr) {
    var d = new Date(isoStr);
    if (isNaN(d.getTime())) return String(isoStr || '').slice(0, 16);
    var y = d.getFullYear() !== (new Date()).getFullYear() ? (d.getFullYear() + '-') : '';
    return y + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
  }

  /* ---------- 运行时样式（index.html 冻结的替代） ---------- */
  function injectStyles() {
    U.style('zf22-style', [
      /* 区块头下的「更新于」小字 */
      '#page-knowledge .zf22-btime{margin:-8px 0 10px;font-size:11px;color:var(--muted,#6b7770)}',
      /* 最近变更分区（桌面右栏栈 + 移动折叠组，视觉对齐批次61 it16） */
      '#zfIt22Stack{border-top:1px solid var(--line,#d7ddd8);margin-top:4px}',
      '#zfIt22Stack .zf22-head{padding:12px 14px;display:flex;align-items:center;gap:6px}',
      '#zfIt22Stack .zf22-head h3{margin:0;font-size:13px;font-weight:650;flex:1}',
      '#zfIt22Stack .zf22-body{padding:2px 14px 12px}',
      '#zfIt22Fold{margin:0 2px 14px;border:1px solid var(--line,#d7ddd8);border-radius:10px;background:var(--surface,#fff)}',
      '#zfIt22Fold .zf22-head{min-height:36px;display:flex;align-items:center;gap:6px;padding:0 12px;border-bottom:1px solid var(--line,#d7ddd8)}',
      '#zfIt22Fold .zf22-head h3{margin:0;font-size:13px;font-weight:650;flex:1}',
      '#zfIt22Fold .zf22-body{padding:6px 12px 12px}',
      '@media(min-width:1381px){#zfIt22Fold{display:none}}',
      '.zf22-evrow{display:flex;gap:8px;align-items:baseline;padding:4px 0;font-size:12px;line-height:1.5}',
      '.zf22-evrow + .zf22-evrow{border-top:1px dashed var(--line,#d7ddd8)}',
      '.zf22-evtime{flex:0 0 auto;color:var(--muted,#6b7770);font-size:11px;white-space:nowrap}',
      '.zf22-evlabel{flex:1;min-width:0;color:var(--text-2,#2f3833)}',
      '.zf22-empty{font-size:12px;color:var(--muted,#6b7770);padding:6px 0}',
      '.zf22-note{margin-top:6px;font-size:10.5px;color:var(--muted,#6b7770)}',
      '.zf22-badge{flex:0 0 auto;font-size:10px;color:var(--muted,#6b7770);border:1px solid var(--line,#d7ddd8);border-radius:999px;padding:1px 7px}'
    ].join('\n'));
    /* BUG-183：390px 视口区块头横向溢出修复（源：.block-head 不换行 + .it03-wrap 不收缩） */
    U.style('zf22-fix183', [
      '@media (max-width:480px){',
      '#page-knowledge .block-head{flex-wrap:wrap}',
      '#page-knowledge .block-head h2{min-width:0}',
      '#page-knowledge .block-actions{flex-wrap:wrap;max-width:100%}',
      '#page-knowledge .block-actions .it03-wrap{margin-left:0;flex-basis:100%}',
      '}'
    ].join('\n'));
  }

  /* ================= M3-F11：表格行列增删 ================= */
  var TBL_BTNS = [
    ['tbl-row-add', '行＋', '在光标所在行下方插入一行'],
    ['tbl-row-del', '行－', '删除光标所在行（删到最后一行时移除整个表格）'],
    ['tbl-col-add', '列＋', '在光标所在列右侧插入一列'],
    ['tbl-col-del', '列－', '删除光标所在列（删到最后一列时移除整个表格）']
  ];
  function injectBar(bar) {
    if (!bar || bar.querySelector('[data-it22-act]')) return;
    var hint = q('small', bar);
    TBL_BTNS.forEach(function (def) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-it22-act', def[0]);
      b.title = def[2];
      b.textContent = def[1];
      /* 与工具条既有按钮一致：mousedown 拦默认行为，点击不丢编辑器选区 */
      b.addEventListener('mousedown', function (e) { e.preventDefault(); });
      bar.insertBefore(b, hint || null);
    });
  }
  function scanBars() { qa('#page-knowledge .zf-rt-toolbar').forEach(injectBar); }
  var MO = null;
  function watchBars() {
    scanBars();
    if (MO || !window.MutationObserver) return;
    MO = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var adds = muts[i].addedNodes;
        for (var j = 0; j < adds.length; j++) {
          var n = adds[j];
          if (!n || n.nodeType !== 1) continue;
          if (n.classList && n.classList.contains('zf-rt-toolbar')) injectBar(n);
          else qa('.zf-rt-toolbar', n).forEach(injectBar);
        }
      }
    });
    MO.observe(document.body, { childList: true, subtree: true });
  }
  function placeCaret(el) {
    if (!el) return;
    try {
      var r = document.createRange(); r.selectNodeContents(el); r.collapse(true);
      var s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
      if (el.focus) el.focus();
    } catch (e) {}
  }
  function curCell() {
    var sel = window.getSelection ? window.getSelection() : null;
    if (!sel || !sel.rangeCount) return null;
    var n = sel.anchorNode;
    var el = n ? (n.nodeType === 1 ? n : n.parentNode) : null;
    if (!el || !el.closest) return null;
    var host = el.closest('#page-knowledge .block-content.editable');
    if (!host) return null;
    var cell = el.closest('td,th');
    if (!cell || !host.contains(cell)) return null;
    var table = cell.closest('table');
    if (!table || !host.contains(table)) return null;
    return { host: host, cell: cell, row: cell.parentNode, table: table };
  }
  function mkCell(tag) { var c = document.createElement(tag); c.innerHTML = '&nbsp;'; return c; }
  function tblOp(act) {
    var ctx = curCell();
    if (!ctx) { toast('先把光标点到表格的单元格里，再用行列按钮'); return; }
    var row = ctx.row, table = ctx.table, idx = ctx.cell.cellIndex, r;
    if (act === 'tbl-row-add') {
      var nr = document.createElement('tr');
      for (var i = 0; i < row.cells.length; i++) nr.appendChild(mkCell('td'));
      if (row.nextSibling) row.parentNode.insertBefore(nr, row.nextSibling);
      else row.parentNode.appendChild(nr);
      placeCaret(nr.cells[Math.min(idx, nr.cells.length - 1)]);
      toast('已在下方插入一行');
      return;
    }
    if (act === 'tbl-row-del') {
      var sib = row.nextSibling || row.previousSibling;
      row.parentNode.removeChild(row);
      if (!table.rows || !table.rows.length) {
        if (table.parentNode) table.parentNode.removeChild(table);
        toast('已删除最后一行，表格已移除');
      } else {
        if (sib && sib.cells && sib.cells.length) placeCaret(sib.cells[Math.min(idx, sib.cells.length - 1)]);
        toast('已删除本行');
      }
      return;
    }
    if (act === 'tbl-col-add') {
      for (r = 0; r < table.rows.length; r++) {
        var cells = table.rows[r].cells;
        if (!cells.length) continue;
        var ref = cells[Math.min(idx, cells.length - 1)];
        var nc = mkCell(ref.tagName === 'TH' ? 'th' : 'td');
        if (ref.nextSibling) ref.parentNode.insertBefore(nc, ref.nextSibling);
        else ref.parentNode.appendChild(nc);
      }
      toast('已在右侧插入一列');
      return;
    }
    if (act === 'tbl-col-del') {
      for (r = table.rows.length - 1; r >= 0; r--) {
        var cs = table.rows[r].cells;
        if (cs[idx]) cs[idx].parentNode.removeChild(cs[idx]);
        if (table.rows[r] && !table.rows[r].cells.length) table.rows[r].parentNode.removeChild(table.rows[r]);
      }
      if (!table.rows.length || !table.rows[0].cells.length) {
        if (table.parentNode) table.parentNode.removeChild(table);
        toast('已删除最后一列，表格已移除');
      } else toast('已删除本列');
      return;
    }
  }

  /* ================= M3-F16：区块级编辑痕迹 ================= */
  function paintBlockTimes() {
    if (!pageActive()) return;
    var nid = A().current && A().current.nodeId;
    if (!nid) return;
    var blocks = A().blocksOf ? A().blocksOf(nid) : [];
    var map = {};
    (blocks || []).forEach(function (b) { if (b && b.id != null) map[String(b.id)] = b; });
    /* 先全量清：切到无区块节点时 section 会丢 data-block-id，按 section 找就清不掉残留 */
    qa('#page-knowledge .zf22-btime').forEach(function (el) { if (el.parentNode) el.parentNode.removeChild(el); });
    qa('#page-knowledge .knowledge-block[data-block-id]').forEach(function (sec) {
      if (sec.closest('[hidden]')) return;   /* 空节点隐藏宿主的 stale data-block-id 不算数 */
      var b = map[String(sec.getAttribute('data-block-id'))];
      if (!b || !b.updated_at) return;
      var head = q('.block-head', sec); if (!head) return;
      var div = document.createElement('div');
      div.className = 'zf22-btime';
      div.setAttribute('data-zf22-btime', String(b.id));
      div.textContent = '更新于 ' + fmtTime(b.updated_at);
      head.insertAdjacentElement('afterend', div);
    });
  }
  function recentBlockEvents(nid) {
    var EV = window.ZF_EV;
    var evs = (A().D && A().D.events) || [];
    var out = [];
    if (!EV || !EV.classify) return out;
    for (var i = 0; i < evs.length && out.length < 5; i++) {
      var ev = evs[i];
      if (EV.classify(ev) !== 'block') continue;
      var d = EV.detail ? EV.detail(ev) : (ev.detail || {});
      var evNid = d.nodeId || d.node_id || null;
      if (String(evNid || '') !== String(nid)) continue;
      out.push(ev);
    }
    return out;
  }
  function historyBodyHtml(nid) {
    var EV = window.ZF_EV;
    if (!EV || !EV.label) return '<div class="zf22-empty">事件渲染未就绪（批次六十三模块缺失）</div>';
    if (!nid) return '';
    var list = recentBlockEvents(nid);
    if (!list.length) return '<div class="zf22-empty">暂无区块变更记录</div>';
    var rows = list.map(function (ev) {
      return '<div class="zf22-evrow"><span class="zf22-evtime">' + esc(fmtTime(ev.created_at)) + '</span>' +
        '<span class="zf22-evlabel">' + esc(EV.label(ev)) + '</span></div>';
    }).join('');
    return rows + '<div class="zf22-note">只记区块级变更摘要（改哪个区块、何时），不保存全文旧版</div>';
  }
  function ensureDeskHost() {
    var aside = q('#page-knowledge aside.outline-panel');
    if (!aside) return null;
    var host = q('#zfIt22Stack', aside);
    if (!host) {
      host = document.createElement('div');
      host.id = 'zfIt22Stack';
      var s16 = q('#zfIt16Stack', aside);
      if (s16 && s16.parentNode === aside) aside.insertBefore(host, s16.nextSibling);
      else { var foot = q('.outline-foot', aside); aside.insertBefore(host, foot || null); }
    }
    return host;
  }
  function ensureMobHost() {
    var host = q('#zfIt22Fold');
    if (host) return host;
    host = document.createElement('div');
    host.id = 'zfIt22Fold';
    var f16 = q('#zfIt16Fold');
    if (f16 && f16.parentNode) { f16.parentNode.insertBefore(host, f16.nextSibling); return host; }
    var nt = q('#page-knowledge .node-top');
    if (nt && nt.parentNode) { nt.parentNode.insertBefore(host, nt.nextSibling); return host; }
    return null;
  }
  function paintHistory() {
    if (!pageActive()) return;
    var nid = A().current && A().current.nodeId;
    if (!nid) return;
    var EV = window.ZF_EV;
    var count = nid ? recentBlockEvents(nid).length : 0;
    [ensureDeskHost(), ensureMobHost()].forEach(function (host) {
      if (!host) return;
      host.innerHTML = '<div class="zf22-head"><h3>最近变更</h3>' +
        (count ? '<span class="zf22-badge">' + count + '</span>' : '') + '</div>' +
        '<div class="zf22-body">' + historyBodyHtml(nid) + '</div>';
    });
  }

  /* ================= BUG-181：节点界面删除入口 ================= */
  function hijackMore() {
    var btn = q('#page-knowledge .node-title-actions button[data-toast="更多节点操作"]');
    if (!btn) return false;
    btn.removeAttribute('data-toast');
    btn.setAttribute('data-it22-act', 'node-del');
    btn.setAttribute('aria-label', '更多节点操作');
    btn.title = '更多节点操作（删除节点）';
    return true;
  }
  function subtreeCount(nid) {
    var nodes = (A().D && A().D.nodes) || [];
    var seen = {}; seen[String(nid)] = 1;
    var frontier = [nid], count = 0, guard = 0;
    while (frontier.length && guard++ < 5000) {
      var cur = frontier.pop();
      for (var i = 0; i < nodes.length; i++) {
        var x = nodes[i];
        if (x && x.id != null && String(x.parent_id || '') === String(cur) && !seen[String(x.id)]) {
          seen[String(x.id)] = 1; count++; frontier.push(x.id);
        }
      }
    }
    return count;
  }
  function openDel() {
    var nid = A().current && A().current.nodeId;
    var n = nid && A().nodeById ? A().nodeById(nid) : null;
    if (!nid || !n) { toast('先打开一个节点，再使用节点操作'); return; }
    var kids = subtreeCount(nid);
    var title = (n.number ? n.number + ' ' : '') + (n.title || '未命名节点');
    var body =
      '<div class="zfmod-note">确认把节点「' + esc(title) + '」移入回收站？' +
      (kids ? '它包含 <b>' + kids + '</b> 个子节点，将一并移入。' : '它没有子节点。') +
      '30 天内可在「回收站」恢复（连同子节点、状态和关联一起还原），逾期自动清除。</div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      '<button type="button" class="zfmod-btn" data-it22-act="node-del-cancel">取消</button>' +
      '<button type="button" class="zfmod-btn primary" data-it22-act="node-del-confirm">确认删除</button>' +
      '</div>';
    U.openModal('zf22NodeDel', '删除节点', body);
  }
  function doDel() {
    var nid = A().current && A().current.nodeId;
    var n = nid && A().nodeById ? A().nodeById(nid) : null;
    if (!nid || !n) { U.close('zf22NodeDel'); return; }
    var pid = n.parent_id && A().nodeById(n.parent_id) ? n.parent_id : null;
    var btn = q('#zf22NodeDel [data-it22-act="node-del-confirm"]');
    if (btn) { btn.disabled = true; btn.textContent = '删除中…'; }
    A().API.trashNode(nid).then(function (r) {
      U.close('zf22NodeDel');
      var cnt = r && typeof r.trashed === 'number' ? r.trashed : (r && r.data && typeof r.data.trashed === 'number' ? r.data.trashed : null);
      toast('已移入回收站' + (cnt != null ? '（含子节点共 ' + cnt + ' 个）' : '') + '，30 天内可在「回收站」恢复');
      /* 先清失效引用再整刷：renderKnowledge 对 nodeId=null 是既有空态，列表与计数随 loadAll 同步 */
      try { if (A().current) A().current.nodeId = null; } catch (e) {}
      return A().refresh();
    }).then(function () {
      try { if (pid) A().openNode(pid); else A().nav('dashboard'); } catch (e) {}
    }).catch(function (e) {
      if (btn) { btn.disabled = false; btn.textContent = '确认删除'; }
      toast('删除失败：' + ((e && e.message) || e));
    });
  }

  /* ================= 注册 ================= */
  window.ZF_BT22 = {
    version: VER, ready: true,
    paint: function () { paintBlockTimes(); paintHistory(); },
    recentBlockEvents: recentBlockEvents,
    subtreeCount: subtreeCount,
    hijackMore: hijackMore
  };
  ZM.define('it22', {
    init: function () {
      try { injectStyles(); } catch (e) { console.error('[mod:it22] style', e); }
      try { watchBars(); } catch (e) { console.error('[mod:it22] watch', e); }
      hijackMore();
      ZM.on('render', function () {
        hijackMore();
        try { paintBlockTimes(); } catch (e) { console.error('[mod:it22] btime', e); }
        try { paintHistory(); } catch (e) { console.error('[mod:it22] hist', e); }
      });
      document.addEventListener('zf:node-open', function () {
        setTimeout(function () {
          hijackMore();
          try { paintBlockTimes(); } catch (e) { console.error('[mod:it22] btime', e); }
          try { paintHistory(); } catch (e) { console.error('[mod:it22] hist', e); }
        }, 0);
      });
      U.onAct('it22', function (act) {
        if (act === 'node-del') return openDel();
        if (act === 'node-del-cancel') return U.close('zf22NodeDel');
        if (act === 'node-del-confirm') return doDel();
        if (act && act.indexOf('tbl-') === 0) return tblOp(act);
      });
    }
  });
})();
