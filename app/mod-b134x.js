/* 知返 · 批次134（施工线1）BUG-221/BUG-215：原生日期选择器穿透点击误关弹窗——通用外侧点击守卫
   ------------------------------------------------------------------
   根因：Chromium 原生日期 picker 气泡内的鼠标点击在部分环境（含 QA 自动化链路）穿透
   分发到气泡下方页面元素；气泡溢出 .modal 边界时命中 .modal-backdrop，触发外侧点击关闭。
   本模块：document 捕获相位拦下「picker 挂起期内命中遮罩」的 click，stopPropagation
   阻断各弹窗挂在遮罩元素上的冒泡监听——覆盖 index.html 全部静态弹窗（含 BUG-215 的
   #relationModal 矛盾待裁决创建弹窗）、M7 面试弹窗（zoIvModal*）、mod-core U.openModal
   抽屉（.zfmod-backdrop）。状态机与判定在 mod-core（ZM.u.pickerSuppressClick）。
   例外：mod-project.js（BUG-221）的两条关闭路径之一同在 document 捕获相位且注册更早，
   已在 mod-project.js 站内各自接入同一守卫。
   批次136（BUG-234）：守卫解除由批次134 的「pointerdown 后 setTimeout(0)」改为
   「releaseOnClick 标记 + mod-core click 捕获监听在派发完成后解除」——真实鼠标慢按
   「按下→停→抬起」跨多个 JS 任务，旧机制 setTimeout 先于 click 触发、守卫提前失效，
   遮罩点击穿透关窗。本模块判定逻辑不变（pickerSuppressClick 只读）。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-b134x] 加载器未就绪，放弃初始化'); return; }
  if (window.ZF_B134X) return;

  var guardOn = false;
  function install() {
    var U = ZM.u || {};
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

  guardOn = install();
  window.ZF_B134X = { version: 'b134x', guardOn: guardOn };
  ZM.define('b134x', { init: function () {} });
})();
