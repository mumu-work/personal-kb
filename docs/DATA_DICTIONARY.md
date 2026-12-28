# 知返 · 个人知识与复盘库 · 数据字典（面向开发的技术台账）

**一句话**：这份台账只写「现在生效的东西」——关键 SQL 的依赖条件、函数契约、字段现状、以及踩过一次就不要再踩的技术红线。历史流水不进正文，功能点进度不进正文。

**读者与用法**（三条分工，别混）：

| 想知道什么 | 去哪看 |
|-|-|
| 某条红线是什么、某个函数怎么调、某张表现在有哪些列 | **本台账**（完整版） |
| 快速上手、模块清单、排错第一步 | 仓库 `docs/DEV_HANDBOOK.md`（速查版，批次 98 交付，commit 见批次 98 交付评论） |
| 某个功能点做到哪一步、谁负责、验收标准 | 需求追踪表 Base `JrZVbY6Gla20RssocB3cNVsenSg` |
| 想搞懂系统怎么组织、改东西落在哪 | 手册「3. 架构篇」（拓扑图 / 一次操作的端到端 / 模块生命周期 / 术语表）与「4.1 页面 × 模块对照」 |
| 我要干这件事，该读谁、写谁、动哪几张表 | 本台账 **§〇**（按业务问题找路径，16 条高频） |

**产库版本现状**（**版本号只在本节记账**；手册与部署文档一律写「见字典 §一」，不复制数值）：已执行到 `schema_version = 4.35`。2026-12-19 当日由总调度直连生产库依次执行 `#50`（4.31→4.32，TR-1016）、`#51`（4.32→4.33，TR-1017）、`#52`（4.33→4.34，TR-1018）、`#53`（4.34→4.35，TR-1026）；当日无待执行项。近端链条：`#45`（4.26→4.27，12-15 08:47，TR-899）→ `#46`（4.27→4.28，12-15 13:09，TR-914）→ `#47`（4.28→4.29，12-15 15:5x，TR-916）→ **`#48`（4.29→4.30，2026-12-16 04:45 由总调度直连生产库 COMMIT，TR-941；存量回填 612 行、probe 垃圾删 2 行，`v_events` 的 detail 三键剥离由执行侧当场 `create or replace` 纠偏，记 `config.sql48_report.view_detail_strip_fix`）**。更早：`#28`（4.11→4.12）至 `#40`（4.23→4.24）13 个编号、16 份脚本已于 2026-12-14 全链执行完毕；`#41`\~`#44` 同日由总调度执行（`config.sql41`\~`sql44` 记账为证）。**当前无待执行项**；`#28a`（`fn_material_update`）仍为未执行·待核验。**本批未连库复核**：2026-12-16 用 publishable key 直连 `POST /rest/v1/rpc/fn_stats` 回 401 / `42501 permission denied`（config 与统计函数不对外开放，属设计），故 4.30 取自批307 执行回执（TR-941）与该批在手册附C 的落档；复核路径见文末风险表。下文标「已执行·4.x→4.y」的对象线上已在用；执行状态未见于回执的对象单独标「待核验」。

**运行态基线**（**取数时点＝批次 95 关联域复验当时**；本字典未记该批次的具体时钟，引用时必须同时写「批95 时点」，不得当成现状。当时 `fn_stats` 与 `fn_module_archive` 口径读数：节点 14 个、活跃模块 5 个（指标体系设计 / 数据治理基础 / 生产效率分析 / 质量管理与追溯 / B66导入测试模块）、归档模块 32 个、关联关系 7 条 + 1 条待确认链接（「数据质量规则清单」）。**已明显过期**：批次 298 新人视角评审（任务 7719530734691552518，2026-12-15）实读为活跃 12 / 归档 75 / 关联 22，与本基线差距很大。**运行时一律以 `fn_stats` 实时读数为准**，本行只作「批95 当时长什么样」的历史留档。）

**证据口径**：SQL 对象的清单与版本号取自各补丁脚本头部与正文（本次逐份下载核对 #24 v2 / #25 / #26 v2 / #27 / #28 / #29 原始脚本）；函数与字段基线取自本字典原有清点（SQL #23 v2 之后）；线上存在性取自匿名密钥只读探测（`PGRST202` / `42501` 判据）。凡三者不能互证的，逐条标出，不做推断合并。

## 〇、按业务问题找路径（批339 补）

开发最常见的问题不是「某列叫什么」，而是「我要干这件事，该读谁、写谁、会动哪几张表」。先记住一条链：

```
读：业务问题 ──▶ v_*（视图，只读出口）──▶ 前端 renderAll
写：业务问题 ──▶ fn_*（RPC，security definer）──▶ 业务表（RLS 全开）
```

**三角关系三条规矩**

1. **业务表不直接给浏览器角色**：多数表对 `authenticated` 零表级授权（清单见 §三 各表的「权限」行），直连必回 `42501`。这不是 bug，是设计。
2. **读只走 `v_*`**：视图只对 `authenticated` 开放、`anon` 全拒；敏感正文在视图里只出遮罩，原文必须走 `fn_material_reveal` 这类函数。
3. **写只走 `fn_*`**：函数用创建者权限（`security definer`）落库，所以「表零授权」与「前端能写」同时成立；带乐观锁的写函数还要传 `p_expect_rev`（见 §四）。
4. **能力判断看错误码，不看数据空**：函数不存在或无权限时是 `PGRST202` / `404` / `42501`；返回 200 但 0 行是「真的没有数据」，不能据此说功能没上线。

**业务问题 → 查询路径（16 条高频）**

| 你要办的事 | 先读（视图 / 读函数） | 再写（RPC） | 会动到的表 | 一句话提醒 |
|-|-|-|-|-|
| 删掉一个区块 | `v_blocks` → `v_block_trash` | `fn_block_delete` | `blocks` / `blocks_trash` / `content_hash_ledger` / `events` | `blocks` 没有 `deleted_at`，是整行移进回收站，恢复走 `fn_block_restore` |
| 恢复一个区块 | `v_block_trash` | `fn_block_restore` | `blocks` / `blocks_trash` | 只能恢复账本里查得到的指纹 |
| 删一个节点 | `v_nodes` | `fn_node_trash` | `nodes` / `relations` / `events` | 软删；对已在回收站的节点再回收抛 `P0001`，不幂等 |
| 归档或删除模块 | `v_module_stats` | `fn_module_impact`（预演）/ `fn_module_archive` / `fn_module_delete` | `modules` / `nodes` / `relations` | 先预演，看清会连带哪些节点与关联 |
| 某节点挂了哪些资料 | `v_node_materials` / `v_material_links` | `fn_material_link` / `fn_material_unlink` | `material_links` | 表级零授权，只能经函数 |
| 某资料拆成了哪些节点 | `v_material_links`（`relation='derived'`） | `fn_material_split` | `material_links` / `materials` | 重复拆解要 `p_force` |
| 删掉一份资料 | `v_materials` | `fn_material_delete`（二参 + 链接守卫） | `materials` / `material_links` | 有任一关联即拒；确认串要与资料名逐字一致 |
| 某个对象发生过什么 | `v_events`（按 `object_type` + `object_id`） | `fn_event_add`（服务端事件） | `events` | 大列表分页用 `created_at=lte` 锚点，锚点行含在内 |
| 关联失效了怎么修 | `v_relation_repairs` | `fn_relation_revive_one` / `fn_relation_repoint` / `fn_relation_delete` | `relations` | 删节点不删关联，只写 `invalidated_*` |
| 待连接转成正式关联 | `v_links` | `fn_link_create` / `fn_relation_create` | `pending_links` / `relations` | 待连接表级 DELETE 不开放 |
| 处理待确认条目 | `fn_pending_list` | `fn_pending_resolve` / `fn_pending_resolve_node` / `fn_pending_delete` | `pending_items` / `nodes` | 「标记完成」与「转节点」是两个函数 |
| 存 / 删一份快照 | `fn_version_list` / `fn_version_view` | `fn_create_version` / `fn_version_scope` / `fn_version_delete` | `versions` / `version_tombstones` / `config` | payload 有只读守卫，删是软删 + 墓碑 |
| 导入一批模板 | `fn_batch_list` | `fn_apply_import` / `fn_batch_undo` | `batches` / `nodes` / `blocks` / `relations` | 撤销标记看 `batches.receipt.undoneAt` |
| 项目档案与产出物 | `v_projects` / `v_project_deliverables` / `v_project_fields` | `fn_project_upsert` / `fn_project_deliverable_upsert` / `fn_project_field_upsert` | `projects` / `project_deliverables` / `deliverable_refs` / `project_fields` | 自定义字段不加列，走 `project_fields` |
| 面试场次与题目 | `v_interview_sessions` / `v_interview_questions` | `fn_interview_upsert_session` / `fn_interview_upsert_question` / `fn_interview_session_summary_set` | `interview_sessions` / `interview_questions` / `object_tags` | 时间一律本地墙钟→UTC |
| 类型字典 / 标签字典 | `fn_type_keys` / `fn_tag_list` | `fn_type_*` / `fn_tag_*` | `type_dict` / `tags` / `object_tags` | 两张表都零授权，直连 42501 |

> 口径：写函数名以 `app/api.js` 源码为准，表与列的现状以 §三 为准。这张表给的是「路径」，具体参数签名见 §二 函数字典。

---

## 一、关键 SQL 记录

只收对整体布局、数据结构或授权面有实质影响的补丁——建表批、核心列、乐观锁、书签互斥这个量级。短暂测试、一次性补丁、只加一个读取型 RPC 且不改语义的，不进这张表（列在表末的「未入表但已生效」一行里）。

