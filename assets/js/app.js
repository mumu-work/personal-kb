/**
 * 界面层：路由、视图、交互。
 * 所有计数与体积都来自刚从数据库读回来的行，前端不维护任何"影子数字"。
 */
(function () {
  'use strict';

  var L = window.KBL;
  var cloud = window.KBCloud;
  var repo = null;

  var state = {
    session: null,
    gateStage: 'password',   // password | email | code | reset | reset-code
    gateEmail: '',
    gateError: '',
    gateNote: '',
    challenge: null,
    resetFlow: null,
    modules: [],
    nodes: [],
    stats: {},
    totals: {},
    batches: [],
    view: 'home',
    moduleId: null,
    nodeId: null,
    versions: [],
    links: [],
    peers: [],
    unlocked: {},
    collapsed: {},
    lastSave: {},
    lastExportAt: null,
    query: '',
    parsed: null,
    importText: '',
    importTarget: ''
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
    var t = document.createElement('div');
    t.className = 'toast' + (kind ? ' ' + kind : '');
    t.textContent = msg;
    wrap.appendChild(t);
    setTimeout(function () {
      t.style.transition = 'opacity .3s';
      t.style.opacity = '0';
      setTimeout(function () { t.remove(); }, 320);
    }, 2800);
  }

  function errText(e) {
    if (!e) return '未知错误';
    if (e.code === '42501') return '没有权限，登录可能已过期';
    if (e.code === '23505') return '这条记录已经存在';
    if (e.code === '42P01') return '数据表不存在';
    return e.message || String(e);
  }

  function initials(text) {
    var s = String(text || '?').trim();
    return s ? s.slice(0, 1) : '?';
  }

  /* ================= 认证 ================= */

  function pickSession(res) {
    var d = res && res.data;
    if (!d) return null;
    return d.session || d;
  }

  async function getSession() {
    if (!cloud) return null;
    try {
      var res = await cloud.auth.getSession();
      return pickSession(res);
    } catch (e) {
      return null;
    }
  }

  async function boot() {
    // 测试注入点：只在自动化冒烟测试里由脚本预置，正式环境不存在
    if (window.__KB_TEST_REPO) {
      repo = window.__KB_TEST_REPO;
      await refresh();
      $('boot').hidden = true;
      $('app').hidden = false;
      route();
      return;
    }

    if (window.KB_INIT_ERROR) { renderInitError(window.KB_INIT_ERROR); return; }
    if (!cloud) { renderInitError('云客户端没有初始化'); return; }

    try {
      var url = new URL(location.href);
      if (url.searchParams.get('code') && url.searchParams.get('state') &&
        typeof cloud.auth.handleWorkBuddyCallback === 'function') {
        await cloud.auth.handleWorkBuddyCallback();
        url.searchParams.delete('code');
        url.searchParams.delete('state');
        history.replaceState({}, '', url.pathname + url.hash);
      }
    } catch (e) { /* 不是回调，继续 */ }

    state.session = await getSession();
    if (!state.session) {
      $('boot').hidden = true;
      renderGate();
      return;
    }
    await enterApp();
  }

  async function enterApp() {
    // 同一人可能存在多个身份（WorkBuddy 账号登录会开一个独立空间）。
    // 若当前会话没有邮箱，说明不是邮箱账号：明确告知并可一键退出，
    // 避免用户误以为"数据丢了"。
    var u = (state.session && state.session.user) || {};
    // 只在"明确是第三方身份"时提示：没有邮箱，且登录名不像邮箱。
    // 若会话里没有这些字段，就不猜、不提示，避免误报给正常用户。
    var looksSocial = !u.email && typeof u.username === 'string' && u.username.indexOf('@') < 0;
    if (!window.__KB_TEST_REPO && looksSocial && !document.querySelector('.acct-warn')) {
      var bar = document.createElement('div');
      bar.className = 'acct-warn';
      bar.innerHTML = '<span>当前登录的是 WorkBuddy 账号的独立空间，邮箱账号下的数据不在这里。</span>' +
        '<button class="btn ghost sm" id="acct-warn-out">退出，改用邮箱登录</button>';
      document.body.appendChild(bar);
      document.body.classList.add('acct-warn-on');
      var ob = $('acct-warn-out');
      if (ob) ob.onclick = signOut;
    }

    repo = window.KB_BACKEND === 'supabase'
      ? window.KBRSB.createRepo(window.KBQSupabase.createSupabaseQuery(cloud.auth, window.KB_CONFIG))
      : window.KBR.createRepo(window.KBQCloud.createCloudQuery(cloud.database));
    try {
      await repo.ensureSeed();
    } catch (e) {
      toast('初始化数据失败：' + errText(e), 'bad');
    }
    await refresh();
    if (window.KB_DATA_WARNINGS && window.KB_DATA_WARNINGS.length) {
      toast('有 ' + window.KB_DATA_WARNINGS.length + ' 张表读不到（缺权限）：' +
        window.KB_DATA_WARNINGS.join('、') + '。补完授权后刷新即可。', 'bad');
    }
    $('boot').hidden = true;
    $('app').hidden = false;
    if (!location.hash) location.hash = '#/home';
    route();
  }

  async function refresh() {
    var snap = await repo.snapshot();
    state.modules = snap.modules;
    state.nodes = snap.nodes;
    state.stats = snap.stats;
    state.totals = snap.totals;
    state.batches = snap.batches;
    try {
      var at = await repo.getMeta('last_export_at');
      state.lastExportAt = at ? L.formatTime(at) : null;
    } catch (e) { /* 元信息读不到不影响主流程 */ }
  }

  function renderInitError(msg) {
    $('boot').hidden = true;
    var app = $('app');
    app.hidden = false;
    app.style.gridTemplateColumns = '1fr';
    app.innerHTML = '<div class="gate"><div class="gate-card">' +
      '<div class="gate-mark">知</div><h1>连不上后端</h1>' +
      '<p class="sub">' + esc(msg) + '</p>' +
      '<button class="btn primary" onclick="location.reload()">重新加载</button>' +
      '</div></div>';
  }

  function renderGate() {
    var app = $('app');
    var stage = state.gateStage;
    app.hidden = false;
    app.style.gridTemplateColumns = '1fr';

    var body;
    if (stage === 'password') {
      body = '<label class="field"><span>邮箱</span>' +
        '<input id="gate-email" type="email" autocomplete="email" placeholder="you@example.com" value="' +
        esc(state.gateEmail) + '" /></label>' +
        '<label class="field"><span>密码</span>' +
        '<input id="gate-pass" type="password" autocomplete="current-password" placeholder="你的登录密码" /></label>' +
        '<button class="btn primary" id="gate-signin">登录</button>' +
        '<p class="gate-foot"><button class="btn plain" id="gate-use-code">用邮箱验证码登录</button>' +
        '<span class="gate-dot"> · </span>' +
        '<button class="btn plain" id="gate-use-reset">设置 / 忘记密码</button></p>';
    } else if (stage === 'email') {
      body = '<label class="field"><span>邮箱</span>' +
        '<input id="gate-email" type="email" autocomplete="email" placeholder="you@example.com" value="' +
        esc(state.gateEmail) + '" /></label>' +
        '<button class="btn primary" id="gate-send">发送登录验证码</button>' +
        '<p class="gate-foot"><button class="btn plain" id="gate-use-pass">改用密码登录</button></p>';
    } else if (stage === 'code') {
      body = '<label class="field"><span>验证码（发往 ' + esc(state.gateEmail) + '）</span>' +
        '<input id="gate-code" type="text" inputmode="numeric" maxlength="6" placeholder="6 位数字" /></label>' +
        '<button class="btn primary" id="gate-verify">登录</button>' +
        '<p class="gate-foot"><button class="btn plain" id="gate-back">换个邮箱</button></p>';
    } else if (stage === 'reset') {
      body = '<label class="field"><span>邮箱</span>' +
        '<input id="gate-email" type="email" autocomplete="email" placeholder="you@example.com" value="' +
        esc(state.gateEmail) + '" /></label>' +
        '<button class="btn primary" id="gate-reset-send">发送验证码</button>' +
        '<p class="gate-foot"><button class="btn plain" id="gate-use-pass">返回密码登录</button></p>';
    } else {
      body = '<label class="field"><span>验证码（发往 ' + esc(state.gateEmail) + '）</span>' +
        '<input id="gate-code" type="text" inputmode="numeric" maxlength="6" placeholder="6 位数字" /></label>' +
        '<label class="field"><span>新密码（至少 6 位）</span>' +
        '<input id="gate-newpass" type="password" autocomplete="new-password" placeholder="设一个自己记得住的" /></label>' +
        '<button class="btn primary" id="gate-reset-do">设置密码并登录</button>' +
        '<p class="gate-foot"><button class="btn plain" id="gate-back">返回</button></p>';
    }

    app.innerHTML =
      '<div class="gate"><div class="gate-card">' +
      '<div class="gate-mark">知</div>' +
      '<h1>知返</h1>' +
      '<p class="sub">个人知识与复盘库。数据存在服务端，换台设备登录就能接着用。</p>' +
      (state.gateError ? '<p class="gate-err">' + esc(state.gateError) + '</p>' : '') +
      (state.gateNote ? '<p class="gate-note">' + esc(state.gateNote) + '</p>' : '') +
      body +
      '<p class="gate-foot">登录后数据按账号隔离，别人看不到你的内容。</p>' +
      '</div></div>';

    var switchStage = function (to) {
      state.gateStage = to;
      state.gateError = '';
      state.gateNote = '';
      renderGate();
    };

    if (stage === 'password') {
      var pe = $('gate-email');
      var pp = $('gate-pass');
      $('gate-signin').onclick = passwordSignIn;
      pe.onkeydown = function (e) { if (e.key === 'Enter') pp.focus(); };
      pp.onkeydown = function (e) { if (e.key === 'Enter') passwordSignIn(); };
      pe.focus();
      $('gate-use-code').onclick = function () { switchStage('email'); };
      $('gate-use-reset').onclick = function () { switchStage('reset'); };
    } else if (stage === 'email') {
      $('gate-send').onclick = sendCode;
      var inp = $('gate-email');
      inp.onkeydown = function (e) { if (e.key === 'Enter') sendCode(); };
      inp.focus();
      $('gate-use-pass').onclick = function () { switchStage('password'); };
    } else if (stage === 'code') {
      $('gate-verify').onclick = verifyCode;
      var c = $('gate-code');
      c.onkeydown = function (e) { if (e.key === 'Enter') verifyCode(); };
      c.focus();
      $('gate-back').onclick = function () { switchStage('email'); };
    } else if (stage === 'reset') {
      $('gate-reset-send').onclick = sendResetCode;
      var re = $('gate-email');
      re.onkeydown = function (e) { if (e.key === 'Enter') sendResetCode(); };
      re.focus();
      $('gate-use-pass').onclick = function () { switchStage('password'); };
    } else {
      var rc = $('gate-code');
      var rp = $('gate-newpass');
      $('gate-reset-do').onclick = doResetPassword;
      rc.onkeydown = function (e) { if (e.key === 'Enter') rp.focus(); };
      rp.onkeydown = function (e) { if (e.key === 'Enter') doResetPassword(); };
      rc.focus();
      $('gate-back').onclick = function () { switchStage('reset'); };
    }
  }

  /* ---------- 登录方式一：密码 ---------- */

  async function passwordSignIn() {
    var email = ($('gate-email').value || '').trim();
    var pass = $('gate-pass').value || '';
    state.gateError = '';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      state.gateError = '邮箱格式不对';
      renderGate();
      return;
    }
    if (!pass) {
      state.gateError = '请填密码';
      renderGate();
      return;
    }
    var btn = $('gate-signin');
    btn.disabled = true;
    btn.textContent = '登录中…';
    try {
      var res = await cloud.auth.signInWithPassword({ email: email, password: pass });
      if (res && res.error) throw res.error;
      var s = pickSession(res) || await getSession();
      if (!s) throw new Error('密码通过但没拿到会话，请重试');
      state.session = s;
      state.gateEmail = email;
      state.gateStage = 'password';
      state.gateNote = '';
      $('app').innerHTML = '';
      await enterApp();
    } catch (e) {
      state.gateError = '登录失败：' + errText(e) + '。没设过密码就用「设置 / 忘记密码」。';
      renderGate();
    }
  }

  /* ---------- 登录方式二：设置 / 重置密码 ---------- */

  async function sendResetCode() {
    var email = ($('gate-email').value || '').trim();
    state.gateError = '';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      state.gateError = '邮箱格式不对';
      renderGate();
      return;
    }
    var btn = $('gate-reset-send');
    btn.disabled = true;
    btn.textContent = '发送中…';
    try {
      var res = await cloud.auth.resetPasswordForEmail(email);
      if (res && res.error) throw res.error;
      var d = (res && res.data) || res || {};
      state.resetFlow = typeof d.updateUser === 'function' ? d : ((d.data && d.data.updateUser) || d);
      state.gateEmail = email;
      state.gateStage = 'reset-code';
      state.gateNote = '验证码已发出。填入验证码和新密码，设完直接登录。';
      renderGate();
    } catch (e) {
      state.gateError = '发送失败：' + errText(e);
      renderGate();
    }
  }

  async function doResetPassword() {
    var code = ($('gate-code').value || '').trim();
    var pass = $('gate-newpass').value || '';
    state.gateError = '';
    if (!code) { state.gateError = '请填验证码'; renderGate(); return; }
    if (pass.length < 6) { state.gateError = '密码至少 6 位'; renderGate(); return; }
    var flow = state.resetFlow || {};
    var updater = flow.updateUser || (flow.data && flow.data.updateUser);
    if (typeof updater !== 'function') {
      state.gateError = '这次发码没拿到设置凭据，请返回重新发一次';
      renderGate();
      return;
    }
    var btn = $('gate-reset-do');
    btn.disabled = true;
    btn.textContent = '设置中…';
    try {
      var res = await updater({ nonce: code, password: pass });
      if (res && res.error) throw res.error;
      var s = pickSession(res) || await getSession();
      if (!s) throw new Error('密码已设置，但没拿到会话，请用新密码登录');
      state.session = s;
      state.gateStage = 'password';
      state.gateNote = '';
      $('app').innerHTML = '';
      await enterApp();
    } catch (e) {
      state.gateError = '设置失败：' + errText(e);
      renderGate();
    }
  }

  async function sendCode() {
    var email = ($('gate-email').value || '').trim();
    state.gateError = '';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      state.gateError = '邮箱格式不对';
      renderGate();
      return;
    }
    var btn = $('gate-send');
    btn.disabled = true;
    btn.textContent = '发送中…';
    try {
      var res = await cloud.auth.signInWithOtp({ email: email });
      if (res && res.error) throw res.error;
      state.challenge = (res && res.data && (res.data.challenge || res.data)) || null;
      state.gateEmail = email;
      state.gateStage = 'code';
      state.gateNote = '验证码已发出，10 分钟内有效。';
      renderGate();
    } catch (e) {
      state.gateError = '发送失败：' + errText(e);
      state.gateStage = 'email';
      renderGate();
    }
  }

  async function verifyCode() {
    var code = ($('gate-code').value || '').trim();
    state.gateError = '';
    if (!code) { state.gateError = '请填验证码'; renderGate(); return; }
    var btn = $('gate-verify');
    btn.disabled = true;
    btn.textContent = '登录中…';
    try {
      var res;
      if (state.challenge && typeof state.challenge.verify === 'function') {
        res = await state.challenge.verify({ token: code });
      } else {
        res = await cloud.auth.verifyOtp({ email: state.gateEmail, token: code });
      }
      if (res && res.error) throw res.error;
      var s = pickSession(res) || await getSession();
      if (!s) throw new Error('验证通过但没有拿到会话，请重试');
      state.session = s;
      state.gateStage = 'password';
      state.gateNote = '';
      $('app').innerHTML = '';
      await enterApp();
    } catch (e) {
      state.gateError = '登录失败：' + errText(e);
      renderGate();
    }
  }

  async function signOut() {
    try { await cloud.auth.signOut(); } catch (e) { /* 忽略 */ }
    state.session = null;
    state.unlocked = {};
    location.hash = '';
    location.reload();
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
    render();
    if (r.view === 'node') loadNodeDetail();
  }

  /* ================= 查询辅助 ================= */

  function activeModules() {
    return state.modules.filter(function (m) { return !m.archived; });
  }
  function currentModule() {
    return state.modules.filter(function (m) { return String(m.id) === String(state.moduleId); })[0] || null;
  }
  function currentNode() {
    return state.nodes.filter(function (n) { return String(n.id) === String(state.nodeId); })[0] || null;
  }
  function nodesOf(moduleId) {
    return state.nodes.filter(function (n) { return String(n.module_id) === String(moduleId); });
  }
  function moduleOf(node) {
    return state.modules.filter(function (m) { return String(m.id) === String(node.module_id); })[0] || null;
  }
  function latestNode(moduleId) {
    var list = nodesOf(moduleId).slice().sort(function (a, b) {
      return String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
    });
    return list[0] || null;
  }

  /* ================= 渲染 ================= */

  function render() {
    var app = $('app');
    app.style.gridTemplateColumns = '';
    app.innerHTML =
      '<aside class="side">' + sidebar() + '</aside>' +
      '<div class="stage">' + topbar() + '<main class="view" id="view">' + viewHtml() + '</main></div>';
    bindShell();
    bindView();
  }

  function sidebar() {
    var t = state.totals;
    var mods = activeModules();
    return '' +
      '<div class="brand"><span class="mark">知</span><div><h1>知返</h1><p>知识与复盘库</p></div></div>' +
      '<nav class="nav">' +
        navItem('home', '◈', '全部模块', '') +
        navItem('pending', '◇', '待确认', t.pending || '') +
        navItem('search', '⌕', '搜索', '') +
        navItem('import', '↧', '导入', '') +
      '</nav>' +
      '<div class="nav-label">模块</div>' +
      '<nav class="nav">' +
        mods.map(function (m) {
          var on = state.view === 'module' && String(state.moduleId) === String(m.id);
          return '<button class="nav-item nav-mod' + (on ? ' on' : '') + '" data-go="#/m/' + m.id + '">' +
            '<span class="dot"></span><span class="title">' + esc(m.name) + '</span>' +
            '<span class="n">' + ((state.stats[String(m.id)] || {}).total || 0) + '</span></button>';
        }).join('') +
      '</nav>' +
      '<div class="nav-label">其他</div>' +
      '<nav class="nav">' +
        navItem('batches', '⇄', '导入批次', '') +
        navItem('archive', '▤', '已归档', t.archived || '') +
        navItem('settings', '⚙', '设置与备份', '') +
      '</nav>' +
      '<div class="side-foot"><div class="who">' +
        '<span class="av">' + esc(initials(userLabel())) + '</span>' +
        '<span class="mail">' + esc(userLabel()) + '</span>' +
        '<button id="btn-signout">锁定</button>' +
      '</div></div>';
  }

  function userLabel() {
    var u = (state.session && state.session.user) || {};
    return u.email || u.name || '已登录';
  }

  function navItem(view, ico, label, n) {
    var on = state.view === view;
    return '<button class="nav-item' + (on ? ' on' : '') + '" data-go="#/' + view + '">' +
      '<span class="ico">' + ico + '</span><span class="title">' + label + '</span>' +
      (n !== '' && n !== undefined && n !== null && n !== 0 ? '<span class="n">' + n + '</span>' : '') +
      '</button>';
  }

  function topbar() {
    var crumb;
    if (state.view === 'module' && currentModule()) {
      crumb = '<span><button data-go="#/home">全部模块</button></span><span class="sep">/</span><b>' +
        esc(currentModule().name) + '</b>';
    } else if (state.view === 'node' && currentNode()) {
      var m = moduleOf(currentNode());
      crumb = '<span><button data-go="#/home">全部模块</button></span>' +
        (m ? '<span class="sep">/</span><span><button data-go="#/m/' + m.id + '">' + esc(m.name) + '</button></span>' : '') +
        '<span class="sep">/</span><b>' + esc(currentNode().title) + '</b>';
    } else {
      var names = {
        home: '', pending: '待确认', search: '搜索', import: '导入',
        batches: '导入批次', archive: '已归档', settings: '设置与备份'
      };
      crumb = names[state.view] ? '<b>' + names[state.view] + '</b>' : '';
    }
    return '<header class="topbar">' +
      '<div class="crumb">' + crumb + '</div>' +
      '<div class="spacer"></div>' +
      '<div class="searchbox"><span class="mag">⌕</span>' +
      '<input id="q" type="search" placeholder="搜索标题、正文、标签" value="' + esc(state.query) + '" /></div>' +
      '</header>';
  }

  function viewHtml() {
    switch (state.view) {
      case 'module': return moduleView();
      case 'node': return nodeView();
      case 'import': return importView();
      case 'batches': return batchesView();
      case 'search': return searchView();
      case 'archive': return archiveView();
      case 'settings': return settingsView();
      case 'pending': return pendingView();
      default: return homeView();
    }
  }

  /* ---------------- 首页 ---------------- */

  function homeView() {
    var t = state.totals;
    var mods = activeModules();
    var html = '<div class="page-head"><div><h2>全部模块</h2>' +
      '<p class="desc">一个主题一个模块，点进去是目录树</p></div><div class="grow"></div>' +
      '<div class="acts"><button class="btn ghost" id="btn-import">导入文本</button>' +
      '<button class="btn primary" id="btn-new-module">新建模块</button></div></div>';

    html += '<div class="meta-row">' +
      '<span><span class="k">模块</span> <b>' + (t.modules || 0) + '</b></span><span class="divider"></span>' +
      '<span><span class="k">节点</span> <b>' + (t.nodes || 0) + '</b></span><span class="divider"></span>' +
      '<span><span class="k">正文体积</span> <b>' + L.formatBytes(t.bytes || 0) + '</b></span><span class="divider"></span>' +
      '<span><span class="k">待确认</span> <b>' + (t.pending || 0) + '</b></span></div>';

    if (!mods.length) {
      html += '<div class="empty"><div class="ring">知</div><h3>还没有模块</h3>' +
        '<p>模块是知识库的骨架。先建一个，或者把已有的笔记按模板粘进来。</p>' +
        '<div class="acts"><button class="btn primary" id="empty-new">新建第一个模块</button>' +
        '<button class="btn ghost" id="empty-import">导入文本</button></div></div>';
      return html;
    }

    html += '<div class="grid">' + mods.map(cardHtml).join('') +
      '<button class="card new-tile" id="tile-new"><span class="plus">+</span><span>新建模块</span></button></div>';
    return html;
  }

  function cardHtml(m) {
    var s = state.stats[String(m.id)] || { total: 0, done: 0, pending: 0, bytes: 0, byStatus: {} };
    var last = latestNode(m.id);
    var bs = s.byStatus || {};
    var segs = [
      ['s-raw', bs['未整理'] || 0],
      ['s-doing', bs['整理中'] || 0],
      ['s-done', bs['已整理'] || 0],
      ['s-todo', bs['待补充'] || 0],
      ['s-confirm', bs['待确认'] || 0]
    ];
    var dist = s.total
      ? segs.filter(function (x) { return x[1] > 0; })
        .map(function (x) { return '<i class="' + x[0] + '" style="flex:' + x[1] + '"></i>'; }).join('')
      : '<i class="dist-empty"></i>';

    return '<article class="card' + (m.archived ? ' archived' : '') + '" data-id="' + m.id + '">' +
      '<div class="card-top"><span class="seal">' + esc(initials(m.name)) + '</span>' +
      '<h3>' + esc(m.name) + '</h3>' +
      '<button class="card-menu" data-menu="' + m.id + '" aria-label="模块菜单">⋯</button></div>' +
      '<p class="card-intro">' + (m.intro ? esc(m.intro) : '<span style="color:var(--ink-4)">没有简介</span>') + '</p>' +
      '<div class="card-num"><span class="num">' + s.total + '</span><span class="unit">个节点</span>' +
      (s.total ? '<span class="unit" style="margin-left:auto">' + L.formatBytes(s.bytes) + '</span>' : '') + '</div>' +
      '<div class="dist">' + dist + '</div>' +
      (last
        ? '<div class="card-row"><span class="tag">最近</span><span class="path">' + esc(last.title) + '</span></div>'
        : '<div class="card-row muted"><span class="tag">最近</span><span class="path">还没有节点</span></div>') +
      '<div class="card-foot"><span>' + (last ? L.relTime(last.updated_at) + '更新' : '未开始') + '</span>' +
      '<span class="grow"></span>' +
      (s.pending ? '<span class="warn">待确认 ' + s.pending + '</span>' : '') +
      '</div></article>';
  }

  /* ---------------- 模块页 ---------------- */

  function moduleView() {
    var m = currentModule();
    if (!m) return '<div class="empty"><div class="ring">?</div><h3>模块不存在</h3></div>';
    var rows = nodesOf(m.id);
    var s = state.stats[String(m.id)] || { total: 0, done: 0, pending: 0, bytes: 0 };
    var flat = L.flattenTree(L.buildTree(rows));

    var html = '<div class="page-head"><div><h2>' + esc(m.name) + '</h2>' +
      '<p class="desc">' + (m.intro ? esc(m.intro) : '没有简介') + '</p></div>' +
      '<div class="grow"></div><div class="acts">' +
      '<button class="btn ghost" id="btn-mod-menu">模块设置</button>' +
      '<button class="btn primary" id="btn-new-node">新建节点</button></div></div>';

    html += '<div class="meta-row">' +
      '<span><span class="k">节点</span> <b>' + s.total + '</b></span><span class="divider"></span>' +
      '<span><span class="k">已整理</span> <b>' + s.done + '</b></span><span class="divider"></span>' +
      '<span><span class="k">待确认</span> <b>' + s.pending + '</b></span><span class="divider"></span>' +
      '<span><span class="k">体积</span> <b>' + L.formatBytes(s.bytes) + '</b></span>' +
      (m.archived ? '<span class="divider"></span><span style="color:var(--amber)">已归档</span>' : '') +
      '</div>';

    if (!flat.length) {
      html += '<div class="tree-empty"><h3>这个模块还没有节点</h3>' +
        '<p>可以手动新建，也可以在「导入」里按模板一次写进多条。</p>' +
        '<button class="btn primary" id="empty-new-node">新建第一个节点</button></div>';
      return html;
    }

    html += '<div class="tree">' + flat.map(function (row) {
      var n = row.node;
      var kids = (n.children || []).length;
      var on = state.view === 'node' && String(state.nodeId) === String(n.id);
      var st = n.status || '未整理';
      var pillCls = st === '已整理' ? 'done' : st === '整理中' ? 'doing' :
        st === '待补充' ? 'todo' : st === '待确认' ? 'confirm' : '';
      return '<div class="tnode' + (on ? ' on' : '') + '" data-node="' + n.id + '" style="margin-left:' +
        (row.depth * 18) + 'px">' +
        '<span class="caret ' + (kids ? (state.collapsed[n.id] ? '' : 'open') : 'leaf') + '">▶</span>' +
        '<span class="code">' + esc(n.code || '·') + '</span>' +
        '<span class="title">' + esc(n.title) + '</span>' +
        '<span class="marks">' + (n.sensitive ? '<span class="lock">◉</span>' : '') +
        '<span class="pill ' + pillCls + '">' + esc(st) + '</span></span>' +
        '<span class="stamp">' + L.relTime(n.updated_at) + '</span></div>';
    }).join('') + '</div>';

    return html;
  }

  /* ---------------- 节点页 ---------------- */

  function nodeView() {
    var n = currentNode();
    if (!n) return '<div class="empty"><div class="ring">?</div><h3>节点不存在</h3></div>';
    var m = moduleOf(n);
    var unlocked = !!state.unlocked[String(n.id)];
    var save = state.lastSave[String(n.id)];

    var html = '<div class="node-head">' +
      '<div class="code">' + (m ? esc(m.name) : '') + (n.code ? ' · ' + esc(n.code) : '') + '</div>' +
      '<h2>' + esc(n.title) + '</h2>' +
      '<div class="node-tools">' +
      '<select class="select" id="sel-status">' + L.STATUS.map(function (s) {
        return '<option value="' + s + '"' + (n.status === s ? ' selected' : '') + '>整理：' + s + '</option>';
      }).join('') + '</select>' +
      '<select class="select" id="sel-mastery">' + L.MASTERY.map(function (s) {
        return '<option value="' + s + '"' + (n.mastery === s ? ' selected' : '') + '>掌握：' + s + '</option>';
      }).join('') + '</select>' +
      '<button class="btn ghost sm" id="btn-toggle-sensitive">' +
      (n.sensitive ? '取消敏感标记' : '标记为敏感') + '</button>' +
      '<button class="btn ghost sm" id="btn-rename">修改标题</button>' +
      (n.sensitive
        ? (unlocked
            ? '<span class="save-note">已解锁 · 仅本次</span>'
            : '<button class="btn primary sm" data-unlock="' + n.id + '">本次查看</button>')
        : '') +
      '<div style="flex:1"></div>' +
      '<button class="btn plain sm" id="btn-del-node">删除</button>' +
      '</div>' +
      (n.tags && n.tags.length
        ? '<div class="tagline">' + n.tags.map(function (t) {
            return '<span class="tagchip">#' + esc(t) + '</span>';
          }).join('') + '</div>'
        : '') +
      '</div>';

    html += '<section class="sect"><div class="sect-head"><h3>原大纲</h3>' +
      '<span class="hint">只读，来自导入或录入时的原文</span></div>' +
      '<div class="sect-body">' +
      (n.body_raw && n.body_raw.trim()
        ? (n.sensitive && !unlocked
            ? hiddenNote('原大纲已隐藏')
            : '<div class="prose">' + esc(n.body_raw) + '</div>')
        : '<div class="prose empty">还没有原大纲</div>') +
      '</div></section>';

    html += '<section class="sect"><div class="sect-head"><h3>我的理解</h3>' +
      '<span class="hint">保存即写入服务端</span><div class="grow"></div>' +
      (save ? '<span class="save-note ok">已保存 ' + L.formatTime(save.at) +
        ' · 历史版本 ' + save.versions + '</span>' : '') +
      '</div><div class="sect-body">';

    if (n.sensitive && !unlocked) {
      html += hiddenNote('这部分内容已隐藏');
    } else {
      if (n.sensitive && unlocked) {
        html += '<div class="secret-unlocked">已解锁 · 仅本次有效，刷新或离开后重新隐藏</div>';
      }
      html += '<textarea class="editor" id="note-editor" placeholder="用自己的话写一遍，写不出来说明还没懂">' +
        esc(n.body_note || '') + '</textarea>' +
        '<div class="save-row"><button class="btn primary" id="btn-save">保存</button>' +
        '<span class="save-note" id="save-note">' + (save ? '' : '编辑后点保存，会先存一版历史') + '</span></div>';
    }
    html += '</div></section>';

    html += '<section class="sect"><div class="sect-head"><h3>双向关联</h3>' +
      '<span class="hint">只存一份，另一端自动出现反向条目</span></div>' +
      '<div class="sect-body flush">' +
      (state.links.length ? state.links.map(function (lk) {
        return '<div class="linkrow">' +
          '<span class="kind' + (lk.mirror ? ' mirror' : '') + '">' + esc(lk.kind) +
          (lk.mirror ? '（反向）' : '') + '</span>' +
          '<span class="grow"><span class="peer" data-node="' + lk.peerId + '">' +
          (lk.peerCode ? esc(lk.peerCode) + ' ' : '') + esc(lk.peerTitle) + '</span>' +
          (lk.note ? ' <span class="note">' + esc(lk.note) + '</span>' : '') + '</span>' +
          '<button class="x" data-unlink="' + lk.id + '">移除</button></div>';
      }).join('') : '<div class="sect-body" style="color:var(--ink-4);font-size:12.5px">还没有关联</div>') +
      '<div class="linkform">' +
      '<select id="link-kind">' + L.LINK_KINDS.map(function (k) {
        return '<option value="' + k + '">' + k + '</option>';
      }).join('') + '</select>' +
      '<select id="link-peer">' + state.peers.map(function (p) {
        return '<option value="' + p.id + '">' + (p.code ? p.code + ' ' : '') + esc(p.title) + '</option>';
      }).join('') + '</select>' +
      '<input id="link-note" placeholder="一句话说明关系（选填）" maxlength="60" />' +
      '<button class="btn ghost sm" id="btn-link">建立关联</button>' +
      '</div></div></section>';

    html += '<section class="sect"><div class="sect-head"><h3>版本历史</h3>' +
      '<span class="hint">每次保存前的内容留一版</span><div class="grow"></div>' +
      '<span class="hint">' + state.versions.length + ' 个版本</span></div>' +
      '<div class="sect-body flush">' +
      (state.versions.length ? state.versions.map(function (v) {
        return '<div class="vrow"><span class="t">' + L.formatTime(v.created_at) + '</span>' +
          '<span class="sz">' + L.formatBytes(v.size_bytes) + '</span>' +
          '<span class="grow"></span>' +
          '<button class="btn plain sm" data-rollback="' + v.id + '">回滚到此版本</button></div>';
      }).join('') : '<div class="sect-body" style="color:var(--ink-4);font-size:12.5px">' +
        '还没有历史版本，第一次保存后出现</div>') +
      '</div></section>';

    return html;
  }

  function hiddenNote(title) {
    return '<div class="secret quiet"><span class="lk">◉</span>' +
      '<span>' + esc(title) + ' · 点右上角「本次查看」解锁</span></div>';
  }

  async function loadNodeDetail() {
    var n = currentNode();
    if (!n) return;
    try {
      state.versions = await repo.listVersions(n.id);
      state.links = await repo.listLinks(n.id);
      state.peers = state.nodes.filter(function (x) {
        return String(x.module_id) === String(n.module_id) && String(x.id) !== String(n.id);
      });
      if (state.view === 'node') render();
    } catch (e) {
      toast('加载节点详情失败：' + errText(e), 'bad');
    }
  }

  /* ---------------- 导入 ---------------- */

  function importView() {
    var mods = activeModules();
    var p = state.parsed;
    var html = '<div class="page-head"><div><h2>导入</h2>' +
      '<p class="desc">粘贴模板文本，先预览解析结果，确认后才写入</p></div><div class="grow"></div>' +
      '<div class="acts"><button class="btn ghost" id="btn-fill-sample">填入示例模板</button>' +
      '<button class="btn plain" id="btn-clear-text">清空</button></div></div>';

    html += '<div class="import-grid"><div>' +
      '<textarea class="editor" id="import-text" placeholder="# 模块：产品方法论&#10;> 一句话简介&#10;&#10;## 1.1 需求判断&#10;原大纲…&#10;&#10;### 我的理解&#10;自己的话&#10;&#10;### 标签&#10;需求, 判断">' +
      esc(state.importText) + '</textarea>' +
      '<div class="save-row"><button class="btn primary" id="btn-parse">解析预览</button>' +
      '<span class="save-note"># 模块 / ## 编号 标题 / ### 我的理解 / ### 标签 / ### 扩展：X</span></div>' +
      '</div>';

    html += '<div class="preview"><div class="preview-head"><h3>解析结果</h3>' +
      '<span class="badge">' + (p ? (p.nodes.length ? '可导入' : '不可导入') : '待解析') +
      '</span></div><div class="preview-body">';

    if (!p) {
      html += '<p style="color:var(--ink-4);font-size:12.5px;line-height:1.8;margin:0">' +
        '粘贴内容后点「解析预览」。这里显示的是真实解析出的节点数、字数和标题，不是示例数字。</p>';
    } else {
      html += '<div class="pstat">' +
        '<div><div class="v">' + p.stats.nodeCount + '</div><div class="k">节点</div></div>' +
        '<div><div class="v">' + L.formatBytes(p.stats.chars) + '</div><div class="k">正文体积</div></div>' +
        '<div><div class="v">' + p.stats.tags + '</div><div class="k">标签</div></div>' +
        '</div>';
      html += '<div style="font-size:12px;color:var(--ink-3);margin-bottom:8px">模块：' +
        '<b style="color:var(--ink)">' + esc(p.moduleName || '（未命名模块）') + '</b></div>';
      if (p.nodes.length) {
        html += '<div class="plist">' + p.nodes.map(function (n) {
          return '<div class="pitem"><span class="c">' + esc(n.code || '·') + '</span>' +
            '<span class="t">' + esc(n.title) + '</span>' +
            '<span class="b">' + L.formatBytes(L.byteSize(n.bodyRaw) + L.byteSize(n.bodyNote)) + '</span></div>';
        }).join('') + '</div>';
      }
      if (p.warnings.length) {
        html += '<ul class="warnlist">' + p.warnings.map(function (w) {
          return '<li>' + esc(w) + '</li>';
        }).join('') + '</ul>';
      }
      if (p.nodes.length) {
        html += '<div class="save-row" style="margin-top:14px;flex-wrap:wrap">' +
          '<select class="select" id="import-target" style="flex:1;min-width:130px">' +
          (mods.length ? '' : '<option value="__new">新建模块</option>') +
          mods.map(function (m) {
            return '<option value="' + m.id + '"' +
              (String(state.importTarget) === String(m.id) ? ' selected' : '') + '>' +
              esc(m.name) + '</option>';
          }).join('') + '</select>' +
          '<button class="btn primary" id="btn-do-import">写入 ' + p.nodes.length + ' 条</button>' +
          '</div>';
      }
    }
    html += '</div></div></div>';
    return html;
  }

  /* ---------------- 批次 ---------------- */

  function batchesView() {
    var html = '<div class="page-head"><div><h2>导入批次</h2>' +
      '<p class="desc">撤销只回退这一批创建、且之后没被改过的节点</p></div></div>';
    if (!state.batches.length) {
      return html + '<div class="empty"><div class="ring">⇄</div><h3>还没有导入批次</h3>' +
        '<p>用「导入」写入的每一批都会记在这里，可以精确撤销。</p></div>';
    }
    html += '<section class="sect"><div class="sect-body flush">' +
      state.batches.map(function (b) {
        return '<div class="batch' + (b.undone ? ' done' : '') + '">' +
          '<div class="grow"><div class="lbl">' + esc(b.label) + '</div>' +
          '<div class="sub">' + L.formatTime(b.created_at) + (b.undone ? ' · 已撤销' : '') + '</div></div>' +
          '<span class="n">' + (b.created_count || (b.node_ids || []).length) + ' 条</span>' +
          (b.undone ? '' : '<button class="btn ghost sm" data-undo="' + b.id + '">撤销</button>') +
          '</div>';
      }).join('') + '</div></section>';
    return html;
  }

  /* ---------------- 搜索 ---------------- */

  function searchView() {
    var kw = state.query.trim();
    var html = '<div class="page-head"><div><h2>搜索</h2>' +
      '<p class="desc">标题、正文、我的理解、标签都在范围内</p></div></div>';
    if (!kw) {
      return html + '<div class="empty"><div class="ring">⌕</div><h3>输入关键词</h3>' +
        '<p>顶部搜索框输入后回车。摘要会去掉重复句子，只保留命中位置附近的内容。</p></div>';
    }
    var lower = kw.toLowerCase();
    var hits = state.nodes.filter(function (n) {
      return (n.title || '').toLowerCase().indexOf(lower) >= 0 ||
        (n.body_raw || '').toLowerCase().indexOf(lower) >= 0 ||
        (n.body_note || '').toLowerCase().indexOf(lower) >= 0 ||
        (n.tags || []).some(function (t) { return String(t).toLowerCase().indexOf(lower) >= 0; });
    });
    html += '<div class="meta-row"><span><span class="k">命中</span> <b>' + hits.length + '</b> 条</span></div>';
    if (!hits.length) {
      return html + '<div class="empty"><div class="ring">∅</div><h3>没有找到</h3>' +
        '<p>换个词试试，或者去模块里翻目录树。</p></div>';
    }
    html += '<section class="sect"><div class="sect-body flush">' + hits.map(function (n) {
      var m = moduleOf(n);
      var snip = L.summarize((n.body_note || '') + '\n' + (n.body_raw || ''), kw, 80);
      return '<div class="result" data-node="' + n.id + '">' +
        '<h4>' + hl(n.title, kw) + '</h4>' +
        '<div class="path">' + (m ? esc(m.name) : '') + (n.code ? ' · ' + esc(n.code) : '') + '</div>' +
        '<div class="snip">' + hl(snip, kw) + '</div></div>';
    }).join('') + '</div></section>';
    return html;
  }

  function hl(text, kw) {
    var safe = esc(text || '');
    if (!kw) return safe;
    var pattern = esc(kw).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try {
      return safe.replace(new RegExp('(' + pattern + ')', 'gi'), '<mark>$1</mark>');
    } catch (e) {
      return safe;
    }
  }

  /* ---------------- 归档 ---------------- */

  function archiveView() {
    var mods = state.modules.filter(function (m) { return m.archived; });
    var html = '<div class="page-head"><div><h2>已归档</h2>' +
      '<p class="desc">归档不删数据，只是不在首页出现</p></div></div>';
    if (!mods.length) {
      return html + '<div class="empty"><div class="ring">▤</div><h3>没有归档的模块</h3>' +
        '<p>在模块设置里归档，数据全部保留。</p></div>';
    }
    return html + '<div class="grid">' + mods.map(cardHtml).join('') + '</div>';
  }

  /* ---------------- 待确认 ---------------- */

  function pendingView() {
    var rows = state.nodes.filter(function (n) { return n.status === '待确认'; });
    var html = '<div class="page-head"><div><h2>待确认</h2>' +
      '<p class="desc">标记已确认后，这里的计数与条目会同步减少</p></div></div>';
    html += '<div class="meta-row"><span><span class="k">待确认</span> <b>' + rows.length +
      '</b> 条</span></div>';
    if (!rows.length) {
      return html + '<div class="empty"><div class="ring">◇</div><h3>已清空</h3>' +
        '<p>没有待确认的节点。整理状态在节点页里改。</p></div>';
    }
    return html + '<section class="sect"><div class="sect-body flush">' + rows.map(function (n) {
      var m = moduleOf(n);
      return '<div class="batch"><div class="grow">' +
        '<div class="lbl">' + esc(n.title) + '</div>' +
        '<div class="sub">' + (m ? esc(m.name) : '') + (n.code ? ' · ' + esc(n.code) : '') + '</div></div>' +
        '<button class="btn ghost sm" data-confirm="' + n.id + '">标记已确认</button>' +
        '<button class="btn plain sm" data-node="' + n.id + '">打开</button></div>';
    }).join('') + '</div></section>';
  }

  /* ---------------- 设置 ---------------- */

  function settingsView() {
    var t = state.totals;
    return '<div class="page-head"><div><h2>设置与备份</h2>' +
      '<p class="desc">数据在服务端，导出是把整库拉成一份 JSON 存到本地</p></div></div>' +
      '<section class="sect"><div class="sect-head"><h3>数据</h3></div><div class="sect-body">' +
      '<div class="meta-row" style="margin:0 0 14px">' +
      '<span><span class="k">模块</span> <b>' + t.modules + '</b></span><span class="divider"></span>' +
      '<span><span class="k">节点</span> <b>' + t.nodes + '</b></span><span class="divider"></span>' +
      '<span><span class="k">体积</span> <b>' + L.formatBytes(t.bytes) + '</b></span><span class="divider"></span>' +
      '<span><span class="k">敏感节点</span> <b>' + (t.sensitive || 0) + '</b></span></div>' +
      '<div class="save-row"><button class="btn primary" id="btn-export">导出整库 JSON</button>' +
      '<span class="save-note">最近备份：' + esc(state.lastExportAt || '还没有导出过') + '</span></div>' +
      '<p style="margin:14px 0 0;font-size:12px;color:var(--ink-4);line-height:1.8">' +
      '导出文件包含模块、节点、关联、版本与批次记录。' +
      (t.sensitive ? '其中 ' + t.sensitive + ' 条敏感节点的正文也会写进文件，请自己保管。' : '') +
      '</p></div></section>' +
      '<section class="sect"><div class="sect-head"><h3>账号</h3></div><div class="sect-body">' +
      '<p style="margin:0 0 12px;font-size:12.5px;color:var(--ink-2)">' + esc(userLabel()) + '</p>' +
      '<button class="btn ghost" id="btn-signout2">锁定并退出</button></div></section>';
  }

  /* ================= 事件 ================= */

  function bindShell() {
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
      q.oninput = function () { state.query = q.value; };
    }
    var so = $('btn-signout');
    if (so) so.onclick = signOut;

    document.querySelectorAll('[data-go]').forEach(function (el) {
      el.onclick = function () { go(el.getAttribute('data-go')); };
    });
  }

  function bindView() {
    var view = $('view');
    if (!view) return;

    view.addEventListener('click', function (e) {
      var nodeEl = e.target.closest('[data-node]');
      if (nodeEl) {
        go('#/n/' + nodeEl.getAttribute('data-node'));
        return;
      }
    });

    var nm = $('btn-new-module') || $('empty-new') || $('tile-new');
    if (nm) nm.onclick = function () { moduleDialog(null); };
    var imp = $('btn-import') || $('empty-import');
    if (imp) imp.onclick = function () { go('#/import'); };

    view.querySelectorAll('[data-menu]').forEach(function (btn) {
      btn.onclick = function (e) {
        e.stopPropagation();
        openCardMenu(btn, btn.getAttribute('data-menu'));
      };
    });

    view.querySelectorAll('.card[data-id]').forEach(function (card) {
      card.onclick = function (e) {
        if (e.target.closest('[data-menu]') || e.target.closest('.pop')) return;
        go('#/m/' + card.getAttribute('data-id'));
      };
    });

    var nn = $('btn-new-node') || $('empty-new-node');
    if (nn) nn.onclick = function () { nodeCreateDialog(); };
    var mm = $('btn-mod-menu');
    if (mm) mm.onclick = function (e) { e.stopPropagation(); openModuleMenu(mm); };

    var status = $('sel-status');
    if (status) status.onchange = function () { patchNode({ status: status.value }); };
    var mastery = $('sel-mastery');
    if (mastery) mastery.onchange = function () { patchNode({ mastery: mastery.value }); };
    var ts = $('btn-toggle-sensitive');
    if (ts) ts.onclick = function () { patchNode({ sensitive: !currentNode().sensitive }); };
    var rn = $('btn-rename');
    if (rn) rn.onclick = renameNodeDialog;
    var del = $('btn-del-node');
    if (del) del.onclick = deleteNodeDialog;
    var save = $('btn-save');
    if (save) save.onclick = saveNote;

    view.querySelectorAll('[data-unlock]').forEach(function (b) {
      b.onclick = function () {
        state.unlocked[b.getAttribute('data-unlock')] = true;
        render();
        toast('已解锁，仅本次有效');
      };
    });
    view.querySelectorAll('[data-rollback]').forEach(function (b) {
      b.onclick = function () { rollbackDialog(b.getAttribute('data-rollback')); };
    });
    view.querySelectorAll('[data-unlink]').forEach(function (b) {
      b.onclick = async function () {
        try {
          await repo.removeLink(b.getAttribute('data-unlink'));
          await refresh();
          await loadNodeDetail();
          toast('已移除关联');
        } catch (e) { toast('移除失败：' + errText(e), 'bad'); }
      };
    });
    var linkBtn = $('btn-link');
    if (linkBtn) linkBtn.onclick = async function () {
      var peer = $('link-peer');
      var kind = $('link-kind');
      var note = $('link-note');
      if (!peer || !peer.value) { toast('这个模块里还没有其他节点可以关联', 'bad'); return; }
      try {
        await repo.addLink(currentNode().id, peer.value, kind.value, note.value);
        await refresh();
        await loadNodeDetail();
        toast('已建立关联，另一端已自动出现反向条目', 'good');
      } catch (e) { toast('建立失败：' + errText(e), 'bad'); }
    };

    var it = $('import-text');
    if (it) it.oninput = function () { state.importText = it.value; };
    var fill = $('btn-fill-sample');
    if (fill) fill.onclick = function () {
      state.importText = L.TEMPLATE_SAMPLE;
      var el = $('import-text');
      if (el) el.value = state.importText;
      toast('已填入示例，可以直接解析');
    };
    var clr = $('btn-clear-text');
    if (clr) clr.onclick = function () {
      state.importText = '';
      state.parsed = null;
      var el = $('import-text');
      if (el) el.value = '';
      render();
    };
    var parse = $('btn-parse');
    if (parse) parse.onclick = function () {
      var el = $('import-text');
      state.importText = el ? el.value : '';
      state.parsed = L.parseTemplate(state.importText);
      render();
    };
    var tgt = $('import-target');
    if (tgt) tgt.onchange = function () { state.importTarget = tgt.value; };
    var doImport = $('btn-do-import');
    if (doImport) doImport.onclick = doImportNow;

    view.querySelectorAll('[data-undo]').forEach(function (b) {
      b.onclick = function () { undoDialog(b.getAttribute('data-undo')); };
    });
    view.querySelectorAll('[data-confirm]').forEach(function (b) {
      b.onclick = async function () {
        b.disabled = true;
        try {
          var r = await repo.setConfirmed(b.getAttribute('data-confirm'), true);
          await refresh();
          render();
          toast('已确认，剩余待确认 ' + r.pending + ' 条', 'good');
        } catch (e) {
          b.disabled = false;
          toast('确认失败：' + errText(e), 'bad');
        }
      };
    });
    var ex = $('btn-export');
    if (ex) ex.onclick = doExport;
    var so2 = $('btn-signout2');
    if (so2) so2.onclick = signOut;
  }

  /* ================= 弹窗 ================= */

  function openDialog(opts) {
    var dlg = $('dlg');
    dlg.innerHTML = '<form method="dialog">' +
      '<h3>' + esc(opts.title) + '</h3>' +
      (opts.lead ? '<p class="lead">' + opts.lead + '</p>' : '') +
      (opts.body || '') +
      '<p class="err" id="dlg-err" hidden></p>' +
      '<div class="acts">' +
      '<button type="button" class="btn ghost" id="dlg-cancel">' + esc(opts.cancelText || '取消') +
      '</button><button type="button" class="btn ' + (opts.danger ? 'danger' : 'primary') +
      '" id="dlg-ok">' + esc(opts.okText || '确定') + '</button></div></form>';
    $('dlg-cancel').onclick = function () { dlg.close(); };
    $('dlg-ok').onclick = async function () {
      var btn = $('dlg-ok');
      var err = $('dlg-err');
      err.hidden = true;
      btn.disabled = true;
      try {
        await opts.onOk(dlg);
        dlg.close();
      } catch (e) {
        err.hidden = false;
        err.textContent = errText(e);
        btn.disabled = false;
      }
    };
    dlg.showModal();
    var first = dlg.querySelector('input,textarea');
    if (first) first.focus();
  }

  function moduleDialog(mod) {
    var isEdit = !!mod;
    openDialog({
      title: isEdit ? '修改模块信息' : '新建模块',
      lead: isEdit ? '改的是名称和简介，ID 不变，节点不会丢。' : '一个主题一个模块，后面所有节点都挂在它下面。',
      okText: isEdit ? '保存' : '创建',
      body: '<label class="field"><span>模块名</span><input id="f-name" maxlength="40" value="' +
        esc(isEdit ? mod.name : '') + '" placeholder="例如：产品方法论" /></label>' +
        '<label class="field"><span>一句话简介</span><input id="f-intro" maxlength="80" value="' +
        esc(isEdit ? (mod.intro || '') : '') + '" placeholder="选填" /></label>',
      onOk: async function () {
        var name = $('f-name').value.trim();
        var intro = $('f-intro').value.trim();
        if (!name) throw new Error('模块名不能为空');
        if (isEdit) await repo.updateModule(mod.id, { name: name, intro: intro });
        else await repo.createModule({ name: name, intro: intro });
        await refresh();
        render();
        toast(isEdit ? '模块信息已更新' : '模块已创建', 'good');
      }
    });
  }

  function openCardMenu(btn, id) {
    closePops();
    var mod = state.modules.filter(function (m) { return String(m.id) === String(id); })[0];
    if (!mod) return;
    var pop = document.createElement('div');
    pop.className = 'pop';
    pop.innerHTML = menuItems(mod);
    var card = btn.closest('.card');
    card.appendChild(pop);
    pop.style.right = '12px';
    pop.style.top = (btn.offsetTop + btn.offsetHeight + 6) + 'px';
    bindPop(pop, mod);
    setTimeout(function () {
      document.addEventListener('click', closePops, { once: true });
    }, 0);
  }

  function openModuleMenu(btn) {
    var m = currentModule();
    if (!m) return;
    closePops();
    var pop = document.createElement('div');
    pop.className = 'pop';
    pop.innerHTML = menuItems(m);
    var host = btn.parentNode;
    host.style.position = 'relative';
    host.appendChild(pop);
    pop.style.right = '0';
    pop.style.top = '38px';
    bindPop(pop, m);
    setTimeout(function () {
      document.addEventListener('click', closePops, { once: true });
    }, 0);
  }

  function menuItems(m) {
    return '<button data-act="edit">修改信息</button>' +
      '<button data-act="order">调整顺序</button><hr />' +
      '<button data-act="archive">' + (m.archived ? '取消归档' : '归档') + '</button>' +
      '<button data-act="delete" class="danger">删除模块</button>';
  }

  function bindPop(pop, mod) {
    pop.addEventListener('click', function (e) {
      var b = e.target.closest('[data-act]');
      if (!b) return;
      e.stopPropagation();
      var act = b.getAttribute('data-act');
      closePops();
      if (act === 'edit') moduleDialog(mod);
      if (act === 'order') orderDialog(mod);
      if (act === 'archive') archiveToggle(mod);
      if (act === 'delete') deleteModuleDialog(mod);
    });
  }

  function closePops() {
    document.querySelectorAll('.pop').forEach(function (p) { p.remove(); });
  }

  function orderDialog(mod) {
    var list = state.modules.slice().sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); });
    var body = '<div style="display:flex;flex-direction:column;gap:2px;max-height:300px;overflow:auto" id="order-list">' +
      list.map(function (m, i) {
        return '<div class="batch" style="padding:8px 0;border-color:var(--line)">' +
          '<span style="flex:1;font-size:13px">' + esc(m.name) + (m.archived ? '（已归档）' : '') + '</span>' +
          '<button type="button" class="btn plain sm" data-move="up" data-i="' + i + '">↑</button>' +
          '<button type="button" class="btn plain sm" data-move="down" data-i="' + i + '">↓</button></div>';
      }).join('') + '</div>';
    openDialog({
      title: '调整模块顺序',
      lead: '顺序决定首页卡片和左侧导航的排列。',
      okText: '保存顺序',
      body: body,
      onOk: async function () {
        await repo.reorderModules(list.map(function (m) { return m.id; }));
        await refresh();
        render();
        toast('顺序已保存', 'good');
      }
    });
    $('dlg').querySelectorAll('[data-move]').forEach(function (b) {
      b.onclick = function () {
        var i = Number(b.getAttribute('data-i'));
        var j = b.getAttribute('data-move') === 'up' ? i - 1 : i + 1;
        if (j < 0 || j >= list.length) return;
        var tmp = list[i];
        list[i] = list[j];
        list[j] = tmp;
        $('dlg').close();
        orderDialog(mod);
      };
    });
  }

  async function archiveToggle(mod) {
    try {
      await repo.updateModule(mod.id, { archived: !mod.archived });
      await refresh();
      render();
      toast(mod.archived ? '已取消归档' : '已归档，数据全部保留', 'good');
    } catch (e) {
      toast('操作失败：' + errText(e), 'bad');
    }
  }

  function deleteModuleDialog(mod) {
    var s = state.stats[String(mod.id)] || { nodes: 0, bytes: 0 };
    openDialog({
      title: '删除「' + mod.name + '」',
      lead: '会一起删掉 <b>' + s.nodes + '</b> 个节点（' + L.formatBytes(s.bytes) +
        '）。这一步不可撤销，建议先导出备份。',
      okText: '确认删除',
      danger: true,
      body: '<p style="font-size:12.5px;color:var(--ink-3);margin:0">如果只是想让它不出现在首页，用「归档」更合适。</p>',
      onOk: async function () {
        await repo.deleteModule(mod.id);
        await refresh();
        go('#/home');
        render();
        toast('已删除', 'good');
      }
    });
  }

  function nodeCreateDialog() {
    var m = currentModule();
    if (!m) return;
    openDialog({
      title: '新建节点',
      lead: '标题写成「2.3 需求判断」会自动拆出编号；不写编号也行。',
      okText: '创建',
      body: '<label class="field"><span>标题</span><input id="f-title" maxlength="80" placeholder="2.3 需求判断" /></label>' +
        '<label class="field"><span>原大纲（选填）</span>' +
        '<textarea class="editor" id="f-raw" style="min-height:90px" placeholder="先把原文粘进来，之后再做自己的理解"></textarea></label>',
      onOk: async function () {
        var title = $('f-title').value.trim();
        if (!title) throw new Error('标题不能为空');
        var node = await repo.createNode(m.id, { title: title, body_raw: $('f-raw').value });
        await refresh();
        go('#/n/' + node.id);
        render();
        toast('节点已创建', 'good');
      }
    });
  }

  function renameNodeDialog() {
    var n = currentNode();
    openDialog({
      title: '修改标题',
      okText: '保存',
      body: '<label class="field"><span>标题</span><input id="f-title" maxlength="80" value="' +
        esc(n.title) + '" /></label>',
      onOk: async function () {
        var v = $('f-title').value.trim();
        if (!v) throw new Error('标题不能为空');
        await repo.saveNode(n.id, { title: v });
        await refresh();
        render();
        toast('标题已更新', 'good');
      }
    });
  }

  function deleteNodeDialog() {
    var n = currentNode();
    openDialog({
      title: '删除「' + n.title + '」',
      lead: '这个节点和它的子节点、关联都会一起删除，不可撤销。',
      okText: '删除',
      danger: true,
      onOk: async function () {
        await repo.deleteNode(n.id);
        await refresh();
        go('#/m/' + n.module_id);
        render();
        toast('已删除', 'good');
      }
    });
  }

  function rollbackDialog(versionId) {
    openDialog({
      title: '回滚到这个版本',
      lead: '当前内容会先存成一版，再写回旧内容，所以回滚本身也能再滚回来。',
      okText: '回滚',
      onOk: async function () {
        await repo.rollback(currentNode().id, versionId);
        await refresh();
        await loadNodeDetail();
        render();
        toast('已回滚', 'good');
      }
    });
  }

  function undoDialog(batchId) {
    var b = state.batches.filter(function (x) { return String(x.id) === String(batchId); })[0];
    openDialog({
      title: '撤销「' + (b ? b.label : '这批导入') + '」',
      lead: '只撤销这批创建、且之后没有被修改过的节点。改过的会保留，避免误删你的编辑。',
      okText: '撤销',
      danger: true,
      onOk: async function () {
        var r = await repo.undoBatch(batchId);
        await refresh();
        go('#/batches');
        render();
        toast('已回退 ' + r.deleted + ' 条，保留 ' + r.kept + ' 条改动过的', 'good');
      }
    });
  }

  /* ================= 写操作 ================= */

  async function patchNode(patch) {
    var n = currentNode();
    try {
      await repo.saveNode(n.id, patch);
      await refresh();
      await loadNodeDetail();
      render();
      toast('已更新');
    } catch (e) {
      toast('更新失败：' + errText(e), 'bad');
    }
  }

  async function saveNote() {
    var n = currentNode();
    var ta = $('note-editor');
    if (!ta) return;
    if (n.sensitive && !state.unlocked[String(n.id)]) {
      toast('内容处于锁定状态，无法保存', 'bad');
      return;
    }
    var btn = $('btn-save');
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      await repo.saveNode(n.id, { body_note: ta.value });
      await refresh();
      var versions = await repo.listVersions(n.id);
      state.versions = versions;
      state.lastSave[String(n.id)] = { at: new Date().toISOString(), versions: versions.length };
      render();
      toast('已保存并读回校验', 'good');
    } catch (e) {
      btn.disabled = false;
      btn.textContent = '保存';
      var note = $('save-note');
      if (note) {
        note.className = 'save-note bad';
        note.textContent = '保存失败：' + errText(e) + '（内容还在输入框里）';
      }
      toast('保存失败', 'bad');
    }
  }

  async function doImportNow() {
    var p = state.parsed;
    if (!p || !p.nodes.length) return;
    var btn = $('btn-do-import');
    var target = $('import-target');
    btn.disabled = true;
    btn.textContent = '写入中…';
    try {
      var moduleId = target ? target.value : '';
      if (!moduleId || moduleId === '__new') {
        var m = await repo.createModule({ name: p.moduleName || '未命名模块', intro: p.intro || '' });
        moduleId = m.id;
      }
      var res = await repo.createNodesBulk(moduleId, p.nodes, '模板导入 · ' + p.nodes.length + ' 条');
      state.parsed = null;
      state.importText = '';
      await refresh();
      go('#/m/' + moduleId);
      render();
      toast('已写入 ' + res.count + ' 条，可在「导入批次」撤销', 'good');
    } catch (e) {
      btn.disabled = false;
      btn.textContent = '写入';
      toast('导入失败：' + errText(e), 'bad');
    }
  }

  async function doExport() {
    try {
      var payload = await repo.exportAll();
      var text = JSON.stringify(payload, null, 2);
      var blob = new Blob([text], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = L.exportFileName();
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
      var iso = new Date().toISOString();
      await repo.setMeta('last_export_at', iso);
      state.lastExportAt = L.formatTime(iso) + ' · ' + L.formatBytes(L.byteSize(text));
      render();
      toast('已导出 ' + L.formatBytes(L.byteSize(text)), 'good');
    } catch (e) {
      toast('导出失败：' + errText(e), 'bad');
    }
  }

  /* ================= 启动 ================= */

  window.addEventListener('hashchange', route);
  boot();
})();
