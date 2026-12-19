# 知返 · 测试技术手册（QA_HANDBOOK）

> 镜像 `docs/DEV_HANDBOOK.md` 的「定位索引」思路，但面向测试：每模块一节，给入口、核心测试路径、已知坑、历史缺陷模式、夹具造法与对账口径。
> 配套资产：`tests/smoke/smoke.cjs`（只读冒烟脚本，用法见第十一章）。
> 引用约定：BUG 编号来自需求追踪 Base 缺陷表（已关闭）；标注「DEV_HANDBOOK 记录」的条目来自开发手册 §四/§八 实测记录，缺陷表中无对应行。
> 版本：2026-12-14 · 批次238 补录（手册补章 + 冒烟门禁扩至 44 条；本批不含业务代码改动）。

---

## 〇、使用说明

1. **先查本章再进页面**：每个模块一节，节内「入口与路由」给选择器与 hash，「核心测试路径」给 Given/When/Then 粒度的只读路径，「已知坑」是前人踩过的判据陷阱。
2. **缺陷模式不是回归清单**：「历史缺陷模式」回答「这个模块以前以什么方式坏过」，用于设计新用例时定向布防；具体复现步骤以缺陷表原文为准。
3. **对账优先于断言**：本应用大量「界面成功、数据未落」类缺陷（BUG-012/037/076/142），任何写路径测试必须带测前测后基线对账（口径见 §一-4）。
4. **只读冒烟是门槛不是验收**：`tests/smoke/` 只回答「页面能开、核心区块渲染、关键按钮存在、无未捕获异常」；功能正确性仍按本手册各模块路径实测。**读写口径以 `tests/smoke/README.md` 索引表的读写标注为准**：目录默认只读，写入型脚本（如「保存进度快照」按钮复位回归）已移至 `tests/interactive/`，不得按「tests/smoke 全目录只读」无脑整目录跑。

---

## 一、测前准备（全模块通用）

### 1. 环境与账号

- 站点：`https://mumu-work.github.io/personal-kb/`（GitHub Pages 静态前端 + Supabase 后端，无构建步骤）。
- 测试账号与口令由派单方随批次下发，不写进仓库任何文件。
- `index.html` 为冻结基线（289,862 B，sha256 `d61e0c218591a944f0c37882ae17e48f196366fbee140d579560f9b3f655724f`），任何批次不得改动；测试中发现界面文案/结构问题，先对冻结基线取证再定级。核对命令（开工即跑，命令自带、勿跨文档翻）：

```bash
# 线上侧：先落盘再算，不要用 --compressed（压缩响应的 size_download 是传输字节，且偶发解压后仍被截断）
curl -s "https://mumu-work.github.io/personal-kb/index.html?nocache=$(date +%s%N)" -o /tmp/idx.html
stat -c %s /tmp/idx.html     # 期望 289862
sha256sum /tmp/idx.html      # 期望 d61e0c218591a944f0c37882ae17e48f196366fbee140d579560f9b3f655724f

# 仓库侧同口径比对
stat -c %s index.html
sha256sum index.html
```

  两处结果必须逐字相等；不等先查部署与缓存（DEPLOY「五、部署后健康核验」），不要直接判「界面被改」。
- 前端入口共 16 个页面路由，`index.html` 中以 `data-route` 标注：`dashboard / module / relations / pending / snapshots / projects / interviews / inbox / import / data / search / recycle`（侧栏可点），`knowledge / project-detail / lock`（详情与锁屏页，由点击或 hash 进入，不在侧栏）。

### 2. 判可见/判存在的口径（headless 与真实环境通用）

- 「存在」用 `document.querySelector`；「可见」必须用 `offsetHeight > 0` 或 computed `display`，不得只看 class——本应用多次出现「渲染了但 `display:none`」类缺陷（BUG-119 条目带 `data-zf-tpl` 属性且 `display:none`；标签库 0 使用筛选是置 `row.hidden=true` 而非移 DOM，`querySelectorAll` 会把隐藏行算进去）。
- IntersectionObserver 驱动的内容在 headless 视口外可能不触发渲染：断言前先滚到目标容器，或以「容器内文本长度」替代「子元素可见」。

### 3. 夹具造法与即造即清（通用规则）

沿用 DEV_HANDBOOK §七-7 纪律：

- **夹具自声明前缀**：测试用模块/节点/标签一律带可识别前缀（如 `QA-B2…`、探针资料标题带 `__probe_` 前缀），便于残留排查与即清。
- **即造即清**：写路径用例结束当场清理（软删后进回收站清掉，或按该模块的删除 RPC 撤销）；清理撞「模块内无活跃节点不能删」时按 M2 节 BUG-040 的绕行法处理。
- **夹具残留不当真 bug 修**：残留只记入清理清单，不得作为缺陷上报，也不得由开发顺手「修复」。
- **探针资料注意老化口径**：资料区有 `AGING_DAYS` 老化分流（mod-b86），长期残留的探针资料可能被老化规则改判，造完尽快清。

### 4. 测前测后对账口径（通用）

- **基线三件套**：测前记录 ①各视图行数（`v_nodes` / `v_blocks` / `v_modules` / `v_materials` / `v_pending_items` 等，经 `window.ZF_API` 或直接 REST）②`localStorage` 相关键字节数 ③事件流水当前最大时点。
- **写路径判定**：「界面提示成功」≠ 落库。必须回读视图或事件流水（`v_events` 按 `action` 过滤，如 `update`/`pending_convert`/`node_open`）；「没抛错」也不等于成功——`fn_pending_reopen` 对已撤回重放返回 200 `{ok:false, alreadyPending:true}`，必须读返回体。
- **零残留判定**：按区块口径核（`v_blocks` 中夹具块 = 0）；注意 `fn_search` 会命中资料正文，留档原稿若带全文，剥离后按区块口径而非搜索口径判残留。
- **删除语义**：`fn_block_delete` 是移动式删除（blocks 行删、`blocks_trash` 落一行）；`fn_node_trash` 是软删（`nodes.deleted_at`，已回收再删抛 P0001）。判存活分别看「行是否存在」与「deleted_at is null」。

---

### 5. 新批次从哪领——批次指令与 diff 获取

- **批次指令**：由派单方以任务形式下发，任务描述即「改什么 + 怎样算改好」，测试账号、基线目录、允许改动的范围随批次给。批次指令不进仓库，也不在缺陷表里留全文。
- **对应台账行**：工作流 Base `JrZVbY6Gla20RssocB3cNVsenSg` 四表——需求追踪表（功能点与验收状态）、测试用例表（TC-*）、测试执行记录表（TR-*）、缺陷表（BUG-* 含现象/复现/根因/修法）。领批后先在缺陷表或需求表找到你这条，编号抄进执行记录与交付评论。
- **diff 获取**：`git log --oneline -20` 看批次序列（提交前缀 `fix(bugNNN,批NNN)` / `feat(bNNN)` / `test(bNNN)` / `docs(批NNN)` / `chore(bNNN)`）；`git log -p -- app/mod-xxx.js` 看单文件改动；`git diff <上一批提交>..HEAD -- app/` 看跨批全量。测试取舍以 diff 为准（见十三·3 批次覆盖决策：diff 触碰 `app/<mod>.js` 即该模块升「核心路径」全测）。
- **线上与仓库不一致**：只有「部署未生效」这一种解释，按 DEPLOY「五」四步核验，不以线上旧文件判回归。
- **文档与表冲突**：以表为准，回写文档并在改动处标日期（例：「12-15 按需求表实数订正」）。

---

## 二、M1 仪表盘

### 入口与路由

- 侧栏 `data-route="dashboard"`；hash `#dashboard`；渲染函数 `renderDashboard`（app.js）。
- 核心元素：`#heroDonePct`（整理进度）、`#heroQuickInput`（快速捕捉输入框）、`#navNodeCount`（侧栏节点计数）。

### 核心测试路径（只读冒烟级）

1. Given 已登录完成 boot；When 停在 `#page-dashboard`；Then `.active` 命中、`#heroDonePct` 非 `—`、`#heroQuickInput` 存在。
2. Given 全库装载完成（`ZF_MOD.ready===true` 且 `ZF_MOD.api.D.modules` 是数组）；When 看侧栏；Then `#navNodeCount` 是数字而非 `—`。
3. Given 侧栏各模块行；When 逐行核对；Then 模块名与 `D.modules` 一致（目录树渲染真值）。

### 已知坑

- 登录完成信号别等「仪表盘出现」，等 `body.zf-locked` 解除（app.js `applyLock`/`applyUnlock`）；慢网下 boot 全量拉数可达数分钟。
- `renderDashboard` 只遍历 `D.modulesActive`，**无零模块分支**（BUG-113）：新账号空库态的首屏入口承诺要逐一对代码核实。

### 历史缺陷模式

- **BUG-113（一般）**：首屏空态承诺的「导入模板」入口在 app.js 与 index.html 中 0 次出现——空态文案点名的入口必须在代码里逐个验存在。
- **BUG-072（轻微）**：快速捕捉框留空点「存入收件箱」零反馈（无 toast 无弹窗，app.js 2776–2780 空值分支直接 return），而同族入口 `#addInboxBtn`/`#saveQuickNote` 有提示——同族入口的失败反馈口径必须逐一对照。

### 夹具与对账

- 仪表盘测试尽量只读；若测快速捕捉写入，夹具条目带前缀文本，测后在收件箱/待确认清单清除，并对账 `pending_items` 行数 ±1。

---

## 三、M2 知识库目录树与模块管理

### 入口与路由

- 侧栏 `data-route="module"`；hash `#module`；渲染 `renderModule` / `renderTree`（app.js）。
- 写入口：新建模块弹窗、模块卡片悬停菜单（改名/归档/排序/删除）、新建节点弹窗。

### 核心测试路径

1. Given 已登录；When 打开 `#page-module`；Then 目录行渲染出至少一个真实模块名（与 `D.modules` 对照）。
2. Given 模块卡片；When 逐卡核对字段；Then 名称/简介/节点总数/已整理比/备注/最近更新 六项齐全，无数据处为 0 而非空白。
3. Given 任一模块；When 悬停卡片；Then 管理菜单四入口（改名/归档/排序/删除）全部可达。
4. Given 新建节点弹窗；When 填写标题含编号（如「2.1.5 …」）；Then 编号、父节点、位置说明三字段均可采集（只验证表单能力，不提交或提交后即删）。

