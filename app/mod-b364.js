/* 知返 · mod-b364.js — 批次三六四（M8-F04① 口径升级）：原始资料库「挂标签 + 按标签筛选」
   用户拍板（2026-12-18 14:30「要挂标签的」）：资料库在类型筛选之外，能给资料挂标签并按标签筛选。
   本模块四件事（全部只装饰不接管宿主渲染）：
   · ① 标签筛选条：#resourceView 里 .toolbar 之后注入 #zfB364TagBar（与类型 chips 并存、可组合；
       过滤是 DOM 隐藏式——宿主 renderInbox 先按类型出行，本模块再按标签隐藏，两条件 AND）；
   · ② 资料卡装饰：.zf-mat-meta 里追加标签 chips（.zf364-tags）+「标签」编辑钮（b76 编辑资料同款
       text-link 风格；mid 取自 .zf-mat-count[data-zf-mat-count]）；
   · ③ 标签编辑弹窗：一行一签（mod-tag #tagInput 同风格），保存走 fn_material_tags_set（SQL #50），
       PGRST202 如实降级「本次未写入」，不冒充保存成功；
   · ④ 建议词：#zfB364TagList datalist = fn_tag_list 节点标签词典 ∪ 现有资料标签（60s 缓存，
       词典拉不到只退化用资料标签）。
   标签语义取舍（已交付说明）：资料标签是自由文本 text[]（与节点 tags 同构），不是节点标签词典的
   外键——词典建议只是输入辅助；标签库改名/合并只作用于节点，不回写资料。
   数据契约：materials.tags text[]（列一直在，本批接线）；写=fn_material_add p_tags（api.js 第 5 参）
   / fn_material_tags_set；读=v_materials select=*（tags 列已实证在位，批364 REST 探测）。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD; if (!ZM || !ZM.define) { console.error('[mod:b364] 加载器未就绪，批次三六四放弃初始化'); return; }
  var VER = 'b364';

  var state = {
    tag: '',        /* 当前标签筛选值（''=不筛）；与宿主类型 chips 组合 = AND */
    dict: [],       /* datalist 建议词：fn_tag_list 词典名 ∪ 现有资料标签 */
    dictAt: 0,      /* 建议词缓存时间戳（60s） */
    barSig: '',     /* 标签条幂等签名 */
    bound: false
  };

  function A() { return ZM.api || {}; }
  function API() { return A().API || {}; }
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(m) { var a = A(); if (a.toast) a.toast(m); }
  function errText(e) { return String((e && (e.message || e.hint || e.details)) || e || '未知错误').slice(0, 200); }
  function isMissingFn(e) {
    return !!(e && (e.code === 'PGRST202' || (e.body && e.body.code === 'PGRST202') || e.status === 404 ||
      /Could not find the function/i.test(String(e && e.message || ''))));
  }
  function val(s) { var el = q(s); return el ? el.value : ''; }
  function setText(el, t) { if (el) el.textContent = t; }

  function matById(mid) {
    var ms = (A().D && A().D.materials) || [];
    mid = String(mid);
    for (var i = 0; i < ms.length; i++) if (String(ms[i] && ms[i].id) === mid) return ms[i];
    return null;
  }
  function tagsOf(m) {
    var t = m && m.tags;
    if (!t) return [];
    if (Array.isArray(t)) {
      var out = [];
      t.forEach(function (x) {
        x = String(x == null ? '' : x).trim();
        if (x && out.indexOf(x) < 0) out.push(x);
      });
      return out;
    }
    var s = String(t).trim();
    if (!s) return [];
    out = [];
    s.split(/[\s,，;；]+/).forEach(function (x) {
      x = x.trim();
      if (x && out.indexOf(x) < 0) out.push(x);
    });
    return out;
  }
  function parseLines(txt) {
    var out = [];
    String(txt == null ? '' : txt).split(/[\n\r,，;；]+/).forEach(function (x) {
      x = x.trim();
      if (x && out.indexOf(x) < 0) out.push(x);
    });
    return out;
  }

  /* ---------- 建议词（datalist #zfB364TagList，供两处入库表单 + 编辑弹窗用） ---------- */
  function dictFromMaterials() {
    var seen = {};
    (A().D && A().D.materials || []).forEach(function (m) {
      tagsOf(m).forEach(function (t) { seen[t] = 1; });
    });
    return Object.keys(seen).sort();
  }
  function paintDatalist() {
    var dl = q('#zfB364TagList');
    if (!dl) {
      dl = document.createElement('datalist');
      dl.id = 'zfB364TagList';
      document.body.appendChild(dl);
    }
    var html = '';
    state.dict.forEach(function (t) { html += '<option value="' + esc(t) + '"></option>'; });
    dl.innerHTML = html;
  }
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
  function refreshDict() {
    var now = Date.now();
    /* 空结果只缓存 15s：首次 sync 常发生在登录前（SB.session 空 → fn_tag_list 抛 AuthError、
       D.materials 也空），若空结果也按 60s 缓存锁死，登录后所有 sync 都早退、建议词永远空 */
    var ttl = (state.dict && state.dict.length) ? 60000 : 15000;
    if (state.dictAt && now - state.dictAt < ttl) return;
    var matTags = dictFromMaterials();
    API().call('fn_tag_list', {}).then(function (r) {
      var names = {};
      matTags.forEach(function (t) { names[t] = 1; });
      pickItems(r).forEach(function (t) {
        var n = String((t && (t.name || t.tag || t.tag_name || t.value || t.label)) || '').trim();
        if (n) names[n] = 1;
      });
      state.dict = Object.keys(names).sort();
    }).catch(function () {
      /* 词典拉不到（未登录/缺函数/网络）只退化用资料标签——建议词是增强，不是阻塞 */
      state.dict = matTags.slice();
    }).then(function () {
      state.dictAt = Date.now();
      paintDatalist();
    });
  }

  /* ---------- ① 标签筛选条（#zfB364TagBar） ---------- */
  function tagCounts() {
    var counts = {};
    (A().D && A().D.materials || []).forEach(function (m) {
      tagsOf(m).forEach(function (t) { counts[t] = (counts[t] || 0) + 1; });
    });
    return counts;
  }
  function ensureTagBar() {
    /* 不以 rv.hidden 早退：#resourceTabBtn 只翻转 hidden 属性、不触发重渲（MutationObserver
       只盯 childList 抓不到 attribute 变化），首次切到资料库时若曾因 hidden 跳过就没有补绘机会；
       标签条本身在 #resourceView 内部、随宿主一起显隐，提前渲染无害 */
    var rv = q('#resourceView');
    if (!rv) return;
    var toolbar = q('.toolbar', rv);
    var list = q('.resource-list', rv);
    if (!toolbar || !list) return;
    var counts = tagCounts();
    var names = Object.keys(counts).sort();
    var sig = names.join('|') + '//' + (state.tag || '');
    var bar = q('#zfB364TagBar');
    if (bar && bar.getAttribute('data-b364-sig') === sig) return;
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'zfB364TagBar';
      toolbar.parentNode.insertBefore(bar, list);   /* toolbar 与 resource-list 之间，永远在行上方 */
    }
    bar.setAttribute('data-b364-sig', sig);
    var html = '<span class="zf364-label">标签</span>';
    html += '<button type="button" class="chip' + (state.tag ? '' : ' active') + '" data-b364-tag="">全部</button>';
    names.forEach(function (t) {
      html += '<button type="button" class="chip' + (state.tag === t ? ' active' : '') +
        '" data-b364-tag="' + esc(t) + '" title="筛选挂「' + esc(t) + '」标签的资料（可与类型筛选组合）">' +
        esc(t) + ' ×' + counts[t] + '</button>';
    });
    if (!names.length) {
      html += '<span class="zf364-none">还没有资料挂标签——入库时填标签，或在资料卡上点「标签」补挂</span>';
    }
    bar.innerHTML = html;
  }

  /* ---------- ② 资料卡装饰：标签 chips + 「标签」编辑钮 ---------- */
  function decorateCards() {
    qa('#resourceView .resource-card').forEach(function (el) {
      var meta = q('.zf-mat-meta', el);
      if (!meta) return;
      var cnt = q('.zf-mat-count', meta);
      var mid = cnt ? cnt.getAttribute('data-zf-mat-count') : '';
      if (!mid) return;
      var m = matById(mid);
      if (!m) return;
      var tags = tagsOf(m);
      var tg = q('.zf364-tags', meta);
      if (!tg) {
        tg = document.createElement('span');
        tg.className = 'zf364-tags';
        meta.appendChild(tg);
      }
      var html = tags.map(function (t) {
        return '<span class="zf364-chip" data-b364-tag-on="' + esc(t) + '">' + esc(t) + '</span>';
      }).join('');
      if (tg.getAttribute('data-b364-tags') !== tags.join('|')) {
        tg.setAttribute('data-b364-tags', tags.join('|'));
        tg.innerHTML = html;
      }
      if (!q('[data-b364-act="tag-edit"]', meta)) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'text-link';
        b.setAttribute('data-b364-act', 'tag-edit');
        b.setAttribute('data-b364-mid', mid);
        b.textContent = '标签';
        b.title = '补挂/修改这份资料的标签（fn_material_tags_set）';
        meta.appendChild(b);
      }
    });
  }

  /* ---------- 过滤（DOM 隐藏式，与宿主类型筛选 AND） ---------- */
  function applyFilter() {
    var list = q('#resourceView .resource-list');
    if (!list) return;
    var rows = qa('.resource-card', list);
    var visible = 0;
    rows.forEach(function (el) {
      var meta = q('.zf-mat-meta', el);
      var cnt = meta ? q('.zf-mat-count', meta) : null;
      var mid = cnt ? cnt.getAttribute('data-zf-mat-count') : '';
      var m = mid ? matById(mid) : null;
      var hit = !state.tag || (m && tagsOf(m).indexOf(state.tag) >= 0);
      if (hit && !el.hasAttribute('data-zf-tpl')) visible++;   /* 模板行不计 */
      if (el.hasAttribute('data-zf-tpl')) return;
      el.style.display = hit ? '' : 'none';
    });
    var note = q('#zfB364TagEmpty');
    if (state.tag && rows.length > 1 && !visible) {   /* >1：模板行自身不算资料行 */
      if (!note) {
        note = document.createElement('div');
        note.className = 'position-note';
        note.id = 'zfB364TagEmpty';
        list.appendChild(note);
      }
      note.textContent = '「' + state.tag + '」标签下，当前类型口径内没有资料（换回「全部」类型或清掉标签筛选试试）。';
    } else if (note) { note.parentNode && note.parentNode.removeChild(note); }
  }

  /* ---------- ③ 标签编辑弹窗（一行一签，mod-tag #tagInput 同风格） ---------- */
  function openTagModal(mid) {
    var m = matById(mid);
    if (!m) { toast('找不到这份资料（可能刚被删除），刷新后重试'); return; }
    var u = ZM.u || {};
    if (!u.openModal) { toast('弹窗组件未就绪'); return; }
    var tags = tagsOf(m);
    var html = '<div class="zf364-modal">'
      + '<p class="zf364-note">一行一个标签（逗号分隔也认）；全部删掉再保存 = 清空这份资料的标签。当前挂 ' + tags.length + ' 个。</p>'
      + '<textarea id="zfB364TagText" rows="5" placeholder="一行一个标签，例如：&#10;六西格玛&#10;评审记录">' + esc(tags.join('\n')) + '</textarea>'
      + '<p class="zf364-note" id="zfB364TagMsg">可参考输入建议（节点标签词典 + 现有资料标签）；资料标签是自由文本，不与节点标签强绑定。</p>'
      + '<div class="zf364-actions"><button type="button" class="btn btn-sm" data-b364-act="tag-cancel">取消</button>'
      + '<button type="button" class="btn btn-sm btn-primary" data-b364-act="tag-save" data-b364-mid="' + esc(mid) + '">保存标签</button></div>'
      + '</div>';
    u.openModal('zfB364TagModal', '编辑资料标签 · ' + (m.title || '（无题）'), html);
    refreshDict();
  }
  function doTagSave(btn) {
    var mid = btn.getAttribute('data-b364-mid');
    var arr = parseLines(val('#zfB364TagText'));
    btn.disabled = true;
    API().materialTagsSet(mid, arr).then(function (r) {
      if (r && r.updated === false && r.already === true) {
        var u = ZM.u || {};
        if (u.close) u.close('zfB364TagModal');
        toast('这份资料已不存在（可能刚被删除），列表已刷新');
        return A().refresh();
      }
      var u2 = ZM.u || {};
      if (u2.close) u2.close('zfB364TagModal');
      toast('标签已保存' + (arr.length ? '：' + arr.join('、') : '（这份资料已清空标签）'));
      /* 若当前正按某标签筛选，而新标签不含它 → 同步清掉筛选，避免整列表被滤空 */
      if (state.tag && arr.indexOf(state.tag) < 0) state.tag = '';
      return A().refresh();
    }).catch(function (e) {
      btn.disabled = false;
      if (isMissingFn(e)) {
        toast('标签编辑接口未就绪（数据库脚本 #50 未执行），本次未写入');
        setText(q('#zfB364TagMsg'), '缺 fn_material_tags_set（SQL #50 未执行）：本次未写入，标签保持原样；入库时挂的标签不受影响。');
      } else {
        toast('标签保存失败：' + errText(e));
      }
    });
  }

  /* ---------- 样式 ---------- */
  function ensureStyle() {
    var u = ZM.u || {};
    if (u.style) {
      u.style('zf364-style',
        '#zfB364TagBar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:0 0 10px;padding:9px 14px;border:1px solid var(--line,#d7ddd8);border-radius:10px;background:var(--surface,#fff)}'
        + '#zfB364TagBar .zf364-label{font-size:11px;color:var(--muted,#6b7770);font-weight:600}'
        + '#zfB364TagBar .zf364-none{font-size:11.5px;color:var(--muted,#6b7770)}'
        + '.zf-mat-meta .zf364-tags{display:inline-flex;gap:4px;flex-wrap:wrap;margin-left:6px;vertical-align:middle}'
        + '.zf364-chip{display:inline-block;padding:1px 7px;font-size:10.5px;line-height:1.6;border:1px solid var(--line,#d7ddd8);border-radius:999px;background:var(--bg-2,#f2f5f3);color:var(--text-2,#2f3833);white-space:nowrap}'
        + '.zf364-modal textarea{width:100%;min-height:96px;padding:10px 12px;font-size:12.5px;line-height:1.7;border:1px solid var(--line,#d7ddd8);border-radius:8px;background:var(--surface,#fff);color:var(--text-2,#2f3833);resize:vertical;font-family:inherit}'
        + '.zf364-modal .zf364-note{font-size:11.5px;color:var(--muted,#6b7770);margin:4px 0 8px}'
        + '.zf364-modal .zf364-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:10px}'
      );
    }
  }

  /* ---------- 调度 ---------- */
  var pendingSync = null;
  function schedule() {
    if (pendingSync) return;
    pendingSync = setTimeout(function () { pendingSync = null; sync(); }, 120);
  }
  function sync() {
    try { ensureStyle(); } catch (e) { console.error('[mod:b364]', e); }
    try { ensureTagBar(); } catch (e) { console.error('[mod:b364]', e); }
    try { decorateCards(); } catch (e) { console.error('[mod:b364]', e); }
    try { applyFilter(); } catch (e) { console.error('[mod:b364]', e); }
    try { refreshDict(); } catch (e) { console.error('[mod:b364]', e); }
  }

  function onAct(act, el) {
    try {
      if (act === 'tag-edit') openTagModal(el.getAttribute('data-b364-mid'));
      else if (act === 'tag-save') doTagSave(el);
      else if (act === 'tag-cancel') { var u = ZM.u || {}; if (u.close) u.close('zfB364TagModal'); }
    } catch (err) { console.error('[mod:b364]', err); }
  }

  /* ---------- 模块注册 ---------- */
  ZM.define('b364', {
    init: function () {
      ensureStyle();
      if (!state.bound) {
        state.bound = true;
        var u = ZM.u || {};
        if (u.onAct) u.onAct('b364', onAct);
        /* 标签筛选 chips 点击（data-b364-tag，仅在 #zfB364TagBar 内生效，避免与卡片 chips 混淆） */
        document.addEventListener('click', function (e) {
          var t = e.target;
          var el = t && t.closest ? t.closest('[data-b364-tag]') : null;
          if (!el || !el.closest || !el.closest('#zfB364TagBar')) return;
          var v = el.getAttribute('data-b364-tag') || '';
          if (v === state.tag) return;
          state.tag = v;
          try { ensureTagBar(); } catch (er) { console.error('[mod:b364]', er); }
          try { applyFilter(); } catch (er) { console.error('[mod:b364]', er); }
        }, false);
        /* 宿主重绘（类型切 chips / renderAll / 收件箱↔资料库切换）后补装饰 */
        var mo = new MutationObserver(function () { schedule(); });
        try { mo.observe(document.body, { childList: true, subtree: true }); } catch (e) { console.error(e); }
        ZM.on('render', function () { schedule(); });
        ZM.on('ready', function () { schedule(); });
        setTimeout(function () { sync(); }, 60);
      }
    }
  });

  /* 冒烟探针（只读） */
  window.ZF_B364 = {
    version: VER,
    state: state,
    sync: sync,
    setTag: function (t) { state.tag = t || ''; },
    tagsOf: tagsOf,
    tagCounts: tagCounts,
    openTagModal: openTagModal,
    decorated: function () { return qa('#resourceView .resource-card [data-b364-act="tag-edit"]').length; }
  };
})();
