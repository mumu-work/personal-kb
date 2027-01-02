# 上线清单（部署与核验）

> **口径基线（2026-12-15 · 批300 全篇对齐；2026-12-28 · 批次 P0 订正）**
> 前端生效目录是 `app/`（`js/` 已零生效；`js/`、`preview/` 均已于 2026-12-28 归档至 `archive/js/`、`archive/preview/`——见 §一 已停用目录行）。
> **产库 `schema_version` 以 `docs/DATA_DICTIONARY.md` §一 版本台账为准**——本文件不再抄版本号（此前抄写的旧值已漂移，批次 P0 起废止抄值、只留链接）；重建依据为全量结构快照 `sql/snapshots/schema_4.35_20261228.sql`（见第二节）。
> 本文件此前多处仍写 `js/` 路径、`schema v3.1` 与「12 条探针」，与现网不符；现按实况改写，**旧写法一律废止**，历史建库记录改在第八节单独标注时点保留。

---

## 一、现状速查（数字均于 2026-12-28 在仓库实测、2027-01-02 复测，来源见表）

| 项 | 实况 | 取数来源（2026-12-28） |
| --- | --- | --- |
| 页面入口 | `index.html` 290,394 B，冻结文件，只引 `app/` 五件（另有 `app/app.js` 由引导器装载） | `wc -c index.html` |
| 全局样式 | `styles.css` 37,458 B | `wc -c styles.css` |
| 前端代码 | `app/` 72 个 `.js` = 6 个基座（`api/app/config/parser/sb/boot-b388`）+ 66 个 `mod-*.js` | `ls app/*.js \| wc -l`、`ls app/mod-*.js \| wc -l` |
| 模块注册表 | `ZF_MOD_FILES` 65 项（在 `app/app.js` 尾部；`mod-project.js` 由 `app.js` 末尾单独 append，不在注册表内） | 解析 `app/app.js` 数组去注释后计数 |
| 运行配置 | `app/config.js` 265 B，键名 `SUPABASE_URL` / `SUPABASE_KEY` | `wc -c app/config.js`、读文件 |
| 已停用目录 | `preview/` 7 个文件、`js/` 5 个文件——2026-12-28 已全量归档至 `archive/preview/`、`archive/js/`。扫描与接线过程：preview/ 全仓 grep 零活引用直接归档；js/ 曾发现 1 处测试活引用（`tests/parser.test.cjs` 引用旧副本，且该旧副本与活版 `app/parser.js` 内容不同、测试长期测死副本），按纪律停止移动并报总调度拍板——拍板接线方案①：单测改指活版 `app/parser.js` + 断言口径改 `x.type==='来源'`（BUG-117 修复后来源区块 type='来源'、title 不再写'来源'），复扫零引用后归档 | 批次 P0 引用扫描与接线记录 |
| 仓库 SQL | `supabase/` 3 件：`schema.sql` 751 行（14 张表含 config / 13 个函数 / 1 视图 `v_module_stats`）、`migration_v3.2.sql` 951 行、`seed.sql` 145 行；另有 `sql/` 目录：#49–#53 补丁脚本 + `snapshots/schema_4.35_20261228.sql` 全量结构快照（725,652 B，含 config 台账种子） | `wc -l`、正则计数、`sha256sum` |
| 产库版本 | **见 `docs/DATA_DICTIONARY.md` §一 版本台账**（单一事实源，本表不抄数值）；全量结构快照 = `sql/snapshots/schema_4.35_20261228.sql` | `docs/DATA_DICTIONARY.md` §一 |
| 冒烟门禁 | `tests/smoke/smoke.cjs` 45 个 `check` 调用点，干净跑 **44 项**（`RUNTIME` 仅异常分支执行） | 源码逐行统计 |
| 专项/探针脚本 | `tools/smoke_*.cjs` 28 个；`tools/live_*.cjs` + `dbg_live_b135.cjs` 11 个；`tools/verify_deploy_b262.sh` 1 个 | `ls tools/` 分类计数 |

---

## 二、新环境从零建库（Supabase，约 8 分钟）

