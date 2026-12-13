# 知返 · 开发手册(DEV_HANDBOOK)

读者:开发/QA。目标:不翻 app.js 即定位入口与现成调用;字段级台账以云文档数据字典(E1ZgdI3ZmodwWlxMpyUcsS5rnjg)为准。

## 〇、使用说明

- 开工三步:① 读"〇/一/附A"定位活在哪;② 查"二/六"拿现成调用;③ 改完按"四"自查
- QA 定位:附A「入口」列=页面+控件;附B「我要改 X 看哪里」按症状查锚
- 手册没覆盖才可直读源码;新发现按一行格式补回对应章节,不新建文件/云文档
- 开工自查五条:① 读过对应章节;② 模块落点(新代码进 app/mod-*.js,app.js 只加注册行,index.html 冻结);③ 函数/RPC 按签名探(见"四");④ SQL 执行状态(config.schema_version);⑤ 改前 grep 附A 锚

## 五、架构总览

- 形态:GitHub Pages 静态前端(index.html+app/*.js)+ Supabase(Postgres+RLS+RPC);无构建,推送即部署
- 红线:浏览器不直连业务表——读走 v_* 视图,写走 fn_* RPC(security definer);RLS 全开;七张零授权表见"三"
- 加载:index.html 只引 config/sb/parser/api/app 五 js;app.js 尾部 ZF_MOD_FILES 注册 mod-*.js;模块 IIFE 走 ZM.define(name,{init})
- 数据流:api.js → SB.rpc/SB.table(sb.js 裸调 rest/auth,无 SDK)→ RPC/视图 → D 缓存 → renderAll 重绘
- 登录:邮箱验证码/密码(session 存 localStorage zf.session.v1);401 → zf:unauth 回锁屏
- 乐观锁:blocks/nodes 带 rev 列(#20);b94 包装 SB.rpc 自动注入 p_expect_rev;冲突提示见"四"

## 一、模块清单

格式:文件｜管什么｜入口｜读写。★=带 p_expect_rev;函数级位置见附A

基座:

- config.js｜ZF_CONFIG(Supabase URL+publishable key)
- sb.js｜会话与 rest/auth 裸调,暴露 window.SB
- parser.js｜模板解析纯函数 root.TemplateParser(单测 tests/parser.test.cjs)
- api.js｜window.ZF_API:全部 RPC/视图包装,唯一数据口
- app.js｜16 页面路由+renderAll/boot/loadAll/showLock/openNode+toast/nav/when+命令面板;逐函数见附A
- app.js·M7 段｜面试库 V1~V4+弹窗+节点页项目组｜interviews 路由｜fn_interview_*
- app.js·QA452 段｜导出脱敏(maskedBlocks)｜data 页导出｜fn_export

模块(按注册顺序):

- mod-core｜公共层 ZM.u(见"六")+date picker 挂起态守卫+遮罩穿透拦截(b138 自 b134x 前移,探针 U.pickerBackdropGuard),无界面
- mod-tag｜M3-F20/F22｜标签改名/合并/计数筛选｜标签库｜fn_tag_*
- mod-it04｜IT-04｜未连接提及一键建链｜关系页第三页签｜fn_relation_create
- mod-it05｜IT-05/06｜±1 跳图谱浮层｜首页窄条+节点页关联区｜读 v_relations/v_nodes
- mod-it13｜IT-13｜结构热度榜(默认关)｜面板开关｜读 v_relations
- mod-it02｜IT-02｜问答对条目｜节点页问答对区块｜fn_block_items_set★
- mod-it03｜IT-03｜引用三态 render_mode｜节点页引用区块｜fn_block_render_mode_set★
- mod-it10｜IT-10｜node_role 枚举+徽标｜节点页详情｜fn_node_role_set★
- mod-it11｜IT-11｜source_anchor 页内段锚｜节点页出处区块｜fn_block_source_anchor_set★
- mod-it12｜IT-12｜自测入口(不落库)｜区块标题右侧｜只读
- mod-it14｜BUG-146~152｜关联写入链路｜关联弹窗｜fn_link_create/fn_relation_update/extra_set
- mod-it15｜DEV-04/06/07｜来源/别名/块引用/块属性｜节点页信息组｜fn_node_update/fn_alias_*/fn_block_extra_set★
- mod-it16｜BUG-161｜节点页右侧信息栏｜只读
- mod-it17｜BUG-157｜附件增删查+预览｜it16 附件区｜fn_attachment_*+桶 node-attachments
- mod-it18｜BUG-156/180｜事件流渲染(分类/去重)｜快照页流水+足迹｜读 v_events
- mod-it19｜BUG-179｜待连接删除三态门禁｜待连接每行｜fn_link_delete(#24 探测)
- mod-it20｜M3-F13/M9-F31｜区块来源四字段/推断徽标｜区块"来源"｜fn_block_source_set★(#25)
- mod-it21｜M3-F10/F26｜类型字典/块尾属性/复制/移动｜自定义扩展区｜fn_block_copy/relocate(#9v2)
- mod-it22｜M3-F11/F16/BUG-181/183｜表格行列增删/节点删除｜节点页｜fn_node_trash★
- mod-it23｜M4-F08~F11｜失效标红/可信度筛选/去重｜关系页｜fn_relation_*
- mod-b74｜M5-F04/M1-F11｜书签互斥/空态模板/快照筛选｜节点页书签按钮｜fn_node_bookmark_set(#26 探测)
- mod-b75｜M2-F10/M5-F12｜模块改名/归档预演/事件流水｜快照页页签｜fn_module_impact
- mod-b76｜M8/M9｜收件箱撤回/导入微调/资料提示｜收件箱+资料卡｜fn_material_add/update(#28);撤回按 fn_pending_reopen 返回体判
- mod-b77｜M9-F26/F35｜搜索高亮+定位命中区块/导出模板版本行 v2｜搜索页+数据页导出｜只读
- mod-b84｜BUG-184/182/185｜导入横幅/镜像双写/备份预检对账｜导入页+数据页｜fn_apply_import/fn_backup_full/fn_create_version
- mod-b86｜M8/M9｜资料按模板拆目录/老化分流/逐节点策略覆盖(F13)/备份提醒(F22)｜首页+资料页+导入页+数据页｜fn_material_link/fn_stats/fn_backup_full/fn_apply_import
- mod-m6｜M6-F02/F11｜项目两日期必填/自定义字段｜项目详情页｜fn_project_field_upsert/delete(#29 探测)
- mod-m6x｜M6-F07/F09/F10+114｜产出物/盲区面板｜项目详情页｜fn_project_deliverable_*/blind_*(探测降级)
- mod-b91｜M2/M3+BUG-206｜拖拽/复制子树(full=结构+内容,structure=仅结构,默认 full)/拆分/合并过户(见"四")｜模块页节点树｜fn_node_move★/copy★/merge★(#32)+fn_block_relocate
- mod-b91·写库闸门三态｜probe=null/true/false;缺 SQL 时演示+置灰+横幅;探针 window.ZF_B91.state
- mod-b94｜IT-09/IT-07｜SB.rpc 乐观锁注入+冲突提示;标签层级树｜标签库"层级"｜fn_tag_parent_set(#33 探测)
- mod-b104｜M9-F36｜三处渲染同源/改名不改存储值/locked 禁删｜新区块栏+关联弹窗｜fn_type_*(#36 探测,缺 SQL 回退 it21)
- mod-project｜M6｜项目库主体(含 fmtLocalDay 本地日渲染,见"四"BUG-225)｜projects/project-detail 路由｜fn_project_*+v_projects
- mod-b113｜M9-F30｜AI 整理稿痕迹+原稿留档+批次号反查｜导入页后处理｜fn_apply_import/fn_material_add/fn_search
- mod-b121｜M7-F08/BUG-156｜面试搜索计数修正(ivSearch 包装+observer)+幂等重绘守卫｜面试页｜零 SQL
- mod-b127｜BUG-200｜题目标签补池+来源区条目独立删除｜面试列表/节点页来源区｜fn_block_delete(#10 既有)
- mod-b131｜BUG-213｜题目弹窗 .b131-tagblock 多选+差量落库｜题目弹窗｜fn_tag_list/fn_interview_tag_*(#14 既有)
- mod-b133｜BUG-214/215｜首刷假空态幂等重放+场次标签快照同步｜面试页｜零 SQL
- mod-b134｜M7-F01｜整场复盘总结(textarea≤4000)+表单标签｜场次弹窗/详情页｜fn_interview_session_summary_set(#41)
- mod-b134x｜BUG-221/215/234/235｜picker 穿透误关弹窗守卫探针(delegated 标记)+旧缓存兜底安装,拦截本体在 core｜M6 弹窗+日期输入｜零 SQL
- mod-b224｜BUG-224/M6-F09(批135,撞名按缺陷号命名)｜盲区面板补「转新节点」:两态条目行注入按钮(data-bid 锚定,包装 ZF_M6X2.scan+observer 防重绘),弹窗选模块/父节点/标题/正文→createNode→createBlock→projectLinkNode(note 必填)→resolve(本机 resolveBlindItem+nodeId;库端 blindResolve assign)｜项目详情页盲区面板｜fn_node_create/fn_block_create/fn_project_link_node(#17)/fn_project_blind_resolve(#31),零新 SQL
- mod-b139｜BUG-226~229(批139)+BUG-226路径C/BUG-236(批142)+BUG-237①(批144)｜项目详情:深链接管/历史回退深链重放(replayPopDeep)/失败空态清残留/横幅 deleted_at 优先+双态横幅去重(dedup)/关联下拉滤已删/手势采集 isTrusted 闸(userActed 只认真实用户事件,非受信计入 untrusted)｜项目详情页+关联弹窗｜零新 SQL
- mod-b139｜BUG-226~229(批139)+BUG-226路径C/BUG-236(批142)｜项目详情:深链接管/历史回退深链重放(replayPopDeep)/失败空态清残留/横幅 deleted_at 优先+双态横幅去重(dedup)/关联下拉滤已删｜项目详情页+关联弹窗｜零新 SQL
- mod-b205｜BUG-205(批205)｜操作流水面板扩窗(破「最近40条」):v_events 只读视图 PostgREST keyset 分页(created_at=lte 锚点,每页200条,零新 RPC),统一事件仓库 fullList()=基窗(D.events∪b75大窗取长)∪older 合并写回 D().events 令筛选作用于全量;状态视图续接 it18 slice帽以外(#zfB205FlowMore)、全部事件视图续接 b75 帽以外(#zfB205AllMore)+移除「仅显示前200条」提示+见底计数改「库内全量」;续接起点=DOM实测原生行数(.event-row:not(.zfb205-row)/#zfb75Rows .zfb75-row)非固定帽;操作条五态(未就绪「流水加载中」/加载更早/加载中/失败重试/见底,批205r 竞态修复:baseReady() 前置 atEnd、initCount 基窗首次非空才落定;批205s 二轮:ensureStyle CSS 反写修 :not 误配恒隐藏、计数两段式「已加载 N 条」/「共 N 条（库内全量）」、空库 baseLoaded() 判到底、observer 补 attributes 盯 class 切换);三层接管(门面包装+render监听+observer)+签名幂等｜状态与快照页·状态变更流水面板｜零新 SQL(纯 REST 分页)


## 附A、函数定位索引

用法:锚=文件内唯一命中特征行(不写行号);列序=入口｜对外暴露｜关键内部函数;先查附B

### app.js 内部(16 页面路由 + 核心段)

- app.js｜16 路由 `function renderDashboard`/`function renderModule(`/`function renderModuleEmptyState`/`function renderTree`/`function renderKnowledge`/`function renderRelations`/`function renderRepairs`/`function renderPending`/`function renderSnapshots`/`function renderInbox`/`function renderRecycle`/`function renderSearch`/`function renderImportConflicts`/`function renderBatches`/`function renderData`/`function renderGaps`;总绘 `function renderAll`;启动 `async function boot`;全量 `async function loadAll`;锁屏 `function showLock`;节点 `function openNode(`/`function openNodeRaw`;提示 `function toast`;跳转 `function nav`;时点 `function when`;D 缓存 `var D = { modules`;注册表 `var ZF_MOD_FILES`;命令面板 `function renderCommand`

### 各 mod 模块

- b103｜`define('b103'`｜`ZF_B103 =`｜`function paintRule`/`function paint(`/`function openDelete`
- b104｜`define('b104'`｜`ZF_TD36 =`｜`function fetchDict`/`function paintBlockType`/`function probe`
- b112｜`define('b112'`｜`ZF_B112 =`｜`function openMatDel`/`function storageDelete`/`function probeMat`
- b113｜`define('b113'`｜`ZF_B113 =`｜`function renderPanel`/`function schedulePaint`/`function paintSummary`
- b121｜`define('b121'`｜`ZF_B121 =`｜`function fixIvCount`/`function wrapIvSearch`/`init(`
- b127｜`define('b127'`｜`ZF_B127 =`｜`onCompareClick(`/`function doDelete`/`function fetchAllQuestions`
- b131｜`define('b131'`｜`ZF_B131 =`｜`function inject(`/`function tick(`/`function wrapUpsert(`/`function syncDiff(`/`function loadDict(`/`function blockInner(`｜探针 ZF_B131.state
- b134｜`define('b134'`｜`ZF_B134 =`｜`function inject(`/`function onSaveClick(`/`function paintDetail(`/`function writeAll(`｜探针 ZF_B134.state
- b133｜`define('b133'`｜`ZF_B133 =`｜`function needPaint(`/`function fire(`/`function wrapTagApi(`/`function applyTag(`｜探针 ZF_B133.probe()
- b74｜`define('b74'`｜`ZF_BT74`｜`function renderSnapshotList`/`function paint`/`function probeRpc`
- b75｜`define('b75'`｜`ZF_B75 =`｜`function impactOf`/`function paintAll`/`function wrapApi`
- b76｜`define('b76'`｜`ZF_BT76`｜`BLOCK_TYPES =`/`function renderLedger`/`function doRawSave`
- b77｜`define('b77'`｜`ZF_BT77 =`｜`function searchQuery`/`TEMPLATE_VERSION =`/`function initSearchHighlight`
- b84｜`define('b84'`｜`ZF_B84 =`｜`function rebuildPlan`/`function doImportWrite`/`function onConfirmImport`
- b86｜`define('b86'`｜`ZF_B86_INFO`/`ZF_B86_APPLY_PLAN_OVERRIDES`｜`AGING_DAYS =`/`BACKUP_DAYS =`/`function renderStrategyPanel`/`function openAgingModal`/`function globalStrategy`/`function exceptionMap`/`function applyOverridesToDom`/`function backupInfo`/`function ensureBackupBanner`/`function installBackupWatcher`
- b91｜`define('b91'`｜`ZF_B91 =`｜`function renderCopyPlan`/`function openMoveConfirm`/`function openMergeModal`/`function doSplit`/`function htmlSplitParts`/`function applyMergeDegraded`
- b91·复制子树｜`function openCopyModal(`｜`function copyTargetOptions(`｜`function copyGate(`/`function applyCopyGate(`/`function doCopy(`/`function doCopyPrecheck(`/`function publishState(`/`function probe(`/`function isAuthErr(`/`function isMissingRpc(`｜探针 ZF_B91.state
- b94｜`define('b94'`｜`ZF_B94 =`｜`function revOf`/`function paintTree`/`function probe`
- b95｜`define('b95'`｜`ZF_B95 =`｜`syncCheck =`/`function curMod`/`function pageModuleTitle`
- core｜`'core'`｜`U.pickerArmed =`/`U.pickerSuppressClick =`/`U.pickerBackdropGuard =`｜`function q(`/`function qa`/`function one`;picker 守卫 `var PICKER = { armedAt`/`releaseOnClick = true;`;遮罩拦截监听锚 `U.pickerBackdropGuard = true;` 上方 addEventListener
- b134x｜`define('b134x'`｜`ZF_B134X =`｜兼容兜底捕获守卫(锚 `function install(`)｜探针 ZF_B134X.guardOn/delegated(b138 起拦截在 core,delegated=true)
- b224｜`define('b224'`｜ZF_B224 幂等注册 `if (window.ZF_B224) return;`｜`function inject(`/`function openTonode(`/`function doConvert(`｜探针 ZF_B224._state(lastConvert)
- b139｜`define('b139'`｜`window.ZF_B139 = {`｜`function takeover(`/`function replayPopDeep(`/`function clearResidue(`/`function patchBanner(`/`function filterLinkDropdown(`/`function onGesture(`(批144 isTrusted 闸)｜去重计数 B228.deduped/重放计数 POP.fired(探针 replay 区)/非受信计数 TK.untrusted(探针 takeover 区)
- b139｜`define('b139'`｜`window.ZF_B139 = {`｜`function takeover(`/`function replayPopDeep(`/`function clearResidue(`/`function patchBanner(`/`function filterLinkDropdown(`｜去重计数 B228.deduped/重放计数 POP.fired(探针 replay 区)
- b205｜`define('b205'`｜`window.ZF_B205 = {`｜`function loadOlder(`(keyset翻页)/`function fullList(`(统一仓库)/`function afterFlowPaint(`(状态视图续接)/`function afterAllPaint(`(全部视图续接)/`function probe(`｜翻页计数 st.fetches/见底 st.reachedEnd｜竞态三件套 `function baseReady(`/`function atEnd(`/initCount 落定(`st.initCount == null && baseList()`);205s 增补 `function baseLoaded(`(空库判据 D.stats!=null‖b75 events 是数组)/`function ensureStyle(`(CSS 反写:默认 none+section.zfb75-all 正向 block!important)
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

- 导出 b77 `TEMPLATE_VERSION =`；搜索 b77 `function searchQuery(`；快照 b75 `function impactOf(`；标签 tag `function mergedOf(`；关联 it14 `function doCreateRelation(`；待连接 it19 `function probe(`；收件箱 b76 `BLOCK_TYPES =`；资料 b86 `AGING_DAYS =`；项目 project `ZF_M6 = M6;`；面试 b121 `function fixIvCount(`；对比选择器 b127 `function onCompareClick(`；来源条目删除 b127 `function doDelete(`；节点树 b91 `ZF_B91 = {`；区块 it21 `function paintTypeBar`；类型字典 b104 `function fetchDict(`；登录与路由 app `function showLock(`；乐观锁 b94 `function revOf(`；导入 b84 `function rebuildPlan(`；附件存储 it17 `function storageUpload(`；事件流 it18 `function paintFlow(`；来源视图 it20 `function srcSave(`；题目挂标签 b131 `function inject(`(池 `function loadDict(`)；题目标签落库 b131 `function syncDiff(`；整场总结/表单标签 b134 `function inject(`(落库 `function writeAll(`)；面试首刷假空态 b133 `function needPaint(`(重放 `function fire(`)；场次标签快照 b133 `function applyTag(`；节点来源 it15 `function paintSrcView(`；块历史 it22 `function paintBlockTimes(`；关系置信 it23 `function saveWithDedup(`；日期弹窗被遮罩误关 core `var PICKER = { armedAt`(遮罩拦截同文件 `U.pickerBackdropGuard =`,b134x `define('b134x'` 仅探针/旧缓存兜底；M6 弹窗自身两条关闭路径 project `function pickerSuppress(`；盲区转新节点 b224 `function doConvert(`(注入 `function inject(`)；复制子树 b91 `function openCopyModal(`(目标 `function copyTargetOptions(`;闸门 `function copyGate(`)；面试时间时区 app `function m7LocalToUtcIso(`(保存 `function m7SaveSession(`;问题引用日期 project `function fmtLocalDay(`；项目深链接管 b139 `function takeover(`；历史回退深链重放 b139 `function replayPopDeep(`；失败空态清残留 b139 `function clearResidue(`；删除态横幅 b139 `function patchBanner(`；关联下拉滤已删 b139 `function filterLinkDropdown(`；导入逐节点策略例外 b86 `function exceptionList(`(例外定义)/`function globalStrategy(`(全局默认口径)/`function renderStrategyPanel(`(例外面板渲染)/`function applyOverridesToDom(`(例外回填)；备份提醒与计时 b86 `function backupInfo(`(双时钟口径)/`function ensureBackupBanner(`(横幅文案与阈值)/`function installBackupWatcher(`(备份成功本地打点)/`function dismissBackup(`(关闭键按备份周期)；流水扩窗 b205 `function loadOlder(`(keyset锚点 `oldestTs(`)/`function syncD(`(合并写回 D.events)



## 二、接口手册

模块间门面(ZF_AT17 等 ZF_* 探针非业务接口):

- ZF_MOD.api｜宿主:q/qa/D/current/API/toast/nav/when/nodeById/nodeLabel/moduleNodes/blockByType/blocksOf/openNode/refresh/render
- ZM.u(mod-core)｜公共工具见"六"
- ZF_API.call(fn,args)/read(view,query)/list｜模块调 RPC/视图三口(自带登录守卫)
- SB.rpc(fn,args)｜最底层 RPC;b94 在此注 p_expect_rev,业务走 ZF_API 不直调
- TemplateParser.parseTemplate(text)｜模板解析
- ZF_EV.label/classify/flowRows/nodeName｜事件渲染共用(it18 暴露,b75 复用)
- ZF_B121.fixIvCount/guardFlow/lastSearch｜面试搜索与流水计数守卫探针(b121,冒烟用)
- ZF_REL52.save(obj)｜关联保存统一入口(it14)
- ZF_B86_APPLY_PLAN_OVERRIDES(plan)｜导入逐节点策略例外钩子(b86 注册,b84 调用;按"编号+标题"文本键优先匹配,索引兜底)
- ZF_B86_INFO｜b86 探针:version/agingItems/backupInfo/backupDismissState/exceptionMap/globalStrategy/state/applyOverrides
- ZF_M6｜项目库门面 openDetail/view/_state(m6/m6x 用)

RPC 清单(写函数均 security definer):

- 模块:fn_module_create/update/archive/delete/reorder/impact
- 节点:fn_node_create/update★/trash★/restore/set_status★/open/role_set★/bookmark_set(#26)/skeleton_apply/move★/copy★/merge★(#32)
- 区块:fn_block_create/save★/rename★/move★/relocate★/delete★(回收站)/restore/copy/reveal/set_sensitive/extra_set★/extra_clear★/items_set★/render_mode_set★/source_anchor_set★/source_page_set★/source_set★(#25)/import_is_duplicate
- 关联:fn_relation_create/update(p_expect_note)/delete/extra_set/extra_keys/repoint/revive_one/create_to_project
- 待连接:fn_link_create(#22,幂等)/fn_link_delete(#24)
- 收件箱:fn_inbox_add/pending_list/pending_resolve/resolve_node/reopen/delete/restore/deleted_list/handled_list
- 资料:fn_material_add/link/unlink/split/recount/reveal;线上无 fn_material_update/delete(PGRST202)→置灰降级
- 标签:fn_tag_list/upsert/rename/merge/delete(仅解绑)/purge_unused/parent_set(#33)
- 附件:fn_attachment_register(幂等)/list/delete;对象读写走 Storage API
- 版本/批次:fn_create_version/version_list/version_scope/version_note/version_view/version_rollback/batch_list/batch_undo/batch_template_set
- 导入导出备份:fn_apply_import/export(脱敏)/backup/backup_full
- 搜索统计事件/复习:fn_search/stats/event_add/review_add/review_due_list
- 面试(#14):fn_interview_search/compare/upsert_session/upsert_question/upsert_answer/set_standard/tag_add/tag_detach/relation_create/relation_remove/delete/restore/purge(+#41 fn_interview_session_summary_set)
- 项目(#17/#29):fn_project_upsert/delete/restore/archive/purge(p_confirm)/result_upsert/result_delete/link_node/link_remove/search/stats/field_upsert/field_delete
- 预留未执行(探测降级):fn_project_deliverable_*(#30)/fn_project_blind_*(#31);前端已接线(mod-m6x b114),产库执行即激活

视图读口:各主表同名 v_*+v_block_ext/v_node_ext(含 rev)/v_pending_live/v_relation_repairs/v_tag_usage+v_interview_session_ext(#41);anon 全拒,敏感正文只出遮罩

## 六、共通函数

- ZF_MOD.on/emit｜ready/render 加载与重绘广播｜全部
- ZM.u.esc(s)｜HTML 转义｜全部
- ZM.u.style(id,css)｜注入 <style>(改样式合法通道)｜it16/it22
- ZM.u.openModal/close/closeAll/isOpen｜浮层骨架｜it19/b91
- ZM.u.onAct(ns,fn)｜data-* 事件分发｜各弹窗
- ZM.u.localGet/localSet｜localStorage 包装｜it13/it21/m6x
- ZM.u.ext()/extLoad(force)｜v_block_ext/v_node_ext 缓存(b94 取 rev 注锁)｜it12/b94
- ZM.u.nodeOf/label/blocks/blockById/hops(id,depth)｜D 速查与 ±N 跳｜it04/it05
- ZM.u.textOf(html)｜富文本→纯文本｜搜索/命中
- ZM.u.activeRoute()/pageShown(sel)｜路由判定｜各渲染闸
- ZM.u.pickerArmed()/pickerSuppressClick()｜日期 picker 挂起态只读查询(只读不解除)｜b134x/mod-project
- 测试:tests/parser.test.cjs(Node 直跑);冒烟 tools/smoke_*.cjs 不入库

## 三、数据字典速查

22 表速查;无标注=基线期(#1~#7),#N=引入该表/列的 SQL;零授权=只经函数;完整台账以云文档为准

- modules:章节;name/intro/sort_index/archived_at
- nodes:小节;module_id/parent_id/title/path/status/mastery/tags
- blocks:段落;node_id/type/title/content/content_hash/sort_index
- materials:资料;title/body/is_sensitive/status/material_type/tags
- attachments(#11/#23):附件,零授权;file_name/mime_type/storage_path/uploaded_by
- snapshots:快照;name/bookmark_node_id/distribution
- projects(#17):项目;name/company/start_date/end_date+background/responsibility/solution/deliverables/progress_note/retrospect(v_projects 27 列)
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
- config:键值;schema_version+各批自检报告;SQL42 审计键(见下)
- tags(#9):标签,零授权;name 唯一/definition/parent_id/merged_into
- actions(#9):动作,零授权;key/label/scope/enabled/handler/requires
- review_log(#16):复习流水(读 v_review_log)
- interview_sessions(#14):场次;company/industry/position/round/happened_at/result/my_choice/review_focus/review_highlight/review_weak/review_fit/tags/review_summary(#41)/deleted_at;读 v_interview_sessions(20 列)
- v_interview_session_ext(#41):仅 id/review_summary/updated_at,definer 视图,authenticated 可读、anon 拒

口径注释:

- interview_sessions.happened_at 类型 timestamptz:写侧必须「本地墙钟→UTC 瞬时」(new Date(v).toISOString()),读侧一律按浏览器本地渲染,禁止截 UTC 字符串取日期(前端 m7LocalToUtcIso/fmtLocalDay,见"四"BUG-225)
- config 审计键(SQL42 面试时间 UTC 校正配套):sql42_report=校正 before/after 明细与计数;sql42_applied_at=执行时刻兼二次执行闸门;sql42_backup=校正前快照/回滚依据

SQL 台账(#1~#7 见云文档;执行状态以 config.schema_version 与模块探测为准):

- #8 资料挂载;#9 tags/actions+fn_block_extra_set/clear(#9v2 加 fn_block_copy/relocate);#10 回收站+指纹账本;#11 attachments/node_alias/来源四字段
- #13/#15v2 函数批+source_page;#14 面试库;#16 复习(review_log+nodes 6 列);#17 项目库;#18 导出脱敏;#19 items/render_mode/source_anchor+node_role+v_block_ext/v_node_ext;#20 rev 乐观锁(zf_rev_bump+15 写函数 p_expect_rev);#21 v3 授权整改
- #22 pending_links.extra+fn_link_create;#23 v2 附件(4 列+桶+策略);#24 confidence+fn_link_delete;#25 fn_block_source_set;#26 bookmark_set;#27 关联三视图;#28 material_update(未执);#29 project_field_*(未执);#30/31 未执(b114 已接线);#32 fn_node_move/copy/merge(未执行,缺 SQL 降级);#33 未执行(标签父级);#35 version_tombstones+fn_version_delete;#36 type_dict+fn_type_*;#37 fn_material_split 四参;#38 fn_test_age_pending_item;#39 fn_material_delete(owner+p_confirm);#40 fn_pending_reopen 原子回滚(_bak40 包装);#41 review_summary+ext 视图+summary_set(upsert_session(id) 归属闸门)

## 四、排错手册

- a.current.moduleId 占位/陈旧:以为父的占位 UUID a1b2c3d4-… 建子节点报 P0001「父节点不存在或不属于该模块」→取 A().D.nodes 该行 module_id(b91 nodeModuleId)
- 部署指纹:curl --compressed 比 sha256;代理截断大响应时按字节数必误判
- storage.* 禁直写 DELETE(protect_delete 拦 42501):删对象走 Storage API,DELETE 带 JSON body '{}'(sb.js deleteAvatar 范式)
- RLS 全开;7 张零授权表不补表级授权,只补函数
- p_expect_rev 未传由 b94 从 ZM.u.ext() 注入;冲突报「该内容已被另一处修改」;成功单点 resync,不可乐观 +1(save 早退不 bump)
- 缺 SQL 探测降级(含批135 弹窗):PGRST202/404→置灰+明示+点击重探测;整窗替换不丢勾选(表单照常+#zfB91MergeDegraded 横幅+确认置灰,isMissingRpc 就地置灰不关窗);401≠缺失,探针三态留 null
- 撞上限:进度按业务 key 落 progress.jsonl,下轮只处理差集;撞 HEAD:部署前重核远端 HEAD,不一致重定基线,禁旧基线覆盖
- 事件委托:app.js document click capture(`}, true);`)命中即 stopPropagation→index.html 内联同元素 handler(#editNodeBtn) 是死代码;模块拦截器只挂 window(b95)
- 冒烟环境:同 URL 只改 hash 不重载→p.reload() 或 about:blank 再 goto;登录后 pushState 回 #dashboard,重载前重带目标 hash;登录闸等 ZF_API/ZF_MOD/#lockEmailInput 就绪;后位探针 waitFor;9222 被占→9333;nohup/& 不真分离→run_detached.py 双 fork
- fn_pending_reopen 重放返回 {ok:false,reopened:false,alreadyPending:true}(条目不存在才 P0001)→只看「没抛错」会把回滚当成功
- 收件箱三出口 handled_as 恒 resolve:mode/blockId/nodeId/materialId 只在 events(action=pending_convert) 的 detail→撤销须读留痕
- fn_block_delete 移动式删除:blocks 删+trash 落行,blocks 无 deleted_at,判存活看 blocks;fn_node_trash 软删(nodes.deleted_at),已回收抛 P0001→查 deleted_at is null(#40)
- fn_block_save 拒空正文(P0001「区块内容不能为空」):清空无服务端路径→整块迁 fn_block_relocate;全选拆分 head+tail='' 走 saveBlock('') 必失败→子节点已建+原块保留=内容重复(BUG-206);修法=全选分流 relocate,部分选区 DOM 级拆分(cloneContents+deleteContents,非块级包 <p>),写前断言 textOfHtml 两侧之和=原文
- session 保存早退(批134/131):m7SaveSession「无改动→未提交」吞「只改总结/只改标签」→window 捕获拦 save-session 自落库关窗;有改动包装 ivUpsertSession 成功后补写;题目只改标签走 ivUpsertQuestion;须在确认成功后(alreadyPending 提前 return 会绕过)
- 闭包状态计数缺陷(ZO_M7 不可达,批121):包装 API(ivSearch)+observer 盯 #page-interviews;多调用点校验 query 与页面 h3 一致才覆盖;未复现不盲改
- U.extLoad 有 if (EXT.ready && !force) return:只调 refresh() 会 EXT 永久 stale→refresh 链前置 extLoad(true)(b112 wrapRefresh)
- 导入收口:改写 p_plan 只能包 SB.rpc(fn_apply_import);rebuildPlan 重算 newPending,回填按文本匹配非序位(BUG-088);tags 仅 array 才覆盖;区块按 (node_id,type,title) 命中 append;targetId 须已存在 uuid
- 线上函数按签名调:具名参数函数空参体调报 PGRST202(只「无参或单 jsonb 参」);fn_material_update/delete、fn_type_keys 不存在→置灰(标题带 __probe_)
- BUG-221/234 picker 穿透误关弹窗(批134/136):点日期格穿透命中 .modal-backdrop 误关销毁;修法=date input pointerdown 挂起守卫,解除=外侧手势 click 派发完成后(旧 setTimeout(0) 慢按跨任务失效=234);b134x 挡不住更早捕获→mod-project 关窗文件内接
- BUG-235 非 M6 弹窗遮罩守卫注册真空(批138):拦截监听原挂 b134x(ZF_MOD_FILES 串行链队尾,QA 实测登录后约 72s 才注册),窗口内 #relationModal/zoIvModal* 挂起期慢按遮罩失守(234 同类);修法=拦截并入 mod-core(探针 U.pickerBackdropGuard),b134x 转探针上报(delegated)+旧缓存组合兜底安装;冒烟用请求拦截回 200 空体模拟「模块未注册」窗口(smoke_b138 Pass A)
- BUG-200 标签不进池(批127):m7TagPool 只 take 已拉 sessions/questions 致空池;修法=window 拦 #compareAnswersBtn 拉全量 v_interview_questions 并集进 ZO_M7.questions 再 replayClick
- 来源分区是聚合区(批127):#zfSourcePartition 的 .block-content 无 data-block-id→分区头删除按钮不出;条目级 .zf-src-item[data-block-id] 才有真 id→按条目注入(b127),删除走 fn_block_delete
- BUG-213 挂标签无 UI(批131):observer 盯 #zoIvModalQuestion 注入 .b131-tagblock(池 fn_tag_list);包装 ivUpsertQuestion 差量 ivTagAdd/Detach
- BUG-214 首刷假空态(批133):渲染被 boot await 挂住→boot 链外幂等重放 ZF_M7.bootHash()(判据:#interviewMain 无已落笔内容)
- BUG-215 标签快照陈旧(批133):m7Load(true) 只替换 sessions 不回写 tags→包装 ivTagAdd/Detach 成功即同步
- BUG-225 面试时间固定 +8h 回环(批137,2026-12-13):m7SaveSession 把 datetime-local 原值直传 timestamptz→东八区填 16:40 存成 16:40+00,回读按本地渲染成次日 00:40;mod-project 第 524 行「被引用的面试问题」String(v).slice(0,10) 截 UTC 字符串同类(东八区 00:00–07:59 场次显示成前一天)。修法:app.js 新增 m7LocalToUtcIso(s)(本地墙钟→toISOString() 瞬时,空值/非法值原样返回)+编辑路径先差量判定(表单原值与 base 同为本地墙钟)再对真正要提交的 happened_at 转换;mod-project.js 新增 fmtLocalDay(v) 替换 524 行截断(纯 date 列仍走 fmtDay);存量 24 行由 SQL42 校正(happened_at-8h,切分点=前端修复部署时刻 2026-12-13T11:39:16Z),config 落 sql42_report / sql42_applied_at / sql42_backup
- ZF_MOD_FILES 注册数组「逗号+注释+逗号」是空洞:'bxx', /* */, 多出 undefined 槽→全站 404;注册行只允许「名字+注释+末尾一个逗号」
- 复制目标候选=同模块节点去源子树:源为模块根/单节点模块时下拉只剩「（顶层）」属正确;断言按实际节点数
- 冒烟零异常用基线白名单:既有 400/404(fn_node_bookmark_set/fn_link_delete/fn_type_keys)属历史行为,先在干净 origin/main 采非 2xx 作白名单
- RPC 探测有 401 退避(批135):init 早于解锁首轮 probe 撞 401→留 null+nextTry 退避 30s;静止时 observer 不再 scan→probe 可长期 null;冒烟勿死等,显式 reprobe()
- api.js 的 call 尾部赋值暴露(API.call=call):grep `call:` 查不到≠没暴露
- 批次号撞名(批135 撞「批次一三五」):新模块命名先 grep 手册与注册表,撞了按缺陷号命名(如 mod-b224)
- BUG-226~229 项目详情四缺陷(批139):①深链回落=boot 只特判 #interviews,navigate 对 project-detail/<id> 兜回 dashboard(DOM 已渲但 display:none)→boot 链外幂等重放 openDetail(锁屏/手势/就位即停),mod-project 在 ZF_MOD_FILES 外注入(app.js 尾),目标 id 用 init 捕获(boot 先于模块 eval 改 hash 时取 performance navigation entry 初始 URL)/M6.view 兜底;②空态残留=m6x 横幅读 M6.detail,清残留须连 st.detail 置空,只摘 DOM 会被 observer 重注入;③横幅 deleted_at 优先判,已删除显删除态,切回未删除项目须摘除删除态让 m6x 重建;④关联下拉 #zfM6LNode 滤 deleted_at(归档保留)
- BUG-226 路径C 历史回退(批142):index.html popstate 处理器直接 navigate(hash.slice(1)),project-detail/<id> 不在 routeTitles 白名单→兜 dashboard 且 pushState 改写 hash;index.html 冻结不可改→模块侧 hashchange 纠偏:e.newURL 在遍历时刻捕获、保存深链原值(popstate 先 fire 的 pushState 不影响它),命中 #project-detail/<id> 即 replayPopDeep→ZF_M6.openDetail(id)(自带 navigate+replaceState 复位页面与 hash);不受 boot 20s 窗口/userActed 限制,锁屏/未登录/解析失败一律不动 hash;POP 800ms 去抖防连发。已知边界:历史栈中冻结外壳 pushState 留下的 #dashboard 中间条目仍在,反复 back 会在 detail/dashboard 间弹跳(终态均正确,与白名单路由的既有行为 parity)
- BUG-236 双态横幅重复(批142,批139 引入):竞态=b139 patchBanner 先于 m6x observer 注入 #zfB139DeletedBanner,m6x 再注 #zfM6xArchiveBanner,下轮 sweep 把后者也改写删除态→双横幅且 data-b139-deleted 早退永不去重;修=删除态分支早退前先去重:保留 #zfM6xArchiveBanner(m6x observer 按 id 自检,摘除会被重建造成循环),摘除本模块补注的 #zfB139DeletedBanner(B228.deduped 计数);clearResidue 同步双摘
- BUG-237 登录后自动跳转+userActed 污染(批144):①userActed 污染=b139 手势采集(onGesture)不校验 isTrusted,程序化 el.click()/dispatchEvent 也置真→onGesture 加 isTrusted===false 闸(非受信只计 TK.untrusted,另起 click 监听纯计数不置位,探针 takeover.untrusted 暴露);②自动跳转=boot 深链取实时 location.hash,全新会话无会话初始化时 showLock/lockRouteOnly 已把 hash 推成 #lock,boot 把 #lock 当深链回放 nav('dashboard')+nav('lock') 卡锁页(b112 的 lock→dashboard 改写 BUG-173 在模块链就位后可掩盖,链未就位时暴露——「概率性」来源)→boot 深链改取 performance navigation entry 文档初始 URL(不受 pushState 影响,与 b139 initId 同源),回退实时 hash 且排除 #lock;③QA 实测的 #import/#snapshots 变体本地 6 轮探针未复现,全仓 .click() 与 nav('import')/nav('snapshots') 调用点均为用户手势触发,无登录时自动点击 #parseImportBtn 的代码路径——修复①使该类非受信污染无论来源都不再影响 takeover 判定。冒烟 tools/smoke_b144.cjs(红控 dist_before 5 红全程无中断:T0/T1/T1b/T2/T3,T1 字面复现卡锁页+histLen+2,T3 字面复现 userActed 被合成事件置真)
- 模块加载器全局名是 window.ZF_MOD(批205踩):新模块头部惯例 `var ZM = window.ZF_MOD; if (!ZM || !ZM.define) return;`——window.ZM 不存在,照抄 `if(!window.ZM||!ZM.define)return` 会静默早退、探针 undefined 冒烟全红;ZM.api.D 是数据对象(非函数),`ZM.api.D()` 必炸,取值 `(ZM.api && ZM.api.D) || null`(与 mod-b75 同构)
- 续接渲染起点用 DOM 实测原生行数,不用固定帽(批205):it18 slice(0,50)/b75 slice(0,200) 是「上限」非「恒值」——筛选命中不足帽时原生行数<帽,固定 slice(帽) 会把「原生未显示的第 N~帽 条」漏掉;实测 `.event-row:not(.zfb205-row)` / `#zfb75Rows .zfb75-row` 行数作起点,对帽与筛选短窗都自洽
- keyset 翻页完成要主动触发原生重绘(批205):syncD 写回 D.events 后 it18 原生行/计数仍停留在旧窗(它只在 paintFlow 时读 D)——loadOlder 成功必须调 ZF_EV.paintFlow()(全部视图另调 ZF_B75.paintAll()),否则计数与续接行口径打架
- **首屏竞态:「数据未就绪」≠「已到底」(批205r,KM 验收打回 8 次干净重载 7 次锁死)**:首帧 paint(ZM.on('render')/门面/observer 任一触发 afterFlowPaint `function afterFlowPaint(`)可能早于 D.events(40) loadAll 与 b75(500) 窗任一就绪,此时 baseList()=[]——旧版 `st.initCount` 首帧落定 0 且不复算,`function atEnd(` 第三分支 `!older.length && initCount < 40` 永真→「加载更早」按钮消失+操作条假「已到最早记录 · 库内共 40 条」(真值 2,578),页面生命周期内不自愈;ZF_B75.state.events=null 即锁死时 b75 大窗根本没拉。**修法三件套(函数级锚)**:①`function baseReady(`(baseList().length>0,40 窗/500 窗任一非空即就绪),atEnd 第一行 `if (!baseReady()) return false;`——未就绪绝不能判到底;②initCount 只在基窗首次非空时落定(afterFlowPaint/afterAllPaint 两处 `if (st.initCount == null && baseList().length > 0)`);③fillBar 最前分支未就绪显「流水加载中…」,**绝不显「已到最早记录 · 库内共 N 条」**。自愈链:数据到达 fullList 0→N → sig 签名变 → 强制重渲染操作条。**教训:任何「根据初始窗口长度推断库内总量」的判定,必须先回答「窗口就绪了吗」**;冒烟复现=mock 只延迟 v_events 非 lte 初始窗(/__race 控制端点),goto 用 domcontentloaded(networkidle2 被挂起请求卡住)
- **注入 CSS 的 :not 选择器误配外层容器导致恒隐藏(批205s,KM 二轮复验打回)**:`function ensureStyle(` 注入 `section:not(.zfb75-all) #zfB205AllBar{display:none!important}`——后代选择器的 `:not()` 匹配**路径上任一**无该类名的祖先 section,外层 `#page-snapshots`(class 恒 `page active`、永不带 zfb75-all)恒命中,规则恒成立,`!important` 连内联 display:block 都压不住→全部事件视图 DOM 有按钮有 300 续接行,计算样式却 display:none、渲染高度 0,用户无翻页入口、计数停原生「共 500 条（库内最近 500 条）」。**修法=反写**:默认 `#zfB205AllMore,#zfB205AllBar{display:none}`(无 !important),仅宿主带类时 `section.zfb75-all #zfB205AllMore,section.zfb75-all #zfB205AllBar{display:block!important}`——正向要求祖先**带**类,只有 b75 切换(mod-b75.js:285)的宿主能满足;flow 侧 `section.zfb75-all #zfB205FlowBar{display:none!important}` 本来就对(同为正向)。**教训:注入 CSS 的显隐切换一律「默认态+带类祖先正向命中」反写,绝不用 :not() 后代选择器**。**配套方法论(KM 确立,本轮起冒烟执行):可见性是前置判据——断言可用必须量 getComputedStyle(display≠none)+getBoundingClientRect().height>0+真实 puppeteer click(对 display:none 抛 Node is either not clickable),DOM/文本存在不算数,先量再点;evaluate 里 btn.click() 对 display:none 元素照点不误(批205r live 冒烟曾因此漏检)**。红控字面复现=`{"bar":{"display":"none","h":0},"moreRows":300}`(smoke_b205 T12a)
- **空库判据:D.events 初始即 [] 无法区分「未加载」与「已加载为空」(批205s 附带项)**:app.js:9 `events: []` 恒数组——「拉取完成」信号=`function baseLoaded(`:D().stats != null(loadAll 同一 Promise.all 完成才赋 {},app.js:296)或 ZF_B75.state.events 是数组(初始 null,mod-b75.js:180);atEnd 首行 `if (!baseReady()) return baseLoaded();`(拉完 0 行=空库直接判到底,显「已到最早记录 · 库内共 0 条」,不再永「流水加载中…」),fillBar 等待分支收窄 `!baseReady() && !baseLoaded()`。**暗坑:空库 fullList/filtered/shown 恒 0,sig 签名不含 baseLoaded 因子会幂等早退、操作条卡等待文案永不收敛——afterFlowPaint/afterAllPaint 两处 sig 必须含 `baseLoaded()?1:0`**。计数口径(附带项1):#zfb75Count 改写条件从仅 reachedEnd 扩为 `st.reachedEnd || st.fetches > 0 || st.older.length`,翻页途中显「已加载 N 条」(sig 含 fullList 长度自动刷新),到底才显「共 N 条（库内全量）」真值
- **MutationObserver 只盯 childList/subtree 抓不到宿主元素自身的 class 切换(批205s,T10a 偶发根因)**:b75 视图切换只 `sec.classList.toggle('zfb75-all',…)`(mod-b75.js:285)——纯 childList 观察下未就绪期(b75 events=null 不画行)无任何子树变更,allBar 迟迟不注入、等待文案出不出全看时机(1 核沙箱 2.6s 轮询窗内偶发 0 样本)。**修法:`obs.observe(sec, {childList:true, subtree:true, attributes:true, attributeFilter:['class']})`**;本模块自身不改 section 类、重绘有 sig 幂等早退,无循环风险。**教训:观察者必须覆盖「触发源实际改的那种变更」——class 切换是属性变更不是子树变更**
- **Pages 构建状态「built」≠产物完整:部署后必须探关键文件 content-length 非 0(批205s 部署事故,2026-12-13 GMT)**:288578d(test-only 提交)触发的构建 API 状态 built、耗时 242s,实际部署产物截断——api.js/mod-b75.js/index.html 及 14 个 mod js 先后呈 0 字节(etag 结构 `<构建时间戳hex>-<字节数>`,后缀 `-0` 即 0 字节,如 `6b1ef091-0`),页面全站白屏只挂 3 个 ZF_ 全局(configure/session undefined 连锁报错);仓库内容完好(本地 sha256 全对),同内容下一构建(4e01490)完全正常→定性 GitHub Pages 经典 branch-deploy 平台侧抖动(同一晚三连构建:健康→截断→errored「Page build failed」duration 0 排队 10 分钟即败)。**排查路径**:`GET /repos/{owner}/{repo}/pages/builds` 看每次构建 status/created_at(updated_at=部署完成时刻),经典 Pages 无构建日志、错误只有通用文案;`POST .../pages/builds` 请求重建对 PAT 返 403(Resource not accessible by personal access token)→**重触发只能空提交推送**;「built」后 CDN 边缘还会flap(同构建同文件先 0 字节后恢复),判定以全量探测为准。**部署健康核验清单(此后每次部署必跑)**:①全部 app/*.js+index.html 线上 content-length 与仓库 stat 逐一相等(0 字节/缺文件即失败);②五关键文件(api.js/mod-b75.js/mod-b205.js/app.js/index.html)线上 sha256 与仓库逐字节一致;③启动探针:干净重载(禁缓存+?v=ts)→ZF_MOD.ready=true、ZF_* 模块≥10 含 B205/B75/EV/API、登录解锁、ZF_B205.probe().ready=true、零未捕获 JS 异常(RPC PGRST202 探测 400 属 SQL 待执行既有降级,不算部署故障);④任一项不过→空提交重触发,重触发后仍 0 字节→查 pages/builds 是否 errored,勿信单点 curl 一次结果

## 七、工程实践:一次通过率纪律

1. 小批次:一个 run 只装一组同源改动+一次冒烟+一次部署;撞上限只能断点续跑
2. 开工先取证:先验证任务书前提(产库状态、目标文件是否存在),凭记忆等于埋雷
3. 文档预习:先读本手册+数据字典再动手,别在 app.js 里翻函数
4. 探测降级:RPC 不存在就走降级并明示,不报错、不伪造可用;SQL 未执行不阻塞前端交付
5. 证据驱动:每条修复带「操作→观察→结果」三段证据+远端 HEAD 指纹;复验不过不标 done
6. SQL 版本链:schema_version 守卫+按版本链排序执行,单事务内可安全回滚
7. 测试夹具:夹具自声明前缀+测前测后基线对账;夹具残留不当真 bug 去修
8. 派单自带验收标准:每批写清「怎样算修好」,开发不猜、QA 不吵
9. 守卫/拦截类监听禁止挂串行加载链晚位模块:注册窗口=守护真空(BUG-235,b134x 队尾 72s);拦截监听随最早可行模块(core)装载,晚位模块只留探针+旧缓存兜底;新守卫冒烟必须覆盖「依赖模块未注册」场景(请求拦截回空体模拟,勿靠计时猜窗口)

## 九、批次142 修复补充（BUG-232 / BUG-233 · 2026-12-13）

本节回写自批次142（M2 目录树 `app/mod-b91.js` 两缺陷同源同文件同批修）。本批**纯前端**：零 SQL、零 RLS、零 storage 变更，`app/app.js` 与 `index.html` 均未改动。

### 9.1 缺陷与口径（BUG-232 软删计数）

- **现象**：复制弹窗「含 N 个子孙节点」把回收站里的软删节点也算了进去（实测 2.2 显示「含 2 个子孙节点」，该 2 个均为软删）；移动预览共用同一计数，同错。
- **根因**：`API.nodes()` 读的是 `v_nodes select=*`，该视图**不排除软删行**——回收站正是读同一个视图、用 `deleted_at=not.is.null` 筛出来（见 `api.js` 的 `trashNodes`）。而可见目录树用的是 `D.active = D.nodes.filter(n => !n.deleted_at)`（`app.js` 第 302 行附近），`moduleNodes()` 取 `D.active`；`nodeById()` 才用未过滤的 `D.nodes`。`subtreeCount()` 直接遍历 `A().D.nodes` 且未过滤 `deleted_at`，口径与可见树不一致。
- **修法**：`subtreeCount()` 的入队条件追加 `&& !x.deleted_at`，即只统计「回收站之外」的子孙；根节点本身由 `seen[rootId]=1` 预先占用，不受影响（源节点若已被软删，它本来就不再是可见树上可拖拽的对象）。
- **口径确认**：`v_nodes.deleted_at` 为 null ⇒ 存活（活节点口径见「三、数据字典速查」与「四、排错手册」的 `fn_node_trash` 条）；`fn_node_trash` 走 `nodes.deleted_at` 软删而非物理删。

### 9.2 缺陷与修法（BUG-233 移动降级对齐 / isMissingRpc 关闸）

- **①降级形态不同构**：批次135 已把复制/合并降级做成「弹窗照常 + 横幅 + 确认键置灰 + 重新探测」的就地交互形态，移动却仍是 `probe.move=false` 时整窗替换成 `degradedHtml('move')`——拖拽落点后看不到任何移动预览（源/目标/子孙数全丢）。
  - 修法：新增 `MOVE_SQL = 'SQL #32·fn_node_move'`、`moveGate()`、`applyMoveGate()`，与 `copyGate()` / `applyCopyGate()`、`applyMergeDegraded()` 同构；`openMoveConfirm()` 不再整窗替换，改为一律渲染「移动预览 + `#zfB91MoveGate` 横幅宿主 + 确认/取消」，确认键按三态置灰（`null`⇒「检测数据层中…」、`false`⇒「待后台更新后可用」、`true`⇒「确认移动」）；横幅内嵌「重新探测」按钮（`data-b91-act="reprobe-move"`），按钮 `title` 带 `MOVE_SQL` 便于定位原因。
  - `degradedHtml(key)` 目前只剩合并路径在用（`applyMergeDegraded()` 内 `degradedHtml('merge')`），后续再做移动相关改动不要把它当作移动降级入口。
- **②失败路径未关闸**：`doMove()` 的失败回调原先不分错误类型，一律关窗 + 报错；若探测通过与实跑之间 RPC 掉线（或缺 SQL 但探测被绕过），会反复打失败 RPC。
  - 修法：失败回调按复制路径同口径分三支——`isAuthErr(e)`⇒「尚未登录，无法写库」+ `applyMoveGate()` 恢复按钮态、弹窗不关（401 绝不当「函数缺失」）；`isMissingRpc(e)`⇒`S.probe.move=false` + `applyMoveGate()` 就地置灰 + toast「已切换为待激活状态」、弹窗与预览不丢；其余错误⇒关窗 + `errText`。另在 `doMove()` 入口加 `S.probe.move === false` 守卫，兜住按钮置灰后的回车/双击透传。
- **重新探测就地刷新**：`UonAct('b91')` 的 `reprobe-move/copy/merge` 分支补 `move` 支——`q('#zfB91Move')` 存在时只 `applyMoveGate()` + toast，不关窗；与 copy/merge 分支同模式。

### 9.3 附A 增补（函数定位索引）

- `app/mod-b91.js｜M2｜目录树移动/子孙计数`：`subtreeCount()`（子孙计数，BUG-232 后按 `!x.deleted_at` 过滤软删）、`MOVE_SQL`（`SQL #32·fn_node_move` 常量）、`moveGate()`（移动闸门三态）、`applyMoveGate()`（就地刷新确认键与 `#zfB91MoveGate` 横幅）、`openMoveConfirm()`（移动预览弹窗装配 + 三态首探）、`doMove()`（写库，含 probe-false 守卫 / `isAuthErr` / `isMissingRpc` 三支失败路径）。

### 9.4 附B 增补（我要改 X 看哪里）

- 改子孙计数口径（复制/移动预览「含 N 个子孙节点」）→ `app/mod-b91.js` 的 `subtreeCount()`（软删过滤条件在 `!x.deleted_at`，与 `app.js` 的 `D.active` 对齐）。
- 改移动降级文案或闸门口径 → `app/mod-b91.js` 的 `moveGate()` / `applyMoveGate()`（常量 `MOVE_SQL`）。
- 改移动弹窗预览信息（源/目标/子孙数/落位说明）→ `app/mod-b91.js` 的 `openMoveConfirm()`（横幅宿主 id 固定 `zfB91MoveGate`）。
- 改移动失败路径分型（鉴权 / 缺 SQL / 其他）→ `app/mod-b91.js` 的 `doMove()` 失败回调三支。
- 改「重新探测」对移动的就地刷新 → `UonAct('b91')` 的 `reprobe-move` 分支（保持弹窗打开，只刷闸门）。

- **批次142-补 · 失败路径也要发布观测面**：`doMove()` 的 `isMissingRpc` 分支在 `S.probe.move=false` 之后补 `publishState()` 调用（此前 `publishState()` 只在 `probe()` 内调用）。缺此一行会让 `ZF_B91.state.probe.move` 滞留 `true`、与闭包内实际态（`false`）相反——QA CP3 实测：按钮置灰 / 弹窗不关 / RPC 不复打全对，唯独对外观测面字段错；后续批次（SQL #32 激活后复验等）读它会得出错误结论。口径：改内部态的任一路径（成功 / 失败 / 鉴权 / 缺函数）都要与 `probe()` 同口径发布。
- **自查清单：失败路径改内部态后必须 `publishState()`**——凡在 `.then` 失败回调里给 `S.probe.*` 或闸门字段赋值，必须紧跟一次 `publishState()`；交付前逐字段核对 `ZF_B91.state`（不只看按钮外观与 toast），禁止「只在成功/探测路径发布，失败路径漏发」。

- **批次142-补2 · copy/merge 三处失败路径补齐发布**：`doCopyPrecheck()`（预检 404）、`doCopy()`（实跑 404）、`merge` 失败回调（实跑 404）原先各自设 `S.probe.copy / S.probe.merge = false` 后只调闸门函数（`applyCopyGate()` / `applyMergeDegraded()`，两者自身不发布），`ZF_B91.state.probe.copy/merge` 同样滞留 `true`。三处各补一行 `publishState()`，与 `probe()` / `doMove()` 同口径；至此 move / copy / merge 三字段在成功、鉴权、缺函数三类路径上均同步发布。
- **自查清单（扩展版）**：**所有**失败路径改内部态后必须 `publishState()`——`grep -n "publishState();" app/mod-b91.js` 应覆盖 `probe()` 三分支 + `doMove` + `doCopyPrecheck` + `doCopy` + `merge` + 初始化共 8 处；交付前逐字段核对 `ZF_B91.state.probe.{move,copy,merge}`，禁止靠「按钮置灰 / toast 弹了」推断观测面正确。
## 十、批次M8重跑（M8-F09/F10 复验 · 2026-12-13）

### 10.1 结论与产物

- 结论：M8-F09（原始资料按模板拆目录）/ M8-F10（收件箱老化与分流）已由批次86 `app/mod-b86.js` 完整实现并在线，本批次零新功能代码，产出 = 复验证据 + 冒烟脚本 + 本手册补充。
- 冒烟脚本：`tools/smoke_b86.cjs`（本地 mock 5 项：T0 源码断言 / T1 F09 拆分写链 / T2 F10 转资料 / T3 F10 转节点 / T4 零 JS 异常）；红控 = HEAD 去掉 mod-b86.js 与注册行后 T0~T3 全红、T4 绿，判别力成立。
- 线上复验 9 项全绿：真建模板资料 → 拆分预览 3 节点 → 确认后 v_nodes 3 节点 + v_material_links derived×3 + 原文逐字未动；真进箱 2 条 → Date.now +31 天客户端仿真老化 → 首页面板计数命中 → 批量转资料/转节点（条目出待办、资料落库、节点+原大纲块建成、面板计数即时减少）。
- SQL 状态：产库探测（2026-12-13）本批所需 RPC 全部存在（fn_material_split 为 #8 三参体，#37 四参重建未执行、b86 有 fn_material_link 回退）；**fn_test_age_pending_item（#38）仍未执行**——真实老化样本造不了，老化验证只能客户端 Date.now 仿真（服务端数据不动），F10 缺陷单靠此条前无法完全关闭。

### 10.2 排错增补（本次实踩）

- **puppeteer 同 URL 仅变 hash = same-document 导航**：`p.goto(SITE+'#/inbox')` 从 `#/` 出发不刷新文档——`evaluateOnNewDocument` 不触发（Date.now 仿真不生效）、页面 D 缓存不更新（刚经 RPC 建的夹具卡片不渲染）。live 冒烟须先 `goto('about:blank')` 再进目标 hash 强制真实重载。
- **RPC 参数名以 api.js 源码为准**：`fn_material_add` 是 `p_is_sensitive`（凭直觉写 `p_sensitive` 报 schema cache「Could not find the function」，与 PGRST202 同族、易被误判成「函数不存在」）。
- **清理已转出收件箱夹具 = 先 `fn_pending_reopen{p_id}` 后 `fn_pending_delete`**：`fn_pending_restore` 是软删回收站还原，对 resolve 态条目返回 ok 但不动 handled_as，随后 delete 仍被「已处理」守卫拒绝。
- **模板拆分夹具正文须用 `[原大纲]` 字段行**：parser.js 对纯文本行归「未归属段落」、不成区块，夹具正文只写 `# 标题` + 纯文本会导致拆分只有节点、零 fn_block_create。


## 十一、批次M9（F13 逐节点策略覆盖 / F22 备份提醒与提前 · 2026-12-13）

本节回写自批次M9（施工线2·M9 导入导出搜索）。两条需求全部落在 `app/mod-b86.js`：**零 SQL、零 RLS、零 index.html 改动**；`app/app.js` 亦未改动（b86 早已在 `ZF_MOD_FILES` 注册，无需再加注册行）。

### 11.1 结论与产物

- M9-F13（逐节点策略覆盖）、M9-F22（备份提醒与提前）两条均已在 `app/mod-b86.js` 实现并本地冒烟全绿。
- 冒烟脚本：`tools/smoke_b86m9.cjs`（本地 mock，11 项断言 T0~T10）；红控基线 `SMOKE_DIST=/tmp/dist_before`（把 HEAD 版 `app/mod-b86.js` 放回同一份 dist，其余文件不变）→ **T1/T2/T3/T4/T9 红，T5~T8/T10 绿**，判别力成立（红控失败项分别对应：旧实现把每一行都列成例外、旧实现把未动行的陈旧 strategy 写进 plan、旧实现的单一关闭键在服务端统计滞后时误复现提醒）。
- SQL 门禁：本批所需 RPC（`fn_apply_import` / `fn_backup_full` / `fn_stats` / `fn_batch_list`）产库均已存在，**无需新增 SQL，也无探测降级项**。

### 11.2 F13 逐节点策略覆盖：口径与新发现

- **【新发现·关键】服务端只认整批 strategy**：`fn_apply_import(p_plan jsonb, p_bookmark boolean)` 只读 `p_plan->>'strategy'`（整批一个值），**没有逐行策略入参**。所以"给某一行单独指定策略"在服务端**不可能靠 plan 内单个 op 的 strategy 生效**，只能拆成多次 RPC 调用。b84 已有 `splitPlans(plan)`（按 `o.strategy || plan.strategy` 分组 → 每组一次 `fn_apply_import`），b86 的职责被收窄为：**把例外写回 `o.strategy`**，由 b84 拆批落库。改这一段时不要试图给服务端加参数（那是 SQL 范畴，本批不做）。
- **例外定义（三条同时满足才算例外）**：① 该行有效策略 ≠ 有效全局默认；② 用户动过该行（touched）；或 ③ 该行与渲染基线 `select.defaultValue` 不同（differs）。**未动过且与全局一致的行永远跟随全局**，不计入例外——否则每行都会被列成"例外"，面板噪音且写入分批数量爆炸。判定唯一入口是 `exceptionList()`，面板计数与写入拆批都从它派生，**不要在渲染处另算一遍**。
- **有效全局默认的取法**（`globalStrategy()`）：取 `#strategyOptions .strategy-option.active` 的文案，正则 `/填补/ → fill`、`/替换/ → replace`，其余 append；再叠加 BUG-089 规则——导入预览侧效开关的第 2 个（"替换模板涉及的区块"）未勾选 ⇒ 全局强制 append。**开关顺序固定**：rows[0]=书签、rows[1]=替换区块、rows[2]=快照（与 b84 `readStrategy(sw)` 同解）。改全局口径必须同时改 `globalStrategy()` 与 b84 的 `readStrategy(sw)`，否则 UI 显示与实际写入不一致。
- **例外作用域 = 导入文本摘要**（`importDigest()`）：换导入文本即作废全部例外，避免上一份预览的例外串到下一份。
- **写入时匹配口径**：按"编号+标题"文本键（`rowKeyOf` / `opKey`）优先唯一匹配；索引兜底**仅在 DOM 行数 == plan op 数时**启用（钩子 `window.ZF_B86_APPLY_PLAN_OVERRIDES(plan)`，由 b84 `doImportWrite()` 调用）。
- **预览重绘不丢例外**：`applyOverridesToDom()` 在重绘后把例外值写回 select（**不派发 change**，避免把回填当成用户操作记成 touched）。
- **全局切换时只同步未动过的行**：`syncUntouchedToGlobal()` 保留已动过的例外值不动。

### 11.3 F22 备份提醒与提前：口径与新发现

- **【新发现】备份计时必须双时钟**：服务端 `fn_stats` 返回的 `lastBackupAt`（权威）+ 本地 `b86.backup.at`（localStorage，经 `ZM.u.localSet` 实际落为 `zfmod.b86.backup.at`），**取较晚者**作为"上次备份时间"。原因：`fn_backup_full` 的统计落库与 `fn_stats` 读数之间存在滞后窗口，只信服务端会在刚备份完立刻复现提醒。
- **阈值口径**：`BACKUP_DAYS = 7`，判定条件是 `days > 7`（"超过 7 天"）——**7 天整不弹，8 天才弹**。
- **首次导入建议**：触发条件为"已导入过内容（`fn_batch_list` 有批次）且从未备份过"，**只提一次**；关闭键里首次建议单独打标（`firstImport`），与超期关闭互不吞掉——即"关闭超期提醒"不会把"建议先备份一次"一并压掉，反之亦然。
- **关闭键按备份周期**：`b86.backup.dismiss` 存 `{overdueEpoch, firstImport}`；`overdueEpoch` 记的是"本次提醒所对应的上次备份时间"，一旦再次备份（本地时钟推进）或跨过该时间点，提醒会重新出现——**不是永久关闭**，符合"可关闭、不当次再弹"。
- **备份成功打点**：`installBackupWatcher()` 包装 `ZM.api.API.backupFull`，成功后写本地时间并清掉关闭态——b84 与 b86 两条备份路径都会打点，不依赖某一个入口。
- **横幅幂等**：`ensureBackupBanner()` 保证同一时刻只有一条横幅，first / overdue 两种文案分别对应两种触发。

### 11.4 排错增补（本次实踩）

- **puppeteer 同 URL 仅变 hash = same-document 导航**（沿用 §10.2）：live 复验必须先 `goto('about:blank')` 再进目标 hash，否则 `evaluateOnNewDocument` 不触发、页面 D 缓存不更新。
- **`evaluateOnNewDocument` 也会在 `about:blank` 上执行**：opaque origin 下读 `localStorage` 直接抛 `SecurityError: Access is denied for this document`。写 session/localStorage 的注入代码必须 `try/catch` 包住，否则会伪装成"页面有 JS 异常"（本批 T10 曾因此误红一次）。
- **mock 里 `fn_backup_full` 故意不回写 `fn_stats`**：这样才能验出"只信服务端时间戳"的实现缺陷；真实库无此滞后，但前端不应依赖该假设。

### 11.5 自查清单

- 改全局策略口径 → 同步 `globalStrategy()` 与 b84 `readStrategy(sw)`（两处，否则显示与写入分叉）。
- 改例外定义 → 只改 `exceptionList()`，面板与拆批自然跟随。
- 改备份计时/阈值 → 只改 `backupInfo()`（唯一时钟源）与 `BACKUP_DAYS`。
- 改备份成功的打点 → `installBackupWatcher()` 包装点；若新增第三个备份入口，必须复用包装而不要新写一份打点。
