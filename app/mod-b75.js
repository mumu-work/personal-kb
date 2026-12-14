/* 知返 · 批次七十五（M2-F10 结构变动预演 + M5-F12 通用事件流水 + BUG-180 配套，零 SQL、零 index.html 改动）

   M2-F10 结构变动预演（条文：「改名、改号、拖拽、合并前，列出将受影响的关联、快照、导入匹配项」；
   验收：「预演条数等于变动后实际进入待修复的条数；取消则零变动〔G5/A1〕」）：
     现状盘点（批次75 全链核查）：
       · 模块删除：app.js openModDelete 已有 fn_module_impact 预演 + 逐字输入确认（保持，不重做）；
       · 节点删除：mod-it22 已有子树计数预演 + 二次确认（保持）；
       · 模块排序：只改 sort_index，不影响关联/快照/导入匹配（跳过，交付声明）；
       · 节点拖拽/改号/合并：界面不存在这些操作（交付声明）；
       · 模块改名/改信息（saveModEdit→API.updateModule）、模块归档/恢复（toggleModuleArchive→API.archiveModule）
         原来无预演 → 本模块在共享 API 对象上加确认门（这两个函数的调用点只有上述两处，包装即全覆盖）。
     「进入待修复」口径：改名与归档都不删除节点、不改动关联端点 → 新增待修复恒为 0 条，
     预演弹窗逐字写明；条数取自 fn_module_impact（产库实测 {nodes,crossRels,internalRels,snapshots,relationTypes}）
     + D.pending 按 nodeId 归属统计的待确认导入匹配项。
     取消 = 弹窗任意关闭路径（取消按钮/×/点背板/Escape）一律 reject、零写入，并 toast「已取消」。

   M5-F12 通用事件流水（条文要点：跨类型通用流水视图、按对象+时间范围可筛、事件表为空时页面表现不变）：
     · 入口：状态与快照页「状态变更流水」面板顶部加「状态变更｜全部事件」切换（与条文「通用事件表同源」一致）；
     · 渲染纪律：行文案一律调 window.ZF_EV.label / objZh / classify（批次63 唯一实现 + 本批扩展），禁止另造；
     · 数据：API.events(500) 直读 v_events（loadAll 只取 40 条进 D.events，不够通用视图用）；
     · 四类必发事件（节点打开/编辑提交/状态变更/关联创建与删除）产库均有埋点（批次75 探针实测 300 行分布）；
     · 筛选：事件类型（按 ZF_EV.classify 实有类）+ 节点下拉 + 起止日期（起>止静默互换），计数「筛出 N / 共 M 条」。
     SQL 侧缺口（本批只报告不起草）：detail_json 列、事件来源页字段、node_open 每对象 200 条滚动淘汰与上限配置。

   BUG-180（足迹标签事件截断 ID 且类型误标）：修复在 mod-it18.js（OBJ_ZH/classify/label 扩展 + 兜底完整标识），
   本模块只依赖扩展后的 ZF_EV。

   批次二一七增量（BUG-194）：paintAll 数据源经 dedupSortConsecutive 去重（同对象 ±10s 且 changed 仅
   sortIndex 的连续重复「改：排序」事件只留第一条，与 it18 M3-F16/paintFeed 同规则），计数随之按去重后口径。

   纪律：只读 v_* 与 fn_*，零表直写；index.html 零改动；app.js 只加一行 import（'b75'）。
   命名：mod-it23.js 已被批次73 占用，沿用批次74 先例使用 mod-b75.js。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD; if (!ZM) return;
  var U = ZM.u || {};
  var VER = 'b75';
  if (window.ZF_B75) return;   /* 防重入 */

  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return U.esc ? U.esc(s) : String(s == null ? '' : s); }
  function D() { return (ZM.api && ZM.api.D) || {}; }
  function toast(m) { ZM.api.toast(m); }
  function EV() { return window.ZF_EV || null; }

  /* ==================== M2-F10 结构变动预演 ==================== */

  function modById(mid) {
    var list = D().modules || [];
    for (var i = 0; i < list.length; i++) if (String(list[i].module_id) === String(mid)) return list[i];
    return null;
  }
  /* 待确认导入匹配项：挂到本模块活跃节点下的 pending 条目数（pending 条目带 nodeId 归属） */
  function pendingMatches(mid) {
    var ids = {};
    (D().active || []).forEach(function (n) { if (String(n.module_id) === String(mid)) ids[String(n.id)] = 1; });
    var c = 0;
    (D().pending || []).forEach(function (p) { if (p && ids[String(p.nodeId)]) c++; });
    return c;
  }
  function impactOf(mid) {
    return ZM.api.API.moduleImpact(mid).then(function (d) {
      d = d || {};
      return {
        ok: true,
        nodes: d.nodes || 0, crossRels: d.crossRels || 0,
        internalRels: d.internalRels || 0, snapshots: d.snapshots || 0,
        pending: pendingMatches(mid)
      };
    }).catch(function () {
      return { ok: false, nodes: null, crossRels: null, internalRels: null, snapshots: null, pending: pendingMatches(mid) };
    });
  }
  function impactRows(imp) {
    function row(k, v) { return '<div class="zfb75-impact-row"><span>' + k + '</span><b>' + v + '</b></div>'; }
    var relTotal = (imp.crossRels == null || imp.internalRels == null) ? null : (imp.crossRels + imp.internalRels);
    return '' +
      row('涉及活跃节点', imp.nodes == null ? '读取失败' : (imp.nodes + ' 个')) +
      row('将受影响的关联', relTotal == null ? '读取失败' : (relTotal + ' 条（跨模块 ' + imp.crossRels + ' / 模块内 ' + imp.internalRels + '）')) +
      row('关联快照', imp.snapshots == null ? '读取失败' : (imp.snapshots + ' 个')) +
      row('待确认导入匹配项', imp.pending + ' 条') +
      row('预计新增待修复', '0 条（本操作不删除节点、不改动关联端点）');
  }

  var MODAL_ID = 'zfb75ImpactModal';
  function cancelErr() {
    /* app.js fail() 对 code==='unauthenticated' 静默返回（既有约定），借用以免「操作失败：已取消」的误报；
       取消文案由本模块在 settle(false) 里自行 toast。 */
    var e = new Error('cancelled');
    e.code = 'unauthenticated';
    e.zfB75Cancel = true;
    return e;
  }
  /* 预演确认门：resolve=确认执行；reject=取消（零变动）。任何关闭路径都按取消处理。 */
  function confirmImpact(opLabel, opDesc, mid) {
    return new Promise(function (resolve, reject) {
      var done = false, iv = null;
      function settle(goAhead) {
        if (done) return;
        done = true;
        if (iv) { clearInterval(iv); iv = null; }
        if (U.isOpen && U.isOpen(MODAL_ID)) U.close(MODAL_ID);
        if (goAhead) resolve();
        else { toast('已取消：本次未做任何改动'); reject(cancelErr()); }
      }
      var body =
        '<p class="zfmod-note">' + esc(opDesc) + '</p>' +
        '<div id="zfb75ImpactBody" class="zfb75-impact"><span class="zfmod-note">正在读取影响范围…</span></div>' +
        '<p class="zfmod-note">取消则零变动：不点「确认执行」，不会有任何写入。</p>' +
        '<div class="zfb75-acts">' +
        '<button type="button" class="zfmod-btn primary" id="zfb75ImpactGo">确认执行</button>' +
        '<button type="button" class="zfmod-btn" id="zfb75ImpactNo">取消</button>' +
        '</div>';
      var wrap = U.openModal(MODAL_ID, '结构变动影响预演 · ' + opLabel, body);
      var go = q('#zfb75ImpactGo', wrap), no = q('#zfb75ImpactNo', wrap), x = q('.zfmod-x', wrap);
      if (go) go.addEventListener('click', function () { settle(true); });
      if (no) no.addEventListener('click', function () { settle(false); });
      if (x) x.addEventListener('click', function () { settle(false); });
      wrap.addEventListener('click', function (e) { if (e.target === wrap) settle(false); });
      /* Escape 走 mod-core 的全局 closeAll（keydown 捕获、先于本模块），轮询兜底按取消处理 */
      iv = setInterval(function () { if (!document.getElementById(MODAL_ID)) settle(false); }, 300);
      impactOf(mid).then(function (imp) {
        var host = q('#zfb75ImpactBody');
        if (!host) return;
        host.innerHTML = (imp.ok ? '' :
          '<p class="zfmod-note">影响范围读取失败（fn_module_impact 不可用）；以下仅含本机可统计项，确认后仍按服务端规则执行并留痕。</p>')
          + impactRows(imp);
      });
    });
  }

  /* 在共享 API 对象上加确认门：updateModule/archiveModule 的全部调用点（saveModEdit/toggleModuleArchive）自动覆盖 */
  function wrapApi() {
    var API0 = ZM.api.API;
    if (!API0) return;
    if (typeof API0.updateModule === 'function' && !API0.updateModule.__zfb75) {
      var upd0 = API0.updateModule;
      API0.updateModule = function (id, patch) {
        var args = arguments;
        var mod = modById(id);
        if (!mod) return upd0.apply(API0, args);
        return confirmImpact(
          '模块信息修改',
          '即将修改模块「' + (mod.name || '') + '」的名称/简介/备注。改名与改信息不影响关联、快照与导入匹配，影响预演如下：',
          id
        ).then(function () { return upd0.apply(API0, args); });
      };
      API0.updateModule.__zfb75 = true;
    }
    if (typeof API0.archiveModule === 'function' && !API0.archiveModule.__zfb75) {
      var arc0 = API0.archiveModule;
      API0.archiveModule = function (id, flag) {
        var args = arguments;
        var mod = modById(id);
        if (!mod) return arc0.apply(API0, args);
        var opLabel = flag ? '归档模块' : '取消归档';
        var desc = flag
          ? '即将归档模块「' + (mod.name || '') + '」：模块与节点保留、可在「已归档模块」恢复，但不再出现在活跃列表。'
          : '即将取消归档模块「' + (mod.name || '') + '」：模块重新回到活跃列表。';
        return confirmImpact(opLabel, desc + '本操作不删除节点、不改动关联端点。', id)
          .then(function () { return arc0.apply(API0, args); });
      };
      API0.archiveModule.__zfb75 = true;
    }
  }

  /* ==================== M5-F12 通用事件流水 ==================== */

  var KIND_ORDER = ['status', 'mastery', 'open', 'node_create', 'node_update', 'node_meta',
    'relation', 'link', 'block', 'attachment', 'tag', 'module', 'pending', 'material',
    'batch', 'interview', 'project', 'reveal', 'import', 'resolve', 'other'];
  var KIND_ZH = {
    status: '整理状态', mastery: '掌握状态', open: '打开节点', node_create: '新建节点',
    node_update: '更新节点', node_meta: '节点其它', relation: '关联', link: '待连接',
    block: '区块', attachment: '附件', tag: '标签', module: '模块', pending: '待确认',
    material: '资料', batch: '导入批次', interview: '面试', project: '项目',
    reveal: '敏感揭示', import: '导入', resolve: '待办确认', other: '其它'
  };
  var FETCH_N = 500, SHOW_N = 200, STALE_MS = 15000;
  var state = {
    view: 'status',
    events: null, eventsAt: 0, err: '', fetching: false,
    filt: { type: '', node: '', from: '', to: '' }
  };

  function pad(x) { return (x < 10 ? '0' : '') + x; }
  function dayTime(iso) {
    var t = new Date(iso);
    if (isNaN(t.getTime())) return { day: '', time: '' };
    var now = new Date();
    var day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var t0 = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
    var diff = Math.round((day0 - t0) / 86400000);
    var day = diff === 0 ? '今天' : diff === 1 ? '昨天' : (t.getMonth() + 1) + ' 月 ' + t.getDate() + ' 日';
    return { day: day, time: pad(t.getHours()) + ':' + pad(t.getMinutes()) };
  }
  function fmtFull(iso) {
    var ev2 = EV();
    if (ev2 && ev2.fmtFull) return ev2.fmtFull(iso);
    var t = new Date(iso);
    if (isNaN(t.getTime())) return '';
    return t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate()) + ' ' + pad(t.getHours()) + ':' + pad(t.getMinutes());
  }
  /* 节点筛选的归属口径：detail.nodeId/node_id 优先（区块/附件等事件的归属节点）；
     object_id 只在能解析为节点时采用（节点类事件 object_id 即节点 id）；
     关联事件 object_id 是关联 id、双端点不猜归属，不进节点筛选（交付声明）。 */
  function rowsNode(ev) {
    var d = (ev && ev.detail) || {};
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    if (d.nodeId || d.node_id) return d.nodeId || d.node_id;
    var oid = ev && ev.object_id;
    if (oid && ZM.api.nodeById(oid)) return oid;
    return null;
  }
  function nameOf(id) {
    var ev2 = EV();
    if (ev2 && ev2.nodeName) return ev2.nodeName(id);
    var n = ZM.api.nodeById(id);
    return n ? (n.title || '未命名节点') : (id ? '节点·' + String(id).slice(0, 8) : '未知节点');
  }

  function evSec() {
    var panel = q('#page-snapshots [data-tab-panel-id="events"]') || q('[data-tab-panel-id="events"]');
    if (!panel) return null;
    return q('section', panel) || panel;
  }
  function ensureStyle() {
    if (!U.style) return;
    U.style('zfb75Style', [
      '.zfb75-sw{display:inline-flex;gap:0;margin:0 0 10px;border:1px solid var(--line,#e5e7eb);border-radius:8px;overflow:hidden}',
      '.zfb75-sw button{border:0;background:var(--surface,#fff);padding:5px 12px;font-size:12px;cursor:pointer;color:var(--text-3,#6b7280)}',
      '.zfb75-sw button.on{background:var(--green,#15803d);color:#fff}',
      '#zfb75All{display:none}',
      'section.zfb75-all #zfb75All{display:block}',
      'section.zfb75-all .event-row{display:none!important}',
      'section.zfb75-all #zfFlowFilter{display:none!important}',
      'section.zfb75-all #zfFlowEmpty{display:none!important}',
      '.zfb75-impact{margin:8px 0;border:1px solid var(--line,#e5e7eb);border-radius:10px;padding:10px 12px}',
      '.zfb75-impact-row{display:flex;justify-content:space-between;gap:12px;padding:4px 0;font-size:13px}',
      '.zfb75-impact-row span{color:var(--text-3,#6b7280)}',
      '.zfb75-acts{display:flex;gap:8px;justify-content:flex-end;margin-top:10px}',
      '.zfb75-bar{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:0 0 8px}',
      '.zfb75-bar select.select{max-width:150px}',
      '.zfb75-bar input[type="date"]{max-width:140px}',
      '.zfb75-count{font-size:11px;color:var(--muted,#6b7280);white-space:nowrap}',
      '.zfb75-row{display:flex;gap:12px;padding:9px 0;border-top:1px solid var(--line,#e5e7eb)}',
      '.zfb75-row .event-time{flex:0 0 56px;font-size:11px;color:var(--muted,#6b7280);line-height:1.5}',
      '.zfb75-row .event-copy{min-width:0}',
      '.zfb75-row .event-copy strong{display:block;font-size:13px;font-weight:600;color:var(--text,#111827)}',
      '.zfb75-row .event-copy small{display:block;font-size:11px;color:var(--muted,#6b7280);margin-top:2px}',
      '@media(max-width:720px){.zfb75-bar select.select,.zfb75-bar input[type="date"]{max-width:44vw}}'
    ].join('\n'));   /* U.style 直接 textContent=入参：数组会被隐式 join(',') 粘连规则，必须显式拼串 */
  }
  function ensureUI() {
    var sec = evSec();
    if (!sec) return null;
    ensureStyle();
    var head = q('.section-head', sec);
    var sw = q('#zfb75Sw', sec);
    if (!sw) {
      sw = document.createElement('div');
      sw.id = 'zfb75Sw';
      sw.className = 'zfb75-sw';
      sw.innerHTML = '<button type="button" data-v="status" class="on">状态变更</button><button type="button" data-v="all">全部事件</button>';
      if (head && head.nextSibling) sec.insertBefore(sw, head.nextSibling);
      else sec.appendChild(sw);
      sw.addEventListener('click', function (e) {
        var b = e.target && e.target.closest ? e.target.closest('button[data-v]') : null;
        if (b) setView(b.getAttribute('data-v'));
      });
    }
    var box = q('#zfb75All', sec);
    if (!box) {
      box = document.createElement('div');
      box.id = 'zfb75All';
      sw.parentNode.insertBefore(box, sw.nextSibling);
    }
    return sec;
  }

  function setView(v) {
    var sec = ensureUI();
    if (!sec) return;
    state.view = v === 'all' ? 'all' : 'status';
    var sw = q('#zfb75Sw', sec);
    if (sw) qa('button', sw).forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-v') === state.view); });
    sec.classList.toggle('zfb75-all', state.view === 'all');
    if (state.view === 'all') refresh(false);
    else { try { if (EV() && EV().paintFlow) EV().paintFlow(); } catch (e) {} }
  }

  function refresh(force) {
    var stale = !state.events || (Date.now() - state.eventsAt) > STALE_MS;
    if (force || stale) {
      if (state.fetching) return Promise.resolve(false);
      state.fetching = true;
      return ZM.api.API.events(FETCH_N).then(function (rows) {
        state.events = Array.isArray(rows) ? rows : [];
        state.eventsAt = Date.now();
        state.err = '';
      }).catch(function (e) {
        state.err = String((e && e.message) || e || '读取失败');
      }).then(function () {
        state.fetching = false;
        paintAll();
        return true;
      });
    }
    paintAll();
    return Promise.resolve(true);
  }

  /* ---------- BUG-194：连续相同排序事件去重（与 it18 M3-F16 同规则：同对象 ±10s 且 changed 仅 sortIndex） ----------
     产库实测存在同对象同微秒时间戳的完全重复「改：排序」事件（同一排序动作的多条重复留痕），
     it18 只在总览足迹 dedup，本视图（全部事件）此前无去重 → 同一时刻连记多条造成噪声。 */
  function dedupChangedList(ev) {
    var c = ((ev && ev.detail) || {}).changed, out = [];
    if (Object.prototype.toString.call(c) === '[object Array]') c.forEach(function (k) { out.push(String(k)); });
    return out;
  }
  function dedupSortConsecutive(events) {
    if (!events || events.length < 2) return events;
    /* BUG-194（批234）：旧实现只与"上一条已保留行"比较，同 object_id 的重复排序事件一旦被别的对象的行
       隔开就漏过去重（验收口径是「同 object_id ±10s 只显首条」，不要求相邻）。
       改为按 object_id 维护锚点 lastKept：锚点与当前行同对象、时间差 ≤10s、且两者都是纯 sortIndex 变更时丢弃当前行。 */
    var out = [];
    var lastKept = Object.create(null);
    for (var i = 0; i < events.length; i++) {
      var cur = events[i];
      var oid = String(cur.object_id || '');
      var tCur = Date.parse(cur.created_at || '') || 0;
      var chCur = dedupChangedList(cur);
      var anchor = lastKept[oid];
      if (anchor && Math.abs(tCur - anchor.t) <= 10000 &&
          anchor.ch.length === 1 && chCur.length === 1 &&
          anchor.ch[0] === 'sortIndex' && chCur[0] === 'sortIndex') {
        continue;   /* 同对象 ±10s 内的纯排序重复事件——只显首条（非相邻同样生效） */
      }
      out.push(cur);
      lastKept[oid] = { t: tCur, ch: chCur };
    }
    return out;
  }

  function paintAll() {
    var sec = ensureUI();
    if (!sec || state.view !== 'all') return;
    var box = q('#zfb75All', sec);
    if (!box) return;
    var ev2 = EV();
    var events = dedupSortConsecutive(state.events || []);
    /* 筛选条（一次构建） */
    var bar = q('#zfb75Bar', box);
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'zfb75Bar';
      bar.className = 'zfb75-bar';
      bar.innerHTML =
        '<select class="select" id="zfb75Type" title="事件类型"></select>' +
        '<select class="select" id="zfb75Node" title="按节点筛选"></select>' +
        '<input type="date" id="zfb75From" title="起始日期">' +
        '<input type="date" id="zfb75To" title="截止日期">' +
        '<span class="zfb75-count" id="zfb75Count"></span>';
      box.appendChild(bar);
      var rowsHost = document.createElement('div');
      rowsHost.id = 'zfb75Rows';
      box.appendChild(rowsHost);
      bar.addEventListener('change', function (e) {
        var t = e.target || {};
        if (t.id === 'zfb75Type') state.filt.type = t.value;
        if (t.id === 'zfb75Node') state.filt.node = t.value;
        if (t.id === 'zfb75From') state.filt.from = t.value;
        if (t.id === 'zfb75To') state.filt.to = t.value;
        paintAll();
      });
    }
    /* 类型下拉：按库内实有类重建（保留选择） */
    var typeSel = q('#zfb75Type', bar);
    var kinds = {};
    events.forEach(function (ev) { if (ev2) kinds[ev2.classify(ev)] = 1; });
    var curT = state.filt.type;
    typeSel.innerHTML = '<option value="">全部类型</option>';
    KIND_ORDER.forEach(function (k) {
      if (!kinds[k] && k !== curT) return;
      var op = document.createElement('option');
      op.value = k; op.textContent = KIND_ZH[k] || k;
      typeSel.appendChild(op);
    });
    typeSel.value = curT;
    if (typeSel.value !== curT) { state.filt.type = ''; typeSel.value = ''; }
    /* 节点下拉：只收能解析到节点的条目（区块等事件的归属节点经 detail.nodeId） */
    var nodeSel = q('#zfb75Node', bar);
    var curN = state.filt.node, seen = {}, nopts = [];
    events.forEach(function (ev) {
      var nid = rowsNode(ev);
      if (!nid || seen[String(nid)]) return;
      if (!ZM.api.nodeById(nid)) return;
      seen[String(nid)] = 1;
      nopts.push({ id: String(nid), name: nameOf(nid) });
    });
    nodeSel.innerHTML = '<option value="">全部节点</option>';
    nopts.forEach(function (o) {
      var op = document.createElement('option');
      op.value = o.id; op.textContent = o.name;
      nodeSel.appendChild(op);
    });
    nodeSel.value = curN;
    if (nodeSel.value !== curN) { state.filt.node = ''; nodeSel.value = ''; }
    /* 过滤（起 > 止 静默互换） */
    var f = state.filt, fFrom = f.from, fTo = f.to;
    if (fFrom && fTo && fFrom > fTo) { var tmp = fFrom; fFrom = fTo; fTo = tmp; }
    var filtered = events.filter(function (ev) {
      if (f.type && ev2 && ev2.classify(ev) !== f.type) return false;
      if (f.node && String(rowsNode(ev)) !== String(f.node)) return false;
      var t = Date.parse(ev.created_at || '') || 0;
      if (fFrom && t < Date.parse(fFrom + 'T00:00:00')) return false;
      if (fTo && t > Date.parse(fTo + 'T23:59:59')) return false;
      return true;
    });
    /* 重绘 */
    var host = q('#zfb75Rows', box);
    host.innerHTML = '';
    if (state.err) {
      host.innerHTML = '<div class="position-note"><span><strong>事件读取失败</strong> ' + esc(state.err) + '；状态变更视图不受影响。</span></div>';
    } else if (!events.length) {
      host.innerHTML = '<div class="position-note"><span><strong>暂无事件记录</strong> 事件表为空时页面其余部分保持原样。</span></div>';
    } else if (!filtered.length) {
      host.innerHTML = '<div class="position-note"><span><strong>当前筛选无匹配</strong> 调整事件类型、节点或日期区间后再看。</span></div>';
    } else {
      filtered.slice(0, SHOW_N).forEach(function (ev) { host.appendChild(rowEl(ev)); });
      if (filtered.length > SHOW_N) {
        var more = document.createElement('div');
        more.className = 'zfmod-note';
        more.textContent = '仅显示前 ' + SHOW_N + ' 条，请用筛选缩小范围。';
        host.appendChild(more);
      }
    }
    /* 计数（可答「某节点这一周被打开几次」：类型=打开节点 + 节点 + 日期区间） */
    var cnt = q('#zfb75Count', bar);
    if (cnt) {
      cnt.textContent = events.length
        ? (filtered.length === events.length
          ? ('共 ' + filtered.length + ' 条（库内最近 ' + FETCH_N + ' 条）')
          : ('筛出 ' + filtered.length + ' / 共 ' + events.length + ' 条'))
        : '';
    }
  }
  function rowEl(ev) {
    var ev2 = EV();
    var el = document.createElement('div');
    el.className = 'zfb75-row';
    var dt = dayTime(ev.created_at);
    var et = document.createElement('span');
    et.className = 'event-time';
    et.textContent = dt.day;
    if (dt.time) {
      et.appendChild(document.createElement('br'));
      et.appendChild(document.createTextNode(dt.time));
    }
    var copy = document.createElement('div');
    copy.className = 'event-copy';
    var st = document.createElement('strong');
    /* 渲染纪律：主文案一律 ZF_EV.label（批次63 唯一实现 + 批次75 扩展），本模块不另造渲染 */
    st.textContent = ev2 ? ev2.label(ev) : String(ev.action || '');
    var sm = document.createElement('small');
    var kind = ev2 ? ev2.classify(ev) : 'other';
    sm.textContent = (ev2 ? ev2.objZh(ev) : '对象') + ' · ' + (KIND_ZH[kind] || kind) + ' · ' + fmtFull(ev.created_at);
    copy.appendChild(st); copy.appendChild(sm);
    el.appendChild(et); el.appendChild(copy);
    return el;
  }

  /* ---------- 对外探针 ---------- */
  window.ZF_B75 = {
    version: VER, ready: true,
    state: state,
    setView: setView, refresh: refresh, paintAll: paintAll,
    pendingMatches: pendingMatches, confirmImpact: confirmImpact
  };

  ZM.define('b75', {
    init: function () {
      try { wrapApi(); } catch (e) { console.error('[mod:b75] wrapApi', e); }
      ZM.on('render', function () {
        try {
          var sec = ensureUI();
          if (sec && state.view === 'all') {
            var stale = !state.events || (Date.now() - state.eventsAt) > STALE_MS;
            if (stale) refresh(false); else paintAll();
          }
        } catch (e) { console.error('[mod:b75] render', e); }
      });
    }
  });
})();
