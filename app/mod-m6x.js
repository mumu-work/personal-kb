/* 知返 · 批次九十一 mod-m6x：M6 项目库进阶三行（F07 产出物独立关联 / F09 盲区回写 / F10 归档不失效）
   ------------------------------------------------------------------
   模块化纪律：本文件经 ZF_MOD_FILES 注册（app.js 一行 'm6x'），不动 mod-m6.js / mod-project.js。
   三件事：
   ① F07 关键产出物独立关联：解析 deliverables 文本为逐条卡片，每条展示项目级引用者；
      逐条独立引用由 SQL #30 的 fn_project_deliverable_* + deliverable_id 实体化提供
      （数据字典 schema_version 4.30 已落地）——本文件只做前端接线：探测到 RPC 即切
      逐条追踪模式；探测未通过才降级为项目级引用预展（如实标注「降级」）。
      批次三五二（BUG-297）：启动探测未完成时不再闪「待 SQL #30」陈旧文案——先落「探测中」占位，
      探测回调后按真实结果重绘。
   ② F09 项目盲区回写：localStorage 化待确认清单（key: zf_m6_blind_items），每条回链源项目；
      持久跨设备需 SQL #31 的 fn_project_blind_* + v_project_blind_items 视图。
   ③ F10 项目归档不失效：归档项目详情页显示置顶归档横幅，关联知识与问题列表照常展示；
      移除归档时列表范围过滤对关联有效性的干扰（已由 fn_project_archive 保证）。
   ------------------------------------------------------------------ */

