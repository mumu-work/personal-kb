#!/usr/bin/env node
/* [测什么] BUG-317 侧栏可达性实测探针：多视口宽度下量计算样式 + 渲染高度 + 视口内盒，
 *           再用真实坐标点击开合入口，断言侧栏是否真正可达
 * [只读吗] 只读（仅登录取会话 + 页面内点击，等价真人操作；app 固有 node_open 遥测除外）
 * [什么时候跑] 批407 开工取证 / 修后复验
 * [用法] node tools/probe_b407_sidebar.cjs
 * 环境变量：SMOKE_BASE（默认本地静态服）/ SMOKE_EMAIL / SMOKE_PASSWORD / PROBE_WIDTHS
 */
'use strict';
const { openApp, MEASURE, sleep } = require('./b407_probe_lib.cjs');

const WIDTHS = (process.env.PROBE_WIDTHS || '1440,1081,1080,1000,900,320')
  .split(',').map(s => parseInt(s, 10)).filter(n => n > 0);

(async () => {
  const { browser, p, pageErrors, unlocked } = await openApp({ width: 1440 });
  console.log('### unlocked=' + unlocked);

  const report = [];
  for (const w of WIDTHS) {
    await p.setViewport({ width: w, height: 860 });
    await sleep(800);
    const before = await p.evaluate(MEASURE);
    let after = null, closed = null, clickInfo = 'no-visible-entry';
    const mm = before.mobileMenu;
    if (mm && mm.inView && mm.rect && mm.rect.w > 0) {
      const b = mm.rect;
      const cx = b.left + b.w / 2, cy = b.top + b.h / 2;
      clickInfo = 'click@(' + cx.toFixed(0) + ',' + cy.toFixed(0) + ') hit=' + mm.hit;
      await p.mouse.click(cx, cy);
      await sleep(700);
      after = await p.evaluate(MEASURE);
      if (after.backdrop && after.backdrop.inView && after.backdrop.rect) {
        const bb = after.backdrop.rect;
        await p.mouse.click(bb.left + bb.w / 2, bb.top + bb.h / 2);
        await sleep(700);
        closed = await p.evaluate(MEASURE);
      }
    }
    const row = {
      width: w,
      locked: before.locked,
      sidebar: before.sidebar && {
        display: before.sidebar.display, position: before.sidebar.position,
        transform: before.sidebar.transform, left: before.sidebar.rect && before.sidebar.rect.left
      },
      navBefore: before.navItem && [before.navItem.left, before.navItem.right],
      mm: mm && { display: mm.display, inView: mm.inView, hit: mm.hit, rect: mm.rect },
      click: clickInfo,
      bodyClassAfter: after && after.bodyClass,
      navAfter: after && after.navItem && [after.navItem.left, after.navItem.right],
      navClosed: closed && closed.navItem && [closed.navItem.left, closed.navItem.right],
      navClosedClass: closed && closed.bodyClass
    };
    report.push(row);
    console.log(JSON.stringify(row));
  }
  console.log('### pageErrors=' + pageErrors.length);
  pageErrors.slice(0, 10).forEach(e => console.log('  ERR ' + e));
  await browser.close();
})().catch(e => { console.error('PROBE_ERROR', e && e.stack || e); process.exit(2); });