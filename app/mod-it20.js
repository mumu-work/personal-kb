/* 知返 · 批次七十（M3-F13 结构化来源字段 + M9-F31 来源标记 · 前端）
   数据层事实（批次70 全链核查）：blocks.source_type/source_ref/source_time/source_credibility
     四列与 v_blocks 暴露、type='来源' 区块正文自动解析（trg_blocks_source_sync）均为 SQL #11 既有；
     唯一缺口是「任意区块独立编辑来源四字段」的写入 RPC，由 SQL #25 fn_block_source_set 补齐。
   本模块三件事：
   ① 区块来源录入/修订：每个区块工具行注入「来源」入口（四字段独立可选弹窗），
     保存走 fn_block_source_set（白名单子集补丁 + expect_rev 乐观锁，SQL #20 同范式）；
   ② 来源分区卡片增强：标『推断』的来源加琥珀色虚线可信度徽标，与本文件等来源区分显示（M3-F13〔G1〕）；
   ③ 节点来源标记（M9-F31）：模块页节点树行按 v_nodes.source_type 注入来源小标，
     『推断』可信度用区分样式（AI 整理 / 本文件等类型字样直接可见）。
   降级：SQL #25 未执行时（PGRST202/404）入口置灰「来源未就绪」，点击重探测并提示，不报错不残留；
   零表直写（仅经 RPC）；index.html 冻结零改动。 */
