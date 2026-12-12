/* 知返 · 批次六十一（BUG-161 / DEV-08 节点页右侧信息栏，零 SQL、零 index.html 改动）
   桌面 ≥1381px：第三列 aside.outline-panel 内、大纲之下追加纵向栈（同一 .panel 内 1px --line 分隔），
           顺序 大纲(原样) → 关联 → 属性 → 标签 → 附件；整列 sticky top:90px 既有，
           本模块只补 max-height:calc(100vh - 110px) 独立滚动。
   ≤1380（含 390）：右列不渲染（既有 display:none 维持），四个分区收进「节点信息」折叠组，
           运行时插在 .node-top 之后、position-note 之前；组标题 32px / 分区头 44px，默认全收起。
   默认展开：桌面 关联收起 / 属性·标签·附件展开；移动端全收起；手动切换只记 sessionStorage。
   关联：只给计数（上游依赖 / 下游延伸 / 被引用）+「查看全部关联 →」，不列条目（防重演 ARCH-13）。
   属性：只读 7 行（模块 / 编号 / 整理状态 / 掌握状态 / 来源页码 / 更新于 / 节点 ID+复制），缺值「—」。
   标签：chips 最多 3 个 +「+N」，头右侧「管理」复用 [data-open="tagModal"] 既有链路。
   附件：BUG-157 未做，「即将上线」空态，不摆假控件。
   未登录：body.zf-locked 时整页（含本栏）被既有规则隐藏，本模块不再重复造「登录后查看」。 */
