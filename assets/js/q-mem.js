/**
 * 内存版查询适配器：只用于测试与探针复测。
 * 行为对齐 PostgREST 的那一小部分：insert 回填 id / created_at / updated_at，
 * update 只返回真正被改到的行，delete 返回被删的行。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KBQMem = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TABLES = ['modules', 'nodes', 'links', 'versions', 'batches', 'bookmarks', 'meta'];

  function createMemQuery(seed) {
    var db = {};
    var seq = {};
    TABLES.forEach(function (t) { db[t] = []; seq[t] = 0; });

    function now() { return new Date().toISOString(); }
    function clone(o) { return JSON.parse(JSON.stringify(o)); }

    function defaults(table, row) {
      var r = clone(row);
      seq[table] += 1;
      if (r.id === undefined) r.id = seq[table];
      if (r.created_at === undefined) r.created_at = now();
      if (r.updated_at === undefined) r.updated_at = r.created_at;
      if (table === 'nodes') {
        if (r.sort === undefined) r.sort = 0;
        if (r.tags === undefined) r.tags = [];
        if (r.body_ext === undefined) r.body_ext = [];
        if (r.body_raw === undefined) r.body_raw = '';
        if (r.body_note === undefined) r.body_note = '';
        if (r.status === undefined) r.status = '未整理';
        if (r.mastery === undefined) r.mastery = '未学';
        if (r.sensitive === undefined) r.sensitive = false;
        if (r.confirmed === undefined) r.confirmed = true;
        if (r.parent_id === undefined) r.parent_id = null;
        if (r.code === undefined) r.code = '';
      }
      if (table === 'batches') {
        if (r.node_ids === undefined) r.node_ids = [];
        if (r.undone === undefined) r.undone = false;
        if (r.created_count === undefined) r.created_count = 0;
      }
      return r;
    }

    function match(row, filter) {
      if (!filter) return true;
      if (filter.eq) {
        for (var k in filter.eq) {
          if (String(row[k]) !== String(filter.eq[k])) return false;
        }
      }
      if (filter.in) {
        for (var k2 in filter.in) {
          var arr = filter.in[k2].map(String);
          if (arr.indexOf(String(row[k2])) < 0) return false;
        }
      }
      if (filter.neq) {
        for (var k3 in filter.neq) {
          if (String(row[k3]) === String(filter.neq[k3])) return false;
        }
      }
      return true;
    }

    function sortRows(rows, order, asc) {
      if (!order) return rows;
      var dir = asc === false ? -1 : 1;
      return rows.slice().sort(function (a, b) {
        var va = a[order], vb = b[order];
        if (va === vb) return 0;
        if (va === null || va === undefined) return 1;
        if (vb === null || vb === undefined) return -1;
        return va > vb ? dir : -dir;
      });
    }

    var q = {
      select: async function (table, opts) {
        opts = opts || {};
        var rows = db[table].filter(function (r) { return match(r, opts); });
        rows = sortRows(rows, opts.order, opts.asc);
        if (opts.limit) rows = rows.slice(0, opts.limit);
        return rows.map(clone);
      },
      insert: async function (table, rows) {
        var out = [];
        rows.forEach(function (row) {
          var r = defaults(table, row);
          db[table].push(r);
          out.push(clone(r));
        });
        return out;
      },
      update: async function (table, filter, patch) {
        var cond = filter && (filter.eq || filter.in || filter.neq) ? filter : { eq: filter };
        var out = [];
        db[table].forEach(function (r) {
          if (!match(r, cond)) return;
          Object.assign(r, clone(patch));
          if (patch.updated_at === undefined) r.updated_at = now();
          out.push(clone(r));
        });
        return out;
      },
      del: async function (table, filter) {
        var cond = filter && (filter.eq || filter.in || filter.neq) ? filter : { eq: filter };
        var removed = [];
        db[table] = db[table].filter(function (r) {
          if (match(r, cond)) { removed.push(clone(r)); return false; }
          return true;
        });
        return removed;
      }
    };

    if (seed) {
      Object.keys(seed).forEach(function (t) {
        (seed[t] || []).forEach(function (row) {
          if (row.owner_id === undefined) row.owner_id = 'probe-owner';
        });
        q.insert(t, seed[t] || []);
      });
    }

    q._dump = function (table) { return db[table].map(clone); };
    q._now = now;
    return q;
  }

  return { createMemQuery: createMemQuery };
});
