/* 批次三八八 验收探针（性能优化·冷启动 readyMs 同口径测量）
   [测什么] clean-reload（每次全新 browser + cache 禁用 + 无本地存储）从 goto 到
     window.ZF_MOD.ready===true 的毫秒数（readyMs），兼报模块挂载数、pageerror、
     以及批388 引导器的 ZF_B388.probe()（通道分布/降级/skew，修复前基线无此对象、
     自动记 null）。与批386 基线（readyMs 65.9/58.3s）同口径：同一台沙箱、同一
     出口代理（--proxy-server=127.0.0.1:12388）、同一就绪判据。
   [跑法] node tools/perf_probe_b388.cjs [URL] [次数]
     默认 https://mumu-work.github.io/personal-kb/ 3 次；输出逐次明细 + 中位数行
     PERF_B388_MEDIAN readyMs=<n> mods=<n> errs=<n>
     验收口径：优化前后各测 3 次取中位数；≤20s 达标、≤15s 优秀。 */
'use strict';
const path = require('path');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const { resolveChrome } = require(path.join(__dirname, '..', 'tests', 'smoke', 'chrome_path.cjs'));

const URL_ = process.argv[2] || 'https://mumu-work.github.io/personal-kb/';
const N = Math.max(1, Number(process.argv[3]) || 3);

async function once(i) {
  const browser = await puppeteer.launch({
    executablePath: resolveChrome(), headless: 'new', protocolTimeout: 300000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu',
      '--proxy-server=http://127.0.0.1:12388']
  });
  try {
    const page = await browser.newPage();
    await page.setCacheEnabled(false);
    const errs = [];
    page.on('pageerror', e => errs.push(String(e)));
    const t0 = Date.now();
    await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 240000 });
    const readyMs = Date.now() - t0;
    const s = await page.evaluate(() => ({
      mods: Object.keys((window.ZF_MOD && window.ZF_MOD.modules) || {}).length,
      b388: (window.ZF_B388 && window.ZF_B388.probe) ? window.ZF_B388.probe() : null,
      banner: !!document.querySelector('#zfModSlowBanner')
    }));
    console.log('PERF_B388_RUN i=' + i + ' readyMs=' + readyMs + ' mods=' + s.mods + ' errs=' + errs.length
      + ' banner=' + s.banner + (s.b388 ? ' b388=' + JSON.stringify({ degraded: s.b388.degraded, done: s.b388.done, failed: s.b388.failed, fallbacks: s.b388.fallbacks, skew: s.b388.skew, laneOk: s.b388.laneOk }) : ' b388=null(基线无引导器)'));
    if (errs.length) console.log('  pageerror: ' + errs.slice(0, 3).join(' | '));
    return { readyMs, mods: s.mods, errs: errs.length };
  } finally { await browser.close(); }
}

(async () => {
  const rs = [];
  for (let i = 1; i <= N; i++) rs.push(await once(i));
  const sorted = rs.map(r => r.readyMs).sort((a, b) => a - b);
  const median = sorted[Math.floor((sorted.length - 1) / 2)];
  console.log('PERF_B388_MEDIAN readyMs=' + median + ' mods=' + rs[0].mods + ' errs=' + Math.max(...rs.map(r => r.errs))
    + ' runs=' + sorted.join(',') + ' url=' + URL_);
  process.exit(0);
})().catch(e => { console.error('PERF_B388_FATAL', e); process.exit(2); });
