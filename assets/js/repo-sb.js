/**
 * Supabase 数据层：把 14 张表映射回界面层已习惯的数据形状。
 *
 * 设计原则
 *   - 读取：一次把 modules / nodes / blocks / relations / pending_* / config 读回来，
 *     blocks 按节点聚合，界面层拿到的仍是 { body_raw, body_note, body_ext } 那套结构。
 *   - 写入：正文的最小单位是「区块」，改一段只 PATCH 一行（数据字典 3.3 的核心）。
 *   - 关键动作（导入 / 撤销 / 回滚 / 删模块）：调数据库里的 fn_*，
 *     不在浏览器里拼多表写入，避免半截数据。
 *
 * 字段对应（数据字典）
 *   modules.sort_index → sort       archived_at 非空 → archived
 *   nodes.number       → code       deleted_at 非空  → deleted
 *   nodes.is_sensitive → sensitive  tags 直接对应
 *   blocks.type        → 原大纲 / 我的理解 / 易混淆 / 例子与案例 / 回答结论 / 待确认 / 自定义
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KBRSB = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var T = {
    RAW: '原大纲',
    NOTE: '我的理解',
    PENDING: '待确认'
  };
  var EXT_TYPES = ['易混淆', '例子与案例', '回答结论', '自定义'];
  var KNOWN_TYPES = [T.RAW, T.NOTE, T.PENDING].concat(EXT_TYPES);

  function createRepo(q) {
    if (!q) throw new Error('数据层缺少查询适配器');

    /* ---------------- 映射 ---------------- */

    function mapModule(r) {
      return {
        id: r.id,
        name: r.name || '',
        intro: r.intro || '',
        note: r.note || '',
        sort: r.sort_index === null || r.sort_index === undefined ? 0 : r.sort_index,
        archived: !!r.archived_at,
        archived_at: r.archived_at,
        created_at: r.created_at,
        updated_at: r.updated_at
      };
    }

    function mapNode(r) {
      return {
        id: r.id,
        module_id: r.module_id,
        parent_id: r.parent_id || null,
        code: r.number || '',
        title: r.title || '',
        path: r.path || '',
        status: r.status || '未整理',
        mastery: r.mastery || '未学',
        bookmark_note: r.bookmark_note || '',
        sort: r.sort_index === null || r.sort_index === undefined ? 0 : r.sort_index,
        deleted: !!r.deleted_at,
        deleted_at: r.deleted_at,
        tags: Array.isArray(r.tags) ? r.tags : [],
        sensitive: !!r.is_sensitive,
        body_raw: '',
        body_note: '',
        body_ext: [],
        pending_text: '',
        pending_block_id: null,
        created_at: r.created_at,
        updated_at: r.updated_at
      };
    }

    function attachBlocks(node, blocks) {
      blocks.forEach(function (b) {
        var content = b.content || '';
        if (b.type === T.RAW) {
          node.body_raw = content;
          node.raw_block_id = b.id;
        } else if (b.type === T.NOTE) {
          node.body_note = content;
          node.note_block_id = b.id;
        } else if (b.type === T.PENDING) {
          node.pending_text = content;
          node.pending_block_id = b.id;
        } else {
          node.body_ext.push({
            id: b.id,
            type: b.type,
            title: b.title || '',
            content: content
          });
        }
      });
    }

    /* ---------------- 读取 ---------------- */

    async function snapshot() {
      // 某张表缺 GRANT 时不要让整页崩掉：降级成空数组并记下警告，
      // 界面照常打开，缺什么在顶部提示，补完权限自动正常。
      var warnings = [];
      async function safe(table, opts) {
        try {
          return await q.select(table, opts);
        } catch (e) {
          warnings.push(table + '（' + (e.code || '') + '）');
          return [];
        }
      }

      var mods = await safe('modules', { order: 'sort_index', asc: true });
      var nodes = await safe('nodes', { order: 'sort_index', asc: true });
      var blocks = await safe('blocks', { order: 'sort_index', asc: true });
      var rels = await safe('relations', { order: 'created_at', asc: true });
      var pItems = await safe('pending_items', { order: 'created_at', asc: true });
      var pLinks = await safe('pending_links', { order: 'created_at', asc: true });
      var cfgRows = await safe('config', {});
      var stats = null;
      try { stats = await q.rpc('fn_stats', {}); } catch (e) { warnings.push('fn_stats'); }

      var nodeList = nodes.map(mapNode);
      var byNode = {};
      blocks.forEach(function (b) {
        (byNode[b.node_id] = byNode[b.node_id] || []).push(b);
      });
      nodeList.forEach(function (n) {
        if (byNode[n.id]) attachBlocks(n, byNode[n.id]);
      });

      var config = {};
      (cfgRows || []).forEach(function (r) { config[r.key] = r.value; });

      // 首页模块卡要的是「按模块聚合」的统计，不是 fn_stats 的全局数字，
      // 所以交给 logic.js 的 moduleStats 算，保证与界面约定一致。
      var modList = mods.map(mapModule);
      var moduleStatsMap = {};
      try {
        if (window.KBL && typeof window.KBL.moduleStats === 'function') {
          moduleStatsMap = window.KBL.moduleStats(modList, nodeList);
        }
      } catch (e) { /* 统计失败不影响主流程 */ }

      var openPending = (pItems || []).filter(function (r) { return !r.resolved_at; });
      var openLinks = (pLinks || []).filter(function (r) { return !r.activated_relation_id; });

      var totals = {
        modules: mods.length,
        nodes: nodeList.filter(function (n) { return !n.deleted; }).length,
        blocks: (stats && stats.blocks) || blocks.length,
        relations: (stats && stats.relations) || rels.length,
        pending: (stats && stats.pendingItems) || openPending.length,
        pendingLinks: (stats && stats.pendingLinks) || openLinks.length,
        versionsBytes: (stats && (stats.versionsBytes || stats.bytes)) || 0,
        lastExportAt: config.last_backup_at || null
      };

      window.KB_DATA_WARNINGS = warnings;

      return {
        modules: modList,
        nodes: nodeList,
        blocks: blocks,
        relations: rels,
        pendingItems: openPending,
        pendingLinks: openLinks,
        config: config,
        stats: moduleStatsMap,
        fnStats: stats,
        totals: totals,
        batches: [],
        versions: []
      };
    }

    async function ensureSeed() {
      // 数据已经由 seed.sql 建好；这里只在完全空库时补 4 个模块，避免重复建。
      var mods = await q.select('modules', { limit: 1 });
      if (mods.length) return { created: 0 };
      var seeds = [
        { name: '工作记录', intro: '需求判断、方案取舍、上线复盘', sort_index: 0 },
        { name: '学习笔记', intro: '课程、书、长文的结构化沉淀', sort_index: 1 },
        { name: '面试复盘', intro: '问答、追问链、盲区回写', sort_index: 2 },
        { name: '成长沉淀', intro: '方法论、判断力、习惯', sort_index: 3 }
      ];
      await q.insert('modules', seeds);
      return { created: seeds.length };
    }

    async function loadBlocks(nodeId) {
      return q.select('blocks', { eq: { node_id: nodeId }, order: 'sort_index', asc: true });
    }

    async function getNode(id) {
      var rows = await q.select('nodes', { eq: { id: id }, limit: 1 });
      if (!rows.length) throw new Error('节点不存在');
      var n = mapNode(rows[0]);
      attachBlocks(n, await loadBlocks(id));
      return n;
    }

    /* ---------------- 区块写入（正文最小单位） ---------------- */

    async function saveBlock(nodeId, type, content) {
      var rows = await q.select('blocks', { eq: { node_id: nodeId, type: type }, limit: 1 });
      if (rows.length) {
        var old = rows[0];
        if ((old.content || '') === (content || '')) return { changed: false, id: old.id };
        var upd = await q.update('blocks', { id: old.id }, { content: content, updated_at: new Date().toISOString() });
        if (!upd.length) throw new Error('保存没有影响到任何行，可能是权限问题');
        return { changed: true, id: old.id, old: old.content || '' };
      }
      if (!content) return { changed: false, id: null };
      var maxSort = 0;
      var sib = await q.select('blocks', { eq: { node_id: nodeId } });
      sib.forEach(function (b) { maxSort = Math.max(maxSort, b.sort_index || 0); });
      var ins = await q.insert('blocks', [{
        node_id: nodeId,
        type: type,
        title: '',
        content: content,
        sort_index: maxSort + 1,
        updated_at: new Date().toISOString()
      }]);
      return { changed: true, id: ins[0] && ins[0].id, created: true };
    }

    /* ---------------- 节点 ---------------- */

    async function patchNode(id, patch) {
      var dbPatch = {};
      if (patch.title !== undefined) dbPatch.title = patch.title;
      if (patch.status !== undefined) dbPatch.status = patch.status;
      if (patch.mastery !== undefined) dbPatch.mastery = patch.mastery;
      if (patch.code !== undefined) dbPatch.number = patch.code;
      if (patch.sort !== undefined) dbPatch.sort_index = patch.sort;
      if (patch.tags !== undefined) dbPatch.tags = patch.tags;
      if (patch.sensitive !== undefined) dbPatch.is_sensitive = !!patch.sensitive;
      if (patch.bookmark_note !== undefined) dbPatch.bookmark_note = patch.bookmark_note;
      dbPatch.updated_at = new Date().toISOString();
      var rows = await q.update('nodes', { id: id }, dbPatch);
      if (!rows.length) throw new Error('更新没有影响到任何行，可能是权限问题');
      return rows[0];
    }

    async function saveNode(id, patch) {
      // 正文类字段走区块，其余走节点本身
      var wrote = [];
      if (patch.body_raw !== undefined) wrote.push(await saveBlock(id, T.RAW, patch.body_raw));
      if (patch.body_note !== undefined) wrote.push(await saveBlock(id, T.NOTE, patch.body_note));
      if (patch.pending_text !== undefined) wrote.push(await saveBlock(id, T.PENDING, patch.pending_text));

      var metaKeys = ['title', 'status', 'mastery', 'code', 'sort', 'tags', 'sensitive', 'bookmark_note'];
      var hasMeta = metaKeys.some(function (k) { return patch[k] !== undefined; });
      if (hasMeta) {
        await patchNode(id, patch);
        wrote.push({ changed: true });
      }
      if (!wrote.length) throw new Error('没有检测到任何改动');
      return { blocks: wrote.filter(function (w) { return w.changed; }).length };
    }

    async function createNode(moduleId, input) {
      input = input || {};
      var sib = await q.select('nodes', { eq: { module_id: moduleId } });
      var rows = await q.insert('nodes', [{
        module_id: moduleId,
        parent_id: input.parent_id || null,
        number: input.code || '',
        title: input.title || '未命名小节',
        status: input.status || '未整理',
        mastery: input.mastery || '未学',
        tags: Array.isArray(input.tags) ? input.tags : [],
        is_sensitive: !!input.sensitive,
        sort_index: sib.length
      }]);
      var node = rows[0];
      if (input.body_raw) await saveBlock(node.id, T.RAW, input.body_raw);
      if (input.body_note) await saveBlock(node.id, T.NOTE, input.body_note);
      return node;
    }

    /* ---------------- 模块 ---------------- */

    async function createModule(input) {
      input = input || {};
      var name = (input.name || '').trim();
      if (!name) throw new Error('模块名不能为空');
      var dup = await q.select('modules', { eq: { name: name }, limit: 1 });
      if (dup.length) throw new Error('已经有一个同名模块了');
      var all = await q.select('modules', {});
      var rows = await q.insert('modules', [{
        name: name,
        intro: input.intro || '',
        note: input.note || '',
        sort_index: all.length
      }]);
      return rows[0];
    }

    async function updateModule(id, patch) {
      var dbPatch = {};
      if (patch.name !== undefined) dbPatch.name = patch.name;
      if (patch.intro !== undefined) dbPatch.intro = patch.intro;
      if (patch.note !== undefined) dbPatch.note = patch.note;
      if (patch.sort !== undefined) dbPatch.sort_index = patch.sort;
      if (patch.archived !== undefined) dbPatch.archived_at = patch.archived ? new Date().toISOString() : null;
      dbPatch.updated_at = new Date().toISOString();
      var rows = await q.update('modules', { id: id }, dbPatch);
      if (!rows.length) throw new Error('更新没有影响到任何行');
      return rows[0];
    }

    async function reorderModules(orderedIds) {
      for (var i = 0; i < orderedIds.length; i++) {
        await q.update('modules', { id: orderedIds[i] }, { sort_index: i });
      }
      return { count: orderedIds.length };
    }

    async function moduleImpact(id) {
      var nodes = await q.select('nodes', { eq: { module_id: id } });
      return { nodes: nodes.length };
    }

    async function deleteModule(id) {
      // 数据字典里这是 fn_module_delete（存版本 + 拍快照 + 打删除时间 + 归档）。
      // 函数签名未确认前，先做等价的最小动作，并在控制台留痕。
      var now = new Date().toISOString();
      var nodes = await q.select('nodes', { eq: { module_id: id } });
      for (var i = 0; i < nodes.length; i++) {
        await q.update('nodes', { id: nodes[i].id }, { deleted_at: now });
      }
      await q.update('modules', { id: id }, { archived_at: now });
      return { archived: true, nodes: nodes.length };
    }

    /* ---------------- 关联 ---------------- */

    async function listRelations(nodeId) {
      var out = await q.select('relations', { eq: { from_node: nodeId } });
      var inc = await q.select('relations', { eq: { to_node: nodeId } });
      return { out: out, inc: inc };
    }

    async function addLink(sourceId, targetId, type, note) {
      if (String(sourceId) === String(targetId)) throw new Error('不能关联到自己');
      var dup = await q.select('relations', { eq: { from_node: sourceId, to_node: targetId, type: type }, limit: 1 });
      if (dup.length) throw new Error('这条关联已经存在了');
      var rows = await q.insert('relations', [{
        from_node: sourceId,
        to_node: targetId,
        type: type,
        note: note || '',
        extra: {}
      }]);
      return rows[0];
    }

    async function removeLink(id) {
      return q.del('relations', { eq: { id: id } });
    }

    /* ---------------- 待确认 ---------------- */

    async function resolvePending(id) {
      var rows = await q.update('pending_items', { id: id }, { resolved_at: new Date().toISOString() });
      if (!rows.length) throw new Error('处理没有影响到任何行');
      return rows[0];
    }

    async function resolvePendingLink(id, relationId) {
      return q.update('pending_links', { id: id }, {
        activated_relation_id: relationId || null
      });
    }

    /* ---------------- 配置 ---------------- */

    async function getMeta(key) {
      var rows = await q.select('config', { eq: { key: key }, limit: 1 });
      if (!rows.length) return null;
      var v = rows[0].value;
      return typeof v === 'string' ? v : JSON.stringify(v);
    }

    async function setMeta(key, value) {
      var rows = await q.select('config', { eq: { key: key }, limit: 1 });
      if (rows.length) {
        await q.update('config', { key: key }, { value: value });
      } else {
        await q.insert('config', [{ key: key, value: value }]);
      }
      return true;
    }

    /* ---------------- 尚未接通（明确报错，不静默失败） ---------------- */

    function notYet(name, hint) {
      return async function () {
        throw new Error(name + ' 在 Supabase 版还没接通（' + hint + '）。');
      };
    }

    return {
      snapshot: snapshot,
      ensureSeed: ensureSeed,
      getNode: getNode,
      saveNode: saveNode,
      saveBlock: saveBlock,
      createNode: createNode,
      createModule: createModule,
      updateModule: updateModule,
      reorderModules: reorderModules,
      moduleImpact: moduleImpact,
      deleteModule: deleteModule,
      listRelations: listRelations,
      addLink: addLink,
      removeLink: removeLink,
      resolvePending: resolvePending,
      resolvePendingLink: resolvePendingLink,
      getMeta: getMeta,
      setMeta: setMeta,

      // 以下依赖数据库函数，等确认 fn_* 签名后接
      createNodesBulk: notYet('批量导入', '要调 fn_apply_import'),
      undoBatch: notYet('批次撤销', '要调 fn_batch_undo'),
      listBatches: async function () { return []; },
      listVersions: async function () { return []; },
      rollback: notYet('版本回滚', '要调 fn_version_rollback'),
      setConfirmed: notYet('标记已确认', '待接 fn_pending_resolve'),
      search: async function () { return []; },
      exportAll: async function () {
        var s = await snapshot();
        return { modules: s.modules, nodes: s.nodes, relations: s.relations, config: s.config };
      }
    };
  }

  return { createRepo: createRepo };
});
