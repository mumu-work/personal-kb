/* 批次三八八 限流桩测量台（真实链路不可部署时的同口径替代仪器）
   [为什么存在] 批388 禁推 main、禁动线上，而 GitHub PAT 无建仓权限、jsDelivr 不以
     text/html 渲染页面（实测 301/text/plain+nosniff）——真实链路上没有可部署
     「优化后」代码的等价站点。本台在沙箱内按批388 瀑布诊断的实测参数重建链路：
     · origin 服：全局串行信号量 + 每连接 10KB/s + gzip —— 复刻 github.io 的
       HTTP/2 单连接滴漏（live 实测 h2 聚合 ~10KB/s、app.js 198KB gz 单流 20s）；
     · 4 条通道服（不同端口=不同源，每连接独立限速 + gzip + CORS *），速率取
       批388 实测单流吞吐：gcore 32KB/s、testingcf 32KB/s、cdn 10KB/s、fastly 13KB/s。
   [仪器自校] mode=before 跑修复前基线 dist（SMOKE_DIST 指向 git archive 目录）：
     串行 origin 下若 readyMs 中位数落在 live 实测 53.9s 邻域，即证明仪器与真实
     链路同口径；mode=after 的读数才作数。
   [跑法]
     node tools/perf_throttle_b388.cjs before <基线dist> [次数]   # 旧码串行 origin
     node tools/perf_throttle_b388.cjs after  <修复dist> [次数]   # 新码多通道
     输出逐次 PERF_B388_RUN 与 PERF_B388_MEDIAN（口径同 tools/perf_probe_b388.cjs）。 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const { resolveChrome } = require(path.join(__dirname, '..', 'tests', 'smoke', 'chrome_path.cjs'));

const MODE = process.argv[2] || 'after';
const DIST = path.resolve(process.argv[3] || path.join(__dirname, '..'));
const N = Math.max(1, Number(process.argv[4]) || 3);
const BASE_PORT = 10100 + Math.floor(Math.random() * 40) * 10;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const GZIP_OK = ['.html', '.js', '.css', '.json'];
const wait = ms => new Promise(r => setTimeout(r, ms));

/* 全局串行信号量（origin 专用）：复刻 h2 单连接——任一时刻只有一条响应在流。
   THROTTLE_SERIAL=0 可关闭（调试隔离用）。 */
let serialChain = Promise.resolve();
function serialAcquire() {
  let rel;
  const prev = serialChain;
  serialChain = new Promise(r => rel = r);
  return prev.then(() => rel);
}
const SERIAL_ON = process.env.THROTTLE_SERIAL !== '0';

/* 限速流式响应：rateKBs 每连接；serial=true 先拿全局信号量 */
function streamFile(res, buf, mime, rateKBs, serial, extraHeaders) {
  const gz = zlib.gzipSync(buf);
  const run = () => {
    res.writeHead(200, Object.assign({ 'content-type': mime, 'content-encoding': 'gzip', 'content-length': gz.length }, extraHeaders || {}));
    return new Promise(done => {
      let off = 0, aborted = false;
      /* 客户端中途断开（预连接/取消）必须放行信号量，否则串行 origin 永久卡死 */
      res.on('close', () => { if (off < gz.length) { aborted = true; done(); } });
      res.on('error', () => { aborted = true; done(); });
      const tick = () => {
        if (aborted) return;
        if (off >= gz.length) { res.end(); done(); return; }
        const n = Math.min(1024, gz.length - off);
        try { res.write(gz.slice(off, off + n)); } catch (e) { aborted = true; done(); return; }
        off += n;
        setTimeout(tick, 1000 / rateKBs);
      };
      tick();
    });
  };
  if (!serial) return run();
  return serialAcquire().then(rel => run().then(() => rel(), () => rel()));
}

function makeServer(root, rateKBs, serial, cors) {
  const s = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    const DBG = process.env.THROTTLE_DEBUG === '1';
    if (DBG) console.log('  [srv] req', u);
    const f = path.join(root, u === '/' ? 'index.html' : u);
    fs.readFile(f, (e, d) => {
      if (e) { res.writeHead(404, cors ? { 'access-control-allow-origin': '*' } : {}); return res.end('nf'); }
      const ext = path.extname(f);
      if (GZIP_OK.includes(ext)) {
        if (DBG) console.log('  [srv] stream-begin', u);
        streamFile(res, d, MIME[ext] || 'text/plain', rateKBs, serial, cors ? { 'access-control-allow-origin': '*' } : {})
          .then(() => { if (DBG) console.log('  [srv] stream-end', u); });
      }
      else { res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream' }); res.end(d); }
    });
  });
  /* 批次388 仪器修复：串行信号量让 5/6 条 keep-alive socket 长时间闲置，Node 默认 keepAliveTimeout=5s
     会把 Chrome 已排在那些 socket 上的请求杀死在关闭的连接上（before 模式 mods=34/cerr=63 根因）；
     真实 h2 单连接无此问题——仪器必须放大 idle 容忍才能复刻「旧码全成功」语义。 */
  s.keepAliveTimeout = 600000;
  s.headersTimeout = 601000; /* Node 要求 headersTimeout > keepAliveTimeout，否则告警 */
  s.requestTimeout = 0;
  return s;
}

