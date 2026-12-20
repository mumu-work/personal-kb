/* 批次三八八（性能优化·冷启动提速）：多通道引导器 app/boot-b388.js
   [是什么] index.html 中替代 app/app.js 静态标签的引导脚本（唯一被改的一行 HTML）。
     先取同域清单 app/mod-manifest-b388.json（tools/gen_mod_manifest_b388.py 生成，
     内含 app.js + ZF_MOD_FILES 全部模块 + mod-project.js 的字节数与 sha256），
     再把这 66 个文件分配到多条并行通道下载：github.io 同源 + jsDelivr 四域名
     （cdn/fastly/gcore/testingcf，按清单 commit 钉版、不可变），逐文件 sha256
     校验。app.js 校验通过即内联执行（sourceURL 保留调试文件名），模块文本交给
     app.js 的 loadMods（批388 v2）按注册序泵式内联执行。
   [为什么] 批388 瀑布诊断实测：本链路每连接限速 ~10KB/s，HTTP/2 多路复用把全部
     请求塞进单连接——app.js（198KB gz）单流 ~20s、64 模块（465KB gz）再 40~60s，
     冷启动 readyMs 实测 58~86s。多源多连接吞吐线性叠加（实测 3 同源连接 39KB/s、
     6 跨源连接 125KB/s），是唯一不动 app.js 本体就能破 20s 的路径。
   [安全网（降级链，任何一环失败都不许站死）]
     ① crypto.subtle / fetch 不可用 → degraded + 原生 <script src="app/app.js">；
     ② 清单拉取失败 → 同上（全站行为与批388 前逐字节一致）；
     ③ 单文件某通道失败/超时/sha256 失配 → 换下一通道重试；
     ④ app.js 所有通道皆败 → 原生 <script src="app/app.js"> 兜底；
     ⑤ 模块所有通道皆败 → texts[rel]=null，loadMods 内同域 fetch 再败则计 failed
        跳过（与原生 onerror 同语义），其余模块照常，ready 不受影响；
     ⑥ 清单陈旧（漏重新生成）→ 通道钉版内容与清单自洽、可执行；同源锚副本哈希
        与清单不一致时置 stats.skew=true 并 console.error（部署健康探针卡口），
        但绝不执行与清单不符的字节。
   [hook] window.ZF_B388_LANES（冒烟覆盖通道：[{id, base}]，URL=base+'/'+rel）、
     window.ZF_B388_TIMEOUT_MS（单通道单次尝试超时，默认 12000）。 */
