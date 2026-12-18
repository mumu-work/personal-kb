/* 知返 · 批次三五五（批355b · 方案A 落地 · 挂载 HTML 服务端链接清单 mount_links 前端接线）
   背景：SQL #49（schema 4.30→4.31）已建 mount_links 表（id/user_id/name/url/description/
   category/sort/created_at/updated_at 共 9 列，RLS 本人策略 owner_all_mount_links，
   authenticated 四项表权，updated_at 触发器）。用户拍板方案 A（决策卡 7720201447782042596）：
   HTML 本体继续放 GitHub 仓库（她手工上传），知返内管清单——名称+链接+描述+分类存服务端，
   在线增删改与分类、跨浏览器同步（换浏览器登录同账号即见，这是与 IndexedDB 本地挂载的
   核心差异）、点击即跳转。
   四件事：
   ① 数据层：Supabase REST 表直连（对齐 SQL #23 attachments 先例，无 RPC 无视图），
     经 window.SB.table/insert/update/remove；401 时 SB.refresh() 一次后重试一次。
   ② 面板：#zfExtPanel 注入「云端链接清单」创建区块（URL+名称+描述+大类四要素），
     服务端条目渲染进 b272 既有分组（.zf-b272-group，按大类名匹配；本地没有的大类
     由本模块补临时分组，折叠态复用 localStorage zf.mountcats.v1 collapsed）。
   ③ 总览：知识总览 #zfExtChips 与资料库 #zfExtShelfList 同步追加云端条目 chip，
     点击即新标签跳转（data-b355-open，window 捕获相位拦停，不进 app.js extOpenRow）。
   ④ 编辑/删除：行内「编辑」开 U.openModal 弹窗（z-index 145 压挂载面板 141，
     BUG-245 提层机制只认 .zfmod-backdrop/.modal-backdrop，须手动提层）改名称/URL/描述/
     大类；删除走两次点击 armed 确认。写成功后本地缓存同步 + 重绘，即时反映分组变化。
   并存纪律：b272 本地挂载链路（IndexedDB zf.mounts.v1 + zf.mountcats.v1）零改动——
   本模块行不带 data-ext-open/data-ext-del（app.js extOpenRow/extDelete 摸不到），
   自带控件一律 window 捕获相位 stopPropagation；b272 regroup 整片重铺抹掉本模块行后，
   由 MutationObserver 触发补绘（签名+DOM 实况双重校验防自激，BUG-264 教训）。
   大类口径：服务端 category 存大类「名字」（默认 '未分类'），渲染时按名字匹配本地
   大类分组；本地无同名大类（如另一浏览器自建的大类）时补同名临时分组，不丢条目。
   运行时注入，index.html 冻结不动；app.js 仅 ZF_MOD_FILES 注册行。零新 SQL。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) { console.error('[mod-b355] 加载器未就绪，批次三五五放弃初始化'); return; }

  var A = null; /* MF.api */
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(m) { try { if (A && A.toast) A.toast(m); } catch (e) {} }
  function SB() { return window.SB || null; }
  function authed() { var s = SB(); return !!(s && s.session && s.session.access_token); }

  var TABLE = 'mount_links';
  var CAT_KEY = 'zf.mountcats.v1'; /* 与 b272 同一键：大类清单（读）+ 折叠态（读写） */
  var HINT_LOGIN = '登录后可使用云端链接清单'; /* 未登录提示原文（BUG-299 清文案时按原文精确比对） */
  var S = { rows: null, busy: null, at: 0, domSig: null, editId: null };

  /* ---------------- 服务端读写（REST 表直连 + 401 刷新重试一次） ---------------- */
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
  function srvList() {
    return req(function () { return SB().table(TABLE, 'select=*&order=sort.asc,created_at.asc'); });
  }
  function srvCreate(rec) {
    return req(function () { return SB().insert(TABLE, rec, '*'); });
  }
  function srvUpdate(id, patch) {
    return req(function () { return SB().update(TABLE, 'id=eq.' + encodeURIComponent(id), patch, true); });
  }
  function srvRemove(id) {
    return req(function () { return SB().remove(TABLE, 'id=eq.' + encodeURIComponent(id)); });
  }

  /* ---------------- 本地大类口径（与 b272 同键同构，只增不破坏） ---------------- */
  function loadCatState() {
    var st = null;
    try { st = JSON.parse(localStorage.getItem(CAT_KEY) || 'null'); } catch (e) { st = null; }
    if (!st || typeof st !== 'object' || !Array.isArray(st.cats)) st = { v: 1, cats: [], collapsed: {} };
    if (!st.collapsed || typeof st.collapsed !== 'object') st.collapsed = {};
    return st;
  }
  function localCats() { return loadCatState().cats; }
  function catIdByName(name) {
    var n = String(name || '').trim();
    if (!n) return null;
    var cats = localCats();
    for (var i = 0; i < cats.length; i++) if (cats[i].name === n) return cats[i].id;
    return null;
  }
  function addLocalCat(name) {
    var n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 20);
    if (!n) return { ok: false, err: '大类名称不能为空' };
    if (n === '未分类') return { ok: false, err: '「未分类」是固定兜底分组' };
    var cats = localCats();
    for (var i = 0; i < cats.length; i++) if (cats[i].name === n) return { ok: true, cat: cats[i], existed: true };
    var st = loadCatState();
    var cat = { id: 'cat-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6), name: n };
    st.cats.push(cat);
    try { localStorage.setItem(CAT_KEY, JSON.stringify(st)); } catch (e) {}
    return { ok: true, cat: cat };
  }
  function fillCatSelect(sel, currentName) {
    if (!sel) return;
    sel.innerHTML = '';
    function opt(v, t) { var o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); }
    opt('未分类', '未分类');
    localCats().forEach(function (c) { opt(c.name, c.name); });
    opt('__new__', '＋新建大类…');
    sel.value = currentName || '未分类';
  }

  /* ---------------- 样式 ---------------- */
  function ensureStyle() {
    if (q('#zfB355Style')) return;
    var st = document.createElement('style');
    st.id = 'zfB355Style';
    st.textContent = [
      'body #zfB355Wrap{display:flex;flex-direction:column;gap:8px;padding:12px;border:1px solid var(--line,#e3e6df);border-radius:12px;background:var(--surface,#fffefa)}',
      'body #zfB355Wrap .zf-b355-head{display:flex;flex-direction:column;gap:2px}',
      'body #zfB355Wrap .zf-b355-head strong{font-size:12.5px;color:var(--text,#20302a)}',
      'body #zfB355Wrap .zf-b355-head small{font-size:11px;color:var(--muted,#7b8781);line-height:1.55}',
      'body #zfB355Wrap label{font-size:11.5px;color:var(--muted,#7b8781)}',
      'body #zfB355Url,body #zfB355Name{width:100%;padding:8px 10px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface-2,#f8f8f3);color:var(--text,#20302a);font-size:12.5px;font-family:inherit}',
      'body #zfB355Desc{width:100%;min-height:44px;padding:8px 10px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface-2,#f8f8f3);color:var(--text,#20302a);font-size:12.5px;line-height:1.55;resize:vertical;font-family:inherit}',
      'body #zfB355Cat{width:100%;padding:8px 10px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface-2,#f8f8f3);color:var(--text,#20302a);font-size:12.5px;font-family:inherit}',
      'body #zfB355CatNewWrap{display:flex;gap:8px;align-items:center}',
      'body #zfB355CatNewWrap[hidden]{display:none!important}',
      'body #zfB355CatNew{flex:1;padding:8px 10px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface-2,#f8f8f3);color:var(--text,#20302a);font-size:12.5px;font-family:inherit}',
      'body #zfB355Wrap .zf-b355-act{display:flex;justify-content:flex-end}',
      'body #zfB355Msg{font-size:11.5px;line-height:1.6;color:var(--muted,#7b8781);word-break:break-word}',
      'body #zfB355Msg[data-tone="err"]{color:#b4362f}',
      'body #zfB355Msg[data-tone="ok"]{color:var(--green,#1f6b4f)}',
      'body .zf-ext-row[data-b355="1"] .zf-b355-tag{display:inline-block;margin-left:6px;padding:0 6px;border:1px solid var(--line,#e3e6df);border-radius:6px;font-size:10px;color:var(--green,#1f6b4f);vertical-align:1px}',
      'body .zf-ext-row .zf-b355-edit{padding:5px 10px;border:1px solid var(--line,#e3e6df);border-radius:8px;background:var(--surface,#fffefa);color:var(--text,#20302a);font-size:11.5px;cursor:pointer}',
      'body .zf-ext-chip[data-b355="1"]{border-style:dashed}',
      'body #zfB355Edit .zf-b355-f{display:flex;flex-direction:column;gap:4px;margin-bottom:10px}',
      'body #zfB355Edit .zf-b355-f label{font-size:12px;color:var(--muted,#7b8781)}',
      'body #zfB355Edit input,body #zfB355Edit textarea,body #zfB355Edit select{width:100%;padding:8px 10px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface-2,#f8f8f3);color:var(--text,#20302a);font-size:12.5px;font-family:inherit;box-sizing:border-box}',
      'body #zfB355Edit .zf-b355-act{display:flex;justify-content:flex-end;gap:8px}',
      'body #zfB355EditMsg{font-size:12px;color:#b4362f;min-height:16px;margin-top:6px}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);
  }
  function setMsg(el, text, tone) {
    if (!el) return;
    el.textContent = text || '';
    if (tone) el.setAttribute('data-tone', tone); else el.removeAttribute('data-tone');
  }

  /* ---------------- 时间/显示 ---------------- */
  function fmtTime(iso) {
    if (!iso) return '—';
    try { if (A && typeof A.when === 'function') return A.when(iso); } catch (e) {}
    try { return new Date(iso).toLocaleString('zh-CN', { hour12: false }); } catch (e2) { return '—'; }
  }
  function urlOk(u) {
    u = String(u || '').trim();
    if (!u) return null;
    if (/^(javascript|data|vbscript)\s*:/i.test(u)) return null;
    if (/^https?:\/\//i.test(u)) return u.slice(0, 300);            /* 绝对地址 */
    if (/^\.?\/\S*$/i.test(u) && !/\s/.test(u)) return u.slice(0, 300); /* /a.html、./courseware/a.html 站内路径 */
    if (/^[^\s:]+\.html?$/i.test(u)) return u.slice(0, 300);        /* courseware/xxx.html 相对路径（含子目录） */
    return null;
  }

  /* ---------------- 数据装载 ---------------- */
  function maybeLoad(force) {
    if (!authed()) { S.rows = []; paintAll(); return Promise.resolve([]); }
    if (S.busy) return S.busy;
    if (!force && S.rows && (Date.now() - S.at) < 5000) { paintAll(); return Promise.resolve(S.rows); }
    S.busy = srvList().then(function (rows) {
      S.rows = Array.isArray(rows) ? rows : [];
      S.at = Date.now();
      S.busy = null;
      paintAll();
      return S.rows;
    }).catch(function (err) {
      S.busy = null;
      if (!S.rows) S.rows = [];
      setMsg(q('#zfB355Msg'), '云端清单加载失败：' + (err && err.message ? err.message : err), 'err');
      paintAll();
      return S.rows;
    });
    return S.busy;
  }

  /* ---------------- 面板创建区块 ---------------- */
  function injectCreateBlock() {
    var pn = q('#zfExtPanel');
    if (!pn || q('#zfB355Wrap')) { syncAuthHint(); return; }
    var anchor = q('#zfB272UrlWrap', pn) || q('.zf-ext-actions', pn);
    if (!anchor || !anchor.parentNode) return;
    var w = document.createElement('div');
    w.id = 'zfB355Wrap';
    w.innerHTML = '<div class="zf-b355-head"><strong>云端链接清单（跨浏览器同步）</strong>'
      + '<small>名称+链接+描述+大类存服务端，换浏览器登录同账号也能看到；HTML 本体仍放仓库静态目录</small></div>'
      + '<input id="zfB355Url" type="text" maxlength="300" placeholder="网页地址或仓库内路径，如 courseware/xxx.html">'
      + '<input id="zfB355Name" type="text" maxlength="60" placeholder="名称（列表里显示的名字）">'
      + '<textarea id="zfB355Desc" maxlength="200" placeholder="描述（可选）"></textarea>'
      + '<label for="zfB355Cat">所属大类</label>'
      + '<select id="zfB355Cat"></select>'
      + '<div id="zfB355CatNewWrap" hidden>'
      + '<input id="zfB355CatNew" type="text" maxlength="20" placeholder="新大类名称">'
      + '<button type="button" class="btn btn-sm" id="zfB355CatNewDo">确定</button>'
      + '</div>'
      + '<div class="zf-b355-act"><button type="button" class="btn btn-primary btn-sm" id="zfB355Do"><span>挂载到云端清单</span></button></div>'
      + '<div id="zfB355Msg"></div>';
    anchor.parentNode.insertBefore(w, anchor.nextSibling);
    fillCatSelect(q('#zfB355Cat'), '未分类');
    syncAuthHint();
  }
  function syncAuthHint() {
    var btn = q('#zfB355Do');
    if (!btn) return;
    var msg = q('#zfB355Msg');
    if (!authed()) { btn.disabled = true; setMsg(msg, HINT_LOGIN, null); return; }
    btn.disabled = false;
    /* BUG-299：登录态就绪时清掉未登录提示原文。旧实现只解禁按钮、不清文案，
       登录后立即打开挂载面板仍显示「登录后可使用云端链接清单」，与按钮可用态
       自相矛盾（误导用户以为功能不可用，实际可正常创建）。
       仅当提示仍是这句原文时才清，避免抹掉「已挂载 / 挂载失败 / 已新建大类」等真实反馈。 */
    if (msg && (msg.textContent || '').trim() === HINT_LOGIN) setMsg(msg, '', null);
  }

  /* ---------------- 行/芯片渲染 ---------------- */
  function buildRow(rec) {
    var el = document.createElement('div');
    el.className = 'zf-ext-row';
    el.setAttribute('data-b355', '1');
    el.setAttribute('data-id', rec.id);
    var copy = document.createElement('div');
    copy.className = 'zf-ext-rowcopy';
    var strong = document.createElement('strong');
    strong.textContent = rec.name || '(未命名)';
    var tag = document.createElement('span');
    tag.className = 'zf-b355-tag';
    tag.textContent = '云端';
    strong.appendChild(tag);
    var small = document.createElement('small');
    var u = String(rec.url || '');
    small.textContent = '云端链接 · ' + (u.length > 42 ? u.slice(0, 42) + '…' : u) + ' · ' + fmtTime(rec.created_at);
    copy.appendChild(strong); copy.appendChild(small);
    var desc = document.createElement('div');
    desc.className = 'zf-ext-desc';
    desc.textContent = rec.description ? String(rec.description) : '—';
    copy.appendChild(desc);
    el.appendChild(copy);
    var open = document.createElement('button');
    open.type = 'button'; open.className = 'zf-ext-open';
    open.setAttribute('data-b355-open', rec.id);
    open.textContent = '打开';
    el.appendChild(open);
    var edit = document.createElement('button');
    edit.type = 'button'; edit.className = 'zf-b355-edit';
    edit.setAttribute('data-b355-edit', rec.id);
    edit.textContent = '编辑';
    el.appendChild(edit);
    var del = document.createElement('button');
    del.type = 'button'; del.className = 'zf-ext-del';
    del.setAttribute('data-b355-del', rec.id);
    del.setAttribute('data-armed', '0');
    del.textContent = '删除';
    el.appendChild(del);
    return el;
  }
  function buildChip(rec) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'zf-ext-chip';
    b.setAttribute('data-b355', '1');
    b.setAttribute('data-b355-open', rec.id);
    b.title = (rec.category || '未分类') + ' · ' + (rec.url || '');
    var icon = document.createElement('span');
    icon.innerHTML = '<svg aria-hidden="true"><use href="#i-link"></use></svg>';
    b.appendChild(icon.firstChild);
    var sp = document.createElement('span');
    sp.textContent = rec.name || '(未命名)';
    b.appendChild(sp);
    return b;
  }
  function sigOf() {
    return JSON.stringify((S.rows || []).map(function (r) {
      return [r.id, r.name, r.url, r.category, r.description, r.updated_at].join('');
    })) + '|' + localCats().map(function (c) { return c.name; }).join('');
  }
  /* 面板分组补绘：服务端条目并入 b272 分组（按大类名匹配；无同名本地大类补临时分组） */
  function paintPanel() {
    var rowsBox = q('#zfExtRows');
    if (!rowsBox) return;
    var rows = S.rows || [];
    /* b272 尚未建组（面板未开/未就绪）时跳过，MO 会再触发 */
    if (rows.length && !rowsBox.querySelector('.zf-b272-group')) return;
    var sig = sigOf();
    /* 签名一致 + DOM 实况在位（行数相符）才允许跳过（BUG-264 教训：单凭标记会被整片重铺骗过） */
    if (sig === S.domSig && rowsBox.querySelectorAll('[data-b355="1"]').length === rows.length) return;
    qa('[data-b355="1"]', rowsBox).forEach(function (el) { el.parentNode.removeChild(el); });
    qa('.zf-b272-group[data-b355-adhoc="1"]', rowsBox).forEach(function (el) { el.parentNode.removeChild(el); });
    if (!rows.length) { S.domSig = sig; updateCounts(rowsBox); return; }
    /* 分组归属：优先本地同名大类的既有组；否则临时组（未分类永远最后） */
    var groupOf = {}; /* catName -> gbody element */
    qa('.zf-b272-group', rowsBox).forEach(function (g) {
      var h = g.querySelector('.zf-b272-ghead strong');
      var nm = h ? h.textContent : '';
      if (nm && !groupOf[nm]) groupOf[nm] = g;
    });
    var st = loadCatState();
    function ensureGroup(catName, isUncat) {
      if (groupOf[catName]) return groupOf[catName];
      var g = document.createElement('div');
      g.className = 'zf-b272-group';
      g.setAttribute('data-b355-adhoc', '1');
      g.setAttribute('data-cat', isUncat ? '__uncat' : ('b355:' + catName));
      var key = isUncat ? '__uncat' : ('b355:' + catName);
      var collapsed = !!st.collapsed[key];
      var head = document.createElement('button');
      head.type = 'button';
      head.className = 'zf-b272-ghead';
      head.setAttribute('data-b272-toggle', key); /* 复用 b272 折叠通道与折叠态存储 */
      var arrow = document.createElement('span');
      arrow.className = 'zf-b272-arrow';
      arrow.textContent = collapsed ? '▸' : '▾';
      var nm = document.createElement('strong');
      nm.textContent = catName;
      var cnt = document.createElement('small');
      head.appendChild(arrow); head.appendChild(nm); head.appendChild(cnt);
      var body = document.createElement('div');
      body.className = 'zf-b272-gbody';
      if (collapsed) body.hidden = true;
      g.appendChild(head); g.appendChild(body);
      rowsBox.appendChild(g);
      groupOf[catName] = g;
      return g;
    }
    rows.forEach(function (rec) {
      var catName = String(rec.category || '').trim() || '未分类';
      var isUncat = (catName === '未分类');
      var g = ensureGroup(catName, isUncat);
      var body = g.querySelector('.zf-b272-gbody');
      if (body) body.appendChild(buildRow(rec));
    });
    /* 「未分类」组恒排最后（b272 约定） */
    var un = null;
    qa('.zf-b272-group', rowsBox).forEach(function (g) { if (g.getAttribute('data-cat') === '__uncat') un = g; });
    if (un) rowsBox.appendChild(un);
    updateCounts(rowsBox);
    S.domSig = sig;
  }
  function updateCounts(rowsBox) {
    qa('.zf-b272-group', rowsBox).forEach(function (g) {
      var body = g.querySelector('.zf-b272-gbody');
      var cnt = g.querySelector('.zf-b272-ghead small');
      if (!body || !cnt) return;
      var n = body.querySelectorAll('.zf-ext-row').length;
      var t = n + ' 条';
      if (cnt.textContent !== t) cnt.textContent = t;
    });
    var cnt2 = q('#zfExtCount');
    /* BUG-298：云端行删到 0 条时，「· 云端 N 个」后缀必须回落。
       旧实现把 (S.rows||[]).length 当成写入门槛，最后一条云端链接删掉后计数条
       永远停在「…（内置 1 个） · 云端 1 个」（纯展示层错值，整页重载才恢复）。
       现在恒写：无云端行时剥掉后缀，只留 b272 fixCount() 写的基线文案。 */
    if (cnt2) {
      var base = cnt2.textContent.replace(/ · 云端 \d+ 个$/, '');
      var nCloud = (S.rows || []).length;
      var t2 = nCloud ? base + ' · 云端 ' + nCloud + ' 个' : base;
      if (cnt2.textContent !== t2) cnt2.textContent = t2;
    }
  }
  /* 总览条 + 资料架 chip 补绘（extPaint 每次整片重铺，缺席即补，幂等） */
  function paintChips() {
    var rows = S.rows || [];
    ['#zfExtChips', '#zfExtShelfList'].forEach(function (sel) {
      var box = q(sel);
      if (!box) return;
      qa('[data-b355="1"]', box).forEach(function (el) {
        var id = el.getAttribute('data-b355-open') || el.getAttribute('data-b368-open'); /* 批368：b368 装饰把私有 chip 打开键分流到 data-b368-open，清扫认活防三方自激循环（实测 mutPerSec=264） */
        var alive = false;
        for (var i = 0; i < rows.length; i++) if (rows[i].id === id) { alive = true; break; }
        if (!alive) el.parentNode.removeChild(el);
      });
      rows.forEach(function (rec) {
        var ex = box.querySelector('[data-b355-open="' + rec.id + '"],[data-b368-open="' + rec.id + '"]'); /* 批368：私有 chip 装饰态同样认活，就地刷新不重建 */
        if (!ex) { box.appendChild(buildChip(rec)); return; }
        /* 编辑改名后同步刷新既有 chip 标签（同名 id 幂等补绘不会重建，须就地更新文本） */
        var sp = ex.querySelector('span:last-child') || ex.querySelector('span');
        var nm = rec.name || '(未命名)';
        if (sp && sp.textContent !== nm) sp.textContent = nm;
        var ti = (rec.category || '未分类') + ' · ' + (rec.url || '');
        if (ex.title !== ti) ex.title = ti;
      });
    });
  }
  function paintAll() {
    paintPanel();
    paintChips();
    syncAuthHint();
  }

  /* ---------------- 创建 ---------------- */
  function doCreate() {
    var msg = q('#zfB355Msg');
    if (!authed()) { setMsg(msg, HINT_LOGIN, 'err'); return; }
    var u = urlOk(q('#zfB355Url') ? q('#zfB355Url').value : '');
    if (!u) { setMsg(msg, '请填有效的网页地址或仓库内路径（https://… 或 xxx.html，不支持 javascript: 等协议）', 'err'); return; }
    var name = String(q('#zfB355Name') ? q('#zfB355Name').value : '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) {
      var tail = u.split('/').pop() || '';
      name = tail.replace(/\.html?$/i, '').trim() || '未命名页面';
    }
    var desc = String(q('#zfB355Desc') ? q('#zfB355Desc').value : '').trim().slice(0, 200);
    var catSel = q('#zfB355Cat');
    var cat = catSel ? catSel.value : '未分类';
    if (cat === '__new__') { setMsg(msg, '请先完成新大类的创建（点旁边的「确定」），再挂载', 'err'); return; }
    var sort = 0;
    (S.rows || []).forEach(function (r) { if ((r.sort || 0) >= sort) sort = (r.sort || 0) + 10; });
    var btn = q('#zfB355Do');
    if (btn) btn.disabled = true;
    setMsg(msg, '正在写入云端清单…', null);
    srvCreate({ name: name, url: u, description: desc, category: cat || '未分类', sort: sort }).then(function (res) {
      var rec = Array.isArray(res) ? res[0] : res;
      if (rec && rec.id) (S.rows = S.rows || []).push(rec);
      if (btn) btn.disabled = false;
      setMsg(msg, '已挂载到云端清单「' + name + '」（' + (cat || '未分类') + '），换浏览器也能看到', 'ok');
      var i;
      if ((i = q('#zfB355Url'))) i.value = '';
      if ((i = q('#zfB355Name'))) i.value = '';
      if ((i = q('#zfB355Desc'))) i.value = '';
      if (catSel) catSel.value = '未分类';
      S.domSig = null;
      paintAll();
    }).catch(function (err) {
      if (btn) btn.disabled = false;
      setMsg(msg, '挂载失败：' + (err && err.message ? err.message : err), 'err');
    });
  }

  /* ---------------- 编辑（U.openModal，z-index 145 压挂载面板 141） ---------------- */
  function openEdit(id) {
    var rec = null;
    (S.rows || []).forEach(function (r) { if (r.id === id) rec = r; });
    if (!rec) { toast('这条云端链接已不存在'); return; }
    var U = ZM.u;
    if (!U || !U.openModal) { toast('弹窗组件未就绪，请刷新重试'); return; }
    S.editId = id;
    var catOpts = '<option value="未分类">未分类</option>' + localCats().map(function (c) {
      return '<option value="' + esc(c.name) + '">' + esc(c.name) + '</option>';
    }).join('');
    var html = ''
      + '<div class="zf-b355-f"><label for="zfB355EdName">名称</label><input id="zfB355EdName" type="text" maxlength="60" value="' + esc(rec.name || '') + '"></div>'
      + '<div class="zf-b355-f"><label for="zfB355EdUrl">链接 URL</label><input id="zfB355EdUrl" type="text" maxlength="300" value="' + esc(rec.url || '') + '"></div>'
      + '<div class="zf-b355-f"><label for="zfB355EdDesc">描述</label><textarea id="zfB355EdDesc" maxlength="200">' + esc(rec.description || '') + '</textarea></div>'
      + '<div class="zf-b355-f"><label for="zfB355EdCat">所属大类（改这里即移动分组）</label><select id="zfB355EdCat">' + catOpts + '</select></div>'
      + '<div class="zf-b355-act"><button type="button" class="btn btn-sm" id="zfB355EdCancel">取消</button>'
      + '<button type="button" class="btn btn-primary btn-sm" id="zfB355EdSave"><span>保存修改</span></button></div>'
      + '<div id="zfB355EditMsg"></div>';
    var wrap = U.openModal('zfB355Edit', '编辑云端链接', html);
    /* BUG-245 提层只认 .zfmod-backdrop/.modal-backdrop，挂载面板 #zfExtPanel(z:141) 不在其列——手动提层 */
    if (wrap) wrap.style.zIndex = '145';
    var sel = q('#zfB355EdCat');
    if (sel) {
      var want = String(rec.category || '未分类');
      var hit = false;
      for (var i = 0; i < sel.options.length; i++) if (sel.options[i].value === want) { hit = true; break; }
      if (!hit) { var o = document.createElement('option'); o.value = want; o.textContent = want; sel.appendChild(o); }
      sel.value = want;
    }
  }
  function saveEdit() {
    var id = S.editId;
    if (!id) return;
    var msg = q('#zfB355EditMsg');
    var name = String(q('#zfB355EdName') ? q('#zfB355EdName').value : '').replace(/\s+/g, ' ').trim().slice(0, 60);
    var u = urlOk(q('#zfB355EdUrl') ? q('#zfB355EdUrl').value : '');
    var desc = String(q('#zfB355EdDesc') ? q('#zfB355EdDesc').value : '').trim().slice(0, 200);
    var cat = q('#zfB355EdCat') ? q('#zfB355EdCat').value : '未分类';
    if (!name) { setMsg(msg, '名称不能为空', 'err'); return; }
    if (!u) { setMsg(msg, '请填有效的网页地址或仓库内路径', 'err'); return; }
    var btn = q('#zfB355EdSave');
    if (btn) btn.disabled = true;
    srvUpdate(id, { name: name, url: u, description: desc, category: cat || '未分类' }).then(function (res) {
      var rec = Array.isArray(res) ? res[0] : res;
      (S.rows || []).forEach(function (r, i) { if (r.id === id && rec && rec.id) S.rows[i] = rec; });
      if (btn) btn.disabled = false;
      var U = ZM.u; if (U && U.close) U.close('zfB355Edit');
      S.editId = null;
      S.domSig = null;
      paintAll();
      toast('已保存「' + name + '」（' + (cat || '未分类') + '）');
    }).catch(function (err) {
      if (btn) btn.disabled = false;
      setMsg(msg, '保存失败：' + (err && err.message ? err.message : err), 'err');
    });
  }

  /* ---------------- 删除（两次点击 armed 确认，与既有条目交互一致） ---------------- */
  function doDelete(id, btn) {
    var rec = null;
    (S.rows || []).forEach(function (r) { if (r.id === id) rec = r; });
    if (!rec) return;
    if (btn.getAttribute('data-armed') !== '1') {
      btn.setAttribute('data-armed', '1');
      btn.textContent = '确认删除';
      toast('再点一次「确认删除」即从云端清单移除「' + (rec.name || '') + '」（只删清单记录，不动仓库文件）');
      return;
    }
    btn.disabled = true;
    srvRemove(id).then(function () {
      S.rows = (S.rows || []).filter(function (r) { return r.id !== id; });
      S.domSig = null;
      paintAll();
      toast('已从云端清单删除「' + (rec.name || '') + '」');
    }).catch(function (err) {
      btn.disabled = false;
      toast('删除失败：' + (err && err.message ? err.message : err));
    });
  }

  /* ---------------- 打开 ---------------- */
  function openLink(id) {
    var rec = null;
    (S.rows || []).forEach(function (r) { if (r.id === id) rec = r; });
    if (!rec || !rec.url) { toast('这条云端链接已不存在'); return; }
    var href = rec.url;
    try { href = new URL(rec.url, window.location.href).href; } catch (e) {}
    window.open(href, '_blank', 'noopener');
  }

  /* ---------------- 事件（window 捕获相位，先于 app.js document 捕获分发） ---------------- */
  function onWinClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var op = t.closest('[data-b355-open]');
    if (op) { e.preventDefault(); e.stopPropagation(); openLink(op.getAttribute('data-b355-open')); return; }
    var ed = t.closest('[data-b355-edit]');
    if (ed) { e.preventDefault(); e.stopPropagation(); openEdit(ed.getAttribute('data-b355-edit')); return; }
    var dl = t.closest('[data-b355-del]');
    if (dl) { e.preventDefault(); e.stopPropagation(); doDelete(dl.getAttribute('data-b355-del'), dl); return; }
    if (t.closest('#zfB355Do')) { e.preventDefault(); e.stopPropagation(); doCreate(); return; }
    if (t.closest('#zfB355CatNewDo')) {
      e.preventDefault(); e.stopPropagation();
      var inp = q('#zfB355CatNew');
      var r = addLocalCat(inp ? inp.value : '');
      if (!r.ok) { setMsg(q('#zfB355Msg'), r.err, 'err'); return; }
      if (inp) inp.value = '';
      var w = q('#zfB355CatNewWrap'); if (w) w.hidden = true;
      fillCatSelect(q('#zfB355Cat'), r.cat.name);
      refillEditCats(r.cat.name);
      setMsg(q('#zfB355Msg'), '已新建大类「' + r.cat.name + '」（本地大类，全端可用）', 'ok');
      S.domSig = null;
      paintAll();
      return;
    }
    if (t.closest('#zfB355EdSave')) { e.preventDefault(); e.stopPropagation(); saveEdit(); return; }
    if (t.closest('#zfB355EdCancel')) {
      e.preventDefault(); e.stopPropagation();
      var U = ZM.u; if (U && U.close) U.close('zfB355Edit');
      S.editId = null;
      return;
    }
  }
  function refillEditCats(prefer) {
    var sel = q('#zfB355EdCat');
    if (!sel) return;
    var cur = prefer || sel.value;
    var want = cur;
    sel.innerHTML = '<option value="未分类">未分类</option>' + localCats().map(function (c) {
      return '<option value="' + esc(c.name) + '">' + esc(c.name) + '</option>';
    }).join('');
    sel.value = want;
  }
  function onWinChange(e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'zfB355Cat' && t.value === '__new__') {
      var w = q('#zfB355CatNewWrap'); if (w) w.hidden = false;
      var i = q('#zfB355CatNew'); if (i) { i.value = ''; i.focus(); }
    }
  }

  /* ---------------- observer：面板/总览重铺后补绘 + 面板打开时刷新 ---------------- */
  var schedTimer = null;
  function schedulePaint() {
    if (schedTimer) return;
    schedTimer = setTimeout(function () { schedTimer = null; enhanceAll(); }, 80);
  }
  function relTarget(r) {
    var t = r.target;
    if (!t) return null;
    var el = (t.nodeType === 1) ? t : (t.parentElement || null);
    if (!el || !el.closest) return null;
    /* 本模块自身注入不算外来变动，防自激循环 */
    if (el.closest('[data-b355], #zfB355Wrap, #zfB355Edit')) return null;
    if (el.id === 'zfExtRows' || el.id === 'zfExtChips' || el.id === 'zfExtShelfList') return el;
    return el.closest('#zfExtPanel, #zfExtStrip, #zfExtShelf') || null;
  }
  function onMut(recs) {
    var need = false;
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (r.type === 'attributes') {
        /* 面板由隐藏转可见 → 刷新云端清单（跨浏览器最新值） */
        if (r.target && r.target.id === 'zfExtPanel' && r.target.hidden === false) maybeLoad(false);
        continue;
      }
      if (r.type !== 'childList' || need) continue;
      if (relTarget(r)) { need = true; continue; }
      for (var j = 0; j < r.addedNodes.length; j++) {
        var n = r.addedNodes[j];
        if (n && n.nodeType === 1 && (n.id === 'zfExtPanel' || n.id === 'zfExtStrip' || n.id === 'zfExtShelf')) { need = true; break; }
      }
    }
    if (need) schedulePaint();
  }
  function enhanceAll() {
    injectCreateBlock();
    paintAll();
  }

  ZM.define('b355', {
    init: function (api) {
      A = api;
      ensureStyle();
      window.addEventListener('click', onWinClick, true);
      window.addEventListener('change', onWinChange, true);
      if (window.MutationObserver && document.body) {
        var mo = new MutationObserver(onMut);
        mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
      }
      enhanceAll();
      maybeLoad(true);
      /* 登录后首轮 render 时再拉一次（模块加载早于登录） */
      if (typeof ZM.on === 'function') ZM.on('render', function () { maybeLoad(false); });
      /* 探针：QA/冒烟用 */
      window.ZF_B355 = {
        version: 'b355',
        rows: function () { return (S.rows || []).map(function (r) { return { id: r.id, name: r.name, url: r.url, category: r.category }; }); },
        /* 批次三五九：区分「从未拉取」与「已拉取为空」——b359 播种判据，防首轮拉取完成前抢跑重复播种 */
        loaded: function () { return S.rows !== null; },
        reload: function () { return maybeLoad(true); },
        paint: function () { S.domSig = null; paintAll(); }
      };
    }
  });
})();
