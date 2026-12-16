/* 知返 · 批次五十七（节点/区块信息组 6 条修复，全部零 SQL）
   DEV-04 节点来源四项录入：nodes.source_type/source_ref/source_time/source_credibility
           （SQL #11 §3 已建列 + fn_node_update 白名单已放行 + v_nodes 已暴露），
           阅读态展示、编辑态录入，随「编辑→保存」主流程落库，失败明示。
   DEV-06 别名恢复：node_alias 基表 + fn_alias_list/add/remove（SQL #11 §5），
           阅读态 chips（冲突计数角标）、编辑态即时增删；index.html 冻结行不动、运行时注入。
   DEV-07 块引用可点：复制内容改 markdown 链接（app.js zoBlockRefText 同步改）；
           阅读态把 [文字](zf-block://<bid>) 渲染为可点链接 → 跳目标节点并高亮区块；
           进入编辑态前一律还原为原文本，保存链路只接触原文、不接触注入 DOM。
   DEV-09/10 区块标签/属性：blocks.extra 承载（fn_block_extra_set/clear，SQL #9v2），
           extra.tags = 逗号分隔标签串（tags 字典表是节点/面试级，无区块级联结表——
           区块标签不落字典，如实说明），其余键为属性；前端按服务端同口径预校验
           （名 1–40 字 / 值标量 / 合计 ≤32 键）。
   DEV-11 区块「更新于」：v_blocks.updated_at 直读，区块标题区与来源分区条目同源展示。
   边界：DEV-03 附件 / DEV-08 右侧栏不在本批硬做（工作量评估见任务评论）。 */
