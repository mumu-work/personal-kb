# PROGRESS.md — 关键函数 / 关键技术说明 / 技术决策台账

**一句话**：这份台账只记三类东西——关键函数的现行契约、踩过一次就不要再踩的技术事实、以及**为什么那样定**的技术决策。功能点做到哪一步不在这里（在需求追踪表），历史流水也不在这里（在交付评论与 commit message）。

> 与 `docs/DATA_DICTIONARY.md` 的分工：字典记「现在生效的结构与契约」，本文件记「为什么这么定、什么时候复评」。同一件事两边都会出现时，字典给事实、本文件给决策理由，**改一处必须两处同写**。

---

## 一、关键函数（本窗口内新增、修复或踩过坑的）

| 函数 | 现行签名 / 现状 | 版本与来源 | 关键约束（再踩就是回归） | 仓库内锚 |
| --- | --- | --- | --- | --- |
| `fn_apply_import` | `(p_plan jsonb)` | SQL **#45**，4.26→4.27，2026-12-15 08:47 执行（随 TR-899 关闭 BUG-258） | **update 分支必须回登 tmp 映射**：update 分支拿 `targetId` 定节点后，也要把 `tmp` 登记进 `v_tmp_map`；否则同模板二次导入时 `[关联]` 行取不到源节点，抛 `P0001 关联来源节点不存在：<NULL>`。当前仓库版**只有 create 分支**登记（见右列锚），update 分支补齐属产库改动 | `supabase/schema.sql:343` 起；节点级登记行 `v_tmp_map := v_tmp_map \|\| jsonb_build_object(coalesce(r_node->>'tmp',''), v_node::text);`（`schema.sql:425`；**update 分支自 `:377` 起，425 落在 `else`=create 分支**）。注：同形状登记在模块段 `:372` 还有一处（`r_module->>'tmp'`），故**必须带 `r_node` 限定才能唯一命中** |
| `fn_node_copy` | **5 参** `(p_node, p_target_parent, p_mode, p_renames, p_dry_run)`，**函数体内无 `p_expect_rev`** | 产库只读复探双证：批278 交付评论 · 2026-12-15（BUG-266）+ **2027-01-02 复探**（空参返 `400 P0001`「p_node 必填」，非 `PGRST202`）；函数体见快照右列锚 | 传第 6 参 `p_expect_rev` → **404 PGRST202**（不是权限、不是网络）；**SQL #46 已执行**（2026-12-15 13:10，4.27→4.28）：函数体内无 `WHERE` 的 `DELETE` 已补 `where true`，`dry_run` 返计划 JSON 已翻转，批286 QA 复验 BUG-266 通过——复制写路径**不再是关闸态** | `sql/snapshots/schema_4.35_20261228.sql:4874`（函数定义起，5 参签名逐字一致）；`#46` 执行痕迹 `:4963` `delete from _zf30_copy_map where true;`，改前备份见 `:16247` `sql46_fn_node_copy_backup`（其文本为无 `where true` 的 `delete from _zf30_copy_map;`） |
| `fn_material_delete` | **二参** `(p_material, p_confirm)` | 产库只读复探双证：批278（2026-12-15，BUG-267）+ **2027-01-02 复探**（`{p_material:null,p_confirm:''}` 返 `200 {"already":true,"reason":"资料不存在或已删除"}`，与右侧判据一致）；函数体见快照右列锚 | `p_confirm` 必须**逐字等于**资料标题，传空/传 ID 被 400 拦下；探针 `{p_material:null, p_confirm:''}` 回 `200 {already:true}` 即就绪。旧版只传 `p_material` 的 404 是**签名问题**，不是「契约未交付」 | `sql/snapshots/schema_4.35_20261228.sql:4061`（函数定义起，二参签名逐字一致） |
| `fn_node_move` / `fn_node_merge` | 带 `p_expect_rev` 乐观锁：`move` = `(p_node, p_new_parent, p_expect_rev)`、`merge` = `(p_source, p_target, p_keep_blocks, p_expect_rev)` | 批278 复探 + **2027-01-02 快照签名核对**（两份函数定义逐字比对，`DEFAULT` 形参亦计入） | 二者与 `copy` 一样做循环拖拽防护；但**只有 move / merge 带 rev**，不要把 copy 也算进「三件套都带 rev」 | `sql/snapshots/schema_4.35_20261228.sql:5380`（`fn_node_move` 定义起）、`:5169`（`fn_node_merge` 定义起）；仓库 `supabase/schema.sql` 未含这两个函数体（漂移），以快照为准 |
| `fn_test_age_pending_item` | 存在，签名 `(p_item uuid, p_created_at timestamptz, p_reason text DEFAULT '')` `RETURNS jsonb`；体内含「仅限测试账号（2033855837@qq.com）」卫兵 + `created_by` 印章校验 | **2027-01-02 快照定义核对**（SQL #38，4.21→4.22）；空参探测返 `PGRST202` 是 3 个命名参数的**签名探测法必然结果**，不等于不存在 | 只允许测试账号调用，其他账号进函数即抛 exception；调用必须一次给齐 3 个参数（`p_reason` 可省） | `sql/snapshots/schema_4.35_20261228.sql:9041`（函数定义起，三参签名逐字一致）、`:9054`（测试账号卫兵 raise 语句）；仓库 `supabase/schema.sql` 未含该函数 |
| `pending_items` | 产库有 `created_by uuid DEFAULT auth.uid()`；仓库 DDL 缺该列 | **2027-01-02 快照表定义核对**（SQL #38，4.21→4.22 补列）；REST 直查被 `42501` 拦是「业务表对浏览器零授权」的设计，**不代表列不存在** | **仓库 `create table ... pending_items`（`schema.sql:87`）未含 `created_by`**：拿仓库建库会少列，读产库不要以仓库 DDL 为准 | `sql/snapshots/schema_4.35_20261228.sql:10244`（表定义起）、`:10258` `created_by uuid DEFAULT auth.uid()`；反证锚 `supabase/schema.sql:87`（该处只有 `id / source_type / source_id / node_id / text / resolved_at / created_at`） |

