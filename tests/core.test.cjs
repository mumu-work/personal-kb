/**
 * 数据层 v2 测试：node tests/core.test.cjs
 */
const assert = require('node:assert');
const path = require('node:path');
const { createCore, extractCode, stripCode, STATUS, MASTERY, LINK_TYPES } = require(path.join(__dirname, '..', 'assets', 'js', 'core.js'));

function mem() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}

const cases = [];
const test = (name, fn) => cases.push({ name, fn });

function seed() {
  const s = createCore(mem());
  const m = s.createModule({ name: '产品知识' });
  return { s, m };
}

test('枚举与需求文档一致', () => {
  assert.deepStrictEqual(STATUS.map((x) => x.label), ['未整理', '整理中', '已整理', '待补充', '待确认']);
  assert.deepStrictEqual(MASTERY.map((x) => x.label), ['未学', '在学', '能讲清']);
  assert.strictEqual(LINK_TYPES.length, 7);
});

test('空库不算有数据', () => {
  assert.strictEqual(createCore(mem()).isEmpty(), true);
});

test('新建模块：重名报错，正常落库', () => {
  const { s } = seed();
  assert.throws(() => s.createModule({ name: '产品知识' }), /重复/);
  const m2 = s.createModule({ name: '技术知识', intro: 'x' });
  assert.ok(m2.id.startsWith('m_'));
  assert.strictEqual(s.listModules().length, 2);
});

test('节点：编号自动提取并从标题剥离', () => {
  const { s, m } = seed();
  const n = s.createNode({ moduleId: m.id, title: '2.1.5 需求优先级' });
  assert.strictEqual(n.code, '2.1.5');
  assert.strictEqual(n.title, '需求优先级');
  assert.strictEqual(extractCode('3.2 标题'), '3.2');
  assert.strictEqual(stripCode('3.2 标题'), '标题');
});

test('节点：编号重复只标记冲突，不阻断创建', () => {
  const { s, m } = seed();
  s.createNode({ moduleId: m.id, title: '1.1 甲' });
  s.createNode({ moduleId: m.id, title: '1.1 乙' });
  const conflicts = s.codeConflicts(m.id);
  assert.strictEqual(conflicts.length, 1);
  assert.strictEqual(conflicts[0].code, '1.1');
  assert.strictEqual(s.listNodes(m.id).length, 2);
});

test('目录树支持多层嵌套', () => {
  const { s, m } = seed();
  const a = s.createNode({ moduleId: m.id, title: '第一章' });
  const b = s.createNode({ moduleId: m.id, title: '第一节', parentId: a.id });
  const c = s.createNode({ moduleId: m.id, title: '知识点', parentId: b.id });
  const t = s.tree(m.id);
  assert.strictEqual(t.length, 1);
  assert.strictEqual(t[0].children[0].children[0].node.id, c.id);
  assert.strictEqual(t[0].children[0].children[0].depth, 2);
});

test('拖拽换父：不能挂到自己的子孙下', () => {
  const { s, m } = seed();
  const a = s.createNode({ moduleId: m.id, title: 'A' });
  const b = s.createNode({ moduleId: m.id, title: 'B', parentId: a.id });
  assert.throws(() => s.moveNode(a.id, b.id), /子孙/);
  assert.throws(() => s.moveNode(a.id, a.id), /自己/);
  const c = s.createNode({ moduleId: m.id, title: 'C' });
  assert.strictEqual(s.moveNode(b.id, c.id), true);
  assert.strictEqual(s.getNode(b.id).parentId, c.id);
  assert.strictEqual(s.getNode(b.id).id, b.id, '内部 ID 必须不变〔A1〕');
});

test('删除节点：整棵子树进回收站并可恢复〔A4〕', () => {
  const { s, m } = seed();
  const a = s.createNode({ moduleId: m.id, title: 'A' });
  const b = s.createNode({ moduleId: m.id, title: 'B', parentId: a.id });
  const r = s.removeNode(a.id);
  assert.strictEqual(r.removed, 2);
  assert.strictEqual(s.listNodes(m.id).length, 0);
  const trash = s.listTrash();
  assert.strictEqual(trash.length, 1);
  assert.strictEqual(s.restoreTrash(trash[0].id), true);
  assert.strictEqual(s.listNodes(m.id).length, 2);
  assert.ok(s.getNode(b.id));
});

