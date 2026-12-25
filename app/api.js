/* 知返 · 数据访问层（红线②：浏览器侧不直连任何表）
   读：v_nodes / v_blocks / v_materials / v_module_stats / v_relations / v_events / v_links + fn_* 只读函数
   写：fn_* 安全函数（服务端 security definer，逐条校验、留痕、可回滚） */
(function (root) {
  'use strict';
  var C = root.ZF_CONFIG || {};
  var SB = root.SB;
  SB.configure({ SUPABASE_URL: C.SUPABASE_URL, SUPABASE_ANON_KEY: C.SUPABASE_KEY });

  function AuthError(msg) { var e = new Error(msg); e.code = 'unauthenticated'; return e; }

  function onUnauth() {
    try { SB.signOut(); } catch (e) {}
    root.dispatchEvent(new Event('zf:unauth'));
  }

  async function guard() {
    if (!SB.session || !SB.session.access_token) throw AuthError('尚未登录');
    if (SB.session.expires_at && SB.session.expires_at - Date.now() < 60000) {
      var ok = await SB.refresh();
      if (!ok) { onUnauth(); throw AuthError('会话已失效，请重新登录'); }
    }
  }

  async function read(view, query, opts) {
    /* 批413（BUG-320）：opts 可选透传 sb.js request()（如 {timeout:ms}）；
       既有 2 参调用零变化。只读视图查询超时兜底与重试由调用方（mod-b76 台账）自理。 */
    await guard();
    try {
      return await SB.table(view, query || 'select=*', opts);
    } catch (e) {
      if (e.status === 401) onUnauth();
      throw e;
    }
  }

  async function call(fn, args) {
    await guard();
    try {
      return await SB.rpc(fn, args || {});
    } catch (e) {
      if (e.status === 401) onUnauth();
      throw e;
    }
  }

  function list(r) { return (r && r.items) || []; }

  /* 批364（M8-F04①）：标签入参归一化——接受数组或字符串（逗号/中文逗号/分号/换行/空格分隔），
     逐项 trim、去空、去重；undefined/null/'' → []（= 不带 p_tags，旧调用零影响）。
     服务端 fn_material_add p_tags / fn_material_tags_set 做同样归一化（SQL #50），两侧口径一致。 */
  function zfTagsParse(tags) {
    var out = [];
    function push(s) {
      s = String(s == null ? '' : s).trim();
      if (s && out.indexOf(s) < 0) out.push(s);
    }
    if (tags == null) return out;
    if (Array.isArray(tags)) { tags.forEach(push); return out; }
    String(tags).split(/[\n\r,，;；]+|\s+/).forEach(push);
    return out;
  }

  /* BUG-241（批次242）：快照窗口的墓碑计数。fn_version_list 旧实现先按 p_limit 取行再排除软删快照，
     墓碑（fn_version_delete 留下的 tombstone）白占窗口位 → versions() 需按此数放大 p_limit。
     取值来源 fn_version_retention_get 的 tombstoned（SQL #35 起才有）；缺 SQL/401/网络失败一律退 0，
     即回到 BUG-239 的 n+1 兜底。只合并同一时刻的并发调用、不缓存跨批次结果（删除/回滚后立即刷新即正确）。 */
  var versionTombPending = null;
  function versionTombstones() {
    if (versionTombPending) return versionTombPending;
    versionTombPending = call('fn_version_retention_get', {}).then(function (r) {
      var t = Number(r && r.tombstoned);
      return (isFinite(t) && t > 0) ? Math.floor(t) : 0;
    }, function () { return 0; }).then(function (t) {
      versionTombPending = null;
      return t;
    });
    return versionTombPending;
  }

  /* BUG-246（批次244，BUG-218 回退）：『模块页/节点页存快照自动归属』的上下文判定，内建在数据层。
     旧实现把打标放在 mod-b103 的 wrapCreateVersion 里——b103 是 ZF_MOD_FILES 第 38 位，模块链冷缓存下
     要数十秒才执行；「清空会话后直达模块页 → 存快照」会落进「包装尚未安装」的窗口，createVersion 走的是
     本文件的原始实现 → 记录落库但没有任何 fn_version_scope 请求，scope_module=null（QA 批次243 实测：
     aba911bc/759a6c9a/61172f62 三条 id 正常返回、scope 全空，而批217 修复期样本 7db04102 有归属）。
     api.js 由 index.html 静态引入、先于 mod 链与任何用户交互执行 ⇒ 打标放在这里，装载窗口为 0。
     双重闸与 BUG-218/T7b 口径一致（不回退）：① ZM.api.current.moduleId 非空（ZF_MOD.api.current 是对象
     引用，取当前值）；② #page-module / #page-knowledge 处于 active（current.moduleId 离开模块页后会滞留，
     仅 renderModuleEmptyState/signOut 置空，必须再确认页面在场）。非模块页（快照页/导入页/数据页）一律不标。 */
  function scopeCtxId() {
    try {
      var mf = root.ZF_MOD, cur = mf && mf.api && mf.api.current;
      var mid = cur && cur.moduleId;
      if (!mid) return null;
      var pm = document.querySelector('#page-module'), pk = document.querySelector('#page-knowledge');
      var on = (pm && pm.classList.contains('active')) || (pk && pk.classList.contains('active'));
      return on ? mid : null;
    } catch (e) { return null; }
  }

  var API = {
    /* ---------- 会话 ---------- */
    session: function () { return SB.session; },
    signIn: function (email, password) { return SB.signIn(email, password); },
    signOut: function () { return SB.signOut(); },
    /* 忘记密码：发送重置邮件 / 读回跳令牌 / 设置新密码（均不动业务表） */
    resetPassword: function (email, redirectTo) { return SB.resetPassword(email, redirectTo); },
    verifyRecoveryCode: function (email, token) { return SB.verifyRecoveryCode(email, token); },
    captureRecovery: function () { return SB.captureRecovery(); },
    updatePassword: function (password) { return SB.updatePassword(password); },
    /* 个人资料（昵称/头像）：只作用于当前登录用户 */
    getUser: function () { return SB.getUser(); },
    updateProfile: function (data) { return SB.updateProfile(data); },
    probePassword: function (email, pwd) { return SB.probePassword(email, pwd); },
    uploadAvatar: function (blob, uid, ext) { return SB.uploadAvatar(blob, uid, ext); },
    deleteAvatar: function (publicUrl) { return SB.deleteAvatar(publicUrl); },

    /* ---------- 只读：全部走视图 / 只读函数 ---------- */
    stats: function () { return call('fn_stats', {}); },
    schema: async function () {
      try { await read('v_nodes', 'select=id&limit=1'); return 'v3.3'; }
      catch (e) { return e.status === 404 ? 'v3.2' : 'unknown'; }
    },
    modules: function () { return read('v_module_stats', 'select=*&order=sort_index.asc'); },
    nodes: function () { return read('v_nodes', 'select=*&order=sort_index.asc'); },
    trashNodes: function () { return read('v_nodes', 'select=*&deleted_at=not.is.null&order=deleted_at.desc'); },
    blocks: function (nodeId) {
      return read('v_blocks', 'select=*&node_id=eq.' + nodeId + '&order=sort_index.asc');
    },
    allBlocks: function () { return read('v_blocks', 'select=*&order=node_id.asc&limit=500'); },
    relations: function () { return read('v_relations', 'select=*&order=created_at.desc'); },
    /* 批次三十二（BUG-125）：待修复清单读 v_relation_repairs（SQL #12 修好列级授权后 select=* 才通）；
       重指向 / 单条恢复各自走 fn_relation_repoint / fn_relation_revive_one，前端不直写 relations 表 */
    relationRepairs: function () { return read('v_relation_repairs', 'select=*&order=invalidated_at.asc'); },
    /* 批次七十三（M4-F11）：关联附加信息白名单（只读）——fn_relation_extra_keys(p_type)
       返回该类型允许的扩展键；前端据此判定「矛盾待裁决」的 verdict / verdict_at 是否已放行。 */
    relationExtraKeys: function (type) {
      return call('fn_relation_extra_keys', { p_type: type || '' });
    },
    relationRepoint: function (id, to) {
      return call('fn_relation_repoint', { p_relation: id, p_to: to });
    },
    relationReviveOne: function (id) {
      return call('fn_relation_revive_one', { p_relation: id });
    },
    links: function () { return read('v_links', 'select=*&order=created_at.desc'); },
    materials: function () { return read('v_materials', 'select=*&order=created_at.desc'); },
    /* 批次二十六（BUG-080 / BUG-081）：第 8 份补丁的派生视图，只读、不含资料正文 */
    materialStats: function () { return read('v_material_stats', 'select=*'); },
    materialLinks: function (materialId) {
      return read('v_material_links', 'select=*&material_id=eq.' + materialId + '&order=created_at.desc');
    },
    nodeMaterials: function (nodeId) {
      return read('v_node_materials', 'select=*&node_id=eq.' + nodeId + '&order=created_at.desc');
    },
    materialLink: function (materialId, nodeId, relation, note) {
      return call('fn_material_link', {
        p_material: materialId, p_node: nodeId,
        p_relation: relation || 'derived', p_note: note == null ? '' : String(note)
      });
    },
    materialUnlink: function (materialId, nodeId) {
      return call('fn_material_unlink', { p_material: materialId, p_node: nodeId });
    },
    materialSplit: function (materialId, nodeIds, force) {
      return call('fn_material_split', {
        p_material: materialId, p_node_ids: nodeIds || [], p_force: !!force
      });
    },
    events: function (limit) { return read('v_events', 'select=*&order=created_at.desc&limit=' + (limit || 40)); },

    pending: function () { return call('fn_pending_list', {}).then(list); },
    /* 批次二十六（BUG-079）：fn_version_list 第 8 份补丁起为 (p_limit, p_module)；p_module 为空即全库
       批次二十九（BUG-122）：p_limit 由调用方传入（默认 50），第 51 条起靠「加载更多」逐页取，不再把 50 当总数 */
    versions: function (moduleId, limit) {
      var n = Number(limit);
      if (!isFinite(n) || n <= 0) n = 50;
      n = Math.min(Math.floor(n), 500);
      /* BUG-239（批次235）：fn_version_list 旧实现（schema 4.24 及以前）窗口边界用「offset p_limit-2 的
         created_at >= 谓词 + 无 id 次序键」，实际只回 p_limit-1 条（产库实测 50→49 / 51→50 / 100→99），
         满窗时新增 1 条会挤掉 2 条旧行。此处多取 1 条再本地截断：旧实现恰好补齐 n 条，SQL #43 修正后
         返回 n+1 条、截断同样得到 n 条，两态行为一致（详见 docs/DEV_HANDBOOK.md BUG-239 条目）。
         BUG-241（批次242）：旧函数先按 p_limit 取行、再排除软删墓碑，墓碑白占窗口位——产库实测
         （2026-12-14，tombstoned=4）p_limit 50→46 / 51→47 / 52→48 / 54→50 / 60→56，窗口恒为 N-墓碑数。
         故 p_limit 按 fn_version_retention_get 的 tombstoned 动态放大（n+1+tombstones），本地再 slice(0,n)：
           · 旧函数：raw=p_limit-1，剔窗内 k(≤t) 条墓碑 ⇒ n+1+t-1-k ≥ n，k=t 时恰好 n；
           · SQL #43 新函数（先排除墓碑再 limit）：回 min(p_limit,active) ≥ n，截断同样 n；
         墓碑数取不到（SQL #35 未执行 / 401 / 网络失败）退 0 ⇒ 等价 BUG-239 的 n+1 兜底，不回归。 */
      return versionTombstones().then(function (tomb) {
        var p = n + 1 + (tomb > 0 ? tomb : 0);
        return call('fn_version_list', { p_limit: p, p_module: moduleId || null })
          .then(function (r) { return ((r && r.items) || []).slice(0, n); });
      });
    },
    versionScope: function (id, moduleId) {
      return call('fn_version_scope', { p_version: id, p_module: moduleId || null });
    },
    versionNote: function (id, note) {
      return call('fn_version_note', { p_version: id, p_note: note == null ? '' : String(note) });
    },
    batches: function () { return call('fn_batch_list', { p_limit: 30 }).then(list); },
    search: function (q) { return call('fn_search', { p_q: q }); },

    /* ---------- 批次三十六（IT-01 / IT-07）：复习记录只读出口 + 到期清单 + 复习动作 ---------- */
    /* 读：v_review_log（视图，不直连 review_log 表）；到期清单走只读函数 fn_review_due_list */
    reviewLog: function (nodeId, limit) {
      var n = Number(limit);
      if (!isFinite(n) || n <= 0) n = 10;
      n = Math.min(Math.floor(n), 100);
      return read('v_review_log', 'select=*&node_id=eq.' + nodeId + '&order=reviewed_at.desc&limit=' + n);
    },
    reviewDue: function (limit, today) {
      var n = Number(limit);
      if (!isFinite(n) || n <= 0) n = 20;
      n = Math.min(Math.floor(n), 100);
      return call('fn_review_due_list', { p_today: today || null, p_limit: n });
    },

    /* ---------- 写：全部走 fn_* ---------- */

    /* 批次三十六（IT-01）：复习动作唯一写入口 = fn_review_add（security definer，逐条留痕 + 幂等键）。
       p_result ∈ ok / fuzzy / fail / skipped / pause / resume / enqueue */
    reviewAdd: function (nodeId, result, clientRequestId) {
      return call('fn_review_add', {
        p_node: nodeId,
        p_result: String(result == null ? '' : result),
        p_client_request_id: clientRequestId == null ? null : String(clientRequestId)
      });
    },
    revealBlock: function (id) { return call('fn_block_reveal', { p_block: id }); },
    setBlockSensitive: function (id, sensitive) {
      return call('fn_block_set_sensitive', { p_block: id, p_sensitive: !!sensitive });
    },
    saveBlock: function (id, content, hash) {
      return call('fn_block_save', { p_block: id, p_content: content, p_content_hash: hash || null });
    },
    createBlock: function (nodeId, payload) {
      return call('fn_block_create', {
        p_node: nodeId, p_type: payload.type, p_title: payload.title || null,
        p_content: payload.content || '', p_sensitive: !!payload.sensitive
      });
    },
    /* BUG-030：按骨架只写区块标题、不写占位正文（M3-F14 / G6） */
    applySkeleton: function (nodeId, key) {
      return call('fn_skeleton_apply', { p_node: nodeId, p_skeleton: key });
    },
    blockMove: function (id, dir) { return call('fn_block_move', { p_block: id, p_dir: dir }); },
    blockDelete: function (id) { return call('fn_block_delete', { p_block: id }); },
    /* 批次二十七：区块回收站读出口（v_block_trash）+ 恢复（fn_block_restore） */
    /* 批次二九二（BUG-272）：原名 blockTrash 语义误导——它是 v_block_trash 只读回收站列表
       （按 trashed_at 倒序最多 50 条），不接收参数、不做任何删除；真实删除动作是
       blockDelete()→fn_block_delete（软删入回收站）。改名 blockTrashList，旧名保留为
       deprecated 别名指向同一实现，防既有脚本/文档引用断裂（仓库内引用点已同步更新
       app.js zoBlockTrashRender）。 */
    /** 只读：回收站区块列表（v_block_trash，按 trashed_at 倒序最多 50 条）。
     *  不接收任何参数；删除区块请用 blockDelete（fn_block_delete 软删入回收站）。 */
    blockTrashList: function () { return read('v_block_trash', 'select=*&order=trashed_at.desc&limit=50'); },
    /** @deprecated 误导性旧名（只读列表，非删除动作），仅为兼容既有引用保留；
     *  等价 blockTrashList；删除区块用 blockDelete。 */
    blockTrash: function () { return read('v_block_trash', 'select=*&order=trashed_at.desc&limit=50'); },
    blockRestore: function (trashId) { return call('fn_block_restore', { p_trash: trashId }); },
    /* 批次七十一（M3-F26 验收②）：复制 / 跨节点移动区块，extra（标签与属性）整块随行。
       SQL #9v2 既有 RPC；跨节点移动是 fn_block_relocate（不是 fn_block_move——那是同节点内上下移） */
    blockCopyTo: function (blockId, nodeId) { return call('fn_block_copy', { p_block: blockId, p_node: nodeId }); },
    blockRelocateTo: function (blockId, nodeId) { return call('fn_block_relocate', { p_block: blockId, p_node: nodeId }); },

    createNode: function (o) {
      return call('fn_node_create', {
        p_module: o.moduleId, p_parent: o.parentId || null, p_number: o.number || null,
        p_title: o.title, p_path: o.path || null,
        p_status: o.status || '未整理', p_mastery: o.mastery || '未学'
      });
    },
    updateNode: function (id, patch) { return call('fn_node_update', { p_node: id, p_patch: patch }); },
    trashNode: function (id) { return call('fn_node_trash', { p_node: id }); },
    restoreNode: function (id) { return call('fn_node_restore', { p_node: id }); },

    createRelation: function (o) {
      /* 批次五十二（BUG-147/152）：p_extra 带默认值，SQL #22 前后都兼容（未执行时白名单拒绝由调用方降级） */
      return call('fn_relation_create', { p_from: o.from, p_to: o.to, p_type: o.type, p_note: o.note || '', p_extra: o.extra || {} });
    },
    /* 批次五十二（BUG-149/151）：说明更新（带 expect 并发保护）与扩展字段补充 */
    updateRelation: function (id, note, expectNote) {
      return call('fn_relation_update', { p_relation: id, p_note: String(note == null ? '' : note), p_expect_note: expectNote == null ? null : String(expectNote) });
    },
    relationExtraSet: function (id, extra) {
      return call('fn_relation_extra_set', { p_relation: id, p_extra: extra || {} });
    },
    /* 批次五十二（BUG-146）：待连接写入口（SQL #22 fn_link_create；未执行时 PGRST202 由调用方降级提示） */
    linkCreate: function (o) {
      return call('fn_link_create', {
        p_from: o.from, p_target_text: o.targetText, p_type: o.type,
        p_note: o.note || '', p_extra: o.extra || {}
      });
    },
    /* 批次六十四（批次60 新发现#4）：待连接删除入口（SQL #24 fn_link_delete，三元组定位；
       未执行时 PGRST202 由调用方降级提示「删除功能未就绪」） */
    linkDelete: function (o) {
      return call('fn_link_delete', {
        p_from: o.from, p_target_text: o.targetText, p_type: o.type
      });
    },
    deleteRelation: function (id) { return call('fn_relation_delete', { p_relation: id }); },

    /* BUG-142（PM-26）：fn_module_create 只收 p_name/p_intro（全部 SQL 留档均无 p_note，不擅自改库）；
       备注经既有 fn_module_update(uuid,jsonb)（patch 白名单含 note，模块编辑链路同款）补写落库 —— 零 SQL。
       备注写失败不拖垮建模块本身：r.noteSaved=false + r.noteError 如实回给用户。 */
    createModule: function (name, intro, note) {
      return call('fn_module_create', { p_name: name, p_intro: intro || '' }).then(function (r) {
        var id = r && r.id;
        var nt = String(note || '').trim();
        if (!id || !nt) return r;
        return call('fn_module_update', { p_module: id, p_patch: { note: nt } }).then(function () {
          r.noteSaved = true; return r;
        }).catch(function (e) {
          r.noteSaved = false; r.noteError = (e && e.message) || String(e || '备注写入失败'); return r;
        });
      });
    },
    updateModule: function (id, patch) { return call('fn_module_update', { p_module: id, p_patch: patch }); },
    archiveModule: function (id, flag) { return call('fn_module_archive', { p_module: id, p_flag: !!flag }); },
    moduleImpact: function (id) { return call('fn_module_impact', { p_module: id }); },
    deleteModule: function (id) { return call('fn_module_delete', { p_module: id }); },
    reorderModules: function (ids) { return call('fn_module_reorder', { p_ids: ids }); },

    inboxAdd: function (text, sourceNote) {
      /* 批次三十（BUG-114）：SQL #11 已给 fn_inbox_add 真加 p_source_note，独立字段落库，
         不再把备注拼进正文（旧 PGRST202 回退路径已随 SQL #11 接线删除）。 */
      return call('fn_inbox_add', {
        p_text: text,
        p_source_note: String(sourceNote == null ? '' : sourceNote).trim()
      });
    },
    /* 批次三十（BUG-120/121）：删除 = 软删 + 原因，行不物理消失；收件箱与待确认共用同一函数 */
    deletePending: function (id, reason) {
      return call('fn_pending_delete', { p_id: id, p_reason: reason == null ? '' : String(reason) });
    },
    restorePending: function (id) { return call('fn_pending_restore', { p_id: id }); },
    pendingDeleted: function (limit) {
      var n = Number(limit); if (!isFinite(n) || n <= 0) n = 100;
      return call('fn_pending_deleted_list', { p_limit: Math.min(Math.floor(n), 500) });
    },
    pendingHandled: function (limit) {
      var n = Number(limit); if (!isFinite(n) || n <= 0) n = 100;
      return call('fn_pending_handled_list', { p_limit: Math.min(Math.floor(n), 500) });
    },
    resolvePending: function (o) {
      if (o.id) return call('fn_pending_resolve', { p_item: o.id });
      if (o.nodeId) return call('fn_pending_resolve_node', { p_node: o.nodeId });
      return Promise.reject(new Error('缺少待确认标识'));
    },
    revealMaterial: function (id) { return call('fn_material_reveal', { p_id: id }); },
    /* 批次三十五（BUG-085）：整篇进资料库（不解析）——fn_material_add 已在库，前端此前没有入口 */
    /* 批364（M8-F04①）：可选第 5 参 tags——未传/为空时 payload 逐位与旧版一致（旧链路零影响）；
       非空才带 p_tags。SQL #50 未执行时库侧还是旧四参签名，不认 p_tags（PGRST202
       "Could not find the function"）——降级重发一次不带 p_tags：资料照常入库、标签丢弃，
       返回体挂 __b364TagsDropped 标记，由调用方如实提示，不假装挂签成功。 */
    materialAdd: function (title, body, isSensitive, type, tags) {
      var t = String(title == null ? '' : title).trim();
      if (!t) return Promise.reject(new Error('资料标题不能为空'));
      var p = {
        p_title: t, p_body: String(body == null ? '' : body),
        p_is_sensitive: !!isSensitive, p_type: type || 'doc'
      };
      var arr = zfTagsParse(tags);
      if (!arr.length) return call('fn_material_add', p);
      p.p_tags = arr;
      return call('fn_material_add', p).catch(function (e) {
        if (!(e && (e.code === 'PGRST202' || (e.body && e.body.code === 'PGRST202') || /Could not find the function/i.test(String(e && e.message || ''))))) throw e;
        delete p.p_tags;
        return call('fn_material_add', p).then(function (r) {
          if (r && typeof r === 'object') r.__b364TagsDropped = true;
          return r;
        });
      });
    },
    /* 批364（M8-F04①）：补挂/改既有资料标签——fn_material_tags_set（SQL #50，全量覆盖式）。
       库侧未执行时的 PGRST202 由调用方（mod-b364）按「缺函数」降级，这里不做静默兜底——
       改标签失败必须如实报，不冒充保存成功。 */
    materialTagsSet: function (id, tags) {
      return call('fn_material_tags_set', {
        p_material: id, p_tags: zfTagsParse(tags)
      });
    },

    /* 批次三十五（BUG-109）：状态流转带 detail；接口未就绪时退回 fn_node_update（触发器仍写 old/new status） */
    nodeSetStatus: function (nodeId, status, detail) {
      var d = detail || {};
      return call('fn_node_set_status', { p_node: nodeId, p_status: status, p_detail: d })
        .catch(function (e) {
          if (e && (e.code === 'PGRST202' || e.status === 404 || e.status === 400)) {
            return call('fn_node_update', { p_node: nodeId, p_patch: { status: status } });
          }
          throw e;
        });
    },
    /* 批次三十五（BUG-110）：打开节点留痕；fn_node_open 未就绪时用既有 fn_event_add 写 node_open */
    nodeOpen: function (nodeId, detail) {
      var d = detail || {};
      return call('fn_node_open', { p_node: nodeId, p_detail: d })
        .catch(function (e) {
          if (e && (e.code === 'PGRST202' || e.status === 404 || e.status === 400)) {
            return call('fn_event_add', { p_object: 'nodes', p_id: nodeId, p_action: 'node_open', p_detail: d });
          }
          throw e;
        });
    },
    /* 批次三十五（BUG-110）：区块来源页码（blocks.source_page，需 SQL #15） */
    blockSourcePageSet: function (blockId, page) {
      return call('fn_block_source_page_set', { p_block: blockId, p_page: page == null ? '' : String(page) });
    },
    /* 批次七十（M3-F13）：区块来源四字段独立编辑（SQL #25 fn_block_source_set，白名单子集补丁；
       expectRev 可空（SQL #20 乐观锁同范式）；未执行时 PGRST202 由调用方降级「来源功能未就绪」） */
    blockSourceSet: function (blockId, patch, expectRev) {
      var params = { p_block: blockId, p_patch: patch || {} };
      if (expectRev != null) params.p_expect_rev = expectRev;
      return call('fn_block_source_set', params);
    },
    /* 批次三十五（BUG-087）：批次模板版本（batches.template_version + 回执 json，需 SQL #15） */
    batchSetTemplate: function (batchId, version) {
      return call('fn_batch_template_set', { p_batch: batchId, p_version: version == null ? '' : String(version) });
    },

    /* 批次三十（BUG-089）：书签开关真接线——p_bookmark 为真才写 bookmark_note */
    applyImport: function (plan, bookmark) {
      return call('fn_apply_import', { p_plan: plan, p_bookmark: !!bookmark });
    },
    undoBatch: function (id) { return call('fn_batch_undo', { p_batch: id }); },

    /* BUG-220 写侧 + BUG-246（批次244）：
       ① 「自动快照（导入后）」改投 p_kind='auto'（原硬编码 manual → 存量名实不符，读侧 b103 kindOf 归一）；
       ② 手动快照落库后按当前页面上下文自动 fn_version_scope 打标（scopeCtxId 双重闸，见上）；
          导入后自动快照与里程碑不打模块归属（口径同批217：里程碑参与全库、归属由用户事后改）。 */
    createVersion: function (label, milestone) {
      var auto = (label === '自动快照（导入后）');
      var p = call('fn_create_version', {
        p_kind: auto ? 'auto' : 'manual',
        p_label: label || '手动里程碑',
        p_milestone: !!milestone
      });
      if (auto || milestone) return p;
      var mid = scopeCtxId();
      if (!mid) return p;
      return p.then(function (r) {
        var vid = r && (r.id || r);   /* fn_create_version 返回 jsonb {id,bytes,createdAt} */
        if (!vid) return r;
        /* 打标失败静默不阻断创建：归属可事后改，创建成功本身才是承诺 */
        return Promise.resolve(call('fn_version_scope', { p_version: vid, p_module: mid }))
          .then(function () { return r; }, function () { return r; });
      });
    },
    versionDetail: function (id) { return call('fn_version_view', { p_id: id }); },
    rollback: function (id) { return call('fn_version_rollback', { p_version_id: id }); },

    exportMarkdown: function (opts) {
      return call('fn_export', {
        p_opts: { moduleId: (opts && opts.moduleId) || '', includeMaterials: !!(opts && opts.includeMaterials), placeholder: (opts && opts.placeholder !== undefined) ? !!opts.placeholder : true }
      });
    },
    backup: function () {
      return call('fn_backup', {}).then(function (r) {
        var blob = new Blob([JSON.stringify(r.payload, null, 2)], { type: 'application/json' });
        return {
          bytes: r.bytes || blob.size, at: r.at, maskedBlocks: r.maskedBlocks || 0,
          blob: blob, filename: 'zhifan-backup-' + String(r.at).slice(0, 10) + '.json'
        };
      });
    },
    /* 批次84 BUG-185：完整备份（批次十八 fn_backup_full 已存在），返回含 manifest（逐表 rows/bytes/sha256、
       payloadSha256、attachments 清单）与 payload 的全响应对象，由调用方注入 schemaVersion 后下载。 */
    backupFull: function (note) {
      return call('fn_backup_full', { p_note: note == null ? '' : String(note) });
    }
  };

  /* ---------- M7 面试库（SQL #14）：读 4 个视图 + 13 个 fn_interview_* ----------
     红线不变：读只走 v_interview_sessions / v_interview_questions / v_interview_relations /
     v_interview_answers，写只走 fn_interview_*（security definer），浏览器侧一条都不直连
     interview_* 表。批次78 授权核对（2026-12-12  authenticated 实测）：4 视图 +
     search/compare 全部 200，anon 保持 42501（红线），无需追加授权 SQL。 */
  Object.assign(API, {
    ivSessions: function () {
      return read('v_interview_sessions', 'select=*&deleted_at=is.null&order=happened_at.desc,created_at.desc');
    },
    ivSessionsTrash: function () {
      return read('v_interview_sessions', 'select=*&deleted_at=not.is.null&order=deleted_at.desc');
    },
    ivSession: function (id) {
      return read('v_interview_sessions', 'select=*&id=eq.' + id + '&limit=1').then(function (r) { return (r && r[0]) || null; });
    },
    ivQuestions: function (sessionId) {
      return read('v_interview_questions',
        'select=*&session_id=eq.' + sessionId + '&deleted_at=is.null&order=seq.asc,created_at.asc');
    },
    ivQuestion: function (id) {
      return read('v_interview_questions', 'select=*&id=eq.' + id + '&limit=1').then(function (r) { return (r && r[0]) || null; });
    },
    /* 节点侧「★项目与面试」组：按 node_id 过滤就是该节点的面试考察记录 */
    ivRelationsByNode: function (nodeId) {
      return read('v_interview_relations',
        'select=*&node_id=eq.' + nodeId + '&invalidated_at=is.null&order=created_at.desc');
    },
    ivRelationsByQuestion: function (questionId) {
      return read('v_interview_relations',
        'select=*&question_id=eq.' + questionId + '&invalidated_at=is.null&order=created_at.desc');
    },
    /* 批次78 F03：迭代回答正文出列（原始/升级/迭代三版本全量，按时间升序） */
    ivAnswers: function (questionId) {
      return read('v_interview_answers',
        'select=*&question_id=eq.' + questionId + '&order=created_at.asc');
    },
    /* 批次78 F06：标准答案版本回读——compare 契约与 relations 视图都不含版本，徽标按问题 id 补齐 */
    ivStdVersions: function (ids) {
      var list = (ids || []).filter(Boolean);
      if (!list.length) return Promise.resolve([]);
      return read('v_interview_questions',
        'select=id,standard_answer_id,standard_answer_version&standard_answer_id=not.is.null&id=in.(' +
        list.map(function (x) { return encodeURIComponent(String(x)); }).join(',') + ')');
    },
    ivSearch: function (q) {
      return call('fn_interview_search', { p_query: String(q == null ? '' : q), p_limit: 30, p_offset: 0 });
    },
    ivCompare: function (tag, cols, max) {
      return call('fn_interview_compare', { p_tag: String(tag || ''), p_cols: cols || 3, p_max: max || 4 });
    },
    /* 三个 upsert 的形参名就是 p（jsonb），部分更新语义由函数内部按 p ? key 判定 */
    ivUpsertSession: function (p) { return call('fn_interview_upsert_session', { p: p || {} }); },
    ivUpsertQuestion: function (p) { return call('fn_interview_upsert_question', { p: p || {} }); },
    ivUpsertAnswer: function (p) { return call('fn_interview_upsert_answer', { p: p || {} }); },
    ivSetStandard: function (questionId, answerId) {
      return call('fn_interview_set_standard', { p_question: questionId, p_answer: answerId });
    },
    ivTagAdd: function (objectType, objectId, tag) {
      return call('fn_interview_tag_add', { p_object_type: objectType, p_object_id: objectId, p_tag: String(tag || '') });
    },
    ivTagDetach: function (objectType, objectId, tag) {
      return call('fn_interview_tag_detach', { p_object_type: objectType, p_object_id: objectId, p_tag: String(tag || '') });
    },
    ivRelCreate: function (questionId, nodeId, type, note) {
      return call('fn_interview_relation_create', {
        p_question: questionId, p_node: nodeId,
        p_type: type || '面试考察记录', p_note: String(note == null ? '' : note)
      });
    },
    ivRelRemove: function (relationId) {
      return call('fn_interview_relation_remove', { p_relation: relationId });
    },
    ivDelete: function (object, id) { return call('fn_interview_delete', { p_object: object, p_id: id }); },
    ivRestore: function (object, id) { return call('fn_interview_restore', { p_object: object, p_id: id }); },
    ivPurge: function (object, id, confirm) {
      return call('fn_interview_purge', { p_object: object, p_id: id, p_confirm: String(confirm || '') });
    }
  });

  /* ================= 批次四十二（M6 项目库）：数据层 =================
     读：v_projects（列表六字段 + 派生计数/性质数组/落地变更时间）、v_interview_relations（问题→项目）
     写：SQL #17 交付的 12 个项目 RPC；浏览器侧永不直连 projects 表，所有写只经 fn_project_*。
     两处 SQL #17 没有交付读视图，按「视图优先 → 只读回落」兜底（详细说明见各方法注释）：
       ① 量化结果条目：无 v_project_results（计划在 SQL #18）；
       ② 项目→节点关联：无项目端点视图。两处都只 select，不写表。 */
  function pjq(v) { return encodeURIComponent(String(v == null ? '' : v)); }
  /* BUG-240：只认服务端「项目关联不存在」这一种业务拒绝（P0001）；权限/缺函数/网络错误一律不算 */
  function isProjectLinkMissing(e) {
    var body = (e && e.body) || null;
    var msg = String((e && e.message) || (body && body.message) || '');
    return !!(body && body.code === 'P0001' && msg.indexOf('项目关联不存在') >= 0);
  }
  Object.assign(API, {
    /* ---------- 只读 ---------- */
    projects: function () {
      return read('v_projects', 'select=*&order=updated_at.desc');
    },
    project: function (id) {
      return read('v_projects', 'select=*&id=eq.' + pjq(id) + '&limit=1')
        .then(function (r) { return (r && r[0]) || null; });
    },
    /* 量化结果条目。SQL #17 只给 v_projects.result_count / result_natures（去重数组，只供筛选），
       没有逐条视图；先探 v_project_results（SQL #18 落地后本方法自动切换、无需再改代码），
       取不到再回落 project_results 的只读 select（§9 已 grant select、RLS owner_all；本前端零写该表）。 */
    projectResults: function (projectId) {
      var q = 'select=*&project_id=eq.' + pjq(projectId) + '&order=sort_index.asc,created_at.asc';
      return read('v_project_results', q).catch(function () { return read('project_results', q); })
        .then(function (r) { return r || []; });
    },
    /* 项目 → 节点（F01 关联知识数 / F08 第一分区）。SQL #17 的 v_interview_relations 只覆盖
       subject_type='interview_question'，项目端点没有官方视图；v_relations 的端点连接方式未知
       （若按 nodes 内连接会把项目行整行滤掉），故读 relations 只读表（§9 grant select，零写入）。 */
    projectNodeLinks: function (projectId) {
      return read('relations', 'select=*&subject_type=eq.project&from_node=eq.' + pjq(projectId) +
        '&invalidated_at=is.null&order=created_at.asc').then(function (r) { return r || []; });
    },
    /* 节点页反查：哪些项目把本节点作为关联目标（F08 双向一致里的「节点页也能看到项目」） */
    nodeProjectLinks: function (nodeId) {
      return read('relations', 'select=*&subject_type=eq.project&to_node=eq.' + pjq(nodeId) +
        '&invalidated_at=is.null&order=created_at.asc').then(function (r) { return r || []; });
    },
    /* 问题 → 项目（F08 第二分区）：官方视图，按 project_id 过滤即项目页「被引用的面试问题」 */
    projectQuestionLinks: function (projectId) {
      return read('v_interview_relations', 'select=*&project_id=eq.' + pjq(projectId) +
        '&invalidated_at=is.null&order=created_at.desc').then(function (r) { return r || []; });
    },
    /* 反推入口（F11）：还没挂到任何项目的面试问题 = 在用问题 减去 已有项目端点的题。
       PostgREST 不支持跨视图差集，这里两读在浏览器侧做集合差，ids 取自同一张 relations 表。
       BUG-283（批321）：关系侧补 invalidated_at=is.null——项目软删会把其关系行打失效标记，
       未过滤时失效行把题目挤出「未归属」组并把已删项目名标为「已关联」。 */
    projectOrphanQuestions: function (limit) {
      var cap = limit || 200;
      return Promise.all([
        read('v_interview_questions', 'select=id,seq,question,company,position,round,happened_at,session_id' +
          '&deleted_at=is.null&session_deleted_at=is.null&order=created_at.desc&limit=' + cap),
        read('v_interview_relations', 'select=question_id,project_id&project_id=not.is.null&invalidated_at=is.null&limit=500')
      ]).then(function (r) {
        var qs = r[0] || [], rels = r[1] || [];
        var taken = {};
        rels.forEach(function (x) { if (x.question_id) taken[x.question_id] = 1; });
        return qs.filter(function (x) { return !taken[x.id]; });
      });
    },
    /* 反推入口分组口径（BUG-275，批313）：同一组两读，把面试问题按「是否已有项目端点」分成
       linked / orphan 两组返回；linked 行附 linked_projects（项目 id 数组，供界面标注已关联项目）。
       与 projectOrphanQuestions 同视图同过滤（v_interview_questions 软删过滤 + v_interview_relations
       项目端点且 invalidated_at=is.null，BUG-283 批321 补失效过滤），零 SQL；
       projectOrphanQuestions 保持原语义不动。 */
    projectReverseQuestions: function (limit) {
      var cap = limit || 200;
      return Promise.all([
        read('v_interview_questions', 'select=id,seq,question,company,position,round,happened_at,session_id' +
          '&deleted_at=is.null&session_deleted_at=is.null&order=created_at.desc&limit=' + cap),
        read('v_interview_relations', 'select=question_id,project_id&project_id=not.is.null&invalidated_at=is.null&limit=500')
      ]).then(function (r) {
        var qs = r[0] || [], rels = r[1] || [];
        var byQ = {};
        rels.forEach(function (x) {
          if (!x.question_id) return;
          (byQ[x.question_id] = byQ[x.question_id] || []).push(x.project_id);
        });
        var out = { linked: [], orphan: [] };
        qs.forEach(function (x) {
          if (byQ[x.id] && byQ[x.id].length) { x.linked_projects = byQ[x.id]; out.linked.push(x); }
          else out.orphan.push(x);
        });
        return out;
      });
    },
    /* ---------- 写（全部走 SQL #17 RPC） ---------- */
    projectUpsert: function (p) { return call('fn_project_upsert', { p: p || {} }); },
    projectDelete: function (id) { return call('fn_project_delete', { p_project: id }); },
    projectRestore: function (id) { return call('fn_project_restore', { p_project: id }); },
    projectArchive: function (id, archived) {
      return call('fn_project_archive', { p_project: id, p_archived: archived !== false });
    },
    projectPurge: function (id, confirm) {
      return call('fn_project_purge', { p_project: id, p_confirm: String(confirm == null ? '' : confirm) });
    },
    projectResultUpsert: function (p) { return call('fn_project_result_upsert', { p: p || {} }); },
    projectResultDelete: function (id) { return call('fn_project_result_delete', { p_result: id }); },
    projectLinkNode: function (projectId, nodeId, type, note) {
      return call('fn_project_link_node', {
        p_project: projectId, p_node: nodeId, p_type: type, p_note: String(note == null ? '' : note)
      });
    },
    /* BUG-240（批234）：解除入口统一口径。项目↔问题（面试问题）关联由 fn_relation_create_to_project
       建成 subject_type='interview_question' / to_type='project' 的 relations 行；而 fn_project_link_remove
       只认项目→节点（subject_type='project' / to_type='node'）行，对前者判「项目关联不存在」→ 400，
       界面解除失败。此处先走项目关联解除（保住项目→节点原语义），仅当服务端明确回
       P0001「项目关联不存在」时才回落 fn_relation_delete（同表同 id、同一 relation_delete 留痕，
       计数随行删除归零）；401/403/缺函数(PGRST202) 一律原样抛出，不吞成回落。
       SQL #44 落地（库端 dispatcher 同时认两种口径）后首调即成功，回落分支自然闲置。 */
    projectLinkRemove: function (relationId) {
      return call('fn_project_link_remove', { p_relation: relationId }).catch(function (e) {
        if (!isProjectLinkMissing(e)) throw e;
        return call('fn_relation_delete', { p_relation: relationId });
      });
    },
    projectLinkQuestion: function (questionId, projectId, type, note) {
      return call('fn_relation_create_to_project', {
        p_question: questionId, p_project: projectId, p_type: type || '实战案例应用',
        p_note: String(note == null ? '' : note)
      });
    },
    projectSearch: function (q, limit, offset) {
      return call('fn_project_search', {
        p_query: String(q == null ? '' : q), p_limit: limit || 20, p_offset: offset || 0
      });
    },
    projectStats: function () { return call('fn_project_stats', {}); },
    /* ---------- 批次八十七：M6-F02 自定义字段（SQL #29 配套；PGRST202/404 → 模块内降级） ---------- */
    projectFields: function (projectId) {
      return read('v_project_fields', 'select=*&project_id=eq.' + pjq(projectId) +
        '&order=sort_index.asc,created_at.asc').then(function (r) { return r || []; });
    },
    projectFieldUpsert: function (p) { return call('fn_project_field_upsert', { p: p || {} }); },
    projectFieldDelete: function (id) { return call('fn_project_field_delete', { p_field: id }); },
    nodeMove: function (id, parent, expectRev) { return call('fn_node_move', { p_node: id, p_new_parent: parent || null, p_expect_rev: expectRev || null }); },
    nodeCopy: function (id, parent, mode, renames, dryRun) { return call('fn_node_copy', { p_node: id, p_target_parent: parent || null, p_mode: mode || 'full', p_renames: renames || null, p_dry_run: !!dryRun }); },
    nodeMerge: function (source, target, keepBlocks, expectRev) { return call('fn_node_merge', { p_source: source, p_target: target, p_keep_blocks: keepBlocks && keepBlocks.length ? keepBlocks : null, p_expect_rev: expectRev || null }); }
  });

  /* ================= 批次一一四（M6-F07/F09 接线激活）：产出物逐条追踪 + 盲区库端持久化 =================
     契约来源：SQL #30 / #31（批次101 交付，产库未执行时调用方按 PGRST202/404 探测降级）。
     fn_project_deliverable_upsert(jsonb) 白名单键 id/project_id/title/body/sort_index → 返回整行；
     fn_project_deliverable_delete(uuid) → {deleted,id,refsCascaded}；
     fn_project_deliverable_link(jsonb) 白名单键 deliverable_id/ref_kind/node_id/question_id/note
       → 返回引用整行 + {linked:true, existed}（同产出物同目标幂等改备注）；
     fn_project_deliverable_unlink(uuid) → {deleted,id}；
     fn_project_blind_create(jsonb) 白名单键 title/note/project_id → 返回整行（project_name 服务端快照）；
     fn_project_blind_list(text,integer) → {items,status,limit}（created_at 倒序）；
     fn_project_blind_resolve(uuid,text,text) p_action=assign|dismiss → 整行 + {changed}（幂等）。 */
  Object.assign(API, {
    /* ---------- 只读视图（SQL #30/#31） ---------- */
    projectDeliverables: function (projectId) {
      return read('v_project_deliverables', 'select=*&project_id=eq.' + pjq(projectId) +
        '&order=sort_index.asc,created_at.asc').then(function (r) { return r || []; });
    },
    deliverableRefs: function (projectId) {
      return read('v_deliverable_refs', 'select=*&project_id=eq.' + pjq(projectId) +
        '&order=created_at.asc').then(function (r) { return r || []; });
    },
    /* ---------- 写（SQL #30 产出物逐条） ---------- */
    deliverableUpsert: function (p) { return call('fn_project_deliverable_upsert', { p: p || {} }); },
    deliverableDelete: function (id) { return call('fn_project_deliverable_delete', { p_deliverable: id }); },
    deliverableLink: function (p) { return call('fn_project_deliverable_link', { p: p || {} }); },
    deliverableUnlink: function (refId) { return call('fn_project_deliverable_unlink', { p_ref: refId }); },
    /* ---------- 写（SQL #31 盲区条目） ---------- */
    blindCreate: function (p) { return call('fn_project_blind_create', { p: p || {} }); },
    blindList: function (status, limit) {
      return call('fn_project_blind_list', { p_status: status || null, p_limit: limit || 200 });
    },
    blindResolve: function (id, action, note) {
      return call('fn_project_blind_resolve', { p_item: id, p_action: action, p_note: note || null });
    }
  });

  /* 批次四十九（Batch B / IT-02~12）：把底层 read/call/list 暴露给模块层 ——
     mod-core 的 U.extLoad（读 v_block_ext / v_node_ext）与 mod-it* 直调 RPC（fn_block_items_set 等）都走这三个口 */
  API.read = read;
  API.call = call;
  API.list = list;
  /* BUG-246：标记「自动归属打标已内建在数据层」，b103 的 wrapCreateVersion 见此即不再二次包装
     （避免同一快照被 fn_version_scope 打两次；老 api.js 缓存无此标记时 b103 兜底包装仍生效）。 */
  API.createVersion.__zfScope = 1;
  root.ZF_API = API;
})(window);
