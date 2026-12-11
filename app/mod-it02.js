/* 批次四十二 B · IT-02：问答对 items（块内多条 问/答/出处；无勾选、无对错、无完成态）
   存储：blocks.items（jsonb，item_key = 块ID+序号），写 fn_block_items_set；缺 SQL 时只读降级。 */
(function () {
  var ZM = window.ZF_MOD; if (!ZM) return;
  var U = ZM.u || {};
  var DRAWER = 'zfIt02Edit';

  function blocksOf() {
    var nid = ZM.api.current.nodeId;
    return (ZM.api.blocksOf(nid) || []);
  }

  function itemsOf(bid) {
    var rec = U.ext().block[bid] || {};
    var arr = rec.items;
    if (!Array.isArray(arr)) arr = [];
    return arr;
  }

  function renderList() {
    var page = document.getElementById('page-knowledge');
    if (!page || !page.classList.contains('active')) return;
    var ext = U.ext(); if (!ext.ready) return;
    var blocks = blocksOf();

    U.qa('#page-knowledge .knowledge-block[data-block-id]', page).forEach(function (sec) {
      var bid = sec.getAttribute('data-block-id');
      var b = null;
      for (var i = 0; i < blocks.length; i++) if (String(blocks[i].id) === String(bid)) b = blocks[i];
      if (!b || String(b.type || '') !== '问答对') return;

      var box = sec.querySelector('[data-it02-list]');
      if (!box) {
        box = document.createElement('div');
        box.className = 'it02-list';
        box.setAttribute('data-it02-list', '1');
        sec.appendChild(box);
      }
      if (ext.missing) {
        box.innerHTML = '<div class="zfmod-note">问答对条目需要执行 SQL #19 后可用；当前只显示区块正文。</div>';
        return;
      }
      var items = itemsOf(bid);
      if (!items.length) {
        box.innerHTML = '<div class="zfmod-note">这个问答对还没有条目（条目单独存 items，不进正文）。</div>' +
          '<button class="zfmod-btn" data-it02-act="edit">录入问答对</button>';
        return;
      }
      var html = '<div class="it02-head"><span class="zfmod-note">共 ' + items.length + ' 条 · 条目只存不评分</span>' +
        '<button class="zfmod-btn" data-it02-act="edit">编辑条目</button></div>';
      items.forEach(function (it, i) {
        html += '<div class="it02-item"><div class="it02-q"><b>问 ' + (i + 1) + '</b>' + U.esc(it.question || '') + '</div>' +
          '<div class="it02-a"><b>答</b>' + U.esc(it.answer || '') + '</div>' +
          (it.source ? '<div class="it02-src">出处：' + U.esc(it.source) + '</div>' : '') +
          '<div class="it02-meta">' + U.esc(String(it.item_key || '')) +
          (it.card_enabled ? ' · 卡片已开' : ' · 卡片关') + '</div></div>';
      });
      box.innerHTML = html;
    });
  }

  function opener(bid) {
    return function () { openEditor(bid); };
  }

  function openEditor(bid, override) {
    var rec = U.ext().block[bid] || {};
    /* 批次四十九修正：add/drop 更新的是编辑器工作副本，重开时必须带上，否则增删行永远丢失 */
    var items = override ? override.slice() : itemsOf(bid).slice();
    if (!items.length) items = [{ item_key: bid + '-1', question: '', answer: '', source: '', card_enabled: false }];

    function bodyHtml() {
      var h = '<div class="zfmod-note">条目按「块 ID + 序号」记 key；一条一问一答，可带出处。没有勾选、没有对错、没有完成态。</div>';
      items.forEach(function (it, i) {
        h += '<div class="it02-edit-item" data-it02-idx="' + i + '">' +
          '<div class="it02-edit-head">第 ' + (i + 1) + ' 条 <span class="zfmod-note">' + U.esc(it.item_key || '') + '</span>' +
          '<button class="zfmod-btn" data-it02-act="drop" data-it02-idx="' + i + '">删除</button></div>' +
          '<textarea data-it02-q placeholder="问：">' + U.esc(it.question || '') + '</textarea>' +
          '<textarea data-it02-a placeholder="答：">' + U.esc(it.answer || '') + '</textarea>' +
          '<input data-it02-src maxlength="200" placeholder="出处（可选）" value="' + U.esc(it.source || '') + '">' +
          '</div>';
      });
      h += '<div class="zfmod-foot"><button class="zfmod-btn" data-it02-act="add">再加一条</button>' +
        '<button class="zfmod-btn primary" data-it02-act="save">保存条目</button></div>';
      return h;
    }

    U.openModal(DRAWER, '问答对条目 · 第 ' + (bid.slice(0, 8)) + ' 块', bodyHtml());
    var modal = document.getElementById(DRAWER);
    if (!modal) return;

    function collect() {
      var out = [];
      /* 批次四十九修正：data-it02-idx 同时挂在行与行内删除按钮上，收集必须按 .it02-edit-item 行 */
      U.qa('.it02-edit-item', modal).forEach(function (row, i) {
        var q = row.querySelector('[data-it02-q]');
        var a = row.querySelector('[data-it02-a]');
        var s = row.querySelector('[data-it02-src]');
        out.push({
          item_key: bid + '-' + (i + 1),
          question: q ? q.value.trim() : '',
          answer: a ? a.value.trim() : '',
          source: s ? s.value.trim() : '',
          card_enabled: false
        });
      });
      return out;
    }

    modal.addEventListener('click', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('[data-it02-act]') : null;
      if (!el) return;
      var act = el.getAttribute('data-it02-act');
      if (act === 'add') {
        items = collect();
        items.push({ item_key: bid + '-' + (items.length + 1), question: '', answer: '', source: '', card_enabled: false });
        U.close(DRAWER);
        openEditor(bid, items);
        return;
      }
      if (act === 'drop') {
        var idx = parseInt(el.getAttribute('data-it02-idx'), 10);
        items = collect();
        items.splice(idx, 1);
        U.close(DRAWER);
        openEditor(bid, items);
        return;
      }
      if (act === 'save') {
        var list = collect();
        for (var i = 0; i < list.length; i++) {
          if (!list[i].question || !list[i].answer) { ZM.api.toast('第 ' + (i + 1) + ' 条问或答为空，先补齐'); return; }
        }
        el.disabled = true;
        ZM.api.API.call('fn_block_items_set', { p_block: bid, p_items: list }).then(function (r) {
          U.ext().block[bid] = Object.assign(U.ext().block[bid] || {}, { items: list });
          U.close(DRAWER);
          ZM.api.toast('已保存 ' + (r && r.count != null ? r.count : list.length) + ' 条问答对');
          renderList();
        }).catch(function (err) {
          el.disabled = false;
          ZM.api.toast('保存失败：' + (err && err.message ? err.message : '接口不可用'));
        });
      }
    });
  }

  ZM.define('it02', {
    init: function () {
      U = ZM.u;
      U.style('zfIt02Css',
        '.it02-list{margin:10px 18px 14px;padding-top:10px;border-top:1px dashed var(--line)}' +
        '.it02-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px}' +
        '.it02-item{border:1px solid var(--line);border-radius:10px;padding:9px 11px;margin-bottom:8px;background:var(--surface-2)}' +
        '.it02-q{font-size:12px;margin-bottom:4px}.it02-q b,.it02-a b{color:var(--green);margin-right:6px}' +
        '.it02-a{font-size:12px;color:var(--text)}' +
        '.it02-src,.it02-meta{font-size:11px;color:var(--muted);margin-top:4px}' +
        '.it02-edit-item{border:1px solid var(--line);border-radius:10px;padding:9px;margin-bottom:9px}' +
        '.it02-edit-head{display:flex;align-items:center;justify-content:space-between;font-size:12px;margin-bottom:6px}' +
        '.it02-edit-item textarea{width:100%;min-height:56px;border:1px solid var(--line);border-radius:8px;' +
        'background:var(--surface-2);color:var(--text);font-size:12px;padding:7px;margin-bottom:6px}' +
        '.it02-edit-item input{width:100%;border:1px solid var(--line);border-radius:8px;background:var(--surface-2);' +
        'color:var(--text);font-size:12px;padding:6px}');
      ZM.on('render', renderList);
      document.addEventListener('zf:node-open', renderList);
      U.onAct('it02', function (act, el) {
        var sec = el.closest('.knowledge-block[data-block-id]');
        if (act === 'edit' && sec) openEditor(sec.getAttribute('data-block-id'));
      });
      U.extLoad().then(renderList);
    }
  });
})();