test('整理状态与掌握状态互不联动〔A8〕', () => {
  const { s, m } = seed();
  const n = s.createNode({ moduleId: m.id, title: '节点' });
  s.setStatus(n.id, 'done');
  assert.strictEqual(s.getNode(n.id).mastery, 'none');
  s.setMastery(n.id, 'canTeach');
  assert.strictEqual(s.getNode(n.id).status, 'done');
  assert.throws(() => s.setStatus(n.id, '乱写'), /非法状态/);
});

test('书签：同模块只保留一个', () => {
  const { s, m } = seed();
  const a = s.createNode({ moduleId: m.id, title: 'A' });
  const b = s.createNode({ moduleId: m.id, title: 'B' });
  s.setBookmark(m.id, a.id, '先整这里');
  s.setBookmark(m.id, b.id, '改成这里');
  const bm = s.getBookmark(m.id);
  assert.strictEqual(bm.nodeId, b.id);
  assert.strictEqual(bm.memo, '改成这里');
  assert.strictEqual(s.listNodes(m.id).filter((n) => n.bookmark).length, 1);
});

test('关联：说明必填、同类去重', () => {
  const { s, m } = seed();
  const a = s.createNode({ moduleId: m.id, title: 'A' });
  const b = s.createNode({ moduleId: m.id, title: 'B' });
  assert.throws(() => s.createLink({ from: a.id, to: b.id, type: 'compare', note: '  ' }), /说明必填/);
  s.createLink({ from: a.id, to: b.id, type: 'compare', note: '容易混' });
  assert.throws(() => s.createLink({ from: a.id, to: b.id, type: 'compare', note: 'x' }), /已存在/);
});

test('关联：上游/下游自动镜像〔A5〕', () => {
  const { s, m } = seed();
  const a = s.createNode({ moduleId: m.id, title: 'A' });
  const b = s.createNode({ moduleId: m.id, title: 'B' });
  s.createLink({ from: b.id, to: a.id, type: 'down', note: 'B 延伸到 A' });
  const onA = s.linksOf(a.id);
  assert.strictEqual(onA.up.length, 1, 'A 侧应显示为上游');
  assert.strictEqual(onA.up[0].targetId, b.id);
  assert.strictEqual(onA.up[0].note, 'B 延伸到 A', '说明单一存储、两端同文案');
  const onB = s.linksOf(b.id);
  assert.strictEqual(onB.down.length, 1);
  assert.strictEqual(onB.cited.length, 0);
});

test('被引用清单与六组视图〔M4-F13〕', () => {
  const { s, m } = seed();
  const a = s.createNode({ moduleId: m.id, title: 'A' });
  const b = s.createNode({ moduleId: m.id, title: 'B' });
  s.createLink({ from: b.id, to: a.id, type: 'compare', note: '对比' });
  const onA = s.linksOf(a.id);
  assert.strictEqual(onA.compare.length, 1);
  assert.strictEqual(onA.cited.length, 1);
  assert.strictEqual(onA.cited[0].targetId, b.id);
});

test('上游成环可检出，但不阻止保存〔M4-F12〕', () => {
  const { s, m } = seed();
  const a = s.createNode({ moduleId: m.id, title: 'A' });
  const b = s.createNode({ moduleId: m.id, title: 'B' });
  const c = s.createNode({ moduleId: m.id, title: 'C' });
  s.createLink({ from: b.id, to: a.id, type: 'up', note: 'b 上游 a' });
  s.createLink({ from: c.id, to: b.id, type: 'up', note: 'c 上游 b' });
  const cycle = s.findUpstreamCycle(a.id, c.id);
  assert.ok(Array.isArray(cycle) && cycle.length >= 3, '应检出环路径');
  assert.ok(s.createLink({ from: a.id, to: c.id, type: 'up', note: 'a 上游 c' }), '提示后仍应保存成功');
});

