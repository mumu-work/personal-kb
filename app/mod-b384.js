/* 知返 · mod-b384.js — 批次三八四（BUG-289）：附件自动同步资料的来源标记与「已拆解」口径区分
   背景：mod-it17 syncMaterial（批336 BUG-287）在附件登记成功后自动写资料库（fn_material_add
   标题=附件名、正文含「由节点附件上传自动同步」固定短语、fn_material_link relation=derived）——
   derived≥1 使 status 落「已拆解」，与人工拆解的资料在统计/筛选上无法区分。
   用户拍板（批384 任务书，默认批准）：前端口径区分、不动 SQL。
   本模块三件事（全部只装饰不接管宿主渲染，与 b364 标签条并存可组合）：
   · ① 来源标记：正文含固定短语的资料卡，.zf-mat-meta 追加「附件自动同步」来源 chip（.zf384-src）；
   · ② 口径区分：#resourceView 注入 #zfB384SrcBar（toolbar 与 resource-list 之间），
       统计文案「已拆解 N 条＝人工拆解 X · 附件同步 Y」同源 D.materials 实时重算，其余状态口径零变化；
   · ③ 来源筛选：chips「全部 / 人工资料 / 附件同步」，与类型 chips、b364 标签条 AND 组合。
       隐藏走 data-b384-hide 属性 + CSS !important 规则——b364 的 inline display='' 压不动
       !important、本模块也不碰 inline style，两个过滤层互不踩踏（批205s 教训：正向命中选择器）。
   识别契约（零回填）：mod-it17 syncMaterial 正文固定短语「由节点附件上传自动同步」（批336 起
   线上已在写）；批384 产库实测存量自动同步行 0 条，特征识别即全部兼容方案，无需 SQL 回填。
   数据契约：D.materials = v_materials select=*（body 在位；自动同步行 p_is_sensitive=false
   正文不遮蔽，短语可读）。零 SQL、index.html 不动。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD; if (!ZM || !ZM.define) { console.error('[mod:b384] 加载器未就绪，批次三八四放弃初始化'); return; }
  var VER = 'b384';

  var AUTO_RE = /由节点附件上传自动同步/;
  var state = {
    src: '',        /* 当前来源筛选：''=全部 / 'manual'=人工资料 / 'auto'=附件同步 */
    barSig: '',     /* 来源条幂等签名 */
    bound: false
  };

  function A() { return ZM.api || {}; }
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function materials() { return (A().D && A().D.materials) || []; }
  function isAuto(m) { return !!(m && AUTO_RE.test(m.body || '')); }
  function matById(mid) {
    var ms = materials(); mid = String(mid);
    for (var i = 0; i < ms.length; i++) if (String(ms[i] && ms[i].id) === mid) return ms[i];
    return null;
  }

  /* 口径统计：已拆解拆分人工/附件同步；其余状态只计总数不改口径 */
  function counts() {
    var c = { total: 0, auto: 0, manual: 0, splitN: 0, splitAuto: 0, splitManual: 0 };
    materials().forEach(function (m) {
      c.total++;
      if (isAuto(m)) c.auto++; else c.manual++;
      if ((m.status || '') === '已拆解') {
        c.splitN++;
        if (isAuto(m)) c.splitAuto++; else c.splitManual++;
      }
    });
    return c;
  }

  /* ---------- ② 来源条 #zfB384SrcBar（统计文案 + ③ 来源筛选 chips） ---------- */
  function ensureSrcBar() {
    /* 同 b364：不以 rv.hidden 早退（hidden 翻转不触发 childList 突变，提前渲染无害） */
    var rv = q('#resourceView');
    if (!rv) return;
    var toolbar = q('.toolbar', rv);
    var list = q('.resource-list', rv);
    if (!toolbar || !list) return;
    var c = counts();
    var sig = [c.total, c.auto, c.splitN, c.splitAuto, state.src].join('|');
    var bar = q('#zfB384SrcBar');
    if (bar && bar.getAttribute('data-b384-sig') === sig) return;
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'zfB384SrcBar';
      toolbar.parentNode.insertBefore(bar, list);
    }
    bar.setAttribute('data-b384-sig', sig);
    var html = '<span class="zf384-label">来源</span>';
    html += '<button type="button" class="chip' + (state.src === '' ? ' active' : '') + '" data-b384-src="">全部 ' + c.total + '</button>';
    html += '<button type="button" class="chip' + (state.src === 'manual' ? ' active' : '') + '" data-b384-src="manual" title="排除附件上传自动同步生成的资料">人工资料 ' + c.manual + '</button>';
    html += '<button type="button" class="chip' + (state.src === 'auto' ? ' active' : '') + '" data-b384-src="auto" title="只看附件上传自动同步生成的资料">附件同步 ' + c.auto + '</button>';
    html += '<span class="zf384-stat">已拆解 ' + c.splitN + ' 条＝人工拆解 ' + c.splitManual + ' · 附件同步 ' + c.splitAuto + '</span>';
    bar.innerHTML = html;
  }

  /* ---------- ① 资料卡来源标记 ---------- */
  function decorateCards() {
    qa('#resourceView .resource-card').forEach(function (el) {
      var meta = q('.zf-mat-meta', el);
      if (!meta) return;
      var cnt = q('.zf-mat-count', meta);
      var mid = cnt ? cnt.getAttribute('data-zf-mat-count') : '';
      if (!mid) return;
      var m = matById(mid);
      if (!m) return;
      var auto = isAuto(m);
      var chip = q('.zf384-src', meta);
      if (auto && !chip) {
        chip = document.createElement('span');
        chip.className = 'zf384-src';
        chip.textContent = '附件自动同步';
        chip.title = '由节点附件上传自动同步写入资料库（批336 BUG-287 链路），非人工拆解';
        meta.appendChild(chip);
      } else if (!auto && chip) {
        chip.parentNode.removeChild(chip);   /* 卡片复用/正文变化时摘除过期标记 */
      }
    });
  }

  /* ---------- ③ 来源筛选（data-b384-hide 属性 + CSS !important，与 b364 inline 隐藏互不踩踏） ---------- */
  function applyFilter() {
    var list = q('#resourceView .resource-list');
    if (!list) return;
    var rows = qa('.resource-card', list);
    var visible = 0;
    rows.forEach(function (el) {
      if (el.hasAttribute('data-zf-tpl')) return;   /* 模板行不参与 */
      var meta = q('.zf-mat-meta', el);
      var cnt = meta ? q('.zf-mat-count', meta) : null;
      var mid = cnt ? cnt.getAttribute('data-zf-mat-count') : '';
      var m = mid ? matById(mid) : null;
      var hit = !state.src || (m && (state.src === 'auto' ? isAuto(m) : !isAuto(m)));
      if (hit) el.removeAttribute('data-b384-hide');
      else el.setAttribute('data-b384-hide', '1');
      if (hit) visible++;
    });
    var note = q('#zfB384SrcEmpty');
    if (state.src && rows.length > 1 && !visible) {
      if (!note) {
        note = document.createElement('div');
        note.className = 'position-note';
        note.id = 'zfB384SrcEmpty';
        list.appendChild(note);
      }
      note.textContent = state.src === 'auto'
        ? '当前类型/标签口径内没有附件自动同步的资料（上传节点附件后会自动出现在这里）。'
        : '当前类型/标签口径内没有人工入库的资料（换回「全部」来源试试）。';
    } else if (note) { note.parentNode && note.parentNode.removeChild(note); }
  }

  /* ---------- 样式 ---------- */
  function ensureStyle() {
    var u = ZM.u || {};
    if (u.style) {
      u.style('zf384-style',
        '#zfB384SrcBar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:0 0 10px;padding:9px 14px;border:1px solid var(--line,#d7ddd8);border-radius:10px;background:var(--surface,#fff)}'
        + '#zfB384SrcBar .zf384-label{font-size:11px;color:var(--muted,#6b7770);font-weight:600}'
        + '#zfB384SrcBar .zf384-stat{margin-left:auto;font-size:11.5px;color:var(--muted,#6b7770)}'
        + '.zf-mat-meta .zf384-src{display:inline-block;padding:1px 7px;margin-left:6px;font-size:10.5px;line-height:1.6;border:1px solid var(--amber,#b97a1f);border-radius:999px;color:var(--amber,#b97a1f);white-space:nowrap;vertical-align:middle}'
        + '#resourceView .resource-card[data-b384-hide]{display:none!important}'
      );
    }
  }

  /* ---------- 调度（与 b364 同范式） ---------- */
  var pendingSync = null;
  function schedule() {
    if (pendingSync) return;
    pendingSync = setTimeout(function () { pendingSync = null; sync(); }, 120);
  }
  function sync() {
    try { ensureStyle(); } catch (e) { console.error('[mod:b384]', e); }
    try { ensureSrcBar(); } catch (e) { console.error('[mod:b384]', e); }
    try { decorateCards(); } catch (e) { console.error('[mod:b384]', e); }
    try { applyFilter(); } catch (e) { console.error('[mod:b384]', e); }
  }

  /* ---------- 模块注册 ---------- */
  ZM.define('b384', {
    init: function () {
      ensureStyle();
      if (!state.bound) {
        state.bound = true;
        /* 来源 chips 点击（只在 #zfB384SrcBar 内生效；不进 app.js DELEGATED，避免与类型 chips 混淆） */
        document.addEventListener('click', function (e) {
          var t = e.target;
          var el = t && t.closest ? t.closest('[data-b384-src]') : null;
          if (!el || !el.closest || !el.closest('#zfB384SrcBar')) return;
          var v = el.getAttribute('data-b384-src') || '';
          if (v === state.src) return;
          state.src = v;
          try { ensureSrcBar(); } catch (er) { console.error('[mod:b384]', er); }
          try { applyFilter(); } catch (er) { console.error('[mod:b384]', er); }
        }, false);
        /* 宿主重绘（类型切 chips / renderAll / 收件箱↔资料库切换）后补装饰与过滤 */
        var mo = new MutationObserver(function () { schedule(); });
        try { mo.observe(document.body, { childList: true, subtree: true }); } catch (e) { console.error(e); }
        ZM.on('render', function () { schedule(); });
        ZM.on('ready', function () { schedule(); });
        setTimeout(function () { sync(); }, 60);
      }
    }
  });

  /* 冒烟探针（只读） */
  window.ZF_B384 = {
    version: VER,
    state: state,
    sync: sync,
    isAuto: isAuto,
    counts: counts,
    setSrc: function (v) { state.src = v || ''; },
    marked: function () { return qa('#resourceView .resource-card .zf384-src').length; }
  };
})();
