# 开发进度 PROGRESS

> 更新时间：2026-12-03 16:40 ｜ 维护人：开发执行器
> 架构定案：**纯静态前端 + 云数据库 + 免费托管**（D-010）

## 当前状态

- **分支**：`main`
- **线上地址**：https://zhifan-kb-67938.app.workbuddy.host/?sharecode=QO6RGSJCVX
- **数据层**：云数据库 7 张表 + RLS 全覆盖，匿名读写已封死
- **本地测试**：`npm test` 15/15 ｜ `npm run test:rules` 11/12（1 项为"工作区待提交"）｜ `npm run test:ui` 13/13
- **线上验证**：`live-check` 6/6 全绿

## 本轮完成（2026-12-03）：localStorage 演示壳 → 真数据库后端

### 一、架构与数据层

| 项 | 做法 |
| --- | --- |
| 数据层重构 | 业务层 `repo.js` 只依赖 `select/insert/update/del` 四动作；`q-cloud.js`（线上）/`q-mem.js`（测试）双实现，行为对齐 |
| 数据表 | `modules` / `nodes` / `links` / `versions` / `batches` / `bookmarks` / `meta`，统一带 `owner_id DEFAULT auth.uid()` |
| 账号隔离 | RLS 三道具全：收回 anon 权限（GRANT）+ 策略限 `TO authenticated` + 前端零 `owner_id` |
| 云 SDK | 由 CDN 改为仓库内置 `assets/vendor/workbuddy-cloud.global.js`（71891 B），消除运行时外部依赖 |
| 发布 | 复用云服务 `applicationId` 发布静态站，Origin 与数据库一致，OAuth 回调可用 |

### 二、12 条缺陷修复与实测证据

全部用**探针法**验证：写入当次运行独有标记串 → 从数据层按标记串读回。**不以页面文案变化作为修复证据。**

| 缺陷 | 修复内容 | 实测证据（`npm test` 输出） |
| --- | --- | --- |
| BUG-003 | 导入：粘贴模板 → 真实解析 → 预览数字来自真实输入 → 写入真实内容 | `PASS BUG-003 粘贴模板 → 预览数字来自真实输入 → 写入真实内容` |
| BUG-012 | 保存落盘：写后读回校验，零影响抛 `NO_AFFECT`，不再静默吞掉 | `PASS BUG-012 保存后换一个仓库实例重新读，内容仍在` + `PASS 未登录/无权限时保存必须报错` |
| BUG-002 | 敏感内容：正文真实存储，「本次查看」后能拿到原文 | `PASS BUG-002 敏感节点正文真实存在，解锁后拿得到原文` |
| BUG-007 | 批次撤销：按批次精确回退（未改动的删、改动过的留） | `PASS BUG-007 按批次精确撤销：未被改动的删掉，改动过的保留` |
| BUG-008 | 版本：真实存储、体积来自真实内容字节、可回滚 | `PASS BUG-008 版本真实存储、体积来自真实数据、可回滚` |
| BUG-009 | 模块四入口：修改信息 / 调整顺序 / 归档 / 删除 | `PASS BUG-009 修改/排序/归档/删除四个入口都真的改到数据` |
| BUG-010 | 双向关联：只存一份，另一端方向现算，展示与匹配同源 | `PASS BUG-010 关联只存一份，两端读到的方向互逆且同源` |
| BUG-011 | 待确认联动：标记后计数与条目同步变化 | `PASS BUG-011 标记已确认后，待确认计数与条目同步变化` |
| BUG-014 | 入口：`sharecode` 可打开，SDK 正常初始化，OAuth 回调路径留好 | `live-check`: `PASS 入口可打开` + `PASS 云 SDK 初始化成功` |
| BUG-015 | 计数/体积/备份标识全部来自真实数据层 | `PASS BUG-015 计数与体积全部来自真实行；种子不虚报` + `备份时间来自真实记录` |
| BUG-016 | 搜索：摘要先去重再截断，保证含命中词 | `PASS BUG-016 搜索摘要不重复、命中关键词` |
| BUG-002/003 附加 | 空导入给明确警告且不写库；环检测；编号提取 | 3 条附加用例全 PASS |

