/**
 * 云数据库查询适配器（WorkBuddy 云服务 / PostgREST）。
 * 只做一件薄事：把 repo 的四个动作翻译成 PostgREST 查询。
 * 不传 owner_id —— 由数据库的 DEFAULT auth.uid() 与 RLS 决定归属。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KBQCloud = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function pick(obj, keys) {
    var out = {};
    keys.forEach(function (k) { if (obj[k] !== undefined) out[k] = obj[k]; });
    return out;
  }

  function createCloudQuery(db) {
    function wrapError(error) {
      var e = new Error(error.message || '数据库请求失败');
      e.code = error.code || '';
      e.detail = error.details || '';
      return e;
    }

    function applyFilters(builder, opts) {
      if (opts.eq) Object.keys(opts.eq).forEach(function (k) { builder = builder.eq(k, opts.eq[k]); });
      if (opts.in) Object.keys(opts.in).forEach(function (k) { builder = builder.in(k, opts.in[k]); });
      if (opts.neq) Object.keys(opts.neq).forEach(function (k) { builder = builder.neq(k, opts.neq[k]); });
      return builder;
    }

    return {
      select: async function (table, opts) {
        opts = opts || {};
        var builder = applyFilters(db.from(table).select(opts.columns || '*'), opts);
        if (opts.order) builder = builder.order(opts.order, { ascending: opts.asc !== false });
        if (opts.limit) builder = builder.limit(opts.limit);
        var res = await builder;
        if (res.error) throw wrapError(res.error);
        return res.data || [];
      },

      insert: async function (table, rows) {
        var res = await db.from(table).insert(rows).select();
        if (res.error) throw wrapError(res.error);
        var data = res.data || [];
        if (!data.length) {
          throw new Error('写入没有返回任何行：可能未登录，或这批数据不属于当前账号');
        }
        return data;
      },

      update: async function (table, eq, patch) {
        var builder = applyFilters(db.from(table).update(patch), { eq: eq });
        var res = await builder.select();
        if (res.error) throw wrapError(res.error);
        return res.data || [];
      },

      del: async function (table, filter) {
        var cond = filter && (filter.eq || filter.in || filter.neq) ? filter : { eq: filter };
        var builder = applyFilters(db.from(table).delete(), cond);
        var res = await builder.select();
        if (res.error) throw wrapError(res.error);
        return res.data || [];
      }
    };
  }

  return { createCloudQuery: createCloudQuery };
});