### 已知坑

- **建模块→建节点有竞态窗**：新建模块后 ~2s 内建节点可能 400「模块不存在」，~38s 后自愈（BUG-043）；创建成功到 `loadAll` 回填间 ~27ms 还有守卫误拦窗（BUG-044）。用例在「新建模块后立即建节点」处必须允许重试并注明等待时长。
- 双击「创建节点」会同帧建出两条（BUG-041）：测新建流程时连点两下是必测动作。
- 模块改名后 `v_nodes.path` 不重建，旧名仍可搜到（BUG-054）：改名用例必须带「新旧名各搜一次」的断言。

### 历史缺陷模式

- **BUG-022（严重）**：新建节点三项信息失效——编号不提取（无 `#newNodeNumber`）、位置说明不采集（`p_path` 从未调用）、父节点下拉无效一律落根。
- **BUG-023（严重）**：模块卡片缺「备注/最近更新」，与 MVP-R1 同现象长期未修。
- **BUG-024（严重）/BUG-009（严重）**：模块管理四入口缺失/调用次数为 0，后端函数可用前端未接（复验口径：改名 id 不变、排序落库、归档分组）。
- **BUG-040（一般）**：模块内节点全软删时 `fn_module_delete` 报「模块不存在或无内容」阻断归档——清理夹具模块时先恢复一个节点再归档。
- **BUG-041（一般）**：同帧双击建双节点，无在途去重。
- **BUG-043（一般）/BUG-044（轻微）**：新模块写路径竞态与守卫误拦（见已知坑）。
- **BUG-028（一般）**：同父重复编号直接落库无冲突标记（等 v3.4 SQL `numberConflict`）。
- **BUG-142（严重）**：同名模块创建弹窗停留零提示，同批「备注」被静默丢弃（简介正常）——同名冲突与字段静默丢失是两条独立断言。
- **BUG-054（一般）**：改名后旧名搜索仍命中、面包屑双模块名。

### 夹具与对账

- 夹具模块用 `QA-<批次>` 前缀；测后走归档/删除清掉（撞 BUG-040 按绕行法）。
- 对账：`v_modules` 行数与名称集合测前后对比；排序类用例回读顺序数组；改名用例回读 `modules.name` 并抽查一条节点面包屑。

---

## 四、M3 节点详情

### 入口与路由

- 目录树点节点 → `openNode` → hash `#knowledge/…`；渲染 `renderKnowledge`（app.js）。
- 核心元素：节点标题、`.block-content[data-block-id]`（区块）、`#nodeModuleName`（模块横幅）、`.block-actions`（区块操作）。

### 核心测试路径

1. Given 目录树有真实节点；When `openNode` 打开详情；Then `#page-knowledge` 激活、节点标题出现在正文、至少 1 个 `.block-content[data-block-id]` 渲染。
2. Given 节点属于某模块；When 看横幅；Then `#nodeModuleName` 非 `—` 且「模块首页」按钮存在。
3. Given 任一区块；When 悬停；Then `.block-actions` 的动作集与该区块类型匹配（对照 index.html 静态动作表）。

### 已知坑

- **编辑保存链路历史断裂点在 `data-block-id`**：`fillBlock` 未绑定 → 保存取不到区块 id → toast 成功但内容未落（BUG-037）；敏感遮蔽分支刻意不绑（防把遮罩文案存回）导致批量保存静默跳过（BUG-039）。凡测编辑保存，必须回读正文验证落库，不许只断言 toast。
- 编辑中不保存直接切节点：历史行为是零提示丢内容（BUG-076）；复测时注意 `beforeunload` 是否已接线。
- 未解锁编辑态保存静默无效（BUG-012）：编辑类用例先确认处于可编辑态。
- 来源分区是聚合区（`#zfSourcePartition`，`data-block-id="agg:src"`），分区头无删除按钮，条目级删除按钮在 `.zf-src-item[data-block-id]` 上（mod-b127）。
- `openNode` 会写一条 `node_open` 遥测事件（app.js → api.js `fn_node_open` 回退 `fn_event_add`）——这是人类点击的固有副作用，只读冒烟中作为唯一写副作用披露；对账时事件流水允许多一条 `node_open`。

### 历史缺陷模式

- **BUG-012（严重）**：保存提示成功但探针串两键皆无、刷新后消失——未解锁态静默丢失。
- **BUG-037（严重）**：编辑→保存长期空转，`data-block-id` 未绑定，只断言 toast 属盲区。
- **BUG-039（一般）**：敏感遮蔽分支不绑 id，批量保存静默跳过该区块且无提示。
- **BUG-050（建议）**：同节点同类型第二条区块保存成功但不渲染、无提示（M3-F05~F08 四个单字段类型），用户误以为保存失败反复重试。
- **BUG-076（严重）**：编辑未保存切节点，内容静默消失全程零提示。
- **BUG-077（一般）**：`.block-actions` 恒 opacity .68 非「移入出现」；六动作写死无动作表，启用态组合不全。
- **BUG-212（一般）**：来源分区条目级删除三类故障注入（403 权限/404 函数缺失/网络 Failed to fetch）——删除失败路径的提示与数据一致性是固定复测项。
- **缺 SQL 族的降级/就绪两态（批233 订正）**：`fn_node_move`/`fn_node_copy`/`fn_node_merge` 的探测码由「SQL #32 是否已执行」决定——未执行时产库 404 PGRST202，执行后为 **400 P0001（函数自身「p_node 必填」校验）**。SQL #30/#32 已于 2026-12-14 落地，现状为 400＝**就绪态**，mod-b91 probeAll 判非缺失即 `probe=true`，闸门开启、确认键可用。测试判据改为：<br>① 就绪态（当前）：移动/复制/合并不弹降级横幅，确认键可点，真实写库应成功并留痕；<br>② 降级态（未执行 SQL 的库/回滚环境）：入口可交互、确认置灰「待后台更新后可用」，不得报错。<br>判态口径：`ZF_B91.state.probe.move/copy/merge`（true 就绪 / false 降级 / null 未探测）。

### 夹具与对账

- 编辑类夹具节点带前缀标题；保存断言走视图回读（正文逐字）+ `v_events` `action=update` 的 `changed` 字段。
- 测后软删夹具节点（进回收站），对账 `v_nodes` 与 `v_blocks` 行数。

---

## 五、M6 项目库

### 入口与路由

- 侧栏 `data-route="projects"`；详情 `data-route="project-detail"`（hash `#project-detail/<id>`）；主体 `app/mod-project.js`（`ZF_M6 = M6`）。
- 核心元素：**列表态是运行时注入的 `#zfM6List`**（含 `#zfM6Count` 计数与 `#zfM6Rows` 行容器），行选择器 `.zf-m6-row[data-zf-m6-open]`；`#projectGrid` 与 `.toolbar` 被 `ensureListShell()` 隐藏，**不得作为断言对象**。
- 详情态：`#projectPageTitle`（标题）；产出物/盲区面板由 mod-m6x 渲染（探测降级）。

### 核心测试路径

1. Given 已登录；When 打开 `#page-projects`；Then `#zfM6List` 注入、`#zfM6Count` 有值、`#zfM6Rows` 至少 1 行（或出现 `.zf-m6-empty` 空态）。
2. Given 列表有行；When 点击首个 `.zf-m6-row[data-zf-m6-open]`；Then 路由进入 `project-detail`、`#projectPageTitle` 渲染。
3. Given 列表页；When 找新建入口；Then `[data-zf-m6-act="new"]` 或 `[data-open="newProjectModal"]` 存在（仅存在性，不点击）。

### 已知坑

- **断言对象错误是本模块冒烟最大坑**：冻结页里的 `#projectGrid` 永远隐藏，真实列表在运行时壳 `#zfM6List` 中。
- 项目详情深链测试注意：登录后 app 会 pushState 把 hash 改回 `#dashboard`，深链须在登录完成后重设。
- 项目弹窗内的日期输入受原生 date picker 穿透问题影响（BUG-221），headless/CDP 环境点日期格可能误关弹窗（mod-b134x 守卫已接入，回归时验证守卫探针 `ZF_B134X.guardOn`）。
- **事件类证据的取数口径（批134）**：快照页事件面板「状态流」`paintFlow` 只收 `status`/`mastery` 类事件（下拉首项即「全部状态类」），`project_landing_change`（文案「变更落地边界」）、`project_result_create` 等项目类事件只出现在「全部事件」流（`paintFeed`）与仪表盘最近足迹——取 it18 事件文案/事件类证据必须先切「全部事件」流再断言，只看状态流会误判「标签未生效」（判据锚：mod-it18.js 分类 `k === 'status' || k === 'mastery'`，项目类文案在同文件 events 标签映射表）。

### 历史缺陷模式

- **BUG-169（严重）**：节点页「关联项目」403——RLS 未放通视图，项目→节点方向链接查询被拒，页面反复弹「读取失败」，用户误判为登录或数据损坏；面试方向正常。双向一致性（M6-F08）是固定复测项。
- **BUG-146（严重）**：建立关联选「项目案例」填项目名一律判不存在——目标只能填节点标题，M4 与 M6/M7 实战链路断裂（复验：saveRelation 对线上实跑）。
- **BUG-221（DEV_HANDBOOK 记录，批134）**：原生 date picker 气泡点击穿透误关弹窗，M6 项目弹窗两条自有关闭路径（modalEl 冒泡 + document 捕获）已接入统一挂起守卫。

### 夹具与对账

- 项目夹具带前缀名；项目删除走 `fn_project_*` 既有链路（`fn_project_deliverable_upsert`/`fn_project_blind_list` 已随 SQL #30 落地：产库实测 upsert 空参 400 P0001、blind_list 200，不再是 404 降级，见 §十一白名单）。
- 对账：`v_projects` 行数；详情页字段回读（两日期必填闸门：mod-m6 `fn_project_field_upsert`）。

---

## 六、M7 面试库

### 入口与路由

- 侧栏 `data-route="interviews"`；hash `#interviews`、`#interviews/{id}`、`#interviews/q/{id}`；主面板 `#interviewMain`。
- 可观测状态：`window.ZF_M7._state`（mod-b133 暴露的可观测面）。**注意 `ZO_M7` 是 app.js 闭包内变量，页面脚本外不可达**，不得用 `page.evaluate(() => ZO_M7…)` 断言。
- 批次补丁探针：`ZF_B133.probe()`（首刷重放）、`ZF_B131.state`（题目挂标签）、`ZF_B134.state`（整场总结）。

