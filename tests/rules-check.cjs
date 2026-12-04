/**
 * 硬约束自检：把 docs/COLLABORATION.md 里可机检的条款变成断言。
 * 运行：node tests/rules-check.cjs
 */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const git = (cmd) => execSync('git ' + cmd, { cwd: ROOT, encoding: 'utf8' }).trim();

const checks = [];
const check = (name, fn) => checks.push({ name, fn });

/* --- 一、单一真相源：文档必须在位且能被接手 --- */
check('5 份约定文档齐全', () => {
  const need = ['REQUIREMENTS.md', 'ARCHITECTURE.md', 'TODO.md', 'PROGRESS.md', 'DECISIONS.md', 'COLLABORATION.md'];
  const missing = need.filter((f) => !fs.existsSync(path.join(ROOT, 'docs', f)));
  assert.strictEqual(missing.length, 0, '缺文件：' + missing.join(', '));
});

check('PROGRESS.md 有更新时间与下一步', () => {
  const md = fs.readFileSync(path.join(ROOT, 'docs', 'PROGRESS.md'), 'utf8');
  assert.ok(/更新时间/.test(md), '缺「更新时间」');
  assert.ok(/## 未完成|下一步/.test(md), '缺「下一步」');
});

check('协作公约写明即刻生效、不设确认', () => {
  const md = fs.readFileSync(path.join(ROOT, 'docs', 'COLLABORATION.md'), 'utf8');
  assert.ok(/即刻生效/.test(md), '未写明即刻生效');
});

/* --- 二、技术红线 --- */
check('零依赖：package.json 无 dependencies', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.strictEqual(Object.keys(pkg.dependencies || {}).length, 0, '出现运行时依赖');
  assert.strictEqual(Object.keys(pkg.devDependencies || {}).length, 0, '出现开发依赖');
});

check('无构建链、无 node_modules', () => {
  const buildFiles = ['vite.config.js', 'vite.config.ts', 'webpack.config.js', 'rollup.config.js', 'tsconfig.json'];
  const found = buildFiles.filter((f) => fs.existsSync(path.join(ROOT, f)));
  assert.strictEqual(found.length, 0, '出现构建配置：' + found.join(', '));
  assert.ok(!fs.existsSync(path.join(ROOT, 'node_modules')), '出现 node_modules');
});

check('代码里没有硬编码密钥', () => {
  // git ls-files 会列出"已跟踪但已在工作区删除"的文件，读之前先确认还在磁盘上
  // assets/vendor 是原样引入的第三方产物，不按自研代码审查（其内部变量名会误报）
  const files = git('ls-files').split('\n')
    .filter((f) => /\.(js|cjs|html|json|md)$/.test(f))
    .filter((f) => !/^assets\/vendor\//.test(f))
    .filter((f) => fs.existsSync(path.join(ROOT, f)));
  // publishableKey 是公开可嵌入前端的可发布密钥，不属于机密，故不列入
  const patterns = [/AKID[0-9A-Za-z]{10,}/, /sk-[A-Za-z0-9]{20,}/, /BEGIN (RSA )?PRIVATE KEY/, /password\s*[:=]\s*['"][^'"]+['"]/i];
  const hits = [];
  files.forEach((f) => {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    patterns.forEach((p) => {
      if (p.test(text)) hits.push(f + ' → ' + p);
    });
  });
  assert.strictEqual(hits.length, 0, '疑似密钥：' + hits.join(' | '));
});

check('数据层不碰 DOM（分层约束）', () => {
  const files = ['logic.js', 'repo.js', 'q-cloud.js', 'q-mem.js'];
  const bad = [];
  files.forEach((f) => {
    const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', f), 'utf8');
    if (/document\.|window\.localStorage|sessionStorage/.test(src)) bad.push(f);
  });
  assert.strictEqual(bad.length, 0, '这些文件里出现了 DOM/浏览器存储：' + bad.join(', '));
});

check('界面层不直接拼 SQL / 不内联 owner_id', () => {
  const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');
  assert.ok(!/owner_id/.test(src), 'app.js 里出现 owner_id：归属必须由数据库 DEFAULT auth.uid() 决定');
});

/* --- 三、提交纪律 --- */
check('工作区干净（无未提交改动）', () => {
  const status = git('status --porcelain');
  assert.strictEqual(status, '', '存在未提交文件：\n' + status);
});

check('最近提交信息符合 type(scope): 说明', () => {
  const log = git('log -5 --pretty=%s').split('\n').filter(Boolean);
  const re = /^(feat|fix|docs|style|chore|refactor|test|perf|build|ci)(\([a-z0-9-]+\))?: .{4,}/;
  const bad = log.filter((m) => !re.test(m));
  assert.strictEqual(bad.length, 0, '不合规提交：' + bad.join(' | '));
});

check('远程配置符合 D-009（只有 origin，指向 personal-kb）', () => {
  const remotes = git('remote').split('\n').filter(Boolean);
  assert.deepStrictEqual(remotes, ['origin'], '出现了非预期远程：' + remotes.join(', '));
  const url = git('remote get-url origin');
  assert.ok(/github\.com[/:]mumu-work\/personal-kb(\.git)?$/.test(url), 'origin 指向了别的仓库：' + url);
});

/* --- 四、执行侧记忆载体 --- */
check('执行侧硬约束文件存在且含禁止项', () => {
  const p = path.join(ROOT, '.workbuddy', 'memory', 'MEMORY.md');
  assert.ok(fs.existsSync(p), '缺 .workbuddy/memory/MEMORY.md');
  const md = fs.readFileSync(p, 'utf8');
  ['单一真相源', '绝对禁止', '完成的定义'].forEach((k) => assert.ok(md.includes(k), '缺小节：' + k));
});

(async () => {
  let failed = 0;
  for (const c of checks) {
    try {
      await c.fn();
      console.log('  PASS  ' + c.name);
    } catch (err) {
      failed++;
      console.log('  FAIL  ' + c.name);
      console.log('        ' + (err && err.message ? err.message.split('\n')[0] : err));
    }
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' 通过');
  process.exitCode = failed ? 1 : 0;
})();
