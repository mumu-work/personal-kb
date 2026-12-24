/* 知返 · 批次四零零（挂载体验整备 · BUG-312/313/314 · 纯视图装饰层）
   背景（2026-12-22 用户三句原话）：
   ①「关闭的按钮，居然放在最上面，需要滑动在上面才能关闭」→ BUG-312：面板内容一多，
     #zfExtCancel 关闭钮（原在 .zf-ext-actions 中段）被顶出首屏，用户要来回滚才能关面板。
   ②「挂到大类以后，在对应的版块看不见啊…挂到哪个界面，例如面试，那么在面试复盘那里
     就会有这个 html 的链接」→ BUG-313：大类（面试/项目/学习文件）与版块（面试复盘/
     项目库/知识库首页）没有联动，挂完只能在首页总览和面板里看到。
   ③「挂载就是挂载，管理 html 就是管理 html」→ BUG-314：挂载面板把「新增」与
     「列表/编辑/删除」混在一屏，来源区别（本地/仓库链接/云端/私有）普通用户读不懂。
   三件事（零新 SQL、零服务端写入、零存储结构改动、index.html 冻结不动）：
   ① BUG-312：面板注入吸顶头 #zfB400Head（position:sticky;top:0）——标题
     (#zfExtPanelTitle，id 保留) + 关闭钮 (#zfExtCancel，原节点搬入，app.js
     extPanelClick 的 closestOf 匹配不受影响) + 双 tab 常驻面板顶部，任何滚动位置可关。
   ② BUG-313：CAT2PAGE 硬编码三类映射（面试文件→#page-interviews 面试复盘、
     项目文件→#page-projects 项目库、学习文件→#page-module 知识库（模块首页）——
     冻结的 index.html 无字面「学习区」页，映射口径已在交付说明披露；「未分类」不上版块）。
     对应版块 .page-heading 之后注入 #zfB400Box_<catId>「本大类挂载」盒子，chip 复用
     既有打开链路：本地挂载 data-ext-open（b262 详情层）、云端 data-b355-open（b355 直开）、
     私有 data-b368-open（b368 签名取字节 blob 通道，BUG-306 口径）——点击行为与总览
     chip 完全一致。分组键三认（data-b355-open / data-b368-open / data-ext-open）与
     b359 groupBox 同款，本模块不摘除任何宿主属性（b368 三方自激教训：mutPerSec 264→0）。
   ③ BUG-314：面板直接子节点按 id/类分流打标 data-b400-view=add|manage，
     「挂载（新增）」「管理（列表 · 编辑 · 删除）」两个 tab 切换显隐；首个 .zf-ext-note
     改写为四条如实来源说明（本地存本机 / 仓库链接只在本机记录【现状如此】/
     云端换设备可见 / 私有需登录打开）。存储结构不动（「仓库链接」是否并入云端清单
     留作下一批决策）。
   防自激设计（首轮崩溃根因=观察者自激循环，本版内建四道闸）：
   一闸·实况守卫：所有搬动/写文案/写计数先查当前 DOM 实况，已正确即零写入
     （BUG-264 教训，守卫含 DOM 实况校验不看标记）。
   二闸·观测最小化：面板只观察 childList（不观察 attributes/subtree），版块盒子
     重绘只挂 #zfExtChips/#zfExtShelfList 两容器的 childList——不观察 document.body。
   三闸·去抖收敛：所有观察回调经 80/150ms 去抖合并，且每次运行幂等——同一状态
     重复触发只产生零写入的一趟空跑，必然收敛。
   四闸·熔断：任一观察者 1 秒内驱动运行超 15 次即断开并 console.warn，
     探针可读熔断态（宁停勿振荡）。
   计数恒写（BUG-298 教训：数据归零也必须回写）；状态文案只在变化时写（BUG-299）。

   批407（BUG-318 · 建议级）：版块盒 chip 补 title 悬浮提示，与首页总览同口径——
     本地挂载 chip（data-ext-open）此前完全没有 title（悬停无提示），现按 b262 口径
     「有说明显说明、无说明显『点开看详情』」；云端/私有 chip 改按 b355 口径「类别 · 链接」。
     说明/类别一并进入版块盒重绘签名，说明改了会重绘。只改渲染层，不动打开键、
     不动 IndexedDB 结构、不动 index.html。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-b400] 加载器未就绪，批次四零零放弃初始化'); return; }

  var A = null; /* MF.api */
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(m) { try { if (A && A.toast) A.toast(m); } catch (e) {} }

  /* 大类 ↔ 版块映射（设计口径已报备可否决；未分类 __uncat 不上版块） */
  var CAT2PAGE = [
    { catId: 'cat-preset-interview', name: '面试文件', page: '#page-interviews', pageName: '面试复盘' },
    { catId: 'cat-preset-project', name: '项目文件', page: '#page-projects', pageName: '项目库' },
    { catId: 'cat-preset-study', name: '学习文件', page: '#page-module', pageName: '知识库（模块首页）' }
  ];
  var EXT_KEY = 'zf.mounts.v1'; /* 与 app.js/b262/b272 同一库（version 1，meta/blobs 两仓，升版禁令见 b272 头注） */

  var S = {
    tab: 'add',
    panelMo: null, chipsMo: null,
    guard: { runs: [], tripped: false },
    painting: false, repending: false,
    tries: 0
  };

  /* ---------------- 样式 ---------------- */
  function ensureStyle() {
    if (q('#zfB400Style')) return;
    var st = document.createElement('style');
    st.id = 'zfB400Style';
    st.textContent = [
      /* BUG-312：吸顶头常驻面板顶部；负边距吃满面板内边距，内容从下方滚过时背景遮蔽 */
      'body #zfB400Head{position:sticky;top:0;z-index:6;margin:-18px -18px 0;padding:14px 18px 10px;background:var(--surface,#fffefa);border-bottom:1px solid var(--line,#e3e6df);display:flex;flex-direction:column;gap:9px;border-radius:16px 16px 0 0}',
      'body #zfB400HeadRow{display:flex;align-items:center;justify-content:space-between;gap:10px}',
      'body #zfB400HeadRow h3{margin:0}',
      'body #zfB400Tabs{display:flex;gap:6px}',
      'body #zfB400Tabs .zf-b400-tab{padding:5px 12px;border:1px solid var(--line,#e3e6df);border-radius:999px;background:var(--surface,#fffefa);color:var(--muted,#7b8781);font-size:12px;cursor:pointer}',
      'body #zfB400Tabs .zf-b400-tab.on{border-color:var(--green,#1f6b4f);color:var(--green,#1f6b4f);font-weight:600;background:rgba(31,107,79,.07)}',
      /* BUG-314：tab 显隐闸——[hidden] 必须压住子节点自带 display 规则 */
      'body #zfExtPanel [data-b400-view][hidden]{display:none!important}',
      'body #zfExtPanel .zf-ext-note .zf-b400-line{display:block}',
      /* BUG-313：版块挂载盒 */
      'body .zf-b400-catbox{margin:0 0 14px;padding:12px 14px;border:1px solid var(--line,#e3e6df);border-radius:12px;background:var(--surface,#fffefa)}',
      'body .zf-b400-catbox .zf-b400-boxhead{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:8px}',
      'body .zf-b400-catbox .zf-b400-boxhead strong{font-size:13px;color:var(--text,#20302a)}',
      'body .zf-b400-catbox .zf-b400-boxhead small{color:var(--muted,#7b8781);font-size:11.5px}',
      'body .zf-b400-catbox .zf-b400-boxchips{display:flex;flex-wrap:wrap;gap:8px}',
      'body .zf-b400-catbox .zf-b400-boxempty{margin:0;color:var(--muted,#7b8781);font-size:11.5px;line-height:1.65}',
      'body .zf-b400-catbox .zf-b400-priv{display:inline-block;margin-right:2px;padding:1px 6px;border:1px solid #b7791f;border-radius:999px;color:#b7791f;font-size:10px;line-height:1.5}'
    ].join('\n');
    document.head.appendChild(st);
  }

  /* ---------------- 熔断（四闸之四） ---------------- */
  function guardRun(tag) {
    if (S.guard.tripped) return false;
    var now = Date.now();
    S.guard.runs = S.guard.runs.filter(function (t) { return now - t < 1000; });
    S.guard.runs.push(now);
    if (S.guard.runs.length > 15) {
      S.guard.tripped = true;
      try { if (S.panelMo) S.panelMo.disconnect(); } catch (e) {}
      try { if (S.chipsMo) S.chipsMo.disconnect(); } catch (e) {}
      console.warn('[mod-b400] 观察者熔断（' + tag + '，1s 内运行 >15 次），本模块装饰已停用防振荡');
      return false;
    }
    return true;
  }

  /* ---------------- BUG-312/314：面板吸顶头 + tab 分流 ---------------- */
  function ensureHead(pn) {
    var head = q('#zfB400Head', pn);
    if (!head) {
      head = document.createElement('div');
      head.id = 'zfB400Head';
      head.innerHTML = '<div id="zfB400HeadRow"></div>'
        + '<div id="zfB400Tabs" role="tablist">'
        + '<button type="button" class="zf-b400-tab" data-b400-tab="add" role="tab">挂载（新增）</button>'
        + '<button type="button" class="zf-b400-tab" data-b400-tab="manage" role="tab">管理（列表 · 编辑 · 删除）</button>'
        + '</div>';
      pn.insertBefore(head, pn.firstChild);
    }
    var row = q('#zfB400HeadRow', head);
    /* 原节点搬入（不克隆）——id 与事件委派全部保留；实况守卫：已在位即不搬 */
    var title = q('#zfExtPanelTitle', pn);
    if (title && title.parentNode !== row) row.appendChild(title);
    var cancel = q('#zfExtCancel', pn);
    if (cancel && cancel.parentNode !== row) row.appendChild(cancel);
  }

  /* 面板直接子节点 → 视图分流（打标一次，未识别的不打标=两视图都可见，安全兜底） */
  var VIEW_ADD = ['#zfExtPick', '#zfExtNameWrap', '#zfExtCatWrap', '#zfB272UrlWrap', '#zfB355Wrap', '#zfB368Wrap', '#zfExtMsg', '.zf-ext-actions', '.zf-ext-note'];
  var VIEW_MANAGE = ['#zfB272Cats'];
  function routeChildren(pn) {
    var kids = pn.children;
    for (var i = 0; i < kids.length; i++) {
      var el = kids[i];
      if (el.getAttribute('data-b400-view')) continue; /* 已分流 */
      var v = null;
      if (el.id === 'zfB400Head') v = 'all';
      else if (q('#zfExtRows', el)) v = 'manage'; /* 已挂载列表壳（无 id，按内容认） */
      else {
        for (var a = 0; a < VIEW_ADD.length; a++) { if (el.matches(VIEW_ADD[a])) { v = 'add'; break; } }
        if (!v) { for (var m = 0; m < VIEW_MANAGE.length; m++) { if (el.matches(VIEW_MANAGE[m])) { v = 'manage'; break; } } }
      }
      if (v) el.setAttribute('data-b400-view', v);
    }
  }

  function applyTab(pn) {
    pn = pn || q('#zfExtPanel');
    if (!pn) return;
    var tab = S.tab;
    var kids = pn.children;
    for (var i = 0; i < kids.length; i++) {
      var el = kids[i];
      var v = el.getAttribute('data-b400-view');
      if (!v || v === 'all') continue;
      var hide = (v !== tab);
      if (el.hidden !== hide) el.hidden = hide; /* 实况守卫：不变不写 */
    }
    qa('#zfB400Tabs .zf-b400-tab', pn).forEach(function (b) {
      var on = b.getAttribute('data-b400-tab') === tab;
      if (b.classList.contains('on') !== on) b.classList.toggle('on', on);
      var aria = String(on);
      if (b.getAttribute('aria-selected') !== aria) b.setAttribute('aria-selected', aria);
    });
  }

  /* BUG-314 文案：四条如实来源说明（写一次，marker 幂等） */
  function fixNote(pn) {
    var note = q('.zf-ext-note', pn);
    if (!note || note.getAttribute('data-b400-note') === '1') return;
    note.setAttribute('data-b400-note', '1');
    note.innerHTML = '<span class="zf-b400-line">支持 .html / .htm，单文件不超过 5 MB。四种来源的区别：</span>'
      + '<span class="zf-b400-line">· <strong>本地 HTML 文件</strong>：文件存在本机浏览器里，换设备或换浏览器看不到。</span>'
      + '<span class="zf-b400-line">· <strong>仓库链接</strong>：只把链接记录在本机浏览器（现状如此），换设备不会同步。</span>'
      + '<span class="zf-b400-line">· <strong>云端链接</strong>：清单记在服务器上，登录后换设备也能看到。</span>'
      + '<span class="zf-b400-line">· <strong>私有素材</strong>：文件本体进私有存储桶，打开时需要登录。</span>';
  }

  /* ---------------- BUG-313：版块「本大类挂载」盒子 ---------------- */
  function ensureBox(cat) {
    var page = q(cat.page);
    if (!page) return null;
    var box = q('#zfB400Box_' + cat.catId, page);
    if (box) return box;
    box = document.createElement('div');
    box.className = 'zf-b400-catbox';
    box.id = 'zfB400Box_' + cat.catId;
    box.setAttribute('data-b400-cat', cat.catId);
    box.innerHTML = '<div class="zf-b400-boxhead"><strong>本大类挂载：' + esc(cat.name) + '</strong>'
      + '<small class="zf-b400-boxcount">0 条</small></div>'
      + '<div class="zf-b400-boxchips"></div>'
      + '<p class="zf-b400-boxempty">本大类暂无挂载——在挂载面板给条目指定「' + esc(cat.name) + '」后，会自动出现在这里。</p>';
    var heading = q('.page-heading', page);
    if (heading && heading.parentNode === page) {
      if (heading.nextSibling) page.insertBefore(box, heading.nextSibling); else page.appendChild(box);
    } else {
      page.insertBefore(box, page.firstChild);
    }
    return box;
  }

  function readLocalMounts() {
    return new Promise(function (resolve) {
      if (!window.indexedDB) return resolve([]);
      var rq;
      try { rq = indexedDB.open(EXT_KEY, 1); } catch (e) { return resolve([]); }
      rq.onerror = function () { resolve([]); };
      rq.onupgradeneeded = function () {
        /* 与 app.js extDb/b272/b262 逐字同构：meta 带 keyPath、blobs 外联键（不带 keyPath），不动版本号 */
        var db = rq.result;
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      };
      rq.onsuccess = function () {
        var db = rq.result;
        try {
          if (!db.objectStoreNames.contains('meta')) { db.close(); return resolve([]); }
          var tx = db.transaction(['meta'], 'readonly');
          var g = tx.objectStore('meta').getAll();
          g.onsuccess = function () { try { db.close(); } catch (e) {} resolve(g.result || []); };
          g.onerror = function () { try { db.close(); } catch (e) {} resolve([]); };
        } catch (e) { try { db.close(); } catch (e2) {} resolve([]); }
      };
    });
  }

  /* BUG-318（批407）：说明文字口径与 b262 逐字同构（trim 后非空才算有说明） */
  function descOf(rec) {
    return (rec && typeof rec.desc === 'string' && rec.desc.trim()) ? rec.desc.trim() : '';
  }

  function collectEntries(cat, local) {
    var out = [];
    (local || []).forEach(function (r) {
      if (r && !r.builtin && r.cat === cat.catId && r.id) {
        out.push({ kind: 'local', id: String(r.id), name: String(r.name || '(未命名)'), desc: descOf(r) });
      }
    });
    var b355 = window.ZF_B355;
    if (b355 && typeof b355.rows === 'function' && typeof b355.loaded === 'function' && b355.loaded()) {
      (b355.rows() || []).forEach(function (r) {
        if (r && String(r.category || '未分类') === cat.name) {
          out.push({ kind: 'cloud', id: String(r.id), name: String(r.name || '(未命名)'), url: r.url || '', category: String(r.category || '未分类') });
        }
      });
    }
    return out;
  }

  function buildChip(entry) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'zf-ext-chip';
    /* 打开键三认（与 b359 groupBox 同款）：私有走 b368 签名通道、云端走 b355 直开、本地走 b262 详情层 */
    var priv = false;
    if (entry.kind === 'cloud') {
      try { priv = !!(window.ZF_B368 && typeof window.ZF_B368.visOf === 'function' && window.ZF_B368.visOf(entry.id) === 'private'); } catch (e) {}
    }
    if (entry.kind === 'cloud') {
      b.setAttribute('data-b355', '1');
      b.setAttribute(priv ? 'data-b368-open' : 'data-b355-open', entry.id);
    } else {
      b.setAttribute('data-ext-open', entry.id);
    }
    /* BUG-318（批407）：版块盒 chip 的 title 与首页总览同口径——
       本地挂载（data-ext-open）走 b262 口径：有说明显说明、无说明显「点开看详情」；
       云端/私有（data-b355-open / data-b368-open）走 b355 口径：类别 · 链接。
       修前本地 chip 完全没有 title，悬停无任何提示。 */
    if (entry.kind === 'cloud') {
      b.title = (entry.category || '未分类') + ' · ' + (entry.url || '');
    } else {
      b.title = entry.desc ? entry.desc : '点开看详情';
    }
    if (priv) {
      var bd = document.createElement('span');
      bd.className = 'zf-b400-priv';
      bd.textContent = '私有';
      b.appendChild(bd); /* 徽标在名字 span 之前（b368 锚位约束：b355 paintChips 认 span:last-child） */
    }
    var sp = document.createElement('span');
    sp.textContent = entry.name;
    b.appendChild(sp);
    return b;
  }

  function paintBox(cat, local) {
    var box = ensureBox(cat);
    if (!box) return;
    var entries = collectEntries(cat, local);
    var sig = entries.map(function (c) {
      var priv = false;
      if (c.kind === 'cloud') { try { priv = !!(window.ZF_B368 && window.ZF_B368.visOf && window.ZF_B368.visOf(c.id) === 'private'); } catch (e) {} }
      /* BUG-318（批407）：说明/类别入签名，说明文字改了也要重绘（title 才会跟着更新） */
      return c.kind + ':' + c.id + ':' + c.name + ':' + (c.desc || '') + ':' + (c.category || '') + (priv ? ':p' : '');
    }).join('|');
    /* 幂等双校验：签名一致且 DOM 实况在位（条数一致）即跳过（BUG-264 教训） */
    var body = q('.zf-b400-boxchips', box);
    var oldSig = box.getAttribute('data-b400-sig');
    if (!(body && oldSig === sig && body.children.length === entries.length)) {
      while (body.firstChild) body.removeChild(body.firstChild);
      entries.forEach(function (c) { body.appendChild(buildChip(c)); });
      box.setAttribute('data-b400-sig', sig);
    }
    /* 计数恒写（BUG-298 教训：归零也必须回写）；只在变化时写（防喂观察者） */
    var cnt = q('.zf-b400-boxcount', box);
    var t = entries.length + ' 条';
    if (cnt && cnt.textContent !== t) cnt.textContent = t;
    var empty = q('.zf-b400-boxempty', box);
    if (empty) { var eh = entries.length > 0; if (empty.hidden !== eh) empty.hidden = eh; }
  }

  function paintAllBoxes() {
    if (S.painting) { S.repending = true; return; }
    S.painting = true;
    readLocalMounts().then(function (local) {
      try { CAT2PAGE.forEach(function (cat) { paintBox(cat, local); }); } catch (e) { console.warn('[mod-b400] 版块盒重绘异常：' + ((e && e.message) || e)); }
      S.painting = false;
      if (S.repending) { S.repending = false; paintAllBoxes(); }
    });
  }

  /* ---------------- 观察者（二闸·最小化 + 三闸·去抖收敛） ---------------- */
  function debounce(fn, ms) {
    var t = null;
    return function () { if (t) clearTimeout(t); t = setTimeout(function () { t = null; fn(); }, ms); };
  }
  var setupDebounced = null;
  var paintDebounced = null;

  function setup() {
    if (!guardRun('setup')) return;
    var pn = q('#zfExtPanel');
    if (!pn) return;
    ensureHead(pn);
    fixNote(pn);
    routeChildren(pn);
    applyTab(pn);
  }

  function attachPanelMo(pn) {
    if (S.panelMo || !window.MutationObserver) return;
    S.panelMo = new MutationObserver(function () { setupDebounced(); });
    /* 只观察直接子节点增删（b272/b355/b368 后注入区块需补分流）；
       不观察 attributes/subtree——本模块写 hidden/data-b400-view 不会回喂 */
    S.panelMo.observe(pn, { childList: true });
  }

  function attachChipsMo() {
    if (S.chipsMo || !window.MutationObserver) return;
    var boxes = [q('#zfExtChips'), q('#zfExtShelfList')].filter(function (x) { return !!x; });
    if (!boxes.length) return;
    S.chipsMo = new MutationObserver(function () { paintDebounced(); });
    boxes.forEach(function (b) { S.chipsMo.observe(b, { childList: true }); });
    /* 版块盒子不在被观察容器内——extPaint 重铺 → 触发 → 重绘盒子，单向链无回环 */
  }

  /* ---------------- 事件：tab 切换（window 捕获相位，先于 app.js document 分发器） ---------------- */
  function onWinClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var tab = t.closest('[data-b400-tab]');
    if (tab) {
      e.preventDefault(); e.stopPropagation();
      var v = tab.getAttribute('data-b400-tab');
      if (v === 'add' || v === 'manage') { S.tab = v; applyTab(); }
    }
  }

  /* ---------------- 初始化 ---------------- */
  function boot() {
    var pn = q('#zfExtPanel');
    var ready = !!pn && !!q('#zfExtChips');
    if (!ready) {
      if (++S.tries <= 40) setTimeout(boot, 500); /* 面板与总览条由 extInitDom 建（boot 早期），兜底轮询 */
      return;
    }
    attachPanelMo(pn);
    attachChipsMo();
    setup();
    paintAllBoxes();
  }

  ZM.define('b400', {
    init: function (api) {
      A = api;
      ensureStyle();
      setupDebounced = debounce(setup, 80);
      paintDebounced = debounce(function () { if (guardRun('paint')) paintAllBoxes(); }, 150);
      window.addEventListener('click', onWinClick, true);
      boot();
      if (typeof ZM.on === 'function') ZM.on('render', function () { setup(); paintAllBoxes(); });
      /* 探针：QA/冒烟用 */
      window.ZF_B400 = {
        version: 'b400',
        tab: function () { return S.tab; },
        setTab: function (v) { if (v === 'add' || v === 'manage') { S.tab = v; applyTab(); } },
        tripped: function () { return S.guard.tripped; },
        boxes: function () {
          return CAT2PAGE.map(function (cat) {
            var box = q('#zfB400Box_' + cat.catId);
            var cnt = box ? q('.zf-b400-boxcount', box) : null;
            return {
              cat: cat.catId, page: cat.page, present: !!box,
              count: cnt ? cnt.textContent : null,
              chips: box ? qa('.zf-b400-boxchips .zf-ext-chip', box).length : 0
            };
          });
        },
        repaint: function () { paintAllBoxes(); },
        setup: function () { setup(); }
      };
    }
  });
})();
