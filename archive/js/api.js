/* 业务接口层：页面只调用这里，不直接拼 SQL/表名散落各处。
   v3.2 口径：
   - 区块正文只从视图 v_blocks 读，敏感段落一律 content=null（表列选择权限已收回，直查也拿不到）；
   - 「本次查看」走 fn_block_reveal（服务端动作 + events 留痕），刷新即回到占位；
   - 区块写入走 fn_block_save / fn_block_create，前端没有 blocks 的表级写权限；
   - 导出、备份、版本详情都由服务端函数生成，敏感正文在服务端就被排除。 */
(function (root) {
  'use strict';

  var P = root.TemplateParser;

  function fmtBytes(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(2) + ' MB';
  }

  function dedupeSentences(text) {
    var parts = String(text || '').split(/(?<=[。！？!?\n])/).map(function (s) { return s.trim(); });
    var out = [];
    parts.forEach(function (s) {
      if (!s) return;
      if (out.length && out[out.length - 1] === s) return;   // 相邻重复句直接丢弃
      if (out.join('').endsWith(s)) return;                  // 末尾重复整句丢弃
      out.push(s);
    });
    return out.join('');
  }

  function snippet(text, q, len) {
    len = len || 70;
    var clean = dedupeSentences(String(text || '').replace(/\s+/g, ' '));
    if (!clean) return '';
    var i = clean.toLowerCase().indexOf(String(q || '').toLowerCase());
    if (i < 0) return clean.slice(0, len);
    var start = Math.max(0, i - 20);
    return (start > 0 ? '…' : '') + clean.slice(start, start + len) + (clean.length > start + len ? '…' : '');
  }

  /* 标签输入：允许 全角竖线 / 逗号 / 顿号 / 空白 混用，去重去空 */
  function parseTags(text) {
    var raw = String(text || '')
      .split(/[｜|,，、;；\s]+/)
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
    var out = [];
    raw.forEach(function (t) { if (out.indexOf(t) < 0) out.push(t); });
    return out;
  }

  var API = {
    fmtBytes: fmtBytes,
    dedupeSentences: dedupeSentences,
    snippet: snippet,
    parseTags: parseTags,

    /* ---------- 统计 ---------- */
    stats: function () { return SB.rpc('fn_stats'); },

    /* 当前库结构版本（首页提示用：低于 3.2 说明迁移没跑） */
    schemaVersion: function () {
      return SB.table('config', "select=value&key=eq.schema_version").then(function (rows) {
        var v = rows && rows[0] && rows[0].value;
        return String(v === null || v === undefined ? '' : v).replace(/"/g, '');
      });
    },

    /* ---------- 模块 ---------- */
    modules: function () {
      return SB.table('v_module_stats', 'select=*&order=sort_index.asc');
    },
    createModule: function (payload) {
      return SB.insert('modules', [{
        name: payload.name, intro: payload.intro || null, note: payload.note || null,
        sort_index: payload.sortIndex || 0
      }]);
    },
    renameModule: function (id, patch) {
      return SB.update('modules', 'id=eq.' + id,
        { name: patch.name, intro: patch.intro, note: patch.note, updated_at: new Date().toISOString() },
        true);
    },
    reorderModules: function (ids) { return SB.rpc('fn_module_reorder', { p_ids: ids }); },
    archiveModule: function (id, archived) {
      return SB.update('modules', 'id=eq.' + id,
        { archived_at: archived ? new Date().toISOString() : null }, true);
    },
    moduleImpact: function (id) { return SB.rpc('fn_module_impact', { p_module: id }); },
    deleteModule: function (id) { return SB.rpc('fn_module_delete', { p_module: id }); },

    /* ---------- 节点与区块 ---------- */
    nodes: function (moduleId) {
      var q = 'select=*&deleted_at=is.null&order=sort_index.asc';
      if (moduleId) q += '&module_id=eq.' + moduleId;
      return SB.table('nodes', q);
    },
    allNodes: function () {
      return SB.table('nodes',
        'select=id,module_id,parent_id,number,title,status,mastery,tags,deleted_at,module:modules(name)' +
        '&deleted_at=is.null&order=number.asc');
    },
    node: function (id) {
      return SB.table('nodes', 'select=*,module:modules(id,name)&id=eq.' + id).then(function (r) { return r[0]; });
    },
    createNode: function (payload) {
      return SB.insert('nodes', [{
        module_id: payload.moduleId, parent_id: payload.parentId || null,
        number: payload.number || null, title: payload.title,
        status: payload.status || '未整理', sort_index: payload.sortIndex || 0,
        tags: payload.tags || []
      }], '*');
    },
    updateNode: function (id, patch) {
      patch.updated_at = new Date().toISOString();
      return SB.update('nodes', 'id=eq.' + id, patch, true);
    },
    saveNodeTags: function (id, tags) {
      return API.updateNode(id, { tags: tags || [] });
    },
    restoreNode: function (id) {
      return SB.update('nodes', 'id=eq.' + id, { deleted_at: null }, true);
    },
    trashNodes: function () {
      return SB.table('nodes', 'select=id,title,number,module_id,deleted_at&deleted_at=not.is.null&order=deleted_at.desc');
    },

    /* 区块：一律读视图，敏感段落正文由视图置 null（不是前端藏起来） */
    blocks: function (nodeId) {
      return SB.table('v_blocks', 'select=*&node_id=eq.' + nodeId + '&order=sort_index.asc');
    },
    /* 「本次查看」：唯一的取正文通道，服务端写 events */
    revealBlock: function (blockId) {
      return SB.rpc('fn_block_reveal', { p_block: blockId });
    },
    setBlockSensitive: function (blockId, sensitive) {
      return SB.rpc('fn_block_set_sensitive', { p_block: blockId, p_sensitive: !!sensitive });
    },
    saveBlock: function (blockId, content, hash) {
      return SB.rpc('fn_block_save', {
        p_block: blockId, p_content: content, p_content_hash: hash || null
      });
    },
    createBlock: function (nodeId, payload) {
      return SB.rpc('fn_block_create', {
        p_node: nodeId,
        p_type: payload.type,
        p_title: payload.title || null,
        p_content: payload.content || '',
        p_sensitive: !!payload.sensitive
      });
    },

    /* ---------- 关联 ---------- */
    relationsFor: function (nodeId) { return SB.rpc('fn_relations_for', { p_node: nodeId }); },
    createRelation: function (payload) {
      return SB.insert('relations', [{
        from_node: payload.fromNode, to_node: payload.toNode,
        type: payload.type, note: payload.note || ''
      }], '*');
    },
    createPendingLink: function (payload) {
      return SB.insert('pending_links', [{
        from_node: payload.fromNode, target_text: payload.targetText,
        type: payload.type, note: payload.note || ''
      }], '*');
    },
    pendingLinks: function () {
      return SB.table('pending_links',
        'select=*,from:from_node(id,title,number)&activated_relation_id=is.null');
    },
    activatePendingLink: function (link, toNode) {
      return SB.insert('relations', [{
        from_node: link.from_node, to_node: toNode, type: link.type, note: link.note || ''
      }], '*').then(function (rows) {
        return SB.update('pending_links', 'id=eq.' + link.id,
          { activated_relation_id: rows[0].id }, true).then(function () { return rows[0]; });
      });
    },

    /* ---------- 待确认：清单与计数同源 ---------- */
    pendingList: function () { return SB.rpc('fn_pending_list'); },
    /* item 为清单里的条目：有 id 走 fn_pending_resolve；状态位条目（id=null）走 fn_pending_resolve_node */
    resolvePending: function (item) {
      if (item && typeof item === 'object') {
        if (item.id) return SB.rpc('fn_pending_resolve', { p_item: item.id });
        if (item.nodeId) return SB.rpc('fn_pending_resolve_node', { p_node: item.nodeId });
        return Promise.reject(new Error('该条目既没有 id 也没有 nodeId，无法定位'));
      }
      return SB.rpc('fn_pending_resolve', { p_item: item });
    },

    /* ---------- 资料：同一套敏感口径 ---------- */
    materials: function () { return SB.table('v_materials', 'select=*&order=created_at.desc'); },
    revealMaterial: function (id) { return SB.rpc('fn_material_reveal', { p_id: id }); },

    /* ---------- 导入 ---------- */
    buildPreview: async function (text, opts) {
      var parsed = P.parseTemplate(text, { moduleName: opts && opts.moduleName });
      var mods = await API.modules();
      var existing = await API.allNodes();
      var newModules = [];
      var moduleTargetId = opts && opts.moduleId ? opts.moduleId : null;

      parsed.modules.forEach(function (m) {
        var hit = mods.filter(function (x) { return x.name === m.name; })[0];
        if (hit) moduleTargetId = hit.id;
        else newModules.push(m);
      });

      var ops = [];
      var nodeByNumber = {};
      existing.forEach(function (n) { if (n.number) nodeByNumber[n.module_id + '|' + n.number] = n; });

      var newNodes = 0, updateNodes = 0, blockWrites = 0, tagWrites = 0, sensitiveBlocks = 0;
      parsed.nodes.forEach(function (n) {
        var matched = null;
        if (n.number && moduleTargetId) matched = nodeByNumber[moduleTargetId + '|' + n.number] || null;
        if (!matched && n.title && moduleTargetId) {
          matched = existing.filter(function (e) {
            return e.module_id === moduleTargetId && e.title === n.title;
          })[0] || null;
        }
        if (matched) updateNodes++; else newNodes++;
        blockWrites += n.blocks.length;
        if (n.tags && n.tags.length) tagWrites++;
        n.blocks.forEach(function (b) { if (b.sensitive) sensitiveBlocks++; });
        ops.push({
          tmp: n.tmp, moduleId: moduleTargetId, moduleTmp: n.moduleTmp,
          parentTmp: n.parentTmp, parentId: matched ? matched.parent_id : null,
          number: n.number, title: n.title, status: n.status,
          tags: n.tags || [],
          mode: matched ? 'update' : 'create',
          targetId: matched ? matched.id : null,
          blocks: n.blocks.map(function (b) {
            return { type: b.type, title: b.title, content: b.content, hash: b.hash, sensitive: !!b.sensitive };
          })
        });
      });

      var relMatches = [], relPending = [];
      parsed.relations.forEach(function (r) {
        var target = existing.filter(function (e) {
          return e.number === r.toText || e.title === r.toText ||
                 ((e.number || '') + ' ' + e.title) === r.toText;
        })[0];
        var item = {
          fromTmp: r.fromTmp, fromId: null, toId: target ? target.id : null,
          toText: r.toText, type: r.type, note: r.note
        };
        if (target) relMatches.push(item); else relPending.push(item);
      });

      return {
        parsed: parsed,
        plan: {
          strategy: (opts && opts.strategy) || 'append',
          createModules: newModules.map(function (m) { return { tmp: m.tmp, name: m.name, intro: m.intro }; }),
          nodeOps: ops,
          relationOps: relMatches.concat(relPending),
          newPending: parsed.unrecognized.map(function (u) { return { text: u.text, reason: u.reason }; }),
          digest: P.hash(text),
          summary: (opts && opts.summary) || ('粘贴导入 · ' + text.length + ' 字符')
        },
        report: {
          modules: newModules.length,
          newNodes: newNodes,
          updateNodes: updateNodes,
          blockWrites: blockWrites,
          tagWrites: tagWrites,
          sensitiveBlocks: sensitiveBlocks,
          relationMatches: relMatches.length,
          relationPending: relPending.length,
          unrecognized: parsed.unrecognized.length,
          templateVersion: parsed.templateVersion,
          sideEffects: {
            rewriteBookmark: !(opts && opts.noBookmark),
            replacedBlocks: (opts && opts.strategy === 'replace') ? blockWrites : 0,
            autoSnapshot: true
          }
        }
      };
    },
    executeImport: function (plan) {
      // 补齐 fromId：新建节点的关联用 tmp 映射，服务端已支持 fromTmp
      return SB.rpc('fn_apply_import', { p_plan: plan });
    },
    batches: function () {
      return SB.rpc('fn_batch_list', { p_limit: 30 }).then(function (r) { return (r && r.items) || []; });
    },
    undoBatch: function (id) { return SB.rpc('fn_batch_undo', { p_batch: id }); },

    /* ---------- 版本：payload 不对前端开放，详情走屏蔽后的视图函数 ---------- */
    versions: function () {
      return SB.rpc('fn_version_list', { p_limit: 50 }).then(function (r) { return (r && r.items) || []; });
    },
    createVersion: function (label, milestone) {
      return SB.rpc('fn_create_version', { p_kind: 'manual', p_label: label || '手动里程碑', p_milestone: !!milestone });
    },
    versionDetail: function (id) { return SB.rpc('fn_version_view', { p_id: id }); },
    rollback: function (id) { return SB.rpc('fn_version_rollback', { p_version_id: id }); },

    /* ---------- 搜索 ---------- */
    search: async function (q, filters) {
      filters = filters || {};
      var enc = encodeURIComponent(q || '');
      var results = { nodes: [], blocks: [], materials: [] };
      if (!q) return results;
      var nodeQuery = 'select=id,module_id,number,title,status,path,tags&deleted_at=is.null' +
        '&or=(title.ilike.*' + enc + '*,number.ilike.*' + enc + '*)';
      if (filters.moduleId) nodeQuery += '&module_id=eq.' + filters.moduleId;
      if (filters.status) nodeQuery += '&status=eq.' + encodeURIComponent(filters.status);
      if (filters.mastery) nodeQuery += '&mastery=eq.' + encodeURIComponent(filters.mastery);
      results.nodes = await SB.table('nodes', nodeQuery);

      /* 正文命中走视图：敏感段落 content 为 null，因此不会被关键词捞出来 */
      results.blocks = await SB.table('v_blocks',
        'select=id,node_id,type,title,content,is_sensitive&content=ilike.*' + enc + '*&limit=50');
      if (results.blocks.length) {
        var ids = results.blocks.map(function (b) { return b.node_id; });
        var rows = await SB.table('nodes',
          'select=id,title,number,status,module_id&id=in.(' + ids.join(',') + ')');
        var map = {};
        rows.forEach(function (n) { map[n.id] = n; });
        results.blocks.forEach(function (b) { b.node = map[b.node_id] || null; });
      }

      results.materials = await SB.table('v_materials',
        'select=id,title,body,is_sensitive&or=(title.ilike.*' + enc + '*,body.ilike.*' + enc + '*)&limit=30');
      return results;
    },

    /* ---------- 导出：服务端生成，敏感正文在服务端就被排除 ---------- */
    exportMarkdown: function (opts) {
      opts = opts || {};
      var p_opts = {
        moduleId: opts.moduleId || '',
        includeMaterials: !!opts.includeMaterials,
        placeholder: true
      };
      return SB.rpc('fn_export', { p_opts: p_opts });
    },

    /* ---------- 备份：下载文件里的敏感正文为 null ---------- */
    backup: function () {
      return SB.rpc('fn_backup').then(function (r) {
        var payload = r.payload;
        var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        var at = r.at;
        return {
          bytes: r.bytes || blob.size,
          at: at,
          maskedBlocks: r.maskedBlocks || 0,
          blob: blob,
          filename: 'knowledge-backup-' + String(at).slice(0, 10) + '.json'
        };
      });
    }
  };

  root.API = API;
})(window);