| # | schema 版本 | 对象变更 | 依赖与执行前提 | 影响面 |
|-|-|-|-|-|
| 基线 `supabase/schema.sql` | 3.1 | 13 张基表（modules / nodes / blocks / relations / pending_links / pending_items / batches / versions / materials / projects / interviews / snapshots / events）+ 13 个函数 + `v_module_stats`；14 张表开 RLS、策略统一「登录用户全权」 | 建库第一步 | 全站读写路径的起点；「表级 RLS 全开、anon 零权限」的口径在此确立 |
| `migration_v3.2.sql` | 3.2 | +21 个函数（`fn_block_save` / `fn_block_create` / `fn_export` / `fn_backup` / `fn_apply_import` / `fn_batch_undo` / `fn_version_rollback` / `fn_mask_payload` 等）+ 2 视图 `v_blocks` / `v_materials` | 紧随基线；不改表结构 | 区块写入、导出脱敏、导入撤销、版本回退四条主链路落位 |
| #8～#11 建表批 | 3.3 → 3.9 | +7 张表：#8 `material_links`；#9 `tags` / `actions`；#10 `blocks_trash` / `content_hash_ledger`；#11 `attachments` / `node_alias`（另 + 来源四字段） | 依赖基线；#10 的指纹账本依赖 #9 已建的对象字典 | 21 张表的格局成型；其中 7 张零表级授权表从此只能经 RPC 读写（红线②的物理基础） |
| #14 | 未在本次取到脚本头（按文档登记为已执行） | 面试库 4 张表：`interview_sessions` / `interview_questions` / `interview_answers` / `object_tags`，配 M7 面试库 RPC 组 | 依赖基线 interviews | M7 面试域上线；`object_tags` 成为跨对象的通用标签关系表 |
| #16（批次 39） | 批次 39 上线 | `review_log` 表（第 22 张）+ `nodes` 追加 6 列（`review_stage` / `next_review_at` / `last_reviewed_at` / `review_count` / `lapse_count` / `review_paused`）+ `v_review_log` + `fn_review_add` / `fn_review_due_list` | 依赖 `nodes`；阶梯口径固定 1/3/7/15/30 天 | 复习域；`next_review_at IS NULL` 表示「未入队」，不是「永不复习」 |
| #17 | 未在本次取到脚本头 | M6 项目库：`projects` 九项固定字段 + `v_projects` + 12 个 RPC（含 `fn_project_upsert` / `fn_project_result_upsert` / `fn_project_link_node` / `fn_project_archive` / `fn_project_purge`） | 依赖基线 projects | 项目经历域；#29 的自定义字段是在此之上的增量 |
| #19 | 4.3 → 4.4 | `blocks` +3 列（`items` jsonb / `render_mode` / `source_anchor`，各带 CHECK）；`nodes` +1 列（`node_role`，CHECK 限「普通/索引页」）；新视图 `v_block_ext` / `v_node_ext`；4 个 setter RPC；`fn_stats` 改为包装 `fn_stats_raw()` | 依赖 blocks / nodes 已有基线列 | 问答对、引用呈现三态、出处段锚、索引页；索引页从统计里扣除，`fn_stats` 签名不变 |
| #20 | 4.4 → 4.5 | `blocks` / `nodes` +`rev`（integer not null default 0）+ CHECK；触发器函数 `zf_rev_bump()`；触发器 `trg_blocks_rev` / `trg_nodes_rev`；15 个单行写函数重建、末位加 `p_expect_rev integer default null`；两扩展视图扩列带出 rev | 依赖 #19 已建的扩展视图 | 并发编辑不再静默覆盖（BUG-140 的库侧底座）；传 NULL = 旧调用行为不变 |
| #21 v3 | 4.5 → 4.6 | 零结构变更：动态目录块遍历 `pg_proc` / 视图目录，统一 revoke public+anon、grant authenticated；豁免 `fn_snapshot_payload` / `v_materials_base` | 依赖 #20 | 授权面收敛，且「以后新增对象自动收权再授」；改豁免项等于开越权口子 |
| #22 | 4.6 → 4.7 | `pending_links` +`extra` jsonb；新增 `fn_link_create(p_from, p_target_text, p_type, p_note, p_extra default '{}')`；`fn_relation_extra_keys` 纳入 confidence/meta；`fn_relation_create` 补 `v_dup` 标志 | 依赖 #7 类关系白名单 | 待连接的唯一写入通道；四类硬约束（类型白名单、说明必填、幂等命中即更新、双事件） |
| #23 v2 | 4.6 → 4.7 | `attachments` +4 列（`file_name` / `mime_type` / `storage_path` / `uploaded_by`）+ 部分唯一索引 `attachments_storage_path_uidx` + RLS 策略 `owner_all_attachments`；私有桶 `node-attachments`（public=false、20 MB、MIME 白名单留空）；`fn_attachment_path_ok` / `fn_attachment_register` / `fn_attachment_orphans`；`storage.objects` 三条策略 | 依赖 storage schema；**v1 因自检段直删 `storage.objects` 被 `protect_delete` 拦下、整份回滚而作废** | 附件体系闭环；表级仍零直授权，读写只走函数 |
| #24 v2 | 4.7 → 4.8 | `pending_links` +`confidence` / `meta`（存量自 extra 回填）；`fn_link_create` 重建为「双写专用列 + extra 全量留档」；新增 `fn_link_delete(from, target_text, type)`；幂等 revoke `pending_links` 表级 DELETE | 依赖 #22；v1 在「全链重建」形态下 §5 必炸（基线批量授权早于建表顺序） | 可信度/补充说明不再静默落 null；待连接有删除入口，但直删仍 42501 |
| #25 | 4.8 → 4.9 | `fn_block_source_set(p_block uuid, p_patch jsonb, p_expect_rev integer default null)`：白名单四键、缺键保持、空串归 null、长度护栏、未变则不写库 | 依赖 #11 四列与 `trg_blocks_source_sync`；须先 #24（版本闸 4.8/4.9） | 任意区块可独立编辑来源四字段而不改正文；`type='来源'` 区块再存正文时仍由触发器覆盖（content 是事实源） |
| #26 v2 | 4.9 → 4.10 | `fn_node_bookmark_set(p_node uuid, p_note text)`：同模块内自动解除旧书签，旧值写入 `events.detail`（`bookmark_old` / `bookmark_new` / `released[]`） | 依赖 nodes；**v1 用数值比较 `4.9 > 4.10` 被判 FALSE→中止，v2 改字符串白名单** | 书签互斥（同模块只留一个）；旧值可从事件摘要回溯 |
| #27 v1 | 4.10 → 4.11 | `v_nodes` / `v_events` / `v_module_stats` 读权修复：事务内运行时诊断属主/ACL/`security_invoker`，按诊断走 A（补 SELECT）/ B（归位 definer）/ C（只补 grant、保持 invoker）三支；记账 `config.sql27_report` | 依赖 #18 对 `v_review_log` 的既有修法；**必须在 SQL Editor 选「Run without RLS」** | 三视图恢复 authenticated 可读；全程不向 authenticated 授基表直读权，§4 比对前后权限集合必须完全一致 |
| #28 v1 | 4.11 → 4.12（**已执行** 2026-12-14） | `fn_relation_extra_keys` 的「矛盾待裁决」白名单追加 `verdict` / `verdict_at`；手法是「原函数改名 `_bak` + 同签名包装」，其余六类返回逐字不变 | 版本闸只接受 4.11/4.12，故须先 #26 v2 与 #27 | 「矛盾待裁决」可落库结构化裁决结论；前端已按降级路径兼容，执行后自动激活 |
| #29 | 4.12 → 4.13（**已执行** 2026-12-14） | 新表 `project_fields`（`project_id` 外键 cascade、`unique(project_id, field_key)` 幂等键、RLS `owner_all_project_fields`）+ `v_project_fields` + `fn_project_field_upsert(p jsonb)` + `fn_project_field_delete(p_field uuid)` | 版本闸要求 4.12，故须先跑 #28（批次 87 开工探针实测产库为 4.11） | 项目档案自定义字段可增删（M6-F02）；项目基表不加列，走独立字表 |

**未入表但已生效**（对布局无实质影响，记录在此以免被当成遗漏）：#12（授权补发）、#13（`fn_node_purge` / `fn_block_purge`）、#15 v2（`blocks.source_page`、`batches.template_version`、`fn_node_open` 等，列已并入字段字典）、#18（复习视图读权 + 导出脱敏闭环，零结构变更）、#21 v1/v2（已作废，以 v3 为准）。

**执行顺序纪律**：基线 → 3.2 → #8～#11 → #13～#19 → #20 → #21 v3 → #22 → #23 v2 → #24 v2 → #25 → #26 v2 → #27 → #28 → #29 → #30 → #31 → #32 → #33 → #34 → #35 → #36 → #37 → #38 → #39 → #40 → #43 → #44 → #45（4.27）→ #46（4.27→4.28）→ #47（4.28→4.29）→ #48（4.29→4.30）→ #49（4.30→4.31）→ #50（4.31→4.32）→ #51（4.32→4.33）→ #52（4.33→4.34）→ #53（4.34→4.35，当前 4.35）。#41 / #42 无版本闸、不参与链式排序（2026-12-14 09:25 执行）。版本闸是链式的，每条补丁只接受「自己预期的前一版或自身版本」，跳序会硬报错（#26 v2 起改为字符串白名单判定，不再用小数比大小）。

**现行结构快照（批次 P0 · 2026-12-28）**：`sql/snapshots/schema_4.35_20261228.sql`（4.35，2026-12-28 由总调度直连产库用 pg_dump 17.12 `--schema-only --no-owner` 导出，含 GRANT / RLS / 触发器 / 索引 + config 台账 60 行种子含 `schema_version="4.35"`）；历史基线 `supabase/schema.sql`(3.1) + `migration_v3.2.sql`(3.2) + `sql/`#49–#53 不再作为重建依据，仅保留作补丁台账。新环境重建以该快照为唯一起点。

**补录（批次236 · 2026-12-14，#28→#40 执行回执整理；批次264 同日追加 #41\~#44 执行记账）**：下列条目均改变数据形态或读写路径，按编号登记；来源为主任务 7714588642999536824 的 SQL 交付评论（2026-12-13 起草）、2026-12-14 执行回执与执行记账评论（7719022244478848237 / 7719029003121593617）。

- **#30**（4.13→4.14）：新表 `project_deliverables`（project_id / title / body / sort_index / created_at）与 `deliverable_refs`（deliverable_id / ref_kind 限 node 或 question / node_id / question_id，二选一 CHECK + 部分唯一索引防重）；视图 `v_project_deliverables` / `v_deliverable_refs`；4 个 RPC（upsert / delete / link / unlink）。§8 把 `projects.deliverables` 存量文本按 `parseDeliverables` 三形态回填，同事务断言失败整份回滚，不可解析行原样不动。
- **#31**（4.14→4.15）：新表 `project_blind_items`（project_id / title / note / status 限 pending、assigned、dismissed / 时间戳），删项目 `set null` 保条目；视图 `v_project_blind_items`；3 个 RPC（create / list / resolve，p_action 取 assign 或 reject）；`project_name` 由服务端实查快照，客户端不可伪造。批次114 待录稿把 status 写成 pending / resolved，以 SQL 交付为准。
- **#32**（4.15→4.16）：`fn_node_move` / `fn_node_copy` / `fn_node_merge` 落地，rev 乐观锁与循环拖拽防护见 2.3 补录。
- **#33**（4.16→4.17）：`fn_tag_parent_set` + `tags_parent_not_self_chk`，标签层级见 2.7 补录。
- **#34**（4.17→4.18）：`fn_stats` 索引页排除口径重建，旧定义留存 `fn_stats_raw`，见 2.11 补录。
- **#35**（4.18→4.19）：版本软删与保留策略 4 个函数 + 软删表 `version_tombstones`，`fn_version_list` 包装过滤已删，见 2.10 补录。
- **#36**（4.19→4.20）：`type_dict` 字典表 + 5 个 `fn_type_*` RPC，见 3.5；`fn_backup_full` 包装注入 schemaVersion 双键，见 2.10 补录。
- **#37**（4.20→4.21）：`fn_material_split` 四参重建，原 #8 三参体 drop、原文留存云盘，见 2.6 补录。
- **#38**（4.21→4.22）：`pending_items` 加 `created_by` 印章列 + `fn_test_age_pending_item` 三守卫，见 2.6 补录。
- **#39**（4.22→4.23）：`materials` 加 `user_id` 印章列 + `fn_material_delete`（红线4：只删库行，storage 对象不碰），见 2.6 补录。
- **#40**（4.23→4.24）：`fn_pending_reopen` 按红线13 改名包装（原名 `_bak40` + 同签名），撤回时同事务回滚下游落点，新增 `rolledBack` 返回体，见 2.5 补录。
- **#41**（批次134）：`v_interview_session_ext` 视图加 `review_summary` 列；2026-12-14 09:25 由总调度执行（`config.sql41_applied_at` 记账），无 schema_version 变更。来源：主任务 7714588642999536824 评论 7719022244478848237 / 7719029003121593617 · 2026-12-14
- **#42**（批次137，BUG-225）：面试时间 +8h 时区偏移存量校正，含 `sql42_backup` 备份行；2026-12-14 09:25 执行（`config.sql42_applied_at`），无 schema_version 变更。来源：同上
- **#43**（BUG-239，4.24→4.25）：`fn_version_list` 快照窗口少返一条的库端修复——要 50 回 50（修复前只回 46）、要 51 回 51、全量 275 完好；2026-12-14 12:54 执行（`config.sql43_applied_at`），执行记录 TR-849 已登记。来源：同上
- **#44**（BUG-240，4.25→4.26）：项目关联解除 dispatcher 落地；2026-12-14 13:03 执行（`config.sql44_report` 记账），执行记录 TR-850 已登记，BUG-240 描述同步补记。来源：同上
- **#45**（BUG-258，4.26→4.27）：`fn_apply_import` 的 update 分支补登 tmp 映射——旧版只在新建节点分支写 `v_tmp_map`，同模板二次导入时 `mode='update'` 的行不带映射，第 3 段关联解析 `fromTmp` 取到 NULL → 400 P0001「关联来源节点不存在：<NULL>」。修法=update 分支用 `targetId` 回登 `v_tmp_map[tmp]=targetId`，让关联段能够反查既有节点；NULL 来源仍按 P0001 拦下、不降级成待连接。自检：重放 update 1 行 200、关联 1 行落真实节点、NULL 来源仍被拦；2026-12-15 08:47 生产库执行（`config.schema_version` 4.26→4.27），执行记录 TR-899，BUG-258 关闭。来源：批258 交付评论 · 2026-12-15
- **#46**（BUG-266，已执行·4.27→4.28）：`fn_node_copy` 重写——函数体内 `delete from _zf30_copy_map;` 补 `where true`，解开 Supabase safeupdate 对无 WHERE 的 DELETE 的拦截（400 21000「DELETE requires a WHERE clause」），此前复制预检与写库被整体关闸。做法=`pg_get_functiondef` 取线上原定义 → `regexp_replace` 只改那一句 → `execute` 回去（不手抄函数体），**原定义备份 `config.sql46_fn_node_copy_backup`、重写后 def_bytes=7306**。2026-12-15 13:09~13:10 由总调度直连生产库单事务执行（`COMMIT`），执行后回读：`schema_version = 4.28`、函数体内无 WHERE 的 DELETE 0 处、真实节点 `p_dry_run=true` 由 400 报错翻转为计划 JSON（实测 `{"mode":"full","dryRun":true,"nodeCount":6,"blockCount":7}`），DB 级复制预检恢复正常。修复前该 400 属**关闸态**、不是「函数缺失」。来源：批278 交付/关单评论（任务 7719349258553478407）· 本批任务书（def_bytes / dry_run 实测串）
- **#47**（BUG-270，已执行·4.28→4.29）：`fn_material_delete` v2——在原二参 `(p_material uuid, p_confirm text)` 上补**链接守卫**：存在任一 `material_links` 关联即 400 P0001「请先解除全部关联」拦下、材料不动；确认串与资料名不一致 400 P0001「确认串与资料名不一致」；不存在 / 已删 id 返 `{deleted:false, already:true}` 幂等；正常删除返 `deleted:true` + material_id。二参空探（`{p_material:null,p_confirm:''}`）返 200 且带 `already:true`，前端 `probeMat` 以此作为**删除按钮激活条件**。2026-12-15 15:5x 由总调度直连生产库部署（4.28→4.29，§3~§6 自检全过，执行记录 TR-916），批291 端到端复验 6/6 PASS（TR-917）。来源：批287 交付评论（任务 7719420477285960911）· 批291 任务书与复验结论 · 2026-12-15
- **#48**（BUG-110，已执行·4.29→4.30）：`events` 加 `source_page text` 列（存量按 `coalesce(detail.source_page, detail.route)` 回填，回填不了保持 NULL、不造数；实测回填 612 行）；BEFORE INSERT 触发器 `fn_events_source_page_fill` 按「NEW.source_page → detail.source_page → detail.route」兜底，**不改 `fn_event_add` / `fn_node_open` 签名**；AFTER INSERT 触发器 `fn_events_prune_open` 只对 node_open / project_open / interview_open 按 (object_type, object_id, action) 分组保留最新 `config.event_retention` 条（缺省/异常兜底 200），配部分索引 `idx_events_open_obj`；清批302 遗留 probe 垃圾 2 行；`v_events` DROP+CREATE 后 8 列（原 7 列逐位保持、`source_page` 追加第 8 列），**detail 的三键剥离（去 content / body / answer）必须保留**——草稿 §6 曾漏带，执行侧回读比对 `view_backup_before` 当场 `create or replace` 恢复，补记 `config.sql48_report.view_detail_strip_fix`。**执行前提与纪律**：必须在 SQL Editor 选「Run without RLS」（橙色）；版本闸白名单只接受 4.29 / 4.30 幂等重入。**影响面**：打开类事件淘汰 201→200 生效；`v_events` 对 authenticated 恢复 8 列可读。2026-12-16 04:45 由总调度直连生产库 COMMIT 执行（TR-941，BUG-110 关闭）；PGlite 同构 scratch 24/24 PASS，smoke_b302 扩 T5e 21/21×2。来源：批307 交付评论 · 2026-12-16
- **#49**（已执行·4.30→4.31，批355a）：新表 `mount_links`（挂载 HTML 云端链接清单元数据，建表 9 列：`id` / `user_id`（归属印章 default auth.uid()）/ `name` / `url`（两列非空白 CHECK）/ `description` default 空串 / `category` default「未分类」/ `sort` default 0 / `created_at` / `updated_at`）；RLS 开 + `owner_all_mount_links`（using 与 with check 同判据 `user_id = auth.uid()`）；表级授权 grant select/insert/update/delete to authenticated、revoke anon/public；索引 `idx_mount_links_user_sort(user_id, sort)`；BEFORE UPDATE 触发器 `fn_mount_links_touch` 维持 `updated_at` 真值。执行记录 TR-1006，草稿提交 `40a2efb`。来源：批355a 任务书 · 批355b/355c 交付评论 · 2026-12-17
- **#50**（已执行·4.31→4.32，批364）：`fn_material_add` 增第 5 参 `p_tags text[]`（入库归一化 trim / 去空串 / 去重；缺省空数组）；四参旧调用行为与返回形态 `{id,...}` 不变，库内只留这一处五参定义、旧四参独立签名已移除，授权收敛 authenticated-only；配套 `fn_material_tags_set(p_material, p_tags)` 同步改签（全量覆盖式）。影响面：资料入库 / 改标签写路径，前端自批364 起带 p_tags，批365 QA 全通过（TR-1022）。执行记录 TR-1016。来源：批364 交付链 · 批365 交付评论 · 2026-12-19
- **#51**（已执行·4.32→4.33，批368）：新建私有 Storage 桶 `kb-materials`（public=false，file_size_limit `52428800` 即 50MB）；`storage.objects` 四条策略 read / insert / update / delete 全部 to authenticated（anon 零读写）；`mount_links` 增两列 `visibility text default 'public'`（CHECK 限 public / private）与 `storage_path text`；种子回填六西格玛「第一章」行至 private、`storage_path='six-sigma-ch1.html'`。影响面：成品 HTML 取件改登录态签名 URL（未登录零调用），旧仓库直连 URL 已 404 下线（三次探测）。执行记录 TR-1017；QA TR-1023（6/6）。来源：批368 交付链 · 批369 交付评论 · 2026-12-19
- **#52**（已执行·4.33→4.34，追补）：#50 重写 `fn_material_add` 时丢失旧体副作用（`v_events` 事件记账 `material_create` 等），按 `config.sql50_report.func_body_` 备份逐段比对后恢复；签名不变（仍五参），类型白名单与默认值口径一并校正；资料新增重新落审计事件。执行记录 TR-1018。来源：批368 交付链（总调度起草追补） · 2026-12-19
- **#53**（已执行·4.34→4.35，批381）：`fn_node_copy` 注入自包含带标块 `<<zf53_rename_guard>>`（可整块回退，不改函数其余体），守卫双锚 `_zf30_copy_map where true` + `conflictWith`；新增改名流（`p_renames`）查重——目标父下 / 同 `module_id` / 同 `number` / 非源自身 / 非回收站即 raise P0001，只查根副本改名键；实测文案「编号重号：改名编号「9」在目标位置与同父同模块既有节点重号，请改用其它编号」；正常路径零变化、跨位置同号放行（BUG-302 不回归）、BUG-028 拦截在位；函数体 7,317→8,626 B，副作用比对 IDENTICAL。终稿留档 https://hisense.feishu.cn/file/Ksv5bmta6oVkGoxugvWc （sha256 `ac8c18a8…`），`sql/053` 17,333 B 已随批383 入库（未重跑）。执行记录 TR-1026。来源：批381 交付评论 · 批382 复验 · 2026-12-19
- **#28a 待核验**：`fn_material_update` 与 #28 verdict 版同编号并存，2026-12-13 实测产库 PGRST202；执行回执只报「#28\~#40 共 16 份」，未逐份点名，故不按已执行登记，待单独探测确认。
- **执行期处置**：sql30 校验 `interviews.deleted_at` 不存在，改为只校验记录存在；sql32_a 附件过户原排在软删之后（0 命中、附件成孤儿），已挪到软删之前；sql40 守卫原查单参、实际二参签名，已改查二参；sql40 自检夹具在受限角色下写被拒，改在管理员上下文写夹具。另清理批次115 遗留 6 行测试夹具。

