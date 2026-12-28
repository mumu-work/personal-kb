/* 知返 · 呈现层（界面按原设计还原；数据一律走 v3.2 的视图与 fn_* 函数，不直连表） */
(function () {
  'use strict';

  var STATUS = ['未整理', '整理中', '已整理', '待补充', '待确认'];
  var MASTERY = ['未学', '在学', '能讲清'];
  var REL_TYPES = ['上游依赖', '下游延伸', '对比辨析', '跨模块协同', '实战案例应用', '面试考察记录', '矛盾待裁决'];
  var BLOCK_TYPES = ['原大纲', '我的理解', '易混淆', '例子与案例', '回答结论', '待确认', '自定义'];
  var REL_GRP = [
    { key: 'upstream', ico: '←', name: '上游依赖' },
    { key: 'downstream', ico: '→', name: '下游延伸' },
    { key: 'cross', ico: '↔', name: '跨模块 / 对比' },
    { key: 'conflict', ico: '⚡', name: '矛盾待裁决' },
    { key: 'project', ico: '★', name: '项目与面试' },
    { key: 'referenced', ico: '↩', name: '被引用' }
  ];

  var state = {
    session: null,
    stats: {},
    modules: [],
    nodes: [],
    view: 'home',
    moduleId: null,
    nodeId: null,
    node: null,
    blocks: [],
    rels: null,
    links: [],
    pending: [],
    batches: [],
    versions: [],
    materials: [],
    trash: [],
    hub: null,
    revealed: {},
    open: {},
    saving: {},
    query: '',
    importText: '',
    preview: null,
    importTarget: '',
    strategy: 'append',
    tab: {},
    keys: {}
  };

  /* ================= 工具 ================= */

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
  }
  function $(id) { return document.getElementById(id); }
  function toast(msg, kind) {
    var wrap = $('toast-wrap');
    if (!wrap) return;
    var t = document.createElement('div');
    t.className = 'toast' + (kind ? ' ' + kind : '');
    t.textContent = msg;
    wrap.appendChild(t);
    setTimeout(function () {
      t.style.transition = 'opacity .3s';
      t.style.opacity = '0';
      setTimeout(function () { t.remove(); }, 320);
    }, 3000);
  }
  function errText(e) {
    if (!e) return '未知错误';
    if (e.status === 401 || e.status === 403) return '没有权限，登录可能已过期';
    if (e.code === '42501') return '没有权限，登录可能已过期';
    return e.message || String(e);
  }
  function fmtBytes(n) {
    var b = Number(n) || 0;
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    return (b / 1024 / 1024).toFixed(1) + ' MB';
  }
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function fmtTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function relTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var now = new Date();
    var diff = (now - d) / 1000;
    if (diff < 60) return '刚刚';
    if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
    var d0 = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var n0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var days = Math.round((n0 - d0) / 86400000);
    if (days === 0) return '今天 ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    if (days === 1) return '昨天 ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    if (days < 7) return days + ' 天前';
    return pad(d.getMonth() + 1) + ' 月 ' + pad(d.getDate()) + ' 日';
  }
  function initials(text) {
    var s = String(text || '?').trim();
    return s ? s.slice(0, 1) : '?';
  }
  function pillCls(st) {
    return st === '已整理' ? 'done' : st === '整理中' ? 'doing' :
      st === '待补充' ? 'todo' : st === '待确认' ? 'confirm' : '';
  }
  function userLabel() {
    return (state.session && state.session.email) || '已登录';
  }
  function modOf(node) {
    return state.modules.filter(function (m) { return String(m.module_id) === String(node.module_id); })[0] || null;
  }
  function nodeOf(id) {
    return state.nodes.filter(function (n) { return String(n.id) === String(id); })[0] || null;
  }
  function activeModules() {
    return state.modules.filter(function (m) { return !m.archived_at; });
  }
  function archivedModules() {
    return state.modules.filter(function (m) { return !!m.archived_at; });
  }
  function nodesOf(moduleId) {
    return state.nodes.filter(function (n) { return String(n.module_id) === String(moduleId); });
  }
  function pct(done, total) {
    if (!total) return 0;
    return Math.round((done / total) * 100);
  }
  function tree(rows) {
    var byParent = {};
    var ids = {};
    rows.forEach(function (n) { ids[n.id] = true; });
    rows.forEach(function (n) {
      var p = n.parent_id && ids[n.parent_id] ? n.parent_id : '__root';
      (byParent[p] = byParent[p] || []).push(n);
    });
    Object.keys(byParent).forEach(function (k) {
      byParent[k].sort(function (a, b) {
        return (Number(a.sort_index) || 0) - (Number(b.sort_index) || 0);
      });
    });
    var flat = [];
    (function walk(list, depth) {
      (list || []).forEach(function (n) {
        flat.push({ node: n, depth: depth });
        walk(byParent[n.id], depth + 1);
      });
    })(byParent['__root'], 0);
    return flat;
  }

  /* ================= 启动与登录 ================= */

  function boot() {
    var ok = window.SB && SB.configure(window.APP_CONFIG || {});
    if (!ok) {
      $('boot').hidden = true;
      var setup = $('setup');
      setup.hidden = false;
      setup.innerHTML = '<div class="gate-card">' +
        '<div class="gate-mark">知</div><h1>还差一步：连接数据源</h1>' +
        '<p class="sub">在 <code>js/config.js</code> 里填上 Supabase 的 URL 与 anon key，刷新即可。</p>' +
        '</div>';
      return;
    }
    state.session = SB.session;
    if (!state.session) {
      $('boot').hidden = true;
      renderGate();
      return;
    }
    enter();
  }

  function renderGate() {
    var gate = $('gate');
    $('boot').hidden = true;
    gate.hidden = false;
    gate.innerHTML = '<div class="gate-card">' +
      '<div class="brandline"><span class="gate-mark">知</span>' +
      '<span class="gate-word">知返<em>KNOWLEDGE &amp; REVIEW</em></span></div>' +
      '<h1>知返</h1>' +
      '<p class="sub">个人知识与复盘库。数据存在服务端，换台设备登录就能接着用。</p>' +
      '<p class="gate-err" id="g-err" hidden></p>' +
      '<label class="field"><span>邮箱</span>' +
      '<input id="g-email" type="email" autocomplete="email" placeholder="you@example.com" /></label>' +
      '<label class="field"><span>访问口令（即登录密码）</span>' +
      '<input id="g-pass" type="password" autocomplete="current-password" placeholder="你的登录密码" /></label>' +
      '<button class="btn primary" id="g-signin">进入知识库</button>' +
      '<p class="gate-note">未通过校验时，数据库接口同样取不到任何数据——口令在服务端生效，不是前端遮挡。</p>' +
      '<p class="gate-foot">登录后数据按账号隔离，别人看不到你的内容。</p>' +
      '</div>';

    var email = $('g-email');
    var pass = $('g-pass');
    var btn = $('g-signin');
    var err = $('g-err');
    email.onkeydown = function (e) { if (e.key === 'Enter') pass.focus(); };
    pass.onkeydown = function (e) { if (e.key === 'Enter') submit(); };
    btn.onclick = submit;
    email.focus();

    async function submit() {
      var em = (email.value || '').trim();
      var pw = pass.value || '';
      err.hidden = true;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { err.hidden = false; err.textContent = '邮箱格式不对'; return; }
      if (!pw) { err.hidden = false; err.textContent = '请填访问口令'; return; }
      btn.disabled = true;
      btn.textContent = '校验中…';
      try {
        var s = await SB.signIn(em, pw);
        state.session = s;
        gate.hidden = true;
        gate.innerHTML = '';
        $('boot').hidden = false;
        $('boot-text').textContent = '正在读取知识库…';
        enter();
      } catch (e) {
        btn.disabled = false;
        btn.textContent = '进入知识库';
        err.hidden = false;
        err.textContent = '校验失败：' + errText(e);
      }
    }
  }

  function signOut() {
    try { SB.signOut(); } catch (e) { /* 忽略 */ }
    state.session = null;
    location.hash = '';
    location.reload();
  }

  async function enter() {
    try {
      await loadCore();
    } catch (e) {
      $('boot').hidden = true;
      var gate = $('gate');
      gate.hidden = false;
      gate.innerHTML = '<div class="gate-card"><div class="gate-mark">知</div>' +
        '<h1>读不到数据</h1><p class="sub">' + esc(errText(e)) + '</p>' +
        '<button class="btn primary" onclick="location.reload()">重新加载</button></div>';
      return;
    }
    $('boot').hidden = true;
    if (!location.hash) location.hash = '#/home';
    paint();
    route();
  }

  async function loadCore() {
    var res = await Promise.all([API.stats(), API.modules(), API.nodes()]);
    state.stats = res[0] || {};
    state.modules = res[1] || [];
    state.nodes = res[2] || [];
  }

  async function reload() {
    await loadCore();
    if (state.view === 'node' && state.nodeId) await loadNode(state.nodeId);
    paint();
  }

  /* ================= 路由 ================= */

  function parseHash() {
    var raw = (location.hash || '').replace(/^#\/?/, '');
    var parts = raw.split('/').filter(Boolean);
    if (!parts.length) return { view: 'home' };
    if (parts[0] === 'm') return { view: 'module', moduleId: parts[1] };
    if (parts[0] === 'n') return { view: 'node', nodeId: parts[1] };
    if (parts[0] === 'search') return { view: 'search', q: decodeURIComponent(parts[1] || '') };
    return { view: parts[0] };
  }
  function go(hash) {
    if (location.hash === hash) route();
    else location.hash = hash;
  }
  function route() {
    var r = parseHash();
    state.view = r.view;
    if (r.moduleId) state.moduleId = r.moduleId;
    if (r.nodeId) state.nodeId = r.nodeId;
    if (r.q !== undefined) state.query = r.q;
    var after = null;
    if (r.view === 'node') after = loadNode(r.nodeId);
    else if (r.view === 'pending') after = loadPending();
    else if (r.view === 'materials') after = loadMaterials();
    else if (r.view === 'batches' || r.view === 'import') after = loadBatches();
    else if (r.view === 'export') after = loadVersions();
    else if (r.view === 'trash') after = loadTrash();
    else if (r.view === 'hub') after = loadHub();
    else if (r.view === 'search') after = doSearch(r.q || '');
    paint();
    if (after) after.then(function () { paint(); }).catch(function (e) {
      toast('读取失败：' + errText(e), 'bad');
    });
  }

  /* ================= 外壳 ================= */

  function paint() {
    if (!state.session) return;
    var app = $('app');
    app.hidden = false;
    app.innerHTML =
      '<aside class="side">' + sidebar() + '</aside>' +
      '<div class="stage">' + topbar() +
      '<main class="view" id="view">' + viewHtml() + '</main></div>';
    var q = $('q');
    if (q) {
      q.value = state.query;
      q.onkeydown = function (e) {
        if (e.key === 'Enter') {
          var v = q.value.trim();
          if (!v) return;
          state.query = v;
          go('#/search/' + encodeURIComponent(v));
          q.blur();
        }
      };
    }
    var so = $('btn-signout');
    if (so) so.onclick = signOut;
    document.querySelectorAll('[data-go]').forEach(function (el) {
      el.onclick = function () { go(el.getAttribute('data-go')); };
    });
  }

  function sidebar() {
    var t = state.stats || {};
    var mods = activeModules();
    var pend = (state.stats.pendingItems || 0);
    return '<div class="brand"><span class="mark">知</span><div><h1>知返</h1><p>知识与复盘库</p></div></div>' +
      '<nav class="nav">' +
      navItem('home', '◈', '全部模块', '') +
      navItem('pending', '◇', '待确认', pend) +
      navItem('search', '⌕', '搜索', '') +
      navItem('import', '↧', '导入', '') +
      navItem('hub', '⇄', '关联枢纽', t.relations || '') +
      navItem('materials', '▤', '资料库', '') +
      '</nav>' +
      '<div class="nav-label">模块</div>' +
      '<nav class="nav">' +
      mods.map(function (m) {
        var on = state.view === 'module' && String(state.moduleId) === String(m.module_id);
        return '<button class="nav-item nav-mod' + (on ? ' on' : '') + '" data-go="#/m/' + m.module_id + '">' +
          '<span class="dot"></span><span class="title">' + esc(m.name) + '</span>' +
          '<span class="n">' + (m.node_count || 0) + '</span></button>';
      }).join('') +
      '</nav>' +
      '<div class="nav-label">其他</div>' +
      '<nav class="nav">' +
      navItem('batches', '⇄', '导入批次', '') +
      navItem('export', '⚙', '导出与安全', '') +
      navItem('trash', '▥', '回收站', '') +
      navItem('settings', '≡', '功能中心', '') +
      '</nav>' +
      '<div class="side-foot"><div class="who">' +
      '<span class="av">' + esc(initials(userLabel())) + '</span>' +
      '<span class="mail">' + esc(userLabel()) + '</span>' +
      '<button id="btn-signout">锁定</button></div></div>';
  }

  function navItem(view, ico, label, n) {
    var on = state.view === view;
    return '<button class="nav-item' + (on ? ' on' : '') + '" data-go="#/' + view + '">' +
      '<span class="ico">' + ico + '</span><span class="title">' + label + '</span>' +
      (n ? '<span class="n">' + n + '</span>' : '') + '</button>';
  }

  function topbar() {
    var crumb = '';
    if (state.view === 'module' && state.moduleId) {
      var m = state.modules.filter(function (x) { return String(x.module_id) === String(state.moduleId); })[0];
      crumb = '<span><button data-go="#/home">全部模块</button></span><span class="sep">/</span><b>' +
        esc(m ? m.name : '模块') + '</b>';
    } else if (state.view === 'node' && state.node) {
      var mm = modOf(state.node);
      crumb = '<span><button data-go="#/home">全部模块</button></span>' +
        (mm ? '<span class="sep">/</span><span><button data-go="#/m/' + mm.module_id + '">' + esc(mm.name) + '</button></span>' : '') +
        '<span class="sep">/</span><b>' + esc(state.node.number || '') + ' ' + esc(state.node.title) + '</b>';
    } else {
      var names = {
        home: '', pending: '待确认', search: '搜索', import: '导入', batches: '导入批次',
        export: '导出与数据安全', trash: '回收站', settings: '功能中心', hub: '双向关联枢纽',
        materials: '资料库'
      };
      crumb = names[state.view] ? '<b>' + names[state.view] + '</b>' : '';
    }
    return '<header class="topbar"><div class="crumb">' + crumb + '</div>' +
      '<div class="spacer"></div>' +
      '<div class="searchbox"><span class="mag">⌕</span>' +
      '<input id="q" type="search" placeholder="搜索标题、正文、标签" value="' + esc(state.query) + '" /></div>' +
      '</header>';
  }

  function viewHtml() {
    switch (state.view) {
      case 'module': return moduleView();
      case 'node': return nodeView();
      case 'pending': return pendingView();
      case 'materials': return materialsView();
      case 'import': return importView();
      case 'batches': return batchesView();
      case 'export': return exportView();
      case 'trash': return trashView();
      case 'search': return searchView();
      case 'hub': return hubView();
      case 'settings': return settingsView();
      default: return homeView();
    }
  }

  /* ================= 首页 ================= */

  function latestNode() {
    var list = state.nodes.slice().sort(function (a, b) {
      return String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
    });
    return list[0] || null;
  }

  function homeView() {
    var t = state.stats || {};
    var mods = activeModules();
    var recent = latestNode();
    var m = recent ? modOf(recent) : null;
    var pend = state.pending || [];

    var html = '<section class="hero">' +
      '<p class="eyebrow">MY KNOWLEDGE, MY METHOD</p>' +
      '<h2>把零散经验，<em>沉淀成自己的方法论。</em></h2>' +
      '<p class="lead">记录理解，连接实践，在每一次复盘中让知识真正属于自己。</p>' +
      '<div class="hero-acts">' +
      '<button class="btn ghost" data-go="#/import">导入整理稿</button>' +
      '<button class="btn primary" id="btn-new-module">新建模块</button>' +
      '</div></section>';

    if (recent) {
      var donePct = pct(countStatus(nodesOf(recent.module_id), '已整理'), nodesOf(recent.module_id).length);
      html += '<div class="spot"><div class="spot-head"><span class="k">当前位置</span>' +
        '<span class="path">' + esc(m ? m.name : '') + (recent.number ? ' / ' + esc(recent.number) : '') + '</span>' +
        '<span class="grow"></span><span class="muted small">最近更新</span></div>' +
        '<div class="spot-body"><h3 data-node="' + recent.id + '">' + esc(recent.title) + '</h3>' +
        '<div class="spot-meta"><span class="pill ' + pillCls(recent.status) + '">' + esc(recent.status) + '</span>' +
        '<span class="muted small">掌握：' + esc(recent.mastery || '未学') + '</span>' +
        '<span class="muted small">' + esc(relTime(recent.updated_at)) + '</span>' +
        '<span class="grow"></span><span class="muted small">模块整理至 ' + donePct + '%</span></div></div></div>';
    }

    html += '<div class="kpi-row">' +
      kpi(t.nodes || 0, '知识节点') +
      kpi(countStatus(state.nodes, '已整理'), '已整理内容') +
      kpi('—', '项目与实战案例') +
      kpi(t.pendingItems || 0, '待确认问题') +
      '</div>';

    html += '<section class="sect"><div class="sect-head"><h3>知识模块</h3>' +
      '<span class="hint">' + mods.length + ' 个模块</span><div class="grow"></div>' +
      '<button class="btn ghost sm" data-go="#/import">导入文本</button></div><div class="sect-body">';

    if (!mods.length) {
      html += '<div class="empty"><div class="ring">知</div><h3>还没有模块</h3>' +
        '<p>模块是知识库的骨架。先建一个，或者把已有的笔记按模板粘进来。</p>' +
        '<div class="acts"><button class="btn primary" id="empty-new">新建第一个模块</button>' +
        '<button class="btn ghost" data-go="#/import">导入文本</button></div></div>';
    } else {
      html += '<div class="grid">' + mods.map(cardHtml).join('') +
        '<button class="card new-tile" id="tile-new"><span class="plus">+</span><span>新建模块</span></button></div>';
    }
    html += '</div></section>';

    html += '<section class="sect"><div class="sect-head"><h3>待确认</h3>' +
      '<span class="hint">' + pend.length + ' 条</span><div class="grow"></div>' +
      '<button class="btn ghost sm" data-go="#/pending">全部清单</button></div>' +
      '<div class="sect-body flush">' + pendingRows(pend.slice(0, 3), true) + '</div></section>';

    html += '<section class="sect"><div class="sect-head"><h3>最近足迹</h3>' +
      '<span class="hint">来自节点更新与导入批次</span></div><div class="sect-body flush">' +
      recentRows() + '</div></section>';

    html += '<div class="stat-line"><b>全库体检：</b>' +
      '<span>关联 ' + (t.relations || 0) + ' 条</span><span class="dot">·</span>' +
      '<span>待确认 ' + (t.pendingItems || 0) + ' 条</span><span class="dot">·</span>' +
      '<span>整理中过久 ' + staleDoing() + ' 个</span>' +
      '<span class="sep">｜</span><b>掌握状态：</b>' + masteryLine() + '</div>';

    return html;
  }

  function kpi(v, k) {
    return '<div class="kpi"><div class="v">' + v + '</div><div class="k">' + esc(k) + '</div></div>';
  }

  function countStatus(rows, st) {
    return (rows || []).filter(function (n) { return n.status === st; }).length;
  }

  function staleDoing() {
    var cut = Date.now() - 14 * 86400000;
    return state.nodes.filter(function (n) {
      return n.status === '整理中' && n.updated_at && new Date(n.updated_at).getTime() < cut;
    }).length;
  }

  function masteryLine() {
    return MASTERY.map(function (m) {
      return esc(m) + ' ' + state.nodes.filter(function (n) { return (n.mastery || '未学') === m; }).length;
    }).join(' · ');
  }

  function cardHtml(m) {
    var rows = nodesOf(m.module_id);
    var total = rows.length;
    var done = countStatus(rows, '已整理');
    var conf = countStatus(rows, '待确认');
    var segs = [['s-raw', '未整理'], ['s-doing', '整理中'], ['s-done', '已整理'], ['s-todo', '待补充'], ['s-confirm', '待确认']];
    var dist = total ? segs.map(function (s) {
      var c = countStatus(rows, s[1]);
      return c ? '<i class="' + s[0] + '" style="flex:' + c + '" title="' + s[1] + ' ' + c + '"></i>' : '';
    }).join('') : '<i class="dist-empty"></i>';

    return '<article class="card" data-go="#/m/' + m.module_id + '">' +
      '<div class="card-top"><span class="seal">' + esc(initials(m.name)) + '</span>' +
      '<h3>' + esc(m.name) + '</h3>' +
      '<button class="card-menu" data-menu="' + m.module_id + '" aria-label="模块菜单">⋯</button></div>' +
      '<p class="card-intro">' + (m.intro ? esc(m.intro) : '<span style="color:var(--ink-4)">没有简介</span>') + '</p>' +
      '<div class="card-num"><span class="num">' + total + '</span><span class="unit">个节点</span>' +
      '<span class="unit" style="margin-left:auto">' + esc(relTime(m.last_updated) || '未开始') + '更新</span></div>' +
      '<div class="dist">' + dist + '</div>' +
      '<div class="card-foot"><span>已整理 ' + pct(done, total) + '%</span><span class="grow"></span>' +
      (conf ? '<span class="warn">待确认 ' + conf + '</span>' : '<span class="muted">' + done + ' / ' + total + '</span>') +
      '</div></article>';
  }

  function pendingRows(items, compact) {
    if (!items.length) {
      return '<div class="empty-line" style="padding:14px 16px">没有待确认条目。整理状态在节点页里改。</div>';
    }
    return items.map(function (it, i) {
      return '<div class="pitem-row">' +
        '<span class="idx">' + (i + 1) + '</span>' +
        '<div class="grow"><div class="lbl">' + esc(it.text) + '</div>' +
        '<div class="sub">' + kindLabel(it.sourceType) +
        (it.nodeNumber ? ' · ' + esc(it.nodeNumber) : '') +
        (it.nodeTitle ? ' ' + esc(it.nodeTitle) : '') + '</div></div>' +
        (it.nodeId ? '<button class="btn plain sm" data-node="' + it.nodeId + '">打开</button>' : '') +
        (!compact ? '<button class="btn ghost sm" data-resolve="' + esc(it.id || '') + '" data-node-id="' + esc(it.nodeId || '') + '">标记已确认</button>' : '') +
        '</div>';
    }).join('');
  }

  function kindLabel(t) {
    return t === 'status' ? '状态位' : t === 'inbox' ? '收件箱' : '节点区块';
  }

  function recentRows() {
    var rows = state.nodes.slice().sort(function (a, b) {
      return String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
    }).slice(0, 4);
    var out = rows.map(function (n) {
      var m = modOf(n);
      return '<div class="pitem-row"><span class="idx">·</span><div class="grow">' +
        '<div class="lbl" data-node="' + n.id + '">更新了「' + esc(n.title) + '」</div>' +
        '<div class="sub">' + esc(relTime(n.updated_at)) + ' · ' + esc(m ? m.name : '') + ' · ' + esc(n.status) + '</div>' +
        '</div></div>';
    }).join('');
    if (state.batches && state.batches.length) {
      out = '<div class="pitem-row"><span class="idx">↧</span><div class="grow">' +
        '<div class="lbl">' + esc(state.batches[0].label || '导入批次') + '</div>' +
        '<div class="sub">' + esc(fmtTime(state.batches[0].created_at)) + ' · 导入</div></div></div>' + out;
    }
    return out;
  }

  /* ================= 模块页 ================= */

  function moduleView() {
    var m = state.modules.filter(function (x) { return String(x.module_id) === String(state.moduleId); })[0];
    if (!m) return '<div class="empty"><div class="ring">?</div><h3>模块不存在</h3></div>';
    var rows = nodesOf(m.module_id);
    var flat = tree(rows);
    var counts = {};
    STATUS.forEach(function (st) { counts[st] = countStatus(rows, st); });
    var recent = rows.slice().sort(function (a, b) {
      return String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
    })[0];

    var html = '<div class="page-head"><div><h2>' + esc(m.name) + '</h2>' +
      '<p class="desc">' + (m.intro ? esc(m.intro) : '没有简介') + '</p></div>' +
      '<div class="grow"></div><div class="acts">' +
      '<button class="btn ghost" id="btn-mod-menu">模块设置</button>' +
      '<button class="btn primary" id="btn-new-node">新建节点</button></div></div>';

    html += '<div class="meta-row">' +
      '<span><span class="k">节点</span> <b>' + rows.length + '</b></span><span class="divider"></span>' +
      '<span><span class="k">已整理</span> <b>' + counts['已整理'] + '</b></span><span class="divider"></span>' +
      '<span><span class="k">整理中</span> <b>' + counts['整理中'] + '</b></span><span class="divider"></span>' +
      '<span><span class="k">待确认</span> <b>' + counts['待确认'] + '</b></span><span class="divider"></span>' +
      '<span><span class="k">已整理比例</span> <b>' + pct(counts['已整理'], rows.length) + '%</b></span>' +
      (m.archived_at ? '<span class="divider"></span><span style="color:var(--amber)">已归档</span>' : '') +
      '</div>';

    html += '<section class="sect"><div class="sect-head"><h3>完整目录</h3>' +
      '<span class="hint">' + rows.length + ' 个节点 · 支持无限层级</span></div>' +
      '<div class="sect-body flush">';

    if (!flat.length) {
      html += '<div class="tree-empty"><h3>这个模块还没有节点</h3>' +
        '<p>可以手动新建，也可以在「导入」里按模板一次写进多条。</p>' +
        '<button class="btn primary" id="empty-new-node">新建第一个节点</button></div>';
    } else {
      html += '<div class="tree">' + flat.map(function (row) {
        var n = row.node;
        var kids = rows.filter(function (x) { return x.parent_id === n.id; }).length;
        var on = state.view === 'node' && String(state.nodeId) === String(n.id);
        var conf = (state.pending || []).filter(function (p) { return p.nodeId === n.id; }).length;
        return '<div class="tnode' + (on ? ' on' : '') + '" data-node="' + n.id + '" style="margin-left:' + (row.depth * 18) + 'px">' +
          '<span class="caret ' + (kids ? 'open' : 'leaf') + '">▶</span>' +
          '<span class="code">' + esc(n.number || '·') + '</span>' +
          '<span class="title">' + esc(n.title) + '</span>' +
          '<span class="marks">' +
          (kids ? '<span class="pill" style="background:var(--line-2);color:var(--ink-3)">' + kids + ' 子节点</span>' : '') +
          (conf ? '<span class="pill confirm">' + conf + ' 待确认</span>' : '') +
          '<span class="pill ' + pillCls(n.status) + '">' + esc(n.status) + '</span></span>' +
          '<span class="stamp">' + esc(relTime(n.updated_at)) + '</span></div>';
      }).join('') + '</div>';
    }
    html += '</div></section>';

    html += '<section class="sect"><div class="sect-head"><h3>当前位置</h3>' +
      '<span class="hint">最近更新的节点</span></div><div class="sect-body">' +
      (recent ? '<div class="spot-body"><h3 data-node="' + recent.id + '">' + esc(recent.title) + '</h3>' +
        '<div class="spot-meta"><span class="pill ' + pillCls(recent.status) + '">' + esc(recent.status) + '</span>' +
        '<span class="muted small">' + esc(relTime(recent.updated_at)) + ' · 编号 ' + esc(recent.number || '—') + '</span></div></div>'
        : '<div class="empty-line">还没有节点</div>') +
      '</div></section>';

    html += '<section class="sect"><div class="sect-head"><h3>目录状态</h3>' +
      '<span class="hint">五状态之和等于节点总数</span></div><div class="sect-body">' +
      '<div class="stat-chips">' + STATUS.map(function (st) {
        return '<span class="stat-chip"><b>' + counts[st] + '</b>' + esc(st) + '</span>';
      }).join('') + '</div></div></section>';

    return html;
  }

  /* ================= 节点页 ================= */

  async function loadNode(id) {
    if (!id) return;
    state.nodeId = id;
    var res = await Promise.all([
      API.node(id),
      API.blocks(id),
      API.relationsFor(id),
      API.pendingList(),
      API.pendingLinks()
    ]);
    state.node = res[0] || null;
    state.blocks = res[1] || [];
    state.rels = res[2] || {};
    state.pending = (res[3] && res[3].items) || [];
    state.links = res[4] || [];
  }

  function blockOrder(b) {
    var i = BLOCK_TYPES.indexOf(b.type);
    return i < 0 ? 99 : i;
  }

  function nodeView() {
    var n = state.node;
    if (!n || String(n.id) !== String(state.nodeId)) {
      return '<div class="empty"><div class="ring">知</div><h3>正在读取节点…</h3></div>';
    }
    var m = (n.module && n.module.name) ? n.module : modOf(n);
    var rows = nodesOf(n.module_id);
    var flat = tree(rows);
    var idx = flat.map(function (r) { return r.node.id; }).indexOf(n.id);
    var prev = idx > 0 ? flat[idx - 1].node : null;
    var next = idx >= 0 && idx < flat.length - 1 ? flat[idx + 1].node : null;
    var nodePend = (state.pending || []).filter(function (p) { return p.nodeId === n.id; });
    var blocks = state.blocks.filter(function (b) { return b.type !== '待确认'; })
      .sort(function (a, b) { return (blockOrder(a) - blockOrder(b)) || ((a.sort_index || 0) - (b.sort_index || 0)); });

    var html = '<div class="node-grid"><div class="node-main">';

    html += '<div class="node-head">' +
      '<div class="code">' + esc(m ? (m.name || '') : '') + (n.number ? ' · ' + esc(n.number) : '') + '</div>' +
      '<h2>' + esc(n.title) + '</h2>' +
      '<div class="node-tools">' +
      '<select class="select" id="sel-status">' + STATUS.map(function (s) {
        return '<option value="' + s + '"' + (n.status === s ? ' selected' : '') + '>整理：' + s + '</option>';
      }).join('') + '</select>' +
      '<select class="select" id="sel-mastery">' + MASTERY.map(function (s) {
        return '<option value="' + s + '"' + ((n.mastery || '未学') === s ? ' selected' : '') + '>掌握：' + s + '</option>';
      }).join('') + '</select>' +
      '<button class="btn ghost sm" id="btn-rename">修改标题</button>' +
      '<div style="flex:1"></div>' +
      '<button class="btn plain sm" id="btn-del-node">删除</button>' +
      '</div>' +
      ((n.tags && n.tags.length)
        ? '<div class="tagline">' + n.tags.map(function (t) {
            return '<span class="tagchip">#' + esc(t) + '</span>';
          }).join('') + '</div>'
        : '') +
      '</div>';

    blocks.forEach(function (b, i) {
      html += blockSection(b, i);
    });

    html += '<section class="sect" id="sec-new"><div class="sect-body">' +
      '<button class="btn ghost sm" id="btn-new-block">＋ 新增区块</button>' +
      '<span class="save-note" style="margin-left:10px">类型来自类型字典；自定义区块允许任意标题</span>' +
      '</div></section>';

    html += '<section class="sect" id="sec-pending"><div class="sect-head"><h3>待确认</h3>' +
      '<span class="hint">' + nodePend.length + ' 条 · 与全库清单同源</span></div>' +
      '<div class="sect-body flush">' + (nodePend.length
        ? nodePend.map(function (it) {
            return '<div class="pitem-row"><span class="idx">◇</span><div class="grow">' +
              '<div class="lbl">' + esc(it.text) + '</div>' +
              '<div class="sub">' + kindLabel(it.sourceType) + ' · ' + esc(relTime(it.createdAt)) + '</div></div>' +
              '<button class="btn ghost sm" data-resolve="' + esc(it.id || '') + '" data-node-id="' + esc(it.nodeId || '') + '">标记已确认</button></div>';
          }).join('')
        : '<div class="empty-line" style="padding:14px 16px">这个节点没有待确认条目</div>') +
      '</div></section>';

    html += relationsSection(n, rows);

    html += '<section class="sect"><div class="sect-body">' +
      '<div class="sec-nav"><a class="btn plain sm' + (prev ? '' : ' disabled') + '"' +
      (prev ? ' data-node="' + prev.id + '"' : '') + '>← 上一节：' + esc(prev ? prev.title : '已是第一节') + '</a>' +
      '<span class="grow"></span>' +
      '<a class="btn plain sm' + (next ? '' : ' disabled') + '"' +
      (next ? ' data-node="' + next.id + '"' : '') + '>' + esc(next ? '下一节：' + next.title : '已是最后一节') + ' →</a></div>' +
      '</div></section>';

    html += '</div><aside class="node-side">' +
      '<div class="sec-nav"><div class="outline-title">本页大纲</div>' +
      blocks.map(function (b, i) {
        return '<a href="#sec-b' + i + '" data-jump="sec-b' + i + '">' + esc(b.title || b.type) + '</a>';
      }).join('') +
      '<a href="#sec-pending" data-jump="sec-pending">待确认</a>' +
      '<a href="#sec-rel" data-jump="sec-rel">关联知识</a></div>' +
      '<div class="sec-nav"><div class="outline-title">节点信息</div>' +
      '<div class="muted small">编号 ' + esc(n.number || '—') + '</div>' +
      '<div class="muted small">状态 ' + esc(n.status) + ' · 掌握 ' + esc(n.mastery || '未学') + '</div>' +
      '<div class="muted small">更新 ' + esc(fmtTime(n.updated_at)) + '</div>' +
      '<div class="muted small">关联 ' + relCount() + ' 条</div>' +
      '<div class="muted small" style="margin-top:8px">节点 ID 创建后保持不变</div>' +
      '</div></aside></div>';

    return html;
  }

  function blockSection(b, i) {
    var revealed = state.revealed[b.id];
    var locked = b.is_sensitive && revealed === undefined;
    var ro = b.type === '原大纲';
    var editing = !ro || state.open[b.id];

    var html = '<section class="sect" id="sec-b' + i + '">' +
      '<div class="sect-head"><h3>' + esc(b.type) + '</h3>' +
      (b.title && b.title !== b.type ? '<span class="hint">' + esc(b.title) + '</span>' : '') +
      '<span class="hint">' + (ro ? '只读保护' : '个人沉淀区') + '</span>' +
      '<span class="hint">' + esc(relTime(b.updated_at)) + '</span></div>' +
      '<div class="grow"></div>' +
      (b.is_sensitive ? '<span class="badge danger">敏感</span>' : '') +
      (b.is_sensitive ? (locked
        ? '<button class="btn primary sm" data-reveal="' + b.id + '">本次查看</button>'
        : '<span class="save-note">已解锁 · 仅本次</span>') : '') +
      '<button class="btn plain sm" data-sensitive="' + b.id + '" data-flag="' + (b.is_sensitive ? '0' : '1') + '">' +
      (b.is_sensitive ? '取消敏感' : '标记敏感') + '</button>' +
      (ro && locked ? '' : (ro
        ? '<button class="btn plain sm" data-unlock-block="' + b.id + '">' + (editing ? '收起编辑' : '解锁编辑') + '</button>'
        : '')) +
      '</div><div class="sect-body">';

    if (locked) {
      html += '<div class="secret quiet"><span class="lk">◉</span>' +
        '<span>此段落被标记为敏感，正文由服务端置空 · 点「本次查看」经受控通道取回，并写入事件流水</span></div>';
    } else if (!editing) {
      html += '<div class="prose">' + esc(b.content || '') + '</div>';
    } else {
      if (b.is_sensitive) html += '<div class="secret-unlocked">已解锁 · 仅本次有效，刷新或离开后重新隐藏</div>';
      html += '<textarea class="editor" data-editor="' + b.id + '" placeholder="用自己的话写一遍，写不出来说明还没懂">' +
        esc(revealed !== undefined ? revealed : (b.content || '')) + '</textarea>' +
        '<div class="save-row"><button class="btn primary" data-save-block="' + b.id + '">保存</button>' +
        '<span class="save-note" data-note="' + b.id + '">保存即写入服务端并回读校验</span></div>';
    }
    html += '</div></section>';
    return html;
  }

  function relCount() {
    if (!state.rels) return 0;
    var seen = {};
    var ids = [];
    REL_GRP.forEach(function (g) {
      (state.rels[g.key] || []).forEach(function (r) {
        if (!seen[r.id]) { seen[r.id] = true; ids.push(r.id); }
      });
    });
    return ids.length;
  }

  function relGroups() {
    var seen = {};
    return REL_GRP.map(function (g) {
      var items = (state.rels && state.rels[g.key]) || [];
      var uniq = [];
      items.forEach(function (r) {
        if (r.id && seen[r.id]) return;
        if (r.id) seen[r.id] = true;
        uniq.push(r);
      });
      return { meta: g, items: uniq };
    });
  }

  function relationsSection(n, rows) {
    var groups = relGroups();
    var total = relCount();
    var links = (state.links || []).filter(function (l) { return l.from_node === n.id; });
    var peers = rows.filter(function (x) { return String(x.id) !== String(n.id); });

    var html = '<section class="sect" id="sec-rel"><div class="sect-head"><h3>关联知识</h3>' +
      '<span class="hint">双向同步 · 六组关联</span><div class="grow"></div>' +
      '<span class="hint">' + total + ' 条</span></div><div class="sect-body flush">';

    if (!total) {
      html += '<div class="empty-line" style="padding:14px 16px">这个节点还没有关联。下面可以直接建一条。</div>';
    } else {
      groups.forEach(function (g) {
        if (!g.items.length) return;
        html += '<div class="rel-grp"><div class="rel-grp-head"><span class="ico">' + g.meta.ico + '</span>' +
          '<h4>' + esc(g.meta.name) + '</h4><span class="n">' + g.items.length + '</span></div>' +
          '<div class="rel-grp-body">' + g.items.map(function (r) {
            return '<div class="relrow"><span class="peer" data-node="' + esc(r.other_id || '') + '">' +
              (r.other_number ? '<span class="code">' + esc(r.other_number) + '</span> ' : '') +
              esc(r.other_title || '（目标缺失）') + '</span>' +
              '<span class="pill">' + esc(r.type || g.meta.name) + '</span>' +
              (r.note ? '<span class="note">' + esc(r.note) + '</span>' : '') +
              (r.direction === 'in' ? '<span class="dir">反向显示</span>' : '') +
              '</div>';
          }).join('') + '</div></div>';
      });
    }

    html += '<div class="linkform">' +
      '<select id="link-kind">' + REL_TYPES.map(function (k) {
        return '<option value="' + k + '">' + k + '</option>';
      }).join('') + '</select>' +
      '<select id="link-peer">' + (peers.length ? peers.map(function (p) {
        return '<option value="' + p.id + '">' + (p.number ? p.number + ' ' : '') + esc(p.title) + '</option>';
      }).join('') : '<option value="">这个模块里还没有其他节点</option>') + '</select>' +
      '<input id="link-note" placeholder="一句话说明关系（选填）" maxlength="60" />' +
      '<button class="btn ghost sm" id="btn-link">建立关联</button>' +
      '</div>';

    if (links.length) {
      html += '<div class="rel-grp" style="margin-top:6px"><div class="rel-grp-head"><span class="ico">◌</span>' +
        '<h4>待连接</h4><span class="n">' + links.length + '</span></div><div class="rel-grp-body">' +
        links.map(function (l) {
          return '<div class="relrow"><span class="peer">' + esc(l.target_text) + '</span>' +
            '<span class="pill">' + esc(l.type) + '</span>' +
            (l.note ? '<span class="note">' + esc(l.note) + '</span>' : '') +
            '<span class="dir">目标尚未建立</span></div>';
        }).join('') + '</div></div>';
    }

    html += '</div></section>';
    return html;
  }

  async function loadPending() {
    var r = await API.pendingList();
    state.pending = (r && r.items) || [];
  }
  async function loadMaterials() {
    state.materials = await API.materials();
  }
  async function loadBatches() {
    state.batches = await API.batches();
  }
  async function loadVersions() {
    state.versions = await API.versions();
  }
  async function loadTrash() {
    state.trash = await API.trashNodes();
  }

  /* ================= 待确认统一清单 ================= */

  function pendingView() {
    var items = state.pending || [];
    var tab = state.tab.pending || 'all';
    var kinds = [
      { k: 'all', label: '全部' },
      { k: 'block', label: '节点区块' },
      { k: 'status', label: '状态位' },
      { k: 'inbox', label: '收件箱' }
    ];
    var counts = {
      all: items.length,
      block: items.filter(function (i) { return (i.sourceType || 'block') === 'block'; }).length,
      status: items.filter(function (i) { return i.sourceType === 'status'; }).length,
      inbox: items.filter(function (i) { return i.sourceType === 'inbox'; }).length
    };
    var list = tab === 'all' ? items : items.filter(function (i) { return (i.sourceType || 'block') === tab; });

    var html = '<div class="page-head"><div><h2>待确认统一清单</h2>' +
      '<p class="desc">节点区块、整理状态与收件箱同源汇总，每一条都能跳回出处。</p></div></div>' +
      '<div class="tabs">' + kinds.map(function (k) {
        return '<button class="tab' + (tab === k.k ? ' on' : '') + '" data-tab="pending:' + k.k + '">' +
          k.label + ' ' + counts[k.k] + '</button>';
      }).join('') + '</div>';

    html += '<section class="sect"><div class="sect-body flush">' +
      (list.length ? list.map(function (it, i) {
        return '<div class="pitem-row"><span class="idx">' + (i + 1) + '</span><div class="grow">' +
          '<div class="lbl">' + esc(it.text) + '</div>' +
          '<div class="sub">' + kindLabel(it.sourceType) +
          (it.nodeNumber ? ' · ' + esc(it.nodeNumber) : '') +
          (it.nodeTitle ? ' ' + esc(it.nodeTitle) : '') +
          ' · ' + esc(relTime(it.createdAt)) + '</div></div>' +
          (it.nodeId ? '<button class="btn plain sm" data-node="' + it.nodeId + '">打开出处</button>' : '') +
          '<button class="btn ghost sm" data-resolve="' + esc(it.id || '') + '" data-node-id="' + esc(it.nodeId || '') + '">标记已确认</button></div>';
      }).join('') : '<div class="empty-line" style="padding:16px">这一类没有待确认条目</div>') +
      '</div></section>';

    return html;
  }

  /* ================= 资料库 ================= */

  function materialsView() {
    var rows = state.materials || [];
    var html = '<div class="page-head"><div><h2>资料库</h2>' +
      '<p class="desc">原稿留档、敏感保护与拆解状态。正文默认由服务端置空，取回要经受控通道。</p></div></div>';
    if (!rows.length) {
      return html + '<div class="empty"><div class="ring">▤</div><h3>还没有资料</h3>' +
        '<p>导入的原稿会留档在这里，正文与敏感段落分开管理。</p></div>';
    }
    html += '<section class="sect"><div class="sect-body flush">' + rows.map(function (mt) {
      var opened = state.open['mt' + mt.id];
      var body = state.revealed['mt' + mt.id];
      return '<div class="batch"><div class="grow">' +
        '<div class="lbl">' + esc(mt.title) + ' ' +
        (mt.is_sensitive ? '<span class="badge danger">含敏感内容</span>' : '') + '</div>' +
        '<div class="sub">' + esc(mt.status || '未拆解') + ' · ' + esc(relTime(mt.created_at)) + '</div>' +
        (opened ? '<div class="prose" style="margin-top:8px">' +
          (mt.is_sensitive && body === undefined
            ? '<div class="secret quiet"><span class="lk">◉</span><span>此资料含敏感内容，正文由服务端置空</span></div>'
            : esc(body !== undefined ? body : (mt.body || ''))) + '</div>' : '') +
        '</div>' +
        (mt.is_sensitive
          ? '<button class="btn ghost sm" data-reveal-material="' + mt.id + '">本次查看</button>'
          : '') +
        '<button class="btn plain sm" data-open-material="' + mt.id + '">' + (opened ? '收起' : '展开正文') + '</button>' +
        '</div>';
    }).join('') + '</div></section>';
    return html;
  }

  /* ================= 导入批次 ================= */

  function batchesView() {
    var rows = state.batches || [];
    var html = '<div class="page-head"><div><h2>导入批次与精确撤销</h2>' +
      '<p class="desc">只回滚该批写入，不影响之后手写的内容。</p></div></div>';
    if (!rows.length) {
      return html + '<div class="empty"><div class="ring">⇄</div><h3>还没有导入批次</h3>' +
        '<p>用「导入」写入的每一批都会记在这里，可以精确撤销。</p></div>';
    }
    html += '<section class="sect"><div class="sect-body flush">' + rows.map(function (b) {
      return '<div class="batch' + (b.undone ? ' done' : '') + '"><div class="grow">' +
        '<div class="lbl">' + esc(b.label || '导入批次') + '</div>' +
        '<div class="sub">' + esc(fmtTime(b.created_at)) + (b.undone ? ' · 已撤销' : '') + '</div></div>' +
        '<span class="n">' + (b.created_count || 0) + ' 新建 · ' + (b.updated_count || 0) + ' 更新</span>' +
        (b.undone ? '' : '<button class="btn ghost sm" data-undo="' + b.id + '">撤销</button>') +
        '</div>';
    }).join('') + '</div></section>';
    return html;
  }

  /* ================= 回收站 ================= */

  function trashView() {
    var rows = state.trash || [];
    var html = '<div class="page-head"><div><h2>回收站</h2>' +
      '<p class="desc">删除的节点保留 30 天，恢复时连同状态与关联一起还原。</p></div></div>';
    if (!rows.length) {
      return html + '<div class="empty"><div class="ring">▥</div><h3>回收站是空的</h3>' +
        '<p>删除节点后会出现在这里，30 天内可恢复。</p></div>';
    }
    html += '<section class="sect"><div class="sect-body flush">' + rows.map(function (n) {
      var m = state.modules.filter(function (x) { return String(x.module_id) === String(n.module_id); })[0];
      var left = 30 - Math.floor((Date.now() - new Date(n.deleted_at).getTime()) / 86400000);
      return '<div class="batch"><div class="grow">' +
        '<div class="lbl">' + esc(n.number ? n.number + ' ' : '') + esc(n.title) + '</div>' +
        '<div class="sub">' + esc(m ? m.name : '') + ' · 删除于 ' + esc(fmtTime(n.deleted_at)) + '</div></div>' +
        '<span class="n">剩余 ' + Math.max(left, 0) + ' 天</span>' +
        '<button class="btn ghost sm" data-restore="' + n.id + '">恢复</button></div>';
    }).join('') + '</div></section>';
    return html;
  }

  /* ================= 搜索 ================= */

  async function doSearch(q) {
    state.keys.results = await API.search(q, {});
  }

  function searchView() {
    var q = (state.query || '').trim();
    var html = '<div class="page-head"><div><h2>找到知识，也找到它的来路</h2>' +
      '<p class="desc">标题、正文、标签与资料在同一处命中；敏感正文不会被关键词捞出来。</p></div></div>';
    if (!q) {
      return html + '<div class="empty"><div class="ring">⌕</div><h3>输入关键词</h3>' +
        '<p>顶部搜索框输入后回车。正文命中走视图，敏感段落 content 为 null，搜不到。</p></div>';
    }
    var r = state.keys.results;
    if (!r) return html + '<div class="empty"><div class="ring">⌕</div><h3>检索中…</h3></div>';
    var total = (r.nodes || []).length + (r.blocks || []).length + (r.materials || []).length;
    html += '<div class="meta-row"><span><span class="k">命中</span> <b>' + total + '</b> 条</span>' +
      '<span class="divider"></span><span><span class="k">知识</span> <b>' + (r.nodes || []).length + '</b></span>' +
      '<span class="divider"></span><span><span class="k">正文段落</span> <b>' + (r.blocks || []).length + '</b></span>' +
      '<span class="divider"></span><span><span class="k">资料</span> <b>' + (r.materials || []).length + '</b></span></div>';

    if (!total) {
      return html + '<div class="empty"><div class="ring">∅</div><h3>没有找到</h3>' +
        '<p>换个词试试，或者去模块里翻目录树。</p></div>';
    }

    html += '<section class="sect"><div class="sect-head"><h3>知识节点</h3>' +
      '<span class="hint">' + (r.nodes || []).length + ' 条</span></div><div class="sect-body flush">' +
      ((r.nodes || []).length ? r.nodes.map(function (n) {
        var m = state.modules.filter(function (x) { return String(x.module_id) === String(n.module_id); })[0];
        return '<div class="result" data-node="' + n.id + '"><h4>' + hl(n.title, q) + '</h4>' +
          '<div class="path">' + esc(m ? m.name : '') + (n.number ? ' · ' + esc(n.number) : '') +
          ' · ' + esc(n.status) + '</div></div>';
      }).join('') : '<div class="empty-line" style="padding:14px 16px">没有节点命中</div>') +
      '</div></section>';

    html += '<section class="sect"><div class="sect-head"><h3>正文段落</h3>' +
      '<span class="hint">' + (r.blocks || []).length + ' 条</span></div><div class="sect-body flush">' +
      ((r.blocks || []).length ? r.blocks.map(function (b) {
        var n = b.node || {};
        return '<div class="result" data-node="' + esc(n.id || b.node_id) + '"><h4>' +
          esc(n.number ? n.number + ' ' : '') + esc(n.title || '') + '</h4>' +
          '<div class="path">' + esc(b.type) + '</div>' +
          '<div class="snip">' + hl(snippet(b.content, q), q) + '</div></div>';
      }).join('') : '<div class="empty-line" style="padding:14px 16px">没有正文命中（敏感段落不在检索范围）</div>') +
      '</div></section>';

    html += '<section class="sect"><div class="sect-head"><h3>资料</h3>' +
      '<span class="hint">' + (r.materials || []).length + ' 条</span></div><div class="sect-body flush">' +
      ((r.materials || []).length ? r.materials.map(function (mt) {
        return '<div class="result" data-material="' + mt.id + '"><h4>' + hl(mt.title, q) + '</h4>' +
          '<div class="snip">' + hl(snippet(mt.body, q), q) + '</div></div>';
      }).join('') : '<div class="empty-line" style="padding:14px 16px">没有资料命中</div>') +
      '</div></section>';

    return html;
  }

  function snippet(text, q, len) {
    if (text === null || text === undefined) return '';
    var s = String(text).replace(/\s+/g, ' ');
    if (!q) return s.slice(0, len || 90);
    var i = s.toLowerCase().indexOf(String(q).toLowerCase());
    if (i < 0) return s.slice(0, len || 90);
    var start = Math.max(0, i - 30);
    return (start ? '…' : '') + s.slice(start, start + (len || 90)) + '…';
  }

  function hl(text, kw) {
    var safe = esc(text || '');
    if (!kw) return safe;
    var pattern = esc(kw).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try {
      return safe.replace(new RegExp('(' + pattern + ')', 'gi'), '<mark>$1</mark>');
    } catch (e) { return safe; }
  }

  /* ================= 结构化导入 ================= */

  function importView() {
    var p = state.preview;
    var mods = activeModules();
    var rep = p ? p.report : null;
    var step = p ? (state.keys.receipt ? 4 : 3) : 1;

    var html = '<div class="page-head"><div><h2>把整理稿变成知识体系</h2>' +
      '<p class="desc">粘贴标准模板，先预览结构、匹配结果与副作用，再决定是否写入。</p></div></div>';

    html += '<div class="steps">' +
      ['粘贴内容', '导入预览', '写入策略', '完成回执'].map(function (s, i) {
        return '<div class="step' + (step === i + 1 ? ' on' : (step > i + 1 ? ' done' : '')) + '">' +
          '<span class="n">' + (i + 1) + '</span>' + s + '</div>';
      }).join('') + '</div>';

    html += '<section class="sect"><div class="sect-head"><h3>1 · 粘贴内容</h3>' +
      '<span class="hint">支持 # 层级、[字段] 与关联三段式语法</span></div><div class="sect-body">' +
      '<textarea class="editor" id="import-text" placeholder="# 模块：数据治理与指标体系&#10;&gt; 一句话简介&#10;&#10;## 2.1 生产效率指标&#10;[我的理解] OEE 的核心不是公式，而是口径。&#10;[待确认] 计划内保养是否从负载时间中扣除？&#10;[关联] 上游依赖 ｜ 2.2 质量指标体系 ｜ 先明确时间分类">' +
      esc(state.importText) + '</textarea>' +
      '<div class="save-row"><button class="btn primary" id="btn-parse">解析预览</button>' +
      '<button class="btn ghost" id="btn-sample">填入示例</button>' +
      '<button class="btn plain" id="btn-clear">清空</button>' +
      '<span class="save-note">写入目标：' +
      '<select class="select" id="import-target" style="margin-left:6px">' +
      '<option value=""' + (!state.importTarget ? ' selected' : '') + '>按模板里的模块名</option>' +
      mods.map(function (m) {
        return '<option value="' + m.module_id + '"' + (String(state.importTarget) === String(m.module_id) ? ' selected' : '') + '>' +
          esc(m.name) + '</option>';
      }).join('') + '</select></span>' +
      '</div></div></section>';

    html += '<section class="sect"><div class="sect-head"><h3>2 · 导入预览</h3>' +
      '<span class="hint">' + (p ? '模板版本 ' + esc(p.report.templateVersion || '—') : '待解析') + '</span></div>' +
      '<div class="sect-body">';
    if (!p) {
      html += '<div class="empty-line">粘贴内容后点「解析预览」。这里显示的节点数、匹配与副作用都来自真实解析结果，不是示例数字。</div>';
    } else {
      html += '<div class="pstat">' +
        '<div><div class="v">' + rep.newNodes + '</div><div class="k">新建节点</div></div>' +
        '<div><div class="v">' + rep.updateNodes + '</div><div class="k">更新节点</div></div>' +
        '<div><div class="v">' + (rep.relationMatches + rep.relationPending) + '</div><div class="k">关联</div></div>' +
        '<div><div class="v">' + rep.unrecognized + '</div><div class="k">未识别段落</div></div>' +
        '</div>';
      if (p.parsed.nodes && p.parsed.nodes.length) {
        html += '<div class="plist">' + p.parsed.nodes.map(function (n) {
          return '<div class="pitem"><span class="c">' + esc(n.number || '·') + '</span>' +
            '<span class="t">' + esc(n.title) + '</span>' +
            '<span class="b">' + (n.mode === 'update' ? '更新' : '新建') + '</span></div>';
        }).join('') + '</div>';
      }
      html += '<div class="note-block"><div class="nb-title">本次写入的副作用</div><ul>' +
        '<li>写区块 ' + rep.blockWrites + ' 段，敏感区块 ' + rep.sensitiveBlocks + ' 段</li>' +
        '<li>写入前自动存一份整库版本（' + (rep.sideEffects && rep.sideEffects.autoSnapshot ? '已启用' : '未启用') + '）</li>' +
        '<li>替换策略：' + esc(p.plan.strategy) + '；模板未提及的自定义区块不会被替换</li>' +
        '</ul></div>';
      html += '<div class="save-row"><span class="save-note">写入策略</span>' +
        '<select class="select" id="import-strategy">' +
        '<option value="append"' + (state.strategy === 'append' ? ' selected' : '') + '>追加补充（默认）</option>' +
        '<option value="replace"' + (state.strategy === 'replace' ? ' selected' : '') + '>完全替换本次模板提及的字段</option>' +
        '</select>' +
        '<button class="btn primary" id="btn-do-import">确认写入 ' + (rep.newNodes + rep.updateNodes) + ' 条</button></div>';
    }
    html += '</div></section>';

    if (state.keys.receipt) {
      html += '<section class="sect"><div class="sect-head"><h3>4 · 完成回执</h3>' +
        '<span class="hint">可在「导入批次」精确撤销</span></div><div class="sect-body">' +
        '<div class="note-block ok"><div class="nb-title">' + esc(state.keys.receipt.title || '写入完成') + '</div>' +
        '<div class="small">' + esc(state.keys.receipt.detail || '') + '</div></div>' +
        '<div class="save-row"><button class="btn ghost" data-go="#/batches">查看导入批次</button>' +
        '<button class="btn plain" data-go="#/home">回到首页</button></div></div></section>';
    }

    html += '<section class="sect"><div class="sect-head"><h3>模板语法速览</h3>' +
      '<span class="hint">语法与字段白名单</span></div><div class="sect-body">' +
      '<div class="tbl" style="border:1px solid var(--line);border-radius:10px;overflow:hidden">' +
      '<table><tbody>' +
      '<tr><td><code># 层级</code></td><td>生成模块、章节与知识节点</td></tr>' +
      '<tr><td><code>[字段]</code></td><td>写入对应内容区块（原大纲 / 我的理解 / 易混淆 / 例子与案例 / 回答结论 / 待确认）</td></tr>' +
      '<tr><td><code>[关联]</code></td><td>类型 ｜ 目标路径 ｜ 说明；目标不存在则转为待连接</td></tr>' +
      '<tr><td><code>[来源]</code></td><td>类型 ｜ 出处 ｜ 时间 ｜ 可信度</td></tr>' +
      '<tr><td><code>[状态]</code></td><td>控制字段，不会生成自定义区块</td></tr>' +
      '</tbody></table></div>' +
      '<p class="small muted" style="margin:12px 0 0">默认保护你的内容：追加补充是默认策略，未在模板中出现的自定义区块不会被替换。</p>' +
      '</div></section>';

    return html;
  }

  /* ================= 导出与数据安全 ================= */

  function exportView() {
    var t = state.tab.export || 'export';
    var tabs = [
      { k: 'export', label: '导出面板' },
      { k: 'backup', label: '备份与恢复' },
      { k: 'version', label: '整库版本历史' },
      { k: 'gate', label: '访问口令' },
      { k: 'dict', label: '类型字典与配置' }
    ];
    var html = '<div class="page-head"><div><h2>导出与数据安全</h2>' +
      '<p class="desc">阅读导出、全量备份、整库版本与访问保护集中管理。</p></div></div>' +
      '<div class="tabs">' + tabs.map(function (x) {
        return '<button class="tab' + (t === x.k ? ' on' : '') + '" data-tab="export:' + x.k + '">' + x.label + '</button>';
      }).join('') + '</div>';

    if (t === 'export') {
      var r = state.keys.exportResult;
      html += '<section class="sect"><div class="sect-head"><h3>阅读版导出</h3>' +
        '<span class="hint">Markdown 开放格式 · 敏感内容在服务端就被过滤</span></div><div class="sect-body">' +
        '<div class="form-grid"><label class="field"><span>导出范围</span>' +
        '<select class="select" id="export-module"><option value="">整库</option>' +
        activeModules().map(function (m) {
          return '<option value="' + m.module_id + '">' + esc(m.name) + '</option>';
        }).join('') + '</select></label></div>' +
        '<div class="save-row"><button class="btn primary" id="btn-export">导出 Markdown</button>' +
        '<span class="save-note">' + (r
          ? '已生成 ' + esc(r.filename) + ' · ' + (r.lineCount || 0) + ' 行 · 隐藏敏感区块 ' + (r.maskedBlocks || 0) + ' 段'
          : '导出文件不含任何未解锁的敏感正文') + '</span></div>' +
        '<p class="small muted" style="margin:14px 0 0">服务端生成文件，前端只负责下载；敏感段落在这里是占位符而非正文。</p>' +
        '</div></section>';
    }

    if (t === 'backup') {
      var b = state.keys.backupResult;
      html += '<section class="sect"><div class="sect-head"><h3>全量备份包</h3>' +
        '<span class="hint">JSON 开放格式 · 附件与正文分开过滤</span></div><div class="sect-body">' +
        '<div class="meta-row" style="margin:0 0 14px">' +
        '<span><span class="k">上次备份</span> <b>' + esc(state.stats.lastBackupAt ? fmtTime(state.stats.lastBackupAt) : '还没有备份') + '</b></span>' +
        '<span class="divider"></span><span><span class="k">上次体积</span> <b>' + fmtBytes(state.stats.lastBackupBytes || 0) + '</b></span>' +
        '</div>' +
        '<div class="save-row"><button class="btn primary" id="btn-backup">生成并下载备份</button>' +
        '<span class="save-note">' + (b ? '已生成 ' + esc(b.filename) + ' · ' + fmtBytes(b.bytes) + ' · 隐藏敏感区块 ' + b.maskedBlocks : '备份文件里的敏感正文为 null') + '</span></div>' +
        '<div class="note-block warn" style="margin-top:14px"><div class="nb-title">恢复口径</div>' +
        '<div class="small">本期只提供备份导出；从备份写入数据库的恢复预览尚未提供，恢复请走「结构化导入」，避免绕过批次日志。</div></div>' +
        '</div></section>';
    }

    if (t === 'version') {
      var vs = state.versions || [];
      var vv = state.keys.versionView;
      html += '<section class="sect"><div class="sect-head"><h3>整库版本历史</h3>' +
        '<span class="hint">' + vs.length + ' 个版本 · 回滚前先自动保存当前版本</span></div><div class="sect-body">' +
        '<div class="save-row"><input class="input" id="version-label" placeholder="里程碑名称（选填）" maxlength="40" />' +
        '<button class="btn ghost" id="btn-version">存一个里程碑</button></div>';
      if (!vs.length) {
        html += '<div class="empty-line" style="margin-top:12px">还没有版本。导入写入前会自动生成，也可以手动存里程碑。</div>';
      } else {
        html += '<div style="margin-top:6px">' + vs.map(function (v) {
          return '<div class="vrow"><span class="t">' + esc(fmtTime(v.created_at)) + '</span>' +
            '<span class="sz">' + esc(v.label || v.kind || '版本') + '</span>' +
            '<span class="grow"></span>' +
            '<button class="btn plain sm" data-view-version="' + v.id + '">只读查看</button>' +
            '<button class="btn plain sm" data-rollback="' + v.id + '">回滚</button></div>';
        }).join('') + '</div>';
      }
      if (vv) {
        html += '<div class="note-block" style="margin-top:14px"><div class="nb-title">只读版本：' +
          esc(vv.label || vv.kind || '') + ' · ' + esc(fmtTime(vv.created_at)) + '</div>' +
          '<div class="small">此视图不产生任何写入。版本内容摘要：' +
          esc(summarizeVersion(vv)) + '</div></div>';
      }
      html += '</div></section>';
    }

    if (t === 'gate') {
      html += '<section class="sect"><div class="sect-head"><h3>访问口令与访问范围</h3>' +
        '<span class="hint">在线访问的安全底线</span></div><div class="sect-body">' +
        '<div class="meta-row" style="margin:0 0 14px">' +
        '<span><span class="k">当前账号</span> <b>' + esc(userLabel()) + '</b></span><span class="divider"></span>' +
        '<span><span class="k">校验方式</span> <b>Supabase Auth 邮箱 + 口令</b></span></div>' +
        '<p class="small" style="line-height:1.9;margin:0 0 14px">' +
        '口令在服务端校验：未持有有效会话时，数据库接口返回空或 401，目录、节点标题与正文都不会下发。' +
        '敏感段落再叠一层：视图中正文为 null，取回要经受控函数并写事件。</p>' +
        '<div class="save-row"><button class="btn ghost" id="btn-lock">锁定并退出</button>' +
        '<span class="save-note">锁定后回到校验页，需要重新输入口令</span></div>' +
        '</div></section>';
    }

    if (t === 'dict') {
      html += '<section class="sect"><div class="sect-head"><h3>类型字典</h3>' +
        '<span class="hint">存储值保持原编码，显示名与排序从字典读取</span></div><div class="sect-body">' +
        '<div class="tbl" style="border:1px solid var(--line);border-radius:10px;overflow:hidden"><table>' +
        '<thead><tr><th>域</th><th>取值</th><th>状态</th></tr></thead><tbody>' +
        '<tr><td><b>整理状态</b></td><td>' + STATUS.join(' / ') + '</td><td>启用</td></tr>' +
        '<tr><td><b>掌握状态</b></td><td>' + MASTERY.join(' / ') + '</td><td>启用</td></tr>' +
        '<tr><td><b>关联类型</b></td><td>' + REL_TYPES.join(' / ') + '</td><td>启用 · 锁定</td></tr>' +
        '<tr><td><b>区块类型</b></td><td>' + BLOCK_TYPES.join(' / ') + '</td><td>启用 · 预设锁定</td></tr>' +
        '</tbody></table></div>' +
        '<div class="meta-row" style="margin:14px 0 0">' +
        '<span><span class="k">schema_version</span> <b>' + esc(state.stats.schemaVersion || '—') + '</b></span>' +
        '<span class="divider"></span><span><span class="k">区块</span> <b>' + (state.stats.blocks || 0) + '</b></span>' +
        '<span class="divider"></span><span><span class="k">关联</span> <b>' + (state.stats.relations || 0) + '</b></span>' +
        '</div>' +
        '<p class="small muted" style="margin:12px 0 0">字典为前端只读展示：新增类型需要在服务端字典表登记后才会出现在这里。</p>' +
        '</div></section>';
    }

    return html;
  }

  function summarizeVersion(v) {
    if (!v) return '—';
    var p = v.payload || {};
    if (p.modules) return '模块 ' + (p.modules.length || 0) + ' · 节点 ' + ((p.nodes || []).length) + ' · 区块 ' + ((p.blocks || []).length);
    return '版本 ' + (v.id || '') + '（内容摘要由服务端视图提供）';
  }

  /* ================= 双向关联枢纽 ================= */

  async function loadHub() {
    if (state.hub) return;
    var groups = {};
    REL_GRP.forEach(function (g) { groups[g.key] = []; });
    var edges = [];
    var seen = {};
    var nodes = state.nodes.slice();
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var r = await API.relationsFor(n.id);
      REL_GRP.forEach(function (g) {
        (r[g.key] || []).forEach(function (rel) {
          var key = rel.id || (n.id + '>' + rel.other_id);
          if (seen[key]) return;
          seen[key] = true;
          groups[g.key].push({
            id: rel.id, type: rel.type, note: rel.note, direction: rel.direction,
            other_id: rel.other_id, other_title: rel.other_title, other_number: rel.other_number,
            from: n, fromTitle: n.title, fromNumber: n.number
          });
          if (rel.type === '上游依赖' || rel.type === '下游延伸') {
            if (rel.direction === 'in') edges.push([rel.other_id, n.id, n.title, rel.other_title]);
            else edges.push([n.id, rel.other_id, n.title, rel.other_title]);
          }
        });
      });
    }
    state.hub = { groups: groups, edges: edges, links: state.links || [] };
  }

  function findCycles(edges) {
    var adj = {};
    edges.forEach(function (e) {
      (adj[e[0]] = adj[e[0]] || []).push(e);
    });
    var cycles = [];
    var color = {};
    var stack = [];
    function dfs(u) {
      color[u] = 1; stack.push(u);
      (adj[u] || []).forEach(function (e) {
        var v = e[1];
        if (color[v] === 1) {
          var at = stack.indexOf(v);
          if (at >= 0) cycles.push(stack.slice(at).concat([v]));
        } else if (!color[v]) dfs(v);
      });
      color[u] = 2; stack.pop();
    }
    edges.forEach(function (e) { if (!color[e[0]]) dfs(e[0]); });
    return cycles;
  }

  function hubView() {
    if (!state.hub) return '<div class="empty"><div class="ring">⇄</div><h3>正在汇总关联…</h3></div>';
    var g = state.hub.groups;
    var total = REL_GRP.reduce(function (s, k) { return s + g[k.key].length; }, 0);
    var cycles = findCycles(state.hub.edges);
    var links = state.hub.links;

    var html = '<div class="page-head"><div><h2>双向关联枢纽</h2>' +
      '<p class="desc">让知识、待确认与资料彼此回链，失效与待连接都有明确去处。</p></div></div>' +
      '<div class="meta-row"><span><span class="k">六组关联</span> <b>' + total + '</b></span>' +
      '<span class="divider"></span><span><span class="k">待连接</span> <b>' + links.length + '</b></span>' +
      '<span class="divider"></span><span><span class="k">成环提示</span> <b>' + cycles.length + '</b></span></div>';

    if (cycles.length) {
      html += '<div class="note-block warn"><div class="nb-title">成环提示</div><div class="small">' +
        cycles.map(function (c) {
          return c.map(function (id) {
            var n = nodeOf(id);
            return esc(n ? n.title : String(id).slice(0, 6));
          }).join(' → ');
        }).join('；') + '。仅提示，不阻止保存。</div></div>';
    }

    html += '<section class="sect"><div class="sect-head"><h3>六组关联</h3>' +
      '<span class="hint">只存一份，另一端自动出现反向条目</span></div><div class="sect-body flush">';
    REL_GRP.forEach(function (meta) {
      var items = g[meta.key];
      html += '<div class="rel-grp"><div class="rel-grp-head"><span class="ico">' + meta.ico + '</span>' +
        '<h4>' + esc(meta.name) + '</h4><span class="n">' + items.length + '</span></div>' +
        '<div class="rel-grp-body">' + (items.length ? items.map(function (r) {
          return '<div class="relrow"><span class="peer" data-node="' + esc(r.other_id || '') + '">' +
            (r.other_number ? '<span class="code">' + esc(r.other_number) + '</span> ' : '') +
            esc(r.other_title || '（目标缺失）') + '</span>' +
            '<span class="pill">' + esc(r.type || meta.name) + '</span>' +
            (r.note ? '<span class="note">' + esc(r.note) + '</span>' : '') +
            '<span class="dir">来自 ' + esc(r.fromNumber || '') + ' ' + esc(r.fromTitle || '') + '</span></div>';
        }).join('') : '<div class="empty-line">这一组还没有关联</div>') + '</div></div>';
    });
    html += '</div></section>';

    html += '<section class="sect"><div class="sect-head"><h3>待连接</h3>' +
      '<span class="hint">目标尚不存在，文字与说明已保留</span></div><div class="sect-body flush">' +
      (links.length ? links.map(function (l) {
        var from = nodeOf(l.from_node);
        return '<div class="relrow" style="padding:10px 16px"><span class="peer">' + esc(l.target_text) + '</span>' +
          '<span class="pill">' + esc(l.type) + '</span>' +
          (l.note ? '<span class="note">' + esc(l.note) + '</span>' : '') +
          '<span class="dir">来源 ' + esc(from ? (from.number || '') + ' ' + from.title : '') + '</span></div>';
      }).join('') : '<div class="empty-line" style="padding:14px 16px">没有待连接条目</div>') +
      '</div></section>';

    return html;
  }

  /* ================= 功能中心 ================= */

  function settingsView() {
    var t = state.stats || {};
    var items = [
      ['home', '首页与模块目录', '总览、模块卡片、目录树', '可用'],
      ['m', '节点与区块', '三区结构：原大纲只读、个人沉淀、自定义扩展', '可用'],
      ['hub', '双向关联', '六组关联、成环提示、待连接', '可用'],
      ['pending', '待确认清单', '区块、状态位、收件箱同源', '可用'],
      ['materials', '资料库', '正文受控取回、敏感占位', '可用'],
      ['import', '结构化导入', '四步预览、批次撤销', '可用'],
      ['export', '导出与安全', 'Markdown 导出、备份、整库版本', '可用'],
      ['trash', '回收站', '30 天内恢复', '可用']
    ];
    return '<div class="page-head"><div><h2>功能中心</h2>' +
      '<p class="desc">在这里完成知识整理、复盘记录、资料管理与数据安全操作。</p></div></div>' +
      '<div class="meta-row"><span><span class="k">节点总数</span> <b>' + (t.nodes || 0) + '</b></span>' +
      '<span class="divider"></span><span><span class="k">区块</span> <b>' + (t.blocks || 0) + '</b></span>' +
      '<span class="divider"></span><span><span class="k">关联</span> <b>' + (t.relations || 0) + '</b></span>' +
      '<span class="divider"></span><span><span class="k">schema</span> <b>' + esc(t.schemaVersion || '—') + '</b></span></div>' +
      '<section class="sect"><div class="sect-body flush">' + items.map(function (x) {
        var href = x[0] === 'm' ? '#/m/' + (state.modules[0] ? state.modules[0].module_id : '') : '#/' + x[0];
        return '<div class="batch"><div class="grow"><div class="lbl">' + esc(x[1]) + '</div>' +
          '<div class="sub">' + esc(x[2]) + '</div></div>' +
          '<span class="badge ok">' + esc(x[3]) + '</span>' +
          '<button class="btn plain sm" data-go="' + href + '">打开</button></div>';
      }).join('') + '</div></section>' +
      '<section class="sect"><div class="sect-head"><h3>本期未接入</h3>' +
        '<span class="hint">数据表存在，但 v3.2 没有对应接口——不做占位页面</span></div><div class="sect-body">' +
        '<div class="tbl" style="border:1px solid var(--line);border-radius:10px;overflow:hidden"><table><tbody>' +
        '<tr><td><b>项目与案例库 / 项目档案</b></td><td>projects 表存在，无读写函数</td></tr>' +
        '<tr><td><b>面试复盘 / 问题详情</b></td><td>interviews 表存在，无读写函数</td></tr>' +
        '<tr><td><b>状态、当前位置与快照</b></td><td>snapshots 表存在，无列表与回看函数</td></tr>' +
        '<tr><td><b>收件箱独立采集</b></td><td>只有读取与处理，没有新增条目接口</td></tr>' +
        '</tbody></table></div></div></section>';
  }


  /* ================= 对话框与动作层 ================= */

  function download(name, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/markdown;charset=utf-8' });
    downloadBlob(name, blob);
  }
  function downloadBlob(name, blob) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  function dlgOpen(opts) {
    var dlg = $('dlg');
    if (!dlg) return;
    dlg.innerHTML = '<form method="dialog">' +
      '<h3>' + esc(opts.title || '') + '</h3>' +
      (opts.lead ? '<p class="lead">' + opts.lead + '</p>' : '') +
      (opts.body || '') +
      '<p class="err" id="dlg-err" hidden></p>' +
      '<div class="acts">' +
      (opts.extras || '') +
      '<button class="btn plain" type="submit" value="cancel">取消</button>' +
      '<button class="btn primary" type="button" id="dlg-ok">' + esc(opts.okText || '确定') + '</button>' +
      '</div></form>';
    if (!dlg.open) dlg.showModal();
    var ok = $('dlg-ok');
    var err = $('dlg-err');
    ok.onclick = async function () {
      if (opts.read) {
        var v = opts.read();
        if (!v) return;
      }
      ok.disabled = true;
      var label = ok.textContent;
      ok.textContent = '处理中…';
      err.hidden = true;
      try {
        await opts.onOk();
        if (dlg.open) dlg.close();
      } catch (e) {
        err.hidden = false;
        err.textContent = errText(e);
        ok.disabled = false;
        ok.textContent = label;
      }
    };
    var first = dlg.querySelector('input,select,textarea');
    if (first) setTimeout(function () { first.focus(); }, 60);
  }

  function confirmDlg(title, lead, okText, onOk) {
    dlgOpen({ title: title, lead: lead, okText: okText || '确认', onOk: onOk });
  }

  function field(id, label, value, placeholder, max) {
    return '<label class="field"><span>' + esc(label) + '</span>' +
      '<input class="input" id="' + id + '" value="' + esc(value || '') + '"' +
      (placeholder ? ' placeholder="' + esc(placeholder) + '"' : '') +
      (max ? ' maxlength="' + max + '"' : '') + ' /></label>';
  }

  function impactText(imp) {
    if (!imp) return '服务端未返回影响面';
    var keys = Object.keys(imp);
    var nums = keys.filter(function (k) { return typeof imp[k] === 'number'; });
    if (nums.length) {
      return nums.map(function (k) { return k + ' ' + imp[k]; }).join(' · ');
    }
    return JSON.stringify(imp).slice(0, 200);
  }

  /* ---------- 模块 ---------- */

  function openModuleMenu() {
    var m = state.modules.filter(function (x) { return String(x.module_id) === String(state.moduleId); })[0];
    if (!m) return;
    var archived = !!m.archived_at;
    var idx = activeModules().map(function (x) { return String(x.module_id); }).indexOf(String(m.module_id));
    dlgOpen({
      title: '模块设置 · ' + m.name,
      lead: '改名、排序、归档与删除都在这里完成；写入后立刻回读。',
      body: field('m-name', '模块名', m.name, '', 40) +
        field('m-intro', '一句话简介', m.intro || '', '这个模块要解决什么问题', 90) +
        field('m-note', '备注', m.note || '', '选填', 120) +
        '<div class="meta-row" style="margin:14px 0 0">' +
        '<span><span class="k">节点</span> <b>' + (m.node_count || 0) + '</b></span>' +
        '<span class="divider"></span><span><span class="k">已整理</span> <b>' + (m.done_count || 0) + '</b></span>' +
        '<span class="divider"></span><span><span class="k">排序位</span> <b>' + (idx + 1) + ' / ' + activeModules().length + '</b></span></div>',
      okText: '保存修改',
      extras: '<span style="flex:1"></span>' +
        '<button class="btn plain sm" type="button" data-modact="up"' + (idx <= 0 ? ' disabled' : '') + '>上移</button>' +
        '<button class="btn plain sm" type="button" data-modact="down"' + (idx < 0 || idx >= activeModules().length - 1 ? ' disabled' : '') + '>下移</button>' +
        '<button class="btn plain sm" type="button" data-modact="' + (archived ? 'unarchive' : 'archive') + '">' +
        (archived ? '取消归档' : '归档') + '</button>' +
        '<button class="btn plain sm" type="button" data-modact="delete">删除模块</button>',
      onOk: async function () {
        var name = ($('m-name').value || '').trim();
        if (!name) throw new Error('模块名不能为空');
        await API.renameModule(m.module_id, {
          name: name,
          intro: ($('m-intro').value || '').trim() || null,
          note: ($('m-note').value || '').trim() || null
        });
        await loadCore();
        paint();
        toast('模块已更新', 'ok');
      }
    });
  }

  function openNewModule() {
    dlgOpen({
      title: '新建模块',
      lead: '模块是章节级容器，排序位按当前活动模块数量递增。',
      body: field('nm-name', '模块名', '', '例如：数据治理与指标体系', 40) +
        field('nm-intro', '一句话简介', '', '这个模块要解决什么问题', 90),
      okText: '创建',
      onOk: async function () {
        var name = ($('nm-name').value || '').trim();
        if (!name) throw new Error('模块名不能为空');
        var rows = await API.createModule({
          name: name,
          intro: ($('nm-intro').value || '').trim() || null,
          sortIndex: activeModules().length
        });
        await loadCore();
        var id = rows && rows[0] && rows[0].id;
        toast('模块已创建', 'ok');
        if (id) go('#/m/' + id);
      }
    });
  }

  /* ---------- 节点 ---------- */

  function openNewNode() {
    var m = state.modules.filter(function (x) { return String(x.module_id) === String(state.moduleId); })[0];
    if (!m) return;
    var rows = nodesOf(m.module_id);
    var maxSort = rows.reduce(function (s, n) { return Math.max(s, Number(n.sort_index) || 0); }, 0);
    dlgOpen({
      title: '新建节点 · ' + m.name,
      lead: '编号可留空；上级节点留空即为顶层。',
      body: field('nn-number', '编号', '', '例如 2.1', 20) +
        field('nn-title', '标题', '', '这一节讲什么', 60) +
        '<label class="field"><span>上级节点</span><select class="select" id="nn-parent">' +
        '<option value="">顶层（不挂在任何节点下）</option>' +
        rows.map(function (n) {
          return '<option value="' + n.id + '">' + esc((n.number ? n.number + ' ' : '') + n.title) + '</option>';
        }).join('') + '</select></label>' +
        '<label class="field"><span>整理状态</span><select class="select" id="nn-status">' +
        STATUS.map(function (s) { return '<option value="' + s + '"' + (s === '未整理' ? ' selected' : '') + '>' + s + '</option>'; }).join('') +
        '</select></label>' +
        field('nn-tags', '标签', '', '用 ｜ 或逗号分隔，例如 精益｜节拍', 80),
      okText: '创建并打开',
      onOk: async function () {
        var title = ($('nn-title').value || '').trim();
        if (!title) throw new Error('标题不能为空');
        var tags = API.parseTags($('nn-tags').value);
        var rows2 = await API.createNode({
          moduleId: m.module_id,
          parentId: $('nn-parent').value || null,
          number: ($('nn-number').value || '').trim() || null,
          title: title,
          status: $('nn-status').value,
          sortIndex: maxSort + 1,
          tags: tags
        });
        await loadCore();
        var nid = rows2 && rows2[0] && rows2[0].id;
        toast('节点已创建', 'ok');
        if (nid) go('#/n/' + nid);
        else paint();
      }
    });
  }

  function openRenameNode() {
    var n = state.node;
    if (!n) return;
    dlgOpen({
      title: '修改节点 · ' + n.title,
      lead: '标题、编号与标签可改；状态与掌握度在页头下拉里直接切。',
      body: field('rn-title', '标题', n.title, '', 60) +
        field('rn-number', '编号', n.number || '', '例如 2.1', 20) +
        field('rn-tags', '标签', (n.tags || []).join(' ｜ '), '用 ｜ 或逗号分隔', 80),
      okText: '保存',
      onOk: async function () {
        var title = ($('rn-title').value || '').trim();
        if (!title) throw new Error('标题不能为空');
        await API.updateNode(n.id, {
          title: title,
          number: ($('rn-number').value || '').trim() || null
        });
        await API.saveNodeTags(n.id, API.parseTags($('rn-tags').value));
        await loadCore();
        await loadNode(n.id);
        paint();
        toast('节点已更新', 'ok');
      }
    });
  }

  function deleteNode() {
    var n = state.node;
    if (!n) return;
    confirmDlg('删除节点 · ' + n.title,
      '删除后进入回收站，保留 30 天，期间可原样恢复（状态与关联一并还原）。',
      '确认删除',
      async function () {
        await API.updateNode(n.id, { deleted_at: new Date().toISOString() });
        await loadCore();
        toast('已移入回收站', 'ok');
        go('#/m/' + n.module_id);
      });
  }

  function openNewBlock() {
    if (!state.node) return;
    dlgOpen({
      title: '新增区块 · ' + state.node.title,
      lead: '类型来自类型字典；自定义区块可以任意标题。',
      body: '<label class="field"><span>区块类型</span><select class="select" id="nb-type">' +
        BLOCK_TYPES.map(function (t) { return '<option value="' + t + '">' + t + '</option>'; }).join('') +
        '</select></label>' +
        field('nb-title', '区块标题', '', '选填，例如「OEE 三个时间口径」', 60) +
        '<label class="field"><span>正文</span><textarea class="editor" id="nb-content" placeholder="用自己的话写一遍"></textarea></label>' +
        '<label class="field" style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="nb-sensitive" />' +
        '<span style="margin:0">标为敏感（正文由服务端置空，查看要经受控通道）</span></label>',
      okText: '创建区块',
      onOk: async function () {
        await API.createBlock(state.node.id, {
          type: $('nb-type').value,
          title: ($('nb-title').value || '').trim() || null,
          content: $('nb-content').value || '',
          sensitive: $('nb-sensitive').checked
        });
        await loadNode(state.node.id);
        paint();
        toast('区块已创建', 'ok');
      }
    });
  }

  /* ---------- 点击与变更分发 ---------- */

  async function revealBlock(id) {
    var r = await API.revealBlock(id);
    var body = r && (r.content !== undefined ? r.content : (r.body !== undefined ? r.body : r.text));
    state.revealed[id] = body === undefined || body === null ? '' : body;
    state.open[id] = true;
    paint();
    toast('已解锁一次，刷新后重新隐藏', 'ok');
  }

  async function saveBlock(id) {
    var ta = document.querySelector('[data-editor="' + id + '"]');
    if (!ta) return;
    var note = document.querySelector('[data-note="' + id + '"]');
    var btn = document.querySelector('[data-save-block="' + id + '"]');
    if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
    try {
      var r = await API.saveBlock(id, ta.value, null);
      if (note) note.textContent = '已保存 · ' + (r && r.changed ? r.changed : '服务端已回读');
      await loadNode(state.nodeId);
      paint();
      toast('已保存', 'ok');
    } catch (e) {
      if (note) note.textContent = '保存失败：' + errText(e);
      if (btn) { btn.disabled = false; btn.textContent = '保存'; }
      toast('保存失败：' + errText(e), 'bad');
    }
  }

  document.addEventListener('click', async function (ev) {
    var el = ev.target.closest ? ev.target.closest('[data-node],[data-jump],[data-tab],[data-reveal],[data-sensitive],[data-unlock-block],[data-save-block],[data-resolve],[data-undo],[data-restore],[data-reveal-material],[data-open-material],[data-view-version],[data-rollback],[data-modact],[data-close]') : null;
    if (el && el.closest('#dlg') && !el.hasAttribute('data-modact') && !el.hasAttribute('data-close')) el = null;
    if (el) {
      if (el.hasAttribute('data-node')) { go('#/n/' + el.getAttribute('data-node')); return; }
      if (el.hasAttribute('data-jump')) {
        var t = $(el.getAttribute('data-jump'));
        if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (el.hasAttribute('data-tab')) {
        var spec = el.getAttribute('data-tab').split(':');
        state.tab[spec[0]] = spec[1];
        paint();
        return;
      }
      if (el.hasAttribute('data-reveal')) { try { await revealBlock(el.getAttribute('data-reveal')); } catch (e) { toast(errText(e), 'bad'); } return; }
      if (el.hasAttribute('data-sensitive')) {
        var sid = el.getAttribute('data-sensitive');
        var flag = el.getAttribute('data-flag') === '1';
        try {
          await API.setBlockSensitive(sid, flag);
          await loadNode(state.nodeId);
          paint();
          toast(flag ? '已标记为敏感' : '已取消敏感', 'ok');
        } catch (e) { toast(errText(e), 'bad'); }
        return;
      }
      if (el.hasAttribute('data-unlock-block')) {
        var uid = el.getAttribute('data-unlock-block');
        state.open[uid] = !state.open[uid];
        paint();
        return;
      }
      if (el.hasAttribute('data-save-block')) { await saveBlock(el.getAttribute('data-save-block')); return; }
      if (el.hasAttribute('data-resolve')) {
        var item = { id: el.getAttribute('data-resolve') || null, nodeId: el.getAttribute('data-node-id') || null };
        try {
          await API.resolvePending(item);
          await loadPending();
          if (state.view === 'node') await loadNode(state.nodeId);
          await loadCore();
          paint();
          toast('已标记确认', 'ok');
        } catch (e) { toast(errText(e), 'bad'); }
        return;
      }
      if (el.hasAttribute('data-undo')) {
        var bid = el.getAttribute('data-undo');
        confirmDlg('撤销这一批导入', '只回滚该批写入的行，之后手写的内容不受影响。', '确认撤销', async function () {
          await API.undoBatch(bid);
          await loadBatches();
          await loadCore();
          paint();
          toast('批次已撤销', 'ok');
        });
        return;
      }
      if (el.hasAttribute('data-restore')) {
        try {
          await API.restoreNode(el.getAttribute('data-restore'));
          await loadTrash();
          await loadCore();
          paint();
          toast('已恢复', 'ok');
        } catch (e) { toast(errText(e), 'bad'); }
        return;
      }
      if (el.hasAttribute('data-reveal-material')) {
        try {
          var mr = await API.revealMaterial(el.getAttribute('data-reveal-material'));
          var mid = el.getAttribute('data-reveal-material');
          state.revealed['mt' + mid] = mr && (mr.body !== undefined ? mr.body : mr.content) || '';
          state.open['mt' + mid] = true;
          paint();
          toast('已解锁一次', 'ok');
        } catch (e) { toast(errText(e), 'bad'); }
        return;
      }
      if (el.hasAttribute('data-open-material')) {
        var oid = el.getAttribute('data-open-material');
        state.open['mt' + oid] = !state.open['mt' + oid];
        paint();
        return;
      }
      if (el.hasAttribute('data-view-version')) {
        try {
          state.keys.versionView = await API.versionDetail(el.getAttribute('data-view-version'));
          paint();
        } catch (e) { toast(errText(e), 'bad'); }
        return;
      }
      if (el.hasAttribute('data-rollback')) {
        var vid = el.getAttribute('data-rollback');
        confirmDlg('回滚到这一版', '回滚前会自动保存当前版本；种子数据不会丢。', '确认回滚', async function () {
          await API.rollback(vid);
          await loadVersions();
          await loadCore();
          if (state.nodeId) await loadNode(state.nodeId);
          paint();
          toast('已回滚', 'ok');
        });
        return;
      }
      if (el.hasAttribute('data-modact')) { await moduleAction(el.getAttribute('data-modact')); return; }
      if (el.hasAttribute('data-close')) { if ($('dlg') && $('dlg').open) $('dlg').close(); return; }
      return;
    }

    var t2 = ev.target;
    if (!t2 || !t2.id) return;
    switch (t2.id) {
      case 'btn-new-node': case 'empty-new-node': openNewNode(); break;
      case 'btn-mod-menu': openModuleMenu(); break;
      case 'btn-new-module': openNewModule(); break;
      case 'btn-rename': openRenameNode(); break;
      case 'btn-del-node': deleteNode(); break;
      case 'btn-new-block': openNewBlock(); break;
      case 'btn-link': createLink(); break;
      case 'btn-parse': parseImport(); break;
      case 'btn-sample': sampleImport(); break;
      case 'btn-clear':
        state.importText = ''; state.preview = null; state.keys.receipt = null;
        if ($('import-text')) $('import-text').value = '';
        paint();
        break;
      case 'btn-do-import': doImport(); break;
      case 'btn-export': doExport(); break;
      case 'btn-backup': doBackup(); break;
      case 'btn-version': createMilestone(); break;
      case 'btn-lock': signOut(); break;
      default: break;
    }
  });

  document.addEventListener('change', function (ev) {
    var t = ev.target;
    if (!t || !t.id) return;
    if (t.id === 'sel-status') {
      API.updateNode(state.nodeId, { status: t.value }).then(function () {
        return Promise.all([loadCore(), loadNode(state.nodeId)]);
      }).then(paint).catch(function (e) { toast(errText(e), 'bad'); });
    }
    if (t.id === 'sel-mastery') {
      API.updateNode(state.nodeId, { mastery: t.value }).then(function () {
        return loadNode(state.nodeId);
      }).then(paint).catch(function (e) { toast(errText(e), 'bad'); });
    }
    if (t.id === 'import-target') state.importTarget = t.value;
    if (t.id === 'import-strategy') state.strategy = t.value;
    if (t.id === 'export-module') state.keys.exportModule = t.value;
  });

  document.addEventListener('input', function (ev) {
    var t = ev.target;
    if (t && t.id === 'import-text') state.importText = t.value;
  });


  /* ---------- 模块动作 ---------- */

  async function moduleAction(kind) {
    var m = state.modules.filter(function (x) { return String(x.module_id) === String(state.moduleId); })[0];
    if (!m) return;
    var close = function () { if ($('dlg') && $('dlg').open) $('dlg').close(); };
    if (kind === 'up' || kind === 'down') {
      var ids = activeModules().map(function (x) { return String(x.module_id); });
      var i = ids.indexOf(String(m.module_id));
      var j = kind === 'up' ? i - 1 : i + 1;
      if (i < 0 || j < 0 || j >= ids.length) return;
      var tmp = ids[i]; ids[i] = ids[j]; ids[j] = tmp;
      try {
        await API.reorderModules(ids);
        await loadCore();
        close();
        paint();
        toast('排序已更新', 'ok');
      } catch (e) { toast(errText(e), 'bad'); }
      return;
    }
    if (kind === 'archive' || kind === 'unarchive') {
      try {
        await API.archiveModule(m.module_id, kind === 'archive');
        await loadCore();
        close();
        paint();
        toast(kind === 'archive' ? '已归档' : '已取消归档', 'ok');
      } catch (e) { toast(errText(e), 'bad'); }
      return;
    }
    if (kind === 'delete') {
      var imp = null;
      try { imp = await API.moduleImpact(m.module_id); } catch (e) { imp = null; }
      close();
      confirmDlg('删除模块 · ' + m.name,
        '服务端统计的影响面：' + esc(impactText(imp)) + '。删除后模块与节点一并进入回收站口径，请确认。',
        '确认删除模块',
        async function () {
          await API.deleteModule(m.module_id);
          await loadCore();
          toast('模块已删除', 'ok');
          go('#/home');
        });
    }
  }

  /* ---------- 关联 ---------- */

  async function createLink() {
    var kind = ($('link-kind') && $('link-kind').value) || REL_TYPES[0];
    var peer = ($('link-peer') && $('link-peer').value) || '';
    var note = ($('link-note') && $('link-note').value.trim()) || '';
    if (!state.node) return;
    if (!peer) { toast('这个模块里还没有可关联的节点', 'bad'); return; }
    try {
      await API.createRelation({ fromNode: state.node.id, toNode: peer, type: kind, note: note });
      await loadNode(state.node.id);
      paint();
      toast('关联已建立，另一端自动出现反向条目', 'ok');
    } catch (e) { toast(errText(e), 'bad'); }
  }

  /* ---------- 导入 ---------- */

  var SAMPLE = [
    '# 模块：数据治理与指标体系',
    '> 把散落在工位上的口径，收成一份能讲清的索引。',
    '',
    '## 2.1 生产效率指标',
    '[我的理解] OEE 的关键不是公式，而是三个时间的口径：负载时间、停机时间、合格品数。',
    '[易混淆] 可用率与性能率都叫「效率」，一个算停机、一个算速度损失。',
    '[待确认] 计划内保养是否从负载时间中扣除？',
    '[关联] 上游依赖 ｜ 2.2 质量指标体系 ｜ 先定时间分类，再谈质量损失',
    '',
    '## 2.2 质量指标体系',
    '[我的理解] 一次合格率与终检合格率不是一回事，前者在工序内，后者在出货前。',
    '[例子与案例] 江门工厂 2026 年 Q3 的返修率按工序拆解后，问题集中在压装段。',
    '[状态] 整理中'
  ].join('\n');

  function sampleImport() {
    state.importText = SAMPLE;
    state.preview = null;
    state.keys.receipt = null;
    if ($('import-text')) $('import-text').value = SAMPLE;
    paint();
  }

  async function parseImport() {
    var text = (state.importText || '').trim();
    if (!text) { toast('先粘贴内容', 'bad'); return; }
    try {
      var p = await API.buildPreview(text, {
        moduleId: state.importTarget || null,
        strategy: state.strategy
      });
      state.preview = p;
      state.keys.receipt = null;
      paint();
      toast('解析完成：' + p.report.newNodes + ' 新建 / ' + p.report.updateNodes + ' 更新', 'ok');
    } catch (e) { toast('解析失败：' + errText(e), 'bad'); }
  }

  async function doImport() {
    if (!state.preview) return;
    var plan = JSON.parse(JSON.stringify(state.preview.plan));
    plan.strategy = state.strategy;
    var btn = $('btn-do-import');
    if (btn) { btn.disabled = true; btn.textContent = '写入中…'; }
    try {
      var r = await API.executeImport(plan);
      var nums = (r && typeof r === 'object')
        ? Object.keys(r).filter(function (k) { return typeof r[k] === 'number'; })
          .map(function (k) { return k + ' ' + r[k]; }).join(' · ')
        : '';
      state.keys.receipt = {
        title: '写入完成',
        detail: (nums || '服务端已受理') + (r && (r.batchId || r.batch_id) ? ' · 批次 ' + String(r.batchId || r.batch_id).slice(0, 10) : '')
      };
      state.preview = null;
      state.importText = '';
      await loadCore();
      await loadBatches();
      paint();
      toast('导入完成，可在批次里精确撤销', 'ok');
    } catch (e) {
      if (btn) { btn.disabled = false; btn.textContent = '确认写入'; }
      toast('写入失败：' + errText(e), 'bad');
    }
  }

  /* ---------- 导出与备份 ---------- */

  async function doExport() {
    var sel = $('export-module');
    var moduleId = (sel && sel.value) || state.keys.exportModule || '';
    var btn = $('btn-export');
    if (btn) { btn.disabled = true; btn.textContent = '生成中…'; }
    try {
      var r = await API.exportMarkdown({ moduleId: moduleId });
      var content = r && (r.markdown || r.content || r.md || r.text);
      if (!content) throw new Error('服务端没有返回正文');
      var name = (r && r.filename) || ('知返导出-' + new Date().toISOString().slice(0, 10) + '.md');
      download(name, content, 'text/markdown;charset=utf-8');
      state.keys.exportResult = {
        filename: name,
        lineCount: (r && r.lineCount) || content.split('\n').length,
        maskedBlocks: (r && r.maskedBlocks) || 0
      };
      paint();
      toast('已生成并下载', 'ok');
    } catch (e) {
      if (btn) { btn.disabled = false; btn.textContent = '导出 Markdown'; }
      toast('导出失败：' + errText(e), 'bad');
    }
  }

  async function doBackup() {
    var btn = $('btn-backup');
    if (btn) { btn.disabled = true; btn.textContent = '生成中…'; }
    try {
      var b = await API.backup();
      downloadBlob(b.filename, b.blob);
      state.keys.backupResult = b;
      await loadCore();
      paint();
      toast('备份已生成并下载', 'ok');
    } catch (e) {
      if (btn) { btn.disabled = false; btn.textContent = '生成并下载备份'; }
      toast('备份失败：' + errText(e), 'bad');
    }
  }

  async function createMilestone() {
    var label = ($('version-label') && $('version-label').value.trim()) || '';
    var btn = $('btn-version');
    if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
    try {
      await API.createVersion(label || '手动里程碑', true);
      await loadVersions();
      await loadCore();
      paint();
      toast('里程碑已保存', 'ok');
    } catch (e) {
      if (btn) { btn.disabled = false; btn.textContent = '存一个里程碑'; }
      toast('保存失败：' + errText(e), 'bad');
    }
  }

  /* ================= 启动 ================= */

  window.addEventListener('hashchange', route);
  boot();
})();
