/* 批次四十二 B · IT-11：source_anchor（页内段序／原文首句，挂在「出处」相关区块上）
   分工：页码＝既有 source_page，页内段序＝source_anchor。写 fn_block_source_anchor_set；缺 SQL 则整块不出。 */
(function () {
  var ZM = window.ZF_MOD; if (!ZM) return;
  var U = ZM.u || {};

  function blocksOfNode() {
    var nid = ZM.api.current.nodeId;
    return (ZM.api.blocksOf(nid) || []);
  }

  function isSourceBlock(b) {
    var t = (b.type || '') + ' ' + (b.title || '');
    return /来源|出处/.test(t);
  }

  function paint() {
    var page = document.getElementById('page-knowledge');
    if (!page || !page.classList.contains('active')) return;
    var ext = U.ext(); if (!ext.ready || ext.missing) return;
    var blocks = blocksOfNode();

    var secs = U.qa('#page-knowledge .knowledge-block[data-block-id]', page);
    /* 批次四十九修正：来源区块走独立分区（.zf-src-item），没有 .knowledge-block 身份 —— 一并迭代 */
    U.qa('#zfSourcePartition .zf-src-item[data-block-id]', page).forEach(function (x) { secs.push(x); });
    secs.forEach(function (sec) {
      var bid = sec.getAttribute('data-block-id');
      var b = null;
      for (var i = 0; i < blocks.length; i++) if (String(blocks[i].id) === String(bid)) b = blocks[i];
      if (!b || !isSourceBlock(b)) return;
      if (sec.querySelector('[data-it11-row]')) return;

      var rec = ext.block[bid] || {};
      var anchor = rec.source_anchor == null ? '' : String(rec.source_anchor);
      var row = document.createElement('div');
      row.className = 'it11-row';
      row.setAttribute('data-it11-row', '1');
      row.innerHTML = '<span class="it11-label">页内段序／首句</span>' +
        '<input class="it11-input" data-it11-input maxlength="200" placeholder="如：第 3 段 · 「停机分类按原因分三层」" value="' +
        U.esc(anchor) + '">' +
        '<button class="zfmod-btn" data-it11-act="save">保存</button>' +
        '<span class="zfmod-note">页码在来源页字段，段序放这里</span>';
      sec.appendChild(row);
    });
  }

  ZM.define('it11', {
    init: function () {
      U = ZM.u;
      U.style('zfIt11Css',
        '.it11-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 18px 10px;' +
        'border-top:1px dashed var(--line)}' +
        '.it11-label{font-size:11px;color:var(--muted)}' +
        '.it11-input{flex:1 1 260px;min-width:180px;border:1px solid var(--line);border-radius:8px;' +
        'background:var(--surface-2);color:var(--text);font-size:12px;padding:5px 9px}');
      ZM.on('render', paint);
      document.addEventListener('zf:node-open', paint);
      U.onAct('it11', function (act, el) {
        if (act !== 'save') return;
        var row = el.closest('[data-it11-row]');
        var sec = el.closest('[data-block-id]');
        if (!row || !sec) return;
        var bid = sec.getAttribute('data-block-id');
        var input = row.querySelector('[data-it11-input]');
        var val = input ? input.value : '';
        el.disabled = true;
        ZM.api.API.call('fn_block_source_anchor_set', { p_block: bid, p_anchor: val }).then(function (r) {
          var saved = r && r.sourceAnchor ? r.sourceAnchor : '';
          U.ext().block[bid] = Object.assign(U.ext().block[bid] || {}, { source_anchor: saved });
          ZM.api.toast(saved ? '已记下段序：' + saved : '已清空段序');
        }).catch(function (e) {
          ZM.api.toast('保存失败：' + (e && e.message ? e.message : '接口不可用'));
        }).then(function () { el.disabled = false; });
      });
      U.extLoad().then(paint);
    }
  });
})();
