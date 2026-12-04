// 解析器单测：node --test tests/  （零依赖）
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const P = require(path.join(__dirname, '..', 'js', 'parser.js'));

const SAMPLE = `# 实测验证模块X
## 章节甲
### 2.1 节点甲一
[原大纲] 丙型探针 ALPHA7731 描述
[我的理解] BRAVO8842 这是我自己写的理解
[关联] 上游依赖 ｜ 2.2 节点甲二 ｜ CHARLIE9953 说明里含竖线也不该被切｜第二段
[来源] 文档 ｜ 测试来源文档D ｜ 2026-12-03 ｜ 中
[口径备注] DELTA1163 自定义字段
[待确认] ECHO4471 这条口径待裁决
### 2.2 节点甲二
[要点] FOXTROT5582 第二节点正文
`;

test('自写模板：模块/节点/区块/关联全部来自输入', () => {
  const r = P.parseTemplate(SAMPLE);
  assert.equal(r.modules.length, 1);
  assert.equal(r.modules[0].name, '实测验证模块X');
  assert.equal(r.nodes.length, 3, '章(level2) + 两个节点(level3) 都是树节点');
  const chapter = r.nodes.find(n => n.title === '章节甲');
  const n1 = r.nodes.find(n => n.number === '2.1');
  const n2 = r.nodes.find(n => n.number === '2.2');
  assert.equal(n1.title, '节点甲一');
  assert.equal(n1.parentTmp, chapter.tmp, '2.1 挂在章节甲下');
  assert.equal(n2.parentTmp, chapter.tmp, '2.2 与 2.1 同级，同挂章节甲下');

  const b = n1.blocks;
  assert.ok(b.some(x => x.type === '我的理解' && x.content.includes('BRAVO8842')));
  assert.ok(b.some(x => x.type === '原大纲'));
  assert.ok(b.some(x => x.type === '自定义' && x.title === '口径备注' && x.content.includes('DELTA1163')));
  assert.ok(b.some(x => x.type === '待确认'));
  assert.ok(b.some(x => x.title === '来源' && x.content.includes('测试来源文档D')));

  assert.equal(n1.status, '待确认', '有待确认块则节点状态为待确认');

  assert.equal(r.relations.length, 1);
  const rel = r.relations[0];
  assert.equal(rel.type, '上游依赖');
  assert.equal(rel.toText, '2.2 节点甲二');
  assert.ok(rel.note.includes('CHARLIE9953') && rel.note.includes('第二段'), '全角竖线在说明中不被误切');
});

test('同一内容指纹稳定，改一字则变', () => {
  const a = P.parseTemplate(SAMPLE);
  const b = P.parseTemplate(SAMPLE);
  const n1a = a.nodes.find(n => n.number === '2.1');
  const n1b = b.nodes.find(n => n.number === '2.1');
  const key = x => x.blocks.find(bl => bl.type === '我的理解').hash;
  assert.equal(key(n1a), key(n1b));
  const c = P.parseTemplate(SAMPLE.replace('BRAVO8842', 'BRAVO8843'));
  assert.notEqual(key(n1a), key(c.nodes.find(n => n.number === '2.1')));
});

test('代码围栏包裹不产生 markdown 区块', () => {
  const r = P.parseTemplate('```\n' + SAMPLE + '\n```');
  assert.equal(r.nodes.length, 3);
  assert.ok(!r.nodes.some(n => n.blocks.some(x => /markdown/i.test(x.type) || /```/.test(x.content))));
});

test('对话外壳进入未识别段落，不当成节点', () => {
  const r = P.parseTemplate('以下是整理内容：\n\n' + SAMPLE + '\n希望这份对你有帮助。');
  assert.equal(r.nodes.length, 3);
  const reasons = r.unrecognized.map(u => u.text);
  assert.ok(reasons.some(t => t.includes('以下是整理内容')));
  assert.ok(reasons.some(t => t.includes('希望这份')));
});

test('控制字段不生成同名自定义区块', () => {
  const r = P.parseTemplate('# 模块A\n## 2.1 节点B\n[状态] 已整理\n[我的理解] 正文');
  const n = r.nodes[0];
  assert.equal(n.status, '已整理');
  assert.ok(!n.blocks.some(b => b.title === '状态'));
});

test('空输入不产生任何节点', () => {
  const r = P.parseTemplate('   \n\n');
  assert.equal(r.nodes.length, 0);
  assert.equal(r.modules.length, 0);
});

test('标签行写进节点 tags，不生成同名自定义区块', () => {
  const r = P.parseTemplate('# 模块A\n## 2.1 节点B\n[标签] 精益 ｜ 节拍\n[我的理解] 正文');
  const n = r.nodes[0];
  assert.deepEqual(n.tags, ['精益', '节拍']);
  assert.ok(!n.blocks.some(b => b.title === '标签' || b.type === '标签'));
  assert.deepEqual(r.tags.slice().sort(), ['节拍', '精益'].sort());
});

test('标签行兼容逗号/顿号/空白，全角竖线与导出格式一致', () => {
  const a = P.parseTemplate('# 模块A\n## 2.1 节点B\n[标签] 精益, 节拍、5S');
  assert.deepEqual(a.nodes[0].tags, ['精益', '节拍', '5S']);
  const b = P.parseTemplate('# 模块A\n## 2.1 节点B\n[标签] 精益 ｜ 节拍');
  assert.deepEqual(b.nodes[0].tags, ['精益', '节拍'], '导出用的全角竖线必须能再读回来');
});
