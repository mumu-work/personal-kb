/* 知返 · 批次六十三（BUG-156 事件流渲染修复，零 SQL、零 index.html 改动）
   批次七十五 增量（BUG-180 + M5-F12 配套，仍是零 SQL、零 index.html 改动）：
     · OBJ_ZH / classify / label 补齐产库实有对象类：tag/module/pending/material/batch/interview/project，
       标签事件不再落兜底显示成「对象变更『节点·前8位』」——类型标签与实际对象一致、名称完整展示；
     · 兜底分支：非节点对象完整展示 object_id（不再截断成 8 位）；
     · ZF_EV 增导出 nodeName / evNodeId / fmtFull，供 mod-b75 通用事件流水同源复用（不另造渲染）。
   背景：批次60 复验判定 BUG-156 未修复/回退，总览「最近足迹」同款（新发现#2），两处同源。
   根因：批次54c 的 zoIsStatusEvent 用 detail.from/to 判状态事件，而 relation_create / note_update
        的 detail.from/to 是节点 UUID（被误判为状态值 → 行内裸「UUID→UUID」）；
        节点触发器 create/update 的 detail 恒带 status 键（只改标题也混入流水、且没有旧值）。
   方案：window.ZF_EV 一套共用事件渲染——状态变更流水与最近足迹同源调用（禁止各写一份）。
   状态变更流水（#page-snapshots [data-tab-panel-id="events"]）：
     · 只保留状态类事件：node_status / node_mastery / 旧版 action='status' /
       节点触发器 update 且 changed 含 status·mastery（其余 create/update/relation/link 一律不混入）
     · 行内对象名解析：UUID → 节点/关联端点标题；状态行恒显示「旧值 → 新值」
       （触发器行 detail 无旧值：按同节点上一条状态事件的新值推导，推不出显示 —）
     · 触发器 update 与 fn_event_add 的 node_status/node_mastery 同源同改 → 同对象 ±10s 去重，留信息全者
     · 筛选条（运行时注入）：类型（全部/整理状态/掌握状态）+ 节点下拉 + 接线冻结页既有两个日期输入（起始/截止）
   最近足迹（#page-dashboard .activity-list）：仍排除 delete 审计，5 条逐行用 ZF_EV.label 重写，
     动作与对象全部中文化（建立关联/更新关联说明/设置关联属性/保存待连接/新建节点/上传附件…），不裸动作码、不裸 UUID。
   未登录：body.zf-locked 整页隐藏为既有规则，本模块只改文本与行 DOM，不产生任何写请求。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD; if (!ZM) return;
  var U = ZM.u || {};

  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function D() { return (ZM.api && ZM.api.D) || {}; }

  /* ---------- 字段/对象中文化 ---------- */
  var FIELD_ZH = {
    status: '整理状态', mastery: '掌握状态', title: '标题', number: '编号', tags: '标签',
    deletedAt: '回收站', content: '正文', type: '类型', sensitive: '敏感标记', sortIndex: '排序',
    position_note: '位置说明', source_page: '来源页码', bookmark_note: '书签'
  };
  var OBJ_ZH = {
    node: '节点', nodes: '节点', block: '区块', blocks: '区块',
    relation: '关联', relations: '关联', link: '待连接', links: '待连接',
    material: '资料', materials: '资料', attachment: '附件', pending: '待确认',
    config: '系统', module: '模块', modules: '模块',
    /* 批次七十五（BUG-180）：补齐产库实有对象类型，类型标签与实际对象一致 */
    tag: '标签', tags: '标签', interview: '面试', interviews: '面试',
    project: '项目', projects: '项目', batch: '导入批次', batches: '导入批次',
    snapshot: '快照', snapshots: '快照'
  };
  function objZh(ev) { return OBJ_ZH[String(ev && ev.object_type || '').toLowerCase()] || '对象'; }
  function isNodeObj(ev) { var t = String(ev && ev.object_type || '').toLowerCase(); return t === 'node' || t === 'nodes'; }
  function isRelObj(ev) { var t = String(ev && ev.object_type || '').toLowerCase(); return t.indexOf('relation') === 0; }

  /* ---------- detail 解析与名称解析 ---------- */
  function detail(ev) {
    var d = (ev && ev.detail) || {};
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    return d || {};
  }
  function nodeOf(id) {
    if (!id) return null;
    var list = D().nodes || [];
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) return list[i];
    return null;
  }
  /* 节点名：命中给标题；未命中（已删/视图外）给「节点·前8位」明示降级，绝不整段裸 UUID */
  function nodeName(id) {
    var n = nodeOf(id);
    if (n) return n.title || '未命名节点';
    return id ? ('节点·' + String(id).slice(0, 8)) : '未知节点';
  }
  function relationOf(id) {
    if (!id) return null;
    var list = D().relations || [];
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) return list[i];
    return null;
  }
  function evNodeId(ev) {
    var d = detail(ev);
    return ev.object_id || d.nodeId || d.node_id || null;
  }
  function changedList(ev) {
    var c = detail(ev).changed, out = [];
    if (Object.prototype.toString.call(c) === '[object Array]') c.forEach(function (k) { out.push(String(k)); });
    return out;
  }
  function changedZh(ev) {
    return changedList(ev).map(function (k) { return FIELD_ZH[k] || k; });
  }

  /* ---------- 事件分类（状态流水准入的唯一判据） ---------- */
  function classify(ev) {
    var a = String(ev && ev.action || '');
    if (!ev) return 'other';
    if (a === 'node_status' || a === 'status') return 'status';
    if (a === 'node_mastery') return 'mastery';
    if (a === 'update' && isNodeObj(ev)) {
      var ch = changedList(ev);
      if (ch.indexOf('status') >= 0) return 'status';
      if (ch.indexOf('mastery') >= 0) return 'mastery';
      return 'node_update';
    }
    if (a === 'create' && isNodeObj(ev)) return 'node_create';
    if (a.indexOf('link_') === 0) return 'link';        /* 批次六十四：link_create/update/delete 的 object_type 实为 'relation'（fn_event_add('relation',…)），须在 isRelObj 前判定，否则落「关联变更」 */
    if (isRelObj(ev) || a.indexOf('relation_') === 0) return 'relation';
    if (a === 'note_update' || a === 'extra_set') return 'relation';   /* SQL #11：关联说明/属性，object_type='relation' */
    if (a.indexOf('attachment_') === 0) return 'attachment';
    if (a === 'node_open') return 'open';
    if (a.indexOf('node_') === 0) return 'node_meta';
    if (a.indexOf('block_') === 0) return 'block';
    /* 批次七十五（BUG-180）：产库实有的非节点对象类，须在通用 create/update/delete→block 之前拦截 */
    var ot = String(ev && ev.object_type || '').toLowerCase();
    if (ot === 'tag' || ot === 'tags' || a.indexOf('tag_') === 0) return 'tag';
    if (ot === 'module' || ot === 'modules' || a.indexOf('module_') === 0) return 'module';
    if (ot === 'interview' || ot === 'interviews' || a.indexOf('interview_') === 0) return 'interview';
    if (ot === 'project' || ot === 'projects' || a.indexOf('project_') === 0) return 'project';
    if (ot === 'batch' || ot === 'batches' || a.indexOf('batch_') === 0) return 'batch';
    if (ot === 'material' || ot === 'materials' || a.indexOf('material_') === 0) return 'material';
    if (ot === 'pending' || a.indexOf('pending_') === 0 || a === 'inbox_add') return 'pending';
    if (a === 'create' || a === 'update' || a === 'delete') return 'block';   /* 区块触发器三动作 */
    if (a === 'reveal') return 'reveal';
    if (a === 'import') return 'import';
    if (a === 'resolve') return 'resolve';
    return 'other';
  }
  function isFlowEvent(ev) {
    var k = classify(ev);
    return k === 'status' || k === 'mastery';
  }

  /* ---------- 状态值提取（旧→新；触发器行只有新值） ---------- */
  function statusValues(ev, kind) {
    var d = detail(ev), a = String(ev.action || '');
    var from = d.old_status || d.oldStatus || d.from_status || d.fromStatus || '';
    var to = d.new_status || d.newStatus || d.to_status || d.toStatus || '';
    if (a === 'status') {   /* 旧版单写：from/to 即状态值（与 relation 的 UUID 端点无关——relation 已被 classify 拦截） */
      from = from || d.from || '';
      to = to || d.to || d.status || '';
    }
    if (a === 'update') {   /* 节点触发器：detail 恒为新值快照，旧值靠 flowRows 推导 */
      to = (kind === 'mastery') ? (d.mastery || '') : (d.status || '');
      from = '';
    }
    if (!to && (a === 'node_status')) to = d.status || '';
    if (!from && ev.old_status) from = ev.old_status;   /* v_events 列尾派生的旧值列（SQL #10 §4.6） */
    return { from: from, to: to };
  }
  function arrow(from, to) { return (from || '—') + ' → ' + (to || '—'); }

  /* ---------- 流水行集：过滤 + 去重 + 旧值推导 + 名称预解 ---------- */
  function flowRows(events) {
    var list = (events || []).filter(isFlowEvent);
    /* 去重：fn_node_update 一次状态变更同时落 触发器 update + node_status 两行，留信息全的后者 */
    var out = [];
    list.forEach(function (ev) {
      if (String(ev.action) === 'update') {
        var oid = String(ev.object_id || '');
        var t = Date.parse(ev.created_at || '') || 0;
        var dup = list.some(function (o) {
          if (o === ev) return false;
          var oa = String(o.action || '');
          if (oa !== 'node_status' && oa !== 'node_mastery' && oa !== 'status') return false;
          if (String(o.object_id || '') !== oid) return false;
          return Math.abs((Date.parse(o.created_at || '') || 0) - t) <= 10000;
        });
        if (dup) return;
      }
      out.push(ev);
    });
    /* 旧值推导：按时间正序记同节点同类的上一条新值，补给缺旧值的触发器行 */
    var asc = out.slice().sort(function (x, y) {
      return (Date.parse(x.created_at || '') || 0) - (Date.parse(y.created_at || '') || 0);
    });
    var lastTo = {}, derived = {};
    asc.forEach(function (ev) {
      var k = classify(ev);
      var key = String(evNodeId(ev) || '') + '|' + k;
      var v = statusValues(ev, k);
      var dkey = ev.id || (key + '|' + ev.created_at);
      if (String(ev.action) === 'update' && !v.from && lastTo[key]) derived[dkey] = lastTo[key];
      if (v.to) lastTo[key] = v.to;
    });
    return out.map(function (ev) {
      var k = classify(ev);
      var v = statusValues(ev, k);
      if (!v.from) v.from = derived[ev.id || (String(evNodeId(ev) || '') + '|' + k + '|' + ev.created_at)] || '';
      return { ev: ev, kind: k, nodeId: evNodeId(ev), nodeName: nodeName(evNodeId(ev)), from: v.from, to: v.to };
    });
  }
  function rowLabel(r) {
    var field = r.kind === 'mastery' ? '掌握状态' : '整理状态';
    return r.nodeName + '：' + field + ' ' + arrow(r.from, r.to);
  }

  /* ---------- 共用主文案（流水与足迹同源） ---------- */
  function relPair(ev, d) {
    var f = d.from || d.from_node, t = d.to || d.to_node;
    if (!f && !t) {
      var rel = relationOf(ev.object_id);   /* extra_set 的 detail 无端点，按关系 id 反查 */
      if (rel) { f = rel.from_node; t = rel.to_node; }
    }
    if (!f && !t) return '';
    return '：「' + nodeName(f) + '」→「' + nodeName(t) + '」';
  }
  function label(ev) {
    var a = String(ev.action || ''), d = detail(ev), k = classify(ev);
    var nid = evNodeId(ev), name = nodeName(nid);
    if (k === 'status' || k === 'mastery') {
      var v = statusValues(ev, k);
      return name + '：' + (k === 'mastery' ? '掌握状态 ' : '整理状态 ') + arrow(v.from, v.to);
    }
    if (k === 'relation') {
      var tp = d.type ? '（' + d.type + '）' : '';
      var pair = relPair(ev, d);
      if (!tp && !d.type) {
        var rel0 = relationOf(ev.object_id);
        if (rel0 && rel0.type) tp = '（' + rel0.type + '）';
      }
      if (a === 'relation_create') return '建立关联' + pair + tp;
      if (a === 'relation_delete') return '删除关联' + pair + tp;
      if (a === 'note_update') return '更新关联说明' + pair;
      if (a === 'extra_set') return '设置关联属性' + tp + pair;
      return '关联变更' + pair + tp;
    }
    if (k === 'link') {
      var tgt = d.targetText || d.target_text || '';
      var head = a === 'link_update' ? '更新待连接：' : (a === 'link_delete' ? '删除待连接：' : '保存待连接：'); /* 批次六十四：link_delete 足迹文案 */
      return head + '「' + nodeName(d.from) + '」→「' + (tgt || '未命名对象') + '」';
    }
    if (k === 'node_create') return '新建节点「' + (d.title || name) + '」';
    if (k === 'node_update') {
      if (a === 'node_update') return '更新节点「' + name + '」信息（标题/编号）';
      var ch = changedZh(ev);
      return '更新节点「' + name + '」' + (ch.length ? '（改：' + ch.join('、') + '）' : '');
    }
    if (k === 'node_meta') {
      var mmap = {
        node_bookmark: '更新书签', node_tags: '更新标签', node_position_note: '更新位置说明',
        node_source_page: '更新来源页码', node_trash: '节点移入回收站', node_restore: '恢复节点'
      };
      return (mmap[a] || '更新节点') + '「' + name + '」';
    }
    if (k === 'open') return '打开节点「' + name + '」';
    if (k === 'block') {
      var bn = d.nodeId ? nodeName(d.nodeId) : (d.node_id ? nodeName(d.node_id) : null);
      var tail = bn ? ' · 节点「' + bn + '」' : '';
      var bt = d.type ? '（' + d.type + '）' : '';
      if (a === 'create') return '新建区块' + bt + tail;
      if (a === 'delete') return '删除区块' + bt + tail;
      if (a === 'update') {
        var ch2 = changedZh(ev);
        return '更新区块' + bt + tail + (ch2.length ? '（改：' + ch2.join('、') + '）' : '');
      }
      if (a === 'block_rename' && (d.old || d['new'])) return '区块改名：' + (d.old || '—') + ' → ' + (d['new'] || '—') + tail;
      var bmap = { block_rename: '区块改名', block_delete: '删除区块', block_restore: '恢复区块', block_move: '移动区块', block_hash_restore: '恢复区块内容' };
      return (bmap[a] || '区块变更') + tail;
    }
    if (k === 'attachment') {
      var an = d.nodeId ? nodeName(d.nodeId) : null;
      var amap = { attachment_add: '上传附件', attachment_delete: '删除附件', attachment_link: '附件挂入节点', attachment_detach: '附件移出节点' };
      var al = amap[a] || '附件变更';
      var at = d.title || d.fileName || '';
      if (at) al += '「' + at + '」';
      if (an) al += ' · 节点「' + an + '」';
      return al;
    }
    if (k === 'reveal') return '敏感区块揭示留痕';
    if (k === 'import') return '导入写入批次';
    if (k === 'resolve') return '确认待办条目';
    if (a === 'template_version_set') return '切换模板版本';
    /* 批次七十五（BUG-180）：标签/模块/待办/资料/批次/面试/项目的中文可读动作，对象名取自 detail，绝不截断 */
    if (k === 'tag') {
      var tname = d.name || d.newName || d.fromName || '';
      if (a === 'tag_rename') return '标签改名：「' + (d.oldName || '—') + '」→「' + (d.newName || '—') + '」' + (d.nodesUpdated != null ? '（影响 ' + d.nodesUpdated + ' 个节点）' : '');
      if (a === 'tag_merge') return '合并标签：「' + (d.fromName || '—') + '」并入「' + (d.toName || '—') + '」' + (d.nodesUpdated != null ? '（影响 ' + d.nodesUpdated + ' 个节点）' : '');
      if (a === 'tag_delete') return '删除标签「' + tname + '」' + (d.nodesDetached ? '（' + d.nodesDetached + ' 个节点已解绑）' : '');
      if (a === 'tag_create') return '新建标签「' + tname + '」';
      if (a === 'tag_upsert') return '保存标签「' + tname + '」';
      return '标签变更「' + tname + '」';
    }
    if (k === 'module') {
      var mname = d.name || d.module || d.module_name || '';
      if (a === 'module_archive') return (d.archived === false ? '取消归档模块「' : '归档模块「') + mname + '」';
      return '模块变更' + (mname ? '「' + mname + '」' : '');
    }
    if (k === 'pending') {
      var pmap = { inbox_add: '收件箱新增待办', pending_convert: '待办转为节点', reopen: '重新打开待办', delete: '删除待办条目', resolve: '确认待办条目' };
      var ptext = d.text || d.targetText || d.target_text || d.title || d.name || '';
      return (pmap[a] || '待办变更') + (ptext ? '「' + ptext + '」' : '');
    }
    if (k === 'material') {
      var mt = d.name || d.title || '';
      return (a === 'material_create' ? '新增资料' : '资料变更') + (mt ? '「' + mt + '」' : '');
    }
    if (k === 'batch') return a === 'batch_template_set' ? '设置批次模板' : '导入批次变更';
    if (k === 'interview') {
      var imap = {
        interview_session_create: '新建面试记录', interview_question_create: '新增面试问题',
        interview_question_update: '更新面试问题', interview_answer_create: '填写面试回答',
        interview_standard_set: '设置标准答案'
      };
      return imap[a] || '面试记录变更';
    }
    if (k === 'project') {
      var pjmap = {
        project_create: '新建项目', project_trash: '项目移入回收站',
        project_result_create: '新增项目结果', project_landing_change: '变更落地边界'
      };
      var pjt = d.name || d.title || '';
      return (pjmap[a] || '项目变更') + (pjt ? '「' + pjt + '」' : '');
    }
    /* 兜底：对象中文化 + 可解析名称，绝不输出裸动作码拼接与裸 UUID；
       批次七十五（BUG-180）：非节点对象不再按节点名截断成 8 位，完整展示对象标识 */
    var nid2 = evNodeId(ev);
    if (isNodeObj(ev)) return objZh(ev) + '变更' + (nid2 ? '「' + nodeName(nid2) + '」' : '');
    var named = d.name || d.title || d.newName || d.fromName || '';
    if (named) return objZh(ev) + '变更「' + named + '」';
    return objZh(ev) + '变更' + (ev.object_id ? '「' + String(ev.object_id) + '」' : '');
  }

  /* ---------- 时间 ---------- */
  function pad(x) { return (x < 10 ? '0' : '') + x; }
  function fmtFull(iso) {
    var t = new Date(iso);
    if (isNaN(t.getTime())) return '';
    return t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate()) + ' ' + pad(t.getHours()) + ':' + pad(t.getMinutes());
  }
  function fmtDayTime(iso) {
    var t = new Date(iso);
    if (isNaN(t.getTime())) return { day: '', time: '' };
    var now = new Date();
    var day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var t0 = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
    var diff = Math.round((day0 - t0) / 86400000);
    var day = diff === 0 ? '今天' : diff === 1 ? '昨天' : (t.getMonth() + 1) + ' 月 ' + t.getDate() + ' 日';
    return { day: day, time: pad(t.getHours()) + ':' + pad(t.getMinutes()) };
  }

  /* ================= 状态变更流水 ================= */
  var filt = { type: '', node: '', from: '', to: '' };   /* 会话内选择，不落存储 */

  function flowSec() {
    var panel = q('#page-snapshots [data-tab-panel-id="events"]') || q('[data-tab-panel-id="events"]');
    if (!panel) return null;
    return q('section', panel) || panel;
  }
  function ensureStyle() {
    if (!U.style) return;
    U.style('zfIt18Style', [
      '.zf18-bar{display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:flex-end}',
      '.zf18-bar select.select{max-width:150px}',
      '.zf18-bar input[type="date"]{max-width:140px}',
      '.zf18-count{font-size:11px;color:var(--muted);white-space:nowrap}',
      '@media(max-width:720px){.zf18-bar{justify-content:flex-start}.zf18-bar select.select,.zf18-bar input[type="date"]{max-width:46vw}}'
    ]);
  }
  function ensureBar(sec) {
    var head = q('.section-head', sec);
    if (!head) return null;
    var host = head.lastElementChild;
    var bar = q('#zfFlowFilter', head);
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'zfFlowFilter';
      bar.className = 'zf18-bar';
      if (host && host !== bar) {
        host.classList.add('zf18-bar-host');
        host.parentNode.insertBefore(bar, host);
        /* 把冻结页既有两个日期输入收进筛选条并接线（占位静态值清掉，否则默认过滤为空） */
        var dis = qa('input[type="date"]', host);
        dis.forEach(function (di, i) {
          if (!di.dataset.zf18) {
            di.dataset.zf18 = '1';
            di.value = '';
            di.title = i === 0 ? '起始日期' : '截止日期';
            di.addEventListener('change', function () {
              var v0 = dateInputs(head)[0], v1 = dateInputs(head)[1];
              filt.from = v0 && v0.value ? v0.value : '';
              filt.to = v1 && v1.value ? v1.value : '';
              paintFlow();
            });
          }
          bar.appendChild(di);
        });
        if (!host.children.length) host.remove();
      } else {
        head.appendChild(bar);
      }
      var typeSel = document.createElement('select');
      typeSel.className = 'select';
      typeSel.id = 'zfFlowType';
      typeSel.title = '状态类型';
      typeSel.innerHTML = '<option value="">全部状态类</option><option value="status">仅整理状态</option><option value="mastery">仅掌握状态</option>';
      typeSel.addEventListener('change', function () { filt.type = typeSel.value; paintFlow(); });
      var nodeSel = document.createElement('select');
      nodeSel.className = 'select';
      nodeSel.id = 'zfFlowNode';
      nodeSel.title = '按节点筛选';
      nodeSel.addEventListener('change', function () { filt.node = nodeSel.value; paintFlow(); });
      var cnt = document.createElement('span');
      cnt.className = 'zf18-count';
      cnt.id = 'zfFlowCount';
      bar.insertBefore(nodeSel, bar.firstChild);
      bar.insertBefore(typeSel, bar.firstChild);
      bar.appendChild(cnt);
    }
    return bar;
  }
  function dateInputs(head) { return qa('input[type="date"]', head); }

  function paintFlow() {
    var sec = flowSec();
    if (!sec) return;
    ensureStyle();
    var bar = ensureBar(sec);
    var rows = flowRows(D().events || []);
    /* 节点下拉按当前流水行集重建（保留选择） */
    if (bar) {
      var nodeSel = q('#zfFlowNode', bar);
      if (nodeSel) {
        var seen = {}, opts = [];
        rows.forEach(function (r) {
          var k = String(r.nodeId || '');
          if (!k || seen[k]) return;
          seen[k] = 1; opts.push({ id: k, name: r.nodeName });
        });
        var cur = filt.node;
        nodeSel.innerHTML = '<option value="">全部节点</option>';
        opts.forEach(function (o) {
          var op = document.createElement('option');
          op.value = o.id; op.textContent = o.name;
          nodeSel.appendChild(op);
        });
        nodeSel.value = cur;
        if (nodeSel.value !== cur) { filt.node = ''; nodeSel.value = ''; }
      }
    }
    /* 日期区间：起 > 止 时静默互换 */
    var fFrom = filt.from, fTo = filt.to;
    if (fFrom && fTo && fFrom > fTo) { var tmp = fFrom; fFrom = fTo; fTo = tmp; }
    var filtered = rows.filter(function (r) {
      if (filt.type === 'status' && r.kind !== 'status') return false;
      if (filt.type === 'mastery' && r.kind !== 'mastery') return false;
      if (filt.node && String(r.nodeId) !== String(filt.node)) return false;
      var t = Date.parse(r.ev.created_at || '') || 0;
      if (fFrom && t < Date.parse(fFrom + 'T00:00:00')) return false;
      if (fTo && t > Date.parse(fTo + 'T23:59:59')) return false;
      return true;
    });
    /* 重绘：清掉冻结页静态行 / app.js 遗产行 / 本模块旧行 / 旧空态，再按筛选结果重建 */
    qa('.event-row', sec).forEach(function (x) { x.remove(); });
    var oldEmpty = q('#zfFlowEmpty', sec);
    if (oldEmpty) oldEmpty.remove();
    var show = filtered.slice(0, 50);
    show.forEach(function (r) {
      var el = document.createElement('div');
      el.className = 'event-row zf18-row';
      var dt = fmtDayTime(r.ev.created_at);
      var et = document.createElement('span');
      et.className = 'event-time';
      et.textContent = dt.day;
      if (dt.time) {
        et.appendChild(document.createElement('br'));
        et.appendChild(document.createTextNode(dt.time));
      }
      var copy = document.createElement('div');
      copy.className = 'event-copy';
      var st = document.createElement('strong');
      st.textContent = rowLabel(r);
      var sm = document.createElement('small');
      sm.textContent = objZh(r.ev) + ' · ' + fmtFull(r.ev.created_at);
      copy.appendChild(st); copy.appendChild(sm);
      el.appendChild(et); el.appendChild(copy);
      sec.appendChild(el);
    });
    if (!show.length) {
      var note = document.createElement('div');
      note.className = 'position-note';
      note.id = 'zfFlowEmpty';
      /* 批352（BUG-296）：空态不得在「窗口非全量」时断言「暂无状态变更记录」——
         状态类事件在库中密度低（实测最近一条状态事件落在倒序第 548 位），
         默认窗口（现 200 条）内可能一条都没有；此时必须说清是窗口口径，
         并把「加载更早 200 条」入口直接摆到空态里，别让用户以为库里没有记录。 */
      var b205 = (window.ZF_B205 && typeof window.ZF_B205.probe === 'function') ? window.ZF_B205.probe() : null;
      var atEnd = b205 ? !!b205.atEnd : null;
      var winSize = (D().events || []).length;
      if (rows.length) {
        note.innerHTML = '<span><strong>当前筛选无匹配</strong> 调整节点、状态类型或日期区间后再看。</span>';
      } else if (atEnd === true) {
        note.innerHTML = '<span><strong>暂无状态变更记录</strong> 节点整理状态的每次变更（含旧值 → 新值）都会记入本流水；写入、打开等其它事件不在此展示。</span>';
      } else {
        note.innerHTML = '<span><strong>当前窗口内没有状态变更记录</strong> 已载入最近 ' + winSize
          + ' 条事件（状态类事件在库中密度较低）。点下面的「加载更早 200 条」继续向前翻，或用节点 / 状态类型 / 日期区间缩小范围。</span>';
        var more = document.createElement('button');
        more.type = 'button';
        more.className = 'mini-btn';
        more.style.margin = '8px 0 0';
        more.textContent = '加载更早 200 条';
        more.addEventListener('click', function () {
          try {
            if (window.ZF_B205 && typeof window.ZF_B205.loadOlder === 'function') window.ZF_B205.loadOlder();
          } catch (e) { console.error(e); }
        });
        note.appendChild(more);
      }
      sec.appendChild(note);
    }
    if (bar) {
      var cnt = q('#zfFlowCount', bar);
      if (cnt) {
        var tail = '';
        try {
          var pb = (window.ZF_B205 && typeof window.ZF_B205.probe === 'function') ? window.ZF_B205.probe() : null;
          if (pb && pb.atEnd === false) tail = '（当前窗口 ' + ((D().events || []).length) + ' 条事件，可继续向前翻）';
        } catch (e) {}
        cnt.textContent = filtered.length === rows.length
          ? ('共 ' + filtered.length + ' 条' + tail)
          : ('筛出 ' + filtered.length + ' / 共 ' + rows.length + ' 条' + tail);
      }
    }
  }

  /* ================= 总览最近足迹 ================= */
  /* M3-F16（QA批次97）：连续相同排序事件去重——同对象连续多条 sortIndex 变更，
     只保留第一条（±10s 窗口内同 object_id + 同 changed 字段含 sortIndex）。 */
  function dedupSortConsecutive(events) {
    if (!events || events.length < 2) return events;
    /* BUG-194（批234）：旧实现只与"上一条已保留行"比较，同 object_id 的重复排序事件一旦被别的对象的行
       隔开就漏过去重（验收口径是「同 object_id ±10s 只显首条」，不要求相邻）。
       改为按 object_id 维护锚点 lastKept：锚点与当前行同对象、时间差 ≤10s、且两者都是纯 sortIndex 变更时丢弃当前行。 */
    var out = [];
    var lastKept = Object.create(null);
    for (var i = 0; i < events.length; i++) {
      var cur = events[i];
      var oid = String(cur.object_id || '');
      var tCur = Date.parse(cur.created_at || '') || 0;
      var chCur = changedList(cur);
      var anchor = lastKept[oid];
      if (anchor && Math.abs(tCur - anchor.t) <= 10000 &&
          anchor.ch.length === 1 && chCur.length === 1 &&
          anchor.ch[0] === 'sortIndex' && chCur[0] === 'sortIndex') {
        /* 同对象 ±10s 内的纯排序重复事件——只保留第一条（非相邻同样生效） */
        continue;
      }
      out.push(cur);
      lastKept[oid] = { t: tCur, ch: chCur };
    }
    return out;
  }
  function paintFeed() {
    var act = q('#page-dashboard .activity-list');
    if (!act) return;
    var feed = dedupSortConsecutive((D().events || []).filter(function (ev) { return ev.action !== 'delete'; }));
    if (!feed.length) return;
    var items = qa('.activity-item', act);
    feed.slice(0, 5).forEach(function (ev, i) {
      var el = items[i];
      if (!el) return;
      var copy = q('.activity-copy', el) || el;
      var span = q('span', copy), small = q('small', copy);
      if (span) span.textContent = label(ev);
      if (small) {
        var w = ZM.api.when ? ZM.api.when(ev.created_at) : fmtFull(ev.created_at);
        small.textContent = w + ' · ' + objZh(ev);
      }
    });
  }

  /* ---------- 对外探针与共用渲染函数（两处同源的唯一实现） ---------- */
  var ZF_EV = {
    version: 'b75', st: 'OK',
    detail: detail, classify: classify, isFlowEvent: isFlowEvent,
    flowRows: flowRows, label: label, rowLabel: rowLabel, objZh: objZh,
    paintFeed: paintFeed, paintFlow: paintFlow,
    /* 批次七十五：通用事件流水（mod-b75）同源复用所需的解析函数 */
    nodeName: nodeName, evNodeId: evNodeId, fmtFull: fmtFull,
    _filt: filt
  };
  window.ZF_EV = ZF_EV;

  ZM.define('it18', {
    init: function () {
      ZM.on('render', function () {
        try { paintFeed(); } catch (e) { console.error('[mod:it18] feed', e); }
        try { paintFlow(); } catch (e) { console.error('[mod:it18] flow', e); }
      });
    }
  });
})();
