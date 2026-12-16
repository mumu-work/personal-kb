/* 批次六十二（BUG-157 / DEV-03）：节点附件上传——mod-it17
   挂载：批次61（it16）右侧栏/折叠组「附件」分区（[data-zf16-sec="attach"]），
   双容器（桌面 #zfIt16Stack / 移动 #zfIt16Fold）各挂一份，共用同一份数据缓存。
   数据：fn_attachment_list / fn_attachment_register / fn_attachment_delete（RPC），
   对象：Supabase Storage 私有桶 node-attachments（上传 POST /storage/v1/object/…，
   签名 POST /storage/v1/object/sign/… {expiresIn:60}，删除 DELETE + 空 JSON 体——
   与 sb.js deleteAvatar 同通道口径）。
   降级三态：RPC 缺失/报函数不存在 →「附件服务未就绪」；storageReady=false →「存储桶未开通」；
   就绪才出现上传入口。上传/删除失败一律诚实提示，不假报成功。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) return;

  var BUCKET = 'node-attachments';
  var MAX_SIZE = 20971520;         /* 20 MB，与桶 file_size_limit / register 校验一致 */
  var MAX_PER_NODE = 50;           /* DEV-03 单节点上限（客户端 + register 双层把守） */
  var MIME_OK = {
    'image/png': 1, 'image/jpeg': 1, 'image/gif': 1, 'image/webp': 1,
    'application/pdf': 1,
    'text/csv': 1, 'application/vnd.ms-excel': 1,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 1,
    'application/msword': 1,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 1,
    'text/plain': 1, 'text/markdown': 1,
    'application/zip': 1, 'application/x-zip-compressed': 1
    /* 明确不含 image/svg+xml：SVG 可携带脚本，预览直开有 XSS 面（与 SQL #23 §5 同口径） */
  };
  var EXT_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', pdf: 'application/pdf', csv: 'text/csv', xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    txt: 'text/plain', md: 'text/markdown', zip: 'application/zip' };

  var ST = { nodeId: null, status: 'IDLE', items: [], total: 0, expanded: {}, queue: [], active: 0 };
  var FILE_INPUT = null, PICK_CTX = 'd';

  function U() { return ZM.u || {}; }
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { var u = U(); return u.esc ? u.esc(s) : String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(m) { if (ZM.api && ZM.api.toast) ZM.api.toast(m); }
  function curNode() { return (ZM.api && ZM.api.nodeById && ZM.api.current) ? (ZM.api.nodeById(ZM.api.current.nodeId) || null) : null; }
  function locked() { return document.body && document.body.classList.contains('zf-locked'); }
  function SB() { return window.SB || null; }
  function apiCall(fn, args) { return ZM.api.API.call(fn, args); }

  /* ---------- 样式 ---------- */
  function ensureStyle() {
    if (q('#zfIt17Style')) return;
    var st = document.createElement('style');
    st.id = 'zfIt17Style';
    st.textContent =
      '.zf17-upbtn{min-height:28px;padding:2px 10px;font-size:12px;line-height:1.5}' +
      '#zfIt16Fold .zf17-upbtn{min-height:32px}' +
      '.zf17-list{display:flex;flex-direction:column;gap:2px;margin-top:2px}' +
      '.zf17-row{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:8px;font-size:12.5px}' +
      '.zf17-row:hover{background:var(--bg-soft,#f6f7f5)}' +
      '.zf17-ic{width:28px;height:28px;flex:0 0 28px;display:flex;align-items:center;justify-content:center;border-radius:8px;background:var(--bg-soft,#f6f7f5);color:var(--text-3,#6b7280)}' +
      '.zf17-ic svg{width:15px;height:15px}' +
      '.zf17-ic.img{background:var(--green-soft,#e8f3ec);color:var(--green,#0f7b4f)}' +
      '.zf17-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}' +
      '.zf17-name{font-weight:550;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer;background:none;border:none;padding:0;text-align:left;font-size:12.5px;min-height:20px}' +
      '.zf17-name:hover{color:var(--green,#0f7b4f)}' +
      '.zf17-meta{font-size:11px;color:var(--text-3,#6b7280);display:flex;gap:6px;align-items:center;flex-wrap:wrap}' +
      '.zf17-miss{color:var(--red,#b42318)}' +
      '.zf17-more-btn,.zf17-fold-btn{align-self:flex-start;background:none;border:none;color:var(--green,#0f7b4f);font-size:12px;cursor:pointer;padding:6px 8px;min-height:32px}' +
      '.zf17-prog{position:relative;height:3px;border-radius:2px;background:var(--bg-soft,#e5e7eb);overflow:hidden;margin-top:3px}' +
      '.zf17-prog i{position:absolute;left:0;top:0;bottom:0;background:var(--green,#0f7b4f);width:0%}' +
      '.zf17-err{color:var(--red,#b42318);font-size:11px}' +
      '.zf17-retry{background:none;border:none;color:var(--green,#0f7b4f);font-size:11px;cursor:pointer;padding:2px 4px;text-decoration:underline}' +
      '.zf17-menu{position:fixed;z-index:70;background:var(--panel,#fff);border:1px solid var(--line,#e5e7eb);border-radius:10px;box-shadow:0 8px 24px rgba(15,23,42,.14);padding:4px;min-width:128px}' +
      '.zf17-menu button{display:flex;width:100%;align-items:center;gap:8px;background:none;border:none;padding:8px 10px;font-size:12.5px;border-radius:7px;cursor:pointer;color:var(--text);min-height:36px;text-align:left}' +
      '.zf17-menu button:hover{background:var(--bg-soft,#f6f7f5)}' +
      '.zf17-menu button:disabled{opacity:.45;cursor:default}' +
      '.zf17-menu button.danger{color:var(--red,#b42318)}' +
      '.zf17-icon-btn{background:none;border:none;cursor:pointer;color:var(--text-3,#6b7280);padding:6px;border-radius:7px;min-width:32px;min-height:32px;font-size:14px;line-height:1}' +
      '.zf17-icon-btn:hover{background:var(--bg-soft,#f6f7f5);color:var(--text)}' +
      '.zf17-empty{border:1px dashed var(--line,#e5e7eb);border-radius:10px;padding:14px;text-align:center;font-size:12px;color:var(--text-3,#6b7280);line-height:1.7}' +
      '.zf17-drop{border:1.5px dashed var(--green,#0f7b4f);border-radius:10px;padding:14px;text-align:center;font-size:12px;color:var(--green,#0f7b4f);margin-top:6px;cursor:pointer;min-height:44px;display:flex;align-items:center;justify-content:center;gap:6px}' +
      '.zf17-drop.over{background:var(--green-soft,#e8f3ec)}' +
      '.zf17-lightbox{position:fixed;inset:0;z-index:80;background:rgba(10,14,10,.82);display:flex;align-items:center;justify-content:center;padding:24px}' +
      '.zf17-lightbox img{max-width:100%;max-height:100%;border-radius:10px;box-shadow:0 12px 40px rgba(0,0,0,.4)}' +
      '.zf17-modal-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}' +
      '.zf17-danger{background:var(--red,#b42318);color:#fff;border:none;border-radius:8px;padding:8px 14px;font-size:13px;cursor:pointer;min-height:36px}' +
      '.zf17-danger:disabled{opacity:.55;cursor:default}' +
      '.zf17-cancel{background:var(--bg-soft,#f6f7f5);color:var(--text);border:1px solid var(--line,#e5e7eb);border-radius:8px;padding:8px 14px;font-size:13px;cursor:pointer;min-height:36px}' +
      '.zf17-hint{font-size:11.5px;color:var(--text-3,#6b7280);margin-top:6px;line-height:1.6}' +
      '@media(max-width:640px){.zf17-row{padding:8px 8px}.zf17-icon-btn{min-width:44px;min-height:44px}}';
    document.head.appendChild(st);
  }

  /* ---------- SVG 图标（五类：image/pdf/sheet/doc/zip，其余 file） ---------- */
  var IC_PATHS = {
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4 18 5-5 3 3 4-4 4 4"/></svg>',
    pdf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 2h8l4 4v16H6V2Z"/><path d="M14 2v5h5"/><text x="7.2" y="17" font-size="6.5" fill="currentColor" stroke="none">PDF</text></svg>',
    sheet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 10v10"/></svg>',
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 2h8l4 4v16H6V2Z"/><path d="M14 2v5h5M9 12h6M9 16h6"/></svg>',
    zip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M12 3v3m0 2v2m0 2v2"/><rect x="10.5" y="14" width="3" height="4"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 2h8l4 4v16H6V2Z"/><path d="M14 2v5h5"/></svg>'
  };
  function iconOf(mime) {
    mime = String(mime || '');
    if (mime.indexOf('image/') === 0) return { k: 'image', svg: IC_PATHS.image, cls: ' img' };
    if (mime === 'application/pdf') return { k: 'pdf', svg: IC_PATHS.pdf, cls: '' };
    if (/spreadsheet|ms-excel|csv/.test(mime)) return { k: 'sheet', svg: IC_PATHS.sheet, cls: '' };
    if (/msword|wordprocessingml|text\/plain|markdown/.test(mime)) return { k: 'doc', svg: IC_PATHS.doc, cls: '' };
    if (/zip/.test(mime)) return { k: 'zip', svg: IC_PATHS.zip, cls: '' };
    return { k: 'file', svg: IC_PATHS.file, cls: '' };
  }

  /* ---------- 格式化 ---------- */
  function fmtSize(b) {
    b = Number(b) || 0;
    if (b < 1024) return b + ' B';
    if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
    return (b / 1048576).toFixed(1) + ' MB';
  }
  function fmtTime(t) {
    var d = t ? new Date(t) : null;
    if (!d || isNaN(d.getTime())) return '';
    function p(x) { return (x < 10 ? '0' : '') + x; }
    return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function extOf(name) {
    var m = /\.([A-Za-z0-9]{1,10})$/.exec(String(name || ''));
    return m ? m[1].toLowerCase() : '';
  }
  function mimeOfFile(f) {
    var m = String(f.type || '').toLowerCase();
    if (m && MIME_OK[m]) return m;
    return EXT_MIME[extOf(f.name)] || m || '';
  }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 3 | 8)).toString(16);
    });
  }

  /* ---------- Storage 通道（与 sb.js 同口径） ---------- */
  function sbBase() {
    var s = SB();
    if (!s || !s.cfg || !s.cfg.url) throw new Error('存储配置缺失');
    return s;
  }
  function sbHeaders(extra) {
    var s = sbBase();
    var h = { 'apikey': s.cfg.anonKey };
    if (s.session && s.session.access_token) h['Authorization'] = 'Bearer ' + s.session.access_token;
    if (extra) for (var k in extra) h[k] = extra[k];
    return h;
  }
  function storageUrl(path) {
    return sbBase().cfg.url.replace(/\/$/, '') + '/storage/v1/object/' + BUCKET + '/' + path;
  }
  /* XHR 上传（fetch 无上传进度）：resolve 于 2xx，reject(Error 带 status) 于其它 */
  function storageUpload(path, blob, mime, ticket) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      ticket.xhr = xhr;
      xhr.open('POST', storageUrl(path));
      var h = sbHeaders({ 'Content-Type': mime || 'application/octet-stream', 'cache-control': 'max-age=31536000' });
      for (var k in h) xhr.setRequestHeader(k, h[k]);
      xhr.upload.onprogress = function (e) {
        if (e.lengthComputable && ticket.onprog) ticket.onprog(e.loaded / e.total);
      };
      xhr.onload = function () {
        if (xhr.status >= 200 && xhr.status < 300) return resolve();
        var msg = '上传失败（HTTP ' + xhr.status + '）';
        try {
          var j = JSON.parse(xhr.responseText || '{}');
          if (/not found|NoSuchBucket/i.test(String(j.error || '') + String(j.message || ''))) msg = '附件存储桶未开通（请先执行 SQL #23）';
          else if (j.message) msg = '上传失败：' + j.message;
        } catch (e) {}
        var er = new Error(msg); er.status = xhr.status; reject(er);
      };
      xhr.onerror = function () { reject(new Error('上传失败：网络错误')); };
      xhr.onabort = function () { reject(new Error('上传已取消')); };
      xhr.send(blob);
    });
  }
  function storageDelete(path) {
    var url = storageUrl(path);
    return fetch(url, { method: 'DELETE', headers: sbHeaders({ 'Content-Type': 'application/json' }), body: '{}' })
      .then(function (r) { return { ok: r.ok, status: r.status }; });
  }
  function storageSign(path) {
    var url = sbBase().cfg.url.replace(/\/$/, '') + '/storage/v1/object/sign/' + BUCKET + '/' + path;
    return fetch(url, {
      method: 'POST',
      headers: sbHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ expiresIn: 60 })
    }).then(function (r) {
      if (!r.ok) throw new Error('签名失败（HTTP ' + r.status + '）');
      return r.json().then(function (j) {
        var u = j.signedURL || j.signedUrl;
        if (!u) throw new Error('签名响应缺少 signedURL');
        if (u.charAt(0) === '/') u = sbBase().cfg.url.replace(/\/$/, '') + '/storage/v1' + u;
        return u;
      });
    });
  }

  /* ---------- 数据：list 探针 + 刷新 ---------- */
  function refresh(nodeId, force) {
    if (!nodeId) { ST.nodeId = null; ST.status = 'IDLE'; ST.items = []; ST.total = 0; paintAll(); return Promise.resolve(); }
    if (!force && ST.nodeId === nodeId && ST.status !== 'IDLE') { paintAll(); return Promise.resolve(); }
    ST.nodeId = nodeId;
    return apiCall('fn_attachment_list', { p_node: nodeId, p_limit: 200 }).then(function (r) {
      if (ST.nodeId !== nodeId) return;
      var data = (r && r.data !== undefined && typeof r.data === 'object') ? r.data : r;
      if (data && typeof data.storageReady === 'undefined') {
        ST.status = 'NORPC'; ST.items = []; ST.total = 0;
      } else if (data && data.storageReady === false) {
        ST.status = 'NOBUCKET'; ST.items = []; ST.total = Number(data.total) || 0;
      } else {
        ST.status = 'OK';
        ST.items = (data && data.items) || [];
        ST.total = (data && typeof data.total === 'number') ? data.total : ST.items.length;
      }
      paintAll();
    }).catch(function (e) {
      if (ST.nodeId !== nodeId) return;
      var msg = String((e && e.message) || e || '');
      ST.status = /fn_attachment_list|does not exist|PGRST202|404/i.test(msg) ? 'NORPC' : 'ERROR';
      ST.errMsg = msg;
      ST.items = []; ST.total = 0;
      paintAll();
    });
  }

  /* ---------- 分区定位与注入 ---------- */
  function attachSections() {
    return qa('[data-zf16-sec="attach"]').filter(function (s) { return !s.hidden; });
  }
  function ensureHeadBtn(sec) {
    var head = q('.zf16-head', sec);
    if (!head) return;
    var chev = q('.zf16-chev', head);
    var btn = q('[data-zf17-act="pick"]', head);
    if (ST.status !== 'OK') { if (btn) btn.remove(); return; }
    if (btn) return;
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-sm btn-ghost zf17-upbtn';
    btn.setAttribute('data-zf17-act', 'pick');
    btn.setAttribute('data-ctx', sec.closest('#zfIt16Fold') ? 'm' : 'd');
    btn.innerHTML = '<svg style="width:12px;height:12px"><use href="#i-upload"/></svg> 上传';
    head.insertBefore(btn, chev || null);
  }
  function ensureHost(sec) {
    var body = q('.zf16-body', sec);
    if (!body) return null;
    var host = q('.zf17-host', body);
    if (!host) {
      body.innerHTML = '';
      host = document.createElement('div');
      host.className = 'zf17-host';
      body.appendChild(host);
    }
    return host;
  }

  /* ---------- 渲染 ---------- */
  function badgeUpdate() {
    attachSections().forEach(function (sec) {
      var b = q('[data-zf16-badge]', sec);
      if (!b) return;
      var n = ST.status === 'OK' ? ST.total : 0;
      b.hidden = !(ST.status === 'OK' && n > 0);
      b.textContent = String(n);
    });
  }
  function rowHtml(it) {
    var ic = iconOf(it.mimeType);
    var missing = it.objectPresent === false;
    return '<div class="zf17-row" data-aid="' + esc(it.id) + '" data-sp="' + esc(it.storagePath || '') + '"' +
      ' data-mime="' + esc(it.mimeType || '') + '" data-name="' + esc(it.fileName || it.title || '') + '"' +
      (missing ? ' data-missing="1"' : '') + '>' +
      '<span class="zf17-ic' + ic.cls + '" data-kind="' + ic.k + '">' + ic.svg + '</span>' +
      '<div class="zf17-main">' +
      '<button type="button" class="zf17-name" data-zf17-act="preview"' + (missing ? ' disabled' : '') + '>' + esc(it.fileName || it.title || '附件') + '</button>' +
      '<span class="zf17-meta">' + esc(fmtSize(it.bytes)) + ' · ' + esc(fmtTime(it.createdAt)) +
      (missing ? ' · <span class="zf17-miss">文件已丢失</span>' : '') + '</span></div>' +
      '<button type="button" class="zf17-icon-btn" data-zf17-act="menu" aria-label="更多操作">⋯</button></div>';
  }
  function pendingHtml(t) {
    return '<div class="zf17-row" data-ticket="' + t.id + '">' +
      '<span class="zf17-ic">' + IC_PATHS.file + '</span>' +
      '<div class="zf17-main"><span class="zf17-name" style="cursor:default">' + esc(t.name) + '</span>' +
      (t.error
        ? '<span class="zf17-err">' + esc(t.error) + ' <button type="button" class="zf17-retry" data-zf17-act="retry" data-ticket="' + t.id + '">重试</button></span>'
        : '<span class="zf17-meta">上传中…</span><div class="zf17-prog"><i style="width:' + Math.round((t.prog || 0) * 100) + '%"></i></div>') +
      '</div>' +
      '<button type="button" class="zf17-icon-btn" data-zf17-act="cancel" data-ticket="' + t.id + '" aria-label="取消上传">×</button></div>';
  }
  function paintAll() {
    if (locked()) return;
    var secs = attachSections();
    secs.forEach(function (sec) {
      ensureHeadBtn(sec);
      var host = ensureHost(sec);
      if (!host) return;
      var html = '';
      if (ST.status === 'NORPC') {
        html = '<div class="zf17-empty">附件服务未就绪（待执行 SQL #23）。就绪后此处自动激活上传、预览与下载。</div>';
      } else if (ST.status === 'NOBUCKET') {
        html = '<div class="zf17-empty">附件存储桶未开通（待执行 SQL #23 建桶 node-attachments）。</div>';
      } else if (ST.status === 'ERROR') {
        html = '<div class="zf17-empty">附件清单读取失败：' + esc(ST.errMsg || '网络错误') + ' <button type="button" class="zf17-retry" data-zf17-act="reload">重试</button></div>';
      } else if (ST.status === 'IDLE') {
        html = '<div class="zf17-empty">加载中…</div>';
      } else {
        var items = ST.items;
        var ctx = sec.closest('#zfIt16Fold') ? 'm' : 'd';
        var expanded = !!ST.expanded[ctx];
        if (!items.length && !ST.queue.length) {
          html = '<div class="zf17-empty">暂无附件。支持图片、PDF、表格、文档、压缩包，单个不超过 20 MB。</div>';
        } else {
          var show = expanded ? items : items.slice(0, 3);
          html = '<div class="zf17-list">' +
            ST.queue.map(pendingHtml).join('') +
            show.map(rowHtml).join('') + '</div>';
          if (items.length > 3 && !expanded) {
            html += '<button type="button" class="zf17-more-btn" data-zf17-act="expand" data-ctx="' + ctx + '">展开全部 ' + items.length + ' 个</button>';
          } else if (items.length > 3 && expanded) {
            html += '<button type="button" class="zf17-fold-btn" data-zf17-act="fold" data-ctx="' + ctx + '">收起</button>';
          }
        }
        html += '<div class="zf17-drop" data-zf17-act="pick" data-ctx="' + ctx + '"><svg style="width:13px;height:13px"><use href="#i-upload"/></svg>点击或拖拽文件到此处上传</div>';
      }
      host.innerHTML = html;
      bindDrop(host, ctxOfSec(sec));
    });
    badgeUpdate();
  }
  function ctxOfSec(sec) { return sec.closest('#zfIt16Fold') ? 'm' : 'd'; }

  /* ---------- 上传队列（并发 3，占位行，取消/重试） ---------- */
  function ensureFileInput() {
    if (FILE_INPUT) return FILE_INPUT;
    FILE_INPUT = document.createElement('input');
    FILE_INPUT.type = 'file';
    FILE_INPUT.multiple = true;
    FILE_INPUT.id = 'zf17FileInput';
    FILE_INPUT.hidden = true;
    FILE_INPUT.setAttribute('accept', '.png,.jpg,.jpeg,.gif,.webp,.pdf,.csv,.xls,.xlsx,.doc,.docx,.txt,.md,.zip');
    document.body.appendChild(FILE_INPUT);
    FILE_INPUT.addEventListener('change', function () {
      var files = Array.prototype.slice.call(FILE_INPUT.files || []);
      FILE_INPUT.value = '';
      if (files.length) enqueue(files);
    });
    return FILE_INPUT;
  }
  function pick(ctx) {
    if (ST.status !== 'OK') return;
    PICK_CTX = ctx || 'd';
    ensureFileInput().click();
  }
  function clientCheck(f) {
    var mime = mimeOfFile(f);
    if (!mime || !MIME_OK[mime]) return '「' + f.name + '」类型不支持（支持图片 PNG/JPG/GIF/WebP、PDF、表格、文档、TXT/MD、ZIP）';
    if (!f.size || f.size <= 0) return '「' + f.name + '」是空文件，未上传';
    if (f.size > MAX_SIZE) return '「' + f.name + '」超过 20 MB（' + fmtSize(f.size) + '），未上传';
    return null;
  }
  function enqueue(files) {
    var n = curNode();
    if (!n) return;
    var room = MAX_PER_NODE - ST.total - ST.queue.filter(function (t) { return !t.error; }).length;
    var added = 0;
    files.forEach(function (f) {
      var err = clientCheck(f);
      if (err) { toast(err); return; }
      if (added >= room) { toast('单节点附件最多 ' + MAX_PER_NODE + ' 个，请先清理再上传'); return; }
      added++;
      ST.queue.push({ id: uuid(), file: f, name: f.name, mime: mimeOfFile(f), prog: 0, error: null, xhr: null });
    });
    if (added) { paintAll(); pump(); }
  }
  function pump() {
    var n = curNode();
    if (!n) return;
    while (ST.active < 3) {
      var t = ST.queue.filter(function (x) { return !x.xhr && !x.error && !x.done; })[0];
      if (!t) break;
      ST.active++;
      startOne(t, n.id);
    }
  }
  function startOne(t, nodeId) {
    var aid = uuid();
    var path = 'nodes/' + nodeId + '/' + aid + '.' + (extOf(t.name) || 'bin');
    t.onprog = function (p) { t.prog = p; paintProg(t); };
    storageUpload(path, t.file, t.mime, t).then(function () {
      return apiCall('fn_attachment_register', {
        p_node: nodeId, p_file_name: t.name, p_mime_type: t.mime,
        p_size_bytes: t.file.size, p_storage_path: path
      }).then(function (r) {
        var data = (r && r.data !== undefined && typeof r.data === 'object') ? r.data : r;
        if (!data || data.ok !== true) throw new Error('登记失败：服务端回执异常');
        finishOne(t, null);
        refresh(nodeId, true);
        /* 批次三三六（BUG-287 / M3-F12）：附件登记成功后同步写入资料库——上传链此前只有
           storageUpload→fn_attachment_register（全文件 0 处 fn_material*），附件永远不出现在
           资料库检索面。这里补 fn_material_add（标题=附件名，正文=附件摘要）+
           fn_material_link（挂到上传所在节点，relation=derived）。同步失败不回滚附件登记、
           不阻塞上传队列：附件本体已登记可用，缺的资料库行可后补（控制台留痕）。 */
        syncMaterial(nodeId, t);
      }).catch(function (e) {
        /* 登记失败：尽力清掉已上传对象，不留孤儿，并诚实提示 */
        storageDelete(path).catch(function () {});
        finishOne(t, '上传成功但登记失败：' + String((e && e.message) || e));
      });
    }).catch(function (e) {
      if (t.aborted) { finishOne(t, null); return; }
      finishOne(t, String((e && e.message) || '上传失败'));
    });
  }
  /* ---------- 批次三三六（BUG-287 / M3-F12）：附件登记成功后同步资料库 ----------
     fn_material_add（标题=附件名、正文=附件摘要、类型=图片走 image / 其余 other，
     两值均在资料库既有取值域内）→ fn_material_link（挂上传所在节点，relation=derived，
     note 注明来源）。自身失败只留控制台痕迹：附件本体已登记，不回滚、不阻塞上传队列。 */
  function syncMaterial(nodeId, t) {
    var mime = t.mime || '';
    var body = '附件 ' + t.name + ' · ' + fmtSize((t.file && t.file.size) || 0) + ' · ' + (mime || '未知类型') +
      '；由节点附件上传自动同步（附件登记成功后写入资料库）。';
    Promise.resolve().then(function () {
      return apiCall('fn_material_add', {
        p_title: t.name, p_body: body, p_is_sensitive: false,
        p_type: /^image\//i.test(mime) ? 'image' : 'other'
      });
    }).then(function (r) {
      var mid = (r && (r.id || r.material_id || (r.material && r.material.id))) || '';
      if (!mid) throw new Error('资料写入未返回资料标识，跳过节点关联');
      return apiCall('fn_material_link', {
        p_material: mid, p_node: nodeId, p_relation: 'derived',
        p_note: '附件同步：' + t.name
      });
    }).catch(function (e) {
      console.warn('[mod-it17] 附件同步资料库失败（附件本体已登记，不回滚）：' + String((e && e.message) || e));
    });
  }
  function finishOne(t, err, silentRemove) {
    ST.active--;
    if (err) {
      t.error = err; t.xhr = null;
      paintAll();
    } else {
      ST.queue = ST.queue.filter(function (x) { return x.id !== t.id; });
      if (!silentRemove) paintAll();
    }
    pump();
  }
  function paintProg(t) {
    qa('[data-ticket="' + t.id + '"] .zf17-prog i').forEach(function (i) {
      i.style.width = Math.round((t.prog || 0) * 100) + '%';
    });
  }
  function cancelTicket(id) {
    var t = ST.queue.filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    if (t.xhr) { t.aborted = true; t.xhr.abort(); }
    else { ST.queue = ST.queue.filter(function (x) { return x.id !== id; }); paintAll(); }
  }
  function retryTicket(id) {
    var t = ST.queue.filter(function (x) { return x.id === id; })[0];
    if (!t || !t.error) return;
    t.error = null; t.xhr = null; t.prog = 0; t.aborted = false;
    paintAll(); pump();
  }

  /* ---------- ⋯ 菜单 / 预览 / 下载 / 删除 ---------- */
  var MENU = null;
  function closeMenu() { if (MENU && MENU.parentNode) MENU.parentNode.removeChild(MENU); MENU = null; }
  function openMenu(btn, row) {
    closeMenu();
    var missing = row.getAttribute('data-missing') === '1';
    MENU = document.createElement('div');
    MENU.className = 'zf17-menu';
    MENU.innerHTML =
      '<button type="button" data-zf17-menu="preview"' + (missing ? ' disabled' : '') + '>预览</button>' +
      '<button type="button" data-zf17-menu="download">下载</button>' +
      '<button type="button" class="danger" data-zf17-menu="delete">删除</button>';
    document.body.appendChild(MENU);
    var r = btn.getBoundingClientRect();
    MENU.style.top = Math.min(window.innerHeight - 150, r.bottom + 4) + 'px';
    MENU.style.left = Math.max(8, r.right - 140) + 'px';
    MENU.addEventListener('click', function (e) {
      var b = e.target.closest('[data-zf17-menu]');
      if (!b || b.disabled) return;
      var act = b.getAttribute('data-zf17-menu');
      closeMenu();
      if (act === 'preview') previewRow(row);
      else if (act === 'download') downloadRow(row);
      else if (act === 'delete') confirmDelete(row);
    });
    var my = MENU;
    setTimeout(function () {
      function h(e) {
        document.removeEventListener('click', h);
        if (MENU === my && !my.contains(e.target)) closeMenu();
      }
      document.addEventListener('click', h);
    }, 0);
  }
  function rowInfo(row) {
    return { id: row.getAttribute('data-aid'), sp: row.getAttribute('data-sp'),
      mime: row.getAttribute('data-mime'), name: row.getAttribute('data-name') };
  }
  function previewRow(row) {
    var info = rowInfo(row);
    if (!info.sp) { toast('该附件没有存储对象（旧链接型附件）'); return; }
    if (info.mime && info.mime.indexOf('image/') === 0) {
      var lb = document.createElement('div');
      lb.className = 'zf17-lightbox';
      lb.innerHTML = '<img alt="' + esc(info.name) + '">';
      document.body.appendChild(lb);
      lb.addEventListener('click', function () { lb.remove(); });
      var img = q('img', lb);
      storageSign(info.sp).then(function (u) { img.src = u; }).catch(function (e) {
        lb.remove();
        toast('预览失败：' + String((e && e.message) || e));
      });
      return;
    }
    if (info.mime === 'application/pdf') {
      storageSign(info.sp).then(function (u) { window.open(u, '_blank'); })
        .catch(function (e) { toast('预览失败：' + String((e && e.message) || e)); });
      return;
    }
    downloadRow(row);
  }
  function downloadRow(row) {
    var info = rowInfo(row);
    if (!info.sp) { toast('该附件没有存储对象（旧链接型附件）'); return; }
    storageSign(info.sp).then(function (u) {
      var a = document.createElement('a');
      a.href = u; a.download = info.name || 'attachment';
      document.body.appendChild(a); a.click(); a.remove();
    }).catch(function (e) { toast('下载失败：' + String((e && e.message) || e)); });
  }
  function confirmDelete(row) {
    var info = rowInfo(row);
    var u = U();
    if (!u.openModal) return;
    var wrap = u.openModal('zf17DelModal', '删除附件',
      '<p style="margin:0;font-size:13px;line-height:1.7">确定删除附件「<strong>' + esc(info.name) + '</strong>」吗？</p>' +
      '<p class="zf17-hint" style="color:var(--red,#b42318)">删除后不可恢复：文件本体与附件记录会一并移除。</p>' +
      '<div class="zf17-modal-actions">' +
      '<button type="button" class="zf17-cancel" data-zf17-del="no">取消</button>' +
      '<button type="button" class="zf17-danger" data-zf17-del="yes">删除</button></div>');
    wrap.addEventListener('click', function (e) {
      var b = e.target.closest('[data-zf17-del]');
      if (!b) return;
      if (b.getAttribute('data-zf17-del') === 'no') { u.close('zf17DelModal'); return; }
      b.disabled = true; b.textContent = '删除中…';
      doDelete(info).then(function (msg) {
        u.close('zf17DelModal');
        if (msg) toast(msg); else toast('附件已删除');
        var n = curNode();
        if (n) refresh(n.id, true);
      });
    });
  }
  function doDelete(info) {
    /* 先删对象再软删行：对象已丢失（404）容忍并继续，行删除失败则如实提示 */
    var p = info.sp ? storageDelete(info.sp) : Promise.resolve({ ok: false, status: 0 });
    return p.then(function (r) {
      var missing = r && r.status === 404;
      return apiCall('fn_attachment_delete', { p_attachment: info.id }).then(function (res) {
        var data = (res && res.data !== undefined && typeof res.data === 'object') ? res.data : res;
        if (data && (data.ok === true || data.alreadyDeleted === true)) return missing ? '记录已删除（存储对象此前已丢失）' : null;
        throw new Error('服务端回执异常');
      });
    }).catch(function (e) {
      return '删除失败：' + String((e && e.message) || e) + '。记录未改动，请重试。';
    });
  }

  /* ---------- 拖拽 ---------- */
  function bindDrop(host, ctx) {
    var dz = q('.zf17-drop', host);
    if (!dz || dz._zf17bound) return;
    dz._zf17bound = true;
    dz.addEventListener('dragover', function (e) { e.preventDefault(); dz.classList.add('over'); });
    dz.addEventListener('dragleave', function () { dz.classList.remove('over'); });
    dz.addEventListener('drop', function (e) {
      e.preventDefault(); dz.classList.remove('over');
      var files = e.dataTransfer ? Array.prototype.slice.call(e.dataTransfer.files || []) : [];
      if (files.length) enqueue(files);
    });
  }

  /* ---------- 动作委托 ---------- */
  function bindActs() {
    var u = U();
    if (!u.onAct) return;
    u.onAct('zf17', function (act, el, e) {
      if (act === 'pick') { e.preventDefault(); e.stopPropagation(); pick(el.getAttribute('data-ctx') || 'd'); }
      else if (act === 'expand') { ST.expanded[el.getAttribute('data-ctx') || 'd'] = true; paintAll(); }
      else if (act === 'fold') { ST.expanded[el.getAttribute('data-ctx') || 'd'] = false; paintAll(); }
      else if (act === 'cancel') { cancelTicket(el.getAttribute('data-ticket')); }
      else if (act === 'retry') { retryTicket(el.getAttribute('data-ticket')); }
      else if (act === 'reload') { var n = curNode(); if (n) refresh(n.id, true); }
      else if (act === 'preview') { var r0 = el.closest('.zf17-row'); if (r0) previewRow(r0); }
      else if (act === 'menu') { e.preventDefault(); var r1 = el.closest('.zf17-row'); if (r1) openMenu(el, r1); }
    });
  }

  /* ---------- 生命周期：渲染观察（冻结页局部重渲染会抹注入位，与 it14 同法兜底） ---------- */
  function boot() {
    ensureStyle();
    bindActs();
    var n = curNode();
    if (n) refresh(n.id, true); else paintAll();
  }
  function observe() {
    var last = { node: null, secCount: -1 };
    setInterval(function () {
      if (locked()) return;
      var secs = attachSections();
      var n = curNode();
      var nid = n ? n.id : null;
      var needPaint = false;
      if (nid !== last.node) { last.node = nid; if (nid) refresh(nid, true); else { ST.status = 'IDLE'; ST.items = []; ST.total = 0; paintAll(); } return; }
      if (secs.length !== last.secCount) { last.secCount = secs.length; needPaint = true; }
      secs.forEach(function (sec) {
        if (!q('.zf17-host', sec)) needPaint = true;
        if (ST.status === 'OK' && !q('[data-zf17-act="pick"]', q('.zf16-head', sec) || sec)) needPaint = true;
      });
      if (needPaint) paintAll();
    }, 700);
  }

  function init() {
    if (!window.ZF_MOD || !ZM.api) return;
    window.ZF_AT17 = { st: ST, refresh: refresh, bucket: BUCKET, version: 'b62' };
    boot();
    observe();
  }

  ZM.define('it17', { init: init });
})();
