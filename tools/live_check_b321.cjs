#!/usr/bin/env node
/* tools/live_check_b321.cjs — 批321 线上全链实测（BUG-283 反推弹窗失效关系口径修复）
 *
 * 全链：建夹具项目 → 挑未归属题关联（应用内写路径 fn_* RPC）→ 重载开反推弹窗
 *   （已关联组含夹具题并标注夹具项目名、计数=REST 有效口径+1）
 *   → 应用内删除夹具项目（fn_project_delete，软删→关系 invalidated）
 *   → 重载再开弹窗（夹具题回归未归属组、已删项目名消失、计数=REST 有效口径）
 *   → 清理（fn_project_purge 尝试；失败则留软删态——仍属应用内删除路径）
 * 判据：REST 有效口径（invalidated_at=is.null）与弹窗两组计数逐拍一致；raw 口径作对照。
 *
 * 环境变量：PROBE_BASE / PROBE_EMAIL / PROBE_PASSWORD / PROBE_CHROME / PROBE_PROXY
 * 跑法：node tools/live_check_b321.cjs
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
const STAMP = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14);
const FIXNAME = '批321夹具项目-' + STAMP;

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
const sleep = ms => new Promise(r => setTimeout(r, ms));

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
/* 与 api.js projectReverseQuestions 同口径的两读（同视图同过滤同排序同 cap=120） */
async function restCaliber(rawToo) {
  const qs = await rest('v_interview_questions?select=id,seq,question' +
    '&deleted_at=is.null&session_deleted_at=is.null&order=created_at.desc&limit=120');
  const rels = await rest('v_interview_relations?select=question_id,project_id' +
    '&project_id=not.is.null&invalidated_at=is.null&limit=500');
  const byQ = {};
  (Array.isArray(rels) ? rels : []).forEach(x => {
    if (!x.question_id) return;
    (byQ[x.question_id] = byQ[x.question_id] || []).push(x.project_id);
  });
  const linked = [], orphan = [];
  (Array.isArray(qs) ? qs : []).forEach(x => {
    if (byQ[x.id] && byQ[x.id].length) linked.push(x); else orphan.push(x);
  });
  const r = { linked: linked, orphan: orphan, qsTotal: (qs || []).length, relsValid: (rels || []).length };
  if (rawToo) {
    const raw = await rest('v_interview_relations?select=question_id,project_id' +
      '&project_id=not.is.null&limit=500');
    const byRaw = {};
    (Array.isArray(raw) ? raw : []).forEach(x => { if (x.question_id) byRaw[x.question_id] = 1; });
    r.rawLinked = (Array.isArray(qs) ? qs : []).filter(x => byRaw[x.id]).length;
    r.rawOrphan = r.qsTotal - r.rawLinked;
    r.relsRaw = (raw || []).length;
  }
  return r;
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
  console.log('== live_check_b321 ' + new Date().toISOString() + ' fixture=' + FIXNAME + ' ==');

  /* ---------- 测前 REST 口径快照（raw 对照证明 raw≠有效） ---------- */
  const pre = await restCaliber(true);
  ok('PRE-Q', '测前题目读取（在用 ' + pre.qsTotal + ' 题）', pre.qsTotal > 0, JSON.stringify(pre).slice(0, 300));
  ok('PRE-DIFF', '测前 raw 口径≠有效口径（raw 已关联 ' + pre.rawLinked + ' / 有效 ' + pre.linked.length + '，raw 未归属 ' + pre.rawOrphan + ' / 有效 ' + pre.orphan.length + '）——产库确有失效关系',
    pre.rawLinked > pre.linked.length, JSON.stringify({ rawLinked: pre.rawLinked, linked: pre.linked.length, rawOrphan: pre.rawOrphan, orphan: pre.orphan.length, relsRaw: pre.relsRaw, relsValid: pre.relsValid }));
  if (!pre.orphan.length) { console.log('ABORT 无未归属题可挑'); process.exit(2); }
  const FQ = pre.orphan[0];
  console.log('   夹具题：' + FQ.seq + ' ' + String(FQ.question).slice(0, 60));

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
  function measure(sel) {
    return p.evaluate(s => {
      const el = document.querySelector(s);
      if (!el) return null;
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return { x: r.x + r.width / 2, y: r.y + r.height / 2,
        visible: st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0,
        hitSelf: !!(hit && (hit === el || el.contains(hit))) };
    }, sel);
  }
  async function boot() {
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
    const ready = unlocked ? await wf(() =>
      !!(window.ZF_MOD && window.ZF_MOD.ready === true && window.ZF_MOD.api &&
        window.ZF_MOD.api.D && Array.isArray(window.ZF_MOD.api.D.modules)), 240000) : false;
    return ready;
  }

  const ready0 = await boot();
  ok('READY', '登录 + ZF_MOD.ready + 数据装载', ready0);
  if (!ready0) { await browser.close(); console.log('ABORT 登录未就绪'); process.exit(2); }

  /* ---------- 步骤①：应用内写路径建项目 + 关联夹具题 ---------- */
  const created = await p.evaluate(async (name, qid) => {
    try {
      const row = await window.ZF_API.projectUpsert({ name: name, start_date: '2026-12-15', end_date: '2026-12-31', client_request_id: 'b321-' + Date.now() });
      const pid = row && row.id;
      if (!pid) return { err: 'upsert 未返回 id: ' + JSON.stringify(row) };
      await window.ZF_API.projectLinkQuestion(qid, pid, '实战案例应用', '批321全链实测夹具（测后删除）');
      return { pid: pid };
    } catch (e) { return { err: String((e && e.message) || e) }; }
  }, FIXNAME, FQ.id);
  ok('CREATE', '建夹具项目并关联夹具题（fn_project_upsert + fn_relation_create_to_project）', !!(created && created.pid), JSON.stringify(created));
  if (!created || !created.pid) { await browser.close(); console.log('ABORT 夹具创建失败'); process.exit(2); }
  const PID = created.pid;

  const relCheck = await rest('v_interview_relations?question_id=eq.' + FQ.id + '&project_id=eq.' + PID + '&select=question_id,project_id,invalidated_at');
  ok('LINK-REST', '关联落库且 invalidated_at 为空', Array.isArray(relCheck) && relCheck.length === 1 && relCheck[0].invalidated_at == null, JSON.stringify(relCheck));

  /* ---------- 步骤②：重载（让 M6.rows 含夹具项目）→ 开弹窗验证已关联组 ---------- */
  await p.reload({ waitUntil: 'domcontentloaded', timeout: 300000 });
  const ready1 = await wf(() => !!(window.ZF_MOD && window.ZF_MOD.ready === true), 300000) &&
    await wf(() => !document.body.classList.contains('zf-locked'), 60000);
  ok('RELOAD1', '建项目后重载就绪（会话保持，无需重登）', ready1);

  const exp1 = await restCaliber(false);
  ok('EXP1', '关联后 REST 有效口径：已关联 ' + exp1.linked.length + '（=测前+1）、未归属 ' + exp1.orphan.length + '（=测前-1）',
    exp1.linked.length === pre.linked.length + 1 && exp1.orphan.length === pre.orphan.length - 1,
    JSON.stringify({ linked: exp1.linked.length, orphan: exp1.orphan.length, preLinked: pre.linked.length, preOrphan: pre.orphan.length }));

  async function openReverseModal() {
    await p.evaluate(() => { location.hash = '#projects'; });
    const hasEntry = await wf(() => !!document.querySelector('#zfM6List .zf-m6-toolbar [data-zf-m6-act="reverse"], [data-zf-m6-act="reverse"]'), 120000);
    if (!hasEntry) return { opened: false, why: '入口未出现' };
    const m = await measure('#zfM6List .zf-m6-toolbar [data-zf-m6-act="reverse"]');
    const btn = (m && m.visible) ? m : await measure('[data-zf-m6-act="reverse"]');
    if (!btn || !btn.visible) return { opened: false, why: '入口不可见' };
    await p.mouse.click(btn.x, btn.y);
    const opened = await wf(() => {
      const m2 = document.querySelector('#zfM6ReverseModal');
      return m2 && !m2.hidden && m2.querySelectorAll('input[name="zfM6RvPick"]').length > 0;
    }, 60000);
    return { opened: opened };
  }
  function grabModal() {
    return p.evaluate(() => {
      const m = document.querySelector('#zfM6ReverseModal');
      if (!m || m.hidden) return null;
      const heads = Array.from(m.querySelectorAll('.zf-m6-rvgrp')).map(h => (h.textContent || '').trim());
      const picks = Array.from(m.querySelectorAll('.zf-m6-pick')).map(lb => {
        const radio = lb.querySelector('input[name="zfM6RvPick"]');
        const smalls = Array.from(lb.querySelectorAll('small')).map(s => s.textContent || '');
        const linkedNote = smalls.find(t => t.indexOf('已关联') === 0) || null;
        return { id: radio ? radio.value : null, text: (lb.textContent || '').replace(/\s+/g, ' ').slice(0, 200), linkedNote: linkedNote };
      });
      const listText = (m.querySelector('#zfM6RvList') || {}).textContent || '';
      return { heads: heads, picks: picks, listText: listText };
    });
  }

  const mo1 = await openReverseModal();
  ok('OPEN1', '关联后开反推弹窗（真实坐标点击工具栏入口）', mo1.opened, JSON.stringify(mo1));
  const g1 = mo1.opened ? await grabModal() : null;
  const fq1 = g1 ? g1.picks.find(x => x.id === FQ.id) : null;
  ok('G1-HEADS', '弹窗两组计数=REST 有效口径：尚未归属（' + exp1.orphan.length + '）、已关联（' + exp1.linked.length + '）',
    !!(g1 && g1.heads.length === 2 &&
      g1.heads[0].indexOf('尚未归属项目的面试问题（' + exp1.orphan.length + '）') >= 0 &&
      g1.heads[1].indexOf('已关联项目的面试问题（' + exp1.linked.length + '）') >= 0),
    JSON.stringify(g1 && g1.heads));
  ok('G1-LINKED', '夹具题在已关联组且标注夹具项目名「' + FIXNAME + '」',
    !!(fq1 && fq1.linkedNote && fq1.linkedNote.indexOf(FIXNAME) >= 0),
    JSON.stringify(fq1));

  /* ---------- 步骤③：应用内删除夹具项目 ---------- */
  const del = await p.evaluate(async (pid) => {
    try { await window.ZF_API.projectDelete(pid); return { ok: true }; }
    catch (e) { return { err: String((e && e.message) || e) }; }
  }, PID);
  ok('DELETE', '应用内删除夹具项目（fn_project_delete，软删）', !!(del && del.ok), JSON.stringify(del));

  const relAfter = await rest('v_interview_relations?question_id=eq.' + FQ.id + '&project_id=eq.' + PID + '&select=question_id,project_id,invalidated_at');
  ok('DEL-REST', '删除后关系行 invalidated_at 已置位（失效≠删除，BUG-283 根因场景落成）',
    Array.isArray(relAfter) && relAfter.length === 1 && relAfter[0].invalidated_at != null, JSON.stringify(relAfter));

  /* ---------- 步骤④：再开弹窗验证修复后口径 ---------- */
  const exp2 = await restCaliber(true);
  /* raw 按「题目去重」计：夹具题测前本就有失效关系（PRE-DIFF 已证 raw 4≠有效 2），
     新增一条失效关系不改 raw 题目数——期望 raw 与测前持平、有效口径回落到测前值。 */
  ok('EXP2', '删除后 REST：有效口径回落至测前（已关联 ' + exp2.linked.length + ' / 未归属 ' + exp2.orphan.length + '）而 raw 口径仍虚高（raw 已关联 ' + exp2.rawLinked + ' / raw 未归属 ' + exp2.rawOrphan + '，与有效差 ' + (exp2.rawLinked - exp2.linked.length) + ' 题）',
    exp2.linked.length === pre.linked.length && exp2.orphan.length === pre.orphan.length &&
    exp2.rawLinked === pre.rawLinked && exp2.rawOrphan === pre.rawOrphan &&
    exp2.rawLinked > exp2.linked.length,
    JSON.stringify({ linked: exp2.linked.length, orphan: exp2.orphan.length, rawLinked: exp2.rawLinked, rawOrphan: exp2.rawOrphan }));

  await p.reload({ waitUntil: 'domcontentloaded', timeout: 300000 });
  const ready2 = await wf(() => !!(window.ZF_MOD && window.ZF_MOD.ready === true), 300000) &&
    await wf(() => !document.body.classList.contains('zf-locked'), 60000);
  ok('RELOAD2', '删除后重载就绪', ready2);

  const mo2 = await openReverseModal();
  ok('OPEN2', '删除后再开反推弹窗', mo2.opened, JSON.stringify(mo2));
  const g2 = mo2.opened ? await grabModal() : null;
  const fq2 = g2 ? g2.picks.find(x => x.id === FQ.id) : null;
  ok('G2-HEADS', '删除后弹窗两组=有效口径：尚未归属（' + exp2.orphan.length + '）、已关联（' + exp2.linked.length + '）（raw 口径会是 未归属（' + exp2.rawOrphan + '）/已关联（' + exp2.rawLinked + '））',
    !!(g2 && g2.heads.length === 2 &&
      g2.heads[0].indexOf('尚未归属项目的面试问题（' + exp2.orphan.length + '）') >= 0 &&
      g2.heads[1].indexOf('已关联项目的面试问题（' + exp2.linked.length + '）') >= 0),
    JSON.stringify(g2 && g2.heads));
  ok('G2-ORPHAN', '夹具题回归未归属组（行内无「已关联」标注）', !!(fq2 && !fq2.linkedNote), JSON.stringify(fq2));
  ok('G2-NONAME', '已删夹具项目名「' + FIXNAME + '」在弹窗内完全消失',
    !!(g2 && g2.listText.indexOf(FIXNAME) < 0),
    g2 ? (g2.listText.indexOf(FIXNAME) >= 0 ? '仍出现于：' + g2.listText.slice(Math.max(0, g2.listText.indexOf(FIXNAME) - 40), g2.listText.indexOf(FIXNAME) + 60) : 'ok') : 'no modal');

  /* ---------- 步骤⑤：清理（purge 尝试；失败留软删态） ---------- */
  const purge = await p.evaluate(async (pid, name) => {
    try { const r = await window.ZF_API.projectPurge(pid, name); return { ok: true, ret: r }; }
    catch (e) { return { err: String((e && e.message) || e) }; }
  }, PID, 'PURGE');  /* p_confirm 语义（线上实测探得）：必须逐字传 'PURGE' */
  const purgeCheck = (purge && purge.ok) ? await rest('v_projects?id=eq.' + PID + '&select=id,name,deleted_at') : null;
  if (purge && purge.ok) {
    console.log('[INFO] PURGE 夹具已彻底清除，库内核查: ' + JSON.stringify(purgeCheck));
  } else {
    console.log('[INFO] PURGE 未执行成功（夹具保留软删态=应用内删除路径终态）: ' + JSON.stringify(purge));
  }

  ok('JSERR', '全程零 JS 异常', jsErrs.length === 0, jsErrs.join(' || ').slice(0, 400));

  await browser.close();
  console.log(fails === 0 ? 'LIVE_CHECK_B321_PASS' : 'LIVE_CHECK_B321_FAIL(' + fails + ')');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e && e.stack || e); process.exit(2); });
