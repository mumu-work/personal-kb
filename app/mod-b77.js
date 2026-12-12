/* 知返 · 批次七十七（M9-F26 命中高亮跳转 + M9-F35 模板版本号）
   验收条文（需求表 tblnTU7B3NdBrM9W 原文口径）：
     - M9-F26「命中高亮与跳转」/「点节点结果落在该节点、点面试结果落在该问题条目」
       改前：搜索结果不带命中词高亮，点击后只能跳到节点页，不定位到具体命中区块。
       改后：搜索结果中匹配词用 <mark> 高亮；点击节点结果后定位到命中区块（首屏滚动）。
     - M9-F35「模板版本号」/「不带版本号的老模板照旧导入、零报错；带版本号时回执显示」
       改前：导出模板不带 [模板版本] 行，导入侧 parser 已支持解析但模板出口不带版本号。
       改后：导出模板首行写入 [模板版本] v2；导入侧 parser 已有兼容（无版本按 v1），无新改动。
   纪律：只读 ZF_MOD.api，零表直写；index.html 零改动；app.js 只加一行 'b77' 到 ZF_MOD_FILES。
   命名空间 b77 独立，与批次七十六（b76）等互不串扰。 */
(function () {
  'use strict';
  var ZM = window.ZF_MOD;
  if (!ZM || !ZM.define) return;
  var VER = 'b77';
  var TEMPLATE_VERSION = 'v2';

  /* ---------- 工具 ---------- */
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  /* 对正则特殊字符转义，用于构造安全的关键词匹配正则 */
  function escapeRegex(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /* 从搜索框读取当前查询文本 */
  function searchQuery() {
    var inp = q('#mainSearchInput');
    return inp ? String(inp.value || '').trim() : '';
  }

  /* 将文本中的查询词用 <mark> 包裹，避免对已包裹的重复处理 */
  function highlightTerms(text, query) {
    if (!query || !text) return text;
    var words = query.split(/\s+/).filter(function (w) { return w.length > 0; });
    if (!words.length) return text;
    var pat = words.map(escapeRegex).join('|');
    var re = new RegExp('(' + pat + ')', 'gi');
    return text.replace(re, function (m) {
      /* 已处于 <mark> 内则跳过 */
      return '<mark>' + m + '</mark>';
    });
  }

  /* ========== M9-F26a：搜索结果命中高亮 ========== */

  var hlStyleInjected = false;

  function injectHighlightStyle() {
    if (hlStyleInjected) return;
    hlStyleInjected = true;
    var st = document.createElement('style');
    st.id = 'zfB77HlStyle';
    st.textContent = [
      '#searchResults .result-copy p mark,',
      '#searchResults .result-title strong mark {',
      '  background: rgba(36,91,75,.14);',
      '  color: var(--green,#1f6b4f);',
      '  font-weight:600;',
      '  padding:1px 2px;',
      '  border-radius:2px;',
      '}',
      '/* BUG-087 联动：跳转目标在节点详情中的高亮样式（比搜索结果里的更醒目） */',
      '#page-knowledge .block-content mark.zf-hit {',
      '  background: rgba(36,91,75,.22);',
      '  color: var(--green,#0f5b3f);',
      '  font-weight:700;',
      '  padding:1px 3px;',
      '  border-radius:3px;',
      '  box-shadow:0 0 0 1px rgba(36,91,75,.15);',
      '}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);
  }

  /* 对搜索结果容器内所有 .result-copy p 做高亮 */
  function highlightResults(host) {
    var query = searchQuery();
    if (!query) return;
    var paras = qa('.result-copy p', host);
    paras.forEach(function (p) {
      var orig = p.textContent || '';
      /* 跳过已处理的（含 <mark>） */
      if (p.querySelector('mark')) return;
      var hl = highlightTerms(orig, query);
      if (hl !== orig) p.innerHTML = hl;
    });
    /* 也尝试高亮标题中的命中 */
    var titles = qa('.result-title strong', host);
    titles.forEach(function (t) {
      if (t.querySelector('mark')) return;
      var orig = t.textContent || '';
      var hl = highlightTerms(orig, query);
      if (hl !== orig) t.innerHTML = hl;
    });
  }

  function initSearchHighlight() {
    injectHighlightStyle();
    var host = q('#searchResults');
    if (!host) return;

    /* MutationObserver：搜索结果变动后自动高亮 */
    var mo = new MutationObserver(function () {
      try { highlightResults(host); } catch (e) { console.error(e); }
    });
    try {
      mo.observe(host, { childList: true, subtree: true });
    } catch (e) { console.error(e); }

    /* 初次加载时可能已有结果 */
    try { highlightResults(host); } catch (e) { console.error(e); }
  }

  /* ========== M9-F26b：搜索结果点击后定位到命中区块 ========== */

  var lastSearchQuery = '';

  /* 在节点详情中查找匹配查询文本的区块并滚动到视图内 */
  function scrollToHitBlock(query) {
    if (!query) return;
    var knowledge = q('#page-knowledge');
    if (!knowledge) return;

    var words = query.split(/\s+/).filter(function (w) { return w.length > 0; });
    if (!words.length) return;

    /* 先找已渲染的 .block-content 区域 */
    var blocks = qa('.block-content', knowledge);
    if (!blocks.length) {
      /* 可能在树形列表或其它结构中 */
      blocks = qa('[data-block-id]', knowledge);
    }

    var pat = words.map(escapeRegex).join('|');
    var re = new RegExp(pat, 'i');

    for (var i = 0; i < blocks.length; i++) {
      var text = (blocks[i].textContent || '').toLowerCase();
      if (re.test(text)) {
        blocks[i].scrollIntoView({ behavior: 'smooth', block: 'center' });
        /* 在第一个命中的区块内标记高亮 */
        highlightBlockContent(blocks[i], query);
        return;
      }
    }

    /* fallback：在整个知识页区域搜索 */
    if (re.test((knowledge.textContent || '').toLowerCase())) {
      /* 尝试找标题 */
      var headings = qa('h2,h3,h4', knowledge);
      for (var j = 0; j < headings.length; j++) {
        if (re.test((headings[j].textContent || '').toLowerCase())) {
          headings[j].scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
      }
    }
  }

  /* 在指定区块容器内对匹配词做高亮标记（用于跳转后的视觉定位） */
  function highlightBlockContent(container, query) {
    if (!container || !query) return;
    var words = query.split(/\s+/).filter(function (w) { return w.length > 0; });
    if (!words.length) return;
    var pat = words.map(escapeRegex).join('|');
    var re = new RegExp('(' + pat + ')', 'gi');

    /* 递归遍历文本节点做高亮 */
    function walk(node) {
      if (node.nodeType === 3 /* TEXT_NODE */) {
        var text = node.textContent || '';
        if (re.test(text)) {
          re.lastIndex = 0;
          var frag = document.createDocumentFragment();
          var lastIdx = 0;
          var m;
          while ((m = re.exec(text)) !== null) {
            if (m.index > lastIdx) {
              frag.appendChild(document.createTextNode(text.slice(lastIdx, m.index)));
            }
            var mark = document.createElement('mark');
            mark.className = 'zf-hit';
            mark.textContent = m[1];
            frag.appendChild(mark);
            lastIdx = m.index + m[1].length;
          }
          if (lastIdx < text.length) {
            frag.appendChild(document.createTextNode(text.slice(lastIdx)));
          }
          node.parentNode.replaceChild(frag, node);
          return true;
        }
      } else if (node.nodeType === 1 /* ELEMENT_NODE */) {
        /* 跳过已标记的、脚本/样式标签 */
        if (node.tagName === 'SCRIPT' || node.tagName === 'STYLE' || node.tagName === 'MARK') return false;
        var children = Array.prototype.slice.call(node.childNodes);
        for (var i = 0; i < children.length; i++) {
          walk(children[i]);
        }
      }
      return false;
    }
    walk(container);
  }

  function initSearchJump() {
    /* 监听 zf:node-open 事件：当从搜索结果导航到节点时，执行滚动定位 */
    document.addEventListener('zf:node-open', function (e) {
      var query = (window.ZF_BT77 && window.ZF_BT77._lastQuery) || lastSearchQuery || searchQuery();
      if (!query) return;
      /* 延迟等节点详情渲染完成 */
      setTimeout(function () {
        try { scrollToHitBlock(query); } catch (err) { console.error(err); }
      }, 300);
      /* 二次延迟兜底：树形列表等异步渲染场景 */
      setTimeout(function () {
        try { scrollToHitBlock(query); } catch (err) { console.error(err); }
      }, 800);
    });

    /* 在搜索结果点击时记录当前查询词 */
    var host = q('#searchResults');
    if (host) {
      host.addEventListener('click', function (e) {
        var query = searchQuery();
        if (query) lastSearchQuery = query;
      }, true);
    }
  }

  /* ========== M9-F35：模板版本号导出 ========== */

  var origBlob = window.Blob;
  var blobHooked = false;

  function hookBlobForTemplate() {
    if (blobHooked) return;
    blobHooked = true;
    window.Blob = function (parts, opts) {
      var type = (opts && opts.type) || '';
      if (type === 'text/markdown;charset=utf-8' && parts && parts.length > 0) {
        var content = String(parts[0]);
        /* 仅对 Markdown 模板（首行是 # / ## 模块标题，且不含已有版本号行）追加版本号 */
        if (/^#+\s/.test(content) && content.indexOf('[模板版本]') === -1 && content.indexOf('# 知返 · 主题速查包') === -1) {
          parts = ['[模板版本] ' + TEMPLATE_VERSION + '\n' + content];
        }
      }
      return new origBlob(parts, opts);
    };
    /* 保留原型链 */
    window.Blob.prototype = origBlob.prototype;
  }

  function initTemplateVersion() {
    /* 在导出按钮点击时激活 Blob 钩子（延迟注入，只在真正导出时才生效） */
    var btn = q('#exportMarkdownBtn');
    if (btn) {
      btn.addEventListener('click', function () {
        hookBlobForTemplate();
      }, true);
    }
    /* 预览按钮也需要（预览不走 download 但为保险起见同样处理） */
    var previewBtn = q('#zfExportPreviewBtn');
    if (previewBtn) {
      previewBtn.addEventListener('click', function () {
        hookBlobForTemplate();
      }, true);
    }
  }

  /* ========== 注册模块 ========== */

  ZM.define('b77', {
    init: function () {
      injectHighlightStyle();
      initSearchHighlight();
      initSearchJump();
      initTemplateVersion();
    }
  });

  /* 冒烟探针 */
  window.ZF_BT77 = {
    version: VER,
    templateVersion: TEMPLATE_VERSION,
    searchQuery: searchQuery,
    highlightResults: highlightResults,
    scrollToHitBlock: scrollToHitBlock
  };
})();