/* 模板解析器 —— 纯函数，无 DOM 依赖，可在 Node 下直接单测。
   规范：v3.1 设计 10.1（M9-F01/F04/F05/F06/F09/F10） */
(function (root) {
  'use strict';

  var FIELD_WHITELIST = {
    '原大纲': '原大纲',
    '原有检验标准': '原大纲',
    '我的理解': '我的理解',
    '易混淆': '易混淆',
    '易混淆/对比': '易混淆',
    '例子与案例': '例子与案例',
    '我的回答/结论': '回答结论',
    '我的回答': '回答结论',
    '待确认': '待确认',
    '位置说明': '位置说明',
    '位置说明与目的': '位置说明',
    '自定义扩展': '自定义'
  };

  var CONTROL_FIELDS = {
    '关联': true,
    '来源': true,
    '状态': true,
    '模板版本': true,
    '掌握状态': true,
    '编号': true,
    '标签': true
  };

  function hash(str) {
    var h = 5381, i;
    for (i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return 'h' + h.toString(16);
  }

  function splitPipe(s) {
    return s.split('｜').map(function (x) { return x.trim(); });
  }

  /* 标签行允许 ｜、逗号、顿号、分号、空白 混用 */
  function splitTags(s) {
    return String(s || '').split(/[｜|,，、;；\s]+/)
      .map(function (x) { return x.trim(); })
      .filter(function (x) { return !!x; });
  }

  var NUM_PREFIX = /^(\d+(?:\.\d+)*)(?:[.、,，]|\s)+([\s\S]*)$/;

  function parseTitle(raw) {
    var t = raw.trim();
    var m = t.match(NUM_PREFIX);
    if (m && m[2].trim()) return { number: m[1], title: m[2].trim() };
    return { number: null, title: t };
  }

  function isFence(line) { return /^\s*```/.test(line); }
  function isChatShell(line) {
    var s = line.trim();
    if (!s) return false;
    return /^(以下是|下面是我|整理如下|好的[，,。]|希望这份|如需|如果需要)/.test(s) ||
           /^(用户|助手|我)[:：]/.test(s) || /^【?(对话|问答|chat)/i.test(s);
  }

  function parseTemplate(text, options) {
    options = options || {};
    var lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    var nodes = [];
    var modules = [];
    var relations = [];
    var unrecognized = [];
    var currentModule = null;
    var levelStack = {};      // level -> node
    var currentNode = null;
    var lastBlock = null;
    var inFence = false;
    var nodeSeq = 0, moduleSeq = 0;
    var nodeTagSet = {};
    var framework = (options.moduleName || null);

    function ensureModule(name) {
      var exists = modules.filter(function (m) { return m.name === name; })[0];
      if (!exists) {
        exists = { tmp: 'm' + (++moduleSeq), name: name, intro: null, note: null };
        modules.push(exists);
      }
      currentModule = exists;
      return exists;
    }

    function newNode(parsed, level) {
      var n = {
        tmp: 'n' + (++nodeSeq),
        moduleTmp: currentModule ? currentModule.tmp : null,
        parentTmp: level > 2 && levelStack[level - 1] ? levelStack[level - 1].tmp : null,
        number: parsed.number,
        title: parsed.title,
        level: level,
        status: '未整理',
        tags: [],
        blocks: [],
        relations: []
      };
      nodes.push(n);
      levelStack[level] = n;
      Object.keys(levelStack).forEach(function (k) {
        if (Number(k) > level) delete levelStack[k];
      });
      currentNode = n;
      return n;
    }

    function pushBlock(node, type, title, line) {
      var b = { type: type, title: title || null, content: line };
      node.blocks.push(b);
      lastBlock = b;
      return b;
    }

    for (var idx = 0; idx < lines.length; idx++) {
      var raw = lines[idx];
      var line = raw.trim();

      if (isFence(line)) { inFence = !inFence; continue; }
      if (!line) { lastBlock = null; continue; }

      if (line.charAt(0) === '#') {
        var hashes = line.match(/^#+/)[0];
        var level = hashes.length;
        if (level > 6) level = 6;
        var parsed = parseTitle(line.slice(hashes.length));
        if (!parsed.title) { unrecognized.push({ line: idx + 1, text: line, reason: '标题为空' }); continue; }
        if (level === 1 && !parsed.number) {
          var modName = framework || parsed.title;
          ensureModule(modName);
          currentNode = null;
          levelStack = { 1: { tmp: null, title: modName } };
        } else {
          /* BUG-088（M9-F07）：一级标题带编号（「# 1.1 节点甲」）是节点，不是模块。
             新建场景的草稿常常只写一条编号一级标题，旧实现把它当模块 → 逐条预览恒 0 行。 */
          newNode(parsed, level === 1 ? 2 : level);
        }
        continue;
      }

      var fieldMatch = line.match(/^\[([^\]]+)\]\s*(.*)$/);
      if (fieldMatch) {
        var field = fieldMatch[1].trim();
        var body = fieldMatch[2].trim();

        if (field === '关联') {
          var parts = splitPipe(body);
          if (parts.length < 2 || !parts[0]) {
            unrecognized.push({ line: idx + 1, text: line, reason: '关联行缺类型或目标' });
          } else if (!currentNode) {
            unrecognized.push({ line: idx + 1, text: line, reason: '关联行没有归属节点' });
          } else {
            relations.push({
              fromTmp: currentNode.tmp,
              type: parts[0],
              toText: parts[1] || '',
              note: parts.slice(2).join('｜')
            });
            currentNode.relations.push(relations.length - 1);
          }
          lastBlock = null;
          continue;
        }

        if (field === '来源') {
          /* BUG-117（M9-F31）：解析器识别出的「[来源]」四段是真实内容，不能在识别后又把区块
             改写成「自定义」丢回通用桶——type 一旦被抹掉，下游就再也分不清哪条是来源。
             这里沿用 BUG-090 的同一范式（独立区块类型）：type='来源' 原样保留，
             节点页按自定义区块区展示，导入函数 fn_apply_import 原样入库，零 SQL。 */
          if (!currentNode) {
            unrecognized.push({ line: idx + 1, text: line, reason: '来源行没有归属节点' });
            lastBlock = null;
            continue;
          }
          var src = splitPipe(body);
          var srcText = '来源类型：' + (src[0] || '') + '；出处：' + (src[1] || '') +
            '；记录时间：' + (src[2] || '') + '；可信度：' + (src[3] || '待核实');
          /* 同一节点多条 [来源] 并成一条区块（与位置说明同口径，避免拆成碎块） */
          var srcExist = currentNode.blocks.filter(function (x) { return x.type === '来源'; })[0];
          var srcBlock = srcExist || pushBlock(currentNode, '来源', null, srcText);
          if (srcExist) srcBlock.content += (srcBlock.content ? '\n' : '') + srcText;
          srcBlock.hash = hash('来源:' + srcBlock.content);
          lastBlock = srcBlock;
          continue;
        }

        if (CONTROL_FIELDS[field]) {
          if (field === '状态' && currentNode) currentNode.status = body || '未整理';
          if (field === '编号' && currentNode) currentNode.number = body;
          if (field === '标签' && currentNode) {
            var tags = splitTags(body);
            currentNode.tags = tags;
            currentNode.tags.forEach(function (t) {
              if (!nodeTagSet[t]) nodeTagSet[t] = true;
            });
          }
          if (field === '模板版本') {
            nodes.templateVersion = body;
          }
          lastBlock = null;
          continue;
        }

        if (!currentNode) {
          unrecognized.push({ line: idx + 1, text: line, reason: '字段行没有归属节点' });
          continue;
        }

        var mapped = FIELD_WHITELIST[field];
        if (mapped) {
          if (mapped === '位置说明') {
            /* M3-F02：位置说明是节点级单值 —— 同一节点只保留一条「位置说明」区块。
               旧实现落到「自定义」区块（模块首页读不到，BUG-090）；重复出现时并入同一条，不新建。 */
            var posExist = currentNode.blocks.filter(function (x) { return x.type === '位置说明'; })[0];
            var posBlock = posExist || pushBlock(currentNode, '位置说明', null, body);
            if (posExist) posBlock.content += (posBlock.content ? '\n' : '') + body;
            posBlock.hash = hash('位置说明:' + posBlock.content);
            lastBlock = posBlock;
            continue;
          }
          var b = pushBlock(currentNode, mapped, mapped === '自定义' ? field : null, body);
          if (mapped === '待确认') currentNode.status = currentNode.status === '未整理' ? '待确认' : currentNode.status;
          b.hash = hash(mapped + ':' + body);
        } else {
          var cb = pushBlock(currentNode, '自定义', field, body);
          cb.hash = hash('自定义' + field + ':' + body);
        }
        continue;
      }

      if (lastBlock && !isChatShell(line)) {
        lastBlock.content += '\n' + line;
        lastBlock.hash = hash(lastBlock.type + ':' + lastBlock.content);
        continue;
      }

      if (!currentNode && !isChatShell(line)) {
        unrecognized.push({ line: idx + 1, text: line, reason: '非模板段落' });
      } else if (isChatShell(line)) {
        unrecognized.push({ line: idx + 1, text: line, reason: '疑似对话痕迹' });
      } else {
        unrecognized.push({ line: idx + 1, text: line, reason: '未归属段落' });
      }
    }

    nodes.forEach(function (n) {
      n.blocks.forEach(function (b) {
        if (!b.hash) b.hash = hash(b.type + ':' + b.content);
      });
    });

    return {
      modules: modules,
      nodes: nodes,
      relations: relations,
      unrecognized: unrecognized,
      templateVersion: nodes.templateVersion || 'v1',
      tags: Object.keys(nodeTagSet),
      levelCount: nodes.length ? Math.max.apply(null, nodes.map(function (n) { return n.level; })) : 0
    };
  }

  function currentLineBelongsToBlock(raw) {
    return !/^\s*[-*+]\s/.test(raw) || true; // 列表行在模板中视为区块正文续行
  }

  var api = { parseTemplate: parseTemplate, hash: hash, splitPipe: splitPipe, splitTags: splitTags };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.TemplateParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
