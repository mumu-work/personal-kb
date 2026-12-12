/* 知返 · 批次八十七 mod-m6：M6 项目库补完（F02 日期必填 + 字段可增删；F11 反推保链）
   ------------------------------------------------------------------
   模块化纪律：本文件只经 ZF_MOD_FILES 注册（app.js 一行 import），不动 mod-project.js。
   三件事：
   ① F02 两日期必填：包装 window.ZF_API.projectUpsert —— 主表单 / 反推 / 冻结页 legacy
     三个创建入口统一闸门；payload 缺日期时先从打开中的弹窗 DOM 合并，仍缺即 reject
     可读中文错误（错误落入各表单既有错误区 / toast）；起 > 止兜底拦截。
   ② F11 保链：反推弹窗（zfM6ReverseModal）打开时注入「开始/结束日期（必填）」两个
     date 输入——否则日期必填会拦死反推建项目链路；主表单与 legacy 表单补「（必填）」标注。
   ③ F02 字段可增删：详情页「项目档案」分区后注入「自定义字段」分区（列表/新增/改值/
     删除两步确认），写全部走 SQL #29 的 fn_project_field_*（PGRST202/404 探测未就绪 →
     置灰「自定义字段未就绪（SQL #29 待执行）」，点击重探测、SQL 执行后自动激活）。
   F04（落地边界当前值+最近变更）/ F05（数据性质四选一强制）/ F11 两入口与反推带出
   面试问题清单为既有实现（mod-project.js + SQL #17），本模块不重复建设，由冒烟验证。
   ------------------------------------------------------------------ */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) return;
  if (window.ZF_M6X) return;

  /* ---------- 自包含工具（不依赖 mod-core） ---------- */
  function q(sel, root) { return (root || document).querySelector(sel); }
  function qa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function api() { return window.ZF_API; }
  function toast(msg) {
    try { if (window.ZF_UI && window.ZF_UI.toast) window.ZF_UI.toast(msg); } catch (e) { /* 静默 */ }
  }
  function serverMsg(e) {
    if (!e) return '未知错误';
    var m = e.message || String(e);
    if (e.code === 'PGRST202' || e.status === 404) return '接口未就绪（SQL #29 的字段函数尚未生效）';
    if (e.code === '42501' || e.status === 403) return '没有权限（RLS 未放通）';
    return m;
  }
  function fmtDT(v) {
    if (!v) return '';
    var d = new Date(v);
    if (isNaN(d.getTime())) return String(v).slice(0, 16);
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    return (d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
  }

  var M6X = {
    version: 'b87',
    fieldsReady: null,      /* null=未探测 true=就绪 false=未就绪（SQL #29 待执行） */
    _probing: null,
    probe: null, paint: null
  };

  /* ==================== ① F02 两日期必填：projectUpsert 统一闸门 ==================== */
  function readDomDates() {
    /* 按「哪个弹窗正开着」取对应日期输入；空串归 null */
    function gv(sel) { var el = q(sel); var v = el ? String(el.value || '').trim() : ''; return v || null; }
    /* 显隐只看 hidden 属性：.modal-backdrop 是 position:fixed，offsetParent 恒为 null 不能作判据 */
    function visible(el) { return !!(el && !el.hidden); }
    var rv = q('#zfM6ReverseModal');
    if (visible(rv)) return { start: gv('#zfM6RvStart'), end: gv('#zfM6RvEnd') };
    var fm = q('#zfM6FormModal');
    if (visible(fm)) return { start: gv('#zfM6FStart'), end: gv('#zfM6FEnd') };
    var lg = q('#newProjectModal');
    if (visible(lg)) {
      var dates = qa('#newProjectModal input[type="date"]');
      return {
        start: dates[0] && dates[0].value ? dates[0].value : null,
        end: dates[1] && dates[1].value ? dates[1].value : null
      };
    }
    return { start: null, end: null };
  }

  function wrapProjectUpsert() {
    var API = api();
    if (!API || !API.projectUpsert || API.projectUpsert.__zfM6x) return;
    var orig = API.projectUpsert;
    var wrapped = function (p) {
      p = p || {};
      var start = p.start_date || null;
      var end = p.end_date || null;
      if (!start || !end) {
        var dom = readDomDates();
        if (!start && dom.start) { start = dom.start; p.start_date = dom.start; }
        if (!end && dom.end) { end = dom.end; p.end_date = dom.end; }
      }
      if (!start || !end) {
        var e1 = new Error('开始日期与结束日期均为必填（M6-F02）：请补全两个日期后再保存');
        e1.zfM6x = true;
        return Promise.reject(e1);
      }
      if (String(start) > String(end)) {
        var e2 = new Error('起始日期不能晚于结束日期（' + start + ' > ' + end + '）');
        e2.zfM6x = true;
        return Promise.reject(e2);
      }
      return orig(p);
    };
    wrapped.__zfM6x = true;
    wrapped.__zfM6xOrig = orig;
    API.projectUpsert = wrapped;
  }

  /* ==================== ② 弹窗注入：反推日期输入 + 必填标注 ==================== */
  function markRequired(inputSel, fallbackLabel) {
    var el = q(inputSel);
    if (!el) return false;
    var lab = el.closest('label');
    if (!lab) return false;
    var span = q('span', lab);
    if (!span) return false;
    if (span.textContent.indexOf('必填') >= 0) return true;
    span.textContent = (span.textContent || fallbackLabel) + '（必填）';
    return true;
  }

  function injectReverseDates() {
    var rv = q('#zfM6ReverseModal');
    if (!rv || rv.hidden) return;
    var nameEl = q('#zfM6RvName');
    if (!nameEl || q('#zfM6RvStart')) return;
    var nameLab = nameEl.closest('label');
    if (!nameLab) return;
    nameLab.insertAdjacentHTML('afterend',
      '<label class="zf-m6-field"><span>开始日期（必填）</span><input id="zfM6RvStart" type="date"></label>' +
      '<label class="zf-m6-field"><span>结束日期（必填）</span><input id="zfM6RvEnd" type="date"></label>');
  }

  function injectMarks() {
    var fm = q('#zfM6FormModal');
    if (fm && !fm.hidden) {
      markRequired('#zfM6FStart', '开始日期');
      markRequired('#zfM6FEnd', '结束日期');
    }
    var lg = q('#newProjectModal');
    if (lg && !lg.hidden) {
      var dates = qa('#newProjectModal input[type="date"]');
      dates.forEach(function (d, i) {
        var lab = d.closest('label');
        var span = lab ? q('span', lab) : null;
        if (span && span.textContent.indexOf('必填') < 0) {
          span.textContent = (span.textContent || (i === 0 ? '开始日期' : '结束日期')) + '（必填）';
        }
      });
    }
    injectReverseDates();
  }

  /* ==================== ③ F02 字段可增删：详情页自定义字段分区 ==================== */
  function currentProjectId() {
    try {
      if (window.ZF_M6 && window.ZF_M6.view) {
        var v = window.ZF_M6.view();
        if (v && v.kind === 'detail' && v.id) return v.id;
      }
    } catch (e) { /* fallthrough */ }
    var h = String(location.hash || '');
    var m = h.match(/^#project-detail\/(.+)$/);
    return m ? decodeURIComponent(m[1]) : null;
  }

  function probeFields() {
    if (M6X.fieldsReady !== null) return Promise.resolve(M6X.fieldsReady);
    if (M6X._probing) return M6X._probing;
    M6X._probing = api().projectFieldUpsert({}).then(function () {
      M6X.fieldsReady = true; M6X._probing = null; return true;
    }).catch(function (e) {
      /* PGRST202/404 = 函数不存在（SQL #29 未执行）；P0001 参数校验报错 = 函数在岗 */
      M6X.fieldsReady = !(e && (e.code === 'PGRST202' || e.status === 404));
      M6X._probing = null;
      return M6X.fieldsReady;
    });
    return M6X._probing;
  }

  function ensureFieldsSec() {
    var host = q('#zfM6Detail');
    if (!host || !host.firstChild) return;
    if (q('#zfM6xFieldsSec', host)) return;
    var first = q('.zf-m6-sec', host);
    if (!first || !first.parentNode) return;
    var pid = currentProjectId();
    if (!pid) return;
    var sec = document.createElement('div');
    sec.className = 'zf-m6-sec';
    sec.id = 'zfM6xFieldsSec';
    sec.innerHTML = '<h3>自定义字段<span class="zf-m6-badge" id="zfM6xFieldsBadge">读取中</span></h3>' +
      '<div id="zfM6xFieldsBody"><p class="zf-m6-hint">正在读取自定义字段…</p></div>';
    first.parentNode.insertBefore(sec, first.nextSibling);
    paintFields(pid);
  }

  function setErr(msg) {
    var el = q('#zfM6xErr');
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  function paintFields(pid) {
    var body = q('#zfM6xFieldsBody'), badge = q('#zfM6xFieldsBadge');
    if (!body) return;
    probeFields().then(function (ready) {
      if (!ready) {
        if (badge) { badge.textContent = '未就绪'; badge.className = 'zf-m6-badge amber'; }
        body.innerHTML = '<p class="zf-m6-hint">自定义字段未就绪（SQL #29 待执行）。' +
          '执行后 <a href="javascript:void(0)" id="zfM6xReprobe" style="text-decoration:underline">点击重新探测</a> 自动激活。</p>';
        var rp = q('#zfM6xReprobe');
        if (rp) rp.onclick = function () {
          M6X.fieldsReady = null;
          body.innerHTML = '<p class="zf-m6-hint">正在重新探测…</p>';
          paintFields(pid);
        };
        return;
      }
      api().projectFields(pid).then(function (rows) {
        renderRows(pid, rows || []);
      }).catch(function (e) {
        body.innerHTML = '<p class="zf-m6-hint">自定义字段读取失败：' + esc(serverMsg(e)) + '</p>';
      });
    });
  }

  function renderRows(pid, rows) {
    var body = q('#zfM6xFieldsBody'), badge = q('#zfM6xFieldsBadge');
    if (!body) return;
    if (badge) { badge.textContent = rows.length + ' 个'; badge.className = 'zf-m6-badge'; }
    var html = '';
    if (!rows.length) {
      html += '<p class="zf-m6-hint">还没有自定义字段。固定九项之外需要补充的档案信息（如客户方对接人、合同编号、验收口径）可在这里按「名称 + 值」逐条增删。</p>';
    } else {
      rows.forEach(function (r) {
        html += '<div class="zf-m6-item" data-fid="' + esc(r.id) + '">' +
          '<div class="zf-m6-itemmain"><b>' + esc(r.field_key) + '</b>' +
          '<small>' + esc(r.field_value || '（空值）') + (r.updated_at ? ' · 更新于 ' + esc(fmtDT(r.updated_at)) : '') + '</small>' +
          '</div><div class="zf-m6-itemacts">' +
          '<button type="button" class="zf-m6-btn" data-fx-act="edit">改值</button>' +
          '<button type="button" class="zf-m6-btn danger" data-fx-act="del">删除</button>' +
          '</div></div>';
      });
    }
    html += '<div class="zf-m6-acts" style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
      '<input id="zfM6xNewKey" placeholder="字段名称（≤60 字）" maxlength="60" style="flex:1;min-width:140px;min-height:44px">' +
      '<input id="zfM6xNewVal" placeholder="字段值（≤2000 字，可空）" style="flex:2;min-width:180px;min-height:44px">' +
      '<button type="button" class="zf-m6-btn primary" id="zfM6xAddBtn" style="min-height:44px">+ 新增字段</button></div>' +
      '<div class="zf-m6-formerr" id="zfM6xErr" hidden></div>';
    body.innerHTML = html;

    q('#zfM6xAddBtn', body).onclick = function () {
      var key = String(q('#zfM6xNewKey', body).value || '').trim();
      var val = String(q('#zfM6xNewVal', body).value || '');
      setErr('');
      if (!key) { setErr('字段名称必填'); return; }
      this.disabled = true;
      var btn = this;
      api().projectFieldUpsert({ project_id: pid, field_key: key, field_value: val }).then(function () {
        toast('自定义字段已保存');
        paintFields(pid);
      }).catch(function (e) {
        setErr(serverMsg(e));
        btn.disabled = false;
      });
    };

    qa('.zf-m6-item', body).forEach(function (item) {
      var fid = item.getAttribute('data-fid');
      var key = String((q('b', item) || {}).textContent || '');
      q('[data-fx-act="edit"]', item).onclick = function () {
        var main = q('.zf-m6-itemmain', item);
        var old = (q('small', main) || {}).textContent || '';
        old = old.replace(/ · 更新于 .*$/, '');
        if (old === '（空值）') old = '';
        main.innerHTML = '<b>' + esc(key) + '</b>' +
          '<div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap">' +
          '<input class="zf-m6x-editval" value="' + esc(old) + '" style="flex:1;min-width:160px;min-height:44px">' +
          '<button type="button" class="zf-m6-btn primary" data-fx-act="save" style="min-height:44px">保存</button>' +
          '<button type="button" class="zf-m6-btn" data-fx-act="cancel" style="min-height:44px">取消</button></div>';
        q('[data-fx-act="save"]', main).onclick = function () {
          var nv = String(q('.zf-m6x-editval', main).value || '');
          this.disabled = true;
          api().projectFieldUpsert({ project_id: pid, field_key: key, field_value: nv }).then(function () {
            toast('字段值已更新');
            paintFields(pid);
          }).catch(function (e) {
            setErr(serverMsg(e));
            paintFields(pid);
          });
        };
        q('[data-fx-act="cancel"]', main).onclick = function () { paintFields(pid); };
      };
      var delBtn = q('[data-fx-act="del"]', item);
      delBtn.onclick = function () {
        if (delBtn.getAttribute('data-arm') === '1') {
          delBtn.disabled = true;
          api().projectFieldDelete(fid).then(function () {
            toast('自定义字段「' + key + '」已删除');
            paintFields(pid);
          }).catch(function (e) {
            setErr(serverMsg(e));
            delBtn.disabled = false;
            delBtn.removeAttribute('data-arm');
            delBtn.textContent = '删除';
          });
          return;
        }
        delBtn.setAttribute('data-arm', '1');
        delBtn.textContent = '确认删除？';
        setTimeout(function () {
          if (delBtn.isConnected) { delBtn.removeAttribute('data-arm'); delBtn.textContent = '删除'; }
        }, 3000);
      };
    });
  }

  /* ==================== MutationObserver（全部注入幂等，无循环） ==================== */
  var obs = null;
  function scan() {
    try { injectMarks(); } catch (e) { console.error(e); }
    try { ensureFieldsSec(); } catch (e) { console.error(e); }
  }

  function init() {
    wrapProjectUpsert();
    if (!obs && window.MutationObserver) {
      var scheduled = false;
      obs = new MutationObserver(function () {
        if (scheduled) return;
        scheduled = true;
        setTimeout(function () { scheduled = false; scan(); }, 60);
      });
      obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    }
    scan();
  }

  M6X.probe = probeFields;
  M6X.paint = function () { var pid = currentProjectId(); if (pid) paintFields(pid); };
  M6X.readDomDates = readDomDates;
  window.ZF_M6X = M6X;
  ZM.define('m6', { init: init });
})();
