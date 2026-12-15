/* ============================================================
   批次二五六（mod-b256）：BUG-250/251 快照页加载期空态口径
   ------------------------------------------------------------------
   现场（BUG-250，批246 QA 六轮实测 0/6 复现「14s 仍空」，属预存在首屏直载延迟）：
     快照页整页 reload 后有约 4.6~6.4s 启动空窗——boot() 的 await 链（schema→loadAll）
     未走完前页面只有 index.html 冻结静态：快照列表区空白（模板卡被 [data-zf-tpl] 隐藏）、
     状态分布数字恒显「—」；b103  chips 条随模块链 ready 建出、计数全「0」。
     BUG-251（建议级）：空窗内的「尚无快照 保存进度快照后…」/ 分布「—」/ chips 全「0」
     易被误读为「库里没有快照 / 数据丢失」。
   修法（体验层口径，零 SQL、零业务写、不改 index.html）：
     本模块（注册在 ZF_MOD_FILES 第二位，紧随 b231 同类模块）在「未锁屏 + 快照页激活
     或 hash 指向 #snapshots + 数据未就绪」时给 #page-snapshots 加 zfb256-loading 类：
       ① #snapshotList 注入「正在加载快照…」占位条（#zfB256Note），其余子元素隐藏——
          不再以「尚无快照」表达加载中；
       ② b103 类型 chips 与窗口提示整排隐藏，条尾注入「快照加载中…」（#zfB256BarHint）——
          不再以全「0」表达加载中；
       ③ 状态分布数字与进度条隐藏，容器注入「加载中…」（#zfB256DistHint）——
          不再以「—」表达加载中。
     就绪判据（与 b205 baseLoaded 同源）：ZM.api.D.stats != null——D.stats 初始为 null，
     loadAll 同一 Promise.all 完成才赋值；兜底「列表里已渲染出真实卡片」也判就绪。
     让位：就绪即摘类并摘除三个占位节点；renderSnapshots 整刷 innerHTML 会自然带走
     #zfB256Note，真·空库（versions=[]）恢复显示 app.js 原生「尚无快照」空态（如实）。
   边界（如实披露）：
     - 刷新/整刷（refresh()）期间 D.stats 保持非空，不会误回加载态——旧内容原位保留；
     - 冷缓存下模块链自身下载需时间，链执行前的极早期窗口仍是冻结静态「—」，
       本模块把窗口收敛到「模块执行 → 数据到位」一段（与 b231 同边界）；
     - loadAll 失败时停在「正在加载快照…」（不谎称空库），与 b205 零事件库边界同类。
   与已修口径的相互影响：纯加类/加占位，不改 b103 的 decorate/applyKindFilter/doDelete
   任何逻辑；BUG-247 删除瞬时同拍重算在数据就绪后运行，本模块此时已让位（类已摘），
   二者不叠加。
   ------------------------------------------------------------
   批次二八一（BUG-256 追加）：占位无失败出口——弱网/服务挂起时「正在加载快照…」
   常驻 38s+ 无变化，用户无法区分「还在加载」与「加载卡死」。修法（体验层）：
   占位注入时刻起计时（state.paintedAt），SLOW_MS（默认 10s，8~12s 区间中值）仍未
   就绪即把主占位副文案换「网络较慢或服务暂不可用，可稍后刷新重试」（1s 心跳自持
   计时，挂起期无渲染可借触发）；占位摘除即重置，重注入重新计时；正常加载（<8s）
   副文案从不变化。边界不动：挂起≠失败，不重载、不谎称空库，loadAll 整体失败仍走
   boot catch 锁屏原生路径（「失败不谎称空库」设计边界保留）。
   ============================================================ */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) return;
  if (window.ZF_B256) return;

  var ON = 'zfb256-loading';
  var NOTE = 'zfB256Note';
  var BARHINT = 'zfB256BarHint';
  var DISTHINT = 'zfB256DistHint';
  var state = { painted: 0, cleared: 0, lastReason: '', paintedAt: 0, slowShown: 0, slowAt: 0 };

  /* 批次二八一（BUG-256）：占位出现 8~12s 仍无变化时副文案换缓速提示——阈值取区间中值
     10s（正常加载 <8s 副文案从不变化；冒烟可用 window.ZF_B256_SLOW_MS 提前触发取证）；
     计时起占位注入时刻，占位被摘后重注入则重新计时；挂起不等于失败——不谎称空库、
     不自动重载，loadAll 整体失败仍走 boot catch 锁屏原生路径（既有边界不动）。 */
  var SLOW_MS = (Number(window.ZF_B256_SLOW_MS) > 0) ? Number(window.ZF_B256_SLOW_MS) : 10000;
  var NOTE_SLOW = '<b>正在加载快照…</b> 网络较慢或服务暂不可用，可稍后刷新重试。';

  function q(s, r) { return (r || document).querySelector(s); }
  function locked() {
    return !!(document.body && document.body.classList.contains('zf-locked'));
  }
  function pageEl() { return q('#page-snapshots'); }
  function pageActive() {
    var p = pageEl();
    return !!p && p.classList.contains('active');
  }
  function hashSnap() {
    var h = String(location.hash || '');
    return h === '#snapshots' || h === '#/snapshots';
  }

  /* 数据就绪判据：stats 是 loadAll Promise.all 的最后一站（D.stats 初始 null）；
     兜底——列表里已有真实卡片（任何路径渲染出数据）即视为就绪。 */
  function ready() {
    var d = (ZM.api && ZM.api.D) || null;
    if (d && d.stats != null) return true;
    var host = q('#snapshotList');
    if (host) {
      var cards = host.querySelectorAll('.snapshot-card');
      for (var i = 0; i < cards.length; i++) {
        if (!cards[i].hasAttribute('data-zf-tpl')) return true;
      }
    }
    return false;
  }

  function ensureStyle() {
    if (q('#zfB256Style')) return;
    var st = document.createElement('style');
    st.id = 'zfB256Style';
    /* 只做「带类祖先 → 正向命中」，:not 只落在叶子目标上、不落在祖先路径
       （批次205s 教训：:not() 后代选择器会命中路径上任一无类祖先而恒成立） */
    st.textContent =
      '#page-snapshots.' + ON + ' #snapshotList > :not(#' + NOTE + '){display:none!important}'
      + '#page-snapshots.' + ON + ' .zfB103-chip{visibility:hidden}'
      + '#page-snapshots.' + ON + ' .zfB103-bar-hint{visibility:hidden}'
      + '#page-snapshots.' + ON + ' .distribution-row > span:last-child{visibility:hidden}'
      + '#page-snapshots.' + ON + ' .distribution-row .progress{visibility:hidden}'
      + '#' + NOTE + '{padding:28px 18px;border:1px dashed var(--line,#e3e6df);border-radius:14px;'
      + 'background:var(--surface,#fffefa);color:var(--muted,#7b8781);font-size:13px;line-height:1.7}'
      + '#' + NOTE + ' b{color:var(--text,#20302a);font-weight:600}'
      + '#' + BARHINT + '{font-size:12px;color:var(--text-3,#6b7280)}'
      + '#' + DISTHINT + '{font-size:11px;color:var(--text-3,#6b7280);padding:2px 0}';
    (document.head || document.documentElement).appendChild(st);
  }

  function drop(id) {
    var el = q('#' + id);
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function update(reason) {
    var page = pageEl();
    if (!page) return false;
    if (!locked() && (pageActive() || hashSnap()) && !ready()) {
      ensureStyle();
      page.classList.add(ON);
      var host = q('#snapshotList');
      if (host && !q('#' + NOTE, host)) {
        var note = document.createElement('div');
        note.id = NOTE;
        note.innerHTML = '<b>正在加载快照…</b> 首次打开或弱网下需要稍等，'
          + '加载完成后会自动显示快照列表与状态分布。';
        host.appendChild(note);
        state.paintedAt = Date.now();  /* 批次二八一（BUG-256）：计时起占位注入时刻 */
        state.slowShown = 0;
      }
      var bar = q('#zfB103Bar');
      if (bar && !q('#' + BARHINT, bar)) {
        var h = document.createElement('span');
        h.id = BARHINT;
        h.textContent = '快照加载中…';
        bar.appendChild(h);
      }
      var dist = q('.distribution', page);
      if (dist && !q('#' + DISTHINT, dist)) {
        var dh = document.createElement('div');
        dh.id = DISTHINT;
        dh.textContent = '加载中…';
        dist.appendChild(dh);
      }
      state.painted += 1;
      state.lastReason = reason;
      return true;
    }
    /* 让位：就绪 / 离开快照页 / 锁屏——摘类并摘除占位（幂等）；批次二八一（BUG-256）：
       占位摘除即重置缓速计时（重注入重新计时、副文案回到原文） */
    if (page.classList.contains(ON)) {
      page.classList.remove(ON);
      state.cleared += 1;
    }
    drop(NOTE); drop(BARHINT); drop(DISTHINT);
    state.paintedAt = 0;
    state.slowShown = 0;
    return false;
  }

  function tryUpdate(reason) {
    try { update(reason); } catch (e) { /* 静默：体验层不阻断页面 */ }
  }

  ZM.define('b256', {
    init: function () {
      /* 触发点：模块装载即一次 + 定时梯度覆盖 boot 的 await 窗口（同 b231 形态） */
      tryUpdate('init');
      [0, 300, 800, 1600, 3000, 6000, 10000].forEach(function (t) {
        setTimeout(function () { tryUpdate('t+' + t); }, t);
      });
      /* 批次二八一（BUG-256）：缓速副文案计时器——占位注入 SLOW_MS 后仍未就绪，主占位
         副文案换「网络较慢或服务暂不可用，可稍后刷新重试」；挂起期无渲染/无 DOM 变化可
         借触发，必须自持心跳；1s 粒度即 8~12s 区间内落定；占位不在/已换过即空转。
         挂起不等于失败：不重载、不谎称空库，等待 loadAll 真值（整体失败走 boot catch 锁屏）。 */
      setInterval(function () {
        try {
          if (!state.paintedAt || state.slowShown) return;
          if (Date.now() - state.paintedAt < SLOW_MS) return;
          var note = q('#' + NOTE);
          if (!note) return;
          note.innerHTML = NOTE_SLOW;
          state.slowShown = 1;
          state.slowAt = Date.now();
        } catch (e) { /* 静默：体验层不阻断页面 */ }
      }, 1000);
      window.addEventListener('hashchange', function () { tryUpdate('hashchange'); });
      window.addEventListener('popstate', function () { tryUpdate('popstate'); });
      window.addEventListener('load', function () { tryUpdate('load'); });
      window.addEventListener('pageshow', function () { tryUpdate('pageshow'); });
      if (ZM.on) ZM.on('render', function () { tryUpdate('render'); });
      /* 快照页内 DOM 变化（renderSnapshots 整刷、b103 建 chips 条/重计）后同拍复查：
         update 幂等，只在状态不一致时改 DOM，观察器自然收敛不循环 */
      var page = pageEl();
      if (page && window.MutationObserver) {
        var timer = null;
        new MutationObserver(function () {
          if (timer) return;
          timer = setTimeout(function () {
            timer = null;
            tryUpdate('mutate');
          }, 80);
        }).observe(page, { childList: true, subtree: true });
      }
    }
  });

  /* 冒烟探针（只读） */
  window.ZF_B256 = {
    version: 'b256',
    state: state,
    update: update,
    ready: ready,
    probe: function () {
      var page = pageEl();
      var host = q('#snapshotList');
      var chip0 = q('#zfB103Bar .zfB103-chip');
      var distNum = q('.distribution-row > span:last-child', page || document);
      function vis(el) {
        if (!el) return null;
        var cs = window.getComputedStyle(el);
        var r = el.getBoundingClientRect();
        return { display: cs.display, visibility: cs.visibility, h: Math.round(r.height) };
      }
      return {
        on: !!(page && page.classList.contains(ON)),
        locked: locked(),
        pageActive: pageActive(),
        hashSnap: hashSnap(),
        ready: ready(),
        painted: state.painted,
        cleared: state.cleared,
        lastReason: state.lastReason,
        slowShown: state.slowShown,
        paintedAt: state.paintedAt,
        slowAt: state.slowAt,
        note: vis(q('#' + NOTE)),
        noteText: (q('#' + NOTE) || {}).textContent || '',
        barHint: vis(q('#' + BARHINT)),
        chip: vis(chip0),
        chipText: chip0 ? chip0.textContent : '',
        distHint: vis(q('#' + DISTHINT)),
        distNum: vis(distNum),
        distNumText: distNum ? distNum.textContent : '',
        cards: host ? host.querySelectorAll('.snapshot-card:not([data-zf-tpl])').length : -1,
        emptyNote: !!(host && Array.prototype.some.call(host.querySelectorAll('.position-note'), function (n) {
          return n.id !== NOTE && window.getComputedStyle(n).display !== 'none';
        }))
      };
    }
  };
})();
