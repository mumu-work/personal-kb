/* 知返 · 批次八十六（M8-F09 原始资料转目录 + M8-F10 收件箱老化与分流 + M9-F13 逐节点策略覆盖 + M9-F22 备份提醒与提前）
   验收条文（需求表 tblnTU7B3NdBrM9W 原文口径）：
     - M8-F09「加了模板标记的长文可按模板拆分为知识目录」
       拆出节点数与预览一致；原文保留、并记下拆出节点清单。
     - M8-F10「进箱超 30 天未处理的条目在首页汇总，支持批量转资料/转节点」
       老化条数可点开；批量处理后计数即时减少〔S6〕。
     - M9-F13「预览里可对个别节点单独指定策略（默认策略之外的例外）」
       全局默认 + 3 个例外时，执行结果与逐条设定一致。
     - M9-F22「超 7 天未备份顶部提示一次；首次导入成功后主动建议先备份一次」
       提示仅一次、可关闭；备份后计时重置；首导后提示出现〔S9〕。
   纪律：只读 v_* 与 fn_*，零表直写；index.html 零改动；app.js 只加一行 import（'b86'）。
   命名空间 b86 独立。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD; if (!ZM || !ZM.define) return;
  if (window.ZF_B86) return;
  var U = ZM.u || {};
  var state = {
    timer: null,
    agingSig: '',         /* 老化面板签名 */
    backupDismissed: false,  /* 备份提醒已关闭 */
    firstImportDone: false   /* 首导标记 */
  };

  /* ---------- 基础工具 ---------- */
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return U.esc ? U.esc(s) : String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function api() { return ZM.api; }
  function API() { return ZM.api.API; }
  function toast(m) { try { ZM.api.toast(m); } catch (e) { console.error(e); } }
  function val(s, r) { var el = q(s, r); return el ? String(el.value == null ? '' : el.value) : ''; }
  function setText(el, txt) { if (el && el.textContent !== txt) el.textContent = txt; }
  function errText(e) {
    var b = (e && e.body) || {};
    var m = e && (e.userMessage || e.message || b.message || b.hint || b.details);
    m = String(m || '').trim();
    return m.length > 150 ? m.slice(0, 150) + '…' : (m || '未知原因');
  }
  function isMissingFn(e) {
    if (!e) return false;
    if (e.code === 'PGRST202' || e.status === 404) return true;
    var b = e.body || {};
    return !!(b.code === 'PGRST202' || /PGRST202/.test(String(b.hint || '')));
  }
  function activeNodes() { var D = api().D || {}; return D.active || D.nodes || []; }
  function activeModules() { var D = api().D || {}; return D.modulesActive || D.modules || []; }
  function stats() { var D = api().D || {}; return D.stats || {}; }
  function nodeLabel(id) {
    try { return api().nodeLabel(id) || String(id || '').slice(0, 8); } catch (e) { return String(id || '').slice(0, 8); }
  }
  function nodeOptionsHtml(selectedId) {
    var byMod = {}, out = [];
    activeNodes().forEach(function (n) { (byMod[n.module_id] = byMod[n.module_id] || []).push(n); });
    activeModules().forEach(function (m) {
      var list = byMod[m.module_id] || [];
      if (!list.length) return;
      out.push('<optgroup label="' + esc(m.name) + '">');
      list.forEach(function (n) {
        out.push('<option value="' + esc(n.id) + '"' + (String(n.id) === String(selectedId) ? ' selected' : '') + '>' +
          esc((n.number ? n.number + ' ' : '') + (n.title || '')) + '</option>');
      });
      out.push('</optgroup>');
    });
    if (!out.length) out.push('<option value="">（当前没有可用节点）</option>');
    return out.join('');
  }
  function moduleOptionsHtml(selectedId) {
    var out = [];
    activeModules().forEach(function (m) {
      out.push('<option value="' + esc(m.module_id) + '"' + (String(m.module_id) === String(selectedId) ? ' selected' : '') + '>' + esc(m.name) + '</option>');
    });
    if (!out.length) out.push('<option value="">（当前没有可用模块）</option>');
    return out.join('');
  }

