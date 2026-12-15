/* 批次九十一（b91）· 节点树核心操作四行（SQL #32 配套，原头注「#30」系笔误；拆分纯前端编排零新 SQL）
   M2-F06 跨层级拖拽：树内拖拽 + 确认弹窗 + 移到顶层区；乐观锁三态；客户端预检 + 服务端循环防护；
        移动只改 parent_id——内部 ID 不变，关联端点不动天然双向可跳；原父节点子节点数相应减少
   M2-F07 复制节点或子树：fn_node_copy 两模式（structure 仅目录 / full 结构+内容）；副本全新内部 ID；
        dry-run 预检计划，编号重号时才要求重命名（无重号零打扰）
        批次 M2 施工线2：写库闸门三态化（probe=null 未定 / true 就绪 / false 缺 SQL 降级），
        缺 SQL 时入口可交互演示、确认按钮置灰并明示「待后台更新后可用」，预检不关窗
   M3-F17 节点拆分：块内选区浮动按钮 → 弹窗（标题/编号/预览）→ 文本守恒编排
        （createNode → createBlock → saveBlock 余文；源块最后写，失败只重不丢）
        BUG-206（批次一三五修）：全选时「余下为空」，fn_block_save 拒存空正文（P0001）导致
        子节点已建而原块原样保留（26+26≠26）。全选改走 fn_block_relocate 整块迁入子节点
        （内容/格式/扩展属性逐字节随行，零重复零丢失）；部分选区富文本走 DOM 级拆分保格式
        （克隆上 cloneContents+deleteContents，extract 顶层非块级节点包 <p> 归一），
        纯文本保持原切片路径；守恒断言前置，不过则零写入中止
   M3-F18 节点合并：fn_node_merge 目标选择 + 保留区块勾选（默认全保留）+ 关联全量过户
        + 舍弃块进 blocks_trash + 源节点进回收站可查
        SQL #32 未执行时降级=交互照常（选保留方/勾选区块可看可选）+ 确认按钮置灰
        + 横幅「待后台更新后可用」+ 重新探测（批次一三五由整窗替换改为置灰形态）
   红线：写只走 fn_*；读走 D 缓存；不改 index.html；app.js 只加一行注册。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-b91] 加载器未就绪，放弃初始化'); return; }
  if (window.ZF_B91) { return; }
  window.ZF_B91 = { version: 'b91', ready: false };

  var LOCAL = {
    esc: function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); },
    openModal: function (id, title, bodyHtml) {
      var wrap = document.createElement('div');
      wrap.className = 'zfmod-backdrop'; wrap.id = id;
      wrap.innerHTML = '<div class="zfmod-modal" role="dialog" aria-modal="true"><div class="zfmod-head"><h2></h2>' +
        '<button type="button" class="zfmod-x" aria-label="关闭">×</button></div><div class="zfmod-body">' + (bodyHtml || '') + '</div></div>';
      wrap.querySelector('h2').textContent = String(title == null ? '' : title);
      document.body.appendChild(wrap);
      wrap.addEventListener('click', function (e) { if (e.target === wrap) LOCAL.close(id); });
      var x = wrap.querySelector('.zfmod-x');
      if (x) x.addEventListener('click', function () { LOCAL.close(id); });
      return wrap;
    },
    close: function (id) { var el = document.getElementById(id); if (el && el.parentNode) el.parentNode.removeChild(el); },
    onAct: function (ns, fn) {
      document.addEventListener('click', function (e) {
        var t = e.target; var el = t && t.closest ? t.closest('[data-' + ns + '-act]') : null;
        if (!el) return;
        if (document.body && document.body.classList.contains('zf-locked')) return;
        try { fn(el.getAttribute('data-' + ns + '-act'), el, e); } catch (err) { console.error('[mod:' + ns + ']', err); }
      }, true);
    }
  };
  function A() { return ZM.api; }
  function Uu() { return (ZM && ZM.u) || {}; }
  function Uesc(s) { var u = Uu(); return (u && u.esc) ? u.esc(s) : LOCAL.esc(s); }
  function UopenModal(id, t, b) { var u = Uu(); return (u && u.openModal) ? u.openModal(id, t, b) : LOCAL.openModal(id, t, b); }
  function Uclose(id) { var u = Uu(); if (u && u.close) { u.close(id); } else { LOCAL.close(id); } }
  function UonAct(ns, fn) { var u = Uu(); if (u && u.onAct) { u.onAct(ns, fn); } else { LOCAL.onAct(ns, fn); } }
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function toast(m) { try { A().toast(m); } catch (e) {} }
  function errText(e) {
    if (!e) return '未知错误';
    if (typeof e === 'string') return e;
    return String(e.message || e.hint || e.details || e.code || e);
  }
  /* 错误码双路径：sb.js 的 request() 只在 HTTP 非 2xx 时构造 Error，
     仅设置 err.status / err.body（PostgREST 错误 JSON），**不设 err.code**；
     因此 SQLSTATE 必须从 e.body.code 读，只读顶层 e.code 会永远拿不到 21000。 */
  function dbCodeOf(e) {
    if (!e) return '';
    var b = e.body;
    if (typeof b === 'string') { try { b = JSON.parse(b); } catch (x) { b = null; } }
    return String((b && (b.code || b.message)) || e.code || '');
  }
  /* P0001＝函数存在且被调用到，业务校验拒绝（如「p_node 必填」）→ 数据层就绪 */
  function isBizReject(e) {
    return dbCodeOf(e).indexOf('P0001') >= 0 ||
      /必填|不存在|重号|不能|不允许/.test(errText(e));
  }
  /* PGRST202＝按命名参数找不到函数签名（函数缺失 OR 前端多传/少传参数）→ 缺数据层/签名不匹配 */
  function isMissingRpc(e) {
    var m = errText(e);
    return m.indexOf('PGRST202') >= 0 || m.indexOf('Could not find') >= 0 || /\b404\b/.test(m);
  }
  /* 数据层内部错误：21000(safeupdate「DELETE requires a WHERE clause」)/22000/23xxx/42883 等。
     ⚠️ 这类错误**不是**「缺 SQL」（函数明明在），也**不能**算就绪——旧版 `probe=!isMissingRpc(e)`
     会把 21000 判成 true（假就绪开门），BUG-266② 由此进入。 */
  function isInternalDbErr(e) {
    if (!e) return false;
    if (isMissingRpc(e) || isAuthErr(e)) return false;
    return !!(e.status === 400 || e.status === 500 || e.status === 409) && !isBizReject(e);
  }
  /* 签名不匹配特判：多传了函数里不存在的 p_expect_rev（BUG-266① 的形态），
     文案必须指向前端包装而不是「SQL 未执行」，避免把人引去查库。 */
  function isSignatureMismatch(e) {
    return isMissingRpc(e) && /p_expect_rev/.test(errText(e) + JSON.stringify(e.body || ''));
  }
  /* 鉴权类错误（未登录 / 会话失效 / 401）：说明「还没问过服务端」，不是「函数不存在」。
     与「函数缺失」严格区分：混淆会让未登录时把探测结果误判为就绪（假阳性），
     闸门误开、写库按钮误亮。M2-F07 实测：probeAll 在解析期跑，此时未登录 → 必须留 null。 */
  function isAuthErr(e) {
    var m = errText(e);
    return !!(e && (e.status === 401 || e.code === 'unauthenticated')) ||
      m.indexOf('尚未登录') >= 0 || m.indexOf('会话已失效') >= 0 ||
      m.indexOf('请先登录') >= 0 || m.indexOf('未通过访问校验') >= 0;
  }

  var S = {
    probe: { move: null, copy: null, merge: null },   /* null=未探测 true=就绪 false=缺 SQL/内部错误（降级） */
    probeWhy: { move: null, copy: null, merge: null }, /* null|ready|missing|signature|db|unknown：降级原因，决定横幅文案 */
    pendingMove: null,   /* {id, target|null} */
    copyCtx: null,       /* {src, pre} */
    mergeCtx: null,      /* {src} */
    mergeKeep: null,     /* 批次二七五 BUG-263：冲突后保留的用户选择 {src, target}，重开弹窗复选 */
    splitCtx: null       /* {blockId, nodeId, full, start, end, sel, html, type, structured} */
  };

  function probe(key, rpc, params) {
    if (S.probe[key] != null) return Promise.resolve(S.probe[key]);
    return A().API.call(rpc, params).then(function () {
      S.probe[key] = true; S.probeWhy[key] = 'ready'; publishState(); return true;
    }, function (e) {
      /* 鉴权错误＝结论未定（不是「函数不存在」）：保持 null，等登录后再探，避免假阳性 */
      if (isAuthErr(e)) { S.probe[key] = null; S.probeWhy[key] = null; publishState(); return null; }
      /* 四路互斥判据（BUG-266②：旧版 `!isMissingRpc(e)` 把 21000 等内部错误也算就绪 → 假就绪开门）：
         P0001 业务拒绝      → 函数在且被调用到 = 就绪（true）
         404 + p_expect_rev  → 前端多传参（签名不匹配）= 关闸，文案指前端
         404 其它            → 函数/签名缺失 = 关闸（缺 SQL）
         21000 等 SQLSTATE   → 数据层内部错误 = 关闸（函数在但执行必失败）
         其它（网络/5xx）    → 结论未定，关闸但提示重探，绝不当就绪 */
      if (isBizReject(e)) { S.probe[key] = true; S.probeWhy[key] = 'ready'; }
      else if (isSignatureMismatch(e)) { S.probe[key] = false; S.probeWhy[key] = 'signature'; }
      else if (isMissingRpc(e)) { S.probe[key] = false; S.probeWhy[key] = 'missing'; }
      else if (isInternalDbErr(e)) { S.probe[key] = false; S.probeWhy[key] = 'db'; }
      else { S.probe[key] = false; S.probeWhy[key] = 'unknown'; }
      publishState();
      return S.probe[key];
    });
  }
  /* 探测态对外只读（QA / 冒烟观测用）：null=结论未定 true=就绪 false=缺 SQL/内部错误（降级） */
  function publishState() {
    if (!window.ZF_B91) return;
    window.ZF_B91.state = {
      probe: { move: S.probe.move, copy: S.probe.copy, merge: S.probe.merge },
      probeWhy: { move: S.probeWhy.move, copy: S.probeWhy.copy, merge: S.probeWhy.merge },
      copyGate: copyGate().text
    };
  }
  function probeAll() {
    probe('move', 'fn_node_move', { p_node: null, p_new_parent: null, p_expect_rev: null });
    probe('copy', 'fn_node_copy', { p_node: null, p_target_parent: null, p_mode: 'full', p_renames: null, p_dry_run: true });
    probe('merge', 'fn_node_merge', { p_source: null, p_target: null, p_keep_blocks: null, p_expect_rev: null });
  }
  function degradedHtml(key) {
    if (S.probe[key] === false) {
      return '<div class="zf-b91-degraded">该操作的服务端数据层（SQL #32）尚未执行，当前不可用。' +
        '执行后点「重新探测」激活。<button type="button" class="btn small" data-b91-act="reprobe-' + key + '">重新探测</button></div>';
    }
    return '';
  }
  function nodeLabelOf(id) {
    var n = A().nodeById(id);
    if (!n) return '（未知节点）';
    return (n.number ? n.number + ' ' : '') + (n.title || '未命名');
  }
  /* 子孙判定：walk target 的祖先链，命中 src 即 target 在 src 子树内 */
  function inSubtreeOf(id, rootId) {
    var nodes = (A().D && A().D.nodes) || [];
    var byId = {}; nodes.forEach(function (n) { byId[n.id] = n; });
    var p = id, g = 0;
    while (p && g++ < 200) {
      if (p === rootId) return true;
      p = byId[p] ? byId[p].parent_id : null;
    }
    return false;
  }
  /* BUG-232：子孙计数必须与可见目录树同口径——v_nodes 不排除软删行（回收站正是读它），
     D.active 才按 deleted_at 过滤；此处跳过回收站节点，否则复制/移动预览会把已软删子孙算进来。 */
  function subtreeCount(rootId) {
    var nodes = (A().D && A().D.nodes) || [];
    var seen = {}; seen[rootId] = 1;
    var frontier = [rootId], cnt = 0, g = 0;
    while (frontier.length && g++ < 5000) {
      var cur = frontier.pop();
      for (var i = 0; i < nodes.length; i++) {
        var x = nodes[i];
        if (x && x.parent_id === cur && !seen[x.id] && !x.deleted_at) { seen[x.id] = 1; cnt++; frontier.push(x.id); }
      }
    }
    return cnt;
  }

  /* ================= M2-F06 跨层级拖拽 ================= */
  var dragId = null;
  function ensureTopZone() {
    var list = q('#page-knowledge .tree-list');
    if (!list || !list.parentNode) return null;
    var zone = q('#zfB91TopDrop');
    if (!zone) {
      zone = document.createElement('div');
      zone.id = 'zfB91TopDrop';
      zone.className = 'zf-b91-topdrop';
      zone.textContent = '放到这里：移到顶层';
      list.parentNode.insertBefore(zone, list);
    }
    return zone;
  }
  function decorateTree() {
    var rows = qa('#page-knowledge .tree-list .zf-tree-row');
    rows.forEach(function (row) {
      if (row.getAttribute('data-b91-drag') === '1') return;
      row.setAttribute('data-b91-drag', '1');
      row.draggable = true;
    });
    ensureTopZone();
  }
  function clearDropMarks() {
    qa('.zf-b91-dropover').forEach(function (el) { el.classList.remove('zf-b91-dropover'); });
  }
  function dragTargetRow(e) {
    var t = e.target;
    var row = t && t.closest ? t.closest('#page-knowledge .tree-list .zf-tree-row') : null;
    if (!row) return null;
    var btn = q('.tree-node', row);
    return btn && btn.dataset ? (btn.dataset.nodeId || null) : null;
  }
  function bindDrag() {
    document.addEventListener('dragstart', function (e) {
      var id = dragTargetRow(e);
      if (!id) return;
      dragId = id;
      try { e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'move'; } catch (err) {}
      document.body.classList.add('zf-b91-dragging');
    }, true);
    document.addEventListener('dragover', function (e) {
      if (!dragId) return;
      var zone = e.target && e.target.closest ? e.target.closest('#zfB91TopDrop') : null;
      if (zone) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; clearDropMarks(); zone.classList.add('zf-b91-dropover'); return; }
      var id = dragTargetRow(e);
      clearDropMarks();
      if (!id || id === dragId || inSubtreeOf(id, dragId)) { return; }
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      var row = e.target.closest('.zf-tree-row');
      if (row) row.classList.add('zf-b91-dropover');
    }, true);
    document.addEventListener('drop', function (e) {
      if (!dragId) return;
      var zone = e.target && e.target.closest ? e.target.closest('#zfB91TopDrop') : null;
      var id = dragTargetRow(e);
      var src = dragId;
      if (zone || (id && id !== src && !inSubtreeOf(id, src))) {
        e.preventDefault();
        openMoveConfirm(src, zone ? null : id);
      }
      endDrag();
    }, true);
    document.addEventListener('dragend', function () { endDrag(); }, true);
  }
  function endDrag() {
    dragId = null;
    document.body.classList.remove('zf-b91-dragging');
    clearDropMarks();
  }
  var MOVE_SQL = 'SQL #32·fn_node_move';
  /* 移动闸门三态（与 copyGate 同构）：null=结论未定 true=数据层就绪 false=缺 SQL 降级。
     BUG-233①：降级不再整窗替换——弹窗与移动预览照常可看，仅确认键置灰 + 横幅「待后台更新后可用」+ 重新探测入口。 */
  function moveGate() {
    var st = S.probe.move;
    if (st === true) return { disabled: false, text: '确认移动', banner: '' };
    if (st === false) {
      return {
        disabled: true, text: '待后台更新后可用',
        banner: '<div class="zf-b91-degraded">待后台更新后可用：写库数据层（' + MOVE_SQL + '）尚未执行，弹窗与移动预览信息照常可看，' +
          '确认写库暂不可用。执行后点「重新探测」激活。' +
          '<button type="button" class="btn small" data-b91-act="reprobe-move">重新探测</button></div>'
      };
    }
    return {
      disabled: true, text: '检测数据层中…',
      banner: '<div class="zf-b91-degraded">正在检测数据层（' + MOVE_SQL + '）…</div>'
    };
  }
  /* 就地刷新移动弹窗的按钮态与横幅（不关窗重开，预览信息与用户拖拽上下文不丢；与 applyCopyGate / applyMergeDegraded 同模式） */
  function applyMoveGate() {
    var m = q('#zfB91Move');
    if (!m) return;
    var g = moveGate();
    var btn = m.querySelector('[data-b91-act="move-confirm"]');
    if (btn) {
      btn.disabled = g.disabled;
      btn.textContent = g.text;
      btn.title = S.probe.move === false ? '待后台更新后可用（' + MOVE_SQL + ' 未执行）'
        : S.probe.move == null ? '正在检测数据层（' + MOVE_SQL + '）' : '';
    }
    var host = m.querySelector('#zfB91MoveGate');
    if (host) host.innerHTML = g.banner;
  }
  function openMoveConfirm(srcId, targetId) {
    S.pendingMove = { id: srcId, target: targetId };
    var kids = subtreeCount(srcId);
    var g = moveGate();
    var body = '<div id="zfB91MoveGate">' + g.banner + '</div>' +
      '<p>将 <b>' + Uesc(nodeLabelOf(srcId)) + '</b>' + (kids ? '（含 ' + kids + ' 个子孙节点）' : '') +
      ' 移动到 ' + (targetId ? '<b>' + Uesc(nodeLabelOf(targetId)) + '</b> 之下' : '<b>顶层</b>') + '？</p>' +
      '<p class="zf-b91-note">移动后内部 ID 不变，既有关联仍双向可跳。</p>' +
      '<div class="zf-b91-actions"><button type="button" class="btn primary" data-b91-act="move-confirm"' +
      (g.disabled ? ' disabled' : '') + '>' + g.text + '</button>' +
      '<button type="button" class="btn" data-b91-act="move-cancel">取消</button></div>';
    UopenModal('zfB91Move', '移动节点（跨层级拖拽）', body);
    applyMoveGate();
    if (S.probe.move == null) {
      probe('move', 'fn_node_move', { p_node: null, p_new_parent: null, p_expect_rev: null })
        .then(function () { if (q('#zfB91Move')) applyMoveGate(); });
    }
  }
  function doMove() {
    var p = S.pendingMove;
    if (!p) { Uclose('zfB91Move'); return; }
    /* 降级守卫：RPC 不可用时禁止写库（按钮已置灰，此处兜双击/回车透传，避免反复打失败 RPC） */
    if (S.probe.move === false) {
      toast('数据层（' + MOVE_SQL + '）尚未执行，写库操作暂不可用');
      return;
    }
    var n = A().nodeById(p.id);
    var rev = n && typeof n.rev === 'number' ? n.rev : null;
    var el = q('#zfB91Move [data-b91-act="move-confirm"]');
    if (el) { el.disabled = true; el.textContent = '移动中…'; }
    A().API.nodeMove(p.id, p.target, rev).then(function (r) {
      Uclose('zfB91Move'); S.pendingMove = null;
      if (r && r.conflict) {
        toast('节点已被他人修改（当前版本 ' + r.currentRev + '），已为你刷新，请重试');
      } else if (r && r.moved) {
        toast('已移动：' + nodeLabelOf(p.id) + (p.target ? '' : '（已置于顶层）'));
      } else {
        toast('移动未完成，请刷新后重试');
      }
      A().refresh();
    }, function (e) {
      /* 鉴权失效：弹窗保持打开，按闸门态恢复按钮（与复制路径同口径，不把 401 当「函数缺失」） */
      if (isAuthErr(e)) {
        toast('尚未登录，无法写库');
        applyMoveGate();
        return;
      }
      /* BUG-233②：RPC 实跑才发现缺失——就地关闸置灰（S.probe.move=false），弹窗与预览不丢，不再反复打失败 RPC */
      if (isMissingRpc(e)) {
        S.probe.move = false;
        /* 批次142-补：失败路径改了内部态就必须同步对外观测面——否则 ZF_B91.state.probe.move 滞留 true，
           与闭包内实际态（false）相反：按钮已灰、弹窗未关、RPC 不再复打全对，唯观测面错，
           后续批次（SQL #32 激活后复验等）读它会得出错误结论。与 probe() 内发布口径对齐。 */
        publishState();
        applyMoveGate();
        toast('数据层（' + MOVE_SQL + '）尚未执行，已切换为待激活状态');
        return;
      }
      Uclose('zfB91Move'); S.pendingMove = null;
      toast('移动失败：' + errText(e));
    });
  }

  /* ================= M2-F07 复制节点或子树 ================= */
  function copyTargetOptions(srcId, selected) {
    var a = A();
    var nodes = a.moduleNodes(nodeModuleId(a, a.current && a.current.nodeId) || a.current.moduleId) || [];
    var list = nodes.filter(function (n) { return !inSubtreeOf(n.id, srcId); });
    list.sort(function (x, y) {
      return String(x.number || '').localeCompare(String(y.number || ''), 'zh-Hans-CN') ||
        String(x.title || '').localeCompare(String(y.title || ''), 'zh-Hans-CN');
    });
    var html = '<option value="">（顶层）</option>';
    list.forEach(function (n) {
      var sel = selected === n.id ? ' selected' : '';
      html += '<option value="' + n.id + '"' + sel + '>' + Uesc((n.number ? n.number + ' ' : '') + n.title) + '</option>';
    });
    return html;
  }
  var COPY_SQL = 'SQL #32·fn_node_copy';
  var COPY_FIX_SQL = 'SQL #46';
  /* 关闸唯一入口：内部态 + 对外观测面 + 弹窗按钮/横幅一次同步（避免只改一半） */
  function closeCopyGate(why) {
    S.probe.copy = false; S.probeWhy.copy = why || 'missing';
    publishState();
    applyCopyGate();
  }
  /* 就绪唯一入口 */
  function openCopyGate() {
    S.probe.copy = true; S.probeWhy.copy = 'ready';
    publishState();
    applyCopyGate();
  }
  /* 复制闸门三态：null=结论未定（未登录/探测中） true=数据层就绪 false=缺 SQL/内部错误降级 */
  function copyGate() {
    var st = S.probe.copy, why = S.probeWhy.copy;
    if (st === true) return { disabled: false, text: '确认复制', banner: '' };
    if (st === false) {
      var detail, brief;
      if (why === 'db') {
        brief = '复制写库已关闸：数据层内部错误（21000 safeupdate「DELETE requires a WHERE clause」），待执行 ' + COPY_FIX_SQL + ' 修复';
        detail = '数据层内部错误：' + COPY_SQL + ' 可调用但一执行就失败（典型 400 21000「DELETE requires a WHERE clause」，' +
          'Supabase safeupdate 拦截函数体内无 WHERE 的 DELETE）。写库已关闸以免产生半成品副本；' +
          '需执行 ' + COPY_FIX_SQL + '（fn_node_copy safeupdate 修正）后点「重新探测」激活。';
      } else if (why === 'signature') {
        brief = '复制写库已关闸：调用签名不匹配（多传 p_expect_rev），刷新页面载入修复版';
        detail = '签名不匹配：调用参数与 ' + COPY_SQL + ' 实际签名（5 参 p_node/p_target_parent/p_mode/p_renames/p_dry_run）不符，' +
          '多传了函数里不存在的 p_expect_rev。这是前端包装问题、不是缺 SQL；刷新页面载入修复版即可。';
      } else if (why === 'unknown') {
        brief = '复制写库暂不可用：探测未取到确定结论，请点「重新探测」';
        detail = '复制写库暂不可用：探测未取到确定结论（网络/服务端异常），可点「重新探测」再试；结论前写库保持关闭。';
      } else {
        brief = '数据层（' + COPY_SQL + '）尚未执行，写库操作暂不可用';
        detail = '写库数据层（' + COPY_SQL + '）尚未执行：入口可交互演示、预检计划可查，确认写库暂不可用。' +
          '执行 SQL #32 后点「重新探测」激活。';
      }
      return {
        disabled: true, text: '待后台更新后可用', reasonText: brief,
        banner: '<div class="zf-b91-degraded">' + detail +
          '<button type="button" class="btn small" data-b91-act="reprobe-copy">重新探测</button></div>'
      };
    }
    return {
      disabled: true, text: '检测数据层中…',
      banner: '<div class="zf-b91-degraded">正在检测数据层（' + COPY_SQL + '）…</div>'
    };
  }
  /* 就地刷新按钮态与横幅（不关窗重开，避免闪烁与交互状态丢失；与合并弹窗 applyMergeDegraded 同模式） */
  function applyCopyGate() {
    var m = q('#zfB91Copy');
    if (!m) return;
    var g = copyGate();
    var btn = m.querySelector('[data-b91-act="copy-confirm"]');
    if (btn) {
      btn.disabled = g.disabled;
      btn.textContent = g.text;
      btn.title = g.disabled ? '待后台更新后可用（' + COPY_SQL + ' 未执行）' : '';
    }
    var host = m.querySelector('#zfB91CopyGate');
    if (host) host.innerHTML = g.banner;
  }
  /* BUG-266①/②：空参探测只回答「函数在不在」，回答不了「真实写路径通不通」。
     开窗即用真实源节点跑一次 dry_run——与「确认复制」同一条 API.nodeCopy 调用路径（含 b94 的 SB.rpc 包装），
     签名不匹配（多传 p_expect_rev）与 safeupdate 21000 都会在这里暴露并关闸：探测即实测，不靠猜。 */
  function copyErrWhy(e) {
    if (isSignatureMismatch(e)) return 'signature';
    if (isMissingRpc(e)) return 'missing';
    if (isInternalDbErr(e)) return 'db';
    return 'unknown';
  }
  function copyErrPlanText(e, why) {
    if (why === 'signature') return '预检不可用：签名不匹配（多传 p_expect_rev），属前端包装问题，非缺 SQL';
    if (why === 'missing') return '预检不可用：数据层（' + COPY_SQL + '）尚未执行';
    if (why === 'db') return '预检不可用：数据层内部错误（' + dbCodeOf(e) + '）——写库已关闸，执行 ' + COPY_FIX_SQL + ' 后重新探测';
    return '预检失败：' + errText(e);
  }
  function liveCopyProbe(src) {
    var m = q('#zfB91Copy');
    if (!m || !src) return Promise.resolve(S.probe.copy === true);
    var plan = q('#zfB91CopyPlan');
    return A().API.nodeCopy(src, null, 'full', null, true).then(function (r) {
      openCopyGate();
      if (q('#zfB91Copy')) renderCopyPlan(r || {});
      return true;
    }, function (e) {
      if (isAuthErr(e)) {
        S.probe.copy = null; S.probeWhy.copy = null; publishState(); applyCopyGate();
        if (plan) plan.textContent = '预检未完成：尚未登录，无法读取数据层';
        return false;
      }
      var why = copyErrWhy(e);
      closeCopyGate(why);
      if (plan) plan.textContent = copyErrPlanText(e, why);
      return false;
    });
  }
  function openCopyModal() {
    var a = A();
    var src = a.current.nodeId;
    if (!src) { toast('请先打开要复制的节点'); return; }
    S.copyCtx = { src: src, pre: null };
    var g = copyGate();
    var body = '<div id="zfB91CopyGate">' + g.banner + '</div>' +
      '<p>复制 <b>' + Uesc(nodeLabelOf(src)) + '</b>（含 ' + subtreeCount(src) + ' 个子孙节点）</p>' +
      '<div class="zf-b91-field"><label>复制模式</label>' +
      '<label class="zf-b91-radio"><input type="radio" name="zfB91Mode" value="full" checked> 结构 + 内容（正文区块一并复制）</label>' +
      '<label class="zf-b91-radio"><input type="radio" name="zfB91Mode" value="structure"> 仅目录结构（不带正文）</label></div>' +
      '<div class="zf-b91-field"><label>复制到</label><select id="zfB91CopyTarget">' + copyTargetOptions(src, null) + '</select></div>' +
      '<div id="zfB91CopyPlan" class="zf-b91-plan">尚未预检</div>' +
      '<div id="zfB91CopyRename"></div>' +
      '<div class="zf-b91-actions"><button type="button" class="btn" data-b91-act="copy-precheck">预检</button>' +
      '<button type="button" class="btn primary" data-b91-act="copy-confirm"' + (g.disabled ? ' disabled' : '') + '>' + g.text + '</button>' +
      '<button type="button" class="btn" data-b91-act="copy-cancel">取消</button></div>';
    UopenModal('zfB91Copy', '复制节点或子树', body);
    /* 开窗即在真实源节点上跑一次 dry_run 复探（探测即实测，见 liveCopyProbe 注释） */
    liveCopyProbe(src);
  }
  function copyMode() {
    var r = q('#zfB91Copy input[name="zfB91Mode"]:checked');
    return r ? r.value : 'full';
  }
  function copyTarget() {
    var s = q('#zfB91CopyTarget');
    return s && s.value ? s.value : null;
  }
  function renderCopyPlan(pre) {
    var plan = q('#zfB91CopyPlan');
    var rn = q('#zfB91CopyRename');
    if (!plan) return;
    var conflicts = (pre && pre.conflicts) || [];
    plan.innerHTML = '预检：将复制 <b>' + (pre.nodeCount || 0) + '</b> 个节点' +
      (copyMode() === 'full' ? '、<b>' + (pre.blockCount || 0) + '</b> 个正文区块' : '（仅目录结构，不带正文）') +
      (conflicts.length ? '；<span class="zf-b91-warn">编号重号 ' + conflicts.length + ' 处</span>' : '；编号无重号，可直接复制');
    if (rn) {
      if (conflicts.length) {
        var c = conflicts[0];
        rn.innerHTML = '<div class="zf-b91-field"><label>新副本编号（与「' + Uesc(c.conflictTitle || '既有节点') +
          '」重号「' + Uesc(c.number || '') + '」，需改名）</label>' +
          '<input type="text" id="zfB91CopyNewNumber" placeholder="为新副本起一个新编号" value="' + Uesc((c.number || '') + '-副本') + '"></div>';
      } else { rn.innerHTML = ''; }
    }
  }
  function doCopyPrecheck() {
    var ctx = S.copyCtx; if (!ctx) return;
    var plan = q('#zfB91CopyPlan');
    if (plan) plan.textContent = '预检中…';
    A().API.nodeCopy(ctx.src, copyTarget(), copyMode(), null, true).then(function (r) {
      ctx.pre = r || {};
      renderCopyPlan(ctx.pre);
      /* 预检走的就是真实写路径的 dry_run：这里成功即证明签名与函数体都可用 → 就绪 */
      if (S.probe.copy !== true) openCopyGate();
    }, function (e) {
      if (isAuthErr(e)) {
        if (plan) plan.textContent = '预检未完成：尚未登录，无法读取数据层';
        return;
      }
      var why = copyErrWhy(e);
      /* 数据层不可用统一关闸（按钮置灰 + 待后台更新后可用），弹窗其余交互保留；
         文案按原因分化：缺 SQL / 签名不匹配 / safeupdate 内部错误，不把内部错误误报成「未执行」 */
      closeCopyGate(why);
      if (plan) plan.textContent = copyErrPlanText(e, why);
    });
  }
  function doCopy() {
    var ctx = S.copyCtx; if (!ctx) return;
    /* 降级守卫：RPC 不可用时禁止写库（按钮已置灰+置文案，此处为双击透传的安全网）。
       文案按关闸原因给（缺 SQL / 签名不匹配 / safeupdate 内部错误），不再一律说「尚未执行」。 */
    if (S.probe.copy === false) {
      toast(copyGate().reasonText || ('数据层（' + COPY_SQL + '）尚未执行，写库操作暂不可用'));
      return;
    }
    var renames = null;
    var conflicts = (ctx.pre && ctx.pre.conflicts) || [];
    var newNumEl = q('#zfB91CopyNewNumber');
    if (conflicts.length) {
      var newNum = newNumEl ? (newNumEl.value || '').trim() : '';
      if (!newNum) { toast('编号重号：请为新副本填写新编号'); if (newNumEl) newNumEl.focus(); return; }
      renames = {}; renames[conflicts[0].node] = { number: newNum };
    }
    var mode = copyMode();
    var btn = q('#zfB91Copy [data-b91-act="copy-confirm"]');
    if (btn) { btn.disabled = true; btn.textContent = '复制中…'; }
    A().API.nodeCopy(ctx.src, copyTarget(), mode, renames, false).then(function (r) {
      Uclose('zfB91Copy');
      if (r && r.copied) {
        toast('已复制 ' + (r.nodeCount || 0) + ' 个节点' + (mode === 'full' ? '、' + (r.blockCount || 0) + ' 个区块' : '') +
          '：副本已生成新内部 ID');
        A().refresh().then(function () { if (r.rootId) A().openNode(r.rootId); });
      } else {
        toast('复制未完成，请刷新后重试'); A().refresh();
      }
      S.copyCtx = null;
    }, function (e) {
      var m = errText(e);
      if (isAuthErr(e)) {
        toast('尚未登录，无法写库');
        if (btn) { btn.disabled = false; btn.textContent = '确认复制'; }
        return;
      }
      if (isMissingRpc(e)) {
        /* 数据层确实不存在/签名对不上：关闭写库闸门（按钮置灰 + 待后台更新后可用），弹窗其余交互保留 */
        closeCopyGate(copyErrWhy(e));
        toast(copyErrPlanText(e, copyErrWhy(e)));
        return;
      }
      if (isInternalDbErr(e)) {
        /* 函数在但执行即失败（21000 safeupdate 等）：同样关闸，但文案必须指向数据层修复而不是「缺 SQL」 */
        closeCopyGate('db');
        toast(copyErrPlanText(e, 'db'));
        if (btn) { btn.disabled = true; btn.textContent = '待后台更新后可用'; }
        return;
      }
      if (m.indexOf('重号') >= 0) {
        /* 实跑撞重号（预检后目标位置又被人建了同编号）：就地展开重命名区 */
        toast(m);
        doCopyPrecheck();
        if (btn) { btn.disabled = false; btn.textContent = '确认复制'; }
        return;
      }
      Uclose('zfB91Copy'); S.copyCtx = null;
      toast('复制失败：' + m);
    });
  }

  /* ================= M3-F17 节点拆分（纯前端编排，零新 SQL） ================= */
  function offsetIn(root, node, off) {
    if (!root || !node) return null;
    if (node === root) {
      var s = 0;
      for (var i = 0; i < off && i < root.childNodes.length; i++) s += (root.childNodes[i].textContent || '').length;
      return s;
    }
    var sum = 0, found = false;
    (function walk(el) {
      var ch = el.childNodes;
      for (var i = 0; i < ch.length; i++) {
        if (found) return;
        var c = ch[i];
        if (c === node) {
          if (c.nodeType === 3) { sum += off; }
          else { for (var j = 0; j < off && j < c.childNodes.length; j++) sum += (c.childNodes[j].textContent || '').length; }
          found = true; return;
        }
        if (c.nodeType === 1 && c.contains && c.contains(node)) { walk(c); }
        else { sum += (c.textContent || '').length; }
      }
    })(root);
    return found ? sum : null;
  }
  function splitBlockOfSelection() {
    var sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    var range = sel.getRangeAt(0);
    function blockOf(node) {
      if (!node) return null;
      var el = node.nodeType === 3 ? node.parentNode : node;
      return el && el.closest ? el.closest('#page-knowledge .block-content') : null;
    }
    var b1 = blockOf(range.startContainer), b2 = blockOf(range.endContainer);
    if (!b1 || b1 !== b2 || !b1.dataset || !b1.dataset.blockId) return null;
    var start = offsetIn(b1, range.startContainer, range.startOffset);
    var end = offsetIn(b1, range.endContainer, range.endOffset);
    if (start == null || end == null) return null;
    if (start > end) { var t = start; start = end; end = t; }
    if (end - start < 1) return null;
    var full = b1.textContent || '';
    if (end > full.length) return null;
    return { blockEl: b1, blockId: b1.dataset.blockId, full: full, start: start, end: end, range: range };
  }
  function hideSplitBtn() {
    var b = q('#zfB91SplitBtn');
    if (b) b.style.display = 'none';
  }
  function maybeShowSplitBtn() {
    var info = splitBlockOfSelection();
    var btn = q('#zfB91SplitBtn');
    if (!info) { hideSplitBtn(); return; }
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button'; btn.id = 'zfB91SplitBtn'; btn.className = 'zf-b91-splitbtn';
      btn.textContent = '拆分为子节点';
      btn.addEventListener('mousedown', function (e) { e.preventDefault(); });
      btn.addEventListener('click', function () { openSplitModal(); });
      document.body.appendChild(btn);
    }
    var rect = info.range.getBoundingClientRect();
    btn.style.display = 'block';
    btn.style.left = Math.max(8, rect.left + window.scrollX) + 'px';
    btn.style.top = (rect.bottom + window.scrollY + 6) + 'px';
    var blocks = A().blocksOf(A().current.nodeId) || [];
    var srcBlock = null;
    for (var i = 0; i < blocks.length; i++) { if (blocks[i].id === info.blockId) { srcBlock = blocks[i]; break; } }
    S.splitCtx = {
      blockId: info.blockId, nodeId: A().current.nodeId,
      full: info.full, start: info.start, end: info.end,
      html: info.blockEl.innerHTML,
      sel: info.full.slice(info.start, info.end),
      type: srcBlock ? srcBlock.type : '我的理解',
      structured: srcBlock ? isStructuredContent(srcBlock.content) : false
    };
  }
  function openSplitModal() {
    var ctx = S.splitCtx;
    if (!ctx || !ctx.sel) { toast('请先在区块里选中要拆出的内容'); return; }
    hideSplitBtn();
    var preview = ctx.sel.length > 200 ? ctx.sel.slice(0, 200) + '…' : ctx.sel;
    var dftTitle = ctx.sel.replace(/\s+/g, ' ').trim().slice(0, 20) || '拆出的内容';
    var body = '<p>从当前区块拆出 <b>' + ctx.sel.length + '</b> 字，建成当前节点的子节点：</p>' +
      '<div class="zf-b91-preview">' + Uesc(preview) + '</div>' +
      '<div class="zf-b91-field"><label>新子节点标题</label><input type="text" id="zfB91SplitTitle" value="' + Uesc(dftTitle) + '"></div>' +
      '<div class="zf-b91-field"><label>编号（可空）</label><input type="text" id="zfB91SplitNumber" placeholder="如 3.1"></div>' +
      '<p class="zf-b91-note">拆分后两段内容之和不丢字（拆出内容 + 原文余下 = 原文）；' +
      '全部选中时整块内容（含格式）迁入子节点、原节点不再保留该区块；' +
      '原节点内部 ID 不变，新子节点获得新内部 ID。</p>' +
      '<div class="zf-b91-actions"><button type="button" class="btn primary" data-b91-act="split-confirm">确认拆分</button>' +
      '<button type="button" class="btn" data-b91-act="split-cancel">取消</button></div>';
    UopenModal('zfB91Split', '节点拆分（选区出块）', body);
  }
  /* ---------- BUG-206 拆分辅助：格式感知的 DOM 级拆分 ---------- */
  function isStructuredContent(content) {
    /* 与 app.js zoRichRender 同口径：以白名单块级标签开头即富文本 */
    return /^\s*<(p|h[1-6]|ul|ol|table|blockquote|pre|div|section)\b/i.test(String(content || ''));
  }
  function textOfHtml(html) {
    var d = document.createElement('div'); d.innerHTML = String(html == null ? '' : html);
    return d.textContent || '';
  }
  var BLOCK_WRAP_RE = /^(p|h[1-6]|ul|ol|table|blockquote|pre|div|section)$/;
  function offsetPoint(root, target) {
    /* 在 root 的文本节点序列里定位第 target 个字符（与 offsetIn 同一 textContent 口径） */
    var walker = document.createTreeWalker(root, 4, null);
    var acc = 0, n;
    while ((n = walker.nextNode())) {
      var len = (n.nodeValue || '').length;
      if (acc + len >= target) return { node: n, offset: target - acc };
      acc += len;
    }
    return null;
  }
  function htmlSplitParts(host, start, end) {
    /* 在 host 克隆上拆分：extract=选区片段（顶层非块级节点包 <p> 归一，保证阅读面可识别），
       rem=余下（保留原有块级结构）。文字守恒口径：textOf(sel)===选区原文 且 textOf(rem)===头+尾。 */
    var box = document.createElement('div');
    box.innerHTML = host.innerHTML;
    var s = offsetPoint(box, start), e = offsetPoint(box, end);
    if (!s || !e) return null;
    var range = document.createRange();
    try { range.setStart(s.node, s.offset); range.setEnd(e.node, e.offset); } catch (err) { return null; }
    var frag = range.cloneContents();
    range.deleteContents();
    var rem = box.innerHTML;
    var tmp = document.createElement('div'); tmp.appendChild(frag);
    var out = document.createElement('div'); var para = null;
    Array.prototype.forEach.call(tmp.childNodes, function (nd) {
      var tag = nd.nodeType === 1 ? (nd.tagName || '').toLowerCase() : '';
      if (tag && BLOCK_WRAP_RE.test(tag)) { out.appendChild(nd.cloneNode(true)); para = null; }
      else {
        if (!para) { para = document.createElement('p'); out.appendChild(para); }
        para.appendChild(nd.cloneNode(true));
      }
    });
    return { sel: out.innerHTML, rem: rem };
  }
    function nodeModuleId(a, nodeId) {
      try {
        var rows = (a && a.D && a.D.nodes) || null;
        if (rows && rows.length) {
          for (var i = 0; i < rows.length; i++) {
            var r = rows[i];
            if (r && r.id === nodeId) return r.module_id || r.moduleId || null;
          }
        }
      } catch (e) {}
      return a && a.current ? a.current.moduleId : null;
    }

  function doSplit() {
    var ctx = S.splitCtx; if (!ctx) { Uclose('zfB91Split'); return; }
    var titleEl = q('#zfB91SplitTitle'), numEl = q('#zfB91SplitNumber');
    var title = titleEl ? (titleEl.value || '').trim() : '';
    if (!title) { toast('请填写新子节点标题'); if (titleEl) titleEl.focus(); return; }
    var number = numEl ? (numEl.value || '').trim() : '';
    /* 文本守恒前置断言：区块内容在选区截取后不得被改动，否则中止（零写入） */
    var host = q('#page-knowledge .block-content[data-block-id="' + ctx.blockId + '"]');
    var nowFull = host ? (host.textContent || '') : null;
    var nowHtml = host ? host.innerHTML : null;
    if (nowFull === null || nowFull !== ctx.full || nowHtml !== ctx.html) {
      toast('区块内容已变化，请重新选择后再拆分');
      Uclose('zfB91Split'); S.splitCtx = null; return;
    }
    var remText = ctx.full.slice(0, ctx.start) + ctx.full.slice(ctx.end);
    var btn = q('#zfB91Split [data-b91-act="split-confirm"]');
    if (btn) { btn.disabled = true; btn.textContent = '拆分中…'; }
    var a = A();
    var newId = null;
    /* 全选（余下为空）：BUG-206——fn_block_save 拒存空正文（P0001「区块内容不能为空」），
       「清空原块」在服务端不存在此路径；改走 fn_block_relocate 把原块整体迁入新子节点，
       内容（含格式与扩展属性）逐字节随行，契约 拆出+余下=原文 天然成立、零重复零丢失。 */
    if (!remText.length) {
      a.API.createNode({ moduleId: nodeModuleId(a, ctx.nodeId), parentId: ctx.nodeId, number: number || null, title: title, path: null })
        .then(function (r) {
          newId = r && (r.id || (r.node && r.node.id));
          if (!newId) throw new Error('建节点返回缺少 id');
          return a.API.blockRelocateTo(ctx.blockId, newId);
        })
        .then(function () {
          Uclose('zfB91Split'); S.splitCtx = null;
          toast('已拆分为子节点：整块内容（含格式）已迁入，原节点不再保留该区块');
          a.refresh().then(function () { if (newId) a.openNode(newId); });
        })
        .catch(function (e) {
          Uclose('zfB91Split');
          if (newId) {
            toast('拆分中断：子节点已建但区块未迁入，原块原样保留（无重复无丢失），请检查（' + errText(e) + '）');
            S.splitCtx = null; a.refresh();
          } else {
            toast('拆分失败：' + errText(e) + '（原内容未改动）');
            if (btn) { btn.disabled = false; btn.textContent = '确认拆分'; }
          }
        });
      return;
    }
    /* 部分选区：守恒断言前置（不过零写入）；富文本走 DOM 级拆分保格式，纯文本走原切片路径 */
    var selPart = ctx.sel, remPart = remText;
    if (ctx.structured) {
      var parts = htmlSplitParts(host, ctx.start, ctx.end);
      /* 守恒口径：拆出段文字 === 选区原文 且 余下段文字 === 头部+尾部（中间选区 sel+rem 拼接≠原文，不能那样断） */
      if (!parts || textOfHtml(parts.sel) !== ctx.sel || textOfHtml(parts.rem) !== remText) {
        toast('文本守恒校验未通过，已中止（未写入任何内容）');
        Uclose('zfB91Split'); S.splitCtx = null;
        if (btn) { btn.disabled = false; btn.textContent = '确认拆分'; }
        return;
      }
      selPart = parts.sel; remPart = parts.rem;
    } else {
      var head = ctx.full.slice(0, ctx.start), tail = ctx.full.slice(ctx.end);
      if (head + ctx.sel + tail !== ctx.full) {
        toast('文本守恒校验未通过，已中止（未写入任何内容）');
        Uclose('zfB91Split'); S.splitCtx = null;
        if (btn) { btn.disabled = false; btn.textContent = '确认拆分'; }
        return;
      }
    }
    /* 顺序：建节点 → 写拆出块 → 回写余文。任何一步失败都是「内容重复」而非「内容丢失」；
       余文在此路径保证非空（全选已分流到 relocate），不会撞 fn_block_save 空正文守卫。 */
    a.API.createNode({ moduleId: nodeModuleId(a, ctx.nodeId), parentId: ctx.nodeId, number: number || null, title: title, path: null })
      .then(function (r) {
        newId = r && (r.id || (r.node && r.node.id));
        if (!newId) throw new Error('建节点返回缺少 id');
        return a.API.createBlock(newId, { type: ctx.type, title: null, content: selPart });
      })
      .then(function () {
        return a.API.saveBlock(ctx.blockId, remPart);
      })
      .then(function () {
        Uclose('zfB91Split'); S.splitCtx = null;
        toast('已拆分为子节点（两段内容之和不丢字）');
        a.refresh().then(function () { if (newId) a.openNode(newId); });
      })
      .catch(function (e) {
        Uclose('zfB91Split');
        if (newId) {
          toast('拆分中断：子节点已创建但原区块未完全更新，内容有重复无丢失，请检查（' + errText(e) + '）');
          S.splitCtx = null; a.refresh();
        } else {
          toast('拆分失败：' + errText(e) + '（原内容未改动）');
          if (btn) { btn.disabled = false; btn.textContent = '确认拆分'; }
        }
      });
  }

  /* ================= M3-F18 节点合并 ================= */
  function openMergeModal() {
    var a = A();
    var src = a.current.nodeId;
    if (!src) { toast('请先打开要合并的节点'); return; }
    S.mergeCtx = { src: src };
    var blocks = a.blocksOf(src) || [];
    var blkHtml;
    if (blocks.length) {
      blkHtml = '<div class="zf-b91-field"><label>保留哪些区块到保留方（默认全部保留；未勾选的进区块回收站，可还原）</label>';
      blocks.forEach(function (b) {
        var label = '[' + (b.type || '区块') + '] ' + ((b.title || '').trim() || (b.content || '').replace(/\s+/g, ' ').slice(0, 30) || '（空）');
        blkHtml += '<label class="zf-b91-radio"><input type="checkbox" class="zfB91Keep" value="' + b.id + '" checked> ' + Uesc(label) + '</label>';
      });
      blkHtml += '</div>';
    } else {
      blkHtml = '<p class="zf-b91-note">当前节点没有正文区块。</p>';
    }
    var kids = subtreeCount(src);
    /* 批次一三五：降级形态由「整窗替换」改为「交互照常 + 横幅提示 + 确认按钮置灰」——
       选保留方/勾选区块可看可选（F18 前置规划可用），写库动作待 SQL #32 执行后激活。 */
    var body = '<div id="zfB91MergeDegraded"></div>' +
      '<p>把 <b>' + Uesc(nodeLabelOf(src)) + '</b> 合并到：</p>' +
      /* 批次二七五 BUG-262 修复：占位项显式 selected+disabled——默认 selectedIndex=0、value 空，
         doMerge 的 !target 空值守卫恢复可达；勿去掉 selected，否则浏览器自动选中首个未禁用项（误并首项根因）。
         BUG-263：冲突后 S.mergeKeep 记忆的用户选择在此复选（选项仍在列表内才恢复，否则退回空占位）。 */
      '<div class="zf-b91-field"><label>保留方（合并后只留它）</label><select id="zfB91MergeTarget">' +
      mergeTargetOptions(src) + '</select></div>' +
      /* 批次二七五 BUG-262 修复：确认前可见「源 → 保留方」方向摘要，随下拉选择实时更新（#zfB91MergeSummary / paintMergeSummary） */
      '<p class="zf-b91-note" id="zfB91MergeSummary"></p>' +
      blkHtml +
      '<p class="zf-b91-note">合并后：两边内容都在保留方；' + (kids ? kids + ' 个子节点过继给保留方；' : '') +
      '原关联全部指向保留方（撞号/自环的关联标记失效不删行）；待连接/别名/资料/附件跟随；' +
      '被合并方进回收站，内部 ID 可查、30 天内可恢复。</p>' +
      '<div class="zf-b91-actions"><button type="button" class="btn primary" data-b91-act="merge-confirm">确认合并</button>' +
      '<button type="button" class="btn" data-b91-act="merge-cancel">取消</button></div>';
    UopenModal('zfB91Merge', '节点合并', body);
    applyMergeDegraded();
    /* 批次二七五 BUG-262：方向摘要初始渲染 + 下拉 change 实时重绘 */
    paintMergeSummary();
    var selEl = q('#zfB91MergeTarget');
    if (selEl) selEl.addEventListener('change', paintMergeSummary);
    if (S.probe.merge == null) {
      probe('merge', 'fn_node_merge', { p_source: null, p_target: null, p_keep_blocks: null, p_expect_rev: null })
        .then(function () { if (q('#zfB91Merge')) applyMergeDegraded(); });
    }
  }
  /* 批次二七五 BUG-262：合并弹窗下拉选项生成——占位项 selected+disabled 保证默认空态；
     冲突后记忆的保留方仍在候选内则复选（BUG-263 不丢选择），否则退回空占位。 */
  function mergeTargetOptions(src) {
    var remembered = S.mergeKeep && S.mergeKeep.src === src ? S.mergeKeep.target : null;
    var html = copyTargetOptions(src, remembered).replace('（顶层）', '（请选择保留方）');
    var has = remembered && html.indexOf('value="' + remembered + '"') > -1;
    if (!has) html = html.replace('value=""', 'value="" selected disabled');
    else html = html.replace('value=""', 'value="" disabled');
    return html;
  }
  /* 批次二七五 BUG-262：确认前可见「源 → 保留方」方向摘要（#zfB91MergeSummary） */
  function paintMergeSummary() {
    var el = q('#zfB91MergeSummary');
    if (!el) return;
    var ctx = S.mergeCtx || {};
    var s = q('#zfB91MergeTarget');
    var t = s && s.value;
    el.innerHTML = '方向确认：<b>' + Uesc(nodeLabelOf(ctx.src)) + '</b> → ' +
      (t ? '<b>' + Uesc(nodeLabelOf(t)) + '</b>' : '<b>（未选保留方，直接确认会被拦截）</b>');
  }
  function applyMergeDegraded() {
    /* 按 S.probe.merge 就地切换横幅与确认按钮态：false=横幅+置灰；true=清横幅+恢复可点 */
    var host = q('#zfB91MergeDegraded');
    var btn = q('#zfB91Merge [data-b91-act="merge-confirm"]');
    if (S.probe.merge === false) {
      if (host) host.innerHTML = degradedHtml('merge');
      if (btn) { btn.disabled = true; btn.textContent = '确认合并'; btn.title = '待后台更新后可用（SQL #32 未执行）'; }
    } else if (S.probe.merge === true) {
      if (host) host.innerHTML = '';
      if (btn) { btn.disabled = false; btn.textContent = '确认合并'; btn.title = ''; }
    }
  }
  function doMerge() {
    var ctx = S.mergeCtx; if (!ctx) { Uclose('zfB91Merge'); return; }
    if (S.probe.merge === false) {
      toast('服务端数据层（SQL #32）尚未执行，合并暂不可写库——执行后点「重新探测」激活');
      return;
    }
    var sel = q('#zfB91MergeTarget');
    var target = sel && sel.value ? sel.value : null;
    if (!target) { toast('请选择保留方节点'); if (sel) sel.focus(); return; }
    if (target === ctx.src) { toast('保留方不能是被合并方自己'); return; }
    var keep = qa('#zfB91Merge .zfB91Keep').filter(function (c) { return c.checked; })
      .map(function (c) { return c.value; });
    /* 批次二七五 BUG-263 修复：p_expect_rev 版本比对锚定被合并方（源）——实测 fn_node_merge
       冲突返回 currentRev = p_source 的 rev（2026-12-15 线上只读探针：源 rev26/保留方 rev12 提交
       expect 999999 → currentRev 26；批254 误并事故后源 rev 抬至 5、保留方恒 0）。改从源取 rev，
       与服务端口径一致。 */
    var n = A().nodeById(ctx.src);
    var rev = n && typeof n.rev === 'number' ? n.rev : null;
    var btn = q('#zfB91Merge [data-b91-act="merge-confirm"]');
    if (btn) { btn.disabled = true; btn.textContent = '合并中…'; }
    A().API.nodeMerge(ctx.src, target, keep, rev).then(function (r) {
      if (r && r.conflict) {
        /* 批次二七五 BUG-263 修复：①冲突主体=被合并方（锚定源，保留方全程零写入）；
           ②弹窗不关——用户已选保留方保留在框内（S.mergeKeep 记忆，重开弹窗也复选），
           数据后台刷新后原地重试；确认按钮复位。 */
        S.mergeKeep = { src: ctx.src, target: target };
        toast('被合并方已被他人修改（当前版本 ' + r.currentRev + '），已刷新数据，请核对方向后重试');
        if (btn) { btn.disabled = false; btn.textContent = '确认合并'; btn.title = ''; }
        var selEl = q('#zfB91MergeTarget'); if (selEl) selEl.focus();
        paintMergeSummary();
        A().refresh();
        return;
      }
      Uclose('zfB91Merge'); S.mergeCtx = null; S.mergeKeep = null;
      if (r && r.merged) {
        toast('合并完成：保留 ' + (r.keptBlocks || 0) + ' 块、舍弃 ' + (r.trashedBlocks || 0) +
          ' 块（进回收站）、过继子节点 ' + (r.childrenMoved || 0) + ' 个、关联过户 ' + (r.relationsMoved || 0) +
          ' 条/失效 ' + (r.relationsInvalidated || 0) + ' 条；被合并方已进回收站');
      } else {
        toast('合并未完成，请刷新后重试');
      }
      A().refresh().then(function () { A().openNode(target); });
    }, function (e) {
      var m = errText(e);
      /* 批次二七五 BUG-263 修复：mod-b94 中央包装（SB.rpc）把 {conflict:true,currentRev} 转为
         rev-conflict 错误抛出（zfConflict 标记），生产路径冲突实际走这里——同口径处理：
         弹窗不关、S.mergeKeep 保留用户已选保留方（重开复选）、按钮复位、主体文案=被合并方；
         b94 侧已按 currentRev 对齐 EXT 缓存并安排整刷，此处不再重复 refresh。 */
      if (e && e.zfConflict) {
        S.mergeKeep = { src: ctx.src, target: target };
        toast('被合并方已被他人修改，已刷新数据，请核对方向后重试');
        if (btn) { btn.disabled = false; btn.textContent = '确认合并'; btn.title = ''; }
        paintMergeSummary();
        return;
      }
      /* RPC 实跑才发现缺失：弹窗保持打开（用户选择不丢），就地切换为置灰待激活态 */
      if (isMissingRpc(e)) {
        S.probe.merge = false;
        /* 批次142-补2：失败路径改内部态后必须同步对外观测面（同 doMove/copy），否则 ZF_B91.state.probe.merge 滞留 true */
        publishState();
        applyMergeDegraded();
        toast('服务端数据层缺失（SQL #32 未执行），已切换为待激活状态');
        return;
      }
      Uclose('zfB91Merge'); S.mergeCtx = null;
      toast('合并失败：' + m);
      A().refresh();
    });
  }

  /* ================= 节点页按钮注入（不占用 it22 的「更多节点操作」桩） ================= */
  function injectActions() {
    var host = q('#page-knowledge .node-title-actions');
    if (!host || q('[data-b91-act="copy-open"]', host)) return;
    function mk(act, text, title) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'icon-btn small';
      b.setAttribute('data-b91-act', act);
      b.title = title;
      b.textContent = text;
      host.appendChild(b);
    }
    mk('copy-open', '复制', '复制节点或子树（M2-F07）');
    mk('merge-open', '合并', '合并到其他节点（M3-F18）');
  }

  /* ================= 样式 ================= */
  function injectStyle() {
    if (q('#zfB91Style')) return;
    var st = document.createElement('style');
    st.id = 'zfB91Style';
    st.textContent =
      '.zf-b91-topdrop{display:none;margin:4px 8px;padding:8px 10px;border:1.5px dashed var(--border,#888);border-radius:8px;' +
        'font-size:12px;color:var(--text-2,#666);text-align:center}' +
      'body.zf-b91-dragging .zf-b91-topdrop{display:block}' +
      '.zf-b91-topdrop.zf-b91-dropover{border-color:var(--green,#2a7);color:var(--green,#2a7);background:var(--surface-2,#f4f4f4)}' +
      '.zf-tree-row.zf-b91-dropover>.tree-node{box-shadow:inset 0 0 0 2px var(--green,#2a7);border-radius:6px}' +
      '.zf-b91-splitbtn{display:none;position:absolute;z-index:9000;padding:4px 10px;font-size:12px;border-radius:6px;' +
        'border:1px solid var(--border,#888);background:var(--surface-1,#fff);cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.15)}' +
      '.zf-b91-field{margin:10px 0}.zf-b91-field>label{display:block;font-size:12px;color:var(--text-2,#666);margin-bottom:4px}' +
      '.zf-b91-field input[type=text],.zf-b91-field select{width:100%;box-sizing:border-box;padding:6px 8px}' +
      '.zf-b91-radio{display:block;margin:4px 0;font-weight:400}' +
      '.zf-b91-actions{display:flex;gap:8px;margin-top:14px;flex-wrap:wrap}' +
      '.zf-b91-note{font-size:12px;color:var(--text-2,#666)}' +
      '.zf-b91-plan{font-size:13px;margin:10px 0;padding:8px;border-radius:6px;background:var(--surface-2,#f4f4f4)}' +
      '.zf-b91-warn{color:#b26a00}' +
      '.zf-b91-preview{max-height:120px;overflow:auto;font-size:12px;padding:8px;border:1px solid var(--border,#ddd);' +
        'border-radius:6px;white-space:pre-wrap;background:var(--surface-2,#f8f8f8)}' +
      '.zf-b91-degraded{font-size:13px;line-height:1.8}' +
      '@media (max-width:480px){.zf-b91-actions .btn{flex:1;min-width:0}}';
    (document.head || document.documentElement).appendChild(st);
  }

  /* ================= 动作分发 ================= */
  UonAct('b91', function (act) {
    if (act === 'move-confirm') doMove();
    else if (act === 'move-cancel') { S.pendingMove = null; Uclose('zfB91Move'); }
    else if (act === 'copy-open') openCopyModal();
    else if (act === 'copy-precheck') doCopyPrecheck();
    else if (act === 'copy-confirm') doCopy();
    else if (act === 'copy-cancel') { S.copyCtx = null; Uclose('zfB91Copy'); }
    else if (act === 'merge-open') openMergeModal();
    else if (act === 'merge-confirm') doMerge();
    else if (act === 'merge-cancel') { S.mergeCtx = null; Uclose('zfB91Merge'); }
    else if (act === 'split-confirm') doSplit();
    else if (act === 'split-cancel') { S.splitCtx = null; Uclose('zfB91Split'); }
    else if (act === 'reprobe-move' || act === 'reprobe-copy' || act === 'reprobe-merge') {
      var key = act.slice(8);
      S.probe[key] = null;
      var rpc = key === 'move' ? 'fn_node_move' : key === 'copy' ? 'fn_node_copy' : 'fn_node_merge';
      var params = key === 'move' ? { p_node: null, p_new_parent: null, p_expect_rev: null }
        : key === 'copy' ? { p_node: null, p_target_parent: null, p_mode: 'full', p_renames: null, p_dry_run: true }
        : { p_source: null, p_target: null, p_keep_blocks: null, p_expect_rev: null };
      probe(key, rpc, params).then(function (ok) {
        if (key === 'move' && q('#zfB91Move')) {
          /* 移动弹窗保持打开：重新探测后就地切换降级/激活态，移动预览与拖拽上下文不丢（BUG-233①） */
          applyMoveGate();
          toast(ok ? '数据层已就绪，移动功能已激活' : '仍未检测到数据层（SQL #32 未执行）');
          return;
        }
        if (key === 'copy' && q('#zfB91Copy')) {
          /* 复制弹窗保持打开：就地刷新闸门与横幅，不打断正在演示的交互（与合并弹窗同模式）。
             空参探测只证明函数在；再跑一次真实源节点 dry_run 才算「写路径可用」（BUG-266 双断点） */
          applyCopyGate();
          return liveCopyProbe(S.copyCtx && S.copyCtx.src).then(function (live) {
            toast(live ? '数据层已就绪，复制功能已激活'
              : S.probeWhy.copy === 'db' ? '数据层内部错误未消除（待执行 ' + COPY_FIX_SQL + ' 后重探）'
              : '仍未检测到可用的复制数据层（' + COPY_SQL + '）');
          });
        }
        if (key === 'merge' && q('#zfB91Merge')) {
          /* 合并弹窗保持打开：重新探测后就地切换降级/激活态，用户勾选与选择不丢失 */
          applyMergeDegraded();
          toast(ok ? '数据层已就绪，合并功能已激活' : '仍未检测到数据层（SQL #32 未执行）');
          return;
        }
        Uclose('zfB91Move'); Uclose('zfB91Copy'); Uclose('zfB91Merge');
        toast(ok ? '数据层已就绪，功能已激活' : '仍未检测到数据层（SQL #32 未执行）');
      });
    }
  });

  /* ================= 注册 ================= */
  ZM.define('b91', {
    init: function () {
      injectStyle();
      bindDrag();
      probeAll();
      document.addEventListener('mouseup', function () {
        setTimeout(maybeShowSplitBtn, 0);
      });
      document.addEventListener('keyup', function (e) {
        if (e.key === 'Escape') { hideSplitBtn(); return; }
        if (e.shiftKey || e.key.indexOf('Arrow') === 0) setTimeout(maybeShowSplitBtn, 0);
      });
      document.addEventListener('mousedown', function (e) {
        var b = q('#zfB91SplitBtn');
        if (b && e.target !== b && !b.contains(e.target)) hideSplitBtn();
      }, true);
      ZM.on('render', function () {
        try { decorateTree(); injectActions(); } catch (e) { console.error('[mod-b91] render 注入失败', e); }
      });
      /* 批次九十五（BUG-188 / QA92 实测树行 draggable=false 未打标）：renderKnowledge→renderTree 重建树行
         但不广播 render（openNodeRaw 只派 zf:node-open），'render' 钩子覆盖不到 → 打标永久丢失。
         接线：MutationObserver 盯 tree-list（childList+subtree，setTimeout 防抖）——renderTree 以
         list.innerHTML='' 重建，observer 必触发；decorateTree/injectActions 均幂等（已打标即跳过、
         已有 [data-b91-act] 即 return），ensureTopZone 插在 list 之前（不在 observer 子树内），无自激循环。
         兼听 zf:node-open + 首次兜底，三重入口保活。 */
      var treeHost = q('#page-knowledge .tree-list');
      if (treeHost && window.MutationObserver) {
        var decoScheduled = false;
        new MutationObserver(function () {
          if (decoScheduled) return;
          decoScheduled = true;
          setTimeout(function () {
            decoScheduled = false;
            try { decorateTree(); injectActions(); } catch (e) { console.error('[mod-b91] 树重建重打标失败', e); }
          }, 0);
        }).observe(treeHost, { childList: true, subtree: true });
      }
      document.addEventListener('zf:node-open', function () {
        setTimeout(function () {
          try { decorateTree(); injectActions(); } catch (e) { console.error('[mod-b91] node-open 重打标失败', e); }
        }, 0);
      });
      setTimeout(function () {
        try { decorateTree(); injectActions(); } catch (e) { console.error('[mod-b91] 首次打标失败', e); }
      }, 0);
      window.ZF_B91.ready = true;
      publishState();   /* 批次 M2 施工线2：对外暴露三态探测结果，供 QA / 冒烟观测 */
    }
  });
})();
