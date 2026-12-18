/* 批次三六八（批368 · 方案B + 挂载双模式）冒烟：挂载素材私有存储 + 公开/私有双模式
   本地桩：HTTP 静态服 + RPC/会话桩 + /rest/v1/mount_links 表桩（含 visibility/storage_path
   字段，COLS_MISSING 开关模拟 SQL #51 未执行的列缺失 400）+ /storage/v1 桩
   （object 上传 / object/sign 签名 / object DELETE，全台账记录）。

   T0【源码锚】mod-b368.js 在位含核心锚（kb-materials / object/sign / data-b368-open / ZF_B368）；
      app.js ZF_MOD_FILES 含 'b368' 注册行；mod-b262.js 含 openBuiltin 委派锚 + 私有存储 meta 文案；
      mod-b359.js 含播种私有载荷锚；sql/051 在位含版本闸/私有桶/四策略/回填锚；index.html 冻结基线未动
   T1【入口与徽标】面板出现 #zfB368Wrap 私有上传子区块（file input 限 .html/.htm + 上传钮）；
      私有种子行徽标「私有」(zf-b368-priv)、公开行徽标「公开」；总览 chip 同有徽标
   T2【私有打开】私有行「打开」控件已换 data-b368-open（data-b355-open 摘除）→ 点击 →
      桩收到 POST /object/sign/kb-materials/six-sigma-ch1.html（Authorization: Bearer tok）→
      （批377 BUG-306）同页 fetch 签名地址取回字节 → 新标签以 blob: 同源 URL 渲染真实页面
      （title=B368签名素材页 + h1 在位）+ ZF_B368.lastBlob() 字节对账；取件 400 走友好文案兜底
   T3【公开打开】公开行「打开」仍是 data-b355-open → 点击 → 新标签=公开 URL；sign 端点零增量
   T4【未登录私有不可取】无会话页面 ZF_B368.openBuiltin() → 返回 false、sign 零调用、零新标签
   T5【私有上传】选 html 文件点上传 → 桩收 storage POST（x-upsert:true，路径 u/...）+
      mount_links POST（visibility:'private'、storage_path=同路径）→ 列表重载新行带「私有」徽标
   T6【50MB 守卫】塞 52428801 字节文件 → 点上传 → storage/mount_links 零请求，提示含「50 MB」
   T7【编辑私有行】编辑弹窗：#zfB355EdUrl 只读、#zfB355EdSave 隐藏、#zfB368EdSave 在位、
      说明行含 kb-materials/ → 改名保存 → PATCH 体仅 name/description/category（无 url/visibility/storage_path）
   T8【降级与恢复】桩切列缺失 → reloadMap → degraded()=true、上传钮 disabled、私有行控件回 data-b355-open、
      徽标「公开」；切回 → reloadMap → 恢复私有口径（双向状态驱动）
   T9【私有删除】两次点击 armed 确认 → mount_links DELETE（id 过滤）+ storage DELETE 对象（同路径）
   T10【内置委派】登录态 ZF_B368.openBuiltin() → sign 请求 six-sigma-ch1.html + 新标签 blob: 渲染
   T11【不变量】全程零 JS 异常

   跑法：node tools/smoke_b368.cjs（SMOKE_DIST 默认 .. 即仓库根）
       红控 SMOKE_DIST=<修复前基线目录>（git archive 构造）：T0a~T0e 红字面复现
       （批377 BUG-307：T0f 改相对断言——工作树 index.html 与 git HEAD 逐字节一致，
       不再随基线目录变红），交互用例 HAVE=false 门控逐条记预期红，全程不中断。 */
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const puppeteer = require('/opt/nodejs/22/lib/node_modules/@agent-infra/mcp-server-browser/node_modules/puppeteer-core');
const DIST = process.env.SMOKE_DIST ? path.resolve(__dirname, process.env.SMOKE_DIST) : path.join(__dirname, '..');
let APPJS = '', MB368 = '', MB262 = '', MB359 = '', SQL51 = '', INDEX = null;
try { APPJS = fs.readFileSync(path.join(DIST, 'app', 'app.js'), 'utf8'); } catch (e) { }
try { MB368 = fs.readFileSync(path.join(DIST, 'app', 'mod-b368.js'), 'utf8'); } catch (e) { }
try { MB262 = fs.readFileSync(path.join(DIST, 'app', 'mod-b262.js'), 'utf8'); } catch (e) { }
try { MB359 = fs.readFileSync(path.join(DIST, 'app', 'mod-b359.js'), 'utf8'); } catch (e) { }
try { SQL51 = fs.readFileSync(path.join(DIST, 'sql', '051_private_mount_storage.sql'), 'utf8'); } catch (e) { }
try { INDEX = fs.readFileSync(path.join(DIST, 'index.html')); } catch (e) { }
const HAVE = !!MB368 && APPJS.indexOf("'b368'") >= 0;
const PORT = Number(process.env.SMOKE_PORT || (9850 + Math.floor(Math.random() * 100)));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const NOW = Date.now(); const iso = ms => new Date(NOW - ms).toISOString();
const wait = ms => new Promise(r => setTimeout(r, ms));

