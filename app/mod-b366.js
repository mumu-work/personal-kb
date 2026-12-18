/* 知返 · 批次三六六（合并开发批：M2-F10 总览计数可点明细 + OBS-B357-1 登录提示即刻清空
   + BUG-302 复制节点编号自动处理）
   零 SQL、零 index.html 改动；app.js 仅 ZF_MOD_FILES 加一行 'b366'。

   一、M2-F10（总览 stats-grid 计数可点明细）：
     事实：renderDashboard()（app.js）只对 #page-dashboard .stats-grid 四卡写纯文本计数，
           无任何点击绑定；体检条带的「待确认/未学」明细已被批352（BUG-293）chip 化，
           本批不重复、不回归——增量只落在 stats-grid 三卡：
           知识节点 / 已整理内容 / 待确认问题（「项目与实战案例」卡计数硬编码 '0'、
           无同源明细口径，不动）。
     做法：点卡 → 卡下方就地展开/收起条目面板（标题+编号，每条可点跳转）；
           节点条目 → ZM.api.openNode(id)；待确认条目 → 有 nodeId 开节点、否则 nav('pending')。
           计数口径与 renderDashboard 同源（D.stats 优先、D 缓存兜底），不另造口径；
           空态如实文案；render 钩里开着就重填（数据刷新后不落旧数）。
     幂等判据：事件代理绑在 stats-grid 父容器一次（dataset 标记 host），
           renderDashboard 只改 strong 文本不重建卡片，面板随数据刷新重填。

   二、OBS-B357-1（登录提示即刻清空）：
     事实（批357 QA 实测）：锁屏态预注入 b355 提示块后登录，提示要等
           render 广播→maybeLoad→paintAll→syncAuthHint 链路（约 7.5~8.9s）才清空。
     做法：本模块 250ms 轮询，登录态下即按 b355 既有规则幂等清场——
           #zfB355Msg 仅当原文精确等于 HINT_LOGIN（'登录后可使用云端链接清单'）
           才清空（BUG-299 口径不回归），#zfB355Do 解禁；真实反馈（err/ok 文案）一律不动。
           （首版盯「未登录→已登录」跳变，但模块在 boot() 内加载、init 时 session
           已就绪，跳变等不到——故改为登录态幂等清扫，见 initAuth 注释。）
           不改 mod-b355.js（批次文件不重叠纪律），b355 自身的 syncAuthHint 随后跑到也幂等。
     可调：window.ZF_B366_AUTH_MS（>0 且 <10000 生效），冒烟/调试可加速。

   三、BUG-302（复制节点编号自动处理，用户拍板选B修复）：
     事实：fn_node_copy 副本沿用源节点编号；预检（dry_run）的重号检查只针对目标位置
           （目标父下同编号才算冲突），跨位置同号如实报「编号无重号」——
           与库内实际（已存在同号源节点）观感不一致。
     取舍（实现方式本批裁决）：选「自动加后缀」而非「留空让用户填」——
           留空会把每个复制操作都变成强制填表（重交互），且空编号节点在树里更难辨认；
           自动「-副本」后缀零打扰、可预测，撞号时服务端仍报重号、走 b91 既有改名流程兜底。
     做法（不改 mod-b91.js，两钩挂接）：
       ① 包装 window.ZF_API.nodeCopy：实跑（非 dry_run）且调用方未给 renames 时，
          若源节点有编号则自动注入 renames={源id:{number:源编号+'-副本'}}；
          dry_run / 用户已填改名（conflicts 流程）一律不干预。
       ② 预检文案 DOM 修补：#zfB91CopyPlan 出现「编号无重号，可直接复制」时改写为
          如实文案（跨位置同号不冲突【BUG-028 口径】+ 副本将自动命名「X-副本」），
          改写后文本不再含目标子串，MutationObserver 天然幂等不自激。
     不回归 BUG-028（同父下重复编号无冲突标记，已关闭）：服务端重号判定与
           b91 conflicts→用户改名流程原样保留，本模块只在「无冲突」分支补后缀。 */
