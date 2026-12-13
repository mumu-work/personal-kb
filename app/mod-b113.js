/* ============================================================
 * 批次113（mod-b113）· 导入中心「AI 对话整理稿」三选一逐段处置 + 原稿真留档
 * 需求登记：需求追踪表 M9-F30（导入中心 · 未识别痕迹逐段处置 · 原稿留档 · 批次号反查）
 *
 * 缺陷来源：QA 批次107 实测不通过（需求表该行「实现状态=已验证」为陈旧数据）
 *   ① 预览只给「未识别段落 N」一个计数，没有任何逐段处置控件；
 *   ② 确认写入时全部痕迹段落被统一塞进待确认（source_type=inbox），用户没有选择权；
 *   ③ 页签徽标宣称「原稿自动留档」，但资料库实际零新增（v_materials 无记录）；
 *   ④ 按批次撤销后批次历史一并消失（前端把批次号截成 8 位短号 + 已撤销只留最多 5 条回执行），
 *      批次号反查链路断裂。
 *   注：任务书曾提示代码在 mod-it23.js —— 与事实不符（it23 是关联域），全库无三选一实现，本批新建。
 *
 * 本模块实现（零新 SQL、零新 RPC，全部复用既有 fn_apply_import / fn_material_add / v_materials）：
 *   A. 逐段三选一面板：每个未识别痕迹给「剥离（不写入）/ 转收件箱（待确认）/ 保留为自定义区块」，
 *      默认「剥离」（与 index.html「对话痕迹默认剥离」口径一致），可逐段改、可一键全剥离/全入箱。
 *   B. 写入严格按逐段选择执行：在 SB.rpc（写库唯一收口）拦截 fn_apply_import 的 p_plan ——
 *      剥离段从 newPending 移除；转收件箱段保留 newPending（服务端写 pending_items source_type=inbox）；
 *      保留为自定义区块段从 newPending 移除，并合成一条 update 型 nodeOp（type='自定义'、不带 tags，
 *      避免覆盖目标节点标签；块带 source_batch=批次号）。
 *   C. 原稿真留档：确认写入成功后，在资料库落一条 materials 记录（fn_material_add），
 *      标题与正文都带完整批次号，正文含原稿全文 → v_materials 可见、全库搜索可按批次号反查。
 *   D. 批次历史与反查：#importBatchList 运行时后处理——每行补全完整批次号 + 「查原稿 / 复制批次号」，
 *      并追加「导入批次历史（含已撤销）」区块：撤销只回滚内容，历史行不删、批次号完整可见。
 *
 * 入口：导入中心 #importPreview（运行时注入，index.html 冻结未改）+ 「AI 对话整理稿」页签运行时接线。
 * 边界：库侧 materials 表无 batch 列、fn_material_add 无批次参数 → 批次号以正文文本承载，
 *      「批次 ↔ 原稿」靠正文批次号反查（已列入交付评论「数据字典待录条目」，由 KM 落字典）。
 * ============================================================ */
