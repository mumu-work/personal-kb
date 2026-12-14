/* ============================================================
   批次一二七（mod-b127）：两项修复，全部运行时注入，index.html 冻结不动
   ① BUG-200 / M7-F05「同类问题对比」列表页空池：
      根因链（批次124 确诊）：m7Load 只拉 ivSessions+ivSessionsTrash 从不拉 ivQuestions；
      ZO_M7.questions 仅在 m7RenderSession 打开场次后赋值；m7TagPool 只 take sessions/questions；
      m7OpenCmpPicker 空池即 return。标签只挂在题目上时，列表页对比入口永久空池。
      修法：window 捕获层拦截 #compareAnswersBtn（先于 document 捕获层 DELEGATED），
      拦截后拉 v_interview_questions 全量题目，按 id 并集暂存进 ZO_M7.questions，
      同步重放点击让 m7OpenCmpPicker 在「补池后」的状态里跑，跑完立即还原——
      污染窗口收敛在一次同步 click 派发内，题目视图兄弟导航（app.js 10115 行用
      ZO_M7.questions 做 siblings 回落）不受影响。
      兼容性：session 标签路径（批次119 验证）不改——并集含原 questions，还原后原样。
      降级：拉取失败（视图缺失/未授权/网络）→ 不并集直接重放，行为与修复前逐字一致。
   ② 来源分区条目级删除入口（产品已拍板补）：
      现状：#zfSourcePartition 是聚合区块，.block-content 无 data-block-id，
      zoBlockAlwaysEnsure 的常驻动作区因此整组 display:none（bid 为空），
      条目只能随分区整体删（实际连整体也删不了——bid 恒空）。
      修法：MutationObserver 盯 #page-knowledge，为每个 .zf-src-item[data-block-id]
      的 .zf-src-top 注入独立「删除」按钮；点击 → ZM.u.openModal 二次确认 →
      API.blockDelete（fn_block_delete 软删入回收站，SQL #10 产线既有，零新 SQL）→
      ZM.api.refresh() 整刷 → toast。删到最后一条时 zoSrcPartitionRender 自清除分区（空态）。
      降级：PGRST202/PGRST205/404 → 「删除接口未就绪（依赖 SQL 未执行）」；
      42501 → 权限提示；其它 → 服务端原文。任何失败都不白屏、条目仍在。
   ③ 批次一二九（BUG-212）：失败分级文案落「弹窗内持久错误区」。
      根因：b127 的分级文案只走 toast——toast 2.9s 自动移除，观测晚于生命周期即
      「全程静默」（QA TR-789 三类故障注入即此误判面）；且 toast 在弹窗外右下角，
      与确认弹窗上下文脱节。修：doDelete 失败时把 errText 同时写进确认弹窗内
      .zf-b127-err 持久错误区（role=alert，重试/关闭才消失）+ 保留 toast；
      弹窗保持不关闭、按钮复位可重试；成功路径逐字不动。
   ============================================================ */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) return;
  if (window.ZF_B127) return;

  var VER = 'b129';
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function locked() { return document.body && document.body.classList.contains('zf-locked'); }

  /* ================= ① BUG-200：对比选择器题目标签补池 ================= */
  var CMP = { bypass: false, busy: false, fetched: false };

  function m7State() {
    return (window.ZF_M7 && window.ZF_M7._state) || null;
  }

  /* 全量题目（带 tags 列，够 m7TagPool 用即可；deleted 与随场删除的都排除） */
  function fetchAllQuestions() {
    return ZM.api.API.read('v_interview_questions',
      'select=id,session_id,tags&deleted_at=is.null');
  }

  function replayClick(btn) {
    CMP.bypass = true;
    try { btn.click(); } catch (e) { console.error('[b127] 重放点击失败', e); }
    CMP.bypass = false;
  }

  function onCompareClick(e) {
    if (CMP.bypass) return;                       /* 我们自己重放的点击，放行给 DELEGATED */
    var t = e.target;
    var btn = t && t.closest ? t.closest('#compareAnswersBtn') : null;
    if (!btn) return;
    if (locked()) return;
    if (CMP.busy) {                               /* 拉取途中连击：吞掉，不叠加请求 */
      e.preventDefault(); e.stopPropagation();
      return;
    }
    var st = m7State();
    if (!st || !ZM.api || !ZM.api.API || !ZM.api.API.read) return;  /* 缝点缺失：不动原行为 */
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    CMP.busy = true;
    fetchAllQuestions().then(function (rows) {
      CMP.busy = false;
      CMP.fetched = true;
      var cur = Array.isArray(st.questions) ? st.questions : [];
      var seen = {};
      cur.forEach(function (x) { if (x && x.id != null) seen[String(x.id)] = 1; });
      var merged = cur.slice();
      (rows || []).forEach(function (x) {
        if (x && x.id != null && !seen[String(x.id)]) { seen[String(x.id)] = 1; merged.push(x); }
      });
      st.questions = merged;                      /* 暂存并集 */
      replayClick(btn);                           /* 同步重放：m7OpenCmpPicker 此刻跑完 */
      st.questions = cur;                         /* 立即还原，污染窗口收敛在本次同步派发内 */
    }).catch(function (err) {
      CMP.busy = false;
      console.warn('[b127] 题目补池拉取失败，按修复前行为放行：', (err && err.message) || err);
      replayClick(btn);                           /* 不并集直接重放 = 修复前行为逐字一致 */
    });
  }

  /* ================= ② 来源分区条目级删除 ================= */
  var SRC = { deleting: null };

  function style() {
    ZM.u.style('zf-b127-style',
      '.zf-source-partition .zf-b127-del{margin-left:auto;font-size:12px;cursor:pointer}' +
      '.zf-source-partition .zf-b127-del[disabled]{opacity:.5;cursor:default}' +
      '.zf-b127-err{padding:10px 12px;border:1px solid var(--red,#b42318);border-radius:8px;' +
      'color:var(--red,#b42318);font-size:12px;line-height:1.6;background:rgba(180,35,24,.06)}');
  }

  /* 幂等注入：已注入的条目跳过；分区重渲染后 observer 再补 */
  function paint() {
    if (locked()) return;
    var sec = q('#zfSourcePartition');
    if (!sec) return;
    qa('.zf-src-item[data-block-id]', sec).forEach(function (item) {
      var top = q('.zf-src-top', item);
      if (!top) return;
      if (q('[data-b127-act="src-del"]', top)) return;
      var bid = item.getAttribute('data-block-id');
      if (!bid) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'text-link zf-b127-del';
      btn.setAttribute('data-b127-act', 'src-del');
      btn.setAttribute('data-b127-id', bid);
      btn.textContent = '删除';
      top.appendChild(btn);
    });
  }

  function itemTitle(bid) {
    var item = q('#zfSourcePartition .zf-src-item[data-block-id="' + bid + '"]');
    var tt = item ? q('.zf-src-top strong', item) : null;
    return tt ? tt.textContent.trim() : '';
  }

  function openConfirm(bid) {
    var title = itemTitle(bid);
    ZM.u.openModal('zfB127Del', '删除来源条目',
      '<p class="zfmod-note">将删除来源条目「' + ZM.u.esc(title || '该条目') + '」。' +
      '删除后 30 天内可在「回收站」找回，超期自动清除；分区其余条目不受影响。</p>' +
      '<div style="display:flex;justify-content:flex-end;gap:10px">' +
      '<button type="button" class="zfmod-btn" data-b127-act="src-del-cancel">取消</button>' +
      '<button type="button" class="zfmod-btn primary" style="background:var(--red,#b42318);border-color:var(--red,#b42318)"' +
      ' data-b127-act="src-del-ok" data-b127-id="' + ZM.u.esc(bid) + '">确认删除</button></div>');
  }

  function errText(e) {
    /* BUG-257（批265）：超时=未确认，只说「未收到响应」，不断言「条目仍在」 */
    if (e && e.code === 'ZF_TIMEOUT') {
      return '未收到服务响应：本次删除结果未确认，请稍后刷新确认条目状态';
    }
    var code = String((e && (e.code || (e.body && e.body.code))) || (e && e.status) || '');
    if (code === 'PGRST202' || code === 'PGRST205' || code === '404') {
      return '删除接口未就绪（依赖 SQL 未执行），本次未删除任何内容';
    }
    if (code === '42501' || code === '401' || code === '403') {
      return '没有删除权限或登录已失效，请重新登录后再试';
    }
    return '删除失败：' + ((e && e.message) ? e.message : String(e || '未知错误')) + '（条目仍在）';
  }

  /* 批次一二九（BUG-212）：失败分级文案写进确认弹窗内持久错误区——
     toast 2.9s 自动移除，观测晚于生命周期即「全程静默」；弹窗内错误区随弹窗存活，
     重试开始时清除，关闭弹窗随之销毁。 */
  function showErr(msg) {
    var body = q('#zfB127Del .zfmod-body');
    if (!body) return;
    var err = q('.zf-b127-err', body);
    if (!err) {
      err = document.createElement('div');
      err.className = 'zf-b127-err';
      err.setAttribute('role', 'alert');
      body.insertBefore(err, body.lastChild);   /* 按钮行之前 */
    }
    err.textContent = msg;
  }

  function clearErr() {
    var err = q('#zfB127Del .zf-b127-err');
    if (err && err.parentNode) err.parentNode.removeChild(err);
  }

  function doDelete(bid, btn) {
    if (SRC.deleting) return;
    SRC.deleting = bid;
    clearErr();
    if (btn) { btn.disabled = true; btn.textContent = '删除中…'; }
    ZM.api.API.blockDelete(bid).then(function (r) {
      SRC.deleting = null;
      ZM.u.close('zfB127Del');
      var days = (r && r.recoverableDays) ? r.recoverableDays : 30;
      return ZM.api.refresh().then(function () {
        /* refresh 后分区由 zoSrcPartitionRender 重渲：无剩余来源条目时分区整体消失（空态） */
        paint();
        ZM.api.toast('来源条目已删除，' + days + ' 天内可在回收站找回');
      });
    }).catch(function (e) {
      SRC.deleting = null;
      if (btn) { btn.disabled = false; btn.textContent = '确认删除'; }
      showErr(errText(e));                       /* 持久：弹窗内错误区，可重试 */
      ZM.api.toast(errText(e));                  /* 瞬态：沿用既有降级文案风格 */
    });
  }

  function onAct(act, el) {
    if (act === 'src-del') {
      var bid = el.getAttribute('data-b127-id') || '';
      if (bid) openConfirm(bid);
      return;
    }
    if (act === 'src-del-cancel') { ZM.u.close('zfB127Del'); return; }
    if (act === 'src-del-ok') {
      doDelete(el.getAttribute('data-b127-id') || '', el);
    }
  }

  /* ================= 装配 ================= */
  var paintTimer = null;
  function schedulePaint() {
    if (paintTimer) return;
    paintTimer = setTimeout(function () { paintTimer = null; try { paint(); } catch (e) {} }, 60);
  }

  function init() {
    try { style(); } catch (e) {}
    /* ① window 捕获层：先于 app.js document 捕获层 DELEGATED 拿到 #compareAnswersBtn 点击 */
    window.addEventListener('click', onCompareClick, true);
    /* ② 条目删除：模块自有委派（不进 DELEGATED 表） */
    ZM.u.onAct('b127', onAct);
    /* 分区随节点打开/整刷重渲，observer 盯宿主补注入 */
    var host = q('#page-knowledge');
    if (host && window.MutationObserver) {
      new MutationObserver(schedulePaint).observe(host, { childList: true, subtree: true });
    }
    document.addEventListener('zf:node-open', schedulePaint);
    paint();
  }

  window.ZF_B127 = {
    version: VER,
    paint: paint,
    cmp: CMP
  };

  ZM.define('b127', { init: init });
})();