---

## 二、函数字典

**口径**：函数字典按「内容与结构」「维护与查询」两组共 94 条基线清点（对应 SQL #23 v2 之前的产库目录），逐条给名称、参数、用途与前端调用点；#13 之后的补丁新增函数单列在第二节末，不混入基线表，避免两套签名互相污染。

**「被调用模块」列怎么读**：来自仓库 36 份前端源码的括号级扫描（`SB.rpc('fn_x', {...})` 形式的直接调用点）。`api` 表示统一封装层 `app/api.js`；`mod-*` / `app` 是具体模块文件。标「未见于前端直调点」的，不等于没人调用——可能是服务端自检、迁移脚本或仅被其他函数内部调用。

**基线总数**：94 条（其中 63 条在本次扫描中定位到前端直调点）。

### 2.1 区块的读写、搬运与指纹（15 个）

| 函数 | 参数 | 用途 | 被调用模块 |
|-|-|-|-|
| `fn_block_create` | p_node uuid, p_type text, p_title text, p_content text, p_sensitive … | 新建一个区块（同节点同类型只允许一条的兜底） | app / mod-it21 |
| `fn_block_save` | p_block uuid, p_content text, p_content_hash text | 保存区块正文：旧指纹置失效并记入账本；空正文（含纯空白）直接报 P0001，这条守卫只在产库、repo migration_v3.2.sql 里查不到，全选拆分不能靠它收尾 | mod-b94 |
| `fn_block_rename` | p_block uuid, p_title text | 只改区块标题 | mod-b94 |
| `fn_block_delete` | p_block uuid | 软删区块并入回收站（返回 trashId） | app / mod-b94 / mod-it21 |
| `fn_block_restore` | p_trash uuid | 从回收站整行还原区块（扩展位与来源不丢） | api（统一封装层） |
| `fn_block_trash_purge` | p_trash uuid | 真删一条回收站记录（不可恢复） | —（未见于 36 份前端源码的直调点） |
| `fn_block_copy` | p_block uuid, p_node uuid, p_sort integer | 复制区块到目标节点，扩展位随行 | mod-it21 |
| `fn_block_move` | p_block uuid, p_dir integer | 同节点内上移或下移一位 | app / mod-b94 / mod-it21 |
| `fn_block_relocate` | p_block uuid, p_node uuid, p_sort integer | 跨节点搬移区块，扩展位一个字节不动 | mod-b94 / mod-it21 |
| `fn_block_extra_set` | p_block uuid, p_extra jsonb | 按白名单写区块扩展位 | mod-b94 / mod-it15 / mod-it21 |
| `fn_block_extra_clear` | p_block uuid | 清空区块扩展位 | mod-b94 / mod-it15 |
| `fn_block_hash_history` | p_block uuid, p_limit integer | 区块的指纹变更历史 | —（未见于 36 份前端源码的直调点） |
| `fn_block_hash_restore` | p_block uuid, p_hash text | 按账本里的指纹恢复正文，伪造指纹被拒 | —（未见于 36 份前端源码的直调点） |
| `fn_block_hash_ledger_add` | p_block uuid, p_node uuid, p_old_hash text, p_new_hash text, p_old\_ … | 往指纹账本追加一行（旧指纹 → 新指纹） | —（未见于 36 份前端源码的直调点） |
| `fn_block_import_is_duplicate` | p_block uuid, p_content text, p_hash text | 导入前判定重复：指纹有效看指纹，失效则看正文 | app |

### 2.2 导入与批次（3 个）

| 函数 | 参数 | 用途 | 被调用模块 |
|-|-|-|-|
| `fn_apply_import` | p_plan jsonb, p_bookmark boolean | 把导入计划一次落库，可选写书签 | app / mod-b84 / parser |
| `fn_batch_undo` | p_batch uuid | 撤销整个导入批次，跳过被跳过的条目 | api（统一封装层） |
| `fn_import_version_check` | p_version text | 导入前核对模板版本，低于当前返回提醒 | —（未见于 36 份前端源码的直调点） |

**补录（批次119 · 2026-12-13，KM 统一收录）**

- **批次号承载口径**：`fn_material_add` 无 batch 参数（tags 自批364 起前端可带 p_tags，后端接线已于 2026-12-19 随 SQL #50 执行，4.31→4.32，TR-1016）；导入原稿标题写「导入原稿·批次 <短8位>」、正文写「导入批次号：<完整 uuid>」，反查走 `fn_search` 或 `v_materials` ilike。来源：批次113 · 2026-12-13；tags 口径批364 修订 · 2026-12-18；#50 执行确认 · 2026-12-19
- **`fn_apply_import` 合成 update op 契约**：mode='update'；targetId 必须是已存在的 uuid；blocks 禁带 tags；按 (node_id, type, coalesce(title,'')) 命中即 append；同名须前端去重。来源：批次113 · 2026-12-13
- **`fn_apply_import` update 分支必须登记 tmp 映射（BUG-258 / #45，4.26→4.27）**：tmp 是导入计划里跨段寻址的唯一键（模块段、节点段、关联段共用）；create 分支登记（仓库 `supabase/schema.sql:425`，update 分支自 `:377` 起、425 在 `else`=create 分支；模块段同形状登记在 `:372`，grep 须带 `r_node`）、update 分支也必须拿 `targetId` 回登，否则同模板二次导入的 `[关联]` 行会因 `fromTmp` 解析成 NULL 而被 400 拦下。**凡新增 `mode`，都要回答「这个分支要不要登记 tmp 映射」**。来源：批258 交付评论 · 2026-12-15
- **`batches.receipt.undoneAt` 撤销语义**：撤销标记只写在 receipt JSON 内，表列 `undone_at` 恒为 null；`fn_batch_list` 结果含已撤销批次。来源：批次113 · 2026-12-13
- **`pending_items.source_type='inbox'` 是导入痕迹唯一落点**：导入产生的 newPending 只存 text、不带 source_id。来源：批次113 · 2026-12-13
- **「剥离零残留」判定口径**：以 `v_blocks` 检索命中数为 0 计为剥离干净；`fn_search` 命中原稿正文不计为残留。来源：批次113 · 2026-12-13
- **`fn_apply_import` 策略入参口径**：服务端只认整批 `p_plan->>strategy`，无逐行策略入参；逐节点例外策略需前端拆多批调用（b84 `splitPlans` 承担）。来源：批次M9 · 2026-12-13

### 2.3 节点与模块（11 个）

| 函数 | 参数 | 用途 | 被调用模块 |
|-|-|-|-|
| `fn_node_create` | p_module uuid, p_parent uuid, p_number text, p_title text, p_path t … | 新建小节，重复编号回带冲突标记；带 p_parent 时先校验父节点存在且属于该模块，不满足报 P0001「父节点不存在或不属于该模块」 | app |
| `fn_node_update` | p_node uuid, p_patch jsonb | 改小节字段（白名单，含来源四键） | app / mod-b74 / mod-b94 / mod-it15 / mod-it18 |
| `fn_node_trash` | p_node uuid | 子树软删并让跨边界关联失效 | mod-b94 / mod-it22 |
| `fn_node_restore` | p_node uuid | 还原被软删的子树，连带恢复关联 | api（统一封装层） |
| `fn_node_delete_preview` | p_node uuid | 删除预演：只报数不写库 | —（未见于 36 份前端源码的直调点） |
| `fn_node_subtree_ids` | p_node uuid, p_include_deleted boolean | 取子树节点 id（可含已删节点） | —（未见于 36 份前端源码的直调点） |
| `fn_nodes_rebuild_path` | p_module uuid | 按模块重建节点位置路径（服务端批量回填用） | —（未见于 36 份前端源码的直调点；**批344 起新节点的 `path` 由前端在创建时派生**，见 §11 注2） |
| `fn_module_update` | p_module uuid, p_patch jsonb | 改模块字段 | api（统一封装层） |
| `fn_module_reorder` | p_ids uuid[] | 按给定 id 顺序重排模块 | api（统一封装层） |
| `fn_module_delete` | p_module uuid | 先失效关联、再归档模块（只归档，返回 alreadyArchived:true）；归档后模块名仍被占用，同名新建会被重名守卫拦下 | app |
| `fn_module_impact` | p_module uuid | 模块删除的影响面（含入边与出边） | app / mod-b75 |

**补录（批次236 · 2026-12-14，#32 节点域三函数）**

