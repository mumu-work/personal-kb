#!/usr/bin/env node
/* [测什么] BUG-317 命中栈分层探针：定位 #mobileMenu 被谁挡住（elementsFromPoint 栈 + 逐层 z-index/position）
 * [只读吗] 只读
 * [用法] node tools/probe_b407_hitstack.cjs
 */
'use strict';
const { openApp, sleep } = require('./b407_probe_lib.cjs');

(async () => {
  const { browser, p, pageErrors, unlocked } = await openApp({ width: 1000 });
  await sleep(1500);
  const info = await p.evaluate(() => {
    const desc = el => {
      if (!el) return 'null';
      const cs = getComputedStyle(el);
      return el.tagName.toLowerCase() +
        (el.id ? '#' + el.id : '') +
        (el.className && typeof el.className === 'string' ? '.' + el.className.trim().replace(/\s+/g, '.') : '') +
        ' [pos=' + cs.position + ' z=' + cs.zIndex + ' disp=' + cs.display +
        ' pe=' + cs.pointerEvents + ' ov=' + cs.overflow + ' op=' + cs.opacity +
        ' vis=' + cs.visibility + ' tf=' + cs.transform +
        ' bdf=' + (cs.backdropFilter || 'none').slice(0, 28) + ']';
    };
    const mm = document.querySelector('#mobileMenu');
    const b = mm.getBoundingClientRect();
    const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
    const svg = mm.querySelector('svg');
    const sb = svg ? svg.getBoundingClientRect() : null;
    return {
      bodyClass: document.body.className,
      center: [cx, cy],
      rect: { left: b.left, right: b.right, top: b.top, bottom: b.bottom, w: b.width, h: b.height },
      svgRect: sb ? { left: sb.left, top: sb.top, w: sb.width, h: sb.height } : null,
      hitDesc: desc(document.elementFromPoint(cx, cy)),
      stack: document.elementsFromPoint(cx, cy).map(desc),
      chain: (function () { const out = []; let n = mm; while (n && n !== document.documentElement) { out.push(desc(n)); n = n.parentElement; } return out; })(),
      sidebar: desc(document.querySelector('#sidebar')),
      backdrop: desc(document.querySelector('#mobileBackdrop')),
      topbarRect: (function () { const t = document.querySelector('.topbar'); const r = t.getBoundingClientRect(); return { left: r.left, top: r.top, w: r.width, h: r.height }; })()
    };
  });
  console.log('unlocked=' + unlocked + ' pageErrors=' + pageErrors.length);
  console.log(JSON.stringify(info, null, 2));
  await browser.close();
})().catch(e => { console.error('PROBE_ERROR', e && e.stack || e); process.exit(2); });