const RPCS = {
  fn_stats: () => ({ modules: 1, nodes: 2, blocks: 0, relations: 0, pendingItems: 0, versions: 0,
    statusCounts: {}, mastery: {}, schemaVersion: '4.33', lastBackupAt: iso(86400e3), lastBackupBytes: 1000 }),
  fn_pending_list: { items: [], total: 0 }, fn_batch_list: { items: [] }, fn_pending_handled_list: { items: [] },
  fn_pending_deleted_list: { items: [] }, fn_review_due_list: { items: [], total: 0 },
  fn_search: { groups: {}, items: [], total: 0 }, fn_node_open: { ok: true },
  fn_interview_search: { total: 0, items: [] }, fn_relation_repairs: { items: [] },
  fn_attachment_list: { total: 0, items: [] }, fn_tag_list: { total: 0, zeroUse: 0, items: [] },
  fn_module_impact: { nodes: 2, crossRels: 0, snapshots: 0 },
  fn_project_stats: { total: 1, active: 1, archived: 0, deleted: 0 },
  fn_project_blind_list: { items: [], total: 0 }
};
function pick(view) {
  if (view === 'v_nodes') return [
    { id: 'n3680000-0000-4000-8000-0000000000n1', module_id: 'm3680000-0000-4000-8000-0000000000m1', parent_id: null, number: '1', title: '冒烟节点', sort_index: 1, rev: 1, status: '已整理', mastery: '理解', tags: [], deleted_at: null, updated_at: iso(3600e3), created_at: iso(7200e3) }];
  if (view === 'v_module_stats') return [
    { module_id: 'm3680000-0000-4000-8000-0000000000m1', name: '冒烟模块', intro: 'x', node_count: 1, block_count: 0, done_count: 0, sort_index: 1 }];
  if (view === 'v_node_ext') return [{ id: 'n3680000-0000-4000-8000-0000000000n1', node_role: '普通', rev: 1 }];
  return [];
}

/* ---- mount_links 表桩（含可见性双字段；COLS_MISSING 模拟 SQL #51 未执行） ---- */
const SEED_ID = 'ml368-see0-0000-4000-8000-0000000000a1';
const PUB_ID = 'ml368-pub0-0000-4000-8000-0000000000b2';
const DB = {
  rows: [
    { id: SEED_ID, user_id: 'u1', name: '六西格玛 · 第一章', url: 'six-sigma-ch1.html', description: '', category: '学习文件', sort: 0, visibility: 'private', storage_path: 'six-sigma-ch1.html', created_at: iso(7200e3), updated_at: iso(7200e3) },
    { id: PUB_ID, user_id: 'u1', name: '公开教材示例', url: 'https://example.com/pub.html', description: '公开', category: '学习文件', sort: 1, visibility: 'public', storage_path: null, created_at: iso(3600e3), updated_at: iso(3600e3) }
  ]
};
let COLS_MISSING = false;
const posts = [], patches = [], deletes = [];
let rowSeq = 0;
function mountLinks(req, res, u) {
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  let b = '';
  req.on('data', c => b += c);
  req.on('end', () => {
    const q = u.split('?')[1] || '';
    const idm = q.match(/id=eq\.([^&]+)/);
    if (req.method === 'GET') {
      /* 列缺失模拟：select 带 visibility/storage_path 时按 PostgREST 42703 回 400 */
      if (COLS_MISSING && /visibility|storage_path/.test(q)) {
        return J({ code: '42703', message: 'column mount_links.visibility does not exist' }, 400);
      }
      return J(DB.rows);
    }
    if (req.method === 'POST') {
      let r = b ? JSON.parse(b) : null;
      if (COLS_MISSING && r && (r.visibility !== undefined || r.storage_path !== undefined)) {
        return J({ code: 'PGRST204', message: "Column 'visibility' of relation 'mount_links' does not exist" }, 400);
      }
      const arr = Array.isArray(r) ? r : [r];
      const out = arr.map(x => {
        const row = Object.assign({ user_id: 'u1', sort: 0, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), visibility: 'public', storage_path: null }, x, { id: 'ml368-new' + (++rowSeq) + '-0000-4000-8000-00000000000c' });
        DB.rows.push(row); return row;
      });
      posts.push({ body: arr[0] });
      return J(out);
    }
    if (req.method === 'PATCH') {
      const id = idm ? decodeURIComponent(idm[1]) : '';
      const p = b ? JSON.parse(b) : {};
      patches.push({ id: id, body: p });
      const out = [];
      DB.rows.forEach((row, i) => { if (row.id === id) { DB.rows[i] = Object.assign({}, row, p, { updated_at: new Date().toISOString() }); out.push(DB.rows[i]); } });
      return J(out);
    }
    if (req.method === 'DELETE') {
      const id = idm ? decodeURIComponent(idm[1]) : '';
      deletes.push({ id: id });
      DB.rows = DB.rows.filter(r => r.id !== id);
      res.writeHead(204); return res.end();
    }
    J({ error: 'method ' + req.method });
  });
}