### 核心测试路径

1. Given 已登录；When 打开 `#page-interviews`；Then 页面激活，`#interviewMain` 渲染出真实场次内容（文本长度判据，>100 字且不含冻结占位文案「暂无面试场次」）。
2. Given 有场次数据；When **整页重载**进入 `#interviews`（先 `about:blank` 再带 hash 进入，勿用同 URL `p.goto`）；Then 不出现假空态（BUG-214 回归）。
3. Given 场次带标签；When 点「同类问题对比」；Then 对比选择器打开且标签池非空（或按数据给出正确空态文案）。
4. Given 场次/题目弹窗；When 打开编辑；Then 新建/编辑/对比按钮存在（仅存在性，不提交）。

### 已知坑

- **假空态是本模块头号陷阱**：`#interviewMain` 停在冻结文案「暂无面试场次」≠ 真无数据；必须交叉核对 `ZF_M7._state` 或重载后行为（BUG-214：数据就绪但渲染被 boot await 链挂住）。
- 深链 `#interviews/q/…` 历史上会掉回 `#dashboard`（BUG-139）；且登录后 pushState 会把 hash 改回 `#dashboard`，深链测试必须在登录完成后重设 hash 再重载。
- `m7Load()` 只拉场次不拉题目（BUG-200 根因）：涉及题目的功能先确认 `ZO_M7.questions` 是否已被补丁拉全（经 `ZF_B127` 拦截补池）。
- 场次保存有「字段全无改动→不提交」早退（DEV_HANDBOOK 批134）：只改总结/标签的用例要单独验证。
- 搜索态场次计数由 mod-b121 包装 `ivSearch` 修正：复测计数先多路径跑，未复现不报缺陷。

### 历史缺陷模式

- **BUG-139（一般）**：重载/深链进面试详情掉回 `#dashboard`（仅 `#interviews` 根 hash 可用）。
- **BUG-140（轻微）**：`thread_topic` 已落库仍显示「未设串题主题」——空态文案不按数据分态。
- **BUG-200（严重）**：题目标签永远进不了对比标签池——`m7Load` 不拉 `ivQuestions`，空池 toast「还没有可用于对比的标签」。
- **BUG-213（一般）**：题目级挂标签无 UI 入口，对比空态文案指向不存在的操作（「去加标签」只跳回场次列表）——文案承诺的每个动作都要找到真实入口。
- **BUG-214（DEV_HANDBOOK 记录，批133）**：整页重载进 `#interviews` 首刷假空态（面板冻结文案、数据实际就绪）。
- **BUG-215（DEV_HANDBOOK 记录，批133）**：场次标签弹窗「已挂标签」快照陈旧——`m7Load(true)` 只替换 sessions 不回写当前 session。
- **BUG-212（一般）**：来源分区条目级删除故障注入三连（面试列表/节点页来源区同源）。
- **BUG-221（DEV_HANDBOOK 记录，批134）**：日期 picker 穿透关弹窗（场次弹窗含日期输入，同样受影响）。

### 夹具与对账

- 场次/题目夹具带前缀标题；经 `fn_interview_*` 链路清理。
- 对账：`v_interview_sessions` / `v_interview_questions` 行数；标签变更回读 `tags` 数组（弹窗快照与库值两处都要看，防 BUG-215 型陈旧）。

---

## 七、M8 资料与收件箱

### 入口与路由

- 侧栏 `data-route="inbox"`；hash `#inbox`；渲染 `renderInbox`（app.js）+ mod-b76/b86。
- 结构坑：冻结页把 `#resourceView` 写在 `#inboxView` 内部（BUG-066 根源）；「原始资料库」页签切换走 `#resourceTabBtn`，断言资料视图要确认外层 `#inboxView` 未被 hidden。
- 核心元素：`#inboxView`、`#inboxBigCount`/`#inboxNavCount`、`#inboxInput` + `#addInboxBtn`、资料卡 `data-revealMaterial`（敏感）/ 查看资料按钮（非敏感）。

### 核心测试路径

1. Given 已登录；When 打开 `#page-inbox`；Then `#inboxView` 有内容、`#inboxBigCount` 存在、录入区 `#inboxInput`+`#addInboxBtn` 存在。
2. Given 收件箱页；When 点 `#resourceTabBtn`；Then `#resourceView` 可见且有内容（真实可见性判据，不是只看 class）。
3. Given 分组视图；When 核对每个分组头日期与条目自身日期；Then 分组归属正确（BUG-073 回归）。
4. Given 敏感资料卡；When 点「本次查看」；Then 敏感正文真实展示（不是只出提示文案，BUG-002 回归）。

### 已知坑

- **收件箱页只是待确认清单的过滤视图**（`sourceType='inbox'` 切片，同源 `fn_pending_list`，BUG-120）：条数对账必须与待确认页同源比，不能当成独立数据源。
- 「标记已确认」后 `handled_as` 恒 `resolve`，转出方式只在 `v_events`（`action=pending_convert`）detail 里——撤销转出类用例要读事件留痕。
- 非敏感资料的「查看资料」曾是零 handler 假控件（BUG-069）：每个可点按钮都要实测一次真实响应。
- 资料卡展开态历史上有「切页不清理」行为（BUG-070）：展开→切页→返回是固定路径。
- `fn_material_add` 无 tags/batch 参数：批次号只能进标题与正文；正文默认脱敏，回看需 `fn_material_reveal`。
- `fn_material_delete` 是**二参** `(p_material, p_confirm)`（BUG-267 实测）：旧版只传 `p_material` → 404 PGRST202 → 「删除」永久置灰（批次111 期间的置灰就是这个签名问题，不是「契约未交付」的历史状态）。探针 `{p_material:null, p_confirm:''}` 回 200 `{already:true}` 即就绪；正式删除 `p_confirm` 必须逐字等于资料标题，传空/传 ID 会被 400 拦下。遇「删除置灰」先看探针是不是二参，再判是不是真降级。
- **挂载大类面板的「已分组」要查 DOM 实况**（BUG-264）：分组守卫只认 `.zf-b272-ghead` 在位且所有 `.zf-ext-row` 都在 `.zf-b272-group` 内；app.js 整片重绘（extPaint）会把分组容器抹平、数据签名却不变，所以「分组标题行不见了」必须在**冷启动首开**（boot→openExtPanel、数据零变更）复现，走上传/删除等操作路径会被 sig 变化自愈掉。

### 历史缺陷模式

- **BUG-119（致命）**：分组头与条数都在、正文区全空白——条目带 `data-zf-tpl` 且 `display:none`（用户真机截图实锤）。「结构在但内容不可见」是本模块最高危模式。
- **BUG-120（严重）**：三条出口只兑现一种的伴生事实——垃圾桶按钮是静态占位，点击弹「删除接口待接入」；库里无独立收件箱表。
- **BUG-112（一般）**：三条出口（转补充/新建节点/删除）只兑现「标记已确认」。
- **BUG-002（严重）**：敏感资料「本次查看」只出提示文案，正文一字不显示（R2 修复声明曾不成立，R5 复验才钉死——对「已修复」声明必须实测回归）。
- **BUG-066（一般）**：资料区嵌套在收件箱内层，切页签外层 hidden 导致点了等于没点。
- **BUG-069（一般）**：非敏感资料「查看资料」假控件（只改文案无 handler）。
- **BUG-070（一般）**：展开正文切页再返回仍展开，「切页即清理」未实现。
- **BUG-073（一般）**：分组头「今天」下无一条属于今天；无平铺/分组切换控件。
- **BUG-111（一般）**：「剩余待确认 N」恒比清单多 2——接口 remaining 与清单口径不一致，两个数字要成对记录。
- **BUG-116（一般）**：计数清零后「0」不消失；`#inboxCount` 引用不存在元素。
- **BUG-080（严重）**：资料拆解成节点后无回溯链——`v_materials` 无指向节点的外键，无 `fn_material_split`/`fn_material_link` 之外的挂载接口（`fn_material_link` 为 mod-b86 链路）。

### 夹具与对账

- 收件箱夹具用带前缀文本录入；测后逐条「标记已确认」或清理，对账 `v_pending_items` 行数与 `#inboxBigCount` 一致（清零后徽标消失）。
- 资料夹具标题带 `__probe_` 前缀；注意默认脱敏，回读用 reveal 接口；对账 `v_materials` 行数。

---

## 八、M9 导入导出与备份

### 入口与路由

- 导入：侧栏 `data-route="import"`；hash `#import`；核心元素 `#importText`、`#parseImportBtn`、`#zf22LoadTplBtn`（加载模板，运行时注入，旧文档中的 `#loadTplBtn` 不存在）、`#importPreview`、`#importBatchList`（批次回执）。
- 导出/备份：侧栏 `data-route="data"`；hash `#data`；核心元素 `#exportMarkdownBtn`、`#exportScope`、`#backupNowBtn`、`#versionList`、`#saveVersionBtn`。

### 核心测试路径

1. Given 已登录；When 打开 `#page-import`；Then 导入三件套（文本框+解析按钮+模板按钮）与批次回执区均存在。
2. Given 导入页；When 打开 `#page-data`；Then 导出区（按钮+范围选择）与备份/版本区（备份按钮+版本列表+保存版本）均存在。
3. Given 任一导出产物；When 回灌导入；Then 关联与类型字段是否可逆要逐字段核（BUG-086 回归）。
4. Given 含敏感区块的节点；When 导出；Then 标题与正文都脱敏（BUG-134/137 回归）。

### 已知坑

