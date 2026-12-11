/* 批次四十二 B · IT-10：node_role 索引页（详情可选枚举 + 徽标 + 口径说明）
   数据：读 v_node_ext.node_role，写 fn_node_role_set；SQL #19 未执行时只读降级，不显示假控件。 */
(function () {
  var ZM = window.ZF_MOD; if (!ZM) return;
  var U = ZM.u || {};
  var BAR = 'zfIt10Bar';

  function curNode() { return ZM.api.current.nodeId; }

  function paint() {
    var page = document.getElementById('page-knowledge');
    if (!page || !page.classList.contains('active')) return;
    var nid = curNode(); if (!nid) return;
    var ext = U.ext(); if (!ext.ready || ext.missing) return;

    var bar = document.getElementById(BAR);
    if (!bar) {
      bar = document.createElement('div');
      bar.id = BAR;
      bar.className = 'zfmod-bar';
      var host = page.querySelector('.page-head') || page;
      host.appendChild(bar);
    }
    var rec = ext.node[nid];
    var role = (rec && rec.node_role) || '普通';
    bar.innerHTML =
      '<span class="zfmod-tag' + (role === '索引页' ? ' warn' : '') + '">' +
      (role === '索引页' ? '索引页 · 不计入进度' : '普通节点') + '</span>' +
      '<label class="zfmod-note">节点类型 <select class="zfmod-select" data-it10-role>' +
      '<option value="普通"' + (role === '普通' ? ' selected' : '') + '>普通</option>' +
      '<option value="索引页"' + (role === '索引页' ? ' selected' : '') + '>索引页（只放链接清单，不计进度）</option>' +
      '</select></label>';

    var sel = bar.querySelector('[data-it10-role]');
    if (sel && !sel.__bound) {
      sel.__bound = true;
      sel.addEventListener('change', function () {
        var v = sel.value;
        sel.disabled = true;
        ZM.api.API.call('fn_node_role_set', { p_node: nid, p_role: v }).then(function () {
          ZM.api.toast(v === '索引页' ? '已标为索引页，首页进度与掌握不再计入它' : '已改回普通节点');
          return ZM.api.refresh();
        }).catch(function (e) {
          sel.disabled = false;
          sel.value = role;
          ZM.api.toast('保存失败：' + (e && e.message ? e.message : '接口不可用'));
        });
      });
    }
  }

  ZM.define('it10', {
    init: function () {
      U = ZM.u;
      U.style('zfIt10Css',
        '.zfmod-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 12px;padding:8px 12px;' +
        'border:1px solid var(--line);border-radius:10px;background:var(--surface)}' +
        '.zfmod-bar .zfmod-select{border:1px solid var(--line);border-radius:8px;background:var(--surface-2);' +
        'color:var(--text);font-size:12px;padding:4px 8px}' +
        '.zfmod-tag{font-size:11px;padding:2px 8px;border-radius:999px;background:var(--green-soft);color:var(--green)}' +
        '.zfmod-tag.warn{background:#fff4e5;color:#9a5b00}');
      ZM.on('render', paint);
      document.addEventListener('zf:node-open', paint);
      U.extLoad().then(paint);
    }
  });
})();