- **`fn_node_move` / `fn_node_copy` / `fn_node_merge`**（#32，4.15→4.16）：搬运、复制、合并三个写节点树的函数，move / merge 带 rev 乐观锁（`p_expect_rev`），copy 为 5 参 `(p_node, p_target_parent, p_mode, p_renames, p_dry_run)`、函数体内无 `p_expect_rev`（BUG-266 实测：多传第 6 参直接 404 PGRST202）；三者均做循环拖拽防护（不能把节点挪进自己的子树）。函数签名与返回键逐键核对过 `mod-b91.js` / `api.js` 调用契约。**`p_dry_run=true` 出参口径（#46 修复后）**：不再回 400，返回计划 JSON `{mode, dryRun, nodeCount, blockCount}`——`mode` 为本次复制模式（`full` 等）、`nodeCount` / `blockCount` 为将要落的节点与区块数（真实节点实测 6 / 7）；口径由 SQL #46 重写后确立，配合 dry_run 做「先看计划、再落库」的两段式复制。来源：SQL #32 交付评论 · 2026-12-13；#46 执行回执 · 2026-12-15
- **merge 的冲突返回**：合并时关联三元组随之重指向；`merge_dup`（重复关联）与 `merge_self`（自指）以返回值上报、不硬报错；被合并方进回收站、仍可查。来源：同上
- **`sql32_a` 热修**：附件过户原本排在软删之后，实测 0 行命中、附件成孤儿；已挪到软删之前，随 #32 一并执行。来源：2026-12-14 执行回执

### 2.4 关联（双向）（10 个）

| 函数 | 参数 | 用途 | 被调用模块 |
|-|-|-|-|
| `fn_relation_create` | p_from uuid, p_to uuid, p_type text, p_note text, p_extra jsonb | 建一条关联，校验收扩展字段合法性 | app / mod-it04 |
| `fn_relation_update` | p_relation uuid, p_note text, p_expect_note text | 改关联说明，带期望旧值做并发保护 | mod-it14 |
| `fn_relation_extra_set` | p_relation uuid, p_extra jsonb | 按类型白名单改关联扩展字段 | mod-it14 |
| `fn_relation_extra_keys` | p_type text | 某关联类型允许的扩展键清单 | mod-it23 |
| `fn_relations_for` | p_node uuid | 一个节点的双向关联（含反向条目） | —（未见于 36 份前端源码的直调点） |
| `fn_relation_invalidate` | p_module uuid, p_node uuid, p_reason text | 打失效标记，返回本次新增失效条数 | —（未见于 36 份前端源码的直调点） |
| `fn_relation_revive` | （无参） | 两端都活跃时批量撤销删除类失效 | —（未见于 36 份前端源码的直调点） |
| `fn_relation_revive_one` | p_relation uuid | 单条恢复；非删除类失效拒绝 | api（统一封装层） |
| `fn_relation_repoint` | p_relation uuid, p_to uuid | 失效关联改目标并复活 | app |
| `fn_relation_boundary_ids` | p_module uuid, p_node uuid | 跨边界关联涉及的对端节点 id | —（未见于 36 份前端源码的直调点） |

### 2.5 待确认清单与收件箱（13 个）

| 函数 | 参数 | 用途 | 被调用模块 |
|-|-|-|-|
| `fn_inbox_add` | p_text text, p_source_note text | 往收件箱投一条待确认，可带来源说明 | api（统一封装层） |
| `fn_inbox_list` | p_limit integer | 收件箱切片（与清单同一口径） | —（未见于 36 份前端源码的直调点） |
| `fn_pending_list` | （无参） | 待确认清单（总数、条目、分类计数同一谓词） | app |
| `fn_pending_remaining` | （无参） | 未处理条数（与清单同口径） | —（未见于 36 份前端源码的直调点） |
| `fn_pending_handled_list` | p_limit integer | 已处理条目清单（含去向） | api（统一封装层） |
| `fn_pending_deleted_list` | p_limit integer | 已删除条目清单（软删留痕） | api（统一封装层） |
| `fn_pending_resolve` | p_item uuid | 标为已确认，区块型进回收站且可撤回 | api（统一封装层） |
| `fn_pending_resolve_node` | p_node uuid | 某个节点的待确认一次全确认 | api（统一封装层） |
| `fn_pending_reopen` | p_id uuid | 撤回：已处理 → 待确认 | mod-b76 |
| `fn_pending_restore` | p_id uuid | 已删除条目还原回清单 | api（统一封装层） |
| `fn_pending_delete` | p_id uuid, p_reason text | 软删条目并记原因与事件 | app |
| `fn_pending_convert` | p_id uuid, p_node uuid | 转为某节点的补充内容（原文不丢） | —（未见于 36 份前端源码的直调点） |
| `fn_pending_create_node` | p_id uuid, p_module uuid, p_title text | 以该条目新建节点（原文落成首个区块） | —（未见于 36 份前端源码的直调点） |

**补录（批次119 · 2026-12-13，KM 统一收录）**

- **`fn_pending_reopen` 重放语义**：条目已处于待确认时重开返回 {ok:false, reopened:false, alreadyPending:true}，不抛错；仅条目不存在时抛 P0001。来源：批次115 · 2026-12-13
- **收件箱转出留痕**：`handled_as` 恒为 'resolve'；mode / blockId / nodeId / materialId 记在 `events`(action='pending_convert') 的 detail 内。来源：批次115 · 2026-12-13
- **`rolledBack` 载荷**：#40 执行后新增 {mode, block, node, blockId, nodeId}，供撤回转出时回指原落点。来源：批次115 · 2026-12-13
- **`fn_pending_reopen` 对 resolve 态条目的返回体**：返回 HTTP 200 `{ok:true, reopened:true, previous:'resolve', remaining:N}`，撤回判定必须看返回体字段、不能只看 HTTP 状态；`fn_pending_restore` 是软删还原、不动 handled_as，清理已转出条目须先 reopen 后 delete。来源：批次M8重跑实测 · 2026-12-13

**补录（批次236 · 2026-12-14，#40 已执行）**

- **`fn_pending_reopen` 包装形态**（#40，4.23→4.24）：按红线13 手法，原名 `_bak40` + 同签名包装；先调原函数把条目回箱，再按最新一条 `pending_convert` / `pending_material` 留痕，**同一事务**把下游落点撤回——转补充走 `fn_block_delete`（移动式进 `blocks_trash`）、新建节点走 `fn_node_trash`、存资料跳过。`_bak40` 零授权，包装只授 authenticated。verify 11/11、smoke 11/11。来源：SQL #40 交付评论 · 2026-12-13；执行确认：2026-12-14 回执
- **`rolledBack` 值域**：`rolledBack`（已回滚，附 mode / block / node / blockId / nodeId）· `alreadyGone`（下游已不在）· `noId`（留痕缺 id）· `noTrace`（无转出留痕）· `none`（无可回滚对象）。重放已撤回条目返回 HTTP 200 `{ok:false, reopened:false, alreadyPending:true}`，不抛错。来源：同上

### 2.6 资料与附件（10 个）

| 函数 | 参数 | 用途 | 被调用模块 |
|-|-|-|-|
| `fn_material_add` | p_title text, p_body text, p_is_sensitive boolean, p_type text `+ p_tags text[] default '{}'`（**#50 已执行·4.31→4.32，TR-1016**；库内只留五参定义、旧四参独立签名已移除、授权 authenticated-only） | 新增一份资料（可挂 0~N 标签，归一化 trim/去空/去重后落 materials.tags） | app / mod-b76 / mod-b364 |
| `fn_material_tags_set` | p_material uuid, p_tags text[]（全量覆盖式；**#50 已执行·4.31→4.32，TR-1016**） | 补挂/改/清空既有资料的标签（校验归属；内容一致返回 {updated:false,already:true}） | mod-b364 |
| `fn_material_link` | p_material uuid, p_node uuid, p_relation text, p_note text | 把资料挂到节点（派生或引用） | mod-b86 / mod-it14 |
| `fn_material_unlink` | p_material uuid, p_node uuid | 解掉一条资料挂载 | api（统一封装层） |
| `fn_material_split` | p_material uuid, p_node_ids uuid[], p_force boolean | 一份资料拆给多个节点（引用式） | mod-b86 |
| `fn_material_recount` | p_material uuid | 重算资料的拆解状态 | app |
| `fn_material_reveal` | p_id uuid | 本次查看敏感资料正文 | app |
| `fn_attachment_add` | p_title text, p_kind text, p_url text, p_node uuid, p_material uuid … | 新增附件，可挂节点或资料 | —（未见于 36 份前端源码的直调点） |
| `fn_attachment_list` | p_node uuid, p_limit integer | 按节点列附件 | mod-it17 |
| `fn_attachment_link` | p_attachment uuid, p_node uuid | 附件归位，并把对应待确认一并确认 | —（未见于 36 份前端源码的直调点） |
| `fn_attachment_delete` | p_attachment uuid | 删一条附件 | mod-it17 |

**补录（批次119 · 2026-12-13，KM 统一收录）**

**`fn_material_split` 四参重建（#37，已执行·4.20→4.21）**：`(p_material, p_node_ids, p_force default false, p_note default '')`；一次调用原子建全部血缘（单坏节点整批中止）；逐节点返 created / existed，重放 existed:true 且不覆盖已有 note；写 `events`(action='split')；前端现行三参调用透明兼容。原 #8 三参体已 drop、原文留存云盘。来源：批次111 · 2026-12-13；执行确认：2026-12-14 回执

- **字典原登记修正**：本表早期记「fn_material_split 产库 PGRST202 缺失」已过时——产库 #8 三参体本就存在，#37 属重建增强而非新建。来源：批次111 实测 · 2026-12-13
- **归属印章列**：`materials.user_id` / `pending_items.created_by` 新补 uuid default auth.uid()；存量行印章为 NULL，按单账号部署等价放行，新行自动盖章。来源：批次111 · 2026-12-13

**`fn_material_delete`（#39 落地 · v2 见 #47，已执行·4.28→4.29）**：签名 `(p_material uuid, p_confirm text)`。**v2 起两段守卫**：① 链接守卫——存在任一 `material_links` 关联即 400 P0001「请先解除全部关联」，材料保持不动（BUG-270 修复，解除链接后的孤儿材料才可删）；② 逐字确认——`p_confirm` 必须等于资料名，否则 400 P0001「确认串与资料名不一致」。返回：删除成功 `{deleted:true, material_id}`；不存在 / 已删 `{deleted:false, already:true}` 幂等（二参空探 `{p_material:null,p_confirm:''}` 亦回 200 + already:true，前端 `probeMat` 以此判删除按钮激活）。血缘外键 links 精确 + blockRefs（blocks.source_ref 尽力匹配，可能低估）；material_links 随外键 cascade；只删库行、storage 对象不碰；删除前写 `events`(action='delete')。来源：批次111 · 2026-12-13；v2 口径：批287 交付评论 / 批291 复验 6/6 PASS（TR-916 / TR-917）· 2026-12-15

**`fn_test_age_pending_item`（#38，已执行·4.21→4.22）三守卫**：①仅测试账号（2033855837@qq.com）可调用；②目标行 created_by 为空或等于调用者、且未入回收站；③只许改早不许改晚，同值重跑返 already:true，每次写 `events`(action='test_age')。来源：批次111 · 2026-12-13；执行确认：2026-12-14 回执

- **`fn_material_add` 参数名报错特征**：第三参实测为 `p_is_sensitive`（非 p_sensitive）；写错参数名报 schema cache「Could not find the function」，与 PGRST202（函数不存在）同族易误判——先核对参数名再判函数缺失。来源：批次M8重跑实测 · 2026-12-13

### 2.7 标签字典（9 个）

| 函数 | 参数 | 用途 | 被调用模块 |
|-|-|-|-|
| `fn_tag_list` | p_limit integer | 标签字典列表 | mod-tag |
| `fn_tag_create` | p_name text, p_definition text | 建标签（幂等，名字去空格） | —（未见于 36 份前端源码的直调点） |
| `fn_tag_upsert` | p_name text, p_definition text | 建或改标签（幂等） | mod-tag |
| `fn_tag_rename` | p_tag uuid, p_name text | 改名并同步所有节点引用 | mod-tag |
| `fn_tag_definition_set` | p_tag uuid, p_definition text | 只改释义，绝不触碰节点 | —（未见于 36 份前端源码的直调点） |
| `fn_tag_merge` | p_from uuid, p_to uuid | 合并标签：引用改写 + 记合并去向 | mod-tag |
| `fn_tag_delete` | p_tag uuid | 删字典行并解绑，节点一条不删 | mod-tag |
| `fn_tag_detach_all` | p_tag uuid | 从所有节点批量解绑该标签 | —（未见于 36 份前端源码的直调点） |
| `fn_tag_purge_unused` | （无参） | 清理全库零绑定的标签行 | mod-tag |

**补录（批次131 · 2026-12-13，KM 统一收录）**

- **`fn_tag_list` 契约（`p_limit integer default null`）**：仅 authenticated 可调，anon / 未登录一律 42501；返回 `{items:[{id,name,updatedAt,definition,mergedInto,usageCount,canonicalName}],total,zeroUse}`；调用传 `{}` 即可，`p_limit` 缺省即取全库词典；PostgREST 签名缓存提示的参数名为 `p_limit`。来源：批次131 · 2026-12-13

**补录（批次236 · 2026-12-14，#33 标签层级）**

- **`fn_tag_parent_set`**（#33，4.16→4.17）：设置标签的父标签，配合新约束 `tags_parent_not_self_chk` 禁止自指（自己不能是自己的父级）；IT-07 层级验收 12/12 PASS。执行前前端显示「待执行 SQL #33」降级提示，执行后自动消失。来源：SQL #33 交付评论 · 2026-12-13；执行确认：2026-12-14 回执

