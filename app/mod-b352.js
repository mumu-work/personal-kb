/* 知返 · 批次三五二（BUG-293 全库体检条带分组计数可点开明细 + BUG-294 右侧栏容器与快照卡响应式）
   零 SQL、零 index.html 改动、零写请求（全部只读既有 D 缓存与既有 DOM）。

   BUG-293（M1-F12 全库体检，外部报告复核属实）：
     事实：app.js 的 zoCov()（约 L6195-6213）把体检条带整段渲染成纯文本 innerHTML，
           没有任何点击绑定；验收要求「各分类计数可点开明细」→ 计数点不开，验收不成立。
     本模块：复用现有 D 缓存（fn_stats / D.active / D.materials / D.pending），不新增任何接口。
       · 把 7 个分组计数（关联节点 / 引用资料 / 整理中 / 待确认 / 未学 / 在学 / 能讲清）
         渲染成可点 chip（计数数字与 zoCov 同源同值，不改口径）；
       · 点计数 → ZM.u.openModal 打开该类明细清单（沿用既有弹层骨架与配色，不另造样式体系）；
       · 明细条目名可点：节点类 → openNode 打开对应节点；资料类 → 跳资料库并展开该条资料正文；
         待确认类 → 跳待确认清单（有 nodeId 则直接开节点）。
     时序注意：zoCov() 在 renderAll() 的 setTimeout(0) 里执行，晚于 emit('render')，
       故「只在 render 钩子里改一次」会被 b13Fix() 覆写回纯文本。
       因此本模块用 MutationObserver + data-zf-b352 标记做幂等重铺：仅当条带被换成非本模块
       结构时才重铺，标记留在元素上（innerHTML 覆写不影响 dataset），不会自激循环。

   BUG-294（M3-F24 右侧栏容器，外部报告复核属实）：
     事实 ①：320px 视口下「状态与快照」页出现文档级横向滚动（scrollWidth 360 > clientWidth 312），
             根源 .snapshot-card 的固定 344px 宽度撑破容器；
     事实 ②：1440px 视口模块页右栏实测 325.6px，越过验收区间 280–320 上限
             （.module-home-grid 列模板 776.406 + 325.594 + 间距 18）。
     修法：快照卡改 max-width:100% 响应式收缩（并给栅格轨道补 min-width:0）；
           右栏列宽在 ≥1081px 时钳到 320px。
     不破坏（明确不动的既有拍板项）：
       · ≤1380px 收起大纲（用户拍板，决策卡 7719842958358399943）——本模块不碰 .outline-panel / .knowledge-layout；
       · ≤1080px .module-home-grid 单列规则——右列钳制用 @media(min-width:1081px) 包住，不覆盖单列；
       · 批次65 已验的 1440 第三列 sticky 布局——只改栅格列模板，不动 sticky/定位属性。

   BUG-324（批419，M3-F24 验收②「320px 无横向滚动」）：
     事实①：320px 模块页文档级横向滚动 +6px——≤1080 单列规则 `grid-template-columns:1fr`
             轨道下限为子项 min-content（实测 310.4px）超过 288px 内容盒；
     事实②：320px 节点页 +29px——.module-banner 弹性行 min-width:auto 不收缩
             （copy 124 + meta 138 + gap 20 + padding 48 = 330 > 288）。
     修法（同在 injectStyle，零 index.html 改动）：≤1080 补 minmax(0,1fr)、
     ≤780 .module-banner 补 flex-wrap:wrap + .module-banner-copy{min-width:0}；
     360/768/1440 布局零变化（规则只在溢出才生效的窗口内改写）。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD; if (!ZM || !ZM.define) return;
  var U = ZM.u || {};
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function D() { return (ZM.api && ZM.api.D) || {}; }
  function esc(s) {
    if (U && typeof U.esc === 'function') return U.esc(s);
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ---------- 兜底：基座 mod-core 未就绪时自建最小弹层（DOM 形状与基座一致） ----------
     背景：ZM.u 由 app/mod-core.js 创建（`var U = ZM.u = {}`），app.js 基座不带 u。
     实测存在模块脚本加载挂起（17/58 未就绪）的情况——一旦 mod-core 未就绪，
     U.openModal / U.style 均不存在，BUG-293 的「计数→明细清单→跳转」链路会整条断掉。
     故本模块自带同构兜底：同样的 .zfmod-backdrop/.zfmod-modal/.zfmod-body 结构与配色，
     基座在位时完全走基座（不改既有行为），不在位时才用兜底。 */
  function hasBaseModal() { return !!(U && typeof U.openModal === 'function'); }
  function localStyle(id, css) {
    var el = document.getElementById(id);
    if (!el) {
      el = document.createElement('style');
      el.id = id;
      (document.head || document.documentElement).appendChild(el);
    }
    el.textContent = css;
  }
  function localOpenModal(id, title, bodyHtml) {
    var old = document.getElementById(id);
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var wrap = document.createElement('div');
    wrap.className = 'zfmod-backdrop';
    wrap.id = id;
    wrap.innerHTML = '<div class="zfmod-modal" role="dialog" aria-modal="true" aria-labelledby="' + esc(id) + '-t">'
      + '<div class="zfmod-head"><h2 id="' + esc(id) + '-t">' + esc(title) + '</h2>'
      + '<button type="button" class="zfmod-x" data-zf-b352-act="close" aria-label="关闭">×</button></div>'
      + '<div class="zfmod-body">' + (bodyHtml || '') + '</div></div>';
    wrap.addEventListener('click', function (e) { if (e.target === wrap) closeModal(); });
    (document.body || document.documentElement).appendChild(wrap);
    return wrap;
  }

  /* ==================== BUG-294：布局钳制（CSS 注入，index.html 冻结不动） ==================== */
  function injectStyle() {
    var css =
      /* 体检条带：chip 化后的可点计数（保持在原 span 内，不改条带自身的 flex 结构） */
      '.zf352-wrap{line-height:2;word-break:break-word}'
      + '.zf352-chip{display:inline-block;vertical-align:baseline;margin:0 1px;padding:1px 7px;'
      + 'border:1px solid var(--line,#e3e6df);border-radius:999px;background:var(--surface-2,#f8faf8);'
      + 'color:var(--text-2,#42524c);font-size:11px;line-height:1.7;cursor:pointer;font-family:inherit;'
      + 'white-space:nowrap}'
      + '.zf352-chip:hover{border-color:var(--green,#3f7a5a);color:var(--green,#3f7a5a)}'
      + '.zf352-chip b{color:var(--green,#3f7a5a);font-weight:700}'
      + '.zf352-chip:focus-visible{outline:2px solid var(--green,#3f7a5a);outline-offset:1px}'
      /* 明细清单条目 */
      + '.zf352-list{display:flex;flex-direction:column;gap:6px;margin:0;padding:0}'
      + '.zf352-item{display:flex;flex-direction:column;gap:2px;width:100%;text-align:left;'
      + 'padding:9px 11px;border:1px solid var(--line,#e3e6df);border-radius:9px;'
      + 'background:var(--surface,#fffefa);cursor:pointer;font-family:inherit}'
      + '.zf352-item:hover{border-color:var(--green,#3f7a5a);background:var(--surface-2,#f8faf8)}'
      + '.zf352-item:focus-visible{outline:2px solid var(--green,#3f7a5a);outline-offset:1px}'
      + '.zf352-item-title{font-size:12.5px;color:var(--text,#1f2a26);line-height:1.5;word-break:break-word}'
      + '.zf352-item-sub{font-size:11px;color:var(--muted,#7b8781);line-height:1.5}'
      /* BUG-294 ①：快照卡固定宽 → 320px 视口文档级横向滚动 */
      + '#page-snapshots .snapshot-card{max-width:100%;box-sizing:border-box;overflow-wrap:anywhere}'
      + '#page-snapshots #snapshotList{max-width:100%;min-width:0}'
      + '#page-snapshots .snapshot-layout{min-width:0}'
      + '#page-snapshots .snapshot-layout>*{min-width:0;max-width:100%}'
      /* BUG-294 ②：1440 右栏 325.6px → 钳到 320px（≤1080 的单列规则不覆盖） */
      + '@media (min-width:1081px){.module-home-grid{grid-template-columns:minmax(0,1fr) 320px}}'
      /* BUG-324 ①（批419）：320px 模块页 +6px——≤1080 单列规则写 `1fr`（=minmax(auto,1fr)），
         轨道下限取子项 min-content（实测 310.4px > 288px 内容盒）撑破文档；
         与 ② 同法补 minmax(0,1fr) 下限钳 0，360/768 内容可容时两写法同宽零变化 */
      + '@media (max-width:1080px){.module-home-grid{grid-template-columns:minmax(0,1fr)}}'
      /* BUG-324 ②（批419）：320px 节点页 +29px——.module-banner 弹性行两子项 min-width:auto
         （copy min-content 124 + meta 138 + gap 20 + padding 48 = 330 > 288 内容盒）；
         补 copy min-width:0 允许收缩 + flex-wrap 兜底换行；360/768 可容纳时 wrap 不触发零变化 */
      + '@media (max-width:780px){.module-banner{flex-wrap:wrap}.module-banner-copy{min-width:0}}';
    /* 兜底弹层样式：仅当基座 mod-core 未就绪（无 U.openModal）时随附，DOM 形状与基座一致 */
    if (!hasBaseModal()) {
      css += '.zfmod-backdrop{position:fixed;inset:0;z-index:80;background:rgba(15,23,42,.34);display:flex;justify-content:flex-end}'
        + '.zfmod-modal{background:var(--surface,#fff);width:min(560px,100%);height:100%;overflow:auto;display:flex;flex-direction:column}'
        + '.zfmod-head{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid var(--line,#e5e7eb)}'
        + '.zfmod-head h2{margin:0;font-size:15px;flex:1}'
        + '.zfmod-x{margin-left:auto;cursor:pointer;border:0;background:transparent;font-size:20px;line-height:1;color:var(--muted,#7b8781)}'
        + '.zfmod-body{padding:16px 18px 22px;display:flex;flex-direction:column;gap:12px}';
    }
    if (typeof U.style === 'function') U.style('zfB352Style', css);
    else localStyle('zfB352Style', css);
  }

  /* ==================== BUG-293：体检条带分组计数可点开明细 ==================== */
  /* 计数口径与 app.js zoCov() 逐项同源（fn_stats 优先，D 缓存兜底）——不另立口径 */
  function counts() {
    var d = D(), st = d.stats || {};
    var m = st.mastery || {};
    var nodes = st.nodes || (d.active ? d.active.length : 0);
    var mats = (st.materials != null) ? st.materials : (d.materials ? d.materials.length : null);
    var pend = (st.pendingItems != null) ? st.pendingItems : (d.pending ? d.pending.length : 0);
    var ing = (st.statusCounts && (st.statusCounts['整理中'] || st.statusCounts['整理中过久'])) || 0;
    return { nodes: nodes, materials: mats, pending: pend, ing: ing,
      m1: m['未学'] || 0, m2: m['在学'] || 0, m3: m['能讲清'] || 0 };
  }

  function chip(label, value, key) {
    return '<button type="button" class="zf352-chip" title="点击查看' + esc(label) + '明细"'
      + ' data-zf-b352-act="open" data-zf-b352-key="' + esc(key) + '">'
      + esc(label) + ' <b>' + esc(String(value)) + '</b></button>';
  }
  function stripHtml(c) {
    var sum = c.m1 + c.m2 + c.m3;
    return '<span class="zf352-wrap"><strong>全库体检：</strong>'
      + chip('关联节点', c.nodes, 'nodes') + ' · '
      + chip('引用资料', c.materials == null ? '—' : c.materials, 'materials') + ' · '
      + chip('整理中', c.ing, 'ing') + ' · '
      + chip('待确认', c.pending, 'pending')
      + '　｜　<strong>掌握状态：</strong>'
      + chip('未学', c.m1, 'm1') + ' · '
      + chip('在学', c.m2, 'm2') + ' · '
      + chip('能讲清', c.m3, 'm3')
      + '（三档合计 ' + sum + (sum === c.nodes ? '，与节点总数一致' : '，与节点总数 ' + c.nodes + ' 不一致') + '）</span>';
  }

  /* ---------- 明细数据（全部来自既有 D 缓存，不新增接口） ---------- */
  function activeNodes() {
    var d = D();
    var list = (d.active && d.active.length) ? d.active : (d.nodes || []).filter(function (n) { return n && !n.deleted_at; });
    return list.filter(Boolean);
  }
  function nodeLabel(n) {
    return ((n.number ? n.number + ' ' : '') + (n.title || '未命名节点'));
  }
  function itemsFor(key) {
    var d = D(), out = [];
    if (key === 'nodes') {
      activeNodes().forEach(function (n) {
        out.push({ kind: 'node', id: n.id, label: nodeLabel(n), sub: '整理状态：' + (n.status || '—') + ' · 掌握状态：' + (n.mastery || '—') });
      });
    } else if (key === 'ing') {
      activeNodes().forEach(function (n) {
        if (String(n.status || '') === '整理中') {
          out.push({ kind: 'node', id: n.id, label: nodeLabel(n), sub: '当前整理状态：整理中' });
        }
      });
    } else if (key === 'm1' || key === 'm2' || key === 'm3') {
      var want = key === 'm1' ? '未学' : key === 'm2' ? '在学' : '能讲清';
      activeNodes().forEach(function (n) {
        if (String(n.mastery || '') === want) {
          out.push({ kind: 'node', id: n.id, label: nodeLabel(n), sub: '掌握状态：' + want + ' · 整理状态：' + (n.status || '—') });
        }
      });
    } else if (key === 'materials') {
      (d.materials || []).forEach(function (m) {
        if (!m) return;
        var title = m.title || m.name || m.file_name || ('资料·' + String(m.id || '').slice(0, 8));
        out.push({ kind: 'material', id: m.id, label: String(title), sub: m.is_sensitive ? '敏感资料 · 点开走揭示流程' : '原始资料' });
      });
    } else if (key === 'pending') {
      (d.pending || []).forEach(function (p) {
        if (!p) return;
        out.push({ kind: 'pending', id: p.nodeId || p.id, label: p.text || '待确认条目',
          sub: '来源：' + (p.nodeTitle || '收件箱') + (p.nodeNumber ? '（' + p.nodeNumber + '）' : '') });
      });
    }
    return out;
  }
  var TITLE = {
    nodes: '关联节点明细', materials: '引用资料明细', ing: '整理中节点明细',
    pending: '待确认条目明细', m1: '未学节点明细', m2: '在学节点明细', m3: '能讲清节点明细'
  };

  function openDetail(key) {
    var items = itemsFor(key);
    var body;
    if (!items.length) {
      body = '<div class="zfmod-empty">当前没有' + esc(TITLE[key] || '明细') + '条目。</div>';
    } else {
      body = '<div class="zf352-list">' + items.map(function (it, i) {
        return '<button type="button" class="zf352-item" data-zf-b352-act="jump" data-zf-b352-key="' + esc(key) + '"'
          + ' data-zf-b352-idx="' + i + '">'
          + '<span class="zf352-item-title">' + esc(it.label) + '</span>'
          + (it.sub ? '<span class="zf352-item-sub">' + esc(it.sub) + '</span>' : '')
          + '</button>';
      }).join('') + '</div>';
    }
    U.openModal ? U.openModal('zfB352Detail', TITLE[key] || '明细', body)
      : localOpenModal('zfB352Detail', TITLE[key] || '明细', body);
  }

  /* ---------- 跳转 ---------- */
  function toast(msg) { try { ZM.api.toast(msg); } catch (e) {} }
  function closeModal() {
    try {
      if (typeof U.close === 'function') { U.close('zfB352Detail'); return; }
      var el = document.getElementById('zfB352Detail');
      if (el && el.parentNode) el.parentNode.removeChild(el);
    } catch (e) {}
  }
  function jump(it) {
    if (!it) return;
    if (it.kind === 'node') {
      closeModal();
      try { ZM.api.openNode(it.id); } catch (e) { toast('这个节点暂时打不开，请刷新后重试'); }
      return;
    }
    if (it.kind === 'pending') {
      closeModal();
      if (it.id) { try { ZM.api.openNode(it.id); return; } catch (e) {} }
      try { ZM.api.nav('pending'); } catch (e) { toast('待确认清单暂时打不开，请刷新后重试'); }
      return;
    }
    if (it.kind === 'material') {
      closeModal();
      var mid = String(it.id || '');
      try { ZM.api.nav('inbox'); } catch (e) {}
      setTimeout(function () {
        var el = null;
        try { el = document.querySelector('[data-zf-material-open="' + mid + '"]'); } catch (e) {}
        if (!el) { toast('这条资料在资料库里没有找到对应条目，请先刷新资料列表'); return; }
        try { el.scrollIntoView({ block: 'center' }); } catch (e) {}
        try { el.click(); } catch (e) { toast('这条资料暂时展开不了，请刷新后重试'); }
      }, 260);
    }
  }

  /* ---------- 条带重铺（幂等判据见 paintStrip 内注释：标记在位 且 chip 仍在 DOM） ---------- */
  var MARK = 'zfB352';
  function paintStrip() {
    var sc = q('#page-dashboard .coverage-strip');
    if (!sc) return;
    /* 幂等判据＝「标记在位 且 当前 DOM 仍是 chip 结构」。
       不能只看标记：app.js 的 zoCov() 是对同一元素原地 innerHTML 覆写，
       覆写后标记仍在（dataset 不随 innerHTML 重建）但 chip 已被抹掉——
       只看标记会漏掉这次覆写，计数就退回纯文本（BUG-293 复发）。
       以 chip 是否仍在 DOM 为准 → 覆写后由 MutationObserver 立即重铺，自愈且不自激。 */
    if (sc.dataset.zfB352 === '1' && sc.querySelector('[data-zf-b352-act="open"]')) return;
    var c = counts();
    var html = stripHtml(c);
    if (sc.innerHTML !== html) sc.innerHTML = html;
    sc.dataset.zfB352 = '1';
    sc.dataset.zfSource = 'fn_stats';
  }
  function watchStrip() {
    var sc = q('#page-dashboard .coverage-strip');
    if (!sc) return;
    if (window.__zfB352Obs && window.__zfB352Obs.target === sc) { paintStrip(); return; }
    try {
      if (window.__zfB352Obs) window.__zfB352Obs.disconnect();
      var ob = new MutationObserver(function () { paintStrip(); });
      ob.observe(sc, { childList: true, subtree: true, characterData: true });
      window.__zfB352Obs = ob;
    } catch (e) {}
    paintStrip();
  }

  /* ---------- 动作分发（本地 capture 委派，自带 data-zf-b352-act 属性约定） ----------
     批352 自查更正：曾用 U.onAct('b352', …) 搭配 data-zf-b352-act，
     但基座 U.onAct(ns,fn) 匹配的是 [data-<ns>-act]（即 data-b352-act），
     属性名对不上 → 计数 chip 渲染正常、点击无反应（线上实测 modal=null）。
     故改为本模块自带 capture 委派 + data-zf-b352-act（与 mod-m6x 的 data-zf-m6x-act 同约定），
     不依赖基座 onAct 是否已就绪（mod-core 晚注册也不会失效）。 */
  function onAct(e) {
    var t = e.target;
    var el = t && t.closest ? t.closest('[data-zf-b352-act]') : null;
    if (!el) return;
    if (document.body && document.body.classList.contains('zf-locked')) return;
    var act = el.getAttribute('data-zf-b352-act');
    try {
      if (act === 'close') {
        e.preventDefault();
        closeModal();
        return;
      }
      if (act === 'open') {
        e.preventDefault();
        openDetail(el.getAttribute('data-zf-b352-key'));
        return;
      }
      if (act === 'jump') {
        e.preventDefault();
        var key = el.getAttribute('data-zf-b352-key');
        var idx = parseInt(el.getAttribute('data-zf-b352-idx') || '-1', 10);
        var items = itemsFor(key);
        if (idx >= 0 && items[idx]) jump(items[idx]);
      }
    } catch (err) { console.error('[mod:b352]', err); }
  }

  ZM.define('b352', {
    init: function () {
      injectStyle();
      try {
        document.addEventListener('click', onAct, true);
      } catch (e) { console.error('[mod:b352] 委派绑定失败', e); }
      ZM.on('render', function () { try { watchStrip(); paintStrip(); } catch (e) { console.error(e); } });
      setTimeout(function () { try { watchStrip(); } catch (e) {} }, 0);
      setTimeout(function () { try { watchStrip(); } catch (e) {} }, 1200);
    }
  });
})();
