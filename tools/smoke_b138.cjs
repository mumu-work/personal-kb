/* 批次138（BUG-235）验收冒烟：遮罩穿透拦截前移到 mod-core 后，
   「b134x 未注册窗口」内非 M6 弹窗在 picker 挂起期慢按遮罩不关窗。
   核心场景：拦截 mod-b134x.js 请求（回 200 空体，串行链不断、ZF_B134X 始终不存在），
   模拟 QA 实测的「登录后约 72 秒 b134x 才注册完成」窗口——窗口内守卫须已随 mod-core
   （串行链首位）就位（探针 U.pickerBackdropGuard）。
   用法：node smoke_b138.cjs            → 测 repo（修复态），全部应绿
         SMOKE_DIST=dist_before node smoke_b138.cjs → 红控（修复前态），A1/A4/A5/B1 应红
   不写库：场次弹窗只验交互不保存。 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const DIST = path.resolve(__dirname, process.env.SMOKE_DIST || 'repo');
const PORT = 8900 + (process.pid % 180);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, extra == null ? '' : JSON.stringify(extra)); }
}

function serve() {
  return new Promise((res) => {
    const srv = http.createServer((req, rsp) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
      const fp = path.join(DIST, p);
      if (!fp.startsWith(DIST) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { rsp.writeHead(404); rsp.end('nf'); return; }
      rsp.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' });
      fs.createReadStream(fp).pipe(rsp);
    });
    srv.listen(PORT, '127.0.0.1', () => res(srv));
  });
}

async function clickIcon(page, sel) {
  const r = await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const b = el.getBoundingClientRect();
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  }, sel);
  if (!r) return false;
  await page.mouse.click(r.x + r.w - 14, r.y + r.h / 2);
  return true;
}
async function clickBackdrop(page) { await page.mouse.click(12, 450); }
/* BUG-234/235 核心动作：真实鼠标慢按时序——按下、停 300ms、抬起（跨多个 JS 任务） */
async function slowPressBackdrop(page, holdMs) {
  await page.mouse.move(12, 450);
  await page.mouse.down();
  await sleep(holdMs == null ? 300 : holdMs);
  await page.mouse.up();
}
const modalOpen = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  return !!el && !el.hidden;
}, sel);
/* 场次弹窗状态：开启 + 公司字段已填内容保留 + 时间字段原值 */
const m7sState = (page) => page.evaluate(() => {
  const bd = document.querySelector('#zoIvModalSession');
  const c = document.querySelector('#zoIvSCompany');
  const h = document.querySelector('#zoIvSHappened');
  return { open: !!bd && !bd.hidden, company: c ? c.value : null, happened: h ? h.value : null };
});
/* 确保场次弹窗开着且公司字段已填（红控下 A4 穿透关窗后重开续跑） */
async function ensureM7Session(page) {
  if (!(await modalOpen(page, '#zoIvModalSession'))) {
    await page.evaluate(() => { const b = document.querySelector('[data-open="interviewModal"]'); if (b) b.click(); });
    await page.waitForSelector('#zoIvModalSession:not([hidden])', { timeout: 10000 });
    await page.type('#zoIvSCompany', 'B138冒烟夹具');
  }
}

async function login(page) {
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle2', timeout: 90000 });
  await page.waitForSelector('#lockEmailInput', { timeout: 30000 });
  await page.type('#lockEmailInput', '2033855837@qq.com');
  await page.type('#lockPasswordInput', 'mm2022');
  await page.click('#unlockBtn');
  await page.waitForFunction(() => !document.body.classList.contains('zf-locked'), { timeout: 60000 });
}

