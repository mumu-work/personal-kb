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
     不动 IndexedDB 结构、不动 index.html。

   批410（BUG-319 · 挂载入口直白化 + 全站文案去备注腔 + 板块/小按钮介绍）：
   用户 2026-12-24 三句原话：
   ①「挂载/管理拆成页面上两个独立按钮」——面板内双 tab（「挂载（新增）/管理（列表·编辑·删除）」）
     用户看不懂「管理是干嘛的」。改为：总览条上并列两个入口按钮（#zfExtOpenPanel「挂载 HTML」
     与本批注入的 #zfB410ManageBtn「已挂载管理」），各自直达各自视图（data-b400-view 显隐保留，
     由入口驱动）；面板内不再渲染 tab；面板内只保留两条互切文字链接（#zfB410Switch，非 tab）。
     管理视图标题「已挂载页面管理」+ 顶部说明行（data-b410-mnote，写清是已挂载页面的
     打开/改名/改大类/删除）。旧 [data-b400-tab] 识别保留作兼容（旧缓存页防呆），源码锚仍在。
   ②「按钮标签不得带括号功能罗列」——mod-tag.js「打开标签库管理（改名 / 合并 / 删除 /
     0 使用筛选）」改「打开标签库」+ title 补全说明（信息已有 hint 行承接）；
     本模块旧 tab 文案「挂载（新增）/管理（列表 · 编辑 · 删除）」随 ① 一并消失。
   ③「每个板块顶部或空态一句话说明；小按钮全量补 title」——知识总览三卡
     （知识模块/待确认/最近足迹）注入 .zf-b410-intro 一句话；已挂载总览条 small 追加
     「公开/私有」徽标首次出现说明（BUG-306 徽标保留）；#nodeModuleIntro 空时兜底一句
     （不覆盖模块真实简介）；全站 ~100 个小按钮/chip 按 TITLES 目录补 title（只填空、
     不覆盖其他模块已写值；目录套用经 body childList 观察者 + render 钩双通道，幂等收敛）。
   ④ T3c 竞态加固：#page-module 上 app.js renderModule 的模块操作盒（含 #zfModEdit）
     与本模块 ensureBox 抢 .page-heading 之后位置——ensureBox 落位时先识别模块操作盒，
     排到其后；paintBox 时再校一次序（盒被挤到操作盒前面则挪回），BUG-313「盒在 heading 之后」
     不变式不回退。零新 SQL、零存储改动、index.html 仍冻结。 */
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
    panelMo: null, chipsMo: null, titleMo: null,
    guard: { runs: [], tripped: false },
    painting: false, repending: false,
    synthManage: false,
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
      /* 批410 BUG-319：面板内互切链接（非 tab）+ 页面第二入口按钮 */
      'body #zfB410Switch{display:flex;gap:12px}',
      'body #zfB410Switch .zf-b410-swap{padding:0;border:none;background:none;color:var(--green,#1f6b4f);font-size:12px;cursor:pointer;text-decoration:underline;text-underline-offset:3px}',
      'body #zfB410Switch .zf-b410-swap[hidden]{display:none!important}',
      'body #zfB410ManageBtn{margin-left:8px}',
      'body .zf-b410-intro{margin:2px 0 10px;color:var(--muted,#7b8781);font-size:12px;line-height:1.6}',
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
      try { if (S.titleMo) S.titleMo.disconnect(); } catch (e) {}
      console.warn('[mod-b400] 观察者熔断（' + tag + '，1s 内运行 >15 次），本模块装饰已停用防振荡');
      return false;
    }
    return true;
  }

  /* ---------------- BUG-312 + 批410 BUG-319①：面板吸顶头（无 tab）+ 互切链接 ---------------- */
  function ensureHead(pn) {
    var head = q('#zfB400Head', pn);
    if (!head) {
      head = document.createElement('div');
      head.id = 'zfB400Head';
      /* 批410：不再渲染 #zfB400Tabs 双 tab——两个入口按钮（页面 strip）各自直达视图；
         面板内只留两条互切文字链接（少一步「关掉再点另一按钮」） */
      head.innerHTML = '<div id="zfB400HeadRow"></div>'
        + '<div id="zfB410Switch" data-b400-view="all" hidden></div>';
      pn.insertBefore(head, pn.firstChild);
    }
    var row = q('#zfB400HeadRow', head);
    /* 原节点搬入（不克隆）——id 与事件委派全部保留；实况守卫：已在位即不搬 */
    var title = q('#zfExtPanelTitle', pn);
    if (title && title.parentNode !== row) row.appendChild(title);
    var cancel = q('#zfExtCancel', pn);
    if (cancel && cancel.parentNode !== row) row.appendChild(cancel);
    var sw = q('#zfB410Switch', head);
    if (sw && !sw.children.length) {
      var bM = document.createElement('button');
      bM.type = 'button'; bM.className = 'zf-b410-swap';
      bM.setAttribute('data-b410-switch', 'manage');
      bM.title = '切换到已挂载页面的列表（打开 / 改名 / 改大类 / 删除）';
      bM.textContent = '查看已挂载页面 →';
      var bA = document.createElement('button');
      bA.type = 'button'; bA.className = 'zf-b410-swap';
      bA.setAttribute('data-b410-switch', 'add');
      bA.title = '切换到新增挂载：上传本地 HTML / 登记链接';
      bA.textContent = '← 新增挂载';
      sw.appendChild(bM); sw.appendChild(bA);
    }
  }

  /* 批410 BUG-319①：视图随动文案——标题按视图切换、管理视图说明行、互切链接显隐（实况守卫，零冗写） */
  function syncHead(pn) {
    pn = pn || q('#zfExtPanel');
    if (!pn) return;
    var manage = S.tab === 'manage';
    var title = q('#zfExtPanelTitle', pn);
    var want = manage ? '已挂载页面管理' : '挂载 HTML 页面';
    if (title && title.textContent !== want) title.textContent = want;
    var rows = q('#zfExtRows', pn);
    var shellStrong = rows && rows.parentElement ? q('.zf-ext-shelf-head strong', rows.parentElement) : null;
    if (shellStrong && shellStrong.textContent !== '已挂载页面列表') shellStrong.textContent = '已挂载页面列表';
    var mn = q('.zf-b410-mnote', pn);
    if (!mn) {
      mn = document.createElement('p');
      mn.className = 'zf-ext-note zf-b410-mnote';
      mn.setAttribute('data-b400-view', 'manage'); /* 创建即打标，routeChildren 不会再认成 add（.zf-ext-note 在 VIEW_ADD 清单里） */
      mn.setAttribute('data-b410-mnote', '1');
      mn.textContent = '这里是你已经挂载的全部页面：本地文件、仓库链接、云端链接、私有素材都在下面，可以打开、改名、改大类或删除；「大类管理」负责新建和整理挂载分类。';
      var head = q('#zfB400Head', pn);
      if (head && head.nextSibling) pn.insertBefore(mn, head.nextSibling); else pn.appendChild(mn);
    }
    var sw = q('#zfB410Switch', pn);
    if (sw) {
      var links = sw.children;
      for (var i = 0; i < links.length; i++) {
        var tgt = links[i].getAttribute('data-b410-switch');
        var wantHid = (tgt === S.tab); /* 当前视图的入口链接隐藏，另一条显示 */
        if (links[i].hidden !== wantHid) links[i].hidden = wantHid;
      }
      if (sw.hidden !== false) sw.hidden = false;
    }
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
    /* 批410：tab 已移除——视图随动文案（标题/管理说明/互切链接）由 syncHead 承担 */
    syncHead(pn);
  }

  /* BUG-314 文案：四条如实来源说明（写一次，marker 幂等） */
  function fixNote(pn) {
    var note = q('.zf-ext-note:not(.zf-b410-mnote)', pn); /* 批410：管理说明行也是 .zf-ext-note，须排除防误改写 */
    if (!note || note.getAttribute('data-b400-note') === '1') return;
    note.setAttribute('data-b400-note', '1');
    /* 批410 BUG-319②：徽标「公开/私有」概念首次出现配一句话说明（徽标本体保留，BUG-306 口径不动） */
    note.innerHTML = '<span class="zf-b400-line">支持 .html / .htm，单文件不超过 5 MB。四种来源的区别（云链接旁的「公开/私有」小徽标表示：公开=任何人可打开，私有=要登录才能打开）：</span>'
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
      /* 批410 T3c 竞态加固：#page-module 上 app.js renderModule 的模块操作盒（含 #zfModEdit）
         也插在 .page-heading 之后——落位时识别它，排到其后（BUG-313「盒在 heading 之后」不变式保持） */
      var anchor = heading.nextSibling;
      if (anchor && anchor.nodeType === 1 && anchor !== box && anchor.querySelector && anchor.querySelector('#zfModEdit')) anchor = anchor.nextSibling;
      if (anchor) page.insertBefore(box, anchor); else page.appendChild(box);
    } else {
      page.insertBefore(box, page.firstChild);
    }
    return box;
  }

  /* 批410：已在场盒的落位复核——被模块操作盒挤到 heading 与操作盒之间则挪回操作盒之后 */
  function fixBoxOrder(page, heading, box) {
    if (!box || box.parentNode !== page || !heading || heading.parentNode !== page) return;
    var sib = heading.nextSibling;
    if (sib === box) return; /* 直接跟在 heading 后（模块操作盒不在场或排在盒后）——正确 */
    if (sib && sib.nodeType === 1 && sib !== box && sib.querySelector && sib.querySelector('#zfModEdit') && box.previousSibling === heading) {
      page.insertBefore(box, sib.nextSibling); /* refChild=null → 追加到页尾 */
    }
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
    var page = q(cat.page);
    var heading = page ? q('.page-heading', page) : null;
    if (page) fixBoxOrder(page, heading, box); /* 批410：落位复核（T3c 竞态加固） */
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

  /* ---------------- 批410 BUG-319①③：页面第二入口按钮 + 板块介绍 + 小按钮 title 目录 ---------------- */

  /* 诉求①：总览条上第二个独立入口按钮「已挂载管理」——与 #zfExtOpenPanel「挂载 HTML」并列，各自直达各自视图 */
  function ensureEntryBtn() {
    var strip = q('#zfExtStrip');
    if (!strip) return;
    var open = q('#zfExtOpenPanel', strip);
    if (!open || q('#zfB410ManageBtn', strip)) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.id = 'zfB410ManageBtn';
    b.className = 'btn btn-sm';
    b.setAttribute('data-b410-manage', '1');
    b.title = '打开已挂载页面管理：打开 / 改名 / 改大类 / 删除已挂载的页面';
    b.innerHTML = '<span>已挂载管理</span>';
    open.parentNode.insertBefore(b, open.nextSibling);
  }

  /* 诉求③：知识总览三卡（知识模块 / 待确认 / 最近足迹）顶部一句话——index.html 冻结，运行时注入 */
  var DASH_INTROS = [
    '每个知识模块是一套独立目录。点卡片进入对应模块，点右上角「新建模块」添加新模块。',
    '暂存还没想清楚的知识点：先收进来，稍后统一整理成正式节点。',
    '记录你最近打开和修改过的节点，方便快速回到上次的地方。'
  ];
  function paintDashboardIntros() {
    var heads = qa('#page-dashboard .dashboard-grid .section-head');
    for (var i = 0; i < heads.length && i < DASH_INTROS.length; i++) {
      var h = heads[i];
      if (h.getAttribute('data-b410-intro')) continue;
      var p = document.createElement('p');
      p.className = 'zf-b410-intro';
      p.textContent = DASH_INTROS[i];
      h.parentNode.insertBefore(p, h.nextSibling);
      h.setAttribute('data-b410-intro', '1'); /* 实况守卫：标记在 heading 上，dashboard 重渲换头即自动补 */
    }
  }

  /* 诉求③：各板块页顶部一句话说明（任务书点名：面试复盘/项目库/学习区(知识库首页)/收件箱/关联枢纽）。
     实况守卫同款：标记打在 .page-heading 上，页面重渲换头即自动补；挂载板块由 strip 说明行+面板说明行覆盖。 */
  var PAGE_INTROS = {
    '#page-interviews': '每场面试的问答和结论都记在这里：点开一场看细节，或新建一场开始记录。',
    '#page-projects': '从面试问题反推出的项目都收在这里，也可以手动登记；点进项目看它的关联问题。',
    '#page-module': '知识库首页：从这里进入各知识模块整理节点；挂在「学习文件」大类下的页面也会出现在这里。',
    '#page-inbox': '收件箱存放随手暂存的内容：确认后整理成正式知识点，不需要的可以删掉。',
    '#page-relations': '关联枢纽展示节点、面试问题、项目之间的联系，帮你发现还没连上的关系。'
  };
  function paintPageIntro(sel) {
    var page = q(sel);
    if (!page) return;
    var heading = page.querySelector('.page-heading');
    if (!heading || heading.getAttribute('data-b410-intro')) return;
    var p = document.createElement('p');
    p.className = 'zf-b410-intro';
    p.textContent = PAGE_INTROS[sel];
    heading.parentNode.insertBefore(p, heading.nextSibling);
    heading.setAttribute('data-b410-intro', '1');
  }

  /* 诉求③：#nodeModuleIntro 空态兜底一句（app.js 空态文案「尚未填写模块说明。」；不覆盖模块真实简介） */
  function syncNodeIntro() {
    var el = q('#nodeModuleIntro');
    if (!el) return;
    if ((el.textContent || '').trim() === '尚未填写模块说明。') {
      el.textContent = '这个模块还没写说明。模块页左侧是节点目录树，右侧是节点内容：从这里开始浏览和整理知识。';
    }
  }

  /* 诉求③：挂载总览条说明行追加「公开/私有」徽标口径（徽标首次出现配一句话说明） */
  function paintStripNote() {
    var sm = q('#zfExtStrip .zf-ext-head small') || q('#zfExtStrip small');
    if (!sm || sm.getAttribute('data-b410-note') === '1') return;
    sm.setAttribute('data-b410-note', '1');
    sm.textContent = sm.textContent.replace(/[。;\s]*$/, '') + '。链接旁的「公开 / 私有」小徽标：公开=任何人可打开，私有=要登录才能打开。';
  }

  /* 诉求③：小按钮 / chips / 行内操作钮 title 目录（2026-12-24 全站审计 /tmp/audit_b410.json 全清单落码）。
     口径：SEL 按稳定锚选择器套用（只填空、不覆盖其他模块已写的 title）；TEXT 按容器+按钮逐字文本套用；
     PFX 按容器+文本前缀套用（分组行等动态计数文案）。命中即打 data-b410-tt 防重复扫描。 */
  var SEL_TITLES = [
    ['button.zf-b272-ghead', '展开 / 收起这一组（按大类分组）'], /* b272 管理列表大类组行（▾/▸ 动态态，SEL 按类锚） */
    ['#heroSaveBtn', '把当前整理框内容存入收件箱，稍后统一整理'],
    ['.btn[data-route="knowledge"]', '回到知识库继续整理'],
    ['[data-it05-act="open"]', '查看关系图谱（当前节点 ±1 跳）'],
    ['#zfExtOpenPanel', '打开挂载面板（新增挂载：上传本地 HTML / 登记链接）'],
    ['[data-b86-act="aging-open"]', '打开久未整理清单（列出最近没动过的节点）'],
    ['[data-open="moduleModal"]', '新建知识模块'],
    ['.text-link[data-route="pending"]', '查看全部待确认条目'],
    ['[data-footprint="open"]', '只看最近打开过的节点'],
    ['[data-footprint="modified"]', '只看最近修改过的节点'],
    ['.btn[data-route="module"]', '回到模块首页'],
    ['[data-save-snapshot]', '保存当前节点的进度快照'],
    ['.tree-node', '打开这个节点'],
    ['.tree-add', '新建子节点（在当前选中节点下）'],
    ['.icon-btn[data-open="tagModal"]', '打开标签库（查看 / 绑定 / 解绑标签）'],
    ['[data-zf-rv="due"]', '打开到期复习清单'],
    ['[data-zf-rv="ok"]', '复习自评：记得（掌握度 +1 档）'],
    ['[data-zf-rv="fuzzy"]', '复习自评：有点模糊（掌握度不变）'],
    ['[data-zf-rv="fail"]', '复习自评：忘了（掌握度 −1 档）'],
    ['[data-zf-rv="skipped"]', '跳过这次复习（掌握度不变）'],
    ['[data-zf-rv="enqueue"]', '把节点加入复习队列（今天到期）'],
    ['[data-zf-rv="pause"]', '暂停这个节点的复习提醒'],
    ['#editNodeBtn', '进入 / 退出节点编辑'],
    ['[data-open="relationModal"]', '为当前节点建立关联'],
    ['[data-m7-act="open-list"]', '去面试复盘库'],
    ['#zfNewBlockSave', '把输入框内容存为新区块'],
    ['[data-zf-nm-goto="1"]', '去原始资料库，把这个节点与资料关联'],
    ['#nodePrevBtn', '上一节（同级前一个节点）'],
    ['#nodeNextBtn', '下一节（同级后一个节点）'],
    ['.outline-link', '页面内跳转：滚动到对应的正文区块'],
    ['[data-it16-act="toggle"]', '展开 / 收起这一栏'],
    ['[data-it16-act="copy-id"]', '复制这一栏内容的 ID'],
    ['.zf16-tagbtn', '打开标签库（绑定 / 解绑当前节点的标签）'],
    ['[data-tab-target="overview"]', '关联总览（六组关联一览）'],
    ['[data-tab-target="repair"]', '待修复的关联（口径变化后失效的）'],
    ['[data-tab-target="pending"]', '待连接的关联'],
    ['.zf-b236-go', '打开这条关联指向的节点'],
    ['[data-it13-act="toggle"]', '显示 / 隐藏结构热度标注'],
    ['[data-zf23-filter]', '按这个状态筛选'],
    ['[data-open="pendingModal"]', '新增待确认记录'],
    ['[data-pending-filter="all"]', '筛选：全部待确认'],
    ['[data-pending-filter="node"]', '筛选：节点里的待确认'],
    ['[data-pending-filter="status"]', '筛选：状态位上的待确认'],
    ['[data-pending-filter="inbox"]', '筛选：收件箱里的待确认'],
    ['[data-open="newProjectModal"]', '新建项目档案'],
    ['[data-zf-m6-act="toggle-archived"]', '显示 / 隐藏已归档项目'],
    ['[data-zf-m6-act="toggle-deleted"]', '显示 / 隐藏已删除项目'],
    ['[data-zf-m6-act="new"]', '新建项目档案'],
    ['[data-zf-m6-act="reverse"]', '从面试问题反推项目（自动建立关联）'],
    ['[data-zf-m6x-act="blind-add-db"]', '手动登记项目（不经面试）'],
    ['[data-zf-m6x-act="blind-reload-db"]', '刷新项目列表（重新拉取服务器数据）'],
    ['#compareAnswersBtn', '对比同一问题在多场面试里的回答'],
    ['[data-open="interviewModal"]', '新建一场面试复盘'],
    ['[data-m7-act="toggle-result"]', '按面试结果筛选场次'],
    ['[data-m7-act="clear-filter"]', '清空全部筛选条件'],
    ['[data-m7-act="new-session"]', '新建第一场面试复盘'],
    ['#resourceTabBtn', '打开原始资料库（整理前的资料存放处）'],
    ['#addInboxBtn', '把内容放入收件箱稍后整理'],
    ['[data-zf-inbox-mode="group"]', '收件箱按日期分组显示'],
    ['[data-zf-inbox-mode="flat"]', '收件箱平铺显示（不分组）'],
    ['[data-b76-act="ledger-refresh"]', '刷新收件箱账本'],
    ['#zfBackToModules', '返回知识模块列表（总览页）'],
    ['#zfModEdit', '编辑模块名称和说明'],
    ['#zfModArchive', '归档模块（收起不常用模块，可再展开）'],
    ['#zfModUp', '模块上移一位'],
    ['#zfModDown', '模块下移一位'],
    ['#zfModDelete', '删除模块（需二次确认）'],
    ['#moduleImpactBtn', '结构预演：查看调整会影响哪些节点'],
    ['[data-zf-b273="1"]', '查看这个模块关联的原始资料'],
    ['[data-zo-mastery-filter]', '按掌握度筛选节点'],
    ['.text-link[data-route="relations"]', '去关联枢纽处理待办关联'],
    ['#zfArchToggle', '展开 / 收起已归档模块'],
    ['.text-link[data-route="snapshots"], [data-route="snapshots"].subnav-btn', '去快照页查看进度与状态流水'],
    ['[data-b103-act="kind"]', '按快照种类筛选'],
    ['#zfB103RetBtn', '设置快照自动保留规则'],
    ['[data-tab-target="snapshots"]', '进度快照列表'],
    ['[data-tab-target="events"]', '状态变更流水'],
    ['.import-tab', '切换导入方式'],
    ['#parseImportBtn', '解析导入框内容，生成预览'],
    ['#zfMatWholeSave', '把导入内容整篇存入资料库'],
    ['[data-b76-act="raw-import"]', '把导入框内容整篇存为原始资料（不解析）'],
    ['[data-b76-act="raw-goto-lib"]', '去资料库把原文拆解成节点'],
    ['[data-route="lock"]', '预览访问口令校验页'],
    ['[data-tab-target="export"]', '导出面板'],
    ['[data-tab-target="backup"]', '备份与恢复'],
    ['[data-tab-target="versions"]', '整库版本历史'],
    ['[data-tab-target="access"]', '访问口令设置'],
    ['[data-tab-target="dictionary"]', '类型字典与配置'],
    ['.export-option', '选择这种导出格式'],
    ['#zfExportPreviewBtn', '预览将要导出的内容'],
    ['#exportMarkdownBtn', '导出 Markdown 模板文件（可重新导入）'],
    ['#zfExportReader', '导出阅读版文件（仅供阅读，不可回灌）'],
    ['#searchPendingBtn', '只搜索待确认条目'],
    ['[data-restore]', '把这条记录恢复到原处'],
    ['#zfExtCancel', '关闭挂载面板'],
    ['#zfExtDo', '确认挂载（保存选中的本地 HTML 文件）'],
    ['#zfExtCatNewDo', '确认新建大类'],
    ['#zfB272UrlDo', '把填写的链接登记为挂载（记录在本机）'],
    ['#zfB272UrlCatNewDo', '确认新建大类'],
    ['#zfB355Do', '把链接加入云端清单（登录后换设备可见）'],
    ['#zfB355CatNewDo', '确认新建大类'],
    ['#zfB368Do', '上传到私有存储桶并挂载（打开时需登录）'],
    ['#zfB272CatsHead', '展开 / 收起大类管理（新建 / 改名 / 删除大类）'],
    ['#zfB272CatNewDo', '确认新建大类'],
    ['[data-b272-cat-rename]', '修改这个大类的名称'],
    ['[data-b272-cat-del]', '删除这个大类（先点一次进入确认，再点一次生效）'],
    /* 批410 补：线上复验 L4 实测缺口（diag5 逐页 dump 取稳定属性钩子） */
    ['[data-resolve-pending]', '把这条待确认条目标记为已确认'],
    ['[data-restore-pending]', '把这条已删除条目恢复到待确认列表'],
    ['[data-m7-act="toggle-trash"]', '展开 / 收起已删除的面试场次'],
    ['#page-inbox .date-head', '展开 / 收起这一天的收件箱条目'],
    ['[data-zf-snap-open]', '打开这个快照当时的节点视图（只读）'],
    ['[data-zf-b113-act="lookup"]', '查看这个导入批次的原始稿件'],
    ['[data-zf-b113-act="copy"]', '复制这个导入批次的批次号'],
    ['[data-undo-batch]', '撤销这个批次导入的所有条目'],
    ['[data-zf-block-trash-restore]', '把这条内容从回收站恢复到原节点']
  ];
  var TEXT_TITLES = [
    ['#page-projects', '导入项目', '从外部资料导入项目档案'],
    ['#page-projects', '刷新', '刷新项目列表'],
    ['#page-interviews', '搜索', '按关键词搜索面试场次'],
    ['#page-inbox', '刷新', '刷新收件箱账本'],
    ['#page-search', '搜索', '执行搜索'],
    ['#page-search', '全部类型', '搜索范围：全部类型'],
    ['#zfExtPanel', '打开', '在新标签页打开这个挂载页面'],
    ['#page-inbox', '标记已确认', '把这条收件箱条目标记为已确认'],
    ['#page-inbox', '已撤回', '该条目已撤回（不可再操作）']
  ];
  var PFX_TITLES = [
    ['#zfExtShelfList', '▾', '展开 / 收起这一组（按大类分组）'],
    ['#zfExtShelfList', '▸', '展开 / 收起这一组（按大类分组）'],
    ['#page-inbox', '收件箱是空的', '收件箱暂无条目']
  ];
  function applyTitles() {
    try {
      for (var i = 0; i < SEL_TITLES.length; i++) {
        var els = qa(SEL_TITLES[i][0]);
        for (var k = 0; k < els.length; k++) {
          var el = els[k];
          if (el.getAttribute && el.getAttribute('data-b410-tt')) continue;
          if (!el.getAttribute) continue;
          el.setAttribute('data-b410-tt', '1');
          if (!el.title) el.title = SEL_TITLES[i][1];
        }
      }
      var j, m, btns, b;
      for (j = 0; j < TEXT_TITLES.length; j++) {
        btns = qa(TEXT_TITLES[j][0] + ' button, ' + TEXT_TITLES[j][0] + ' [role="button"]');
        for (m = 0; m < btns.length; m++) {
          b = btns[m];
          if (b.getAttribute('data-b410-tt')) continue;
          if (!b.title && b.textContent.trim() === TEXT_TITLES[j][1]) {
            b.title = TEXT_TITLES[j][2];
            b.setAttribute('data-b410-tt', '1');
          }
        }
      }
      for (j = 0; j < PFX_TITLES.length; j++) {
        btns = qa(PFX_TITLES[j][0] + ' button, ' + PFX_TITLES[j][0] + ' [role="button"]');
        for (m = 0; m < btns.length; m++) {
          b = btns[m];
          if (b.getAttribute('data-b410-tt')) continue;
          if (!b.title && b.textContent.trim().indexOf(PFX_TITLES[j][1]) === 0) {
            b.title = PFX_TITLES[j][2];
            b.setAttribute('data-b410-tt', '1');
          }
        }
      }
    } catch (e) { /* title 目录套用异常不影响主流程 */ }
  }

  /* 批410 页面级装饰统一入口（render 钩 + 面板 setup 共用，全幂等） */
  function paintPageIntros() {
    ensureEntryBtn();
    paintStripNote();
    paintDashboardIntros();
    for (var pg in PAGE_INTROS) { paintPageIntro(pg); } /* 批410 BUG-319③：各板块页顶部一句话 */
    syncNodeIntro();
    applyTitles();
  }

  /* title 目录套用观察者：body childList+subtree（各模块动态渲染的 chips/行内钮），1s 节流 + guardRun 熔断；
     applyTitles 只写属性（title/data-b410-tt）不增删节点，观察 childList 零回环 */
  function attachTitleMo() {
    if (S.titleMo || !window.MutationObserver) return;
    S.titleMo = new MutationObserver(function () { titlesThrottled(); });
    S.titleMo.observe(document.body, { childList: true, subtree: true });
  }

  /* ---------------- 观察者（二闸·最小化 + 三闸·去抖收敛） ---------------- */
  function debounce(fn, ms) {
    var t = null;
    return function () { if (t) clearTimeout(t); t = setTimeout(function () { t = null; fn(); }, ms); };
  }
  /* 批410 修正：body 级突变在真实数据下常发（~16/s），纯 350ms 去抖被无限推后（线上实测 title 目录套用饿死）；
     改 1s 节流（保证尾沿必执行），上限 1/s 远低于熔断 15/s，applyTitles 幂等只写属性零回环 */
  function throttle(fn, ms) {
    var last = 0, timer = null;
    return function () {
      var now = Date.now();
      if (!timer) {
        var waitMs = last + ms - now;
        if (waitMs <= 0) { last = now; fn(); return; }
        timer = setTimeout(function () { timer = null; last = Date.now(); fn(); }, waitMs);
      }
    };
  }
  var setupDebounced = null;
  var paintDebounced = null;
  var titlesThrottled = null;

  function setup() {
    if (!guardRun('setup')) return;
    var pn = q('#zfExtPanel');
    if (!pn) return;
    ensureHead(pn);
    fixNote(pn);
    routeChildren(pn);
    applyTab(pn);
    ensureEntryBtn(); /* 批410 BUG-319①：总览条第二入口按钮 */
    paintStripNote(); /* 批410 BUG-319③：strip 说明行徽标口径 */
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

  /* ---------------- 事件（window 捕获相位，先于 app.js document 分发器） ---------------- */
  function onWinClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    /* 批410 BUG-319①：面板内互切文字链接 */
    var swap = t.closest('[data-b410-switch]');
    if (swap) {
      e.preventDefault(); e.stopPropagation();
      var sv = swap.getAttribute('data-b410-switch');
      if (sv === 'add' || sv === 'manage') { S.tab = sv; applyTab(); }
      return;
    }
    /* 批410 BUG-319①：页面第二入口「已挂载管理」——直达管理视图：置视图后合成点击
       #zfExtOpenPanel 借 app.js openExtPanel 开面板；S.synthManage 防下面「入口重置为 add」误吃这次合成点击 */
    if (t.closest('#zfB410ManageBtn')) {
      e.preventDefault(); e.stopPropagation();
      S.tab = 'manage'; applyTab();
      var open = q('#zfExtOpenPanel');
      if (open) { S.synthManage = true; try { open.click(); } catch (err) {} S.synthManage = false; }
      return;
    }
    /* 批410 BUG-319①：点「挂载 HTML」入口默认进新增视图（上次停在管理视图时也能回到新增）；
       合成点击（synthManage）不重置——管理入口正是借道这个按钮 */
    if (!S.synthManage && t.closest('#zfExtOpenPanel, #zfExtAddBtn')) {
      S.tab = 'add'; applyTab();
      return;
    }
    /* 批410 兼容锚：旧缓存页 [data-b400-tab] 识别保留（防呆；面板已不再渲染 tab） */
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
    attachTitleMo(); /* 批410 BUG-319③：动态渲染小按钮 title 目录套用 */
    setup();
    paintAllBoxes();
    paintPageIntros();
  }

  ZM.define('b400', {
    init: function (api) {
      A = api;
      ensureStyle();
      setupDebounced = debounce(setup, 80);
      paintDebounced = debounce(function () { if (guardRun('paint')) paintAllBoxes(); }, 150);
      titlesThrottled = throttle(function () { if (guardRun('titles')) paintPageIntros(); }, 1000);
      window.addEventListener('click', onWinClick, true);
      boot();
      if (typeof ZM.on === 'function') ZM.on('render', function () { setup(); paintAllBoxes(); paintPageIntros(); });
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
        setup: function () { setup(); },
        /* 批410 探针：QA/冒烟断言新入口与覆盖口径 */
        manageBtn: function () { return !!q('#zfB410ManageBtn'); },
        manageBtnText: function () { var b = q('#zfB410ManageBtn'); return b ? b.textContent.trim() : null; },
        panelTitle: function () { var t = q('#zfExtPanelTitle'); return t ? t.textContent : null; },
        tabsInPanel: function () { return qa('#zfExtPanel .zf-b400-tab').length; },
        switchLinks: function () { return qa('#zfExtPanel [data-b410-switch]').length; },
        mnote: function () { var m = q('#zfExtPanel .zf-b410-mnote'); return m ? m.textContent : null; },
        intros: function () { return qa('.zf-b410-intro').length; },
        covered: function () { return qa('[data-b410-tt]').length; },
        untitledVisible: function () {
          return qa('button, [role="button"]').filter(function (b) {
            var vis = false;
            try { vis = !!(b.offsetWidth || b.offsetHeight || b.getClientRects().length); } catch (e) {}
            return vis && !b.title && (b.textContent || '').trim().length > 0;
          }).map(function (b) { return (b.id ? '#' + b.id : (b.className || 'btn')) + ' :: ' + b.textContent.trim().slice(0, 30); });
        }
      };
    }
  });
})();
