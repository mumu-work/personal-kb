/* Supabase 访问层：只用 rest/v1 + auth/v1，不依赖 SDK。
   约定：业务数据一律走服务端；本地只保存登录令牌（不保存任何业务数据）。 */
(function (root) {
  'use strict';

  var S = {
    cfg: { url: '', anonKey: '' },
    session: null,
    ready: false
  };

  var STORE_KEY = 'zl.supabase.session';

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

  S.signOut = function () { saveSession(null); };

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
