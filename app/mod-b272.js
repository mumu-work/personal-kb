/* 知返 · 批次二七二（M8-F13 扩展 · 挂载条目自定义命名 + 大类归属 + 大类间移动 + 链接挂载）
   背景（暮暮 2026-12-15 08:43 原话定稿）：「挂载的话，我先手工传吧，但是我要求我上传的 html
   可以命名自己移动位置，因为我有的是面试文件，有的是项目文件，有的是学习文件，至少能让我
   决定放在哪个大类。在知返这里。」存储方案=用户手工把 html 传到 GitHub 仓库静态目录
   （six-sigma-ch1.html 先例），知返侧负责命名 / 大类归属 / 移动 / 分组展示。
   四件事：
   ① 大类体系：预置「面试文件 / 项目文件 / 学习文件」三类 + 固定兜底「未分类」（虚拟、不可删）；
     用户可自建 / 重命名 / 删除大类（重名拦截；删除前提示该大类下 N 个条目移到「未分类」，不连删条目）。
     大类清单与分组折叠态存 localStorage 'zf.mountcats.v1'（不动 IndexedDB schema 版本——
     app.js / mod-b262 均以 version 1 打开 zf.mounts.v1，升版会令低版本打开失败）。
   ② 条目归属：meta 记录加 cat 字段（大类 id）；存量无 cat 记录读时归入「未分类」——
     读时缺省即迁移，天然幂等（重复加载不重复迁移）、不丢任何字段。
   ③ 链接挂载：面板新增「挂载仓库里的网页链接」区块（URL + 名称 + 说明 + 大类），
     记录带 url 字段（无 blob）；详情层打开走 window.open(url)（b262 的 blob 链对链接条目
     会误报「文件内容已丢失」——本模块隐藏 #zfB262Open、换成自己的 #zfB272Open）。
   ④ 面板分组：#zfExtRows 按大类分组渲染（标题行 = 名称 + 条目数，可折叠、折叠态跨刷新记忆）；
     详情层注入「名称 + 所属大类」编辑（保存即改名 / 移动，面板立即反映到新分组）；
     行显示以 IndexedDB 为真值（修正 app.js EXT.userRows 缓存的陈旧名称）。
   运行时注入，index.html 冻结不动；app.js 仅 ZF_MOD_FILES 注册行。零新 SQL、零服务端写入。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-b272] 加载器未就绪，批次二七二放弃初始化'); return; }

  var A = null; /* MF.api */
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function toast(m) { try { if (A && A.toast) A.toast(m); } catch (e) {} }

  var EXT_KEY = 'zf.mounts.v1';   /* 与 app.js 批次十二段同一库（meta/blobs 两仓） */
  var CAT_KEY = 'zf.mountcats.v1';/* 大类清单 + 折叠态（localStorage） */
  var PRESET_CATS = [
    { id: 'cat-preset-interview', name: '面试文件' },
    { id: 'cat-preset-project', name: '项目文件' },
    { id: 'cat-preset-study', name: '学习文件' }
  ];
  var B272 = { db: null, sig: null, lastOpenId: null, populatedFor: null, stash: null, catObs: null };

  /* ---------------- IndexedDB 直读直写（与 app.js / mod-b262 同库同构，version 1 不动） ---------------- */
  function idb() {
    if (B272.db) return Promise.resolve(B272.db);
    return new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error('当前浏览器不支持本地文件库')); return; }
      var rq = indexedDB.open(EXT_KEY, 1);
      rq.onupgradeneeded = function () {
        var db = rq.result;
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      };
      rq.onsuccess = function () { B272.db = rq.result; res(B272.db); };
      rq.onerror = function () { rej(rq.error || new Error('本地文件库打开失败')); };
    });
  }
  function metaAll() {
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var out = [];
        var tx = db.transaction(['meta'], 'readonly');
        var rq = tx.objectStore('meta').getAll();
        rq.onsuccess = function () { out = rq.result || []; };
        rq.onerror = function () { rej(rq.error || new Error('读取挂载列表失败')); };
        tx.oncomplete = function () { res(out); };
      });
    });
  }
  function metaPut(rec) {
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(['meta'], 'readwrite');
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { rej(tx.error || new Error('写入挂载记录失败')); };
        tx.objectStore('meta').put(rec);
      });
    });
  }
  /* 原子读-改-写（同一 readwrite 事务内 get→改→put），防与 b262 attachDesc/saveDesc 交错丢字段 */
  function metaUpdate(id, mut) {
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(['meta'], 'readwrite');
        var rq = tx.objectStore('meta').get(id);
        rq.onsuccess = function () {
          var rec = rq.result;
          if (rec) { mut(rec); tx.objectStore('meta').put(rec); }
        };
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { rej(tx.error || new Error('更新挂载记录失败')); };
      });
    });
  }
  function metaDel(id) {
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(['meta', 'blobs'], 'readwrite');
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { rej(tx.error || new Error('删除挂载记录失败')); };
        tx.objectStore('meta').delete(id);
        tx.objectStore('blobs').delete(id);
      });
    });
  }

  /* ---------------- 大类状态（localStorage） ---------------- */
  function loadState() {
    var st = null;
    try { st = JSON.parse(localStorage.getItem(CAT_KEY) || 'null'); } catch (e) { st = null; }
    if (!st || typeof st !== 'object' || !Array.isArray(st.cats)) {
      st = { v: 1, cats: PRESET_CATS.map(function (c) { return { id: c.id, name: c.name }; }), collapsed: {} };
      saveState(st);
    }
    if (!st.collapsed || typeof st.collapsed !== 'object') st.collapsed = {};
    return st;
  }
  function saveState(st) {
    try { localStorage.setItem(CAT_KEY, JSON.stringify(st)); } catch (e) {}
  }
  function normCatName(v) { return String(v || '').replace(/\s+/g, ' ').trim().slice(0, 20); }
  function catNameOf(id) {
    if (!id) return '未分类';
    var st = loadState();
    for (var i = 0; i < st.cats.length; i++) if (st.cats[i].id === id) return st.cats[i].name;
    return '未分类'; /* 指向已删大类的陈旧 cat 一律落兜底 */
  }
  function catIdTaken(name, excludeId) {
    var n = normCatName(name).toLowerCase();
    if (!n) return false;
    if (n === '未分类') return true;
    var st = loadState();
    for (var i = 0; i < st.cats.length; i++) {
      if (excludeId && st.cats[i].id === excludeId) continue;
      if (st.cats[i].name.toLowerCase() === n) return true;
    }
    return false;
  }
  function addCat(name) {
    var n = normCatName(name);
    if (!n) return { ok: false, err: '大类名称不能为空' };
    if (catIdTaken(n, null)) return { ok: false, err: '已有同名大类「' + n + '」' };
    var st = loadState();
    var cat = { id: 'cat-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6), name: n };
    st.cats.push(cat);
    saveState(st);
    return { ok: true, cat: cat };
  }
  function renameCat(id, name) {
    var n = normCatName(name);
    if (!n) return { ok: false, err: '大类名称不能为空' };
    if (catIdTaken(n, id)) return { ok: false, err: '已有同名大类「' + n + '」' };
    var st = loadState();
    for (var i = 0; i < st.cats.length; i++) {
      if (st.cats[i].id === id) { st.cats[i].name = n; saveState(st); return { ok: true, name: n }; }
    }
    return { ok: false, err: '这个大类已不存在' };
  }
  /* 删除大类：该大类下条目的 cat 字段摘除（→未分类），条目本身保留 */
  function deleteCat(id) {
    return metaAll().then(function (rows) {
      var chain = Promise.resolve(true);
      var moved = 0;
      (rows || []).forEach(function (r) {
        if (r && r.cat === id) {
          moved++;
          chain = chain.then(function () { return metaUpdate(r.id, function (rec) { delete rec.cat; }); });
        }
      });
      return chain.then(function () {
        var st = loadState();
        st.cats = st.cats.filter(function (c) { return c.id !== id; });
        if (st.collapsed) delete st.collapsed[id];
        saveState(st);
        return moved;
      });
    });
  }
  function fillCatSelect(sel, current, withNew) {
    if (!sel) return;
    var st = loadState();
    sel.innerHTML = '';
    function opt(v, t) { var o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); }
    opt('', '未分类');
    st.cats.forEach(function (c) { opt(c.id, c.name); });
    if (withNew) opt('__new__', '＋新建大类…');
    sel.value = current || '';
  }


  /* ---------------- 样式注入 ---------------- */
  function ensureStyle() {
    if (q('#zfB272Style')) return;
    var st = document.createElement('style');
    st.id = 'zfB272Style';
    st.textContent = [
      'body #zfExtCatWrap{display:none;flex-direction:column;gap:6px}',
      'body #zfExtCatWrap[data-on="1"]{display:flex}',
      'body #zfExtCatWrap label{font-size:11.5px;color:var(--muted,#7b8781)}',
      'body #zfExtCatSel,body #zfB272UrlCat,body #zfB272EdCat{width:100%;padding:8px 10px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface-2,#f8f8f3);color:var(--text,#20302a);font-size:12.5px;font-family:inherit}',
      'body #zfExtCatNewWrap,body #zfB272UrlCatNewWrap{display:flex;gap:8px;align-items:center}',
      'body #zfExtCatNewWrap[hidden],body #zfB272UrlCatNewWrap[hidden]{display:none!important}',
      'body #zfExtCatNew,body #zfB272UrlCatNew{flex:1;padding:8px 10px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface-2,#f8f8f3);color:var(--text,#20302a);font-size:12.5px;font-family:inherit}',
      'body #zfExtCatNewMsg,body #zfB272UrlMsg,body #zfB272CatMsg,body #zfB272EdMsg{font-size:11.5px;line-height:1.6;color:var(--muted,#7b8781);word-break:break-word}',
      'body #zfExtCatNewMsg[data-tone="err"],body #zfB272UrlMsg[data-tone="err"],body #zfB272CatMsg[data-tone="err"],body #zfB272EdMsg[data-tone="err"]{color:#b4362f}',
      'body #zfExtCatNewMsg[data-tone="ok"],body #zfB272UrlMsg[data-tone="ok"],body #zfB272CatMsg[data-tone="ok"],body #zfB272EdMsg[data-tone="ok"]{color:var(--green,#1f6b4f)}',
      'body #zfB272UrlWrap{display:flex;flex-direction:column;gap:8px;padding:12px;border:1px dashed var(--line,#e3e6df);border-radius:12px;background:var(--surface-2,#f8f8f3)}',
      'body #zfB272UrlWrap .zf-b272-urlhead{display:flex;flex-direction:column;gap:2px}',
      'body #zfB272UrlWrap .zf-b272-urlhead strong{font-size:12.5px;color:var(--text,#20302a)}',
      'body #zfB272UrlWrap .zf-b272-urlhead small{font-size:11px;color:var(--muted,#7b8781);line-height:1.55}',
      'body #zfB272UrlWrap label{font-size:11.5px;color:var(--muted,#7b8781)}',
      'body #zfB272Url,body #zfB272UrlName{width:100%;padding:8px 10px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface,#fffefa);color:var(--text,#20302a);font-size:12.5px;font-family:inherit}',
      'body #zfB272UrlDesc{width:100%;min-height:44px;padding:8px 10px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface,#fffefa);color:var(--text,#20302a);font-size:12.5px;line-height:1.55;resize:vertical;font-family:inherit}',
      /* 批次三五九：详情层编辑表单补描述字段（与挂载时 #zfB272UrlDesc 同字段 rec.desc） */
      'body #zfB272EdDesc{width:100%;min-height:44px;padding:8px 10px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface-2,#f8f8f3);color:var(--text,#20302a);font-size:12.5px;line-height:1.55;resize:vertical;font-family:inherit}',
      'body #zfB272UrlWrap .zf-b272-urlact{display:flex;justify-content:flex-end}',
      'body #zfB272Cats{display:flex;flex-direction:column;gap:6px}',
      'body #zfB272CatsHead{align-self:flex-start;display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border:1px solid var(--line,#e3e6df);border-radius:8px;background:var(--surface,#fffefa);color:var(--muted,#7b8781);font-size:11.5px;cursor:pointer}',
      'body #zfB272CatsBody{display:flex;flex-direction:column;gap:8px;padding:10px 12px;border:1px solid var(--line,#e3e6df);border-radius:12px}',
      'body #zfB272CatsBody[hidden]{display:none!important}',
      'body .zf-b272-catrow{display:flex;align-items:center;gap:8px}',
      'body .zf-b272-catrow .zf-b272-catname{flex:1;min-width:0;padding:6px 9px;border:1px solid var(--line,#e3e6df);border-radius:8px;background:var(--surface-2,#f8f8f3);color:var(--text,#20302a);font-size:12px;font-family:inherit}',
      'body .zf-b272-catrow small{font-size:11px;color:var(--muted,#7b8781);white-space:nowrap}',
      'body .zf-b272-catrow button{padding:4px 9px;border:1px solid var(--line,#e3e6df);border-radius:8px;background:var(--surface,#fffefa);color:var(--text,#20302a);font-size:11.5px;cursor:pointer;white-space:nowrap}',
      'body .zf-b272-catrow button[data-armed="1"]{border-color:#b4362f;color:#b4362f}',
      'body .zf-b272-catnew{display:flex;gap:8px;align-items:center}',
      'body .zf-b272-catnew input{flex:1;min-width:0;padding:6px 9px;border:1px solid var(--line,#e3e6df);border-radius:8px;background:var(--surface-2,#f8f8f3);color:var(--text,#20302a);font-size:12px;font-family:inherit}',
      'body .zf-b272-group{display:flex;flex-direction:column;gap:6px}',
      'body .zf-b272-ghead{display:flex;align-items:center;gap:8px;width:100%;padding:5px 8px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface-2,#f8f8f3);cursor:pointer;text-align:left}',
      'body .zf-b272-ghead .zf-b272-arrow{font-size:10px;color:var(--muted,#7b8781);width:12px}',
      'body .zf-b272-ghead strong{font-size:12px;color:var(--text,#20302a)}',
      'body .zf-b272-ghead small{margin-left:auto;font-size:11px;color:var(--muted,#7b8781)}',
      'body .zf-b272-gbody{display:flex;flex-direction:column;gap:8px;padding-left:6px}',
      'body .zf-b272-gbody[hidden]{display:none!important}',
      'body #zfB272EdWrap{display:flex;flex-direction:column;gap:6px;padding-top:8px;border-top:1px dashed var(--line,#e3e6df)}',
      'body #zfB272EdWrap[hidden]{display:none!important}',
      'body #zfB272EdName{width:100%;padding:8px 10px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface-2,#f8f8f3);color:var(--text,#20302a);font-size:12.5px;font-family:inherit}',
      'body #zfB272EdWrap .zf-b272-edact{display:flex;justify-content:flex-start}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);
  }
  function setMsg(el, text, tone) {
    if (!el) return;
    el.textContent = text || '';
    if (tone) el.setAttribute('data-tone', tone); else el.removeAttribute('data-tone');
  }


  /* ---------------- 上传面板：大类下拉（随名称块显隐，与 b262 说明字段同口径） ---------------- */
  function injectCatField() {
    var dw = q('#zfExtDescWrap') || q('#zfExtNameWrap');
    if (!dw || q('#zfExtCatWrap')) { syncCatWrap(); return; }
    var cw = document.createElement('div');
    cw.id = 'zfExtCatWrap';
    cw.setAttribute('data-on', '0');
    cw.innerHTML = '<label for="zfExtCatSel">所属大类</label>'
      + '<select id="zfExtCatSel"></select>'
      + '<div id="zfExtCatNewWrap" hidden>'
      + '<input id="zfExtCatNew" type="text" maxlength="20" placeholder="新大类名称">'
      + '<button type="button" class="btn btn-sm" id="zfExtCatNewDo">确定</button>'
      + '</div>'
      + '<div id="zfExtCatNewMsg"></div>';
    if (dw.parentNode) dw.parentNode.insertBefore(cw, dw.nextSibling);
    fillCatSelect(q('#zfExtCatSel'), '', true);
    if (!B272.catObs && window.MutationObserver) {
      var nw = q('#zfExtNameWrap');
      if (nw) {
        B272.catObs = new MutationObserver(function () { syncCatWrap(); });
        B272.catObs.observe(nw, { attributes: true, attributeFilter: ['data-on'] });
      }
    }
    syncCatWrap();
  }
  function syncCatWrap() {
    var nw = q('#zfExtNameWrap'), cw = q('#zfExtCatWrap');
    if (!nw || !cw) return;
    var on = nw.getAttribute('data-on') === '1';
    if (cw.getAttribute('data-on') !== (on ? '1' : '0')) cw.setAttribute('data-on', on ? '1' : '0');
    if (!on) {
      var sel = q('#zfExtCatSel'); if (sel && sel.value) sel.value = '';
      var nw2 = q('#zfExtCatNewWrap'); if (nw2) nw2.hidden = true;
      setMsg(q('#zfExtCatNewMsg'), '', null);
    }
  }

  /* ---------------- 暂存大类 → 落库后补写（与 b262 stashDesc/attachDesc 同构） ---------------- */
  function normName(v) { return String(v || '').replace(/\s+/g, ' ').trim().slice(0, 60); }
  function stashCat() {
    var sel = q('#zfExtCatSel'), ni = q('#zfExtName'), fi = q('#zfExtFile');
    var cat = sel ? sel.value : '';
    if (!cat || cat === '__new__') { B272.stash = null; return; }
    B272.stash = {
      name: normName(ni ? ni.value : ''),
      size: (fi && fi.files && fi.files[0]) ? fi.files[0].size : null,
      cat: cat, t: Date.now(), tries: 0
    };
    setTimeout(attachCat, 400);
  }
  function attachCat() {
    var st = B272.stash;
    if (!st) return;
    st.tries++;
    metaAll().then(function (rows) {
      var hit = null;
      (rows || []).forEach(function (r) {
        if (hit || !r) return;
        if (r.cat) return;                           /* 已有归属的不动 */
        if (st.name && r.name !== st.name) return;
        if (st.size != null && r.size !== st.size) return;
        if ((r.at || 0) < st.t - 2000) return;       /* 必须是本次点击后新建的 */
        hit = r;
      });
      if (hit) {
        B272.stash = null;
        metaUpdate(hit.id, function (rec) { if (!rec.cat) rec.cat = st.cat; })
          .then(function () { regroup(true); }).catch(function () {});
      } else if (st.tries < 25) {
        setTimeout(attachCat, 200);
      } else {
        B272.stash = null; /* 兜底放弃：记录仍在、落「未分类」，详情层可改归属 */
      }
    }).catch(function () {
      if (st.tries < 25) setTimeout(attachCat, 300); else B272.stash = null;
    });
  }

  /* ---------------- 链接挂载区块（仓库静态目录的 html，无 blob） ---------------- */
  function injectUrlBlock() {
    var pn = q('#zfExtPanel');
    if (!pn || q('#zfB272UrlWrap')) return;
    var act = q('.zf-ext-actions', pn);
    if (!act) return;
    var uw = document.createElement('div');
    uw.id = 'zfB272UrlWrap';
    uw.innerHTML = '<div class="zf-b272-urlhead"><strong>挂载仓库里的网页链接</strong>'
      + '<small>html 已手工传到仓库静态目录时，直接填路径或网址（如 six-sigma-ch1.html），命名并选大类</small></div>'
      + '<input id="zfB272Url" type="text" maxlength="300" placeholder="网页地址或仓库内路径，如 six-sigma-ch1.html">'
      + '<input id="zfB272UrlName" type="text" maxlength="60" placeholder="名称（列表里显示的名字）">'
      + '<textarea id="zfB272UrlDesc" maxlength="200" placeholder="知识说明（可选）"></textarea>'
      + '<label for="zfB272UrlCat">所属大类</label>'
      + '<select id="zfB272UrlCat"></select>'
      + '<div id="zfB272UrlCatNewWrap" hidden>'
      + '<input id="zfB272UrlCatNew" type="text" maxlength="20" placeholder="新大类名称">'
      + '<button type="button" class="btn btn-sm" id="zfB272UrlCatNewDo">确定</button>'
      + '</div>'
      + '<div class="zf-b272-urlact"><button type="button" class="btn btn-primary btn-sm" id="zfB272UrlDo"><span>挂载链接</span></button></div>'
      + '<div id="zfB272UrlMsg"></div>';
    act.parentNode.insertBefore(uw, act.nextSibling);
    fillCatSelect(q('#zfB272UrlCat'), '', true);
  }
  function urlOk(u) {
    u = String(u || '').trim();
    if (!u) return null;
    if (/^(javascript|data|vbscript)\s*:/i.test(u)) return null;
    if (!/^(https?:\/\/|\.?\/|[^\s:/?#]+\.html?$|[\w-])/i.test(u)) return null;
    return u.slice(0, 300);
  }
  function saveUrl() {
    var msg = q('#zfB272UrlMsg');
    var u = urlOk(q('#zfB272Url') ? q('#zfB272Url').value : '');
    if (!u) { setMsg(msg, '请填有效的网页地址或仓库内路径（不支持 javascript: 等协议）', 'err'); return; }
    var name = normName(q('#zfB272UrlName') ? q('#zfB272UrlName').value : '');
    if (!name) {
      var tail = u.split('/').pop() || '';
      name = normName(tail.replace(/\.html?$/i, '')) || '未命名页面';
    }
    var desc = String(q('#zfB272UrlDesc') ? q('#zfB272UrlDesc').value : '').trim().slice(0, 200);
    var catSel = q('#zfB272UrlCat');
    var cat = catSel ? catSel.value : '';
    var rec = {
      id: 'mount-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
      name: name, size: 0, at: Date.now(), mime: 'text/html', url: u
    };
    if (desc) rec.desc = desc;
    if (cat && cat !== '__new__') rec.cat = cat;
    metaPut(rec).then(function () {
      setMsg(msg, '已挂载链接「' + name + '」到「' + catNameOf(rec.cat || '') + '」', 'ok');
      var i;
      if ((i = q('#zfB272Url'))) i.value = '';
      if ((i = q('#zfB272UrlName'))) i.value = '';
      if ((i = q('#zfB272UrlDesc'))) i.value = '';
      if (catSel) catSel.value = '';
      regroup(true);
    }).catch(function (err) {
      setMsg(msg, '挂载失败：' + (err && err.message ? err.message : err), 'err');
    });
  }


  /* ---------------- 大类管理区块 ---------------- */
  function injectCatManager() {
    var pn = q('#zfExtPanel');
    if (!pn || q('#zfB272Cats')) return;
    var anchor = q('#zfB272UrlWrap') || q('.zf-ext-actions', pn);
    if (!anchor) return;
    var cw = document.createElement('div');
    cw.id = 'zfB272Cats';
    cw.innerHTML = '<button type="button" id="zfB272CatsHead"><span class="zf-b272-arrow">▸</span><span>大类管理</span></button>'
      + '<div id="zfB272CatsBody" hidden>'
      + '<div id="zfB272CatList"></div>'
      + '<div class="zf-b272-catnew">'
      + '<input id="zfB272CatNewName" type="text" maxlength="20" placeholder="新大类名称">'
      + '<button type="button" class="btn btn-sm" id="zfB272CatNewDo">新建大类</button>'
      + '</div>'
      + '<div id="zfB272CatMsg"></div>'
      + '</div>';
    anchor.parentNode.insertBefore(cw, anchor.nextSibling);
  }
  function toggleCatManager() {
    var body = q('#zfB272CatsBody'), head = q('#zfB272CatsHead');
    if (!body) return;
    body.hidden = !body.hidden;
    var ar = head ? head.querySelector('.zf-b272-arrow') : null;
    if (ar) ar.textContent = body.hidden ? '▸' : '▾';
    if (!body.hidden) renderCatManager();
  }
  function renderCatManager() {
    var list = q('#zfB272CatList');
    if (!list) return;
    metaAll().then(function (rows) {
      var counts = {};
      (rows || []).forEach(function (r) {
        if (!r) return;
        var cid = r.cat || '';
        counts[cid] = (counts[cid] || 0) + 1;
      });
      var st = loadState();
      list.innerHTML = '';
      st.cats.forEach(function (c) {
        var row = document.createElement('div');
        row.className = 'zf-b272-catrow';
        row.setAttribute('data-cat', c.id);
        row.innerHTML = '<input class="zf-b272-catname" type="text" maxlength="20">'
          + '<small>' + (counts[c.id] || 0) + ' 条</small>'
          + '<button type="button" data-b272-cat-rename="' + c.id + '">改名</button>'
          + '<button type="button" data-b272-cat-del="' + c.id + '" data-armed="0">删除</button>';
        row.querySelector('.zf-b272-catname').value = c.name;
        list.appendChild(row);
      });
      var un = document.createElement('div');
      un.className = 'zf-b272-catrow';
      un.setAttribute('data-cat', '__uncat');
      un.innerHTML = '<input class="zf-b272-catname" type="text" value="未分类" disabled>'
        + '<small>' + (counts[''] || 0) + ' 条 · 兜底分组，不可删</small>';
      list.appendChild(un);
    }).catch(function () {});
  }
  function catMsg(text, tone) { setMsg(q('#zfB272CatMsg'), text, tone); }
  function doCatRename(id, btn) {
    var row = btn ? btn.closest('.zf-b272-catrow') : null;
    var inp = row ? row.querySelector('.zf-b272-catname') : null;
    var r = renameCat(id, inp ? inp.value : '');
    if (!r.ok) { catMsg(r.err, 'err'); return; }
    catMsg('已改名为「' + r.name + '」，该大类下条目归属同步保留', 'ok');
    renderCatManager();
    regroup(true);
    refillAllSelects();
  }
  function doCatDelete(id, btn) {
    metaAll().then(function (rows) {
      var n = 0;
      (rows || []).forEach(function (r) { if (r && r.cat === id) n++; });
      if (btn.getAttribute('data-armed') !== '1') {
        btn.setAttribute('data-armed', '1');
        btn.textContent = '确认删除';
        catMsg('「' + catNameOf(id) + '」下有 ' + n + ' 个条目，删除大类后这些条目移到「未分类」，条目本身不会被删。再点一次「确认删除」执行', 'err');
        return;
      }
      deleteCat(id).then(function (moved) {
        catMsg('已删除大类，' + moved + ' 个条目已移到「未分类」', 'ok');
        renderCatManager();
        regroup(true);
        refillAllSelects();
      }).catch(function (err) {
        catMsg('删除失败：' + (err && err.message ? err.message : err), 'err');
      });
    }).catch(function () { catMsg('读取条目失败，请重试', 'err'); });
  }
  function doCatNew(inputId, msgEl, after) {
    var inp = q(inputId);
    var r = addCat(inp ? inp.value : '');
    if (!r.ok) { setMsg(msgEl, r.err, 'err'); return null; }
    if (inp) inp.value = '';
    setMsg(msgEl, '已新建大类「' + r.cat.name + '」', 'ok');
    renderCatManager();
    regroup(true);
    refillAllSelects();
    if (typeof after === 'function') after(r.cat);
    return r.cat;
  }
  function refillAllSelects() {
    var a = q('#zfExtCatSel'); if (a) { var v = a.value; fillCatSelect(a, v, true); }
    var b = q('#zfB272UrlCat'); if (b) { var v2 = b.value; fillCatSelect(b, v2, true); }
    var c = q('#zfB272EdCat'); if (c) { var v3 = c.value; fillCatSelect(c, v3, false); }
  }


  /* ---------------- 面板分组渲染（#zfExtRows 按大类分组 + 折叠跨刷新记忆） ---------------- */
  function fmtBytes(n) {
    if (!n && n !== 0) return '—';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }
  function fmtTime(ts) {
    if (!ts) return '—';
    try {
      var iso = new Date(ts).toISOString();
      if (A && typeof A.when === 'function') return A.when(iso);
    } catch (e) {}
    try { return new Date(ts).toLocaleString('zh-CN', { hour12: false }); } catch (e2) { return '—'; }
  }
  function buildUrlRow(rec) {
    var el = document.createElement('div');
    el.className = 'zf-ext-row';
    el.setAttribute('data-b272-url', '1');
    var copy = document.createElement('div');
    copy.className = 'zf-ext-rowcopy';
    var strong = document.createElement('strong');
    strong.textContent = rec.name || '(未命名)';
    var small = document.createElement('small');
    var u = String(rec.url || '');
    small.textContent = '链接挂载 · ' + (u.length > 42 ? u.slice(0, 42) + '…' : u) + ' · ' + fmtTime(rec.at);
    copy.appendChild(strong); copy.appendChild(small);
    var open = document.createElement('button');
    open.type = 'button'; open.className = 'zf-ext-open';
    open.setAttribute('data-ext-open', rec.id);
    open.textContent = '打开';
    var del = document.createElement('button');
    del.type = 'button'; del.className = 'zf-ext-del';
    del.setAttribute('data-ext-del', rec.id);
    del.setAttribute('data-armed', '0');
    del.textContent = '删除';
    el.appendChild(copy); el.appendChild(open); el.appendChild(del);
    return el;
  }
  /* 行显示以 IndexedDB 为真值：修正 app.js EXT.userRows 缓存的陈旧名称；链接条目修正 small 口径 */
  function fixRowDisplay(row, rec, id) {
    if (!row || !rec) return;
    var strong = row.querySelector('.zf-ext-rowcopy strong');
    if (strong && rec.name && strong.textContent !== rec.name) strong.textContent = rec.name;
    if (rec.url) {
      var small = row.querySelector('.zf-ext-rowcopy small');
      var u = String(rec.url || '');
      var want = '链接挂载 · ' + (u.length > 42 ? u.slice(0, 42) + '…' : u) + ' · ' + fmtTime(rec.at);
      if (small && small.textContent !== want) small.textContent = want;
    }
  }
  /* BUG-264（批276）：regroup 短路守卫原仅凭 sig 与 data-b272-grouped 标记判「已分组」跳过重排，
     但 app.js 的 openExtPanel/extLoad/extDoUpload/extDrop 都会走 extPaint() 把 #zfExtRows.innerHTML
     整片清空重铺——分组容器被抹掉、行变平铺，而容器自身属性与数据签名未变 → 守卫误判跳过，
     刷新后首开/关闭再重开面板分组标题行永不重建（冷启动仅 1 内置行两态均复现）。
     修法：守卫增加 DOM 实况校验——分组标题行在位、且无游离在 .zf-b272-group 之外的平铺行
     才允许跳过；任一不满足即按未分组重排。 */
  function domGrouped(box) {
    if (!box.querySelector('.zf-b272-ghead')) return false;
    var rows = qa('.zf-ext-row', box);
    for (var i = 0; i < rows.length; i++) {
      if (!rows[i].closest('.zf-b272-group')) return false;
    }
    return true;
  }
  function regroup(force) {
    var rowsBox = q('#zfExtRows');
    if (!rowsBox) return;
    metaAll().then(function (recs) {
      var map = {};
      (recs || []).forEach(function (r) { if (r && r.id) map[r.id] = r; });
      /* 收集 app.js 已渲染的行（文件挂载 + 内置） */
      var byId = {};
      qa('.zf-ext-row', rowsBox).forEach(function (row) {
        var b = row.querySelector('[data-ext-open]');
        if (!b) return;
        var rid = b.getAttribute('data-ext-open');
        if (row.getAttribute('data-b272-url') === '1' && !map[rid]) return; /* 已删的链接行丢弃 */
        byId[rid] = row;
      });
      /* 链接挂载条目 app.js 不渲染（不在 EXT.userRows 缓存里），由本模块补行 */
      (recs || []).forEach(function (r) { if (r && r.url && !byId[r.id]) byId[r.id] = buildUrlRow(r); });
      var st = loadState();
      var groups = st.cats.map(function (c) { return { id: c.id, name: c.name, rows: [] }; });
      var gOf = {};
      groups.forEach(function (g) { gOf[g.id] = g; });
      var uncat = { id: '', name: '未分类', rows: [] };
      Object.keys(byId).forEach(function (id) {
        var rec = map[id] || null;
        var cid = (rec && rec.cat && gOf[rec.cat]) ? rec.cat : '';
        fixRowDisplay(byId[id], rec, id);
        (cid ? gOf[cid] : uncat).rows.push({ id: id, el: byId[id], at: (rec && rec.at) || 0 });
      });
      if (uncat.rows.length) groups.push(uncat);
      var sig = JSON.stringify(groups.map(function (g) {
        return [g.id, g.rows.map(function (r) {
          var rec = map[r.id];
          return r.id + ':' + ((rec && rec.name) || '') + ':' + ((rec && rec.cat) || '');
        }).join(',')].join('|');
      }));
      if (!force && sig === B272.sig && rowsBox.getAttribute('data-b272-grouped') === '1' && domGrouped(rowsBox)) return;
      B272.sig = sig;
      rowsBox.innerHTML = '';
      groups.forEach(function (g) {
        var wrap = document.createElement('div');
        wrap.className = 'zf-b272-group';
        wrap.setAttribute('data-cat', g.id || '__uncat');
        var collapsed = !!st.collapsed[g.id || '__uncat'];
        var head = document.createElement('button');
        head.type = 'button';
        head.className = 'zf-b272-ghead';
        head.setAttribute('data-b272-toggle', g.id);
        var arrow = document.createElement('span');
        arrow.className = 'zf-b272-arrow';
        arrow.textContent = collapsed ? '▸' : '▾';
        var nm = document.createElement('strong');
        nm.textContent = g.name;
        var cnt = document.createElement('small');
        cnt.textContent = g.rows.length + ' 条';
        head.appendChild(arrow); head.appendChild(nm); head.appendChild(cnt);
        var body = document.createElement('div');
        body.className = 'zf-b272-gbody';
        if (collapsed) body.hidden = true;
        g.rows.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
        g.rows.forEach(function (r) { body.appendChild(r.el); });
        wrap.appendChild(head); wrap.appendChild(body);
        rowsBox.appendChild(wrap);
      });
      rowsBox.setAttribute('data-b272-grouped', '1');
      fixCount(map, byId);
    }).catch(function () {});
  }
  function fixCount(map, byId) {
    var cnt = q('#zfExtCount');
    if (!cnt) return;
    var total = 0, builtin = 0, links = 0;
    Object.keys(byId).forEach(function (id) {
      total++;
      if (id.indexOf('builtin:') === 0) builtin++;
      var rec = map[id];
      if (rec && rec.url) links++;
    });
    /* 批次三五九：内置收编后计数段随真实值伸缩（builtin 0 时不再写「内置 0 个」） */
    var t = total + ' 个' + (builtin ? '（内置 ' + builtin + ' 个' + (links ? ' · 链接 ' + links + ' 个' : '') + '）' : (links ? '（链接 ' + links + ' 个）' : ''));
    if (cnt.textContent !== t) cnt.textContent = t;
  }
  function toggleGroup(catId, headEl) {
    var st = loadState();
    var key = catId || '__uncat';
    st.collapsed[key] = !st.collapsed[key];
    if (!st.collapsed[key]) delete st.collapsed[key];
    saveState(st);
    var wrap = headEl ? headEl.closest('.zf-b272-group') : null;
    var body = wrap ? wrap.querySelector('.zf-b272-gbody') : null;
    var arrow = headEl ? headEl.querySelector('.zf-b272-arrow') : null;
    if (body) body.hidden = !!st.collapsed[key];
    if (arrow) arrow.textContent = st.collapsed[key] ? '▸' : '▾';
  }


  /* ---------------- 详情层扩展（名称 + 大类编辑；链接条目换打开按钮） ---------------- */
  function ensureDetailExtras() {
    var pn = q('#zfB262Detail');
    if (!pn) return;
    if (!q('#zfB272EdWrap')) {
      var ew = document.createElement('div');
      ew.id = 'zfB272EdWrap';
      ew.hidden = true;
      ew.innerHTML = '<span class="zf-b262-lab">名称</span>'
        + '<input id="zfB272EdName" type="text" maxlength="60">'
        + '<span class="zf-b262-lab">所属大类（改这里即移动分组）</span>'
        + '<select id="zfB272EdCat"></select>'
        + '<span class="zf-b262-lab">知识说明（可选，与挂载时同一字段）</span>'
        + '<textarea id="zfB272EdDesc" maxlength="200" placeholder="知识说明（可选）"></textarea>'
        + '<div class="zf-b272-edact"><button type="button" class="btn btn-sm" id="zfB272EdSave">保存名称、大类与说明</button></div>'
        + '<div id="zfB272EdMsg"></div>';
      var act = q('.zf-b262-actions', pn);
      if (act) pn.insertBefore(ew, act);
      else pn.appendChild(ew);
    }
    if (!q('#zfB272Open')) {
      var act2 = q('.zf-b262-actions', pn);
      if (act2) {
        var ob = document.createElement('button');
        ob.type = 'button';
        ob.className = 'btn btn-primary btn-sm';
        ob.id = 'zfB272Open';
        ob.hidden = true;
        ob.innerHTML = '<span>在新标签页打开</span>';
        act2.appendChild(ob);
      }
    }
  }
  function populateDetail(id) {
    if (!id) return;
    ensureDetailExtras();
    var ew = q('#zfB272EdWrap');
    if (!ew) return;
    if (id.indexOf('builtin:') === 0) {
      ew.hidden = true;
      var bo = q('#zfB272Open'); if (bo) bo.hidden = true;
      var so = q('#zfB262Open'); if (so) so.hidden = false;
      B272.populatedFor = id;
      return;
    }
    metaAll().then(function (rows) {
      var rec = null;
      (rows || []).forEach(function (r) { if (r && r.id === id) rec = r; });
      if (!rec) { ew.hidden = true; return; }
      ew.hidden = false;
      var ni = q('#zfB272EdName');
      if (ni && ni.value !== (rec.name || '')) ni.value = rec.name || '';
      fillCatSelect(q('#zfB272EdCat'), rec.cat || '', false);
      /* 批次三五九：描述字段回填 */
      var di = q('#zfB272EdDesc');
      if (di) di.value = rec.desc || '';
      setMsg(q('#zfB272EdMsg'), '', null);
      var b262open = q('#zfB262Open'), b272open = q('#zfB272Open');
      if (rec.url) {
        /* 链接条目无 blob：b262 的打开会误报「文件内容已丢失」，换本模块的 URL 打开 */
        if (b262open) b262open.hidden = true;
        if (b272open) b272open.hidden = false;
        var meta = q('#zfB262Meta');
        if (meta) meta.textContent = '链接挂载 · ' + rec.url + ' · 挂载于 ' + fmtTime(rec.at) + ' · 指向仓库静态文件 / 外部网页';
      } else {
        if (b262open) b262open.hidden = false;
        if (b272open) b272open.hidden = true;
      }
      B272.populatedFor = id;
    }).catch(function () {});
  }
  function saveDetailEdit() {
    var id = B272.lastOpenId;
    if (!id || id.indexOf('builtin:') === 0) return;
    var name = normName(q('#zfB272EdName') ? q('#zfB272EdName').value : '');
    var catSel = q('#zfB272EdCat');
    var cat = catSel ? catSel.value : '';
    /* 批次三五九：描述与挂载时同一字段 rec.desc，空串即清除 */
    var descEl = q('#zfB272EdDesc');
    var desc = descEl ? String(descEl.value || '').trim().slice(0, 200) : '';
    var msg = q('#zfB272EdMsg');
    if (!name) { setMsg(msg, '名称不能为空', 'err'); return; }
    metaAll().then(function (rows) {
      var rec = null;
      (rows || []).forEach(function (r) { if (r && r.id === id) rec = r; });
      if (!rec) { setMsg(msg, '这条挂载记录已不存在', 'err'); return; }
      return metaUpdate(id, function (r2) {
        r2.name = name;
        if (cat) r2.cat = cat; else delete r2.cat;
        if (desc) r2.desc = desc; else delete r2.desc;
      }).then(function () {
        setMsg(msg, '已保存：「' + name + '」归入「' + catNameOf(cat) + '」' + (desc ? '，说明已更新' : ''), 'ok');
        var dn = q('#zfB262Name');
        if (dn) dn.textContent = name;
        /* 批次三五九：b262 详情层的说明输入框同步新值，避免两处口径不一 */
        var dd = q('#zfB262Desc');
        if (dd) dd.value = desc;
        regroup(true);
      });
    }).catch(function (err) {
      setMsg(msg, '保存失败：' + (err && err.message ? err.message : err), 'err');
    });
  }
  function openDetailUrl() {
    var id = B272.lastOpenId;
    if (!id) return;
    metaAll().then(function (rows) {
      var rec = null;
      (rows || []).forEach(function (r) { if (r && r.id === id) rec = r; });
      if (!rec || !rec.url) { toast('这条挂载记录已不存在'); return; }
      var href = rec.url;
      try { href = new URL(rec.url, window.location.href).href; } catch (e) {}
      window.open(href, '_blank', 'noopener');
    }).catch(function () { toast('读取挂载记录失败'); });
  }
  /* 链接条目删除（app.js extFind 查不到 url 条目会静默 no-op，本模块接管） */
  function delUrlRow(id, btn) {
    metaAll().then(function (rows) {
      var rec = null;
      (rows || []).forEach(function (r) { if (r && r.id === id) rec = r; });
      if (!rec || !rec.url) return; /* 非链接条目交回 app.js 原生链 */
      if (btn.getAttribute('data-armed') !== '1') {
        btn.setAttribute('data-armed', '1');
        btn.textContent = '确认删除';
        toast('再点一次「确认删除」即移除链接挂载「' + (rec.name || '') + '」（只删记录，不动仓库文件）');
        return;
      }
      metaDel(id).then(function () {
        toast('已删除链接挂载「' + (rec.name || '') + '」');
        regroup(true);
      }).catch(function (err) {
        toast('删除失败：' + (err && err.message ? err.message : err));
      });
    }).catch(function () {});
  }


  /* ---------------- window 捕获相位事件（b262 先注册先触发；同一 window 上监听器仍都会执行） ---------------- */
  function onWinClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    /* 条目点击：记录 id 供详情层填充用（b262 已开详情层，这里不拦） */
    var op = t.closest('[data-ext-open]');
    if (op) { B272.lastOpenId = op.getAttribute('data-ext-open'); return; }
    /* 详情层内部控件 */
    if (t.closest('#zfB272EdSave')) { e.preventDefault(); e.stopPropagation(); saveDetailEdit(); return; }
    if (t.closest('#zfB272Open')) { e.preventDefault(); e.stopPropagation(); openDetailUrl(); return; }
    /* 「确认挂载」：不拦，暂存所选大类，落库后 attachCat 补写 */
    if (t.closest('#zfExtDo')) { stashCat(); return; }
    /* 大类下拉选「＋新建大类…」联动在 change 里处理 */
    if (t.closest('#zfExtCatNewDo')) {
      e.preventDefault(); e.stopPropagation();
      doCatNew('#zfExtCatNew', q('#zfExtCatNewMsg'), function (cat) {
        fillCatSelect(q('#zfExtCatSel'), cat.id, true);
        var w = q('#zfExtCatNewWrap'); if (w) w.hidden = true;
      });
      return;
    }
    if (t.closest('#zfB272UrlCatNewDo')) {
      e.preventDefault(); e.stopPropagation();
      doCatNew('#zfB272UrlCatNew', q('#zfB272UrlMsg'), function (cat) {
        fillCatSelect(q('#zfB272UrlCat'), cat.id, true);
        var w = q('#zfB272UrlCatNewWrap'); if (w) w.hidden = true;
      });
      return;
    }
    if (t.closest('#zfB272UrlDo')) { e.preventDefault(); e.stopPropagation(); saveUrl(); return; }
    if (t.closest('#zfB272CatsHead')) { e.preventDefault(); e.stopPropagation(); toggleCatManager(); return; }
    if (t.closest('#zfB272CatNewDo')) {
      e.preventDefault(); e.stopPropagation();
      doCatNew('#zfB272CatNewName', q('#zfB272CatMsg'), null);
      return;
    }
    var rn = t.closest('[data-b272-cat-rename]');
    if (rn) { e.preventDefault(); e.stopPropagation(); doCatRename(rn.getAttribute('data-b272-cat-rename'), rn); return; }
    var cd = t.closest('[data-b272-cat-del]');
    if (cd) { e.preventDefault(); e.stopPropagation(); doCatDelete(cd.getAttribute('data-b272-cat-del'), cd); return; }
    var tg = t.closest('[data-b272-toggle]');
    if (tg) { e.preventDefault(); e.stopPropagation(); toggleGroup(tg.getAttribute('data-b272-toggle'), tg); return; }
    /* 链接条目删除：app.js extFind 静默 no-op，本模块接管并阻断 document 捕获分发 */
    var dl = t.closest('[data-ext-del]');
    if (dl) {
      var row = dl.closest('.zf-ext-row');
      if (row && row.getAttribute('data-b272-url') === '1') {
        e.preventDefault(); e.stopPropagation();
        delUrlRow(dl.getAttribute('data-ext-del'), dl);
      }
      return;
    }
  }
  function onWinChange(e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'zfExtCatSel' && t.value === '__new__') {
      var w = q('#zfExtCatNewWrap'); if (w) w.hidden = false;
      var i = q('#zfExtCatNew'); if (i) { i.value = ''; i.focus(); }
      return;
    }
    if (t.id === 'zfB272UrlCat' && t.value === '__new__') {
      var w2 = q('#zfB272UrlCatNewWrap'); if (w2) w2.hidden = false;
      var i2 = q('#zfB272UrlCatNew'); if (i2) { i2.value = ''; i2.focus(); }
      return;
    }
    if (t.id === 'zfExtFile') {
      /* 换文件时大类选择复位（与 b262 说明清空同口径） */
      var sel = q('#zfExtCatSel'); if (sel && sel.value) sel.value = '';
      setTimeout(syncCatWrap, 250);
    }
  }

  /* ---------------- observer：面板/详情创建补注入 + 原生重绘后重分组（签名幂等防自激） ---------------- */
  var schedTimer = null;
  function enhanceAll() {
    injectCatField();
    injectUrlBlock();
    injectCatManager();
    ensureDetailExtras();
    regroup(false);
  }
  function scheduleEnhance() {
    if (schedTimer) return;
    schedTimer = setTimeout(function () { schedTimer = null; enhanceAll(); }, 80);
  }
  function relTarget(r) {
    var t = r.target;
    if (!t) return null;
    var el = (t.nodeType === 1) ? t : (t.parentElement || null);
    if (!el || !el.closest) return null;
    /* 本模块自身注入不算外来变动（分组容器/管理区/链接区/大类下拉/详情扩展），防自激循环 */
    if (el.closest('.zf-b272-group, #zfB272Cats, #zfB272UrlWrap, #zfExtCatWrap, #zfB272EdWrap')) return null;
    if (el.id === 'zfExtRows') return el;
    if (el.closest && el.closest('#zfB262Detail')) return el;
    return el.closest('#zfExtPanel') || null;
  }
  function onMut(recs) {
    /* 注意：同一批次里 childList 记录（b262 render 的 textContent 改写，目标在 #zfB262Detail 内）
       与 attributes 记录（hidden 翻转）混在一起，childList 分支一旦 return 就会把同批的
       attributes 记录跳掉、populateDetail 永不触发——本函数全程不早退，enhance 统一延后。 */
    var needEnhance = false;
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (r.type === 'attributes') {
        /* 详情层由隐藏转可见 → 填充名称/大类编辑区（b262 render 完成后才翻转 hidden）；
           反向翻转（关闭）时复位 populatedFor/lastOpenId，保证同一条目再次打开会重填最新值 */
        if (r.target && r.target.id === 'zfB262Detail') {
          if (r.target.hidden === true) { B272.populatedFor = null; B272.lastOpenId = null; }
          else if (B272.lastOpenId && B272.populatedFor !== B272.lastOpenId) {
            populateDetail(B272.lastOpenId);
          }
        }
        continue;
      }
      if (r.type !== 'childList' || needEnhance) continue;
      if (relTarget(r)) { needEnhance = true; continue; }
      for (var j = 0; j < r.addedNodes.length; j++) {
        var n = r.addedNodes[j];
        if (n && n.nodeType === 1 && (n.id === 'zfExtPanel' || n.id === 'zfB262Detail')) { needEnhance = true; break; }
      }
    }
    if (needEnhance) scheduleEnhance();
  }

  ZM.define('b272', {
    init: function (api) {
      A = api;
      ensureStyle();
      loadState(); /* 首次运行播种预置三大类（seeded 幂等：已有键不重复播种） */
      window.addEventListener('click', onWinClick, true);
      window.addEventListener('change', onWinChange, true);
      if (window.MutationObserver && document.body) {
        var mo = new MutationObserver(onMut);
        mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
      }
      enhanceAll();
      /* 探针：QA/冒烟用 */
      window.ZF_B272 = {
        version: 'b272',
        regroup: function () { regroup(true); },
        cats: function () { return loadState().cats.map(function (c) { return { id: c.id, name: c.name }; }); },
        collapsed: function () { return loadState().collapsed; },
        state: loadState,
        populate: populateDetail
      };
    }
  });
})();