---

## 二、关键技术说明

**1. tmp 是导入计划的跨段寻址唯一键。** `fn_apply_import` 先按 `nodes[]` 建/改节点、再按 `relations[]` 建关系，关系段的 `fromTmp` / `toTmp` 只能靠 `v_tmp_map` 翻译成真实 `uuid`。因此「节点段走了哪条分支」直接决定关系段能不能解析——**二次导入是独立路径，不是首次导入的重复调用**。

**2. 判码口径（区分「函数不存在」与「函数在、参数不对」）。**
- `404 PGRST202 Could not find the function …` = 函数缺失，**或者参数个数/类型对不上**——这两者在 PostgREST 层是同一个码，必须靠「少传参数是否转 200」来区分；
- `400 P0001` + 业务文案 = 函数存在，被自身参数校验拒；
- `401 42501 permission denied for function` = 函数存在，身份/授权不足。
> 所以「404 就断言 SQL 没执行」是假红；「400 就断言功能可用」也是假绿（只证明函数在）。

**3. 加载期兜底的设计边界：只提示，不改写「有没有数据」的判断。** 三层各管一段——快照页占位（`zfb256-loading`，BUG-250/251）→ 占位注入后 10s 换「网络较慢或服务暂不可用」副文案（BUG-256，hook `ZF_B256_SLOW_MS`）→ 模块加载器 30s 未到齐报 `console.error` + 页顶 `#zfModSlowBanner`（BUG-265，hook `ZF_MOD_SLOW_MS`）。**挂起 ≠ 失败**：整体失败仍由 `boot().catch` 锁屏唯一承担，加载期不得把「未就绪」渲染成空库，也不得在未确认失败时自动重载。

**4. 文档双写。** 数据字典云文档（`E1ZgdI3ZmodwWlxMpyUcsS5rnjg`）与仓库 `docs/DATA_DICTIONARY.md` 互为镜像；手册与测试手册只存在仓库。云文档只承载字典，不再承载手册正文。

---

## 三、技术决策台账