(function () {
  var ZM = window.ZF_MOD; if (!ZM) return;
  var U = ZM.u || {};

  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return U.esc ? U.esc(s) : String(s == null ? '' : s); }
  function curNode() { return ZM.api.nodeById(ZM.api.current.nodeId) || null; }
  function toast(m) { ZM.api.toast(m); }
  function when(t) { return ZM.api.when ? ZM.api.when(t) : String(t || ''); }
  function locked() { return document.body && document.body.classList.contains('zf-locked'); }

  var SECTIONS = [
    { key: 'rel', title: '关联', dfltDesktop: false, dfltMobile: false },
    { key: 'prop', title: '属性', dfltDesktop: true, dfltMobile: false },
    { key: 'tag', title: '标签', dfltDesktop: true, dfltMobile: false },
    { key: 'attach', title: '附件', dfltDesktop: true, dfltMobile: false }
  ];

  /* ---------- 展开态：sessionStorage 优先，缺省按容器默认 ---------- */
  function foldGet(key, ctx) {
    var def = SECTIONS.filter(function (s) { return s.key === key; })[0];
    var dft = ctx === 'm' ? def.dfltMobile : def.dfltDesktop;
    try {
      var v = sessionStorage.getItem('zfmod.it16.fold.' + key);
      if (v === '0') return false;
      if (v === '1') return true;
    } catch (e) {}
    return dft;
  }
  function foldSet(key, open) {
    try { sessionStorage.setItem('zfmod.it16.fold.' + key, open ? '1' : '0'); } catch (e) {}
  }

  /* ---------- 样式（只注入一次） ---------- */
  function ensureStyle() {
    U.style('zfIt16Style', [
      /* 桌面：整列独立滚动（sticky top:90px 为既有规则，本行只补高限） */
      '@media(min-width:1381px){.outline-panel{max-height:calc(100vh - 110px);overflow-y:auto}}',
      /* 桌面栈：与大纲同一 .panel，1px --line 分隔 */
      '#zfIt16Stack{border-top:1px solid var(--line);margin-top:4px}',
      '#zfIt16Stack .zf16-sec + .zf16-sec{border-top:1px solid var(--line)}',
      '#zfIt16Stack .zf16-head{padding:12px 14px}',
      '#zfIt16Stack .zf16-body{padding:2px 14px 12px}',
      /* 移动折叠组：插在 node-top 之后；桌面隐藏 */
      '#zfIt16Fold{margin:0 2px 14px;border:1px solid var(--line);border-radius:var(--radius-sm,10px);background:var(--surface);box-shadow:var(--shadow-sm,none)}',
      '#zfIt16Fold .zf16-grouptitle{height:32px;display:flex;align-items:center;gap:6px;padding:0 12px;font-size:13px;font-weight:650;border-bottom:1px solid var(--line)}',
      '#zfIt16Fold .zf16-sec + .zf16-sec{border-top:1px solid var(--line)}',
      '#zfIt16Fold .zf16-head{min-height:44px;padding:8px 12px}',
      '#zfIt16Fold .zf16-body{padding:2px 12px 12px}',
      '@media(min-width:1381px){#zfIt16Fold{display:none}}',
      /* 分区头/体共用 */
      '.zf16-head{display:flex;align-items:center;gap:7px;cursor:pointer;user-select:none;-webkit-tap-highlight-color:transparent}',
      '.zf16-head:focus-visible{outline:2px solid var(--green);outline-offset:-2px;border-radius:8px}',
      '.zf16-head h3{margin:0;font-size:13px;font-weight:650;color:var(--text)}',
      '.zf16-badge{font-size:11px;color:var(--muted);background:var(--surface-2);border-radius:10px;padding:1px 7px;line-height:1.5}',
      '.zf16-chev{margin-left:auto;width:14px;height:14px;color:var(--muted);transition:transform .18s ease;flex:0 0 auto}',
      '.zf16-sec[data-open="0"] .zf16-chev{transform:rotate(180deg)}',
      '.zf16-body{font-size:12.5px;color:var(--text-2);line-height:1.6}',
      '.zf16-kv{display:flex;justify-content:space-between;align-items:baseline;gap:10px;padding:3px 0}',
      '.zf16-kv .k{color:var(--muted);flex:0 0 auto}',
      '.zf16-kv .v{text-align:right;word-break:break-all;color:var(--text-2)}',
      '.zf16-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px}',
      '.zf16-relrow{display:flex;justify-content:space-between;padding:3px 0}',
      '.zf16-relrow .n{color:var(--text);font-weight:600}',
      '.zf16-all{display:inline-flex;align-items:center;gap:4px;margin-top:6px;padding:0;border:0;background:transparent;color:var(--green);font-size:12px;cursor:pointer;min-height:24px}',
      '.zf16-empty{color:var(--muted);font-size:12.5px}',
      '.zf16-empty .zf16-all{margin-top:2px}',
      '.zf16-chips{display:flex;flex-wrap:wrap;gap:6px}',
      '.zf16-chips .chip{cursor:default;padding:4px 11px;font-size:11.5px}',
      '.zf16-more{font-size:11px;color:var(--muted);align-self:center}',
      '.zf16-tagbtn{margin-left:auto;min-height:24px;padding:2px 10px;font-size:11.5px}',
      '.zf16-sec[data-open="0"] .zf16-body{display:none}',
      '.zf16-copy{flex:0 0 auto}'
    ].join('\n'));
  }

  /* ---------- 容器确保 ---------- */
  function ensureDesktop() {
    var aside = q('#page-knowledge aside.outline-panel');
    if (!aside) return null;
    var host = q('#zfIt16Stack', aside);
    if (!host) {
      host = document.createElement('div');
      host.id = 'zfIt16Stack';
      var foot = q('.outline-foot', aside);
      aside.insertBefore(host, foot || null);
    }
    return host;
  }
  function ensureMobile() {
    var nt = q('#page-knowledge .node-top');
    if (!nt || !nt.parentNode) return null;
    var host = q('#zfIt16Fold');
    if (!host) {
      host = document.createElement('div');
      host.id = 'zfIt16Fold';
      host.innerHTML = '<div class="zf16-grouptitle"><svg style="width:14px;color:var(--green)"><use href="#i-list"/></svg><span>节点信息</span></div>';
      nt.parentNode.insertBefore(host, nt.nextSibling);
    }
    return host;
  }

  /* ---------- 分区骨架（双容器共用同一组件） ---------- */
  function ensureSection(host, ctx, def) {
    var sec = q('[data-zf16-sec="' + def.key + '"]', host);
    if (sec) return sec;
    sec = document.createElement('section');
    sec.className = 'zf16-sec';
    sec.setAttribute('data-zf16-sec', def.key);
    var open = foldGet(def.key, ctx);
    sec.setAttribute('data-open', open ? '1' : '0');
    var bodyId = 'zf16-body-' + ctx + '-' + def.key;
    sec.innerHTML =
      '<div class="zf16-head fold-head" role="button" tabindex="0" aria-expanded="' + (open ? 'true' : 'false') + '"' +
      ' aria-controls="' + bodyId + '" data-it16-act="toggle" data-key="' + def.key + '" data-ctx="' + ctx + '">' +
      '<h3>' + esc(def.title) + '</h3>' +
      '<span class="zf16-badge" data-zf16-badge hidden></span>' +
      (def.key === 'tag'
        ? '<button type="button" class="btn btn-sm btn-ghost zf16-tagbtn" data-open="tagModal">管理</button>'
        : '') +
      '<svg class="zf16-chev"><use href="#i-chevron-down"/></svg></div>' +
      '<div class="zf16-body" id="' + bodyId + '"></div>';
    host.appendChild(sec);
    return sec;
  }

  function toggle(head) {
    var sec = head.closest('.zf16-sec');
    if (!sec) return;
    var open = sec.getAttribute('data-open') !== '1';
    sec.setAttribute('data-open', open ? '1' : '0');
    head.setAttribute('aria-expanded', open ? 'true' : 'false');
    foldSet(head.getAttribute('data-key'), open);
  }

  /* ---------- 数据 ---------- */
  function relCounts(nodeId) {
    var outUp = 0, outDown = 0, inbound = 0, outAll = 0;
    (ZM.api.D.relations || []).forEach(function (r) {
      var isOut = String(r.from_node) === String(nodeId);
      var isIn = String(r.to_node) === String(nodeId) && String(r.from_node) !== String(nodeId);
      if (isOut) {
        outAll++;
        if (r.type === '上游依赖') outUp++;
        else if (r.type === '下游延伸') outDown++;
      }
      if (isIn) inbound++;
    });
    return { up: outUp, down: outDown, inbound: inbound, total: outAll + inbound };
  }
  function sourcePageOf(n) {
    var blocks = ZM.api.blocksOf(n.id) || [];
    var first = '';
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      var p = b && b.source_page != null ? String(b.source_page).trim() : '';
      if (!p) continue;
      if (b.type === '原大纲') return p;
      if (!first) first = p;
    }
    return first;
  }

  /* ---------- 分区体渲染 ---------- */
  function paintRel(body, n) {
    var c = relCounts(n.id);
    if (!c.total) {
      body.innerHTML = '<div class="zf16-empty">暂无关联。去<a href="javascript:void 0" class="zf16-all" data-it16-act="goto-relations">「双向关联枢纽」</a>建立第一条。</div>';
      return;
    }
    body.innerHTML =
      '<div class="zf16-relrow"><span>上游依赖</span><span class="n">' + c.up + '</span></div>' +
      '<div class="zf16-relrow"><span>下游延伸</span><span class="n">' + c.down + '</span></div>' +
      '<div class="zf16-relrow"><span>被引用</span><span class="n">' + c.inbound + '</span></div>' +
      '<button type="button" class="zf16-all" data-it16-act="goto-relations">查看全部关联 →</button>';
  }
  function paintProp(body, n) {
    var mod = (ZM.api.D.modules || []).filter(function (m) { return m.module_id === n.module_id; })[0] || {};
    var page = sourcePageOf(n);
    var stamp = n.updated_at || n.created_at;
    var rows = [
      ['模块', mod.name || n.module_name || '—'],
      ['编号', n.number || '—'],
      ['整理状态', n.status || '—'],
      ['掌握状态', n.mastery || '—'],
      ['来源页码', page ? 'P.' + page : '—'],
      ['更新于', stamp ? when(stamp) : '—']
    ];
    body.innerHTML = rows.map(function (kv) {
      return '<div class="zf16-kv"><span class="k">' + kv[0] + '</span><span class="v">' + esc(kv[1]) + '</span></div>';
    }).join('') +
    '<div class="zf16-kv"><span class="k">节点 ID</span><span class="v zf16-mono">' + esc(n.id) + '</span>' +
    '<button type="button" class="icon-btn small zf16-copy" data-it16-act="copy-id" aria-label="复制节点 ID"><svg><use href="#i-copy"/></svg></button></div>';
  }
  function paintTag(body, n) {
    var tags = n.tags || [];
    if (!tags.length) {
      body.innerHTML = '<div class="zf16-empty">暂无标签。添加后参与搜索与关联候选。</div>';
      return;
    }
    var show = tags.slice(0, 3);
    body.innerHTML = '<div class="zf16-chips">' +
      show.map(function (t) { return '<span class="chip">' + esc(t) + '</span>'; }).join('') +
      (tags.length > 3 ? '<span class="zf16-more">+' + (tags.length - 3) + '</span>' : '') +
      '</div>';
  }
  function paintAttach(body) {
    body.innerHTML = '<div class="zf16-empty">附件功能即将上线：上传、预览与下载随 BUG-157（DEV-03）提供，当前节点暂不支持附件操作。</div>';
  }

  /* ---------- 主渲染 ---------- */
  function paint() {
    ensureStyle();
    var dHost = ensureDesktop();
    var mHost = ensureMobile();
    if (!dHost && !mHost) return;
    var n = curNode();
    /* 锁屏 / 无节点：双容器清空，不摆过期数据 */
    if (locked() || !n) {
      if (dHost) dHost.hidden = true;
      if (mHost) mHost.hidden = true;
      return;
    }
    if (dHost) dHost.hidden = false;
    if (mHost) mHost.hidden = false;
    SECTIONS.forEach(function (def) {
      [ ['d', dHost], ['m', mHost] ].forEach(function (pair) {
        if (!pair[1]) return;
        var sec = ensureSection(pair[1], pair[0], def);
        /* 首次创建后用户可能已在另一容器切换过——以 sessionStorage 重同步 */
        var open = foldGet(def.key, pair[0]);
        sec.setAttribute('data-open', open ? '1' : '0');
        q('.zf16-head', sec).setAttribute('aria-expanded', open ? 'true' : 'false');
        var body = q('.zf16-body', sec);
        if (def.key === 'rel') paintRel(body, n);
        else if (def.key === 'prop') paintProp(body, n);
        else if (def.key === 'tag') paintTag(body, n);
        else paintAttach(body);
        var badge = q('[data-zf16-badge]', sec);
        if (badge) {
          if (def.key === 'rel') {
            var c = relCounts(n.id);
            badge.hidden = false; badge.textContent = String(c.total);
          } else if (def.key === 'tag') {
            var t = n.tags || [];
            badge.hidden = !t.length; badge.textContent = String(t.length);
          } else {
            badge.hidden = true;
          }
        }
      });
    });
  }

  function copyNodeId() {
    var n = curNode();
    if (!n) return;
    var id = String(n.id);
    function done() { toast('已复制节点 ID'); }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = id; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('复制失败，请手动复制'); }
      ta.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(id).then(done, fallback);
    } else fallback();
  }

  ZM.define('it16', {
    init: function () {
      ensureStyle();
      ZM.on('render', function () { try { paint(); } catch (e) { console.error('[mod:it16]', e); } });
      document.addEventListener('zf:node-open', function () {
        setTimeout(function () { try { paint(); } catch (e) { console.error('[mod:it16]', e); } }, 0);
      });
      /* 键盘可达：分区头 Enter / Space 切换（点击走 U.onAct） */
      document.addEventListener('keydown', function (e) {
        if (!e || (e.key !== 'Enter' && e.key !== ' ')) return;
        var t = e.target;
        if (t && t.matches && t.matches('.zf16-head[data-it16-act="toggle"]')) {
          e.preventDefault();
          toggle(t);
        }
      });
      U.onAct('it16', function (act, el, e) {
        if (act === 'toggle') {
          /* 点在头内嵌按钮（如标签「管理」）上不切换展开态 */
          if (e && e.target && e.target.closest && e.target.closest('button')) return;
          toggle(el);
        }
        if (act === 'goto-relations') { ZM.api.nav('relations'); }
        if (act === 'copy-id') { copyNodeId(); }
      });
    }
  });
})();