### 2.8 动作清单（3 个）

| 函数 | 参数 | 用途 | 被调用模块 |
|-|-|-|-|
| `fn_action_list` | p_scope text, p_include_disabled boolean | 页面读动作清单（决定显示哪几个按钮） | —（未见于 36 份前端源码的直调点） |
| `fn_action_upsert` | p_key text, p_label text, p_scope text, p_icon text, p_sort integer … | 加或改一行动作（幂等 upsert） | —（未见于 36 份前端源码的直调点） |
| `fn_action_set_enabled` | p_key text, p_enabled boolean | 启停单个动作 | —（未见于 36 份前端源码的直调点） |

### 2.9 节点别名（3 个）

| 函数 | 参数 | 用途 | 被调用模块 |
|-|-|-|-|
| `fn_alias_add` | p_node uuid, p_alias text, p_sort integer | 给节点加别名，重名带冲突标记 | mod-it15 |
| `fn_alias_list` | p_node uuid, p_limit integer | 别名清单（可按节点过滤） | mod-it15 |
| `fn_alias_remove` | p_alias uuid | 删一条别名 | mod-it15 |

### 2.10 版本、模板与备份（10 个）

| 函数 | 参数 | 用途 | 被调用模块 |
|-|-|-|-|
| `fn_create_version` | p_kind text, p_label text, p_milestone boolean | 整库存档一份（正文 + 结构） | app / mod-b84 |
| `fn_version_list` | p_limit integer, p_module uuid | 版本列表，可按模块过滤 | app / mod-b74 |
| `fn_version_scope` | p_version uuid, p_module uuid | 改版本的归属模块 | app |
| `fn_version_note` | p_version uuid, p_note text | 给某个版本写备注 | app |
| `fn_version_rollback` | p_version_id uuid | 回滚到指定版本（先自动存当前） | api（统一封装层） |
| `fn_template_version` | （无参） | 读当前模板版本与更新时间 | —（未见于 36 份前端源码的直调点） |
| `fn_template_version_set` | p_version text | 写模板版本（格式须合法） | —（未见于 36 份前端源码的直调点） |
| `fn_version_rank` | p_version text | 版本号的比较权重 | —（未见于 36 份前端源码的直调点） |
| `fn_backup_full` | p_note text | 全库备份并给清单（附件二进制不在内） | app / mod-b84 / mod-b86 |
| `fn_backup_preview` | p_backup jsonb | 备份还原预演：报异常，不写库 | —（未见于 36 份前端源码的直调点） |

**补录（批次119 · 2026-12-13，KM 统一收录）**

- **`fn_backup_full` manifest 双键**：注入 `schemaVersion`（验收口径键名）与 `schema_version`（库侧命名）两键，动态包装、不覆盖既有键；manifest 本体含 zf.backup/1 schema、15 表 rows/bytes/sha256 清单、附件 count 与逐条 sha256、payloadSha256、backupHash、versionId。来源：批次104 · 2026-12-13

**补录（批次236 · 2026-12-14，#35 版本软删与保留、#36 备份包装）**

- **`fn_version_delete`**（#35，4.18→4.19）：`p_confirm='DELETE'` 逐字确认，幂等；软删写入 `version_tombstones`（RLS 开、零授权、绕过 versions 的删除保护触发器）。来源：SQL #35 交付评论 · 2026-12-13
- **`fn_versions_purge(p_keep)`**：按保留数清理旧版本，里程碑版本豁免；**`fn_version_retention_set` / `fn_version_retention_get`**：保留规则落 `config`，set 时原子清理。来源：同上
- **`fn_version_list` 包装**：原函数改名 `bak35` + 同签名包装，过滤已软删版本；返回 `{count, items, module}`，`p_limit` 为窗口语义。来源：SQL #35 交付评论 / 批次128 待录条目
- **`fn_backup_full` 包装（#36）**：原名 `bak36` + 同签名包装，manifest 注入 `schemaVersion` 与 `schema_version` 双键（修 BUG-185）。来源：SQL #36 交付评论 · 2026-12-13

### 2.11 事件、搜索与统计（7 个）

| 函数 | 参数 | 用途 | 被调用模块 |
|-|-|-|-|
| `fn_event_add` | p_object text, p_id uuid, p_action text, p_detail jsonb | 写一条操作流水（按表开关判定） | mod-b74 / mod-b76 / mod-it18 |
| `fn_event_write_enabled` | p_table text | 该表当前是否允许写流水 | —（未见于 36 份前端源码的直调点） |
| `fn_search` | p_q text | 九字段命中，分四组返回 | app / mod-it04 |
| `fn_skeleton_apply` | p_node uuid, p_skeleton text | 按骨架只写区块标题，不写占位正文 | app |
| `fn_snapshot_payload` | （无参） | 生成版本快照载荷 | —（未见于 36 份前端源码的直调点） |
| `fn_source_parse` | p_content text | 解析「来源」正文里的四字段 | —（未见于 36 份前端源码的直调点） |
| `fn_stats` | （无参） | 首页统计：模块、小节、区块、资料、待确认计数 | app |

**补录（批次M9 · 2026-12-13）**

- **`fn_stats` 返回体补充字段**：`lastBackupAt`（最近一次完整备份时间，ISO 时间戳）、`lastBackupBytes`（备份包大小，字节数）；前端 b86 备份提醒计时取该值与本地兜底时钟的较晚者。来源：批次M9 · 2026-12-13

**补录（批次236 · 2026-12-14，#34 fn_stats 索引页口径重建）**

- **`fn_stats` 索引页排除口径重建**（#34，4.17→4.18）：从 nodes / mastery / statusCounts 三项里扣除索引页节点（`greatest(0, …)` 防负），其余字段原样透传；原实现留存为 `fn_stats_raw`，签名不变。重建前定义记在 `config.sql34_report.fn_stats_def_before`——该记录显示 #19 的包装层疑似被整卷重跑覆盖，故本次重做。30/30 PASS。来源：SQL #34 交付评论 · 2026-12-13；执行确认：2026-12-14 回执

### 2.12 补丁新增函数（#13 之后，22 条）

以下为基线 94 条之后各补丁净增的可调函数；#27 不新增函数，#28 是「原函数改名 + 同签名包装」不计数。

| 来源 | 函数 | 参数 | 用途 | 执行状态 |
|-|-|-|-|-|
| #13 | `fn_node_purge` | (uuid, text) | 节点级彻底清除，不走回收站；第二参数为文本备注 | 已执行 |
| #13 | `fn_block_purge` | (uuid, text) | 区块级彻底清除，不走回收站 | 已执行 |
| #15 v2 | `fn_node_open` | (uuid, jsonb) | 节点打开入口，第二参数承载打开参数 | 已执行 |
| #15 v2 | `fn_block_source_page_set` | 以脚本为准 | 写入 `blocks.source_page` | 已执行 |
| #15 v2 | `fn_batch_template_set` | 以脚本为准 | 写入 `batches.template_version` | 已执行 |
| #16 | `fn_review_add` | 以脚本为准 | 登记一次复习：入队、推进档位、写 `review_log` | 已执行 |
| #16 | `fn_review_due_list` | 以脚本为准 | 按 `next_review_at` 与暂停标记取到期清单 | 已执行 |
| #19 | `fn_block_items_set` | 对象 ID + 新值 | 写 `blocks.items` | 已执行 |
| #19 | `fn_block_render_mode_set` | 对象 ID + 新值 | 写 `blocks.render_mode`；敏感区块设 full 直接报错 | 已执行 |
| #19 | `fn_block_source_anchor_set` | 对象 ID + 新值 | 写 `blocks.source_anchor` | 已执行 |
| #19 | `fn_node_role_set` | 对象 ID + 新值 | 写 `nodes.node_role`（普通/索引页） | 已执行 |
| #22 | `fn_link_create` | (p_from, p_target_text, p_type, p_note, p_extra default '{}') | 待连接唯一写入通道；#24 v2 重建为专用列双写 | 已执行（后被 #24 v2 覆盖） |
| #23 v2 | `fn_attachment_path_ok` | (text) | 纯函数：路径形状 `nodes/{node}/{uuid}.ext` 且节点存在 | 已执行 |
| #23 v2 | `fn_attachment_register` | 以脚本为准 | 五重校验后注册附件；同 `storage_path` 幂等返回 `existed` | 已执行 |
| #23 v2 | `fn_attachment_orphans` | （无参） | 返回 `{orphanObjects, missingObjects}` 两类偏差 | 已执行 |
| #24 v2 | `fn_link_delete` | (p_from uuid, p_target_text text, p_type text) | 待连接删除的唯一通道（security definer，仅 authenticated） | 已执行 |
| #25 | `fn_block_source_set` | (p_block uuid, p_patch jsonb, p_expect_rev integer default null) | 白名单四键独立编辑来源；带乐观锁 | 已执行 |
| #26 v2 | `fn_node_bookmark_set` | (p_node uuid, p_note text) | 同模块书签互斥，旧值写 `events.detail` | 已执行 |
| #29 | `fn_project_field_upsert` | (p jsonb) | 项目自定义字段新增/改值，`unique(project_id, field_key)` 幂等 | **已执行·4.12→4.13** |
| #29 | `fn_project_field_delete` | (p_field uuid) | 项目自定义字段物理删除，返回 `{deleted:true}` | **已执行·4.12→4.13** |
| #14 | `fn_interview_*`（面试库 RPC 组） | 以线上脚本为准 | M7 面试库读写（会话/题目/答案/标准/标签/关系/恢复） | 已执行；具体个数本次未取脚本，按组登记 |
| #17 | `fn_project_*`（项目库 RPC 组，12 个） | 以线上脚本为准 | M6 项目库读写（`fn_project_upsert` / `fn_project_result_*` / `fn_project_link_*` / `fn_project_archive` / `fn_project_purge` 等） | 已执行 |

**函数总数口径**：94（基线）+ 20（上表逐条登记）+ 2 组（#14 / #17 按组登记，个数未取脚本）= 台账登记 116 条；真实产库函数总数需一次 `pg_proc` 全量盘点才能定，本台账不做推算。

**补录（批次119 · 2026-12-13，KM 统一收录）**

- #36 `fn_type_keys` / `fn_type_add` / `fn_type_rename` / `fn_type_set_disabled` / `fn_type_delete`｜执行状态：已执行·4.19→4.20｜来源：批次104 · 2026-12-13；执行确认：2026-12-14 回执
- #37 `fn_material_split` 四参重建｜已执行·4.20→4.21｜来源：批次111 · 2026-12-13；执行确认：2026-12-14 回执
- #38 `fn_test_age_pending_item`｜已执行·4.21→4.22｜来源：批次111 · 2026-12-13；执行确认：2026-12-14 回执
- #39 `fn_material_delete`｜已执行·4.22→4.23｜来源：批次111 · 2026-12-13；执行确认：2026-12-14 回执
- #46 `fn_node_copy` 重写（清映射表 DELETE 补 `where true`，dry_run 出参翻为计划 JSON `{mode,dryRun,nodeCount,blockCount}`）｜已执行·4.27→4.28｜来源：批278 交付/关单（任务 7719349258553478407）· SQL #46 执行回执 · 2026-12-15
- #47 `fn_material_delete` v2（链接守卫 + 确认串闸，二参签名不变）｜已执行·4.28→4.29｜来源：批287 交付评论 · 批291 复验 6/6 PASS（TR-916 / TR-917）· 2026-12-15
- #30 `fn_project_deliverable_upsert` / `fn_project_deliverable_delete` / `fn_project_deliverable_link` / `fn_project_deliverable_unlink`｜已执行·4.13→4.14（前端 b114 接线已验：激活 16/16、降级 15/15）｜来源：批次114 · 2026-12-13；执行确认：2026-12-14 回执
- #31 `fn_project_blind_create` / `fn_project_blind_list` / `fn_project_blind_resolve`｜已执行·4.14→4.15｜来源：批次114 · 2026-12-13；执行确认：2026-12-14 回执
- *上述补录条目不计入本小节「22 条」的计数口径。*

**补录（批次131 · 2026-12-13，KM 统一收录）**

- **#14 `fn_interview_tag_add` / `fn_interview_tag_detach` 接受 `p_object_type='question'`**：对象类型按字符串分派，题目标签挂 / 摘走这两条；传假 uuid 时返回业务校验错「问题不存在或已删除」（HTTP 400 + 代码 P0001），可据此探测函数可达性与参数校验，不必造真数据。来源：批次131 · 2026-12-13

## 三、字段字典

**口径**：主体是「产品当前态」——每张表当前存在的列、类型、作用。列数按「基线 + 各补丁净增」累加，并在每条后面注明该列来自哪个补丁；`information_schema` 的线上全量复核本次没做，所以凡是补丁推断出来的列数，都在括号里把算式写出来。语义一律保留原字典已核过的内容，不重写。

### 3.1 内容本身（5 张）

**`modules`（模块，界面叫「章节」，8 列）**  
`id uuid` · `name text` · `intro text` · `note text` · `sort_index int` · `archived_at timestamptz` · `created_at` · `updated_at`。权限：RLS 开（`owner_all_modules`），authenticated 增删改查，anon 无。

