/* 知返 · IT-13 结构热度（ref_count）—— 纯前端、零 SQL
   口径来源：搭建师 #431 拆解表 IT-13。
   - 不落字段：每次按 v_relations 现算「被引用次数」（节点入边数）；
   - 只作「结构热度」列表的排序依据，默认全局关闭（localStorage），关着就不出排名；
   - 榜上只有节点标题与计数，不出现任何区块正文 —— 关系表无区块来源字段，
     因此无法再按区块敏感属性逐条排除，这一点在面板里如实写明。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM) return;
  var U = ZM.u || {};

  U.style('zfmod-it13-style',
    '#zfHeatPanel{margin:0 0 14px}' +
    '#zfHeatPanel .heat-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}' +
    '#zfHeatPanel .heat-head strong{font-size:13px;color:var(--text,#111827)}' +
    '#zfHeatPanel .heat-head small{flex:1;min-width:0;font-size:12px;color:var(--text-3,#6b7280)}' +
    '#zfHeatPanel .heat-list{margin-top:10px;display:flex;flex-direction:column;gap:6px}' +
    '#zfHeatPanel .heat-row{display:flex;align-items:center;gap:8px;font-size:12px;padding:6px 10px;border:1px solid var(--line,#e5e7eb);border-radius:8px;background:var(--surface,#fff)}' +
    '#zfHeatPanel .heat-row .heat-rank{width:20px;color:var(--text-3,#6b7280);font-weight:600}' +
    '#zfHeatPanel .heat-row .heat-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer}' +
    '#zfHeatPanel .heat-row .heat-name:hover{text-decoration:underline}' +
    '#zfHeatPanel .heat-row .heat-count{font-weight:600;color:var(--blue,#2563eb)}');

  function isOn() { return U.localGet('it13.on', false) === true; }
  function setOn(v) { U.localSet('it13.on', !!v); }

  function rank() {
    var nodes = (ZM.api.D.active || []);
    var map = {};
    nodes.forEach(function (n) { map[String(n.id)] = { n: n, c: 0 }; });
    (ZM.api.D.relations || []).forEach(function (r) {
      var t = map[String(r.to_node)];
      if (!t) return;
      if (String(r.from_node) === String(r.to_node)) return;
      t.c += 1;
    });
    var arr = Object.keys(map).map(function (k) { return map[k]; });
    arr.sort(function (a, b) {
      if (b.c !== a.c) return b.c - a.c;
      return String(a.n.title || '').localeCompare(String(b.n.title || ''));
    });
    return arr;
  }

  function body() {
    var on = isOn();
    var head = '<div class="heat-head"><strong>结构热度</strong>' +
      '<small>按关联入边现算，不落字段；默认关闭，关闭时不显示任何排名。</small>' +
      '<button type="button" class="zfmod-btn' + (on ? '' : ' primary') + '" data-it13-act="toggle">' + (on ? '关闭结构热度' : '显示结构热度') + '</button></div>';
    if (!on) {
      return head + '<div class="zfmod-note">排序即排名：这里按「被引用次数」从高到低排，可能被读成重要性评价。默认关掉，需要时再打开。</div>';
    }
    var arr = rank();
    var withRefs = arr.filter(function (x) { return x.c > 0; }).slice(0, 10);
    if (!withRefs.length) return head + '<div class="zfmod-empty">当前没有任何关联入边，结构热度为空。</div>';
    var rows = withRefs.map(function (x, i) {
      return '<div class="heat-row"><span class="heat-rank">' + (i + 1) + '</span>' +
        '<span class="heat-name" data-it13-act="go" data-it13-node="' + U.esc(x.n.id) + '" title="' + U.esc((x.n.number ? x.n.number + ' ' : '') + x.n.title) + '">' +
        U.esc((x.n.number ? x.n.number + ' ' : '') + x.n.title) + '</span>' +
        '<span class="heat-count">' + x.c + '</span></div>';
    }).join('');
    return head + '<div class="heat-list">' + rows + '</div>' +
      '<div class="zfmod-note">口径：节点被其他节点引用的次数（入边数），自环不计。v_relations 不含区块来源字段，无法再按区块敏感属性逐条排除；本榜不出现任何区块内容。</div>';
  }

  function ensure() {
    var relRoot = document.getElementById('page-relations');
    if (!relRoot) return;
    var overview = relRoot.querySelector('[data-tab-panel-id="overview"]');
    if (!overview) return;
    var panel = document.getElementById('zfHeatPanel');
    if (!panel) {
      panel = document.createElement('section');
      panel.id = 'zfHeatPanel';
      panel.className = 'panel';
      panel.style.padding = '14px 18px';
      overview.insertBefore(panel, overview.firstChild);
    }
    panel.innerHTML = body();
  }

  ZM.define('it13', {
    init: function (api) {
      U.onAct('it13', function (act, el) {
        if (act === 'toggle') { setOn(!isOn()); ensure(); api.toast(isOn() ? '已显示结构热度（本机设置）' : '已关闭结构热度'); return; }
        if (act === 'go') { var id = el.getAttribute('data-it13-node'); if (id) api.openNode(id); }
      });
      ZM.on('render', function () { try { ensure(); } catch (e) { console.error('[it13]', e); } });
    }
  });
})();
