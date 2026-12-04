/**
 * Supabase 认证适配器（纯 fetch，零第三方依赖）。
 *
 * 对外接口刻意与旧的 WorkBuddy 云保持一致（{ data, error } 信封），
 * 这样 app.js 的登录门不用重写：
 *   signInWithPassword({ email, password }) -> { data: { session, user } }
 *   signInWithOtp({ email })                -> { data: { challenge: { verify } } }
 *   verifyOtp({ email, token })             -> { data: { session } }
 *   getSession()                            -> { data: { session } } | null
 *   signOut()
 *
 * 会话存在 localStorage 的 kb.sb.session，过期自动用 refresh_token 续。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KBAuth = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SESSION_KEY = 'kb.sb.session';

  function createAuth(cfg) {
    if (!cfg || !cfg.supabaseUrl || !cfg.supabaseKey) {
      throw new Error('Supabase 配置缺失：需要 supabaseUrl 与 supabaseKey');
    }
    var base = String(cfg.supabaseUrl).replace(/\/+$/, '') + '/auth/v1';
    var key = cfg.supabaseKey;

    function readSession() {
      try {
        var raw = localStorage.getItem(SESSION_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (e) {
        return null;
      }
    }

    function writeSession(s) {
      try {
        if (s && s.access_token) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
        else localStorage.removeItem(SESSION_KEY);
      } catch (e) { /* 隐私模式下写不了，忽略 */ }
    }

    function toError(body, fallback) {
      var e = new Error(
        (body && (body.msg || body.message || body.error_description || body.error)) || fallback
      );
      e.code = (body && (body.error_code || body.code)) || '';
      e.status = (body && body.status) || 0;
      return e;
    }

    async function call(path, opts) {
      opts = opts || {};
      var headers = {
        apikey: key,
        'Content-Type': 'application/json'
      };
      headers.Authorization = 'Bearer ' + (opts.token || key);
      var res = await fetch(base + path, {
        method: opts.method || 'GET',
        headers: headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body)
      });
      var text = await res.text();
      var data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) { data = { msg: text }; }
      if (!res.ok) throw toError(data, 'HTTP ' + res.status);
      return data;
    }

    // Supabase 的 token 响应 → 内部 session 结构
    function normalize(d) {
      if (!d || !d.access_token) return null;
      return {
        access_token: d.access_token,
        refresh_token: d.refresh_token || null,
        expires_at: Date.now() + (Number(d.expires_in) || 3600) * 1000,
        user: d.user || null
      };
    }

    async function refresh(s) {
      if (!s || !s.refresh_token) return null;
      try {
        var d = await call('/token?grant_type=refresh_token', {
          method: 'POST',
          body: { refresh_token: s.refresh_token }
        });
        var next = normalize(d);
        if (next) {
          // 刷新响应有时不带 user，沿用旧的
          if (!next.user && s.user) next.user = s.user;
          writeSession(next);
        }
        return next;
      } catch (e) {
        writeSession(null);
        return null;
      }
    }

    var auth = {
      /** 密码登录 */
      async signInWithPassword(input) {
        try {
          if (!input || !input.email || !input.password) {
            throw new Error('请填邮箱和密码');
          }
          var d = await call('/token?grant_type=password', {
            method: 'POST',
            body: { email: String(input.email).trim(), password: input.password }
          });
          var s = normalize(d);
          if (!s) throw new Error('登录返回里没有 access_token');
          writeSession(s);
          return { data: { session: s, user: s.user }, error: null };
        } catch (e) {
          return { data: null, error: e };
        }
      },

      /** 注册（Supabase 默认要邮箱确认，除非项目开了 Auto Confirm） */
      async signUp(input) {
        try {
          var d = await call('/signup', {
            method: 'POST',
            body: { email: String(input.email).trim(), password: input.password }
          });
          var s = normalize(d);
          if (s) writeSession(s);
          return { data: { session: s, user: (d && d.user) || null }, error: null };
        } catch (e) {
          return { data: null, error: e };
        }
      },

      /** 发送登录验证码（保留为兜底入口） */
      async signInWithOtp(input) {
        try {
          var email = String(input.email).trim();
          await call('/otp', { method: 'POST', body: { email: email, create_user: false } });
          return {
            data: {
              challenge: {
                verify: async function (o) {
                  return auth.verifyOtp({ email: email, token: (o && o.token) || '' });
                }
              }
            },
            error: null
          };
        } catch (e) {
          return { data: null, error: e };
        }
      },

      /** 校验验证码 */
      async verifyOtp(input) {
        try {
          var d = await call('/verify', {
            method: 'POST',
            body: { email: String(input.email).trim(), token: String(input.token).trim(), type: 'email' }
          });
          var s = normalize(d);
          if (!s) throw new Error('验证通过但没有拿到会话');
          writeSession(s);
          return { data: { session: s, user: s.user }, error: null };
        } catch (e) {
          return { data: null, error: e };
        }
      },

      /**
       * 重置密码。
       * 注意：Supabase 走「邮件里的重置链接」，不是 6 位验证码，
       * 所以旧版的「输码 + 设新密码」流程在这里不适用。发信成功后给出明确提示。
       */
      async resetPasswordForEmail(email) {
        try {
          var redirect = (typeof location !== 'undefined' ? location.origin + location.pathname : undefined);
          await call('/recover', {
            method: 'POST',
            body: { email: String(email).trim(), redirect_to: redirect }
          });
          return {
            data: null,
            error: new Error('重置链接已发到邮箱，点邮件里的链接设置新密码（Supabase 不支持 6 位验证码改密）')
          };
        } catch (e) {
          return { data: null, error: e };
        }
      },

      /** 取当前会话，过期自动刷新 */
      async getSession() {
        var s = readSession();
        if (!s) return null;
        if (s.expires_at && Date.now() > s.expires_at - 60000) {
          s = await refresh(s);
          if (!s) return null;
        }
        return { data: { session: s, user: s.user } };
      },

      /** 同步取 token，给数据层用 */
      getAccessToken() {
        var s = readSession();
        return s && s.access_token ? s.access_token : null;
      },

      async signOut() {
        var s = readSession();
        try {
          if (s && s.access_token) {
            await call('/logout', { method: 'POST', token: s.access_token });
          }
        } catch (e) { /* 网络失败也要清本地 */ }
        writeSession(null);
        return { error: null };
      }
    };

    return auth;
  }

  return { createAuth: createAuth };
});
