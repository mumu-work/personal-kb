/*!
 * store.js —— 数据层
 * 纯逻辑，不操作 DOM。浏览器挂到 window.KBStore，Node 通过 module.exports 引入。
 */
(function (root, factory) {
  var api = factory();
  if (typeof root !== 'undefined' && root) root.KBStore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var KEY = 'kb.data.v1';
  var SCHEMA_VERSION = 1;

  var TYPES = [
    { id: 'work', label: '工作' },
    { id: 'study', label: '学习' },
    { id: 'interview', label: '面试复盘' },
    { id: 'growth', label: '成长' }
  ];
  var TYPE_IDS = TYPES.map(function (t) { return t.id; });

  function nowISO() {
    return new Date().toISOString();
  }

  function uid() {
    return 'n_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function emptyData() {
    return { version: SCHEMA_VERSION, notes: [] };
  }

  /** 支持数组或 "a, b、c d" 形式 */
  function normalizeTags(input) {
    var raw = [];
    if (Array.isArray(input)) {
      raw = input;
    } else if (typeof input === 'string') {
      raw = input.split(/[,，、\s]+/);
    }
    var seen = {};
    return raw
      .map(function (t) { return String(t).trim(); })
      .filter(function (t) {
        if (!t) return false;
        var k = t.toLowerCase();
        if (seen[k]) return false;
        seen[k] = true;
        return true;
      });
  }

  function normalizeNote(raw) {
    var src = raw && typeof raw === 'object' ? raw : {};
    var createdAt = typeof src.createdAt === 'string' && src.createdAt ? src.createdAt : nowISO();
    var updatedAt = typeof src.updatedAt === 'string' && src.updatedAt ? src.updatedAt : createdAt;
    var title = typeof src.title === 'string' ? src.title.trim() : '';
    return {
      id: typeof src.id === 'string' && src.id ? src.id : uid(),
      title: title || '未命名条目',
      content: typeof src.content === 'string' ? src.content : '',
      type: TYPE_IDS.indexOf(src.type) >= 0 ? src.type : 'work',
      tags: normalizeTags(src.tags),
      createdAt: createdAt,
      updatedAt: updatedAt
    };
  }

  function matchNote(note, lowerQuery) {
    if (note.title.toLowerCase().indexOf(lowerQuery) >= 0) return true;
    if (note.content.toLowerCase().indexOf(lowerQuery) >= 0) return true;
    for (var i = 0; i < note.tags.length; i++) {
      if (note.tags[i].toLowerCase().indexOf(lowerQuery) >= 0) return true;
    }
    return false;
  }

  function sortNotes(list) {
    return list.slice().sort(function (a, b) {
      if (a.updatedAt === b.updatedAt) return a.id < b.id ? -1 : 1;
      return a.updatedAt < b.updatedAt ? 1 : -1;
    });
  }

  function createStore(storage) {
    if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function') {
      throw new Error('createStore 需要提供 getItem/setItem 的 storage');
    }

    function read() {
      var raw = null;
      try {
        raw = storage.getItem(KEY);
      } catch (e) {
        return emptyData();
      }
      if (!raw) return emptyData();
      try {
        var parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.notes)) return emptyData();
        return {
          version: SCHEMA_VERSION,
          notes: parsed.notes.map(normalizeNote)
        };
      } catch (e) {
        // 存储被污染时不让应用崩溃，按空库处理（数据仍在原地，未被覆盖）
        return emptyData();
      }
    }

    function write(data) {
      var payload = { version: SCHEMA_VERSION, notes: data.notes };
      try {
        storage.setItem(KEY, JSON.stringify(payload));
      } catch (e) {
        throw new Error('写入本地存储失败（可能空间已满）');
      }
      return payload;
    }

    function listNotes(options) {
      var opt = options || {};
      var list = read().notes;
      if (opt.type && opt.type !== 'all') {
        list = list.filter(function (n) { return n.type === opt.type; });
      }
      if (opt.tag) {
        list = list.filter(function (n) { return n.tags.indexOf(opt.tag) >= 0; });
      }
      var q = (opt.query || '').trim().toLowerCase();
      if (q) {
        list = list.filter(function (n) { return matchNote(n, q); });
      }
      return sortNotes(list);
    }

    function getNote(id) {
      var list = read().notes;
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === id) return list[i];
      }
      return null;
    }

    function createNote(input) {
      var src = input || {};
      var note = normalizeNote({
        title: src.title,
        content: src.content,
        type: src.type,
        tags: src.tags,
        createdAt: nowISO(),
        updatedAt: nowISO()
      });
      var data = read();
      data.notes.push(note);
      write(data);
      return note;
    }

    function updateNote(id, patch) {
      var data = read();
      var p = patch || {};
      for (var i = 0; i < data.notes.length; i++) {
        if (data.notes[i].id !== id) continue;
        var current = data.notes[i];
        var next = normalizeNote({
          id: current.id,
          title: typeof p.title === 'string' ? p.title : current.title,
          content: typeof p.content === 'string' ? p.content : current.content,
          type: typeof p.type === 'string' ? p.type : current.type,
          tags: p.tags === undefined ? current.tags : p.tags,
          createdAt: current.createdAt,
          updatedAt: nowISO()
        });
        data.notes[i] = next;
        write(data);
        return next;
      }
      return null;
    }

    function deleteNote(id) {
      var data = read();
      var before = data.notes.length;
      data.notes = data.notes.filter(function (n) { return n.id !== id; });
      if (data.notes.length === before) return false;
      write(data);
      return true;
    }

    function counts() {
      var byType = {};
      TYPES.forEach(function (t) { byType[t.id] = 0; });
      var notes = read().notes;
      notes.forEach(function (n) {
        byType[n.type] = (byType[n.type] || 0) + 1;
      });
      return { total: notes.length, byType: byType };
    }

    function topTags(limit) {
      var counter = {};
      read().notes.forEach(function (n) {
        n.tags.forEach(function (t) {
          counter[t] = (counter[t] || 0) + 1;
        });
      });
      return Object.keys(counter)
        .map(function (t) { return { tag: t, count: counter[t] }; })
        .sort(function (a, b) { return b.count - a.count || (a.tag < b.tag ? -1 : 1); })
        .slice(0, limit || 10);
    }

    function exportData() {
      var data = read();
      return JSON.stringify({
        version: SCHEMA_VERSION,
        exportedAt: nowISO(),
        notes: sortNotes(data.notes)
      }, null, 2);
    }

    /**
     * 导入：默认按 id 合并，同一 id 保留 updatedAt 较新的一条。
     * 解析失败直接抛错，绝不清空本地数据。
     */
    function importData(input, options) {
      var opt = options || {};
      var parsed = input;
      if (typeof input === 'string') {
        try {
          parsed = JSON.parse(input);
        } catch (e) {
          throw new Error('不是合法的 JSON 文件');
        }
      }
      var incoming = Array.isArray(parsed) ? parsed : (parsed && parsed.notes);
      if (!Array.isArray(incoming)) {
        throw new Error('文件里没有 notes 数组，可能不是本工具导出的备份');
      }

      var data = read();
      var result = { added: 0, updated: 0, skipped: 0, total: 0 };

      if (opt.mode === 'replace') {
        data.notes = incoming.map(normalizeNote);
        result.added = data.notes.length;
        result.total = data.notes.length;
        write(data);
        return result;
      }

      var index = {};
      data.notes.forEach(function (n) { index[n.id] = n; });

      incoming.forEach(function (raw) {
        var note = normalizeNote(raw);
        var existing = index[note.id];
        if (!existing) {
          data.notes.push(note);
          index[note.id] = note;
          result.added++;
          return;
        }
        if (note.updatedAt > existing.updatedAt) {
          var pos = data.notes.indexOf(existing);
          data.notes[pos] = note;
          index[note.id] = note;
          result.updated++;
        } else {
          result.skipped++;
        }
      });

      result.total = data.notes.length;
      write(data);
      return result;
    }

    return {
      listNotes: listNotes,
      getNote: getNote,
      createNote: createNote,
      updateNote: updateNote,
      deleteNote: deleteNote,
      counts: counts,
      topTags: topTags,
      exportData: exportData,
      importData: importData
    };
  }

  return {
    KEY: KEY,
    SCHEMA_VERSION: SCHEMA_VERSION,
    TYPES: TYPES,
    createStore: createStore,
    normalizeTags: normalizeTags,
    normalizeNote: normalizeNote
  };
});
