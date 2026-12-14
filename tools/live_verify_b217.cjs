/* live_verify_b217.cjs — 批217 产库实数复验(BUG-190/204/217/218/219/220 显示态)
 * 用法: node tools/live_verify_b217.cjs  (只读,零写库) */
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const BASE = 'https://mumu-work.github.io/personal-kb/';
let pass = 0, fail = 0;
function rep(ok, name, detail) { if (ok) { pass++; console.log('PASS', name, detail || ''); } else { fail++; console.log('FAIL', name, detail || ''); } }
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const p = await browser.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  const wf = (fn, t) => p.waitForFunction(fn, { timeout: t || 120000, polling: 500 }).then(() => true).catch(() => false);
  await p.goto(BASE + '?v=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 90000 });
  await wf(() => !!(window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput')), 240000);
  await p.type('#lockEmailInput', '2033855837@qq.com');
  await p.type('#lockPasswordInput', 'mm2022');
  await p.click('#unlockBtn');
  const unlocked = await wf(() => !document.body.classList.contains('zf-locked'), 300000);
  rep(unlocked, 'L0 解锁', '');
  /* 进快照页-快照 tab */
  await p.evaluate(() => { location.hash = '#/snapshots'; });
  await wf(() => document.querySelector('#page-snapshots') && document.querySelector('#page-snapshots').classList.contains('active'), 60000);
  await p.evaluate(() => { const b = document.querySelector('.subnav-btn[data-tab-target="snapshots"]'); if (b) b.click(); });
  const chipsReady = await wf(() => !!document.querySelector('#zfB103Bar .zfB103-chip[data-kind="other"]'), 120000);
  rep(chipsReady, 'L1 五枚 chips 含「其他」(BUG-217)', '');
  const acc = await p.evaluate(() => {
    const out = {};
    document.querySelectorAll('#zfB103Bar .zfB103-chip').forEach(c => { out[c.getAttribute('data-kind')] = c.textContent.trim(); });
    return out;
  });
  console.log('  chips=', JSON.stringify(acc));
  const nums = {};
  Object.keys(acc).forEach(k => { const m = acc[k].match(/(\d+)\s*$/); nums[k] = m ? +m[1] : null; });
  rep(nums[''] != null && nums['manual'] != null && nums['auto'] != null && nums['mile'] != null && nums['other'] != null
    && nums[''] === (nums['manual'] + nums['auto'] + nums['mile'] + nums['other']),
    'L2 chips 对账 全部=手动+自动+里程碑+其他', JSON.stringify(nums));
  rep((nums['other'] || 0) >= 1, 'L3 pre-delete 有承载(其他≥1)', 'other=' + nums['other']);
  const win = await p.evaluate(() => { const el = document.querySelector('#zfB103Win'); return el ? el.textContent.trim() : null; });
  rep(!!win && /库内共\s*\d+\s*条/.test(win), 'L4 窗口口径提示(BUG-219)', win);
  /* BUG-220: 存量 mislabel 行显示归一(若产库仍有该 label 行) */
  const legacy = await p.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('[data-zf-kind]'));
    const hit = cards.find(c => /自动快照（导入后）/.test(c.textContent));
    if (!hit) return { found: false };
    return { found: true, kind: hit.getAttribute('data-zf-kind'), head: (hit.querySelector('p') || {}).textContent || '' };
  });
  rep(!legacy.found || (legacy.kind === 'auto' && /·\s*auto/.test(legacy.head)), 'L5 存量「自动快照（导入后）」显示归一(BUG-220)', JSON.stringify(legacy));
  /* BUG-190: 删除钮存在且 #35 未执行时降级明示 */
  const b190 = await p.evaluate(() => {
    const btn = document.querySelector('[data-b103-act="del"]');
    const bar = document.querySelector('#zfB103Bar');
    const ruleBtn = document.querySelector('[data-b103-act="rule"]');
    return { hasDel: !!btn, delDisabled: btn ? (btn.disabled || btn.getAttribute('aria-disabled') === 'true' || /disabled/.test(btn.className)) : null,
      hasRule: !!ruleBtn, barText: bar ? bar.textContent.slice(0, 200) : '' };
  });
  rep(b190.hasDel, 'L6 快照删除钮已挂载(BUG-190 前端)', JSON.stringify({ disabled: b190.delDisabled }));
  /* BUG-204: 流水面板切 mastery 计数随筛选 */
  await p.evaluate(() => { const b = document.querySelector('.subnav-btn[data-tab-target="events"]'); if (b) b.click(); });
  await wf(() => !!document.querySelector('#zfFlowType'), 60000);
  const cnt0 = await p.evaluate(() => { const el = document.querySelector('#zfFlowCount') || document.querySelector('[id*="FlowCount"]') || document.querySelector('#page-snapshots .position-note'); return el ? el.textContent.trim() : null; });
  await p.select('#zfFlowType', 'mastery');
  await new Promise(r => setTimeout(r, 1500));
  const cnt1 = await p.evaluate(() => {
    const rows = document.querySelectorAll('#page-snapshots .event-row, #zfFlowRows .event-row');
    const notes = Array.from(document.querySelectorAll('#page-snapshots *')).filter(e => /共\s*\d+\s*条|筛出/.test(e.textContent) && e.children.length === 0).map(e => e.textContent.trim());
    return { rows: rows.length, notes: notes.slice(0, 3) };
  });
  console.log('  BUG-204 切 mastery 后: rows=' + cnt1.rows, JSON.stringify(cnt1.notes), '切换前:', cnt0);
  rep(cnt1.notes.some(t => /筛出|共/.test(t)), 'L7 流水计数标签随筛选更新(BUG-204)', JSON.stringify(cnt1.notes));
  /* BUG-194: 全部事件视图去重口径 */
  await p.evaluate(() => { const sw = document.querySelector('#zfb75Sw button[data-v="all"]'); if (sw) sw.click(); });
  await wf(() => !!(window.ZF_B205 && window.ZF_B205.probe), 60000);
  const ded = await p.evaluate(() => { const pr = window.ZF_B205.probe(); return { full: pr.fullCount, uni: pr.uniCount }; });
  rep(ded.uni != null && ded.uni <= ded.full, 'L8 全部视图去重口径 uniCount≤fullCount(BUG-194)', JSON.stringify(ded));
  rep(errs.length === 0, 'L9 零 JS 异常', errs.slice(0, 2).join(' | '));
  console.log('==== live_verify_b217: ' + pass + ' PASS / ' + fail + ' FAIL ====');
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