(function () {
  'use strict';
  var ZM = window.ZF_MOD; if (!ZM || !ZM.define) return;
  if (window.ZF_B113) return;

  ZM.define('b113', {
    init: function (api) {
      var A = api.API;
      var U = ZM.u || {};
      var q = function (s, r) { return (r || document).querySelector(s); };
      var qa = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
      function toast(m) { try { api.toast(m); } catch (e) {} }
      function esc(s) { return U.esc ? U.esc(s) : String(s == null ? '' : s); }
      function mk(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null && text !== '') e.textContent = String(text);
        return e;
      }
      function shortId(s) { return String(s == null ? '' : s).slice(0, 8); }
      function nowIso() { return new Date().toISOString(); }
      function fmtTime(s) {
        if (!s) return '';
        var d = new Date(s);
        if (isNaN(d.getTime())) return String(s);
        var p = function (n) { return ('0' + n).slice(-2); };
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
      }

      var MODE_LABEL = { strip: '剥离（不写入）', inbox: '转收件箱（待确认）', block: '保留为自定义区块' };
      var MODES = ['strip', 'inbox', 'block'];

      var snap = null;      /* {text, digest} 最近一次解析快照 */
      var rows = [];        /* [{i,line,text,reason,mode,target,title}] 逐段处置状态 */
      var stale = false;    /* 原文在预览后被改过 → 处置过期 */
      var session = null;   /* 一次确认写入的上下文 */
      var lastWrite = null; /* 最近一次写入的处置统计 */
      var paintSig = '';    /* 批次列表渲染签名，避免重复注入 */

      /* ================= 一、基础数据 ================= */
      function allNodes() { return (api.D && api.D.nodes) || []; }
      function nodeById(id) { return allNodes().filter(function (n) { return n.id === id; })[0] || null; }
      function nodeLabel(n) { return (n.number ? n.number + ' ' : '') + (n.title || '(无标题)'); }
      function hashOf(s) {
        try { if (window.TemplateParser && window.TemplateParser.hash) return window.TemplateParser.hash(String(s)); } catch (e) {}
        return null;
      }
      function currentNodeId() {
        try { return (api.current && api.current.nodeId) || ''; } catch (e) { return ''; }
      }
      function defaultTarget() {
        var cur = currentNodeId();
        if (cur && nodeById(cur)) return cur;
        var list = allNodes();
        return list.length ? list[0].id : '';
      }
      function defaultTitle(line, text) {
        var h = hashOf(String(text || '')) || '';
        var tail = h.length > 6 ? h.slice(-6) : h;
        return '对话痕迹·第' + (line || 0) + '行' + (tail ? '·' + tail : '');
      }
      function blocksOf(nodeId) {
        try { return (api.blocksOf && api.blocksOf(nodeId)) || []; } catch (e) { return []; }
      }
      /* 同名自定义区块已存在则不重复写（服务端 update 模式按 (type,title) 命中会追加正文） */
      function blockTitleTaken(nodeId, title) {
        return blocksOf(nodeId).some(function (b) { return b.type === '自定义' && String(b.title || '') === String(title || ''); });
      }

      /* ================= 二、解析快照（逐段处置的数据源） ================= */
      function captureParse(parsed, text) {
        var t = String(text == null ? '' : text);
        var unrec = (parsed && parsed.unrecognized) || [];
        var same = snap && snap.text === t;
        var prev = same ? rows : [];
        snap = { text: t, digest: hashOf(t) || '' };
        rows = unrec.map(function (u, i) {
          var old = prev.filter(function (r) { return r.text === u.text; })[0];
          return {
            i: i,
            line: u.line,
            text: String(u.text == null ? '' : u.text),
            reason: u.reason || '未归属段落',
            mode: old ? old.mode : 'strip',
            target: old ? old.target : defaultTarget(),
            title: old ? old.title : defaultTitle(u.line, u.text)
          };
        });
        stale = false;
        schedulePaint();
      }
      function wrapParser() {
        var P = window.TemplateParser;
        if (!P || typeof P.parseTemplate !== 'function' || P.parseTemplate.__zfB113) return;
        var orig = P.parseTemplate;
        var wrapped = function () {
          var parsed = orig.apply(P, arguments);
          try { captureParse(parsed, arguments[0]); } catch (e) { console.error('[mod:b113] 解析快照失败', e); }
          return parsed;
        };
        wrapped.__zfB113 = true;
        P.parseTemplate = wrapped;
      }

      /* ================= 三、逐段三选一面板 ================= */
      var paintTimer = null;
      function schedulePaint() {
        if (paintTimer) clearTimeout(paintTimer);
        paintTimer = setTimeout(function () { paintTimer = null; renderPanel(); }, 0);
      }
      function rowEl(r) {
        var box = mk('div');
        box.setAttribute('data-zf-b113-row', String(r.i));
        box.style.cssText = 'border:1px solid var(--line,#e2e8f0);border-radius:6px;padding:8px;margin:0 0 8px;background:#fff';
        var top = mk('div');
        top.style.cssText = 'display:flex;gap:6px;align-items:center;flex-wrap:wrap';
        top.appendChild(mk('span', 'badge amber', '第 ' + r.line + ' 行'));
        var rs = mk('span', 'muted', r.reason);
        rs.style.fontSize = '11px';
        top.appendChild(rs);
        box.appendChild(top);
        var p = mk('p', null, r.text);
        p.style.cssText = 'margin:6px 0;font-size:13px;line-height:1.6;word-break:break-word;white-space:pre-wrap';
        box.appendChild(p);
        var opts = mk('div');
        opts.style.cssText = 'display:flex;gap:14px;flex-wrap:wrap;font-size:12px';
        MODES.forEach(function (m) {
          var lab = mk('label');
          lab.style.cssText = 'display:flex;gap:4px;align-items:center;cursor:pointer';
          var inp = document.createElement('input');
          inp.type = 'radio'; inp.name = 'zfB113Mode' + r.i; inp.value = m;
          inp.checked = (r.mode === m);
          inp.setAttribute('data-zf-b113-mode', String(r.i));
          lab.appendChild(inp);
          lab.appendChild(mk('span', null, MODE_LABEL[m]));
          opts.appendChild(lab);
        });
        box.appendChild(opts);
        var extra = mk('div');
        extra.setAttribute('data-zf-b113-extra', String(r.i));
        extra.style.cssText = 'margin-top:6px;display:flex;gap:10px;flex-wrap:wrap;align-items:center';
        extra.hidden = (r.mode !== 'block');
        var sl = mk('label', 'muted', '落到节点');
        sl.style.fontSize = '11px';
        var sel = document.createElement('select');
        sel.setAttribute('data-zf-b113-target', String(r.i));
        sel.style.cssText = 'font-size:12px;padding:4px;border:1px solid var(--line,#e2e8f0);border-radius:6px;max-width:58%';
        var list = allNodes();
        if (!list.length) {
          var none = mk('option', null, '（当前没有可用节点）');
          none.value = '';
          sel.appendChild(none);
        }
        list.forEach(function (n) {
          var op = document.createElement('option');
          op.value = n.id; op.textContent = nodeLabel(n);
          if (n.id === r.target) op.selected = true;
          sel.appendChild(op);
        });
        sl.appendChild(sel);
        extra.appendChild(sl);
        var tl = mk('label', 'muted', '区块标题');
        tl.style.fontSize = '11px';
        var ti = document.createElement('input');
        ti.type = 'text'; ti.value = r.title || '';
        ti.setAttribute('data-zf-b113-title', String(r.i));
        ti.style.cssText = 'font-size:12px;padding:4px;border:1px solid var(--line,#e2e8f0);border-radius:6px;width:230px;max-width:58%';
        tl.appendChild(ti);
        extra.appendChild(tl);
        box.appendChild(extra);
        return box;
      }
      function paintSummary() {
        var box = q('#zfB113Summary');
        if (!box) return;
        var c = { strip: 0, inbox: 0, block: 0 };
        rows.forEach(function (r) { c[r.mode] = (c[r.mode] || 0) + 1; });
        box.textContent = '本次共 ' + rows.length + ' 段：剥离 ' + c.strip + ' ／ 转收件箱 ' + c.inbox +
          ' ／ 保留为自定义区块 ' + c.block + '（确认写入严格按此执行）';
      }
      function renderPanel() {
        var pv = q('#importPreview');
        if (!pv) return;
        var old = q('#zfB113Panel');
        if (old && old.parentNode) old.parentNode.removeChild(old);
        var panel = mk('div');
        panel.id = 'zfB113Panel';
        panel.setAttribute('data-zf-b113-panel', '1');
        panel.style.cssText = 'margin:14px 0;border:1px solid var(--line,#e2e8f0);border-radius:8px;padding:10px 12px;background:var(--surface-2,#f6f8f6)';
        var head = mk('div', 'section-head');
        var st = mk('div', 'section-title');
        st.appendChild(mk('h3', null, '未识别痕迹 · 逐段处置'));
        head.appendChild(st);
        head.appendChild(mk('span', 'badge ' + (rows.length ? 'amber' : 'green'), rows.length ? (rows.length + ' 段待处置') : '无未识别痕迹'));
        panel.appendChild(head);
        var desc = mk('p', 'muted');
        desc.style.cssText = 'font-size:12px;margin:4px 0 8px';
        desc.textContent = '每段独立选择：剥离＝本次不写入；转收件箱＝进待确认清单；保留为自定义区块＝写进所选节点的自定义区块。确认写入严格按此执行。';
        panel.appendChild(desc);
        if (stale) {
          var warn = mk('div', 'position-note');
          warn.style.cssText = 'margin:0 0 8px;color:var(--red,#b42318)';
          warn.textContent = '原文已修改：下面的逐段处置已过期，请重新点「生成导入预览」。';
          panel.appendChild(warn);
        }
        if (!rows.length) {
          var none = mk('p', 'muted', '本次解析没有未识别痕迹（无对话壳、无未归属段落），无需逐段处置。');
          none.style.fontSize = '12px';
          panel.appendChild(none);
        } else {
          var sum = mk('div');
          sum.id = 'zfB113Summary';
          sum.style.cssText = 'font-size:12px;margin:0 0 8px';
          panel.appendChild(sum);
          var bulk = mk('div');
          bulk.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin:0 0 8px';
          var b1 = mk('button', 'btn btn-sm', '全部剥离');
          b1.type = 'button'; b1.setAttribute('data-zf-b113-act', 'all-strip');
          var b2 = mk('button', 'btn btn-sm', '全部转收件箱');
          b2.type = 'button'; b2.setAttribute('data-zf-b113-act', 'all-inbox');
          bulk.appendChild(b1); bulk.appendChild(b2);
          panel.appendChild(bulk);
          var listBox = mk('div');
          listBox.id = 'zfB113List';
          rows.forEach(function (r) { listBox.appendChild(rowEl(r)); });
          panel.appendChild(listBox);
        }
        var strat = q('#strategyOptions');
        var anchor = strat ? strat.previousElementSibling : null;
        if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(panel, anchor);
        else pv.appendChild(panel);
        paintSummary();
      }
      function setMode(idx, mode) {
        var r = rows[idx];
        if (!r) return;
        r.mode = mode;
        if (mode === 'block' && !r.target) r.target = defaultTarget();
        if (mode === 'block' && !r.title) r.title = defaultTitle(r.line, r.text);
        renderPanel();
      }
      function bulk(mode) {
        rows.forEach(function (r) { r.mode = mode; });
        renderPanel();
        toast(mode === 'strip' ? '已把全部未识别痕迹设为「剥离（不写入）」' : '已把全部未识别痕迹设为「转收件箱（待确认）」');
      }

      /* ================= 四、写入拦截：SB.rpc 是写库唯一收口 ================= */
      function planCopy(plan) {
        var out = {};
        for (var k in plan) if (Object.prototype.hasOwnProperty.call(plan, k)) out[k] = plan[k];
        return out;
      }
      /* 逐段处置 → plan 改写：剥离/转收件箱/保留为自定义区块 */
      function transformPlan(plan, isFirstCall) {
        if (!plan || typeof plan !== 'object') return null;
        var np = Array.isArray(plan.newPending) ? plan.newPending : null;
        if (!np || !np.length || !rows.length) return null;
        var used = {}, keep = [], blocks = [], stats = { strip: 0, inbox: 0, block: 0, skipDup: 0, downgrade: 0 };
        np.forEach(function (item) {
          var txt = String((item && item.text) || '');
          var ri = -1;
          for (var i = 0; i < rows.length; i++) {
            if (used[i]) continue;
            if (rows[i].text === txt) { ri = i; break; }
          }
          if (ri < 0) { keep.push(item); return; }  /* 非未识别来源（如 BUG-088 改判入箱）→ 原样保留 */
          used[ri] = true;
          var r = rows[ri];
          if (r.mode === 'strip') { stats.strip++; return; }
          if (r.mode === 'inbox') {
            stats.inbox++;
            keep.push({ text: txt, reason: (item && item.reason) || r.reason });
            return;
          }
          /* 保留为自定义区块 */
          var target = r.target && nodeById(r.target) ? r.target : '';
          if (!target) {
            stats.inbox++; stats.downgrade++;
            keep.push({ text: txt, reason: ((item && item.reason) || r.reason) + '（保留区块无可用节点，已降级为待确认）' });
            return;
          }
          if (blockTitleTaken(target, r.title)) { stats.skipDup++; return; }
          stats.block++;
          blocks.push({ line: r.line, text: txt, title: r.title, target: target });
        });
        if (!stats.strip && !stats.inbox && !stats.block && !stats.skipDup) return null;
        var newPlan = planCopy(plan);
        newPlan.newPending = keep;
        if (blocks.length && isFirstCall) {
          var ops = (plan.nodeOps || []).slice();
          var byNode = {};
          blocks.forEach(function (b) { (byNode[b.target] = byNode[b.target] || []).push(b); });
          Object.keys(byNode).forEach(function (nid) {
            ops.push({
              /* update 模式：不带 tags（服务端只在 tags 是数组时才更新节点标签），
                 不带 number/title/status（update 模式不写节点标题） */
              mode: 'update',
              targetId: nid,
              blocks: byNode[nid].map(function (b) {
                return {
                  type: '自定义',
                  title: b.title,
                  content: b.text,
                  hash: hashOf('自定义' + b.title + ':' + b.text)
                };
              })
            });
          });
          newPlan.nodeOps = ops;
        }
        return { plan: newPlan, stats: stats };
      }

      function beginSession() {
        session = {
          startedAt: nowIso(),
          text: (q('#importText') || {}).value || '',
          digest: snap ? snap.digest : '',
          batchIds: [],
          calls: 0,
          flushed: false,
          stats: null,
          templateVersion: ''
        };
      }
      function wrapRpc() {
        var SB = window.SB;
        if (!SB || typeof SB.rpc !== 'function' || SB.rpc.__zfB113) return;
        var orig = SB.rpc;
        var wrapped = function (fn, args) {
          if (fn !== 'fn_apply_import') return orig.apply(SB, arguments);
          if (!session || session.flushed) beginSession();
          var first = session.calls === 0;
          var res = transformPlan(args && args.p_plan, first);
          var newArgs = args;
          if (res && res.plan) {
            newArgs = {};
            for (var k in args) if (Object.prototype.hasOwnProperty.call(args, k)) newArgs[k] = args[k];
            newArgs.p_plan = res.plan;
          }
          session.calls++;
          if (res && res.stats) session.stats = res.stats;
          try {
            var tv = args && args.p_plan && args.p_plan.templateVersion;
            if (tv && !session.templateVersion) session.templateVersion = tv;
          } catch (e) {}
          var p = orig.apply(SB, [fn, newArgs]);
          return p.then(function (r) {
            var bid = r && (r.batchId || r.batch);
            if (bid) session.batchIds.push(bid);
            scheduleFlush();
            return r;
          });
        };
        wrapped.__zfB113 = true;
        SB.rpc = wrapped;
      }
      var flushTimer = null;
      function scheduleFlush() {
        if (flushTimer) clearTimeout(flushTimer);
        flushTimer = setTimeout(function () { flushTimer = null; flushOriginal(); }, 1200);
      }
      /* ================= 五、原稿真留档（资料库落一条，带完整批次号） ================= */
      function flushOriginal() {
        if (!session || session.flushed || !session.batchIds.length) return;
        session.flushed = true;
        var ids = session.batchIds.slice();
        var stats = session.stats || { strip: 0, inbox: 0, block: 0, skipDup: 0 };
        var title = '导入原稿·批次 ' + ids.map(shortId).join('/');
        var body = [
          '知返 · 导入原稿留档（M9-F30 逐段处置 + 原稿真留档）',
          '导入批次号：' + ids.join('、'),
          '导入时间：' + session.startedAt,
          '原稿字符数：' + (session.text || '').length,
          '原稿摘要指纹：' + (session.digest || '—'),
          '模板版本：' + (session.templateVersion || '未记录'),
          '逐段处置：剥离 ' + (stats.strip || 0) + ' 段 ／ 转收件箱 ' + (stats.inbox || 0) +
            ' 段 ／ 保留为自定义区块 ' + (stats.block || 0) + ' 段 ／ 同名区块跳过 ' + (stats.skipDup || 0) + ' 段',
          '—— 原稿全文开始 ——',
          session.text || '',
          '—— 原稿全文结束 ——'
        ].join('\n');
        var payload = { ids: ids, title: title, stats: stats, at: session.startedAt };
        A.materialAdd(title, body, false, 'doc').then(function (res) {
          lastWrite = { ok: true, material: res, ids: ids, stats: stats, title: title };
          showWriteReceipt(lastWrite);
          toast('原稿已留档：资料库新增 1 条（批次 ' + ids.map(shortId).join('/') + '），可按批次号反查');
        }).catch(function (e) {
          lastWrite = { ok: false, error: (e && e.message) || String(e), ids: ids, stats: stats };
          showWriteReceipt(lastWrite);
          toast('原稿留档失败：' + lastWrite.error);
        });
      }
      function showWriteReceipt(w) {
        var pv = q('#importPreview');
        if (!pv) return;
        var old = q('#zfB113Receipt');
        if (old && old.parentNode) old.parentNode.removeChild(old);
        var div = mk('div');
        div.id = 'zfB113Receipt';
        div.style.cssText = 'margin:12px 0;padding:12px;border:1px solid var(--line,#e2e8f0);border-radius:8px;font-size:13px;line-height:1.7;background:var(--surface-2,#f6f8f6)';
        var head = mk('div');
        head.appendChild(mk('strong', null, w.ok ? '逐段处置已执行 · 原稿已留档' : '逐段处置已执行 · 原稿留档失败'));
        div.appendChild(head);
        var st = w.stats || {};
        var line = mk('div');
        line.textContent = '剥离 ' + (st.strip || 0) + ' 段 ／ 转收件箱 ' + (st.inbox || 0) + ' 段 ／ 保留为自定义区块 ' + (st.block || 0) + ' 段';
        div.appendChild(line);
        var bid = mk('div');
        bid.textContent = '批次号：' + (w.ids || []).join('、');
        div.appendChild(bid);
        if (w.ok) {
          var m = mk('div');
          m.textContent = '原稿记录：' + w.title + '（资料库可见，正文含原稿全文与批次号）';
          div.appendChild(m);
        } else {
          var e2 = mk('div');
          e2.style.color = 'var(--red,#b42318)';
          e2.textContent = '留档失败原因：' + w.error;
          div.appendChild(e2);
        }
        var anchor = q('#zfPreviewStamp', pv) || q('.section-head', pv);
        if (anchor && anchor.insertAdjacentElement) anchor.insertAdjacentElement('afterend', div);
        else pv.appendChild(div);
      }

      /* ================= 六、批次历史 + 批次号反查 ================= */
      function batchId(b) { return (b && (b.id || b.batch_id || b.batch)) || ''; }
      function receiptOf(b) {
        var rc = b && b.receipt;
        if (typeof rc === 'string') { try { rc = JSON.parse(rc); } catch (e) { rc = {}; } }
        return (rc && typeof rc === 'object') ? rc : {};
      }
      function undoneAt(b) {
        if (!b) return '';
        if (b.undone_at) return b.undone_at;
        var rc = receiptOf(b);
        return rc.undoneAt || rc.undone_at || '';
      }
      function sigOf(host) {
        var ids = ((api.D && api.D.batches) || []).map(batchId).join(',');
        var txt = host.textContent || '';
        var h = 0;
        for (var i = 0; i < txt.length; i++) { h = ((h << 5) + h + txt.charCodeAt(i)) >>> 0; }
        return ids + '|' + host.querySelectorAll('.version-row').length + '|' + h;
      }
      function paintBatchList() {
        var host = q('#importBatchList');
        if (!host) return;
        var sig = sigOf(host);
        if (sig === paintSig) return;
        paintSig = sig;
        /* 1) 已撤销的批次：app.js 的回执行只留前 5 条、批次号被截成 8 位 —— 这里补全历史区（不删原生内容） */
        var hist = q('#zfB113History');
        if (hist && hist.parentNode) hist.parentNode.removeChild(hist);
        var batches = (api.D && api.D.batches) || [];
        var box = mk('div');
        box.id = 'zfB113History';
        box.setAttribute('data-zf-b113-history', '1');
        box.style.cssText = 'margin:10px 0 0;padding:10px 12px;border:1px solid var(--line,#e2e8f0);border-radius:8px;background:var(--surface-2,#f6f8f6)';
        var h = mk('div', 'section-head');
        var t = mk('div', 'section-title');
        t.appendChild(mk('h3', null, '导入批次历史（含已撤销）'));
        h.appendChild(t);
        h.appendChild(mk('span', 'badge outline', batches.length + ' 条'));
        box.appendChild(h);
        var note = mk('p', 'muted');
        note.style.cssText = 'font-size:11px;margin:4px 0 8px';
        note.textContent = '撤销只回滚该批写入内容，不删除批次历史行；批次号在此完整显示，可复制或按批次号反查留档原稿。';
        box.appendChild(note);
        if (!batches.length) {
          var emp = mk('p', 'muted', '暂无导入批次。');
          emp.style.fontSize = '12px';
          box.appendChild(emp);
        }
        batches.slice().reverse().forEach(function (b) {
          var bid = batchId(b);
          var rc = receiptOf(b);
          var und = undoneAt(b);
          var row = mk('div');
          row.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:6px 0;border-top:1px solid var(--line,#e2e8f0);font-size:12px';
          var badge = mk('span', 'badge ' + (und ? 'outline' : 'green'), und ? '已撤销' : '成功');
          row.appendChild(badge);
          var when = mk('span', 'muted', fmtTime(b.created_at));
          when.style.fontSize = '11px';
          row.appendChild(when);
          var tv = b.template_version || rc.template_version || rc.templateVersion || '';
          var meta = mk('span', 'muted', '新建 ' + (rc.created || 0) + '、更新 ' + (rc.updated || 0) +
            '、跳过 ' + (rc.skipped || 0) + '、策略 ' + (rc.strategy || '—') + (tv ? '、模板 ' + tv : ''));
          meta.style.fontSize = '11px';
          row.appendChild(meta);
          var code = mk('code', null, bid);
          code.style.cssText = 'font-size:11px;word-break:break-all;color:var(--muted,#7b8781)';
          row.appendChild(code);
          if (und) {
            var ua = mk('span', 'muted', '撤销于 ' + fmtTime(und));
            ua.style.fontSize = '11px';
            row.appendChild(ua);
          }
          var lb = mk('button', 'btn btn-sm', '查原稿');
          lb.type = 'button';
          lb.setAttribute('data-zf-b113-act', 'lookup');
          lb.setAttribute('data-zf-b113-batch', bid);
          row.appendChild(lb);
          var cb = mk('button', 'btn btn-sm', '复制批次号');
          cb.type = 'button';
          cb.setAttribute('data-zf-b113-act', 'copy');
          cb.setAttribute('data-zf-b113-batch', bid);
          row.appendChild(cb);
          box.appendChild(row);
        });
        host.appendChild(box);
        /* 2) 原生「可撤销」行补完整批次号 + 查原稿入口 */
        qa('#importBatchList .version-row').forEach(function (el) {
          var btn = q('[data-undo-batch]', el);
          var bid = btn && btn.dataset.undoBatch;
          if (!bid || el.getAttribute('data-zf-b113-painted')) return;
          el.setAttribute('data-zf-b113-painted', '1');
          var copy = q('.version-copy', el);
          if (!copy) return;
          var line = mk('div');
          line.setAttribute('data-zf-b113-bid', '1');
          line.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:4px;font-size:11px';
          var code = mk('code', null, bid);
          code.style.cssText = 'font-size:11px;word-break:break-all;color:var(--muted,#7b8781)';
          line.appendChild(code);
          var lb = mk('button', 'btn btn-sm', '查原稿');
          lb.type = 'button';
          lb.setAttribute('data-zf-b113-act', 'lookup');
          lb.setAttribute('data-zf-b113-batch', bid);
          line.appendChild(lb);
          var cb = mk('button', 'btn btn-sm', '复制批次号');
          cb.type = 'button';
          cb.setAttribute('data-zf-b113-act', 'copy');
          cb.setAttribute('data-zf-b113-batch', bid);
          line.appendChild(cb);
          copy.appendChild(line);
        });
      }
      function copyText(text) {
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text);
            toast('批次号已复制：' + text);
            return;
          }
        } catch (e) {}
        try {
          var ta = document.createElement('textarea');
          ta.value = text;
          ta.style.cssText = 'position:fixed;left:-9999px';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          toast('批次号已复制：' + text);
        } catch (e) { toast('复制失败，请手动选中批次号'); }
      }
      /* 批次号 → 原稿留档 反查 */
      function lookupOriginal(uuid) {
        var id = String(uuid || '').trim();
        if (!id) return;
        toast('正在按批次号反查原稿…');
        var searchHit = null;
        A.search(id).then(function (res) {
          searchHit = res;
          return A.materials();
        }).then(function (list) {
          var found = (list || []).filter(function (m) {
            return String(m.title || '').indexOf(id) > -1 || String(m.body || '').indexOf(id) > -1;
          });
          showOriginalModal(id, found, searchHit);
        }).catch(function (e) {
          A.materials().then(function (list) {
            var found = (list || []).filter(function (m) {
              return String(m.title || '').indexOf(id) > -1 || String(m.body || '').indexOf(id) > -1;
            });
            showOriginalModal(id, found, null);
          }).catch(function (e2) {
            toast('反查失败：' + ((e2 && e2.message) || e2));
          });
        });
      }
      function showOriginalModal(uuid, found, searchHit) {
        var hits = 0;
        try {
          var s = JSON.stringify(searchHit || '');
          hits = (s.match(new RegExp(uuid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
        } catch (e) {}
        if (!found.length) {
          toast('未找到批次 ' + shortId(uuid) + ' 的原稿留档（该批可能未经过导入中心写入）');
          return;
        }
        var m = found[0];
        var bodyHtml = '<div style="font-size:12px;color:var(--muted,#7b8781);margin-bottom:8px">' +
          '批次号 ' + esc(uuid) + ' · 资料库命中 ' + found.length + ' 条 · 全库搜索命中 ' + hits + ' 处</div>' +
          '<div style="font-size:13px;margin-bottom:6px"><strong>' + esc(m.title || '') + '</strong></div>' +
          '<div style="font-size:11px;color:var(--muted,#7b8781);margin-bottom:8px">留档时间 ' + esc(fmtTime(m.created_at)) + '</div>' +
          '<pre style="white-space:pre-wrap;word-break:break-word;max-height:46vh;overflow:auto;font-size:12px;line-height:1.7;' +
          'border:1px solid var(--line,#e2e8f0);border-radius:8px;padding:10px;margin:0;background:var(--surface-2,#f6f8f6)">' +
          esc(m.body || '') + '</pre>';
        if (U.openModal) {
          U.openModal('zfB113Original', '批次 ' + shortId(uuid) + ' 的留档原稿', bodyHtml);
        } else {
          toast('原稿已找到：' + (m.title || '') + '（正文 ' + String(m.body || '').length + ' 字）');
        }
      }

      /* ================= 七、「AI 对话整理稿」页签接线（index.html 冻结） ================= */
      function wireAiTab() {
        var tabs = qa('.import-tabs .import-tab');
        var panel = q('#aiImportOptions');
        if (!tabs.length || !panel) return;
        if (panel.getAttribute('data-zf-b113-wired')) return;
        panel.setAttribute('data-zf-b113-wired', '1');
        var note = mk('p', 'muted');
        note.id = 'zfB113AiNote';
        note.style.cssText = 'font-size:11px;margin:8px 0 0';
        note.textContent = '本批已接通：确认写入后自动在资料库留档一条原稿（含完整批次号，可按批次号反查）；未识别痕迹在预览页逐段选「剥离 / 转收件箱 / 保留为自定义区块」。';
        panel.appendChild(note);
        tabs.forEach(function (tab) {
          tab.addEventListener('click', function () {
            tabs.forEach(function (t) { t.classList.remove('active'); });
            tab.classList.add('active');
            var isAi = /AI/.test(tab.textContent || '');
            panel.hidden = !isAi;
            if (isAi) {
              var ta = q('#importText');
              if (ta && !ta.getAttribute('data-zf-b113-ph')) {
                ta.setAttribute('data-zf-b113-ph', '1');
                ta.setAttribute('placeholder', '# 模块名\n#### 节点标题\n[位置说明] 这个节点解决什么问题\n[我的理解] 用自己的话写清楚\n[关联] 关联类型 ｜ 目标节点编号 ｜ 说明\n（对话壳、无归属段落会进入「未识别痕迹」，在预览页逐段处置）');
              }
            }
          }, true);
        });
      }

      /* ================= 八、事件与生命周期 ================= */
      function onChange(e) {
        var t = e.target;
        if (!t || !t.getAttribute) return;
        var modeAttr = t.getAttribute('data-zf-b113-mode');
        if (modeAttr != null) {
          var idx = parseInt(modeAttr, 10);
          var r = rows[idx];
          if (r) {
            r.mode = t.value;
            if (t.value === 'block') {
              if (!r.target) r.target = defaultTarget();
              if (!r.title) r.title = defaultTitle(r.line, r.text);
            }
            renderPanel();
          }
          return;
        }
        var tgtAttr = t.getAttribute('data-zf-b113-target');
        if (tgtAttr != null) {
          var r2 = rows[parseInt(tgtAttr, 10)];
          if (r2) { r2.target = t.value; renderPanel(); }
          return;
        }
        var ttlAttr = t.getAttribute('data-zf-b113-title');
        if (ttlAttr != null) {
          var r3 = rows[parseInt(ttlAttr, 10)];
          if (r3) r3.title = t.value;
        }
      }
      function onAct(act, el) {
        if (act === 'all-strip') { bulk('strip'); return; }
        if (act === 'all-inbox') { bulk('inbox'); return; }
        if (act === 'lookup') {
          lookupOriginal(el.getAttribute('data-zf-b113-batch'));
          return;
        }
        if (act === 'copy') {
          copyText(el.getAttribute('data-zf-b113-batch'));
        }
      }
      function watchTextarea() {
        var ta = q('#importText');
        if (!ta || ta.getAttribute('data-zf-b113-wired')) return;
        ta.setAttribute('data-zf-b113-wired', '1');
        ta.addEventListener('input', function () {
          if (snap && ta.value !== snap.text) {
            stale = true;
            renderPanel();
          }
        });
      }
      function watchBatchList() {
        var host = q('#importBatchList');
        if (!host || host.getAttribute('data-zf-b113-obs')) return;
        host.setAttribute('data-zf-b113-obs', '1');
        var obs = new MutationObserver(function () { try { paintBatchList(); } catch (e) { console.error(e); } });
        obs.observe(host, { childList: true, subtree: true, characterData: true });
      }
      function wrapRefresh() {
        var orig = api.refresh;
        if (typeof orig !== 'function' || orig.__zfB113) return;
        var wrapped = function () {
          return orig.apply(api, arguments).then(function (r) {
            try { paintBatchList(); } catch (e) { console.error(e); }
            try { flushOriginal(); } catch (e) { console.error(e); }
            return r;
          });
        };
        wrapped.__zfB113 = true;
        api.refresh = wrapped;
      }

      /* ================= 九、启动 ================= */
      wrapParser();
      wrapRpc();
      wrapRefresh();
      document.addEventListener('change', onChange, true);
      if (U.onAct) U.onAct('zf-b113', onAct);
      else document.addEventListener('click', function (e) {
        var el = e.target && e.target.closest ? e.target.closest('[data-zf-b113-act]') : null;
        if (el) onAct(el.getAttribute('data-zf-b113-act'), el);
      }, true);
      wireAiTab();
      watchTextarea();
      watchBatchList();
      window.addEventListener('hashchange', function () {
        try { wireAiTab(); watchTextarea(); renderPanel(); paintBatchList(); } catch (e) { console.error(e); }
      });
      if (ZM.on) ZM.on('ready', function () {
        try { wireAiTab(); watchTextarea(); watchBatchList(); renderPanel(); paintBatchList(); } catch (e) { console.error(e); }
      });
      setTimeout(function () {
        try { wireAiTab(); watchTextarea(); watchBatchList(); renderPanel(); paintBatchList(); } catch (e) { console.error(e); }
      }, 400);

      window.ZF_B113 = {
        version: 'b113',
        state: function () {
          return {
            snap: snap ? { text: snap.text, digest: snap.digest } : null,
            stale: stale,
            rows: rows.map(function (r) {
              return { i: r.i, line: r.line, text: r.text, reason: r.reason, mode: r.mode, target: r.target, title: r.title };
            }),
            session: session ? {
              startedAt: session.startedAt, batchIds: session.batchIds, flushed: session.flushed, stats: session.stats
            } : null,
            lastWrite: lastWrite
          };
        },
        setMode: function (idx, mode) { setMode(idx, mode); },
        paint: function () { renderPanel(); paintBatchList(); }
      };
    }
  });
})();