1. https://supabase.com → **New project**：Name 随意、Region 选 **Southeast Asia (Singapore)** 或 **Northeast Asia (Tokyo)**、Plan Free。等状态 `Setting up` → `Active`。
2. **SQL Editor → New query**：粘 `sql/snapshots/schema_4.35_20261228.sql` 全文 → **Run**（4.35 全量结构快照，与产库同构；含 GRANT / RLS / 触发器 / 索引与 config 台账种子）。预期 `Success. No rows returned`；报 `permission denied` 说明登进了别的项目。
3. 早期路径（已废止，仅作历史对照）：`supabase/schema.sql`（基线 v3.1）→ `supabase/migration_v3.2.sql`（增量，幂等）→（可选）`supabase/seed.sql`（4 模块 / 11 节点 / 9 区块示例数据）——只能建到 3.2，**不要**再用这条链重建现行环境。
4. 若快照之后的补丁有新增（快照导出后产库又升版），按 `docs/DATA_DICTIONARY.md` §一 台账逐条补丁、一条一记账，不要跳号或批量跑完再对账（`DEV_HANDBOOK` 三·「SQL 台账」与七·第 6 条）。
5. **Authentication → Users → Add user → Create new user**：填邮箱与密码，**勾 Auto Confirm User**（否则要先去邮箱点确认链接）。
6. **Authentication → Providers → Email**：关掉 **Allow new users to sign up** → Save。（防「别人自己注册个号就能看你的库」。）
7. **Project Settings → API** 复制两值：**Project URL**（`https://xxxx.supabase.co`）与 **publishable / anon key**。

> **重建依据已切换为全量结构快照（批次 P0 · 2026-12-28）。** `sql/snapshots/schema_4.35_20261228.sql` 是从产库直连导出的 4.35 全量 schema 快照（pg_dump `--schema-only --no-owner`，含 GRANT / RLS / 触发器 / 索引 + config 台账种子，`sha256 = ac84be1e…`），新环境重建直接在 SQL Editor 执行该快照即可，无需再逐条补丁。历史基线 `supabase/schema.sql`(3.1) + `migration_v3.2.sql`(3.2) + `sql/`#49–#53 **不再作为重建依据**，仅保留作补丁台账（编号、版本闸、对象、执行状态仍见 `docs/DATA_DICTIONARY.md` §一）。

---

## 三、填运行配置

打开仓库里的 `app/config.js`（**不是 `js/config.js`**——`js/` 是零生效的旧停用结构，线上只加载 `app/`），两行改成实际项目值：

- `SUPABASE_URL: 'https://<你的项目>.supabase.co'`
- `SUPABASE_KEY: '<publishable / anon key>'`

键名必须是 `SUPABASE_KEY`——`app/sb.js` 读的是这个键；写成 `SUPABASE_ANON_KEY` 会读到 `undefined`，页面停在「配置」屏。

> publishable/anon key 放前端是正常的、不是泄密：权限锁在库里（`schema.sql` 已收回 anon 对业务表的权限，只给 `authenticated`）。未登录时拿这个 key 直接打接口只会拿到空/拒绝。

---

## 四、发布到 GitHub Pages（约 2 分钟）

1. 仓库根 push 上去的静态结构：`index.html`、`styles.css`、`app/` 必须在**仓库根**（`app/` 与 `index.html` 同级）；`docs/`、`tests/`、`tools/`、`supabase/`、`sql/` 带不带都无妨，Pages 只服务根下这几项。`js/`、`preview/` 已归档至 `archive/`（2026-12-28），不在仓库根、不再生效，无需部署。
2. 仓库 → **Settings → Pages** → Source 选 **Deploy from a branch** → Branch `main`、目录 `/(root)` → Save。约 1 分钟出现网址 `https://<用户名>.github.io/<仓库名>`。
3. 私有仓库：免费版 Pages 要求公开，先改 Public（公开的只是前端代码和 publishable key，不含任何笔记数据）。
4. 之后每次改动**推送即部署**，没有 npm 构建步骤。

---

## 五、部署后健康核验（每次必跑，4 步）

Pages 显示 build 绿 ≠ 产物完整（历史事故：build 成功但产物截断/线上拿到旧文件）。清单全文在 `DEV_HANDBOOK` 四·「流水扩窗(b205 族)」§5「Pages「built」≠产物完整」，核心四步：

1. **逐文件比长度**：`curl -sI <站点>/app/app.js`、`/index.html` 等，线上 `content-length` 与仓库 `stat -c %s` 相等（本节 2026-12-28 仓库实测、2027-01-02 全量复测：`index.html` 290,394 B、`app/app.js` 672,385 B、`app/api.js` 45,790 B、`app/sb.js` 13,105 B、`app/parser.js` 10,497 B、`app/config.js` 265 B、`styles.css` 37,458 B——`app.js` 在 2026-12-28 记为 671,346 B 后随批417 改码增至 672,385 B，批420 据复测订正）。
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

