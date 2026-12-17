# 上线清单（部署与核验）

> **口径基线（2026-12-15 · 批300 全篇对齐）**
> 前端生效目录是 `app/`（`js/` 已零生效）；产库 `schema_version = 4.29`。
> 本文件此前多处仍写 `js/` 路径、`schema v3.1` 与「12 条探针」，与现网不符；现按实况改写，**旧写法一律废止**，历史建库记录改在第八节单独标注时点保留。

---

## 一、现状速查（数字均于 2026-12-15 在仓库实测，来源见表）

| 项 | 实况 | 取数来源（2026-12-15） |
| --- | --- | --- |
| 页面入口 | `index.html` 289,862 B，冻结文件，只引 `app/` 五件 | `wc -c index.html` |
| 全局样式 | `styles.css` 37,458 B | `wc -c styles.css` |
| 前端代码 | `app/` 63 个 `.js` = 5 个基座（`api/app/config/parser/sb`）+ 58 个 `mod-*.js` | `ls app/*.js \| wc -l`、`ls app/mod-*.js \| wc -l` |
| 模块注册表 | `ZF_MOD_FILES` 57 项（在 `app/app.js` 尾部；`mod-project.js` 由 `app.js` 末尾单独 append，不在注册表内） | 解析 `app/app.js` 数组去注释后计数 |
| 运行配置 | `app/config.js` 265 B，键名 `SUPABASE_URL` / `SUPABASE_KEY` | `wc -c app/config.js`、读文件 |
| 已停用目录 | `js/` 5 个文件（config/parser/sb/api/app 的遗留副本），零生效、`index.html` 不引用 | `ls js/`、grep `index.html` |
| 仓库 SQL | `supabase/` 3 件：`schema.sql` 740 行（14 张表含 config / 13 个函数 / 1 视图 `v_module_stats`）、`migration_v3.2.sql` 952 行、`seed.sql` 146 行 | `wc -l`、正则计数 |
| 产库版本 | `schema_version = 4.29`（补丁 `#1`~`#47` 全链已执行） | `docs/DATA_DICTIONARY.md` §一「版本现状」与 `#47` 条目 |
| 冒烟门禁 | `tests/smoke/smoke.cjs` 45 个 `check` 调用点，干净跑 **44 项**（`RUNTIME` 仅异常分支执行） | 源码逐行统计 |
| 专项/探针脚本 | `tools/smoke_*.cjs` 28 个；`tools/live_*.cjs` + `dbg_live_b135.cjs` 11 个；`tools/verify_deploy_b262.sh` 1 个 | `ls tools/` 分类计数 |

---

## 二、新环境从零建库（Supabase，约 8 分钟）

1. https://supabase.com → **New project**：Name 随意、Region 选 **Southeast Asia (Singapore)** 或 **Northeast Asia (Tokyo)**、Plan Free。等状态 `Setting up` → `Active`。
2. **SQL Editor → New query**：粘 `supabase/schema.sql` 全文 → **Run**（这是**基线 v3.1**，14 张表 + 13 个函数 + `v_module_stats`）。预期 `Success. No rows returned`；报 `permission denied` 说明登进了别的项目。
3. 再 New query：粘 `supabase/migration_v3.2.sql` 全文 → **Run**（增量，幂等，可重复执行）。
4. （可选）`supabase/seed.sql` → Run，得到 4 模块 / 11 节点 / 9 区块示例数据。
5. **Authentication → Users → Add user → Create new user**：填邮箱与密码，**勾 Auto Confirm User**（否则要先去邮箱点确认链接）。
6. **Authentication → Providers → Email**：关掉 **Allow new users to sign up** → Save。（防「别人自己注册个号就能看你的库」。）
7. **Project Settings → API** 复制两值：**Project URL**（`https://xxxx.supabase.co`）与 **publishable / anon key**。

> **仓库建库脚本只能到 3.2。** 产库 4.29 是 `#1`~`#47` 逐条补丁链升上来的，**补丁脚本不在仓库**，台账（编号、版本闸、对象、执行状态）在 `docs/DATA_DICTIONARY.md`。新环境要追平 4.29，须按该台账逐条补丁、一条一记账，不要跳号或批量跑完再对账（`DEV_HANDBOOK` 三·「SQL 台账」与七·第 6 条）。

---

## 三、填运行配置

打开仓库里的 `app/config.js`（**不是 `js/config.js`**，那份已零生效），两行改成实际项目值：

