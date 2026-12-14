/* 知返 · 批次一〇四（M9-F36 类型字典库侧落地 · SQL #36 配套）
   QA批次95 实测四重证据（任务 7718421100467588385 评论）：
     ① 三处渲染均未查字典表——区块类型 = app.js ZF_BLOCK_TYPES 常量 + mod-it21 前端常量
        + localStorage 本机自定义；关联类型 = app.js GROUP_OF 常量 + index.html 静态 option；
     ② 无显示名机制；③ 无停用/启用与 locked 保护；④ fn_backup_full manifest 不直带 schemaVersion。
   需求表 M9-F36 + TR-758 验收口径：三处渲染同源字典 / 显示名可改且不改存储值 /
     停用类型不出现在新建入口 / locked 系统类型禁删 / 备份 manifest 直带 schemaVersion
     （④由 SQL #36 §5 库侧落地：fn_backup_full 动态包装双键注入，前端零改动）。
   本模块做四件事（写路径全部走 SQL #36 的 fn_type_* RPC，零表直写）：
     ① 探测 + 字典装载：fn_type_keys(kind, p_include_disabled=true) 两类全量入缓存；
     ② 三处渲染同源接管：
        - #zfNewBlockType 新增区块类型下拉（钩序在 it21 paintTypeBar 之后，直接覆盖重建：
          option value=存储值、文本=显示名、停用不出现）；
        - #relationType 建立关联类型下拉（index.html 冻结静态 option，运行时按字典重建）；
        - it21「类型字典」按钮（window capture 拦截 data-it21-act="dict-open"）→ 服务端字典面板；
     ③ 服务端字典面板：显示名改名（fn_type_rename 只动 display、存储值原样）、
        停用/启用（fn_type_set_disabled）、删除（fn_type_delete；locked 行不渲染删除钮，
        「已被使用（N 处）」服务端拒绝原文 toast）、新增（fn_type_add）；区块/关联两类同面板管理；
     ④ 一次性迁移：localStorage it21.types 中未入云字典的本机自定义类型 → fn_type_add 逐条并库，
        置 zfmod.it21.migrated 标记并清空原键（防重复迁移；单条失败跳过不阻断）。
   降级（零扰民契约）：fn_type_keys PGRST202/404（SQL #36 未执行）→ ready=false，本模块零 DOM 改动，
     三处渲染保持 it21/静态现状；「类型字典」点击先重探，成功即开服务端面板（免刷新自动激活），
     未就绪则单次放行给 it21 本机面板；401/锁屏保持未知态，下一轮 render 再探。
   已知边界（交付披露）：GROUP_OF 是 app.js 闭包常量——字典新增关联类型进新建入口，
     但不落入关联枢纽分组（节点页关联区按 r.type 直渲不受影响）；显示名作用于三处字典消费点，
     节点页区块分区标题等数据直渲位置仍显示存储值。 */