(function () {
  var ZM = window.ZF_MOD; if (!ZM) return;
  var U = ZM.u || {};
  var VER = 'b70';
  var state = { ready: null, probing: false };

  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return U.esc ? U.esc(s) : String(s == null ? '' : s); }
  function A() { return ZM.api; }
  function toast(m) { ZM.api.toast(m); }
  function curNode() { return ZM.api.nodeById(ZM.api.current.nodeId) || null; }
  function pageActive() {
    var p = q('#page-knowledge');
    return !!(p && p.classList.contains('active'));
  }
  function isMissingFn(e) { return !!(e && (e.code === 'PGRST202' || e.status === 404)); }
  function errText(e) {
    var m = e && (e.userMessage || e.message || e.hint || e.details);
    m = String(m || '').trim();
    return m.length > 120 ? m.slice(0, 120) + '…' : (m || '未知原因');
  }

  /* ---------- RPC 探测：p_block=null 必撞函数内「区块不存在」校验（P0001=存在），
     PGRST202/404 = 函数不存在（SQL #25 未执行）。只读无副作用。 ---------- */
  function probe() {
    if (state.probing) return Promise.resolve(state.ready);
    state.probing = true;
    return A().API.blockSourceSet(null, {})
      .then(function () { state.ready = true; })
      .catch(function (e) { state.ready = !isMissingFn(e); })
      .then(function () {
        state.probing = false;
        paintBlocks();
        return state.ready;
      });
  }

  function blocksOf(nid) { return ((A().D.blocks || {})[nid]) || []; }

  /* ---------- ① 区块工具行：来源徽标 + 录入入口（放在 it15 工具行之后，自成一行不顶布局） ---------- */
  function srcChipHtml(b) {
    var parts = [];
    if (b.source_type) parts.push('<span class="zf20-chip' + (b.source_credibility === '推断' ? ' inferred' : '') + '" title="来源类型">来源：' + esc(b.source_type) + '</span>');
    if (b.source_ref) parts.push('<span class="zf20-chip" title="出处">' + esc(b.source_ref.length > 40 ? b.source_ref.slice(0, 40) + '…' : b.source_ref) + '</span>');
    if (b.source_time) parts.push('<span class="zf20-chip" title="记录时间">' + esc(b.source_time) + '</span>');
    if (b.source_credibility) parts.push('<span class="zf20-chip cred-' + (b.source_credibility === '推断' ? 'inferred' : b.source_credibility === '已核实' ? 'verified' : 'pending') + '" title="可信度">' + esc(b.source_credibility) + '</span>');
    return parts.join('');
  }

  function paintBlocks() {
    if (!pageActive()) return;
    var n = curNode(); if (!n) return;
    var byId = {};
    blocksOf(n.id).forEach(function (b) { byId[String(b.id)] = b; });
    qa('#page-knowledge .knowledge-block[data-block-id]').forEach(function (sec) {
      var bid = sec.getAttribute('data-block-id');
      var b = byId[String(bid)] || {};
      qa('.zf20-bsrc', sec).forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); });
      var row = document.createElement('div');
      row.className = 'zf20-bsrc';
      var chips = srcChipHtml(b);
      var btn;
      if (state.ready === false) {
        btn = '<button type="button" class="zf20-bbtn off" data-it20-act="bsrc-notready" title="来源功能未就绪（待执行 SQL #25）">来源未就绪</button>';
      } else {
        btn = '<button type="button" class="zf20-bbtn" data-it20-act="bsrc-edit" data-bid="' + esc(bid) + '" title="编辑区块来源（类型/出处/记录时间/可信度，四字段独立可选）">' +
          (chips ? '来源' : '＋来源') + '</button>';
      }
      row.innerHTML = chips + btn;
      /* 批次五十七窄屏纪律同款：自成一行（afterend），不插进 .block-head flex 行 */
      var anchor = q('.zf15-btools', sec) || q('.block-head', sec);
      if (anchor) anchor.insertAdjacentElement('afterend', row);
    });
  }

  /* ---------- ② 来源分区卡片：『推断』可信度徽标区分显示（M3-F13〔G1〕） ---------- */
  function paintPartition() {
    if (!pageActive()) return;
    var n = curNode(); if (!n) return;
    var byId = {};
    blocksOf(n.id).forEach(function (b) { byId[String(b.id)] = b; });
    qa('#zfSourcePartition .zf-src-item[data-block-id]').forEach(function (item) {
      qa('.zf20-cred', item).forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); });
      var b = byId[String(item.getAttribute('data-block-id'))];
      if (!b) return;
      var cred = String(b.source_credibility || '待核实');
      var chip = document.createElement('span');
      chip.className = 'zf20-cred cred-' + (cred === '推断' ? 'inferred' : cred === '已核实' ? 'verified' : 'pending');
      chip.textContent = cred;
      chip.title = '可信度——『推断』来源与本文件等来源区分显示';
      var badge = q('.zf-src-badge', item);
      if (badge && badge.parentNode) badge.parentNode.insertBefore(chip, badge.nextSibling);
    });
  }

  /* ---------- ③ 节点树来源小标（M9-F31：列表可见标记；详情头部由 it15 节点来源行覆盖） ---------- */
  function paintTree() {
    qa('#page-knowledge .tree-node[data-node-id]').forEach(function (btn) {
      qa('.zf20-srcmark', btn).forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); });
      var n = ZM.api.nodeById(btn.getAttribute('data-node-id'));
      if (!n || !n.source_type) return;
      var inferred = String(n.source_credibility || '') === '推断';
      var mark = document.createElement('span');
      mark.className = 'zf20-srcmark' + (inferred ? ' inferred' : '');
      mark.textContent = String(n.source_type);
      mark.title = '来源：' + n.source_type +
        (n.source_ref ? ' · ' + n.source_ref : '') +
        (n.source_time ? ' · ' + n.source_time : '') +
        ' · 可信度：' + (n.source_credibility || '待核实');
      var label = qa('span', btn)[1];
      if (label && label.parentNode) label.parentNode.insertBefore(mark, label.nextSibling);
      else btn.appendChild(mark);
    });
  }

  /* ---------- 来源编辑弹窗（四字段独立可选；留空 = 清除该字段） ---------- */
  function blockById(bid) {
    var n = curNode(); if (!n) return null;
    var hit = null;
    blocksOf(n.id).forEach(function (b) { if (String(b.id) === String(bid)) hit = b; });
    return hit;
  }
  function fieldHtml(id, label, val, ph, listId) {
    return '<label class="zf20-field"><span>' + esc(label) + '</span>' +
      '<input id="' + id + '" type="text" value="' + esc(val || '') + '" placeholder="' + esc(ph || '') + '"' +
      (listId ? ' list="' + listId + '"' : '') + ' maxlength="500"></label>';
  }
  function openSrcModal(bid) {
    var b = blockById(bid);
    if (!b) { toast('未找到该区块（可能刚被删除）'); return; }
    if (state.ready === false) { toast('来源功能未就绪（待执行 SQL #25）'); probe(); return; }
    var body =
      '<p class="zfmod-note">四个字段独立可选，留空即清除该字段。类型为「来源」的区块在正文再保存时，' +
      '四字段会被正文解析结果覆盖（正文是来源区块的事实源）；这里的录入面向普通区块补充来源标注。</p>' +
      '<datalist id="zf20TypeList"><option value="本文件"></option><option value="网页"></option><option value="书籍"></option>' +
      '<option value="AI 整理"></option><option value="对话"></option><option value="课程"></option></datalist>' +
      '<datalist id="zf20CredList"><option value="待核实"></option><option value="推断"></option><option value="已核实"></option></datalist>' +
      fieldHtml('zf20SrcType', '来源类型', b.source_type, '如：本文件 / 网页 / 书籍 / AI 整理', 'zf20TypeList') +
      fieldHtml('zf20SrcRef', '出处（链接或文本）', b.source_ref, '如：https://… 或《书名》章节') +
      fieldHtml('zf20SrcTime', '记录时间', b.source_time, '如：2026-11-28') +
      fieldHtml('zf20SrcCred', '可信度', b.source_credibility, '待核实 / 推断 / 已核实', 'zf20CredList') +
      '<div><button type="button" class="zfmod-btn primary" data-it20-act="bsrc-save" data-bid="' + esc(bid) + '">保存来源</button></div>';
    U.openModal('zf20SrcModal', '区块来源', body);
  }
  function srcSave(bid) {
    function v(id) { var el = q('#' + id); return el ? el.value.trim() : ''; }
    var patch = {
      source_type: v('zf20SrcType'),
      source_ref: v('zf20SrcRef'),
      source_time: v('zf20SrcTime'),
      source_credibility: v('zf20SrcCred')
    };
    var ext = (U.ext && U.ext().block) || {};
    var rev = ext[String(bid)] && ext[String(bid)].rev;
    var btn = q('[data-it20-act="bsrc-save"]');
    if (btn) btn.disabled = true;
    A().API.blockSourceSet(bid, patch, rev != null ? rev : null).then(function (r) {
      if (btn) btn.disabled = false;
      if (r && r.conflict) {
        toast('该区块刚被其它操作更新（当前版本 ' + r.currentRev + '），请刷新后重试');
        return;
      }
      /* 就地合并进 D.blocks，避免整页重取；D 行是 v_blocks 口径（credibility 视图层有 coalesce，
         这里存基表真实值，展示侧自行按『空→待核实』显示） */
      var b = blockById(bid);
      var src = (r && r.source) || {};
      if (b) {
        b.source_type = src.source_type || null;
        b.source_ref = src.source_ref || null;
        b.source_time = src.source_time || null;
        b.source_credibility = src.source_credibility || null;
      }
      U.close('zf20SrcModal');
      toast(r && r.changed && r.changed.length ? '来源已保存（更新 ' + r.changed.length + ' 项）' : '来源无变化');
      paintBlocks();
      paintPartition();
    }).catch(function (e) {
      if (btn) btn.disabled = false;
      if (isMissingFn(e)) {
        state.ready = false;
        U.close('zf20SrcModal');
        toast('来源功能未就绪（待执行 SQL #25）');
        paintBlocks();
        return;
      }
      toast('来源保存失败：' + errText(e));
    });
  }

  function paint() {
    paintTree();
    paintBlocks();
    paintPartition();
  }

  ZM.define('it20', {
    init: function () {
      U = ZM.u;
      U.style('zfIt20Css',
        '.zf20-bsrc{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:2px 0 4px}' +
        '.zf20-chip{font-size:10px;color:var(--muted);border:1px solid var(--line);border-radius:999px;padding:1px 8px;background:var(--surface-2);max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
        '.zf20-chip.inferred{color:#b45309;border-style:dashed}' +
        '.zf20-chip.cred-inferred{color:#b45309;border-style:dashed;border-color:#d97706}' +
        '.zf20-chip.cred-verified{color:var(--green,#15803d)}' +
        '.zf20-chip.cred-pending{color:var(--text-3,#6b7280)}' +
        '.zf20-bbtn{border:1px solid var(--line);background:var(--surface,#fff);color:var(--text-3,#6b7280);border-radius:8px;font-size:11px;padding:2px 8px;cursor:pointer}' +
        '.zf20-bbtn:hover{color:var(--text)}' +
        '.zf20-bbtn.off{opacity:.55;cursor:not-allowed}' +
        '.zf20-cred{font-size:10px;border:1px solid var(--line);border-radius:999px;padding:1px 8px;margin-left:6px}' +
        '.zf20-cred.cred-inferred{color:#b45309;border-style:dashed;border-color:#d97706;background:#fffbeb}' +
        '.zf20-cred.cred-verified{color:var(--green,#15803d)}' +
        '.zf20-cred.cred-pending{color:var(--text-3,#6b7280)}' +
        '.zf20-srcmark{font-size:9px;line-height:1.4;color:var(--muted);border:1px solid var(--line);border-radius:999px;padding:0 6px;margin-left:6px;white-space:nowrap}' +
        '.zf20-srcmark.inferred{color:#b45309;border-style:dashed;border-color:#d97706}' +
        '.zf20-field{display:flex;flex-direction:column;gap:4px;margin-bottom:10px}' +
        '.zf20-field span{font-size:12px;color:var(--muted)}' +
        '.zf20-field input{border:1px solid var(--line);border-radius:8px;background:var(--surface,#fff);color:var(--text);font-size:13px;padding:6px 9px}');
      ZM.on('render', paint);
      document.addEventListener('zf:node-open', paint);
      probe();   /* 异步探测 SQL #25 就绪态，结果回写入口可用性 */
      U.onAct('it20', function (act, el) {
        if (act === 'bsrc-edit') return openSrcModal(el.getAttribute('data-bid'));
        if (act === 'bsrc-save') return srcSave(el.getAttribute('data-bid'));
        if (act === 'bsrc-notready') { toast('来源功能未就绪（待执行 SQL #25），正在重试探测…'); probe(); return; }
      });
    }
  });

  /* 冒烟探针（只读）：版本、就绪态、探测函数 */
  window.ZF_SRC20 = { version: VER, state: state, probe: probe, repaint: paint };
})();
