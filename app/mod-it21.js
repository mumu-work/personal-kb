/* 知返 · 批次七十一（M3-F10 自定义扩展区补全 + M3-F26 区块自定义属性 · 纯前端零 SQL）
   数据层事实（批次71 全链核查）：
     - 区块删除入口（二次确认 + fn_block_delete + 30 天回收站）批次二十七已接线（app.js
       zoBlockDelClick / ZO_ACTION_TABLE delete 项），本批不重开发，只进冒烟覆盖；
     - 类型字典按 M3-F10 条文「新增一种类型不改节点与区块结构」走前端常量 + 本机自定义
       （localStorage zfmod.it21.types）：blocks.type 本就是自由文本，fn_block_create 原样接收，
       新类型无需任何库侧变更；字典删除不影响已有该类型区块的读写与显示（验收④）；
     - 属性写入（fn_block_extra_set/clear，SQL #9v2）与录入弹窗批次五十七（mod-it15）已有，
       本批补读路径呈现：每块一个 <details> 折叠小节，空则整节不出现（验收③）；
     - 复制 / 跨节点移动走 SQL #9v2 既有 fn_block_copy / fn_block_relocate，extra 整块随行
       （验收②）；移动 RPC 叫 relocate 是因为 fn_block_move 已被「同节点内上下移」占用。
   降级：两 RPC 任一缺失（PGRST202/404）→ 复制/移动入口置灰「复制/移动未就绪」，点击重探测；
   零表直写（仅经 RPC）；index.html 冻结零改动。 */
