/* 知返 · 批次二六二（M8-F13 增强批 · 挂载条目「名称 + 知识说明」+ 点击开详情不直接跳转）
   背景（暮暮 2026-12-14）：挂载的 HTML「还需要名称还有知识说明，不是直接点击就跳转过去了」。
   三件事：
   ① 上传面板注入「知识说明」字段（#zfExtDescWrap，随 #zfExtNameWrap 的 data-on 显隐）——
     app.js extDoUpload 不感知说明：本模块在 window 捕获相位暂存说明（stashDesc），
     落库后按「名称 + 大小 + 时间窗」轮询 IndexedDB 新记录补写 desc（attachDesc）。
   ② 列表两行结构：#zfExtRows 每行 strong(名称) 后插入 .zf-ext-desc（说明，无说明显「—」），
     chips（首页横条 + 资料架）补 title 悬浮说明；两处引导文案同步改为「点一下看详情」。
   ③ 点击条目不再直接跳转：window 捕获相位拦截 [data-ext-open]（先于 app.js document 捕获
     分发器，stopPropagation 令其不触发 extOpenRow），改开详情层 #zfB262Detail——
     名称 / 知识说明（可编辑补填，内置项只读「—」）/ 大小 / 上传时间 / 来源 +
     「在新标签页打开」按钮（builtin 走仓库静态文件，用户挂载走 IndexedDB Blob URL）。
   既有记录无 desc 字段一律显「—」，不报错；六西格玛内置项同口径。
   运行时注入，index.html 冻结不动；app.js 仅 ZF_MOD_FILES 注册行。零新 SQL、零服务端写入。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-b262] 加载器未就绪，批次二六二放弃初始化'); return; }

  var A = null; /* MF.api */
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function toast(m) { try { if (A && A.toast) A.toast(m); } catch (e) {} }

  var EXT_KEY = 'zf.mounts.v1'; /* 与 app.js 批次十二段同一库（meta/blobs 两仓） */
  var B262 = { db: null, stash: null, lastUrl: null, detailId: null, metaMap: {}, descObs: null, hintDone: {} };

  /* ---------------- IndexedDB 直读直写（与 app.js ext* 同库同构） ---------------- */
  function idb() {
    if (B262.db) return Promise.resolve(B262.db);
    return new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error('当前浏览器不支持本地文件库')); return; }
      var rq = indexedDB.open(EXT_KEY, 1);
      rq.onupgradeneeded = function () {
        var db = rq.result;
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      };
      rq.onsuccess = function () { B262.db = rq.result; res(B262.db); };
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
        tx.onerror = function () { rej(tx.error || new Error('写入说明失败')); };
        tx.objectStore('meta').put(rec);
      });
    });
  }
  function blobGet(id) {
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(['blobs'], 'readonly');
        var rq = tx.objectStore('blobs').get(id);
        rq.onsuccess = function () { res(rq.result || null); };
        rq.onerror = function () { rej(rq.error || new Error('读取文件失败')); };
      });
    });
  }

  /* ---------------- 展示辅助 ---------------- */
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
  function descOf(rec) {
    return (rec && typeof rec.desc === 'string' && rec.desc.trim()) ? rec.desc.trim() : '';
  }
  function builtinRec(id) {
    if (id !== 'builtin:six-sigma-ch1') return null;
    return { id: id, name: '六西格玛 · 第一章', size: 0, at: 0, url: 'six-sigma-ch1.html', builtin: true };
  }

  /* ---------------- 样式注入 ---------------- */
  function ensureStyle() {
    if (q('#zfB262Style')) return;
    var st = document.createElement('style');
    st.id = 'zfB262Style';
    st.textContent = [
      'body .zf-ext-row .zf-ext-desc{display:block;margin-top:2px;font-style:normal;font-size:11.5px;line-height:1.5;color:var(--text,#20302a);opacity:.78;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      'body #zfExtDescWrap{display:none;flex-direction:column;gap:6px}',
      'body #zfExtDescWrap[data-on="1"]{display:flex}',
      'body #zfExtDescWrap label{font-size:11.5px;color:var(--muted,#7b8781)}',
      'body #zfExtDesc{width:100%;min-height:52px;padding:9px 11px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface-2,#f8f8f3);color:var(--text,#20302a);font-size:12.5px;line-height:1.55;resize:vertical;font-family:inherit}',
      'body #zfB262Backdrop{position:fixed;inset:0;z-index:148;background:rgba(20,32,27,.34)}',
      'body #zfB262Backdrop[hidden]{display:none!important}',
      'body #zfB262Detail{position:fixed;z-index:149;left:50%;top:50%;transform:translate(-50%,-50%);width:min(480px,calc(100vw - 24px));max-height:calc(100vh - 40px);overflow-y:auto;padding:18px;background:var(--surface,#fffefa);border:1px solid var(--line,#e3e6df);border-radius:16px;box-shadow:0 24px 64px rgba(20,32,27,.26);display:flex;flex-direction:column;gap:10px}',
      'body #zfB262Detail[hidden]{display:none!important}',
      'body #zfB262Detail h3{margin:0;font-size:15px;color:var(--text,#20302a)}',
      'body #zfB262Detail .zf-b262-name{font-size:13.5px;color:var(--text,#20302a);word-break:break-all}',
      'body #zfB262Detail .zf-b262-lab{font-size:11.5px;color:var(--muted,#7b8781)}',
      'body #zfB262Detail .zf-b262-desc-text{margin:0;font-size:12.5px;line-height:1.6;color:var(--text,#20302a)}',
      'body #zfB262Desc{width:100%;min-height:56px;padding:9px 11px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface-2,#f8f8f3);color:var(--text,#20302a);font-size:12.5px;line-height:1.55;resize:vertical;font-family:inherit}',
      'body #zfB262Detail .zf-b262-meta{margin:0;font-size:11px;line-height:1.7;color:var(--muted,#7b8781)}',
      'body #zfB262Msg{font-size:11.5px;line-height:1.6;color:var(--muted,#7b8781);word-break:break-word}',
      'body #zfB262Msg[data-tone="err"]{color:#b4362f}',
      'body #zfB262Msg[data-tone="ok"]{color:var(--green,#1f6b4f)}',
      'body #zfB262Detail .zf-b262-actions{display:flex;justify-content:flex-end;gap:9px}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);
  }

  /* ---------------- 上传面板：说明字段注入 ---------------- */
  function injectDescField() {
    var nw = q('#zfExtNameWrap');
    if (!nw || q('#zfExtDescWrap')) { syncDescWrap(); return; }
    var dw = document.createElement('div');
    dw.id = 'zfExtDescWrap';
    dw.setAttribute('data-on', '0');
    dw.innerHTML = '<label for="zfExtDesc">知识说明（可选，列表和详情里显示）</label>'
      + '<textarea id="zfExtDesc" maxlength="200" placeholder="一两句话说清这个页面是干什么的，方便以后认出来"></textarea>';
    if (nw.parentNode) nw.parentNode.insertBefore(dw, nw.nextSibling);
    /* 说明显隐跟随名称块（app.js extDraftReset 收起时一并收起并清空） */
    if (!B262.descObs && window.MutationObserver) {
      B262.descObs = new MutationObserver(function () { syncDescWrap(); });
      B262.descObs.observe(nw, { attributes: true, attributeFilter: ['data-on'] });
    }
    syncDescWrap();
  }
  function syncDescWrap() {
    var nw = q('#zfExtNameWrap'), dw = q('#zfExtDescWrap');
    if (!nw || !dw) return;
    var on = nw.getAttribute('data-on') === '1';
    if (dw.getAttribute('data-on') !== (on ? '1' : '0')) dw.setAttribute('data-on', on ? '1' : '0');
    if (!on) { var d = q('#zfExtDesc'); if (d && d.value) d.value = ''; }
  }

  /* ---------------- 暂存说明 → 落库后补写 ---------------- */
  function normName(v) { return String(v || '').replace(/\s+/g, ' ').trim().slice(0, 60); }
  function stashDesc() {
    var d = q('#zfExtDesc'), ni = q('#zfExtName'), fi = q('#zfExtFile');
    var desc = d ? String(d.value || '').trim() : '';
    if (!desc) { B262.stash = null; return; }
    B262.stash = {
      name: normName(ni ? ni.value : ''),
      size: (fi && fi.files && fi.files[0]) ? fi.files[0].size : null,
      desc: desc.slice(0, 200), t: Date.now(), tries: 0
    };
    setTimeout(attachDesc, 350);
  }
  function attachDesc() {
    var st = B262.stash;
    if (!st) return;
    st.tries++;
    metaAll().then(function (rows) {
      var hit = null;
      (rows || []).forEach(function (r) {
        if (hit || !r) return;
        if (descOf(r)) return;                       /* 已有说明的不动 */
        if (st.name && r.name !== st.name) return;
        if (st.size != null && r.size !== st.size) return;
        if ((r.at || 0) < st.t - 2000) return;       /* 必须是本次点击后新建的 */
        hit = r;
      });
      if (hit) {
        hit.desc = st.desc;
        B262.stash = null;
        metaPut(hit).then(function () { enhanceRows(); }).catch(function () {});
      } else if (st.tries < 25) {
        setTimeout(attachDesc, 200);
      } else {
        B262.stash = null; /* 兜底放弃：记录仍在，仅说明未写上，详情层可补填 */
      }
    }).catch(function () {
      if (st.tries < 25) setTimeout(attachDesc, 300); else B262.stash = null;
    });
  }

  /* ---------------- 列表两行增强 + chips 悬浮说明 ---------------- */
  function refreshMetaMap() {
    return metaAll().then(function (rows) {
      var map = {};
      (rows || []).forEach(function (r) { if (r && r.id) map[r.id] = r; });
      B262.metaMap = map;
      return map;
    }).catch(function () { return B262.metaMap; });
  }
  function enhanceRows() {
    var rows = q('#zfExtRows');
    refreshMetaMap().then(function (map) {
      if (rows) {
        qa('.zf-ext-row', rows).forEach(function (row) {
          var btn = row.querySelector('[data-ext-open]');
          var copy = row.querySelector('.zf-ext-rowcopy');
          if (!btn || !copy) return;
          var id = btn.getAttribute('data-ext-open');
          var rec = map[id] || builtinRec(id);
          var txt = descOf(rec) || '—';
          var em = copy.querySelector('.zf-ext-desc');
          if (em) {
            if (em.textContent !== txt) em.textContent = txt;
          } else {
            em = document.createElement('em');
            em.className = 'zf-ext-desc';
            em.textContent = txt;
            var strong = copy.querySelector('strong');
            if (strong && strong.nextSibling) copy.insertBefore(em, strong.nextSibling);
            else copy.appendChild(em);
          }
        });
      }
      /* chips：title 悬浮说明 */
      ['#zfExtChips', '#zfExtShelfList'].forEach(function (sel) {
        var box = q(sel);
        if (!box) return;
        qa('[data-ext-open]', box).forEach(function (chip) {
          var id = chip.getAttribute('data-ext-open');
          var rec = map[id] || builtinRec(id);
          var d = descOf(rec);
          var t = d ? d : '点开看详情';
          if (chip.getAttribute('title') !== t) chip.setAttribute('title', t);
        });
      });
    });
  }

  /* ---------------- 引导文案同步（行为改了，文案不能再说「点一下就打开」） ---------------- */
  function updateHints() {
    var strip = q('#zfExtStrip .zf-ext-head small');
    if (strip && !B262.hintDone.strip) {
      strip.textContent = '点一下看名称和知识说明，详情里再新标签打开；自己做的 HTML 也能传上来挂在这里。';
      B262.hintDone.strip = true;
    }
    var shelf = q('#zfExtShelf .zf-ext-shelf-head small');
    if (shelf && !B262.hintDone.shelf) {
      shelf.textContent = '内置与自上传的 HTML，点名称先看说明详情、再新标签打开';
      B262.hintDone.shelf = true;
    }
  }

  /* ---------------- 详情层 ---------------- */
  function ensureDetailDom() {
    if (q('#zfB262Detail')) return;
    var bd = document.createElement('div');
    bd.id = 'zfB262Backdrop'; bd.hidden = true;
    var pn = document.createElement('div');
    pn.id = 'zfB262Detail'; pn.hidden = true;
    pn.setAttribute('role', 'dialog'); pn.setAttribute('aria-modal', 'true');
    pn.setAttribute('aria-labelledby', 'zfB262Title');
    pn.innerHTML = '<h3 id="zfB262Title">挂载详情</h3>'
      + '<strong class="zf-b262-name" id="zfB262Name"></strong>'
      + '<span class="zf-b262-lab" id="zfB262DescLab">知识说明</span>'
      + '<p class="zf-b262-desc-text" id="zfB262DescText" hidden></p>'
      + '<textarea id="zfB262Desc" rows="3" maxlength="200" placeholder="（还没写说明，可以在这里补填）"></textarea>'
      + '<p class="zf-b262-meta" id="zfB262Meta"></p>'
      + '<div id="zfB262Msg"></div>'
      + '<div class="zf-b262-actions">'
      + '<button type="button" class="btn btn-sm" id="zfB262Close">关闭</button>'
      + '<button type="button" class="btn btn-sm" id="zfB262Save">保存说明</button>'
      + '<button type="button" class="btn btn-primary btn-sm" id="zfB262Open"><span>在新标签页打开</span></button>'
      + '</div>';
    document.body.appendChild(bd);
    document.body.appendChild(pn);
  }
  function detailMsg(text, tone) {
    var m = q('#zfB262Msg');
    if (!m) return;
    m.textContent = text || '';
    if (tone) m.dataset.tone = tone; else delete m.dataset.tone;
  }
  function openDetail(id) {
    ensureDetailDom();
    var rec = builtinRec(id);
    var render = function (r) {
      B262.detailId = r.id;
      q('#zfB262Name').textContent = r.name || '(未命名)';
      var ta = q('#zfB262Desc'), dt = q('#zfB262DescText'), sv = q('#zfB262Save');
      if (r.builtin) {
        ta.hidden = true; sv.hidden = true;
        dt.hidden = false;
        dt.textContent = descOf(r) || '—';
      } else {
        dt.hidden = true; sv.hidden = false;
        ta.hidden = false;
        ta.value = descOf(r);
      }
      var meta = r.builtin
        ? '内置 · 私有存储 kb-materials/six-sigma-ch1.html · 登录后可取（批368 迁移）'
        : ('本地挂载 · ' + fmtBytes(r.size) + ' · 上传于 ' + fmtTime(r.at) + ' · 仅存本机浏览器（IndexedDB）');
      q('#zfB262Meta').textContent = meta;
      detailMsg('', null);
      q('#zfB262Backdrop').hidden = false;
      q('#zfB262Detail').hidden = false;
    };
    if (rec) { render(rec); return; }
    refreshMetaMap().then(function (map) {
      var r = map[id];
      if (!r) { toast('这条挂载记录已不存在'); return; }
      render(r);
    });
  }
  function closeDetail() {
    var bd = q('#zfB262Backdrop'), pn = q('#zfB262Detail');
    if (bd) bd.hidden = true;
    if (pn) pn.hidden = true;
    B262.detailId = null;
    detailMsg('', null);
  }
  function saveDesc() {
    var id = B262.detailId;
    if (!id || builtinRec(id)) return;
    var ta = q('#zfB262Desc');
    var desc = ta ? String(ta.value || '').trim().slice(0, 200) : '';
    refreshMetaMap().then(function (map) {
      var r = map[id];
      if (!r) { detailMsg('这条挂载记录已不存在', 'err'); return; }
      if (desc) r.desc = desc; else delete r.desc;
      return metaPut(r).then(function () {
        detailMsg(desc ? '说明已保存' : '已清空说明', 'ok');
        enhanceRows();
      });
    }).catch(function (err) {
      detailMsg('保存失败：' + (err && err.message ? err.message : err), 'err');
    });
  }
  function openInTab() {
    var id = B262.detailId;
    if (!id) return;
    var bi = builtinRec(id);
    /* 批368：内置素材已挪私有存储——优先走 b368 登录态签名链路；b368 未加载时回落旧口径 */
    if (bi) {
      if (window.ZF_B368 && typeof window.ZF_B368.openBuiltin === 'function') { window.ZF_B368.openBuiltin(); return; }
      window.open(bi.url, '_blank', 'noopener'); return;
    }
    refreshMetaMap().then(function (map) {
      var r = map[id];
      if (!r) { toast('这条挂载记录已不存在'); return; }
      /* 先同步开窗，再异步取 Blob：不然会被当成非用户手势而被弹窗拦截 */
      var win = window.open('', '_blank');
      if (!win) { toast('浏览器拦下了新标签页，请允许本站弹出窗口后重试'); return; }
      try {
        win.document.title = r.name;
        var tip = win.document.createElement('p');
        tip.style.cssText = 'font:13px/1.6 sans-serif;color:#7b8781;padding:24px';
        tip.textContent = '正在打开「' + r.name + '」…';
        (win.document.body || win.document.documentElement).appendChild(tip);
      } catch (e) {}
      blobGet(id).then(function (blob) {
        if (!blob) { try { win.close(); } catch (e) {} toast('文件内容已丢失，请重新挂载'); return; }
        var url = URL.createObjectURL(blob);
        if (B262.lastUrl) { try { URL.revokeObjectURL(B262.lastUrl); } catch (e) {} }
        B262.lastUrl = url;
        win.location.href = url;
      }).catch(function (err) {
        try { win.close(); } catch (e) {}
        toast('打开失败：' + (err && err.message ? err.message : err));
      });
    });
  }

  /* ---------------- window 捕获相位拦截（先于 app.js document 捕获分发器） ---------------- */
  function onWinClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    /* 详情层内部：全部自己消化，不外溢 */
    var inDetail = t.closest('#zfB262Detail, #zfB262Backdrop');
    if (inDetail) {
      e.preventDefault(); e.stopPropagation();
      if (t.closest('#zfB262Backdrop') || t.closest('#zfB262Close')) { closeDetail(); return; }
      if (t.closest('#zfB262Save')) { saveDesc(); return; }
      if (t.closest('#zfB262Open')) { openInTab(); return; }
      return;
    }
    /* 挂载条目点击（chips / 行内「打开」）→ 详情层，不再直接跳转 */
    var op = t.closest('[data-ext-open]');
    if (op) {
      e.preventDefault(); e.stopPropagation();
      openDetail(op.getAttribute('data-ext-open'));
      return;
    }
    /* 「确认挂载」：不拦，只暂存说明，落库后 attachDesc 补写 */
    if (t.closest('#zfExtDo')) { stashDesc(); return; }
    /* 打开面板 / 换文件：补一次增强与清空 */
    if (t.closest('#zfExtOpenPanel, #zfExtAddBtn')) { setTimeout(enhanceAll, 80); return; }
  }
  function onWinChange(e) {
    var t = e.target;
    if (t && t.id === 'zfExtFile') {
      var d = q('#zfExtDesc');
      if (d) d.value = '';
      setTimeout(syncDescWrap, 250);
    }
  }

  /* ---------------- 总增强入口（防抖） ---------------- */
  var enhTimer = null;
  function enhanceAll() {
    injectDescField();
    updateHints();
    enhanceRows();
  }
  function scheduleEnhance() {
    if (enhTimer) return;
    enhTimer = setTimeout(function () { enhTimer = null; enhanceAll(); }, 60);
  }

  /* observer 过滤：只对「挂载四容器」（面板/横条/挂载架/行列表）的变动做增强，
     其余全页渲染（大量 childList）一概不触发，防性能塌陷与自激循环；
     本模块自己的注入（#zfExtDescWrap/.zf-ext-desc/详情层）不算外来变动。 */
  function relTarget(r) {
    var t = r.target;
    if (!t) return null;
    var el = (t.nodeType === 1) ? t : (t.parentElement || null);
    if (!el || !el.closest) return null;
    if (el.closest('.zf-ext-desc, #zfExtDescWrap')) return null;          /* 自身注入：忽略 */
    if (el.id === 'zfExtRows' || el.id === 'zfExtChips' || el.id === 'zfExtShelfList') return el;
    return el.closest('#zfExtPanel, #zfExtStrip, #zfExtShelf') || null;
  }
  function onMut(recs) {
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (r.type !== 'childList') continue;
      if (relTarget(r)) { scheduleEnhance(); return; }
      for (var j = 0; j < r.addedNodes.length; j++) {                      /* 首建：容器本体被 append */
        var n = r.addedNodes[j];
        if (n && n.nodeType === 1 && (n.id === 'zfExtPanel' || n.id === 'zfExtStrip' || n.id === 'zfExtShelf')) { scheduleEnhance(); return; }
      }
    }
  }

  ZM.define('b262', {
    init: function (api) {
      A = api;
      ensureStyle();
      window.addEventListener('click', onWinClick, true);
      window.addEventListener('change', onWinChange, true);
      if (window.MutationObserver && document.body) {
        var mo = new MutationObserver(onMut);
        mo.observe(document.body, { childList: true, subtree: true });
      }
      /* 面板可能已存在（模块晚于 unlock 注入），立即补一轮 */
      enhanceAll();
      /* 探针：QA/冒烟用 */
      window.ZF_B262 = {
        version: 'b262',
        openDetail: openDetail,
        closeDetail: closeDetail,
        enhance: enhanceAll,
        stashState: function () { return !!B262.stash; }
      };
    }
  });
})();
