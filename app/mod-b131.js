/* ============================================================
   批次一三一（mod-b131）：BUG-213 —— M7「题目级挂标签」补 UI 生产端
   ------------------------------------------------------------
   缺陷：M7「同类问题对比」空态文案让用户「先给问题加这个标签」，但题目行 / 题目详情页 /
        题目新增·编辑表单没有任何挂标签入口；库内 3 题 tags 全空 → m7TagPool 空池 →
        对比有消费端（批次127 已修并集补池）、无生产端，主路径对真实用户不可达。
   取证（线上真实库，测试账号）：v_interview_questions 3 行 tags 均为 []；
        fn_interview_tag_add 传 p_object_type='question' 已被接受（假 uuid 时只报
        「问题不存在或已删除」）→ 后端能力与 m7OpenTagModal(objType) 都已支持 question，
        缺的只是「题目表单侧的触发入口」。
   修法（只补生产端，不动消费端）：
     ① 运行时向「题目新增/编辑」弹窗 #zoIvModalQuestion 的 .modal-body 注入
        「标签 · 用于同类问题对比」多选块：标签来源 fn_tag_list（全库标签字典，唯一事实源，
        与标签库管理同源；读失败回退「在用标签」池 + 本题已挂标签），已挂标签预选，
        交互沿用 .zf-iv-chip / .zf-iv-chip.on 点选切换。
     ② 落库：包装 API.ivUpsertQuestion —— 原 upsert resolve 之后，按「选中 vs 弹窗打开时已有」
        的差量逐条调 fn_interview_tag_add / fn_interview_tag_detach('question', qid, name)，
        再把结果交还 app.js 的 m7SaveQuestion（其后 m7Load(true)+重绘时标签已在库）。
        新题（无 id）用 upsert 返回的 r.id 落标签；改字段+改标签一次保存同时生效。
     ③ 保存路径取证修正（原设想有误）：m7SaveSession 有「字段全无改动 → 没有改动，未提交」早退，
        但 m7SaveQuestion 没有这个分支——它总是把 5 个字段整体 upsert。因此题目侧
        「只改标签」也会正常调用 API.ivUpsertQuestion，只需包装这一个入口就能覆盖
        改字段 / 只改标签 / 新增题目三条路径，无需 window 捕获接管点击（少一层侵入、也不会
        在「问题正文为空被 app.js 拦下」时误把标签写进去）。
   兼容（硬约束）：
     - 不改 m7TagPool / m7OpenCmpPicker / fn_interview_compare —— BUG-200 闭环（5961067 的
       每次点击实时拉取 + 并集补池 + 拉取失败回退）逐字不动；本模块只让 tags 真正有值。
     - 不改 session 标签路径（批次119）：场次详情「+ 标签」仍走 m7OpenTagModal('session')。
     - 只碰 M7 面试域；index.html 冻结、app.js 仅注册表加一行。
   范围：只「给已有题目挂已有标签」；标签增删管理（rename/merge/delete）不在本批。
   降级：fn_tag_list 缺失（PGRST202/404）→ 只显示在用标签 + 已挂标签并如实提示；
        tag_add/detach 失败 → toast 明示「问题已保存，但部分标签写入失败：…」，不阻断主保存。
   ============================================================ */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-b131] 加载器未就绪，批次一三一放弃初始化'); return; }
  if (window.ZF_B131) return;

  var VER = 'b131';
  var BLOCK = 'b131-tagblock';

  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function A() { return ZM.api || {}; }
  function API() { return (ZM.api && ZM.api.API) || null; }
  function esc(s) { return ZM.u && ZM.u.esc ? ZM.u.esc(s) : String(s == null ? '' : s); }
  function toast(m) { try { if (ZM.api && ZM.api.toast) ZM.api.toast(m); } catch (e) {} }
  function m7() { return (window.ZF_M7 && window.ZF_M7._state) || null; }
  function errText(e) {
    if (!e) return '未知错误';
    var code = String(e.code || (e.body && e.body.code) || e.status || '');
    if (code === 'PGRST202' || code === 'PGRST404' || code === '404') return '接口未就绪（依赖 SQL 未执行）';
    if (code === '42501' || code === '401' || code === '403') return '没有权限或登录已失效';
    return String(e.message || e.hint || e.details || e).slice(0, 160);
  }
  function names(tags) {
    return (tags || []).map(function (t) { return String(t && t.name != null ? t.name : (t == null ? '' : t)).trim(); })
      .filter(function (n) { return !!n; });
  }
  function uniq(list) {
    var out = [];
    list.forEach(function (n) { if (n && out.indexOf(n) < 0) out.push(n); });
    return out;
  }

  /* 弹窗上下文：qid / 打开时已挂标签 / 当前选中 / 是否仍在该表单里 */
  var S = {
    active: false,
    qid: null,
    before: [],
    selected: [],
    busy: false,
    dict: null,          /* {ok:boolean, names:[], err:''} */
    dictBusy: null
  };

  /* ---------- 标签池 ---------- */
  function inUseNames() {
    var m = m7();
    if (!m) return [];
    var out = [];
    [m.sessions, m.questions].forEach(function (list) {
      (list || []).forEach(function (o) { names(o && o.tags).forEach(function (n) { out.push(n); }); });
    });
    return uniq(out);
  }

  function loadDict() {
    if (S.dict) return Promise.resolve(S.dict);
    if (S.dictBusy) return S.dictBusy;
    var api = API();
    if (!api || typeof api.call !== 'function') {
      S.dict = { ok: false, names: inUseNames(), err: '数据层未就绪' };
      return Promise.resolve(S.dict);
    }
    S.dictBusy = api.call('fn_tag_list', {}).then(function (r) {
      var items = (r && (r.items || r.tags)) || (Array.isArray(r) ? r : []);
      var ns = uniq(items.map(function (t) { return String((t && (t.name || t.tag)) || '').trim(); }).filter(Boolean));
      S.dict = { ok: true, names: ns };
      S.dictBusy = null;
      return S.dict;
    }).catch(function (e) {
      S.dictBusy = null;
      S.dict = { ok: false, names: inUseNames(), err: errText(e) };
      return S.dict;
    });
    return S.dictBusy;
  }

  /* ---------- 当前题已有标签（编辑态）/ 新题为空 ---------- */
  function currentTags(qid) {
    if (!qid) return [];
    var m = m7();
    if (!m) return [];
    var hit = null;
    if (m.question && String(m.question.id) === String(qid)) hit = m.question;
    if (!hit) {
      (m.questions || []).forEach(function (x) {
        if (!hit && x && String(x.id) === String(qid)) hit = x;
      });
    }
    return hit ? names(hit.tags) : [];
  }

  /* ---------- 差量：选中 vs 打开时已有 ---------- */
  function diffOf(before, want) {
    return {
      add: want.filter(function (n) { return before.indexOf(n) < 0; }),
      del: before.filter(function (n) { return want.indexOf(n) < 0; })
    };
  }
  function dirty() { var d = diffOf(S.before, S.selected); return !!(d.add.length || d.del.length); }

  /* 逐条落库（顺序执行，单条失败不阻断其余；返回失败明细供 toast） */
  function syncDiff(qid, before, want) {
    var api = API();
    var d = diffOf(before, want);
    var failed = [];
    if (!qid || (!d.add.length && !d.del.length) || !api) {
      return Promise.resolve({ add: d.add, del: d.del, failed: failed });
    }
    var chain = Promise.resolve();
    d.add.forEach(function (n) {
      chain = chain.then(function () {
        return api.ivTagAdd('question', qid, n).catch(function (e) {
          failed.push('挂「' + n + '」失败：' + errText(e));
        });
      });
    });
    d.del.forEach(function (n) {
      chain = chain.then(function () {
        return api.ivTagDetach('question', qid, n).catch(function (e) {
          failed.push('摘「' + n + '」失败：' + errText(e));
        });
      });
    });
    return chain.then(function () { return { add: d.add, del: d.del, failed: failed }; });
  }

  function tagMsg(res) {
    var parts = [];
    if (res.add.length) parts.push('新增 ' + res.add.length + '（' + res.add.join('、') + '）');
    if (res.del.length) parts.push('移除 ' + res.del.length + '（' + res.del.join('、') + '）');
    return '题目标签已保存：' + (parts.length ? parts.join('；') : '无变化');
  }

  /* ---------- 表单内标签块渲染 ---------- */
  function chip(n) {
    var on = S.selected.indexOf(n) >= 0;
    return '<button type="button" class="zf-iv-chip' + (on ? ' on' : '') + '"' +
      ' data-b131-tag="' + esc(n) + '" aria-pressed="' + (on ? 'true' : 'false') + '"' +
      ' title="' + (on ? '点一下摘掉这道题的「' + esc(n) + '」' : '点一下给这道题挂「' + esc(n) + '」') + '">' +
      esc(n) + (on ? ' ✓' : '') + '</button>';
  }

  function blockInner() {
    var d = diffOf(S.before, S.selected);
    var tone = (d.add.length || d.del.length) ? ' class="b131-state dirty"' : ' class="b131-state"';
    var stateLine = (d.add.length || d.del.length)
      ? ('待保存：新增 ' + d.add.length + ' / 移除 ' + d.del.length + '（点「保存修改」或「添加问题」写库）')
      : '与已挂标签一致';
    var hint = '<p class="zf-iv-formhint">点选切换，保存问题后写入该题；只改标签时直接点「保存修改」也会保存。标签字典与「标签库」同源，新增标签请到标签库或场次「+ 标签」。</p>';
    if (S.dict && !S.dict.ok) {
      hint = '<p class="zf-iv-formhint">标签库读取失败（' + esc(S.dict.err || '未知原因') + '），这里只显示在用标签与本题已挂标签。</p>';
    }
    if (!S.qid) {
      hint = '<p class="zf-iv-formhint">新题保存时会一并挂上所选标签。' + (S.dict && !S.dict.ok ? '（标签库读取失败：' + esc(S.dict.err || '未知原因') + '）' : '') + '</p>';
    }
    var chips;
    if (!S.dict) {
      chips = '<span class="zf-iv-badge b131-loading">正在加载标签库…</span>';
    } else {
      var pool = uniq([].concat((S.dict && S.dict.names) || [], inUseNames(), S.before));
      chips = pool.length ? pool.map(chip).join('') :
        '<span class="zf-iv-badge">标签库暂无标签，可先在「标签库」或场次「+ 标签」里建一个</span>';
    }
    return '<span>标签 · 用于「同类问题对比」（' + S.selected.length + ' 个已选）</span>' +
      '<div class="b131-chips">' + chips + '</div>' +
      '<div' + tone + '>' + stateLine + '</div>' + hint;
  }

  function paintBlock(wrap) {
    if (!wrap) return;
    wrap.innerHTML = blockInner();
  }

  /* ---------- 注入：弹窗懒创建 → .modal-body 内容重建 → 补块 ---------- */
  function inject(bd, body) {
    var m = m7();
    var ed = (m && m.edit) || null;
    if (!ed || ed.kind !== 'question') return;
    S.active = true;
    S.qid = ed.id || null;
    S.before = currentTags(S.qid);
    S.selected = S.before.slice();
    S.busy = false;

    var wrap = document.createElement('div');
    wrap.className = BLOCK + ' zf-iv-field';
    wrap.setAttribute('data-b131-block', '1');
    body.appendChild(wrap);
    wrap.addEventListener('click', function (e) {
      var t = e.target;
      var el = t && t.closest ? t.closest('[data-b131-tag]') : null;
      if (!el) return;
      var n = el.getAttribute('data-b131-tag') || '';
      if (!n) return;
      var i = S.selected.indexOf(n);
      if (i >= 0) S.selected.splice(i, 1); else S.selected.push(n);
      paintBlock(wrap);
    });
    paintBlock(wrap);
    loadDict().then(function () { if (wrap.parentNode) paintBlock(wrap); });
  }

  var tickTimer = null;
  function tick() {
    var bd = q('#zoIvModalQuestion');
    if (!bd || bd.hidden) { if (S.active) S.active = false; return; }
    var body = q('.modal-body', bd);
    if (!body || !q('#zoIvQQuestion', body)) { if (S.active) S.active = false; return; }
    if (q('.' + BLOCK, body)) return;
    inject(bd, body);
  }
  function schedule() {
    if (tickTimer) return;
    tickTimer = setTimeout(function () { tickTimer = null; try { tick(); } catch (e) { console.error('[b131] 注入失败', e); } }, 60);
  }

  /* ---------- 落库 ①：包装 ivUpsertQuestion（改字段 / 新题两条路径） ---------- */
  function wrapUpsert() {
    var api = API();
    if (!api || typeof api.ivUpsertQuestion !== 'function') return;
    if (api.ivUpsertQuestion.__b131) return;
    var orig = api.ivUpsertQuestion;
    var wrapped = function (p) {
      if (!S.active) return orig.apply(api, arguments);
      var before = S.before.slice();
      var want = S.selected.slice();
      var pid = p && p.id;
      return orig.apply(api, arguments).then(function (r) {
        var qid = (r && r.id) || pid;
        return syncDiff(qid, before, want).then(function (res) {
          S.before = want.slice();
          if (res.failed.length) toast('问题已保存，但部分标签写入失败：' + res.failed.join('；'));
          return r;
        });
      });
    };
    wrapped.__b131 = true;
    api.ivUpsertQuestion = wrapped;
  }

  /* ---------- 装配 ---------- */
  function style() {
    if (!ZM.u || !ZM.u.style) return;
    ZM.u.style('zf-b131-style',
      'body .b131-tagblock{margin-top:2px}' +
      'body .b131-tagblock .b131-chips{display:flex;flex-wrap:wrap;gap:6px;margin:3px 0 5px}' +
      'body .b131-tagblock .b131-state{font-size:11.5px;color:var(--muted,#7b8781)}' +
      'body .b131-tagblock .b131-state.dirty{color:var(--green,#1f6b4f)}');
  }

  function init() {
    try { style(); } catch (e) {}
    wrapUpsert();
    var host = document.body;
    if (!host || !window.MutationObserver) {
      window.addEventListener('DOMContentLoaded', function () { schedule(); }, { once: true });
      return;
    }
    new MutationObserver(schedule).observe(host, {
      childList: true, subtree: true, attributes: true, attributeFilter: ['hidden']
    });
    schedule();
  }

  window.ZF_B131 = {
    version: VER,
    state: S,
    inject: inject,
    paint: function () { qa('.' + BLOCK, q('#zoIvModalQuestion .modal-body') || document).forEach(paintBlock); }
  };

  ZM.define('b131', { init: init });
})();
