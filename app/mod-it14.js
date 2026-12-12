/* 知返 · 批次五十二（关联写入链路 6 条修复）
   BUG-146/ARCH-07：「保存为待连接」接线 fn_link_create（SQL #22；未执行时优雅降级提示）
   BUG-147/ARCH-09：可信度 select 读取并随 extra 落库（白名单 confidence；SQL #22 前降级为不落库+明示）
   BUG-149/ARCH-10：重复建关联 → 本地预查 + 服务端 duplicate 回标双保险；说明不同走 fn_relation_update
   BUG-150/ARCH-03：目标类型解析（同模块节点 / 跨模块节点 / 项目案例 / 面试问题 / 原始资料）
   BUG-151/ARCH-05：关联说明编辑入口（fn_relation_update + fn_relation_extra_set，带并发保护）
   BUG-152/ARCH-11：按类型补充信息（relationMeta）接入保存逻辑（白名单 meta）
   全部运行时注入，index.html 冻结不动。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-it14] 加载器未就绪，批次五十二放弃初始化'); return; }

  var A = null; /* MF.api：q/qa/D/current/API/toast/nodeById/moduleNodes/refresh */
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function errText(e) { return String((e && (e.message || e.hint || e.details)) || e || '未知错误').slice(0, 200); }
  function isWhitelistErr(e) { return errText(e).indexOf('不允许这些扩展字段') >= 0; }
  function isMissingFn(e) { return !!(e && (e.code === 'PGRST202' || e.status === 404)); }

  /* ---------- 冻结弹窗里的无 id 控件：按 label 文本定位 ---------- */
  function fieldByLabel(modal, labelText) {
    var hit = qa('label.field', modal).filter(function (lb) {
      var sp = q('span', lb);
      return sp && sp.textContent.replace(/\s/g, '').indexOf(labelText) === 0;
    })[0];
    return hit ? q('select,input,textarea', hit) : null;
  }
  function modalEls() {
    var m = q('#relationModal');
    if (!m) return null;
    return {
      modal: m,
      type: q('#relationType', m),
      targetType: fieldByLabel(m, '目标类型'),
      target: q('#relationTarget', m),
      desc: q('#relationDesc', m),
      meta: q('#relationMeta', m),
      confidence: fieldByLabel(m, '可信度'),
      missing: fieldByLabel(m, '目标不存在时')
    };
  }
  function buildExtra(els) {
    /* 批次七十三（M4-F11）：字段化接管——若 ZF_RL23 就绪，委托它收集类型专属字段 */
    if (window.ZF_RL23 && window.ZF_RL23.buildExtra) {
      var ex = window.ZF_RL23.buildExtra();
      if (Object.keys(ex).length) return ex;
    }
    var extra = {};
    var conf = els.confidence ? els.confidence.value : '';
    var meta = els.meta ? String(els.meta.value || '').trim() : '';
    if (conf) extra.confidence = conf;   /* BUG-147：可信度随 extra 落库 */
    if (meta) extra.meta = meta;         /* BUG-152：按类型补充信息随 extra 落库 */
    return extra;
  }
  function matchNode(list, target) {
    return (list || []).filter(function (n) {
      return n.title === target || n.number === target || ((n.number || '') + ' ' + (n.title || '')).trim() === target;
    })[0] || null;
  }
  function closeAndClear(els) {
    if (els) {
      els.target.value = ''; els.desc.value = '';
      if (els.meta) els.meta.value = '';
    }
    var m = q('#relationModal');
    if (m) m.hidden = true;
  }
  function finishSave(els, msg) {
    closeAndClear(els);
    A.refresh().then(function () { A.toast(msg); });
  }

  /* ---------- 建关联主路径（节点目标） ---------- */
  function doCreateRelation(from, to, type, desc, extra, els) {
    var cycleText = '';
    A.API.createRelation({ from: from, to: to, type: type, note: desc, extra: extra }).then(function (r) {
      if (r && r.cycle && r.cycle.text) cycleText = r.cycle.text;
      if (r && r.duplicate === true) {
        /* BUG-149：服务端幂等回标（SQL #22 后）。说明不同 → 走更新路径而非丢弃 */
        var old = (A.D.relations || []).filter(function (x) { return String(x.id) === String(r.id); })[0];
        if (old && (old.note || '') !== desc) {
          return A.API.updateRelation(r.id, desc, old.note || '').then(function (u) {
            if (u && u.conflict) { A.toast('说明刚被改过一次，已刷新，请核对后再保存'); return A.refresh(); }
            finishSave(els, '关联已存在，说明已更新为新内容');
          });
        }
        finishSave(els, '关联已存在，未重复创建');
        return null;
      }
      finishSave(els, cycleText
        ? ('关联已建立，但检测到成环：' + cycleText + '（已保存，节点页常驻提示）')
        : '关联已建立，两端同步呈现');
      return null;
    }).catch(function (e) {
      if (isWhitelistErr(e) && Object.keys(extra).length) {
        /* SQL #22 未执行：白名单尚无 confidence/meta —— 降级为不带 extra 保存并如实告知 */
        return A.API.createRelation({ from: from, to: to, type: type, note: desc }).then(function () {
          finishSave(els, '关联已建立；可信度与补充信息暂不落库（数据层 SQL #22 未执行）');
        }).catch(function (e2) { A.toast('保存失败：' + errText(e2)); });
      }
      A.toast('保存失败：' + errText(e));
    });
  }

  /* ---------- BUG-149：本地幂等预查（双向同键） ---------- */
  function resolveDuplicate(dup, desc, extra, els) {
    var noteDiffers = (dup.note || '') !== desc;
    var p = noteDiffers
      ? A.API.updateRelation(dup.id, desc, dup.note || '')
      : Promise.resolve(null);
    p.then(function (u) {
      if (u && u.conflict) { A.toast('说明刚被改过一次，已刷新，请核对后再保存'); return A.refresh(); }
      var keys = Object.keys(extra);
      if (!keys.length) {
        finishSave(els, noteDiffers ? '关联已存在，说明已更新为新内容' : '关联已存在，说明一致，未重复创建');
        return null;
      }
      return A.API.relationExtraSet(dup.id, extra).then(function () {
        finishSave(els, (noteDiffers ? '关联已存在，说明已更新' : '关联已存在') + '，可信度/补充信息已同步');
      }).catch(function (e) {
        if (isWhitelistErr(e)) {
          finishSave(els, (noteDiffers ? '关联已存在，说明已更新' : '关联已存在') + '；可信度/补充信息暂不落库（数据层 SQL #22 未执行）');
          return null;
        }
        throw e;
      });
    }).catch(function (e) { A.toast('保存失败：' + errText(e)); });
  }

  /* ---------- BUG-146：保存为待连接 ---------- */
  function savePendingLink(from, target, type, desc, extra, els) {
    A.API.linkCreate({ from: from, targetText: target, type: type, note: desc, extra: extra }).then(function (r) {
      finishSave(els, r && r.existed ? '待连接已存在，说明已更新' : '已保存为待连接；目标创建后可在关联页一键激活');
    }).catch(function (e) {
      if (isMissingFn(e)) { A.toast('待连接写入接口未就绪（数据层 SQL #22 未执行），请先在目标模块创建该节点'); return; }
      if (isWhitelistErr(e) && Object.keys(extra).length) {
        return A.API.linkCreate({ from: from, targetText: target, type: type, note: desc }).then(function (r) {
          finishSave(els, (r && r.existed ? '待连接已存在，说明已更新' : '已保存为待连接') + '；可信度/补充信息暂不落库（SQL #22 未执行）');
        }).catch(function (e2) { A.toast('保存失败：' + errText(e2)); });
      }
      A.toast('保存失败：' + errText(e));
    });
  }

  /* ---------- 「立即创建目标」：仅节点类型可立即创建 ---------- */
  function createTargetThenLink(from, target, type, desc, extra, els) {
    var moduleId = A.current.moduleId;
    if (!moduleId) { A.toast('目标节点不存在，且当前不在任何模块内，无法立即创建目标'); return; }
    A.API.createNode({ moduleId: moduleId, title: target }).then(function (r) {
      var nid = r && (r.id || (r.node && r.node.id));
      if (!nid) { A.toast('目标节点已创建，但返回缺少 id，请刷新后重试关联'); A.refresh(); return null; }
      A.toast('目标节点已创建，正在建立关联');
      return doCreateRelation(from, nid, type, desc, extra, els);
    }).catch(function (e) { A.toast('创建目标失败：' + errText(e)); });
  }

  /* ---------- BUG-150：非节点目标各走既有接口 ---------- */
  function saveToProject(name, type, desc, els) {
    A.API.projects().then(function (r) {
      var items = (r && r.items) || (Array.isArray(r) ? r : []); /* v_projects 直读返回数组 */
      var hit = items.filter(function (p) { return (p.name || p.title) === name; })[0];
      if (!hit) { A.toast('项目「' + name + '」不存在，请先在项目案例页创建'); return null; }
      return A.API.projectLinkNode(hit.id, A.current.nodeId, type, desc).then(function () {
        finishSave(els, '已建立与项目「' + name + '」的关联');
      });
    }).catch(function (e) { A.toast('保存失败：' + errText(e)); });
  }
  function saveToInterview(target, type, desc, els) {
    A.API.ivSearch(target).then(function (r) {
      var items = (r && r.items) || [];
      var hit = items.filter(function (x) { return (x.question || x.title || '') === target; })[0];
      if (!hit) { A.toast('面试问题「' + target + '」不存在，请先在面试复盘页创建'); return null; }
      var qid = hit.question_id || hit.id;
      return A.API.ivRelCreate(qid, A.current.nodeId, type, desc).then(function () {
        finishSave(els, '已建立与面试问题的关联');
      });
    }).catch(function (e) { A.toast('保存失败：' + errText(e)); });
  }
  function saveToMaterial(target, desc, els) {
    /* fn_material_link 只收 derived/reference 两种关系：资料关联固定走 reference；
       可信度/补充信息无字段承载（资料关联表无 extra），如实告知不落库 */
    var hit = (A.D.materials || []).filter(function (m) { return m.title === target; })[0];
    if (!hit) { A.toast('资料「' + target + '」不存在，请先在收件箱/资料页建档'); return; }
    A.API.materialLink(hit.id, A.current.nodeId, 'reference', desc).then(function () {
      finishSave(els, '已建立与资料「' + target + '」的引用关联（资料关联仅有参考/衍生两类；可信度与补充信息不落库）');
    }).catch(function (e) { A.toast('保存失败：' + errText(e)); });
  }

  /* ---------- 保存主入口（app.js CLICK['#saveRelationBtn'] 委托到这里） ---------- */
  function saveRelation() {
    var els = modalEls();
    if (!els) { A.toast('关联表单未就绪'); return; }
    if (!A.current.nodeId || !A.nodeById(A.current.nodeId)) { A.toast('请先选择一个节点，再建立关联'); return; }
    var type = els.type ? els.type.value : '上游依赖';
    var targetType = els.targetType ? els.targetType.value : '同模块节点';
    var target = String(els.target.value || '').trim();
    var desc = String(els.desc.value || '').trim();
    if (!target || !desc) { A.toast('目标对象与关联说明均为必填'); return; }
    var extra = buildExtra(els);
    var from = A.current.nodeId;

    if (targetType === '项目案例') return saveToProject(target, type, desc, els);
    if (targetType === '面试问题') return saveToInterview(target, type, desc, els);
    if (targetType === '原始资料') return saveToMaterial(target, desc, els);

    /* BUG-150：同模块只在本模块内匹配；跨模块全库匹配 */
    var pool = targetType === '同模块节点'
      ? (A.current.moduleId ? A.moduleNodes(A.current.moduleId) : A.D.active)
      : A.D.active;
    var hit = matchNode(pool, target);
    if (!hit) {
      var missing = els.missing ? els.missing.value : '保存为待连接';
      if (missing === '保存为待连接') return savePendingLink(from, target, type, desc, extra, els);
      return createTargetThenLink(from, target, type, desc, extra, els);
    }
    /* 批次七十三（M4-F10）：去重检测委托 ZF_RL23（三选弹窗） */
    var dup = (A.D.relations || []).filter(function (r) {
      return r.type === type &&
        ((r.from_node === from && r.to_node === hit.id) || (r.from_node === hit.id && r.to_node === from));
    })[0];
    if (dup) {
      if (window.ZF_RL23 && window.ZF_RL23.showDupDialog) {
        return window.ZF_RL23.showDupDialog(dup, from, hit.id, type, desc, extra, els).then(function (action) {
          if (action === 'cancel') return;
          if (action === 'update') return resolveDuplicate(dup, desc, extra, els);
          /* action === 'create'：仍要新增 */
          return doCreateRelation(from, hit.id, type, desc, extra, els);
        });
      }
      return resolveDuplicate(dup, desc, extra, els);
    }
    return doCreateRelation(from, hit.id, type, desc, extra, els);
  }

  /* ---------- BUG-151：说明编辑入口（读现有说明 → 改 → 保存，带并发保护） ---------- */
  var editing = null;
  function ensureEditModal() {
    if (q('#zfRelEditModal')) return;
    var d = document.createElement('div');
    d.className = 'modal-backdrop'; d.id = 'zfRelEditModal'; d.hidden = true;
    d.innerHTML =
      '<div class="modal" role="dialog" aria-modal="true">' +
      '<div class="modal-head"><h2>编辑关联说明</h2><button class="icon-btn small" type="button" data-zf-rel-edit-close><svg><use href="#i-x"/></svg></button></div>' +
      '<div class="modal-body">' +
      '<label class="field"><span>一句话说明（必填）</span><textarea id="zfRelEditNote" style="min-height:80px"></textarea></label>' +
      '<div class="field-grid">' +
      '<label class="field"><span>可信度</span><select id="zfRelEditConf"><option value="">（不修改）</option><option>已核实</option><option>推断</option></select></label>' +
      '<label class="field"><span>按类型补充信息</span><input id="zfRelEditMeta" placeholder="留空 = 不修改"></label>' +
      '</div>' +
      '<p class="form-hint">说明只存一份，任一端修改即同步；并发冲突时不覆盖他人修改。</p></div>' +
      '<div class="modal-foot"><button class="btn" type="button" data-zf-rel-edit-close>取消</button>' +
      '<button class="btn btn-primary" type="button" id="zfRelEditSave"><span>保存修改</span></button></div></div>';
    document.body.appendChild(d);
    qa('[data-zf-rel-edit-close]', d).forEach(function (b) {
      b.addEventListener('click', function () { d.hidden = true; editing = null; });
    });
    q('#zfRelEditSave', d).addEventListener('click', saveEdit);
  }
  function openEdit(relId) {
    var r = (A.D.relations || []).filter(function (x) { return String(x.id) === String(relId); })[0];
    if (!r) { A.toast('这条关联已不存在，请刷新后重试'); return; }
    editing = r;
    ensureEditModal();
    q('#zfRelEditNote').value = r.note || '';
    q('#zfRelEditConf').value = (r.extra && r.extra.confidence) || '';
    q('#zfRelEditMeta').value = (r.extra && r.extra.meta) || '';
    q('#zfRelEditModal').hidden = false;
    /* 批次七十三（M4-F11）：委托 ZF_RL23 注入类型专属字段并预填 */
    if (window.ZF_RL23 && window.ZF_RL23.prefillEdit) window.ZF_RL23.prefillEdit(r);
  }
  function saveEdit() {
    if (!editing) return;
    var r = editing;
    var note = String(q('#zfRelEditNote').value || '').trim();
    var conf = q('#zfRelEditConf').value;
    var meta = String(q('#zfRelEditMeta').value || '').trim();
    if (!note) { A.toast('关联说明不能为空'); return; }
    /* 批次七十三（M4-F11）：委托 ZF_RL23 收集类型专属字段（若就绪） */
    var extra = window.ZF_RL23 && window.ZF_RL23.collectEditExtra ? window.ZF_RL23.collectEditExtra() : {};
    if (!Object.keys(extra).length) {
      if (conf && (!r.extra || r.extra.confidence !== conf)) extra.confidence = conf;
      if (meta && (!r.extra || r.extra.meta !== meta)) extra.meta = meta;
    } else {
      /* ZF_RL23 已收集，但也要确保可信度和旧 meta 不丢 */
      if (conf && !extra.confidence && (!r.extra || r.extra.confidence !== conf)) extra.confidence = conf;
    }
    var p = (note !== (r.note || ''))
      ? A.API.updateRelation(r.id, note, r.note || '')
      : Promise.resolve(null);
    p.then(function (u) {
      if (u && u.conflict) { A.toast('这条说明刚被改过一次，已刷新，请核对后再改'); return A.refresh().then(function () { return 'conflict'; }); }
      if (!Object.keys(extra).length) return null;
      return A.API.relationExtraSet(r.id, extra).catch(function (e) {
        if (isWhitelistErr(e)) { A.toast('说明已保存；可信度/补充信息暂不落库（数据层 SQL #22 未执行）'); return null; }
        throw e;
      });
    }).then(function (state) {
      if (state === 'conflict') return null; /* 冲突已单独提示，不再走成功路径 */
      var m = q('#zfRelEditModal'); if (m) m.hidden = true;
      editing = null;
      return A.refresh().then(function () { A.toast('关联说明已更新，两端同步'); });
    }).catch(function (e) { A.toast('保存失败：' + errText(e)); });
  }
  function injectEditButtons() {
    qa('[data-rel-id]').forEach(function (el) {
      if (q('[data-zf-rel-edit]', el)) return;
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'btn small zf-rel-edit'; b.textContent = '编辑';
      b.setAttribute('data-zf-rel-edit', el.getAttribute('data-rel-id'));
      el.appendChild(b);
    });
  }

  ZM.define('it14', {
    init: function (api) {
      A = api;
      window.ZF_REL52 = { save: saveRelation };
      if (ZM.u && ZM.u.style) {
        ZM.u.style('zf-rel52-style', '.zf-rel-edit{margin-left:8px;flex:none;}');
      }
      document.addEventListener('click', function (e) {
        var t = e.target;
        var b = t && t.closest ? t.closest('[data-zf-rel-edit]') : null;
        if (b) { e.preventDefault(); e.stopPropagation(); openEdit(b.getAttribute('data-zf-rel-edit')); }
      }, true);
      var safeInject = function () {
        try { injectEditButtons(); } catch (err) { console.error('[mod-it14] 编辑按钮注入失败', err); }
      };
      ZM.on('render', safeInject);
      /* openNode 走 renderKnowledge+renderRelations 直调、不 emit('render')：切节点靠 zf:node-open 补注入；
         切页（hashchange/popstate）同样可能只跑局部重渲染，延后一拍补注入 */
      document.addEventListener('zf:node-open', function () { safeInject(); });
      window.addEventListener('hashchange', function () { setTimeout(safeInject, 0); });
      window.addEventListener('popstate', function () { setTimeout(safeInject, 0); });
      /* MutationObserver 兜底：nav() 转发冻结页内联 navigate 后会触发一次晚于
         hashchange+setTimeout(0) 的局部重渲染，把已注入的按钮抹掉；observer 补注入。
         injectEditButtons 幂等（已有按钮的条目跳过），回调自身注入也触发 observer
         但第二轮即 no-op 收敛，不死循环；50ms 防抖避免渲染高峰频繁回调。 */
      if (typeof MutationObserver !== 'undefined') {
        var zfRelObsTimer = null;
        var zfRelObs = new MutationObserver(function () {
          if (zfRelObsTimer) return;
          zfRelObsTimer = setTimeout(function () { zfRelObsTimer = null; safeInject(); }, 50);
        });
        zfRelObs.observe(document.body, { childList: true, subtree: true });
      }
      if (ZM.ready) safeInject();
    }
  });
})();
