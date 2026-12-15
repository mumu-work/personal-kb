/* ============================================================
   批次二九二（mod-b271）：BUG-271 openNode 慢网就绪守卫
   ------------------------------------------------------------------
   现场（批286 QA，慢网单模块拉取 4-6s）：页面刷新后立即打开节点，
   renderKnowledge→openNodeRaw→openNode 抛 TypeError: Cannot read
   properties of undefined (reading 'filter')，仅出现在模块脚本
   未下载完成的会话；正常加载会话零复现。
   根因（实查源码）：有会话时 start() 不落锁（GATE.off、页面可交互），
   boot 的 await 链（schema→loadAll）在慢网下要走数秒；此窗口内
   D.active / D.modulesActive 只在 loadAll 内赋值（var D 字面量不含
   这两键）→ renderKnowledge 首行 moduleNodes() 即对 undefined 取
   .filter 抛 TypeError。触发入口：命令面板搜索命中（API.search 服务端
   返回，不等 loadAll）、目录行/树节点/跳转按钮等任一 openNode 路径。
   修法（双层）：
   ① app.js var D 字面量补 active: [], modulesActive: [] 两键（一行）——
     从 t=0 起 TypeError 不可能发生，覆盖「本模块脚本尚未到达」的残余
     窗口（本模块自身也含同款兜底，双保险）；
   ② 本模块（ZF_MOD_FILES 首位注册，先于其余模块执行）——就绪判据对齐
     既有口径（D.modules/D.nodes 非空数组；D.blocks 是对象恒非数组，
     不作判据）：未就绪时 openNode 降级为「加载中」提示 + 排队等待，
     loadAll 走完（render 广播 / 轮询探到就绪）自动重放打开；绝不抛错。
   守卫覆盖：
   - 包装 ZM.api.openNode（模块/外部脚本经宿主 API 的调用全部收口）；
   - document 捕获相位拦截 DOM 入口（树节点 .tree-node[data-node-id] /
     目录行 .directory-row[data-node-id] / [data-jump-node] /
     [data-rel-open] / [data-zf-bookmark-open] / [data-zf-rv-node-open] /
     命令面板 .command-result）——未就绪时截停并排队（可取 id 者排队
     重放，.command-result 无 id 仅提示）；
   - 就绪后零干预：ready() 一旦为真，包装与拦截全部直通，行为与修复前
     完全一致（对既有 44 项门禁零回归面）。
   探针 window.ZF_B271.probe() 供冒烟/复测；零 SQL、零服务端写入。
   ============================================================ */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) return;
  if (window.ZF_B271) return;

  var state = {
    queued: null,        /* 排队待开的节点 id（单槽，后点覆盖前点） */
    guarded: 0,          /* openNode 包装层拦截次数（含捕获层排队） */
    blocked: 0,          /* 捕获层截停且无 id 的次数（.command-result） */
    replayed: 0,         /* 就绪后自动重放开出的次数 */
    dropped: 0,          /* 就绪后目标不存在 / 超时放弃的次数 */
    polls: 0,
    timer: null
  };

  function A() { return ZM.api || {}; }
  function D() { return A().D || {}; }

  /* 就绪判据（对齐缺陷描述口径）：D.modules / D.nodes 均为非空数组。
     D.blocks 是对象恒非数组，不作判据；D.stats!=null 的 b205/b256 口径
     统计第 8 份拉取，这里只需要「节点/模块清单已落」即可安全 openNode。 */
  function ready() {
    var d = D();
    return !!(Array.isArray(d.modules) && d.modules.length &&
      Array.isArray(d.nodes) && d.nodes.length);
  }

  function locked() {
    return !!(document.body && document.body.classList.contains('zf-locked'));
  }

  function toast(msg) {
    try { if (A().toast) A().toast(msg); else console.log(msg); } catch (e) {}
  }

  /* 兜底：本模块执行时若 D.active / D.modulesActive 仍 undefined（app.js
     字面量补键丢失的极端回退态），就地补空数组——TypeError 双保险。
     loadAll 完成后会整体覆写两键，此兜底自动失效。 */
  function prepatch() {
    var d = D();
    if (!d || !Array.isArray(d.active)) { try { d.active = []; } catch (e) {} }
    if (!d || !Array.isArray(d.modulesActive)) { try { d.modulesActive = []; } catch (e) {} }
  }

  /* ---- 排队与重放 ---- */
  function tryReplay() {
    if (!state.queued) return false;
    if (locked()) { state.queued = null; return false; }
    if (!ready()) return false;
    var id = state.queued; state.queued = null;
    var hit = null;
    try { hit = A().nodeById ? A().nodeById(id) : null; } catch (e) {}
    if (hit) {
      state.replayed++;
      try { origOpen(id); } catch (e) { console.error('[b271] 重放 openNode 失败', e); }
      toast('知识库已加载完成，已打开刚才选择的节点');
      return true;
    }
    state.dropped++;
    toast('知识库已加载，但刚才选择的节点已不存在或已删除');
    return false;
  }

  function stopPoll() {
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
  }

  function armPoll() {
    if (state.timer) return;
    var ticks = 0;
    state.timer = setInterval(function () {
      state.polls++; ticks++;
      if (tryReplay() || !state.queued) { stopPoll(); return; }
      if (ticks >= 120) { /* ~60s 仍未就绪：如实放弃，不静默 */
        state.dropped++;
        toast('知识库数据加载时间过长，已停止自动打开，请稍后手动重试');
        state.queued = null; stopPoll();
      }
    }, 500);
  }

  function queueOpen(id, viaOpenNode) {
    if (!id) return;
    state.queued = String(id);
    if (viaOpenNode) state.guarded++;
    armPoll();
    toast('知识库数据仍在加载，稍候将自动打开所选节点');
  }

  /* ---- ① 宿主 API 收口：ZM.api.openNode 未就绪时排队 ---- */
  var origOpen = A().openNode || null;
  if (typeof origOpen === 'function' && !A().__zfB271Wrapped) {
    A().openNode = function (id) {
      if (ready()) return origOpen(id);
      queueOpen(id, true);
      return undefined;
    };
    A().__zfB271Wrapped = true;
  }

  /* ---- ② DOM 捕获层：未就绪时截停 openNode 入口点击 ----
     选择器按 app.js 实查调用点核对（.tree-node 1658 / .directory-row 1170 /
     [data-jump-node] 5179·6340 / [data-rel-open] 2406 / [data-zf-bookmark-open]
     6789 / [data-zf-rv-node-open] 9290 / 命令面板 .command-result 4248）。
     捕获相位先于这些目标自身的冒泡监听与 document 冒泡委托触发。 */
  var WITH_ID = ['.tree-node', '.directory-row', '[data-jump-node]',
    '[data-rel-open]', '[data-zf-bookmark-open]', '[data-zf-rv-node-open]'];

  document.addEventListener('click', function (e) {
    if (ready()) return;                 /* 就绪后零干预（零回归面） */
    if (locked()) return;                /* 锁屏态不截（GATE 自有拦截） */
    var t = e.target;
    if (!t || !t.closest) return;
    var el = null, i;
    for (i = 0; i < WITH_ID.length; i++) {
      el = t.closest(WITH_ID[i]);
      if (el) break;
    }
    if (el) {
      var id = (el.getAttribute('data-node-id') || el.getAttribute('data-jump-node') ||
        el.getAttribute('data-rel-open') || el.getAttribute('data-zf-bookmark-open') ||
        el.getAttribute('data-zf-rv-node-open') || '');
      if (id) {
        state.guarded++;
        e.preventDefault(); e.stopPropagation();
        queueOpen(id, false);
        return;
      }
    }
    /* 命令面板结果：无 DOM 可取 id，仅截停 + 提示（重放靠用户就绪后再点） */
    if (t.closest('.command-result')) {
      state.blocked++;
      e.preventDefault(); e.stopPropagation();
      toast('知识库数据仍在加载，请稍候再打开节点');
    }
  }, true);

  /* ---- ③ 触发点：模块装载即一次 + render 广播 + 兜底轮询 ---- */
  prepatch();
  if (ZM.on) ZM.on('render', function () { tryReplay(); });
  window.addEventListener('pageshow', function () { tryReplay(); });

  window.ZF_B271 = {
    version: 'b292',
    state: state,
    ready: ready,
    probe: function () {
      var d = D();
      return {
        ready: ready(),
        queued: state.queued,
        guarded: state.guarded,
        blocked: state.blocked,
        replayed: state.replayed,
        dropped: state.dropped,
        polls: state.polls,
        activeIsArray: Array.isArray(d.active),
        modulesActiveIsArray: Array.isArray(d.modulesActive),
        apiWrapped: !!A().__zfB271Wrapped
      };
    }
  };

  ZM.define('b271', { init: function () {} });
})();
