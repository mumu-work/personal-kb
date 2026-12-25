/* 知返 · 批次七十六（M8-F02 收件箱三条出口 + M9-F03 仅存为原始资料 + M9-F07 预览期微调 + M8-F07 残项 资料改动影响节点数）
   验收条文（需求表 tblnTU7B3NdBrM9W 原文口径）：
     - M8-F02「转为某节点的补充内容、新建为节点、删除」/「各动作只作用于选中条目；转节点后原文标『已处理』可撤回」
       改前：收件箱条目只有「标记已确认」与「删除」，没有「转为某节点补充内容 / 新建为节点」两条去处；
             条目一旦标记已确认就没有回退入口。
       改后：每条收件箱条目挂一个「出口」按钮，弹层里三条出口都能走通（补内容 / 新建节点 / 删除），
             每次转出都写一条 v_events 留痕（pending_convert / pending_material），原文标「已处理」，
             「转出记录」面板可撤回（补内容 → 删区块；新建节点 → 节点进回收站；条目回收到件箱）。
     - M9-F03「不解析，整篇进资料库」/「资料库新增一条，节点数不变」
       改前：整篇入库只有导入页第四档一块表单，收件箱这条录入路径没有「只存资料」的出口。
       改后：收件箱出口弹层里加「仅存为原始资料」，导入页与收件箱录入框各加一个整篇入库入口，
             三个入口都只写 materials 一行（fn_material_add），不解析、不建节点，节点数不变。
     - M9-F07「预览期微调」/「微调后再次预览数字随之更新；微调只影响所指段落，其余条目策略不变」
       改前：逐条预览只能改父节点/策略/是否入箱，改完不落盘；下一次预览就丢，没有改名/剔除。
       改后：预览区加「预览期微调」面板 —— 改名 / 剔除（落在原文行上，改完自动重出预览）、
             改归属 / 例外策略 / 改判入箱（改宿主自己的控件并派发 change，数字随之重算），
             微调按「编号|标题」记在模块内存里，重出预览后自动回填；只动所指那一行，其余行策略不变。
             逐条预览 0 行时给诊断：解析器认了多少节点、多少未识别及原因，并给「把带编号的行补成 # 标题」的一键修。
     - M8-F07 残项「资料被改时提示影响节点数」
       改前：资料血缘面板里关联/解绑/拆解直接写库，改动前不给影响面；资料本身没有编辑保存入口。
       改后：关联/解绑/拆解前先弹「这份资料影响 N 个节点（拆出 X · 引用 Y）」，确认才写；
             资料卡加「编辑资料」，保存前同样显示影响节点数。库侧缺 fn_material_update（未执行），
             保存时如实提示「接口未就绪，本次未写入」，不假装保存成功。
   纪律：只读 v_* 与 fn_*，零表直写；index.html 零改动；app.js 只加一行 import（'b76'）。
   命名空间 b76 独立，与批次七十四（b74）、批次七十二（it22）等互不串扰。

   批次一一五补丁（QA 批次107 在 M8-F02 测出两缺陷）：
     - 缺陷①「撤回不回滚区块」：撤回链此前是前端三步串行（reopen → blockDelete/trashNode
       → event_add），任何一步断链就留下「条目回箱、内容残留」的悬挂态，toast 仍称
       「新建内容已撤销」。修复 = SQL #40 把回滚收进 fn_pending_reopen 同事务
       （红线13 包装），前端按返回体 rolledBack 停掉分步调用；旧库（无 rolledBack）
       保持既有分步链兼容。
     - 缺陷②「撤回结果与提示颠倒」：库侧 reopen 对已是待确认的条目返 HTTP 200
       {alreadyPending:true}（非异常），旧前端不看返回体，二次撤回走到 trashNode
       已回收节点抛 P0001，被包装成「撤销失败」。修复 = ① 返回体逐字段判定：
       alreadyPending → 准确提示「该条目此前已撤回，已在收件箱」并停手；
       ② 台账行按 reopen/pending_undo 留痕标记「已撤回」置灰禁点（去向可见，
       物理上杜绝二次撤回）；③ 撤回失败路径也刷新，条目真实状态立即可见。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD; if (!ZM || !ZM.define) return;
  var U = ZM.u || {};
  var VER = 'b76';
  var BLOCK_TYPES = ['原大纲', '我的理解', '易混淆', '例子与案例', '回答结论', '待确认', '位置说明', '自定义'];
  var state = {
    adj: {},            /* 「编号|标题」 → {parentId, strategy, toInbox}：微调留痕，重出预览后回填 */
    adjLog: [],         /* [{kind, key, label}]：本次微调摘要 */
    origText: null,     /* 本轮微调前的原文快照（还原用） */
    applying: false,    /* 回填宿主控件时的自锁，避免自触发 */
    bypass: false,      /* 影响提示确认后的放行标记 */
    ledgerSig: '',      /* 转出记录签名，避免重复重绘 */
    /* ---- BUG-320（批413）：台账再读取超时治理 ---- */
    ledgerBusy: false,   /* 台账读取在途标记：渲染风暴期合并并发，不再堆叠扇出 */
    ledgerWant: null,    /* 在途时收下的补读请求：true=普通补读 / 'force'=强制补读 */
    ledgerReads: { n: 0, retries: 0, fails: 0 }, /* 探针计数（ZF_BT76.state 直读） */
    ledgerTimeoutMs: 0,  /* >0 时覆盖单次读取超时（冒烟/诊断用；0=走 sb.js 默认 18s） */
    ledgerRetryDelays: [1200, 3000], /* 有界重试指数退避：1.2s → 3s，至多补 2 次 */
    lastOpOkAt: 0,      /* 最近一次转出/撤回成功时刻（台账刷新失败文案分流：90s 内算「操作刚成功」） */
    adjustSig: '',      /* 微调面板签名 */
    rawSig: '',         /* 整篇入库按钮签名 */
    impactSel: null,    /* 待确认改动的选择器 */
    impactEl: null
  };

  /* ---------- 基础工具 ---------- */
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return U.esc ? U.esc(s) : String(s == null ? '' : s); }
  function api() { return ZM.api; }
  function API() { return ZM.api.API; }
  function toast(m) { try { ZM.api.toast(m); } catch (e) { console.error(e); } }
  function val(s) { var el = q(s); return el ? String(el.value == null ? '' : el.value) : ''; }
  function setText(el, txt) { if (el && el.textContent !== txt) el.textContent = txt; }
  function isMissingFn(e) {
    if (!e) return false;
    if (e.code === 'PGRST202' || e.status === 404) return true;
    var b = e.body || {};
    return !!(b.code === 'PGRST202' || b.error === 'PGRST202' || /PGRST202/.test(String(b.hint || '')));
  }
  function errText(e) {
    var b = (e && e.body) || {};
    var m = e && (e.userMessage || e.message || b.message || b.hint || b.details);
    m = String(m || '').trim();
    return m.length > 150 ? m.slice(0, 150) + '…' : (m || '未知原因');
  }
  function activeNodes() { return (api().D && api().D.active) || []; }
  function activeModules() {
    var D = api().D || {};
    return D.modulesActive || D.modules || [];
  }
  function nodeLabel(id) {
    try { return api().nodeLabel(id) || String(id || '').slice(0, 8); } catch (e) { return String(id || '').slice(0, 8); }
  }
  function matById(mid) {
    var list = (api().D && api().D.materials) || [];
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(mid)) return list[i];
    return null;
  }
  function pendingById(pid) {
    var list = (api().D && api().D.pending) || [];
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(pid)) return list[i];
    return null;
  }
  function nodeOptionsHtml(selectedId) {
    var byMod = {}, out = [];
    activeNodes().forEach(function (n) { (byMod[n.module_id] = byMod[n.module_id] || []).push(n); });
    activeModules().forEach(function (m) {
      var list = byMod[m.module_id] || [];
      if (!list.length) return;
      out.push('<optgroup label="' + esc(m.name) + '">');
      list.forEach(function (n) {
        out.push('<option value="' + esc(n.id) + '"' + (String(n.id) === String(selectedId) ? ' selected' : '') + '>' +
          esc((n.number ? n.number + ' ' : '') + (n.title || '')) + '</option>');
      });
      out.push('</optgroup>');
    });
    if (!out.length) out.push('<option value="">（当前没有可用节点）</option>');
    return out.join('');
  }
  function moduleOptionsHtml(selectedId) {
    var out = [];
    activeModules().forEach(function (m) {
      out.push('<option value="' + esc(m.module_id) + '"' + (String(m.module_id) === String(selectedId) ? ' selected' : '') + '>' + esc(m.name) + '</option>');
    });
    if (!out.length) out.push('<option value="">（当前没有可用模块）</option>');
    return out.join('');
  }