- **模板按钮 id 是运行时注入的 `#zf22LoadTplBtn`**（mod-b74 注入），静态页里没有；旧用例里的 `#loadTplBtn` 会永远找不到。
- 导入「确认导入」必须测连点（400ms 内双点 → 双批次，BUG-053）；按钮即时禁用是验收点。
- 同模板重复导入要看回执 `skipped` 与内容是否堆砌（BUG-084：指纹曾不参与 append 决策，内容 ×3）。
- **「二次导入」是独立路径（BUG-258）**：首次导入全走 create 分支，重导入的节点行进 update 分支；旧版 update 分支不登记 tmp 映射 → `[关联]` 行 400 P0001「关联来源节点不存在：<NULL>」。用例必须真跑「导入 → 按批次撤销 → 再导入」三轮，断言第二次回 200 `updated:N`、关联落到**真实既有节点 id**、撤销后逐文件与基线一致（批268 实测 59/59 字节一致）。
- 导出是「阅读版」而非标准导入模板（BUG-086）：回灌断言以当前实际格式为准，关联丢失是已知历史模式。
- 导出脱敏只覆盖阅读版通道的历史（BUG-137）：`fn_export(placeholder:true)` 通道要单独验标题脱敏。
- 「按批次撤销」与「版本回滚」历史上是死按钮/假文案（BUG-007/008）：撤销类用例必须前后比对数据层键值（`customNodes`/`batches`/`nodeUpdates`），不许只看 toast。
- 备份验收按「五环」口径（payload 完整性/清单校验/恢复预览等，BUG-060）：假备份比没有备份更危险，定级从严。
- 导入未识别痕迹写入走 `fn_apply_import`，`newPending` 只存 text 无 source_id（DEV_HANDBOOK §四）。

### 历史缺陷模式

- **BUG-003（严重）**：自定义模板导入仍展示固定 OEE 预览，输入未被真实解析（R2 修复声明不成立，R5 实锤）。
- **BUG-004（一般）**：导出选整模块仍下载固定单节点阅读版文件。
- **BUG-007（严重）**：「按批次撤销」点击后数据层零变化（修复后复验口径：只删本批、手工节点保留、二次撤销拒 400）。
- **BUG-008（严重）**：版本历史无回滚、体积文案写死（修复后口径：字节随数据增长、列表字节=创建返回字节）。
- **BUG-052（一般）**：「复制给 AI 的模版指令」剪贴板拿不到内容，AI 整理稿链路入口断裂。
- **BUG-053（一般）**：确认导入未即时禁用，400ms 双点双批次。
- **BUG-060（严重）**：全量备份/包清单校验/恢复预览五环全不成立。
- **BUG-084（一般）**：同模板连续导入内容成倍堆砌、`skipped` 恒 0。
- **BUG-086（一般）**：导出回灌关联直接消失（`relationOps` 0）、`[位置说明]` 类型不可逆。
- **BUG-134（严重）/BUG-137（严重）**：敏感区块标题漏脱敏——导出包中标题原文出现（正文已屏蔽）；修复曾只覆盖阅读版通道，`fn_export` 通道漏网。

### 夹具与对账

- 导入夹具用自声明模板 + 探针节点编号（如 `ALPHA7731` 式），导入后按批次撤销清掉，对账 `v_batches`/`v_nodes` 行数与撤销后二次撤销被拒（400/P0001）。
- 导出用例不写库；备份用例按批次口令执行，测后核对 `versions` 行数与体积真值。

---

## 九、搜索

### 入口与路由

- 侧栏 `data-route="search"`；hash `#search`；渲染 `renderSearch`（app.js）+ mod-b77（高亮与定位）。
- 核心元素：`#mainSearchInput`、`#searchModuleFilter`（模块筛选）、`#searchPendingBtn`（只看待确认）、`#searchResults`、`#searchResultCount`、整理状态下拉。

### 核心测试路径

1. Given 已登录；When 打开 `#page-search`；Then 主搜索框、筛选控件、结果区与计数均存在。
2. Given 输入一个已知命中关键词；When 叠加模块筛选；Then 结果数与列表真实变化（BUG-005 回归：曾选模块后结果不变）。
3. Given 结果页；When 核对分组；Then 分组口径与需求一致（知识/项目/面试/资料是否独立成组，BUG-145 回归），空组显示 0。
4. Given 待确认/待补充状态的节点；When 用状态筛选；Then 每个状态档都有对应控件且可筛出（BUG-106/155 回归）。

### 已知坑

- **`#searchModuleFilter` 曾只填充选项、无读取逻辑**（BUG-042）：筛选控件必须「切了之后结果真的变」才算通过，存在性不算。
- `fn_search` 会命中资料正文：夹具留档原稿带全文时，「零残留」按区块口径核，不用搜索口径（DEV_HANDBOOK §四）。
- 平铺分支与分组分支的未归属条目口径曾不一致（BUG-045：平铺静默丢弃无计数）。
- 搜索页「只看待确认」是全局唯一状态筛选（BUG-106）；整理状态下拉是 index.html 静态选项，缺项要对照需求（BUG-155）。
- 模块改名后旧名仍命中（BUG-054）：搜索用例覆盖「改名前后各搜一次」。

### 历史缺陷模式

- **BUG-005（一般）**：模块组合筛选不生效，结果数与列表不变。
- **BUG-027（严重）**：`fn_search` 不索引模块名（改名前后均 0 命中）；无四组分组；标签未入索引（等 v3.4 SQL）。
- **BUG-042（轻微）**：模块筛选下拉空转——控件可用但无效，误导性 UI。
- **BUG-045（轻微）**：平铺分支静默丢未归属条目，与分组分支口径不一致。
- **BUG-106（一般）**：状态筛选只有一颗「只看待确认」，「待补充」无控件，掌握三档只在文案。
- **BUG-145（一般）**：分组实为「模块/知识节点/区块/项目·问答·关联说明·资料」，项目与面试并组。
- **BUG-155（一般）**：整理状态下拉缺「未整理」「待补充」（静态选项）。
- **BUG-054（一般）**（交叉引用，主条目在 M2）：改名后旧名搜索仍命中。

### 夹具与对账

- 搜索用例优先复用存量数据；如需夹具，建带唯一探针串的节点，测后删除并按区块口径验零残留。
- 对账：同一关键词测前后命中数一致（搜索本身不写库）；筛选类断言记录「筛选前数 / 筛选后数」成对值。

---

## 十、回收站

### 入口与路由

- 侧栏 `data-route="recycle"`（侧栏最后一项）；hash `#recycle`；渲染 `renderRecycle`（app.js）。
- 核心元素：回收站列表行 `.recycle-row`、「清空回收站」按钮（**冒烟只验存在，绝不点击**）。

### 核心测试路径

1. Given 已登录；When 打开 `#page-recycle`；Then 页面激活、列表区渲染（标题+行容器）。
2. Given 有软删节点；When 核对列表行；Then 每行带真实标题、模块名、删除时间与恢复入口。
3. Given 列表行；When 核对保留期显示；Then 「剩余 N 天」按 `deleted_at` 实算 30 天窗口，过期条目有「已过期」提示（BUG-026 回归）。

### 已知坑

- **侧栏布局会压住回收入口**：`.sidebar-bottom` sticky 高 137px，默认滚动位置下最后一项「回收站」可能被压（BUG-065）——打开回收站前先滚侧栏或用路由直达，判「入口可达」要排除布局遮挡因素。
- 跳转已删目标节点历史行为是静默 no-op（BUG-078）：五处来源（搜索/关联/快照等）跳已删节点的提示文案要逐条对验收条文。
- 「清空回收站」是高危不可逆按钮：任何自动化脚本不得点击；人工测试前单独审批。
- 删除语义：节点软删看 `nodes.deleted_at`；区块移动式删除看 `blocks_trash`（§一-4）。

### 历史缺陷模式

- **BUG-026（严重）**：保留期写死「剩余 28 天」从不计算，10 条全显 28 天；过期节点不提示（取证更正：列表本身能列出软删节点，「回收站为空」不成立）。
- **BUG-065（建议）**：侧栏底部常驻区块压住「回收站」项（1440×873 重叠 39px）。
- **BUG-078（一般）**：目标节点已删时 `if(n){…}` 无 else 静默 no-op；`zoJump` 路径提示文案与验收条文不一致（两套跳转两套口径）。
- **BUG-009（严重）**（交叉引用，主条目在 M2）：模块删除入口缺失曾导致「进回收站」路径无从产生——回收站用例依赖上游删除能力可用，测前先验上游。

### 夹具与对账

- 回收站夹具：软删一个带前缀的夹具节点产生，恢复验证后彻底清除。
- 对账：测前后 `v_nodes`（`deleted_at is null`）行数不变；回收站行数 ±0（夹具行产生→恢复→归零）。

---

## 十一、登录与安全（附加节，非九大模块）

### 历史缺陷模式

- **BUG-006（严重）**：错误口令仍进知识总览，访问保护可绕过。
- **BUG-013（一般）**：口令对象存 localStorage，`enabled` 改 false 刷新直进；`failures`/`lockUntil` 恒 0，失败延时未实现（BUG-006 仅部分修复）。
- **BUG-017（严重）**：重置验证码输入框 `maxlength=6` 截断 8 位码，截断值恰好通过旧长度校验带错 token 发 verify → 401 被误读为「码过期」。
- **BUG-019（严重）**：重置成功直接进入已登录态，跳过「用新密码重新登录」确认环节。
- **BUG-020（一般）**：新密码同旧密码报「需要 6 位密码」，文案与真实原因不符。
- **BUG-021（一般）**：错误口令暴露裸 HTTP 状态码（400/401/422），已修为统一友好文案。

### 测试要点

- 会话真伪判据：`localStorage['zf.session.v1'].access_token` 存在；**不得**以「进入了仪表盘」判登录成功——`index.html` 内联有一个 mock `#unlockBtn` 处理器（清空密码直接 navigate，不建会话）。app.js 的 document capture 派发器装载后真实 `doLogin` 才接管点击；自动化必须等 `ZF_API && ZF_MOD && #lockEmailInput` 就绪再点。
- 错误口令文案、同密码拦截、验证码长度边界是每批固定回归三条。

---

## 十二、冒烟脚本使用说明（`tests/smoke/smoke.cjs`；目录索引见 `tests/smoke/README.md`）

### 1. 它做什么

一条命令对线上站点跑 44 条只读检查：登录（4）→ 仪表盘（3）→ M1/M2 目录树（4）→ M3 节点详情（4）→ M5 快照窗口（6：页可达 / chips 五枚可读 / 恒等式 / 窗口口径 / 类型筛选文案与空态 / 切回复位）→ M7 面试库（4）→ M8 资料与收件箱（4）→ M9 导入导出（5）→ 搜索（5：含 BUG-061 的 `{items}` 桶断言）→ 回收站（3）→ 全局错误守卫（2：零未捕获异常 + RPC 非 2xx 白名单外为零）。批238 起 M5 与搜索桶已并入本门禁（原 37 项基线不回退，`tools/smoke_b234.cjs` 与 `tests/smoke/snapshot_window_count_check.cjs`（原 bug239.cjs）保留为专项深测）。登录/请求层超时兜底（BUG-257 批265）有独立专项 `tests/smoke/login_timeout_fallback_check.cjs`（原 bug257.cjs）：用请求拦截合成「永不响应 / 延迟 10s 回 504」验证 18s 超时兜底、lockError 与 busy 复位、ZF_TIMEOUT 未确认口径，真实登录回归在沙箱出口受限时记 BLOCKED 不计 FAIL。本目录每个脚本「测什么模块 / 只读还是写入 / 什么时候跑 / 失败看哪里」逐行登记在 `tests/smoke/README.md` 索引表，新人只看目录和该表即可。

