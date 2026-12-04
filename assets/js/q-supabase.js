/**
 * Supabase 数据访问适配器（PostgREST）。
 *
 * 与旧 q-cloud.js 保持同一套四动作接口，另外多一个 rpc()：
 *   select(table, { eq, in, neq, order, asc, limit, columns }) -> rows[]
 *   insert(table, rows) -> rows[]
 *   update(table, eq, patch) -> rows[]
 *   del(table, filter) -> rows[]
 *   rpc(fn, args) -> 函数返回值
 *
 * 关键点：数据字典里定义的关键动作（导入、撤销、回滚、删模块…）
 * 都封在数据库函数里，前端只调 rpc，不在浏览器里拼多表写入。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KBQSupabase = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function createSupabaseQuery(auth, cfg) {
    if (!cfg || !cfg.supabaseUrl || !cfg.supabaseKey) {
      throw new Error('Supabase 配置缺失');
    }
    var base = String(cfg.supabaseUrl).replace(/\/+$/, '') + '/rest/v1';
    var anonKey = cfg.supabaseKey;

    function token() {
      var t = auth && typeof auth.getAccessToken === 'function' ? auth.getAccessToken() : null;
      return t || anonKey;
    }

    function headers(extra) {
      var h = {
        apikey: anonKey,
        Authorization: 'Bearer ' + token(),
        'Content-Type': 'application/json'
      };
      if (extra) Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
      return h;
    }

    function toError(body, status) {
      var msg = (body && (body.message || body.hint || body.details)) || ('HTTP ' + status);
      var e = new Error(msg);
      e.code = (body && body.code) || ('HTTP_' + status);
      e.status = status;
      return e;
    }

    function encodeFilters(filters) {
      var parts = [];
      if (!filters) return parts;
      if (filters.eq) {
        Object.keys(filters.eq).forEach(function (k) {
          if (filters.eq[k] === undefined || filters.eq[k] === null) return;
          parts.push(encodeURIComponent(k) + '=eq.' + encodeURIComponent(filters.eq[k]));
        });
      }
      if (filters.neq && filters.neq !== null) {
        Object.keys(filters.neq).forEach(function (k) {
          if (filters.neq[k] === undefined || filters.neq[k] === null) return;
          parts.push(encodeURIComponent(k) + '=neq.' + encodeURIComponent(filters.neq[k]));
        });
      }
      if (filters.in) {
        Object.keys(filters.in).forEach(function (k) {
          var list = filters.in[k] || [];
          parts.push(encodeURIComponent(k) + '=in.(' + list.map(function (v) {
            return encodeURIComponent(v);
          }).join(',') + ')');
        });
      }
      return parts;
    }

    async function send(method, url, body, extraHeaders) {
      var res = await fetch(url, {
        method: method,
        headers: headers(extraHeaders),
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      var text = await res.text();
      var data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) { data = { message: text }; }
      if (!res.ok) throw toError(data, res.status);
      return data;
    }

    return {
      async select(table, opts) {
        opts = opts || {};
        var qs = ['select=' + encodeURIComponent(opts.columns || '*')];
        qs = qs.concat(encodeFilters(opts));
        if (opts.order) {
          qs.push('order=' + encodeURIComponent(opts.order) + '.' + (opts.asc === false ? 'desc' : 'asc'));
        }
        if (opts.limit) qs.push('limit=' + Number(opts.limit));
        var data = await send('GET', base + '/' + table + '?' + qs.join('&'));
        return data || [];
      },

      async insert(table, rows) {
        var list = Array.isArray(rows) ? rows : [rows];
        var data = await send('POST', base + '/' + table, list, {
          Prefer: 'return=representation'
        });
        var out = data || [];
        if (!out.length) {
          throw new Error('写入没有返回任何行：可能未登录，或当前账号没有这张表的写权限');
        }
        return out;
      },

      async update(table, eq, patch) {
        var qs = encodeFilters({ eq: eq });
        var data = await send('PATCH', base + '/' + table + '?' + qs.join('&'), patch, {
          Prefer: 'return=representation'
        });
        return data || [];
      },

      async del(table, filter) {
        var cond = filter && (filter.eq || filter.in || filter.neq) ? filter : { eq: filter };
        var qs = encodeFilters(cond);
        var data = await send('DELETE', base + '/' + table + '?' + qs.join('&'), undefined, {
          Prefer: 'return=representation'
        });
        return data || [];
      },

      /** 调用数据库函数（数据字典里的 fn_*） */
      async rpc(fn, args) {
        return send('POST', base + '/rpc/' + fn, args || {});
      }
    };
  }

  return { createSupabaseQuery: createSupabaseQuery };
});