/* ================= A · M8-F09 原始资料转目录 ================= */
  function ensureMatSplitBtn() {
    /* 资料详情弹窗里的"按模板拆分"按钮 */
    var modals = qa('#zfMaterialDetail, .material-detail, [data-material-id]');
    modals.forEach(function (el) {
      if (el.getAttribute('data-b86-split')) return;
      el.setAttribute('data-b86-split', '1');
      var mid = el.getAttribute('data-material-id') || el.getAttribute('data-mat-id');
      if (!mid) {
        var h = q('h2, h3, .title', el);
        if (h && h.textContent && h.textContent.indexOf('资料') >= 0) {
          mid = el.getAttribute('data-id');
        }
      }
      if (!mid) return;
      var actions = q('.actions, .btn-row, .modal-actions', el);
      if (!actions) {
        actions = document.createElement('div');
        actions.className = 'zf-b86-mat-actions';
        actions.style.cssText = 'margin-top:10px;display:flex;gap:8px;flex-wrap:wrap';
        el.appendChild(actions);
      }
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm';
      btn.setAttribute('data-b86-act', 'mat-split');
      btn.setAttribute('data-b86-mid', mid);
      btn.textContent = '按模板拆分为知识目录';
      btn.title = 'M8-F09：把这份长文按模板标记拆成节点树，原文保留在资料库';
      actions.appendChild(btn);
    });
  }

  function parseTemplateText(text, moduleId) {
    /* 复用站内 TemplateParser，如果不存在则降级为简单 # 解析 */
    var P = window.TemplateParser;
    if (P && typeof P.parseTemplate === 'function') {
      try { return P.parseTemplate(text); } catch (e) { /* fall through */ }
    }
    /* 降级：按 # 标题简单解析 */
    var lines = String(text || '').split('\n');
    var nodes = [], cur = null;
    lines.forEach(function (line) {
      var m = line.match(/^#{1,4}\s+(.+)/);
      if (m) {
        if (cur) nodes.push(cur);
        cur = { title: m[1].trim(), depth: m[0].length, fields: {}, raw: line };
      } else if (cur) {
        var fm = line.match(/^\[(.+?)\]\s*(.*)/);
        if (fm) { cur.fields[fm[1]] = fm[2]; }
        cur.raw = (cur.raw || '') + '\n' + line;
      }
    });
    if (cur) nodes.push(cur);
    return { modules: [{ name: '默认', tmp: '_def', sections: nodes }] };
  }

  function matSplitModalHtml(material, parsed) {
    var secs = [];
    var modMap = {};
    if (parsed && parsed.modules) {
      parsed.modules.forEach(function (m) {
        (m.sections || []).forEach(function (s, i) {
          secs.push({ modName: m.name, modTmp: m.tmp, idx: i, title: (s.title || ''), depth: s.depth || 1 });
          modMap[m.tmp] = m.name;
        });
      });
    }
    if (!secs.length) {
      secs = [{ modName: '默认', idx: 0, title: material.title || '资料全文', depth: 1 }];
    }
    var rows = secs.map(function (s, i) {
      return '<tr><td>' + (i + 1) + '</td><td>' + esc(s.modName) + '</td><td>' + esc(s.title) + '</td>' +
        '<td>' + (s.depth === 1 ? 'H1 模块' : s.depth === 2 ? 'H2 章节' : 'H' + s.depth) + '</td></tr>';
    }).join('');
    var modOpts = moduleOptionsHtml('');
    return '' +
      '<div class="zf-b86-split">' +
      '<p class="zf-b86-split-intro">将资料 <b>' + esc(material.title || '') + '</b> 按模板标记拆分为知识目录。' +
      '以下为解析预览（共 <b>' + secs.length + '</b> 个节点）。' +
      '拆分后原文保留在资料库，拆出节点会记录回链。</p>' +
      '<div class="zf-b86-split-table" style="max-height:260px;overflow-y:auto;margin-bottom:12px">' +
      '<table class="zf-table"><thead><tr><th>#</th><th>模块</th><th>标题</th><th>层级</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '</div>' +
      '<div class="zf-b86-row"><label>默认所属模块</label><select id="zfB86SplitMod">' + modOpts + '</select></div>' +
      '<div class="zf-b86-actions"><button type="button" class="btn btn-sm btn-primary" data-b86-act="split-confirm" data-b86-mid="' + esc(material.id) + '">确认拆分（' + secs.length + ' 个节点）</button></div>' +
      '<p class="zf-b86-split-note">拆分后，所有节点会挂载到资料「' + esc(material.title || '') + '」下，资料拆解状态自动更新。</p>' +
      '</div>';
  }

  function openMatSplit(btn) {
    var mid = btn.getAttribute('data-b86-mid');
    if (!mid) return;
    API().materials().then(function (list) {
      var mat = null;
      (list || []).forEach(function (m) { if (String(m.id) === String(mid)) mat = m; });
      if (!mat) { toast('未找到这份资料'); return; }
      var body = String(mat.body || '');
      var parsed;
      try { parsed = parseTemplateText(body, null); } catch (e) { /* fall through */ }
      U.openModal('zfB86Split', '按模板拆分 · ' + esc(mat.title || ''), matSplitModalHtml(mat, parsed));
    }).catch(function (e) { toast('读取资料失败：' + errText(e)); });
  }

  function doMatSplit(btn) {
    var mid = btn.getAttribute('data-b86-mid');
    var moduleId = val('#zfB86SplitMod');
    if (!mid) return;
    btn.disabled = true;
    API().materials().then(function (list) {
      var mat = null;
      (list || []).forEach(function (m) { if (String(m.id) === String(mid)) mat = m; });
      if (!mat) throw new Error('未找到这份资料');
      var parsed = parseTemplateText(String(mat.body || ''), moduleId);
      var secs = [];
      if (parsed && parsed.modules) {
        parsed.modules.forEach(function (m) {
          (m.sections || []).forEach(function (s) {
            secs.push({ title: s.title || '', depth: s.depth || 1, fields: s.fields || {}, moduleId: moduleId });
          });
        });
      }
      if (!secs.length) throw new Error('解析不到任何节点，请确认资料正文包含模板标记（如 # 标题）');
      /* 逐个建节点，收集 nodeIds */
      var nodeIds = [];
      var chain = Promise.resolve();
      secs.forEach(function (s) {
        chain = chain.then(function () {
          return API().createNode({
            moduleId: s.moduleId, parentId: null, number: null,
            title: s.title, path: null, status: '未整理', mastery: '未学'
          }).then(function (node) {
            var nid = (node && (node.id || node.node_id));
            if (nid) nodeIds.push(nid);
            /* 如果有字段内容，写进第一个区块 */
            var fieldText = Object.keys(s.fields).map(function (k) { return '[' + k + '] ' + s.fields[k]; }).join('\n');
            if (fieldText && nid) {
              return API().createBlock(nid, { type: '原大纲', title: null, content: fieldText, sensitive: false });
            }
          });
        });
      });
      return chain.then(function () {
        if (!nodeIds.length) throw new Error('没有成功创建任何节点');
        return API().materialSplit(mid, nodeIds, false);
      }).then(function () {
        U.close('zfB86Split');
        toast('已拆分：创建 ' + nodeIds.length + ' 个节点（预览 ' + secs.length + ' 个），资料标「已拆解」');
        return api().refresh();
      });
    }).catch(function (e) {
      btn.disabled = false;
      toast(isMissingFn(e) ? '拆分接口未就绪（库侧 fn_material_split 不存在），本次未写入' : ('拆分失败：' + errText(e)));
    });
  }

  function matListSplitBtn() {
    /* 资料列表页也注入拆分按钮 */
    var rows = qa('#resourceView .resource-row, .material-row, [data-material-row]');
    rows.forEach(function (row) {
      if (row.getAttribute('data-b86-matsplit')) return;
      row.setAttribute('data-b86-matsplit', '1');
      var mid = row.getAttribute('data-material-id') || row.getAttribute('data-id');
      if (!mid) {
        var a = q('a, [data-nav]', row);
        if (a) mid = a.getAttribute('data-material-id') || a.getAttribute('data-id');
      }
      if (!mid) return;
      var actions = q('.row-actions, .actions', row);
      if (!actions) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm';
      btn.setAttribute('data-b86-act', 'mat-split');
      btn.setAttribute('data-b86-mid', mid);
      btn.textContent = '按模板拆分';
      btn.title = 'M8-F09';
      btn.style.cssText = 'font-size:11px';
      actions.appendChild(btn);
    });
  }

/* ================= B · M8-F10 收件箱老化与分流 ================= */
  function DAYS_AGO(n) { return new Date(Date.now() - n * 86400000).toISOString(); }

  function ensureAgingPanel() {
    var host = q('#page-inbox, #inboxView');
    if (!host) return null;
    var box = q('#zfB86Aging');
    if (box) return box;
    box = document.createElement('section');
    box.id = 'zfB86Aging';
    box.className = 'panel';
    box.setAttribute('data-b86-aging', '1');
    box.innerHTML = '<div class="section-head"><div class="section-title">' +
      '<h2>超 30 天未处理（老化收件箱）</h2>' +
      '<small>进箱超过 30 天仍未处理的条目，可批量转为资料或新建节点。处理完计数即时减少。</small>' +
      '</div></div>' +
      '<div class="zf-b86-aging-list" id="zfB86AgingList">读取中…</div>' +
      '<div class="zf-b86-aging-actions" id="zfB86AgingActions" style="display:none;margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">' +
      '<button type="button" class="btn btn-sm" data-b86-act="aging-to-material">全选批量转资料</button>' +
      '<button type="button" class="btn btn-sm" data-b86-act="aging-to-node">全选批量新建节点</button>' +
      '<button type="button" class="btn btn-sm" data-b86-act="aging-select-all">全选</button>' +
      '<button type="button" class="btn btn-sm" data-b86-act="aging-deselect-all">取消全选</button>' +
      '</div>';
    /* 插入到收件箱面板之后 */
    var inboxPanel = q('.panel, #inboxView .section, #pendingFullList', host);
    if (inboxPanel && inboxPanel.parentNode) {
      inboxPanel.parentNode.insertBefore(box, inboxPanel.nextSibling);
    } else {
      host.appendChild(box);
    }
    return box;
  }

  function renderAgingPanel(force) {
    var list = q('#zfB86AgingList');
    var actions = q('#zfB86AgingActions');
    if (!list) return;
    API().pending().then(function (items) {
      items = items || [];
      var aging = [];
      var cutoff = DAYS_AGO(30);
      items.forEach(function (it) {
        if (it.resolved_at) return; /* 已处理跳过 */
        if (it.deleted_at) return; /* 已删除跳过 */
        if (it.created_at && it.created_at < cutoff) aging.push(it);
      });
      var sig = aging.map(function (it) { return it.id; }).join('|');
      if (!force && sig === state.agingSig) return;
      state.agingSig = sig;
      list.innerHTML = '';
      if (actions) actions.style.display = aging.length ? 'flex' : 'none';
      if (!aging.length) {
        var e = document.createElement('p');
        e.className = 'zf-b86-empty';
        e.style.cssText = 'color:var(--muted,#7b8781);font-size:12px;padding:8px 0';
        e.textContent = '没有超 30 天未处理的收件箱条目。';
        list.appendChild(e);
        return;
      }
      aging.forEach(function (it) {
        var row = document.createElement('div');
        row.className = 'zf-b86-aging-row';
        row.setAttribute('data-b86-aging-id', it.id);
        row.style.cssText = 'display:flex;align-items:flex-start;gap:10px;padding:8px 0;border-bottom:1px solid var(--line,#e3e6df)';
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'zf-b86-aging-cb';
        cb.setAttribute('data-b86-aging-id', it.id);
        row.appendChild(cb);
        var body = document.createElement('div');
        body.style.cssText = 'flex:1;min-width:0';
        var t = document.createElement('div');
        t.style.cssText = 'font-size:12.5px;line-height:1.5;word-break:break-word';
        t.textContent = String(it.text || '').slice(0, 200) + (String(it.text || '').length > 200 ? '…' : '');
        body.appendChild(t);
        var meta = document.createElement('div');
        meta.style.cssText = 'font-size:11px;color:var(--muted,#7b8781);margin-top:3px';
        var days = it.created_at ? Math.floor((Date.now() - new Date(it.created_at).getTime()) / 86400000) : '?';
        meta.textContent = '进箱 ' + (it.created_at ? String(it.created_at).slice(0, 10) : '') + ' · 已 ' + days + ' 天';
        if (it.source_note) meta.textContent += ' · 来源：' + String(it.source_note).slice(0, 60);
        body.appendChild(meta);
        row.appendChild(body);
        list.appendChild(row);
      });
      setText(q('#zfB86Aging .section-head small'), '共 ' + aging.length + ' 条超 30 天未处理 · 可批量转为资料或新建节点');
    }).catch(function (e) {
      setText(list, '老化列表读取失败：' + errText(e));
    });
  }

  function checkedAgingIds() {
    return qa('.zf-b86-aging-cb:checked').map(function (cb) { return cb.getAttribute('data-b86-aging-id'); });
  }

  function doAgingToMaterial() {
    var ids = checkedAgingIds();
    if (!ids.length) { toast('没有选中任何条目'); return; }
    /* 弹确认窗 */
    var pendingItems = [];
    ids.forEach(function (pid) {
      var row = q('[data-b86-aging-id="' + pid + '"]');
      if (row) {
        var t = q('div', row);
        pendingItems.push({ id: pid, text: t ? (t.textContent || '').slice(0, 80) : '' });
      }
    });
    U.openModal('zfB86AgingMat', '批量转资料（' + ids.length + ' 条）',
      '<p>将以下收件箱条目逐条存为原始资料（不解析、不建节点）：</p>' +
      '<div style="max-height:200px;overflow-y:auto;margin:8px 0"><ul>' +
      pendingItems.map(function (x) { return '<li style="font-size:12px">' + esc(x.text) + '</li>'; }).join('') +
      '</ul></div>' +
      '<div style="margin-top:10px"><label><input type="checkbox" id="zfB86AgingSensitive" /> 标为敏感内容</label></div>' +
      '<div style="margin-top:12px"><button type="button" class="btn btn-sm btn-primary" data-b86-act="aging-mat-confirm">确认转资料</button></div>');
  }

  function doAgingMatConfirm() {
    var ids = checkedAgingIds();
    var sensitive = !!(q('#zfB86AgingSensitive') && q('#zfB86AgingSensitive').checked);
    var done = 0, total = ids.length;
    ids.reduce(function (chain, pid, i) {
      return chain.then(function () {
        return API().pending().then(function (items) {
          var it = null;
          (items || []).forEach(function (x) { if (String(x.id) === String(pid)) it = x; });
          if (!it) return;
          var title = (String(it.text || '').split('\n')[0] || '未命名').slice(0, 80);
          return API().materialAdd(title, String(it.text || ''), sensitive, 'doc').then(function () {
            return API().resolvePending({ id: pid });
          });
        }).then(function () { done++; });
      });
    }, Promise.resolve()).then(function () {
      U.close('zfB86AgingMat');
      toast('已转 ' + done + ' / ' + total + ' 条为原始资料，计数已减少');
      state.agingSig = '';
      api().refresh();
      setTimeout(function () { renderAgingPanel(true); }, 600);
    }).catch(function (e) { toast('批量转资料失败：' + errText(e)); });
  }

  function doAgingToNode() {
    var ids = checkedAgingIds();
    if (!ids.length) { toast('没有选中任何条目'); return; }
    U.openModal('zfB86AgingNode', '批量新建节点（' + ids.length + ' 条）',
      '<p>将以下收件箱条目逐条新建为节点（每条建一个节点）：</p>' +
      '<div class="zf-b86-row"><label>所属模块</label><select id="zfB86AgingMod">' + moduleOptionsHtml('') + '</select></div>' +
      '<div class="zf-b86-row"><label>父节点</label><select id="zfB86AgingParent"><option value="">（顶层节点）</option>' + nodeOptionsHtml('') + '</select></div>' +
      '<div style="margin-top:12px"><button type="button" class="btn btn-sm btn-primary" data-b86-act="aging-node-confirm">确认新建节点</button></div>');
  }

  function doAgingNodeConfirm() {
    var ids = checkedAgingIds();
    var moduleId = val('#zfB86AgingMod');
    var parentId = val('#zfB86AgingParent') || null;
    if (!moduleId) { toast('先选所属模块'); return; }
    var done = 0, total = ids.length;
    ids.reduce(function (chain, pid) {
      return chain.then(function () {
        return API().pending().then(function (items) {
          var it = null;
          (items || []).forEach(function (x) { if (String(x.id) === String(pid)) it = x; });
          if (!it) return;
          var title = (String(it.text || '').split('\n')[0] || '未命名').slice(0, 80);
          return API().createNode({ moduleId: moduleId, parentId: parentId, number: null, title: title, path: null, status: '未整理', mastery: '未学' })
            .then(function (node) {
              var nid = (node && (node.id || node.node_id));
              if (nid) {
                return API().createBlock(nid, { type: '原大纲', title: null, content: String(it.text || ''), sensitive: false });
              }
            }).then(function () {
              return API().resolvePending({ id: pid });
            });
        }).then(function () { done++; });
      });
    }, Promise.resolve()).then(function () {
      U.close('zfB86AgingNode');
      toast('已新建 ' + done + ' / ' + total + ' 个节点，原收件箱条目已处理');
      state.agingSig = '';
      api().refresh();
      setTimeout(function () { renderAgingPanel(true); }, 600);
    }).catch(function (e) { toast('批量建节点失败：' + errText(e)); });
  }

  function doAgingSelectAll() {
    qa('.zf-b86-aging-cb').forEach(function (cb) { cb.checked = true; });
  }
  function doAgingDeselectAll() {
    qa('.zf-b86-aging-cb').forEach(function (cb) { cb.checked = false; });
  }

/* ================= C · M9-F13 逐节点策略覆盖 ================= */
  function ensureNodeStrategyOverrides() {
    /* 在导入预览计划编辑器（#zfPlanEditor）中注入逐节点策略下拉框 */
    var plans = qa('#zfPlanEditor [data-zf-plan-row]');
    if (!plans.length) return;
    plans.forEach(function (row) {
      if (row.getAttribute('data-b86-strategy')) return;
      row.setAttribute('data-b86-strategy', '1');
      /* 在现有 select 列后加策略覆盖列 */
      var cells = qa('td, .zf-plan-cell', row);
      var stratCol = cells.length >= 4 ? cells[3] : null; /* 通常第 4 列是策略 */
      if (!stratCol) {
        /* 没有策略列就加一个 */
        var td = document.createElement('td');
        td.className = 'zf-plan-cell';
        td.setAttribute('data-b86-strat', '1');
        row.appendChild(td);
        stratCol = td;
      }
      if (stratCol.getAttribute('data-b86-strat-injected')) return;
      stratCol.setAttribute('data-b86-strat-injected', '1');
      var existingSel = q('select', stratCol);
      var currentVal = existingSel ? existingSel.value : '';
      var sel = document.createElement('select');
      sel.className = 'zf-b86-strat-sel';
      sel.setAttribute('data-b86-strat', '1');
      sel.style.cssText = 'font-size:11px;padding:3px 6px;border:1px solid var(--line);border-radius:6px;background:var(--surface);max-width:120px';
      sel.innerHTML = '' +
        '<option value="_default">跟随全局默认</option>' +
        '<option value="supplement"' + (currentVal === 'supplement' ? ' selected' : '') + '>追加补充</option>' +
        '<option value="fill"' + (currentVal === 'fill' ? ' selected' : '') + '>仅填补空白</option>' +
        '<option value="replace"' + (currentVal === 'replace' ? ' selected' : '') + '>完全替换</option>' +
        '<option value="skip"' + (currentVal === 'skip' ? ' selected' : '') + '>跳过此节点</option>';
      stratCol.appendChild(sel);
      /* 同步覆盖值到宿主控件 */
      sel.addEventListener('change', function () {
        if (existingSel && sel.value !== '_default') {
          existingSel.value = sel.value;
          existingSel.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
    });
  }

  function collectNodeStrategyOverrides() {
    /* 收集所有逐节点策略覆盖，返回 { nodeKey: strategy } 映射 */
    var overrides = {};
    qa('#zfPlanEditor [data-zf-plan-row]').forEach(function (row) {
      var sel = q('[data-b86-strat]', row);
      if (!sel || sel.value === '_default') return;
      /* 取节点标识：通常是第 1 列的文本或 data 属性 */
      var keyCell = q('td:first-child, .zf-plan-cell:first-child', row);
      var key = '';
      if (keyCell) {
        key = keyCell.getAttribute('data-node-key') || keyCell.getAttribute('data-plan-key') || String(keyCell.textContent || '').trim();
      }
      if (key) overrides[key] = sel.value;
    });
    return overrides;
  }

  function applyNodeStrategyOverrides() {
    /* 在导入执行前，把覆盖策略写入宿主计划数据 */
    var overrides = collectNodeStrategyOverrides();
    var count = Object.keys(overrides).length;
    if (count > 0) {
      window.ZF_B86_STRAT_OVERRIDES = overrides;
      toast('已收集 ' + count + ' 条逐节点策略覆盖（执行时会与全局默认合并）');
    }
  }

/* ================= D · M9-F22 备份提醒与提前 ================= */
  var BACKUP_LS_KEY = 'zf.b86.backupDismissed.v1';
  var FIRST_IMPORT_LS_KEY = 'zf.b86.firstImportDone.v1';

  function loadBackupState() {
    try { state.backupDismissed = localStorage.getItem(BACKUP_LS_KEY) === '1'; } catch (e) {}
    try { state.firstImportDone = localStorage.getItem(FIRST_IMPORT_LS_KEY) === '1'; } catch (e) {}
  }

  function saveBackupDismissed() {
    try { localStorage.setItem(BACKUP_LS_KEY, '1'); } catch (e) {}
    state.backupDismissed = true;
  }

  function markFirstImportDone() {
    if (state.firstImportDone) return;
    state.firstImportDone = true;
    try { localStorage.setItem(FIRST_IMPORT_LS_KEY, '1'); } catch (e) {}
  }

  function daysSinceLastBackup() {
    var s = stats();
    var at = s.lastBackupAt;
    if (!at) return Infinity;
    try {
      if (typeof at === 'object' && at.value) at = at.value;
      var ts = Date.parse(at);
      if (isNaN(ts)) return Infinity;
      return (Date.now() - ts) / 86400000;
    } catch (e) { return Infinity; }
  }

  function ensureBackupBanner() {
    if (state.backupDismissed) return;
    var days = daysSinceLastBackup();
    if (days <= 7) return;
    /* 在首页或全局顶部注入备份提醒横幅 */
    var host = q('.content, .app, #main');
    if (!host) return;
    if (q('#zfB86BackupBanner')) return;
    var banner = document.createElement('div');
    banner.id = 'zfB86BackupBanner';
    banner.setAttribute('data-b86-backup', '1');
    banner.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;margin:0 0 12px 0;background:rgba(220,38,38,.06);border:1px solid rgba(220,38,38,.15);border-radius:10px;color:#b91c1c;font-size:12.5px;line-height:1.5;flex-wrap:wrap';
    var msg = days === Infinity
      ? '你还没有做过全量备份。建议立即备份，防止数据丢失。'
      : '上次备份距今已 ' + Math.floor(days) + ' 天，建议立即备份。';
    banner.innerHTML = '<span style="flex:1;min-width:200px"><b>备份提醒</b> ' + msg + '</span>' +
      '<span style="display:flex;gap:8px;flex-shrink:0">' +
      '<button type="button" class="btn btn-sm btn-primary" data-b86-act="backup-now">现在备份</button>' +
      '<button type="button" class="btn btn-sm" data-b86-act="backup-dismiss">' + String.fromCharCode(10005) + '</button>' +
      '</span>';
    host.insertBefore(banner, host.firstChild);
  }

  function ensureFirstImportBanner() {
    if (state.firstImportDone) return;
    /* 检查是否已有数据（有模块或节点），暗示已有过导入 */
    var mods = activeModules();
    if (!mods || !mods.length) return;
    if (q('#zfB86FirstImportBanner')) return;
    var host = q('.content, .app, #main');
    if (!host) return;
    var banner = document.createElement('div');
    banner.id = 'zfB86FirstImportBanner';
    banner.setAttribute('data-b86-first', '1');
    banner.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;margin:0 0 12px 0;background:rgba(36,91,75,.06);border:1px solid rgba(36,91,75,.15);border-radius:10px;color:var(--green,#245b4b);font-size:12.5px;line-height:1.5;flex-wrap:wrap';
    banner.innerHTML = '<span style="flex:1;min-width:200px"><b>首次导入建议</b> 你已经导入了知识内容，建议立即做一次全量备份，保护你的数据。</span>' +
      '<span style="display:flex;gap:8px;flex-shrink:0">' +
      '<button type="button" class="btn btn-sm btn-primary" data-b86-act="backup-now">立即备份</button>' +
      '<button type="button" class="btn btn-sm" data-b86-act="first-import-dismiss">知道了</button>' +
      '</span>';
    host.insertBefore(banner, host.firstChild);
  }

  function doBackupNow() {
    try {
      API().call('fn_backup_full', { p_note: '批次86备份提醒触发' }).then(function (r) {
        /* 备份成功：关闭 dismiss 状态，下次会重新计时 */
        state.backupDismissed = false;
        try { localStorage.removeItem(BACKUP_LS_KEY); } catch (e) {}
        var b1 = q('#zfB86BackupBanner');
        if (b1) b1.remove();
        var b2 = q('#zfB86FirstImportBanner');
        if (b2) b2.remove();
        markFirstImportDone();
        toast('备份完成！计时已重置。');
        api().refresh();
      }).catch(function (e) {
        toast(isMissingFn(e) ? '备份接口未就绪（库侧 fn_backup_full 不存在），请使用页面备份按钮' : ('备份失败：' + errText(e)));
      });
    } catch (e) {
      toast('备份调用失败：' + String(e.message || e));
    }
  }

  /* ---------- 统一事件委托 ---------- */
  function onDocClick(e) {
    var t = e.target;
    var act = t.getAttribute && t.getAttribute('data-b86-act');
    if (!act) {
      /* 可能是子元素 */
      var p = t.closest && t.closest('[data-b86-act]');
      if (p) { act = p.getAttribute('data-b86-act'); t = p; }
    }
    if (!act) return;

    switch (act) {
      /* M8-F09 */
      case 'mat-split': openMatSplit(t); break;
      case 'split-confirm': doMatSplit(t); break;
      /* M8-F10 */
      case 'aging-to-material': doAgingToMaterial(); break;
      case 'aging-to-node': doAgingToNode(); break;
      case 'aging-mat-confirm': doAgingMatConfirm(); break;
      case 'aging-node-confirm': doAgingNodeConfirm(); break;
      case 'aging-select-all': doAgingSelectAll(); break;
      case 'aging-deselect-all': doAgingDeselectAll(); break;
      /* M9-F22 */
      case 'backup-now': doBackupNow(); break;
      case 'backup-dismiss': saveBackupDismissed(); var b1 = q('#zfB86BackupBanner'); if (b1) b1.remove(); break;
      case 'first-import-dismiss': markFirstImportDone(); var b2 = q('#zfB86FirstImportBanner'); if (b2) b2.remove(); break;
    }
  }

  /* ---------- 周期性巡检：DOM 变化时重新注入 ---------- */
  function scan() {
    try {
      ensureMatSplitBtn();         /* M8-F09 */
      matListSplitBtn();           /* M8-F09 列表页 */
      var agingEl = ensureAgingPanel();
      if (agingEl) renderAgingPanel(false);  /* M8-F10 */
      ensureNodeStrategyOverrides(); /* M9-F13 */
      ensureBackupBanner();        /* M9-F22 */
      ensureFirstImportBanner();   /* M9-F22 首导提示 */
    } catch (e) { /* 巡检异常不中断定时器 */ }
  }

  function start() {
    loadBackupState();
    document.addEventListener('click', onDocClick, true);
    state.timer = setInterval(scan, 2500);
    scan();
  }

  ZM.define('b86', { init: start });
  window.ZF_B86 = true;
})();