/* ================= A · M8-F02 收件箱三条出口 ================= */
  function injectExitButtons() {
    qa('#inboxView .inbox-item, #pendingFullList .full-list-item').forEach(function (el) {
      if (el.getAttribute('data-b76-exit')) return;
      var idEl = el.querySelector('[data-resolve-pending]');
      if (!idEl) return;
      var pid = idEl.getAttribute('data-resolve-pending');
      if (!pid) return;
      var box = el.querySelector('.inbox-actions');
      if (!box) {
        var anyBtn = el.querySelector('.btn');
        box = anyBtn ? anyBtn.parentNode : null;
      }
      if (!box) return;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-sm';
      b.setAttribute('data-b76-act', 'exit');
      b.setAttribute('data-b76-pid', pid);
      b.setAttribute('aria-label', '这条收件箱条目的三条出口');
      b.textContent = '出口';
      b.title = '三条出口：转为节点补充内容 / 新建为节点 / 删除';
      box.insertBefore(b, box.firstChild);
      el.setAttribute('data-b76-exit', '1');
    });
  }

  function exitBodyHtml(item) {
    var pid = esc(item.id);
    var text = String(item.text || '');
    var typeOpts = BLOCK_TYPES.map(function (t) { return '<option value="' + esc(t) + '">' + esc(t) + '</option>'; }).join('');
    return '' +
      '<div class="zf-b76-exit">' +
      '<div class="zf-b76-exit-h"><b>出口一 · 转为某节点的补充内容</b>' +
      '<span>原文写进目标节点的一个区块；条目随后标「已处理」，可在「转出记录」里撤回。</span></div>' +
      '<div class="zf-b76-row"><label>目标节点</label><select id="zfB76Node">' + nodeOptionsHtml('') + '</select></div>' +
      '<div class="zf-b76-row"><label>区块类型</label><select id="zfB76Type">' + typeOpts + '</select></div>' +
      '<div class="zf-b76-row"><label>写入内容</label><textarea id="zfB76Text" rows="4">' + esc(text) + '</textarea></div>' +
      '<div class="zf-b76-actions"><button type="button" class="btn btn-sm btn-primary" data-b76-act="to-block" data-b76-pid="' + pid + '">转为该节点的补充内容</button></div>' +
      '</div>' +
      '<div class="zf-b76-exit">' +
      '<div class="zf-b76-exit-h"><b>出口二 · 新建为节点</b>' +
      '<span>新建一个节点并把原文写进去；条目随后标「已处理」，可在「转出记录」里撤回（节点进回收站）。</span></div>' +
      '<div class="zf-b76-row"><label>所属模块</label><select id="zfB76Mod">' + moduleOptionsHtml('') + '</select></div>' +
      '<div class="zf-b76-row"><label>父节点</label><select id="zfB76Parent"><option value="">（作为模块下的顶层节点）</option>' + nodeOptionsHtml('') + '</select></div>' +
      '<div class="zf-b76-row"><label>节点标题</label><input id="zfB76Title" type="text" maxlength="80" value="' + esc(String(text).split('\n')[0].slice(0, 60)) + '" /></div>' +
      '<div class="zf-b76-row"><label>节点正文</label><textarea id="zfB76NodeText" rows="3">' + esc(text) + '</textarea></div>' +
      '<div class="zf-b76-actions"><button type="button" class="btn btn-sm btn-primary" data-b76-act="to-node" data-b76-pid="' + pid + '">新建为节点</button></div>' +
      '</div>' +
      '<div class="zf-b76-exit">' +
      '<div class="zf-b76-exit-h"><b>出口三 · 删除（忽略）</b>' +
      '<span>从收件箱与待确认清单摘下；原文保留在「已删除」面板，随时可恢复。</span></div>' +
      '<div class="zf-b76-actions"><button type="button" class="btn btn-sm" data-b76-act="to-delete" data-b76-pid="' + pid + '">删除这条（填原因）</button></div>' +
      '</div>' +
      '<div class="zf-b76-exit alt">' +
      '<div class="zf-b76-exit-h"><b>另一条路 · 仅存为原始资料（M9-F03）</b>' +
      '<span>不解析、不拆节点：整篇进资料库，资料库 +1、节点数不变；之后可在资料库「资料血缘」里再拆解。</span></div>' +
      '<div class="zf-b76-row"><label>资料标题</label><input id="zfB76MatTitle" type="text" maxlength="120" value="' + esc(String(text).split('\n')[0].slice(0, 60)) + '" /></div>' +
      '<div class="zf-b76-row"><label>敏感</label><label class="zf-b76-inline"><input type="checkbox" id="zfB76MatSensitive" /> 含敏感内容（导出按占位过滤）</label></div>' +
      '<div class="zf-b76-actions"><button type="button" class="btn btn-sm" data-b76-act="to-material" data-b76-pid="' + pid + '">只存为原始资料</button></div>' +
      '</div>';
  }

  function openExit(pid) {
    var item = pendingById(pid);
    if (!item) { toast('这条收件箱条目已经不在清单里'); return; }
    U.openModal('zfB76Exit', '这条收件箱条目的出口', exitBodyHtml(item));
  }

  function markConverted(pid, detail) {
    return API().resolvePending({ id: pid }).then(function () {
      return API().call('fn_event_add', {
        p_action: 'pending_convert', p_object: 'pending', p_id: pid,
        p_detail: detail
      });
    });
  }

  function doToBlock(btn) {
    var pid = btn.getAttribute('data-b76-pid');
    var nodeId = val('#zfB76Node');
    var type = val('#zfB76Type') || '原大纲';
    var text = val('#zfB76Text');
    if (!nodeId) { toast('先选一个目标节点'); return; }
    if (!String(text).trim()) { toast('写入内容不能为空'); return; }
    btn.disabled = true;
    API().createBlock(nodeId, { type: type, title: null, content: text, sensitive: false })
      .then(function (blk) {
        return markConverted(pid, {
          mode: 'block', nodeId: nodeId, blockId: (blk && (blk.id || blk.block_id)) || '',
          title: type, text: String(text).slice(0, 300), at: new Date().toISOString()
        });
      })
      .then(function () {
        U.close('zfB76Exit');
        state.lastOpOkAt = Date.now();   /* BUG-320：转出已成功——台账随后刷新失败时文案按「操作已成功」口径 */
        state.ledgerAt = 0;   /* 批413 补丁②：清零让随后 sync 读到新账 */
        toast('已转为「' + nodeLabel(nodeId) + '」的补充内容，原文标「已处理」，可撤回');
        return api().refresh();
      })
      .catch(function (e) { btn.disabled = false; toast('转出失败：' + errText(e)); });
  }

  function doToNode(btn) {
    var pid = btn.getAttribute('data-b76-pid');
    var moduleId = val('#zfB76Mod');
    var parentId = val('#zfB76Parent') || null;
    var title = String(val('#zfB76Title') || '').trim();
    var text = val('#zfB76NodeText');
    if (!moduleId) { toast('先选所属模块'); return; }
    if (!title) { toast('节点标题不能为空'); return; }
    btn.disabled = true;
    API().createNode({ moduleId: moduleId, parentId: parentId, number: null, title: title, path: null, status: '未整理', mastery: '未学' })
      .then(function (node) {
        var nid = (node && (node.id || node.node_id)) || '';
        if (!nid) throw new Error('新建节点没有返回节点标识');
        return API().createBlock(nid, { type: '原大纲', title: null, content: text || title, sensitive: false })
          .then(function (blk) {
            return markConverted(pid, {
              mode: 'node', nodeId: nid, blockId: (blk && (blk.id || blk.block_id)) || '',
              title: title, text: String(text || title).slice(0, 300), at: new Date().toISOString()
            });
          });
      })
      .then(function () {
        U.close('zfB76Exit');
        state.lastOpOkAt = Date.now();   /* BUG-320：同上（新建为节点支路） */
        state.ledgerAt = 0;   /* 批413 补丁②：清零让随后 sync 读到新账 */
        toast('已新建为节点「' + title + '」，原文标「已处理」，可撤回');
        return api().refresh();
      })
      .catch(function (e) { btn.disabled = false; toast('新建节点失败：' + errText(e)); });
  }

  function doToDelete(btn) {
    var pid = btn.getAttribute('data-b76-pid');
    var dom = q('[data-delete-pending="' + pid + '"]');
    if (dom) { dom.click(); return; }   /* 复用宿主「填原因后确认删除」对话框 */
    API().deletePending(pid, '收件箱出口删除').then(function () {
      toast('已删除这条收件箱条目');
      return api().refresh();
    }).catch(function (e) { toast('删除失败：' + errText(e)); });
  }

  function doToMaterial(btn) {
    var pid = btn.getAttribute('data-b76-pid');
    var title = String(val('#zfB76MatTitle') || '').trim();
    var sensitive = !!q('#zfB76MatSensitive') && q('#zfB76MatSensitive').checked;
    var item = pendingById(pid);
    var body = item ? String(item.text || '') : '';
    if (!title) { toast('先写资料标题'); return; }
    btn.disabled = true;
    API().materialAdd(title, body, sensitive, 'doc').then(function (r) {
      var mid = (r && (r.id || r.material_id || (r.material && r.material.id))) || '';
      return markConverted(pid, {
        mode: 'material', materialId: mid, title: title,
        text: body.slice(0, 300), at: new Date().toISOString()
      });
    }).then(function () {
      U.close('zfB76Exit');
      state.lastOpOkAt = Date.now();   /* BUG-320：同上（存为原始资料支路） */
      state.ledgerAt = 0;   /* 批413 补丁②：清零让随后 sync 读到新账 */
      toast('已只存为原始资料：资料库 +1、节点数不变（不解析）');
      return api().refresh();
    }).catch(function (e) {
      btn.disabled = false;
      toast(isMissingFn(e) ? '整篇入库接口不可用（数据库脚本未执行），本次未写入' : ('整篇入库失败：' + errText(e)));
    });
  }

