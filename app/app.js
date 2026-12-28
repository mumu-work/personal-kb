/* 知返 · 应用层：登录门 + 真实数据渲染 + 写操作接管
   红线：① 口令门整体移除，改 Supabase Auth 邮箱密码；② 读只走视图/只读函数，写只走 fn_*；
        ③ 敏感区块默认遮罩，揭示走 fn_block_reveal 并自动重遮；④ 无直连表写入。 */
(function () {
  'use strict';
  var API = window.ZF_API;
  var q = function (s, r) { return (r || document).querySelector(s); };
  var qa = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  /* 批次二九二（BUG-271）：active/modulesActive 原先只在 loadAll 内赋值，boot 的 await
     链未走完（慢网窗口）时 openNode→renderKnowledge→moduleNodes 对 undefined 取
     .filter 抛 TypeError；字面量补两空键从 t=0 兜住，loadAll 完成后整体覆写。 */
  var D = { modules: [], nodes: [], blocks: {}, relations: [], pending: [], materials: [], events: [], versions: [], batches: [], stats: null, links: [], repairs: [], repairsErr: null, active: [], modulesActive: [] };
  var schema = 'unknown';
  var current = { moduleId: null, nodeId: null };
  var maskTimers = {};

  function ui() { return window.ZF_UI || {}; }
  function nav(route) { var u = ui(); if (u.navigate) u.navigate(route); }
  function toast(msg) { var u = ui(); if (u.toast) u.toast(msg); else console.log(msg); }

  /* ---------- 未登录硬门禁：无会话时只留锁屏页，外壳可见但不可交互 ---------- */
  var GATE = { on: false, css: false, menu: null, top: null };
  function closestOf(t, sel) { return (t && t.closest) ? t.closest(sel) : null; }
  function inLock(t) { return !!closestOf(t, '#page-lock'); }
  function setInert(el, on) {
    if (!el) return;
    try { if (on) el.setAttribute('inert', ''); else el.removeAttribute('inert'); } catch (e) {}
  }
  function ensureGateStyle() {
    if (GATE.css) return;
    GATE.css = true;
    var st = document.createElement('style');
    st.id = 'zfGateStyle';
    st.textContent = [
      /* 未登录：整个系统界面从画面里消失，屏幕上只剩登录卡（不是透明度/灰化） */
      'body.zf-locked #sidebar,body.zf-locked .topbar,body.zf-locked .mobile-backdrop{display:none!important}',
      'body.zf-locked .app{grid-template-columns:minmax(0,1fr)!important}',
      'body.zf-locked .page:not(#page-lock){display:none!important}',
      'body.zf-locked .content{padding:0!important;max-width:none!important}',
      'body.zf-locked #page-lock{display:flex!important;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;padding:24px 16px}',
      'body.zf-locked #page-lock .lock-page{min-height:0!important;width:100%}',
      'body.zf-locked .nav-count{visibility:hidden}'
      /* BUG-063：菜单与复制面板的规则已移入常驻 UI 样式（ensureUiStyle）——
         已登录态正常重载不经过锁屏，留在这里会出现「样式只在锁屏时才存在」的时机缺陷 */
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);
  }
  /* ---------- 全站禁用态：倒计时/提交中的按钮必须与可点击态区分 ---------- */
  var UI_CSS = false;
  function ensureUiStyle() {
    if (UI_CSS) return;
    UI_CSS = true;
    var st = document.createElement('style');
    st.id = 'zfUiStyle';
    st.textContent = [
      'body .btn:disabled,body .btn-primary:disabled,body .text-link:disabled,body .icon-btn:disabled,body .zf-menu-item:disabled{opacity:.45!important;filter:grayscale(.8) saturate(.4)!important;cursor:not-allowed!important;box-shadow:none!important}',
      'body .btn:disabled:hover,body .btn:disabled:active{transform:none!important}',
      'body .btn:disabled:hover{background:var(--surface)!important;border-color:var(--line)!important}',
      'body .btn-primary:disabled,body .btn-primary:disabled:hover,body .btn-primary:disabled:active{background:var(--green)!important;border-color:var(--green)!important}',
      'body .text-link:disabled:hover{color:var(--green)!important}',
      'body .icon-btn:disabled:hover,body .zf-menu-item:disabled:hover{background:transparent!important}',
      'body .zf-spin{display:inline-block;width:12px;height:12px;margin-left:8px;vertical-align:-2px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:zfSpin .7s linear infinite;opacity:.9}',
      '@keyframes zfSpin{to{transform:rotate(360deg)}}',
      /* 登录卡：系统副标 + 灰色小字（原测试式说明已从 DOM 移除） */
      '#page-lock .lock-card .zf-lock-sub{margin:2px 0 18px;color:var(--muted,#7b8781);font-size:12.5px;line-height:1.7}',
      '#page-lock .lock-card .zf-lock-hint{display:block;margin:10px 0 0;color:var(--muted,#7b8781);font-size:11.5px;line-height:1.6}',
      /* 顶栏个人区：头像 + 昵称 */
      'body .zf-top-profile{display:inline-flex;align-items:center;gap:8px;height:38px;max-width:180px;padding:3px 11px 3px 3px;border:1px solid var(--line,#e3e6df);border-radius:999px;background:var(--surface,#fffefa);color:var(--text-2,#42524c);font:inherit;font-size:12px;cursor:pointer}',
      'body .zf-top-profile:hover{border-color:var(--line-strong,#d4d9d1);background:var(--surface-2,#f8f8f3)}',
      'body .zf-top-profile .zf-name{max-width:112px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      /* ≤400px：顶栏只有 62px 高、标题要让位。个人区收成头像圈，昵称文字隐去（390 及以上保持输出昵称） */
      '@media (max-width:380px){body .zf-top-profile{gap:0;padding:3px;max-width:38px;justify-content:center}body .zf-top-profile .zf-name{display:none}.topbar-title strong#topbarTitle{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}}',
      'body .zf-avatar{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;background:var(--green-soft,#e8f0eb);color:var(--green,#245b4b);font-size:11px;font-weight:700;flex:0 0 auto;overflow:hidden}',
      'body .zf-avatar img,#sidebar .profile .avatar img{width:100%;height:100%;object-fit:cover;border-radius:50%;display:block}',
      '#sidebar .profile .avatar{padding:0;overflow:hidden}',
      /* 资料弹窗 */
      '#zfProfileModal .icon-btn.small{font-size:17px;line-height:1;color:var(--muted,#7b8781)}',
      'body .zf-avatar-row{display:flex;align-items:center;gap:14px;margin-bottom:18px}',
      'body .zf-avatar-preview{width:58px;height:58px;border-radius:50%;display:grid;place-items:center;background:var(--green-soft,#e8f0eb);color:var(--green,#245b4b);font-size:18px;font-weight:700;flex:0 0 auto;overflow:hidden}',
      'body .zf-avatar-preview img{width:100%;height:100%;object-fit:cover;border-radius:50%;display:block}',
      'body .zf-profile-tip{margin:7px 0 0;color:var(--muted,#7b8781);font-size:11px;line-height:1.6}',
      'body .zf-profile-msg{margin:0;color:var(--red,#a7564f);font-size:12px;line-height:1.6;min-height:0}',
      /* 编号实时提示：.field>span 会把 span 当字段标签，这里按辅助说明覆写 */
      'body .badge.conflict{background:rgba(220,38,38,.1);color:#b91c1c;border:1px solid rgba(220,38,38,.25)}',
      'body .cycle-note{margin:0 0 10px;padding:8px 10px;border-radius:8px;background:rgba(220,38,38,.08);color:#b91c1c;font-size:12px;line-height:1.6}',
      '#nodeModal .field > span.form-hint{display:block;font-size:11px;font-weight:400;line-height:1.5;letter-spacing:0;text-transform:none;color:var(--muted,#7b8781);margin-top:4px}',
      /* BUG-064：侧栏底部（备份提示 + 个人入口）常驻可见。
         侧栏是 height:100vh + overflow-y:auto 的 flex 列，导航内容一高就把 .sidebar-bottom 顶到折叠线下，
         默认滚动位置下个人入口只剩几像素、点不到。改为在滚动容器内 sticky 贴底：不新增 DOM、不随内容滚走 */
      'body #sidebar{padding-bottom:12px;overscroll-behavior:contain}',
      'body #sidebar .sidebar-bottom{position:sticky;bottom:0;z-index:6;margin-top:auto;background:var(--surface,#fffefa);padding-bottom:2px;box-shadow:0 -12px 18px -14px rgba(20,32,27,.22)}',
      'body #sidebar .profile{border-top:1px solid var(--line,#e3e6df)}',
      /* BUG-063：菜单与复制面板样式常驻注入（原先寄生在 ensureGateStyle，只有锁屏时才加载）。
         侧栏 #zfProfileMenu 与顶栏 #zfTopMenu 共用 .zf-menu，一处定义两处生效 */
      '.zf-menu{position:fixed;z-index:120;min-width:208px;padding:6px;background:var(--surface,#fffefa);border:1px solid var(--line,#e3e6df);border-radius:12px;box-shadow:0 18px 44px rgba(20,32,27,.18),0 2px 6px rgba(20,32,27,.06);display:flex;flex-direction:column;gap:2px}',
      '.zf-menu[hidden]{display:none!important}',
      '.zf-menu-item{display:flex;align-items:center;gap:9px;width:100%;padding:9px 10px;border:0;background:transparent;border-radius:9px;color:var(--text-2,#42524c);font:inherit;font-size:12.5px;line-height:1.3;cursor:pointer;text-align:left}',
      '.zf-menu-item:hover{background:var(--surface-2,#f8f8f3);color:var(--text,#20302a)}',
      '.zf-menu-item svg{width:16px;height:16px;flex:0 0 auto;color:var(--muted,#7b8781)}',
      '.zf-menu-item small{margin-left:auto;color:var(--muted,#7b8781);font-size:10.5px}',
      /* BUG-052：自动复制被浏览器拦下时的手动复制面板 */
      '.zf-copy-panel{position:fixed;z-index:130;left:50%;top:50%;transform:translate(-50%,-50%);width:min(560px,calc(100vw - 32px));max-height:calc(100vh - 64px);padding:16px;background:var(--surface,#fffefa);border:1px solid var(--line,#e3e6df);border-radius:14px;box-shadow:0 24px 64px rgba(20,32,27,.24);display:flex;flex-direction:column;gap:10px}',
      '.zf-copy-panel[hidden]{display:none!important}',
      '.zf-copy-panel h3{margin:0;font-size:14px;color:var(--text,#20302a)}',
      '.zf-copy-panel p{margin:0;color:var(--muted,#7b8781);font-size:11.5px;line-height:1.6}',
      '.zf-copy-panel textarea{width:100%;min-height:220px;max-height:calc(100vh - 260px);resize:vertical;font:12px/1.65 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--text,#20302a);background:var(--surface-2,#f8f8f3);border:1px solid var(--line,#e3e6df);border-radius:10px;padding:10px}',
      '.zf-copy-panel .zf-copy-actions{display:flex;justify-content:flex-end;gap:9px}',
      /* 批次十二：外部 HTML 挂载（六西格玛内置入口 + 通用上传挂载） */
      'body #zfExtStrip{margin:0 0 18px;padding:13px 15px;border:1px solid var(--line,#e3e6df);border-radius:14px;background:var(--surface,#fffefa);display:flex;align-items:center;gap:10px;flex-wrap:wrap}',
      'body #zfExtStrip .zf-ext-head{flex:1 1 220px;min-width:0}',
      'body #zfExtStrip .zf-ext-head strong{display:block;font-size:13px;color:var(--text,#20302a)}',
      'body #zfExtStrip .zf-ext-head small{display:block;margin-top:3px;color:var(--muted,#7b8781);font-size:11.5px;line-height:1.55}',
      'body #zfExtStrip .zf-ext-chips{display:flex;flex-wrap:wrap;gap:8px;flex:0 1 auto}',
      'body .zf-ext-chip{display:inline-flex;align-items:center;gap:7px;max-width:100%;min-height:32px;padding:5px 11px;border:1px solid var(--line,#e3e6df);border-radius:999px;background:var(--surface-2,#f8f8f3);color:var(--text,#20302a);font-size:12.5px;cursor:pointer}',
      'body .zf-ext-chip:hover{border-color:var(--green,#1f6b4f);color:var(--green,#1f6b4f)}',
      'body .zf-ext-chip>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      'body .zf-ext-chip svg{width:14px;height:14px;flex:0 0 auto}',
      'body #zfExtShelf{margin-top:14px;padding:12px 14px;border:1px solid var(--line,#e3e6df);border-radius:12px;background:var(--surface,#fffefa)}',
      'body #zfExtShelf .zf-ext-shelf-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px}',
      'body #zfExtShelf .zf-ext-shelf-head strong{font-size:12.5px;color:var(--text,#20302a)}',
      'body #zfExtShelf .zf-ext-shelf-head small{color:var(--muted,#7b8781);font-size:11px}',
      'body #zfExtShelf .zf-ext-shelf-list{display:flex;flex-wrap:wrap;gap:8px}',
      'body #zfExtBackdrop{position:fixed;inset:0;z-index:140;background:rgba(20,32,27,.34)}',
      'body #zfExtBackdrop[hidden]{display:none!important}',
      'body #zfExtPanel{position:fixed;z-index:141;left:50%;top:50%;transform:translate(-50%,-50%);width:min(580px,calc(100vw - 24px));max-height:calc(100vh - 40px);overflow-y:auto;padding:18px;background:var(--surface,#fffefa);border:1px solid var(--line,#e3e6df);border-radius:16px;box-shadow:0 24px 64px rgba(20,32,27,.26);display:flex;flex-direction:column;gap:12px}',
      'body #zfExtPanel[hidden]{display:none!important}',
      'body #zfExtPanel h3{margin:0;font-size:15px;color:var(--text,#20302a)}',
      'body #zfExtPanel .zf-ext-note{margin:0;color:var(--muted,#7b8781);font-size:11.5px;line-height:1.65}',
      'body #zfExtPick{position:relative;display:flex;align-items:center;justify-content:center;min-height:62px;border:1px dashed var(--line,#e3e6df);border-radius:12px;color:var(--muted,#7b8781);font-size:12.5px;cursor:pointer}',
      'body #zfExtPick:hover{border-color:var(--green,#1f6b4f);color:var(--green,#1f6b4f)}',
      'body #zfExtFile{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}',
      'body #zfExtNameWrap{display:none;flex-direction:column;gap:6px}',
      'body #zfExtNameWrap[data-on="1"]{display:flex}',
      'body #zfExtNameWrap label{font-size:11.5px;color:var(--muted,#7b8781)}',
      'body #zfExtName{width:100%;padding:9px 11px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface-2,#f8f8f3);color:var(--text,#20302a);font-size:13px}',
      'body #zfExtMsg{font-size:11.5px;line-height:1.6;color:var(--muted,#7b8781);word-break:break-word}',
      'body #zfExtMsg[data-tone="err"]{color:#b4362f}',
      'body #zfExtMsg[data-tone="ok"]{color:var(--green,#1f6b4f)}',
      'body #zfExtRows{display:flex;flex-direction:column;gap:8px}',
      'body .zf-ext-row{display:flex;align-items:center;gap:8px;padding:9px 10px;border:1px solid var(--line,#e3e6df);border-radius:10px;background:var(--surface-2,#f8f8f3)}',
      'body .zf-ext-row .zf-ext-rowcopy{flex:1 1 auto;min-width:0}',
      'body .zf-ext-row strong{display:block;font-size:12.5px;color:var(--text,#20302a);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      'body .zf-ext-row small{display:block;margin-top:2px;color:var(--muted,#7b8781);font-size:11px}',
      'body #zfExtPanel .zf-ext-open{padding:5px 10px;border:1px solid var(--line,#e3e6df);border-radius:8px;background:var(--surface,#fffefa);color:var(--text,#20302a);font-size:11.5px;cursor:pointer}',
      'body #zfExtPanel .zf-ext-open:hover{border-color:var(--green,#1f6b4f);color:var(--green,#1f6b4f)}',
      'body #zfExtPanel .zf-ext-del{padding:5px 10px;border:1px solid var(--line,#e3e6df);border-radius:8px;background:var(--surface,#fffefa);color:var(--muted,#7b8781);font-size:11.5px;cursor:pointer}',
      'body #zfExtPanel .zf-ext-del[data-armed="1"]{border-color:#b4362f;color:#b4362f}',
      'body #zfExtPanel .zf-ext-actions{display:flex;justify-content:flex-end;gap:9px}',
      'body.zf-locked #zfExtPanel,body.zf-locked #zfExtBackdrop{display:none!important}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);
  }
  /* 提交中：按钮保持禁用 + 尾部小 spinner；结束即移除，不改配色与布局 */
  function setBusy(el, on) {
    if (!el) return;
    el.disabled = !!on;
    var sp = q('.zf-spin', el);
    if (on) {
      if (!sp) { sp = document.createElement('span'); sp.className = 'zf-spin'; sp.setAttribute('aria-hidden', 'true'); el.appendChild(sp); }
    } else if (sp && sp.parentNode) { sp.parentNode.removeChild(sp); }
  }
  function lockRouteOnly() {
    nav('lock');
    qa('.nav-item').forEach(function (n) { n.classList.remove('active'); });
    var title = q('#topbarTitle'); if (title) title.textContent = '访问口令校验';
    if (location.hash !== '#lock') { try { history.replaceState(null, '', '#lock'); } catch (e) {} }
  }
  function applyLock() {
    GATE.on = true;
    ensureGateStyle();
    if (GATE.menu) GATE.menu.hidden = true;
    try { closeExtPanel(); } catch (e) {}
    document.body.classList.add('zf-locked');
    document.body.classList.remove('sidebar-open');
    try { var u = ui(); if (u.closeModals) u.closeModals(); } catch (e) {}
    qa('.page').forEach(function (p) {
      if (p.id === 'page-lock') { setInert(p, false); p.classList.add('active'); }
      else { p.classList.remove('active'); setInert(p, true); }
    });
    setInert(q('#sidebar'), true);
    setInert(q('.topbar'), true);
    lockRouteOnly();
  }
  function applyUnlock() {
    GATE.on = false;
    if (GATE.menu) GATE.menu.hidden = true;
    try { ensureProfileMenu(); } catch (e) {}
    document.body.classList.remove('zf-locked');
    qa('.page').forEach(function (p) { setInert(p, false); });
    setInert(q('#sidebar'), false);
    setInert(q('.topbar'), false);
  }

  /* ---------- 侧边栏「个人空间 · …」菜单：保留空间设置占位，新增退出登录 ---------- */
  var ZF_ICON_SETTINGS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="3.2"/><path d="M12 3.2v2.2M12 18.6v2.2M3.2 12h2.2M18.6 12h2.2M5.8 5.8l1.6 1.6M16.6 16.6l1.6 1.6M18.2 5.8l-1.6 1.6M7.4 16.6l-1.6 1.6" stroke-width="1.4"/></svg>';
  var ZF_ICON_LOGOUT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4.5h3.5a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H14"/><path d="M9.5 12H3.5"/><path d="m6 9-3 3 3 3"/></svg>';
  function closeProfileMenu() {
    if (!GATE.menu || GATE.menu.hidden) return;
    GATE.menu.hidden = true;
    var more = q('#zfProfileMore'); if (more) more.setAttribute('aria-expanded', 'false');
  }
  function ensureProfileMenu() {
    ensureUiStyle();
    if (GATE.menu) return GATE.menu;
    var prof = q('#sidebar .profile'); if (!prof) return null;
    var more = q('.icon-btn.small', prof); if (!more) return null;
    more.id = 'zfProfileMore';
    more.setAttribute('aria-haspopup', 'true');
    more.setAttribute('aria-expanded', 'false');
    var menu = document.createElement('div');
    menu.id = 'zfProfileMenu';
    menu.className = 'zf-menu';
    menu.hidden = true;
    menu.setAttribute('role', 'menu');
    menu.innerHTML =
      '<button class="zf-menu-item" role="menuitem" id="zfProfileSettings">' + ZF_ICON_SETTINGS + '<span>昵称与头像</span></button>' +
      '<button class="zf-menu-item" role="menuitem" id="zfLogoutBtn">' + ZF_ICON_LOGOUT + '<span>退出登录</span></button>';
    document.body.appendChild(menu);
    window.addEventListener('resize', closeProfileMenu);
    window.addEventListener('scroll', closeProfileMenu, true);
    GATE.menu = menu;
    return menu;
  }
  function toggleProfileMenu() {
    var menu = ensureProfileMenu(); if (!menu) return;
    var more = q('#zfProfileMore');
    if (!menu.hidden) { closeProfileMenu(); return; }
    menu.hidden = false;
    var r = more ? more.getBoundingClientRect() : { top: window.innerHeight - 64, right: window.innerWidth - 16, bottom: window.innerHeight - 34 };
    var w = 208, left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8));
    var h = menu.offsetHeight;
    var top = r.top - h - 8;
    if (top < 8) top = r.bottom + 8;
    /* 按钮贴近可区底部（360 抽屉）时夹回视口内，菜单不允许越界 */
    top = Math.max(8, Math.min(top, window.innerHeight - h - 8));
    menu.style.left = Math.round(left) + 'px';
    menu.style.top = Math.round(top) + 'px';
    if (more) more.setAttribute('aria-expanded', 'true');
  }
  async function doLogout() {
    closeProfileMenu(); closeTopMenu();
    var btn = q('#zfLogoutBtn'), tbtn = q('#zfTopMenuLogout');
    if (btn) btn.disabled = true;
    if (tbtn) tbtn.disabled = true;
    try { await Promise.resolve(API.signOut()); } catch (e) {}
    try { localStorage.removeItem('zf.session.v1'); } catch (e) {}
    schema = 'unknown';
    current.moduleId = null; current.nodeId = null;
    showLock('', { clearPrefill: true });
    toast('已退出登录，本地会话已清除');
    if (btn) btn.disabled = false;
    if (tbtn) tbtn.disabled = false;
  }

  var TPL_CACHE = typeof WeakMap === 'function' ? new WeakMap() : null;
  function tmpl(host) {
    var h = typeof host === 'string' ? q(host) : host;
    if (!h) return null;
    var src = TPL_CACHE ? TPL_CACHE.get(h) : null;
    if (!src) {
      src = h.firstElementChild;
      if (!src) return null;
      if (TPL_CACHE) TPL_CACHE.set(h, src);
    }
    var clone = src.cloneNode(true);
    if (clone.removeAttribute) clone.removeAttribute('data-zf-tpl');
    /* BUG-119 同源：模板里若嵌了带 data-zf-tpl 的子节点，克隆后一并剥离，避免整行被样式藏掉 */
    qa('[data-zf-tpl]', clone).forEach(function (x) { x.removeAttribute('data-zf-tpl'); });
    return clone;
  }
  function set(root, sel, text) { var el = q(sel, root); if (el) el.textContent = text; return el; }
  function clear(host) { var h = typeof host === 'string' ? q(host) : host; if (h) h.innerHTML = ''; return h; }
  function esc(s) { return String(s == null ? '' : s); }
  function pct(a, b) { return b ? Math.round(a * 100 / b) : 0; }
  function when(iso) {
    if (!iso) return '';
    var d = new Date(iso), diff = (Date.now() - d.getTime()) / 60000;
    if (diff < 1) return '刚刚';
    if (diff < 60) return Math.floor(diff) + ' 分钟前';
    if (diff < 1440) return Math.floor(diff / 60) + ' 小时前';
    return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
  }
  function paras(text) { return String(text || '').split(/\n{2,}/).filter(function (x) { return x.trim(); }); }

  /* ---------- 数据装载：全部经视图与只读函数 ---------- */
  async function loadAll() {
    var r = await Promise.all([
      API.modules(), API.nodes(), API.allBlocks(), API.relations(), API.pending(),
      API.materials(), API.events(200), /* 批次三五二（BUG-296）：事件默认窗口 40 → 200 条，状态类事件不再被挤出窗口 */ API.stats(), API.versions(null, ZO_VER_LIMIT), API.batches(), API.links(),
      /* BUG-321（批417）：总览项目卡数据源——v_projects 只读视图读（读纪律不破：读只走
         v_* 视图/只读函数），失败降级空数组、不拖垮主装载（项目卡回落 0，与旧占位同观感） */
      API.projects().catch(function () { return []; })
    ]);
    D.modules = r[0] || []; D.nodes = r[1] || [];
    D.blocks = {};
    (r[2] || []).forEach(function (b) { (D.blocks[b.node_id] = D.blocks[b.node_id] || []).push(b); });
    /* M3-F10：区块按 sort_index 排序，确保渲染顺序与数据一致，移动后重载保持 */
    Object.keys(D.blocks).forEach(function (k) {
      D.blocks[k].sort(function (a, b) { return (a.sort_index || 0) - (b.sort_index || 0); });
    });
    D.relations = r[3] || []; D.pending = r[4] || []; D.materials = r[5] || [];
    D.events = r[6] || []; D.stats = r[7] || {}; D.versions = r[8] || [];
    D.batches = r[9] || []; D.links = r[10] || [];
    D.projects = r[11] || []; /* BUG-321（批417）：总览项目卡数据源（活跃口径见 zoProjectActiveCount） */
    /* BUG-144（PM-36）：存量「标题=编号+空格+正文」的行在显示层剥离前缀（不写库；各处渲染同源生效） */
    D.nodes.forEach(function (n) {
      if (n && n.number && n.title) n.title = zoStripNumPrefix(n.number, n.title);
    });
    D.active = D.nodes.filter(function (n) { return !n.deleted_at; });
    /* BUG-034：archived_at 非空的模块不再进入任何用户可见列表；名称解析仍走 D.modules 全量 */
    D.modulesActive = D.modules.filter(function (m) { return !m.archived_at; });
    if (!current.moduleId) { var firstMod = D.modulesActive[0] || D.modules[0]; if (firstMod) current.moduleId = firstMod.module_id; }
    /* 批次二十六（BUG-081）：拆出节点计数取自第 8 份补丁的 v_material_stats；
       视图不可读（未执行补丁 / 未授权 / 缺列）时只记错误、不拖垮主装载，界面按缺列兜底。 */
    try { await zoMatStatsLoad(); } catch (e) { console.warn('资料计数视图暂不可读（执行 SQL #10 后自动生效）：' + ((e && e.message) ? e.message : e)); }
    /* 批次三十二（BUG-125）：待修复清单单独装载——视图缺授权（SQL #12 未执行）时只记错误，
       不拖垮主装载；界面按 D.repairsErr 如实说明，不拿 0 条冒充「没有失效关联」。 */
    try { D.repairs = await API.relationRepairs(); D.repairsErr = null; }
    catch (e) { D.repairs = []; D.repairsErr = (e && e.message) ? e.message : String(e || '待修复清单读取失败'); }
  }
  function nodeById(id) { return D.nodes.filter(function (n) { return n.id === id; })[0]; }

  /* ---------- BUG-028 / BUG-029：客户端校验标记（不依赖一次性 toast） ---------- */
  function nodeLabel(id) {
    var x = D.nodes.filter(function (n) { return n.id === id; })[0];
    return x ? ((x.number ? x.number + ' ' : '') + x.title) : String(id || '').slice(0, 8);
  }
  /* 同模块内与当前节点同编号的其他活跃节点（编号是导入匹配键，重复必须显性化） */
  function numberConflicts(n) {
    if (!n || !n.number) return [];
    return D.active.filter(function (x) {
      return x.id !== n.id && x.module_id === n.module_id && x.number === n.number;
    });
  }
  /* 依赖方向：上游依赖(from→to) 记作 from 依赖 to；下游延伸(from,to) 记作 to 依赖 from
     命中经过 startId 的环即返回闭合路径（含首尾同点），否则 null */
  function cycleFor(startId) {
    var adj = {};
    D.relations.forEach(function (r) {
      var a = null, b = null;
      if (r.type === '上游依赖') { a = r.from_node; b = r.to_node; }
      else if (r.type === '下游延伸') { a = r.to_node; b = r.from_node; }
      if (!a || !b) return;
      (adj[a] = adj[a] || []).push(b);
    });
    var found = null;
    function dfs(id, path) {
      if (found || path.length > 16) return;
      (adj[id] || []).forEach(function (nx) {
        if (found) return;
        if (nx === startId) { found = path.concat([startId]); return; }
        if (path.indexOf(nx) >= 0) return;
        dfs(nx, path.concat([nx]));
      });
    }
    if (adj[startId]) dfs(startId, [startId]);
    return (found && found.length >= 3) ? found : null;
  }

  /* ---------- 登录门 ---------- */
  /* 登录卡是 index.html 的原文（逐字节冻结），这里只做 DOM 层改写：
     去掉测试式说明与无效按钮，换成系统标签；幂等，重复调用不叠加节点 */
  function polishLockCard() {
    var card = q('#page-lock .lock-card');
    if (!card) return;
    var eb = q('.eyebrow', card); if (eb && eb.parentNode) eb.parentNode.removeChild(eb);
    var h1 = q('h1', card); if (h1) h1.textContent = '知返';
    var desc = qa('p', card).filter(function (n) { return n.id !== 'lockError'; })[0];
    if (desc) {
      desc.textContent = '让你的每一份知识都有来处和归处';
      if (desc.classList) desc.classList.add('zf-lock-sub');
    }
    /* 「会话失效后将自动回到此页」整行 +「账号与访问说明」无效按钮 */
    qa('.source-row', card).forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); });
    qa('button[data-route]', card).forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); });
    var btn = q('#unlockBtn', card);
    if (btn && !q('#zfLockHint', card)) {
      var hint = document.createElement('div');
      hint.id = 'zfLockHint';
      hint.className = 'zf-lock-hint';
      hint.textContent = '没有账号？本系统账号由管理员开通';
      if (btn.parentNode) btn.parentNode.insertBefore(hint, btn.nextSibling); else card.appendChild(hint);
    }
  }
  function lockFields() {
    return {
      email: q('#lockEmailInput'), pwd: q('#lockPasswordInput'),
      btn: q('#unlockBtn'), card: q('#page-lock .lock-card')
    };
  }
  function clearLockPrefill() {
    var f = lockFields();
    if (f.email) f.email.value = '';
    if (f.pwd) f.pwd.value = '';
  }
  function showLock(msg, opts) {
    applyLock();
    polishLockCard();
    authView('login');
    var f = lockFields();
    if (f.btn) { f.btn.disabled = false; }
    if (opts && opts.clearPrefill) clearLockPrefill();
    var note = q('#lockError');
    if (note) { note.textContent = msg || ''; }
  }
  /* 登录失败一律给可操作的人话，绝不把 HTTP 状态码或服务端原文抛给用户 */
  function mapLoginError(e) {
    var st = (e && e.status) || 0;
    var raw = String((e && e.message) || '') + ' ' + String((e && e.body && (e.body.error_code || e.body.code || e.body.error)) || '');
    if (!st || /Failed to fetch|NetworkError|Load failed|Network request failed|network/i.test(raw)) return '网络异常，请稍后重试';
    if (st === 429 || /rate limit/i.test(raw)) return '尝试过于频繁，请稍后重试';
    if (st >= 500) return '服务暂时不可用，请稍后重试';
    return '邮箱或密码错误，请重试';
  }
  async function doLogin() {
    var f = lockFields();
    if (!f.email || !f.pwd) return;
    var email = f.email.value.trim(), pwd = f.pwd.value;
    if (!email) { f.email.focus(); toast('请填写登录邮箱'); return; }
    if (!pwd) { f.pwd.focus(); toast('请填写登录密码'); return; }
    var note = q('#lockError');
    if (note) note.textContent = '';
    setBusy(f.btn, true);
    try {
      await API.signIn(email, pwd);
      f.pwd.value = '';
      await boot();
      toast('已登录，敏感内容仍默认遮罩');
    } catch (e) {
      var m = mapLoginError(e);
      if (note) note.textContent = m;
      toast(m);
    } finally {
      setBusy(f.btn, false);
    }
  }

  /* ---------- 忘记密码 · 邮箱验证码自助重置（全程站内完成，不依赖邮件链接跳转） ---------- */
  var AUTH_UI = null;
  var pendingEmail = '';
  var cooldownUntil = 0;
  var verifiedCode = '';
  function resetRedirect() { return location.origin + location.pathname; }
  function clearHash() {
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  }
  /* 两个按钮共用一份 60 秒倒计时，避免切换视图后按钮卡死 */
  function paintCooldown() {
    var left = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
    var pairs = [[q('#forgotSendBtn'), '发送验证码'], [q('#resetResendBtn'), '重新发送验证码']];
    pairs.forEach(function (p) {
      var b = p[0];
      if (!b) return;
      var l = q('span', b) || b;
      b.disabled = left > 0;
      l.textContent = left > 0 ? ('重发（' + left + ' 秒）') : p[1];
    });
    return left;
  }
  function startCooldown() {
    cooldownUntil = Date.now() + 60000;
    paintCooldown();
    if (window.__zfCd) clearInterval(window.__zfCd);
    window.__zfCd = setInterval(function () {
      if (paintCooldown() <= 0) { clearInterval(window.__zfCd); window.__zfCd = null; }
    }, 1000);
  }
  function buildAuthUI() {
    if (AUTH_UI) return AUTH_UI;
    var page = q('#page-lock');
    if (!page) return null;
    var host = q('.lock-page', page) || page;
    var orig = q('.lock-card', host);
    function card() {
      var el = document.createElement('section');
      el.className = 'panel lock-card';
      el.hidden = true;
      return el;
    }
    var link = null;
    var forgot = card();
    forgot.id = 'forgotCard';
    forgot.innerHTML = [
      '<div class="lock-symbol"><svg><use href="#i-lock"/></svg></div>',
      '<h1>找回访问密码</h1>',
      '<p>填写登录邮箱，我们会发送一封含 8 位验证码的邮件。下一步在页面里输入验证码即可设置新密码，不用点邮件中的链接。</p>',
      '<label class="field"><span>邮箱</span><input id="forgotEmailInput" type="email" autocomplete="email" placeholder="you@example.com"></label>',
      '<button class="btn btn-primary" id="forgotSendBtn"><span>发送验证码</span></button>',
      '<div class="source-row" style="justify-content:center;margin-top:14px"><span>验证码有时效，过期就重新发送；没收到看一眼垃圾邮件箱</span></div>',
      '<p id="forgotHint" style="margin:10px 0 0;color:var(--red,#b42318);font-size:12px;line-height:1.6;min-height:0"></p>',
      '<button class="text-link" id="forgotBackBtn" style="margin-top:18px"><span>返回登录</span></button>'
    ].join('');
    var reset = card();
    reset.id = 'resetCard';
    reset.innerHTML = [
      '<div class="lock-symbol"><svg><use href="#i-lock"/></svg></div>',
      '<h1>重置密码</h1>',
      '<p id="resetEmailLine">验证码已发送到你的登录邮箱。</p>',
      '<label class="field"><span>8 位验证码</span><input id="resetCodeInput" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="邮件里的 8 位数字验证码"></label>',
      '<label class="field"><span>新密码</span><input id="resetPwdInput" type="password" autocomplete="new-password" placeholder="至少 6 位"></label>',
      '<label class="field"><span>确认新密码</span><input id="resetPwdConfirm" type="password" autocomplete="new-password" placeholder="再输入一次"></label>',
      '<button class="btn btn-primary" id="resetSaveBtn"><span>验证并设置新密码</span></button>',
      '<p id="resetError" style="margin:10px 0 0;color:var(--red,#b42318);font-size:12px;line-height:1.6;min-height:0"></p>',
      '<div class="source-row" style="justify-content:center;margin-top:16px;gap:14px"><button class="text-link" id="resetResendBtn"><span>重新发送验证码</span></button><button class="text-link" id="resetBackBtn"><span>返回登录</span></button></div>'
    ].join('');
    host.appendChild(forgot);
    host.appendChild(reset);
    /* 粘贴：先去掉空白与连字符再判断。超 8 位不静默截断，直接提示粘贴内容不对（逐字输入由 maxlength=8 拦住） */
    var codeInput = q('#resetCodeInput', reset);
    if (codeInput && codeInput.addEventListener && !codeInput.__zfPaste) {
      codeInput.__zfPaste = true;
      codeInput.addEventListener('paste', function (ev) {
        var cd = ev.clipboardData || window.clipboardData;
        var raw = cd ? String(cd.getData('text') || '') : '';
        if (!raw) return;
        ev.preventDefault();
        var clean = String(raw).trim().replace(/[^\d]/g, '');
        codeInput.value = clean;
        var errEl = q('#resetError', reset);
        if (!errEl) return;
        if (clean.length > 8) errEl.textContent = '验证码为 8 位数字，请完整粘贴邮件中的验证码';
        else if (clean.length === 0) errEl.textContent = '粘贴内容里没有数字，请粘贴邮件中的 8 位验证码';
        else errEl.textContent = '';
      });
    }
    if (orig) {
      link = document.createElement('button');
      link.className = 'text-link';
      link.id = 'forgotLink';
      link.style.marginTop = '8px';
      link.innerHTML = '<span>忘记密码？用邮箱验证码重置</span>';
      /* 作为登录卡片的下一个兄弟节点（页面 grid 居中），不向原卡片内部插入任何节点 */
      if (orig.parentNode) orig.parentNode.insertBefore(link, orig.nextSibling);
      else host.appendChild(link);
    }
    AUTH_UI = { host: host, orig: orig, forgot: forgot, reset: reset, link: link };
    return AUTH_UI;
  }
  function authView(which, msg) {
    var U = buildAuthUI();
    if (!U) return;
    if (U.orig) U.orig.hidden = which !== 'login';
    if (U.link) U.link.hidden = which !== 'login';
    if (U.forgot) U.forgot.hidden = which !== 'forgot';
    if (U.reset) U.reset.hidden = which !== 'reset';
    var fh = q('#forgotHint'); if (fh) fh.textContent = (which === 'forgot') ? (msg || '') : '';
    var re = q('#resetError'); if (re) re.textContent = (which === 'reset') ? (msg || '') : '';
    if (which === 'forgot' || which === 'reset') paintCooldown();
    nav('lock');
    var focus = which === 'forgot' ? q('#forgotEmailInput')
      : which === 'reset' ? q('#resetCodeInput') : q('#lockEmailInput');
    if (focus) setTimeout(function () { try { focus.focus(); } catch (e) {} }, 40);
  }
  function mapAuthError(e, phase) {
    var st = (e && e.status) || 0;
    var raw = String((e && e.message) || '');
    var code = String((e && e.body && (e.body.error_code || e.body.code)) || '');
    if (st === 429 || /rate limit|over_email_send_rate_limit/i.test(raw + ' ' + code)) {
      return '发送过于频繁，请稍后再试（内置通道每小时最多 2 封，配好自有 SMTP 后解除）';
    }
    if (/Failed to fetch|NetworkError|Load failed|network/i.test(raw)) return '网络异常，请检查网络后重试';
    if (phase === 'send') {
      if (st === 422 || /invalid email|Unable to validate email/i.test(raw)) return '邮箱格式不正确，请检查后重试';
      return '发送失败：' + (raw || '请稍后重试');
    }
    if (phase === 'verify') {
      if (st === 401 || st === 403 || /otp_expired|token has expired|invalid|expired/i.test(raw + ' ' + code)) {
        return '验证码不正确或已过期。请检查是否输入了邮件中最新的验证码；仍然不行就点「重新发送验证码」再取一次';
      }
      if (st === 422 || /format/i.test(raw)) return '验证码格式不对，应为 8 位数字';
      return '验证失败：' + (raw || '请稍后重试') + '（请检查是否输入了邮件中最新的验证码）';
    }
    /* 改密阶段：服务端 422 至少有两种含义，不能一律当「位数不足」 */
    if (/different from the old password/i.test(raw + ' ' + code)) return '新密码不能与原密码相同，请换一个';
    if (st === 422 && /at least|6 character|too short|weak|password/i.test(raw + ' ' + code)) return '新密码至少 6 位，请修改后重试';
    if (st === 422) return '新密码不符合要求，请换一个更稳妥的密码';
    if (st === 401 || st === 403 || /invalid|expired|token/i.test(raw)) return '重置会话已失效，请重新发送验证码';
    return '重置失败，请稍后重试';
  }
  async function doForgotSend() {
    var emailEl = q('#forgotEmailInput'), btn = q('#forgotSendBtn'), hint = q('#forgotHint');
    if (!emailEl || !btn) return;
    var email = String(emailEl.value || '').trim().toLowerCase() || pendingEmail;
    if (!email) { toast('请填写登录邮箱'); emailEl.focus(); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('邮箱格式不正确'); emailEl.focus(); return; }
    if (hint) hint.textContent = '';
    setBusy(btn, true);
    try {
      await API.resetPassword(email, resetRedirect());
      pendingEmail = email;
      verifiedCode = '';
      setBusy(btn, false);
      startCooldown();
      var line = q('#resetEmailLine');
      if (line) line.textContent = '验证码已发送到 ' + email + '，请查收（含垃圾邮件箱）。过期请点下方「重新发送验证码」。';
      var codeEl = q('#resetCodeInput'); if (codeEl) codeEl.value = '';
      authView('reset');
      toast('验证码已发送，请查看邮箱');
    } catch (e) {
      setBusy(btn, false);
      var m = mapAuthError(e, 'send');
      if (hint) hint.textContent = m;
      toast(m);
      paintCooldown();
    }
  }
  async function doResetSave() {
    var codeEl = q('#resetCodeInput');
    var p1 = q('#resetPwdInput'), p2 = q('#resetPwdConfirm'), btn = q('#resetSaveBtn'), err = q('#resetError');
    if (!p1 || !p2 || !codeEl) return;
    var code = String(codeEl.value || '').trim().replace(/[^\d]/g, '');
    var v1 = p1.value, v2 = p2.value;
    if (!pendingEmail) { authView('forgot', '请先填写登录邮箱并发送验证码。'); return; }
    /* 校验顺序：先确认两次输入一致，再谈位数，否则「两次不一致」会被误报成「位数不足」 */
    if (!v1 && !v2) { if (err) err.textContent = '请填写新密码'; p1.focus(); return; }
    if (!v1 || !v2) { if (err) err.textContent = '请把新密码和确认密码都填完整'; (v1 ? p2 : p1).focus(); return; }
    if (v1 !== v2) { if (err) err.textContent = '两次输入的密码不一致，请检查后重试'; p2.focus(); return; }
    if (v1.length < 6) { if (err) err.textContent = '新密码至少 6 位'; p1.focus(); return; }
    if (!/^\d{8}$/.test(code)) {
      if (err) err.textContent = code.length > 8
        ? '验证码为 8 位数字，请完整粘贴邮件中的验证码'
        : '验证码应为 8 位数字，请检查是否输入完整';
      codeEl.focus(); return;
    }
    if (codeEl.value !== code) { codeEl.value = code; }
    if (err) err.textContent = '';
    setBusy(btn, true);
    /* 先判「新密码是否就是原密码」：试登一次，能进说明相同 → 拦下，不发信、不消耗验证码、不调 updateUser */
    var same = false;
    try { same = await API.probePassword(pendingEmail, v1); } catch (e0) { same = false; }
    if (same) {
      setBusy(btn, false);
      if (err) err.textContent = '新密码不能与原密码相同，请换一个';
      toast('新密码不能与原密码相同，请换一个');
      p1.focus();
      return;
    }
    try {
      /* 验证码是一次性的：只有首次或验证码变更时才换会话；改密失败重试直接复用会话 */
      if (verifiedCode !== code || !(API.session && API.session())) {
        await API.verifyRecoveryCode(pendingEmail, code);
        verifiedCode = code;
      }
    } catch (e1) {
      verifiedCode = '';
      var m1 = mapAuthError(e1, 'verify');
      if (err) err.textContent = m1;
      toast(m1);
      setBusy(btn, false);
      return;
    }
    try {
      await API.updatePassword(v1);
      /* 重置成功：立刻结束会话，回登录卡，必须用新密码重新登录（不自动进系统） */
      var mail = pendingEmail;
      p1.value = ''; p2.value = ''; codeEl.value = '';
      pendingEmail = '';
      verifiedCode = '';
      clearHash();
      try { await Promise.resolve(API.signOut()); } catch (eS) {}
      try { localStorage.removeItem('zf.session.v1'); } catch (eL) {}
      schema = 'unknown'; current.moduleId = null; current.nodeId = null;
      var lf = lockFields();
      if (lf.email && mail) lf.email.value = mail;
      if (lf.pwd) lf.pwd.value = '';
      showLock('密码已重置，请使用新密码登录。');
      toast('密码已重置，请用新密码重新登录');
    } catch (e3) {
      var m3 = mapAuthError(e3, 'reset');
      if (err) err.textContent = m3;
      toast(m3);
    } finally {
      setBusy(btn, false);
    }
  }

  /* ---------- 个人空间：昵称与头像（只作用于当前登录用户） ---------- */
  var ZF_PROFILE = { loaded: false, uid: '', email: '', nickname: '', avatar: '' };
  var ZF_DRAFT = null;

  function profileName() {
    if (ZF_PROFILE.nickname) return ZF_PROFILE.nickname;
    var m = String(ZF_PROFILE.email || '').split('@')[0];
    return m || '个人空间';
  }
  function profileInitial() {
    var n = profileName().trim();
    return n ? n.charAt(0).toUpperCase() : '我';
  }
  function fillAvatarBox(box, url) {
    if (!box) return;
    box.innerHTML = '';
    if (url) {
      var img = document.createElement('img');
      img.src = url; img.alt = profileName() + '的头像';
      img.onerror = function () { box.innerHTML = ''; box.textContent = profileInitial(); };
      box.appendChild(img);
    } else {
      box.textContent = profileInitial();
    }
  }
  function paintProfile() {
    if (!ZF_PROFILE.loaded) return;
    var prof = q('#sidebar .profile');
    if (prof) {
      fillAvatarBox(q('.avatar', prof), ZF_PROFILE.avatar);
      var nm = q('.profile-copy strong', prof); if (nm) nm.textContent = profileName();
      var sm = q('.profile-copy small', prof); if (sm) sm.textContent = ZF_PROFILE.email || '已登录';
    }
    var acts = q('.topbar-actions');
    if (acts) {
      var chip = q('#zfTopProfile', acts);
      if (!chip) {
        chip = document.createElement('button');
        chip.id = 'zfTopProfile';
        chip.type = 'button';
        chip.className = 'zf-top-profile';
        chip.setAttribute('aria-label', '昵称与头像');
        chip.setAttribute('aria-haspopup', 'true');
        chip.setAttribute('aria-expanded', 'false');
        chip.innerHTML = '<span class="zf-avatar"></span><span class="zf-name"></span>';
        acts.insertBefore(chip, acts.firstChild);
      }
      fillAvatarBox(q('.zf-avatar', chip), ZF_PROFILE.avatar);
      var zn = q('.zf-name', chip); if (zn) zn.textContent = profileName();
      chip.title = profileName() + (ZF_PROFILE.email ? ' · ' + ZF_PROFILE.email : '');
    }
  }
  /* 资料读取失败不阻断主流程：顶栏退回邮箱前缀 + 首字母占位 */
  async function loadProfile() {
    var sess = (API.session && API.session()) || null;
    if (!sess || !sess.access_token) return;
    try {
      var u = await API.getUser();
      if (!u) return;
      var md = u.user_metadata || {};
      ZF_PROFILE.uid = String(u.id || '');
      ZF_PROFILE.email = String(u.email || sess.email || '');
      ZF_PROFILE.nickname = String(md.nickname == null ? '' : md.nickname);
      ZF_PROFILE.avatar = String(md.avatar_url == null ? '' : md.avatar_url);
      ZF_PROFILE.loaded = true;
      paintProfile();
    } catch (e) {
      ZF_PROFILE.email = String(sess.email || '');
      ZF_PROFILE.loaded = true;
      paintProfile();
    }
  }
  function profileMsg(txt) { var el = q('#zfProfileMsg'); if (el) el.textContent = txt || ''; }
  function paintDraftAvatar() {
    var box = q('#zfAvatarPreview');
    if (!box || !ZF_DRAFT) return;
    fillAvatarBox(box, ZF_DRAFT.changed ? ZF_DRAFT.avatar : ZF_PROFILE.avatar);
  }
  function setProfileDraftAvatar(v) {
    if (!ZF_DRAFT) return;
    ZF_DRAFT.avatar = v; ZF_DRAFT.changed = true;
    profileMsg('');
    paintDraftAvatar();
  }
  /* 96×96 居中裁切 + JPEG 压缩：既是上传用的文件，也是存储桶不可用时的降级内容 */
  function compressAvatar(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var size = 96, cv = document.createElement('canvas');
          cv.width = size; cv.height = size;
          var ctx = cv.getContext('2d');
          var w = img.width || size, h = img.height || size;
          var sd = Math.min(w, h);
          ctx.drawImage(img, (w - sd) / 2, (h - sd) / 2, sd, sd, 0, 0, size, size);
          resolve(cv.toDataURL('image/jpeg', 0.82));
        } catch (e) { reject(e); }
        finally { URL.revokeObjectURL(url); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('image load failed')); };
      img.src = url;
    });
  }
  function dataUrlToBlob(dataUrl) {
    var parts = String(dataUrl).split(',');
    var mime = (parts[0].match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
    var bin = atob(parts[1] || '');
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }
  function ensureProfileModal() {
    var modal = q('#zfProfileModal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.id = 'zfProfileModal';
    modal.hidden = true;
    modal.innerHTML = [
      '<section class="modal" role="dialog" aria-modal="true" aria-labelledby="zfProfileTitle">',
      '<div class="modal-head"><h2 id="zfProfileTitle">昵称与头像</h2><button class="icon-btn small" id="zfProfileClose" aria-label="关闭"><span aria-hidden="true">×</span></button></div>',
      '<div class="modal-body">',
      '<div class="zf-avatar-row"><span class="zf-avatar-preview" id="zfAvatarPreview"></span>',
      '<div><button class="btn" id="zfAvatarPick"><span>选择图片</span></button>',
      '<button class="text-link" id="zfAvatarClear" style="margin-left:10px"><span>清除头像</span></button>',
      '<input id="zfAvatarFile" type="file" accept="image/*" hidden>',
      '<p class="zf-profile-tip">本地选图后自动裁成 96×96 圆形头像，只对当前账号生效。</p></div></div>',
      '<label class="field"><span>昵称</span><input id="zfNicknameInput" type="text" maxlength="20" autocomplete="nickname" placeholder="留空则显示邮箱前缀"></label>',
      '<p class="zf-profile-msg" id="zfProfileMsg"></p>',
      '</div>',
      '<div class="modal-foot"><button class="btn" id="zfProfileCancel"><span>取消</span></button><button class="btn btn-primary" id="zfProfileSave"><span>保存</span></button></div>',
      '</section>'
    ].join('');
    document.body.appendChild(modal);
    modal.addEventListener('click', function (e) { if (e.target === modal) closeProfileModal(); });
    var file = q('#zfAvatarFile', modal);
    if (file) file.addEventListener('change', function () {
      var f = file.files && file.files[0];
      if (!f) return;
      if (!/^image\//.test(f.type || '')) { profileMsg('请选择图片文件（JPG / PNG）'); file.value = ''; return; }
      compressAvatar(f).then(function (data) {
        file.value = '';
        setProfileDraftAvatar(data);
      }).catch(function () { file.value = ''; profileMsg('图片读不出来，换一张试试'); });
    });
    return modal;
  }
  function openProfileModal() {
    if (GATE.on) return;
    ensureProfileModal();
    ZF_DRAFT = { nickname: ZF_PROFILE.nickname || '', avatar: ZF_PROFILE.avatar || '', changed: false };
    var ni = q('#zfNicknameInput'); if (ni) ni.value = ZF_DRAFT.nickname;
    profileMsg('');
    paintDraftAvatar();
    var u = ui(); if (u.openModal) u.openModal('zfProfileModal');
    else { var m = q('#zfProfileModal'); if (m) m.hidden = false; }
  }
  function closeProfileModal() {
    var m = q('#zfProfileModal');
    if (m) m.hidden = true;
    ZF_DRAFT = null;
  }
  async function saveProfile() {
    if (!ZF_DRAFT) return;
    var btn = q('#zfProfileSave'), ni = q('#zfNicknameInput');
    var nick = String((ni && ni.value) || '').trim();
    if (nick.length > 20) { profileMsg('昵称最多 20 个字符'); if (ni) ni.focus(); return; }
    setBusy(btn, true);
    profileMsg('');
    var prevAvatar = ZF_PROFILE.avatar;
    var nextAvatar = ZF_PROFILE.avatar;
    var fellBack = '';
    if (ZF_DRAFT.changed) {
      if (!ZF_DRAFT.avatar) nextAvatar = '';
      else {
        try {
          nextAvatar = await API.uploadAvatar(dataUrlToBlob(ZF_DRAFT.avatar), ZF_PROFILE.uid, 'jpg');
        } catch (eUp) {
          /* 桶未建 / 无写权限 / 网络异常：把 96×96 小图随元数据保存，功能不断 */
          nextAvatar = ZF_DRAFT.avatar;
          fellBack = (eUp && eUp.code === 'NoAvatarBucket') ? 'bucket-missing' : 'storage-failed';
        }
      }
    }
    try {
      var u = await API.updateProfile({ nickname: nick, avatar_url: nextAvatar });
      var md = (u && u.user_metadata) || {};
      ZF_PROFILE.nickname = String(md.nickname == null ? nick : md.nickname);
      ZF_PROFILE.avatar = String(md.avatar_url == null ? nextAvatar : md.avatar_url);
      ZF_PROFILE.loaded = true;
      paintProfile();
      /* 清空头像：把存储对象一并删除；换新图时顺手清掉历史时间戳命名的旧对象 */
      var dropUrl = '';
      if (ZF_DRAFT.changed && prevAvatar && prevAvatar !== nextAvatar) {
        if (!nextAvatar) dropUrl = prevAvatar;
        else if (!fellBack && /\/object\/public\/avatars\//.test(prevAvatar)
          && prevAvatar.split('?')[0] !== nextAvatar.split('?')[0]) dropUrl = prevAvatar;
      }
      if (dropUrl) API.deleteAvatar(dropUrl).catch(function () {});
      closeProfileModal();
      toast(fellBack === 'bucket-missing'
        ? '昵称与头像已保存（头像暂存账号资料，存储桶开通后自动转为文件）'
        : '昵称与头像已保存');
    } catch (e) {
      profileMsg('保存失败：' + ((e && e.status) ? '服务暂时不可用，请稍后重试' : '网络异常，请稍后重试'));
    } finally {
      setBusy(btn, false);
    }
  }

  /* BUG-141（PM-24）：总览模块卡片统计行补分子/分母——「已整理 X/Y · Z%」，不再只有百分比 */
  function zoDoneRatio(done, total) {
    done = Number(done) || 0; total = Number(total) || 0;
    return '已整理 ' + done + '/' + total + ' · ' + pct(done, total) + '%';
  }

  /* ---------- 批403（BUG-316）：新建模块「刚刚创建」高亮 ----------
     只做装饰：renderDashboard 渲染后对 glow 命中的模块卡挂类+徽标，点卡/15s 后熄灭；
     不影响计数、导航与任何数据口径。样式与模块卡体系同源（--green/--green-soft/--shadow-sm）。 */
  var zoJustCreatedGlow = '';
  var zoJustCreatedTimer = 0;
  function zoJustCreatedStyleEnsure() {
    if (q('#zfJustCreatedStyle')) return;
    var st = document.createElement('style');
    st.id = 'zfJustCreatedStyle';
    st.textContent = [
      '.module-card.zf-just-created{border-color:var(--green,#245b4b);box-shadow:0 0 0 3px var(--green-soft,#e8f0eb),var(--shadow-sm)}',
      '.zf-just-badge{display:inline-block;margin-left:8px;padding:1px 8px;border-radius:9px;background:var(--green-soft,#e8f0eb);color:var(--green,#245b4b);font-size:11px;font-weight:600;line-height:1.6;white-space:nowrap;vertical-align:middle}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);
  }
  function zoJustCreatedCard() {
    return qa('#page-dashboard .module-grid .module-card').filter(function (el) {
      return zoJustCreatedGlow && String(el.dataset.moduleId || '') === String(zoJustCreatedGlow);
    })[0] || null;
  }
  function zoJustCreatedDecorate() {
    var el = zoJustCreatedCard();
    if (!el) return;
    zoJustCreatedStyleEnsure();
    el.classList.add('zf-just-created');
    if (!q('.zf-just-badge', el)) {
      var b = document.createElement('span');
      b.className = 'zf-just-badge';
      b.textContent = '刚刚创建';
      var host = q('.module-name', el) || el;
      host.appendChild(b);
    }
    try { el.scrollIntoView({ block: 'nearest', behavior: 'instant' }); } catch (e) {}
  }
  function zoJustCreatedClear() {
    zoJustCreatedGlow = '';
    qa('.module-card.zf-just-created').forEach(function (el) { el.classList.remove('zf-just-created'); });
    qa('.zf-just-badge').forEach(function (b) { if (b.parentNode) b.parentNode.removeChild(b); });
  }
  function zoMarkJustCreatedModule(id) {
    if (!id) return;
    zoJustCreatedGlow = String(id);
    zoJustCreatedDecorate();
    if (zoJustCreatedTimer) clearTimeout(zoJustCreatedTimer);
    zoJustCreatedTimer = setTimeout(zoJustCreatedClear, 15000);
  }

  /* ---------- 首页 ---------- */
  /* BUG-321（批417）：总览第三张卡「项目与实战案例」读真实项目计数——口径与项目页
     「活跃 N」一致（!deleted_at && !archived_at，见 mod-project.js），数据源为 loadAll
     新增的 v_projects 只读视图读（D.projects）。TR-758（2026-12-09）时代写死 '0' 是
     「彼时无项目数据」的正确期望，项目数据接入后该占位已过期。 */
  function zoProjectActiveCount() {
    var rows = D.projects || [];
    return rows.filter(function (p) { return !p.deleted_at && !p.archived_at; }).length;
  }
  function renderDashboard() {
    var st = D.stats || {};
    var cards = qa('#page-dashboard .stats-grid .stat-card');
    var vals = [String(st.nodes || D.active.length), String((st.statusCounts && st.statusCounts['已整理']) || 0), String(zoProjectActiveCount()), String(st.pendingItems || D.pending.length)];
    cards.forEach(function (c, i) { var s = q('strong', c); if (s && vals[i] != null) s.textContent = vals[i]; });
    var hp = q('#heroDonePct');
    if (hp) hp.textContent = '整理至 ' + pct((st.statusCounts && st.statusCounts['已整理']) || 0, st.nodes || D.active.length) + '%';
    var sc = q('#page-dashboard .coverage-strip');
    if (sc) {
      var m = st.mastery || {};
      var b = qa('strong', sc);
      zoCov(sc, st);
    }
    var grid = q('#page-dashboard .module-grid');
    if (grid) {
      /* BUG-113：模板卡片首次渲染时缓存；清空后不再依赖「grid 里还留着示例卡」这一偶然条件 */
      if (!zoModCardTpl) zoModCardTpl = tmpl(grid);
      var card = zoModCardTpl;
      grid.innerHTML = '';
      if (!D.modulesActive.length) grid.appendChild(zoModuleEmpty());
      else if (card) D.modulesActive.forEach(function (mod) {
        var el = card.cloneNode(true);
        set(el, '.module-name h3', mod.name);
        var small = q('.module-name small', el);
        if (small) small.textContent = mod.node_count + ' 个节点 · ' + zoDoneRatio(mod.done_count, mod.node_count);
        set(el, '.module-desc', mod.intro || '尚未填写模块说明。');
        /* BUG-023：卡片补渲染备注与最近更新；空值显式写「未填写」「无记录」，不留白也不编造 */
        var cmeta = q('.zf-card-meta', el);
        if (!cmeta) { cmeta = document.createElement('div'); cmeta.className = 'zf-card-meta'; el.appendChild(cmeta); }
        cmeta.innerHTML = '';
        [['备注', (mod.note || '').trim() || '未填写'], ['最近更新', mod.last_updated ? when(mod.last_updated) : '无记录']].forEach(function (kv) {
          var s = document.createElement('span');
          var b = document.createElement('b');
          s.textContent = kv[0] + '：';
          b.textContent = kv[1];
          s.appendChild(b);
          cmeta.appendChild(s);
        });
        var bar = q('.module-foot .progress span', el); if (bar) bar.style.width = pct(mod.done_count, mod.node_count) + '%';
        set(el, '.module-foot small', zoDoneRatio(mod.done_count, mod.node_count));
        el.dataset.route = 'module'; el.dataset.moduleId = mod.module_id;
        el.addEventListener('click', function () {
          current.moduleId = mod.module_id;
          /* 批次三三六（BUG-277）：切模块必须同步复位正文节点——旧实现只赋 moduleId，
             current.nodeId 仍指旧模块节点，renderTree 渲染新模块（无 active）而 renderKnowledge
             仍渲染旧节点正文，用户会在错误节点上编辑/判定状态。空模块（0 节点）清空走空态。 */
          zoResetNodeToModule();
          renderModule(); renderKnowledge(); nav('module');
        });
        grid.appendChild(el);
      });
      /* 批403（BUG-316）：glow 未熄灭期间重渲模块卡，高亮/徽标跟着重建（renderDashboard 会整刷 grid） */
      if (zoJustCreatedGlow) { try { zoJustCreatedDecorate(); } catch (e) { console.error(e); } }
    }
    /* BUG-035：最近动态不展示 delete 审计；「事件」页仍保留原始审计记录 */
    var feed = (D.events || []).filter(function (ev) { return ev.action !== 'delete'; });
    var act = q('#page-dashboard .activity-list');
    if (act) {
      var aTpl = act.firstElementChild;
      act.innerHTML = '';
      if (!feed.length) {
        var an = document.createElement('div');
        an.className = 'position-note';
        an.innerHTML = '<span><strong>暂无足迹</strong> 写入、确认与揭示都会记入事件表，这里按时间倒序显示。</span>';
        act.appendChild(an);
      }
      feed.slice(0, 5).forEach(function (ev) {
        var el = aTpl ? aTpl.cloneNode(true) : document.createElement('div');
        if (!aTpl) el.className = 'activity-item';
        var copy = q('.activity-copy', el) || el;
        set(copy, 'span', evLabel(ev));
        set(copy, 'small', when(ev.created_at) + ' · ' + (ev.object_type || '事件'));
        act.appendChild(el);
      });
    }
    var head = q('#page-dashboard .module-panel .section-title small');
    if (head) head.textContent = D.modulesActive.length + ' 个模块' +
      ((D.modules.length - D.modulesActive.length) > 0 ? (' · 已归档 ' + (D.modules.length - D.modulesActive.length) + ' 个未显示') : '');

    var pl = q('#page-dashboard .pending-list');
    var pi = tmpl(pl);
    if (pl && pi) {
      pl.innerHTML = '';
      D.pending.slice(0, 3).forEach(function (p, i) {
        var el = pi.cloneNode(true);
        set(el, '.pending-num', String(i + 1));
        var copy = q('.pending-copy', el);
        if (copy) {
          copy.innerHTML = '<strong></strong><small></small>';
          set(copy, 'strong', p.text);
          set(copy, 'small', (p.nodeTitle || '收件箱') + ' · ' + when(p.createdAt));
        }
        el.dataset.route = 'pending'; pl.appendChild(el);
      });
      var badge = q('#page-dashboard .panel-pad .section-title .badge');
      if (badge) badge.textContent = (D.stats && D.stats.pendingItems || D.pending.length) + ' 条';
    }
    /* 原第二个 activity-list 渲染块与上方重复指向同一元素（会把 5 条覆盖成 4 条），已删除 */
    var bm = q('#page-dashboard .hero-side');
    /* 批次十九：与模块页统一口径——只认书签节点（bookmark_note 非空），不再取「最近更新节点」 */
    var top = zfBookmarkNode();
    if (bm) {
      var bmp = q('.bookmark-path', bm);
      var bmb = q('[data-route="knowledge"]', bm);
      if (top) {
        set(bm, '.bookmark-path span', top.path || (top.module_name + ' / ' + (top.number || '')));
        set(bm, 'h3', top.title);
        set(bm, '.hero-memo', top.bookmark_note || ('已标记当前位置：' + top.title));
        zfBookmarkBindOpen(bmp, top.id);
        if (bmp) bmp.title = '点击打开这个书签节点';
        zfBookmarkBindOpen(bmb, top.id);
      } else {
        set(bm, '.bookmark-path span', '—');
        set(bm, 'h3', '暂无书签节点');
        set(bm, '.hero-memo', '还没有标记当前位置；在节点页点「标记当前位置」，这里就会显示你要继续整理的那一条。');
        zfBookmarkBindOpen(bmp, null);
        if (bmp) bmp.title = '';
        zfBookmarkBindOpen(bmb, null);
      }
    }
  }
  /* BUG-156（ARCH-24）：状态流水只保留状态事件——判定与 evLabel 的状态分支同源，
     detail 键名兼容 from/to 与 old/new 两套写法（SQL #15 尚未冻结键名） */
  function zoEvDetail(ev) {
    var d = (ev && ev.detail) || {};
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    return d || {};
  }
  function zoIsStatusEvent(ev) {
    if (!ev) return false;
    var d = zoEvDetail(ev);
    return ev.action === 'status'
      || !!(d.status || d.to || d.newStatus || d.toStatus || d.new_status || d.to_status || d.statusTo
        || d.from || d.oldStatus || d.fromStatus || d.old_status || d.from_status || d.statusFrom);
  }
  function evLabel(ev) {
    var d = zoEvDetail(ev);
    /* M5-F10（QA #424-3）：状态流水展示「旧→新 · 节点名」。
       SQL #15 的 detail_json 键名尚未冻结，这里兼容 from/to 与 old/new 两套写法，
       缺哪半边就退回单值，不编造旧状态。 */
    var to = d.to || d.newStatus || d.toStatus || d.new_status || d.to_status || d.statusTo || '';
    var from = d.from || d.oldStatus || d.fromStatus || d.old_status || d.from_status || d.statusFrom || '';
    if (ev.action === 'status' || d.status || from || to) {
      if (!to && ev.action === 'status') to = d.status || '';
      var name = d.nodeTitle || d.node_title || d.title || '';
      if (!name && ev.object_id) {
        var nb = (D.nodes || []).filter(function (n) { return n.id === ev.object_id; })[0];
        name = (nb && nb.title) || '';
      }
      var head = (from && to) ? (from + '→' + to) : (to ? ('状态更新：' + to) : (from ? ('状态：' + from) : '状态更新'));
      return head + (name ? (' · ' + name) : '');
    }
    if (ev.action === 'reveal') return '敏感区块揭示留痕';
    if (ev.action === 'import') return '导入写入批次';
    return (ev.action || '事件') + ' · ' + (ev.object_type || '');
  }


  /* ---------- 模块首页 ---------- */
  function moduleNodes(moduleId) {
    return D.active.filter(function (n) { return n.module_id === moduleId; });
  }
  function depthOf(n, list) {
    var d = 0, cur = n, guard = 0;
    while (cur && cur.parent_id && guard++ < 8) {
      cur = list.filter(function (x) { return x.id === cur.parent_id; })[0];
      if (cur) d++;
    }
    return d;
  }
  /* BUG-090（M3-F02）：位置说明与目的 = 节点级单值，落成该节点唯一的 type='位置说明' 区块。
     nodes.path 只承载结构路径（面包屑，后端按祖先链派生，对齐 M3-F01「路径层级与目录树一致」），
     前端不再把用户文本写进 path；历史数据（旧解析建成「自定义 · 位置说明」）照样读得到，无需迁移。 */
  function posNoteOf(n) {
    var list = (n && D.blocks[n.id]) || [];
    var hit = list.filter(function (b) { return b.type === '位置说明'; })[0];
    if (hit && (hit.content || '').trim()) return hit.content.trim();
    var legacy = list.filter(function (b) { return b.type === '自定义' && /^位置说明/.test(b.title || ''); })[0];
    if (legacy && (legacy.content || '').trim()) return legacy.content.trim();
    return '';
  }
  /* 祖先链（不含自身）：面包屑与「目录树一致」的权威来源，避免把 path 里的历史用户文本当路径显示 */
  function pathChainOf(n, list) {
    /* 不设人为深度上限（库表没有层级约束），只用访问集合防 parent_id 成环 */
    var chain = [], cur = n, seen = {};
    if (cur && cur.id) seen[cur.id] = true;
    while (cur && cur.parent_id) {
      cur = (list || []).filter(function (x) { return x.id === cur.parent_id; })[0];
      if (!cur || seen[cur.id]) break;
      seen[cur.id] = true;
      chain.unshift(cur.title);
    }
    return chain;
  }
  /* ---------- 批次二十八（BUG-106）：模块页状态 / 掌握筛选 ----------
     问题：M5-F03 要求「状态筛选联动」，模块页五行分布是纯展示，点不动；全局只有搜索页一颗
     「只看待确认」。修法：五行分布 + 掌握三档都可点，筛选只影响目录清单（分布数仍是模块全量，
     两者口径同源：清单条数 === 该档计数）。 */
  var zoModFilter = null;          /* {kind:'status'|'mastery', value:string} */
  var zoModFilterModule = null;
  function zoModFilterMatch(n) {
    if (!zoModFilter) return true;
    if (zoModFilter.kind === 'status') return (n.status || '未整理') === zoModFilter.value;
    return (n.mastery || '未学') === zoModFilter.value;
  }
  function zoModFilterLabel() {
    return zoModFilter ? (zoModFilter.kind === 'status' ? '状态' : '掌握') + '：' + zoModFilter.value : '';
  }
  function zoModFilterBar(page, allNodes) {
    var host = q('#zfModFilterBar', page);
    var list = q('.directory-list', page);
    if (!list || !list.parentNode) return;
    if (!host) {
      host = document.createElement('div');
      host.id = 'zfModFilterBar';
      host.className = 'zf-mod-filter-bar';
      list.parentNode.insertBefore(host, list);
    }
    if (!zoModFilter) { host.hidden = true; host.innerHTML = ''; return; }
    var shown = allNodes.filter(zoModFilterMatch).length;
    host.hidden = false;
    host.innerHTML = '';
    var txt = document.createElement('span');
    txt.textContent = '只看' + zoModFilterLabel() + ' · 命中 ' + shown + ' / ' + allNodes.length + ' 个节点';
    host.appendChild(txt);
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'zfModFilterClear';
    btn.className = 'btn btn-sm';
    btn.innerHTML = '<span>显示全部</span>';
    host.appendChild(btn);
  }
  function zoModFilterSet(kind, value) {
    var same = zoModFilter && zoModFilter.kind === kind && zoModFilter.value === value;
    zoModFilter = same ? null : { kind: kind, value: value };
    renderModule();
  }
  function zoModFilterStyle() {
    if (q('#zfModFilterStyle')) return;
    var st = document.createElement('style');
    st.id = 'zfModFilterStyle';
    st.textContent = '#page-module .distribution-row[role="button"]{cursor:pointer}'
      + '#page-module .distribution-row[role="button"]:hover{background:var(--surface-2,#f6f8f6)}'
      + '#page-module .distribution-row.zf-dist-active{background:var(--surface-2,#f6f8f6);box-shadow:inset 3px 0 0 var(--green,#3f7a5a)}'
      + '#zfModFilterBar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:8px 0 6px;padding:7px 10px;border:1px dashed var(--line,#d7ddd8);border-radius:8px;font-size:12px;color:var(--text-2,#2f3833)}'
      + '#zfModFilterBar[hidden]{display:none}'
      + '#zfModFilterBar button{margin-left:auto}'
      + '#zfModMasteryChips{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:8px;font-size:12px;color:var(--muted,#6b7770)}'
      + '#zfModMasteryChips .chip{cursor:pointer}'
      + '#zfModMasteryChips .chip.zf-dist-active{border-color:var(--green,#3f7a5a);color:var(--green,#3f7a5a);background:var(--surface-2,#f6f8f6)}';
    document.head.appendChild(st);
  }
  /* ---------- 批次二十八（BUG-106）结束 ---------- */

  function renderModule() {
    /* 批次三：只认活跃模块。全部归档时给诚实空态，不再把归档模块当活跃展示 */
    var mod = D.modulesActive.filter(function (m) { return m.module_id === current.moduleId; })[0] || D.modulesActive[0] || null;
    if (!mod) { renderModuleEmptyState(); return; }
    current.moduleId = mod.module_id;
    /* 批次三：模块治理条（编辑 / 归档 / 上移 / 下移 / 删除 + 备注与最近更新） */
    refreshModAdmin(mod);
    var page = q('#page-module');
    set(page, '.page-heading-copy h1', mod.name);
    set(page, '.page-heading-copy p', mod.intro || '尚未填写模块说明。');
    /* 批403（BUG-316）：模块视图补清晰「返回模块列表」入口——照 project-detail 页返回钮先例，
       text-link 插 .page-heading-copy 首位（eyebrow 之前），走外壳 [data-route] 全局分发直达知识总览；
       幂等判据 #zfBackToModules 在场即跳过（renderAll 每次重渲都会走这里）。 */
    var zoBkHost = q('.page-heading-copy', page);
    if (zoBkHost && !q('#zfBackToModules', zoBkHost)) {
      var zoBk = document.createElement('button');
      zoBk.className = 'text-link'; zoBk.id = 'zfBackToModules'; zoBk.type = 'button';
      zoBk.setAttribute('data-route', 'dashboard');
      zoBk.innerHTML = '<span>← 返回模块列表</span>';
      zoBkHost.insertBefore(zoBk, zoBkHost.firstChild);
    }
    var allNodes = moduleNodes(mod.module_id);
    /* BUG-106：换模块即清筛选，避免在另一个模块里沿用上一个的筛选条件 */
    if (zoModFilterModule !== mod.module_id) { zoModFilterModule = mod.module_id; zoModFilter = null; }
    var nodes = allNodes.filter(zoModFilterMatch);
    set(page, '.module-directory .section-title small',
      zoModFilter ? (nodes.length + ' / ' + allNodes.length + ' 个节点 · 只看' + zoModFilterLabel())
        : (nodes.length + ' 个节点 · 支持无限层级'));
    var dl = q('.directory-list', page);
    var row = tmpl(dl);
    if (dl && row) {
      dl.innerHTML = '';
      nodes.slice().sort(function (a, b) { return (a.sort_index || 0) - (b.sort_index || 0); }).forEach(function (n) {
        var d = depthOf(n, nodes);
        var el = row.cloneNode(true);
        el.className = 'directory-row' + (d === 1 ? ' indent' : d > 1 ? ' indent-2' : '');
        set(el, '.badge', n.number || '·');
        set(el, '.directory-copy strong', n.title);
        /* BUG-090：位置说明与目的优先（M3-F02「保存后模块首页同值可见」），
           没有才回退结构路径 —— path 里若残留历史用户文本，也不再顶替位置说明的位置 */
        set(el, '.directory-copy small', (posNoteOf(n) || n.path || mod.name) + ' · ' + (n.status || ''));
        var meta = q('.directory-meta', el);
        if (meta) {
          meta.innerHTML = '<span class="badge outline"></span>';
          set(meta, '.badge', n.status || '未整理');
        }
        el.dataset.nodeId = n.id;
        el.addEventListener('click', function () { openNode(n.id); });
        dl.appendChild(el);
      });
    }
    var dist = qa('.distribution-row', q('.panel-pad .distribution', page) || page);
    var counts = { '已整理': 0, '整理中': 0, '待补充': 0, '待确认': 0, '未整理': 0 };
    allNodes.forEach(function (n) { counts[n.status] = (counts[n.status] || 0) + 1; });
    qa('#page-module .distribution-row').forEach(function (r) {
      var label = q('span', r); var num = r.lastElementChild;
      if (!num || num.tagName !== 'SPAN') num = qa('span', r)[2];
      if (label && num && counts[label.textContent.trim()] != null) num.textContent = counts[label.textContent.trim()];
      /* BUG-106：每行都是真实筛选入口（role/tabindex 齐），当前档高亮 */
      if (label) {
        var lv = label.textContent.trim();
        r.dataset.zoStatusFilter = lv;
        r.setAttribute('role', 'button');
        r.setAttribute('tabindex', '0');
        r.title = '只看「' + lv + '」节点（' + (counts[lv] || 0) + ' 个）';
        r.classList.toggle('zf-dist-active', !!zoModFilter && zoModFilter.kind === 'status' && zoModFilter.value === lv);
      }
      var bar = q('.progress span', r);
      if (bar) bar.style.width = pct(counts[label.textContent.trim()] || 0, allNodes.length) + '%';
    });
    var hg = qa('#page-module .health-item strong');
    var noRel = allNodes.filter(function (n) { return !D.relations.some(function (r) { return r.from_node === n.id || r.to_node === n.id; }); }).length;
    if (hg[0]) hg[0].textContent = noRel;
    if (hg[1]) hg[1].textContent = allNodes.filter(function (n) { return !(D.blocks[n.id] || []).length; }).length;
    /* BUG-143（PM-35）：模块页「当前位置」按模块隔离——只读本模块书签 */
    var top = zfBookmarkNode(current.moduleId);
    var bc = q('#page-module .bookmark-card');
    if (bc) {
      var bcp = q('#moduleBookmarkPath', bc);
      var bcb = q('[data-route="knowledge"]', bc);
      if (top) {
        set(bc, '#moduleBookmarkPath', top.path || (top.module_name + ' / ' + (top.number || '')));
        set(bc, '#moduleBookmarkTitle', top.title);
        set(bc, '#moduleBookmarkNote', top.bookmark_note || ('已标记当前位置：' + top.title));
        zfBookmarkBindOpen(bcp, top.id);
        if (bcp) bcp.title = '点击打开这个书签节点';
        zfBookmarkBindOpen(bcb, top.id);
      } else {
        set(bc, '#moduleBookmarkPath', '—');
        set(bc, '#moduleBookmarkTitle', '本模块暂无书签节点');
        set(bc, '#moduleBookmarkNote', '本模块还没有标记当前位置；在本模块的节点页点「标记当前位置」，这里就会显示。');
        zfBookmarkBindOpen(bcp, null);
        if (bcp) bcp.title = '';
        zfBookmarkBindOpen(bcb, null);
      }
    }
    set(page, '#moduleDistTotal', allNodes.length + ' 节点');
    /* BUG-106：掌握三档同样可点（M5-F03 要求状态与掌握都能联动） */
    var mRow = q('#zfModMasteryChips', page);
    if (!mRow) {
      mRow = document.createElement('div');
      mRow.id = 'zfModMasteryChips';
      mRow.className = 'zf-mod-mastery';
      var anchorDist = q('.distribution', q('#page-module .panel-pad', page) || page);
      if (anchorDist && anchorDist.parentNode) anchorDist.parentNode.insertBefore(mRow, anchorDist.nextSibling);
    }
    if (mRow) {
      mRow.innerHTML = '';
      var mlab = document.createElement('span');
      mlab.textContent = '掌握：';
      mRow.appendChild(mlab);
      ['未学', '在学', '能讲清'].forEach(function (lv) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip';
        b.dataset.zoMasteryFilter = lv;
        b.textContent = lv + ' ' + allNodes.filter(function (n) { return (n.mastery || '未学') === lv; }).length;
        if (zoModFilter && zoModFilter.kind === 'mastery' && zoModFilter.value === lv) b.classList.add('zf-dist-active');
        mRow.appendChild(b);
      });
    }
    zoModFilterBar(page, allNodes);
    var ms = (D.stats && D.stats.mastery) || {};
    set(page, '#modalMastery', '掌握状态：未学 ' + (ms['未学'] || 0) + ' · 在学 ' + (ms['在学'] || 0) + ' · 能讲清 ' + (ms['能讲清'] || 0));
    set(page, '#moduleOutlineNote', '原文来源未在库中记录；当前模块 ' + nodes.length + ' 个节点，拆分后与资料血缘双向可查。');
    var cutoff = Date.now() - 14 * 86400000;
    set(page, '#modalHealth2', String(nodes.filter(function (n) { return n.updated_at && new Date(n.updated_at).getTime() < cutoff; }).length));
  }

  /* ---------- 批次三：模块治理（编辑 / 归档 / 上移 / 下移 / 删除二次确认） ---------- */
  /* 全部运行时注入：index.html 一字节不动，样式与结构由本段代码在 app/ 内补 */
  function curModule() {
    return D.modulesActive.filter(function (m) { return m.module_id === current.moduleId; })[0] || D.modulesActive[0] || null;
  }
  function ensureModStyle() {
    if (q('#zfModStyle')) return;
    var st = document.createElement('style');
    st.id = 'zfModStyle';
    st.textContent = [
      '.zf-mod-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0 0}',
      '.zf-mod-actions .btn{padding:6px 12px;font-size:13px}',
      '#zfModMeta,.zf-mod-meta{display:flex;flex-wrap:wrap;gap:14px;color:var(--muted,#7b8781);font-size:12px;margin-left:auto}',
      '#zfModMeta b,.zf-card-meta b{color:var(--text,#26312c);font-weight:600}',
      '.zf-card-meta{display:flex;flex-wrap:wrap;gap:12px;font-size:12px;color:var(--muted,#7b8781);margin-top:6px}',
      '.zf-mod-danger{border-color:#d98a8a;color:#b24b4b}',
      '#zfArchList{margin-top:8px}',
      '.zf-arch-row{display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px dashed var(--line,#e4e8e5)}',
      '.zf-arch-row strong{font-size:13px}',
      '.zf-arch-row small{color:var(--muted,#7b8781);font-size:12px}',
      '.zf-arch-row .btn{margin-left:auto;padding:4px 10px;font-size:12px}',
      '.zf-arch-empty{font-size:12px;color:var(--muted,#7b8781);margin:6px 0 0}',
      '#zfDelImpact{font-size:13px;line-height:1.7;margin:0 0 12px}',
      '#zfDelWant{font-size:12px;color:var(--muted,#7b8781)}',
      '#zfModAdmin .btn[disabled],#zfModArchived .btn[disabled]{opacity:.42;cursor:not-allowed}'
    ].join('\n');
    document.head.appendChild(st);
  }
  function ensureModAdmin() {
    ensureModStyle();
    var page = q('#page-module');
    if (!page) return null;
    if (!q('#zfModAdmin')) {
      var box = document.createElement('div');
      box.id = 'zfModAdmin';
      box.className = 'zf-mod-actions';
      box.innerHTML = [
        '<button class="btn" id="zfModEdit" type="button"><span>编辑模块</span></button>',
        '<button class="btn" id="zfModArchive" type="button"><span>归档模块</span></button>',
        '<button class="btn" id="zfModUp" type="button"><span>上移</span></button>',
        '<button class="btn" id="zfModDown" type="button"><span>下移</span></button>',
        '<button class="btn zf-mod-danger" id="zfModDelete" type="button"><span>删除模块</span></button>',
        '<span id="zfModMeta"></span>'
      ].join('');
      var heading = q('#page-module .page-heading');
      if (heading && heading.parentNode) heading.parentNode.insertBefore(box, heading.nextSibling);
      else page.insertBefore(box, page.firstChild);
    }
    if (!q('#zfModArchived')) {
      var sec = document.createElement('section');
      sec.id = 'zfModArchived';
      sec.className = 'panel panel-pad';
      sec.innerHTML = [
        '<div class="section-head"><div class="section-title"><h2>已归档模块</h2><small id="zfArchCount">0 个</small></div>',
        '<button class="text-link" id="zfArchToggle" type="button"><span>展开</span></button></div>',
        '<div id="zfArchList" hidden></div>'
      ].join('');
      var grid = q('#page-module .module-home-grid');
      if (grid && grid.parentNode) grid.parentNode.insertBefore(sec, grid.nextSibling);
      else page.appendChild(sec);
    }
    return q('#zfModAdmin');
  }
  function refreshModAdmin(mod) {
    if (!ensureModAdmin()) return;
    var meta = q('#zfModMeta');
    if (meta) {
      meta.innerHTML = '';
      if (mod) {
        [['备注', (mod.note || '').trim() || '未填写'],
         ['最近更新', mod.last_updated ? when(mod.last_updated) : '无记录'],
         ['节点', String(mod.node_count == null ? 0 : mod.node_count)]].forEach(function (kv) {
          var s = document.createElement('span');
          var b = document.createElement('b');
          s.textContent = kv[0] + '：';
          b.textContent = kv[1];
          s.appendChild(b);
          meta.appendChild(s);
        });
      } else {
        meta.textContent = '暂无可见模块';
      }
    }
    var btnEdit = q('#zfModEdit'), btnArch = q('#zfModArchive'), btnDel = q('#zfModDelete');
    if (btnEdit) btnEdit.disabled = !mod;
    if (btnArch) btnArch.disabled = !mod;
    if (btnDel) btnDel.disabled = !mod;
    var up = q('#zfModUp'), dn = q('#zfModDown');
    if (mod) {
      var idx = D.modulesActive.map(function (m) { return m.module_id; }).indexOf(mod.module_id);
      if (up) up.disabled = idx <= 0;
      if (dn) dn.disabled = idx < 0 || idx >= D.modulesActive.length - 1;
      if (btnArch) {
        var asp = btnArch.querySelector('span');
        (asp || btnArch).textContent = mod.archived_at ? '取消归档' : '归档模块';
      }
    } else {
      if (up) up.disabled = true;
      if (dn) dn.disabled = true;
    }
    var archived = D.modules.filter(function (m) { return !!m.archived_at; })
      .sort(function (a, b) { return (a.sort_index || 0) - (b.sort_index || 0); });
    var cnt = q('#zfArchCount'), tg = q('#zfArchToggle'), list = q('#zfArchList');
    if (cnt) cnt.textContent = archived.length + ' 个';
    if (tg) {
      var tsp = tg.querySelector('span');
      (tsp || tg).textContent = (list && !list.hidden && archived.length) ? '收起' : '展开';
      tg.disabled = !archived.length;
    }
    if (!list) return;
    list.innerHTML = '';
    if (!archived.length) {
      var none = document.createElement('p');
      none.className = 'zf-arch-empty';
      none.textContent = '暂无归档模块。归档后模块与节点仍保留，随时可以在这里取消归档。';
      list.appendChild(none);
      return;
    }
    archived.forEach(function (m) {
      var row = document.createElement('div');
      row.className = 'zf-arch-row';
      var nm = document.createElement('strong');
      nm.textContent = m.name;
      var info = document.createElement('small');
      info.textContent = '· ' + (m.node_count == null ? 0 : m.node_count) + ' 个节点 · 归档于 ' + (m.archived_at ? when(m.archived_at) : '未知时间');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn zf-arch-unarchive';
      btn.dataset.moduleId = m.module_id;
      btn.innerHTML = '<span>取消归档</span>';
      row.appendChild(nm); row.appendChild(info); row.appendChild(btn);
      list.appendChild(row);
    });
  }
  function renderModuleEmptyState() {
    current.moduleId = null;
    var page = q('#page-module');
    if (!page) return;
    set(page, '.page-heading-copy h1', '暂无可见模块');
    set(page, '.page-heading-copy p', '所有模块都已归档。可在下方「已归档模块」取消归档，或新建一个模块。');
    set(page, '.module-directory .section-title small', '0 个节点 · 支持无限层级');
    var dl = q('.directory-list', page);
    if (dl) dl.innerHTML = '<div class="position-note"><span><strong>当前没有可见模块</strong> 归档的模块与节点仍然保留，可在下方列表恢复。</span></div>';
    var bc = q('#page-module .bookmark-card');
    if (bc) {
      set(bc, '#moduleBookmarkPath', '—');
      set(bc, '#moduleBookmarkTitle', '—');
      set(bc, '#moduleBookmarkNote', '尚未填写当前位置备忘。');
    }
    set(page, '#moduleDistTotal', '0 节点');
    refreshModAdmin(null);
  }
  function ensureModModals() {
    if (!q('#zfModEditModal')) {
      var m1 = document.createElement('div');
      m1.className = 'modal-backdrop';
      m1.id = 'zfModEditModal';
      m1.hidden = true;
      m1.innerHTML = [
        '<section class="modal" role="dialog" aria-modal="true" aria-labelledby="zfModEditTitle">',
        '<div class="modal-head"><h2 id="zfModEditTitle">编辑模块</h2><button class="icon-btn small" id="zfModEditClose" type="button" aria-label="关闭"><span aria-hidden="true">×</span></button></div>',
        '<div class="modal-body">',
        '<label class="field"><span>模块名称</span><input id="zfModName" type="text" maxlength="40" autocomplete="off"></label>',
        '<label class="field"><span>模块说明</span><textarea id="zfModIntro" rows="3" maxlength="200" placeholder="留空显示「尚未填写模块说明」"></textarea></label>',
        '<label class="field"><span>备注</span><textarea id="zfModNote" rows="3" maxlength="200" placeholder="给自己留的上下文，可留空"></textarea></label>',
        '</div>',
        '<div class="modal-foot"><button class="btn" id="zfModEditCancel" type="button"><span>取消</span></button><button class="btn btn-primary" id="zfModEditSave" type="button"><span>保存</span></button></div>',
        '</section>'
      ].join('');
      document.body.appendChild(m1);
      m1.addEventListener('click', function (e) { if (e.target === m1) closeModEdit(); });
    }
    if (!q('#zfModDeleteModal')) {
      var m2 = document.createElement('div');
      m2.className = 'modal-backdrop';
      m2.id = 'zfModDeleteModal';
      m2.hidden = true;
      m2.innerHTML = [
        '<section class="modal" role="dialog" aria-modal="true" aria-labelledby="zfModDelTitle">',
        '<div class="modal-head"><h2 id="zfModDelTitle">删除模块</h2><button class="icon-btn small" id="zfDelClose" type="button" aria-label="关闭"><span aria-hidden="true">×</span></button></div>',
        '<div class="modal-body">',
        '<p id="zfDelImpact"></p>',
        '<label class="field"><span>输入模块名称以确认</span><input id="zfDelName" type="text" autocomplete="off"></label>',
        '<p id="zfDelWant"></p>',
        /* QA #416：服务端拦下删除时（例如「模块不存在或无内容」）、或返回 200 但业务失败时，
           错误必须留在弹窗里可见，不能只闪一条 toast 让人以为界面卡住 */
        '<p id="zfDelError" role="alert" aria-live="assertive" style="display:none;margin:12px 0 0;padding:9px 11px;border-radius:8px;background:#fff3f2;color:#b42318;font-size:12px;line-height:1.65"></p>',
        '</div>',
        '<div class="modal-foot"><button class="btn" id="zfDelCancel" type="button"><span>取消</span></button><button class="btn zf-mod-danger" id="zfDelConfirmBtn" type="button"><span>确认删除</span></button></div>',
        '</section>'
      ].join('');
      document.body.appendChild(m2);
      m2.addEventListener('click', function (e) { if (e.target === m2) closeModDelete(); });
      var nameEl = q('#zfDelName', m2);
      if (nameEl) nameEl.addEventListener('input', function () {
        var mod = curModule();
        var b = q('#zfDelConfirmBtn');
        if (b) b.disabled = !mod || nameEl.value !== mod.name;
      });
    }
  }
  function openModEdit() {
    var mod = curModule();
    if (!mod) { toast('当前没有可编辑的模块'); return; }
    ensureModModals();
    var n = q('#zfModName'), it = q('#zfModIntro'), nt = q('#zfModNote');
    if (n) n.value = mod.name || '';
    if (it) it.value = mod.intro || '';
    if (nt) nt.value = mod.note || '';
    var u = ui(); if (u.openModal) u.openModal('zfModEditModal');
    else { var m = q('#zfModEditModal'); if (m) m.hidden = false; }
  }
  function closeModEdit() { var m = q('#zfModEditModal'); if (m) m.hidden = true; }
  function saveModEdit() {
    var mod = curModule();
    if (!mod) return;
    var name = val('#zfModName');
    if (!name) { toast('模块名称不能为空'); var f = q('#zfModName'); if (f) f.focus(); return; }
    var btn = q('#zfModEditSave'); if (btn) btn.disabled = true;
    API.updateModule(mod.module_id, { name: name, intro: val('#zfModIntro'), note: val('#zfModNote') }).then(function () {
      closeModEdit();
      toast('模块信息已保存');
      return loadAll().then(renderAll);
    }).catch(function (e) {
      fail(e);
    }).then(function () { var b = q('#zfModEditSave'); if (b) b.disabled = false; });
  }
  function toggleModuleArchive(id, flag) {
    var mod = D.modules.filter(function (m) { return m.module_id === id; })[0];
    if (!mod) return;
    var btn = q('#zfModArchive'); if (btn) btn.disabled = true;
    API.archiveModule(id, flag).then(function () {
      return loadAll().then(function () {
        if (!D.modulesActive.some(function (m) { return m.module_id === current.moduleId; })) {
          current.moduleId = D.modulesActive.length ? D.modulesActive[0].module_id : null;
        }
        renderAll();
      });
    }).then(function () {
      toast(flag ? ('「' + mod.name + '」已归档，可在「已归档模块」恢复') : ('「' + mod.name + '」已取消归档'));
      var b = q('#zfModArchive'); if (b) b.disabled = false;
    }).catch(function (e) {
      fail(e);
      var b = q('#zfModArchive'); if (b) b.disabled = false;
    });
  }
  function moveModule(dir) {
    var mod = curModule();
    if (!mod) { toast('当前没有可排序的模块'); return; }
    var ordered = D.modulesActive.slice().sort(function (a, b) { return (a.sort_index || 0) - (b.sort_index || 0); });
    var i = ordered.map(function (m) { return m.module_id; }).indexOf(mod.module_id);
    var j = i + dir;
    if (i < 0 || j < 0 || j >= ordered.length) { toast(dir < 0 ? '已经是第一个模块' : '已经是最后一个模块'); return; }
    var tmp = ordered[i]; ordered[i] = ordered[j]; ordered[j] = tmp;
    /* 活跃模块按新顺序排前，归档模块随后补位：避免只改部分 id 造成 sort_index 撞号 */
    var ids = ordered.map(function (m) { return m.module_id; }).concat(
      D.modules.filter(function (m) { return !!m.archived_at; }).map(function (m) { return m.module_id; })
    );
    var up = q('#zfModUp'), dn = q('#zfModDown');
    if (up) up.disabled = true;
    if (dn) dn.disabled = true;
    API.reorderModules(ids).then(function () {
      current.moduleId = mod.module_id;
      return loadAll().then(renderAll);
    }).then(function () {
      toast('模块顺序已更新：' + mod.name + ' 移到第 ' + (j + 1) + ' 位');
    }).catch(function (e) {
      fail(e);
      refreshModAdmin(mod);
    });
  }
  function openModDelete() {
    var mod = curModule();
    if (!mod) { toast('当前没有可删除的模块'); return; }
    ensureModModals();
    zoDelErrClear();
    var name = q('#zfDelName'), want = q('#zfDelWant'), imp = q('#zfDelImpact'), btn = q('#zfDelConfirmBtn');
    if (name) name.value = '';
    if (btn) btn.disabled = true;
    if (want) want.textContent = '需逐字输入模块名：' + mod.name;
    if (imp) imp.textContent = '正在读取影响范围…';
    var u = ui(); if (u.openModal) u.openModal('zfModDeleteModal');
    else { var m = q('#zfModDeleteModal'); if (m) m.hidden = false; }
    API.moduleImpact(mod.module_id).then(function (r) {
      var d = r || {}, nodes = d.nodes || 0;
      if (!imp) return;
      if (!nodes) {
        imp.textContent = '「' + mod.name + '」内暂无活跃节点：删除只会把模块置为归档，不产生快照与版本，回收站记录原样保留。';
      } else {
        imp.textContent = '将软删除 ' + nodes + ' 个活跃节点（可在回收站恢复），生成删除前快照并归档模块；跨模块关联 ' + (d.crossRels || 0) + ' 条，已有快照 ' + (d.snapshots || 0) + ' 个。';
      }
    }).catch(function () { if (imp) imp.textContent = '影响范围读取失败；删除仍按服务端规则执行并留痕。'; });
  }
  function closeModDelete() {
    zoDelErrClear();
    var m = q('#zfModDeleteModal'); if (m) m.hidden = true;
  }
  /* QA #416：删除弹窗内的可见错误位（0 节点模块被服务端拦下时不再「卡住无提示」） */
  function zoDelErrClear() {
    var el = q('#zfDelError');
    if (!el) return;
    el.textContent = '';
    el.style.display = 'none';
  }
  function zoDelErr(msg) {
    var el = q('#zfDelError');
    if (!el) return;
    el.textContent = msg;
    el.style.display = 'block';
    try { el.scrollIntoView({ block: 'nearest' }); } catch (e) {}
  }
  function zoDelErrText(e) {
    var msg = String((e && e.message) || e || '未知错误');
    var code = String((e && e.code) || ((e && e.body) || {}).code || '');
    if (/模块不存在或无内容/.test(msg)) {
      return '这个模块里没有可删除的活跃节点，服务端按旧规则拦下了删除（数据库脚本 SQL #13 / #15 尚未执行时会出现）。'
        + '可以先刷新页面确认模块是否已被归档；需要保留记录就走「归档」，不要重复点确认。';
    }
    if (code === 'PGRST202' || /fn_module_delete/.test(msg)) {
      return '删除接口暂不可用（数据库脚本未执行或函数被撤销授权），本次没有改动任何数据。';
    }
    if (e && e.status === 403) return '当前账号没有删除模块的权限（服务端拒绝），本次没有改动任何数据。';
    return '删除未执行：' + msg;
  }
  function doModDelete() {
    var mod = curModule();
    if (!mod) return;
    var typed = val('#zfDelName');
    if (typed !== (mod.name || '')) {
      zoDelErr('模块名不一致，未执行删除。请逐字输入「' + (mod.name || '') + '」。');
      toast('模块名不一致，未执行删除');
      var f = q('#zfDelName'); if (f) { f.focus(); f.select(); }
      return;
    }
    var btn = q('#zfDelConfirmBtn'); if (btn) btn.disabled = true;
    zoDelErrClear();
    API.deleteModule(mod.module_id).then(function (r) {
      var res = r || {};
      /* 200 但业务失败：服务端若以 {ok:false} 形状回报，同样走错误分支，不能当成功关弹窗 */
      if (res.ok === false || res.error) {
        var e2 = new Error(String(res.error || res.message || '服务端未执行删除'));
        e2.status = 400;
        throw e2;
      }
      closeModDelete();
      if (justCreatedModuleId === mod.module_id) justCreatedModuleId = '';
      return loadAll().then(function () {
        if (!D.modulesActive.some(function (m) { return m.module_id === current.moduleId; })) {
          current.moduleId = D.modulesActive.length ? D.modulesActive[0].module_id : null;
        }
        renderAll();
        if (res.archivedOnly) toast('「' + mod.name + '」已归档（模块内无活跃节点，未产生快照）');
        else toast('已删除 ' + (((res.impact || {}).nodes) || 0) + ' 个节点（回收站可恢复），模块已归档' + (res.snapshotId ? '，删除前快照已留存' : ''));
      });
    }).catch(function (e) {
      var b = q('#zfDelConfirmBtn'); if (b) b.disabled = false;
      var text = zoDelErrText(e);
      zoDelErr(text);
      toast('删除未执行：' + text);
      var n2 = q('#zfDelName'); if (n2) { try { n2.focus(); n2.select(); } catch (x) {} }
    });
  }

  /* ---------- 知识节点页 ---------- */
  function openNode(id) {
    /* BUG-076：切节点同样算「切走」，编辑脏状态先拦截 */
    try {
      if (!GATE.on && current.nodeId && String(current.nodeId) !== String(id) && zoEditIsDirty()) {
        zoDirtyShow({ type: 'node', id: id });
        return;
      }
    } catch (e) { console.error(e); }
    openNodeRaw(id);
  }
  function openNodeRaw(id) {
    var prev = current.nodeId;
    current.nodeId = id;
    /* 批336（BUG-277 姊妹项）：跨模块 openNode 必须同步 moduleId——修复后 renderKnowledge
       有归属校验（n.module_id !== current.moduleId 会回落），openNode 若不跟着换模块，
       用户明确点开的节点会被回落掉（线上 tests/smoke M3-2 实证）；树也按新模块渲染。 */
    var no = id ? nodeById(id) : null;
    if (no && no.module_id && no.module_id !== current.moduleId) current.moduleId = no.module_id;
    renderKnowledge();
    try { renderRelations(); } catch (e) { console.error(e); }
    nav('knowledge');
    /* 批次四十一（M7）：节点页「★ 项目与面试」——重渲染走 renderKnowledge 尾钩，切节点走这里 */
    try { document.dispatchEvent(new CustomEvent('zf:node-open', { detail: { id: id } })); } catch (e) { console.error(e); }
    /* BUG-110：打开节点留痕 —— events 里 action=node_open。只在节点真的换了才写，
       避免同一节点反复重渲染刷出多条；失败不阻断进入节点。 */
    if (id && String(id) !== String(prev || '')) {
      try {
        API.nodeOpen(id, { fromNodeId: prev || null, route: 'knowledge' })
          .catch(function (e) { console.warn('node_open 未写入：' + ((e && e.message) || e)); });
      } catch (e) { console.warn(e); }
    }
  }
  function renderTree() {
    var list = q('#page-knowledge .tree-list');
    var tplLi = tmpl(list);
    if (!list || !tplLi) return;
    var tplBtn = q('.tree-node', tplLi) || tplLi;
    var nodes = moduleNodes(current.moduleId).slice().sort(function (a, b) { return (a.sort_index || 0) - (b.sort_index || 0); });
    list.innerHTML = '';
    var byParent = {};
    nodes.forEach(function (n) {
      var key = n.parent_id && nodes.some(function (x) { return x.id === n.parent_id; }) ? n.parent_id : '__root';
      (byParent[key] = byParent[key] || []).push(n);
    });
    function build(ul, parentKey) {
      (byParent[parentKey] || []).forEach(function (n) {
        var li = document.createElement('li');
        var btn = tplBtn.cloneNode(true);
        btn.dataset.nodeId = n.id;
        if (n.id === current.nodeId) btn.classList.add('active');
        var dot = q('.status-dot', btn);
        if (dot) dot.className = 'status-dot' + (n.status === '已整理' ? ' done' : n.status === '待确认' ? ' pending' : '');
        var label = qa('span', btn)[1];
        if (label) label.textContent = (n.number ? n.number + ' ' : '') + n.title;
        var subCount = (byParent[n.id] || []).length;
        var cnt = q('.tree-count', btn);
        if (cnt) { if (subCount) cnt.textContent = String(subCount); else cnt.remove(); }
        btn.addEventListener('click', function (e) { e.stopPropagation(); openNode(n.id); });
        var row = document.createElement('div');
        row.className = 'zf-tree-row';
        if (subCount) {
          var tg = document.createElement('button');
          tg.type = 'button';
          tg.className = 'zf-tree-toggle';
          tg.setAttribute('data-zf-tree-toggle', n.id);
          tg.setAttribute('aria-expanded', 'true');
          tg.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
          row.appendChild(tg);
        }
        row.appendChild(btn);
        li.appendChild(row);
        if (subCount) { var sub = document.createElement('ul'); build(sub, n.id); li.appendChild(sub); }
        zoTreeDecorate(li, btn, subCount ? qa('ul', li)[0] : null, n.id);
        ul.appendChild(li);
      });
    }
    build(list, '__root');
    /* BUG-115：搜索激活期间树被重绘（换节点 / 数据刷新），重绘后必须按当前关键词重新套用高亮与展开态，
       否则搜索框里还有字、树却回到全量展开（搜索状态与 DOM 脱节）。
       关键词以搜索框实际内容为准：框是空的就不该残留上一次的高亮（离开页面再回来也不会留残留态）。 */
    var zoInp = q('#treeSearch');
    ZO_TREE_SEARCH = zoInp ? zoInp.value.trim().toLowerCase() : '';
    if (ZO_TREE_SEARCH) { try { zoTreeApplySearch(ZO_TREE_SEARCH); } catch (e) { console.error(e); } }
    else { try { zoTreeSearchHint(0, ''); } catch (e) { console.error(e); } }
  }
  /* ---------- 批次二十八（BUG-094）：区块富文本与表格 ----------
     问题：保存走 host.innerText（标题/加粗/列表/表格全被压平成纯文本行），阅读面用 paras() 逐行
     套 <p>，结构无从还原。修法：保存时按白名单把 DOM 序列化成 HTML；有结构才转 HTML，纯文本区块
     仍沿用 innerText（存储格式一字不改）；阅读面识别白名单 HTML 并用白名单重建 DOM（不吃 style /
     class / on* / script）。M3-F11「富文本与表格」。 */
  var ZO_RICH_TAGS = { h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1, strong: 1, b: 1, em: 1, i: 1, u: 1, s: 1,
    ul: 1, ol: 1, li: 1, p: 1, br: 1, hr: 1, table: 1, thead: 1, tbody: 1, tr: 1, th: 1, td: 1,
    code: 1, pre: 1, blockquote: 1 };
  var ZO_RICH_BLOCK = { p: 1, h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1, ul: 1, ol: 1, li: 1, table: 1,
    thead: 1, tbody: 1, tr: 1, th: 1, td: 1, blockquote: 1, pre: 1 };
  var ZO_RICH_STRUCT = { h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1, strong: 1, b: 1, em: 1, i: 1,
    ul: 1, ol: 1, table: 1, blockquote: 1, pre: 1, code: 1 };

  function zoRichEscape(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function zoRichHasStructure(host) {
    var hit = false;
    qa('h1,h2,h3,h4,h5,h6,strong,b,em,i,ul,ol,table,blockquote,pre,code', host).forEach(function (el) {
      if (ZO_RICH_STRUCT[(el.tagName || '').toLowerCase()]) hit = true;
    });
    return hit;
  }
  function zoRichSerChildren(node, flat) {
    var out = '', kids = node.childNodes || [];
    for (var i = 0; i < kids.length; i++) out += zoRichSer(kids[i], flat);
    return out;
  }
  function zoRichSer(node, flat) {
    if (!node) return '';
    if (node.nodeType === 3) {
      var t = String(node.nodeValue == null ? '' : node.nodeValue).replace(/[\t\r\n]+/g, ' ');
      t = t.replace(/ {2,}/g, ' ');
      return zoRichEscape(t);
    }
    if (node.nodeType !== 1) return '';
    var tag = (node.tagName || '').toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object') return '';
    if (!ZO_RICH_TAGS[tag]) return zoRichSerChildren(node, flat);
    if (tag === 'br') return '<br>';
    if (tag === 'hr') return '<hr>';
    var attrs = '';
    if (tag === 'td' || tag === 'th') {
      var cs = node.getAttribute('colspan'), rs = node.getAttribute('rowspan');
      if (cs && /^\d{1,3}$/.test(cs)) attrs += ' colspan="' + cs + '"';
      if (rs && /^\d{1,3}$/.test(rs)) attrs += ' rowspan="' + rs + '"';
    }
    var inner = zoRichSerChildren(node, flat || tag === 'table');
    var out = '<' + tag + attrs + '>' + inner + '</' + tag + '>';
    if (ZO_RICH_BLOCK[tag] && !flat) out += '\n';
    return out;
  }
  /* 保存口径：有结构 → 白名单 HTML；无结构 → 原 innerText（纯文本区块存储格式不变） */
  function zoRichDump(host) {
    if (!host) return '';
    if (!zoRichHasStructure(host)) {
      return (host.innerText || '').replace(/\u00a0/g, ' ').trim();
    }
    var out = '';
    for (var i = 0; i < host.childNodes.length; i++) out += zoRichSer(host.childNodes[i], false);
    return out.replace(/\n{3,}/g, '\n\n').trim();
  }
  /* 比对口径：只去空白，保留标签名 —— 只加粗不改字也算「有改动」 */
  function zoRichNorm(s) {
    return String(s == null ? '' : s).replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, '');
  }
  function zoRichCopyInto(src, dest) {
    var kids = src.childNodes || [];
    for (var i = 0; i < kids.length; i++) {
      var nd = kids[i];
      if (nd.nodeType === 3) {
        dest.appendChild(document.createTextNode(String(nd.nodeValue == null ? '' : nd.nodeValue).replace(/[\t\r\n]+/g, ' ')));
        continue;
      }
      if (nd.nodeType !== 1) continue;
      var tag = (nd.tagName || '').toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object' || tag === 'link') continue;
      if (!ZO_RICH_TAGS[tag]) { zoRichCopyInto(nd, dest); continue; }
      var el = document.createElement(tag);
      if (tag === 'td' || tag === 'th') {
        var cs = nd.getAttribute('colspan'), rs = nd.getAttribute('rowspan');
        if (cs && /^\d{1,3}$/.test(cs)) el.setAttribute('colspan', cs);
        if (rs && /^\d{1,3}$/.test(rs)) el.setAttribute('rowspan', rs);
      }
      zoRichCopyInto(nd, el);
      dest.appendChild(el);
    }
  }
  /* 阅读口径：识别白名单 HTML 并重建 DOM；不是结构化内容返回 false，交回 paras() 老路径 */
  function zoRichRender(raw, host) {
    var s = String(raw == null ? '' : raw);
    if (!/^\s*<(p|h[1-6]|ul|ol|table|blockquote|pre|div|section)\b/i.test(s)) return false;
    var box = document.createElement('div');
    box.innerHTML = s;
    var frag = document.createDocumentFragment();
    zoRichCopyInto(box, frag);
    var has = false;
    Array.prototype.forEach.call(frag.childNodes, function (n) {
      if (n.nodeType === 1 && ZO_RICH_TAGS[(n.tagName || '').toLowerCase()]) has = true;
    });
    if (!has) return false;
    host.appendChild(frag);
    return true;
  }
  /* BUG-094（阅读面）：区块正文若是 markdown-lite（标题 / 加粗 / 列表 / 表格），
     老路径只按空行拆成 <p>，表格整块按纯文本显示（用户在阅读面看到一排竖线）。
     这里按行识别标题、有序/无序列表与管道表格，重建白名单 DOM。
     没有可识别结构就返回 false 交回 paras()，纯文本区块的显示行为一点都不变。 */
  function zoMdCells(line) {
    var s = String(line == null ? '' : line).trim();
    if (s.charAt(0) === '|') s = s.slice(1);
    if (s.charAt(s.length - 1) === '|') s = s.slice(0, -1);
    return s.split('|').map(function (x) { return x.trim(); });
  }
  function zoMdTableSep(line) {
    var cells = zoMdCells(line);
    if (!cells.length) return false;
    return cells.every(function (c) { return /^:?-{3,}:?$/.test(c); });
  }
  function zoMdInline(s) {
    var out = zoRichEscape(s);
    out = out.replace(/\*\*([^<>]*?)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/`([^<>]*?)`/g, '<code>$1</code>');
    return out;
  }
  function zoMdRender(raw, host) {
    if (!host) return false;
    var s = String(raw == null ? '' : raw).replace(/\r\n?/g, '\n');
    var lines = s.split('\n');
    var hit = false;
    for (var i = 0; i < lines.length && !hit; i++) {
      var probe = lines[i];
      if (/^\s{0,3}#{1,6}\s+\S/.test(probe)) hit = true;
      else if (/^\s*[-*+]\s+\S/.test(probe)) hit = true;
      else if (/^\s*\d{1,6}[.)]\s+\S/.test(probe)) hit = true;
      else if (probe.trim().charAt(0) === '|' && i + 1 < lines.length && zoMdTableSep(lines[i + 1])) hit = true;
    }
    if (!hit) return false;
    var frag = document.createDocumentFragment();
    var buf = [];
    function flush() {
      if (!buf.length) return;
      var p = document.createElement('p');
      p.innerHTML = buf.map(zoMdInline).join('<br>');
      frag.appendChild(p);
      buf = [];
    }
    for (var j = 0; j < lines.length; j++) {
      var line = lines[j], t = line.trim();
      if (!t) { flush(); continue; }
      /* 管道表格：表头行 + 分隔行（| --- | --- |）判定，随后连续以 | 开头的行算表体 */
      if (t.charAt(0) === '|' && j + 1 < lines.length && zoMdTableSep(lines[j + 1])) {
        flush();
        var head = zoMdCells(line);
        var tbl = document.createElement('table');
        var thead = document.createElement('thead');
        var trh = document.createElement('tr');
        head.forEach(function (c) {
          var th = document.createElement('th');
          th.innerHTML = zoMdInline(c);
          trh.appendChild(th);
        });
        thead.appendChild(trh); tbl.appendChild(thead);
        var tbody = document.createElement('tbody'), k = j + 2;
        while (k < lines.length && lines[k].trim().charAt(0) === '|') {
          var cells = zoMdCells(lines[k]);
          var tr = document.createElement('tr');
          for (var ci = 0; ci < Math.max(cells.length, head.length); ci++) {
            var td = document.createElement('td');
            td.innerHTML = zoMdInline(cells[ci] == null ? '' : cells[ci]);
            tr.appendChild(td);
          }
          tbody.appendChild(tr); k++;
        }
        tbl.appendChild(tbody); frag.appendChild(tbl); j = k - 1; continue;
      }
      /* 标题：# → h2（保证落在既有的 h2/h3/h4 样式里），## → h3 … 最深 h6 */
      var hm = line.match(/^\s{0,3}(#+)\s+([\s\S]*)$/);
      if (hm && hm[1].length <= 6) {
        flush();
        var lv = Math.min(6, hm[1].length + 1);
        var hd = document.createElement('h' + lv);
        hd.innerHTML = zoMdInline(hm[2].replace(/\s*#+\s*$/, ''));
        frag.appendChild(hd); continue;
      }
      /* 列表：同一块内连续的有序/无序项各自成 <ol>/<ul>，缩进续行并入上一项 */
      var isUl = /^\s*[-*+]\s+\S/.test(line), isOl = /^\s*\d{1,6}[.)]\s+\S/.test(line);
      if (isUl || isOl) {
        flush();
        var ordered = isOl && !isUl;
        var list = document.createElement(ordered ? 'ol' : 'ul'), n = j;
        while (n < lines.length) {
          var x = lines[n];
          var mu = x.match(/^\s*[-*+]\s+([\s\S]*)$/);
          var mo = x.match(/^\s*\d{1,6}[.)]\s+([\s\S]*)$/);
          var pick = ordered ? mo : mu;
          if (pick) {
            var li = document.createElement('li');
            li.innerHTML = zoMdInline(pick[1]);
            list.appendChild(li); n++;
          } else if (x.trim() && /^\s{2,}/.test(x) && list.lastChild) {
            list.lastChild.appendChild(document.createElement('br'));
            list.lastChild.appendChild(document.createTextNode(x.trim())); n++;
          } else break;
        }
        frag.appendChild(list); j = n - 1; continue;
      }
      buf.push(t);
    }
    flush();
    host.appendChild(frag);
    return true;
  }
  function zoRichEnsure() {
    if (q('#zfRichStyle')) return;
    var st = document.createElement('style');
    st.id = 'zfRichStyle';
    st.textContent = '#page-knowledge .block-content h2,#page-knowledge .block-content h3{font-size:15px;font-weight:600;color:var(--text-2,#2f3833);margin:10px 0 4px}'
      + '#page-knowledge .block-content h4{font-size:13px;font-weight:600;margin:8px 0 2px}'
      + '#page-knowledge .block-content h5,#page-knowledge .block-content h6{font-size:12px;font-weight:600;color:var(--text-2,#2f3833);margin:6px 0 2px}'
      + '#page-knowledge .block-content strong,#page-knowledge .block-content b{font-weight:700}'
      + '#page-knowledge .block-content ul,#page-knowledge .block-content ol{padding-left:20px;margin:6px 0}'
      + '#page-knowledge .block-content li{margin:2px 0;line-height:1.7}'
      + '#page-knowledge .block-content blockquote{border-left:3px solid var(--line,#d7ddd8);padding-left:10px;margin:8px 0;color:var(--muted,#6b7770)}'
      + '#page-knowledge .block-content pre,#page-knowledge .block-content code{font-family:ui-monospace,Consolas,monospace;background:var(--surface-2,#f6f8f6);border-radius:4px}'
      + '#page-knowledge .block-content pre{padding:8px;overflow:auto;font-size:12px}'
      + '#page-knowledge .block-content code{padding:1px 4px;font-size:12px}'
      + '#page-knowledge .block-content table{border-collapse:collapse;margin:8px 0;font-size:12px;width:100%;display:block;overflow:auto}'
      + '#page-knowledge .block-content table th,#page-knowledge .block-content table td{border:1px solid var(--line,#d7ddd8);padding:5px 8px;text-align:left;vertical-align:top}'
      + '#page-knowledge .block-content table th{background:var(--surface-2,#f6f8f6);font-weight:600}'
      + '.zf-rt-toolbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:0 0 6px}'
      + '.zf-rt-toolbar button{font:inherit;font-size:11px;line-height:1;padding:5px 8px;border:1px solid var(--line,#d7ddd8);border-radius:6px;background:var(--surface,#fff);color:var(--text-2,#2f3833);cursor:pointer}'
      + '.zf-rt-toolbar button:hover{border-color:var(--green,#3f7a5a);color:var(--green,#3f7a5a)}'
      + '.zf-rt-toolbar small{font-size:10px;color:var(--muted,#6b7770)}'
      + '@media (max-width:480px){.zf-rt-toolbar small{display:none}}';
    document.head.appendChild(st);
  }
  /* 编辑态才出现：工具条挂在每个可编辑街区块上方（自身 contentEditable=false，不进提交值） */
  function zoRichToolbarShow(on) {
    qa('#page-knowledge .zf-rt-toolbar').forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); });
    if (!on) return;
    zoRichEnsure();
    qa('#page-knowledge .knowledge-block .block-content.editable').forEach(function (host) {
      if (host.dataset.zfMasked === '1' || !host.parentNode) return;
      var bar = document.createElement('div');
      bar.className = 'zf-rt-toolbar';
      bar.contentEditable = 'false';
      bar.innerHTML = '<button type="button" data-zf-rt="h3" title="把当前段落设为小标题">H 小标题</button>'
        + '<button type="button" data-zf-rt="bold" title="加粗选中文字">B 加粗</button>'
        + '<button type="button" data-zf-rt="ul" title="把当前段落设为无序列表">• 列表</button>'
        + '<button type="button" data-zf-rt="table" title="在光标处插入 2×2 表格">▦ 表格</button>'
        + '<button type="button" data-zf-rt="plain" title="去掉本区块全部格式，回到纯文本">清格式</button>'
        + '<small>可直接粘贴带标题/加粗/列表/表格的整理稿，保存后结构不丢</small>';
      qa('button', bar).forEach(function (b) {
        b.addEventListener('mousedown', function (e) { e.preventDefault(); });
      });
      host.parentNode.insertBefore(bar, host);
    });
  }
  function zoRichFocusHost() {
    var sel = window.getSelection ? window.getSelection() : null;
    var node = sel && sel.anchorNode ? sel.anchorNode : null;
    var el = node ? (node.nodeType === 1 ? node : node.parentNode) : null;
    var host = el && el.closest ? el.closest('.block-content.editable') : null;
    if (!host) host = qa('#page-knowledge .block-content.editable')[0] || null;
    return host;
  }
  function zoRichCmd(cmd) {
    var host = zoRichFocusHost();
    if (!host) { toast('先点「编辑」切换成编辑态，再用格式按钮'); return; }
    try { host.focus(); } catch (e) {}
    var sel = window.getSelection ? window.getSelection() : null;
    if (cmd === 'table') {
      var tbl = document.createElement('table');
      var tr1 = document.createElement('tr');
      var th1 = document.createElement('th'); th1.textContent = '列 1';
      var th2 = document.createElement('th'); th2.textContent = '列 2';
      tr1.appendChild(th1); tr1.appendChild(th2);
      var tr2 = document.createElement('tr');
      var td1 = document.createElement('td'); td1.innerHTML = '&nbsp;';
      var td2 = document.createElement('td'); td2.innerHTML = '&nbsp;';
      tr2.appendChild(td1); tr2.appendChild(td2);
      tbl.appendChild(tr1); tbl.appendChild(tr2);
      var placed = false;
      if (sel && sel.rangeCount) {
        var range = sel.getRangeAt(0);
        if (host.contains(range.startContainer)) { range.deleteContents(); range.insertNode(tbl); placed = true; }
      }
      if (!placed) host.appendChild(tbl);
      toast('已在光标处插入 2×2 表格，单元格可直接填写');
      return;
    }
    if (cmd === 'plain') {
      host.innerHTML = zoRichEscape((host.innerText || '')).replace(/\n/g, '<br>');
      toast('本区块格式已清除（内容保留为纯文本）');
      return;
    }
    try {
      if (cmd === 'h3') document.execCommand('formatBlock', false, 'h3');
      else if (cmd === 'bold') document.execCommand('bold', false, null);
      else if (cmd === 'ul') document.execCommand('insertUnorderedList', false, null);
    } catch (e) { console.error(e); }
  }
  /* ---------- 批次二十八（BUG-094）结束 ---------- */

  function fillBlock(sectionSel, block, opts) {
    var sec = typeof sectionSel === 'string' ? q(sectionSel) : sectionSel;
    if (!sec) return;
    /* 批次四十一（BUG-135）：每次重绘先清掉上轮的来源页码标记/输入行 */
    try { zoB135Clear(sec); } catch (e) { console.error(e); }
    var titleEl = q('.knowledge-block .block-head h2', sec) || q('h2', q('.block-head', sec));
    if (opts && opts.title && titleEl) titleEl.textContent = opts.title;
    if (!block) {
      /* BUG-033：没有区块时也允许空态区块留在页面上（「我的回答/结论」首次录入走这里，
         保存时按 data-new-type 调 fn_block_create 建区块；其余区块沿用隐藏） */
      if (!(opts && opts.emptyOnMissing)) {
        sec.hidden = true;
        /* 换节点后隐藏区块必须解绑上一节点的区块标识：否则保存会把旧节点内容写回旧区块（跨节点串写） */
        var staleHost = q('.block-content', sec) || q('.compare-wrap', sec);
        if (staleHost) {
          staleHost.innerHTML = '';
          delete staleHost.dataset.blockId;
          delete staleHost.dataset.newType;
          delete staleHost.dataset.newTitle;
        }
        delete sec.dataset.blockId;  /* 批次四十九：section 上的标识同步解绑 */
        return;
      }
      sec.hidden = false;
      var emptyHost = q('.block-content', sec) || q('.compare-wrap', sec);
      if (emptyHost) {
        emptyHost.innerHTML = '';
        delete emptyHost.dataset.blockId;
        emptyHost.dataset.newType = (opts && opts.type) || '';
        emptyHost.dataset.newTitle = (opts && opts.title) || '';
      }
      delete sec.dataset.blockId;  /* 批次四十九：空态区块 section 不留旧标识 */
      return;
    }
    sec.hidden = false;
    /* 批次四十九（Batch B / IT-02~12）：区块标识同步绑到 section 上——
       模块层选择器是 .knowledge-block[data-block-id]，此前只绑 .block-content 导致五个 B 模块全部空转 */
    sec.dataset.blockId = block.id;
    var content = q('#understandingContent', sec) || q('.block-content', sec) || q('.compare-wrap', sec);
    if (!content) return;
    var sensitive = !!block.is_sensitive;
    var raw = (block.content == null ? (block.content_masked || '') : block.content);
    if (sensitive && block.content == null) {
      /* BUG-039：遮罩只是显示层的占位，功能不能陪着一起阉割——容器照样要绑区块标识，
         批量保存才定位得到这一块；data-zf-masked 标明「此刻容器里是占位、不是正文」，
         编辑态与保存逻辑据此区分处理，避免把占位文案当成正文提交 */
      content.dataset.blockId = block.id;
      content.dataset.zfMasked = '1';
      delete content.dataset.newType;
      delete content.dataset.newTitle;
      content.innerHTML = '';
      var mask = document.createElement('div');
      mask.className = 'zf-mask';
      mask.innerHTML = '<span class="lock-label"><svg><use href="#i-lock"/></svg>敏感内容已遮罩</span>' +
        '<p>默认隐藏，揭示会记录审计并自动重新遮罩。</p>' +
        '<button class="btn btn-sm btn-primary" data-zf-reveal="' + block.id + '"><span>本次揭示</span></button>';
      content.appendChild(mask);
      try { zoB135Paint(sec, block); } catch (e) { console.error(e); }
      return;
    }
    /* BUG-031 前置：区块标识必须绑到内容容器上，编辑保存才能定位到具体区块
       （此前 data-block-id 从未写入，保存按钮实际是空转） */
    content.dataset.blockId = block.id;
    delete content.dataset.zfMasked;
    delete content.dataset.newType;
    delete content.dataset.newTitle;
    content.innerHTML = '';
    /* BUG-094：结构化内容（标题/加粗/列表/表格）按白名单重建 DOM；纯文本仍逐行套 <p>。
       第二路 zoMdRender 接住「保存时是纯文本、但正文本身是 markdown 表格/列表/标题」的情况 —— 阅读面不再把表格当文本。 */
    if (!zoRichRender(raw, content) && !zoMdRender(raw, content)) paras(raw).forEach(function (p) {
      var el = document.createElement('p'); el.textContent = p; content.appendChild(el);
    });
    if (sensitive) {
      var tag = document.createElement('div');
      tag.className = 'source-row';
      tag.innerHTML = '<span class="badge red">敏感内容 · 本次可见</span>';
      content.appendChild(tag);
      armMask(block.id, content, block);
    }
    /* 批次四十一（BUG-135）：阅读态挂只读「来源页码 P.x」标记（在 .block-content 之外） */
    try { zoB135Paint(sec, block); } catch (e) { console.error(e); }
  }
  function armMask(blockId, contentEl, block) {
    if (maskTimers[blockId]) clearTimeout(maskTimers[blockId]);
    maskTimers[blockId] = setTimeout(function () {
      /* 到期重新遮罩：直接落回区块内容容器，并把「此刻是占位」标回去（BUG-039） */
      var box = (contentEl.closest && contentEl.closest('.block-content')) || contentEl;
      box.dataset.zfMasked = '1';
      box.innerHTML = '';
      var mask = document.createElement('div');
      mask.className = 'zf-mask';
      mask.innerHTML = '<span class="lock-label"><svg><use href="#i-lock"/></svg>敏感内容已重新遮罩</span>' +
        '<p>临时揭示已到期，刷新或再次点击可重新揭示。</p>' +
        '<button class="btn btn-sm" data-zf-reveal="' + blockId + '"><span>本次揭示</span></button>';
      box.appendChild(mask);
    }, 60000);
  }
  function blockLabel(blockId) {
    var all = [];
    Object.keys(D.blocks || {}).forEach(function (k) { all = all.concat(D.blocks[k] || []); });
    var b = all.filter(function (x) { return x.id === blockId; })[0];
    return b ? (b.title || b.type || '未命名区块') : '未命名区块';
  }
  function blockByType(nodeId, type) {
    return (D.blocks[nodeId] || []).filter(function (b) { return b.type === type; })[0];
  }
  /* BUG-050：M3-F05~F08 单字段区块类型——同一节点每类只允许一条；
     历史上已存多条时既不静默隐藏，也不让再新增第二条 */
  var SINGLE_FIELD_TYPES = ['原大纲', '我的理解', '易混淆', '易混淆 / 对比', '例子与案例', '回答结论'];
  function normBlockType(t) { return t === '易混淆' ? '易混淆 / 对比' : (t || ''); }
  function sameTypeBlocks(nodeId, type) {
    var nt = normBlockType(type);
    return (D.blocks[nodeId] || []).filter(function (b) { return normBlockType(b.type) === nt; });
  }
  function isSingleFieldType(type) { return SINGLE_FIELD_TYPES.indexOf(normBlockType(type)) >= 0; }
  /* 返回 true = 已被前置拦下（同类型已有区块，不再建第二条） */
  function blockSingleFieldDuplicate(nodeId, type) {
    if (!isSingleFieldType(type)) return false;
    if (!sameTypeBlocks(nodeId, type).length) return false;
    toast('该类型仅支持一条：' + normBlockType(type) + ' 已有区块，请在原区块上继续编辑，不再新建第二条');
    return true;
  }
  /* 历史遗留的多条同类型区块：在区块头下方明示，别再「存进去却不显示」 */
  function noteSingleFieldDupes(n) {
    qa('#page-knowledge .zf-dup-note').forEach(function (x) { x.remove(); });
    var map = { '原大纲': '#block-original', '我的理解': '#block-understanding', '易混淆 / 对比': '#block-compare',
                '例子与案例': '#block-case', '回答结论': '#block-answer' };
    Object.keys(map).forEach(function (key) {
      var sec = q(map[key]); if (!sec) return;
      var same = sameTypeBlocks(n.id, key);
      if (same.length < 2) return;
      var head = q('.block-head', sec); if (!head || !head.parentNode) return;
      var note = document.createElement('div');
      note.className = 'position-note zf-dup-note';
      note.innerHTML = '<strong>该类型仅支持一条</strong> 当前检测到 ' + same.length + ' 条「' + key +
        '」区块，本页只展示第一条，其余 ' + (same.length - 1) + ' 条不会显示——请合并到首条或删除多余区块。';
      head.parentNode.insertBefore(note, head.nextSibling);
    });
  }
  /* BUG-049：原大纲「解锁编辑」必须是真解锁——解除 locked、容器转可编辑、并纳入批量保存 */
  var origUnlocked = false, origNodeId = null, importConfirmArmed = false, importBusy = false;
  function origSection() { return q('#block-original'); }
  function origHost() { var s = origSection(); return s ? (q('.block-content', s) || q('.compare-wrap', s)) : null; }
  function origLockBtn() {
    var sec = origSection(); if (!sec) return null;
    return q('.block-head [aria-label="解锁编辑"]', sec) || q('.block-head [aria-label="锁定原大纲"]', sec) ||
      q('.block-head .block-actions .icon-btn:nth-of-type(2)', sec);
  }
  function applyOrigLock() {
    var sec = origSection(), host = origHost(), btn = origLockBtn();
    if (!sec || !host) return;
    sec.classList.toggle('locked', !origUnlocked);
    host.contentEditable = origUnlocked ? 'true' : 'false';
    if (origUnlocked) host.classList.add('editable'); else host.classList.remove('editable');
    var label = q('.block-head .lock-label', sec);
    if (label) label.innerHTML = '<svg><use href="#i-lock"/></svg>' + (origUnlocked ? '已解锁编辑' : '只读保护');
    if (btn) {
      btn.removeAttribute('data-toast');
      btn.setAttribute('aria-label', origUnlocked ? '锁定原大纲' : '解锁编辑');
      btn.classList.toggle('active', origUnlocked);
    }
  }
  function toggleOrigLock() {
    var host = origHost(); if (!host) return;
    if (!origUnlocked) {
      origUnlocked = true; applyOrigLock();
      try { host.focus(); } catch (e) {}
      toast('原大纲已解锁，可直接编辑；改完点「保存」写入，再点一次锁图标可重新锁定');
      return;
    }
    var n = nodeById(current.nodeId), b = n ? blockByType(n.id, '原大纲') : null;
    var nowText = zoRichNorm(zoRichDump(host));
    var oldText = zoRichNorm(b && b.content);
    if (b && nowText && nowText !== oldText) {
      API.saveBlock(b.id, zoRichDump(host), null).then(function () {
        origUnlocked = false;
        return loadAll().then(renderAll);
      }).then(function () { toast('原大纲改动已保存，并重新锁定'); }).catch(fail);
      return;
    }
    origUnlocked = false; applyOrigLock(); renderKnowledge();
    toast(nowText ? '已重新锁定原大纲（内容无改动）' : '已重新锁定原大纲（空内容未写入）');
  }
  /* BUG-030：新建节点弹窗的骨架是真实副作用（M3-F14），下拉文案 → 后端骨架键 */
  function skeletonKeyOf(text) {
    if (/^概念卡/.test(text)) return 'concept';
    if (/^方法卡/.test(text)) return 'method';
    if (/^项目卡/.test(text)) return 'project';
    if (/^对比卡/.test(text)) return 'compare';
    return 'blank';
  }
  /* BUG-033：M3-F08「我的回答/结论」在冻结页面里没有区块，运行时补一个（不改 index.html） */
  function ensureAnswerSection() {
    if (q('#block-answer')) return;
    var anchor = q('#block-case');
    if (!anchor || !anchor.parentNode) return;
    var sec = document.createElement('section');
    sec.className = 'knowledge-block';
    sec.id = 'block-answer';
    sec.innerHTML = '<div class="block-head"><div class="block-head-icon"><svg><use href="#i-chat"/></svg></div>' +
      '<h2>我的回答/结论</h2><small>个人沉淀区</small>' +
      '<div class="block-actions"><button class="icon-btn small" data-copy="block-answer" aria-label="复制区块引用"><svg><use href="#i-copy"/></svg></button></div></div>' +
      '<div class="block-content editable" id="answerContent"></div>';
    anchor.parentNode.insertBefore(sec, anchor.nextSibling);
  }
  /* 批次三三六（BUG-277）：切模块时同步复位正文节点——取新模块首节点；空模块清空走空态。
     renderKnowledge 头部另有模块归属校验兜底（nodeId 残留旧模块节点时回落首节点），双保险。 */
  function zoResetNodeToModule() {
    var first = moduleNodes(current.moduleId)[0];
    current.nodeId = first ? first.id : null;
  }

  /* 批次三三六（BUG-277）：空模块（0 节点）正文空态——旧实现 `if (!n) return;` 把上一节点
     的标题/模块名/区块原样留在页面上（旧区块 visible=true、旧标题完整复现）。这里把
     renderKnowledge 触碰过的全部宿主清一遍：标题五件套、五个固定区块（隐藏并解绑
     data-block-id，防止旧标识把保存写进旧区块）、自定义区、来源分区、来源资料、复习面板、
     M7 节点组、待确认行、关联网格。 */
  function renderKnowledgeEmptyState() {
    var mod = (D.modules || []).filter(function (m) { return m.module_id === current.moduleId; })[0] || null;
    var page = q('#page-knowledge');
    set(page, '#nodeTitle', mod ? ('「' + mod.name + '」暂无节点') : '尚无内容');
    set(page, '#nodeDesc', mod ? '该模块还没有节点，先建节点再整理。' : '—');
    set(page, '#nodeModuleName', (mod && mod.name) || '—');
    set(page, '#nodeModuleIntro', (mod && mod.intro) || '尚未填写模块说明。');
    var cEl = q('#nodeModuleCount'); if (cEl) cEl.textContent = '0';
    var dEl = q('#nodeModuleDone'); if (dEl) dEl.textContent = '0%';
    var bc = q('#page-knowledge .breadcrumb'); if (bc) bc.innerHTML = '';
    var meta = q('#page-knowledge .node-meta .badge'); if (meta) meta.textContent = '';
    var srcRow = q('#nodeSourceRow'); if (srcRow) { srcRow.hidden = true; set(srcRow, '#nodeUpdatedAt', ''); }
    var metaBox = q('#page-knowledge .node-meta');
    if (metaBox) {
      qa('.badge.red.conflict', metaBox).forEach(function (x) { x.remove(); });
      qa('.tag', metaBox).forEach(function (t) { t.remove(); });
    }
    var org = q('#organizeStatus'); if (org) org.value = '未整理';
    var mas = q('.status-select.mastery'); if (mas) mas.value = '未学';
    renderTree();
    var pb = q('#nodePrevBtn'), nb = q('#nodeNextBtn');
    if (pb) { pb.disabled = true; pb.dataset.jumpNode = ''; set(pb, 'span', '← 上一节'); }
    if (nb) { nb.disabled = true; nb.dataset.jumpNode = ''; set(nb, 'span', '下一节'); }
    /* 五个固定区块隐藏并解绑旧节点区块标识（fillBlock(null) 的非空态分支即做此事） */
    fillBlock('#block-original', null, {});
    fillBlock('#block-understanding', null, {});
    fillBlock('#block-compare', null, {});
    fillBlock('#block-case', null, {});
    fillBlock('#block-answer', null, {});
    var customHost = q('#block-custom');
    if (customHost) {
      qa('#page-knowledge .knowledge-block.custom-extra').forEach(function (x) { x.remove(); });
      customHost.hidden = true;
    }
    try { zoSrcPartitionRender(null); } catch (e) { console.error(e); }
    var nmHost = q('#zfNodeMaterials .zf-nm-list');
    if (nmHost) { nmHost.innerHTML = ''; var nmCnt = q('#zfNodeMaterials .zf-nm-count'); if (nmCnt) nmCnt.textContent = '0 条'; }
    var rvPanel = q('#zfReviewPanel'); if (rvPanel && rvPanel.parentNode) rvPanel.parentNode.removeChild(rvPanel);
    var m7grp = q('#zoM7NodeGroup'); if (m7grp && m7grp.parentNode) m7grp.parentNode.removeChild(m7grp);
    qa('#block-pending .question-item, #block-pending .zf-b336-qb').forEach(function (x) { x.remove(); });
    var pbadge = q('#block-pending .block-head .badge'); if (pbadge) pbadge.textContent = '0 条';
    var relHost = q('#block-relations');
    if (relHost) {
      var oldNote = q('.cycle-note', relHost); if (oldNote) oldNote.remove();
      var rgrid = q('.relation-grid', relHost); if (rgrid) rgrid.innerHTML = '';
    }
  }

  function renderKnowledge() {
    var n = nodeById(current.nodeId);
    /* 批次三三六（BUG-277）：模块归属校验——nodeId 存在但已不属于当前模块（切模块入口
       残留旧节点）时回落本模块首节点，与入口 zoResetNodeToModule 双保险；空模块走空态。 */
    if (n && n.module_id !== current.moduleId) n = null;
    if (!n) { var first = moduleNodes(current.moduleId)[0]; if (first) { current.nodeId = first.id; n = first; } }
    if (!n) { current.nodeId = null; renderKnowledgeEmptyState(); return; } /* 空态同步清 nodeId：防残留他模块节点 Id 挂在 current 上 */
    current.nodeId = n.id;
    set(q('#page-knowledge'), '#nodeTitle', n.title);
    set(q('#page-knowledge'), '#nodeDesc', n.bookmark_note || '尚未填写');
    var mod = D.modules.filter(function (m) { return m.module_id === n.module_id; })[0] || {};
    set(q('#page-knowledge'), '#nodeModuleName', mod.name || n.module_name || '—');
    set(q('#page-knowledge'), '#nodeModuleIntro', mod.intro || '尚未填写模块说明。');
    var mnodes = moduleNodes(n.module_id);
    var cEl = q('#nodeModuleCount'); if (cEl) cEl.textContent = String(mnodes.length);
    var dEl = q('#nodeModuleDone'); if (dEl) dEl.textContent = pct(mnodes.filter(function (x) { return x.status === '已整理'; }).length, mnodes.length) + '%';
    var bc = q('#page-knowledge .breadcrumb');
    if (bc) {
      bc.innerHTML = '';
      /* BUG-090：面包屑只由结构祖先链（parent_id）派生 —— 与目录树一致（M3-F01）；
         n.path 是后端派生的同义结果，祖先链取不到时才回退到它，
         绝不把用户写的「位置说明」当路径显示（旧手工建节点把用户文本写进了 path） */
      var chain = pathChainOf(n, mnodes);
      /* 模块名优先取模块清单（v_nodes 未必带 module_name），再回退节点自带字段 */
      var crumbs = [mod.name || n.module_name].filter(Boolean);
      if (chain.length) crumbs = crumbs.concat(chain);
      else if (n.path) crumbs.push(n.path);
      if (n.number) crumbs.push(n.number);
      crumbs.forEach(function (t) {
        var s = document.createElement('span'); s.textContent = t; bc.appendChild(s);
      });
    }
    var meta = q('#page-knowledge .node-meta .badge');
    if (meta) meta.textContent = n.number || '';
    // 页头来源行：节点无「AI 整理 / 来源材料」字段，不展示虚构来源；只留真实更新时间，无值整行隐藏
    var srcRow = q('#nodeSourceRow');
    if (srcRow) {
      var stamp = n.updated_at || n.created_at;
      var upd = q('#nodeUpdatedAt', srcRow);
      if (stamp && upd) { upd.textContent = '更新于 ' + when(stamp); srcRow.hidden = false; }
      else { srcRow.hidden = true; if (upd) upd.textContent = ''; }
    }
    // 标签 chip 接 nodes.tags 真实字段，空则不出（不写死 # OEE 之类原型标签）
    var metaBox = q('#page-knowledge .node-meta');
    /* BUG-028：同模块重复编号的历史数据也要可见 → 节点页常驻冲突徽标 */
    if (metaBox) {
      qa('.badge.conflict', metaBox).forEach(function (x) { x.remove(); });
      var dupes = numberConflicts(n);
      if (dupes.length) {
        var cb = document.createElement('span');
        cb.className = 'badge red conflict';
        cb.title = '同模块内以下节点使用同一编号：' + dupes.map(function (x) { return x.title; }).join('、');
        cb.textContent = '匹配键冲突 · 同编号 ' + dupes.length + ' 个';
        metaBox.insertBefore(cb, q('.icon-btn', metaBox) || null);
      }
    }
    if (metaBox) {
      qa('.tag', metaBox).forEach(function (t) { t.remove(); });
      var tagBtn = q('.icon-btn', metaBox);
      (n.tags || []).forEach(function (tg) {
        var chip = document.createElement('span');
        chip.className = 'tag'; chip.textContent = '# ' + tg;
        if (tagBtn) metaBox.insertBefore(chip, tagBtn); else metaBox.appendChild(chip);
      });
    }
    var org = q('#organizeStatus'); if (org) org.value = n.status || '未整理';
    var mas = q('.status-select.mastery'); if (mas) mas.value = n.mastery || '未学';
    renderTree();
    var sibs = mnodes.slice().sort(function (a, b) { return (a.sort_index || 0) - (b.sort_index || 0); });
    var idx = sibs.map(function (x) { return x.id; }).indexOf(n.id);
    var pb = q('#nodePrevBtn'), nb = q('#nodeNextBtn');
    var prev = idx > 0 ? sibs[idx - 1] : null;
    var next = idx >= 0 && idx < sibs.length - 1 ? sibs[idx + 1] : null;
    if (pb) { pb.disabled = !prev; pb.dataset.jumpNode = prev ? prev.id : ''; set(pb, 'span', prev ? ('← ' + (prev.number ? prev.number + ' ' : '') + prev.title) : '← 上一节'); }
    if (nb) { nb.disabled = !next; nb.dataset.jumpNode = next ? next.id : ''; set(nb, 'span', next ? ('下一节：' + (next.number ? next.number + ' ' : '') + next.title + ' →') : '下一节'); }

    var bOrig = blockByType(n.id, '原大纲');
    fillBlock('#block-original', bOrig, { title: (bOrig && bOrig.title) || '原大纲内容' });
    /* BUG-049：换节点即回到「锁定只读」；同一节点内保留用户的解锁态 */
    if (origNodeId !== n.id) { origNodeId = n.id; origUnlocked = false; }
    applyOrigLock();
    var bUnd = blockByType(n.id, '我的理解');
    fillBlock('#block-understanding', bUnd, { title: (bUnd && bUnd.title) || '我的理解' });
    var bCmp = blockByType(n.id, '易混淆') || blockByType(n.id, '易混淆 / 对比');
    fillBlock('#block-compare', bCmp, { title: (bCmp && bCmp.title) || '易混淆 / 对比' });
    var bCase = blockByType(n.id, '例子与案例');
    fillBlock('#block-case', bCase, { title: (bCase && bCase.title) || '例子与案例' });
    /* BUG-033：M3-F08「我的回答/结论」独立区块；没有区块时保留空态，首次录入即建块 */
    ensureAnswerSection();
    fillBlock('#block-answer', blockByType(n.id, '回答结论'),
      { title: '我的回答/结论', type: '回答结论', emptyOnMissing: true });
    var customBlocks = (D.blocks[n.id] || []).filter(function (b) {
      /* 批次二十七（BUG-117）：来源区块有独立分区，不再混进「自定义/AI 整理」通用区 */
      return ['原大纲', '我的理解', '易混淆', '易混淆 / 对比', '例子与案例', '回答结论', '待确认', '来源'].indexOf(b.type) < 0;
    });
    /* BUG-030：骨架会一次带多个自定义区块标题，必须全部渲染，不能只显示第一个 */
    var customHost = q('#block-custom');
    if (customHost) {
      qa('#page-knowledge .knowledge-block.custom-extra').forEach(function (x) { x.remove(); });
      customHost.hidden = false;
      if (!customBlocks.length) customHost.hidden = true;
      else {
        var anchorSec = customHost;
        customBlocks.forEach(function (b, i) {
          var sec = i === 0 ? customHost : customHost.cloneNode(true);
          if (i > 0) {
            sec.id = '';
            sec.classList.add('custom-extra');
            anchorSec.parentNode.insertBefore(sec, anchorSec.nextSibling);
            anchorSec = sec;
          }
          sec.hidden = false;
          qa('.source-row', sec).forEach(function (x) { x.remove(); });
          fillBlock(sec, b, { title: b.title || b.type });
        });
      }
    }
    /* 批次二十七（BUG-117）：来源区块独立分区渲染（SQL #10 未执行时走缺字段兜底） */
    try { zoSrcPartitionRender(n.id); } catch (e) { console.error(e); }
    /* BUG-050：单字段类型若历史上已有多条，明示而不是静默隐藏 */
    noteSingleFieldDupes(n);
    /* 批次三三六（BUG-277 并入观察）：「待确认」类型区块此前不进 DOM——自定义区块过滤表把
       '待确认' 剔除且无专属分区，导入模板 [待确认] 字段的合法落库区块从未渲染（D.blocks 有、
       DOM 无）。这里让它们进 #block-pending 分区：只读展示行（class 用独立 zf-b336-qb，
       不复用 question-item 模板类，避免被下方 pending 渲染当模板/旧行误克隆），计数并入
       分区徽标。行内不提供确认/删除动作——那是 D.pending 条目的能力，区块走区块编辑链。 */
    var zoQB36Sec = q('#block-pending');
    if (zoQB36Sec) {
      qa('.zf-b336-qb', zoQB36Sec).forEach(function (x) { x.remove(); });
      var zoQB36s = (D.blocks[n.id] || []).filter(function (b) { return b.type === '待确认'; });
      /* 行插到分区末尾（模板行被下方 pending 渲染管理，互不干扰） */
      zoQB36s.forEach(function (b) {
        var row = document.createElement('div');
        row.className = 'zf-b336-qb';
        row.style.cssText = 'display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-bottom:1px dashed var(--border)';
        var st = document.createElement('strong');
        st.textContent = (b.title && b.title !== '待确认') ? b.title : '待确认';
        st.style.cssText = 'display:block';
        var raw = (b.content == null ? (b.content_masked || '') : String(b.content));
        var firstLine = raw.split('\n').map(function (s) { return s.trim(); }).filter(Boolean)[0] || '';
        var sm = document.createElement('small');
        sm.style.cssText = 'display:block;color:var(--muted)';
        sm.textContent = (firstLine ? firstLine.slice(0, 160) : '（空区块）') +
          (b.updated_at ? ' · 更新于 ' + when(b.updated_at) : '') + ' · 区块';
        var wrap = document.createElement('div');
        wrap.className = 'question-copy';
        wrap.appendChild(st); wrap.appendChild(sm);
        row.appendChild(wrap);
        zoQB36Sec.appendChild(row);
      });
      var zoQB36Badge = q('.block-head .badge', zoQB36Sec);
      if (zoQB36Badge) {
        var zoQB36Pend = (D.pending || []).filter(function (p) { return p.nodeId === n.id; });
        zoQB36Badge.textContent = (zoQB36Pend.length + zoQB36s.length) + ' 条';
      }
    }
    var pend = q('#block-pending .question-item');
    if (pend) {
      var items = (D.pending || []).filter(function (p) { return p.nodeId === n.id; });
      var host = q('#block-pending');
      var tmplP = pend.cloneNode(true);
      qa('#block-pending .question-item').forEach(function (x) { x.remove(); });
      items.forEach(function (p) {
        var el = tmplP.cloneNode(true);
        set(el, '.question-copy strong', p.text);
        set(el, '.question-copy small', '来源：' + (p.sourceType || 'block') + ' · ' + when(p.createdAt));
        var btn = q('.btn', el);
        if (btn) { btn.textContent = '标记已确认'; btn.dataset.resolvePending = p.id; }
        host.insertBefore(el, q('#block-relations', host) || null);
      });
      var badge = q('#block-pending .block-head .badge');
      /* 批次三三六（BUG-277 并入观察）：徽标计数合并「待确认」类型区块（上方 zf-b336-qb 行） */
      if (badge) badge.textContent = (items.length + (D.blocks[n.id] || []).filter(function (b) { return b.type === '待确认'; }).length) + ' 条';
    }
    /* BUG-029：保存后仍常驻的成环提示——按当前 relations 实时重算，刷新/换页仍在 */
    var relHost = q('#block-relations');
    if (relHost) {
      var oldNote = q('.cycle-note', relHost); if (oldNote) oldNote.remove();
      var cyc = cycleFor(n.id);
      if (cyc) {
        var cn = document.createElement('div');
        cn.className = 'cycle-note';
        cn.textContent = '检测到依赖成环：' + cyc.map(nodeLabel).join(' → ') + '（关联已保存，建议调整其中一条）';
        relHost.insertBefore(cn, q('.relation-grid', relHost) || null);
      }
    }
    var grid = q('#block-relations .relation-grid');
    var card = tmpl(grid);
    if (grid && card) {
      grid.innerHTML = '';
      D.relations.filter(function (r) { return r.from_node === n.id || r.to_node === n.id; }).forEach(function (r) {
        var el = card.cloneNode(true);
        el.dataset.relId = r.id; /* 批次五十二（BUG-151）：编辑入口按 id 找回关系行 */
        /* 批次五十三（BUG-153 / ARCH-14）：卡片可点——点击跳对端节点（data-rel-open 捕获委托，openNode 自带脏检查） */
        el.dataset.relOpen = r.from_node === n.id ? r.to_node : r.from_node;
        var other = r.from_node === n.id ? (r.to_title || r.to_node) : (r.from_title || r.from_node);
        set(el, '.relation-copy strong', other);
        set(el, '.relation-copy small', zoDirPrefix(r) + r.type + ' · ' + (r.note || '双向同步'));
        grid.appendChild(el);
      });
    }
    /* BUG-076：每次按数据重渲染即视为「已落盘状态」，在此打编辑基线快照（离开编辑态不残留脏标记） */
    try { zoEditTakeSnap(); } catch (e) { console.error(e); }
    /* 批次二十三：区块标题右端常驻动作区随本次渲染同步（区块 id 会随节点切换） */
    try { zoBlockAlwaysEnsure(); } catch (e) { console.error(e); }
    /* 批次二十六（BUG-080）：节点页「来源资料」——读 v_node_materials，只放引用不复制正文 */
    try { zoNodeMaterialsRender(n.id); } catch (e) { console.error(e); }
    /* 批次三十六（IT-01 / IT-07）：复习面板随节点重渲染（档位/到期/记录只读展示 + 复习动作） */
    try { zoB36NodePanel(n.id); } catch (e) { console.error(e); }
    /* 批次四十一（M7）：节点页「★ 项目与面试」组随节点重渲染 */
    try { zoM7NodeGroupPaint(); } catch (e) { console.error(e); }
  }


  /* ---------- 关联枢纽 ---------- */
  var GROUP_OF = { '上游依赖': 0, '下游延伸': 1, '对比辨析': 2, '跨模块协同': 2, '矛盾待裁决': 3, '实战案例应用': 4, '面试考察记录': 4 };
  /* ---------- 批次五十三：关联展示三连修（BUG-153/154/148） ---------- */
  /* 六组标题与 index.html 静态顺序一致；不读 h3 文本（入边组 h3 会内嵌计数 small，文本会被污染） */
  var REL_GROUP_TITLES = ['上游依赖', '下游延伸', '跨模块 / 对比', '矛盾待裁决', '项目与面试', '被引用'];
  /* BUG-148（ARCH-06）：空组占位条目——纯展示、不可点；模板由 tmpl() 经 TPL_CACHE 缓存，占位元素不会污染模板 */
  function zoRelEmptyItem(title) {
    var d = document.createElement('div');
    d.className = 'zf-rel-empty';
    d.setAttribute('aria-disabled', 'true');
    d.textContent = '暂无' + (title || '该类型');
    return d;
  }
  /* 运行时样式（index.html 冻结不动）：空态条目 + 可点条目游标 */
  (function () {
    if (q('#zfRel53Style')) return;
    var st = document.createElement('style');
    st.id = 'zfRel53Style';
    st.textContent = '.zf-rel-empty{color:var(--muted);font-size:12px;padding:10px 12px;border:1px dashed var(--line,#e5e7eb);border-radius:10px;cursor:default;}'
      + '.relation-list-item[data-rel-open],.relation-card[data-rel-open]{cursor:pointer;}';
    (document.head || document.documentElement).appendChild(st);
  })();
  /* BUG-153（ARCH-14）：关联条目点击跳对端节点。独立捕获监听、复用 data-rel-open（不走 data-route/data-jump-node）：
     条目内嵌交互控件（mod-it14 的「编辑说明」按钮等）优先——点在控件上既不跳转也不被本监听拦截，
     事件继续冒泡到 mod-it14 自身的监听，两个行为互不吞并。openNode 自带编辑脏检查（BUG-076）。 */
  document.addEventListener('click', function (e) {
    if (GATE.on) return;
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('button,a,input,select,textarea,[contenteditable="true"]')) return;
    var it = t.closest('[data-rel-open]');
    if (!it) return;
    e.preventDefault(); e.stopPropagation();
    var nid = it.getAttribute('data-rel-open');
    var hit = nid && nodeById(nid);
    if (hit) { current.moduleId = hit.module_id; openNode(nid); }
    else toast(ZO_NODE_GONE);
  }, true);
  function renderRelations() {
    var groups = qa('#page-relations .relation-group');
    groups.forEach(function (g, i) {
      var list = q('.relation-list', g);
      var tpl = tmpl(list);
      if (!list || !tpl) return;
      /* BUG-128（QA #418-1）：关联页必须只看「当前节点自己的关系」。旧实现只按关系分组过滤，
         0 关联节点也会把库里其他节点的关系全铺出来。与节点页、入边同一口径：from_node / to_node 命中当前节点。 */
      var rows = D.relations.filter(function (r) {
        /* 批次五十三（BUG-154 / ARCH-13）：有当前节点时类型组只收出边，入边统一归第六组「被引用」——
           同一关系在一页内单处出现；无当前节点（总览视角）时入边组恒空，类型组保持全量不构成重复。 */
        var mine = !current.nodeId || r.from_node === current.nodeId;
        return mine && GROUP_OF[r.type] === i;
      });
      list.innerHTML = '';
      rows.forEach(function (r) {
        var el = tpl.cloneNode(true);
        el.dataset.relId = r.id; /* 批次五十二（BUG-151） */
        /* 批次五十三（BUG-153 / ARCH-14）：点击跳对端节点；剥掉模板自带的 data-route，
           避免外壳通用导航只跳知识页不定位（与「点击不跳转/跳错」同根因） */
        el.dataset.relOpen = (current.nodeId && r.from_node === current.nodeId) ? r.to_node : r.from_node;
        el.removeAttribute('data-route');
        var me = r.from_node === current.nodeId ? r.to_title : r.from_title;
        set(el, 'strong', me || (r.from_node === current.nodeId ? r.to_title : r.from_title));
        set(el, 'p', r.note || '（无说明）');
        set(el, 'small', zoDirPrefix(r) + r.type + ' · ' + when(r.created_at));
        list.appendChild(el);
      });
      /* 批次五十三（BUG-148 / ARCH-06）：空组补「暂无」空态文案，不再只挂计数 0 */
      if (!rows.length) list.appendChild(zoRelEmptyItem(REL_GROUP_TITLES[i] || '该类型'));
      var sm = q('.relation-group-head small', g);
      if (sm) sm.textContent = String(rows.length);
    });
    /* BUG-105（M4-F13）：第六组「↩ 被引用」——index.html 冻结，分组容器与页签位在运行时补齐；
       条目只取「指向当前节点」的入边（to_node === 当前节点 id），与源侧同一行数据、不另造副本 */
    var relRoot = q('#page-relations');
    if (relRoot && groups.length) {
      var g6 = q('#zfRelInbound', relRoot);
      if (!g6) {
        /* 冻结页的第六个 .relation-group 本身就是静态「被引用」组：直接认领。
           旧实现 clone 最后一组再 append，于是「被引用」与「↩ 被引用 0」两组并存、组数变 7。 */
        g6 = groups[groups.length - 1];
        if (!g6) return;
        g6.id = 'zfRelInbound';
        g6.setAttribute('data-zf-rel-inbound', '1');
      }
      var list6 = q('.relation-list', g6);
      if (list6) {
        var tpl6 = tmpl(list6);
        /* 批次五十三（BUG-154 / ARCH-13）：入边只在本组出现；自环（from=to=当前节点）已按出边进类型组，此处排除避免双列 */
        var inbound = current.nodeId ? D.relations.filter(function (r) { return r.to_node === current.nodeId && r.from_node !== current.nodeId; }) : [];
        if (tpl6) {
          list6.innerHTML = '';
          inbound.forEach(function (r) {
            var el6 = tpl6.cloneNode(true);
            el6.dataset.relId = r.id; /* 批次五十二（BUG-151） */
            /* 批次五十三（BUG-153 / ARCH-14）：点击跳来源节点 */
            el6.dataset.relOpen = r.from_node;
            el6.removeAttribute('data-route');
            set(el6, 'strong', r.from_title || '（来源节点）');
            set(el6, 'p', r.note || '（无说明）');
            set(el6, 'small', '← 引自 ' + (r.from_number ? r.from_number + ' ' : '') + (r.from_title || '') + ' · ' + (r.type || '') + ' · ' + when(r.created_at));
            list6.appendChild(el6);
          });
          /* 批次五十三（BUG-148 / ARCH-06）：入边组空态 */
          if (!inbound.length) list6.appendChild(zoRelEmptyItem('被引用'));
        }
        var head6 = q('.relation-group-head', g6);
        if (head6) {
          var h36 = q('h3', head6), sm6 = q('small', head6);
          if (!sm6) sm6 = document.createElement('small');
          if (h36) { h36.textContent = '被引用'; g6.setAttribute('data-zf-rel-inbound-title', '↩ 被引用'); h36.appendChild(sm6); } else { head6.appendChild(sm6); }
          sm6.textContent = String(inbound.length);
        }
      }
      /* 预留「未连接提及」页签位：按验收口径标「即将支持」并禁用 —— 只占位、不可点、不渲染条目（M4-F13③；批345 BUG-291 收口） */
      var tabsHost = q('.subnav', relRoot);
      if (tabsHost && !q('#zfTabUnconnected', relRoot)) {
        /* BUG-105：冻结页的关系页签宿主是 .subnav（不是 .tabs/.tab-nav），旧查找永远落空 → 禁用页签从未渲染 */
        var tabU = document.createElement('button');
        tabU.type = 'button'; tabU.id = 'zfTabUnconnected'; tabU.className = 'subnav-btn';
        tabU.disabled = true; tabU.setAttribute('aria-disabled', 'true'); tabU.setAttribute('data-zf-tab-disabled', '1');
        tabU.innerHTML = '<span>未连接提及（即将支持）</span>';
        tabsHost.appendChild(tabU);
      }
    }
    // 待连接：容器是 section.panel.full-list，标题与条目同在容器内，模板必须取条目本身
    var pendPanel = q('#page-relations [data-tab-panel-id="pending"]');
    var pendHost = pendPanel ? q('.full-list-item', pendPanel) : null;
    if (pendHost) {
      var lt = TPL_CACHE && TPL_CACHE.get(pendPanel) ? TPL_CACHE.get(pendPanel) : pendHost.cloneNode(true);
      if (TPL_CACHE && !TPL_CACHE.get(pendPanel)) TPL_CACHE.set(pendPanel, lt.cloneNode(true));
      var host = pendHost.parentNode;
      qa('.full-list-item', host).forEach(function (el) { host.removeChild(el); });
      D.links.forEach(function (l, i) {
        var el = lt.cloneNode(true);
        set(el, 'strong', l.target_text);
        set(el, '.full-list-copy p', '目标类型：待连接 · 关联类型：' + (l.type || '上游依赖'));
        set(el, '.full-list-meta small', '说明：' + (l.note || '（无）'));
        /* BUG-285（批次327）：待连接行的「创建目标/激活关联」由本函数自己挂好可用态
           （data-zo-create-link / data-zo-activate-link + enabled + 文案）——
           旧实现在这里强制 disabled + 「待接入」，而唯一恢复者 b13Fix 只在 renderAll 里被调度，
           于是任何未补跑 b13Fix 的渲染路径（zoRelHookInit 的 30ms 重渲染 / navigate 包装器 /
           openNodeRaw）都会留下「点不动、点了没反应」的死按钮。
           行下标 i 与 D.links 同序，zoCreateTarget / zoActivate 按下标取链接，对齐不受影响。 */
        var act = qa('.btn', el);
        if (act[0]) { act[0].disabled = false; act[0].dataset.zoCreateLink = String(i); act[0].textContent = '创建目标'; }
        if (act[1]) { act[1].disabled = false; act[1].dataset.zoActivateLink = String(i); act[1].textContent = '激活关联'; }
        host.appendChild(el);
      });
    }
    // 面板徽标与子导航计数改真实值（原型里的静态数字已移除）
    var pendBadge = q('#page-relations [data-tab-panel-id="pending"] .badge.amber');
    if (pendBadge) pendBadge.textContent = String(D.links.length) + ' 条';
    var tabPending = q('#page-relations [data-tab-target="pending"] span');
    if (tabPending) tabPending.textContent = '待连接 ' + D.links.length;
    var tabRepair = q('#page-relations [data-tab-target="repair"] span');
    if (tabRepair) tabRepair.textContent = '待修复' + (D.repairs.length ? ' ' + D.repairs.length : '');
    /* 批次三十二（BUG-125）：待修复清单真渲染——两端标题 / 失效原因 / 剩余天数 + 两个真操作 */
    try { renderRepairs(); } catch (e) { console.error(e); }
    /* BUG-128：过滤后为空即空态（不能留「0 条」却还铺六组空表） */
    try { zoRelEmptyPaint(); } catch (e) { console.error(e); }
  }

  /* BUG-128：当前节点零关系时的空态条（只放在第一组上方，六组共用一条说明） */
  function zoRelEmptyPaint() {
    var root = q('#page-relations');
    if (!root) return;
    var mine = current.nodeId ? D.relations.filter(function (r) {
      return r.from_node === current.nodeId || r.to_node === current.nodeId;
    }) : D.relations;
    var old = q('#zfRelEmpty', root);
    if (mine.length) { if (old && old.parentNode) old.parentNode.removeChild(old); return; }
    if (old) return;
    var box = document.createElement('div');
    box.id = 'zfRelEmpty';
    box.className = 'position-note';
    box.innerHTML = '<span><svg><use href="#i-link"/></svg></span><span><strong>当前节点还没有关联</strong> 这个节点在库里没有任何上下游、对比或协同关系；在节点页的关联区新建一条，这里就会出现。</span>';
    var firstGroup = q('#page-relations .relation-group', root);
    if (firstGroup && firstGroup.parentNode) firstGroup.parentNode.insertBefore(box, firstGroup);
    else root.insertBefore(box, root.children[1] || null);
  }

  /* ---------- BUG-125：关联待修复清单（读 v_relation_repairs） ---------- */
  var REPAIR_REASON = { node_trash: '一端节点已删除', module_delete: '所属模块已删除' };
  function zoRepairDaysLeft(expires_at) {
    if (!expires_at) return null;
    var t = (new Date(expires_at)).getTime();
    if (!isFinite(t)) return null;
    return Math.ceil((t - Date.now()) / 86400000);
  }
  function zoRepairName(r, side) {
    var title = r[side + '_title'] || '（已删除对象）';
    var num = r[side + '_number'];
    return (num ? num + ' ' : '') + title + (r[side + '_deleted_at'] ? '（已删除）' : '');
  }
  function renderRepairs() {
    var panel = q('#page-relations [data-tab-panel-id="repair"]');
    if (!panel) return;
    var badge = q('.badge.red', panel);
    var tbody = q('tbody', panel);
    if (!tbody) return;
    var rows = D.repairs || [];
    if (badge) badge.textContent = String(rows.length) + ' 条';
    /* 模板：从冻结页的静态空态行认领一次（它是 <td colspan=5> 的空态，不带数据列） */
    if (!panel._zfRepairTpl) {
      var tpl = document.createElement('tr');
      tpl.innerHTML = '<td><div class="zf-repair-from"></div></td>' +
        '<td><div class="zf-repair-to"></div></td>' +
        '<td><div class="zf-repair-reason"></div><small class="zf-repair-days"></small></td>' +
        '<td><div class="zf-repair-note"></div></td>' +
        '<td class="zf-repair-ops"></td>';
      panel._zfRepairTpl = tpl;
    }
    tbody.innerHTML = '';
    if (!rows.length) {
      var empty = document.createElement('tr');
      var td = document.createElement('td');
      td.colSpan = 5;
      td.style.cssText = 'text-align:center;color:var(--text-3)';
      td.textContent = D.repairsErr
        ? ('待修复清单暂不可读（执行 SQL #12 后生效）：' + D.repairsErr)
        : '— 暂无失效关联';
      empty.appendChild(td);
      tbody.appendChild(empty);
      return;
    }
    rows.forEach(function (r) {
      var tr = panel._zfRepairTpl.cloneNode(true);
      var f = q('.zf-repair-from', tr), t = q('.zf-repair-to', tr);
      if (f) f.textContent = zoRepairName(r, 'from');
      if (t) t.textContent = zoRepairName(r, 'to');
      var reason = q('.zf-repair-reason', tr);
      if (reason) reason.textContent = REPAIR_REASON[r.invalidated_reason] || (r.invalidated_reason || '失效原因未记录');
      var daysEl = q('.zf-repair-days', tr);
      if (daysEl) {
        var days = zoRepairDaysLeft(r.expires_at);
        daysEl.textContent = days == null ? '保留期限：—'
          : (days > 0 ? '剩余 ' + days + ' 天 · ' + when(r.invalidated_at) + '失效'
            : (days === 0 ? '今天到期' : '已过保留期 ' + (-days) + ' 天'));
      }
      var note = q('.zf-repair-note', tr);
      if (note) note.textContent = (r.type || '关联') + ' · ' + (r.note || '（无说明）');
      var ops = q('.zf-repair-ops', tr);
      if (ops) {
        ops.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap';
        var btnR = document.createElement('button');
        btnR.type = 'button'; btnR.className = 'btn btn-sm'; btnR.textContent = '重指向到…';
        btnR.setAttribute('data-repair-repoint', String(r.relation_id));
        ops.appendChild(btnR);
        var btnV = document.createElement('button');
        btnV.type = 'button'; btnV.className = 'btn btn-sm'; btnV.textContent = '恢复';
        btnV.setAttribute('data-repair-revive', String(r.relation_id));
        var bothActive = (r.both_active === true) || (r.repair_status === 'ready_to_revive');
        if (!bothActive) {
          btnV.disabled = true;
          btnV.setAttribute('aria-disabled', 'true');
          btnV.title = '两端节点都恢复后才能恢复关联';
        }
        ops.appendChild(btnV);
      }
      tbody.appendChild(tr);
    });
  }
  /* 「重指向到…」：行下方展开目标选择器（活跃节点，排除源节点），确认后才调 fn_relation_repoint */
  function zoRepairPicker(row, id) {
    if (!row) return;
    if (row._zfPick && row._zfPick.parentNode) { row._zfPick.parentNode.removeChild(row._zfPick); row._zfPick = null; return; }
    var me = (D.repairs || []).filter(function (x) { return String(x.relation_id) === String(id); })[0] || {};
    var pick = document.createElement('tr');
    var td = document.createElement('td');
    td.colSpan = 5;
    td.style.cssText = 'background:var(--surface-2);padding:10px 12px;font-size:12px';
    var lab = document.createElement('span');
    lab.textContent = '重指向目标：';
    lab.style.cssText = 'margin-right:8px;color:var(--muted)';
    td.appendChild(lab);
    var sel = document.createElement('select');
    sel.className = 'zf-repair-target';
    sel.style.cssText = 'min-width:220px;max-width:60%;margin-right:8px';
    var opts = (D.active || []).filter(function (n) { return String(n.id) !== String(me.from_node); });
    opts.forEach(function (n) {
      var o = document.createElement('option');
      o.value = n.id;
      o.textContent = (n.number ? n.number + ' ' : '') + n.title;
      sel.appendChild(o);
    });
    td.appendChild(sel);
    if (!opts.length) {
      sel.disabled = true;
      var hint = document.createElement('small');
      hint.textContent = '没有可选的活跃目标节点；请先恢复节点或新建目标。';
      hint.style.cssText = 'color:var(--muted);margin-right:8px';
      td.appendChild(hint);
    }
    var okB = document.createElement('button');
    okB.type = 'button'; okB.className = 'btn btn-sm btn-primary'; okB.textContent = '确认重指向';
    okB.setAttribute('data-repair-pick-confirm', String(id));
    if (!opts.length) okB.disabled = true;
    var cancelB = document.createElement('button');
    cancelB.type = 'button'; cancelB.className = 'btn btn-sm'; cancelB.textContent = '取消';
    cancelB.setAttribute('data-repair-pick-cancel', '1');
    td.appendChild(okB); td.appendChild(cancelB);
    pick.appendChild(td);
    if (row.parentNode) row.parentNode.insertBefore(pick, row.nextSibling);
    row._zfPick = pick;
  }

  /* ---------- 待确认清单 ---------- */
  var SRC_LABEL = { block: '节点区块', status: '状态位', inbox: '收件箱' };
  function renderPending() {
    var host = q('#pendingFullList');
    var tpl = tmpl(host);
    if (!host || !tpl) return;
    host.innerHTML = '';
    D.pending.forEach(function (p, i) {
      var el = tpl.cloneNode(true);
      el.dataset.pendingType = p.sourceType === 'status' ? 'status' : p.sourceType === 'inbox' ? 'inbox' : 'node';
      set(el, '.pending-num span', String(i + 1));
      set(el, '.full-list-copy strong', p.text);
      set(el, '.full-list-copy p', '来源：' + (p.nodeTitle || '收件箱') + (p.nodeNumber ? '（' + p.nodeNumber + '）' : '') + ' · ' + when(p.createdAt));
      var meta = q('.full-list-meta', el);
      if (meta) {
        meta.innerHTML = '<span class="badge amber"></span><span class="tag"></span><small></small>';
        set(meta, '.badge', p.sourceType === 'status' ? '来源待核实' : '待确认');
        set(meta, '.tag', SRC_LABEL[p.sourceType] || '节点区块');
        set(meta, 'small', p.nodeTitle || '收件箱');
      }
      var btns = qa('.btn', el);
      if (btns[0]) { btns[0].textContent = '跳回出处'; btns[0].dataset.jumpNode = p.nodeId || ''; }
      if (btns[1]) { btns[1].textContent = '标记已确认'; btns[1].dataset.resolvePending = p.id; }
      /* 批次三十（BUG-121）：待确认条目删除入口，与收件箱共用同一支 fn_pending_delete */
      if (btns[1]) {
        var delp = btns[1].cloneNode(true);
        delp.textContent = '删除';
        delete delp.dataset.resolvePending;
        delete delp.dataset.route;
        delp.dataset.deletePending = p.id;
        delp.setAttribute('aria-label', '删除该待确认条目');
        btns[1].parentNode.appendChild(delp);
      }
      if (p.sourceNote) {
        var sn = q('.full-list-copy p', el);
        if (sn) sn.textContent += ' ｜ 来源备注：' + p.sourceNote;
      }
      host.appendChild(el);
    });
    try { zoRenderDeleted(); } catch (e) { console.error(e); }
    qa('#pendingFilters .chip').forEach(function (chip) {
      var f = chip.dataset.pendingFilter || 'all';
      if (f === 'all') chip.textContent = '全部 ' + D.pending.length;
      else {
        var map = { node: 'block', status: 'status', inbox: 'inbox' };
        var k = map[f] || f;
        chip.textContent = SRC_LABEL[k] + ' ' + D.pending.filter(function (p) { return p.sourceType === k; }).length;
      }
    });
  }

  /* ---------- 快照与状态流水 ---------- */
  function renderSnapshots() {
    var host = q('#snapshotList');
    var tpl = tmpl(host);
    if (host && tpl) {
      host.innerHTML = '';
      if (!D.versions.length) {
        var note = document.createElement('div');
        note.className = 'position-note';
        note.innerHTML = '<span><svg><use href="#i-clock"/></svg></span><span><strong>尚无快照</strong> 保存进度快照后，这里按里程碑列出，只保留标题与编号，不含正文。</span>';
        host.appendChild(note);
      }
      D.versions.forEach(function (v) {
        var el = tpl.cloneNode(true);
        set(el, '.snapshot-head h3', v.label || '进度快照');
        set(el, '.snapshot-head p', when(v.created_at) + ' · ' + (v.kind || 'manual'));
        set(el, '.snapshot-bookmark span', '节点 ' + (v.node_count == null ? '—' : v.node_count) + ' · 区块 ' + (v.block_count == null ? '—' : v.block_count));
        /* BUG-108（M5-F09）：快照卡给「当时是哪些节点」入口，点开走只读回看（含已删标注） */
        var openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'btn btn-sm zf-snap-open';
        openBtn.setAttribute('data-zf-snap-open', v.id || '');
        openBtn.style.cssText = 'margin-top:8px';
        openBtn.textContent = '查看当时节点（只读）';
        el.appendChild(openBtn);
        host.appendChild(el);
      });
    }
    var flow = qa('#page-snapshots .event-row');
    var first = flow[0];
    if (first) {
      var t = first.cloneNode(true);
      var wrap = first.parentNode;
      flow.forEach(function (x) { x.remove(); });
      /* BUG-156（ARCH-24）：流水只保留状态事件——relation_create / node_open 等非状态事件
         不再混入（完整审计仍在事件表与首页最近动态），不再回落成原始 UUID+英文动作码 */
      var svs = (D.events || []).filter(zoIsStatusEvent).slice(0, 12);
      if (!svs.length) {
        var noFlow = document.createElement('div');
        noFlow.className = 'position-note';
        noFlow.id = 'zfFlowEmpty';
        noFlow.innerHTML = '<span><svg><use href="#i-clock"/></svg></span><span><strong>暂无状态变更记录</strong> 节点整理状态的每次变更（含旧值 → 新值）都会记入本流水；写入、打开等其它事件不在此展示。</span>';
        wrap.appendChild(noFlow);
      }
      svs.forEach(function (ev) {
        var el = t.cloneNode(true);
        set(el, '.event-time', when(ev.created_at));
        set(el, '.event-copy strong', evLabel(ev));
        set(el, '.event-copy small', '来源：' + (ev.object_type || '') + ' · 备注：' + (ev.action || ''));
        wrap.appendChild(el);
      });
    }
    var rows = qa('#page-snapshots .distribution-row');
    var sc = (D.stats && D.stats.statusCounts) || {};
    var total = (D.stats && D.stats.nodes) || 0;
    rows.forEach(function (r) {
      var label = q('span', r); var num = r.lastElementChild;
      if (!num || num.tagName !== 'SPAN') num = qa('span', r)[2];
      if (!label || !num) return;
      var v = sc[label.textContent.trim()] || 0;
      num.textContent = String(v);
      var bar = q('.progress span', r); if (bar) bar.style.width = pct(v, total) + '%';
    });
  }

  /* ---------- 收件箱与资料 ---------- */
  /* ---------- 批次十九：当前位置统一口径 = 书签节点 ---------- */
  /* 首页取「bookmark_note 非空」的节点中最近更新的一条（全局口径）；没有则返回 null。
     BUG-143（PM-35）：传入 moduleId 时只认本模块的书签（模块页隔离，空模块不再显示别模块的书签） */
  function zfBookmarkNode(moduleId) {
    var list = (D.active || []).filter(function (n) { return n && String(n.bookmark_note || '').trim(); });
    if (moduleId) list = list.filter(function (n) { return n.module_id === moduleId; });
    if (!list.length) return null;
    list.sort(function (a, b) { return String(b.updated_at || '').localeCompare(String(a.updated_at || '')); });
    return list[0];
  }
  /* 把「直达书签节点」的点击语义挂到元素上；id 为空即摘掉，绝不残留假跳转 */
  function zfBookmarkBindOpen(el, id) {
    if (!el) return;
    if (id) {
      el.setAttribute('data-zf-bookmark-open', id);
      el.setAttribute('role', 'button');
      el.style.cursor = 'pointer';
      el.style.textDecoration = 'underline';
      el.style.textUnderlineOffset = '2px';
    } else {
      el.removeAttribute('data-zf-bookmark-open');
      el.removeAttribute('role');
      el.style.cursor = '';
      el.style.textDecoration = '';
      el.style.textUnderlineOffset = '';
    }
  }

  /* ---------- 批次十九：收件箱按真实日期分桶 + 分组/平铺切换 ---------- */
  var zoInboxMode = 'group';           /* group | flat */
  var zoInboxGroupTpl = null;          /* 组容器模板（id 全部剥离） */
  var zoInboxItemTpl = null;           /* 条目模板 */
  function zoInboxKey(v) {             /* created_at → 本地日期键 yyyy-mm-dd，取不到给空串 */
    if (!v) return '';
    var d = new Date(v);
    if (isNaN(d.getTime())) return '';
    var m = d.getMonth() + 1, dd = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (dd < 10 ? '0' : '') + dd;
  }
  function zoInboxDay(key) {           /* 组头主标题：今天 / 昨天 / 12 月 4 日 */
    if (!key) return '日期未知';
    var now = new Date();
    var today = zoInboxKey(now);
    var yest = zoInboxKey(new Date(now.getTime() - 86400000));
    if (key === today) return '今天';
    if (key === yest) return '昨天';
    var p = key.split('-');
    return Number(p[1]) + ' 月 ' + Number(p[2]) + ' 日';
  }
  function zoInboxFull(key) {          /* 组头副标题：始终写完整真实日期，不再假定「今天」 */
    if (!key) return '无创建时间';
    var p = key.split('-');
    return p[0] + ' 年 ' + Number(p[1]) + ' 月 ' + Number(p[2]) + ' 日';
  }
  /* BUG-119：静态模板节点带 data-zf-tpl，样式表 [data-zf-tpl]{display:none!important}
     会把每一份克隆出来的行一起藏掉（收件箱有分组没明细）。克隆后必须逐层剥离，
     根节点与所有后代都要剥，否则分组头/条目各层任一残留仍然不可见。 */
  function zoStripTpl(node) {
    if (!node) return node;
    if (node.removeAttribute) node.removeAttribute('data-zf-tpl');
    qa('[data-zf-tpl]', node).forEach(function (x) { x.removeAttribute('data-zf-tpl'); });
    return node;
  }
  function zoInboxEnsureTpl() {
    if (zoInboxGroupTpl && zoInboxItemTpl) return true;
    var g = q('#inboxView #todayGroup') || q('#inboxView .date-group');
    if (!g) return false;
    var it = q('.inbox-item', g);
    zoInboxItemTpl = it ? zoStripTpl(it.cloneNode(true)) : null;
    var cp = zoStripTpl(g.cloneNode(true));
    cp.removeAttribute('id');
    qa('[id]', cp).forEach(function (x) { x.removeAttribute('id'); });
    var box = q('.date-items', cp);
    if (box) box.innerHTML = '';
    zoInboxGroupTpl = cp;
    return !!zoInboxItemTpl;
  }
  function zoInboxSection(label, sub, items, isFirst) {
    var sec = zoInboxGroupTpl.cloneNode(true);
    var hd = q('.date-head', sec);
    if (hd) {
      var st = q('strong', hd); if (st) st.textContent = label;
      var sp = q('span', hd); if (sp) sp.textContent = sub;
      var bd = q('.badge', hd); if (bd) bd.textContent = items.length + ' 条';
    }
    var box = q('.date-items', sec);
    if (box) {
      box.innerHTML = '';
      items.forEach(function (p) {
        var el = zoInboxItemTpl.cloneNode(true);
        set(el, 'p', p.text);
        var meta = q('.inbox-item-meta', el);
        if (meta) meta.innerHTML = '<span><svg><use href="#i-clock"/></svg>' + when(p.createdAt) + '</span><span><svg><use href="#i-note"/></svg>收件箱</span>';
        var btn = q('.inbox-actions .btn', el);
        if (btn) btn.dataset.resolvePending = p.id;
        /* 批次三十（BUG-120）：收件箱条目删除——接管 index.html 里的 data-toast 占位按钮 */
        var del = q('.inbox-actions .icon-btn', el);
        if (del) {
          del.removeAttribute('data-toast');
          del.dataset.deletePending = p.id;
          del.setAttribute('aria-label', '删除该收件箱条目');
        }
        if (p.sourceNote && meta) {
          var nsp = document.createElement('span');
          nsp.textContent = '来源备注：' + p.sourceNote;
          meta.appendChild(nsp);
        }
        box.appendChild(el);
      });
    }
    /* 第一组保留 index.html 里的既有 id，兼容仍指向 #todayItems / #todayCount 的旧路径 */
    if (isFirst) {
      sec.id = 'todayGroup';
      if (hd) hd.removeAttribute('id');
      var sp2 = hd ? q('span', hd) : null; if (sp2) sp2.id = 'todayDate';
      var bd2 = hd ? q('.badge', hd) : null; if (bd2) bd2.id = 'todayCount';
      if (box) box.id = 'todayItems';
    }
    return sec;
  }
  /* 冻结的 index.html 里 <aside class="side-stack">（含 #inboxBigCount / #inboxProgress）
     被畸形标签套进了 #todayGroup 内部；重绘分组前必须先把它搬回 .inbox-layout 作为第二列，
     否则会被当成旧分组一起删除。分组本身统一放进 #zfInboxList 容器，切换时只清容器。 */
  var zoInboxBox = null;              /* 分组容器：一旦迁移完成就固定引用，不再按 id 反查（避免把新分组当锚点嵌套） */
  function zoInboxMigrate() {
    if (zoInboxBox && zoInboxBox.parentNode) return zoInboxBox;
    var iv = q('#inboxView');
    if (!iv) return null;
    var hostSec = q('#inboxView #todayGroup') || q('#inboxView .date-group');
    if (!hostSec) return null;
    var wrap = hostSec.parentNode;
    if (!wrap) return null;
    var layout = q('#inboxView .inbox-layout') || wrap.parentNode;
    /* 侧栏（#inboxBigCount / #inboxProgress）被畸形标签套在 date-group 内，先搬回两列网格的第二列 */
    var aside = q('#inboxView .side-stack');
    if (aside && layout && aside.parentNode !== layout) layout.appendChild(aside);
    /* 模板必须在删掉原始分组之前抓到（此时 aside 已搬走，模板才是干净的） */
    if (!zoInboxEnsureTpl()) return null;
    var box = document.createElement('div');
    box.id = 'zfInboxList';
    wrap.appendChild(box);
    hostSec.remove();
    zoInboxBox = box;
    return box;
  }
  function zoInboxPaint(items) {
    var box = zoInboxMigrate();
    if (!box) return;
    var wrap = box.parentNode;
    var all = items.slice().sort(function (a, b) { return String(b.createdAt || '').localeCompare(String(a.createdAt || '')); });
    qa('.date-group', box).forEach(function (x) { x.remove(); });
    /* 显示方式切换：只建一次，状态每次渲染刷新 */
    var bar = q('#zfInboxMode', wrap);
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'zfInboxMode';
      bar.style.cssText = 'display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-bottom:10px';
      var lb = document.createElement('span');
      lb.textContent = '显示方式';
      lb.style.cssText = 'color:var(--muted);font-size:11px';
      bar.appendChild(lb);
      [['group', '按日分组'], ['flat', '平铺']].forEach(function (cfg) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-sm';
        b.setAttribute('data-zf-inbox-mode', cfg[0]);
        b.textContent = cfg[1];
        bar.appendChild(b);
      });
      wrap.insertBefore(bar, wrap.firstChild);
    }
    qa('[data-zf-inbox-mode]', bar).forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-zf-inbox-mode') === zoInboxMode);
      b.setAttribute('aria-pressed', b.getAttribute('data-zf-inbox-mode') === zoInboxMode ? 'true' : 'false');
    });
    if (!all.length) {
      box.appendChild(zoInboxSection('收件箱是空的', '还没有需要整理的条目', [], true));
      return;
    }
    if (zoInboxMode === 'flat') {
      box.appendChild(zoInboxSection('全部条目', '按创建时间倒序 · 共 ' + all.length + ' 条', all, true));
      return;
    }
    /* 分组：按 created_at 的真实本地日期分桶，新的日期在前；组内也是新的在前 */
    var buckets = [];
    all.forEach(function (p) {
      var k = zoInboxKey(p.createdAt);
      var b = null;
      for (var i = 0; i < buckets.length; i++) if (buckets[i].key === k) { b = buckets[i]; break; }
      if (!b) { b = { key: k, items: [] }; buckets.push(b); }
      b.items.push(p);
    });
    buckets.sort(function (a, b) {
      if (!a.key) return 1;
      if (!b.key) return -1;
      return String(b.key).localeCompare(String(a.key));
    });
    buckets.forEach(function (b, i) {
      box.appendChild(zoInboxSection(zoInboxDay(b.key), zoInboxFull(b.key), b.items, i === 0));
    });
  }
  function renderInbox() {
    var inboxItems = D.pending.filter(function (p) { return p.sourceType === 'inbox'; });
    zoInboxPaint(inboxItems);
    var ip = q('#inboxProgress'); if (ip) ip.style.width = '0%';
    /* BUG-116（M8-F11）：计数为 0 时不显示「0」——导航徽标与大计数区一并隐藏，>0 才显示真实数字 */
    var big = q('#inboxBigCount');
    if (big) big.textContent = String(inboxItems.length);
    var navCount = q('#inboxNavCount');
    if (navCount) navCount.textContent = String(inboxItems.length);
    zoInboxCountPaint(inboxItems.length);
    var rl = q('#resourceView .resource-list');
    var rt = tmpl(rl);
    if (rl && rt) {
      rl.innerHTML = '';
      var zoRows = (D.materials || []).filter(function (m) { return zoMatMatch(m, ZO_MAT_TYPE); });
      if (!zoRows.length) {
        /* 空结果如实说明，不伪造资料行 */
        var zoEmpty = document.createElement('div');
        zoEmpty.className = 'position-note';
        zoEmpty.id = 'zfMatTypeEmpty';
        var zoIc = document.createElement('span');
        zoIc.innerHTML = '<svg><use href="#i-file"/></svg>';
        var zoTx = document.createElement('span');
        var zoSt = document.createElement('strong');
        zoSt.textContent = '这一类还没有资料';
        zoTx.appendChild(zoSt);
        zoTx.appendChild(document.createTextNode(' ' + zoMatEmptyText()));
        zoEmpty.appendChild(zoIc); zoEmpty.appendChild(zoTx);
        rl.appendChild(zoEmpty);
      }
      zoRows.forEach(function (m) {
        var el = rt.cloneNode(true);
        set(el, '.resource-copy strong', m.title);
        set(el, '.resource-copy small', (m.status || '未拆解') + ' · ' + when(m.created_at) + ' · ' + (m.is_sensitive ? '含敏感内容' : '公开'));
        var badge = q('.badge', el);
        if (badge) {
          /* BUG-123：徽标直接写服务端口径（未拆解 / 已拆解 / 已引用），
             旧实现把「未拆解」也写成「已引用」，解绑后视觉上像没刷新 */
          badge.textContent = m.is_sensitive ? '敏感资料' : (m.status || '未拆解');
          badge.className = 'badge ' + (m.is_sensitive ? 'red' : m.status === '已拆解' ? 'green' : m.status === '已引用' ? 'blue' : 'outline');
        }
        var act = q('.btn, .text-link', el);
        if (act && m.is_sensitive) { act.dataset.revealMaterial = m.id; act.textContent = '本次查看'; }
        else if (act) {
          /* BUG-069：非敏感资料的「查看资料」原先只改文案、没绑任何 handler */
          act.dataset.zfMaterialOpen = m.id;
          act.setAttribute('aria-expanded', 'false');
          act.textContent = '查看资料';
        }
        /* 批次二十六（BUG-081 / BUG-080）：拆出节点计数 + 反查 / 拆解入口（必须在 act 绑定之后再挂，
           否则 q('.btn,.text-link') 会先抓到这里新加的 text-link） */
        try { zoMatLineage(el, m); } catch (e) { console.error(e); }
        rl.appendChild(el);
      });
      try { zoMatChipPaint(); } catch (e) { console.error(e); }
    }
  }

  /* ---------- 回收站 ---------- */
  function renderRecycle() {
    var host = q('#page-recycle .recycle-list');
    var tpl = tmpl(host);
    if (!host || !tpl) return;
    host.innerHTML = '';
    /* BUG-303：数据就绪前渲染加载占位，对齐 mod-b256 工作台空窗口径 */
    var loadingEl = document.createElement('div');
    loadingEl.id = 'zfRecycleLoading';
    loadingEl.className = 'position-note';
    loadingEl.innerHTML = '<span><svg><use href="#i-trash"/></svg></span><span><strong>正在加载回收站…</strong></span>';
    host.appendChild(loadingEl);
    API.trashNodes().then(function (rows) {
      loadingEl.remove();
      rows = Array.isArray(rows) ? rows : [];
      if (!rows.length) {
        var note = document.createElement('div');
        note.className = 'position-note';
        note.innerHTML = '<span><svg><use href="#i-check"/></svg></span><span><strong>回收站为空</strong> 删除的节点与关联会在此保留，可完整恢复。</span>';
        host.appendChild(note); return;
      }
      rows.forEach(function (n) {
        var el = tpl.cloneNode(true);
        var copy = q('.recycle-copy, div', el);
        set(el, 'strong', n.title);
        set(el, 'small', (n.module_name || '') + ' · 删除于 ' + when(n.deleted_at));
        /* BUG-026：保留期按 deleted_at 实算，模板里的「剩余 28 天」不再写死 */
        var daysEl = q('.recycle-days', el);
        if (daysEl) {
          var t0 = n.deleted_at ? new Date(n.deleted_at).getTime() : NaN;
          var left = isFinite(t0) ? 30 - Math.floor((Date.now() - t0) / 86400000) : 0;
          daysEl.textContent = left > 0 ? ('剩余 ' + left + ' 天') : '已过期，待清除';
        }
        var btn = q('[data-restore]', el);
        if (btn) { btn.dataset.restore = n.id; btn.disabled = false; btn.textContent = '恢复'; }
        host.appendChild(el);
      });
    }).catch(function (e) {
      /* 读取失败时给出原因，避免与「回收站为空」混淆 */
      host.innerHTML = '';
      var box = document.createElement('div');
      box.className = 'position-note';
      var ic = document.createElement('span'); ic.innerHTML = '<svg><use href="#i-trash"/></svg>';
      var tx = document.createElement('span');
      var st = document.createElement('strong'); st.textContent = '回收站读取失败 ';
      tx.appendChild(st);
      tx.appendChild(document.createTextNode((e && e.message) ? e.message : '请刷新页面或重新登录后重试'));
      box.appendChild(ic); box.appendChild(tx); host.appendChild(box);
    }).then(function () { try { zoBlockTrashRender(host); } catch (e) { console.error(e); } });
  }

  /* ---------- 搜索（批次四 P2-B）：四组固定渲染 ----------
     数据库换版后 fn_search 返回 groups（modules/nodes/blocks/others）+ 旧 items；
     前端按四组固定顺序渲染、每组带计数、空组置灰，旧版返回时回退平铺，功能不中断 */
  var searchTimer = null;
  /* BUG-042：搜索页模块筛选——选中值（模块 id，空 = 全部）+ 上次检索原始返回（本地重绘，不再发第二次请求） */
  var searchModuleSel = '';
  var searchRaw = null;
  /* BUG-155（ARCH-17）：搜索页整理状态筛选选中值（'' = 全部） */
  var searchStatusSel = '';
  /* BUG-044：本轮刚建成功、还没被 loadAll 收进 modulesActive 的模块 id（守卫只对它放行一次） */
  var justCreatedModuleId = '';
  var SEARCH_GROUPS = [
    ['modules', '模块'],
    ['nodes', '知识节点'],
    ['blocks', '区块'],
    ['others', '项目 / 问答 / 关联说明 / 资料']
  ];
  /* BUG-145（PM-42）：others 组内按条目类型拆桶——fn_search 仍返回单一 others 数组（服务端不动），
     展示侧按 type / route 分桶成独立分组；判定互斥、依次认领，未来新类型落「其它」不静默丢 */
  var SEARCH_OTHER_BUCKETS = [
    { label: '项目案例', match: function (it) { return it && (it.type === '项目' || it.type === '项目案例' || it.route === 'projects'); } },
    { label: '面试问答', match: function (it) { return it && (it.type === '问答' || it.type === '面试问题' || it.route === 'interviews' || !!it.questionId); } },
    { label: '关联说明', match: function (it) { return it && it.type === '关联说明'; } },
    { label: '原始资料', match: function (it) { return it && (it.type === '原始资料' || it.route === 'inbox'); } }
  ];
  /* BUG-155（ARCH-17）：搜索页「整理状态」下拉在冻结的 index.html 里是静态选项（缺 未整理/待补充 两档）
     且无 id 未接线。启动时由 JS 认领该下拉（按首选项文案识别，不改 index.html）、补齐五档，
     并在 paintSearch 里真实过滤——只对能定位到节点的命中（节点/区块/关联说明）按整理状态筛。 */
  var SEARCH_STATUS_OPTIONS = ['未整理', '整理中', '已整理', '待补充', '待确认'];
  function zoSearchStatusEnsure() {
    var box = q('#page-search .search-filters');
    if (!box) return null;
    var sel = q('#searchStatusFilter');
    if (!sel) {
      qa('select', box).forEach(function (s) {
        if (sel) return;
        var o0 = s.options && s.options[0];
        if (o0 && /全部整理状态/.test(o0.textContent || '')) sel = s;
      });
      if (!sel) return null;
      sel.id = 'searchStatusFilter';
    }
    /* 已是五档版本就只同步值，避免每次搜索重绘把展开中的下拉刷掉 */
    if (sel.options.length === SEARCH_STATUS_OPTIONS.length + 1
      && sel.options[1] && sel.options[1].value === '未整理'
      && sel.options[sel.options.length - 1].value === '待确认') {
      searchStatusSel = sel.value || '';
      return sel;
    }
    var cur = sel.value || '';
    sel.innerHTML = '';
    var opAll = document.createElement('option');
    opAll.value = ''; opAll.textContent = '全部整理状态';
    sel.appendChild(opAll);
    SEARCH_STATUS_OPTIONS.forEach(function (s) {
      var op = document.createElement('option');
      op.value = s; op.textContent = s;
      sel.appendChild(op);
    });
    sel.value = SEARCH_STATUS_OPTIONS.indexOf(cur) >= 0 ? cur : '';
    searchStatusSel = sel.value || '';
    return sel;
  }
  /* 命中条目 → 节点（能定位才有整理状态口径）；与 searchItemModule 的归属判定同源 */
  function searchItemNode(it) {
    if (!it) return null;
    if (it.nodeId) return nodeById(it.nodeId);
    if (it.type === '知识节点' && it.id) return nodeById(it.id);
    return null;
  }
  function ensureSearchStyle() {
    if (q('#zfSearchStyle')) return;
    var st = document.createElement('style');
    st.id = 'zfSearchStyle';
    st.textContent = [
      '#searchResults .zf-search-group{display:flex;align-items:center;gap:8px;margin:16px 2px 8px;font-size:12px}',
      '#searchResults .zf-search-group:first-child{margin-top:0}',
      '#searchResults .zf-sg-name{font-weight:600;color:var(--text,#20302a);letter-spacing:.02em}',
      '#searchResults .zf-sg-count{min-width:22px;padding:1px 7px;border-radius:9px;background:var(--surface-2,#f3f4ef);border:1px solid var(--line,#e3e5dd);color:var(--muted,#7b8781);text-align:center;font-variant-numeric:tabular-nums}',
      '#searchResults .zf-search-group.is-empty .zf-sg-name,#searchResults .zf-search-group.is-empty .zf-sg-count{opacity:.45}',
      '#searchResults .zf-search-group.is-empty .zf-sg-none{margin-left:auto;font-size:11px;color:var(--muted,#7b8781);opacity:.55}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);
  }
  /* 模块命中：进入模块页（归档模块不可进，给出明确说明而不是落到别的模块） */
  function gotoModule(id) {
    var m = (D.modulesActive || []).filter(function (x) { return x.module_id === id; })[0];
    if (!m) {
      var raw = (D.modules || []).filter(function (x) { return x.module_id === id; })[0];
      toast((raw && raw.name ? '「' + raw.name + '」' : '该模块') + '已归档，先在模块页取消归档后再打开');
      return;
    }
    current.moduleId = m.module_id;
    /* 批次三三六（BUG-277）：gotoModule 与模块卡点击同型——切模块同步复位正文节点。 */
    zoResetNodeToModule();
    renderModule(); renderKnowledge(); nav('module');
  }
  function gotoHit(it) {
    if (!it) return;
    /* M9-F26：搜索结果跳转前保存查询词到 b77 探针，供 scrollToHitBlock 做命中高亮定位 */
    var inp = document.querySelector('#mainSearchInput');
    var q = inp ? inp.value.trim() : '';
    if (q && window.ZF_BT77) window.ZF_BT77._lastQuery = q;
    if (it.type === '模块' || it.moduleId) { gotoModule(it.moduleId || it.id); return; }
    if (it.nodeId) { openNode(it.nodeId); return; }
    /* 批次四十一（BUG-061 欠账）：面试问题命中必须落到 V3 具体题，不能只回列表页 */
    if (it.type === '面试问题' || it.route === 'interview-question' || it.questionId) {
      var qid = it.questionId || it.id;
      if (qid && window.ZF_M7) { try { window.ZF_M7.openQuestion(qid); return; } catch (e) { console.error(e); } }
    }
    nav(it.route || 'search');
  }
  function searchGroupHeader(label, count) {
    var h = document.createElement('div');
    h.className = 'zf-search-group' + (count ? '' : ' is-empty');
    var n = document.createElement('span'); n.className = 'zf-sg-name'; n.textContent = label;
    var c = document.createElement('span'); c.className = 'zf-sg-count'; c.textContent = String(count);
    h.appendChild(n); h.appendChild(c);
    if (!count) { var t = document.createElement('span'); t.className = 'zf-sg-none'; t.textContent = '无命中'; h.appendChild(t); }
    return h;
  }
  function searchRow(tpl, it) {
    var el = tpl.cloneNode(true);
    set(el, '.result-title strong', it.title || it.name || '未命名');
    var badge = q('.result-title .badge', el);
    if (badge) {
      badge.textContent = it.type || '知识节点';
      badge.className = 'badge ' + (it.type === '模块' ? 'amber'
        : it.type === '区块' || it.type === '关联说明' ? 'blue'
        : it.type === '原始资料' ? (it.sensitive ? 'red' : 'green') : 'green');
    }
    var mark = qa('.result-title .badge', el)[1];
    if (mark) mark.hidden = true;
    var p = q('.result-copy p', el);
    if (p) { if (it.snippet) p.textContent = it.snippet; else p.remove(); }
    var path = q('.result-path span', el);
    if (path) {
      var dest = it.type === '模块' ? '模块页'
        : it.nodeId ? '节点页'
        : it.route === 'interview-question' ? '问题详情'
        : it.route === 'projects' ? '项目案例'
        : it.route === 'interviews' ? '面试复盘'
        : it.route === 'inbox' ? '收件箱与资料' : '搜索结果';
      path.textContent = (it.field ? ('命中：' + it.field + ' · ') : '') + '前往：' + dest;
    }
    el.style.cursor = 'pointer';
    el.addEventListener('click', function () { gotoHit(it); });
    return el;
  }
  function renderSearch(qtext) {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      var host = q('#searchResults');
      if (!host) return;
      var tpl = tmpl(host);
      if (!tpl) return;
      ensureSearchStyle();
      var cnt = q('#searchResultCount');
      if (!qtext) {
        host.innerHTML = '';
        var idle = document.createElement('div');
        idle.className = 'position-note';
        idle.innerHTML = '<span><svg><use href="#i-search"/></svg></span><span><strong>输入关键词开始搜索</strong> 标题、正文、项目、问答、关联说明、标签都会命中。</span>';
        host.appendChild(idle);
        if (cnt) cnt.textContent = '0';
        return;
      }
      /* 批次三九一（性能优化第二批）：fn_search 与 fn_interview_search 互不依赖，
         旧码串行 .then 链等足两个 RTT（实测经代理各 ~400-500ms，首搜/次搜中位 1.28-1.36s）。
         改为同拍并发发出、iv 失败回落 null 走原 catch 语义（只少面试桶、不挡主结果），
         主搜索失败仍 toast；合并与 paintSearch 时序逐字不变。 */
      var p391Search = API.search(qtext);
      var p391Iv = API.ivSearch(qtext).catch(function () { return null; });
      p391Search.then(function (r) {
        searchRaw = r;
        /* M9-F26b：面试内容不在 fn_search 索引中，需单独调 fn_interview_search 合并 */
        return p391Iv.then(function (iv) {
          /* BUG-061（批234）：fn_interview_search 返回的是 jsonb 对象 {items:[…],total,limit,…}，不是数组；
             旧码按 iv.length 判定 → 对象无 length → 合并分支永不进入 → 面试问答桶一条不渲染（跳转载体随之不存在）。
             改为按 iv.items 数组判定与映射；摘要取 qitem.snippet（RPC 返回体没有 answer 字段，旧码取 answer 恒为空）。 */
          var ivItems = (iv && Array.isArray(iv.items)) ? iv.items : (Array.isArray(iv) ? iv : []);
          if (ivItems.length) {
            var others = (searchRaw && searchRaw.groups && searchRaw.groups.others) || [];
            searchRaw = searchRaw || { groups: {} };
            searchRaw.groups = searchRaw.groups || {};
            searchRaw.groups.others = others.concat(ivItems.map(function (qitem) {
              var qid = qitem.questionId || qitem.id;
              var snip = qitem.snippet != null ? qitem.snippet : (qitem.answer != null ? qitem.answer : '');
              return { id: qid, questionId: qid, title: qitem.question || qitem.title || '', snippet: String(snip).slice(0, 160), type: '面试问题', route: 'interview-question', field: '面试问答' };
            }));
          }
          paintSearch();
        }).catch(function () { paintSearch(); });
      }).catch(function (e) { toast('搜索失败：' + e.message); });
    }, 260);
  }
  /* BUG-042：模块筛选真实生效。结果里能判定模块归属的（模块命中 / 节点 / 区块 / 关联说明）按选中模块过滤，
     判定不了归属的（项目 / 问答 / 原始资料）在筛选态下隐藏并明确说明条数；旧函数返回结构没有模块字段时不空转，
     直接把下拉置灰并给出原因，避免「看着能用其实无效」的误导性控件。 */
  function searchItemModule(it) {
    if (!it) return '';
    if (it.moduleId) return it.moduleId;
    if (it.type === '模块' && it.id) return it.id;
    var n = it.nodeId ? nodeById(it.nodeId) : (it.type === '知识节点' && it.id ? nodeById(it.id) : null);
    return (n && n.module_id) || '';
  }
  function searchFilterState() {
    var sf = q('#searchModuleFilter');
    var groups = searchRaw && searchRaw.groups;
    var all = [];
    if (groups) SEARCH_GROUPS.forEach(function (g) { (groups[g[0]] || []).forEach(function (it) { all.push(it); }); });
    else all = (searchRaw && (searchRaw.items || searchRaw)) || [];
    var known = all.filter(function (it) { return !!searchItemModule(it); }).length;
    var capable = all.length ? known > 0 : true;
    if (sf) {
      sf.disabled = !capable;
      sf.title = capable ? '' : '当前检索接口未返回模块归属，按模块筛选暂不可用';
    }
    return capable;
  }
  function paintSearch() {
    var host = q('#searchResults');
    if (!host) return;
    var tpl = tmpl(host);
    if (!tpl) return;
    ensureSearchStyle();
    try { zoSearchStatusEnsure(); } catch (e) { console.error(e); }
    var cnt = q('#searchResultCount');
    var groups = searchRaw && searchRaw.groups;
    var legacy = (searchRaw && (searchRaw.items || searchRaw)) || [];
    var capable = searchFilterState();
    var fid = capable ? searchModuleSel : '';
    host.innerHTML = '';
    var total = 0, unattributed = 0, statusHidden = 0;
    function push(list) {
      (list || []).forEach(function (it) { host.appendChild(searchRow(tpl, it)); });
      total += (list || []).length;
    }
    function filtered(list) {
      if (zoPendingOnly) list = (list || []).filter(function (it) { var n = it && it.nodeId ? nodeById(it.nodeId) : null; return !!(n && n.status === '待确认'); });
      /* BUG-155（ARCH-17）：整理状态筛选真实生效——只对能定位到节点的命中按整理状态过滤，
         无状态口径的命中（模块/项目/问答/资料）隐藏并计数明示，不留假控件 */
      if (searchStatusSel) {
        var kept = (list || []).filter(function (it) { var n = searchItemNode(it); return !!(n && (n.status || '未整理') === searchStatusSel); });
        statusHidden += (list || []).length - kept.length;
        list = kept;
      }
      if (!fid) return list || [];
      return (list || []).filter(function (it) { return searchItemModule(it) === fid; });
    }
    if (groups) {
      SEARCH_GROUPS.forEach(function (g) {
        var raw = groups[g[0]] || [];
        var list = filtered(raw);
        if (fid && g[0] === 'others') unattributed += raw.length - list.length;
        if (g[0] !== 'others') {
          host.appendChild(searchGroupHeader(g[1], list.length));
          push(list);
          return;
        }
        /* BUG-145（PM-42）：「项目 / 问答 / 关联说明 / 资料」合并组拆成独立分组（服务端 others 不动） */
        var rest = list.slice();
        SEARCH_OTHER_BUCKETS.forEach(function (bk) {
          var mine = [];
          rest = rest.filter(function (it) {
            if (bk.match(it)) { mine.push(it); return false; }
            return true;
          });
          host.appendChild(searchGroupHeader(bk.label, mine.length));
          push(mine);
        });
        if (rest.length) {   /* 防御：未来新增类型不静默丢 */
          host.appendChild(searchGroupHeader('其它', rest.length));
          push(rest);
        }
      });
    } else {
      /* BUG-045：旧版 items（无 groups）同样要把判不出归属的命中计出来，不能静默丢；
         属于其它模块的被筛掉属正常收窄，不计入「不属于任何模块」 */
      if (fid) (legacy || []).forEach(function (it) { if (!searchItemModule(it)) unattributed += 1; });
      push(filtered(legacy));
    }
    var cntSuffix = (zoPendingOnly ? '（仅待确认）' : '') + (searchStatusSel ? '（整理状态：' + searchStatusSel + '）' : '');
    if (cnt) cnt.textContent = String(total) + cntSuffix;
    if (!total) {
      var note = document.createElement('div');
      note.className = 'position-note';
      note.innerHTML = fid
        ? '<span><svg><use href="#i-search"/></svg></span><span><strong>该模块下没有匹配结果</strong> 把上方模块筛选切回「全部模块」即可看到其它模块的命中。</span>'
        : (searchStatusSel
          ? '<span><svg><use href="#i-search"/></svg></span><span><strong>「' + searchStatusSel + '」状态下没有匹配结果</strong> 把整理状态切回「全部整理状态」即可看到其它状态的命中。</span>'
          : '<span><svg><use href="#i-search"/></svg></span><span><strong>没有匹配结果</strong> 换一个关键词，或在上方按模块筛选。</span>');
      host.appendChild(note);
    }
    if (fid && unattributed) {
      var tip = document.createElement('div');
      tip.className = 'position-note';
      tip.innerHTML = groups
        ? '<span><svg><use href="#i-search"/></svg></span><span>已按模块筛选：另有 ' + unattributed + ' 条项目 / 问答 / 资料命中不属于任何模块，已隐藏。</span>'
        : '<span><svg><use href="#i-search"/></svg></span><span>已按模块筛选：另有 ' + unattributed + ' 条命中无法判定所属模块，已隐藏。</span>';
      host.appendChild(tip);
    }
    /* BUG-155（ARCH-17）：状态筛选隐藏计数明示 */
    if (searchStatusSel && statusHidden) {
      var tipS = document.createElement('div');
      tipS.className = 'position-note';
      tipS.innerHTML = '<span><svg><use href="#i-search"/></svg></span><span>已按整理状态「' + searchStatusSel + '」筛选：另有 ' + statusHidden + ' 条不符合该状态的命中（模块 / 项目 / 问答 / 资料没有整理状态口径）已隐藏。</span>';
      host.appendChild(tipS);
    }
  }
  /* ---------- 导入中心 ---------- */
  var lastPlan = null, lastReport = null;
  /* QA #424-1：预览必须按“当前文本”重新解析。三件事保证可辨识的新鲜度：
     ① 每次点击生成先清空上一次的树/逐条预览，并标「解析中」；
     ② 解析成功盖一条带字符数与摘要的戳（与上一次结果可区分）；
     ③ 文本被改动即标「已过期」，确认写入被拦下，绝不按旧 plan 落库。 */
  var importStale = false;
  var zoPreviewTplRow = null;
  /* 预览树的行模板：必须在清空前用 tmpl() 取一次，否则首次解析时 TPL_CACHE 会把
     「正在解析…」提示行记成模板，后续所有行都克隆成提示行（自查发现并修复）。 */
  function zoPreviewRowTplEnsure(tree) {
    if (!zoPreviewTplRow && tree) { try { zoPreviewTplRow = tmpl(tree); } catch (e) { zoPreviewTplRow = null; } }
    return zoPreviewTplRow;
  }
  function zoPreviewRowPaint(tree, text, badgeText) {
    var tplRow = zoPreviewRowTplEnsure(tree);
    if (!tplRow) return;
    var row = tplRow.cloneNode(true);
    row.className = 'preview-row';
    var sp = qa('span', row);
    if (sp[0]) sp[0].textContent = text;
    var bd = q('.badge', row);
    if (bd) { bd.textContent = badgeText || ''; bd.className = 'badge outline'; }
    tree.appendChild(row);
  }
  /* BUG-166（DEV-17）：步进器唯一激活点此前只有「预览 -> 第2步」，第 4 步「完成回执」永不点亮。
     统一推进口：1 粘贴内容 / 2 导入预览 / 3 写入策略 / 4 完成回执 */
  function zoImportStep(n) {
    qa('#importStepper .step').forEach(function (s, i) {
      s.classList.toggle('active', i === n - 1);
      s.classList.toggle('done', i < n - 1);
    });
  }
  function zoPreviewStampEnsure() {
    var pv = q('#importPreview'); if (!pv) return null;
    var el = q('#zfPreviewStamp', pv);
    if (!el) {
      el = document.createElement('div');
      el.id = 'zfPreviewStamp';
      el.className = 'position-note';
      el.style.cssText = 'margin:0 0 10px;font-size:11px';
      var head = q('#importPreview .section-head', pv);
      if (head && head.parentNode) head.parentNode.insertBefore(el, head.nextSibling);
      else if (pv.firstChild) pv.insertBefore(el, pv.firstChild); else pv.appendChild(el);
    }
    return el;
  }
  function zoPreviewStamp(state, plan) {
    var el = zoPreviewStampEnsure(); if (!el) return;
    el.dataset.state = state;
    if (state === 'parsing') { el.style.color = ''; el.textContent = '正在按当前文本重新解析…（上一次预览结果已清空）'; return; }
    if (state === 'stale') { el.style.color = 'var(--red,#b42318)'; el.textContent = '文本已修改：当前预览已过期，请重新点「生成导入预览」后再确认写入。'; return; }
    var text = (q('#importText') || {}).value || '';
    var t = new Date();
    var hh = ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2) + ':' + ('0' + t.getSeconds()).slice(-2);
    el.style.color = 'var(--green,#0f7b4f)';
    el.textContent = '本预览已按当前文本重新解析 · ' + text.length + ' 字符' +
      (plan && plan.digest ? (' · 摘要 ' + plan.digest) : '') + ' · ' + hh;
  }
  function zoPreviewReset() {
    var tree = q('#importPreview .preview-tree');
    if (tree) {
      zoPreviewRowTplEnsure(tree);
      tree.innerHTML = '';
      zoPreviewRowPaint(tree, '正在解析…', '解析中');
      var note = document.createElement('div');
      note.className = 'position-note';
      note.id = 'zfPreviewParsing';
      note.textContent = '正在按当前文本解析，上一次结果已清空…';
      tree.appendChild(note);
    }
    var ed = q('#zfPlanEditor'); if (ed) ed.innerHTML = '';
    var cf = q('#zfImportConflicts');
    if (cf) { cf.innerHTML = ''; cf.hidden = true; }
    qa('#importPreview .preview-metric strong').forEach(function (x) { x.textContent = '—'; });
    zoPreviewStamp('parsing');
  }
  function zoPreviewFail(msg) {
    lastPlan = null;
    importStale = true;
    var tree = q('#importPreview .preview-tree');
    if (tree) {
      zoPreviewRowTplEnsure(tree);
      tree.innerHTML = '';
      zoPreviewRowPaint(tree, '解析失败，无可用结构', '未生成');
      var n = document.createElement('div');
      n.className = 'position-note';
      n.id = 'zfPreviewError';
      n.style.color = 'var(--red,#b42318)';
      n.textContent = '解析失败：' + msg + '（预览已清空，本次不会按上一次结果写入）';
      tree.appendChild(n);
    }
    var ed = q('#zfPlanEditor');
    if (ed) { ed.innerHTML = ''; var p = document.createElement('p'); p.style.cssText = 'font-size:12px;color:var(--muted);margin:0'; p.textContent = '没有可写入的节点行'; ed.appendChild(p); }
    var el = zoPreviewStampEnsure();
    if (el) { el.dataset.state = 'stale'; el.style.color = 'var(--red,#b42318)'; el.textContent = '解析失败：' + msg + '（请修正文本后重新生成）'; }
  }
  function zoPreviewMarkStale() {
    if (!q('#importPreview')) return;
    if (importStale) return;
    importStale = true;
    zoPreviewStamp('stale');
    zoImportStep(1); /* BUG-166：预览过期即退回「粘贴内容」，步进器不撒谎 */
  }
  /* BUG-165（DEV-16）：策略区点击与行内策略切换都重算「已存在，跳过（预估）」 */
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('#strategyOptions .strategy-option') : null;
    if (t) setTimeout(zoSkipMetricPaint, 0);
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t && t.getAttribute && t.hasAttribute('data-zf-plan-strategy')) setTimeout(zoSkipMetricPaint, 0);
  });
  /* 冲突清单：逐条列出导入行 + 候选落点，用户自己选，系统不猜（M2-F04 保守口径） */
  function renderImportConflicts(list) {
    var pv = q('#importPreview'); if (!pv) return;
    var host = q('#zfImportConflicts');
    if (!host) {
      host = document.createElement('div');
      host.id = 'zfImportConflicts';
      pv.appendChild(host);
    }
    host.innerHTML = '';
    host.hidden = !list.length;
    if (!list.length) return;
    var head = document.createElement('div');
    head.className = 'position-note';
    head.innerHTML = '<strong>匹配键冲突 ' + list.length + ' 条</strong> 这些行在模块内撞了编号（或有同名歧义），系统不会自动落点：逐条指定落点后才会写入，未指定的行本次不导入。';
    host.appendChild(head);
    list.forEach(function (o, i) {
      var row = document.createElement('div');
      row.className = 'zf-conflict-row';
      row.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:10px 0;border-top:1px solid var(--line)';
      var info = document.createElement('div');
      info.style.cssText = 'flex:1 1 240px;min-width:200px';
      info.innerHTML = '<strong>' + (i + 1) + '. ' + ((o.number ? o.number + ' ' : '') + o.title) +
        '</strong><p style="font-size:11px;color:var(--muted);margin:2px 0 0">' +
        (o.conflictReason === 'duplicate-title' ? '同模块同名标题多个命中' : '同模块同编号多个命中') +
        ' · 候选 ' + o.candidates.length + ' 个 · 未指定落点则不落库</p>';
      row.appendChild(info);
      var sel = document.createElement('select');
      sel.className = 'field';
      sel.style.cssText = 'flex:0 1 260px;min-width:180px';
      sel.dataset.zfConflictChoice = String(i);
      var o0 = document.createElement('option');
      o0.value = ''; o0.textContent = '未指定（本次不导入）'; sel.appendChild(o0);
      o.candidates.forEach(function (c) {
        var op = document.createElement('option');
        op.value = c.id;
        op.textContent = '并入已有节点：' + ((c.number ? c.number + ' ' : '') + c.title);
        sel.appendChild(op);
      });
      sel.value = o.choice || '';
      sel.addEventListener('change', function () {
        o.choice = sel.value || null;
        var arm = q('#zfConflictArmed', host);
        if (arm) arm.textContent = '';
      });
      row.appendChild(sel);
      host.appendChild(row);
    });
    var armed = document.createElement('p');
    armed.id = 'zfConflictArmed';
    armed.className = 'position-note';
    armed.style.cssText = 'margin:8px 0 0';
    armed.textContent = '';
    host.appendChild(armed);
  }
  /* ---------- BUG-088（M9-F07）：预览区逐条可编辑（目标父节点 / 策略 / 是否入箱） ---------- */
  function zoImportPlanEditor(plan) {
    var host = q('#importPreview');
    if (!host) return;
    var box = q('#zfPlanEditor', host);
    if (!box) {
      box = document.createElement('div');
      box.id = 'zfPlanEditor';
      box.style.cssText = 'margin:12px 0;border:1px solid var(--line);border-radius:8px;padding:8px;background:var(--surface-2)';
      var anchor = q('#importPreview .preview-tree', host);
      if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(box, anchor.nextSibling); else host.appendChild(box);
    }
    box.innerHTML = '';
    var ops = (plan && plan.nodeOps) || [];
    var head = document.createElement('div');
    head.style.cssText = 'font-size:12px;color:var(--muted);margin-bottom:6px';
    head.textContent = '逐条预览：可改目标父节点 / 策略 / 是否入箱（全局策略只作默认值）· 共 ' + ops.length + ' 行';
    box.appendChild(head);
    if (!ops.length) {
      var p0 = document.createElement('p');
      p0.style.cssText = 'font-size:12px;color:var(--muted);margin:0';
      p0.textContent = '本次没有可写入的节点行';
      box.appendChild(p0);
      return;
    }
    var table = document.createElement('table');
    table.style.cssText = 'width:100%;border-collapse:collapse;font-size:12px';
    var hr = document.createElement('tr');
    ['节点', '目标父节点', '策略', '入箱'].forEach(function (t) {
      var th = document.createElement('th');
      th.textContent = t;
      th.style.cssText = 'text-align:left;padding:4px 6px;border-bottom:1px solid var(--line);color:var(--muted);font-weight:600';
      hr.appendChild(th);
    });
    table.appendChild(hr);
    ops.forEach(function (o, i) {
      var tr = document.createElement('tr');
      tr.setAttribute('data-zf-plan-row', String(i));
      var td1 = document.createElement('td');
      td1.style.cssText = 'padding:4px 6px;border-bottom:1px solid var(--line)';
      td1.textContent = (o.number ? o.number + ' ' : '') + (o.title || '') + (o.mode === 'update' ? '（更新）' : '（新建）');
      tr.appendChild(td1);
      var td2 = document.createElement('td');
      td2.style.cssText = 'padding:4px 6px;border-bottom:1px solid var(--line)';
      var selP = document.createElement('select');
      selP.setAttribute('data-zf-plan-parent', String(i));
      var optRoot = document.createElement('option');
      optRoot.value = ''; optRoot.textContent = '模块根';
      selP.appendChild(optRoot);
      (D.active || []).filter(function (n) { return !o.moduleId || n.module_id === o.moduleId; }).forEach(function (n) {
        var op = document.createElement('option');
        op.value = n.id; op.textContent = (n.number ? n.number + ' ' : '') + (n.title || '');
        if (o.parentId === n.id) op.selected = true;
        selP.appendChild(op);
      });
      selP.addEventListener('change', function () { o.parentId = selP.value || null; });
      td2.appendChild(selP); tr.appendChild(td2);
      var td3 = document.createElement('td');
      td3.style.cssText = 'padding:4px 6px;border-bottom:1px solid var(--line)';
      var selS = document.createElement('select');
      selS.setAttribute('data-zf-plan-strategy', String(i));
      [['append', '追加（不改写）'], ['fill', '填补（只补空）'], ['replace', '替换']].forEach(function (kv) {
        var op2 = document.createElement('option');
        op2.value = kv[0]; op2.textContent = kv[1];
        if ((o.strategy || plan.strategy || 'append') === kv[0]) op2.selected = true;
        selS.appendChild(op2);
      });
      selS.addEventListener('change', function () { o.strategy = selS.value; });
      td3.appendChild(selS); tr.appendChild(td3);
      var td4 = document.createElement('td');
      td4.style.cssText = 'padding:4px 6px;border-bottom:1px solid var(--line)';
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.setAttribute('data-zf-plan-inbox', String(i));
      cb.checked = !!o.toInbox;
      cb.addEventListener('change', function () { o.toInbox = cb.checked; try { zoImportSideEffects(); } catch (e) { console.error(e); } });
      td4.appendChild(cb); tr.appendChild(td4);
      table.appendChild(tr);
    });
    box.appendChild(table);
  }

  /* ---------- BUG-089（M9-F08）：三副作用清单 + 真实开关分支 ---------- */
  function zoImportSwitches() {
    var rows = qa('#importPreview .side-effect .switch-row input[type="checkbox"]');
    return {
      found: rows.length,
      bookmark: rows[0] ? !!rows[0].checked : true,
      replaceBlocks: rows[1] ? !!rows[1].checked : false,
      snapshot: rows[2] ? !!rows[2].checked : true
    };
  }
  function zoImportSideEffects() {
    var box = q('#importPreview .side-effect');
    if (!box) return;
    var sw = zoImportSwitches();
    var list = q('#zfSideEffectList', box);
    if (!list) {
      list = document.createElement('div');
      list.id = 'zfSideEffectList';
      list.style.cssText = 'margin:6px 0 0;font-size:12px;line-height:1.6;color:var(--muted)';
      box.appendChild(list);
    }
    var inboxRows = ((lastPlan && lastPlan.nodeOps) || []).filter(function (o) { return !!o.toInbox; }).length;
    var items = [
      ['更新当前位置（书签）', sw.bookmark, sw.bookmark ? '已开启：SQL #11 起 fn_apply_import(p_bookmark=true) 真写本次导入最后命中节点的 bookmark_note' : '已关闭：不写任何节点的 bookmark_note（服务端 p_bookmark=false 分支）'],
      ['替换模板涉及的区块', sw.replaceBlocks, sw.replaceBlocks ? '策略可为 填补 / 替换（会改写既有正文）' : '已关闭：强制 append，只追加、不改写既有正文'],
      ['自动生成进度快照', sw.snapshot, sw.snapshot ? '导入成功后自动保存一次进度快照' : '已关闭：导入后不保存快照']
    ];
    /* 批次三十三（BUG-089 尾）：行内「入箱」同样是写入范围 —— 有改判行时单列一项，计入同一句计数 */
    if (inboxRows) items.push(['改判入箱（不写节点，转待确认）', true, inboxRows + ' 行不写入节点，改为待确认条目']);
    var on = items.filter(function (x) { return x[1]; }).length;
    var off = items.length - on;
    list.innerHTML = '';
    var t = document.createElement('strong');
    /* BUG-089（M9-F08）：顶部计数与下表必须同一口径 —— 旧文案只数「执行」项却列出全部三行，
       用户看到「2 项」配「3 行」会以为漏算。现在把跳过项一起写进同一句。 */
    t.textContent = '本次将产生 ' + on + ' 项副作用' + (off ? '（另有 ' + off + ' 项已跳过，下表逐项标注）' : '（下表 ' + items.length + ' 项全部执行）');
    list.appendChild(t);
    items.forEach(function (x) {
      var d = document.createElement('div');
      d.setAttribute('data-zf-side-effect', x[0]);
      d.textContent = (x[1] ? '· 执行 · ' : '· 跳过 · ') + x[0] + ' —— ' + x[2];
      list.appendChild(d);
    });
    /* 批次三十三：运行中直接拨 3 个副作用开关也要当拍重算头部与逐行标注 —— 旧实现只在「解析」时算一次，
       关掉「更新当前位置」后头部仍写「3 项全部执行」，会误导用户对写入范围的判断 */
    if (!box.getAttribute('data-zf-se-wired')) {
      box.setAttribute('data-zf-se-wired', '1');
      qa('.switch-row input[type="checkbox"]', box).forEach(function (cb) {
        cb.addEventListener('change', function () { try { zoImportSideEffects(); } catch (e) { console.error(e); } });
      });
    }
  }
  /* 逐条策略分组：服务端 fn_apply_import 的策略是整批的（p_plan->>'strategy'），
     单行要不同策略就只能按策略拆成多次调用 —— 不做「发了但服务端不认」的假覆盖 */
  function zoImportSplitPlans(plan) {
    var ops = (plan.nodeOps || []).slice();
    var groups = {}, keys = [];
    ops.forEach(function (o) {
      var st = o.strategy || plan.strategy || 'append';
      if (!groups[st]) { groups[st] = []; keys.push(st); }
      groups[st].push(o);
    });
    if (keys.length <= 1) return [{ plan: plan, strategy: keys[0] || (plan.strategy || 'append') }];
    return keys.map(function (st, idx) {
      var sub = JSON.parse(JSON.stringify(plan));
      sub.nodeOps = groups[st];
      sub.conflictOps = [];
      sub.relationOps = idx === 0 ? (plan.relationOps || []) : [];
      sub.newPending = idx === 0 ? (plan.newPending || []) : [];
      return { plan: sub, strategy: st };
    });
  }

  /* BUG-165（DEV-16）：导入预览「已存在，跳过 N 条」预估——镜像服务端 fn_apply_import 的跳过口径：
     ① update 行逐区块按「单字段类型认类型（易混淆两写法互通）、其余认 类型+标题」找既有区块；
     ② 找到后：replace 覆盖不算跳过；fill 且既有正文非空 → 跳过；append 按 fn_block_import_is_duplicate
        同口径判重（指纹一致 / 正文整段相同 / 片段 >=8 字符且已被正文包含）；
     ③ create 行在预览口径下不会跳过（编号冲突行进 conflictOps，不走这里）。
     敏感区块正文在视图里为 null，只对得上指纹才计跳过（保守，宁少估不多估）。预估以写入回执为准。 */
  var ZO_IMPORT_SINGLE_TYPES = ['原大纲', '我的理解', '易混淆', '易混淆 / 对比', '例子与案例', '回答结论'];
  function zoImportSkipEstimate(plan, globalStrategy) {
    var skip = 0, checked = 0;
    ((plan && plan.nodeOps) || []).forEach(function (o) {
      if (o.mode !== 'update' || !o.targetId) return;
      var st = o.strategy || globalStrategy || plan.strategy || 'append';
      if (st === 'replace') return; /* 替换语义下匹配行被覆盖，无跳过 */
      var existing = D.blocks[o.targetId] || [];
      (o.blocks || []).forEach(function (b) {
        checked++;
        var single = ZO_IMPORT_SINGLE_TYPES.indexOf(b.type) > -1;
        var eb = existing.filter(function (x) {
          if (single && (b.type === '易混淆' || b.type === '易混淆 / 对比'))
            return x.type === '易混淆' || x.type === '易混淆 / 对比';
          if (single) return x.type === b.type;
          return x.type === b.type && String(x.title || '') === String(b.title || '');
        })[0];
        if (!eb) return;
        if (st === 'fill') { if (String(eb.content || '').trim()) skip++; return; }
        var frag = String(b.content || '').trim();
        if (!frag) return;
        if (eb.content_hash && b.hash && eb.content_hash === b.hash) { skip++; return; }
        var body = String(eb.content || '').trim();
        if (!body) return; /* 敏感区块正文不可见：只对指纹，不拿空正文误判 */
        if (body === frag) { skip++; return; }
        if (frag.length >= 8 && body.indexOf(frag) > -1) skip++;
      });
    });
    return { skip: skip, checked: checked };
  }
  function zoImportStrategyNow() {
    var active = q('#strategyOptions .strategy-option.active');
    var st = active && /填补/.test(active.textContent) ? 'fill' : active && /替换/.test(active.textContent) ? 'replace' : 'append';
    var sw = zoImportSwitches();
    if (sw.found && !sw.replaceBlocks) st = 'append';
    return st;
  }
  /* 预估指标卡：与冲突指标同款运行时注入（index.html 冻结） */
  function zoSkipMetricPaint() {
    var mBox = q('#importPreview .preview-metrics'); if (!mBox) return;
    var el = q('#zfSkipMetric');
    if (!el) {
      el = document.createElement('div');
      el.className = 'preview-metric';
      el.id = 'zfSkipMetric';
      el.innerHTML = '<strong>—</strong><span>已存在，跳过（预估）</span>';
      mBox.appendChild(el);
    }
    var strong = q('strong', el);
    if (!lastPlan) { if (strong) strong.textContent = '—'; return; }
    var est = zoImportSkipEstimate(lastPlan, zoImportStrategyNow());
    lastReport.skipEstimate = est.skip;
    if (strong) strong.textContent = String(est.skip);
    el.title = '按当前写入策略预估：与服务端跳过同口径（指纹/正文判重、填补只补空），实际以写入回执为准';
  }
  async function buildPreview(strategy) {
    var text = (q('#importText') || {}).value || '';
    var P = window.TemplateParser || window.Parser;
    if (!P || !P.parseTemplate) { toast('解析器未加载'); return null; }
    var parsed = P.parseTemplate(text, {});
    var mods = D.modules, existing = D.active;
    /* QA #418-8：模块名映射必须「逐节点」解析。旧实现把所有节点塞进同一个 targetModule
       （最后一个命中模块或当前模块），声明的新模块因此只剩 0 节点、面包屑也指回旧模块。
       改为按 node.moduleTmp 归位：命中已有模块 → moduleId 用真实 id；未命中的新模块 → moduleId 置空，
       由 moduleTmp 交给服务端在 createModules 建好后再落点（fn_apply_import 的 v_tmp_map 解析）。 */
    var modByName = {};
    mods.forEach(function (m) { modByName[m.name] = m; });
    var newModules = [];
    var modIdByTmp = {};
    parsed.modules.forEach(function (m) {
      var hit = modByName[m.name];
      if (hit) { modIdByTmp[m.tmp] = hit.module_id; return; }
      newModules.push(m);
      modIdByTmp[m.tmp] = null;   /* 新模块：等 createModules 建完由 moduleTmp 解析 */
    });
    var fallbackModule = current.moduleId;
    function zoNodeModuleId(n) {
      if (n.moduleTmp && Object.prototype.hasOwnProperty.call(modIdByTmp, n.moduleTmp)) return modIdByTmp[n.moduleTmp];
      return fallbackModule;
    }
    /* 保守口径（M2-F04 优先）：编号在模块内唯一才自动匹配；同模块同编号 >1 时该行不自动落点，
       进冲突清单由用户逐条指定，禁止静默取任意一条（旧实现是 nodeByNumber 后写覆盖前写） */
    var ops = [], nodeByNumber = {}, upd = 0, cre = 0, conflictOps = [];
    existing.forEach(function (n) {
      if (!n.number) return;
      var key = n.module_id + '|' + n.number;
      (nodeByNumber[key] = nodeByNumber[key] || []).push(n);
    });
    parsed.nodes.forEach(function (n) {
      var matched = null, cands = [], reason = null;
      var ownModule = zoNodeModuleId(n);
      if (n.number && ownModule) {
        cands = nodeByNumber[ownModule + '|' + n.number] || [];
        if (cands.length > 1) reason = 'duplicate-number';
        else if (cands.length === 1) matched = cands[0];
      }
      if (!reason && !matched && n.title && ownModule) {
        var same = existing.filter(function (e) { return e.module_id === ownModule && e.title === n.title; });
        if (same.length > 1) { reason = 'duplicate-title'; cands = same; }
        else if (same.length === 1) matched = same[0];
      }
      var op = {
        tmp: n.tmp, moduleId: ownModule, moduleTmp: n.moduleTmp, parentTmp: n.parentTmp,
        parentId: matched ? matched.parent_id : null, number: n.number, title: n.title,
        status: n.status, tags: n.tags || [], mode: reason ? 'conflict' : (matched ? 'update' : 'create'),
        targetId: matched ? matched.id : null, choice: null, conflictReason: reason,
        candidates: cands.map(function (c) { return { id: c.id, title: c.title, number: c.number, parentId: c.parent_id }; }),
        blocks: n.blocks.map(function (b) { return { type: b.type, title: b.title, content: b.content, hash: b.hash, sensitive: !!b.sensitive }; })
      };
      if (reason) { conflictOps.push(op); return; }
      if (matched) upd++; else cre++;
      ops.push(op);
    });
    var relOps = [];
    parsed.relations.forEach(function (r) {
      var t = existing.filter(function (e) { return e.number === r.toText || e.title === r.toText || ((e.number || '') + ' ' + e.title) === r.toText; })[0];
      relOps.push({ fromTmp: r.fromTmp, fromId: null, toId: t ? t.id : null, toText: r.toText, type: r.type, note: r.note });
    });
    var plan = {
      strategy: strategy || 'append',
      createModules: newModules.map(function (m) { return { tmp: m.tmp, name: m.name, intro: m.intro }; }),
      nodeOps: ops, conflictOps: conflictOps, relationOps: relOps,
      newPending: parsed.unrecognized.map(function (u) { return { text: u.text, reason: u.reason }; }),
      digest: P.hash ? P.hash(text) : null, summary: '粘贴导入 · ' + text.length + ' 字符',
      templateVersion: parsed.templateVersion || 'v1'
    };
    lastPlan = plan;
    lastReport = {
      conflicts: conflictOps.length,
      modules: newModules.length, newNodes: cre, updateNodes: upd,
      blockWrites: ops.reduce(function (a, o) { return a + o.blocks.length; }, 0),
      relationMatches: relOps.filter(function (r) { return r.toId; }).length,
      relationPending: relOps.filter(function (r) { return !r.toId; }).length,
      unrecognized: parsed.unrecognized.length
    };
    var metrics = qa('#importPreview .preview-metric strong');
    [cre, upd, lastReport.relationMatches, lastReport.unrecognized].forEach(function (v, i) {
      if (metrics[i]) metrics[i].textContent = String(v);
    });
    /* 冲突指标（运行时注入，不改 index.html） */
    var mBox = q('#importPreview .preview-metrics'), cMet = q('#zfConflictMetric');
    if (mBox && !cMet) {
      cMet = document.createElement('div');
      cMet.className = 'preview-metric';
      cMet.id = 'zfConflictMetric';
      cMet.innerHTML = '<strong>0</strong><span>匹配键冲突（需逐条指定）</span>';
      mBox.appendChild(cMet);
    }
    var cStrong = cMet ? q('strong', cMet) : null;
    if (cStrong) cStrong.textContent = String(conflictOps.length);
    renderImportConflicts(conflictOps);
    /* BUG-165（DEV-16）：预览阶段即给出「已存在，跳过 N 条」预估（不等写入回执） */
    try { zoSkipMetricPaint(); } catch (e) { console.error(e); }
    var tree = q('#importPreview .preview-tree');
    var rowT = tmpl(tree);
    if (tree && rowT) {
      tree.innerHTML = '';
      (function () {
        /* QA #418-8：预览树按「节点实际落点模块」分组并写明节点数，
           避免出现「新模块 0 个节点」这种与实际写入不一致的观感 */
        var groups = [];
        ops.concat(conflictOps).forEach(function (o) {
          var key = o.moduleId ? ('id:' + o.moduleId) : ('tmp:' + (o.moduleTmp || ''));
          var g = groups.filter(function (x) { return x.key === key; })[0];
          if (!g) {
            var label;
            if (o.moduleId) {
              var mm = mods.filter(function (x) { return x.module_id === o.moduleId; })[0];
              label = (mm || {}).name || '当前模块';
            } else {
              var nm = newModules.filter(function (x) { return x.tmp === o.moduleTmp; })[0];
              label = (nm || {}).name || '按模块名新建';
            }
            g = { key: key, t: label, b: o.moduleId ? '已有模块' : '新建模块', c: o.moduleId ? 'outline' : 'green', n: 0 };
            groups.push(g);
          }
          g.n++;
        });
        return groups.map(function (g) { return { t: g.t + '（' + g.n + ' 个节点）', b: g.b, c: g.c }; });
      })()
        .forEach(function (x) {
          var el = rowT.cloneNode(true);
          var spans = qa('span', el);
          if (spans[0]) spans[0].textContent = x.t;
          var bdg = q('.badge', el);
          if (bdg) { bdg.textContent = x.b; bdg.className = 'badge ' + x.c; }
          tree.appendChild(el);
        });
      ops.forEach(function (o) {
        var el = rowT.cloneNode(true);
        el.className = 'preview-row indent';
        var spans = qa('span', el);
        if (spans[0]) spans[0].textContent = (o.number ? o.number + ' ' : '') + o.title;
        var bdg = q('.badge', el);
        if (bdg) { bdg.textContent = o.mode === 'update' ? '更新' : '新建'; bdg.className = 'badge ' + (o.mode === 'update' ? 'amber' : 'green'); }
        tree.appendChild(el);
      });
      conflictOps.forEach(function (o) {
        var el = rowT.cloneNode(true);
        el.className = 'preview-row indent';
        var spans = qa('span', el);
        if (spans[0]) spans[0].textContent = (o.number ? o.number + ' ' : '') + o.title;
        var bdg = q('.badge', el);
        if (bdg) { bdg.textContent = '匹配键冲突'; bdg.className = 'badge red'; }
        el.dataset.zfConflictRow = o.tmp || o.title;
        tree.appendChild(el);
      });
    }
    try { zoImportPlanEditor(plan); } catch (e) { console.error(e); }
    try { zoImportSideEffects(); } catch (e) { console.error(e); }
    return plan;
  }
  /* QA #424-2：撤销回执必须可见且持久——成功把批次移出列表并留一条回执行，
     失败把原因写在行内、按钮恢复可点，绝不静默。 */
  var zoUndoNotes = [];
  function zoUndoBatchId(b) { return b && (b.id || b.batch_id || b.batch || ''); }
  function zoBatchLabel(b) {
    var l = b && (b.label || '');
    return l || ('批次 ' + String(zoUndoBatchId(b) || '').slice(0, 8));
  }
  /* QA #434：撤销态的唯一读取口径 —— 顶层 undone_at 优先，其次回执 json 的 undoneAt/undone_at，
     再其次本次会话内的成功标记（避免撤销后重载把行又拉回可撤销列表）。 */
  var zoUndoneSession = {};
  function zoBatchReceipt(b) {
    var rc = b && b.receipt;
    if (typeof rc === 'string') { try { rc = JSON.parse(rc); } catch (e) { rc = {}; } }
    var out = {};
    if (rc && typeof rc === 'object') { for (var k in rc) { if (Object.prototype.hasOwnProperty.call(rc, k)) out[k] = rc[k]; } }
    return out;
  }
  function zoBatchUndoneAt(b) {
    if (!b) return null;
    var id = zoUndoBatchId(b);
    if (id && zoUndoneSession[id]) return zoUndoneSession[id];
    if (b.undone_at) return b.undone_at;
    var rc = zoBatchReceipt(b);
    return rc.undoneAt || rc.undone_at || null;
  }
  function zoBatchUndoneSince(b) {
    var at = zoBatchUndoneAt(b);
    if (!at || at === true) return '';
    var d = new Date(at);
    if (isNaN(d.getTime())) return '';
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }
  function zoBatchMarkUndone(id) {
    var at = new Date().toISOString();
    if (id) zoUndoneSession[id] = at;
    D.batches = (D.batches || []).map(function (b) {
      if (zoUndoBatchId(b) !== id) return b;
      var copy = {};
      for (var k in b) { if (Object.prototype.hasOwnProperty.call(b, k)) copy[k] = b[k]; }
      copy.receipt = zoBatchReceipt(b);
      copy.receipt.undoneAt = copy.receipt.undoneAt || at;
      copy.undone_at = copy.undone_at || at;
      return copy;
    });
    return at;
  }
  function zoBatchUndoneStyle() {
    if (q('#zfBatchUndoneStyle')) return;
    var st = document.createElement('style');
    st.id = 'zfBatchUndoneStyle';
    st.textContent = '.zf-batch-undone{opacity:.6;background:var(--surface-2,#f6f8f6)}'
      + '.zf-batch-undone .version-copy strong{color:var(--muted,#7b8781)}'
      + '.zf-batch-undone [data-undo-batch]{cursor:not-allowed}';
    document.head.appendChild(st);
  }
  /* 已撤销的批次行就地置灰：徽标改「已撤销」、撤销按钮禁用，不留可点入口 */
  function zoBatchUndoneRow(el, b) {
    if (!el) return;
    el.classList.add('zf-batch-undone');
    el.setAttribute('data-zf-batch-undone', '1');
    var bdg = q('.badge', el);
    if (bdg) { bdg.textContent = '已撤销'; bdg.className = 'badge outline'; }
    var copy = q('.version-copy', el);
    if (copy && !q('.zf-undo-msg', copy)) {
      var at = zoBatchUndoneSince(b);
      var m = document.createElement('small');
      m.className = 'zf-undo-msg';
      m.style.cssText = 'display:block;margin-top:4px;color:var(--muted,#7b8781)';
      m.textContent = (at ? ('已于 ' + at + ' 撤销') : '已撤销') + '，不可再次撤销';
      copy.appendChild(m);
    }
    var btn = q('[data-undo-batch]', el);
    if (btn) { btn.disabled = true; btn.textContent = '已撤销'; btn.dataset.undoDone = '1'; btn.dataset.undoBusy = ''; }
  }
  function renderBatches() {
    var host = q('#importBatchList');
    var tpl = tmpl(host);
    if (!host || !tpl) return;
    zoBatchUndoneStyle();
    /* QA #434：已撤销的批次不再进入可撤销列表（无按钮、不可再点），
       另留一行置灰「已撤销」痕迹——刷新后仍能判断该批已撤销，不再显示「成功」。 */
    var live = (D.batches || []).filter(function (b) { return !zoBatchUndoneAt(b); });
    var undone = (D.batches || []).filter(function (b) { return !!zoBatchUndoneAt(b); });
    host.innerHTML = '';
    zoUndoNotes.slice(0, 5).forEach(function (n) {
      var note = document.createElement('div');
      note.className = 'position-note zf-undo-receipt';
      note.style.cssText = 'margin:0 0 8px;color:var(--green,#0f7b4f)';
      var t = n.at || new Date();
      note.textContent = '批次「' + (n.label || n.id) + '」已撤销 · ' +
        (n.nodes != null ? ('回滚 ' + n.nodes + ' 个节点') : '该批写入已回滚') +
        (n.blocks != null ? ('、' + n.blocks + ' 个区块') : '') +
        ' · ' + ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2) +
        '（后续手写内容未受影响）';
      host.appendChild(note);
    });
    var notedIds = zoUndoNotes.map(function (n) { return n.id; });
    undone.slice(0, 5).forEach(function (b) {
      var bid = zoUndoBatchId(b);
      if (notedIds.indexOf(bid) >= 0) return;   /* 本次会话已有回执行，不重复展示 */
      var line = document.createElement('div');
      line.className = 'position-note zf-batch-receipt';
      line.setAttribute('data-zf-batch-undone', bid);
      line.style.cssText = 'margin:0 0 8px;color:var(--muted,#7b8781)';
      var badge = document.createElement('span');
      badge.className = 'badge outline';
      badge.textContent = '已撤销';
      line.appendChild(badge);
      var at = zoBatchUndoneSince(b);
      line.appendChild(document.createTextNode(
        ' 批次「' + zoBatchLabel(b) + '」' + (at ? (' 已于 ' + at + ' 撤销') : ' 已撤销') + '，不可再次撤销（后续手写内容未受影响）'));
      host.appendChild(line);
    });
    if (!live.length) {
      if (undone.length) return;   /* 有已撤销留痕就不再顶「暂无导入批次」 */
      var empt = document.createElement('div');
      empt.className = 'position-note';
      empt.innerHTML = '<span><svg><use href="#i-check"/></svg></span><span><strong>暂无导入批次</strong> 每次确认写入都会生成批次与回执，可按批次精确撤销。</span>';
      host.appendChild(empt);
      return;
    }
    live.forEach(function (b) {
      var el = tpl.cloneNode(true);
      var bid = zoUndoBatchId(b);
      set(el, '.version-copy strong', zoBatchLabel(b));
      var rc = zoBatchReceipt(b);
      /* BUG-087：回执必须带模板版本号 —— 顶层列（SQL #15 由 fn_batch_list 带出）优先，
         其次回执 json 里的 templateVersion；都没有就如实写「未记录」 */
      var tv = b.template_version || rc.template_version || rc.templateVersion || '';
      set(el, '.version-copy small', when(b.created_at) + ' · 新建 ' + (rc.created || 0) + '、更新 ' + (rc.updated || 0) + ' · 模板 ' + (tv || '未记录'));
      var tvBadge = document.createElement('span');
      tvBadge.className = 'badge ' + (tv ? 'green' : 'outline');
      tvBadge.setAttribute('data-zf-batch-tpl', '1');
      tvBadge.textContent = tv ? ('模板 ' + tv) : '模板 未记录';
      var strongEl = q('.version-copy strong', el);
      if (strongEl && strongEl.parentNode) strongEl.parentNode.insertBefore(tvBadge, strongEl.nextSibling);
      var btn = q('[data-undo-batch]', el);
      if (btn) { btn.dataset.undoBatch = bid; btn.disabled = false; btn.textContent = '按批次撤销'; btn.dataset.undoDone = ''; btn.dataset.undoBusy = ''; }
      host.appendChild(el);
    });
  }

  /* ---------- 导出与数据安全 ---------- */
  function download(filename, content, type) {
    var blob = new Blob([content], { type: type || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function renderData() {
    var host = q('#versionList');
    var tpl = tmpl(host);
    if (host && tpl) {
      /* 批次二十六（BUG-079）：模块筛选栏 + 服务端 p_module 过滤结果 */
      try { zoVerBarEnsure(host); } catch (e) { console.error(e); }
      var zoomRows = zoVerRows();
      host.innerHTML = '';
      if (!zoomRows.length) {
        var note = document.createElement('div');
        note.className = 'position-note';
        note.innerHTML = '<span><svg><use href="#i-archive"/></svg></span><span><strong>尚无整库版本</strong> 每次手动里程碑或导入前会自动存档，payload 只在服务端可读。</span>';
        host.appendChild(note);
      }
      zoomRows.forEach(function (v) {
        var el = tpl.cloneNode(true);
        var scopeName = zoVerModuleName(v.scope_module);
        set(el, '.version-copy strong', v.label || '整库版本');
        set(el, '.version-copy small', when(v.created_at) + ' · ' + (v.kind || 'manual') + ' · ' + (v.bytes ? Math.round(v.bytes / 1024) + ' KB' : '')
          + ' · 归属：' + (scopeName || '未归属模块') + (v.note ? ' · 备注：' + v.note : ''));
        var btn = qa('.btn', el)[0];
        if (btn) { btn.dataset.rollback = v.id; btn.textContent = '只读回看'; }
        var bdg = q('.badge', el);
        if (bdg) { bdg.textContent = v.kind === 'milestone' ? '里程碑' : '自动'; bdg.className = 'badge ' + (v.kind === 'milestone' ? 'green' : 'outline'); }
        /* scope_module 标记：有归属显示模块名，无归属如实写「未归属」 */
        var sc = document.createElement('span');
        sc.className = 'badge ' + (scopeName ? 'blue' : 'outline') + ' zf-ver-scope';
        sc.dataset.zfVerScopeBadge = v.id;
        sc.textContent = scopeName ? ('模块：' + scopeName) : '未归属模块';
        if (bdg && bdg.parentNode) bdg.parentNode.insertBefore(sc, bdg.nextSibling); else el.appendChild(sc);
        /* 打标 / 备注两个入口（fn_version_scope / fn_version_note） */
        var ops = document.createElement('div');
        ops.className = 'zf-ver-ops';
        var bScope = document.createElement('button');
        bScope.type = 'button'; bScope.className = 'btn btn-sm btn-ghost';
        bScope.dataset.zfVerScope = v.id; bScope.textContent = '归属模块';
        var bNote = document.createElement('button');
        bNote.type = 'button'; bNote.className = 'btn btn-sm btn-ghost';
        bNote.dataset.zfVerNote = v.id; bNote.textContent = '备注';
        ops.appendChild(bScope); ops.appendChild(bNote);
        el.appendChild(ops);
        host.appendChild(el);
      });
      try { zoVerHintPaint(); } catch (e) { console.error(e); }
    }
    var st = D.stats || {};
    var lbb = q('#lastBackupBadge');
    if (lbb) lbb.textContent = st.lastBackupAt ? ('上次备份：' + when(st.lastBackupAt) + ' · ' + Math.round((st.lastBackupBytes || 0) / 1024) + ' KB') : '上次备份：暂无';
    var sa = q('#sidebarBackupAt'); if (sa) sa.textContent = st.lastBackupAt ? ('上次备份 · ' + when(st.lastBackupAt)) : '尚无备份';
    set(q('#page-data'), '#bkRow1', '文本表：模块 ' + (st.modules || 0) + '、节点 ' + (st.nodes || 0) + '、区块 ' + (st.blocks || 0) + '、关联 ' + (st.relations || 0));
    set(q('#page-data'), '#bkRow2', '整理与关联：待确认 ' + (st.pendingItems || 0) + ' · 待连接 ' + (st.pendingLinks || 0));
    var sens = Object.keys(D.blocks).reduce(function (a, k) { return a + D.blocks[k].filter(function (b) { return b.is_sensitive; }).length; }, 0);
    set(q('#page-data'), '#bkRow4', '敏感区块：' + sens + ' 条（导出按占位过滤）');
    set(q('#page-data'), '#exportHint', '本次导出将按占位过滤 ' + sens + ' 条敏感区块；标题与正文均不出现在包内。');
    set(q('#page-data'), '#schemaVersionNote', '模型版本 v' + (st.schemaVersion || '—'));
    var vbytes = D.versions.reduce(function (a, v) { return a + (v.bytes || 0); }, 0);
    set(q('#page-data'), '#verSizeText', (vbytes ? Math.round(vbytes / 1024) + ' KB' : '0 KB') + ' / 500 MB');
    var vb = q('#verSizeBar'); if (vb) vb.style.width = pct(vbytes, 500 * 1024 * 1024) + '%';
    var sel = q('#exportScope');
    if (sel) {
      var cur = sel.value;
      sel.innerHTML = '<option value="">全部模块</option>';
      D.modulesActive.forEach(function (m) { var o = document.createElement('option'); o.value = m.module_id; o.textContent = m.name; sel.appendChild(o); });
      if (cur && sel.querySelector('option[value="' + cur + '"]')) sel.value = cur;
    }
    /* BUG-086：导出页渲染时挂载阅读版入口并给三张卡接线（旧实现只有定义、0 个调用点） */
    try { zoExportButtonsEnsure(); } catch (e) { console.error(e); }
    /* BUG-167（QA-38）：导出「预览」按钮去桩接线 */
    try { zoExportPreviewBtnEnsure(); } catch (e) { console.error(e); }
  }

  /* ---------- 未接入页面的诚实说明 ---------- */
  function gap(pageId, title, detail) {
    var page = q('#page-' + pageId);
    if (!page || q('.zf-gap', page)) return;
    var box = document.createElement('div');
    box.className = 'position-note zf-gap';
    box.innerHTML = '<span><svg><use href="#i-clock"/></svg></span><span><strong></strong> <span class="zf-gap-text"></span></span>';
    set(box, 'strong', title);
    set(box, '.zf-gap-text', detail);
    page.insertBefore(box, page.children[1] || null);
  }
  function renderGaps() {
    gap('app', '已移除', '原「功能中心」是运行时注入的并行脚手架页，不属她设计的 18 页，未纳入本次接线。');
  }

  /* ---------- 写操作接管（捕获阶段拦截，替掉原型的假写入） ---------- */
  function afterWrite(msg) {
    return function (r) {
      toast(msg);
      return loadAll().then(renderAll);
    };
  }
  function fail(e) {
    if (e && e.code === 'unauthenticated') return;
    toast('操作失败：' + (e && e.message ? e.message : e));
  }
  function val(sel) { var el = q(sel); return el ? el.value.trim() : ''; }

  /* ---------- 标签编辑：接 nodes.tags 真实字段（写路径 fn_node_update 白名单含 tags） ---------- */
  function fillTagModal() {
    var n = nodeById(current.nodeId);
    var ta = q('#tagInput');
    if (ta) ta.value = (n && n.tags && n.tags.length) ? n.tags.join('\n') : '';
    var hint = q('#tagHint');
    if (hint) {
      hint.textContent = n
        ? ('当前节点：' + (n.number ? n.number + ' ' : '') + n.title +
           (n.tags && n.tags.length ? '｜已有 ' + n.tags.length + ' 个标签' : '｜暂无标签'))
        : '当前未选中节点';
    }
  }
  function tagLines() {
    var ta = q('#tagInput');
    var raw = (ta ? ta.value : '').split('\n');
    var out = [];
    raw.forEach(function (s) { var v = s.trim(); if (v && out.indexOf(v) < 0) out.push(v); });
    return out;
  }
  function sameTags(a, b) {
    a = a || []; b = b || [];
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  /* ---------- 命令面板：接真实搜索，替掉原型静态结果 ---------- */
  function paintCommand(items, labelText) {
    var host = q('#commandResults');
    if (!host) return;
    host.innerHTML = '';
    var label = document.createElement('span');
    label.className = 'command-label';
    label.textContent = labelText;
    host.appendChild(label);
    if (!items.length) {
      var none = document.createElement('span');
      none.className = 'command-empty muted';
      none.style.padding = '18px';
      none.textContent = '没有匹配结果';
      host.appendChild(none);
      return;
    }
    items.slice(0, 6).forEach(function (it) {
      var btn = document.createElement('button');
      btn.className = 'command-result';
      btn.innerHTML = '<div class="result-icon"><svg><use href="#i-book"/></svg></div><span><strong></strong><small></small></span><svg><use href="#i-arrow"/></svg>';
      set(btn, 'strong', it.title);
      set(btn, 'small', it.sub || '');
      btn.addEventListener('click', function (e) {
        e.stopPropagation(); e.preventDefault();
        var u = ui(); if (u.closeModals) u.closeModals();
        /* 批次四：模块命中先进模块页，节点/区块进节点页，其余按 route 落到列表页 */
        if (it.moduleId) gotoModule(it.moduleId);
        else if (it.nodeId) openNode(it.nodeId); else nav(it.route || 'search');
      });
      host.appendChild(btn);
    });
  }
  function renderCommand(kw) {
    var term = (kw || '').trim();
    if (!term) {
      var recent = D.nodes.slice()
        .sort(function (a, b) { return (a.sort_index || 0) - (b.sort_index || 0); })
        .slice(0, 4)
        .map(function (n) {
          return { title: (n.number ? n.number + ' ' : '') + n.title,
                   sub: (n.status || '') + (n.module_name ? ' · ' + n.module_name : ''),
                   nodeId: n.id };
        });
      paintCommand(recent, '最近访问与推荐');
      return;
    }
    API.search(term).then(function (r) {
      paintCommand(((r && r.items) || []).map(function (x) {
        return { title: x.title, sub: (x.type || '') + (x.snippet ? ' · ' + x.snippet : ''), nodeId: x.nodeId, moduleId: x.moduleId, route: x.route };
      }), '搜索「' + term + '」');
    }).catch(function () { paintCommand([], '搜索「' + term + '」'); });
  }


  /* ---------- 新建节点表单（BUG-022：编号提取 / 位置说明 / 父节点） ----------
     index.html 逐字节冻结，缺项一律运行时补齐：补 #newNodeNumber、给「位置说明」输入框认领 id、
     父节点下拉从静态示例换成当前模块真实节点（带层级缩进），标题里的编号自动提取 */
  function nodeTreeOptions(moduleId) {
    var list = moduleNodes(moduleId).slice();
    if (!list.length) return [];
    var ids = {}, kids = {};
    list.forEach(function (n) { ids[n.id] = true; });
    list.forEach(function (n) {
      var pid = (n.parent_id && ids[n.parent_id]) ? n.parent_id : '__root';
      (kids[pid] = kids[pid] || []).push(n);
    });
    Object.keys(kids).forEach(function (k) {
      kids[k].sort(function (a, b) { return (a.sort_index || 0) - (b.sort_index || 0); });
    });
    var out = [];
    (function walk(pid, depth) {
      (kids[pid] || []).forEach(function (n) {
        out.push({ id: n.id, depth: depth, label: (n.number ? n.number + ' ' : '') + n.title });
        walk(n.id, depth + 1);
      });
    })('__root', 0);
    return out;
  }
  /* BUG-142（PM-26）：新建模块弹窗「备注」输入框（无 id）按 label 文本认领，补稳定 id 供读取 */
  function zoModuleNoteInput() {
    var m = q('#moduleModal'); if (!m) return null;
    var hit = qa('label.field', m).filter(function (lb) {
      var sp = q('span', lb);
      return sp && sp.textContent.replace(/\s/g, '') === '备注';
    })[0];
    var inp = hit ? q('input,textarea', hit) : null;
    if (inp && !inp.id) inp.id = 'newModuleNote';
    return inp;
  }
  function extractNodeNumber(title) {
    var m = String(title || '').trim().match(/^((?:[A-Za-z]{2,}-)?\d+(?:\.\d+)*)\s+/);
    if (!m) return '';
    var tok = m[1];
    /* 不带小数点的纯数字只认 1~2 位：避免把「2026 年规划」这类年份当成节点编号 */
    if (tok.indexOf('.') < 0 && tok.replace(/[^0-9]/g, '').length > 2) return '';
    return tok;
  }
  /* BUG-144（PM-36）：标题自带的前缀编号与编号字段同值时剥离，「1.1 1.1 标题」不再复现；
     仅在剩余文本非空时剥（防止标题被剥空），编号里的点号按字面转义 */
  function zoStripNumPrefix(number, title) {
    var num = String(number || '').trim(), t = String(title || '').trim();
    if (!num || !t) return t;
    var esc = num.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var m = t.match(new RegExp('^' + esc + '\\s+(.+)$'));
    return m ? m[1].trim() : t;
  }
  function refreshNodeNumberHint() {
    var hint = q('#newNodeNumberHint');
    if (!hint) return;
    if (val('#newNodeNumber')) { hint.textContent = ''; return; }
    var n = extractNodeNumber(val('#newNodeTitle'));
    /* 只在真的提取到编号时提示，默认态保持安静 */
    hint.textContent = n ? ('将从标题提取编号：' + n + '（保存时标题去掉这段前缀）') : '';
  }
  function ensureNodeForm() {
    var modal = q('#nodeModal');
    if (!modal) return;
    var titleEl = q('#newNodeTitle');
    /* 「位置说明」输入框在冻结页面里没有 id，按所属 label 文案认领一次（其 placeholder 不含「位置说明」） */
    if (!q('#newNodePath')) {
      Array.prototype.slice.call(modal.querySelectorAll('label')).forEach(function (lab) {
        if (!/位置说明/.test(lab.textContent || '')) return;
        var inp = lab.querySelector('input');
        if (inp && !inp.id) inp.id = 'newNodePath';
      });
    }
    /* 编号输入框：留空即从标题提取 */
    if (!q('#newNodeNumber') && titleEl && titleEl.parentNode && titleEl.parentNode.parentNode) {
      var field = document.createElement('label');
      field.className = 'field';
      field.id = 'newNodeNumberField';
      field.innerHTML = '<span>节点编号（留空则从标题自动提取）</span>' +
        '<input id="newNodeNumber" placeholder="例如：2.1.5">' +
        '<span class="form-hint" id="newNodeNumberHint"></span>';
      titleEl.parentNode.parentNode.insertBefore(field, titleEl.parentNode.nextSibling);
    }
    /* 父节点下拉：静态示例换成当前模块真实节点 */
    var sel = q('#newNodeParent');
    if (sel) {
      var opts = nodeTreeOptions(current.moduleId);
      var sig = String(current.moduleId || '') + '|' + opts.map(function (o) { return o.id; }).join(',');
      if (sel.dataset.zfSig !== sig) {
        var keep = sel.value;
        sel.innerHTML = '';
        var root = document.createElement('option');
        root.value = '';
        root.textContent = '作为模块根节点';
        sel.appendChild(root);
        opts.forEach(function (o) {
          var op = document.createElement('option');
          op.value = o.id;
          op.textContent = new Array(o.depth + 1).join('　') + o.label;
          sel.appendChild(op);
        });
        sel.dataset.zfSig = sig;
        sel.value = keep && opts.some(function (o) { return o.id === keep; }) ? keep : '';
      }
    }
    refreshNodeNumberHint();
  }


  /* ---------- BUG-052：导入中心「复制给 AI 的模板指令」 ----------
     模板语法取自 parser.js 的字段白名单（原大纲/我的理解/易混淆/例子与案例/待确认/自定义）
     与控制字段（关联/来源/状态/标签），层级规则取自 parseTemplate（# 模块、## 起为节点）。 */
  var ZF_AI_PROMPT = [
    '【知返 · 整理稿转换指令】',
    '把下面这段原始内容，整理成「知返」可直接导入的结构化模板。只输出模板正文，不要解释、不要寒暄、不要前后说明，也不要用三反引号代码围栏包裹。',
    '',
    '一、层级（标题前 # 的数量表示层级）',
    '- # 模块名：一个主题域，全文只出现一次',
    '- ## 章节名：模块下的一级分类',
    '- ### 节点标题、#### 子节点：逐层下钻，最多 6 个 #，不要跳级',
    '- 标题写成「编号 标题」，编号形如 2.1.1；原文有编号就沿用，没有就只写标题',
    '',
    '二、节点下逐行写字段，一行一个，只写有内容的，不要留空字段占位',
    '[位置说明] 这个节点解决什么问题、边界在哪',
    '[我的理解] 用你自己的话写 2 到 4 句，不要照抄原文',
    '[原大纲] 原文要点，可以多段，每段单独一行，行首不要加 # 或方括号',
    '[易混淆] 容易混为一谈的概念与区别',
    '[例子与案例] 具体例子或现场场景',
    '[待确认] 还没想清楚、需要人去核实的点',
    '[关联] 关联类型｜目标节点的编号或标题｜说明',
    '[来源] 来源类型｜出处｜时间｜可信度',
    '[状态] 未整理 / 整理中 / 已整理 / 待补充',
    '[标签] 标签之间用顿号或空格分隔',
    '',
    '三、硬性要求',
    '1. 一个节点只写一条 [我的理解]，同一字段行不要重复出现两次。',
    '2. [关联] 必须是三段，用全角竖线 ｜ 分隔，第二段写清目标节点的编号或标题；写不出目标就先不写这一行。',
    '3. [来源] 四段齐全，缺项统一写「待核实」。',
    '4. 不要把对话痕迹写进模板，例如「好的」「以下是整理稿」「如需调整请告诉我」这类句子。',
    '5. 不要编造原文没有的事实、数字和结论；拿不准的写进 [待确认]。',
    '',
    '四、以下是我的原始内容',
    '（在此粘贴你的原始内容）'
  ].join('\n');

  /* 剪贴板写入：优先异步 Clipboard API；非安全上下文 / 权限被拒 → execCommand 兜底；都失败返回 false */
  function zfCopyText(text) {
    return new Promise(function (resolve) {
      var settle = function (ok) { resolve(!!ok); };
      var legacy = function () {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', 'readonly');
        ta.setAttribute('aria-hidden', 'true');
        ta.style.position = 'fixed';
        ta.style.top = '0';
        ta.style.left = '-9999px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        var done = false;
        try {
          ta.focus();
          ta.select();
          if (ta.setSelectionRange) ta.setSelectionRange(0, ta.value.length);
          done = !!(document.execCommand && document.execCommand('copy'));
        } catch (e) { done = false; }
        if (ta.parentNode) ta.parentNode.removeChild(ta);
        settle(done);
      };
      /* window.isSecureContext 为 false（http 页面）时 clipboard API 不可用，直接降级 */
      if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext !== false) {
        try { navigator.clipboard.writeText(text).then(function () { settle(true); }, function () { legacy(); }); }
        catch (e) { legacy(); }
      } else { legacy(); }
    });
  }
  function zfTagCopyBtn() {
    var btn = q('#aiImportOptions .btn');
    if (!btn) return null;
    if (!btn.id) btn.id = 'zfCopyAiBtn';
    if (btn.hasAttribute('data-toast')) btn.removeAttribute('data-toast');
    btn.setAttribute('aria-label', '复制给 AI 的模板指令');
    return btn;
  }
  function closeCopyPanel() {
    var p = q('#zfCopyPanel');
    if (p && p.parentNode) p.parentNode.removeChild(p);
  }
  function openCopyPanel(text) {
    ensureUiStyle();
    closeCopyPanel();
    var box = document.createElement('div');
    box.id = 'zfCopyPanel';
    box.className = 'zf-copy-panel';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.innerHTML = '<h3>浏览器未放行自动复制，请手动复制</h3>' +
      '<p>指令已全选在下框，按 Ctrl/Cmd + C 即可；也可以点「再试一次」让浏览器重新申请剪贴板权限。</p>' +
      '<textarea readonly spellcheck="false"></textarea>' +
      '<div class="zf-copy-actions"><button class="btn btn-sm" id="zfCopyClose"><span>关闭</span></button>' +
      '<button class="btn btn-primary btn-sm" id="zfCopyRetry"><span>再试一次</span></button></div>';
    document.body.appendChild(box);
    var ta = q('textarea', box);
    if (ta) {
      ta.value = text;
      try { ta.focus(); ta.select(); if (ta.setSelectionRange) ta.setSelectionRange(0, ta.value.length); } catch (e) {}
    }
  }
  function zfCopyAiTemplate(retry) {
    zfTagCopyBtn();
    zfCopyText(ZF_AI_PROMPT).then(function (ok) {
      if (ok) { closeCopyPanel(); toast('AI 模板指令已复制到剪贴板，可直接粘贴给任意 AI'); return; }
      openCopyPanel(ZF_AI_PROMPT);
      toast(retry ? '仍未拿到剪贴板权限，请在下框中手动复制' : '浏览器未放行自动复制，已改为手动复制');
    });
  }

  /* ---------- A-08：右上角头像菜单（编辑昵称头像 / 退出登录） ---------- */
  function closeTopMenu() {
    if (!GATE.top || GATE.top.hidden) return;
    GATE.top.hidden = true;
    var chip = q('#zfTopProfile'); if (chip) chip.setAttribute('aria-expanded', 'false');
  }
  function ensureTopMenu() {
    ensureUiStyle();
    if (GATE.top) return GATE.top;
    var menu = document.createElement('div');
    menu.id = 'zfTopMenu';
    menu.className = 'zf-menu';
    menu.hidden = true;
    menu.setAttribute('role', 'menu');
    menu.innerHTML =
      '<button class="zf-menu-item" role="menuitem" id="zfTopMenuEdit">' + ZF_ICON_SETTINGS + '<span>编辑昵称头像</span></button>' +
      '<button class="zf-menu-item" role="menuitem" id="zfTopMenuLogout">' + ZF_ICON_LOGOUT + '<span>退出登录</span></button>';
    document.body.appendChild(menu);
    window.addEventListener('resize', closeTopMenu);
    window.addEventListener('scroll', closeTopMenu, true);
    GATE.top = menu;
    return menu;
  }
  function toggleTopMenu() {
    closeProfileMenu();
    var menu = ensureTopMenu(); if (!menu) return;
    var chip = q('#zfTopProfile');
    if (!menu.hidden) { closeTopMenu(); return; }
    menu.hidden = false;
    var r = chip ? chip.getBoundingClientRect() : { right: window.innerWidth - 16, top: 26, bottom: 64 };
    var w = 208, left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8));
    var h = menu.offsetHeight;
    var top = r.bottom + 8;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 8);
    menu.style.left = Math.round(left) + 'px';
    menu.style.top = Math.round(top) + 'px';
    if (chip) chip.setAttribute('aria-expanded', 'true');
  }

  var CLICK = {
    '#unlockBtn': function () { doLogin(); },
    '#forgotLink': function () { authView('forgot'); },
    '#forgotBackBtn': function () { authView('login'); },
    '#forgotSendBtn': function () { doForgotSend(); },
    '#resetBackBtn': function () { authView('login'); },
    '#resetSaveBtn': function () { doResetSave(); },
    '#resetResendBtn': function () { doForgotSend(); },
    '#zfProfileSave': function () { saveProfile(); },
    '#zfProfileCancel,#zfProfileClose': function () { closeProfileModal(); },
    '#zfAvatarPick': function () { var f = q('#zfAvatarFile'); if (f) f.click(); },
    '#zfAvatarClear': function () { setProfileDraftAvatar(''); },
    '#addInboxBtn': function () {
      var t = val('#inboxInput'); if (!t) { var i = q('#inboxInput'); if (i) i.focus(); toast('先写一点内容再保存'); return; }
      API.inboxAdd(t, zoInboxNoteValue('inbox')).then(function () { q('#inboxInput').value = ''; zoInboxNoteClear('inbox'); }).then(afterWrite('已放入收件箱')).catch(fail);
    },
    '#heroSaveBtn': function () {
      /* 批次十八：原先空值直接 return，点了像按钮坏了；与 #addInboxBtn / #saveQuickNote 统一给提示并聚焦 */
      var t = val('#heroQuickInput');
      if (!t) { var hi = q('#heroQuickInput'); if (hi) hi.focus(); toast('先写一点内容再保存'); return; }
      API.inboxAdd(t, zoInboxNoteValue('hero')).then(function () { q('#heroQuickInput').value = ''; zoInboxNoteClear('hero'); }).then(afterWrite('已放入收件箱')).catch(fail);
    },
    '#saveQuickNote': function () {
      var t = val('#quickNoteInput'); if (!t) { toast('先写一点内容再保存'); return; }
      API.inboxAdd(t, zoInboxNoteValue('quick')).then(function () { q('#quickNoteInput').value = ''; zoInboxNoteClear('quick'); var m = ui().closeModals; if (m) m(); }).then(afterWrite('已放入收件箱')).catch(fail);
    },
    '#saveModuleBtn': function () {
      var name = val('#newModuleName'); if (!name) { toast('请填写模块名称'); return; }
      /* BUG-142（PM-26）：冻结弹窗「备注」输入框无 id 未接线、备注静默丢失 —— 运行时按 label 文本认领并补 id */
      var noteEl = zoModuleNoteInput();
      var note = noteEl ? noteEl.value.trim() : '';
      /* BUG-043：建模块成功后直接用 RPC 返回的真实 id 切到该模块，消掉「建完模块立刻建节点」时 current.moduleId 还指向旧模块的竞态 */
      var createdId = '';
      API.createModule(name, val('#newModuleDesc'), note).then(function (r) {
        q('#newModuleName').value = ''; var d = q('#newModuleDesc'); if (d) d.value = '';
        if (noteEl) noteEl.value = '';
        if (r && r.id) { current.moduleId = r.id; justCreatedModuleId = r.id; createdId = r.id; }
        var m = ui().closeModals; if (m) m();
        return r;
      }).then(function (r) {
        var msg = '模块已创建';
        if (note) msg += (r && r.noteSaved) ? '，备注已写入' : ('；备注未落库（' + ((r && r.noteError) || '接口异常') + '）');
        return afterWrite(msg)(r);
      }).then(function () {
        /* 批403（BUG-316）：建后落点从「停在本页（模块页会被 renderAll 换成新模块，旧模块像消失）」
           改为统一回「知识总览」模块列表——current.moduleId 仍指向新模块（BUG-043 赋值语义原样保留，
           供建后立刻建节点链路），新模块卡由 zoMarkJustCreatedModule 高亮可辨识。 */
        try { nav('dashboard'); } catch (e) { console.error(e); }
        try { zoMarkJustCreatedModule(createdId); } catch (e) { console.error(e); }
      }).catch(fail);
    },
    /* ---------- 批次三：模块治理（全部运行时注入，index.html 未改） ---------- */
    '#zfModEdit': function () { openModEdit(); },
    '#zfModEditSave': function () { saveModEdit(); },
    '#zfModEditCancel,#zfModEditClose': function () { closeModEdit(); },
    '#zfModArchive': function () { var mod = curModule(); if (mod) toggleModuleArchive(mod.module_id, !mod.archived_at); },
    '#zfModUp': function () { moveModule(-1); },
    '#zfModDown': function () { moveModule(1); },
    '#zfModDelete': function () { openModDelete(); },
    '#zfDelConfirmBtn': function () { doModDelete(); },
    '#zfDelCancel,#zfDelClose': function () { closeModDelete(); },
    '#zfArchToggle': function () {
      var list = q('#zfArchList');
      if (!list) return;
      list.hidden = !list.hidden;
      refreshModAdmin(curModule());
    },
    '.zf-arch-unarchive': function (x) {
      var el = (x && x.el) || q('.zf-arch-unarchive');
      var id = (el && el.dataset) ? el.dataset.moduleId : '';
      if (id) toggleModuleArchive(id, false);
    },
    '#saveNodeBtn': function (o) {
      ensureNodeForm();
      var btn = (o && o.el) || q('#saveNodeBtn');
      /* BUG-041：在途期间直接丢弃后续点击（双击 0.13s 会建出两个同名节点） */
      if (nodeSaving) return;
      var title = val('#newNodeTitle'); if (!title) { toast('请填写节点标题'); return; }
      var modId = current.moduleId;
      var inActive = (D.modulesActive || []).some(function (m) { return m.module_id === modId; });
      /* BUG-044：刚建成功的模块要等 loadAll 回来才进 modulesActive，那段窗口是同步、不是归档——只对这一枚放行；
         其余情况按真实状态给话：确已归档说归档，查不到说同步中，不再把刚建的模块说成「已归档或不可用」。 */
      if (!inActive && !(modId && modId === justCreatedModuleId)) {
        var knownMod = modId ? (D.modules || []).filter(function (m) { return m.module_id === modId; })[0] : null;
        toast(!modId ? '请先在模块页选择一个模块，再新建节点'
          : knownMod && knownMod.archived_at ? '当前模块已归档，请先在模块页选择其他模块'
          : '模块信息同步中，请稍候重试');
        return;
      }
      if (inActive && modId === justCreatedModuleId) justCreatedModuleId = '';
      nodeSaving = true; setBusy(btn, true);
      /* 编号：手填优先，否则从标题提取 */
      var number = val('#newNodeNumber') || extractNodeNumber(title) || null;
      /* BUG-144（PM-36）：保存时剥离标题里与编号同源的前缀（「1.1 标题」+ 编号 1.1 → 标题「标题」） */
      if (number) title = zoStripNumPrefix(number, title) || title;
      /* BUG-090：这个输入框的标签是「位置说明」（M3-F02），不是结构路径 —— 不写进 nodes.path；
         path 只由后端按祖先链派生（M3-F01「路径层级与目录树一致」），这段话改落成「位置说明」区块 */
      var posText = val('#newNodePath');
      var parentId = val('#newNodeParent') || null;
      var skel = skeletonKeyOf(val('#newNodeSkeleton'));
      var conflictMsg = '', skelMsg = '', posMsg = '';
      var askedModuleName = (curModule() || {}).name || '';
      function doCreate(modId) {
      return API.createNode({ moduleId: modId, title: title, number: number, path: null, parentId: parentId }).then(function (r) {
        /* BUG-028：同模块内编号重复不阻断建节点，但必须把冲突对象明确回给用户 */
        if (r && r.numberConflict && r.numberConflict.length) {
          conflictMsg = '匹配键冲突：编号 ' + number + ' 已被' + r.numberConflict.map(function (c) {
            return '「' + (c.title || '未命名节点') + '」';
          }).join('、') + ' 占用（同模块 ' + r.numberConflict.length + ' 个）；导入按编号匹配时可能误判为同一节点';
        }
        q('#newNodeTitle').value = '';
        var numEl = q('#newNodeNumber'); if (numEl) numEl.value = '';
        var pathEl = q('#newNodePath'); if (pathEl) pathEl.value = '';
        var pEl = q('#newNodeParent'); if (pEl) pEl.value = '';
        refreshNodeNumberHint();
        var m = ui().closeModals; if (m) m();
        var nid = r && r.id;
        try { zoLinkDone(nid); } catch (e) { console.error(e); }
        if (!nid) return nid;
        /* BUG-090：位置说明先落成该节点唯一的「位置说明」区块（fn_block_create 已有，无新 SQL） */
        var afterPos = !posText ? Promise.resolve(nid)
          : API.createBlock(nid, { type: '位置说明', title: null, content: posText }).then(function () {
            posMsg = '，已写入位置说明';
            return nid;
          }).catch(function (e) {
            var why = (e && e.message) || '接口未就绪';
            posMsg = (/fn_block_create/.test(why) || (e && e.code === 'PGRST202'))
              ? '；位置说明未写入（区块接口不可用），节点已创建，请到节点页补填'
              : '；位置说明未写入（' + why + '），节点已创建';
            return nid;
          });
        if (skel === 'blank') return afterPos;
        /* BUG-030：骨架不再是前端占位——落区块标题、不写占位正文 */
        return afterPos.then(function () {
          return API.applySkeleton(nid, skel).then(function (s) {
            var c = s && s.createdCount;
            skelMsg = '，已应用骨架：' + (c == null ? '完成' : (c + ' 个区块标题'));
            return nid;
          }).catch(function (e) {
            var why = (e && e.message) || '接口未就绪';
            skelMsg = (/fn_skeleton_apply/.test(why) || (e && e.code === 'PGRST202'))
              ? '；骨架写入暂不可用（数据库脚本未执行），骨架区块未生成'
              : '；骨架未写入（' + why + '），节点已创建';
            return nid;
          });
        });
      });
      }
      /* BUG-043：模块不存在（P0001）→ 重解析真实模块集；同名模块在则用真实 id 自动重试一次，不在则给人话。
         不拿同一 id 盲重试、也不加人为延迟（延迟只会盖上真实错误）。 */
      doCreate(current.moduleId).catch(function (e) {
        if (!isModuleMissing(e)) throw e;
        if (!askedModuleName) { e.code = 'MODULE_GONE'; e.message = '当前模块已被删除或不可用，请到模块页重新选择模块后再建节点'; throw e; }
        return loadAll().then(function () {
          var hit = (D.modules || []).filter(function (m) { return !m.archived_at && m.name === askedModuleName; })[0];
          if (!hit) {
            var err = new Error('「' + askedModuleName + '」已被删除或不可用，请到模块页重新选择模块后再建节点');
            err.code = 'MODULE_GONE';
            throw err;
          }
          current.moduleId = hit.module_id;
          return doCreate(hit.module_id);
        });
      }).then(function (id) { return loadAll().then(function () { renderAll(); if (id) openNode(id); }); }).then(function () {
        toast((conflictMsg || '节点已创建') + posMsg + skelMsg);
        nodeSaving = false; setBusy(btn, false);
      }).catch(function (e) {
        nodeSaving = false; setBusy(btn, false);
        if (e && e.code === 'MODULE_GONE') { toast(e.message); return; }
        fail(e);
      });
    },
    '[data-open="relationModal"]': function () {
      var n = nodeById(current.nodeId);
      var src = q('#relationFrom');
      if (src) src.value = n ? ((n.number ? n.number + ' ' : '') + n.title) : '';
      if (!n) { toast('请先在左侧选择一个节点，再建立关联'); return; }
      var u = ui(); if (u.openModal) u.openModal('relationModal');
      else { var m = q('#relationModal'); if (m) m.hidden = false; }
    },
    '#saveRelationBtn': function () {
      /* 批次五十二：关联保存链路整体移交 mod-it14（目标类型解析 / 可信度与补充信息落库 / 待连接写入 / 幂等提示） */
      if (window.ZF_REL52 && window.ZF_REL52.save) { window.ZF_REL52.save(); return; }
      if (!current.nodeId || !nodeById(current.nodeId)) { toast('请先选择一个节点，再建立关联'); return; }
      var target = val('#relationTarget'), desc = val('#relationDesc'), type = q('#relationType') ? q('#relationType').value : '上游依赖';
      if (!target || !desc) { toast('目标对象与关联说明均为必填'); return; }
      var hit = D.active.filter(function (n) { return n.title === target || n.number === target || (n.number + ' ' + n.title) === target; })[0];
      if (!hit) { toast('目标节点不存在，请先创建或改用现有节点标题'); return; }
      var cycleText = '';
      API.createRelation({ from: current.nodeId, to: hit.id, type: type, note: desc }).then(function (r) {
        /* BUG-029：成环不阻断保存，但当场给出环路径；节点页另留常驻提示 */
        if (r && r.cycle && r.cycle.text) cycleText = r.cycle.text;
        q('#relationTarget').value = ''; q('#relationDesc').value = '';
        var m = ui().closeModals; if (m) m();
        return loadAll().then(renderAll);
      }).then(function () {
        toast(cycleText ? ('关联已建立，但检测到成环：' + cycleText + '（已保存，节点页常驻提示）') : '关联已建立，两端同步呈现');
      }).catch(fail);
    },
    '#savePendingBtn': function () { toast('新增待确认需绑定节点区块，当前请在对应对节点内登记（已列入缺口）'); },
    '#moduleImpactBtn': function () {
      API.moduleImpact(current.moduleId).then(function (r) {
        var d = r || {};
        toast('结构预演：本模块 ' + (d.nodes || 0) + ' 个节点 · 跨模块关联 ' + (d.crossRels || 0) + ' · 快照 ' + (d.snapshots || 0) + '（只读预演，未做写入）');
      }).catch(fail);
    },
    '#exportMarkdownBtn': function () {
      /* BUG-086（M9-F17）：主按钮按当前选中的导出卡分派；默认仍是模板格式，旧行为不变 */
      if (ZO_EXPORT_MODE === 'reader') { zoExportReaderClick(); return; }
      if (ZO_EXPORT_MODE === 'flash') { zoExportFlashcards(); return; }
      var md = zoExportTemplate(val('#exportScope'));
      if (!md) { toast('导出为空'); return; }
      download('知返-导入模板导出.md', md, 'text/markdown;charset=utf-8');
      toast('已按标准导入模板导出（含 [字段] 与 ｜关联，可回灌）'
        + (window.ZF_QA452 && window.ZF_QA452.skipped() ? '；已隐藏 ' + window.ZF_QA452.skipped() + ' 条敏感区块' : ''));
    },
    '#backupNowBtn': function () {
      API.backup().then(function (b) {
        download(b.filename, b.blob, 'application/json;charset=utf-8');
        toast('全量备份已生成（' + Math.round(b.bytes / 1024) + ' KB，遮罩区块 ' + b.maskedBlocks + '）');
      }).catch(fail);
    },
    '#restorePreviewBtn': function () { toast('恢复预检接口未开放，已列入缺口，不做假校验'); },
    '#saveVersionBtn': function () {
      API.createVersion('手动里程碑', true).then(afterWrite('整库里程碑已保存')).catch(fail);
    },
    '[data-open="tagModal"]': function () {
      fillTagModal();
      var u = ui();
      if (u.openModal) u.openModal('tagModal');
      else { var m = q('#tagModal'); if (m) m.hidden = false; }
    },
    '#saveTagsBtn': function () {
      var n = nodeById(current.nodeId);
      if (!n) { toast('请先选择节点'); return; }
      var next = tagLines();
      if (sameTags(n.tags || [], next)) {
        var u0 = ui(); if (u0.closeModals) u0.closeModals();
        toast('标签未变化');
        return;
      }
      API.updateNode(n.id, { tags: next })
        .then(function () { var u = ui(); if (u.closeModals) u.closeModals(); })
        .then(afterWrite('标签已更新：' + next.length + ' 个')).catch(fail);
    },
    '#loadTplBtn': function () {
      var ta = q('#importText');
      if (!ta) return;
      ta.value = '# 模块名\n## 章节名\n#### 节点标题\n[位置说明] 这个节点解决什么问题、边界在哪\n[我的理解] 用自己的话写清楚\n[待确认] 还没想清楚的点\n[关联] 关联类型 ｜ 目标节点编号 ｜ 说明\n[来源] 来源类型 ｜ 出处 ｜ 时间 ｜ 可信度';
      zoPreviewMarkStale();
      toast('已载入模板骨架：只有占位说明，不含任何示例数据（请重新生成预览）');
    },
    '#zfEmptyImportTpl': function () {
      /* BUG-113：入口复用既有链路 —— 先到导入中心，再触发既有「载入模板骨架」按钮；
         骨架文本与「生成导入预览」的 parser 解析全部沿用原实现，这里不复制第二份逻辑 */
      nav('import');
      setTimeout(function () {
        var b = q('#loadTplBtn');
        if (b) { b.click(); return; }
        toast('导入中心未就绪，请稍后重试');
      }, 60);
    },
    '#zfRelNavRender': function () { /* 占位：关系页在 zoRelHookInit 里按导航重算 */ },
    '#zfEmptyNewModule': function () {
      /* BUG-113：空态第二入口 = 新建模块。冻结页模块面板标题右端本就有 data-open="moduleModal" 的触发器，
         直接复用（不复制第二份弹窗逻辑）；找不到触发器才提示，不摆假按钮。 */
      var trig = q('#page-dashboard .module-panel [data-open="moduleModal"]') || q('[data-open="moduleModal"]');
      if (trig) { trig.click(); return; }
      toast('新建模块入口未就绪，请刷新后重试');
    },
    '#zfEmptyGoInbox': function () {
      /* M1-F11：空态次要入口 —— 先到收件箱页，再把焦点落到输入框；不复制第二份导航逻辑 */
      nav('inbox');
      setTimeout(function () {
        var i = q('#inboxInput');
        if (i && i.focus) { try { i.focus(); } catch (e) {} }
      }, 80);
    },
    '#saveAccessBtn': function () {
      var b = q('#accessStatusBadge');
      if (b) { b.textContent = '由账号体系统一管理'; b.className = 'badge green'; }
      toast('访问保护已由 Supabase 账号登录代替，口令页已移除');
    },
    '#revokeAccessBtn': function () {
      API.signOut(); toast('已退出登录，会话立即失效'); showLock('', { clearPrefill: true });
    },
    '#parseImportBtn': function () {
      if (!val('#importText')) { toast('请先粘贴整理稿'); return; }
      var pv = q('#importPreview'); if (pv) pv.hidden = false;
      /* QA #424-1：先清空上一次结果再解析，任何失败都不会把旧预览留在界面上 */
      importStale = false;
      zoPreviewReset();
      buildPreview('append').then(function (plan) {
        if (!plan) { zoPreviewFail('解析器未返回可用结构'); return; }
        importStale = false;
        zoPreviewStamp('ok', plan);
        zoImportStep(2);
        toast('解析完成：新建 ' + lastReport.newNodes + '、更新 ' + lastReport.updateNodes +
              (lastReport.conflicts ? '、匹配键冲突 ' + lastReport.conflicts + '（需逐条指定落点）' : '') +
              '、未识别 ' + lastReport.unrecognized +
              (lastReport.skipEstimate ? '、预计跳过（已存在）' + lastReport.skipEstimate + ' 条' : ''));
      }).catch(function (e) {
        zoPreviewFail((e && e.message) || String(e || '解析异常'));
        fail(e);
      });
    },
    '#confirmImportBtn': function () {
      var cbtn = q('#confirmImportBtn');
      /* BUG-053：在途锁——同帧双击 / 连点只允许发起一次 fn_apply_import，回执返回后才恢复按钮 */
      if (importBusy) { toast('正在导入，请稍候'); return; }
      if (cbtn && cbtn.disabled) return;
      /* QA #424-1：文本改动后旧 plan 已失效，必须先重新解析，绝不按旧结构写入 */
      if (importStale) { toast('文本已修改：请重新点「生成导入预览」后再确认写入'); return; }
      if (!lastPlan) { toast('请先生成导入预览'); return; }
      var active = q('#strategyOptions .strategy-option.active');
      var sw = zoImportSwitches();
      lastPlan.strategy = active && /填补/.test(active.textContent) ? 'fill' : active && /替换/.test(active.textContent) ? 'replace' : 'append';
      /* BUG-089：关闭「替换模板涉及的区块」→ 强制 append（只追加、不改写既有正文） */
      if (sw.found && !sw.replaceBlocks) lastPlan.strategy = 'append';
      /* BUG-088：预览里勾了「入箱」的行不写节点，改判进待确认（plan.newPending 服务端已有落点） */
      var inboxOps = (lastPlan.nodeOps || []).filter(function (o) { return !!o.toInbox; });
      if (inboxOps.length) {
        lastPlan.newPending = (lastPlan.newPending || []).concat(inboxOps.map(function (o) {
          return { text: (o.number ? o.number + ' ' : '') + (o.title || ''), reason: '预览时改判入箱' };
        }));
        lastPlan.nodeOps = (lastPlan.nodeOps || []).filter(function (o) { return !o.toInbox; });
      }
      var confs = (lastPlan.conflictOps || []).slice();
      var unresolved = confs.filter(function (c) { return !c.choice; });
      /* 冲突闸门：还有没指定落点的行 → 明确提示 + 二次确认，绝不默认取任一节点 */
      if (unresolved.length && !importConfirmArmed) {
        importConfirmArmed = true;
        setTimeout(function () {
          importConfirmArmed = false;
          var armed = q('#zfConflictArmed');
          if (armed) armed.textContent = '';
        }, 8000);
        var otherRows = (lastPlan.nodeOps || []).length;
        var armed2 = q('#zfConflictArmed');
        if (armed2) armed2.textContent = otherRows
          ? ('还有 ' + unresolved.length + ' 条冲突未指定落点：这些行本次不会写入；确认只导入其余行，请再点一次「确认导入」。')
          : ('还有 ' + unresolved.length + ' 条冲突未指定落点：本次没有其他可写入的行，这些行本次都不会写入；确认放弃本次导入，请再点一次「确认导入」。');
        toast(otherRows
          ? ('还有 ' + unresolved.length + ' 条「匹配键冲突」未指定落点：本次不写入这些行，再点一次确认才导入其余 ' + otherRows + ' 行')
          : ('还有 ' + unresolved.length + ' 条「匹配键冲突」未指定落点：这些行本次都不会写入，再点一次「确认导入」放弃本次导入'));
        return;
      }
      importConfirmArmed = false;
      /* 已指定落点的冲突行按用户选择落库，并带 confirmed:true 让服务端放行这一条 */
      confs.forEach(function (c) {
        if (!c.choice) return;
        c.mode = 'update'; c.targetId = c.choice; c.confirmed = true;
        lastPlan.nodeOps.push(c);
      });
      lastPlan.conflictOps = unresolved;
      importBusy = true;
      zoImportStep(3); /* BUG-166：写入策略确认、开始写库 -> 点亮第 3 步 */
      if (cbtn) { cbtn.disabled = true; cbtn.setAttribute('aria-busy', 'true'); }
      var releaseImport = function () {
        importBusy = false;
        if (cbtn) { cbtn.disabled = false; cbtn.removeAttribute('aria-busy'); }
      };
      var subs = zoImportSplitPlans(lastPlan);
      var batchIds = [], skippedN = 0, conflictN = 0;
      var chain = Promise.resolve();
      subs.forEach(function (sb) {
        chain = chain.then(function () {
          sb.plan.strategy = sb.strategy;
          return API.applyImport(sb.plan, sw.bookmark).then(function (r) {
            batchIds.push(r && (r.batchId || r.batch));
            /* BUG-087：把 [模板版本] 写进批次（SQL #15 前回执 json 也会带上），回执即可展示版本号 */
            var tv = (sb.plan && sb.plan.templateVersion) || '';
            if (tv && r && (r.batchId || r.batch)) {
              API.batchSetTemplate(r.batchId || r.batch, tv).catch(function (e) {
                console.warn('模板版本未写入批次：' + ((e && e.message) || e));
              });
            }
            skippedN += (r && r.skipped) || 0;
            conflictN += (r && r.conflicts && r.conflicts.length) || 0;
          });
        });
      });
      chain.then(function () {
        lastPlan = null;
        zoImportStep(4); /* BUG-166：写入回执返回 -> 点亮第 4 步「完成回执」 */
        var extra = [];
        if (conflictN) extra.push('服务端拦下 ' + conflictN + ' 条冲突行（未写入）');
        if (skippedN) extra.push('跳过 ' + skippedN);
        if (subs.length > 1) extra.push('按单行策略分 ' + subs.length + ' 批写入');
        toast('导入完成：批次 ' + batchIds.map(function (x) { return String(x || '').slice(0, 8); }).join(' / ') + '，可按批次撤销' + (extra.length ? '；' + extra.join('、') : ''));
        /* BUG-089：快照副作用由开关决定，关闭时确实不保存 */
        if (sw.found && sw.snapshot) {
          API.createVersion('自动快照（导入后）', false).then(function () {
            toast('已按开关生成导入后进度快照');
          }).catch(function () { toast('导入后进度快照未生成（接口未就绪）'); });
        }
      }).then(afterWrite('')).catch(function (e) { zoImportStep(2); fail(e); }).then(releaseImport, releaseImport);
    },
    '#standardAnswerBtn': function () { toast('标准答案版本能力待接入（缺口清单）'); },
    '#saveNewProjectBtn': function () { toast('项目案例接口待接入（缺口清单），未做假写入'); },
    '#saveInterviewBtn': function () { toast('面试场次接口待接入（缺口清单），未做假写入'); },
    '#editNodeBtn': function () {
      var btn = q('#editNodeBtn');
      var editing = btn.classList.toggle('editing');
      qa('#page-knowledge .editable').forEach(function (a) { a.contentEditable = editing ? 'true' : 'false'; });
      /* BUG-049：上面的批量开关会统一改写 contentEditable，这里把原大纲的解锁态重新同步回去（已解锁就仍可输入） */
      applyOrigLock();
      /* BUG-094：进入编辑态才给格式工具条（退出即移除，不留在阅读面） */
      try { zoRichToolbarShow(!!editing); } catch (e) { console.error(e); }
      /* BUG-039：遮蔽区块进入编辑态时清掉占位卡、改挂一条不可编辑的提示条（在容器外，不会进提交值）；
         正文在点击「本次揭示」之前始终不显示。此前这里整个区块被提前 return 掉，标识不绑、保存静默跳过 */
      qa('#page-knowledge .knowledge-block .block-content.editable').forEach(function (el) {
        var hint = el.parentNode ? q('.zf-mask-hint', el.parentNode) : null;
        if (editing) {
          if (el.dataset.zfMasked !== '1' || !q('.zf-mask', el)) return;
          el.innerHTML = '';
          if (!hint && el.parentNode) {
            var box = document.createElement('div');
            box.className = 'zf-mask zf-mask-hint';
            box.contentEditable = 'false';
            box.innerHTML = '<span class="lock-label"><svg><use href="#i-lock"/></svg>敏感内容已遮罩</span>' +
              '<p>直接在这里输入会覆盖原文；想先看原文可点「本次揭示」，揭示会记录审计。</p>' +
              '<button class="btn btn-sm" data-zf-reveal="' + (el.dataset.blockId || '') + '"><span>本次揭示</span></button>';
            el.parentNode.insertBefore(box, el);
          }
        } else if (hint && hint.parentNode) { hint.parentNode.removeChild(hint); }
      });
      /* 批次四十一（BUG-135）：进入编辑态才挂「来源页码」输入；退出时先收值再清行（见保存分支） */
      if (editing) { try { zoB135EditMode(true); } catch (e) { console.error(e); } }
      var span = q('span', btn); if (span) span.textContent = editing ? '保存' : '编辑';
      if (!editing) {
        var saves = [], skipped = [], maskedSkips = [], pageSaves = [];
        /* 批次四十一（BUG-135）：先读页码输入再清行（zoB135EditMode(false) 会移除这些行） */
        try { zoB135Collect(current.nodeId, pageSaves); } catch (e) { console.error(e); }
        try { zoB135EditMode(false); } catch (e) { console.error(e); }
        qa('#page-knowledge .knowledge-block .block-content.editable').forEach(function (el) {
          var id = el.dataset.blockId;
          var newType = el.dataset.newType;
          if (!id && !newType) return;
          var text = zoRichDump(el);
          /* BUG-031：空内容不静默落库，跳过并逐个点名，避免一个空区块拖垮整批保存
             （空态新建区块（还没有 id）只是「尚未填写」，不点名也不建块，避免每次保存都报一句）
             BUG-039：仍处遮罩态的区块没改动过，单列出来说「保留原文」，既不上报空内容、也不静默跳过 */
          if (!text) {
            if (id) { if (el.dataset.zfMasked === '1') maskedSkips.push(blockLabel(id)); else skipped.push(blockLabel(id)); }
            return;
          }
          if (id) saves.push(API.saveBlock(id, text, null));
          /* BUG-033：空态区块首次录入 → 建区块（fn_block_create，空内容仍被后端拦住）
             BUG-050：单字段类型已有区块时前置拦截，不建第二条（服务端 fn_block_create 同口径兜底） */
          else if (!blockSingleFieldDuplicate(current.nodeId, newType)) {
            saves.push(API.createBlock(current.nodeId, { type: newType, title: el.dataset.newTitle || null, content: text }));
          }
        });

        var maskedNote = maskedSkips.length ? (maskedSkips.join('、') + ' 处于遮罩态、未改动，已保留原文') : '';
        if (!saves.length && !pageSaves.length) {
          renderKnowledge();   /* 没落库就把页面回滚成数据状态：遮罩占位重新挂上，不留在空白编辑区 */
          /* BUG-091：界面没有「删除区块」入口（只有后端 fn_block_delete），文案不能指向不存在的动作 */
          toast([skipped.length ? ('空内容不入库：' + skipped.join('、') + ' 未保存，请补内容后再保存') : (!maskedSkips.length ? '暂无可保存的个人沉淀区块' : ''), maskedNote].filter(Boolean).join('；'));
          return;
        }
        Promise.all(saves.concat(pageSaves)).then(function (rs) {
          var pFail = (rs || []).filter(function (x) { return x && x.ok === false; });
          return loadAll().then(renderAll).then(function () {
            var pgOk = pageSaves.length - pFail.length, parts = [];
            if (saves.length) parts.push('已保存 ' + saves.length + ' 个区块');
            if (pgOk > 0) parts.push('已更新 ' + pgOk + ' 条来源页码');
            if (skipped.length) parts.push(skipped.length + ' 个空区块未保存（' + skipped.join('、') + '）');
            if (maskedNote) parts.push(maskedNote);
            if (pFail.length) parts.push(pFail.length + ' 条来源页码未写入：' + m7ServerMsg(pFail[0].err));
            toast(parts.filter(Boolean).join('；') || '已保存');
          });
        }).catch(fail);
      } else toast('编辑模式已开启');
    },
    '#bookmarkBtn': function (e) {
      var el = e.el; var on = el.classList.toggle('active');
      var n = nodeById(current.nodeId);
      if (!n) return;
      if (!on) {
        API.updateNode(n.id, { bookmark_note: null }).then(function () {
          toast('已取消当前位置书签');
        }).catch(fail);
        return;
      }
      /* BUG-107：模块书签唯一 —— 同模块只能有一个书签位。
         ① 同模块已存在「完全相同的备注」→ 直接拒，不重复设置；
         ② 否则先清掉同模块旧书签（逐个落库），再写当前节点，并给出确认摘要。 */
      var note = '已标记当前位置：' + n.title;
      var peers = (D.active || []).filter(function (x) {
        return x.id !== n.id && x.module_id === n.module_id && x.bookmark_note;
      });
      var same = peers.filter(function (x) { return String(x.bookmark_note).trim() === note; });
      if (same.length) {
        el.classList.remove('active');
        toast('同模块已存在相同书签备注（' + (same[0].title || '另一节点') + '），未重复设置');
        return;
      }
      var chain = Promise.resolve();
      peers.forEach(function (p) {
        chain = chain.then(function () { return API.updateNode(p.id, { bookmark_note: null }); });
      });
      chain.then(function () { return API.updateNode(n.id, { bookmark_note: note }); }).then(function () {
        toast(peers.length
          ? ('模块书签已移到本节点，清掉 ' + peers.length + ' 个旧书签（' + peers.map(function (p) { return p.title; }).join('、') + '）')
          : '已设为当前模块位置');
        return loadAll().then(renderAll);
      }).catch(function (err) {
        el.classList.add('active');
        fail(err);
      });
    }
  };

  /* BUG-041：新建节点在途锁——同帧双击 / 连点只允许一次创建 */
  var nodeSaving = false;
  /* BUG-043：模块不存在只能来自 fn_node_create 的自抛分支（没带对应行）——P0001 + 该文案 */
  function isModuleMissing(e) {
    if (!e) return false;
    if (String(e.code || '') === 'MODULE_GONE') return false;
    /* sb.js 只把 PostgREST 的 message 塞进 Error，code 留在 e.body 里：以文案为准，辅以 400 状态判定 */
    var msg = String(e.message || '');
    if (/模块不存在/.test(msg)) return true;
    var bc = String(((e.body || {}).code) || '');
    return bc === 'P0001' && /模块不存在/.test(String((e.body || {}).message || ''));
  }

  /* ---------- 批次三十：删除确认弹窗 + 已删除留痕面板（BUG-120/121 验收「删除留痕可见」） ---------- */
  function zoConfirmDelete(label, onOk) {
    var old = q('#zfConfirmDlg');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var mask = document.createElement('div');
    mask.id = 'zfConfirmDlg';
    mask.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9000;display:grid;place-items:center;padding:20px';
    mask.innerHTML = '<div class="panel" style="max-width:440px;width:100%;padding:20px;background:#fff;border-radius:14px;box-shadow:0 18px 40px rgba(15,23,42,.18)">' +
      '<h3 style="margin:0 0 8px;font-size:15px">确认删除这条内容？</h3>' +
      '<p style="margin:0 0 10px;color:var(--muted);font-size:12px;line-height:1.7">『' + (label || '这条内容') + '』将从收件箱与待确认清单同时摘下，<strong>原文与来源节点内容不受影响</strong>，删除记录保留在「已删除」面板，可随时恢复。</p>' +
      '<label style="display:block;margin-bottom:14px;font-size:12px">删除原因（可留空，写入留痕）' +
      '<input id="zfDelReason" maxlength="60" placeholder="如：重复条目 / 已过期 / 归错位置" style="display:block;width:100%;margin-top:6px;padding:8px 10px;border:1px solid var(--line);border-radius:8px;font-size:12px"></label>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      '<button type="button" class="btn btn-sm" data-zf-confirm-cancel>取消</button>' +
      '<button type="button" class="btn btn-sm" data-zf-confirm-ok style="background:#dc2626;color:#fff;border-color:#dc2626">确认删除</button></div></div>';
    document.body.appendChild(mask);
    var close = function () { if (mask.parentNode) mask.parentNode.removeChild(mask); };
    q('[data-zf-confirm-cancel]', mask).addEventListener('click', close);
    mask.addEventListener('click', function (e) { if (e.target === mask) close(); });
    q('[data-zf-confirm-ok]', mask).addEventListener('click', function () {
      var r = q('#zfDelReason', mask);
      var reason = r ? String(r.value || '').trim() : '';
      close();
      onOk(reason);
    });
    var inp = q('#zfDelReason', mask); if (inp) inp.focus();
    return mask;
  }
  function zoRenderDeleted() {
    var host = q('#zfDeletedList');
    if (!host) {
      var pl = q('#pendingFullList');
      if (!pl || !pl.parentNode) return;
      host = document.createElement('section');
      host.id = 'zfDeletedList';
      host.className = 'panel';
      host.style.cssText = 'margin-top:14px;padding:16px';
      pl.parentNode.insertBefore(host, pl.nextSibling);
    }
    API.pendingDeleted(50).then(function (r) {
      var items = (r && r.items) || [];
      var total = r && r.total != null ? r.total : items.length;
      host.innerHTML = '';
      var h = document.createElement('h3');
      h.style.cssText = 'margin:0 0 4px;font-size:13px';
      h.textContent = '已删除 ' + total + ' 条（软删留痕，可恢复）';
      host.appendChild(h);
      var sub = document.createElement('p');
      sub.style.cssText = 'margin:0 0 10px;font-size:11px;color:var(--muted)';
      sub.textContent = total ? '删除不会动来源节点内容；恢复后回到待确认清单。' : '暂无删除记录。';
      host.appendChild(sub);
      items.forEach(function (d) {
        var row = document.createElement('div');
        row.className = 'zf-deleted-row';
        row.style.cssText = 'display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--line);font-size:12px';
        var copy = document.createElement('div');
        copy.style.cssText = 'flex:1;min-width:0';
        var t = document.createElement('div');
        t.textContent = d.text || '（无正文）';
        copy.appendChild(t);
        var m = document.createElement('div');
        m.style.cssText = 'color:var(--muted);font-size:10px;margin-top:3px';
        m.textContent = '来源：' + (d.nodeTitle || SRC_LABEL[d.sourceType] || '收件箱') +
          (d.note ? ' ｜ 备注：' + d.note : '') +
          ' ｜ 原因：' + (d.deleteReason || '未填写') +
          ' ｜ ' + when(d.deletedAt);
        copy.appendChild(m);
        row.appendChild(copy);
        var rb = document.createElement('button');
        rb.type = 'button';
        rb.className = 'btn btn-sm';
        rb.textContent = '恢复';
        rb.dataset.restorePending = d.id;
        row.appendChild(rb);
        host.appendChild(row);
      });
    }).catch(function (e) { console.error(e); });
  }

  var DELEGATED = [
    /* BUG-052：AI 模板指令复制——先于 index.html 的 data-toast 假提示接管，真写剪贴板 */
    ['#aiImportOptions .btn', function () { zfCopyAiTemplate(false); }],
    /* BUG-049：原大纲锁图标点击 = 真解锁 / 真锁定（先于 index.html 里的 data-toast 通用处理接管） */
    ['#block-original .block-head [aria-label="解锁编辑"], #block-original .block-head [aria-label="锁定原大纲"]', function () {
      toggleOrigLock();
    }],
    ['#compareAnswersBtn', function () { toast('面试表暂无场次与问答，无法对比；接入后在此展开'); }],
    ['[data-zf-reveal]', function (el) {
      var id = el.dataset.zfReveal;
      API.revealBlock(id).then(function (r) {
        var b = r && r.block ? r.block : r;
        if (b && b.content != null) {
          /* BUG-039：揭示目标固定为区块内容容器（遮罩卡里的按钮、编辑态提示条里的按钮都能生效），
             并清掉占位标记——此刻容器里是正文，保存就该按正文处理 */
          var host = q('#page-knowledge .block-content[data-block-id="' + id + '"]') ||
            (el.closest && el.closest('.block-content')) || el.parentNode;
          if (host) {
            delete host.dataset.zfMasked;
            host.dataset.blockId = id;
            var hintBox = host.parentNode ? q('.zf-mask-hint', host.parentNode) : null;
            if (hintBox && hintBox.parentNode) hintBox.parentNode.removeChild(hintBox);
            host.innerHTML = '';
            paras(b.content).forEach(function (p) { var e = document.createElement('p'); e.textContent = p; host.appendChild(e); });
            var tag = document.createElement('div'); tag.className = 'source-row';
            tag.innerHTML = '<span class="badge red">敏感内容 · 本次可见 · 已留痕</span>';
            host.appendChild(tag);
            armMask(id, host, b);
          }
        }
        toast('敏感内容仅本次会话临时可见，导出仍会过滤');
      }).catch(fail);
    }],
    ['[data-resolve-pending]', function (el) {
      API.resolvePending({ id: el.dataset.resolvePending }).then(afterWrite('问题已确认，清单计数同步减少')).catch(fail);
    }],
    ['[data-delete-pending]', function (el) {
      var id = el.dataset.deletePending;
      if (!id) return;
      var item = null;
      D.pending.forEach(function (p) { if (p.id === id) item = p; });
      zoConfirmDelete(item ? item.text : '这条内容', function (reason) {
        API.deletePending(id, reason).then(afterWrite('已删除并留痕：收件箱与待确认清单已同步刷新')).catch(fail);
      });
    }],
    ['[data-restore-pending]', function (el) {
      API.restorePending(el.dataset.restorePending).then(afterWrite('条目已恢复为待确认')).catch(fail);
    }],
    ['[data-jump-node]', function (el) {
      var id = el.dataset.jumpNode;
      if (!id) { nav('pending'); return; }
      var n = nodeById(id); if (n) { current.moduleId = n.module_id; openNode(id); return; }
      /* BUG-078：目标已删不得静默（原 if 无 else，点了没反应） */
      toast(ZO_NODE_GONE); nav('inbox');
    }],
    ['[data-restore]', function (el) {
      API.restoreNode(el.dataset.restore).then(afterWrite('节点与关联已完整恢复')).catch(fail);
    }],
    ['[data-undo-batch]', function (el) {
      function receipt(text, isErr) {
        var row = el.closest ? el.closest('.version-row') : null;
        var copy = row ? q('.version-copy', row) : null;
        if (copy) {
          var old = q('.zf-undo-msg', copy);
          if (old && old.parentNode) old.parentNode.removeChild(old);
          var m = document.createElement('small');
          m.className = 'zf-undo-msg';
          m.style.cssText = 'display:block;margin-top:4px;color:' + (isErr ? 'var(--red,#b42318)' : 'var(--green,#0f7b4f)');
          m.textContent = text;
          copy.appendChild(m);
        }
      }
      var id = el.dataset.undoBatch || '';
      if (!id || id === 'undefined' || id === 'null') {
        receipt('撤销失败：批次标识缺失，请刷新后重试', true);
        toast('撤销失败：批次标识缺失，请刷新后重试');
        return;
      }
      var zfBatch = null;
      (D.batches || []).forEach(function (b) { if (zoUndoBatchId(b) === id) zfBatch = b; });
      /* QA #434：回执/顶层列/session 任一标出已撤销，就不再发第二次撤销请求 */
      if (el.dataset.undoDone === '1' || zoBatchUndoneAt(zfBatch)) {
        zoBatchUndoneRow(el.closest ? el.closest('.version-row') : null, zfBatch);
        receipt('该批次已撤销，无需重复操作');
        toast('该批次已撤销，无需重复操作');
        return;
      }
      if (el.dataset.undoBusy === '1') { receipt('正在撤销，请稍候…'); return; }
      el.dataset.undoBusy = '1';
      el.disabled = true;
      el.textContent = '撤销中…';
      receipt('正在按批次撤销…');
      API.undoBatch(id).then(function (r) {
        if (r && r.ok === false) throw new Error(r.message || r.error || '服务端拒绝撤销');
        var nodes = r && (r.nodesRemoved != null ? r.nodesRemoved : (r.nodes != null ? r.nodes : null));
        var blocks = r && (r.blocksRemoved != null ? r.blocksRemoved : (r.blocks != null ? r.blocks : null));
        zoBatchMarkUndone(id);
        zoUndoNotes.unshift({ id: id, label: (q('.version-copy strong', el.closest('.version-row') || el) || {}).textContent || id, nodes: nodes, blocks: blocks, at: new Date() });
        toast('批次已撤销：' + (nodes != null ? ('回滚 ' + nodes + ' 个节点') : '该批写入已回滚') +
          (blocks != null ? ('、' + blocks + ' 个区块') : '') + '，后续手写内容未受影响');
        renderBatches();
        loadAll().then(renderAll).catch(function (e) { console.warn('撤销后重载失败：' + ((e && e.message) || e)); });
      }).catch(function (e) {
        var msg = (e && e.message) || String(e || '未知错误');
        /* QA #434：服务端「该批次已于 … 撤销」是幂等拒绝，不是可重试失败——
           置灰该批、给中性回执，不提示重试、不触发第二次回滚 */
        if (/已于.{0,40}撤销|批次已撤销|already undone/i.test(msg)) {
          el.dataset.undoBusy = '';
          zoBatchMarkUndone(id);
          zoBatchUndoneRow(el.closest ? el.closest('.version-row') : null, zfBatch);
          receipt('该批次已撤销，无需重复操作');
          toast('该批次已撤销，无需重复操作');
          return;
        }
        el.dataset.undoBusy = '';
        el.disabled = false;
        el.textContent = '按批次撤销';
        receipt('撤销失败：' + msg + '（可再次点击重试）', true);
        toast('撤销失败：' + msg);
      });
    }],
    ['[data-reveal-material]', function (el) {
      API.revealMaterial(el.dataset.revealMaterial).then(function (r) {
        var body = r && (r.body || (r.material && r.material.body));
        var card = el.closest ? el.closest('.resource-card') : null;
        var copy = card ? q('.resource-copy', card) : null;
        if (copy && body != null) {
          var box = q('.zf-material-body', copy);
          if (!box) {
            box = document.createElement('div');
            box.className = 'zf-material-body';
            box.style.cssText = 'margin-top:8px;padding:8px 10px;background:var(--surface-2);border-radius:7px;font-size:11px;line-height:1.6';
            copy.appendChild(box);
          }
          box.innerHTML = '';
          String(body).split(/\n+/).filter(function (t) { return t.trim(); }).forEach(function (t) {
            var p = document.createElement('p'); p.textContent = t; box.appendChild(p);
          });
          el.textContent = '已显示正文';
          var bdg = card ? q('.badge', card) : null;
          if (bdg) { bdg.textContent = '本次可见 · 已留痕'; bdg.className = 'badge amber'; }
        }
        toast('资料正文仅本次可见，导出仍会过滤');
      }).catch(fail);
    }],
    ['[data-activate]', function () { toast('待连接激活接口待接入（缺口清单）'); }],
    /* 批次三十二（BUG-125）：待修复清单两个真操作（不再弹「接口待接入」） */
    ['[data-repair-revive]', function (el) {
      if (el.disabled) return;
      API.relationReviveOne(el.dataset.repairRevive).then(function (r) {
        if (r && r.revived === false) { toast(r.message || '两端节点都恢复后才能恢复关联'); }
        else { toast('关联已恢复，已移出待修复清单'); }
        return loadAll().then(renderAll);
      }).catch(fail);
    }],
    ['[data-repair-repoint]', function (el) {
      var row = el.closest ? el.closest('tr') : null;
      zoRepairPicker(row, el.dataset.repairRepoint);
    }],
    ['[data-repair-pick-confirm]', function (el) {
      if (el.disabled) return;
      var tr = el.closest ? el.closest('tr') : null;
      var sel = tr ? q('.zf-repair-target', tr) : null;
      var to = sel ? String(sel.value || '') : '';
      if (!to) { toast('请先选择重指向目标'); return; }
      API.relationRepoint(el.dataset.repairPickConfirm, to).then(function (r) {
        if (r && r.repointed === false) { toast(r.message || '该目标不可用（可能已删除或与已有关系冲突）'); }
        else { toast('关联已重指向到目标节点'); }
        return loadAll().then(renderAll);
      }).catch(fail);
    }],
    ['[data-repair-pick-cancel]', function (el) {
      var tr = el.closest ? el.closest('tr') : null;
      if (tr && tr.parentNode) tr.parentNode.removeChild(tr);
    }],
    ['[data-route="project-detail"]', null]
  ];

  document.addEventListener('click', function (e) {
    var t = e.target;
    /* 未登录：除锁屏页以外的点击一律吞掉（菜单项无跳转无响应）；记录类操作给明确提示 */
    if (GATE.on) {
      if (!inLock(t)) {
        e.preventDefault(); e.stopPropagation();
        if (closestOf(t, '#addInboxBtn,#heroSaveBtn,#saveQuickNote,#quickNoteInput,#heroQuickInput,#inboxInput')) {
          toast('请先登录后再记录');
        }
        return;
      }
      e.stopPropagation();
    }
    /* 新建节点弹窗打开前补齐编号 / 父节点 / 位置说明（BUG-022） */
    if (!GATE.on && closestOf(t, '[data-open="nodeModal"]')) { ensureNodeForm(); setTimeout(ensureNodeForm, 0); }
    /* 个人空间「…」菜单（未登录时上面已拦截，菜单不会出现） */
    if (!GATE.on) {
      if (closestOf(t, '#zfProfileMore, #sidebar .profile .icon-btn.small')) { e.preventDefault(); e.stopPropagation(); toggleProfileMenu(); return; }
      if (closestOf(t, '#zfLogoutBtn')) { e.preventDefault(); e.stopPropagation(); doLogout(); return; }
      if (closestOf(t, '#zfProfileSettings')) { e.preventDefault(); e.stopPropagation(); closeProfileMenu(); openProfileModal(); return; }
      /* A-08：右上角头像改为菜单入口（编辑昵称头像 / 退出登录） */
      if (closestOf(t, '#zfTopProfile')) { e.preventDefault(); e.stopPropagation(); toggleTopMenu(); return; }
      if (closestOf(t, '#zfTopMenuEdit')) { e.preventDefault(); e.stopPropagation(); closeTopMenu(); openProfileModal(); return; }
      if (closestOf(t, '#zfTopMenuLogout')) { e.preventDefault(); e.stopPropagation(); doLogout(); return; }
      if (closestOf(t, '#zfTopMenu')) { e.preventDefault(); e.stopPropagation(); return; }
      if (closestOf(t, '#zfProfileMenu')) { e.preventDefault(); e.stopPropagation(); return; }
      /* BUG-052：手动复制面板自身的按钮与内部点击不外溢 */
      if (closestOf(t, '#zfCopyPanel')) {
        if (closestOf(t, '#zfCopyRetry')) { e.preventDefault(); e.stopPropagation(); zfCopyAiTemplate(true); return; }
        if (closestOf(t, '#zfCopyClose')) { e.preventDefault(); e.stopPropagation(); closeCopyPanel(); return; }
        e.preventDefault(); e.stopPropagation(); return;
      }
      /* 批次十二：外部 HTML 挂载（面板 / 总览横条 / 资料区挂载架） */
      if (closestOf(t, '#zfExtFile')) return; /* 原生文件选择器：不拦默认行为，否则打不开选文件框 */
      if (closestOf(t, '#zfExtPanel, #zfExtBackdrop')) { e.preventDefault(); e.stopPropagation(); extPanelClick(t); return; }
      if (closestOf(t, '#zfExtStrip, #zfExtAddBtn')) { e.preventDefault(); e.stopPropagation(); extEntryClick(t); return; }
      if (closestOf(t, '#zfExtShelf')) { e.preventDefault(); e.stopPropagation(); extEntryClick(t); return; }
      closeProfileMenu(); closeTopMenu();
    }
    for (var i = 0; i < DELEGATED.length; i++) {
      var sel = DELEGATED[i][0], fn = DELEGATED[i][1];
      var el = t.closest ? t.closest(sel) : null;
      if (el && fn) {
        e.stopPropagation(); e.preventDefault();
        /* M3-F10/M9-F26 联动：html scroll-behavior:smooth 在视口外按钮点击时与浏览器焦点滚动竞态，临时切为 auto */
        var _sb, _html = document.documentElement;
        if (_html) { _sb = _html.style.scrollBehavior; _html.style.scrollBehavior = 'auto'; }
        try { fn(el, e); } finally { if (_html) _html.style.scrollBehavior = _sb || ''; }
        return;
      }
    }
    var keys = Object.keys(CLICK);
    for (var k = 0; k < keys.length; k++) {
      var node = t.closest ? t.closest(keys[k]) : null;
      if (node) {
        e.stopPropagation();
        var _sb, _html = document.documentElement;
        if (_html) { _sb = _html.style.scrollBehavior; _html.style.scrollBehavior = 'auto'; }
        try { CLICK[keys[k]]({ el: node, target: t }); } finally { if (_html) _html.style.scrollBehavior = _sb || ''; }
        return;
      }
    }
  }, true);

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (GATE.on && !inLock(t)) { e.stopPropagation(); return; }
    /* 批次十二：挂载面板的文件选择 */
    if (t && t.id === 'zfExtFile') { e.stopPropagation(); extPick(t.files && t.files[0]); return; }
    if (t.id === 'organizeStatus') {
      e.stopPropagation();
      /* BUG-109：状态流转走带 detail 的 RPC；fn_node_set_status 未就绪时 api.js 自动退回 fn_node_update，
         事件 detail 里带 detail_json，可直接查 events 复核 */
      API.nodeSetStatus(current.nodeId, t.value, {
        source: 'organizeStatus', ui: 'node-page',
        nodeTitle: (nodeById(current.nodeId) || {}).title || null
      }).then(afterWrite('整理状态已更新为「' + t.value + '」')).catch(fail);
    } else if (t.id === 'searchModuleFilter') {
      e.stopPropagation();
      searchModuleSel = t.value || '';
      paintSearch();
    } else if (t.id === 'searchStatusFilter') {
      /* BUG-155（ARCH-17）：整理状态筛选接通——改选即本地重绘（不发第二次检索） */
      e.stopPropagation();
      searchStatusSel = t.value || '';
      paintSearch();
    } else if (t.classList && t.classList.contains('mastery')) {
      e.stopPropagation();
      API.updateNode(current.nodeId, { mastery: t.value }).then(afterWrite('掌握状态已标记为「' + t.value + '」')).catch(fail);
    }
  }, true);

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (GATE.on && !inLock(t)) { e.stopPropagation(); return; }
    if (t.id === 'mainSearchInput') { e.stopPropagation(); renderSearch(t.value.trim()); }
    else if (t.id === 'commandInput') { e.stopPropagation(); renderCommand(t.value); }
    else if (t.id === 'newNodeTitle' || t.id === 'newNodeNumber') { e.stopPropagation(); refreshNodeNumberHint(); }
    else if (t.id === 'treeSearch') {
      e.stopPropagation();
      /* BUG-115（M2-F11）：不再逐个隐藏不匹配的节点行（父级一旦被藏，下面匹配的子节点也跟着消失，
         且没有任何高亮）。改由 zoTreeApplySearch 统一处理：命中高亮、祖先链强制展开，
         其余节点淡化或保持折叠，搜索期间不写折叠记忆。 */
      zoTreeApplySearch(t.value.trim().toLowerCase());
    }
  }, true);


  document.addEventListener('keydown', function (e) {
    if (GATE.on && !inLock(e.target)) {
      e.stopPropagation();
      if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
        e.preventDefault();
        toast('请先登录后再搜索');
      }
      return;
    }
    if (e.key === 'Escape') { closeProfileMenu(); closeTopMenu(); closeCopyPanel(); closeExtPanel(); }
  }, true);

  document.addEventListener('focusin', function (e) {
    if (!GATE.on || inLock(e.target)) return;
    var f = lockFields();
    if (f.email && f.email.focus) { try { f.email.focus(); } catch (er) {} }
  }, true);

  /* ---------- 渲染与启动 ---------- */
  /* ---------- 批次三十五（BUG-085）：第四层「整篇进资料库」（不解析、不建节点） ---------- */
  function zoMatWholeEnsure() {
    var page = q('#page-import');
    if (!page) return;
    var st = document.getElementById('zfMatWholeStyle');
    if (!st) {
      st = document.createElement('style');
      st.id = 'zfMatWholeStyle';
      st.textContent = '#zfMatWhole{padding:18px 20px}'
        + '#zfMatWhole .zf-mat-whole-body{display:flex;flex-direction:column;gap:9px}'
        + '#zfMatWhole input[type=text]{height:34px;padding:0 12px;font-size:12.5px;border:1px solid var(--line,#d7ddd8);border-radius:8px;background:var(--surface,#fff);color:var(--text-2,#2f3833)}'
        + '#zfMatWhole textarea{width:100%;min-height:88px;padding:10px 12px;font-size:12.5px;line-height:1.7;border:1px solid var(--line,#d7ddd8);border-radius:8px;background:var(--surface,#fff);color:var(--text-2,#2f3833);resize:vertical}'
        + '#zfMatWhole .zf-mat-whole-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}'
        + '#zfMatWhole .zf-mat-whole-foot label{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;color:var(--muted,#6b7770)}'
        + '#zfMatWhole .zf-mat-whole-last{font-size:11px;color:var(--muted,#6b7770)}';
      document.head.appendChild(st);
    }
    if (q('#zfMatWhole' , page)) { zoMatWholeCountPaint(); return; }
    var box = document.createElement('section');
    box.className = 'panel data-section';
    box.id = 'zfMatWhole';
    box.innerHTML = '<div class="section-head"><div class="section-title"><h2>整篇进资料库（不解析）</h2>'
      + '<small>第四档：整篇原文入库，材料库 +1、节点数不变</small></div>'
      + '<span class="badge outline" id="zfMatWholeCount">材料库 — 条</span></div>'
      + '<div class="zf-mat-whole-body">'
      + '<input id="zfMatWholeTitle" type="text" maxlength="120" placeholder="资料标题（必填，例如：某次评审的完整记录）" />'
      + '<textarea id="zfMatWholeBody" placeholder="整篇原文粘贴到这里（可留空，只存标题）"></textarea>'
      + '<input id="zfMatWholeTags" type="text" maxlength="200" placeholder="标签（可选，逗号/空格分隔，可多个；入库后也可在资料库补挂）" list="zfB364TagList" />'
      + '<div class="zf-mat-whole-foot"><label><input type="checkbox" id="zfMatWholeSensitive" /> 含敏感内容（导出按占位过滤）</label>'
      + '<button type="button" class="btn btn-primary" id="zfMatWholeSave">整篇进资料库</button></div>'
      + '<small class="zf-mat-whole-last" id="zfMatWholeLast">只写 materials 一行（fn_material_add）：不解析、不建节点、不改节点关联；拆解仍在资料库「资料血缘」里做。</small>'
      + '</div>';
    var anchor = q('#importPreview', page);
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(box, anchor);
    else page.appendChild(box);
    zoMatWholeCountPaint();
  }
  function zoMatWholeCountPaint() {
    var el = q('#zfMatWholeCount');
    if (el) el.textContent = '材料库 ' + ((D.materials || []).length) + ' 条';
  }
  function zoMatWholeSubmit() {
    var tEl = q('#zfMatWholeTitle'), bEl = q('#zfMatWholeBody'), sEl = q('#zfMatWholeSensitive'),
        gEl = q('#zfMatWholeTags'), btn = q('#zfMatWholeSave');
    var title = tEl ? (tEl.value || '').trim() : '';
    if (!title) { toast('先写资料标题，再整篇入库'); if (tEl) tEl.focus(); return; }
    var before = (D.materials || []).length;
    if (btn) setBusy(btn, true);
    /* 批364（M8-F04①）：标签输入随行——api.materialAdd 空标签时 payload 与旧版逐位一致；
       SQL #50 未执行时降级重发不带 p_tags，返回体挂 __b364TagsDropped（如实提示，不假装挂签成功） */
    API.materialAdd(title, bEl ? (bEl.value || '') : '', !!(sEl && sEl.checked), 'doc', gEl ? gEl.value : '')
      .then(function (r) {
        if (r && r.__b364TagsDropped) toast('资料已入库；标签未保存（数据库脚本 #50 未执行）');
        if (tEl) tEl.value = ''; if (bEl) bEl.value = ''; if (sEl) sEl.checked = false; if (gEl) gEl.value = '';
        return loadAll().then(function () {
          renderAll();
          var after = (D.materials || []).length;
          var last = q('#zfMatWholeLast');
          if (last) last.textContent = '最近入库：' + title + ' · 关联 0 个节点（可在资料库做资料血缘拆解）';
          toast('已整篇进资料库：材料库 ' + before + ' → ' + after + ' 条，节点数不变');
        });
      })
      .catch(function (e) {
        var why = (e && e.message) || '接口未就绪';
        toast((/fn_material_add/.test(why) || (e && e.code === 'PGRST202'))
          ? '整篇入库接口暂不可用（数据库脚本未执行），本次未写入'
          : ('整篇入库失败（' + why + '）'));
      })
      .then(function () { if (btn) setBusy(btn, false); });
  }

  /* ---------- 批次二十八（BUG-113 / BUG-114）：零模块空态 + 三入口来源备注 ---------- */
  var zoModCardTpl = null;
  function zoModuleEmpty() {
    var anyMod = (D.modules || []).length > 0;
    var box = document.createElement('div');
    box.className = 'zf-module-empty';
    box.id = 'zfModuleEmpty';
    box.innerHTML = '<div class="zf-module-empty-icon"><svg aria-hidden="true"><use href="#' + (anyMod ? 'i-archive' : 'i-book') + '"></use></svg></div>'
      + '<strong>' + (anyMod ? '所有模块都已归档' : '还没有活跃模块') + '</strong>'
      + '<p>' + (anyMod
        ? '归档的模块不会再出现在首页清单。恢复一个归档模块，或从整理稿重新导入一个，这里就会回到模块卡片。'
        : '从导入模板开始，把零散的经验整理成你自己的知识库；也可以先去收件箱，把刚记下的想法捡回来。')
      + '</p>'
      + '<div class="zf-module-empty-actions">'
      + '<button type="button" class="btn btn-primary" id="zfEmptyImportTpl"><span>导入模板</span></button>'
      + '<button type="button" class="btn" id="zfEmptyNewModule"><span>新建模块</span></button>'
      + '<button type="button" class="btn btn-ghost" id="zfEmptyGoInbox"><span>去看看收件箱</span></button>'
      + '</div>'
      + '<small>「导入模板」打开导入中心并载入模板骨架（只有占位说明，不含任何示例数据）；「新建模块」直接打开新建模块弹窗。</small>'
      + '<div class="zf-empty-preview" aria-label="空态结构示例预览">'
      + '<span class="zf-empty-preview-label">结构示例预览（演示用，不含任何真实数据）</span>'
      + '<div class="zf-empty-preview-grid">'
      + '<div class="zf-empty-preview-card"><strong>示例模块</strong><small>0 个节点 · 已整理 —</small><p>模块说明占位：这一块用来写模块要解决的问题与边界。</p></div>'
      + '<div class="zf-empty-preview-card"><strong>示例章节</strong><small>0 个节点</small><p>章节占位：章节只做分组，正文永远落在节点里。</p></div>'
      + '<div class="zf-empty-preview-card"><strong>示例节点</strong><small>[我的理解] [待确认] [来源]</small><p>节点占位：模板字段会分别写进对应区块，不会混成一段。</p></div>'
      + '</div></div>';
    return box;
  }
  function zoInboxNoteEnsure() {
    if (!document.getElementById('zfBatch28Style')) {
      var st = document.createElement('style');
      st.id = 'zfBatch28Style';
      st.textContent = '#zfModuleEmpty{grid-column:1/-1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;text-align:center;min-height:240px;padding:40px 24px 34px;border:1px dashed var(--line,#d7ddd8);border-radius:14px;background:var(--surface-2,#f8faf8)}'
        + '#zfModuleEmpty .zf-module-empty-icon{width:46px;height:46px;border-radius:50%;display:grid;place-items:center;background:var(--green-soft,#e8f0eb);color:var(--green,#245b4b)}'
        + '#zfModuleEmpty .zf-module-empty-icon svg{width:22px;height:22px}'
        + '#zfModuleEmpty>strong{font-size:16px;line-height:1.4;color:var(--text-2,#2f3833)}'
        + '#zfModuleEmpty>p{margin:0;font-size:12.5px;line-height:1.75;color:var(--muted,#6b7770);max-width:440px}'
        + '#zfModuleEmpty>p code{background:var(--surface,#fff);border-radius:4px;padding:1px 4px;font-size:11px}'
        + '.zf-module-empty-actions{display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:6px}'
        + '#zfModuleEmpty>small{font-size:11px;line-height:1.6;color:var(--muted,#6b7770);max-width:440px}'
        + '@media (max-width:640px){#zfModuleEmpty{min-height:0;padding:32px 16px 28px}#zfModuleEmpty .zf-module-empty-actions{width:100%}#zfModuleEmpty .zf-module-empty-actions .btn{flex:1 1 0;min-width:132px;justify-content:center}}'
        + '.zf-src-row{display:flex;align-items:center;gap:8px;margin-top:8px}'
        + '.zf-src-row svg{width:14px;height:14px;color:var(--muted,#6b7770);flex:0 0 auto}'
        + '.zf-src-row input{flex:1 1 auto;min-width:0;height:30px;padding:0 10px;font-size:11px;border:1px solid var(--line,#d7ddd8);border-radius:8px;background:var(--surface,#fff);color:var(--text-2,#2f3833)}'
        + '#zfSrcNoteQuick{height:34px;padding:0 12px;font-size:12px;width:100%;border:1px solid var(--line,#d7ddd8);border-radius:8px;background:var(--surface,#fff);color:var(--text-2,#2f3833)}'
        + '@media (max-width:480px){.zf-src-row input{font-size:10px}}'
        + '.zf-empty-preview{width:100%;max-width:560px;margin-top:6px;padding-top:12px;border-top:1px dashed var(--line,#d7ddd8)}'
        + '.zf-empty-preview-label{display:block;font-size:11px;color:var(--muted,#6b7770);margin-bottom:8px}'
        + '.zf-empty-preview-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;text-align:left}'
        + '.zf-empty-preview-card{border:1px solid var(--line,#d7ddd8);border-radius:10px;padding:10px 12px;background:var(--surface,#fff)}'
        + '.zf-empty-preview-card strong{display:block;font-size:12px;color:var(--text-2,#2f3833)}'
        + '.zf-empty-preview-card small{display:block;font-size:10.5px;color:var(--muted,#6b7770);margin:3px 0 5px}'
        + '.zf-empty-preview-card p{margin:0;font-size:10.5px;line-height:1.6;color:var(--muted,#6b7770)}';
      document.head.appendChild(st);
    }
    var hero = q('#heroQuickInput');
    if (hero && !q('#zfSrcNoteHero')) {
      var cap = (hero.closest ? hero.closest('.hero-capture') : hero.parentNode);
      if (cap && cap.parentNode) {
        var row = document.createElement('div');
        row.className = 'zf-src-row';
        row.innerHTML = '<svg aria-hidden="true"><use href="#i-link"></use></svg>'
          + '<input id="zfSrcNoteHero" type="text" maxlength="120" aria-label="来源备注（可选）" placeholder="来源备注（可选）：项目讨论 / AI 对话 / 某次面试">';
        cap.parentNode.insertBefore(row, cap.nextSibling);
      }
    }
    var inbox = q('#inboxInput');
    if (inbox && !q('#zfSrcNoteInbox')) {
      var cm = (inbox.closest ? inbox.closest('.compose-main') : inbox.parentNode);
      if (cm) {
        var foot = q('.compose-foot', cm);
        var row2 = document.createElement('div');
        row2.className = 'zf-src-row';
        row2.innerHTML = '<svg aria-hidden="true"><use href="#i-link"></use></svg>'
          + '<input id="zfSrcNoteInbox" type="text" maxlength="120" aria-label="来源备注（可选）" placeholder="来源备注（可选）：项目讨论 / AI 对话 / 某次面试">';
        if (foot && foot.parentNode === cm) cm.insertBefore(row2, foot); else cm.appendChild(row2);
      }
    }
    var qn = q('#quickNoteInput');
    if (qn && !q('#zfSrcNoteQuick')) {
      var body = (qn.closest ? qn.closest('.modal-body') : qn.parentNode);
      var pick = null;
      if (body) {
        qa('label.field', body).forEach(function (lb) {
          if (pick) return;
          var sp = q('span', lb);
          if (sp && /来源备注/.test(sp.textContent || '')) {
            var inp = q('input', lb);
            if (inp) pick = inp;
          }
        });
      }
      if (pick && !pick.id) pick.id = 'zfSrcNoteQuick';
    }
  }
  function zoInboxNoteValue(which) {
    var el = q(which === 'hero' ? '#zfSrcNoteHero' : (which === 'inbox' ? '#zfSrcNoteInbox' : '#zfSrcNoteQuick'));
    return el ? String(el.value || '').trim() : '';
  }
  function zoInboxNoteClear(which) {
    var el = q(which === 'hero' ? '#zfSrcNoteHero' : (which === 'inbox' ? '#zfSrcNoteInbox' : '#zfSrcNoteQuick'));
    if (el) el.value = '';
  }
  /* ---------- 批次二十八补丁结束 ---------- */

  function renderAll() {
    setTimeout(function () { try { b13Fix(); } catch (e) { console.error(e); } }, 0);
    try { renderDashboard(); } catch (e) { console.error(e); }
    try { renderModule(); } catch (e) { console.error(e); }
    try { renderKnowledge(); } catch (e) { console.error(e); }
    try { renderRelations(); } catch (e) { console.error(e); }
    try { renderPending(); } catch (e) { console.error(e); }
    try { renderSnapshots(); } catch (e) { console.error(e); }
    try { renderInbox(); } catch (e) { console.error(e); }
    try { zoInboxNoteEnsure(); } catch (e) { console.error(e); }
    try { zoRichEnsure(); } catch (e) { console.error(e); }
    try { zoModFilterStyle(); } catch (e) { console.error(e); }
    try { renderBatches(); } catch (e) { console.error(e); }
    try { zoMatWholeEnsure(); } catch (e) { console.error(e); }
    try { renderData(); } catch (e) { console.error(e); }
    try { renderRecycle(); } catch (e) { console.error(e); }
    try { renderGaps(); } catch (e) { console.error(e); }
    try { zoSearchStatusEnsure(); } catch (e) { console.error(e); }
    /* BUG-116：原先这里对不存在的 #inboxCount 做空操作（写不进去也查不到），口径已由 renderInbox → zoInboxCountPaint 接管 */
    var nr = q('#navRelCount'); if (nr) nr.textContent = String(D.relations.length);
    var np = q('#navPendingCount'); if (np) np.textContent = String((D.stats && D.stats.pendingItems) || D.pending.length);
    var nn = q('#navNodeCount'); if (nn) nn.textContent = String(D.active.length);
    var sf = q('#searchModuleFilter');
    if (sf) {
      sf.innerHTML = '<option value="">全部模块</option>';
      D.modulesActive.forEach(function (m) {
        var o = document.createElement('option');
        o.value = m.module_id;   /* BUG-042：此前只写 textContent、不带 value，且全文件无读取处，等于可用但无效的控件 */
        o.textContent = m.name;
        sf.appendChild(o);
      });
      var keepSel = (D.modulesActive || []).some(function (m) { return m.module_id === searchModuleSel; });
      if (!keepSel) searchModuleSel = '';
      sf.value = searchModuleSel;
    }
    /* 批次四十二（模块化基座）：整轮渲染收尾后广播一次，模块只挂 hook、不改主体 */
    try { if (window.ZF_MOD && window.ZF_MOD.emit) window.ZF_MOD.emit('render'); } catch (e) { console.error(e); }
  }

  /* 批次二八四（BUG-261）：启动窗内 boot 收尾的程序化导航会走冻结页 navigate()
     （其内部 closeModals 只按 .modal-backdrop 一刀切），把用户在 loadAll/模块链未稳的
     启动窗内显式打开的命令面板（Ctrl+K / 全局搜索按钮）连带隐藏——面板瞬现即收、
     需二次打开；启动稳定后无此问题。修法：boot 内导航前快照在场可见的 .modal-backdrop，
     导航后原样恢复显隐并还原焦点——用户主动打开的面板保持驻留，直到用户自己关闭
     （Esc / 再次 Ctrl+K / 点击遮罩）；启动窗外的所有导航行为零变化（不改冻结页、
     不动 closeModals 本体，BUG-250/251 占位契约与 BUG-256/265 失败出口不触碰）。 */
  function bootNavKeepModals(fn) {
    var keep = qa('.modal-backdrop').filter(function (m) { return !m.hidden; });
    if (!keep.length) { fn(); return; }
    var ae = document.activeElement;
    fn();
    keep.forEach(function (m) { m.hidden = false; });
    if (ae && ae.id && ae.focus) { try { ae.focus(); } catch (e) {} }
  }

  async function boot() {
    schema = await API.schema();
    if (schema !== 'v3.3') {
      throw new Error('后端安全视图未就绪（当前 ' + schema + '），需应用 v3.3 迁移后重试');
    }
    await loadAll();
    applyUnlock();
    await loadProfile();
    renderAll();
    zfTagCopyBtn();
    /* QA 批次48（Medium·路由回退）：nav('dashboard') 内部 pushState 会把 location.hash 改写成 #dashboard，
       深链必须在它之前解析；且此刻鉴权水合已完成，路由解析失败给明确提示而非静默回退 */
    /* 批次144（BUG-237②）：深链来源改取「文档初始 URL」（performance navigation entry），
       不读实时 location.hash——全新会话登录场景下，无会话初始化时 showLock/lockRouteOnly
       已把 hash 推成 #lock，读实时值会把锁屏路由当深链回放（nav('dashboard') 后又 nav('lock')，
       卡锁页/抢占真深链，即「登录后无操作自动跳转」根因；堆栈实证见手册 BUG-237 条）。
       navigation entry 的 name 是文档初始 URL、不受 pushState 影响（b139 initId 同款取证法）；
       取不到时回退实时 hash（保有会话整页直开场景两者一致），#lock 双保险排除。 */
    var bootDeep = (function () {
      var h = '';
      try {
        var nav0 = (performance.getEntriesByType && performance.getEntriesByType('navigation')[0]) || null;
        var nm = String((nav0 && nav0.name) || '');
        var hi = nm.indexOf('#');
        if (hi >= 0) h = nm.slice(hi);
      } catch (e) {}
      if (!h) h = String(location.hash || '');
      if (h === '#lock') h = '';
      return (h && h.length > 1) ? h : '';
    })();
    /* 批次四十一（M7）：面试库深链由 ZF_M7 解析（冻结路由没有子视图，直接 nav 会被兜回首页）——
       必须先于 nav('dashboard')，否则其 pushState 已把 hash 改写成 #dashboard，bootHash 读不到原深链 */
    if (bootDeep && bootDeep.indexOf('#interviews') === 0) {
      var m7DeepOk = false;
      try { m7DeepOk = window.ZF_M7 && window.ZF_M7.bootHash(); } catch (e) { console.error(e); }
      if (m7DeepOk) return;
      toast('面试库深链解析失败，已回到面试库列表');
      bootNavKeepModals(function () { nav('interviews'); });
      return;
    }
    bootNavKeepModals(function () {
      nav('dashboard');
      if (bootDeep) nav(bootDeep.slice(1));
    });
  }

  window.addEventListener('popstate', function () { if (GATE.on) lockRouteOnly(); });
  window.addEventListener('hashchange', function () { if (GATE.on) lockRouteOnly(); });

  window.addEventListener('zf:unauth', function () {
    toast('会话已失效，请重新登录');
    showLock();
  });

  /* QA #424-1：导入文本一改，预览即标过期（含粘贴 / 载入骨架 / 手改三种入口） */
  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'importText') zoPreviewMarkStale();
  });
  document.addEventListener('paste', function (e) {
    if (e.target && e.target.id === 'importText') setTimeout(zoPreviewMarkStale, 0);
  });

  /* ================= 批次十二：外部 HTML 挂载与跳转 =================
     存储选型（一句话）：Supabase Storage 拒收 text/html、浏览器侧又不允许直连表，
     所以成品 HTML 只能落在当前浏览器的 IndexedDB（zf.mounts.v1）里——刷新不丢，
     换设备/换浏览器不同步，面板里对用户明写了这一条。 */
  var ZF_EXT_BUILTIN = [
    { id: 'builtin:six-sigma-ch1', name: '六西格玛 · 第一章', size: 0, at: 0, url: 'six-sigma-ch1.html', builtin: true }
  ];
  var ZF_EXT_MAX = 5 * 1024 * 1024;
  var EXT = { db: null, userRows: [], ready: false, init: false, lastUrl: null, draft: null };
  var EXT_KEY = 'zf.mounts.v1';

  function extDb() {
    if (EXT.db) return Promise.resolve(EXT.db);
    return new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error('当前浏览器不支持本地文件库')); return; }
      var rq = indexedDB.open(EXT_KEY, 1);
      rq.onupgradeneeded = function () {
        var db = rq.result;
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      };
      rq.onsuccess = function () { EXT.db = rq.result; res(EXT.db); };
      rq.onerror = function () { rej(rq.error || new Error('本地文件库打开失败')); };
    });
  }
  function extTx(mode, stores, body) {
    return extDb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(stores, mode);
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { rej(tx.error || new Error('本地文件库写入失败')); };
        tx.onabort = function () { rej(tx.error || new Error('本地文件库事务中止')); };
        try { body(tx); } catch (err) { try { tx.abort(); } catch (e2) {} rej(err); }
      });
    });
  }
  function extAll() {
    return extDb().then(function (db) {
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
  function extBlobGet(id) {
    return extDb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(['blobs'], 'readonly');
        var rq = tx.objectStore('blobs').get(id);
        rq.onsuccess = function () { res(rq.result || null); };
        rq.onerror = function () { rej(rq.error || new Error('读取文件失败')); };
      });
    });
  }
  function extSave(rec, blob) {
    return extTx('readwrite', ['meta', 'blobs'], function (tx) {
      tx.objectStore('blobs').put(blob, rec.id);
      tx.objectStore('meta').put(rec);
    });
  }
  function extDrop(id) {
    return extTx('readwrite', ['meta', 'blobs'], function (tx) {
      tx.objectStore('blobs').delete(id);
      tx.objectStore('meta').delete(id);
    });
  }

  function extRows() {
    var user = (EXT.userRows || []).slice().sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    /* 批次三五九：内置条目收编进云端清单后由 b359 置 ZF_B359_HIDE_BUILTIN，
       此处整体隐藏硬编码内置项（DOM 零残留），b262/b272 的 builtin 分支随之成为休眠代码 */
    if (window.ZF_B359_HIDE_BUILTIN) return user;
    return ZF_EXT_BUILTIN.concat(user);
  }
  function extFind(id) {
    var list = extRows();
    for (var i = 0; i < list.length; i++) { if (list[i].id === id) return list[i]; }
    return null;
  }
  function extBytes(n) {
    if (!n && n !== 0) return '—';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }
  function extNewId() {
    return 'mount-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }
  function extMsg(text, tone) {
    var m = q('#zfExtMsg');
    if (!m) return;
    m.textContent = text || '';
    if (tone) m.dataset.tone = tone; else delete m.dataset.tone;
  }
  function extDraftReset() {
    var f = q('#zfExtFile'), nw = q('#zfExtNameWrap'), db = q('#zfExtDo');
    EXT.draft = null;
    if (f) { try { f.value = ''; } catch (e) {} }
    if (nw) nw.dataset.on = '0';
    if (db) db.hidden = true;
  }
  function extChip(row) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'zf-ext-chip';
    b.setAttribute('data-ext-open', row.id);
    var icon = document.createElement('span');
    icon.innerHTML = '<svg aria-hidden="true"><use href="' + (row.builtin ? '#i-book' : '#i-file') + '"></use></svg>';
    b.appendChild(icon.firstChild);
    var sp = document.createElement('span');
    sp.textContent = row.name;
    b.appendChild(sp);
    return b;
  }
  function extRowEl(row) {
    var el = document.createElement('div');
    el.className = 'zf-ext-row';
    var copy = document.createElement('div');
    copy.className = 'zf-ext-rowcopy';
    var strong = document.createElement('strong');
    strong.textContent = row.name;
    var small = document.createElement('small');
    small.textContent = row.builtin
      ? '内置 · 仓库文件 · six-sigma-ch1.html'
      : ('本地挂载 · ' + extBytes(row.size) + ' · ' + (row.at ? when(new Date(row.at).toISOString()) : '—'));
    copy.appendChild(strong); copy.appendChild(small);
    var open = document.createElement('button');
    open.type = 'button'; open.className = 'zf-ext-open';
    open.setAttribute('data-ext-open', row.id);
    open.textContent = '打开';
    el.appendChild(copy); el.appendChild(open);
    if (!row.builtin) {
      var del = document.createElement('button');
      del.type = 'button'; del.className = 'zf-ext-del';
      del.setAttribute('data-ext-del', row.id);
      del.setAttribute('data-armed', '0');
      del.textContent = '删除';
      el.appendChild(del);
    }
    return el;
  }
  function extPaint() {
    var list = extRows();
    var chips = q('#zfExtChips'), shelf = q('#zfExtShelfList'), rows = q('#zfExtRows'), cnt = q('#zfExtCount');
    if (chips) { chips.innerHTML = ''; for (var i = 0; i < list.length; i++) chips.appendChild(extChip(list[i])); }
    if (shelf) { shelf.innerHTML = ''; for (var j = 0; j < list.length; j++) shelf.appendChild(extChip(list[j])); }
    if (rows) { rows.innerHTML = ''; for (var k = 0; k < list.length; k++) rows.appendChild(extRowEl(list[k])); }
    if (cnt) {
      /* 批次三五九：内置项隐藏后计数不再写「内置 1 个」（BUG-298 教训：空态也要写实口径） */
      var biN = 0;
      for (var bi = 0; bi < list.length; bi++) { if (list[bi] && list[bi].builtin) biN++; }
      cnt.textContent = list.length + ' 个' + (biN ? '（内置 ' + biN + ' 个）' : '');
    }
  }
  /* 批次三五九：暴露给 b359（隐藏内置项后需即时重绘三处总览区） */
  window.ZF_EXT_PAINT = extPaint;
  function extInitDom() {
    if (EXT.init) return;
    EXT.init = true;
    var stats = q('#page-dashboard .stats-grid');
    if (stats && stats.parentNode && !q('#zfExtStrip')) {
      var strip = document.createElement('div');
      strip.id = 'zfExtStrip';
      strip.innerHTML = '<div class="zf-ext-head"><strong>已挂载的成品页面</strong>'
        + '<small>点一下就在新标签页打开；自己做的 HTML 也能传上来挂在这里。</small></div>'
        + '<div class="zf-ext-chips" id="zfExtChips"></div>'
        + '<button type="button" class="btn btn-sm" id="zfExtOpenPanel"><svg aria-hidden="true"><use href="#i-plus"></use></svg><span>挂载 HTML</span></button>';
      stats.parentNode.insertBefore(strip, stats);
    }
    /* 冻结的 index.html 里 #resourceView 被套在 #inboxView 内部：后者一旦 hidden，
       资料库整块跟着不渲染（点「原始资料库」实际什么也看不到）。运行时挪成兄弟节点，
       index.html 一个字节不动。 */
    var rv = q('#resourceView'), iv = q('#inboxView');
    if (rv && iv && iv.contains(rv) && iv.parentNode) iv.parentNode.insertBefore(rv, iv.nextSibling);
    var rl = q('#resourceView .resource-list');
    if (rl && rl.parentNode && !q('#zfExtShelf')) {
      var shelf = document.createElement('div');
      shelf.id = 'zfExtShelf';
      shelf.innerHTML = '<div class="zf-ext-shelf-head"><strong>已挂载成品页面</strong>'
        + '<small>内置与自上传的 HTML，点名称即新标签页打开</small></div>'
        + '<div class="zf-ext-shelf-list" id="zfExtShelfList"></div>';
      rl.parentNode.insertBefore(shelf, rl.nextSibling);
    }
    if (!q('#zfExtPanel')) {
      var bd = document.createElement('div');
      bd.id = 'zfExtBackdrop'; bd.hidden = true;
      var pn = document.createElement('div');
      pn.id = 'zfExtPanel'; pn.hidden = true;
      pn.setAttribute('role', 'dialog'); pn.setAttribute('aria-modal', 'true');
      pn.setAttribute('aria-labelledby', 'zfExtPanelTitle');
      pn.innerHTML = '<h3 id="zfExtPanelTitle">挂载 HTML 页面</h3>'
        + '<p class="zf-ext-note">支持 .html / .htm，单文件不超过 5 MB。文件只存放在当前浏览器本地，换设备或换浏览器不会同步。</p>'
        + '<div id="zfExtPick"><span>＋ 选择 HTML 文件</span><input id="zfExtFile" type="file" accept=".html,.htm,text/html" aria-label="选择 HTML 文件"></div>'
        + '<div id="zfExtNameWrap" data-on="0"><label for="zfExtName">名称（列表里显示的名字）</label>'
        + '<input id="zfExtName" type="text" maxlength="60" placeholder="例如：六西格玛 · 第一章"></div>'
        + '<div id="zfExtMsg"></div>'
        + '<div class="zf-ext-actions"><button type="button" class="btn btn-sm" id="zfExtCancel">关闭</button>'
        + '<button type="button" class="btn btn-primary btn-sm" id="zfExtDo" hidden><span>确认挂载</span></button></div>'
        + '<div><div class="zf-ext-shelf-head"><strong>已挂载</strong><small id="zfExtCount"></small></div>'
        + '<div id="zfExtRows"></div></div>';
      document.body.appendChild(bd);
      document.body.appendChild(pn);
    }
    /* 「添加资料」原先只有一句假提示；批次十二起改为打开挂载面板 */
    var addBtn = q('#resourceView .toolbar .btn-primary');
    if (addBtn && addBtn.dataset && addBtn.dataset.toast) {
      delete addBtn.dataset.toast;
      addBtn.id = 'zfExtAddBtn';
      addBtn.title = '挂载 HTML 页面';
    }
  }
  function extLoad() {
    return extAll().then(function (rows) {
      EXT.userRows = Array.isArray(rows) ? rows : [];
      EXT.ready = true;
      extPaint();
    }).catch(function (err) {
      EXT.userRows = []; EXT.ready = true;
      extPaint();
      extMsg('本地文件库不可用：' + (err && err.message ? err.message : err), 'err');
    });
  }
  function extInit() {
    extInitDom();
    extPaint();
    if (!EXT.ready) extLoad();
  }
  function openExtPanel() {
    extInitDom();
    var bd = q('#zfExtBackdrop'), pn = q('#zfExtPanel');
    if (!pn) return;
    if (bd) bd.hidden = false;
    pn.hidden = false;
    extPaint();
    if (!EXT.ready) extLoad();
    extMsg('支持 .html / .htm，单文件 ≤ 5 MB。文件只存本机浏览器。', null);
  }
  function closeExtPanel() {
    var bd = q('#zfExtBackdrop'), pn = q('#zfExtPanel');
    if (bd) bd.hidden = true;
    if (pn) pn.hidden = true;
    extDraftReset();
    extMsg('', null);
  }
  function extOpenRow(id) {
    var row = extFind(id);
    if (!row) { toast('这条挂载记录已不存在'); return; }
    if (row.builtin) { window.open(row.url, '_blank', 'noopener'); return; }
    /* 先同步开窗，再异步取 Blob：不然会被当成非用户手势而被弹窗拦截 */
    var win = window.open('', '_blank');
    if (!win) { toast('浏览器拦下了新标签页，请允许本站弹出窗口后重试'); return; }
    try {
      win.document.title = row.name;
      var tip = win.document.createElement('p');
      tip.style.cssText = 'font:13px/1.6 sans-serif;color:#7b8781;padding:24px';
      tip.textContent = '正在打开「' + row.name + '」…';
      (win.document.body || win.document.documentElement).appendChild(tip);
    } catch (e) {}
    extBlobGet(row.id).then(function (blob) {
      if (!blob) { try { win.close(); } catch (e) {} toast('文件内容已丢失，请重新挂载'); return; }
      var url = URL.createObjectURL(blob);
      if (EXT.lastUrl) { try { URL.revokeObjectURL(EXT.lastUrl); } catch (e) {} }
      EXT.lastUrl = url;
      win.location.href = url;
    }).catch(function (err) {
      try { win.close(); } catch (e) {}
      toast('打开失败：' + (err && err.message ? err.message : err));
    });
  }
  function extPick(file) {
    extMsg('', null);
    if (!file) return;
    var nm = file.name || '';
    var extOk = /\.html?$/i.test(nm) || /^text\/html$/i.test(file.type || '');
    if (!extOk) { extMsg('只支持 .html / .htm 文件，当前选的是「' + nm + '」', 'err'); extDraftReset(); return; }
    if (!file.size) { extMsg('这个文件是空的，没有可挂载的内容', 'err'); extDraftReset(); return; }
    if (file.size > ZF_EXT_MAX) { extMsg('文件 ' + extBytes(file.size) + '，超过 5 MB 上限', 'err'); extDraftReset(); return; }
    var rd = new FileReader();
    rd.onload = function () {
      var head = String(rd.result || '');
      if (!/<\s*(!doctype|html|head|body|meta|title|div|p|script|style|section)/i.test(head)) {
        extMsg('文件内容不像 HTML（前 4 KB 里没有任何标签），已拒绝挂载', 'err');
        extDraftReset();
        return;
      }
      EXT.draft = { file: file, name: nm.replace(/\.html?$/i, '') || '未命名页面' };
      var nw = q('#zfExtNameWrap'), ni = q('#zfExtName'), db = q('#zfExtDo');
      if (ni) ni.value = EXT.draft.name;
      if (nw) nw.dataset.on = '1';
      if (db) db.hidden = false;
      extMsg('已选择 ' + nm + '（' + extBytes(file.size) + '），改好名称后点「确认挂载」', 'ok');
    };
    rd.onerror = function () { extMsg('读取文件失败，请重试', 'err'); extDraftReset(); };
    try { rd.readAsText(file.slice ? file.slice(0, 4096) : file); } catch (e) { extMsg('读取文件失败，请重试', 'err'); extDraftReset(); }
  }
  function extDoUpload() {
    if (!EXT.draft || !EXT.draft.file) { extMsg('请先选择一个 HTML 文件', 'err'); return; }
    var ni = q('#zfExtName');
    var name = (ni && ni.value ? ni.value : '').replace(/\s+/g, ' ').trim();
    if (!name) { extMsg('请先给这个页面起个名字（列表里会显示这个名字）', 'err'); return; }
    if (name.length > 60) name = name.slice(0, 60);
    var f = EXT.draft.file;
    var rec = { id: extNewId(), name: name, size: f.size, at: Date.now(), mime: f.type || 'text/html' };
    var db = q('#zfExtDo');
    if (db) { db.disabled = true; setBusy(db, true); }
    extSave(rec, f).then(function () {
      EXT.userRows = (EXT.userRows || []).concat([rec]);
      extPaint();
      extDraftReset();
      if (db) { db.disabled = false; setBusy(db, false); }
      extMsg('已挂载「' + name + '」，刷新本页仍会保留', 'ok');
    }).catch(function (err) {
      if (db) { db.disabled = false; setBusy(db, false); }
      extMsg('挂载失败：' + (err && err.message ? err.message : err), 'err');
    });
  }
  function extDelete(id, btn) {
    var row = extFind(id);
    if (!row || row.builtin) return;
    if (btn && btn.getAttribute('data-armed') !== '1') {
      btn.setAttribute('data-armed', '1');
      btn.textContent = '确认删除';
      extMsg('再点一次「确认删除」即从本机移除「' + row.name + '」，文件本体一并删除、不可恢复', 'err');
      return;
    }
    extDrop(id).then(function () {
      EXT.userRows = (EXT.userRows || []).filter(function (r) { return r.id !== id; });
      extPaint();
      extMsg('已删除「' + row.name + '」', 'ok');
    }).catch(function (err) {
      extMsg('删除失败：' + (err && err.message ? err.message : err), 'err');
    });
  }
  function extPanelClick(t) {
    if (closestOf(t, '#zfExtBackdrop')) { closeExtPanel(); return; }
    if (!closestOf(t, '#zfExtPanel')) return;
    if (closestOf(t, '#zfExtCancel')) { closeExtPanel(); return; }
    if (closestOf(t, '#zfExtDo')) { extDoUpload(); return; }
    var dl = closestOf(t, '[data-ext-del]');
    if (dl) { extDelete(dl.getAttribute('data-ext-del'), dl); return; }
    var op = closestOf(t, '[data-ext-open]');
    if (op) { extOpenRow(op.getAttribute('data-ext-open')); return; }
  }
  function extEntryClick(t) {
    if (closestOf(t, '#zfExtOpenPanel, #zfExtAddBtn')) { openExtPanel(); return; }
    var op = closestOf(t, '[data-ext-open]');
    if (op) { extOpenRow(op.getAttribute('data-ext-open')); }
  }

  /* ===== 批次十三：积压缺陷清理（055 / 056 / 057 / 058 / 059 / 062 / 065 / 067） =====
     全部在运行时注入，index.html 一个字节不动。 */
  var zoPendingOnly = false;
  var zoLinkStash = null;
  var zoBusy = {};

  /* ---- BUG-056：体检条只从 fn_stats 取数，删掉 index.html 里写死的尾串（18/61/49） ---- */
  function zoCov(sc, st) {
    if (!sc || !st) return;
    var m = st.mastery || {};
    var nodes = st.nodes || (D.active ? D.active.length : 0);
    var rel = (st.relations != null) ? st.relations : (D.relations ? D.relations.length : 0);
    var mats = (st.materials != null) ? st.materials : (D.materials ? D.materials.length : null);
    var pend = (st.pendingItems != null) ? st.pendingItems : (D.pending ? D.pending.length : 0);
    var ing = (st.statusCounts && (st.statusCounts['整理中'] || st.statusCounts['整理中过久'])) || 0;
    var t1 = m['未学'] || 0, t2 = m['在学'] || 0, t3 = m['能讲清'] || 0;
    var sum = t1 + t2 + t3;
    var html = '<span><strong>全库体检：</strong>关联节点 ' + nodes + ' · 引用资料 ' + (mats == null ? '—' : mats)
      + ' · 整理中 ' + ing + ' · 待确认 ' + pend
      + '　｜　<strong>掌握状态：</strong>未学 ' + t1 + ' · 在学 ' + t2 + ' · 能讲清 ' + t3
      + '（三档合计 ' + sum + (sum === nodes ? '，与节点总数一致' : '，与节点总数 ' + nodes + ' 不一致') + '）</span>';
    if (sc.innerHTML !== html) sc.innerHTML = html;
    sc.dataset.zfSource = 'fn_stats';
  }

  /* ---- BUG-057：关联卡要有方向（A 侧看到的上游/下游，B 侧自动倒装） ---- */
  function zoDir(r) {
    var side = '';
    if (current && current.nodeId) {
      if (r && r.from_node === current.nodeId) side = 'from';
      else if (r && r.to_node === current.nodeId) side = 'to';
    }
    if (r.type === '上游依赖') return side === 'to' ? '下游 →' : '上游 ←';
    if (r.type === '下游延伸') return side === 'to' ? '上游 ←' : '下游 →';
    return '';
  }
  function zoDirPrefix(r) { var d = zoDir(r); return d ? d + ' · ' : ''; }

  /* ---- BUG-058：待连接行的创建目标 / 激活关联 ---- */
  function zoLinkByIndex(i) { return (D.links && D.links[i]) ? D.links[i] : null; }
  function zoCreateTarget(i) {
    var l = zoLinkByIndex(i);
    if (!l) { toast('这条待连接已不存在，请刷新后重试'); return; }
    zoLinkStash = { index: i, text: l.target_text || '', from: l.from_node || null, type: l.type || '下游延伸', note: l.note || '' };
    var ui = window.ZF_UI;
    if (ui && ui.openModal) ui.openModal('nodeModal');
    var t = q('#newNodeTitle');
    if (t) { t.value = l.target_text || ''; t.focus(); }
    var hint = q('#zfLinkHint');
    if (!hint) {
      var box = q('#nodeModal .field');
      if (box && box.parentNode) { hint = document.createElement('p'); hint.id = 'zfLinkHint'; hint.className = 'form-hint'; box.parentNode.insertBefore(hint, box.nextSibling); }
    }
    if (hint) hint.textContent = '正在为待连接「' + (l.target_text || '') + '」创建目标节点，保存后自动建立关联。';
  }
  function zoLinkDone(nid) {
    if (!zoLinkStash) return;
    var st = zoLinkStash; zoLinkStash = null;
    var hint = q('#zfLinkHint'); if (hint) hint.remove();
    if (!st.from) { toast('节点已创建；该待连接缺少来源节点，关联未建立'); return; }
    API.createRelation({ from: st.from, to: nid, type: st.type, note: st.note || '由待连接创建目标生成' })
      .then(afterWrite('目标节点已创建，关联已建立')).catch(fail);
  }
  function zoActivate(i) {
    var l = zoLinkByIndex(i);
    if (!l) { toast('这条待连接已不存在，请刷新后重试'); return; }
    if (!l.from_node) { toast('该待连接缺少来源节点，无法激活'); return; }
    var title = l.target_text || '';
    var target = null;
    (D.active || []).forEach(function (n) { if (!target && n.title === title) target = n; });
    if (!target) { toast('库里没有标题为「' + title + '」的节点，请先点「创建目标」建出来'); return; }
    API.createRelation({ from: l.from_node, to: target.id, type: l.type || '下游延伸', note: l.note || '由待连接激活' })
      .then(afterWrite('关联已激活：「' + (l.from_node_title || '来源') + '」与「' + title + '」')).catch(fail);
  }

  /* ---- BUG-062：版本「只读回看」接通 fn_version_view，只读、不回滚 ---- */
  function zoVersionView(id) {
    /* BUG-108（M5-F09）：从「状态与快照」页点「查看当时节点」时，面板要渲染在当前可见页。
       旧实现固定挂进 #page-data 的 versions 隐藏 section —— 按钮点了屏幕没有任何变化。
       快照页激活时改挂 snapshot-layout 自身；其余入口（整库版本历史的 data-rollback）保持原位。 */
    var snapPage = q('#page-snapshots');
    var onSnap = !!(snapPage && snapPage.classList.contains('active'));
    var box, list;
    if (onSnap) {
      box = q('#zfSnapView', snapPage);
      if (!box) {
        box = document.createElement('section');
        box.id = 'zfSnapView';
        box.className = 'panel';
        box.style.cssText = 'margin-top:14px';
        var layout = q('.snapshot-layout', snapPage) || q('#snapshotList', snapPage);
        if (layout && layout.parentNode) layout.parentNode.insertBefore(box, layout.nextSibling);
        else snapPage.appendChild(box);
      }
    } else {
      box = q('#zfVersionView');
      list = q('#versionList');
      if (!box) {
        box = document.createElement('section');
        box.id = 'zfVersionView';
        box.className = 'panel';
        box.style.cssText = 'margin-top:14px';
        if (list && list.parentNode) list.parentNode.insertBefore(box, list);
      }
    }
    /* 批次三十三：快照页的面板挂在 snapshot-layout（真实库长得有上万像素）之后，点按钮后视口不动像「没反应」。
       面板一挂上就滚到可见位置：smooth 失败时退回即时滚动，任何情况下都不影响只读回看本身。 */
    if (onSnap) {
      /* 面板排在快照列表之后、贴着页尾：直接 scrollIntoView 会被文档末尾截住、只露一条边（实测 top 仍停在 760+）。
         给面板补一屏底部空白（收起时移除），再把面板顶滚到视口上方 80px —— 点完屏幕一定有可见变化。 */
      var spacer = q('#zfSnapSpacer', snapPage);
      if (!spacer) {
        spacer = document.createElement('div');
        spacer.id = 'zfSnapSpacer';
        spacer.style.cssText = 'height:' + ((window.innerHeight || 800) + 40) + 'px';
        if (box.parentNode) box.parentNode.insertBefore(spacer, box.nextSibling);
      }
      try {
        var absTop = box.getBoundingClientRect().top + (window.pageYOffset || document.documentElement.scrollTop || 0) - 80;
        if (!(absTop > 0)) absTop = 0;
        try { window.scrollTo({ top: absTop, behavior: 'smooth' }); }
        catch (e0) { window.scrollTo(0, absTop); }
      } catch (e) { try { box.scrollIntoView(true); } catch (e2) { console.error(e2); } }
    }
    box.innerHTML = '<div class="panel-head"><div><h2>版本只读回看</h2><p class="panel-sub">读取中…</p></div></div>';
    API.versionDetail(id).then(function (v) {
      v = v || {};
      var p = v.payload || {};
      var cnt = function (k) { return (p && p[k] && p[k].length != null) ? p[k].length : 0; };
      var masked = (v.maskedBlocks && v.maskedBlocks.length != null) ? v.maskedBlocks.length : 0;
      var tables = p && typeof p === 'object' ? Object.keys(p) : [];
      var html = '<div class="panel-head"><div><h2>版本只读回看</h2>'
        + '<p class="panel-sub">' + when(v.created_at) + ' · ' + (v.kind || 'manual') + ' · ' + (v.bytes ? Math.round(v.bytes / 1024) + ' KB' : '大小未知') + ' · ' + (v.label || '未命名') + '</p></div>'
        + '<button class="btn btn-sm" data-zf-vclose>收起</button></div>'
        + '<div class="coverage-strip" style="margin:0 0 10px"><span><strong>载荷：</strong>节点 ' + cnt('nodes') + ' · 区块 ' + cnt('blocks')
        + ' · 关联 ' + cnt('relations') + ' · 待确认 ' + cnt('pending_items') + ' · 资料 ' + cnt('materials')
        + '　｜　<strong>敏感区块：</strong>' + masked + ' 条（回看按遮罩态展示，正文不出服务端）</span></div>'
        + '<div class="position-note"><span><strong>只读，不回滚</strong> 这里只呈现该版本在服务端保存的轮廓与计数，不做恢复操作；'
        + '历史版本按 fn_version_list 返回的真实条目列出，' + (tables.length ? '载荷含 ' + tables.length + ' 张表。' : '载荷为空。') + '</span></div>';
      /* BUG-108：把快照里存下来的节点条目读出来（title / number 为副本；deleted_at 非空显式标注已删） */
      var vnodes = (p && p.nodes && p.nodes.length != null) ? p.nodes : [];
      var vnodesHtml = '';
      if (vnodes.length) {
        vnodesHtml = '<div class="zf-ver-nodes"><h3 style="margin:14px 0 6px;font-size:13px">当时节点 ' + vnodes.length + ' 条</h3>'
          + '<ul style="margin:0;padding-left:18px;font-size:12px;line-height:1.75">'
          + vnodes.map(function (n) {
            var gone = !!n.deleted_at;
            return '<li data-zf-ver-node="' + (n.id || '') + '" data-zf-ver-gone="' + (gone ? '1' : '0') + '" style="cursor:pointer">'
              + '<span>' + ((n.number ? n.number + ' ' : '') + (n.title || '（无标题）')) + '</span>'
              + (gone ? ' <span class="badge red" style="margin-left:6px">已删除</span>' : '')
              + '</li>';
          }).join('') + '</ul></div>';
      }
      box.innerHTML = html + vnodesHtml;
      qa('[data-zf-ver-node]', box).forEach(function (li) {
        li.addEventListener('click', function (e) {
          e.preventDefault(); e.stopPropagation();
          var nid = li.getAttribute('data-zf-ver-node') || '';
          var gone = li.getAttribute('data-zf-ver-gone') === '1';
          if (gone || !nodeById(nid)) {
            toast('该节点已在当前库中删除，快照只保留当时的标题与编号（' + String(nid).slice(0, 8) + '）—— 不做跳转，避免死链');
            return;
          }
          openNode(nid);
        }, true);
      });
      var c = q('[data-zf-vclose]', box);
      if (c) c.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var sp = q('#zfSnapSpacer', snapPage); if (sp) sp.remove();
        box.remove();
      }, true);
    }).catch(function (e) {
      box.innerHTML = '<div class="panel-head"><div><h2>版本只读回看</h2><p class="panel-sub">读取失败</p></div></div>'
        + '<div class="position-note"><span><strong>未拿到该版本内容</strong> ' + ((e && e.message) || '接口未就绪') + '</span></div>';
    });
  }

  /* ---- BUG-059：快照按钮改走 fn_create_version，落库后按真实条目重渲染 ----
     BUG-242（严重，批244 修复）：三个入口（模块页 #page-module / 节点页 #page-knowledge / 快照页
     #page-snapshots）共用本处理器，旧实现落库后复位 q('[data-save-snapshot]')——只命中文档序第一个
     （模块页那颗），点快照页按钮的这一次永不复位，按钮恒停 disabled+aria-busy(opacity .45)，
     disabled 又吞掉后续 click，用户既存不了第二份快照也拿不到任何原因。修法三条：
       ① snapBusySet(el) 按「本次点击的 el ∪ 全部同选择器按钮」批量置/复位，复位不再靠文档序猜；
       ② finish() 幂等，成功/失败/抛错/超时四条分支都必然复位一次（不再依赖 afterWrite 链的收尾 then）；
       ③ 30s 写超时兜底：复位 + 明示「可能已落库，请刷新确认；按钮已恢复可重试」，
          并用 title + 复点 toast 给出「正在保存」的原因，消除「不可用又无提示」。 */
  var SNAP_WRITE_TIMEOUT_MS = 30000;
  function snapBusySet(el, on) {
    var list = el ? [el] : [];
    qa('[data-save-snapshot]').forEach(function (b) { if (list.indexOf(b) < 0) list.push(b); });
    list.forEach(function (b) {
      if (!b) return;
      if (on) {
        b.disabled = true;
        b.setAttribute('aria-busy', 'true');
        b.setAttribute('title', '正在保存上一份快照…（完成或超时后自动恢复）');
      } else {
        b.disabled = false;
        b.removeAttribute('aria-busy');
        b.removeAttribute('title');
      }
    });
  }
  function zoSaveSnapshot(el) {
    if (zoBusy.snap) { toast('上一份快照还在保存中，请稍候再试（通常 1–3 秒；若长时间不变，刷新页面即可恢复按钮）'); return; }
    zoBusy.snap = 1;
    snapBusySet(el, true);
    var finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      zoBusy.snap = 0;
      snapBusySet(el, false);
    }
    var guard = setTimeout(function () {
      if (finished) return;
      finish();
      toast('快照保存超时（' + (SNAP_WRITE_TIMEOUT_MS / 1000) + ' 秒无响应）——写入可能已完成，请刷新页面确认；按钮已恢复，可再点一次重试');
    }, SNAP_WRITE_TIMEOUT_MS);
    Promise.resolve().then(function () {
      return API.createVersion('进度快照', false);
    }).then(function (r) {
      var id = r && (r.id || (r.version && r.version.id));
      if (r && r.ok === false) throw new Error(r.message || '服务端未返回版本记录');
      clearTimeout(guard);
      finish();   /* 落库即复位：刷新/重绘时长不再占用 busy 态 */
      toast('进度快照已落库' + (id ? '（版本 ' + String(id).slice(0, 8) + '）' : ''));
      return Promise.resolve(loadAll()).then(function () { renderAll(); });
    }).then(null, function (e) {
      if (finished) {   /* 已超时复位：写入本身没报错，只是重绘失败，补一句可见提示 */
        toast('快照已落库，但页面刷新失败：' + ((e && e.message) || e) + '（刷新页面即可看到最新快照）');
        return;
      }
      clearTimeout(guard);
      finish();
      toast('快照保存失败：' + ((e && e.message) || e) + '（按钮已恢复，可重试）');
    });
  }

  /* ---- 待确认：标记 + 跳回出处（用户报的「无法标记 / 来处看不到」） ---- */
  function zoResolve(el) {
    var id = el.dataset.resolvePending;
    if (!id || zoBusy['p' + id]) return;
    zoBusy['p' + id] = 1;
    el.disabled = true;
    var row = el.closest ? el.closest('.full-list-item, .inbox-item') : null;
    if (row) { row.dataset.zfResolving = '1'; }
    API.resolvePending({ id: id }).then(function (r) {
      /* BUG-111：原先直接展示服务端 r.remaining（线上恒比清单多 2）。改为重载后以待确认清单
         实际条数为唯一口径 —— 清单读 fn_pending_list（resolved_at 为空且节点未软删），与页面上
         看得见的行同源；服务端 remaining 不再参与展示。重载失败时不给数字，不编一个数。 */
      return loadAll().then(function () {
        renderAll(); zoAfterPending();
        var left = (D.pending || []).length;
        toast('已确认该条' + (left ? '，剩余待确认 ' + left + ' 条' : '，待确认清单已清空'));
        return r;
      }, function () {
        renderAll(); zoAfterPending();
        toast('已确认该条（清单刷新失败，剩余条数以页面为准）');
        return r;
      });
    }).catch(function (e) {
      el.disabled = false;
      if (row) delete row.dataset.zfResolving;
      var why = (e && e.message) || '接口失败';
      toast((/不存在或已处理/.test(why) ? '这一条已被处理过（可能刚在别处确认了），清单已刷新' : '标记失败：' + why));
      return loadAll().then(renderAll);
    }).then(function () { delete zoBusy['p' + id]; });
  }
  function zoAfterPending() {
    try { b13Fix(); } catch (e) {}
  }
  function zoJump(el) {
    var nid = el.dataset.jumpNode || '';
    var pid = el.dataset.jumpPending || '';
    if (nid) {
      var n = nodeById(nid);
      if (n) { current.moduleId = n.module_id; openNode(nid); return; }
      toast(ZO_NODE_GONE);
      nav('inbox'); return;
    }
    var p = null;
    (D.pending || []).forEach(function (x) { if (!p && String(x.id) === String(pid)) p = x; });
    nav(pid && p && p.sourceType === 'inbox' ? 'inbox' : 'pending');
    setTimeout(function () {
      var host = q('#pendingFullList');
      var rows = host ? qa('.full-list-item', host) : [];
      var hit = null;
      rows.forEach(function (r) { if (String(r.dataset.zfPendingId || '') === String(pid)) hit = r; });
      if (!hit && rows.length) {
        var idx = (D.pending || []).findIndex ? (D.pending || []).findIndex(function (x) { return String(x.id) === String(pid); }) : -1;
        hit = idx >= 0 ? rows[idx] : null;
      }
      if (hit) { hit.scrollIntoView({ block: 'center' }); hit.dataset.zfFlash = '1'; }
      else toast(p ? '该条在清单里未定位到行，已回到待确认页' : '这条记录已不在清单中（可能刚被处理）');
    }, 60);
  }

  /* ---- BUG-055：只看待确认 chip 真的过滤搜索结果 ---- */
  function zoPaintChip() {
    var c = q('#searchPendingBtn');
    if (!c) return;
    if (zoPendingOnly) c.classList.add('active'); else c.classList.remove('active');
    c.textContent = zoPendingOnly ? '只看待确认（已筛选）' : '只看待确认';
  }

  /* ---- 统一收尾修正（渲染后） ---- */
  function b13Fix() {
    try { zoDict(); } catch (e) { console.error(e); }
    zoCov(q('#page-dashboard .coverage-strip'), D.stats || {});
    zoPaintChip();
    var pp = q('#page-relations [data-tab-panel-id="pending"]');
    if (pp && D.links && D.links.length) {
      var rows = qa('.full-list-item', pp);
      rows.forEach(function (row, i) {
        if (!D.links[i]) return;
        var b = qa('.btn', row);
        if (b[0]) { b[0].disabled = false; b[0].dataset.zoCreateLink = String(i); b[0].textContent = '创建目标'; }
        if (b[1]) { b[1].disabled = false; b[1].dataset.zoActivateLink = String(i); b[1].textContent = '激活关联'; }
      });
    }
    var ph = q('#pendingFullList');
    if (ph) {
      var p1 = qa('.full-list-item', ph);
      p1.forEach(function (row, i) {
        if (!(D.pending || [])[i]) return;
        row.dataset.zfPendingId = String(D.pending[i].id);
        var jb = q('[data-jump-node]', row);
        if (jb) jb.dataset.jumpPending = String(D.pending[i].id);
      });
    }
  }

  /* ---- BUG-065：导航区单独滚动，回收站不再被底部常驻块压住 ----
     根因不是 CSS，而是校正只跑了一次：start() 量的时候导航尚未溢出（dataset 记 −158），
     底部块与徽标随后才定型，1280×800 下 #zfNavScroll 内容 518 / 视口 472，
     默认 scrollTop=0 把末项「回收站」截在 644–678、容器下沿 645，
     中心点 elementFromPoint 落到 .backup-note（压 27px）。
     修法：定型后二次补偿 + 变化后重算——双 rAF 先量，ResizeObserver 盯视口与底部块，
     MutationObserver 盯徽标文案；dataset 每次重算，不再留旧值。 */
  var zoNavUserScrolled = false, zoNavFrame = null, zoNavObs = null, zoNavMut = null, zoNavBound = false;

  function zoNavParts() {
    var sb = document.querySelector('#sidebar');
    if (!sb) return null;
    var bottom = q('.sidebar-bottom', sb);
    var w = document.getElementById('zfNavScroll');
    if (!bottom || !w) return null;
    return { sb: sb, bottom: bottom, w: w };
  }

  function zoNavMeasure() {
    var p = zoNavParts();
    if (!p) return null;
    var all = p.w.querySelectorAll('[data-route]');
    var last = all.length ? all[all.length - 1] : null;
    if (!last) return null;
    var wr = p.w.getBoundingClientRect(), lr = last.getBoundingClientRect(), br = p.bottom.getBoundingClientRect();
    /* need>0：末项被滚动容器下沿截掉的像素数，正是要补的滚动量 */
    var need = Math.round(lr.bottom - wr.bottom);
    var overlap = Math.round(Math.min(lr.bottom, br.bottom) - Math.max(lr.top, br.top));
    p.sb.dataset.zfNavOverlap = String(overlap);
    p.sb.dataset.zfNavNeed = String(need);
    p.sb.dataset.zfNavScroll = String(Math.round(p.w.scrollTop)) + '/' + String(Math.max(0, p.w.scrollHeight - p.w.clientHeight));
    var hit = 'none';
    try {
      var el = document.elementFromPoint(Math.round(lr.left + lr.width / 2), Math.round(lr.top + lr.height / 2));
      hit = !el ? 'none' : (last.contains(el) ? 'self' : el.tagName + (el.id ? '#' + el.id : ''));
    } catch (e) {}
    p.sb.dataset.zfNavHit = hit;
    return { p: p, last: last, need: need, rect: lr };
  }

  function zoNavCorrect() {
    var m = zoNavMeasure();
    if (!m) return null;
    /* 用户主动滚过就不再抢滚动条，只在布局变化（resize）时复位 */
    if (m.need <= 0 || zoNavUserScrolled) return m;
    var w = m.p.w;
    var max = Math.max(0, w.scrollHeight - w.clientHeight);
    var target = Math.min(max, Math.round(w.scrollTop) + m.need);
    if (target > Math.round(w.scrollTop)) { try { w.scrollTop = target; } catch (e) {} }
    return zoNavMeasure() || m;
  }

  function zoNavPlan() {
    if (zoNavFrame != null) return;
    var run = function () {
      zoNavFrame = null;
      try { zoNavCorrect(); } catch (e) { console.error(e); }
    };
    if (typeof requestAnimationFrame === 'function') {
      /* 双 rAF：第一帧等样式/字体落定，第二帧量到的才是最终布局 */
      zoNavFrame = requestAnimationFrame(function () { zoNavFrame = requestAnimationFrame(run); });
    } else { zoNavFrame = setTimeout(run, 32); }
  }

  function zoNavBind() {
    var p = zoNavParts();
    if (!p) return;
    if (!zoNavBound) {
      zoNavBound = true;
      ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach(function (ev) {
        p.w.addEventListener(ev, function () { zoNavUserScrolled = true; }, { passive: true });
      });
      window.addEventListener('resize', function () { zoNavUserScrolled = false; zoNavPlan(); });
    }
    if (typeof ResizeObserver === 'function' && !zoNavObs) {
      zoNavObs = new ResizeObserver(function () { zoNavPlan(); });
      zoNavObs.observe(p.bottom);
      zoNavObs.observe(p.w);
    }
    if (typeof MutationObserver === 'function' && !zoNavMut) {
      zoNavMut = new MutationObserver(function () { zoNavPlan(); });
      zoNavMut.observe(p.w, { childList: true, subtree: true, characterData: true });
    }
  }

  function zoNavWrap() {
    var sb = document.querySelector('#sidebar');
    if (!sb) return;
    var bottom = q('.sidebar-bottom', sb);
    var w = document.getElementById('zfNavScroll');
    if (!w) {
      w = document.createElement('div');
      w.id = 'zfNavScroll';
      var kids = [];
      for (var i = 0; i < sb.children.length; i++) {
        var el = sb.children[i];
        if (el === bottom) continue;
        if (el.classList && (el.classList.contains('nav-label') || el.classList.contains('nav-group'))) kids.push(el);
      }
      if (bottom) sb.insertBefore(w, bottom); else sb.appendChild(w);
      kids.forEach(function (k) { w.appendChild(k); });
    }
    zoNavBind();
    zoNavPlan();
  }

  function zoB13Style() {
    if (document.getElementById('zfB13Style')) return;
    var st = document.createElement('style');
    st.id = 'zfB13Style';
    st.textContent = [
      'body #sidebar{overflow:hidden}',
      'body #zfNavScroll{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:0}',
      'body #sidebar .sidebar-bottom{position:static;margin-top:6px;box-shadow:0 -8px 14px -12px rgba(20,32,27,.18)}',
      'body #sidebar .nav-group .nav-item{padding-top:5px;padding-bottom:5px;min-height:34px}',
      'body #sidebar .nav-label{margin:6px 0 2px}',
      '#searchPendingBtn.active{background:var(--green-soft,#e7f3ec);border-color:var(--green,#1f7a4d);color:var(--green-ink,#14563a)}',
      '.full-list-item[data-zf-flash="1"]{box-shadow:0 0 0 2px rgba(31,122,77,.45) inset;transition:box-shadow .4s}',
      '.full-list-item[data-zf-resolving="1"]{opacity:.6}'
    ].join('\n');
    document.head.appendChild(st);
  }

  /* ===== 批次十四：类型字典面板清理（用户拍板「删」） =====
     只删假实现：写死的字典表、假的「新增字典项」、死徽章；模型版本改读 fn_stats.schemaVersion。 */
  function zoDict() {
    var panel = q('[data-tab-panel-id="dictionary"]');
    if (!panel) return;
    var wrap = panel.querySelector('.data-table-wrap');
    if (wrap) wrap.remove();
    var add = panel.querySelector('button[data-toast]');
    if (add) add.remove();
    var note = panel.querySelector('.dictionary-note');
    if (note) note.innerHTML = '<span>区块类型由前端字典管理（类型字典页可增删），关联类型与对象类型由代码白名单固定（后端 fn_relation_create 校验），改关联/对象类型需要改脚本。下面只剩两项真实读数。</span>';
    var head = panel.querySelector('.section-title small');
    if (head) head.textContent = '只有真实读数，无假字典';
    var cards = panel.querySelectorAll('.access-card');
    var sv = (D.stats && D.stats.schemaVersion) || null;
    if (cards[0]) {
      var h = q('h3', cards[0]), p = q('p', cards[0]);
      if (h) h.textContent = '模型版本';
      if (p) p.textContent = sv
        ? 'schema_version · 线上 fn_stats 返回 v' + sv + '（每次加载实时读取，不写死）。'
        : 'schema_version · 本次未取到（fn_stats 无该字段），不显示猜测值。';
      cards[0].dataset.zfSchema = sv ? String(sv) : 'unknown';
    }
    if (cards[1]) {
      var p2 = q('p', cards[1]);
      if (p2) p2.textContent = '节点打开：每对象最近 200 条滚动淘汰；编辑、状态与关联事件不受条数上限。';
    }
    var tab = q('[data-tab-group="data"][data-tab-target="dictionary"] span');
    if (tab) tab.textContent = '类型与会话配置';
  }

  function zoB13Init() {
    try { zoB13Style(); } catch (e) { console.error(e); }
    try { zoNavWrap(); } catch (e) { console.error(e); }
    /* BUG-065：启动后多补几拍。导航徽标/底部块是数据到达后才定型的，
       只在 start() 量一次会把「尚未溢出」当结论（实测 1280×800 记 −158、真实需补 46px）。 */
    [0, 240, 700, 1400].forEach(function (d) { setTimeout(function () { try { zoNavPlan(); } catch (e) { console.error(e); } }, d); });
    DELEGATED.unshift(['[data-zf-rt]', function (el) { zoRichCmd(el.dataset.zfRt); }]);
    DELEGATED.unshift(['[data-zo-status-filter]', function (el) { zoModFilterSet('status', el.dataset.zoStatusFilter); }]);
    DELEGATED.unshift(['[data-zo-mastery-filter]', function (el) { zoModFilterSet('mastery', el.dataset.zoMasteryFilter); }]);
    DELEGATED.unshift(['#zfModFilterClear', function () { zoModFilter = null; renderModule(); }]);
    DELEGATED.unshift(['#searchPendingBtn', function () {
      zoPendingOnly = !zoPendingOnly;
      zoPaintChip();
      var inp = q('#mainSearchInput');
      renderSearch(inp ? inp.value : '');
    }]);
    DELEGATED.unshift(['[data-zo-create-link]', function (el) { zoCreateTarget(Number(el.dataset.zoCreateLink)); }]);
    DELEGATED.unshift(['[data-zo-activate-link]', function (el) { zoActivate(Number(el.dataset.zoActivateLink)); }]);
    DELEGATED.unshift(['[data-rollback]', function (el) { zoVersionView(el.dataset.rollback); }]);
    DELEGATED.unshift(['[data-save-snapshot]', function (el) { zoSaveSnapshot(el); }]);
    DELEGATED.unshift(['[data-resolve-pending]', function (el) { zoResolve(el); }]);
    DELEGATED.unshift(['[data-jump-node]', function (el) { zoJump(el); }]);
    try { b13Fix(); } catch (e) { console.error(e); }
  }
  /* ---- 批次十六：BUG-069 非敏感资料「查看资料」接通正文 ----
     原先只有敏感资料挂了 data-reveal-material（走 fn_material_reveal + 留痕），
     非敏感资料仅 act.textContent = '查看资料'，从未绑定任何 handler —— 死控件。
     这里改成就地展开：正文直接取 v_materials 已返回的 body（敏感行是 null + content_masked），
     纯读、零 RPC、零留痕；再点一次收起并还原按钮与徽标。 */
  function zoMatById(id) {
    var list = D.materials || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }

  function zoMatBodyBox(el, m) {
    var card = el.closest ? el.closest('.resource-card') : null;
    var copy = card ? q('.resource-copy', card) : null;
    if (!copy) return null;
    var box = q('.zf-material-body', copy);
    if (box) return box;
    box = document.createElement('div');
    box.className = 'zf-material-body';
    box.style.cssText = 'margin-top:8px;padding:8px 10px;background:var(--surface-2);border-radius:7px;font-size:11px;line-height:1.6';
    box.dataset.zfMaterialBodyId = m ? m.id : '';
    copy.appendChild(box);
    return box;
  }

  function zoMatToggle(el) {
    var id = el.dataset.zfMaterialOpen;
    var m = zoMatById(id);
    if (!m) { toast('这条资料已不在本地数据里，请刷新后重试'); return; }
    var box = zoMatBodyBox(el, m);
    if (!box) return;
    if (box.dataset.zfOpen === '1') {
      /* 收起：整块移除，按钮与徽标回到原始态 */
      box.remove();
      el.textContent = '查看资料';
      el.dataset.zfMaterialOpenState = 'closed';
      el.setAttribute('aria-expanded', 'false');
      el.focus();
      return;
    }
    box.innerHTML = '';
    var body = (m.body == null ? '' : String(m.body)) + '';
    if (body.trim()) {
      body.split(/\n+/).filter(function (t) { return t.trim(); }).forEach(function (t) {
        var p = document.createElement('p');
        p.style.margin = '0 0 4px';
        p.textContent = t;
        box.appendChild(p);
      });
    } else {
      /* 敏感资料 body 被视图遮蔽、或这条资料本身没有正文：如实说，不伪造内容 */
      var note = document.createElement('p');
      note.style.margin = '0';
      note.style.color = 'var(--muted,#7b8781)';
      note.textContent = m.is_sensitive ? '这条资料含敏感内容，需点「本次查看」走揭示流程。' : '这条资料目前没有正文内容。';
      box.appendChild(note);
    }
    box.dataset.zfOpen = '1';
    el.textContent = '收起正文';
    el.dataset.zfMaterialOpenState = 'open';
    el.setAttribute('aria-expanded', 'true');
  }

  function zoMatCloseAll() {
    /* 离开资料库就把展开过的正文块收掉：与「已揭示内容不留在 DOM 里」同一原则，
       也让切页回来保持原始折叠态；纯本地 DOM 操作，不触任何请求。 */
    qa('.zf-material-body').forEach(function (b) { if (b.parentNode) b.parentNode.removeChild(b); });
    qa('[data-zf-material-open]').forEach(function (el) {
      el.textContent = '查看资料';
      el.dataset.zfMaterialOpenState = 'closed';
      el.setAttribute('aria-expanded', 'false');
    });
  }

  function zoMatNavHook() {
    /* BUG-070：侧栏 [data-route] 点击走的是外壳自身的 navigate 闭包，不经过 U.navigate 包装，
       只挂在包装函数上会漏掉这条路径。清理因此下沉到真正的导航入口：
       pushState（外壳每次切页都会调用）、hashchange（用户直接改地址栏 hash）、popstate（前进/后退）。 */
    try {
      if (!history.__zfMatHooked) {
        var origPush = history.pushState;
        history.pushState = function () {
          var r = origPush.apply(history, arguments);
          try { zoMatCloseAll(); } catch (e) { console.error(e); }
          return r;
        };
        history.__zfMatHooked = true;
      }
    } catch (e) { console.error(e); }
    window.addEventListener('hashchange', function () { try { zoMatCloseAll(); } catch (e) { console.error(e); } });
    window.addEventListener('popstate', function () { try { zoMatCloseAll(); } catch (e) { console.error(e); } });
  }

  /* ---------- 批次十八：资料库类型筛选 chip（原先 4 个 chip 无任何处理器） ----------
     线上 v_materials 目前只返回 title/body/status/is_sensitive/created_at/content_masked，
     **没有类型列**（已实测），所以这里按 type / material_type / kind 顺序探测行上的类型标记：
     后端补上字段后这套筛选立刻生效，没有类型标记的行不会被硬塞进任何一类。 */
  var ZO_MAT_TYPE = '';
  var ZO_MAT_CHIPS = [
    { key: '', label: '全部资料', words: [] },
    { key: 'ai', label: 'AI 对话', words: ['ai', 'ai对话', 'ai 对话', '对话', 'chat'] },
    { key: 'doc', label: '行业文档', words: ['doc', 'document', '文档', '行业文档', '行业'] },
    { key: 'image', label: '图片附件', words: ['image', 'img', 'picture', 'photo', '图片', '附件', '图片附件'] },
    /* BUG-075：库侧真实取值是 note / other，原字典四键与它们零交集 */
    { key: 'note', label: '笔记记录', words: ['note', 'notes', '笔记', '记录', '沟通', '备忘'] },
    { key: 'other', label: '其他未分类', words: ['other', 'others', '其他', '其它', '未分类', '未归类'] }
  ];
  /* 这两个分类不写在 index.html 里，只有库里真的出现该类型行时才补出 chip */
  var ZO_MAT_EXTRA = ['note', 'other'];

  function zoMatRowType(m) {
    var v = (m && (m.type || m.material_type || m.kind)) || '';
    return String(v).trim().toLowerCase();
  }

  /* 行 → 分类键：命中词表的归对应分类，未识别的非空类型一律兜到 other，没有类型的不归任何一类 */
  function zoMatKnownKey(m) {
    var t = zoMatRowType(m);
    if (!t) return '';
    for (var i = 0; i < ZO_MAT_CHIPS.length; i++) {
      var d = ZO_MAT_CHIPS[i];
      if (!d.key) continue;
      for (var j = 0; j < d.words.length; j++) if (t.indexOf(d.words[j]) >= 0) return d.key;
    }
    return 'other';
  }

  function zoMatMatch(m, key) {
    if (!key) return true;
    var k = zoMatKnownKey(m);
    return k ? k === key : false;
  }

  /* 空态文案：库里有类型标记时说清真实分布，没有类型标记时才说「都还没有类型标记」 */
  function zoMatEmptyText() {
    var total = (D.materials || []).length;
    if (!total) return '资料库里还没有任何资料。';
    var typed = 0, parts = [];
    for (var i = 0; i < ZO_MAT_CHIPS.length; i++) {
      var d = ZO_MAT_CHIPS[i];
      if (!d.key) continue;
      var n = (D.materials || []).filter(function (m) { return zoMatMatch(m, d.key); }).length;
      if (n) { typed += n; parts.push(d.label + ' ' + n + ' 条'); }
    }
    if (!typed) return '资料库里共 ' + total + ' 条，目前都还没有「类型」标记，归不到这一栏；类型字段补齐后会自动按类型列出。';
    return '资料库里共 ' + total + ' 条，已有类型标记的是：' + parts.join('、') + '；这一类目前 0 条。';
  }

  /* 按真实分布补出 note / other chip（已有、或该类当前 0 条时都不补，避免空分类噪声） */
  function zoMatChipEnsure() {
    var host = q('#resourceView .filter-chips');
    if (!host || !host.dataset.zfMatBound) return;
    var present = {}, counts = {};
    qa('.chip', host).forEach(function (c) { present[c.dataset.zfMatType || ''] = true; });
    (D.materials || []).forEach(function (m) { var k = zoMatKnownKey(m); if (k) counts[k] = (counts[k] || 0) + 1; });
    ZO_MAT_EXTRA.forEach(function (k) {
      if (present[k] || !counts[k]) return;
      var label = '';
      for (var i = 0; i < ZO_MAT_CHIPS.length; i++) if (ZO_MAT_CHIPS[i].key === k) label = ZO_MAT_CHIPS[i].label;
      var chip = document.createElement('button');
      chip.className = 'chip';
      chip.dataset.zfMatType = k;
      chip.setAttribute('aria-pressed', 'false');
      chip.textContent = label + ' ' + counts[k];
      host.appendChild(chip);
    });
  }

  function zoMatChipPaint() {
    var host = q('#resourceView .filter-chips');
    if (!host) return;
    try { zoMatChipEnsure(); } catch (e) { console.error(e); }
    var total = (D.materials || []).length;
    qa('.chip', host).forEach(function (chip) {
      var key = chip.dataset.zfMatType || '';
      var label = null;
      for (var i = 0; i < ZO_MAT_CHIPS.length; i++) if (ZO_MAT_CHIPS[i].key === key) label = ZO_MAT_CHIPS[i].label;
      if (label == null) return;
      var n = key ? (D.materials || []).filter(function (m) { return zoMatMatch(m, key); }).length : total;
      chip.textContent = label + ' ' + n;
      chip.classList.toggle('active', key === ZO_MAT_TYPE);
      chip.setAttribute('aria-pressed', key === ZO_MAT_TYPE ? 'true' : 'false');
    });
  }

  function zoMatChipSet(key) {
    /* 与 #projectFilters / #pendingFilters 一致：组内互斥，只能有一个 active */
    ZO_MAT_TYPE = key || '';
    zoMatChipPaint();
    try { renderInbox(); } catch (e) { console.error(e); }
  }

  function zoB18Init() {
    var host = q('#resourceView .filter-chips');
    if (host && !host.dataset.zfMatBound) {
      qa('.chip', host).forEach(function (chip) {
        var txt = (chip.textContent || '').trim();
        var key = null;
        for (var i = 0; i < ZO_MAT_CHIPS.length; i++) if (ZO_MAT_CHIPS[i].label === txt) key = ZO_MAT_CHIPS[i].key;
        /* index.html 里这 4 个 chip 既无 data-* 也无处理器：类型标记由运行时注入 */
        if (key == null) return;
        chip.dataset.zfMatType = key;
        chip.setAttribute('aria-pressed', key === '' ? 'true' : 'false');
      });
      host.dataset.zfMatBound = '1';
    }
    DELEGATED.unshift(['#resourceView .filter-chips .chip', function (el) { zoMatChipSet(el.dataset.zfMatType || ''); }]);
  }

  function zoB19Init() {
    /* 书签直达：首页路径文本、模块页路径文本、两处「继续整理」共用一个语义 */
    DELEGATED.unshift(['[data-zf-bookmark-open]', function (el) { openNode(el.getAttribute('data-zf-bookmark-open')); }]);
    /* 收件箱：分组/平铺切换（默认按日分组） */
    DELEGATED.unshift(['#inboxView [data-zf-inbox-mode]', function (el) {
      zoInboxMode = el.getAttribute('data-zf-inbox-mode') === 'flat' ? 'flat' : 'group';
      renderInbox();
    }]);
    /* 收件箱：组头收起/展开。capture 先接管，避免与 index.html 只绑在旧组头上的监听重复触发 */
    DELEGATED.unshift(['#inboxView .date-head', function (el) {
      var g = el.closest('.date-group');
      if (g) g.classList.toggle('closed');
    }]);
  }

  /* ---------- 批次二十：编辑未保存拦截（BUG-076）+ 已删目标提示（BUG-078） ----------
     index.html 写死的编辑开关不能动，这里只在运行时补：编辑态与基线快照比对 → 切页/切节点先弹确认层。
     基线在每次 renderKnowledge() 末尾（数据态重渲染）重建，所以「保存成功」天然清脏，「丢弃」回数据态。 */
  var ZO_NODE_GONE = '该节点已删除，可在回收站找回';
  var ZO_EDIT_SNAP = null;
  var ZO_EDIT_DIRTY = false;
  var ZO_DIRTY_PENDING = null;

  function zoEditSnapKey(el, i) { return el.dataset.blockId || ('#' + i); }

  function zoEditTakeSnap() {
    var map = {};
    qa('#page-knowledge .block-content').forEach(function (el, i) {
      if (el.dataset.zfMasked === '1') return;
      map[zoEditSnapKey(el, i)] = zoRichDump(el);
    });
    ZO_EDIT_SNAP = map;
    ZO_EDIT_DIRTY = false;
    zoDirtyHide();
  }

  function zoEditIsDirty() {
    if (!ZO_EDIT_SNAP) { ZO_EDIT_DIRTY = false; return false; }
    var bad = false;
    qa('#page-knowledge .block-content').forEach(function (el, i) {
      if (bad || el.contentEditable !== 'true') return;
      if (el.dataset.zfMasked === '1') return;
      var base = ZO_EDIT_SNAP[zoEditSnapKey(el, i)];
      if (base == null) base = '';
      if (zoRichDump(el) !== base) bad = true;
    });
    ZO_EDIT_DIRTY = bad;
    return bad;
  }

  function zoDirtyStyle() {
    if (q('#zfDirtyGuardStyle')) return;
    var st = document.createElement('style');
    st.id = 'zfDirtyGuardStyle';
    st.textContent = '#zfDirtyGuard{position:fixed;left:0;top:0;right:0;bottom:0;z-index:9990;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:16px}' +
      '#zfDirtyGuard[hidden]{display:none}' +
      '#zfDirtyGuard .zf-dg-box{background:#fff;border-radius:12px;padding:20px 22px;max-width:420px;width:100%;box-shadow:0 12px 40px rgba(15,23,42,.28)}' +
      '#zfDirtyGuard .zf-dg-title{font-size:16px;font-weight:600;color:#0f172a;margin:0 0 8px}' +
      '#zfDirtyGuard .zf-dg-text{font-size:13px;line-height:1.7;color:#475569;margin:0 0 16px}' +
      '#zfDirtyGuard .zf-dg-row{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}' +
      '#zfDirtyGuard button{font:inherit;font-size:13px;border-radius:8px;padding:8px 14px;cursor:pointer;border:1px solid #cbd5e1;background:#fff;color:#0f172a}' +
      '#zfDirtyGuard button.zf-dg-drop{border-color:#b42318;color:#b42318}' +
      '#zfDirtyGuard button.zf-dg-drop:hover{background:#b42318;color:#fff}';
    (document.head || document.body).appendChild(st);
  }

  function zoDirtyShow(intent) {
    zoDirtyStyle();
    var mask = q('#zfDirtyGuard');
    if (!mask) {
      mask = document.createElement('div');
      mask.id = 'zfDirtyGuard';
      mask.hidden = true;
      var box = document.createElement('div'); box.className = 'zf-dg-box';
      var tt = document.createElement('p'); tt.className = 'zf-dg-title'; tt.textContent = '还有未保存的内容';
      var tx = document.createElement('p'); tx.className = 'zf-dg-text';
      tx.textContent = '区块里还有改了但没保存的内容。点「保存」会落库；现在离开会丢掉这些改动。';
      var row = document.createElement('div'); row.className = 'zf-dg-row';
      var stay = document.createElement('button'); stay.id = 'zfDgStay'; stay.textContent = '留下继续编辑';
      var drop = document.createElement('button'); drop.id = 'zfDgDrop'; drop.className = 'zf-dg-drop'; drop.textContent = '丢弃改动并离开';
      stay.addEventListener('click', function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        ZO_DIRTY_PENDING = null;
        zoDirtyHide();
      });
      drop.addEventListener('click', function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        var it = ZO_DIRTY_PENDING;
        ZO_DIRTY_PENDING = null;
        ZO_EDIT_SNAP = null;
        ZO_EDIT_DIRTY = false;
        zoEditExitMode();
        zoDirtyHide();
        zoDirtyRun(it);
      });
      row.appendChild(stay); row.appendChild(drop);
      box.appendChild(tt); box.appendChild(tx); box.appendChild(row);
      mask.appendChild(box);
      (document.body || document.documentElement).appendChild(mask);
    }
    ZO_DIRTY_PENDING = intent || null;
    mask.hidden = false;
  }

  function zoDirtyHide() {
    var mask = q('#zfDirtyGuard');
    if (mask) mask.hidden = true;
  }

  /* 丢弃后退出编辑态：否则再次进节点仍是「保存」态，输入框语义混乱 */
  function zoEditExitMode() {
    var btn = q('#editNodeBtn');
    if (btn && btn.classList.contains('editing')) {
      btn.classList.remove('editing');
      var span = q('span', btn); if (span) span.textContent = '编辑';
    }
    qa('#page-knowledge .editable').forEach(function (a) { a.contentEditable = 'false'; });
  }

  function zoDirtyRun(intent) {
    if (!intent) return;
    if (intent.type === 'route') { nav(intent.route); return; }
    if (intent.type === 'node') {
      var n = nodeById(intent.id);
      if (n) { current.moduleId = n.module_id; openNodeRaw(intent.id); }
      else { toast(ZO_NODE_GONE); }
    }
  }

  /* 侧栏 / 书签 / 待确认的「跳走」都走这里：capture 相位先于外壳的冒泡监听，拦下就不放行 */
  function zoDirtyGuardClick(e) {
    if (!e || !e.target || !e.target.closest) return;
    var t = e.target.closest('[data-route],[data-zf-bookmark-open],[data-jump-node]');
    if (!t) return;
    var mask = q('#zfDirtyGuard');
    if (mask && !mask.hidden) { e.preventDefault(); e.stopPropagation(); return; }
    if (!zoEditIsDirty()) return;
    var route = t.getAttribute('data-route');
    var bm = t.getAttribute('data-zf-bookmark-open');
    var jn = t.getAttribute('data-jump-node');
    if (route == null && bm == null && jn == null) return;
    e.preventDefault(); e.stopPropagation();
    if (route != null) zoDirtyShow({ type: 'route', route: route });
    else zoDirtyShow({ type: 'node', id: bm != null ? bm : jn });
  }

  /* ---------- 批次二十二：BUG-083 知识树折叠/展开 + 刷新恢复（纯运行时，不改 index.html） ----------
     状态按节点 id 存在 localStorage；没有记录时默认全展开（与现状一致），不写入任何业务表。 */
  var ZO_TREE_KEY = 'zf.tree.collapsed.v1';
  var ZO_TREE_COLLAPSED = null;
  var ZO_TREE_SEARCH = '';        /* BUG-115：当前树内搜索关键词（空串=未搜索）；只影响展示，不写折叠记忆 */

  function zoTreeLoad() {
    if (ZO_TREE_COLLAPSED) return ZO_TREE_COLLAPSED;
    var set = {};
    try {
      var raw = window.localStorage ? window.localStorage.getItem(ZO_TREE_KEY) : null;
      if (raw) {
        var arr = JSON.parse(raw);
        if (arr && arr.forEach) arr.forEach(function (id) { if (id) set[String(id)] = true; });
      }
    } catch (e) { console.error(e); }
    ZO_TREE_COLLAPSED = set;
    return set;
  }

  function zoTreeSave() {
    try {
      if (!window.localStorage) return;
      var ids = [];
      for (var k in ZO_TREE_COLLAPSED) if (ZO_TREE_COLLAPSED[k]) ids.push(k);
      window.localStorage.setItem(ZO_TREE_KEY, JSON.stringify(ids));
    } catch (e) { console.error(e); }
  }

  function zoTreeDecorate(li, btn, sub, id) {
    var col = !!zoTreeLoad()[String(id)];
    if (li) li.classList.toggle('zf-tree-collapsed', col);
    if (sub) sub.hidden = col;
    var tg = li ? q('.zf-tree-toggle', li) : null;
    /* aria-expanded 只挂在折叠开关上：节点按钮本身是「打开节点」，不是展开器 */
    if (tg) tg.setAttribute('aria-expanded', col ? 'false' : 'true');
    if (btn) btn.removeAttribute('aria-expanded');
  }

  function zoTreeToggleClick(e) {
    if (!e || !e.target || !e.target.closest) return;
    var tg = e.target.closest('[data-zf-tree-toggle]');
    if (!tg) return;
    /* 折叠开关在节点按钮之外，先接管再改状态，避免顺带打开节点 */
    e.preventDefault(); e.stopPropagation();
    var id = tg.getAttribute('data-zf-tree-toggle');
    var set = zoTreeLoad();
    if (set[String(id)]) delete set[String(id)]; else set[String(id)] = true;
    zoTreeSave();
    var li = tg.closest('li');
    var row = tg.parentNode;
    var btn = row ? q('.tree-node', row) : null;
    var sub = li ? qa('ul', li)[0] : null;
    zoTreeDecorate(li, btn, sub, id);
    /* 搜索激活时用户手动折叠的节点，不能把搜索强展开的那一层改坏：按当前关键词重套一次 */
    if (ZO_TREE_SEARCH) { try { zoTreeApplySearch(ZO_TREE_SEARCH); } catch (er) { console.error(er); } }
  }

  /* ---------- 批次二十五：BUG-115（M2-F11）树内搜索 ----------
     旧实现把不匹配的节点行直接 display:none —— 父节点不匹配时，匹配的子节点跟着一起消失，
     而且没有任何高亮，搜了等于漏。新口径：
       ① 命中节点高亮（zf-tree-search-hit）；
       ② 命中节点的祖先链强制展开、保持可见（zf-tree-search-ancestor，不改折叠记忆）；
       ③ 其余节点淡化（zf-tree-search-dim）或维持原折叠态，绝不隐藏；
       ④ 搜索期间折叠记忆让位（只改 DOM，不写 localStorage）；清空关键词后按记忆恢复。
     全部纯运行时注入，index.html 一字不动。 */
  function zoTreeSearchClear() {
    ZO_TREE_SEARCH = '';
    var list = q('#page-knowledge .tree-list');
    if (!list) return;
    qa('li', list).forEach(function (li) {
      li.classList.remove('zf-tree-search-hit', 'zf-tree-search-ancestor', 'zf-tree-search-dim');
      var btn = q('.tree-node', li);
      if (btn) {
        btn.classList.remove('zf-tree-search-hit', 'zf-tree-search-ancestor', 'zf-tree-search-dim');
        btn.style.display = '';
      }
      var sub = qa('ul', li)[0];
      zoTreeDecorate(li, btn, sub, btn && btn.dataset ? btn.dataset.nodeId : '');
    });
    zoTreeSearchHint(0, '');
  }

  function zoTreeApplySearch(kw) {
    ZO_TREE_SEARCH = String(kw || '');
    var list = q('#page-knowledge .tree-list');
    if (!list) return;
    if (!ZO_TREE_SEARCH) { zoTreeSearchClear(); return; }
    var btns = qa('.tree-node', list);
    qa('li', list).forEach(function (li) {
      li.classList.remove('zf-tree-search-hit', 'zf-tree-search-ancestor', 'zf-tree-search-dim');
    });
    var hits = [];
    btns.forEach(function (b) {
      b.classList.remove('zf-tree-search-hit', 'zf-tree-search-ancestor', 'zf-tree-search-dim');
      b.style.display = '';
      /* 只搜「编号 + 标题」这一个文本节点（span[1]），不把右侧子节点计数 .tree-count 当命中依据 */
      var lab = qa('span', b)[1];
      var hay = ((lab ? lab.textContent : b.textContent) || '').toLowerCase();
      var hit = hay.indexOf(ZO_TREE_SEARCH) >= 0;
      if (hit) {
        b.classList.add('zf-tree-search-hit');
        var li = b.closest('li');
        if (li) { li.classList.add('zf-tree-search-hit'); hits.push(li); }
      }
    });
    /* 祖先链强制展开：从命中节点一路向上，把每一层的子列表显示出来、去掉折叠类；
       只改 DOM，不动 ZO_TREE_COLLAPSED，退出搜索后 zoTreeDecorate 会按记忆恢复 */
    hits.forEach(function (li) {
      var cursor = li;
      while (cursor && cursor.parentElement) {
        var ul = cursor.parentElement;
        if (!ul || ul.tagName !== 'UL') break;
        if (ul.classList && ul.classList.contains('tree-list')) break;   /* 顶层列表，往上没有祖先 */
        var pli = ul.parentElement;
        if (!pli || pli.tagName !== 'LI') break;
        pli.classList.add('zf-tree-search-ancestor');
        ul.hidden = false;
        pli.classList.remove('zf-tree-collapsed');
        var tg = q('.zf-tree-toggle', pli);
        if (tg) tg.setAttribute('aria-expanded', 'true');
        var pbtn = q('.tree-node', pli);
        if (pbtn) pbtn.classList.add('zf-tree-search-ancestor');
        cursor = pli;
      }
    });
    /* 其余节点淡化（在按钮上，不在 li 上 —— li 的透明度会连命中子节点一起压暗） */
    btns.forEach(function (b) {
      if (!b.classList.contains('zf-tree-search-hit') && !b.classList.contains('zf-tree-search-ancestor')) {
        b.classList.add('zf-tree-search-dim');
      }
    });
    zoTreeSearchHint(hits.length, ZO_TREE_SEARCH);
  }

  /* 搜索反馈行：命中数 / 无命中都如实写出来，避免「整棵树都淡了却不知道有没有命中」 */
  function zoTreeSearchHint(n, kw) {
    var panel = q('#page-knowledge .tree-panel');
    if (!panel) return;
    var h = q('#zfTreeSearchHint', panel);
    if (!h) {
      h = document.createElement('div');
      h.id = 'zfTreeSearchHint';
      h.className = 'muted';
      h.style.cssText = 'font-size:11px;line-height:1.5;padding:6px 2px;';
      var anchor = q('.tree-add', panel);
      if (anchor && anchor.parentNode === panel) panel.insertBefore(h, anchor);
      else panel.appendChild(h);
    }
    if (!kw) { h.style.display = 'none'; h.textContent = ''; return; }
    h.style.display = '';
    h.textContent = n > 0 ? ('匹配 ' + n + ' 个节点，其余节点已淡化') : ('没有匹配「' + kw + '」的节点');
  }

  /* BUG-116（M8-F11）：收件箱计数为 0 时不再显示「0」——导航徽标与大计数区整体隐藏，>0 才恢复显示 */
  function zoInboxCountPaint(n) {
    var zero = !(n > 0);
    var big = q('#inboxBigCount');
    if (big) {
      var stat = big.parentNode;
      if (stat && stat.classList && stat.classList.contains('inbox-side-stat')) {
        stat.style.display = zero ? 'none' : '';
      }
    }
    var nav = q('#inboxNavCount');
    if (nav) nav.style.display = zero ? 'none' : '';
  }

  function zoB25Init() {
    try {
      if (!q('#zfTreeSearchStyle')) {
        var st = document.createElement('style');
        st.id = 'zfTreeSearchStyle';
        st.textContent = '.tree-node.zf-tree-search-hit{background:var(--surface-2);box-shadow:inset 0 0 0 2px var(--green);border-radius:6px}' +
          '.tree-node.zf-tree-search-hit .tree-count{color:var(--green)}' +
          '.tree-node.zf-tree-search-ancestor{opacity:1}' +
          '.tree-node.zf-tree-search-dim{opacity:.4}' +
          '.tree-node.zf-tree-search-dim .status-dot{opacity:.5}';
        (document.head || document.body).appendChild(st);
      }
    } catch (e) { console.error(e); }
    /* 内联演示路径（updateInboxCount）走同一口径：0 不再露出「0」 */
    try {
      if (typeof window.updateInboxCount === 'function' && !window.__zfInboxCountWrapped) {
        var zoOrigCount = window.updateInboxCount;
        window.updateInboxCount = function () {
          zoOrigCount.apply(this, arguments);
          var b = q('#inboxBigCount');
          var v = b ? String(b.textContent || '').replace(/[^0-9]/g, '') : '';
          zoInboxCountPaint(v === '' ? 0 : Number(v));
        };
        window.__zfInboxCountWrapped = true;
      }
    } catch (e) { console.error(e); }
    /* 启动时空态；之后每次 renderTree 都以搜索框实际内容为准（框空即无高亮，不留残留态） */
    ZO_TREE_SEARCH = '';
  }

  function zoB22Init() {
    try {
      if (!q('#zfTreeStyle')) {
        var st = document.createElement('style');
        st.id = 'zfTreeStyle';
        st.textContent = '.zf-tree-row{display:flex;align-items:stretch;gap:2px}' +
          '.zf-tree-row > .tree-node{flex:1;min-width:0;width:auto}' +
          '.zf-tree-toggle{flex:0 0 14px;width:14px;height:14px;margin-top:7px;padding:0;border:0;border-radius:4px;background:transparent;color:var(--muted);cursor:pointer;display:flex;align-items:center;justify-content:center}' +
          '.zf-tree-toggle:hover{color:var(--green);background:var(--surface-2)}' +
          '.zf-tree-toggle svg{width:12px;height:12px;transition:transform .15s}' +
          '.tree-list li.zf-tree-collapsed > .zf-tree-toggle svg{transform:rotate(-90deg)}' +
          '.tree-list ul[hidden]{display:none}';
        (document.head || document.body).appendChild(st);
      }
    } catch (e) { console.error(e); }
    document.addEventListener('click', zoTreeToggleClick, true);
  }

  /* ---------- 批次二十三：BUG-077 后半 —— 区块动作位按 M3-F25 条文落地（纯运行时，index.html 不动） ----------
     条文（功能需求文档 EWModEux8oGkmkx3Y3qclm5VnN9 · M3-F25）：移入出现动作条 + 标题右端常驻小动作区；
     <768px / 触屏由常驻区承担动作，移入只在宽屏作增强；验收②只出现已启用动作，未启用不显示也不置灰。
     本地 schema 没有区块标签表 / 区块属性表（M3-F22 / M3-F26 未建模），所以只启用「复制引用」一个动作，
     「加标签 / 加区块属性」未启用 → 不渲染，冻结页面里那两个只弹 toast 的假按钮同步移除，缺口如实上报。 */
  function zoBlockRefText(sec) {
    var n = nodeById(current.nodeId);
    var nodeTitle = (n && n.title) || ((q('#nodeTitle') || {}).textContent || '').trim();
    var h2 = q('.block-head h2', sec);
    var blockTitle = h2 ? (h2.textContent || '').replace(/\s+/g, ' ').trim() : '';
    var host = q('.block-content', sec) || q('.compare-wrap', sec);
    var bid = host && host.dataset ? (host.dataset.blockId || '') : '';
    /* 批次五十七（DEV-07）：带块 id 时产出可点击 markdown 链接，mod-it15 渲染成跳转组件；
       无 id（未知来源区块）保持原纯文本，避免假链接。 */
    if (bid) return '[知返块引用 · ' + nodeTitle + ' · ' + blockTitle + '](zf-block://' + bid + ')';
    return '知返块引用：' + nodeTitle + ' · ' + blockTitle;
  }

  /* ---------- BUG-086：标准导入模板导出（与 parser.js 字段白名单往返一致） ---------- */
  var ZO_EXPORT_FIELD = {
    '原大纲': '原大纲', '我的理解': '我的理解', '易混淆': '易混淆 / 对比', '例子与案例': '例子与案例',
    '回答结论': '我的回答/结论', '待确认': '待确认', '位置说明': '位置说明', '来源': '来源'
  };
  function zoExportField(t) {
    if (ZO_EXPORT_FIELD[t]) return ZO_EXPORT_FIELD[t];
    if (/易混淆/.test(t || '')) return '易混淆 / 对比';
    if (!t) return '自定义扩展';
    return t; /* 自定义类型原样写成字段名，回灌时进「自定义」桶，名字不丢 */
  }
  function zoExportSource(b) {
    if (b && b.source_type != null) {
      return String(b.source_type || '') + '｜' + String(b.source_ref || '') + '｜' + String(b.source_time || '') + '｜' + String(b.source_credibility || '待核实');
    }
    var c = String((b && b.content) || '');
    var m = c.match(/来源类型：([^；]*)[；;]出处：([^；]*)[；;]记录时间：([^；]*)[；;]可信度：([^；\n]*)/);
    if (m) return m[1].trim() + '｜' + m[2].trim() + '｜' + m[3].trim() + '｜' + (m[4].trim() || '待核实');
    var p = c.split('｜');
    if (p.length >= 4) return p.slice(0, 4).map(function (x) { return x.trim(); }).join('｜');
    return '｜'.repeat(3);
  }
  function zoExportSafeLine(line) {
    /* 续行不得以 # 或 [ 开头，否则解析器会当成新标题 / 新字段 */
    return /^\s*[#\[]/.test(line) ? '· ' + line.replace(/\s+$/, '') : line;
  }
  function zoExportTemplate(scope) {
    var all = (D.active || []).slice();
    var sel = (!scope || scope === 'all' || scope === 'ALL') ? all : all.filter(function (n) { return n.module_id === scope; });
    if (!sel.length) return '';
    var byMod = {}, order = [];
    sel.forEach(function (n) {
      if (!byMod[n.module_id]) { byMod[n.module_id] = []; order.push(n.module_id); }
      byMod[n.module_id].push(n);
    });
    var relOf = {};
    (D.relations || []).forEach(function (r) { (relOf[r.from_node] = relOf[r.from_node] || []).push(r); });
    var out = [];
    var sensSkip = 0;   /* QA #452：模板格式导出同样不得带出敏感区块的标题与正文 */
    order.forEach(function (mid) {
      var mod = (D.modules || []).filter(function (m) { return m.module_id === mid; })[0] || { name: String(mid).slice(0, 8) };
      out.push('# ' + (mod.name || '未命名模块'));
      out.push('');
      byMod[mid].forEach(function (n) {
        var depth = 2, p = n.parent_id ? nodeById(n.parent_id) : null;
        while (p && depth < 5) { depth++; p = p.parent_id ? nodeById(p.parent_id) : null; }
        out.push(new Array(depth + 1).join('#') + ' ' + (n.number ? n.number + ' ' : '') + (n.title || '（无标题）'));
        if (n.status) out.push('[状态] ' + n.status);
        if (n.number) out.push('[编号] ' + n.number);
        if ((n.tags || []).length) out.push('[标签] ' + n.tags.join('、'));
        (D.blocks[n.id] || []).forEach(function (b) {
          if (b.is_sensitive && window.ZF_QA452 && window.ZF_QA452.sensExcluded()) { sensSkip++; return; }
          var t = normBlockType ? normBlockType(b.type) : b.type;
          var name = zoExportField(b.type === '来源' ? '来源' : t);
          if (name === '来源') { out.push('[来源] ' + zoExportSource(b)); return; }
          var body = String(b.content || '').split('\n');
          out.push('[' + name + '] ' + (body[0] || ''));
          body.slice(1).forEach(function (ln) { if (ln) out.push(zoExportSafeLine(ln)); });
        });
        (relOf[n.id] || []).forEach(function (r) {
          var to = nodeById(r.to_node) || {};
          out.push('[关联] ' + (r.type || '上游依赖') + '｜' + ((to.number ? to.number + ' ' : '') + (to.title || r.to_title || '')) + (r.note ? '｜' + r.note : ''));
        });
        out.push('');
      });
    });
    if (window.ZF_QA452 && window.ZF_QA452.setSkipped) window.ZF_QA452.setSkipped(sensSkip);
    return out.join('\n');
  }
  /* ---------- QA #428：阅读版导出必须把「敏感区块」的标题同步屏蔽 ----------
     阅读版由服务端 fn_export 组装：已标记敏感的区块只剩占位行「[标题] （敏感段落正文已由服务端屏蔽）」，
     正文挡住了、标题却原样出包——标题本身含敏感词时等于把敏感信息带出包。
     这里在导出组装侧（下载之前）把该占位行的标题段一并替换为「（敏感标题已屏蔽）」：
     · 只处理带服务端敏感后缀的整行，非敏感区块的行一个字符都不动；
     · 仅在「区块被标记敏感」时标题+正文一起屏蔽；仅正文命中词而无标记的区块不受影响；
     · 阅读视图走 v_blocks 渲染、不经过这里，界面仍显示原标题（导出才屏蔽）。 */
  var ZO_EXPORT_BODY_MASK = '（敏感段落正文已由服务端屏蔽）';
  var ZO_EXPORT_TITLE_MASK = '（敏感标题已屏蔽）';
  function zoExportReaderMaskTitles(md) {
    /* 用已加载的区块清单认回类型：标题被屏蔽后仍能看出这是个什么区块 */
    var typeOfLabel = {};
    Object.keys(D.blocks || {}).forEach(function (k) {
      (D.blocks[k] || []).forEach(function (b) {
        if (!b || !b.is_sensitive) return;
        var t = String(b.title == null ? '' : b.title).trim();
        if (t) typeOfLabel[t] = String(b.type || '');
      });
    });
    var masked = 0;
    var out = String(md == null ? '' : md).split('\n').map(function (line) {
      var m = line.match(/^\[(.+)\]\s*（敏感段落正文已由服务端屏蔽）\s*$/);
      if (!m) return line;
      masked++;
      var type = typeOfLabel[m[1].trim()];
      return '[' + (type ? type + ' · ' : '') + ZO_EXPORT_TITLE_MASK + '] ' + ZO_EXPORT_BODY_MASK;
    });
    return { content: out.join('\n'), maskedTitles: masked };
  }
  /* BUG-167（QA-38）：导出面板「预览」按钮此前是 data-toast 静态桩（点了只有假提示）。
     接真实预览：按当前导出模式取真实内容（阅读版走 fn_export 只读调用，与下载同管道同脱敏；
     模板/速查包本地组装，原本就只读不落库），弹层展示前 60 行 + 统计口径。 */
  var ZO_EXPORT_PREVIEW_LINES = 60;
  function zoExportPreviewEnsure() {
    var bd = q('#zfExportPreviewModal');
    if (bd) return bd;
    bd = document.createElement('div');
    bd.className = 'modal-backdrop';
    bd.id = 'zfExportPreviewModal';
    bd.hidden = true;
    bd.innerHTML = '<div class="modal" role="dialog" aria-modal="true" style="max-width:760px;width:92vw">'
      + '<div class="modal-head"><h2>导出预览</h2><button class="icon-btn small" id="zfExportPreviewClose" type="button"><svg><use href="#i-x"/></svg></button></div>'
      + '<div class="modal-body">'
      + '<p class="form-hint" id="zfExportPreviewMeta" style="margin:0 0 8px"></p>'
      + '<pre id="zfExportPreviewBody" style="max-height:52vh;overflow:auto;white-space:pre-wrap;word-break:break-word;font-size:12px;line-height:1.6;margin:0;padding:10px;border:1px solid var(--line);border-radius:8px"></pre>'
      + '</div></div>';
    document.body.appendChild(bd);
    q('#zfExportPreviewClose', bd).addEventListener('click', function () { bd.hidden = true; });
    bd.addEventListener('click', function (e) { if (e.target === bd) bd.hidden = true; });
    return bd;
  }
  function zoExportPreviewShow(meta, content) {
    var bd = zoExportPreviewEnsure();
    var lines = String(content || '').split('\n');
    var cut = lines.slice(0, ZO_EXPORT_PREVIEW_LINES).join('\n');
    q('#zfExportPreviewMeta', bd).textContent = meta + ' · 预览前 ' + Math.min(lines.length, ZO_EXPORT_PREVIEW_LINES) + ' 行'
      + (lines.length > ZO_EXPORT_PREVIEW_LINES ? '（全文共 ' + lines.length + ' 行，其余随完整导出下载）' : '（全文共 ' + lines.length + ' 行）');
    q('#zfExportPreviewBody', bd).textContent = cut;
    bd.hidden = false;
  }
  function zoExportPreviewClick() {
    var scope = val('#exportScope');
    if (ZO_EXPORT_MODE === 'reader') {
      /* 与「导出阅读版」同一 RPC、同一脱敏管道：预览到什么，下载就是什么 */
      API.exportMarkdown({ moduleId: scope }).then(function (r) {
        var md = (r && (r.markdown || r.content)) || '';
        if (!md) { toast('导出为空，没有可预览的内容'); return; }
        var res = zoExportReaderMaskTitles(md);
        zoExportPreviewShow(
          '阅读版导出（' + ((r && r.filename) || '知返-阅读版导出.md') + '）'
          + ' · 敏感区块屏蔽 ' + Number((r && r.maskedBlocks) || 0) + ' 条'
          + (res.maskedTitles ? '（含标题屏蔽 ' + res.maskedTitles + ' 条）' : '')
          + ' · 只读预览，未落库',
          res.content);
      }).catch(fail);
      return;
    }
    if (ZO_EXPORT_MODE === 'flash') {
      var parts2 = zoFlashcardsBuild();
      if (!parts2 || !parts2.length) { toast('没有可纳入速查包的区块'); return; }
      var md2 = parts2.map(function (p) { return p.content; }).join('\n\n---\n\n');
      zoExportPreviewShow('主题速查包 · 本地组装（只读预览，不落库）', md2);
      return;
    }
    var md3 = zoExportTemplate(scope);
    if (!md3) { toast('导出为空，没有可预览的内容'); return; }
    zoExportPreviewShow('模板格式导出 · 本地组装（可回灌，只读预览不落库）', md3);
  }
  /* 冻结页「预览」按钮是 data-toast 静态桩：运行时认领（去桩、补 id），点击走真实预览（捕获相位先截） */
  function zoExportPreviewBtnEnsure() {
    var panel = q('[data-tab-panel-id="export"]'); if (!panel) return null;
    var btn = qa('button[data-toast]', panel).filter(function (b) {
      return b.textContent.replace(/\s/g, '').indexOf('预览') === 0;
    })[0];
    if (!btn) return null;
    btn.removeAttribute('data-toast');
    if (!btn.id) btn.id = 'zfExportPreviewBtn';
    if (btn.getAttribute('data-zf-preview-wired')) return btn;
    btn.setAttribute('data-zf-preview-wired', '1');
    btn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      zoExportPreviewClick();
    }, true);
    return btn;
  }
  function zoExportReaderClick() {
    API.exportMarkdown({ moduleId: val('#exportScope') }).then(function (r) {
      var md = (r && (r.markdown || r.content)) || '';
      if (!md) { toast('导出为空'); return; }
      var res = zoExportReaderMaskTitles(md);
      download('知返-阅读版导出.md', res.content, 'text/markdown;charset=utf-8');
      toast('阅读版 Markdown 已导出（仅阅读，不可回灌）' + (res.maskedTitles ? '；敏感标题已屏蔽 ' + res.maskedTitles + ' 条' : ''));
    }).catch(fail);
  }
  var ZO_EXPORT_MODE = 'template';
  var ZO_EXPORT_LABEL = { reader: '导出阅读版', template: '导出 Markdown', flash: '导出速查包' };
  function zoExportModeSet(mode) {
    ZO_EXPORT_MODE = mode;
    var main = q('#exportMarkdownBtn');
    if (main) {
      var span = q('span', main);
      if (span) span.textContent = ZO_EXPORT_LABEL[mode]; else main.textContent = ZO_EXPORT_LABEL[mode];
    }
    var hint = q('#exportHint');
    if (hint) hint.setAttribute('data-zf-export-mode', mode);
  }
  /* 主题速查包：本地按「理解 / 结论 / 案例 / 升级版回答」区块生成，只读、不写库；敏感区块按导出纪律剔除并注明条数。
     BUG-167（QA-38）：组装与下载拆开——预览与下载共用同一组装（zoFlashcardsBuild），口径一致。
     M9-F20（QA批次92）：读取导出面板的 scope/sort/switch 控件；
       - 范围：按 #exportScope 过滤模块
       - 排序：按节点编号 / 按标签与主题 / 按最近更新
       - 内容：含关联项目、升级版回答、区块取首段（到空行为止）
       - 分文件：按主题（模块）分文件，打包为 ZIP */
  function _zoFlashExportSortSel() {
    var labels = qa('[data-tab-panel-id="export"] .field-grid .field span');
    for (var i = 0; i < labels.length; i++) {
      if (labels[i].textContent.trim() === '排序方式') {
        return labels[i].parentNode.querySelector('select');
      }
    }
    return null;
  }
  function _zoFlashExportSwitchOn(labelText) {
    var rows = qa('[data-tab-panel-id="export"] .switch-row');
    for (var i = 0; i < rows.length; i++) {
      var sp = rows[i].querySelector('span');
      if (sp && sp.textContent.trim() === labelText) {
        var cb = rows[i].querySelector('input[type="checkbox"]');
        return cb ? cb.checked : true;
      }
    }
    return true;
  }
  function zoFlashcardsBuild() {
    var scope = val('#exportScope');
    var sortSel = _zoFlashExportSortSel();
    var sortMode = sortSel ? sortSel.value : '按节点编号';
    var incProjects = _zoFlashExportSwitchOn('包含关联项目与面试');
    var incSource = _zoFlashExportSwitchOn('包含来源与可信度标记');
    var exclSensitive = _zoFlashExportSwitchOn('排除敏感内容');

    var modsAll = (D.modulesActive && D.modulesActive.length) ? D.modulesActive : (D.modules || []);
    var mods = scope ? modsAll.filter(function (m) { return m.module_id === scope; }) : modsAll;
    if (!mods.length && modsAll.length) mods = modsAll; /* scope filter empty fallback */

    /* Sort nodes */
    function sortNodes(nodes) {
      if (sortMode === '按标签与主题') {
        return nodes.slice().sort(function (a, b) {
          var ta = (a.tags || []).join(',') || '\uffff', tb = (b.tags || []).join(',') || '\uffff';
          if (ta !== tb) return ta < tb ? -1 : 1;
          var na = (a.number || '') + (a.title || ''), nb = (b.number || '') + (b.title || '');
          return na < nb ? -1 : na > nb ? 1 : 0;
        });
      }
      if (sortMode === '按最近更新') {
        return nodes.slice().sort(function (a, b) {
          return (Date.parse(b.updated_at || b.created_at || '') || 0) - (Date.parse(a.updated_at || a.created_at || '') || 0);
        });
      }
      /* default: 按节点编号 */
      return nodes.slice().sort(function (a, b) {
        var na = a.number || '', nb = b.number || '';
        if (na !== nb) return na < nb ? -1 : 1;
        return (a.sort_index || 0) - (b.sort_index || 0);
      });
    }

    /* 取首段：到第一个空行（连续两个换行）或 5 行以内 */
    function firstPara(text) {
      var s = String(text || '');
      var parts = s.split(/\n\s*\n/);
      var p = parts[0].trim();
      if (p) return p;
      /* 没有空行分隔：取前 3 行 */
      return s.split('\n').slice(0, 3).join('\n').trim();
    }

    /* 收集每模块产出 */
    var parts = [];
    mods.forEach(function (m) {
      var nodesAll = (D.active || []).filter(function (n) { return n.module_id === m.module_id; });
      if (!nodesAll.length) return;
      var nodes = sortNodes(nodesAll);
      var lines = [];
      var seen = 0, masked = 0;

      nodes.forEach(function (n) {
        var blocks = (D.blocks[n.id] || []);
        var types = ['我的理解', '回答结论', '例子与案例', '升级版回答'];
        var pick = blocks.filter(function (b) { return types.indexOf(b.type) >= 0; });

        lines.push('## ' + (n.number ? n.number + ' ' : '') + (n.title || '（无标题）'));
        if (n.status) lines.push('- 整理状态：' + n.status);
        if (n.tags && n.tags.length) lines.push('- 标签：' + n.tags.join('、'));

        if (!pick.length) { lines.push('- （暂无理解/结论/案例/升级版回答区块）'); }

        pick.forEach(function (b) {
          if (b.is_sensitive && exclSensitive) { masked++; lines.push('- [' + b.type + '] （敏感内容已按导出纪律过滤）'); return; }
          seen++;
          lines.push('- [' + b.type + '] ' + firstPara(b.content));
          if (incSource && b.source_type != null) {
            var src = [b.source_type, b.source_ref, b.source_time, b.source_credibility || '待核实'].filter(Boolean).join('｜');
            if (src) lines.push('  来源：' + src);
          }
        });

        /* 关联项目 */
        if (incProjects) {
          var rels = (D.relations || []).filter(function (r) {
            return (r.from_node === n.id || r.to_node === n.id) && r.type && r.type.indexOf('项目') >= 0;
          });
          /* Also check project links via v_projects / relations to projects */
          var projRels = (D.relations || []).filter(function (r) {
            return (r.from_node === n.id || r.to_node === n.id);
          }).filter(function (r) {
            var toN = nodeById(r.from_node === n.id ? r.to_node : r.from_node);
            return toN && toN.title && /项目/.test(toN.title || '');
          });
          var projAll = rels.concat(projRels.filter(function (pr) { return rels.indexOf(pr) < 0; }));
          projAll.forEach(function (r) {
            var otherId = r.from_node === n.id ? r.to_node : r.from_node;
            var other = nodeById(otherId) || {};
            lines.push('- 关联项目：' + (other.title || otherId || r.to_title || '') + (r.note ? '（' + r.note + '）' : ''));
          });
        }

        lines.push('');
      });

      if (seen + masked === 0) return;
      var head = '# ' + (m.name || '未命名模块') + '\n\n> 本地生成 · 主题速查包 · 只读不可回灌\n';
      var body = head + lines.join('\n');
      parts.push({ filename: (m.name || '未命名模块') + '.md', content: body, module: m.name, seen: seen, masked: masked });
    });

    if (!parts.length) return null;
    return parts;
  }
  function zoExportFlashcards() {
    var parts = zoFlashcardsBuild();
    if (!parts || !parts.length) { toast('没有可纳入速查包的区块'); return; }
    if (parts.length === 1) {
      download('知返-' + parts[0].filename, parts[0].content, 'text/markdown;charset=utf-8');
    } else {
      /* 多主题 → ZIP */
      if (typeof JSZip === 'undefined') {
        /* 降级：全部拼成一份 */
        var all = parts.map(function (p) { return p.content; }).join('\n\n---\n\n');
        download('知返-主题速查包.md', all, 'text/markdown;charset=utf-8');
        toast('主题速查包已导出（JSZip 未就绪，合并为单文件）');
        return;
      }
      var zip = new JSZip();
      parts.forEach(function (p) { zip.file(p.filename, p.content); });
      zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } }).then(function (blob) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url; a.download = '知返-主题速查包.zip'; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        toast('主题速查包已导出（' + parts.length + ' 个主题 · ZIP）');
      }).catch(function () {
        var all2 = parts.map(function (p) { return p.content; }).join('\n\n---\n\n');
        download('知返-主题速查包.md', all2, 'text/markdown;charset=utf-8');
        toast('主题速查包已导出（ZIP 生成失败，合并为单文件）');
      });
      return;
    }
    toast('主题速查包已导出（仅阅读）');
  }
  function zoExportButtonsEnsure() {
    var main = q('#exportMarkdownBtn');
    if (main && !q('#zfExportReader') && main.parentNode) {
      var b = document.createElement('button');
      b.type = 'button'; b.id = 'zfExportReader'; b.className = main.className || 'btn';
      b.style.cssText = 'margin-left:8px';
      b.textContent = '导出阅读版（不可回灌）';
      main.parentNode.insertBefore(b, main.nextSibling);
    }
    /* BUG-086：三张 .export-option 卡在冻结页里只切 active 样式、没有任何行为 —— 这里接上真实分派：
       卡选模式 → 主按钮文案同步 → 点主按钮按当前模式导出（默认仍为模板格式，保持既有能力） */
    var grid = q('#page-data .export-grid');
    if (!grid || grid.getAttribute('data-zf-export-wired') === '1') return;
    var cards = qa('.export-option', grid);
    if (cards.length !== 3) return;
    grid.setAttribute('data-zf-export-wired', '1');
    var modes = ['reader', 'template', 'flash'];
    cards.forEach(function (card, i) {
      card.type = 'button';
      card.setAttribute('data-zf-export-card', modes[i]);
      card.addEventListener('click', function () {
        cards.forEach(function (x) { x.classList.toggle('active', x === card); });
        zoExportModeSet(modes[i]);
        toast('导出方式已切换为「' + (i === 0 ? '阅读版' : i === 1 ? '模板格式' : '主题速查包') + '」，点右侧主按钮导出');
      });
    });
    /* 批次三十三：初始态自洽 —— 冻结页初始高亮在「阅读版」，而默认导出模式是模板（主按钮「导出 Markdown」）。
       统一落到模板卡：高亮 = 模板格式、ZO_EXPORT_MODE = template、按钮文案同步，避免「以为导阅读版、实际导可回灌模板」。 */
    cards.forEach(function (x, i) { x.classList.toggle('active', modes[i] === 'template'); });
    zoExportModeSet('template');
  }

  /* BUG-077：运行时动作表 —— 每一项自带 key / 标签 / 绑定属性，新增动作只在这里加一行 */
  var ZO_ACTION_TABLE = [
    { key: 'copy_ref', label: '复制引用', icon: 'i-copy', cls: '', attrs: [] },
    { key: 'move_up', label: '上移', text: '↑', cls: 'zf-block-move-btn', attrs: [['data-zf-block-move', 'up']] },
    { key: 'move_down', label: '下移', text: '↓', cls: 'zf-block-move-btn', attrs: [['data-zf-block-move', 'down']] },
    { key: 'delete', label: '删除', text: '×', cls: 'zf-block-del-btn', attrs: [] }
  ];
  function zoActionsBuild(area) {
    var sig = ZO_ACTION_TABLE.map(function (a) { return a.key; }).join(',');
    if (area.getAttribute('data-zf-action-sig') === sig && qa('[data-zf-action]', area).length === ZO_ACTION_TABLE.length) return;
    area.innerHTML = '';
    ZO_ACTION_TABLE.forEach(function (a) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'zf-block-always-btn' + (a.cls ? ' ' + a.cls : '');
      b.setAttribute('data-zf-action', a.key);
      b.setAttribute('aria-label', '区块' + a.label);
      b.title = '区块' + a.label;
      (a.attrs || []).forEach(function (kv) { b.setAttribute(kv[0], kv[1]); });
      b.innerHTML = (a.icon ? '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#' + a.icon + '"/></svg>'
        : '<span aria-hidden="true">' + a.text + '</span>') + '<span>' + a.label + '</span>';
      area.appendChild(b);
    });
    area.setAttribute('data-zf-action-sig', sig);
  }

  function zoBlockAlwaysEnsure() {
    qa('#page-knowledge .knowledge-block').forEach(function (sec) {
      var head = q('.block-head', sec);
      var h2 = head ? q('.block-head h2', sec) : null;
      if (!head || !h2) return;
      /* 验收②：未启用动作不显示 —— 冻结页面里「添加区块标签 / 添加区块属性」只是假 toast，移除而不是置灰 */
      qa('[data-toast="添加区块标签"],[data-toast="添加区块属性"]', sec).forEach(function (x) {
        if (x.parentNode) x.parentNode.removeChild(x);
      });
      var area = q('.zf-block-always', head);
      if (!area) {
        area = document.createElement('div');
        area.className = 'zf-block-always';
        area.setAttribute('aria-label', '区块常驻动作区');
        /* 标题右端：紧贴 h2 之后；h2 是 flex:1，视觉落点就是标题文本的右端 */
        head.insertBefore(area, h2.nextSibling);
      }
      /* BUG-077（M3-F25）：动作区由运行时「动作表」重建——加一行动作只改表、不改 index.html；
         未启用动作（加标签 / 加区块属性）本就在表外，不渲染也不置灰 */
      zoActionsBuild(area);
      var host = q('.block-content', sec) || q('.compare-wrap', sec);
      var bid = host && host.dataset ? (host.dataset.blockId || '') : '';
      /* BUG-110：区块详情显示来源页码（blocks.source_page，SQL #15 后由 v_blocks 暴露） */
      try { zoBlockPagePaint(sec, h2, bid); } catch (e) { console.error(e); }
      /* 没有区块标识（空态区块）就没有可操作的引用 / 排序 / 删除 —— 不摆可点的假按钮 */
      qa('[data-zf-action]', area).forEach(function (b) {
        var key = b.getAttribute('data-zf-action');
        if (!bid) {
          b.setAttribute('data-zf-no-block', '1');
          b.style.display = 'none';
          b.removeAttribute('data-zf-block-copy');
          b.removeAttribute('data-zf-block-del');
          return;
        }
        b.removeAttribute('data-zf-no-block');
        b.style.display = '';
        b.removeAttribute('disabled');
        if (key === 'copy_ref') b.setAttribute('data-zf-block-copy', bid);
        if (key === 'delete') b.setAttribute('data-zf-block-del', bid);
      });
    });
    try { zoBlockAddEnsure(); } catch (e) { console.error(e); }
  }

  function zoBlockPagePaint(sec, h2, bid) {
    var old = q('.zf-block-page', sec);
    var page = '';
    if (bid && current.nodeId) {
      var rows = (D.blocks && D.blocks[current.nodeId]) || [];
      var row = rows.filter(function (b) { return String(b.id) === String(bid); })[0];
      page = row && row.source_page ? String(row.source_page) : '';
    }
    if (!page) { if (old && old.parentNode) old.parentNode.removeChild(old); return; }
    if (!old) {
      old = document.createElement('span');
      old.className = 'badge outline zf-block-page';
      if (h2 && h2.parentNode) h2.parentNode.insertBefore(old, h2.nextSibling);
      else return;
    }
    old.textContent = '来源页码：' + page;
  }

  function zoBlockCopyClick(el) {
    var sec = el && el.closest ? el.closest('.knowledge-block') : null;
    if (!sec) return;
    var txt = zoBlockRefText(sec);
    zfCopyText(txt).then(function (ok) {
      toast(ok ? '已复制区块引用' : '浏览器未允许写剪贴板，请手动选中正文复制');
    });
  }

  /* BUG-095：区块上移/下移。走 api.js 既有的 blockMove（fn_block_move 的整数偏移，QA 实测 -1/+2 可用）；
     失败不静默——接口没就绪就如实说，不假装移动成功。 */
  function zoBlockMoveClick(el) {
    var sec = el && el.closest ? el.closest('.knowledge-block') : null;
    if (!sec) return;
    if (el.getAttribute('data-zf-no-block')) { toast('这个区块还没有保存标识，刷新后再试'); return; }
    var up = el.getAttribute('data-zf-block-move') === 'up';
    var host = q('.block-content', sec) || q('.compare-wrap', sec);
    var bid = host && host.dataset ? (host.dataset.blockId || '') : '';
    if (!bid) { toast('这个区块还没有保存标识，刷新后再试'); return; }
    if (el.getAttribute('data-zf-busy')) return;
    el.setAttribute('data-zf-busy', '1');
    API.blockMove(bid, up ? -1 : 1).then(function () {
      toast(up ? '区块已上移' : '区块已下移');
      return loadAll().then(renderAll);
    }).catch(function (e) {
      var why = (e && e.message) || '接口未就绪';
      toast((/fn_block_move/.test(why) || (e && e.code === 'PGRST202'))
        ? '区块排序接口暂不可用（数据库脚本未执行），本次未移动'
        : '区块未移动（' + why + '）');
    }).then(function () { el.removeAttribute('data-zf-busy'); });
  }

  /* BUG-093：手工新增区块入口（M3-F25「可增」）。@区块内 类型下拉沿用模板字段白名单，
     选「自定义」可手填类型；正文必填，空值前端先提示、后端 fn_block_create 也会拒。 */
  var ZF_BLOCK_TYPES = ['原大纲', '我的理解', '易混淆', '例子与案例', '回答结论', '待确认', '位置说明', '问答对', '自定义'];
  function zoBlockAddEnsure() {
    var secs = qa('#page-knowledge .knowledge-block');
    var old = q('#zfNewBlock');
    if (!secs.length) { if (old && old.parentNode) old.parentNode.removeChild(old); return; }
    var last = secs[secs.length - 1];
    if (old && old === last) return;
    var bar = old;
    if (!bar) {
      bar = document.createElement('section');
      bar.className = 'knowledge-block zf-new-block';
      bar.id = 'zfNewBlock';
      var opts = ZF_BLOCK_TYPES.map(function (t) {
        return '<option value="' + t + '">' + t + '</option>';
      }).join('');
      bar.innerHTML = '<div class="block-head"><span class="block-head-icon" aria-hidden="true">＋</span>' +
        '<h2>新增区块</h2><small>自定义区块，类型可手填</small></div>' +
        '<div class="block-content zf-new-block-body">' +
        '<div class="zf-new-block-row">' +
        '<label for="zfNewBlockType">类型</label>' +
        '<select id="zfNewBlockType">' + opts + '</select>' +
        '<input id="zfNewBlockTypeFree" type="text" placeholder="手填类型（选「自定义」时生效）" />' +
        '<input id="zfNewBlockTitle" type="text" placeholder="区块标题（可留空）" />' +
        '<input id="zfNewBlockPage" type="text" placeholder="来源页码（如 p.12 / 第 3 节）" />' +
        '</div>' +
        '<textarea id="zfNewBlockContent" rows="3" placeholder="区块正文（必填）"></textarea>' +
        '<div class="zf-new-block-foot">' +
        '<button type="button" id="zfNewBlockSave" class="zf-new-block-save">新增区块</button>' +
        '<small>空正文不入库；类型由后端 fn_block_create 原样接收</small>' +
        '</div></div>';
    }
    last.parentNode.insertBefore(bar, last.nextSibling);
  }

  function zoBlockAddSubmit() {
    var n = nodeById(current.nodeId);
    var typeSel = q('#zfNewBlockType'), freeEl = q('#zfNewBlockTypeFree');
    var titleEl = q('#zfNewBlockTitle'), contentEl = q('#zfNewBlockContent'), pageEl = q('#zfNewBlockPage');
    var type = typeSel ? (typeSel.value || '').trim() : '';
    if (type === '自定义' && freeEl) {
      var free = (freeEl.value || '').trim();
      if (free) type = free;
    }
    var content = contentEl ? (contentEl.value || '').trim() : '';
    if (!type) { toast('先选区块类型再新增'); return; }
    if (!content) { toast('空正文不入库：先写区块内容再新增'); if (contentEl) contentEl.focus(); return; }
    if (!n) { toast('先选中一个节点再新增区块'); return; }
    var btn = q('#zfNewBlockSave');
    if (btn) setBusy(btn, true);
    var pageVal = pageEl ? (pageEl.value || '').trim() : '';
    API.createBlock(n.id, { type: type, title: (titleEl && (titleEl.value || '').trim()) || null, content: content })
      .then(function (r) {
        /* BUG-110：来源页码随区块落库（blocks.source_page）。接口未就绪时如实提示，区块本身已保存。 */
        if (!pageVal) return null;
        var bid = (r && (r.id || r.blockId)) || null;
        if (!bid) { toast('区块已保存；来源页码未写入（没拿到区块标识）'); return null; }
        return API.blockSourcePageSet(bid, pageVal).catch(function (e) {
          toast((/fn_block_source_page_set/.test((e && e.message) || '') || (e && e.code === 'PGRST202'))
            ? '区块已保存；来源页码要等 SQL #15 执行后才能写入'
            : ('区块已保存；来源页码未写入（' + ((e && e.message) || e) + '）'));
          return null;
        });
      })
      .then(function () {
        toast('已新增区块：' + type);
        if (titleEl) titleEl.value = '';
        if (contentEl) contentEl.value = '';
        if (freeEl) freeEl.value = '';
        if (pageEl) pageEl.value = '';
        return loadAll().then(renderAll);
      }).catch(function (e) {
        var why = (e && e.message) || '接口未就绪';
        toast((/fn_block_create/.test(why) || (e && e.code === 'PGRST202'))
          ? '区块新增接口暂不可用（数据库脚本未执行），本次未写入'
          : '区块未新增（' + why + '）');
      }).then(function () { if (btn) setBusy(btn, false); });
  }

  /* QA #418-1：navigate() 不重渲染，进关联页时按当前节点重算一次（同一钩子只注册一次） */
  function zoRelHookInit() {
    if (zoRelHookInit._on) return;
    zoRelHookInit._on = true;
    document.addEventListener('click', function (e) {
      var t = e.target;
      var hit = t && t.closest ? t.closest('[data-route="relations"]') : null;
      if (!hit) return;
      setTimeout(function () { try { renderRelations(); } catch (er) { console.error(er); } try { b13Fix(); } catch (er) { console.error(er); } }, 30);
    }, true);
  }

  function zoB23Init() {
    try {
      if (!q('#zfBlockAlwaysStyle')) {
        var st = document.createElement('style');
        st.id = 'zfBlockAlwaysStyle';
        st.textContent = '.zf-block-always{display:flex;align-items:center;gap:4px;flex:0 0 auto}' +
          '.zf-block-always-btn{display:inline-flex;align-items:center;gap:3px;height:22px;padding:0 6px;border:1px solid var(--line);border-radius:6px;background:var(--surface-2);color:var(--muted);font:inherit;font-size:10px;line-height:1;cursor:pointer}' +
          '.zf-block-always-btn svg{width:11px;height:11px}' +
          '.zf-block-always-btn:hover{color:var(--green);border-color:var(--green)}' +
          '.zf-block-always-btn:focus-visible{outline:2px solid var(--green);outline-offset:1px}' +
          /* BUG-077（M3-F25）：hover 语义恢复 —— 能 hover 的设备「移入出现、移出消失」，
             触屏（hover:none）与 <768px 常显，常驻位在标题右端、不压正文；focus-within 保证键盘可达 */
          '@media (hover:hover) and (min-width:768px){.knowledge-block .block-head .zf-block-always{opacity:0;transition:opacity .14s ease}'
          + '.knowledge-block .block-head:hover .zf-block-always,.knowledge-block .block-head:focus-within .zf-block-always{opacity:1}}'
          + '@media (hover:none){.knowledge-block .block-head .zf-block-always{opacity:1}}'
          + '@media (max-width:767px){.knowledge-block .block-head .zf-block-always{opacity:1}.knowledge-block .block-actions{opacity:.68}}';
        (document.head || document.body).appendChild(st);
      }
    } catch (e) { console.error(e); }
    /* 两条路径（移入动作条 data-copy / 常驻区 data-zf-block-copy）走同一个真复制口径 */
    DELEGATED.unshift(['[data-zf-block-copy], [data-copy]', zoBlockCopyClick]);
    /* BUG-095 上移/下移、BUG-093 新增区块：同样是运行时入口，index.html 一个字不动 */
    DELEGATED.unshift(['[data-zf-block-move]', zoBlockMoveClick]);
    /* BUG-108：快照卡「查看当时节点」走只读回看；BUG-086 阅读版导出按钮 */
    DELEGATED.unshift(['[data-zf-snap-open]', function (el) { zoVersionView(el.getAttribute('data-zf-snap-open')); }]);
    DELEGATED.unshift(['#zfExportReader', zoExportReaderClick]);
    DELEGATED.unshift(['#zfNewBlockSave', zoBlockAddSubmit]);
    /* 批次三十五（BUG-085）：整篇进资料库入口 */
    DELEGATED.unshift(['#zfMatWholeSave', function () { zoMatWholeSubmit(); }]);
    try {
      if (!q('#zfBlockAddStyle')) {
        var ast = document.createElement('style');
        ast.id = 'zfBlockAddStyle';
        ast.textContent = '.zf-new-block{margin-top:10px}' +
          '.zf-new-block-body{display:flex;flex-direction:column;gap:6px}' +
          '.zf-new-block-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px}' +
          '.zf-new-block-row label{font-size:11px;color:var(--muted)}' +
          '#zfNewBlockType,#zfNewBlockTypeFree,#zfNewBlockTitle{height:26px;padding:0 6px;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:inherit;font:inherit;font-size:11px}' +
          '#zfNewBlockContent{width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:inherit;font:inherit;font-size:12px;resize:vertical}' +
          '.zf-new-block-foot{display:flex;align-items:center;gap:8px}' +
          '.zf-new-block-save{height:26px;padding:0 10px;border:1px solid var(--green);border-radius:6px;background:transparent;color:var(--green);font:inherit;font-size:11px;cursor:pointer}' +
          '.zf-new-block-foot small{font-size:10px;color:var(--muted)}';
        (document.head || document.body).appendChild(ast);
      }
    } catch (e) { console.error(e); }
  }

  function zoB20Init() {
    document.addEventListener('click', zoDirtyGuardClick, true);
    window.addEventListener('beforeunload', function (e) {
      if (zoEditIsDirty()) { e.preventDefault(); e.returnValue = ''; }
    });
    /* BUG-077（前半，纯运行时）：区块动作条改为「悬停/聚焦才出现」，触屏保持常显 */
    try {
      if (!q('#zfBlockActStyle')) {
        var st = document.createElement('style');
        st.id = 'zfBlockActStyle';
        st.textContent = '.knowledge-block .block-actions{opacity:0;transition:opacity .15s}' +
          '.knowledge-block:hover .block-actions,.knowledge-block:focus-within .block-actions{opacity:1}' +
          '@media (hover:none){.knowledge-block .block-actions{opacity:.68}}';
        (document.head || document.body).appendChild(st);
      }
    } catch (e) { console.error(e); }
  }

  function zoB16Init() {
    try { zoMatNavHook(); } catch (e) { console.error(e); }
    DELEGATED.unshift(['[data-zf-material-open]', function (el) { zoMatToggle(el); }]);
  }

  /* ================= 批次二十六：BUG-079 / BUG-080 / BUG-081 前端接线 =================
     背景：第 8 份 SQL 已给出版本模块归属（versions.scope_module/note）、资料与节点的血缘
     （material_links + v_material_links / v_node_materials / v_material_stats）以及全部安全函数，
     但前端此前 0 接线：版本列表仍是全库平铺、资料卡与节点页都不显示来源/派生。
     本批次一律运行时注入 —— index.html 逐字节不动，只用 app/ 里的 JS 与运行时样式。 */
  var ZO_VER_MODULE = '';        /* 版本列表当前筛选模块；'' = 全部模块 */
  var ZO_VER_ROWSRC = 'all';     /* all=装载时的全库结果；server=服务端 p_module 过滤；local=服务端不可用，本地筛 */
  var ZO_VER_PAGE = 50;          /* BUG-122：每页条数（与 fn_version_list 默认 p_limit 一致） */
  var ZO_VER_LIMIT = 50;         /* BUG-122：当前已请求的条数上限，点「加载更多」按页递增 */
  var ZO_MAT_STATS = {};         /* material_id -> v_material_stats 行 */
  var ZO_MAT_STATS_OK = false;   /* 视图可读且带 derived_count 列才置 true，否则界面如实写「待补」 */
  var ZO_MAT_STATS_ERR = '';

  function zoArr(x) { return Array.isArray(x) ? x : []; }

  function zoB26Style() {
    if (q('#zfB26Style')) return;
    var st = document.createElement('style');
    st.id = 'zfB26Style';
    st.textContent = [
      '.zf-ver-bar{display:flex;align-items:center;gap:8px;margin:0 0 10px;flex-wrap:wrap}',
      '.zf-ver-bar-label{font-size:11px;color:var(--muted,#7b8781)}',
      '#zfVerModuleSel{font-size:11px;padding:4px 8px;border-radius:6px;border:1px solid var(--line,#d8ddd9);background:var(--surface,#fff);max-width:220px}',
      '.zf-ver-hint{font-size:11px;color:var(--muted,#7b8781)}',
      '.zf-ver-more{display:flex;align-items:center;justify-content:center;gap:8px;margin:10px 0 0;flex-wrap:wrap}',
      '.zf-ver-more-cap{font-size:11px;color:var(--muted,#7b8781)}',
      '.zf-ver-scope{white-space:nowrap}',
      '.zf-ver-ops{display:flex;gap:6px;margin-left:auto;flex-wrap:wrap}',
      '.zf-ver-edit{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:8px;padding:8px 10px;background:var(--surface-2,#f4f6f4);border-radius:7px;font-size:11px;width:100%}',
      '.zf-ver-edit select,.zf-ver-edit input{font-size:11px;padding:3px 7px;border-radius:6px;border:1px solid var(--line,#d8ddd9);max-width:240px}',
      '.zf-mat-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px;font-size:11px;color:var(--muted,#7b8781)}',
      '.zf-mat-meta .zf-mat-count{white-space:normal}',
      '.zf-mat-panel{flex-basis:100%;margin-top:10px;padding:10px;border:1px solid var(--line,#d8ddd9);border-radius:8px;background:var(--surface-2,#f4f6f4)}',
      '.zf-mat-panel-head{display:flex;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap}',
      '.zf-mat-panel-head strong{font-size:12px}',
      '.zf-mat-panel-sum{font-size:11px;color:var(--muted,#7b8781)}',
      '.zf-mat-panel-head .text-link{margin-left:auto}',
      '.zf-mat-links{display:flex;flex-direction:column;gap:4px;font-size:11px}',
      '.zf-mat-link-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.zf-mat-link-row .text-link{margin-left:auto}',
      '.zf-mat-form{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:8px;font-size:11px}',
      '.zf-mat-form select{font-size:11px;padding:3px 7px;border-radius:6px;border:1px solid var(--line,#d8ddd9);max-width:220px}',
      '.zf-mat-form small{color:var(--muted,#7b8781)}',
      '.zf-mat-warn{font-size:11px;color:var(--amber,#b7791f);margin:6px 0 0}',
      '.zf-node-materials{margin-top:14px}',
      '.zf-nm-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px}',
      '.zf-nm-head h2{font-size:14px}',
      '.zf-nm-head small{color:var(--muted,#7b8781);font-size:11px}',
      '.zf-nm-head .text-link{margin-left:auto}',
      '.zf-nm-list{display:flex;flex-direction:column;gap:6px;font-size:11px}',
      '.zf-nm-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 8px;border-radius:6px;background:var(--surface,#fff)}',
      '.zf-nm-row .text-link{margin-left:auto}',
      '.zf-nm-empty,.zf-mat-empty{color:var(--muted,#7b8781);margin:0}',
      '@media (max-width:767px){.zf-ver-ops{margin-left:0}.zf-mat-panel{padding:8px}}'
    ].join('');
    (document.head || document.body).appendChild(st);
  }

  /* ---------- BUG-079：整库版本列表的模块过滤 / 归属打标 / 备注 ---------- */
  function zoVerModuleName(id) {
    if (!id) return '';
    var list = D.modules || [];
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].module_id) === String(id)) return list[i].name || '未命名模块';
    }
    /* 归属指向当前清单里没有的模块（例如已删模块）：如实标明，不猜名字 */
    return '未知模块';
  }

  function zoVerBarEnsure(host) {
    if (!host || !host.parentNode) return;
    var bar = q('#zfVerBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'zf-ver-bar';
      bar.id = 'zfVerBar';
      var lb = document.createElement('label');
      lb.className = 'zf-ver-bar-label';
      lb.setAttribute('for', 'zfVerModuleSel');
      lb.textContent = '按模块过滤';
      var sel = document.createElement('select');
      sel.id = 'zfVerModuleSel';
      var hint = document.createElement('span');
      hint.className = 'zf-ver-hint';
      hint.id = 'zfVerHint';
      bar.appendChild(lb); bar.appendChild(sel); bar.appendChild(hint);
      host.parentNode.insertBefore(bar, host);
      sel.addEventListener('change', function () { zoVerFilterSet(sel.value || ''); });
    }
    var sel2 = q('#zfVerModuleSel');
    if (sel2) {
      var mods = D.modules || [];
      var sig = mods.map(function (m) { return String(m.module_id) + ':' + (m.name || '') + (m.archived_at ? '*' : ''); }).join(',');
      if (sel2.dataset.zfSig !== sig) {
        sel2.innerHTML = '';
        var o0 = document.createElement('option');
        o0.value = ''; o0.textContent = '全部模块';
        sel2.appendChild(o0);
        mods.forEach(function (m) {
          var o = document.createElement('option');
          o.value = String(m.module_id);
          o.textContent = (m.name || '未命名模块') + (m.archived_at ? '（已归档）' : '');
          sel2.appendChild(o);
        });
        sel2.dataset.zfSig = sig;
      }
      /* 选中的模块若已不在清单里（被删），回到「全部模块」，不留一个空值假筛选 */
      var keep = mods.some(function (m) { return String(m.module_id) === ZO_VER_MODULE; });
      if (ZO_VER_MODULE && !keep) { ZO_VER_MODULE = ''; ZO_VER_ROWSRC = 'all'; }
      sel2.value = ZO_VER_MODULE;
    }
  }

  function zoVerRows() {
    var rows = D.versions || [];
    if (!ZO_VER_MODULE) return rows;
    if (ZO_VER_ROWSRC === 'server') return rows;   /* 服务端已按 p_module 过滤，不再二次筛 */
    return rows.filter(function (v) { return String(v.scope_module || '') === ZO_VER_MODULE; });
  }

  /* BUG-122：p_limit 只决定「这一次取回多少」，不再等于总数。
     真值总数只认 fn_stats.versions（服务端 count(*)），拿不到就如实写「总数暂不可得」，
     绝不把 50 当总数；第 51 条起靠下方「加载更多」按页递增 p_limit 取回。 */
  function zoVerTotalKnown() {
    var st = D.stats || {};
    var n = st.versions;
    return (typeof n === 'number' && isFinite(n) && n >= 0) ? n : null;
  }
  function zoVerMoreWrap(host) {
    if (!host || !host.parentNode) return null;
    var wrap = q('#zfVerMore', host.parentNode);
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'zfVerMore';
      wrap.className = 'zf-ver-more';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm';
      btn.id = 'zfVerMoreBtn';
      btn.textContent = '加载更多';
      btn.addEventListener('click', function () { zoVerMoreClick(btn); });
      wrap.appendChild(btn);
      host.parentNode.insertBefore(wrap, host.nextSibling);
    }
    return wrap;
  }
  function zoVerMoreClick(btn) {
    var want = ZO_VER_MODULE;
    if (btn) { btn.disabled = true; btn.textContent = '加载中…'; }
    ZO_VER_LIMIT += ZO_VER_PAGE;
    API.versions(want || null, ZO_VER_LIMIT).then(function (rows) {
      if (want !== ZO_VER_MODULE) return;                    /* 期间又换过筛选：只认最新一次 */
      D.versions = zoArr(rows);
      ZO_VER_ROWSRC = want ? 'server' : 'all';
      try { renderData(); } catch (e) { console.error(e); }
    }).catch(function (e) {
      ZO_VER_LIMIT -= ZO_VER_PAGE;                           /* 失败不虚增上限，下次仍从原位重试 */
      if (btn) { btn.disabled = false; btn.textContent = '加载更多'; }
      toast('版本列表加载失败：' + ((e && e.message) ? e.message : '接口不可用'));
      console.error(e);
    });
  }
  function zoVerHintPaint() {
    var hint = q('#zfVerHint');
    var host = q('#versionList');
    var rows = zoVerRows().length;
    var total = ZO_VER_MODULE ? null : zoVerTotalKnown();    /* 模块维度的真值总数服务端不返回，不猜 */
    var hasMore = (total != null) ? (rows < total) : (rows >= ZO_VER_LIMIT && rows > 0);
    if (host) {
      var wrap = zoVerMoreWrap(host);
      if (wrap) {
        wrap.style.display = hasMore ? 'flex' : 'none';
        var btn = q('button', wrap);
        if (btn) { btn.disabled = false; btn.textContent = '加载更多'; }
        var cap = q('#zfVerMoreCap', wrap);
        if (!cap) {
          cap = document.createElement('span');
          cap.id = 'zfVerMoreCap';
          cap.className = 'zf-ver-more-cap';
          wrap.appendChild(cap);
        }
        cap.textContent = '已加载 ' + rows + ' 条' + (total != null ? ' / 共 ' + total + ' 条' : '');
      }
    }
    if (!hint) return;
    if (!ZO_VER_MODULE) {
      hint.textContent = '全部模块 · 已加载 ' + rows + ' 条'
        + (total != null ? ' / 共 ' + total + ' 条' : '（总数暂不可得）')
        + (hasMore ? '，点「加载更多」继续' : '');
      return;
    }
    var name = zoVerModuleName(ZO_VER_MODULE);
    if (ZO_VER_ROWSRC === 'server') { hint.textContent = '服务端按模块过滤 · ' + name + ' · 已加载 ' + rows + ' 条'; return; }
    hint.textContent = '服务端过滤不可用，已按本地数据筛选 · ' + name + ' · 已加载 ' + rows + ' 条';
  }

  function zoVerFilterSet(id) {
    ZO_VER_MODULE = id || '';
    ZO_VER_LIMIT = ZO_VER_PAGE;                              /* BUG-122：换筛选回到第一页，不继承旧的已加载上限 */
    try { renderData(); } catch (e) { console.error(e); }   /* 先按本地已有数据即时刷新，不让界面空等 */
    var want = ZO_VER_MODULE;
    API.versions(want || null, ZO_VER_LIMIT).then(function (rows) {
      if (want !== ZO_VER_MODULE) return;                    /* 期间又换过筛选：只认最新一次 */
      D.versions = zoArr(rows);
      ZO_VER_ROWSRC = want ? 'server' : 'all';
      try { renderData(); } catch (e) { console.error(e); }
    }).catch(function (e) {
      if (want !== ZO_VER_MODULE) return;
      ZO_VER_ROWSRC = 'local';
      /* 两参数版 fn_version_list 不可用时退回本地筛选；D.versions 保持装载时的全库结果，不自造数据 */
      try { renderData(); } catch (e2) { console.error(e2); }
      console.error(e);
    });
  }

  function zoVerRowOf(el) { return el && el.closest ? el.closest('.version-row') : null; }

  function zoVerEditClose(row) {
    if (!row) return;
    qa('.zf-ver-edit', row).forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); });
  }

  function zoVerCurrent(id, field) {
    var out = '';
    (D.versions || []).forEach(function (v) { if (String(v.id) === String(id)) out = (field === 'note' ? (v.note || '') : (v.scope_module || '')); });
    return out;
  }

  function zoVerScopeOpen(btn) {
    var row = zoVerRowOf(btn);
    if (!row) return;
    zoVerEditClose(row);
    var id = btn.dataset.zfVerScope;
    var box = document.createElement('div');
    box.className = 'zf-ver-edit';
    var lb = document.createElement('span'); lb.textContent = '归属模块：';
    var sel = document.createElement('select'); sel.className = 'zf-ver-scope-sel';
    var o0 = document.createElement('option'); o0.value = ''; o0.textContent = '未归属模块'; sel.appendChild(o0);
    (D.modules || []).forEach(function (m) {
      var o = document.createElement('option');
      o.value = String(m.module_id); o.textContent = (m.name || '未命名模块') + (m.archived_at ? '（已归档）' : '');
      sel.appendChild(o);
    });
    sel.value = zoVerCurrent(id, 'scope');
    var save = document.createElement('button');
    save.type = 'button'; save.className = 'btn btn-sm btn-primary';
    save.dataset.zfVerScopeSave = id; save.textContent = '保存归属';
    var cancel = document.createElement('button');
    cancel.type = 'button'; cancel.className = 'btn btn-sm btn-ghost';
    cancel.dataset.zfVerEditClose = '1'; cancel.textContent = '取消';
    box.appendChild(lb); box.appendChild(sel); box.appendChild(save); box.appendChild(cancel);
    row.appendChild(box);
  }

  function zoVerNoteOpen(btn) {
    var row = zoVerRowOf(btn);
    if (!row) return;
    zoVerEditClose(row);
    var id = btn.dataset.zfVerNote;
    var box = document.createElement('div');
    box.className = 'zf-ver-edit';
    var lb = document.createElement('span'); lb.textContent = '备注：';
    var inp = document.createElement('input');
    inp.type = 'text'; inp.className = 'zf-ver-note-input';
    inp.placeholder = '这次快照为什么存（可留空）';
    inp.value = zoVerCurrent(id, 'note');
    var save = document.createElement('button');
    save.type = 'button'; save.className = 'btn btn-sm btn-primary';
    save.dataset.zfVerNoteSave = id; save.textContent = '保存备注';
    var cancel = document.createElement('button');
    cancel.type = 'button'; cancel.className = 'btn btn-sm btn-ghost';
    cancel.dataset.zfVerEditClose = '1'; cancel.textContent = '取消';
    box.appendChild(lb); box.appendChild(inp); box.appendChild(save); box.appendChild(cancel);
    row.appendChild(box);
    try { inp.focus(); } catch (e) {}
  }

  function zoVerScopeSave(btn) {
    var row = zoVerRowOf(btn);
    var box = row ? q('.zf-ver-edit', row) : null;
    var sel = box ? q('.zf-ver-scope-sel', box) : null;
    var id = btn.dataset.zfVerScopeSave;
    var mid = sel ? (sel.value || null) : null;
    if (!id) return;
    btn.disabled = true;
    API.versionScope(id, mid).then(function () {
      toast(mid ? ('版本归属已标记为「' + zoVerModuleName(mid) + '」') : '版本归属已清空（未归属模块）');
      return loadAll().then(renderAll);
    }).catch(function (e) { btn.disabled = false; fail(e); });
  }

  function zoVerNoteSave(btn) {
    var row = zoVerRowOf(btn);
    var box = row ? q('.zf-ver-edit', row) : null;
    var inp = box ? q('.zf-ver-note-input', box) : null;
    var id = btn.dataset.zfVerNoteSave;
    if (!id || !inp) return;
    btn.disabled = true;
    API.versionNote(id, inp.value).then(function (r) {
      var n = r && r.note ? r.note : '';
      toast(n ? '版本备注已保存' : '版本备注已清空');
      return loadAll().then(renderAll);
    }).catch(function (e) { btn.disabled = false; fail(e); });
  }

  /* ---------- BUG-080 / BUG-081：资料 ↔ 节点血缘 ---------- */
  function zoMatRelLabel(r) {
    if (r === 'derived') return '拆出来源';
    if (r === 'reference') return '引用';
    return r || '—';
  }

  function zoMatStatsLoad() {
    /* 计数只从 v_material_stats 取；视图不可读时把状态记下来，界面写「待补」而不是显示 0 */
    return Promise.resolve(API.materialStats()).then(function (rows) {
      var map = {};
      zoArr(rows).forEach(function (r) { if (r && r.material_id) map[String(r.material_id)] = r; });
      ZO_MAT_STATS = map;
      ZO_MAT_STATS_OK = true;
      ZO_MAT_STATS_ERR = '';
    }).catch(function (e) {
      ZO_MAT_STATS = {};
      ZO_MAT_STATS_OK = false;
      ZO_MAT_STATS_ERR = (e && e.message) ? e.message : String(e);
      throw e;
    });
  }

  function zoMatCount(m) {
    if (!m || !ZO_MAT_STATS_OK) return null;
    var st = ZO_MAT_STATS[String(m.id)];
    if (!st) return { derived: 0, reference: 0, total: 0 };
    /* 缺列兜底：视图在位但没有计数字段（SQL #10 之前）→ 按缺列处理，不写死 0 */
    if (st.derived_count == null && st.node_count == null) return null;
    return {
      derived: Number(st.derived_count) || 0,
      reference: Number(st.reference_count) || 0,
      total: Number(st.node_count) || 0
    };
  }

  function zoMatLineage(el, m) {
    var copy = q('.resource-copy', el);
    if (!copy) return;
    var meta = document.createElement('div');
    meta.className = 'zf-mat-meta';
    var txt = document.createElement('span');
    txt.className = 'zf-mat-count';
    txt.dataset.zfMatCount = m.id;
    var cnt = zoMatCount(m);
    if (cnt) txt.textContent = '拆出 ' + cnt.derived + ' 个节点 · 引用 ' + cnt.reference + ' 个';
    else txt.textContent = '拆出节点数待补（计数视图不可读，SQL #10 执行后自动生效）';
    meta.appendChild(txt);
    var lnk = document.createElement('button');
    lnk.type = 'button';
    lnk.className = 'text-link zf-mat-open';
    lnk.dataset.zfMatPanel = m.id;
    lnk.textContent = '资料血缘';
    meta.appendChild(lnk);
    copy.appendChild(meta);
  }

  function zoMatNodeSelect(multi) {
    var sel = document.createElement('select');
    sel.className = multi ? 'zf-mat-split-sel' : 'zf-mat-node-sel';
    if (multi) {
      sel.multiple = true;
      sel.size = Math.min(6, Math.max(3, (D.active || []).length));
    } else {
      var o0 = document.createElement('option');
      o0.value = ''; o0.textContent = '选择节点…'; sel.appendChild(o0);
    }
    (D.active || []).forEach(function (n) {
      var o = document.createElement('option');
      o.value = n.id;
      o.textContent = (n.number ? n.number + ' ' : '') + (n.title || '');
      sel.appendChild(o);
    });
    if (!multi) sel.value = '';
    return sel;
  }

  function zoMatForm(mid, kind) {
    var form = document.createElement('div');
    form.className = 'zf-mat-form zf-mat-form-' + kind;
    form.appendChild(zoMatNodeSelect(kind === 'split'));
    if (kind === 'link') {
      var rel = document.createElement('select');
      rel.className = 'zf-mat-rel-sel';
      [['derived', '拆出来源'], ['reference', '引用']].forEach(function (p) {
        var o = document.createElement('option');
        o.value = p[0]; o.textContent = p[1];
        rel.appendChild(o);
      });
      form.appendChild(rel);
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'btn btn-sm btn-primary';
      b.dataset.zfMatLink = mid; b.textContent = '关联到节点';
      form.appendChild(b);
    } else {
      var b2 = document.createElement('button');
      b2.type = 'button'; b2.className = 'btn btn-sm btn-ghost';
      b2.dataset.zfMatSplit = mid; b2.textContent = '拆解为节点';
      form.appendChild(b2);
    }
    var tip = document.createElement('small');
    tip.className = 'muted';
    tip.textContent = kind === 'link'
      ? '敏感资料只能「引用」，不能拆成节点副本'
      : '可多选；1 份资料 → N 个节点（引用式，不复制正文）';
    form.appendChild(tip);
    return form;
  }

  function zoMatPanelToggle(btn) {
    var card = btn && btn.closest ? btn.closest('.resource-card') : null;
    if (!card) return;
    var exist = q('.zf-mat-panel', card);
    if (exist) { exist.parentNode.removeChild(exist); return; }
    var mid = btn.dataset.zfMatPanel;
    var m = zoMatById(mid);
    var copy = q('.resource-copy', card) || card;
    var box = document.createElement('div');
    box.className = 'zf-mat-panel';
    box.dataset.zfMatPanelFor = mid;
    var head = document.createElement('div');
    head.className = 'zf-mat-panel-head';
    var h = document.createElement('strong'); h.textContent = '资料血缘'; head.appendChild(h);
    var sum = document.createElement('span');
    sum.className = 'zf-mat-panel-sum';
    var cnt = zoMatCount(m || { id: mid });
    sum.textContent = cnt ? ('拆出 ' + cnt.derived + ' · 引用 ' + cnt.reference) : '计数待补';
    head.appendChild(sum);
    var close = document.createElement('button');
    close.type = 'button'; close.className = 'text-link';
    close.dataset.zfMatClose = '1'; close.textContent = '收起';
    head.appendChild(close);
    box.appendChild(head);
    var list = document.createElement('div');
    list.className = 'zf-mat-links';
    list.dataset.zfMatLinks = mid;
    list.textContent = '读取中…';
    box.appendChild(list);
    box.appendChild(zoMatForm(mid, 'link'));
    box.appendChild(zoMatForm(mid, 'split'));
    copy.appendChild(box);
    zoMatLinksLoad(box, mid);
  }

  function zoMatLinksLoad(box, mid) {
    var host = q('[data-zf-mat-links]', box);
    if (!host) return;
    return Promise.resolve(API.materialLinks(mid)).then(function (rows) {
      rows = zoArr(rows);
      host.innerHTML = '';
      if (!rows.length) {
        var p = document.createElement('p');
        p.className = 'zf-mat-empty';
        p.textContent = '这条资料还没有关联节点。';
        host.appendChild(p);
        return;
      }
      rows.forEach(function (r) {
        var row = document.createElement('div');
        row.className = 'zf-mat-link-row';
        var txt = document.createElement('span');
        txt.textContent = (r.node_title || '未知节点') + (r.node_number ? '（' + r.node_number + '）' : '') +
          ' · ' + zoMatRelLabel(r.relation) + (r.note ? ' · ' + r.note : '') +
          (r.node_deleted ? ' · 节点已在回收站' : '');
        row.appendChild(txt);
        if (!r.node_deleted) {
          var ub = document.createElement('button');
          ub.type = 'button'; ub.className = 'text-link';
          ub.dataset.zfMatUnlink = mid; ub.dataset.zfMatNode = r.node_id;
          ub.dataset.zfMatRel = r.relation || '';   /* BUG-123：乐观刷新按关系类型扣减计数 */
          ub.textContent = '解绑';
          row.appendChild(ub);
        }
        host.appendChild(row);
      });
    }).catch(function (e) {
      host.textContent = '关联关系读取失败：' + ((e && e.message) ? e.message : e) + '（第 8 份补丁未执行或未授权时会出现）';
      console.error(e);
    });
  }

  /* BUG-123：解绑成功后先把卡片徽标 / 计数 / 面板行就地同步，再走一次全量重载对齐服务端真值，
     不再出现「主计数已刷新、徽标还残留约 1.5 秒」的时间窗（全量重载本身有 11 个请求的延迟）。 */
  function zoMatCardPaint(mid) {
    var m = zoMatById(mid) || null;
    qa('#resourceView .resource-card').forEach(function (el) {
      var cntEl = q('.zf-mat-count', el);
      if (!cntEl || String(cntEl.dataset.zfMatCount) !== String(mid)) return;
      var badge = q('.badge', el);
      var stv = m ? (m.status || '未拆解') : '未拆解';
      if (badge) {
        badge.textContent = (m && m.is_sensitive) ? '敏感资料' : stv;
        badge.className = 'badge ' + ((m && m.is_sensitive) ? 'red' : stv === '已拆解' ? 'green' : stv === '已引用' ? 'blue' : 'outline');
      }
      if (m) set(el, '.resource-copy small', stv + ' · ' + when(m.created_at) + ' · ' + (m.is_sensitive ? '含敏感内容' : '公开'));
      var cnt = zoMatCount(m || { id: mid });
      if (cnt) cntEl.textContent = '拆出 ' + cnt.derived + ' 个节点 · 引用 ' + cnt.reference + ' 个';
    });
  }
  function zoMatStatusDerive(mid) {
    var st = ZO_MAT_STATS[String(mid)];
    var m = zoMatById(mid);
    if (!st || !m) return;
    var derived = Number(st.derived_count) || 0;
    var total = st.node_count != null ? (Number(st.node_count) || 0)
      : ((Number(st.derived_count) || 0) + (Number(st.reference_count) || 0));
    /* 口径与 fn_material_recount 一致：0 派生=未拆解 / ≥1 派生=已拆解 / 仅引用=已引用 */
    m.status = total <= 0 ? '未拆解' : (derived > 0 ? '已拆解' : '已引用');
  }
  function zoMatOptimisticUnlink(mid, rel) {
    var st = ZO_MAT_STATS[String(mid)];
    if (!st) return;
    if (rel === 'derived' && st.derived_count != null) st.derived_count = Math.max(0, (Number(st.derived_count) || 0) - 1);
    else if (st.reference_count != null) st.reference_count = Math.max(0, (Number(st.reference_count) || 0) - 1);
    if (st.node_count != null) st.node_count = Math.max(0, (Number(st.node_count) || 0) - 1);
    zoMatStatusDerive(mid);
    zoMatCardPaint(mid);
  }
  function zoMatPanelDropRow(mid, nid) {
    qa('.zf-mat-panel').forEach(function (box) {
      if (String(box.dataset.zfMatPanelFor) !== String(mid)) return;
      qa('.zf-mat-link-row', box).forEach(function (row) {
        var ub = q('[data-zf-mat-unlink]', row);
        if (ub && String(ub.dataset.zfMatNode) === String(nid)) row.remove();
      });
      var sum = q('.zf-mat-panel-sum', box);
      var cnt = zoMatCount({ id: mid });
      if (sum && cnt) sum.textContent = '拆出 ' + cnt.derived + ' · 引用 ' + cnt.reference;
      var host = q('[data-zf-mat-links]', box);
      if (host && !qa('.zf-mat-link-row', host).length) {
        host.innerHTML = '';
        var p = document.createElement('p');
        p.className = 'zf-mat-empty';
        p.textContent = '这条资料还没有关联节点。';
        host.appendChild(p);
      }
    });
  }
  function zoNmDropRow(mid, nid) {
    var sec = q('#zfNodeMaterials');
    if (!sec) return;
    var host = q('.zf-nm-list', sec);
    if (!host) return;
    qa('.zf-nm-row', host).forEach(function (row) {
      var ub = q('[data-zf-mat-unlink]', row);
      if (ub && String(ub.dataset.zfMatUnlink) === String(mid)) row.remove();
    });
    var left = qa('.zf-nm-row', host).length;
    var cnt = q('.zf-nm-count', sec);
    if (cnt) cnt.textContent = left + ' 条';
    if (!left) {
      host.innerHTML = '';
      var p = document.createElement('p');
      p.className = 'zf-nm-empty';
      p.textContent = '这个节点还没有来源资料。可在资料库的「资料血缘」里把资料关联到此节点。';
      host.appendChild(p);
    }
  }

  function zoMatUnlink(btn) {
    var mid = btn.getAttribute('data-zf-mat-unlink');
    var nid = btn.getAttribute('data-zf-mat-node');
    if (!mid || !nid) return;
    if (btn.getAttribute('data-zf-busy')) return;
    btn.setAttribute('data-zf-busy', '1');
    btn.disabled = true;
    Promise.resolve(API.materialUnlink(mid, nid)).then(function (r) {
      var n = r && r.deleted != null ? r.deleted : 0;
      var rel = btn.getAttribute('data-zf-mat-rel') || '';
      toast(n ? '已解绑该节点与资料' : '这条关联已不存在，列表已刷新');
      zoMatOptimisticUnlink(mid, rel);
      zoMatPanelDropRow(mid, nid);
      zoNmDropRow(mid, nid);
      return loadAll().then(renderAll);
    }).catch(function (e) {
      btn.removeAttribute('data-zf-busy'); btn.disabled = false;
      fail(e);
    });
  }

  function zoMatLinkSubmit(btn) {
    var box = btn.closest ? btn.closest('.zf-mat-panel') : null;
    var mid = btn.dataset.zfMatLink || (box ? box.dataset.zfMatPanelFor : '');
    var sel = box ? q('.zf-mat-node-sel', box) : null;
    var rel = box ? q('.zf-mat-rel-sel', box) : null;
    var nid = sel ? (sel.value || '') : '';
    if (!mid) return;
    if (!nid) { toast('请先选择一个节点再关联'); return; }
    if (btn.getAttribute('data-zf-busy')) return;
    btn.setAttribute('data-zf-busy', '1'); btn.disabled = true;
    Promise.resolve(API.materialLink(mid, nid, rel ? rel.value : 'derived')).then(function (r) {
      toast(r && r.created ? '已关联到节点' : '关联关系已更新');
      return loadAll().then(renderAll);
    }).catch(function (e) {
      btn.removeAttribute('data-zf-busy'); btn.disabled = false;
      fail(e);
    });
  }

  function zoMatSplitSubmit(btn, force) {
    var box = btn.closest ? btn.closest('.zf-mat-panel') : null;
    var mid = btn.dataset.zfMatSplit || (box ? box.dataset.zfMatPanelFor : '');
    var sel = box ? q('.zf-mat-split-sel', box) : null;
    var ids = sel ? Array.prototype.slice.call(sel.selectedOptions || []).map(function (o) { return o.value; }) : [];
    if (!mid) return;
    if (!ids.length) { toast('请选择至少一个节点再拆解'); return; }
    if (btn.getAttribute('data-zf-busy')) return;
    btn.setAttribute('data-zf-busy', '1'); btn.disabled = true;
    Promise.resolve(API.materialSplit(mid, ids, !!force)).then(function (r) {
      var n = (r && r.added != null) ? r.added : ids.length;
      toast('已拆解：新增 ' + n + ' 个节点引用');
      return loadAll().then(renderAll);
    }).catch(function (e) {
      var why = (e && e.message) ? e.message : String(e);
      btn.removeAttribute('data-zf-busy'); btn.disabled = false;
      if (!force && /不能再次拆解/.test(why)) {
        /* 重复拆解是后端显式防线：把风险摆到界面上，让用户自己确认追加，不静默改参数重发 */
        if (!box) { toast(why); return; }
        if (q('.zf-mat-split-force', box)) return;
        var again = document.createElement('button');
        again.type = 'button'; again.className = 'btn btn-sm btn-ghost zf-mat-split-force';
        again.dataset.zfMatSplitForce = mid; again.textContent = '确认追加拆解';
        box.appendChild(again);
        var warn = document.createElement('p');
        warn.className = 'zf-mat-warn';
        warn.textContent = '该资料已拆出过节点：' + why + '。确认追加请点上面的按钮。';
        box.appendChild(warn);
        toast(why);
        return;
      }
      fail(e);
    });
  }

  /* ---------- 节点页「来源资料」（v_node_materials） ---------- */
  function zoNmEnsure() {
    var host = q('#zfNodeMaterials');
    if (host) return host;
    var rel = q('#block-relations');
    var parent = rel ? rel.parentNode : null;
    if (!parent) return null;
    var sec = document.createElement('section');
    sec.className = 'panel zf-node-materials';
    sec.id = 'zfNodeMaterials';
    var head = document.createElement('div');
    head.className = 'zf-nm-head';
    var h = document.createElement('h2'); h.textContent = '来源资料';
    head.appendChild(h);
    var sm = document.createElement('small');
    sm.textContent = '由原始资料拆出或引用的记录（只放引用，不复制正文）';
    head.appendChild(sm);
    var cnt = document.createElement('span');
    cnt.className = 'badge outline zf-nm-count';
    cnt.dataset.zfNmCount = '1';
    cnt.textContent = '—';
    head.appendChild(cnt);
    var go = document.createElement('button');
    go.type = 'button'; go.className = 'text-link';
    go.dataset.zfNmGoto = '1'; go.textContent = '去资料库关联';
    head.appendChild(go);
    sec.appendChild(head);
    var list = document.createElement('div');
    list.className = 'zf-nm-list';
    list.dataset.zfNmList = '1';
    list.textContent = '读取中…';
    sec.appendChild(list);
    parent.insertBefore(sec, q('.node-pagination', parent) || null);
    return sec;
  }

  function zoNodeMaterialsRender(nodeId) {
    var sec = zoNmEnsure();
    if (!sec || !nodeId) return;
    var host = q('.zf-nm-list', sec);
    var cnt = q('.zf-nm-count', sec);
    if (!host) return;
    host.dataset.zfNmNode = String(nodeId);
    return Promise.resolve(API.nodeMaterials(nodeId)).then(function (rows) {
      if (String(current.nodeId) !== String(nodeId)) return;   /* 快速切节点：丢弃过期结果 */
      rows = zoArr(rows);
      host.innerHTML = '';
      if (cnt) cnt.textContent = rows.length + ' 条';
      if (!rows.length) {
        var p = document.createElement('p');
        p.className = 'zf-nm-empty';
        p.textContent = '这个节点还没有来源资料。可在资料库的「资料血缘」里把资料关联到此节点。';
        host.appendChild(p);
        return;
      }
      rows.forEach(function (r) {
        var row = document.createElement('div');
        row.className = 'zf-nm-row';
        var txt = document.createElement('span');
        txt.textContent = (r.material_title || '未知资料') + ' · ' + zoMatRelLabel(r.relation) +
          (r.material_status ? ' · ' + r.material_status : '') +
          (r.created_at ? ' · ' + when(r.created_at) : '');
        row.appendChild(txt);
        if (r.is_sensitive) {
          var bdg = document.createElement('span');
          bdg.className = 'badge red';
          bdg.textContent = '敏感资料';
          row.appendChild(bdg);
        }
        var ub = document.createElement('button');
        ub.type = 'button'; ub.className = 'text-link';
        ub.dataset.zfMatUnlink = r.material_id; ub.dataset.zfMatNode = r.node_id || nodeId;
        ub.dataset.zfMatRel = r.relation || '';
        ub.textContent = '解绑';
        row.appendChild(ub);
        host.appendChild(row);
      });
    }).catch(function (e) {
      if (String(current.nodeId) !== String(nodeId)) return;
      host.textContent = '来源资料读取失败：' + ((e && e.message) ? e.message : e) + '（第 8 份补丁未执行或未授权时会出现）';
      console.error(e);
    });
  }

  function zoNmGoto() {
    nav('inbox');
    setTimeout(function () {
      var btn = q('#resourceTabBtn');
      if (btn) btn.click();
    }, 80);
  }

  /* ============================================================
     批次二十七（BUG-117 来源分区 + M3-F10② 区块删除确认 + 回收站区块找回）
     全部运行时注入，index.html 冻结线不动。
     ============================================================ */
  var ZO_B27_DEL = null, ZO_B27_KEY = false;

  /* 来源四字段：优先用结构化列（SQL #10 后由触发器写入），缺列/缺值时从正文解析兜底 */
  function zoSrcParse(txt) {
    var s = String(txt || ''), o = { type: '', ref: '', time: '', cred: '' };
    var legacy = s.match(/\[来源\]\s*([^｜|\n]+)[｜|]([^｜|\n]+)[｜|]([^｜|\n]+)[｜|]([^｜|\n]+)/);
    if (legacy) {
      o.type = legacy[1].trim(); o.ref = legacy[2].trim(); o.time = legacy[3].trim(); o.cred = legacy[4].trim();
      return o;
    }
    function grab(label) {
      var m = s.match(new RegExp(label + '[：:]\\s*([^\\n｜|]{1,60})'));
      return m ? m[1].replace(/[；;，,。].*$/, '').trim() : '';
    }
    o.type = grab('来源类型'); o.ref = grab('出处'); o.time = grab('记录时间'); o.cred = grab('可信度');
    return o;
  }

  function zoSrcVal(b, key) {
    var v = b ? b[key] : null;
    if (v === null || v === undefined || String(v).trim() === '') return '';
    return String(v).trim();
  }

  function zoSrcMeta(label, value) {
    var d = document.createElement('span');
    d.className = 'zf-src-meta';
    var k = document.createElement('em'); k.textContent = label + '：';
    var t = document.createElement('b'); t.textContent = value || '待补（执行 SQL #10 后自动填充）';
    if (!value) d.setAttribute('data-zf-missing', '1');
    d.appendChild(k); d.appendChild(t);
    return d;
  }

  /* BUG-117：type='来源' 的区块单独成区，与 AI 整理产物区分；标来源类型徽标 */
  function zoSrcPartitionRender(nodeId) {
    var oldSec = q('#zfSourcePartition');
    if (oldSec && oldSec.parentNode) oldSec.parentNode.removeChild(oldSec);
    var list = (D.blocks[nodeId] || []).filter(function (b) { return b.type === '来源'; });
    if (!list.length) return;
    var anchor = q('#block-custom');
    var hostP = (anchor && anchor.parentNode) || q('#page-knowledge');
    if (!hostP) return;
    var sec = document.createElement('section');
    sec.id = 'zfSourcePartition';
    sec.className = 'knowledge-block zf-source-partition';
    sec.setAttribute('data-zf-source-partition', '1');
    var head = document.createElement('div'); head.className = 'block-head';
    var h2 = document.createElement('h2'); h2.textContent = '来源';
    var bd = document.createElement('span'); bd.className = 'badge zf-src-count';
    bd.textContent = list.length + ' 条';
    head.appendChild(h2); head.appendChild(bd); sec.appendChild(head);
    var body = document.createElement('div'); body.className = 'block-content';
    list.forEach(function (b) {
      var parsed = zoSrcParse(b.content);
      var st = zoSrcVal(b, 'source_type') || parsed.type;
      var item = document.createElement('div'); item.className = 'zf-src-item';
      /* 批次四十九（Batch B）：来源分区行补 block 身份 —— IT-11/IT-03 模块层选择器需要它 */
      item.setAttribute('data-block-id', b.id);
      var top = document.createElement('div'); top.className = 'zf-src-top';
      var badge = document.createElement('span'); badge.className = 'zf-src-badge';
      badge.setAttribute('data-zf-src-type', st || '来源');
      badge.textContent = st || '来源';
      var tt = document.createElement('strong'); tt.textContent = b.title || '来源记录';
      top.appendChild(badge); top.appendChild(tt); item.appendChild(top);
      var metas = document.createElement('div'); metas.className = 'zf-src-metas';
      metas.appendChild(zoSrcMeta('出处', zoSrcVal(b, 'source_ref') || parsed.ref));
      metas.appendChild(zoSrcMeta('记录时间', zoSrcVal(b, 'source_time') || parsed.time));
      metas.appendChild(zoSrcMeta('可信度', zoSrcVal(b, 'source_credibility') || parsed.cred));
      item.appendChild(metas);
      if (b.is_sensitive) {
        var mk = document.createElement('div'); mk.className = 'zf-src-body zf-src-masked';
        mk.textContent = '（敏感来源，正文已掩码）';
        item.appendChild(mk);
      } else if (b.content) {
        var cc = document.createElement('div'); cc.className = 'zf-src-body';
        cc.textContent = String(b.content).slice(0, 400);
        item.appendChild(cc);
      }
      body.appendChild(item);
    });
    sec.appendChild(body);
    hostP.insertBefore(sec, anchor || null);
  }

  /* M3-F10②：删除前必须确认；确认后走 fn_block_delete（服务端进回收站），失败如实报 */
  function zoBlockDelClick(el) {
    var bid = el && el.getAttribute ? el.getAttribute('data-zf-block-del') : '';
    if (!bid || bid === '1') return;
    var sec = el.closest ? el.closest('.knowledge-block') : null;
    var title = '';
    if (sec) { var h2 = q('.block-head h2', sec); if (h2) title = h2.textContent.trim(); }
    ZO_B27_DEL = bid;
    var oldBack = q('#zfB27Backdrop');
    if (oldBack && oldBack.parentNode) oldBack.parentNode.removeChild(oldBack);
    var back = document.createElement('div'); back.id = 'zfB27Backdrop';
    var box = document.createElement('div'); box.className = 'zf-b27-modal';
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    var h = document.createElement('h3'); h.textContent = '确认删除区块？';
    var p = document.createElement('p');
    p.textContent = '将删除「' + (title || '该区块') + '」。删除后 30 天内可在「回收站」找回，超期自动清除。';
    var row = document.createElement('div'); row.className = 'zf-b27-actions';
    var c = document.createElement('button'); c.type = 'button'; c.className = 'btn ghost';
    c.setAttribute('data-zf-block-del-cancel', '1'); c.textContent = '取消';
    var o = document.createElement('button'); o.type = 'button'; o.className = 'btn danger';
    o.setAttribute('data-zf-block-del-ok', '1'); o.textContent = '确认删除';
    row.appendChild(c); row.appendChild(o);
    box.appendChild(h); box.appendChild(p); box.appendChild(row); back.appendChild(box);
    document.body.appendChild(back);
    if (o.focus) o.focus();
  }

  function zoBlockDelClose() {
    var back = q('#zfB27Backdrop');
    if (back && back.parentNode) back.parentNode.removeChild(back);
    ZO_B27_DEL = null;
  }

  function zoBlockDelSubmit() {
    var bid = ZO_B27_DEL;
    if (!bid) { zoBlockDelClose(); return; }
    var ok = q('#zfB27Backdrop [data-zf-block-del-ok]');
    if (ok) { ok.disabled = true; ok.textContent = '删除中…'; }
    API.blockDelete(bid).then(function (r) {
      zoBlockDelClose();
      var days = (r && r.recoverableDays) ? r.recoverableDays : 30;
      return loadAll().then(renderAll).then(function () {
        toast('区块已删除，' + days + ' 天内可在回收站找回');
      });
    }).catch(function (e) {
      if (ok) { ok.disabled = false; ok.textContent = '确认删除'; }
      /* BUG-257（批265）：超时=未确认，只说「未收到响应」，不断言「区块仍在」 */
      if (e && e.code === 'ZF_TIMEOUT') {
        toast('删除结果未确认：未收到服务响应，区块可能已删除也可能仍在，请稍后刷新确认');
        return;
      }
      toast('删除未完成：' + ((e && e.message) ? e.message : e) + '（区块仍在）');
    });
  }

  /* 回收站：已删区块（含批次十的合并入站项），可原节点恢复 */
  function zoBlockTrashRender(host) {
    if (!host) return;
    var box = document.createElement('div');
    box.id = 'zfBlockTrashHost'; box.className = 'zf-block-trash';
    host.appendChild(box);
    var head = document.createElement('div'); head.className = 'position-note';
    head.innerHTML = '<span><svg><use href="#i-trash"/></svg></span><span><strong>已删区块</strong> 30 天内可恢复，恢复后回到原节点并保留排序。</span>';
    box.appendChild(head);
    if (!API.blockTrashList) return;
    API.blockTrashList().then(function (rows) {
      rows = Array.isArray(rows) ? rows : [];
      if (!rows.length) {
        var e0 = document.createElement('div'); e0.className = 'position-note';
        e0.textContent = '暂无已删区块'; box.appendChild(e0); return;
      }
      rows.forEach(function (r) {
        var el = document.createElement('div');
        el.className = 'recycle-item zf-block-trash-row';
        var c1 = document.createElement('div');
        var s1 = document.createElement('strong'); s1.textContent = r.title || r.type || '（未命名区块）';
        var s2 = document.createElement('small');
        s2.textContent = (r.node_title || '原节点未知') + ' · 类型 ' + (r.type || '—') +
          ' · 删除于 ' + when(r.trashed_at) + (r.reason === 'merged' ? ' · 合并' : '');
        c1.appendChild(s1); c1.appendChild(s2);
        var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn ghost';
        btn.setAttribute('data-zf-block-trash-restore', r.trash_id); btn.textContent = '恢复';
        el.appendChild(c1); el.appendChild(btn);
        box.appendChild(el);
      });
    }).catch(function (e) {
      var f = document.createElement('div'); f.className = 'position-note';
      f.textContent = '已删区块读取失败：' + ((e && e.message) ? e.message : e) + '（SQL #10 未执行或未授权时会这样）';
      box.appendChild(f);
    });
  }

  function zoBlockTrashRestore(el) {
    var id = el && el.getAttribute ? el.getAttribute('data-zf-block-trash-restore') : '';
    if (!id) return;
    el.disabled = true; el.textContent = '恢复中…';
    API.blockRestore(id).then(function () {
      return loadAll().then(renderAll).then(function () { toast('区块已恢复'); });
    }).catch(function (e) {
      el.disabled = false; el.textContent = '恢复';
      toast('恢复未完成：' + ((e && e.message) ? e.message : e));
    });
  }

  function zoB27Style() {
    if (q('#zfB27Style')) return;
    var st = document.createElement('style');
    st.id = 'zfB27Style';
    st.textContent = [
      '.zf-source-partition{border-left:3px solid rgba(255,255,255,.18)}',
      '.zf-source-partition .zf-src-item{padding:8px 0;border-bottom:1px dashed rgba(255,255,255,.10)}',
      '.zf-source-partition .zf-src-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.zf-source-partition .zf-src-badge{font-size:12px;line-height:18px;padding:0 8px;border-radius:9px;border:1px solid currentColor;opacity:.85}',
      '.zf-source-partition .zf-src-metas{display:flex;gap:14px;flex-wrap:wrap;margin-top:4px;font-size:12px}',
      '.zf-source-partition .zf-src-meta em{font-style:normal;opacity:.7}',
      '.zf-source-partition .zf-src-meta b{font-weight:500}',
      '.zf-source-partition .zf-src-meta[data-zf-missing]{opacity:.5}',
      '.zf-source-partition .zf-src-body{margin-top:6px;font-size:13px;opacity:.85;white-space:pre-wrap}',
      '#zfB27Backdrop{position:fixed;inset:0;z-index:9000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center}',
      '.zf-b27-modal{width:min(420px,92vw);background:#14181d;color:#e6e9ee;border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:18px}',
      '.zf-b27-modal h3{margin:0 0 8px;font-size:16px}',
      '.zf-b27-modal p{margin:0 0 16px;font-size:13px;line-height:1.6;opacity:.86}',
      '.zf-b27-actions{display:flex;justify-content:flex-end;gap:10px}',
      '.zf-block-trash{margin-top:22px}',
      '@media (max-width:767px){.zf-b27-modal{width:96vw;padding:14px}.zf-block-del-btn{opacity:.85}}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);
  }

  function zoB27Init() {
    try { zoB27Style(); } catch (e) { console.error(e); }
    if (!ZO_B27_KEY) {
      ZO_B27_KEY = true;
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && q('#zfB27Backdrop')) zoBlockDelClose();
      });
    }
    DELEGATED.unshift(['[data-zf-block-del-ok]', function () { zoBlockDelSubmit(); }]);
    DELEGATED.unshift(['[data-zf-block-del-cancel]', function () { zoBlockDelClose(); }]);
    DELEGATED.unshift(['[data-zf-block-del]', function (el) { zoBlockDelClick(el); }]);
    DELEGATED.unshift(['[data-zf-block-trash-restore]', function (el) { zoBlockTrashRestore(el); }]);
  }

  function zoB26Init() {
    try { zoB26Style(); } catch (e) { console.error(e); }
    /* BUG-079 */
    DELEGATED.unshift(['[data-zf-ver-scope]', function (el) { zoVerScopeOpen(el); }]);
    DELEGATED.unshift(['[data-zf-ver-note]', function (el) { zoVerNoteOpen(el); }]);
    DELEGATED.unshift(['[data-zf-ver-edit-close]', function (el) { zoVerEditClose(zoVerRowOf(el)); }]);
    DELEGATED.unshift(['[data-zf-ver-scope-save]', function (el) { zoVerScopeSave(el); }]);
    DELEGATED.unshift(['[data-zf-ver-note-save]', function (el) { zoVerNoteSave(el); }]);
    /* BUG-080 / BUG-081 */
    DELEGATED.unshift(['[data-zf-mat-panel]', function (el) { zoMatPanelToggle(el); }]);
    DELEGATED.unshift(['[data-zf-mat-close]', function (el) { var b = el.closest && el.closest('.zf-mat-panel'); if (b) b.parentNode.removeChild(b); }]);
    DELEGATED.unshift(['[data-zf-mat-unlink]', function (el) { zoMatUnlink(el); }]);
    DELEGATED.unshift(['[data-zf-mat-link]', function (el) { zoMatLinkSubmit(el); }]);
    DELEGATED.unshift(['[data-zf-mat-split]', function (el) { zoMatSplitSubmit(el, false); }]);
    DELEGATED.unshift(['[data-zf-mat-split-force]', function (el) { zoMatSplitSubmit(el, true); }]);
    DELEGATED.unshift(['[data-zf-nm-goto]', function () { zoNmGoto(); }]);
  }

  /* ============================================================
     批次三十六（IT-01 复习字段 / IT-07 复习记录与到期清单，第一批）
     口径来源：任务 7717854954332883995（学习路径规划师：复习规则与调度）
               任务 7717854954471394317（搭建师：SQL 增量与前端切分）
     全部运行时注入，index.html（289,862 B）冻结线不动。
     红线②：读走 v_nodes / v_review_log / fn_review_due_list，写只走 fn_review_add，浏览器不直连表。
     阶梯与后端 fn_review_add 逐字一致：1→1天，2→3天，3→7天，4→15天，5→30天。
     ============================================================ */
  var ZO_B36 = { busy: false, panelNode: null, dueAt: 0, dueBusy: false, logSeq: 0 };
  var ZO_B36_LADDER = [0, 1, 3, 7, 15, 30];
  var ZO_B36_RESULT = { ok: '记得', fuzzy: '有点模糊', fail: '忘了', skipped: '跳过' };

  function zf36El(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = String(txt);
    return e;
  }

  /* 日期一律按东八区自然日口径：页面所在时区不是东八区时也不能把「今天」算错 */
  function zoB36Day(iso) {
    if (iso === null || iso === undefined || iso === '') return null;
    var m = String(iso).slice(0, 10).match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!m) return null;
    var mm = +m[2], dd = +m[3];
    if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
    return m[1] + '-' + (mm < 10 ? '0' + mm : String(mm)) + '-' + (dd < 10 ? '0' + dd : String(dd));
  }
  function zoB36Today() {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
      }).format(new Date());
    } catch (e) {
      return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    }
  }
  function zoB36DayNum(day) {
    var d = zoB36Day(day);
    if (!d) return null;
    var p = d.split('-');
    return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000;
  }
  function zoB36DayDiff(a, b) {
    var x = zoB36DayNum(a), y = zoB36DayNum(b);
    return (x === null || y === null) ? null : Math.round(x - y);
  }
  function zoB36Num(v) { var x = Number(v); return isFinite(x) ? x : 0; }
  function zoB36Stage(n) {
    var s = Number(n && n.review_stage);
    return (s >= 1 && s <= 5) ? Math.round(s) : 1;
  }
  /* 批次三九一：zoB36Interval 死代码剔除——全仓零引用（声明点外无调用，
     闭包私有函数外部不可达），口径零变化；间隔档位取值仍由 ZO_B36_LADDER 直读处承担。 */
  function zoB36StageText(stage) {
    var s = Number(stage); if (!(s >= 1 && s <= 5)) s = 1;
    return '第 ' + Math.round(s) + ' 档（' + ZO_B36_LADDER[Math.round(s)] + ' 天）';
  }
  function zoB36DueText(n) {
    if (!n) return '—';
    if (n.review_paused) return '已暂停';
    var d = zoB36Day(n.next_review_at);
    if (!d) return '未入队';
    var diff = zoB36DayDiff(d, zoB36Today());
    if (diff === null) return d;
    if (diff === 0) return '今天到期';
    if (diff < 0) return '逾期 ' + (-diff) + ' 天';
    return diff + ' 天后';
  }
  function zoB36ErrText(e, what) {
    if (!e) return '';
    if (e.code === 'unauthenticated') return '';
    var code = e.code ? String(e.code) : '';
    var st = e.status ? Number(e.status) : 0;
    if (code === 'PGRST202' || st === 404 || st === 400) {
      return what + '接口未就绪：执行第 16 份 SQL 补丁后自动生效（本次未写入任何数据）。';
    }
    return what + '失败：' + ((e.message) ? e.message : String(e));
  }
  function zoB36NewKey() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    } catch (e) {}
    return 'rv-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
  }

  function zoB36Style() {
    if (q('#zfB36Style')) return;
    var st = document.createElement('style');
    st.id = 'zfB36Style';
    st.textContent = [
      '.zf-review-panel{margin-top:18px}',
      '.zf-rv-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}',
      '.zf-rv-head h2{margin:0;font-size:16px}',
      '.zf-rv-head small{opacity:.62;font-size:12px}',
      '.zf-rv-head .text-link{margin-left:auto}',
      '.zf-rv-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;margin:12px 0}',
      '.zf-rv-cell{border:1px solid var(--line,#e6e2dc);border-radius:9px;padding:8px 10px;background:#fff;min-width:0}',
      '.zf-rv-cell em{display:block;font-style:normal;font-size:11.5px;opacity:.6}',
      '.zf-rv-cell b{display:block;font-weight:600;font-size:13px;margin-top:2px;word-break:break-all}',
      '.zf-rv-actions{display:flex;gap:8px;flex-wrap:wrap}',
      '.zf-rv-sub{display:flex;gap:14px;align-items:center;margin-top:10px;flex-wrap:wrap}',
      '.zf-rv-hint{margin:8px 0 0;font-size:12px;color:var(--amber,#a3641a)}',
      '.zf-rv-log-head{display:flex;align-items:center;gap:8px;margin:16px 0 6px}',
      '.zf-rv-log-head h3{margin:0;font-size:13.5px}',
      '.zf-rv-log{border-top:1px solid var(--line,#e6e2dc)}',
      '.zf-rv-log-row{display:flex;gap:12px;flex-wrap:wrap;align-items:center;padding:7px 0;border-bottom:1px dashed var(--line,#e6e2dc);font-size:12.5px}',
      '.zf-rv-log-row .zf-rv-log-result{font-weight:600}',
      '.zf-rv-log-row [data-zf-rv-result="ok"]{color:#1f7a4d}',
      '.zf-rv-log-row [data-zf-rv-result="fail"]{color:#b42318}',
      '.zf-rv-empty{margin:8px 0;font-size:12.5px;opacity:.68}',
      '#zfDueChip{display:inline-flex;align-items:center;gap:6px}',
      '#zfDueChip .zf-due-chip-num{font-weight:600}',
      '#zfDuePanel{margin:12px 0 0;padding:14px 16px;border:1px solid var(--line,#e6e2dc);border-radius:12px;background:#fff;display:none}',
      '#zfDuePanel[data-open]{display:block}',
      '.zf-due-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}',
      '.zf-due-head h3{margin:0;font-size:14px}',
      '.zf-due-head .text-link{margin-left:auto}',
      '#zfDueSummary{font-size:12.5px;opacity:.7}',
      '#zfDueList{margin-top:10px}',
      '.zf-due-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:7px 0;border-bottom:1px dashed var(--line,#e6e2dc)}',
      '.zf-due-title{border:0;background:none;padding:0;font-size:13px;font-weight:600;cursor:pointer;text-align:left;color:inherit;font-family:inherit}',
      '.zf-due-title:hover{text-decoration:underline}',
      '.zf-due-meta{font-size:12px;opacity:.65}',
      '.zf-due-tag{font-size:11.5px;padding:1px 8px;border-radius:9px;border:1px solid currentColor;margin-left:auto}',
      '.zf-due-tag.overdue{color:#b42318}',
      '@media (max-width:767px){.zf-rv-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.zf-rv-actions .btn{flex:1 1 44%}}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);
  }

  /* ---------- 节点页复习面板（编辑区可选字段的只读展示 + 复习动作入口） ---------- */
  function zf36Cell(label, key) {
    var c = zf36El('div', 'zf-rv-cell');
    c.appendChild(zf36El('em', null, label));
    var v = zf36El('b', null, '—');
    v.setAttribute('data-zf-rv-' + key, '1');
    c.appendChild(v);
    return c;
  }

  function zoB36Build(nodeId) {
    var old = q('#zfReviewPanel');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var anchor = q('#page-knowledge #block-original');
    var parent = (anchor && anchor.parentNode) || q('#page-knowledge .node-main');
    if (!parent) return null;

    var sec = zf36El('section', 'panel zf-review-panel');
    sec.id = 'zfReviewPanel';
    sec.setAttribute('data-zf-review-panel', '1');
    sec.setAttribute('data-zf-rv-node', String(nodeId));

    var head = zf36El('div', 'zf-rv-head');
    head.appendChild(zf36El('h2', null, '复习'));
    head.appendChild(zf36El('small', null, '固定阶梯 1 / 3 / 7 / 15 / 30 天 · 档位只由复习结果调整，不可手改'));
    var badge = zf36El('span', 'badge outline', '第 1 档');
    badge.setAttribute('data-zf-rv-stage-badge', '1');
    head.appendChild(badge);
    var go = zf36El('button', 'text-link', '到期清单 →');
    go.type = 'button'; go.setAttribute('data-zf-rv', 'due');
    head.appendChild(go);
    sec.appendChild(head);

    var grid = zf36El('div', 'zf-rv-grid');
    grid.appendChild(zf36Cell('当前档位', 'stage'));
    grid.appendChild(zf36Cell('下次到期', 'due'));
    grid.appendChild(zf36Cell('上次复习', 'last'));
    grid.appendChild(zf36Cell('累计复习', 'count'));
    grid.appendChild(zf36Cell('答错次数', 'lapse'));
    grid.appendChild(zf36Cell('复习状态', 'state'));
    sec.appendChild(grid);

    var act = zf36El('div', 'zf-rv-actions');
    [['ok', '记得（+1 档）'], ['fuzzy', '有点模糊（不变）'], ['fail', '忘了（−1 档）'], ['skipped', '跳过（全不变）']].forEach(function (p) {
      var b = zf36El('button', 'btn btn-sm', p[1]);
      b.type = 'button';
      b.setAttribute('data-zf-rv', p[0]);
      b.setAttribute('data-zf-rv-node', String(nodeId));
      act.appendChild(b);
    });
    sec.appendChild(act);

    var sub = zf36El('div', 'zf-rv-sub');
    var enq = zf36El('button', 'text-link', '加入复习队列（今天到期）');
    enq.type = 'button';
    enq.setAttribute('data-zf-rv', 'enqueue');
    enq.setAttribute('data-zf-rv-node', String(nodeId));
    sub.appendChild(enq);
    var pb = zf36El('button', 'text-link', '暂停复习');
    pb.type = 'button';
    pb.setAttribute('data-zf-rv', 'pause');
    pb.setAttribute('data-zf-rv-node', String(nodeId));
    sub.appendChild(pb);
    sec.appendChild(sub);

    var hint = zf36El('p', 'zf-rv-hint', '');
    hint.setAttribute('data-zf-rv-hint', '1');
    sec.appendChild(hint);

    var lh = zf36El('div', 'zf-rv-log-head');
    lh.appendChild(zf36El('h3', null, '复习记录'));
    var cnt = zf36El('span', 'badge outline', '—');
    cnt.setAttribute('data-zf-rv-log-count', '1');
    lh.appendChild(cnt);
    sec.appendChild(lh);
    var log = zf36El('div', 'zf-rv-log', '读取中…');
    log.setAttribute('data-zf-rv-log', '1');
    sec.appendChild(log);

    parent.insertBefore(sec, anchor || q('.node-pagination', parent) || null);
    ZO_B36.panelNode = String(nodeId);
    return sec;
  }

  function zoB36Paint(n) {
    var sec = q('#zfReviewPanel');
    if (!sec || !n) return;
    var st = zoB36Stage(n);
    var badge = q('[data-zf-rv-stage-badge]', sec);
    if (badge) badge.textContent = '第 ' + st + ' 档';
    var f = function (k, v) { var e = q('[data-zf-rv-' + k + ']', sec); if (e) e.textContent = v; };
    f('stage', zoB36StageText(st));
    f('due', zoB36DueText(n));
    f('last', zoB36Day(n.last_reviewed_at) || '—');
    f('count', zoB36Num(n.review_count) + ' 次');
    f('lapse', zoB36Num(n.lapse_count) + ' 次');
    var enqueued = !!zoB36Day(n.next_review_at);
    f('state', n.review_paused ? '已暂停（不进到期清单）' : (enqueued ? '在复习队列' : '未入队'));
    var paused = !!n.review_paused;
    var enq = q('[data-zf-rv="enqueue"]', sec);
    if (enq) enq.style.display = (enqueued && !paused) ? 'none' : '';
    var pb = q('[data-zf-rv="pause"]', sec) || q('[data-zf-rv="resume"]', sec);
    if (pb) {
      pb.setAttribute('data-zf-rv', paused ? 'resume' : 'pause');
      pb.textContent = paused ? '恢复复习（到期日置今天）' : '暂停复习';
    }
    qa('[data-zf-rv="ok"], [data-zf-rv="fuzzy"], [data-zf-rv="fail"], [data-zf-rv="skipped"]', sec).forEach(function (b) {
      b.disabled = paused;
      b.title = paused ? '已暂停复习，先恢复后再记录' : '';
    });
    var hint = q('[data-zf-rv-hint]', sec);
    if (hint) hint.textContent = paused ? '已暂停复习：恢复前不能记录记得 / 模糊 / 忘了（恢复后到期日置为今天）。' : '';
  }

  function zoB36Log(nodeId) {
    var seq = ++ZO_B36.logSeq;
    var host0 = q('#zfReviewPanel [data-zf-rv-log]');
    if (host0) host0.textContent = '读取中…';
    return Promise.resolve(API.reviewLog(nodeId, 10)).then(function (rows) {
      if (seq !== ZO_B36.logSeq) return;
      if (String(current.nodeId) !== String(nodeId)) return;
      var host = q('#zfReviewPanel [data-zf-rv-log]');
      if (!host) return;
      var list = (rows && rows.length) ? rows.slice() : [];
      host.innerHTML = '';
      var cnt = q('#zfReviewPanel [data-zf-rv-log-count]');
      if (cnt) cnt.textContent = list.length + ' 条';
      if (!list.length) {
        host.appendChild(zf36El('p', 'zf-rv-empty', '还没有复习记录。点上面的「记得 / 有点模糊 / 忘了」即写入一条。'));
        return;
      }
      list.forEach(function (r) {
        var row = zf36El('div', 'zf-rv-log-row');
        row.setAttribute('data-zf-rv-log-row', '1');
        row.appendChild(zf36El('span', 'zf-rv-log-date', zoB36Day(r.reviewed_at) || '—'));
        var lab = zf36El('span', 'zf-rv-log-result', r.result_label || (ZO_B36_RESULT[r.result] || r.result || '—'));
        lab.setAttribute('data-zf-rv-result', String(r.result || ''));
        row.appendChild(lab);
        row.appendChild(zf36El('span', 'zf-rv-log-stage', '档位 ' + zoB36Num(r.stage_before) + ' → ' + zoB36Num(r.stage_after)));
        row.appendChild(zf36El('span', 'zf-rv-log-interval', '间隔 ' + zoB36Num(r.interval_days) + ' 天'));
        row.appendChild(zf36El('span', 'zf-rv-log-due', '原到期 ' + (zoB36Day(r.due_at) || '—')));
        host.appendChild(row);
      });
    }).catch(function (e) {
      if (seq !== ZO_B36.logSeq) return;
      var host = q('#zfReviewPanel [data-zf-rv-log]');
      if (!host) return;
      var cnt = q('#zfReviewPanel [data-zf-rv-log-count]');
      if (cnt) cnt.textContent = '—';
      host.textContent = zoB36ErrText(e, '复习记录');
    });
  }

  function zoB36NodePanel(nodeId) {
    var n = nodeById(nodeId);
    if (!n) return;
    var sec = q('#zfReviewPanel');
    if (!sec || sec.getAttribute('data-zf-rv-node') !== String(nodeId)) {
      sec = zoB36Build(nodeId);
      if (!sec) return;
      zoB36Log(nodeId);
    }
    zoB36Paint(n);
    if (Date.now() - ZO_B36.dueAt > 5000) zoB36DueRefresh();
  }

  /* ---------- 复习动作：写入唯一入口 fn_review_add（幂等键每次点击新生成） ---------- */
  function zoB36Apply(nodeId, r) {
    if (!r) return;
    var n = nodeById(nodeId);
    if (n) {
      if (r.stage != null) n.review_stage = r.stage;
      if (r.nextReviewAt !== undefined) n.next_review_at = r.nextReviewAt;
      if (r.lastReviewedAt !== undefined) n.last_reviewed_at = r.lastReviewedAt;
      if (r.reviewCount !== undefined) n.review_count = r.reviewCount;
      if (r.lapseCount !== undefined) n.lapse_count = r.lapseCount;
      if (r.reviewPaused !== undefined) n.review_paused = r.reviewPaused;
    }
    if (String(current.nodeId) === String(nodeId)) zoB36Paint(nodeById(nodeId));
  }

  function zoB36DoReview(action, nodeId) {
    if (!nodeId || !action) return;
    if (ZO_B36.busy) { toast('上一条复习还在写入，请稍候'); return; }
    ZO_B36.busy = true;
    var key = zoB36NewKey();
    Promise.resolve(API.reviewAdd(nodeId, action, key)).then(function (r) {
      ZO_B36.busy = false;
      zoB36Apply(nodeId, r);
      var msg;
      if (action === 'pause') msg = '已暂停复习（不进到期清单，记录不写日志）';
      else if (action === 'resume') msg = '已恢复复习，到期日置今天';
      else if (action === 'enqueue') msg = '已加入复习队列，今天到期';
      else msg = (ZO_B36_RESULT[action] || action) + '：档位 ' + zoB36Num(r && r.stageBefore) + ' → ' + zoB36Num(r && r.stage) +
        '，下次 ' + (zoB36Day(r && r.nextReviewAt) || '—') + '（间隔 ' + zoB36Num(r && r.intervalDays) + ' 天）';
      toast(msg + (r && r.duplicate ? '；重复提交已回放，不会连升两档' : ''));
      zoB36Log(nodeId);
      zoB36DueRefresh(true);
    }).catch(function (e) {
      ZO_B36.busy = false;
      toast(zoB36ErrText(e, '复习'));
    });
  }

  /* ---------- 到期清单：chip 常驻搜索页筛选条，面板列出逾期排序明细 ---------- */
  function zoB36DueChip() { return q('#zfDueChip'); }

  function zoB36DueMount() {
    var filters = q('#page-search .search-filters');
    if (filters && !q('#zfDueChip')) {
      var chip = zf36El('button', 'chip', '');
      chip.type = 'button';
      chip.id = 'zfDueChip';
      chip.setAttribute('data-zf-rv', 'due');
      chip.setAttribute('aria-label', '打开到期复习清单');
      chip.appendChild(zf36El('span', null, '到期复习'));
      var num = zf36El('b', 'zf-due-chip-num', '0');
      chip.appendChild(num);
      filters.appendChild(chip);
    }
    var summary = q('#page-search .search-summary');
    if (summary && !q('#zfDuePanel')) {
      var panel = zf36El('div', '', '');
      panel.id = 'zfDuePanel';
      panel.setAttribute('role', 'region');
      panel.setAttribute('aria-label', '到期复习清单');
      var head = zf36El('div', 'zf-due-head');
      head.appendChild(zf36El('h3', null, '到期复习清单'));
      var sum = zf36El('span', '', '读取中…');
      sum.id = 'zfDueSummary';
      head.appendChild(sum);
      var rf = zf36El('button', 'text-link', '刷新');
      rf.type = 'button'; rf.setAttribute('data-zf-due-refresh', '1');
      head.appendChild(rf);
      var cl = zf36El('button', 'text-link', '收起');
      cl.type = 'button'; cl.setAttribute('data-zf-due-close', '1');
      head.appendChild(cl);
      panel.appendChild(head);
      var list = zf36El('div', '', '');
      list.id = 'zfDueList';
      list.textContent = '读取中…';
      panel.appendChild(list);
      summary.parentNode.insertBefore(panel, summary.nextSibling);
    }
  }

  function zoB36DueToggle(open) {
    zoB36DueMount();
    var panel = q('#zfDuePanel');
    if (!panel) return;
    var next = (open === undefined) ? !panel.hasAttribute('data-open') : !!open;
    if (next) { panel.setAttribute('data-open', '1'); zoB36DueRefresh(true); }
    else panel.removeAttribute('data-open');
    var chip = zoB36DueChip();
    if (chip) chip.classList.toggle('active', next || zoB36Num(chip.getAttribute('data-zf-due-total')) > 0);
  }

  function zoB36DuePaint(r) {
    var items = (r && r.items) || [];
    var total = (r && r.total != null) ? zoB36Num(r.total) : items.length;
    var today = zoB36Day(r && r.today) || zoB36Today();
    var chip = zoB36DueChip();
    if (chip) {
      var num = q('.zf-due-chip-num', chip);
      if (num) num.textContent = String(total);
      chip.setAttribute('data-zf-due-total', String(total));
      chip.title = total ? ('到期复习 ' + total + ' 条') : '今天没有到期复习';
    }
    var sum = q('#zfDueSummary');
    if (sum) {
      var nx = zoB36Day(r && r.nextDueAt);
      sum.textContent = '共 ' + total + ' 条到期（本次展示 ' + items.length + ' 条）' +
        (nx ? ' · 下一次到期 ' + nx : ' · 队列里没有更晚的到期项');
    }
    var host = q('#zfDueList');
    if (!host) return;
    host.innerHTML = '';
    if (!items.length) {
      host.appendChild(zf36El('p', 'zf-rv-empty',
        '今天没有到期复习。' + (zoB36Day(r && r.nextDueAt) ? ('下一次到期：' + zoB36Day(r.nextDueAt)) : '尚未有节点进入复习队列。')));
      return;
    }
    /* 服务端已按 next_review_at / stage / id 排序；前端再稳一遍，确保「越逾期越靠前」不被渲染顺序打乱 */
    var sorted = items.slice().sort(function (a, b) {
      var da = zoB36Day(a && a.nextReviewAt) || '9999-99-99';
      var db = zoB36Day(b && b.nextReviewAt) || '9999-99-99';
      if (da !== db) return da < db ? -1 : 1;
      var sa = zoB36Num(a && a.stage) || 1, sb = zoB36Num(b && b.stage) || 1;
      if (sa !== sb) return sa - sb;
      return String(a && a.nodeId || '').localeCompare(String(b && b.nodeId || ''));
    });
    sorted.forEach(function (it) {
      var od = (it && it.overdueDays != null) ? zoB36Num(it.overdueDays) : zoB36DayDiff(today, it && it.nextReviewAt);
      if (od === null) od = 0;
      var row = zf36El('div', 'zf-due-row');
      row.setAttribute('data-zf-due-row', String(it.nodeId));
      row.setAttribute('data-zf-due-overdue', String(od));
      var t = zf36El('button', 'zf-due-title', (it.number ? it.number + ' ' : '') + (it.title || '未命名节点'));
      t.type = 'button';
      t.setAttribute('data-zf-rv-node-open', String(it.nodeId));
      row.appendChild(t);
      row.appendChild(zf36El('span', 'zf-due-meta',
        (it.moduleName || '—') + ' · 第 ' + zoB36Stage({ review_stage: it.stage }) + ' 档 · 累计 ' + zoB36Num(it.reviewCount) + ' 次'));
      row.appendChild(zf36El('span', 'zf-due-tag' + (od > 0 ? ' overdue' : ''),
        od > 0 ? ('逾期 ' + od + ' 天') : (od === 0 ? '今天到期' : ('还有 ' + (-od) + ' 天'))));
      host.appendChild(row);
    });
  }

  function zoB36DueRefresh(force) {
    if (!force && Date.now() - ZO_B36.dueAt < 5000) return Promise.resolve();
    if (ZO_B36.dueBusy) return Promise.resolve();
    ZO_B36.dueBusy = true;
    return Promise.resolve(API.reviewDue(20)).then(function (r) {
      ZO_B36.dueBusy = false;
      ZO_B36.dueAt = Date.now();
      zoB36DuePaint(r);
    }).catch(function (e) {
      ZO_B36.dueBusy = false;
      ZO_B36.dueAt = 0;
      var sum = q('#zfDueSummary');
      if (sum) sum.textContent = zoB36ErrText(e, '到期清单') || '未登录';
      var list = q('#zfDueList');
      if (list && !zoB36ErrText(e, '到期清单')) return;
      var chip = zoB36DueChip();
      if (chip) { var b = q('.zf-due-chip-num', chip); if (b) b.textContent = '—'; }
    });
  }

  function zoB36Init() {
    try { zoB36Style(); } catch (e) { console.error(e); }
    DELEGATED.unshift(['[data-zf-rv-node-open]', function (el) {
      var id = el.getAttribute('data-zf-rv-node-open');
      if (q('#zfDuePanel')) zoB36DueToggle(false);
      openNode(id);
    }]);
    DELEGATED.unshift(['[data-zf-due-refresh]', function () { zoB36DueRefresh(true); }]);
    DELEGATED.unshift(['[data-zf-due-close]', function () { zoB36DueToggle(false); }]);
    DELEGATED.unshift(['[data-zf-rv]', function (el) {
      var a = el.getAttribute('data-zf-rv');
      if (a === 'due') { zoB36DueToggle(); return; }
      zoB36DoReview(a, el.getAttribute('data-zf-rv-node') || current.nodeId);
    }]);
    try { zoB36DueMount(); } catch (e) { console.error(e); }
    var U = window.ZF_UI;
    if (U && U.navigate) {
      var prevNav = U.navigate.bind(U);
      U.navigate = function (route) {
        prevNav(route);
        if (route === 'search') { try { zoB36DueMount(); zoB36DueRefresh(); } catch (e) { console.error(e); } }
      };
    }
    setTimeout(function () { try { zoB36DueRefresh(true); } catch (e) { console.error(e); } }, 1200);
  }

  /* ================= 批次四十一：M7 面试库（V1~V4 + 五弹窗 + BUG-135） ================= */
/* ================= 模块七（M7）面试复盘与问答库 · 前端（运行时注入）
   红线：index.html 字节冻结（289,862 B / d61e0c21…），全部界面由本段代码注入；
        读只走 v_interview_* 视图与 fn_interview_search / fn_interview_compare；
        写只走 fn_interview_*；不写 blocks、不占 A1 编号、场次与问题都不进 nodes。
   F02：页面与导出不出现评分 / 评级 / 通过率 / 得分 / 练习计划 一类口径。 */
var ZO_M7 = {
  loaded: false, err: null, errCode: '', sessions: [], trash: [], session: null, questions: [],
  question: null, rels: [], answers: null, view: { kind: 'list', id: null, tag: null },
  intent: null, filters: { company: '', time: 'all', from: '', to: '', result: [], kw: '' },
  cmp: null, cmpStdVer: {}, search: null, expanded: {}, busy: false, confirmDel: null
};

function m7e(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function m7pad(n) { return n < 10 ? '0' + n : '' + n; }
function m7date(iso) {
  if (!iso) return '';
  var d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.getFullYear() + '-' + m7pad(d.getMonth() + 1) + '-' + m7pad(d.getDate());
}
function m7dt(iso) {
  if (!iso) return '';
  var d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso).slice(0, 16);
  return m7date(iso) + ' ' + m7pad(d.getHours()) + ':' + m7pad(d.getMinutes());
}
function m7nowLocal() {
  var d = new Date();
  return d.getFullYear() + '-' + m7pad(d.getMonth() + 1) + '-' + m7pad(d.getDate()) + 'T' + m7pad(d.getHours()) + ':' + m7pad(d.getMinutes());
}
/* datetime-local 取到的是「浏览器本地时区的墙钟时间」，必须按本地解释后转成带 Z 的 UTC 瞬时再落库；
   直接原样传给 timestamptz 会被当字面 UTC，回显时按本地渲染就是固定 +8h（BUG-225） */
function m7LocalToUtcIso(s) {
  if (!s) return '';
  var t = String(s).trim();
  if (!t) return '';
  var d = new Date(t.length === 16 ? t + ':00' : t);
  if (isNaN(d.getTime())) return t;
  return d.toISOString();
}
function m7month(iso) { var s = m7date(iso); return s ? s.slice(0, 7) : '未填时间'; }
function m7left(deletedAt) {
  if (!deletedAt) return 0;
  var ms = Date.now() - new Date(deletedAt).getTime();
  if (isNaN(ms)) return 0;
  var left = 30 - Math.floor(ms / 86400000);
  return left > 0 ? left : 0;
}
function m7el(tag, cls, text) {
  var el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}
function m7host(sel) { return typeof sel === 'string' ? q(sel) : sel; }

/* ---------- 样式（仅注入，不改静态页） ---------- */
function m7Style() {
  if (q('#zfM7Style')) return;
  var st = document.createElement('style');
  st.id = 'zfM7Style';
  st.textContent = [
    /* 首页卡片 */
    'body #zoIvHomeCard{display:flex;align-items:center;gap:18px;flex-wrap:wrap;margin:14px 0 0;padding:14px 16px;border:1px solid var(--line,#e3e6df);border-radius:14px;background:var(--surface,#fffefa);cursor:pointer}',
    'body #zoIvHomeCard:hover{border-color:var(--green,#1f6b4f)}',
    'body #zoIvHomeCard .zf-iv-hc-head{flex:1 1 240px;min-width:0}',
    'body #zoIvHomeCard .zf-iv-hc-head h3{margin:2px 0 0;font-size:14px;color:var(--text,#20302a)}',
    'body #zoIvHomeCard .zf-iv-hc-head small{display:block;margin-top:4px;color:var(--muted,#7b8781);font-size:11.5px;line-height:1.5}',
    'body #zoIvHomeCard .zf-iv-hc-nums{display:flex;gap:10px;flex-wrap:wrap}',
    'body #zoIvHomeCard .zf-iv-hc-num{min-width:76px;padding:6px 10px;border-radius:10px;background:var(--surface-2,#f8f8f3);text-align:center}',
    'body #zoIvHomeCard .zf-iv-hc-num b{display:block;font-size:19px;line-height:1.2;color:var(--text,#20302a);font-variant-numeric:tabular-nums}',
    'body #zoIvHomeCard .zf-iv-hc-num span{font-size:11px;color:var(--muted,#7b8781)}',
    /* 通用 */
    'body .zf-iv-wrap{display:flex;flex-direction:column;gap:16px}',
    'body .zf-iv-toolbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center}',
    'body .zf-iv-toolbar select,body .zf-iv-toolbar input[type="date"]{height:34px;padding:0 8px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface,#fffefa);color:var(--text,#20302a);font:inherit;font-size:12px}',
    'body .zf-iv-search{display:flex;gap:6px;flex:1 1 220px;min-width:0}',
    'body .zf-iv-search input{flex:1 1 auto;min-width:0;height:34px;padding:0 10px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface,#fffefa);color:var(--text,#20302a);font:inherit;font-size:12.5px}',
    /* 批次78 F08：筛选结果计数（只读，右侧） */
    'body .zf-iv-count{flex:0 0 auto;white-space:nowrap;font-size:12px;color:var(--muted,#7b8781)}',
    '@media (max-width:480px){body .zf-iv-grid2{grid-template-columns:1fr !important}}',
    'body .zf-iv-grid2 .zf-iv-field{min-width:0}',
    'body .zf-iv-grid2 select,body .zf-iv-grid2 input{max-width:100%;min-width:0}',
    'body .zf-iv-chip{display:inline-flex;align-items:center;min-height:34px;padding:0 11px;border:1px solid var(--line,#e3e6df);border-radius:999px;background:var(--surface,#fffefa);color:var(--text-2,#42524c);font:inherit;font-size:12px;cursor:pointer}',
    'body .zf-iv-chip.on{border-color:var(--green,#1f6b4f);background:var(--green-soft,#e8f0eb);color:var(--green,#1f6b4f)}',
    'body .zf-iv-badge{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;background:var(--surface-2,#f8f8f3);border:1px solid var(--line,#e3e6df);color:var(--text-2,#42524c);font-size:11px;line-height:1.7;white-space:nowrap}',
    'body .zf-iv-badge.green{background:var(--green-soft,#e8f0eb);border-color:var(--green,#1f6b4f);color:var(--green,#1f6b4f)}',
    'body .zf-iv-badge.amber{background:rgba(214,158,46,.12);border-color:rgba(214,158,46,.35);color:#8a5b00}',
    'body .zf-iv-badge.blue{background:rgba(46,110,190,.1);border-color:rgba(46,110,190,.3);color:#215a9c}',
    'body .zf-iv-badge.red{background:rgba(180,35,24,.08);border-color:rgba(180,35,24,.25);color:#a4221a}',
    'body .zf-iv-empty{padding:22px;border:1px dashed var(--line,#e3e6df);border-radius:12px;text-align:center;color:var(--muted,#7b8781);font-size:12.5px;line-height:1.9}',
    'body .zf-iv-empty strong{display:block;color:var(--text,#20302a);font-size:13.5px;margin-bottom:4px}',
    'body .zf-iv-empty .zf-iv-link{display:inline-block;margin-top:6px;color:var(--green,#1f6b4f);text-decoration:underline;cursor:pointer;font-size:12.5px}',
    /* V1 列表：桌面六列 */
    'body .zf-iv-group{margin-top:6px}',
    'body .zf-iv-grouphead{display:flex;align-items:center;gap:8px;padding:6px 2px;color:var(--muted,#7b8781);font-size:11.5px}',
    'body .zf-iv-grouphead b{color:var(--text-2,#42524c);font-size:12px}',
    'body .zf-iv-listhead{display:grid;grid-template-columns:minmax(0,1.5fr) .6fr .9fr .7fr .8fr minmax(0,1.1fr);gap:10px;padding:8px 12px;border-bottom:1px solid var(--line,#e3e6df);color:var(--muted,#7b8781);font-size:11px}',
    'body .zf-iv-row{display:grid;grid-template-columns:minmax(0,1.5fr) .6fr .9fr .7fr .8fr minmax(0,1.1fr);gap:10px;align-items:center;padding:11px 12px;border:1px solid var(--line,#e3e6df);border-radius:12px;background:var(--surface,#fffefa);margin-top:8px;cursor:pointer;min-height:52px}',
    'body .zf-iv-row:hover{border-color:var(--green,#1f6b4f)}',
    'body .zf-iv-row .zf-iv-main{min-width:0}',
    'body .zf-iv-row .zf-iv-main strong{display:block;font-size:13.5px;color:var(--text,#20302a);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    'body .zf-iv-row .zf-iv-main small{display:block;margin-top:2px;color:var(--muted,#7b8781);font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    'body .zf-iv-row .zf-iv-cell{font-size:12px;color:var(--text-2,#42524c);min-width:0}',
    'body .zf-iv-row .zf-iv-cell small{display:block;color:var(--muted,#7b8781);font-size:10.5px}',
    'body .zf-iv-row .zf-iv-tags{display:flex;gap:4px;flex-wrap:wrap;margin-top:3px}',
    'body .zf-iv-row .zf-iv-tags .zf-iv-badge{font-size:10px;padding:0 6px}',
    /* V2 / V3 通用块 */
    'body .zf-iv-detail{display:flex;flex-direction:column;gap:14px}',
    'body .zf-iv-crumb{display:flex;align-items:center;gap:8px;flex-wrap:wrap;color:var(--muted,#7b8781);font-size:12px}',
    'body .zf-iv-crumb .zf-iv-link{color:var(--green,#1f6b4f);cursor:pointer;text-decoration:underline}',
    'body .zf-iv-sec{border:1px solid var(--line,#e3e6df);border-radius:14px;background:var(--surface,#fffefa);padding:14px 16px}',
    'body .zf-iv-sec h3{margin:0 0 10px;font-size:13px;color:var(--text,#20302a);display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
    'body .zf-iv-sec h3 .zf-iv-badge{font-weight:400}',
    'body .zf-iv-kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}',
    'body .zf-iv-kv > div{min-width:0}',
    'body .zf-iv-kv span{display:block;color:var(--muted,#7b8781);font-size:11px}',
    'body .zf-iv-kv b{display:block;margin-top:2px;font-size:12.5px;color:var(--text,#20302a);font-weight:600;overflow-wrap:anywhere}',
    'body .zf-iv-kv b.muted{color:var(--muted,#9aa39d);font-weight:400}',
    'body .zf-iv-review{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px}',
    'body .zf-iv-review .zf-iv-card{border:1px solid var(--line,#e3e6df);border-radius:11px;padding:10px 12px;background:var(--surface-2,#f8f8f3)}',
    'body .zf-iv-review .zf-iv-card span{display:block;color:var(--muted,#7b8781);font-size:11px;margin-bottom:4px}',
    'body .zf-iv-review .zf-iv-card p{margin:0;font-size:12.5px;line-height:1.75;color:var(--text-2,#42524c);overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}',
    'body .zf-iv-review .zf-iv-card p.open{-webkit-line-clamp:unset;display:block}',
    'body .zf-iv-review .zf-iv-card .zf-iv-more{margin-top:6px;font-size:11px;color:var(--green,#1f6b4f);cursor:pointer}',
    'body .zf-iv-qlist{display:flex;flex-direction:column;gap:8px}',
    'body .zf-iv-qrow{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid var(--line,#e3e6df);border-radius:11px;background:var(--surface,#fffefa);min-height:48px}',
    'body .zf-iv-qrow .zf-iv-seq{flex:0 0 34px;height:34px;border-radius:9px;background:var(--surface-2,#f8f8f3);display:grid;place-items:center;font-size:12px;color:var(--text-2,#42524c);cursor:pointer}',
    'body .zf-iv-qrow .zf-iv-qmain{flex:1 1 auto;min-width:0}',
    'body .zf-iv-qrow .zf-iv-qmain p{margin:0;font-size:12.5px;line-height:1.7;color:var(--text,#20302a);overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;cursor:pointer}',
    'body .zf-iv-qrow .zf-iv-qmain .zf-iv-tags{display:flex;gap:4px;flex-wrap:wrap;margin-top:4px}',
    'body .zf-iv-qrow .zf-iv-qacts{display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end}',
    'body .zf-iv-ans{border:1px solid var(--line,#e3e6df);border-radius:11px;padding:10px 12px;background:var(--surface-2,#f8f8f3);margin-bottom:8px}',
    'body .zf-iv-ans .zf-iv-anshead{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px}',
    'body .zf-iv-ans .zf-iv-anshead b{font-size:12.5px;color:var(--text,#20302a)}',
    'body .zf-iv-ans .zf-iv-anshead .zf-iv-star{color:#b8860b;font-weight:700}',
    'body .zf-iv-ans .zf-iv-ansbody{font-size:12.5px;line-height:1.8;color:var(--text-2,#42524c);white-space:pre-wrap;overflow-wrap:anywhere}',
    'body .zf-iv-ans .zf-iv-ansbody.muted{color:var(--muted,#9aa39d)}',
    'body .zf-iv-seg{display:inline-flex;border:1px solid var(--line,#e3e6df);border-radius:999px;overflow:hidden}',
    'body .zf-iv-seg button{min-height:36px;padding:0 14px;border:0;background:transparent;color:var(--text-2,#42524c);font:inherit;font-size:12px;cursor:pointer}',
    'body .zf-iv-seg button.on{background:var(--green,#1f6b4f);color:#fff}',
    'body .zf-iv-relgroup{border:1px dashed var(--line,#e3e6df);border-radius:11px;padding:9px 11px;margin-top:8px}',
    'body .zf-iv-relgroup .zf-iv-relhead{display:flex;align-items:center;gap:8px;color:var(--muted,#7b8781);font-size:11.5px}',
    'body .zf-iv-relgroup .zf-iv-rellist{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}',
    'body .zf-iv-relitem{display:inline-flex;align-items:center;gap:6px;padding:4px 9px;border:1px solid var(--line,#e3e6df);border-radius:999px;background:var(--surface,#fffefa);font-size:11.5px;color:var(--text-2,#42524c)}',
    /* V4 对比 */
    'body .zf-iv-cols{display:flex;gap:10px;overflow-x:auto;padding-bottom:6px}',
    'body .zf-iv-col{flex:0 0 min(280px,33vw);min-width:220px;border:1px solid var(--line,#e3e6df);border-radius:12px;background:var(--surface,#fffefa);padding:10px}',
    'body .zf-iv-col h4{margin:0;font-size:12.5px;color:var(--text,#20302a)}',
    'body .zf-iv-col small{display:block;color:var(--muted,#7b8781);font-size:10.5px;margin-top:2px}',
    'body .zf-iv-col .zf-iv-citem{border-top:1px solid var(--line,#e3e6df);margin-top:8px;padding-top:8px}',
    'body .zf-iv-col .zf-iv-citem .zf-iv-badge{font-size:10px}',
    'body .zf-iv-col .zf-iv-citem p{margin:3px 0 0;font-size:11.5px;line-height:1.7;color:var(--text-2,#42524c);white-space:pre-wrap;overflow-wrap:anywhere}',
    'body .zf-iv-tl{display:flex;flex-direction:column;gap:10px}',
    'body .zf-iv-tl .zf-iv-tlitem{border-left:3px solid var(--green,#1f6b4f);padding-left:12px}',
    /* 弹窗 */
    'body .zf-iv-modal .modal{width:min(560px,calc(100vw - 24px))}',
    'body .zf-iv-modal .zf-iv-field{margin-bottom:10px}',
    'body .zf-iv-modal .zf-iv-field > span{display:block;font-size:11.5px;color:var(--muted,#7b8781);margin-bottom:4px}',
    'body .zf-iv-modal .zf-iv-field input,body .zf-iv-modal .zf-iv-field select,body .zf-iv-modal .zf-iv-field textarea{width:100%;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface,#fffefa);color:var(--text,#20302a);font:inherit;font-size:12.5px;padding:8px 10px}',
    'body .zf-iv-modal .zf-iv-field textarea{min-height:72px;resize:vertical}',
    'body .zf-iv-modal .zf-iv-grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px}',
    'body .zf-iv-modal .zf-iv-err{display:block;min-height:16px;color:var(--red,#b42318);font-size:11.5px;margin-top:2px}',
    'body .zf-iv-modal .zf-iv-formhint{margin:0;color:var(--muted,#7b8781);font-size:11px;line-height:1.6}',
    /* ≤390px：列表两行堆叠、详情单列、页面级不横滚 */
    '@media (max-width:430px){',
    'body .zf-iv-listhead{display:none}',
    'body .zf-iv-row{grid-template-columns:1fr auto;grid-template-areas:"main badge" "meta meta";gap:6px 8px}',
    'body .zf-iv-row .zf-iv-main{grid-area:main}',
    'body .zf-iv-row .zf-iv-tags{grid-area:badge;justify-content:flex-end;margin-top:0}',
    'body .zf-iv-row .zf-iv-cell{display:none}',
    'body .zf-iv-row .zf-iv-meta{grid-area:meta;display:flex;gap:6px;flex-wrap:wrap;align-items:center}',
    'body .zf-iv-row .zf-iv-desk{display:none}',
    'body .zf-iv-kv{grid-template-columns:1fr 1fr}',
    'body .zf-iv-col{flex-basis:82vw;min-width:0}',
    'body .zf-iv-modal .zf-iv-grid2{grid-template-columns:1fr}',
    'body .zf-iv-sec{padding:12px}',
    '}',
    '@media (min-width:431px){',
    'body .zf-iv-row .zf-iv-meta{display:none}',
    '}'
  ].join('\n');
  (document.head || document.documentElement).appendChild(st);
}

/* ---------- 数据装载（只读视图） ---------- */
function m7Load(force) {
  if (ZO_M7.loaded && !force) return Promise.resolve();
  return Promise.all([API.ivSessions(), API.ivSessionsTrash()]).then(function (r) {
    ZO_M7.sessions = r[0] || [];
    ZO_M7.trash = r[1] || [];
    ZO_M7.loaded = true;
    ZO_M7.err = null;
    ZO_M7.errCode = '';
    m7HomePaint();
  }).catch(function (e) {
    ZO_M7.err = (e && e.message) ? e.message : String(e || '面试库读取失败');
    ZO_M7.errCode = (e && (e.code || (e.body && e.body.code) || e.status)) ? String(e.code || (e.body && e.body.code) || e.status) : '';
    ZO_M7.sessions = []; ZO_M7.trash = []; ZO_M7.loaded = true;
    m7HomePaint();
    throw e;
  });
}

/* 批次78：锁屏期 m7Load 失败留下的「尚未登录」是陈旧错误——登录后必须允许重拉
   （KM 12-12 实测：已登录仍显示「尚未登录（需先执行 SQL #14…）」，根因即此） */
function m7AuthStale() {
  if (!ZO_M7.err) return false;
  var s = null;
  try { s = (API.session && API.session()) || null; } catch (e) { s = null; }
  if (!s || !s.access_token) return false;
  return ZO_M7.errCode === 'unauthenticated' || /尚未登录|会话已失效|重新登录/.test(ZO_M7.err);
}
/* 批次78：读失败提示按错误码分类（授权已实测生效，不再一律指向 SQL #14） */
function m7ReadHint(e) {
  var msg = (e && e.message) ? e.message : (ZO_M7.err || '');
  /* sb.js 错误形态：err.status=HTTP 状态码，err.body=PostgREST JSON（42501/PGRST202 在 body.code） */
  var c = e ? String(e.code || (e.body && e.body.code) || e.status || '') : (ZO_M7.errCode || '');
  if (c === 'unauthenticated' || /尚未登录|会话已失效|重新登录/.test(msg)) return '登录状态未就绪，请重新登录后再试。';
  if (c === '42501') return '面试库视图或函数授权未生效（需管理员在产库执行授权 SQL）。';
  if (c === 'PGRST202' || c === 'PGRST205' || c === '404') return '面试库接口尚未部署到当前环境。';
  return '如持续失败，请截图记录并反馈。';
}

function m7HomePaint() {
  var s = ZO_M7.sessions || [];
  var qn = 0, ln = 0;
  s.forEach(function (x) { qn += Number(x.question_count || 0); ln += Number(x.linked_question_count || 0); });
  set(q('#zoIvHomeCard'), '#zoIvNumSessions', String(s.length));
  set(q('#zoIvHomeCard'), '#zoIvNumQuestions', String(qn));
  set(q('#zoIvHomeCard'), '#zoIvNumLinked', String(ln));
  var note = q('#zoIvHomeCard .zf-iv-hc-head small');
  if (note && ZO_M7.err) note.textContent = '面试库数据暂不可读：' + ZO_M7.err;
}

function m7HomeCard() {
  if (q('#zoIvHomeCard')) return;
  var grid = q('#page-dashboard .stats-grid');
  if (!grid || !grid.parentNode) return;
  var card = document.createElement('article');
  card.id = 'zoIvHomeCard';
  card.setAttribute('data-m7-act', 'open-list');
  card.innerHTML =
    '<div class="zf-iv-hc-head"><span class="eyebrow">INTERVIEW REVIEW</span>' +
    '<h3>面试复盘与问答库</h3><small>已关联问题数 = 已关联知识节点的题数</small></div>' +
    '<div class="zf-iv-hc-nums">' +
    '<div class="zf-iv-hc-num"><b id="zoIvNumSessions">—</b><span>场次数</span></div>' +
    '<div class="zf-iv-hc-num"><b id="zoIvNumQuestions">—</b><span>问题数</span></div>' +
    '<div class="zf-iv-hc-num"><b id="zoIvNumLinked">—</b><span>已关联问题数</span></div>' +
    '</div>';
  grid.parentNode.insertBefore(card, grid.nextSibling);
  m7HomePaint();
}


/* ---------- 页面壳：显示/隐藏冻结页占位 ---------- */
function m7Shell(which) {
  var page = q(which === 'q' ? '#page-question-detail' : '#page-interviews');
  if (!page) return null;
  var note = q('.position-note', page);
  if (note) note.hidden = true;
  page.classList.add('zf-iv-on');
  if (which === 'q') {
    var wrapQ = q('#zoIvQWrap');
    if (!wrapQ) {
      wrapQ = document.createElement('div');
      wrapQ.id = 'zoIvQWrap';
      wrapQ.className = 'zf-iv-detail';
      page.appendChild(wrapQ);
    }
    wrapQ.hidden = false;
    /* 静态页头的两个按钮语义由 V3 自己的分段控件承担，避免出现两套互相不联动的「设为标准答案」 */
    var acts = q('#page-question-detail .page-actions');
    if (acts) acts.hidden = true;
    return wrapQ;
  }
  var main = q('#interviewMain');
  if (main) main.hidden = false;
  var cmp = q('#answerComparePanel');
  if (cmp) cmp.hidden = true;
  return main;
}

/* ---------- V1 场次列表 ---------- */
function m7Filtered() {
  var f = ZO_M7.filters;
  var now = new Date();
  var from = null, to = null;
  if (f.time === 'month') { from = new Date(now.getFullYear(), now.getMonth(), 1); }
  else if (f.time === 'quarter') { from = new Date(now.getFullYear(), now.getMonth() - 2, 1); }
  else if (f.time === 'year') { from = new Date(now.getFullYear(), 0, 1); }
  else if (f.time === 'custom') {
    if (f.from) from = new Date(f.from + 'T00:00:00');
    if (f.to) to = new Date(f.to + 'T23:59:59');
  }
  return (ZO_M7.sessions || []).filter(function (s) {
    if (f.company && s.company !== f.company) return false;
    var at = s.happened_at ? new Date(s.happened_at) : null;
    if (from && (!at || at < from)) return false;
    if (to && (!at || at > to)) return false;
    if (f.result && f.result.length) {
      var key = String(s.result || '');
      if (f.result.indexOf(key || '(未填)') < 0) return false;
    }
    return true;
  });
}

function m7ProgressBadge(p) {
  var cls = p === '已关联' ? 'green' : (p === '已复盘' ? 'blue' : (p === '已删除' ? 'red' : 'amber'));
  return '<span class="zf-iv-badge ' + cls + '">' + m7e(p || '已记录') + '</span>';
}

function m7TagChips(tags) {
  if (!tags || !tags.length) return '';
  return '<div class="zf-iv-tags">' + tags.map(function (t) {
    return '<span class="zf-iv-badge">' + m7e(t && t.name != null ? t.name : t) + '</span>';
  }).join('') + '</div>';
}

function m7RenderList() {
  var host = m7Shell('interviews');
  if (!host) return;
  /* 批次78：陈旧「尚未登录」在登录后自动重拉（批次48 假空态守卫的姊妹守卫） */
  if (m7AuthStale()) { ZO_M7.loaded = false; ZO_M7.err = null; ZO_M7.errCode = ''; }
  /* QA 批次48（Medium·假空态）：m7Load 未完成时先拉取再渲染，避免数据未就绪被画成「还没有面试记录」假空态 */
  if (!ZO_M7.loaded) {
    host.innerHTML = '<div class="zf-iv-empty">正在读取面试库…</div>';
    m7Load(true).then(function () { m7RenderList(); }).catch(function () { m7RenderList(); });
    return;
  }
  var f = ZO_M7.filters;
  var list = m7Filtered();
  var companies = [];
  (ZO_M7.sessions || []).forEach(function (s) { if (s.company && companies.indexOf(s.company) < 0) companies.push(s.company); });

  var html = '<div class="zf-iv-wrap">';
  /* 筛选 + 搜索 */
  html += '<div class="zf-iv-toolbar">';
  html += '<select data-m7-filter="company" aria-label="按公司筛选"><option value="">全部公司</option>' +
    companies.map(function (c) { return '<option value="' + m7e(c) + '"' + (f.company === c ? ' selected' : '') + '>' + m7e(c) + '</option>'; }).join('') + '</select>';
  html += '<select data-m7-filter="time" aria-label="按时间筛选">' +
    [['all', '全部时间'], ['month', '本月'], ['quarter', '近三月'], ['year', '今年'], ['custom', '自定义区间']]
      .map(function (o) { return '<option value="' + o[0] + '"' + (f.time === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>';
  if (f.time === 'custom') {
    html += '<input type="date" data-m7-filter="from" value="' + m7e(f.from) + '" aria-label="起始日期">' +
      '<input type="date" data-m7-filter="to" value="' + m7e(f.to) + '" aria-label="结束日期">';
  }
  ['通过', '未通过', '待定', '无回应', '(未填)'].forEach(function (r) {
    var on = (f.result || []).indexOf(r) >= 0;
    html += '<button type="button" class="zf-iv-chip' + (on ? ' on' : '') + '" data-m7-act="toggle-result" data-m7-val="' + m7e(r) + '">' + m7e(r === '(未填)' ? '未填' : r) + '</button>';
  });
  html += '<button type="button" class="zf-iv-chip" data-m7-act="clear-filter">清空筛选</button>';
  html += '<div class="zf-iv-search"><input id="zoIvSearchInput" placeholder="搜问题正文 / 考察意图 / 公司 / 回答…" value="' + m7e(f.kw) + '"><button type="button" class="zf-iv-chip" data-m7-act="search">搜索</button></div>';
  /* 批次78 F08：筛选后计数——M=当前筛选结果 question_count 求和，0 照实显示 */
  var m7TotalQ = 0;
  list.forEach(function (s) { m7TotalQ += Number(s.question_count || 0); });
  html += '<span class="zf-iv-count" id="zoIvListCount" title="当前筛选结果合计">共 ' + list.length + ' 场 · ' + m7TotalQ + ' 题</span>';
  html += '</div>';

  /* 搜索结果 */
  if (ZO_M7.search) html += m7SearchResult();
  else html += '<div id="zoIvListBody"></div>';

  /* 已删除折叠区 */
  html += '<div id="zoIvTrash"></div>';
  html += '</div>';
  host.innerHTML = html;
  if (!ZO_M7.search) m7PaintList(list);
  m7PaintTrash();
}

function m7PaintList(list) {
  var host = q('#zoIvListBody');
  if (!host) return;
  if (ZO_M7.err) {
    host.innerHTML = '<div class="zf-iv-empty"><strong>面试库数据暂不可读</strong>' + m7e(ZO_M7.err) +
      '<div>' + m7e(m7ReadHint()) + '</div></div>';
    return;
  }
  if (!(ZO_M7.sessions || []).length) {
    host.innerHTML = '<div class="zf-iv-empty"><strong>还没有面试记录</strong>' +
      '记一场面试，原始回答与事后升级版都留在这里。<div style="margin-top:8px">' +
      '<button type="button" class="zf-iv-chip" data-m7-act="new-session">新建第一场</button> ' +
      '<span class="zf-iv-link" data-m7-act="go-knowledge">先看知识节点</span></div></div>';
    return;
  }
  if (!list.length) {
    host.innerHTML = '<div class="zf-iv-empty"><strong>当前筛选没有场次</strong>' +
      '<div style="margin-top:8px"><button type="button" class="zf-iv-chip" data-m7-act="clear-filter">清空筛选</button></div></div>';
    return;
  }
  /* 按年月分组 */
  var groups = {};
  var order = [];
  list.forEach(function (s) {
    var m = m7month(s.happened_at);
    if (!groups[m]) { groups[m] = []; order.push(m); }
    groups[m].push(s);
  });
  order.sort(function (a, b) { return a < b ? 1 : (a > b ? -1 : 0); });
  var html = '<div class="zf-iv-listhead"><span>公司 · 岗位</span><span>轮次</span><span>面试时间</span><span>结果</span><span>个人去向</span><span>问题 / 关联 · 进度</span></div>';
  order.forEach(function (m) {
    html += '<div class="zf-iv-group"><div class="zf-iv-grouphead"><b>' + m7e(m) + '</b><span>共 ' + groups[m].length + ' 场</span></div>';
    groups[m].forEach(function (s) {
      html += '<div class="zf-iv-row" data-m7-act="open-session" data-m7-id="' + m7e(s.id) + '" role="button" tabindex="0">' +
        '<div class="zf-iv-main"><strong>' + m7e(s.company || '未填公司') + '</strong><small>' + m7e(s.position || '未填岗位') + '</small></div>' +
        '<div class="zf-iv-cell zf-iv-desk">' + m7e(s.round || '—') + '</div>' +
        '<div class="zf-iv-cell zf-iv-desk">' + m7e(m7date(s.happened_at) || '—') + '<small>' + m7e(s.happened_at ? m7dt(s.happened_at).slice(11) : '') + '</small></div>' +
        '<div class="zf-iv-cell zf-iv-desk">' + m7e(s.result || '未填') + '</div>' +
        '<div class="zf-iv-cell zf-iv-desk">' + m7e(s.my_choice || '未填') + '</div>' +
        '<div class="zf-iv-cell zf-iv-desk">' + Number(s.question_count || 0) + ' 题 · 已关联 ' + Number(s.linked_question_count || 0) + m7ProgressBadge(s.progress) + '</div>' +
        '<div class="zf-iv-meta">' +
        '<span class="zf-iv-badge">' + m7e(s.round || '轮次未填') + '</span>' +
        '<span class="zf-iv-badge">' + m7e(m7date(s.happened_at) || '时间未填') + '</span>' +
        '<span class="zf-iv-badge">' + m7e(s.result || '结果未填') + '</span>' +
        '<span class="zf-iv-badge">' + Number(s.question_count || 0) + ' 题 · 关联 ' + Number(s.linked_question_count || 0) + '</span>' +
        m7ProgressBadge(s.progress) + '</div>' +
        '<div class="zf-iv-tags">' + (s.tags || []).map(function (t) { return '<span class="zf-iv-badge">' + m7e(t && t.name != null ? t.name : t) + '</span>'; }).join('') + '</div>' +
        '</div>';
    });
    html += '</div>';
  });
  host.innerHTML = html;
}

function m7PaintTrash() {
  var host = q('#zoIvTrash');
  if (!host) return;
  var tr = ZO_M7.trash || [];
  if (!tr.length) { host.innerHTML = ''; return; }
  var open = !!ZO_M7.expanded.__trash;
  var html = '<div class="zf-iv-sec" style="margin-top:10px"><h3>' +
    '<button type="button" class="zf-iv-chip" data-m7-act="toggle-trash">已删除（' + tr.length + '）' + (open ? ' 收起' : ' 展开') + '</button></h3>';
  if (open) {
    tr.forEach(function (s) {
      html += '<div class="zf-iv-qrow"><div class="zf-iv-qmain"><p>' + m7e(s.company || '未填公司') + ' · ' + m7e(s.position || '') + ' · ' + m7e(m7date(s.happened_at)) + '</p>' +
        '<div class="zf-iv-tags"><span class="zf-iv-badge red">剩余可恢复 ' + m7left(s.deleted_at) + ' 天</span></div></div>' +
        '<div class="zf-iv-qacts"><button type="button" class="zf-iv-chip" data-m7-act="restore-session" data-m7-id="' + m7e(s.id) + '">恢复</button></div></div>';
    });
  }
  html += '</div>';
  host.innerHTML = html;
}

/* ---------- 搜索结果（命中落到具体问题 V3） ---------- */
function m7SearchResult() {
  var r = ZO_M7.search;
  var items = (r && r.items) || [];
  var html = '<div class="zf-iv-sec"><h3>搜索「' + m7e(r.query || '') + '」<span class="zf-iv-badge">' + Number(r.total || 0) + ' 条命中</span>' +
    '<button type="button" class="zf-iv-chip" data-m7-act="clear-search">返回场次列表</button></h3>';
  if (!items.length) {
    html += '<div class="zf-iv-empty"><strong>没有匹配的面试问题</strong>换个词试试（公司、岗位、问题正文、考察意图或回答正文都能搜）。</div>';
  } else {
    html += '<div class="zf-iv-qlist">';
    items.forEach(function (it) {
      html += '<div class="zf-iv-qrow" role="button" tabindex="0" data-m7-act="open-question" data-m7-id="' + m7e(it.id) + '">' +
        '<div class="zf-iv-seq">' + m7e(it.seq) + '</div>' +
        '<div class="zf-iv-qmain"><p>' + m7e(it.question) + '</p>' +
        '<div class="zf-iv-tags"><span class="zf-iv-badge">' + m7e(it.company || '') + (it.position ? ' · ' + m7e(it.position) : '') + '</span>' +
        '<span class="zf-iv-badge">' + m7e(m7date(it.happenedAt)) + '</span>' +
        '<span class="zf-iv-badge blue">命中：' + m7e(it.field || '') + '</span></div>' +
        '<div class="zf-iv-tags"><span style="font-size:11.5px;color:var(--muted,#7b8781)">' + m7e(it.snippet || '') + '</span></div></div></div>';
    });
    html += '</div>';
  }
  html += '</div>';
  return html;
}


/* ---------- 导航与深链 ---------- */
function m7Go(route, fn, hash) {
  ZO_M7.intent = { route: route, fn: fn };
  nav(route);
  /* nav 被拦（脏状态 / 锁屏）时不渲染，避免把 M7 画到别的页上 */
  if (ZO_M7.intent) { ZO_M7.intent = null; return; }
  if (hash) { try { history.replaceState(null, '', hash); } catch (e) {} }
}
function m7OpenSession(id) {
  ZO_M7.view = { kind: 'session', id: id, tag: null };
  ZO_M7.search = null;
  m7Go('interviews', function () { m7RenderSession(id); }, '#interviews/' + id);
}
function m7OpenQuestion(id, sessionId) {
  ZO_M7.view = { kind: 'question', id: id, tag: null };
  ZO_M7.search = null;
  m7Go('question-detail', function () { m7RenderQuestion(id, sessionId); }, '#interviews/q/' + id);
}
function m7OpenList() {
  ZO_M7.view = { kind: 'list', id: null, tag: null };
  ZO_M7.search = null;
  m7Go('interviews', function () { m7RenderList(); }, '#interviews');
}
function m7OpenCompare(tag) {
  ZO_M7.view = { kind: 'compare', id: null, tag: tag };
  m7Go('interviews', function () { m7RenderCompare(tag); }, '#interviews/compare/' + encodeURIComponent(tag || ''));
}

/* ---------- V2 场次详情 ---------- */
function m7Ask() { return ZO_M7.questions || []; }

function m7RenderSession(id) {
  var host = m7Shell('interviews');
  if (!host) return;
  host.innerHTML = '<div class="zf-iv-empty">正在读取场次…</div>';
  Promise.all([API.ivSession(id), API.ivQuestions(id)]).then(function (r) {
    var s = r[0], qs = r[1] || [];
    if (!s) { host.innerHTML = '<div class="zf-iv-empty"><strong>场次不存在或已删除</strong><div class="zf-iv-link" data-m7-act="open-list">返回场次列表</div></div>'; return; }
    ZO_M7.session = s; ZO_M7.questions = qs;
    m7PaintSession(s, qs);
    m7Load(true).catch(function () {});
  }).catch(function (e) {
    host.innerHTML = '<div class="zf-iv-empty"><strong>场次读取失败</strong>' + m7e((e && e.message) || e) + '</div>';
  });
}

function m7PaintSession(s, qs) {
  var host = q('#interviewMain');
  if (!host) return;
  var linked = qs.filter(function (x) { return Number(x.relation_count || 0) > 0; }).length;
  var html = '<div class="zf-iv-detail">';
  html += '<div class="zf-iv-crumb"><span class="zf-iv-link" data-m7-act="open-list">← 返回面试场次</span><span>/</span><span>' + m7e(s.company) + ' · ' + m7e(s.position) + '</span></div>';
  html += '<div class="zf-iv-sec"><h3><span>' + m7e(s.company || '未填公司') + ' · ' + m7e(s.position || '未填岗位') + (s.round ? ' · ' + m7e(s.round) : '') + '</span>' +
    m7ProgressBadge(s.progress) +
    '<span style="margin-left:auto;display:inline-flex;gap:6px">' +
    '<button type="button" class="zf-iv-chip" data-m7-act="edit-session" data-m7-id="' + m7e(s.id) + '">编辑</button>' +
    (ZO_M7.confirmDel === s.id
      ? '<button type="button" class="zf-iv-chip on" data-m7-act="confirm-del-session" data-m7-id="' + m7e(s.id) + '">确认删除</button><button type="button" class="zf-iv-chip" data-m7-act="cancel-del">取消</button>'
      : '<button type="button" class="zf-iv-chip" data-m7-act="ask-del-session" data-m7-id="' + m7e(s.id) + '">删除</button>') +
    '<button type="button" class="zf-iv-chip" data-m7-act="export-session" data-m7-id="' + m7e(s.id) + '">归档导出</button>' +
    '</span></h3>';
  html += '</div>';
  /* ② 档案七项 */
  html += '<div class="zf-iv-sec"><h3>面试档案<span class="zf-iv-badge">7 项</span></h3>';
  var fields = [['公司', s.company], ['行业', s.industry], ['岗位', s.position], ['轮次', s.round],
    ['面试时间', s.happened_at ? m7dt(s.happened_at) : ''], ['结果', s.result], ['个人去向', s.my_choice]];
  html += '<div class="zf-iv-kv">' + fields.map(function (f) {
    return '<div><span>' + f[0] + '</span><b' + (f[1] ? '' : ' class="muted"') + '>' + m7e(f[1] || '未填') + '</b></div>';
  }).join('') + '</div>';
  html += '<div class="zf-iv-tags" style="margin-top:10px">' + (s.tags || []).map(function (t) {
    return '<span class="zf-iv-badge">' + m7e(t && t.name != null ? t.name : t) + '</span>';
  }).join('') + '<button type="button" class="zf-iv-chip" data-m7-act="add-tag" data-m7-obj="session" data-m7-id="' + m7e(s.id) + '">+ 标签</button></div>';
  html += '</div>';
  /* ③ 复盘四卡 */
  var rv = [['关注点', s.review_focus], ['亮点', s.review_highlight], ['薄弱点', s.review_weak], ['匹配度', s.review_fit]];
  var anyRv = rv.some(function (x) { return (x[1] || '').trim(); });
  html += '<div class="zf-iv-sec"><h3>复盘<button type="button" class="zf-iv-chip" data-m7-act="edit-session" data-m7-id="' + m7e(s.id) + '">去补复盘</button></h3>';
  if (!anyRv) {
    html += '<div class="zf-iv-empty"><strong>四项复盘都还没填</strong>关注点、亮点、薄弱点、匹配度都可以稍后补，也可以只填一项。</div>';
  } else {
    html += '<div class="zf-iv-review">' + rv.map(function (x) {
      return '<div class="zf-iv-card"><span>' + x[0] + '</span><p data-m7-fold="review">' + m7e(x[1] || '未填') + '</p><div class="zf-iv-more" data-m7-act="fold">展开</div></div>';
    }).join('') + '</div>';
  }
  html += '</div>';
  /* ④ 问题清单 */
  html += '<div class="zf-iv-sec"><h3>问题清单<span class="zf-iv-badge">' + qs.length + ' 题</span>' +
    '<button type="button" class="zf-iv-chip" style="margin-left:auto" data-m7-act="new-question" data-m7-id="' + m7e(s.id) + '">+ 加一个问题</button></h3>';
  if (!qs.length) {
    html += '<div class="zf-iv-empty"><strong>这一场还没录问题</strong>原始回答先记下来，升级版答案可以之后补。' +
      '<div style="margin-top:8px"><button type="button" class="zf-iv-chip" data-m7-act="new-question" data-m7-id="' + m7e(s.id) + '">+ 加一个问题</button></div></div>';
  } else {
    html += '<div class="zf-iv-qlist">';
    qs.forEach(function (q2) {
      var speak = q2.speakable === '能讲且有例子' ? '讲得顺' : (q2.speakable || '未练');
      html += '<div class="zf-iv-qrow">' +
        '<button type="button" class="zf-iv-seq" data-m7-act="open-question" data-m7-id="' + m7e(q2.id) + '">' + m7e(q2.seq) + '</button>' +
        '<div class="zf-iv-qmain"><p data-m7-act="open-question" data-m7-id="' + m7e(q2.id) + '">' + m7e(q2.question) + '</p>' +
        '<div class="zf-iv-tags"><span class="zf-iv-badge">' + m7e(speak) + '</span>' +
        '<span class="zf-iv-badge">关联 ' + Number(q2.relation_count || 0) + '</span>' +
        (q2.standard_answer_id ? '<span class="zf-iv-badge amber">★ 标准答案' + (q2.standard_answer_version ? '·' + m7e(q2.standard_answer_version) : '') + '</span>' : '') +
        (q2.tags || []).map(function (t) { return '<span class="zf-iv-badge">' + m7e(t && t.name != null ? t.name : t) + '</span>'; }).join('') +
        '</div></div>' +
        '<div class="zf-iv-qacts">' +
        '<button type="button" class="zf-iv-chip" data-m7-act="edit-question" data-m7-id="' + m7e(q2.id) + '">编辑</button>' +
        '<button type="button" class="zf-iv-chip" data-m7-act="ask-del-question" data-m7-id="' + m7e(q2.id) + '">删除</button>' +
        '</div></div>';
    });
    html += '</div>';
  }
  html += '</div>';
  /* ⑤ 关联小结 + 追问链 */
  var threads = {};
  qs.forEach(function (q2) { if (q2.thread_topic) { (threads[q2.thread_topic] = threads[q2.thread_topic] || []).push(q2); } });
  html += '<div class="zf-iv-sec"><h3>关联小结<span class="zf-iv-badge green">' + linked + ' 题已关联</span><span class="zf-iv-badge">' + (qs.length - linked) + ' 题未关联</span></h3>';
  var tkeys = Object.keys(threads);
  if (!tkeys.length) {
    html += '<div class="zf-iv-empty"><strong>未设串题主题</strong>同一主题的追问会自动聚成一条链。</div>';
  } else {
    tkeys.forEach(function (t) {
      html += '<div class="zf-iv-relgroup"><div class="zf-iv-relhead"><span>追问链 · ' + m7e(t) + '</span><span class="zf-iv-badge">' + threads[t].length + ' 条</span></div><div class="zf-iv-rellist">';
      threads[t].sort(function (a, b) { return (a.seq || 0) - (b.seq || 0); }).forEach(function (q2) {
        html += '<span class="zf-iv-relitem" data-m7-act="open-question" data-m7-id="' + m7e(q2.id) + '" style="cursor:pointer">' + m7e(q2.seq) + ' · ' + m7e(String(q2.question || '').slice(0, 20)) + '</span>';
      });
      html += '</div></div>';
    });
  }
  html += '</div>';
  html += '</div>';
  host.innerHTML = html;
}

/* ---------- V3 问题详情 ---------- */
var M7_SPEAK = [['未练', '未练'], ['能讲', '能讲'], ['能讲且有例子', '讲得顺']];
var M7_SPEAK_DB = { '未练': '未练', '能讲': '能讲', '讲得顺': '能讲且有例子' };

function m7RenderQuestion(id, sessionId) {
  var host = m7Shell('q');
  if (!host) return;
  host.innerHTML = '<div class="zf-iv-empty">正在读取问题…</div>';
  Promise.all([API.ivQuestion(id), API.ivRelationsByQuestion(id),
    /* 批次78 F03：迭代回答正文（v_interview_answers）；读失败降级为 null，不拖垮整页 */
    API.ivAnswers(id).catch(function () { return null; })]).then(function (r) {
    var qq = r[0], rels = r[1] || [], ans = r[2];
    if (!qq) { host.innerHTML = '<div class="zf-iv-empty"><strong>问题不存在或已删除</strong><div class="zf-iv-link" data-m7-act="open-list">返回场次列表</div></div>'; return; }
    ZO_M7.question = qq; ZO_M7.rels = rels; ZO_M7.answers = ans;
    /* 上一问与同场次选项需要本场问题清单 */
    var p = qq.session_id ? API.ivQuestions(qq.session_id) : Promise.resolve([]);
    return p.then(function (qs) { m7PaintQuestion(qq, rels, qs || [], ans); });
  }).catch(function (e) {
    host.innerHTML = '<div class="zf-iv-empty"><strong>问题读取失败</strong>' + m7e((e && e.message) || e) + '</div>';
  });
}

function m7PaintQuestion(qq, rels, siblings, answers) {
  var host = q('#zoIvQWrap');
  if (!host) return;
  ZO_M7.siblings = siblings;
  if (answers !== undefined) ZO_M7.answers = answers;
  var std = qq.standard_answer_id;
  /* 批次78 F06：视图已暴露 standard_answer_version，标准答案直接标到具体版本 */
  var stdVer = qq.standard_answer_version || '';
  var html = '<div class="zf-iv-detail">';
  html += '<div class="zf-iv-crumb"><span class="zf-iv-link" data-m7-act="open-session" data-m7-id="' + m7e(qq.session_id) + '">← ' + m7e(qq.company || '') + ' · ' + m7e(m7date(qq.happened_at)) + '</span>' +
    '<span>/</span><span>第 ' + m7e(qq.seq) + ' 问</span></div>';
  /* ② 正文 + 意图 */
  html += '<div class="zf-iv-sec"><h3>问题正文<span class="zf-iv-badge">seq ' + m7e(qq.seq) + '</span></h3>' +
    '<p style="margin:0;font-size:14px;line-height:1.85;color:var(--text,#20302a);white-space:pre-wrap">' + m7e(qq.question) + '</p>' +
    '<div class="zf-iv-kv" style="margin-top:10px"><div><span>考察意图</span><b' + (qq.intent ? '' : ' class="muted"') + '>' + m7e(qq.intent || '未填') + '</b></div>' +
    '<div><span>场次</span><b>' + m7e(qq.company || '') + ' · ' + m7e(qq.position || '') + (qq.round ? ' · ' + m7e(qq.round) : '') + '</b></div></div></div>';
  /* ③ 回答版本区 */
  var segs = [
    { type: '原始', label: '原始回答', text: qq.original_answer, id: null },
    { type: '升级', label: '升级版回答', text: qq.upgrade_answer, id: null },
    { type: '迭代', label: '迭代回答', text: null, id: null }
  ];
  html += '<div class="zf-iv-sec"><h3>回答版本' + (std ? '<span class="zf-iv-badge amber">★ 标准答案' + (stdVer ? '·' + m7e(stdVer) : '') + '</span>' : '') + '</h3>';
  segs.forEach(function (g) {
    /* 批次78：standard_answer_version 已在视图里，直接按版本标 ★，不再需要会话内猜测 */
    var isStd = !!std && stdVer === g.type;
    html += '<div class="zf-iv-ans"><div class="zf-iv-anshead"><b>' + g.label + '</b>';
    if (isStd) html += '<span class="zf-iv-badge amber">★ 标准答案</span>';
    html += '<span style="margin-left:auto;display:inline-flex;gap:6px">' +
      '<button type="button" class="zf-iv-chip" data-m7-act="edit-answer" data-m7-ver="' + g.type + '">' + (g.text || g.type === '迭代' ? '编辑' : '补一条') + '</button>';
    if (g.type !== '迭代') {
      html += '<button type="button" class="zf-iv-chip" data-m7-act="set-standard" data-m7-ver="' + g.type + '"' + (g.text ? '' : ' disabled') + '>设为标准答案</button>';
    }
    html += '</span></div>';
    if (g.type === '迭代') {
      /* 批次78 F03：迭代回答真实出列，与「原始/升级」同口径（正文 + 记录时间 + 标准徽标） */
      var iters = (ZO_M7.answers || []).filter(function (a) { return a && a.version_type === '迭代'; });
      if (ZO_M7.answers === null) {
        html += '<div class="zf-iv-ansbody muted">迭代回答读取失败，请稍后重试；可继续改内容或补写。</div>';
      } else if (!iters.length) {
        html += '<div class="zf-iv-ansbody muted">暂无迭代回答</div>';
      } else {
        iters.forEach(function (a) {
          html += '<div class="zf-iv-ansbody">' +
            (a.is_standard ? '<span class="zf-iv-badge amber">★ 标准答案·迭代</span> ' : '') +
            m7e(a.content) +
            '<small style="display:block;margin-top:4px;color:var(--muted,#9aa39d)">记录于 ' + m7e(m7dt(a.created_at)) + '</small></div>';
        });
      }
    } else if (g.text) {
      html += '<div class="zf-iv-ansbody">' + m7e(g.text) + '</div>';
    } else {
      html += '<div class="zf-iv-ansbody muted">' + (g.type === '升级' ? '暂无升级回答' : '还没有原始回答') + '</div>';
    }
    html += '</div>';
  });
  html += '<p class="zf-iv-formhint" style="margin:6px 0 0">标准答案标到具体版本（原始 / 升级 / 迭代）；改标后旧版本自动降为普通版本。</p>';
  html += '</div>';
  /* ④ 可讲状态 */
  html += '<div class="zf-iv-sec"><h3>可讲状态<span class="zf-iv-badge">默认未练</span></h3><div class="zf-iv-seg">';
  M7_SPEAK.forEach(function (sp) {
    var on = sp[0] === (qq.speakable || '未练');
    html += '<button type="button" class="' + (on ? 'on' : '') + '" data-m7-act="set-speak" data-m7-val="' + sp[0] + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + sp[1] + '</button>';
  });
  html += '</div><p class="zf-iv-formhint" style="margin:8px 0 0">可讲状态独立于知识节点的整理与掌握状态，也不产生任何分数。</p></div>';
  /* ⑤ 串题与追问 */
  var opts = siblings.filter(function (x) { return x.id !== qq.id; });
  var prev = siblings.filter(function (x) { return x.id === qq.prev_question_id; })[0];
  html += '<div class="zf-iv-sec"><h3>串题与追问</h3>' +
    '<div class="zf-iv-grid2" style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
    '<label class="zf-iv-field"><span>串题主题</span><input id="zoIvThread" value="' + m7e(qq.thread_topic || '') + '" placeholder="例如：产线节拍与瓶颈"></label>' +
    '<label class="zf-iv-field"><span>上一问（限本场次）</span><select id="zoIvPrev"><option value="">不指定</option>' +
    opts.map(function (x) { return '<option value="' + m7e(x.id) + '"' + (qq.prev_question_id === x.id ? ' selected' : '') + '>' + m7e(x.seq) + ' · ' + m7e(String(x.question || '').slice(0, 20)) + '</option>'; }).join('') +
    '</select></label></div>' +
    '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px">' +
    '<button type="button" class="zf-iv-chip on" data-m7-act="save-thread">保存串题</button>' +
    '<span class="zf-iv-badge">' + (prev ? ('上一问：' + m7e(prev.seq) + ' ' + m7e(String(prev.question || '').slice(0, 20))) : (qq.thread_topic ? '已设主题·暂无上一问' : '未设串题主题')) + '</span></div></div>';
  /* ⑥ 关联区（六组只读 + 仅开面试考察记录写入） */
  html += '<div class="zf-iv-sec"><h3>关联知识节点与项目<span class="zf-iv-badge">' + rels.length + ' 条</span>' +
    '<button type="button" class="zf-iv-chip" style="margin-left:auto" data-m7-act="new-rel">+ 关联节点</button>' +
    '<button type="button" class="zf-iv-chip" data-m7-act="new-rel-project">+ 关联项目</button></h3>';
  if (!rels.length) {
    html += '<div class="zf-iv-empty"><strong>还没关联知识节点或项目</strong>把这道题挂到对应知识点或项目，节点页会同步出现「★项目与面试」。' +
      '<div style="margin-top:8px"><button type="button" class="zf-iv-chip" data-m7-act="new-rel">去关联</button></div></div>';
  } else {
    var groupsDef = ['上游依赖', '下游延伸', '对比辨析', '跨模块协同', '矛盾待裁决', '实战案例应用', '面试考察记录'];
    groupsDef.forEach(function (g) {
      var rs = rels.filter(function (r) { return (r.type || '面试考察记录') === g; });
      html += '<div class="zf-iv-relgroup"><div class="zf-iv-relhead"><span>' + g + '</span><span class="zf-iv-badge">' + rs.length + (rs.length ? '' : '（只读，未关联）') + '</span></div>';
      if (rs.length) {
        html += '<div class="zf-iv-rellist">';
        rs.forEach(function (r) {
          if (r.project_id) {
            /* 批次78 F04：项目端点行（node_id 为空，绝不再渲染成 "null"），可点回项目详情 */
            html += '<span class="zf-iv-relitem"><span class="zf-iv-badge blue">项目</span>' +
              '<b style="cursor:pointer;text-decoration:underline" data-m7-act="open-project" data-m7-id="' + m7e(r.project_id) + '">' + m7e(r.project_name || '未命名项目') + '</b>' +
              (r.note ? '<span style="color:var(--muted,#7b8781)">· ' + m7e(r.note) + '</span>' : '') +
              '<button type="button" class="zf-iv-chip" style="min-height:28px;padding:0 7px" data-m7-act="del-rel" data-m7-id="' + m7e(r.id) + '">解除</button></span>';
            return;
          }
          html += '<span class="zf-iv-relitem"><b style="cursor:pointer;text-decoration:underline" data-m7-act="open-node" data-m7-id="' + m7e(r.node_id) + '">' + m7e((r.node_number ? r.node_number + ' ' : '') + (r.node_title || r.node_id)) + '</b>' +
            (r.note ? '<span style="color:var(--muted,#7b8781)">· ' + m7e(r.note) + '</span>' : '') +
            '<button type="button" class="zf-iv-chip" style="min-height:28px;padding:0 7px" data-m7-act="del-rel" data-m7-id="' + m7e(r.id) + '">解除</button></span>';
        });
        html += '</div>';
      }
      html += '</div>';
    });
  }
  html += '</div>';
  html += '</div>';
  host.innerHTML = html;
}


/* ---------- V4 同类问题对比 ---------- */
function m7RenderCompare(tag) {
  var host = m7Shell('interviews');
  if (!host) return;
  host.innerHTML = '<div class="zf-iv-empty">正在读取对比…</div>';
  API.ivCompare(tag, 3, 4).then(function (r) {
    ZO_M7.cmp = r || {};
    /* 批次78 F06：compare 契约（camelCase 键）不含标准答案版本，按问题 id 回读视图补齐徽标；
       回读失败降级为无版本号的 ★ 徽标，不影响对比本体 */
    var ids = [];
    ((r && r.columns) || []).concat((r && r.timeline) || []).forEach(function (col) {
      (col.items || []).forEach(function (it) { if (it && it.id && it.standardAnswerId) ids.push(it.id); });
    });
    ZO_M7.cmpStdVer = {};
    if (!ids.length || !API.ivStdVersions) { m7PaintCompare(r || {}, tag); return null; }
    return API.ivStdVersions(ids).then(function (rows) {
      (rows || []).forEach(function (x) { if (x && x.id) ZO_M7.cmpStdVer[x.id] = x.standard_answer_version || ''; });
      m7PaintCompare(r || {}, tag);
    }).catch(function () { m7PaintCompare(r || {}, tag); });
  }).catch(function (e) {
    host.innerHTML = '<div class="zf-iv-empty"><strong>对比读取失败</strong>' + m7e((e && e.message) || e) + '</div>';
  });
}

function m7CmpItem(it) {
  var sv = (it.standardAnswerId && ZO_M7.cmpStdVer) ? (ZO_M7.cmpStdVer[it.id] || '') : '';
  var h = '<div class="zf-iv-citem"><div><span class="zf-iv-badge">seq ' + m7e(it.seq) + '</span>' +
    (it.standardAnswerId ? '<span class="zf-iv-badge amber">★ 标准答案' + (sv ? '·' + m7e(sv) : '') + '</span>' : '') + '</div>' +
    '<p><b>问题：</b>' + m7e(it.question) + '</p>' +
    '<p><b>原始：</b>' + (it.originalAnswer ? m7e(it.originalAnswer) : '<span style="color:var(--muted,#9aa39d)">暂无</span>') + '</p>' +
    '<p><b>升级：</b>' + (it.upgradeAnswer ? m7e(it.upgradeAnswer) : '<span style="color:var(--muted,#9aa39d)">暂无</span>') + '</p></div>';
  return h;
}

function m7PaintCompare(r, tag) {
  var host = q('#interviewMain');
  if (!host) return;
  var html = '<div class="zf-iv-detail">';
  html += '<div class="zf-iv-crumb"><span class="zf-iv-link" data-m7-act="open-list">← 返回面试场次</span><span>/</span><span>同类问题对比</span></div>';
  html += '<div class="zf-iv-sec"><h3>标签「' + m7e(r.tag || tag) + '」<span class="zf-iv-badge">参与 ' + Number(r.count || 0) + ' 场</span>' +
    (r.mode === 'timeline' ? '<span class="zf-iv-badge blue">纵向时间轴（超过 ' + Number(r.maxColumns || 4) + ' 场）</span>' : '<span class="zf-iv-badge">默认 3 列 · 最多 4 列</span>') + '</h3>';
  if (!Number(r.count || 0) || r.mode === 'tag_not_found') {
    html += '<div class="zf-iv-empty"><strong>这个标签还没有问题</strong>先给问题加这个标签，再回来对比。' +
      '<div style="margin-top:8px"><button type="button" class="zf-iv-chip" data-m7-act="open-list">去加标签</button></div></div>';
  } else if (r.mode === 'timeline') {
    html += '<div class="zf-iv-tl">';
    (r.timeline || []).forEach(function (col) {
      html += '<div class="zf-iv-tlitem"><h4 style="margin:0;font-size:13px;color:var(--text,#20302a)">' + m7e(col.company) + ' · ' + m7e(m7date(col.happenedAt)) +
        (col.round ? ' <span class="zf-iv-badge">' + m7e(col.round) + '</span>' : '') + '</h4>';
      (col.items || []).forEach(function (it) { html += m7CmpItem(it); });
      html += '</div>';
    });
    html += '</div>';
  } else {
    html += '<div class="zf-iv-cols">';
    (r.columns || []).forEach(function (col) {
      html += '<div class="zf-iv-col"><h4>' + m7e(col.company) + '</h4><small>' + m7e(m7date(col.happenedAt)) + (col.round ? ' · ' + m7e(col.round) : '') + '</small>';
      if (!(col.items || []).length) html += '<div class="zf-iv-citem"><p style="color:var(--muted,#9aa39d)">该场次没有这个标签下的问题</p></div>';
      (col.items || []).forEach(function (it) { html += m7CmpItem(it); });
      html += '</div>';
    });
    html += '</div>';
    html += '<p class="zf-iv-formhint" style="margin:8px 0 0">某列没有升级回答时显示「暂无」，列本身不会消失；列宽 1/3 屏，横滚只发生在列容器内。</p>';
  }
  html += '</div></div>';
  host.innerHTML = html;
}


/* ---------- 五个运行时弹窗 ---------- */
var M7_MODALS = ['Session', 'Question', 'Answer', 'Tag', 'Rel', 'RelP'];
function m7ModalInit() {
  M7_MODALS.forEach(function (k) {
    if (q('#zoIvModal' + k)) return;
    var bd = document.createElement('div');
    bd.className = 'modal-backdrop zf-iv-modal';
    bd.id = 'zoIvModal' + k;
    bd.hidden = true;
    bd.setAttribute('data-m7-modal', k.toLowerCase());
    bd.innerHTML = '<div class="modal" role="dialog" aria-modal="true"><div class="modal-head"><h2></h2>' +
      '<button class="icon-btn small" type="button" data-m7-act="close-modal" aria-label="关闭">×</button></div>' +
      '<div class="modal-body"></div><div class="modal-foot"></div></div>';
    bd.addEventListener('click', function (e) { if (e.target === bd) m7CloseModals(); });
    document.body.appendChild(bd);
  });
}
function m7HideModals() {
  M7_MODALS.forEach(function (k) { var b = q('#zoIvModal' + k); if (b) b.hidden = true; });
}
function m7OpenModal(kind, title, body, foot) {
  m7ModalInit();
  var bd = q('#zoIvModal' + kind);
  if (!bd) return;
  /* 只隐藏其它弹窗，不能清 ZO_M7.edit——填表上下文是打开弹窗之前刚写进去的 */
  m7HideModals();
  set(bd, '.modal-head h2', title);
  q('.modal-body', bd).innerHTML = body;
  q('.modal-foot', bd).innerHTML = foot;
  bd.hidden = false;
  var first = q('.modal-body input:not([type=hidden]),.modal-body textarea,.modal-body select', bd);
  if (first) try { first.focus(); } catch (e) {}
}
function m7CloseModals() {
  M7_MODALS.forEach(function (k) { var b = q('#zoIvModal' + k); if (b) b.hidden = true; });
  ZO_M7.edit = null;
}
function m7Err(id, msg) {
  var el = q('#zoIvErr-' + id);
  if (el) el.textContent = msg || '';
}
function m7Val(id) { var el = q('#zoIv' + id); return el ? String(el.value == null ? '' : el.value) : ''; }
function m7Checked(id) { var el = q('#zoIv' + id); return !!(el && el.checked); }

function m7Opt(list, cur, emptyLabel) {
  var h = emptyLabel == null ? '' : '<option value="">' + m7e(emptyLabel) + '</option>';
  (list || []).forEach(function (v) {
    var val = Array.isArray(v) ? v[0] : v;
    var label = Array.isArray(v) ? v[1] : v;
    h += '<option value="' + m7e(val) + '"' + (String(cur || '') === String(val) ? ' selected' : '') + '>' + m7e(label) + '</option>';
  });
  return h;
}

function m7OpenSessionModal(id) {
  var s = null;
  if (id) {
    if (ZO_M7.session && String(ZO_M7.session.id) === String(id)) s = ZO_M7.session;
    else s = (ZO_M7.sessions || []).filter(function (x) { return String(x.id) === String(id); })[0] || null;
  }
  ZO_M7.edit = { kind: 'session', id: id || null, base: s ? {
    company: s.company || '', industry: s.industry || '', position: s.position || '', round: s.round || '',
    happened_at: s.happened_at ? String(m7dt(s.happened_at)).replace(' ', 'T') : '', result: s.result || '',
    my_choice: s.my_choice || '', review_focus: s.review_focus || '', review_highlight: s.review_highlight || '',
    review_weak: s.review_weak || '', review_fit: s.review_fit || ''
  } : null };
  var v = ZO_M7.edit.base || {
    company: '', industry: '', position: '', round: '', happened_at: m7nowLocal(), result: '', my_choice: '',
    review_focus: '', review_highlight: '', review_weak: '', review_fit: ''
  };
  var body =
    '<div class="zf-iv-grid2"><label class="zf-iv-field"><span>公司（必填，≤100 字）</span><input id="zoIvSCompany" value="' + m7e(v.company) + '" placeholder="公司或团队名称"><em class="zf-iv-err" id="zoIvErr-SCompany"></em></label>' +
    '<label class="zf-iv-field"><span>岗位（必填，≤100 字）</span><input id="zoIvSPosition" value="' + m7e(v.position) + '" placeholder="岗位名称"><em class="zf-iv-err" id="zoIvErr-SPosition"></em></label></div>' +
    '<div class="zf-iv-grid2"><label class="zf-iv-field"><span>行业（≤100 字）</span><input id="zoIvSIndustry" value="' + m7e(v.industry) + '"></label>' +
    '<label class="zf-iv-field"><span>轮次</span><select id="zoIvSRound">' + m7Opt(['一面', '二面', '三面', 'HR面', '终面', '其他'], v.round, '未填') + '</select></label></div>' +
    '<div class="zf-iv-grid2"><label class="zf-iv-field"><span>面试时间（必填）</span><input type="datetime-local" id="zoIvSHappened" value="' + m7e(v.happened_at) + '"><em class="zf-iv-err" id="zoIvErr-SHappened"></em></label>' +
    '<label class="zf-iv-field"><span>结果</span><select id="zoIvSResult">' + m7Opt(['通过', '未通过', '待定', '无回应'], v.result, '未填') + '</select></label></div>' +
    '<div class="zf-iv-field"><span>个人去向</span><select id="zoIvSChoice">' + m7Opt(['进入下一轮', '已入职', '已放弃', '待定'], v.my_choice, '未填') + '</select></div>' +
    '<div class="zf-iv-grid2"><label class="zf-iv-field"><span>复盘 · 关注点</span><textarea id="zoIvSFocus">' + m7e(v.review_focus) + '</textarea></label>' +
    '<label class="zf-iv-field"><span>复盘 · 亮点</span><textarea id="zoIvSHighlight">' + m7e(v.review_highlight) + '</textarea></label></div>' +
    '<div class="zf-iv-grid2"><label class="zf-iv-field"><span>复盘 · 薄弱点</span><textarea id="zoIvSWeak">' + m7e(v.review_weak) + '</textarea></label>' +
    '<label class="zf-iv-field"><span>复盘 · 匹配度</span><textarea id="zoIvSFit">' + m7e(v.review_fit) + '</textarea></label></div>' +
    '<p class="zf-iv-formhint">四项复盘全空也能保存；结果与去向为下拉，含「待定」。本页不出现评分、评级或通过率。</p>';
  var foot = '<button type="button" class="btn" data-m7-act="close-modal">取消</button>' +
    '<button type="button" class="btn btn-primary" data-m7-act="save-session">' + (id ? '保存修改' : '创建场次') + '</button>';
  m7OpenModal('Session', id ? '编辑面试场次' : '新建面试场次', body, foot);
}

function m7OpenQuestionModal(sessionId, questionId) {
  var qq = null;
  if (questionId) {
    if (ZO_M7.question && String(ZO_M7.question.id) === String(questionId)) qq = ZO_M7.question;
    else qq = (ZO_M7.questions || []).filter(function (x) { return String(x.id) === String(questionId); })[0] || null;
  }
  var sid = qq ? qq.session_id : sessionId;
  var sibs = (ZO_M7.siblings && qq && String(qq.session_id) === String(sessionId)) ? ZO_M7.siblings : (ZO_M7.questions || []);
  if (!questionId) sibs = ZO_M7.questions || [];
  ZO_M7.edit = { kind: 'question', id: questionId || null, session: sid, base: qq ? {
    question: qq.question || '', intent: qq.intent || '', speakable: qq.speakable || '未练',
    thread_topic: qq.thread_topic || '', prev_question_id: qq.prev_question_id || ''
  } : null };
  var v = ZO_M7.edit.base || { question: '', intent: '', speakable: '未练', thread_topic: '', prev_question_id: '' };
  var prevOpts = sibs.filter(function (x) { return !questionId || String(x.id) !== String(questionId); })
    .map(function (x) { return [x.id, x.seq + ' · ' + String(x.question || '').slice(0, 20)]; });
  var body =
    '<label class="zf-iv-field"><span>问题正文（必填，1–5000 字）</span><textarea id="zoIvQQuestion" style="min-height:96px" placeholder="面试官问的原话">' + m7e(v.question) + '</textarea><em class="zf-iv-err" id="zoIvErr-QQuestion"></em></label>' +
    '<label class="zf-iv-field"><span>考察意图</span><textarea id="zoIvQIntent">' + m7e(v.intent) + '</textarea></label>' +
    '<div class="zf-iv-grid2"><label class="zf-iv-field"><span>可讲状态</span><select id="zoIvQSpeak">' + m7Opt(M7_SPEAK, v.speakable, null) + '</select></label>' +
    '<label class="zf-iv-field"><span>串题主题</span><input id="zoIvQThread" value="' + m7e(v.thread_topic) + '"></label></div>' +
    '<label class="zf-iv-field"><span>上一问（限本场次）</span><select id="zoIvQPrev">' + m7Opt(prevOpts, v.prev_question_id, '不指定') + '</select></label>' +
    '<p class="zf-iv-formhint">可讲状态三档：未练 / 能讲 / 讲得顺（入库值「能讲且有例子」）；不联动节点掌握状态。</p>';
  var foot = '<button type="button" class="btn" data-m7-act="close-modal">取消</button>' +
    '<button type="button" class="btn btn-primary" data-m7-act="save-question">' + (questionId ? '保存修改' : '添加问题') + '</button>';
  m7OpenModal('Question', questionId ? '编辑问题' : '新增问题', body, foot);
}

function m7OpenAnswerModal(ver) {
  var qq = ZO_M7.question;
  if (!qq) return;
  var type = ver || '原始';
  var cur = type === '原始' ? (qq.original_answer || '') : (type === '升级' ? (qq.upgrade_answer || '') : '');
  ZO_M7.edit = { kind: 'answer', question: qq.id, version: type };
  var body =
    '<label class="zf-iv-field"><span>版本类型（同题同类型只保一条，重复提交等于改内容）</span><select id="zoIvAVersion">' +
    m7Opt(['原始', '升级', '迭代'], type, null) + '</select></label>' +
    '<label class="zf-iv-field"><span>回答正文（允许空）</span><textarea id="zoIvAContent" style="min-height:120px">' + m7e(cur) + '</textarea></label>' +
    '<label class="zf-iv-field" style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="zoIvAStandard" style="width:auto"> <span style="margin:0">设为此题标准答案</span></label>' +
    '<p class="zf-iv-formhint">设为标准答案时会清掉该题原有标准标记；标准答案只是「这一条」，不是评分。</p>';
  var foot = '<button type="button" class="btn" data-m7-act="close-modal">取消</button>' +
    '<button type="button" class="btn btn-primary" data-m7-act="save-answer">保存回答</button>';
  m7OpenModal('Answer', '回答版本 · ' + type, body, foot);
  q('#zoIvAVersion').value = type;
}

function m7OpenTagModal(objType, objId) {
  ZO_M7.edit = { kind: 'tag', object: objType, id: objId };
  var obj = objType === 'session' ? ZO_M7.session : ZO_M7.question;
  var have = ((obj && obj.tags) || []).map(function (t) { return t && t.name != null ? t.name : t; });
  var pool = [];
  (ZO_M7.sessions || []).forEach(function (s) { (s.tags || []).forEach(function (t) { var n = t && t.name != null ? t.name : t; if (n && pool.indexOf(n) < 0) pool.push(n); }); });
  (ZO_M7.questions || []).forEach(function (s) { (s.tags || []).forEach(function (t) { var n = t && t.name != null ? t.name : t; if (n && pool.indexOf(n) < 0) pool.push(n); }); });
  var body =
    '<label class="zf-iv-field"><span>标签名（复用全库标签字典）</span><input id="zoIvTagName" placeholder="例如：产线节拍"><em class="zf-iv-err" id="zoIvErr-TagName"></em></label>' +
    (pool.length ? '<div class="zf-iv-tags" style="margin-bottom:8px">' + pool.map(function (n) {
      return '<button type="button" class="zf-iv-chip" data-m7-act="pick-tag" data-m7-val="' + m7e(n) + '">' + m7e(n) + '</button>';
    }).join('') + '</div>' : '') +
    '<p class="zf-iv-formhint" style="margin:0 0 6px">已挂标签（点一下即解除）：</p>' +
    '<div class="zf-iv-tags" style="margin-bottom:8px">' + (have.length ? have.map(function (n) {
      return '<button type="button" class="zf-iv-chip on" data-m7-act="detach-tag" data-m7-val="' + m7e(n) + '">' + m7e(n) + ' ×</button>';
    }).join('') : '<span style="font-size:12px;color:var(--muted,#7b8781)">暂无</span>') + '</div>' +
    '<p class="zf-iv-formhint">字典改名合并会立即生效；解除只摘掉本对象的这一枚，不动字典。</p>';
  var foot = '<button type="button" class="btn" data-m7-act="close-modal">取消</button>' +
    (have.length ? '<button type="button" class="btn" data-m7-act="detach-tag">解除所选标签</button>' : '') +
    '<button type="button" class="btn btn-primary" data-m7-act="save-tag">添加标签</button>';
  m7OpenModal('Tag', '标签', body, foot);
}

function m7OpenRelModal() {
  var qq = ZO_M7.question;
  if (!qq) return;
  ZO_M7.edit = { kind: 'rel', question: qq.id };
  var nodes = (D.active || D.nodes || []).slice().sort(function (a, b) {
    return String(a.number || '').localeCompare(String(b.number || ''), 'zh');
  });
  var body =
    '<label class="zf-iv-field"><span>选择节点（必填）</span><select id="zoIvRelNode"><option value="">请选择知识节点</option>' +
    nodes.map(function (n) { return '<option value="' + m7e(n.id) + '">' + m7e((n.number ? n.number + ' ' : '') + n.title) + '</option>'; }).join('') +
    '</select><em class="zf-iv-err" id="zoIvErr-RelNode"></em></label>' +
    '<label class="zf-iv-field"><span>关联类型（本期写入只开「面试考察记录」）</span><select id="zoIvRelType">' +
    m7Opt(['面试考察记录'], '面试考察记录', null) + '</select></label>' +
    '<label class="zf-iv-field"><span>说明（必填，服务端强制）</span><input id="zoIvRelNote" placeholder="这道题考的是这个知识点的哪个部分"><em class="zf-iv-err" id="zoIvErr-RelNote"></em></label>' +
    '<p class="zf-iv-formhint">节点侧会同步出现「★项目与面试」；关联项目请用问题页「+ 关联项目」（一条关联只挂一个目标）。</p>';
  var foot = '<button type="button" class="btn" data-m7-act="close-modal">取消</button>' +
    '<button type="button" class="btn btn-primary" data-m7-act="save-rel">建立关联</button>';
  m7OpenModal('Rel', '关联知识节点', body, foot);
}


/* ================= 提交与动作分发 ================= */
/* 弹窗内联错误行：服务端拒绝时留在表单里，不关窗、不只弹 toast */
function m7FormErr(msg) {
  var bd = q('.zf-iv-modal:not([hidden])');
  if (!bd) { toast(msg); return; }
  var body = q('.modal-body', bd);
  if (!body) { toast(msg); return; }
  var box = q('.zf-iv-formerr', body);
  if (!box) {
    box = document.createElement('div');
    box.className = 'zf-iv-formerr';
    body.insertBefore(box, body.firstChild);
  }
  box.textContent = msg || '';
  if (!msg) box.parentNode.removeChild(box);
}
function m7ServerMsg(e) {
  if (!e) return '保存失败，请稍后重试';
  var m = e.message || e.hint || e.details || String(e);
  var bc = (e && e.body && e.body.code) ? String(e.body.code) : '';
  if (e.code === 'PGRST202' || bc === 'PGRST202') return '接口暂不可用（面试库函数未部署到当前环境）';
  if (e.code === '42501' || bc === '42501') return '没有权限调用该接口（授权未生效，需管理员执行授权 SQL）';
  return m;
}
function m7BusyGuard() {
  if (ZO_M7.busy) { toast('上一步还在提交，请稍等'); return true; }
  ZO_M7.busy = true;
  return false;
}
function m7Done() { ZO_M7.busy = false; }
function m7Fail(e) { ZO_M7.busy = false; m7FormErr(m7ServerMsg(e)); }

/* ---------- 五个弹窗的保存 ---------- */
function m7SaveSession() {
  var e = ZO_M7.edit || {};
  if (e.kind !== 'session') return;
  var base = e.base || {};
  var v = {
    company: m7Val('SCompany').trim(), position: m7Val('SPosition').trim(),
    industry: m7Val('SIndustry').trim(), round: m7Val('SRound'),
    happened_at: m7Val('SHappened'), result: m7Val('SResult'),
    my_choice: m7Val('SChoice'), review_focus: m7Val('SFocus'),
    review_highlight: m7Val('SHighlight'), review_weak: m7Val('SWeak'), review_fit: m7Val('SFit')
  };
  ['SCompany', 'SPosition', 'SHappened'].forEach(function (k) { m7Err(k, ''); });
  m7FormErr('');
  var ok = true;
  if (!v.company) { m7Err('SCompany', '公司不能为空'); ok = false; }
  else if (v.company.length > 100) { m7Err('SCompany', '公司最多 100 字'); ok = false; }
  if (!v.position) { m7Err('SPosition', '岗位不能为空'); ok = false; }
  else if (v.position.length > 100) { m7Err('SPosition', '岗位最多 100 字'); ok = false; }
  if (!v.happened_at) { m7Err('SHappened', '请选择面试时间'); ok = false; }
  if (!ok) return;
  var payload, changed = 0;
  if (!e.id) {
    payload = {};
    Object.keys(v).forEach(function (k) { payload[k] = v[k]; });
    payload.happened_at = m7LocalToUtcIso(v.happened_at);
  } else {
    payload = { id: e.id };
    /* 差量判定用表单原值对 base（同为本地墙钟），避免转换后与 base 恒不相等而误判「有改动」 */
    Object.keys(v).forEach(function (k) {
      if (String(v[k] == null ? '' : v[k]) !== String(base[k] == null ? '' : base[k])) { payload[k] = v[k]; changed++; }
    });
    if (!changed) { m7Done(); m7CloseModals(); toast('没有改动，未提交'); return; }
    if (payload.happened_at != null) payload.happened_at = m7LocalToUtcIso(payload.happened_at);
  }
  if (m7BusyGuard()) return;
  API.ivUpsertSession(payload).then(function (r) {
    m7Done();
    m7CloseModals();
    var id = (r && r.id) || e.id;
    toast(e.id ? '场次已保存' : '已创建面试场次');
    return m7Load(true).then(function () {
      if (id) { ZO_M7.view = { kind: 'session', id: id, tag: null }; m7RenderSession(id); }
      else m7RenderList();
    });
  }).catch(m7Fail);
}

function m7SaveQuestion() {
  var e = ZO_M7.edit || {};
  if (e.kind !== 'question') return;
  var text = m7Val('QQuestion').trim();
  m7Err('QQuestion', ''); m7FormErr('');
  if (!text) { m7Err('QQuestion', '问题正文不能为空'); return; }
  if (text.length > 5000) { m7Err('QQuestion', '问题正文 1–5000 字，当前 ' + text.length + ' 字'); return; }
  var payload = {
    question: text, intent: m7Val('QIntent').trim(),
    speakable: m7Val('QSpeak') || '未练',
    thread_topic: m7Val('QThread').trim(),
    prev_question_id: m7Val('QPrev') || null
  };
  if (e.id) payload.id = e.id; else payload.session_id = e.session;
  if (m7BusyGuard()) return;
  API.ivUpsertQuestion(payload).then(function (r) {
    m7Done();
    m7CloseModals();
    var qid = (r && r.id) || e.id;
    toast(e.id ? '问题已保存' : '已添加问题');
    return m7Load(true).then(function () {
      var sid = (r && r.session_id) || e.session;
      if (ZO_M7.view.kind === 'question' && qid) { m7RenderQuestion(qid, sid); }
      else if (sid) { ZO_M7.view = { kind: 'session', id: sid, tag: null }; m7RenderSession(sid); }
    });
  }).catch(m7Fail);
}

function m7SaveAnswer() {
  var e = ZO_M7.edit || {};
  if (e.kind !== 'answer') return;
  var qq = ZO_M7.question;
  if (!qq) { m7CloseModals(); return; }
  var type = m7Val('AVersion') || '原始';
  var content = m7Val('AContent');
  var std = m7Checked('AStandard');
  if (m7BusyGuard()) return;
  /* 8.2 §七：保存正文与「设为此题标准答案」是两件事——先 upsert 拿到 answer id，再调 set_standard；
     upsert 返回体就是 interview_answers 全列（含 id），所以这里能精确标到刚保存的这一条 */
  API.ivUpsertAnswer({ question_id: qq.id, version_type: type, content: content }).then(function (r) {
    if (std && r && r.id) return API.ivSetStandard(qq.id, r.id).then(function () { return r; });
    if (std && !(r && r.id)) return API.ivUpsertAnswer({ question_id: qq.id, version_type: type, content: content, is_standard: true }).then(function (r2) { return r2 || r; });
    return r;
  }).then(function (r) {
    m7Done();
    m7CloseModals();
    if (std) ZO_M7.stdVer = type;
    toast(type + '回答已保存' + (std ? '，并设为标准答案' : '') +
      (r && r.clearedStandards ? ('（清掉 ' + r.clearedStandards + ' 条旧标准标记）') : ''));
    return m7Load(true).then(function () { m7RenderQuestion(qq.id); });
  }).catch(m7Fail);
}

function m7SaveTag() {
  var e = ZO_M7.edit || {};
  if (e.kind !== 'tag') return;
  var name = m7Val('TagName').trim();
  m7Err('TagName', ''); m7FormErr('');
  if (!name) { m7Err('TagName', '标签名不能为空'); return; }
  if (name.length > 40) { m7Err('TagName', '标签名不超过 40 字'); return; }
  if (m7BusyGuard()) return;
  API.ivTagAdd(e.object, e.id, name).then(function () {
    m7Done();
    m7CloseModals();
    toast('已加标签「' + name + '」');
    return m7Load(true).then(function () { m7RepaintCurrent(); });
  }).catch(m7Fail);
}
function m7DetachTag(name) {
  var e = ZO_M7.edit || {};
  if (e.kind !== 'tag') return;
  var tag = String(name || m7Val('TagName') || '').trim();
  if (!tag) { m7Err('TagName', '先填写或点选要解除的标签'); return; }
  if (m7BusyGuard()) return;
  API.ivTagDetach(e.object, e.id, tag).then(function () {
    m7Done();
    m7CloseModals();
    toast('已解除标签「' + tag + '」');
    return m7Load(true).then(function () { m7RepaintCurrent(); });
  }).catch(m7Fail);
}

function m7SaveRel() {
  var e = ZO_M7.edit || {};
  if (e.kind !== 'rel') return;
  var qq = ZO_M7.question;
  if (!qq) { m7CloseModals(); return; }
  var node = m7Val('RelNode'), note = m7Val('RelNote').trim(), type = m7Val('RelType') || '面试考察记录';
  m7Err('RelNode', ''); m7Err('RelNote', ''); m7FormErr('');
  var ok = true;
  if (!node) { m7Err('RelNode', '请选择一个知识节点'); ok = false; }
  if (!note) { m7Err('RelNote', '关联说明不能为空'); ok = false; }
  if (!ok) return;
  if (m7BusyGuard()) return;
  API.ivRelCreate(qq.id, node, type, note).then(function (r) {
    m7Done();
    m7CloseModals();
    toast(r && r.duplicate ? ('这条关联已存在（说明只存一份）：' + note) : ('已建立「' + type + '」关联'));
    return m7Load(true).then(function () { m7RenderQuestion(qq.id); });
  }).catch(m7Fail);
}

/* ---------- 批次78 F04：关联项目（复用 relations 表，type 固定「面试考察记录」，一条只挂一个项目） ---------- */
function m7OpenRelProjectModal() {
  var qq = ZO_M7.question;
  if (!qq) return;
  ZO_M7.edit = { kind: 'relproject', question: qq.id };
  var body =
    '<label class="zf-iv-field"><span>选择项目（必填）</span><select id="zoIvRelProject"><option value="">正在读取项目列表…</option></select><em class="zf-iv-err" id="zoIvErr-RelProject"></em></label>' +
    '<label class="zf-iv-field"><span>说明（必填，服务端强制）</span><input id="zoIvRelPNote" placeholder="这道题考到这个项目的哪段经历"><em class="zf-iv-err" id="zoIvErr-RelPNote"></em></label>' +
    '<p class="zf-iv-formhint">一条关联只挂一个项目；关联类型固定为「面试考察记录」，项目页「被引用的面试问题」会同步出现。</p>';
  var foot = '<button type="button" class="btn" data-m7-act="close-modal">取消</button>' +
    '<button type="button" class="btn btn-primary" data-m7-act="save-rel-project">建立关联</button>';
  m7OpenModal('RelP', '关联项目', body, foot);
  API.projects().then(function (rows) {
    var sel = q('#zoIvRelProject');
    if (!sel) return;
    var list = (rows || []).filter(function (p) { return !p.archived_at && !p.deleted_at; });
    sel.innerHTML = '<option value="">请选择项目</option>' + list.map(function (p) {
      return '<option value="' + m7e(p.id) + '">' + m7e(p.name || '未命名项目') + '</option>';
    }).join('');
  }).catch(function (e) {
    var sel = q('#zoIvRelProject');
    if (sel) sel.innerHTML = '<option value="">项目列表读取失败</option>';
    m7FormErr('项目列表读取失败：' + m7ServerMsg(e));
  });
}
function m7SaveRelProject() {
  var e = ZO_M7.edit || {};
  if (e.kind !== 'relproject') return;
  var qq = ZO_M7.question;
  if (!qq) { m7CloseModals(); return; }
  var pid = m7Val('RelProject'), note = m7Val('RelPNote').trim();
  m7Err('RelProject', ''); m7Err('RelPNote', ''); m7FormErr('');
  var ok = true;
  if (!pid) { m7Err('RelProject', '请选择一个项目'); ok = false; }
  if (!note) { m7Err('RelPNote', '关联说明不能为空'); ok = false; }
  if (!ok) return;
  if (m7BusyGuard()) return;
  API.projectLinkQuestion(qq.id, pid, '面试考察记录', note).then(function (r) {
    m7Done();
    m7CloseModals();
    toast(r && r.duplicate ? '这条关联已存在（说明只存一份）' : '已关联到项目');
    return m7Load(true).then(function () { m7RenderQuestion(qq.id); });
  }).catch(m7Fail);
}

/* ---------- 重新画当前视图（标签变化后不必重新导航） ---------- */
function m7RepaintCurrent() {
  var v = ZO_M7.view || {};
  if (v.kind === 'session' && v.id) m7RenderSession(v.id);
  else if (v.kind === 'question' && v.id) m7RenderQuestion(v.id);
  else if (v.kind === 'compare') m7RenderCompare(v.tag);
  else m7RenderList();
}

/* ---------- 归档导出（P2）：一条场次一颗文件，字段名不含任何评分口径 ---------- */
function m7ExportSession(id) {
  var s = ZO_M7.session;
  if (!s || String(s.id) !== String(id)) { toast('场次数据未就绪，刷新后再导出'); return; }
  var qs = ZO_M7.questions || [];
  var payload = {
    kind: 'interview-session', version: 1, exportedAt: new Date().toISOString(),
    session: {
      company: s.company, industry: s.industry, position: s.position, round: s.round,
      happenedAt: s.happened_at, result: s.result, myChoice: s.my_choice,
      reviewFocus: s.review_focus, reviewHighlight: s.review_highlight,
      reviewWeak: s.review_weak, reviewFit: s.review_fit,
      tags: (s.tags || []).map(function (t) { return t && t.name != null ? t.name : t; }),
      questionCount: Number(s.question_count || 0), linkedQuestionCount: Number(s.linked_question_count || 0)
    },
    questions: qs.map(function (x) {
      return {
        seq: x.seq, question: x.question, intent: x.intent, speakable: x.speakable,
        threadTopic: x.thread_topic, prevQuestionSeq: (qs.filter(function (y) { return y.id === x.prev_question_id; })[0] || {}).seq || null,
        originalAnswer: x.original_answer || null, upgradeAnswer: x.upgrade_answer || null,
        isStandard: !!x.standard_answer_id, relationCount: Number(x.relation_count || 0),
        tags: (x.tags || []).map(function (t) { return t && t.name != null ? t.name : t; })
      };
    })
  };
  try {
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    var url = URL.createObjectURL(blob);
    a.href = url;
    a.download = '面试归档_' + (s.company || '未填公司') + '_' + (m7date(s.happened_at) || '未填时间') + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); if (a.parentNode) a.parentNode.removeChild(a); }, 1200);
    toast('已导出本场次归档 JSON（' + qs.length + ' 题）');
  } catch (err) { toast('导出失败：' + ((err && err.message) || err)); }
}

/* ---------- 同类问题对比的标签选择（复用 Tag 弹窗，不额外造第六个弹窗） ---------- */
function m7TagPool() {
  var pool = [];
  function take(list) {
    (list || []).forEach(function (o) {
      (o.tags || []).forEach(function (t) {
        var n = t && t.name != null ? t.name : t;
        if (n && pool.indexOf(n) < 0) pool.push(n);
      });
    });
  }
  take(ZO_M7.sessions); take(ZO_M7.questions);
  return pool;
}
function m7OpenCmpPicker() {
  var pool = m7TagPool();
  ZO_M7.edit = { kind: 'cmp' };
  if (!pool.length) { toast('还没有可用于对比的标签：先给问题加标签'); return; }
  var body = '<p class="zf-iv-formhint" style="margin:0 0 8px">选一个标签，把不同场次里同标签的问题并排看（超过 4 场自动改成纵向时间轴）。</p>' +
    '<div class="zf-iv-tags">' + pool.map(function (n) {
      return '<button type="button" class="zf-iv-chip" data-m7-act="cmp-tag" data-m7-val="' + m7e(n) + '">' + m7e(n) + '</button>';
    }).join('') + '</div>';
  m7OpenModal('Tag', '同类问题对比 · 选择标签', body, '<button type="button" class="btn" data-m7-act="close-modal">取消</button>');
}

/* ---------- 动作分发（document 捕获层统一入口） ---------- */
function m7Act(act, el) {
  var id = (el && el.dataset) ? (el.dataset.m7Id || '') : '';
  var val = (el && el.dataset) ? (el.dataset.m7Val || '') : '';
  switch (act) {
    case 'open-list': return m7OpenList();
    case 'open-session': {
      /* 批次三三六（BUG-286）：真实点击/键盘经 m7Act 分发打开面试必须走 window.ZF_M7 门面——
         mod-b302 在门面 openSession/openQuestion 上包装 interview_open 发射（fn_event_add）；
         此前直调私有 m7OpenSession/m7OpenQuestion 绕过包装，面试库场次行、题目正文段落等
         真实入口的 interview_open 全不落库（'open-project' 自 BUG-278 批316 起已走同一门面
         先例）。门面未就位时回落私有实现，行为与改前等价。 */
      if (!id) return null;
      var zoS336 = window.ZF_M7 && window.ZF_M7.openSession;
      if (typeof zoS336 === 'function') { zoS336(id); return null; }
      return m7OpenSession(id);
    }
    case 'open-question': {
      /* 批次三三六（BUG-286）：同上——题目打开也必须经门面发射 interview_open。 */
      if (!id) return null;
      var zoQ336 = window.ZF_M7 && window.ZF_M7.openQuestion;
      if (typeof zoQ336 === 'function') { zoQ336(id, ZO_M7.session && ZO_M7.session.id); return null; }
      return m7OpenQuestion(id, ZO_M7.session && ZO_M7.session.id);
    }
    case 'open-node': return id ? openNode(id) : null;
    case 'open-project': {
      if (!id) return null;
      if (window.ZF_M6 && window.ZF_M6.openDetail) { window.ZF_M6.openDetail(id); return null; }
      return nav('projects');
    }
    case 'go-knowledge': return nav('knowledge');
    case 'cmp-tag':
      if (val) return m7OpenCompare(val);
      return m7OpenCmpPicker();

    case 'new-session': return m7OpenSessionModal();
    case 'edit-session': return m7OpenSessionModal(id || (ZO_M7.session && ZO_M7.session.id));
    case 'ask-del-session':
      ZO_M7.confirmDel = id || (ZO_M7.session && ZO_M7.session.id);
      if (ZO_M7.session) m7PaintSession(ZO_M7.session, ZO_M7.questions || []);
      return null;
    case 'cancel-del':
      ZO_M7.confirmDel = null;
      if (ZO_M7.session) m7PaintSession(ZO_M7.session, ZO_M7.questions || []);
      return null;
    case 'confirm-del-session':
      return m7DeleteSession(id || ZO_M7.confirmDel);
    case 'restore-session': return m7RestoreSession(id);
    case 'export-session': return m7ExportSession(id || (ZO_M7.session && ZO_M7.session.id));

    case 'new-question': return m7OpenQuestionModal(id || (ZO_M7.session && ZO_M7.session.id));
    case 'edit-question':
      return m7OpenQuestionModal(ZO_M7.session ? ZO_M7.session.id : null, id);
    case 'ask-del-question': {
      var acts = el.parentNode;
      if (!acts) return null;
      if (!acts.dataset.m7Prev) acts.dataset.m7Prev = acts.innerHTML;
      acts.innerHTML = '<button type="button" class="zf-iv-chip on" data-m7-act="confirm-del-question" data-m7-id="' + m7e(id) + '">确认删除</button>' +
        '<button type="button" class="zf-iv-chip" data-m7-act="cancel-del-question">取消</button>';
      return null;
    }
    case 'cancel-del-question': {
      var box = el.parentNode;
      if (box && box.dataset.m7Prev) { box.innerHTML = box.dataset.m7Prev; delete box.dataset.m7Prev; }
      return null;
    }
    case 'confirm-del-question': return m7DeleteQuestion(id);

    case 'toggle-result': {
      var arr = ZO_M7.filters.result || [];
      var i = arr.indexOf(val);
      if (i >= 0) arr.splice(i, 1); else arr.push(val);
      ZO_M7.filters.result = arr;
      ZO_M7.search = null;
      return m7RenderList();
    }
    case 'clear-filter':
      ZO_M7.filters = { company: '', time: 'all', from: '', to: '', result: [], kw: '' };
      ZO_M7.search = null;
      return m7RenderList();
    case 'search': {
      var kw = (q('#zoIvSearchInput') || {}).value || '';
      ZO_M7.filters.kw = kw;
      if (!kw.trim()) { ZO_M7.search = null; return m7RenderList(); }
      return m7DoSearch(kw);
    }
    case 'clear-search':
      ZO_M7.search = null; ZO_M7.filters.kw = '';
      return m7RenderList();
    case 'toggle-trash':
      ZO_M7.expanded.__trash = !ZO_M7.expanded.__trash;
      return m7PaintTrash();
    case 'fold': {
      var p = q('p', el.parentNode);
      var on = el.classList.toggle('on');
      if (p) p.classList.toggle('zf-iv-open', on);
      el.textContent = on ? '收起' : '展开';
      return null;
    }

    case 'add-tag': return m7OpenTagModal(el.dataset.m7Obj || 'session', id);
    case 'pick-tag': { var inp = q('#zoIvTagName'); if (inp) { inp.value = val; inp.focus(); } return null; }
    case 'detach-tag': return m7DetachTag(val);
    case 'save-tag': return m7SaveTag();

    case 'new-rel': return m7OpenRelModal();
    case 'save-rel': return m7SaveRel();
    case 'new-rel-project': return m7OpenRelProjectModal();
    case 'save-rel-project': return m7SaveRelProject();
    case 'del-rel': {
      if (!el.dataset.m7Prev) el.dataset.m7Prev = el.textContent;
      el.textContent = '确认解除';
      el.className = 'zf-iv-chip on';
      el.setAttribute('data-m7-act', 'del-rel-confirm');
      return null;
    }
    case 'del-rel-confirm': return m7DeleteRel(id);

    case 'set-standard': return m7SetStandard(el.dataset.m7Ver || '原始');
    case 'set-speak': return m7SetSpeak(val);
    case 'save-thread': return m7SaveThread();
    case 'edit-answer': return m7OpenAnswerModal(el.dataset.m7Ver || '原始');
    case 'save-answer': return m7SaveAnswer();
    case 'save-session': return m7SaveSession();
    case 'save-question': return m7SaveQuestion();
    case 'close-modal': return m7CloseModals();
    default: return null;
  }
}

/* ---------- 删除 / 恢复 / 关系 / 状态写入 ---------- */
function m7DeleteSession(id) {
  if (!id) return null;
  if (m7BusyGuard()) return null;
  API.ivDelete('session', id).then(function () {
    m7Done();
    ZO_M7.confirmDel = null;
    ZO_M7.view = { kind: 'list', id: null, tag: null };
    toast('场次已移入回收站，30 天内可在「已删除」里恢复');
    try { history.replaceState(null, '', '#interviews'); } catch (e) {}
    return m7Load(true).then(function () { m7RenderList(); });
  }).catch(function (e) { m7Done(); toast('删除失败：' + m7ServerMsg(e)); });
  return null;
}
function m7DeleteQuestion(id) {
  if (!id) return null;
  if (m7BusyGuard()) return null;
  API.ivDelete('question', id).then(function () {
    m7Done();
    toast('问题已删除，本场问题数 −1');
    var sid = ZO_M7.session && ZO_M7.session.id;
    if (ZO_M7.view.kind === 'question') { ZO_M7.view = { kind: 'session', id: sid, tag: null }; }
    return m7Load(true).then(function () { if (sid) m7RenderSession(sid); else m7RenderList(); });
  }).catch(function (e) { m7Done(); toast('删除失败：' + m7ServerMsg(e)); });
  return null;
}
function m7RestoreSession(id) {
  if (!id) return null;
  if (m7BusyGuard()) return null;
  API.ivRestore('session', id).then(function (r) {
    m7Done();
    toast(r && r.questionsRestored ? ('已恢复场次与 ' + r.questionsRestored + ' 个问题') : '已恢复该场次');
    return m7Load(true).then(function () { m7RenderList(); });
  }).catch(function (e) { m7Done(); toast('恢复失败：' + m7ServerMsg(e)); });
  return null;
}
function m7DeleteRel(id) {
  if (!id) return null;
  if (m7BusyGuard()) return null;
  var qid = ZO_M7.question && ZO_M7.question.id;
  API.ivRelRemove(id).then(function () {
    m7Done();
    toast('已解除这条关联');
    return m7Load(true).then(function () { if (qid) m7RenderQuestion(qid); });
  }).catch(function (e) { m7Done(); toast('解除失败：' + m7ServerMsg(e)); });
  return null;
}
function m7SetStandard(ver) {
  var qq = ZO_M7.question;
  if (!qq) return null;
  var text = ver === '原始' ? (qq.original_answer || '') : (qq.upgrade_answer || '');
  if (!text) { toast('这一版还没有正文，先补一条再设为标准答案'); return null; }
  if (m7BusyGuard()) return null;
  /* 视图已暴露 standard_answer_id/standard_answer_version（SQL #14/#17），但「按版本拿 answer id」
     仍没有直读列：先按 (question_id, version_type) 回传同一段正文做 upsert 拿到 id，再调
     set_standard 标这一条，绝不拿空正文覆盖已有内容；旧版本由服务端单事务自动降为普通 */
  API.ivUpsertAnswer({ question_id: qq.id, version_type: ver, content: text }).then(function (r) {
    if (r && r.id) return API.ivSetStandard(qq.id, r.id).then(function () { return r; });
    return API.ivUpsertAnswer({ question_id: qq.id, version_type: ver, content: text, is_standard: true });
  }).then(function (r) {
    m7Done();
    ZO_M7.stdVer = ver;
    toast('已把「' + ver + '」设为标准答案' + (r && r.clearedStandards ? ('，清掉 ' + r.clearedStandards + ' 条旧标记') : ''));
    return m7Load(true).then(function () { m7RenderQuestion(qq.id); });
  }).catch(function (e) { m7Done(); toast('设置失败：' + m7ServerMsg(e)); });
  return null;
}
function m7SetSpeak(val) {
  var qq = ZO_M7.question;
  if (!qq || !val) return null;
  var db = M7_SPEAK_DB[val] || val;
  if (m7BusyGuard()) return null;
  API.ivUpsertQuestion({ id: qq.id, speakable: db }).then(function () {
    m7Done();
    toast('可讲状态已改为「' + val + '」');
    return m7Load(true).then(function () { m7RenderQuestion(qq.id); });
  }).catch(function (e) { m7Done(); toast('保存失败：' + m7ServerMsg(e)); });
  return null;
}
function m7SaveThread() {
  var qq = ZO_M7.question;
  if (!qq) return null;
  var t = m7Val('Thread').trim();
  var prev = m7Val('Prev') || null;
  if (m7BusyGuard()) return null;
  API.ivUpsertQuestion({ id: qq.id, thread_topic: t, prev_question_id: prev }).then(function () {
    m7Done();
    toast('串题已保存' + (t ? ('（主题：' + t + '）') : '（已清空主题）'));
    return m7Load(true).then(function () { m7RenderQuestion(qq.id); });
  }).catch(function (e) { m7Done(); toast('保存失败：' + m7ServerMsg(e)); });
  return null;
}
function m7DoSearch(kw) {
  if (!kw.trim()) return null;
  if (ZO_M7.busy) return null;
  ZO_M7.busy = true;
  API.ivSearch(kw.trim()).then(function (r) {
    m7Done();
    ZO_M7.search = r || { items: [], total: 0, query: kw };
    m7RenderList();
  }).catch(function (e) {
    m7Done();
    ZO_M7.search = { items: [], total: 0, query: kw, err: m7ServerMsg(e) };
    m7RenderList();
  });
  return null;
}

/* ---------- 空态：V3 没有目标问题 ---------- */
function m7PaintQuestionEmpty() {
  var host = m7Shell('q');
  if (!host) return;
  host.innerHTML = '<div class="zf-iv-detail"><div class="zf-iv-crumb"><span class="zf-iv-link" data-m7-act="open-list">← 返回面试场次</span></div>' +
    '<div class="zf-iv-empty"><strong>还没有选中的面试问题</strong>从面试库点进某一场、再点其中一题，这里会显示原始回答、升级版回答与关联知识节点。' +
    '<div style="margin-top:8px"><button type="button" class="zf-iv-chip" data-m7-act="open-list">去面试库</button></div></div></div>';
}

/* ================= 节点页「★项目与面试」组 ================= */
function zoM7NodeGroupPaint() {
  var nodeId = current.nodeId;
  var box = q('#block-relations');
  if (!nodeId || !box) return;
  var old = q('#zoM7NodeGroup');
  if (old && old.parentNode) old.parentNode.removeChild(old);
  var host = document.createElement('div');
  host.id = 'zoM7NodeGroup';
  host.className = 'zf-iv-sec zf-iv-nodegrp';
  host.innerHTML = '<h3>★ 项目与面试<span class="zf-iv-badge">读取中</span></h3>';
  var anchor = q('.relation-grid', box);
  if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(host, anchor.nextSibling);
  else box.appendChild(host);
  API.ivRelationsByNode(nodeId).then(function (rs) {
    var list = rs || [];
    /* 批次78 F06：节点页 ★ 组补「★ 标准答案·版本」徽标（按问题 id 回读视图，失败降级为无徽标） */
    var qids = list.map(function (r) { return r.question_id; }).filter(Boolean);
    var paintRows = function (stdMap) {
      var html = '<h3>★ 项目与面试<span class="zf-iv-badge">' + list.length + ' 条面试考察记录</span>' +
        /* QA 批次48 观察项：有考察记录时「去面试库」直达该题 V3（第一条记录），无记录时才落到列表 V1 */
        '<button type="button" class="zf-iv-chip" style="margin-left:auto" data-m7-act="' + (list.length ? 'open-question' : 'open-list') + '"' + (list.length ? ' data-m7-id="' + m7e(list[0].question_id) + '"' : '') + '>去面试库</button></h3>';
      if (!list.length) {
        html += '<div class="zf-iv-empty"><strong>这个节点还没有被面试考察过</strong>在面试库的问题页把题挂到本节点，这里会出现「面试考察记录」。</div>';
      } else {
        html += '<div class="zf-iv-qlist">';
        list.forEach(function (r) {
          var sv = stdMap && stdMap[r.question_id];
          html += '<div class="zf-iv-qrow" role="button" tabindex="0" data-m7-act="open-question" data-m7-id="' + m7e(r.question_id) + '">' +
            '<div class="zf-iv-seq">' + m7e(r.seq) + '</div>' +
            '<div class="zf-iv-qmain"><p>' + m7e(r.question || '') + '</p>' +
            '<div class="zf-iv-tags"><span class="zf-iv-badge">' + m7e(r.company || '') + (r.position ? ' · ' + m7e(r.position) : '') + '</span>' +
            '<span class="zf-iv-badge">' + m7e(m7date(r.happened_at)) + '</span>' +
            (sv ? '<span class="zf-iv-badge amber">★ 标准答案' + (sv.ver ? '·' + m7e(sv.ver) : '') + '</span>' : '') +
            (r.note ? '<span class="zf-iv-badge outline">' + m7e(r.note) + '</span>' : '') + '</div></div></div>';
        });
        html += '</div>';
      }
      host.innerHTML = html;
    };
    if (!qids.length || !API.ivStdVersions) { paintRows(null); return null; }
    return API.ivStdVersions(qids).then(function (rows) {
      var m = {};
      (rows || []).forEach(function (x) { if (x && x.id) m[x.id] = { ver: x.standard_answer_version || '' }; });
      paintRows(m);
    }).catch(function () { paintRows(null); });
  }).catch(function (e) {
    host.innerHTML = '<h3>★ 项目与面试<span class="zf-iv-badge red">暂不可读</span></h3>' +
      '<div class="zf-iv-empty"><strong>面试考察记录读取失败</strong>' + m7e(m7ServerMsg(e)) +
      '<div>' + m7e(m7ReadHint(e)) + '</div></div>';
  });
}

/* ================= BUG-135：区块来源页码 ================= */
/* 阅读态：有页码就在内容下方挂一枚只读标记；编辑态：换成可输入的页码行。
   两者都放在 .block-content 之外（contentEditable 里塞 input 会被当正文序列化）。 */
function zoB135Block(nodeId, blockId) {
  var list = (D.blocks && D.blocks[nodeId]) || [];
  return list.filter(function (b) { return String(b.id) === String(blockId); })[0] || null;
}
function zoB135PageOf(nodeId, blockId) {
  var b = zoB135Block(nodeId, blockId);
  return b && b.source_page != null ? String(b.source_page) : '';
}
function zoB135Clear(sec) {
  qa('.zf-src-page, .zf-src-page-edit', sec).forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); });
}
function zoB135Paint(sectionSel, block) {
  var sec = typeof sectionSel === 'string' ? q(sectionSel) : sectionSel;
  if (!sec) return;
  var content = q('#understandingContent', sec) || q('.block-content', sec);
  if (!content || !content.parentNode) return;
  var old = q('.zf-src-page', content.parentNode);
  if (old && old.parentNode) old.parentNode.removeChild(old);
  var page = block && block.source_page != null ? String(block.source_page).trim() : '';
  if (!page) return;
  var tag = document.createElement('div');
  tag.className = 'zf-src-page';
  tag.innerHTML = '<span class="badge outline">来源页码 P.' + m7e(page) + '</span>';
  content.parentNode.insertBefore(tag, content.nextSibling);
}
function zoB135MaskedCount() { return 0; }
/* 进入 / 退出编辑态：为每个绑定了区块标识的区块挂一行页码输入 */
function zoB135EditMode(editing) {
  var nodeId = current.nodeId;
  qa('#page-knowledge .knowledge-block').forEach(function (sec) {
    zoB135Clear(sec);
    if (!editing || !nodeId) return;
    var content = q('#understandingContent', sec) || q('.block-content', sec);
    if (!content || !content.parentNode) return;
    var bid = content.dataset.blockId;
    if (!bid) return;
    var cur = zoB135PageOf(nodeId, bid);
    var row = document.createElement('div');
    row.className = 'zf-src-page-edit';
    row.innerHTML = '<label><span>来源页码</span><input type="text" inputmode="numeric" maxlength="20" data-b135-page="' + m7e(bid) + '" value="' + m7e(cur) + '" placeholder="例如 12 或 12-14"></label>' +
      '<small>选填；只在这次保存时写入 blocks.source_page</small>';
    content.parentNode.insertBefore(row, content.nextSibling);
  });
}
/* 收集本次改动的页码：只提交与库内不一致且有值的行（清空 = 传空串，服务端按空写 null） */
function zoB135Collect(nodeId, out) {
  qa('#page-knowledge .zf-src-page-edit input[data-b135-page]').forEach(function (inp) {
    var bid = inp.dataset.b135Page;
    if (!bid) return;
    var v = String(inp.value == null ? '' : inp.value).trim();
    if (v === zoB135PageOf(nodeId, bid)) return;
    out.push(API.blockSourcePageSet(bid, v).then(function () { return { ok: true, id: bid, page: v }; })
      .catch(function (e) { return { ok: false, id: bid, page: v, err: e }; }));
  });
}

/* ================= 初始化 ================= */
function zoM7ClickEntry(el) {
  var actEl = el.closest ? el.closest('[data-m7-act]') : null;
  if (!actEl) return false;
  m7Act(actEl.dataset.m7Act, actEl);
  return true;
}
function zoM7Init() {
  try { m7Style(); } catch (e) { console.warn('M7 样式注入失败：' + ((e && e.message) || e)); }
  try { m7ModalInit(); } catch (e) { console.warn('M7 弹窗初始化失败：' + ((e && e.message) || e)); }

  /* 捕获层优先：比 index.html 的 data-route / data-open / data-toast 先拿到点击 */
  DELEGATED.unshift.apply(DELEGATED, [
    ['[data-m7-act]', function (el) { m7Act(el.dataset.m7Act, el); }],
    ['#compareAnswersBtn', function () { m7OpenCmpPicker(); }],
    ['[data-open="interviewModal"]', function () { m7OpenSessionModal(); }],
    ['#standardAnswerBtn', function () { toast('请在下方「回答版本」里逐条设置标准答案'); }],
    ['[data-route="interviews"]', function () { m7OpenList(); }]
  ]);

  /* Enter / Space 走同一条动作链（卡片与问题行都是 role=button） */
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var t = e.target;
    var el = (t && t.closest) ? t.closest('[data-m7-act]') : null;
    if (!el) return;
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return;
    e.preventDefault();
    m7Act(el.dataset.m7Act, el);
  }, true);
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    if (!e.target || e.target.id !== 'zoIvSearchInput') return;
    e.preventDefault();
    m7DoSearch(e.target.value || '');
  }, true);

  /* 筛选下拉 / 日期：change 不算点击，单独接管 */
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t || !t.dataset || !t.dataset.m7Filter) return;
    var k = t.dataset.m7Filter;
    ZO_M7.filters[k] = t.value;
    ZO_M7.search = null;
    if (k === 'time' && t.value !== 'custom') { ZO_M7.filters.from = ''; ZO_M7.filters.to = ''; }
    m7RenderList();
  }, true);

  /* 导航包装：M7 的四个视图都在冻结路由之内，靠 view + intent 决定画哪一张 */
  var U = window.ZF_UI;
  if (U && U.navigate && !U.__zoM7Wrapped) {
    var orig = U.navigate;
    var wrapped = function (route) {
      var intent = (ZO_M7.intent && ZO_M7.intent.route === route) ? ZO_M7.intent : null;
      if (intent) ZO_M7.intent = null;
      var r = orig.call(U, route);
      try {
        if (route === 'interviews') {
          if (intent) intent.fn();
          else if (ZO_M7.view.kind !== 'list') { ZO_M7.view = { kind: 'list', id: null, tag: null }; m7RenderList(); }
          else m7RenderList();
        } else if (route === 'question-detail') {
          if (intent) intent.fn();
          else if (ZO_M7.view.kind === 'question' && ZO_M7.view.id) m7RenderQuestion(ZO_M7.view.id);
          else m7PaintQuestionEmpty();
        } else if (route === 'dashboard') {
          setTimeout(function () {
            try { m7HomeCard(); } catch (e) {}
            /* 批次78：登录后回到首页时补首载（或清掉锁屏期陈旧错误后重拉） */
            if (m7AuthStale() || (!ZO_M7.loaded && API.session && API.session())) m7Load(true).catch(function () {});
          }, 0);
        } else if (route === 'knowledge') {
          setTimeout(function () { try { zoM7NodeGroupPaint(); } catch (e) {} }, 0);
        }
      } catch (err) { console.error('M7 视图渲染失败：', err); }
      return r;
    };
    wrapped.__zoM7Wrapped = true;
    U.navigate = wrapped;
  }

  /* 首页卡片 + 首屏装载（批次78：锁屏期不发起 m7Load——guard 抛「尚未登录」会写成陈旧错误，
     登录后列表因 loaded=true 不再重试，即 KM 12-12 实测的假「尚未登录」） */
  setTimeout(function () {
    try { m7HomeCard(); } catch (e) {}
    if (API.session && API.session()) m7Load(true).catch(function () {});
  }, 0);

  document.addEventListener('zf:node-open', function () { setTimeout(function () { try { zoM7NodeGroupPaint(); } catch (e) {} }, 0); });
}

/* 深链：/interviews、/interviews/{sessionId}、/interviews/q/{questionId}、/interviews/compare?tag= */
function zoM7BootHash() {
  var h = String(location.hash || '');
  if (!h || h.indexOf('#interviews') !== 0) return false;
  var rest = h.slice('#interviews'.length);
  if (rest === '' || rest === '/') { m7OpenList(); return true; }
  var mQ = rest.match(/^\/q\/([^/?#]+)/);
  if (mQ) { m7OpenQuestion(decodeURIComponent(mQ[1])); return true; }
  var mC = rest.match(/^\/compare\/([^/?#]+)/) || rest.match(/^\/compare[?]tag=([^/?#]*)/);
  if (mC) { m7OpenCompare(decodeURIComponent(mC[1] || '')); return true; }
  var mS = rest.match(/^\/([^/?#]+)/);
  if (mS) { m7OpenSession(decodeURIComponent(mS[1])); return true; }
  m7OpenList();
  return true;
}

window.ZF_M7 = {
  openList: function () { m7OpenList(); },
  openSession: function (id) { m7OpenSession(id); },
  openQuestion: function (id) { if (!id) { m7OpenList(); return; } m7OpenQuestion(id); },
  openCompare: function (tag) { m7OpenCompare(tag); },
  bootHash: function () { try { return zoM7BootHash(); } catch (e) { console.warn(e); return false; } },
  refresh: function () { return m7Load(true).then(function () { m7RepaintCurrent(); }); },
  view: function () { return ZO_M7.view; },
  nodeGroup: function () { try { zoM7NodeGroupPaint(); } catch (e) {} },
  _state: ZO_M7
};

  (function start() {
    ensureUiStyle();
    /* 批次十三：积压缺陷清理（全部运行时注入） */
    try { zoB13Init(); } catch (e) { console.error(e); }
    /* 批次十二：挂载入口/面板就位（全部运行时注入，index.html 不动） */
    try { extInit(); } catch (e) { console.error(e); }
    /* 批次十六：BUG-069 非敏感资料「查看资料」接通正文 */
    try { zoB16Init(); } catch (e) { console.error(e); }
    /* 批次十八：资料库类型 chip 接通 + 计数 */
    try { zoB18Init(); } catch (e) { console.error(e); }
    /* 批次十九：书签直达 + 收件箱按日分组（全部运行时注入） */
    try { zoB19Init(); } catch (e) { console.error(e); }
    /* 批次二十：编辑未保存拦截 + 已删目标提示（全部运行时注入） */
    try { zoB20Init(); } catch (e) { console.error(e); }
    /* 批次二十二：BUG-083 知识树折叠/展开 + 刷新恢复 */
    try { zoB22Init(); } catch (e) { console.error(e); }
    /* 批次二十三：BUG-077 后半 区块常驻动作区 + 复制引用真复制（M3-F25） */
    try { zoB23Init(); } catch (e) { console.error(e); }
    try { zoRelHookInit(); } catch (e) { console.error(e); }
    /* 批次二十五：BUG-115 树搜索高亮/祖先展开 + BUG-116 计数为 0 隐藏 */
    try { zoB25Init(); } catch (e) { console.error(e); }
    /* 批次二十六：BUG-079 版本模块过滤/打标 + BUG-080/081 资料血缘（全部运行时注入） */
    try { zoB26Init(); } catch (e) { console.error(e); }
    /* 批次二十七：BUG-117 来源分区 + M3-F10② 区块删除确认 + 回收站区块找回 */
    try { zoB27Init(); } catch (e) { console.error(e); }
    /* 批次三十六：IT-01 / IT-07 复习字段 + 复习动作 + 到期清单（全部运行时注入） */
    try { zoB36Init(); } catch (e) { console.error(e); }
    // 离开知识页即重遮：导航后重新按服务端数据渲染区块，已揭示内容不留在 DOM 里
    var U = window.ZF_UI;
    if (U && U.navigate) {
      var origNav = U.navigate.bind(U);
      U.navigate = function (route) {
        if (GATE.on && route !== 'lock') route = 'lock';
        /* BUG-076：程序内导航（非点击）同样先拦脏状态；锁屏与留在知识页不算离开 */
        if (!GATE.on && route !== 'lock' && route !== 'knowledge' && ZO_EDIT_SNAP) {
          try { if (zoEditIsDirty()) { zoDirtyShow({ type: 'route', route: route }); return; } } catch (e) { console.error(e); }
        }
        origNav(route);
        /* 锁屏态不保留任何菜单高亮（inline navigate('lock') 会把「导出与安全」算作父级） */
        if (GATE.on) qa('.nav-item').forEach(function (n) { n.classList.remove('active'); });
        try { zoNavPlan(); } catch (e) { console.error(e); }
        try { zoMatCloseAll(); } catch (e) { console.error(e); }
        if (!GATE.on && current.nodeId && D.blocks[current.nodeId]) { try { renderKnowledge(); } catch (e) { console.error(e); } }
        /* 批次三十三：关联区随当前节点重算 —— 旧实现只有 renderAll 调 renderRelations，切节点后入边组停在上一节点 */
        if (!GATE.on) { try { renderRelations(); } catch (e) { console.error(e); } }
      };
    }
    if (U && U.openModal) {
      var origOpen = U.openModal.bind(U);
      U.openModal = function (id) { if (GATE.on) return; origOpen(id); };
    }
    /* 批次四十一（M7）：初始化（须在 navigate 包装之后，M7 的包装要在最外层） */
    try { zoM7Init(); } catch (e) { console.error('M7 初始化失败：', e); }
    // 命令面板打开时填充真实数据（原型静态结果已移除，只有真实搜索与真实节点）
    var cmd = q('#commandModal');
    if (cmd && window.MutationObserver) {
      new MutationObserver(function () {
        if (!cmd.hidden) renderCommand(q('#commandInput') ? q('#commandInput').value : '');
      }).observe(cmd, { attributes: true, attributeFilter: ['hidden'] });
    }
    var f = lockFields();
    var note = document.createElement('p');
    note.id = 'lockError';
    note.style.color = 'var(--red, #b42318)';
    note.style.marginTop = '8px';
    if (f.card) f.card.appendChild(note);
    // 重置邮件回跳：#access_token=…&type=recovery 或 #error=…（先处理，不自动进入系统）
    var rec = null;
    try { rec = API.captureRecovery(); } catch (e) { rec = null; }
    if (rec && rec.kind === 'recovery') {
      /* 验证码流上线后，邮件链接不再作为入口：丢弃内存会话，引导回站内验证码 */
      clearHash();
      try { API.signOut(); } catch (e) {}
      showLock('重置方式已改为邮箱验证码，请在登录页点「忘记密码」重新获取。');
    } else if (rec && rec.kind === 'error') {
      clearHash();
      if (rec.code && /otp_expired|access_denied/i.test(String(rec.code).replace('+', '_'))) {
        showLock('重置链接已失效，请在登录页点「忘记密码」重新获取验证码。');
      } else {
        showLock('重置链接无法识别，请在登录页点「忘记密码」重新获取验证码。');
      }
    } else if (API.session()) {
      boot().catch(function (e) { showLock(); var n = q('#lockError'); if (n) n.textContent = e.message; });
    } else {
      showLock();
    }
  })();

  /* ================= 批次四十二（模块化基座）：极薄动态加载器 =================
     约定：app/mod-*.js 各自独立 IIFE，用 window.ZF_MOD.define(name, def) 注册；
     本文件此后只允许改「下面这张注册表加一行」，功能代码一律写进模块文件。
     加载器不承载任何业务逻辑：只提供宿主 API 与 ready / render 两条广播。 */
  var ZF_MOD_FILES = [
    'b271',                                     /* 批次二九二（BUG-271）：openNode 慢网就绪守卫——boot await 链（schema→loadAll）未走完的窗口内，D.active/modulesActive 未赋值致 renderKnowledge→moduleNodes 抛 TypeError（Cannot read 'filter'）；模块（首位注册先执行）就绪判据 D.modules/D.nodes 非空数组：未就绪时 openNode 降级提示+排队、就绪自动重放；DOM 捕获层截停树节点/目录行/jump/关联/书签/复习等入口点击、宿主 API openNode 收口；就绪后零干预。配套 app.js var D 字面量补 active:[]/modulesActive:[]（t=0 兜底）。零 SQL */
    'b231',                                     /* 批次二三一：BUG-231 面试页 settle 期加载态——首刷（含 #interviews 深链整页重载）在 M7 数据未就绪前先呈「正在加载面试库…」并隐藏冻结假空态 .position-note；真实内容落笔即自动让位，不遮蔽 M7 自己的空态/错误态；零 SQL */
    'b256',                                     /* 批次二五六：BUG-250/251 快照页加载期空态口径——数据未就绪（D.stats==null 且无真实卡片）且快照页在场时加 zfb256-loading 类：列表注入「正在加载快照…」占位、b103 chips/窗口提示整排隐藏换「快照加载中…」、分布数字/进度条隐藏换「加载中…」；就绪判据同 b205 baseLoaded（D.stats!=null），就绪即摘类让位、真·空库恢复原生「尚无快照」；零 SQL */
    'core',
    'tag',                                      /* 批次八十：标签库管理接线（M3-F20 改名/合并/删除；M3-F22 使用计数 + 0 使用筛选与批量解绑；零 SQL，缺 RPC 时优雅降级） */
    'it04', 'it05', 'it13',                     /* A：零 SQL */
    'it02', 'it03', 'it10', 'it11', 'it12',     /* B：SQL #19 配套，缺 SQL 时模块内优雅降级提示 */
    'it14',                                     /* 批次五十二：关联写入链路 6 条（SQL #22 配套，缺 SQL 时优雅降级） */
    'it15',                                     /* 批次五十七：节点/区块信息组 6 条（来源四项/别名/块引用链接/区块标签属性/更新时间） */
    'it16',                                     /* 批次六十一：BUG-161 / DEV-08 节点页右侧信息栏（关联计数/只读属性/标签/附件空态） */
    'it17',                                     /* 批次六十二：BUG-157 / DEV-03 节点附件上传（SQL #23 配套，缺 SQL/桶时优雅降级） */
    'it18',                                     /* 批次六十三：BUG-156 事件流渲染修复（状态流水纯净化+旧→新+对象名解析，足迹同源，零 SQL） */
    'it19',                                     /* 批次六十四：批次60 新发现#4 待连接删除入口（SQL #24 fn_link_delete 配套，缺 SQL 时优雅降级） */
    'it20',                                     /* 批次七十：M3-F13 区块来源录入 + M9-F31 来源标记（SQL #25 fn_block_source_set 配套，缺 SQL 时优雅降级） */
    'it21',                                     /* 批次七十一：M3-F10 区块类型字典（前端常量+本机自定义）+ M3-F26 区块属性折叠小节与随块复制/移动（SQL #9v2 既有 RPC，零新 SQL） */
    'it22',                                     /* 批次七十二：M3-F11 表格行列增删 + M3-F16 区块编辑痕迹（更新于+最近变更，复用 ZF_EV）+ BUG-181 节点删除入口 + BUG-183 390px 溢出修复（零新 SQL） */
    'b74',                                      /* 批次七十四：M5-F04 设置当前位置（服务端互斥 fn_node_bookmark_set，SQL #26 配套，缺 SQL 时前端降级）+ M1-F11 首屏空态模板含示例 + M5-F08 快照按模块隔离 */
    'it23'                                      /* 批次七十三：关联域四件 M4-F08 失效标红 / M4-F09 可信度展示编辑筛选 / M4-F10 去重提示 / M4-F11 附加信息字段化（矛盾待裁决 verdict 两键待 SQL #27）+ BUG-179 待连接删除三态门禁 */,
    'b76'                                      /* 批次七十六：M8-F02 收件箱三条出口（补内容/建节点/忽略，均可撤回）+ M9-F03 仅存为原始资料（fn_material_add，零新 SQL）+ M9-F07 预览期微调（改名/剔除/改归属/例外策略/改判入箱）+ M8-F07 残项 资料改动前提示影响节点数（缺 fn_material_update 时如实降级，不假装保存成功） */,
    'b75'                                      /* 批次七十五：M2-F10 结构变动预演（模块改名/归档确认门，fn_module_impact+待确认导入匹配，取消零变动）+ M5-F12 通用事件流水（复用 ZF_EV 渲染的全类型视图+类型/节点/日期筛选）+ BUG-180 标签事件类型与完整标识（mod-it18 扩展） */,
    'b77',                                     /* 批次七十七：M9-F26 搜索命中高亮与跳转定位 + M9-F35 模板版本号导出（零新 SQL，纯前端） */
    'b84',                                     /* 批次八十四：BUG-184 确认写入持久冲突横幅接管（真实写库，替代 8s 静默布防）+ BUG-182 导入确认镜像接管（不依赖闭包 lastPlan，防双写）+ BUG-185 完整备份 fn_backup_full 导出 + 恢复预检清单逐表哈希对账（篡改逐项红字指出，零静默「—」） */
    'b86',                                     /* 批次八十六：M8-F09 原始资料转目录 + M8-F10 收件箱老化与分流 + M9-F13 逐节点策略覆盖 + M9-F22 备份提醒与提前 */
    'm6'                                       /* 批次八十七：M6-F02 两日期必填统一闸门（projectUpsert 包装）+ 字段可增删（自定义字段分区，SQL #29 配套，缺 SQL 时优雅降级）+ F11 反推弹窗日期注入保链 */,
    'm6x'                                      /* 批次九十一：M6-F07 产出物独立关联（前端卡片化+项目级引用预展，逐条独立追踪待 SQL #30）+ F09 盲区回写（localStorage 化待确认清单，跨设备同步待 SQL #31）+ F10 归档不失效（归档横幅+关联保留确认） */,
    'b91',                                      /* 批次九十一：M2-F06 跨层级拖拽 + M2-F07 复制节点或子树 + M3-F17 节点拆分（纯前端编排）+ M3-F18 节点合并（SQL #32 配套，缺 SQL 时优雅降级） */
    'b94',                                      /* 批次九十四：IT-09 乐观锁前端中央接管（SB.rpc 注入 p_expect_rev + 冲突提示「该内容已被另一处修改」不静默覆盖）+ IT-07 标签层级父子聚合与同义词钩子（SQL #33 配套，缺 SQL 时只读降级）；IT-10/IT-11 已上线仅验证 */
    'b95',                                      /* 批次九十五：BUG-186 模块工具栏上下文漂移（页面服从 current 双闸：进模块页同源校验 + 治理按钮 window-capture 拦截校正重放）+ BUG-187 我的理解区块空态接管（hidden 观察转 BUG-033 空态，首次录入走 fn_block_create）；BUG-188 拖拽重接线在 mod-b91 内 */
    'b103',                                     /* 批次一〇三：M5-F11 快照清理真实现（卡片删除二次确认 fn_version_delete + 保留规则弹窗 fn_version_retention_set/fn_versions_purge，SQL #35 配套，缺 SQL 时置灰降级点按重探）+ BUG-177 快照手动/自动/里程碑筛选 chips 与里程碑徽标（模块隔离沿用 b74） */
    'b104',                                     /* 批次一〇四：M9-F36 类型字典库侧落地（SQL #36 配套：三处渲染同源 fn_type_keys——新增区块下拉/关联类型下拉/类型字典面板接管；显示名改名不改存储值 fn_type_rename；停用启用 fn_type_set_disabled；locked/已被使用禁删 fn_type_delete；本机自定义一次性并库迁移；缺 SQL 时零 DOM 改动回退 it21/静态现状，点按重探免刷新激活） */
    'b112'                                      /* 批次一一二：前端四修+顺手小项——①资料库删除入口（fn_material_delete 逐字确认+引用计数+storage 对象清理，缺 SQL 置灰降级点按重探，契约待批次111 核对）②BUG-173 登录后锁屏卡残留（未锁有会话时 lock 路由改投 dashboard）③BUG-139 面试深链/列表假空（popstate/hashchange 后置纠偏重放 M7 bootHash）④IT-10 EXT 缓存失效（refresh 链前置 extLoad(true)）⑤toast 同文案去重+真实导航时关闭 mod 弹窗 */,
    'b113'                                      /* 批次一一三：M9-F30 导入中心三选一逐段处置 + 原稿真留档——①未识别痕迹逐段选「剥离/转收件箱/保留为自定义区块」，写库在 SB.rpc 唯一收口按逐段选择改写 p_plan（剥离移出 newPending、转收件箱保留入 pending_items source_type=inbox、保留为自定义区块合成 update 型 nodeOp type='自定义' 且不带 tags）②确认写入后自动在资料库留档一条原稿（fn_material_add，标题与正文均带完整批次号、正文含原稿全文，v_materials 可见、可按批次号反查）③批次列表补全完整批次号 + 「查原稿/复制批次号」，并追加「导入批次历史（含已撤销）」区——撤销只回滚内容、历史行不删；④「AI 对话整理稿」页签运行时接线（index.html 冻结） */,
    'b121'                                     /* 批次一二一：两处「筛选后计数不更新」修复（QA 批次117）——①M7-F08 面试复盘搜索态计数随搜索结果实时变化（包装 ivSearch 捕获 + #page-interviews observer，按去重 sessionId=场数/items.length=题数重写 #zoIvListCount，空命中「共 0 场 · 0 题」，query 一致才覆盖防全局搜索页污染）②BUG-156 复测状态流水计数守卫（render/筛选 change 后经门面重跑幂等 paintFlow/paintAll，data-b121-guard 标记；线上实测原逻辑已正确，守卫消除残余时序可能） */,
    'b127'                                     /* 批次一二七：①BUG-200/M7-F05 同类问题对比列表页空池修复（window 捕获层拦截 #compareAnswersBtn，拉 v_interview_questions 按 id 并集暂存 ZO_M7.questions 后同步重放点击、跑完即还原，session 标签路径不动，拉取失败回退修复前行为）②来源分区条目级删除（.zf-src-item[data-block-id] 注入独立删除按钮，二次确认走 fn_block_delete 软删回收站，零新 SQL，缺 RPC/无权限按错误码降级文案，删尽后分区自消失） */,
    'b131'                                     /* 批次一三一：BUG-213 M7 题目级挂标签补 UI 生产端（题目新增/编辑弹窗注入标签多选块，标签池取 fn_tag_list 全库字典；落库包装 ivUpsertQuestion 按差量调 fn_interview_tag_add/detach('question')，只改标签时 window 捕获接管 save-question 后重放关窗+refresh；不动 m7TagPool/对比消费端与 session 标签路径，零新 SQL） */,
    'b134'                                     /* 批次一三四：M7-F01 单场面试档案两缺口——①整场复盘总结（场次新建/编辑弹窗注入多行文本 + 详情页「整场复盘总结」节回显；写库 fn_interview_session_summary_set，读走 v_interview_session_ext，SQL #41 配套，缺 SQL 时本机暂存降级，复盘四项原样不动）②标签进新建/编辑表单（同一标签库多选，落库复用 ivTagAdd/ivTagDetach('session') 差量写入；只改总结/标签时 window 捕获接管 save-session 规避「没有改动，未提交」，不动 m7TagPool 与 mod-b131 题目级链路） */,
    'b133'                                     /* 批次一三三：BUG-214 整页重载进 #interviews 首刷假空态（根源：M7 首刷只由 boot() 的 await 链走到 bootHash 才触发，冻结页「暂无面试场次」只由 m7Shell 隐藏 → boot 慢/失败窗口里只剩假空态；修法：boot 链之外幂等「首刷保底重放」——页面 active + hash #interviews + 有登录态 + #interviewMain 无已落笔内容时直接调 ZF_M7.bootHash()，定时梯度/渲染广播/load·pageshow·hashchange·popstate/observer 多触发点，最多 10 次）+ BUG-215 场次标签弹窗「已挂标签」快照陈旧（m7OpenTagModal 读 ZO_M7.session.tags，而 m7Load 只替换 sessions、m7RenderSession 异步 → 重开弹窗早于返回即旧标签；修法取「加标签成功后就地更新快照」：包装 API.ivTagAdd/ivTagDetach，成功回调里就地并入/摘出 ZO_M7.session·sessions·question·questions 的 tags，原 promise 原样返回，不接管点击、不动标签业务逻辑与对比视图） */,
    'b134x',                                   /* 批次一三四（施工线1）：BUG-221/BUG-215 原生日期 picker 穿透点击误关弹窗——通用外侧点击守卫（document 捕获相位拦遮罩 click；BUG-221 的 mod-project.js 站内两条关闭路径已同批接入 mod-core 守卫状态机） */
    'b224',                                    /* 批次一三五（BUG-224 修复批 · 施工线1）：M6-F09 盲区面板补「转新节点」——两态（本机 localStorage 降级 / 库端 SQL #31 激活）每条盲区条目注入「转新节点」按钮，弹窗选模块/父节点后经 fn_node_create(+fn_block_create) 建节点、条目有来源项目时 fn_project_link_node 回链，条目按既有 resolve 语义移出待处理（本机写 resolved 并补记 nodeId；库端 fn_project_blind_resolve p_action='assign'）；不改 mod-m6x.js，零新 SQL */
    'b139'                                     /* 批次一三九：M6 项目详情四缺陷——①BUG-226 深链/刷新进项目详情被 boot 兜回 dashboard（boot 窗口期幂等深链接管重放，用户手势即停）②BUG-227 失败/空记录空态清残留（标题复位+清 page-actions+摘横幅+置空 M6.detail 断 m6x 重注入数据源）③BUG-228 横幅 deleted_at 优先（已删除改显删除态口径，未删除归档保留原文案）④BUG-229 关联弹窗节点下拉过滤 deleted_at IS NULL（归档保留可选） */
    ,'b205'                                     /* 批次二〇五：BUG-205 操作流水面板扩窗（突破「最近 40 条」窗口）——纯前端零新 SQL，v_events 只读视图 PostgREST keyset 分页（created_at=lte 锚点，每页 200 条），统一事件仓库合并写回 D().events 令筛选作用于全量；状态视图续接 it18 slice(0,50) 帽以外、全部事件视图续接 b75 slice(0,200) 帽以外并移除「仅显示前 200 条」提示；操作条四态（加载更早/加载中/失败重试/见底「已到最早记录·库内共 N 条」）；三层接管（门面包装+render 监听+observer）+ 签名幂等防循环；拉取失败 err 态重试不炸不白屏 */
    ,'b236'                                     /* 批次二三六（M4 域收口）：①BUG-214 关联枢纽「当前取数节点」指示条+select 直切+「查看该节点」，类型组空但该节点有此类型入边时补「另有 N 条入边见『被引用』组」提示（129b 旁证口径矛盾收口）②BUG-216 关联删除入口三处（[data-rel-id] 行内/节点页卡片/编辑关联弹窗脚）+二次确认+fn_relation_delete（零新 SQL）；it14 同款三通道触发幂等注入 */
 ,'b262'                                     /* 批次二六二（M8-F13 增强）：挂载条目「名称+知识说明」两行展示+点击开详情层（#zfB262Detail）不直接跳转、详情内「在新标签页打开」；上传面板注入说明字段（app.js extDoUpload 落库后模块补写 desc 到 IndexedDB meta）；既有记录无说明显「—」优雅降级、内置项同口径；window 捕获相位拦截 [data-ext-open]（先于 document 捕获分发器）。零新 SQL、零服务端写入 */
    ,'b260'                                     /* 批次二六〇：BUG-253 全局搜索「首搜零结果、清空重搜才出」——①window 捕获相位 IME 组词守卫（isComposing 中间态不进 renderCommand/renderSearch，只搜提交后文本）②ZF_API.search 按来源分桶序号（旧词响应迟到吞掉不覆写新词结果；cmd 桶失败改画「搜索失败…请重试」不冒充「没有匹配结果」）③ZF_API.ivSearch 搜索页链按最近请求词比对（search 已换词、ivSearch 迟到响应吞掉），M7/对比选择器透传；零 SQL，index.html 不动 */
    ,'b252'                                     /* 批次二五八：BUG-252 待确认域三症状——①乐观确认（RPC 成功即本地移出 D.pending + 统计减一 + 全量计数按真值重画 + 15s/250ms guard 重贴确认态）②误报 toast 兜底（成功窗口内「标记失败：Maximum call stack…」改写为如实提示）③跳转落点锚定（140/420/900/1600ms 定位目标行、展开折叠分组、scrollIntoView 居中 + amber 高亮 2.4s）；体验层只读，零新 SQL、零服务端写入、index.html 不动 */
    ,'b272'                                     /* 批次二七二（M8-F13 扩展）：挂载条目自定义命名+大类归属+大类间移动+链接挂载——预置「面试文件/项目文件/学习文件」三大类+兜底「未分类」（虚拟不可删），大类清单与折叠态存 localStorage zf.mountcats.v1（IndexedDB schema 版本不动）；条目归属存 meta.cat（存量读时归未分类=幂等迁移）；面板 #zfExtRows 按大类分组（标题行名称+条目数，可折叠跨刷新记忆，签名幂等防自激）；详情层注入名称/大类编辑（保存即改名/移动）；新增「挂载仓库里的网页链接」区块（url 条目无 blob，打开/删除由本模块接管）；行显示以 IndexedDB 为真值修正 EXT.userRows 陈旧缓存。零新 SQL、零服务端写入 */
    ,'b302'                                     /* 批次三〇二：M1-F10 最近足迹两栏真实现（最近打开/最近修改，各含节点·项目·面试）+ BUG-180 一并核——chips 克隆替换杀 index.html:1776 演示监听；dashboard 激活时 API.events(60) 新鲜拉取（3s 节流）令「打开后进打开栏首位」成立；修改栏只收 create/update/status 服务端落库事件=「仅保存成功才进」；包装 ZF_M6.openDetail / ZF_M7.openQuestion/openSession 经 fn_event_add 发射 project_open/interview_open（同类同对象去重）；detail.probe 探针行跳过。零新 SQL，index.html 不动 */
    ,'b273'                                     /* 批次三〇八：BUG-273 模块页原始总大纲区「查看原资料」跳转接线——认领 data-toast 占位按钮（摘属性+真 handler），v_material_links(relation='derived') 按模块存活节点反查资料（命中数取众数），回退 batches.created_module_ids→b113 留档资料「导入原稿·批次 <id>」；跳转 nav('inbox')+点 #resourceTabBtn+复位「全部资料」chip，[data-zf-material-open]/[data-reveal-material] 行锚 scrollIntoView 居中+琥珀高亮 2.4s；定位不到诚实 toast 不冒充。零新 SQL，index.html 不动 */
    ,'b290'                                     /* 批次三四五（BUG-290 / M4-F13-①）：跨端建链后被引用组不实时——v_relations 轻量轮询（默认 4s，ZF_B290_MS 可调），签名有差才替换 D.relations 并精准重渲关联域（renderRelations 本体 + 导航计数 + emit('render')）；数据未就绪/上一拍未归自动跳过，页面隐藏不跳过（对端常是后台页签）。零 SQL，index.html 不动 */
    ,'b274'                                     /* 批次三〇八：BUG-274 节点编辑入口寄生修复——生产库 19 存活节点中 12 无「我的理解」区块（含 12-04 种子，真实可达：UI 新建空白骨架/导入模板无该区块/直接 API），#editNodeBtn 寄生该区块头、无区块时 0×0 恒不可达；在节点操作栏 .node-title-actions（固定区块）注入恒可达入口 #zfB274EditBtn，点击委派 #editNodeBtn 原处理器（单一逻辑源），MutationObserver 同步编辑/保存标签态。零新 SQL，index.html 不动 */
    ,'m2'                                       /* 批次三四四（CP2 / M2-F03）：节点结构路径口径统一——包装 ZF_API.createNode，调用方未给 path 时按「模块名 / 祖先链(parent_id) / 自身」派生 p_path 落库（只认结构，绝不取用户填的「位置说明」文本）；修前建节点固定传 path:null、线上新节点落库 path=null，M2-F03「路径正确」不成立。零新 SQL、index.html 不动 */
    ,'b352'                                     /* 批次三五二（BUG-293 全库体检条带分组计数可点开明细 + BUG-294 快照卡/右栏响应式）：体检条带 7 个分组计数 chip 化（计数口径与 zoCov 同源不另立），点计数开明细清单、条目名可点跳转（节点/资料/待确认）；快照卡 max-width:100% 修 320px 文档级横向滚动，≥1081px 右栏钳 320px。零 SQL、index.html 不动 */
    ,'b355'                                     /* 批次三五五（批355b·方案A）：挂载 HTML 服务端链接清单 mount_links 前端接线——REST 表直连（零 RPC 零视图）；#zfExtPanel 注入「云端链接清单」创建区块（URL+名称+描述+大类四要素写服务端）；服务端条目并入 b272 分组渲染（按大类名匹配，无同名本地大类补临时分组）；知识总览 #zfExtChips 与资料架 #zfExtShelfList 同步追加云端 chip，点击即跳转；行内编辑弹窗（z:145 压面板）改名称/URL/描述/大类，删除两次点击确认；与 b272 本地挂载并存零改动。零新 SQL、index.html 不动 */
    ,'b359'                                     /* 批次三五九（功能增强）：挂载条目分类/描述体验三件修——①内置条目（builtin:six-sigma-ch1）收编进云端清单（首登自动播种 mount_links 行，随后置 ZF_B359_HIDE_BUILTIN 隐藏硬编码内置项，用户删了云端行则回退显示内置、不重播种）；②b272 编辑表单补「描述」字段（与挂载时 desc 同字段）；③#zfExtChips/#zfExtShelfList 总览 chips 按大类分组渲染（组序=zf.mountcats.v1，未分类兜底最后，云端按大类名并入/补临时组）。零新 SQL、index.html 不动 */
    ,'b364'                                     /* 批次三六四（M8-F04① 口径升级）：原始资料库「挂标签 + 按标签筛选」真功能——①导入中心「整篇进资料库」面板 + b76 只存原始资料弹窗加标签输入（逗号/空格分隔，datalist 建议词=节点标签词典∪现有资料标签）；②资料卡 .zf-mat-meta 显示标签 chips + 「标签」编辑钮（弹窗一行一签，保存走 fn_material_tags_set，PGRST202 如实降级不冒充）；③#resourceView 注入标签筛选条（与类型 chips 并存可组合，DOM 隐藏式过滤）；④b76 raw 弹窗标签随行提交。api.js materialAdd 加可选第 5 参（空=旧 payload 逐位不变）。SQL #50 草稿交总调度 */
    ,'b366'                                     /* 批次三六六（合并开发批）：①M2-F10 总览 stats-grid 三卡（知识节点/已整理内容/待确认问题）计数可点展开明细面板（条目可跳转、空态文案、计数与 renderDashboard 同源）；②OBS-B357-1 登录提示即刻清空（250ms 轮询 SB.session 跳变，按 b355 HINT_LOGIN 原文精确清场，BUG-299 不回归）；③BUG-302 复制编号自动处理（包装 ZF_API.nodeCopy 实跑自动注入「-副本」后缀 renames + 预检文案 DOM 修补如实提示跨位置同号，不改 mod-b91.js，BUG-028 口径不回归）。零 SQL、index.html 不动 */
    ,'b368'                                     /* 批次三六八（方案B + 挂载双模式，用户 2026-12-18 拍板）：挂载素材挪 Supabase Storage 私有桶 kb-materials（仅登录可取）——b355/b262/b359 之上的装饰层：可见性映射自取（SQL #51 未执行自动降级全公开）+ 行/chip 公开·私有徽标 + 私有行打开走登录态换 300s 签名 URL（blank-first 防弹窗拦截）/删除连带清存储对象/编辑弹窗 URL 只读只 PATCH 三字段 + 面板注入私有上传子区块（50MB 守卫、仅 .html/.htm、清单写失败回收对象）；b262 内置条目打开委派 ZF_B368.openBuiltin、b359 播种载荷加私有字段（列缺失回落旧载荷）。SQL #51 草稿交总调度，index.html 不动 */
    ,'b384'                                     /* 批次三八四（BUG-289）：附件自动同步资料来源标记——资料卡 .zf-mat-meta 追加「附件自动同步」chip（识别契约=mod-it17 syncMaterial 正文固定短语，批336 起线上已在写，零回填）；#zfB384SrcBar 来源条「已拆解 N＝人工 X·附件同步 Y」拆分统计 + 全部/人工资料/附件同步筛选 chips（与类型 chips、b364 标签条 AND 组合；隐藏走 data-b384-hide 属性+CSS !important，与 b364 inline 隐藏互不踩踏）。零 SQL、index.html 不动（BUG-268 修复在同批 mod-b94.js RESYNC_AFTER） */
    ,'b400'                                     /* 批次四零零（BUG-312/313/314·挂载体验整备）：①面板吸顶头 #zfB400Head（标题+关闭钮原节点搬入+双 tab 常驻，任何滚动位置可关）；②大类↔版块映射（面试文件→#page-interviews/项目文件→#page-projects/学习文件→#page-module），对应版块注入 #zfB400Box_<catId>「本大类挂载」盒，chip 复用 data-ext-open/data-b355-open/data-b368-open 三键走既有打开与私有签名分流；③面板拆「挂载（新增）/管理（列表·编辑·删除）」两 tab（data-b400-view 打标分流）+ 来源文案四条如实改写。零新 SQL、零存储改动、index.html 不动 */
  ];
  var MF = window.ZF_MOD = window.ZF_MOD || {};
  MF.version = 'b42';
  MF.modules = MF.modules || {};
  MF.hooks = MF.hooks || {};
  MF.api = {
    q: q, qa: qa, D: D, current: current, API: API,
    toast: toast, nav: nav, when: when,
    nodeById: nodeById, nodeLabel: nodeLabel, moduleNodes: moduleNodes,
    blockByType: blockByType,
    blocksOf: function (id) { return (D.blocks[id] || []); },
    openNode: openNode,
    refresh: function () { return loadAll().then(function () { renderAll(); }); },
    render: function () { renderAll(); },
    /* 批345（BUG-290）：关联域精准重渲出口——跨端轮询发现 v_relations 有差时只重算关联区，
       不走 renderAll（避免打断知识页编辑态等其它页面的进行态） */
    renderRelations: function () { try { renderRelations(); } catch (e) { console.error(e); } }
  };
  MF.define = function (name, def) {
    MF.modules[name] = def || {};
    if (MF.modules[name].init) {
      try { MF.modules[name].init(MF.api); }
      catch (e) { console.error('[mod:' + name + '] init 失败', e); }
    }
  };
  MF.on = function (ev, fn) { (MF.hooks[ev] = MF.hooks[ev] || []).push(fn); };
  MF.emit = function (ev, arg) {
    var list = (MF.hooks[ev] || []).slice();
    for (var i = 0; i < list.length; i++) {
      try { list[i](arg, MF.api); } catch (e) { console.error('[mod] ' + ev + ' 处理失败', e); }
    }
  };
  (function loadMods() {
    /* 批次二三〇（BUG-230）：原实现逐条 append + 上一条 onload 才接下一条（s.async=false 串行链），
       冷缓存下 43 个模块要排成一队，实测 b131 105s / b133 40s、快网也 50s 才 ready。
       现改为「一次性全部 append」：动态脚本设 async=false 即进入 HTML 规范的 in-order 队列——
       下载并行（HTTP/2 多路复用）、执行仍严格按 ZF_MOD_FILES 顺序，包装/钩子时序语义不变。
       完成计数到齐才置 ready（失败的模块计一次并跳过，不阻塞其余）。 */
    var total = ZF_MOD_FILES.length, done = 0, failed = 0, pend = {};
    var slowBanner = null;
    function dropSlowBanner() {
      if (slowBanner && slowBanner.parentNode) slowBanner.parentNode.removeChild(slowBanner);
      slowBanner = null;
    }
    function fin(name, ok) {
      done++;
      if (!ok) failed++;
      if (pend[name]) delete pend[name];
      if (done < total) return;
      if (failed) console.error('[mod] 有 ' + failed + ' 个模块加载失败（已跳过，功能降级）');
      dropSlowBanner(); /* 批次二八一（BUG-265）：恢复到齐自动撤缓速横幅 */
      MF.ready = true; MF.emit('ready'); MF.emit('render');
    }
    if (!total) { MF.ready = true; MF.emit('ready'); MF.emit('render'); return; }
    var head = document.head || document.documentElement;
    /* 批次三八八（性能优化·冷启动提速）：引导器 ZF_B388（app/boot-b388.js）在场且未降级时，
       模块文本已由多通道（jsDelivr 多域名 + 同源）并行预取并经 sha256+尺寸双校验——此处不再
       创建 script[src] 标签（那会把 64 个请求压回 h2 单连接、每连接 ~10KB/s 滴漏，批386 实测
       readyMs 58~66s 的根因），改为按 ZF_MOD_FILES 注册序逐个 take 文本、以内联
       <script data-zf-mod> 同步执行（执行序语义与原 in-order 队列等价）。take 回调给
       null=该模块全通道失败→计失败跳过（不阻塞其余，同原 onerror 语义）；take 返回
       false=引导器未调度该文件→同域 fetch 文本兜底。PRE 缺席（旧 index.html 或引导器已
       降级）走原原生标签路径，原路径一行未动。 */
    var PRE = (window.ZF_B388 && window.ZF_B388.v === 1 && !window.ZF_B388.degraded) ? window.ZF_B388 : null;
    if (PRE) {
      var idx = 0;
      var execText = function (name, text) {
        try {
          var s = document.createElement('script');
          s.setAttribute('data-zf-mod', 'app/mod-' + name + '.js');
          s.textContent = text + '\n//# sourceURL=app/mod-' + name + '.js';
          head.appendChild(s);
          fin(name, true);
        } catch (e) {
          console.error('[mod] 执行失败：app/mod-' + name + '.js', e);
          fin(name, false);
        }
      };
      var pump = function () {
        if (idx >= ZF_MOD_FILES.length) return;
        var name = ZF_MOD_FILES[idx++];
        var rel = 'app/mod-' + name + '.js';
        pend[name] = 1;
        var r = PRE.take(rel, function (text) {
          if (text == null) { console.error('[mod] 多通道加载失败：' + rel); fin(name, false); }
          else execText(name, text);
          pump();
        });
        if (r === false) {
          /* 引导器未调度（清单外文件）：同域 fetch 文本兜底，仍走内联保持执行序 */
          fetch(rel).then(function (resp) {
            if (!resp.ok) throw new Error('HTTP ' + resp.status);
            return resp.text();
          }).then(function (text) { execText(name, text); pump(); })
            .catch(function (e) { console.error('[mod] 加载失败：' + rel, e); fin(name, false); pump(); });
        }
      };
      pump();
    } else {
    ZF_MOD_FILES.forEach(function (name) {
      var s = document.createElement('script');
      s.src = 'app/mod-' + name + '.js';
      s.async = false;   /* 非 async：按插入顺序执行（下载并行、执行有序） */
      pend[name] = 1;
      s.onload = function () { fin(name, true); };
      s.onerror = function () { console.error('[mod] 加载失败：' + s.src); fin(name, false); };
      head.appendChild(s);
    });
    }
    /* 批次二八一（BUG-265）：脚本下载挂起无超时兜底——若某脚本 fetch 真挂起（onload/onerror
       都不触发），完成计数永不到齐、MF.ready 永不置位，页面无任何加载中/失败提示，守卫类
       模块（如 mod-b260 的 MF.ready 门控）延迟挂载且不生效。此处在全部脚本 append 后起计时，
       超 SLOW_MS（默认 30s，与冷启动 readyMs 波动上限留余量；冒烟可用 window.ZF_MOD_SLOW_MS
       提前触发取证）仍未到齐时给页顶横幅「页面模块加载缓慢，建议刷新重试」+ console 计数
       明细（含挂起清单）。挂起≠失败：提示后不自动重载、不干扰现有流程（超时前零干预，
       不误杀正常慢加载），继续等；恢复到齐时 fin 走到 MF.ready 正常置位并自动撤横幅，
       横幅也可手动 × 关闭。 */
    var SLOW_MS = (Number(window.ZF_MOD_SLOW_MS) > 0) ? Number(window.ZF_MOD_SLOW_MS) : 30000;
    setTimeout(function () {
      if (done >= total) return;
      var hung = [];
      for (var i = 0; i < ZF_MOD_FILES.length; i++) { if (pend[ZF_MOD_FILES[i]]) hung.push(ZF_MOD_FILES[i]); }
      console.error('[mod] 脚本下载疑似挂起：' + (total - done) + '/' + total
        + ' 个模块未就绪（挂起清单：' + (hung.join(',') || '未知') + '），建议刷新重试；当前继续等待，不自动重载');
      try {
        var b = document.createElement('div');
        b.id = 'zfModSlowBanner';
        b.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:200;margin:0;'
          + 'background:#fff7e0;border-bottom:1px solid #e3c26d;color:#7a5800;'
          + 'font-size:13px;line-height:1.7;padding:10px 40px 10px 14px;text-align:center;box-sizing:border-box';
        b.innerHTML = '<b style="font-weight:600">页面模块加载缓慢</b>（' + (total - done) + '/' + total
          + ' 个模块未就绪），建议刷新重试；当前仍在继续等待，不影响已加载部分。';
        var x = document.createElement('button');
        x.type = 'button';
        x.setAttribute('aria-label', '关闭提示');
        x.textContent = '×';
        x.style.cssText = 'position:absolute;right:8px;top:50%;transform:translateY(-50%);border:0;'
          + 'background:none;font-size:16px;line-height:1;color:inherit;cursor:pointer;padding:4px 6px';
        x.onclick = function () { dropSlowBanner(); };
        b.appendChild(x);
        (document.body || document.documentElement).appendChild(b);
        slowBanner = b;
      } catch (e) { console.error('[mod] 缓速横幅注入失败', e); }
    }, SLOW_MS);
  })();
})();

/* ===== 批次四十二 · QA #452 模块（源文件 artifacts/qa452_module.js） ===== */
/* ===== 批次四十二（QA #452）前端模块 =====
   ① 导出「排除敏感内容」开关真接线：开关状态透传给 fn_export 的 placeholder（关闭时导出含敏感内容）
   ② 导出提示计数改读服务端 maskedBlocks（不再本地按 D.blocks 猜），文案统一「已隐藏 N 条」
   ③ 模板格式导出通道同步屏蔽敏感区块标题与正文（与阅读版口径一致）
   ④ 403 文案不再冒充「请先登录」（改在 sb.js，本模块只保证预览计数与开关）
   全部运行时注入，index.html 冻结不动。 */
(function (root) {
  'use strict';
  var doc = root.document;
  function q(s, r) { return (r || doc).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); }

  var state = { skipped: 0, lastText: '', lastKey: '', busy: false, timer: null, lastN: null, lastScope: null, pendingSwitch: null };

  /* BUG-170（批次五十八）：开关切换乐观渲染——本地即时更新提示，服务端回包校准，失败回滚开关态并 toast 明示 */
  function note(msg) { var U = root.ZF_UI; if (U && typeof U.toast === 'function') U.toast(msg); }

  function exportPanel() { return q('[data-tab-panel-id="export"]'); }

  /* 冻结页「排除敏感内容」开关没有 id，按 switch-row 文案定位，并补上稳定 id */
  function switchInput() {
    var p = exportPanel();
    if (!p) return null;
    var hit = qa('.switch-row', p).filter(function (row) {
      var s = q('span', row);
      return s && s.textContent.replace(/\s/g, '').indexOf('排除敏感内容') === 0;
    })[0];
    if (!hit) return null;
    var inp = q('input[type="checkbox"]', hit);
    if (inp && !inp.id) inp.id = 'zfExportSensSwitch';
    return inp;
  }
  function sensExcluded() { var i = switchInput(); return i ? !!i.checked : true; }
  function scopeVal() { var s = q('#exportScope'); return (s && s.value) || ''; }

  function paint(text) {
    var h = q('#exportHint');
    if (!h) return;
    h.innerHTML = '<strong>导出提示</strong>' + text;
    state.lastText = h.textContent;
  }

  /* 提示文案统一出口：excluded=true 带计数，false 为固定文案（乐观渲染与服务端校准共用同一口径） */
  function hintText(excluded, n) {
    return excluded
      ? ('已隐藏 ' + n + ' 条敏感区块' + (n ? '（标题与正文均不出现在包内）' : ''))
      : '已包含全部区块（敏感内容随包导出，不做屏蔽）';
  }
  /* 乐观文案：关闭时口径固定可立即给全；开启时沿用同范围最近一次服务端计数，无基线则明示校准中 */
  function optimisticText() {
    if (!sensExcluded()) return hintText(false);
    if (state.lastScope === scopeVal() && state.lastN !== null) return hintText(true, state.lastN);
    return '已隐藏敏感区块（计数校准中…）';
  }

  /* 预览计数：直接问服务端同一导出接口，读 maskedBlocks（与真实导出同口径） */
  function refresh(force) {
    var h = q('#exportHint');
    if (!h || state.busy) return;
    var A = root.ZF_API;
    if (!A || !A.exportMarkdown) return;
    try { if (!A.session || !A.session()) return; } catch (e) { return; }
    var excluded = sensExcluded();
    var key = scopeVal() + '|' + (excluded ? '1' : '0');
    if (!force && key === state.lastKey && state.lastText) { if (h.textContent !== state.lastText) paint(state.lastText.replace(/^导出提示/, '')); return; }
    state.busy = true;
    Promise.resolve(A.exportMarkdown({ moduleId: scopeVal(), placeholder: excluded })).then(function (r) {
      var n = Number((r && r.maskedBlocks) || 0);
      state.lastKey = key;
      state.lastN = n;
      state.lastScope = scopeVal();
      state.pendingSwitch = null;
      paint(hintText(excluded, n));
    }).catch(function (e) {
      var reason = (e && e.message) || '接口异常';
      /* BUG-170：开关触发的校准失败 → 回滚开关态、按回滚后状态重画提示、toast 明示 */
      var sw = state.pendingSwitch;
      state.pendingSwitch = null;
      if (sw) {
        sw.checked = !sw.checked;
        state.lastKey = '';
        paint(optimisticText());
        note('「排除敏感内容」开关切换未生效（' + reason + '），已恢复原状态');
      } else {
        state.lastKey = key;
        paint('预览计数取不到（' + reason + '）');
      }
    }).then(function () { state.busy = false; });
  }

  /* 导出接口包一层：调用方没显式给 placeholder 时，按开关当前状态透传（阅读版 / 模板 / 其它通道同一口径） */
  function wrapApi() {
    var A = root.ZF_API;
    if (!A || typeof A.exportMarkdown !== 'function' || A.__zfQa452Wrapped) return false;
    var orig = A.exportMarkdown;
    A.exportMarkdown = function (opts) {
      opts = opts || {};
      if (opts.placeholder === undefined) opts.placeholder = sensExcluded();
      return orig(opts);
    };
    A.__zfQa452Wrapped = true;
    return true;
  }

  /* 模板格式导出（本地组装）跳过敏感区块并记账；开关关闭时不跳过 */
  root.ZF_QA452 = {
    sensExcluded: sensExcluded,
    setSkipped: function (n) { state.skipped = Number(n) || 0; },
    skipped: function () { return state.skipped; }
  };

  function bindSwitch() {
    var inp = switchInput();
    if (!inp || inp.getAttribute('data-zf-qa452') === '1') return;
    inp.setAttribute('data-zf-qa452', '1');
    inp.addEventListener('change', function () {
      /* BUG-170：乐观渲染——先本地即时更新提示（不等服务端回包），再发起校准；失败由 refresh 回滚 */
      state.lastKey = '';
      paint(optimisticText());
      state.pendingSwitch = inp;
      refresh(true);
    });
  }

  function bindMisc() {
    var sel = q('#exportScope');
    if (sel && sel.getAttribute('data-zf-qa452') !== '1') {
      sel.setAttribute('data-zf-qa452', '1');
      sel.addEventListener('change', function () { state.lastKey = ''; refresh(true); });
    }
    var h = q('#exportHint');
    if (h && !h.getAttribute('data-zf-qa452-observer')) {
      h.setAttribute('data-zf-qa452-observer', '1');
      if (root.MutationObserver) {
        new MutationObserver(function () {
          /* renderAll 每轮会用旧口径重写提示；这里以服务端口径覆盖回去 */
          if (state.lastText && h.textContent !== state.lastText) {
            h.innerHTML = state.lastText;
          } else if (!state.lastText) {
            refresh(false);
          }
        }).observe(h, { childList: true, characterData: true, subtree: true });
      }
    }
  }

  function tick() {
    wrapApi();
    bindSwitch();
    bindMisc();
    if (!state.lastKey) refresh(false);
  }

  /* 导航到「数据 / 导出」页时重算一次计数（切范围、切开关、切导出通道都会走这里） */
  function wireNavigate() {
    var U = root.ZF_UI;
    if (!U || typeof U.navigate !== 'function' || U.__zfQa452Wrapped) return;
    var orig = U.navigate;
    U.navigate = function (route) {
      var r = orig.apply(U, arguments);
      if (String(route) === 'data') setTimeout(tick, 60);
      return r;
    };
    U.__zfQa452Wrapped = true;
  }

  function boot() {
    wireNavigate();
    tick();
    /* boot() 里 renderAll 晚于模块执行，给三次补算（幂等，text 相同不会重复请求） */
    [400, 1200, 2600].forEach(function (ms) { state.timer = setTimeout(tick, ms); });
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();
  root.addEventListener('zf:unauth', function () { state.lastText = ''; state.lastKey = ''; });
})(window);

/* 批次四十二：M6 项目库模块自挂载（模块化基座上线后替换为基座注册） */
(function(){
  "use strict";
  /* 批次三八八：引导器 ZF_B388 在场且未降级时，mod-project.js 文本已多通道预取+校验——
     等 ZF_MOD.ready（保持原「在 64 模块之后执行」的时序语义）后内联执行；引导器缺席或
     该文件全通道失败时回退原生标签（与原实现逐字节同语义）。 */
  var nativeLoad = function () {
    var s = document.createElement("script");
    s.src = "app/mod-project.js";
    s.async = false;
    document.head.appendChild(s);
  };
  var PRE = (window.ZF_B388 && window.ZF_B388.v === 1 && !window.ZF_B388.degraded) ? window.ZF_B388 : null;
  if (!PRE) { nativeLoad(); return; }
  var go = function () {
    PRE.take('app/mod-project.js', function (text) {
      if (text == null) { nativeLoad(); return; }
      var s = document.createElement('script');
      s.setAttribute('data-zf-mod', 'app/mod-project.js');
      s.textContent = text + '\n//# sourceURL=app/mod-project.js';
      document.head.appendChild(s);
    });
  };
  if (window.ZF_MOD && window.ZF_MOD.ready) go();
  else if (window.ZF_MOD && window.ZF_MOD.on) window.ZF_MOD.on('ready', go);
  else nativeLoad();
})();