(function () {
  'use strict';

  var V = 1;
  var MANIFEST_URL = 'app/mod-manifest-b388.json';
  var APPJS = 'app/app.js';
  var TIMEOUT_MS = (Number(window.ZF_B388_TIMEOUT_MS) > 0) ? Number(window.ZF_B388_TIMEOUT_MS) : 12000;

  var ZB = window.ZF_B388 = {
    v: V,
    degraded: false,          /* true → loadMods 走原生标签路径 */
    texts: {},                /* rel → {ok:true,text,lane,ms,bytes} 或 {ok:false} */
    pend: {},                 /* rel → Promise（在途） */
    stats: { files: 0, done: 0, failed: 0, laneBytes: {}, laneOk: {}, fallbacks: 0, skew: false, startedAt: Date.now() },
    probe: null, take: null
  };

  /* ---------- 基础能力判据：缺一即整体降级 ---------- */
  function nativeAppJs() {
    var s = document.createElement('script');
    s.src = APPJS;
    s.async = false;
    (document.head || document.documentElement).appendChild(s);
  }
  function degrade(reason) {
    ZB.degraded = reason || true;
    console.warn('[b388] 引导降级（' + reason + '），回退原生加载');
    nativeAppJs();
  }
  if (!window.fetch || !window.Promise) { degrade('no-fetch'); return; }
  if (!window.crypto || !window.crypto.subtle || !window.TextDecoder) { degrade('no-subtle'); return; }

  function sha256hex(buf) {
    return window.crypto.subtle.digest('SHA-256', buf).then(function (dig) {
      var b = new Uint8Array(dig), h = '';
      for (var i = 0; i < b.length; i++) h += (b[i] < 16 ? '0' : '') + b[i].toString(16);
      return h;
    });
  }

  /* ---------- 通道表 ---------- */
  function buildLanes(manifest) {
    if (Array.isArray(window.ZF_B388_LANES) && window.ZF_B388_LANES.length) {
      return window.ZF_B388_LANES.map(function (l) {
        return { id: l.id || l.base, url: function (rel) { return l.base.replace(/\/$/, '') + '/' + rel; } };
      });
    }
    var repo = manifest.repo || 'mumu-work/personal-kb';
    var commit = manifest.commit;
    var gh = function (host) {
      return { id: host, url: function (rel) { return 'https://' + host + '/gh/' + repo + '@' + commit + '/' + rel; } };
    };
    return [
      { id: 'jsd-gcore', url: gh('gcore.jsdelivr.net').url },
      { id: 'origin', url: function (rel) { return rel; } },
      { id: 'jsd-cf', url: gh('testingcf.jsdelivr.net').url },
      { id: 'jsd-cdn', url: gh('cdn.jsdelivr.net').url },
      { id: 'jsd-fastly', url: gh('fastly.jsdelivr.net').url }
    ];
  }

  /* ---------- 单文件：带超时的通道顺序尝试 + 校验 ---------- */
  function fetchLane(lane, rel, timeoutMs) {
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, timeoutMs);
    var t0 = Date.now();
    return fetch(lane.url(rel), { signal: ctl.signal, credentials: 'omit', cache: 'default' })
      .then(function (res) {
        if (!res.ok) throw new Error('http-' + res.status);
        return res.arrayBuffer();
      })
      .then(function (buf) {
        clearTimeout(timer);
        return { buf: buf, ms: Date.now() - t0, lane: lane.id };
      }, function (err) {
        clearTimeout(timer);
        throw err;
      });
  }

  function loadFile(rel, meta, lanes, laneIdx) {
    var order = [];
    for (var i = 0; i < lanes.length; i++) order.push(lanes[(laneIdx + i) % lanes.length]);
    var attempt = 0;
    function next() {
      if (attempt >= order.length) {
        ZB.stats.failed++;
        ZB.texts[rel] = { ok: false };
        return null;
      }
      var lane = order[attempt++];
      return fetchLane(lane, rel, TIMEOUT_MS).then(function (r) {
        if (meta && r.buf.byteLength !== meta.s) throw new Error('size-' + r.buf.byteLength + '!==' + meta.s);
        if (!meta) return { text: new TextDecoder('utf-8').decode(r.buf), ms: r.ms, lane: r.lane, bytes: r.buf.byteLength, unverified: true };
        return sha256hex(r.buf).then(function (h) {
          if (h !== meta.h) throw new Error('sha256-mismatch');
          return { text: new TextDecoder('utf-8').decode(r.buf), ms: r.ms, lane: r.lane, bytes: r.buf.byteLength };
        });
      }).then(function (ok) {
        ZB.stats.done++;
        ZB.stats.laneBytes[ok.lane] = (ZB.stats.laneBytes[ok.lane] || 0) + ok.bytes;
        ZB.stats.laneOk[ok.lane] = (ZB.stats.laneOk[ok.lane] || 0) + 1;
        ZB.texts[rel] = { ok: true, text: ok.text, lane: ok.lane, ms: ok.ms, bytes: ok.bytes };
        return ok;
      }, function () {
        ZB.stats.fallbacks++;
        return next();
      });
    }
    return next();
  }

  /* ---------- take()：loadMods / mod-project 注入器的消费口 ---------- */
  /* cb(textOrNull)：已 settle 立即（同步）回调；在途挂 promise；未调度返回 false */
  ZB.take = function (rel, cb) {
    var t = ZB.texts[rel];
    if (t) { cb(t.ok ? t.text : null); return true; }
    var p = ZB.pend[rel];
    if (!p) return false;
    p.then(function () {
      var tt = ZB.texts[rel];
      cb(tt && tt.ok ? tt.text : null);
    });
    return true;
  };
  ZB.probe = function () {
    var s = ZB.stats;
    return {
      v: V, degraded: ZB.degraded, files: s.files, done: s.done, failed: s.failed,
      fallbacks: s.fallbacks, skew: s.skew, laneBytes: s.laneBytes, laneOk: s.laneOk,
      elapsedMs: Date.now() - s.startedAt
    };
  };

  /* ---------- app.js：校验后内联执行；全通道皆败→原生标签兜底 ---------- */
  function execInline(rel, text) {
    var s = document.createElement('script');
    s.setAttribute('data-zf-b388', rel);
    s.textContent = text + '\n//# sourceURL=' + rel;
    (document.head || document.documentElement).appendChild(s);
  }

  function start(manifest) {
    var lanes = buildLanes(manifest);
    var files = Object.keys(manifest.files || {});
    ZB.stats.files = files.length;

    /* app.js 固定首通道（独占一条快通道），模块按序轮转到其余通道——
       同源通道此时已无 app.js 占用（10KB/s 白捡一条通道），一并轮转。
       BUG-310：单车道（lanes.length<2，如源站自测模式的 ZF_B388_LANES 覆写）
       没有可轮换的「其余通道」，必须全部固定首通道——否则 i % (lanes.length-1)
       = i % 0 = NaN，lanes[NaN]=undefined，fetchLane 同步抛 TypeError 被入口
       catch 成 degrade('start-error')，泵机被静默关闭。多车道（≥2）口径不变。 */
    files.forEach(function (rel, i) {
      var laneIdx = (rel === APPJS || lanes.length < 2) ? 0 : (1 + (i % (lanes.length - 1)));
      ZB.pend[rel] = loadFile(rel, manifest.files[rel], lanes, laneIdx);
    });

    /* app.js 的就绪驱动执行；执行只发生在校验通过后 */
    ZB.pend[APPJS].then(function () {
      var t = ZB.texts[APPJS];
      if (t && t.ok) {
        try { execInline(APPJS, t.text); }
        catch (e) { console.error('[b388] app.js 内联执行失败，回退原生标签', e); nativeAppJs(); }
      } else {
        console.error('[b388] app.js 全通道失败/失配，回退原生标签');
        nativeAppJs();
      }
    });

    /* 同源锚：另取一份 app.js 与清单对账——不一致即清单陈旧（skew），
       只检测不阻断（钉版通道与清单自洽；锚慢时不挡快路径） */
    fetchLane({ id: 'anchor', url: function (rel) { return rel; } }, APPJS, TIMEOUT_MS * 3)
      .then(function (r) {
        return sha256hex(r.buf).then(function (h) {
          if (manifest.files[APPJS] && h !== manifest.files[APPJS].h) {
            ZB.stats.skew = true;
            console.error('[b388] 清单陈旧：同源 app.js 与清单不一致（集成部署漏跑 tools/gen_mod_manifest_b388.py？）');
          }
        });
      }, function () { /* 锚失败只失检测，不影响加载 */ });
  }

  /* ---------- 入口：先取同域清单 ---------- */
  fetch(MANIFEST_URL, { credentials: 'same-origin', cache: 'default' })
    .then(function (res) {
      if (!res.ok) throw new Error('http-' + res.status);
      return res.json();
    })
    .then(function (manifest) {
      if (!manifest || manifest.v !== V || !manifest.files || !manifest.files[APPJS]) {
        degrade('manifest-bad');
        return;
      }
      try { start(manifest); }
      catch (e) { console.error('[b388] start 异常', e); degrade('start-error'); }
    }, function () {
      degrade('manifest-fetch');
    });
})();
