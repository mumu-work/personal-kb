/*!
 * home.js —— M1 首页（知识总览与导航台）
 * 只负责这一屏：模块卡片、新建/改名/删除、拖拽排序、待确认汇总、导入备份。
 */
(function () {
  'use strict';

  var Core = window.KBCore;
  if (!Core) {
    document.body.innerHTML = '<p style="padding:24px">数据层加载失败：缺 assets/js/core.js</p>';
    return;
  }

  function pickStorage() {
    try {
      localStorage.setItem('__kb_probe__', '1');
      localStorage.removeItem('__kb_probe__');
      return localStorage;
    } catch (e) {
      var mem = new Map();
      return {
        getItem: function (k) { return mem.has(k) ? mem.get(k) : null; },
        setItem: function (k, v) { mem.set(k, String(v)); },
        removeItem: function (k) { mem.delete(k); }
      };
    }
  }

  var store = Core.createCore(pickStorage());
  store.migrateFromV1();

  var $ = function (id) { return document.getElementById(id); };
  var editingId = null;   // null = 新建，否则为改名
  var dragId = null;

  /* ---------------- 工具 ---------------- */
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function fromNow(iso) {
    if (!iso) return '还没有内容';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var diff = Date.now() - d.getTime();
    var min = Math.floor(diff / 60000);
    if (min < 1) return '刚刚更新';
    if (min < 60) return min + ' 分钟前更新';
    var hour = Math.floor(min / 60);
    if (hour < 24) return hour + ' 小时前更新';
    var day = Math.floor(hour / 24);
    if (day < 7) return day + ' 天前更新';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' 更新';
  }

  var toastTimer = null;
  function toast(msg, kind) {
    var el = $('toast');
    el.textContent = msg;
    el.className = 'toast' + (kind === 'error' ? ' error' : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2400);
  }

  /* ---------------- 渲染 ---------------- */
  function cardHtml(mod) {
    var st = store.moduleStats(mod.id);
    var total = st.total;
    var pct = total ? Math.round(st.organized / total * 100) : 0;
    var dist = st.distribution;

    var bar = ['raw', 'doing', 'done', 'todo', 'confirm'].map(function (k) {
      if (!dist[k]) return '';
      return '<span class="d-' + k + '" style="width:' + (dist[k] / total * 100) + '%"></span>';
    }).join('');

    var bookmark = st.bookmark
      ? '<div class="bookmark"><span class="tag">当前</span><span class="path">' + esc(st.bookmark) + '</span>' +
        (st.bookmarkMemo ? '<span class="memo">' + esc(st.bookmarkMemo) + '</span>' : '') + '</div>'
      : '<div class="bookmark empty-slot"><span class="tag">当前</span><span class="path">还没有设置当前位置</span></div>';

    return '<article class="card" data-id="' + mod.id + '" draggable="true" tabindex="0" role="button">' +
      '<div class="card-top">' +
        '<span class="seal">' + esc(mod.name.slice(0, 1)) + '</span>' +
        '<h3>' + esc(mod.name) + '</h3>' +
        '<div class="card-tools">' +
          '<button class="icon-btn" data-act="rename" title="改名">改</button>' +
          '<button class="icon-btn danger" data-act="del" title="删除">删</button>' +
        '</div>' +
      '</div>' +
      '<p class="card-intro' + (mod.intro ? '' : ' muted') + '">' + esc(mod.intro || '还没有写简介') + '</p>' +
      '<div class="metric">' +
        '<span class="num">' + total + '</span><span class="unit">个节点</span>' +
        '<span class="ratio">已整理 ' + st.organized + ' / ' + total + (total ? ' · ' + pct + '%' : '') + '</span>' +
      '</div>' +
      '<div class="dist" title="未整理 / 整理中 / 已整理 / 待补充 / 待确认">' + bar + '</div>' +
      bookmark +
      '<div class="card-foot">' + fromNow(st.updatedAt) + '</div>' +
    '</article>';
  }

  function render() {
    var mods = store.listModules();
    var totalNodes = mods.reduce(function (sum, m) { return sum + store.moduleStats(m.id).total; }, 0);

    $('summary').textContent = mods.length + ' 个模块 · ' + totalNodes + ' 个节点';
    var tiles = mods.map(cardHtml).join('') +
      '<button class="card new-tile" type="button" id="tile-new">' +
        '<span class="plus">+</span><span>新建模块</span>' +
      '</button>';
    $('grid').innerHTML = mods.length ? tiles : '';
    $('empty').hidden = mods.length > 0;

    var pending = store.pendingList();
    $('pending-n').textContent = pending.length;
    $('btn-pending').hidden = pending.length === 0;
  }

  /* ---------------- 新建 / 改名 ---------------- */
  function openDialog(mod) {
    editingId = mod ? mod.id : null;
    $('dlg-title').textContent = mod ? '修改模块' : '新建模块';
    $('dlg-submit').textContent = mod ? '保存' : '创建';
    $('f-name').value = mod ? mod.name : '';
    $('f-intro').value = mod ? mod.intro : '';
    $('f-note').value = mod ? mod.note : '';
    $('form-error').hidden = true;
    $('dlg-module').showModal();
    setTimeout(function () { $('f-name').focus(); }, 30);
  }

  function submitDialog(e) {
    e.preventDefault();
    var name = $('f-name').value.trim();
    var payload = { name: name, intro: $('f-intro').value.trim(), note: $('f-note').value.trim() };
    try {
      if (editingId) {
        store.updateModule(editingId, payload);
        toast('已保存');
      } else {
        store.createModule(payload);
        toast('模块已创建');
      }
      $('dlg-module').close();
      render();
    } catch (err) {
      var box = $('form-error');
      box.textContent = err.message;
      box.hidden = false;
      $('f-name').focus();
    }
  }

  /* ---------------- 删除（M1-F07：先报影响面，再存快照） ---------------- */
  function removeModule(id) {
    var mod = store.listModules().filter(function (m) { return m.id === id; })[0];
    if (!mod) return;
    var st = store.moduleStats(id);
    var ok = window.confirm(
      '删除模块「' + mod.name + '」？\n\n' +
      '受影响节点：' + st.total + ' 个\n' +
      '删除前会自动存一份进度快照（不含正文，仅用于回看）\n' +
      '模块会进回收站，30 天内可恢复。'
    );
    if (!ok) return;
    store.removeModule(id);
    toast('已删除，可在回收站恢复');
    render();
  }

  /* ---------------- 拖拽排序（M1-F05） ---------------- */
  function bindDrag() {
    var grid = $('grid');
    grid.addEventListener('dragstart', function (e) {
      var card = e.target.closest('.card');
      if (!card) return;
      dragId = card.dataset.id;
      card.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
    });
    grid.addEventListener('dragend', function (e) {
      var card = e.target.closest('.card');
      if (card) card.classList.remove('dragging');
      dragId = null;
    });
    grid.addEventListener('dragover', function (e) {
      if (!dragId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    });
    grid.addEventListener('drop', function (e) {
      e.preventDefault();
      var target = e.target.closest('.card');
      if (!target || !dragId || target.dataset.id === dragId) return;
      var ids = Array.prototype.map.call(grid.querySelectorAll('.card'), function (c) { return c.dataset.id; });
      var to = ids.indexOf(target.dataset.id);
      store.reorderModule(dragId, to);
      dragId = null;
      render();
    });
  }

  /* ---------------- 导入备份 ---------------- */
  function importFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var r = store.importJSON(String(reader.result || ''));
        toast('导入完成：' + r.modules + ' 个模块 / ' + r.nodes + ' 个节点');
        render();
      } catch (err) {
        toast('导入失败：' + err.message, 'error');
      }
    };
    reader.onerror = function () { toast('文件读取失败', 'error'); };
    reader.readAsText(file, 'utf-8');
  }

  /* ---------------- 事件 ---------------- */
  function bind() {
    $('btn-new').addEventListener('click', function () { openDialog(null); });
    $('empty-new').addEventListener('click', function () { openDialog(null); });
    $('empty-import').addEventListener('click', function () { $('file-input').click(); });
    $('btn-import').addEventListener('click', function () { $('file-input').click(); });
    $('file-input').addEventListener('change', function (e) {
      importFile(e.target.files && e.target.files[0]);
      e.target.value = '';
    });

    $('form-module').addEventListener('submit', submitDialog);
    $('dlg-cancel').addEventListener('click', function (e) {
      e.preventDefault();
      $('dlg-module').close();
    });

    $('grid').addEventListener('click', function (e) {
      var btn = e.target.closest('.icon-btn');
      var card = e.target.closest('.card');
      if (!card) return;
      var id = card.dataset.id;
      if (btn) {
        e.stopPropagation();
        if (btn.dataset.act === 'rename') {
          openDialog(store.listModules().filter(function (m) { return m.id === id; })[0]);
        } else if (btn.dataset.act === 'del') {
          removeModule(id);
        }
        return;
      }
      toast('模块页（目录树）在 M2 实现，下一步接上');
    });

    $('grid').addEventListener('click', function (e) {
      if (e.target.closest('#tile-new')) openDialog(null);
    });

    $('grid').addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      var card = e.target.closest('.card');
      if (!card) return;
      toast('模块页（目录树）在 M2 实现，下一步接上');
    });

    bindDrag();
  }

  bind();
  render();
})();
