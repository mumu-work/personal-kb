#!/usr/bin/env node
/* tools/live_check_b323.cjs — 批323 线上全链复验（BUG-284 M7-F01 整场总结已入库但详情页重开不渲染）
 *
 * 全链：RPC fn_interview_session_summary_set 写夹具总结（QA qa1c 同款路径）
 *   → REST v_interview_session_ext 回读含全文（DB 层持久化）
 *   → 浏览器登录 → 深链 #interviews/<sid> 直渲详情（= 完整重开）
 *   → 断言 [data-b134-summary] 渲染全文、无「未填」徽标、无「本机暂存·未入库」徽标
 *   → reload 再重开一次，同样断言（核心：重开验持久 UI 层）
 *   → 编辑弹窗预填回归 = 全文
 *   → 清理：RPC 恢复测前原值（空），REST 回读确认
 * 夹具：产库既有 QA 夹具「B134自测场｜单场复盘总结」（e1cc2fff-0c4f-…），非用户真实数据。
 *
 * 环境变量：PROBE_BASE / PROBE_EMAIL / PROBE_PASSWORD / PROBE_CHROME / PROBE_PROXY
 * 跑法：node tools/live_check_b323.cjs
 */
'use strict';
const { execFile } = require('child_process');

const BASE = process.env.PROBE_BASE || 'https://mumu-work.github.io/personal-kb/';
const EMAIL = process.env.PROBE_EMAIL || '2033855837@qq.com';
const PASSWORD = process.env.PROBE_PASSWORD || 'mm2022';
const CHROME = process.env.PROBE_CHROME || '/usr/bin/chromium-browser';
const PROXY = process.env.PROBE_PROXY || 'http://127.0.0.1:12388';
const SUPA = 'https://ikpksxfhngikgcnbqger.supabase.co';
const ANON = 'sb_publishable_kYNu03t2Wl3QfAlh4YBLdA__MzyJ8u3';
const SID = 'e1cc2fff-0c4f-4064-9e5c-b8bd542a4d9d'; /* B134自测场｜单场复盘总结（QA 夹具） */
const STAMP = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14);
const LIVE_TEXT = '批323线上复验夹具-' + STAMP + '：整场节奏前半段被追问带着走，对节拍瓶颈的量化证据准备不足；下次先把三条产线的 OEE 口径对齐，再进细节追问。';

const out = [];
let fails = 0;
function ok(id, name, cond, detail) {
  const line = (cond ? '[PASS] ' : '[FAIL] ') + id + ' ' + name +
    (cond ? '' : ' | ' + String(detail == null ? '' : detail).slice(0, 600));
  out.push(line);
  console.log(line);
  if (!cond) fails++;
  return !!cond;
}

let TOKEN = null;
function curl(args) {
  return new Promise((resolve, reject) => {
    execFile('curl', ['-sS', '--noproxy', '*', '--max-time', '25'].concat(args),
      { maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) return reject(new Error('curl: ' + (stderr || err.message)));
        resolve(stdout);
      });
  });
}
async function grant() {
  const body = await curl(['-X', 'POST', SUPA + '/auth/v1/token?grant_type=password',
    '-H', 'apikey: ' + ANON, '-H', 'Content-Type: application/json',
    '-d', JSON.stringify({ email: EMAIL, password: PASSWORD })]);
  const j = JSON.parse(body);
  if (!j.access_token) throw new Error('auth 失败: ' + body.slice(0, 200));
  TOKEN = j.access_token;
}
async function rest(path) {
  const body = await curl(['-H', 'apikey: ' + ANON, '-H', 'Authorization: Bearer ' + TOKEN,
    SUPA + '/rest/v1/' + path]);
  try { return JSON.parse(body); } catch (e) { return { __parse_error: body.slice(0, 300) }; }
}
async function rpcSummary(sid, text) {
  const body = await curl(['-X', 'POST', SUPA + '/rest/v1/rpc/fn_interview_session_summary_set',
    '-H', 'apikey: ' + ANON, '-H', 'Authorization: Bearer ' + TOKEN,
    '-H', 'Content-Type: application/json',
    '-d', JSON.stringify({ p_session: sid, p_summary: text })]);
  return body;
}
function extOf(rows, sid) {
  if (!Array.isArray(rows)) return null;
  const r = rows.find(x => x.id === sid);
  return r ? (r.review_summary || null) : null;
}

