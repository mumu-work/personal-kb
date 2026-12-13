/* 知返 · 批次一一二（b112）：前端四修 + 顺手小项
   ① 资料删除 UI：资料库列表每项删除入口 + 逐字输入资料名二次确认（对齐模块删除防误删）；
      fn_material_delete（批次111 契约待交付）按 PGRST202/404 探测降级「删除功能待后台更新后可用」，点按重探；
      RPC 成功后按响应里的 storage 对象清单走 Storage API 删对象，对象删除失败如实提示「库记录已删、文件残留需后台清理」；
      确认弹窗先经 v_material_links 展示「该资料被 N 处引用」（有引用时）。
   ② BUG-173 登录卡残留：navigate 包装——目标 lock 且当前未锁（body 无 zf-locked）且有会话 → 改投 dashboard，
      登录成功后锁屏卡不再滞留、URL 不再停 #lock。边界：已登录态点「预览访问校验页」同样回 dashboard（路由与鉴权一致）。
   ③ BUG-139 面试深链 + 列表假空：index.html popstate 处理器把 '#interviews/q/<id>' 这类不在 routeTitles 的
      hash 兜回 dashboard、且其内部 navigate 绕过 M7 包装（'#interviews' 经地址栏/前进后退进入时列表不渲染）。
      运行时后置 popstate/hashchange 监听（注册晚于冻结页，纠偏在其后执行）：hash 命中面试深链 → ZF_M7.bootHash() 重放。
   ④ IT-10 EXT 缓存失效：包装 ZF_MOD.api.refresh——先 extLoad(true) 重拉 v_block_ext/v_node_ext 再走原 refresh 链，
      节点角色等扩展字段写完后徽章同源刷新（手册口径：refresh 链加 EXT 失效钩子）。
   ⑤ 顺手小项：toast 同文案去重（#toastContainer MutationObserver，源无关）；标签库等 .zfmod-backdrop
      动态弹窗在真实导航发生时一并关闭（对齐 index.html closeModals 对静态弹窗的语义，修「无触发残留」）。
   依赖：window.ZF_MOD（mod-core 的 U），不改 index.html、app.js 只加注册行。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-b112] 加载器未就绪，放弃初始化'); return; }
  if (window.ZF_B112) return;

  var U = ZM.u || {};
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '&gt;': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function A() { return ZM.api; }
  function toast(m) { try { A().toast(m); } catch (e) { try { window.ZF_UI.toast(m); } catch (e2) {} } }
  function locked() { return !!(document.body && document.body.classList.contains('zf-locked')); }
  function hasSession() {
    try { return !!(window.SB && SB.session && SB.session.access_token); } catch (e) { return false; }
  }

  var S = {
    matProbe: null,   /* null=未探测 true=fn_material_delete 就绪 false=缺 SQL 降级 */
    matBusy: false
  };
  var lastFixHash = '';   /* ③ 已纠偏的深链 hash（back 落回重复条目时跳过，防返回键失效） */
  window.ZF_B112 = { version: 'b112', state: S };

  /* ---------- ② BUG-173 + ⑤ 弹窗残留：navigate 包装（最外层） ---------- */
  function wrapNavigate() {
    var ui = window.ZF_UI;
    if (!ui || !ui.navigate || ui.navigate.__b112) return;
    var orig = ui.navigate;
    var wrapped = function (route) {
      if (route === 'lock' && !locked() && hasSession()) route = 'dashboard';
      var beforeHash = ''; try { beforeHash = location.hash; } catch (e) {}
      var beforePage = (q('.page.active') || {}).id || '';
      var r = orig.apply(this, arguments.length ? [route] : []);
      /* 真实发生了导航（页或 hash 变化）才清动态弹窗——脏编辑拦截等「导航未发生」场景不关弹窗 */
      var afterPage = (q('.page.active') || {}).id || '';
      var afterHash = ''; try { afterHash = location.hash; } catch (e) {}
      /* 应用层真实导航到别处后，清掉深链纠偏记忆（之后重进同一深链仍会纠偏） */
      if (afterHash !== lastFixHash) lastFixHash = '';
      if ((afterPage && afterPage !== beforePage) || afterHash !== beforeHash) {
        try { if (U.closeAll) U.closeAll(); } catch (e) {}
      }
      return r;
    };
    wrapped.__b112 = true;
    ui.navigate = wrapped;
  }

  /* ---------- ③ BUG-139：面试深链 popstate/hashchange 纠偏 ----------
     实测时序（tools/trace_b139_events.cjs）：location.hash 赋值与 history.back() 都是
     popstate 先发（冻结页处理器同步把深链兜回 dashboard 并 pushState）、hashchange 后发，
     且 hashchange 的 e.newURL 仍携带原目标深链——纠偏必须以 e.newURL 为准。 */
  function interviewHashFix(e) {
    if (locked()) return;   /* 锁屏期由 app.js 的 lockRouteOnly 接管 */
    var h = '';
    try {
      if (e && e.type === 'hashchange' && e.newURL) {
        var i = String(e.newURL).indexOf('#');
        h = i >= 0 ? String(e.newURL).slice(i) : '';
      }
      if (!h) h = String(location.hash || '');
    } catch (err) { return; }
    if (h.indexOf('#interviews') !== 0) return;
    /* 同一条深链已纠偏过：back 落回历史里的重复条目时让冻结页回退生效（→dashboard），
       否则返回键会被纠偏顶回问题页、看似失效 */
    if (lastFixHash === h) return;
    lastFixHash = h;
    try {
      /* bootHash 只读 location.hash（已被冻结页改写成 #dashboard）——先 replaceState 还原深链，
         replaceState 不触发 popstate/hashchange，无递归 */
      try { history.replaceState(null, '', h); } catch (e0) {}
      if (window.ZF_M7 && window.ZF_M7.bootHash) window.ZF_M7.bootHash();
    } catch (err2) { console.error('[mod-b112] 面试深链纠偏失败', err2); }
  }
  function bindInterviewFix() {
    try {
      window.addEventListener('popstate', interviewHashFix);
      window.addEventListener('hashchange', interviewHashFix);
    } catch (e) {}
  }

  /* ---------- ④ IT-10：refresh 链加 EXT 失效钩子 ---------- */
  function wrapRefresh() {
    var api = ZM.api;
    if (!api || !api.refresh || api.refresh.__b112) return;
    var orig = api.refresh;
    var wrapped = function () {
      var self = this, args = arguments;
      var pre;
      try { pre = (U.extLoad) ? Promise.resolve(U.extLoad(true)).catch(function () {}) : Promise.resolve(); }
      catch (e) { pre = Promise.resolve(); }
      return pre.then(function () { return orig.apply(self, args); });
    };
    wrapped.__b112 = true;
    api.refresh = wrapped;
  }

  /* ---------- ⑤ toast 同文案去重（源无关） ---------- */
  function bindToastDedupe() {
    var host = q('#toastContainer');
    if (!host || !window.MutationObserver) return;
    new MutationObserver(function () {
      var seen = {};
      qa('.toast', host).forEach(function (el) {
        var k = el.textContent || '';
        if (seen[k]) { if (el.parentNode) el.parentNode.removeChild(el); }
        else seen[k] = true;
      });
    }).observe(host, { childList: true });
  }

  /* ---------- ① 资料删除 ---------- */
  function errText(e) {
    if (!e) return '';
    if (e.body) { try { var b = typeof e.body === 'string' ? JSON.parse(e.body) : e.body; return String(b.message || b.hint || b.code || e.message || e); } catch (x) {} }
    return String((e && e.message) || e);
  }
  function isMissingRpc(e) {
    var m = errText(e);
    return m.indexOf('PGRST202') >= 0 || m.indexOf('Could not find') >= 0 || /\b404\b/.test(m);
  }
  /* 契约参数名以批次111 交付为准；探测用空参（函数存在则参数校验先炸、缺失则 PGRST202） */
  function probeMat(force) {
    if (S.matProbe != null && !force) return Promise.resolve(S.matProbe);
    return A().API.call('fn_material_delete', { p_material: null }).then(function () {
      S.matProbe = true; paintMatDelState(); return true;
    }, function (e) {
      S.matProbe = !isMissingRpc(e); paintMatDelState(); return S.matProbe;
    });
  }
  function matRowId(row) {
    var act = q('[data-reveal-material]', row) || q('[data-zf-material-open]', row);
    if (!act) return null;
    return act.dataset.revealMaterial || act.dataset.zfMaterialOpen || null;
  }
  function decorateMatList() {
    var list = q('#resourceView .resource-list');
    if (!list) return;
    qa('.resource-card', list).forEach(function (row) {
      if (row.hasAttribute('data-zf-tpl')) return;
      if (q('[data-b112-act="mat-del"]', row)) return;
      var mid = matRowId(row);
      if (!mid) return;
      var title = (q('.resource-copy strong', row) || {}).textContent || '';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'text-link zf-b112-matdel';
      btn.setAttribute('data-b112-act', 'mat-del');
      btn.setAttribute('data-mid', mid);
      btn.setAttribute('data-title', title);
      btn.textContent = '删除';
      row.appendChild(btn);
    });
    probeMat(false);
  }
  function paintMatDelState() {
    qa('[data-b112-act="mat-del"]').forEach(function (b) {
      if (S.matProbe === false) {
        b.classList.add('zf-b112-off');
        b.setAttribute('title', '删除功能待后台更新后可用（点按重探）');
      } else {
        b.classList.remove('zf-b112-off');
        b.removeAttribute('title');
      }
    });
  }

  /* 响应里的 storage 对象清单（契约待 111 核对：兼容多种形态） */
  function storageTargets(resp) {
    var out = [];
    function push(bucket, path) { if (bucket && path) out.push({ bucket: bucket, path: path }); }
    function walk(v, bucket) {
      if (!v) return;
      if (typeof v === 'string') { if (bucket && v.indexOf('/') >= 0) push(bucket, v); return; }
      if (Array.isArray(v)) { v.forEach(function (x) { walk(x, bucket); }); return; }
      if (typeof v === 'object') {
        var b = v.bucket || v.bucket_id || bucket;
        var p = v.path || v.storage_path || v.name || v.object || v.key;
        if (b && p) { push(b, p); return; }
        Object.keys(v).forEach(function (k) {
          if (/storage|object|attachment|file|path/i.test(k)) walk(v[k], b || (/(bucket)/i.test(k) ? v[k] : bucket));
        });
      }
    }
    walk(resp && (resp.storage || resp.objects || resp.storageObjects || resp.attachments || resp.files), resp && resp.bucket);
    /* 去重 */
    var seen = {}; return out.filter(function (o) { var k = o.bucket + '/' + o.path; if (seen[k]) return false; seen[k] = true; return true; });
  }
  function storageDelete(bucket, path) {
    var cfg = (window.SB && SB.cfg) || {};
    var base = String(cfg.url || '').replace(/\/$/, '');
    var key = cfg.key || cfg.anonKey || '';
    var token = (SB.session && SB.session.access_token) || key;
    return fetch(base + '/storage/v1/object/' + encodeURIComponent(bucket) + '/' + String(path).split('/').map(encodeURIComponent).join('/'), {
      method: 'DELETE',
      headers: { 'apikey': key, 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: '{}'
    }).then(function (r) { if (!r.ok) throw new Error('storage ' + r.status); return true; });
  }

  var matDelCtx = null;   /* {id, title, refs} */
  function openMatDel(id, title) {
    if (S.matProbe === false) {
      /* 缺 SQL：点按重探，免刷新激活 */
      probeMat(true).then(function (ok) {
        if (ok) openMatDel(id, title);
        else toast('删除功能待后台更新后可用');
      });
      return;
    }
    matDelCtx = { id: id, title: title, refs: null };
    var body =
      '<div class="zfmod-note">删除后资料正文不可恢复；与节点的挂载关系一并解除。</div>' +
      '<div class="zfmod-note" id="zfB112RefLine" hidden></div>' +
      '<div class="zfmod-note">需逐字输入资料名：<b>' + esc(title) + '</b></div>' +
      '<input type="text" class="zfmod-btn" id="zfB112DelName" style="width:100%;text-align:left;cursor:text" autocomplete="off" placeholder="逐字输入资料名以确认">' +
      '<div class="zfmod-note" id="zfB112DelErr" role="alert" style="color:#b42318" hidden></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      '<button type="button" class="zfmod-btn" data-b112-act="mat-cancel">取消</button>' +
      '<button type="button" class="zfmod-btn primary" id="zfB112DelOk" data-b112-act="mat-confirm" disabled>确认删除</button></div>';
    U.openModal('zfB112MatDel', '删除资料', body);
    var inp = q('#zfB112DelName');
    if (inp) inp.addEventListener('input', function () {
      var ok = q('#zfB112DelOk');
      if (ok) ok.disabled = inp.value !== title;
    });
    /* 引用计数：有引用时在确认弹窗先展示 */
    if (A().API.materialLinks) {
      A().API.materialLinks(id).then(function (rows) {
        var n = (rows || []).length;
        if (!matDelCtx || matDelCtx.id !== id) return;
        matDelCtx.refs = n;
        var line = q('#zfB112RefLine');
        if (line && n > 0) { line.hidden = false; line.textContent = '该资料被 ' + n + ' 处引用，删除后这些节点的挂载关系一并解除。'; }
      }).catch(function () {});
    }
  }
  function matDelFail(msg) {
    var e = q('#zfB112DelErr');
    if (e) { e.hidden = false; e.textContent = msg; }
  }
  function doMatDel() {
    if (!matDelCtx || S.matBusy) return;
    var id = matDelCtx.id;
    S.matBusy = true;
    var okBtn = q('#zfB112DelOk'); if (okBtn) okBtn.disabled = true;
    A().API.call('fn_material_delete', { p_material: id }).then(function (resp) {
      var targets = storageTargets(resp);
      if (!targets.length) return { orphan: false };
      /* 库记录已删 → 逐个清 storage 对象；任一失败如实提示残留 */
      return Promise.all(targets.map(function (t) {
        return storageDelete(t.bucket, t.path).then(function () { return true; }, function () { return false; });
      })).then(function (rs) { return { orphan: rs.indexOf(false) >= 0 }; });
    }).then(function (r) {
      S.matBusy = false;
      U.close('zfB112MatDel'); matDelCtx = null;
      if (r && r.orphan) toast('库记录已删、文件残留需后台清理');
      else toast('资料已删除');
      return A().refresh();
    }).catch(function (e) {
      S.matBusy = false;
      if (okBtn) okBtn.disabled = false;
      if (isMissingRpc(e)) {
        S.matProbe = false; paintMatDelState();
        matDelFail('删除功能待后台更新后可用（服务端数据层未就绪）');
      } else {
        matDelFail('删除失败：' + (errText(e) || '接口不可用'));
      }
    });
  }

  /* ---------- 动作分发（mod-core U.onAct 同款 capture 委派） ---------- */
  function onAct(e) {
    var t = e.target;
    var el = t && t.closest ? t.closest('[data-b112-act]') : null;
    if (!el) return;
    if (locked()) return;
    var act = el.getAttribute('data-b112-act');
    try {
      if (act === 'mat-del') { e.preventDefault(); e.stopPropagation(); openMatDel(el.getAttribute('data-mid'), el.getAttribute('data-title') || ''); }
      else if (act === 'mat-confirm') { e.preventDefault(); doMatDel(); }
      else if (act === 'mat-cancel') { e.preventDefault(); U.close('zfB112MatDel'); matDelCtx = null; }
    } catch (err) { console.error('[mod-b112]', err); }
  }

  ZM.define('b112', {
    init: function () {
      U = ZM.u || {};
      U.style('zfB112Css',
        '.zf-b112-matdel{margin-left:auto;flex:0 0 auto}' +
        '.zf-b112-off{opacity:.45;cursor:not-allowed}' +
        '#zfB112DelName{border:1px solid var(--line,#e5e7eb);border-radius:8px;padding:8px 10px;font-size:13px}');
      wrapNavigate();
      bindInterviewFix();
      wrapRefresh();
      bindToastDedupe();
      document.addEventListener('click', onAct, true);
      ZM.on('render', function () { try { decorateMatList(); } catch (e) { console.error('[mod-b112]', e); } });
      document.addEventListener('zf:node-open', function () { setTimeout(function () { try { decorateMatList(); } catch (e) {} }, 0); });
      decorateMatList();
    }
  });
})();
