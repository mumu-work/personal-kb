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

  /* BUG-257（批265）：请求层超时兜底。平台抖动时（TLS 握手完成后零响应字节）fetch 会
     永久挂住，登录/读写一律静默卡死。统一 18 秒超时（可调常量）：超时抛 ZF_TIMEOUT
     （status=0、unconfirmed=true）——超时=未确认，文案只说「未收到响应」，不暗示成功或失败；
     断言数据状态的写路径调用方按 code === 'ZF_TIMEOUT' 分支改「结果未确认」口径。
     opts.timeout 可按调用覆盖（如头像上传大文件放宽到 60s）。 */
  var REQUEST_TIMEOUT_MS = 18000;

  function timeoutError(ms) {
    var e = new Error('未收到服务响应（' + Math.round(ms / 1000) + ' 秒超时），本次操作结果未确认，请稍后重试');
    e.code = 'ZF_TIMEOUT';
    e.status = 0;
    e.unconfirmed = true;
    return e;
  }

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
    var h = headers(opts.headers);
    /* 探针与上传不该带上当前会话口令，避免把旧令牌带到别处 */
    if (opts.auth === false) { delete h['Authorization']; }
    var body;
    if (opts.raw !== undefined) body = opts.raw;                 /* Blob：二进制直传，不做 JSON 化 */
    else body = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    /* BUG-257：AbortController 超时，覆盖「连接挂起」与「响应头已回但 body 停摆」两种挂法 */
    var timeoutMs = (opts.timeout > 0) ? opts.timeout : REQUEST_TIMEOUT_MS;
    var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timedOut = false;
    var timer = null;
    if (ctl) {
      timer = setTimeout(function () { timedOut = true; try { ctl.abort(); } catch (e) {} }, timeoutMs);
    }
    var res, text;
    try {
      res = await fetch(url, {
        method: opts.method || 'GET',
        headers: h,
        body: body,
        signal: ctl ? ctl.signal : undefined
      });
      text = await res.text();
    } catch (netErr) {
      if (timedOut || (netErr && netErr.name === 'AbortError')) throw timeoutError(timeoutMs);
      throw netErr;
    } finally {
      if (timer) { clearTimeout(timer); timer = null; }
    }
    var data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
    if (!res.ok) {
      var msg = (data && (data.message || data.error_description || data.error)) || ('HTTP ' + res.status);
      if (res.status === 401) msg = '未通过访问校验（' + msg + '）。请先登录。';
      else if (res.status === 403) msg = '接口拒绝访问（' + msg + '）：账号权限不足，需管理员执行对应 SQL 补丁开通。';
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
    } catch (e) {
      /* BUG-257：超时=平台抖动、结果未确认，不销毁本地会话（不踢回锁屏），原样上抛由调用方提示；
         其余失败（401 等）维持原口径：清会话、返回 false */
      if (e && e.code === 'ZF_TIMEOUT') throw e;
      saveSession(null); return false;
    }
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

  /* ---- 个人资料：昵称/头像存 Auth 用户元数据，头像优先走 Storage ---- */
  S.getUser = function () { return request('/auth/v1/user'); };

  /* GoTrue 会把 data 合并进 raw_user_meta_data，只覆盖本次传入的键 */
  S.updateProfile = function (data) {
    return request('/auth/v1/user', { method: 'PUT', body: { data: data || {} } });
  };

  /* 用「邮箱 + 待设新密码」试登一次：能登进去 = 新密码与原密码相同。
     约束：① 绝不调用 saveSession；② 探针令牌立刻回收；③ 不碰 /auth/v1/recover，不消耗发信额度 */
  S.probePassword = async function (email, password) {
    var probe = null;
    try {
      probe = await request('/auth/v1/token?grant_type=password', {
        method: 'POST', auth: false,
        body: { email: String(email || '').trim().toLowerCase(), password: String(password || '') }
      });
    } catch (e) {
      if (e && (e.status === 400 || e.status === 401 || e.status === 422)) return false;
      throw e;
    }
    var tok = probe && probe.access_token;
    if (tok) {
      request('/auth/v1/logout', { method: 'POST', auth: false, headers: { 'Authorization': 'Bearer ' + tok } }).catch(function () {});
    }
    return true;
  };

  /* 头像上传：POST /storage/v1/object/avatars/<uid>/avatar.jpg，固定对象名 + x-upsert，
     换头像即覆盖同一个对象，桶内不再累积孤儿文件。桶不存在或没有写权限时抛错，由调用方决定降级方式 */
  S.uploadAvatar = async function (blob, uid, ext) {
    if (!blob) throw new Error('没有可上传的头像');
    var path = String(uid || 'me') + '/avatar.' + (ext || 'jpg');
    try {
      await request('/storage/v1/object/avatars/' + path, {
        method: 'POST', raw: blob, timeout: 60000, /* BUG-257：大文件上传放宽时限，避免慢网误触发 */
        headers: {
          'Content-Type': (blob.type || 'image/jpeg'),
          'x-upsert': 'true',
          'cache-control': 'max-age=31536000'
        }
      });
    } catch (e) {
      var b = (e && e.body) || {};
      var blobTxt = String(b.code || b.error || '') + ' ' + String((e && e.message) || '');
      if (/nosuchbucket|bucket not found/i.test(blobTxt)) {
        var nb = new Error('头像存储桶未创建');
        nb.code = 'NoAvatarBucket';
        throw nb;
      }
      throw e;
    }
    /* 对象名固定，CDN 可能缓存同址旧图：地址加版本戳，每次上传拿到的都是新内容 */
    return S.cfg.url.replace(/\/$/, '') + '/storage/v1/object/public/avatars/' + path + '?v=' + Date.now();
  };

  /* 清空头像时删除存储里的对象（只处理本桶公共地址，data URL 内嵌图不触发） */
  S.deleteAvatar = async function (publicUrl) {
    var u = String(publicUrl || '');
    var marker = '/storage/v1/object/public/avatars/';
    var i = u.indexOf(marker);
    if (i < 0) return false;
    var path = u.slice(i + marker.length).split('?')[0].split('#')[0];
    if (!path) return false;
    /* 存储端 DELETE 必须带 JSON 体（空对象即可），否则返回 400 且对象不删 */
    await request('/storage/v1/object/avatars/' + path, { method: 'DELETE', body: {} });
    return true;
  };

  S.table = function (name, query, opts) {
    /* 批413（BUG-320）：opts 透传 request()（可按调用覆盖 timeout 等）；不传=旧行为逐位不变 */
    return request('/rest/v1/' + name + (query ? '?' + query : ''), opts);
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

  /* BUG-257 探针：冒烟断言超时常量落在 15~20s 区间（SMOKE 只读） */
  S.TIMEOUT_MS = REQUEST_TIMEOUT_MS;

  root.SB = S;
})(window);