/* ---- storage 桩：上传 / 签名 / 删对象，全台账 ---- */
const stUploads = [], stSigns = [], stDels = [];
/* 批377 BUG-306：签名地址 GET 回带 title 的完整 HTML（页面 fetch 取字节 → blob: 渲染后据此断言） */
const SIGNED_HTML = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>B368签名素材页</title></head><body><h1>signed material</h1><p id="zfB368Signed">批377 blob 渲染通道</p></body></html>';
const SIGNED_BYTES = Buffer.byteLength(SIGNED_HTML);
let SIGN_GET_FAIL = false; /* T2e：取件失败兜底模拟（400 not_found） */
function storage(req, res, u) {
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const signM = u.match(/^\/storage\/v1\/object\/sign\/kb-materials\/(.+)$/);
  const objM = u.match(/^\/storage\/v1\/object\/kb-materials\/(.+)$/);
  if (signM && req.method === 'POST') {
    stSigns.push({ path: decodeURIComponent(signM[1]), auth: req.headers['authorization'] || '' });
    return J({ signedURL: '/object/sign/kb-materials/' + signM[1] + '?token=fakesig-368' });
  }
  if (signM && req.method === 'GET') {
    if (SIGN_GET_FAIL) return J({ error: 'not_found', message: 'Object not found' }, 400);
    res.writeHead(200, { 'content-type': 'text/plain', 'x-content-type-options': 'nosniff' }); /* BUG-306：模拟平台改写 text/plain——fetch 取字节不受 content-type 影响 */
    return res.end(SIGNED_HTML);
  }
  if (objM && req.method === 'POST') {
    let n = 0;
    req.on('data', c => n += c.length);
    req.on('end', () => {
      stUploads.push({ path: decodeURIComponent(objM[1]), bytes: n, upsert: req.headers['x-upsert'] || '', auth: req.headers['authorization'] || '' });
      J({ Key: 'kb-materials/' + objM[1] });
    });
    return;
  }
  if (objM && req.method === 'DELETE') {
    let b = ''; req.on('data', c => b += c);
    req.on('end', () => { stDels.push({ path: decodeURIComponent(objM[1]) }); J({}); });
    return;
  }
  J({ error: 'storage no route ' + req.method + ' ' + u }, 400);
}

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const J = (o, code) => { res.writeHead(code || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };
  if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (u === '/app/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('window.ZF_CONFIG = ' + JSON.stringify({ SUPABASE_URL: 'http://localhost:' + PORT, SUPABASE_KEY: 'sb_publishable_test' }) + ';'); }
  if (u.startsWith('/storage/v1/')) return storage(req, res, req.url);
  if (u.startsWith('/rest/v1/rpc/')) {
    const fn = u.split('/rest/v1/rpc/')[1];
    return readBody(b => { const r = RPCS[fn]; J(typeof r === 'function' ? r(b) : (r || { ok: true })); });
  }
  if (u === '/rest/v1/mount_links') return mountLinks(req, res, req.url);
  if (u.startsWith('/rest/v1/')) {
    if (req.method !== 'GET') return J({});
    return J(pick(u.split('/rest/v1/')[1]) || []);
  }
  if (u.startsWith('/auth/v1/user')) return J({ id: 'u1', email: 'a@b.c', user_metadata: {} });
  if (u.startsWith('/auth/v1/token')) return J({ access_token: 'tok', refresh_token: 'r', expires_in: 86400, user: { id: 'u1', email: 'a@b.c' } });
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => e ? (res.writeHead(404).end('nf')) : (res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(d)));
});

const out = [];
const ok = (n, c, d) => { const line = (c ? 'PASS ' : 'FAIL ') + n + (d !== undefined && !c ? ' | ' + String(d).slice(0, 300) : ''); out.push(line); console.log(line); if (!c) fails++; };
let fails = 0;

async function openPanel(p) {
  await p.evaluate(() => { const b = document.querySelector('#zfExtOpenPanel'); if (b) b.click(); });
  await wait(700);
}
async function ready(p) {
  try { await p.waitForFunction(() => window.ZF_MOD && window.ZF_MOD.ready === true, { timeout: 20000 }); } catch (e) { }
  try { await p.waitForFunction(() => window.ZF_B368 && window.ZF_B368.version === 'b368', { timeout: 8000 }); } catch (e) { }
  await wait(1000);
}
function mkErrs(p, errs) {
  p.on('pageerror', e => errs.push('pageerror:' + e.message));
  p.on('console', m2 => { if (m2.type() === 'error' && m2.text().indexOf('Failed to load resource') < 0) errs.push('console:' + m2.text()); });
}
/* 最新弹出的标签页地址（about:blank 等 location 异步改写，轮询至非空） */
async function newestTabUrl(b, known) {
  for (let i = 0; i < 40; i++) {
    const ts = b.targets().filter(t => t.type() === 'page' && known.indexOf(t) < 0);
    for (const t of ts) { const u = t.url(); if (u && u !== 'about:blank') return u; }
    await wait(250);
  }
  return null;
}
/* 批377 BUG-306：等出「blob: 新标签」并回读渲染结果（title/h1），证明真实渲染而非源码展示 */
async function blobTabInfo(b, known) {
  for (let i = 0; i < 60; i++) {
    const ts = b.targets().filter(t => t.type() === 'page' && known.indexOf(t) < 0);
    for (const t of ts) {
      const u = t.url();
      if (u && u.indexOf('blob:') === 0) {
        const pg = await t.page();
        if (pg) {
          let st = null;
          try {
            st = await pg.evaluate(() => ({
              title: document.title,
              h1: (document.querySelector('h1') || {}).textContent || null,
              marker: !!document.querySelector('#zfB368Signed')
            }));
          } catch (e) {}
          if (st && st.title) return { url: u, title: st.title, h1: st.h1, marker: st.marker };
        }
      }
    }
    await wait(250);
  }
  return null;
}
/* 批377 BUG-307：git HEAD 的 index.html 作「冻结基线」参照（相对断言，集成变更后免手工刷基线） */
const REPO_ROOT = path.join(__dirname, '..');
function headIndex() {
  try {
    return require('child_process').execSync('git show HEAD:index.html', { cwd: REPO_ROOT, maxBuffer: 4 * 1024 * 1024 });
  } catch (e) { return null; }
}

