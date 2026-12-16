/* 知返 · IT-04（M4-F13）未连接提及页签 —— 纯前端、零 SQL
   口径来源：搭建师 #431 拆解表 IT-04。
   - 落点：关系页第三枚页签（批次三十一渲染的 #zfTabUnconnected 长期 disabled）→ 本条把它打开；
   - 派生：扫当前节点「非敏感区块」正文，命中其他节点的标题 / 编号 / 标签，且与该节点尚无关联 → 候选；
   - 一键建链走既有 fn_relation_create（跨模块协同）；忽略只记本机（不落库）。
   限制如实呈现：读数来自 v_blocks 全量（allBlocks 上限 500 条），超出上限时面板顶部明示可能漏项。

   批345（BUG-291 / M4-F13-③）口径收口：验收口径=「MVP 不显示或标『即将支持』且不可点」，
   而本模块此前主动把禁用页签打开并可点可扫，与验收冲突。本批按验收收口为默认态：
   页签保持 disabled、文案标「未连接提及（即将支持）」、不绑点击、不注入候选面板。
   功能本体一行未删——在加载本模块之前置 window.ZF_IT04_ENABLE = true 即恢复原启用行为
   （届时是否正式纳入需求由用户拍板，见批345 交付评论）。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM) return;
  var U = ZM.u || {};
  var PANEL_ID = 'zfIt04Panel';
  var BLOCK_LIMIT = 500;
  var TYPE = '跨模块协同';

  /* 批345（BUG-291）：功能开关——默认按验收口径关闭（页签禁用+「即将支持」）；
     读取发生在每次调用时，加载后补置 flag 再触发任意渲染即可生效，无需重载页面 */
  function featureOn() { return window.ZF_IT04_ENABLE === true; }

  U.style('zfmod-it04-style',
    '#zfIt04Panel .it04-head{display:flex;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap}' +
    '#zfIt04Panel .it04-head small{color:var(--text-3,#6b7280);font-size:12px}' +
    '#zfIt04Panel .it04-row{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border:1px solid var(--line,#e5e7eb);border-radius:10px;margin-bottom:8px;background:var(--surface,#fff)}' +
    '#zfIt04Panel .it04-row .it04-copy{flex:1;min-width:0}' +
    '#zfIt04Panel .it04-row strong{display:block;font-size:13px;color:var(--text,#111827)}' +
    '#zfIt04Panel .it04-row p{margin:3px 0 0;font-size:12px;color:var(--text-3,#6b7280);line-height:1.6;word-break:break-word}' +
    '#zfIt04Panel .it04-tag{display:inline-block;font-size:11px;padding:1px 7px;border-radius:999px;background:var(--surface-2,#f3f4f6);color:var(--text-3,#6b7280);margin-right:6px}' +
    '#zfIt04Panel .it04-row .zfmod-btn{flex:none}' +
    '@media(max-width:640px){#zfIt04Panel .it04-row{flex-direction:column}#zfIt04Panel .it04-row .zfmod-btn{align-self:flex-end}}');

  function ignoredMap() { return U.localGet('it04.ignored', {}) || {}; }
  function isIgnored(nodeId, otherId) {
    var m = ignoredMap();
    return (m[nodeId] || []).indexOf(String(otherId)) >= 0;
  }
  function addIgnore(nodeId, otherId) {
    var m = ignoredMap();
    m[nodeId] = (m[nodeId] || []).concat([String(otherId)]);
    U.localSet('it04.ignored', m);
  }

  /* 命中键：标题 / 编号 / 标签（标签按 nodes.tags 的字符串数组）。少于 2 个字符的键不参与，避免噪声 */
  function keysOf(n) {
    var out = [];
    var t = String(n.title || '').trim();
    if (t.length >= 2) out.push({ k: t, kind: '标题' });
    var num = String(n.number || '').trim();
    if (num.length >= 2) out.push({ k: num, kind: '编号' });
    (n.tags || []).forEach(function (tg) {
      var s = String(tg || '').trim();
      if (s.length >= 2) out.push({ k: s, kind: '标签' });
    });
    return out;
  }

  function relatedSet(nodeId) {
    var set = {};
    (ZM.api.D.relations || []).forEach(function (r) {
      if (r.from_node === nodeId) set[String(r.to_node)] = true;
      if (r.to_node === nodeId) set[String(r.from_node)] = true;
    });
    return set;
  }

  function derive(nodeId) {
    var nodes = (ZM.api.D.active || []).filter(function (n) {
      return n && !n.deleted_at && String(n.id) !== String(nodeId);
    });
    var related = relatedSet(nodeId);
    var ignored = ignoredMap()[nodeId] || [];
    var myBlocks = U.blocks(nodeId).filter(function (b) { return !b.is_sensitive; });
    var hits = [];
    var scannedBlocks = 0;
    (ZM.api.D.active || []).forEach(function (n) { scannedBlocks += (U.blocks(n.id) || []).length; });

    nodes.forEach(function (n) {
      if (related[String(n.id)] || ignored.indexOf(String(n.id)) >= 0) return;
      var keys = keysOf(n);
      if (!keys.length) return;
      var found = null;
      for (var i = 0; i < myBlocks.length && !found; i++) {
        var b = myBlocks[i];
        if (String(b.type || '') === '来源') continue; /* 来源区块是出处信息，命中不算「正文提及」 */
        var text = U.textOf(b.content);
        if (!text) continue;
        for (var j = 0; j < keys.length; j++) {
          var pos = text.indexOf(keys[j].k);
          if (pos >= 0) {
            var from = Math.max(0, pos - 12);
            found = { key: keys[j].k, kind: keys[j].kind, block: b, snippet: (from > 0 ? '…' : '') + text.slice(from, pos + keys[j].k.length + 14) + '…' };
            break;
          }
        }
      }
      if (found) hits.push({ node: n, hit: found });
    });
    return { hits: hits, scannedBlocks: scannedBlocks, myBlockCount: myBlocks.length };
  }

  function panelBody(nodeId) {
    var n = U.nodeOf(nodeId);
    if (!n) return '<div class="zfmod-empty">先在左侧选中一个节点。</div>';
    var d = derive(nodeId);
    var over = d.scannedBlocks >= BLOCK_LIMIT;
    var head = '<div class="it04-head"><span>当前节点：<strong>' + U.esc((n.number ? n.number + ' ' : '') + n.title) + '</strong></span>' +
      '<small>扫了 ' + d.myBlockCount + ' 条本节点正文（全库已载入 ' + d.scannedBlocks + ' 条区块）</small>' +
      '<button type="button" class="zfmod-btn" data-it04-act="refresh">重算</button></div>' +
      (over ? '<div class="zfmod-note">区块读取已到 allBlocks 上限 ' + BLOCK_LIMIT + ' 条，超出部分的提及不会被扫到；需要全量请等 fn_search 接口。</div>' : '') +
      '<div class="zfmod-note">命中口径：本节点非敏感区块正文里出现了其他节点的标题 / 编号 / 标签，且与该节点之间尚没有关联记录。候选只在本机派生，不写库。</div>';
    if (!d.hits.length) {
      return head + '<div class="zfmod-empty">没有未连接的提及。正文提到的节点都已有关系，或没有命中任何其他节点的标题 / 编号 / 标签。</div>';
    }
    var rows = d.hits.map(function (h, i) {
      return '<div class="it04-row" data-it04-row="' + U.esc(h.node.id) + '">' +
        '<div class="it04-copy"><strong>' + U.esc((h.node.number ? h.node.number + ' ' : '') + h.node.title) + '</strong>' +
        '<p><span class="it04-tag">' + U.esc(h.hit.kind) + '</span><span class="it04-tag">' + U.esc(h.hit.block.type || '区块') + '</span>' +
        U.esc(h.hit.snippet) + '</p></div>' +
        '<button type="button" class="zfmod-btn primary" data-it04-act="link" data-it04-to="' + U.esc(h.node.id) + '">建立关联</button>' +
        '<button type="button" class="zfmod-btn" data-it04-act="ignore" data-it04-to="' + U.esc(h.node.id) + '">忽略</button>' +
        '</div>';
    }).join('');
    return head + rows + '<div class="zfmod-note">「建立关联」写入的是既有 fn_relation_create，类型固定「' + TYPE + '」，说明里标注来源为未连接提及。</div>';
  }

  function paint(nodeId) {
    var panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    panel.innerHTML = panelBody(nodeId);
  }

  /* 切换到本页签：点自家页签时冻结页的静态监听收不到，这里自己搬 active 与面板可见性 */
  function switchTo() {
    if (!featureOn()) return; /* 批345：验收口径下页签禁用，切换不生效 */
    var root = document.getElementById('page-relations');
    var tab = document.getElementById('zfTabUnconnected');
    if (root) {
      U.qa('[data-tab-group="relations"]', root).forEach(function (b) { b.classList.toggle('active', b === tab); });
      U.qa('[data-tab-panel="relations"]', root).forEach(function (pnl) {
        pnl.hidden = String(pnl.getAttribute('data-tab-panel-id')) !== 'unconnected';
      });
    }
    paint(ZM.api.current.nodeId);
  }

  /* 批345（BUG-291）：验收口径下的页签终态——保持禁用、标「即将支持」、摘掉 it04 接管痕迹。
     幂等：冻结页重绘 / 每次 render 都调用本函数，始终收敛到同一状态 */
  function enforceDisabled(tab) {
    tab.disabled = true;
    tab.setAttribute('aria-disabled', 'true');
    tab.setAttribute('data-zf-tab-disabled', '1');
    tab.innerHTML = '<span>未连接提及（即将支持）</span>';
    tab.title = '该能力按验收口径暂缓开放（即将支持）';
  }

  /* 页签：把冻结页渲染出来的 disabled 占位打开，并补一块 data-tab-panel 面板 */
  function ensureTab() {
    var relRoot = document.getElementById('page-relations');
    if (!relRoot) return null;
    var tab = document.getElementById('zfTabUnconnected');
    /* 批345：验收口径下无论页签是否已渲染都不注入面板（绿侧首轮曾漏：页签未渲染时穿透到面板创建分支） */
    if (!featureOn()) { if (tab) enforceDisabled(tab); return null; }
    if (tab) {
      if (tab.disabled || tab.getAttribute('data-zf-tab-disabled')) {
        tab.disabled = false;
        tab.removeAttribute('aria-disabled');
        tab.removeAttribute('data-zf-tab-disabled');
        tab.innerHTML = '<span>未连接提及</span>';
        tab.setAttribute('data-tab-group', 'relations');
        tab.setAttribute('data-tab-target', 'unconnected');
        /* 冻结页的页签监听只绑了加载时已存在的按钮（本页签是运行时补的），所以自己接管切换 */
        tab.setAttribute('data-it04-act', 'tab');
        tab.classList.add('subnav-btn');
        tab.title = '正文提到却还没有关联的节点';
      }
      /* 触发时还要先挂上属性（页面重绘可能换掉整个 .subnav）；属性会被重建丢掉，所以直接绑监听 */
      if (!tab.getAttribute('data-tab-target')) tab.setAttribute('data-tab-target', 'unconnected');
      if (!tab.getAttribute('data-tab-group')) tab.setAttribute('data-tab-group', 'relations');
      if (!tab.getAttribute('data-it04-act')) tab.setAttribute('data-it04-act', 'tab');
      if (!tab.__it04Bound) {
        tab.__it04Bound = true;
        tab.addEventListener('click', function (e) {
          if (e && e.preventDefault) e.preventDefault();
          switchTo();
        });
      }
    }
    var panel = document.getElementById(PANEL_ID);
    if (!panel) {
      panel = document.createElement('div');
      panel.id = PANEL_ID;
      panel.setAttribute('data-tab-panel', 'relations');
      panel.setAttribute('data-tab-panel-id', 'unconnected');
      panel.hidden = true;
      panel.className = 'panel';
      panel.style.padding = '16px 18px';
      var pendingPanel = relRoot.querySelector('[data-tab-panel-id="pending"]');
      if (pendingPanel && pendingPanel.parentNode) pendingPanel.parentNode.insertBefore(panel, pendingPanel.nextSibling);
      else relRoot.appendChild(panel);
    }
    return panel;
  }

  function render() {
    var panel = ensureTab();
    if (!panel) return;
    var nodeId = ZM.api.current.nodeId;
    if (!nodeId) { panel.innerHTML = '<div class="zfmod-empty">先打开一个节点，再回来看看它的未连接提及。</div>'; return; }
    paint(nodeId);
  }

  ZM.define('it04', {
    init: function (api) {
      U = ZM.u;
      U.onAct('it04', function (act, el) {
        var nodeId = ZM.api.current.nodeId;
        if (act === 'tab') { switchTo(); return; }
        if (act === 'refresh') { paint(nodeId); api.toast('已按当前数据重算'); return; }
        if (act === 'ignore') {
          addIgnore(nodeId, el.getAttribute('data-it04-to'));
          paint(nodeId);
          api.toast('已忽略这条提及（只记本机，不改库）');
          return;
        }
        if (act === 'link') {
          var to = el.getAttribute('data-it04-to');
          if (!nodeId || !to) { api.toast('先选中节点'); return; }
          if (el.getAttribute('data-it04-busy')) return;
          el.setAttribute('data-it04-busy', '1');
          el.disabled = true;
          ZM.api.API.createRelation({ from: nodeId, to: to, type: TYPE, note: '由「未连接提及」一键建链' })
            .then(function () {
              api.toast('已建立关联：' + U.label(nodeId) + ' → ' + U.label(to));
              return ZM.api.refresh();
            })
            .catch(function (e) {
              api.toast('关联未建立（' + ((e && e.message) || '接口未就绪') + '）');
            })
            .then(function () { el.removeAttribute('data-it04-busy'); el.disabled = false; });
        }
      });
      ZM.on('render', function () { try { render(); } catch (e) { console.error('[it04]', e); } });
      document.addEventListener('zf:node-open', function () { try { render(); } catch (e) { console.error('[it04]', e); } });
    }
  });
})();
