/* tests/smoke/chrome_path.cjs — Chromium 可执行路径统一解析（批366 工程基建③）
 *
 * [是什么] 冒烟/工具脚本共用的浏览器路径解析器，替代各脚本里写死的
 *          '/usr/bin/chromium-browser'。换机 / 沙箱重建 / CI 环境下不再失效。
 * [解析顺序]（先命中先用，逐级回退）：
 *   1. 环境变量 SMOKE_CHROME（最高优先，显式覆盖）；
 *   2. 配置文件 tests/smoke/smoke.local.json 的 "chrome" 字段
 *      （本机私有配置，已 gitignore，不进仓库）；
 *   3. 常见系统路径候选（取第一个真实存在的）；
 *   4. puppeteer / puppeteer-core 自带的 executablePath()
 *      （npm 依赖装好 Chrome for Testing 时兜底，CI 走这条）。
 *   全部落空 → 抛错并给出可操作的修复指引（不静默猜路径）。
 * [用法] const { resolveChrome } = require('./chrome_path.cjs');
 *        const CHROME = resolveChrome();
 */
'use strict';
const fs = require('fs');
const path = require('path');

const SYSTEM_CANDIDATES = [
  '/usr/bin/chromium-browser',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/snap/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
];

function fromConfig() {
  try {
    const p = path.join(__dirname, 'smoke.local.json');
    if (!fs.existsSync(p)) return null;
    const cfg = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (cfg && typeof cfg.chrome === 'string' && cfg.chrome.trim()) return cfg.chrome.trim();
  } catch (e) { /* 配置损坏按未配置处理，落到下一级 */ }
  return null;
}

function fromSystem() {
  for (const c of SYSTEM_CANDIDATES) {
    try { if (fs.existsSync(c)) return c; } catch (e) { /* next */ }
  }
  return null;
}

function fromPuppeteer() {
  const candidates = [
    '/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core',
    'puppeteer-core',
    'puppeteer'
  ];
  for (const c of candidates) {
    try {
      const pp = require(c);
      if (typeof pp.executablePath !== 'function') continue;
      const p = pp.executablePath();
      if (p && fs.existsSync(p)) return p;
    } catch (e) { /* try next */ }
  }
  return null;
}

function resolveChrome() {
  if (process.env.SMOKE_CHROME && process.env.SMOKE_CHROME.trim()) {
    return process.env.SMOKE_CHROME.trim();
  }
  const cfg = fromConfig();
  if (cfg) return cfg;
  const sys = fromSystem();
  if (sys) return sys;
  const pp = fromPuppeteer();
  if (pp) return pp;
  throw new Error(
    '未找到可用的 Chromium 可执行文件。修复方式（任一）：\n' +
    '  1) 设环境变量 SMOKE_CHROME=/path/to/chrome；\n' +
    '  2) 写 tests/smoke/smoke.local.json：{"chrome": "/path/to/chrome"}；\n' +
    '  3) 安装系统 chromium / google-chrome；\n' +
    '  4) npm install（puppeteer 会自动带 Chrome for Testing）。'
  );
}

module.exports = { resolveChrome, SYSTEM_CANDIDATES };
