/* 批次136（施工线1）BUG-234 验收冒烟：picker 挂起守卫「遮罩跨任务点击失守」
   核心：真实鼠标慢按时序（mouse.down → 停 300ms → mouse.up）点遮罩——批次134 的
   pointerdown 后 setTimeout(0) 解除会先于 click 触发、守卫提前失效穿透关窗；
   修复 = releaseOnClick 标记 + mod-core click 捕获监听在派发完成后解除。
   用法：node smoke_b136.cjs            → 测 repo（修复态），全部应绿
         SMOKE_DIST=dist_before node smoke_b136.cjs → 红控（修复前态），T0c/T1a/T2a/T3a 应红、其余全绿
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
/* BUG-234 核心动作：真实鼠标慢按时序——按下、停 300ms、抬起（跨多个 JS 任务） */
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
const m6State = (page) => page.evaluate(() => ({
  open: !document.querySelector('#zfM6FormModal').hidden,
  name: document.querySelector('#zfM6FName').value,
  start: document.querySelector('#zfM6FStart').value,
  end: document.querySelector('#zfM6FEnd').value
}));
/* 确保 M6 新建弹窗开着且名称已填（红控下 T1a 会把弹窗穿透关掉，后续步骤须能重开续跑） */
async function ensureM6Form(page) {
  const open = await modalOpen(page, '#zfM6FormModal');
  if (!open) {
    await page.evaluate(() => { const b = document.querySelector('[data-zf-m6-act="new"]'); if (b) b.click(); });
    await page.waitForSelector('#zfM6FormModal:not([hidden])', { timeout: 10000 });
    await page.type('#zfM6FName', 'B136冒烟夹具A');
  }
}
/* 确保 M6 编辑弹窗开着（红控下 T2a 穿透关窗后重开，使 T2b 快速路径独立可判） */
async function ensureM6Edit(page) {
  if (await modalOpen(page, '#zfM6FormModal')) return;
  await page.evaluate(() => { const b = document.querySelector('[data-zf-m6-act="edit"]'); if (b) b.click(); });
  await page.waitForSelector('#zfM6FormModal:not([hidden])', { timeout: 10000 });
}
/* 确保 relationModal 开着且裁决期限已注入（红控下 T3a 穿透关窗后重开） */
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
  /* 机制标记：修复态 mod-core 必含 releaseOnClick（红控 dist_before 无此标记，预期红） */
  const coreSrc = fs.readFileSync(path.join(DIST, 'app', 'mod-core.js'), 'utf8');
  ok('T0c mod-core 解除机制为 releaseOnClick（click 后解除）', coreSrc.indexOf('releaseOnClick') >= 0);

  /* ===== T1 BUG-234 · M6 新建项目弹窗 ===== */
  await page.evaluate(() => { location.hash = '#projects'; });
  await sleep(2500);
  await ensureM6Form(page);
  await clickIcon(page, '#zfM6FStart');   /* 打开 picker（挂起） */
  await sleep(600);
  await slowPressBackdrop(page, 300);     /* 慢按穿透：按下→停 300ms→抬起 */
  await sleep(500);
  const t1a = await m6State(page);
  ok('T1a 新建弹窗 picker 挂起期【慢按 300ms】点遮罩不关窗、字段保留', t1a.open && t1a.name === 'B136冒烟夹具A' && t1a.start === '', t1a);

  await ensureM6Form(page);
  await clickIcon(page, '#zfM6FStart');   /* 重新挂起 */
  await sleep(600);
  await clickBackdrop(page);              /* 快速点击穿透（批次134 已覆盖路径，回归不变量） */
  await sleep(500);
  const t1b = await m6State(page);
  ok('T1b 新建弹窗 picker 挂起期【快速点击】遮罩不关窗、字段保留', t1b.open && t1b.name === 'B136冒烟夹具A' && t1b.start === '', t1b);

  /* T1b 的穿透 click 派发完成后守卫已解除 → 真实外侧点击应照常关闭（不变量：不连吃） */
  await clickBackdrop(page);
  await sleep(400);
  ok('T1c 守卫解除后真实遮罩点击照常关闭新建弹窗', !(await modalOpen(page, '#zfM6FormModal')));

  /* Esc 正常关窗（不变量） */
  await ensureM6Form(page);
  await page.keyboard.press('Escape');
  await sleep(400);
  ok('T1d Esc 正常关闭新建弹窗', !(await modalOpen(page, '#zfM6FormModal')));

  /* 真实选取回填（QA②不破坏回填）：Enter 选高亮日（当天），change 解除守卫 */
  await ensureM6Form(page);
  await clickIcon(page, '#zfM6FStart');
  await sleep(600);
  await page.keyboard.press('Enter');
  await sleep(500);
  const today = await page.evaluate(() => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  });
  const t1e = await m6State(page);
  ok('T1e picker 真实选取回填、弹窗不关、字段保留', t1e.open && t1e.name === 'B136冒烟夹具A' && t1e.start === today, t1e);
  /* 清理：取消关闭 */
  await page.evaluate(() => { const b = document.querySelector('#zfM6FormModal [data-zf-m6-close]'); if (b) b.click(); });
  await sleep(400);
  ok('T1f 取消按钮正常关闭新建弹窗', !(await modalOpen(page, '#zfM6FormModal')));

  /* ===== T2 BUG-234 · M6 编辑项目弹窗 ===== */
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
    await slowPressBackdrop(page, 300);
    await sleep(500);
    const t2 = await m6State(page);
    ok('T2a 编辑弹窗 picker 挂起期【慢按 300ms】点遮罩不关窗、字段保留', t2.open && t2.name.length > 0, t2);
    /* 快速点击回归（重新挂起后；红控下 T2a 已穿透关窗，须先重开） */
    await ensureM6Edit(page);
    await clickIcon(page, '#zfM6FEnd');
    await sleep(600);
    await clickBackdrop(page);
    await sleep(500);
    const t2b = await m6State(page);
    ok('T2b 编辑弹窗 picker 挂起期【快速点击】遮罩不关窗', t2b.open && t2b.name.length > 0, t2b);
    await page.evaluate(() => { const b = document.querySelector('#zfM6FormModal [data-zf-m6-close]'); if (b) b.click(); });
    await sleep(300);
    ok('T2c 取消按钮正常关闭编辑弹窗', !(await modalOpen(page, '#zfM6FormModal')));
  } else {
    ok('T2a 编辑弹窗（无既有项目可开，未执行）', false, '项目列表为空');
  }

  /* ===== T3 BUG-234 · 矛盾待裁决创建弹窗（#relationModal + it23 裁决期限） ===== */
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
  ok('T3q 矛盾待裁决裁决期限日期框已注入', hasDeadline);
  if (hasDeadline) {
    await clickIcon(page, '#zf23fld_deadline');
    await sleep(600);
    await slowPressBackdrop(page, 300);
    await sleep(500);
    ok('T3a 矛盾待裁决弹窗 picker 挂起期【慢按 300ms】点遮罩不关窗', await modalOpen(page, '#relationModal'));
    /* 快速点击回归（重新挂起后；红控下 T3a 已穿透关窗，须先重开） */
    await ensureRelDeadline(page);
    await clickIcon(page, '#zf23fld_deadline');
    await sleep(600);
    await clickBackdrop(page);
    await sleep(500);
    ok('T3b 矛盾待裁决弹窗 picker 挂起期【快速点击】遮罩不关窗', await modalOpen(page, '#relationModal'));
  } else {
    ok('T3a 矛盾待裁决弹窗 picker 挂起期【慢按 300ms】点遮罩不关窗', false, 'deadline 未注入');
    ok('T3b 矛盾待裁决弹窗 picker 挂起期【快速点击】遮罩不关窗', false, 'deadline 未注入');
  }

  /* ===== T4 不变量：relationModal 未挂起时点遮罩照常关闭 ===== */
  if (await modalOpen(page, '#relationModal')) {
    /* 上一不挂起状态（T3b 的穿透 click 已解除挂起） */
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