### 三、本轮抓出并修掉的**真实安全漏洞**（不是测试噪音）

`live-check` 第一次跑出「未登录插入返回 rows=1」，追查到根因：

- 本平台 `auth.uid()` 在未登录会话下返回**字符串 `'anon'`**，不是 `NULL`；
- 原策略只有 `owner_id = auth.uid()`，于是 `'anon' = 'anon'` 成立 → 匿名用户可读写全部数据；
- 库里当时已躺着 2 条 `owner_id='anon'` 的探针脏数据，已清理。

修复：`REVOKE ALL ON ALL TABLES/SEQUENCES IN SCHEMA public FROM anon`，策略限定 `TO authenticated`。
复验：未登录读返回 `DATABASE_42501`，写返回 `DATABASE_42501`，**是真拒绝**。

## 本轮验证输出（原文摘录）

```
# npm test
15 通过，0 失败

# live-check
PASS  入口可打开，标题=知返 · 个人知识与复盘库
PASS  云 SDK 初始化成功 {"t":"object","keys":["config","database","auth","storage","llm"]}
PASS  未登录时停在登录页（没有放行到应用壳）
PASS  未登录时看不到侧栏与任何数据
PASS  未登录直接查库拿不到任何行（rows=0，错误=DATABASE_42501）
PASS  未登录写库被拒绝 {"crashed":false,"error":"DATABASE_42501","rows":0}
线上验证全部通过

# npm run test:ui
PASS  全部模块（287 字）｜模块页目录树（171 字）｜节点页三区（357 字）｜敏感遮罩｜导入｜批次｜搜索｜待确认｜设置
PASS  搜索高亮 3 处 <mark>｜敏感内容本次查看后出现｜导入预览 2=2｜待确认 1→0
UI 冒烟全部通过
```

## 真实账号验证结果（2026-12-03 17:00，账号 2033855837@qq.com）

### 已确证

| 事项 | 证据 |
| --- | --- |
| 真实登录成功 | `auth.users` 有记录：id=`2128411683746480128`，email=`2033855837@qq.com`，`last_login=16:51:04` |
| 登录后能写库 | 探针插入返回 `rows=1, owner_id=2128411683746480128`（服务端填的，前端未传） |
| 数据真在服务端 | 用管理通道直查 `modules` 表，探针行确实存在，`owner_id` 与账号 ID 一致 |
| 未登录被拒 | 读/写均返回 `DATABASE_42501` |
| 7 张表字段契约可用 | 按代码实际发出的字段写入 `nodes / versions / links / batches` 全部成功（中文、数组、枚举、jsonb 均正常），验证后已清理 |

### 首次登录自动初始化（已生效）

`ensureSeed()` 在该账号下建了 4 个模块：工作记录 / 学习笔记 / 面试复盘 / 成长沉淀，
`meta.seeded` 已写入，重复登录不会重复创建。

### 验证脚本自身修过的两个 bug（不是产品问题）

1. 第二步重复发码导致 `verificationId` 失效 → 用户输入的码对不上。
   修：第一步把 `verificationId` 存本地，第二步直接复用。
2. 断言写错：清空 `localStorage` 会连登录令牌一起清掉，回到登录页才是**正确**行为，
   原脚本却断言"会话应恢复"。修：拆成三条独立断言（刷新后数据仍在 / 清空后回登录页 / 探针自动清理）。

### 当前库状态（干净的基线）

`modules` 4 条（全是该账号的种子模块）、`meta` 1 条、其余 5 张表 0 条。

## 交付与推送（2026-12-03 17:45）

### GitHub

`git push origin main` 已完成：`232b8d5..29b1596`，`main` 与 `origin/main` 一致，工作区干净。
推送前跑全量四档测试；线上验证曾出现一次偶发 FAIL（SDK 未就绪就取值），已加固等待逻辑并连跑 3 次全绿才推。

### 项目资产（tdrive，产品确认后新增，未覆盖任何已有文件）

