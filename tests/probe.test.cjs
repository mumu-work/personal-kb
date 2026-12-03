/**
 * 探针复测：每条都写入独有标记串，再从数据层读回来验证。
 * 跑法：node tests/probe.test.cjs
 */
'use strict';

const assert = require('node:assert');
const L = require('../assets/js/logic.js');
const { createRepo } = require('../assets/js/repo.js');
const { createMemQuery } = require('../assets/js/q-mem.js');

let pass = 0;
const fails = [];

async function probe(name, fn) {
  try {
    await fn();
    pass++;
    console.log('  PASS  ' + name);
  } catch (e) {
    fails.push(name + ' → ' + e.message);
    console.log('  FAIL  ' + name + '\n        ' + e.message);
  }
}

const MARK = (k) => 'ZP-' + k + '-' + Math.random().toString(36).slice(2, 8).toUpperCase();

function fresh() {
  const q = createMemQuery();
  const repo = createRepo(q);
  return { q, repo };
}

(async function run() {
  console.log('\n探针复测（写入独有标记串 → 从数据层读回）\n');

  /* ---------- BUG-003 导入真实解析 ---------- */
  await probe('BUG-003 粘贴模板 → 预览数字来自真实输入 → 写入真实内容', async () => {
    const { q, repo } = fresh();
    const stamp = MARK('IMPORT');
    const text = [
      '# 模块：导入探针',
      '> 一句话简介：验证真实解析',
      '',
      '## 1.1 第一条',
      '正文标记 ' + stamp,
      '',
      '### 我的理解',
      '理解标记 ' + stamp + '-NOTE',
      '',
      '### 标签',
      '甲, 乙 甲',
      '',
      '## 1.2 第二条',
      '第二条正文 ' + stamp + '-2',
      ''
    ].join('\n');

    const p = L.parseTemplate(text);
    assert.strictEqual(p.moduleName, '导入探针');
    assert.strictEqual(p.intro, '验证真实解析');
    assert.strictEqual(p.nodes.length, 2);
    assert.strictEqual(p.nodes[0].code, '1.1');
    assert.strictEqual(p.nodes[0].title, '第一条');
    assert.deepStrictEqual(p.nodes[0].tags, ['甲', '乙'], '标签应去重');
    assert.ok(p.nodes[0].bodyNote.includes(stamp + '-NOTE'));
    assert.ok(p.stats.chars > 0 && p.stats.chars ===
      p.nodes.reduce((a, n) => a + L.byteSize(n.bodyRaw) + L.byteSize(n.bodyNote) +
        n.ext.reduce((x, e) => x + L.byteSize(e.text), 0), 0), '预览字数必须等于真实内容字节');

    // 预览阶段不应写入任何东西
    assert.strictEqual(q._dump('nodes').length, 0, '预览就写库了');

    const mod = await repo.createModule({ name: '导入探针' });
    const res = await repo.createNodesBulk(mod.id, p.nodes, '模板导入');
    assert.strictEqual(res.count, 2);

    const saved = await repo.listNodes(mod.id);
    assert.strictEqual(saved.length, 2);
    const first = saved.find((n) => n.title === '第一条');
    assert.ok(first.body_raw.includes(stamp), '库里没有真实正文标记');
    assert.ok(first.body_note.includes(stamp + '-NOTE'), '库里没有我的理解标记');
    assert.deepStrictEqual(first.tags, ['甲', '乙']);
    assert.strictEqual(first.code, '1.1');
  });

  /* ---------- BUG-012 编辑保存落盘 ---------- */
  await probe('BUG-012 保存后换一个仓库实例重新读，内容仍在', async () => {
    const { q, repo } = fresh();
    const stamp = MARK('SAVE');
    const mod = await repo.createModule({ name: '保存探针' });
    const n = await repo.createNode(mod.id, { title: '1.1 待保存', body_note: '旧内容' });

    await repo.saveNode(n.id, { body_note: '新内容 ' + stamp });

    // 模拟「刷新页面」：全新的 repo，只共享底层数据
    const repo2 = createRepo(q);
    const back = await repo2.getNode(n.id);
    assert.strictEqual(back.body_note, '新内容 ' + stamp, '刷新后内容丢了');

    const v = await repo2.listVersions(n.id);
    assert.strictEqual(v.length, 1, '应留下 1 条历史版本');
    assert.strictEqual(v[0].body_note, '旧内容', '版本里应是保存前的内容');
    assert.ok(v[0].size_bytes > 0 && v[0].size_bytes === L.nodeBytes(v[0]), '版本体积应等于这条版本的真实字节');
  });

  await probe('BUG-012 未登录/无权限时保存必须报错，不能静默成功', async () => {
    const { q, repo } = fresh();
    const mod = await repo.createModule({ name: '权限探针' });
    const n = await repo.createNode(mod.id, { title: '节点', body_note: 'x' });
    // 模拟 RLS 把这一行过滤掉：update 返回 0 行
    const blocked = createRepo({
      select: q.select,
      insert: q.insert,
      update: async () => [],
      del: q.del
    });
    let err = null;
    try { await blocked.saveNode(n.id, { body_note: '不该写进去' }); } catch (e) { err = e; }
    assert.ok(err, '零影响却没有报错');
    assert.strictEqual(err.code, 'NO_AFFECT');
  });

  /* ---------- BUG-002 敏感内容 ---------- */
  await probe('BUG-002 敏感节点正文真实存在，解锁后拿得到原文', async () => {
    const { q, repo } = fresh();
    const stamp = MARK('SECRET');
    const mod = await repo.createModule({ name: '敏感探针' });
    const n = await repo.createNode(mod.id, {
      title: '1.1 敏感', body_note: '机密 ' + stamp, sensitive: true
    });
    const back = await (createRepo(q)).getNode(n.id);
    assert.strictEqual(back.sensitive, true);
    assert.ok(back.body_note.includes(stamp), '敏感正文是空的，「本次查看」就会看到空白');
  });

  /* ---------- BUG-007 批次撤销 ---------- */
  await probe('BUG-007 按批次精确撤销：未被改动的删掉，改动过的保留', async () => {
    const { q, repo } = fresh();
    const stamp = MARK('BATCH');
    const mod = await repo.createModule({ name: '撤销探针' });
    const list = [1, 2, 3].map((i) => ({ title: '1.' + i + ' 节点', body_raw: stamp + '-' + i }));
    const res = await repo.createNodesBulk(mod.id, list, '撤批测试');
    assert.strictEqual(res.count, 3);

    // 手工改过第 2 条
    const second = res.nodes[1];
    await repo.saveNode(second.id, { body_raw: stamp + '-2-edited' });

    const undo = await repo.undoBatch(res.batch.id);
    assert.strictEqual(undo.deleted, 2, '应删掉 2 条未改动的');
    assert.strictEqual(undo.kept, 1, '改动过的应保留');

    const left = await repo.listNodes(mod.id);
    assert.strictEqual(left.length, 1);
    assert.strictEqual(left[0].id, second.id);

    const batches = await repo.listBatches();
    assert.strictEqual(batches[0].undone, true, '批次应标记为已撤销');

    let again = null;
    try { await repo.undoBatch(res.batch.id); } catch (e) { again = e; }
    assert.ok(again && again.code === 'ALREADY', '重复撤销应被拦住');
  });

  /* ---------- BUG-008 版本回滚 ---------- */
  await probe('BUG-008 版本真实存储、体积来自真实数据、可回滚', async () => {
    const { q, repo } = fresh();
    const A = MARK('V1'), B = MARK('V2');
    const mod = await repo.createModule({ name: '版本探针' });
    const n = await repo.createNode(mod.id, { title: '1.1 版本', body_note: A });
    await repo.saveNode(n.id, { body_note: B });
    await repo.saveNode(n.id, { body_note: B + '-再改' });

    const versions = await repo.listVersions(n.id);
    assert.strictEqual(versions.length, 2, '两次保存应产生两条版本');
    assert.ok(versions.every((v) => v.size_bytes > 0), '版本体积不能是 0');
    assert.ok(versions.some((v) => v.body_note === A), '第一条版本应是初始内容');

    const firstVersion = versions.find((v) => v.body_note === A);
    await repo.rollback(n.id, firstVersion.id);

    const after = await (createRepo(q)).getNode(n.id);
    assert.strictEqual(after.body_note, A, '回滚后内容不对');
    const versionsAfter = await repo.listVersions(n.id);
    assert.strictEqual(versionsAfter.length, 3, '回滚本身也要留下一条版本');
  });

  /* ---------- BUG-009 模块四入口 ---------- */
  await probe('BUG-009 修改/排序/归档/删除四个入口都真的改到数据', async () => {
    const { q, repo } = fresh();
    const mod = await repo.createModule({ name: '四入口', intro: '旧简介' });
    const n = await repo.createNode(mod.id, { title: '子节点' });

    const renamed = await repo.updateModule(mod.id, { name: '四入口-改名', intro: '新简介' });
    assert.strictEqual(renamed.name, '四入口-改名');
    assert.strictEqual(renamed.id, mod.id, '改名不应换 ID');
    assert.strictEqual(renamed.intro, '新简介');

    const m2 = await repo.createModule({ name: '第二条' });
    await repo.reorderModules([m2.id, mod.id]);
    const ordered = await repo.listAllModules();
    assert.strictEqual(ordered[0].id, m2.id, '排序没生效');

    await repo.updateModule(mod.id, { archived: true });
    const active = await repo.listModules();
    const all = await repo.listAllModules();
    assert.ok(!active.some((m) => m.id === mod.id), '归档后不该出现在默认列表');
    assert.ok(all.some((m) => m.id === mod.id), '归档后应仍在全量里');

    const impact = await repo.moduleImpact(mod.id);
    assert.strictEqual(impact.nodes, 1);
    const del = await repo.deleteModule(mod.id);
    assert.strictEqual(del.nodes, 1);
    const gone = await repo.listAllModules();
    assert.ok(!gone.some((m) => m.id === mod.id), '删除没生效');
    const orphan = await repo.listNodes(mod.id);
    assert.strictEqual(orphan.length, 0, '删模块应连节点一起删');
    assert.ok(n.id);
  });

  /* ---------- BUG-010 双向关联 ---------- */
  await probe('BUG-010 关联只存一份，两端读到的方向互逆且同源', async () => {
    const { q, repo } = fresh();
    const mod = await repo.createModule({ name: '关联探针' });
    const a = await repo.createNode(mod.id, { title: '1.1 基础' });
    const b = await repo.createNode(mod.id, { title: '1.2 进阶' });

    await repo.addLink(a.id, b.id, '上游', '基础是进阶的上游');

    const fromA = await repo.listLinks(a.id);
    assert.strictEqual(fromA.length, 1);
    assert.strictEqual(fromA[0].kind, '上游');
    assert.strictEqual(fromA[0].peerId, b.id);

    const fromB = await repo.listLinks(b.id);
    assert.strictEqual(fromB.length, 1);
    assert.strictEqual(fromB[0].kind, '下游', 'B 端应自动显示为下游');
    assert.strictEqual(fromB[0].peerId, a.id);
    assert.strictEqual(fromB[0].note, '基础是进阶的上游', '说明应只有一份，两端一致');

    const raw = q._dump('links');
    assert.strictEqual(raw.length, 1, '库里只该有一条关联记录');

    // 从 B 端删除，等于删掉同一条
    await repo.removeLink(fromB[0].id);
    assert.strictEqual((await repo.listLinks(a.id)).length, 0);
    assert.strictEqual(q._dump('links').length, 0);

    let dup = null;
    await repo.addLink(a.id, b.id, '相似');
    try { await repo.addLink(a.id, b.id, '相似'); } catch (e) { dup = e; }
    assert.ok(dup && dup.code === 'DUP', '重复关联应被拦住');
  });

  /* ---------- BUG-011 待确认联动 ---------- */
  await probe('BUG-011 标记已确认后，待确认计数与条目同步变化', async () => {
    const { repo } = fresh();
    const mod = await repo.createModule({ name: '待确认探针' });
    const n1 = await repo.createNode(mod.id, { title: '1.1', status: '待确认', confirmed: false });
    await repo.createNode(mod.id, { title: '1.2', status: '待确认', confirmed: false });

    let snap = await repo.snapshot();
    assert.strictEqual(snap.totals.pending, 2);

    const r = await repo.setConfirmed(n1.id, true);
    assert.strictEqual(r.pending, 1, '函数返回值应来自重新查询');
    assert.strictEqual(r.node.status, '已整理');

    snap = await repo.snapshot();
    assert.strictEqual(snap.totals.pending, 1, '汇总计数没跟着变');
    assert.strictEqual(snap.stats[String(mod.id)].pending, 1);
  });

  /* ---------- BUG-015 数据真实性 ---------- */
  await probe('BUG-015 计数与体积全部来自真实行；种子不虚报', async () => {
    const { q, repo } = fresh();
    const seed = await repo.ensureSeed();
    assert.strictEqual(seed.seeded, true);
    assert.strictEqual(seed.modules.length, 4);

    let snap = await repo.snapshot();
    assert.strictEqual(snap.totals.modules, 4);
    assert.strictEqual(snap.totals.nodes, 0, '空库里节点数必须是 0');
    assert.strictEqual(snap.totals.bytes, 0);
    Object.keys(snap.stats).forEach((k) => {
      assert.strictEqual(snap.stats[k].total, 0);
    });
    assert.deepStrictEqual(seed.modules.map((m) => m.name), ['工作记录', '学习笔记', '面试复盘', '成长沉淀']);

    const again = await repo.ensureSeed();
    assert.strictEqual(again.seeded, false, '重复初始化不应再灌种子');

    const mod = seed.modules[0];
    const body = '真实内容 ' + MARK('BYTES');
    await repo.createNode(mod.id, { title: '1.1', body_raw: body });
    snap = await repo.snapshot();
    assert.strictEqual(snap.totals.nodes, 1);
    assert.strictEqual(snap.totals.bytes, L.nodeBytes(q._dump('nodes')[0]), '体积必须等于真实字节');
    assert.strictEqual(snap.stats[String(mod.id)].total, 1);
    assert.ok(q._dump('nodes').length === 1);
  });

  await probe('BUG-015 备份时间来自真实记录，不是写死的文案', async () => {
    const { repo } = fresh();
    assert.strictEqual(await repo.getMeta('last_export_at'), null, '没备份过就不该显示时间');
    const iso = new Date().toISOString();
    await repo.setMeta('last_export_at', iso);
    assert.strictEqual(await repo.getMeta('last_export_at'), iso);
    const dump = L.buildExport({ modules: [], nodes: [], links: [], versions: [], batches: [] });
    assert.strictEqual(dump.schema, 2);
    assert.ok(L.exportFileName().startsWith('zhifan-backup-'));
  });

  /* ---------- BUG-016 搜索摘要去重 ---------- */
  await probe('BUG-016 搜索摘要不重复、命中关键词', async () => {
    const stamp = MARK('SEARCH');
    const text = '需求判断要看价值。需求判断要看价值。需求判断要看价值。再说一遍 ' + stamp + ' 结束。';
    const s = L.summarize(text, stamp, 60);
    const hits = s.split('需求判断要看价值').length - 1;
    assert.strictEqual(hits, 1, '重复句子没去重，摘要里出现 ' + hits + ' 次');
    assert.ok(s.includes(stamp), '摘要里应包含命中词');

    const { repo } = fresh();
    const mod = await repo.createModule({ name: '搜索探针' });
    await repo.createNode(mod.id, { title: '1.1 找得到', body_raw: text });
    const res = await repo.search(stamp);
    assert.strictEqual(res.length, 1);
    assert.strictEqual((res[0].snippet.split('需求判断要看价值').length - 1), 1);
  });

  /* ---------- 解析边界 ---------- */
  await probe('BUG-003b 空内容/无节点时给明确警告，且不写库', async () => {
    const empty = L.parseTemplate('');
    assert.strictEqual(empty.nodes.length, 0);
    assert.ok(empty.warnings.some((w) => w.includes('模块')));
    assert.ok(empty.warnings.some((w) => w.includes('节点')));

    const noNode = L.parseTemplate('# 模块：只有标题');
    assert.strictEqual(noNode.moduleName, '只有标题');
    assert.strictEqual(noNode.nodes.length, 0);

    const { q, repo } = fresh();
    const mod = await repo.createModule({ name: '空导入' });
    let err = null;
    try { await repo.createNodesBulk(mod.id, [], '空'); } catch (e) { err = e; }
    assert.ok(err, '空导入应报错');
    assert.strictEqual(q._dump('nodes').length, 0);
  });

  await probe('环检测：不能把父节点挂到自己子孙下', async () => {
    const rows = [
      { id: 1, parent_id: null }, { id: 2, parent_id: 1 }, { id: 3, parent_id: 2 }
    ];
    assert.strictEqual(L.wouldCycle(rows, 1, 3), true);
    assert.strictEqual(L.wouldCycle(rows, 3, 1), false);
    assert.strictEqual(L.wouldCycle(rows, 1, 1), true);
    assert.strictEqual(L.wouldCycle(rows, 2, null), false);
  });

  await probe('编号提取：2.3 / 2.3.1 / 无编号', async () => {
    assert.deepStrictEqual(L.extractCode('2.3 需求判断'), { code: '2.3', title: '需求判断', hasCode: true });
    assert.deepStrictEqual(L.extractCode('2.3.1 边界'), { code: '2.3.1', title: '边界', hasCode: true });
    assert.strictEqual(L.extractCode('没有编号的标题').hasCode, false);
    assert.strictEqual(L.extractCode('没有编号的标题').title, '没有编号的标题');
  });

  console.log('\n结果：' + pass + ' 通过，' + fails.length + ' 失败\n');
  if (fails.length) {
    fails.forEach((f) => console.log('  ! ' + f));
    process.exit(1);
  }
})();
