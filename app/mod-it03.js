/* 批次四十二 B · IT-03：引用三态 render_mode（跳转=默认，行为与现状一致）
   嵌入只读、无编辑入口；敏感区块不给「嵌入全文」。写 fn_block_render_mode_set；缺 SQL 则不出控件。 */
(function () {
  var ZM = window.ZF_MOD; if (!ZM) return;
  var U = ZM.u || {};
  var PANEL = 'zfIt03Embed';

  function blocksOf(nid) { return (ZM.api.blocksOf(nid) || []); }

  function blockById(bid) {
    var list = blocksOf(ZM.api.current.nodeId);
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(bid)) return list[i];
    return null;
  }

  function relatedNodes() {
    var nid = ZM.api.current.nodeId;
    var rels = ZM.api.D.relations || [];
    var out = [];
    rels.forEach(function (r) {
      if (String(r.from_node) === String(nid)) out.push(r.to_node);
      else if (String(r.to_node) === String(nid)) out.push(r.from_node);
    });
    var seen = {}, uniq = [];
    out.forEach(function (id) { if (id && !seen[id]) { seen[id] = 1; uniq.push(id); } });
    return uniq;
  }

  function modeOf(bid) {
    var rec = U.ext().block[bid] || {};
    return rec.render_mode || 'link';
  }

  function paintSelects() {
    var page = document.getElementById('page-knowledge');
    if (!page || !page.classList.contains('active')) return;
    var ext = U.ext(); if (!ext.ready || ext.missing) return;

    var secs = U.qa('#page-knowledge .knowledge-block[data-block-id]', page);
    /* 批次四十九修正：来源区块走独立分区（.zf-src-item）—— 一并迭代挂「被引用时」下拉 */
    U.qa('#zfSourcePartition .zf-src-item[data-block-id]', page).forEach(function (x) { secs.push(x); });
    secs.forEach(function (sec) {
      if (sec.querySelector('[data-it03-sel]')) return;
      var bid = sec.getAttribute('data-block-id');
      var b = blockById(bid); if (!b) return;
      var sens = !!b.is_sensitive;
      var mode = modeOf(bid);

      var wrap = document.createElement('label');
      wrap.className = 'it03-wrap';
      wrap.innerHTML = '<span class="it03-label">被引用时</span>' +
        '<select class="it03-sel" data-it03-sel>' +
        '<option value="link">跳转（默认）</option>' +
        '<option value="summary">嵌入摘要</option>' +
        '<option value="full"' + (sens ? ' disabled' : '') + '>嵌入全文</option>' +
        '</select>' +
        (sens ? '<span class="zfmod-note">敏感区块不提供嵌入全文</span>' : '');
      var actions = sec.querySelector('.block-actions');
      if (actions) actions.appendChild(wrap); else sec.appendChild(wrap);

      var sel = wrap.querySelector('[data-it03-sel]');
      sel.value = mode;
      sel.addEventListener('change', function () {
        var v = sel.value;
        sel.disabled = true;
        ZM.api.API.call('fn_block_render_mode_set', { p_block: bid, p_mode: v }).then(function (r) {
          U.ext().block[bid] = Object.assign(U.ext().block[bid] || {}, { render_mode: (r && r.renderMode) || v });
          ZM.api.toast(v === 'link' ? '已改回跳转' : (v === 'summary' ? '被引用时显示摘要（只读）' : '被引用时显示全文（只读）'));
          renderEmbeds();
        }).catch(function (e) {
          sel.disabled = false;
          ZM.api.toast('保存失败：' + (e && e.message ? e.message : '接口不可用'));
        }).then(function () { sel.disabled = false; });
      });
    });
  }

  /* 嵌入呈现：把关联节点里 render_mode=summary/full 的区块，只读展示在关系区下方 */
  function renderEmbeds() {
    var page = document.getElementById('page-knowledge');
    if (!page) return;
    var rel = document.getElementById('block-relations');
    if (!rel) return;
    var ext = U.ext(); if (!ext.ready || ext.missing) return;
    var nid = ZM.api.current.nodeId; if (!nid) return;

    var panel = document.getElementById(PANEL);
    if (!panel) {
      panel = document.createElement('div');
      panel.id = PANEL;
      panel.className = 'it03-embed';
      rel.parentNode.insertBefore(panel, rel.nextSibling);
    }

    var cards = '';
    relatedNodes().forEach(function (rid) {
      var n = ZM.api.nodeById(rid); if (!n) return;
      blocksOf(rid).forEach(function (b) {
        var mode = modeOf(b.id);
        if (mode !== 'summary' && mode !== 'full') return;
        var text = U.textOf(b.content || '');
        if (!text) return;
        if (mode === 'full' && b.is_sensitive) return;  /* 双保险：敏感块永不嵌全文 */
        var body = mode === 'summary' ? (text.length > 120 ? text.slice(0, 120) + '…' : text) : text;
        cards += '<div class="it03-card" data-it03-act="go" data-it03-node="' + U.esc(rid) + '">' +
          '<div class="it03-card-head"><b>' + U.esc(ZM.api.nodeLabel(n)) + '</b>' +
          '<span class="zfmod-tag">' + (mode === 'summary' ? '摘要 · 只读' : '全文 · 只读') + '</span>' +
          '<span class="zfmod-note">' + U.esc(b.type || '') + '</span></div>' +
          '<div class="it03-card-body">' + U.esc(body) + '</div></div>';
      });
    });

    panel.innerHTML = cards
      ? '<div class="it03-head"><strong>被嵌入的区块</strong><span class="zfmod-note">按被引用块的三态现算；嵌入内容只读，不能在这里编辑</span></div>' + cards
      : '<div class="zfmod-note">关联节点里还没有设成「嵌入」的区块。</div>';
  }

  ZM.define('it03', {
    init: function () {
      U = ZM.u;
      U.style('zfIt03Css',
        '.it03-wrap{display:inline-flex;align-items:center;gap:6px;margin-left:6px}' +
        '.it03-label{font-size:11px;color:var(--muted)}' +
        '.it03-sel{border:1px solid var(--line);border-radius:8px;background:var(--surface-2);color:var(--text);font-size:11px;padding:3px 6px}' +
        '.it03-embed{margin:0 0 16px}' +
        '.it03-head{display:flex;align-items:baseline;gap:8px;margin:6px 0 10px;font-size:13px}' +
        '.it03-card{border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin-bottom:8px;' +
        'background:var(--surface-2);cursor:pointer}' +
        '.it03-card-head{display:flex;align-items:center;gap:8px;margin-bottom:6px;font-size:12px}' +
        '.it03-card-body{font-size:12px;color:var(--text);white-space:pre-wrap}');
      ZM.on('render', function () { paintSelects(); renderEmbeds(); });
      document.addEventListener('zf:node-open', function () { paintSelects(); renderEmbeds(); });
      U.onAct('it03', function (act, el) {
        if (act === 'go') {
          var nid = el.getAttribute('data-it03-node');
          if (nid) ZM.api.openNode(nid);
        }
      });
      U.extLoad().then(function () { paintSelects(); renderEmbeds(); });
    }
  });
})();