- **只读纪律**：全部断言为存在性/渲染/激活态检查，不点击任何写按钮；唯一写副作用是 app 固有的 `openNode` 遥测（`node_open` 事件，与人类点击等价）。
- **失败即非零退出**：有任意 FAIL → `exit 1`，可直接挂批次门禁。

### 2. 怎么跑

```bash
node tests/smoke/smoke.cjs
```

- 依赖：仓库零依赖；脚本自动探测运行环境的 `puppeteer-core`/`puppeteer`，chromium 路径默认 `/usr/bin/chromium-browser`。
- 环境变量（均有默认值）：`SMOKE_BASE`（站点）、`SMOKE_EMAIL` / `SMOKE_PASSWORD`（测试账号）、`SMOKE_CHROME`（浏览器路径）。
- 慢网预算：登录解锁等待 660s、仪表盘 120s、各模块渲染 90s；整轮最坏 ~17 分钟，典型 6–10 分钟。**在会等待子进程的 shell 环境里用双 fork 守护方式后台运行**（沙箱 shell 会等所有子进程，`nohup`/`&` 不真分离）。

### 3. 怎么读输出

- 每条检查一行：`[PASS|FAIL] <模块>-<序号> <名称> | <失败时的证据摘要>`。
- 末尾三段：控制台 `console.error` 摘要（信息性，探针 404 会出现于此，不代表失败）、未捕获异常（`pageerror`，必须为空）、总结行 `SMOKE ALL PASS (N checks)` 或 `SMOKE FAILS: n/N`。
- FAIL 时的排查顺序：先看证据摘要里的选择器/计数 → 对照本手册该模块「已知坑」判是判据问题还是真缺陷 → 真缺陷进缺陷表，判据问题修脚本并注明批次。

### 4. RPC 白名单（ERRGUARD-2 的判据基础）

以下非 2xx 是**设计内的降级探测**（源码可溯），不是缺陷：

- 历史固有 3 项（DEV_HANDBOOK §8.3 干净基线实测）：`fn_node_bookmark_set:400`、`fn_link_delete:400`、`fn_type_keys:404`。
- 缺 SQL 降级探测 12 项（批233 订正后共 16 条目；批238 补 `fn_project_field_upsert:404`，批135 挂账）：<br>`fn_node_move/copy/merge`（mod-b91 probeAll，SQL #32）与 `fn_project_deliverable_upsert`（mod-m6x，SQL #30）**404/400 双收**——404=函数缺失 PGRST202、400=P0001 空参必填（函数已存在）；<br>`fn_project_blind_list:404`（mod-m6x，SQL 已落地后实测已转 200，条目留作回滚环境兜底）；`fn_block_copy:400`、`fn_block_relocate:400`（mod-it21）、`fn_block_source_set:400`（mod-it20）；`fn_tag_parent_set:400`（mod-b94）；`fn_version_retention_get:404`（mod-b103，SQL #35）；`fn_material_delete:404`（mod-b112；**BUG-267 已断为二参签名问题**，非「批次111 契约未交付」，探针与修法见 M8 已知坑）；`fn_project_field_upsert:404`（api.js `projectFieldUpsert`，批135 待办挂账，批238 补入）。<br>**判码口径（批233 实证）**：未登录 anon 调这 4 个既有函数返回 `401 42501 permission denied for function <fn>`，调不存在函数返回 `404 PGRST202 Could not find the function …`——即 400 只会出现在「函数存在且被自身参数校验拒」的场景，与前端加载时序无关。

**白名单外的任何非 2xx 都是新线索**，必须查源码定位后二选一：确属新降级探测 → 带源码出处扩白名单；否则按缺陷流程上报。

### 5. 新批次如何复用

1. 批次开工：直接跑一轮取基线（全 PASS 才可开工；带 FAIL 开工须先分清存量/新增）。
2. 批次收工：同命令再跑一轮，作为推送门禁之一。
3. 新增模块/补丁带新探针：按 §十二-4 流程核白名单；新增「页面能开/区块渲染/按钮存在」级检查直接仿照现有 `check(mod, id, name, cond, detail)` 追加。
4. 站点改版冻结页结构（如运行时壳变化）：修选择器并在本节登记，保持脚本与手册同步。
5. 判「零异常」永远用基线白名单比对，不得裸断「网络请求全部 2xx」（DEV_HANDBOOK §8.2-4）。
6. 新增/改名脚本：文件名写「测什么」（缺陷号只作溯源，不进文件名），头部补 3 行统一信息块（`[测什么]` / `[只读吗]｜[什么时候跑]` / `[失败看哪里]`），并在 `tests/smoke/README.md` 索引表登记一行；含真实写入的脚本放 `tests/interactive/`，不得混入只读目录。

---

## 十三、测试风险分级口径

### 1. 分级定义（与缺陷表严重程度枚举对齐）

| 级 | 定义 | 处置 |
|---|---|---|
| 核心路径 | 登录/会话、boot 全量装载、每模块首屏渲染、写主流程（建/编/删/导入/导出/恢复）、数据一致性 | **每批全测**，冒烟脚本兜底 + 人工写路径对账 |
| 高频边缘 | 模块内非主流程但用户常达：改名/排序/筛选/分组/页签切换/深链/重载行为 | **触碰该模块的批次全测**，其余批次抽验 |
| 低频边缘 | 缺 SQL 降级分支、日期 picker 穿透、双点击竞态、慢网时序、布局遮挡 | **抽验**：相关批次改到对应文件才测 |
| 体验建议 | 文案一致性、反馈口径、空态承诺 | 按需，发现即记，不阻塞批次 |

### 2. 定级硬规则（从历史缺陷提炼）

- **静默数据丢失 ≥ 严重**：保存/导入/删除「提示成功或未提示但数据未落/丢失」一律不低于严重（BUG-012/037/076/142 模式）。
- **假控件/死按钮 ≥ 一般**：界面承诺了动作但无 handler/无实现（BUG-069/007/120 模式）；文案点名的入口不存在按同档（BUG-113）。
- **安全旁路 = 致命或严重**：会话/口令/脱敏泄漏（BUG-006/013/134/137 模式）；脱敏漏标题与漏正文同档。
- **「已修复」声明必须实测回归**：本库有两例修复声明不成立（BUG-002/003 的 R2 声明被 R5 推翻），复验结论只认本轮实测。
- **致命仅留给「用户可见的核心数据整块不可见」**：如 BUG-119（分组结构在、内容全体隐形）。

### 3. 批次覆盖决策

- 批次 diff 触碰 `app/<mod>.js`：该 mod 对应模块降为「核心路径」待遇全测。
- 批次只动文档/测试资产：跑冒烟一轮即可，不做写路径人工测。
- 任何批次的推送门禁：冒烟全 PASS + 冻结文件指纹未变（`index.html` sha256）+ 远端 HEAD 指纹核对（`curl --compressed` 取字节比 sha256，代理会截断大响应，按字节数判断必误判——DEV_HANDBOOK §四）。

---

## 十四、测试常见问题速查（批次238 补录 · 2026-12-14）

五条都对应「断言看着通过、实际没验住」的坑，按「现象→正确口径→失败判据」写，设计用例时直接照抄（第 5 条批次264 补录 · 2026-12-14）。

第 11~14 条为批次372 补录（2026-12-18），来源=批361 / 批363 / 批367 的 QA 实测记录与总调度当日变更清单；这四条**未在本批复跑线上复现**（知识管理批只做文档增量），证据状态见文末「数据风险与置信度说明」。

第 17 条为批次387 补录（2026-12-19）：登记批384 自测脚本（原名 `smoke_b384.cjs`）按目录约定入库到 `tests/interactive/`，并写明双模式跑法与判据；本批只做资产入库与文档补录，脚本 21 项断言的红绿结论取自批384 实测，**本批未复跑线上**。

### 1. `v_nodes.title` 服务端过滤静默失效——先拉全量，再客户端过滤断言

- **现象**：对 `v_nodes` 发 `?title=eq./like./in.` 请求，HTTP 200、无 error，但返回的是**整张节点表**。前端若把「服务端已筛过」当正确性前提，用例必假绿。
- **正确口径**：夹具与断言都先取全量（`api.nodes()` 或等效 `GET /v_nodes?order=...`），再在测试侧按同一条件 `filter`，断言命中集合的 id 与预期逐条相等；**不要**直接用服务端筛选结果断言条数。
- **失败判据**：请求条件带 `title` 但返回行数等于全表行数 → 判定「过滤未生效」，用例记 FAIL 而不是 PASS。删除类用例另加一条：执行前必须打出命中数与 id 列表（`hit=N ids=[...]`），与预期不符即中止（批124 曾因此误删 25 节点，`fn_node_restore` 恢复 21/21，余 4 无快照）。

### 2. 快照窗口「满 50」的对账口径

- **口径**：窗口上限 `WIN_CAP = 50`，界面 chips 恒等式为 **`全部 = 手动 + 自动 + 里程碑 + 其他`，且 chip「全部」计数 = 列表卡片数**（批240 实测恒等式，非估算）。
- **正确做法**：读 `#zfB103Bar .zfB103-chip` 四个 kind 的计数与「全部」，同时数 `#snapshotList .snapshot-card`（**排除 `data-zf-tpl` 模板行**），三者必须闭合：`all === manual+auto+mile+other` 且 `cards === all`。满窗时 `#zfB103Win` 文案出现「本窗口」、「共 N 条」只在未满窗时成立，**不要用「共 N 条」断言已满窗**。
- **失败判据**：任一 chip 缺失、`all ≠` 分项之和、`cards ≠ all`，或满窗仍显示「共 N 条」——任一成立即 FAIL，不要只断言「列表非空」。

### 3. 面试问答搜索的桶断言——`ivSearch` 返回 `{items}` 不是数组

