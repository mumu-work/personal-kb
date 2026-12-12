/* 批次四十二 B · IT-12：自测入口（挂在「问答对」区块与「原有检验标准」区块标题右侧）
   条件：问答对区块有条目才出按钮；检验标准区块常驻按钮（M3-F25 常驻动作区）。
   问答对自测：逐题看答案 → 自评会/不会；不评分、不留存、不落库。
   检验标准自测：按钮预留，功能不在本轮做（批次九十三）。 */
(function () {
  var ZM = window.ZF_MOD; if (!ZM) return;
  var U = ZM.u || {};
  var DRAWER = 'zfIt12Quiz';

  function itemsOf(bid) {
    var rec = U.ext().block[bid] || {};
    return Array.isArray(rec.items) ? rec.items : [];
  }

  function paint() {
    var page = document.getElementById('page-knowledge');
    if (!page || !page.classList.contains('active')) return;
    var ext = U.ext(); if (!ext.ready || ext.missing) return;
    var blocks = ZM.api.blocksOf(ZM.api.current.nodeId) || [];

    U.qa('#page-knowledge .knowledge-block[data-block-id]', page).forEach(function (sec) {
      var bid = sec.getAttribute('data-block-id');
      var b = null;
      for (var i = 0; i < blocks.length; i++) if (String(blocks[i].id) === String(bid)) b = blocks[i];
      if (!b) return;
      var btype = String(b.type || '');
      var actions = sec.querySelector('.block-actions');
      if (!actions) return;

      /* 问答对：有条目才出按钮 */
      if (btype === '问答对') {
        var items = itemsOf(bid);
        if (!items.length) {
          var oldQ = sec.querySelector('[data-it12-act="quiz"]');
          if (oldQ) oldQ.parentNode.removeChild(oldQ);
          return;
        }
        if (sec.querySelector('[data-it12-act="quiz"]')) return;
        var btnQ = document.createElement('button');
        btnQ.className = 'icon-btn small';
        btnQ.setAttribute('data-it12-act', 'quiz');
        btnQ.setAttribute('data-it12-block', bid);
        btnQ.title = '按这块问答对自测（不评分、不留存）';
        btnQ.innerHTML = '<span class="it12-txt">自测 ' + items.length + '</span>';
        actions.appendChild(btnQ);
        return;
      }

      /* 原有检验标准（原大纲）：常驻自测入口（M3-F25 常驻动作区），功能不在本轮做 */
      if (btype === '原大纲') {
        if (sec.querySelector('[data-it12-act="orig-quiz"]')) return;
        var btnO = document.createElement('button');
        btnO.className = 'icon-btn small';
        btnO.setAttribute('data-it12-act', 'orig-quiz');
        btnO.setAttribute('data-it12-block', bid);
        btnO.title = '自测（功能暂未开放）';
        btnO.innerHTML = '<span class="it12-txt muted">自测</span>';
        actions.appendChild(btnO);
        return;
      }
    });
  }

  function openQuiz(bid) {
    var items = itemsOf(bid).slice();
    if (!items.length) { ZM.api.toast('这块还没有问答对条目'); return; }
    var i = 0, shown = false, yes = 0, no = 0;

    function body() {
      if (i >= items.length) {
        return '<div class="it12-done"><strong>本轮 ' + items.length + ' 题</strong>' +
          '<div class="zfmod-note">自评：会 ' + yes + ' 题 · 还不会 ' + no + ' 题。结果只在本轮显示，不写入任何地方，也就不会变成评分。</div>' +
          '<div class="zfmod-foot"><button class="zfmod-btn" data-it12-act="again">再来一遍</button>' +
          '<button class="zfmod-btn primary" data-it12-act="close">结束</button></div></div>';
      }
      var it = items[i];
      var h = '<div class="zfmod-note">第 ' + (i + 1) + ' / ' + items.length + ' 题 · 自评不留存</div>' +
        '<div class="it12-q">' + U.esc(it.question || '') + '</div>';
      if (!shown) h += '<div class="zfmod-foot"><button class="zfmod-btn primary" data-it12-act="reveal">看答案</button></div>';
      else {
        h += '<div class="it12-a">' + U.esc(it.answer || '') + '</div>' +
          (it.source ? '<div class="it12-src">出处：' + U.esc(it.source) + '</div>' : '') +
          '<div class="zfmod-note">这一步是自我感知，不是评分：答得出就点「会」，答不出点「还不会」。</div>' +
          '<div class="zfmod-foot"><button class="zfmod-btn" data-it12-act="no">还不会</button>' +
          '<button class="zfmod-btn primary" data-it12-act="yes">会</button></div>';
      }
      return h;
    }

    function repaint() {
      var modal = document.getElementById(DRAWER);
      if (modal) {
        var bodyEl = modal.querySelector('.zfmod-body');
        if (bodyEl) bodyEl.innerHTML = body();
      }
    }

    U.openModal(DRAWER, '自测 · 逐题对照答案', body());
    var modal = document.getElementById(DRAWER);
    if (!modal) return;
    modal.addEventListener('click', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('[data-it12-act]') : null;
      if (!el) return;
      var act = el.getAttribute('data-it12-act');
      if (act === 'reveal') { shown = true; repaint(); return; }
      if (act === 'yes') { yes++; i++; shown = false; repaint(); return; }
      if (act === 'no') { no++; i++; shown = false; repaint(); return; }
      if (act === 'again') { i = 0; shown = false; yes = 0; no = 0; repaint(); return; }
      if (act === 'close') { U.close(DRAWER); return; }
    });
  }

  ZM.define('it12', {
    init: function () {
      U = ZM.u;
      U.style('zfIt12Css',
        '.it12-txt{font-size:11px;color:var(--green)}' +
        '.it12-txt.muted{color:var(--muted)}' +
        '.it12-q{font-size:15px;font-weight:600;margin:8px 0 14px;line-height:1.5}' +
        '.it12-a{font-size:13px;line-height:1.7;background:var(--surface-2);border:1px solid var(--line);' +
        'border-radius:10px;padding:10px 12px;margin-bottom:10px;white-space:pre-wrap}' +
        '.it12-src{font-size:11px;color:var(--muted);margin-bottom:10px}' +
        '.it12-done strong{display:block;font-size:14px;margin-bottom:6px}');
      ZM.on('render', paint);
      document.addEventListener('zf:node-open', paint);
      U.onAct('it12', function (act, el) {
        if (act === 'quiz') openQuiz(el.getAttribute('data-it12-block'));
        if (act === 'orig-quiz') ZM.api.toast('自测功能暂未开放，仅预留入口。');
      });
      U.extLoad().then(paint);
    }
  });
})();
