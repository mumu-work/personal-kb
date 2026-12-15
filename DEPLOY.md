# 上线清单（你侧要做的 3 件事）

这份文件只写**必须由你本人账号完成**的步骤。其余（写代码、写 SQL、改配置、自测）我已经做完或拿到凭据后就能做。

---

## 一、开一个 Supabase 项目（免费，约 8 分钟）

1. 打开 https://supabase.com ，点 **Start your project**，用邮箱或 GitHub 登录（免费档不需要信用卡）。
2. **New project**：
   - Name：随意（如 `kb-notes`）
   - Database Password：设一个并自己保存（本项目用不到，但别丢）
   - Region：**Southeast Asia (Singapore)** 或 **Northeast Asia (Tokyo)**，离国内近
   - Plan：Free
3. 等项目状态从 `Setting up` 变成 `Active`（约 2 分钟）。
4. 左侧 **SQL Editor → New query**，把 `supabase/schema.sql` **全文**粘贴 → **Run**（基础结构 v3.1）。
   再 New query，粘贴 `supabase/migration_v3.2.sql` → **Run**（加节点标签与段落级敏感，幂等，可重复执行）。
   - 预期：`Success. No rows returned`，无红色报错。
   - 如果报 `permission denied`，说明你登进了别的项目，回第 2 步确认项目名。
5. （可选，想要示例数据就先做）再 New query，粘贴 `supabase/seed.sql` → Run。得到 4 模块 / 11 节点 / 9 区块。
6. 左侧 **Authentication → Users → Add user → Create new user**：
   - Email：你的邮箱
   - Password：你的登录密码（这个才是你以后开库用的）
   - 勾上 **Auto Confirm User**（否则要先去邮箱点确认链接）
7. **Authentication → Providers → Email**：把 **Allow new users to sign up** 关掉 → Save。
   （这一步防"别人自己注册个号就能看你的库"。）
8. **Project Settings → API** 复制两个值：
   - **Project URL**，形如 `https://abcd1234.supabase.co`
   - **anon public** key，形如 `eyJhbGciOiJIUzI1NiIsInR5cCI6...`（很长一串）

**回传给我的就这三样：Project URL、anon key、以及"第 4 步执行成功/报了什么错"。**
拿到后我把 `js/config.js` 填好、跑通 12 条探针，再交给你部署。

> 说明：anon key 放前端是正常的、不是泄密；真正的权限锁在库里（`schema.sql` 已把 anon 对全部表的权限收回，只给 `authenticated`）。没登录时拿这个 key 直接请求接口，返回的是空/拒绝，拿不到任何一行数据。你若不信，部署后我给你一条 curl 命令，你能亲眼看到它取不到数据。

---

## 二、把网页发布到 GitHub Pages（约 2 分钟）

> 托管路线已改：用 GitHub Pages，不用 Cloudflare / Vercel。前端是纯静态文件，GitHub 免费托管就够。

1. 把仓库根目录的静态文件推到 GitHub 仓库：`index.html`、`styles.css`、`app/` 必须在仓库根（`app/` 与 `index.html` 同级）；`docs/`、`tests/`、`tools/`、`supabase/` 带不带都无妨，Pages 只服务根下这几项。
2. 填配置：在仓库网页打开 `app/config.js` → 右上角铅笔 Edit → 两行改成
   - `SUPABASE_URL: 'https://ikpksxfhngikgcnbqger.supabase.co'`
   - `SUPABASE_ANON_KEY: 'sb_publishable_kYNu03t2Wl3QfAlh4YBLdA__MzyJ8u3'`
   → 页面底部 **Commit changes**。
3. 开 Pages：仓库 → **Settings** → 左侧 **Pages** → Source 选 **Deploy from a branch** → Branch 选 `main`、目录选 `/(root)` → **Save**。等约 1 分钟，页面顶部出现网址，形如 `https://<用户名>.github.io/<仓库名>`。
4. 仓库若是私有：免费版 Pages 要求公开仓库，先改成 Public（公开的只是前端代码和 anon key，不含你的笔记数据）。
5. 打开网址 → 用邮箱 + 密码登录（第一段第 6 步建的那个账号，需勾 Auto Confirm User）。

**回传给我：Pages 网址（以及登录一次是否正常）。**

## 三、登录验收（1 分钟）

打开部署网址 → 输入第 6 步建的邮箱和密码 → 应看到「总览」，KPI 里的模块数/节点数/区块数与库里一致。

若看到的是「配置」页：说明 `app/config.js` 还是占位值，把第一步的两个值发我或自己填进去。

---

## 我这边等凭据期间已经做完的

- `supabase/schema.sql`：14 张表 + 1 视图 + 13 个事务函数，在真实 PostgreSQL 16 上完整执行通过（738 行 / 80 条语句，连跑 3 轮含半执行状态，0 报错）。
- `supabase/migration_v3.2.sql`：增量迁移 948 行；在真实 PostgreSQL 16 上按「schema → 迁移 → 迁移（第二遍幂等）→ seed」跑通 0 报错，83 项断言全过（含敏感段落默认无正文、查看后可见、导出排除、批次/版本无泄漏、模块列表可读 `v_module_stats`）。
- 迁移第 10b 节补了一条视图授权：基础脚本里 `grant ... on all tables` 执行时 `v_module_stats` 尚未创建（grant 在前、view 在后），导致登录用户读模块列表时报 `permission denied`。迁移现在会补 `grant select on public.v_module_stats to authenticated`，幂等可重复执行。
- `js/parser.js`：v3.1 模板解析（`#` 层级、`[字段]` 白名单、全角 `｜`、控制字段不入正文、对话外壳进收件箱），6 个单测全绿。
- `js/api.js` / `js/app.js` / `index.html` / `styles.css`：笔记列表 + 编辑器形态，所有 KPI 只从 `fn_stats` / `v_module_stats` 取，无一处写死数字。
- `supabase/seed.sql`：编号与标题分离的示例数据。

**尚不能验证的**：跨表真实读写与 12 条探针，必须等你的 Supabase 项目存在后才能跑。所以现在的状态是"代码完成、链路未接通"，不是"已修好"——我不会在没跑通之前说修好了。
