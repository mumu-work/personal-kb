/* 知返 · 批次一二一 mod-b121：两处「筛选后计数不更新」修复（QA 批次117 实测）
   ------------------------------------------------------------------
   模块化纪律：本文件经 ZF_MOD_FILES 注册（app.js 一行 'b121'），零 SQL 变更，index.html 冻结。
   两件事：
   ① M7-F08 面试复盘搜索态计数：app.js m7RenderList 的 #zoIvListCount 恒按 m7Filtered()
      （公司/时间/结果筛选，不含搜索）计数；ZO_M7.search 激活时正文已是 m7SearchResult()
      的搜索命中列表，计数仍显示未筛选总数（空搜索也显示「共 2 场 · 2 题」）。
      ZO_M7 是 app.js 闭包变量、模块不可达，故本模块：
      - 包装 ZM.api.API.ivSearch 捕获最近一次搜索结果（逐条含 sessionId）；
      - MutationObserver 监听 #page-interviews；搜索态（DOM 信号：m7SearchResult 恒渲染
        「返回场次列表」按钮）且捕获词与页面上「搜索「词」」一致时，按
        去重 sessionId=场数 / items.length=题数 重写计数（空命中→「共 0 场 · 0 题」）；
        非搜索态不动既有计数（m7Filtered 口径本就正确）。
      注意：全局搜索页（M9-F26b）也调 ivSearch，故捕获必须校验 query 一致才覆盖，
      防止跨页陈旧结果误写计数。
   ② BUG-156 复测·状态流水「共 N 条」计数守卫：QA 批次117 报 zfFlowType 筛选后行已过滤
      但计数停留未筛选总数。本批线上实测（类型/节点/日期筛选 + 导航往返 + b75 全部事件
      视图）计数均正确跟随——it18 计数代码自批次63 起与行重绘同在 paintFlow 尾部，
      缺陷在现网未复现（疑似 QA 侧旧缓存或特定时序）。为消除任何路径下计数滞后的残余
      可能，加不变量守卫：render 事件与筛选条 change 后经门面重跑幂等的
      ZF_EV.paintFlow / ZF_B75.paintAll（全量重算行+计数），并在计数元素打
      data-b121-guard 标记（冒烟红控判据）。
   ------------------------------------------------------------------ */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) return;
  if (window.ZF_B121) return;
  var VER = 'b121';

  function q(sel, root) { return (root || document).querySelector(sel); }

  /* ==================== ① M7-F08 面试搜索态计数 ==================== */
  var lastSearch = null;   /* {items:[], total:N, query:'', err:''} —— 最近一次 ivSearch 结果 */

  function wrapIvSearch() {
    var A = ZM.api && ZM.api.API;
    if (!A || typeof A.ivSearch !== 'function') return;
    if (A.ivSearch.__b121) return;   /* 幂等：重复 init 不套双层 */
    var orig = A.ivSearch;
    var w = function (kw) {
      var args = arguments;
      return Promise.resolve(orig.apply(this, args)).then(function (r) {
        lastSearch = {
          items: (r && r.items) || [],
          total: Number((r && r.total) || 0),
          query: String(kw == null ? '' : kw),
          err: ''
        };
        return r;
      }, function (e) {
        /* 搜索失败时 m7DoSearch 也置 {items:[],total:0,err}，计数同样归零 */
        lastSearch = { items: [], total: 0, query: String(kw == null ? '' : kw), err: String((e && e.message) || e || '') };
        throw e;
      });
    };
    w.__b121 = true;
    A.ivSearch = w;
  }

  function ivCountText() {
    if (!lastSearch) return null;
    var seen = {}, s = 0;
    lastSearch.items.forEach(function (it) {
      var sid = it && (it.sessionId || it.session_id || it.id);
      if (sid == null) return;
      var k = String(sid);
      if (!seen[k]) { seen[k] = 1; s += 1; }
    });
    return '共 ' + s + ' 场 · ' + lastSearch.items.length + ' 题';
  }

  function fixIvCount() {
    var page = q('#page-interviews');
    if (!page) return false;
    var cntEl = q('#zoIvListCount', page);
    if (!cntEl) return false;
    /* 搜索态 DOM 信号：m7SearchResult 恒渲染「返回场次列表」按钮 */
    if (!q('[data-m7-act="clear-search"]', page)) return false;
    /* 捕获与当前页面搜索词一致才覆盖（全局搜索页同源调用会污染 lastSearch） */
    var h3 = q('.zf-iv-sec h3', page);
    var m = h3 && (h3.textContent || '').match(/搜索「([^」]*)」/);
    if (!m) return false;
    if (!lastSearch || lastSearch.query !== m[1]) return false;
    var text = ivCountText();
    if (!text) return false;
    if (cntEl.textContent !== text) cntEl.textContent = text;   /* 等值不写，防 observer 自激 */
    cntEl.title = '当前搜索结果合计';
    if (cntEl.getAttribute('data-b121') !== 'search') cntEl.setAttribute('data-b121', 'search');
    return true;
  }

  var ivScheduled = false;
  function scheduleFix() {
    if (ivScheduled) return;
    ivScheduled = true;
    setTimeout(function () { ivScheduled = false; fixIvCount(); }, 0);
  }

  var ivObs = null;
  function ensureIvObs() {
    if (ivObs) return;
    var page = q('#page-interviews');
    if (!page) return;
    /* #page-interviews 是 index.html 静态 section，m7RenderList 只换宿主 innerHTML，observer 持续有效 */
    ivObs = new MutationObserver(scheduleFix);
    ivObs.observe(page, { childList: true, subtree: true });
  }

  /* ==================== ② 状态流水计数守卫 ==================== */
  function guardFlow() {
    try {
      if (window.ZF_EV && typeof window.ZF_EV.paintFlow === 'function') window.ZF_EV.paintFlow();
    } catch (e) { /* 静默：守卫不影响既有渲染 */ }
    try {
      if (window.ZF_B75 && window.ZF_B75.state && window.ZF_B75.state.view === 'all' &&
          typeof window.ZF_B75.paintAll === 'function') window.ZF_B75.paintAll();
    } catch (e) { /* 静默 */ }
    var c1 = q('#zfFlowCount');
    if (c1) c1.setAttribute('data-b121-guard', VER);
    var c2 = q('#zfb75Count');
    if (c2) c2.setAttribute('data-b121-guard', VER);
  }

  var flowScheduled = false;
  function scheduleGuardFlow() {
    if (flowScheduled) return;
    flowScheduled = true;
    setTimeout(function () { flowScheduled = false; guardFlow(); }, 60);
  }

  function bindFlowGuard() {
    /* 捕获阶段监听筛选条 change：it18 的 #zfFlowType/#zfFlowNode/收编日期输入（data-zf18 无 id），
       b75 的 #zfb75Type/#zfb75Node/#zfb75From/#zfb75To —— 既有处理器先跑，守卫在其后重跑幂等重绘 */
    document.addEventListener('change', function (e) {
      var t = e.target;
      if (!t) return;
      var id = t.id || '';
      if (id === 'zfFlowType' || id === 'zfFlowNode' ||
          id === 'zfb75Type' || id === 'zfb75Node' || id === 'zfb75From' || id === 'zfb75To' ||
          (t.dataset && t.dataset.zf18)) {
        scheduleGuardFlow();
      }
    }, true);
  }

  /* ==================== 装配 ==================== */
  function init() {
    try { wrapIvSearch(); } catch (e) { console.error('[mod:b121] wrapIvSearch', e); }
    try { ensureIvObs(); } catch (e) { console.error('[mod:b121] obs', e); }
    try { bindFlowGuard(); } catch (e) { console.error('[mod:b121] flow', e); }
    ZM.on('render', function () {
      try { ensureIvObs(); } catch (e) { /* 静默 */ }
      scheduleFix();
      scheduleGuardFlow();
    });
  }

  window.ZF_B121 = {
    version: VER,
    fixIvCount: fixIvCount,
    guardFlow: guardFlow,
    lastSearch: function () { return lastSearch; }
  };
  ZM.define('b121', { init: init });
})();
