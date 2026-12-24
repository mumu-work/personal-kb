/* b407_probe_lib.cjs — 批407 探针公共件：会话注入 + 浏览器启动 + 视口测量
 *
 * [为什么] 浏览器内 UI 登录会踩「假 #unlockBtn 处理器」竞态（app.js 未就绪时点击走假分支，
 *          清密码不建会话）；本件改为在页面前注入 Supabase 会话（zf.session.v1），
 *          等价于真实登录后的客户端状态，避免竞态、缩短取数时间。
 * [只读吗] 只读：只调用 auth/v1/token 换会话，不写业务数据。
 */
'use strict';
const https = require('https');

const SB_URL = 'ikpksxfhngikgcnbqger.supabase.co';
const SB_KEY = 'sb_publishable_kYNu03t2Wl3QfAlh4YBLdA__MzyJ8u3';

function loadPuppeteer() {
  const candidates = [
    '/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core',
    'puppeteer-core',
    'puppeteer'
  ];
  for (const c of candidates) { try { return require(c); } catch (e) { /* next */ } }
  throw new Error('puppeteer-core 不可用：请确认运行环境已安装');
}

function fetchToken(email, password) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ email: email, password: password });
    const req = https.request({
      host: SB_URL, path: '/auth/v1/token?grant_type=password', method: 'POST', timeout: 40000,
      headers: {
        'apikey': SB_KEY, 'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body)
      }
    }, res => {
      let data = '';
      res.on('data', c => { data += c; });
      res.on('end', () => {
        try {
          const j = JSON.parse(data);
          if (j && j.access_token) return resolve(j);
          reject(new Error('token 失败：' + data.slice(0, 200)));
        } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('token 超时')));
    req.on('error', reject);
    req.write(body); req.end();
  });
}

/** 起浏览器 → 注入会话 → 打开首页 → 等外壳解锁 */
async function openApp(opts) {
  const o = opts || {};
  const base = (o.base || process.env.SMOKE_BASE || 'http://127.0.0.1:8899/').replace(/\/?$/, '/');
  const email = o.email || process.env.SMOKE_EMAIL || '2033855837@qq.com';
  const password = o.password || process.env.SMOKE_PASSWORD || 'mm2022';
  const width = o.width || 1000, height = o.height || 860;
  const CHROME = require('../tests/smoke/chrome_path.cjs').resolveChrome();
  const puppeteer = loadPuppeteer();
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--single-process'],
    protocolTimeout: 900000
  });
  const p = await browser.newPage();
  const pageErrors = [];
  p.on('pageerror', e => pageErrors.push(String((e && e.message) || e)));
  p.on('console', m => { if (m.type() === 'error') pageErrors.push('[console] ' + String(m.text()).slice(0, 200)); });

  const tok = await fetchToken(email, password);
  const session = {
    access_token: tok.access_token, refresh_token: tok.refresh_token,
    expires_at: Date.now() + (tok.expires_in || 3600) * 1000, email: email
  };
  await p.evaluateOnNewDocument(s => {
    try { localStorage.setItem('zf.session.v1', JSON.stringify(s)); } catch (e) { /* ignore */ }
  }, session);
  await p.setViewport({ width: width, height: height });
  await p.goto(base + 'index.html', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await p.waitForFunction('!!(window.ZF_API)', { timeout: 90000 }).catch(() => {});
  let unlocked = false;
  try {
    await p.waitForFunction('!document.body.classList.contains("zf-locked")', { timeout: 120000, polling: 500 });
    unlocked = true;
  } catch (e) { unlocked = false; }
  return { browser, p, pageErrors, unlocked, base };
}

/** 视口测量：计算样式 + 渲染高度 + 视口内盒 + 命中元素 */
const MEASURE = function () {
  const q = s => document.querySelector(s);
  const cs = el => (el ? getComputedStyle(el) : null);
  const rectOf = el => {
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return {
      left: +b.left.toFixed(1), right: +b.right.toFixed(1), top: +b.top.toFixed(1),
      bottom: +b.bottom.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1)
    };
  };
  const inView = el => {
    if (!el) return false;
    const b = el.getBoundingClientRect();
    return b.width > 0 && b.height > 0 && b.right > 0 && b.left < window.innerWidth &&
      b.bottom > 0 && b.top < window.innerHeight;
  };
  const side = q('#sidebar'), nav = q('#sidebar .nav-item');
  const mm = q('#mobileMenu'), bd = q('#mobileBackdrop');
  let hit = null;
  if (mm && inView(mm)) {
    const b = mm.getBoundingClientRect();
    const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    hit = el ? (el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).trim().replace(/\s+/g, '.') : '')) : null;
    hit = hit ? hit.slice(0, 90) : null;
  }
  return {
    innerWidth: window.innerWidth,
    bodyClass: document.body.className || '',
    locked: document.body.classList.contains('zf-locked'),
    sidebar: side ? {
      display: cs(side).display, position: cs(side).position, transform: cs(side).transform,
      width: cs(side).width, offsetH: side.offsetHeight, rect: rectOf(side), inView: inView(side)
    } : null,
    navItem: rectOf(nav),
    mobileMenu: mm ? {
      display: cs(mm).display, visibility: cs(mm).visibility, opacity: cs(mm).opacity,
      offsetH: mm.offsetHeight, offsetW: mm.offsetWidth, rect: rectOf(mm), inView: inView(mm), hit
    } : null,
    backdrop: bd ? { display: cs(bd).display, rect: rectOf(bd), inView: inView(bd) } : null
  };
};

const sleep = ms => new Promise(r => setTimeout(r, ms));

module.exports = { loadPuppeteer, fetchToken, openApp, MEASURE, sleep, SB_URL, SB_KEY };