(function () {
  'use strict';
  if (window.ZF_B366) return;
  window.ZF_B366 = { version: 'b366', ready: false };
  var ZM = window.ZF_MOD; if (!ZM || !ZM.define) return;
  var U = ZM.u || {};
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function D() { return (ZM.api && ZM.api.D) || {}; }
  function esc(s) {
    if (U && typeof U.esc === 'function') return U.esc(s);
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function toast(msg) { try { ZM.api.toast(msg); } catch (e) {} }

  /* ================= 一、M2-F10：stats-grid 计数可点明细 ================= */
  /* 卡片按 .stat-copy span 文本识别（不按序号，抗模板调序） */
  var CARD_KEYS = { '知识节点': 'nodes', '已整理内容': 'done', '待确认问题': 'pending' };
  var CARD_TITLE = { nodes: '知识节点明细', done: '已整理内容明细', pending: '待确认问题明细' };
  var CARD_EMPTY = {
    nodes: '当前没有知识节点条目。',
    done: '当前没有已整理内容条目。',
    pending: '当前没有待确认问题条目。'
  };
  var panelKey = null;   /* 当前展开的卡 key；null=收起 */

  function activeNodes() {
    var d = D();
    var list = (d.active && d.active.length) ? d.active : (d.nodes || []).filter(function (n) { return n && !n.deleted_at; });
    return list.filter(Boolean);
  }
  function nodeLabel(n) { return ((n.number ? n.number + ' ' : '') + (n.title || '未命名节点')); }
  /* 计数与 renderDashboard 同一表达式（D.stats 优先、D 缓存兜底），不另造口径 */
  function countFor(key) {
    var d = D(), st = d.stats || {};
    if (key === 'nodes') return st.nodes || (d.active ? d.active.length : 0);
    if (key === 'done') return (st.statusCounts && st.statusCounts['已整理']) || 0;
    if (key === 'pending') return (st.pendingItems != null) ? st.pendingItems : (d.pending ? d.pending.length : 0);
    return 0;
  }
  function itemsFor(key) {
    var d = D(), out = [];
    if (key === 'nodes') {
      activeNodes().forEach(function (n) {
        out.push({ kind: 'node', id: n.id, label: nodeLabel(n), sub: '整理状态：' + (n.status || '—') + ' · 掌握状态：' + (n.mastery || '—') });
      });
    } else if (key === 'done') {
      activeNodes().forEach(function (n) {
        if (String(n.status || '') === '已整理') {
          out.push({ kind: 'node', id: n.id, label: nodeLabel(n), sub: '掌握状态：' + (n.mastery || '—') });
        }
      });
    } else if (key === 'pending') {
      (d.pending || []).forEach(function (p) {
        if (!p) return;
        out.push({ kind: 'pending', id: p.nodeId || p.id, label: p.text || '待确认条目',
          sub: '来源：' + (p.nodeTitle || '收件箱') + (p.nodeNumber ? '（' + p.nodeNumber + '）' : '') });
      });
    }
    return out;
  }
  function cardKeyOf(card) {
    var s = q('.stat-copy span', card);
    var t = s ? (s.textContent || '').trim() : '';
    return CARD_KEYS[t] || null;
  }
  function paintCardStates() {
    qa('#page-dashboard .stats-grid .stat-card').forEach(function (c) {
      var k = cardKeyOf(c);
      if (!k) return;   /* 项目卡等无明细口径的卡不装饰 */
      c.style.cursor = 'pointer';
      c.title = '点击展开/收起「' + (CARD_TITLE[k] || '') + '」';
      c.classList.toggle('zf-b366-open', panelKey === k);
    });
  }
  function removePanel() {
    var p = q('#zfB366Panel');
    if (p && p.parentNode) p.parentNode.removeChild(p);
    panelKey = null;
    paintCardStates();
  }
  function panelHtml(key) {
    var items = itemsFor(key);
    var cnt = countFor(key);
    var head = '<div class="zf-b366-panel-head"><b>' + esc(CARD_TITLE[key] || '明细') +
      '</b><span class="zf-b366-panel-count">' + esc(String(cnt)) + ' 条</span>' +
      '<button type="button" class="zf-b366-panel-x" data-zf-b366-act="close" title="收起">×</button></div>';
    if (!items.length) {
      return head + '<div class="zf-b366-empty">' + esc(CARD_EMPTY[key] || '当前没有条目。') + '</div>';
    }
    return head + '<div class="zf-b366-list">' + items.map(function (it, i) {
      return '<button type="button" class="zf-b366-item" data-zf-b366-act="jump" data-zf-b366-key="' + esc(key) +
        '" data-zf-b366-idx="' + i + '">' +
        '<span class="zf-b366-item-title">' + esc(it.label) + '</span>' +
        (it.sub ? '<span class="zf-b366-item-sub">' + esc(it.sub) + '</span>' : '') + '</button>';
    }).join('') + '</div>';
  }
  function openPanel(key) {
    var grid = q('#page-dashboard .stats-grid');
    if (!grid || !grid.parentNode) return;
    var p = q('#zfB366Panel');
    if (!p) {
      p = document.createElement('div');
      p.id = 'zfB366Panel';
      grid.parentNode.insertBefore(p, grid.nextSibling);
    }
    panelKey = key;
    p.innerHTML = panelHtml(key);
    paintCardStates();
  }
  function toggleCard(key) {
    if (panelKey === key) { removePanel(); return; }
    openPanel(key);
  }
  function jumpItem(key, idx) {
    var items = itemsFor(key);
    var it = (idx >= 0 && items[idx]) ? items[idx] : null;
    if (!it) return;
    if (it.kind === 'node') {
      try { ZM.api.openNode(it.id); } catch (e) { toast('这个节点暂时打不开，请刷新后重试'); }
      return;
    }
    if (it.kind === 'pending') {
      if (it.id) { try { ZM.api.openNode(it.id); return; } catch (e) {} }
      try { ZM.api.nav('pending'); } catch (e) { toast('待确认清单暂时打不开，请刷新后重试'); }
    }
  }
  /* 事件代理：绑在 document 捕获相位一次（与 b352 同约定，不依赖基座 onAct 是否就绪） */
  function onActDash(e) {
    var t = e.target;
    var el = t && t.closest ? t.closest('[data-zf-b366-act]') : null;
    if (el) {
      if (document.body && document.body.classList.contains('zf-locked')) return;
      var act = el.getAttribute('data-zf-b366-act');
      try {
        if (act === 'close') { e.preventDefault(); removePanel(); return; }
        if (act === 'jump') {
          e.preventDefault();
          jumpItem(el.getAttribute('data-zf-b366-key'),
            parseInt(el.getAttribute('data-zf-b366-idx') || '-1', 10));
        }
      } catch (err) { console.error('[mod:b366]', err); }
      return;
    }
    /* 卡片点击：closest .stat-card，且只在总览页 stats-grid 内 */
    var card = t && t.closest ? t.closest('#page-dashboard .stats-grid .stat-card') : null;
    if (!card) return;
    if (document.body && document.body.classList.contains('zf-locked')) return;
    var key = cardKeyOf(card);
    if (!key) return;   /* 项目卡等无明细口径的卡不响应 */
    try { toggleCard(key); } catch (err) { console.error('[mod:b366]', err); }
  }
  function injectDashStyle() {
    var css = [
      '#page-dashboard .stat-card.zf-b366-open{border-color:var(--green,#1f6b4f);box-shadow:0 0 0 1px var(--green,#1f6b4f) inset}',
      '#zfB366Panel{margin:-12px 0 26px;border:1px solid var(--line,#d8e0db);border-radius:14px;background:var(--surface,#fff);padding:14px 16px}',
      '#zfB366Panel .zf-b366-panel-head{display:flex;align-items:center;gap:10px;margin-bottom:8px}',
      '#zfB366Panel .zf-b366-panel-count{color:var(--muted,#7b8781);font-size:12px;flex:1}',
      '#zfB366Panel .zf-b366-panel-x{border:0;background:transparent;font-size:16px;line-height:1;cursor:pointer;color:var(--muted,#7b8781);padding:2px 6px}',
      '#zfB366Panel .zf-b366-empty{color:var(--muted,#7b8781);font-size:12.5px;padding:6px 2px}',
      '#zfB366Panel .zf-b366-list{max-height:280px;overflow:auto;display:flex;flex-direction:column;gap:6px}',
      '#zfB366Panel .zf-b366-item{display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:left;border:1px solid var(--line,#d8e0db);border-radius:10px;background:transparent;padding:8px 10px;cursor:pointer}',
      '#zfB366Panel .zf-b366-item:hover{border-color:var(--green,#1f6b4f)}',
      '#zfB366Panel .zf-b366-item-title{font-size:13px;color:var(--text,#23302a)}',
      '#zfB366Panel .zf-b366-item-sub{font-size:11.5px;color:var(--muted,#7b8781)}'
    ].join('\n');
    var el = document.getElementById('zfB366DashStyle');
    if (!el) {
      el = document.createElement('style');
      el.id = 'zfB366DashStyle';
      (document.head || document.documentElement).appendChild(el);
    }
    el.textContent = css;
  }
  function initDash() {
    injectDashStyle();
    try { document.addEventListener('click', onActDash, true); } catch (e) { console.error('[mod:b366] 委派绑定失败', e); }
    /* render 钩：数据刷新后若面板开着则重填（不落旧数）；卡片态同步重刷 */
    ZM.on('render', function () {
      try {
        if (panelKey && q('#zfB366Panel')) {
          var p = q('#zfB366Panel');
          p.innerHTML = panelHtml(panelKey);
        }
        paintCardStates();
      } catch (e) { console.error('[mod:b366] render 重填失败', e); }
    });
  }

  /* ================= 二、OBS-B357-1：登录提示即刻清空 ================= */
  var HINT_LOGIN = '登录后可使用云端链接清单'; /* 与 mod-b355.js 同一原文（BUG-299 口径：只按原文精确比对清空） */
  function sbSession() { return (window.SB && window.SB.session) || null; }
  function authed() { var s = sbSession(); return !!(s && s.access_token); }
  function clearAuthHintNow() {
    /* 镜像 b355 syncAuthHint 的登录分支规则，但不等 render 链——登录跳变瞬间执行 */
    var msg = q('#zfB355Msg');
    var btn = q('#zfB355Do');
    if (msg && (msg.textContent || '').trim() === HINT_LOGIN) {
      msg.textContent = '';
      if (msg.removeAttribute) msg.removeAttribute('data-tone');
    }
    if (btn) btn.disabled = false;
  }
  function initAuth() {
    var ms = Number(window.ZF_B366_AUTH_MS);
    if (!(ms > 0 && ms < 10000)) ms = 250;
    /* 口径：登录态下每拍幂等清扫残留提示。
       为什么不能只盯「未登录→已登录」跳变：本模块经 ZF_MOD_FILES 在 boot() 内加载，
       而 boot() 在 signIn 成功之后——init 时 session 已就绪，跳变早已发生、等不到。
       安全性：clearAuthHintNow 只在文本精确等于 HINT_LOGIN 时清场（BUG-299 口径），
       b355 只在未登录态写 HINT_LOGIN，故登录态下该文案出现即残留、清扫无副作用；
       登出后 b355 会重写提示，此时 authed()=false 本模块不再清扫，互不打架。 */
    setInterval(function () {
      if (!authed()) return;
      try { clearAuthHintNow(); } catch (e) { console.error('[mod:b366] 登录提示即刻清空失败', e); }
    }, ms);
  }

  /* ================= 三、BUG-302：复制编号自动加「-副本」后缀 + 预检文案如实化 ================= */
  var COPY_SUFFIX = '-副本';
  function srcNumberOf(id) {
    try {
      var n = (ZM.api && ZM.api.nodeById) ? ZM.api.nodeById(id) : null;
      var num = n && n.number != null ? String(n.number).trim() : '';
      return num || '';
    } catch (e) { return ''; }
  }
  function wrapNodeCopy() {
    var api = window.ZF_API;
    if (!api || typeof api.nodeCopy !== 'function') return false;
    if (api.__zfB366CopyWrapped) return true;
    var orig = api.nodeCopy;
    api.nodeCopy = function (id, parent, mode, renames, dryRun) {
      /* 只补「实跑 + 调用方未给 renames」的场景：
         dry_run 预检不干预（预检要拿真实冲突口径）；conflicts 流程用户已填改名不覆盖 */
      if (!dryRun && (renames == null)) {
        var num = srcNumberOf(id);
        if (num) {
          renames = {};
          renames[id] = { number: num + COPY_SUFFIX };
        }
      }
      return orig.call(this, id, parent, mode, renames, dryRun);
    };
    api.__zfB366CopyWrapped = true;
    return true;
  }
  var PLAN_OLD = '编号无重号，可直接复制';
  function patchCopyPlan() {
    var plan = q('#zfB91CopyPlan');
    if (!plan || !plan.innerHTML || plan.innerHTML.indexOf(PLAN_OLD) < 0) return;
    /* 源编号：弹窗开着时 current.nodeId 即复制源（openCopyModal 以 current.nodeId 为源） */
    var srcId = (ZM.api && ZM.api.current && ZM.api.current.nodeId) || null;
    var num = srcId ? srcNumberOf(srcId) : '';
    var repl = num
      ? '与源节点同号「' + esc(num) + '」——跨位置同号不算冲突（同父重号才拦截），确认复制时副本将自动命名「' + esc(num + COPY_SUFFIX) + '」'
      : '跨位置同号不算冲突（同父重号才拦截），确认复制时副本编号将自动加「' + esc(COPY_SUFFIX) + '」后缀';
    plan.innerHTML = plan.innerHTML.split(PLAN_OLD).join(repl);
    /* 替换后文本不再含 PLAN_OLD，observer 再次触发时上方 indexOf 早退，天然幂等 */
  }
  function initCopy() {
    wrapNodeCopy();
    /* ZF_API 若晚于本模块注册（异常时序），render 钩里再补一次 */
    ZM.on('render', function () { try { wrapNodeCopy(); } catch (e) {} });
    if (window.MutationObserver && document.body) {
      try {
        new MutationObserver(function () {
          try { patchCopyPlan(); } catch (e) { console.error('[mod:b366] 预检文案修补失败', e); }
        }).observe(document.body, { childList: true, subtree: true, characterData: true });
      } catch (e) { console.error('[mod:b366] 预检文案观察器绑定失败', e); }
    }
  }

  ZM.define('b366', {
    init: function () {
      try { initDash(); } catch (e) { console.error('[mod:b366] dash 初始化失败', e); }
      try { initAuth(); } catch (e) { console.error('[mod:b366] auth 初始化失败', e); }
      try { initCopy(); } catch (e) { console.error('[mod:b366] copy 初始化失败', e); }
      window.ZF_B366.ready = true;
    }
  });
})();