(function () {
  var ZM = window.ZF_MOD; if (!ZM) return;
  var U = ZM.u || {};
  var VER = 'b71';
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

  /* ================= M3-F10 区块类型字典 =================
     内置 = app.js ZF_BLOCK_TYPES 同序 9 项（含「自定义」手填通道）；系统 = 「来源」（独立分区，
     正文是事实源）；自定义 = 本机 localStorage 持久化（跨刷新保留；跨设备不同步，需共享时再落表）。 */
  var BUILTIN = ['原大纲', '我的理解', '易混淆', '例子与案例', '回答结论', '待确认', '位置说明', '问答对', '自定义'];
  var SYSTEM = ['来源'];
  function userTypes() {
    var t = U.localGet ? U.localGet('it21.types', []) : [];
    return Array.isArray(t) ? t.filter(function (x) { return typeof x === 'string' && x; }) : [];
  }
  function dictAll() { return BUILTIN.concat(SYSTEM, userTypes()); }
  function inDict(t) { return dictAll().indexOf(t) >= 0; }
  function saveUserTypes(list) { if (U.localSet) U.localSet('it21.types', list); }

  /* 新增区块栏：类型下拉按字典重建（保留当前选中与「自定义」手填通道）+「类型字典」管理入口 */
  function paintTypeBar() {
    var bar = q('#zfNewBlock'); if (!bar) return;
    var sel = q('#zfNewBlockType', bar);
    if (sel) {
      var cur = sel.value;
      var opts = dictAll();
      sel.innerHTML = opts.map(function (t) {
        return '<option value="' + esc(t) + '">' + esc(t) + '</option>';
      }).join('');
      if (opts.indexOf(cur) >= 0) sel.value = cur;
    }
    var foot = q('.zf-new-block-foot', bar);
    if (foot && !q('#zf21DictBtn', foot)) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'zf21DictBtn';
      btn.className = 'zf21-bbtn';
      btn.setAttribute('data-it21-act', 'dict-open');
      btn.textContent = '类型字典';
      btn.title = '查看 / 新增 / 删除区块类型（新增类型不改节点与区块结构，即加即用）';
      foot.insertBefore(btn, foot.firstChild);
    }
  }

  /* 类型字典管理弹窗 */
  function dictRowHtml(name, kind, deletable) {
    return '<div class="zf21-drow"><span class="zf21-dname">' + esc(name) + '</span>' +
      '<span class="zf21-dkind">' + kind + '</span>' +
      (deletable
        ? '<button type="button" class="zf21-bbtn danger" data-it21-act="dict-del" data-type="' + esc(name) + '">删除</button>'
        : '') + '</div>';
  }
  function openDictModal() {
    var rows = BUILTIN.map(function (t) { return dictRowHtml(t, '内置', false); })
      .concat(SYSTEM.map(function (t) { return dictRowHtml(t, '系统（来源区块独立分区）', false); }))
      .concat(userTypes().map(function (t) { return dictRowHtml(t, '自定义（本机）', true); }));
    var body =
      '<p class="zfmod-note">区块类型是区块上的自由文本，类型字典只约束「新增区块」下拉的候选项与类型识别标记。' +
      '新增类型即加即用，不改节点与区块结构；从字典删除一个自定义类型，已有该类型区块的读写与显示不受影响。</p>' +
      '<div class="zf21-dlist">' + rows.join('') + '</div>' +
      '<div class="zf21-dadd"><input id="zf21DictInput" type="text" maxlength="20" placeholder="新类型名（1–20 字，如：复盘）">' +
      '<button type="button" class="zfmod-btn primary" data-it21-act="dict-add">新增类型</button></div>';
    U.openModal('zf21DictModal', '区块类型字典', body);
  }
  function dictAdd() {
    var inp = q('#zf21DictInput'); if (!inp) return;
    var v = String(inp.value || '').trim();
    if (!v || v.length > 20) { toast('类型名须 1–20 字'); return; }
    if (inDict(v)) { toast('「' + v + '」已在字典里'); return; }
    var list = userTypes(); list.push(v); saveUserTypes(list);
    toast('已新增类型「' + v + '」，新增区块下拉即可选用');
    openDictModal(); paint();
  }
  function dictDel(name) {
    var list = userTypes().filter(function (t) { return t !== name; });
    saveUserTypes(list);
    toast('已从字典删除「' + name + '」（已有该类型区块不受影响）');
    openDictModal(); paint();
  }

  /* ================= M3-F26 属性折叠小节（读路径呈现） ================= */
  function blockRow(bid) {
    var n = curNode(); if (!n) return null;
    var list = (A().D.blocks || {})[n.id] || [];
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(bid)) return list[i];
    return null;
  }
  function propsOf(b) {
    var ex = b && b.extra;
    if (!ex || typeof ex !== 'object' || Array.isArray(ex)) return [];
    return Object.keys(ex).filter(function (k) { return k !== 'tags'; })
      .map(function (k) { return [k, ex[k]]; });
  }

  function isCustomSec(sec) {
    return sec.id === 'block-custom' || (sec.classList && sec.classList.contains('custom-extra'));
  }

  /* 每块一行工具（自成一行，同 it15/it20 窄屏纪律）+ 块尾属性折叠小节 */
  function paintBlocks() {
    if (!pageActive()) return;
    var n = curNode(); if (!n) return;
    qa('#page-knowledge .knowledge-block[data-block-id]').forEach(function (sec) {
      var bid = sec.getAttribute('data-block-id');
      var b = blockRow(bid) || {};
      qa('.zf21-brow', sec).forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); });
      qa('.zf21-props', sec).forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); });

      /* ---- 工具行：类型标记（自定义扩展区）+ 复制/移动入口 ---- */
      var row = document.createElement('div');
      row.className = 'zf21-brow';
      var html = '';
      if (isCustomSec(sec) && b.type) {
        var known = inDict(b.type);
        html += '<span class="zf21-typechip' + (known ? '' : ' unk') + '"' +
          ' title="' + (known ? '区块类型（已入字典）' : '区块类型（未入字典，不影响读写；可在类型字典中补录）') + '">类型：' + esc(b.type) + '</span>';
      }
      if (state.ready === false) {
        html += '<button type="button" class="zf21-bbtn off" data-it21-act="bc-notready" title="复制/移动功能未就绪（待确认 SQL #9v2 已执行）">复制/移动未就绪</button>';
      } else {
        html += '<button type="button" class="zf21-bbtn" data-it21-act="bcopy" data-bid="' + esc(bid) + '" title="复制本区块到其它节点（标签与属性随块）">复制到…</button>' +
          '<button type="button" class="zf21-bbtn" data-it21-act="bmove" data-bid="' + esc(bid) + '" title="移动本区块到其它节点（标签与属性随块）">移动到…</button>';
      }
      row.innerHTML = html;
      var anchor = q('.zf20-bsrc', sec) || q('.zf15-btools', sec) || q('.block-head', sec);
      if (anchor) anchor.insertAdjacentElement('afterend', row);

      /* ---- 属性折叠小节：空则整节不出现（验收③）；维护入口复用 it15 弹窗 ---- */
      var props = propsOf(b);
      if (props.length) {
        var det = document.createElement('details');
        det.className = 'zf21-props';
        var body = props.map(function (kv) {
          return '<div class="zf21-prop"><em>' + esc(kv[0]) + '</em><b>' + esc(kv[1] == null ? '' : String(kv[1])) + '</b></div>';
        }).join('');
        det.innerHTML = '<summary>属性（' + props.length + '）</summary>' +
          '<div class="zf21-props-body">' + body +
          '<button type="button" class="zf21-bbtn" data-it15-act="bprop" data-bid="' + esc(bid) + '" title="编辑区块属性（名 = 值）">维护属性</button>' +
          '</div>';
        sec.appendChild(det);
      }
    });
  }

  /* ================= M3-F26 复制 / 移动弹窗（验收②随块） ================= */
  function modsActive() { return (A().D.modulesActive || []); }
  function nodeOptsHtml(mid, excludeId) {
    var list = (A().moduleNodes(mid) || []).slice().sort(function (a, b) { return (a.sort_index || 0) - (b.sort_index || 0); });
    return list.filter(function (x) { return String(x.id) !== String(excludeId || ''); })
      .map(function (x) {
        return '<option value="' + esc(x.id) + '">' + esc((x.number ? x.number + ' ' : '') + (x.title || '')) + '</option>';
      }).join('');
  }
  function openXferModal(bid, mode) {
    if (state.ready === false) { toast('复制/移动功能未就绪（待确认 SQL #9v2 已执行）'); probe(); return; }
    var b = blockRow(bid);
    if (!b) { toast('未找到该区块（可能刚被删除）'); return; }
    var n = curNode();
    var mods = modsActive();
    if (!mods.length) { toast('没有可用模块'); return; }
    var isMove = mode === 'move';
    var props = propsOf(b);
    var tagsN = (b.extra && b.extra.tags) ? 1 : 0;
    var extraN = props.length + tagsN;
    var body =
      '<p class="zfmod-note">' + (isMove
        ? '移动后本区块从当前节点消失、出现在目标节点末尾；'
        : '复制会在目标节点末尾生成一份内容相同的新区块，原区块保留；') +
      '标签与属性（当前 ' + extraN + ' 条）随块同行，逐条一致。</p>' +
      '<label class="zf21-field"><span>目标模块</span><select id="zf21XfMod">' +
      mods.map(function (m) { return '<option value="' + esc(m.module_id) + '">' + esc(m.name || m.module_id) + '</option>'; }).join('') +
      '</select></label>' +
      '<label class="zf21-field"><span>目标节点</span><select id="zf21XfNode"></select></label>' +
      '<div><button type="button" class="zfmod-btn primary" data-it21-act="xfer-go" data-bid="' + esc(bid) + '" data-mode="' + mode + '">' +
      (isMove ? '确认移动' : '确认复制') + '</button></div>';
    U.openModal('zf21XferModal', (isMove ? '移动区块' : '复制区块') + '：' + (b.title || b.type || ''), body);
    var fill = function () {
      var msel = q('#zf21XfMod'); var nsel = q('#zf21XfNode');
      if (!msel || !nsel) return;
      /* 移动不能把块移回它已在的节点（原地移动无意义，也防误点） */
      nsel.innerHTML = nodeOptsHtml(msel.value, isMove && n ? n.id : null);
    };
    fill();
    var msel = q('#zf21XfMod');
    if (msel) msel.addEventListener('change', fill);
  }
  function xferGo(bid, mode) {
    var nsel = q('#zf21XfNode');
    var nid = nsel ? nsel.value : '';
    if (!nid) { toast('先选目标节点'); return; }
    var isMove = mode === 'move';
    var btn = q('[data-it21-act="xfer-go"]');
    if (btn) btn.disabled = true;
    var fn = isMove ? A().API.blockRelocateTo : A().API.blockCopyTo;
    fn.call(A().API, bid, nid).then(function (r) {
      if (btn) btn.disabled = false;
      var keys = (r && typeof r.extraKeys === 'number') ? r.extraKeys : 0;
      var tail = keys ? ('，标签与属性共 ' + keys + ' 条随块') : '';
      U.close('zf21XferModal');
      if (isMove) {
        toast('已移动到新节点' + tail);
        if (A().refresh) A().refresh();
        return;
      }
      toast('已复制到「' + (A().nodeLabel ? A().nodeLabel(nid) : nid) + '」' + tail);
      /* 区块缓存只在 loadAll 装载、开节点不重新拉取：复制后无条件整刷，
         否则切到目标节点看不到新块（批次71 冒烟 T12b 抓出的真实缺陷） */
      if (A().refresh) A().refresh();
    }).catch(function (e) {
      if (btn) btn.disabled = false;
      if (isMissingFn(e)) {
        state.ready = false;
        U.close('zf21XferModal');
        toast('复制/移动功能未就绪（待确认 SQL #9v2 已执行）');
        paintBlocks();
        return;
      }
      toast((isMove ? '移动' : '复制') + '未完成：' + errText(e));
    });
  }

  /* ---------- RPC 探测：p_block=null 必撞函数内「区块不存在 / 源区块不存在」校验（P0001=存在），
     PGRST202/404 = 函数不存在（SQL #9v2 未执行）。只读无副作用。 ---------- */
  function probe() {
    if (state.probing) return Promise.resolve(state.ready);
    state.probing = true;
    function one(fn) {
      return fn.call(A().API, null, null)
        .then(function () { return true; })
        .catch(function (e) { return !isMissingFn(e); });
    }
    return Promise.all([one(A().API.blockCopyTo), one(A().API.blockRelocateTo)]).then(function (rs) {
      state.ready = !!(rs[0] && rs[1]);
      state.probing = false;
      paintBlocks();
      return state.ready;
    });
  }

  function paint() {
    paintTypeBar();
    paintBlocks();
  }

  ZM.define('it21', {
    init: function () {
      U = ZM.u;
      U.style('zfIt21Css',
        '.zf21-brow{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:2px 0 4px}' +
        '.zf21-typechip{font-size:10px;color:var(--muted);border:1px solid var(--line);border-radius:999px;padding:1px 8px;background:var(--surface-2)}' +
        '.zf21-typechip.unk{color:#b45309;border-style:dashed;border-color:#d97706}' +
        '.zf21-bbtn{border:1px solid var(--line);background:var(--surface,#fff);color:var(--text-3,#6b7280);border-radius:8px;font-size:11px;padding:2px 8px;cursor:pointer}' +
        '.zf21-bbtn:hover{color:var(--text)}' +
        '.zf21-bbtn.off{opacity:.55;cursor:not-allowed}' +
        '.zf21-bbtn.danger{color:var(--red,#b91c1c)}' +
        '.zf21-props{margin:2px 0 6px;border:1px dashed var(--line);border-radius:8px;background:var(--surface-2)}' +
        '.zf21-props>summary{cursor:pointer;font-size:12px;color:var(--muted);padding:6px 10px;list-style:revert}' +
        '.zf21-props-body{padding:2px 10px 10px;display:flex;flex-direction:column;gap:4px}' +
        '.zf21-prop{display:flex;gap:8px;font-size:12px;line-height:1.6}' +
        '.zf21-prop em{font-style:normal;color:var(--text-3,#6b7280);min-width:72px;flex:none}' +
        '.zf21-prop b{font-weight:600;color:var(--text);word-break:break-all}' +
        '.zf21-dlist{display:flex;flex-direction:column;gap:4px;max-height:300px;overflow:auto}' +
        '.zf21-drow{display:flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:8px;padding:6px 10px}' +
        '.zf21-dname{font-size:13px;color:var(--text)}' +
        '.zf21-dkind{font-size:10px;color:var(--text-3,#6b7280)}' +
        '.zf21-drow .zf21-bbtn{margin-left:auto}' +
        '.zf21-dadd{display:flex;gap:8px;margin-top:10px}' +
        '.zf21-dadd input{flex:1;border:1px solid var(--line);border-radius:8px;background:var(--surface,#fff);color:var(--text);font-size:13px;padding:6px 9px}' +
        '.zf21-field{display:flex;flex-direction:column;gap:4px;margin-bottom:10px}' +
        '.zf21-field span{font-size:12px;color:var(--muted)}' +
        '.zf21-field select{border:1px solid var(--line);border-radius:8px;background:var(--surface,#fff);color:var(--text);font-size:13px;padding:6px 9px}');
      ZM.on('render', paint);
      document.addEventListener('zf:node-open', paint);
      probe();   /* 异步探测 fn_block_copy / fn_block_relocate 就绪态，结果回写入口可用性 */
      /* it15 的属性/标签保存不经 render 广播——保存按钮点击后延时重绘两次，属性小节即时一致 */
      document.addEventListener('click', function (e) {
        var t = e.target && e.target.closest ? e.target.closest('[data-it15-act="prop-save"],[data-it15-act="tag-save"]') : null;
        if (!t) return;
        setTimeout(paint, 700);
        setTimeout(paint, 1600);
      }, true);
      U.onAct('it21', function (act, el) {
        if (act === 'dict-open') return openDictModal();
        if (act === 'dict-add') return dictAdd();
        if (act === 'dict-del') return dictDel(el.getAttribute('data-type'));
        if (act === 'bcopy') return openXferModal(el.getAttribute('data-bid'), 'copy');
        if (act === 'bmove') return openXferModal(el.getAttribute('data-bid'), 'move');
        if (act === 'xfer-go') return xferGo(el.getAttribute('data-bid'), el.getAttribute('data-mode'));
        if (act === 'bc-notready') { toast('复制/移动功能未就绪（待确认 SQL #9v2 已执行），正在重试探测…'); probe(); return; }
      });
    }
  });

  /* 冒烟探针（只读）：版本、就绪态、探测函数、字典 */
  window.ZF_BT21 = { version: VER, state: state, probe: probe, repaint: paint, dict: dictAll, userTypes: userTypes };
})();