- **口径**：`api.ivSearch(q)` 走 `fn_interview_search`，返回 jsonb **对象** `{items,total,limit,offset}`；摘要字段是 `qitem.snippet`，**没有 `answer` 字段**（BUG-061 根因：按数组取 `iv.length` 恒为 undefined，桶恒空）。
- **正确做法**：断言 `Array.isArray(iv.items)`，再断言 `iv.items.length > 0` 且每条含 `snippet`；界面侧数 `#page-search` 下 `.zf-search-group` 中「面试问答」组的 `.zf-sg-count` 与 `iv.items.length` 一致。
- **失败判据**：`iv.items` 非数组（是数组本体或 undefined）→ FAIL；组内条数与 RPC 条数不等 → FAIL；用 `answer` 字段取摘要 → 用例本身错，需改写。

### 4. BUG-241 删除场景的窗口回填缺口——tombstones 计入 `p_limit` 阶梯

- **现象**：删除一条快照后，窗口显示条数比预期少 1（明明还有更早的手动快照没上来）。根因是 `api.versions()` 用 `p_limit = n + 1 + t`（t = 墓碑数）再 `slice(0,n)`：**软删的 tombstone 占用了 limit 配额**，阶梯按 n 递推时补不满，出现「窗口未满但无更多」。
- **正确做法**：测删除场景必须走「测前基线 → 删 1 → 重拉」三段，断言删除后 `cards === min(50, 存量-1)` 且 chips 各项与基线差 1（对应 kind），并检查 `#zfB103Win` 是否误报满窗；批量删（≥2 条）时按 tombstone 数重算期望值，不要沿用单删公式。
- **失败判据**：`cards` 比期望少 1 及以上、或「加载更多」按钮存在但点击后无新增 → 记为 BUG-241 同族缺口，附 tombstone 数与当次 `p_limit`。

### 5. BUG-250/251 加载期误导空态——加载窗内三处占位才判「加载中」，禁以 0/—/空态文案判无数据

- **现象**：快照页 reload 后数据未就绪的加载窗内，列表显示「尚无快照」、chips 显示「全部 0」、分布显示「—」，像真空库——QA 曾据此误判「快照全丢」（BUG-250/251，批256 修复，commit 3f2cf94）。修复后 mod-b256 在数据未就绪（`D.stats == null` 且无真实卡片）且快照页在场时挂 `zfb256-loading`：列表换「正在加载快照…」占位、b103 chips/窗口提示整排隐藏换「快照加载中…」、分布数字/进度条隐藏换「加载中…」；就绪即摘类让位，真空库才恢复原生空态。
- **正确做法**：快照页 reload 后先在加载窗内看三处占位——列表、chips、分布必须同现「加载中」口径（页面带 `zfb256-loading` 类）；等该类摘除后再按速查 2 的恒等式对账。**禁**在加载窗内以「尚无快照 / 全部 0 / —」判定无数据；判真空库的唯一时机是 `zfb256-loading` 已摘除之后。
- **失败判据**：加载窗内（`zfb256-loading` 在场）任一处提前露出原生空态文案或 0/— → 记 BUG-250/251 同族 FAIL；`zfb256-loading` 摘除后恒等式不闭合按速查 2 判。就绪判据同 b205 `baseLoaded`。

---

### 6. 挂载大类面板「已分组」判定——查 DOM 实况，且必须用冷启动路径复现（BUG-264）

- **现象**：挂载面板（M8-F13）关闭再打开，分组标题行不渲染、条目退回平铺；刷新整页后首次打开也可能直接没有分组行。间歇性：3 次打开复现 2 次。
- **正确口径**：守卫只认 DOM 实况——`.zf-b272-ghead` 在位**且**所有 `.zf-ext-row` 都包在 `.zf-b272-group` 里，才算「已分组」；只比对数据签名（`sig` + `data-b272-grouped='1'`）不算。
- **失败判据**：用「数据未变的冷启动路径」（boot → 打开面板，零上传/零删除）判红绿；走操作路径时数据变更会换 sig 绕过坏守卫，观察不到缺陷。红控基线必须取修复前的 commit。

### 7. 合并弹窗的「自动选中」与冲突文案主体——禁选项不带 selected 就会被浏览器替你选（BUG-262/263）

- **现象**：合并弹窗保留方（keep）的第 0 个选项是 `<option value="" disabled>` 但没有 `selected`，浏览器自动选中第一条**可用**选项 → 用户没动下拉、直接点确定就把节点合进了第一个候选（首轮实测把 B149源 合进 B149待连接宿主、4 类资产全部过户）。
- **正确口径**：占位项必须 `disabled + selected`；合并方向摘要（`paintMergeSummary`）里的主体必须是「被合并方」，冲突 toast 的 `rev` 取自 source（BUG-263 曾把主体写成「保留方已被他人修改」，而保留方零写入）。
- **失败判据**：打开弹窗后**先读下拉当前值**（应为空占位），再点确定；未动下拉即执行成功 = FAIL。冲突场景断言 toast 主体与被合并方一致，且关闭再打开后选择（`S.mergeKeep`）仍保留。

### 8. 复制预检「三态」——空参 400 只说明函数在，不代表写路径可用（BUG-266）

- **口径**：`fn_node_copy` 是 5 参 `(p_node, p_target_parent, p_mode, p_renames, p_dry_run)`，**函数体内无 `p_expect_rev`**；旧前端多传第 6 参 → 404 PGRST202。三种探测必须分开打：五参全 null → 400 P0001「p_node 必填」（函数在）；真实节点 `p_dry_run=true` → SQL #46 执行前必为 **400 21000「DELETE requires a WHERE clause」**（关闸态），执行后应为 200 计划；6 参 → 404。
- **正确做法**：开复制弹窗后断言 `ZF_B91.state.probe.copy === true` **且** `probeWhy.copy === 'ready'`，并且真的拿到 dry-run 计划；只看「没有 404」就点确定，是把「假就绪」当就绪。
- **失败判据**：`{}` 空对象探测回 404 被判「缺 SQL」、或真实节点预检 400 21000 被判「函数不存在」——两者都是判据错误；写库后落点数为 0 才是真 FAIL。

### 9. 同模板二次导入——`[关联]` 行不许 400「关联来源节点不存在」（BUG-258）

- **口径**：tmp 是导入计划跨段寻址的唯一键；create 分支登记、update 分支也必须用 `targetId` 回登（SQL #45，4.26→4.27 已执行）。重导入的节点行是 `mode='update'`，它不新建节点，所以关联段只能靠回登的映射反查既有节点。
- **正确做法**：三轮走完 create → update → undo：首轮 200 全新建；第二轮 200 `updated:N`、`created:0`；撤销后 `v_nodes` / `v_blocks` 与基线逐项一致（含关联三元组）。
- **失败判据**：第二轮出现 400 P0001「关联来源节点不存在」= SQL #45 未执行或函数体被回滚；`updated` 为 0 但回执称成功 = 判据假绿。关联落到**新建占位**而不是既有节点 id，同样 FAIL。

### 10. 加载期窗口的三层判据——占位 / 慢提示 / 挂起横幅，阈值不可当「挂起」结论（BUG-250/251/256/265/269）

- **三层各管一段**：快照页 `zfb256-loading` 占位（BUG-250/251）→ 占位注入后 10s 换副文案「网络较慢或服务暂不可用」（BUG-256，hook `ZF_B256_SLOW_MS`）→ 模块加载器 30s 未到齐报 `console.error` + 页顶 `#zfModSlowBanner`（BUG-265，hook `ZF_MOD_SLOW_MS`）。
- **正确做法**：三层都用 hook 把阈值压到 3s 内取证，断言「占位 → 副文案 → 横幅」各自出现与退场；**判真挂起必须扣住单个模块请求（HOLD 不响应）**，不能靠「等过 30s 没到齐」——冷启动实测 25.2s / 38.9s，后者本就越线（BUG-269 已判为阈值校准问题、决策暂缓，不改默认值）。
- **失败判据**：加载窗内提前露出原生空态（「尚无快照」/「全部 0」/「—」）= BUG-250/251 回归；横幅计数当实时进度用（「49/51」而 done=4）= 判据错误；用默认 30s 越线直接记「挂起」= 假红。

### 11. 合并弹窗 0×0 卡点——先按真实 UI 链路绕开，再判功能（批372 补录 · 2026-12-18，批361 实测）

- **现象**：合并流程自动化里停在「弹窗渲染盒 0×0 / 点确定无反应」，看着像合并不可用；实为弹窗未真正浮出（没被激活或被上层遮住），而元素存在性断言对 0×0 元素**恒过**，脚本一路绿或一路假红。
- **正确口径**：①先按**真实 UI 链路**把合并弹窗走到台前（模块 / 节点操作入口 → 合并 → 按真实坐标点确定），把 0×0 卡点绕过去——**卡点本身不是功能结论**；②进入后先过 DEV 手册 §10.4 四项判据（computed display / visibility / opacity、rect 宽高 > 0、`elementFromPoint` 命中弹窗本体与层内首控件），再点；③结果断言放数据侧：被合并方节点消失 / 资产（区块、关联）过户到保留方 / `relations` 行变化。
- **失败判据**：只凭「按钮或弹窗 rect 0×0」判「合并入口缺失」= 判据错误（属 UI 假 FAIL，同族见 DEV 手册 §9 第 20 条与 §10.4）；点了确定但库内零变化，才是真 FAIL。

### 12. 回收站对账口径——`API.trashNodes` 全量取，`v_nodes` 过滤双核（批372 补录 · 2026-12-18，批363 实测）

- **现象**：按「分页 / 窗口」假设取回收站行，条数总对不上；想用 `v_nodes?title=eq.…` 精确捞夹具行，返回的却是整表。
- **正确口径**：①`API.trashNodes` 一次返回**全量、没有 limit 参数**——对账一律与「全量集合」比，不得假设分页或窗口；②`v_nodes` 的 `title` 服务端过滤**静默失效**（同速查 1 与 DEV 手册 §10.1），因此**客户端 filter 必须保留**，形成「服务端结果 + 客户端结果」双核，两口径不等即判「过滤未生效」，**不得拿服务端条数下结论**；③回收站行与 `v_nodes`（`deleted_at is null`）分开对账，别把两套口径混成一条断言。
- **失败判据**：删掉客户端 filter、只信服务端筛选结果 → 用例本身错；全量集合比对差 1 行以上且已排除夹具前缀 → 先按墓碑 / 软删口径排查（速查 2、4），再判差距。

