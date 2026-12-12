/* 知返 · 批次九十一 mod-m6x：M6 项目库进阶三行（F07 产出物独立关联 / F09 盲区回写 / F10 归档不失效）
   ------------------------------------------------------------------
   模块化纪律：本文件经 ZF_MOD_FILES 注册（app.js 一行 'm6x'），不动 mod-m6.js / mod-project.js。
   三件事：
   ① F07 关键产出物独立关联：解析 deliverables 文本为逐条卡片，每条展示项目级引用者；
      真正逐条独立引用需 SQL #30 的 fn_project_deliverable_* 与 deliverable_id 实体化——
      当前只做前端卡片化 + 引用预展，缺后端时如实标注「待 SQL #30」。
   ② F09 项目盲区回写：localStorage 化待确认清单（key: zf_m6_blind_items），每条回链源项目；
      持久跨设备需 SQL #31 的 fn_project_blind_* + v_project_blind_items 视图。
   ③ F10 项目归档不失效：归档项目详情页显示置顶归档横幅，关联知识与问题列表照常展示；
      移除归档时列表范围过滤对关联有效性的干扰（已由 fn_project_archive 保证）。
   ------------------------------------------------------------------ */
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
    if (q('#zfM6xDelivSec', host)) return;
    var pid = currentProjectId();
    if (!pid) return;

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
    html += '<p class="zf-m6-hint">每条产出物目前展示项目级引用关系；逐条独立引用（可单独被某个节点标注为"使用了 X 产出物"）需 SQL #30 的 deliverable 实体化支持。</p>';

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

    html += '<p class="zf-m6-hint" style="margin-top:8px">⚠ 以上为项目级引用预展（所有产出物共享同一组关联）。SQL #30 落地后每条产出物可独立被引用，届时本卡片区自动切换为逐条追踪模式。</p>';
    sec.innerHTML = html;

    if (targetSec.nextSibling) {
      targetSec.parentNode.insertBefore(sec, targetSec.nextSibling);
    } else {
      targetSec.parentNode.appendChild(sec);
    }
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
        '⚠ 当前基于浏览器本地存储（同设备同浏览器）；跨设备同步需 SQL #31。</p>' +
        '<div class="zf-m6-acts" style="margin-top:8px">' +
        '<button type="button" class="zf-m6-btn" id="zfM6xBlindNewBtn">+ 手动登记待确认条目</button></div></div>';
      bindBlindNewBtn();
      return;
    }

    var html = '<div class="zf-m6-sec">' +
      '<h3>待确认清单（盲区回写）<span class="zf-m6-badge amber">' + pending.length + ' 条待处理</span></h3>' +
      '<p class="zf-m6-hint">项目中被标记为「转出」或「归属待确认」的条目。' +
      '确认后移出清单；驳回则保留。<br>⚠ 当前基于浏览器本地存储；跨设备同步需 SQL #31。</p>';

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
    scan();
  }

  var M6X2 = {
    version: 'b91',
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