/* ============================================================
   批次二五八（mod-b252）：BUG-252 待确认域三症状修复（零新 SQL）
   ------------------------------------------------------------
   现场（暮暮亲报缺陷 BUG-252，缺陷表 tbl7uC5wEl06yAa1）：
     ① 待确认条目点「标记已确认」后没有任何可见结果——行还在、按钮还是可点、待确认总数不减；
     ② 收件箱 / 状态位类条目尤其明显（节点区块类条目的确认链路正常，不升级为数据缺陷）；
     ③ 清单里点「跳回出处」只把人送到页面，落点没有任何目标信息（不滚动、不高亮、不指明哪条）。
   上一轮（同任务前任）线上实测取证，本轮按原样沿用、未重做：
     · fn_pending_resolve RPC 返回成功（服务端已落库），但随后的 loadAll→renderAll 渲染链抛
       「Maximum call stack size exceeded」，异常沿 app.js zoResolve 的 .catch 走 catch 分支——
       DOM 停在旧行、按钮被重新启用，catch 里的 toast「标记失败：…」与 RPC 事实相反；
       实测 toast 序列 = ["已确认该条，剩余待确认 3 条","标记失败：Maximum call stack size exceeded"]。
     · zoJump 的 nid 路径只有 openNode 跳页，本就没有锚定/高亮/滚动；inbox 类条目（无 nodeId）
       还会误在「待确认清单」里找行，永远定位不到——落点无目标信息，即症状③。
   修法（体验层：只读 + 只改本地视图，零新服务端写入、index.html 不动）：
     ① 乐观确认（覆盖症状①②「确认无反馈 / 总数不减」）——包装 ZF_API.resolvePending：
        RPC 成功即刻在本地把该条移出 D.pending（与 fn_pending_list 同口径：resolved_at 已落库，
        刷新不会回来），同步 D.stats.pendingItems 减一，并把可见行置「已确认 ✓」灰态；
        随后所有计数按 D.pending 真值重画：导航徽标 #navPendingCount、统一清单 chips
        #pendingFilters（公式与 renderPending 同源）、节点页 #block-pending 徽标、
        仪表盘「待确认问题」统计卡与待确认分区徽标、收件箱 #inboxBigCount / #inboxNavCount / 分组徽标。
        guard：成功后的 15s 内每 250ms（外加 MutationObserver 重渲染触发）重贴一次确认态，
        抵消 zoResolve catch 里「按钮重新启用 / 行标记被删」的反向动作——渲染链崩不崩，用户看到的结果都真。
     ② 误报 toast 兜底（覆盖症状①「误报标记失败」）——包装 ZF_UI.toast：
        成功确认后 15s 窗口内命中 /^标记失败/ 且文案带渲染 / 栈字样（Maximum call stack / 调用栈 / 渲染 /
        invoker / stack）的，改写为「已确认该条；页面刷新未完成（原因），刷新页面即可看到最新」；
        真实接口失败（不带栈字样，如权限 / 函数缺失 / 网络）照原样显示，不掩盖失败。
     ③ 跳转落点锚定（覆盖症状③「跳转来处无目标信息」）——window 捕获相位记下
        [data-jump-node][data-jump-pending] 的目标 id（不接管原处理器、不 stopPropagation），
        随后 140 / 420 / 900 / 1600ms 四次尝试在落点定位该条行
        （#pendingFullList .full-list-item / #block-pending .question-item / #inboxView .inbox-item，
        按 data-resolve-pending 精确匹配；行落在折叠的 .date-group 里先展开），
        scrollIntoView 居中 + amber 高亮 2.4s，并 toast 指明定位结果；
        app 自带的「该条在清单里未定位到行 / 已不在清单中」误导 toast 在同一窗口内被吞。
        四次都定位不到时高亮所在分区并如实提示（不谎称已定位）。
   边界（如实披露）：
     - 本模块不消除渲染链本身的异常（根因在 app.js 闭包内，上一轮未取得可复现栈；本轮线上后端不可用，
       复现受阻）。它保证异常发生时用户侧「看到的都是真的」：确认结果可见、计数一致、不再误报失败；
       probe 记录最近一次 JS 异常文案与 suppressed/anchored/miss 计数，便于后续定位。
     - 只在 RPC 成功后动本地数据：服务端拒绝对（权限 / 缺函数 / 已处理），本地不改、失败 toast 照原样显示。
     - 本地移除与库里同源：fn_pending_resolve 已写 resolved_at，后续任意 loadAll 都不会把该条带回来；
       若极端情况下服务端未真正落库，刷新后该条会重新出现（页面以库为准，不制造「已处理」假象）。
   ============================================================ */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { return; }
  if (window.ZF_B252) return;

  var SRC_LABEL = { block: '节点区块', status: '状态位', inbox: '收件箱' };
  var ROW_SEL = '.full-list-item, .question-item, .inbox-item';
  var GUARD_MS = 15000;         /* 确认成功后重贴确认态 / 兜底误报 toast 的时间窗 */
  var HIT_MS = 2400;            /* 落点 amber 高亮时长 */

  var state = {
    version: 'b252',
    confirmed: {},              /* id -> {at, type, nodeId, text} */
    okAt: 0,
    lastOkId: '',
    suppressedToasts: 0,
    rewrittenToasts: 0,
    lastToast: '',
    lastRewritten: '',
    jumps: 0,
    anchors: 0,
    misses: 0,
    lastAnchor: null,
    lastError: '',
    guardTimer: null,
    lastPainted: null,
    countsPainted: 0
  };

  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function now() { return Date.now(); }
  function say(msg) { try { ZM.api.toast(String(msg)); } catch (e) { console.error('[b252] toast 失败', e); } }

  function ensureStyle() {
    if (document.getElementById('zfB252Style')) return;
    var st = document.createElement('style');
    st.id = 'zfB252Style';
    /* 只加类、不动既有布局：灰态 + 徽标 + 落点琥珀高亮 */
    st.textContent = [
      '.zfb252-done{opacity:.62}',
      '.zfb252-done .btn[data-resolve-pending]{cursor:default}',
      '.zfb252-tag{margin-left:6px;background:var(--green,#0f8a5f);color:#fff;border-radius:4px;padding:1px 6px;font-size:11px;line-height:16px;display:inline-block}',
      '.zfb252-hit{outline:2px solid #f59e0b!important;outline-offset:3px;border-radius:6px}',
      '@keyframes zfb252Pulse{0%{box-shadow:0 0 0 0 rgba(245,158,11,.55)}70%{box-shadow:0 0 0 10px rgba(245,158,11,0)}100%{box-shadow:0 0 0 0 rgba(245,158,11,0)}}',
      '.zfb252-hit{animation:zfb252Pulse 1.1s ease-out 2}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);
  }

  /* ---------------- 本地真值（D.pending）读数 ---------------- */
  function pend() { var D = ZM.api.D; return (D && Array.isArray(D.pending)) ? D.pending : []; }
  function byId(id) {
    var list = pend();
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) return list[i];
    return null;
  }
  function num(el) {
    if (!el) return null;
    var m = String(el.textContent || '').match(/-?\d+/);
    return m ? Number(m[0]) : 0;
  }
  function setNum(el, n) { if (el) el.textContent = String(n); }

  /* ---------------- 计数重画：全部按 D.pending 真值（不靠加减猜） ---------------- */
  function paintCounts() {
    var list = pend(), n = list.length;
    var removed = state.lastRemoved || {};
    try {
      /* 侧边导航徽标 */
      setNum(q('#navPendingCount'), n);
      /* 待确认统一清单 chips：公式与 app.js renderPending 同源 */
      qa('#pendingFilters .chip').forEach(function (chip) {
        var f = chip.getAttribute('data-pending-filter') || 'all';
        if (f === 'all') { chip.textContent = '全部 ' + n; return; }
        var k = (f === 'node') ? 'block' : f;
        chip.textContent = (SRC_LABEL[k] || f) + ' ' + list.filter(function (p) { return p.sourceType === k; }).length;
      });
      /* 节点页「待确认」分区徽标：按当前节点 */
      var cur = (ZM.api.current && ZM.api.current.nodeId) || '';
      if (cur) {
        var badge = q('#block-pending .block-head .badge');
        if (badge) badge.textContent = list.filter(function (p) { return p.nodeId === cur; }).length + ' 条';
      }
      /* 仪表盘：待确认问题统计卡 + 待确认分区徽标 */
      var dash = q('#page-dashboard');
      if (dash) {
        qa('.stat-card', dash).forEach(function (card) {
          var span = q('.stat-copy span', card);
          if (span && String(span.textContent || '').replace(/\s/g, '') === '待确认问题') {
            var strong = q('.stat-copy strong', card);
            if (strong) strong.textContent = String(n);
          }
        });
        qa('.section-title', dash).forEach(function (t) {
          var h = q('h2', t);
          if (h && String(h.textContent || '').replace(/\s/g, '') === '待确认') {
            var b = q('.badge', t);
            if (b) b.textContent = n + ' 条';
          }
        });
      }
      /* 收件箱：大计数 / 导航计数 / 分组徽标（只数未确认的活行） */
      var inboxN = list.filter(function (p) { return p.sourceType === 'inbox'; }).length;
      var big = q('#inboxBigCount');
      if (big) {
        big.textContent = String(inboxN);
        var stat = big.parentNode;
        if (stat && stat.classList && stat.classList.contains('inbox-side-stat')) stat.style.display = inboxN > 0 ? '' : 'none';
      }
      var nav = q('#inboxNavCount');
      if (nav) { nav.textContent = String(inboxN); nav.style.display = inboxN > 0 ? '' : 'none'; }
      qa('#inboxView .date-group').forEach(function (g) {
        var live = qa('.inbox-item', g).filter(function (r) { return !r.hasAttribute('data-zf-tpl') && r.getAttribute('data-zfb252-done') !== '1'; });
        var gb = q('.date-head .badge', g);
        if (gb) gb.textContent = live.length + ' 条';
      });
      state.countsPainted++;
      state.lastPainted = {
        pending: n, inbox: inboxN, nav: num(q('#navPendingCount')),
        chipAll: (q('#pendingFilters .chip') || {}).textContent || null,
        removedType: removed.type || null
      };
    } catch (e) { console.error('[b252] 计数重画失败', e); }
  }

  /* ---------------- 行级确认态（可重入：重渲染后重贴） ---------------- */
  function markRow(row) {
    if (!row || row.getAttribute('data-zfb252-done') === '1') return false;
    row.setAttribute('data-zfb252-done', '1');
    row.classList.add('zfb252-done');
    qa('[data-resolve-pending]', row).forEach(function (b) {
      if (!b.getAttribute('data-zfb252-label')) b.setAttribute('data-zfb252-label', String(b.textContent || '标记已确认'));
      b.disabled = true;
      b.textContent = '已确认 ✓';
    });
    var pendingBtns = qa('[data-resolve-pending]', row);
    var host = pendingBtns.length ? pendingBtns[pendingBtns.length - 1].parentNode : row;
    if (host && !q('.zfb252-tag', host)) {
      var tag = document.createElement('span');
      tag.className = 'badge zfb252-tag';
      tag.textContent = '已确认';
      host.appendChild(tag);
    }
    return true;
  }
  function markRows() {
    var ids = Object.keys(state.confirmed);
    if (!ids.length) return 0;
    var hit = 0;
    qa('[data-resolve-pending]').forEach(function (b) {
      var id = String(b.getAttribute('data-resolve-pending') || '');
      if (!id || !state.confirmed[id]) return;
      var row = b.closest ? b.closest(ROW_SEL) : null;
      if (row && markRow(row)) hit++;
      /* catch 分支会把按钮重新启用：这里按确认态回压，避免「看起来还能再点」 */
      if (!b.disabled) { b.disabled = true; b.textContent = '已确认 ✓'; }
    });
    return hit;
  }
  function armGuard() {
    if (state.guardTimer) clearInterval(state.guardTimer);
    var until = now() + GUARD_MS;
    state.guardTimer = setInterval(function () {
      try { markRows(); } catch (e) { console.error('[b252] guard 失败', e); }
      if (now() > until) { clearInterval(state.guardTimer); state.guardTimer = null; }
    }, 250);
  }

  /* ---------------- ① 乐观确认：包装 API.resolvePending ---------------- */
  function onResolved(o) {
    var id = o && o.id ? String(o.id) : '';
    if (!id) return;
    var item = byId(id);
    state.okAt = now();
    state.lastOkId = id;
    state.confirmed[id] = { at: state.okAt, type: item ? item.sourceType : '', nodeId: item ? item.nodeId : '', text: item ? item.text : '' };
    state.lastRemoved = { id: id, type: item ? item.sourceType : '', nodeId: item ? item.nodeId : '' };
    var D = ZM.api.D;
    if (item && D && Array.isArray(D.pending)) {
      D.pending = D.pending.filter(function (p) { return String(p.id) !== id; });
      if (D.stats && typeof D.stats.pendingItems === 'number') {
        D.stats.pendingItems = Math.max(0, D.stats.pendingItems - 1);
      }
    }
    paintCounts();
    armGuard();
    if (ZM.api.render) { try { ZM.api.render(); } catch (e) { console.error('[b252] 本地重绘失败（不影响确认结果）', e); } }
    markRows();
    paintCounts();
    /* 3.5s 后再对一次账：让渲染链 / 服务端口径的迟到重绘收敛到本地真值 */
    setTimeout(function () { try { paintCounts(); } catch (e) { console.error(e); } }, 3500);
  }
  function wrapResolve() {
    var A = window.ZF_API;
    if (!A || typeof A.resolvePending !== 'function') return false;
    if (A.__zfB252Wrapped) return true;
    var orig = A.resolvePending;
    A.resolvePending = function (o) {
      return orig.apply(A, arguments).then(function (r) {
        try { onResolved(o); } catch (e) { console.error('[b252] 乐观确认失败', e); }
        return r;
      });
    };
    A.__zfB252Wrapped = true;
    return true;
  }

  /* ---------------- ② 误报 toast 兜底：包装 ZF_UI.toast ---------------- */
  var STACKY = /Maximum call stack|调用栈|栈溢出|render.*fail|渲染|invoker|stack/i;
  function wrapToast() {
    var UI = window.ZF_UI;
    if (!UI || typeof UI.toast !== 'function') return false;
    if (UI.__zfB252Wrapped) return true;
    var orig = UI.toast;
    UI.toast = function (msg) {
      var t = String(msg == null ? '' : msg);
      state.lastToast = t;
      var inWindow = state.okAt && (now() - state.okAt) < GUARD_MS;
      /* ① 与 RPC 事实相反的「标记失败：<渲染异常>」 → 改写成真实口径 */
      if (inWindow && /^标记失败/.test(t) && STACKY.test(t)) {
        state.rewrittenToasts++;
        var why = t.replace(/^标记失败[:：]\s*/, '').slice(0, 60);
        state.lastRewritten = '已确认该条；页面刷新未完成（' + why + '），刷新页面即可看到最新清单';
        return orig.call(UI, state.lastRewritten);
      }
      /* ② 跳转后 app 自带的「未定位到行」误导提示 → 由本模块锚定后给准确结果，这里吞掉 */
      if (state.jumpAt && (now() - state.jumpAt) < 3000 && /未定位到行|已不在清单中/.test(t)) {
        state.suppressedToasts++;
        return;
      }
      return orig.call(UI, msg);
    };
    UI.__zfB252Wrapped = true;
    return true;
  }

  /* ---------------- ③ 跳转落点锚定 ---------------- */
  function activePage(el) {
    if (!el) return false;
    var pg = el.closest ? el.closest('.page') : null;
    return !!(pg && pg.classList.contains('active'));
  }
  function rowsFor(pid) {
    var out = [];
    qa('[data-resolve-pending]').forEach(function (b) {
      if (String(b.getAttribute('data-resolve-pending') || '') !== String(pid)) return;
      var row = b.closest ? b.closest(ROW_SEL) : null;
      if (!row) return;
      if (row.getAttribute('data-zfb252-done') === '1') return;   /* 已确认行不作为落点 */
      out.push(row);
    });
    return out;
  }
  function expandRow(row) {
    var g = row.closest ? row.closest('.date-group') : null;
    if (g && g.classList.contains('closed')) { g.classList.remove('closed'); return true; }
    return false;
  }
  function flash(row) {
    if (!row) return;
    row.classList.add('zfb252-hit');
    try { row.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (e) { try { row.scrollIntoView(); } catch (e2) {} }
    setTimeout(function () { row.classList.remove('zfb252-hit'); }, HIT_MS);
  }
  /* 兜底分区：定位不到行时至少把人指到该条所属分区 */
  function fallbackZone() {
    return q('#inboxView .date-group') || q('#pendingFullList') ||
      q('#block-pending') || q('#page-inbox') || q('#page-pending');
  }
  function anchor(pid, attempt) {
    var jump = state.lastJump || {};
    if (String(jump.pid || '') !== String(pid)) return;      /* 已被新的跳转顶掉 */
    var rows = rowsFor(pid);
    var live = rows.filter(function (r) { return activePage(r); })[0] || null;
    if (live) {
      expandRow(live);
      flash(live);
      if (!jump.anchored) {
        jump.anchored = true;
        state.anchors++;
        var t = String(jump.text || '').replace(/\s+/g, ' ').trim();
        state.lastAnchor = { pid: pid, type: jump.type || '', text: t.slice(0, 40), attempt: attempt };
        say('已定位到目标条目' + (t ? '：' + t.slice(0, 18) + (t.length > 18 ? '…' : '') : '') + '（黄色高亮）');
      }
      return;
    }
    if (attempt >= 3) {
      var zone = fallbackZone();
      if (zone) flash(zone);
      state.misses++;
      state.lastAnchor = { pid: pid, type: jump.type || '', text: '', attempt: attempt, fallback: true };
      say(jump.type === 'inbox'
        ? '已打开收件箱，但页面上没找到这一条（可能刚被处理或已移出清单）'
        : '已跳到出处页，但没找到该条所在行（可能刚被处理或不在当前节点）');
    }
  }
  function onJumpClick(e) {
    var t = e.target;
    var btn = (t && t.closest) ? t.closest('[data-jump-node][data-jump-pending]') : null;
    if (!btn) return;
    var pid = String(btn.getAttribute('data-jump-pending') || '');
    if (!pid) return;
    var item = byId(pid);
    state.jumps++;
    state.jumpAt = now();
    state.lastJump = {
      pid: pid,
      nodeId: String(btn.getAttribute('data-jump-node') || ''),
      type: item ? item.sourceType : '',
      text: item ? item.text : '',
      anchored: false
    };
    [140, 420, 900, 1600].forEach(function (ms, i) {
      setTimeout(function () { try { anchor(pid, i); } catch (e2) { console.error('[b252] 锚定失败', e2); } }, ms);
    });
  }

  /* 已确认的行不再重复提交：window 捕获相位先于 app 的 document 捕获分发器 */
  function onConfirmClick(e) {
    var t = e.target;
    var btn = (t && t.closest) ? t.closest('[data-resolve-pending]') : null;
    if (!btn) return;
    var id = String(btn.getAttribute('data-resolve-pending') || '');
    if (!id || !state.confirmed[id]) return;
    if (e.preventDefault) e.preventDefault();
    if (e.stopPropagation) e.stopPropagation();
    say('这一条已确认，无需重复操作');
  }

  /* ---------------- 诊断面：最近一次 JS 异常（不改变行为，只留证） ---------------- */
  function logError(kind, msg) {
    state.lastError = kind + ': ' + String(msg == null ? '' : msg).slice(0, 160);
  }

  var initDone = false;
  function init() {
    if (initDone) return;
    initDone = true;
    ensureStyle();
    wrapResolve();
    wrapToast();
    window.addEventListener('click', onJumpClick, true);
    window.addEventListener('click', onConfirmClick, true);
    window.addEventListener('error', function (ev) {
      logError('js-error', (ev && ev.message) || (ev && ev.error && ev.error.message) || '');
    });
    window.addEventListener('unhandledrejection', function (ev) {
      var r = ev && ev.reason;
      logError('unhandled-rejection', (r && r.message) || (typeof r === 'string' ? r : '') || '');
    });
    /* 重渲染后重贴确认态（行被重建、按钮文案回原样时补上） */
    if (window.MutationObserver) {
      var t = null;
      var ob = new MutationObserver(function () {
        if (!Object.keys(state.confirmed).length) return;
        if (!state.okAt || (now() - state.okAt) > GUARD_MS + 3000) return;
        /* 从下一拍起补，避免在渲染链自身回调里改 DOM（扰时序） */
        if (this.__zfB252Pend) return;
        var self = this;
        self.__zfB252Pend = 1;
        if (t) clearTimeout(t);
        t = setTimeout(function () {
          self.__zfB252Pend = 0;
          try { markRows(); paintCounts(); } catch (e) { console.error('[b252] observer 补态失败', e); }
        }, 0);
      });
      ob.observe(document.body || document.documentElement, { childList: true, subtree: true });
    }
    /* 渲染广播：把迟到重绘拉回本地真值 */
    ZM.on('render', function () {
      if (!state.okAt || (now() - state.okAt) > GUARD_MS) return;
      try { markRows(); paintCounts(); } catch (e) { console.error('[b252] render 补态失败', e); }
    });
    console.log('[b252] 待确认域修复已挂载（乐观确认 / 误报兜底 / 落点锚定）');
  }

  ZM.define('b252', {
    init: init,
    version: state.version,
    state: state,
    probe: function () {
      var D = ZM.api.D || {};
      return {
        version: state.version,
        mounted: initDone,
        resolveWrapped: !!(window.ZF_API && window.ZF_API.__zfB252Wrapped),
        toastWrapped: !!(window.ZF_UI && window.ZF_UI.__zfB252Wrapped),
        confirmed: Object.keys(state.confirmed).length,
        lastOkId: state.lastOkId,
        okFresh: !!(state.okAt && (now() - state.okAt) < GUARD_MS),
        guardActive: !!state.guardTimer,
        pendingN: ((D.pending || []).length),
        pendingItemsStat: (D.stats && typeof D.stats.pendingItems === 'number') ? D.stats.pendingItems : null,
        navPending: num(q('#navPendingCount')),
        chips: qa('#pendingFilters .chip').map(function (c) { return String(c.textContent || '').trim(); }),
        doneRows: qa('.zfb252-done').length,
        countsPainted: state.countsPainted,
        suppressedToasts: state.suppressedToasts,
        rewrittenToasts: state.rewrittenToasts,
        jumps: state.jumps,
        anchors: state.anchors,
        misses: state.misses,
        lastAnchor: state.lastAnchor,
        lastToast: state.lastToast,
        lastRewritten: state.lastRewritten,
        lastError: state.lastError,
        lastPainted: state.lastPainted
      };
    }
  });
  /* 诊断面挂到全局，供冒烟 / 现场排查直读（只读，不改行为） */
  window.ZF_B252 = ZM.modules['b252'];
})();
