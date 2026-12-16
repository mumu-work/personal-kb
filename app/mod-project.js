/* 知返 · M6 项目库前端（批次四十二）
   ------------------------------------------------------------------
   模块化纪律：本文件承载 M6 全部前端代码，app.js 只加一行自挂载注册。
   ★ 自挂载说明：模块化基座（#445 加载器）尚未上线，当前由 app.js 末尾一行
     <script src="app/mod-project.js"> 自挂载；基座上线后把那行换成基座注册即可，
     本文件对外只暴露 window.ZF_M6，不依赖其它模块的内部变量。
   ★ 数据层：读 v_projects / v_interview_relations / relations 只读；
     写全部走 SQL #17 的 fn_project_*（见 app/api.js 的 M6 段）。
     SQL #17 未交付的两处读口（结果逐条视图、项目→节点视图）按「视图优先 → 只读回落」兜底。
   ------------------------------------------------------------------ */
(function () {
  'use strict';

  function q(sel, root) { return (root || document).querySelector(sel); }
  function qa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function api() { return window.ZF_API; }
  function ui() { return window.ZF_UI || {}; }
  function toast(msg) {
    try { if (ui().toast) ui().toast(msg); } catch (e) { /* 无 UI 时静默 */ }
  }
  /* 服务端报错文案：PostgREST 的 message / details 优先，缺函数时给可读提示 */
  function serverMsg(e) {
    if (!e) return '未知错误';
    var m = e.message || String(e);
    if (e.code === 'PGRST202' || (e.status === 404)) return '接口未就绪（SQL #17 的项目函数尚未生效）';
    if (e.code === '42501' || e.status === 403) return '没有读取权限（RLS 未放通该视图）';
    return m;
  }
  function fmtDay(v) {
    if (!v) return '';
    var s = String(v).slice(0, 10);
    return s ? s.replace(/-/g, '-') : '';
  }
  /* timestamptz（面试场次 happened_at 等）必须按浏览器本地时区取日期，不能截 UTC 字符串前 10 位，
     否则东八区 00:00–07:59 的场次会显示成前一天（BUG-225 同源）；纯 date 列（YYYY-MM-DD）仍走 fmtDay */
  function fmtLocalDay(v) {
    if (!v) return '';
    var s = String(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    var d = new Date(s);
    if (isNaN(d.getTime())) return s.slice(0, 10);
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : '' + m) + '-' + (day < 10 ? '0' + day : '' + day);
  }
  function fmtRange(a, b) {
    var x = fmtDay(a), y = fmtDay(b);
    if (!x && !y) return '未填写';
    return (x || '未填') + ' ~ ' + (y || '未填');
  }
  function fmtDT(v) {
    if (!v) return '';
    var s = String(v).replace('T', ' ');
    return s.slice(0, 16);
  }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function nowIso() { return new Date().toISOString(); }
  function uuid() {
    try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

  /* ---------- 枚举（与 SQL #17 的 check 约束逐字一致） ---------- */
  var ROLES = ['个人独立负责', '本人主导协同', '参与或支持'];
  var LANDS = ['方案已提出', '方案通过评审', '已交接开发或实施', '已上线验收'];
  var NATURES = ['实测已验证', '团队共同成果', '规划测算值', '情景假设'];
  var REL_TYPES = ['上游依赖', '下游延伸', '对比辨析', '跨模块协同', '实战案例应用', '面试考察记录', '矛盾待裁决'];
  var UNLABELED = '未标注';

  function natureClass(n) {
    return n === '实测已验证' ? 'green' : n === '团队共同成果' ? 'blue'
      : n === '规划测算值' ? 'amber' : 'outline';
  }
  function roleClass(r) { return r === UNLABELED || !r ? 'outline' : 'outline'; }

  var M6 = {
    view: { kind: 'list', id: null },
    rows: [],          // v_projects 全量（含归档 / 已删除，前端按范围过滤）
    stats: null,
    filter: { role: '', landing: '', q: '', scope: 'active' },
    detail: null,
    nodeNames: {},     // node_id -> {number,title}
    styleReady: false
  };
  window.ZF_M6 = M6;

  /* ---------- 运行时样式（index.html 冻结，全部注入） ---------- */
  function m6Style() {
    if (q('#zfM6Style')) return;
    var st = document.createElement('style');
    st.id = 'zfM6Style';
    st.textContent = [
      'body .zf-m6-wrap{display:flex;flex-direction:column;gap:14px}',
      'body .zf-m6-toolbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center}',
      'body .zf-m6-toolbar select,body .zf-m6-toolbar input{height:36px;padding:0 10px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface,#fffefa);color:var(--text,#20302a);font:inherit;font-size:12.5px;min-width:0}',
      'body .zf-m6-toolbar .zf-m6-search{flex:1 1 220px;min-width:0}',
      'body .zf-m6-count{color:var(--muted,#7b8781);font-size:12px}',
      'body .zf-m6-count b{color:var(--text,#20302a);font-variant-numeric:tabular-nums}',
      'body .zf-m6-chip{display:inline-flex;align-items:center;justify-content:center;min-height:36px;padding:0 12px;border:1px solid var(--line,#e3e6df);border-radius:999px;background:var(--surface,#fffefa);color:var(--text-2,#42524c);font:inherit;font-size:12px;cursor:pointer}',
      'body .zf-m6-chip.on{border-color:var(--green,#1f6b4f);background:var(--green-soft,#e8f0eb);color:var(--green,#1f6b4f)}',
      'body .zf-m6-badge{display:inline-flex;align-items:center;gap:4px;padding:1px 8px;border-radius:999px;background:var(--surface-2,#f8f8f3);border:1px solid var(--line,#e3e6df);color:var(--text-2,#42524c);font-size:11px;line-height:1.75;white-space:nowrap}',
      'body .zf-m6-badge.green{background:var(--green-soft,#e8f0eb);border-color:var(--green,#1f6b4f);color:var(--green,#1f6b4f)}',
      'body .zf-m6-badge.amber{background:rgba(214,158,46,.12);border-color:rgba(214,158,46,.35);color:#8a5b00}',
      'body .zf-m6-badge.blue{background:rgba(46,110,190,.1);border-color:rgba(46,110,190,.3);color:#215a9c}',
      'body .zf-m6-badge.outline{background:transparent;border-style:dashed}',
      'body .zf-m6-badge.red{background:rgba(180,35,24,.08);border-color:rgba(180,35,24,.25);color:#a4221a}',
      /* 列表 */
      'body .zf-m6-head{display:grid;grid-template-columns:minmax(0,1.7fr) .8fr 1fr .85fr .85fr .7fr;gap:10px;padding:6px 12px;color:var(--muted,#7b8781);font-size:11px}',
      'body .zf-m6-row{display:grid;grid-template-columns:minmax(0,1.7fr) .8fr 1fr .85fr .85fr .7fr;gap:10px;align-items:center;padding:11px 12px;border:1px solid var(--line,#e3e6df);border-radius:12px;background:var(--surface,#fffefa);cursor:pointer;min-height:56px}',
      'body .zf-m6-row:hover,body .zf-m6-row:focus-within{border-color:var(--green,#1f6b4f)}',
      'body .zf-m6-row .zf-m6-name{min-width:0}',
      'body .zf-m6-row .zf-m6-name strong{display:block;font-size:13.5px;color:var(--text,#20302a);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      'body .zf-m6-row .zf-m6-badges{display:flex;gap:4px;flex-wrap:wrap;margin-top:4px}',
      'body .zf-m6-row .zf-m6-cell{font-size:12px;color:var(--text-2,#42524c);min-width:0;overflow-wrap:anywhere}',
      'body .zf-m6-row .zf-m6-cell small{display:block;color:var(--muted,#7b8781);font-size:10.5px;margin-top:2px}',
      /* 详情 */
      'body .zf-m6-detail{display:flex;flex-direction:column;gap:12px}',
      'body .zf-m6-sec{border:1px solid var(--line,#e3e6df);border-radius:14px;background:var(--surface,#fffefa);padding:14px 16px}',
      'body .zf-m6-sec h3{margin:0 0 10px;font-size:13px;color:var(--text,#20302a);display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      'body .zf-m6-sec h3 .zf-m6-badge{font-weight:400}',
      'body .zf-m6-kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}',
      'body .zf-m6-kv>div{min-width:0}',
      'body .zf-m6-kv span{display:block;color:var(--muted,#7b8781);font-size:11px}',
      'body .zf-m6-kv b{display:block;margin-top:2px;font-size:12.5px;color:var(--text,#20302a);font-weight:600;overflow-wrap:anywhere}',
      'body .zf-m6-kv b.muted{color:var(--muted,#9aa39d);font-weight:400}',
      'body .zf-m6-prose{margin:0;font-size:12.5px;line-height:1.85;color:var(--text-2,#42524c);white-space:pre-wrap;overflow-wrap:anywhere}',
      'body .zf-m6-empty{padding:20px;border:1px dashed var(--line,#e3e6df);border-radius:12px;text-align:center;color:var(--muted,#7b8781);font-size:12.5px;line-height:1.9}',
      'body .zf-m6-empty strong{display:block;color:var(--text,#20302a);font-size:13.5px;margin-bottom:4px}',
      'body .zf-m6-empty .zf-m6-acts{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:10px}',
      'body .zf-m6-item{display:flex;gap:10px;align-items:flex-start;padding:9px 0;border-bottom:1px dashed var(--line,#e3e6df)}',
      'body .zf-m6-item:last-child{border-bottom:0}',
      'body .zf-m6-item .zf-m6-itemmain{flex:1 1 auto;min-width:0}',
      'body .zf-m6-item .zf-m6-itemmain b{font-size:12.5px;color:var(--text,#20302a);overflow-wrap:anywhere}',
      'body .zf-m6-item .zf-m6-itemmain small{display:block;color:var(--muted,#7b8781);font-size:11px;margin-top:2px}',
      'body .zf-m6-item .zf-m6-itemmain p{margin:4px 0 0;font-size:12px;color:var(--text-2,#42524c);line-height:1.7}',
      'body .zf-m6-item .zf-m6-itemacts{display:flex;gap:6px;flex-shrink:0}',
      'body .zf-m6-btn{min-height:34px;padding:0 12px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface,#fffefa);color:var(--text-2,#42524c);font:inherit;font-size:12px;cursor:pointer}',
      'body .zf-m6-btn.primary{border-color:var(--green,#1f6b4f);background:var(--green,#1f6b4f);color:#fff}',
      'body .zf-m6-btn.danger{color:#a4221a;border-color:rgba(180,35,24,.3)}',
      'body .zf-m6-btn[disabled]{opacity:.45;cursor:not-allowed}',
      /* 表单 / 弹窗 */
      'body .zf-m6-field{display:flex;flex-direction:column;gap:5px;margin-bottom:10px}',
      'body .zf-m6-field>span{font-size:11.5px;color:var(--muted,#7b8781)}',
      'body .zf-m6-field input,body .zf-m6-field select,body .zf-m6-field textarea{width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface,#fffefa);color:var(--text,#20302a);font:inherit;font-size:12.5px}',
      'body .zf-m6-field textarea{min-height:70px;resize:vertical}',
      'body .zf-m6-grid2{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}',
      'body .zf-m6-formerr{margin:0 0 8px;padding:8px 10px;border-radius:9px;background:rgba(180,35,24,.07);color:#a4221a;font-size:12px}',
      'body .zf-m6-hint{color:var(--muted,#7b8781);font-size:11.5px;line-height:1.7}',
      'body .zf-m6-qlist{max-height:340px;overflow:auto;border:1px solid var(--line,#e3e6df);border-radius:10px;padding:4px 10px}',
      'body .zf-m6-qrow{display:flex;gap:8px;align-items:flex-start;padding:8px 0;border-bottom:1px dashed var(--line,#e3e6df)}',
      'body .zf-m6-qrow:last-child{border-bottom:0}',
      /* 窄屏（390px 优先）：列表两行堆叠、详情单列、触控 ≥44px */
      '@media (max-width:760px){',
      'body .zf-m6-head{display:none}',
      'body .zf-m6-row{grid-template-columns:1fr;gap:4px;padding:12px}',
      'body .zf-m6-row .zf-m6-cell{font-size:12px}',
      'body .zf-m6-row .zf-m6-cell.zf-m6-secondary{color:var(--muted,#7b8781);font-size:11.5px}',
      'body .zf-m6-grid2{grid-template-columns:1fr}',
      'body .zf-m6-btn,body .zf-m6-chip{min-height:44px}',
      'body .zf-m6-item{flex-direction:column;align-items:stretch}',
      'body .zf-m6-item .zf-m6-itemacts{flex-wrap:wrap}',
      'body .zf-m6-item .zf-m6-itemacts .zf-m6-btn{flex:1 1 auto}',
      '}'
    ].join('\n');
    document.head.appendChild(st);
  }


  /* ================= 一、列表页（M6-F01 / F03 / F06） ================= */

  function ensureListShell() {
    var page = q('#page-projects');
    if (!page) return null;
    var host = q('#zfM6List', page);
    if (host) return host;
    /* 冻结页里的演示控件与假数据入口一律在运行时收起，避免「看起来能点、其实点不动」 */
    var tb = q('.toolbar', page); if (tb) tb.hidden = true;
    var grid = q('#projectGrid', page); if (grid) grid.hidden = true;
    var note = q('.position-note', page); if (note) note.hidden = true;
    host = document.createElement('div');
    host.id = 'zfM6List';
    host.className = 'zf-m6-wrap';
    host.innerHTML = filterBarHtml() +
      '<div class="zf-m6-count" id="zfM6Count">正在读取…</div>' +
      '<div id="zfM6Rows"></div>';
    if (grid && grid.parentNode) grid.parentNode.insertBefore(host, grid);
    else page.appendChild(host);
    bindFilterBar(host);
    return host;
  }

  function optionList(items, current, allLabel) {
    var html = '<option value="">' + esc(allLabel) + '</option>';
    items.forEach(function (x) {
      html += '<option value="' + esc(x) + '"' + (x === current ? ' selected' : '') + '>' + esc(x) + '</option>';
    });
    return html;
  }

  function filterBarHtml() {
    var f = M6.filter;
    return '<div class="zf-m6-toolbar">' +
      '<select id="zfM6Role" aria-label="角色边界筛选">' + optionList(ROLES.concat([UNLABELED]), f.role, '全部角色边界') + '</select>' +
      '<select id="zfM6Land" aria-label="落地边界筛选">' + optionList(LANDS.concat([UNLABELED]), f.landing, '全部落地边界') + '</select>' +
      '<input class="zf-m6-search" id="zfM6Search" type="search" placeholder="搜索名称 / 公司 / 方案 / 产出物…" value="' + esc(f.q) + '">' +
      '<button type="button" class="zf-m6-chip' + (f.inclArchived ? ' on' : '') + '" data-zf-m6-act="toggle-archived">含归档</button>' +
      '<button type="button" class="zf-m6-chip' + (f.inclDeleted ? ' on' : '') + '" data-zf-m6-act="toggle-deleted">含已删除</button>' +
      '<button type="button" class="zf-m6-btn" data-zf-m6-act="new">+ 新建项目</button>' +
      /* BUG-275（批313）：反推入口常驻列表页工具栏，不再只在真空态渲染 */
      '<button type="button" class="zf-m6-btn" data-zf-m6-act="reverse">从面试问题反推项目</button>' +
      '</div>';
  }

  function bindFilterBar(host) {
    var role = q('#zfM6Role', host);
    var land = q('#zfM6Land', host);
    var search = q('#zfM6Search', host);
    if (role) role.addEventListener('change', function () { M6.filter.role = role.value; paintRows(); });
    if (land) land.addEventListener('change', function () { M6.filter.landing = land.value; paintRows(); });
    if (search) search.addEventListener('input', function () { M6.filter.q = search.value.trim(); paintRows(); });
  }

  function scopeRows() {
    var f = M6.filter;
    return (M6.rows || []).filter(function (p) {
      if (p.deleted_at && !f.inclDeleted) return false;
      if (p.archived_at && !p.deleted_at && !f.inclArchived && !f.inclDeleted) return false;
      return true;
    });
  }

  function matchFilters(p) {
    var f = M6.filter;
    var role = p.role_label || UNLABELED;
    var land = p.landing_label || UNLABELED;
    if (f.role && role !== f.role) return false;
    if (f.landing && land !== f.landing) return false;
    if (f.q) {
      var hay = [p.name, p.company, p.solution, p.deliverables, p.background, p.note, p.retrospect, p.progress_note]
        .join(' ').toLowerCase();
      if (hay.indexOf(f.q.toLowerCase()) < 0) return false;
    }
    return true;
  }

  function paintStats() {
    var page = q('#page-projects');
    var cards = qa('.metric-row .metric-card', page);
    var rows = M6.list || M6.rows || [];
    var active = rows.filter(function (p) { return !p.deleted_at && !p.archived_at; });
    var archived = rows.filter(function (p) { return !p.deleted_at && p.archived_at; });
    var deleted = rows.filter(function (p) { return !!p.deleted_at; });
    var landed = active.filter(function (p) { return p.landing_scope === '已上线验收'; });
    var nodeSum = active.reduce(function (s, p) { return s + num(p.related_node_count); }, 0);
    var st = M6.stats || {};
    var total = (st.total != null) ? num(st.total) : rows.length;
    if (cards[0]) {
      var s1 = q('strong', cards[0]); var m1 = q('small', cards[0]);
      if (s1) s1.textContent = String(total);
      if (m1) m1.textContent = '活跃 ' + active.length + ' · 归档 ' + archived.length + ' · 已删除 ' + deleted.length;
    }
    if (cards[1]) {
      var s2 = q('strong', cards[1]); var m2 = q('small', cards[1]);
      if (s2) s2.textContent = String(landed.length);
      if (m2) m2.textContent = '落地边界四档之一（只算活跃项目）';
    }
    if (cards[2]) {
      var s3 = q('strong', cards[2]); var m3 = q('small', cards[2]);
      if (s3) s3.textContent = String(nodeSum);
      if (m3) m3.textContent = '各项目关联条数合计（同一节点可被多项目引用）';
    }
  }

  function paintRows() {
    var box = q('#zfM6Rows');
    var counter = q('#zfM6Count');
    if (!box) return;
    var scoped = scopeRows();
    var hit = scoped.filter(matchFilters);
    if (counter) {
      counter.innerHTML = '筛出 <b>' + hit.length + '</b> / 共 <b>' + scoped.length + '</b>' +
        ((M6.rows || []).length !== scoped.length
          ? '<span style="margin-left:8px">（全部 ' + (M6.rows || []).length + ' 条，已按范围过滤）</span>' : '');
    }
    /* 真空态（库内一条项目都没有）：给两入口（M6-F11） */
    if (!(M6.rows || []).length) {
      box.innerHTML = '<div class="zf-m6-empty"><strong>还没有任何项目档案</strong>' +
        '项目库记录名称、公司、起止时间、角色边界、落地边界、量化结果与知识关联；没有真实数据时这里不摆示例档案。' +
        '<div class="zf-m6-acts">' +
        '<button type="button" class="zf-m6-btn primary" data-zf-m6-act="new">新建项目</button>' +
        '<button type="button" class="zf-m6-btn" data-zf-m6-act="reverse">从面试问题反推项目</button>' +
        '</div></div>';
      return;
    }
    if (!hit.length) {
      box.innerHTML = '<div class="zf-m6-empty"><strong>没有符合条件的项目</strong>' +
        '当前筛选：角色边界「' + esc(M6.filter.role || '全部') + '」· 落地边界「' + esc(M6.filter.landing || '全部') + '」' +
        (M6.filter.q ? ' · 关键词「' + esc(M6.filter.q) + '」' : '') +
        '<div class="zf-m6-acts"><button type="button" class="zf-m6-btn" data-zf-m6-act="clear-filter">清空筛选</button></div></div>';
      return;
    }
    var html = '<div class="zf-m6-head"><span>项目名称</span><span>公司 / 业务域</span><span>起止时间</span>' +
      '<span>角色边界</span><span>落地边界</span><span>关联知识数</span></div>';
    hit.forEach(function (p) {
      var natures = (p.result_natures || []).slice(0, 4);
      var badges = natures.map(function (n) {
        return '<span class="zf-m6-badge ' + natureClass(n) + '">' + esc(n) + '</span>';
      }).join('');
      html += '<div class="zf-m6-row" role="button" tabindex="0" data-zf-m6-open="' + esc(p.id) + '">' +
        '<div class="zf-m6-name"><strong>' + esc(p.name || '（未命名项目）') + '</strong>' +
        '<div class="zf-m6-badges">' +
        (num(p.result_count) > 0 ? badges + '<span class="zf-m6-badge">' + num(p.result_count) + ' 条结果</span>'
          : '<span class="zf-m6-badge outline">暂无量化结果</span>') +
        (p.archived_at ? '<span class="zf-m6-badge amber">已归档</span>' : '') +
        (p.deleted_at ? '<span class="zf-m6-badge red">已删除</span>' : '') +
        '</div></div>' +
        '<div class="zf-m6-cell zf-m6-secondary">' + esc(p.company || '未填写') + '<small>' + esc(p.progress || '') + '</small></div>' +
        '<div class="zf-m6-cell zf-m6-secondary">' + esc(fmtRange(p.start_date, p.end_date)) + '</div>' +
        '<div class="zf-m6-cell"><span class="zf-m6-badge ' + roleClass(p.role_label) + '">' + esc(p.role_label || UNLABELED) + '</span></div>' +
        '<div class="zf-m6-cell"><span class="zf-m6-badge ' + (p.landing_label === UNLABELED ? 'outline' : 'green') + '">' + esc(p.landing_label || UNLABELED) + '</span></div>' +
        '<div class="zf-m6-cell">' + num(p.related_node_count) + ' 节点<small>' + num(p.related_question_count) + ' 个问题引用</small></div>' +
        '</div>';
    });
    box.innerHTML = html;
  }

  function loadList() {
    var host = ensureListShell();
    if (!host) return Promise.resolve();
    var box = q('#zfM6Rows');
    if (box && !(M6.rows || []).length) box.innerHTML = '<div class="zf-m6-empty">正在读取项目…</div>';
    return Promise.all([
      api().projects(),
      api().projectStats().catch(function () { return null; })
    ]).then(function (r) {
      M6.rows = r[0] || [];
      M6.stats = r[1] || null;
      paintStats();
      paintRows();
    }).catch(function (e) {
      if (box) {
        box.innerHTML = '<div class="zf-m6-empty"><strong>项目库暂时读不到</strong>' +
          esc(serverMsg(e)) + '<div class="zf-m6-acts">' +
          '<button type="button" class="zf-m6-btn" data-zf-m6-act="reload">重试</button>' +
          '<button type="button" class="zf-m6-btn" data-zf-m6-act="new">新建项目</button></div></div>';
      }
      var counter = q('#zfM6Count'); if (counter) counter.textContent = '读取失败';
    });
  }


  /* ================= 二、详情页（M6-F02 / F04 / F06 / F08） ================= */

  function ensureDetailShell() {
    var page = q('#page-project-detail');
    if (!page) return null;
    var note = q('.position-note', page); if (note) note.hidden = true;
    var host = q('#zfM6Detail', page);
    if (!host) {
      host = document.createElement('div');
      host.id = 'zfM6Detail';
      host.className = 'zf-m6-detail';
      page.appendChild(host);
    }
    return host;
  }

  function detailActionsHtml(p) {
    if (!p) return '';
    var acts = '<button type="button" class="zf-m6-btn primary" data-zf-m6-act="edit" data-id="' + esc(p.id) + '">编辑档案</button>';
    if (p.deleted_at) {
      acts += '<button type="button" class="zf-m6-btn" data-zf-m6-act="restore" data-id="' + esc(p.id) + '">恢复项目</button>';
    } else {
      acts += '<button type="button" class="zf-m6-btn" data-zf-m6-act="archive" data-id="' + esc(p.id) + '" data-archived="' + (p.archived_at ? '1' : '0') + '">' +
        (p.archived_at ? '取消归档' : '归档项目') + '</button>';
      acts += '<button type="button" class="zf-m6-btn danger" data-zf-m6-act="delete" data-id="' + esc(p.id) + '">删除（30 天可恢复）</button>';
    }
    return acts;
  }

  function paintDetailActions(p) {
    var page = q('#page-project-detail');
    var box = q('.page-actions', page);
    if (!box) return;
    box.innerHTML = detailActionsHtml(p);
  }

  function openDetail(id) {
    if (!id) return;
    M6.view = { kind: 'detail', id: id };
    try {
      if (ui().navigate) ui().navigate('project-detail');
      history.replaceState(null, '', '#project-detail/' + id);
    } catch (e) { /* 路由失败也继续渲染 */ }
    loadDetail(id);
  }

  /* BUG-278（批316）：真实点击/键盘打开项目必须经 window.ZF_M6.openDetail 门面——
     mod-b302 在门面上包装 project_open 发射（fn_event_add）；bind() 直调闭包内私有
     openDetail 会绕过包装，导致真实点击路径事件不落库、「最近打开」栏不置首位
     （正控 window.ZF_M6.openDetail() 调用则正常）。门面未就位时回落私有实现，
     行为与改前等价；门面未被包装时 f === openDetail，调用同样等价。 */
  function openDetailViaFacade(id) {
    var f = window.ZF_M6 && window.ZF_M6.openDetail;
    if (typeof f === 'function') { f(id); return; }
    openDetail(id);
  }

  function nodeMap() {
    if (Object.keys(M6.nodeNames).length) return Promise.resolve(M6.nodeNames);
    return api().nodes().then(function (rows) {
      (rows || []).forEach(function (n) {
        M6.nodeNames[n.id] = { number: n.number || '', title: n.title || '' };
      });
      return M6.nodeNames;
    }).catch(function () { return M6.nodeNames; });
  }

  /* M6-F04：落地边界变更历史（v_events，action=project_landing_change，倒序）。
     * 读取失败返回 null（与真空历史 [] 区分，UI 给降级文案）。 */
  function landingHistory(id) {
    return api().read('v_events', 'select=*&object_type=eq.project&object_id=eq.' + encodeURIComponent(id) +
      '&action=eq.project_landing_change&order=created_at.desc&limit=100')
      .then(function (rows) { return rows || []; })
      .catch(function () { return null; });
  }

  function loadDetail(id) {
    var host = ensureDetailShell();
    if (!host) return Promise.resolve();
    host.innerHTML = '<div class="zf-m6-sec"><p class="zf-m6-prose">正在读取项目档案…</p></div>';
    return Promise.all([
      api().project(id),
      api().projectResults(id).catch(function () { return []; }),
      api().projectNodeLinks(id).catch(function () { return []; }),
      api().projectQuestionLinks(id).catch(function () { return []; }),
      landingHistory(id),
      nodeMap()
    ]).then(function (r) {
      var p = r[0];
      if (!p) {
        host.innerHTML = '<div class="zf-m6-empty"><strong>项目不存在或已被清理</strong>' +
          '项目可能已超过 30 天保留期并被物理清理。' +
          '<div class="zf-m6-acts"><button type="button" class="zf-m6-btn" data-zf-m6-act="back-list">返回项目列表</button></div></div>';
        return;
      }
      M6.detail = { project: p, results: r[1] || [], nodeLinks: r[2] || [], qLinks: r[3] || [], landingHistory: r[4] };
      var title = q('#projectPageTitle');
      if (title) title.textContent = p.name || '项目档案';
      paintDetailActions(p);
      host.innerHTML = detailHtml(p, M6.detail.results, M6.detail.nodeLinks, M6.detail.qLinks, M6.detail.landingHistory);
    }).catch(function (e) {
      host.innerHTML = '<div class="zf-m6-empty"><strong>项目档案读取失败</strong>' + esc(serverMsg(e)) +
        '<div class="zf-m6-acts"><button type="button" class="zf-m6-btn" data-zf-m6-act="reload-detail">重试</button>' +
        '<button type="button" class="zf-m6-btn" data-zf-m6-act="back-list">返回列表</button></div></div>';
    });
  }

  function kv(label, value, muted) {
    return '<div><span>' + esc(label) + '</span><b' + (muted || !value ? ' class="muted"' : '') + '>' +
      esc(value || '未填写') + '</b></div>';
  }

  function detailSec(title, extra, body) {
    return '<div class="zf-m6-sec"><h3>' + esc(title) + (extra || '') + '</h3>' + body + '</div>';
  }

  /* 落地边界历史行：detail.old_status/new_status（null=未标注），顶层 old_status 兜底 */
  function landingRowText(ev) {
    var d = ev && ev.detail && typeof ev.detail === 'object' ? ev.detail : {};
    var from = d.old_status != null ? d.old_status : (ev && ev.old_status != null ? ev.old_status : null);
    var to = d.new_status != null ? d.new_status : null;
    return esc(from == null ? UNLABELED : from) + ' → ' + esc(to == null ? UNLABELED : to);
  }

  function detailHtml(p, results, nodeLinks, qLinks, landingHist) {
    var html = '';
    /* ① 九项字段（M6-F02）：角色 / 落地 / 起止 / 业务背景 / 角色与职责 / 核心方案 / 关键产出物 / 推进进展 / 事后复盘 */
    html += detailSec('项目档案', '<span class="zf-m6-badge ' + (p.archived_at ? 'amber' : 'green') + '">' + esc(p.progress || '') + '</span>',
      '<div class="zf-m6-kv">' +
      kv('项目名称', p.name) + kv('公司 / 业务域', p.company) +
      kv('角色边界', p.role_label || UNLABELED) + kv('落地边界', p.landing_label || UNLABELED) +
      kv('起止时间', fmtRange(p.start_date, p.end_date)) +
      kv('最近更新', fmtDT(p.updated_at)) +
      '</div>');

    var blocks = [
      ['业务背景与痛点', p.background],
      ['角色与职责', p.responsibility],
      ['核心方案与取舍', p.solution],
      ['关键产出物', p.deliverables],
      ['推进进展', p.progress_note],
      ['事后复盘', p.retrospect]
    ];
    blocks.forEach(function (b) {
      html += detailSec(b[0], '', '<p class="zf-m6-prose' + (b[1] ? '' : ' muted') + '" style="' +
        (b[1] ? '' : 'color:var(--muted,#9aa39d)') + '">' + esc(b[1] || '未填写') + '</p>');
    });

    /* ② 落地边界：当前值 + 完整变更历史（M6-F04，v_events 倒序） */
    var landBody = '<div class="zf-m6-kv"><div><span>当前取值</span><b>' + esc(p.landing_label || UNLABELED) + '</b></div>' +
      '<div><span>最近一次变更</span><b' + (p.landing_changed_at ? '' : ' class="muted"') + '>' +
      esc(p.landing_changed_at ? fmtDT(p.landing_changed_at) : '暂无变更记录（未从未标注/其它档位切换过）') + '</b></div></div>';
    landBody += '<p class="zf-m6-hint" style="margin-top:10px"><b>变更历史' +
      (landingHist && landingHist.length ? '（共 ' + landingHist.length + ' 条）' : '') + '</b></p>';
    if (landingHist === null || landingHist === undefined) {
      landBody += '<p class="zf-m6-hint muted" style="margin-top:4px">变更历史暂时读取失败，请刷新重试；当前取值不受影响。</p>';
    } else if (!landingHist.length) {
      landBody += '<div class="zf-m6-empty" style="margin-top:6px"><strong>暂无变更历史</strong>该项目从未发生过落地边界切换（保持「' +
        esc(p.landing_label || UNLABELED) + '」）。</div>';
    } else {
      landingHist.forEach(function (ev) {
        landBody += '<div class="zf-m6-item"><div class="zf-m6-itemmain">' +
          '<b>' + landingRowText(ev) + '</b>' +
          '<small>' + esc(fmtDT(ev.created_at) || '时间未知') + '</small>' +
          '</div></div>';
      });
    }
    landBody += '<p class="zf-m6-hint" style="margin-top:8px">四档只能选其一；改动由 fn_project_upsert 写 events（object_type=project / project_landing_change），上方历史即按时间倒序从那里回读。</p>';
    html += detailSec('落地边界（四档互斥）',
      '<span class="zf-m6-badge green">当前 ' + esc(p.landing_label || UNLABELED) + '</span>', landBody);

    /* ③ 量化结果逐条（F06）：每条带性质文字徽标，多值并列、不做平均 */
    var resHtml = '';
    if (!results.length) {
      resHtml = '<div class="zf-m6-empty"><strong>暂无</strong>还没有量化结果条目；每条必须选一个数据性质，多条并列展示、不混算。</div>';
    } else {
      results.forEach(function (r) {
        resHtml += '<div class="zf-m6-item">' +
          '<div class="zf-m6-itemmain"><b>' + esc(r.metric || '（未命名指标）') + '</b>' +
          '<small>' + esc(r.baseline || '—') + ' → ' + esc(r.change || '—') + (r.basis ? ' · 依据：' + esc(r.basis) : '') + '</small>' +
          '</div><div class="zf-m6-itemacts">' +
          '<span class="zf-m6-badge ' + natureClass(r.nature) + '">' + esc(r.nature) + '</span>' +
          '<button type="button" class="zf-m6-btn" data-zf-m6-act="result-edit" data-id="' + esc(r.id) + '">编辑</button>' +
          '<button type="button" class="zf-m6-btn danger" data-zf-m6-act="result-del" data-id="' + esc(r.id) + '">删除</button>' +
          '</div></div>';
      });
    }
    var natureSet = (p.result_natures || []);
    html += detailSec('量化结果（逐条 · 数据性质文字标签）',
      '<span class="zf-m6-badge">' + num(p.result_count) + ' 条</span>' +
      natureSet.map(function (n) { return '<span class="zf-m6-badge ' + natureClass(n) + '">' + esc(n) + '</span>'; }).join(''),
      resHtml + '<div class="zf-m6-acts" style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">' +
      '<button type="button" class="zf-m6-btn primary" data-zf-m6-act="result-new">+ 新增结果条目</button></div>');

    /* ④ 项目 → 知识节点（F08 第一分区） */
    var nodeHtml = '';
    if (!nodeLinks.length) {
      nodeHtml = '<div class="zf-m6-empty"><strong>暂无</strong>这个项目还没有挂到任何知识节点。</div>';
    } else {
      nodeLinks.forEach(function (r) {
        var n = M6.nodeNames[r.to_node] || {};
        var label = (n.number ? n.number + ' ' : '') + (n.title || '(节点 ' + String(r.to_node).slice(0, 8) + ')');
        nodeHtml += '<div class="zf-m6-item"><div class="zf-m6-itemmain">' +
          '<b data-zf-m6-act="open-node" data-node="' + esc(r.to_node) + '" style="cursor:pointer;text-decoration:underline">' + esc(label) + '</b>' +
          '<small>' + esc(r.type || '—') + (r.note ? ' · ' + esc(r.note) : '') + '</small></div>' +
          '<div class="zf-m6-itemacts"><button type="button" class="zf-m6-btn danger" data-zf-m6-act="link-node-del" data-id="' + esc(r.id) + '">移除</button></div></div>';
      });
    }
    html += detailSec('用到的知识节点（项目 → 节点）',
      '<span class="zf-m6-badge">' + nodeLinks.length + ' 个</span>',
      nodeHtml + '<div class="zf-m6-acts" style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">' +
      '<button type="button" class="zf-m6-btn" data-zf-m6-act="link-node-new">+ 关联知识节点</button></div>');

    /* ⑤ 被引用的面试问题（F08 第二分区） */
    var qHtml = '';
    if (!qLinks.length) {
      qHtml = '<div class="zf-m6-empty"><strong>暂无</strong>还没有面试问题引用这个项目。</div>';
    } else {
      qLinks.forEach(function (r) {
        qHtml += '<div class="zf-m6-item"><div class="zf-m6-itemmain">' +
          '<b data-zf-m6-act="open-question" data-q="' + esc(r.question_id) + '" style="cursor:pointer;text-decoration:underline">' +
          '第 ' + esc(r.seq || '?') + ' 问 · ' + esc(r.question || '（无正文）') + '</b>' +
          '<small>' + esc(r.company || '') + (r.position ? ' · ' + esc(r.position) : '') +
          (r.happened_at ? ' · ' + esc(fmtLocalDay(r.happened_at)) : '') + ' · ' + esc(r.type || '') +
          (r.note ? ' · ' + esc(r.note) : '') + '</small></div>' +
          '<div class="zf-m6-itemacts"><button type="button" class="zf-m6-btn danger" data-zf-m6-act="link-q-del" data-id="' + esc(r.id) + '">移除</button></div></div>';
      });
    }
    html += detailSec('被引用的面试问题（问题 → 项目）',
      '<span class="zf-m6-badge">' + qLinks.length + ' 个</span>',
      qHtml);

    /* ⑥ SQL #18 待办占位（不伪造能力） */
    html += detailSec('待 SQL #18 的能力',
      '<span class="zf-m6-badge amber">未实现</span>',
      '<p class="zf-m6-hint">单项目导出（fn_project_export）与项目↔项目关联不在 SQL #17 范围内，本页只留占位、不提供按钮、不生成假文件。</p>');
    return html;
  }


  /* ================= 三、弹窗：新建/编辑档案、结果条目、关联节点、反推、确认 ================= */

  function modalEl(id) {
    var el = q('#' + id);
    if (el) return el;
    el = document.createElement('div');
    el.className = 'modal-backdrop';
    el.id = id;
    el.hidden = true;
    el.innerHTML = '<div class="modal wide" role="dialog" aria-modal="true">' +
      '<div class="modal-head"><h2></h2><button class="icon-btn small" data-zf-m6-close aria-label="关闭">×</button></div>' +
      '<div class="modal-body"></div><div class="modal-foot"></div></div>';
    document.body.appendChild(el);
    el.addEventListener('click', function (e) {
      /* 批次134 BUG-221：picker 挂起期命中遮罩的穿透点击不关弹窗（关闭按钮不受影响） */
      if (e.target === el && pickerSuppress()) return;
      if (e.target === el || e.target.closest('[data-zf-m6-close]')) closeModal(id);
    });
    return el;
  }

  function fillModal(id, title, body, foot) {
    var el = modalEl(id);
    q('h2', el).textContent = title;
    q('.modal-body', el).innerHTML = body;
    q('.modal-foot', el).innerHTML = foot;
    return el;
  }

  function openModal(id) {
    var el = q('#' + id);
    if (!el) return;
    el.hidden = false;
    var f = q('input, textarea, select', el);
    if (f) setTimeout(function () { try { f.focus(); } catch (e) {} }, 60);
  }

  /* 批次134 BUG-221：原生日期/时间 picker 气泡穿透点击守卫（状态机在 mod-core ZM.u）。
     守卫未装载（旧缓存组合）时返回 false = 维持修复前行为 */
  function pickerSuppress() {
    try {
      var U = window.ZF_MOD && window.ZF_MOD.u;
      return !!(U && U.pickerSuppressClick && U.pickerSuppressClick());
    } catch (e) { return false; }
  }

  function closeModal(id) {
    var el = q('#' + id);
    if (el) el.hidden = true;
  }

  function setVal(id, v) {
    var el = q('#' + id);
    if (el) el.value = (v == null ? '' : String(v));
  }
  function getVal(id) { var el = q('#' + id); return el ? String(el.value == null ? '' : el.value).trim() : ''; }
  function setMsg(id, msg) {
    var el = q('#' + id);
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  function field(label, inner) {
    return '<label class="zf-m6-field"><span>' + esc(label) + '</span>' + inner + '</label>';
  }

  var FORM_ID = 'zfM6FormModal';
  var editingId = null;

  function formBody(p) {
    p = p || {};
    return '<div class="zf-m6-formerr" id="zfM6FormErr" hidden></div>' +
      '<div class="zf-m6-grid2">' +
      field('项目名称（必填）', '<input id="zfM6FName" value="' + esc(p.name || '') + '" placeholder="例如：生产指标看板口径治理">') +
      field('公司 / 业务域', '<input id="zfM6FCompany" value="' + esc(p.company || '') + '" placeholder="例如：制造数字化">') +
      field('开始日期（必填）', '<input id="zfM6FStart" type="date" value="' + esc(fmtDay(p.start_date)) + '">') +
      field('结束日期（必填）', '<input id="zfM6FEnd" type="date" value="' + esc(fmtDay(p.end_date)) + '">') +
      field('角色边界（三档互斥）', '<select id="zfM6FRole">' + roleOptions(p.role_scope) + '</select>') +
      field('落地边界（四档互斥）', '<select id="zfM6FLand">' + landOptions(p.landing_scope) + '</select>') +
      '</div>' +
      field('业务背景与痛点', '<textarea id="zfM6FBackground" placeholder="为什么做，当前最关键的矛盾是什么？">' + esc(p.background || '') + '</textarea>') +
      field('角色与职责', '<textarea id="zfM6FResp" placeholder="你在这件事里具体负责什么？">' + esc(p.responsibility || '') + '</textarea>') +
      field('核心方案与取舍', '<textarea id="zfM6FSolution" placeholder="怎么做的，放弃了什么，为什么？">' + esc(p.solution || '') + '</textarea>') +
      field('关键产出物', '<textarea id="zfM6FDeliv" placeholder="交付了什么可被检查的东西？">' + esc(p.deliverables || '') + '</textarea>') +
      field('推进进展', '<textarea id="zfM6FProgress" placeholder="现在到哪一步了？">' + esc(p.progress_note || '') + '</textarea>') +
      field('事后复盘', '<textarea id="zfM6FRetro" placeholder="事后回看，哪些判断对/错，下次怎么改？">' + esc(p.retrospect || '') + '</textarea>') +
      '<p class="zf-m6-hint">角色边界与落地边界都可以留空（留空即「未标注」）；起始日期不能晚于结束日期。</p>';
  }

  function roleOptions(cur) {
    var html = '<option value="">未标注</option>';
    ROLES.forEach(function (r) {
      html += '<option value="' + esc(r) + '"' + (cur === r ? ' selected' : '') + '>' + esc(r) + '</option>';
    });
    return html;
  }
  function landOptions(cur) {
    var html = '<option value="">未标注</option>';
    LANDS.forEach(function (r) {
      html += '<option value="' + esc(r) + '"' + (cur === r ? ' selected' : '') + '>' + esc(r) + '</option>';
    });
    return html;
  }

  function openForm(id) {
    editingId = id || null;
    var p = null;
    if (id) {
      if (M6.detail && M6.detail.project && M6.detail.project.id === id) p = M6.detail.project;
      else p = (M6.rows || []).filter(function (x) { return x.id === id; })[0] || null;
    }
    fillModal(FORM_ID, id ? '编辑项目档案' : '新建项目档案', formBody(p || {}),
      '<button type="button" class="zf-m6-btn" data-zf-m6-close>取消</button>' +
      '<button type="button" class="zf-m6-btn primary" id="zfM6FormSubmit">' + (id ? '保存' : '创建项目') + '</button>');
    setMsg('zfM6FormErr', '');
    openModal(FORM_ID);
    var btn = q('#zfM6FormSubmit');
    if (btn) btn.onclick = submitForm;
  }

  function submitForm() {
    var btn = q('#zfM6FormSubmit');
    var name = getVal('zfM6FName');
    var start = getVal('zfM6FStart');
    var end = getVal('zfM6FEnd');
    setMsg('zfM6FormErr', '');
    if (!name) { setMsg('zfM6FormErr', '项目名称必填'); try { q('#zfM6FName').focus(); } catch (e) {} return; }
    /* BUG-238（批135）：M6-F02 两日期必填闸原生落到表单同文件——mod-m6 的 projectUpsert 包装
       在 ZF_MOD_FILES 顺序链中段挂载，首次打开表单保存存在时序真空（首存放行、次存拦截）；
       此处校验与表单同生同灭，不依赖任何模块挂载时序；mod-m6 包装保留为统一兜底闸门。 */
    if (!start || !end) {
      setMsg('zfM6FormErr', '开始日期与结束日期均为必填（M6-F02）：请补全两个日期后再保存');
      try { q(!start ? '#zfM6FStart' : '#zfM6FEnd').focus(); } catch (e) {}
      return;
    }
    if (start && end && start > end) {
      setMsg('zfM6FormErr', '起始日期不能晚于结束日期（' + start + ' > ' + end + '）');
      try { q('#zfM6FStart').focus(); } catch (e) {}
      return;
    }
    var payload = {
      name: name,
      company: getVal('zfM6FCompany'),
      start_date: start,
      end_date: end,
      role_scope: getVal('zfM6FRole'),
      landing_scope: getVal('zfM6FLand'),
      background: getVal('zfM6FBackground'),
      responsibility: getVal('zfM6FResp'),
      solution: getVal('zfM6FSolution'),
      deliverables: getVal('zfM6FDeliv'),
      progress_note: getVal('zfM6FProgress'),
      retrospect: getVal('zfM6FRetro')
    };
    if (editingId) payload.id = editingId;
    else payload.client_request_id = uuid();
    if (btn) { btn.disabled = true; btn.textContent = '提交中…'; }
    api().projectUpsert(payload).then(function (row) {
      closeModal(FORM_ID);
      toast(editingId ? '项目档案已保存' : '项目已创建');
      var newId = row && row.id ? row.id : editingId;
      return loadList().then(function () {
        if (newId) openDetail(newId);
      });
    }).catch(function (e) {
      setMsg('zfM6FormErr', serverMsg(e));
    }).then(function () {
      if (btn) { btn.disabled = false; btn.textContent = editingId ? '保存' : '创建项目'; }
    });
  }

  /* ---------- 量化结果条目 ---------- */
  var RES_ID = 'zfM6ResModal';
  var resEditingId = null;

  function openResultForm(row) {
    resEditingId = row && row.id ? row.id : null;
    var r = row || {};
    var natureOpts = NATURES.map(function (n) {
      return '<option value="' + esc(n) + '"' + (r.nature === n ? ' selected' : '') + '>' + esc(n) + '</option>';
    }).join('');
    fillModal(RES_ID, resEditingId ? '编辑结果条目' : '新增结果条目',
      '<div class="zf-m6-formerr" id="zfM6ResErr" hidden></div>' +
      field('指标名（必填）', '<input id="zfM6RcMetric" value="' + esc(r.metric || '') + '" placeholder="例如：口径不一致项闭环率">') +
      '<div class="zf-m6-grid2">' +
      field('基线 / 现状', '<input id="zfM6RcBase" value="' + esc(r.baseline || '') + '" placeholder="改进前是什么样">') +
      field('变化 / 结果', '<input id="zfM6RcChange" value="' + esc(r.change || '') + '" placeholder="改进后是什么样">') +
      '</div>' +
      field('依据 / 验证方法', '<input id="zfM6RcBasis" value="' + esc(r.basis || '') + '" placeholder="用什么数据、怎么验证的">') +
      field('数据性质（必填 · 四选一）', '<select id="zfM6RcNature">' + natureOpts + '</select>') +
      '<p class="zf-m6-hint">数据性质是逐条的，多条结果各标各的，页面不做平均或汇总比率。</p>',
      '<button type="button" class="zf-m6-btn" data-zf-m6-close>取消</button>' +
      '<button type="button" class="zf-m6-btn primary" id="zfM6ResSubmit">保存</button>');
    setMsg('zfM6ResErr', '');
    openModal(RES_ID);
    var btn = q('#zfM6ResSubmit');
    if (btn) btn.onclick = submitResult;
  }

  function submitResult() {
    var btn = q('#zfM6ResSubmit');
    var pid = M6.detail && M6.detail.project ? M6.detail.project.id : M6.view.id;
    var metric = getVal('zfM6RcMetric');
    var nature = getVal('zfM6RcNature');
    setMsg('zfM6ResErr', '');
    if (!metric) { setMsg('zfM6ResErr', '指标名必填'); return; }
    if (!nature) { setMsg('zfM6ResErr', '数据性质必填（四选一）'); return; }
    var payload = {
      metric: metric, nature: nature,
      baseline: getVal('zfM6RcBase'), change: getVal('zfM6RcChange'), basis: getVal('zfM6RcBasis')
    };
    if (resEditingId) payload.id = resEditingId;
    else payload.project_id = pid;
    if (btn) btn.disabled = true;
    api().projectResultUpsert(payload).then(function () {
      closeModal(RES_ID);
      toast(resEditingId ? '结果条目已保存' : '结果条目已新增');
      return loadDetail(pid).then(loadList);
    }).catch(function (e) {
      setMsg('zfM6ResErr', serverMsg(e));
    }).then(function () { if (btn) btn.disabled = false; });
  }

  /* ---------- 关联知识节点 ---------- */
  var LINK_ID = 'zfM6LinkModal';

  function openLinkForm() {
    var pid = M6.detail && M6.detail.project ? M6.detail.project.id : M6.view.id;
    if (!pid) return;
    var host = modalEl(LINK_ID);
    q('h2', host).textContent = '关联知识节点';
    q('.modal-body', host).innerHTML = '<div class="zf-m6-formerr" id="zfM6LinkErr" hidden></div>' +
      '<p class="zf-m6-hint" id="zfM6LinkLoad">正在读取节点…</p>' +
      '<div id="zfM6LinkFields" hidden>' +
      field('知识节点（必选）', '<select id="zfM6LNode"></select>') +
      field('关联类型（七选一）', '<select id="zfM6LType">' +
        REL_TYPES.map(function (t) { return '<option value="' + esc(t) + '">' + esc(t) + '</option>'; }).join('') + '</select>') +
      field('一句话说明（必填）', '<textarea id="zfM6LNote" placeholder="这个项目用到了这个节点的什么？"></textarea>') +
      '</div>';
    q('.modal-foot', host).innerHTML = '<button type="button" class="zf-m6-btn" data-zf-m6-close>取消</button>' +
      '<button type="button" class="zf-m6-btn primary" id="zfM6LinkSubmit" disabled>建立关联</button>';
    setMsg('zfM6LinkErr', '');
    openModal(LINK_ID);
    nodeMap().then(function () { return api().nodes().catch(function () { return []; }); }).then(function (rows) {
      var sel = q('#zfM6LNode');
      if (!sel) return;
      var html = '';
      (rows || []).forEach(function (n) {
        html += '<option value="' + esc(n.id) + '">' + esc((n.number ? n.number + ' ' : '') + (n.title || '')) + '</option>';
      });
      sel.innerHTML = html || '<option value="">（没有可用节点）</option>';
      var load = q('#zfM6LinkLoad'); if (load) load.hidden = true;
      q('#zfM6LinkFields').hidden = false;
      var btn = q('#zfM6LinkSubmit');
      if (btn) { btn.disabled = !html; btn.onclick = submitLink; }
    }).catch(function (e) {
      setMsg('zfM6LinkErr', serverMsg(e));
    });
  }

  function submitLink() {
    var pid = M6.detail && M6.detail.project ? M6.detail.project.id : M6.view.id;
    var nodeId = getVal('zfM6LNode');
    var type = getVal('zfM6LType');
    var note = getVal('zfM6LNote');
    setMsg('zfM6LinkErr', '');
    if (!nodeId) { setMsg('zfM6LinkErr', '请选择知识节点'); return; }
    if (!note) { setMsg('zfM6LinkErr', '关联说明必填（服务端 fn_project_link_node 同样强制）'); return; }
    var btn = q('#zfM6LinkSubmit'); if (btn) btn.disabled = true;
    api().projectLinkNode(pid, nodeId, type, note).then(function (row) {
      closeModal(LINK_ID);
      toast(row && row.duplicate ? '这条关联已存在，未重复写入' : '已建立项目→节点关联');
      return Promise.all([loadDetail(pid), loadList()]);
    }).catch(function (e) {
      setMsg('zfM6LinkErr', serverMsg(e));
    }).then(function () { if (btn) btn.disabled = false; });
  }

  /* ---------- 确认弹窗（不用原生 confirm，避免自动化里被默认取消） ---------- */
  var CONF_ID = 'zfM6ConfirmModal';
  var confirmCb = null;

  function askConfirm(text, okLabel, cb, danger) {
    confirmCb = cb;
    fillModal(CONF_ID, '请确认', '<div class="zf-m6-formerr" id="zfM6ConfErr" hidden></div>' +
      '<p class="zf-m6-prose">' + esc(text) + '</p>',
      '<button type="button" class="zf-m6-btn" data-zf-m6-close>取消</button>' +
      '<button type="button" class="zf-m6-btn ' + (danger ? 'danger' : 'primary') + '" id="zfM6ConfOk">' + esc(okLabel || '确认') + '</button>');
    setMsg('zfM6ConfErr', '');
    openModal(CONF_ID);
    var btn = q('#zfM6ConfOk');
    if (btn) {
      btn.onclick = function () {
        var cbOnce = confirmCb; confirmCb = null;
        if (btn) btn.disabled = true;
        try { if (cbOnce) cbOnce(function (msg) { setMsg('zfM6ConfErr', msg); if (btn) btn.disabled = false; }); }
        catch (e) { setMsg('zfM6ConfErr', String(e.message || e)); if (btn) btn.disabled = false; }
      };
    }
  }

  /* ================= 三、F11 从面试问题反推项目 ================= */
  var RV_ID = 'zfM6ReverseModal';

  function openReverse() {
    var host = modalEl(RV_ID);
    q('h2', host).textContent = '从面试问题反推项目';
    q('.modal-body', host).innerHTML = '<div class="zf-m6-formerr" id="zfM6RvErr" hidden></div>' +
      '<p class="zf-m6-hint" id="zfM6RvLoad">正在读取面试问题…</p>' +
      '<div id="zfM6RvBody" hidden>' +
      '<p class="zf-m6-hint">按「尚未归属项目 / 已关联项目」两组列出面试问题（数据来自 v_interview_questions 对照 v_interview_relations 的项目端点）。' +
      '选中一条 → 填项目名称 → 一次建成「项目档案 + 问题→项目关联」；已关联其他项目的问题也可以再挂到新项目。</p>' +
      '<div id="zfM6RvList"></div>' +
      field('项目名称（必填）', '<input id="zfM6RvName" placeholder="例如：江门工厂装配线节拍优化">') +
      field('关联说明（必填）', '<textarea id="zfM6RvNote" placeholder="这道题为什么归到这个项目？"></textarea>') +
      '</div>';
    q('.modal-foot', host).innerHTML = '<button type="button" class="zf-m6-btn" data-zf-m6-close>取消</button>' +
      '<button type="button" class="zf-m6-btn primary" id="zfM6RvSubmit" disabled>建项目并关联</button>';
    setMsg('zfM6RvErr', '');
    openModal(RV_ID);
    /* BUG-275（批313）：数据源改分组口径——已关联 + 未关联都列出，不再只给 orphan 集合；
       projectReverseQuestions 缺席（旧缓存 api.js）时回落 orphan 口径，界面不失效。 */
    var fetchGroups = api().projectReverseQuestions ? api().projectReverseQuestions(120) :
      api().projectOrphanQuestions(120).then(function (rows) { return { orphan: rows || [], linked: [] }; });
    fetchGroups.then(function (g) {
      var load = q('#zfM6RvLoad'); if (load) load.hidden = true;
      var body = q('#zfM6RvBody'); if (body) body.hidden = false;
      var list = q('#zfM6RvList');
      if (!list) return;
      var orphan = (g && g.orphan) || [], linked = (g && g.linked) || [];
      if (!orphan.length && !linked.length) {
        list.innerHTML = '<div class="zf-m6-empty" style="padding:14px"><strong>面试库还是空的</strong>' +
          '先去面试库录入问题，再回来反推。</div>';
        return;
      }
      var pname = {};
      (M6.rows || []).forEach(function (p) { if (p && p.id) pname[p.id] = p.name || '（未命名项目）'; });
      var firstDone = false;
      var rvRow = function (r, withProjects) {
        var ck = !firstDone ? ' checked' : ''; firstDone = true;
        var proj = '';
        if (withProjects) {
          var pids = r.linked_projects || [];
          var names = pids.map(function (pid) { return pname[pid] || null; }).filter(Boolean);
          proj = '<small>已关联：' + (names.length ? esc(names.join('、')) : esc(String(pids.length) + ' 个项目')) + '</small>';
        }
        return '<label class="zf-m6-pick"><input type="radio" name="zfM6RvPick" value="' + esc(r.id) + '"' + ck + '>' +
          '<span><b>' + esc(r.seq || '') + '</b> ' + esc(r.question || '') +
          '<small>' + esc([r.company, r.position, r.round].filter(Boolean).join(' · ')) + '</small>' + proj + '</span></label>';
      };
      var grp = function (title, rows, withProjects, emptyNote) {
        return '<div class="zf-m6-rvgrp" style="margin:10px 0 4px"><strong>' + esc(title) + '（' + rows.length + '）</strong></div>' +
          (rows.length ? rows.map(function (r) { return rvRow(r, withProjects); }).join('')
            : '<p class="zf-m6-hint" style="margin:2px 0 8px">' + esc(emptyNote) + '</p>');
      };
      list.innerHTML =
        grp('尚未归属项目的面试问题', orphan, false, '所有面试问题都已挂到项目。') +
        grp('已关联项目的面试问题', linked, true, '还没有问题挂到项目。');
      var btn = q('#zfM6RvSubmit'); if (btn) btn.disabled = false;
    }).catch(function (e) {
      var load = q('#zfM6RvLoad'); if (load) { load.textContent = '读取失败：' + serverMsg(e); }
      setMsg('zfM6RvErr', serverMsg(e));
    });
    var btn = q('#zfM6RvSubmit');
    if (btn) btn.onclick = submitReverse;
  }

  function submitReverse() {
    var pick = q('input[name="zfM6RvPick"]:checked');
    var name = getVal('zfM6RvName');
    var note = getVal('zfM6RvNote');
    setMsg('zfM6RvErr', '');
    if (!pick) { setMsg('zfM6RvErr', '请选择一条面试问题'); return; }
    if (!name) { setMsg('zfM6RvErr', '项目名称必填（服务端 fn_project_upsert 同样强制）'); return; }
    if (!note) { setMsg('zfM6RvErr', '关联说明必填（服务端 fn_project_link_node 同样强制）'); return; }
    var btn = q('#zfM6RvSubmit'); if (btn) btn.disabled = true;
    var pid = null;
    api().projectUpsert({ name: name, client_request_id: uuid() }).then(function (row) {
      pid = row && row.id;
      if (!pid) throw new Error('项目已建但没拿到 id，请刷新列表确认');
      return api().projectLinkQuestion(pick.value, pid, '实战案例应用', note);
    }).then(function () {
      closeModal(RV_ID);
      toast('已建项目「' + name + '」并关联这道面试题');
      return loadList().then(function () { if (pid) openDetail(pid); });
    }).catch(function (e) {
      setMsg('zfM6RvErr', serverMsg(e) + (pid ? '（项目已创建，可到项目库补关联）' : ''));
    }).then(function () {
      var b = q('#zfM6RvSubmit'); if (b) b.disabled = false;
    });
  }

  /* ---------- 问题页「关联项目」（M6-F08 反向入口） ---------- */
  var QL_ID = 'zfM6QLinkModal';

  function openLinkQuestion(qid) {
    if (!qid) return;
    var host = modalEl(QL_ID);
    q('h2', host).textContent = '把这道面试题关联到项目';
    q('.modal-body', host).innerHTML = '<div class="zf-m6-formerr" id="zfM6QLErr" hidden></div>' +
      field('项目（必选）', '<select id="zfM6QLProj"></select>') +
      field('关联类型（七选一）', '<select id="zfM6QLType">' +
        REL_TYPES.map(function (t) {
          return '<option value="' + esc(t) + '"' + (t === '实战案例应用' ? ' selected' : '') + '>' + esc(t) + '</option>';
        }).join('') + '</select>') +
      field('关联说明（必填）', '<textarea id="zfM6QLNote" placeholder="这道题和这个项目的关系"></textarea>');
    q('.modal-foot', host).innerHTML = '<button type="button" class="zf-m6-btn" data-zf-m6-close>取消</button>' +
      '<button type="button" class="zf-m6-btn primary" id="zfM6QLSubmit">建立关联</button>';
    setMsg('zfM6QLErr', '');
    openModal(QL_ID);
    var sel = q('#zfM6QLProj');
    var paint = function (rows) {
      if (!sel) return;
      sel.innerHTML = (rows || []).filter(function (p) { return !p.deleted_at; })
        .map(function (p) {
          return '<option value="' + esc(p.id) + '">' + esc(p.name || '（未命名项目）') +
            (p.company ? ' · ' + esc(p.company) : '') + '</option>';
        }).join('') || '<option value="">（还没有项目，先去新建）</option>';
    };
    if ((M6.rows || []).length) paint(M6.rows);
    else api().projects().then(paint).catch(function (e) { setMsg('zfM6QLErr', serverMsg(e)); });
    var btn = q('#zfM6QLSubmit');
    if (btn) btn.onclick = function () { submitLinkQuestion(qid); };
  }

  function submitLinkQuestion(qid) {
    var pid = getVal('zfM6QLProj');
    var type = getVal('zfM6QLType') || '实战案例应用';
    var note = getVal('zfM6QLNote');
    note = String(note == null ? '' : note).trim();
    setMsg('zfM6QLErr', '');
    if (!pid) { setMsg('zfM6QLErr', '请选择项目'); return; }
    /* BUG-193：服务端 fn_project_link_question 强制关联说明非空；这里同生同灭地先拦，
       避免请求发出后被拒（也避免「对象已创建/关联半成品」之类的二次补录）。 */
    if (!note) {
      setMsg('zfM6QLErr', '关联说明必填（服务端 fn_project_link_question 同样强制）');
      try { q('#zfM6QLNote').focus(); } catch (e) {}
      return;
    }
    var btn = q('#zfM6QLSubmit'); if (btn) btn.disabled = true;
    api().projectLinkQuestion(qid, pid, type, note).then(function (row) {
      closeModal(QL_ID);
      toast(row && row.duplicate ? '这条关联已存在，未重复写入' : '已关联到项目');
      if (window.ZF_M7 && window.ZF_M7.refresh) window.ZF_M7.refresh();
      return loadList();
    }).catch(function (e) {
      setMsg('zfM6QLErr', serverMsg(e));
    }).then(function () { var b = q('#zfM6QLSubmit'); if (b) b.disabled = false; });
  }

  /* ---------- 接管冻结页的「创建项目」假写入（index.html:1691 只往 #projectGrid 插假卡片） ---------- */
  function submitLegacyNewProject() {
    var nameEl = q('#newProjectName');
    var name = nameEl ? String(nameEl.value || '').trim() : '';
    if (!name) { toast('请填写项目名称'); if (nameEl) nameEl.focus(); return; }
    var dates = qa('#newProjectModal input[type="date"]');
    var payload = {
      name: name,
      client_request_id: uuid(),
      company: (q('#newProjectCompany') || {}).value || null,
      role_scope: (q('#newProjectRole') || {}).value || null,
      landing_scope: (q('#newProjectPhase') || {}).value || null,
      start_date: dates[0] && dates[0].value ? dates[0].value : null,
      end_date: dates[1] && dates[1].value ? dates[1].value : null,
      background: (q('#newProjectDesc') || {}).value || null
    };
    if (payload.start_date && payload.end_date && payload.start_date > payload.end_date) {
      toast('起始日期不能晚于结束日期');
      return;
    }
    var btn = q('#saveNewProjectBtn'); if (btn) btn.disabled = true;
    api().projectUpsert(payload).then(function (row) {
      if (ui().closeModals) ui().closeModals();
      toast('项目档案已创建（已写入 projects 表）');
      if (nameEl) nameEl.value = '';
      var desc = q('#newProjectDesc'); if (desc) desc.value = '';
      return loadList().then(function () { if (row && row.id) openDetail(row.id); });
    }).catch(function (e) {
      toast('创建失败：' + serverMsg(e));
    }).then(function () { if (btn) btn.disabled = false; });
  }

  /* ================= 四、F08 双向一致：节点页「★ 关联项目」 ================= */
  M6.qRels = M6.qRels || {};
  /* BUG-244（批次250）：分流时同步留存节点行，供 m6QGroupPaint 修 M7 分区标题计数（节点+项目）与空态口径 */
  M6.qNodeRels = M6.qNodeRels || {};

  function projectNameOf(id, cb) {
    var hit = (M6.rows || []).filter(function (p) { return p.id === id; })[0];
    if (hit) { cb(hit); return; }
    api().projects().then(function (rows) {
      M6.rows = M6.rows && M6.rows.length ? M6.rows : (rows || []);
      var p = (rows || []).filter(function (x) { return x.id === id; })[0];
      cb(p || null);
    }).catch(function () { cb(null); });
  }

  function m6NodeGroupPaint(nodeId) {
    var box = q('#block-relations');
    if (!nodeId || !box || !api() || !api().nodeProjectLinks) return;
    var old = q('#zfM6NodeGroup');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var host = document.createElement('div');
    host.id = 'zfM6NodeGroup';
    host.className = 'zf-m6-sec zf-m6-nodegrp';
    host.innerHTML = '<h3>★ 关联项目<span class="zf-m6-badge">读取中</span></h3>';
    var anchor = q('#zoM7NodeGroup', box);
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(host, anchor.nextSibling);
    else {
      var grid = q('.relation-grid', box);
      if (grid && grid.parentNode) grid.parentNode.insertBefore(host, grid.nextSibling);
      else box.appendChild(host);
    }
    api().nodeProjectLinks(nodeId).then(function (rows) {
      var list = rows || [];
      var head = '<h3>★ 关联项目<span class="zf-m6-badge">' + list.length + ' 个项目</span>' +
        '<button type="button" class="zf-m6-btn" style="margin-left:auto" data-zf-m6-act="new">+ 新建项目</button></h3>';
      if (!list.length) {
        host.innerHTML = head + '<p class="zf-m6-prose">还没有项目把本节点作为关联目标。到项目详情页「关联知识节点」里加上本节点，这里会同步出现。</p>';
        return;
      }
      var html = head + '<div class="zf-m6-nodelist">';
      var missing = false;
      list.forEach(function (r) {
        var hit = (M6.rows || []).filter(function (p) { return p.id === r.from_node; })[0];
        if (!hit) missing = true;
        html += '<div class="zf-m6-noderow">' +
          '<b class="zf-m6-linkname" data-zf-m6-open="' + esc(r.from_node) + '">' + esc((hit && hit.name) || '（项目名待同步）') + '</b>' +
          '<span class="zf-m6-badge">' + esc(r.type || '未填类型') + '</span>' +
          (r.note ? '<span class="zf-m6-note">' + esc(r.note) + '</span>' : '') +
          '<button type="button" class="zf-m6-btn danger" data-zf-m6-act="node-link-del" data-id="' + esc(r.id) + '" data-node="' + esc(nodeId) + '">移除</button>' +
          '</div>';
      });
      host.innerHTML = html + '</div>';
      /* 只在真的有项目名缺失时才补一遍（否则会自递归重绘） */
      if (missing) {
        (list || []).forEach(function (r) { projectNameOf(r.from_node, function () {}); });
        setTimeout(function () {
          if (q('#zfM6NodeGroup') && M6.rows && M6.rows.length) m6NodeGroupPaint(nodeId);
        }, 0);
      }
    }).catch(function (e) {
      host.innerHTML = '<h3>★ 关联项目</h3><p class="zf-m6-prose">读取失败：' + esc(serverMsg(e)) + '</p>';
    });
  }

  /* ================= 五、F08 问题页「★ 项目关联」 ================= */
  /* v_interview_relations 里 project 端点的行 node_id 为空，M7 的问题页会把它们当节点渲染成 "null"。
     这里包一层：交给 M7 的只保留节点行，项目行收进 M6.qRels 由本模块自己渲染成一组。 */
  function wrapIvRelations() {
    var A = api();
    if (!A || !A.ivRelationsByQuestion || A.__zfM6Wrapped) return;
    var orig = A.ivRelationsByQuestion.bind(A);
    A.ivRelationsByQuestion = function (qid) {
      return orig(qid).then(function (rows) {
        var all = rows || [];
        M6.qRels[String(qid)] = all.filter(function (r) { return r.project_id; });
        M6.qNodeRels[String(qid)] = all.filter(function (r) { return !r.project_id; });
        return all.filter(function (r) { return !r.project_id; });
      });
    };
    A.__zfM6Wrapped = true;
  }

  function m6QGroupPaint() {
    var host = q('#zoIvQWrap');
    if (!host) return;
    var st = (window.ZF_M7 && window.ZF_M7._state) || null;
    var qq = st && st.question;
    if (!qq || !qq.id) return;
    var sec = null;
    qa('.zf-iv-sec', host).forEach(function (s) {
      var h = q('h3', s);
      if (h && h.textContent.indexOf('关联知识节点') === 0) sec = s;
    });
    if (!sec) return;
    /* 把「关联项目（待 SQL #17）」的禁用占位换成真按钮 */
    qa('.zf-iv-chip', sec).forEach(function (c) {
      if (c.getAttribute('aria-disabled') === 'true' && c.textContent.indexOf('关联项目') >= 0) {
        c.removeAttribute('aria-disabled'); c.removeAttribute('disabled');
        c.setAttribute('data-zf-m6-act', 'link-q-new');
        c.setAttribute('data-q', qq.id);
        c.textContent = '关联项目';
      }
    });
    /* BUG-244（批次250）：M7 分区标题「关联知识节点与项目 N 条」计数纳入项目关联（原只数节点行，
       项目行被 wrapIvRelations 分流后 1 条项目关联时标题仍写 0 条、且空态文案「还没关联知识节点或项目」
       与计数口径不一致）。计数=节点行+项目行；空态仅在两类都为 0 时保留，仅挂项目时改述为「暂无知识节点
       关联、已有 N 个项目关联（见下方 ★ 项目关联）」。放在 #zfM6QGroup 幂等早退之前：M7 整块重写
       #zoIvQWrap 会连本模块补注一起抹掉，靠 MutationObserver/低频轮询重入，每次都重打一遍（幂等）。 */
    var nodeRels = M6.qNodeRels[String(qq.id)] || [];
    var projRels = M6.qRels[String(qq.id)] || [];
    var m7badge = q('h3 .zf-iv-badge', sec);
    if (m7badge) m7badge.textContent = (nodeRels.length + projRels.length) + ' 条';
    var m7empty = q('.zf-iv-empty', sec);
    if (m7empty && !nodeRels.length && projRels.length) {
      m7empty.innerHTML = '<strong>暂无知识节点关联</strong>本问题已挂 ' + projRels.length +
        ' 个项目关联（见下方「★ 项目关联」），可点上方按钮补挂知识节点。';
    }
    var old = q('#zfM6QGroup', sec);
    if (old && old.getAttribute('data-qid') === String(qq.id) && old.getAttribute('data-ready') === '1') return;
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var grp = document.createElement('div');
    grp.id = 'zfM6QGroup';
    grp.className = 'zf-m6-qgrp';
    grp.setAttribute('data-qid', String(qq.id));
    grp.innerHTML = '<div class="zf-m6-qhead"><b>★ 项目关联</b><span class="zf-m6-badge">读取中</span></div>';
    sec.appendChild(grp);
    var rels = M6.qRels[String(qq.id)] || [];
    var head = '<div class="zf-m6-qhead"><b>★ 项目关联</b><span class="zf-m6-badge">' + rels.length + ' 个项目</span>' +
      '<button type="button" class="zf-m6-btn" style="margin-left:auto" data-zf-m6-act="link-q-new" data-q="' + esc(qq.id) + '">+ 关联项目</button></div>';
    if (!rels.length) {
      grp.innerHTML = head + '<p class="zf-m6-prose">这道题还没归到任何项目。项目页「被引用的面试问题」会同步这里，反过来这里挂上项目后项目详情也会出现。</p>';
    } else {
      var html = head + '<div class="zf-m6-qlist">';
      rels.forEach(function (r) {
        html += '<div class="zf-m6-qrow">' +
          '<b class="zf-m6-linkname" data-zf-m6-open="' + esc(r.project_id) + '">' + esc(r.project_name || '项目') + '</b>' +
          '<span class="zf-m6-badge">' + esc(r.type || '未分类') + '</span>' +
          (r.project_role_scope ? '<span class="zf-m6-badge outline">' + esc(r.project_role_scope) + '</span>' : '') +
          (r.project_landing_scope ? '<span class="zf-m6-badge green">' + esc(r.project_landing_scope) + '</span>' : '') +
          (r.note ? '<span class="zf-m6-note">' + esc(r.note) + '</span>' : '') +
          '<button type="button" class="zf-m6-btn danger" data-zf-m6-act="link-q-del" data-id="' + esc(r.id) + '" data-q="' + esc(qq.id) + '">解除</button>' +
          '</div>';
      });
      grp.innerHTML = html + '</div>';
    }
    grp.setAttribute('data-ready', '1');
  }

  /* ================= 六、动作分发 ================= */
  function openNodeById(nodeId) {
    if (!nodeId) return;
    var probe = document.createElement('span');
    probe.setAttribute('data-zf-bookmark-open', nodeId);
    probe.style.display = 'none';
    document.body.appendChild(probe);
    try { probe.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); }
    finally { setTimeout(function () { if (probe.parentNode) probe.parentNode.removeChild(probe); }, 0); }
  }

  function refreshChips() {
    var host = q('#zfM6List');
    if (!host) return;
    var chips = qa('[data-zf-m6-act="toggle-archived"], [data-zf-m6-act="toggle-deleted"]', host);
    chips.forEach(function (c) {
      var arch = c.getAttribute('data-zf-m6-act') === 'toggle-archived';
      var on = arch ? M6.filter.inclArchived : M6.filter.inclDeleted;
      c.classList.toggle('on', !!on);
      c.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function currentId(el) { return (el && (el.getAttribute('data-id') || el.getAttribute('data-node'))) || (M6.view.id || null); }

  function handleAct(name, el) {
    if (!name) return;
    var id = el && el.getAttribute('data-id');
    switch (name) {
      case 'new': return openForm(null);
      case 'reverse': return openReverse();
      case 'edit': return openForm(id || (M6.detail && M6.detail.project ? M6.detail.project.id : null));
      case 'reload': return loadList();
      case 'reload-detail': return loadDetail(M6.view.id);
      case 'back-list': if (ui().navigate) ui().navigate('projects'); else openList(); return;
      case 'toggle-archived': M6.filter.inclArchived = !M6.filter.inclArchived; refreshChips(); paintRows(); return;
      case 'toggle-deleted': M6.filter.inclDeleted = !M6.filter.inclDeleted; refreshChips(); paintRows(); return;
      case 'clear-filter':
        M6.filter = { role: '', landing: '', q: '', inclArchived: M6.filter.inclArchived, inclDeleted: M6.filter.inclDeleted };
        var host = q('#zfM6List');
        if (host) {
          var r = q('#zfM6Role', host); if (r) r.value = '';
          var l = q('#zfM6Land', host); if (l) l.value = '';
          var s = q('#zfM6Search', host); if (s) s.value = '';
        }
        refreshChips(); paintRows(); return;
      case 'archive':
        var to = el.getAttribute('data-archived') === '1' ? false : true;
        api().projectArchive(id, to).then(function () {
          toast(to ? '已归档（列表需勾「含归档」才显示）' : '已取消归档');
          return Promise.all([loadDetail(M6.view.id), loadList()]);
        }).catch(function (e) { toast('归档失败：' + serverMsg(e)); });
        return;
      case 'delete':
        askConfirm('删除后 30 天内可恢复，两端关联会一并失效。确认删除这个项目档案？', '删除', function (fail) {
          api().projectDelete(id).then(function (r) {
            toast('已删除' + (r && r.relationsInvalidated ? '（同时失效 ' + r.relationsInvalidated + ' 条关联）' : '') +
              '，' + (r && r.recoverableDays ? r.recoverableDays : 30) + ' 天内可恢复');
            closeModal(CONF_ID);
            if (ui().navigate) ui().navigate('projects'); else openList();
            return loadList();
          }).catch(function (e) { fail('删除失败：' + serverMsg(e)); });
        }, true);
        return;
      case 'restore':
        api().projectRestore(id).then(function () {
          toast('项目已恢复');
          return Promise.all([loadDetail(M6.view.id), loadList()]);
        }).catch(function (e) { toast('恢复失败：' + serverMsg(e)); });
        return;
      case 'result-new': return openResultForm(null);
      case 'result-edit':
        var row = ((M6.detail && M6.detail.results) || []).filter(function (x) { return x.id === id; })[0];
        return openResultForm(row || null);
      case 'result-del':
        askConfirm('删除这条量化结果？删除后不可恢复，项目派生计数会同步减少。', '删除', function (fail) {
          api().projectResultDelete(id).then(function () {
            toast('结果条目已删除');
            closeModal(CONF_ID);
            return Promise.all([loadDetail(M6.view.id), loadList()]);
          }).catch(function (e) { fail('删除失败：' + serverMsg(e)); });
        }, true);
        return;
      case 'link-node-new': return openLinkForm();
      case 'link-node-del':
        askConfirm('移除项目与本节点的关联？节点页「★ 关联项目」会同步消失。', '移除', function (fail) {
          api().projectLinkRemove(id).then(function () {
            toast('关联已移除');
            closeModal(CONF_ID);
            return Promise.all([loadDetail(M6.view.id), loadList()]);
          }).catch(function (e) { fail('移除失败：' + serverMsg(e)); });
        }, true);
        return;
      case 'node-link-del':
        askConfirm('移除这个项目与本节点的关联？', '移除', function (fail) {
          api().projectLinkRemove(id).then(function () {
            toast('关联已移除');
            closeModal(CONF_ID);
            var nodeId = el.getAttribute('data-node');
            if (nodeId) m6NodeGroupPaint(nodeId);
            return loadList();
          }).catch(function (e) { fail('移除失败：' + serverMsg(e)); });
        }, true);
        return;
      case 'link-q-new': return openLinkQuestion(el.getAttribute('data-q'));
      case 'link-q-del':
        var quit = function (fail) {
          api().projectLinkRemove(id).then(function () {
            toast('已解除问题与项目的关联');
            if (fail === true) { /* 详情页路径 */ }
            closeModal(CONF_ID);
            if (M6.view.kind === 'detail') loadDetail(M6.view.id);
            if (window.ZF_M7 && window.ZF_M7.refresh) window.ZF_M7.refresh();
            return loadList();
          }).catch(function (e) { if (typeof fail === 'function') fail('解除失败：' + serverMsg(e)); else toast('解除失败：' + serverMsg(e)); });
        };
        if (M6.view.kind === 'detail') {
          askConfirm('解除这个问题与本项目的关联？问题本身仍然保留。', '解除', function (fail) { quit(fail); }, true);
        } else {
          quit(false);
        }
        return;
      case 'open-node': return openNodeById(el.getAttribute('data-node'));
      case 'open-question': if (window.ZF_M7) window.ZF_M7.openQuestion(el.getAttribute('data-q')); return;
      default: return;
    }
  }

  /* ================= 七、路由 + 事件绑定 ================= */
  function openList() {
    M6.view = { kind: 'list', id: null };
    ensureListShell();
    return loadList();
  }

  function route() {
    var h = String(location.hash || '');
    if (h.indexOf('#projects') === 0) {
      if (M6.view.kind !== 'list') openList();
      else if (!(M6.rows || []).length) loadList();
      return;
    }
    if (h.indexOf('#project-detail') === 0) {
      var rest = h.slice('#project-detail'.length).replace(/^\//, '');
      var id = rest.split(/[?#]/)[0];
      if (id) { if (String(M6.view.id) !== id || M6.view.kind !== 'detail') openDetail(decodeURIComponent(id)); return; }
      if (M6.view.kind === 'detail' && M6.view.id) {
        try { history.replaceState(null, '', '#project-detail/' + M6.view.id); } catch (e) {}
        return;
      }
      openList();
    }
  }

  function bind() {
    /* 捕获阶段统一拦截：先于 index.html 的按钮自身监听与 document 冒泡代理 */
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var close = t.closest('[data-zf-m6-close]');
      if (close) {
        var back = close.closest('.modal-backdrop');
        if (back) { e.preventDefault(); e.stopPropagation(); back.hidden = true; return; }
      }
      var legacy = t.closest('#saveNewProjectBtn');
      if (legacy) { e.preventDefault(); e.stopPropagation(); submitLegacyNewProject(); return; }
      var act = t.closest('[data-zf-m6-act]');
      if (act) {
        e.preventDefault(); e.stopPropagation();
        handleAct(act.getAttribute('data-zf-m6-act'), act);
        return;
      }
      var open = t.closest('[data-zf-m6-open]');
      if (open) {
        e.preventDefault(); e.stopPropagation();
        openDetailViaFacade(open.getAttribute('data-zf-m6-open'));
        return;
      }
      var backdrop = t.classList && t.classList.contains('modal-backdrop') && t.id && t.id.indexOf('zfM6') === 0;
      /* 批次134 BUG-221：同上守卫（本监听器与守卫同在 document 捕获相位且注册更早，须在站内判） */
      if (backdrop) { if (pickerSuppress()) return; e.preventDefault(); t.hidden = true; }
    }, true);

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var t = e.target;
      if (!t || !t.getAttribute) return;
      var open = t.getAttribute('data-zf-m6-open');
      if (open) { e.preventDefault(); openDetailViaFacade(open); }
    });

    window.addEventListener('popstate', function () { setTimeout(route, 0); });
    window.addEventListener('hashchange', function () { setTimeout(route, 0); });

    var origPush = history.pushState;
    history.pushState = function () {
      var r = origPush.apply(history, arguments);
      try { setTimeout(route, 0); } catch (e) {}
      return r;
    };

    document.addEventListener('zf:node-open', function (e) {
      var id = e && e.detail && e.detail.id;
      setTimeout(function () { m6NodeGroupPaint(id); }, 0);
      setTimeout(function () { if (q('#block-relations') && !q('#zfM6NodeGroup')) m6NodeGroupPaint(id); }, 160);
    });

    /* 问题页 / 节点页重渲染后补画分组（M7 每次 renderQuestion 都会整块重写 #zoIvQWrap） */
    var main = q('#interviewMain');
    if (main && window.MutationObserver) {
      var pending = false;
      var mo = new MutationObserver(function () {
        if (pending) return;
        pending = true;
        setTimeout(function () { pending = false; try { m6QGroupPaint(); } catch (e) {} }, 0);
      });
      mo.observe(main, { childList: true, subtree: true });
    }
    var rel = q('#block-relations');
    if (rel && window.MutationObserver) {
      var p2 = false;
      var mo2 = new MutationObserver(function () {
        if (p2 || !q('#zfM6NodeGroup')) return;
        p2 = true;
        setTimeout(function () { p2 = false; }, 0);
      });
      mo2.observe(rel, { childList: true, subtree: true });
    }
  }

  /* M7 会整块重写 #zoIvQWrap；MutationObserver 在部分路径上捕不到，再包一层 openQuestion + 低频兜底轮询 */
  function hookM7() {
    var M7 = window.ZF_M7;
    if (!M7 || M7.__zfM6Hooked) return;
    if (typeof M7.openQuestion === 'function') {
      var preBind = M7.openQuestion;
      var preBindMarked = preBind && preBind.__zfb302; /* mod-b302 包装标记（bind 副本会丢属性） */
      var orig = preBind.bind(M7);
      M7.openQuestion = function () {
        var r = orig.apply(null, arguments);
        [0, 300, 900, 2000].forEach(function (t) { setTimeout(function () { try { m6QGroupPaint(); } catch (e) {} }, t); });
        return r;
      };
      /* 批次三三六（BUG-286）：重赋值后的包装层显式转移 b302 的 __zfb302 标记——本函数整体
         重赋值会覆盖 mod-b302 在门面上的 interview_open 发射包装，b302 wrapOpeners 靠该标记
         自愈重包（标记在则跳过重包）。标记转移后链条为 本包装层→(内部已含 b302 发射层)，
         项目详情「被引用的面试问题」链接走 window.ZF_M7.openQuestion 门面时任何加载时序下
         发射层都在场。 */
      if (preBindMarked) M7.openQuestion.__zfb302 = true;
    }
    M7.__zfM6Hooked = true;
    setInterval(function () { try { m6QGroupPaint(); } catch (e) {} }, 1500);
  }

  /* ================= 八、启动 ================= */
  var tries = 0;

  function init() {
    if (!window.ZF_API || !window.ZF_UI) {
      if (++tries > 60) return;
      setTimeout(init, 200);
      return;
    }
    try { m6Style(); } catch (e) { console.error(e); }
    try { wrapIvRelations(); } catch (e) { console.error(e); }
    try { hookM7(); } catch (e) { console.error(e); }
    try { bind(); } catch (e) { console.error(e); }
    try {
      var h = String(location.hash || '');
      if (h.indexOf('#projects') === 0 || h.indexOf('#project-detail') === 0) route();
    } catch (e) { console.error(e); }
  }

  window.ZF_M6 = {
    openList: openList,
    openDetail: openDetail,
    openForm: openForm,
    openReverse: openReverse,
    refresh: function () { return M6.view.kind === 'detail' ? loadDetail(M6.view.id) : loadList(); },
    route: route,
    view: function () { return M6.view; },
    bootHash: function () {
      var h = String(location.hash || '');
      if (h.indexOf('#projects') !== 0 && h.indexOf('#project-detail') !== 0) return false;
      route();
      return true;
    },
    nodeGroup: function (id) { m6NodeGroupPaint(id); },
    questionGroup: function () { m6QGroupPaint(); },
    _state: M6,
    _handleAct: handleAct
  };

  /* 批次三四四（CP1 / BUG-278 线上仍复现的补修）：门面就绪广播。
     mod-b302 靠 ZM.on('render') 自愈补包（wrapOpeners），但本模块脚本在 b302 之后才执行
     （ZF_MOD_FILES 顺序），而 boot 最后一轮 renderAll 早于本文件执行——于是 b302 的补包窗口已过，
     window.ZF_M6.openDetail 永远没被包上 __zfb302，真实点击走 openDetailViaFacade 时
     等于直调私有 openDetail，project_open 事件不落库、「最近打开」不置首（BUG-278 原症状）。
     此处广播 zf:m6-ready：b302 先执行时其 init 的 wrapOpeners 可先行包上，本文件后执行时
     由 b302 的 zf:m6-ready 监听补包——两种加载顺序都覆盖。 */
  try { document.dispatchEvent(new CustomEvent('zf:m6-ready')); } catch (e) {}

  init();
})();
