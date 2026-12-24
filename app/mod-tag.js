/* 知返 · 批次八十（b80）：标签库管理接线（前端接线层，数据层 RPC 已就绪）
   验收对齐：
   M3-F20 标签改名 / 合并 / 删除三件事在管理界面可用——改名后旧名引用同步、
           合并后计数正确、删除仅解绑不删节点（fn_tag_rename / fn_tag_merge / fn_tag_delete）
   M3-F22 接 fn_tag_list 的 usageCount / zeroUse——计数展示 + 0 使用筛选 +
           批量解绑（逐条 fn_tag_delete）与一键清理（fn_tag_purge_unused）
   一句定义走 fn_tag_upsert（可选，缺省不写）。
   纪律：新代码只进本文件；app.js 只加一行模块注册；index.html 冻结不动；
   零表直写（读写全部走 RPC）；标签列表是唯一事实源，写后重取再画。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-tag] 加载器未就绪，批次八十放弃初始化'); return; }

  var state = {
    ready: null,        /* null=未知；false=接口未就绪（数据层 SQL 未执行）；true=就绪 */
    loading: false,
    list: [],           /* 最近一次 fn_tag_list 的结果（唯一事实源） */
    total: 0,
    zeroUse: 0,
    filter: { q: '', zeroOnly: false },
    picked: {},         /* 勾选待批量解绑的标签名 */
    confirm: null,      /* 当前待确认操作：{kind:'rename'|'merge'|'delete'|'bulk'|'purge', name, names} */
    bound: false
  };

  function A() { return ZM.api || {}; }
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(m) { var a = A(); if (a.toast) a.toast(m); }
  function errText(e) { return String((e && (e.message || e.hint || e.details)) || e || '未知错误').slice(0, 200); }
  function isMissingFn(e) { return !!(e && (e.code === 'PGRST202' || e.status === 404)); }
  function closest(t, sel) { return (t && t.closest) ? t.closest(sel) : null; }
  function debounce(fn, ms) {
    var t = null;
    return function () {
      var a = arguments, s = this;
      if (t) clearTimeout(t);
      t = setTimeout(function () { fn.apply(s, a); }, ms || 150);
    };
  }

  /* ---------- 数据：fn_tag_list 是标签库的唯一事实源 ---------- */
  function pickItems(r) {
    if (!r) return [];
    if (Array.isArray(r)) return r;
    var c = r.items || r.tags || r.rows || r.list || r.data || r.result;
    if (Array.isArray(c)) return c;
    if (c && typeof c === 'object') {
      var ks = Object.keys(c);
      for (var i = 0; i < ks.length; i++) if (Array.isArray(c[ks[i]])) return c[ks[i]];
    }
    return [];
  }
  function nameOf(t) { return String((t && (t.name || t.tag || t.tag_name || t.value || t.label)) || '').trim(); }
  function defOf(t) { return String((t && (t.definition || t.def || t.description || t.desc || t.note)) || ''); }
  /* 已合并的旧标签：mergedInto 指向规范标签，canonicalName 是它的名字 */
  function mergedOf(t) { return !!(t && t.mergedInto); }
  function canonicalOf(t) { return String((t && (t.canonicalName || t.canonical_name)) || ''); }
  /* 写路径 RPC（fn_tag_rename / fn_tag_merge / fn_tag_delete）的标签入参是 uuid，不是名字 */
  function idOf(t) { return String((t && t.id) || '').trim(); }
  function countOf(t) {
    var keys = ['usageCount', 'usage_count', 'usedCount', 'used_count', 'count', 'node_count'];
    for (var i = 0; i < keys.length; i++) {
      if (t && t[keys[i]] !== undefined && t[keys[i]] !== null) {
        var n = Number(t[keys[i]]);
        return isNaN(n) ? 0 : n;
      }
    }
    return 0;
  }
  function findTag(name) {
    for (var i = 0; i < state.list.length; i++) if (nameOf(state.list[i]) === name) return state.list[i];
    return null;
  }
  function pickedNames() { return Object.keys(state.picked); }

  function load() {
    state.loading = true;
    paint();
    return A().API.call('fn_tag_list', {}).then(function (r) {
      state.ready = true;
      state.loading = false;
      var items = pickItems(r);
      state.list = items.filter(function (t) { return t && nameOf(t); });
      state.total = (r && typeof r.total === 'number') ? r.total : state.list.length;
      var derived = state.list.filter(function (t) { return countOf(t) === 0; }).length;
      state.zeroUse = (r && typeof r.zeroUse === 'number') ? r.zeroUse : derived;
      paint();
      return state.list;
    }).catch(function (e) {
      state.loading = false;
      if (isMissingFn(e)) state.ready = false;
      paint();
      throw e;
    });
  }


  /* ---------- 渲染 ---------- */
  function metaText() {
    var p = pickedNames().length;
    return '共 ' + state.total + ' 个标签 · ' + state.zeroUse + ' 个 0 使用'
      + (p ? ' · 已选 ' + p + ' 个' : '')
      + (state.filter.zeroOnly ? ' · 只看 0 使用' : '')
      + (state.filter.q ? ' · 搜索「' + state.filter.q + '」' : '');
  }
  function matchFilter(t) {
    if (!t) return false;
    var f = state.filter;
    if (f.zeroOnly && countOf(t) !== 0) return false;
    var k = String(f.q || '').trim().toLowerCase();
    if (!k) return true;
    return nameOf(t).toLowerCase().indexOf(k) >= 0 || defOf(t).toLowerCase().indexOf(k) >= 0
      || canonicalOf(t).toLowerCase().indexOf(k) >= 0;
  }
  function visible() {
    var out = [];
    for (var i = 0; i < state.list.length; i++) if (matchFilter(state.list[i])) out.push(state.list[i]);
    return out;
  }
  function rowHtml(t) {
    var n = nameOf(t), c = countOf(t), d = defOf(t), mg = mergedOf(t);
    var canon = canonicalOf(t);
    return '<div class="zf80-row" data-zf80-name="' + esc(n) + '">'
      + '<div class="zf80-rowmain">'
      + '<label class="zf80-pick"><input type="checkbox" data-tag-act="pick" data-name="' + esc(n) + '"' + (state.picked[n] ? ' checked' : '') + ' /><strong>' + esc(n) + '</strong></label>'
      + '<span class="zf80-count' + (c === 0 ? ' zf80-zero' : '') + '">被 ' + c + ' 个节点使用' + (c === 0 ? '（0 使用）' : '') + '</span>'
      + (mg ? '<span class="zf80-merged">已合并到「' + esc(canon || '（未知）') + '」</span>' : '')
      + '</div>'
      + '<div class="zf80-defrow"><input type="text" class="zf80-def" data-tag-act="def" data-name="' + esc(n) + '" value="' + esc(d) + '" placeholder="一句话定义（可选）"' + (mg ? ' disabled' : '') + ' />'
      + (mg ? '' : '<button type="button" class="btn btn-sm" data-tag-act="save-def" data-name="' + esc(n) + '">保存定义</button>') + '</div>'
      + '<div class="zf80-ops">'
      + (mg ? '' : '<button type="button" class="btn btn-sm" data-tag-act="rename" data-name="' + esc(n) + '">改名</button>'
      + '<button type="button" class="btn btn-sm" data-tag-act="merge" data-name="' + esc(n) + '">合并到…</button>')
      + '<button type="button" class="btn btn-sm zf80-danger" data-tag-act="delete" data-name="' + esc(n) + '">删除（仅解绑）</button>'
      + '</div></div>';
  }
  function panel() { return q('#zf80Panel'); }

  function paint() {
    var host = panel();
    if (!host) return;
    if (state.ready === false) {
      host.innerHTML = '<div class="zf80-empty">标签库接口未就绪（数据层 SQL 未执行）：改名 / 合并 / 删除 / 计数暂不可用</div>';
      return;
    }
    if (state.loading && !state.list.length) {
      host.innerHTML = '<p class="zf80-meta">标签库加载中…</p>';
      return;
    }
    var rows = visible();
    var h = (state.confirm ? confirmHtml(state.confirm) : '')
      + '<div class="zf80-bar">'
      + '<input class="zf80-search" type="search" data-tag-act="search" placeholder="搜索标签名或定义" value="' + esc(state.filter.q) + '" />'
      + '<label class="zf80-check"><input type="checkbox" data-tag-act="zero-only"' + (state.filter.zeroOnly ? ' checked' : '') + ' /> 只看 0 使用标签</label>'
      + '</div>'
      + '<p class="zf80-meta" id="zf80Meta">' + metaText() + '</p>';
    /* 全部行都进 DOM，筛选只切显隐——搜索时不必整块重画，输入焦点不丢 */
    h += '<div class="zf80-list" id="zf80List">' + state.list.map(rowHtml).join('') + '</div>';
    h += '<div class="zf80-empty" id="zf80Empty" hidden>'
      + (state.filter.zeroOnly ? '没有 0 使用的标签' : (state.list.length ? '没有匹配的标签' : '标签库为空')) + '</div>';
    h += '<div class="zf80-foot">'
      + '<button type="button" class="btn btn-sm" data-tag-act="unbind">批量解绑所选</button>'
      + '<button type="button" class="btn btn-sm" data-tag-act="purge">一键清理全部 0 使用标签</button>'
      + '</div>';
    host.innerHTML = h;
    applyFilter();
  }

  /* 筛选只切行的显隐，不整块重画——保住搜索框焦点与光标 */
  function applyFilter() {
    var list = q('#zf80List');
    if (!list) { paint(); return; }
    var shown = 0;
    qa('.zf80-row', list).forEach(function (row) {
      var t = findTag(row.getAttribute('data-zf80-name') || '');
      var ok = matchFilter(t);
      row.hidden = !ok;
      if (ok) shown++;
    });
    var meta = q('#zf80Meta');
    if (meta) meta.textContent = metaText();
    var empty = q('#zf80Empty');
    if (empty) {
      empty.hidden = shown > 0;
      empty.textContent = state.filter.zeroOnly ? '没有 0 使用的标签' : (state.list.length ? '没有匹配的标签' : '标签库为空');
    }
  }

  /* ---------- 入口：抽屉 + 侧栏 + 冻结弹窗里的按钮 ---------- */
  function openLib() {
    var u = ZM.u || {};
    if (!u.openModal) { toast('弹窗组件未就绪'); return; }
    u.openModal('zf80Drawer', '标签库 · 改名 / 合并 / 删除 / 计数',
      '<div class="zf80-panel" id="zf80Panel"><p class="zf80-meta">标签库加载中…</p></div>');
    paint();
    load().catch(function (e) {
      if (isMissingFn(e)) toast('标签库接口未就绪（数据层 SQL 未执行）');
      else toast('标签库加载失败：' + errText(e));
    });
  }
  function ensureNav() {
    if (q('#zf80NavItem')) return;
    var groups = qa('.nav-group');
    var target = null;
    for (var i = 0; i < groups.length; i++) if (groups[i].querySelector('[data-route="recycle"]')) target = groups[i];
    if (!target) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nav-item';
    btn.id = 'zf80NavItem';
    btn.setAttribute('data-tag-act', 'open-lib');
    btn.setAttribute('title', '标签库：改名 / 合并 / 删除 / 使用计数');
    btn.innerHTML = '<svg><use href="#i-tag"/></svg><span>标签库</span>';
    var rec = target.querySelector('[data-route="recycle"]');
    if (rec && rec.parentNode) rec.parentNode.insertBefore(btn, rec);   /* 保持在「回收站」之前，末项仍是回收站 */
    else target.appendChild(btn);
  }
  function ensureModalEntry() {
    var body = q('#tagModal .modal-body');
    if (!body || q('#zf80ModalEntry', body)) return;
    var wrap = document.createElement('div');
    wrap.id = 'zf80ModalEntry';
    wrap.className = 'zf80-modal-entry';
    wrap.innerHTML = '<button type="button" class="btn btn-sm" data-tag-act="open-lib" title="打开标签库：改名 / 合并 / 删除，以及筛出 0 使用的标签">打开标签库</button>'
      + '<p class="zf80-hint">上方「保存」只改当前节点的标签；标签库里的改名 / 合并 / 删除立即生效。</p>';
    body.appendChild(wrap);
  }

  /* ---------- 写后回读：重取列表 + 重算节点数据 ---------- */
  function syncNodeTagInput() {
    var a = A();
    var cur = a.current || {};
    var n = a.nodeById ? a.nodeById(cur.nodeId) : null;
    var ta = q('#tagInput');
    if (!ta || !n) return;
    var next = (n.tags || []).join('\n');
    if (ta.value !== next) ta.value = next;
    var hint = q('#tagHint');
    if (hint) {
      hint.textContent = '当前节点：' + ((n.number ? n.number + ' ' : '') + (n.title || ''))
        + '｜已有 ' + (n.tags || []).length + ' 个标签';
    }
  }
  function afterWrite() {
    return load().then(function () {
      var a = A();
      return (a.refresh ? a.refresh() : null);
    }).then(function () { syncNodeTagInput(); }).catch(function (e) {
      console.error('[mod-tag] 写后回读失败', e);
    });
  }


  /* ---------- 待确认操作卡（放在抽屉内，不叠第二层浮层） ---------- */
  function confirmHtml(c) {
    var k = c && c.kind;
    var h = '';
    if (k === 'rename') {
      h = '<div class="zf80-confirm" id="zf80Confirm">'
        + '<p class="zf80-ctitle">把标签「' + esc(c.name) + '」改名为</p>'
        + '<input class="zf80-cinput" id="zf80RenameInput" type="text" value="' + esc(c.name) + '" placeholder="新的标签名" />'
        + '<p class="zf80-hint">改名后，所有节点上引用的旧标签名会同步为新名（服务端 fn_tag_rename 处理）。</p>'
        + '<div class="zf80-cops">'
        + '<button type="button" class="btn btn-sm" data-tag-act="confirm-ok">确认改名</button>'
        + '<button type="button" class="btn btn-sm" data-tag-act="cancel">取消</button>'
        + '</div></div>';
    } else if (k === 'merge') {
      var opts = [];
      for (var i = 0; i < state.list.length; i++) {
        var n = nameOf(state.list[i]);
        if (n && n !== c.name) opts.push('<option value="' + esc(n) + '">' + esc(n) + '（' + countOf(state.list[i]) + '）</option>');
      }
      h = '<div class="zf80-confirm" id="zf80Confirm">'
        + '<p class="zf80-ctitle">把标签「' + esc(c.name) + '」合并到</p>'
        + (opts.length
            ? '<select class="zf80-cinput" id="zf80MergeSel">' + opts.join('') + '</select>'
            : '<p class="zf80-hint">没有可合并的目标标签——合并至少需要两个标签。</p>')
        + '<p class="zf80-hint">合并后目标标签的使用计数 = 两边之和，「' + esc(c.name) + '」不再单独出现；节点本身保留。</p>'
        + '<div class="zf80-cops">'
        + '<button type="button" class="btn btn-sm" data-tag-act="confirm-ok"' + (opts.length ? '' : ' disabled') + '>确认合并</button>'
        + '<button type="button" class="btn btn-sm" data-tag-act="cancel">取消</button>'
        + '</div></div>';
    } else if (k === 'delete') {
      h = '<div class="zf80-confirm zf80-warn" id="zf80Confirm">'
        + '<p class="zf80-ctitle">删除标签「' + esc(c.name) + '」</p>'
        + '<p class="zf80-hint">只解绑标签，不删除任何节点。当前被 ' + countOf(findTag(c.name)) + ' 个节点使用，删除后这些引用一并移除。</p>'
        + '<div class="zf80-cops">'
        + '<button type="button" class="btn btn-sm zf80-danger" data-tag-act="confirm-ok">确认删除（仅解绑）</button>'
        + '<button type="button" class="btn btn-sm" data-tag-act="cancel">取消</button>'
        + '</div></div>';
    } else if (k === 'bulk') {
      h = '<div class="zf80-confirm zf80-warn" id="zf80Confirm">'
        + '<p class="zf80-ctitle">批量解绑 ' + (c.names || []).length + ' 个标签</p>'
        + '<p class="zf80-hint">' + (c.names || []).map(esc).join('、') + '：只解除标签绑定，节点保留。</p>'
        + '<div class="zf80-cops">'
        + '<button type="button" class="btn btn-sm zf80-danger" data-tag-act="confirm-ok">确认解绑</button>'
        + '<button type="button" class="btn btn-sm" data-tag-act="cancel">取消</button>'
        + '</div></div>';
    } else if (k === 'purge') {
      h = '<div class="zf80-confirm zf80-warn" id="zf80Confirm">'
        + '<p class="zf80-ctitle">清理全部 0 使用标签</p>'
        + '<p class="zf80-hint">将删除 ' + state.zeroUse + ' 个 0 使用标签；节点与它们的标签绑定不变。</p>'
        + '<div class="zf80-cops">'
        + '<button type="button" class="btn btn-sm zf80-danger" data-tag-act="confirm-ok">确认清理</button>'
        + '<button type="button" class="btn btn-sm" data-tag-act="cancel">取消</button>'
        + '</div></div>';
    }
    return h;
  }

  /* ---------- 写操作：全部走 RPC，浏览器侧不直写任何表 ---------- */
  function callFn(name, args) {
    var a = A();
    if (!a.API || !a.API.call) return Promise.reject(new Error('数据接口未就绪'));
    return a.API.call(name, args || {});
  }
  function writeFail(e, what) {
    if (e && e.code === 'unauthenticated') { toast('尚未登录，无法' + what + '标签'); return; }
    if (isMissingFn(e)) {
      state.ready = false;
      paint();
      toast(what + '未就绪（数据层 SQL 未执行）：' + String((e && (e.hint || e.message)) || '').slice(0, 80));
      return;
    }
    toast(what + '失败：' + errText(e));
  }
  function rowEl(name) {
    var rows = qa('.zf80-row');
    for (var i = 0; i < rows.length; i++) {
      if ((rows[i].getAttribute('data-zf80-name') || '') === name) return rows[i];
    }
    return null;
  }
  /* 聚焦待确认卡里的输入框。
     复测修正（批次八十）：原先只有 40ms 定时器做 focus()+select() 全选，用户若在定时器触发前
     就开始敲字，全选会把刚敲进去的字符吞掉（改名 B80冒烟丁 变成 80冒烟丁）。
     现在改为：paint 后同步聚焦并全选原值；定时器只补焦点，且值已被用户改动时不再全选，
     只把光标移到末尾，不覆盖用户已输入的内容。 */
  function focusInput(sel) {
    var i = q(sel);
    if (!i) return;
    try { i.focus(); if (i.select) i.select(); } catch (e) {}
  }
  function focusSoon(sel, initial) {
    setTimeout(function () {
      var i = q(sel);
      if (!i) return;
      try {
        var cur = String(i.value || '');
        if (cur !== String(initial == null ? '' : initial)) {
          i.focus();
          if (i.setSelectionRange) { var n = cur.length; i.setSelectionRange(n, n); }
          return;
        }
        i.focus();
        if (i.select) i.select();
      } catch (e) {}
    }, 40);
  }

  function startRename(name) {
    state.confirm = { kind: 'rename', name: name };
    paint();
    focusInput('#zf80RenameInput');
    focusSoon('#zf80RenameInput', name);
  }
  function startMerge(name) { state.confirm = { kind: 'merge', name: name }; paint(); }
  function startDelete(name) { state.confirm = { kind: 'delete', name: name }; paint(); }
  function startBulk() {
    var names = pickedNames();
    if (!names.length) { toast('请先勾选要解绑的标签'); return; }
    state.confirm = { kind: 'bulk', names: names };
    paint();
  }
  function startPurge() {
    if (!state.zeroUse) { toast('当前没有 0 使用的标签'); return; }
    state.confirm = { kind: 'purge' };
    paint();
  }

  function doConfirm() {
    var c = state.confirm;
    if (!c) return;
    if (c.kind === 'rename') {
      var i = q('#zf80RenameInput');
      var neu = i ? String(i.value || '').trim() : '';
      if (!neu) { toast('新标签名不能为空'); return; }
      if (neu === c.name) { toast('新标签名与原名相同'); return; }
      if (findTag(neu)) { toast('标签「' + neu + '」已存在，请换个名字'); return; }
      var ri = findTag(c.name);
      if (!ri || !idOf(ri)) { toast('该标签已不存在，请刷新标签库后重试'); return; }
      state.confirm = null; paint();
      callFn('fn_tag_rename', { p_tag: idOf(ri), p_name: neu })
        .then(function () { toast('已改名：' + c.name + ' → ' + neu); return afterWrite(); })
        .catch(function (e) { writeFail(e, '改名'); });
      return;
    }
    if (c.kind === 'merge') {
      var s = q('#zf80MergeSel');
      var to = s ? String(s.value || '').trim() : '';
      if (!to) { toast('请选择合并目标标签'); return; }
      if (to === c.name) { toast('合并目标不能是自己'); return; }
      var ms = findTag(c.name), mt = findTag(to);
      if (!ms || !mt || !idOf(ms) || !idOf(mt)) { toast('标签已不存在，请刷新标签库后重试'); return; }
      state.confirm = null; paint();
      callFn('fn_tag_merge', { p_from: idOf(ms), p_to: idOf(mt) })
        .then(function () { toast('已合并：' + c.name + ' → ' + to); return afterWrite(); })
        .catch(function (e) { writeFail(e, '合并'); });
      return;
    }
    if (c.kind === 'delete') {
      var di = findTag(c.name);
      if (!di || !idOf(di)) { toast('该标签已不存在，请刷新标签库后重试'); return; }
      state.confirm = null; paint();
      callFn('fn_tag_delete', { p_tag: idOf(di) })
        .then(function () { toast('已删除标签「' + c.name + '」（仅解绑，节点保留）'); return afterWrite(); })
        .catch(function (e) { writeFail(e, '删除'); });
      return;
    }
    if (c.kind === 'bulk') {
      var names = (c.names || []).slice();
      state.confirm = null; paint();
      var ok = 0, bad = [];
      var chain = Promise.resolve();
      names.forEach(function (n) {
        chain = chain.then(function () {
          var bit = findTag(n);
          if (!bit || !idOf(bit)) { bad.push(n + '（标签已不存在）'); return null; }
          return callFn('fn_tag_delete', { p_tag: idOf(bit) })
            .then(function () { ok++; })
            .catch(function (e) { bad.push(n + (isMissingFn(e) ? '（接口未就绪）' : '（' + errText(e) + '）')); });
        });
      });
      chain.then(function () {
        state.picked = {};
        toast('批量解绑完成：成功 ' + ok + ' 个' + (bad.length ? '，失败 ' + bad.length + ' 个：' + bad.join('、') : ''));
        return afterWrite();
      });
      return;
    }
    if (c.kind === 'purge') {
      state.confirm = null; paint();
      callFn('fn_tag_purge_unused', {})
        .then(function () { toast('已清理 0 使用标签'); return afterWrite(); })
        .catch(function (e) { writeFail(e, '清理'); });
    }
  }

  function saveDef(name) {
    var row = rowEl(name);
    var inp = row ? q('[data-tag-act="def"]', row) : null;
    if (!inp) { toast('未找到该标签的定义输入框'); return; }
    var val = String(inp.value || '').trim();
    callFn('fn_tag_upsert', { p_name: name, p_definition: val })
      .then(function () { toast(val ? '已保存「' + name + '」的定义' : '已清空「' + name + '」的定义'); return afterWrite(); })
      .catch(function (e) { writeFail(e, '保存定义'); });
  }

  /* ---------- 事件接线 ---------- */
  function onAct(act, el, e) {
    var name = el.getAttribute('data-name') || '';
    if (act === 'open-lib') {
      if (e) { e.preventDefault(); e.stopPropagation(); }
      openLib();
      return;
    }
    if (act === 'rename') { startRename(name); return; }
    if (act === 'merge') { startMerge(name); return; }
    if (act === 'delete') { startDelete(name); return; }
    if (act === 'save-def') { saveDef(name); return; }
    if (act === 'unbind') { startBulk(); return; }
    if (act === 'purge') { startPurge(); return; }
    if (act === 'confirm-ok') { doConfirm(); return; }
    if (act === 'cancel') { state.confirm = null; paint(); return; }
  }
  function onChange(e) {
    var el = e && e.target;
    if (!el || !el.getAttribute) return;
    var act = el.getAttribute('data-tag-act');
    if (act === 'zero-only') {
      state.filter.zeroOnly = !!el.checked;
      applyFilter();
      return;
    }
    if (act === 'pick') {
      var n = el.getAttribute('data-name') || '';
      if (el.checked) state.picked[n] = true; else delete state.picked[n];
      var meta = q('#zf80Meta');
      if (meta) meta.textContent = metaText();
    }
  }
  var onSearch = debounce(function (v) { state.filter.q = v; applyFilter(); }, 180);
  function onInput(e) {
    var el = e && e.target;
    if (!el || !el.getAttribute) return;
    if (el.getAttribute('data-tag-act') === 'search') onSearch(String(el.value || ''));
  }

  /* ---------- 样式：移动端优先，触控目标 ≥44px ---------- */
  function ensureStyle() {
    var u = ZM.u || {};
    if (!u.style) return;
    u.style('zf80-style',
      'body .zf80-panel{display:flex;flex-direction:column;gap:10px}'
      + 'body .zf80-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center}'
      + 'body .zf80-search{flex:1 1 160px;min-height:44px;padding:8px 10px;border:1px solid var(--line,#e5e7eb);border-radius:8px;font-size:13px;background:var(--surface,#fff);color:var(--text,#111827)}'
      + 'body .zf80-check{display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--text-3,#6b7280);min-height:44px}'
      + 'body .zf80-meta{margin:0;font-size:12px;color:var(--text-3,#6b7280)}'
      + 'body .zf80-list{display:flex;flex-direction:column;gap:8px}'
      + 'body .zf80-row{border:1px solid var(--line,#e5e7eb);border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:8px;background:var(--surface,#fff)}'
      + 'body .zf80-row[hidden]{display:none}'
      + 'body .zf80-rowmain{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between}'
      + 'body .zf80-pick{display:flex;align-items:center;gap:8px;font-size:13.5px;font-weight:600;min-height:32px}'
      + 'body .zf80-count{font-size:12px;color:var(--text-3,#6b7280);white-space:nowrap}'
      + 'body .zf80-count.zf80-zero{color:#b45309}'
      + 'body .zf80-merged{font-size:11.5px;color:#6b7280;background:#f1f5f9;border-radius:6px;padding:2px 6px;white-space:nowrap}'
      + 'body .zf80-defrow{display:flex;gap:8px;align-items:center}'
      + 'body .zf80-def{flex:1 1 auto;min-height:36px;padding:6px 8px;border:1px solid var(--line,#e5e7eb);border-radius:8px;font-size:12.5px;background:var(--surface,#fff);color:var(--text,#111827)}'
      + 'body .zf80-ops{display:flex;flex-wrap:wrap;gap:6px}'
      + 'body .zf80-ops .btn{min-height:38px}'
      + 'body .zf80-foot{display:flex;flex-wrap:wrap;gap:8px;padding-top:4px}'
      + 'body .zf80-foot .btn{min-height:44px}'
      + 'body .zf80-danger{color:#b91c1c;border-color:#f3c7c7;background:#fff7f7}'
      + 'body .zf80-empty{border:1px dashed var(--line,#e5e7eb);border-radius:10px;padding:16px;text-align:center;font-size:12.5px;color:var(--text-3,#6b7280)}'
      + 'body .zf80-empty[hidden]{display:none}'
      + 'body .zf80-confirm{border:1px solid var(--line,#e5e7eb);border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:8px;background:#f8fafc}'
      + 'body .zf80-confirm.zf80-warn{background:#fff7f7;border-color:#f3c7c7}'
      + 'body .zf80-ctitle{margin:0;font-size:13.5px;font-weight:600;color:var(--text,#111827)}'
      + 'body .zf80-cinput{width:100%;min-height:44px;padding:8px 10px;border:1px solid var(--line,#e5e7eb);border-radius:8px;font-size:13px;background:var(--surface,#fff);color:var(--text,#111827)}'
      + 'body .zf80-cops{display:flex;gap:8px;flex-wrap:wrap}'
      + 'body .zf80-cops .btn{min-height:44px}'
      + 'body .zf80-hint{margin:0;font-size:11.5px;color:var(--text-3,#6b7280);line-height:1.6}'
      + 'body .zf80-modal-entry{margin-top:12px;padding-top:12px;border-top:1px dashed var(--line,#e5e7eb);display:flex;flex-direction:column;gap:6px}'
      + '@media(max-width:430px){body .zf80-ops .btn{flex:1 1 auto}body .zf80-foot .btn{flex:1 1 100%}}'
    );
  }

  /* ---------- 模块注册 ---------- */
  ZM.define('tag', {
    init: function () {
      ensureStyle();
      ensureNav();
      ensureModalEntry();
      if (!state.bound) {
        state.bound = true;
        var u = ZM.u || {};
        if (u.onAct) u.onAct('tag', onAct);
        document.addEventListener('change', onChange, true);
        document.addEventListener('input', onInput, true);
      }
      ZM.on('render', function () {
        setTimeout(function () {
          try { ensureNav(); ensureModalEntry(); }
          catch (e) { console.error('[mod-tag] 渲染钩子异常', e); }
        }, 0);
      });
    }
  });

  /* 冒烟探针（只读） */
  window.ZF_LK80 = {
    version: 'b80',
    state: state,
    load: load,
    paint: paint,
    openLib: openLib,
    rowHtml: rowHtml
  };
})();
