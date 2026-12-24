/* 批次七十三 · mod-it23：关联域四件（M4-F08~F11）+ BUG-179 三态门禁
   M4-F08 失效标红修复：失效关联在关联列表与节点页卡片标红辨识
   M4-F09 关联说明可信度：confidence UI 展示 / 编辑 / 筛选 / 导出标记
   M4-F10 关联去重提示：创建关联时检测同目标关联，三选弹窗（取消 / 更新说明 / 仍要新增）
   M4-F11 关联附加信息字段化：七类分字段弹窗，「矛盾待裁决」含 verdict+verdict_at；「未裁决」筛选
   BUG-179 三态门禁：待连接删除入口三态（未探测→禁用+原因 / 未就绪→禁用+原因 / 就绪→可用）
   纯前端零 SQL；index.html 冻结不动。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) return;

  var A = null;
  function api() { return A || (ZM.api || {}); }
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function D() { return (api().D || {}); }
  function toast(m) { var a = api(); if (a.toast) a.toast(m); }
  function errText(e) { return String((e && (e.message || e.hint || e.details)) || e || '未知错误').slice(0, 200); }

  /* ===== M4-F11 字段化：七类关联各自的补充字段 =====
     字段键名严格对齐产库 fn_relation_extra_keys(p_type) 实测白名单（2026-12-12 核）：
       上游依赖/下游延伸 : strength, trigger, depends_on, reason, confidence, meta
       对比辨析          : dimension, dims, verdict, verdict_at, confidence, meta
       跨模块协同        : interface, owner, contract, confidence, meta
       矛盾待裁决        : conflict, a_value, b_value, deadline, confidence, meta   ← 缺 verdict/verdict_at（SQL 缺口）
       实战案例应用      : case, scenario, outcome, confidence, meta
       面试考察记录      : question, answer, level, confidence, meta
     sqlOnly=true 的字段当前白名单未放行：前端照出、照填，保存时按需剥离并明示，
     SQL 补丁执行后白名单放开 → 自动激活落库，无需再改前端。 */
  var TYPE_FIELDS = {
    '上游依赖': [
      { key: 'depends_on', label: '依赖对象', kind: 'input', placeholder: '具体依赖哪个节点 / 模块 / 数据' },
      { key: 'trigger', label: '触发条件', kind: 'input', placeholder: '什么情况下会用到这条依赖' },
      { key: 'strength', label: '依赖强度', kind: 'select', options: ['强依赖', '一般依赖', '弱参考'] },
      { key: 'reason', label: '依赖原因', kind: 'textarea', placeholder: '为什么必须依赖它' }
    ],
    '下游延伸': [
      { key: 'depends_on', label: '延伸自', kind: 'input', placeholder: '从哪条知识延伸出来' },
      { key: 'trigger', label: '触发条件', kind: 'input', placeholder: '什么场景下需要继续往下走' },
      { key: 'strength', label: '延伸强度', kind: 'select', options: ['直接延伸', '间接延伸', '可能延伸'] },
      { key: 'reason', label: '延伸说明', kind: 'textarea', placeholder: '延伸的边界在哪里' }
    ],
    '对比辨析': [
      { key: 'dimension', label: '对比维度', kind: 'input', placeholder: '按什么维度对比（口径 / 性能 / 成本…）' },
      { key: 'dims', label: '对比要点', kind: 'textarea', placeholder: '逐项列出关键异同' },
      { key: 'verdict', label: '对比结论', kind: 'textarea', placeholder: '最终判断与取舍' },
      { key: 'verdict_at', label: '结论时间', kind: 'date' }
    ],
    '跨模块协同': [
      { key: 'interface', label: '协同接口', kind: 'input', placeholder: '数据接口 / 对接方式' },
      { key: 'owner', label: '责任方', kind: 'input', placeholder: '谁负责这个接口的一致性' },
      { key: 'contract', label: '协作约定', kind: 'textarea', placeholder: '口径约定、交付节奏与边界' }
    ],
    '矛盾待裁决': [
      { key: 'conflict', label: '矛盾点', kind: 'input', placeholder: '冲突的是什么' },
      { key: 'a_value', label: '甲方观点', kind: 'textarea', placeholder: '一方的依据' },
      { key: 'b_value', label: '乙方观点', kind: 'textarea', placeholder: '另一方的依据' },
      { key: 'deadline', label: '裁决期限', kind: 'date' },
      { key: 'verdict', label: '裁决结论', kind: 'textarea', placeholder: '最终裁决结论', sqlOnly: true },
      { key: 'verdict_at', label: '裁决时间', kind: 'date', sqlOnly: true }
    ],
    '实战案例应用': [
      { key: 'case', label: '案例名称', kind: 'input', placeholder: '对应哪个项目 / 案例' },
      { key: 'scenario', label: '应用场景', kind: 'input', placeholder: '在什么场景下用' },
      { key: 'outcome', label: '实际产出', kind: 'textarea', placeholder: '应用后的实际结果' }
    ],
    '面试考察记录': [
      { key: 'question', label: '考察问题', kind: 'input', placeholder: '面试官问了什么' },
      { key: 'answer', label: '回答要点', kind: 'textarea', placeholder: '当时怎么答的' },
      { key: 'level', label: '考察层级', kind: 'select', options: ['基础概念', '原理理解', '项目深挖', '系统设计'] }
    ]
  };

  /* 字段展示顺序（行内摘要用）：优先裁决/结论类，其次要点类 */
  var FIELD_DISPLAY_ORDER = {
    '上游依赖': ['depends_on', 'trigger', 'strength', 'reason'],
    '下游延伸': ['depends_on', 'trigger', 'strength', 'reason'],
    '对比辨析': ['dimension', 'verdict', 'verdict_at', 'dims'],
    '跨模块协同': ['interface', 'owner', 'contract'],
    '矛盾待裁决': ['conflict', 'verdict', 'verdict_at', 'deadline', 'a_value', 'b_value'],
    '实战案例应用': ['case', 'scenario', 'outcome'],
    '面试考察记录': ['question', 'level', 'answer']
  };

  /* 用于 extra 键名收敛：七类字段的 key 集合（白名单 fn_relation_extra_keys 对齐） */
  var FIELD_KEYS = {};
  Object.keys(TYPE_FIELDS).forEach(function (t) {
    TYPE_FIELDS[t].forEach(function (f) { FIELD_KEYS[f.key] = true; });
  });

  var state = {
    extraCache: {},     /* relation_id → extra json */
    verdictFilter: '',  /* '' | '已裁决' | '未裁决' */
    confFilter: '',     /* '' | '已核实' | '推断' */
    verdictAllowed: null, /* null=未知 / true=白名单放行 / false=未放行 */
    extraKeys: null,    /* fn_relation_extra_keys 可见键（只读探测） */
    strippedKeys: [],   /* 上次被白名单剥离的键 */
    editingRelId: '',   /* 当前正在编辑的关联 id（供字段化定位类型） */
    styleReady: false,
    bound: false
  };

  /* ===== 样式注入 ===== */
  function ensureStyle() {
    if (state.styleReady) return;
    state.styleReady = true;
    var st = document.createElement('style');
    st.id = 'zf23Style';
    st.textContent =
      /* M4-F08 失效标红 */
      '.zf23-invalid{color:var(--red,#b42318)!important}' +
      '.zf23-invalid strong,.zf23-invalid p,.zf23-invalid small{color:var(--red,#b42318)!important}' +
      '.zf23-invalid-badge{display:inline-block;margin-left:6px;padding:1px 6px;border-radius:4px;background:rgba(180,35,24,.1);color:var(--red,#b42318);font-size:10px;font-weight:600;line-height:1.6;white-space:nowrap}' +
      /* M4-F09 可信度徽标 */
      '.zf23-conf-badge{display:inline-block;margin-left:6px;padding:1px 6px;border-radius:4px;font-size:10px;font-weight:600;line-height:1.6;white-space:nowrap}' +
      '.zf23-conf-inferred{background:rgba(217,119,6,.1);color:#b45309}' +
      '.zf23-conf-verified{background:rgba(5,150,105,.1);color:#065f46}' +
      /* M4-F09 筛选条（批403 BUG-315：样式对齐页面 subnav 语言——--line 边 / 12px 圆角 / surface 底） */
      '.zf23-filter-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 14px;padding:8px 12px;border:1px solid var(--line,#e3e6df);border-radius:12px;background:var(--surface,#fffefa);width:fit-content;max-width:100%}' +
      '.zf23-filter-bar select,.zf23-filter-bar button{padding:5px 10px;border:1px solid var(--line,#e3e6df);border-radius:8px;background:var(--surface,#fffefa);font-size:12px;color:var(--text-2)}' +
      '.zf23-filter-bar .zf23-active{background:var(--green-soft,#e8f0eb);border-color:var(--green,#245b4b);color:var(--green)}' +
      /* M4-F11 类型专属字段容器 */
      '.zf23-type-fields{margin-top:10px;padding:10px 12px;border:1px solid var(--line,#e4e7ec);border-radius:8px;background:var(--surface-2,#f8f8f3)}' +
      '.zf23-type-fields .zf23-field-label{display:block;margin-bottom:4px;font-size:11px;font-weight:600;color:var(--muted,#7b8781);text-transform:uppercase;letter-spacing:.5px}' +
      '.zf23-type-fields input,.zf23-type-fields textarea{width:100%;margin-bottom:8px;box-sizing:border-box}' +
      '.zf23-type-fields input:last-child,.zf23-type-fields textarea:last-child{margin-bottom:0}' +
      /* BUG-179 三态门禁 */
      '.zf23-off{opacity:.5;pointer-events:none}' +
      '.zf23-off-hint{margin:6px 0 0;font-size:12px;color:var(--muted,#667085)}' +
      /* 去重弹窗 */
      '.zf23-dup-actions{display:flex;gap:10px;justify-content:flex-end;margin-top:14px}' +
      '.zf23-dup-actions button{padding:7px 14px;border-radius:8px;border:1px solid var(--line,#e4e7ec);background:#fff;cursor:pointer;font-size:13px}' +
      '.zf23-dup-actions .zf23-dup-primary{background:var(--green,#245b4b);border-color:var(--green);color:#fff}';
    (document.head || document.documentElement).appendChild(st);
  }

  /* ===== 工具：解析 extra（处理 string/object 两种形态） ===== */
  function parseExtra(r) {
    if (!r) return {};
    var ex = r.extra;
    if (!ex) return {};
    if (typeof ex === 'object') return ex || {};
    try { return JSON.parse(ex) || {}; } catch (e) { return {}; }
  }

  /* ===== M4-F08：失效标红 ===== */
  function markInvalidRelations() {
    var rels = D().relations || [];
    /* 在关系列表（类型组 + 入边组）里找出失效关联 */
    qa('[data-rel-id]').forEach(function (el) {
      var rid = el.getAttribute('data-rel-id');
      var r = rels.filter(function (x) { return String(x.id) === rid; })[0];
      if (!r) return;
      /* M4-F08：失效关联系——invalidated_at 非空或有待修复记录 */
      var invalid = !!(r.invalidated_at);
      if (!invalid) {
        var repairs = D().repairs || [];
        invalid = repairs.some(function (rp) { return String(rp.relation_id) === rid; });
      }
      if (invalid) {
        el.classList.add('zf23-invalid');
        if (!q('.zf23-invalid-badge', el)) {
          var b = document.createElement('span');
          b.className = 'zf23-invalid-badge';
          b.textContent = '已失效·待修复';
          var head = q('strong', el);
          if (head && head.parentNode) head.parentNode.insertBefore(b, head.nextSibling);
          else el.appendChild(b);
        }
      } else {
        el.classList.remove('zf23-invalid');
        var ob = q('.zf23-invalid-badge', el);
        if (ob) ob.parentNode.removeChild(ob);
      }
    });
    /* 节点页卡片：关联区域的关系条目也标红 */
    qa('#page-knowledge [data-rel-id]').forEach(function (el) {
      var rid = el.getAttribute('data-rel-id');
      var r = rels.filter(function (x) { return String(x.id) === rid; })[0];
      if (!r) return;
      var invalid = !!(r.invalidated_at);
      if (!invalid) {
        var repairs = D().repairs || [];
        invalid = repairs.some(function (rp) { return String(rp.relation_id) === rid; });
      }
      if (invalid) {
        el.classList.add('zf23-invalid');
        if (!q('.zf23-invalid-badge', el)) {
          var b = document.createElement('span');
          b.className = 'zf23-invalid-badge';
          b.textContent = '已失效·待修复';
          el.appendChild(b);
        }
      }
    });
  }

  /* ===== M4-F09：可信度徽标 + 筛选 ===== */
  function applyConfidenceBadges() {
    var rels = D().relations || [];
    qa('[data-rel-id]').forEach(function (el) {
      var rid = el.getAttribute('data-rel-id');
      var r = rels.filter(function (x) { return String(x.id) === rid; })[0];
      if (!r) return;
      var ex = parseExtra(r);
      var conf = ex.confidence || '';
      var badge = q('.zf23-conf-badge', el);
      if (conf !== '推断' && conf !== '已核实') {
        if (badge) badge.parentNode.removeChild(badge);
        return;
      }
      /* 幂等：徽标存在则原地更新，不做「先删后建」——否则会被自身 MutationObserver 反复触发 */
      if (!badge) {
        badge = document.createElement('span');
        var head = q('strong', el);
        if (head && head.parentNode) head.parentNode.insertBefore(badge, head.nextSibling);
        else el.appendChild(badge);
      }
      badge.className = 'zf23-conf-badge ' + (conf === '推断' ? 'zf23-conf-inferred' : 'zf23-conf-verified');
      if (badge.textContent !== conf) badge.textContent = conf;
    });
  }

  function applyConfidenceFilter() {
    var filter = state.confFilter;
    qa('[data-rel-id]').forEach(function (el) {
      var rid = el.getAttribute('data-rel-id');
      var r = (D().relations || []).filter(function (x) { return String(x.id) === rid; })[0];
      if (!filter) { el.style.display = ''; return; }
      if (!r) { el.style.display = filter ? 'none' : ''; return; }
      var ex = parseExtra(r);
      var conf = ex.confidence || '';
      if (filter === '推断' && conf !== '推断') el.style.display = 'none';
      else if (filter === '已核实' && conf !== '已核实') el.style.display = 'none';
      else if (filter === '未标注' && conf) el.style.display = 'none';
      else el.style.display = '';
    });
  }

  function renderFilterBar() {
    var root = q('#page-relations');
    if (!root) return;
    /* 移除旧筛选条 */
    qa('.zf23-filter-bar', root).forEach(function (b) { b.parentNode.removeChild(b); });
    var bar = document.createElement('div');
    bar.className = 'zf23-filter-bar';
    /* 可信度筛选 */
    var sel = document.createElement('select');
    sel.id = 'zf23ConfFilter';
    sel.innerHTML = '<option value="">可信度：全部</option><option value="已核实">已核实</option><option value="推断">推断</option><option value="未标注">未标注</option>';
    sel.value = state.confFilter;
    sel.addEventListener('change', function () {
      state.confFilter = sel.value;
      applyConfidenceFilter();
      /* 更新样式 */
      qa('.zf23-filter-bar [data-zf23-filter]', root).forEach(function (b) {
        b.classList.toggle('zf23-active', b.getAttribute('data-zf23-filter') === state.confFilter);
      });
    });
    bar.appendChild(sel);
    /* 「未裁决」筛选：只在矛盾待裁决视图下有用 */
    var vBtn = document.createElement('button');
    vBtn.type = 'button';
    vBtn.setAttribute('data-zf23-filter', '未裁决');
    vBtn.textContent = '未裁决';
    if (state.verdictFilter === '未裁决') vBtn.classList.add('zf23-active');
    vBtn.addEventListener('click', function () {
      state.verdictFilter = state.verdictFilter === '未裁决' ? '' : '未裁决';
      vBtn.classList.toggle('zf23-active', state.verdictFilter === '未裁决');
      applyVerdictFilter();
    });
    bar.appendChild(vBtn);
    /* 重置 */
    var rst = document.createElement('button');
    rst.type = 'button';
    rst.textContent = '清除筛选';
    rst.addEventListener('click', function () {
      state.confFilter = ''; state.verdictFilter = '';
      sel.value = '';
      vBtn.classList.remove('zf23-active');
      applyConfidenceFilter();
      applyVerdictFilter();
    });
    bar.appendChild(rst);
    /* 批403（BUG-315）：筛选条迁出 .relation-overview 3 列 grid——旧实现插进 grid 内部，
       占掉首格破坏六卡布局、裸条（无框无底）与整页卡片体系不协调；现统一落 overview 面板内、
       grid 之前（b236 节点条若在场仍在更上方，次序稳定不随加载先后翻转）。 */
    var zo23Host = q('[data-tab-panel-id="overview"]', root);
    var zo23Grid = q('.relation-overview', root);
    if (zo23Host && zo23Grid && zo23Grid.parentNode === zo23Host) zo23Host.insertBefore(bar, zo23Grid);
    else if (zo23Host) zo23Host.insertBefore(bar, zo23Host.firstChild);
    else root.insertBefore(bar, root.firstChild);
  }

  function applyVerdictFilter() {
    if (state.verdictFilter !== '未裁决') {
      qa('[data-rel-id]').forEach(function (el) { el.style.display = ''; });
      return;
    }
    var rels = D().relations || [];
    qa('[data-rel-id]').forEach(function (el) {
      var rid = el.getAttribute('data-rel-id');
      var r = rels.filter(function (x) { return String(x.id) === rid; })[0];
      if (!r || r.type !== '矛盾待裁决') { el.style.display = ''; return; }
      var ex = parseExtra(r);
      var hasVerdict = !!(ex.verdict && String(ex.verdict).trim());
      el.style.display = hasVerdict ? 'none' : '';
    });
  }

  /* ===== M4-F10：去重提示 ===== */
  function checkDuplicate(from, to, type, els) {
    var rels = D().relations || [];
    var dup = rels.filter(function (r) {
      return r.type === type &&
        ((r.from_node === from && r.to_node === to) || (r.from_node === to && r.to_node === from));
    })[0];
    if (dup) return dup;
    /* 检查待连接中 */;
    var links = D().links || [];
    var ldup = links.filter(function (l) {
      return l.type === type && l.from_node === from && l.target_text === (els && els.target ? els.target.value : '');
    })[0];
    if (ldup) return { _isLink: true, link: ldup };
    return null;
  }

  function showDupDialog(dup, from, to, type, desc, extra, els) {
    var u = ZM.u || {};
    if (!u.openModal) { toast('弹窗组件未就绪'); return null; }
    var isLink = dup._isLink;
    var dupNote = isLink ? (dup.link.note || '（无说明）') : (dup.note || '（无说明）');
    var wrap = u.openModal('zf23DupModal', '检测到重复关联',
      '<p style="margin:0;font-size:13px;line-height:1.7">' +
      (isLink ? '已存在一条类型与目标均相同的<strong>待连接</strong>：' : '已存在一条类型与目标均相同的<strong>关联</strong>：') +
      '</p>' +
      '<p style="margin:6px 0;color:var(--muted);font-size:12px">现有说明：' + esc(dupNote) + '</p>' +
      '<p style="margin:6px 0;color:var(--muted);font-size:12px">新说明：' + esc(desc) + '</p>' +
      '<div class="zf23-dup-actions">' +
      '<button type="button" data-zf23-dup="cancel">取消，不创建</button>' +
      '<button type="button" data-zf23-dup="update">更新现有说明</button>' +
      '<button type="button" class="zf23-dup-primary" data-zf23-dup="create">仍要新增第二条</button>' +
      '</div>');
    return new Promise(function (resolve) {
      wrap.addEventListener('click', function (e) {
        var b = e.target.closest('[data-zf23-dup]');
        if (!b) return;
        var action = b.getAttribute('data-zf23-dup');
        u.close('zf23DupModal');
        resolve(action);
      });
    });
  }

  /* ===== M4-F11：字段化 —— 注入类型专属字段 ===== */
  function injectTypeFields() {
    var modal = q('#relationModal');
    if (!modal || modal.hidden) return;
    var typeSel = q('#relationType', modal);
    if (!typeSel) return;
    var type = typeSel.value;
    var fields = TYPE_FIELDS[type] || [];
    /* 移除旧字段容器 */
    qa('.zf23-type-fields', modal).forEach(function (f) { f.parentNode.removeChild(f); });
    /* 通用「按类型补充信息」输入由字段化接管（七类均有专属字段 → 隐藏） */
    var metaInput = q('#relationMeta');
    if (metaInput) {
      var mf = metaInput.closest('.field');
      if (mf) mf.style.display = fields.length ? 'none' : '';
    }
    if (!fields.length) return;
    var container = buildFieldContainer(type, fields, null);
    /* 插入到可信度/目标不存在 grid 之前 */
    var grid = q('.field-grid', modal);
    if (grid && grid.parentNode) {
      grid.parentNode.insertBefore(container, grid);
    } else {
      var body = q('.modal-body', modal);
      if (body) body.appendChild(container);
    }
    /* 类型切换 → 重注入 */
    if (!typeSel._zf23Bound) {
      typeSel._zf23Bound = true;
      typeSel.addEventListener('change', function () { injectTypeFields(); });
    }
  }

  /* 字段容器构建（创建弹窗与编辑弹窗共用）；values 为 {key: value} 预填值 */
  function buildFieldContainer(type, fields, values) {
    var v = values || {};
    var container = document.createElement('div');
    container.className = 'zf23-type-fields';
    container.innerHTML = '<span class="zf23-field-label">' + esc(type) + ' · 专属补充信息</span>';
    fields.forEach(function (f) {
      var val = v[f.key] == null ? '' : String(v[f.key]);
      var id = 'zf23fld_' + f.key;
      var lab = '<label class="zf23-field-label" for="' + id + '">' + esc(f.label)
        /* 批次三一八（BUG-282）：白名单放行后隐藏该静态注——旧逻辑只看 f.sqlOnly 静态标记，
           白名单已放行、值已落库后仍显示「未放行时暂不落库」，误导使用者。 */
        + ((f.sqlOnly && state.verdictAllowed !== true)
          ? ' <em class="zf23-sqlonly-note" style="font-style:normal;color:var(--muted);font-weight:400">（白名单待放开，未放行时暂不落库）</em>'
          : '')
        + '</label>';
      var ctrl;
      if (f.kind === 'textarea') {
        ctrl = '<textarea id="' + id + '" placeholder="' + esc(f.placeholder || '') + '" style="min-height:56px;margin-bottom:8px;width:100%;box-sizing:border-box;padding:7px 10px;border:1px solid var(--line,#e4e7ec);border-radius:6px;font:inherit;font-size:13px;color:var(--text);resize:vertical">' + esc(val) + '</textarea>';
      } else if (f.kind === 'date') {
        ctrl = '<input type="date" id="' + id + '" value="' + esc(val.slice(0, 10)) + '" style="margin-bottom:8px;width:100%;box-sizing:border-box;padding:7px 10px;border:1px solid var(--line,#e4e7ec);border-radius:6px;font:inherit;font-size:13px;color:var(--text)">';
      } else if (f.kind === 'select') {
        ctrl = '<select id="' + id + '" style="margin-bottom:8px;width:100%;box-sizing:border-box;padding:7px 10px;border:1px solid var(--line,#e4e7ec);border-radius:6px;font:inherit;font-size:13px;color:var(--text)">'
          + '<option value="">（不填）</option>'
          + (f.options || []).map(function (o) {
            return '<option value="' + esc(o) + '"' + (val === o ? ' selected' : '') + '>' + esc(o) + '</option>';
          }).join('')
          + '</select>';
      } else {
        ctrl = '<input id="' + id + '" value="' + esc(val) + '" placeholder="' + esc(f.placeholder || '') + '" style="margin-bottom:8px;width:100%;box-sizing:border-box;padding:7px 10px;border:1px solid var(--line,#e4e7ec);border-radius:6px;font:inherit;font-size:13px;color:var(--text)">';
      }
      container.innerHTML += lab + ctrl;
    });
    return container;
  }

  /* 从字段化控件读取 extra */
  function collectTypeExtra(els) {
    var type = els.type ? els.type.value : '上游依赖';
    var fields = TYPE_FIELDS[type] || [];
    var extra = {};
    /* 可信度（七类白名单均含 confidence） */
    var confEl = fieldByLabel(q('#relationModal'), '可信度');
    var conf = confEl ? confEl.value : '';
    if (conf) extra.confidence = conf;
    /* 类型专属字段 */
    fields.forEach(function (f) {
      var el = q('#zf23fld_' + f.key);
      if (!el) return;
      var v = String(el.value || '').trim();
      if (v) extra[f.key] = v;
    });
    /* 兼容旧的 meta 字段（不在 TYPE_FIELDS 的类型） */
    if (!fields.length && els.meta) {
      var mv = String(els.meta.value || '').trim();
      if (mv) extra.meta = mv;
    }
    /* 批次七十三：白名单未放行 verdict/verdict_at 时先剥离，避免撞 400 */
    return guardVerdictKeys(extra, null, type);
  }

  /* 字段化编辑弹窗预填 */
  function prefillTypeFields(relation) {
    var ex = parseExtra(relation);
    var editM = q('#zfRelEditModal');
    if (!editM || editM.hidden) return;
    var body = q('.modal-body', editM);
    if (!body) return;
    qa('.zf23-type-fields', editM).forEach(function (f) { f.parentNode.removeChild(f); });
    var type = relation.type;
    var fields = TYPE_FIELDS[type] || [];
    /* 批次三一八（BUG-282）：编辑弹窗打开时仍为未知态则补探一次（render 复探之外的第二挂点，
       保证「打开矛盾待裁决关联」这一动作本身就能把探测链路激活） */
    if (state.verdictAllowed === null) { probeExtraKeys(); }
    /* M4-F11：七类均有专属字段 → 编辑弹窗里的通用「按类型补充信息」让位 */
    var emeta = q('#zfRelEditMeta', editM);
    if (emeta) {
      var emf = emeta.closest('.field');
      if (emf) emf.style.display = fields.length ? 'none' : '';
    }
    if (!fields.length) return;
    var container = buildFieldContainer(type, fields, ex);
    var fg = q('.field-grid', body);
    if (fg) body.insertBefore(container, fg);
    else body.appendChild(container);
  }

  function fieldByLabel(modal, labelText) {
    var hit = qa('label.field', modal).filter(function (lb) {
      var sp = q('span', lb);
      return sp && sp.textContent.replace(/\s/g, '').indexOf(labelText) === 0;
    })[0];
    return hit ? q('select,input,textarea', hit) : null;
  }

  /* ===== modalEls 增强：补充字段化控件引用 ===== */
  function modalElsAug() {
    var m = q('#relationModal');
    if (!m) return null;
    return {
      modal: m,
      type: q('#relationType', m),
      targetType: fieldByLabel(m, '目标类型'),
      target: q('#relationTarget', m),
      desc: q('#relationDesc', m),
      meta: q('#relationMeta', m),
      confidence: fieldByLabel(m, '可信度'),
      missing: fieldByLabel(m, '目标不存在时')
    };
  }

  /* ===== 保存入口重放：M4-F10 去重 + M4-F11 字段化 extra ===== */
  function saveWithDedup(origSave) {
    var els = modalElsAug();
    if (!els) { toast('关联表单未就绪'); return; }
    var cur = api().current || {};
    if (!cur.nodeId || !(api().nodeById ? api().nodeById(cur.nodeId) : null)) {
      toast('请先选择一个节点，再建立关联'); return;
    }
    var type = els.type ? els.type.value : '上游依赖';
    var targetType = els.targetType ? els.targetType.value : '同模块节点';
    var target = String(els.target.value || '').trim();
    var desc = String(els.desc.value || '').trim();
    if (!target || !desc) { toast('目标对象与关联说明均为必填'); return; }
    var extra = collectTypeExtra(els);
    var from = cur.nodeId;

    /* M4-F10：去重检测（仅节点类型做；非节点类型如项目/面试/资料各有独立写入路径） */
    if (targetType !== '项目案例' && targetType !== '面试问题' && targetType !== '原始资料') {
      var a = api();
      var pool = targetType === '同模块节点'
        ? (cur.moduleId && a.moduleNodes ? a.moduleNodes(cur.moduleId) : (D().active || []))
        : (D().active || []);
      var hit = (pool || []).filter(function (n) {
        return n.title === target || n.number === target || ((n.number || '') + ' ' + (n.title || '')).trim() === target;
      })[0];
      if (hit) {
        var dup = checkDuplicate(from, hit.id, type, els);
        if (dup) {
          showDupDialog(dup, from, hit.id, type, desc, extra, els).then(function (action) {
            if (action === 'cancel') return;
            if (action === 'update') {
              /* 更新现有关联的说明 */;
              var A2 = api();
              if (!dup._isLink) {
                var id = dup.id || dup.link ? dup.link.id : null;
                var oldNote = dup.note || (dup.link ? dup.link.note : '') || '';
                if (!id) { toast('无法定位已有关联'); return; }
                A2.API.updateRelation(id, desc, oldNote).then(function (u) {
                  if (u && u.conflict) { toast('说明刚被改过一次，已刷新，请核对后再保存'); return A2.refresh(); }
                  /* 同时更新 extra */;
                  if (Object.keys(extra).length) {
                    A2.API.relationExtraSet(id, extra).catch(function () {});
                  }
                  closeAndClear(els);
                  A2.refresh().then(function () { toast('已更新现有关联说明'); });
                }).catch(function (e) { toast('更新失败：' + errText(e)); });
              }
              return;
            }
            /* action === 'create': 仍要新增——回退到原始保存路径 */;
            origSave();
          });
          return;
        }
      }
    }
    /* 无重复：走原始保存路径 */;
    origSave();
  }

  function closeAndClear(els) {
    if (els) {
      if (els.target) els.target.value = '';
      if (els.desc) els.desc.value = '';
      if (els.meta) els.meta.value = '';
    }
    var m = q('#relationModal');
    if (m) m.hidden = true;
  }

  /* ===== M4-F11：关联行内展示类型专属字段 =====
     只在有值时插入一行摘要；全部留空则不插任何节点 → 展示与改版前逐字一致。 */
  function applyFieldDisplay() {
    var rels = D().relations || [];
    qa('[data-rel-id]').forEach(function (el) {
      var rid = el.getAttribute('data-rel-id');
      var r = rels.filter(function (x) { return String(x.id) === rid; })[0];
      var line = q('.zf23-fields', el);
      if (!r) {
        if (line) line.parentNode.removeChild(line);
        return;
      }
      var ex = parseExtra(r);
      var order = FIELD_DISPLAY_ORDER[r.type] || [];
      var parts = [];
      order.forEach(function (k) {
        var v = ex[k];
        if (v == null) return;
        var sv = String(v).trim();
        if (!sv) return;
        var lab = '';
        (TYPE_FIELDS[r.type] || []).forEach(function (f) { if (f.key === k) lab = f.label; });
        parts.push((lab ? lab + '：' : '') + sv);
      });
      if (!parts.length) {
        /* M4-F11：留空 → 不插任何节点，展示与改版前逐字一致 */
        if (line) line.parentNode.removeChild(line);
        return;
      }
      var txt = parts.join(' · ');
      /* 幂等：存在则只改文本，避免自激重绘 */
      if (!line) {
        line = document.createElement('small');
        line.className = 'zf23-fields';
        var sm = q('small', el);
        if (sm && sm.parentNode) sm.parentNode.insertBefore(line, sm.nextSibling);
        else el.appendChild(line);
      }
      if (line.textContent !== txt) line.textContent = txt;
    });
  }

  /* ===== BUG-179：待连接删除三态门禁 ===== */
  /* mod-it19 已有两态（探测定/未就绪），此处补第三态「未探测」并加固门禁。
     门禁逻辑：未探测 → 禁用入口 + 显示「探测中」；未就绪 → 禁用 + 显示原因；就绪 → 可用。
     删除只走 RPC（fn_link_delete），禁止任何降级直删表。 */

  /* BUG-179 三态门禁的实现主体在 mod-it19（待连接删除入口由它持有）：
     未探测 → 入口禁用 + 明示「探测中」；未就绪 → 入口禁用 + 明示原因；已就绪 → 可用。
     删除只走 RPC fn_link_delete，任何状态都不降级直删 pending_links 表。
     本模块只做只读透出，供冒烟探针核对三态。 */
  function bug179Phase() {
    var LK19 = window.ZF_LK19;
    if (!LK19) return { phase: '未探测', reason: '待连接删除模块未就绪' };
    return {
      phase: typeof LK19.phase === 'function' ? LK19.phase() : '未知',
      reason: typeof LK19.phaseReason === 'function' ? LK19.phaseReason() : ''
    };
  }

  /* ===== 导出标记：可信度附加到导出 ===== */
  function patchExportMarkdown() {
    var a = api();
    if (!a || typeof a.exportMarkdown !== 'function' || a.exportMarkdown._zf23Wrapped) return;
    var origExport = a.exportMarkdown;
    a.exportMarkdown = function (opts) {
      return origExport(opts).then(function (r) {
        if (!r || !r.markdown) return r;
        /* 在导出文本中，为每条关联追加密信度标记 */
        var md = r.markdown;
        var rels = D().relations || [];
        /* 尝试在「关联」行后追加「｜可信度：推断」 */;
        var lines = md.split('\n');
        var newLines = [];
        lines.forEach(function (line) {
          newLines.push(line);
          /* 检测关联行：[关联] 关联类型｜目标｜说明 */
          if (/^\[关联\]/.test(line)) {
            /* 尝试匹配关联条目以获取可信度 */;
            var parts = line.split('｜');
            var typePart = parts[0] ? parts[0].replace(/^\[关联\]\s*/, '').trim() : '';
            var targetPart = parts[1] ? parts[1].trim() : '';
            var rel = rels.filter(function (r) {
              return r.type === typePart && (r.to_title || '') === targetPart;
            })[0];
            if (!rel) rel = rels.filter(function (r) {
              return r.type === typePart && (r.from_title || '') === targetPart;
            })[0];
            if (rel) {
              var ex = parseExtra(rel);
              if (ex.confidence === '推断') {
                newLines.push('｜可信度：推断');
              }
            }
          }
        });
        r.markdown = newLines.join('\n');
        return r;
      });
    };
    a.exportMarkdown._zf23Wrapped = true;
  }

  /* ===== 白名单降级兼容（批次七十三 · SQL 缺口） =====
     产库实测：fn_relation_extra_keys 白名单中「矛盾待裁决」类缺 verdict / verdict_at 两键，
     传入即 400「不允许这些扩展字段：verdict, verdict_at」。
     降级策略：命中该错时只剥离被拒键重试（其余键照常落库），并如实提示；
     SQL 执行后白名单放开，无需再改前端——同一次保存即自动激活落库。 */
  function isWhitelistErr(e) { return errText(e).indexOf('不允许这些扩展字段') >= 0; }
  function rejectedKeys(e) {
    /* 产库实测文案：「不允许这些扩展字段：verdict, verdict_at」——键之间是「逗号+空格」，
       故捕获到句末再按逗号/顿号/空白切分，不能在第一个空格处截断（否则只剥离第一个键、重试仍被拒）。 */
    var m = errText(e).match(/不允许这些扩展字段[：:]\s*([^\n。；;]+)/);
    if (!m) return [];
    return m[1].split(/[,，、\s]+/).map(function (s) { return s.trim(); })
      .filter(function (s) { return s && /^[A-Za-z_][A-Za-z0-9_]*$/.test(s); });
  }
  function stripKeys(extra, keys) {
    var out = {};
    Object.keys(extra || {}).forEach(function (k) {
      if (keys.indexOf(k) < 0) out[k] = extra[k];
    });
    return out;
  }
  function patchApiWhitelist() {
    var a = api();
    if (!a || !a.API) return;
    /* extra 所在参数位：createRelation/linkCreate → args[0].extra；relationExtraSet → args[1] */
    var SPEC = {
      createRelation: { arg: 0, obj: true },
      linkCreate: { arg: 0, obj: true },
      relationExtraSet: { arg: 1, obj: false }
    };
    Object.keys(SPEC).forEach(function (fn) {
      var orig = a.API[fn];
      if (typeof orig !== 'function' || orig._zf23Wrapped) return;
      var spec = SPEC[fn];
      /* 白名单降级：有界重试（最多 2 轮）。每轮按服务端点名被拒的键剥离后重试；
         其余键照常落库；两轮仍被拒则如实抛出，不吞错、不改写数据。 */
      var wrapped = function () {
        var args = Array.prototype.slice.call(arguments);
        var self = this;
        var strippedAll = [];
        function attempt(n) {
          return orig.apply(self, args).catch(function (e) {
            if (!isWhitelistErr(e)) throw e;
            var keys = rejectedKeys(e);
            if (!keys.length || n >= 2) throw e;
            var extra = null;
            if (spec.obj) {
              var o = args[spec.arg] || {};
              extra = o.extra;
            } else {
              extra = args[spec.arg];
            }
            if (!extra || typeof extra !== 'object') throw e;
            var kept = stripKeys(extra, keys);
            if (spec.obj) {
              var o2 = Object.assign({}, args[spec.arg] || {}, { extra: kept });
              args[spec.arg] = o2;
            } else {
              args[spec.arg] = kept;
            }
            strippedAll = strippedAll.concat(keys);
            state.strippedKeys = strippedAll;
            return attempt(n + 1);
          });
        }
        return attempt(0).then(function (r) {
          if (r && typeof r === 'object' && strippedAll.length) r.__zf23Stripped = strippedAll;
          return r;
        });
      };
      wrapped._zf23Wrapped = true;
      a.API[fn] = wrapped;
    });
  }

  /* ===== 关联附加信息白名单探测（只读）：fn_relation_extra_keys 可见键 ===== */
  function probeExtraKeys() {
    var a = api();
    if (!a || !a.API) return Promise.resolve(null);
    if (typeof a.API.relationExtraKeys !== 'function') return Promise.resolve(null);
    /* 产库白名单按类型返回；本批只关心「矛盾待裁决」是否已放行 verdict / verdict_at */
    var probeTypes = ['矛盾待裁决'];
    return Promise.all(probeTypes.map(function (t) {
      return a.API.relationExtraKeys(t).then(function (r) {
        /* 批次三一八（BUG-282）：fn_relation_extra_keys 产库实测返回纯字符串数组。
           旧写法先取 r.keys——数组的 .keys 是 Array.prototype.keys 方法（真值），
           于是 keys 落成函数体、indexOf 抛 TypeError 被 catch 吞掉：
           extraKeys[t] 存入函数（JSON 序列化显示为 {}）、verdictAllowed 永停 null，
           探测链路整体失效。判定必须先 Array.isArray；对象形态再确认 .keys/.items 确为数组。 */
        var keys = Array.isArray(r) ? r
          : (r && Array.isArray(r.keys) ? r.keys
          : (r && Array.isArray(r.items) ? r.items : null));
        if (keys) {
          state.extraKeys = state.extraKeys || {};
          state.extraKeys[t] = keys;
          if (t === '矛盾待裁决') {
            state.verdictAllowed = keys.indexOf('verdict') >= 0 && keys.indexOf('verdict_at') >= 0;
          }
        }
        return keys;
      }).catch(function () { return null; });
    })).then(function () {
      /* 探测落地后原地刷新静态注显隐（弹窗可能已开着；不重建容器、不动已填值） */
      refreshSqlOnlyNotes();
      return state.extraKeys;
    });
  }

  /* 批次三一八（BUG-282）：按探测结果原地切换静态注「（白名单待放开…）」显隐——
     放行（verdictAllowed===true）隐藏；未放行/未知保持显示（文案对这两种状态仍属实）。
     幂等：只改 display，不删节点，避免自激 MutationObserver。 */
  function refreshSqlOnlyNotes() {
    var hide = state.verdictAllowed === true;
    qa('.zf23-type-fields .zf23-sqlonly-note').forEach(function (em) {
      em.style.display = hide ? 'none' : '';
    });
  }

  /* ===== 字段化：sqlOnly 键在白名单未放行时先剥离并提示 =====
     只对「矛盾待裁决」类的 verdict / verdict_at 生效（产库实测其余六类白名单已放行）。 */
  function guardVerdictKeys(extra, els, type) {
    if (!extra) return extra;
    var t = type || '';
    if (t && t !== '矛盾待裁决') return extra;
    var has = Object.prototype.hasOwnProperty.call(extra, 'verdict') || Object.prototype.hasOwnProperty.call(extra, 'verdict_at');
    if (!has) return extra;
    if (state.verdictAllowed === true) return extra;
    if (state.verdictAllowed === false) {
      var kept = stripKeys(extra, ['verdict', 'verdict_at']);
      toast('裁决结论与裁决时间暂不落库（数据层白名单未放行，执行 SQL 补丁后自动生效）');
      return kept;
    }
    /* 未知：交给 API 层白名单错误兜底剥离 */
    return extra;
  }

  /* ===== 模块定义 ===== */
  ZM.define('it23', {
    init: function (api) {
      A = api;
      ensureStyle();
      if (!state.bound) {
        state.bound = true;
        /* 监听类型切换 → 字段注入 */;
        document.addEventListener('change', function (e) {
          var t = e.target;
          if (t && t.id === 'relationType') { injectTypeFields(); }
        }, true);
        /* 监听弹窗打开 → 字段注入 */;
        document.addEventListener('click', function (e) {
          var t = e.target;
          if (t && t.closest && t.closest('[data-open="relationModal"]')) {
            setTimeout(injectTypeFields, 50);
          }
        }, true);
      }
      patchApiWhitelist();
      probeExtraKeys();

      /* === 挂载 ZF_RL23 全局入口 === */
      window.ZF_RL23 = {
        /* mod-it14 委托点 1：构建 extra（字段化接管） */
        buildExtra: function () {
          var modal = q('#relationModal');
          if (!modal || modal.hidden) return {};
          var els = modalElsAug();
          return collectTypeExtra(els);
        },
        /* mod-it14 委托点 2：去重检测 */
        checkDuplicate: checkDuplicate,
        /* mod-it14 委托点 2b：去重三选弹窗（M4-F10） */
        showDupDialog: showDupDialog,
        /* mod-it14 委托点 3：字段化编辑弹窗预填 */
        prefillEdit: function (relation) {
          /* 记录当前编辑对象，供 collectEditExtra 定位类型（跨类型同名键不串味） */
          state.editingRelId = (relation && relation.id) || '';
          /* 弹窗已显示后再注入类型专属字段并预填 */
          setTimeout(function () { prefillTypeFields(relation); }, 20);
        },
        /* mod-it14 委托点 4：编辑保存时收集字段化 extra */
        collectEditExtra: function () {
          var editM = q('#zfRelEditModal');
          if (!editM || editM.hidden) return {};
          var extra = {};
          var confEl = q('#zfRelEditConf', editM);
          if (confEl && confEl.value) extra.confidence = confEl.value;
          /* 只收当前关联类型自己的字段 */
          var rel = (D().relations || []).filter(function (x) {
            return String(x.id) === String(state.editingRelId);
          })[0];
          var type = rel ? rel.type : '';
          var fields = TYPE_FIELDS[type] || [];
          fields.forEach(function (f) {
            var el = q('#zf23fld_' + f.key, editM);
            if (!el) return;
            var v = String(el.value || '').trim();
            if (v) extra[f.key] = v;
          });
          /* 旧 meta 保留（不因字段化改造丢历史补充信息） */
          var metaEl = q('#zfRelEditMeta', editM);
          if (metaEl) {
            var mv = String(metaEl.value || '').trim();
            if (mv && !extra.meta) extra.meta = mv;
          }
          return guardVerdictKeys(extra, null, type);
        },
        /* 杂项 */
        state: state,
        parseExtra: parseExtra
      };

      /* === 渲染钩子 === */
      ZM.on('render', function () {
        /* 批次三一八（BUG-282）：探测补发——模块 init 先于登录执行，init 期 probeExtraKeys
           被 guard() 的 AuthError 拦截且 .catch 吞掉，verdictAllowed 永停 null、探测链路不生效。
           登录后 boot→renderAll→emit('render') 必走到这里：对「未知」态幂等复探；
           探测失败（未登录/网络异常）保持 null，下一轮 render 再试（自愈，不刷屏——仅 null 态触发）。 */
        if (state.verdictAllowed === null) { probeExtraKeys(); }
        setTimeout(function () {
          try {
            markInvalidRelations();
            applyConfidenceBadges();
            applyFieldDisplay();
            applyConfidenceFilter();
            applyVerdictFilter();
            var pp = q('#page-relations');
            if (pp && !pp.hidden) renderFilterBar();
            patchExportMarkdown();
          } catch (e) { console.error('[mod-it23] render hook', e); }
        }, 30); /* 延后 30ms 确保 renderRelations 已完成 */
      });

      /* === 节点切换补注入（知识页卡片的关联区） === */
      document.addEventListener('zf:node-open', function () {
        setTimeout(function () {
          try {
            markInvalidRelations();
            applyConfidenceBadges();
            applyFieldDisplay();
          } catch (e) {}
        }, 100);
      });

      /* === MutationObserver 兜底 === */
      if (typeof MutationObserver !== 'undefined') {
        var timer = null;
        var obs = new MutationObserver(function () {
          if (timer) return;
          timer = setTimeout(function () {
            timer = null;
            try {
              markInvalidRelations();
              applyConfidenceBadges();
              applyFieldDisplay();
              if (!q('.zf23-filter-bar') && q('#page-relations') && !q('#page-relations').hidden) renderFilterBar();
            } catch (e) {}
          }, 80);
        });
        obs.observe(document.body, { childList: true, subtree: true });
      }

      if (ZM.ready) {
        setTimeout(function () {
          try { markInvalidRelations(); applyConfidenceBadges(); } catch (e) {}
        }, 100);
      }
    }
  });

  /* 冒烟探针 */;
  window.ZF_LK23 = {
    version: 'b73',
    state: state,
    markInvalid: markInvalidRelations,
    applyBadges: applyConfidenceBadges,
    injectFields: injectTypeFields,
    collectExtra: collectTypeExtra,
    applyFieldDisplay: applyFieldDisplay,
    prefillTypeFields: prefillTypeFields,
    bug179Phase: bug179Phase,
    stripKeys: stripKeys,
    rejectedKeys: rejectedKeys,
    checkDup: checkDuplicate,
    probeExtraKeys: probeExtraKeys,       /* 批次三一八（BUG-282）：冒烟复探入口 */
    refreshSqlOnlyNotes: refreshSqlOnlyNotes
  };
})();