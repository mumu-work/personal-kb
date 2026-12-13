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
      批次一四二增补（BUG-226 路径C「历史回退」）：boot 窗口接管只管冷启动 20s，
        用户手势后即停——详情页→切他页→history.back() 时，index.html（冻结基线
        289,862B 任何批次不得改动）的 popstate 匿名处理器先注册先执行，navigate()
        只认 routeTitles 白名单，'project-detail/<id>' 必兜回 dashboard 并 pushState
        改写 hash。模块侧无法抢先摘除该匿名处理器，改走「事后纠偏重放」：
        hashchange 的 e.newURL 在遍历时刻捕获、保存深链原值（popstate 先 fire、
        其 pushState 不影响已捕获的 newURL），命中 #project-detail/<id> 即调
        ZF_M6.openDetail(id)（自带 navigate('project-detail') +
        replaceState('#project-detail/<id>')，页面与 hash 一并复位）。
        见下方「①+ 历史回退深链重放 replayPopDeep」。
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
      批次一四二增补（BUG-236 双态横幅重复）：归档+已删除双态项目上，
        本模块 patchBanner 先于 m6x observer 注入 #zfB139DeletedBanner 后，
        m6x 再注入 #zfM6xArchiveBanner（其存在性自检只看自己的 id），下一轮 sweep
        把后者也改写成删除态 → 两条逐字相同的删除横幅并存，且旧逻辑命中
        data-b139-deleted 早退、永不去重。修法：删除态分支先去重（保留 m6x 横幅
        承载删除态——摘除它会被 m6x observer 重建造成循环，故摘除本模块补注的
        #zfB139DeletedBanner），再进入改写/早退；clearResidue 空态清残留同步改为
        两条横幅都摘（旧逻辑 || 短路只摘第一条）。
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
  var TK = { until: Date.now() + 20000, userActed: false, busy: false, fired: 0, lastReason: '', initId: null, untrusted: 0 };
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

  /* ================= ①+ BUG-226：历史回退深链重放（批次一四二） =================
     与 boot 窗口接管互补：本重放响应「刚刚发生的真实遍历事件」，不受 20s 窗口与
     userActed 限制；解析失败 / 未命中 / 锁屏 / 无登录态一律不动 hash、不 pushState，
     等效回退到修复前行为（boot 接管仍兜冷启动底）。 */
  var POP = { fired: 0, lastId: null, lastAt: 0, lastReason: '' };
  function replayPopDeep(u, reason) {
    var m = String(u || '').match(/#project-detail\/([^?#]+)/);
    if (!m) return false;
    var id;
    try { id = decodeURIComponent(m[1]); } catch (e) { id = m[1]; }
    if (!id) return false;
    if (locked() || !hasAuth()) return false; /* 锁屏期不动手，boot 接管兜底 */
    if (detailActive() && curHashId() === id) return false; /* 已就位 */
    var M = m6();
    if (!M || typeof M.openDetail !== 'function') return false;
    var now = Date.now();
    if (POP.lastId === id && now - POP.lastAt < 800) return false; /* 同源事件级联去抖 */
    POP.lastId = id; POP.lastAt = now; POP.lastReason = reason; POP.fired += 1;
    try { M.openDetail(id); } catch (e) { console.warn('[b139] 历史回退深链重放失败：', (e && e.message) || e); }
    return true;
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
    /* 批次142 BUG-236：双态项目两条横幅可能并存，空态清残留须都摘（旧 || 短路只摘第一条） */
    var staleA = q('#zfM6xArchiveBanner', host);
    if (staleA) { staleA.parentNode.removeChild(staleA); changed = true; }
    var staleB = q('#zfB139DeletedBanner', host);
    if (staleB) { staleB.parentNode.removeChild(staleB); changed = true; }
    var st = m6State();
    if (st && st.detail) { st.detail = null; }
    if (changed) CLR.cleared += 1;
    return changed;
  }

  /* ================= ③ BUG-228：删除态横幅 ================= */
  var B228 = { patched: 0, injected: 0, restored: 0, deduped: 0 };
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
      var ownDel = q('#zfB139DeletedBanner', host);
      if (banner) {
        /* 批次142 BUG-236 去重（先于我方标记早退）：m6x 横幅与补注横幅并存时只留一条——
           保留 #zfM6xArchiveBanner 承载删除态（摘除它会被 m6x observer 按 id 自检重建、
           造成摘除-重建循环），摘除本模块补注的 #zfB139DeletedBanner */
        if (ownDel) { ownDel.parentNode.removeChild(ownDel); B228.deduped += 1; }
        if (banner.getAttribute('data-b139-deleted') === '1') return;
        banner.setAttribute('data-b139-deleted', '1');
        banner.style.cssText = DELETED_STYLE;
        banner.innerHTML = deletedBannerHtml(p);
        B228.patched += 1;
      } else if (!ownDel) {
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
      try { replayPopDeep(e && e.newURL, 'hashchange'); } catch (e2) {} /* 批次142：历史回退/地址栏深链事后纠偏重放 */
      sweep('hashchange');
    });
    window.addEventListener('popstate', function () { sweep('popstate'); });

    /* 用户手势（非锁屏界面的真实导航意图）立即关闭接管窗口。
       批次144（BUG-237①）：只认 isTrusted=true 的真实用户事件——程序化 .click()/.dispatchEvent
       （含测试 harness 的合成点击）一律不置 userActed、只计数，供探针/QA 核对 */
    function onGesture(e) {
      if (e && e.isTrusted === false) { TK.untrusted++; return; }
      if (!locked()) TK.userActed = true;
    }
    window.addEventListener('pointerdown', onGesture, true);
    window.addEventListener('keydown', onGesture, true);
    /* click 不是手势采集点（不置 userActed），但统计非受信 click 供探针核对 QA 现场的
       「程序化点击」证据——只计数，永不置位 */
    window.addEventListener('click', function (e) {
      if (e && e.isTrusted === false) TK.untrusted++;
    }, true);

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
        takeover: { fired: TK.fired, lastReason: TK.lastReason, userActed: TK.userActed, untrusted: TK.untrusted, initId: TK.initId, detailActive: detailActive(), hashId: curHashId() },
        replay: { fired: POP.fired, lastId: POP.lastId, lastReason: POP.lastReason },
        cleared: CLR.cleared,
        banner: { patched: B228.patched, injected: B228.injected, restored: B228.restored, deduped: B228.deduped },
        dropdown: { seen: D229.seen, filtered: D229.filtered }
      };
    }
  };

  ZM.define('b139', { init: init });
})();