- `supabase/schema.sql`：基线 v3.1，14 张表 + 1 视图（`v_module_stats`）+ 13 个事务函数，曾在真实 PostgreSQL 16 上完整执行通过（当时记录 738 行 / 80 条语句、连跑 3 轮含半执行状态 0 报错）。**当前仓库文件 751 行**（2026-12-28 `wc -l`），上述轮次结论本批未复跑。
- `supabase/migration_v3.2.sql`：增量迁移，曾在真实 PostgreSQL 16 上按「schema → 迁移 → 迁移（第二遍幂等）→ seed」跑通 0 报错，83 项断言全过（含敏感段落默认无正文、查看后可见、导出排除、批次/版本无泄漏、模块列表可读）。**当前仓库文件 951 行**（2026-12-28 `wc -l`）。
- 迁移第 10b 节补过一条视图授权：基础脚本里 `grant ... on all tables` 执行时 `v_module_stats` 尚未创建（grant 在前、view 在后），登录用户读模块列表会 `permission denied`；迁移补 `grant select on public.v_module_stats to authenticated`，幂等可重复执行。
- 早期「`js/parser.js` v3.1 模板解析 6 个单测全绿」「`js/api.js` / `js/app.js` / `index.html` / `styles.css` 形态」这两条记录对应的文件现已搬到 `app/parser.js`、`app/api.js`、`app/app.js`，`js/` 副本零生效（2026-12-28 批次 P0 起整个 `js/`、`preview/` 目录归档于 `archive/`）；单测入口现为 `tests/parser.test.cjs`（改指活版 `app/parser.js`，断言口径按 BUG-117 后来源区块 `type='来源'` 判定）、`tests/api_versions.test.cjs`。

> 旧文「跑通 12 条探针」「跨表真实读写与 12 条探针」已废止：现门禁是 `tests/smoke/smoke.cjs` 的 44 项检查（第七节），加 28 个专项冒烟与 11 个只读探针。

---

## 九、取数时点与来源（本文件所有数字的出处）

| 数字/结论 | 值 | 取数时点 | 来源 |
| --- | --- | --- | --- |
| 入口/样式字节数 | 290,394 B / 37,458 B | 2026-12-28（2027-01-02 复测同值） | 仓库 `wc -c index.html styles.css` |
| 前端文件数 | 72 个 `.js`（6 基座 + 66 `mod-*`；基座 = api/app/config/parser/sb/boot-b388） | 2026-12-28 | 仓库 `ls app/*.js`、`ls app/mod-*.js` |
| 注册表项数 | 65 项（仓库另有 1 个未注册的 `mod-project.js`） | 2026-12-28 | 解析 `app/app.js` 的 `ZF_MOD_FILES` 数组（去注释后计数） |
| 关键文件字节数 | `app/app.js` 672,385 / `api.js` 45,790 / `sb.js` 13,105 / `parser.js` 10,497 / `config.js` 265 | 2026-12-28（`app.js` 于 2027-01-02 复测订正：批417 改码后为 672,385，旧记 671,346） | 仓库 `wc -c`（与 README §二/§八 同口径；2027-01-02 本地 `stat` + 线上 `content-length` 双测相等） |
| 仓库 SQL 规模 | 751 / 951 / 145 行；14 表 / 13 函数 / 1 视图；另有 `sql/snapshots/schema_4.35_20261228.sql` 725,652 B | 2026-12-28 | 仓库 `wc -l`/`wc -c` + 正则在 `supabase/*.sql` 计数 |
| 产库版本 | **不抄数值**——见 `docs/DATA_DICTIONARY.md` §一 版本台账（单一事实源）；结构快照 = `sql/snapshots/schema_4.35_20261228.sql` | 2026-12-28 · 批次 P0 | `docs/DATA_DICTIONARY.md` §一 |
| 已停用目录 | `preview/`（7 文件）、`js/`（5 文件）零活引用后归档至 `archive/`（`js/` 的测试活引用已按拍板方案①接线：`tests/parser.test.cjs` 改指活版 `app/parser.js`，断言口径改 `x.type==='来源'`） | 2026-12-28 · 批次 P0 | 全仓 grep 引用扫描（index.html / app/*.js / boot-b388 / tools / tests / courseware） |
| 冒烟项数 | 45 个调用点 / 干净跑 44 项 | 2026-12-15 | `tests/smoke/smoke.cjs` 源码统计（`RUNTIME` 在 catch 内） |
| 脚本数量 | 28 专项冒烟 / 11 只读探针 / 1 核验脚本 | 2026-12-15 | `ls tools/` 分类计数 |
| 历史行数与断言 | 738 行 / 80 条语句 / 83 项断言 | 当时批次记录 | 本文件第八节，属历史值，未在 2026-12-15 复跑 |