| 目录 | 文件 | file_id |
| --- | --- | --- |
| `01_需求与方案` | ARCHITECTURE_技术架构_v0.3.md | `bzaxTEgLtAuJ` |
| `01_需求与方案` | DECISIONS_技术决策_v0.3.md | `bMbLOiphrCjb` |
| `01_需求与方案` | PROGRESS_开发进度_20261203.md（本文件快照） | `bxnqxPDkCXoX` |
| `02_代码` | kb-v0.3_源码与文档_20261203.zip（27 文件 / 160130 B） | `bKSvgPojgszY` |
| `03_交付与复盘` | **验收交付说明_v0.3_给念安.md** | `bMIzHgYZacrn` |

> 资产里那份 PROGRESS 是 17:42 的定稿快照；**当前进度与下一步仍以本文件为准**（单一真相源）。
> 老版本 v0.1 文档与源码包保留未动，便于对照历史。
> 含短期上传凭证的临时脚本已删除。

### 留给念安

`03_交付与复盘` 原本为空，现放了验收交付说明：含线上地址、12 条缺陷逐条「已修复 + 实测证据」、
安全漏洞复验方法、测试命令、要她重点验的 6 件事、问题闭环口径（回填飞书台账，不往资产重复写）。
按产品决定**未在看板新建任务**，由产品口头通知念安。

## 第二轮功能复验（2026-12-04 12:35）

产品要求对 7 组功能「重新验证」。本轮不再只跑内存实现，改用**双通道**：真实云库（写入独有标记串 → 跨调用读回）+ 浏览器 UI 交互（从数据层读回）。

### 通道 A：真实云库剧本（线上同库，标记串 `VF-20261204-A7Q3`）

一次性 PL/pgSQL 函数顺序执行 7 组场景；不传 `owner_id`，由数据库 `DEFAULT auth.uid()` 自动盖章，实测盖章值 `2128411683746480128`（产品账号）。跑完独立调用重新查一遍（模拟刷新），再整体清理并删除函数。

| 功能 | 数据层实测证据 |
| --- | --- |
| 009 模块四入口 | 改名读回 `…-MOD-A-改名`；排序读回 `800`；归档读回 `true`；删除后剩余行 `0` |
| 012 编辑保存落盘 | 编辑前「理解V1」→ 保存后读回 `VF-…-EDIT-已保存`；最近修改时间 `2026-12-04 12:24:06+08` |
| 008 版本与回滚 | 版本体积 `43 B`（= 真实内容字节数），`0.042 KB`；改坏后回滚读回原值；`016_版本体积等于真实内容=true` |
| 010 双向关联 | 目标节点真实存在；只存 1 行（kind=`上游`），目标端可读且派生「下游」 |
| 011 待确认联动 | 待确认计数 `4 → 3`（标记已确认后立即变化） |
| 导入全流程 | 写入后 3 行 → 整批撤销后剩 1 行（被编辑过的保留），批次 `undone=true`，重复撤销幂等 |
| 015/016 计数同源 | 模块 1 行 / 节点 5 行 / 状态分布 `{待确认:1, 整理中:3, 未整理:1}` / 总体积 58 B / 最近修改来自 `max(updated_at)` |

独立交叉核对（换一次调用重读）：编辑内容、版本 `43 B`、关联方向「上游」、批次已撤销、归属账号全部一致。

### 通道 B：UI 交互断言（`tests/ui-smoke.cjs` 新增 4 组，一律从数据层读回）

- BUG-012：改 `#note-editor` → 点保存 → 数据层读回标记串，版本 `0→1`，界面「已保存 12:32 · 历史版本 1」
- BUG-010：`#link-peer` 是真实节点下拉（4 个选项，首项「1.1 打分表的三个维度」），页面无「目标不存在」；点建立关联后数据层 `1→2`，对端可见
- BUG-008：版本体积 `337 B`，界面显示与 `formatBytes(真实字节)` 完全一致
- 导入全流程：预览 2 条 → 写入 `7→9` → 整批撤销 `9→7`

### 修掉的两个测试脚本问题（非产品缺陷）

1. `ui-smoke` 把成功提示查成 `#save-note`（该元素只在**失败**时用），成功提示实际在 `.save-note.ok`。已改。
2. `live-check` 偶发 5 项假 FAIL：sharecode 入口在首屏渲染后还会重载一次，执行上下文被销毁。
   改为「就绪需连续 4 次稳定 + 断言期间遇重载自动等稳定后重试」，连跑 3 次全绿。

