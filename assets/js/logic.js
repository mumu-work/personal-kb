/**
 * 纯逻辑层：不碰网络、不碰 DOM。
 * 所有函数都可在浏览器与 Node 里直接跑，测试用 Node 内置 assert。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else Object.assign((root.KBL = root.KBL || {}), factory());
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STATUS = ['未整理', '整理中', '已整理', '待补充', '待确认'];
  var MASTERY = ['未学', '在学', '能讲清'];
  var LINK_KINDS = ['上游', '下游', '相似', '对比', '案例', '引用', '疑问'];
  var INVERSE = { 上游: '下游', 下游: '上游' };

  /* ---------------- 基础度量 ---------------- */

  function byteSize(s) {
    if (s === null || s === undefined || s === '') return 0;
    var str = String(s);
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str).length;
    return Buffer.byteLength(str, 'utf8');
  }

  function formatBytes(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function formatTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function relTime(iso) {
    if (!iso) return '';
    var t = new Date(iso).getTime();
    if (isNaN(t)) return '';
    var diff = Date.now() - t;
    if (diff < 60000) return '刚刚';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
    if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
    if (diff < 86400000 * 7) return Math.floor(diff / 86400000) + ' 天前';
    return formatTime(iso).slice(0, 10);
  }

  /* ---------------- 编号 ---------------- */

  /** 「2.3 需求判断」→ { code: '2.3', title: '需求判断' } */
  function extractCode(raw, fallbackCode) {
    var s = String(raw === null || raw === undefined ? '' : raw).trim();
    fallbackCode = fallbackCode || '';
    var m = s.match(/^([0-9]+(?:\.[0-9]+)*)\s*[\.、,，:：]?\s*(.*)$/);
    if (m && m[2]) return { code: m[1], title: m[2].trim(), hasCode: true };
    if (m && !m[2]) return { code: m[1], title: '', hasCode: true };
    return { code: fallbackCode, title: s, hasCode: false };
  }

  /* ---------------- 标签 ---------------- */

  function normalizeTags(input) {
    var arr = [];
    if (Array.isArray(input)) arr = input;
    else if (typeof input === 'string') arr = input.split(/[,，、;；\s]+/);
    var seen = Object.create(null);
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var t = String(arr[i] === null || arr[i] === undefined ? '' : arr[i]).trim().replace(/^#/, '');
      if (!t) continue;
      if (t.length > 20) t = t.slice(0, 20);
      if (seen[t]) continue;
      seen[t] = true;
      out.push(t);
      if (out.length >= 12) break;
    }
    return out;
  }

  /* ---------------- 关联方向 ---------------- */

  /** 反向展示时把「上游」读成「下游」，其余对称 */
  function invertKind(kind) { return INVERSE[kind] || kind; }

  /* ---------------- 导入模板解析 ---------------- */

  var TEMPLATE_SAMPLE = [
    '# 模块：产品方法论',
    '> 一句话简介：把需求判断、方案取舍、复盘沉淀串成一条线',
    '',
    '## 1.1 需求判断',
    '原大纲：先判断值不值得做，再判断怎么做。',
    '',
    '- 用户价值 / 商业价值 / 实现成本 三项打分',
    '- 三项都低于 3 分直接不做',
    '',
    '### 我的理解',
    '打分不是为了精确，是为了逼自己把「值不值」写下来，避免靠感觉拍板。',
    '',
    '### 标签',
    '需求, 判断, 取舍',
    '',
    '## 1.2 方案取舍',
    '原大纲：方案对比表，列出至少两个备选。',
    '',
    '### 我的理解',
    '只写一个方案等于没做取舍。',
    '',
    '### 标签',
    '方案',
    ''
  ].join('\n');

  /**
   * 解析用户粘贴的模板文本。
   * 支持：`# 模块：X` / `> 简介` / `## 1.1 标题` / `### 我的理解` / `### 标签` / `### 扩展：X`
   * 任何无法识别的内容都会保留在原大纲里，绝不静默丢弃。
   */
  function parseTemplate(text) {
    var src = String(text === null || text === undefined ? '' : text).replace(/\r\n?/g, '\n');
    var lines = src.split('\n');
    var out = { moduleName: '', intro: '', nodes: [], warnings: [], chars: src.length };
    var cur = null;
    var section = 'raw';
    var extIndex = null;
    var seenHeading = false;

    function flush() {
      if (!cur) return;
      cur.bodyRaw = cur.bodyRaw.replace(/\s+$/, '');
      cur.bodyNote = cur.bodyNote.replace(/\s+$/, '');
      for (var i = 0; i < cur.ext.length; i++) cur.ext[i].text = cur.ext[i].text.replace(/\s+$/, '');
      cur.ext = cur.ext.filter(function (e) { return e.text.trim() || e.label.trim(); });
      if (!cur.title) cur.title = '（未命名节点）';
      out.nodes.push(cur);
      cur = null;
      section = 'raw';
      extIndex = null;
    }

    function startNode(line) {
      flush();
      var r = extractCode(line.replace(/^##\s+/, ''), '');
      cur = {
        code: r.code,
        title: r.title,
        bodyRaw: '',
        bodyNote: '',
        ext: [],
        tags: []
      };
      seenHeading = true;
    }

    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i];
      var line = raw.replace(/\s+$/, '');

      if (/^#\s+/.test(line) && !/^##/.test(line)) {
        var name = line.replace(/^#\s+/, '').replace(/^模块\s*[:：]\s*/, '').trim();
        if (out.moduleName && out.moduleName !== name) {
          out.warnings.push('出现多个模块标题，只取第一个「' + out.moduleName + '」，后面的「' + name + '」忽略');
        } else if (!out.moduleName) {
          out.moduleName = name;
        }
        continue;
      }

      if (/^##\s+/.test(line)) { startNode(line); continue; }

      if (/^###\s+/.test(line)) {
        var head = line.replace(/^###\s+/, '').trim();
        if (!cur) { out.warnings.push('「### ' + head + '」出现在任何节点之前，已忽略'); continue; }
        if (/^我的理解|个人理解|自己的话/.test(head)) { section = 'note'; extIndex = null; continue; }
        if (/^标签/.test(head)) { section = 'tags'; extIndex = null; continue; }
        var em = head.match(/^扩展\s*[:：]?\s*(.*)$/);
        if (em) {
          section = 'ext';
          cur.ext.push({ label: (em[1] || '扩展').trim(), text: '' });
          extIndex = cur.ext.length - 1;
          continue;
        }
        // 其它三级标题保留在正文里，不丢
        if (section === 'note') cur.bodyNote += '### ' + head + '\n';
        else if (section === 'ext' && extIndex !== null) cur.ext[extIndex].text += '### ' + head + '\n';
        else cur.bodyRaw += '### ' + head + '\n';
        continue;
      }

      // 模块简介：紧跟在模块标题后的引用行
      if (!cur && /^>\s?/.test(line) && !out.intro) {
        out.intro = line.replace(/^>\s?/, '').replace(/^一句话简介\s*[:：]\s*/, '').trim();
        continue;
      }

      if (!cur) continue;

      if (section === 'tags') {
        if (!line.trim()) continue;
        cur.tags = normalizeTags(cur.tags.concat(normalizeTags(line)));
        continue;
      }
      if (section === 'note') { cur.bodyNote += line + '\n'; continue; }
      if (section === 'ext' && extIndex !== null) { cur.ext[extIndex].text += line + '\n'; continue; }
      cur.bodyRaw += line + '\n';
    }
    flush();

    if (!out.moduleName) out.warnings.push('没有找到「# 模块：名称」这一行，导入时会用「未命名模块」');
    if (!out.nodes.length) out.warnings.push('没有解析到任何「## 编号 标题」节点，这份内容不会被写入');

    out.stats = {
      nodeCount: out.nodes.length,
      tags: out.nodes.reduce(function (n, x) { return n + x.tags.length; }, 0),
      chars: out.nodes.reduce(function (n, x) {
        return n + byteSize(x.bodyRaw) + byteSize(x.bodyNote) +
          x.ext.reduce(function (a, e) { return a + byteSize(e.text); }, 0);
      }, 0),
      withNote: out.nodes.filter(function (x) { return x.bodyNote.trim(); }).length
    };
    return out;
  }

  /* ---------------- 树 ---------------- */

  function buildTree(rows) {
    var byId = Object.create(null);
    var list = rows.map(function (r) { return Object.assign({}, r); });
    list.forEach(function (n) { n.children = []; byId[String(n.id)] = n; });
    var roots = [];
    list.forEach(function (n) {
      var pid = n.parent_id === null || n.parent_id === undefined ? null : String(n.parent_id);
      if (pid && byId[pid]) byId[pid].children.push(n);
      else roots.push(n);
    });
    var cmp = function (a, b) {
      var sa = Number(a.sort) || 0, sb = Number(b.sort) || 0;
      if (sa !== sb) return sa - sb;
      return Number(a.id) - Number(b.id);
    };
    (function sortAll(arr) {
      arr.sort(cmp);
      arr.forEach(function (x) { sortAll(x.children); });
    })(roots);
    return roots;
  }

  function flattenTree(roots, depth) {
    var out = [];
    (function walk(arr, d) {
      arr.forEach(function (n) {
        out.push({ node: n, depth: d });
        walk(n.children || [], d + 1);
      });
    })(roots, depth || 0);
    return out;
  }

  /** 环检测：把 id 挂到 newParentId 下面会不会成环 */
  function wouldCycle(rows, id, newParentId) {
    if (!newParentId) return false;
    if (String(id) === String(newParentId)) return true;
    var byId = Object.create(null);
    rows.forEach(function (r) { byId[String(r.id)] = r; });
    var cursor = String(newParentId);
    var guard = 0;
    while (cursor && byId[cursor] && guard++ < 500) {
      if (cursor === String(id)) return true;
      cursor = byId[cursor].parent_id === null || byId[cursor].parent_id === undefined
        ? '' : String(byId[cursor].parent_id);
    }
    return false;
  }

  /* ---------------- 摘要 ---------------- */

  /** 去掉 Markdown 记号，但保留词内的连字符（ZP-SEARCH-1 这类标识不能被拆开） */
  function plain(s) {
    return String(s || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      .replace(/^\s{0,3}[>\-*+]\s+/gm, '')
      .replace(/\*\*|__|`/g, '')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{2,}/g, '\n')
      .trim();
  }

  /** 句子级去重：重复的句子只留第一次，避免摘要里出现同一句话两遍 */
  function dedupeSentences(text) {
    var parts = String(text || '').split(/(?<=[。！？!?；;])|\n/);
    var seen = Object.create(null);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var s = parts[i].trim();
      if (!s) continue;
      var key = s.replace(/[\s，。、；：,.;:!?！？]/g, '');
      if (!key) continue;
      if (seen[key]) continue;
      seen[key] = true;
      out.push(s);
    }
    return out.join('');
  }

  /**
   * 摘要：先去重再截取，并保证命中词一定出现在结果里。
   * 之前的问题就是先截断后判断，关键词落在截断点之后就丢了。
   */
  function summarize(text, keyword, width) {
    width = width || 90;
    var flat = plain(text);
    if (!flat) return '';
    var kw = keyword ? String(keyword).toLowerCase() : '';
    var pool = dedupeSentences(flat) || flat;
    var idx = kw ? pool.toLowerCase().indexOf(kw) : -1;
    if (kw && idx < 0) { pool = flat; idx = flat.toLowerCase().indexOf(kw); }

    function cut(from, span) {
      var piece = pool.slice(from, from + span);
      var cleaned = dedupeSentences(piece) || piece;
      return (from > 0 ? '…' : '') + cleaned + (pool.length > from + cleaned.length ? '…' : '');
    }

    var start = 0;
    if (idx > width * 0.4) start = Math.max(0, idx - Math.floor(width * 0.35));
    var out = cut(start, Math.round(width * 1.8));
    if (kw && out.toLowerCase().indexOf(kw) < 0 && idx >= 0) {
      var centered = Math.max(0, idx - Math.floor(width * 0.3));
      out = cut(centered, Math.round(width * 1.4));
    }
    return out;
  }

  /* ---------------- 统计 ---------------- */

  function countBy(rows, key) {
    var out = Object.create(null);
    (rows || []).forEach(function (r) {
      var k = r[key] === null || r[key] === undefined ? '' : r[key];
      out[k] = (out[k] || 0) + 1;
    });
    return out;
  }

  function nodeBytes(n) {
    if (!n) return 0;
    return byteSize(n.body_raw) + byteSize(n.body_note) + byteSize(JSON.stringify(n.body_ext || []));
  }

  function sumBytes(rows) {
    return (rows || []).reduce(function (a, n) { return a + nodeBytes(n); }, 0);
  }

  /** 模块卡片的六项数据，全部从同一份行数据算出来 */
  function moduleStats(modules, nodes) {
    var map = Object.create(null);
    modules.forEach(function (m) {
      map[String(m.id)] = {
        total: 0, done: 0, pending: 0, doing: 0, sensitive: 0, bytes: 0,
        byStatus: { 未整理: 0, 整理中: 0, 已整理: 0, 待补充: 0, 待确认: 0 }
      };
    });
    nodes.forEach(function (n) {
      var s = map[String(n.module_id)];
      if (!s) return;
      s.total++;
      if (s.byStatus[n.status] !== undefined) s.byStatus[n.status]++;
      else s.byStatus['未整理']++;
      if (n.status === '已整理') s.done++;
      if (n.status === '整理中') s.doing++;
      if (n.status === '待确认') s.pending++;
      if (n.sensitive) s.sensitive++;
      s.bytes += nodeBytes(n);
    });
    return map;
  }

  /* ---------------- 导出载荷 ---------------- */

  function buildExport(payload, now) {
    var stamp = now || new Date();
    return {
      app: 'zhifan',
      schema: 2,
      exportedAt: stamp.toISOString(),
      modules: payload.modules || [],
      nodes: payload.nodes || [],
      links: payload.links || [],
      versions: payload.versions || [],
      batches: payload.batches || []
    };
  }

  function exportFileName(now) {
    var d = now || new Date();
    return 'zhifan-backup-' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) +
      '-' + pad2(d.getHours()) + pad2(d.getMinutes()) + '.json';
  }

  return {
    STATUS: STATUS,
    MASTERY: MASTERY,
    LINK_KINDS: LINK_KINDS,
    TEMPLATE_SAMPLE: TEMPLATE_SAMPLE,
    byteSize: byteSize,
    formatBytes: formatBytes,
    formatTime: formatTime,
    relTime: relTime,
    extractCode: extractCode,
    normalizeTags: normalizeTags,
    invertKind: invertKind,
    parseTemplate: parseTemplate,
    buildTree: buildTree,
    flattenTree: flattenTree,
    wouldCycle: wouldCycle,
    dedupeSentences: dedupeSentences,
    summarize: summarize,
    countBy: countBy,
    nodeBytes: nodeBytes,
    sumBytes: sumBytes,
    moduleStats: moduleStats,
    buildExport: buildExport,
    exportFileName: exportFileName
  };
});
