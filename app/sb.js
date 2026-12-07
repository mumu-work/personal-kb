/* Supabase 访问层：只用 rest/v1 + auth/v1，不依赖 SDK。
   约定：业务数据一律走服务端；本地只保存登录令牌（不保存任何业务数据）。 */
(function (root) {
  'use strict';

  var S = {
    cfg: { url: '', anonKey: '' },
    session: null,
    ready: false
  };

  var STORE_KEY = 'zf.session.v1';

  function loadSession() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (!s || !s.access_token) return null;
      return s;
    } catch (e) { return null; }
  }

  function saveSession(s) {
    S.session = s;
    try {
      if (s) localStorage.setItem(STORE_KEY, JSON.stringify(s));
      else localStorage.removeItem(STORE_KEY);
    } catch (e) {}
  }

  function configured() {
    return !!(S.cfg.url && S.cfg.anonKey && !/YOUR-/.test(S.cfg.url + S.cfg.anonKey));
  }

  function headers(extra) {
    var h = {
      'apikey': S.cfg.anonKey,
      'Content-Type': 'application/json'
    };
    if (S.session && S.session.access_token) h['Authorization'] = 'Bearer ' + S.session.access_token;
    return Object.assign(h, extra || {});
  }

  async function request(path, opts) {
    opts = opts || {};
    var url = S.cfg.url.replace(/\/$/, '') + path;
    var res = await fetch(url, {
      method: opts.method || 'GET',
      headers: headers(opts.headers),
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body)
    });
    var text = await res.text();
    var data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
    if (!res.ok) {
      var msg = (data && (data.message || data.error_description || data.error)) || ('HTTP ' + res.status);
      if (res.status === 401 || res.status === 403) msg = '未通过访问校验（' + msg + '）。请先登录。';
      var err = new Error(msg);
      err.status = res.status; err.body = data;
      throw err;
    }
    return data;
  }

  S.configure = function (cfg) {
    S.cfg.url = (cfg && cfg.SUPABASE_URL) || '';
    S.cfg.anonKey = (cfg && cfg.SUPABASE_ANON_KEY) || '';
    S.session = loadSession();
    S.ready = configured();
    return S.ready;
  };

  S.signIn = async function (email, password) {
    var res = await request('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: { email: email, password: password }
    });
    saveSession({
      access_token: res.access_token,
      refresh_token: res.refresh_token,
      expires_at: Date.now() + (res.expires_in || 3600) * 1000,
      email: res.user && res.user.email
    });
    return S.session;
  };

  /* 退出登录：本地会话立即清除；服务端会话尽力回收（失败不影响本地已清） */
  S.signOut = function () {
    var token = S.session && S.session.access_token;
    saveSession(null);
    if (!token || !configured()) return Promise.resolve();
    return request('/auth/v1/logout', { method: 'POST', headers: { 'Authorization': 'Bearer ' + token } })
      .catch(function () {});
  };

  S.refresh = async function () {
    if (!S.session || !S.session.refresh_token) return false;
    try {
      var res = await request('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        body: { refresh_token: S.session.refresh_token }
      });
      saveSession({
        access_token: res.access_token,
        refresh_token: res.refresh_token,
        expires_at: Date.now() + (res.expires_in || 3600) * 1000,
        email: S.session.email
      });
      return true;
    } catch (e) { saveSession(null); return false; }
  };

  /* ---- 忘记密码（Supabase Auth 现成能力，不动数据库） ---- */
  /* 发送重置邮件：POST /auth/v1/recover?redirect_to=… */
  S.resetPassword = function (email, redirectTo) {
    var qs = redirectTo ? ('?redirect_to=' + encodeURIComponent(redirectTo)) : '';
    return request('/auth/v1/recover' + qs, { method: 'POST', body: { email: String(email || '').trim().toLowerCase() } });
  };

  /* 站内验证码：POST /auth/v1/verify {type:'recovery', email, token}
     返回的恢复会话只驻留内存，改密成功后再落盘（刷新即丢弃） */
  S.verifyRecoveryCode = async function (email, token) {
    var res = await request('/auth/v1/verify', {
      method: 'POST',
      body: { type: 'recovery', email: String(email || '').trim().toLowerCase(), token: String(token || '').trim() }
    });
    if (!res || !res.access_token) throw new Error('验证码校验未返回会话');
    S.session = {
      access_token: res.access_token,
      refresh_token: res.refresh_token,
      expires_at: Date.now() + (parseInt(res.expires_in, 10) || 3600) * 1000,
      email: email
    };
    return res;
  };

  /* 读邮件回跳地址里的令牌（#access_token=…&type=recovery 或 #error=…），返回恢复态或错误态 */
  S.captureRecovery = function () {
    var raw = (location.hash || '').replace(/^#/, '');
    if (!raw) return null;
    if (!/access_token=|error=|error_code=/.test(raw)) return null;
    var p = {};
    raw.split('&').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i < 0) return;
      p[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' '));
    });
    if (p.error || p.error_code) {
      return { kind: 'error', code: p.error_code || p.error, desc: p.error_description || '' };
    }
    if (!p.access_token) return null;
    /* 恢复会话只驻留内存：刷新页面即丢弃，避免不设新密码就进系统；改密成功后再落盘 */
    S.session = {
      access_token: p.access_token,
      refresh_token: p.refresh_token,
      expires_at: Date.now() + (parseInt(p.expires_in, 10) || 3600) * 1000,
      email: null
    };
    return { kind: 'recovery', type: p.type || '' };
  };

  /* 设置新密码：PUT /auth/v1/user（带恢复会话的 access_token），成功后本次会话正式落盘 */
  S.updatePassword = async function (password) {
    var res = await request('/auth/v1/user', { method: 'PUT', body: { password: password } });
    if (S.session && S.session.access_token) saveSession(S.session);
    return res;
  };

  S.table = function (name, query) {
    return request('/rest/v1/' + name + (query ? '?' + query : ''));
  };
  S.insert = function (name, rows, select) {
    return request('/rest/v1/' + name + (select ? '?select=' + select : ''), {
      method: 'POST', body: rows, headers: { 'Prefer': 'return=representation' }
    });
  };
  S.update = function (name, filter, patch, select) {
    return request('/rest/v1/' + name + '?' + filter, {
      method: 'PATCH', body: patch,
      headers: { 'Prefer': 'return=' + (select ? 'representation' : 'minimal') }
    });
  };
  S.remove = function (name, filter) {
    return request('/rest/v1/' + name + '?' + filter, {
      method: 'DELETE', headers: { 'Prefer': 'return=minimal' }
    });
  };
  S.upsert = function (name, rows) {
    return request('/rest/v1/' + name, {
      method: 'POST', body: rows,
      headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' }
    });
  };
  S.rpc = function (fn, args) {
    return request('/rest/v1/rpc/' + fn, { method: 'POST', body: args || {} });
  };

  root.SB = S;
})(window);
