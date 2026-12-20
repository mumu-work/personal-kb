/* 知返 · 批次七十四（M5-F04 设置当前位置 + M1-F11 首屏空态 + M5-F08 快照按模块隔离 + BUG-183 窄屏溢出）
   事实（批次74 全链核查）：
     - M5-F04（需求表 tblnTU7B3NdBrM9W 原文）「同模块只保留一个书签；重设时提示并保留旧值于变更摘要」。
       改前：#bookmarkBtn 直接 fn_node_update{bookmark_note}，无服务端互斥、无确认框、书签变更不落事件。
       改后：书签写入只走服务端 fn_node_bookmark_set（SQL #26）：同模块旧书签由服务端释放，
       旧值写进 events.detail（field/bookmark_old/bookmark_new），前端只做确认框与呈现。
       降级：SQL #26 未执行（PGRST202/404）→ 走前端互斥（逐个清旧 + 写新）并用既有
       fn_event_add 补一条变更摘要，界面明确标注「服务端互斥未就绪」。
       口径：以需求表原文「同模块只保留一个」为准（产库现存 2 个活体书签，分属 2 个模块，
       若按批次简报「全局唯一」加约束会与存量数据冲突，故按模块互斥，交付评论已声明差异）。
     - M1-F11（原文）「两按钮均可用；导入入口直达导入中心并预带模板示例」。
       改前：空态两入口在（批次二十八），但模板只有占位骨架（toast 明说「不含任何示例数据」）。
       改后：模板含 1 条可解析的示例节点（含各字段写法），并提示导入前替换或删除示例行。
     - M5-F08 残项：「列表按模块隔离」——状态与快照页新增模块筛选（全部 / 指定模块 / 未归属模块），
       指定模块走 fn_version_list(p_module) 服务端过滤；历史版本不回溯打标（口径：自新版本起生效），
       故未归属模块是合法且常见的取值，界面直说，不假装每个模块都有快照。
     - BUG-183（390px 横向溢出 141px，源 .block-actions / .it03-wrap）：批次七十二（commit 4801c8f，
       mod-it22.js）已先行修复并复测通过；本批不再重复注入同一段样式，只做 390px 回归复测，
       并保证本批新增控件（模块筛选条 / 变更摘要列表 / 归属下拉）自身不产生溢出。
   纪律：只读 v_* 与 fn_*，零表直写；index.html 零改动；app.js 只加一行 import（'b74'）。
   并行：批次七十二已占用 mod-it22.js 与 data-it22-act 命名空间，故本批用独立文件 mod-b74.js
   与独立命名空间 b74，两者互不串扰（互斥约束仍以服务端函数为准，前端只做呈现与降级）。 */