(function () {
  var ZM = window.ZF_MOD; if (!ZM) return;
  var U = ZM.u || {};
  if (window.ZF_TD36) return;
  var VER = 'b104';
  var state = {
    ready: null,        /* null 未探测/未知（401 等） / true 就绪 / false 缺 SQL #36 */
    probing: false,
    dict: { block_kind: null, relation_type: null },
    migrated: false
  };
  var bypassIt21 = false;

  function q(s, r) { return (r || document).querySelector(s); }
  function esc(s) { return U.esc ? U.esc(s) : String(s == null ? '' : s); }
  function A() { return ZM.api; }
  function toast(m) { ZM.api.toast(m); }
  function kindLabel(kind) { return kind === 'block_kind' ? '区块类型' : '关联类型'; }

  /* RPC 不存在判定：PostgREST 返回 404 + body.code=PGRST202（sb.js 只把 code 放在 body 里） */
  function isMissingFn(e) {
    if (!e) return false;
    if (e.code === 'PGRST202' || e.status === 404) return true;
    var b = e.body || {};
    return !!(b.code === 'PGRST202' || b.error === 'PGRST202');
  }
  function isAuthErr(e) { return !!(e && (e.code === 'unauthenticated' || e.status === 401)); }
  function errText(e) {
    var b = (e && e.body) || {};
    var m = e && (e.userMessage || e.message || b.message || b.hint || b.details);
    m = String(m || '').trim();
    return m.length > 140 ? m.slice(0, 140) + '…' : (m || '未知原因');
  }

  /* ==================== 字典装载 ==================== */
  function fetchDict(kind) {
    return A().API.call('fn_type_keys', { p_kind: kind, p_include_disabled: true }).then(function (r) {
      state.dict[kind] = (r && Array.isArray(r.items)) ? r.items : [];
      return state.dict[kind];
    });
  }
  function items(kind) { return state.dict[kind] || []; }
  function activeItems(kind) {
    return items(kind).filter(function (it) { return it && !it.disabled; });
  }
  function dispOf(it) { return (it.display != null && it.display !== '') ? it.display : it.value; }

  function probe(force) {
    if (state.probing) return Promise.resolve(state.ready);
    if (state.ready === true && !force) return Promise.resolve(true);
    state.probing = true;
    return fetchDict('block_kind').then(function () {
      return fetchDict('relation_type');
    }).then(function () {
      state.probing = false;
      state.ready = true;
      migrateLocal();
      paint();
      return true;
    }).catch(function (e) {
      state.probing = false;
      if (isMissingFn(e)) {
        /* SQL #36 未执行：零 DOM 改动，三处渲染保持 it21/静态现状 */
        if (state.ready !== false) state.ready = false;
        return false;
      }
      /* 401 未登录/锁屏与其它错误：保持未知态，下一轮 render 再探 */
      if (!isAuthErr(e)) console.warn('[b104] probe error', e);
      return state.ready;
    });
  }

  /* ==================== 一次性迁移：本机自定义类型并入云字典 ==================== */
  function migrateLocal() {
    if (state.migrated) return;
    state.migrated = true;
    if (!U.localGet || !U.localSet) return;
    if (U.localGet('it21.migrated', false)) return;
    var local = U.localGet('it21.types', []);
    if (!Array.isArray(local) || !local.length) { U.localSet('it21.migrated', true); return; }
    var known = {};
    items('block_kind').forEach(function (it) { known[it.value] = true; });
    var todo = local.filter(function (t) { return typeof t === 'string' && t && !known[t]; });
    if (!todo.length) { U.localSet('it21.migrated', true); U.localSet('it21.types', []); return; }
    var chain = Promise.resolve();
    var moved = 0;
    todo.forEach(function (t) {
      chain = chain.then(function () {
        return A().API.call('fn_type_add', { p_kind: 'block_kind', p_value: t }).then(function () {
          moved++;
        }).catch(function () { /* 单条失败（重名等）跳过，不阻断其余 */ });
      });
    });
    chain.then(function () {
      U.localSet('it21.migrated', true);
      U.localSet('it21.types', []);
      if (moved) {
        toast('本机自定义类型已并入云端字典（' + moved + ' 个），多设备同步生效');
        fetchDict('block_kind').then(paint);
      }
    });
  }

  /* ==================== 三处渲染同源接管 ==================== */
  function optsHtml(list) {
    return list.map(function (it) {
      return '<option value="' + esc(it.value) + '">' + esc(dispOf(it)) + '</option>';
    }).join('');
  }
  /* ① 新增区块类型下拉（本模块 render/zf:node-open 钩序在 it21 之后，覆盖其重建结果） */
  function paintBlockType() {
    if (state.ready !== true) return;
    var sel = q('#zfNewBlockType'); if (!sel) return;
    var list = activeItems('block_kind'); if (!list.length) return;
    var cur = sel.value;
    sel.innerHTML = optsHtml(list);
    var vals = list.map(function (it) { return it.value; });
    sel.value = (vals.indexOf(cur) >= 0) ? cur : vals[0];
  }
  /* ③ 建立关联弹窗类型下拉（index.html 冻结静态 option，运行时重建；value=存储值 文本=显示名） */
  function paintRelationType() {
    if (state.ready !== true) return;
    var sel = q('#relationType'); if (!sel) return;
    var list = activeItems('relation_type'); if (!list.length) return;
    var cur = sel.value;
    sel.innerHTML = optsHtml(list);
    var vals = list.map(function (it) { return it.value; });
    if (cur && vals.indexOf(cur) >= 0) sel.value = cur;
  }
  function paint() { paintBlockType(); paintRelationType(); paintDictNote(); }

  /* ④ BUG-199：字典面板说明与现状对齐——index.html 冻结文案 + app.js zoDict() 的旧口径
     （「区块类型由前端字典管理…关联/对象类型由代码白名单固定…改脚本」）在服务端字典
     （SQL #36 / fn_type_keys / fn_type_add|rename|toggle|del）就绪后已不成立。
     只在 state.ready===true 时改写（缺 SQL 时保持 it21/静态现状，零扰民）。
     每个 b13Fix（renderAll/zoAfterPending）都会重跑 zoDict() 覆盖本段，故用
     「比对后改写 + 面板/导航子树 MutationObserver」保证最终态落在真实读数上。 */
  function paintDictNote() {
    if (state.ready !== true) return;
    var panel = q('[data-tab-panel-id="dictionary"]'); if (!panel) return;
    var bk = items('block_kind').length, rt = items('relation_type').length;
    var note = panel.querySelector('.dictionary-note');
    if (note) {
      var want = '<span>区块类型与关联类型都由服务端字典实时管理（fn_type_keys 读数：区块 ' + bk +
        ' 项 / 关联 ' + rt + ' 项）。上方字典面板可直接新增、改名、停用，保存后各入口下拉即时生效，' +
        '不需要改脚本或重载页面；下面只保留两项真实读数。</span>';
      if (note.dataset.zf104 !== '1' || note.innerHTML !== want) {
        note.innerHTML = want; note.dataset.zf104 = '1';
      }
    }
    var small = panel.querySelector('.section-title small');
    if (small && small.textContent !== '服务端字典 · 实时读数') small.textContent = '服务端字典 · 实时读数';
    var tab = q('[data-tab-group="data"][data-tab-target="dictionary"] span');
    if (tab && tab.textContent !== '类型字典与配置') tab.textContent = '类型字典与配置';
  }

  /* zoDict() 每次重绘都会把上面三处写回旧口径 → 监听这几块小区域，改写后立即对齐 */
  function watchNote() {
    if (!window.MutationObserver) return;
    var timer = null;
    function bump() {
      if (timer) return;
      timer = setTimeout(function () { timer = null; try { paintDictNote(); } catch (e) {} }, 80);
    }
    var panel = q('[data-tab-panel-id="dictionary"]');
    if (panel) new MutationObserver(bump).observe(panel, { childList: true, subtree: true, characterData: true });
    var menu = q('aside.data-menu');
    if (menu) new MutationObserver(bump).observe(menu, { childList: true, subtree: true, characterData: true });
  }

  /* ==================== 服务端字典面板 ==================== */
  function rowHtml(kind, it) {
    var name = dispOf(it);
    var nameHtml = '<span class="zf21-dname">' + esc(name) +
      (name !== it.value ? '<small class="zf104-stored">存储值：' + esc(it.value) + '</small>' : '') + '</span>';
    var badge = it.locked ? '<span class="zf104-dkind">内置</span>' : '<span class="zf104-dkind">自定义</span>';
    if (it.disabled) badge += '<span class="zf104-dkind off">已停用</span>';
    var btns = '<button type="button" class="zf21-bbtn" data-td36-act="rename" data-kind="' + esc(kind) +
      '" data-value="' + esc(it.value) + '" title="改显示名（存储值不变）">改名</button>' +
      '<button type="button" class="zf21-bbtn" data-td36-act="toggle" data-kind="' + esc(kind) +
      '" data-value="' + esc(it.value) + '" data-disabled="' + (it.disabled ? '1' : '') +
      '" title="' + (it.disabled ? '启用后新建入口恢复出现' : '停用后新建入口不再出现，已有内容不受影响') + '">' +
      (it.disabled ? '启用' : '停用') + '</button>';
    if (!it.locked) {
      btns += '<button type="button" class="zf21-bbtn danger" data-td36-act="del" data-kind="' + esc(kind) +
        '" data-value="' + esc(it.value) + '">删除</button>';
    } else {
      btns += '<span class="zf104-dkind" title="系统内置类型（locked）不可删除；如不想在新建入口出现可停用">禁删</span>';
    }
    return '<div class="zf21-drow">' + nameHtml + badge + '<span class="zf104-acts">' + btns + '</span></div>';
  }
  function sectionHtml(kind) {
    var rows = items(kind).map(function (it) { return rowHtml(kind, it); }).join('');
    return '<h3 class="zf104-dh">' + kindLabel(kind) + '</h3>' +
      '<div class="zf21-dlist">' + (rows || '<div class="zfmod-empty">（空）</div>') + '</div>' +
      '<div class="zf21-dadd"><input id="zf104Add-' + esc(kind) + '" type="text" maxlength="20" placeholder="新' +
      kindLabel(kind) + '名（1–20 字）">' +
      '<button type="button" class="zfmod-btn primary" data-td36-act="add" data-kind="' + esc(kind) + '">新增</button></div>';
  }
  function openDictModal() {
    var body =
      '<p class="zfmod-note">字典存于服务端（SQL #36），多设备同步。显示名可改、存储值不变；' +
      '停用的类型不再出现在新建入口，已有内容不受影响；系统内置类型（locked）不可删除，可停用。</p>' +
      sectionHtml('block_kind') + sectionHtml('relation_type');
    U.openModal('zf104DictModal', '类型字典', body);
  }
  function refreshPanel() {
    return Promise.all([fetchDict('block_kind'), fetchDict('relation_type')]).then(function () {
      paint();
      if (U.isOpen && U.isOpen('zf104DictModal')) openDictModal();
    });
  }

  /* ==================== 面板动作 ==================== */
  function actAdd(kind) {
    var inp = q('#zf104Add-' + kind); if (!inp) return;
    var v = String(inp.value || '').trim();
    if (!v || v.length > 20) { toast('类型名须 1–20 字'); return; }
    A().API.call('fn_type_add', { p_kind: kind, p_value: v }).then(function () {
      toast('已新增' + kindLabel(kind) + '「' + v + '」，新建入口即可选用');
      refreshPanel();
    }).catch(function (e) {
      toast('新增未完成：' + errText(e));
    });
  }
  function actRename(kind, value) {
    var it = null;
    items(kind).forEach(function (x) { if (x.value === value) it = x; });
    var cur = it ? dispOf(it) : value;
    var body = '<p class="zfmod-note">只改显示名，存储值「' + esc(value) + '」不变；新建入口与字典各处同步换名。</p>' +
      '<div class="zf21-dadd"><input id="zf104Rename" type="text" maxlength="20" value="' + esc(cur) + '">' +
      '<button type="button" class="zfmod-btn primary" data-td36-act="rename-go" data-kind="' + esc(kind) +
      '" data-value="' + esc(value) + '">保存</button></div>';
    U.openModal('zf104RenameModal', '改显示名：' + value, body);
    var inp = q('#zf104Rename');
    if (inp) { inp.focus(); inp.select(); }
  }
  function actRenameGo(kind, value) {
    var inp = q('#zf104Rename'); if (!inp) return;
    var v = String(inp.value || '').trim();
    if (!v || v.length > 20) { toast('显示名须 1–20 字'); return; }
    A().API.call('fn_type_rename', { p_kind: kind, p_value: value, p_display: v }).then(function () {
      U.close('zf104RenameModal');
      toast('显示名已改为「' + v + '」（存储值不变）');
      refreshPanel();
    }).catch(function (e) {
      toast('改名未完成：' + errText(e));
    });
  }
  function actToggle(kind, value, disabledAttr) {
    var to = disabledAttr !== '1';
    A().API.call('fn_type_set_disabled', { p_kind: kind, p_value: value, p_disabled: to }).then(function () {
      toast(to ? ('已停用「' + value + '」，新建入口不再出现') : ('已启用「' + value + '」'));
      refreshPanel();
    }).catch(function (e) {
      toast('操作未完成：' + errText(e));
    });
  }
  function actDel(kind, value) {
    var body = '<p class="zfmod-note">删除后新建入口不再出现「' + esc(value) + '」。' +
      '已有该类型内容不受影响；若仍被使用，服务端会拒绝并给出使用数。</p>' +
      '<div><button type="button" class="zfmod-btn primary" data-td36-act="del-go" data-kind="' + esc(kind) +
      '" data-value="' + esc(value) + '">确认删除</button></div>';
    U.openModal('zf104DelModal', '删除' + kindLabel(kind) + '：' + value, body);
  }
  function actDelGo(kind, value) {
    A().API.call('fn_type_delete', { p_kind: kind, p_value: value }).then(function () {
      U.close('zf104DelModal');
      toast('已删除「' + value + '」');
      refreshPanel();
    }).catch(function (e) {
      U.close('zf104DelModal');
      toast('删除未完成：' + errText(e));   /* locked / 已被使用（N 处）等服务端原文呈现 */
    });
  }

  ZM.define('b104', {
    init: function () {
      U = ZM.u;
      U.style('zf104Css',
        '.zf104-dh{margin:14px 0 6px;font-size:13px;font-weight:600;color:var(--text)}' +
        '.zf104-dkind{font-size:10px;color:var(--text-3,#6b7280)}' +
        '.zf104-dkind.off{color:#b45309}' +
        '.zf104-acts{margin-left:auto;display:flex;gap:6px;align-items:center;flex-wrap:wrap}' +
        '.zf104-acts .zf21-bbtn{margin-left:0}' +
        '.zf104-stored{display:block;font-size:10px;color:var(--text-3,#6b7280);font-weight:400}');
      /* ② 面板接管：window capture 先于 it21 的 document capture onAct（mod-core 行130-139） */
      window.addEventListener('click', function (e) {
        try {
          if (bypassIt21) return;
          var t = e.target && e.target.closest ? e.target.closest('[data-it21-act="dict-open"]') : null;
          if (!t) return;
          e.stopPropagation(); e.preventDefault();
          if (state.ready === true) { openDictModal(); return; }
          /* 未就绪/未知：先重探，成功即开服务端面板（免刷新自动激活），未就绪则单次放行给 it21 本机面板 */
          probe(true).then(function (ok) {
            if (ok === true) { openDictModal(); return; }
            bypassIt21 = true;
            try { t.click(); } finally { setTimeout(function () { bypassIt21 = false; }, 100); }
          });
        } catch (err) { console.error('[b104] dict-open 拦截失败', err); }
      }, true);
      /* ② 下拉同源：render/zf:node-open 钩序在 it21 之后（注册表顺序保证），直接覆盖重建 */
      ZM.on('render', function () {
        if (state.ready === true) paint();
        else if (state.ready === null) probe();   /* 锁屏解锁后自愈 */
      });
      document.addEventListener('zf:node-open', function () {
        if (state.ready === true) paint();
      });
      /* ③ 建立关联弹窗打开时重建类型下拉（冻结静态 option 的运行时接管） */
      var rm = q('#relationModal');
      if (rm && window.MutationObserver) {
        new MutationObserver(function () {
          if (!rm.hidden && state.ready === true) paintRelationType();
        }).observe(rm, { attributes: true, attributeFilter: ['hidden'] });
      }
      U.onAct('td36', function (act, el) {
        if (act === 'add') return actAdd(el.getAttribute('data-kind'));
        if (act === 'rename') return actRename(el.getAttribute('data-kind'), el.getAttribute('data-value'));
        if (act === 'rename-go') return actRenameGo(el.getAttribute('data-kind'), el.getAttribute('data-value'));
        if (act === 'toggle') return actToggle(el.getAttribute('data-kind'), el.getAttribute('data-value'), el.getAttribute('data-disabled'));
        if (act === 'del') return actDel(el.getAttribute('data-kind'), el.getAttribute('data-value'));
        if (act === 'del-go') return actDelGo(el.getAttribute('data-kind'), el.getAttribute('data-value'));
      });
      watchNote();   /* BUG-199：字典面板说明随 zoDict() 重绘自动对齐真实读数 */
      probe();   /* 异步探测 SQL #36 就绪态；未就绪零 DOM 改动 */
    }
  });

  /* 冒烟探针（只读）：版本、就绪态、探测函数、字典、重绘 */
  window.ZF_TD36 = { version: VER, state: state, probe: probe, dict: items, repaint: paint,
    note: paintDictNote, openDict: openDictModal };
})();
