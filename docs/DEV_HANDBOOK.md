# 知返 · 开发手册（DEV_HANDBOOK）

读者：未接触过本项目的开发/QA。目标：不翻 611KB 的 app.js 即定位入口与现成调用。本文件是索引；字段级完整台账以云文档数据字典（E1ZgdI3ZmodwWlxMpyUcsS5rnjg）为准；与代码冲突时以代码为准。

## 〇、使用说明

- 开发开工三步：① 读本节+「一/函数定位索引」定位活在哪；② 查「二/六」拿现成调用；③ 改完按「四」自查。
- QA 定位入口：「一」入口列=页面+控件。
- 手册没覆盖才可直读 app.js；新发现必须按一行格式补回本手册。
- 开工前自查五条：① 读过对应章节；② 确认模块落点（新代码进 mod-*.js，app.js 只加注册行，index.html 冻结）；③ 确认要调的函数/RPC 存在；④ 确认配套 SQL 执行状态（缺则探测降级）；⑤ 不新建多余文件（含飞书云文档）。

## 五、架构总览

- 形态：GitHub Pages 静态前端（index.html+app/*.js）+ Supabase（Postgres+RLS+RPC+Storage 私有桶）；无构建，推送即部署。
- 红线：浏览器不直连业务表——读走 v_* 视图、写走 fn_* RPC（security definer）；RLS 全开；七张零授权表见「三」标注。
- 模块加载：index.html 只引 config/sb/parser/api/app 五 js；app.js 尾部 ZF_MOD_FILES 注册表逐个挂 mod-*.js；模块为 IIFE 经 ZM.define(name,{init}) 注册、加载完广播 ready/render；mod-project.js 例外单独自挂载。
- 数据流：界面 → ZF_API（api.js）→ SB.rpc/SB.table（sb.js 裸调 rest/auth，无 SDK）→ RPC/视图 → D 缓存 → renderAll 重绘。
- 登录：邮箱验证码/密码（session 存 localStorage zf.session.v1）；401 → zf:unauth 回锁屏。
- 乐观锁：blocks/nodes 带 rev 列（#20）；b94 包装 SB.rpc 自动注入 p_expect_rev；冲突提示见「四」。

## 一、模块清单

格式：文件｜批次·需求｜管什么｜入口｜读写。★=带 p_expect_rev。

基座与未模块化部分：

- config.js ｜ ZF_CONFIG（Supabase URL+publishable key）。
- sb.js ｜ 会话与 rest/auth 裸调，暴露 window.SB。
- parser.js ｜ M9 ｜ 模板解析纯函数 root.TemplateParser（单测 tests/parser.test.cjs）。
- api.js ｜ window.ZF_API：全部 RPC/视图包装，浏览器唯一数据口。
- app.js ｜ M1~M5/M8/M9 ｜ 16 路由 render*、D 缓存、导入中心、锁屏、ZF_MOD 加载器。
- app.js·M7 段 ｜ 41/78·M7 ｜ 面试库 V1~V4+弹窗+节点页项目组 ｜ interviews 路由 ｜ fn_interview_*。
- app.js·QA452 段 ｜ 42 ｜ 导出脱敏（maskedBlocks） ｜ data 页导出 ｜ fn_export。

模块（按注册顺序）：

- mod-core ｜ 42 ｜ 公共层 ZM.u（见「六」），无界面。
- mod-tag ｜ 80·M3-F20/F22 ｜ 标签改名/合并/删除/计数筛选 ｜ 标签弹窗「标签库管理」 ｜ fn_tag_*（六件见「二」）。
- mod-it04 ｜ 42·IT-04 ｜ 未连接提及一键建链 ｜ 关系页第三页签 ｜ fn_relation_create。
- mod-it05 ｜ 42·IT-05/06 ｜ ±1 跳图谱浮层 ｜ 首页窄条+节点页关联区 ｜ 读 v_relations/v_nodes。
- mod-it13 ｜ 42·IT-13 ｜ 结构热度榜（默认关） ｜ 面板开关 ｜ 读 v_relations。
- mod-it02 ｜ 42/93·IT-02 ｜ 问答对条目 ｜ 节点页问答对区块 ｜ fn_block_items_set★。
- mod-it03 ｜ 42·IT-03 ｜ 引用三态 render_mode ｜ 节点页引用区块 ｜ fn_block_render_mode_set★。
- mod-it10 ｜ 42·IT-10 ｜ node_role 索引页枚举+徽标 ｜ 节点页详情 ｜ fn_node_role_set★。
- mod-it11 ｜ 42·IT-11 ｜ source_anchor 页内段锚 ｜ 节点页出处区块 ｜ fn_block_source_anchor_set★。
- mod-it12 ｜ 42/93·IT-12 ｜ 自测入口（不落库） ｜ 问答对/检验标准区块标题右侧 ｜ 只读。
- mod-it14 ｜ 52·BUG-146~152 ｜ 关联写入链路 ｜ 关联弹窗 ｜ fn_link_create、fn_relation_update/extra_set。
- mod-it15 ｜ 57·DEV-04/06/07 ｜ 节点来源录入、别名、块引用、块属性 ｜ 节点页信息组 ｜ fn_node_update、fn_alias_*、fn_block_extra_set★/clear★。
- mod-it16 ｜ 61·BUG-161 ｜ 节点页右侧信息栏 ｜ 节点页 ｜ 只读。
- mod-it17 ｜ 62·BUG-157 ｜ 附件上传/预览/下载/删除 ｜ it16 附件分区 ｜ fn_attachment_*+桶 node-attachments。
- mod-it18 ｜ 63/75·BUG-156/180 ｜ 事件流渲染（分类/去重/旧→新） ｜ 快照页流水+总览足迹 ｜ 读 v_events。
- mod-it19 ｜ 64/73·BUG-179 ｜ 待连接删除三态门禁 ｜ 待连接每行 ｜ fn_link_delete（#24 探测）。
- mod-it20 ｜ 70·M3-F13/M9-F31 ｜ 区块来源四字段、推断徽标、树来源小标 ｜ 区块工具行「来源」 ｜ fn_block_source_set★（#25 探测）。
- mod-it21 ｜ 71·M3-F10/F26 ｜ 区块类型字典、块尾属性、块复制/移动 ｜ 自定义扩展区 ｜ fn_block_copy/relocate（#9v2）。
- mod-it22 ｜ 72·M3-F11/F16/BUG-181/183 ｜ 表格行列增删、块头「更新于」、最近变更、节点删除、390px 修复 ｜ 节点页 ｜ fn_node_trash★。
- mod-it23 ｜ 73·M4-F08~F11 ｜ 失效标红、可信度筛选、去重三选、附加信息（verdict 待 #27） ｜ 关系页 ｜ fn_relation_*。
- mod-b74 ｜ 74·M5-F04/M1-F11/M5-F08 ｜ 书签互斥、空态模板、快照筛选 ｜ 节点页书签按钮 ｜ fn_node_bookmark_set（#26 探测）。
- mod-b75 ｜ 75·M2-F10/M5-F12 ｜ 模块改名/归档影响预演、事件流水 ｜ 快照页页签切换 ｜ fn_module_impact。
- mod-b76 ｜ 76·M8-F02/F07/M9-F03/F07 ｜ 收件箱三出口可撤回、导入微调、资料编辑提示 ｜ 收件箱+资料卡 ｜ fn_material_add/update（#28 探测）；批次115：撤回看 fn_pending_reopen 返回体逐字段判定（alreadyPending 拦截不误伤、rolledBack 在库侧已原子回滚则前端不再分步调 blockDelete/trashNode）、toast 对齐 rolledBack 真实结果、转出记录台账按 reopen/pending_undo 留痕标「已撤回」禁点（条目去向可见）、失败路径也刷新。
- mod-b77 ｜ 77·M9-F26/F35 ｜ 搜索高亮+定位命中区块；导出模板版本行 v2 ｜ 搜索页+数据页导出 ｜ 只读。
- mod-b84 ｜ 84·BUG-184/182/185 ｜ 导入确认横幅接管、镜像防双写、备份+恢复预检对账 ｜ 导入页+数据页 ｜ fn_apply_import、fn_backup_full、fn_create_version。
- mod-b86 ｜ 86·M8-F09/F10/M9-F13/F22 ｜ 资料按模板拆目录、老化分流、导入逐行策略、备份提醒 ｜ 首页+资料页 ｜ fn_material_link。
- mod-m6 ｜ 87·M6-F02/F11 ｜ 项目两日期必填闸门、自定义字段 ｜ 项目详情页 ｜ fn_project_field_upsert/delete（#29 探测）。
- mod-m6x ｜ 91·M6-F07/F09/F10 ＋ 114 接线 ｜ 产出物：#30 探测激活→逐条实体化（upsert/link/unlink/delete 全接、勾选落库），未执行→项目级引用预展+重探测；盲区：#31 探测激活→库端持久化+项目页面板（M6-F09），首激活 localStorage 存量幂等迁移（flag zf_m6_blind_migrated_v1 + 服务端 title+note+project_id 去重、只迁未处理），未执行→本机面板+重探测；归档横幅 ｜ 项目详情页/项目页 ｜ 读 v_projects/v_project_deliverables/v_deliverable_refs。
- mod-b91 ｜ 91·M2-F06/F07/M3-F17/F18 ｜ 节点拖拽、复制子树、选区拆分、合并过户 ｜ 模块页节点树 ｜ fn_node_move★/copy★/merge★（#32；头注「#30」系笔误）。
- mod-b94 ｜ 94·IT-09/IT-07 ｜ SB.rpc 乐观锁注入+冲突提示；标签层级树 ｜ 标签库头部「层级」 ｜ fn_tag_parent_set（#33 探测）。
- mod-b104 ｜ 104·M9-F36 ｜ 类型字典库侧落地：三处渲染同源（新增区块下拉/#relationType/字典面板接管）、改名不改存储值、停用启用、locked 禁删、本机自定义一次性并库 ｜ 节点页新增区块栏+建立关联弹窗 ｜ fn_type_keys/add/rename/set_disabled/delete（#36 探测，缺 SQL 零 DOM 改动回退 it21）。
- mod-project ｜ 42·M6 ｜ 项目库主体 ｜ projects/project-detail 路由 ｜ fn_project_*+v_projects。
- mod-b113 ｜ 113·M9-F30 ｜ 导入中心「AI 对话整理稿」未识别痕迹逐段三选一（剥离/转收件箱/保留为自定义区块）+ 原稿真留档 + 批次号反查 ｜ 导入页 #importPreview（运行时注入）+ #importBatchList 后处理 + 「AI 对话整理稿」页签（运行时接线） ｜ fn_apply_import（SB.rpc 层改写 p_plan）、fn_material_add、fn_search、读 v_materials。
- mod-b121 ｜ 121·M7-F08/BUG-156 复测 ｜ 面试搜索态计数修正（包装 ivSearch 捕获 + #page-interviews observer，按去重 sessionId=场数/items.length=题数重写 #zoIvListCount，query 一致才覆盖）+ 状态流水计数守卫（render/筛选 change 后经门面重跑幂等 paintFlow/paintAll，data-b121-guard 标记） ｜ 面试复盘页 + 快照页流水/全部事件 ｜ 零 SQL（纯前端，fn_interview_search 既有）。
- mod-b127 ｜ 127·BUG-200(M7-F05)/来源分区条目删除 ｜ 对比选择器题目标签补池（window 捕获拦截 #compareAnswersBtn→v_interview_questions 全量拉取→暂存并集-同步重放-即还原，见排错手册）+ 来源分区条目独立删除（.zf-src-item[data-block-id] 注入按钮→确认弹窗→blockDelete→refresh）｜ 面试列表页/节点页来源分区 ｜ fn_block_delete（#10 既有，零新 SQL）。

## 函数定位索引

用法：锚=文件内 `grep -n` 唯一命中的特征行（不写行号，避免腐化）；先查下面「我要改 X 看哪里」，再按模块表进文件。

### app.js 内部（16 页面路由 + 核心段）

- 16 页面路由 `function renderDashboard()`/`function renderModule()`/`function renderModuleEmptyState()`/`function renderTree()`/`function renderKnowledge()`/`function renderRelations()`/`function renderRepairs()`/`function renderPending()`/`function renderSnapshots()`/`function renderInbox()`/`function renderRecycle()`/`function renderSearch(`/`function renderImportConflicts(`/`function renderBatches()`/`function renderData()`/`function renderGaps()`；总绘 `function renderAll()`；启动 `async function boot()`；全量加载 `async function loadAll()`；锁屏 `function showLock(`；节点 `function openNode(`/`function openNodeRaw(`；提示 `function toast(`；跳转 `function nav(`；时点 `function when(`；D 缓存 `var D = { modules`；模块注册表 `var ZF_MOD_FILES`；命令面板 `function renderCommand(`。

### 各 mod 模块：入口 / 暴露 / 关键内部函数

- b103 ｜ 入口 `ZM.define('b103'` ｜ 暴露 `window.ZF_B103 = {` ｜ 内部 `function paintRule(`/`function paint(`/`function openDelete(`/`function openRetention(`/`function doDelete(`/`function refreshRule(`
- b104 ｜ 入口 `ZM.define('b104'` ｜ 暴露 `window.ZF_TD36 = {` ｜ 内部 `function paintBlockType(`/`function paintRelationType(`/`function paint(`/`function openDictModal(`/`function refreshPanel(`/`function probe(`
- b112 ｜ 入口 `ZM.define('b112'` ｜ 暴露 `window.ZF_B112 = {` ｜ 内部 `function paintMatDelState(`/`function openMatDel(`/`function storageDelete(`/`function wrapRefresh(`/`function probeMat(`/`function onAct(`
- b113 ｜ 入口 `ZM.define('b113'` ｜ 暴露 `window.ZF_B113 = {` ｜ 内部 `function renderPanel(`/`function schedulePaint(`/`function paintSummary(`/`function paintBatchList(`/`function wrapRefresh(`/`function onAct(`
- b121 ｜ 入口 `ZM.define('b121'` ｜ 暴露 `window.ZF_B121 = {` ｜ 内部 `function init(`/`function ensureIvObs(`/`function wrapIvSearch(`/`function bindFlowGuard(`
- b127 ｜ 入口 `ZM.define('b127'` ｜ 暴露 `window.ZF_B127 = {` ｜ 内部 `function onCompareClick(`/`function fetchAllQuestions(`/`function replayClick(`/`function paint(`/`function openConfirm(`/`function doDelete(`/`function errText(`
- b74 ｜ 入口 `ZM.define('b74'` ｜ 暴露 `window.ZF_BT74 = {` ｜ 内部 `function renderSnapshotList(`/`function renderBmSummary(`/`function paint(`/`function ensureLoadTplBtn(`/`function openBookmarkModal(`/`function probeRpc(`
- b75 ｜ 入口 `ZM.define('b75'` ｜ 暴露 `window.ZF_B75 = {` ｜ 内部 `function paintAll(`/`function refresh(`/`function ensureStyle(`/`function ensureUI(`/`function wrapApi(`/`function confirmImpact(`
- b76 ｜ 入口 `ZM.define('b76'` ｜ 暴露 `window.ZF_BT76 = {` ｜ 内部 `function renderLedger(`/`function renderAdjust(`/`function doRawSave(`/`function doMatSave(`/`function openExit(`/`function openRawModal(`
- b77 ｜ 入口 `ZM.define('b77'` ｜ 暴露 `window.ZF_BT77 = {` ｜ 内部 `function initSearchHighlight(`/`function initSearchJump(`/`function initTemplateVersion(`/`function injectHighlightStyle(`
- b84 ｜ 入口 `ZM.define('b84'` ｜ 暴露 `window.ZF_B84 = {` ｜ 内部 `function doImportWrite(`/`function onConfirmImport(`/`function onCancelImport(`/`function parseMirrorOK(`/`function rebuildPlan(`/`function readSwitches(`
- b86 ｜ 入口 `ZM.define('b86'` ｜ 暴露 `window.ZF_B86_INFO = {` ｜ 内部 `function renderStrategyPanel(`/`function UopenModal(`/`function openMatSplit(`/`function openAgingModal(`/`function importText(`/`function importDigest(`
- b91 ｜ 入口 `ZM.define('b91'` ｜ 暴露 `window.ZF_B91 = {` ｜ 内部 `function renderCopyPlan(`/`function UopenModal(`/`function openMoveConfirm(`/`function openCopyModal(`/`function openSplitModal(`/`function openMergeModal(`
- b94 ｜ 入口 `ZM.define('b94'` ｜ 暴露 `window.ZF_B94 = {` ｜ 内部 `function paintTree(`/`function loadRows(`/`function openTree(`/`function scheduleRefresh(`/`function probe(`/`function injectEntry(`
- b95 ｜ 入口 `ZM.define('b95'` ｜ 暴露 `window.ZF_B95 = {` ｜ 内部 `function syncCheck(`/`function curMod(`/`function pageModuleTitle(`
- core ｜ 入口 `ZM.define('core'` ｜ 暴露 无 window.ZF_*（仅 ZM.define 注册+ready/render 广播） ｜ 内部 `function q(`/`function qa(`/`function one(`
- it02 ｜ 入口 `ZM.define('it02'` ｜ 暴露 无 window.ZF_*（仅 ZM.define 注册+ready/render 广播） ｜ 内部 `function renderList(`/`function opener(`/`function openEditor(`/`function collect(`
- it03 ｜ 入口 `ZM.define('it03'` ｜ 暴露 无 window.ZF_*（仅 ZM.define 注册+ready/render 广播） ｜ 内部 `function renderEmbeds(`/`function paintSelects(`/`function blocksOf(`
- it04 ｜ 入口 `ZM.define('it04'` ｜ 暴露 无 window.ZF_*（仅 ZM.define 注册+ready/render 广播） ｜ 内部 `function render(`/`function paint(`/`function ensureTab(`/`function derive(`/`function switchTo(`/`function relatedSet(`
- it05 ｜ 入口 `ZM.define('it05'` ｜ 暴露 无 window.ZF_*（仅 ZM.define 注册+ready/render 广播） ｜ 内部 `function openGraph(`/`function ensureHomeStrip(`/`function ensureNodeEntry(`
- it10 ｜ 入口 `ZM.define('it10'` ｜ 暴露 无 window.ZF_*（仅 ZM.define 注册+ready/render 广播） ｜ 内部 `function paint(`/`function curNode(`
- it11 ｜ 入口 `ZM.define('it11'` ｜ 暴露 无 window.ZF_*（仅 ZM.define 注册+ready/render 广播） ｜ 内部 `function paint(`/`function blocksOfNode(`/`function isSourceBlock(`
- it12 ｜ 入口 `ZM.define('it12'` ｜ 暴露 无 window.ZF_*（仅 ZM.define 注册+ready/render 广播） ｜ 内部 `function paint(`/`function repaint(`/`function openQuiz(`
- it13 ｜ 入口 `ZM.define('it13'` ｜ 暴露 无 window.ZF_*（仅 ZM.define 注册+ready/render 广播） ｜ 内部 `function ensure(`/`function setOn(`/`function isOn(`
- it14 ｜ 入口 `ZM.define('it14'` ｜ 暴露 `window.ZF_REL52 = {` ｜ 内部 `function finishSave(`/`function savePendingLink(`/`function saveToProject(`/`function saveToInterview(`/`function saveToMaterial(`/`function saveRelation(`
- it15 ｜ 入口 `ZM.define('it15'` ｜ 暴露 无 window.ZF_*（仅 ZM.define 注册+ready/render 广播） ｜ 内部 `function paintSrcView(`/`function paintAlias(`/`function paintBlocks(`/`function paint(`/`function aliasLoad(`/`function srcSave(`
- it16 ｜ 入口 `ZM.define('it16'` ｜ 暴露 无 window.ZF_*（仅 ZM.define 注册+ready/render 广播） ｜ 内部 `function paintRel(`/`function paintProp(`/`function paintTag(`/`function paintAttach(`/`function paint(`/`function ensureStyle(`
- it17 ｜ 入口 `ZM.define('it17'` ｜ 暴露 `window.ZF_AT17 = {` ｜ 内部 `function paintAll(`/`function paintProg(`/`function storageUpload(`/`function downloadRow(`/`function openMenu(`/`function storageDelete(`
- it18 ｜ 入口 `ZM.define('it18'` ｜ 暴露 `window.ZF_EV = ZF_EV;` ｜ 内部 `function paintFlow(`/`function paintFeed(`/`function ensureStyle(`/`function ensureBar(`
- it19 ｜ 入口 `ZM.define('it19'` ｜ 暴露 `window.ZF_LK19 = {` ｜ 内部 `function paintHint(`/`function paintAffordance(`/`function confirmDelete(`/`function doDelete(`/`function probe(`/`function ensureStyle(`
- it20 ｜ 入口 `ZM.define('it20'` ｜ 暴露 `window.ZF_SRC20 = {` ｜ 内部 `function paintBlocks(`/`function paintPartition(`/`function paintTree(`/`function paint(`/`function srcSave(`/`function openSrcModal(`
- it21 ｜ 入口 `ZM.define('it21'` ｜ 暴露 `window.ZF_BT21 = {` ｜ 内部 `function paintTypeBar(`/`function paintBlocks(`/`function paint(`/`function saveUserTypes(`/`function openDictModal(`/`function openXferModal(`
- it22 ｜ 入口 `ZM.define('it22'` ｜ 暴露 `window.ZF_BT22 = {` ｜ 内部 `function paintBlockTimes(`/`function paintHistory(`/`function openDel(`/`function ensureDeskHost(`/`function ensureMobHost(`/`function injectStyles(`
- it23 ｜ 入口 `ZM.define('it23'` ｜ 暴露 `window.ZF_RL23 = {` ｜ 内部 `function renderFilterBar(`/`function saveWithDedup(`/`function probeExtraKeys(`/`function patchExportMarkdown(`/`function ensureStyle(`/`function injectTypeFields(`
- m6 ｜ 入口 `ZM.define('m6'` ｜ 暴露 `window.ZF_M6X = M6X;` ｜ 内部 `function renderRows(`/`function paintFields(`/`function probeFields(`/`function init(`/`function ensureFieldsSec(`/`function injectReverseDates(`
- m6x ｜ 入口 `function init(` ｜ 暴露 `window.ZF_M6X2 = M6X2;` ｜ 内部 `function loadDeliverables(`/`function blindDbLoad(`/`function probeDeliv(`/`function probeBlind(`/`function ensureProbes(`/`function init(`
- project ｜ 入口 `ZF_M6 = M6;` ｜ 暴露 `window.ZF_M6 = {` ｜ 内部 `function paintStats(`/`function paintRows(`/`function paintDetailActions(`/`function m6NodeGroupPaint(`/`function m6QGroupPaint(`/`function loadList(`
- tag ｜ 入口 `ZM.define('tag'` ｜ 暴露 `window.ZF_LK80 = {` ｜ 内部 `function paint(`/`function load(`/`function saveDef(`/`function openLib(`/`function startDelete(`/`function ensureNav(`

## 我要改 X 看哪里

- 导出 b77 `TEMPLATE_VERSION =`；搜索 b77 `function searchQuery(`；快照 b75 `function impactOf(`；标签 tag `function mergedOf(`；关联 it14 `function doCreateRelation(`；待连接 it19 `function probe(`；收件箱 b76 `BLOCK_TYPES =`；资料 b86 `AGING_DAYS =`；项目 project `ZF_M6 = M6;`；面试 b121 `function fixIvCount(`；对比选择器 b127 `function onCompareClick(`；来源条目删除 b127 `function doDelete(`；节点树 b91 `ZF_B91 = {`；区块 it21 `function paintTypeBar`；类型字典 b104 `function fetchDict(`；登录与路由 app `function showLock(`；乐观锁 b94 `function revOf(`；导入 b84 `function rebuildPlan(`；附件存储 it17 `function storageUpload(`；事件流 it18 `function paintFlow(`；来源视图 it20 `function srcSave(`；节点来源 it15 `function paintSrcView(`；块历史 it22 `function paintBlockTimes(`；关系置信 it23 `function saveWithDedup(`。

- 坑↔条目：函数缺失/降级→「排错手册」PGRST202 条→待连接 `function probe(`；探针材料残留→资料 `AGING_DAYS =`；p_expect_rev 冲突→乐观锁 `function revOf(`；导入模板清空→导入 `function rebuildPlan(`；类型字典三处渲染接管→类型字典 `function fetchDict(`；区块行缺失隐藏→区块 `function paintTypeBar`；收件箱转出口径→收件箱 `BLOCK_TYPES =`；搜索命中资料正文→搜索 `function searchQuery(`。

## 二、接口手册

模块间门面（ZF_AT17 等 ZF_* 探针非业务接口）：

- ZF_MOD.api ｜ 宿主：q/qa/D/current/API/toast/nav/when/nodeById/nodeLabel/moduleNodes/blockByType/blocksOf/openNode/refresh/render。
- ZM.u（mod-core）｜ 公共工具见「六」。
- ZF_API.call(fn,args)/read(view,query)/list ｜ 模块调 RPC/视图三口（自带登录守卫）。
- SB.rpc(fn,args) ｜ 最底层 RPC；b94 在此注 p_expect_rev，业务走 ZF_API 不直调。
- TemplateParser.parseTemplate(text) ｜ 模板文本→结构化解析。
- ZF_EV.label/classify/flowRows/nodeName ｜ 事件渲染共用（it18 暴露，b75 复用）。
- ZF_B121.fixIvCount/guardFlow/lastSearch ｜ 面试搜索计数修正与流水计数守卫探针（b121 暴露，冒烟用）。
- ZF_REL52.save(obj) ｜ 关联保存统一入口（it14）。
- ZF_B86_APPLY_PLAN_OVERRIDES(plan) ｜ 导入逐行策略钩子（b86 注册，b84 调用）。
- ZF_M6 ｜ 项目库门面 openDetail/view/_state（m6/m6x 用）。

RPC 清单（写函数均 security definer；★ = 带 p_expect_rev，b94 自动注入）：

- 模块：fn_module_create/update/archive/delete/reorder/impact（预演计数）。
- 节点：fn_node_create/update★/trash★/restore/set_status★/open/role_set★/bookmark_set（#26 同模块互斥）/skeleton_apply/move★/copy(p_mode,p_renames,p_dry_run)★/merge★（后三 #32）。
- 区块：fn_block_create/save★/rename★/move★/relocate★/delete★（回收站）/restore/copy/reveal/set_sensitive/extra_set★/extra_clear★/items_set★/render_mode_set★/source_anchor_set★/source_page_set★/source_set★（#25）/import_is_duplicate。
- 关联：fn_relation_create/update(p_expect_note)/delete/extra_set/extra_keys/repoint/revive_one/create_to_project。
- 待连接：fn_link_create(p_from,p_target_text,p_type,p_note,p_extra)（#22，幂等）/fn_link_delete（#24）。
- 收件箱：fn_inbox_add/pending_list/pending_resolve/resolve_node/reopen/delete/restore/deleted_list/handled_list。
- 资料：fn_material_add(p_title,p_body,p_is_sensitive,p_type)/link/unlink/split/recount/reveal(p_id)。**线上无 fn_material_update / fn_material_delete**（字典 §2.6 与实测一致，PGRST202 判据）——资料改名/删除类能力须置灰降级，不得假装可用。
- 标签：fn_tag_list/upsert/rename/merge/delete（仅解绑）/purge_unused/parent_set（#33）。
- 附件：fn_attachment_register（幂等）/list/delete；对象读写走 Storage API。
- 版本/批次：fn_create_version/version_list/version_scope/version_note/version_view/version_rollback/batch_list/batch_undo/batch_template_set。
- 导入导出备份：fn_apply_import(p_plan,p_bookmark)/export（脱敏）/backup/backup_full。
- 搜索统计事件复习：fn_search/stats/event_add/review_add/review_due_list。
- 面试（#14）：fn_interview_search/compare/upsert_session/upsert_question/upsert_answer/set_standard/tag_add/tag_detach/relation_create/relation_remove/delete/restore/purge。
- 项目（#17/#29）：fn_project_upsert/delete/restore/archive/purge(p_confirm)/result_upsert/result_delete/link_node/link_remove/search/stats/field_upsert/field_delete。
- 预留未执行（探测降级）：fn_project_deliverable_*（#30）、fn_project_blind_*（#31）——前端已接线（mod-m6x b114，ZF_M6X2.probe() 探测），产库执行后自动激活，无需再改码。

视图读口：各主表同名 v_*（见「三」）+ v_block_ext/v_node_ext（含 rev）/v_pending_live/v_relation_repairs/v_tag_usage；anon 全拒，敏感正文只出遮罩。

## 六、共通函数

- ZF_MOD.on/emit ｜ ready/render 加载与重绘广播 ｜ 全部模块。
- ZM.u.esc(s) ｜ HTML 转义 ｜ 全部。
- ZM.u.style(id,css) ｜ 注入 <style>（改样式合法通道） ｜ it16/it22 等。
- ZM.u.openModal/close/closeAll/isOpen ｜ 浮层骨架 ｜ it19/b91 等。
- ZM.u.onAct(ns,fn) ｜ data-* 事件分发（补 cloneNode 丢监听） ｜ 各弹窗。
- ZM.u.localGet/localSet ｜ localStorage 包装 ｜ it13/it21/m6x 等。
- ZM.u.ext()/extLoad(force) ｜ v_block_ext/v_node_ext 缓存（b94 取 rev 注锁） ｜ it12/b94 等。
- ZM.u.nodeOf/label/blocks/blockById/hops(id,depth) ｜ D 速查与 ±N 跳 ｜ it04/it05 等。
- ZM.u.textOf(html) ｜ 富文本→纯文本 ｜ 搜索/命中。
- ZM.u.activeRoute()/pageShown(sel) ｜ 路由判定 ｜ 各模块渲染闸。
- app.js：toast/nav/when/openNode/loadAll+renderAll/showLock。
- 测试：tests/parser.test.cjs（Node 直跑）；冒烟 tools/smoke_*.cjs 不入库。

## 三、数据字典速查

22 表速查；无标注=基线期（#1~#7）引入、=#N=引入该表/列的 SQL；仅列关键列；零授权=只经函数；完整台账以云文档为准。

- modules：章节；name/intro/sort_index/archived_at。
- nodes：小节；module_id/parent_id/title/path/status/mastery/tags/bookmark_note/deleted_at；来源四字段=#8~#11、source_page=#15v2、复习 6 列=#16、node_role=#19、rev=#20。
- blocks：段落；node_id/type/title/content/content_hash/sort_index/is_sensitive；extra+来源四字段=#8~#11、source_page=#15v2、items/render_mode/source_anchor=#19、rev=#20。
- materials：资料；title/body/is_sensitive/status/material_type/tags。
- attachments（#11，#23 加 file_name/mime_type/storage_path/uploaded_by）：附件，零授权。
- snapshots：快照；name/bookmark_node_id/distribution。
- projects：项目；name/company/role_scope/landing_scope/start_date/end_date。
- interviews：面试题；question/answer/note。
- relations：关联；from_node/to_node/type/extra/invalidated_*。
- pending_links：待连接；from_node/target_text/type/activated_relation_id；extra=#22、confidence/meta=#24。
- pending_items：待确认；source_type/text/handled_as/deleted_at。
- material_links（#8）：资料↔节点，零授权；relation(derived/reference)。
- node_alias（#11）：别名，零授权；node_id/alias/sort_index。
- batches：导入批次；receipt/created_*_ids/undone_at。
- versions：版本；kind/label/is_milestone/payload/scope_module。
- events：流水；object_type/object_id/action/detail。
- blocks_trash（#10）：区块回收站，零授权；reason/merged_into/payload。
- content_hash_ledger（#10）：指纹账本，零授权；block_id/new_content_hash/old_content。
- config：键值；schema_version 与各批自检报告。
- tags（#9）：标签，零授权；name 唯一/definition/parent_id/merged_into。
- actions（#9）：动作，零授权；key/label/scope/enabled/handler/requires。
- review_log（#16）：复习流水（读 v_review_log）。

SQL 台账（#1~#7 见云文档；执行状态以 config.schema_version 与模块探测为准）：

- #8 资料挂载；#9 tags/actions+fn_block_extra_set/clear（#9v2 加 fn_block_copy/relocate）；#10 回收站+指纹账本；#11 attachments/node_alias/来源四字段。
- #13/#15v2 函数批+source_page；#14 面试库；#16 复习（review_log+nodes 6 列）；#17 项目库；#18 导出脱敏；#19 items/render_mode/source_anchor+node_role+v_block_ext/v_node_ext；#20 rev 乐观锁（zf_rev_bump+15 写函数 p_expect_rev）；#21 v3 授权整改。
- #22 pending_links.extra+fn_link_create；#23 v2 附件体系（4 列+桶+策略）；#24 confidence/meta+fn_link_delete；#25 fn_block_source_set；#26 fn_node_bookmark_set；#27 关联三视图（v_relations 扩 dimension/verdict/note_updated_at）；#28 fn_material_update；#29 fn_project_field_*；#30/31 未执行·前端 b114 已接线（产出物逐条追踪/盲区持久化，执行即自动激活）；#33 未执行（标签父级）；#32 fn_node_move/copy/merge。
- #35 快照清理（version_tombstones 软删+fn_version_delete/purge/retention_set/get+fn_version_list 过滤包装）；#36 类型字典（type_dict PK(kind,value)+fn_type_keys/add/rename/set_disabled/delete+fn_backup_full 包装 manifest 直带 schemaVersion/schema_version 双键）。
- #37 fn_material_split 批量血缘幂等重建（四参，p_note 末位默认）；#38 fn_test_age_pending_item 测试时间回填；#39 fn_material_delete 资料删除（owner 校验+p_confirm 逐字确认+幂等 already）；#40 fn_pending_reopen 原子回滚包装（红线13 模式：原名改 _bak40+同签名包装，先调 _bak 再按最新 pending_convert/pending_material 留痕同事务回滚——block→fn_block_delete、node→fn_node_trash、material 跳过，返回 rolledBack 明细；幂等重放 alreadyPending 原样透传）。

## 四、排错手册

- 部署指纹核验必须 `curl --compressed` 比 sha256：沙箱代理截断大响应，按字节数必误判。
- cloneNode 克隆按钮丢监听：改走 ZM.u.onAct+data-* 分发。
- storage.* 系统表禁直写 DELETE：protect_delete 触发器拦 42501（#23 v1 教训）；对象删除走 Storage API。
- RLS 一律保持开启；7 张零授权表不补表级授权，只补函数。
- p_expect_rev：未显式传时 b94 从 ZM.u.ext() 缓存注入；冲突提示「该内容已被另一处修改」；成功后单点 resync，不可乐观 +1（fn_block_save 无变化早退不 bump）。
- headless：IntersectionObserver 判不可见；断言前先强制刷新/滚动。
- 缺 SQL 模块必须探测降级（PGRST202/404→置灰+明示+点击重探测），不得伪造可用；401≠函数缺失。
- 批次撞 turn 上限：产物半截、提交未推；断点续跑=进度按业务 key 落 progress.jsonl，下轮只处理差集。
- 并行撞 HEAD：部署前重核远端 HEAD，不一致重定基线再提交，禁用旧基线覆盖远端；前端部署串行。
- puppeteer：evaluate 不传参拿不到 Node 侧常量；DOM 写操作先查存在性防中途 crash。
- 事件委托：app.js 行5300 一带的 document click 分发器是 capture 相位（`}, true);`），命中即 stopPropagation——index.html 内联脚本里同元素的手写 handler（如 #editNodeBtn toggle）是死代码、永不触发；window capture 先于 document capture，模块拦截器挂 window（mod-b95 治理按钮拦截即此模式）。
- navigate()（index.html）纯切页不重渲：跳节点路径改 current.moduleId 后回模块页会 stale（标题旧模块 vs curModule() 新值/回退，QA92 漂移险误删即此）；进模块页后须校验标题与 current 同源（mod-b95 syncCheck），治理操作前再拦一道。
- fillBlock 无 emptyOnMissing 的区块缺行时整节 hidden（含 block-head 编辑按钮），无任何首次录入入口；空态接管模式见 mod-b95（observer 盯 hidden 转 data-new-* 空态，走既有 fn_block_create 路径）。
- 树行打标类注入只挂 'render' 广播不够：openNodeRaw 路径 renderTree 重建不广播 render（只派 zf:node-open），打标永久丢失（QA92 M2-F06）；须 MutationObserver 盯 tree-list childList+subtree 兜底（mod-b91 批次95 接线）。
- 类型字典三处渲染接管（mod-b104 模式）：#zfNewBlockType 靠注册表钩序（后注册模块的 render/zf:node-open 钩子在 it21 paintTypeBar 之后执行，直接覆盖重建）；#relationType 是 index.html 冻结静态 option，运行时按字典重建+MutationObserver 盯弹窗 hidden；接管 it21 的 data-it21-act="dict-open" 用 window capture 拦截（b95 模式），未就绪时单次放行（bypass 标记+el.click() 重放）回退 it21 本机面板。
- 幂等补丁的自检断言须区分首跑/重跑：播种类断言（如 display=value）只在 bump 首跑成立；重跑时用户已改名/已停用属合法状态，断言撞合法态即整份回滚（b36 S2 实测教训）——用临时状态表的 bump 标志门控。
- 冒烟切降级态：同 URL p.goto 不触发重载（hash 同），必须 p.reload() 才是干净的首载降级路径；切换 DEG 后不重载则探针/缓存全在旧态。
- fn_pending_reopen 对已撤回条目重放**不报错**：HTTP 200 返回 {ok:false,reopened:false,alreadyPending:true}（条目不存在才抛 P0001）——调用方只看「没抛错」就会把后续回滚当成功执行（QA 批次107 缺陷②「成功报失败」根因），必须逐字段读返回体。
- 收件箱转出三出口（转补充/新建节点/存资料）的 pending_items.handled_as 恒为 'resolve'：mode/blockId/nodeId/materialId 只存在 events(action='pending_convert') 的 detail 里；任何要「撤销转出」的逻辑（库侧或前端）必须读事件留痕，不能指望 pending_items 列。
- fn_block_delete 是**移动式**删除：blocks 行删、blocks_trash 全量载荷落一行；blocks 表没有 deleted_at，「区块还在不在」= blocks 里还有没有这行。fn_node_trash 是软删（nodes.deleted_at），对已回收节点抛 P0001「节点不存在或已在回收站： <id>」——判节点存活看 deleted_at is null，包装函数调它前必须先查，否则二次撤回撞异常（SQL #40 的 alreadyGone 分支即此）。
- 库函数包装做「先原逻辑后增强」时，原函数的提前 return 形态（如 alreadyPending 早退）会绕过增强——增强代码必须放在确认主操作成功之后，且早退分支要原样透传（SQL #40 §2 模式）。
- 项目详情深链同 BUG-139 族：'#project-detail/<id>' 不在 routeTitles，被冻结外壳 popstate 兜回 dashboard 且 hash 已被改写；冒烟进详情页不能 goto hash 深链，走门面 window.ZF_M6.openDetail(pid)（应用内导航 pushState 不触发 popstate，批次114 实测）。
- 红控脚本禁条件断言（HAS_NEW ? 新文案 : 旧文案）：断言随被测对象自适应，红控必绿、失去证伪力；特性断言无条件按新行为写，仅按环境变量（MODE on/off）分流，红控侧特性断言应全红、不变量（零 JS 异常/模块注册）两侧皆绿（批次114 教训）。
- 修正闭包状态的计数/显示缺陷（ZO_M7 等 app.js 闭包变量模块不可达）：包装对应 API 方法捕获最近一次结果（ivSearch 模式）+ MutationObserver 监听静态宿主 section（#page-interviews 在 index.html 常驻，innerHTML 重绘不断 observer）+ DOM 信号判定状态（搜索态=「返回场次列表」按钮存在）；同一 API 有多调用点时（ivSearch 被全局搜索页 M9-F26b 同源调用）捕获须校验 query 与页面 h3 文本一致才覆盖，防跨页陈旧结果误写（批次121）。
- QA 报「计数不更新」先现网多路径复测再动刀：批次121 流水计数缺陷在类型/节点/日期筛选+导航往返+b75 全部事件视图下实测均正确（it18 计数与行重绘同在 paintFlow 尾部，批次63 起即如此），未复现时不盲改原逻辑，加幂等重绘守卫（render/change 后经门面重跑 paintFlow/paintAll）消除残余时序可能，并在交付里如实披露未复现。

- 面试深链兜回根因与纠偏模式（批次112，BUG-139）：冻结页 popstate 处理器拿 hash 当 route 走内部 navigate——'#interviews/q/<id>' 不在 routeTitles 被兜回 dashboard 且 pushState 改写 hash；**Chrome 对 location.hash 赋值与 history.back() 都是 popstate 先发、hashchange 后发**（tools/trace_b139_events.cjs 实测），冻结页重写后 location.hash 已丢原深链，但 hashchange 的 **e.newURL 仍携带原目标**——纠偏必须从 e.newURL 取 hash，且 ZF_M7.bootHash() 只读 location.hash，须先 history.replaceState 还原深链再重放（replaceState 不触发事件、无递归）。同一条深链须记忆去重（lastFixHash）：back 落回历史里的重复条目时让冻结页回退生效（→dashboard），否则返回键被纠偏顶回、看似失效；应用层真实导航（包装 navigate）到别处后清记忆，重进同链仍纠偏。'#interviews' 列表假空同根：内部 navigate 绕过 zoM7Init 包装，m7RenderList 从未调用。
- BUG-173 登录卡残留根因（批次112）：boot() 末段 `nav('dashboard'); if (bootDeep) nav(bootDeep.slice(1));`——从 #lock 登录时 bootDeep='#lock'，登录成功后 boot 自己 nav('lock') 重入锁屏页。修法：navigate 包装「route==='lock' && !locked() && hasSession() → 改投 dashboard」（mod-b112 wrapNavigate）。另：冻结页 #unlockBtn 的 bubble 假 handler 看似会误导航 dashboard，实际被锁屏期 document capture 闸（GATE.on 时 stopPropagation）阻断、永不触发，无需处理。
- closeModals（index.html）只关 .modal-backdrop，不覆盖 mod-core U.openModal 的 .zfmod-backdrop——标签库抽屉等动态弹窗跨导航残留；mod-b112 模式：在 navigate 包装里确认「真实发生了导航」（active 页或 hash 变化）才 U.closeAll()，脏编辑拦截等未导航场景不误关。
- mod-core U.extLoad 有 `if (EXT.ready && !force) return` 缓存闸，写路径（mod-it10 fn_node_role_set 等）只调 refresh() 时 EXT 永久 stale；手册口径修法：在 ZF_MOD.api.refresh 链前置 extLoad(true) 失效钩子（mod-b112 wrapRefresh），一处覆盖全部 EXT 消费方。
- Storage 对象删除必须 DELETE 带 JSON body '{}'（sb.js deleteAvatar 范式）；sb.js 无通用对象删除接口，模块自写 fetch（apikey+Bearer 头）。


- 导入「未识别痕迹逐段处置」的写入收口只有一处：app.js 原生 #confirmImportBtn 与 mod-b84 镜像处理器两条路都汇到 API.applyImport → call() → SB.rpc('fn_apply_import')。要按逐段选择改写 p_plan，只能包 SB.rpc 层（唯一收口）；mod-b84.rebuildPlan 每次重算 newPending（取自 parsed.unrecognized），故回填选择必须按**文本**匹配而不是序位匹配——序位会被 BUG-088「预览时改判入箱」行顶偏。
- fn_apply_import 的 update 口径：节点 tags 仅当 jsonb_typeof(r_node->'tags')='array' 时才覆盖（合成 op 绝不能带 tags，否则抹掉节点标签）；区块按 (node_id, type, coalesce(title,'')) 匹配，**命中即 append**（同名「自定义」区块须在客户端先去重，否则重复追加）；newPending 恒写 pending_items(source_type='inbox') 且只存 text、无 source_id；新建区块自动带 source_batch=v_batch（批次号链路免费获得）；update 模式的 targetId 必须是**已存在的节点 uuid**（null 会整单失败）。
- 批次撤销只标记不删行：fn_batch_undo 写 receipt.undoneAt（batches.undone_at 恒 null），fn_batch_list 仍返回全部批次（实测 89 条中含 17 条已撤销）。所以「撤销后批次历史消失」是**前端**问题：app.js renderBatches 把 label 截到 8 位 uuid、已撤销行降级成最多 5 条一行便签——批次号反查必须用完整 uuid，不要用 label。
- renderBatches 会 host.innerHTML='' 再克隆首个子节点当模板（tmpl(host)）：模块**不得**清空 #importBatchList 的 innerHTML，只能后处理注入；且要配内容签名守卫防 MutationObserver 自激回环。
- fn_search 会命中资料正文：留档原稿的正文里带批次号与全文，故剥离段落用 fn_search 查会落在 groups.others 的「原始资料/资料/inbox」下，而 v_blocks 命中为 0——「剥离段落零残留」按**区块检索口径**核（blocks=0），资料侧那条命中是留档本身、不是残留，须在验收里分开报数。
- fn_material_add 没有 tags / batch 参数：批次号只能写进标题与正文（标题带「（批次 <uuid>）」、正文写「导入批次号：<uuid>」+ 全文），fn_search 按正文可反查；资料正文默认脱敏出库（content_masked），回看需 fn_material_reveal(p_id)。
- 线上函数存在性**必须按签名调用**判定：具名参数函数用空参体调会被 PostgREST 报 PGRST202（它只在「无参或单 jsonb 参」形态下匹配），须按字典签名传具名参数；fn_material_update / fn_material_delete / fn_type_keys 实测不存在（脚本已交付待执行），前端须置灰降级。
- 无 fn_material_delete 时探针写入的 materials 行**无法删除**（materials 表级零授权 + 无删除函数），只能留待人工清理——探针材料标题必须带可识别前缀（如 __probe_…）便于事后辨认与清理。
- BUG-200 对比选择器题目标签不进池（批次124 确诊/批次127 修复）：① m7Load() 只拉 v_interview_sessions+回收站视图、从不拉 ivQuestions；② ZO_M7.questions 仅 m7RenderSession()（打开场次）后赋值；③ m7TagPool() 只 take(sessions)/take(questions)；④ m7OpenCmpPicker() 空池 toast+return（先置 ZO_M7.edit={kind:'cmp'}）。修法（mod-b127「暂存并集-同步重放-即还原」）：window 捕获拦截 #compareAnswersBtn→v_interview_questions 全量拉取（select=id,session_id,tags&deleted_at=is.null）→按 id 并集暂存进 ZO_M7.questions→同步 replayClick（bypass 标记+btn.click()，m7OpenCmpPicker 在 click 派发内同步跑完）→立即还原。污染窗口收敛在一次同步 click 内，不影响题目视图兄弟导航（app.js 用 ZO_M7.questions 做 siblings 回落）；拉取失败必须不并集直接重放、保持修复前行为逐字一致；session 标签路径本就正常勿动。
- 来源分区是聚合区块、常驻动作区 bid 恒空（批次127 定位）：#zfSourcePartition 由 zoSrcPartitionRender 渲染（data-block-id="agg:src"），其 .block-content 无 data-block-id → app.js zoBlockAlwaysEnsure 的 bid 读取为空 → 常驻动作区整组 display:none，故分区头部删除按钮永远不显示。条目级操作模式：分区条目是 .zf-src-item[data-block-id]（真实区块 id 在条目上），条目内 .zf-src-top 为 flex 行；按条目自行注入按钮（mod-b127 paint()，MutationObserver 盯 #page-knowledge 防抖重绘），删除走 fn_block_delete（移动式软删、blocks_trash 可找回），空态由 zoSrcPartitionRender 既有逻辑承载（无剩余条目时分区整体移除）。
- 冒烟 SMOKE_DIST 相对路径必须按脚本 __dirname 解析（path.resolve(__dirname, ...)）：从 workdir 根跑会静默指向不存在目录，静态文件全 404、ZF_M7/ZF_MOD 均未定义，红控假红且 FATAL 于 undefined.openSession（批次127 实测）。

## 七、工程实践：一次通过率纪律

1. **小批次**：一个 run 只装一组同源改动 + 一次冒烟 + 一次部署；大批次撞上限只能断点续跑，返工几乎都出在这里。
2. **开工先取证**：动手前先验证任务书前提——产库真实状态、目标文件是否存在；凭记忆施工等于埋雷。
3. **文档预习**：先读本手册 + 数据字典再动手，消灭在 611KB app.js 里翻函数的摸索时间。
4. **探测降级**：功能代码先探 RPC 是否存在，不存在走降级路径并明示，不报错、不伪造可用；SQL 未执行不阻塞前端交付。
5. **证据驱动交付**：每条修复带「操作→观察→结果」三段证据，外加远端 HEAD 指纹核对；复验不过不许标 done。
6. **SQL 版本链**：schema_version 守卫 + 按文件自带版本链排序执行，单事务内可安全回滚。
7. **测试夹具**：夹具自声明前缀 + 测前测后基线对账；夹具残留不当真 bug 去修。
8. **派单自带验收标准**：每批写清「怎样算修好」，开发不猜、QA 不吵。
