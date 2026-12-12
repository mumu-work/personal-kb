/* 批次九十五 节点页域三缺陷修复之一、之三（证据：QA 批次九十二线上实测，任务 7718406627853896993 评论）
 * 零 SQL、零表直写。
 *
 * BUG-186【高危】模块工具栏上下文漂移：
 *   根因——跳转类路径（搜索结果/待确认清单跳节点）只改 current.moduleId 并打开知识页，不渲染模块页；
 *   侧边栏再进模块页时 navigate() 纯切页不重渲（index.html 行1387），页面标题停留在旧模块，
 *   而工具栏删除/编辑等操作读 curModule()（current 优先、静默回退 modulesActive[0]，app.js 行1250）——
 *   页面标题与操作目标可不一致，险些误删真实模块。
 *   修复——「页面服从 current」双闸：
 *   ① 同源校验：进模块页（侧边栏点击/前进后退/hash 变化）后校验 #page-module 标题与 curModule().name，
 *      不一致即 renderAll 重渲，标题与工具栏上下文同源；
 *   ② 治理按钮拦截：#zfModEdit/#zfModArchive/#zfModUp/#zfModDown/#zfModDelete 点击在 window capture
 *      相位（先于 document 上 app.js 的委托分发器）校验：页面标题可唯一解析为活跃模块且与 curModule()
 *      语义结果不一致 → 阻断 + 校正 current.moduleId=页面模块 + 重渲 + 重放点击（此时确认框目标=页面模块）；
 *      标题无法唯一解析（重名/模块已被删除）→ 阻断 + toast 明示，不放行。
 *
 * BUG-187 区块正文保存链路异常（阻塞 M3-F17 补测）：
 *   根因——fillBlock('#block-understanding', bUnd, …) 未传 emptyOnMissing（app.js 行2281），
 *   节点无「我的理解」区块行时整节 sec.hidden=true（含 block-head 的编辑按钮），无首次录入入口；
 *   QA 只能脚本直写隐藏宿主，无保存入口、blur 不落库。
 *   修复——MutationObserver 盯 #block-understanding 的 hidden 属性：被隐藏且宿主无 data-block-id 时
 *   转空态（unhide + 清宿主 + data-new-type/data-new-title），复用 app.js 既有 BUG-033 空态路径——
 *   保存时按 data-new-type 走 fn_block_create 建区块（exitEdit 判定 id 优先于 newType，有区块节点不受影响）。
 */