### 13. 「更多节点操作」是假按钮——单节点删除的唯一真实 UI 链路=模块删除（批372 补录 · 2026-12-18，批367 实测）

- **现象**：节点行上的「更多节点操作」点下去有提示（`data-toast`），但**没有任何真实动作**——它是占位假按钮，与 DEV 手册 §9 第 23 条「跳转按钮 data-toast 占位未接线」同族（这一例连跳转都没有）。
- **正确口径**：①判「按钮可用」只看行为（路由变了 / RPC 发了 / 库行变了），只捕获到一条 toast 一律记「未接线」（先 `grep` 该按钮是否只有 `data-toast`）；②**单节点删除的唯一真实 UI 链路 = 模块删除**——节点行自身没有可用的删除入口；要删单节点，要么走模块层删除（连带删该模块节点，需先确认再动手），要么走 `fn_node_trash` 实测路径并在用例里注明「非 UI 链路」；③夹具优先用 `QA-` 前缀模块整模块删除，删后回读 `v_nodes`（`deleted_at is null`）基线。
- **失败判据**：拿「更多节点操作」菜单点删除当唯一链路去验节点删除 = 用例不成立（必假红或假绿）；把 toast 当成功证据 = 判据错误。

### 14. M4-F11 既有关系编辑弹窗入口未定位（`editEntryMissing` · 遗留待补验）

- **状态**：批372 汇总时点（2026-12-18），批361 记录 `editEntryMissing`——M4-F11「既有关系编辑」的**弹窗入口没定位到**：b236 族链路里的编辑弹窗（`#zfRelEditModal`）与关系行编辑触发（`[data-zf-rel-edit]`）在源码/文档里都有，但「从界面哪个入口进入编辑既有关系」这条路径尚未走通取证。**这是补验缺口，不是缺陷结论。**
- **正确口径**：①**不得据「找不到入口」直接判功能缺失**——先按 DEV 手册 §9 第 24 条（编辑入口寄生于可缺失区块）与第 25 条（空态专属入口假可用）排除「入口只在别的形态下出现」，再排除前置条件「库内本来没有既有关系时，编辑入口本就不该出现」；②补验顺序：先造一条既有关系 → 逐个候选入口（关联枢纽编辑钮 / 关系行悬停 / 详情页）真实坐标点开 → 断言弹窗 `hidden` 由 true 翻 false + 改动真的落库；③结论要么给出可复现的入口锚，要么如实记「入口未定位 · 待补验」。
- **失败判据**：把「入口未定位」写成「功能缺失 / 缺陷」= 事实越界；把 `[data-zf-rel-edit]` 元素存在当成「编辑入口可用」= 只验了元素存在、没验可达（同族口径见 DEV 手册 §9 第 26 条：弹层验收必须看弹层自身显隐翻转）。

### 15. OBS-234 关联页口径——v_relations 只暴露 node↔node 子集是设计口径，不是缺陷（批366 补录 · 2026-12-18，用户拍板选A）

- **现象**：关联页（M4）看到的关系条数远少于 relations 基表行数；材料↔节点的归属在关联页完全看不到。
- **正确口径**：①这是**设计口径**——关联页=节点间关系总账，材料血缘看资料库血缘面板（DEV_HANDBOOK「批次366 新增锚」有完整定论）；②实测（2026-12-18 REST）：relations 基表 22 行（12 行 invalidated_at 置位），v_relations 3 行 = 「未失效 且 双端点均在 v_nodes 现役集」的子集，7 条被排除行的端点全部 MISSING 于 v_nodes——视图过滤行为符合口径，不得按「基表 22 行 vs 页面 3 行」判数据丢失；③材料↔节点归属由 material_links 基表承载（authenticated 42501 未授权），经 v_material_links / v_node_materials 两视图暴露，验材料血缘去资料库血缘面板，不在关联页找。
- **失败判据**：拿基表行数对账关联页条数 → 口径错（基表含失效行+端点不在现役集的行）；在关联页断言材料↔节点归属可见 → 用例本身错（该信息在资料库血缘面板）。

### 16. 签名 URL 打开私有 HTML 显示源码——平台改写 text/plain 是固有行为，正确渲染口径=blob 通道（BUG-306 · 批377 补录 · 2026-12-18）

- **现象**：登录态打开私有 HTML 素材（签名 URL 直开），浏览器显示整页 HTML 源码而非渲染页。
- **判读**：①这**不是应用 bug，也不是签名/权限失败**——是 Supabase 平台对共享域名 Storage 的固有改写：签名 URL 响应被强制 `content-type: text/plain` + `x-content-type-options: nosniff` + CSP `default-src 'none'; sandbox`（官方 changelog 2024-10-02，防存储型 XSS/钓鱼），任何 text/html 都按纯文本呈现；②取证命令：对签名 URL 跑 `curl -sS -D - -o /dev/null <signedURL>`，看到上述三头即坐实平台行为；字节数与源文件一致（six-sigma-ch1.html=1,390,728B）说明取件鉴权与字节完整性无问题，**只是渲染呈现降级**。
- **正确渲染口径（批377 修复后）**：openPrivatePath 签名成功后**同页 fetch 签名 URL 取字节**（响应带 `access-control-allow-origin:*`，跨域可读）→ `new Blob([bytes],{type:'text/html'})` → `URL.createObjectURL` → 新标签打开 blob URL（60s 延迟 revoke）。验证 blob 通道是否生效：新标签地址栏应为 `blob:<站点源>/<uuid>`、页面 title 非空且有结构元素；若仍显示源码或地址栏是 `*.supabase.co` 直链 → 渲染通道未生效（回退或旧版）。
- **失败判据**：把「显示源码」判成签名失败/权限缺陷 → 方向错（鉴权链是好的）；断言「签名 URL 直接渲染出页面」→ 与平台固有行为冲突，用例本身错；拿 blob 页 outerHTML 长度对账字节数 → 口径错（序列化后长度≠源字节，字节对账走 `ZF_B368.lastBlob().bytes`）。

### 17. 恢复后零等待再删的版本对齐 + 资料库来源条统计——双模式脚本口径（批387 补录 · 2026-12-19，资产 `tests/interactive/restore_retrash_and_source_bar_check.cjs`）

- **资产与跑法**：`FIX_ROOT=<仓库根> node tests/interactive/restore_retrash_and_source_bar_check.cjs fix`（修复树，期望 21 项全绿）；`PRE_ROOT=<修复前树> node tests/interactive/restore_retrash_and_source_bar_check.cjs pre`（红控基线，期望 BUG-268 字面复现红 + BUG-289 无来源条红）。脚本真实写库（节点×3 / 资料×2，测后软删节点、解绑+删除资料并回读零残留），故归 `tests/interactive/`，**不入只读冒烟目录**（`tests/smoke/README.md`「已移出本目录的写入型脚本」表已登记）；原名 `smoke_b384.cjs`，批387 入库时按命名约定改名，脚本逻辑零改动。
- **BUG-268 口径**：修法是 `RESYNC_AFTER` 旁路表——恢复成功后单点 resync + `extLoad(true)` 全量对齐，`REV_TABLE` **不含** `fn_node_restore`、`p_expect_rev` 不得注入（注入即 PGRST202）。判绿看三段：恢复返回体零变化（`restored=2` + `revivedRelations` 字段在）→ 恢复后父子缓存 rev 与 REST 真值一致 → 零等待立即再删同一节点一次成功。只验「恢复成功」不算验住。
- **BUG-289 口径**：来源条 `#zfB384SrcBar` 拆分统计必须与 REST 真值闭合（已拆解 N = 人工 X + 附件同步 Y），自动同步卡带 `.zf384-src` 标记、人工卡不带；来源筛选三态（附件同步 / 人工资料 / 全部）DOM 显隐正确，且与 b364 标签条同屏并存（两过滤层不互相顶掉）。
- **失败判据**：fix 模式出现 rev-conflict 文案「该内容已被另一处修改」= 修复失效；pre 模式复现不出该红、或 BUG-289 侧无来源条红 = 红控基线不可靠（用例本身没验住）；来源条计数与 REST 真值不等、自动同步卡缺 `.zf384-src` = BUG-289 回归。

## 十五、慢网就绪窗复验方法论（批次293 实测口径 · 2026-12-15）

适用：BUG-271 家族（数据未就绪窗口内打开节点报错 / 守卫空转）、以及任何「慢网 + 立即操作」类缺陷。

### 1. 节流怎么加（request interception）

- **只延迟 supabase.co 数据域，延迟 4~7s**；脚本域（`mumu-work.github.io`）**不延迟**。理由：BUG-271 的真窗口是**数据未就绪**（`loadAll` 未跑完），模块脚本只是同窗伴影；若把脚本也延迟，会同时命中 BUG-265 的挂起横幅，两条口径串味。
- 延迟对象取全量拉取类（如 `v_nodes` 的 `select=*`）；`select=id&limit=1` 这类 schema 探测可不延迟，保证 boot 能走到 loadAll。
- 延迟值与实测慢网一致（单模块/单请求 4~6s），不要写 30s+——那会跨进挂起横幅阈值，判定被另一条缺陷污染。

### 2. 刷新后立即操作——三条入口都要打

| 入口 | 操作路径 | 预期 |
|-|-|-|
| 树点击 | 刷新后立刻点左侧 `.tree-node[data-node-id]`（**真实坐标点击，先量计算样式+渲染高度+视口内盒**，禁 `evaluate` 直调代替） | 零 `TypeError: Cannot read properties of undefined (reading 'filter')`；出降级 toast「仍在加载」；入队计数 ≥1 |
| 控制台 openNode | 刷新后立刻 `await ZF_API.openNode(<id>)` | 不抛异常、调用被入队而非执行；返回后 `queued` 计数 +1 |
| 命令面板 | Ctrl+K → 搜关键词（服务端返回即可，不必等 loadAll）→ 点结果项 | 面板层不报错；同上入队与降级提示 |

三条入口是**三条独立路径**（面板走 `API.search`、树走捕获阶段点击拦截、控制台直调），只打一条不能判「守卫已覆盖」。

### 3. 收敛与重放

- 守卫等待窗 = **500ms × 120 次（约 60s）**；复验时按该窗口判「仍在等待」，窗口内未收敛不判卡死。
- 数据到位后应**自动重放**：`nodeId` 落在所点节点、出「已打开」提示、队列清空；此时再点一次树节点应直通（不再入队）。
- 去掉节流后重跑同路径：行为不回归、零 toast、零横幅。