### 本轮结束后的库状态

`modules` 4 条（产品账号种子）、其余 6 张表 0 行；残留探针模块 / 节点 / 函数均为 0。

## 交付同步（2026-12-04 13:55）

### GitHub

`git push origin main`：`d0fb4d8..cf28471`，`main` 与 `origin/main` 一致。

### 项目资产（只新增，未覆盖 v0.3）

| 目录 | 文件 | file_id | 大小 |
| --- | --- | --- | --- |
| `03_交付与复盘` | 验收交付说明_v0.4_给念安.md | `bGhxZqxLnlDO` | 9830 B |
| `01_需求与方案` | PROGRESS_开发进度_20261204.md | `bJznwJjofPfU` | 13063 B |

- **线上地址未变**：https://zhifan-kb-67938.app.workbuddy.host/?sharecode=QO6RGSJCVX
- v0.3 交付说明（`bMIzHgYZacrn`）与 20261203 进度快照（`bxnqxPDkCXoX`）均保留，可对照历史。
- 本轮只改测试与文档，前端代码未变，源码包沿用 v0.3。
- 含短期上传凭证的临时脚本已删除。

## 登录方式改造（2026-12-04 14:30）

### 起因（产品反馈）

「登录进去，一开始初始化的那些文件都没看见」+「每次都要邮箱验证码有点复杂」。

### 根因：同一个人有两个身份

| 账号 | 来源 | 模块数 |
| --- | --- | --- |
| `2128411683746480128`（`2033855837@qq.com`） | 邮箱 OTP | **4（种子模块都在这）** |
| `2128394967582785536`（`administrator`，无邮箱） | WorkBuddy 账号登录 | 0 |

WorkBuddy 账号登录会创建一个**独立空身份**，所以进去看不到原来的数据。**数据没丢。**

### 改动

1. **移除 WorkBuddy 账号登录入口** —— 它是这个问题唯一的产生源。
2. **登录页默认邮箱 + 密码**：`signInWithPassword({ email, password })`。
   SDK 内部按 `username` 匹配，而 `username` 取邮箱原文（`resolveAuthIdentifier` 里 `username: t`）。
3. **新增「设置 / 忘记密码」**：`resetPasswordForEmail(email)` → `updateUser({ nonce, password })`
   → 服务端 `resetPassword` → 自动登录。首次设密码、以后改密码都走这条。
4. **验证码登录保留**为兜底入口。
5. **空账号提示**：当前会话「无邮箱且登录名不像邮箱」时，顶部常驻提示 + 一键退出。
6. **数据库**：把该账号 `username` 从 `NULL` 补为邮箱 —— 密码登录按 `username` 匹配，不补会找不到人。

### 验证状态

- 线上守护：`live-check` 新增断言「登录门为邮箱+密码，且无第三方空账号入口」，连跑 2 次全绿（7/7）。
- 本地：15 探针 / UI 冒烟全绿；登录页三态（密码 / 设置密码 / 验证码）截图人工核对，间距已调。
- **尚未验证：一次真实的密码登录**。该账号当前无密码，需要产品用自己的邮箱收一次码、
  走完「设置密码」流程后才能真跑通。这一步不能由我代持邮箱凭据。

### 已知边界

- 平台不提供「已登录状态下直接设密码」接口，`updateUser` 只存在于重置密码流程里，
  所以设置密码必须收一次验证码（之后就不再需要）。
- `administrator` 空账号仍留在库里：无数据、无入口，不影响使用。

## Supabase 接入（2026-12-04 14:40，核实阶段）

产品提供 Project URL `https://ikpksxfhngikgcnbqger.supabase.co` 与 publishable key，
要求把数据存到 Supabase。

### 实测结果（用 publishable key 直接打 PostgREST）

| 表 | HTTP | 结论 |
| --- | --- | --- |
| `modules` | 401 `42501 permission denied` | **表存在**，但未授权 |
| `nodes` | 401 `42501 permission denied` | **表存在**，未授权 |
| `versions` | 401 `42501` | **表存在**，未授权 |
| `batches` | 401 `42501` | **表存在**，未授权 |
| `links` | 404 | 表不存在 |
| `bookmarks` | 404 | 表不存在 |
| `meta` | 404 | 表不存在 |

