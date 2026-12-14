/* ============================================================
   批次二三一（mod-b231）：BUG-231 慢网首刷 settle 期「假空态、无加载中」
   ------------------------------------------------------------------
   现场（批次134 复验 BUG-214 慢网用例，CDP ~500kbps/高延迟整页重载直达
   #interviews）：settle 阶段（约 10~13s）页面停在 index.html 冻结文案
   「暂无面试场次 面试表仅有问题、回答、备注三列…」，没有任何加载中指示；
   10~13s 后自动渲染出真实场次（非 BUG-214 回归，属体验优化项）。
   根因：冻结页 .position-note 只由 app.js m7Shell() 隐藏，而 m7Shell 只在
   M7 渲染链（bootHash→m7OpenList→m7RenderList）里被调用；boot 的 await 链
   未走完时页面看不到任何「正在加载」信号，用户可能误判「真的没有场次」。
   修法：本模块（注册在 ZF_MOD_FILES 首位，先于其他模块执行）在「未锁屏 +
   面试页激活或 hash 指向 #interviews + #interviewMain 尚无真实落笔」时，
   主动把 #interviewMain 显示出来并写入「正在加载面试库…」加载态，同时
   隐藏冻结假空态（只加页面级 class，不改 index.html）。
   - 让位条件：M7 自己落笔（m7RenderList 会整体替换 #interviewMain，本模块
     的占位节点随之消失）→ 本模块检测到非空且不含自己的标记即停止再画；
   - 与 b133 首刷保底重放共存：b133 的 mainBlank() 判据已把本模块占位块排除
     （占位≠已落笔），保底重放照旧触发，不会因加载态把重放挡住；
   - 零 SQL、零业务写；探针 window.ZF_B231.probe() 供冒烟/复测。
   ============================================================ */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) return;
  if (window.ZF_B231) return;

  var MARK = 'zf-b231-loading';
  var state = { painted: 0, cleared: 0, lastReason: '', stopped: false };

  function q(s) { return document.querySelector(s); }
  function locked() {
    return !!(document.body && document.body.classList.contains('zf-locked'));
  }
  function pageActive() {
    var p = q('#page-interviews');
    return !!p && p.classList.contains('active');
  }
  function hashIv() { return String(location.hash || '').indexOf('#interviews') === 0; }
  function mainEl() { return q('#interviewMain'); }

  /* #interviewMain 是否有真实落笔（本模块自己的占位不算） */
  function realContent(el) {
    if (!el) return false;
    var html = String(el.innerHTML || '');
    /* 去掉自己的占位块后再判（占位块内不含嵌套 div，正则安全） */
    html = html.replace(/<div class="zf-b231-loading"[\s\S]*?<\/div>/g, '');
    return html.replace(/<[^>]*>/g, ' ').replace(/[\s\u00a0]+/g, '') !== '';
  }

  function ensureStyle() {
    if (q('#zfB231Style')) return;
    var st = document.createElement('style');
    st.id = 'zfB231Style';
    /* 只做「带类祖先 → 正向命中」，不用 :not() 后代选择器（批次205s 教训） */
    st.textContent = '#page-interviews.zf-b231-on .position-note{display:none!important}' +
      '#page-interviews.zf-b231-on #interviewMain{display:block}' +
      '.zf-b231-loading{padding:28px 18px;border:1px dashed var(--line,#e3e6df);border-radius:14px;' +
      'background:var(--surface,#fffefa);color:var(--muted,#7b8781);font-size:13px;line-height:1.7}' +
      '.zf-b231-loading b{color:var(--text,#20302a);font-weight:600}';
    (document.head || document.documentElement).appendChild(st);
  }

  function paint(reason) {
    if (locked()) return false;
    if (!pageActive() && !hashIv()) return false;
    var page = q('#page-interviews');
    var main = mainEl();
    if (!page || !main) return false;
    if (realContent(main)) { state.stopped = true; return false; }
    ensureStyle();
    page.classList.add('zf-b231-on');
    main.hidden = false;
    if (!main.querySelector('.' + MARK)) {
      main.innerHTML = '<div class="' + MARK + '"><b>正在加载面试库…</b> 首次打开或弱网下需要稍等，' +
        '加载完成后会自动显示场次列表。</div>';
    }
    state.painted += 1;
    state.lastReason = reason;
    return true;
  }

  function tryPaint(reason) {
    try { paint(reason); } catch (e) { /* 静默：体验层不阻断页面 */ }
  }

  function init() {
    /* 触发点：模块装载即一次 + 定时梯度覆盖 boot 的 await 窗口 */
    tryPaint('init');
    [0, 300, 800, 1600, 3000, 6000, 10000].forEach(function (t) {
      setTimeout(function () { tryPaint('t+' + t); }, t);
    });
    window.addEventListener('hashchange', function () { tryPaint('hashchange'); });
    window.addEventListener('popstate', function () { tryPaint('popstate'); });
    window.addEventListener('load', function () { tryPaint('load'); });
    window.addEventListener('pageshow', function () { tryPaint('pageshow'); });
    if (ZM.on) ZM.on('render', function () { tryPaint('render'); });
    var page = q('#page-interviews');
    if (page && window.MutationObserver) {
      var timer = null;
      new MutationObserver(function () {
        if (timer) return;
        timer = setTimeout(function () {
          timer = null;
          tryPaint('mutate');
        }, 100);
      }).observe(page, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
    }
  }

  window.ZF_B231 = {
    version: 'b231',
    state: state,
    probe: function () {
      var main = mainEl();
      return {
        painted: state.painted,
        cleared: state.cleared,
        lastReason: state.lastReason,
        stopped: state.stopped,
        pageActive: pageActive(),
        hashIv: hashIv(),
        hasPlaceholder: !!(main && main.querySelector('.' + MARK)),
        mainHasReal: realContent(main),
        pageOn: !!(q('#page-interviews') || {}).classList && q('#page-interviews').classList.contains('zf-b231-on')
      };
    }
  };

  ZM.define('b231', { init: init });
})();
