/* ============================================================
 * mod-b205 —— BUG-205｜操作流水面板扩窗：突破「最近 40 条」窗口
 * 批次205（BUG-205，缺陷表 reczz28kvaGqOGQ1）
 *
 * 背景与根因（以 app.js/api.js 源码为准）：
 *   app.js:286 loadAll 只拉 API.events(40)（api.js:116 v_events limit=40），
 *   D.events 恒为最近 40 条；it18 状态流水 paintFlow 再 slice(0,50) 显示帽、
 *   b75 全部事件视图另有 FETCH_N=500/SHOW_N=200 双帽——更早历史界面上查不到。
 *   用户 2026-12-13 拍板：扩窗口。
 *
 * 修法（纯前端，零新 SQL）：
 *   v_events 是只读视图（红线：authenticated 可读、anon 零授权），PostgREST 原生
 *   支持 limit 与 created_at=lte 过滤 → 扩窗是纯 REST keyset 分页，不需要新 RPC。
 *   分页锚点 = 当前已加载最旧一条的 created_at（keyset 优于 offset：头部新增事件
 *   不会让后续翻页错位；残余边界：两次抓取间隙若有新增事件，旧窗口尾部几条会被
 *   挤出且不再补回，量级可忽略，交付披露）。
 *
 *   统一事件仓库：st.older 保存「基窗以外」的更旧事件（每页 200 条），
 *   fullList() = 基窗（D.events 与 b75 大窗取长者，同为最新 N 条连续窗口）
 *   ∪ st.older，dedup by id 且恒按 created_at desc；syncD() 把合并结果写回
 *   D().events，令 it18 的筛选天然作用于全量（D 是其筛选数据源）；b75 全部事件
 *   视图的续接筛选直接基于 fullList()（b75 state.events 是其自有 500 窗）。
 *
 *   续接起点 = DOM 实测原生已渲染行数（不是固定 50/200 帽）——筛选命中数不足
 *   帽值时原生行数 < 帽，固定 slice(帽) 会把「原生未显示的第 N~帽 条」漏掉；
 *   实测起点对帽与筛选短窗都自洽。原生行判定：状态视图 = sec 内
 *   .event-row:not(.zfb205-row)；全部视图 = #zfb75Rows 内 .zfb75-row。
 *
 *   渲染接管三层（it18/b75 都有包装拦不到的闭包直调路径）：
 *     ① 门面包装 ZF_EV.paintFlow / ZF_B75.paintAll（__zfb205 幂等标记）；
 *     ② 自有 ZM.on('render')（注册序在最后，it18 闭包 paintFlow 跑完后执行）；
 *     ③ MutationObserver（childList+subtree，80ms 去抖，兜 b75 refresh/setView 直调）。
 *   续接渲染（结构逐字复制先行模块，不重造样式）：
 *     · 状态视图：filtered.slice(原生行数) → #zfB205FlowMore，行 =
 *       div.event-row.zf18-row.zfb205-row（span.event-time + div.event-copy
 *       strong=ZF_EV.rowLabel(r) small=objZh·fmtFull），与 paintFlow 行一致；
 *       paintFlow 清场会扫掉这些行，afterPaint 按签名重建；续接非空且原生 0 行
 *       （筛选命中全在旧段）时摘除 #zfFlowEmpty「当前筛选无匹配」假空态。
 *     · 全部事件视图：filtered.slice(原生行数) → #zfB205AllMore，行 =
 *       div.zfb75-row.zfb205-row（strong=ZF_EV.label(ev)）；移除宿主内文本前缀
 *       「仅显示前」的 .zfmod-note（200 帽提示，扩窗后不再成立）；见底时把
 *       #zfb75Count 改写为「共 N 条（库内全量）」/「筛出 X / 共 N 条」（口径
 *       = fullList 全量，b75 原文案的「库内最近 500 条」在扩窗后不再成立）。
 *     · 双视图显隐用注入 CSS 跟随 section.zfb75-all（与 b75 原生机制同沟）。
 *   翻页完成后的原生重绘：loadOlder 成功 → syncD 后主动调 ZF_EV.paintFlow()
 *   （全部视图时另调 ZF_B75.paintAll()）——原生行与计数（#zfFlowCount「共 N 条」）
 *   同步扩到全量口径，不停留在 40 窗旧计数。
 *   操作条 #zfB205FlowBar / #zfB205AllBar 四态：默认「加载更早 200 条」/
 *   fetching「加载中…」/ err「加载失败」+重试 / 见底「已到最早记录 · 库内共 N 条」；
 *   sec.appendChild(bar) 恒移末尾修复 paintFlow 重建行造成的顺序错乱。
 *   签名幂等：view/fullCount/filtered.length/原生行数/reachedEnd/fetching/err/
 *   filt 四值 +「bar 不在末尾则强制重排」，任何一层接管重复触发都是恒等重绘。
 *
 * 降级（红线不炸不白屏）：v_events 拉取失败 → err 态 + 重试，初始窗口原样可用；
 *   D 不暴露 / 宿主不存在 / 先行模块未注册 → 对应视图静默不动。
 *
 * 边界（交付披露）：①「全量」按 keyset 翻页渐近加载，未点「加载更早」时视图仍
 *   是各自既有帽（50/200）+ 基窗；②见底判定 = 拉取返回 <200 行 / b75 大窗
 *   <500 行（已包含全部）/ 初始窗口 <40 行（库内本就不足一页）；③两次抓取间隙
 *   新增事件会把旧窗口尾部几条挤出且不再补回（keyset 固有，量级可忽略）；
 *   ④b75 大窗 FETCH_N=500 未改——其本身就是更大的初始基窗，扩窗在其尾部续接；
 *   ⑤续接行 small 行省略 b75 的事件类型中字段（KIND_ZH 为 b75 闭包常量未导出）。
 *
 * 探针：window.ZF_B205 = { version, ready, probe, loadOlder, fullList }
 *
 * 批次二一七增量（BUG-194）：全部事件视图的展示宇宙改经 universeAll()（fullList 去重后），
 *   规则与 it18 M3-F16/b75 相同（同对象 ±10s 且 changed 仅 sortIndex 的连续重复只留一条）；
 *   计数重写与操作条见底文案同步按去重后口径（fillBar 增 totalOverride 参，状态视图不传保持原口径）。
 * ============================================================ */
