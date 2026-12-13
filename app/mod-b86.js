/* 批次八十六（b86）· 资料与备份增强四行
   M8-F09 原始资料转目录：资料正文按模板解析 → 预览拆出节点 → 建节点并挂血缘（原文保留、记下拆出清单）
   M8-F10 收件箱老化与分流：首页老化面板（> 30 天）→ 点开批量转资料 / 转节点
   M9-F13 逐节点策略覆盖：导入预览里逐行策略真正生效（全局默认 + 例外）
   M9-F22 备份提醒与提前：超过 7 天未备份顶部提示（仅一次、可关闭）+ 首导后主动建议备份
   红线：读只走 v_* / RPC 只读函数，写只走 fn_*；不改 index.html；app.js 只加一行注册。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-b86] 加载器未就绪，放弃初始化'); return; }
  if (window.ZF_B86) { return; }
  window.ZF_B86 = true;

  var U = ZM.u || {};   /* 仅作兼容占位，实际调用一律经 Uu() 动态取 ZM.u */
  /* 公共层（mod-core）可能晚于本模块加载：自带等价实现，不让一条辅助方法拖垮整个模块 */
  var LOCAL = {
    esc: function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); },
    openModal: function (id, title, bodyHtml) {
      var wrap = document.createElement('div');
      wrap.className = 'zfmod-backdrop'; wrap.id = id;
      wrap.innerHTML = '<div class="zfmod-modal" role="dialog" aria-modal="true"><div class="zfmod-head"><h2></h2>' +
        '<button type="button" class="zfmod-x" aria-label="关闭">×</button></div><div class="zfmod-body">' + (bodyHtml || '') + '</div></div>';
      wrap.querySelector('h2').textContent = String(title == null ? '' : title);
      document.body.appendChild(wrap);
      wrap.addEventListener('click', function (e) { if (e.target === wrap) LOCAL.close(id); });
      var x = wrap.querySelector('.zfmod-x');
      if (x) x.addEventListener('click', function () { LOCAL.close(id); });
      return wrap;
    },
    close: function (id) { var el = document.getElementById(id); if (el && el.parentNode) el.parentNode.removeChild(el); },
    onAct: function (ns, fn) {
      document.addEventListener('click', function (e) {
        var t = e.target; var el = t && t.closest ? t.closest('[data-' + ns + '-act]') : null;
        if (!el) return;
        if (document.body && document.body.classList.contains('zf-locked')) return;
        try { fn(el.getAttribute('data-' + ns + '-act'), el, e); } catch (err) { console.error('[mod:' + ns + ']', err); }
      }, true);
    },
    localGet: function (k, dft) { try { var v = localStorage.getItem('zfmod.' + k); return v == null ? dft : JSON.parse(v); } catch (e) { return dft; } },
    localSet: function (k, v) { try { localStorage.setItem('zfmod.' + k, JSON.stringify(v)); } catch (e) {} }
  };
  /* 注意：这里必须动态取 ZM.u —— mod-core 可能在 b86 之后才加载，届时 U 仍为空对象；
     同时绝不能写成 UonAct(...) 这种自调用（会无限递归 → 栈溢出 → 整模块中止）。 */
  function Uu() { return (ZM && ZM.u) || {}; }
  function Uesc(s) { var u = Uu(); return (u && u.esc) ? u.esc(s) : LOCAL.esc(s); }
  function UopenModal(id, t, b) { var u = Uu(); return (u && u.openModal) ? u.openModal(id, t, b) : LOCAL.openModal(id, t, b); }
  function Uclose(id) { var u = Uu(); if (u && u.close) { u.close(id); } else { LOCAL.close(id); } }
  function UonAct(ns, fn) { var u = Uu(); if (u && u.onAct) { u.onAct(ns, fn); } else { LOCAL.onAct(ns, fn); } }
  function UlocalGet(k, d) { var u = Uu(); return (u && u.localGet) ? u.localGet(k, d) : LOCAL.localGet(k, d); }
  function UlocalSet(k, v) { var u = Uu(); if (u && u.localSet) { u.localSet(k, v); } else { LOCAL.localSet(k, v); } }
  var AGING_DAYS = 30;      /* M8-F10：超过 30 天未处理算老化 */
  var BACKUP_DAYS = 7;      /* M9-F22：超过 7 天未备份要提醒 */
  var BLOCK_TYPE = '原大纲'; /* 拆出节点的正文块类型（沿用 b76 同类型） */

  var state = {
    split: null,           /* M8-F09：当前预览 {mid, title, parsed, moduleId, parentId} */
    aging: null,           /* M8-F10：当前分流面板上下文 */
    strategy: { byIndex: {}, byKey: {}, digest: '' }, /* M9-F13：逐行策略覆盖 */
    backup: { epoch: null, dismissed: null, sawReceipt: false }, /* M9-F22 */
    stat: { splitPreview: 0, splitCreated: 0, agingBefore: 0, agingAfter: 0 }
  };

  /* ---------------- 基础工具 ---------------- */
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return Uesc(s); }
  /* 只在内容真正变化时才写 innerHTML。
     否则每次 scan() 都会改 DOM → MutationObserver 回调再跑 scan() → 无限微任务循环，
     事件循环被饿死（页面 load / DOMContentLoaded 永不触发）。 */
  function setBoxHtml(box, html) {
    if (!box) return;
    html = String(html == null ? '' : html);
    if (box.__b86sig === html) return;
    box.__b86sig = html;
    box.innerHTML = html;
  }
  function api() { return ZM.api; }
  function API() { return ZM.api.API; }
  function toast(m) { try { ZM.api.toast(m); } catch (e) { console.error(e); } }
  function D() { return (api() && api().D) || {}; }
  function lsGet(k, d) { try { return UlocalGet(k, d); } catch (e) { return d; } }
  function lsSet(k, v) { try { UlocalSet(k, v); } catch (e) {} }
  function errText(e) {
    if (!e) return '未知错误';
    if (typeof e === 'string') return e;
    return String(e.message || e.code || e.error_description || e.details || e);
  }
  function isMissingFn(e) {
    var s = errText(e) + ' ' + ((e && e.code) ? e.code : '');
    return /PGRST202|404|does not exist|not found|找不到|不存在|未就绪|未定义|无此函数/i.test(s);
  }
  /* 字段名兼容：库里视图/函数有的给驼峰、有的给下划线，这里两种都认 */
  function fld(o, name) {
    if (!o) return null;
    var camel = String(name).replace(/_([a-z])/g, function (m, c) { return c.toUpperCase(); });
    if (o[camel] !== undefined && o[camel] !== null) return o[camel];
    if (o[name] !== undefined && o[name] !== null) return o[name];
    return null;
  }
  function numTs(v) {
    if (v == null) return NaN;
    if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
    var t = Date.parse(String(v));
    return isNaN(t) ? NaN : t;
  }
  function daysSince(v) {
    var t = numTs(v);
    if (!isFinite(t)) return null;
    return Math.floor((Date.now() - t) / 86400000);
  }
  function dateStr(v) {
    var t = numTs(v);
    if (!isFinite(t)) return '—';
    var d = new Date(t);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function modulesList() {
    var d = D();
    var list = d.modulesActive || d.modules || [];
    var out = [];
    list.forEach(function (m) {
      if (!m) return;
      var id = fld(m, 'module_id') || fld(m, 'id');
      if (!id) return;
      out.push({ id: id, name: fld(m, 'name') || '(未命名模块)' });
    });
    return out;
  }
  function nodesList() { return D().active || []; }
  function nodeLabelOf(n) { return (fld(n, 'number') ? fld(n, 'number') + ' ' : '') + (fld(n, 'title') || ''); }
  function moduleNameOf(id) {
    var hit = modulesList().filter(function (m) { return String(m.id) === String(id); })[0];
    return hit ? hit.name : '';
  }
  function optionsHtml(items, selected) {
    return items.map(function (it) {
      return '<option value="' + esc(it.id) + '"' + (String(it.id) === String(selected) ? ' selected' : '') + '>' + esc(it.label) + '</option>';
    }).join('');
  }
  function moduleOptionsHtml(selected) {
    return optionsHtml(modulesList().map(function (m) { return { id: m.id, label: m.name }; }), selected);
  }
  function nodeOptionsHtml(selected, moduleId) {
    var items = nodesList().filter(function (n) {
      if (!moduleId) return true;
      var mid = fld(n, 'module_id');
      return !mid || String(mid) === String(moduleId);
    }).map(function (n) { return { id: fld(n, 'id'), label: nodeLabelOf(n) }; });
    return optionsHtml(items, selected);
  }
  function parser() { return window.TemplateParser || window.Parser || null; }
  function nowStamp() { return new Date().toISOString(); }


  /* ============================================================
   * A · M8-F09 原始资料转目录
   * 资料正文按模板解析 → 预览拆出节点 → 建节点 → 挂血缘（原资料正文一字不改）
   * ============================================================ */
  function materialIdOf(card) {
    if (!card) return '';
    var c = q('.zf-mat-count[data-zf-mat-count]', card);
    if (c) return c.getAttribute('data-zf-mat-count') || '';
    var p = q('[data-zf-mat-panel]', card);
    if (p) return p.getAttribute('data-zf-mat-panel') || '';
    var o = q('[data-zf-material-open]', card);
    if (o) return o.getAttribute('data-zf-material-open') || '';
    var r = q('[data-reveal-material]', card);
    if (r) return r.getAttribute('data-reveal-material') || '';
    return '';
  }
  function matById(mid) {
    var list = D().materials || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && String(fld(list[i], 'id')) === String(mid)) return list[i];
    }
    return null;
  }
  function matBodyOf(m) {
    if (!m) return '';
    var b = fld(m, 'body');
    if (b == null) b = fld(m, 'content_masked');
    if (b == null) b = fld(m, 'content');
    return String(b == null ? '' : b);
  }
  function ensureMatButtons() {
    qa('#resourceView .resource-card').forEach(function (card) {
      if (q('.zf-b86-split-btn', card)) return;
      var mid = materialIdOf(card);
      if (!mid) return;
      var copy = q('.resource-copy', card) || card;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'text-link zf-b86-split-btn';
      b.setAttribute('data-b86-act', 'mat-split');
      b.setAttribute('data-b86-mid', mid);
      b.textContent = '按模板拆分为知识目录';
      b.style.cssText = 'margin-top:6px;font-size:12px';
      copy.appendChild(b);
    });
  }
  function parseMatBody(mid) {
    var m = matById(mid);
    if (!m) return { err: '找不到这份资料（可能已被清理），请刷新后重试。' };
    var body = matBodyOf(m);
    if (!body.trim()) {
      return { err: fld(m, 'is_sensitive') ? '这条资料含敏感内容，正文已遮蔽，需要先揭示正文才能按模板拆分。' : '这条资料没有正文，无法按模板拆分。' };
    }
    var P = parser();
    if (!P || !P.parseTemplate) return { err: '模板解析器未加载，无法按模板拆分。' };
    var parsed = P.parseTemplate(body, {});
    if (!parsed || !parsed.nodes || !parsed.nodes.length) {
      return { err: '这份正文里没解析出任何节点（模板只认 # 标题当节点），预览为空，没有写入任何节点。' };
    }
    return { m: m, body: body, parsed: parsed };
  }
  function previewRowsHtml(parsed) {
    var rows = parsed.nodes.map(function (n) {
      var lv = n.level || 1;
      return '<tr><td style="padding:4px 6px;border-bottom:1px solid var(--line)">' + esc(n.number || '') + '</td>' +
        '<td style="padding:4px 6px;border-bottom:1px solid var(--line)">' + esc(n.title || '') + '</td>' +
        '<td style="padding:4px 6px;border-bottom:1px solid var(--line)">L' + esc(lv) + '</td>' +
        '<td style="padding:4px 6px;border-bottom:1px solid var(--line)">' + esc(n.blocks ? n.blocks.length : 0) + ' 块</td></tr>';
    }).join('');
    return '<table style="width:100%;border-collapse:collapse;font-size:12px">' +
      '<tr><th style="text-align:left;padding:4px 6px">编号</th><th style="text-align:left;padding:4px 6px">标题</th>' +
      '<th style="text-align:left;padding:4px 6px">层级</th><th style="text-align:left;padding:4px 6px">正文</th></tr>' + rows + '</table>';
  }
  function openMatSplit(mid, bodyOverride) {
    var r = bodyOverride ? { m: matById(mid), body: bodyOverride, parsed: null } : parseMatBody(mid);
    if (bodyOverride) {
      var P0 = parser();
      if (!P0 || !P0.parseTemplate) { r = { err: '模板解析器未加载，无法按模板拆分。' }; }
      else {
        r.parsed = P0.parseTemplate(bodyOverride, {});
        if (!r.parsed || !r.parsed.nodes || !r.parsed.nodes.length) {
          r = { err: '揭示后的正文里没解析出任何节点（模板只认 # 标题当节点），未写入任何节点。' };
        }
      }
    }
    if (r.err) {
      var sens = r.err.indexOf('敏感') >= 0;
      UopenModal('zfB86Split', '按模板拆分为知识目录',
        '<p class="zfmod-note">' + esc(r.err) + '</p>' +
        (sens ? '<button type="button" class="zfmod-btn primary" data-b86-act="mat-reveal" data-b86-mid="' + esc(mid) + '">揭示正文并继续</button>' : ''));
      return;
    }
    var mods = modulesList();
    if (!mods.length) { toast('还没有可用模块，先建一个模块再拆资料'); return; }
    var defMod = (D().current && D().current.moduleId) || mods[0].id;
    state.split = { mid: mid, title: fld(r.m, 'title'), parsed: r.parsed, moduleId: defMod, parentId: '' };
    var body = '<p class="zfmod-note">资料《<b>' + esc(state.split.title) + '</b>》按模板解析出 <b>' + r.parsed.nodes.length +
      '</b> 个节点。确认后按这份清单建节点并挂上「拆出来源」血缘；<b>原资料正文不会被改动</b>。</p>' +
      '<div style="max-height:40vh;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:6px">' + previewRowsHtml(r.parsed) + '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<label style="flex:1;min-width:180px">目标模块<br><select id="zfB86SplitMod" style="width:100%">' + moduleOptionsHtml(defMod) + '</select></label>' +
      '<label style="flex:1;min-width:180px">挂到父节点<br><select id="zfB86SplitParent" style="width:100%"><option value="">模块根</option>' +
      nodeOptionsHtml('', defMod) + '</select></label></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      '<button type="button" class="zfmod-btn" data-b86-act="split-cancel">取消</button>' +
      '<button type="button" class="zfmod-btn primary" data-b86-act="split-confirm">确认拆出 ' + r.parsed.nodes.length + ' 个节点</button></div>';
    UopenModal('zfB86Split', '按模板拆分为知识目录', body);
    var ms = q('#zfB86SplitMod');
    if (ms) {
      ms.addEventListener('change', function () {
        state.split.moduleId = ms.value;
        var ps = q('#zfB86SplitParent');
        if (ps) ps.innerHTML = '<option value="">模块根</option>' + nodeOptionsHtml('', ms.value);
      });
    }
    var ps2 = q('#zfB86SplitParent');
    if (ps2) ps2.addEventListener('change', function () { state.split.parentId = ps2.value || ''; });
  }
  function nodeIdOf(r) {
    if (!r) return '';
    var n = r.node || r.data || r;
    return fld(n, 'id') || '';
  }
  function doMatSplit(btn) {
    if (!state.split) { toast('预览已失效，请重新点开拆分'); return; }
    if (btn) { btn.disabled = true; btn.textContent = '正在拆出…'; }
    var sp = state.split;
    var parsed = sp.parsed;
    var moduleId = sp.moduleId;
    var parentId = sp.parentId || null;
    /* 同模块内编号已占用的行不硬塞编号，避免服务端撞号 */
    var usedNum = {};
    nodesList().forEach(function (n) {
      if (String(fld(n, 'module_id')) !== String(moduleId)) return;
      var num = fld(n, 'number');
      if (num) usedNum[String(num)] = true;
    });
    var created = [], failed = [], idByTmp = {};
    var chain = Promise.resolve();
    parsed.nodes.forEach(function (n) {
      chain = chain.then(function () {
        var pid = parentId;
        if (n.parentTmp && idByTmp[n.parentTmp]) pid = idByTmp[n.parentTmp];
        var num = n.number && !usedNum[String(n.number)] ? n.number : null;
        if (num) usedNum[String(num)] = true;
        return API().createNode({ moduleId: moduleId, parentId: pid, number: num, title: n.title || '(未命名)', status: '未整理' })
          .then(function (r) {
            var nid = nodeIdOf(r);
            if (!nid) throw new Error('建节点没有返回节点标识');
            idByTmp[n.tmp] = nid;
            created.push({ id: nid, number: n.number || '', title: n.title || '', tmp: n.tmp });
            var blocks = n.blocks || [];
            var bc = Promise.resolve();
            blocks.forEach(function (b) {
              bc = bc.then(function () {
                return API().createBlock(nid, { type: BLOCK_TYPE, title: b.title || null, content: b.content || '' })
                  .catch(function (e) { failed.push({ title: n.title, why: '正文块写入失败：' + errText(e) }); });
              });
            });
            return bc;
          })
          .catch(function (e) {
            failed.push({ title: (n.number ? n.number + ' ' : '') + (n.title || ''), why: errText(e) });
          });
      });
    });
    chain.then(function () {
      var ids = created.map(function (c) { return c.id; });
      if (!ids.length) {
        showSplitResult(sp, [], failed, '没有建成任何节点，原资料未改动。');
        return;
      }
      return API().materialSplit(sp.mid, ids, false).then(function () {
        showSplitResult(sp, created, failed, '已挂上「拆出来源」血缘（material_links）。');
      }).catch(function (e) {
        if (isMissingFn(e)) {
          /* 库里没有 fn_material_split：退回到逐条 fn_material_link（同一张血缘表） */
          var c2 = Promise.resolve();
          ids.forEach(function (id) {
            c2 = c2.then(function () {
              return API().materialLink(sp.mid, id, 'derived', 'M8-F09 按模板拆分')
                .catch(function (e2) { failed.push({ title: id, why: '血缘写入失败：' + errText(e2) }); });
            });
          });
          return c2.then(function () {
            showSplitResult(sp, created, failed, '库里缺 fn_material_split，已逐条用 fn_material_link 挂血缘（功能等价，需总调度补 SQL 才是一等公民）。');
          });
        }
        failed.push({ title: '（血缘）', why: errText(e) });
        showSplitResult(sp, created, failed, '节点已建，血缘挂载失败——原资料正文未改动。');
      });
    }).catch(function (e) {
      failed.push({ title: '（批次）', why: errText(e) });
      showSplitResult(sp, created, failed, '过程出错，已建节点见下表。');
    }).then(function () {
      try { api().refresh(); } catch (e) { console.error(e); }
    });
  }
  function showSplitResult(sp, created, failed, note) {
    state.stat.splitPreview = sp && sp.parsed ? sp.parsed.nodes.length : 0;
    state.stat.splitCreated = created.length;
    var listHtml = created.map(function (c) {
      return '<li style="font-size:12px">' + (c.number ? esc(c.number) + ' ' : '') + esc(c.title) +
        ' <span style="color:var(--muted,#6b7280)">（' + esc(String(c.id).slice(0, 8)) + '）</span></li>';
    }).join('');
    var failHtml = (failed && failed.length)
      ? '<p class="zfmod-note" style="color:#b91c1c">有 ' + failed.length + ' 行没成功：' + esc(failed.map(function (f) { return (f.title || '') + ' → ' + f.why; }).join('；')) + '</p>'
      : '';
    var same = created.length === state.stat.splitPreview;
    UopenModal('zfB86SplitResult', '拆分结果',
      '<p>预览 <b>' + state.stat.splitPreview + '</b> 个节点，实际拆出 <b>' + created.length + '</b> 个 —— ' +
      (same ? '<b style="color:#15803d">与预览一致 ✓</b>' : '<b style="color:#b91c1c">与预览不一致 ✗</b>') + '</p>' +
      '<p class="zfmod-note">' + esc(note || '') + ' 原资料正文<b>原样保留</b>（未做任何改写）。拆出节点清单：</p>' +
      (listHtml ? '<ul style="margin:0;padding-left:18px">' + listHtml + '</ul>' : '<p class="zfmod-note">（空）</p>') +
      failHtml +
      '<div style="display:flex;justify-content:flex-end"><button type="button" class="zfmod-btn primary" data-b86-act="split-result-close">知道了</button></div>');
  }


  /* ============================================================
   * B · M8-F10 收件箱老化与分流
   * 首页面板显示「超过 30 天未处理」的收件箱条目，点开可批量转资料 / 转节点
   * ============================================================ */
  function pendingItems() { return D().pending || []; }
  function agingItems() {
    var out = [];
    pendingItems().forEach(function (it) {
      if (!it) return;
      if (fld(it, 'deleted_at')) return;
      if (fld(it, 'handled_as')) return;
      var st = fld(it, 'source_type');
      if (st && String(st) !== 'inbox') return;
      var age = daysSince(fld(it, 'created_at'));
      if (age == null || age <= AGING_DAYS) return;
      out.push({ item: it, id: fld(it, 'id'), text: String(fld(it, 'text') || ''), age: age, created: fld(it, 'created_at') });
    });
    out.sort(function (a, b) { return b.age - a.age; });
    return out;
  }
  function agingTitle(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t) return '(无标题条目)';
    return t.length > 42 ? t.slice(0, 42) + '…' : t;
  }
  function ensureAgingPanel() {
    var host = q('#page-dashboard');
    if (!host) return null;
    var box = q('#zfB86Aging');
    var list = agingItems();
    if (!box) {
      box = document.createElement('section');
      box.className = 'panel zf-b86-aging';
      box.id = 'zfB86Aging';
      var anchor = q('#page-dashboard .dashboard-grid') || q('#page-dashboard .stats-grid');
      if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(box, anchor);
      else host.appendChild(box);
    }
    var oldest = list.length ? list[0].age : 0;
    var __b86h2 = '<div class="section-head"><div class="section-title"><h2>收件箱老化提醒</h2>' +
      '<small>超过 ' + AGING_DAYS + ' 天没处理的收件箱条目</small></div></div>' +
      '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
      '<button type="button" class="zf-b86-aging-count" data-b86-act="aging-open" style="font-size:20px;font-weight:600;' +
      'background:var(--surface-2,#f3f4f6);border:1px solid var(--line,#e5e7eb);border-radius:10px;padding:4px 12px;cursor:pointer">' +
      list.length + ' 条</button>' +
      '<span style="font-size:13px;color:var(--muted,#6b7280)">' +
      (list.length ? '点开可批量转资料或转节点' : '目前没有老化条目') +
      (oldest ? ' · 最老的一条已放 ' + oldest + ' 天' : '') + '</span></div>';
    setBoxHtml(box, __b86h2);
    return box;
  }
  function openAgingModal() {
    var list = agingItems();
    if (!list.length) {
      UopenModal('zfB86AgingModal', '收件箱老化条目',
        '<p class="zfmod-note">当前没有超过 ' + AGING_DAYS + ' 天未处理的收件箱条目。</p>' +
        '<div style="display:flex;justify-content:flex-end"><button type="button" class="zfmod-btn primary" data-b86-act="aging-close">知道了</button></div>');
      return;
    }
    var mods = modulesList();
    var defMod = (D().current && D().current.moduleId) || (mods[0] && mods[0].id) || '';
    state.aging = { picked: {} };
    var rows = list.map(function (a, i) {
      return '<label style="display:flex;gap:8px;align-items:flex-start;padding:6px 0;border-bottom:1px solid var(--line,#e5e7eb)">' +
        '<input type="checkbox" class="zf-b86-aging-ck" data-b86-ck="' + esc(a.id) + '" checked style="margin-top:3px">' +
        '<span style="flex:1"><span style="font-size:13px">' + esc(agingTitle(a.text)) + '</span>' +
        '<br><small style="color:var(--muted,#6b7280)">已放 ' + a.age + ' 天 · 入库 ' + esc(dateStr(a.created)) + '</small></span></label>';
    }).join('');
    var body = '<p class="zfmod-note">共 <b>' + list.length + '</b> 条超过 ' + AGING_DAYS + ' 天的收件箱条目。勾选后批量分流：' +
      '转资料＝原文进资料库（正文不改写），转节点＝在目标模块下建节点并把原文写进「原大纲」区块。</p>' +
      '<div style="display:flex;gap:8px;margin-bottom:6px">' +
      '<button type="button" class="zfmod-btn" data-b86-act="aging-all">全选</button>' +
      '<button type="button" class="zfmod-btn" data-b86-act="aging-none">取消全选</button></div>' +
      '<div style="max-height:44vh;overflow:auto;border:1px solid var(--line,#e5e7eb);border-radius:8px;padding:8px">' + rows + '</div>' +
      '<label style="display:block">转节点时的目标模块<br><select id="zfB86AgingMod" style="width:100%">' + moduleOptionsHtml(defMod) + '</select></label>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      '<button type="button" class="zfmod-btn" data-b86-act="aging-to-material">批量转为资料</button>' +
      '<button type="button" class="zfmod-btn primary" data-b86-act="aging-to-node">批量转为节点</button></div>';
    UopenModal('zfB86AgingModal', '收件箱老化条目（' + list.length + '）', body);
    state.stat.agingBefore = list.length;
  }
  function pickedAging() {
    return qa('#zfB86AgingModal .zf-b86-aging-ck').filter(function (el) { return el.checked; })
      .map(function (el) { return el.getAttribute('data-b86-ck'); });
  }
  function doAgingBatch(kind, btn) {
    var ids = pickedAging();
    if (!ids.length) { toast('没有勾选任何条目'); return; }
    var list = agingItems().filter(function (a) { return ids.indexOf(String(a.id)) >= 0; });
    if (btn) { btn.disabled = true; btn.textContent = '处理中…'; }
    var modSel = q('#zfB86AgingMod');
    var moduleId = modSel ? modSel.value : ((D().current && D().current.moduleId) || '');
    var done = 0, errs = [];
    var chain = Promise.resolve();
    list.forEach(function (a) {
      chain = chain.then(function () {
        if (kind === 'material') {
          return API().materialAdd(agingTitle(a.text), a.text, false, 'doc')
            .then(function () { return API().resolvePending({ id: a.id }); })
            .then(function () { done++; })
            .catch(function (e) { errs.push(agingTitle(a.text) + ' → ' + errText(e)); });
        }
        return API().createNode({ moduleId: moduleId, title: agingTitle(a.text), status: '未整理' })
          .then(function (r) {
            var nid = nodeIdOf(r);
            if (!nid) throw new Error('建节点没有返回节点标识');
            return API().createBlock(nid, { type: BLOCK_TYPE, title: null, content: a.text })
              .then(function () { return API().resolvePending({ id: a.id }); })
              .then(function () { done++; })
              .catch(function (e) { errs.push(agingTitle(a.text) + ' → ' + errText(e)); });
          })
          .catch(function (e) { errs.push(agingTitle(a.text) + ' → ' + errText(e)); });
      });
    });
    chain.then(function () {
      /* 计数即时减少：先把本次处理掉的条目从本地视图里去掉，面板立刻重画 */
      var handled = {};
      list.forEach(function (a) { handled[String(a.id)] = true; });
      var d = D();
      if (Array.isArray(d.pending)) {
        d.pending = d.pending.filter(function (it) { return !handled[String(fld(it, 'id'))]; });
      }
      ensureAgingPanel();
      state.stat.agingAfter = agingItems().length;
      Uclose('zfB86AgingModal');
      var msg = '已处理 ' + done + ' 条' + (errs.length ? '，' + errs.length + ' 条失败：' + errs.slice(0, 2).join('；') : '');
      toast(msg);
      try { api().refresh(); } catch (e) { console.error(e); }
    });
  }


  /* ============================================================
   * C · M9-F13 逐节点策略覆盖
   * 全局策略只作默认值；逐条预览里每行可单独改策略，写入时按行生效（b84 按单行策略分批）
   * ============================================================ */
  var STRAT_LABEL = { append: '追加（不改写）', fill: '填补（只补空）', replace: '替换' };
  function opKey(o) {
    if (!o) return '';
    return (fld(o, 'number') ? fld(o, 'number') + ' ' : '') + (fld(o, 'title') || '');
  }
  function stripMode(txt) {
    return String(txt || '').replace(/（(新建|更新)）\s*$/, '').trim();
  }
  function rowKeyOf(tr) {
    if (!tr) return '';
    var td = q('td', tr);
    return stripMode(td ? td.textContent : '');
  }
  function importText() { var el = q('#importText'); return el ? String(el.value || '') : ''; }
  function importDigest() {
    var t = importText();
    var P = parser();
    if (P && P.hash) { try { return String(P.hash(t)); } catch (e) { /* 哈希不可用就退化成长度+前缀 */ } }
    return t.length + ':' + t.slice(0, 64);
  }
  /* 全局默认策略：与 app.js zoImportStrategyNow()、b84 readStrategy(sw) 同口径
     （含 BUG-089：关闭「替换模板涉及的区块」→ 强制 append） */
  function globalStrategy() {
    var active = q('#strategyOptions .strategy-option.active');
    var tx = active ? String(active.textContent || '') : '';
    var st = /填补/.test(tx) ? 'fill' : /替换/.test(tx) ? 'replace' : 'append';
    var sw = qa('#importPreview .side-effect .switch-row input[type="checkbox"]');
    if (sw.length) {
      var replaceBlocks = sw[1] ? !!sw[1].checked : false;   /* b84 readStrategy 同解：第 2 个开关＝替换区块 */
      if (!replaceBlocks) st = 'append';
    }
    return st;
  }
  /* 换了一次导入文本 → 上一轮的逐行例外全部作废（例外不跨导入串味） */
  function stateRecs() {
    if (state.strategy.digest && state.strategy.digest === importDigest()) return state.strategy;
    return { byIndex: {}, byKey: {}, digest: '' };
  }
  function captureStrategy(e) {
    var el = e && e.target;
    if (!el || !el.getAttribute) return;
    var attr = el.getAttribute('data-zf-plan-strategy');
    if (attr == null) return;
    var idx = parseInt(attr, 10);
    if (isNaN(idx)) return;
    var tr = el.closest ? el.closest('tr[data-zf-plan-row]') : null;
    var key = rowKeyOf(tr);
    var digest = importDigest();
    if (state.strategy.digest && state.strategy.digest !== digest) {
      state.strategy.byIndex = {};
      state.strategy.byKey = {};
    }
    state.strategy.digest = digest;
    state.strategy.byIndex[String(idx)] = { strategy: el.value, key: key, index: idx };
    if (key) state.strategy.byKey[key] = { strategy: el.value, index: idx };
    renderStrategyPanel();
  }
  /* 例外汇总（M9-F13 口径）：一行算「例外」当且仅当它的策略确实不同于全局默认，
     并且这一行被用户明确改过（或与渲染基线不同）。
     没动过的行永远跟随全局默认 —— 全局默认改一次，未动过的行整体跟随，不被行里的旧值锁死。 */
  function exceptionList() {
    var out = [];
    var st = stateRecs();
    var g = globalStrategy();
    qa('#zfPlanEditor select[data-zf-plan-strategy]').forEach(function (sel) {
      var idx = parseInt(sel.getAttribute('data-zf-plan-strategy'), 10);
      if (isNaN(idx)) return;
      var tr = sel.closest ? sel.closest('tr[data-zf-plan-row]') : null;
      var key = rowKeyOf(tr);
      var rec = st.byIndex[String(idx)] || (key ? st.byKey[key] : null);
      var touched = !!rec;
      var cur = String(sel.value || '');
      var base = (sel.defaultValue != null && sel.defaultValue !== '') ? String(sel.defaultValue) : null;
      /* DOM 被重绘过时（用户改的是 state 里的值），以 state 记录为准 */
      var value = (touched && rec.strategy) ? String(rec.strategy) : cur;
      if (!STRAT_LABEL[value]) return;
      if (value === g) return;                 /* 与默认一致 → 不是例外 */
      var differs = (base != null && cur !== base);
      if (!touched && !differs) return;        /* 没动过 → 不是例外 */
      out.push({ index: idx, key: key, strategy: value, global: g, touched: touched, base: base });
    });
    return out;
  }
  function exceptionMap() {
    var list = exceptionList();
    var byIndex = {}, byKey = {}, keyCount = {};
    list.forEach(function (e) {
      byIndex[String(e.index)] = e;
      if (e.key) { byKey[e.key] = e; keyCount[e.key] = (keyCount[e.key] || 0) + 1; }
    });
    return { list: list, byIndex: byIndex, byKey: byKey, keyCount: keyCount };
  }
  /* 全局默认变了 → 未改过的行整体跟随；例外行保持自己指定的策略 */
  function syncUntouchedToGlobal() {
    var g = globalStrategy();
    var st = stateRecs();
    qa('#zfPlanEditor select[data-zf-plan-strategy]').forEach(function (sel) {
      var idx = parseInt(sel.getAttribute('data-zf-plan-strategy'), 10);
      if (isNaN(idx)) return;
      var tr = sel.closest ? sel.closest('tr[data-zf-plan-row]') : null;
      var key = rowKeyOf(tr);
      var rec = st.byIndex[String(idx)] || (key ? st.byKey[key] : null);
      if (rec && rec.strategy) return;        /* 例外行不动 */
      if (sel.value === g) return;
      sel.value = g;                          /* 不派发 change：不算「用户改动」 */
    });
  }
  function ensureStrategyPanel() {
    var host = q('#importPreview');
    if (!host) return null;
    var box = q('#zfB86Strategy');
    if (box) return box;
    box = document.createElement('div');
    box.id = 'zfB86Strategy';
    box.className = 'panel';
    box.style.cssText = 'margin:12px 0;font-size:12px;line-height:1.7';
    var editor = q('#zfPlanEditor', host);
    if (editor && editor.parentNode) editor.parentNode.insertBefore(box, editor.nextSibling);
    else host.appendChild(box);
    return box;
  }
  function renderStrategyPanel() {
    var box = ensureStrategyPanel();
    if (!box) return;
    var g = globalStrategy();
    var map = exceptionMap();
    var n = map.list.length;
    var head = '<div class="section-head"><div class="section-title"><h3>逐节点策略覆盖（M9-F13）</h3>' +
      '<small>全局策略只作默认值；个别节点可在「逐条预览」里单独指定（例外）</small></div></div>' +
      '<div>全局默认：<b>' + esc(STRAT_LABEL[g] || g) + '</b> ｜ 逐节点例外：<b>' + n + '</b> 行</div>';
    if (!n) {
      setBoxHtml(box, head + '<div style="color:var(--muted,#6b7280)">' +
        '（在「逐条预览」表的「策略」列改一行，这里就会列出来；没改的行跟随全局默认）</div>');
      return;
    }
    var items = map.list.map(function (e) {
      return '<li style="font-size:12px">第 ' + (e.index + 1) + ' 行 · ' + esc(e.key || '(未命名行)') +
        ' → <b>' + esc(STRAT_LABEL[e.strategy] || e.strategy) + '</b>' +
        (e.touched ? '' : '（在预览里直接改的）') + '</li>';
    }).join('');
    setBoxHtml(box, head +
      '<ul style="margin:6px 0 0;padding-left:18px">' + items + '</ul>' +
      '<div style="color:var(--muted,#6b7280);margin-top:4px">确认写入时按策略分批提交：例外行单独成批（该批策略＝例外策略），其余行按全局默认成批。</div>');
  }
  /* 预览重出后（DOM 重建），把用户设过的例外策略回填到对应行，让例外在预览里仍然看得见 */
  function applyOverridesToDom() {
    var st = stateRecs();
    var same = st.digest && st.digest === importDigest();
    if (!same) return 0;
    var n = 0;
    qa('#zfPlanEditor select[data-zf-plan-strategy]').forEach(function (sel) {
      var idx = parseInt(sel.getAttribute('data-zf-plan-strategy'), 10);
      if (isNaN(idx)) return;
      var tr = sel.closest ? sel.closest('tr[data-zf-plan-row]') : null;
      var key = rowKeyOf(tr);
      var rec = st.byIndex[String(idx)] || (key ? st.byKey[key] : null);
      if (!rec || !rec.strategy) return;
      if (sel.value === rec.strategy) return;
      sel.value = rec.strategy;
      n++;
    });
    return n;
  }
  /* b84 写库前的钩子：把「逐节点例外」写回本次 plan。
     服务端 fn_apply_import 只认整批策略（p_plan->>'strategy'），所以例外行由 b84 的 splitPlans
     拆成独立批次、每批带自己的策略提交 —— 这里负责把例外正确落到对应行上。
     匹配口径：先按文本键（编号＋标题，唯一时）匹配，键对不上再按行序兜底（且仅当行数一致）。 */
  window.ZF_B86_APPLY_PLAN_OVERRIDES = function (plan) {
    if (!plan || !plan.nodeOps) return [];
    var map = exceptionMap();
    var ops = plan.nodeOps;
    if (!map.list.length) { plan.__b86Strategy = []; return []; }
    var domRows = qa('#zfPlanEditor select[data-zf-plan-strategy]').length;
    var sameLen = domRows === ops.length;
    var applied = [];
    ops.forEach(function (o, i) {
      var key = opKey(o);
      var rec = null, by = '';
      if (key && map.keyCount[key] === 1) { rec = map.byKey[key]; by = 'key'; }
      if (!rec && sameLen) { rec = map.byIndex[String(i)]; by = 'index'; }
      if (!rec || !rec.strategy) return;
      if (!STRAT_LABEL[rec.strategy]) return;   /* 只认 append / fill / replace 三种 */
      o.strategy = rec.strategy;
      applied.push({ index: i, key: key, rowKey: rec.key, strategy: rec.strategy, by: by });
    });
    plan.__b86Strategy = applied;
    return applied;
  };


  /* ============================================================
   * D · M9-F22 备份提醒与提前
   * 口径（本批次写定，勿改口径）：
   *  1) 备份时间 = 服务端 fn_stats.lastBackupAt 与本地 b86.backup.at 取「较晚者」；
   *     本地值在每次成功备份后落一份（备份出口统一记账），服务端统计没跟上时也不会
   *     「刚备份完又弹」。fn_stats.lastBackupAt 是数据字典字段（见手册附录 A）。
   *  2) 超 7 天未备份 → 顶部提示一次；「知道了」按「上次备份时间戳」作周期键关掉本轮，
   *     本轮不再弹（下次备份后周期重置，再次超期才重新提示）。
   *  3) 首次导入成功后 → 主动建议先备份一次（一次性；备份后或确认后不再出现）。
   * ============================================================ */
  var BK_AT = 'b86.backup.at';
  var BK_DISMISS = 'b86.backup.dismiss';
  function backupDismissState() {
    var st = { overdueEpoch: null, firstImport: false };
    var raw = lsGet(BK_DISMISS, null);
    if (raw && typeof raw === 'object') {
      st.overdueEpoch = raw.overdueEpoch == null ? null : String(raw.overdueEpoch);
      st.firstImport = !!raw.firstImport;
      return st;
    }
    /* 兼容旧口径：老版本把 epoch 存成了字符串 */
    var legacy = lsGet('b86.backup.dismissed', null);
    if (legacy && typeof legacy !== 'object') st.overdueEpoch = String(legacy);
    return st;
  }
  function setBackupDismiss(st) {
    lsSet(BK_DISMISS, st || { overdueEpoch: null, firstImport: false });
  }
  function laterAt(a, b) {
    var ta = numTs(a), tb = numTs(b);
    if (!isFinite(ta)) return isFinite(tb) ? b : null;
    if (!isFinite(tb)) return a;
    return tb >= ta ? b : a;
  }
  function recordBackupAt(r) {
    var at = null;
    if (r) at = r.at || r.backupAt || r.backedUpAt || r.created_at || r.createdAt || null;
    if (!at) at = new Date().toISOString();
    lsSet(BK_AT, at);
    return at;
  }
  function backupInfo() {
    var st = D().stats || {};
    var serverAt = fld(st, 'lastBackupAt') || fld(st, 'last_backup_at') || null;
    var localAt = lsGet(BK_AT, null);
    var at = laterAt(serverAt, localAt);
    var days = daysSince(at);
    var d = D();
    var imported = !!((d.batches && d.batches.length) || state.backup.sawReceipt || lsGet('b86.importSeen', false));
    var hasContent = imported || !!(d.nodes && d.nodes.length) || !!(d.materials && d.materials.length) || !!(d.pending && d.pending.length);
    var epoch = at ? String(at) : 'never';
    var firstImport = imported && days == null;
    var overdue = days == null ? !!hasContent : days > BACKUP_DAYS;
    return {
      at: at, serverAt: serverAt, localAt: localAt, days: days, imported: imported,
      hasContent: !!hasContent, epoch: epoch, overdue: overdue, firstImport: firstImport
    };
  }
  function backupBannerText(info) {
    if (info.firstImport) {
      return '你已经导入过内容，但还没有做过一次完整备份。现在导一份（含清单与附件记录），后面误删误改都能回退。';
    }
    if (info.days == null) {
      return '还没有备份记录。备份一次（含清单与附件记录），后面的误删误改才有回退余地。';
    }
    return '距离上次备份已经 ' + info.days + ' 天（上次：' + dateStr(info.at) + '）。超过 ' + BACKUP_DAYS + ' 天不备份，误删或误改就难以回退。';
  }
  function ensureBackupBanner() {
    var host = q('.content') || document.body;
    if (!host) return null;
    var info = backupInfo();
    var d = backupDismissState();
    var box = q('#zfB86BackupBanner');
    var kind = '';
    if (info.firstImport && !d.firstImport) kind = 'first';        /* 首次导入建议：一次性 */
    else if (info.overdue && d.overdueEpoch !== info.epoch) kind = 'overdue';  /* 超 7 天：本轮一次 */
    if (!kind) { if (box) box.remove(); return null; }
    if (!box) {
      box = document.createElement('div');
      box.id = 'zfB86BackupBanner';
      box.className = 'zf-b86-banner';
      box.style.cssText = 'margin:0 0 12px;padding:10px 14px;border:1px solid #f59e0b;border-radius:10px;background:#fffbeb;' +
        'display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:13px;line-height:1.6';
      var anchor = q('.content .page');
      if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(box, anchor);
      else host.insertBefore(box, host.firstChild);
    }
    var __b86h5 = '<span style="flex:1;min-width:220px">⏰ ' + esc(backupBannerText(info)) + '</span>' +
      '<button type="button" class="zfmod-btn primary" data-b86-act="backup-now">现在备份</button>' +
      '<button type="button" class="zfmod-btn" data-b86-act="backup-dismiss">知道了</button>';
    setBoxHtml(box, __b86h5);
    return box;
  }
  function dismissBackup() {
    var info = backupInfo();
    var d = backupDismissState();
    if (info.firstImport && !d.firstImport) d.firstImport = true;   /* 首次建议只提一次 */
    d.overdueEpoch = info.epoch;     /* 本轮（以上次备份时间为准）不再弹 */
    setBackupDismiss(d);
    var box = q('#zfB86BackupBanner');
    if (box) box.remove();
    toast('已关闭本次备份提醒；下次备份后或超过 ' + BACKUP_DAYS + ' 天会重新提醒。');
  }
  /* 备份出口统一记账：b84 的「备份导出」按钮、b86 的提示条按钮都走 API.backupFull，
     包装一层把备份时间落到本地（服务端统计没跟上时也能正确重置计时）。 */
  function installBackupWatcher() {
    var A = (ZM.api && ZM.api.API) || null;
    if (!A || typeof A.backupFull !== 'function') return false;
    if (A.backupFull.__b86watched) return true;
    var orig = A.backupFull;
    var wrapped = function () {
      var p;
      try { p = orig.apply(this, arguments); } catch (e) { return Promise.reject(e); }
      return Promise.resolve(p).then(function (r) {
        try {
          recordBackupAt(r);
          setBackupDismiss({ overdueEpoch: null, firstImport: false });   /* 新周期：清掉旧提醒键 */
        } catch (e) { console.error(e); }
        return r;
      });
    };
    try {
      wrapped.__b86watched = true;
      A.backupFull = wrapped;
    } catch (e) { console.error(e); return false; }
    return true;
  }
  function doBackupNow(btn) {
    if (btn) { btn.disabled = true; btn.textContent = '备份中…'; }
    API().backupFull('备份提醒 · 手动导出').then(function (r) {
      if (!r || !r.manifest || !r.payload) throw new Error('备份响应结构不完整（缺 manifest/payload）');
      var sv = (D().stats && D().stats.schemaVersion) || '';
      if (sv && r.manifest.schemaVersion == null) r.manifest.schemaVersion = sv;
      var stamp = new Date().toISOString().replace(/[:.]/g, '-');
      var blob = new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'zhifan-backup-full-' + stamp + '.json';
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      recordBackupAt(r);                 /* 备份时间本地落一份（双时钟的另一半） */
      setBackupDismiss({ overdueEpoch: null, firstImport: false });
      return api().refresh().then(function () {
        ensureBackupBanner();
        toast('完整备份已导出（' + ((r.manifest && r.manifest.tables) || []).length + ' 表清单），备份计时已重置。');
      });
    }).catch(function (e) {
      if (isMissingFn(e)) toast('完整备份未就绪：请先在数据库执行备份清单补丁（fn_backup_full），暂不提供旧版无清单备份');
      else toast('备份失败：' + errText(e));
    }).then(function () {
      if (btn) { btn.disabled = false; btn.textContent = '现在备份'; }
    });
  }
  function detectImportReceipt() {
    var rc = q('#zfB84Receipt');
    if (!rc) return;
    if (state.backup.sawReceipt) return;
    state.backup.sawReceipt = true;
    lsSet('b86.importSeen', true);
    ensureBackupBanner();
  }

  /* ---------------- 入口：点击分发 ---------------- */
  function setAgingCk(on) {
    qa('#zfB86AgingModal .zf-b86-aging-ck').forEach(function (el) { el.checked = !!on; });
  }
  function doMatReveal(mid) {
    API().revealMaterial(mid).then(function (r) {
      var body = typeof r === 'string' ? r : (fld(r, 'body') || fld(r, 'content') || '');
      if (!body) { toast('揭示接口没有回正文，请到资料库点「本次查看」复制正文后再拆'); return; }
      Uclose('zfB86Split');
      openMatSplit(mid, body);
    }).catch(function (e) {
      toast('揭示失败：' + errText(e));
    });
  }
  UonAct('b86', function (act, el) {
    try {
      switch (act) {
        case 'mat-split': openMatSplit(el.getAttribute('data-b86-mid')); break;
        case 'mat-reveal': doMatReveal(el.getAttribute('data-b86-mid')); break;
        case 'split-confirm': doMatSplit(el); break;
        case 'split-cancel': Uclose('zfB86Split'); break;
        case 'split-result-close': Uclose('zfB86SplitResult'); break;
        case 'aging-open': openAgingModal(); break;
        case 'aging-all': setAgingCk(true); break;
        case 'aging-none': setAgingCk(false); break;
        case 'aging-close': Uclose('zfB86AgingModal'); break;
        case 'aging-to-material': doAgingBatch('material', el); break;
        case 'aging-to-node': doAgingBatch('node', el); break;
        case 'backup-now': doBackupNow(el); break;
        case 'backup-dismiss': dismissBackup(); break;
        default: break;
      }
    } catch (err) { console.error('[mod-b86]', err); }
  });
  document.addEventListener('change', captureStrategy, true);
  /* 全局默认变了（点策略按钮 / 改副作用开关）→ 未改过的行整体跟随，例外行保持自己的策略 */
  function onGlobalStrategyMaybeChanged() {
    setTimeout(function () {
      try { syncUntouchedToGlobal(); renderStrategyPanel(); } catch (e) { console.error(e); }
    }, 0);
  }
  document.addEventListener('click', function (e) {
    var t = e && e.target && e.target.closest ? e.target.closest('#strategyOptions .strategy-option') : null;
    if (!t) return;
    onGlobalStrategyMaybeChanged();
  }, true);
  document.addEventListener('change', function (e) {
    var t = e && e.target;
    if (!t || !t.getAttribute || !t.getAttribute('type')) return;
    if (String(t.getAttribute('type')) !== 'checkbox') return;
    if (!t.closest || !t.closest('#importPreview .side-effect')) return;
    onGlobalStrategyMaybeChanged();   /* BUG-089：关掉「替换区块」→ 全局强制 append */
  }, true);

  /* ---------------- 巡检：按需注入，不重复挂 ---------------- */
  var lastSig = { strat: '', rows: -1 };
  var scanning = false;
  function scan() {
    if (scanning) return;
    scanning = true;
    try {
      ensureMatButtons();
      ensureAgingPanel();
      installBackupWatcher();
      var pv = q('#importPreview');
      if (pv) {
        var rows = qa('#zfPlanEditor tr[data-zf-plan-row]').length;
        if (rows && rows !== lastSig.rows) { lastSig.rows = rows; applyOverridesToDom(); }
        var ex = exceptionMap();
        var sig = rows + '|' + globalStrategy() + '|' + ex.list.map(function (e) {
          return e.index + ':' + e.strategy;
        }).join(',');
        if (sig !== lastSig.strat) { lastSig.strat = sig; renderStrategyPanel(); }
      }
      ensureBackupBanner();
      detectImportReceipt();
    } catch (e) { console.error('[mod-b86] scan', e); }
    finally { scanning = false; }
  }
  var timer = setInterval(scan, 1500);
  scan();
  if (window.MutationObserver) {
    try {
      new MutationObserver(function () { scan(); }).observe(document.body, { childList: true, subtree: true });
    } catch (e) { console.error(e); }
  }

  /* 调试/自检把手：只读状态，不做任何写入 */
  window.ZF_B86_INFO = {
    version: 'b86',
    agingItems: agingItems,
    backupInfo: backupInfo,
    backupDismissState: backupDismissState,
    exceptionMap: exceptionMap,
    globalStrategy: globalStrategy,
    state: state,
    applyOverrides: window.ZF_B86_APPLY_PLAN_OVERRIDES
  };
  ZM.define('b86', { init: function () { scan(); } });
})();