**`nodes`（节点，界面叫「小节」，28 列 = 原 26 列 + #19 `node_role` + #20 `rev`）**  
`id uuid` · `module_id uuid` · `parent_id uuid` · `number text` · `title text` · `path text`（只承载结构路径，面包屑用；用户写的位置说明**不**落这一列——批次二十四定下的单向口径）· `status text`（未整理/整理中/已整理/待补充/待确认）· `mastery text`（未学/在学/能讲清）· `bookmark_note text` · `sort_index int` · `deleted_at` · `created_at` · `updated_at` · `tags text[]` · `position_note text`（位置说明，由该节点唯一的「位置说明」区块回写，删块即回退）· `source_page text` · `source_type text` · `source_ref text` · `source_time text` · `source_credibility text`（缺省「待核实」）· 复习 6 列：`review_stage` / `next_review_at` / `last_reviewed_at` / `review_count` / `lapse_count` / `review_paused`（#16，阶梯 1/3/7/15/30 天；`next_review_at IS NULL` = 未入队）· `node_role text`（#19，CHECK 限「普通」/「索引页」，索引页不参与整理状态统计）· `rev integer not null default 0`（#20，行级修订号）。  
权限：RLS 开（`owner_all_nodes`），软删不物理删，回收站可还原。

**`blocks`（区块，界面叫「段落」，22 列 = 原 18 列 + #19 三列 + #20 `rev`）**  
`id uuid` · `node_id uuid` · `type text` · `title text` · `content text` · `content_hash text`（只记「最后一次导入写入的片段指纹」）· `source_batch uuid` · `sort_index int` · `updated_at` · `is_sensitive bool` · `extra jsonb`（扩展位，只允许对象，带 `jsonb_path_ops` GIN 索引）· `source_type text` · `source_ref text` · `source_time text` · `source_credibility text` · `content_hash_prev text`（被手动改失效的旧指纹）· `content_hash_invalidated_at` · `source_page text`（#15 v2，区块来源页）· `items jsonb`（#19，问答对数组，CHECK 要求必须是数组）· `render_mode text`（#19，link 跳转 / summary 嵌入摘要 / full 嵌入全文）· `source_anchor text`（#19，出处段锚 ≤200 字符）· `rev integer`（#20）。  
指纹口径（BUG-084 定案 A）：手动保存后旧指纹置失效，下次导入按正文重新对比，不覆盖手动正文。权限：RLS 开（`owner_all_blocks`）；删除走 `fn_block_delete` 进 `blocks_trash`。

**`materials`（资料原文，9 列 = 原 8 列 + #39 `user_id`）**  
`id uuid` · `title text` · `body text` · `is_sensitive bool` · `status text`（未拆解/已拆解…）· `created_at` · `material_type text` · `tags text[]` · **`user_id uuid`（#39 归属印章列，default auth.uid()；存量行为 NULL，单账号部署等价放行、新行自动盖章——批287 实查指认本行此前漏记）**。拆解进度看 `material_links`，挂载数由 `v_material_stats.link_count` 派生（不建冗余列）。删除走 `fn_material_delete`（v2 带链接守卫，见 2.6）。

**`attachments`（附件，16 列 = 原 12 列 + #23 v2 四列）**  
`id uuid` · `node_id uuid` · `material_id uuid` · `title text` · `kind text`（file / image / link）· `url text` · `note text` · `bytes int` · `meta jsonb` · `detached_at` · `deleted_at` · `created_at` · `file_name text` · `mime_type text` · `storage_path text`（部分唯一索引 `attachments_storage_path_uidx`，同一对象不能挂两次）· `uploaded_by`（#23 v2）。  
权限：**表级零授权**（anon / authenticated 都无），只能经 `fn_attachment_*` 读写。节点被删时 `fn_node_attachments_detach` 只解除挂载、不动附件本体。

### 3.2 内容的结构（3 张）

**`snapshots`（结构快照，7 列）**`id` · `module_id` · `name` · `bookmark_node_id` · `distribution jsonb` · `note` · `created_at`。RLS `owner_all_snapshots`。

**`projects`（项目经历，8 列）**`id` · `name` · `company` · `role_scope` · `landing_scope` · `start_date date` · `end_date date` · `note`。RLS `owner_all_projects`。自定义字段**不在本表加列**，走 `project_fields`（#29）。

**`interviews`（面试题，4 列）**`id` · `question` · `answer` · `note`。RLS `owner_all_interviews`。

### 3.3 内容之间的关系（5 张）

**`relations`（正式关联，10 列）**`id` · `from_node` · `to_node` · `type text`（七值枚举：上游依赖 / 下游延伸 / 对比辨析 / 跨模块协同 / 实战案例应用 / 面试考察记录 / 矛盾待裁决；`unique(from_node,to_node,type)`）· `note` · `extra jsonb` · `created_at` · `invalidated_at` · `invalidated_reason`（node_trash / module_delete / 人工）· `note_updated_at`。删节点或删模块**不删关联**，只打失效标记，等「关联枢纽 → 待修复」恢复或重指向。#28 不新增列（只放行 `extra` 里的 `verdict` / `verdict_at` 两键）。

**`pending_links`（待连接，10 列 = 原 7 列 + #22 `extra` 1 列 + #24 v2 `confidence` / `meta` 2 列）**  
`id` · `from_node` · `target_text` · `type` · `note` · `activated_relation_id` · `created_at` · `extra jsonb not null default '{}'` · `confidence text` · `meta text`。#24 v2 起 `fn_link_create` 把 `p_extra->>'confidence'` / `'meta'` 双写进专用列，`extra` 照旧全量留档；存量行自 `extra` 回填。表级 DELETE 不开放，删只能走 `fn_link_delete`。

**`pending_items`（待确认清单，13 列）**`id` · `source_type`（block/status/inbox/attachment）· `source_id` · `node_id` · `text` · `resolved_at` · `created_at` · `source_note` · `deleted_at` · `delete_reason` · `handled_as`（resolve/convert/create_node）· `handled_node_id` · `handled_at`。

**`material_links`（资料挂载，6 列）**`id` · `material_id` · `node_id` · `relation`（derived 拆解产生 / reference 引用）· `note` · `created_at`。表级零授权，经 `fn_material_link` / `fn_material_unlink` / `fn_material_split`；重复拆解要 `p_force`。

**`node_alias`（节点别名，5 列）**`id` · `node_id` · `alias` · `sort_index` · `created_at`。别名 1～80 字，同节点重复由函数拦下。表级零授权，经 `fn_alias_*`。

**`mount_links`（挂载 HTML 云端链接清单，11 列；#49 建表 + #51 扩列）**`id`（PK，default gen_random_uuid()）· `user_id`（归属印章，default auth.uid()）· `name` / `url`（非空白 CHECK）· `description`（default 空串）· `category`（default「未分类」）· `sort`（default 0）· `visibility`（default 'public'，CHECK 限 public / private；#51 增）· `storage_path`（私有对象在桶内相对路径；#51 增）· `created_at` · `updated_at`（BEFORE UPDATE 触发器 `fn_mount_links_touch` 维持真值）。索引 `idx_mount_links_user_sort(user_id, sort)`。权限：RLS 开（`owner_all_mount_links`，using 与 with check 同判据 `user_id = auth.uid()`），authenticated 表级增删改查直授，anon/public 归零。口径（2026-12-19 现状）：public 行只存清单元数据、HTML 本体存 GitHub 仓库；private 行成品 HTML 已迁入私有桶 `kb-materials`（public=false，50MB，四条 storage 策略全 to authenticated），取件走登录态签名 URL（未登录零调用），旧仓库直连 URL 已 404 下线；种子六西格玛「第一章」行 = visibility private + storage_path `six-sigma-ch1.html`。本地文件挂载（IndexedDB zf.mounts.v1）保留共存、仅本机可见。来源：#49 交付评论（批355a）· #51 执行记录 TR-1017（批368/369）· 2026-12-19

**补录（批次236 · 2026-12-14，#30 / #31 / #35 新增 4 张表字段）**

- **`project_deliverables`**（#30，项目产出物实体，5 列）：`project_id` · `title` · `body` · `sort_index` · `created_at`。原 `projects.deliverables` 文本列保留不回写，两路各自独立。来源：SQL #30 交付评论 · 2026-12-13；执行确认：2026-12-14 回执
- **`deliverable_refs`**（#30，产出物逐条引用，4 列）：`deliverable_id` · `ref_kind`（只能取 node 或 question）· `node_id` · `question_id`；ref_kind 与两个 id 列二选一 CHECK，同键部分唯一索引防重，`link` 重放返回 `existed:true`。来源：同上
- **`project_blind_items`**（#31，项目盲区条目）：`project_id`（删项目走 `set null` 保条目）· `title` · `note` · `status`（pending / assigned / dismissed）· 时间戳列（创建与处理时刻；批次114 待录稿记为 `resolved_*`，具体列名待取脚本核验）；`project_name` 由服务端实查快照。来源：SQL #31 交付评论 · 2026-12-13
- **`version_tombstones`**（#35，版本软删墓碑）：RLS 开、表级零授权，`fn_version_delete` 软删版本时写入，绕过 versions 的删除保护触发器；具体列未在交付评论中列出，待取 #35 脚本核验。来源：SQL #35 交付评论 · 2026-12-13

### 3.4 操作历史与回收（5 张）

**`batches`（导入批次，12 列）**`id` · `created_at` · `source_digest` · `file_summary` · `receipt jsonb`（写入/跳过计数）· `created_node_ids` · `created_module_ids` · `created_relation_ids` · `updated_blocks jsonb` · `undone_at` · `old_content_hash text`（BUG-084）· `template_version text`（#15 v2）。

**`versions`（版本历史，11 列）**`id` · `created_at` · `kind`（auto/manual/pre-rollback/pre-undo/pre-delete）· `label` · `is_milestone bool` · `payload jsonb` · `bytes int` · `node_count int` · `block_count int` · `scope_module uuid` · `note`。只读守卫 `fn_versions_guard`：`payload` / `bytes` / `kind` / `created_at` / `id` 一律拒改。

**`events`（操作流水，6 列）**`id` · `object_type` · `object_id` · `action` · `detail jsonb` · `created_at`。`detail` 能力：状态流转写 `old_status` / `new_status` / `source` / `ui` / `nodeTitle`（#15 v2）；书签互斥写 `field=bookmark_note` / `bookmark_old` / `bookmark_new` / `released[]`（#26 v2，`bookmark_old` 是**被设置节点自身**的旧值，`released[].old` 是**被解除的那条**书签的旧值，两者不同字段）。

**`blocks_trash`（区块回收站，12 列）**`id` · `block_id` · `node_id` · `type` · `title` · `content` · `is_sensitive` · `sort_index` · `trashed_at` · `reason`（deleted / merged）· `merged_into uuid` · `payload jsonb`（删除时完整行）。表级零授权，经 `fn_block_delete` / `fn_block_restore` / `fn_block_trash_purge`。

**`content_hash_ledger`（指纹账本，9 列）**`id` · `block_id` · `node_id` · `old_content_hash` · `new_content_hash` · `old_content` · `kind` · `batch_id` · `created_at`。改正文前先入账；`fn_block_hash_restore` 只恢复账本里查得到的指纹，未入账一律拒——「可恢复」与「不能伪造」同时成立。

**补录（批次119 · 2026-12-13，KM 统一收录）**

- **batches 入账口径**：撤销标记分两处——receipt jsonb 内的 `undoneAt` 与表列 `undone_at`；本批实测后者恒为 null，判断是否已撤销须读 receipt。`fn_batch_list` 含已撤销批次。来源：批次113 · 2026-12-13
- **`fn_block_delete` 移动式语义**：blocks 行被直接删除（blocks 表无 deleted_at，存活 = 行存在），删除前整行载荷落 `blocks_trash.payload`；恢复经 `fn_block_restore`。来源：批次113 · 2026-12-13
- **`fn_node_trash` 重复回收**：对已在回收站的节点再次回收抛 P0001，不做静默幂等。来源：批次115 · 2026-12-13

**补录（批次137 · 2026-12-14，KM 统一收录）**

- **`project_landing_change` 行的 `detail` 口径**：`detail` = `{at, via:"fn_project_upsert", new_status, old_status}`，写入路径 `via` 固定为 `fn_project_upsert`；`old_status` 为 `null` 表示「未标注」状态的首设（此前无旧状态值）。该形状在 `v_events` 读到同名 `project_landing_change` 行时一致。来源：批次133 开发实测 · 2026-12-14（产库实测）

### 3.5 系统配置与字典（3 张）

**`config`（设置，2 列）**`key text`（`schema_version` / `template_version` / `event_retention` / `sqlN_report`）· `value jsonb`。每份补丁尾部写自己的 `sqlN_report`，跑没跑过事后查得到。

**`tags`（标签字典，7 列）**`id` · `name`（1～64 字，唯一）· `definition` · `parent_id` · `merged_into` · `created_at` · `updated_at`。用量不存表，由 `v_tag_usage` 派生；清退规则是全库（含回收站节点）零绑定才删字典行。表级零授权，经 `fn_tag_*`。

**`actions`（动作字典，11 列）**`id` · `key`（正则 `^[a-z0-9_.-]+$`）· `label`（1～32 字）· `scope`（block/node/page/global）· `icon` · `sort_index` · `enabled bool` · `handler` · `requires jsonb` · `created_at` · `updated_at`。现有 3 行：`copy_ref` / `tag_add` / `block_attr`。前端只认这张表，未启用动作不显示也不置灰。表级零授权，读经 `fn_action_list`、写经 `fn_action_upsert` / `fn_action_set_enabled`。

**补录（批次119 · 2026-12-13，KM 统一收录）**

