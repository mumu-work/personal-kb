/**
 * UI 冒烟用的固定数据。只在测试页面里加载，不参与正式应用。
 * 同步构造，app.js 启动时可直接取到 window.__KB_TEST_REPO。
 */
(function () {
  var now = Date.now();
  var iso = function (minAgo) { return new Date(now - minAgo * 60000).toISOString(); };

  var modules = [
    { id: 1, name: '工作记录', intro: '需求判断、方案取舍、上线复盘', sort: 0, archived: false, created_at: iso(9000), updated_at: iso(120) },
    { id: 2, name: '学习笔记', intro: '课程、书、长文的结构化沉淀', sort: 1, archived: false, created_at: iso(8000), updated_at: iso(300) },
    { id: 3, name: '面试复盘', intro: '问答、追问链、盲区回写', sort: 2, archived: false, created_at: iso(7000), updated_at: iso(60) },
    { id: 4, name: '成长沉淀', intro: '方法论、判断力、习惯', sort: 3, archived: false, created_at: iso(6000), updated_at: iso(2000) },
    { id: 5, name: '旧项目存档', intro: '已经结束的项目', sort: 4, archived: true, created_at: iso(5000), updated_at: iso(4000) }
  ];

  var nodes = [
    {
      id: 11, module_id: 1, parent_id: null, code: '1', title: '需求判断', sort: 0,
      body_raw: '先判断值不值得做，再判断怎么做。\n\n- 用户价值 / 商业价值 / 实现成本 三项打分\n- 三项都低于 3 分直接不做',
      body_note: '打分不是为了精确，是为了逼自己把「值不值」写下来。真正难的是给分的时候敢不敢诚实——大多数项目失败不是做不出来，是本来就不该做。',
      tags: ['需求', '判断'], status: '已整理', mastery: '能讲清', sensitive: false,
      body_ext: [], created_at: iso(4000), updated_at: iso(120)
    },
    {
      id: 12, module_id: 1, parent_id: 11, code: '1.1', title: '打分表的三个维度', sort: 0,
      body_raw: '用户价值：不做这件事用户会损失什么。\n商业价值：能带来多少收入或多少成本下降。\n实现成本：人天 × 复杂度系数。',
      body_note: '成本这一项最容易低估。经验上乘 1.5 才接近真实。',
      tags: ['需求'], status: '整理中', mastery: '在学', sensitive: false,
      body_ext: [], created_at: iso(3900), updated_at: iso(300)
    },
    {
      id: 13, module_id: 1, parent_id: 11, code: '1.2', title: '什么情况下不做', sort: 1,
      body_raw: '三项都低、且没有战略价值时不做。',
      body_note: '',
      tags: ['需求'], status: '未整理', mastery: '未学', sensitive: false,
      body_ext: [], created_at: iso(3800), updated_at: iso(3800)
    },
    {
      id: 14, module_id: 1, parent_id: null, code: '2', title: '方案取舍', sort: 1,
      body_raw: '方案对比表，至少列两个备选。',
      body_note: '只写一个方案等于没做取舍。对比表里最该看的是「放弃它要付什么代价」。',
      tags: ['方案'], status: '待确认', mastery: '在学', sensitive: false,
      body_ext: [], created_at: iso(2000), updated_at: iso(200)
    },
    {
      id: 15, module_id: 1, parent_id: null, code: '3', title: '上线复盘（含真实数据）', sort: 2,
      body_raw: '上线两周：日活 12，完成率 34%，平均停留 4 分 20 秒。',
      body_note: '机密：这个模块的真实留存只有 8%，比对外报的低一半。',
      tags: ['复盘'], status: '待补充', mastery: '在学', sensitive: true,
      body_ext: [], created_at: iso(1500), updated_at: iso(90)
    },
    {
      id: 21, module_id: 2, parent_id: null, code: '1.1', title: '结构化阅读法', sort: 0,
      body_raw: '先看目录建骨架，再填充细节，最后用自己的话重写一遍。',
      body_note: '重写这一步不能省。看完觉得懂了，写的时候才发现全是空洞。',
      tags: ['阅读', '方法'], status: '已整理', mastery: '能讲清', sensitive: false,
      body_ext: [], created_at: iso(3000), updated_at: iso(280)
    },
    {
      id: 31, module_id: 3, parent_id: null, code: '1.1', title: '如何判断需求优先级', sort: 0,
      body_raw: '面试官问：给你十个需求，你怎么排？',
      body_note: '我答了 RICE，但没讲清楚 Reach 从哪来。追问就露了。',
      tags: ['面试', '需求'], status: '待补充', mastery: '在学', sensitive: false,
      body_ext: [], created_at: iso(1200), updated_at: iso(60)
    }
  ];

  var links = [
    { id: 1, source_id: 11, target_id: 14, kind: '上游', note: '先会判断，才谈取舍', created_at: iso(1000) }
  ];

  window.__KB_TEST_REPO = window.KBR.createRepo(
    window.KBQMem.createMemQuery({ modules: modules, nodes: nodes, links: links })
  );
})();