const LANE_RATES = [32, 32, 10, 13]; /* gcore / testingcf / cdn / fastly（批388 实测单流） */
const LANE_IDS = ['jsd-gcore', 'jsd-cf', 'jsd-cdn', 'jsd-fastly'];

async function once(i, lanes) {
  const browser = await puppeteer.launch({
    executablePath: resolveChrome(), headless: 'new', protocolTimeout: 300000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu',
      '--proxy-server=http://127.0.0.1:12388', '--proxy-bypass-list=<-loopback>']
  });
  try {
    const page = await browser.newPage();
    await page.setCacheEnabled(false);
    const errs = [];
    page.on('pageerror', e => errs.push(String(e)));
    const cerr = [];
    page.on('console', m => { if (m.type() === 'error') cerr.push(m.text().slice(0, 120)); });
    if (lanes) await page.evaluateOnNewDocument(L => { window.ZF_B388_LANES = L; }, lanes);
    const t0 = Date.now();
    await page.goto('http://127.0.0.1:' + BASE_PORT + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 300000 });
    const readyMs = Date.now() - t0;
    await wait(500); /* 给挂在 'ready' 钩上的 define（如 mod-m6x 二次注册）留一拍再数 */
    const s = await page.evaluate(() => ({
      mods: Object.keys((window.ZF_MOD && window.ZF_MOD.modules) || {}).length,
      b388: (window.ZF_B388 && window.ZF_B388.probe) ? window.ZF_B388.probe() : null,
      banner: !!document.querySelector('#zfModSlowBanner')
    }));
    console.log('PERF_B388_RUN i=' + i + ' mode=' + MODE + ' readyMs=' + readyMs + ' mods=' + s.mods + ' errs=' + errs.length
      + ' banner=' + s.banner + ' cerr=' + cerr.length + (s.b388 ? ' b388=' + JSON.stringify({ degraded: s.b388.degraded, done: s.b388.done, failed: s.b388.failed, fallbacks: s.b388.fallbacks, laneOk: s.b388.laneOk }) : ' b388=null(基线无引导器)'));
    if (errs.length) console.log('  pageerror: ' + errs.slice(0, 3).join(' | '));
    if (cerr.length) console.log('  console.error: ' + cerr.slice(0, 4).join(' | '));
    return { readyMs, mods: s.mods, errs: errs.length };
  } finally { await browser.close(); }
}

(async () => {
  const origin = makeServer(DIST, 10, SERIAL_ON, false);
  origin.listen(BASE_PORT, '127.0.0.1');
  let lanes = null; const laneSrvs = [];
  if (MODE === 'after') {
    lanes = LANE_RATES.map((r, k) => {
      const port = BASE_PORT + 1 + k;
      laneSrvs.push(makeServer(DIST, r, false, true));
      laneSrvs[k].listen(port, '127.0.0.1');
      return { id: LANE_IDS[k], base: 'http://127.0.0.1:' + port };
    });
    /* 通道表 [gcore, testingcf, cdn, fastly]：boot 内 app.js 固定 lane0、模块轮转 1+；
       注意本台把 origin（串行 10KB/s）排除在通道表外——与线上 buildLanes 表（含 origin
       居 lane1）略有差异：线上 origin 参与轮转，此处排除以免锚定 app.js 副本与静态资源
       挤占串行信号量干扰读数；差异已在交付口径中声明。 */
  }
  const rs = [];
  for (let i = 1; i <= N; i++) rs.push(await once(i, lanes));
  const sorted = rs.map(r => r.readyMs).sort((a, b) => a - b);
  const median = sorted[Math.floor((sorted.length - 1) / 2)];
  console.log('PERF_B388_MEDIAN mode=' + MODE + ' readyMs=' + median + ' mods=' + rs[0].mods + ' errs=' + Math.max(...rs.map(r => r.errs)) + ' runs=' + sorted.join(','));
  origin.close(); laneSrvs.forEach(s => s.close());
  process.exit(0);
})().catch(e => { console.error('PERF_B388_FATAL', e); process.exit(2); });