/* ---------- A2 · 转出记录（已处理 · 可撤回） ---------- */
  function ensureLedger() {
    var host = q('#page-inbox');
    if (!host) return null;
    var box = q('#zfB76Ledger');
    if (box) return box;
    box = document.createElement('section');
    box.id = 'zfB76Ledger';
    box.className = 'panel';
    box.setAttribute('data-b76-ledger', '1');
    box.innerHTML = '<div class="section-head"><div class="section-title">' +
      '<h2>转出记录（已处理 · 可撤回）</h2>' +
      '<small>「转为节点补充 / 新建为节点 / 存为原始资料」都留痕：原文标「已处理」，撤回会把条目放回收件箱。</small>' +
      '</div><button type="button" class="btn btn-sm" data-b76-act="ledger-refresh">刷新</button></div>' +
      '<div class="zf-b76-ledger" id="zfB76LedgerList">读取中…</div>';
    var rv = q('#resourceView');
    if (rv && rv.parentNode) rv.parentNode.insertBefore(box, rv.nextSibling);
    else host.appendChild(box);
    return box;
  }

  function parseDetail(d) {
    if (!d) return {};
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { return {}; } }
    return (d && typeof d === 'object') ? d : {};
  }

  /* ---------- BUG-320（批413）：台账再读取超时治理 ---------- */
  /* TTL 节流（批413 线上复验补丁②）：renderLedger 挂在 body 级 MO 的 sync 链上，
     线上实测该链以 ~16/s 频率触发（批410 已证 body 突变风暴）——busy 守卫只能把
     风暴压成「背靠背串行读」（线上复验实测 40s 内 1448 次 REST GET，仍不可接受），
     故非强制读取在距上次成功读取 5s 内直接跳过；写操作成功时把 ledgerAt 清零，
     让随后的 sync 一定读到新账（撤销/转出后台账立即可见不回退）。 */
  var LEDGER_FRESH_MS = 5000;
  function isTimeoutErr(e) {
    /* 只把「没等到响应」类错误纳入重试与纠偏文案——ZF_TIMEOUT（sb.js 18s 超时兜底）
       与 status=0（网络层失败）；403/404/PGRST202 等是确定性失败，重试无意义，保持原提示。
       （坑：sb.js request() 抛的错误对象只有 code+status+body，别查 message 内容分流。） */
    return !!(e && (e.code === 'ZF_TIMEOUT' || e.status === 0));
  }
  function readLedgerOnce() {
    var opts = state.ledgerTimeoutMs > 0 ? { timeout: state.ledgerTimeoutMs } : undefined;
    return API().read('v_events', 'select=*&object_type=eq.pending&order=created_at.desc&limit=80', opts);
  }
  /* QA 线上实测（主任务评论 7723087497114160060）：初次载入读台账 5/5 成功，
     点「刷新」或撤销触发的再读取 5 次失败 4 次，18 秒超时报「转出记录读取失败：
     未收到服务响应…本次操作结果未确认」——而转出/撤回实际早已成功，纯读路径
     沿用写路径的「结果未确认」口径属文案误导。三层修法：
       ① 有界重试：超时/断网类错误按指数退避补读至多 2 次（1.2s → 3s），
          v_events 只读幂等，重试零副作用；确定性失败（403/404/PGRST202）不重试。
       ② 在途守卫：renderLedger 挂在 body 级 MutationObserver 的 sync 链上，
          撤销/转出后的 renderAll 风暴会把同一条查询堆成并发扇出（旧版每次
          sync 无条件发一条、18s 超时窗内可堆几十条并发读，打满后端连接池，
          正是「再读取时机响应不稳」的自伤面）——busy 期间后续请求合并成
          一次补读（ledgerWant），风暴收敛后至多再读一次。
       ③ 文案纠偏：台账是纯读展示，刷新失败不覆盖操作结果——90 秒内刚有
          转出/撤回成功时提示「台账刷新失败，操作本身已成功」；其余超时提示
          只说「读取超时，点刷新重试」。两条路径均不再出现「操作结果未确认」。 */
  function readLedgerWithRetry() {
    var delays = state.ledgerRetryDelays || [];
    var attempt = 0;
    function run() {
      state.ledgerReads.n++;
      return readLedgerOnce().catch(function (e) {
        if (attempt < delays.length && isTimeoutErr(e)) {
          state.ledgerReads.retries++;
          attempt++;
          return new Promise(function (res) { setTimeout(res, delays[attempt - 1]); }).then(run);
        }
        throw e;
      });
    }
    return run();
  }

  function renderLedger(force) {
    var list = q('#zfB76LedgerList');
    if (!list) return;
    if (state.ledgerBusy) {
      state.ledgerWant = (state.ledgerWant === 'force' || force) ? 'force' : (state.ledgerWant || true);
      return;
    }
    /* BUG-320 批413 补丁②：TTL 节流——非强制读取距上次成功读取 5s 内直接跳过，
       把 MO 风暴的读扇出从「每 RTT 一条」压到「每 5s 至多一条」；
       busy 守卫（上一道闸）继续兜住在途窗口内的并发合并。 */
    if (!force && Date.now() - (state.ledgerAt || 0) < LEDGER_FRESH_MS) return;
    state.ledgerBusy = true;
    var settle = function () {
      state.ledgerBusy = false;
      var want = state.ledgerWant;
      state.ledgerWant = null;
      if (want) renderLedger(want === 'force');
    };
    readLedgerWithRetry().then(function (rows) {
      state.ledgerAt = Date.now();   /* BUG-320 批413 补丁②：成功读取打点，TTL 节流基准 */
      rows = (rows && rows.items) || rows || [];
      var keep = [];
      /* BUG-259（批次274）：旧口径按「pid 全历史是否存在过撤回」置灰（批次115 连坐判定）——
         同一条目撤回后再次转出（同 pid 第二笔 pending_convert/pending_material），所有台账行
         永久灰显禁点，二次转出的撤回入口被 UI 吞掉（服务端 fn_pending_reopen 通道本身正常）。
         新口径 = 跟随该 pid 每一笔转出事件的时间轴：只有发生在【这一笔转出之后】的
         reopen/pending_undo 留痕才把这一笔置灰；历史上更早的转出行为不连坐。
         rows 按 created_at desc 遍历，undoAt[pid] 取该 pid 全部撤回留痕的最大时间戳，
         行级判定 undoAt[pid] > 本行转出时间 ⇒ 已撤回。 */
      var undoAt = {};
      rows.forEach(function (r) {
        if (!r) return;
        var act = r.action || '';
        if (act === 'reopen' || act === 'pending_undo') {
          var pid = r.object_id;
          var wts = Date.parse(r.created_at || '');
          if (pid && isFinite(wts) && !(undoAt[pid] > wts)) undoAt[pid] = wts;
          return;
        }
        if (act !== 'pending_convert' && act !== 'pending_material') return;
        keep.push(r);
      });
      var sig = keep.map(function (r) { return r.id + ':' + r.action + ':' + (r.created_at || ''); }).join('|')
        + '#' + Object.keys(undoAt).map(function (k) { return k + ':' + undoAt[k]; }).join(',');
      if (!force && sig === state.ledgerSig) { settle(); return; }
      state.ledgerSig = sig;
      list.innerHTML = '';
      if (!keep.length) {
        var e = document.createElement('p');
        e.className = 'zf-b76-empty';
        e.textContent = '还没有转出记录。把收件箱条目用「出口」转成节点或原始资料后，这里会留下原文与撤回入口。';
        list.appendChild(e);
        settle();
        return;
      }
      keep.forEach(function (r) {
        var det = parseDetail(r.detail);
        /* BUG-259：isDone 判定改时间轴——只有本笔转出之后的撤回留痕才置灰本笔 */
        var rowTs = Date.parse(r.created_at || '');
        var isDone = !!(undoAt[r.object_id] && isFinite(rowTs) && undoAt[r.object_id] > rowTs);
        var row = document.createElement('div');
        row.className = 'zf-b76-lg-row';
        var bd = document.createElement('span');
        bd.className = isDone ? 'badge' : 'badge green';
        bd.textContent = isDone ? '已撤回' : '已处理';
        row.appendChild(bd);
        var main = document.createElement('div');
        main.className = 'zf-b76-lg-main';
        var t1 = document.createElement('div');
        t1.className = 'zf-b76-lg-text';
        t1.textContent = String(det.text || '(原文未留档)');
        main.appendChild(t1);
        var t2 = document.createElement('div');
        t2.className = 'zf-b76-lg-meta';
        var where = '';
        if (r.action === 'pending_material') where = '存为原始资料「' + (det.title || '') + '」';
        else if (det.mode === 'node') where = '新建为节点「' + (det.title || nodeLabel(det.nodeId)) + '」';
        else where = '转为「' + nodeLabel(det.nodeId) + '」的' + (det.title || '补充内容');
        t2.textContent = where + ' · ' + (r.created_at ? String(r.created_at).slice(0, 16).replace('T', ' ') : '');
        main.appendChild(t2);
        row.appendChild(main);
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-sm';
        if (isDone) {
          /* 批次115：已撤回的行禁点——撤回结果在台账留痕可见，杜绝二次撤回误报 */
          b.disabled = true;
          b.textContent = '已撤回';
        } else {
          b.setAttribute('data-b76-act', 'undo');
          b.setAttribute('data-b76-pid', r.object_id || '');
          b.setAttribute('data-b76-mode', det.mode || '');
          b.setAttribute('data-b76-node', det.nodeId || '');
          b.setAttribute('data-b76-block', det.blockId || '');
          b.setAttribute('data-b76-material', det.materialId || '');
          b.textContent = '撤回';
        }
        row.appendChild(b);
        list.appendChild(row);
      });
      settle();
    }).catch(function (e) {
      /* BUG-320：纯读路径的失败文案不得借用写路径「本次操作结果未确认」口径 */
      state.ledgerReads.fails++;
      if (isTimeoutErr(e)) {
        var recent = Date.now() - (state.lastOpOkAt || 0) < 90000;
        setText(list, recent
          ? '台账刷新失败（网络超时）：操作本身已成功，稍后点「刷新」即可看到最新记录'
          : '台账读取超时（网络未响应）：点「刷新」重试即可；台账只是展示，不影响已保存的数据');
      } else {
        setText(list, '转出记录读取失败：' + errText(e));
      }
      settle();
    });
  }

  /* 批次115：撤回 toast 以库侧返回体为唯一权威（修复 QA 缺陷②「成功报失败」）。
     rolledBack 是 SQL #40 包装函数追加的回滚结果；旧库（无此键）走既有分步链。 */
  function undoToast(mode, rolled) {
    if (mode === 'material' || (rolled && rolled.mode === 'material')) {
      return '已撤回：条目回到收件箱（资料副本仍在资料库，库侧无删除接口）';
    }
    if (!rolled) return '已撤回：新建内容已撤销，条目回到收件箱';
    if (rolled.node === 'rolledBack') return '已撤回：新建节点已送入回收站，条目回到收件箱';
    if (rolled.node === 'alreadyGone') return '已撤回：条目回到收件箱（节点此前已在回收站）';
    if (rolled.block === 'rolledBack') return '已撤回：补充内容已撤销进回收站，条目回到收件箱';
    if (rolled.block === 'alreadyGone') return '已撤回：条目回到收件箱（补充内容此前已不在）';
    return '已撤回：条目回到收件箱（未找到可撤销的转出内容）';
  }

  function doUndo(btn) {
    var pid = btn.getAttribute('data-b76-pid');
    var mode = btn.getAttribute('data-b76-mode');
    var nodeId = btn.getAttribute('data-b76-node');
    var blockId = btn.getAttribute('data-b76-block');
    var materialId = btn.getAttribute('data-b76-material');
    if (!pid) { toast('这条记录缺少条目标识'); return; }
    btn.disabled = true;
    /* 顺序很重要：先让条目回到收件箱（fn_pending_reopen），再撤掉已建的内容。
       反过来的话，一旦 reopen 失败（权限 / 条目不存在），已建的节点或区块已经被删掉，
       会留下「内容没了、条目也没回来」的悬挂态。
       批次115：返回体逐字段判定——alreadyPending（二次撤回）直接给准确提示并停手，
       不再误伤已回收节点；SQL #40 执行后库侧已同事务回滚（rolledBack），
       前端不再分步调用，原子性由库保证。 */
    var reopened = false;
    var rolled = null;
    API().call('fn_pending_reopen', { p_id: pid })
      .then(function (res) {
        if (res && res.alreadyPending) {
          var done = { __b76Handled: true };
          state.lastOpOkAt = Date.now();   /* BUG-320：条目确实已在收件箱——诉求已达成，算「操作已成功」 */
          state.ledgerAt = 0;   /* 批413 补丁②：清零让随后 sync 读到新账 */
          toast('该条目此前已撤回，已在收件箱');
          state.ledgerSig = '';
          api().refresh();
          throw done;
        }
        if (res && res.reopened === false) {
          throw new Error('库侧未确认撤回（条目状态异常）');
        }
        reopened = true;
        rolled = (res && res.rolledBack) || null;
        var p = Promise.resolve();
        if (!rolled) {
          /* SQL #40 未执行的旧库：保持既有分步回滚链（原子性缺口由 SQL #40 根治） */
          if (mode === 'block' && blockId) {
            p = p.then(function () { return API().blockDelete(blockId); });
          } else if (mode === 'node' && nodeId) {
            p = p.then(function () { return API().trashNode(nodeId); });
          }
        }
        return p;
      })
      .then(function () {
        return API().call('fn_event_add', {
          p_action: 'pending_undo', p_object: 'pending', p_id: pid,
          p_detail: { mode: mode, nodeId: nodeId, blockId: blockId, materialId: materialId,
                      rolledBack: rolled, at: new Date().toISOString() }
        });
      })
      .then(function () {
        state.lastOpOkAt = Date.now();   /* BUG-320：撤回已成功——台账随后刷新失败时文案按「操作已成功」口径 */
        state.ledgerAt = 0;   /* 批413 补丁②：清零让随后 sync 读到新账 */
        toast(undoToast(mode, rolled));
        state.ledgerSig = '';
        return api().refresh();
      })
      .catch(function (e) {
        if (e && e.__b76Handled) return;
        btn.disabled = false;
        state.lastOpOkAt = reopened ? Date.now() : state.lastOpOkAt;   /* BUG-320：reopen 已成功=条目已回箱，按「操作已成功」口径 */
        state.ledgerAt = 0;   /* 批413 补丁②：撤销半程失败也清零——批次115 失败也刷新，条目真实去处须立即可见 */
        toast(reopened
          ? '条目已回到收件箱，但新建内容撤销失败：' + errText(e)
          : '撤回失败：' + errText(e));
        /* 批次115：失败也刷新——让条目真实去处（回箱/台账标记）立即可见，
           不再靠用户猜（QA 缺陷②「条目去向不可见」）。 */
        state.ledgerSig = '';
        api().refresh();
      });
  }

  /* ---------- B · M9-F03 仅存为原始资料（导入页 / 录入框入口） ---------- */
  function deriveTitle(text, fallback) {
    var lines = String(text || '').split('\n');
    for (var i = 0; i < lines.length; i++) {
      var t = lines[i].replace(/^#+\s*/, '').trim();
      if (t) return t.slice(0, 60);
    }
    return fallback || '原始资料';
  }

  function ensureRawButtons() {
    /* 导入页：整篇入库面板加「把导入框内容整篇存为原始资料」 */
    var whole = q('#zfMatWhole');
    if (whole && !whole.getAttribute('data-b76-raw')) {
      whole.setAttribute('data-b76-raw', '1');
      var foot = q('.zf-mat-whole-foot', whole);
      var wrap = document.createElement('div');
      wrap.className = 'zf-b76-rawbox';
      wrap.innerHTML = '<div class="zf-b76-exit-h"><b>仅存为原始资料（M9-F03）</b>' +
        '<span>不解析、不拆节点：整篇进资料库，资料库 +1、节点数不变，之后可在资料血缘里再拆解。</span></div>' +
        '<div class="zf-b76-actions">' +
        '<button type="button" class="btn btn-sm" data-b76-act="raw-import">把导入框内容整篇存为原始资料</button>' +
        '<button type="button" class="btn btn-sm" data-b76-act="raw-goto-lib">去资料库拆解</button>' +
        '</div>';
      if (foot && foot.parentNode) foot.parentNode.insertBefore(wrap, foot.nextSibling);
      else whole.appendChild(wrap);
    }
    /* 收件箱录入框：加「只存为原始资料」 */
    var add = q('#addInboxBtn');
    if (add && add.parentNode && !add.parentNode.getAttribute('data-b76-raw')) {
      add.parentNode.setAttribute('data-b76-raw', '1');
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-sm';
      b.setAttribute('data-b76-act', 'raw-inbox');
      b.textContent = '只存为原始资料';
      b.title = '不解析、不拆节点：整篇进资料库（资料库 +1、节点数不变）';
      add.parentNode.insertBefore(b, add);
    }
  }

  function rawModalHtml(title, body, sensitive, note) {
    return '<div class="zf-b76-exit alt"><div class="zf-b76-exit-h"><b>仅存为原始资料（M9-F03）</b>' +
      '<span>' + esc(note || '不解析、不拆节点：整篇进资料库，资料库 +1、节点数不变；之后可在资料血缘里再拆解。') + '</span></div>' +
      '<div class="zf-b76-row"><label>资料标题</label><input id="zfB76RawTitle" type="text" maxlength="120" value="' + esc(title) + '" /></div>' +
      '<div class="zf-b76-row"><label>正文</label><textarea id="zfB76RawBody" rows="8">' + esc(body) + '</textarea></div>' +
      '<div class="zf-b76-row"><label>标签</label><input id="zfB76RawTags" type="text" maxlength="200" list="zfB364TagList" placeholder="可选，逗号/空格分隔，可多个；入库后也可在资料库补挂" /></div>' +
      '<div class="zf-b76-row"><label>敏感</label><label class="zf-b76-inline"><input type="checkbox" id="zfB76RawSensitive"' + (sensitive ? ' checked' : '') + ' /> 含敏感内容（导出按占位过滤）</label></div>' +
      '<div class="zf-b76-actions"><button type="button" class="btn btn-sm" data-b76-act="raw-cancel">取消</button>' +
      '<button type="button" class="btn btn-sm btn-primary" data-b76-act="raw-save">只存为原始资料</button></div></div>';
  }

  function openRawModal(title, body, sensitive, note) {
    U.openModal('zfB76Raw', '只存为原始资料（不解析）', rawModalHtml(title, body, sensitive, note));
  }

  function doRawSave(btn) {
    var title = String(val('#zfB76RawTitle') || '').trim();
    var body = val('#zfB76RawBody');
    var sensEl = q('#zfB76RawSensitive');
    var tagsEl = q('#zfB76RawTags');   /* 批364（M8-F04①）：标签随行——空=旧 payload 逐位不变 */
    if (!title) { toast('先写资料标题'); return; }
    btn.disabled = true;
    var before = ((api().D && api().D.materials) || []).length;
    API().materialAdd(title, body, !!(sensEl && sensEl.checked), 'doc', tagsEl ? tagsEl.value : '').then(function (r) {
      if (r && r.__b364TagsDropped) toast('资料已入库；标签未保存（数据库脚本 #50 未执行）');
      U.close('zfB76Raw');
      toast('已整篇进资料库：资料库 ' + before + ' → ' + (before + 1) + ' 条，节点数不变（不解析）');
      return api().refresh();
    }).catch(function (e) {
      btn.disabled = false;
      toast(isMissingFn(e) ? '整篇入库接口不可用（数据库脚本未执行），本次未写入' : ('整篇入库失败：' + errText(e)));
    });
  }

  function gotoLibrary() {
    try { api().nav('inbox'); } catch (e) { console.error(e); }
    setTimeout(function () {
      var rv = q('#resourceView'), iv = q('#inboxView');
      if (!rv) return;
      /* 与宿主切换到资料库时的结果一致（index.html:1560）：资料库显示、收件箱隐藏、
         按钮文案同步成「返回收件箱」。不额外 click，避免和宿主处理器打架。 */
      rv.hidden = false;
      if (iv) iv.hidden = true;
      var lbl = q('#resourceTabBtn span');
      if (lbl) lbl.textContent = '返回收件箱';
      if (rv.scrollIntoView) { try { rv.scrollIntoView(); } catch (e) {} }
    }, 120);
  }

/* ================= C · M9-F07 预览期微调 ================= */
  function sourceText() { var el = q('#importText'); return el ? String(el.value == null ? '' : el.value) : ''; }
  function setSourceText(t) { var el = q('#importText'); if (el) el.value = t; }
  function parseHeadingTitle(raw) {
    var t = String(raw == null ? '' : raw).trim();
    var m = t.match(/^(\d+(?:\.\d+)*)(?:[.、,，]|\s)+([\s\S]*)$/);
    if (m && m[2].trim()) return { number: m[1], title: m[2].trim() };
    return { number: null, title: t };
  }
  function splitKey(key) {
    var i = String(key).indexOf('|');
    if (i < 0) return { num: '', title: String(key) };
    return { num: key.slice(0, i), title: key.slice(i + 1) };
  }
  function rowKey(tr) {
    var td = tr ? tr.querySelector('td') : null;
    var txt = td ? String(td.textContent || '').trim() : '';
    txt = txt.replace(/（(新建|更新)）\s*$/, '');
    var m = txt.match(/^(\d+(?:\.\d+)*)\s+([\s\S]*)$/);
    if (m) return m[1] + '|' + m[2].trim();
    return '|' + txt;
  }
  function headingIndex(lines, key) {
    var k = splitKey(key), idx = -1, i;
    for (i = 0; i < lines.length; i++) {
      var m = lines[i].match(/^\s*(#+)\s*(.*)$/);
      if (!m) continue;
      var p = parseHeadingTitle(m[2]);
      if (k.num && p.number === k.num && p.title === k.title) { idx = i; break; }
    }
    if (idx < 0 && k.num) {
      for (i = 0; i < lines.length; i++) {
        var m2 = lines[i].match(/^\s*(#+)\s*(.*)$/);
        if (!m2) continue;
        if (parseHeadingTitle(m2[2]).number === k.num) { idx = i; break; }
      }
    }
    if (idx < 0) {
      for (i = 0; i < lines.length; i++) {
        var m3 = lines[i].match(/^\s*(#+)\s*(.*)$/);
        if (!m3) continue;
        var p3 = parseHeadingTitle(m3[2]);
        if (!k.num && p3.title === k.title) { idx = i; break; }
      }
    }
    return idx;
  }
  function snapshotOrig() {
    if (state.origText == null) state.origText = sourceText();
  }
  function reparse() {
    var b = q('#parseImportBtn');
    if (!b) { toast('找不到「生成导入预览」按钮'); return; }
    try { b.click(); } catch (e) { console.error(e); }
  }
  function logAdj(kind, key, label) {
    state.adjLog = state.adjLog.filter(function (x) { return !(x.kind === kind && x.key === key); });
    state.adjLog.push({ kind: kind, key: key, label: label || '' });
  }
  function fire(el) {
    try { el.dispatchEvent(new Event('change', { bubbles: true })); }
    catch (e) { try { el.dispatchEvent(new Event('change')); } catch (e2) {} }
  }
  function applyAdj() {
    if (state.applying) return;
    state.applying = true;
    try {
      qa('#zfPlanEditor tr[data-zf-plan-row]').forEach(function (tr) {
        var i = tr.getAttribute('data-zf-plan-row');
        var a = state.adj[rowKey(tr)];
        if (!a) return;
        if (a.parentId != null) {
          var sp = q('[data-zf-plan-parent="' + i + '"]');
          if (sp && sp.value !== a.parentId) { sp.value = a.parentId; fire(sp); }
        }
        if (a.strategy) {
          var ss = q('[data-zf-plan-strategy="' + i + '"]');
          if (ss && ss.value !== a.strategy) { ss.value = a.strategy; fire(ss); }
        }
        if (a.toInbox != null) {
          var cb = q('[data-zf-plan-inbox="' + i + '"]');
          if (cb && cb.checked !== a.toInbox) { cb.checked = a.toInbox; fire(cb); }
        }
      });
    } catch (e) { console.error(e); }
    finally { state.applying = false; }
  }
  function readMetrics() {
    var m = qa('#importPreview .preview-metric strong');
    var out = { cre: m[0] ? m[0].textContent : '—', upd: m[1] ? m[1].textContent : '—', rel: m[2] ? m[2].textContent : '—', unrec: m[3] ? m[3].textContent : '—' };
    var c = q('#zfConflictMetric strong');
    out.conf = c ? c.textContent : '0';
    var se = q('#zfSideEffectList');
    var inboxN = '0';
    if (se) {
      qa('[data-zf-side-effect]', se).forEach(function (el) {
        var mm = String(el.textContent || '').match(/(\d+)\s*行不写入节点/);
        if (mm) inboxN = mm[1];
      });
    }
    out.inbox = inboxN;
    return out;
  }
  function metricsText(m) {
    return '新建 ' + m.cre + ' / 更新 ' + m.upd + ' / 冲突 ' + m.conf + ' / 未识别 ' + m.unrec + ' / 改判入箱 ' + m.inbox + ' 行';
  }
  function ensureAdjustPanel() {
    var host = q('#importPreview');
    if (!host) return null;
    var box = q('#zfB76Adjust');
    if (box) return box;
    box = document.createElement('div');
    box.id = 'zfB76Adjust';
    box.className = 'panel';
    box.setAttribute('data-b76-adjust', '1');
    var editor = q('#zfPlanEditor', host);
    if (editor && editor.parentNode) editor.parentNode.insertBefore(box, editor.nextSibling);
    else host.appendChild(box);
    return box;
  }
  function adjSummaryHtml() {
    var n = { rename: 0, drop: 0, parent: 0, strategy: 0, inbox: 0 };
    state.adjLog.forEach(function (x) {
      if (x.kind === '改名') n.rename++;
      else if (x.kind === '剔除') n.drop++;
      else if (x.kind === '改归属') n.parent++;
      else if (x.kind === '例外策略') n.strategy++;
      else if (x.kind === '改判入箱') n.inbox++;
    });
    var total = n.rename + n.drop + n.parent + n.strategy + n.inbox;
    return '<span class="zf-b76-sum" id="zfB76Sum">本次微调：改名 ' + n.rename + ' · 剔除 ' + n.drop + ' · 改归属 ' + n.parent +
      ' · 例外策略 ' + n.strategy + ' · 改判入箱 ' + n.inbox + (total ? '' : '（还没微调）') + '</span>';
  }
  function diagHtml(parsed, txt) {
    var out = '<div class="zf-b76-diag">';
    out += '<p><b>逐条预览 0 行</b>：本次没有可写入的节点行。下面是解析器实际看到的东西。</p>';
    if (!txt.trim()) {
      out += '<p>粘贴框是空的 —— 先把整理稿粘进去再点「生成导入预览」。</p></div>';
      return out;
    }
    if (parsed) {
      out += '<p>解析结果：识别节点 <b>' + (parsed.nodes ? parsed.nodes.length : 0) + '</b> 个 · 模块 ' +
        (parsed.modules ? parsed.modules.length : 0) + ' 个 · 未识别段落 <b>' + (parsed.unrecognized ? parsed.unrecognized.length : 0) + '</b> 段。</p>';
      if (parsed.unrecognized && parsed.unrecognized.length) {
        out += '<ul class="zf-b76-unrec">';
        parsed.unrecognized.slice(0, 8).forEach(function (u) {
          out += '<li>第 ' + (u.line || '?') + ' 行 · ' + esc(u.reason || '未归属') + '：' + esc(String(u.text || '').slice(0, 40)) + '</li>';
        });
        out += '</ul>';
        if (parsed.unrecognized.length > 8) out += '<p class="zf-b76-note">其余 ' + (parsed.unrecognized.length - 8) + ' 段未列出。</p>';
      }
      if (!parsed.nodes || !parsed.nodes.length) {
        out += '<p>多半是整理稿里的节点行没写成 <code>#</code> 标题（解析器只认 <code>#</code> 标题当节点）。</p>' +
          '<div class="zf-b76-actions"><button type="button" class="btn btn-sm btn-primary" data-b76-act="fix-headings">把带编号的行补成 # 标题</button>' +
          '<button type="button" class="btn btn-sm" data-b76-act="fix-cancel">不用了</button></div>';
      }
    } else {
      out += '<p>解析器未就绪，无法给出诊断。</p>';
    }
    out += '</div>';
    return out;
  }
  function renderAdjust() {
    var box = ensureAdjustPanel();
    if (!box) return;
    var rows = qa('#zfPlanEditor tr[data-zf-plan-row]');
    var sigParts = rows.map(function (tr) {
      var i = tr.getAttribute('data-zf-plan-row');
      var sp = q('[data-zf-plan-parent="' + i + '"]');
      var ss = q('[data-zf-plan-strategy="' + i + '"]');
      var cb = q('[data-zf-plan-inbox="' + i + '"]');
      return rowKey(tr) + '#' + (sp ? sp.value : '') + '#' + (ss ? ss.value : '') + '#' + (cb && cb.checked ? '1' : '0');
    });
    var sig = sigParts.join('||');
    if (sig === state.adjustSig && box.getAttribute('data-b76-filled')) return;
    state.adjustSig = sig;
    box.setAttribute('data-b76-filled', '1');
    box.innerHTML = '';
    var head = document.createElement('div');
    head.className = 'section-head';
    head.innerHTML = '<div class="section-title"><h3>预览期微调（M9-F07）</h3>' +
      '<small>改名 / 剔除改的是原文行，改完自动重出预览；改归属 / 例外策略 / 改判入箱改的是逐条预览里那一行，只动所指那一条。</small></div>' +
      '<div class="zf-b76-sumwrap">' + adjSummaryHtml() +
      '<button type="button" class="btn btn-sm" data-b76-act="adj-revert">还原本次微调</button></div>';
    box.appendChild(head);
    var body = document.createElement('div');
    body.className = 'zf-b76-adjust-body';
    if (!rows.length) {
      var P = window.TemplateParser || window.Parser;
      var parsed = (P && P.parseTemplate) ? P.parseTemplate(sourceText(), {}) : null;
      body.innerHTML = diagHtml(parsed, sourceText());
    } else {
      var tbl = document.createElement('table');
      tbl.className = 'zf-b76-tbl';
      var hr = document.createElement('tr');
      ['节点', '改名', '剔除', '改归属', '例外策略', '改判入箱'].forEach(function (t) {
        var th = document.createElement('th');
        th.textContent = t;
        hr.appendChild(th);
      });
      tbl.appendChild(hr);
      rows.forEach(function (tr) {
        var i = tr.getAttribute('data-zf-plan-row');
        var key = rowKey(tr);
        var td0 = document.createElement('td');
        td0.textContent = key.split('|')[1] || key;
        var myTr = document.createElement('tr');
        myTr.appendChild(td0);
        var td1 = document.createElement('td');
        var inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'zf-b76-rename';
        inp.setAttribute('data-b76-key', key);
        inp.setAttribute('data-b76-row', i);
        inp.setAttribute('aria-label', '新标题');
        inp.placeholder = '新标题';
        td1.appendChild(inp);
        var rb = document.createElement('button');
        rb.type = 'button';
        rb.className = 'btn btn-sm';
        rb.setAttribute('data-b76-act', 'rename');
        rb.setAttribute('data-b76-key', key);
        rb.setAttribute('data-b76-row', i);
        rb.textContent = '改名';
        td1.appendChild(rb);
        myTr.appendChild(td1);
        var td2 = document.createElement('td');
        var db = document.createElement('button');
        db.type = 'button';
        db.className = 'btn btn-sm';
        db.setAttribute('data-b76-act', 'drop');
        db.setAttribute('data-b76-key', key);
        db.setAttribute('data-b76-row', i);
        db.textContent = '剔除';
        td2.appendChild(db);
        myTr.appendChild(td2);
        var td3 = document.createElement('td');
        var sel = document.createElement('select');
        sel.setAttribute('data-b76-act', 'parent');
        sel.setAttribute('data-b76-key', key);
        sel.setAttribute('data-b76-row', i);
        sel.innerHTML = '<option value="">（保持不变）</option>' + nodeOptionsHtml('');
        td3.appendChild(sel);
        myTr.appendChild(td3);
        var td4 = document.createElement('td');
        var sel2 = document.createElement('select');
        sel2.setAttribute('data-b76-act', 'strategy');
        sel2.setAttribute('data-b76-key', key);
        sel2.setAttribute('data-b76-row', i);
        sel2.innerHTML = '<option value="">（保持不变）</option><option value="append">追加</option><option value="fill">填补</option><option value="replace">替换</option>';
        td4.appendChild(sel2);
        myTr.appendChild(td4);
        var td5 = document.createElement('td');
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.setAttribute('data-b76-act', 'inbox');
        cb.setAttribute('data-b76-key', key);
        cb.setAttribute('data-b76-row', i);
        cb.setAttribute('aria-label', '改判入箱');
        td5.appendChild(cb);
        myTr.appendChild(td5);
        tbl.appendChild(myTr);
      });
      body.appendChild(tbl);
      var met = document.createElement('p');
      met.className = 'zf-b76-note';
      met.id = 'zfB76Metrics';
      met.textContent = '本次预览数字：' + metricsText(readMetrics());
      body.appendChild(met);
    }
    box.appendChild(body);
  }

function doRename(btn) {
    var key = btn.getAttribute('data-b76-key');
    var i = btn.getAttribute('data-b76-row');
    var inp = q('.zf-b76-rename[data-b76-row="' + i + '"]');
    var nt = inp ? String(inp.value || '').trim() : '';
    if (!nt) { toast('先填新标题'); if (inp) inp.focus(); return; }
    var lines = sourceText().split('\n');
    var idx = headingIndex(lines, key);
    if (idx < 0) { toast('没在原文里找到这一行（可能已被剔除）'); return; }
    var m = lines[idx].match(/^(\s*#+)\s*(.*)$/);
    var p = parseHeadingTitle(m[2]);
    snapshotOrig();
    lines[idx] = m[1] + ' ' + (p.number ? p.number + ' ' : '') + nt;
    setSourceText(lines.join('\n'));
    var oldKey = key;
    var parts = splitKey(key);
    var newKey = (parts.num ? parts.num + '|' : '|') + nt;
    if (state.adj[oldKey]) { state.adj[newKey] = state.adj[oldKey]; delete state.adj[oldKey]; }
    logAdj('改名', newKey, nt);
    state.adjustSig = '';
    reparse();
    toast('已改名：' + nt + '（已重新生成预览）');
  }
  function doDrop(btn) {
    var key = btn.getAttribute('data-b76-key');
    var lines = sourceText().split('\n');
    var idx = headingIndex(lines, key);
    if (idx < 0) { toast('没在原文里找到这一行'); return; }
    var hm = lines[idx].match(/^\s*(#+)/);
    var level = hm ? hm[1].length : 1;
    var j = idx + 1;
    for (; j < lines.length; j++) {
      var mm = lines[j].match(/^\s*(#+)/);
      if (mm && mm[1].length <= level) break;
    }
    snapshotOrig();
    lines.splice(idx, j - idx);
    setSourceText(lines.join('\n'));
    delete state.adj[key];
    logAdj('剔除', key, '');
    state.adjustSig = '';
    reparse();
    toast('已剔除这一条（已重新生成预览）');
  }
  function doRevert() {
    if (state.origText == null) { toast('本轮没有可还原的微调'); return; }
    setSourceText(state.origText);
    state.adj = {};
    state.adjLog = [];
    state.origText = null;
    state.adjustSig = '';
    reparse();
    toast('已还原本次微调（原文恢复）');
  }
  function doFixHeadings() {
    var lines = sourceText().split('\n');
    var changed = 0, samples = [];
    var out = lines.map(function (ln) {
      if (/^\s*#+/.test(ln)) return ln;
      if (/^\s*\[/.test(ln)) return ln;
      var t = ln.trim();
      if (!t) return ln;
      var m = t.match(/^(\d+(?:\.\d+)*)(?:[.、,，]|\s+)(\S.*)$/);
      if (!m) return ln;
      var segs = m[1].split('.').length;
      var hashes = segs <= 1 ? '#' : new Array(segs + 2).join('#');
      changed++;
      if (samples.length < 5) samples.push(t.slice(0, 40) + '  →  ' + hashes + ' ' + m[1] + ' ' + m[2].trim().slice(0, 30));
      return hashes + ' ' + m[1] + ' ' + m[2].trim();
    });
    if (!changed) { toast('没有找到「带编号但没写成标题」的行'); return; }
    snapshotOrig();
    setSourceText(out.join('\n'));
    state.adjustSig = '';
    reparse();
    toast('已把 ' + changed + ' 行补成 # 标题（示例：' + samples[0] + '）');
  }
  function captureAdjChange(e) {
    var t = e.target;
    if (!t || !t.getAttribute) return;
    var attr = null;
    if (t.getAttribute('data-zf-plan-parent')) attr = 'parent';
    else if (t.getAttribute('data-zf-plan-strategy')) attr = 'strategy';
    else if (t.getAttribute('data-zf-plan-inbox')) attr = 'inbox';
    if (!attr || state.applying) return;
    var i = t.getAttribute('data-zf-plan-' + attr);
    var tr = q('#zfPlanEditor tr[data-zf-plan-row="' + i + '"]');
    if (!tr) return;
    var key = rowKey(tr);
    var a = state.adj[key] || (state.adj[key] = {});
    if (attr === 'parent') { a.parentId = t.value || null; logAdj('改归属', key, t.value ? nodeLabel(t.value) : '模块根'); }
    else if (attr === 'strategy') { a.strategy = t.value; logAdj('例外策略', key, t.value); }
    else { a.toInbox = !!t.checked; logAdj('改判入箱', key, t.checked ? '是' : '否'); }
    var s = q('#zfB76Sum');
    if (s) s.outerHTML = adjSummaryHtml();
    var met = q('#zfB76Metrics');
    if (met) met.textContent = '本次预览数字：' + metricsText(readMetrics());
  }

  /* ================= D · M8-F07 残项：资料改动时提示影响节点数 ================= */
  function matStats(mid) {
    return API().materialStats().then(function (rows) {
      rows = (rows && rows.items) || rows || [];
      for (var i = 0; i < rows.length; i++) {
        if (rows[i] && String(rows[i].material_id) === String(mid)) return rows[i];
      }
      return null;
    });
  }
  function impactText(st) {
    if (!st) return '影响节点数待补（计数视图不可读）';
    var d = Number(st.derived_count) || 0, r = Number(st.reference_count) || 0;
    var t = st.node_count != null ? (Number(st.node_count) || 0) : (d + r);
    return '影响 ' + t + ' 个节点（拆出 ' + d + ' · 引用 ' + r + '）';
  }
  function askImpact(el, sel) {
    var mid = el.getAttribute('data-zf-mat-link') || el.getAttribute('data-zf-mat-split') ||
      el.getAttribute('data-zf-mat-split-force') || el.getAttribute('data-zf-mat-unlink') || '';
    var kind = 'unlink';
    if (el.hasAttribute('data-zf-mat-link')) kind = 'link';
    else if (el.hasAttribute('data-zf-mat-split') || el.hasAttribute('data-zf-mat-split-force')) kind = 'split';
    var m = matById(mid);
    state.impactSel = sel;
    state.impactEl = el;
    matStats(mid).then(function (st) {
      var body = '<div class="zf-b76-impact">' +
        '<p>资料：<b>' + esc(m ? m.title : mid) + '</b></p>' +
        '<p>' + esc(impactText(st)) + '</p>' +
        '<p class="zf-b76-note">' + (kind === 'unlink'
          ? '解绑 1 个节点后，这份资料的关联节点数减 1；其余节点不受影响。'
          : '这次改动会写进上面的节点关联；改动后计数随之变化，已写进节点的正文不会被自动改写。') + '</p>' +
        '<div class="zf-b76-actions">' +
        '<button type="button" class="btn btn-sm" data-b76-act="impact-cancel">取消</button>' +
        '<button type="button" class="btn btn-sm btn-primary" data-b76-act="impact-ok">确认改动</button></div></div>';
      U.openModal('zfB76Impact', '改动前先看影响范围', body);
    }).catch(function () {
      state.bypass = true;
      try { el.click(); } finally { state.bypass = false; }
    });
  }
  function doImpactOk() {
    var sel = state.impactSel;
    U.close('zfB76Impact');
    if (!sel) return;
    var el = q(sel);
    if (!el) { toast('这个改动入口已经不在页面上了，请重新打开资料血缘'); return; }
    state.bypass = true;
    try { el.click(); } finally { state.bypass = false; }
  }
  function ensureMatEditButtons() {
    qa('#resourceView .resource-card').forEach(function (el) {
      var meta = el.querySelector('.zf-mat-meta');
      if (!meta) return;
      if (meta.querySelector('[data-b76-act="mat-edit"]')) return;
      var cnt = meta.querySelector('.zf-mat-count');
      var mid = cnt ? cnt.getAttribute('data-zf-mat-count') : '';
      if (!mid) return;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'text-link';
      b.setAttribute('data-b76-act', 'mat-edit');
      b.setAttribute('data-b76-mid', mid);
      b.textContent = '编辑资料';
      b.title = '编辑保存前先看这份资料影响多少节点';
      meta.appendChild(b);
    });
  }
  function openMatEdit(mid) {
    var m = matById(mid);
    if (!m) { toast('找不到这份资料'); return; }
    matStats(mid).then(function (st) {
      var body = '<div class="zf-b76-impact"><p>这份资料 <b>' + esc(m.title) + '</b> 当前 ' + esc(impactText(st)) + '。</p>' +
        '<p class="zf-b76-note">正文改完，上面这些节点的引用关系保留，但节点里已经摘录的旧正文不会自动更新 —— 需要同步时到节点页手动改。</p></div>' +
        '<div class="zf-b76-row"><label>资料标题</label><input id="zfB76MatEditTitle" type="text" maxlength="120" value="' + esc(m.title || '') + '" /></div>' +
        '<div class="zf-b76-row"><label>正文</label><textarea id="zfB76MatEditBody" rows="8">' +
        (m.is_sensitive ? '' : esc(m.body || '')) + '</textarea></div>' +
        (m.is_sensitive ? '<div class="zf-b76-actions"><button type="button" class="btn btn-sm" data-b76-act="mat-reveal" data-b76-mid="' + esc(mid) + '">查看正文（会留痕）</button></div>' : '') +
        '<p class="zf-b76-note" id="zfB76MatEditNote">' + (m.is_sensitive ? '敏感资料正文默认遮挡，需先点「查看正文」揭示。' : '') + '</p>' +
        '<div class="zf-b76-actions"><button type="button" class="btn btn-sm" data-b76-act="impact-cancel">取消</button>' +
        '<button type="button" class="btn btn-sm btn-primary" data-b76-act="mat-save" data-b76-mid="' + esc(mid) + '">保存</button></div>';
      U.openModal('zfB76MatEdit', '编辑资料（改动前先看影响范围）', body);
    }).catch(function (e) { toast('读不到资料计数：' + errText(e)); });
  }
  function doMatReveal(btn) {
    var mid = btn.getAttribute('data-b76-mid');
    API().revealMaterial(mid).then(function (r) {
      var body = (r && (r.body || r.content)) || '';
      var ta = q('#zfB76MatEditBody');
      if (ta) ta.value = body;
      var n = q('#zfB76MatEditNote');
      setText(n, '已揭示正文（这次揭示已留痕）。');
    }).catch(function (e) { toast('揭示失败：' + errText(e)); });
  }
  function doMatSave(btn) {
    var mid = btn.getAttribute('data-b76-mid');
    var title = String(val('#zfB76MatEditTitle') || '').trim();
    var body = val('#zfB76MatEditBody');
    if (!title) { toast('标题不能为空'); return; }
    btn.disabled = true;
    API().call('fn_material_update', { p_id: mid, p_title: title, p_body: body }).then(function () {
      U.close('zfB76MatEdit');
      toast('资料已更新（影响节点数见保存前提示）');
      return api().refresh();
    }).catch(function (e) {
      btn.disabled = false;
      if (isMissingFn(e)) {
        toast('资料编辑接口未就绪（数据库脚本未执行），本次未写入');
        setText(q('#zfB76MatEditNote'), '缺 fn_material_update（库侧未执行）：本次未写入，标题与正文保持原样；影响节点数已按血缘口径显示。');
      } else {
        toast('资料保存失败：' + errText(e));
      }
    });
  }

function applyRowAdj(act, el) {
    var i = el.getAttribute('data-b76-row');
    var key = el.getAttribute('data-b76-key');
    var a = state.adj[key] || (state.adj[key] = {});
    if (act === 'parent') {
      var sp = q('[data-zf-plan-parent="' + i + '"]');
      if (sp) { sp.value = el.value || ''; fire(sp); }
      a.parentId = el.value || null;
      logAdj('改归属', key, el.value ? nodeLabel(el.value) : '模块根');
    } else if (act === 'strategy') {
      var ss = q('[data-zf-plan-strategy="' + i + '"]');
      if (ss) { ss.value = el.value; fire(ss); }
      a.strategy = el.value || null;
      logAdj('例外策略', key, el.value || '');
    } else {
      var cb = q('[data-zf-plan-inbox="' + i + '"]');
      if (cb) { cb.checked = !!el.checked; fire(cb); }
      a.toInbox = !!el.checked;
      logAdj('改判入箱', key, el.checked ? '是' : '否');
    }
    var s = q('#zfB76Sum');
    if (s) s.outerHTML = adjSummaryHtml();
    var met = q('#zfB76Metrics');
    if (met) met.textContent = '本次预览数字：' + metricsText(readMetrics());
  }
  function ensureResourceTab() {
    /* 宿主 index.html:1560 已自带 #resourceTabBtn 的「收件箱 <-> 资料库」切换。
       本批绝不重复绑定 click —— 两个处理器会互相抵消（点了像没反应）。
       这里只同步 aria 状态，切换一律交给宿主。 */
    var btn = q('#resourceTabBtn');
    if (!btn) return;
    var rv = q('#resourceView');
    var showing = !!(rv && !rv.hidden);
    btn.setAttribute('aria-expanded', showing ? 'true' : 'false');
    btn.setAttribute('aria-pressed', showing ? 'true' : 'false');
  }

  /* ---------- 样式（只注入一次） ---------- */
  function injectStyles() {
    U.style('zfmod-b76-style',
      '.zf-b76-exit{border:1px solid var(--line,#e5e7eb);border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:9px;background:var(--surface,#fff)}' +
      '.zf-b76-exit.alt{border-color:var(--blue,#2563eb);background:var(--blue-soft,#eef4ff)}' +
      '.zf-b76-exit-h{display:flex;flex-direction:column;gap:3px}' +
      '.zf-b76-exit-h b{font-size:12.5px;color:var(--text,#111827)}' +
      '.zf-b76-exit-h span{font-size:11.5px;color:var(--muted,#6b7770);line-height:1.6}' +
      '.zf-b76-row{display:flex;gap:8px;align-items:flex-start;flex-wrap:wrap}' +
      '.zf-b76-row>label:first-child{flex:0 0 64px;font-size:11.5px;color:var(--muted,#6b7770);padding-top:7px}' +
      '.zf-b76-row select,.zf-b76-row input[type=text],.zf-b76-row textarea{flex:1 1 180px;min-width:0;padding:6px 9px;font-size:12px;border:1px solid var(--line,#d7ddd8);border-radius:8px;background:var(--surface,#fff);color:var(--text-2,#2f3833)}' +
      '.zf-b76-row textarea{width:100%;font-size:12px;line-height:1.7}' +
      '.zf-b76-inline{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;color:var(--muted,#6b7770);padding-top:7px}' +
      '.zf-b76-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center}' +
      '.zf-b76-note{font-size:11px;color:var(--muted,#6b7770);line-height:1.7;margin:2px 0 0}' +
      '.zf-b76-empty{font-size:12px;color:var(--muted,#6b7770);line-height:1.8;margin:0}' +
      '.zf-b76-ledger{display:flex;flex-direction:column;gap:8px}' +
      '.zf-b76-lg-row{display:flex;gap:10px;align-items:flex-start;border-top:1px solid var(--line,#e5e7eb);padding-top:8px}' +
      '.zf-b76-lg-main{flex:1;min-width:0}' +
      '.zf-b76-lg-text{font-size:12px;color:var(--text-2,#2f3833);line-height:1.6;word-break:break-word}' +
      '.zf-b76-lg-meta{font-size:11px;color:var(--muted,#6b7770);margin-top:3px}' +
      '.zf-b76-sumwrap{display:flex;gap:8px;align-items:center;flex-wrap:wrap}' +
      '.zf-b76-sum{font-size:11.5px;color:var(--muted,#6b7770)}' +
      '.zf-b76-adjust-body{margin-top:8px}' +
      '.zf-b76-tbl{width:100%;border-collapse:collapse;font-size:12px}' +
      '.zf-b76-tbl th{text-align:left;padding:4px 6px;border-bottom:1px solid var(--line,#e5e7eb);color:var(--muted,#6b7770);font-weight:600}' +
      '.zf-b76-tbl td{padding:4px 6px;border-bottom:1px solid var(--line,#e5e7eb);vertical-align:middle}' +
      '.zf-b76-tbl input[type=text]{width:100%;min-width:80px;padding:4px 7px;font-size:12px;border:1px solid var(--line,#d7ddd8);border-radius:7px;background:var(--surface,#fff);color:var(--text-2,#2f3833)}' +
      '.zf-b76-tbl select{padding:4px 6px;font-size:12px;border:1px solid var(--line,#d7ddd8);border-radius:7px;background:var(--surface,#fff);color:var(--text-2,#2f3833);max-width:160px}' +
      '.zf-b76-diag{font-size:12px;color:var(--text-2,#2f3833);line-height:1.8}' +
      '.zf-b76-unrec{margin:6px 0;padding-left:18px;font-size:11.5px;color:var(--muted,#6b7770)}' +
      '.zf-b76-impact{font-size:12.5px;color:var(--text-2,#2f3833);line-height:1.8}' +
      '.zf-b76-rawbox{margin-top:10px;border-top:1px dashed var(--line,#d7ddd8);padding-top:10px;display:flex;flex-direction:column;gap:8px}' +
      '@media(max-width:430px){.zf-b76-row>label:first-child{flex:0 0 100%}.zf-b76-tbl select{max-width:110px}}');
  }

  /* ---------- 同步（宿主重绘后补回本批控件） ---------- */
  var pendingSync = null;
  function schedule() {
    if (pendingSync) return;
    pendingSync = setTimeout(function () { pendingSync = null; sync(); }, 120);
  }
  function sync() {
    try { ensureResourceTab(); } catch (e) { console.error(e); }
    try { injectExitButtons(); } catch (e) { console.error(e); }
    try { ensureRawButtons(); } catch (e) { console.error(e); }
    try { ensureMatEditButtons(); } catch (e) { console.error(e); }
    try { ensureLedger(); renderLedger(false); } catch (e) { console.error(e); }
    /* 改名 / 剔除会触发宿主重出预览，预览重建后宿主的父节点/策略/入箱控件回到默认值；
       这里把本批记下的微调按「编号|标题」回填回对应行 —— 这正是
       「微调只影响所指段落，其余条目策略不变」的落点。 */
    try { applyAdj(); } catch (e) { console.error(e); }
    try { renderAdjust(); } catch (e) { console.error(e); }
  }

  /* ---------- 初始化 ---------- */
  ZM.define('b76', {
    init: function () {
      injectStyles();

      /* 动作派发 */
      U.onAct('b76', function (act, el) {
        try {
          if (act === 'exit') openExit(el.getAttribute('data-b76-pid'));
          else if (act === 'to-block') doToBlock(el);
          else if (act === 'to-node') doToNode(el);
          else if (act === 'to-delete') doToDelete(el);
          else if (act === 'to-material') doToMaterial(el);
          else if (act === 'undo') doUndo(el);
          else if (act === 'ledger-refresh') { state.ledgerAt = 0; renderLedger(true); }
          else if (act === 'raw-import') {
            var txt = sourceText();
            if (!String(txt).trim()) { toast('导入框还是空的'); return; }
            openRawModal(deriveTitle(txt, '原始资料'), txt, false, '把导入框里的整理稿整篇存进资料库：不解析、不拆节点，资料库 +1、节点数不变。');
          }
          else if (act === 'raw-inbox') {
            var t2 = val('#inboxInput');
            if (!String(t2).trim()) { toast('先写点内容'); return; }
            openRawModal(deriveTitle(t2, '原始资料'), t2, false, '把这段原文整篇存进资料库：不解析、不拆节点，资料库 +1、节点数不变。');
          }
          else if (act === 'raw-goto-lib') gotoLibrary();
          else if (act === 'raw-save') doRawSave(el);
          else if (act === 'raw-cancel') U.close('zfB76Raw');
          else if (act === 'rename') doRename(el);
          else if (act === 'drop') doDrop(el);
          else if (act === 'adj-revert') doRevert();
          else if (act === 'fix-headings') doFixHeadings();
          else if (act === 'fix-cancel') { var d = q('#zfB76Adjust .zf-b76-diag'); if (d) d.innerHTML = '<p>已取消自动修正。</p>'; }
          else if (act === 'parent' || act === 'strategy' || act === 'inbox') applyRowAdj(act, el);
          else if (act === 'impact-ok') doImpactOk();
          else if (act === 'impact-cancel') U.close('zfB76Impact');
          else if (act === 'mat-edit') openMatEdit(el.getAttribute('data-b76-mid'));
          else if (act === 'mat-reveal') doMatReveal(el);
          else if (act === 'mat-save') doMatSave(el);
        } catch (err) { console.error('[mod:b76]', err); }
      });

      /* 宿主逐条预览控件的改动 → 记进本批微调表（重出预览后按同一行回填） */
      document.addEventListener('change', function (e) { captureAdjChange(e); }, false);

      /* 资料血缘改动前的影响提示：window 捕获阶段先拦下（早于宿主的 document 捕获） */
      window.addEventListener('click', function (e) {
        if (state.bypass) return;
        var t = e.target;
        if (!t || !t.closest) return;
        var el = t.closest('[data-zf-mat-link],[data-zf-mat-split],[data-zf-mat-split-force],[data-zf-mat-unlink]');
        if (!el) return;
        var sel = null;
        if (el.hasAttribute('data-zf-mat-link')) sel = '[data-zf-mat-link="' + el.getAttribute('data-zf-mat-link') + '"]';
        else if (el.hasAttribute('data-zf-mat-split')) sel = '[data-zf-mat-split="' + el.getAttribute('data-zf-mat-split') + '"]';
        else if (el.hasAttribute('data-zf-mat-split-force')) sel = '[data-zf-mat-split-force="' + el.getAttribute('data-zf-mat-split-force') + '"]';
        else if (el.hasAttribute('data-zf-mat-unlink')) sel = '[data-zf-mat-unlink="' + el.getAttribute('data-zf-mat-unlink') + '"][data-zf-mat-node="' + (el.getAttribute('data-zf-mat-node') || '') + '"]';
        e.stopPropagation();
        e.preventDefault();
        askImpact(el, sel);
      }, true);

      /* 宿主重绘后补控件 */
      var mo = new MutationObserver(function () { schedule(); });
      try {
        mo.observe(document.body, { childList: true, subtree: true });
      } catch (e) { console.error(e); }
      ZM.on('render', function () { schedule(); });
      ZM.on('ready', function () { schedule(); });
      setTimeout(function () { sync(); }, 60);
    }
  });

  /* 冒烟探针（只读） */
  window.ZF_BT76 = {
    version: VER,
    state: state,
    sync: sync,
    openExit: openExit,
    renderLedger: renderLedger,
    renderAdjust: renderAdjust,
    impactText: impactText,
    metricsText: metricsText,
    readMetrics: readMetrics
  };
})();
