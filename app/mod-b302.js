/* 知返 · 批次三〇二（M1-F10 补做 · 最近足迹两栏「最近打开 / 最近修改」+ BUG-180 一并核）
   背景：TR-760h（12-09）判 M1-F10 未实现——app.js renderDashboard 只有单栏 feed（action!=='delete'
   前 5 条），index.html 冻结页的「最近打开 / 最近修改」chips 只是演示脚本（index.html:1776
   行内脚本仅切 active 类 + 隐藏第 3 条），无任何数据语义。本模块按需求表验收标准补齐：
     验收①「打开后进打开栏首位」：打开栏数据源=每次进 dashboard 新鲜拉取 API.events(60)
       （3s 节流），node_open 由 app.js openNodeRaw 既有链路落库，项目/面试打开由本模块
       包装 ZF_M6.openDetail / ZF_M7.openQuestion / ZF_M7.openSession 发射
       fn_event_add(p_object='project'/'interview', p_action='project_open'/'interview_open')
       （对象类型已探针实证服务端接受）；返回 dashboard 时操作条级刷新，新打开必在首位。
     验收②「仅保存成功才进修改栏」：修改栏只收 action ∈ {create, update, status, node_status}
       且对象 ∈ {node/nodes/block/blocks→节点, project→项目, interview→面试} 的事件——
       这些事件全部由服务端 fn_* RPC 在写库成功后才落 v_events，取消/失败不产生事件，
       故「进修改栏 ⇔ 保存成功」由数据源天然保证。
   BUG-180（标签事件类型与完整标识）一并核：两栏行渲染均为「动作+对象类别+完整对象名」，
     不再出现泛化「update · nodes」。
   实施（index.html 冻结不动，纯运行时接管）：
     ① chips 克隆替换——杀死 index.html:1776 演示监听，重新绑定为真实数据切换；
     ② 列表接管——#page-dashboard .activity-list 由本模块按当前栏别重绘（每栏至多 5 条，
        沿用 .activity-item 模板与 .activity-copy 结构，空态给如实文案）；
     ③ 触发点——ZM.on('render')（boot/refresh 链）+ MutationObserver 盯 #page-dashboard
        class 属性（index.html navigate() 只切类不触发 renderAll，须捕获激活时刻）；
     ④ 探针守卫——detail.probe===true 的行一律跳过（批302 开发探针在产库留过 2 条
        nil-UUID 探测事件，已如实披露，不进任何栏）。
   对象名解析链：detail.nodeTitle/title/name/company → 节点 ZM.api.nodeById →
     项目 ZF_M6._state.rows(p.name) → 面试 ZF_M7._state(sessions/questions) →
     兜底「类别 · id 前 8 位」。
   零新 SQL、index.html 零改动；app.js 仅 ZF_MOD_FILES 注册行。
   探针：window.ZF_B302 = { mode, paint, refresh, classify, OPEN_ACTIONS, MODIFY_ACTIONS } */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-b302] 加载器未就绪，批次三〇二放弃初始化'); return; }

  var A = null; /* MF.api */
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  var OPEN_ACTIONS = { node_open: '节点', project_open: '项目', interview_open: '面试' };
  var MODIFY_ACTIONS = { create: '新增', update: '更新', status: '状态更新', node_status: '状态更新' };
  /* 对象类别归并：节点域（node/nodes/block/blocks）→ 节点；project → 项目；interview → 面试 */
  function objKind(t) {
    if (t === 'project') return '项目';
    if (t === 'interview') return '面试';
    if (t === 'node' || t === 'nodes' || t === 'block' || t === 'blocks') return '节点';
    return '';
  }
  var FETCH_LIMIT = 60;     /* 两栏共用的新鲜窗口 */
  var FETCH_THROTTLE = 3000;/* 进 dashboard 拉取节流（ms），防 renderAll 高频重入 */
  var ROWS_PER_COL = 5;

  var S = {
    mode: 'open',        /* 当前栏别：open | modified */
    events: null,        /* 新鲜拉取的事件窗口（成功后覆盖；失败回退 D().events） */
    lastFetch: 0,
    fetching: false,
    tpl: null,           /* .activity-item 纯净模板（首次重绘前捕获） */
    lastEmit: { project: '', interview: '' }, /* 打开事件按类型末次去重（对齐 app.js 节点「换了才写」语义） */
    obs: null
  };

  /* ---------------- 对象名解析 ---------------- */
  function titleOf(ev) {
    var d = ev.detail || {};
    var t = d.nodeTitle || d.node_title || d.title || d.name || d.company || '';
    if (t) return String(t);
    var id = ev.object_id || '';
    var kind = objKind(ev.object_type) || OPEN_ACTIONS[ev.action] || '';
    try {
      if (kind === '节点' && A && A.nodeById) {
        var n = A.nodeById(id);
        if (n && n.title) return String(n.title);
      }
      if (kind === '项目' && window.ZF_M6 && window.ZF_M6._state) {
        var rows = window.ZF_M6._state.rows || [];
        for (var i = 0; i < rows.length; i++) {
          if (String(rows[i].id) === String(id)) {
            var nm = rows[i].name || (rows[i].company ? String(rows[i].company) : '');
            if (nm) return String(nm);
          }
        }
      }
      if (kind === '面试' && window.ZF_M7 && window.ZF_M7._state) {
        var st = window.ZF_M7._state;
        var pools = [st.questions || [], st.sessions || []];
        for (var p = 0; p < pools.length; p++) {
          for (var j = 0; j < pools[p].length; j++) {
            var it = pools[p][j];
            if (String(it.id) === String(id)) {
              var tt = it.text || it.title || it.question || it.name || it.company || '';
              if (tt) return String(tt);
            }
          }
        }
      }
    } catch (e) { /* 解析失败走兜底，不阻断渲染 */ }
    return (kind || '对象') + ' · ' + String(id).slice(0, 8);
  }

  function skipRow(ev) {
    if (!ev) return true;
    var d = ev.detail || {};
    if (d.probe === true) return true; /* 开发探针留痕不入栏（批302 披露） */
    return false;
  }

  /* classify：'open' → 打开栏行集；'modified' → 修改栏行集 */
  function classify(mode, events) {
    var out = [];
    (events || []).forEach(function (ev) {
      if (skipRow(ev)) return;
      if (mode === 'open') {
        var kind = OPEN_ACTIONS[ev.action];
        if (!kind) return;
        out.push({
          label: '打开' + kind + '「' + titleOf(ev) + '」',
          sub: (A && A.when ? A.when(ev.created_at) : String(ev.created_at || '')) + ' · ' + kind,
          ts: ev.created_at || ''
        });
        return;
      }
      /* modified */
      if (!MODIFY_ACTIONS[ev.action]) return;
      var k2 = objKind(ev.object_type);
      if (!k2) return;
      var verb = MODIFY_ACTIONS[ev.action];
      var label;
      var d = ev.detail || {};
      var from = d.old_status || d.oldStatus || d.from || '';
      var to = d.new_status || d.newStatus || d.to || '';
      if ((ev.action === 'status' || ev.action === 'node_status') && (from || to)) {
        label = '状态更新' + k2 + '「' + titleOf(ev) + '」' + (from && to ? ('：' + from + '→' + to) : (to ? ('：' + to) : ''));
      } else {
        label = verb + k2 + '「' + titleOf(ev) + '」';
      }
      out.push({
        label: label,
        sub: (A && A.when ? A.when(ev.created_at) : String(ev.created_at || '')) + ' · ' + k2,
        ts: ev.created_at || ''
      });
    });
    return out.slice(0, ROWS_PER_COL);
  }

  /* ---------------- 列表重绘 ---------------- */
  function listEl() { return q('#page-dashboard .activity-list'); }

  function paint() {
    var list = listEl();
    if (!list) return false;
    if (!S.tpl) {
      var first = q('.activity-item', list);
      if (first) { S.tpl = first.cloneNode(true); }
    }
    var rows = classify(S.mode, S.events || ((A && A.D && A.D.events) || [])); /* 坑：MF.api.D 是数据对象不是函数（批205 已录手册） */
    list.innerHTML = '';
    if (!rows.length) {
      var empty = document.createElement('div');
      empty.className = 'position-note';
      empty.innerHTML = '<span><strong>' + (S.mode === 'open' ? '暂无打开记录' : '暂无修改记录') +
        '</strong> ' + (S.mode === 'open' ? '打开节点、项目或面试后，会按时间倒序出现在这里。' : '节点、项目或面试保存成功后，会按时间倒序出现在这里。') + '</span>';
      list.appendChild(empty);
      return true;
    }
    rows.forEach(function (r) {
      var el = S.tpl ? S.tpl.cloneNode(true) : document.createElement('div');
      if (!S.tpl) el.className = 'activity-item';
      var copy = q('.activity-copy', el) || el;
      var span = q('span', copy), small = q('small', copy);
      if (span) span.textContent = r.label; else copy.textContent = r.label;
      if (small) small.textContent = r.sub;
      list.appendChild(el);
    });
    return true;
  }

  /* ---------------- chips 接管（克隆替换杀 index.html:1776 演示监听） ---------------- */
  function chipsEnsure() {
    var chips = qa('#page-dashboard [data-footprint]');
    if (!chips.length) return false;
    chips.forEach(function (chip) {
      if (chip.dataset.zfB302 === '1') return; /* 幂等 */
      var neo = chip.cloneNode(true);
      neo.dataset.zfB302 = '1';
      chip.parentNode.replaceChild(neo, chip);
      neo.addEventListener('click', function () {
        qa('#page-dashboard [data-footprint]').forEach(function (c) {
          c.classList.toggle('active', c === neo);
        });
        S.mode = neo.dataset.footprint === 'modified' ? 'modified' : 'open';
        paint();
      });
    });
    return true;
  }

  /* ---------------- 新鲜拉取（验收①：返回 dashboard 后打开栏首位必为最新打开） ---------------- */
  function refresh(force) {
    var now = Date.now();
    if (S.fetching) return Promise.resolve(false);
    if (!force && now - S.lastFetch < FETCH_THROTTLE) return Promise.resolve(false);
    if (!A || !A.API || !A.API.events) return Promise.resolve(false);
    S.fetching = true;
    S.lastFetch = now;
    return Promise.resolve(A.API.events(FETCH_LIMIT)).then(function (rows) {
      S.fetching = false;
      if (rows && rows.length != null) {
        S.events = rows;
        var pg = q('#page-dashboard');
        if (pg && pg.classList.contains('active')) paint();
        return true;
      }
      return false;
    }).catch(function (e) {
      S.fetching = false;
      console.warn('[mod-b302] 事件拉取失败（保留上次窗口）：' + ((e && e.message) || e));
      return false;
    });
  }

  /* ---------------- 项目 / 面试打开留痕发射 ---------------- */
  function emitOpen(kind, id, title, dedupKey) {
    if (!id) return;
    id = String(id);
    var key = dedupKey || id;
    if (S.lastEmit[kind] === key) return; /* 同类同对象连开不重复落库 */
    S.lastEmit[kind] = key;
    var action = kind === 'project' ? 'project_open' : 'interview_open';
    var page = kind === 'project' ? 'projects' : 'interviews';
    /* BUG-110 修复项②（批307）：detail 显式携带 source_page；
       服务端 SQL #48 的 BEFORE INSERT 触发器会以 NEW.source_page → detail.source_page → detail.route
       的优先级回填 events.source_page 列，此处为显式来源、route 保留兼容。 */
    var detail = { route: page, source_page: page };
    if (title) detail.title = String(title);
    try {
      A.API.call('fn_event_add', { p_object: kind, p_id: id, p_action: action, p_detail: detail })
        .then(function () {
          /* 打开落库成功后令缓存窗口失效，下次 paint 前必拉新（验收①） */
          S.lastFetch = 0;
        })
        .catch(function (e) { console.warn('[mod-b302] ' + action + ' 未写入：' + ((e && e.message) || e)); });
    } catch (e) { console.warn('[mod-b302]', e); }
  }

  function projectTitle(id) {
    try {
      var rows = (window.ZF_M6 && window.ZF_M6._state && window.ZF_M6._state.rows) || [];
      for (var i = 0; i < rows.length; i++) {
        if (String(rows[i].id) === String(id)) return rows[i].name || rows[i].company || '';
      }
    } catch (e) {}
    return '';
  }

  function wrapOpeners() {
    /* 坑（批302 实录）：mod-project.js 经 app.js 尾部注入器在各模块之后执行，
       init 时刻 ZF_M6 尚不存在；且其 hookM7() 会整体重赋值 ZF_M7.openQuestion
       （不保留任何标记）——故本函数不设「已包装」总闸，逐目标按 __zfb302 标记
       自愈重包：标记在则跳过，标记被覆盖/目标后出现则重新包装。 */
    try {
      if (window.ZF_M6 && typeof window.ZF_M6.openDetail === 'function' && !window.ZF_M6.openDetail.__zfb302) {
        var origP = window.ZF_M6.openDetail;
        var wrappedP = function (id) {
          try { return origP.apply(this, arguments); }
          finally { try { emitOpen('project', id, projectTitle(id)); } catch (e) { console.warn(e); } }
        };
        wrappedP.__zfb302 = true;
        window.ZF_M6.openDetail = wrappedP;
      }
      if (window.ZF_M7 && typeof window.ZF_M7.openQuestion === 'function' && !window.ZF_M7.openQuestion.__zfb302) {
        var origQ = window.ZF_M7.openQuestion;
        var wrappedQ = function (id) {
          try { return origQ.apply(this, arguments); }
          finally { if (id) { try { emitOpen('interview', id, ''); } catch (e) { console.warn(e); } } }
        };
        wrappedQ.__zfb302 = true;
        window.ZF_M7.openQuestion = wrappedQ;
      }
      if (window.ZF_M7 && typeof window.ZF_M7.openSession === 'function' && !window.ZF_M7.openSession.__zfb302) {
        var origS = window.ZF_M7.openSession;
        var wrappedS = function (id) {
          try { return origS.apply(this, arguments); }
          finally { if (id) { try { emitOpen('interview', id, '', 'session-' + id); } catch (e) { console.warn(e); } } }
        };
        wrappedS.__zfb302 = true;
        window.ZF_M7.openSession = wrappedS;
      }
    } catch (e) { console.warn('[mod-b302] 包装打开入口失败：' + ((e && e.message) || e)); }
  }

  /* ---------------- 激活观察（navigate 只切类不触发 renderAll） ---------------- */
  function observeDash() {
    if (S.obs) return;
    var pg = q('#page-dashboard');
    if (!pg || !window.MutationObserver) return;
    S.obs = new MutationObserver(function () {
      if (pg.classList.contains('active')) {
        chipsEnsure();
        wrapOpeners();
        paint();
        refresh(false);
      }
    });
    S.obs.observe(pg, { attributes: true, attributeFilter: ['class'] });
  }

  ZM.define('b302', {
    init: function (api) {
      A = api;
      /* 打开入口包装：init 先试一次（ZF_M6 此时尚未就位属预期），后续 render/激活自愈重包 */
      wrapOpeners();
      /* 批次三四四（CP1 / BUG-278）：mod-project.js 在本模块之后执行，它建好 window.ZF_M6 后广播
         zf:m6-ready —— boot 最后一轮 render 早于那次执行，只靠 ZM.on('render') 补包会永远错过。
         收到广播立刻补包（wrapOpeners 幂等：已有 __zfb302 标记则跳过）。 */
      document.addEventListener('zf:m6-ready', function () {
        try { wrapOpeners(); } catch (e) { console.error('[mod-b302] zf:m6-ready 补包失败', e); }
      });
      ZM.on('render', function () {
        var pg = q('#page-dashboard');
        wrapOpeners();
        chipsEnsure();
        observeDash();
        if (pg && pg.classList.contains('active')) {
          paint();
          refresh(false);
        }
      });
      /* boot 后首轮：dashboard 通常已在场 */
      setTimeout(function () {
        wrapOpeners();
        chipsEnsure();
        observeDash();
        var pg = q('#page-dashboard');
        if (pg && pg.classList.contains('active')) { paint(); refresh(true); }
      }, 1200);
    }
  });

  /* 探针（冒烟 / 复测用） */
  window.ZF_B302 = {
    mode: function () { return S.mode; },
    paint: paint,
    refresh: refresh,
    classify: classify,
    chipsEnsure: chipsEnsure,
    OPEN_ACTIONS: OPEN_ACTIONS,
    MODIFY_ACTIONS: MODIFY_ACTIONS,
    _state: S
  };
})();