- key 有效：若 key 无效会全部 401，而 `links` 返回 404，说明请求已通过鉴权、只是表不存在。
- 报错原文带提示 `GRANT SELECT ON public.modules TO anon` —— 说明**列建好了，但 GRANT 与 RLS 策略都没配**，
  当前任何人（含登录后）都读不到数据。

### 卡点

publishable / anon key **只能读写数据，不能建表、不能改授权**；
`/rest/v1/` 根端点（OpenAPI）明确返回 `Secret API key required`。
DDL 必须走 Supabase Dashboard 的 SQL Editor。

### 下一步（需要产品操作一次）

在 SQL Editor 执行 `docs/supabase-check.sql`（只读，一条 SELECT），把结果贴回来。
拿到真实列名与类型（尤其 `owner_id` 是 `uuid` 还是 `text`）后，才能生成精确的
「建缺失表 + 补列 + GRANT + RLS」脚本，再接前端数据层与认证。

> 认证也要一并从 WorkBuddy 云切到 Supabase Auth（邮箱密码原生支持，正好省掉每次收验证码）。

## Supabase 表结构对齐（2026-12-04 14:50）

产品提供 14 张表的真实结构，与当前前端用的 7 表模型**不是同一套设计**。

### 真实结构（Supabase public schema，全部 `id uuid`，RLS 已开，各 1 条策略，均无 owner_id）

| 表 | 关键列 | 对应功能 |
| --- | --- | --- |
| `modules` | name, intro, note, sort_index, archived_at | 模块（归档用 `archived_at` 非空） |
| `nodes` | module_id, parent_id, number, title, path, status, mastery, bookmark_note, sort_index, deleted_at | 知识卡片 + 目录树；软删 `deleted_at`；收藏用 `bookmark_note` |
| `blocks` | node_id, type, title, content, content_hash, source_batch, sort_index | 卡片区块（原大纲 / 我的理解 / 待确认 / 自定义） |
| `relations` | from_node, to_node, type, note, extra | 双向关联 |
| `pending_items` | source_type, source_id, node_id, text, resolved_at | 待确认（文本类） |
| `pending_links` | from_node, target_text, type, note, activated_relation_id | 待确认（关联类，未激活） |
| `versions` | kind, label, is_milestone, payload jsonb, bytes | 版本（整库/模块级快照，`payload` 存内容） |
| `batches` | source_digest, file_summary, receipt, created_node_ids[], created_module_ids[], created_relation_ids[], updated_blocks, undone_at | 导入批次与精确撤销 |
| `snapshots` | module_id, name, bookmark_node_id, distribution, note | 模块快照 |
| `config` | key, value jsonb | 元信息（替代 meta 表） |
| `events` | object_type, object_id, action, detail | 操作日志 |
| `projects` | name, company, role_scope, landing_scope, start_date, end_date, note | 项目经历 |
| `interviews` | question, answer, note | 面试问答 |
| `materials` | title, body, is_sensitive, status | 素材库（敏感标记在这里） |

### 从原型（`知返-个人知识库功能版 (1).html`）挖到的真实枚举

- `status`：未整理 / 整理中 / 已整理 / 待补充 / 待确认 —— 与现有代码一致
- `mastery`：未学 / 在学 / 能讲清 —— 一致
- `blocks.type`：`outline`（原大纲，只读）/ `understanding`（我的理解）/ `pending`（待确认）/ `custom`（自定义区块）
- `relations.type`：**上游依赖 / 下游延伸 / 对比辨析 / 跨模块协同 / 矛盾待裁决 / 实战案例应用 / 面试考察记录**
  （与现有代码的「上游/下游/相似/对比/案例/引用/疑问」不同，需切换）
- 节点的原型字段还有 `tags`、`aliases`、`source`、`relationDesc`，但**14 表中 nodes 没有对应列**

### 双轨方案（产品定）

