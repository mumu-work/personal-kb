/* 知返 · 批次三五九（挂载条目分类/描述体验三件修）
   用户原话（2026-12-18）：「六西格玛的无法选择分类还有他的描述啊。挂到哪个大类，
   这个html就会出现在哪个大类吗？不然我分类是为了什么，总能快速定位吧」
   三件事（运行时注入，index.html 冻结不动；app.js 仅 extRows/extPaint 两处外科改动 + 注册行）：
   ① 内置条目（builtin:six-sigma-ch1「六西格玛 · 第一章」）收编进云端清单 mount_links——
     登录后首次评估时若清单里没有该 URL 的行，自动播种一条（名称/URL/描述/大类=学习文件），
     随后置 window.ZF_B359_HIDE_BUILTIN=true 让 app.js extRows() 整体滤掉硬编码内置项
     （chips/资料架/面板/计数 DOM 零残留），此后与普通云端条目同套编辑/删除/同步；
     用户删掉云端行后（localStorage zf.b359.v1.seeded 已置位）不重播种、硬编码内置项
     回归兜底——条目永不丢失。已知边界（交付已披露）：换全新浏览器且用户已删除过播种行时
     会再播种一次（无新 SQL 不做服务端墓碑）；把播种行的 URL 改走时内置项同样回归，
     与被改的行并存（用户主动行为，非数据丢失）。
   批381 BUG-308 加固：播种决策改看服务端实况（srvSeedRows 直读 mount_links + isSeedUrl
     同口径过滤），不再只信 rowsNow() 的 ZF_B355 本地缓存（竞态窗口未映出他端种子行=
     双播种根因）——插入前先查（已有直接收编/转 dedupeNow，实况查询失败不盲播），
     插入后立即回读对账（>1 转既有 dedupeNow 撤多余，含己方刚插行）；dedupeNow 与
     canonical 种子行（保留 created_at 最早一条）语义均不动。
   ② b272 编辑表单补「描述」字段（#zfB272EdDesc，与挂载时 #zfB272UrlDesc 同字段 rec.desc，
     空串即清除）——改动在 mod-b272.js 本体，本模块只负责详情层同步兜底（无）。
   ③ 总览区按大类分组：#zfExtChips（知识总览横条）与 #zfExtShelfList（资料架）的 chips
     由本模块收拢进 .zf-b359-group 分组壳（大类小标题 + 组内 chips）；组序 = localStorage
     zf.mountcats.v1 cats 顺序 → 云端独有大类临时组（首见序）→ 未分类兜底最后；
     云端 chip 按服务端 category 名归组（与 b355 面板口径一致，无同名补临时组）；
     分组判据 sig + DOM 实况双重校验防自激（BUG-264 教训），b272 改大类重铺面板行 /
     b355 增删改 chip / app.js extPaint 整片重铺均经 MutationObserver 触发重分组。
   零新 SQL（mount_links 表已就绪），index.html 不动。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-b359] 加载器未就绪，批次三五九放弃初始化'); return; }

  var A = null; /* MF.api */
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function toast(m) { try { if (A && A.toast) A.toast(m); } catch (e) {} }
  function SB() { return window.SB || null; }
  function authed() { var s = SB(); return !!(s && s.session && s.session.access_token); }

  var TABLE = 'mount_links';
  var SEED_URL = 'six-sigma-ch1.html';
  var SEED = { name: '六西格玛 · 第一章', url: SEED_URL, description: '', category: '学习文件', sort: 0 };
  var FLAG_KEY = 'zf.b359.v1';   /* {seeded:true}：播种成功或观测到播种行后置位；删除后不复活 */
  var CAT_KEY = 'zf.mountcats.v1'; /* 与 b272/b355 同键：大类清单（只读 cats 顺序） */
  var PRESET_CATS = [
    { id: 'cat-preset-interview', name: '面试文件' },
    { id: 'cat-preset-project', name: '项目文件' },
    { id: 'cat-preset-study', name: '学习文件' }
  ];

  var S = { hide: false, busy: false, groupedSig: {}, evalT: null, evalTries: 0, groupT: null };

  /* ---------------- 旗标（localStorage，防同浏览器重复播种/删除后复活） ---------------- */
  function loadFlag() {
    try { return JSON.parse(localStorage.getItem(FLAG_KEY) || 'null') || {}; } catch (e) { return {}; }
  }
  function saveFlag(f) { try { localStorage.setItem(FLAG_KEY, JSON.stringify(f)); } catch (e) {} }

  /* ---------------- 服务端写（REST 表直连 + 401 刷新重试一次，与 b355 同构） ---------------- */
  function req(fn) {
    return fn().catch(function (err) {
      if (err && err.status === 401 && SB() && SB().session && SB().session.refresh_token) {
        return SB().refresh().then(function (ok) {
          if (!ok) throw err;
          return fn();
        });
      }
      throw err;
    });
  }

  function rowsNow() {
    var p = window.ZF_B355;
    return (p && typeof p.rows === 'function') ? (p.rows() || []) : [];
  }
  function loadedNow() {
    var p = window.ZF_B355;
    return !!(p && typeof p.loaded === 'function' && p.loaded());
  }
  function isSeedUrl(u) {
    return !u || u === SEED_URL || /(^|\/)six-sigma-ch1\.html$/i.test(String(u || ''));
  }

  /* ================= ① 内置条目收编 ================= */
  function applyHide(on) {
    on = !!on;
    if (S.hide === on) return;
    S.hide = on;
    window.ZF_B359_HIDE_BUILTIN = on;
    /* 隐藏开关翻转后重铺三处总览区（chips/资料架/面板行/计数），随后 MO 触发 ③ 重分组 */
    if (typeof window.ZF_EXT_PAINT === 'function') { try { window.ZF_EXT_PAINT(); } catch (e) { console.error(e); } }
  }

  /* ---------------- 批381 BUG-308 加固：播种决策看服务端实况，不看本地缓存 ---------------- */
  /* 直读服务端 mount_links 再按 isSeedUrl 客户端过滤（与 evaluate 的播种判定同口径）。
     rowsNow() 读的是 ZF_B355 本地缓存——新鲜浏览器/多标签竞态窗口内缓存可能尚未映出
     他端刚 POST 的种子行（BUG-308 双播种根因），故播种与对账都必须查服务端实况。 */
  function srvSeedRows() {
    return req(function () { return SB().table(TABLE, 'select=id,name,url,category,sort,created_at&order=created_at.asc'); })
      .then(function (rows) {
        var out = [];
        (rows || []).forEach(function (r) { if (r && isSeedUrl(r.url)) out.push(r); });
        return out;
      });
  }

  function seedNow() {
    if (S.busy) return;
    S.busy = true;
    /* 批368：播种即私有口径（visibility+storage_path，SQL #51 字段）。SQL #51 未执行的
       窗口期列不存在（PGRST204/42703）→ 自动回落旧五要素载荷重试一次；
       SQL #51 执行时其 §3 回填会把该行补成私有，两条路径殊途同归。 */
    var legacy = { name: SEED.name, url: SEED.url, description: SEED.description, category: SEED.category, sort: SEED.sort };
    var payload = Object.assign({}, legacy, { visibility: 'private', storage_path: SEED.url });
    var ins = function (p) { return req(function () { return SB().insert(TABLE, p, '*'); }); };
    /* 批381 BUG-308 幂等加固①：插入前先查服务端实况——已有种子行直接收编（>1 转既有
       dedupeNow 自愈），不再插入；实况查询失败则不盲播（盲播正是 BUG-308 缺口），下轮再试 */
    srvSeedRows().then(function (seeds) {
      if (seeds.length > 1) {
        S.busy = false;
        console.warn('[mod-b359] 服务端已有 ' + seeds.length + ' 条种子行，转既有去重自愈（未插入）');
        dedupeNow(seeds);
        return;
      }
      if (seeds.length === 1) {
        /* 服务端已有（本地缓存竞态窗口未映出）：收编即可，不重复播种 */
        S.busy = false;
        saveFlag({ seeded: true });
        applyHide(true);
        var p0 = window.ZF_B355;
        if (p0 && typeof p0.reload === 'function') {
          Promise.resolve(p0.reload()).then(function () { evaluate(); }).catch(function () { evaluate(); });
        } else evaluate();
        return;
      }
      ins(payload)
        .catch(function (err) {
          var code = String((err && err.body && err.body.code) || '');
          var msg = String((err && err.message) || '') + ' ' + String((err && err.body && err.body.message) || '');
          if (code === 'PGRST204' || code === '42703' || (err && err.status === 400 && /visibility|storage_path/i.test(msg))) return ins(legacy);
          throw err;
        })
        .then(function (res) {
          /* 批381 BUG-308 幂等加固②：插入落库后立即回读服务端实况对账——竞态窗口内他端
             同播时此刻会看到 >1 条，转既有 dedupeNow 保留 created_at 最早一条、撤销多余
             （含己方刚插的行），多标签/新鲜浏览器并发首开不再残留重复种子 */
          return srvSeedRows().then(function (after) {
            if (after.length > 1) {
              S.busy = false;
              console.warn('[mod-b359] 播种后回读检出 ' + after.length + ' 条种子行（竞态同播），转去重自愈');
              dedupeNow(after);
              return;
            }
            S.busy = false;
            var rec = Array.isArray(res) ? res[0] : res;
            saveFlag({ seeded: true });
            try { toast('已把「六西格玛 · 第一章」收编进云端清单——现在可改名称、说明与大类，换浏览器也同步'); } catch (e) {}
            var p = window.ZF_B355;
            if (p && typeof p.reload === 'function') {
              Promise.resolve(p.reload()).then(function () { evaluate(); }).catch(function () { evaluate(); });
            } else evaluate();
          });
        })
        .catch(function (err) {
          S.busy = false;
          console.warn('[mod-b359] 内置条目播种失败（下轮触发会再试）：' + (err && err.message ? err.message : err));
        });
    }, function (err) {
      S.busy = false;
      console.warn('[mod-b359] 播种前服务端实况查询失败（不盲播，下轮触发会再试）：' + (err && err.message ? err.message : err));
    });
  }

  function dedupeNow(seeds) {
    /* 多端并发首开竞态自愈：保留 created_at 最早一条，其余走产品自身 REST DELETE（b355 srvRemove 同路） */
    S.busy = true;
    var keep = seeds[0];
    for (var i = 1; i < seeds.length; i++) {
      if (String(seeds[i].created_at || '') < String(keep.created_at || '')) keep = seeds[i];
    }
    var rest = seeds.filter(function (r) { return r !== keep; });
    Promise.all(rest.map(function (r) {
      return req(function () { return SB().remove(TABLE, 'id=eq.' + encodeURIComponent(r.id)); });
    }))
      .then(function () {
        S.busy = false;
        console.warn('[mod-b359] 检测到 ' + seeds.length + ' 条重复播种的内置条目，已自愈保留最早一条');
        var p = window.ZF_B355;
        if (p && typeof p.reload === 'function') {
          Promise.resolve(p.reload()).then(function () { evaluate(); }).catch(function () { evaluate(); });
        } else evaluate();
      })
      .catch(function (err) {
        S.busy = false;
        console.warn('[mod-b359] 重复条目去重失败（下轮触发会再试）：' + (err && err.message ? err.message : err));
      });
    return true;
  }

  function evaluate() {
    if (!authed()) { applyHide(false); return; } /* 未登录：硬编码内置项照常显示（本地渲染链不动） */
    if (!loadedNow()) {
      /* 云端清单首拉未完成（b355 init/render/面板打开是异步拉）——短退避重试，防抢跑重复播种 */
      if (S.evalT) return;
      if (S.evalTries > 50) return;
      S.evalTries++;
      S.evalT = setTimeout(function () { S.evalT = null; evaluate(); }, 600);
      return;
    }
    S.evalTries = 0;
    var rows = rowsNow();
    var seeds = [];
    for (var ri = 0; ri < rows.length; ri++) if (isSeedUrl(rows[ri] && rows[ri].url)) seeds.push(rows[ri]);
    if (seeds.length > 1) {
      /* 多端并发首开竞态：各自 POST 过一条（本机 flag 只防本端）——自愈去重，保留 created_at 最早一条 */
      if (S.busy) return;
      if (dedupeNow(seeds)) return;
    }
    if (seeds.length === 1) {
      var f = loadFlag();
      if (!f.seeded) saveFlag({ seeded: true }); /* 其他浏览器播的：本机也记位，防本机误再播 */
      applyHide(true);
      return;
    }
    var f2 = loadFlag();
    if (f2.seeded) {
      /* 本机播过且云端已无该行 = 用户删过（或改走过 URL）：不复活、内置项回归兜底显示 */
      applyHide(false);
      return;
    }
    seedNow();
  }
  function scheduleEvaluate() {
    if (S.evalT) return;
    S.evalT = setTimeout(function () { S.evalT = null; S.evalTries = 0; evaluate(); }, 80);
  }

  /* ================= ③ 总览区按大类分组 ================= */
  function loadCatState() {
    var st = null;
    try { st = JSON.parse(localStorage.getItem(CAT_KEY) || 'null'); } catch (e) { st = null; }
    if (!st || typeof st !== 'object' || !Array.isArray(st.cats)) {
      st = { v: 1, cats: PRESET_CATS.map(function (c) { return { id: c.id, name: c.name }; }), collapsed: {} };
    }
    return st;
  }
  /* 本地挂载条目的大类（IndexedDB zf.mounts.v1 meta，只读事务，version 1 不动） */
  function metaMap() {
    return new Promise(function (res) {
      if (!window.indexedDB) { res({}); return; }
      var out = {};
      try {
        var rq = indexedDB.open('zf.mounts.v1', 1);
        rq.onsuccess = function () {
          var db = rq.result;
          try {
            var tx = db.transaction(['meta'], 'readonly');
            var g = tx.objectStore('meta').getAll();
            g.onsuccess = function () { (g.result || []).forEach(function (r) { if (r && r.id) out[r.id] = r; }); };
            tx.oncomplete = function () { try { db.close(); } catch (e) {} res(out); };
            tx.onerror = function () { try { db.close(); } catch (e) {} res(out); };
          } catch (e) { try { db.close(); } catch (e2) {} res(out); }
        };
        rq.onerror = function () { res({}); };
        rq.onupgradeneeded = function () { /* 已存在同版本库；不该走到升级——只读兜底 */ };
      } catch (e) { res({}); }
    });
  }

  function domGrouped(box) {
    if (!box.querySelector('.zf-b359-group')) return false;
    var kids = box.children;
    for (var i = 0; i < kids.length; i++) {
      if (kids[i].classList && kids[i].classList.contains('zf-ext-chip')) return false; /* 游离 chip = 未分组 */
    }
    return true;
  }

  function groupBox(box, map) {
    var chips = qa('.zf-ext-chip', box);
    if (!chips.length) {
      if (box.querySelector('.zf-b359-group')) { while (box.firstChild) box.removeChild(box.firstChild); }
      delete S.groupedSig[box.id];
      return;
    }
    var cloud = {};
    rowsNow().forEach(function (r) { if (r && r.id) cloud[r.id] = r.category || '未分类'; });
    var st = loadCatState();
    var nameById = {};
    st.cats.forEach(function (c) { nameById[c.id] = c.name; });
    var entries = chips.map(function (el) {
      var key = el.getAttribute('data-b355-open') || el.getAttribute('data-b368-open') || el.getAttribute('data-ext-open') || ''; /* 批368：私有 chip 打开属性分流到 data-b368-open，分组键同步认 */
      var cat;
      if (el.getAttribute('data-b355') === '1') cat = cloud[key] || '未分类';       /* 云端 chip：服务端 category 名 */
      else if (/^builtin:/.test(key)) cat = '未分类';                                 /* 硬编码内置（收编前/回归兜底期） */
      else { var rec = map[key]; cat = (rec && rec.cat && nameById[rec.cat]) || '未分类'; } /* 本地挂载：meta.cat → 大类名 */
      return { el: el, key: key, cat: cat };
    });
    /* 组序：本地 cats 顺序 → 云端独有大类临时组（首见序）→ 未分类兜底最后（与面板同口径） */
    var order = [];
    st.cats.forEach(function (c) { if (order.indexOf(c.name) < 0) order.push(c.name); });
    entries.forEach(function (e) { if (e.cat !== '未分类' && order.indexOf(e.cat) < 0) order.push(e.cat); });
    var ui = order.indexOf('未分类');
    if (ui >= 0) order.splice(ui, 1);
    order.push('未分类');
    var groups = {};
    entries.forEach(function (e) { (groups[e.cat] = groups[e.cat] || []).push(e); });
    var sig = order.filter(function (n) { return groups[n] && groups[n].length; }).map(function (n) {
      return n + ':' + groups[n].map(function (e) { return e.key; }).join(',');
    }).join('|');
    /* 幂等守卫：sig 一致且 DOM 实况已分组（组壳在位、无游离 chip）才跳过（BUG-264 教训） */
    if (S.groupedSig[box.id] === sig && domGrouped(box)) return;
    S.groupedSig[box.id] = sig;
    while (box.firstChild) box.removeChild(box.firstChild);
    order.forEach(function (n) {
      var list = groups[n];
      if (!list || !list.length) return;
      var g = document.createElement('div');
      g.className = 'zf-b359-group';
      g.setAttribute('data-b359-cat', n);
      var h = document.createElement('div');
      h.className = 'zf-b359-ghead';
      h.textContent = n;
      g.appendChild(h);
      var body = document.createElement('div');
      body.className = 'zf-b359-gbody';
      list.forEach(function (e) { body.appendChild(e.el); });
      g.appendChild(body);
      box.appendChild(g);
    });
  }

  function groupNow() {
    var boxes = [q('#zfExtChips'), q('#zfExtShelfList')].filter(Boolean);
    if (!boxes.length) return;
    metaMap().then(function (map) {
      boxes.forEach(function (box) { try { groupBox(box, map || {}); } catch (e) { console.error(e); } });
    });
  }
  function scheduleGroup() {
    if (S.groupT) return;
    S.groupT = setTimeout(function () { S.groupT = null; groupNow(); }, 80);
  }

  /* ---------------- 观察与触发 ---------------- */
  function relTarget(r) {
    var t = r.target;
    if (!t || t.nodeType !== 1) return false;
    try {
      return !!(t.closest && (t.closest('#zfExtChips') || t.closest('#zfExtShelfList') || t.closest('#zfExtRows')));
    } catch (e) { return false; }
  }
  function onMut(recs) {
    var needGroup = false, needEval = false;
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (r.type === 'attributes') {
        /* 面板由隐藏转可见 → 评估播种（面板打开会触发 b355 拉云端清单） */
        if (r.target && r.target.id === 'zfExtPanel' && r.target.hidden === false) needEval = true;
        continue;
      }
      if (r.type !== 'childList') continue;
      if (relTarget(r)) { needGroup = true; continue; }
      for (var j = 0; j < r.addedNodes.length; j++) {
        var n = r.addedNodes[j];
        if (n && n.nodeType === 1 && (n.id === 'zfExtStrip' || n.id === 'zfExtShelf' || n.id === 'zfExtPanel')) { needGroup = true; needEval = true; }
      }
    }
    if (needGroup) scheduleGroup();
    if (needEval) scheduleEvaluate();
  }

  function ensureStyle() {
    if (q('#zfB359Style')) return;
    var st = document.createElement('style');
    st.id = 'zfB359Style';
    st.textContent = [
      /* 宿主容器是 flex-wrap 横排：分组壳占满一行才能纵向堆叠，组内 chips 重新横向换行 */
      'body #zfExtStrip .zf-ext-chips .zf-b359-group{width:100%;display:flex;flex-direction:column;gap:5px}',
      'body #zfExtShelf .zf-ext-shelf-list .zf-b359-group{width:100%;display:flex;flex-direction:column;gap:5px}',
      'body .zf-b359-ghead{font-size:11px;color:var(--muted,#7b8781);letter-spacing:.03em;line-height:1.4}',
      'body .zf-b359-gbody{display:flex;flex-wrap:wrap;gap:8px}',
      'body .zf-b359-group + .zf-b359-group{margin-top:2px}'
    ].join('\n');
    document.head.appendChild(st);
  }

  ZM.define('b359', {
    init: function (api) {
      A = api;
      ensureStyle();
      if (window.MutationObserver && document.body) {
        var mo = new MutationObserver(onMut);
        mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
      }
      /* 登录后首轮 render（模块加载早于登录）→ 评估播种 + 重分组 */
      if (typeof ZM.on === 'function') ZM.on('render', function () { scheduleEvaluate(); scheduleGroup(); });
      scheduleEvaluate();
      scheduleGroup();
      /* 探针：QA/冒烟用 */
      window.ZF_B359 = {
        version: 'b359',
        hidden: function () { return !!window.ZF_B359_HIDE_BUILTIN; },
        seeded: function () { return !!loadFlag().seeded; },
        flag: function () { return loadFlag(); },
        evaluate: function () { S.evalTries = 0; return evaluate(); },
        group: function () { S.groupedSig = {}; return groupNow(); },
        groups: function (sel) {
          var box = q(sel || '#zfExtChips');
          if (!box) return [];
          return qa('.zf-b359-group', box).map(function (g) {
            return { cat: g.getAttribute('data-b359-cat') || '', chips: qa('.zf-ext-chip', g).length };
          });
        }
      };
    }
  });
})();
