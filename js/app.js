/* 个人知识与复盘库 · 页面脚本（纯静态，数据全部来自 Supabase） */
(function (root) {
  'use strict';

  var view, toastEl, unlockedBlocks = {}, revealedMaterials = {}, revealedBlocks = {};
  var pendingCache = [], tagFilter = null;

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function toast(msg, kind) {
    toastEl.textContent = msg;
    toastEl.className = 'toast show ' + (kind || 'ok');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { toastEl.className = 'toast'; }, 3600);
  }

  function fail(e) {
    console.error(e);
    toast('操作失败：' + (e && e.message ? e.message : e), 'err');
  }

  function go(hash) { location.hash = hash; }

  function route() {
    var h = location.hash.replace(/^#\/?/, '');
    var parts = h.split('/');
    if (parts[0] === 'module') return renderModule(parts[1]);
    if (parts[0] === 'node') return renderNode(parts[1]);
    if (parts[0] === 'import') return renderImport();
    if (parts[0] === 'search') return renderSearch();
    if (parts[0] === 'versions') return renderVersions();
    if (parts[0] === 'materials') return renderMaterials();
    if (parts[0] === 'pending') return renderPending();
    if (parts[0] === 'trash') return renderTrash();
    if (parts[0] === 'export') return renderExport();
    return renderHome();
  }

  /* ================= 登录 / 配置 ================= */
  function showSetup() {
    document.getElementById('setup').classList.remove('hidden');
    document.getElementById('login').classList.add('hidden');
    document.getElementById('app').classList.add('hidden');
  }

  function showLogin() {
    document.getElementById('setup').classList.add('hidden');
    document.getElementById('login').classList.remove('hidden');
    document.getElementById('app').classList.add('hidden');
    var who = document.getElementById('login-who');
    who.textContent = SB.cfg.url ? ('数据源：' + SB.cfg.url) : '';
  }

  function showApp() {
    document.getElementById('setup').classList.add('hidden');
    document.getElementById('login').classList.add('hidden');
    document.getElementById('app').classList.remove('hidden');
    route();
  }

  /* ================= 首页 ================= */
  async function renderHome() {
    var st = await API.stats();
    var mods = await API.modules();
    var ver = '';
    try { ver = await API.schemaVersion(); } catch (e) { ver = ''; }
    var active = mods.filter(function (m) { return !m.archived_at; });
    var archived = mods.filter(function (m) { return m.archived_at; });
    var mastery = st.mastery || {};
    var masterySum = ['未学', '在学', '能讲清'].reduce(function (a, k) { return a + (mastery[k] || 0); }, 0);

    var html = '';
    html += '<section class="panel"><h2>总览</h2><div class="kpis">' +
      kpi('模块', st.modules + (st.archivedModules ? '（归档 ' + st.archivedModules + '）' : '')) +
      kpi('节点', st.nodes) + kpi('区块', st.blocks) + kpi('关联', st.relations) +
      kpi('待确认', st.pendingItems) + kpi('待连接', st.pendingLinks) +
      kpi('版本占用', API.fmtBytes(st.storageBytes) + ' / ' + st.versions + ' 份') +
      kpi('最近备份', st.lastBackupAt ? new Date(st.lastBackupAt).toLocaleString('zh-CN') + ' · ' + API.fmtBytes(st.lastBackupBytes) : '尚未备份') +
      '</div>';
    html += '<div class="row"><span class="badge">掌握状态合计 ' + masterySum + ' = 节点总数 ' + st.nodes + '</span>' +
      '<span class="badge">未学 ' + (mastery['未学'] || 0) + '</span>' +
      '<span class="badge">在学 ' + (mastery['在学'] || 0) + '</span>' +
      '<span class="badge">能讲清 ' + (mastery['能讲清'] || 0) + '</span>' +
      '<button class="btn small" data-act="backup">立即备份</button>' +
      '<button class="btn small" data-act="milestone">存里程碑</button>' +
      '</div>' +
      (ver && ver !== '3.2'
        ? '<div class="row"><span class="badge danger">库结构版本 ' + esc(ver) +
          '：请先执行 supabase/migration_v3.2.sql，否则区块正文与导出都读不到</span></div>'
        : '') +
      '</section>';

    html += '<section class="panel"><h2>模块</h2>' +
      '<div class="row"><input id="new-module-name" placeholder="新模块名称" />' +
      '<button class="btn" data-act="create-module">新建模块</button>' +
      '<button class="btn ghost" data-act="goto-import">导入模板</button></div>' +
      '<div class="cards">' + active.map(function (m) {
        return '<div class="card" data-id="' + m.module_id + '">' +
          '<div class="card-head"><a href="#/module/' + m.module_id + '">' + esc(m.name) + '</a>' +
          '<span class="badge">' + (m.node_count || 0) + ' 节点 / 已整理 ' + (m.done_count || 0) + '</span></div>' +
          '<div class="muted">' + esc(m.intro || '（无简介）') + '</div>' +
          '<div class="muted small">最近更新：' + (m.last_updated ? new Date(m.last_updated).toLocaleString('zh-CN') : '—') + '</div>' +
          '<div class="row">' +
          '<button class="btn small" data-act="rename-module" data-id="' + m.module_id + '" data-name="' + esc(m.name) + '">改信息</button>' +
          '<button class="btn small" data-act="move-up" data-id="' + m.module_id + '">上移</button>' +
          '<button class="btn small" data-act="move-down" data-id="' + m.module_id + '">下移</button>' +
          '<button class="btn small" data-act="archive-module" data-id="' + m.module_id + '">归档</button>' +
          '<button class="btn small danger" data-act="delete-module" data-id="' + m.module_id + '" data-name="' + esc(m.name) + '">删除</button>' +
          '</div></div>';
      }).join('') + '</div>';
    if (archived.length) {
      html += '<details class="archived"><summary>已归档（' + archived.length + '）</summary><ul>' +
        archived.map(function (m) {
          return '<li><a href="#/module/' + m.module_id + '">' + esc(m.name) + '</a> ' +
            '<button class="btn small" data-act="unarchive-module" data-id="' + m.module_id + '">取消归档</button></li>';
        }).join('') + '</ul></details>';
    }
    html += '</section>';
    view.innerHTML = html;
  }

  function kpi(label, value) {
    return '<div class="kpi"><div class="kpi-label">' + label + '</div><div class="kpi-value">' + esc(value) + '</div></div>';
  }

  /* ================= 模块页 ================= */
  async function renderModule(id) {
    var mods = await API.modules();
    var mod = mods.filter(function (m) { return m.module_id === id; })[0];
    if (!mod) { view.innerHTML = '<p class="panel">模块不存在。</p>'; return; }
    var nodes = await API.nodes(id);
    var tagged = tagFilter ? filterByTag(nodes, tagFilter) : nodes;
    var tree = buildTree(tagged);
    var tagOptions = [];
    nodes.forEach(function (n) {
      (n.tags || []).forEach(function (t) { if (tagOptions.indexOf(t) < 0) tagOptions.push(t); });
    });
    tagOptions.sort();

    var html = '<section class="panel"><div class="row"><a href="#/">← 返回总览</a>' +
      '<span class="badge">' + (mod.node_count || 0) + ' 节点</span>' +
      '<button class="btn small" data-act="archive-module" data-id="' + id + '">' + (mod.archived_at ? '取消归档' : '归档') + '</button>' +
      '</div><h2>' + esc(mod.name) + '</h2><div class="muted">' + esc(mod.intro || '') + '</div>' +
      '<div class="row">标签筛选 <select id="filter-tag"><option value="">全部标签</option>' +
      tagOptions.map(function (t) {
        return '<option ' + (tagFilter === t ? 'selected' : '') + '>' + esc(t) + '</option>';
      }).join('') + '</select>' +
      '<button class="btn small" data-act="filter-tags" data-module="' + id + '">筛选</button>' +
      '<button class="btn small ghost" data-act="clear-tags" data-module="' + id + '">清除</button>' +
      (tagFilter ? '<span class="badge">标签「' + esc(tagFilter) + '」命中 ' + tagged.length + ' / ' + nodes.length + ' 个节点</span>' : '') +
      '</div>' +
      '<div class="row"><input id="node-number" placeholder="编号（如 2.1，可空）" />' +
      '<input id="node-title" placeholder="节点标题" />' +
      '<select id="node-parent"><option value="">（顶层）</option>' +
      nodes.map(function (n) { return '<option value="' + n.id + '">' + esc((n.number || '') + ' ' + n.title) + '</option>'; }).join('') +
      '</select><button class="btn" data-act="create-node" data-module="' + id + '">新建节点</button></div>' +
      '<ul class="tree">' + renderTree(tree, 0) + '</ul></section>';
    view.innerHTML = html;
    window.__moduleNodes = nodes;
  }

  function buildTree(nodes) {
    var byParent = {};
    nodes.forEach(function (n) {
      var k = n.parent_id || '__root';
      (byParent[k] = byParent[k] || []).push(n);
    });
    return byParent;
  }

  /* 标签筛选：命中节点连同它的祖先一起保留，树才不会断链 */
  function filterByTag(nodes, tag) {
    var byParent = buildTree(nodes);
    var keep = {};
    function mark(n) {
      var hit = (n.tags || []).indexOf(tag) >= 0;
      var kidHit = false;
      (byParent[n.id] || []).forEach(function (k) { if (mark(k)) kidHit = true; });
      if (hit || kidHit) keep[n.id] = true;
      return hit || kidHit;
    }
    (byParent['__root'] || []).forEach(mark);
    return nodes.filter(function (n) { return keep[n.id]; });
  }

  function renderTree(byParent, depth, parentKey) {
    var list = byParent[parentKey || '__root'] || [];
    return list.map(function (n) {
      return '<li><a href="#/node/' + n.id + '">' + esc((n.number ? n.number + ' ' : '') + n.title) + '</a>' +
        ' <span class="tag st-' + esc(n.status) + '">' + esc(n.status) + '</span>' +
        ' <span class="tag">' + esc(n.mastery) + '</span>' +
        ((n.tags && n.tags.length) ? ' <span class="tag tg">' + esc(n.tags.join(' · ')) + '</span>' : '') +
        renderTree(byParent, depth + 1, n.id) + '</li>';
    }).join('');
  }

  /* ================= 节点页 ================= */
  async function renderNode(id) {
    var node = await API.node(id);
    if (!node) { view.innerHTML = '<p class="panel">节点不存在。</p>'; return; }
    var blocks = await API.blocks(id);
    var rel = await API.relationsFor(id);
    var pending = await API.pendingList();
    var links = await API.pendingLinks();
    var all = await API.allNodes();

    var html = '<section class="panel"><div class="row"><a href="#/module/' + node.module_id + '">← ' + esc(node.module.name) + '</a>' +
      '<span class="badge">' + esc(node.number || '无编号') + '</span></div>' +
      '<h2>' + esc(node.title) + '</h2>' +
      '<div class="row">整理状态 <select data-act="set-status" data-id="' + id + '">' +
      ['未整理', '整理中', '已整理', '待补充', '待确认'].map(function (s) {
        return '<option ' + (node.status === s ? 'selected' : '') + '>' + s + '</option>';
      }).join('') + '</select> 掌握状态 <select data-act="set-mastery" data-id="' + id + '">' +
      ['未学', '在学', '能讲清'].map(function (s) {
        return '<option ' + (node.mastery === s ? 'selected' : '') + '>' + s + '</option>';
      }).join('') + '</select></div>' +
      '<div class="row">标签 <input id="node-tags" placeholder="用 ｜ 或逗号分隔，如 精益 ｜ 节拍" value="' +
      esc((node.tags || []).join(' ｜ ')) + '" />' +
      '<button class="btn small" data-act="save-tags" data-id="' + id + '">保存标签</button>' +
      ((node.tags && node.tags.length) ? '<span class="badge">' + node.tags.length + ' 个标签</span>' : '') +
      '</div></section>';

    html += '<section class="panel"><h3>区块</h3>';
    if (!blocks.length) html += '<p class="muted">暂无区块</p>';
    blocks.forEach(function (b) {
      var revealed = Object.prototype.hasOwnProperty.call(revealedBlocks, b.id);
      var masked = !!b.is_sensitive && !revealed;
      var locked = b.type === '原大纲' && !unlockedBlocks[b.id];
      var text = revealed ? revealedBlocks[b.id] : (b.content || '');
      html += '<div class="block' + (b.is_sensitive ? ' sensitive' : '') + '"><div class="block-head"><strong>' +
        esc(b.title || b.type) + '</strong>' +
        (b.is_sensitive ? '<span class="badge danger">敏感</span>' : '') +
        (masked ? '' : (locked ? '<button class="btn small" data-act="unlock" data-id="' + b.id + '">解锁编辑</button>'
                             : '<span class="badge">可编辑</span>')) +
        '<button class="btn small ghost" data-act="' + (b.is_sensitive ? 'unsensitive' : 'sensitive') + '" data-id="' +
        b.id + '" data-node="' + id + '">' + (b.is_sensitive ? '取消标敏感' : '标为敏感') + '</button>' +
        '</div>';
      if (masked) {
        html += '<div class="placeholder">敏感段落正文已由服务端屏蔽（接口返回 content=null）。点「本次查看」临时显示，离开或刷新后恢复占位。</div>' +
          '<button class="btn small" data-act="reveal-block" data-id="' + b.id + '" data-node="' + id + '">本次查看</button>';
      } else {
        html += '<textarea class="edit" rows="4" data-block="' + b.id + '" ' + (locked ? 'readonly' : '') + '>' +
          esc(text) + '</textarea>' +
          '<div class="row"><button class="btn small" data-act="save-block" data-id="' + b.id + '" data-node="' + id +
          '" data-locked="' + (locked ? '1' : '0') + '">保存</button>' +
          (b.is_sensitive ? '<button class="btn small ghost" data-act="hide-block" data-id="' + b.id + '" data-node="' +
            id + '">撤销临时显示</button>' : '') +
          '<span class="muted small">更新于 ' + new Date(b.updated_at).toLocaleString('zh-CN') + '</span></div>';
      }
      html += '</div>';
    });
    html += '</section>';

    /* 关联六组 */
    var groups = [
      ['upstream', '← 上游'], ['downstream', '→ 下游'], ['cross', '↔ 跨模块/对比'],
      ['conflict', '⚡ 矛盾待裁决'], ['project', '★ 项目与面试'], ['referenced', '↩ 被引用']
    ];
    html += '<section class="panel"><h3>关联</h3>';
    groups.forEach(function (g) {
      var arr = rel[g[0]] || [];
      html += '<div class="group"><div class="muted">' + g[1] + '</div>';
      html += arr.length ? '<ul>' + arr.map(function (r) {
        return '<li><a href="#/node/' + r.other_id + '">' + esc((r.other_number || '') + ' ' + r.other_title) + '</a>' +
          ' <span class="badge">' + esc(r.type) + '</span> <span class="muted small">' + esc(r.note || '') + '</span></li>';
      }).join('') + '</ul>' : '<div class="muted small">暂无</div>';
      html += '</div>';
    });
    html += '<div class="row"><select id="rel-type">' +
      ['上游依赖', '下游延伸', '对比辨析', '跨模块协同', '实战案例应用', '面试考察记录', '矛盾待裁决']
        .map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select>' +
      '<select id="rel-target"><option value="">选择目标节点</option>' +
      all.map(function (n) { return '<option value="' + n.id + '">' + esc((n.number || '') + ' ' + n.title) + '</option>'; }).join('') +
      '</select><input id="rel-note" placeholder="一句话说明（必填）" />' +
      '<button class="btn" data-act="add-relation" data-id="' + id + '">建立关联</button></div>' +
      '<div class="row"><input id="rel-pending-text" placeholder="目标不存在时填文字（存为待连接）" />' +
      '<button class="btn ghost" data-act="add-pending-link" data-id="' + id + '">存为待连接</button></div>';

    var mine = links.filter(function (l) { return l.from_node === id; });
    if (mine.length) {
      html += '<h4>待连接</h4><ul>' + mine.map(function (l) {
        return '<li>' + esc(l.target_text) + ' <span class="badge">' + esc(l.type) + '</span> ' +
          '<select data-act="activate-target" data-link="' + l.id + '"><option value="">选择已存在节点</option>' +
          all.map(function (n) { return '<option value="' + n.id + '">' + esc((n.number || '') + ' ' + n.title) + '</option>'; }).join('') +
          '</select><button class="btn small" data-act="activate-link" data-link="' + l.id + '">激活</button></li>';
      }).join('') + '</ul>';
    }
    html += '</section>';

    /* 节点内待确认 */
    pendingCache = pending.items || [];
    var minePending = pendingCache.filter(function (p) { return p.nodeId === id; });
    if (minePending.length) {
      html += '<section class="panel"><h3>本节点待确认</h3><ul>' + minePending.map(function (p) {
        return '<li>' + esc(p.text) + ' <button class="btn small" data-act="resolve-pending" data-ref="' +
          esc(p.ref) + '">标记已确认</button></li>';
      }).join('') + '</ul></section>';
    }

    view.innerHTML = html;
  }

  /* ================= 导入中心 ================= */
  async function renderImport() {
    var mods = await API.modules();
    var batches = await API.batches();
    var html = '<section class="panel"><h2>导入中心</h2>' +
      '<div class="row"><select id="imp-module"><option value="">按模板 # 一级标题（新建模块）</option>' +
      mods.filter(function (m) { return !m.archived_at; })
        .map(function (m) { return '<option value="' + m.module_id + '">导入到：' + esc(m.name) + '</option>'; }).join('') +
      '</select><select id="imp-strategy"><option value="append">追加补充</option><option value="fill">仅填补空白</option>' +
      '<option value="replace">完全替换</option></select>' +
      '<button class="btn small ghost" data-act="sample">填入示例</button></div>' +
      '<textarea id="imp-text" rows="12" placeholder="# 模块名&#10;## 章节&#10;### 2.1 节点标题&#10;[标签] 精益 ｜ 节拍&#10;[原大纲] …&#10;[我的理解] …&#10;[关联] 上游依赖 ｜ 2.2 目标节点 ｜ 说明"></textarea>' +
      '<div class="muted small">标签写法：标题下一行写 <span class="mono">[标签] 精益 ｜ 节拍</span>（也吃逗号、顿号）；导出文件会原样带出这一行，可直接再导入。</div>' +
      '<div class="row"><button class="btn" data-act="preview">生成导入预览</button>' +
      '<span class="muted small">预览只读，不写库；执行才会落库并生成批次日志与自动存档</span></div>' +
      '<div id="imp-report"></div></section>';

    html += '<section class="panel"><h3>批次日志</h3>';
    if (!batches.length) html += '<p class="muted">暂无批次</p>';
    else {
      html += '<table class="tbl"><thead><tr><th>批次</th><th>时间</th><th>回执</th><th>状态</th><th></th></tr></thead><tbody>' +
        batches.map(function (b) {
          var r = b.receipt || {};
          return '<tr><td class="mono">' + esc(b.id.slice(0, 8)) + '</td>' +
            '<td>' + new Date(b.created_at).toLocaleString('zh-CN') + '</td>' +
            '<td>新建 ' + (r.created || 0) + ' / 更新 ' + (r.updated || 0) + ' / 跳过 ' + (r.skipped || 0) +
            ' · 策略 ' + esc(r.strategy || '') + '</td>' +
            '<td>' + (b.undone_at ? '已撤销' : '生效中') + '</td>' +
            '<td>' + (b.undone_at ? '' : '<button class="btn small danger" data-act="undo-batch" data-id="' + b.id + '">撤销批次</button>') + '</td></tr>';
        }).join('') + '</tbody></table>';
    }
    html += '</section>';
    view.innerHTML = html;
    window.__importPreview = null;
  }

  async function doPreview() {
    var text = document.getElementById('imp-text').value;
    var moduleId = document.getElementById('imp-module').value;
    var strategy = document.getElementById('imp-strategy').value;
    if (!text.trim()) { toast('请先粘贴模板内容', 'err'); return; }
    var res = await API.buildPreview(text, { moduleId: moduleId, strategy: strategy, noBookmark: false });
    window.__importPreview = res;
    var r = res.report;
    var html = '<div class="report"><h4>预览报告</h4><div class="kpis">' +
      kpi('新建模块', r.modules) + kpi('新建节点', r.newNodes) + kpi('将更新节点', r.updateNodes) +
      kpi('将写入区块', r.blockWrites) + kpi('带标签节点', r.tagWrites) + kpi('敏感段落', r.sensitiveBlocks) +
      kpi('关联命中', r.relationMatches) + kpi('转待连接', r.relationPending) +
      kpi('未识别段落', r.unrecognized) + '</div>' +
      '<h4>副作用</h4><ul class="small"><li>更新当前位置：' + (r.sideEffects.rewriteBookmark ? '是' : '否') + '</li>' +
      '<li>将替换区块数：' + r.sideEffects.replacedBlocks + '</li>' +
      '<li>自动生成进度快照：' + (r.sideEffects.autoSnapshot ? '是' : '否') + '</li></ul>';
    if (res.parsed.unrecognized.length) {
      html += '<h4>未识别段落（执行后进待确认收件箱）</h4><ul class="small">' +
        res.parsed.unrecognized.slice(0, 12).map(function (u) {
          return '<li>第 ' + u.line + ' 行：' + esc(u.text) + ' <span class="muted">（' + esc(u.reason) + '）</span></li>';
        }).join('') + '</ul>';
    }
    html += '<h4>解析结果（前 8 条）</h4><ul class="small">' +
      res.parsed.nodes.slice(0, 8).map(function (n) {
        return '<li>' + esc((n.number || '') + ' ' + n.title) + ' · 区块 ' + n.blocks.length +
          (n.tags && n.tags.length ? ' · 标签 ' + esc(n.tags.join(' / ')) : '') +
          ' · 状态 ' + esc(n.status) + '</li>';
      }).join('') + '</ul>' +
      '<div class="row"><button class="btn" data-act="execute-import">执行导入</button></div></div>';
    document.getElementById('imp-report').innerHTML = html;
  }

  /* ================= 搜索 ================= */
  async function renderSearch() {
    var mods = await API.modules();
    var html = '<section class="panel"><h2>搜索</h2><div class="row">' +
      '<input id="q" placeholder="标题 / 编号 / 正文 / 资料 …" />' +
      '<select id="f-module"><option value="">全部模块</option>' +
      mods.map(function (m) { return '<option value="' + m.module_id + '">' + esc(m.name) + '</option>'; }).join('') + '</select>' +
      '<select id="f-status"><option value="">全部整理状态</option>' +
      ['未整理', '整理中', '已整理', '待补充', '待确认'].map(function (s) { return '<option>' + s + '</option>'; }).join('') + '</select>' +
      '<select id="f-mastery"><option value="">全部掌握</option>' +
      ['未学', '在学', '能讲清'].map(function (s) { return '<option>' + s + '</option>'; }).join('') + '</select>' +
      '<button class="btn" data-act="search">搜索</button>' +
      '<button class="btn ghost" data-act="only-pending">只看待确认</button></div>' +
      '<div id="results"></div></section>';
    view.innerHTML = html;
    var q = sessionStorage.getItem('zl.lastQ');
    if (q) { document.getElementById('q').value = q; doSearch(); }
  }

  async function doSearch() {
    var q = document.getElementById('q').value.trim();
    if (!q) { document.getElementById('results').innerHTML = '<p class="muted">输入关键词后搜索</p>'; return; }
    sessionStorage.setItem('zl.lastQ', q);
    var filters = {
      moduleId: document.getElementById('f-module').value,
      status: document.getElementById('f-status').value,
      mastery: document.getElementById('f-mastery').value
    };
    var r = await API.search(q, filters);
    var html = '<div class="kpis">' + kpi('知识', r.nodes.length) + kpi('区块命中', r.blocks.length) + kpi('资料', r.materials.length) + '</div>';
    html += '<h4>知识（' + r.nodes.length + '）</h4><ul>' + r.nodes.map(function (n) {
      return '<li><a href="#/node/' + n.id + '">' + esc((n.number || '') + ' ' + n.title) + '</a> ' +
        '<span class="badge">' + esc(n.status) + '</span></li>';
    }).join('') + (r.nodes.length ? '' : '<li class="muted">0 条</li>') + '</ul>';

    html += '<h4>正文命中（' + r.blocks.length + '）</h4><ul>' + r.blocks.map(function (b) {
      return '<li>' + (b.node ? '<a href="#/node/' + b.node.id + '">' + esc(b.node.title) + '</a>' : '') +
        ' <span class="badge">' + esc(b.type) + '</span>' +
        (b.is_sensitive ? '<span class="badge danger">敏感</span>' : '') +
        '<div class="muted small">' + esc(API.snippet(b.content, q)) + '</div></li>';
    }).join('') + (r.blocks.length ? '' : '<li class="muted">0 条</li>') + '</ul>';

    html += '<h4>资料（' + r.materials.length + '）</h4><ul>' + r.materials.map(function (m) {
      var body = m.is_sensitive ? '（敏感内容已隐藏，点开资料页可临时查看）' : API.snippet(m.body, q);
      return '<li><a href="#/materials">' + esc(m.title) + '</a> <div class="muted small">' + esc(body) + '</div></li>';
    }).join('') + (r.materials.length ? '' : '<li class="muted">0 条</li>') + '</ul>';

    document.getElementById('results').innerHTML = html;
  }

  /* ================= 版本 ================= */
  async function renderVersions() {
    var vs = await API.versions();
    var st = await API.stats();
    var html = '<section class="panel"><h2>版本历史</h2>' +
      '<div class="row"><span class="badge">共 ' + vs.length + ' 份，实际占用 ' + API.fmtBytes(st.storageBytes) + '</span></div>' +
      '<table class="tbl"><thead><tr><th>时间</th><th>类型</th><th>说明</th><th>体积</th><th></th></tr></thead><tbody>' +
      vs.map(function (v) {
        return '<tr><td>' + new Date(v.created_at).toLocaleString('zh-CN') + '</td>' +
          '<td>' + esc(v.kind) + (v.is_milestone ? ' ★' : '') + '</td>' +
          '<td>' + esc(v.label || '') + '</td><td>' + API.fmtBytes(v.bytes) + '</td>' +
          '<td><button class="btn small" data-act="view-version" data-id="' + v.id + '">只读查看</button> ' +
          '<button class="btn small" data-act="rollback" data-id="' + v.id + '">回滚</button></td></tr>';
      }).join('') + '</tbody></table><div id="version-detail"></div></section>';
    view.innerHTML = html;
  }

  async function showVersion(id) {
    var v = await API.versionDetail(id);
    var p = v.payload || {};
    var html = '<div class="report"><h4>版本只读视图 · ' + new Date(v.created_at).toLocaleString('zh-CN') + '</h4>' +
      (v.maskedBlocks ? '<p class="badge danger">本版本含 ' + v.maskedBlocks + ' 段敏感段落，正文已由服务端屏蔽（仅回滚时在服务端内部使用）</p>' : '') +
      '<div class="kpis">' + kpi('模块', (p.modules || []).length) + kpi('节点', (p.nodes || []).length) +
      kpi('区块', (p.blocks || []).length) + kpi('关联', (p.relations || []).length) +
      kpi('体积', API.fmtBytes(v.bytes)) + '</div><ul class="small">' +
      (p.nodes || []).slice(0, 30).map(function (n) { return '<li>' + esc((n.number || '') + ' ' + n.title) + '</li>'; }).join('') +
      '</ul><p class="muted small">只读视图：不提供任何保存/编辑入口。</p></div>';
    document.getElementById('version-detail').innerHTML = html;
  }

  /* ================= 资料 ================= */
  async function renderMaterials() {
    var mats = await API.materials();
    var html = '<section class="panel"><h2>资料库</h2>';
    if (!mats.length) html += '<p class="muted">暂无资料</p>';
    mats.forEach(function (m) {
      var revealed = revealedMaterials[m.id];
      html += '<div class="block"><div class="block-head"><strong>' + esc(m.title) + '</strong>' +
        (m.is_sensitive ? '<span class="badge danger">敏感</span>' : '') + '</div>';
      if (m.is_sensitive && !revealed) {
        html += '<div class="placeholder">敏感内容已占位。点「本次查看」临时显示，离开或刷新后恢复占位。</div>' +
          '<button class="btn small" data-act="reveal" data-id="' + m.id + '">本次查看</button>';
      } else {
        html += '<div class="body">' + esc(m.body || '') + '</div>';
        if (m.is_sensitive && revealed) html += '<button class="btn small ghost" data-act="hide" data-id="' + m.id + '">撤销临时显示</button>';
      }
      html += '</div>';
    });
    html += '</section>';
    view.innerHTML = html;
  }

  /* ================= 待确认 ================= */
  async function renderPending() {
    var p = await API.pendingList();
    pendingCache = p.items || [];
    var html = '<section class="panel"><h2>待确认清单</h2>' +
      '<div class="row"><span class="badge">合计 ' + p.total + ' 条</span>' +
      '<span class="muted small">清单与首页计数同源：' + esc(p.source || '') + '</span></div>';
    if (!pendingCache.length) html += '<p class="muted">全部已确认</p>';
    else {
      html += '<ul>' + pendingCache.map(function (it) {
        var srcLabel = { block: '区块', status: '状态位', inbox: '收件箱' }[it.sourceType] || it.sourceType;
        return '<li>' + (it.nodeId ? '<a href="#/node/' + it.nodeId + '">' + esc((it.nodeNumber || '') + ' ' + it.nodeTitle) + '</a> ' : '<span class="badge">收件箱</span> ') +
          '<span class="tag">' + esc(srcLabel) + '</span> ' + esc(it.text) +
          ' <button class="btn small" data-act="resolve-pending" data-ref="' + esc(it.ref) + '">标记已确认</button></li>';
      }).join('') + '</ul>';
    }
    html += '</section>';
    view.innerHTML = html;
  }

  /* ================= 回收站 ================= */
  async function renderTrash() {
    var nodes = await API.trashNodes();
    var mods = await API.modules();
    var archived = mods.filter(function (m) { return m.archived_at; });
    var html = '<section class="panel"><h2>回收站</h2><h4>已删节点（' + nodes.length + '）</h4><ul>' +
      nodes.map(function (n) {
        return '<li>' + esc((n.number || '') + ' ' + n.title) + ' <span class="muted small">删于 ' +
          new Date(n.deleted_at).toLocaleString('zh-CN') + '</span> ' +
          '<button class="btn small" data-act="restore-node" data-id="' + n.id + '">恢复</button></li>';
      }).join('') + (nodes.length ? '' : '<li class="muted">0 条</li>') + '</ul>' +
      '<h4>已归档模块（' + archived.length + '）</h4><ul>' + archived.map(function (m) {
        return '<li><a href="#/module/' + m.module_id + '">' + esc(m.name) + '</a> ' +
          '<button class="btn small" data-act="unarchive-module" data-id="' + m.module_id + '">取消归档</button></li>';
      }).join('') + (archived.length ? '' : '<li class="muted">0 条</li>') + '</ul></section>';
    view.innerHTML = html;
  }

  /* ================= 导出 ================= */
  async function renderExport() {
    var mods = await API.modules();
    var html = '<section class="panel"><h2>导出</h2><div class="row">' +
      '<select id="exp-module"><option value="">全库</option>' +
      mods.map(function (m) { return '<option value="' + m.module_id + '">' + esc(m.name) + '</option>'; }).join('') + '</select>' +
      '<label><input type="checkbox" id="exp-materials" /> 含资料库</label>' +
      '<button class="btn" data-act="do-export">生成并下载</button></div>' +
      '<div class="muted small">敏感段落与敏感资料的正文由服务端强制排除（是数据层规则，不是勾选项）。' +
      '导出行会带 <span class="mono">[标签] a ｜ b</span>，可原样再导入。</div>' +
      '<div id="exp-result"></div></section>';
    view.innerHTML = html;
  }

  function download(filename, text, type) {
    var blob = new Blob([text], { type: type || 'text/markdown;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  /* ================= 事件 ================= */
  var actions = {
    'goto-import': function () { go('#/import'); },
    'create-module': async function () {
      var name = document.getElementById('new-module-name').value.trim();
      if (!name) { toast('模块名必填', 'err'); return; }
      await API.createModule({ name: name }); toast('模块已创建'); route();
    },
    'rename-module': async function (el) {
      var id = el.dataset.id;
      var name = prompt('模块名称', el.dataset.name);
      if (name === null) return;
      var intro = prompt('模块简介（可空）', '');
      var note = prompt('备注（可空）', '');
      if (!name.trim()) { toast('模块名不能为空', 'err'); return; }
      await API.renameModule(id, { name: name.trim(), intro: intro || null, note: note || null });
      toast('模块信息已更新'); route();
    },
    'move-up': async function (el) {
      var mods = await API.modules();
      var ids = mods.filter(function (m) { return !m.archived_at; }).map(function (m) { return m.module_id; });
      var i = ids.indexOf(el.dataset.id);
      if (i <= 0) { toast('已在最前', 'err'); return; }
      ids.splice(i - 1, 0, ids.splice(i, 1)[0]);
      await API.reorderModules(ids); toast('顺序已保存'); route();
    },
    'move-down': async function (el) {
      var mods = await API.modules();
      var ids = mods.filter(function (m) { return !m.archived_at; }).map(function (m) { return m.module_id; });
      var i = ids.indexOf(el.dataset.id);
      if (i < 0 || i >= ids.length - 1) { toast('已在最后', 'err'); return; }
      ids.splice(i + 1, 0, ids.splice(i, 1)[0]);
      await API.reorderModules(ids); toast('顺序已保存'); route();
    },
    'archive-module': async function (el) { await API.archiveModule(el.dataset.id, true); toast('已归档'); route(); },
    'unarchive-module': async function (el) { await API.archiveModule(el.dataset.id, false); toast('已取消归档'); route(); },
    'delete-module': async function (el) {
      var imp = await API.moduleImpact(el.dataset.id);
      var ok = confirm('将删除模块「' + el.dataset.name + '」：\n受影响节点 ' + imp.nodes + ' 个\n跨模块关联 ' + imp.crossRels + ' 条\n已有快照 ' + imp.snapshots + ' 份\n\n确认后会自动存一份快照再删除（可在回收站恢复），取消则零写入。');
      if (!ok) { toast('已取消，零写入'); return; }
      await API.deleteModule(el.dataset.id); toast('模块已删除并存入回收站'); route();
    },
    'create-node': async function (el) {
      var mod = el.dataset.module;
      var number = document.getElementById('node-number').value.trim();
      var title = document.getElementById('node-title').value.trim();
      var parent = document.getElementById('node-parent').value;
      if (!title) { toast('节点标题必填', 'err'); return; }
      await API.createNode({ moduleId: mod, parentId: parent || null, number: number || null, title: title });
      toast('节点已创建'); route();
    },
    'save-tags': async function (el) {
      var input = document.getElementById('node-tags');
      var tags = API.parseTags(input ? input.value : '');
      await API.saveNodeTags(el.dataset.id, tags);
      toast(tags.length ? ('已保存 ' + tags.length + ' 个标签') : '已清空标签');
      route();
    },
    'filter-tags': function (el) {
      var sel = document.getElementById('filter-tag');
      tagFilter = sel && sel.value ? sel.value : null;
      renderModule(el.dataset.module);
    },
    'clear-tags': function (el) { tagFilter = null; renderModule(el.dataset.module); },
    'unlock': function (el) { unlockedBlocks[el.dataset.id] = true; route(); },
    'save-block': async function (el) {
      var id = el.dataset.id;
      if (el.dataset.locked === '1') { toast('原大纲区已锁定，请先点「解锁编辑」再保存', 'err'); return; }
      var ta = document.querySelector('textarea[data-block="' + id + '"]');
      if (!ta) { toast('找不到编辑区', 'err'); return; }
      await API.saveBlock(id, ta.value, TemplateParser.hash(ta.value));
      if (Object.prototype.hasOwnProperty.call(revealedBlocks, id)) revealedBlocks[id] = ta.value;
      toast('已保存到数据库'); route();
    },
    'set-status': async function (el) { await API.updateNode(el.dataset.id, { status: el.value }); toast('整理状态已保存'); },
    'set-mastery': async function (el) { await API.updateNode(el.dataset.id, { mastery: el.value }); toast('掌握状态已保存'); },
    'add-relation': async function (el) {
      var nodeId = el.dataset.id;
      var type = document.getElementById('rel-type').value;
      var target = document.getElementById('rel-target').value;
      var note = document.getElementById('rel-note').value.trim();
      if (!target) { toast('请选择目标节点（目标不存在请用「存为待连接」）', 'err'); return; }
      if (!note) { toast('一句话说明必填', 'err'); return; }
      await API.createRelation({ fromNode: nodeId, toNode: target, type: type, note: note });
      toast('关联已建立，目标端已自动出现反向条目'); route();
    },
    'add-pending-link': async function (el) {
      var nodeId = el.dataset.id;
      var text = document.getElementById('rel-pending-text').value.trim();
      var type = document.getElementById('rel-type').value;
      var note = document.getElementById('rel-note').value.trim();
      if (!text) { toast('请填目标文字', 'err'); return; }
      await API.createPendingLink({ fromNode: nodeId, targetText: text, type: type, note: note });
      toast('已存为待连接'); route();
    },
    'activate-link': async function (el) {
      var linkId = el.dataset.link;
      var sel = document.querySelector('select[data-act="activate-target"][data-link="' + linkId + '"]');
      if (!sel || !sel.value) { toast('请选择要激活的目标节点', 'err'); return; }
      var links = await API.pendingLinks();
      var link = links.filter(function (l) { return l.id === linkId; })[0];
      await API.activatePendingLink(link, sel.value);
      toast('已激活为正式关联'); route();
    },
    'resolve-pending': async function (el) {
      var ref = el.dataset.ref;
      var item = pendingCache.filter(function (p) { return p.ref === ref; })[0];
      if (!item) { toast('清单已变化，请刷新页面再操作', 'err'); route(); return; }
      var r = await API.resolvePending(item);
      toast('已确认，剩余 ' + r.remaining + ' 条'); route();
    },
    'reveal-block': async function (el) {
      var r = await API.revealBlock(el.dataset.id);
      revealedBlocks[el.dataset.id] = r.content || '';
      toast('本次会话临时可见（已记录查看事件）'); route();
    },
    'hide-block': function (el) { delete revealedBlocks[el.dataset.id]; route(); },
    'sensitive': async function (el) {
      await API.setBlockSensitive(el.dataset.id, true);
      delete revealedBlocks[el.dataset.id];
      toast('已标为敏感：正文改为服务端屏蔽'); route();
    },
    'unsensitive': async function (el) {
      await API.setBlockSensitive(el.dataset.id, false);
      toast('已取消敏感标记'); route();
    },
    'reveal': async function (el) {
      var r = await API.revealMaterial(el.dataset.id);
      revealedMaterials[el.dataset.id] = true;
      toast('本次会话临时可见'); renderMaterials();
    },
    'hide': function (el) { delete revealedMaterials[el.dataset.id]; renderMaterials(); },
    'preview': function () { doPreview().catch(fail); },
    'sample': function () {
      document.getElementById('imp-text').value =
        '# 示例模块\n## 第一章\n### 2.1 生产节拍与标准工时\n[标签] 精益 ｜ 节拍\n[原大纲] 节拍决定产能上限。\n[我的理解] 稳定性比峰值更重要。\n[待确认] 换型时间是否计入节拍？\n[关联] 上游依赖 ｜ 2.2 设备综合效率 ｜ 节拍受 OEE 约束';
    },
    'execute-import': async function () {
      var p = window.__importPreview;
      if (!p) { toast('请先生成预览', 'err'); return; }
      if (!confirm('执行导入：新建 ' + p.report.newNodes + ' / 更新 ' + p.report.updateNodes +
        ' / 关联命中 ' + p.report.relationMatches + '？执行后可按批次撤销。')) return;
      var r = await API.executeImport(p.plan);
      toast('导入完成：新建 ' + r.created + '，更新 ' + r.updated + '，跳过 ' + r.skipped + '，批次 ' + r.batchId.slice(0, 8));
      renderImport();
    },
    'undo-batch': async function (el) {
      if (!confirm('撤销该批次？导入后手工新增的内容会保留，撤销前会自动存档。')) return;
      var r = await API.undoBatch(el.dataset.id);
      toast('已撤销：删节点 ' + r.deletedNodes + '，还原区块 ' + r.restoredBlocks); renderImport();
    },
    'search': function () { doSearch().catch(fail); },
    'only-pending': function () { go('#/pending'); },
    'view-version': function (el) { showVersion(el.dataset.id).catch(fail); },
    'rollback': async function (el) {
      if (!confirm('回滚到该版本？回滚前会自动存一份当前版本，可再回滚回来。')) return;
      var r = await API.rollback(el.dataset.id);
      toast('已回滚，回滚前状态已存为版本'); renderVersions();
    },
    'backup': async function () {
      var b = await API.backup();
      var text = await b.blob.text();
      download(b.filename, text, 'application/json;charset=utf-8');
      toast('备份已生成 ' + API.fmtBytes(b.bytes) + (b.maskedBlocks ? '，其中 ' + b.maskedBlocks + ' 段敏感正文为 null' : ''));
      route();
    },
    'milestone': async function () {
      var v = await API.createVersion('手动里程碑', true);
      toast('已存里程碑 ' + API.fmtBytes(v.bytes)); route();
    },
    'restore-node': async function (el) { await API.restoreNode(el.dataset.id); toast('已恢复'); route(); },
    'do-export': async function () {
      var moduleId = document.getElementById('exp-module').value;
      var includeMaterials = document.getElementById('exp-materials').checked;
      var r = await API.exportMarkdown({ moduleId: moduleId || null, includeMaterials: includeMaterials });
      download(r.filename, r.content);
      document.getElementById('exp-result').innerHTML = '<div class="report"><p>已生成 ' + esc(r.filename) +
        '（' + r.lineCount + ' 行）</p><p class="badge danger">服务端排除敏感段落 ' + (r.maskedBlocks || 0) + ' 段' +
        (includeMaterials ? '、敏感资料 ' + (r.maskedMaterials || 0) + ' 条' : '') + '</p></div>';
    }
  };

  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act]');
    if (!el) return;
    var act = el.dataset.act;
    if (!actions[act]) return;
    if (el.tagName === 'SELECT') return;
    ev.preventDefault();
    Promise.resolve(actions[act](el)).catch(fail);
  });

  document.addEventListener('change', function (ev) {
    var el = ev.target.closest('select[data-act]');
    if (!el) return;
    var act = el.dataset.act;
    if (actions[act]) Promise.resolve(actions[act](el)).catch(fail);
  });

  /* ================= 启动 ================= */
  window.addEventListener('hashchange', function () {
    if (!document.getElementById('app').classList.contains('hidden')) route().catch(fail);
  });

  root.boot = async function () {
    view = document.getElementById('view');
    toastEl = document.getElementById('toast');
    var ok = SB.configure(window.APP_CONFIG || {});
    if (!ok) { showSetup(); return; }
    if (!SB.session) { showLogin(); return; }
    if (SB.session.expires_at && SB.session.expires_at < Date.now()) {
      var refreshed = await SB.refresh();
      if (!refreshed) { showLogin(); return; }
    }
    showApp();
  };

  root.doLogin = async function () {
    var email = document.getElementById('login-email').value.trim();
    var pwd = document.getElementById('login-pwd').value;
    if (!email || !pwd) { toast('邮箱与密码都要填', 'err'); return; }
    try {
      await SB.signIn(email, pwd);
      toast('登录成功');
      showApp();
    } catch (e) { toast('登录失败：' + e.message, 'err'); }
  };

  root.doLogout = function () { SB.signOut(); showLogin(); };

  document.addEventListener('DOMContentLoaded', function () { root.boot().catch(fail); });
})(window);