| 轨道 | 用途 | 数据 | 发布纪律 |
| --- | --- | --- | --- |
| A：GitHub + Supabase | 长期正式使用 | 产品自己的 Supabase | 提交即 push |
| B：WorkBuddy 网址 | 调试测试 | 同一套 Supabase（待确认） | **只有产品说「全量发布」才发布** |

两套共用同一份代码与同一套 14 表结构，靠 `assets/js/config.js` 切换后端配置。

### 卡点与下一步

1. **权限未通**：`docs/supabase-init.sql` 需产品在 SQL Editor 执行一次（GRANT + RLS）。
2. **映射待确认**：`nodes.path` 语义、标签（tags）落在哪一列、敏感是卡片级还是仅素材级、
   `versions.payload` 粒度。确认后才能重写 `repo.js` 的数据访问层。
3. 认证一并从 WorkBuddy 云切到 Supabase Auth（邮箱密码原生支持）。

## 数据字典带来的三处关键修正（2026-12-04 15:05）

读了产品提供的《个人知识与复盘库 · 数据字典》（飞书），**推翻了本文件上一节的三个判断**：

### 1. RLS 不是"没配"，是"按设计默认拒绝"

数据字典第九节原文：14 张表全部开行级权限且默认拒绝；未登录身份连查询权限都没有被授予；
13 个 `fn_*` 函数只授权给登录用户。

所以 `anon` 返回 42501 是**设计生效**，不是缺陷。**已撤回上一版 `supabase-init.sql` 里的
`revoke / grant / drop policy` 全部内容** —— 那会破坏产品设计好的策略。
现在的 `docs/supabase-init.sql` 只做一件事：给 `nodes` 补 `tags` 与 `is_sensitive` 两列。

### 2. 业务逻辑在数据库里，不在网页里

产品已经把关键动作封成函数（事务性，要么全成要么全不动）：

`fn_stats` / `fn_snapshot_payload` / `fn_create_version` / `fn_version_rollback` /
`fn_apply_import` / `fn_batch_undo` / `fn_module_impact` / `fn_module_delete` /
`fn_module_reorder` / `fn_relations_for` / `fn_pending_list` / `fn_pending_resolve` /
`fn_material_reveal`，另有汇总视图 `v_module_stats`。

**架构随之调整**：前端不再用 `repo.js` 自己拼 SQL，改为读视图 / 表 + 调 `rpc/fn_*`。
这比在前端重写业务逻辑更安全（撤销、回滚、导入都靠数据库事务保证）。

### 3. 枚举与字段的真实定义（与之前从原型猜的不同）

| 项 | 真实值 |
| --- | --- |
| `blocks.type` | 原大纲 / 我的理解 / 易混淆 / 例子与案例 / 回答结论 / 待确认 / 自定义（7 种） |
| `relations.type` | 上游依赖 / 下游延伸 / 对比辨析 / 跨模块协同 / 实战案例应用 / 面试考察记录 / 矛盾待裁决 |
| `nodes.status` | 未整理 / 整理中 / 已整理 / 待补充 / 待确认 |
| `nodes.mastery` | 未学 / 在学 / 能讲清 |
| `nodes.path` | 层级路径展示位，**明确不要拿来存标签**；标签另开 `nodes.tags` |
| `versions.payload` | 整库正文存档（十张内容表），`kind` = auto / manual / pre-rollback / pre-undo / pre-delete |
| `pending_items.source_type` | 区块 / 状态位 / 收件箱 |
| `relations` 唯一约束 | 同一对节点 + 同一类型只能一条 |

### 数据字典里自陈的三个已知缺口（对应产品缺陷清单）

1. 普通保存不写 `events` 流水 → BUG-012
2. 接口层能读出敏感资料正文（界面藏住了）→ BUG-002
3. 状态位改成「待确认」不进 `pending_items` → BUG-011

### 下一步

需要 `docs/supabase-introspect.sql` 的输出（函数签名、authenticated 表权限、策略现状、
`v_module_stats` 列），才能按真实签名接前端。**不再猜。**

## Supabase 链路打通（2026-12-04 16:20）

用真实账号（`2033855837@qq.com`）在本地跑通整条链路，不再是"配置好了但没验证"。