(async () => {
  console.log('[smoke] DIST =', DIST);
  const srv = await serve();
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium-browser', headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage',
      '--proxy-server=http://127.0.0.1:12388', '--proxy-bypass-list=127.0.0.1;localhost']
  });
  const pageErrors = [];

  /* ===== Pass A：b134x 未注册窗口（拦截 mod-b134x.js，回 200 空体——串行链不断、ZF_B134X 永不出现） ===== */
  const ctxA = await browser.createBrowserContext();
  const pageA = await ctxA.newPage();
  await pageA.setViewport({ width: 1280, height: 900 });
  pageA.on('pageerror', e => pageErrors.push('A:' + e.message));
  await pageA.setRequestInterception(true);
  pageA.on('request', (req) => {
    if (req.url().indexOf('/app/mod-b134x.js') >= 0) {
      req.respond({ status: 200, contentType: 'text/javascript', body: '/* b134x blocked by smoke_b138（模拟注册窗口） */' });
    } else req.continue();
  });
  await login(pageA);
  /* core 是串行链首位，探针应早已就位；不等待 b134x（它永远不会来） */
  await pageA.waitForFunction(() => !!(window.ZF_MOD && window.ZF_MOD.u && window.ZF_MOD.u.pickerSuppressClick), { timeout: 30000 });
  await sleep(2500);
  const probeA = await pageA.evaluate(() => ({
    coreGuard: !!(window.ZF_MOD && window.ZF_MOD.u && window.ZF_MOD.u.pickerBackdropGuard),
    b134xAbsent: !window.ZF_B134X
  }));
  console.log('[info] probeA', JSON.stringify(probeA));
  ok('A1 b134x 未注册窗口内 core 遮罩拦截已就位（U.pickerBackdropGuard）', probeA.coreGuard, probeA);
  ok('A2 b134x 确未注册（ZF_B134X 不存在，窗口模拟成立）', probeA.b134xAbsent, probeA);

  await pageA.evaluate(() => { location.hash = '#interviews'; });
  await sleep(2500);
  await ensureM7Session(pageA);
  ok('A3 M7 场次弹窗（非 M6）打开且公司字段已填', await modalOpen(pageA, '#zoIvModalSession'));
  const before = await m7sState(pageA);

  await clickIcon(pageA, '#zoIvSHappened');   /* 打开 picker（挂起） */
  await sleep(600);
  await slowPressBackdrop(pageA, 300);        /* BUG-235 失守动作：慢按穿透 */
  await sleep(500);
  const a4 = await m7sState(pageA);
  ok('A4 【b134x 未注册】picker 挂起期【慢按 300ms】点遮罩不关窗、字段保留',
    a4.open && a4.company === 'B138冒烟夹具' && a4.happened === before.happened, a4);

  await ensureM7Session(pageA);
  await clickIcon(pageA, '#zoIvSHappened');   /* 重新挂起 */
  await sleep(600);
  await clickBackdrop(pageA);                 /* 快速点击穿透（回归不变量） */
  await sleep(500);
  const a5 = await m7sState(pageA);
  ok('A5 【b134x 未注册】picker 挂起期【快速点击】遮罩不关窗、字段保留',
    a5.open && a5.company === 'B138冒烟夹具' && a5.happened === before.happened, a5);

  /* A5 的穿透 click 派发完成后守卫已解除 → 真实外侧点击应照常关闭（不连吃） */
  await clickBackdrop(pageA);
  await sleep(400);
  ok('A6 守卫解除后真实遮罩点击照常关闭场次弹窗', !(await modalOpen(pageA, '#zoIvModalSession')));

  await ensureM7Session(pageA);
  await pageA.evaluate(() => { const b = document.querySelector('#zoIvModalSession [data-m7-act="close-modal"]'); if (b) b.click(); });
  await sleep(400);
  ok('A7 取消按钮正常关闭场次弹窗', !(await modalOpen(pageA, '#zoIvModalSession')));
  await pageA.close();

  /* ===== Pass B：b134x 正常注册（回归：探针 delegated 上报 + 同场景仍守住） ===== */
  const ctxB = await browser.createBrowserContext();
  const pageB = await ctxB.newPage();
  await pageB.setViewport({ width: 1280, height: 900 });
  pageB.on('pageerror', e => pageErrors.push('B:' + e.message));
  await login(pageB);
  await pageB.waitForFunction(() => !!window.ZF_B134X, { timeout: 60000 });
  const probeB = await pageB.evaluate(() => ({
    guardOn: !!(window.ZF_B134X && window.ZF_B134X.guardOn),
    delegated: !!(window.ZF_B134X && window.ZF_B134X.delegated),
    coreGuard: !!(window.ZF_MOD && window.ZF_MOD.u && window.ZF_MOD.u.pickerBackdropGuard)
  }));
  console.log('[info] probeB', JSON.stringify(probeB));
  ok('B1 b134x 探针上报 guardOn 且 delegated（拦截由 core 承担，未重复挂监听）',
    probeB.guardOn && probeB.delegated && probeB.coreGuard, probeB);

  await pageB.evaluate(() => { location.hash = '#interviews'; });
  await sleep(2500);
  await pageB.evaluate(() => { const b = document.querySelector('[data-open="interviewModal"]'); if (b) b.click(); });
  await pageB.waitForSelector('#zoIvModalSession:not([hidden])', { timeout: 10000 });
  await pageB.type('#zoIvSCompany', 'B138冒烟夹具');
  await clickIcon(pageB, '#zoIvSHappened');
  await sleep(600);
  await slowPressBackdrop(pageB, 300);
  await sleep(500);
  const b2 = await m7sState(pageB);
  ok('B2 b134x 注册后同场景慢按遮罩仍不关窗（双保险无冲突）', b2.open && b2.company === 'B138冒烟夹具', b2);
  await pageB.evaluate(() => { const b = document.querySelector('#zoIvModalSession [data-m7-act="close-modal"]'); if (b) b.click(); });
  await pageB.close();

  /* ===== 零 JS 异常 ===== */
  ok('Z 全程零 JS 异常', pageErrors.length === 0, pageErrors.slice(0, 3));

  console.log(`\n[smoke] PASS=${pass} FAIL=${fail}`);
  await browser.close();
  srv.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('[FATAL]', e); process.exit(2); });
