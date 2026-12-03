/*!
 * core.js —— 数据层 v2
 * 对应需求文档 v3.1 的 M0：模块 / 多层节点 / 双向关联 / 状态 / 书签 / 回收站 / 快照 / 事件流水。
 * 纯逻辑，不碰 DOM。浏览器挂 window.KBCore，Node 用 module.exports。
 */
(function (root, factory) {
  var api = factory();
  if (typeof root !== 'undefined' && root) root.KBCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var KEY = 'kb.v2';
  var OLD_KEY = 'kb.data.v1';
  var VERSION = 2;
  var TRASH_DAYS = 30;

  // M5-F01 五状态
  var STATUS = [
    { id: 'raw', label: '未整理' },
    { id: 'doing', label: '整理中' },
    { id: 'done', label: '已整理' },
    { id: 'todo', label: '待补充' },
    { id: 'confirm', label: '待确认' }
  ];
  // A8 掌握三档，不打分
  var MASTERY = [
    { id: 'none', label: '未学' },
    { id: 'learning', label: '在学' },
    { id: 'canTeach', label: '能讲清' }
  ];
  // M4-F02 七类关联
  var LINK_TYPES = [
    { id: 'up', label: '上游依赖', inverse: 'down' },
    { id: 'down', label: '下游延伸', inverse: 'up' },
    { id: 'compare', label: '对比辨析', inverse: 'compare' },
    { id: 'cross', label: '跨模块协同', inverse: 'cross' },
    { id: 'case', label: '实战案例应用', inverse: 'case' },
    { id: 'interview', label: '面试考察记录', inverse: 'interview' },
    { id: 'conflict', label: '矛盾待裁决', inverse: 'conflict' }
  ];
  var STATUS_IDS = STATUS.map(function (s) { return s.id; });
  var MASTERY_IDS = MASTERY.map(function (s) { return s.id; });
  var LINK_INDEX = {};
  LINK_TYPES.forEach(function (t) { LINK_INDEX[t.id] = t; });

  function now() { return new Date().toISOString(); }
  function uid(prefix) {
    return (prefix || 'x') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function empty() {
    return {
      version: VERSION,
      modules: [], nodes: [], links: [], snapshots: [], events: [], trash: [],
      config: { eventKeepPerObject: 200 }
    };
  }
  function inverseOf(type) {
    var t = LINK_INDEX[type];
    return t ? t.inverse : type;
  }
  /** M2-F03 从「2.1.5 标题」里取编号 */
  function extractCode(title) {
    var m = String(title || '').match(/^\s*(\d+(?:\.\d+)*)[\s.、]+/);
    return m ? m[1] : '';
  }
  function stripCode(title) {
    return String(title || '').replace(/^\s*\d+(?:\.\d+)*[\s.、]+\s*/, '').trim();
  }
  function normalizeTags(input) {
    var raw = Array.isArray(input) ? input : String(input || '').split(/[,，、\s]+/);
    var seen = {};
    return raw.map(function (t) { return String(t).trim(); }).filter(function (t) {
      if (!t) return false;
      var k = t.toLowerCase();
      if (seen[k]) return false;
      seen[k] = true;
      return true;
    });
  }

  function createCore(storage) {
    if (!storage || typeof storage.getItem !== 'function') throw new Error('createCore 需要 storage');

    function read() {
      var raw = null;
      try { raw = storage.getItem(KEY); } catch (e) { return empty(); }
      if (!raw) return empty();
      try {
        var d = JSON.parse(raw);
        if (!d || !Array.isArray(d.modules)) return empty();
        var base = empty();
        Object.keys(base).forEach(function (k) { if (d[k] === undefined) d[k] = base[k]; });
        return d;
      } catch (e) { return empty(); }
    }
    function write(db) {
      try { storage.setItem(KEY, JSON.stringify(db)); } catch (e) { throw new Error('写入本地存储失败（空间可能已满）'); }
      return db;
    }
    function touch(obj) { obj.updatedAt = now(); return obj; }

    function isEmpty() {
      var db = read();
      return db.modules.length === 0 && db.nodes.length === 0;
    }

    /** 旧版扁平笔记 → 默认模块下的节点，标题与正文不丢 */
    function migrateFromV1() {
      var raw = null;
      try { raw = storage.getItem(OLD_KEY); } catch (e) { return { migrated: 0 }; }
      if (!raw) return { migrated: 0 };
      var legacy;
      try { legacy = JSON.parse(raw); } catch (e) { return { migrated: 0 }; }
      if (!legacy || !Array.isArray(legacy.notes) || !legacy.notes.length) return { migrated: 0 };
      var db = read();
      if (db.nodes.length) return { migrated: 0, skipped: 'v2 已有数据' };
      var mod = { id: uid('m'), name: '默认模块', intro: '旧版笔记迁移', note: '', order: 0, archived: false, createdAt: now(), updatedAt: now() };
      db.modules.push(mod);
      legacy.notes.forEach(function (n, i) {
        db.nodes.push({
          id: uid('n'), moduleId: mod.id, parentId: null, title: n.title || '未命名',
          code: '', order: i, status: 'raw', statusNote: '', mastery: 'none',
          tags: normalizeTags(n.tags), zones: { outline: '', notes: n.content || '', custom: [] },
          source: {}, bookmark: false, createdAt: n.createdAt || now(), updatedAt: n.updatedAt || now(), deletedAt: null
        });
      });
      write(db);
      return { migrated: legacy.notes.length };
    }

    /* ---------- 模块 ---------- */
    function listModules() {
      return read().modules.slice().sort(function (a, b) { return a.order - b.order; });
    }
    function createModule(input) {
      var db = read();
      var name = String((input && input.name) || '').trim();
      if (!name) throw new Error('模块名必填');
      if (db.modules.some(function (m) { return m.name === name; })) throw new Error('模块名重复：' + name);
      var mod = {
        id: uid('m'), name: name,
        intro: (input && input.intro) || '', note: (input && input.note) || '',
        order: db.modules.length, archived: false, createdAt: now(), updatedAt: now()
      };
      db.modules.push(mod);
      write(db);
      return mod;
    }
    function updateModule(id, patch) {
      var db = read();
      var mod = db.modules.filter(function (m) { return m.id === id; })[0];
      if (!mod) return null;
      var p = patch || {};
      if (p.name !== undefined) {
        var name = String(p.name).trim();
        if (!name) throw new Error('模块名不能为空');
        if (db.modules.some(function (m) { return m.id !== id && m.name === name; })) throw new Error('模块名重复：' + name);
        mod.name = name;
      }
      if (p.intro !== undefined) mod.intro = p.intro;
      if (p.note !== undefined) mod.note = p.note;
      if (p.archived !== undefined) mod.archived = !!p.archived;
      touch(mod);
      write(db);
      return mod;
    }
    /** M1-F05 拖拽换位 */
    function reorderModule(id, toIndex) {
      var db = read();
      var list = db.modules.slice().sort(function (a, b) { return a.order - b.order; });
      var from = list.findIndex(function (m) { return m.id === id; });
      if (from < 0) return false;
      var item = list.splice(from, 1)[0];
      list.splice(Math.max(0, Math.min(toIndex, list.length)), 0, item);
      list.forEach(function (m, i) { m.order = i; });
      write(db);
      return true;
    }
    /** M1-F07 + A4：删除前自动存进度快照，模块进回收站 */
    function removeModule(id) {
      var db = read();
      var mod = db.modules.filter(function (m) { return m.id === id; })[0];
      if (!mod) return null;
      var snapshot = makeSnapshot(db, mod, 'removeModule');
      var nodes = db.nodes.filter(function (n) { return n.moduleId === id; });
      db.trash.push({
        id: uid('t'), type: 'module', deletedAt: now(),
        payload: { module: mod, nodes: nodes }
      });
      db.modules = db.modules.filter(function (m) { return m.id !== id; });
      db.nodes = db.nodes.filter(function (n) { return n.moduleId !== id; });
      db.links = db.links.filter(function (l) {
        return !nodes.some(function (n) { return n.id === l.from || n.id === l.to; });
      });
      write(db);
      return { module: mod, affectedNodes: nodes.length, snapshotId: snapshot.id };
    }

    /* ---------- 节点 ---------- */
    function childOf(db, parentId, moduleId) {
      return db.nodes.filter(function (n) {
        return n.moduleId === moduleId && (n.parentId || null) === (parentId || null);
      }).sort(function (a, b) { return a.order - b.order; });
    }
    function listNodes(moduleId) {
      return read().nodes.filter(function (n) { return n.moduleId === moduleId; })
        .sort(function (a, b) { return a.order - b.order; });
    }
    /** M2-F02 无限层级：返回 [{node, depth, children}] */
    function tree(moduleId) {
      var nodes = listNodes(moduleId);
      var byParent = {};
      nodes.forEach(function (n) {
        var k = n.parentId || 'root';
        (byParent[k] = byParent[k] || []).push(n);
      });
      function build(parentId, depth) {
        return (byParent[parentId || 'root'] || []).map(function (n) {
          return { node: n, depth: depth, children: build(n.id, depth + 1) };
        });
      }
      return build(null, 0);
    }
    function getNode(id) {
      return read().nodes.filter(function (n) { return n.id === id; })[0] || null;
    }
    /** M2-F03：标题里带编号时自动提取；M2-F04：编号重复不阻断，只标记冲突 */
    function createNode(input) {
      var db = read();
      var i = input || {};
      if (!i.moduleId) throw new Error('moduleId 必填');
      if (!db.modules.some(function (m) { return m.id === i.moduleId; })) throw new Error('模块不存在');
      var rawTitle = String(i.title || '').trim();
      if (!rawTitle) throw new Error('标题必填');
      var code = (i.code || '').trim() || extractCode(rawTitle);
      var siblings = childOf(db, i.parentId, i.moduleId);
      var node = {
        id: uid('n'), moduleId: i.moduleId, parentId: i.parentId || null,
        title: stripCode(rawTitle) || rawTitle, code: code, order: siblings.length,
        status: 'raw', statusNote: '', mastery: 'none',
        tags: normalizeTags(i.tags), zones: { outline: i.outline || '', notes: i.notes || '', custom: [] },
        source: i.source || {}, bookmark: false,
        createdAt: now(), updatedAt: now(), deletedAt: null
      };
      db.nodes.push(node);
      recordEvent(db, 'node.create', node.id, { title: node.title });
      write(db);
      return node;
    }
    /** M2-F04 同模块内编号冲突清单 */
    function codeConflicts(moduleId) {
      var seen = {}, out = [];
      listNodes(moduleId).forEach(function (n) {
        if (!n.code) return;
        if (seen[n.code]) out.push({ code: n.code, ids: [seen[n.code], n.id] });
        else seen[n.code] = n.id;
      });
      return out;
    }
    function updateNode(id, patch) {
      var db = read();
      var node = db.nodes.filter(function (n) { return n.id === id; })[0];
      if (!node) return null;
      var p = patch || {};
      if (p.title !== undefined) {
        var t = String(p.title).trim();
        if (!t) throw new Error('标题不能为空');
        node.title = stripCode(t) || t;
        if (!p.code && !node.code) node.code = extractCode(t);
      }
      if (p.code !== undefined) node.code = String(p.code).trim();
      if (p.zones) node.zones = Object.assign({}, node.zones, p.zones);
      if (p.tags !== undefined) node.tags = normalizeTags(p.tags);
      if (p.source) node.source = Object.assign({}, node.source, p.source);
      touch(node);
      recordEvent(db, 'node.update', id, { title: node.title });
      write(db);
      return node;
    }
    /** M2-F06 拖拽换父（内部 ID 不变，关联跟随） */
    function moveNode(id, newParentId) {
      var db = read();
      var node = db.nodes.filter(function (n) { return n.id === id; })[0];
      if (!node) return false;
      if (newParentId === id) throw new Error('不能挂到自己下面');
      // 从目标父节点往上走，若碰到自己，说明目标在自己的子树里
      var cursor = newParentId;
      while (cursor) {
        if (cursor === id) throw new Error('不能挂到自己的子孙节点下');
        var up = db.nodes.filter(function (n) { return n.id === cursor; })[0];
        cursor = up ? up.parentId : null;
      }
      node.parentId = newParentId || null;
      node.order = childOf(db, newParentId, node.moduleId).length;
      touch(node);
      write(db);
      return true;
    }
    /** A4：删除节点进回收站，30 天可恢复（含子树） */
    function removeNode(id) {
      var db = read();
      var node = db.nodes.filter(function (n) { return n.id === id; })[0];
      if (!node) return null;
      var ids = subtreeIds(db, id);
      var removed = db.nodes.filter(function (n) { return ids.indexOf(n.id) >= 0; });
      db.trash.push({ id: uid('t'), type: 'node', deletedAt: now(), payload: { nodes: removed, moduleId: node.moduleId } });
      db.nodes = db.nodes.filter(function (n) { return ids.indexOf(n.id) < 0; });
      db.links = db.links.filter(function (l) { return ids.indexOf(l.from) < 0 && ids.indexOf(l.to) < 0; });
      write(db);
      return { removed: removed.length, nodeIds: ids };
    }
    function subtreeIds(db, id) {
      var out = [id];
      for (var i = 0; i < out.length; i++) {
        db.nodes.filter(function (n) { return n.parentId === out[i]; }).forEach(function (c) {
          if (out.indexOf(c.id) < 0) out.push(c.id);
        });
      }
      return out;
    }
    function listTrash() {
      var db = read();
      var cutoff = Date.now() - TRASH_DAYS * 86400000;
      return db.trash.filter(function (t) { return new Date(t.deletedAt).getTime() >= cutoff; });
    }
    function restoreTrash(trashId) {
      var db = read();
      var item = db.trash.filter(function (t) { return t.id === trashId; })[0];
      if (!item) return false;
      if (item.type === 'module') {
        db.modules.push(item.payload.module);
        item.payload.nodes.forEach(function (n) { db.nodes.push(n); });
      } else {
        item.payload.nodes.forEach(function (n) { db.nodes.push(n); });
      }
      db.trash = db.trash.filter(function (t) { return t.id !== trashId; });
      write(db);
      return true;
    }

    /* ---------- 状态 / 掌握 / 书签 ---------- */
    /** M5-F02：整理状态与掌握状态互不联动 */
    function setStatus(id, status, note) {
      if (STATUS_IDS.indexOf(status) < 0) throw new Error('非法状态：' + status);
      var db = read();
      var node = db.nodes.filter(function (n) { return n.id === id; })[0];
      if (!node) return null;
      var old = node.status;
      node.status = status;
      if (note !== undefined) node.statusNote = note;
      touch(node);
      recordEvent(db, 'status.change', id, { from: old, to: status });
      write(db);
      return node;
    }
    function setMastery(id, mastery) {
      if (MASTERY_IDS.indexOf(mastery) < 0) throw new Error('非法掌握状态：' + mastery);
      var db = read();
      var node = db.nodes.filter(function (n) { return n.id === id; })[0];
      if (!node) return null;
      node.mastery = mastery;
      touch(node);
      write(db);
      return node;
    }
    /** M5-F04 同模块只保留一个书签 */
    function setBookmark(moduleId, nodeId, memo) {
      var db = read();
      db.nodes.filter(function (n) { return n.moduleId === moduleId; }).forEach(function (n) { n.bookmark = false; });
      var node = db.nodes.filter(function (n) { return n.id === nodeId; })[0];
      if (!node) return null;
      node.bookmark = true;
      node.bookmarkMemo = memo || '';
      var mod = db.modules.filter(function (m) { return m.id === moduleId; })[0];
      if (mod) mod.bookmarkNodeId = nodeId;
      write(db);
      return node;
    }
    function getBookmark(moduleId) {
      var db = read();
      var node = db.nodes.filter(function (n) { return n.moduleId === moduleId && n.bookmark; })[0];
      if (!node) return null;
      return { nodeId: node.id, title: node.title, memo: node.bookmarkMemo || '' };
    }

    /* ---------- 关联（A5 双向镜像） ---------- */
    function createLink(input) {
      var db = read();
      var i = input || {};
      if (!i.from || !i.to) throw new Error('关联两端必填');
      if (!LINK_INDEX[i.type]) throw new Error('关联类型必填');
      if (!String(i.note || '').trim()) throw new Error('关联说明必填');
      if (i.from === i.to) throw new Error('不能关联自己');
      var dup = db.links.some(function (l) {
        return l.type === i.type && ((l.from === i.from && l.to === i.to) || (l.from === i.to && l.to === i.from));
      });
      if (dup) throw new Error('同类关联已存在');
      var link = { id: uid('l'), from: i.from, to: i.to, type: i.type, note: String(i.note).trim(), createdAt: now() };
      db.links.push(link);
      recordEvent(db, 'link.create', i.from, { type: i.type, to: i.to });
      write(db);
      return link;
    }
    function removeLink(id) {
      var db = read();
      var link = db.links.filter(function (l) { return l.id === id; })[0];
      if (!link) return false;
      db.links = db.links.filter(function (l) { return l.id !== id; });
      recordEvent(db, 'link.remove', link.from, { type: link.type, to: link.to });
      write(db);
      return true;
    }
    /** M4-F06 六组视图；反向条目展示为逆类型（上游↔下游） */
    function linksOf(nodeId) {
      var db = read();
      var groups = { up: [], down: [], compare: [], cross: [], case: [], interview: [], conflict: [], cited: [] };
      db.links.forEach(function (l) {
        if (l.from === nodeId) {
          var g = groups[l.type] || (groups[l.type] = []);
          g.push({ linkId: l.id, targetId: l.to, type: l.type, note: l.note, direction: 'out' });
        } else if (l.to === nodeId) {
          var inv = inverseOf(l.type);
          var g2 = groups[inv] || (groups[inv] = []);
          g2.push({ linkId: l.id, targetId: l.from, type: inv, note: l.note, direction: 'in' });
        }
      });
      // M4-F13 被引用：所有指向本节点的关联
      groups.cited = db.links.filter(function (l) { return l.to === nodeId; })
        .map(function (l) { return { linkId: l.id, targetId: l.from, type: l.type, note: l.note }; });
      return groups;
    }
    /** M4-F12 上游依赖成环检测，只提示不阻止 */
    function findUpstreamCycle(from, to) {
      var db = read();
      var edges = db.links.filter(function (l) { return l.type === 'up'; });
      var path = [to];
      var cursor = to;
      for (var guard = 0; guard < 50; guard++) {
        var next = edges.filter(function (l) { return l.from === cursor; })[0];
        if (!next) return null;
        cursor = next.to;
        path.push(cursor);
        if (cursor === from) return path;
      }
      return null;
    }

    /* ---------- 事件流水（M5-F12） ---------- */
    function recordEvent(db, action, objectId, detail) {
      db.events.push({ id: uid('e'), action: action, objectId: objectId, at: now(), page: detail && detail.page || '', detailJson: detail ? JSON.stringify(detail) : '' });
      var cap = (db.config && db.config.eventKeepPerObject) || 200;
      if (action === 'node.open') {
        var mine = db.events.filter(function (e) { return e.action === 'node.open' && e.objectId === objectId; });
        if (mine.length > cap) {
          var drop = mine.slice(0, mine.length - cap).map(function (e) { return e.id; });
          db.events = db.events.filter(function (e) { return drop.indexOf(e.id) < 0; });
        }
      }
    }
    function logOpen(nodeId, page) {
      var db = read();
      recordEvent(db, 'node.open', nodeId, { page: page || '' });
      write(db);
    }
    function listEvents(filter) {
      var f = filter || {};
      var list = read().events;
      if (f.action) list = list.filter(function (e) { return e.action === f.action; });
      if (f.objectId) list = list.filter(function (e) { return e.objectId === f.objectId; });
      return list.sort(function (a, b) { return a.at < b.at ? 1 : -1; });
    }
    /** M5-F10 状态变更流水：从事件表读旧→新 */
    function statusHistory(objectId) {
      return listEvents({ action: 'status.change' }).filter(function (e) {
        return !objectId || e.objectId === objectId;
      }).map(function (e) {
        var d = {};
        try { d = JSON.parse(e.detailJson || '{}'); } catch (err) { d = {}; }
        return { objectId: e.objectId, at: e.at, from: d.from, to: d.to };
      });
    }

    /* ---------- 快照（M5-F06/F07/F09） ---------- */
    function makeSnapshot(db, mod, reason) {
      var nodes = db.nodes.filter(function (n) { return n.moduleId === mod.id; });
      var dist = {};
      STATUS_IDS.forEach(function (s) { dist[s] = 0; });
      nodes.forEach(function (n) { dist[n.status] = (dist[n.status] || 0) + 1; });
      var snap = {
        id: uid('s'), moduleId: mod.id, moduleName: mod.name, reason: reason || 'manual',
        at: now(), bookmark: getBookmarkIn(db, mod.id),
        distribution: dist, total: nodes.length,
        items: nodes.map(function (n) { return { id: n.id, title: n.title, code: n.code, status: n.status }; }),
        memo: '不含正文'
      };
      db.snapshots.push(snap);
      return snap;
    }
    function getBookmarkIn(db, moduleId) {
      var node = db.nodes.filter(function (n) { return n.moduleId === moduleId && n.bookmark; })[0];
      return node ? { nodeId: node.id, title: node.title, memo: node.bookmarkMemo || '' } : null;
    }
    function createSnapshot(moduleId, reason) {
      var db = read();
      var mod = db.modules.filter(function (m) { return m.id === moduleId; })[0];
      if (!mod) return null;
      var snap = makeSnapshot(db, mod, reason);
      write(db);
      return snap;
    }
    function listSnapshots(moduleId) {
      return read().snapshots.filter(function (s) { return !moduleId || s.moduleId === moduleId; })
        .sort(function (a, b) { return a.at < b.at ? 1 : -1; });
    }

    /* ---------- 统计与待确认 ---------- */
    /** M1-F01 卡片 6 项数据；无数据显示 0 而不是空白 */
    function moduleStats(moduleId) {
      var db = read();
      var nodes = db.nodes.filter(function (n) { return n.moduleId === moduleId; });
      var dist = {};
      STATUS_IDS.forEach(function (s) { dist[s] = 0; });
      nodes.forEach(function (n) { dist[n.status] = (dist[n.status] || 0) + 1; });
      var last = nodes.reduce(function (acc, n) { return !acc || n.updatedAt > acc ? n.updatedAt : acc; }, null);
      var bm = getBookmarkIn(db, moduleId);
      return {
        total: nodes.length, organized: dist.done || 0, distribution: dist,
        updatedAt: last || '', bookmark: bm ? bm.title : '', bookmarkMemo: bm ? bm.memo : ''
      };
    }
    /** M1-F09 待确认汇总：节点状态位 + 状态备注 + 收件箱（收件箱 M8 接入前先留空） */
    function pendingList() {
      var db = read();
      return db.nodes.filter(function (n) { return n.status === 'confirm'; })
        .map(function (n) { return { kind: 'node', id: n.id, moduleId: n.moduleId, title: n.title, note: n.statusNote || '' }; });
    }
    function masteryDistribution(moduleId) {
      var nodes = moduleId ? listNodes(moduleId) : read().nodes;
      var out = {};
      MASTERY_IDS.forEach(function (m) { out[m] = 0; });
      nodes.forEach(function (n) { out[n.mastery] = (out[n.mastery] || 0) + 1; });
      return out;
    }

    /* ---------- 导入导出 ---------- */
    function exportJSON() {
      var db = read();
      return JSON.stringify(Object.assign({}, db, { exportedAt: now() }), null, 2);
    }
    function importJSON(text) {
      var parsed;
      try { parsed = typeof text === 'string' ? JSON.parse(text) : text; } catch (e) { throw new Error('不是合法 JSON'); }
      if (!parsed || !Array.isArray(parsed.modules) || !Array.isArray(parsed.nodes)) throw new Error('缺少 modules/nodes，可能不是本工具备份');
      var db = empty();
      ['modules', 'nodes', 'links', 'snapshots', 'events', 'trash'].forEach(function (k) {
        if (Array.isArray(parsed[k])) db[k] = parsed[k];
      });
      write(db);
      return { modules: db.modules.length, nodes: db.nodes.length, links: db.links.length };
    }

    return {
      isEmpty: isEmpty, migrateFromV1: migrateFromV1,
      listModules: listModules, createModule: createModule, updateModule: updateModule,
      reorderModule: reorderModule, removeModule: removeModule,
      listNodes: listNodes, tree: tree, getNode: getNode, createNode: createNode,
      updateNode: updateNode, moveNode: moveNode, removeNode: removeNode, codeConflicts: codeConflicts,
      listTrash: listTrash, restoreTrash: restoreTrash,
      setStatus: setStatus, setMastery: setMastery, setBookmark: setBookmark, getBookmark: getBookmark,
      createLink: createLink, removeLink: removeLink, linksOf: linksOf, findUpstreamCycle: findUpstreamCycle,
      logOpen: logOpen, listEvents: listEvents, statusHistory: statusHistory,
      createSnapshot: createSnapshot, listSnapshots: listSnapshots,
      moduleStats: moduleStats, pendingList: pendingList, masteryDistribution: masteryDistribution,
      exportJSON: exportJSON, importJSON: importJSON
    };
  }

  return {
    KEY: KEY, VERSION: VERSION, STATUS: STATUS, MASTERY: MASTERY, LINK_TYPES: LINK_TYPES,
    TRASH_DAYS: TRASH_DAYS, extractCode: extractCode, stripCode: stripCode,
    normalizeTags: normalizeTags, createCore: createCore
  };
});