function loadPuppeteer() {
  const candidates = [
    '/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core',
    'puppeteer-core', 'puppeteer'
  ];
  for (const c of candidates) { try { return require(c); } catch (e) {} }
  throw new Error('puppeteer-core 不可用');
}

(async () => {
  await grant();
  console.log('== live_check_b323 ' + new Date().toISOString() + ' fixture=' + SID.slice(0, 12) + ' ==');

  /* ---------- 测前 REST 快照（记录原值供恢复） ---------- */
  const preRows = await rest('v_interview_session_ext?select=id,review_summary&id=eq.' + SID);
  const preSummary = extOf(preRows, SID);
  ok('PRE', '测前夹具场 ext 读取（原总结=' + (preSummary ? '非空' : '空') + '）',
    Array.isArray(preRows), JSON.stringify(preRows).slice(0, 300));

  /* ---------- 步骤①：RPC 写总结（QA qa1c 同款）→ REST 回读 ---------- */
  const w = await rpcSummary(SID, LIVE_TEXT);
  ok('WRITE-RPC', 'fn_interview_session_summary_set 写夹具总结', !/error|message/i.test(w), w.slice(0, 200));
  const afterRows = await rest('v_interview_session_ext?select=id,review_summary&id=eq.' + SID);
  const afterSummary = extOf(afterRows, SID);
  ok('WRITE-REST', 'REST 回读含夹具全文（DB 层持久化）', afterSummary === LIVE_TEXT,
    JSON.stringify(afterSummary && afterSummary.slice(0, 40)));

  /* ---------- 步骤②：浏览器深链重开详情（= 完整重开） ---------- */
  const puppeteer = loadPuppeteer();
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new', protocolTimeout: 900000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process', '--disable-gpu',
      '--proxy-server=' + PROXY, '--proxy-bypass-list=*.supabase.co']
  });
  const p = await browser.newPage();
  await p.setViewport({ width: 1440, height: 900 });
  const jsErrs = [];
  p.on('pageerror', e => jsErrs.push(String((e && e.message) || e)));
  const wf = (fn, timeout, arg) => p.waitForFunction(fn, { timeout: timeout }, arg).then(() => true).catch(() => false);
  const detailState = () => {
    const sec = document.querySelector('#interviewMain .zf-iv-detail [data-b134-summary]');
    if (!sec) return { found: false };
    return {
      found: true,
      text: (sec.querySelector('.b134-detailtext') || {}).textContent || '',
      hasUnfilled: /未填/.test(sec.textContent || ''),
      hasLocalBadge: /本机暂存/.test(sec.textContent || ''),
      hasEmpty: /还没写整场复盘总结/.test(sec.textContent || '')
    };
  };

  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 300000 });
  const gate = await wf(() => !!(window.ZF_API && document.querySelector('#lockEmailInput')), 240000);
  if (gate) {
    const locked = await p.evaluate(() => document.body.classList.contains('zf-locked'));
    if (locked) {
      await p.evaluate(() => { document.querySelector('#lockEmailInput').value = ''; });
      await p.type('#lockEmailInput', EMAIL);
      await p.type('#lockPasswordInput', PASSWORD);
      await p.click('#unlockBtn');
    }
  }
  const unlocked = await wf(() => !document.body.classList.contains('zf-locked'), 600000);
  const ready = unlocked && await wf(() =>
    !!(window.ZF_MOD && window.ZF_MOD.ready === true && window.ZF_MOD.api &&
      window.ZF_MOD.api.D && Array.isArray(window.ZF_MOD.api.D.modules)), 240000);
  ok('READY', '登录 + ZF_MOD.ready + 数据装载', !!ready);
  if (!ready) { await browser.close(); console.log('ABORT 登录未就绪'); process.exit(2); }

  /* 深链直渲详情（zoM7BootHash：#interviews/<id> 完整重开路径） */
  async function openDetailViaHash() {
    await p.evaluate(sid => { location.hash = '#interviews/' + sid; }, SID);
    return wf(() => !!document.querySelector('#interviewMain .zf-iv-detail [data-b134-summary]'), 60000);
  }
  const det1 = await openDetailViaHash();
  ok('L1-DETAIL', '深链重开：详情页总结区出现', det1);
  /* ext 重探+重绘收敛等待（含退避余量） */
  await wf(`(() => {
    const sec = document.querySelector('#interviewMain .zf-iv-detail [data-b134-summary]');
    const t = (sec && sec.querySelector('.b134-detailtext') || {}).textContent || '';
    return t.length > 0;
  })()`, 30000);
  const s1 = await p.evaluate(detailState);
  ok('L1-RENDER', '深链重开：[data-b134-summary] 直接渲染已入库全文',
    !!(s1.found && s1.text === LIVE_TEXT), JSON.stringify({ text: s1.text && s1.text.slice(0, 40), hasEmpty: s1.hasEmpty }));
  ok('L1-BADGE', '深链重开：无「未填」徽标、无「本机暂存」徽标、无空态文案',
    !!(s1.found && !s1.hasUnfilled && !s1.hasLocalBadge && !s1.hasEmpty),
    JSON.stringify({ hasUnfilled: s1.hasUnfilled, hasLocalBadge: s1.hasLocalBadge, hasEmpty: s1.hasEmpty }));

  /* ---------- 步骤③：reload 再重开（核心：重开验持久 UI 层） ---------- */
  await p.reload({ waitUntil: 'domcontentloaded', timeout: 300000 });
  await wf(() => !!(window.ZF_API && window.ZF_MOD), 240000);
  await wf(() => window.ZF_MOD && window.ZF_MOD.ready === true, 240000);
  const det2 = await openDetailViaHash();
  ok('L2-DETAIL', 'reload 重开：详情页总结区出现', det2);
  await wf(`(() => {
    const sec = document.querySelector('#interviewMain .zf-iv-detail [data-b134-summary]');
    const t = (sec && sec.querySelector('.b134-detailtext') || {}).textContent || '';
    return t.length > 0;
  })()`, 30000);
  const s2 = await p.evaluate(detailState);
  ok('L2-RENDER', '【核心】reload 重开：渲染已入库全文、无「未填」、无「本机暂存」（BUG-284 修复验证）',
    !!(s2.found && s2.text === LIVE_TEXT && !s2.hasUnfilled && !s2.hasLocalBadge && !s2.hasEmpty),
    JSON.stringify({ text: s2.text && s2.text.slice(0, 40), hasUnfilled: s2.hasUnfilled, hasLocalBadge: s2.hasLocalBadge, hasEmpty: s2.hasEmpty }));

  /* ---------- 步骤④：编辑弹窗预填回归 ---------- */
  await p.evaluate(() => {
    const b = document.querySelector('#interviewMain .zf-iv-detail [data-m7-act="edit-session"]');
    if (b) b.click();
  });
  await wf(() => {
    const m = document.querySelector('#zoIvModalSession');
    const ta = m && m.querySelector('#zoIvSReviewSummary');
    return m && !m.hidden && ta && ta.value;
  }, 30000);
  const prefill = await p.evaluate(() => {
    const ta = document.querySelector('#zoIvSReviewSummary');
    return ta ? ta.value : null;
  });
  ok('L3-PREFILL', '编辑弹窗预填回归 = 已入库全文（extLoad(true) 路径不破坏）',
    prefill === LIVE_TEXT, JSON.stringify(prefill && prefill.slice(0, 40)));
  await p.evaluate(() => {
    const m = document.querySelector('#zoIvModalSession');
    const b = m && m.querySelector('[data-m7-act="close-modal"]');
    if (b) b.click();
  });

  ok('L4-JSERR', '全程零 JS 异常', jsErrs.length === 0, jsErrs.slice(0, 3).join(' || '));

  await browser.close();

  /* ---------- 清理：恢复测前原值 ---------- */
  await rpcSummary(SID, preSummary || '');
  const cleanRows = await rest('v_interview_session_ext?select=id,review_summary&id=eq.' + SID);
  const cleanSummary = extOf(cleanRows, SID);
  ok('CLEAN', '清理：夹具场总结恢复测前原值（' + (preSummary ? '非空' : '空') + '）',
    (cleanSummary || null) === (preSummary || null),
    JSON.stringify(cleanSummary && cleanSummary.slice(0, 40)));

  console.log(fails === 0 ? 'LIVE_CHECK_B323_PASS' : 'LIVE_CHECK_B323_FAILS=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
