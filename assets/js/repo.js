/**
 * 数据仓库层：只依赖一个极小的查询接口 q，不依赖具体后端。
 *
 *   q.select(table, { eq, in, neq, order, asc, limit }) -> rows[]
 *   q.insert(table, rows)   -> rows[]
 *   q.update(table, eq, patch) -> rows[]
 *   q.del(table, eq)        -> rows[]
 *
 * 这样同一套业务代码可以跑在云数据库上（q-cloud.js），
 * 也可以在 Node 里用内存实现跑探针测试（q-mem.js），
 * 将来换 Supabase 也只需要再写一个 20 行的适配器。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./logic.js'));
  } else {
    root.KBR = factory(root.KBL);
  }
})(typeof self !== 'undefined' ? self : this, function (L) {
  'use strict';

  function nowISO() { return new Date().toISOString(); }

  function fail(msg, code) {
    var e = new Error(msg);
    e.code = code || '';
    return e;
  }

  function createRepo(q, opts) {
    opts = opts || {};
    var log = opts.onWrite || function () {};

    /* ---------- 模块 ---------- */

    async function listModules(includeArchived) {
      var rows = await q.select('modules', { order: 'sort', asc: true });
      if (includeArchived) return rows;
      return rows.filter(function (m) { return !m.archived; });
    }

    async function listAllModules() { return listModules(true); }

    async function createModule(input) {
      var name = String((input && input.name) || '').trim();
      if (!name) throw fail('模块名不能为空', 'EMPTY_NAME');
      var modules = await listAllModules();
      var dup = modules.some(function (m) {
        return m.name.trim().toLowerCase() === name.toLowerCase() && !m.archived;
      });
      if (dup) throw fail('已经有同名模块「' + name + '」', 'DUP_NAME');
      var sort = modules.reduce(function (a, m) { return Math.max(a, Number(m.sort) || 0); }, -1) + 1;
      var rows = await q.insert('modules', [{
        name: name,
        intro: String((input && input.intro) || '').trim(),
        sort: sort
      }]);
      log('module.create', rows[0]);
      return rows[0];
    }

    async function updateModule(id, patch) {
      var clean = {};
      if (patch.name !== undefined) {
        var name = String(patch.name).trim();
        if (!name) throw fail('模块名不能为空', 'EMPTY_NAME');
        var modules = await listAllModules();
        var dup = modules.some(function (m) {
          return String(m.id) !== String(id) && m.name.trim().toLowerCase() === name.toLowerCase() && !m.archived;
        });
        if (dup) throw fail('已经有同名模块「' + name + '」', 'DUP_NAME');
        clean.name = name;
      }
      if (patch.intro !== undefined) clean.intro = String(patch.intro || '');
      if (patch.archived !== undefined) clean.archived = !!patch.archived;
      if (patch.sort !== undefined) clean.sort = Number(patch.sort) || 0;
      clean.updated_at = nowISO();
      var rows = await q.update('modules', { id: id }, clean);
      if (!rows.length) throw fail('没有改动任何行（可能无权访问这个模块）', 'NO_AFFECT');
      log('module.update', rows[0]);
      return rows[0];
    }

    async function reorderModules(orderedIds) {
      for (var i = 0; i < orderedIds.length; i++) {
        await q.update('modules', { id: orderedIds[i] }, { sort: i, updated_at: nowISO() });
      }
      return listAllModules();
    }

    /** 删除模块前先算影响面，调用方负责让用户确认 */
    async function moduleImpact(id) {
      var nodes = await q.select('nodes', { eq: { module_id: id } });
      return {
        nodes: nodes.length,
        bytes: L.sumBytes(nodes),
        sensitive: nodes.filter(function (n) { return n.sensitive; }).length
      };
    }

    async function deleteModule(id) {
      var impact = await moduleImpact(id);
      // 先删节点再删模块：不依赖数据库级联，换任何后端行为都一致
      await q.del('nodes', { eq: { module_id: id } });
      await q.del('modules', { id: id });
      log('module.delete', { id: id, impact: impact });
      return impact;
    }

    /* ---------- 节点 ---------- */

    async function allNodes() { return q.select('nodes', { order: 'sort', asc: true }); }

    async function listNodes(moduleId) {
      return q.select('nodes', { eq: { module_id: moduleId }, order: 'sort', asc: true });
    }

    async function getNode(id) {
      var rows = await q.select('nodes', { eq: { id: id } });
      return rows[0] || null;
    }

    function nodePayload(input, defaults) {
      var r = L.extractCode(input.title || '', input.code || '');
      var payload = {
        title: r.title || String(input.title || '').trim() || '（未命名节点）',
        code: r.code || String(input.code || ''),
        body_raw: String(input.bodyRaw || input.body_raw || ''),
        body_note: String(input.bodyNote || input.body_note || ''),
        body_ext: input.ext || input.body_ext || [],
        tags: L.normalizeTags(input.tags || []),
        status: L.STATUS.indexOf(input.status) >= 0 ? input.status : '未整理',
        mastery: L.MASTERY.indexOf(input.mastery) >= 0 ? input.mastery : '未学',
        sensitive: !!input.sensitive,
        confirmed: input.confirmed === undefined ? true : !!input.confirmed
      };
      if (defaults) Object.assign(payload, defaults);
      return payload;
    }

    async function createNode(moduleId, input) {
      var payload = nodePayload(input, { module_id: moduleId, parent_id: input.parent_id || null });
      var rows = await q.insert('nodes', [payload]);
      log('node.create', rows[0]);
      return rows[0];
    }

    /**
     * 批量导入：写 nodes + 记一条批次（用于精确撤销）
     * 返回真实写入的 id 与条数，不是前端虚报的数字。
     */
    async function createNodesBulk(moduleId, list, label) {
      if (!list || !list.length) throw fail('没有可写入的节点', 'EMPTY');
      var rows = list.map(function (item, i) {
        var payload = nodePayload(item, {
          module_id: moduleId,
          parent_id: item.parent_id || null,
          sort: i
        });
        return payload;
      });
      var created = await q.insert('nodes', rows);
      var ids = created.map(function (n) { return n.id; });
      var batchRows = await q.insert('batches', [{
        label: label || ('导入 ' + list.length + ' 条'),
        kind: 'text',
        node_ids: ids,
        created_count: ids.length,
        undone: false
      }]);
      log('batch.create', batchRows[0]);
      return { nodes: created, batch: batchRows[0], count: created.length };
    }

    /**
     * 保存节点：先把「保存前的样子」写成一条版本，再更新。
     * 返回更新后的行 + 新版本行，调用方据此显示真实版本号与体积。
     */
    async function saveNode(id, patch) {
      var before = await getNode(id);
      if (!before) throw fail('节点不存在或无权访问', 'NOT_FOUND');
      var versionRow = await q.insert('versions', [{
        node_id: before.id,
        title: before.title,
        body_raw: before.body_raw || '',
        body_note: before.body_note || '',
        body_ext: before.body_ext || [],
        tags: before.tags || [],
        size_bytes: L.nodeBytes(before)
      }]);
      var clean = {};
      if (patch.title !== undefined) {
        var r = L.extractCode(patch.title, before.code);
        clean.title = r.title || before.title;
        if (r.code) clean.code = r.code;
      }
      if (patch.body_raw !== undefined) clean.body_raw = String(patch.body_raw);
      if (patch.body_note !== undefined) clean.body_note = String(patch.body_note);
      if (patch.body_ext !== undefined) clean.body_ext = patch.body_ext;
      if (patch.tags !== undefined) clean.tags = L.normalizeTags(patch.tags);
      if (patch.status !== undefined && L.STATUS.indexOf(patch.status) >= 0) clean.status = patch.status;
      if (patch.mastery !== undefined && L.MASTERY.indexOf(patch.mastery) >= 0) clean.mastery = patch.mastery;
      if (patch.sensitive !== undefined) clean.sensitive = !!patch.sensitive;
      if (patch.confirmed !== undefined) clean.confirmed = !!patch.confirmed;
      if (patch.parent_id !== undefined) clean.parent_id = patch.parent_id || null;
      if (patch.sort !== undefined) clean.sort = Number(patch.sort) || 0;
      clean.updated_at = nowISO();

      var rows = await q.update('nodes', { id: id }, clean);
      if (!rows.length) throw fail('保存没有落到任何行（可能登录已过期）', 'NO_AFFECT');
      var saved = rows[0];

      // 写后读回，确认真的落库（不是只改了内存）
      var check = await getNode(id);
      if (!check) throw fail('保存后读不回来，数据没有真正落库', 'READBACK_FAIL');
      if (patch.body_note !== undefined && (check.body_note || '') !== String(patch.body_note)) {
        throw fail('保存后内容与提交不一致，请重试', 'MISMATCH');
      }
      log('node.save', saved);
      return { node: check, version: versionRow[0] };
    }

    async function deleteNode(id) {
      await q.del('nodes', { id: id });
      log('node.delete', { id: id });
    }

    /* ---------- 版本 ---------- */

    async function listVersions(nodeId) {
      var rows = await q.select('versions', { eq: { node_id: nodeId }, order: 'created_at', asc: false });
      return rows.map(function (v) {
        return Object.assign({}, v, {
          size_bytes: v.size_bytes || L.byteSize(v.body_raw) + L.byteSize(v.body_note) +
            L.byteSize(JSON.stringify(v.body_ext || []))
        });
      });
    }

    /** 回滚到某个版本：先为当前内容存一条版本，再把旧内容写回去 */
    async function rollback(nodeId, versionId) {
      var versions = await listVersions(nodeId);
      var target = versions.filter(function (v) { return String(v.id) === String(versionId); })[0];
      if (!target) throw fail('版本不存在', 'NOT_FOUND');
      var res = await saveNode(nodeId, {
        title: target.title,
        body_raw: target.body_raw,
        body_note: target.body_note,
        body_ext: target.body_ext,
        tags: target.tags
      });
      log('node.rollback', { node: nodeId, version: versionId });
      return res;
    }

    /* ---------- 关联 ---------- */

    /**
     * 关联只存一份（source → target，按创建方向）。
     * 反向条目在读取时由同一张表派生，方向取反，所以两端永远一致。
     */
    async function listLinks(nodeId) {
      var out = await q.select('links', { eq: { source_id: nodeId } });
      var back = await q.select('links', { eq: { target_id: nodeId } });
      var peerIds = out.map(function (l) { return l.target_id; })
        .concat(back.map(function (l) { return l.source_id; }));
      var uniq = peerIds.filter(function (v, i) { return peerIds.indexOf(v) === i; });
      var peers = uniq.length ? await q.select('nodes', { in: { id: uniq } }) : [];
      var byId = Object.create(null);
      peers.forEach(function (n) { byId[String(n.id)] = n; });

      var merged = [];
      out.forEach(function (l) {
        merged.push({
          id: l.id,
          kind: l.kind,
          note: l.note || '',
          peerId: l.target_id,
          peerTitle: (byId[String(l.target_id)] || {}).title || '（已删除）',
          peerCode: (byId[String(l.target_id)] || {}).code || '',
          direction: 'out',
          mirror: false
        });
      });
      back.forEach(function (l) {
        if (String(l.source_id) === String(l.target_id)) return;
        if (out.some(function (o) { return String(o.target_id) === String(l.source_id) && o.kind === L.invertKind(l.kind); })) {
          // 同一条关系被两端各建了一次，只显示一条
        }
        merged.push({
          id: l.id,
          kind: L.invertKind(l.kind),
          note: l.note || '',
          peerId: l.source_id,
          peerTitle: (byId[String(l.source_id)] || {}).title || '（已删除）',
          peerCode: (byId[String(l.source_id)] || {}).code || '',
          direction: 'in',
          mirror: true
        });
      });
      return merged;
    }

    async function addLink(sourceId, targetId, kind, note) {
      if (String(sourceId) === String(targetId)) throw fail('不能和自己建立关联', 'SELF');
      if (L.LINK_KINDS.indexOf(kind) < 0) throw fail('未知的关联类型：' + kind, 'BAD_KIND');
      var exists = await q.select('links', { eq: { source_id: sourceId, target_id: targetId } });
      if (exists.some(function (l) { return l.kind === kind; })) {
        throw fail('这条关联已经存在', 'DUP');
      }
      var rows = await q.insert('links', [{
        source_id: sourceId,
        target_id: targetId,
        kind: kind,
        note: String(note || '')
      }]);
      log('link.create', rows[0]);
      return rows[0];
    }

    async function removeLink(id) {
      await q.del('links', { id: id });
      log('link.remove', { id: id });
    }

    /* ---------- 批次撤销 ---------- */

    async function listBatches(limit) {
      return q.select('batches', { order: 'created_at', asc: false, limit: limit || 30 });
    }

    /**
     * 精确撤销：只删这条批次当时创建、且现在还在的那些节点。
     * 已被手工改动过的节点不删，如实报出来，不假装全撤了。
     */
    async function undoBatch(batchId) {
      var rows = await q.select('batches', { eq: { id: batchId } });
      var batch = rows[0];
      if (!batch) throw fail('批次不存在', 'NOT_FOUND');
      if (batch.undone) throw fail('这条批次已经撤销过了', 'ALREADY');
      var ids = batch.node_ids || [];
      if (!ids.length) {
        await q.update('batches', { id: batchId }, { undone: true });
        return { deleted: 0, kept: 0, missing: 0 };
      }
      var alive = await q.select('nodes', { in: { id: ids } });
      var aliveIds = alive.map(function (n) { return n.id; });
      var changed = alive.filter(function (n) { return n.updated_at && n.created_at && n.updated_at > n.created_at; });
      var changedIds = changed.map(function (n) { return n.id; });
      var toDelete = aliveIds.filter(function (id) { return changedIds.indexOf(id) < 0; });

      if (toDelete.length) await q.del('nodes', { in: { id: toDelete } });
      var after = await q.select('nodes', { in: { id: ids } });
      if (after.length !== changedIds.length) {
        throw fail('撤销后仍有残留节点，请重试', 'PARTIAL');
      }
      await q.update('batches', { id: batchId }, { undone: true });
      log('batch.undo', { id: batchId, deleted: toDelete.length, kept: changedIds.length });
      return {
        deleted: toDelete.length,
        kept: changedIds.length,
        missing: ids.length - aliveIds.length
      };
    }

    /* ---------- 状态联动 ---------- */

    /** 标记已确认后重新从库里取待确认数，不用前端缓存 */
    async function setConfirmed(nodeId, confirmed) {
      var rows = await q.update('nodes', { id: nodeId }, {
        confirmed: !!confirmed,
        status: confirmed ? '已整理' : '待确认',
        updated_at: nowISO()
      });
      if (!rows.length) throw fail('没有改动任何行', 'NO_AFFECT');
      var pending = await q.select('nodes', { eq: { status: '待确认' } });
      log('node.confirm', rows[0]);
      return { node: rows[0], pending: pending.length, pendingRows: pending };
    }

    /* ---------- 搜索 ---------- */

    async function search(keyword) {
      var kw = String(keyword || '').trim();
      if (!kw) return [];
      var lower = kw.toLowerCase();
      var nodes = await allNodes();
      var hit = nodes.filter(function (n) {
        return (n.title || '').toLowerCase().indexOf(lower) >= 0 ||
          (n.body_raw || '').toLowerCase().indexOf(lower) >= 0 ||
          (n.body_note || '').toLowerCase().indexOf(lower) >= 0 ||
          (n.tags || []).some(function (t) { return String(t).toLowerCase().indexOf(lower) >= 0; });
      });
      return hit.map(function (n) {
        return {
          node: n,
          snippet: L.summarize((n.body_note || '') + '\n' + (n.body_raw || ''), kw, 80)
        };
      });
    }

    /* ---------- 汇总 ---------- */

    async function snapshot() {
      var modules = await listAllModules();
      var nodes = await allNodes();
      var batches = await listBatches(50);
      return {
        modules: modules,
        nodes: nodes,
        batches: batches,
        stats: L.moduleStats(modules, nodes),
        totals: {
          modules: modules.filter(function (m) { return !m.archived; }).length,
          archived: modules.filter(function (m) { return m.archived; }).length,
          nodes: nodes.length,
          bytes: L.sumBytes(nodes),
          pending: nodes.filter(function (n) { return n.status === '待确认'; }).length,
          sensitive: nodes.filter(function (n) { return n.sensitive; }).length
        }
      };
    }

    /* ---------- 元信息（备份时间等真实数据） ---------- */

    async function getMeta(key) {
      var rows = await q.select('meta', { eq: { key: key } });
      return rows[0] ? rows[0].value : null;
    }

    async function setMeta(key, value) {
      var rows = await q.select('meta', { eq: { key: key } });
      if (rows.length) {
        await q.update('meta', { id: rows[0].id }, { value: String(value), updated_at: nowISO() });
      } else {
        await q.insert('meta', [{ key: key, value: String(value) }]);
      }
      return String(value);
    }

    /* ---------- 首次种子 ---------- */

    var SEED_MODULES = [
      { name: '工作记录', intro: '需求、方案、复盘' },
      { name: '学习笔记', intro: '课程、书、文章' },
      { name: '面试复盘', intro: '问答、追问、盲区' },
      { name: '成长沉淀', intro: '方法论、习惯、判断' }
    ];

    async function ensureSeed() {
      var flag = await getMeta('seeded');
      if (flag) return { seeded: false, reason: 'already' };
      var existing = await listAllModules();
      if (existing.length) {
        await setMeta('seeded', nowISO());
        return { seeded: false, reason: 'has-data' };
      }
      var rows = SEED_MODULES.map(function (m, i) {
        return { name: m.name, intro: m.intro, sort: i };
      });
      var created = await q.insert('modules', rows);
      await setMeta('seeded', nowISO());
      return { seeded: true, modules: created };
    }

    /* ---------- 导出 ---------- */

    async function exportAll() {
      var modules = await listAllModules();
      var nodes = await allNodes();
      var links = await q.select('links', {});
      var versions = await q.select('versions', {});
      var batches = await listBatches(200);
      var payload = L.buildExport({ modules: modules, nodes: nodes, links: links, versions: versions, batches: batches });
      return payload;
    }

    return {
      listModules: listModules,
      listAllModules: listAllModules,
      createModule: createModule,
      updateModule: updateModule,
      reorderModules: reorderModules,
      moduleImpact: moduleImpact,
      deleteModule: deleteModule,
      listNodes: listNodes,
      allNodes: allNodes,
      getNode: getNode,
      createNode: createNode,
      createNodesBulk: createNodesBulk,
      saveNode: saveNode,
      deleteNode: deleteNode,
      listVersions: listVersions,
      rollback: rollback,
      listLinks: listLinks,
      addLink: addLink,
      removeLink: removeLink,
      listBatches: listBatches,
      undoBatch: undoBatch,
      setConfirmed: setConfirmed,
      search: search,
      snapshot: snapshot,
      getMeta: getMeta,
      setMeta: setMeta,
      ensureSeed: ensureSeed,
      exportAll: exportAll
    };
  }

  return { createRepo: createRepo };
});
