/* ============================================================
   批次一三九（mod-b139）：M6 项目详情四缺陷同域同批修，全部运行时注入，零 SQL
   ① BUG-226「深链/刷新进项目详情回落知识总览（dashboard）」
      根因链（取证）：app.js boot() 只特判 #interviews 深链；其余深链走
        nav('dashboard') →（pushState 把 hash 改写成 #dashboard）→ nav('project-detail/<id>')
        而 index.html navigate() 对不在 routeTitles 的 'project-detail/<id>' 一律兜回 dashboard，
        于是详情 DOM 已被 mod-project route() 渲染、容器却被切回 display:none。
      修法：boot 窗口期（init 起 20s）幂等「深链接管重放」——目标 id 依次取
        当前 hash / init 时捕获的原深链 / ZF_M6._state.view（详情已渲染的证据），
        只要 #page-project-detail 未 active 或 hash 不对就调 ZF_M6.openDetail(id) 重放；
        有登录态才动手（锁屏期跳过），用户一旦在非锁屏界面 pointerdown/keydown
        （含导航离开）立即停手，到期自动关闭窗口。不碰 app.js boot 本体。
   ② BUG-227「记录不存在时残留上一项目归档横幅/头部/警示区」
      根因链（取证）：loadDetail 失败/空记录分支只重写 #zfM6Detail innerHTML，
        不回重置 #projectPageTitle、.page-actions，也不清 M6.detail；
        mod-m6x 的 injectArchiveBanner 读 M6.detail（上一项目）+ 当前 hash id，
        经 MutationObserver 把上一项目的归档横幅重新注入空态页。
      修法：observer 盯 #page-project-detail，空态判据（.zf-m6-empty strong 含
        「项目不存在」/「读取失败」）命中即：标题复位「项目档案」、清空 .page-actions、
        摘除残留横幅、置空 ZF_M6._state.detail（断 m6x 重注入的数据源）。
        全部幂等（值相同不写），不会把真空态改成假。
   ③ BUG-228「已删除项目仍显示 关联保持有效（归档不失效）」
      根因：mod-m6x injectArchiveBanner 只判 archived_at、不判 deleted_at，
        与删除确认文案「删除后两端关联会一并失效」冲突。
      修法（总调度口径）：deleted_at 优先——已删除项目改写横幅为删除态口径
        （🗑 已删除 + 删除日期 +「30 天内可恢复；删除后两端关联一并失效」）；
        已删除但未归档（m6x 本就不注入）由本模块补一条同款删除态横幅；
        仅未删除的归档项目保留 m6x 原「归档不失效」文案。
   ④ BUG-229「+ 关联知识节点弹窗节点下拉混入已删除节点」
      根因：openLinkForm 的 #zfM6LNode 直接用 api().nodes()（v_nodes select=*）
        全量铺选项，含 deleted_at 非空的回收站节点，选中提交才被服务端拒。
      修法（总调度口径）：observer 发现新填充的下拉即置灰并取 api().nodes()，
        按 deleted_at IS NULL 过滤选项（归档节点保留可选，对齐 M6-F10），
        过滤完恢复可用；空选项时同步置灰提交键。拉取失败去标记留原样
        （回退修复前行为，不误删可用选项）。
   ============================================================ */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) return;
  if (window.ZF_B139) return;

  var VER = 'b139';
  function q(s, r) { return (r || document).querySelector(s); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function locked() {
    return !!(document.body && document.body.classList.contains('zf-locked'));
  }
  function m6() { return window.ZF_M6 || null; }
  function m6State() {
    try { return (window.ZF_M6 && window.ZF_M6._state) || null; } catch (e) { return null; }
  }
  function hasAuth() {
    try {
      var api = (ZM.api && ZM.api.API) || window.ZF_API;
      var s = (api && api.session && api.session()) || null;
      return !!(s && s.access_token);
    } catch (e) { return false; }
  }

  /* ================= ① BUG-226：深链接管重放 ================= */
  var TK = { until: Date.now() + 20000, userActed: false, busy: false, fired: 0, lastReason: '', initId: null };
  var m0 = String(location.hash || '').match(/^#project-detail\/([^?#]+)/);
  if (!m0) {
    /* boot 可能先于本模块 eval 把 hash 改写成 #dashboard(线上真实时序,红控 L2 抓到):
       performance navigation entry 的 name = 文档初始 URL(含 fragment),据此兜底捕获 */
    try {
      var nav0 = (performance.getEntriesByType && performance.getEntriesByType('navigation')[0]) || null;
      m0 = String((nav0 && nav0.name) || '').match(/#project-detail\/([^?#]+)/);
    } catch (e) {}
  }
  if (m0) { try { TK.initId = decodeURIComponent(m0[1]); } catch (e) { TK.initId = m0[1]; } }

  function curHashId() {
    var m = String(location.hash || '').match(/^#project-detail\/([^?#]+)/);
    if (!m) return null;
    try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
  }
  function detailActive() {
    var p = q('#page-project-detail');
    return !!p && p.classList.contains('active');
  }
  function targetId() {
    var h = curHashId();
    if (h) return h;
    if (TK.initId) return TK.initId;
    var st = m6State();
    if (st && st.view && st.view.kind === 'detail' && st.view.id) return st.view.id;
    return null;
  }
  function takeover(reason) {
    if (TK.userActed || TK.busy || Date.now() > TK.until) return;
    if (locked() || !hasAuth()) return;
    var id = targetId();
    if (!id) return;
    if (detailActive() && curHashId() === id) return; /* 已就位 */
    var M = m6();
    if (!M || typeof M.openDetail !== 'function') return;
    TK.busy = true;
    TK.fired += 1;
    TK.lastReason = reason;
    try { M.openDetail(id); } catch (e) { console.warn('[b139] 深链接管重放失败：', (e && e.message) || e); }
    setTimeout(function () { TK.busy = false; }, 400);
  }
  function scheduleTk(reason) {
    setTimeout(function () { try { takeover(reason); } catch (e) {} }, 0);
  }

  /* ================= ② BUG-227：失败空态清残留 ================= */
  var CLR = { cleared: 0 };
  function isEmptyState(host) {
    var st = q('.zf-m6-empty strong', host);
    if (!st) return false;
    var t = String(st.textContent || '');
    return t.indexOf('项目不存在') >= 0 || t.indexOf('读取失败') >= 0;
  }
  function clearResidue() {
    var host = q('#zfM6Detail');
    if (!host || !isEmptyState(host)) return false;
    var changed = false;
    var title = q('#projectPageTitle');
    if (title && title.textContent !== '项目档案') { title.textContent = '项目档案'; changed = true; }
    var page = q('#page-project-detail');
    var acts = page && q('.page-actions', page);
    if (acts && acts.innerHTML !== '') { acts.innerHTML = ''; changed = true; }
    var stale = q('#zfM6xArchiveBanner', host) || q('#zfB139DeletedBanner', host);
    if (stale) { stale.parentNode.removeChild(stale); changed = true; }
    var st = m6State();
    if (st && st.detail) { st.detail = null; }
    if (changed) CLR.cleared += 1;
    return changed;
  }

  /* ================= ③ BUG-228：删除态横幅 ================= */
  var B228 = { patched: 0, injected: 0, restored: 0 };
  var DELETED_STYLE = 'display:flex;align-items:center;gap:10px;padding:10px 14px;' +
    'border:1px solid rgba(164,34,26,.35);border-radius:12px;' +
    'background:rgba(164,34,26,.08);color:#a4221a;font-size:12px;margin-bottom:2px;flex-wrap:wrap';
  function deletedBannerHtml(p) {
    return '<span style="font-weight:600">🗑 项目已删除</span>' +
      '<span>删除于 ' + esc(String(p.deleted_at).slice(0, 10)) + '，</span>' +
      '<span style="flex:1"></span>' +
      '<span style="color:var(--muted,#7b8781);font-size:11px">30 天内可恢复；删除后两端关联一并失效</span>';
  }
  function patchBanner() {
    var host = q('#zfM6Detail');
    if (!host || !host.firstChild) return;
    if (isEmptyState(host)) return; /* 失败空态由 ② 负责 */
    var st = m6State();
    var p = st && st.detail && st.detail.project;
    if (!p) return;
    if (st && st.view && st.view.kind === 'detail' && st.view.id && p.id !== st.view.id) return; /* 加载窗口陈旧 detail 跳过 */
    var banner = q('#zfM6xArchiveBanner', host);
    if (p.deleted_at) {
      if (banner) {
        if (banner.getAttribute('data-b139-deleted') === '1') return;
        banner.setAttribute('data-b139-deleted', '1');
        banner.style.cssText = DELETED_STYLE;
        banner.innerHTML = deletedBannerHtml(p);
        B228.patched += 1;
      } else if (!q('#zfB139DeletedBanner', host)) {
        /* 已删除但未归档：m6x 不注入，由本模块补删除态口径 */
        var nb = document.createElement('div');
        nb.id = 'zfB139DeletedBanner';
        nb.setAttribute('data-b139-deleted', '1');
        nb.style.cssText = DELETED_STYLE;
        nb.innerHTML = deletedBannerHtml(p);
        host.insertBefore(nb, host.firstChild);
        B228.injected += 1;
      }
    } else {
      /* 未删除项目：清掉本模块打过的删除态标记,让 m6x observer 按原口径重建横幅。
         否则从已删除项目切到未删除归档项目时,被改写的 #zfM6xArchiveBanner 残留删除文案(线上红控 L4b 抓到) */
      var own = q('#zfB139DeletedBanner', host);
      if (own) { own.parentNode.removeChild(own); B228.restored += 1; }
      if (banner && banner.getAttribute('data-b139-deleted') === '1') {
        banner.parentNode.removeChild(banner); B228.restored += 1;
      }
    }
    /* 未删除的归档项目：保留 m6x 原「归档不失效」口径，不动 */
  }

  /* ================= ④ BUG-229：关联弹窗下拉过滤已删除节点 ================= */
  var D229 = { filtered: 0, seen: 0 };
  function filterLinkDropdown() {
    var sel = q('#zfM6LNode');
    if (!sel || !sel.options || !sel.options.length) return;
    if (sel.getAttribute('data-b139-done') === '1') return;
    var api = window.ZF_API;
    if (!api || typeof api.nodes !== 'function') return;
    sel.setAttribute('data-b139-done', '1');
    sel.disabled = true; /* 过滤未落前不出可点选项 */
    api.nodes().then(function (rows) {
      var alive = {};
      (rows || []).forEach(function (n) { if (n && !n.deleted_at) alive[String(n.id)] = 1; });
      var removed = 0;
      Array.prototype.slice.call(sel.options).forEach(function (op) {
        if (op.value && !alive[String(op.value)]) { sel.removeChild(op); removed += 1; }
      });
      D229.seen += 1;
      D229.filtered += removed;
      sel.disabled = false;
      var btn = q('#zfM6LinkSubmit');
      if (btn && !sel.options.length) btn.disabled = true;
    }).catch(function () {
      /* 拉取失败：去标记、回退修复前行为（留原选项），不误伤 */
      sel.disabled = false;
      sel.removeAttribute('data-b139-done');
    });
  }

  /* ================= observer 与触发点 ================= */
  function sweep(reason) {
    try { clearResidue(); } catch (e) {}
    try { patchBanner(); } catch (e) {}
    try { filterLinkDropdown(); } catch (e) {}
    if (reason) scheduleTk(reason);
  }

  function init() {
    /* ① 触发点：init 立即 + 定时梯度 + render/ready 广播 + 生命周期与路由事件 */
    scheduleTk('init');
    [300, 800, 1600, 3000, 6000, 10000, 15000].forEach(function (t) {
      setTimeout(function () { try { takeover('t+' + t); } catch (e) {} }, t);
    });
    if (ZM.on) {
      ZM.on('render', function () { sweep('render'); });
      ZM.on('ready', function () { sweep('ready'); });
    }
    window.addEventListener('load', function () { sweep('load'); });
    window.addEventListener('pageshow', function () { sweep('pageshow'); });
    window.addEventListener('hashchange', function (e) {
      try {
        var m = String((e && e.newURL) || '').match(/#project-detail\/([^?#]+)/);
        if (m) TK.initId = decodeURIComponent(m[1]); /* 处理器注册晚于 app,hash 或已被改写,newURL 仍是请求原值 */
      } catch (e2) {}
      sweep('hashchange');
    });
    window.addEventListener('popstate', function () { sweep('popstate'); });

    /* 用户手势（非锁屏界面的真实导航意图）立即关闭接管窗口 */
    function onGesture() { if (!locked()) TK.userActed = true; }
    window.addEventListener('pointerdown', onGesture, true);
    window.addEventListener('keydown', onGesture, true);

    /* ②③④ 共用一个 observer：详情页壳 + 弹窗（body 级，60ms 防抖） */
    if (window.MutationObserver) {
      var timer = null;
      new MutationObserver(function () {
        if (timer) return;
        timer = setTimeout(function () {
          timer = null;
          sweep('mutate');
        }, 60);
      }).observe(document.body, { childList: true, subtree: true });
    }
  }

  window.ZF_B139 = {
    version: VER,
    probe: function () {
      return {
        takeover: { fired: TK.fired, lastReason: TK.lastReason, userActed: TK.userActed, initId: TK.initId, detailActive: detailActive(), hashId: curHashId() },
        cleared: CLR.cleared,
        banner: { patched: B228.patched, injected: B228.injected, restored: B228.restored },
        dropdown: { seen: D229.seen, filtered: D229.filtered }
      };
    }
  };

  ZM.define('b139', { init: init });
})();
