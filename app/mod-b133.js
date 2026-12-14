/* ============================================================
   批次一三三（mod-b133）：两项同源修复，全部运行时注入，index.html 冻结不动
   ① BUG-214「整页重载进 #interviews 首刷假空态」
      现场：整页重载后面板停在 index.html 冻结文案「暂无面试场次」，
            而此时 ZO_M7.loaded=true / sessions 有真实场次 / #interviewMain 为空
            （批133 实测：open #interviews 后 8s 采样 {loaded:true, sessions:4,
             noteHidden:false, mainLen:0}，手动再次进列表/刷新才渲染）。
      根因链（取证结论）：冻结页的 .position-note 只由 app.js m7Shell() 隐藏；
            M7 首刷只有一条触发链——
              boot() →（await API.schema → loadAll → loadProfile → renderAll）
              → bootHash() → m7OpenList() → m7Go() → nav('interviews')
              → ZF_UI.navigate 包装 → intent.fn() = m7RenderList()
            M7 自己的数据（ivSessions）与 boot 的 loadAll 无依赖，在 zoM7Init 的
            setTimeout 里早就绪；但渲染被整条 boot 的 await 链卡住，boot 慢/失败的
            整个窗口里页面只能停在被冻结的假空态上。批128「整页重载可解」只是 boot
            恰好在观测窗口内跑完；批132 变慢后窗口拉长，只剩手动重进列表才渲染。
      修法：在 boot 链之外加幂等「首刷保底重放」——当 #page-interviews 处于 active、
            location.hash 以 #interviews 开头、有登录态（SB.session.access_token）、
            且 #interviewMain 内没有任何已落笔内容时，直接调 window.ZF_M7.bootHash()
            （复用同一条 M7 渲染链，只是不再等 boot）。
            条件在真实落笔后立刻为假（m7RenderList / m7RenderSession 都会写非空 HTML），
            M7 自有态「正在读取面试库…」「还没有面试记录」「数据暂不可读」同样让条件转假，
            所以不会把真空态改成假，也不会跟 boot 自己的 bootHash 叠成重复重绘。
            触发点：模块 init 立即一次 + 定时梯度 [0,300,800,1600,3000,6000,10000]
            + ZF_MOD 的 render 广播 + window load / pageshow / hashchange / popstate
            + MutationObserver 盯 #page-interviews（class 与子树，100ms 防抖），最多 10 次。
   ② BUG-215「场次标签弹窗『已挂标签』快照陈旧」
      现状：m7OpenTagModal 的 have 直接读 ZO_M7.session.tags（app.js m7OpenTagModal）。
            m7SaveTag → API.ivTagAdd → m7Load(true) → m7RepaintCurrent → m7RenderSession(id)
            这条路是异步的；且 m7Load 只替换 ZO_M7.sessions，从不回写 ZO_M7.session。
            重开弹窗早于该次 ivSession 返回（或该次 fetch 失败）时，快照仍是旧标签。
      修法（任务书二选一取 B「加标签成功后就地更新快照」）：
            包装 API.ivTagAdd / API.ivTagDetach（Object.assign 挂上的普通方法，可安全替换），
            只在原 promise 成功回调里把标签就地并入/摘出 ZO_M7.session（以及同 id 的
            ZO_M7.sessions 行）、ZO_M7.question（以及同 id 的 ZO_M7.questions 行）的 tags。
            不接管点击、不在打开弹窗前加网络等待、不复刻 app.js 的校验与写库逻辑；
            原 promise 原样返回，m7SaveTag / m7DetachTag / mod-b131 / mod-b134 既有
            .then 链逐字不受影响。
   ============================================================ */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) return;
  if (window.ZF_B133) return;

  var VER = 'b133';
  function q(s, r) { return (r || document).querySelector(s); }
  function locked() {
    return !!(document.body && document.body.classList.contains('zf-locked'));
  }
  function m7State() {
    return (window.ZF_M7 && window.ZF_M7._state) || null;
  }
  function apiObj() {
    return (ZM.api && ZM.api.API) || null;
  }

  /* ================= ① BUG-214：首刷保底重放 ================= */
  var FP = { attempts: 0, max: 10, busy: false, lastReason: '', fired: 0 };

  function pageActive() {
    var p = q('#page-interviews');
    return !!p && p.classList.contains('active');
  }

  /* 已落笔判据：#interviewMain 有可见文字即视为 M7 已经画过（含它自己的加载/空态文案）
     批次二三〇 注记：b231 的 settle 加载占位（<div class="zf-b231-loading">）不是落笔，
     必须先把占位块剔掉再判，否则占位会把本模块的首刷保底重放挡死（BUG-214 回退风险）。 */
  function mainBlank() {
    var m = q('#interviewMain');
    if (!m) return false;
    var html = String(m.innerHTML || '').replace(/<div class="zf-b231-loading"[\s\S]*?<\/div>/g, '');
    var txt = html.replace(/<[^>]*>/g, ' ').replace(/[\s\u00a0]+/g, '');
    return txt === '';
  }

  function hasAuth() {
    try {
      var api = apiObj();
      var s = (api && api.session && api.session()) || null;
      return !!(s && s.access_token);
    } catch (e) { return false; }
  }

  function needPaint() {
    if (locked() || !pageActive() || !hasAuth() || !mainBlank()) return false;
    return String(location.hash || '').indexOf('#interviews') === 0;
  }

  function fire(reason) {
    if (FP.busy || FP.attempts >= FP.max) return;
    if (!needPaint()) return;
    var m7 = window.ZF_M7;
    if (!m7 || typeof m7.bootHash !== 'function') return;
    FP.busy = true;
    FP.attempts += 1;
    FP.lastReason = reason;
    var ok = false;
    try { ok = m7.bootHash(); }
    catch (e) { console.warn('[b133] 首刷保底重放失败：', (e && e.message) || e); }
    if (ok) { FP.fired += 1; }
    /* 400ms 内不再重放：让 m7RenderList 自己把「正在读取面试库…」落笔 */
    setTimeout(function () { FP.busy = false; }, 400);
  }

  function schedule(reason) {
    setTimeout(function () { try { fire(reason); } catch (e) {} }, 0);
  }

  /* ================= ② BUG-215：标签缓存就地同步 ================= */
  var TS = { wrapped: false, applied: 0 };

  function tagName(t) {
    return (t && t.name != null) ? String(t.name) : String(t == null ? '' : t);
  }

  /* 把一次成功的挂/摘标签同步回 M7 的内存快照（不改 app.js 的任何业务判定） */
  function applyTag(objectType, objectId, name, add) {
    var st = m7State();
    if (!st || !name) return;
    var list = [];
    if (objectType === 'session') {
      if (st.session && String(st.session.id) === String(objectId)) list.push(st.session);
      (st.sessions || []).forEach(function (s) {
        if (s && String(s.id) === String(objectId) && s !== st.session) list.push(s);
      });
    } else if (objectType === 'question') {
      if (st.question && String(st.question.id) === String(objectId)) list.push(st.question);
      (st.questions || []).forEach(function (x) {
        if (x && String(x.id) === String(objectId) && x !== st.question) list.push(x);
      });
    } else {
      return;
    }
    var hit = 0;
    list.forEach(function (o) {
      var tags = Array.isArray(o.tags) ? o.tags.slice() : [];
      if (add) {
        var names = tags.map(tagName);
        if (names.indexOf(name) < 0) tags.push({ name: name });
      } else {
        tags = tags.filter(function (t) { return tagName(t) !== name; });
      }
      o.tags = tags;
      hit += 1;
    });
    if (hit) TS.applied += 1;
  }

  function wrapTagApi() {
    var api = apiObj();
    if (!api || api.__b133Tags) return false;
    var add = api.ivTagAdd, det = api.ivTagDetach;
    if (typeof add !== 'function' || typeof det !== 'function') return false;
    api.ivTagAdd = function (objectType, objectId, tag) {
      var p = add.apply(this, arguments);
      try {
        if (p && typeof p.then === 'function') {
          p.then(function () { applyTag(objectType, objectId, String(tag == null ? '' : tag).trim(), true); });
        }
      } catch (e) {}
      return p;
    };
    api.ivTagDetach = function (objectType, objectId, tag) {
      var p = det.apply(this, arguments);
      try {
        if (p && typeof p.then === 'function') {
          p.then(function () { applyTag(objectType, objectId, String(tag == null ? '' : tag).trim(), false); });
        }
      } catch (e) {}
      return p;
    };
    api.__b133Tags = true;
    return true;
  }

  /* ================= 装配 ================= */
  function init() {
    /* ② 先包 API：早于任何一次用户点击生效 */
    try { TS.wrapped = wrapTagApi(); } catch (e) { console.warn('[b133] 标签接口包装失败：', e); }

    /* ① 触发点一：模块加载即试一次（boot 慢时这次就能把假空态换掉） */
    schedule('init');

    /* ① 触发点二：定时梯度，覆盖 boot 卡在任何 await 上的窗口 */
    [0, 300, 800, 1600, 3000, 6000, 10000].forEach(function (t) {
      setTimeout(function () { try { fire('t+' + t); } catch (e) {} }, t);
    });

    /* ① 触发点三：整轮渲染广播（boot 走到 renderAll 即有一次机会，早于它自己的 bootHash） */
    if (ZM.on) ZM.on('render', function () { schedule('render'); });

    /* ① 触发点四：页面生命周期与路由变化 */
    window.addEventListener('load', function () { schedule('load'); });
    window.addEventListener('pageshow', function () { schedule('pageshow'); });
    window.addEventListener('hashchange', function () { schedule('hashchange'); });
    window.addEventListener('popstate', function () { schedule('popstate'); });

    /* ① 触发点五：页面壳变化（从别页切回面试库、锁屏解除后重进） */
    var host = q('#page-interviews');
    if (host && window.MutationObserver) {
      var timer = null;
      new MutationObserver(function () {
        if (timer) return;
        timer = setTimeout(function () {
          timer = null;
          try { fire('mutate'); } catch (e) {}
        }, 100);
      }).observe(host, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
    }
  }

  window.ZF_B133 = {
    version: VER,
    fp: FP,
    tags: TS,
    probe: function () {
      return {
        attempts: FP.attempts, fired: FP.fired, lastReason: FP.lastReason,
        needPaint: needPaint(), mainBlank: mainBlank(), pageActive: pageActive(),
        tagWrapped: TS.wrapped, tagApplied: TS.applied
      };
    }
  };

  ZM.define('b133', { init: init });
})();