(function () {
'use strict';
var ZM = window.ZF_MOD;
if (!ZM || !ZM.define) return;
if (window.ZF_B95) return;
window.ZF_B95 = { version: 'b95' };
ZM.define('b95', {
  init: function (M) {
    var q = M.q, D = M.D, cur = M.current;

    /* ================= BUG-186 模块工具栏上下文漂移 ================= */
    function curMod() {
      var a = D.modulesActive || [];
      if (!a.length) return null;
      for (var i = 0; i < a.length; i++) if (a[i].module_id === cur.moduleId) return a[i];
      return a[0] || null; /* 与 app.js 行1250 curModule() 同语义（含静默回退） */
    }
    function pageModuleTitle() {
      var el = q('#page-module .page-heading-copy h1');
      return el ? String(el.textContent || '').trim() : '';
    }
    /* ① 同源校验：进模块页后标题 ≠ current 模块名 → 整刷重渲（renderModule 以 current 为准并回填标题） */
    function syncCheck() {
      setTimeout(function () {
        try {
          var pg = q('#page-module');
          if (!pg || !pg.classList.contains('active')) return;
          var m = curMod(); if (!m) return;
          var t = pageModuleTitle();
          if (t && t !== m.name) M.render();
        } catch (e) { console.error('[mod-b95] syncCheck 失败', e); }
      }, 0);
    }
    /* window capture：先于 document 上 app.js 的委托分发器；
       navigate() 同步切页，setTimeout 后 .active 已就位 */
    window.addEventListener('click', function (e) {
      try {
        var t = e.target && e.target.closest ? e.target.closest('[data-route="module"]') : null;
        if (t) syncCheck();
      } catch (err) {}
    }, true);
    window.addEventListener('hashchange', function () { syncCheck(); });
    window.addEventListener('popstate', function () { syncCheck(); });

    /* ② 治理按钮拦截：漂移时校正后重放，不可解析时阻断明示 */
    var GOV = ['#zfModEdit', '#zfModArchive', '#zfModUp', '#zfModDown', '#zfModDelete'];
    window.addEventListener('click', function (e) {
      try {
        var hitSel = null, el = null;
        for (var i = 0; i < GOV.length; i++) {
          var t = e.target && e.target.closest ? e.target.closest(GOV[i]) : null;
          if (t) { hitSel = GOV[i]; el = t; break; }
        }
        if (!el) return;
        var pg = q('#page-module');
        if (!pg || !pg.classList.contains('active')) return; /* 不在模块页：app.js 自身逻辑处理 */
        var t1 = pageModuleTitle();
        if (!t1) return; /* 标题读不到：不放任也不误拦，交原逻辑 */
        var hits = (D.modulesActive || []).filter(function (m) { return m.name === t1; });
        if (hits.length !== 1) { /* 重名或页面模块已不在活跃列表：无法确认目标，阻断 */
          e.stopPropagation(); e.preventDefault();
          M.toast('页面上下文无法确认（模块可能已被删除或重名），已拦截本次操作；请从侧边栏重新进入模块');
          return;
        }
        var pageMod = hits[0];
        var sem = curMod();
        if (sem && sem.module_id === pageMod.module_id) return; /* 标题与操作目标一致：放行 */
        /* 漂移：校正 current → 重渲（标题/工具栏同源）→ 重放点击（重渲后旧节点已脱离文档，按选择器取新节点） */
        e.stopPropagation(); e.preventDefault();
        cur.moduleId = pageMod.module_id;
        M.render();
        setTimeout(function () {
          try { var neo = q(hitSel); if (neo) neo.click(); } catch (err) {}
        }, 60);
      } catch (err) { console.error('[mod-b95] 治理按钮拦截失败', err); }
    }, true);

    /* ================= BUG-187 我的理解区块空态接管 ================= */
    function fixUnderstanding() {
      try {
        var sec = q('#block-understanding'); if (!sec) return;
        if (!sec.hidden) return; /* 未被隐藏：有区块行或已是空态，不动 */
        var host = q('#understandingContent') || q('.block-content', sec);
        if (host && host.dataset && host.dataset.blockId) return; /* 双保险：有真区块不接管 */
        /* 转空态：复用 fillBlock emptyOnMissing 契约（exitEdit 按 data-new-type 走 fn_block_create） */
        sec.hidden = false;
        if (host) {
          host.innerHTML = '';
          delete host.dataset.blockId;
          host.dataset.newType = '我的理解';
          host.dataset.newTitle = '我的理解';
        }
        delete sec.dataset.blockId;
      } catch (e) { console.error('[mod-b95] fixUnderstanding 失败', e); }
    }
    var usec = q('#block-understanding');
    if (usec && window.MutationObserver) {
      new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          if (muts[i].attributeName === 'hidden') { fixUnderstanding(); break; }
        }
      }).observe(usec, { attributes: true, attributeFilter: ['hidden'] });
    }
    /* 兜底：openNodeRaw 路径只派 zf:node-open 不广播 render；render 广播覆盖 renderAll 路径 */
    document.addEventListener('zf:node-open', function () { setTimeout(fixUnderstanding, 0); });
    ZM.on('render', function () { setTimeout(fixUnderstanding, 0); });
    setTimeout(fixUnderstanding, 0);

    window.ZF_B95.syncCheck = syncCheck;
    window.ZF_B95.fixUnderstanding = fixUnderstanding;
  }
});
})();
