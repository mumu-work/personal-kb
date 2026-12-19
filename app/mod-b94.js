/* 批次九十四：IT 迭代方向·数据模型四行（均为「预留钩子」口径，默认值=现状，不动既有读写路径）
   A. IT-09 行级乐观锁·前端部分：中央包装 SB.rpc（真正收口点，api.js 内置包装与各模块 API.call 全经过）。
      · 15+3 个 rev 函数（SQL #20 的 15 个 + SQL #32 的 move/copy/merge）调用时若未显式传 p_expect_rev，
        从 EXT 缓存（v_block_ext / v_node_ext，SQL #19/#20 既有）注入期望 rev；EXT 缺失→不注入→legacy 三态跳过。
      · 冲突（200 返回 {conflict:true, currentRev}）：缓存对齐 currentRev + 防抖整刷 + reject 标记错误
        {code:'rev-conflict', zfConflict:true, message:'该内容已被另一处修改'}——
        调用方既有 catch（app.js fail / 各模块「保存失败：…」）原样带出文案、单次提示；
        万一无人 catch，unhandledrejection 安全网补一条精确 toast，保证「不静默覆盖」必提示。
      · 成功：目标行 rev 单点回读（select=id,rev&id=eq.<id>）刷新 EXT 缓存——成功返回体不带 rev（SQL #20 现状），
        不做乐观 +1（fn_block_save 无变化早退路径不触发 rev 进位，+1 会漂移）。
   B. IT-07 标签层级与同义词钩子：标签库弹窗头部注入「层级」入口，自弹窗直读 v_tag_usage
      （parent_id / canonical_name / merged_into SQL #9 起既有）渲染父子树 + 父子聚合计数
      （M3-F22 计数复用演示：父行显示「聚合（自身 N）」）+ 同义词区（「合并保留同义词」位可见化）。
      写入走 fn_tag_parent_set（SQL #33 配套）：PGRST202/404 → ready=false，下拉置灰
      「层级设置未就绪（待执行 SQL #33）」，展示全程只读可用。
   C. IT-10 / IT-11：数据层（SQL #19/#20）与界面钩子（mod-it10 角色徽标 / mod-it11 段序锚点）均已上线，
      本模块零改动，仅冒烟验证。
   模块守卫：ZM.define 存在且未注册过；index.html 冻结不动。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) return;
  if (window.ZF_B94) return;

  var REV_TABLE = {
    /* blocks（SQL #20 十一个 + SQL #25 来源写入） */
    fn_block_save: ['p_block', 'block'], fn_block_rename: ['p_block', 'block'],
    fn_block_move: ['p_block', 'block'], fn_block_relocate: ['p_block', 'block'],
    fn_block_delete: ['p_block', 'block'], fn_block_extra_set: ['p_block', 'block'],
    fn_block_extra_clear: ['p_block', 'block'], fn_block_items_set: ['p_block', 'block'],
    fn_block_render_mode_set: ['p_block', 'block'], fn_block_source_anchor_set: ['p_block', 'block'],
    fn_block_source_page_set: ['p_block', 'block'], fn_block_source_set: ['p_block', 'block'],
    /* nodes（SQL #20 四个 + SQL #32 树操作：仅 move/merge 有 p_expect_rev，故只这两个注入）
       BUG-266①：fn_node_copy 真实签名是 5 参（p_node/p_target_parent/p_mode/p_renames/p_dry_run），
       函数体内没有 p_expect_rev。此前把 copy 列入本表 → 有 rev 缓存的节点被注入第 6 参 →
       PostgREST 按命名参数找不到匹配签名，回 404 PGRST202（"Could not find the function …"），
       预检/写库全链断；而空参探测走 5 参仍回 400 P0001 → probe 判就绪把闸门打开（假就绪）。
       故 copy 必须从本表移除，走真实 5 参。 */
    fn_node_update: ['p_node', 'node'], fn_node_role_set: ['p_node', 'node'],
    fn_node_set_status: ['p_node', 'node'], fn_node_trash: ['p_node', 'node'],
    fn_node_move: ['p_node', 'node'], fn_node_merge: ['p_source', 'node']
  };

  /* BUG-268（批384）：fn_node_restore 真实签名只有 p_node（docs/DATA_DICTIONARY 一·关键 SQL 记录；
     无 p_expect_rev——与 BUG-266① copy 同理，注入第 2 参会被 PostgREST 打成 404 PGRST202、恢复全链断），
     故**不能进 REV_TABLE**。但恢复会让整棵子树 rev 进位（批384 产库实测：trash 0→1、restore 1→2，
     子节点级联同幅进位），不入跟踪 = 恢复后 EXT 缓存仍持旧 rev，紧接着再删同一节点
     （fn_node_trash 在表内）注入旧 p_expect_rev → 服务端回 {conflict:true} 误报
     「该内容已被另一处修改」（b94 对齐整刷后重试才成功）。
     口径：不注入期望 rev；成功后先单点回读（与 move/merge 同一个 resync），再 extLoad(true)
     全量对齐子树级联进位（子节点也在缓存里，单点不够），await 后再交还调用方——
     恢复返回体（restored/revivedRelations）与调用方语义零变化。 */
  var RESYNC_AFTER = {
    fn_node_restore: ['p_node', 'node']
  };

  var S = { ready: false, probed: false, rows: null };
  var refreshTimer = null;

  function U() { return ZM.u || {}; }
  function A() { return ZM.api || {}; }
  function toast(m) { try { A().toast(m); } catch (e) {} }
  function extBucket(kind) {
    var E = U().ext ? U().ext() : { block: {}, node: {} };
    return kind === 'block' ? E.block : E.node;
  }
  function revOf(kind, id) {
    var row = extBucket(kind)[String(id)];
    return row && typeof row.rev === 'number' ? row.rev : null;
  }
  function setRev(kind, id, rev) {
    var b = extBucket(kind); var k = String(id);
    b[k] = Object.assign(b[k] || { id: k }, { rev: rev });
  }
  function scheduleRefresh() {
    if (refreshTimer) return;
    refreshTimer = setTimeout(function () {
      refreshTimer = null;
      try { A().refresh(); } catch (e) {}
    }, 350);
  }

  /* 成功后目标行 rev 单点回读；视图缺失/未登录 → 静默（保持 legacy 降级） */
  function resync(kind, id) {
    if (id == null) return Promise.resolve();
    var view = kind === 'block' ? 'v_block_ext' : 'v_node_ext';
    return A().API.read(view, 'select=id,rev&id=eq.' + id).then(function (rows) {
      rows = Array.isArray(rows) ? rows : [];
      if (rows[0] && typeof rows[0].rev === 'number') setRev(kind, id, rows[0].rev);
    }).catch(function () {});
  }

  /* ---------- A. IT-09：SB.rpc 中央包装 ---------- */
  function wrapRpc() {
    var SB = window.SB;
    if (!SB || !SB.rpc || SB.rpc.__zfB94) return;
    var orig = SB.rpc;
    var wrapped = function (fn, args) {
      var meta = REV_TABLE[fn];
      var after = RESYNC_AFTER[fn];
      if (!meta && !after) return orig.call(SB, fn, args);
      args = args || {};
      var idParam = (meta || after)[0], kind = (meta || after)[1];
      var id = args[idParam];
      /* 显式传了 p_expect_rev 的调用方（mod-it20 / mod-b91）不覆盖；RESYNC_AFTER 成员不注入 */
      if (meta && args.p_expect_rev == null && id != null) {
        var rev = revOf(kind, id);
        if (rev != null) args = Object.assign({}, args, { p_expect_rev: rev });
      }
      return orig.call(SB, fn, args).then(function (r) {
        if (meta && r && r.conflict === true) {
          if (typeof r.currentRev === 'number') setRev(kind, id, r.currentRev);
          scheduleRefresh();
          var e = new Error('该内容已被另一处修改');
          e.code = 'rev-conflict'; e.zfConflict = true;
          throw e;
        }
        return resync(kind, id).then(function () {
          /* BUG-268：恢复级联进位整棵子树 rev，单点回读只够父节点——成功后全量对齐 EXT 再交还 */
          if (after) {
            try {
              var u = U();
              if (u.extLoad) return u.extLoad(true).catch(function () {}).then(function () { return r; });
            } catch (e) {}
          }
          return r;
        });
      });
    };
    wrapped.__zfB94 = true;
    SB.rpc = wrapped;
  }

  /* 安全网：冲突错误若无人 catch，补一条精确提示（已有 catch 的路径不会触发，不双提示） */
  window.addEventListener('unhandledrejection', function (ev) {
    var r = ev && ev.reason;
    if (r && r.zfConflict) { toast('该内容已被另一处修改'); ev.preventDefault(); }
  });

  /* ---------- B. IT-07：标签层级钩子 ---------- */
  function isMissing(e) {
    return !!(e && (e.status === 404 || (e.body && e.body.code === 'PGRST202')));
  }
  function probe() {
    /* p_tag=null 触发函数内「标签不存在」校验：P0001=存在；PGRST202/404=未执行（SQL #33 待执行） */
    return A().API.call('fn_tag_parent_set', { p_tag: null, p_parent: null }).then(function () {
      S.probed = true; S.ready = true;
    }, function (e) {
      S.probed = true;
      S.ready = !!(e && e.body && e.body.code === 'P0001');
    });
  }
  function loadRows() {
    return A().API.read('v_tag_usage',
      'select=id,name,parent_id,merged_into,canonical_name,usage_count,definition&order=usage_count.desc,name.asc&limit=500');
  }

  function esc(s) { return U().esc ? U().esc(s) : String(s == null ? '' : s); }

  function aggOf(r, kids) {
    var s = r.usage_count || 0;
    (kids[r.id] || []).forEach(function (c) { s += aggOf(c, kids); });
    return s;
  }

  function paintTree() {
    var host = document.getElementById('zfB94TreeBody');
    if (!host) return;
    var stat = document.getElementById('zfB94Stat');
    if (stat) {
      stat.textContent = S.ready
        ? '层级写入已就绪（fn_tag_parent_set · SQL #33）；计数列：父行显示「聚合（自身 N）」'
        : '层级设置未就绪（待执行 SQL #33）· 当前为只读展示';
    }
    if (!S.rows) { host.innerHTML = '<p class="zfmod-meta">加载中…</p>'; return; }
    var byId = {}, kids = {}, roots = [], merged = [];
    S.rows.forEach(function (r) { byId[r.id] = r; });
    S.rows.forEach(function (r) {
      if (r.merged_into) { merged.push(r); return; }
      if (r.parent_id && byId[r.parent_id]) (kids[r.parent_id] = kids[r.parent_id] || []).push(r);
      else roots.push(r);
    });
    function optsFor(r) {
      /* 候选父级：非已合并、非自身、非自身后代（服务端另有环检测兜底） */
      var bad = {};
      (function mark(x) { bad[x.id] = 1; (kids[x.id] || []).forEach(mark); })(r);
      var h = '<option value="">（无父级）</option>';
      S.rows.forEach(function (c) {
        if (c.merged_into || bad[c.id]) return;
        h += '<option value="' + c.id + '"' + (r.parent_id === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>';
      });
      return h;
    }
    var html = '';
    (function walk(list, depth) {
      list.forEach(function (r) {
        var own = r.usage_count || 0, total = aggOf(r, kids);
        html += '<div class="zf94-row" style="padding-left:' + (depth * 18 + 8) + 'px">' +
          '<span class="zf94-name">' + esc(r.name) + '</span>' +
          '<span class="zf94-cnt" title="父子聚合计数（M3-F22 复用）：自身 ' + own + ' 次' +
            (total !== own ? '，含子级共 ' + total + ' 次' : '') + '">' +
            (total !== own ? total + '（自身 ' + own + '）' : String(own)) + '</span>' +
          (r.definition ? '<span class="zf94-def" title="' + esc(r.definition) + '">' + esc(r.definition) + '</span>' : '') +
          '<select class="zf94-sel" data-tag="' + r.id + '"' +
            (S.ready ? '' : ' disabled title="层级设置未就绪（待执行 SQL #33）"') +
            ' aria-label="设置「' + esc(r.name) + '」的父标签">' + optsFor(r) + '</select>' +
          '</div>';
        walk(kids[r.id] || [], depth + 1);
      });
    })(roots, 0);
    if (merged.length) {
      html += '<div class="zf94-sec">同义词（合并保留 · merged_into）</div>';
      merged.forEach(function (r) {
        html += '<div class="zf94-row zf94-syn" style="padding-left:8px">' +
          '<span class="zf94-name">' + esc(r.name) + '</span>' +
          '<span class="zf94-cnt">' + (r.usage_count || 0) + '</span>' +
          '<span class="zf94-def">→ ' + esc(r.canonical_name || '主标签') + '</span></div>';
      });
    }
    host.innerHTML = html || '<p class="zfmod-meta">暂无标签</p>';
  }

  function onSelChange(e) {
    var sel = e.target && e.target.closest ? e.target.closest('select.zf94-sel') : null;
    if (!sel) return;
    if (!S.ready) { toast('层级设置未就绪（待执行 SQL #33）'); paintTree(); return; }
    var tagId = sel.getAttribute('data-tag');
    var parent = sel.value || null;
    sel.disabled = true;
    A().API.call('fn_tag_parent_set', { p_tag: tagId, p_parent: parent }).then(function (r) {
      toast(parent ? '已设置父标签' : '已清除父级');
      return loadRows().then(function (rows) { S.rows = rows; paintTree(); });
    }).catch(function (err) {
      if (isMissing(err)) { S.ready = false; toast('层级设置未就绪（待执行 SQL #33）'); }
      else toast('设置失败：' + (err && err.message ? err.message : err));
      paintTree();
    });
  }

  function openTree() {
    var u = U();
    if (!u.openModal) { toast('弹窗组件未就绪'); return; }
    u.openModal('zfB94TagTree', '标签层级 · 父子聚合与同义词（预留钩子）',
      '<div class="zf94-wrap"><p class="zfmod-meta" id="zfB94Stat"></p><div id="zfB94TreeBody"></div></div>');
    var host = document.getElementById('zfB94TreeBody');
    if (host && !host.__zf94Bound) { host.__zf94Bound = 1; host.addEventListener('change', onSelChange); }
    S.rows = null;
    paintTree();
    loadRows().then(function (rows) { S.rows = rows; paintTree(); })
      .catch(function (e) {
        if (host) host.innerHTML = '<p class="zfmod-meta">标签数据加载失败：' + esc(e && e.message ? e.message : e) + '</p>';
      });
    /* 未就绪时每次打开重探测（SQL #33 执行后无需刷新页面即激活，与 mod-it19 同口径） */
    if (!S.probed || !S.ready) probe().then(paintTree);
  }

  /* 入口：标签库弹窗（mod-tag zf80Drawer）头部注入「层级」按钮；每次打开重注入，幂等 */
  function injectEntry() {
    var head = document.querySelector('#zf80Drawer .zfmod-head');
    if (!head || head.querySelector('#zfB94Entry')) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'zfB94Entry';
    btn.className = 'zfmod-btn zf94-entry';
    btn.textContent = '层级';
    btn.title = '标签层级 · 父子聚合与同义词（IT-07 预留钩子）';
    btn.addEventListener('click', openTree);
    var x = head.querySelector('.zfmod-x') || head.lastChild;
    head.insertBefore(btn, x || null);
  }
  function armEntry() {
    var lib = window.ZF_LK80;
    if (!lib || lib.__zfB94Armed || typeof lib.openLib !== 'function') return;
    lib.__zfB94Armed = true;
    var orig = lib.openLib;
    lib.openLib = function () {
      var r = orig.apply(this, arguments);
      setTimeout(injectEntry, 0);
      return r;
    };
  }

  ZM.define('b94', {
    init: function () {
      U().style && U().style('zf94-style',
        '.zf94-entry{margin-right:8px;padding:3px 10px;font-size:12px}' +
        '.zf94-row{display:flex;align-items:center;gap:8px;padding:5px 4px;border-bottom:1px dashed var(--line,#e3e8e4);flex-wrap:wrap}' +
        '.zf94-name{font-weight:600;font-size:13px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
        '.zf94-cnt{flex:0 0 auto;font-size:11px;padding:1px 8px;border-radius:9px;background:var(--soft,#eef3ef);color:var(--muted,#667)}' +
        '.zf94-def{flex:1 1 120px;font-size:11px;color:var(--muted,#667);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:60px}' +
        '.zf94-sel{flex:0 0 auto;max-width:140px;font-size:12px;padding:2px 4px}' +
        '.zf94-sec{margin:10px 4px 4px;font-size:12px;font-weight:700;color:var(--muted,#667)}' +
        '.zf94-syn .zf94-name{opacity:.66;font-weight:400}' +
        '@media (max-width:480px){.zf94-sel{max-width:110px}.zf94-row{gap:5px}}');
      wrapRpc();
      armEntry();
    }
  });

  /* 冒烟探针（只读） */
  window.ZF_B94 = {
    version: 'b94',
    ready: function () { return S.ready; },
    state: S,
    revOf: revOf,
    openTree: openTree,
    REV_TABLE: REV_TABLE,
    RESYNC_AFTER: RESYNC_AFTER
  };
})();
