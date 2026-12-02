/*!
 * app.js —— 视图层
 * 只负责状态、渲染与事件；所有数据读写都走 window.KBStore。
 */
(function () {
  'use strict';

  var KB = window.KBStore;
  if (!KB) {
    document.body.innerHTML = '<p style="padding:24px;font-family:sans-serif">数据层加载失败：请确认 assets/js/store.js 存在。</p>';
    return;
  }

  var TYPES = KB.TYPES;
  var TYPE_LABEL = {};
  TYPES.forEach(function (t) { TYPE_LABEL[t.id] = t.label; });

  /* ---------- 存储适配 ---------- */
  function pickStorage() {
    try {
      var probe = '__kb_probe__';
      window.localStorage.setItem(probe, '1');
      window.localStorage.removeItem(probe);
      return window.localStorage;
    } catch (e) {
      var mem = new Map();
      return {
        getItem: function (k) { return mem.has(k) ? mem.get(k) : null; },
        setItem: function (k, v) { mem.set(k, String(v)); },
        removeItem: function (k) { mem.delete(k); }
      };
    }
  }

  var store = KB.createStore(pickStorage());
  var state = { query: '', type: 'all', editingId: null };

  /* ---------- 工具 ---------- */
  function $(id) { return document.getElementById(id); }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function formatDate(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var now = new Date();
    var hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
    var sameDay = function (a, b) { return a.toDateString() === b.toDateString(); };
    if (sameDay(d, now)) return '今天 ' + hm;
    if (sameDay(d, new Date(now.getTime() - 86400000))) return '昨天 ' + hm;
    if (d.getFullYear() === now.getFullYear()) return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + hm;
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  var toastTimer = null;
  function toast(message, kind) {
    var el = $('toast');
    el.textContent = message;
    el.className = 'toast' + (kind === 'error' ? ' error' : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2400);
  }

  /* ---------- 视图切换 ---------- */
  function showView(name) {
    $('view-list').hidden = name !== 'list';
    $('view-editor').hidden = name !== 'editor';
    if (name === 'list') $('search').focus({ preventScroll: true });
  }

  /* ---------- 渲染 ---------- */
  function renderNav() {
    var counts = store.counts();
    var items = [{ id: 'all', label: '全部条目', count: counts.total }];
    TYPES.forEach(function (t) {
      items.push({ id: t.id, label: t.label, count: counts.byType[t.id] || 0 });
    });

    $('type-nav').innerHTML = items.map(function (item) {
      return '<button type="button" class="nav-item' + (state.type === item.id ? ' active' : '') +
        '" data-type="' + item.id + '"><span>' + escapeHtml(item.label) + '</span><em>' + item.count + '</em></button>';
    }).join('');
  }

  function cardHtml(note) {
    var flat = note.content.replace(/\s+/g, ' ').trim();
    var excerpt = flat.slice(0, 110);
    var tagHtml = note.tags.length
      ? '<span class="tags">' + note.tags.map(function (t) {
        return '<span class="tag">' + escapeHtml(t) + '</span>';
      }).join('') + '</span>'
      : '';

    return '<article class="card" role="button" tabindex="0" data-id="' + escapeHtml(note.id) + '">' +
      '<div class="card-head"><h3>' + escapeHtml(note.title) + '</h3>' +
      '<span class="badge badge-' + note.type + '">' + escapeHtml(TYPE_LABEL[note.type]) + '</span></div>' +
      (excerpt ? '<p class="card-excerpt">' + escapeHtml(excerpt) + (flat.length > 110 ? '…' : '') + '</p>' : '') +
      '<div class="card-foot"><span class="muted">' + formatDate(note.updatedAt) + '</span>' + tagHtml + '</div>' +
      '</article>';
  }

  function renderList() {
    var notes = store.listNotes({ type: state.type, query: state.query });
    var total = store.counts().total;

    $('list-title').textContent = state.type === 'all' ? '全部条目' : TYPE_LABEL[state.type];
    $('list-count').textContent = notes.length + ' 条';
    $('list').innerHTML = notes.map(cardHtml).join('');
    $('empty').hidden = notes.length > 0;

    if (!notes.length) {
      var filtered = total > 0;
      $('empty-title').textContent = filtered ? '没有匹配的条目' : '还没有任何记录';
      $('empty-desc').textContent = filtered
        ? '换个关键词，或者切回「全部条目」看看。'
        : '点右上角「新建」，写下第一条复盘或笔记。';
      var cta = $('empty-cta');
      cta.textContent = filtered ? '清空筛选' : '新建第一条';
      cta.dataset.action = filtered ? 'reset' : 'new';
    }
  }

  function render() {
    renderNav();
    renderList();
  }

  /* ---------- 编辑器 ---------- */
  function openEditor(id) {
    var note = id ? store.getNote(id) : null;
    if (id && !note) {
      toast('条目不存在，可能已被删除', 'error');
      return;
    }
    state.editingId = note ? note.id : null;

    $('editor-title').textContent = note ? '编辑条目' : '新建条目';
    $('f-title').value = note ? note.title : '';
    $('f-content').value = note ? note.content : '';
    $('f-tags').value = note ? note.tags.join(' ') : '';
    $('f-type').value = note ? note.type : 'work';
    $('btn-delete').hidden = !note;
    $('editor-hint').textContent = note
      ? '创建于 ' + formatDate(note.createdAt) + ' · 最后更新 ' + formatDate(note.updatedAt)
      : '保存后写入本地存储，不会上传到任何服务器。';

    showView('editor');
    $('f-title').focus();
  }

  function saveNote() {
    var title = $('f-title').value.trim();
    var content = $('f-content').value;

    if (!title && !content.trim()) {
      toast('标题和正文不能同时为空', 'error');
      $('f-title').focus();
      return;
    }

    var payload = {
      title: title,
      content: content,
      type: $('f-type').value,
      tags: $('f-tags').value
    };

    try {
      if (state.editingId) {
        store.updateNote(state.editingId, payload);
      } else {
        store.createNote(payload);
      }
    } catch (err) {
      toast(err.message || '保存失败', 'error');
      return;
    }

    state.editingId = null;
    toast('已保存');
    showView('list');
    render();
  }

  function deleteNote() {
    if (!state.editingId) return;
    var note = store.getNote(state.editingId);
    if (!note) return;
    if (!window.confirm('确认删除「' + note.title + '」？此操作不可恢复。')) return;
    store.deleteNote(state.editingId);
    state.editingId = null;
    toast('已删除');
    showView('list');
    render();
  }

  /* ---------- 导入 / 导出 ---------- */
  function exportData() {
    var text = store.exportData();
    var d = new Date();
    var name = 'kb-backup-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) +
      '-' + pad(d.getHours()) + pad(d.getMinutes()) + '.json';

    try {
      var blob = new Blob([text], { type: 'application/json;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      toast('已导出 ' + name);
    } catch (err) {
      toast('导出失败：' + (err.message || '浏览器不支持'), 'error');
    }
  }

  function importFile(file) {
    if (!file) return;
    var reader = new FileReader();

    reader.onload = function () {
      var text = String(reader.result || '');
      try {
        var parsed = JSON.parse(text);
        var list = Array.isArray(parsed) ? parsed : (parsed && parsed.notes);
        if (!Array.isArray(list)) throw new Error('文件里没有 notes 数组，可能不是本工具导出的备份');
        if (!list.length) {
          toast('文件里没有条目', 'error');
          return;
        }
        var ok = window.confirm(
          '准备导入 ' + list.length + ' 条记录。\n' +
          '同一 ID 会保留时间较新的一条，现有数据不会被清空。\n\n继续导入？'
        );
        if (!ok) {
          toast('已取消导入');
          return;
        }
        var r = store.importData(text);
        toast('导入完成：新增 ' + r.added + '，更新 ' + r.updated + '，跳过 ' + r.skipped);
        render();
      } catch (err) {
        toast('导入失败：' + (err.message || '未知错误'), 'error');
      }
    };

    reader.onerror = function () { toast('文件读取失败', 'error'); };
    reader.readAsText(file, 'utf-8');
  }

  /* ---------- 事件绑定 ---------- */
  function bind() {
    $('type-nav').addEventListener('click', function (e) {
      var btn = e.target.closest('.nav-item');
      if (!btn) return;
      state.type = btn.dataset.type;
      render();
    });

    $('search').addEventListener('input', function (e) {
      state.query = e.target.value;
      renderList();
    });

    $('list').addEventListener('click', function (e) {
      var card = e.target.closest('.card');
      if (card) openEditor(card.dataset.id);
    });

    $('list').addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var card = e.target.closest('.card');
      if (!card) return;
      e.preventDefault();
      openEditor(card.dataset.id);
    });

    $('btn-new').addEventListener('click', function () { openEditor(null); });
    $('btn-back').addEventListener('click', function () {
      state.editingId = null;
      showView('list');
      render();
    });
    $('btn-save').addEventListener('click', saveNote);
    $('btn-delete').addEventListener('click', deleteNote);
    $('btn-export').addEventListener('click', exportData);
    $('btn-import').addEventListener('click', function () { $('file-input').click(); });

    $('file-input').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      importFile(file);
      e.target.value = '';
    });

    $('empty-cta').addEventListener('click', function (e) {
      if (e.target.dataset.action === 'reset') {
        state.query = '';
        state.type = 'all';
        $('search').value = '';
        render();
        return;
      }
      openEditor(null);
    });

    $('editor-form').addEventListener('submit', function (e) {
      e.preventDefault();
      saveNote();
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !$('view-editor').hidden) {
        state.editingId = null;
        showView('list');
        render();
      }
    });
  }

  /* ---------- 启动 ---------- */
  function init() {
    $('f-type').innerHTML = TYPES.map(function (t) {
      return '<option value="' + t.id + '">' + escapeHtml(t.label) + '</option>';
    }).join('');

    bind();
    showView('list');
    render();
  }

  init();
})();