### 实测结果

| 环节 | 结果 |
| --- | --- |
| 密码登录（Supabase Auth） | 通过，session 里 user.id = `05456055-e848-40bc-8e12-d6d31885e9db` |
| 进应用壳 | 通过 |
| 首页渲染 | 4 个模块 / 11 个节点 / 待确认 7；模块卡统计正确（如「数据治理基础 3 个节点 6 B」） |
| `fn_stats` | 通过，返回 nodes 11 / blocks 9 / relations 3 / pendingItems 7 |
| `fn_pending_list` | 通过 |
| 表读取 | 10 张通过；`blocks` / `versions` / `batches` / `materials` 返回 42501 |

### 新增代码

| 文件 | 作用 |
| --- | --- |
| `assets/js/sb-auth.js` | Supabase 认证（密码 / OTP / 会话刷新），接口与旧云一致，app.js 登录门不用重写 |
| `assets/js/q-supabase.js` | PostgREST 适配器（select/insert/update/del + `rpc` 调 `fn_*`） |
| `assets/js/repo-sb.js` | 14 表 → 界面数据形状的映射层；blocks 按节点聚合；缺权限的表降级不崩页 |
| `tests/sb-smoke.cjs` | 链路冒烟（密码从命令行传入，不进仓库） |

`assets/js/config.js` 增加 `backend: 'supabase'` 与 Supabase 配置，旧 WorkBuddy 配置保留便于回切。

### 唯一阻塞

`blocks`（正文）/ `versions` / `batches` / `materials` 四张表没有给 `authenticated` 授权，
需在 Supabase SQL Editor 执行 `docs/supabase-init.sql`（只补 GRANT + 两个字段，不动 RLS 策略）。

### 尚未接通（明确报错，不静默失败）

`fn_apply_import`（导入）/ `fn_batch_undo`（撤销）/ `fn_version_rollback`（回滚）/
`fn_pending_resolve`（处理待确认）—— 等 `docs/supabase-introspect.sql` 拿到函数签名后接。

## 未完成（下一步，按优先级）

1. **设置密码并真实登录一次**：打开线上地址 → 「设置 / 忘记密码」→ 邮箱 `2033855837@qq.com`
   → 收码 → 填码 + 新密码 → 应自动登录并看到 4 个种子模块。之后用邮箱 + 密码登录。
   这是密码登录链路的唯一真实验证，必须产品本人完成。
2. **在浏览器里真实写一条学习卡片**：进「学习笔记」→ 新建卡片 → 保存 → 刷新 → 换浏览器重登仍在。
3. `git push` 等当次授权（本轮提交都在本地 `main`）。
4. 可选加固：给 `nodes.updated_at` 加触发器，避免依赖前端传时间。

## 启动 / 测试方法

```bash
cd C:/Users/暮暮/WorkBuddy/2026-12-02-17-15-49

npm test              # 15 条功能探针（零依赖，毫秒级）
npm run test:rules    # 项目红线自检
npm run test:ui       # 9 视图 + 8 交互断言（需本机 Edge）
node tests/live-check.cjs "https://zhifan-kb-67938.app.workbuddy.host/?sharecode=QO6RGSJCVX"
node tests/live-auth.cjs "<url>" "<email>" [code]

python -m http.server 8080   # 本地预览
```

## 已知边界

- OTP 邮件由平台鉴权服务代发，自动化无法伪造收件箱，真实登录需人工输一次码。
- 单人使用定位：无多租户后台、无角色权限、无团队共享。
- 静态托管裸 `curl` 不带 cookie 会 403，浏览器正常（入口靠 `sharecode`）。
- 正文用 Markdown 源码存储，渲染是轻量级手写（不引第三方库）。

## Git 约定（重要）

- 每完成一件事 → 测试通过 → 立即提交，提交信息写清「做了什么」。
- **每轮提交后直接 `git push origin main`**（2026-12-04 产品授权，长期有效，不再逐次确认）。
  push 失败（网络/代理）必须如实报告并重试，不能假装已同步。
- **禁止删分支、禁止覆盖他人修改。**
- 提交身份：`暮暮 <mumu@local>`（仓库级，未改全局）。
