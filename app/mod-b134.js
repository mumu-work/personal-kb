/* ============================================================
   批次一三四（mod-b134）：M7-F01 单场面试档案两缺口补齐
   ------------------------------------------------------------
   缺口（批次124 质检盘点 + 用户决策 3A）：
     ① 面试场次没有统一「整场复盘总结」字段——现有复盘四项（关注点/亮点/薄弱点/匹配度）
        是四列独立短文本，缺一条「整场整体复盘」的多行长文入口；
     ② 标签只能在详情页「+ 标签」加，新建/编辑场次表单里没有标签字段。
   取证（线上真实库，测试账号 2033855837）：
     · v_interview_sessions 列集 = company/industry/position/round/happened_at/result/my_choice/
       review_focus/review_highlight/review_weak/review_fit/tags/... —— 无总结列，无预留 JSONB 列
       （基表 interview_sessions 同样只有上述列），故「复用现有列/JSONB」不成立，需新列；
     · fn_interview_upsert_session 对 p 里的未知键**静默忽略**（传 review_summary 返回 200、
       不报错、不落库）→ 前端先传该键不会破坏现有保存，但真正的入库要 SQL #41（列 + setter RPC）；
     · 缺视图/缺函数探测：GET 不存在的视图 → 404 PGRST205；调不存在的函数 → 404 PGRST202
       （与手册「缺 SQL 须探测降级」同一判据，401/42501 不算缺失）。
   修法（两条都走独立模块，index.html 冻结、app.js 只加注册表一行）：
     ① 向「新建/编辑面试场次」弹窗 #zoIvModalSession 的 .modal-body 注入：
        · 整场复盘总结 textarea（≤4000 字）；
        · 标签多选块（池取 fn_tag_list 全库字典，失败回退「在用标签 + 本场已挂标签」，
          交互沿用 .zf-iv-chip / .zf-iv-chip.on，与详情页「+ 标签」同一标签库）。
     ② 落库：
        · 总结 → 包装 API.ivUpsertSession（新建 / 改字段两条路径），upsert resolve 后调
          fn_interview_session_summary_set；列未就绪（PGRST205/PGRST202）时存本机缓存并明示，
          SQL 执行后再次保存即入库（打开表单时会把本机暂存值预填、提示「保存后入库」）；
        · 标签 → 复用详情页写入链路 fn_interview_tag_add / fn_interview_tag_detach('session')，
          按「打开表单时已有 vs 当前选中」差量逐条写，不新造存储。
     ③ 保存语义取证（沿用批次131 的修正）：m7SaveSession 有「字段全无改动 → 没有改动，未提交」
        早退，因此「只改总结 / 只改标签」不会进 ivUpsertSession。该分支用 window 捕获层拦截
        save-session 点击（app.js 分发器在 document，window 捕获更早）：仅在「编辑态 + 11 个
        档案字段逐字未变 + 总结或标签有差量 + 三个必填项合法」时自行完成总结/标签写入并关窗，
        其余情况一律放行给 app.js 原逻辑，不复刻它的校验与提示。
   兼容（硬约束）：
     - 详情页「+ 标签」(m7OpenTagModal / m7TagPool) 与批次119 session 标签路径逐字未动；
     - 批次131 题目级标签链路（mod-b131，包装 ivUpsertQuestion）未碰；
     - 复盘四卡（关注点/亮点/薄弱点/匹配度）读写逐字未动，本模块只在其下方追加一节。
   降级：SQL #41 未执行时总结只在本机 localStorage（键 zf.b134.session.summary.v1），
        详情页与表单都标注「本机暂存·未入库」，不假装已入库。
   ============================================================ */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-b134] 加载器未就绪，批次一三四放弃初始化'); return; }
  if (window.ZF_B134) return;

  var VER = 'b134';
  var MODAL = '#zoIvModalSession';
  var LS_KEY = 'zf.b134.session.summary.v1';
  var SUM_MAX = 4000;

  function q(s, r) { return (r || document).querySelector(s); }
  function A() { return ZM.api || {}; }
  function API() { return (ZM.api && ZM.api.API) || null; }
  function esc(s) { return ZM.u && ZM.u.esc ? ZM.u.esc(s) : String(s == null ? '' : s); }
  function toast(m) { try { if (ZM.api && ZM.api.toast) ZM.api.toast(m); } catch (e) {} }
  function m7() { return (window.ZF_M7 && window.ZF_M7._state) || null; }
  function codeOf(e) { return String((e && (e.code || (e.body && e.body.code) || e.status)) || ''); }
  function errText(e) {
    if (!e) return '未知错误';
    var c = codeOf(e);
    if (c === 'PGRST205' || c === '404') return '数据库结构未就绪（SQL #41 未执行）';
    if (c === 'PGRST202') return '接口未就绪（SQL #41 未执行）';
    if (c === '42501' || c === '401' || c === '403') return '没有权限或登录已失效';
    return String(e.message || e.detail || e.hint || e).slice(0, 160);
  }
  function names(tags) {
    return (tags || []).map(function (t) { return String(t && t.name != null ? t.name : (t == null ? '' : t)).trim(); })
      .filter(function (n) { return !!n; });
  }
  function uniq(list) {
    var out = [];
    (list || []).forEach(function (n) { if (n && out.indexOf(n) < 0) out.push(n); });
    return out;
  }

  /* 场次表单 11 个档案字段：DOM input id ↔ 入库键（与 m7SaveSession 的 v 对象逐项一致） */
  var FIELD_MAP = [
    ['SCompany', 'company'], ['SPosition', 'position'], ['SIndustry', 'industry'],
    ['SRound', 'round'], ['SHappened', 'happened_at'], ['SResult', 'result'],
    ['SChoice', 'my_choice'], ['SFocus', 'review_focus'], ['SHighlight', 'review_highlight'],
    ['SWeak', 'review_weak'], ['SFit', 'review_fit']
  ];

  var S = {
    active: false,
    sid: null,
    baseFields: {},
    baseSummary: '',
    baseTags: [],
    selTags: [],
    dict: null,          /* {ok, names, err} */
    dictBusy: null,
    ext: null,           /* {ok, rows:{id:summary}, err} —— SQL #41 就绪才有 */
    busy: false
  };

  /* ---------- 本机暂存（SQL 未执行时的降级落点） ---------- */
  function localAll() {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function localGet(sid) {
    if (!sid) return '';
    var all = localAll();
    return String(all[String(sid)] == null ? '' : all[String(sid)]);
  }
  function localSet(sid, text) {
    if (!sid) return;
    var all = localAll();
    var v = String(text == null ? '' : text);
    if (v.trim()) all[String(sid)] = v; else delete all[String(sid)];
    try { localStorage.setItem(LS_KEY, JSON.stringify(all)); } catch (e) {}
  }

  /* ---------- 服务端读取（v_interview_session_ext，SQL #41 新增的只读出口） ---------- */
  function extLoad(force) {
    if (S.ext && S.ext.ok !== null && !force) return Promise.resolve(S.ext);
    var api = API();
    if (!api || typeof api.read !== 'function') {
      S.ext = { ok: false, rows: {}, err: '数据层未就绪' };
      return Promise.resolve(S.ext);
    }
    return api.read('v_interview_session_ext', 'select=id,review_summary').then(function (rows) {
      var map = {};
      (rows || []).forEach(function (r) {
        if (r && r.id != null) map[String(r.id)] = String(r.review_summary == null ? '' : r.review_summary);
      });
      S.ext = { ok: true, rows: map, err: '' };
      return S.ext;
    }).catch(function (e) {
      S.ext = { ok: false, rows: {}, err: errText(e) };
      return S.ext;
    });
  }

  /* 服务端优先；服务端未就绪回退本机；返回 {text, local} */
  function summaryOf(sid) {
    if (!sid) return { text: '', local: false };
    if (S.ext && S.ext.ok) {
      var v = S.ext.rows[String(sid)];
      if (v != null && String(v).trim()) return { text: String(v), local: false };
      var lv = localGet(sid);
      return lv ? { text: lv, local: true } : { text: '', local: false };
    }
    var lt = localGet(sid);
    return { text: lt, local: !!lt };
  }

  /* ---------- 标签字典 ---------- */
  function inUseNames() {
    var m = m7();
    if (!m) return [];
    var out = [];
    [m.sessions, m.questions].forEach(function (list) {
      (list || []).forEach(function (o) { names(o && o.tags).forEach(function (n) { out.push(n); }); });
    });
    return uniq(out);
  }
  function loadDict(force) {
    if (S.dict && !force) return Promise.resolve(S.dict);
    if (!force && S.dictBusy) return S.dictBusy;
    var api = API();
    if (!api || typeof api.call !== 'function') {
      S.dict = { ok: false, names: inUseNames(), err: '数据层未就绪' };
      return Promise.resolve(S.dict);
    }
    S.dictBusy = api.call('fn_tag_list', {}).then(function (r) {
      var items = (r && (r.items || r.tags)) || (Array.isArray(r) ? r : []);
      S.dict = { ok: true, names: uniq(items.map(function (t) { return String((t && (t.name || t.tag)) || '').trim(); }).filter(Boolean)) };
      S.dictBusy = null;
      return S.dict;
    }).catch(function (e) {
      S.dictBusy = null;
      S.dict = { ok: false, names: inUseNames(), err: errText(e) };
      return S.dict;
    });
    return S.dictBusy;
  }

  /* ---------- 当前场次已挂标签 ---------- */
  function currentTags(sid) {
    if (!sid) return [];
    var m = m7();
    if (!m) return [];
    var hit = null;
    if (m.session && String(m.session.id) === String(sid)) hit = m.session;
    if (!hit) {
      (m.sessions || []).forEach(function (x) { if (!hit && x && String(x.id) === String(sid)) hit = x; });
    }
    return hit ? names(hit.tags) : [];
  }

  function tagDelta(before, want) {
    return {
      add: want.filter(function (n) { return before.indexOf(n) < 0; }),
      del: before.filter(function (n) { return want.indexOf(n) < 0; })
    };
  }

  /* ---------- 表单读值 ---------- */
  function readFields() {
    var out = {};
    FIELD_MAP.forEach(function (p) {
      var el = q('#zoIv' + p[0]);
      out[p[1]] = el ? String(el.value == null ? '' : el.value) : '';
    });
    return out;
  }
  function changedKeys(f) {
    return FIELD_MAP.map(function (p) { return p[1]; }).filter(function (k) {
      return String(f[k] == null ? '' : f[k]) !== String(S.baseFields[k] == null ? '' : S.baseFields[k]);
    });
  }
  function summaryNow() {
    var el = q('#zoIvSReviewSummary');
    return el ? String(el.value == null ? '' : el.value) : null;
  }

  /* ---------- 写入：总结 + 标签差量 ---------- */
  function writeAll(sid, summary, beforeTags, wantTags, opt) {
    var api = API();
    var failures = [];
    var chain = Promise.resolve();
    var sumLocal = false;
    if (summary != null && String(summary).trim() !== String(S.baseSummary || '').trim()) {
      var txt = String(summary).trim();
      if (txt.length > SUM_MAX) { failures.push('总结超长（' + txt.length + ' > ' + SUM_MAX + ' 字）未写入'); }
      else if (S.ext && S.ext.ok) {
        chain = chain.then(function () {
          return api.call('fn_interview_session_summary_set', { p_session: sid, p_summary: txt }).then(function (r) {
            if (S.ext && S.ext.rows) S.ext.rows[String(sid)] = String((r && r.review_summary) == null ? txt : r.review_summary);
            localSet(sid, '');
          }).catch(function (e) { failures.push('总结写入失败：' + errText(e)); });
        });
      } else {
        localSet(sid, txt); sumLocal = true;
      }
    }
    var d = tagDelta(beforeTags || [], wantTags || []);
    d.add.forEach(function (n) {
      chain = chain.then(function () {
        return api.ivTagAdd('session', sid, n).catch(function (e) { failures.push('挂「' + n + '」失败：' + errText(e)); });
      });
    });
    d.del.forEach(function (n) {
      chain = chain.then(function () {
        return api.ivTagDetach('session', sid, n).catch(function (e) { failures.push('摘「' + n + '」失败：' + errText(e)); });
      });
    });
    return chain.then(function () {
      return { add: d.add, del: d.del, failures: failures, local: sumLocal };
    });
  }

  function resultMsg(res) {
    var parts = [];
    if (res.add.length) parts.push('标签新增 ' + res.add.length + '（' + res.add.join('、') + '）');
    if (res.del.length) parts.push('标签移除 ' + res.del.length + '（' + res.del.join('、') + '）');
    var msg = '本场已保存' + (parts.length ? '：' + parts.join('；') : '');
    if (res.local) msg += '；整场总结暂存本机（数据库列待 SQL #41 执行后入库）';
    if (res.failures.length) msg += '；未完成：' + res.failures.join('；');
    return msg;
  }

  /* ---------- 弹窗内渲染 ---------- */
  function chip(n) {
    var on = S.selTags.indexOf(n) >= 0;
    return '<button type="button" class="zf-iv-chip' + (on ? ' on' : '') + '" data-b134-tag="' + esc(n) + '"' +
      ' aria-pressed="' + (on ? 'true' : 'false') + '"' +
      ' title="' + (on ? '点一下摘掉本场的「' + esc(n) + '」' : '点一下给本场挂「' + esc(n) + '」') + '">' +
      esc(n) + (on ? ' ✓' : '') + '</button>';
  }

  function summaryNote() {
    if (S.ext && S.ext.ok) return '整场一条，单独入库（与上面四项复盘并存，不互相覆盖）。';
    if (localGet(S.sid)) {
      return '已从本机暂存载入：数据库列尚未就绪（SQL #41 待执行），下次执行后再保存一次即入库。';
    }
    return '';
  }

  function tagInner() {
    var d = tagDelta(S.baseTags, S.selTags);
    var state = (d.add.length || d.del.length)
      ? '待保存：新增 ' + d.add.length + ' / 移除 ' + d.del.length
      : '与已挂标签一致';
    var hint = S.dict && !S.dict.ok
      ? '标签库读取失败（' + esc(S.dict.err || '未知原因') + '），这里只显示在用标签与本场已挂标签。'
      : (S.sid ? ''
        : '新建场次保存后会一并挂上所选标签；只改标签时直接点「创建场次」也会保存。') +
        '标签库与「标签库」页同源，新增标签请到标签库或详情页「+ 标签」。';
    var pool = uniq([].concat((S.dict && S.dict.names) || [], inUseNames(), S.baseTags));
    var chips = !S.dict
      ? '<span class="zf-iv-badge">正在加载标签库…</span>'
      : (pool.length ? pool.map(chip).join('') : '<span class="zf-iv-badge">标签库暂无标签，可先在「标签库」建一个</span>');
    return '<span class="b134-tagcount">标签（多选 · ' + S.selTags.length + ' 个已选）</span>' +
      '<div class="b134-chips">' + chips + '</div>' +
      '<div class="b134-state' + ((d.add.length || d.del.length) ? ' dirty' : '') + '">' + state + '</div>' +
      '<p class="zf-iv-formhint">' + hint + '</p>';
  }

  /* 点选只就地改这一颗 chip 的态 + 计数/差量行，不重建整个 chips 容器：
     连点时不会因为重渲染丢目标，也免得选择区闪一下。 */
  function markChip(el, on) {
    var n = el.getAttribute('data-b134-tag') || '';
    if (on) el.classList.add('on'); else el.classList.remove('on');
    el.setAttribute('aria-pressed', on ? 'true' : 'false');
    el.textContent = n + (on ? ' ✓' : '');
    el.title = on ? '点一下摘掉本场的「' + n + '」' : '点一下给本场挂「' + n + '」';
  }
  function tagMeta(wrap) {
    var d = tagDelta(S.baseTags, S.selTags);
    var cnt = q('.b134-tagcount', wrap);
    if (cnt) cnt.textContent = '标签（多选 · ' + S.selTags.length + ' 个已选）';
    var st = q('.b134-state', wrap);
    if (st) {
      st.textContent = (d.add.length || d.del.length)
        ? '待保存：新增 ' + d.add.length + ' / 移除 ' + d.del.length
        : '与已挂标签一致';
      if (d.add.length || d.del.length) st.classList.add('dirty'); else st.classList.remove('dirty');
    }
  }

  function repaint(wrap) {
    if (wrap && wrap.parentNode) {
      var tb = q('.b134-taginner', wrap);
      if (tb) tb.innerHTML = tagInner();
      var note = q('.b134-sumnote', wrap);
      if (note) note.textContent = summaryNote();
    }
  }

  function inject(body) {
    var ed = (m7() && m7().edit) || null;
    if (!ed || ed.kind !== 'session') return;
    S.active = true;
    S.sid = ed.id || null;
    S.baseFields = readFields();
    S.baseTags = currentTags(S.sid);
    S.selTags = S.baseTags.slice();
    S.busy = false;
    S.baseSummary = '';
    S.userDirty = false;

    var wrap = document.createElement('div');
    wrap.className = 'b134-block zf-iv-field';
    wrap.setAttribute('data-b134-block', '1');
    wrap.innerHTML =
      '<span>整场复盘总结（≤' + SUM_MAX + ' 字）</span>' +
      '<textarea id="zoIvSReviewSummary" class="b134-summary" placeholder="这场面试的整体复盘：提问脉络、卡住的地方、下次怎么改"></textarea>' +
      '<p class="zf-iv-formhint b134-sumnote"></p>' +
      '<div class="b134-taginner zf-iv-field" style="margin-top:10px"></div>';

    var last = body.lastElementChild;
    if (last && String(last.className || '').indexOf('zf-iv-formhint') >= 0) body.insertBefore(wrap, last);
    else body.appendChild(wrap);

    wrap.addEventListener('click', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('[data-b134-tag]') : null;
      if (!el) return;
      e.preventDefault();
      var n = el.getAttribute('data-b134-tag') || '';
      if (!n) return;
      var i = S.selTags.indexOf(n);
      if (i >= 0) S.selTags.splice(i, 1); else S.selTags.push(n);
      markChip(el, i < 0);
      tagMeta(wrap);
    });

    var ta = q('#zoIvSReviewSummary', wrap);
    if (ta) {
      ta.value = localGet(S.sid);
      ta.maxLength = SUM_MAX;
      ta.addEventListener('input', function () {
        S.userDirty = true;
        var n = q('.b134-sumnote', wrap);
        if (!n) return;
        var len = String(ta.value || '').length;
        n.textContent = (S.ext && S.ext.ok ? '整场一条，单独入库（与上面四项复盘并存，不互相覆盖）。'
          : '数据库列尚未就绪（SQL #41 待执行）：保存后暂存本机，执行后再次保存即入库。') +
          (len ? ' 当前 ' + len + ' 字' : '');
      });
    }
    /* 标签库每次开窗重探一次（库侧新增标签即时可见），失败只影响可选池不影响保存 */
    loadDict(true).then(function () { repaint(wrap); });
    /* 总结用服务端值（或本机暂存）预填；extLoad(true) 每次开窗重探，SQL #41 执行后无需刷新即生效 */
    extLoad(true).then(function () {
      var got = summaryOf(S.sid);
      S.baseSummary = got.text || '';
      if (got.text && ta && !S.userDirty) { ta.value = got.text; }
      repaint(wrap);
    });

    return wrap;
  }

  var tickTimer = null;
  function tick() {
    var bd = q(MODAL);
    if (!bd || bd.hidden) { if (S.active) S.active = false; return; }
    var body = q('.modal-body', bd);
    if (!body || !q('#zoIvSCompany', body)) { if (S.active) S.active = false; return; }
    if (q('[data-b134-block]', body)) return;
    inject(body);
  }
  function schedule() {
    if (tickTimer) return;
    tickTimer = setTimeout(function () {
      tickTimer = null;
      try { tick(); } catch (e) { console.error('[b134] 注入失败', e); }
      try { paintDetail(); } catch (e) { console.error('[b134] 详情注入失败', e); }
    }, 60);
  }

  /* ---------- 详情页：在「复盘四卡」后追加「整场复盘总结」一节 ---------- */
  /* 批323·BUG-284：详情页自身补 ext 重探。根因=extLoad(true) 此前只在编辑弹窗
     inject() 里触发，重开详情页时 S.ext 恒 null → summaryOf 落本机暂存（空）→
     空态「未填」常驻且因幂等 key 不变永不重绘。ensureExt 在途去重、失败按
     EXT_RETRY_MAX 上限退避重试，就绪/终态后回调重绘本节，不循环刷请求。 */
  var EXT_RETRY_MAX = 3;
  function ensureExt() {
    if (S.ext && S.ext.ok !== null) return;   /* 已有定论（含失败终态），不重复探 */
    if (S.extBusy) return;                    /* 在途 */
    S.extBusy = extLoad().then(function (ext) {
      S.extBusy = null;
      if (!ext.ok) {
        S.extTries = (S.extTries || 0) + 1;
        if (S.extTries < EXT_RETRY_MAX) {
          S.ext = null;                        /* 允许退避后重探 */
          setTimeout(function () {
            try { paintDetail(); } catch (e) { console.error('[b134] 详情重绘失败', e); }
          }, (S.extTries) * 2000);
          return;
        }
      }
      try { paintDetail(); } catch (e) { console.error('[b134] 详情重绘失败', e); }
    });
  }
  function paintDetail() {
    var main = q('#interviewMain');
    if (!main) return;
    var det = q('.zf-iv-detail', main);
    if (!det) return;
    var m = m7();
    var sid = m && m.session && m.session.id;
    if (!sid) return;
    ensureExt();
    var old = q('[data-b134-summary]', det);
    var got = summaryOf(sid);
    var key = String(sid) + '|' + (got.text ? 'v' : 'e') + '|' + (got.local ? 'L' : 'S') + '|' + got.text;
    if (old) {
      if (old.getAttribute('data-b134-key') === key) return;
      old.parentNode.removeChild(old);
    }
    var sec = document.createElement('div');
    sec.className = 'zf-iv-sec';
    sec.setAttribute('data-b134-summary', '1');
    sec.setAttribute('data-b134-key', key);
    var body = got.text
      ? '<div class="zf-iv-card b134-detailcard"><span>整场复盘总结' +
        (got.local ? ' <em class="zf-iv-badge amber">本机暂存·未入库</em>' : '') + '</span>' +
        '<p class="b134-detailtext">' + esc(got.text) + '</p></div>'
      : '<div class="zf-iv-empty"><strong>还没写整场复盘总结</strong>' +
        '四项复盘按点记，整场总结更适合写「这场整体怎么样、下次怎么改」。' +
        '<div style="margin-top:8px"><button type="button" class="zf-iv-chip" data-m7-act="edit-session" data-m7-id="' +
        esc(sid) + '">去写整场总结</button></div></div>';
    sec.innerHTML = '<h3>整场复盘总结' +
      (got.text ? '' : '<span class="zf-iv-badge">未填</span>') +
      '<button type="button" class="zf-iv-chip" style="margin-left:auto" data-m7-act="edit-session" data-m7-id="' +
      esc(sid) + '">编辑</button></h3>' + body;
    var host = null;
    var kids = Array.prototype.slice.call(det.children);
    kids.forEach(function (el) {
      if (host) return;
      var h3 = el.tagName === 'DIV' ? q('h3', el) : null;
      if (h3 && String(h3.textContent || '').indexOf('复盘') === 0) host = el;
    });
    if (host && host.parentNode) host.parentNode.insertBefore(sec, host.nextSibling);
    else det.appendChild(sec);
  }

  /* ---------- 保存路径 ①：包装 ivUpsertSession（新建 / 改字段） ---------- */
  function wrapUpsert() {
    var api = API();
    if (!api || typeof api.ivUpsertSession !== 'function') return;
    if (api.ivUpsertSession.__b134) return;
    var orig = api.ivUpsertSession;
    var wrapped = function (p) {
      if (!S.active) { try { tick(); } catch (e) { console.error('[b134] 同步注入失败', e); } }
      if (!S.active) return orig.apply(api, arguments);
      var sum = summaryNow();
      var want = S.selTags.slice();
      var before = S.baseTags.slice();
      return orig.apply(api, arguments).then(function (r) {
        var sid = (r && r.id) || (p && p.id);
        if (!sid) return r;
        if (S.busy) return r;
        S.busy = true;
        return writeAll(sid, sum, before, want).then(function (res) {
          S.busy = false;
          S.baseSummary = String(sum == null ? '' : sum).trim();
          S.baseTags = want.slice();
          if (res.failures.length || res.local) toast(resultMsg(res));
          return r;
        }).catch(function (e) {
          S.busy = false;
          toast('场次已保存，但总结/标签写入异常：' + errText(e));
          return r;
        });
      });
    };
    wrapped.__b134 = true;
    api.ivUpsertSession = wrapped;
  }

  /* ---------- 保存路径 ②：只改总结/标签时的 window 捕获接管 ---------- */
  function onSaveClick(e) {
    if (!S.active) { try { tick(); } catch (er) { console.error('[b134] 同步注入失败', er); } }
    if (!S.active) return;
    var t = e.target;
    var btn = t && t.closest ? t.closest('[data-m7-act="save-session"]') : null;
    if (!btn) return;
    var ed = (m7() && m7().edit) || null;
    if (!ed || ed.kind !== 'session' || !ed.id) return;
    var f = readFields();
    /* 三个必填项不合法时放行给 app.js，由它逐字段报错，这里不复刻校验文案 */
    if (!f.company || f.company.length > 100 || !f.position || f.position.length > 100 || !f.happened_at) return;
    var changed = changedKeys(f);
    if (changed.length) return;                       /* 字段有改动 → 走包装的 ivUpsertSession */
    var sum = summaryNow();
    var sumChanged = sum != null && String(sum).trim() !== String(S.baseSummary || '').trim();
    var d = tagDelta(S.baseTags, S.selTags);
    if (!sumChanged && !d.add.length && !d.del.length) return;  /* 什么都没改 → 让 app.js 报「没有改动」 */
    if (S.busy) { e.preventDefault(); e.stopPropagation(); toast('上一步还在提交，请稍等'); return; }
    e.preventDefault();
    e.stopPropagation();
    S.busy = true;
    var bd = q(MODAL);
    writeAll(ed.id, sum, S.baseTags, S.selTags).then(function (res) {
      S.busy = false;
      S.active = false;
      S.baseSummary = String(sum == null ? '' : sum).trim();
      S.baseTags = S.selTags.slice();
      if (bd) bd.hidden = true;
      var st = m7();
      if (st) st.edit = null;
      toast(res.failures.length || res.local ? resultMsg(res) : '已保存整场总结与标签（档案字段无改动）');
      try { if (window.ZF_M7 && window.ZF_M7.refresh) window.ZF_M7.refresh(); } catch (er) {}
    }).catch(function (er) {
      S.busy = false;
      toast('保存失败：' + errText(er));
    });
  }

  /* ---------- 装配 ---------- */
  function style() {
    if (!ZM.u || !ZM.u.style) return;
    ZM.u.style('zf-b134-style',
      'body .b134-block{margin-top:6px}' +
      'body .b134-block .b134-summary{min-height:84px;width:100%;font-family:inherit}' +
      'body .b134-taginner .b134-chips{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 5px}' +
      'body .b134-taginner .b134-state{font-size:11.5px;color:var(--muted,#7b8781)}' +
      'body .b134-taginner .b134-state.dirty{color:var(--green,#1f6b4f)}' +
      'body .b134-detailcard p.b134-detailtext{-webkit-line-clamp:none;overflow:visible;display:block;white-space:pre-wrap;margin:6px 0 0;font-size:12.5px;line-height:1.75;color:var(--text-2,#42524c)}');
  }

  function init() {
    try { style(); } catch (e) {}
    try { wrapUpsert(); } catch (e) { console.error('[b134] 包装 ivUpsertSession 失败', e); }
    window.addEventListener('click', onSaveClick, true);
    if (window.MutationObserver) {
      new MutationObserver(schedule).observe(document.body, {
        childList: true, subtree: true, attributes: true, attributeFilter: ['hidden']
      });
    }
    schedule();
  }

  window.ZF_B134 = {
    version: VER,
    state: S,
    inject: inject,
    paintDetail: paintDetail,
    extLoad: extLoad,
    ensureExt: ensureExt,
    summaryOf: summaryOf,
    localGet: localGet
  };

  ZM.define('b134', { init: init });
})();
