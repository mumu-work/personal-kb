/* 知返 · 批次134（施工线1）BUG-221/BUG-215：原生日期选择器穿透点击误关弹窗——通用外侧点击守卫
   ------------------------------------------------------------------
   根因：Chromium 原生日期 picker 气泡内的鼠标点击在部分环境（含 QA 自动化链路）穿透
   分发到气泡下方页面元素；气泡溢出 .modal 边界时命中 .modal-backdrop，触发外侧点击关闭。
   覆盖范围：index.html 全部静态弹窗（含 BUG-215 的 #relationModal 矛盾待裁决创建弹窗）、
   M7 面试弹窗（zoIvModal*）、mod-core U.openModal 抽屉（.zfmod-backdrop）。
   状态机与判定在 mod-core（ZM.u.pickerSuppressClick，只读）。
   例外：mod-project.js（BUG-221）的两条关闭路径之一同在 document 捕获相位且注册更早，
   已在 mod-project.js 站内各自接入同一守卫。
   批次136（BUG-234）：守卫解除由批次134 的「pointerdown 后 setTimeout(0)」改为
   「releaseOnClick 标记 + mod-core click 捕获监听在派发完成后解除」——真实鼠标慢按
   「按下→停→抬起」跨多个 JS 任务，旧机制 setTimeout 先于 click 触发、守卫提前失效，
   遮罩点击穿透关窗。
   批次138（BUG-235）：拦截监听前移到 mod-core（pickerBackdropGuard）——本模块位于
   ZF_MOD_FILES 串行加载链队尾，QA 环境实测登录后约 72 秒才注册，注册窗口内非 M6 弹窗
   守护真空（BUG-234 同类失守）。本模块自此转为「兼容兜底 + 探针上报」：
   core 已装拦截（U.pickerBackdropGuard）时只上报探针（delegated=true，不重复挂监听）；
   旧缓存组合（旧 core 无 pickerBackdropGuard）时本站内兜底安装，判定口径不变。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-b134x] 加载器未就绪，放弃初始化'); return; }
  if (window.ZF_B134X) return;

  var U = ZM.u || {};
  var guardOn = false;
  var delegated = false;
  function install() {
    if (!U.pickerSuppressClick) return false;
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.classList) return;
      if (!t.classList.contains('modal-backdrop') && !t.classList.contains('zfmod-backdrop')) return;
      /* picker 挂起期命中遮罩 = 穿透点击，拦停；解除由 mod-core 在本 click 派发完成后进行（BUG-234） */
      if (U.pickerSuppressClick()) {
        e.stopPropagation();
        e.preventDefault();
      }
    }, true);
    return true;
  }

  if (U.pickerBackdropGuard) {
    /* 批次138：拦截已随 mod-core 装载（串行链首位），本模块只做探针上报 */
    guardOn = true;
    delegated = true;
  } else {
    /* 旧缓存组合（新 b134x + 旧 core）：站内兜底安装，行为与批次136 一致 */
    guardOn = install();
  }
  window.ZF_B134X = { version: 'b134x', guardOn: guardOn, delegated: delegated };
  ZM.define('b134x', { init: function () {} });
})();