- `SUPABASE_URL: 'https://<你的项目>.supabase.co'`
- `SUPABASE_KEY: '<publishable / anon key>'`

键名必须是 `SUPABASE_KEY`——`app/sb.js` 读的是这个键；写成 `SUPABASE_ANON_KEY` 会读到 `undefined`，页面停在「配置」屏。

> publishable/anon key 放前端是正常的、不是泄密：权限锁在库里（`schema.sql` 已收回 anon 对业务表的权限，只给 `authenticated`）。未登录时拿这个 key 直接打接口只会拿到空/拒绝。

---

## 四、发布到 GitHub Pages（约 2 分钟）

1. 仓库根 push 上去的静态结构：`index.html`、`styles.css`、`app/` 必须在**仓库根**（`app/` 与 `index.html` 同级）；`docs/`、`tests/`、`tools/`、`supabase/` 带不带都无妨，Pages 只服务根下这几项。`js/`、`preview/` 不再生效，无需部署。
2. 仓库 → **Settings → Pages** → Source 选 **Deploy from a branch** → Branch `main`、目录 `/(root)` → Save。约 1 分钟出现网址 `https://<用户名>.github.io/<仓库名>`。
3. 私有仓库：免费版 Pages 要求公开，先改 Public（公开的只是前端代码和 publishable key，不含任何笔记数据）。
4. 之后每次改动**推送即部署**，没有 npm 构建步骤。

---

## 五、部署后健康核验（每次必跑，4 步）

Pages 显示 build 绿 ≠ 产物完整（历史事故：build 成功但产物截断/线上拿到旧文件）。清单全文在 `DEV_HANDBOOK` 四·「流水扩窗(b205 族)」§5「Pages「built」≠产物完整」，核心四步：

1. **逐文件比长度**：`curl -sI <站点>/app/app.js`、`/index.html` 等，线上 `content-length` 与仓库 `stat -c %s` 相等（本节 2026-12-15 仓库实测：`index.html` 289,862 B、`app/app.js` 643,959 B、`app/api.js` 41,678 B、`app/sb.js` 12,972 B、`app/parser.js` 10,497 B、`app/config.js` 265 B、`styles.css` 37,458 B）。
2. **比哈希**：`curl` 落盘后 `sha256sum` 与仓库同名文件一致（只比长度只能证明长度一致，证不了内容一致）。
3. **绕 CDN 缓存**：比长度/哈希时加 `?nocache=<纳秒>` 之类的查询串，且**不要用 `--compressed`**——压缩响应的 `size_download` 是传输字节、且偶发解压后仍被截断。
4. **干净重载**：无缓存刷新后 `ZF_MOD.ready` 为真、能解锁、控制台零未捕获异常。

**核验不过怎么办**：先排除缓存/出口代理（换 `?nocache=` 再取一次、确认没用 `--compressed`），仍不一致就做一次空提交重触发构建——`git commit --allow-empty -m 'chore: 触发 Pages 重建'` 后 push，等 1 分钟再跑一遍四步。仓库里 `8c2c9ce`、`6af90ee` 两次提交就是这种用途（提交信息写明「触发 Pages 重建」）。

---

## 六、登录验收（1 分钟）

打开部署网址 → 输入第 5 步建的邮箱密码 → 应进「总览」，KPI 的模块数/节点数/区块数与库里一致。若停在「配置」屏：`app/config.js` 还是占位值（见第三节）。

---

## 七、冒烟与探针

- **门禁冒烟**：`node tests/smoke/smoke.cjs`（需真登录凭据）；`tests/smoke/smoke.cjs` 现为 45 个 `check` 调用点、**干净跑 44 项**（`RUNTIME` 只在异常分支执行），全过时末行输出 `SMOKE ALL PASS (N checks)`。覆盖：登录 4 / 仪表盘 3 / M1M2 目录树 4 / M3 节点 4 / M5 快照 6 / M7 面试 4 / M8 资料收件箱 4 / M9 导入导出 5 / 搜索 5 / 回收站 3 / 全局守卫 2。白名单外的非 2xx 一律当新线索，判码口径见 `docs/QA_HANDBOOK.md` §4。
- **专项冒烟**：`tools/smoke_b*.cjs` 28 个（逐批回归，多数支持 `SMOKE_DIST=<基线目录>` 做红控）。
- **只读探针**：`tools/live_*.cjs` + `tools/dbg_live_b135.cjs` 共 11 个（线上只读，不写库），`tools/verify_deploy_b262.sh` 为部署核验脚本。
- **环境限制**：部分沙箱出口会封锁「携带有效 publishable key 的流量」，症状与本机判别见 `DEV_HANDBOOK` 四·「环境坑」条；跑不动时先读那条，别反复硬试（当前维护沙箱即属此情况，故本批只做文档、未连库复跑冒烟）。