test('事件流水：记录四种动作，状态变更存旧值新值', () => {
  const { s, m } = seed();
  const n = s.createNode({ moduleId: m.id, title: 'A' });
  s.logOpen(n.id, 'node');
  s.updateNode(n.id, { title: 'A2' });
  s.setStatus(n.id, 'doing');
  const h = s.statusHistory(n.id);
  assert.strictEqual(h.length, 1);
  assert.strictEqual(h[0].from, 'raw');
  assert.strictEqual(h[0].to, 'doing');
  assert.ok(s.listEvents({ action: 'node.open' }).length >= 1);
});

test('事件流水：节点打开事件按每对象 200 条滚动淘汰', () => {
  const { s, m } = seed();
  const n = s.createNode({ moduleId: m.id, title: 'A' });
  for (let i = 0; i < 205; i++) s.logOpen(n.id, 'node');
  assert.strictEqual(s.listEvents({ action: 'node.open', objectId: n.id }).length, 200);
});

test('快照：五状态分布 + 静态标题副本〔M5-F06/F09〕', () => {
  const { s, m } = seed();
  const a = s.createNode({ moduleId: m.id, title: 'A' });
  s.createNode({ moduleId: m.id, title: 'B' });
  s.setStatus(a.id, 'done');
  const snap = s.createSnapshot(m.id, 'manual');
  assert.strictEqual(snap.total, 2);
  assert.strictEqual(snap.distribution.done, 1);
  assert.strictEqual(snap.items[0].title, 'A');
  assert.strictEqual(snap.memo, '不含正文');
  s.removeNode(a.id);
  assert.strictEqual(s.listSnapshots(m.id)[0].items[0].title, 'A', '节点删了快照仍显示当时标题');
});

test('模块删除：自动存快照并统计受影响节点数〔M1-F07〕', () => {
  const { s, m } = seed();
  s.createNode({ moduleId: m.id, title: 'A' });
  s.createNode({ moduleId: m.id, title: 'B' });
  const r = s.removeModule(m.id);
  assert.strictEqual(r.affectedNodes, 2);
  assert.strictEqual(s.listModules().length, 0);
  assert.strictEqual(s.listSnapshots(m.id).length, 1);
});

test('卡片统计：无数据时返回 0 而不是空白〔M1-F01〕', () => {
  const { s, m } = seed();
  const st = s.moduleStats(m.id);
  assert.strictEqual(st.total, 0);
  assert.strictEqual(st.organized, 0);
  assert.strictEqual(st.bookmark, '');
});

test('待确认汇总只收 confirm 状态', () => {
  const { s, m } = seed();
  const a = s.createNode({ moduleId: m.id, title: 'A' });
  s.createNode({ moduleId: m.id, title: 'B' });
  s.setStatus(a.id, 'confirm', '口径待定');
  const list = s.pendingList();
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].note, '口径待定');
});

test('旧版笔记可迁移且不丢内容', () => {
  const mem1 = mem();
  mem1.setItem('kb.data.v1', JSON.stringify({ version: 1, notes: [{ id: 'n1', title: '旧笔记', content: '正文', type: 'work', tags: ['a'], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }] }));
  const s = createCore(mem1);
  const r = s.migrateFromV1();
  assert.strictEqual(r.migrated, 1);
  const mod = s.listModules()[0];
  assert.strictEqual(mod.name, '默认模块');
  const node = s.listNodes(mod.id)[0];
  assert.strictEqual(node.title, '旧笔记');
  assert.strictEqual(node.zones.notes, '正文');
});

test('导出再导入不丢结构', () => {
  const { s, m } = seed();
  s.createNode({ moduleId: m.id, title: 'A' });
  const dump = s.exportJSON();
  const s2 = createCore(mem());
  const r = s2.importJSON(dump);
  assert.strictEqual(r.modules, 1);
  assert.strictEqual(r.nodes, 1);
});

(async () => {
  let failed = 0;
  for (const c of cases) {
    try {
      await c.fn();
      console.log('  PASS  ' + c.name);
    } catch (err) {
      failed++;
      console.log('  FAIL  ' + c.name);
      console.log('        ' + (err && err.message ? err.message.split('\n')[0] : err));
    }
  }
  console.log('\n' + (cases.length - failed) + '/' + cases.length + ' 通过');
  process.exitCode = failed ? 1 : 0;
})();