/* ==========================================================================
 * 批次一一四（2026-12-13）：产出物/盲区 RPC 接线激活（零 SQL 变更）
 * ① M6-F07 产出物：探测 fn_project_deliverable_upsert（SQL #30）——存在则切逐条追踪
 *    （upsert/link/unlink/delete 全接，逐条勾选状态落库）；PGRST202/404 则保持项目级
 *    共享引用预展+「重新探测」，SQL #30 执行后点重新探测即自动激活、无需改码。
 * ② M6-F09 盲区：探测 fn_project_blind_list（SQL #31）——存在则切库端持久化面板
 *    （首激活把 localStorage 存量一次性迁移上传并清本地，迁移按 title+note+project_id
 *    去重、幂等）；缺失则保持 localStorage 现状+降级提示。
 * 契约来源：批次101 交付评论 + SQL #30/#31 云盘原文（签名与返回键逐字对齐）。
 * ========================================================================== */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) return;
  if (window.ZF_M6X2) return;

  /* ---------- 自包含工具 ---------- */
  function q(sel, root) { return (root || document).querySelector(sel); }
  function qa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function api() { return window.ZF_API; }
  function toast(msg) {
    try { if (window.ZF_UI && window.ZF_UI.toast) window.ZF_UI.toast(msg); } catch (e) { /* 静默 */ }
  }

  /* ==================== F07：关键产出物独立关联（前端卡片化 + 项目级引用预展） ==================== */

  /* 解析 deliverables 文本为逐条产出物。
     分隔规则（按优先级）：
     ① 空行分隔的段落（\n\n 或 \n\s*\n）
     ② 以 - / • / * / 1. 开头的行
     ③ 全量作为单条 */
  function parseDeliverables(text) {
    if (!text || !String(text).trim()) return [];
    var raw = String(text).trim();
    /* 尝试空行分隔 */
    var paras = raw.split(/\n\s*\n/).filter(function (s) { return s.trim(); });
    if (paras.length > 1) {
      return paras.map(function (p, i) {
        var t = p.trim();
        /* 去掉首行的 - / • / * 前缀 */
        t = t.replace(/^[-•*]\s*/, '');
        return { idx: i, title: t.slice(0, 120), body: t };
      });
    }
    /* 尝试列表项分隔 */
    var lines = raw.split(/\n/).filter(function (s) { return s.trim(); });
    if (lines.length > 1 && lines.every(function (l) { return /^(\s*[-•*]|\s*\d+[.、)])/.test(l); })) {
      return lines.map(function (l, i) {
        var t = l.replace(/^\s*(?:[-•*]|\d+[.、)])\s*/, '').trim();
        return { idx: i, title: t.slice(0, 120), body: t };
      });
    }
    /* 单条 */
    return [{ idx: 0, title: raw.slice(0, 120), body: raw }];
  }

  /* M6 内部状态访问器。
     ★ window.ZF_M6 是 mod-project.js 暴露的公开门面（openDetail / view() / _state…），
       真正的运行态（view / detail / nodeNames）挂在 window.ZF_M6._state 上；
       早期版本曾把状态直接摊在 window.ZF_M6 上，故两处都兼容读取。 */
  function m6State() {
    var m = window.ZF_M6;
    if (!m) return null;
    return m._state || m;
  }

  function currentProjectId() {
    try {
      if (window.ZF_M6 && typeof window.ZF_M6.view === 'function') {
        var v = window.ZF_M6.view();
        if (v && v.kind === 'detail' && v.id) return v.id;
      } else if (window.ZF_M6 && window.ZF_M6.view && window.ZF_M6.view.kind === 'detail') {
        return window.ZF_M6.view.id || null;
      }
    } catch (e) { /* fallthrough */ }
    var h = String(location.hash || '');
    var m = h.match(/^#project-detail\/(.+)$/);
    return m ? decodeURIComponent(m[1]) : null;
  }

  /* 注入产出物独立卡片区（项目详情页「关键产出物」段落之后） */
  function injectDeliverableSection() {
    var host = q('#zfM6Detail');
    if (!host || !host.firstChild) return;
    var pid = currentProjectId();
    if (!pid) return;
    /* 批次114：已接库则走逐条追踪模式 */
    if (S114.probe.deliv === true) { injectDeliverableDbSec(host, pid); return; }
    /* 批次三五二（BUG-297）：启动探测未完成（probe.deliv === null）时禁止渲染「待 SQL #30」
       预展陈旧文案——先落「探测中」占位，探测回调 scan() 回来后按真实结果重绘：
       true → 逐条追踪（injectDeliverableDbSec，自身会移除本占位）；
       false → 项目级引用预展（文案已按当前事实改写）。 */
    if (S114.probe.deliv === null) { injectDeliverablePendingSec(host); return; }
    var oldDbSec = q('#zfM6xDelivSecDb', host);
    if (oldDbSec) oldDbSec.remove();
    if (q('#zfM6xDelivSec', host)) return;

    /* 找「关键产出物」所在的 section，在其后插入 */
    var secs = qa('.zf-m6-sec', host);
    var targetSec = null;
    for (var i = 0; i < secs.length; i++) {
      var h3 = q('h3', secs[i]);
      if (h3 && /关键产出物/.test(h3.textContent)) {
        targetSec = secs[i];
        break;
      }
    }
    if (!targetSec) return;

    /* 从 M6 内部状态取项目与引用 */
    var st = m6State();
    var p = st && st.detail ? st.detail.project : null;
    if (!p) return;
    var items = parseDeliverables(p.deliverables);
    if (!items.length) return;

    /* 读取现有项目级引用 */
    var nodeRefs = (st.detail && st.detail.nodeLinks) || [];
    var qRefs = (st.detail && st.detail.qLinks) || [];

    var sec = document.createElement('div');
    sec.className = 'zf-m6-sec';
    sec.id = 'zfM6xDelivSec';
    var html = '<h3>关键产出物（逐条）<span class="zf-m6-badge amber" id="zfM6xDelivBadge">项目级引用预展</span></h3>';
    html += '<p class="zf-m6-hint">当前为降级模式：每条产出物共享同一组项目级引用关系。逐条追踪（每条产出物可被单个知识节点/面试问题独立标注为「使用了 X 产出物」）依赖 fn_project_deliverable_* RPC，本环境当前探测未通过，故暂用项目级引用预展。<a href="javascript:void(0)" data-zf-m6x-act="deliv-reprobe" style="text-decoration:underline">重新探测</a></p>';

    items.forEach(function (item, i) {
      html += '<div class="zf-m6-item" style="flex-direction:column;align-items:stretch;padding:12px 0">' +
        '<div class="zf-m6-itemmain" style="margin-bottom:8px">' +
        '<b style="font-size:13px">#' + (i + 1) + ' ' + esc(item.title) + '</b>' +
        (item.body !== item.title ? '<p>' + esc(item.body.slice(0, 300)) + (item.body.length > 300 ? '…' : '') + '</p>' : '') +
        '</div>';

      /* 引用预览：展示本项目级的引用来向 */
      if (nodeRefs.length || qRefs.length) {
        html += '<div style="margin-left:4px;padding:8px 10px;background:var(--surface-2,#f8f8f3);border-radius:8px;font-size:11.5px;color:var(--muted,#7b8781)">' +
          '<span style="font-weight:600;color:var(--text-2,#42524c)">↩ 本项目级引用（共 ' + (nodeRefs.length + qRefs.length) + ' 条）：</span>';
        if (nodeRefs.length) {
          html += '<div style="margin-top:4px">知识节点：';
          nodeRefs.slice(0, 5).forEach(function (nr) {
            var st2 = m6State();
            var nm = st2 && st2.nodeNames ? st2.nodeNames[nr.to_node] : null;
            var label = nm ? ((nm.number || '') + ' ' + nm.title) : String(nr.to_node).slice(0, 8);
            html += '<span class="zf-m6-badge" style="margin:2px">' + esc(label) + '</span>';
          });
          if (nodeRefs.length > 5) html += '<span class="zf-m6-badge">+' + (nodeRefs.length - 5) + ' 个</span>';
          html += '</div>';
        }
        if (qRefs.length) {
          html += '<div style="margin-top:4px">面试问题：';
          qRefs.slice(0, 5).forEach(function (qr) {
            html += '<span class="zf-m6-badge" style="margin:2px">第' + esc(String(qr.seq || '?')) + '问</span>';
          });
          if (qRefs.length > 5) html += '<span class="zf-m6-badge">+' + (qRefs.length - 5) + ' 个</span>';
          html += '</div>';
        }
        html += '</div>';
      } else {
        html += '<div style="margin-left:4px;padding:8px 10px;background:var(--surface-2,#f8f8f3);border-radius:8px;font-size:11.5px;color:var(--muted,#7b8781)">暂无引用记录（该项目尚未关联知识节点或面试问题）</div>';
      }
      html += '</div>';
    });

    html += '<p class="zf-m6-hint" style="margin-top:8px">⚠ 以上为项目级引用预展（所有产出物共享同一组关联）。逐条追踪模式依赖 fn_project_deliverable_* RPC，当前探测未通过；权限/网络恢复后点击上方「重新探测」，本卡片区会自动切换为逐条追踪模式。</p>';
    sec.innerHTML = html;

    if (targetSec.nextSibling) {
      targetSec.parentNode.insertBefore(sec, targetSec.nextSibling);
    } else {
      targetSec.parentNode.appendChild(sec);
    }
  }


  /* 批次三五二（BUG-297）：产出物逐条追踪「探测中」占位。
     探测未完成时不渲染任何「待 SQL #30」陈旧预展文案，只落一句探测说明；
     探测回调（probeDeliv → scan）后由 injectDeliverableDbSec（接库）或
     injectDeliverableSection 降级分支覆盖本占位。 */
  function injectDeliverablePendingSec(host) {
    var oldDbSec = q('#zfM6xDelivSecDb', host);
    if (oldDbSec) oldDbSec.remove();
    var secs = qa('.zf-m6-sec', host);
    var targetSec = null;
    for (var i = 0; i < secs.length; i++) {
      var h3 = q('h3', secs[i]);
      if (h3 && /关键产出物/.test(h3.textContent)) { targetSec = secs[i]; break; }
    }
    if (!targetSec) return;
    var sec = q('#zfM6xDelivSec', host);
    if (!sec) {
      sec = document.createElement('div');
      sec.className = 'zf-m6-sec';
      sec.id = 'zfM6xDelivSec';
      if (targetSec.nextSibling) targetSec.parentNode.insertBefore(sec, targetSec.nextSibling);
      else targetSec.parentNode.appendChild(sec);
    }
    sec.setAttribute('data-zf-m6x-state', 'probing');
    sec.innerHTML = '<h3>关键产出物（逐条）<span class="zf-m6-badge amber" id="zfM6xDelivBadge">探测中</span></h3>' +
      '<p class="zf-m6-hint">正在探测逐条追踪能力（fn_project_deliverable_* RPC）…探测完成后本区自动切换为逐条追踪模式，无需刷新。' +
      '<a href="javascript:void(0)" data-zf-m6x-act="deliv-reprobe" style="text-decoration:underline">重新探测</a></p>';
  }


  /* ==================== F09：项目盲区回写（localStorage 化待确认清单） ==================== */

  var BLIND_KEY = 'zf_m6_blind_items';

  function readBlindItems() {
    try {
      var raw = localStorage.getItem(BLIND_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) { return []; }
  }

  function writeBlindItems(items) {
    try { localStorage.setItem(BLIND_KEY, JSON.stringify(items)); } catch (e) { /* 静默 */ }
  }

  function addBlindItem(item) {
    var items = readBlindItems();
    item.id = item.id || 'blind_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    item.createdAt = item.createdAt || new Date().toISOString();
    item.resolved = false;
    items.unshift(item);
    writeBlindItems(items);
    return item;
  }

  function resolveBlindItem(id) {
    var items = readBlindItems();
    var found = false;
    items = items.map(function (it) {
      if (it.id === id) { it.resolved = true; it.resolvedAt = new Date().toISOString(); found = true; }
      return it;
    });
    if (found) writeBlindItems(items);
    return found;
  }

  /* 注入盲区面板到项目列表页（列表下方） */
  function injectBlindPanel() {
    var page = q('#page-projects');
    if (!page) return;

    /* 批次114：已接库则走库端持久化模式 */
    if (S114.probe.blind === true) { injectBlindPanelDb(page); return; }
    var oldDbPanel = q('#zfM6xBlindPanelDb', page);
    if (oldDbPanel) oldDbPanel.remove();

    var items = readBlindItems();
    var pending = items.filter(function (it) { return !it.resolved; });

    /* 内容指纹：待确认集合变化才重绘，避免每次扫描都重建 DOM */
    var sig = pending.map(function (it) { return it.id; }).join('|') + '#' + pending.length;
    var panel = q('#zfM6xBlindPanel', page);
    if (panel && panel.getAttribute('data-zf-m6x-sig') === sig) return;

    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'zfM6xBlindPanel';
      panel.className = 'zf-m6-wrap';
      panel.style.marginTop = '16px';

      /* 找到列表容器之后的位置 */
      var list = q('#zfM6List', page);
      if (list && list.parentNode) {
        list.parentNode.insertBefore(panel, list.nextSibling);
      } else {
        page.appendChild(panel);
      }
    }
    panel.setAttribute('data-zf-m6x-sig', sig);

    if (!pending.length) {
      panel.innerHTML = '<div class="zf-m6-sec" style="border-style:dashed">' +
        '<h3>待确认清单（盲区回写）<span class="zf-m6-badge green">0 条待处理</span></h3>' +
        '<p class="zf-m6-hint">项目中被标记为「转出」或「归属待确认」的条目会出现在这里。' +
        '每条回链源项目，可确认归属或驳回。<br>' +
        '⚠ 当前基于浏览器本地存储（同设备同浏览器）；跨设备同步需 SQL #31。<a href="javascript:void(0)" data-zf-m6x-act="blind-reprobe" style="text-decoration:underline">重新探测</a></p>' +
        '<div class="zf-m6-acts" style="margin-top:8px">' +
        '<button type="button" class="zf-m6-btn" id="zfM6xBlindNewBtn">+ 手动登记待确认条目</button></div></div>';
      bindBlindNewBtn();
      return;
    }

    var html = '<div class="zf-m6-sec">' +
      '<h3>待确认清单（盲区回写）<span class="zf-m6-badge amber">' + pending.length + ' 条待处理</span></h3>' +
      '<p class="zf-m6-hint">项目中被标记为「转出」或「归属待确认」的条目。' +
      '确认后移出清单；驳回则保留。<br>⚠ 当前基于浏览器本地存储；跨设备同步需 SQL #31。<a href="javascript:void(0)" data-zf-m6x-act="blind-reprobe" style="text-decoration:underline">重新探测</a></p>';

    pending.forEach(function (it) {
      html += '<div class="zf-m6-item" style="flex-direction:column;align-items:stretch;padding:10px 0">' +
        '<div class="zf-m6-itemmain">' +
        '<b>' + esc(it.title || '（未命名条目）') + '</b>' +
        (it.note ? '<p>' + esc(it.note) + '</p>' : '') +
        '<small>来源项目：<a href="javascript:void(0)" data-zf-m6x-act="blind-goto" data-pid="' + esc(it.projectId || '') + '" style="text-decoration:underline">' +
        esc(it.projectName || '未知项目') + '</a> · ' + esc((it.createdAt || '').slice(0, 10)) + '</small>' +
        '</div>' +
        '<div class="zf-m6-itemacts" style="margin-top:6px">' +
        '<button type="button" class="zf-m6-btn primary" data-zf-m6x-act="blind-resolve" data-bid="' + esc(it.id) + '" style="min-height:36px">确认归属</button>' +
        '<button type="button" class="zf-m6-btn" data-zf-m6x-act="blind-dismiss" data-bid="' + esc(it.id) + '" style="min-height:36px">驳回</button>' +
        '</div></div>';
    });

    html += '<div class="zf-m6-acts" style="margin-top:8px">' +
      '<button type="button" class="zf-m6-btn" id="zfM6xBlindNewBtn">+ 手动登记</button>' +
      '<button type="button" class="zf-m6-btn" id="zfM6xBlindClearBtn">清理已确认</button></div>';
    html += '</div>';
    panel.innerHTML = html;
    bindBlindActions();
  }

  function bindBlindActions() {
    qa('[data-zf-m6x-act="blind-resolve"]').forEach(function (btn) {
      btn.onclick = function () {
        var bid = btn.getAttribute('data-bid');
        if (resolveBlindItem(bid)) {
          toast('已确认归属，条目已移出待确认清单');
          injectBlindPanel();
        }
      };
    });
    qa('[data-zf-m6x-act="blind-dismiss"]').forEach(function (btn) {
      btn.onclick = function () {
        var bid = btn.getAttribute('data-bid');
        if (resolveBlindItem(bid)) {
          toast('已驳回，条目保留在源项目不变');
          injectBlindPanel();
        }
      };
    });
    qa('[data-zf-m6x-act="blind-goto"]').forEach(function (link) {
      link.onclick = function () {
        var pid = link.getAttribute('data-pid');
        if (pid && window.ZF_M6 && window.ZF_M6.openDetail) {
          window.ZF_M6.openDetail(pid);
        }
      };
    });
    bindBlindNewBtn();
    var clearBtn = q('#zfM6xBlindClearBtn');
    if (clearBtn) {
      clearBtn.onclick = function () {
        var items = readBlindItems().filter(function (it) { return !it.resolved; });
        writeBlindItems(items);
        toast('已清理已确认条目');
        injectBlindPanel();
      };
    }
  }

  function bindBlindNewBtn() {
    var btn = q('#zfM6xBlindNewBtn');
    if (!btn) return;
    btn.onclick = function () {
      var pid = currentProjectId() || '';
      var pname = '';
      try {
        var st = m6State();
        if (st && st.detail && st.detail.project) {
          pid = st.detail.project.id || pid;
          pname = st.detail.project.name || '';
        }
      } catch (e) {}
      var title = prompt('条目名称（必填）：', '');
      if (!title || !title.trim()) return;
      var note = prompt('补充说明（可空）：', '');
      addBlindItem({ title: title.trim(), note: note ? note.trim() : '', projectId: pid, projectName: pname });
      toast('已登记到待确认清单');
      injectBlindPanel();
    };
  }


  /* ==================== 批次114：RPC 探测（与 mod-b91 同款降级模式） ==================== */
  var S114 = {
    probe: { deliv: null, blind: null },
    deliv: { pid: null, items: [], refs: [], loading: false, err: null, ver: 0 },
    blind: { items: [], counts: null, loading: false, err: null, loaded: false, ver: 0 },
    migrateDone: false, delegated: false,
    nextTryD: 0, nextTryB: 0
  };
  var probing114 = { deliv: false, blind: false };

  function isAuthError114(e) {
    return !!(e && (e.status === 401 || e.code === 'AUTH' || /尚未登录/.test(String((e && e.message) || ''))));
  }
  function isMissingRpc(e) {
    var s = String((e && (e.code + ' ' + e.message)) || e || '');
    return /PGRST202|Could not find|does not exist|404/.test(s);
  }
  /* 探测：upsert 传空对象——函数存在则 P0001 参数校验错（校验先于写入，无副作用）；缺失则 PGRST202 */
  /* 探测 blind：list 具名参数传（p_status:null,p_limit:1）——具名参数函数空参体调会被 PostgREST 报 PGRST202 误判缺失（批次113 手册口径） */
  function probeDeliv(force) {
    if (!force && S114.probe.deliv !== null) return Promise.resolve(S114.probe.deliv);
    var a = api();
    if (!a || typeof a.call !== 'function') return Promise.resolve(null);
    return a.call('fn_project_deliverable_upsert', { p: {} }).then(function () {
      S114.probe.deliv = true; return true;
    }).catch(function (e) {
      if (isMissingRpc(e)) { S114.probe.deliv = false; return false; }
      if (isAuthError114(e)) { S114.probe.deliv = null; return null; }   /* 401 ≠ 函数缺失 */
      S114.probe.deliv = true; return true;
    });
  }
  function probeBlind(force) {
    if (!force && S114.probe.blind !== null) return Promise.resolve(S114.probe.blind);
    var a = api();
    if (!a || typeof a.call !== 'function') return Promise.resolve(null);
    return a.call('fn_project_blind_list', { p_status: null, p_limit: 1 }).then(function () {
      S114.probe.blind = true; return true;
    }).catch(function (e) {
      if (isMissingRpc(e)) { S114.probe.blind = false; return false; }
      if (isAuthError114(e)) { S114.probe.blind = null; return null; }
      S114.probe.blind = true; return true;
    });
  }
  function ensureProbes() {
    var now = Date.now();
    if (S114.probe.deliv === null && !probing114.deliv && now >= S114.nextTryD) {
      probing114.deliv = true;
      probeDeliv(true).then(function () { probing114.deliv = false; if (S114.probe.deliv === null) S114.nextTryD = Date.now() + 30000; scan(); });
    }
    if (S114.probe.blind === null && !probing114.blind && now >= S114.nextTryB) {
      probing114.blind = true;
      probeBlind(true).then(function () { probing114.blind = false; if (S114.probe.blind === null) S114.nextTryB = Date.now() + 30000; scan(); });
    }
  }

  /* ==================== 批次114：F07 产出物逐条追踪（DB 模式） ==================== */
  function loadDeliverables(pid) {
    var a = api();
    if (!a) return Promise.resolve(false);
    S114.deliv.loading = true; S114.deliv.err = null;
    return Promise.all([a.projectDeliverables(pid), a.deliverableRefs(pid)]).then(function (rs) {
      S114.deliv.items = rs[0] || [];
      S114.deliv.refs = rs[1] || [];
      S114.deliv.pid = pid;
      S114.deliv.loading = false;
      S114.deliv.ver++;
      return true;
    }).catch(function (e) {
      S114.deliv.loading = false; S114.deliv.err = e;
      if (isMissingRpc(e)) S114.probe.deliv = false;
      return false;
    });
  }

  function delivNodeLabel(st, nid) {
    var nm = st && st.nodeNames ? st.nodeNames[nid] : null;
    return nm ? ((nm.number || '') + ' ' + (nm.title || '')).trim() : String(nid).slice(0, 8);
  }

  function injectDeliverableDbSec(host, pid) {
    var oldPrev = q('#zfM6xDelivSec', host);
    if (oldPrev) oldPrev.remove();
    var secs = qa('.zf-m6-sec', host);
    var targetSec = null;
    for (var i = 0; i < secs.length; i++) {
      var h3 = q('h3', secs[i]);
      if (h3 && /关键产出物/.test(h3.textContent)) { targetSec = secs[i]; break; }
    }
    if (!targetSec) return;
    var st = m6State();
    var d = S114.deliv;
    var sig = 'db#' + pid + '#' + d.loading + '#' + d.ver + '#' + (d.pid === pid ? 'y' : 'n') + '#' + (d.err ? 'e' : '');
    var sec = q('#zfM6xDelivSecDb', host);
    if (sec && sec.getAttribute('data-zf-m6x-sig') === sig) return;
    if (!sec) {
      sec = document.createElement('div');
      sec.className = 'zf-m6-sec';
      sec.id = 'zfM6xDelivSecDb';
      if (targetSec.nextSibling) targetSec.parentNode.insertBefore(sec, targetSec.nextSibling);
      else targetSec.parentNode.appendChild(sec);
    }
    sec.setAttribute('data-zf-m6x-sig', sig);

    var html = '<h3>关键产出物（逐条）<span class="zf-m6-badge green">逐条追踪 · 已接库</span></h3>' +
      '<div class="zf-m6-acts" style="margin:4px 0 8px">' +
      '<button type="button" class="zf-m6-btn primary" data-zf-m6x-act="deliv-add">+ 新增产出物</button>' +
      '<button type="button" class="zf-m6-btn" data-zf-m6x-act="deliv-reload">刷新</button></div>';
    if (d.loading || d.pid !== pid) {
      sec.innerHTML = html + '<p class="zf-m6-hint">产出物加载中…</p>';
      if (!d.loading && d.pid !== pid) loadDeliverables(pid).then(function () { scan(); });
      return;
    }
    if (d.err) { sec.innerHTML = html + '<p class="zf-m6-hint">加载失败：' + esc(d.err.message || d.err) + '</p>'; return; }
    if (!d.items.length) {
      html += '<p class="zf-m6-hint">尚无逐条产出物，点击「+ 新增产出物」建立第一条。原「关键产出物」文本列保留不变、互不回写。</p>';
    }
    var nodeRefs = (st && st.detail && st.detail.nodeLinks) || [];
    var qRefs = (st && st.detail && st.detail.qLinks) || [];
    d.items.forEach(function (it) {
      var myRefs = d.refs.filter(function (r) { return r.deliverable_id === it.id; });
      var checked = {};
      myRefs.forEach(function (r) { checked[r.ref_kind + ':' + (r.node_id || r.question_id)] = r; });
      html += '<div class="zf-m6-item" style="flex-direction:column;align-items:stretch;padding:10px 0">' +
        '<div class="zf-m6-itemmain"><b style="font-size:13px">' + esc(it.title) + '</b>' +
        (it.body && it.body !== it.title ? '<p>' + esc(String(it.body).slice(0, 300)) + (String(it.body).length > 300 ? '…' : '') + '</p>' : '') +
        '<small>更新于 ' + esc(String(it.updated_at || '').slice(0, 16).replace('T', ' ')) + ' · 引用 ' + (it.ref_count != null ? it.ref_count : myRefs.length) + ' 条</small></div>' +
        '<div class="zf-m6-itemacts" style="margin:4px 0">' +
        '<button type="button" class="zf-m6-btn" data-zf-m6x-act="deliv-edit" data-did="' + esc(it.id) + '" style="min-height:32px">编辑</button>' +
        '<button type="button" class="zf-m6-btn" data-zf-m6x-act="deliv-del" data-did="' + esc(it.id) + '" style="min-height:32px">删除</button></div>';
      if (nodeRefs.length || qRefs.length) {
        html += '<div style="margin-left:4px;padding:8px 10px;background:var(--surface-2,#f8f8f3);border-radius:8px;font-size:11.5px">' +
          '<span style="font-weight:600;color:var(--text-2,#42524c)">关联引用（勾选即落库）：</span>' +
          '<div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:6px">';
        nodeRefs.forEach(function (nr) {
          var on = !!checked['node:' + nr.to_node];
          html += '<label class="zf-m6-badge" style="margin:0;cursor:pointer;' + (on ? 'background:#e8f5e9;border:1px solid #4caf50;' : 'opacity:.75') + '">' +
            '<input type="checkbox" data-zf-m6x-act="ref-toggle" data-did="' + esc(it.id) + '" data-kind="node" data-target="' + esc(nr.to_node) + '"' + (on ? ' checked' : '') + ' style="margin:0 4px 0 0;vertical-align:-1px">' +
            esc(delivNodeLabel(st, nr.to_node)) + '</label>';
        });
        qRefs.forEach(function (qr) {
          var on = !!checked['question:' + qr.question_id];
          html += '<label class="zf-m6-badge" style="margin:0;cursor:pointer;' + (on ? 'background:#e8f5e9;border:1px solid #4caf50;' : 'opacity:.75') + '">' +
            '<input type="checkbox" data-zf-m6x-act="ref-toggle" data-did="' + esc(it.id) + '" data-kind="question" data-target="' + esc(qr.question_id) + '"' + (on ? ' checked' : '') + ' style="margin:0 4px 0 0;vertical-align:-1px">第' + esc(String(qr.seq || '?')) + '问</label>';
        });
        myRefs.forEach(function (r) {
          var inCand = (r.ref_kind === 'node' && nodeRefs.some(function (nr) { return nr.to_node === r.node_id; })) ||
            (r.ref_kind === 'question' && qRefs.some(function (qr) { return qr.question_id === r.question_id; }));
          if (inCand) return;
          var label = r.ref_kind === 'node'
            ? ((r.node_number ? r.node_number + ' ' : '') + (r.node_title || '')) || delivNodeLabel(st, r.node_id)
            : (r.question_text || '（面试问题）');
          html += '<span class="zf-m6-badge" style="margin:0;background:#fff8e1;border:1px solid #ff9800">' + esc(label) +
            ' <a href="javascript:void(0)" data-zf-m6x-act="ref-unlink" data-rid="' + esc(r.id) + '" style="color:#c62828;text-decoration:none">×</a></span>';
        });
        html += '</div></div>';
      }
      html += '</div>';
    });
    sec.innerHTML = html;
  }

  /* ==================== 批次114：F09 盲区库端持久化（DB 模式） ==================== */
  var BLIND_MIG_KEY = 'zf_m6_blind_migrated_v1';

  /* 首激活一次性迁移：localStorage 存量（仅未处理）去重上传后清本地；迁移幂等 */
  function blindMigrateIfNeeded() {
    var a = api();
    if (!a) return Promise.resolve(false);
    if (S114.migrateDone) return Promise.resolve(false);
    var local = readBlindItems();
    var migrated = false;
    try { migrated = localStorage.getItem(BLIND_MIG_KEY) === '1'; } catch (e) { }
    var pend = (local || []).filter(function (it) { return !it.resolved; });
    if (migrated || !pend.length) {
      S114.migrateDone = true;
      if (!migrated) { try { localStorage.setItem(BLIND_MIG_KEY, '1'); localStorage.removeItem(BLIND_KEY); } catch (e) { } }
      return Promise.resolve(false);
    }
    return a.blindList(null, 1000).then(function (r) {
      var exist = {};
      ((r && r.items) || []).forEach(function (it) {
        exist[(it.title || '') + '' + (it.note || '') + '' + (it.project_id || '')] = true;
      });
      var chain = Promise.resolve();
      var n = 0;
      pend.forEach(function (it) {
        var pidv = it.projectId || '';
        var k = (it.title || '') + '' + (it.note || '') + '' + pidv;
        if (exist[k]) return;
        chain = chain.then(function () {
          return a.blindCreate({ title: it.title, note: it.note || null, project_id: pidv || null }).then(function () { n++; });
        });
      });
      return chain.then(function () {
        S114.migrateDone = true;
        try { localStorage.setItem(BLIND_MIG_KEY, '1'); localStorage.removeItem(BLIND_KEY); } catch (e) { }
        if (n > 0) toast('已将本机 ' + n + ' 条待确认条目迁移至库端');
        return n > 0;
      });
    });
  }

  function blindDbLoad() {
    var a = api();
    if (!a) return Promise.resolve(false);
    S114.blind.loading = true; S114.blind.err = null;
    return blindMigrateIfNeeded().then(function () {
      return a.blindList('pending', 500);
    }).then(function (r) {
      S114.blind.items = (r && r.items) || [];
      return a.blindList(null, 1000);
    }).then(function (all) {
      var its = (all && all.items) || [];
      var c = { pending: 0, assigned: 0, dismissed: 0 };
      its.forEach(function (it) { if (c[it.status] != null) c[it.status]++; });
      S114.blind.counts = c;
      S114.blind.loading = false;
      S114.blind.loaded = true;
      S114.blind.ver++;
      return true;
    }).catch(function (e) {
      S114.blind.loading = false; S114.blind.err = e;
      if (isMissingRpc(e)) S114.probe.blind = false;
      return false;
    });
  }

  function injectBlindPanelDb(page) {
    var lp = q('#zfM6xBlindPanel', page);
    if (lp) lp.remove();
    var b = S114.blind;
    var sig = 'db#' + b.loading + '#' + b.ver + '#' + (b.loaded ? 'y' : 'n') + '#' + (b.err ? 'e' : '');
    var panel = q('#zfM6xBlindPanelDb', page);
    if (panel && panel.getAttribute('data-zf-m6x-sig') === sig) return;
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'zfM6xBlindPanelDb';
      panel.className = 'zf-m6-wrap';
      panel.style.marginTop = '16px';
      var list = q('#zfM6List', page);
      if (list && list.parentNode) list.parentNode.insertBefore(panel, list.nextSibling);
      else page.appendChild(panel);
    }
    panel.setAttribute('data-zf-m6x-sig', sig);

    if (!b.loaded && !b.loading) {
      panel.innerHTML = '<div class="zf-m6-sec"><h3>待确认清单（盲区回写）<span class="zf-m6-badge green">已接库</span></h3><p class="zf-m6-hint">加载中…</p></div>';
      blindDbLoad().then(function () { scan(); });
      return;
    }
    var counts = b.counts;
    var html = '<div class="zf-m6-sec">' +
      '<h3>待确认清单（盲区回写）<span class="zf-m6-badge green">已接库 · 待归属 ' + (counts ? counts.pending : b.items.length) + ' 条</span></h3>' +
      '<p class="zf-m6-hint">库端持久化、跨设备同步。确认归属 / 驳回后条目保留在服务端台账（已归属 ' +
      (counts ? counts.assigned : 0) + ' · 已驳回 ' + (counts ? counts.dismissed : 0) + '）。</p>';
    if (b.err) html += '<p class="zf-m6-hint">加载失败：' + esc(b.err.message || b.err) + '</p>';
    if (b.loading) html += '<p class="zf-m6-hint">加载中…</p>';
    if (!b.loading && !b.items.length) html += '<p class="zf-m6-hint">暂无待归属条目。</p>';
    b.items.forEach(function (it) {
      html += '<div class="zf-m6-item" style="flex-direction:column;align-items:stretch;padding:10px 0">' +
        '<div class="zf-m6-itemmain">' +
        '<b>' + esc(it.title || '（未命名条目）') + '</b>' +
        (it.note ? '<p>' + esc(it.note) + '</p>' : '') +
        '<small>所属项目：' + esc(it.project_name_current || it.project_name || '（未指定）') + ' · ' + esc(String(it.created_at || '').slice(0, 10)) + '</small>' +
        '</div>' +
        '<div class="zf-m6-itemacts" style="margin-top:6px">' +
        '<button type="button" class="zf-m6-btn primary" data-zf-m6x-act="blind-assign-db" data-bid="' + esc(it.id) + '" style="min-height:36px">确认归属</button>' +
        '<button type="button" class="zf-m6-btn" data-zf-m6x-act="blind-dismiss-db" data-bid="' + esc(it.id) + '" style="min-height:36px">驳回</button>' +
        '</div></div>';
    });
    html += '<div class="zf-m6-acts" style="margin-top:8px">' +
      '<button type="button" class="zf-m6-btn" data-zf-m6x-act="blind-add-db">+ 手动登记</button>' +
      '<button type="button" class="zf-m6-btn" data-zf-m6x-act="blind-reload-db">刷新</button></div>';
    html += '</div>';
    panel.innerHTML = html;
  }

  /* ==================== 批次114：交互处理（事件委托，重绘后免重绑） ==================== */
  function delivFail(op) {
    return function (e) {
      toast(op + '失败：' + ((e && e.message) || e));
      if (isMissingRpc(e)) S114.probe.deliv = false;
      scan();
    };
  }
  function blindFail(op) {
    return function (e) {
      toast(op + '失败：' + ((e && e.message) || e));
      if (isMissingRpc(e)) S114.probe.blind = false;
      scan();
    };
  }

  function handleRefToggle(el) {
    var a = api();
    var pid = currentProjectId();
    if (!a || !pid) { scan(); return; }
    var did = el.getAttribute('data-did');
    var kind = el.getAttribute('data-kind');
    var target = el.getAttribute('data-target');
    if (el.checked) {
      var p = { deliverable_id: did, ref_kind: kind };
      if (kind === 'node') p.node_id = target; else p.question_id = target;
      a.deliverableLink(p).then(function (r) {
        toast(r && r.existed ? '引用已存在（备注已更新）' : '已勾选关联');
        return loadDeliverables(pid);
      }).then(function () { scan(); }).catch(delivFail('勾选'));
    } else {
      var ref = S114.deliv.refs.filter(function (r) {
        return r.deliverable_id === did && r.ref_kind === kind && String(r.node_id || r.question_id) === String(target);
      })[0];
      if (!ref) { scan(); return; }
      a.deliverableUnlink(ref.id).then(function () {
        toast('已取消勾选');
        return loadDeliverables(pid);
      }).then(function () { scan(); }).catch(delivFail('取消勾选'));
    }
  }

  function bindDelegation() {
    if (S114.delegated) return;
    S114.delegated = true;
    document.addEventListener('change', function (ev) {
      var el = ev.target;
      if (el && el.getAttribute && el.getAttribute('data-zf-m6x-act') === 'ref-toggle') handleRefToggle(el);
    });
    document.addEventListener('click', function (ev) {
      var el = ev.target && ev.target.closest ? ev.target.closest('[data-zf-m6x-act]') : null;
      if (!el) return;
      var act = el.getAttribute('data-zf-m6x-act');
      var a = api();
      var pid = currentProjectId();
      if (act === 'deliv-reprobe') {
        ev.preventDefault();
        S114.probe.deliv = null; S114.deliv.pid = null; S114.nextTryD = 0;
        probeDeliv(true).then(function () { scan(); });
        return;
      }
      if (act === 'blind-reprobe') {
        ev.preventDefault();
        S114.probe.blind = null; S114.blind.loaded = false; S114.nextTryB = 0;
        probeBlind(true).then(function () { scan(); });
        return;
      }
      if (act === 'deliv-reload') {
        if (pid) { S114.deliv.pid = null; loadDeliverables(pid).then(function () { scan(); }); }
        return;
      }
      if (act === 'blind-reload-db') {
        S114.blind.loaded = false;
        blindDbLoad().then(function () { scan(); });
        return;
      }
      if (!a) return;
      if (act === 'deliv-add') {
        if (!pid) return;
        var t0 = prompt('产出物标题（必填，≤120 字）：', '');
        if (!t0 || !t0.trim()) return;
        var b0 = prompt('补充说明（可空，≤4000 字）：', '');
        a.deliverableUpsert({ project_id: pid, title: t0.trim(), body: b0 && b0.trim() ? b0.trim() : null }).then(function () {
          toast('已新增产出物');
          return loadDeliverables(pid);
        }).then(function () { scan(); }).catch(delivFail('新增'));
        return;
      }
      if (act === 'deliv-edit') {
        var did = el.getAttribute('data-did');
        var it = S114.deliv.items.filter(function (x) { return x.id === did; })[0];
        if (!it || !pid) return;
        var t1 = prompt('产出物标题（必填，≤120 字）：', it.title || '');
        if (!t1 || !t1.trim()) return;
        var b1 = prompt('补充说明（可空，≤4000 字）：', it.body || '');
        a.deliverableUpsert({ id: did, project_id: pid, title: t1.trim(), body: b1 && b1.trim() ? b1.trim() : null, sort_index: it.sort_index }).then(function () {
          toast('已保存产出物');
          return loadDeliverables(pid);
        }).then(function () { scan(); }).catch(delivFail('保存'));
        return;
      }
      if (act === 'deliv-del') {
        var did2 = el.getAttribute('data-did');
        var it2 = S114.deliv.items.filter(function (x) { return x.id === did2; })[0];
        if (!it2 || !pid) return;
        if (!confirm('删除产出物「' + (it2.title || '') + '」？其引用关系将一并清除。')) return;
        a.deliverableDelete(did2).then(function (r) {
          var n = r && r.refsCascaded;
          toast('已删除产出物' + (n ? '（级联清除 ' + n + ' 条引用）' : ''));
          return loadDeliverables(pid);
        }).then(function () { scan(); }).catch(delivFail('删除'));
        return;
      }
      if (act === 'ref-unlink') {
        ev.preventDefault();
        if (!pid) return;
        a.deliverableUnlink(el.getAttribute('data-rid')).then(function () {
          toast('已摘除引用');
          return loadDeliverables(pid);
        }).then(function () { scan(); }).catch(delivFail('摘除'));
        return;
      }
      if (act === 'blind-add-db') {
        var bt = prompt('条目名称（必填，≤200 字）：', '');
        if (!bt || !bt.trim()) return;
        var bn = prompt('补充说明（可空，≤2000 字）：', '');
        a.blindCreate({ title: bt.trim(), note: bn && bn.trim() ? bn.trim() : null, project_id: null }).then(function () {
          toast('已登记到待确认清单（库端）');
          S114.blind.loaded = false;
          return blindDbLoad();
        }).then(function () { scan(); }).catch(blindFail('登记'));
        return;
      }
      if (act === 'blind-assign-db' || act === 'blind-dismiss-db') {
        var bid = el.getAttribute('data-bid');
        var action = act === 'blind-assign-db' ? 'assign' : 'dismiss';
        a.blindResolve(bid, action).then(function (r) {
          var unchanged = r && r.changed === false;
          toast(action === 'assign' ? (unchanged ? '已是归属状态' : '已确认归属') : (unchanged ? '已是驳回状态' : '已驳回'));
          S114.blind.loaded = false;
          return blindDbLoad();
        }).then(function () { scan(); }).catch(blindFail('处理'));
        return;
      }
    });
  }

  /* ==================== F10：项目归档不失效 ==================== */

  /* 归档详情页横幅 */
  function injectArchiveBanner() {
    var host = q('#zfM6Detail');
    if (!host || !host.firstChild) return;
    if (q('#zfM6xArchiveBanner', host)) return;
    var pid = currentProjectId();
    if (!pid) return;

    var st = m6State();
    var p = st && st.detail ? st.detail.project : null;
    if (!p || !p.archived_at) return;

    var nodeRefs = (st.detail && st.detail.nodeLinks) || [];
    var qRefs = (st.detail && st.detail.qLinks) || [];

    var banner = document.createElement('div');
    banner.id = 'zfM6xArchiveBanner';
    banner.style.cssText = 'display:flex;align-items:center;gap:10px;padding:10px 14px;' +
      'border:1px solid rgba(214,158,46,.35);border-radius:12px;' +
      'background:rgba(214,158,46,.08);color:#8a5b00;font-size:12px;margin-bottom:2px;flex-wrap:wrap';
    banner.innerHTML = '<span style="font-weight:600">📦 项目已归档</span>' +
      '<span>归档于 ' + esc(String(p.archived_at).slice(0, 10)) + '</span>' +
      '<span style="flex:1"></span>' +
      '<span style="color:var(--muted,#7b8781);font-size:11px">关联保持有效：' +
      nodeRefs.length + ' 个知识节点 · ' + qRefs.length + ' 个面试问题引用（归档不失效）</span>';

    if (host.firstChild) {
      host.insertBefore(banner, host.firstChild);
    } else {
      host.appendChild(banner);
    }
  }

  /* 核对归档项目的关联分区确实照常渲染（不重绘、不改数据，只做防御性确认）。
     mod-project.js 的 loadDetail 无条件拉取 projectNodeLinks + projectQuestionLinks，
     不受 archived_at 影响；此处在横幅里回读分区是否到位，缺失时如实标注，不伪装修复。 */
  function ensureArchiveRelations() {
    var host = q('#zfM6Detail');
    if (!host || !host.firstChild) return;
    var pid = currentProjectId();
    if (!pid) return;

    var st = m6State();
    var p = st && st.detail ? st.detail.project : null;
    if (!p || !p.archived_at) return;

    var banner = q('#zfM6xArchiveBanner', host);
    if (!banner) return;

    /* 检查节点/问题关联分区是否已渲染 */
    var secs = qa('.zf-m6-sec', host);
    var hasNodeSec = secs.some(function (s) {
      var h3 = q('h3', s);
      return h3 && /用到的知识节点/.test(h3.textContent);
    });
    var hasQSec = secs.some(function (s) {
      var h3 = q('h3', s);
      return h3 && /被引用的面试问题/.test(h3.textContent);
    });

    if (!hasNodeSec || !hasQSec) {
      var note = q('#zfM6xArchiveNote', banner);
      if (!note) {
        note = document.createElement('span');
        note.id = 'zfM6xArchiveNote';
        note.style.cssText = 'flex-basis:100%;color:#a4221a;font-size:11px';
        note.textContent = '⚠ 关联分区未渲染完成（关联数据可能仍在加载），请刷新后重看。';
        banner.appendChild(note);
      }
    }
  }


  /* ==================== MutationObserver（全部注入幂等） ==================== */

  var obs = null;
  function scan() {
    try { ensureProbes(); } catch (e) { console.error(e); }
    try { injectDeliverableSection(); } catch (e) { console.error(e); }
    try { injectBlindPanel(); } catch (e) { console.error(e); }
    try { injectArchiveBanner(); } catch (e) { console.error(e); }
    try { ensureArchiveRelations(); } catch (e) { console.error(e); }
  }

  function init() {
    if (!obs && window.MutationObserver) {
      var scheduled = false;
      obs = new MutationObserver(function () {
        if (scheduled) return;
        scheduled = true;
        setTimeout(function () { scheduled = false; scan(); }, 120);
      });
      obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    }
    bindDelegation();
    scan();
  }

  var M6X2 = {
    version: 'b114',
    probe: function () { return { deliv: S114.probe.deliv, blind: S114.probe.blind }; },
    reprobe: function () {
      S114.probe.deliv = null; S114.probe.blind = null;
      S114.deliv.pid = null; S114.blind.loaded = false;
      S114.nextTryD = 0; S114.nextTryB = 0;
      return Promise.all([probeDeliv(true), probeBlind(true)]).then(function () { scan(); });
    },
    _state: S114,
    parseDeliverables: parseDeliverables,
    addBlindItem: addBlindItem,
    resolveBlindItem: resolveBlindItem,
    readBlindItems: readBlindItems,
    scan: scan
  };
  window.ZF_M6X2 = M6X2;

  /* 延迟注册：等 ZF_MOD.define 可用（mod-m6.js 加载在 m6x 之前，基座已初始化） */
  if (ZM.define) {
    ZM.define('m6x', { init: init });
  } else {
    /* 兜底：基座尚未就绪时监听 ready */
    ZM.on('ready', function () { ZM.define('m6x', { init: init }); });
  }
})();