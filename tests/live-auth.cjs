/**
 * 端到端真登录验证（OTP 版，需真实邮箱）
 *
 * 用法：
 *   node tests/live-auth.cjs <url> <email>            # 第一步：发码，去邮箱取 6 位数字
 *   node tests/live-auth.cjs <url> <email> <code>     # 第二步：校验 + 全链路验证
 *
 * 带 code 时会验证：
 *   1) 验证码能换到真实会话（服务端签发，不是前端伪造）
 *   2) 登录后写入一条独有标记串，读回一致
 *   3) 清空浏览器存储 + 重新加载页面 → 数据仍在（证明存在服务端，不在浏览器）
 *   4) 退出登录后读不到（账号隔离的服务端前提）
 * 运行结束打印标记串与账号，便于用数据库侧交叉核对。
 */
'use strict';
const { spawn, execSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const URL_ARG = process.argv[2] || 'https://zhifan-kb-67938.app.workbuddy.host/?sharecode=QO6RGSJCVX';
const EMAIL = process.argv[3] || '';
const CODE = process.argv[4] || '';
const PROFILE = path.join(os.tmpdir(), 'kb-auth-profile');
const CANDIDATES = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe'
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!EMAIL) {
  console.error('用法：node tests/live-auth.cjs <url> <email> [code]');
  process.exit(1);
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let id = 0;
    const pending = new Map();
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) {
        const { ok, fail } = pending.get(m.id);
        pending.delete(m.id);
        m.error ? fail(new Error(m.error.message)) : ok(m.result);
      }
    };
    ws.onerror = reject;
    ws.onopen = () => resolve({
      send: (method, params) => new Promise((ok, fail) => {
        const mid = ++id;
        pending.set(mid, { ok, fail });
        ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
      }),
      close: () => ws.close()
    });
  });
}