---

## 八、历史建库记录（路径已按现结构改写，数字为当时版本）

以下是早期建库/自测的结论，保留作对照；**其中的行数、断言数为当时版本，不是当前文件值**。

- `supabase/schema.sql`：基线 v3.1，14 张表 + 1 视图（`v_module_stats`）+ 13 个事务函数，曾在真实 PostgreSQL 16 上完整执行通过（当时记录 738 行 / 80 条语句、连跑 3 轮含半执行状态 0 报错）。**当前仓库文件 740 行**（2026-12-15 `wc -l`），上述轮次结论本批未复跑。
- `supabase/migration_v3.2.sql`：增量迁移，曾在真实 PostgreSQL 16 上按「schema → 迁移 → 迁移（第二遍幂等）→ seed」跑通 0 报错，83 项断言全过（含敏感段落默认无正文、查看后可见、导出排除、批次/版本无泄漏、模块列表可读）。**当前仓库文件 952 行**（2026-12-15 `wc -l`）。
- 迁移第 10b 节补过一条视图授权：基础脚本里 `grant ... on all tables` 执行时 `v_module_stats` 尚未创建（grant 在前、view 在后），登录用户读模块列表会 `permission denied`；迁移补 `grant select on public.v_module_stats to authenticated`，幂等可重复执行。
- 早期「`js/parser.js` v3.1 模板解析 6 个单测全绿」「`js/api.js` / `js/app.js` / `index.html` / `styles.css` 形态」这两条记录对应的文件现已搬到 `app/parser.js`、`app/api.js`、`app/app.js`，`js/` 副本零生效；单测入口现为 `tests/parser.test.cjs`、`tests/api_versions.test.cjs`。

> 旧文「跑通 12 条探针」「跨表真实读写与 12 条探针」已废止：现门禁是 `tests/smoke/smoke.cjs` 的 44 项检查（第七节），加 28 个专项冒烟与 11 个只读探针。

---

## 九、取数时点与来源（本文件所有数字的出处）

| 数字/结论 | 值 | 取数时点 | 来源 |
| --- | --- | --- | --- |
| 入口/样式字节数 | 289,862 B / 37,458 B | 2026-12-17 | 仓库 `wc -c index.html styles.css` |
| 前端文件数 | 63 个 `.js`（5 基座 + 58 `mod-*`） | 2026-12-17 | 仓库 `ls app/*.js`、`ls app/mod-*.js` |
| 注册表项数 | 57 项（仓库另有 1 个未注册的 `mod-project.js`） | 2026-12-17 | 解析 `app/app.js` 的 `ZF_MOD_FILES` 数组（去注释后计数） |
| 关键文件字节数 | `app/app.js` 656,254 / `api.js` 43,415 / `sb.js` 12,972 / `parser.js` 10,497 / `config.js` 265 | 2026-12-17 | 仓库 `wc -c`（与 README §二/§八 同口径） |
| 仓库 SQL 规模 | 740 / 951 / 145 行；14 表 / 13 函数 / 1 视图 | 2026-12-17 | 仓库 `wc -l` + 正则在 `supabase/*.sql` 计数 |
| 产库版本 | `schema_version = 4.30` | 2026-12-16 04:45 执行记录（TR-941） | `docs/DATA_DICTIONARY.md` §一 + `#48` 条目（SQL #48：`events.source_page` 列） |
| 冒烟项数 | 45 个调用点 / 干净跑 44 项 | 2026-12-15 | `tests/smoke/smoke.cjs` 源码统计（`RUNTIME` 在 catch 内） |
| 脚本数量 | 28 专项冒烟 / 11 只读探针 / 1 核验脚本 | 2026-12-15 | `ls tools/` 分类计数 |
| 历史行数与断言 | 738 行 / 80 条语句 / 83 项断言 | 当时批次记录 | 本文件第八节，属历史值，未在 2026-12-15 复跑 |