(function () {
  var ZM = window.ZF_MOD; if (!ZM) return;
  var U = ZM.u || {};

  var REF_SRC = '\\[([^\\]\\n]{1,160})\\]\\(zf-block:\\/\\/([0-9a-fA-F-]{36})\\)';
  var REF_RE = new RegExp(REF_SRC, 'g');
  var REF_TEST = new RegExp(REF_SRC);

  var ALIAS = { nodeId: '', items: [], state: 'idle', err: '' };
  var EDIT = false;

  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return U.esc ? U.esc(s) : String(s == null ? '' : ''); }
  function curNode() { return ZM.api.nodeById(ZM.api.current.nodeId) || null; }
  function toast(m) { ZM.api.toast(m); }
  function locked() { return document.body && document.body.classList.contains('zf-locked'); }
  function pageActive() {
    var p = q('#page-knowledge');
    return !!(p && p.classList.contains('active'));
  }

  /* ================= 节点头挂点（#nodeSourceRow 之后，index.html 不动） ================= */
  function ensureNodeRows() {
    var anchor = q('#nodeSourceRow');
    if (!anchor || !anchor.parentNode) return null;
    var host = anchor.parentNode;
    function mk(id, cls, after) {
      var d = q('#' + id);
      if (!d) {
        d = document.createElement('div');
        d.id = id; d.className = cls;
        host.insertBefore(d, after ? after.nextSibling : anchor.nextSibling);
      }
      return d;
    }
    var v = mk('zf15SrcView', 'zf15-srcview', anchor);
    var a = mk('zf15AliasRow', 'zf15-aliasrow', v);
    var e = q('#zf15SrcEdit');
    if (!e) {
      e = document.createElement('div');
      e.id = 'zf15SrcEdit'; e.className = 'zf15-srcedit';
      e.hidden = true;   /* 只在创建时默认隐藏——每次 ensure 都重置会把 srcEditShow 刚展开的行又收回去 */
      host.insertBefore(e, a.nextSibling);
    }
    return { view: v, alias: a, edit: e };
  }

  /* ================= DEV-04 节点来源四项 ================= */
  var SRC_KEYS = [
    ['source_type', '来源类型'],
    ['source_ref', '出处'],
    ['source_time', '记录时间'],
    ['source_credibility', '可信度']
  ];
  function srcVal(n, k) { return n && n[k] != null ? String(n[k]).trim() : ''; }

  function paintSrcView(n) {
    var rows = ensureNodeRows(); if (!rows) return;
    var any = SRC_KEYS.some(function (kv) { return !!srcVal(n, kv[0]); });
    if (!any) { rows.view.hidden = true; rows.view.innerHTML = ''; return; }
    rows.view.hidden = false;
    rows.view.innerHTML = SRC_KEYS.map(function (kv) {
      var v = srcVal(n, kv[0]);
      return '<span class="zf15-srcchip"><em>' + kv[1] + '</em><b>' + (v ? esc(v) : '—') + '</b></span>';
    }).join('');
  }

  function srcEditShow(n) {
    var rows = ensureNodeRows(); if (!rows) return;
    var e = rows.edit;
    e.hidden = false;
    e.innerHTML = '<div class="zf15-srcline"><span class="zf15-srclabel">节点来源</span>' +
      SRC_KEYS.map(function (kv) {
        return '<label class="zf15-srcfield"><span>' + kv[1] + '</span>' +
          '<input type="text" maxlength="200" data-zf15-src="' + kv[0] + '" value="' + esc(srcVal(n, kv[0])) + '"></label>';
      }).join('') + '</div>';
  }
  function srcEditHide() { var e = q('#zf15SrcEdit'); if (e) e.hidden = true; }

  /* 退出编辑（保存）时收值：与现值比对，有变化走 fn_node_update（白名单四键，''=清空）；失败明示 */
  function srcSave() {
    var n = curNode();
    if (!n) { srcEditHide(); return; }
    var patch = {};
    qa('#zf15SrcEdit [data-zf15-src]').forEach(function (inp) {
      var k = inp.getAttribute('data-zf15-src');
      var v = String(inp.value || '').trim();
      if (v !== srcVal(n, k)) patch[k] = v;
    });
    srcEditHide();
    var keys = Object.keys(patch);
    if (!keys.length) return;
    ZM.api.API.updateNode(n.id, patch).then(function (row) {
      /* 返回为 nodes 整行（to_jsonb(v_new)）：合并进本地 D，免整库刷新 */
      ['source_type', 'source_ref', 'source_time', 'source_credibility', 'updated_at'].forEach(function (k) {
        if (row && row[k] !== undefined) n[k] = row[k];
        else if (patch[k] !== undefined) n[k] = patch[k] || null;
      });
      paintSrcView(n);
      toast('节点来源已更新（' + keys.length + ' 项）');
    }).catch(function (err) {
      toast('节点来源未写入：' + ((err && err.message) || err));
    });
  }

  /* ================= DEV-06 别名 ================= */
  function aliasLoad(nid, force) {
    if (!nid) return;
    if (ALIAS.nodeId === nid && !force && (ALIAS.state === 'ready' || ALIAS.state === 'loading')) return;
    ALIAS = { nodeId: nid, items: [], state: 'loading', err: '' };
    ZM.api.API.call('fn_alias_list', { p_node: nid }).then(function (r) {
      if (ALIAS.nodeId !== nid) return;
      ALIAS.items = (r && r.items) || [];
      ALIAS.state = 'ready';
      paintAlias();
    }).catch(function (e) {
      if (ALIAS.nodeId !== nid) return;
      ALIAS.state = 'error';
      ALIAS.err = (e && e.message) || String(e || '接口不可用');
      paintAlias();
    });
  }

  function paintAlias() {
    var rows = ensureNodeRows(); if (!rows) return;
    var host = rows.alias;
    var n = curNode();
    if (!n || ALIAS.nodeId !== n.id) { host.hidden = true; host.innerHTML = ''; return; }
    if (ALIAS.state === 'error') {
      host.hidden = false;
      host.innerHTML = '<span class="zf15-srclabel">别名</span><span class="zf15-note">接口暂不可用（' + esc(ALIAS.err) + '）</span>';
      return;
    }
    var items = ALIAS.items || [];
    if (!EDIT && !items.length && ALIAS.state !== 'loading') { host.hidden = true; host.innerHTML = ''; return; }
    host.hidden = false;
    var html = '<span class="zf15-srclabel">别名</span>';
    if (ALIAS.state === 'loading') html += '<span class="zf15-note">读取中…</span>';
    html += items.map(function (a) {
      var conf = a.conflictCount > 0
        ? '<i class="zf15-alias-conf" title="同名别名还挂在 ' + a.conflictCount + ' 个节点上，需人工裁决">冲' + a.conflictCount + '</i>' : '';
      var del = EDIT ? '<button type="button" class="zf15-alias-x" data-it15-act="alias-del" data-id="' + esc(a.id) + '" aria-label="删除别名 ' + esc(a.alias) + '">×</button>' : '';
      return '<span class="zf15-aliaschip">' + esc(a.alias) + conf + del + '</span>';
    }).join('');
    if (EDIT) {
      html += '<input type="text" class="zf15-alias-input" maxlength="80" placeholder="加别名，回车确认" data-zf15-alias-input>' +
        '<button type="button" class="zfmod-btn" data-it15-act="alias-add">添加</button>';
    }
    host.innerHTML = html;
  }

  function aliasAdd() {
    var n = curNode(); if (!n) return;
    var host = q('#zf15AliasRow');
    var inp = host ? q('[data-zf15-alias-input]', host) : null;
    var v = inp ? String(inp.value || '').trim() : '';
    if (!v) { toast('先输入别名'); return; }
    ZM.api.API.call('fn_alias_add', { p_node: n.id, p_alias: v }).then(function (r) {
      var conf = (r && r.conflictCount) || 0;
      toast('已加别名「' + v + '」' + (conf ? '；注意：同名别名还挂在另外 ' + conf + ' 个节点上，需人工裁决' : ''));
      aliasLoad(n.id, true);
    }).catch(function (e) {
      toast('别名未写入：' + ((e && e.message) || e));
    });
  }
  function aliasDel(id) {
    var n = curNode(); if (!n || !id) return;
    ZM.api.API.call('fn_alias_remove', { p_alias: id }).then(function () {
      toast('别名已删除');
      aliasLoad(n.id, true);
    }).catch(function (e) {
      toast('别名删除失败：' + ((e && e.message) || e));
    });
  }

  /* ================= DEV-07 块引用可点 ================= */
  function findBlock(bid) {
    var D = ZM.api.D || {};
    var ks = Object.keys(D.blocks || {});
    for (var i = 0; i < ks.length; i++) {
      var list = D.blocks[ks[i]] || [];
      for (var j = 0; j < list.length; j++) {
        if (String(list[j].id) === String(bid)) return { nodeId: ks[i], block: list[j] };
      }
    }
    return null;
  }
  function flashBlock(bid, tries) {
    var sec = q('#page-knowledge .knowledge-block[data-block-id="' + bid + '"]') ||
      q('#zfSourcePartition .zf-src-item[data-block-id="' + bid + '"]');
    if (!sec) {
      if ((tries || 0) < 4) setTimeout(function () { flashBlock(bid, (tries || 0) + 1); }, 400);
      return;
    }
    try { sec.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { sec.scrollIntoView(); }
    sec.classList.add('zf15-flash');
    setTimeout(function () { sec.classList.remove('zf15-flash'); }, 2200);
  }
  function openRef(bid) {
    if (!bid) return;
    var hit = findBlock(bid);
    if (!hit) {
      toast('没找到这条引用指向的区块（可能已删除，或超出本次载入的 500 条区块范围）');
      return;
    }
    if (String(ZM.api.current.nodeId) === String(hit.nodeId)) { flashBlock(bid, 0); return; }
    ZM.api.openNode(hit.nodeId);
    setTimeout(function () { flashBlock(bid, 0); }, 700);
  }

  /* 阅读态链接化：只碰文本节点；编辑态（contentEditable）与遮罩占位一律跳过 */
  function linkifyRefs() {
    if (!pageActive()) return;
    qa('#page-knowledge .block-content, #page-knowledge .zf-src-body').forEach(function (host) {
      if (host.contentEditable === 'true') return;
      if (host.dataset && host.dataset.zfMasked === '1') return;
      var walker = document.createTreeWalker(host, 4 /* NodeFilter.SHOW_TEXT */, null);
      var targets = [], w;
      while ((w = walker.nextNode())) {
        if (w.parentNode && w.parentNode.closest && w.parentNode.closest('a.zf15-ref')) continue;
        if (REF_TEST.test(w.nodeValue)) targets.push(w);
      }
      targets.forEach(function (tn) {
        var frag = document.createDocumentFragment();
        var text = tn.nodeValue, last = 0, m;
        REF_RE.lastIndex = 0;
        while ((m = REF_RE.exec(text))) {
          if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
          var a = document.createElement('a');
          a.className = 'zf15-ref';
          a.setAttribute('data-it15-act', 'open-ref');
          a.setAttribute('data-ref', m[2]);
          a.setAttribute('data-src', m[0]);
          a.textContent = m[1];
          frag.appendChild(a);
          last = m.index + m[0].length;
        }
        if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
        if (tn.parentNode) tn.parentNode.replaceChild(frag, tn);
      });
    });
  }
  /* 进入编辑态前还原：编辑与保存链路只看到原始 markdown 文本，注入 DOM 零接触 */
  function unlinkifyRefs() {
    qa('#page-knowledge a.zf15-ref').forEach(function (a) {
      var src = a.getAttribute('data-src') || a.textContent || '';
      if (a.parentNode) a.parentNode.replaceChild(document.createTextNode(src), a);
    });
  }

  /* ================= DEV-09/10/11 区块标签 / 属性 / 更新于 ================= */
  function blockRow(bid) {
    var n = curNode(); if (!n) return null;
    var list = (ZM.api.D.blocks || {})[n.id] || [];
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(bid)) return list[i];
    return null;
  }
  function extraOf(bid) {
    var b = blockRow(bid);
    var ex = b && b.extra;
    return (ex && typeof ex === 'object' && !Array.isArray(ex)) ? ex : {};
  }
  function parseTags(extra) {
    if (!extra || extra.tags == null) return [];
    return String(extra.tags).split(/[,，;；]/).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  /* 批次三三六（BUG-277 并入观察）：无 data-block-id 的分区（空态/隐藏/首录入态）清掉
     旧 .zf15-btools——残留行的 data-bid 指向上一节点的区块，按钮命中会把标签/属性写进
     错误区块（btag/bprop 都按 data-bid 定位）。须独立于 paint 的 pageActive/curNode
     早退：空模块/离开知识页时 paint 直接返回，nav 切页不重渲，只能趁每次 render 无条件清。 */
  function pruneStaleBtools() {
    qa('#page-knowledge .knowledge-block').forEach(function (sec) {
      if (!sec.getAttribute('data-block-id')) {
        qa('.zf15-btools', sec).forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); });
      }
    });
  }
  function paintBlocks() {
    if (!pageActive()) return;
    var n = curNode(); if (!n) return;
    var byId = {};
    ((ZM.api.D.blocks || {})[n.id] || []).forEach(function (b) { byId[String(b.id)] = b; });
    qa('#page-knowledge .knowledge-block').forEach(function (sec) {
      var bid = sec.getAttribute('data-block-id');
      /* 批次三三六（BUG-277 并入观察）：无 data-block-id 的分区（空态/隐藏/首录入态）也要
         清掉旧 .zf15-btools——残留行的 data-bid 指向上一节点的区块，按钮命中会把标签/属性
         写进错误区块（btag/bprop 都按 data-bid 定位）。 */
      if (!bid) { qa('.zf15-btools', sec).forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); }); return; }
      var head = q('.block-head', sec); if (!head) return;
      var h2 = q('h2', head);
      var b = byId[String(bid)] || {};
      qa('.zf15-btools', sec).forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); });
      var extra = (b.extra && typeof b.extra === 'object' && !Array.isArray(b.extra)) ? b.extra : {};
      var tags = parseTags(extra);
      var propN = Object.keys(extra).filter(function (k) { return k !== 'tags'; }).length;
      var html = '';
      tags.forEach(function (t) { html += '<span class="zf15-btag"># ' + esc(t) + '</span>'; });
      html += '<button type="button" class="zf15-bbtn" data-it15-act="btag" data-bid="' + esc(bid) + '" title="区块标签（存于区块扩展信息，不落节点标签字典）">' +
        (tags.length ? '标签 ' + tags.length : '＋标签') + '</button>';
      html += '<button type="button" class="zf15-bbtn" data-it15-act="bprop" data-bid="' + esc(bid) + '" title="区块属性（名 = 值，存于区块扩展信息）">' +
        (propN ? '属性 ' + propN : '＋属性') + '</button>';
      /* DEV-11：区块最后修改时间（v_blocks.updated_at 直读） */
      if (b.updated_at) html += '<span class="zf15-btime" title="区块最后修改时间">更新于 ' + esc(ZM.api.when(b.updated_at)) + '</span>';
      var tools = document.createElement('span');
      tools.className = 'zf15-btools';
      tools.innerHTML = html;
      /* 批次五十七（窄屏纪律）：放在 .block-head 之后自成一行——插进 flex 标题行会把
         冻结页 .block-actions 顶得更靠右，390px 下新增横向溢出（实测 548→594）。 */
      head.insertAdjacentElement('afterend', tools);
    });
    /* DEV-11：来源分区条目（.zf-src-item）同源补「更新于」 */
    qa('#zfSourcePartition .zf-src-item[data-block-id]').forEach(function (item) {
      var bid = item.getAttribute('data-block-id');
      var metas = q('.zf-src-metas', item);
      qa('[data-zf15-meta]', item).forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); });
      var b = byId[String(bid)];
      if (!metas || !b || !b.updated_at) return;
      var d = document.createElement('span');
      d.className = 'zf-src-meta';
      d.setAttribute('data-zf15-meta', '1');
      d.innerHTML = '<em>更新于：</em><b>' + esc(ZM.api.when(b.updated_at)) + '</b>';
      metas.appendChild(d);
    });
  }

  /* ---------- 标签弹窗 ---------- */
  function openTagModal(bid) {
    var extra = extraOf(bid);
    var body = '<p class="zfmod-note">每行一个标签。区块标签保存在区块扩展信息里（标签字典表为节点/面试级，区块级不落字典），保存后参与本页展示。</p>' +
      '<textarea id="zf15TagTa" rows="5" placeholder="例如：&#10;高频考点&#10;口径">' + esc(parseTags(extra).join('\n')) + '</textarea>' +
      '<div><button type="button" class="zfmod-btn primary" data-it15-act="tag-save" data-bid="' + esc(bid) + '">保存标签</button></div>';
    U.openModal('zf15TagModal', '区块标签', body);
  }
  function tagSave(bid) {
    var ta = q('#zf15TagTa'); if (!ta) return;
    var seen = {}, tags = [];
    String(ta.value || '').split('\n').forEach(function (s) {
      var v = s.trim();
      if (v && !seen[v]) { seen[v] = 1; tags.push(v); }
    });
    var extra = extraOf(bid);
    var next = {};
    Object.keys(extra).forEach(function (k) { next[k] = extra[k]; });
    if (tags.length) next.tags = tags.join('，'); else delete next.tags;
    saveExtra(bid, next, tags.length ? ('区块标签已保存（' + tags.length + ' 个）') : '区块标签已清空');
  }

  /* ---------- 属性弹窗 ---------- */
  function openPropModal(bid) {
    var extra = extraOf(bid);
    var lines = Object.keys(extra).filter(function (k) { return k !== 'tags'; })
      .map(function (k) { return k + ' = ' + (extra[k] == null ? '' : String(extra[k])); });
    var body = '<p class="zfmod-note">每行一条「名 = 值」。名 1–40 字、值不限（按文本存）；属性与标签合计最多 32 条。「tags」是标签保留名，请走「＋标签」入口。</p>' +
      '<textarea id="zf15PropTa" rows="6" placeholder="例如：&#10;难度 = 中&#10;考频 = 高">' + esc(lines.join('\n')) + '</textarea>' +
      '<div><button type="button" class="zfmod-btn primary" data-it15-act="prop-save" data-bid="' + esc(bid) + '">保存属性</button></div>';
    U.openModal('zf15PropModal', '区块属性', body);
  }
  function propSave(bid) {
    var ta = q('#zf15PropTa'); if (!ta) return;
    var extra = extraOf(bid);
    var next = {};
    if (extra.tags != null) next.tags = extra.tags;   /* 标签键原样保留 */
    var errs = [], count = 0;
    String(ta.value || '').split('\n').forEach(function (line) {
      var s = line.trim(); if (!s) return;
      var parts = s.split('=');
      var k = String(parts.shift() || '').trim();
      var v = parts.join('=').trim();
      if (!k || k.length > 40) { errs.push('属性名须 1–40 字：「' + (k || '（空）') + '」'); return; }
      if (k === 'tags') { errs.push('「tags」是标签保留名，请走「＋标签」入口'); return; }
      count++;
      next[k] = v;
    });
    if (errs.length) { toast('未保存：' + errs[0] + (errs.length > 1 ? '（另有 ' + (errs.length - 1) + ' 处）' : '')); return; }
    var total = count + (next.tags != null ? 1 : 0);
    if (total > 32) { toast('未保存：属性与标签合计最多 32 条（本次 ' + total + ' 条）'); return; }
    saveExtra(bid, next, count ? ('区块属性已保存（' + count + ' 条）') : '区块属性已清空');
  }

  function saveExtra(bid, next, okMsg) {
    var keys = Object.keys(next);
    var p = keys.length
      ? ZM.api.API.call('fn_block_extra_set', { p_block: bid, p_extra: next })
      : ZM.api.API.call('fn_block_extra_clear', { p_block: bid });
    p.then(function () {
      var row = blockRow(bid);
      if (row) {
        row.extra = keys.length ? next : null;
        row.updated_at = new Date().toISOString();   /* 即时展示的近似值，下次 loadAll 以服务端为准 */
      }
      U.close('zf15TagModal'); U.close('zf15PropModal');
      paintBlocks();
      toast(okMsg);
    }).catch(function (e) {
      toast('区块扩展信息未写入：' + ((e && e.message) || e));
    });
  }

  /* ================= 编辑态跟随（#editNodeBtn） =================
     app.js 主 click 派发注册于 document 捕获相位且先于本模块——跑到这里时
     class 已 toggle 完、页面状态已切换；同节点同相位监听不受其 stopPropagation 影响。 */
  function watchEditBtn() {
    document.addEventListener('click', function (e) {
      if (locked()) return;
      var t = e.target;
      var btn = t && t.closest ? t.closest('#editNodeBtn') : null;
      if (!btn) return;
      var editing = btn.classList.contains('editing');
      if (editing) {
        EDIT = true;
        unlinkifyRefs();   /* 正文里的引用链接还原为原始 markdown 文本，编辑/保存只见原文 */
        var n = curNode();
        if (n) srcEditShow(n);
        paintAlias();
      } else {
        EDIT = false;
        srcSave();         /* 收来源四项 → 有变化走 fn_node_update（与 app.js 区块保存并行，互不覆盖字段） */
        paintAlias();
        setTimeout(paint, 1000);   /* 保存后 renderAll 之外的分支（如无区块可存时的回滚重绘）也兜底重挂 */
      }
    }, true);
  }

  /* ================= 总挂载 ================= */
  function paint() {
    pruneStaleBtools(); /* 批336：先于一切早退无条件清残留（见函数注释） */
    if (!pageActive()) return;
    var n = curNode(); if (!n) return;
    var btn = q('#editNodeBtn');
    EDIT = !!(btn && btn.classList.contains('editing'));
    paintSrcView(n);
    aliasLoad(n.id);
    paintAlias();
    paintBlocks();
    linkifyRefs();
    if (EDIT) { var e = q('#zf15SrcEdit'); if (e && e.hidden) srcEditShow(n); }
    else srcEditHide();
  }

  ZM.define('it15', {
    init: function () {
      U = ZM.u;
      U.style('zfIt15Css',
        '.zf15-srcview{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}' +
        '.zf15-srcchip{font-size:11px;color:var(--muted);border:1px solid var(--line);border-radius:999px;padding:2px 10px;background:var(--surface-2)}' +
        '.zf15-srcchip em{font-style:normal;color:var(--text-3,#6b7280);margin-right:4px}' +
        '.zf15-srcchip b{font-weight:600;color:var(--text)}' +
        '.zf15-aliasrow{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:8px}' +
        '.zf15-srclabel{font-size:11px;color:var(--muted)}' +
        '.zf15-aliaschip{display:inline-flex;align-items:center;gap:4px;font-size:11px;border:1px dashed var(--line);border-radius:999px;padding:2px 8px;color:var(--text)}' +
        '.zf15-alias-conf{font-style:normal;color:var(--red,#b91c1c);font-size:10px}' +
        '.zf15-alias-x{border:0;background:transparent;cursor:pointer;color:var(--text-3,#6b7280);font-size:12px;padding:0 2px}' +
        '.zf15-alias-input{border:1px solid var(--line);border-radius:8px;background:var(--surface-2);color:var(--text);font-size:12px;padding:4px 8px;min-width:140px}' +
        '.zf15-srcedit{margin-top:8px;border:1px dashed var(--line);border-radius:10px;padding:8px 10px;background:var(--surface-2)}' +
        '.zf15-srcline{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end}' +
        '.zf15-srcfield{display:flex;flex-direction:column;gap:3px;flex:1 1 160px;min-width:130px}' +
        '.zf15-srcfield span{font-size:11px;color:var(--muted)}' +
        '.zf15-srcfield input{border:1px solid var(--line);border-radius:8px;background:var(--surface,#fff);color:var(--text);font-size:12px;padding:5px 8px}' +
        '.zf15-note{font-size:11px;color:var(--text-3,#6b7280)}' +
        '.zf15-btools{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:4px 0 2px}' +
        '.zf15-btag{font-size:10px;color:var(--green,#15803d);border:1px solid var(--line);border-radius:999px;padding:1px 8px;background:var(--surface-2)}' +
        '.zf15-bbtn{border:1px solid var(--line);background:var(--surface,#fff);color:var(--text-3,#6b7280);border-radius:8px;font-size:11px;padding:2px 8px;cursor:pointer}' +
        '.zf15-bbtn:hover{color:var(--text)}' +
        '.zf15-btime{font-size:10px;color:var(--text-3,#6b7280)}' +
        'a.zf15-ref{color:var(--green,#15803d);text-decoration:underline;cursor:pointer}' +
        '.zf15-flash{box-shadow:0 0 0 2px var(--green,#15803d)!important;border-radius:10px;transition:box-shadow .3s}' +
        '#zf15TagTa,#zf15PropTa{width:100%;box-sizing:border-box;border:1px solid var(--line);border-radius:8px;background:var(--surface-2);color:var(--text);font-size:13px;padding:8px;font-family:inherit}');
      ZM.on('render', paint);
      document.addEventListener('zf:node-open', paint);
      watchEditBtn();
      /* 别名输入框回车 = 添加（click 委派只管按钮） */
      document.addEventListener('keydown', function (e) {
        if (!e || e.key !== 'Enter') return;
        var t = e.target;
        if (t && t.matches && t.matches('[data-zf15-alias-input]')) {
          e.preventDefault();
          aliasAdd();
        }
      }, true);
      U.onAct('it15', function (act, el) {
        if (act === 'alias-add') return aliasAdd();
        if (act === 'alias-del') return aliasDel(el.getAttribute('data-id'));
        if (act === 'open-ref') return openRef(el.getAttribute('data-ref'));
        if (act === 'btag') return openTagModal(el.getAttribute('data-bid'));
        if (act === 'bprop') return openPropModal(el.getAttribute('data-bid'));
        if (act === 'tag-save') return tagSave(el.getAttribute('data-bid'));
        if (act === 'prop-save') return propSave(el.getAttribute('data-bid'));
      });
    }
  });
})();