**`type_dict`（#36，已执行·4.19→4.20）**：PK(kind, value)，kind∈block_kind / relation_type，列含显示名、停用位、locked、排序号；RLS 开启、表级零直授权，读写一律经 fn_type\_\*；播种 10 个区块类型 + 7 个关联类型（locked=true，与 ZF_BLOCK_TYPES / GROUP_OF 逐字对齐，on conflict 幂等）；locked 行拒删、已被使用报「已被使用（N 处）」。来源：批次104 · 2026-12-13；执行确认：2026-12-14 回执

**补录（批次131 · 2026-12-13，KM 统一收录）**

- **`tags` 表对浏览器角色零表级授权（线上实测直连返回 403 / 42501）**：标签字典读只能走 `fn_tag_list`，写只能走 `fn_tag_*` 系列，前端不得直连该表取字典。来源：批次131 · 2026-12-13

### 3.6 复习、面试、项目自定义字段（5 张）

| 表 | 来源 | 现状 |
|-|-|-|
| `review_log` | #16（批次 39） | 复习记录流水，复习次数明细来源。**字段清单以线上脚本为准**，本次未取脚本，不登记未知列 |
| `interview_sessions` | #14 | 面试会话主表。**本次仅登记表名与用途**（#14 只给对象清单），字段清单与时间列口径见本节末说明 |
| `interview_questions` | #14 | 面试题目 |
| `interview_answers` | #14 | 面试答案 |
| `object_tags` | #14 | 跨对象通用标签关系表 |

**`project_fields`（#29，已执行·4.12→4.13，6 列）**`id` · `project_id uuid`（外键 `on delete cascade`）· `field_key text`（trim 后必填、≤60 字；与 `project_id` 组唯一键，同名即改值）· `field_value text`（≤2000 字，可空串）· `sort_index int`（缺省 `max+1`）· `created_at`。RLS 开（`owner_all_project_fields`），基表对 authenticated 零直授权，读走 `v_project_fields`、写走两个 RPC。

**`interview_sessions.happened_at`**（#14）类型 `timestamptz`。口径：写侧必须「本地墙钟 → UTC 瞬时」（`new Date(v).toISOString()`），读侧一律按浏览器本地渲染，**禁止截 UTC 字符串取日期**（前端 `m7LocalToUtcIso` / `fmtLocalDay`，见开发手册「四、排错手册」BUG-225）。

### 3.7 视图（只读出口，22 个）

基线 18 个：`v_actions` / `v_block_sources` / `v_block_trash` / `v_blocks` / `v_events` / `v_material_links` / `v_material_stats` / `v_materials` / `v_module_stats` / `v_node_aliases` / `v_node_attachments` / `v_node_materials` / `v_node_sources` / `v_nodes` / `v_pending_live` / `v_relation_repairs` / `v_tag_usage` / `v_relations`。

补丁新增 4 个：`v_review_log`（#16）· `v_block_ext`（#19，6 列：id / node_id / items / render_mode / source_anchor / rev）· `v_node_ext`（#19，3 列：id / node_role / rev）· `v_project_fields`（#29，已执行）。#30 / #31 另增 3 个视图，见本节补录。

口径：视图只对 authenticated 开放，anon 对全部视图零授权，一个例外都没有；权限敏感正文在 `v_blocks` / `v_materials` / `v_block_trash` 里只出遮罩，原文必须走 `fn_material_reveal` 这类函数。`v_module_stats` 基线漏发过表级 SELECT，由 #27 修复。

**补录（批次119 · 2026-12-13，KM 统一收录）**

- **`v_links`（线上已存在，本清单此前未登记）**：列集 = id / from_node / target_text / type / note / activated_relation_id / created_at；**不暴露 confidence / meta 及类型专属键**，读待连接的扩展信息只能直读 `pending_links`。来源：批次113 · 2026-12-13（批次117 直读复核）
- **#30 / #31 三视图已可用**：`v_project_deliverables` / `v_deliverable_refs`（#30，4.13→4.14）、`v_project_blind_items`（#31，4.14→4.15），随 SQL 执行已可读；列集以交付评论为准（#30：项目产出物与逐条引用；#31：project_id / title / note / status / 时间戳 / 服务端快照的 project_name）。来源：批次114 · 2026-12-13；执行确认：2026-12-14 回执
- **`v_interview_questions` 不排除 deleted_at 行**：`fn_interview_delete` 仅软删，该视图仍返回已删面试题，计数时须自行过滤。来源：批次117 · 2026-12-13

**补录（批次130 · 2026-12-13，KM 统一收录）**

- **`v_interview_questions` 的 `tags` 列（数组）**：口径 = 题目标签；前端用法 = 按 `select=id,session_id,tags&deleted_at=is.null` 全量读，服务于 M7 同类问题对比标签池。归属 #14 面试库四表（该视图此前只登记 deleted_at 口径、未给列清单，本条补列；视图不排除 deleted_at 行，删除过滤在前端侧）。来源：批次127 · 2026-12-13

**补录（批次131 · 2026-12-13，KM 统一收录）**

- **`v_interview_questions.tags` 的元素形状 = `{"id","name"}`**：`tags` 为数组列，每项只出 `id` 与 `name` 两个键；`ivQuestions` / `ivQuestion` 两个查询均为 `select=*`，故 `tags` 随记录自带、无需显式选列。来源：批次131 · 2026-12-13
- **`v_material_links` 的 relation='derived' 实测写入值**：M8-F09「按模板拆分为知识目录」产生的拆分血缘以 `relation='derived'` 落库（拆分 3 节点即 3 行 derived），原资料正文不动；前端读拆分血缘按 derived 过滤。来源：批次M8重跑实测 · 2026-12-13

**补录（批次134 · 2026-12-14，KM 统一收录）**

- **`v_events` 的 PostgREST keyset 分页口径**：`select=*&order=created_at.desc&limit=200&created_at=lte.<本页锚点 oldest>`，锚点行自身包含在内，故每页净新增约 199 行；前端（b205 模块「加载更早 200 条」）以本页最旧时间戳作为下一页锚点，见底判据为返回行数不足一页，不再依赖「已到最早记录」文本。2026-12-14 线上实测：40 条首屏起连翻 13 页至 2,592 行，与 `v_events` 当轮 `count=exact`（`0-0/2592`）逐一对平。计数口径三态：未翻页沿用 b75 原生「共 500 条（库内最近 500 条）」；翻页中「已加载 N 条」逐页刷新；到底「共 N 条（库内全量）」。来源：批次119 用户决策（扩窗口并带分页）+ 2026-12-14 KM 线上终判
- **`v_events` 作为流水与全部事件两个只读出口的共同底座**：状态变更流水视图在客户端按类别 / 节点 / 时间二次筛选（视图本身不提供这些筛选列），故流水视图「共 N 条」是筛选后条数、翻页条则报库内全量，两者口径不同不可混用。来源：2026-12-14 KM 线上实测

**补录（批次137 · 2026-12-14，KM 统一收录）**

- **`v_events` 另有顶层 `old_status` 列**：`old_status` 除写在 `events.detail` 内，也作为视图顶层列直接可读；批205 起该列随 keyset 分页一并可用，翻页口径见本节批次134 两条记录。来源：批次133 开发实测 · 2026-12-14（产库实测）

补录（批次348 · 2026-12-16，KM 统一收录；随 SQL #48 执行落地）

- `v_events` 由 7 列重建为 8 列：原 7 列逐位保持不变，`source_page` 追加为**第 8 列**；对 authenticated 恢复 8 列可读（#48 已执行·4.29→4.30，2026-12-16 04:45 单事务 COMMIT，执行记录 TR-941）。来源：批348 任务书 · 本日执行回执
- `v_events` 的 `detail` 列口径（纪律）：必须在视图定义里保持三键剥离的子查询 `((coalesce(e.detail,'{}'::jsonb)-'content')-'body')-'answer'`，**任何重建 `v_events` 的 SQL 不得直取 `e.detail`**——直取会把正文、正文块与问题回答一并带进只读出口。该口径为批307 执行侧纠偏所立，DEV_HANDBOOK 批次307 锚节与本条同口径，两边保持一致。来源：批307 交付 · 批348 复核回写 2026-12-16

## 四、关键技术说明

这一节只写「不知道就会踩坑」的口径，每条给：口径是什么、为什么、依据在哪、踩过什么。

**1. 红线②——浏览器不直连业务表。**  
读走 `v_*` 视图，写走 `fn_*` RPC（`security definer`）。这条不是风格偏好：7 张表连表级授权都没给（`actions` / `attachments` / `blocks_trash` / `content_hash_ledger` / `material_links` / `node_alias` / `tags`），页面想绕过去直接改表，物理上做不到。改这条等于开越权口子。

**2. RLS 一律保持开启，不因「单用户系统」关掉。**  
21 张基础表里 14 张开 RLS、策略统一「登录用户全权」（14 条）；anon 对所有表、视图、函数都是零权限。单用户不等于不需要行级权限——它是「anon 拿不到数据」的最后一道兜底。任何「先关掉 RLS 方便调试」的做法都不接受，调试环境另建库。

**3. 乐观锁 `p_expect_rev`——三态返回，不是抛错。**  
`blocks` / `nodes` 的 `rev` 由 `trg_*_rev` + `zf_rev_bump()` 自动维护（`new.rev := coalesce(old.rev,0)+1`），页面不要自己算。15 个单行写函数末位都有 `p_expect_rev integer default null`：传 NULL = 旧行为不变；传值时按行锁（`FOR UPDATE`）比对，不一致返回 `{"id":…, "conflict":true, "currentRev":…}`，页面拿 `currentRev` 重载即可，**不要 catch 异常**。前端在 `SB.rpc` 层统一注入（批次 94）。这是 BUG-140「并发写丢内容」的库侧底座。

**4. storage 触发器禁直删——对象删除只能走 Storage API。**  
`storage.objects` 上有 Supabase 自带的 `protect_delete` 触发器，任何 `delete from storage.objects` 都会被拒：`ERROR 42501 Direct deletion from storage tables is not allowed`。#23 v1 的自检段正是直删做清场，被拦下、整份事务回滚、产库停在 4.6 并留下失败报告，v2 改成「storage 零写」才全绿。**SQL 侧永远不要试图删 storage 对象，也不要写 `storage.*`。**

**5. 书签互斥——同模块内只留一个，各模块各设各的。**  
`fn_node_bookmark_set(p_node, p_note)`（#26 v2）在服务端解除同模块旧书签，不是前端提醒。「各设各的」指互斥范围是**模块**，不是全库：A 模块的书签不影响 B 模块。旧值必须可回溯：`events.detail` 里 `bookmark_old` 是被设置节点自身的旧值、`released[].old` 是被解除那条书签的旧值，自检时别把两者当同一个字段查（v1 就是这么挂的）。

**6. 缺 SQL 的探测降级——PGRST202 / 404 才置灰，401 不等于缺失。**  
判据三条：`PGRST202`（函数不存在）与 404 → 按钮置灰 + 明示「需要执行 SQL #N 后可用」+ 点击重探测；`42501`（401）说明函数**存在**但 anon 无权限，是正常态，绝不能当缺失。`PGRST202` 的 `hint: Perhaps you meant to call the function public.fn_x(p_a, p_b)` 会直接泄露线上真实签名，是核对签名的免费通道。注意 schema cache 有刷新延迟，探测结果存在假阴性。

**7. 动态授权目录块——新增对象自动收权再授。**  
#21 v3 用遍历 `pg_proc` / 视图目录的两段动态块，统一 `revoke … from public, anon` + `grant execute/select … to authenticated`，不是一次性清单。以后新增函数/视图只要进了目录就自动被收权再授，**不需要每次补丁手写授权**。两个豁免项 `fn_snapshot_payload` / `v_materials_base` 是刻意留的例外，动它们等于开越权口子。

**8. `schema_version` 自记账 + 字符串白名单版本闸。**  
每份补丁尾部写 `config.schema_version` 与自己的 `sqlN_report`（诊断明细、修法、自检结果）。**版本号是 4.9 → 4.10 → 4.11 的序列，不是小数**：#26 v1 用 `v_cur > 4.10` 比较，PostgreSQL 把 4.9 当 4.90 判成「已高于目标」，正常升级被误杀中止；v2 起彻底删掉大小比较，改成「只接受本补丁预期的前一版或自身版本」的白名单。新写版本闸一律照 v2 的写法。

**9. 视图读权修复三分支——先诊断再下药，且绝不授基表直读。**  
#27 的做法：事务内先打印每个视图的属主 / ACL / `security_invoker` 状态 / authenticated 对依赖闭包的可读性，再按诊断走 A（视图缺 SELECT → 补 grant）、B（`security_invoker=on` 且依赖对象不可读 → 归位 definer，沿用 #18 对 `v_review_log` 的修法）、C（底层本就可读 → 只补 view 的 grant，**保持 invoker**，别把视图改回 definer 丢了行级过滤）。§4 必须比对修前修后 authenticated 的基表权限集合完全一致。执行时必须在 SQL Editor 选橙色「Run without RLS」，白色 Run 会以受 RLS 约束的身份执行，诊断失真。

**10. 指纹口径——BUG-084 定案 A。**  
`content_hash` 只记「最后一次导入写入的片段指纹」；手动保存后旧指纹置失效（`content_hash_prev` / `content_hash_invalidated_at`）并记入 `content_hash_ledger`，下次导入按正文重新对比，**不覆盖手动正文**。撤销导入时跳过 `skipped` 条目，不能反向覆盖手动改过的段落。

