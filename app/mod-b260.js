/* 知返 · 批次二六〇（BUG-253 全局搜索「首搜零结果、清空重搜才出」）
   现象（暮暮 2026-12-14 实测，截图存任务 7719102157026282684）：命令面板输入「指标」，
     输入框已是提交后的「指标」，结果区却停在「搜索「zhi」没有匹配结果」且不再自愈；
     清空重搜（时序不同）才出结果，「不是很稳定」。
   根因（双因子，均纯前端，零 SQL）：
     ① IME 组词中间态无守卫：app.js document 捕获 input 处理器逐键调 renderCommand(t.value)，
        中文输入法的拼音中间态（z / zh / zhi…）原样发 fn_search——对拼音串检索必然零结果；
        且命令面板 renderCommand 无防抖（搜索页 renderSearch 有 260ms searchTimer），每个中间态一 RPC。
     ② 在途响应无序号守卫（本缺陷的「卡死」因子）：renderCommand/renderSearch 对每次调用各挂
        .then，哪个响应「后到」哪个最后落笔——慢的旧词响应在新词结果之后到达即覆写，
        且此后无任何事件再触发重绘 → 永久停在旧词的「没有匹配结果」。
        搜索页 renderSearch 的 search→ivSearch 链同理：search 已换新词、ivSearch 旧词迟到，
        resolve 后还会把旧词面试命中 merge 进（已被新词覆盖的）共享 searchRaw 再 paintSearch。
     旁证排除「数据未就绪」假设：命令面板/搜索页检索均走服务端 RPC fn_search（api.js:185），
        不读本地 D 缓存；冷启动空窗（BUG-250/251，批256 同域在修）不影响本条链路。
   修法：
     ① b260InstallImeGuard：window 捕获相位（先于 app.js 的 document 捕获处理器）拦截
        #commandInput / #mainSearchInput 的 input 事件，e.isComposing 为真（IME 组词中间态）
        即 stopPropagation——中间态一律不进既有处理器；浏览器在 compositionend 后会补发
        isComposing=false 的 input 事件（提交后的最终文本），正常走原链路，行为零改变。
        （index.html 内联的 #commandInput/#mainSearchInput 过滤监听本就是死代码——app.js
        document 捕获相位 stopPropagation 先行，事件永远到不了 target 监听；本守卫同向。）
     ② wrapSearchSeq：包装 ZF_API.search，按调用来源（b260SrcOf：命令面板开=cmd /
        焦点在 mainSearchInput=page / 其余=other）分桶自增序号；响应到达时序号已旧 →
        返回永不 settle 的 promise，renderCommand/renderSearch 的 .then/.catch 均不触发，
        旧词响应不再覆写新词结果。cmd 桶 RPC 失败时改画「搜索失败…请重试」可见错误行
        （b260PaintCmdError）并吞掉 rejection——堵住 renderCommand .catch 把失败画成
        「没有匹配结果」的误导口径（冷启动首搜 401/网络抖动即此情形）；page 桶失败原样
        抛回，既有 toast「搜索失败：…」口径不变。
     ③ wrapIvChain：包装 ZF_API.ivSearch，仅 page 桶（renderSearch 链唯一调用点）在
        响应到达时比对该页最近请求词（reqTerm.page），词已变 → 永不 settle，堵住
        search 已最新、ivSearch 旧词迟到的覆写窗口；M7 搜索（app.js m7DoSearch）与
        对比选择器（mod-it14）落 other 桶，原样透传不介入。
   边界（如实披露）：
     - 来源分桶依赖「面板可见 / 焦点位置」，极端时序（防抖窗口内焦点跳走）会落 other 桶，
       跨桶乱序理论上仍可覆写——需要 260ms 内焦点切换+响应乱序同时成立，概率极低，不堵。
     - 组词守卫只拦 isComposing=true 的中间态；粘贴、英文直输、语音输入等
       isComposing=false 的路径行为完全不变。
   运行时注入，index.html 冻结不动；app.js 仅 ZF_MOD_FILES 注册一行。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-b260] 加载器未就绪，批次二六〇放弃初始化'); return; }

  var A = null; /* MF.api：q/qa/D/current/API/toast/nav/… */
  var VER = 'b260';

  /* ===================== ① IME 组词守卫 ===================== */
  var GUARD_IDS = { commandInput: 1, mainSearchInput: 1 };
  function b260InstallImeGuard() {
    if (window.__zfB260ImeGuard) return;
    window.__zfB260ImeGuard = 1;
    window.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || !GUARD_IDS[t.id]) return;
      if (e.isComposing) e.stopPropagation(); /* window 捕获相位：阻断向 document 及以下的传播 */
    }, true);
  }

  /* ===================== 调用来源分桶 ===================== */
  function b260SrcOf() {
    var cmd = document.getElementById('commandModal');
    if (cmd && !cmd.hidden) return 'cmd';
    var a = document.activeElement;
    if (a && a.id === 'mainSearchInput') return 'page';
    return 'other';
  }

  /* ===================== ②③ 响应乱序守卫 ===================== */
  var seq = { cmd: 0, page: 0, other: 0 };
  var reqTerm = { page: null }; /* 搜索页最近一次 API.search 请求词（renderSearch 链 ivSearch 比对用） */
  function NEVER() { return new Promise(function () { }); } /* 永不 settle：.then/.catch 均不触发 */

  function b260PaintCmdError(err) {
    var host = document.getElementById('commandResults');
    if (!host) return;
    var msg = String((err && (err.message || err.hint || err.details)) || err || '未知错误').slice(0, 120);
    host.innerHTML = '';
    var s = document.createElement('span');
    s.className = 'command-empty muted';
    s.style.padding = '18px';
    s.setAttribute('data-zf-b260-err', '1');
    s.textContent = '搜索失败：' + msg + '（请检查网络后重试）';
    host.appendChild(s);
  }

  function wrapSearchSeq(API) {
    if (!API || typeof API.search !== 'function') return false;
    if (API.search.__zfB260) return true; /* 幂等：重复 init 不叠加包装 */
    var orig = API.search.bind(API);
    var wrapped = function (term) {
      var src = b260SrcOf();
      seq[src] = (seq[src] || 0) + 1;
      var my = seq[src];
      if (src === 'page') reqTerm.page = String(term == null ? '' : term);
      var p;
      try { p = orig(term); } catch (e) { return Promise.reject(e); }
      return Promise.resolve(p).then(function (r) {
        if (my !== seq[src]) return NEVER(); /* 旧词响应迟到：吞掉，绝不覆写新词结果 */
        return r;
      }, function (err) {
        if (my !== seq[src]) return NEVER(); /* 旧词失败同样不触发旧 .catch */
        if (src === 'cmd') { b260PaintCmdError(err); return NEVER(); } /* 失败≠零结果 */
        throw err;
      });
    };
    wrapped.__zfB260 = 1;
    wrapped.__zfB260Orig = orig;
    API.search = wrapped;
    return true;
  }

  function wrapIvChain(API) {
    if (!API || typeof API.ivSearch !== 'function') return false;
    if (API.ivSearch.__zfB260) return true;
    var orig = API.ivSearch.bind(API);
    var wrapped = function (term) {
      if (b260SrcOf() !== 'page') return orig(term); /* M7 搜索 / 对比选择器等原样透传 */
      var t0 = reqTerm.page;
      var p;
      try { p = orig(term); } catch (e) { return Promise.reject(e); }
      return Promise.resolve(p).then(function (r) {
        if (reqTerm.page !== t0) return NEVER(); /* search 已换词：ivSearch 旧词迟到吞掉 */
        return r;
      }); /* rejection 原样透传：renderSearch 内层 catch 本就按「无面试命中」paintSearch */
    };
    wrapped.__zfB260 = 1;
    wrapped.__zfB260Orig = orig;
    API.ivSearch = wrapped;
    return true;
  }

  /* ===================== 探针（冒烟 / 线上只读复验用） ===================== */
  window.ZF_B260 = {
    version: VER,
    probe: function () {
      var API = A && A.API;
      return {
        guardOn: !!window.__zfB260ImeGuard,
        searchWrapped: !!(API && API.search && API.search.__zfB260),
        ivWrapped: !!(API && API.ivSearch && API.ivSearch.__zfB260),
        seq: { cmd: seq.cmd, page: seq.page, other: seq.other },
        reqTermPage: reqTerm.page,
        src: b260SrcOf()
      };
    }
  };

  ZM.define('b260', {
    init: function (api) {
      A = api;
      b260InstallImeGuard(); /* window 捕获相位，与 app.js 处理器注册先后无关 */
      var okS = wrapSearchSeq(A && A.API);
      var okIv = wrapIvChain(A && A.API);
      if (!okS || !okIv) console.error('[mod-b260] API.search/ivSearch 未就绪，乱序守卫未挂载（组词守卫已在）');
    }
  });
})();