(async () => {
  const fx = path.join(os.tmpdir(), 'smoke_b368_page.html');
  fs.writeFileSync(fx, '<!DOCTYPE html><html><head><meta charset="utf-8"><title>b368</title></head><body><h1>批次三六八冒烟素材</h1><p>私有上传冒烟</p></body></html>', 'utf8');
  const fxBig = path.join(os.tmpdir(), 'smoke_b368_big.html');
  fs.writeFileSync(fxBig, 'x'); fs.truncateSync(fxBig, 52428801); /* 稀疏文件，只占元数据 */

  await new Promise(r => srv.listen(PORT, r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], protocolTimeout: 900000 });

  /* ================= T0 源码锚 ================= */
  ok('T0a mod-b368.js 在位含核心锚', !!MB368 && MB368.indexOf('kb-materials') >= 0 && MB368.indexOf('/object/sign/') >= 0 && MB368.indexOf('data-b368-open') >= 0 && MB368.indexOf('ZF_B368') >= 0 && MB368.indexOf('52428800') >= 0);
  ok('T0b app.js 注册 b368', APPJS.indexOf("'b368'") >= 0);
  ok('T0c b262 内置委派 openBuiltin + 私有 meta', MB262.indexOf('ZF_B368.openBuiltin') >= 0 && MB262.indexOf('私有存储 kb-materials/six-sigma-ch1.html') >= 0);
  ok('T0d b359 播种私有载荷 + 回落', MB359.indexOf("visibility: 'private'") >= 0 && MB359.indexOf('PGRST204') >= 0);
  ok('T0e sql/051 在位含版本闸/私有桶/四策略/回填锚', !!SQL51 && SQL51.indexOf("not in ('4.32', '4.33')") >= 0 && SQL51.indexOf("values ('kb-materials', 'kb-materials', false, 52428800)") >= 0 && SQL51.indexOf('kb_materials_read') >= 0 && SQL51.indexOf('kb_materials_delete') >= 0 && SQL51.indexOf("storage_path = 'six-sigma-ch1.html'") >= 0 && SQL51.indexOf("to_jsonb('4.33'::text)") >= 0);
  const crypto2 = require('crypto');
  const head = headIndex();
  /* 批377 BUG-307：相对断言——脚本所在仓库「工作树 index.html 与 git HEAD 逐字节一致」即「本批未动」，
     不再硬编码字节/哈希（红控基线目录属历史态，不参与本断言，不再随集成变更误报） */
  let WT = null; try { WT = fs.readFileSync(path.join(REPO_ROOT, 'index.html')); } catch (e) { }
  const wtSha = WT ? crypto2.createHash('sha256').update(WT).digest('hex').slice(0, 8) : null;
  const headSha = head ? crypto2.createHash('sha256').update(head).digest('hex').slice(0, 8) : null;
  ok('T0f index.html 冻结基线未动（相对断言：工作树与 git HEAD 逐字节一致）',
    !!WT && !!head && WT.length === head.length && wtSha === headSha,
    'wtLen=' + (WT && WT.length) + ' wtSha=' + wtSha + ' headLen=' + (head && head.length) + ' headSha=' + headSha);

  /* ================= profile A（登录态主链路） ================= */
  const pA = await b.newPage(); await pA.setViewport({ width: 1440, height: 900 });
  const errsA = []; mkErrs(pA, errsA);
  await pA.evaluateOnNewDocument(() => {
    localStorage.setItem('zf.session.v1', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 86400000, user: { id: 'u1', email: 'a@b.c' } }));
  });
  await pA.goto('http://localhost:' + PORT + '/index.html', { waitUntil: 'domcontentloaded' });
  await ready(pA);
  await openPanel(pA);

  if (!HAVE) {
    ['T1a', 'T1b', 'T1c', 'T2a', 'T2b', 'T2c', 'T2d', 'T2e', 'T3a', 'T3b', 'T4', 'T5a', 'T5b', 'T5c', 'T6', 'T7a', 'T7b', 'T7c', 'T8a', 'T8b', 'T8c', 'T9a', 'T9b', 'T10', 'T11'].forEach(n => ok(n + '（红控预期）', false, 'mod-b368 缺失/未注册'));
  } else {
    /* ---------- T1 入口与徽标 ---------- */
    await pA.waitForFunction(() => !!document.querySelector('#zfB368Wrap #zfB368File'), { timeout: 10000 }).catch(() => {});
    const t1a = await pA.evaluate(() => {
      const w = document.querySelector('#zfB368Wrap');
      const f = document.querySelector('#zfB368File');
      const btn = document.querySelector('#zfB368Do');
      return { wrap: !!w, file: !!f && f.getAttribute('accept'), btn: !!btn && !btn.disabled, head: w && w.querySelector('.zf-b368-head strong') ? w.querySelector('.zf-b368-head strong').textContent : '' };
    });
    ok('T1a 私有上传子区块注入（file 限 .html/.htm + 上传钮可用）', t1a.wrap && t1a.file === '.html,.htm' && t1a.btn === true && /私有素材上传/.test(t1a.head), JSON.stringify(t1a));
    await pA.waitForFunction((sid, pid) => {
      const rows = Array.from(document.querySelectorAll('#zfExtRows [data-b355="1"]'));
      const pr = rows.find(r => (r.getAttribute('data-id') || '') === sid);
      const pu = rows.find(r => (r.getAttribute('data-id') || '') === pid);
      return pr && pu && pr.querySelector('.zf-b368-badge') && pu.querySelector('.zf-b368-badge');
    }, { timeout: 10000 }, SEED_ID, PUB_ID).catch(() => {});
    const t1b = await pA.evaluate((sid, pid) => {
      const rows = Array.from(document.querySelectorAll('#zfExtRows [data-b355="1"]'));
      const g = id => { const r = rows.find(x => x.getAttribute('data-id') === id); const b = r && r.querySelector('.zf-b368-badge'); return b ? { t: b.textContent, priv: b.classList.contains('zf-b368-priv') } : null; };
      return { seed: g(sid), pub: g(pid) };
    }, SEED_ID, PUB_ID);
    ok('T1b 行徽标：私有种子行「私有」红框、公开行「公开」', !!(t1b.seed && t1b.seed.t === '私有' && t1b.seed.priv === true && t1b.pub && t1b.pub.t === '公开' && t1b.pub.priv === false), JSON.stringify(t1b));
    /* b355 活跃清扫会重建 chip，装饰经 30ms 去抖补回——等装饰完成态再断言 */
    await pA.waitForFunction(() => {
      const chips = Array.from(document.querySelectorAll('#zfExtChips [data-b355="1"], #zfExtShelfList [data-b355="1"]'));
      return chips.some(x => (x.getAttribute('data-b368-open') || '').indexOf('ml368-see0') === 0 && !!x.querySelector('.zf-b368-badge'));
    }, { timeout: 10000 }).catch(() => {});
    const t1c = await pA.evaluate(() => {
      const chips = Array.from(document.querySelectorAll('#zfExtChips [data-b355="1"], #zfExtShelfList [data-b355="1"]'));
      const c = chips.find(x => (x.getAttribute('data-b368-open') || x.getAttribute('data-b355-open') || '').indexOf('ml368-see0') === 0);
      const bd = c && c.querySelector('.zf-b368-badge');
      return { chip: !!c, badge: bd ? bd.textContent : null };
    });
    ok('T1c 总览 chip 同有可见性徽标（私有种子 chip「私有」）', t1c.chip && t1c.badge === '私有', JSON.stringify(t1c));

    /* ---------- T2 私有打开 ---------- */
    const t2a = await pA.evaluate((sid) => {
      const row = Array.from(document.querySelectorAll('#zfExtRows [data-b355="1"]')).find(x => x.getAttribute('data-id') === sid);
      const btn = row && row.querySelector('.zf-ext-open');
      return btn ? { b368: btn.getAttribute('data-b368-open'), b355: btn.getAttribute('data-b355-open') } : null;
    }, SEED_ID);
    ok('T2a 私有行打开控件已分流（data-b368-open 在、data-b355-open 摘除）', !!(t2a && t2a.b368 === SEED_ID && t2a.b355 === null), JSON.stringify(t2a));
    const signBefore = stSigns.length;
    const known0 = b.targets();
    await pA.evaluate((sid) => {
      const row = Array.from(document.querySelectorAll('#zfExtRows [data-b355="1"]')).find(x => x.getAttribute('data-id') === sid);
      const btn = row && row.querySelector('.zf-ext-open');
      if (btn) btn.click();
    }, SEED_ID);
    const tab2 = await blobTabInfo(b, known0); /* 批377 BUG-306：等 blob: 渲染而非签名地址直开 */
    await wait(400);
    const t2b = stSigns.length === signBefore + 1 && stSigns[stSigns.length - 1].path === 'six-sigma-ch1.html' && stSigns[stSigns.length - 1].auth === 'Bearer tok';
    ok('T2b sign 端点被调一次（six-sigma-ch1.html + Bearer tok）', t2b, JSON.stringify(stSigns));
    ok('T2c 新标签以 blob: 同源 URL 渲染真实页面（title=B368签名素材页 + h1/marker 在位）',
      !!tab2 && tab2.url.indexOf('blob:') === 0 && tab2.title === 'B368签名素材页' && tab2.h1 === 'signed material' && tab2.marker === true,
      'tab=' + JSON.stringify(tab2));
    const lastBlob2 = await pA.evaluate(() => (window.ZF_B368 && typeof window.ZF_B368.lastBlob === 'function') ? window.ZF_B368.lastBlob() : null).catch(() => null); /* 红控基线无此探针 → null 记红不中断 */
    ok('T2d 取件字节对账（lastBlob.bytes === 桩体 ' + SIGNED_BYTES + 'B，path=six-sigma-ch1.html）',
      !!lastBlob2 && lastBlob2.path === 'six-sigma-ch1.html' && lastBlob2.bytes === SIGNED_BYTES && typeof lastBlob2.url === 'string' && lastBlob2.url.indexOf('blob:') === 0,
      JSON.stringify(lastBlob2));

    /* ---------- T2e 取件失败兜底（桩 400 not_found → 关窗 + 友好文案，不泄裸状态码 BUG-021） ---------- */
    await pA.evaluate(() => {
      window.__toasts = [];
      const api = window.ZF_MOD && window.ZF_MOD.api;
      if (api && !api.__b368Wrapped) {
        const o = api.toast;
        api.toast = function (m) { window.__toasts.push(String(m)); return o.apply(this, arguments); };
        api.__b368Wrapped = true;
      }
    });
    SIGN_GET_FAIL = true;
    const signBeforeE = stSigns.length;
    const knownE = b.targets();
    await pA.evaluate((sid) => {
      const row = Array.from(document.querySelectorAll('#zfExtRows [data-b355="1"]')).find(x => x.getAttribute('data-id') === sid);
      const btn = row && row.querySelector('.zf-ext-open');
      if (btn) btn.click();
    }, SEED_ID);
    await wait(1500);
    SIGN_GET_FAIL = false;
    const toastE = await pA.evaluate(() => window.__toasts || []);
    const blobE = b.targets().filter(t => t.type() === 'page' && knownE.indexOf(t) < 0 && t.url().indexOf('blob:') === 0);
    const lastToastE = toastE.length ? toastE[toastE.length - 1] : '';
    ok('T2e 取件 400 兜底：sign 已发 + toast 友好文案（含「不存在」，无裸状态码）+ 零 blob 新标签',
      stSigns.length === signBeforeE + 1 && blobE.length === 0 && /不存在/.test(lastToastE) && !/storage|400|status/i.test(lastToastE),
      'toast=' + JSON.stringify(toastE) + ' blobTabs=' + blobE.length);

    /* ---------- T3 公开打开 ---------- */
    const t3a = await pA.evaluate((pid) => {
      const row = Array.from(document.querySelectorAll('#zfExtRows [data-b355="1"]')).find(x => x.getAttribute('data-id') === pid);
      const btn = row && row.querySelector('.zf-ext-open');
      return btn ? { b355: btn.getAttribute('data-b355-open'), b368: btn.getAttribute('data-b368-open') } : null;
    }, PUB_ID);
    ok('T3a 公开行打开控件保持 b355 原生（data-b355-open 在）', !!(t3a && t3a.b355 === PUB_ID && t3a.b368 === null), JSON.stringify(t3a));
    const signBefore3 = stSigns.length;
    const known3 = b.targets();
    await pA.evaluate((pid) => {
      const row = Array.from(document.querySelectorAll('#zfExtRows [data-b355="1"]')).find(x => x.getAttribute('data-id') === pid);
      const btn = row && row.querySelector('.zf-ext-open');
      if (btn) btn.click();
    }, PUB_ID);
    const tab3 = await newestTabUrl(b, known3);
    ok('T3b 公开行直开 URL、sign 零增量', tab3 === 'https://example.com/pub.html' && stSigns.length === signBefore3, 'tab=' + tab3 + ' signs=' + stSigns.length);

    /* ---------- T5 私有上传 ---------- */
    const fi = await pA.$('#zfB368File');
    if (fi) await fi.uploadFile(fx);
    await pA.evaluate(() => { document.querySelector('#zfB368Do').click(); });
    await pA.waitForFunction(() => {
      const m = document.querySelector('#zfB368Msg');
      return m && /已上传并挂载为私有素材/.test(m.textContent || '');
    }, { timeout: 12000 }).catch(() => {});
    ok('T5a storage 上传桩被调（u/ 路径 + x-upsert:true + Bearer）', stUploads.length === 1 && /^u\/\d+-smoke_b368_page\.html$/.test(stUploads[0].path) && stUploads[0].upsert === 'true' && stUploads[0].auth === 'Bearer tok', JSON.stringify(stUploads));
    const upPost = posts.find(p2 => p2.body && p2.body.visibility === 'private');
    ok('T5b 清单 POST 带 visibility:private + storage_path 同路径', !!upPost && upPost.body.storage_path === stUploads[0].path && upPost.body.url === stUploads[0].path, JSON.stringify(posts.map(p2 => p2.body)));
    await pA.waitForFunction(() => {
      return Array.from(document.querySelectorAll('#zfExtRows [data-b355="1"] .zf-b368-badge')).some(x => x.textContent === '私有' && x.closest('[data-b355="1"]').textContent.indexOf('smoke_b368_page') >= 0);
    }, { timeout: 12000 }).catch(() => {});
    const t5c = await pA.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#zfExtRows [data-b355="1"]'));
      const nr = rows.find(r => r.textContent.indexOf('smoke_b368_page') >= 0);
      const bd = nr && nr.querySelector('.zf-b368-badge');
      const btn = nr && nr.querySelector('.zf-ext-open');
      return { row: !!nr, badge: bd ? bd.textContent : null, b368: btn ? btn.getAttribute('data-b368-open') : null };
    });
    ok('T5c 上传后列表重载：新行「私有」徽标 + 打开控件分流', t5c.row && t5c.badge === '私有' && !!t5c.b368, JSON.stringify(t5c));

    /* ---------- T6 50MB 守卫 ---------- */
    const upBefore6 = stUploads.length, postBefore6 = posts.length;
    const fi6 = await pA.$('#zfB368File');
    if (fi6) await fi6.uploadFile(fxBig);
    await pA.evaluate(() => { document.querySelector('#zfB368Do').click(); });
    await wait(600);
    const t6msg = await pA.evaluate(() => { const m = document.querySelector('#zfB368Msg'); return m ? m.textContent : ''; });
    ok('T6 50MB 守卫：零请求 + 提示含「50 MB」', stUploads.length === upBefore6 && posts.length === postBefore6 && /50 MB/.test(t6msg), 'msg=' + t6msg);

    /* ---------- T7 编辑私有行 ---------- */
    await pA.evaluate((sid) => {
      const row = Array.from(document.querySelectorAll('#zfExtRows [data-b355="1"]')).find(x => x.getAttribute('data-id') === sid);
      const btn = row && row.querySelector('[data-b355-edit]');
      if (btn) btn.click();
    }, SEED_ID);
    await pA.waitForFunction(() => !!document.querySelector('#zfB355Edit #zfB368EdSave'), { timeout: 8000 }).catch(() => {});
    const t7a = await pA.evaluate(() => {
      const m = document.querySelector('#zfB355Edit');
      const urlIn = m && m.querySelector('#zfB355EdUrl');
      const s355 = m && m.querySelector('#zfB355EdSave');
      const note = m && m.querySelector('#zfB368EdNote');
      return {
        ro: urlIn ? urlIn.readOnly : null,
        hidden: s355 ? getComputedStyle(s355).display === 'none' : null,
        b368save: !!(m && m.querySelector('#zfB368EdSave')),
        note: note ? note.textContent : ''
      };
    });
    ok('T7a 私有编辑弹窗：URL 只读 + b355 保存隐藏 + b368 保存在位 + 说明含 kb-materials/', t7a.ro === true && t7a.hidden === true && t7a.b368save === true && /kb-materials\/six-sigma-ch1\.html/.test(t7a.note), JSON.stringify(t7a));
    await pA.evaluate(() => { document.querySelector('#zfB355EdName').value = '六西格玛 · 第一章（改）'; });
    await pA.evaluate(() => { const b = document.querySelector('#zfB368EdSave'); if (b) b.click(); });
    await wait(900);
    const lastPatch = patches[patches.length - 1];
    const t7b = lastPatch && lastPatch.id === SEED_ID && lastPatch.body.name === '六西格玛 · 第一章（改）'
      && !('url' in lastPatch.body) && !('visibility' in lastPatch.body) && !('storage_path' in lastPatch.body);
    ok('T7b 私有保存 PATCH 仅三字段（无 url/visibility/storage_path）', !!t7b, JSON.stringify(lastPatch));
    /* T7c 公开行编辑弹窗不受装饰（b355 保存原样可见、URL 可改） */
    await pA.evaluate((pid) => {
      const row = Array.from(document.querySelectorAll('#zfExtRows [data-b355="1"]')).find(x => x.getAttribute('data-id') === pid);
      const btn = row && row.querySelector('[data-b355-edit]');
      if (btn) btn.click();
    }, PUB_ID);
    await wait(600);
    const t7c = await pA.evaluate(() => {
      const m = document.querySelector('#zfB355Edit');
      const urlIn = m && m.querySelector('#zfB355EdUrl');
      const s355 = m && m.querySelector('#zfB355EdSave');
      return {
        ro: urlIn ? urlIn.readOnly : null,
        shown: s355 ? getComputedStyle(s355).display !== 'none' : null,
        note: !!(m && m.querySelector('#zfB368EdNote')),
        b368save: !!(m && m.querySelector('#zfB368EdSave'))
      };
    });
    ok('T7c 公开行编辑弹窗原生不装饰（URL 可改、b355 保存可见、无 b368 痕迹）', t7c.ro === false && t7c.shown === true && t7c.note === false && t7c.b368save === false, JSON.stringify(t7c));
    await pA.evaluate(() => { const c = document.querySelector('#zfB355EdCancel'); if (c) c.click(); });
    await wait(400);

    /* ---------- T8 降级与恢复（SQL #51 未执行窗口期模拟） ---------- */
    COLS_MISSING = true;
    await pA.evaluate(() => window.ZF_B368.reloadMap());
    await wait(800);
    const t8a = await pA.evaluate((sid) => {
      const row = Array.from(document.querySelectorAll('#zfExtRows [data-b355="1"]')).find(x => x.getAttribute('data-id') === sid);
      const btn = row && row.querySelector('.zf-ext-open');
      const bd = row && row.querySelector('.zf-b368-badge');
      const up = document.querySelector('#zfB368Do');
      return {
        degraded: window.ZF_B368.degraded(),
        b355: btn ? btn.getAttribute('data-b355-open') : null,
        b368: btn ? btn.getAttribute('data-b368-open') : null,
        badge: bd ? bd.textContent : null,
        upDisabled: up ? up.disabled : null
      };
    }, SEED_ID);
    ok('T8a 列缺失降级：degraded=true、上传钮置灰、种子行回 data-b355-open、徽标「公开」', t8a.degraded === true && t8a.upDisabled === true && t8a.b355 === SEED_ID && t8a.b368 === null && t8a.badge === '公开', JSON.stringify(t8a));
    COLS_MISSING = false;
    await pA.evaluate(() => window.ZF_B368.reloadMap());
    await wait(800);
    const t8b = await pA.evaluate((sid) => {
      const row = Array.from(document.querySelectorAll('#zfExtRows [data-b355="1"]')).find(x => x.getAttribute('data-id') === sid);
      const btn = row && row.querySelector('.zf-ext-open');
      const bd = row && row.querySelector('.zf-b368-badge');
      return {
        degraded: window.ZF_B368.degraded(),
        b368: btn ? btn.getAttribute('data-b368-open') : null,
        badge: bd ? bd.textContent : null
      };
    }, SEED_ID);
    ok('T8b 恢复后双向还原：degraded=false、控件回 data-b368-open、徽标「私有」', t8b.degraded === false && t8b.b368 === SEED_ID && t8b.badge === '私有', JSON.stringify(t8b));

    /* ---------- T9 私有删除（行 + 存储对象） ---------- */
    const delBefore9 = deletes.length, stDelBefore9 = stDels.length;
    await pA.evaluate((sid) => {
      const row = Array.from(document.querySelectorAll('#zfExtRows [data-b355="1"]')).find(x => x.getAttribute('data-id') === sid);
      const btn = row && row.querySelector('[data-b368-del]');
      if (btn) btn.click();
    }, SEED_ID);
    await wait(400);
    await pA.evaluate((sid) => {
      const row = Array.from(document.querySelectorAll('#zfExtRows [data-b355="1"]')).find(x => x.getAttribute('data-id') === sid);
      const btn = row && row.querySelector('[data-b368-del]');
      if (btn) btn.click();
    }, SEED_ID);
    await wait(900);
    ok('T9a 两次点击 armed 确认 → 清单 DELETE 收到种子 id', deletes.length === delBefore9 + 1 && deletes[deletes.length - 1].id === SEED_ID, JSON.stringify(deletes));
    ok('T9b 存储对象 DELETE 同路径（six-sigma-ch1.html）', stDels.length === stDelBefore9 + 1 && stDels[stDels.length - 1].path === 'six-sigma-ch1.html', JSON.stringify(stDels));

    /* ---------- T10 内置委派（登录态 openBuiltin → 签名链路 + blob 渲染） ---------- */
    const signBefore10 = stSigns.length;
    const known10 = b.targets();
    await pA.evaluate(() => window.ZF_B368.openBuiltin());
    const tab10 = await blobTabInfo(b, known10); /* 批377 BUG-306：blob: 渲染 */
    ok('T10 openBuiltin 走签名链路（sign six-sigma-ch1.html + 新标签 blob: 渲染真实页面）',
      stSigns.length === signBefore10 + 1 && stSigns[stSigns.length - 1].path === 'six-sigma-ch1.html'
      && !!tab10 && tab10.url.indexOf('blob:') === 0 && tab10.title === 'B368签名素材页' && tab10.marker === true,
      'tab=' + JSON.stringify(tab10));

    /* ---------- T11 主链零 JS 异常 ---------- */
    ok('T11 主链全程零 JS 异常', errsA.length === 0, errsA.join(' | ').slice(0, 300));
  }

  /* ================= T4 未登录（独立 profile，无会话） ================= */
  /* 独立浏览器上下文（隔离 localStorage）——同 browser 同 origin 会共享 pA 种下的会话 */
  const ctxB = await (b.createBrowserContext ? b.createBrowserContext() : b.createIncognitoBrowserContext());
  const pB = await ctxB.newPage(); await pB.setViewport({ width: 1440, height: 900 });
  const errsB = []; mkErrs(pB, errsB);
  await pB.goto('http://localhost:' + PORT + '/index.html', { waitUntil: 'domcontentloaded' });
  await ready(pB);
  if (HAVE) {
    const signBefore4 = stSigns.length;
    const known4 = b.targets();
    const t4ret = await pB.evaluate(() => window.ZF_B368.openBuiltin());
    await wait(800);
    const newTabs4 = b.targets().filter(t => t.type() === 'page' && known4.indexOf(t) < 0 && t.url() && t.url() !== 'about:blank');
    ok('T4 未登录 openBuiltin：返回 false、sign 零调用、零新标签', t4ret === false && stSigns.length === signBefore4 && newTabs4.length === 0, 'ret=' + t4ret + ' signs=' + stSigns.length);
    ok('T4b 未登录侧零 JS 异常', errsB.length === 0, errsB.join(' | ').slice(0, 300));
  } else {
    ok('T4（红控预期）', false, 'mod-b368 缺失/未注册');
    ok('T4b（红控预期）', false, 'mod-b368 缺失/未注册');
  }

  await b.close();
  srv.close();
  console.log(fails === 0 ? 'ALL PASS' : 'FAILS=' + fails);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
