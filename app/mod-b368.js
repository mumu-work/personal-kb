/* 批次三六八（批368 · 方案B + 挂载双模式，用户 2026-12-18 15:58/17:20 两次拍板）：
   挂载素材挪进 Supabase Storage 私有桶 kb-materials，只有登录用户能取；挂载/编辑素材
   支持两种来源——
     ① 私有上传：文件进私有桶（占 1GB 免费配额，单文件 50MB 守卫），仅登录可取；
     ② 公开链接：沿用 b355 既有链路（粘贴 URL，零配额，不登录也能打开）。
   本模块是 b355/b262/b359 之上的装饰层，三个既有模块本体只做最小改动：
     - b355 零改动：本模块用「可见性映射表 + DOM 装饰」接管私有行的打开/删除/编辑；
     - b262 两处：builtinRec meta 文案改私有存储口径，openInTab 内置分支委派 ZF_B368.openBuiltin；
     - b359 一处：播种载荷加 visibility/storage_path 两字段，列缺失（SQL #51 未执行窗口期）
       自动回落旧五要素载荷重试一次。
   打开链路裁决（批377 改写，BUG-306）：私有素材「登录态换 300s 签名 URL」→ 同页 fetch
     取回字节 → Blob(text/html) → objectURL 渲染。旧裁决「签名地址直接导航」在 Supabase
     共享域名上被平台改写 content-type: text/plain（+x-content-type-options: nosniff
     +CSP default-src 'none'; sandbox，官方 2024-10-02 changelog，防存储型 XSS/钓鱼），
     浏览器只显示源码不渲染——平台固有行为、签名链路本身无错。改后 blob: 与页面同源渲染，
     不引入第三方域；签名 URL 300s 过期、可分享性≈0 不变。代价=字节过一次 JS 内存
     （上传侧 50MB 守卫封顶，实测 1.4MB 秒级）。blank-first 同步开窗的防弹窗拦截口径不变。
   降级纪律：SQL #51 未执行（列不存在）时自动降级——全部条目按公开口径渲染、私有上传
     区块置灰并说明，不报错不阻断（对齐 BUG-021 不泄裸状态码 / BUG-257 超时兜底）。
   事件相位：与 b355 同为 window 捕获相位；本模块只响应自己改写的 data-b368-* 控件，
     私有行的 data-b355-open/del 已被本模块摘除，b355 处理器自然落空、互不抢单。
   零 SQL（SQL #51 草稿交总调度执行）、index.html 不动。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || typeof ZM.define !== 'function') return;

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
  var BUCKET = 'kb-materials';
  var MAX_BYTES = 52428800;          /* 免费版单文件上限 50MB（2026-11 官网口径），上传守卫 */
  var SIGN_TTL = 300;                /* 签名 URL 有效期 300s */
  var CAT_KEY = 'zf.mountcats.v1';   /* 与 b272/b355 同一键 */
  var SEED_PATH = 'six-sigma-ch1.html';

  var S = {
    map: null,        /* id -> {visibility, storage_path, url, name} */
    mapAt: 0,
    mapBusy: null,
    degraded: false,  /* SQL #51 未执行（列不存在）→ 全公开口径降级 */
    decTimer: null,
    editId: null,
    lastBlob: null    /* QA 探针：最近一次取件 {path, bytes, url}（字节对账用） */
  };

  /* ---------------- 服务端读写（REST 表直连 + 401 刷新重试一次，同 b355 口径） ---------------- */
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
  /* 列缺失识别：PostgREST 对未知 select 列报 42703，对未知 insert 键报 PGRST204 */
  function isColErr(err) {
    if (!err) return false;
    var code = String((err.body && err.body.code) || '');
    if (code === '42703' || code === 'PGRST204') return true;
    var msg = String(err.message || '') + ' ' + String((err.body && err.body.message) || '');
    return err.status === 400 && /visibility|storage_path/i.test(msg);
  }

  /* ---------------- Storage 请求（自建：sb.js 的 request 是私有的；带 BUG-257 超时与 401 重试） ---------------- */
  function cfg() {
    var c = window.ZF_CONFIG || {};
    return { base: String(c.SUPABASE_URL || '').replace(/\/$/, ''), key: String(c.SUPABASE_KEY || '') };
  }
  function encPath(p) { return String(p || '').split('/').map(encodeURIComponent).join('/'); }
  function storageOnce(path, opts) {
    opts = opts || {};
    var c = cfg();
    if (!c.base) return Promise.reject(new Error('存储配置缺失，请刷新重试'));
    var h = { 'apikey': c.key };
    var tok = SB() && SB().session && SB().session.access_token;
    if (tok) h['Authorization'] = 'Bearer ' + tok;
    if (opts.headers) Object.assign(h, opts.headers);
    var body;
    if (opts.raw !== undefined) body = opts.raw;
    else if (opts.body !== undefined) { body = JSON.stringify(opts.body); h['Content-Type'] = h['Content-Type'] || 'application/json'; }
    /* BUG-257：AbortController 超时兜底（对齐 sb.js REQUEST_TIMEOUT_MS=18s；上传放宽 60s 同 uploadAvatar） */
    var timeoutMs = (opts.timeout > 0) ? opts.timeout : 18000;
    var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timedOut = false, timer = null;
    if (ctl) timer = setTimeout(function () { timedOut = true; try { ctl.abort(); } catch (e) {} }, timeoutMs);
    return fetch(c.base + '/storage/v1' + path, {
      method: opts.method || 'GET', headers: h, body: body,
      signal: ctl ? ctl.signal : undefined
    }).then(function (res) {
      return res.text().then(function (text) {
        if (timer) { clearTimeout(timer); timer = null; }
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
        if (!res.ok) {
          var err = new Error('storage ' + res.status);
          err.status = res.status; err.body = data;
          throw err;
        }
        return data;
      });
    }).catch(function (netErr) {
      if (timer) { clearTimeout(timer); timer = null; }
      if (timedOut || (netErr && netErr.name === 'AbortError')) {
        var te = new Error('网络超时（' + Math.round(timeoutMs / 1000) + 's），请稍后重试');
        te.status = 0; throw te;
      }
      throw netErr;
    });
  }
  function storageReq(path, opts) {
    return storageOnce(path, opts).catch(function (err) {
      if (err && err.status === 401 && SB() && SB().session && SB().session.refresh_token) {
        return SB().refresh().then(function (ok) {
          if (!ok) throw err;
          return storageOnce(path, opts);
        });
      }
      throw err;
    });
  }
  /* BUG-021：存储错误译成友好文案，裸状态码不外泄 */
  function stMsg(err, fallback) {
    if (!err) return fallback;
    if (err.status === 0) return err.message; /* 超时文案已友好 */
    var blob = String((err.body && (err.body.error || err.body.message)) || '') + ' ' + String(err.message || '');
    if (/not.?found|404/i.test(blob) || err.status === 404 || err.status === 400) return '文件在私有存储中不存在（可能尚未迁移或已被删除）';
    if (err.status === 401) return '登录态已过期，请重新登录后再试';
    if (err.status === 403) return '没有读取私有存储的权限，请先登录';
    if (/too large|payload|exceeded|413/i.test(blob) || err.status === 413) return '文件超过私有存储的单文件上限（50 MB）';
    return fallback;
  }

  /* ---------------- 可见性映射（自取一薄份；列缺失自动降级全公开） ---------------- */
  function loadMap(force) {
    if (!authed()) { S.map = {}; S.mapAt = Date.now(); return Promise.resolve(S.map); }
    if (S.mapBusy) return S.mapBusy;
    if (!force && S.map && (Date.now() - S.mapAt) < 5000) return Promise.resolve(S.map);
    S.mapBusy = req(function () { return SB().table(TABLE, 'select=id,name,url,visibility,storage_path'); })
      .then(function (rows) {
        var m = {};
        (Array.isArray(rows) ? rows : []).forEach(function (r) {
          if (!r || !r.id) return;
          m[r.id] = {
            visibility: r.visibility === 'private' ? 'private' : 'public',
            storage_path: r.storage_path || null,
            url: r.url || '', name: r.name || ''
          };
        });
        S.map = m; S.degraded = false; S.mapAt = Date.now(); S.mapBusy = null;
        scheduleDecorate();
        return S.map;
      })
      .catch(function (err) {
        S.mapBusy = null;
        if (isColErr(err)) {
          /* SQL #51 未执行窗口期：全公开口径降级，不报错不阻断 */
          S.map = {}; S.degraded = true; S.mapAt = Date.now();
          scheduleDecorate();
          return S.map;
        }
        console.warn('[mod-b368] 可见性映射加载失败（沿用旧值）：' + (err && err.message ? err.message : err));
        return S.map || {};
      });
    return S.mapBusy;
  }
  function visOf(id) {
    var r = S.map && S.map[id];
    return (r && r.visibility === 'private') ? 'private' : 'public';
  }

  /* ---------------- 签名 URL 与私有打开 ---------------- */
  function signUrl(storagePath) {
    return storageReq('/object/sign/' + BUCKET + '/' + encPath(storagePath), {
      method: 'POST', body: { expiresIn: SIGN_TTL }
    }).then(function (data) {
      var u = data && (data.signedURL || data.signedUrl || data.url);
      if (!u) throw new Error('签名地址缺失');
      if (/^https?:\/\//i.test(u)) return u;
      return cfg().base + '/storage/v1' + (u.charAt(0) === '/' ? u : '/' + u);
    });
  }
  /* BUG-306 取件通道：Supabase 共享域名（*.supabase.co）Storage 对 HTML 一律改写
     content-type: text/plain（+nosniff+CSP default-src 'none'; sandbox，官方 2024-10-02
     changelog，防存储型 XSS/钓鱼）——签名地址直接导航只显示源码。改为签名成功后同页
     fetch 取回字节 → Blob(text/html) → objectURL 渲染（blob: 与页面同源，不引第三方域）。 */
  var FETCH_TIMEOUT = 30000;        /* 取件超时（BUG-257 纪律）；50MB 上限内 1.4MB 实测秒级 */
  var REVOKE_DELAY = 60000;         /* blob URL 延迟回收——立即 revoke 新标签会拿到死链空白页 */
  function fetchBytes(url) {
    var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timedOut = false, timer = null;
    if (ctl) timer = setTimeout(function () { timedOut = true; try { ctl.abort(); } catch (e) {} }, FETCH_TIMEOUT);
    return fetch(url, { signal: ctl ? ctl.signal : undefined }).then(function (res) {
      if (!res.ok) {
        if (timer) { clearTimeout(timer); timer = null; }
        var err = new Error('storage ' + res.status); /* 与 storageOnce 同形态，供 stMsg 译码 */
        err.status = res.status; err.body = null;
        throw err;
      }
      return res.arrayBuffer().then(function (buf) {
        if (timer) { clearTimeout(timer); timer = null; }
        return buf;
      });
    }).catch(function (netErr) {
      if (timer) { clearTimeout(timer); timer = null; }
      if (timedOut || (netErr && netErr.name === 'AbortError')) {
        var te = new Error('网络超时（' + Math.round(FETCH_TIMEOUT / 1000) + 's），请稍后重试');
        te.status = 0; throw te;
      }
      throw netErr;
    });
  }
  /* blank-first 同步开窗（防弹窗拦截，与 b262/app.js 同口径），再异步「签名→取字节→blob 渲染」 */
  function openPrivatePath(storagePath, name) {
    if (!authed()) { toast('「' + (name || '该素材') + '」是私有素材，登录后才能打开'); return false; }
    if (!storagePath) { toast('这条私有素材缺少存储路径'); return false; }
    var win = window.open('', '_blank');
    if (!win) { toast('浏览器拦下了新标签页，请允许本站弹出窗口后重试'); return false; }
    try {
      win.document.title = name || '私有素材';
      var tip = win.document.createElement('p');
      tip.style.cssText = 'font:13px/1.6 sans-serif;color:#7b8781;padding:24px';
      tip.textContent = '正在取回并渲染「' + (name || '私有素材') + '」（登录态换临时签名地址）…';
      (win.document.body || win.document.documentElement).appendChild(tip);
    } catch (e) {}
    signUrl(storagePath).then(function (full) {
      return fetchBytes(full).then(function (buf) {
        var blobUrl = URL.createObjectURL(new Blob([buf], { type: 'text/html' }));
        S.lastBlob = { path: storagePath, bytes: buf.byteLength, url: blobUrl }; /* QA 字节对账 */
        setTimeout(function () { try { URL.revokeObjectURL(blobUrl); } catch (e) {} }, REVOKE_DELAY);
        try { win.location.href = blobUrl; } catch (e) { window.open(blobUrl, '_blank', 'noopener'); }
      });
    }).catch(function (err) {
      try { win.close(); } catch (e) {}
      toast(stMsg(err, '打开私有素材失败，请稍后重试'));
    });
    return true;
  }
  function openPrivate(id) {
    var rec = S.map && S.map[id];
    if (!rec) { toast('这条挂载记录已不存在'); return; }
    if (rec.visibility !== 'private') {
      /* 映射滞后兜底：按公开口径直开（与 b355 openLink 同语义） */
      var href = rec.url;
      try { href = new URL(rec.url, window.location.href).href; } catch (e) {}
      window.open(href, '_blank', 'noopener');
      return;
    }
    openPrivatePath(rec.storage_path, rec.name);
  }
  /* b262 内置条目（builtin:six-sigma-ch1）打开入口：同一套私有取链路 */
  function openBuiltin() {
    return openPrivatePath(SEED_PATH, '六西格玛 · 第一章');
  }

  /* ---------------- 私有删除（行记录 + 存储对象；两次点击 armed 确认，同 b355 交互） ---------------- */
  function doDeletePrivate(id, btn) {
    var rec = S.map && S.map[id];
    if (btn.getAttribute('data-armed') !== '1') {
      btn.setAttribute('data-armed', '1');
      btn.textContent = '确认删除';
      toast('再点一次「确认删除」即删除清单记录与私有存储中的文件');
      return;
    }
    btn.disabled = true;
    req(function () { return SB().remove(TABLE, 'id=eq.' + encodeURIComponent(id)); })
      .then(function () {
        var done = function () {
          loadMap(true);
          var p = window.ZF_B355; if (p && typeof p.reload === 'function') p.reload();
          toast('已删除私有素材（清单记录与存储文件）');
        };
        if (rec && rec.storage_path) {
          /* 对象删除走 Storage API（storage.* 直写 DELETE 被 protect_delete 拒绝，只能走这里）；
             失败只留孤儿文件不阻断，配额内可容忍 */
          storageReq('/object/' + BUCKET + '/' + encPath(rec.storage_path), { method: 'DELETE', body: {} })
            .then(done, function (err) {
              console.warn('[mod-b368] 存储对象删除失败（清单已删，文件成孤儿）：' + (err && err.message ? err.message : err));
              done();
            });
        } else done();
      })
      .catch(function (err) {
        btn.disabled = false;
        toast('删除失败：' + (err && err.message ? err.message : err));
      });
  }

  /* ---------------- 私有上传 ---------------- */
  function sanitizeName(n) {
    return String(n || '').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'file.html';
  }
  function setMsg(el, text, tone) {
    if (!el) return;
    el.textContent = text || '';
    if (tone) el.setAttribute('data-tone', tone); else el.removeAttribute('data-tone');
  }
  function doUpload() {
    var msg = q('#zfB368Msg');
    if (!authed()) { setMsg(msg, '登录后才能上传私有素材', 'err'); return; }
    if (S.degraded) { setMsg(msg, '服务端存储补丁（SQL #51）尚未执行，暂不能私有上传；可先改用上方「公开链接」挂载', 'err'); return; }
    var fi = q('#zfB368File');
    var f = fi && fi.files && fi.files[0];
    if (!f) { setMsg(msg, '请先选择要上传的 HTML 文件', 'err'); return; }
    if (!/\.html?$/i.test(f.name || '')) { setMsg(msg, '仅支持 .html / .htm 文件（挂载素材域）', 'err'); return; }
    /* 50MB 守卫（免费版单文件上限）：本地先拦，友好提示，不打无谓之请求 */
    if (f.size > MAX_BYTES) {
      setMsg(msg, '文件 ' + (f.size / 1048576).toFixed(1) + ' MB 超过免费版单文件上限 50 MB——请压缩拆分，或改用上方「公开链接」挂载', 'err');
      return;
    }
    var name = String(q('#zfB368Name') ? q('#zfB368Name').value : '').replace(/\s+/g, ' ').trim().slice(0, 60)
      || String(f.name).replace(/\.html?$/i, '').slice(0, 60);
    var desc = String(q('#zfB368Desc') ? q('#zfB368Desc').value : '').trim().slice(0, 200);
    var cat = q('#zfB368Cat') ? q('#zfB368Cat').value : '未分类';
    var spath = 'u/' + Date.now() + '-' + sanitizeName(f.name);
    var btn = q('#zfB368Do');
    if (btn) btn.disabled = true;
    setMsg(msg, '正在上传到私有存储…', null);
    storageReq('/object/' + BUCKET + '/' + encPath(spath), {
      method: 'POST', raw: f, timeout: 60000, /* 大文件放宽时限（uploadAvatar 先例） */
      headers: { 'Content-Type': (f.type || 'text/html'), 'x-upsert': 'true', 'cache-control': 'max-age=31536000' }
    }).then(function () {
      setMsg(msg, '已存进私有存储，正在写入清单…', null);
      return req(function () {
        return SB().insert(TABLE, {
          name: name, url: spath, description: desc, category: cat || '未分类', sort: 0,
          visibility: 'private', storage_path: spath
        }, '*');
      }).catch(function (err) {
        /* 清单写入失败 → 尽力回收已上传对象，不落孤儿文件 */
        return storageReq('/object/' + BUCKET + '/' + encPath(spath), { method: 'DELETE', body: {} })
          .catch(function () {})
          .then(function () {
            if (isColErr(err)) { S.degraded = true; throw new Error('服务端存储补丁（SQL #51）尚未执行，暂不能私有上传；已回收刚上传的文件'); }
            throw err;
          });
      });
    }).then(function () {
      if (btn) btn.disabled = false;
      if (fi) fi.value = '';
      var nm = q('#zfB368Name'); if (nm) nm.value = '';
      var ds = q('#zfB368Desc'); if (ds) ds.value = '';
      setMsg(msg, '已上传并挂载为私有素材「' + name + '」', 'ok');
      toast('已上传并挂载为私有素材「' + name + '」（仅登录可取）');
      loadMap(true);
      var p = window.ZF_B355; if (p && typeof p.reload === 'function') p.reload();
    }).catch(function (err) {
      if (btn) btn.disabled = false;
      setMsg(msg, stMsg(err, '上传失败：' + (err && err.message ? err.message : err)), 'err');
    });
  }

  /* ---------------- 面板装饰（创建子区块 + 行/chip 徽标与分流；幂等，BUG-264 双校验） ---------------- */
  function ensureStyle() {
    if (q('#zfB368Style')) return;
    var st = document.createElement('style');
    st.id = 'zfB368Style';
    st.textContent = [
      'body #zfB368Wrap{margin-top:12px;padding-top:10px;border-top:1px dashed var(--line,#e3e6df);display:flex;flex-direction:column;gap:8px}',
      'body #zfB368Wrap .zf-b368-head strong{font-size:12.5px;color:var(--text,#20302a)}',
      'body #zfB368Wrap .zf-b368-head small{display:block;font-size:11px;color:var(--muted,#7b8781);line-height:1.55;margin-top:2px}',
      'body #zfB368Wrap label{font-size:11.5px;color:var(--muted,#7b8781)}',
      'body #zfB368File,body #zfB368Name,body #zfB368Desc,body #zfB368Cat{width:100%;padding:8px 10px;border:1px solid var(--line,#e3e6df);border-radius:9px;background:var(--surface-2,#f8f8f3);color:var(--text,#20302a);font-size:12.5px;font-family:inherit;box-sizing:border-box}',
      'body #zfB368Desc{min-height:44px;line-height:1.55;resize:vertical}',
      'body #zfB368Wrap .zf-b368-act{display:flex;justify-content:flex-end}',
      'body #zfB368Msg{font-size:11.5px;line-height:1.6;color:var(--muted,#7b8781);word-break:break-word}',
      'body #zfB368Msg[data-tone="err"]{color:#b4362f}',
      'body #zfB368Msg[data-tone="ok"]{color:var(--green,#1f6b4f)}',
      'body .zf-b368-badge{display:inline-block;margin-left:6px;padding:0 6px;border:1px solid var(--line,#e3e6df);border-radius:6px;font-size:10px;color:var(--muted,#7b8781);vertical-align:1px}',
      'body .zf-b368-badge.zf-b368-priv{border-color:#b4362f;color:#b4362f}',
      'body #zfB355Edit .zf-b368-note{font-size:11.5px;color:var(--muted,#7b8781);line-height:1.6;margin:-4px 0 10px}',
      'body #zfB355Edit input[data-b368-ro="1"]{opacity:.65;background:var(--surface,#fffefa)}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);
  }
  function catNames() {
    try {
      var st = JSON.parse(localStorage.getItem(CAT_KEY) || 'null');
      if (st && Array.isArray(st.cats)) return st.cats.map(function (c) { return c && c.name; }).filter(Boolean);
    } catch (e) {}
    return [];
  }
  function fillCatSel(sel) {
    if (!sel) return;
    var names = catNames();
    var html = '<option value="未分类">未分类</option>' + names.map(function (n) {
      return '<option value="' + esc(n) + '">' + esc(n) + '</option>';
    }).join('');
    sel.innerHTML = html;
    sel.value = '未分类';
  }
  function syncUpAuth() {
    var btn = q('#zfB368Do'), fi = q('#zfB368File'), msg = q('#zfB368Msg');
    if (!btn) return;
    if (!authed()) {
      btn.disabled = true; if (fi) fi.disabled = true;
      setMsg(msg, '登录后可上传私有素材（仅登录可取）', null);
      return;
    }
    if (S.degraded) {
      btn.disabled = true; if (fi) fi.disabled = true;
      setMsg(msg, '服务端存储补丁（SQL #51）尚未执行，私有上传暂不可用；公开链接挂载不受影响', null);
      return;
    }
    btn.disabled = false; if (fi) fi.disabled = false;
    if (msg && /登录后可上传私有素材|尚未执行/.test(msg.textContent || '')) setMsg(msg, '', null);
  }
  function injectUploadBlock() {
    var pn = q('#zfExtPanel');
    if (!pn) return;
    var anchor = q('#zfB355Wrap', pn);
    if (!anchor || !anchor.parentNode) return; /* b355 区块未就位，MO 会再来 */
    if (!q('#zfB368Wrap', pn)) {
      var w = document.createElement('div');
      w.id = 'zfB368Wrap';
      w.innerHTML = '<div class="zf-b368-head"><strong>私有素材上传（仅登录可取）</strong>'
        + '<small>与上方「云端链接清单（公开链接）」并列的第二种挂载来源：文件存进私有存储桶（免费版 1GB、单文件 ≤50MB），打开时用登录态换 5 分钟临时签名地址；不登录的任何人——包括知道原仓库地址的——都取不到</small></div>'
        + '<input id="zfB368File" type="file" accept=".html,.htm">'
        + '<input id="zfB368Name" type="text" maxlength="60" placeholder="名称（留空取文件名）">'
        + '<textarea id="zfB368Desc" maxlength="200" placeholder="描述（可选）"></textarea>'
        + '<label for="zfB368Cat">所属大类</label>'
        + '<select id="zfB368Cat"></select>'
        + '<div class="zf-b368-act"><button type="button" class="btn btn-primary btn-sm" id="zfB368Do"><span>上传并挂载为私有素材</span></button></div>'
        + '<div id="zfB368Msg"></div>';
      anchor.parentNode.insertBefore(w, anchor.nextSibling);
      fillCatSel(q('#zfB368Cat', w));
    }
    syncUpAuth();
  }
  /* 单行/chip 装饰：徽标 + 打开/删除控件按可见性分流（双向状态驱动，可逆） */
  function decorateEl(el) {
    var id = el.getAttribute('data-id') || el.getAttribute('data-b355-open') || el.getAttribute('data-b368-open');
    if (!id) return;
    var priv = visOf(id) === 'private';
    /* 徽标（公开/私有一眼可辨） */
    var badge = el.querySelector('.zf-b368-badge');
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'zf-b368-badge';
      var tag = el.querySelector('.zf-b355-tag');
      if (tag && tag.parentNode) tag.parentNode.insertBefore(badge, tag.nextSibling);
      else if (el.classList.contains('zf-ext-chip')) {
        /* 批368-续：chip 徽标必须插在名字 span 之前——b355 paintChips 用 span:last-child
           就地刷新改名后的 chip 文本，appendChild 会抢走 last-child 锚、把新名字写进徽标 */
        var nameSp = el.querySelector('span:last-child');
        if (nameSp) el.insertBefore(badge, nameSp); else el.appendChild(badge);
      }
      else el.appendChild(badge);
    }
    var wantText = priv ? '私有' : '公开';
    if (badge.textContent !== wantText) badge.textContent = wantText;
    if (priv) { if (!badge.classList.contains('zf-b368-priv')) badge.classList.add('zf-b368-priv'); }
    else if (badge.classList.contains('zf-b368-priv')) badge.classList.remove('zf-b368-priv');
    /* 打开控件分流（行内按钮 + chip 自身） */
    var ctrls = [];
    if (el.hasAttribute('data-b355-open') || el.hasAttribute('data-b368-open')) ctrls.push(el);
    qa('[data-b355-open],[data-b368-open]', el).forEach(function (c) { if (ctrls.indexOf(c) < 0) ctrls.push(c); });
    ctrls.forEach(function (c) {
      if (priv) {
        if (c.hasAttribute('data-b355-open')) c.removeAttribute('data-b355-open');
        if (c.getAttribute('data-b368-open') !== id) c.setAttribute('data-b368-open', id);
      } else {
        if (c.hasAttribute('data-b368-open')) c.removeAttribute('data-b368-open');
        if (!c.hasAttribute('data-b355-open')) c.setAttribute('data-b355-open', id);
      }
    });
    /* 删除按钮分流（仅行有；私有行走本模块，连带清存储对象） */
    qa('[data-b355-del],[data-b368-del]', el).forEach(function (d) {
      if (priv) {
        if (d.hasAttribute('data-b355-del')) {
          d.removeAttribute('data-b355-del');
          d.setAttribute('data-b368-del', id);
          d.setAttribute('data-armed', '0');
          d.textContent = '删除';
        }
      } else if (d.hasAttribute('data-b368-del')) {
        d.removeAttribute('data-b368-del');
        d.setAttribute('data-b355-del', id);
        d.setAttribute('data-armed', '0');
        d.textContent = '删除';
      }
    });
  }
  /* 编辑弹窗装饰：私有行 URL 只读 + 换保存钮（只改名称/描述/大类）。
     幂等 marker 全部做完才置位——中途异常（下轮 MO 会再触发）不留半装饰态 */
  function decorateEditModal() {
    var modal = q('#zfB355Edit');
    if (!modal || !S.editId) return;
    if (modal.getAttribute('data-b368-ed') === S.editId) return; /* 幂等 */
    var priv = visOf(S.editId) === 'private';
    if (!priv) { modal.setAttribute('data-b368-ed', S.editId); return; } /* 公开行：b355 原生交互原样 */
    var rec = S.map && S.map[S.editId];
    var urlIn = q('#zfB355EdUrl', modal);
    var save355 = q('#zfB355EdSave', modal);
    if (urlIn) { urlIn.readOnly = true; urlIn.setAttribute('data-b368-ro', '1'); }
    if (urlIn && urlIn.parentNode && !q('#zfB368EdNote', modal)) {
      var note = document.createElement('div');
      note.id = 'zfB368EdNote';
      note.className = 'zf-b368-note';
      note.textContent = '私有素材 · 存储路径 ' + BUCKET + '/' + ((rec && rec.storage_path) || '—')
        + '（只读不可改；公开/私有创建后不可互转，名称/描述/大类可改）';
      urlIn.parentNode.appendChild(note); /* .zf-b355-f 为纵向 flex，落在输入框正下方 */
    }
    if (save355) save355.style.display = 'none';
    var act = q('.zf-b355-act', modal);
    if (act && !q('#zfB368EdSave', modal)) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'btn btn-primary btn-sm'; b.id = 'zfB368EdSave';
      b.innerHTML = '<span>保存修改（私有）</span>';
      act.appendChild(b);
    }
    modal.setAttribute('data-b368-ed', S.editId);
  }
  function savePrivateEdit() {
    var id = S.editId;
    if (!id) return;
    var msg = q('#zfB355EditMsg');
    var name = String(q('#zfB355EdName') ? q('#zfB355EdName').value : '').replace(/\s+/g, ' ').trim().slice(0, 60);
    var desc = String(q('#zfB355EdDesc') ? q('#zfB355EdDesc').value : '').trim().slice(0, 200);
    var cat = q('#zfB355EdCat') ? q('#zfB355EdCat').value : '未分类';
    if (!name) { setMsg(msg, '名称不能为空', 'err'); return; }
    var btn = q('#zfB368EdSave');
    if (btn) btn.disabled = true;
    /* 私有行只 PATCH 三字段：url/visibility/storage_path 不动（模式不可互转） */
    req(function () { return SB().update(TABLE, 'id=eq.' + encodeURIComponent(id), { name: name, description: desc, category: cat || '未分类' }, true); })
      .then(function () {
        if (btn) btn.disabled = false;
        var U = ZM.u; if (U && U.close) U.close('zfB355Edit');
        S.editId = null;
        loadMap(true);
        var p = window.ZF_B355; if (p && typeof p.reload === 'function') p.reload();
        toast('已保存「' + name + '」（' + (cat || '未分类') + '）');
      })
      .catch(function (err) {
        if (btn) btn.disabled = false;
        setMsg(msg, '保存失败：' + (err && err.message ? err.message : err), 'err');
      });
  }
  function decorate() {
    ensureStyle();
    injectUploadBlock();
    qa('[data-b355="1"]').forEach(function (el) {
      try { decorateEl(el); } catch (e) { console.warn('[mod-b368] 装饰单行失败：' + (e && e.message)); }
    });
    decorateEditModal();
  }
  function scheduleDecorate() {
    if (S.decTimer) return;
    S.decTimer = setTimeout(function () {
      S.decTimer = null;
      try { decorate(); } catch (e) { console.warn('[mod-b368] 装饰失败：' + (e && e.message)); }
    }, 30);
  }

  /* ---------------- 事件（window 捕获相位；只接自己改写的控件，公开行一律放行） ---------------- */
  function onWinClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var op = t.closest('[data-b368-open]');
    if (op) { e.preventDefault(); e.stopPropagation(); openPrivate(op.getAttribute('data-b368-open')); return; }
    var dl = t.closest('[data-b368-del]');
    if (dl) { e.preventDefault(); e.stopPropagation(); doDeletePrivate(dl.getAttribute('data-b368-del'), dl); return; }
    if (t.closest('#zfB368EdSave')) { e.preventDefault(); e.stopPropagation(); savePrivateEdit(); return; }
    if (t.closest('#zfB368Do')) { e.preventDefault(); e.stopPropagation(); doUpload(); return; }
    /* 编辑入口：不拦（b355 先注册先开弹窗，且同为 window 捕获不受 stopPropagation 影响），
       只记录 id 并就地装饰——openEdit 是同步建 DOM，此处直接装饰即可 */
    var ed = t.closest('[data-b355-edit]');
    if (ed) {
      S.editId = ed.getAttribute('data-b355-edit');
      try { decorateEditModal(); } catch (e2) {}
      return;
    }
  }
  function onMut(recs) {
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (r.type === 'attributes') {
        if (r.target && r.target.id === 'zfExtPanel' && r.target.hidden === false) {
          loadMap(false);
          scheduleDecorate();
        }
        continue;
      }
      if (r.type === 'childList') { scheduleDecorate(); return; }
    }
  }

  ZM.define('b368', {
    init: function (api) {
      A = api;
      ensureStyle();
      window.addEventListener('click', onWinClick, true);
      if (window.MutationObserver && document.body) {
        var mo = new MutationObserver(onMut);
        mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
      }
      loadMap(true);
      scheduleDecorate();
      if (typeof ZM.on === 'function') ZM.on('render', function () { loadMap(false); scheduleDecorate(); });
      /* 探针：QA/冒烟用 */
      window.ZF_B368 = {
        version: 'b368',
        degraded: function () { return S.degraded; },
        map: function () {
          var o = {};
          Object.keys(S.map || {}).forEach(function (k) {
            o[k] = { visibility: S.map[k].visibility, storage_path: S.map[k].storage_path };
          });
          return o;
        },
        visOf: visOf,
        reloadMap: function () { return loadMap(true); },
        decorate: function () { decorate(); },
        openPrivate: openPrivate,
        openBuiltin: openBuiltin,
        sign: function (p) { return signUrl(p); },
        lastBlob: function () { return S.lastBlob; }, /* BUG-306 字节对账探针 */
        MAX_BYTES: MAX_BYTES
      };
    }
  });
})();
