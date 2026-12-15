/* live_probe_b284.cjs —— 批次284 BUG-261 线上只读复现取证
   场景：真实登录完成后约 0.8s Ctrl+K 打开命令面板，观察 ≤120ms 内是否被重新 hidden。
   手段：拦截 #commandModal 的 hidden setter（保留原型行为），记录调用栈与时间轴。
   全程只读，不造数。跑法：node tools/live_probe_b284.cjs */
'use strict';
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const BASE = process.env.SMOKE_BASE || 'https://mumu-work.github.io/personal-kb/';
const EMAIL = process.env.SMOKE_EMAIL || '2033855837@qq.com';
const PASSWORD = process.env.SMOKE_PASSWORD || 'mm2022';
const CHROME = process.env.SMOKE_CHROME || '/usr/bin/chromium-browser';
const PROXY = process.env.SMOKE_PROXY || '';
function wait(ms) { return new Promise(r => setTimeout(r, ms)); }
(async () => {
  const args = ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1440,900'];
  if (PROXY) args.push('--proxy-server=' + PROXY);
  const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args });
  const p = await b.newPage();
  await p.setViewport({ width: 1440, height: 900 });
  p.on('pageerror', e => console.log('PAGEERROR', String(e && e.message || e).slice(0, 300)));
  const wf = async (fn, ms) => {
    try { await p.waitForFunction(fn, { timeout: ms, polling: 300 }); return true; }
    catch (e) { console.log('WF-早败', String(e && e.message || e).slice(0, 160)); return false; }
  };
  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 300000 });
  const gate = await wf(() => !!(window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput')), 240000);
  console.log('GATE', gate);
  if (!gate) { await b.close(); process.exit(2); }

  /* 登录前装好 hidden setter 拦截（保留原型行为，捕获调用栈） */
  await p.evaluate(() => {
    window.__cmdlog = [];
    window.__bootmarks = [];
    const el = document.querySelector('#commandModal');
    const proto = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'hidden');
    Object.defineProperty(el, 'hidden', {
      configurable: true,
      get() { return proto.get.call(this); },
      set(v) {
        window.__cmdlog.push({ t: Math.round(performance.now()), v: !!v, stack: String(new Error('trace').stack).slice(0, 1200) });
        proto.set.call(this, v);
      }
    });
  });

  await p.type('#lockEmailInput', EMAIL);
  await p.type('#lockPasswordInput', PASSWORD);
  const t0 = Date.now();
  await p.click('#unlockBtn');
  const unlocked = await wf(() => !document.body.classList.contains('zf-locked'), 600000);
  const tUnlock = Date.now();
  console.log('UNLOCKED', unlocked, 'login耗时ms=', tUnlock - t0);
  if (!unlocked) { await b.close(); process.exit(2); }

  /* QA 口径：登录完成后约 0.8s 立即 Ctrl+K（CTRLK_DELAY_MS 可调，复测窗口期竞态用 200） */
  await wait(Number(process.env.CTRLK_DELAY_MS || 800));
  await p.keyboard.down('Control');
  await p.keyboard.press('k');
  await p.keyboard.up('Control');
  const tCtrlK = Date.now();

  /* 观察 3s：采样 hidden 状态 + 结果条数 */
  const samples = [];
  for (let i = 0; i < 30; i++) {
    const s = await p.evaluate(() => ({
      t: Math.round(performance.now()),
      hidden: document.querySelector('#commandModal').hidden,
      results: document.querySelectorAll('#commandResults .command-result').length
    }));
    samples.push(s);
    await wait(100);
  }
  const log = await p.evaluate(() => window.__cmdlog);
  console.log('=== 采样（页面 performance.now 时间轴）===');
  samples.forEach(s => console.log('t=' + s.t + 'ms hidden=' + s.hidden + ' results=' + s.results));
  console.log('=== hidden setter 调用栈 ===');
  log.forEach((e, i) => console.log('[' + i + '] t=' + e.t + 'ms hidden<=' + e.v + '\n' + e.stack + '\n---'));

  /* 启动稳定后再开一次作对照 */
  await wait(18000);
  await p.keyboard.down('Control'); await p.keyboard.press('k'); await p.keyboard.up('Control');
  await wait(300);
  const s2 = await p.evaluate(() => ({ hidden: document.querySelector('#commandModal').hidden, results: document.querySelectorAll('#commandResults .command-result').length }));
  console.log('=== 稳定后再开（应驻留）===', JSON.stringify(s2));
  await wait(6000);
  const s3 = await p.evaluate(() => ({ hidden: document.querySelector('#commandModal').hidden }));
  console.log('=== 稳定后 6s 复查 ===', JSON.stringify(s3));
  console.log('WALL tCtrlK=', tCtrlK - t0, 'ms（相对点击登录）');
  await b.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
