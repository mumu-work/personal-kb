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

## 未完成（下一步，按优先级）

1. **在浏览器里真实写一条学习卡片**：登录 → 进「学习笔记」→ 新建卡片 → 保存 → 刷新 → 换浏览器重登仍在。
   这是最后一道人工验收（自动化已证明数据落库，这步确认操作手感与渲染）。
2. 逐屏过一遍 9 个视图，确认交互手感（截图在 `%TEMP%\kb-ui`）。
3. 提交本轮改动到 Git；`git push` 等授权。
4. 可选加固：给 `nodes.updated_at` 加触发器，避免依赖前端传时间。

## 启动 / 测试方法

```bash
cd C:/Users/暮暮/WorkBuddy/2026-12-02-17-15-49

npm test              # 15 条功能探针（零依赖，毫秒级）
npm run test:rules    # 项目红线自检
npm run test:ui       # 9 视图 + 4 交互（需本机 Edge）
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
- **未经确认禁止 `git push`、禁止删分支、禁止覆盖他人修改。**
- 提交身份：`暮暮 <mumu@local>`（仓库级，未改全局）。
