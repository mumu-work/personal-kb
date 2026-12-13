/* 批次134（施工线1）BUG-221/BUG-215 回归冒烟【重建版】
   ------------------------------------------------------------------
   来历：批次134 验收脚本原稿当时未入库（批次136 交付评论记载「回归 smoke_b134x.cjs
   12/12 PASS」，git 全历史无此文件，QA TR-797 已记录缺失）；本文件由批次138 按
   批次136 交付评论记载的覆盖范围与 smoke_b136.cjs 同套夹具重建补入，备查与回归用。
   覆盖：picker 挂起期【快速点击】遮罩穿透不关窗（批次134 原始机制）+ 解除后照常关窗 /
   Esc / 取消等不变量；慢按跨任务场景由 smoke_b136.cjs（BUG-234）覆盖，
   b134x 未注册窗口由 smoke_b138.cjs（BUG-235）覆盖。
   用法：node smoke_b134x.cjs            → 测 repo，全部应绿
         SMOKE_DIST=dist_before node smoke_b134x.cjs → 红控（批次134 修复前态），
         T1a/T2a/T3a 应红、其余全绿
   不写库：新建/编辑弹窗只验交互不提交；关联弹窗不保存。 */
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
const modalOpen = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  return !!el && !el.hidden;
}, sel);
const m6State = (page) => page.evaluate(() => ({
  open: !document.querySelector('#zfM6FormModal').hidden,
  name: document.querySelector('#zfM6FName').value
}));
async function ensureM6Form(page) {
  if (!(await modalOpen(page, '#zfM6FormModal'))) {
    await page.evaluate(() => { const b = document.querySelector('[data-zf-m6-act="new"]'); if (b) b.click(); });
    await page.waitForSelector('#zfM6FormModal:not([hidden])', { timeout: 10000 });
    await page.type('#zfM6FName', 'B134x冒烟夹具');
  }
}
async function ensureRelDeadline(page) {
  if (!(await modalOpen(page, '#relationModal'))) {
    await page.evaluate(() => { const b = document.querySelector('[data-open="relationModal"]'); if (b) b.click(); });
    await sleep(800);
    await page.evaluate(() => {
      const sel = document.querySelector('#relationType');
      sel.value = '矛盾待裁决';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await sleep(800);
  }
}

(async () => {
  console.log('[smoke] DIST =', DIST);
  const srv = await serve();
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium-browser', headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage',
      '--proxy-server=http://127.0.0.1:12388', '--proxy-bypass-list=127.0.0.1;localhost']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(e.message));

  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle2', timeout: 90000 });
  await page.waitForSelector('#lockEmailInput', { timeout: 30000 });
  await page.type('#lockEmailInput', '2033855837@qq.com');
  await page.type('#lockPasswordInput', 'mm2022');
  await page.click('#unlockBtn');
  await page.waitForFunction(() => !document.body.classList.contains('zf-locked'), { timeout: 60000 });
  ok('T0a 登录解锁', true);

  await sleep(3000);
  const probe = await page.evaluate(() => ({
    b134x: !!window.ZF_B134X,
    guardOn: !!(window.ZF_B134X && window.ZF_B134X.guardOn),
    coreGuard: !!(window.ZF_MOD && window.ZF_MOD.u && window.ZF_MOD.u.pickerSuppressClick)
  }));
  console.log('[info] probe', JSON.stringify(probe));
  ok('T0b 守卫探针注册（b134x + mod-core pickerSuppressClick）', probe.b134x && probe.guardOn && probe.coreGuard, probe);

  /* ===== T1 BUG-221 · M6 新建项目弹窗（快速点击穿透路径） ===== */
  await page.evaluate(() => { location.hash = '#projects'; });
  await sleep(2500);
  await ensureM6Form(page);
  await clickIcon(page, '#zfM6FStart');
  await sleep(600);
  await clickBackdrop(page);
  await sleep(500);
  const t1a = await m6State(page);
  ok('T1a 新建弹窗 picker 挂起期【快速点击】遮罩不关窗、字段保留', t1a.open && t1a.name === 'B134x冒烟夹具', t1a);

  await clickBackdrop(page);
  await sleep(400);
  ok('T1b 守卫解除后真实遮罩点击照常关闭新建弹窗', !(await modalOpen(page, '#zfM6FormModal')));

  await ensureM6Form(page);
  await page.keyboard.press('Escape');
  await sleep(400);
  ok('T1c Esc 正常关闭新建弹窗', !(await modalOpen(page, '#zfM6FormModal')));

  await ensureM6Form(page);
  await page.evaluate(() => { const b = document.querySelector('#zfM6FormModal [data-zf-m6-close]'); if (b) b.click(); });
  await sleep(400);
  ok('T1d 取消按钮正常关闭新建弹窗', !(await modalOpen(page, '#zfM6FormModal')));

  /* ===== T2 BUG-221 · M6 编辑项目弹窗 ===== */
  await sleep(800);
  const hasRow = await page.evaluate(() => {
    const b = document.querySelector('[data-zf-m6-open]');
    if (b) { b.click(); return true; }
    return false;
  });
  if (hasRow) {
    await sleep(2500);
    await page.evaluate(() => { const b = document.querySelector('[data-zf-m6-act="edit"]'); if (b) b.click(); });
    await page.waitForSelector('#zfM6FormModal:not([hidden])', { timeout: 10000 });
    await clickIcon(page, '#zfM6FEnd');
    await sleep(600);
    await clickBackdrop(page);
    await sleep(500);
    const t2 = await m6State(page);
    ok('T2a 编辑弹窗 picker 挂起期【快速点击】遮罩不关窗', t2.open && t2.name.length > 0, t2);
    await page.evaluate(() => { const b = document.querySelector('#zfM6FormModal [data-zf-m6-close]'); if (b) b.click(); });
    await sleep(300);
    ok('T2b 取消按钮正常关闭编辑弹窗', !(await modalOpen(page, '#zfM6FormModal')));
  } else {
    ok('T2a 编辑弹窗（无既有项目可开，未执行）', false, '项目列表为空');
    ok('T2b 取消按钮正常关闭编辑弹窗', false, '项目列表为空');
  }

  /* ===== T3 BUG-215 · 矛盾待裁决创建弹窗（#relationModal + it23 裁决期限） ===== */
  const opened = await page.evaluate(async () => {
    const D = window.ZF_MOD.api.D;
    const n = (D.nodes || []).find(x => !x.deleted_at);
    if (!n) return 'no-node';
    await window.ZF_MOD.api.openNode(n.id);
    return 'ok';
  });
  await sleep(2000);
  const clicked = await page.evaluate(() => {
    const b = document.querySelector('[data-open="relationModal"]');
    if (b) { b.click(); return true; }
    return false;
  });
  await sleep(800);
  const relOpen = await modalOpen(page, '#relationModal');
  ok('T3p 建立关联弹窗打开', opened === 'ok' && clicked && relOpen, { opened, clicked, relOpen });
  await page.evaluate(() => {
    const sel = document.querySelector('#relationType');
    sel.value = '矛盾待裁决';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await sleep(800);
  const hasDeadline = await page.evaluate(() => !!document.querySelector('#zf23fld_deadline'));
  if (hasDeadline) {
    await clickIcon(page, '#zf23fld_deadline');
    await sleep(600);
    await clickBackdrop(page);
    await sleep(500);
    ok('T3a 矛盾待裁决弹窗 picker 挂起期【快速点击】遮罩不关窗', await modalOpen(page, '#relationModal'));
  } else {
    ok('T3a 矛盾待裁决弹窗 picker 挂起期【快速点击】遮罩不关窗', false, 'deadline 未注入');
  }

  /* ===== T4 不变量：未挂起时点遮罩照常关闭 ===== */
  if (await modalOpen(page, '#relationModal')) {
    await clickBackdrop(page);
    await sleep(400);
  }
  ok('T4 未挂起时遮罩点击照常关闭关联弹窗', !(await modalOpen(page, '#relationModal')));

  /* ===== T5 零 JS 异常 ===== */
  ok('T5 全程零 JS 异常', pageErrors.length === 0, pageErrors.slice(0, 3));

  console.log(`\n[smoke] PASS=${pass} FAIL=${fail}`);
  await browser.close();
  srv.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('[FATAL]', e); process.exit(2); });
