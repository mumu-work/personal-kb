/* 知返 · 批次三四五（BUG-290 / M4-F13-①）+ 批次三四七（BUG-292）：跨端建链/待连接写入后关联域不实时 —— 纯前端、零 SQL
   根因：D.relations / D.links 只在 loadAll() 时装载一次。本端写入后走 loadAll 全量重载能看到，
   另一端（他端 UI 写 / REST 写）没有任何重取通道，关联域只能等手动刷新或重新进入。
   批342 实测：REST 建链后双页轮询 18 次（7.8s）均 false；批346 实测：REST fn_link_create 写入后
   轮询 20s 待连接面板不出现、页签计数不变、D.links 不增。
   修法：每 4s（window.ZF_B290_MS 可调，>0 且 <120000 生效）并行拉一次 v_relations + v_links，
   与内存签名比对，有差才替换对应 D 缓存并精准重渲关联域：
     ① renderRelations()（app.js 本体，BUG-285 的待连接行操作恢复逻辑即在其内，不复发）；
     ② #navRelCount 导航计数；
     ③ ZM.emit('render') 通知各模块（it13 被引用榜、b236 等关联消费方同拍刷新）。
   无差时零渲染零打扰；数据未就绪（D.stats==null）/ 上一拍未归时跳过，不堆积请求。
   页面隐藏不跳过——跨端同步的「另一端」恰恰常是后台页签（绿侧实测：后台页 visibilityState=hidden
   恒跳拍导致验收窗口内零轮询）；浏览器自会对后台定时器降频，inflight 单飞保证不堆积。
   边界：
   - 覆盖 v_relations（正式关联）与 v_links（待连接），每拍并行取数；
   - 轮询而非 Realtime 推送——最坏可见延迟 = 一个轮询间隔 + 一次请求耗时（默认约 4~5s）；
   - 失败（断网/401）静默跳过，下一拍自动重试，不打扰用户。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-b290] 加载器未就绪，放弃初始化'); return; }

  var A = null;
  var lastSig = null;      /* null=未定基线（数据未就绪过）；就绪后以内存 D.relations 定基线 */
  var lastLinksSig = null; /* BUG-292：v_links 独立签名，null=未定基线 */
  var inflight = false;

  function interval() {
    var n = Number(window.ZF_B290_MS);
    return (n > 0 && n < 120000) ? n : 4000;
  }
  function ready() {
    return !!(A && A.D && A.D.stats != null && Array.isArray(A.D.relations) && Array.isArray(A.D.links));
  }
  function sigOf(rows) {
    /* 服务端 order=created_at.desc 定序，直接顺序拼接即可；
       note 入签名：他端改说明（M4-F05 场景）同样触发对端重渲 */
    return (rows || []).map(function (r) {
      return [r.id, r.from_node, r.to_node, r.type, r.note, r.created_at].join('');
    }).join('~');
  }
  function linksSigOf(rows) {
    /* BUG-292：v_links 签名——覆盖待连接面板所有可见字段；
       target_text/type/note/confidence/meta 任一变化都应触发重渲 */
    return (rows || []).map(function (r) {
      return [r.id, r.target_text, r.type, r.note, r.confidence, r.meta, r.created_at].join('');
    }).join('~');
  }
  function repaint() {
    /* 精准重渲：只动关联域与计数，不走 renderAll（避免打断知识页编辑态等进行态）。
       renderRelations 同时渲染正式关联与待连接面板（BUG-285 后已自挂可用态），
       单一入口即可覆盖 v_relations 与 v_links 两种变更。 */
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
    if (!A.API || !A.API.relations || !A.API.links) return;
    if (lastSig === null) lastSig = sigOf(A.D.relations);           /* 首拍定基线，不触发重渲 */
    if (lastLinksSig === null) lastLinksSig = linksSigOf(A.D.links); /* BUG-292：v_links 同样首拍定基线 */
    inflight = true;
    if (window.ZF_B290) window.ZF_B290.ticks++;
    var timeout = new Promise(function (_, rej) { setTimeout(function () { rej(new Error('b290 tick timeout')); }, TICK_TIMEOUT); });

    /* BUG-292：并行拉 v_relations 与 v_links，一拍拍全，各有独立签名与变更判定 */
    Promise.all([
      Promise.race([A.API.relations(), timeout]).catch(function () { return null; }),
      Promise.race([A.API.links(), timeout]).catch(function () { return null; })
    ]).then(function (results) {
      var relRows = results[0], linkRows = results[1];
      var relChanged = false, linksChanged = false;

      if (relRows !== null) {
        relRows = relRows || [];
        var relSig = sigOf(relRows);
        if (relSig !== lastSig) {
          A.D.relations = relRows;
          lastSig = relSig;
          relChanged = true;
        }
      }

      if (linkRows !== null) {
        linkRows = linkRows || [];
        var lkSig = linksSigOf(linkRows);
        if (lkSig !== lastLinksSig) {
          A.D.links = linkRows;
          lastLinksSig = lkSig;
          linksChanged = true;
        }
      }

      if (relChanged || linksChanged) {
        if (window.ZF_B290) {
          window.ZF_B290.repaints++;
          if (linksChanged) window.ZF_B290.linksRepaints = (window.ZF_B290.linksRepaints || 0) + 1;
        }
        repaint();
      }

      if (relRows !== null || linkRows !== null) {
        if (window.ZF_B290) window.ZF_B290.lastOk = Date.now();
      }
    }).catch(function () {
      /* 静默：断网/令牌过期/单拍超时等瞬时失败下一拍自重试，不弹提示打扰 */
      if (window.ZF_B290) window.ZF_B290.lastErr = Date.now();
    }).then(function () { inflight = false; });
  }

  ZM.define('b290', {
    init: function (api) {
      A = api;
      /* 探针：冒烟/复验脚本可读，判断轮询是否活着（ticks 递增）与重渲次数；
         linksRepaints 专门统计 v_links 触发的重渲次数 */
      window.ZF_B290 = { ticks: 0, repaints: 0, linksRepaints: 0, lastOk: 0, lastErr: 0, intervalMs: interval() };
      /* 写路径宽进：本端建链/删链/改说明/写待连接成功后 loadAll 已重取，签名同步一拍下拍即对齐，
         无需包装写接口；轮询只为「他端 / REST 等本端不可见的写入」。 */
      setInterval(function () {
        try { tick(); } catch (e) { console.error('[mod-b290] 轮询异常', e); }
      }, interval());
    }
  });
})();