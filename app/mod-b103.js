/* 知返 · 批次一〇三（M5-F11 快照清理真实现 + BUG-177 快照手动/自动混列与里程碑区分）
   证据（QA批次92 线上实测，任务 7718406627853896993 评论）：
     - 状态与快照页 50 张快照卡片唯一按钮是「查看当时节点（只读）」，无任何删除按钮；
     - 「设置保留规则」是 data-toast 静态桩（点击零写入）；
     - ZF_API 无任何删除/清理/保留类方法；快照只增不减（产库 200+ 份）。
   需求表 M5-F11 验收原文：「删除需确认」「设定生效后旧快照按规则移除」「里程碑快照不参与清理」。
   本模块做三件事（写路径全部走 SQL #35 的 fn_* RPC，零表直写）：
     ① 快照卡片删除按钮：二次确认弹窗（快照名逐字呈现 + 里程碑警示）→ fn_version_delete(p_version, p_confirm='DELETE')；
     ② 「设置保留规则」桩接管：真实弹窗（当前规则/计数展示 + 保留最近 N 份 + 保存并立即清理/仅立即清理）
        → fn_version_retention_set（写规则+同事务原子清理）/ fn_versions_purge（一次性清理）；
     ③ BUG-177：快照列表加「全部/手动/自动/里程碑」筛选 chips + 里程碑徽标
        （模块隔离筛选由批次七十四 mod-b74 既有，本批不重复造）。
   降级：fn_version_retention_get 探测 PGRST202/404（SQL #35 未执行）→ 删除按钮与保留规则入口置灰
     并明示「待执行 SQL #35」，点击重新探测，SQL 执行后免刷新自动激活；401（未登录/锁屏）保持未知态，
     下一次 render 再探。
   纪律：index.html 零改动；app.js 只加一行注册（'b103'）；不动 mod-b74 源码（装饰式注入，
     对 b74 的 zf22-card 与宿主 renderSnapshots 模板卡两种形态都生效）。

   批次二一七增量（BUG-217/218/219/220，仍零 SQL、零 index.html 改动）：
     ① BUG-217：类型 chips 补「其他」chip 承载 pre-delete/pre-undo 类，计数对账闭合；
     ② BUG-218：createVersion 包装——模块页/节点页内手动存快照创建成功后自动 fn_version_scope 打标当前模块；
     ③ BUG-219：窗口口径提示「本窗口为最近 N 条 · 库内共 M 条」（total 经 fn_version_list p_limit=1 另取）；
        定性=fn_version_list p_limit=50 窗口效应（新增挤出最旧窗口行），产库无删除路径（删除 RPC 全 PGRST202），非裁剪；
     ④ BUG-220：写侧「自动快照（导入后）」改投 p_kind='auto'（api.js 原硬编码 manual）；
        存量误标行 kindOf 归一为 auto 显示；类型 chips 空结果补空态文案（对齐模块筛选空态）。 */