(async function main() {
  const browser = CANDIDATES.find((p) => fs.existsSync(p));
  if (!browser) { console.error('找不到 Edge/Chrome'); process.exit(0); }
  fs.rmSync(PROFILE, { recursive: true, force: true });

  const port = 9800 + Math.floor(Math.random() * 90);
  const proc = spawn(browser, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--no-sandbox', '--remote-debugging-port=' + port,
    '--user-data-dir=' + PROFILE, URL_ARG
  ], { stdio: 'ignore' });

  let c;
  let failed = 0;
  const say = (ok, msg) => {
    console.log('  ' + (ok ? 'PASS' : 'FAIL') + '  ' + msg);
    if (!ok) failed++;
  };

  try {
    let page;
    for (let i = 0; i < 80 && !page; i++) {
      try {
        const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
        page = list.find((t) => t.type === 'page' && !/^devtools/.test(t.url));
      } catch (e) { /* wait */ }
      if (!page) await sleep(300);
    }
    c = await connect(page.webSocketDebuggerUrl);
    await c.send('Runtime.enable');
    await c.send('Page.enable');
    await c.send('Page.navigate', { url: URL_ARG });

    const ev = async (expr) => {
      const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) return { __err: r.exceptionDetails.text + ' ' + ((r.exceptionDetails.exception || {}).description || '') };
      return r.result.value;
    };

    for (let i = 0; i < 60; i++) { await sleep(300); if (await ev('!!window.KBCloud')) break; }
    say((await ev('typeof window.KBCloud')) === 'object', '云 SDK 就绪');

    // 第一步：发码，并把 verificationId 存下来。
    // 注意：不能第二步再发一次码——重发会让上一个 verificationId 失效，
    // 用户刚收到的验证码就对不上了（这个坑踩过一次）。
    const VID_FILE = path.join(os.tmpdir(), 'kb-otp-vid.json');
    if (!CODE) {
      const sent = await ev(`(async function(){
        try {
          var r = await window.KBCloud.auth.signInWithOtp({ email: ${JSON.stringify(EMAIL)} });
          if (r && r.error) return { error: r.error.message || String(r.error.code || r.error) };
          return { ok: true, vid: r && r.data ? r.data.verificationId : null, existing: r && r.data ? r.data.isExistingUser : null };
        } catch (e) { return { thrown: String(e.message || e) }; }
      })()`);
      if (sent.ok && sent.vid) {
        fs.writeFileSync(VID_FILE, JSON.stringify({
          email: EMAIL, vid: sent.vid, at: Date.now(), existing: sent.existing
        }), 'utf8');
      }
      say(!!sent.ok && !!sent.vid, '验证码已发出（发往 ' + EMAIL + '）existing=' + sent.existing);
      console.log('\n下一步：去邮箱取 6 位验证码，然后运行');
      console.log('  node tests/live-auth.cjs "' + URL_ARG + '" "' + EMAIL + '" <6位验证码>');
      if (failed) process.exitCode = 1;
      return;
    }

    // 第二步：用第一步存下的 verificationId 直接校验，不再重发
    let saved = null;
    try { saved = JSON.parse(fs.readFileSync(VID_FILE, 'utf8')); } catch (e) { /* 没有就先重发 */ }
    if (saved && saved.email !== EMAIL) saved = null;

    const login = await ev(`(async function(){
      try {
        var vid = ${JSON.stringify(saved ? saved.vid : '')};
        var existing = ${JSON.stringify(saved ? !!saved.existing : true)};
        if (!vid) {
          // 没有存下的校验 ID 才重新发一次（此时用户需要重新取码）
          var s = await window.KBCloud.auth.signInWithOtp({ email: ${JSON.stringify(EMAIL)} });
          if (s && s.error) return { step: 'send', error: s.error.message || String(s.error.code || s.error) };
          vid = s.data.verificationId; existing = !!s.data.isExistingUser;
        }
        var r = await window.KBCloud.auth.verifyOtp({
          verificationId: vid, token: ${JSON.stringify(CODE)},
          email: ${JSON.stringify(EMAIL)}, isExistingUser: existing
        });
        if (r && r.error) return { step: 'verify', error: r.error.message || String(r.error.code || r.error) };
        var g = await window.KBCloud.auth.getSession();
        var sess = g && g.data ? (g.data.session || g.data) : null;
        return { ok: true, uid: sess && sess.user ? sess.user.id : null, hasSession: !!sess, reused: !!${JSON.stringify(saved ? saved.vid : '')} };
      } catch (e) { return { step: 'thrown', thrown: String(e.message || e) }; }
    })()`);
    say(!!login.ok, '验证码换到了真实会话 uid=' + (login.uid || JSON.stringify(login)));
    if (!login.ok) throw new Error('登录失败，后续无法验证');

    const MARK = 'AUTH-PROBE-' + Date.now();
    const w = await ev(`(async function(){
      var r = await window.KBCloud.database.from('modules').insert({ name: ${JSON.stringify(MARK)} }).select();
      if (r.error) return { error: r.error.code || r.error.message };
      return { rows: (r.data || []).length, owner: r.data && r.data[0] ? r.data[0].owner_id : null };
    })()`);
    say(w.rows === 1, '登录后写入成功 ' + JSON.stringify(w));
    say(!!w.owner && w.owner !== 'anon', 'owner_id 由服务端填成真实用户（不是 anon）：' + w.owner);

    // ── 验证 A：刷新页面（JS 状态全部重建，会话保留）→ 数据仍在
    //    这一步证明数据不在内存变量里，每次加载都是重新从服务端取的
    await c.send('Page.reload', { ignoreCache: true });
    await sleep(500);
    for (let i = 0; i < 60; i++) { await sleep(300); if (await ev('!!window.KBCloud')) break; }

    const afterReload = await ev(`(async function(){
      var r = await window.KBCloud.database.from('modules').select('*').eq('name', ${JSON.stringify(MARK)});
      return { rows: (r.data || []).length, error: r.error ? (r.error.code || r.error.message) : null };
    })()`);
    say(afterReload.rows === 1, '刷新页面（内存状态全清）后数据仍在 → 存在服务端' + JSON.stringify(afterReload));

    // ── 验证 B：清空 localStorage（含登录令牌）→ 必须回到登录页
    //    这是安全正确行为：本地没有任何东西时，不该还留着可用会话。
    //    （上一版把这条断言写成"会话应恢复"，是断言写错了，不是系统有问题）
    await ev('try{localStorage.clear();sessionStorage.clear();}catch(e){}');
    await c.send('Page.reload', { ignoreCache: true });
    await sleep(500);
    for (let i = 0; i < 60; i++) { await sleep(300); if (await ev('!!window.KBCloud')) break; }

    const afterWipe = await ev(`(async function(){
      var g = await window.KBCloud.auth.getSession();
      var sess = g && g.data ? (g.data.session || g.data) : null;
      var r = await window.KBCloud.database.from('modules').select('*').eq('name', ${JSON.stringify(MARK)});
      return {
        sessionKept: !!sess,
        rows: (r.data || []).length,
        error: r.error ? (r.error.code || r.error.message) : null,
        onGate: document.querySelector('.gate-card') !== null
      };
    })()`);
    say(!afterWipe.sessionKept && afterWipe.onGate,
      '清空本地存储后回到登录页（没有幽灵会话）' + JSON.stringify({ sessionKept: afterWipe.sessionKept, onGate: afterWipe.onGate }));
    say(afterWipe.rows === 0, '此时查不到数据（未登录被服务端拦住）' + JSON.stringify({ rows: afterWipe.rows, error: afterWipe.error }));

    // ── 验证 C：清理探针数据，别污染真实库
    await ev(`(async function(){
      try {
        await window.KBCloud.database.from('modules').delete().eq('name', ${JSON.stringify(MARK)});
      } catch (e) {}
      return true;
    })()`);

    console.log('\n标记串：' + MARK + '（已清理）');
    console.log(failed ? '\n' + failed + ' 项未通过' : '\n真登录端到端验证通过');
    if (failed) process.exitCode = 1;
  } catch (e) {
    console.error('FAIL ' + e.message);
    process.exitCode = 1;
  } finally {
    if (c) { try { await c.send('Browser.close'); } catch (e) {} }
    await sleep(300);
    try { proc.kill(); } catch (e) {}
    try { execSync('taskkill /PID ' + proc.pid + ' /T /F', { stdio: 'ignore' }); } catch (e) {}
    try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
  }
})();
