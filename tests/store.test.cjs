/**
 * 数据层测试：零依赖，直接 `node tests/store.test.cjs`
 */
const assert = require('node:assert');
const path = require('node:path');
const { createStore, TYPES } = require(path.join(__dirname, '..', 'assets', 'js', 'store.js'));

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    _dump: () => map
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const cases = [];
const test = (name, fn) => cases.push({ name, fn });

test('空库返回空列表与零计数', () => {
  const s = createStore(memoryStorage());
  assert.deepStrictEqual(s.listNotes(), []);
  const c = s.counts();
  assert.strictEqual(c.total, 0);
  assert.strictEqual(c.byType.work, 0);
});

test('新建条目字段完整且能读回', () => {
  const s = createStore(memoryStorage());
  const n = s.createNote({ title: '需求评审复盘', content: '正文', type: 'work', tags: '需求, 评审' });
  assert.ok(n.id.startsWith('n_'));
  assert.strictEqual(n.title, '需求评审复盘');
  assert.deepStrictEqual(n.tags, ['需求', '评审']);
  assert.strictEqual(n.type, 'work');
  assert.ok(n.createdAt && n.updatedAt);
  assert.strictEqual(s.getNote(n.id).title, '需求评审复盘');
});

test('标题为空时回落为「未命名条目」', () => {
  const s = createStore(memoryStorage());
  const n = s.createNote({ title: '   ', content: '只有正文' });
  assert.strictEqual(n.title, '未命名条目');
});

test('非法类型回落为 work，标签去重去空', () => {
  const s = createStore(memoryStorage());
  const n = s.createNote({ title: 'x', type: 'wtf', tags: 'a, a，b、  ' });
  assert.strictEqual(n.type, 'work');
  assert.deepStrictEqual(n.tags, ['a', 'b']);
});

test('更新条目刷新 updatedAt 并置顶', async () => {
  const s = createStore(memoryStorage());
  const a = s.createNote({ title: 'A' });
  await sleep(5);
  s.createNote({ title: 'B' });
  await sleep(5);
  const updated = s.updateNote(a.id, { title: 'A2' });
  assert.strictEqual(updated.title, 'A2');
  assert.ok(updated.updatedAt > a.updatedAt);
  assert.strictEqual(s.listNotes()[0].id, a.id);
});

test('更新不传的字段保持不变', async () => {
  const s = createStore(memoryStorage());
  const n = s.createNote({ title: '保留标题', content: '原文', tags: ['t1'] });
  s.updateNote(n.id, { content: '新正文' });
  const after = s.getNote(n.id);
  assert.strictEqual(after.title, '保留标题');
  assert.deepStrictEqual(after.tags, ['t1']);
  assert.strictEqual(after.content, '新正文');
});

test('删除条目返回布尔值', () => {
  const s = createStore(memoryStorage());
  const n = s.createNote({ title: '待删' });
  assert.strictEqual(s.deleteNote(n.id), true);
  assert.strictEqual(s.deleteNote(n.id), false);
  assert.strictEqual(s.listNotes().length, 0);
});

test('按类型筛选 + 关键词组合过滤', () => {
  const s = createStore(memoryStorage());
  s.createNote({ title: '面试复盘 一面', type: 'interview', tags: ['字节'] });
  s.createNote({ title: '工作周报', type: 'work', tags: ['周报'] });
  s.createNote({ title: '学习 TCP', type: 'study', content: '三次握手' });

  assert.strictEqual(s.listNotes({ type: 'interview' }).length, 1);
  assert.strictEqual(s.listNotes({ type: 'work' }).length, 1);
  assert.strictEqual(s.listNotes({ query: '复盘' }).length, 1);
  assert.strictEqual(s.listNotes({ query: '握手' }).length, 1);
  assert.strictEqual(s.listNotes({ query: '字节' }).length, 1);
  assert.strictEqual(s.listNotes({ type: 'work', query: '复盘' }).length, 0);
  assert.strictEqual(s.listNotes({ type: 'all' }).length, 3);
});

test('搜索不区分大小写', () => {
  const s = createStore(memoryStorage());
  s.createNote({ title: 'Redis 缓存穿透' });
  assert.strictEqual(s.listNotes({ query: 'redis' }).length, 1);
  assert.strictEqual(s.listNotes({ query: 'REDIS' }).length, 1);
});

test('导入按 id 合并，保留较新版本', () => {
  const s = createStore(memoryStorage());
  const local = s.createNote({ title: '本地旧版' });
  const payload = {
    version: 1,
    notes: [
      { id: local.id, title: '导入新版', createdAt: local.createdAt, updatedAt: '2099-01-01T00:00:00.000Z' },
      { id: 'n_ext1', title: '外部条目', updatedAt: '2020-01-01T00:00:00.000Z' }
    ]
  };
  const r = s.importData(JSON.stringify(payload));
  assert.deepStrictEqual({ added: r.added, updated: r.updated, skipped: r.skipped }, { added: 1, updated: 1, skipped: 0 });
  assert.strictEqual(s.getNote(local.id).title, '导入新版');
  assert.strictEqual(s.listNotes().length, 2);
});

test('导入旧版本不覆盖本地较新内容', () => {
  const s = createStore(memoryStorage());
  const local = s.createNote({ title: '本地新版' });
  const r = s.importData({ notes: [{ id: local.id, title: '过期版本', updatedAt: '2000-01-01T00:00:00.000Z' }] });
  assert.strictEqual(r.skipped, 1);
  assert.strictEqual(s.getNote(local.id).title, '本地新版');
});

test('非法 JSON 抛错且不清空本地数据', () => {
  const s = createStore(memoryStorage());
  s.createNote({ title: '别丢' });
  assert.throws(() => s.importData('{ 坏文件'), /合法的 JSON/);
  assert.throws(() => s.importData({ foo: 1 }), /notes 数组/);
  assert.strictEqual(s.listNotes().length, 1);
});

test('导出结构包含 version 与 notes', () => {
  const s = createStore(memoryStorage());
  s.createNote({ title: '导出一条' });
  const obj = JSON.parse(s.exportData());
  assert.strictEqual(obj.version, 1);
  assert.ok(obj.exportedAt);
  assert.strictEqual(obj.notes.length, 1);
});

test('存储被污染时不崩溃', () => {
  const bad = memoryStorage();
  bad.setItem('kb.data.v1', 'not-json');
  const s = createStore(bad);
  assert.deepStrictEqual(s.listNotes(), []);
});

test('类型枚举固定四类', () => {
  assert.deepStrictEqual(TYPES.map((t) => t.id), ['work', 'study', 'interview', 'growth']);
});

(async () => {
  let failed = 0;
  for (const c of cases) {
    try {
      await c.fn();
      console.log('  PASS  ' + c.name);
    } catch (err) {
      failed++;
      console.error('  FAIL  ' + c.name);
      console.error('        ' + (err && err.message ? err.message : err));
    }
  }
  console.log('\n' + (cases.length - failed) + '/' + cases.length + ' 通过');
  process.exitCode = failed ? 1 : 0;
})();