### 4. 三条慢提示别混判（阈值 + 触发域都不同）

| 现象 | 触发域 | 阈值 | 语义 |
|-|-|-|-|
| 页顶黄条「页面模块加载缓慢（N/M 个模块未就绪）」 | 脚本下载挂起 | 30s（`ZF_MOD_SLOW_MS` 可缩短） | 脚本没到齐，可刷新重试 |
| toast「仍在加载」+ 入队 | 数据域慢 | 进入窗口即提示 | 数据没就绪，等它到位会自动打开 |
| 占位副文案（「网络较慢或服务暂不可用，可稍后刷新重试」） | 快照加载慢 | 8~12s | 快照慢，不谎称空库 |

混判的典型后果：把正常慢加载报成「挂起」，或把挂起横幅当成 BUG-271 已修复的证据。

### 5. 夹具与残留

本类复验原则上只用既有节点、不造数据；若必须造，走 UI 建节点 → 复验后 UI 删除入回收站，收尾回读 `v_nodes` 计数归零，零 JS 异常。

## 附、测试点快速定位表（镜像 DEV_HANDBOOK 附A，测试视角）

| 模块 | 入口选择器 | 可观测探针/状态 | 主体文件 |
|---|---|---|---|
| 仪表盘 | `#page-dashboard`、`#heroDonePct` | `ZF_MOD.api.D.modules` | app.js `renderDashboard` |
| 目录树 | `#page-module`、`.directory-row` | `ZF_MOD.api.D`；节点行「更多节点操作」是 `data-toast` **假按钮**（批367），单节点删除唯一真实 UI 链路=模块删除（速查 13） | app.js `renderModule` |
| 节点详情 | `#page-knowledge`、`.block-content[data-block-id]` | `ZF_B91.state`（拖拽/复制/合并闸门） | app.js `openNode`、mod-b91 |
| 项目库 | `#page-projects`、`#zfM6Rows .zf-m6-row` | `window.ZF_M6` | mod-project、mod-m6x |
| 面试库 | `#page-interviews`、`#interviewMain` | `ZF_M7._state`、`ZF_B133.probe()`、`ZF_B131.state`、`ZF_B134.state`（**ZO_M7 闭包不可达**） | app.js M7 段、mod-b121/127/131/133/134 |
| 收件箱/资料 | `#page-inbox`、`#resourceView` | `#inboxBigCount` | app.js `renderInbox`、mod-b76/b86 |
| 导入导出 | `#page-import`、`#page-data`、`#zf22LoadTplBtn` | `#importBatchList` 回执 | app.js、mod-b74/b84/b113 |
| 搜索 | `#page-search`、`#mainSearchInput` | `#searchResultCount` | app.js `renderSearch`、mod-b77 |
| 快照窗口（M5） | `#page-snapshots`、`#zfB103Bar .zfB103-chip`、`#snapshotList .snapshot-card` | `ZF_B103.state`（`winLoaded`/`kindFilter`/`rule`）、`#zfB103Win`、`#zfB103Hint` | app.js `renderSnapshots`、mod-b103 `applyKindFilter`/`renderWinHint` |
| 收件箱撤回 | `#zfB76Ledger`、`#zfB76LedgerList .zf-b76-lg-row`、`[data-b76-act="undo"]` | 撤回后 badge「已撤回」；`v_events?object_type=eq.pending` 对账 | mod-b76 `ensureLedger`/`renderLedger` |
| 搜索·面试问答桶 | `#page-search`、`.zf-search-group`（`.zf-sg-name`/`.zf-sg-count`） | `api.ivSearch()` 返回 `{items,total,limit,offset}` | app.js `renderSearch` 合并分支、mod-b77、RPC `fn_interview_search` |
| 挂载大类面板（M8-F13） | `#zfExtRows`、`.zf-b272-ghead`、`.zf-b272-group`、`.zf-ext-row` | `ZF_B272={version,cats,collapsed,state,populate}`；分组守卫 `domGrouped` 结果 | mod-b272 `regroup`/`populateDetail`/`domGrouped`；app.js 批次十二段（`var EXT_KEY = 'zf.mounts.v1'`） |
| 挂载面板 · 云端链接清单（M8-F13 增强②，批355b） | 挂载 HTML 面板内「云端链接清单」区块（`#zfB355Wra` 前缀元素）、`#zfExtCount` 计数条 | 建/改/删链接（名称/链接/描述/分类）后回读列表行与计数同步变化；已知陷阱：BUG-298 删空后计数文案不回落（整页重载才恢复）、BUG-299 登录后提示文案残留（批356 修复中），均展示层不影响数据；本地文件挂载存 IndexedDB（`zf.mounts.v1`）跨浏览器不可见属正常口径，勿当缺陷 | mod-b355（`srvList`/`srvCreate`/`srvUpdate`/`srvRemove`/`updateCounts`/`syncAuthHint`）；服务端 mount_links 表（SQL #49，4.30→4.31，TR-1006） |
| 合并 / 复制（节点树） | 合并弹窗（`mergeTargetOptions`/`paintMergeSummary`/`doMerge`）、复制弹窗 `openCopyModal` | `ZF_B91.state.probe` 与 `probeWhy`（move/copy/merge：ready/missing/signature/db）；合并侧 `S.mergeKeep`；**0×0 卡点按速查 11 先走真实 UI 链路，禁据 rect 判「入口缺失」** | mod-b91 `doMerge`（grep `zfConflict`）、`liveCopyProbe`；SQL #46 未执行前 copy 预检=400 21000 |
| 关联枢纽（M4） | 关系行编辑触发 `[data-zf-rel-edit]`、编辑弹窗 `#zfRelEditModal`（b236 族已知锚，DEV §8 关联枢纽条） | `editEntryMissing`：M4-F11「既有关系编辑」**入口未定位 · 待补验**（批361，判据见速查 14；不得据此判功能缺失） | it14（`editing` 闭包 + `lastEditRelId` 捕获）、mod-core `U.openModal`（弹层提层）、app.js `GROUP_OF` |
| 模板导入（含二次导入） | `#page-import`、`#importText`、`#parseImportBtn`、`#zf22LoadTplBtn`、`#importBatchList` 回执 | 回执 `updated`/`skipped`/`created`；`v_batches.receipt` | app.js 渲染、mod-b74（模板按钮运行时注入）、mod-b84 `rebuildPlan`；SQL 侧 `fn_apply_import`（update 分支 tmp 映射） |
| 加载期与启动窗 | `#page-snapshots` 三处占位、页顶 `#zfModSlowBanner`、`#commandModal`/`#commandInput` | `ZF_B256.state`（paintedAt/slowShown）、`MF.ready`、横幅存在性；启动窗内 `.modal-backdrop` hidden 采样 | mod-b256；app.js `loadMods`/`bootNavKeepModals` |
| 回收站 | `#page-recycle`、`.recycle-row` | 对账走 `API.trashNodes`（**全量返回、无 limit 参数**）与 `v_nodes` 分开比；`v_nodes` 的 `title` 服务端过滤静默失效 → **客户端 filter 必须保留（双核）**（速查 12）；已知 BUG-303：`index.html` 硬编码 3 条原型演示行 + 启动空窗静态快照（修复批370 在途，判据=未就绪态只许加载占位 / DEV §9 第 37 条） | app.js `renderRecycle` |
| 弹窗守卫 | `.modal-backdrop`、`.zfmod-backdrop` | `ZF_B134X.guardOn`/`delegated`、`U.pickerArmed`、`U.pickerBackdropGuard`(b138 起拦截在 core，早期窗口探针) | mod-core、mod-b134x |

## 数据风险与置信度说明（批次372 补录 · 2026-12-18）

本手册原有条目的证据状态沿用各自条内标注；下表只记批次372 新增 / 改动内容的证据状态。凡标「待核验」的，不得单独当作能力判断或缺陷结论的依据。

| 场景/主张 | 事实状态 | 数据风险与限制 | 置信度 | 核验方式 |
|-|-|-|-|-|
| 速查 11：合并弹窗 0×0 卡点按真实 UI 链路绕开再判功能 | 待核验事实（口径来自批361 QA 实测记录） | 本批（知识管理批）只做文档增量，未复跑线上复现；「真实 UI 链路」的具体点击序列以批361 记录与当次脚本为准，本手册未逐行复核脚本源码 | 中 | 批361 QA 实测记录（派单清单 2026-12-18）；交叉引用 DEV_HANDBOOK §10.4 四项判据 |
| 速查 12：`API.trashNodes` 全量无 limit、`v_nodes.title` 过滤须客户端双核 | 已核验事实（条款级）/ 待核验事实（当次行数） | 「全量无 limit」取自批363 QA 对账口径与 DEV 手册 `blockTrashList` 词条；具体行数随时点漂移，本手册不抄任何行数 | 中高 | 派单清单 2026-12-18；DEV_HANDBOOK §10.1（视图列过滤静默失效）与附B `blockTrashList` 词条 |
| 速查 13：「更多节点操作」为 `data-toast` 假按钮、单节点删除唯一真实 UI 链路=模块删除 | 待核验事实 | 取自批367 QA 实测记录；本批未复核该按钮处理器，也未验「模块删除」是否真为唯一链路（属记录口径） | 中 | 派单清单 2026-12-18；同族纪律见 DEV_HANDBOOK §9 第 23 条 |
| 速查 14 / 定位表「关联枢纽（M4）」：`editEntryMissing`，M4-F11 既有关系编辑入口未定位 | 待核验事实（明确的补验缺口） | **不是缺陷结论**；缺口成因未查（未排除「无既有关系时入口本不该出现」这一前置），入口锚未取证 | 低（结论未成立，仅记录缺口） | 批361 QA 记录；`#zfRelEditModal` / `[data-zf-rel-edit]` 锚见 DEV_HANDBOOK §8 关联枢纽条；待补验动作见速查 14「正确口径」② |
| 定位表「回收站」：BUG-303 原型演示行（3 条）+ 启动空窗 | 待核验事实 | 缺陷与行数取自 2026-12-18 缺陷登记清单；修复（批370）当时在途未上线，**不得据此判「已修复」** | 中 | 派单清单 2026-12-18；修复状态以批370 交付评论为待核来源 |

