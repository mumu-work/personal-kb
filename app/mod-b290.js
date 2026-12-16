/* 知返 · 批次三四五（BUG-290 / M4-F13-①）：跨端建链后「↩ 被引用」组不实时 —— 纯前端、零 SQL
   根因：D.relations 只在 loadAll() 时装载一次。本端建链后走 loadAll 全量重载能看到，
   另一端（他端 UI 建链 / REST 建链）没有任何重取通道，被引用组只能等手动刷新或重新进入。
   批342 实测：REST 建链后双页轮询 18 次（7.8s）均 false，切页签/切取数节点强制重渲染仍不出现。
   修法：每 4s（window.ZF_B290_MS 可调，>0 且 <120000 生效）拉一次 v_relations，
   与内存签名比对，有差才替换 D.relations 并精准重渲关联域：
     ① renderRelations()（app.js 本体，BUG-285 的待连接行操作恢复逻辑即在其内，不复发）；
     ② #navRelCount 导航计数；
     ③ ZM.emit('render') 通知各模块（it13 被引用榜、b236 等关联消费方同拍刷新）。
   无差时零渲染零打扰；数据未就绪（D.stats==null）/ 上一拍未归时跳过，不堆积请求。
   页面隐藏不跳过——跨端同步的「另一端」恰恰常是后台页签（绿侧实测：后台页 visibilityState=hidden
   恒跳拍导致验收窗口内零轮询）；浏览器自会对后台定时器降频，inflight 单飞保证不堆积。
   边界如实告知：
   - 只覆盖 v_relations（正式关联）；待连接（v_links）的跨端口径不在本缺陷范围；
   - 轮询而非 Realtime 推送——最坏可见延迟 = 一个轮询间隔 + 一次请求耗时（默认约 4~5s）；
   - 失败（断网/401）静默跳过，下一拍自动重试，不打扰用户。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-b290] 加载器未就绪，批345 放弃初始化'); return; }

  var A = null;
  var lastSig = null;   /* null=未定基线（数据未就绪过）；就绪后以内存 D.relations 定基线 */
  var inflight = false;

  function interval() {
    var n = Number(window.ZF_B290_MS);
    return (n > 0 && n < 120000) ? n : 4000;
  }
  function ready() {
    return !!(A && A.D && A.D.stats != null && Array.isArray(A.D.relations));
  }
  function sigOf(rows) {
    /* 服务端 order=created_at.desc 定序，直接顺序拼接即可；
       note 入签名：他端改说明（M4-F05 场景）同样触发对端重渲 */
    return (rows || []).map(function (r) {
      return [r.id, r.from_node, r.to_node, r.type, r.note, r.created_at].join('');
    }).join('~');
  }
  function repaint() {
    /* 精准重渲：只动关联域与计数，不走 renderAll（避免打断知识页编辑态等进行态） */
    if (A.renderRelations) { try { A.renderRelations(); } catch (e) { console.error('[mod-b290] 关联域重渲失败', e); } }
    var nr = document.querySelector('#navRelCount');
    if (nr) nr.textContent = String((A.D.relations || []).length);
    try { ZM.emit('render'); } catch (e) { console.error('[mod-b290] render 通知失败', e); }
  }
  /* 单拍请求自带 10s 兜底：上一拍挂起不得卡死轮询（绿侧实测：挂起一拍即吃掉整个 12s 验收窗口） */
  var TICK_TIMEOUT = 10000;
  function tick() {
    if (inflight) return;
    if (!ready()) return;
    if (!A.API || !A.API.relations) return;
    if (lastSig === null) lastSig = sigOf(A.D.relations); /* 首拍定基线，不触发重渲 */
    inflight = true;
    if (window.ZF_B290) window.ZF_B290.ticks++;
    var timeout = new Promise(function (_, rej) { setTimeout(function () { rej(new Error('b290 tick timeout')); }, TICK_TIMEOUT); });
    Promise.race([A.API.relations(), timeout]).then(function (rows) {
      rows = rows || [];
      var sig = sigOf(rows);
      if (sig !== lastSig) {
        A.D.relations = rows;
        lastSig = sig;
        if (window.ZF_B290) window.ZF_B290.repaints++;
        repaint();
      }
      if (window.ZF_B290) window.ZF_B290.lastOk = Date.now();
    }).catch(function () {
      /* 静默：断网/令牌过期/单拍超时等瞬时失败下一拍自重试，不弹提示打扰 */
      if (window.ZF_B290) window.ZF_B290.lastErr = Date.now();
    }).then(function () { inflight = false; });
  }

  ZM.define('b290', {
    init: function (api) {
      A = api;
      /* 探针：冒烟/复验脚本可读，判断轮询是否活着（ticks 递增）与重渲次数 */
      window.ZF_B290 = { ticks: 0, repaints: 0, lastOk: 0, lastErr: 0, intervalMs: interval() };
      /* 写路径宽进：本端建链/删链/改说明成功后 loadAll 已重取，签名同步一拍下拍即对齐，
         无需包装写接口；轮询只为「他端 / REST 等本端不可见的写入」。 */
      setInterval(function () {
        try { tick(); } catch (e) { console.error('[mod-b290] 轮询异常', e); }
      }, interval());
    }
  });
})();