**11. 位置说明单向同步。**  
`nodes.position_note` 由该节点唯一的「位置说明」区块回写，删块即回退；`nodes.path` 只承载结构路径（面包屑），用户写的位置说明绝不落 `path`。这是批次二十四定下的单向口径，两个字段别互相写。  
**注2（批344 实测订正）**：`path` 的**写入责任在前端、不在后端**——`fn_node_create` 收到 `p_path=null` 时服务端不派生（实测新节点落库 `path=null`，6/6 抽样全空），且 `fn_nodes_rebuild_path` 无前端直调点。故自批344 起，`app/mod-m2.js`（锚 `function zfM2StructuralPath(` / `function zfM2InstallCreateNodeWrapper(`）在建节点时按「模块名 / 祖先链(parent_id) / 自身」派生 `p_path` 再落库，格式与库内既有行一致（`模块名 / 编号 标题 / 编号 标题`，顶层节点也带模块名）。派生只认结构字段，**不取用户填的「位置说明」**。存量 `path IS NULL` 的历史行**本批不回填**（回填会与 app.js 的面包屑兜底/书签路径行叠加出重复模块名，且属产库批量写、需另行授权）。

**12. 敏感区块禁嵌入全文——数据层兜底，不靠前端拦。**  
`blocks.render_mode` 设 `full` 时，若该区块 `is_sensitive`，数据层直接报错：「敏感区块不提供「嵌入全文」，只可用跳转或嵌入摘要」。前端的置灰只是提示，真正的门在库里。

**13. 扩展函数的手法——原名留存 + 同签名包装。**  
#28 要往白名单里加两个键，做法不是重写原函数（会语义漂移），而是「原函数逐字保留、改名 `_bak`，再建同签名包装函数追加两键」，其余类型返回完全不变。回滚就是把包装 `drop`、把 `_bak` rename 回来。这条手法可复用，但**必须留可回滚路径**，且要触发依赖方的计划缓存失效。

**14. 同类型区块只渲染首条——blockByType 按类型建索引的副作用。**  
前端按 blockByType 给区块建索引，同一节点里同类型区块只渲染首条；固定 section 区块与自定义区宿主各占一条。后果是节点里若存在第二条同类型区块，它不会出现在页面上：碰到「内容不见了」先查库（v_blocks）确认是否真有第二条，不要直接再加一块——加块只会把重复留在库里。依据：批次135（M3-F17/F18）· 2026-12-13 交付评论的 KM 待录条目，实现位置 app/mod-b91.js；同日 L4 全选拆分断言即按「全库仅 1 份（dupCount=1）+ 原节点无空块残留」判定。

**15. 页面数据 stale 不静默写——报「该内容已被另一处修改」。**  
trashNode 等页面入口在提交前比对区块版本，stale 时直接报「该内容已被另一处修改」并中止，不拿旧数据继续写。这与本章第 3 条是同一条链路的两端：库侧 p_expect_rev 不一致时返回 conflict:true 而不抛错，界面侧负责把它翻成用户看得懂的提示并保持零写入。依据：批次135 · 2026-12-13 交付评论的 KM 待录条目；批次135 拆分执行前的 stale 检查即按此口径（区块已变 → toast、零写入中止）。

---

## 五、与开发手册的分工与关系

两部分工是固定的，改任何一边都要同步另一边：

|  | 开发手册（速查版） | 本台账（完整版） |
|-|-|-|
| 位置 | 仓库 `docs/DEV_HANDBOOK.md`（批次 98 交付，commit 见批次 98 交付评论） | 本文档 |
| 面向 | 上手、排错第一步、模块与 RPC 一眼查 | 字段级完整清单、函数契约、补丁依赖链、红线全文 |
| 更新节奏 | 跟代码一起提交 | 跟补丁一起更新（每份 SQL 执行后回填） |
| 冲突时 | 以本台账为准 | — |

**互链状态**：手册文首已写明「字段级完整台账以云文档数据字典（`E1ZgdI3ZmodwWlxMpyUcsS5rnjg`）为准」，本节为反向入口；**本台账全文已同步落进仓库 `docs/DATA_DICTIONARY.md`（批288 · 2026-12-15），云文档与仓库文件互为镜像，改一处必须两处同写**。手册「5. 接口手册」的 RPC 清单与本文第二节同源；手册「8. 排错手册」的每条速查，对应本文第四节的一条红线全文；手册「3. 架构篇」「4.1 页面 × 模块对照」讲前端组织与改动落点，具体读/写路径回到本文 **§〇** 与 **§三**。

**原已登记的一处表述差异（批339 已消解）**：手册旧版 SQL 台账曾把 #27 写作「关联三视图（`v_relations` 扩 `dimension`/`verdict`/`note_updated_at`）」，与 #27 原始脚本（`v_nodes` / `v_events` / `v_module_stats` 的**读权修复**）不符。批339 手册重排后不再维护 SQL 台账行（补丁对象与版本一律以本文第一节为准），该行随重排删除，差异不再存在。

---

## 数据风险与置信度说明

| 场景/主张 | 事实状态 | 数据风险与限制 | 置信度 | 核验方式 |
|-|-|-|-|-|
| #24 v2 / #25 / #26 v2 / #27 / #28 / #29 的对象清单、版本号、依赖闸 | 已核验事实 | 取自各补丁脚本头部与正文；仅代表脚本声明，不代表线上已执行到位 | 高 | 本次逐份下载原始脚本：`UFcOb7tQIoreF2xjvi3cx13InXe`(#26 v2)、`Dw65b06UCoWFATxQRLZcq3KUnoU`(#27)、`XvETb8Vfxo2ue2xdStrc1Uqjndd`(#28)、`MswHbJmfVowWtKxXPZfcTv5enEe`(#29)、`J4Yzbnc1Nonb6QxtcQJcMoLPnve`(#24 v2)、`LKJZb3lJuo1qgSxybRucAUfWn9d`(#25) |
| 产库当前 `schema_version`（台账最后记账 **#53 = 4.35**） | 待核验事实（执行侧回执已记，本批未连库复核） | 4.35 取自本日执行记账（#50 TR-1016 / #51 TR-1017 / #52 TR-1018 / #53 TR-1026，2026-12-19 总调度直连生产库）；本批未连库复核 `config.schema_version`，也未复核 #51 的桶与 `mount_links` 两列形态 | 中高 | 执行回执 TR-941；`config.sql48_report`（含 `view_detail_strip_fix`）；复核方式：authenticated 会话调 `fn_stats` 读 `schemaVersion`、`select=source_page` 应 200 |
| `fn_node_copy` `p_dry_run=true` 返回计划 JSON `{mode,dryRun,nodeCount,blockCount}`（真实节点 6/7）；`fn_material_delete` v2 两道守卫文案「请先解除全部关联」「确认串与资料名不一致」，二参空探 200 带 `already:true` | 已核验事实（执行回执 + QA 端到端复验） | 计划 JSON 的 6/7 来自一次真实节点实测，不代表所有节点规模；守卫文案取自批291 复验记录，复验为测试账号单账号、单轮端到端，未做并发与跨角色矩阵 | 高 | 批287 交付评论 7719429855086906377；批291 复验 6/6 PASS（TR-917）；探测码 P0001 / PGRST202 |
| `fn_node_copy` 为 5 参、无 `p_expect_rev`；`fn_material_delete` 为二参 `(p_material, p_confirm)` | 已核验事实（产库只读复探） | 来自 BUG-266/267 的线上探测（空参 400 P0001、二参 null 200 `{already:true}`）；写路径未做全量回归 | 高 | 批278 交付评论 · 2026-12-15；探测码 PGRST202 / P0001 |
| 基线 94 个可调函数 / 18 个视图 / 21 张表 | 待核验事实 | 这是 SQL #23 v2 之前的清点口径，本次未做 `pg_proc` / `information_schema` 全量盘点 | 中 | 原字典第二、八章清点；需一次线上目录盘点覆盖 |
| 各表列数（如 nodes 28 列、blocks 22 列） | 假设 | 按「基线列数 + 补丁净增列」算术累加，未用 `information_schema` 复核；若基线清点本身有偏差，累加值同步偏移 | 中 | 本文逐列注明来源补丁，可按 `information_schema.columns` 一次核对 |
| `review_log`、`interview_sessions/questions/answers`、`object_tags` 的字段清单 | 待核验事实 | #14 / #16 的脚本本次未下载，只知道表名与用途 | 低 | 需取 #14 / #16 脚本或线上 `information_schema` |
| 「被调用模块」列的对应关系 | 已核验事实 | 源于 36 份前端源码的括号级扫描；「未见于前端直调点」仅表示本仓库没搜到，不代表无调用方（服务端自检、迁移脚本可能调用） | 中高 | `calls2.json` 扫描结果，可按函数名 grep 复现 |
| #27 实际对象是 `v_nodes` / `v_events` / `v_module_stats` 读权修复 | 已核验事实 | 与开发手册台账表述不一致，已在第五节登记 | 高 | #27 脚本头部第 3～5 行 |
| 21 张表的字段语义、CHECK 取值、权限策略 | 已核验事实 | 沿用原字典已核内容（2026-12-10 实测轮），本次未重新跑线上验证 | 中高 | 原字典第九、十章实测记录 |
| 红线②「7 张表零表级授权」 | 已核验事实 | 表名清单来自基线授权清点，补丁新增的表（`project_fields` / `project_deliverables` / `deliverable_refs` / `project_blind_items` / `version_tombstones` / `type_dict`）不在原清单内；已明示零直授权的有 `project_fields`、`type_dict`、`version_tombstones`，其余三表口径待核 | 高 | 原字典 8.5 / 第九节；`has_table_privilege` 实测 |
| 批次131 标签域 4 条契约：fn_tag_list 签名与返回形状、tags 表零表级授权、fn_interview_tag_add/detach 的 p_object_type、v_interview_questions.tags 元素形状 | 待核验事实（转述批次131 线上实测） | 四条均来自批次131 一个真实账号的单轮实测；未做并发、跨角色权限矩阵与全量字典规模验证，anon 侧只实测 42501 一处 | 中高 | 批次131 端到端自测记录；可复现：anon 调 fn_tag_list 应 42501、浏览器直连 tags 应 403/42501 |

**批次288 补记（2026-12-15，随仓库同步落档）**：① `schema_version` 4.27 取自 #45 执行评论（08:47 执行、4.26→4.27 记账）；② #46 为草稿、未执行，复制预检仍应回 400 21000（关闸态），据此判「SQL 未执行」而不是「函数缺失」；③ BUG-266 实测修正了本台账 2.3 原「copy 带 `p_expect_rev`」的表述——copy 真实 5 参、函数体内无 rev；④ 本次未连库复探，表结构与函数签名以各交付评论与探测码为证。

**批次294 补记（2026-12-15，KM 增量更新）**：① 版本账目由 4.27 补到 **4.29**——#46（`fn_node_copy` 重写）13:09~13:10 执行记 4.27→4.28、#47（`fn_material_delete` v2）15:5x 执行记 4.28→4.29，两条均由总调度直连生产库执行并回读，当前**无待执行项**；② #47 的 v1→v2 差异是「有引用不硬拦」改为「存在 `material_links` 关联即 P0001 拦下」，二参签名不变，前端零改动（`mod-b112.js` 的 `probeMat` 二参空探 200+`already:true` 即按钮激活条件）；③ §3.1 `materials` 由 8 列补为 **9 列**，补录 `user_id uuid`（#39 归属印章列，此前字典漏记，批287 实查指认）；④ 本条目不连库复探，4.28 / 4.29 两个版本值分别取自 SQL #46 执行回执与批287 部署评论的实查回读。

**批次236 补记**：① 4.24 取自 2026-12-14 执行回执，未在本次连库复探；② #30\~#40 的对象清单与返回体键名来自各 SQL 交付评论，未逐份重跑验证；③ `#28a`（`fn_material_update`）执行状态未见于回执，按待核验处理；④ #31 的 status 值域在批次114 待录稿（pending / resolved）与 SQL 交付（pending / assigned / dismissed）之间有出入，字典按 SQL 交付登记。

**批次339 补记（2026-12-16，手册重排同步落档）**：① 新增 **§〇「按业务问题找路径」**——16 条高频问题的「读哪个 v_* / 写哪个 fn_* / 动哪几张表」+ 表-视图-RPC 三角关系四条规矩，与手册「7. 数据字典速查」互为入口；② 版本账目由 4.29 补到 **4.30**（#48，TR-941，2026-12-16 04:45 执行），本节为**唯一记账处**，手册已改为「引用不抄值」；③ 手册章节重排为 1\~10，§五 交叉引用同步改为新章号（架构篇=3、页面×模块=4.1、接口手册=5、字典速查=7、排错手册=8）；④ 本批只改文档，未连库复探：4.30 与 #48 的库侧形态以 TR-941 与 `config.sql48_report` 为证，复核动作已写进风险表。

**批次387 补记（2026-12-19，数据字典 4.31→4.35 同步落档）**：① 版本由 4.31 连跳四级到 **4.35**（`#50` TR-1016 / `#51` TR-1017 / `#52` TR-1018 / `#53` TR-1026，均由总调度直连生产库执行）；② `fn_material_add` 实际已是五参（`p_tags text[] default '{}'`），本节 2.6 原「#50 草稿待执行」口径即日更正为「已执行」；③ `mount_links` 由建表 9 列扩到 11 列（`visibility` / `storage_path`，#51），并新增私有桶 `kb-materials` 与签名 URL 取件口径；④ 本次仅做增量编辑、未新建文件；⑤ 本批未连库复探，版本与对象形态以各批交付评论与执行记录为据，线上读数待下一次只读探测补记。