(function () {
  var ZM = window.ZF_MOD; if (!ZM || !ZM.define) return;
  if (window.ZF_B205) return;

  var VERSION = 'b205';
  var PAGE = 200;        // 每页拉取条数（验收口径 ≥200 条可翻页）
  var OBS_MS = 80;       // MutationObserver 去抖

  var st = {
    older: [],           // 基窗以外的更旧事件（desc）
    reachedEnd: false,   // 库内已无更早记录
    fetching: false,
    err: '',
    initCount: null,     // 首次观察到的基窗长度（<200 说明库内不足一页；批352 基窗 40→200）
    sigFlow: '',         // 状态视图续接渲染签名（幂等）
    sigAll: '',          // 全部视图续接渲染签名（幂等）
    fetches: 0           // 探针计数：loadOlder 成功次数
  };

  /* ---------- 工具 ---------- */
  function A() { return (ZM.api && ZM.api.API) || window.ZF_API || null; }
  function D() { return (ZM.api && ZM.api.D) || null; }   /* ZM.api.D 是数据对象（非函数），与 mod-b75 同构 */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function debounce(fn, ms) {
    var t = null;
    return function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms); };
  }
  function readV(query) {
    var api = A();
    if (api && typeof api.read === 'function') return api.read('v_events', query);
    return Promise.reject(new Error('API.read unavailable'));
  }
  function pad(x) { return x < 10 ? '0' + x : '' + x; }
  /* 与 it18 fmtDayTime / b75 dayTime 同构：今天/昨天/M 月 D 日 + HH:mm */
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

  /* ---------- 数据层 ---------- */
  // 基窗：D.events（loadAll 的最近 40 条）与 b75 大窗（最近 ≤500 条）取长者——
  // 两者都是「最新 N 条」连续窗口，头部一致；长者在头部更完整。
  function baseList() {
    var best = [];
    try {
      var d = D();
      if (d && Array.isArray(d.events) && d.events.length) best = d.events;
    } catch (e) {}
    try {
      var b = window.ZF_B75 && ZF_B75.state;
      if (b && Array.isArray(b.events) && b.events.length > best.length) best = b.events;
    } catch (e) {}
    return best;
  }
  function fullList() {
    var base = baseList();
    var seen = {};
    var out = [];
    base.concat(st.older).forEach(function (ev) {
      if (!ev) return;
      var k = ev.id != null ? String(ev.id) : JSON.stringify([ev.created_at, ev.action, ev.object_id]);
      if (seen[k]) return;
      seen[k] = 1;
      out.push(ev);
    });
    out.sort(function (x, y) {
      var a = x && x.created_at || '', b = y && y.created_at || '';
      return a < b ? 1 : a > b ? -1 : 0;
    });
    return out;
  }
  /* ---------- BUG-194：连续相同排序事件去重（与 it18 M3-F16、b75 批次二一七同规则） ----------
     全部事件视图的展示宇宙（原生行 + 续接行 + 计数）统一按去重后口径，避免与 b75 原生区行数错位。 */
  function dedupChangedList(ev) {
    var c = ((ev && ev.detail) || {}).changed, out = [];
    if (Object.prototype.toString.call(c) === '[object Array]') c.forEach(function (k) { out.push(String(k)); });
    return out;
  }
  function dedupSortConsecutive(events) {
    if (!events || events.length < 2) return events;
    /* BUG-194（批234）：旧实现只与"上一条已保留行"比较，同 object_id 的重复排序事件一旦被别的对象的行
       隔开就漏过去重（验收口径是「同 object_id ±10s 只显首条」，不要求相邻）。
       改为按 object_id 维护锚点 lastKept：锚点与当前行同对象、时间差 ≤10s、且两者都是纯 sortIndex 变更时丢弃当前行。
       本函数是「全部事件视图」的展示宇宙口径，uniCount/fullCount 必须同源。 */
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
  // 全部事件视图的展示宇宙 = 去重后的全量（基窗 ∪ older）；状态视图不经此函数（其宇宙不含排序事件）
  function universeAll() { return dedupSortConsecutive(fullList()); }

  // 合并写回 D().events，令 it18 的筛选天然作用于全量（D 是其筛选数据源）
  function syncD() {
    try {
      var d = D();
      if (d && Array.isArray(d.events)) d.events = fullList();
    } catch (e) {}
  }
  function oldestTs() {
    var t = null;
    baseList().concat(st.older).forEach(function (ev) {
      if (!ev || !ev.created_at) return;
      if (!t || ev.created_at < t) t = ev.created_at;
    });
    return t;
  }
  /* 数据未就绪 ≠ 已到底（批205 首屏竞态修复，KM 验收打回）：
     首帧 paint 可能早于 D.events(40) 与 b75(500) 任一就绪（baseList()=0）——
     旧版 initCount 首帧落定 0 且不复算，atEnd 第三分支永真，按钮消失+假「库内共 40 条」，页面生命周期内不自愈。 */
  function baseReady() { return baseList().length > 0; } // 基窗任一（D.events 40 窗 / b75 500 窗）拿到数据才算就绪
  /* 基窗拉取完成信号（空库判据，KM 二轮附带项2）：D.events 初始即 []（app.js:9）无法区分未加载/已加载空；
     但 D.stats 初始 null、loadAll 同一 Promise.all 完成后赋 {}（app.js:296）；b75 state.events 初始 null、拉取后变数组（mod-b75.js:180）。 */
  function baseLoaded() {
    try { var d = D(); if (d && d.stats != null) return true; } catch (e) {}
    try { var b = window.ZF_B75 && ZF_B75.state; if (b && Array.isArray(b.events)) return true; } catch (e) {}
    return false;
  }
  function atEnd() {
    if (!baseReady()) return baseLoaded(); // 未就绪≠未拉完：拉取完成且基窗 0 行 = 空库，直接判到底（不再永 loading）
    if (st.reachedEnd) return true;
    try {
      var b = window.ZF_B75 && ZF_B75.state;
      if (b && Array.isArray(b.events) && b.events.length > 0 && b.events.length < 500) return true; // 大窗未拉满 = 库内就这么多
    } catch (e) {}
    if (!st.older.length && st.initCount != null && st.initCount < 200) return true; // 库内不足一页（批352：基窗由 40 改 200，阈值同步）
    return false;
  }
  /* 翻页完成后的原生重绘：原生行与计数同步扩到全量口径（包装链会带出 afterPaint） */
  function repaintNative() {
    try { if (window.ZF_EV && typeof ZF_EV.paintFlow === 'function') ZF_EV.paintFlow(); } catch (e) {}
    try {
      if (viewIsAll() && window.ZF_B75 && typeof ZF_B75.paintAll === 'function') ZF_B75.paintAll();
    } catch (e) {}
  }

  // keyset 翻页：锚点 = 当前已加载最旧一条的 created_at（含边界 + dedup 兜底）
  function loadOlder() {
    if (st.fetching) return Promise.resolve(false);
    if (atEnd()) return Promise.resolve(false);
    var old = oldestTs();
    if (!old) return Promise.resolve(false);
    st.fetching = true; st.err = '';
    repaint();
    return readV('select=*&order=created_at.desc&limit=' + PAGE + '&created_at=lte.' + encodeURIComponent(old))
      .then(function (rows) {
        st.fetching = false;
        if (!Array.isArray(rows)) rows = [];
        if (rows.length < PAGE) st.reachedEnd = true;
        var seen = {};
        fullList().forEach(function (ev) { if (ev && ev.id != null) seen[String(ev.id)] = 1; });
        rows.forEach(function (ev) {
          if (!ev) return;
          if (ev.id != null && seen[String(ev.id)]) return;
          st.older.push(ev);
          if (ev.id != null) seen[String(ev.id)] = 1;
        });
        st.older.sort(function (a, b) {
          var x = a && a.created_at || '', y = b && b.created_at || '';
          return x < y ? 1 : x > y ? -1 : 0;
        });
        st.fetches++;
        syncD();
        repaintNative();
        repaint();
        return true;
      })
      .catch(function (e) {
        st.fetching = false;
        st.err = (e && (e.message || e)) ? String(e.message || e) : 'fetch failed';
        repaint();
        return false;
      });
  }

  /* ---------- DOM ---------- */
  function hostSec() { return document.querySelector('#page-snapshots [data-tab-panel-id="events"] > section'); }
  function viewIsAll(sec) {
    sec = sec || hostSec();
    return !!(sec && sec.classList && sec.classList.contains('zfb75-all'));
  }
  function ensureBox(sec, id) {
    var el = sec.querySelector('#' + id);
    if (el) return el;
    el = document.createElement('div');
    el.id = id;
    return el;
  }
  function timeCellHtml(isoStr) {
    var dt = dayTime(isoStr);
    return '<span class="event-time">' + esc(dt.day) + (dt.time ? '<br>' + esc(dt.time) : '') + '</span>';
  }
  /* 原生已渲染行数（续接起点的 DOM 实测）：状态视图 .event-row 去掉本模块续接行；
     全部视图只数 b75 宿主 #zfb75Rows 内的行（本模块续接行在 #zfB205AllMore 里） */
  function nativeShownFlow(sec) {
    return sec.querySelectorAll('.event-row:not(.zfb205-row)').length;
  }
  function nativeShownAll(sec) {
    return sec.querySelectorAll('#zfb75Rows .zfb75-row').length;
  }
  /* 状态视图续接行：逐字复制 it18 paintFlow 行结构（row 对象 {ev,kind,nodeId,nodeName,from,to}） */
  function renderFlowRows(container, rows) {
    if (!container) return;
    var ev = window.ZF_EV || null;
    var html = '';
    (rows || []).forEach(function (r) {
      if (!r || !r.ev) return;
      var lbl = ev && typeof ev.rowLabel === 'function' ? ev.rowLabel(r) : String(r.ev.action || '');
      var sub = (ev && typeof ev.objZh === 'function' ? ev.objZh(r.ev) : '对象') + ' · ' +
        (ev && typeof ev.fmtFull === 'function' ? ev.fmtFull(r.ev.created_at) : String(r.ev.created_at || ''));
      html += '<div class="event-row zf18-row zfb205-row">' + timeCellHtml(r.ev.created_at) +
        '<div class="event-copy"><strong>' + esc(lbl) + '</strong><small>' + esc(sub) + '</small></div></div>';
    });
    container.innerHTML = html;
  }
  /* 全部事件视图续接行：逐字复制 b75 rowEl 结构（原始事件对象）；
     small 行省略事件类型中字段（KIND_ZH 为 b75 闭包常量未导出），见头注边界⑤ */
  function renderAllRows(container, events) {
    if (!container) return;
    var ev = window.ZF_EV || null;
    var html = '';
    (events || []).forEach(function (e) {
      if (!e) return;
      var lbl = ev && typeof ev.label === 'function' ? ev.label(e) : String(e.action || '');
      var sub = (ev && typeof ev.objZh === 'function' ? ev.objZh(e) : '对象') + ' · ' +
        (ev && typeof ev.fmtFull === 'function' ? ev.fmtFull(e.created_at) : String(e.created_at || ''));
      html += '<div class="zfb75-row zfb205-row">' + timeCellHtml(e.created_at) +
        '<div class="event-copy"><strong>' + esc(lbl) + '</strong><small>' + esc(sub) + '</small></div></div>';
    });
    container.innerHTML = html;
  }
  function removeNote(sec) { // 移除 b75「仅显示前 200 条」提示（扩窗后不再成立），只认文本前缀，避免误伤
    Array.prototype.slice.call(sec.querySelectorAll('.zfmod-note')).forEach(function (n) {
      var t = (n.textContent || '').trim();
      if (t.indexOf('仅显示前') === 0) n.remove();
    });
  }
  /* 操作条四态 */
  function fillBar(bar, filt, totalOverride) {
    if (!bar) return;
    var isFiltered = !!(filt && (filt.type || filt.node || filt.from || filt.to));
    if (!baseReady() && !baseLoaded()) { // 未就绪且未拉完：等待文案；空库（拉完 0 行）走 atEnd 分支显「已到最早记录 · 库内共 0 条」
      bar.innerHTML = '<span class="dim" style="opacity:.7;">流水加载中…</span>';
    } else if (st.fetching) {
      bar.innerHTML = '<button type="button" class="mini-btn" disabled>加载中…</button>';
    } else if (st.err) {
      bar.innerHTML = '<span style="opacity:.7;">加载失败</span>' +
        '<button type="button" class="mini-btn" data-b205-retry="1" style="margin-left:6px;">重试</button>';
    } else if (atEnd()) {
      /* totalOverride：全部事件视图传去重后宇宙条数（与计数标签同口径）；状态视图不传保持 fullList 原口径 */
      var total = (typeof totalOverride === 'number') ? totalOverride : fullList().length;
      bar.innerHTML = '<span class="dim" style="opacity:.7;">已到最早记录 · 库内共 ' + esc(total) + ' 条' +
        (isFiltered ? '（当前有筛选）' : '') + '</span>';
    } else {
      bar.innerHTML = '<button type="button" class="mini-btn" data-b205-more="1">加载更早 ' + PAGE + ' 条</button>';
    }
    if (!bar.__zfb205Wired) {
      bar.__zfb205Wired = 1;
      bar.addEventListener('click', function (e) {
        var t = e.target && e.target.closest ? e.target.closest('[data-b205-more],[data-b205-retry]') : null;
        if (t) loadOlder();
      });
    }
  }

  /* ---------- 状态视图（it18 显示帽之外续接） ---------- */
  function filteredFlow(ev) {
    // 逐字复刻 it18 paintFlow 的筛选（row 对象：r.kind / r.nodeId / r.ev.created_at，起>止静默互换）
    var rows = [];
    try { rows = typeof ev.flowRows === 'function' ? ev.flowRows((D() || {}).events || []) : []; } catch (e) { rows = []; }
    var filt = ev._filt || {};
    var fFrom = filt.from, fTo = filt.to;
    if (fFrom && fTo && fFrom > fTo) { var tmp = fFrom; fFrom = fTo; fTo = tmp; }
    return rows.filter(function (r) {
      if (filt.type === 'status' && r.kind !== 'status') return false;
      if (filt.type === 'mastery' && r.kind !== 'mastery') return false;
      if (filt.node && String(r.nodeId) !== String(filt.node)) return false;
      var t = Date.parse(r.ev && r.ev.created_at || '') || 0;
      if (fFrom && t < Date.parse(fFrom + 'T00:00:00')) return false;
      if (fTo && t > Date.parse(fTo + 'T23:59:59')) return false;
      return true;
    });
  }
  function afterFlowPaint() {
    var sec = hostSec(); if (!sec) return;
    if (viewIsAll(sec)) return;
    var ev = window.ZF_EV; if (!ev || typeof ev.paintFlow !== 'function') return;
    syncD();
    var filtered = filteredFlow(ev);
    if (st.initCount == null && baseList().length > 0) st.initCount = baseList().length; // 只在基窗首次非空后落定（竞态修复：首帧 0 不落定）
    var filt = ev._filt || {};
    var shown = nativeShownFlow(sec);
    var sig = ['f', baseLoaded() ? 1 : 0, fullList().length, filtered.length, shown, st.reachedEnd ? 1 : 0, st.fetching ? 1 : 0, st.err,
      filt.type || '', filt.node || '', filt.from || '', filt.to || ''].join('|');
    var bar = ensureBox(sec, 'zfB205FlowBar');
    // 若 it18 重建了行，bar 可能已不在末尾 → 强制重排（幂等）
    if (sig === st.sigFlow && bar.parentNode === sec && sec.lastElementChild === bar) return;
    st.sigFlow = sig;
    var beyond = filtered.slice(shown); // 原生已渲染之外
    var more = ensureBox(sec, 'zfB205FlowMore');
    renderFlowRows(more, beyond);
    /* 筛选命中全在旧段时，it18 的「当前筛选无匹配」是假空态（续接里有命中）→ 摘除 */
    if (beyond.length && shown === 0) {
      var emp = sec.querySelector('#zfFlowEmpty');
      if (emp && (emp.textContent || '').indexOf('当前筛选无匹配') >= 0) emp.remove();
    }
    sec.appendChild(more);
    fillBar(bar, filt);
    sec.appendChild(bar);
  }

  /* ---------- 全部事件视图（b75 显示帽之外续接） ---------- */
  function filteredAll() {
    // 续接筛选基于 universeAll()（基窗 ∪ older，BUG-194 去重后口径），逐字复刻 b75 paintAll 的过滤语义（起>止互换）
    var events = universeAll();
    var b = window.ZF_B75 || null;
    var f = (b && b.state && b.state.filt) || {};
    var ev = window.ZF_EV || null;
    var fFrom = f.from, fTo = f.to;
    if (fFrom && fTo && fFrom > fTo) { var tmp = fFrom; fFrom = fTo; fTo = tmp; }
    return events.filter(function (r) {
      if (f.type && ev && typeof ev.classify === 'function' && ev.classify(r) !== f.type) return false;
      if (f.node) {
        var nid = ev && typeof ev.evNodeId === 'function' ? ev.evNodeId(r) : (r && r.object_id);
        if (String(nid || '') !== String(f.node)) return false;
      }
      var t = Date.parse(r && r.created_at || '') || 0;
      if (fFrom && t < Date.parse(fFrom + 'T00:00:00')) return false;
      if (fTo && t > Date.parse(fTo + 'T23:59:59')) return false;
      return true;
    });
  }
  function afterAllPaint() {
    var sec = hostSec(); if (!sec) return;
    if (!viewIsAll(sec)) return;
    var b = window.ZF_B75; if (!b || typeof b.paintAll !== 'function') return;
    syncD();
    var filtered = filteredAll();
    if (st.initCount == null && baseList().length > 0) st.initCount = baseList().length; // 只在基窗首次非空后落定（竞态修复：首帧 0 不落定）
    var bFilt = (b.state && b.state.filt) || {};
    var shown = nativeShownAll(sec);
    var sig = ['a', baseLoaded() ? 1 : 0, fullList().length, filtered.length, shown, st.reachedEnd ? 1 : 0, st.fetching ? 1 : 0, st.err,
      bFilt.type || '', bFilt.node || '', bFilt.from || '', bFilt.to || ''].join('|');
    var bar = ensureBox(sec, 'zfB205AllBar');
    if (sig === st.sigAll && bar.parentNode === sec && sec.lastElementChild === bar) return;
    st.sigAll = sig;
    removeNote(sec); // 「仅显示前 200 条」提示不再成立（扩窗后可继续加载）
    var more = ensureBox(sec, 'zfB205AllMore');
    renderAllRows(more, filtered.slice(shown)); // 原生已渲染之外
    sec.appendChild(more);
    var uniTotal = universeAll().length; // BUG-194：计数与操作条同走去重后口径（与 b75 原生区一致）
    fillBar(bar, bFilt, uniTotal);
    sec.appendChild(bar);
    // 计数口径重定（KM 二轮附带项1）：到底显库内全量真值；翻页途中同步「已加载 N 条」（sig 含 fullList 长度，每次翻页自动刷新）
    if (st.reachedEnd || st.fetches > 0 || st.older.length) {
      var c = sec.querySelector('#zfb75Count');
      if (c) {
        var total = uniTotal;
        if (st.reachedEnd) {
          c.textContent = (filtered.length === total)
            ? ('共 ' + total + ' 条（库内全量）')
            : ('筛出 ' + filtered.length + ' / 共 ' + total + ' 条');
        } else {
          c.textContent = (filtered.length === total)
            ? ('已加载 ' + total + ' 条')
            : ('筛出 ' + filtered.length + ' / 已加载 ' + total + ' 条');
        }
      }
    }
  }

  function repaint() {
    try { afterFlowPaint(); } catch (e) {}
    try { afterAllPaint(); } catch (e) {}
  }

  /* ---------- 视图显隐 CSS（跟随 b75 的 section.zfb75-all 切换机制） ---------- */
  function ensureStyle() {
    if (document.getElementById('zfb205-style')) return;
    var s = document.createElement('style');
    s.id = 'zfb205-style';
    s.textContent =
      'section.zfb75-all #zfB205FlowMore,section.zfb75-all #zfB205FlowBar{display:none!important}' +
      '#zfB205AllMore,#zfB205AllBar{display:none}' +
      'section.zfb75-all #zfB205AllMore,section.zfb75-all #zfB205AllBar{display:block!important}' +
      '#zfB205FlowBar,#zfB205AllBar{padding:8px 0 2px;text-align:center;border-top:1px dashed var(--line,#e5e7eb)}';
    (document.head || document.documentElement).appendChild(s);
  }

  /* ---------- 接管三层 ---------- */
  var obs = null;
  function watchHost() {
    if (obs || typeof MutationObserver === 'undefined') return;
    var sec = hostSec();
    if (!sec) return;
    obs = new MutationObserver(debounce(function () { repaint(); }, OBS_MS));
    /* 连 class 属性一起盯：b75 视图切换只改宿主 section 的 zfb75-all 类（mod-b75.js:285），纯 childList 观察抓不到——
       未就绪期（b75 events=null 不画行）无任何子树变更，allBar 迟迟不注入（T10a 偶发无等待文案的根因）。
       本模块自身不改 section 类、重绘有 sig 幂等早退，无循环风险。 */
    try { obs.observe(sec, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] }); } catch (e) {}
  }
  function wrapFacades() {
    try {
      var ev = window.ZF_EV;
      if (ev && typeof ev.paintFlow === 'function' && !ev.paintFlow.__zfb205) {
        var origF = ev.paintFlow;
        var wf = function () { var r = origF.apply(this, arguments); try { afterFlowPaint(); } catch (e) {} return r; };
        wf.__zfb205 = 1;
        ev.paintFlow = wf;
      }
    } catch (e) {}
    try {
      var b = window.ZF_B75;
      if (b && typeof b.paintAll === 'function' && !b.paintAll.__zfb205) {
        var origA = b.paintAll;
        var wa = function () { var r = origA.apply(this, arguments); try { afterAllPaint(); } catch (e) {} return r; };
        wa.__zfb205 = 1;
        b.paintAll = wa;
      }
    } catch (e) {}
  }

  function probe() {
    var sec = hostSec();
    return {
      version: VERSION,
      hasHost: !!sec,
      ready: baseReady(),
      view: viewIsAll(sec) ? 'all' : 'status',
      baseCount: baseList().length,
      olderCount: st.older.length,
      fullCount: fullList().length,
      uniCount: universeAll().length,
      reachedEnd: st.reachedEnd,
      atEnd: atEnd(),
      fetching: st.fetching,
      err: st.err,
      fetches: st.fetches,
      flowBar: !!document.getElementById('zfB205FlowBar'),
      allBar: !!document.getElementById('zfB205AllBar'),
      flowMoreRows: document.querySelectorAll('#zfB205FlowMore .zfb205-row').length,
      allMoreRows: document.querySelectorAll('#zfB205AllMore .zfb205-row').length
    };
  }

  ZM.define('b205', {
    init: function () {
      window.ZF_B205 = { version: VERSION, ready: true, probe: probe, loadOlder: loadOlder, fullList: fullList };
      ensureStyle();
      wrapFacades();
      if (typeof ZM.on === 'function') {
        ZM.on('render', function () { // 注册序最后：it18 闭包 paintFlow / b75 直调跑完后执行
          try { wrapFacades(); } catch (e) {}
          repaint();
        });
      }
      watchHost();
      repaint();
    }
  });
})();
