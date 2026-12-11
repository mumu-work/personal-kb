/* 知返 · IT-05＋IT-06 图谱入口与形态契约 —— 纯前端、零 SQL
   口径来源：搭建师 #431 拆解表 IT-05＋IT-06。
   - 入口：首页一条窄条（不占 M1-F01 六项卡）+ 节点页「关联知识」区块动作区；
   - 形态：只画当前节点 ±1 跳的浮层，可随时关闭，不常驻遮挡正文；
   - 契约：不新增任何 data-route / 导航项（16 个路由保持原样），数据只取 v_relations + v_nodes；
   - 敏感：浮层只出节点标题与关系类型，永不出现区块正文。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM) return;
  var U = ZM.u || {};

  U.style('zfmod-it05-style',
    '.zf-graph-strip{display:flex;align-items:center;gap:10px;padding:10px 14px;margin:0 0 18px;border:1px solid var(--line,#e5e7eb);border-radius:12px;background:var(--surface,#fff);flex-wrap:wrap}' +
    '.zf-graph-strip .zf-graph-copy{flex:1;min-width:0;font-size:12px;color:var(--text-3,#6b7280)}' +
    '.zf-graph-strip .zf-graph-copy strong{display:block;font-size:13px;color:var(--text,#111827);margin-bottom:2px}' +
    '.zf-graph-strip .zfmod-btn{flex:none}' +
    '#zfIt05Graph .it05-legend{display:flex;gap:12px;flex-wrap:wrap;font-size:12px;color:var(--text-3,#6b7280)}' +
    '#zfIt05Graph .it05-legend span{display:inline-flex;align-items:center;gap:6px}' +
    '#zfIt05Graph .it05-dot{width:10px;height:10px;border-radius:50%;display:inline-block}' +
    '#zfIt05Graph .it05-canvas{width:100%;border:1px solid var(--line,#e5e7eb);border-radius:12px;background:var(--surface-2,#f8fafc);overflow:hidden}' +
    '#zfIt05Graph .it05-list{display:flex;flex-direction:column;gap:6px}' +
    '#zfIt05Graph .it05-item{display:flex;align-items:center;gap:8px;font-size:12px;padding:6px 8px;border:1px solid var(--line,#e5e7eb);border-radius:8px;background:var(--surface,#fff)}' +
    '#zfIt05Graph .it05-item .it05-dir{font-weight:600;color:var(--text-3,#6b7280);width:16px;text-align:center}' +
    '#zfIt05Graph .it05-item .it05-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '#zfIt05Graph .it05-item .zfmod-btn{flex:none}');

  function centerNodeId() {
    var id = ZM.api.current.nodeId;
    if (id && U.nodeOf(id)) return id;
    var first = (ZM.api.D.active || [])[0];
    return first ? first.id : null;
  }

  function graphHtml(nodeId) {
    var n = U.nodeOf(nodeId);
    if (!n) return '<div class="zfmod-empty">当前没有节点可画。</div>';
    var hops = U.hops(nodeId, 1);
    var head = '<div class="it05-legend">' +
      '<span><i class="it05-dot" style="background:var(--green,#15803d)"></i>当前节点</span>' +
      '<span><i class="it05-dot" style="background:var(--blue,#2563eb)"></i>下游 / 出边</span>' +
      '<span><i class="it05-dot" style="background:var(--amber,#d97706)"></i>上游 / 入边</span>' +
      '<span>只画 ±1 跳 · 点击邻节点可直接跳转</span></div>';
    if (!hops.length) {
      return head + '<div class="zfmod-empty">当前节点还没有任何关联。<br>先到「关联知识」建立关联，图谱就会有边。</div>';
    }
    var W = 800, H = 460, cx = W / 2, cy = H / 2, R = 170;
    var pos = {};
    var max = Math.min(hops.length, 12);
    for (var i = 0; i < max; i++) {
      var ang = (Math.PI * 2 * i) / max - Math.PI / 2;
      pos[i] = { x: cx + R * Math.cos(ang) * 1.55, y: cy + R * Math.sin(ang) };
    }
    var edges = '', dots = '';
    hops.slice(0, max).forEach(function (h, i) {
      var p = pos[i];
      var outgoing = h.rel && h.rel.from_node === nodeId;
      var color = outgoing ? 'var(--blue,#2563eb)' : 'var(--amber,#d97706)';
      var x1 = cx, y1 = cy, x2 = p.x, y2 = p.y;
      /* 箭头缩到圆外：按方向把端点往圆内收 34px */
      var dx = x2 - x1, dy = y2 - y1, len = Math.sqrt(dx * dx + dy * dy) || 1;
      var x1s = x1 + dx / len * 40, y1s = y1 + dy / len * 28;
      var x2s = x2 - dx / len * 44, y2s = y2 - dy / len * 32;
      edges += '<line x1="' + x1s + '" y1="' + y1s + '" x2="' + x2s + '" y2="' + y2s + '" stroke="' + color + '" stroke-width="1.4" opacity=".65"/>';
      var mx = (x1s + x2s) / 2, my = (y1s + y2s) / 2;
      edges += '<text x="' + mx + '" y="' + (my - 4) + '" text-anchor="middle" font-size="11" fill="#6b7280">' + U.esc(String(h.type || '').slice(0, 10)) + '</text>';
      var label = U.label(h.node);
      if (label.length > 16) label = label.slice(0, 15) + '…';
      dots += '<g class="it05-neighbor" data-it05-act="go" data-it05-node="' + U.esc(h.node) + '" style="cursor:pointer">' +
        '<circle cx="' + p.x + '" cy="' + p.y + '" r="30" fill="' + color + '" opacity=".14"/>' +
        '<circle cx="' + p.x + '" cy="' + p.y + '" r="5" fill="' + color + '"/>' +
        '<text x="' + p.x + '" y="' + (p.y + 48) + '" text-anchor="middle" font-size="12" fill="#374151">' + U.esc(label) + '</text>' +
        '</g>';
    });
    var svg = '<div class="it05-canvas"><svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="当前节点一跳关系图">' +
      edges + dots +
      '<circle cx="' + cx + '" cy="' + cy + '" r="34" fill="var(--green,#15803d)" opacity=".16"/>' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="7" fill="var(--green,#15803d)"/>' +
      '<text x="' + cx + '" y="' + (cy + 54) + '" text-anchor="middle" font-size="13" font-weight="600" fill="#111827">' + U.esc((n.number ? n.number + ' ' : '') + n.title).slice(0, 24) + '</text>' +
      '</svg></div>';
    var extra = hops.length > max ? '<div class="zfmod-note">还有 ' + (hops.length - max) + ' 条一跳关系没画（单图最多 ' + max + ' 个邻节点），完整清单见下方。</div>' : '';
    var list = '<div class="it05-list">' + hops.map(function (h) {
      var outgoing = h.rel && h.rel.from_node === nodeId;
      return '<div class="it05-item"><span class="it05-dir">' + (outgoing ? '→' : '←') + '</span>' +
        '<span class="it05-name">' + U.esc(U.label(h.node)) + ' · ' + U.esc(h.type || '') + '</span>' +
        '<button type="button" class="zfmod-btn" data-it05-act="go" data-it05-node="' + U.esc(h.node) + '">打开</button></div>';
    }).join('') + '</div>';
    return head + svg + extra + list + '<div class="zfmod-note">浮层只显示节点标题与关系类型；敏感区块的正文不会出现在这里。关闭浮层即可回到正文，页面不做常驻遮挡。</div>';
  }

  function openGraph(nodeId) {
    U.openModal('zfIt05Graph', '关系图谱 · ' + (U.label(nodeId) || '当前节点'), graphHtml(nodeId));
  }

  /* 首页窄条：不新增卡片位、不新增导航 */
  function ensureHomeStrip() {
    var dash = document.getElementById('page-dashboard');
    if (!dash) return;
    var strip = document.getElementById('zfGraphStrip');
    if (!strip) {
      var hero = dash.querySelector('.hero');
      if (!hero || !hero.parentNode) return;
      strip = document.createElement('div');
      strip.id = 'zfGraphStrip';
      strip.className = 'zf-graph-strip';
      hero.parentNode.insertBefore(strip, hero.nextSibling);
    }
    var n = U.nodeOf(centerNodeId());
    strip.innerHTML = '<div class="zf-graph-copy"><strong>关系图谱</strong>' +
      (n ? ('从「' + U.esc((n.number ? n.number + ' ' : '') + n.title) + '」出发，只看 ±1 跳') : '先在知识页选中一个节点') +
      '</div><button type="button" class="zfmod-btn primary" data-it05-act="open">打开图谱</button>';
  }

  /* 节点页入口：挂在「关联知识」区块动作区（M3 局部关系落点） */
  function ensureNodeEntry() {
    var sec = document.getElementById('block-relations');
    if (!sec) return;
    var acts = sec.querySelector('.block-actions');
    if (!acts) return;
    var btn = acts.querySelector('[data-it05-act="open"]');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm btn-ghost';
      btn.setAttribute('data-it05-act', 'open');
      btn.innerHTML = '<span>关系图谱</span>';
      acts.appendChild(btn);
    }
    btn.disabled = !centerNodeId();
    btn.title = '只画当前节点 ±1 跳';
  }

  ZM.define('it05', {
    init: function (api) {
      U.onAct('it05', function (act, el) {
        if (act === 'open') { var id = centerNodeId(); if (!id) { api.toast('先选中一个节点'); return; } openGraph(id); return; }
        if (act === 'go') {
          var nid = el.getAttribute('data-it05-node');
          if (!nid) return;
          U.close('zfIt05Graph');
          api.openNode(nid);
        }
      });
      ZM.on('render', function () { try { ensureHomeStrip(); ensureNodeEntry(); } catch (e) { console.error('[it05]', e); } });
      document.addEventListener('zf:node-open', function () { try { ensureNodeEntry(); } catch (e) { console.error('[it05]', e); } });
    }
  });
})();