(function () {
  var ZM = window.ZF_MOD; if (!ZM) return;
  var U = ZM.u || {};
  if (window.ZF_B103) return;
  var VER = 'b103';
  var state = {
    ready: null,        /* null 未探测/未知（401 等） / true 就绪 / false 缺 SQL #35 */
    probing: false,
    rule: null,         /* fn_version_retention_get 结果 {keep,total,active,tombstoned,milestones} */
    kindFilter: '',     /* '' 全部 / 'manual' 手动 / 'auto' 自动 / 'mile' 里程碑 / 'other' 其他（BUG-217） */
    busy: false,
    winLoaded: 0        /* BUG-219：当前已加载窗口条数（渲染卡片计数） */
  };

  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return U.esc ? U.esc(s) : String(s == null ? '' : s); }
  function A() { return ZM.api; }
  function toast(m) { ZM.api.toast(m); }

  /* RPC 不存在判定：PostgREST 返回 404 + body.code=PGRST202（sb.js 只把 code 放在 body 里） */
  function isMissingFn(e) {
    if (!e) return false;
    if (e.code === 'PGRST202' || e.status === 404) return true;
    var b = e.body || {};
    return !!(b.code === 'PGRST202' || b.error === 'PGRST202');
  }
  function isAuthErr(e) { return !!(e && (e.code === 'unauthenticated' || e.status === 401)); }
  function errText(e) {
    var b = (e && e.body) || {};
    var m = e && (e.userMessage || e.message || b.message || b.hint || b.details);
    m = String(m || '').trim();
    return m.length > 140 ? m.slice(0, 140) + '…' : (m || '未知原因');
  }

  /* ==================== BUG-218/220 写侧：createVersion 包装（模块加载即装，不等进入快照页） ==================== */
  /* BUG-220 写侧：api.js createVersion 对任意 label 硬编码 p_kind='manual'，而导入链路
     （app.js 导入成功回调、mod-b84）以 label「自动快照（导入后）」调用 → 存量名实不符。
     包装层对该 label 改投 p_kind='auto'（与 server 导入 RPC 的口径一致），新建即正确。
     BUG-218：模块页内「存快照」（zoSaveSnapshot→createVersion('进度快照')）落库后默认「未归属模块」，
     包装层在创建成功后按当前所在模块自动 fn_version_scope 打标（仍允许事后改归属；打标失败静默不阻断创建）。 */
  function moduleCtxId() {
    try {
      var cur = ZM.api && ZM.api.current;   /* ZM.api.current 是对象不是函数（app.js 装配 current: current） */
      var mid = cur && cur.moduleId;
      if (!mid) return null;
      /* current.moduleId 离开模块页后可能滞留（仅 renderModuleEmptyState/signOut 置空），必须双确认页面在场 */
      var pm = q('#page-module'), pk = q('#page-knowledge');
      var onModPage = (pm && pm.classList.contains('active')) || (pk && pk.classList.contains('active'));
      return onModPage ? mid : null;
    } catch (e) { return null; }
  }
  function wrapCreateVersion() {
    var api = ZM.api && ZM.api.API;
    if (!api || typeof api.createVersion !== 'function' || api.createVersion.__zfb103) return;
    /* BUG-246（批次244）：自动归属打标已内建在 app/api.js 的 createVersion（scopeCtxId + fn_version_scope），
       那里随 index.html 静态装载、先于模块链执行 ⇒ 装载窗口为 0（本模块是注册表第 38 位，装载晚数十秒，
       期间「直达模块页→存快照」会静默丢归属，即批次243 实测的回退）。见 `__zfScope` 即标记就绪、不再二次
       包装（否则同一条快照会被 fn_version_scope 打两次）。仅当页面拿到的是老 api.js 缓存（无 __zfScope）时，
       下面这套包装作为兜底仍生效——此时打标口径须与 api.js scopeCtxId() 保持一致（双重闸：moduleId + 页面在场）。 */
    if (api.createVersion.__zfScope) { api.createVersion.__zfb103 = 1; window.ZF_B103_SCOPE = 'builtin-api'; return; }
    var orig = api.createVersion;
    var wrapped = function (label, milestone) {
      if (label === '自动快照（导入后）' && typeof api.call === 'function') {
        return api.call('fn_create_version', { p_kind: 'auto', p_label: label, p_milestone: !!milestone });
      }
      var p = orig(label, milestone);
      if (!milestone && typeof api.versionScope === 'function') {
        var mid = moduleCtxId();
        if (mid) {
          p = Promise.resolve(p).then(function (r) {
            var vid = r && (r.id || r);   /* fn_create_version 返回 jsonb {id,bytes,createdAt} */
            if (!vid) return r;
            return Promise.resolve(api.versionScope(vid, mid)).then(function () { return r; }, function () { return r; });
          });
        }
      }
      return p;
    };
    wrapped.__zfb103 = 1;
    api.createVersion = wrapped;
    window.ZF_B103_SCOPE = 'fallback-wrap';   /* 复测探针：本次打标走的是 b103 兜底包装（老 api.js 缓存） */
  }
  wrapCreateVersion();            /* api.js 先于模块加载，常规路径此处即成 */
  ZM.on('render', wrapCreateVersion);  /* 装配时序异常的兜底（幂等） */

  /* ==================== 探测（SQL #35 就绪态） ==================== */
  function probe(force) {
    if (state.probing) return Promise.resolve(state.ready);
    if (state.ready === true && !force) return Promise.resolve(true);
    state.probing = true;
    return A().API.call('fn_version_retention_get', {}).then(function (r) {
      state.probing = false;
      state.ready = true;
      state.rule = r || null;
      paint();
      return true;
    }).catch(function (e) {
      state.probing = false;
      if (isMissingFn(e)) {
        if (state.ready !== false) { state.ready = false; paint(); }
        return false;
      }
      /* 401 未登录/锁屏与其它错误：保持未知态，下一轮 render 再探 */
      if (!isAuthErr(e)) console.warn('[b103] probe error', e);
      paint();
      return state.ready;
    });
  }

  function refreshRule() {
    return A().API.call('fn_version_retention_get', {}).then(function (r) { state.rule = r || null; paintRule(); return r; })
      .catch(function () { return null; });
  }

  /* ==================== 版本数据索引（D.versions ∪ b74 缓存行） ==================== */
  function versionMap() {
    var map = {};
    (A().D.versions || []).forEach(function (v) { if (v && v.id) map[v.id] = v; });
    var b74 = window.ZF_BT74;
    var rows = b74 && b74.state && b74.state.snapRows;
    (rows || []).forEach(function (v) { if (v && v.id && !map[v.id]) map[v.id] = v; });
    return map;
  }
  function kindOf(v) {
    if (!v) return '?';
    if (v.is_milestone) return 'mile';
    var k = String(v.kind || 'manual');
    /* BUG-220 存量归一：kind=manual 但标题为「自动快照（导入后）」的历史误标行按自动归口显示 */
    if (k === 'manual' && String(v.label || '') === '自动快照（导入后）') return 'auto';
    if (k === 'manual') return 'manual';
    if (k === 'auto') return 'auto';
    return 'other';
  }
  function kindLabel(ck) {
    return ck === '' ? '全部' : ck === 'manual' ? '手动' : ck === 'auto' ? '自动' : ck === 'mile' ? '里程碑' : '其他';
  }

  /* ==================== ① 卡片装饰：删除按钮 + 里程碑徽标（两种卡片形态通吃） ==================== */
  function decorate() {
    var host = q('#snapshotList');
    if (!host) return;
    var map = versionMap();
    qa('.snapshot-card', host).forEach(function (card) {
      if (card.hasAttribute('data-zf-tpl')) return;                    /* 未渲染模板卡跳过 */
      if (card.hasAttribute('data-zf-b103')) return;                   /* 已装饰幂等 */
      card.setAttribute('data-zf-b103', '1');
      var open = q('[data-zf-snap-open]', card);
      var vid = open ? open.getAttribute('data-zf-snap-open') : '';
      var v = vid ? map[vid] : null;
      var k = kindOf(v);
      /* BUG-239（批次235）：行数据缺失/未知类型的卡片归入「其他」，保证「全部 = 手动+自动+里程碑+其他」恒成立
         （此前保留 '?' 周转，全部计数含 '?' 但四个分项相加少 1，chips 对账不闭合） */
      if (k === '?') k = 'other';
      card.setAttribute('data-zf-kind', k);
      /* BUG-220 存量归一显示：kind=manual 但实为导入自动快照的行，卡片 kind 文本随归一口径改为 auto */
      if (v && k === 'auto' && String(v.kind || '') !== 'auto') {
        var headP = q('.snapshot-head p', card);
        if (headP) headP.textContent = headP.textContent.replace(/·\s*manual\s*$/, '· auto');
      }
      /* 里程碑徽标（BUG-177：里程碑在列表里一眼可辨） */
      if (v && v.is_milestone && !q('.zfB103Mile', card)) {
        var head = q('.snapshot-head', card);
        if (head) {
          var ms = document.createElement('span');
          ms.className = 'zfB103Mile';
          ms.textContent = '里程碑';
          head.appendChild(ms);
        }
      }
      /* 删除按钮（未就绪置灰，点击先重探测） */
      if (vid && !q('.zfB103Del', card)) {
        var foot = q('.snapshot-foot', card) || card;
        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'btn btn-sm zfB103Del';
        del.setAttribute('data-b103-act', 'snap-del');
        del.setAttribute('data-vid', vid);
        del.textContent = '删除';
        if (state.ready !== true) {
          del.classList.add('off');
          del.setAttribute('aria-disabled', 'true');
          del.title = '快照清理未就绪：待执行 SQL #35（点我先重新探测）';
        }
        foot.appendChild(del);
      }
    });
    applyKindFilter();
  }

  /* ==================== ③ BUG-177 类型筛选 chips ==================== */
  function ensureBar() {
    var panel = q('[data-tab-panel-id="snapshots"]');
    if (!panel) return null;
    var bar = q('#zfB103Bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'zfB103Bar';
      bar.className = 'zfB103-bar';
      bar.innerHTML = '<span class="zfB103-bar-label">按类型</span>'
        + '<button type="button" class="zfB103-chip" data-b103-act="kind" data-kind="">全部</button>'
        + '<button type="button" class="zfB103-chip" data-b103-act="kind" data-kind="manual">手动</button>'
        + '<button type="button" class="zfB103-chip" data-b103-act="kind" data-kind="auto">自动</button>'
        + '<button type="button" class="zfB103-chip" data-b103-act="kind" data-kind="mile">里程碑</button>'
        + '<button type="button" class="zfB103-chip" data-b103-act="kind" data-kind="other">其他</button>'
        + '<span class="zfB103-bar-hint" id="zfB103Hint"></span>'
        + '<span class="zfB103-bar-hint" id="zfB103Win" title="列表只加载库内最近 50 条窗口；新增快照会把最旧的挤出本窗口显示，库内数据不丢（BUG-219 口径说明）"></span>';
      var b74bar = q('#zf22SnapFilter', panel);
      if (b74bar && b74bar.nextSibling) panel.insertBefore(bar, b74bar.nextSibling);
      else if (b74bar) panel.appendChild(bar);
      else panel.insertBefore(bar, panel.firstChild);
    }
    return bar;
  }

  function applyKindFilter() {
    var host = q('#snapshotList');
    if (!host) return;
    var f = state.kindFilter;
    var shown = 0, total = 0, cnt = { manual: 0, auto: 0, mile: 0, other: 0 };
    qa('.snapshot-card', host).forEach(function (card) {
      if (card.hasAttribute('data-zf-tpl')) return;
      total += 1;
      /* BUG-239：四类之外（'?' 或未知取值）统一归「其他」，chips 分项相加必须等于「全部」 */
      var k = card.getAttribute('data-zf-kind') || 'other';
      if (k !== 'manual' && k !== 'auto' && k !== 'mile' && k !== 'other') k = 'other';
      cnt[k] += 1;
      var show = !f || k === f;
      card.style.display = show ? '' : 'none';
      if (show) shown += 1;
    });
    var cntSum = cnt.manual + cnt.auto + cnt.mile + cnt.other;
    qa('#zfB103Bar .zfB103-chip').forEach(function (chip) {
      var ck = chip.getAttribute('data-kind');
      chip.classList.toggle('on', ck === f);
      var n = ck === '' ? cntSum : (cnt[ck] || 0);
      chip.textContent = kindLabel(ck) + ' ' + n;
    });
    var hint = q('#zfB103Hint');
    if (hint) {
      hint.textContent = f
        ? ('当前只看「' + kindLabel(f) + '」快照（' + shown + '/' + total + ' 张）')
        : '';
    }
    /* BUG-220b：类型 chips 空结果补空态文案（模块筛选已有空态，类型筛选对齐补齐） */
    var emptyNote = q('#zfB103KindEmpty', host);
    if (f && total > 0 && shown === 0) {
      if (!emptyNote) {
        emptyNote = document.createElement('div');
        emptyNote.id = 'zfB103KindEmpty';
        emptyNote.className = 'position-note';
        host.appendChild(emptyNote);
      }
      emptyNote.innerHTML = '<span><strong>当前类型暂无快照</strong> 本窗口内「' + kindLabel(f) + '」类快照为 0 张，切回「全部」或其它类型查看。</span>';
    } else if (emptyNote && emptyNote.parentNode) {
      emptyNote.parentNode.removeChild(emptyNote);
    }
    /* BUG-219：窗口口径提示（库内全量前端不可得，见 renderWinHint 注） */
    state.winLoaded = total;
    renderWinHint();
  }

  /* BUG-219/BUG-239：「全部 50 不增、自动 38→37」是 fn_version_list 窗口效应——新增把最旧一条
     挤出已加载窗口，库内并未裁剪。fn_version_list 无 total 字段（count=当页条数），但 SQL #35 的
     fn_version_retention_get 已回 {active,total,tombstoned}，故窗口判定改用「库内活跃数 > 已加载数」：
     旧函数 off-by-one（回 p_limit-1 条）或满窗新增瞬间都不会让口径提示消失（BUG-239 复验点）。
     模块筛选下（b74 state.snapFilter 非空）列表按 scope_module 过滤，active 是全库口径，不参与判定。 */
  var WIN_CAP = 50; /* 与 api.js versions() 的默认 p_limit=50 一致 */
  function renderWinHint() {
    var el = q('#zfB103Win');
    if (!el) return;
    var loaded = state.winLoaded || 0;
    if (!loaded) { el.textContent = ''; return; }
    var b74 = window.ZF_BT74 && window.ZF_BT74.state;
    var modFiltered = !!(b74 && b74.snapFilter);
    var act = (state.ready === true && state.rule && Number(state.rule.active)) || 0;
    var windowed = loaded >= WIN_CAP || (!modFiltered && act > loaded);
    if (windowed) {
      el.textContent = '本窗口仅显示库内最近 ' + WIN_CAP + ' 条'
        + (act ? (' · 库内活跃 ' + act + ' 条') : '')
        + ' · 新增会把最旧的挤出窗口显示，库内数据不丢';
    } else {
      el.textContent = '共 ' + loaded + ' 条';
    }
  }

  /* ==================== ② 保留规则桩接管 ==================== */
  function findStubBtn() {
    var btns = qa('[data-tab-panel-id="snapshots"] button, #page-snapshots button');
    for (var i = 0; i < btns.length; i++) {
      var t = String(btns[i].textContent || '').trim();
      if (t === '设置保留规则' || t === '设置保留规则（未就绪）') return btns[i];
    }
    return null;
  }

  function takeoverRetention() {
    var btn = findStubBtn();
    if (!btn) return null;
    if (!btn.hasAttribute('data-b103-act')) {
      btn.removeAttribute('data-toast');       /* 摘掉静态桩提示（不改 index.html，运行时接管） */
      btn.setAttribute('data-b103-act', 'ret-open');
      btn.id = 'zfB103RetBtn';
      /* 规则状态行 */
      var sec = btn.closest('section');
      if (sec && !q('.zfB103Rule', sec)) {
        var p = document.createElement('p');
        p.className = 'zfB103Rule';
        sec.insertBefore(p, btn);
      }
    }
    paintRule();
    return btn;
  }

  function paintRule() {
    var btn = q('#zfB103RetBtn');
    var line = q('.zfB103Rule');
    if (line) {
      if (state.ready === true) {
        var r = state.rule || {};
        line.classList.remove('off');
        line.textContent = r.keep != null
          ? ('当前规则：保留最近 ' + r.keep + ' 份 · 现有 ' + (r.active != null ? r.active : '—') + ' 份（其中里程碑 ' + (r.milestones != null ? r.milestones : '—') + ' 份不参与清理）')
          : ('当前未设保留规则 · 现有 ' + (r.active != null ? r.active : '—') + ' 份（里程碑 ' + (r.milestones != null ? r.milestones : '—') + ' 份不参与清理）');
      } else if (state.ready === false) {
        line.classList.add('off');
        line.textContent = '快照清理未就绪：待执行 SQL #35（4.18 → 4.19）。执行后点下方按钮自动激活，无需刷新。';
      } else {
        line.classList.add('off');
        line.textContent = '快照清理状态探测中…（未登录时登录后自动就绪）';
      }
    }
    if (btn) {
      if (state.ready === false) {
        btn.classList.add('off');
        btn.setAttribute('aria-disabled', 'true');
        btn.textContent = '设置保留规则（未就绪）';
        btn.title = '待执行 SQL #35；点我先重新探测';
      } else {
        btn.classList.remove('off');
        btn.removeAttribute('aria-disabled');
        btn.textContent = '设置保留规则';
        btn.title = '';
      }
    }
    /* 删除按钮的就绪态联动 */
    qa('#snapshotList .zfB103Del').forEach(function (del) {
      if (state.ready === true) {
        del.classList.remove('off');
        del.removeAttribute('aria-disabled');
        del.title = '';
      } else {
        del.classList.add('off');
        del.setAttribute('aria-disabled', 'true');
        del.title = '快照清理未就绪：待执行 SQL #35（点我先重新探测）';
      }
    });
  }

  /* ==================== 弹窗：删除确认 / 保留规则 ==================== */
  function openDelete(vid) {
    var v = versionMap()[vid] || null;
    var label = (v && v.label) || '进度快照';
    var when = v && ZM.api.when ? ZM.api.when(v.created_at) : ((v && v.created_at) || '');
    U.openModal('zfB103DelModal', '删除快照',
      '<div class="zfB103-warn">确定删除快照「<b>' + esc(label) + '</b>」（' + esc(when) + '）吗？'
      + '<br>删除后该快照从列表移除、不再显示；此操作需要二次确认，确认后立即生效。'
      + (v && v.is_milestone
        ? '<br><b class="zfB103-mile-warn">注意：这是一份里程碑快照。</b>里程碑快照不参与自动清理，但可以手动删除。'
        : '')
      + '</div>'
      + '<div class="zfB103-acts">'
      + '<button type="button" class="zfmod-btn" data-b103-act="del-cancel">取消</button>'
      + '<button type="button" class="zfmod-btn primary zfB103-danger" data-b103-act="del-go" data-vid="' + esc(vid) + '">确认删除</button>'
      + '</div>');
  }

  function openRetention() {
    var r = state.rule || {};
    var cur = r.keep != null ? r.keep : 20;
    U.openModal('zfB103RetModal', '快照保留规则',
      '<div class="zfmod-note" style="margin-bottom:8px">'
      + '现有快照 ' + (r.active != null ? r.active : '—') + ' 份（含里程碑 ' + (r.milestones != null ? r.milestones : '—') + ' 份）。'
      + '里程碑快照不参与自动清理。'
      + '</div>'
      + '<label class="zfB103-field"><span>保留最近 N 份（非里程碑快照）</span>'
      + '<input id="zfB103Keep" type="number" min="0" step="1" value="' + esc(cur) + '"></label>'
      + '<div class="zfmod-note">保存后立即按规则清理：非里程碑快照只保留最新 N 份，超出的移入回收（列表不再显示）。</div>'
      + '<div class="zfB103-acts">'
      + '<button type="button" class="zfmod-btn" data-b103-act="ret-cancel">取消</button>'
      + '<button type="button" class="zfmod-btn" data-b103-act="ret-purge">仅立即清理（不保存规则）</button>'
      + '<button type="button" class="zfmod-btn primary" data-b103-act="ret-set">保存规则并立即清理</button>'
      + '</div>');
  }

  /* ==================== 写动作 ==================== */
  function afterWrite(msg) {
    var b74 = window.ZF_BT74;
    if (b74 && b74.state) b74.state.snapRows = null;   /* b74 模块筛选缓存作废 */
    toast(msg);
    refreshRule();
    if (A().refresh) A().refresh();
    else { decorate(); }
  }
  function writeFail(e, prefix) {
    if (isMissingFn(e)) {
      state.ready = false;
      paint();
      toast('快照清理未就绪：待执行 SQL #35');
      return;
    }
    toast(prefix + errText(e));
  }

  function doDelete(vid) {
    if (state.busy) return;
    state.busy = true;
    A().API.call('fn_version_delete', { p_version: vid, p_confirm: 'DELETE' }).then(function (r) {
      state.busy = false;
      U.close('zfB103DelModal');
      if (r && r.already) { toast('该快照此前已删除'); decorate(); return; }
      /* 就地摘卡（整刷前的即时反馈），整刷后服务端过滤保证不再出现 */
      qa('#snapshotList .snapshot-card').forEach(function (card) {
        var open = q('[data-zf-snap-open]', card);
        if (open && open.getAttribute('data-zf-snap-open') === vid) card.remove();
      });
      /* BUG-247（批次250）：摘卡即重算类型 chips 与窗口口径提示——原只在 decorate()（整刷/重绘后）
         才重算，删除成功到 A().refresh() 重绘完成之间有一个「卡片 49 / chips 全部 50 / 提示 50」
         三者差 1 的瞬时口径；applyKindFilter 按 DOM 卡片实数重计，与摘卡同拍收敛（幂等，纯展示层）。
         缓存规则 active 同拍 -1（乐观计数）：renderWinHint 以「库内活跃>已加载」判窗口口径，
         不递减则满窗删除后提示仍写旧 active；refreshRule() 紧随其后的真值会覆盖此临时值。 */
      if (state.rule && Number(state.rule.active) > 0) {
        state.rule.active = Math.max(0, Number(state.rule.active) - 1);
      }
      applyKindFilter();
      afterWrite('快照已删除');
    }).catch(function (e) {
      state.busy = false;
      writeFail(e, '删除失败：');
    });
  }

  function doRetention(save) {
    if (state.busy) return;
    var inp = q('#zfB103Keep');
    var n = inp ? Number(inp.value) : NaN;
    if (!isFinite(n) || Math.floor(n) !== n || n < 0) { toast('保留份数须为不小于 0 的整数'); return; }
    state.busy = true;
    var fn = save ? 'fn_version_retention_set' : 'fn_versions_purge';
    A().API.call(fn, { p_keep: n }).then(function (r) {
      state.busy = false;
      U.close('zfB103RetModal');
      var purged = r && r.purged != null ? r.purged : 0;
      var mile = r && r.milestones != null ? r.milestones : '—';
      afterWrite((save ? ('规则已保存：保留最近 ' + n + ' 份；') : '') + '本次清理 ' + purged + ' 份旧快照（里程碑 ' + mile + ' 份未动）');
    }).catch(function (e) {
      state.busy = false;
      writeFail(e, '清理失败：');
    });
  }

  /* ==================== 渲染编排 ==================== */
  var decoTimer = null;
  function decorateSoon() {
    if (decoTimer) return;
    decoTimer = setTimeout(function () { decoTimer = null; decorate(); }, 60);
  }
  function paint() {
    ensureBar();
    takeoverRetention();
    decorate();
  }

  ZM.define('b103', {
    init: function () {
      U.style('zfB103Css',
        '.zfB103-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 12px;padding:8px 10px;border:1px solid var(--line,#e5e7eb);border-radius:10px;background:var(--surface-2,#f8faf8)}'
        + '.zfB103-bar-label{font-size:12px;color:var(--text-3,#6b7280);flex:none}'
        + '.zfB103-chip{border:1px solid var(--line,#e5e7eb);background:var(--surface,#fff);border-radius:999px;padding:3px 12px;font-size:12px;cursor:pointer;color:var(--text,#111827)}'
        + '.zfB103-chip.on{background:var(--green,#15803d);border-color:var(--green,#15803d);color:#fff}'
        + '.zfB103-bar-hint{font-size:11px;color:var(--text-3,#6b7280)}'
        + '.zfB103Mile{display:inline-block;font-size:10px;color:#b45309;border:1px solid #d97706;border-radius:999px;padding:1px 8px;background:#fff8ec;margin-left:6px;flex:none;align-self:center}'
        + '.zfB103Del{color:#b91c1c;border-color:#fecaca}'
        + '.zfB103Del.off,.zfB103Del:disabled{opacity:.45;cursor:not-allowed}'
        + '#zfB103RetBtn.off,#zfB103RetBtn:disabled{opacity:.55;cursor:not-allowed}'
        + '.zfB103Rule{font-size:12px;color:var(--text-3,#6b7280);line-height:1.6;margin:6px 0 0}'
        + '.zfB103Rule.off{color:#b45309}'
        + '.zfB103-warn{border:1px solid #f0c987;background:#fff8ec;border-radius:10px;padding:8px 10px;font-size:12px;line-height:1.7;color:#7a4b00}'
        + '.zfB103-mile-warn{color:#b45309}'
        + '.zfB103-danger{background:#b91c1c!important;border-color:#b91c1c!important;color:#fff!important}'
        + '.zfB103-acts{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;justify-content:flex-end}'
        + '.zfB103-field{display:flex;flex-direction:column;gap:4px;margin:4px 0 8px}'
        + '.zfB103-field span{font-size:12px;color:var(--text-3,#6b7280)}'
        + '.zfB103-field input{border:1px solid var(--line,#e5e7eb);border-radius:8px;background:var(--surface,#fff);color:var(--text,#111827);font-size:13px;padding:6px 9px;width:140px}'
        + '@media(max-width:460px){.zfB103-bar{gap:6px}.zfB103-bar-hint{flex:1 1 100%;min-width:0}.zfB103-field input{width:100%}}');
      ZM.on('render', function () { paint(); setTimeout(decorate, 250); });
      document.addEventListener('zf:node-open', function () { decorateSoon(); });
      /* #snapshotList 被宿主 renderSnapshots / b74 renderSnapshotList 重写时自动补装饰 */
      var host = q('#snapshotList');
      if (host) {
        new MutationObserver(function () { decorateSoon(); }).observe(host, { childList: true });
      }
      probe(false);
      paint();
      U.onAct('b103', function (act, el) {
        if (act === 'kind') {
          state.kindFilter = el.getAttribute('data-kind') || '';
          applyKindFilter();
          return;
        }
        if (act === 'snap-del') {
          if (state.ready !== true) { probe(true); toast('正在重新探测快照清理是否就绪…'); return; }
          openDelete(el.getAttribute('data-vid'));
          return;
        }
        if (act === 'del-cancel') { U.close('zfB103DelModal'); return; }
        if (act === 'del-go') { doDelete(el.getAttribute('data-vid')); return; }
        if (act === 'ret-open') {
          if (state.ready === true) { openRetention(); return; }
          toast(state.ready === false ? '快照清理未就绪：待执行 SQL #35，正在重新探测…' : '正在探测快照清理状态…');
          probe(true).then(function (ok2) { if (ok2 === true) openRetention(); });
          return;
        }
        if (act === 'ret-cancel') { U.close('zfB103RetModal'); return; }
        if (act === 'ret-set') { doRetention(true); return; }
        if (act === 'ret-purge') { doRetention(false); return; }
      });
    }
  });

  /* 冒烟探针（只读） */
  window.ZF_B103 = {
    version: VER,
    state: state,
    probe: probe,
    decorate: decorate,
    paint: paint,
    applyKindFilter: applyKindFilter,
    kindOf: kindOf,
    versionMap: versionMap,
    openDelete: openDelete,
    openRetention: openRetention
  };
})();