(function () {
  var ZM = window.ZF_MOD; if (!ZM) return;
  var U = ZM.u || {};
  var VER = 'b74';
  var NONE = '__none__';           /* 「未归属模块」选项值 */
  var state = {
    rpcReady: null,                /* fn_node_bookmark_set 是否就绪：null 未探测 / true / false */
    probing: false,
    busy: false,
    snapFilter: '',                /* '' 全部模块 / NONE 未归属模块 / module_id */
    snapRows: null,                /* 按模块过滤后的版本列表（缓存） */
    snapKey: ''                    /* 缓存对应的数据指纹 */
  };

  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return U.esc ? U.esc(s) : String(s == null ? '' : s); }
  function A() { return ZM.api; }
  function toast(m) { ZM.api.toast(m); }
  function curNode() { return ZM.api.nodeById(ZM.api.current.nodeId) || null; }
  function active() { return (A().D.active || []); }
  /* RPC 不存在判定：PostgREST 返回 404 + body.code=PGRST202（sb.js 只把 code 放在 body 里） */
  function isMissingFn(e) {
    if (!e) return false;
    if (e.code === 'PGRST202' || e.status === 404) return true;
    var b = e.body || {};
    return !!(b.code === 'PGRST202' || b.error === 'PGRST202');
  }
  function isAuthErr(e) { return !!(e && (e.code === 'unauthenticated' || e.status === 401)); }
  function errText(e) {
    var b = (e && e.body) || {};
    var m = e && (e.userMessage || e.message || b.message || b.hint || b.details);
    m = String(m || '').trim();
    return m.length > 140 ? m.slice(0, 140) + '…' : (m || '未知原因');
  }
  function modName(mid) {
    var list = A().D.modules || [];
    for (var i = 0; i < list.length; i++) if (String(list[i].module_id) === String(mid)) return list[i].name || '未命名模块';
    return '';
  }

  /* ==================== M5-F04 设置当前位置 ==================== */

  /* 接管 #bookmarkBtn：克隆替换并改 id。
     原因：宿主在 document 捕获阶段按 closest('#bookmarkBtn') 分发，模块监听器无法抢先；
     改 id 后宿主匹配不到（index.html 内联 prototype 监听也随克隆一并丢弃），流程由模块独占。 */
  function ensureBookmarkBtn() {
    var old = q('#bookmarkBtn');
    if (old && !q('#zf22BookmarkBtn')) {
      var btn = old.cloneNode(true);
      btn.id = 'zf22BookmarkBtn';
      btn.removeAttribute('id');
      btn.setAttribute('id', 'zf22BookmarkBtn');
      if (old.parentNode) old.parentNode.replaceChild(btn, old);
    }
    var b = q('#zf22BookmarkBtn');
    if (!b) return null;
    var n = curNode();
    var on = !!(n && String(n.bookmark_note || '').trim());
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.setAttribute('aria-label', on ? '取消当前位置' : '设为当前模块位置');
    b.title = on ? '取消当前位置书签'
      : '设为当前模块位置：同一模块只保留一个，重设会先提示，旧值记入变更摘要（服务端保证）';
    return b;
  }

  /* 同模块活体书签（互斥判定口径：同模块 + 未删除 + 备忘非空） */
  function peersOf(n) {
    if (!n) return [];
    return active().filter(function (x) {
      return String(x.id) !== String(n.id)
        && String(x.module_id) === String(n.module_id)
        && String(x.bookmark_note || '').trim();
    });
  }

  function openBookmarkModal(nodeId) {
    var n = ZM.api.nodeById(nodeId) || curNode();
    if (!n) { toast('没有可标记的节点'); return; }
    var peers = peersOf(n);
    var note0 = '已标记当前位置：' + (n.title || '');
    var body =
      '<p class="zfmod-note">「当前位置」用于记住现在整到哪、下次整什么。<b>同一模块只保留一个当前位置</b>：' +
      '重新设置会先提示，旧值会保留在变更摘要里。</p>'
      + (peers.length
        ? '<div class="zf22-warn"><b>本模块已有当前位置</b>'
          + peers.map(function (p) {
            return '<div>· ' + esc((p.number ? p.number + ' ' : '') + (p.title || ''))
              + '<br><span class="zfmod-note">旧备忘：' + esc(p.bookmark_note) + '</span></div>';
          }).join('')
          + '<div class="zfmod-note">继续将解除上面的旧当前位置（旧值记入变更摘要，不会丢失）。</div></div>'
        : '<div class="zfmod-note">本模块当前没有其它当前位置。</div>')
      + '<label class="zf22-field"><span>备忘（现在整到哪、下次整什么）</span>'
      + '<textarea id="zf22BmNote" rows="3" maxlength="200">' + esc(note0) + '</textarea></label>'
      + '<div class="zf22-acts">'
      + '<button type="button" class="zfmod-btn primary" data-b74-act="bm-set" data-nid="' + esc(n.id) + '">'
      + (peers.length ? '解除旧书签并设为当前位置' : '设为当前位置') + '</button>'
      + '<button type="button" class="zfmod-btn" data-b74-act="bm-cancel">取消</button>'
      + '</div>';
    U.openModal('zf22BookmarkModal', '设为当前模块位置', body);
    var ta = q('#zf22BmNote');
    if (ta) { try { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) {} }
  }

  function askClearBookmark(nodeId) {
    var n = ZM.api.nodeById(nodeId) || curNode();
    if (!n) return;
    var body = '<p class="zfmod-note">取消后，本节点不再是「当前位置」；该变更会记入变更摘要（旧值保留）。</p>'
      + '<div class="zf22-acts"><button type="button" class="zfmod-btn primary" data-b74-act="bm-clear" data-nid="' + esc(n.id) + '">取消当前位置</button>'
      + '<button type="button" class="zfmod-btn" data-b74-act="bm-cancel">返回</button></div>';
    U.openModal('zf22BookmarkModal', '取消当前位置', body);
  }

  /* 变更摘要事件（旧值必须留痕）：优先服务端 RPC 自带；降级路径用既有 fn_event_add 补一条。 */
  function writeFallbackEvent(nodeId, oldNote, newNote, moduleId, released) {
    var detail = {
      field: 'bookmark_note',
      bookmark_old: oldNote == null ? '' : String(oldNote),
      bookmark_new: newNote == null ? '' : String(newNote),
      nodeTitle: (ZM.api.nodeById(nodeId) || {}).title || '',
      moduleId: moduleId || '',
      source: 'mod-b74-degraded'
    };
    if (released && released.length) {
      detail.released = released.map(function (p) {
        return { id: p.id, title: p.title, old: p.bookmark_note };
      });
    }
    try {
      return A().API.call('fn_event_add', {
        p_object: 'nodes', p_id: nodeId, p_action: 'update', p_detail: detail
      }).catch(function (e) { console.warn('[b74] 变更摘要事件未写入：' + errText(e)); });
    } catch (e) { return Promise.resolve(); }
  }

  /* 降级路径：SQL #26 未执行时，前端先清同模块旧书签再写新书签，并补一条变更摘要。 */
  function degradedSet(nodeId, note) {
    var n = ZM.api.nodeById(nodeId);
    if (!n) { toast('节点不存在'); return Promise.reject(new Error('节点不存在')); }
    var peers = peersOf(n);
    var chain = Promise.resolve();
    peers.forEach(function (p) {
      chain = chain.then(function () { return A().API.updateNode(p.id, { bookmark_note: null }); });
    });
    return chain
      .then(function () { return A().API.updateNode(nodeId, { bookmark_note: note }); })
      .then(function () {
        return writeFallbackEvent(nodeId, peers.length ? peers[0].bookmark_note : '', note, n.module_id, peers);
      })
      .then(function () {
        return A().refresh ? A().refresh() : null;
      })
      .then(function () {
        U.close('zf22BookmarkModal');   /* 降级路径同样关闭确认弹窗，避免弹窗挡住后续操作 */
        toast('已设为当前位置（服务端互斥未就绪，本次为前端兼容处理）');
      });
  }

  function applyBookmark(nodeId, note) {
    if (state.busy) return;
    state.busy = true;
    var n = ZM.api.nodeById(nodeId);
    var peers = n ? peersOf(n) : [];
    var done = function () { state.busy = false; };
    if (state.rpcReady === false) {
      return degradedSet(nodeId, note).then(done, function (e) { done(); toast('设置失败：' + errText(e)); });
    }
    var p = A().API.call('fn_node_bookmark_set', { p_node: nodeId, p_note: note || null })
      .then(function (r) {
        U.close('zf22BookmarkModal');
        var rel = (r && r.released) || [];
        toast(rel.length
          ? ('已设为当前位置；服务端已解除 ' + rel.length + ' 个旧书签（旧值记入变更摘要）')
          : '已设为当前模块位置');
        return A().refresh ? A().refresh() : null;
      })
      .catch(function (e) {
        if (isMissingFn(e)) {
          /* 服务端函数不存在 → 降级（并记住状态，后续不再重复探测失败） */
          state.rpcReady = false;
          return degradedSet(nodeId, note).then(function () {
            toast('已设为当前位置（服务端互斥未就绪：SQL #26 未执行，本次为前端兼容处理）');
          });
        }
        throw e;
      });
    p.then(done, function (e) { done(); toast('设置失败：' + errText(e)); });
  }

  /* RPC 探测：传 null 节点必须撞「节点不存在」业务错（P0001），而不是 PGRST202/404。
     未登录时 guard() 抛 AuthError → 状态保持 unknown（null），等有数据后由 paint() 复探。 */
  function probeRpc() {
    if (state.probing) return Promise.resolve(state.rpcReady);
    state.probing = true;
    return A().API.call('fn_node_bookmark_set', { p_node: null, p_note: null })
      .then(function () { state.rpcReady = true; })
      .catch(function (e) {
        if (isAuthErr(e)) { state.rpcReady = null; return; }
        state.rpcReady = !isMissingFn(e);
      })
      .then(function () { state.probing = false; return state.rpcReady; });
  }

  /* ==================== M1-F11 首屏空态（两入口 + 模板示例） ==================== */

  /* 模板含 1 条示例节点：字段写法齐全，可直接「生成导入预览」看效果。
     口径：示例只为示范格式，导入前应替换或删除；界面与提示都会讲清。 */
  function templateText() {
    return [
      '# 示例模块：设备点检日常',
      '## 示例章节：班次点检',
      '#### 示例节点：点检三步法',
      '[位置说明] 示例内容——点检要解决的是「谁在什么时间点检了哪台设备」，边界是只记本班次，不做历史追溯。',
      '[我的理解] 示例内容——先看外观、再看运行、最后看数据；任何一项缺证据就记成待确认，不凭印象下结论。',
      '[待确认] 示例内容——异常停机是否需要当场拍照留档？留档保存多久？',
      '[来源] 内部规范 ｜ 示例出处（请替换） ｜ 2026-12-01 ｜ 中'
    ].join('\n');
  }

  function fillTemplate(why) {
    var ta = q('#importText');
    if (!ta) { toast('导入中心未就绪，请稍后重试'); return false; }
    ta.value = templateText();
    var pv = q('#importPreview');
    if (pv) pv.hidden = true;               /* 预览与新内容不一致 → 隐藏，确认写入入口随之不可点 */
    toast((why || '模板已载入') + '（含 1 条示例节点）：导入前请把示例内容换成你的内容，或删掉示例行再写入');
    return true;
  }

  /* 接管导入中心「载入模板骨架」按钮：改 id 后宿主匹配不到，模板内容由模块提供（含示例）。 */
  function ensureLoadTplBtn() {
    var old = q('#loadTplBtn');
    if (old && !q('#zf22LoadTplBtn')) {
      var btn = old.cloneNode(true);
      btn.setAttribute('id', 'zf22LoadTplBtn');
      btn.setAttribute('data-b74-act', 'tpl-load');
      if (old.parentNode) old.parentNode.replaceChild(btn, old);
    }
    var b = q('#zf22LoadTplBtn');
    if (b) {
      b.title = '载入带示例的模板（含 1 条示例节点，导入前请替换或删除）';
      b.setAttribute('aria-label', '载入模板（含 1 条示例节点）');
    }
    return b;
  }

  /* 接管空态「导入模板」入口：改 id 后宿主匹配不到，流程由模块独占（直达导入中心 + 预带示例）。
     同时把空态说明文字改成与实际行为一致（模板现在含 1 条示例节点，不再是「不含任何示例数据」）。 */
  function ensureEmptyEntry() {
    var old = q('#zfEmptyImportTpl');
    if (old && !q('#zf22EmptyImportTpl')) {
      var btn = old.cloneNode(true);
      btn.setAttribute('id', 'zf22EmptyImportTpl');
      btn.setAttribute('data-b74-act', 'empty-import');
      if (old.parentNode) old.parentNode.replaceChild(btn, old);
    }
    var box = q('#zfModuleEmpty');
    if (box) {
      var note = q('small', box);
      if (note && !note.getAttribute('data-b74-note')) {
        note.setAttribute('data-b74-note', '1');
        note.textContent = '「导入模板」打开导入中心并预带模板示例（含 1 条示例节点，导入前请替换或删除）；'
          + '「新建模块」直接打开新建模块弹窗。';
      }
    }
    return q('#zf22EmptyImportTpl');
  }

  function gotoImportWithTemplate() {
    A().nav('import');
    setTimeout(function () {
      if (!fillTemplate('已预带模板示例')) toast('导入中心未就绪，请稍后重试');
    }, 80);
  }

  /* ==================== M5-F08 快照按模块隔离 ==================== */

  function moduleOptions() {
    var mods = (A().D.modules || []).slice().sort(function (a, b) {
      return String(a.name || '').localeCompare(String(b.name || ''), 'zh');
    });
    return mods.map(function (m) {
      return { id: String(m.module_id), name: (m.name || '未命名模块') + (m.archived_at ? '（已归档）' : '') };
    });
  }

  function ensureSnapFilter() {
    var panel = q('[data-tab-panel-id="snapshots"]');
    if (!panel) return null;
    var bar = q('#zf22SnapFilter');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'zf22SnapFilter';
      bar.className = 'zf22-bar';
      panel.insertBefore(bar, panel.firstChild);
    }
    var sel = q('#zf22SnapSel', bar);
    if (!sel) {
      bar.innerHTML = '<label class="zf22-bar-label" for="zf22SnapSel">按模块隔离</label>'
        + '<select id="zf22SnapSel" class="zf22-sel"></select>'
        + '<span class="zf22-bar-hint" id="zf22SnapHint"></span>';
      sel = q('#zf22SnapSel', bar);
      sel.addEventListener('change', function () {
        state.snapFilter = sel.value || '';
        state.snapRows = null;
        renderSnapshotList();
      });
    }
    var want = state.snapFilter;
    var html = '<option value="">全部模块</option>';
    moduleOptions().forEach(function (m) {
      html += '<option value="' + esc(m.id) + '">' + esc(m.name) + '</option>';
    });
    html += '<option value="' + NONE + '">未归属模块（历史版本）</option>';
    if (sel.innerHTML !== html) {
      sel.innerHTML = html;
      sel.value = want;
      if (sel.value !== want) { sel.value = want === NONE ? NONE : (want ? want : ''); }
    } else {
      sel.value = want;
    }
    return bar;
  }

  /* 取当前筛选下的版本列表：指定模块走服务端 p_module；「未归属模块」在前端筛（历史版本不回溯打标）。 */
  function snapRows() {
    var f = state.snapFilter;
    var all = (A().D.versions || []).slice();
    if (!f) return all;
    if (f === NONE) return all.filter(function (v) { return !v.scope_module; });
    var key = 'm:' + f + ':' + all.length + ':' + (all[0] && all[0].created_at || '');
    if (state.snapRows && state.snapKey === key) return state.snapRows;
    return A().API.versions(f, 50).then(function (rows) {
      state.snapRows = rows || [];
      state.snapKey = key;
      return state.snapRows;
    }).catch(function (e) {
      toast('按模块取快照失败：' + errText(e));
      return [];
    });
  }

  function snapCardHtml(v) {
    var badge = v.scope_module
      ? '<span class="zf22-badge">模块：' + esc(modName(v.scope_module) || '未命名模块') + '</span>'
      : '<span class="zf22-badge none">未归属模块</span>';
    return '<article class="panel snapshot-card zf22-card">'
      + '<div class="snapshot-head"><div><h3>' + esc(v.label || '进度快照') + '</h3>'
      + '<p>' + esc(ZM.api.when ? ZM.api.when(v.created_at) : (v.created_at || '')) + ' · ' + esc(v.kind || 'manual') + '</p></div>'
      + '<span class="badge outline">节点 ' + (v.node_count == null ? '—' : v.node_count) + ' · 区块 ' + (v.block_count == null ? '—' : v.block_count) + '</span></div>'
      + '<div class="snapshot-bookmark"><span>' + badge + '</span></div>'
      + '<div class="snapshot-foot"><span>静态保留节点标题与编号 · 不含正文</span>'
      + '<button type="button" class="btn btn-sm zf-snap-open" data-zf-snap-open="' + esc(v.id || '') + '">查看当时节点（只读）</button></div>'
      + '<div class="zf22-scope"><span class="zfmod-note">归属模块</span>'
      + '<select class="zf22-sel small" data-b74-act="snap-scope" data-vid="' + esc(v.id || '') + '">'
      + '<option value="">未归属模块</option>'
      + moduleOptions().map(function (m) {
        return '<option value="' + esc(m.id) + '"' + (String(v.scope_module || '') === m.id ? ' selected' : '') + '>' + esc(m.name) + '</option>';
      }).join('')
      + '</select></div>'
      + '</article>';
  }

  function renderSnapshotList() {
    var host = q('#snapshotList');
    if (!host) return;
    var f = state.snapFilter;
    var bar = ensureSnapFilter();
    var hint = q('#zf22SnapHint');
    Promise.resolve(snapRows()).then(function (rows) {
      if (q('#snapshotList') !== host) return;
      var html = rows.map(snapCardHtml).join('');
      if (!rows.length) {
        var msg = f === NONE
          ? '没有未归属模块的历史版本。'
          : (f ? ('该模块下暂无快照。版本归属「自新版本起生效」，历史版本不回溯打标；'
              + '给版本打上归属模块后会出现在这里。') : '尚无快照');
        html = '<div class="position-note"><span><svg><use href="#i-clock"/></svg></span><span><strong>' + esc(msg) + '</strong> '
          + '保存进度快照后，这里按里程碑列出，只保留标题与编号，不含正文。</span></div>';
      }
      host.innerHTML = html;
      if (hint) {
        hint.textContent = f === NONE
          ? '当前只看未归属模块的历史版本（共 ' + rows.length + ' 条）'
          : (f ? ('当前只看「' + (modName(f) || '指定模块') + '」（共 ' + rows.length + ' 条）')
                : ('当前显示全部模块的快照（共 ' + rows.length + ' 条）'));
      }
      if (bar && !bar.parentNode) { /* 面板被重绘时补回 */ }
    });
  }

  /* ==================== M5-F04 变更摘要面板 ==================== */

  function bmEvents() {
    var evs = (A().D.events || []);
    return evs.filter(function (e) {
      var d = e && e.detail;
      if (!d || typeof d !== 'object') return false;
      return d.field === 'bookmark_note' || d.field === 'bookmark';
    }).slice(0, 8);
  }

  function renderBmSummary() {
    var host = q('#zf22BmSummary');
    if (!host) return;
    var evs = bmEvents();
    if (!evs.length) {
      host.innerHTML = '<div class="zfmod-note">还没有「当前位置」变更记录。设置或取消当前位置后，旧值会保留在这里（变更摘要），不会消失。</div>';
      return;
    }
    host.innerHTML = '<ul class="zf22-sumlist">' + evs.map(function (e) {
      var d = e.detail || {};
      var oldV = d.bookmark_old != null ? d.bookmark_old : (d.from || '');
      var newV = d.bookmark_new != null ? d.bookmark_new : (d.to || '');
      var rel = (d.released || []).map(function (r) {
        return esc(r.title || '') + '（旧：' + esc(r.old || '') + '）';
      }).join('、');
      return '<li><span class="zf22-sumtime">' + esc(ZM.api.when ? ZM.api.when(e.created_at) : (e.created_at || '')) + '</span>'
        + '<span class="zf22-sumbody">'
        + esc(d.nodeTitle || (e.object_id || '')) + '：'
        + '<s>' + esc(oldV || '（空）') + '</s> → <b>' + esc(newV || '（已取消）') + '</b>'
        + (rel ? ('<br><span class="zfmod-note">被解除的旧书签：' + rel + '</span>') : '')
        + (d.source === 'mod-b74-degraded' ? '<br><span class="zfmod-note">（降级写入：服务端互斥未就绪）</span>' : '')
        + '</span></li>';
    }).join('') + '</ul>';
  }

  function ensureSummaryPanel() {
    var panel = q('[data-tab-panel-id="events"]');
    if (!panel) return null;
    var box = q('#zf22BmSummary');
    if (!box) {
      box = document.createElement('div');
      box.id = 'zf22BmSummary';
      box.className = 'zf22-sum';
      var sec = document.createElement('section');
      sec.className = 'panel panel-pad';
      sec.style.marginTop = '12px';
      sec.innerHTML = '<div class="section-head"><div class="section-title"><h3>当前位置变更摘要</h3>'
        + '<small>旧值留痕</small></div></div>';
      sec.appendChild(box);
      panel.appendChild(sec);
    }
    return box;
  }

  /* ==================== 渲染编排 ==================== */

  function paint() {
    ensureBookmarkBtn();
    ensureLoadTplBtn();
    ensureEmptyEntry();
    ensureSnapFilter();
    ensureSummaryPanel();
    renderBmSummary();
    renderSnapshotList();
    /* 首次拿到数据（= 已登录）时复探服务端互斥函数是否就绪 */
    if (state.rpcReady === null && (A().D.active || []).length) probeRpc();
  }

  ZM.define('b74', {
    init: function () {
      U = ZM.u;
      U.style('zfB74Css',
        '.zf22-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 12px;padding:8px 10px;border:1px solid var(--line,#e5e7eb);border-radius:10px;background:var(--surface-2,#f8faf8)}'
        + '.zf22-bar-label{font-size:12px;color:var(--text-3,#6b7280);flex:none}'
        + '.zf22-sel{border:1px solid var(--line,#e5e7eb);border-radius:8px;background:var(--surface,#fff);color:var(--text,#111827);font-size:12px;padding:4px 8px;max-width:100%}'
        + '.zf22-sel.small{font-size:11px;padding:2px 6px}'
        + '.zf22-bar-hint{font-size:11px;color:var(--text-3,#6b7280)}'
        + '.zf22-card .snapshot-foot{display:flex;align-items:center;gap:8px;flex-wrap:wrap}'
        + '.zf22-badge{display:inline-block;font-size:10px;color:var(--text-3,#6b7280);border:1px solid var(--line,#e5e7eb);border-radius:999px;padding:1px 8px;background:var(--surface-2,#f8faf8)}'
        + '.zf22-badge.none{color:#b45309;border-style:dashed;border-color:#d97706}'
        + '.zf22-scope{display:flex;align-items:center;gap:6px;margin-top:6px;flex-wrap:wrap}'
        + '.zf22-sum{margin-top:4px}'
        + '.zf22-sumlist{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}'
        + '.zf22-sumlist li{display:flex;gap:8px;font-size:12px;line-height:1.6}'
        + '.zf22-sumtime{flex:none;color:var(--text-3,#6b7280);min-width:88px}'
        + '.zf22-sumbody{flex:1;min-width:0}'
        + '.zf22-field{display:flex;flex-direction:column;gap:4px;margin:4px 0 2px}'
        + '.zf22-field span{font-size:12px;color:var(--text-3,#6b7280)}'
        + '.zf22-field textarea{border:1px solid var(--line,#e5e7eb);border-radius:8px;background:var(--surface,#fff);color:var(--text,#111827);font-size:13px;padding:6px 9px;resize:vertical;font-family:inherit}'
        + '.zf22-warn{border:1px solid #f0c987;background:#fff8ec;border-radius:10px;padding:8px 10px;font-size:12px;line-height:1.6;color:#7a4b00}'
        + '.zf22-acts{display:flex;gap:8px;margin-top:8px;flex-wrap:wrap}'
        /* 窄屏只约束本批新增控件，避免与批次七十二的 BUG-183 修复重复注入 */
        + '@media(max-width:460px){'
        + '.zf22-bar{gap:6px}'
        + '.zf22-bar .zf22-sel{flex:1 1 140px;min-width:0}'
        + '.zf22-bar-hint{flex:1 1 100%;min-width:0}'
        + '.zf22-sumtime{min-width:0}'
        + '.zf22-sumlist li{flex-wrap:wrap}'
        + '.zf22-scope .zf22-sel{flex:1 1 120px;min-width:0}'
        + '.zf22-card .snapshot-foot{gap:6px}'
        + '}');
      ZM.on('render', paint);
      /* 批391（性能优化第二批）：切节点只刷新节点作用域的书签钮。
         旧码 zf:node-open 走全量 paint()——renderSnapshotList 每次把全部快照卡 innerHTML
         重写一遍（实测单次 ~55ms JS + 隐藏页强制布局，而 #page-snapshots 当时不可见）；
         快照数据只随 renderAll（'render' 钩子）变化，切节点不产生快照数据变化，
         快照列表/变更摘要/筛选条仍由 ZM.on('render', paint) 保障，口径零变化。 */
      document.addEventListener('zf:node-open', function () { try { ensureBookmarkBtn(); } catch (e) { console.error(e); } });
      probeRpc();   /* 探测 fn_node_bookmark_set 就绪态：就绪走服务端互斥，未就绪走前端降级 */
      U.onAct('b74', function (act, el) {
        if (act === 'bm-open') { var n = curNode(); if (n) openBookmarkModal(n.id); return; }
        if (act === 'bm-set') {
          var nid = el.getAttribute('data-nid');
          var ta = q('#zf22BmNote');
          var note = ta ? String(ta.value || '').trim() : '';
          if (!note) { toast('备忘不能为空（写清现在整到哪、下次整什么）'); return; }
          applyBookmark(nid, note);
          return;
        }
        if (act === 'bm-cancel') { U.close('zf22BookmarkModal'); return; }
        if (act === 'bm-clear') {
          var cid = el.getAttribute('data-nid');
          applyBookmark(cid, '');
          return;
        }
        if (act === 'tpl-load') { fillTemplate(); return; }
        if (act === 'empty-import') { gotoImportWithTemplate(); return; }
        if (act === 'snap-scope') { /* select 的 change 单独监听 */ return; }
      });
      /* 书签按钮：接管后不再走宿主 CLICK 表，这里直接绑定 */
      document.addEventListener('click', function (e) {
        var t = e.target && e.target.closest ? e.target.closest('#zf22BookmarkBtn') : null;
        if (!t) return;
        var n = curNode();
        if (!n) { toast('先打开一个节点'); return; }
        if (String(n.bookmark_note || '').trim()) askClearBookmark(n.id);
        else openBookmarkModal(n.id);
      }, true);
      /* 快照归属模块：select 的 change */
      document.addEventListener('change', function (e) {
        var t = e.target && e.target.closest ? e.target.closest('[data-b74-act="snap-scope"]') : null;
        if (!t) return;
        var vid = t.getAttribute('data-vid');
        var mid = t.value || null;
        t.disabled = true;
        A().API.versionScope(vid, mid).then(function () {
          state.snapRows = null;
          toast(mid ? ('已把该版本归属到「' + (modName(mid) || '指定模块') + '」') : '已取消该版本的模块归属');
          return A().refresh ? A().refresh() : null;
        }).catch(function (err) {
          t.disabled = false;
          toast('设置归属失败：' + errText(err));
        });
      }, true);
    }
  });

  /* 冒烟探针（只读） */
  window.ZF_BT74 = {
    version: VER,
    state: state,
    template: templateText,
    peersOf: peersOf,
    probeRpc: probeRpc,
    ensureBookmarkBtn: ensureBookmarkBtn,
    ensureLoadTplBtn: ensureLoadTplBtn,
    ensureEmptyEntry: ensureEmptyEntry,
    renderSnapshotList: renderSnapshotList,
    bmEvents: bmEvents,
    fillTemplate: fillTemplate
  };
})();