| # | 决策 | 时间 | 依据 | 状态 | 复评条件 |
| --- | --- | --- | --- | --- | --- |
| D1 | `fn_apply_import` 的 tmp 映射由 **update 分支自己回登**（`targetId` → 现有节点 id），不新建映射表、不改调用方契约 | 2026-12-15 | tmp 是导入计划内部键，映射表的生命周期只在单次调用内，落库会带来清理与并发问题；调用方已持有 `targetId`，回登零成本 | **已执行**（SQL #45，4.27） | 出现跨计划复用 tmp 的需求时再评估 |
| D2 | 版本号按 `#45 = 4.26→4.27` 递增，`#46` 预留 `4.27→4.28` | 2026-12-15 | 一次执行一条 SQL、一条一记账，避免「批量执行后对不上账」 | 已定 | — |
| D3 | 加载期只提示、不自动重载，也不改写空态判断 | 批256 / 批281 | 自动重载会让「慢」升级成「重复请求 + 状态抖动」；空态只能由「数据就绪且确实为空」触发，否则等于谎称空库 | **生效中** | 若出现「确实卡死且无任何出路」的真实案例，再评估加重试按钮（须人工触发，不自动） |
| D4 | 慢加载阈值 **BUG-269 暂缓改默认值**（`SLOW_MS` 保持 30000，仅保留 `window.ZF_MOD_SLOW_MS` hook） | 2026-12-15 | QA 冷启动实测 25.2s / 38.9s 两点，后者越过 30s → 非挂起也报「疑似挂起」；但样本只有两点、无分布，调高阈值会削弱真挂起的发现速度 | **暂缓**（本轮不改代码） | 拿到 ≥10 轮冷启动 `readyMs` 分布后看 P95，再定「调默认值」还是「按 `navigator.connection.effectiveType` 分档」 |
| D5 | 字典「云文档 ↔ 仓库文件」双写，改一处必须两处同写 | 2026-12-15 | 用户明确要求「不要仅仅停留在在线文档，要沉淀到项目文件」；单写任一侧都会产生两份不同口径 | **生效中** | — |

---

## 四、维护规则

1. 只追加/更新本窗口真正改过或真踩过的条目；不复制字典全文。
2. 每条必须能落到一个**可 grep 的锚**（文件 + 特征串）或明确标「产库实测 / 待核验」，标不出来就不写。
3. 决策被推翻时**不删行**：把状态改成「已废止」并写新决策编号（如 D1′），保留原依据，便于回溯。
4. 涉及数字（阈值、版本、样本量）只写实测值；没有实测就写「待核验」，不留估算。

---

## 五、来源与置信度

| 主张 | 事实状态 | 来源与限制 | 置信度 |
| --- | --- | --- | --- |
| `fn_apply_import` 仅 create 分支登记 `v_tmp_map` | 已核验事实 | 本次直接读仓库 `supabase/schema.sql:377`/`:425`（update 分支 377、节点级登记只在 425 的 create 分支；带 `r_node` 的锚唯一命中 1 处）；仅代表仓库版本，产库版本已漂移 | 高 |
| `#45` 已执行、`schema_version = 4.27` | 已核验事实（**版本号已被后续补丁推进**） | 本窗口任务口径与执行记账（2026-12-15 08:47）；**当前产库版本为 4.35**（2026-12-28 `pg_dump` 全量快照 + 连通验证，快照内 `config` 表 `schema_version = '"4.35"'`，见 `sql/snapshots/schema_4.35_20261228.sql:16230`）；「#45 已执行」这一条仍成立 | 高（版本现状）；#45 执行时点凭记账，中高 |
| `fn_node_copy` 5 参、`fn_material_delete` 二参 | 已核验事实 | 产库只读复探：批278（2026-12-15，判码 `PGRST202` / `P0001`）+ **2027-01-02 复探**（`fn_node_copy` 空参返 `400 P0001`「p_node 必填」；`fn_material_delete` 探针返 `200 {"already":true}`），两次结论一致；函数体另经快照锚核对（`:4874` / `:4061`） | 高 |
| 仓库 `pending_items` 缺 `created_by` | 已核验事实 | 本次读 `schema.sql:87` 建表语句 | 高 |
| `fn_test_age_pending_item` 签名与返回体 | 签名：已核验事实；返回体：待核验事实 | 签名经 **2027-01-02** 快照定义核对（`sql/snapshots/schema_4.35_20261228.sql:9041` 三参定义 + `:9054` 测试账号卫兵 raise），`RETURNS jsonb` 逐字确认；**返回体本次无调用记录**（只允许测试账号 `2033855837@qq.com` 调用，本轮无该账号凭据） | 高（签名层面）；返回体中低 |
| 冷启动 25.2s / 38.9s | 已核验事实（单次观测） | QA 实测两点，**不构成分布**，不能据此下阈值结论 | 中（结论层面低） |
