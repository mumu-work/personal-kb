# 知返 · 开发手册(DEV_HANDBOOK)

读者:未接触过本项目的开发/QA.目标:不翻 611KB 的 app.js 即定位入口与现成调用.本文件是索引;字段级台账以云文档数据字典

## 〇、使用说明

- 开发开工三步:① 读本节+"一/附A"定位活在哪;② 查"二/六"拿现成调用;③ 改完按"四"自查
- QA 定位入口:"一"入口列=页面+控件
- 手册没覆盖才可直读 app.js;新发现按一行格式补回本手册
- 开工前自查五条:① 读过对应章节;② 模块落点(新代码进 mod-*.js,app.js 只加注册行,index.html 冻结);③ 要调的函数/RPC 存在;④ 配套 SQL 执行状态(缺则探测降级);⑤ 不新建多余文件(含飞书云文档)

## 五、架构总览

- 形态:GitHub Pages 静态前端(index.html+app/*.js)+ Supabase(Postgres+RLS+RPC);无构建,推送即部署
- 红线:浏览器不直连业务表--读走 v_* 视图,写走 fn_* RPC(security definer);RLS 全开;七张零授权表见"三"标注
- 模块加载:index.html 只引 config/sb/parser/api/app 五 js;app.js 尾部 ZF_MOD_FILES 注册表 mod-*.js;模块为 IIFE 经 ZM.define(name,{init}) 注册,加载完广播 ready/render;mod-project.js 例外自挂载
- 数据流:(api.js)→ SB.rpc/SB.table(sb.js 裸调 rest/auth,无 SDK)→ RPC/视图 → D 缓存 → renderAll 重绘
- 登录:邮箱验证码/密码(session 存 localStorage zf.session.v1);401 → zf:unauth 回锁屏
- 乐观锁:blocks/nodes 带 rev 列(#20);b94 包装 SB.rpc 自动注入 p_expect_rev;冲突提示见"四"

## 一、模块清单

格式:文件｜管什么｜入口｜读写.★=带 p_expect_rev;来源批次见 git log

基座与未模块化部分:

- config.js｜ZF_CONFIG(Supabase URL+publishable key)
- sb.js｜会话与 rest/auth 裸调,暴露 window.SB
- parser.js｜模板解析纯函数 root.TemplateParser(单测 tests/parser.test.cjs)
- api.js｜window.ZF_API:全部 RPC/视图包装,浏览器唯一数据口
- app.js｜16 路由 renderDashboard/renderModule(/renderModuleEmptyState/renderTree/renderKnowledge/renderRelations/renderRepairs/renderPending/renderSnapshots/renderInbox/renderRecycle/renderSearch/renderImportConflicts/renderBatches/renderData/renderGaps;总绘 renderAll;启动 async function boot;全量 async function loadAll;锁屏 showLock;节点 openNode(/openNodeRaw;提示 toast;跳转 nav;时点 when;D 缓存 var D = { modules;注册表 var ZF_MOD_FILES;命令面板 renderCommand
- app.js·M7 段｜M7｜面试库 V1~V4+弹窗+节点页项目组｜interviews 路由｜fn_interview_*
- app.js·QA452 段｜导出脱敏(maskedBlocks)｜data 页导出｜fn_export

模块(按注册顺序):

- mod-core｜公共层 ZM.u(见"六"),无界面
- mod-tag｜M3-F20/F22｜标签改名/合并/删除/计数筛选｜标签库管理｜fn_tag_*
- mod-it04｜IT-04｜未连接提及一键建链｜关系页第三页签｜fn_relation_create
- mod-it05｜IT-05/06｜±1 跳图谱浮层｜首页窄条+节点页关联区｜读 v_relations/v_nodes
- mod-it13｜IT-13｜结构热度榜(默认关)｜面板开关｜读 v_relations
- mod-it02｜IT-02｜问答对条目｜节点页问答对区块｜fn_block_items_set★
- mod-it03｜IT-03｜引用三态 render_mode｜节点页引用区块｜fn_block_render_mode_set★
- mod-it10｜IT-10｜node_role 枚举+徽标｜节点页详情｜fn_node_role_set★
- mod-it11｜IT-11｜source_anchor 页内段锚｜节点页出处区块｜fn_block_source_anchor_set★
- mod-it12｜IT-12｜自测入口(不落库)｜区块标题右侧｜只读
- mod-it14｜BUG-146~152｜关联写入链路｜关联弹窗｜fn_link_create/fn_relation_update/extra_set
- mod-it15｜DEV-04/06/07｜节点来源录入/别名/块引用/块属性｜节点页信息组｜fn_node_update/fn_alias_*/fn_block_extra_set★/clear★
- mod-it16｜BUG-161｜节点页右侧信息栏｜节点页｜只读
- mod-it17｜BUG-157｜附件上传/预览/下载/删除｜it16 附件分区｜fn_attachment_*+桶 node-attachments
- mod-it18｜BUG-156/180｜事件流渲染(分类/去重/旧→新)｜快照页流水+足迹｜读 v_events
- mod-it19｜BUG-179｜待连接删除三态门禁｜待连接每行｜fn_link_delete(#24 探测)
- mod-it20｜M3-F13/M9-F31｜区块来源四字段/推断徽标/树来源小标｜区块工具行"来源"｜fn_block_source_set★(#25 探测)
- mod-it21｜M3-F10/F26｜区块类型字典/块尾属性/块复制/移动｜自定义扩展区｜fn_block_copy/relocate(#9v2)
- mod-it22｜M3-F11/F16/BUG-181/183｜表格行列增删/最近变更/节点删除/390px 修复｜节点页｜fn_node_trash★
- mod-it23｜M4-F08~F11｜失效标红/可信度筛选/去重三选/附加信息｜关系页｜fn_relation_*
- mod-b74｜M5-F04/M1-F11/M5-F08｜书签互斥/空态模板/快照筛选｜节点页书签按钮｜fn_node_bookmark_set(#26 探测)
- mod-b75｜M2-F10/M5-F12｜模块改名/归档影响预演/事件流水｜快照页页签切换｜fn_module_impact
- mod-b76｜M8-F02/F07/M9-F03/F07｜收件箱撤回/导入微调/资料编辑提示｜收件箱+资料卡｜fn_material_add/update(#28 探测);撤回按 fn_pending_reopen 返回体判
- mod-b77｜M9-F26/F35｜搜索高亮+定位命中区块/导出模板版本行 v2｜搜索页+数据页导出｜只读
- mod-b84｜BUG-184/182/185｜导入确认横幅接管/镜像防双写/备份+恢复预检对账｜导入页+数据页｜fn_apply_import/fn_backup_full/fn_create_version
- mod-b86｜M8-F09/F10/M9-F13/F22｜资料按模板拆目录/老化分流/导入逐行策略/备份提醒｜首页+资料页｜fn_material_link
- mod-m6｜M6-F02/F11｜项目两日期必填闸门/自定义字段｜项目详情页｜fn_project_field_upsert/delete(#29 探测)
- mod-m6x｜M6-F07/F09/F10 + 114 接线｜产出物/盲区面板(114 接线)｜项目详情页产出物区｜fn_project_deliverable_*/fn_project_blind_*(探测降级,无新 SQL)
- mod-b91｜M2-F06/F07/M3-F17/F18+BUG-206(批135)｜节点拖拽/复制子树/选区拆分(全选改走块整体迁移,富文本DOM级保格式,守恒断言前置)/合并过户(缺SQL时表单照常+确认置灰+横幅)｜模块页节点树｜fn_node_move★/copy★/merge★(#32;头注「#30」系笔误)+fn_block_relocate(全选拆分)
- mod-b91·M2-F07 写库闸门三态｜M2 施工线2 补：probe=null(结论未定)/true(就绪)/false(缺SQL降级)；缺 SQL 时复制弹窗可交互演示、确认按钮置灰并明示「待后台更新后可用」、预检不关窗；对外只读探针 window.ZF_B91.state（见 §八）
- mod-b94｜IT-09/IT-07｜SB.rpc 乐观锁注入+冲突提示;标签层级树｜标签库头部"层级"｜fn_tag_parent_set(#33 探测)
- mod-b104｜M9-F36｜三处渲染同源/改名不改存储值/停用启用/locked 禁删/本机自定义并库｜节点页新增区块栏+建立关联弹窗｜fn_type_*(#36 探测,缺 SQL 回退 it21)
- mod-project｜M6｜项目库主体｜projects/project-detail 路由｜fn_project_*+v_projects
- mod-b113｜M9-F30｜导入「AI 对话整理稿」未识别痕迹+原稿留档+批次号反查｜导入页 #importPreview/#importBatchList 后处理｜fn_apply_import/fn_material_add/fn_search
- mod-b121｜M7-F08/BUG-156｜面试搜索态计数修正(包装 ivSearch,observer 盯 #page-interviews,去重 sessionId=场数)+幂等重绘守卫｜面试页+快照流水｜零 SQL
- mod-b127｜BUG-200/来源分区条目删除｜对比选择器题目标签补池+来源分区条目独立删除｜面试列表/节点页来源区｜fn_block_delete(#10 既有)
- mod-b131｜BUG-213｜M7 题目级挂标签补 UI:题目弹窗注入 .b131-tagblock 多选(池取 fn_tag_list,失败回退在用标签),包装 API.ivUpsertQuestion 按差量调 fn_interview_tag_add/detach('question');不动 m7TagPool/对比消费端(BUG-200)与 session 标签路径｜题目弹窗｜#14 既有,零新 SQL
- mod-b134｜M7-F01 两缺口(批134)｜①整场复盘总结:场次新建/编辑弹窗注入 textarea(≤4000),详情页「复盘」节后追加「整场复盘总结」节回显;写 fn_interview_session_summary_set,读 v_interview_session_ext,缺 SQL 走本机暂存(LS 键 zf.b134.session.summary.v1)并标注未入库;②标签进表单:同一 fn_tag_list 池多选,差量复用 ivTagAdd/ivTagDetach(session)｜场次弹窗 #zoIvModalSession+详情页 #interviewMain｜#41 待执行(零新写表,不改复盘四项)
- mod-b133｜BUG-214/BUG-215｜①整页重载进 #interviews 首刷假空态:boot 链之外幂等「首刷保底重放」——页面 active+hash #interviews+有登录态+#interviewMain 无已落笔内容即调 ZF_M7.bootHash(),定时梯度/渲染广播/load·pageshow·hashchange·popstate/observer 多触发点,400ms 冷却上限 10 次,真实落笔后条件自假;②场次标签弹窗「已挂标签」快照陈旧:包装 API.ivTagAdd/ivTagDetach,成功回调就地并入/摘出 ZO_M7.session·sessions·question·questions 的 tags,原 promise 原样返回｜面试页 #interviewMain+标签弹窗 .zf-iv-modal｜零 SQL
- mod-b134x｜BUG-221/BUG-215(批134 施工线1)｜原生日期 picker 穿透点击误关弹窗:mod-core 挂起状态机(date 系 input pointerdown 挂起;input/change/Esc/Enter/Tab/弹窗内 pointerdown 解除;遮罩侧解除延 setTimeout(0) 保同次点击序列内所有监听都见到挂起态;5min 过期)+本模块 document 捕获拦 .modal-backdrop/.zfmod-backdrop 的挂起期 click(stopPropagation+preventDefault);M6 项目弹窗两条自有关闭路径(modalEl 冒泡+document 捕获,zfM6 前缀)在 mod-project 内接入同一守卫｜全域弹窗遮罩(index.html 静态弹窗含 #relationModal/M7 zoIvModal*/U.openModal)｜零 SQL
- mod-b224｜BUG-224/M6-F09(批135 施工线1,批次号撞名故按缺陷号命名)｜盲区面板补「转新节点」:本机/库端两态条目行注入按钮(读 #zfM6xBlindPanel 的 blind-resolve / #zfM6xBlindPanelDb 的 blind-assign-db 锚定 data-bid,包装 ZF_M6X2.scan+独立 observer 防重绘丢失),弹窗(zf-b76 风格,缺样式时 ensureStyle 兜底)选模块/父节点/标题/正文→createNode→createBlock(原大纲)→projectLinkNode(默认实战案例应用,note 必填)→resolve(本机 resolveBlindItem+nodeId 补记;库端 blindResolve assign)｜项目详情页盲区面板｜fn_node_create/fn_block_create/fn_project_link_node(#17 既有)/fn_project_blind_resolve(#31 契约),零新 SQL,不依赖 #30/#31 执行

## 附A、函数定位索引

用法:锚=目标文件内 `grep -n` 唯一命中的特征行(不写行号,避免行号腐化).每行列序:入口｜对外暴露｜关键内部函数(3 条,改动最频繁优先).先查"附B",再按模块进文件

### app.js 内部(16 页面路由 + 核心段)

- app.js｜16 路由 `function renderDashboard`/`function renderModule(`/`function renderModuleEmptyState`/`function renderTree`/`function renderKnowledge`/`function renderRelations`/`function renderRepairs`/`function renderPending`/`function renderSnapshots`/`function renderInbox`/`function renderRecycle`/`function renderSearch`/`function renderImportConflicts`/`function renderBatches`/`function renderData`/`function renderGaps`;总绘 `function renderAll`;启动 `async function boot`;全量 `async function loadAll`;锁屏 `function showLock`;节点 `function openNode(`/`function openNodeRaw`;提示 `function toast`;跳转 `function nav`;时点 `function when`;D 缓存 `var D = { modules`;注册表 `var ZF_MOD_FILES`;命令面板 `function renderCommand`

### 各 mod 模块

- b103｜`define('b103'`｜`ZF_B103 =`｜`function paintRule`/`function paint(`/`function openDelete`
- b104｜`define('b104'`｜`ZF_TD36 =`｜`function fetchDict`/`function paintBlockType`/`function probe`
- b112｜`define('b112'`｜`ZF_B112 =`｜`function openMatDel`/`function storageDelete`/`function probeMat`
- b113｜`define('b113'`｜`ZF_B113 =`｜`function renderPanel`/`function schedulePaint`/`function paintSummary`
- b121｜`define('b121'`｜`ZF_B121 =`｜`function fixIvCount`/`function wrapIvSearch`/`init(`
- b127｜`define('b127'`｜`ZF_B127 =`｜`onCompareClick(`/`function doDelete`/`function fetchAllQuestions`
- b131｜`define('b131'`｜`ZF_B131 =`｜`function inject(`/`function tick(`/`function wrapUpsert(`/`function syncDiff(`/`function loadDict(`/`function blockInner(`｜探针 `ZF_B131.state`(active/qid/before/selected/dict)
- b134｜`define('b134'`｜`ZF_B134 =`｜`function inject(`/`function onSaveClick(`/`function paintDetail(`/`function writeAll(`｜探针 `ZF_B134.state`(active/sid/baseTags/selTags/ext.ok)
- b133｜`define('b133'`｜`ZF_B133`｜`function needPaint(`/`function fire(`/`function wrapTagApi(`/`function applyTag(`｜探针 `ZF_B133.probe()`(attempts/fired/needPaint/pageActive/tagWrapped/tagApplied)
- b74｜`define('b74'`｜`ZF_BT74`｜`function renderSnapshotList`/`function paint`/`function probeRpc`
- b75｜`define('b75'`｜`ZF_B75 =`｜`function impactOf`/`function paintAll`/`function wrapApi`
- b76｜`define('b76'`｜`ZF_BT76`｜`BLOCK_TYPES =`/`function renderLedger`/`function doRawSave`
- b77｜`define('b77'`｜`ZF_BT77 =`｜`function searchQuery`/`TEMPLATE_VERSION =`/`function initSearchHighlight`
- b84｜`define('b84'`｜`ZF_B84 =`｜`function rebuildPlan`/`function doImportWrite`/`function onConfirmImport`
- b86｜`define('b86'`｜`ZF_B86_INFO`｜`AGING_DAYS =`/`function renderStrategyPanel`/`function openAgingModal`
- b91｜`define('b91'`｜`ZF_B91 =`｜`function renderCopyPlan`/`function openMoveConfirm`/`function openMergeModal`/`function doSplit`/`function htmlSplitParts`/`function applyMergeDegraded`
- b94｜`define('b94'`｜`ZF_B94 =`｜`function revOf`/`function paintTree`/`function probe`
- b95｜`define('b95'`｜`ZF_B95 =`｜`syncCheck =`/`function curMod`/`function pageModuleTitle`
- core｜`'core'`｜`U.pickerArmed =`/`U.pickerSuppressClick =`｜`function q(`/`function qa`/`function one`;picker 守卫 `var PICKER = { armedAt`/`var DATE_INPUT_SEL`
- b134x｜`define('b134x'`｜`ZF_B134X =`｜document 捕获守卫(锚 `e.stopPropagation(); e.preventDefault();`)｜探针 `ZF_B134X.guardOn`
- b224｜`define('b224'`｜`ZF_B224 =`｜`function inject(`/`function openTonode(`/`function doConvert(`｜探针 `ZF_B224._state`(lastConvert)
- it02｜`define('it02'`｜无｜`function renderList`/`opener`/`function openEditor`
- it03｜`define('it03'`｜无｜`function renderEmbeds`/`function paintSelects`/`function blocksOf`
- it04｜`define('it04'`｜无｜`function render`/`function paint`/`function ensureTab`
- it05｜`define('it05'`｜无｜`function openGraph`/`function ensureHomeStrip`/`function ensureNodeEntry`
- it10｜`'it10'`｜无｜`paint(`/`function curNode`/`init: function ()`
- it11｜`define('it11'`｜无｜`paint(`/`function blocksOfNode`/`function isSourceBlock`
- it12｜`define('it12'`｜无｜`function paint`/`function repaint`/`function openQuiz`
- it13｜`define('it13'`｜无｜`function ensure`/`function setOn`/`function isOn`
- it14｜`'it14'`｜`ZF_REL52`｜`function doCreateRelation`/`function finishSave`/`saveRelation(`
- it15｜`define('it15'`｜无｜`function paintSrcView`/`function srcSave`/`paint(`
- it16｜`define('it16'`｜无｜`function paintRel`/`function paintTag`/`function paint(`
- it17｜`'it17'`｜`ZF_AT17`｜`function storageUpload`/`function paintAll`/`function downloadRow`
- it18｜`'it18'`｜`ZF_EV = ZF_EV`｜`function paintFlow`/`function paintFeed`/`function ensureBar`
- it19｜`'it19'`｜`ZF_LK19`｜`function probe`/`function confirmDelete`/`function paintHint`
- it20｜`define('it20'`｜`ZF_SRC20`｜`function srcSave`/`function paintBlocks`/`function openSrcModal`
- it21｜`define('it21'`｜`ZF_BT21`｜`function paintTypeBar`/`function saveUserTypes`/`function openDictModal`
- it22｜`define('it22'`｜`ZF_BT22`｜`function paintBlockTimes`/`function paintHistory`/`function openDel`
- it23｜`'it23'`｜`ZF_RL23 =`｜`saveWithDedup`/`function renderFilterBar`/`function probeExtraKeys`
- m6｜`'m6'`｜`ZF_M6X = M6X`｜`function renderRows`/`function paintFields`/`function probeFields`
- m6x｜`init(`｜`ZF_M6X2 = M6X2`｜`function loadDeliverables`/`function blindDbLoad`/`function probeDeliv`
- project｜`ZF_M6 = M6`｜`ZF_M6 = {`｜`function paintStats`/`function paintRows`/`function loadList`
- tag｜`define('tag'`｜`ZF_LK80`｜`function mergedOf`/`function paint`/`function saveDef`

## 附B、我要改 X 看哪里

- 导出 b77 `TEMPLATE_VERSION =`；搜索 b77 `function searchQuery(`；快照 b75 `function impactOf(`；标签 tag `function mergedOf(`；关联 it14 `function doCreateRelation(`；待连接 it19 `function probe(`；收件箱 b76 `BLOCK_TYPES =`；资料 b86 `AGING_DAYS =`；项目 project `ZF_M6 = M6;`；面试 b121 `function fixIvCount(`；对比选择器 b127 `function onCompareClick(`；来源条目删除 b127 `function doDelete(`；节点树 b91 `ZF_B91 = {`；区块 it21 `function paintTypeBar`；类型字典 b104 `function fetchDict(`；登录与路由 app `function showLock(`；乐观锁 b94 `function revOf(`；导入 b84 `function rebuildPlan(`；附件存储 it17 `function storageUpload(`；事件流 it18 `function paintFlow(`；来源视图 it20 `function srcSave(`；题目挂标签 b131 `function inject(`(池 `function loadDict(`)；题目标签落库 b131 `function syncDiff(`；整场总结/表单标签 b134 `function inject(`(落库 `function writeAll(`)；面试首刷假空态 b133 `function needPaint(`(重放 `function fire(`)；场次标签快照 b133 `function applyTag(`；节点来源 it15 `function paintSrcView(`；块历史 it22 `function paintBlockTimes(`；关系置信 it23 `function saveWithDedup(`；日期弹窗被遮罩误关 core `var PICKER = { armedAt`(通用捕获守卫 b134x `define('b134x'`；M6 弹窗自身两条关闭路径 project `function pickerSuppress(`)；盲区转新节点 b224 `function doConvert(`(注入 `function inject(`)。

- 坑↔条目：函数缺失/降级→「排错手册」PGRST202 条→待连接 `function probe(`；探针材料残留→资料 `AGING_DAYS =`；p_expect_rev 冲突→乐观锁 `function revOf(`；导入模板清空→导入 `function rebuildPlan(`；类型字典三处渲染接管→类型字典 `function fetchDict(`；区块行缺失隐藏→区块 `function paintTypeBar`；收件箱转出口径→收件箱 `BLOCK_TYPES =`；搜索命中资料正文→搜索 `function searchQuery(`。

## 二、接口手册

模块间门面(ZF_AT17 等 ZF_* 探针非业务接口):

- ZF_MOD.api｜宿主:q/qa/D/current/API/toast/nav/when/nodeById/nodeLabel/moduleNodes/blockByType/blocksOf/openNode/refresh/render
- ZM.u(mod-core)｜ 公共工具见"六"
- ZF_API.call(fn,args)/read(view,query)/list｜模块调 RPC/视图三口(自带登录守卫)
- SB.rpc(fn,args)｜最底层 RPC;b94 在此注 p_expect_rev,业务走 ZF_API 不直调
- TemplateParser.parseTemplate(text)｜模板文本→结构化解析
- ZF_EV.label/classify/flowRows/nodeName｜事件渲染共用(it18 暴露,b75 复用)
- ZF_B121.fixIvCount/guardFlow/lastSearch｜面试搜索与流水计数守卫探针(b121,冒烟用)
- ZF_REL52.save(obj)｜关联保存统一入口(it14)
- ZF_B86_APPLY_PLAN_OVERRIDES(plan)｜导入逐行策略钩子(b86 注册,b84 调用)
- ZF_M6｜项目库门面 openDetail/view/_state(m6/m6x 用)

RPC 清单(写函数均 security definer):

- 模块:fn_module_create/update/archive/delete/reorder/impact
- 节点:fn_node_create/update★/trash★/restore/set_status★/open/role_set★/bookmark_set(#26 互斥)/skeleton_apply/move★/copy★/merge★(#32)
- 区块:fn_block_create/save★/rename★/move★/relocate★/delete★(回收站)/restore/copy/reveal/set_sensitive/extra_set★/extra_clear★/items_set★/render_mode_set★/source_anchor_set★/source_page_set★/source_set★(#25)/import_is_duplicate
- 关联:fn_relation_create/update(p_expect_note)/delete/extra_set/extra_keys/repoint/revive_one/create_to_project
- 待连接:fn_link_create(#22,幂等)/fn_link_delete(#24)
- 收件箱:fn_inbox_add/pending_list/pending_resolve/resolve_node/reopen/delete/restore/deleted_list/handled_list
- 资料:fn_material_add/link/unlink/split/recount/reveal(p_id);线上无 fn_material_update/delete(PGRST202)→置灰降级
- 标签:fn_tag_list/upsert/rename/merge/delete(仅解绑)/purge_unused/parent_set(#33)
- 附件:fn_attachment_register(幂等)/list/delete;对象读写走 Storage API
- 版本/批次:fn_create_version/version_list/version_scope/version_note/version_view/version_rollback/batch_list/batch_undo/batch_template_set
- 导入导出备份:fn_apply_import/export(脱敏)/backup/backup_full
- 搜索统计事件/复习:fn_search/stats/event_add/review_add/review_due_list
- 面试(#14):fn_interview_search/compare/upsert_session/upsert_question/upsert_answer/set_standard/tag_add/tag_detach/relation_create/relation_remove/delete/restore/purge(+#41 fn_interview_session_summary_set)
- 项目(#17/#29):fn_project_upsert/delete/restore/archive/purge(p_confirm)/result_upsert/result_delete/link_node/link_remove/search/stats/field_upsert/field_delete
- 预留未执行(探测降级):fn_project_deliverable_*(#30)/fn_project_blind_*(#31)--前端已接线(mod-m6x b114),产库执行即激活

视图读口:各主表同名 v_*(见「三」)+v_block_ext/v_node_ext(含 rev)/v_pending_live/v_relation_repairs/v_tag_usage+v_interview_session_ext(#41);anon 全拒,敏感正文只出遮罩

## 六、共通函数

- ZF_MOD.on/emit｜ready/render 加载与重绘广播｜全部模块
- ZM.u.esc(s)｜HTML 转义｜全部
- ZM.u.style(id,css)｜注入 <style>(改样式合法通道)｜it16/it22 等
- ZM.u.openModal/close/closeAll/isOpen｜浮层骨架｜it19/b91
- ZM.u.onAct(ns,fn)｜data-* 事件分发｜各弹窗
- ZM.u.localGet/localSet｜localStorage 包装｜it13/it21/m6x 等
- ZM.u.ext()/extLoad(force)｜v_block_ext/v_node_ext 缓存(b94 取 rev 注锁)｜it12/b94
- ZM.u.nodeOf/label/blocks/blockById/hops(id,depth)｜D 速查与 ±N 跳｜it04/it05
- ZM.u.textOf(html)｜富文本→纯文本｜搜索/命中
- ZM.u.activeRoute()/pageShown(sel)｜路由判定｜各模块渲染闸
- ZM.u.pickerArmed()/pickerSuppressClick()｜原生日期 picker 挂起态只读查询(外侧点击守卫用,只读不解除)｜b134x/mod-project
- app.js:toast/nav/when/openNode/loadAll+renderAll/showLock
- 测试:tests/parser.test.cjs(Node 直跑);冒烟 tools/smoke_*.cjs 不入库

## 三、数据字典速查

22 表速查;无标注=基线期(#1~#7),=#N=引入该表/列的 SQL;零授权=只经函数;完整台账以云文档为准

- modules:章节;name/intro/sort_index/archived_at
- nodes:小节;module_id/parent_id/title/path/status/mastery/tags
- blocks:段落;node_id/type/title/content/content_hash/sort_index
- materials:资料;title/body/is_sensitive/status/material_type/tags
- attachments(#11/#23):附件,零授权;file_name/mime_type/storage_path/uploaded_by
- snapshots:快照;name/bookmark_node_id/distribution
- projects:项目;name/company/role_scope/landing_scope/start_date/end_date;background/responsibility/solution/deliverables/progress_note/retrospect(#17;v_projects 实测 27 列,M6-F02 九字段=名称/公司/起止+此六列)
- interviews:面试题;question/answer/note
- relations:关联;from_node/to_node/type/extra/invalidated_*
- pending_links:待连接;from_node/target_text/type/activated_relation_id;extra=#22/confidence=#24
- pending_items:待确认;source_type/text/handled_as/deleted_at
- material_links(#8):资料↔节点,零授权;relation(derived/reference)
- node_alias(#11):别名,零授权;node_id/alias/sort_index
- batches:导入批次;receipt/created_*_ids/undone_at
- versions:版本;kind/label/is_milestone/payload/scope_module
- events:流水;object_type/object_id/action/detail
- blocks_trash(#10):区块回收站,零授权;reason/merged_into/payload
- content_hash_ledger(#10):指纹账本,零授权;block_id/new_content_hash/old_content
- config:键值;schema_version 与各批自检报告
- tags(#9):标签,零授权;name 唯一/definition/parent_id/merged_into
- actions(#9):动作,零授权;key/label/scope/enabled/handler/requires
- review_log(#16):复习流水(读 v_review_log)
- interview_sessions(#14):场次;company/industry/position/round/happened_at/result/my_choice/review_focus/review_highlight/review_weak/review_fit/tags/review_summary(#41)/deleted_at;读 v_interview_sessions(20 列)
- v_interview_session_ext(#41):仅 id/review_summary/updated_at,definer 视图,authenticated 可读、anon 拒

SQL 台账(#1~#7 见云文档;执行状态以 config.schema_version 与模块探测为准):

- #8 资料挂载;#9 tags/actions+fn_block_extra_set/clear(#9v2 加 fn_block_copy/relocate);#10 回收站+指纹账本;#11 attachments/node_alias/来源四字段
- #13/#15v2 函数批+source_page;#14 面试库;#16 复习(review_log+nodes 6 列);#17 项目库;#18 导出脱敏;#19 items/render_mode/source_anchor+node_role+v_block_ext/v_node_ext;#20 rev 乐观锁(zf_rev_bump+15 写函数 p_expect_rev);#21 v3 授权整改
- #22 pending_links.extra+fn_link_create;#23 v2 附件(4 列+桶+策略);#24 confidence/meta+fn_link_delete;#25 fn_block_source_set;#26 fn_node_bookmark_set;#27 关联三视图(v_relations 扩 dimension/verdict/note_updated_at);#28 fn_material_update(未执行);#29 fn_project_field_*(未执行);#30/31 未执行,b114 已接线;#32 fn_node_move/copy/merge;#33 未执行(标签父级);#37 fn_material_split 批量血缘幂等重建(四参);#38 fn_test_age_pending_item 时间回填;#39 fn_material_delete(owner+p_confirm+幂等);#41 interview_sessions.review_summary text≤4000(带 check 约束)+v_interview_session_ext+fn_interview_session_summary_set(p_session,p_summary,security definer,以 fn_interview_upsert_session(id) 作归属/存在闸门);#40 fn_pending_reopen 原子回滚(红线13:原名改 _bak40+同签名包装,同事务回滚,block→fn_block_delete/node→fn_node_trash/material 跳过,回 rolledBack 明细,alreadyPending 透传)
- #35 快照清理(version_tombstones 软删+fn_version_delete/purge/retention_set/get+fn_version_list 过滤包装);#36 类型字典(type_dict PK(kind,value)+fn_type_keys/add/rename/set_disabled/delete+fn_backup_full 包装 manifest 带 schemaVersion/schema_version 双键)

## 四、排错手册
- **a.current.moduleId 可能是占位/陈旧值**：全局搜索跨模块跳节点或演示态下 `a.current.moduleId` 不等于当前节点真实模块（实测为占位 UUID `a1b2c3d4-…`），此时 fn_node_create 带 parent 报 P0001「父节点不存在或不属于该模块」。凡以节点为父建子节点，moduleId 一律从 `A().D.nodes` 里该节点行的 `module_id` 取（mod-b91 nodeModuleId），不要用 `a.current.moduleId`。

- 部署指纹核验用 `curl --compressed` 比 sha256:代理截断大响应,按字节数必误判
- storage.* 系统表禁直写 DELETE(protect_delete 拦 42501,#23v1);对象删除走 Storage API,须 DELETE 带 JSON body '{}'(sb.js deleteAvatar 范式,无通用删除接口)
- RLS 一律保持开启;7 张零授权表不补表级授权,只补函数
- p_expect_rev:未传时 b94 从 ZM.u.ext() 注入;冲突提示「该内容已被另一处修改」;成功后单点 resync,不可乐观 +1(fn_block_save 无变化早退不 bump)
- 缺 SQL 模块须探测降级(PGRST202/404→置灰+明示+点击重探测);401≠函数缺失
- 批次撞 turn 上限:断点续跑=进度按业务 key 落 progress.jsonl,下轮只处理差集
- 撞 HEAD 处置:部署前重核远端 HEAD,不一致重定基线再提交,禁用旧基线覆盖远端;前端部署串行
- 事件委托:app.js document click 分发器 capture 相位(`}, true);`),命中即 stopPropagation→index.html 内联同元素 handler(#editNodeBtn) 是死代码;模块拦截器挂 window(mod-b95)
- 幂等补丁自检须区分首跑/重跑:播种类断言(display=value)只在 bump 首跑成立,重跑撞用户已改名属合法态而整份回滚(b36 S2)→用临时状态表 bump 标志门控
- 冒烟切降级态:同 URL p.goto 不重载(hash 同),须 p.reload() 才是干净首载;切 DEG 后不重载则探针/缓存全在旧态
- fn_pending_reopen 对已撤回重放不报错:200 返回 {ok:false,reopened:false,alreadyPending:true}(条目不存在才 P0001)→只看「没抛错」会把回滚当成功,须读返回体
- 收件箱转出三出口(转补充/新建节点/存资料)pending_items.handled_as 恒 resolve:mode/blockId/nodeId/materialId 只在 events(action=pending_convert) 的 detail→撤销转出须读事件留痕
- fn_block_delete 是移动式删除:blocks 行删、blocks_trash 落一行;blocks 无 deleted_at,「区块还在不在」=blocks 有无此行。fn_node_trash 是软删(nodes.deleted_at),已回收抛 P0001→判存活看 deleted_at is null(SQL #40 alreadyGone 即此)
- fn_block_save 拒存空正文(产库实测 P0001「区块内容不能为空…确需清空请用『删除区块』」,批135 探测):「清空区块」服务端无此路径——整块迁走用 fn_block_relocate、整块不要了用 fn_block_delete;选区拆分「全选」场景 head+tail='' 走 saveBlock('') 必失败→子节点已建+原块原样保留=内容重复(BUG-206 根因);修法=全选分流 relocate(内容/格式/extra 逐字节随行),部分选区富文本 DOM 级拆分(cloneContents+deleteContents,extract 顶层非块级包 <p> 归一),守恒断言(textOfHtml(sel)+textOfHtml(rem)===原文)前置零写入中止
- RPC 探测有 401 退避(批135 实测):模块 init 早于解锁时首轮 probe 撞 401→按「结论未定」留 null 且 nextTry 退避 30s;页面静止无 DOM 变更时 MutationObserver 不再触发 scan→probe 可长期停 null。冒烟/调试勿死等自动探测,显式调 `ZF_M6X2.reprobe()`(等价用户点面板「重新探测」,强制重探)
- api.js 的 call 在 API 对象字面量之外暴露(`API.call = call` 尾部赋值):grep `call:` 查不到不代表没暴露,搜 `API.call` 或 `ZF_API.call`
- 批次号撞名(批135 撞上 M3-F17/BUG-206 的「批次一三五」):新模块命名先 grep 手册与 ZF_MOD_FILES 注释,撞了改按缺陷号/需求号命名(如 mod-b224),避免两个「批135」并存歧义
- 缺 SQL 降级弹窗形态(批135 起合并弹窗改用):整窗替换(degradedHtml||form)会丢用户已做的勾选/选择——改「表单照常渲染+#zfB91MergeDegraded 横幅宿主+确认按钮置灰(title 带原因)」;RPC 实跑才发现缺失(isMissingRpc)时弹窗保持打开就地置灰、不 Uclose 重开;重新探测命中后 applyMergeDegraded() 就地激活,选择不丢
- 单场总结无列可复用(批134 取证):v_interview_sessions/interview_sessions 均无 summary/预留 JSONB,fn_interview_upsert_session 对未知键静默忽略(传 review_summary 返 200 不落库)→只能新列;缺列探测 PGRST205(视图)/PGRST202(函数),前端先本机暂存并明示,SQL 执行后重存一次即入库
- session 保存早退(批134):m7SaveSession「字段全无改动→没有改动,未提交」会吞掉「只改总结/只改标签」→仅编辑态+11 字段逐字未变+总结或标签有差量+三必填合法时,用 window 捕获拦 save-session 自行落库关窗,其余一律放行给 app.js(不复刻其校验);字段有改动的路径包装 ivUpsertSession,原 upsert resolve 后再写总结/标签,确保 app.js 自己的 .then→m7Load 能拉到新标签
- 库函数包装"先原逻辑后增强"时,原函数提前 return(如 alreadyPending 早退)会绕过增强→增强代码放在确认主操作成功之后,早退分支原样透传(SQL #40 §2)
- 修正闭包状态计数缺陷(ZO_M7 等不可达):包装 API 方法(ivSearch 模式)+MutationObserver 盯 #page-interviews+搜索态判据;同一 API 多调用点(全局搜索页同源)须校验 query 与页面 h3 一致才覆盖(批121)
- QA 报计数不更新先多路径复测:批121 实测均正确,未复现不盲改,只加幂等重绘守卫(render/change 后重跑 paintFlow/paintAll)并披露未复现
- mod-core U.extLoad 有 `if (EXT.ready && !force) return` 缓存闸,写路径只调 refresh() 会 EXT 永久 stale→在 ZF_MOD.api.refresh 链前置 extLoad(true)(mod-b112 wrapRefresh,一处覆盖全部 EXT 消费方)
- 导入未识别痕迹写入收口:镜像处理器汇到 SB.rpc(fn_apply_import),改写 p_plan 只能包 SB.rpc 层;mod-b84.rebuildPlan 重算 newPending(取 parsed.unrecognized),回填按文本匹配非序位(BUG-088 行顶偏);update 口径:节点 tags 仅当 jsonb_typeof(r_node->tags)=array 才覆盖(合成 op 不得带 tags);区块按 (node_id,type,coalesce(title,'')) 匹配命中即 append;newPending(source_type=inbox) 只存 text 无 source_id;新建区块=v_batch;update targetId 须已存在 uuid
- fn_search 会命中资料正文:留档原稿带批次号与全文,剥离段落会被 fn_search 落在 groups.others 而 v_blocks 命中 0→「零残留」按区块口径核(blocks=0)
- fn_material_add 无 tags/batch 参:批次号只能进标题与正文(标题带「(批次 <uuid>)」,正文写「导入批次号:<uuid>」+全文),fn_search 按正文反查;正文默认脱敏(content_masked),回看需 fn_material_reveal(p_id)
- 线上函数存在性须按签名调:具名参数函数空参体调会被 PostgREST 报 PGRST202(只「无参或单 jsonb 参」);fn_material_update/fn_material_delete/fn_type_keys 实测不存在,须置灰降级(标题带 __probe_ 前缀)
- BUG-221/BUG-215 原生日期 picker 点日期格误关弹窗(批134 施工线1,根因已实锤):Chromium 原生 date picker 气泡不属于页面 DOM,CDP/自动化环境(及部分真实环境)点气泡内日期格时指针事件穿透到气泡下方的页面元素——日历向上弹出溢出 .modal 盒时,穿透点击的 target===.modal-backdrop→命中外侧点击关闭(index.html:1407 静态 backdrop 冒泡 `if (event.target === backdrop) closeModals()`/M7 zoIvModal* 冒泡/U.openModal .zfmod-backdrop/mod-project modalEl 冒泡+document 捕获),弹窗连同已填字段被销毁;QA 无障碍树 ref 精确点击同现即此。修法=挂起态守卫(不动任何既有监听):mod-core date 系 input pointerdown 挂起;守卫查询只读不解除——同一次穿透 click 会被多个监听者先后 consult(mod-project 的 document 捕获+modalEl 冒泡),一次性解除会让后一个把关窗放行,解除统一由 mod-core pointerdown 处理器的 setTimeout(0) 在事件序列结束后做;键盘录入路径(input/change)与 Esc/Enter/Tab 即时解除,未挂起的正常遮罩点击关闭不受影响。b134x 的 document 捕获 stopPropagation 挡得住元素级冒泡监听,挡不住更早注册的 document 捕获监听→mod-project 的 document 捕获关窗路径只能在文件内接守卫

- BUG-200 对比选择器题目标签不进池(批124/127):m7Load() 只拉 v_interview_sessions+回收站,从不拉 ivQuestions;ZO_M7.questions 仅打开场次后赋值;m7TagPool() 只 take(sessions)/take(questions)→空池 toast+return(先置 ZO_M7.edit={kind:cmp})。修法(mod-b127):window 捕获拦 #compareAnswersBtn→拉 v_interview_questions 全量→按 id 并集进 ZO_M7.questions→同步 replayClick→还原;拉取失败不并集直接重放;session 标签路径勿动
- 来源分区是聚合区(批127):#zfSourcePartition 由 zoSrcPartitionRender 渲染(data-block-id="agg:src"),其 .block-content 无 data-block-id→zoBlockAlwaysEnsure 读 bid 为空,分区头删除按钮不出。条目级模式:条目 .zf-src-item[data-block-id](真实 id 在条目上),.zf-src-top 为 flex 行;按条目注入按钮(mod-b127 paint,MutationObserver 盯 #page-knowledge 防抖),删除走 fn_block_delete(移动式软删,可 blocks_trash 找回),空态由 zoSrcPartitionRender 承载
- BUG-213 题目级挂标签无 UI(批131):后端早已支持(m7OpenTagModal 收 question,fn_interview_tag_add p_object_type=question,假 uuid 只报「问题不存在或已删除」),缺的是题目表单入口。修法(mod-b131):MutationObserver 盯 #zoIvModalQuestion,向 .modal-body 注入 .b131-tagblock(点选切 S.selected);池优先 fn_tag_list {}(返 {items:[{id,name,usageCount,canonicalName}],total,zeroUse},authenticated 可用/anon 42501),失败回退在用+本题已挂;包装 ivUpsertQuestion 按差量 ivTagAdd/ivTagDetach(question,qid,name),新题用 r.id
- BUG-214 整页重载进 #interviews 首刷假空态(批133):现象=面板停在 index.html 冻结文案「暂无面试场次」,而 ZO_M7.loaded=true/sessions 有真实场次/#interviewMain 为空(手动重进列表才渲染)。根因=冻结页 .position-note 只由 m7Shell() 隐藏,而 M7 首刷全站只有一条触发链 boot()→(await schema/loadAll/loadProfile/renderAll)→bootHash→m7OpenList→nav→ZF_UI.navigate 包装→m7RenderList;M7 自己的 ivSessions 在 zoM7Init 的 setTimeout 里早就绪,渲染却被 boot 的 await 链挂住→修法(mod-b133)=boot 链之外幂等重放 ZF_M7.bootHash();判据必须含 #interviewMain「无已落笔内容」(m7RenderList/m7RenderSession/它自己的加载·空态文案都会让判据转假),否则会把真空态改成假数据或与 boot 自己叠成重绘
- BUG-215 场次标签弹窗快照陈旧(批133):m7OpenTagModal 的 have 只读 ZO_M7.session.tags,而 m7SaveTag→ivTagAdd→m7Load(true) 只替换 ZO_M7.sessions、从不回写 session,新 session 由异步 m7RenderSession 落→重开弹窗早于返回即旧标签。修法取「就地更新」(mod-b133)=包装 ivTagAdd/ivTagDetach,成功回调同步 session/sessions/question/questions 的 tags,原 promise 原样返回;不改 m7OpenTagModal、不在开窗前加网络等待
- 整页重载复测别用 p.goto(同 URL 只改 hash 不重载,旧态假通过):先 goto('about:blank') 再 goto(BASE+'#interviews');且登录后 app 会 pushState 把 hash 改回 #dashboard/boot 深链失效,重载前必须重新带入 #interviews(批133 实测两坑都踩过)
- 保存语义易误判(批131):m7SaveSession 有「字段全无改动→没有改动,未提交」早退,m7SaveQuestion 没有(总 upsert 5 字段);故题目「只改标签」也会调 ivUpsertQuestion,包装一个入口覆盖三路径;勿照搬 session 的 window 捕获(正文为空被 app.js 拦下会误写标签)
- 三条线上复验口径(批128,勿再当缺陷报):①标签库 0 使用筛选(mod-tag applyFilter)是置 .zf80-row hidden=true 而非移 DOM,按 row.hidden 判可见,querySelectorAll 含隐藏行;②关联页类型组只渲当前节点出边(app.js BUG-128 mine=from_node===current.nodeId),复验须先设 p_from=当前 nodeId;③快照页数据窗=最新 50 条(mod-b74 API.versions(f,50)),b103 chips 计数与未归属模块筛都在窗内,指定模块才走 fn_version_list 服务端全库,底账比对须同 p_limit;.zfB103Mile 只装饰窗内卡片
- 冒烟登录 mock 竞态(批132 实测):index.html 内联假 handler(原型 mock:清空密码直接 navigate('dashboard'),零网络请求)在 app.js CLICK capture 派发器装载完之前先命中→登录闸必须 `!!(window.ZF_API && window.ZF_MOD && document.querySelector('#lockEmailInput'))` 就绪后再点 #unlockBtn,否则走 mock 拿假解锁;慢网下 ZF_MOD 就绪要数分钟,等待窗给 240s
- 慢网模块装载时序(批132 实测):ZF_MOD_FILES 30+ 模块串行装载(app.js 注册表/ loadMods),后位模块的全局探针(如 mod-m6 的 window.ZF_M6X)出现远晚于页面可用→冒烟调模块探针前先 waitFor 该模块全局变量存在再 probe,勿直接调用(undefined)
- 沙箱线上冒烟环境(批132 实测):平台自带浏览器占 9222 端口,线上冒烟须起独立端口(9333 等);沙箱 shell 会等所有子进程,nohup/& 不真分离会卡死整轮→用 run_detached.py 双 fork 守护;github.io 站点时快时慢,登录前等待窗 120s 会偶发超时,放宽到 240s
- 探针假阳性(批 M2 施工线2 实测):探测 RPC 的失败分支只判"函数缺失"会把 401/未登录当成"函数存在"→未登录时闸门误开、写库按钮误亮;探针须三态(null=结论未定/true=就绪/false=缺SQL),鉴权错误一律留 null,登录后再探
- ZF_MOD_FILES 注册数组的"逗号+注释+逗号"是空洞(批 M2 施工线2 实测):写成 `'bxx',  /* 注释 */,` 会多出一个 undefined 槽→加载器请求 app/mod-undefined.js 全站 404;注册行只允许"名字+注释+末尾一个逗号";rebase 重放易把上游逗号挪到注释前,每次核数组长度与有效项数相等
- 复制目标候选=同模块节点去掉源子树(批 M2 施工线2 实测):单节点模块、或复制源是该模块根节点时,目标下拉只剩「（顶层）」,属正确行为不是缺陷;断言要按模块实际节点数算,勿写死 >=2
- 冒烟判"零异常"要用基线白名单(批 M2 施工线2 实测):应用既有 RPC 报错(fn_node_bookmark_set 400 / fn_link_delete 400 / fn_type_keys 404)是历史行为,须在干净 origin/main 工作树实测采集非 2xx 集合作白名单,再断言本批不新增非 2xx 端点
## 七、工程实践：一次通过率纪律

1. **小批次**：一个 run 只装一组同源改动 + 一次冒烟 + 一次部署；大批次撞上限只能断点续跑，返工几乎都出在这里。
2. **开工先取证**：动手前先验证任务书前提——产库真实状态、目标文件是否存在；凭记忆施工等于埋雷。
3. **文档预习**：先读本手册 + 数据字典再动手，消灭在 611KB app.js 里翻函数的摸索时间。
4. **探测降级**：功能代码先探 RPC 是否存在，不存在走降级路径并明示，不报错、不伪造可用；SQL 未执行不阻塞前端交付。
5. **证据驱动交付**：每条修复带「操作→观察→结果」三段证据，外加远端 HEAD 指纹核对；复验不过不许标 done。
6. **SQL 版本链**：schema_version 守卫 + 按文件自带版本链排序执行，单事务内可安全回滚。
7. **测试夹具**：夹具自声明前缀 + 测前测后基线对账；夹具残留不当真 bug 去修。
8. **派单自带验收标准**：每批写清「怎样算修好」，开发不猜、QA 不吵。


---

## 八、M2 施工线2 补充（批次 M2 施工线2 · 2026-12-13）

本节回写自批次 M2 施工线2（范围变更后仅剩 M2-F07 复制节点或子树），供后续施工线复用。

### 8.1 模块清单增补

- **mod-b91**（`app/mod-b91.js`）：M2-F07「复制节点或子树」写库闸门三态化（**未新增模块，`app/app.js` 本批零改动**）。
  - 两种复制模式沿用既有口径：`full`＝结构 + 内容（正文区块一并复制）、`structure`＝仅目录结构（不带正文）；默认 `full`。
  - 复制目标候选＝**同模块节点去掉源子树**，首项固定为「（顶层）」。
  - 闸门三态：`S.probe.copy`＝`null`（结论未定：未登录/探测中）/ `true`（数据层就绪）/ `false`（缺 SQL 降级）。对应按钮文案：就绪＝「确认复制」；未定＝「检测数据层中…」；缺 SQL＝「待后台更新后可用」且按钮 `disabled`。
  - 降级态仍保留可交互演示面：模式单选可切、目标下拉可选、预检可点、弹窗不因预检失败而关闭；仅「确认复制」置灰。与合并弹窗 `applyMergeDegraded()`（批135）同模式（横幅 + 置灰 + 就地刷新，不关窗）。
  - 对外只读探针：`window.ZF_B91.state = { probe: {move, copy, merge}, copyGate }`，供 QA / 冒烟观测闸门态。

### 8.2 排错手册增补

已在 §四 同步补 4 条，此处只强调要点：

1. **探针假阳性**：`probe()` 失败分支若只判「函数缺失」，未登录时的 401 会被当成「函数存在」→闸门误开、写库按钮误亮。鉴权错误必须留 `null`（结论未定），登录后重探。
2. **注册数组空洞**：`'bxx',  /* 注释 */,` 多一个逗号即产生 `undefined` 槽；rebase 重放常把上游逗号挪到注释前，须每次核 `ZF_MOD_FILES.length` 与「有效项数」相等。
3. **复制目标候选口径**：源为模块根时目标只剩「（顶层）」是正确行为，断言须按模块节点数算。
4. **零异常断言要用基线白名单**：既有 RPC 报错（见 8.3）是历史行为，先在干净工作树采集非 2xx 集合再比对。

### 8.3 产库实测记录（2026-12-13）

按具名签名调用 `POST /rest/v1/rpc/fn_node_copy`（参数 `p_node` / `p_target_parent` / `p_mode` / `p_renames` / `p_dry_run`）：

- 产库响应 **HTTP 404**，`code=PGRST202`，`details=Searched for the function public.fn_node_copy with parameter … in the schema cache` → **SQL #32 未执行**，`fn_node_copy`（及同批 `fn_node_move` / `fn_node_merge`）均不存在。
- 结论：M2-F07 只能按「探测降级」交付——入口可交互演示、确认写库置灰 +「待后台更新后可用」，**禁止直写表、禁止新起草 SQL**。
- 浏览器实测非 2xx 基线（干净 `origin/main`=fc36c59 工作树对照采集，属历史行为非本批引入）：
  - `fn_node_bookmark_set` → 400 `P0001` 节点不存在或未指定
  - `fn_link_delete` → 400 `P0001` 来源节点不能为空
  - `fn_type_keys` → 404 `PGRST202`（服务端无该函数，前端已按缺 SQL 置灰降级）

### 8.4 附A 增补（函数定位索引）

- `app/mod-b91.js｜M2｜复制子树写库闸门`：`probe()`（三态探针）、`isAuthErr()` / `isMissingRpc()`（错误分类）、`copyGate()`（闸门口径）、`applyCopyGate()`（就地刷新按钮态与横幅）、`openCopyModal()`（复制弹窗装配）、`copyTargetOptions()`（目标候选＝同模块去源子树）、`doCopyPrecheck()`（预检，dry_run）、`doCopy()`（写库，含降级守卫）、`publishState()`（对外只读探针）。

### 8.5 附B 增补（我要改 X 看哪里）

- 改复制模式（仅结构 / 结构加内容）→ `app/mod-b91.js` 的 `openCopyModal()`（`zfB91Mode` 单选，`full` / `structure`）。
- 改复制目标候选范围 → `app/mod-b91.js` 的 `copyTargetOptions()`。
- 改写库闸门口径或降级文案 → `app/mod-b91.js` 的 `copyGate()` / `applyCopyGate()`（`COPY_SQL` 常量即「SQL #32·fn_node_copy」）。
- 改探针三态语义 → `app/mod-b91.js` 的 `probe()` / `isAuthErr()`。
- 改「重新探测」行为 → `app/mod-b91.js` 的 `reprobe` 分支（复制态保持弹窗打开，就地刷新，不关窗重开）。
