# 个人知识与复盘库 · 静态前端 + Supabase

纯静态前端（HTML + 原生 JS，无构建、无框架、无 CDN），数据全部存在你自己的 Supabase 项目（Postgres）。
一个人用：一个邮箱账号登录，一套表，一份数据，改内容不用改代码。

## 目录

```
index.html            页面入口（含 配置引导 / 登录 / 主界面 三道屏）
styles.css            样式
js/config.js          ← 唯一需要你填的文件（Supabase URL + anon key）
js/parser.js          模板解析（纯函数，可单测）
js/sb.js              Supabase REST / Auth 封装
js/api.js             业务接口层（所有查询与写操作）
js/app.js             界面与路由
supabase/schema.sql          建表 + 视图 + RLS + 13 个 RPC（基础结构 v3.1，在 SQL Editor 整段执行）
supabase/migration_v3.2.sql  增量迁移：节点标签 + 段落级敏感（可重复执行，第二遍不报错）
supabase/seed.sql            可选示例数据
tests/parser.test.cjs        解析器单测（8 条，node --test）
```

## 本地跑起来

```bash
# 1) 任意静态服务器，别用 file:// 双击（CORS 会挡）
python3 -m http.server 8080
# 打开 http://localhost:8080
```

第一次打开会看到「配置」页：填 Supabase URL 与 anon key 后即可登录。

```bash
# 2) 跑解析器单测（不依赖网络）
node --test tests/parser.test.cjs
```

## Supabase 配置（约 10 分钟）

1. 打开 https://supabase.com → Sign in → New project。免费档足够一个人用；区域选离你近的（如 Singapore / Tokyo）。记下数据库密码（自己存好，本项目不用它）。
2. 项目建好后进 **SQL Editor**，把 `supabase/schema.sql` 全文粘贴 → Run。应当无报错（基础结构 v3.1）。
3. 再 New query，粘贴 `supabase/migration_v3.2.sql` → Run。这一步加 `nodes.tags` 与 `blocks.is_sensitive`，
   并把敏感正文的屏蔽放到数据层。**它是幂等的**：再跑一遍只会打印"已存在，跳过"，不会报错、不会重复建东西。
   （顺序不能反：迁移脚本开头会检查 `nodes` 是否存在，没跑 schema 会直接提示你先跑 schema。）
4. （可选）再执行 `supabase/seed.sql`，得到 4 个模块 / 11 个节点 / 9 个区块的示例数据，随时可删。
4. 进 **Authentication → Users → Add user**，用你的邮箱 + 密码建一个用户，勾选 auto confirm（否则要先点邮件里的确认链接）。
5. 进 **Authentication → Providers → Email**，关掉 **Allow new users to sign up**。这一步让"陌生人注册一个账号就能读你的库"不可能发生。
6. 进 **Project Settings → API**，复制 **Project URL** 和 **anon public** key，填进 `js/config.js`：

```js
window.APP_CONFIG = {
  SUPABASE_URL: 'https://xxxxxxxx.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOi...'
};
```

anon key 放在前端是**设计如此**，它不是秘密。真正的门在数据库：`schema.sql` 里

```sql
revoke all on all tables in schema public from anon;
```

所以未登录时拿 anon key 直接打 `GET /rest/v1/nodes` 返回的是空/拒绝，而不是数据；`authenticated` 角色才有策略。13 个写操作函数也逐个 `revoke ... from anon, public` 再 `grant execute ... to authenticated`。
**这就是 BUG-013 的根治**：口令校验不再发生在界面，而在 PostgREST 的每一次请求上。

自检命令（把两个占位符换成你的值，应返回空数组或 401，绝不能返回数据行）：

```bash
curl -s "https://xxxx.supabase.co/rest/v1/nodes?select=id,title" \
  -H "apikey: <ANON_KEY>" -H "Authorization: Bearer <ANON_KEY>"
```

## 部署（二选一，都用免费域名）

### Cloudflare Pages（推荐，拖拽即可）

1. https://dash.cloudflare.com → Workers & Pages → Create → Pages → **Upload assets**。
2. 项目名随意（如 `kb-notes`），把**本目录内所有文件**（不含 `tests/`、`supabase/` 也行，带着也无害）拖进去 → Deploy。
3. 得到 `https://kb-notes.pages.dev`。之后改内容不需要重新部署——内容在 Supabase 里；只有改 `config.js` 或界面代码才需要再传一次。
4. 想用自己的子域：Pages → Custom domains 里加，按提示改 DNS。

命令行同样可以（不用 Git）：

```bash
npm i -g wrangler
wrangler pages deploy . --project-name kb-notes
```

### Vercel

1. https://vercel.com → Add New → Project。若不用 Git，可用 `vercel` CLI：

```bash
npm i -g vercel
vercel login
vercel --prod          # 在本目录执行，Framework 选 Other，Output 选当前目录
```

2. 得到 `https://kb-notes-xxxx.vercel.app`。

> 两个平台都只需要**你的账号**做一次授权/上传；上传这一步必须由你本人登录的账号完成（我无法代替你登录你的账号）。如果你愿意把项目先放到 Git 仓库，也可以在平台里连仓库，之后 push 即自动部署。

## 数据模型（v3.1 实体 → 表）

| 设计实体 | 表 / 视图 | 关键点 |
| --- | --- | --- |
| 模块 | `modules` + 视图 `v_module_stats` | 节点数 / 已整理数 / 最近更新由视图实时算 |
| 节点（树） | `nodes` | `parent_id` 自引用；`deleted_at` 软删除进回收站；**`tags text[]`** 标签（GIN 索引，`= any(tags)` 可筛选） |
| 区块 | `blocks` + 视图 `v_blocks` | `type` = 原大纲/我的理解/易混淆/例子与案例/回答结论/待确认/自定义；**`is_sensitive`** 为 true 时视图只给 `content=null` |
| 关联 | `relations` | 七种类型；反向条目由 `fn_relations_for` 计算 |
| 待连接 | `pending_links` | 目标不存在时暂存，激活后生成 `relations` |
| 待确认 | `pending_items` | `source_type` = block / status / inbox，三处来源同源 |
| 导入批次 | `batches` | 记录本次创建/覆盖明细，撤销按此精确回退 |
| 版本 | `versions` | 全库 JSON 快照，`bytes` = `octet_length(payload::text)` 真实字节；`payload` 列不对前端开放，详情走 `fn_version_view`（返回屏蔽后的 payload） |
| 资料 | `materials` + 视图 `v_materials` | `is_sensitive` 的正文只在 `fn_material_reveal` 调用时返回 |
| 项目 / 面试 / 里程碑 | `projects` / `interviews` / `snapshots` | 备查 |
| 审计 | `events` | 敏感内容查看、待确认处理等留痕 |

所有多表写入都是**单个 Postgres 函数（security definer）**，一次事务：

- `fn_apply_import(plan)` — 导入落库（建模块/建节点/更区块/建关联/未命中转待连接/未识别转收件箱/写批次/自动前后快照）
- `fn_batch_undo(batch)` — 撤销批次（删掉它建的、还原它覆盖的、清理空模块）
- `fn_version_rollback(version)` — 回滚（回滚前先自动存一份"回滚前"快照，可再退回去）
- `fn_module_delete(module)` — 删除模块（先存版本与快照，再软删节点、归档模块）
- `fn_module_impact(module)` / `fn_module_reorder(ids)` / `fn_pending_list()` / `fn_pending_resolve(item)`
- `fn_stats()` — 界面所有 KPI 的唯一来源（含真实备份时间与字节）；「待确认」数量直接取 `fn_pending_list.total`
- `fn_create_version(kind,label,milestone)`（内部快照函数 `fn_snapshot_payload` 已对前端收回执行权）
- `fn_block_reveal(block)` — 敏感段落「本次查看」的唯一通道，每次写一条 `events`；`fn_block_set_sensitive` / `fn_block_save` / `fn_block_create` 是区块的写路径
- `fn_version_list()` / `fn_version_view(id)` / `fn_batch_list()` / `fn_backup()` — 元信息与"已屏蔽正文"的读出口
- `fn_export(opts)` — 服务端生成 Markdown，敏感段落与敏感资料正文强制排除，导出行带 `[标签] a ｜ b`
- `fn_pending_resolve_node(node)` — 处理「小节状态=待确认」这类清单条目（它没有 `pending_items.id`）
- `fn_relations_for(node)` — 六组双向关联（上游/下游/跨模块/对比/项目/被引用）
- `fn_material_reveal(id)` — 敏感正文按需返回并留痕

## 12 条缺陷的修复位置

| 缺陷 | 修复落点 |
| --- | --- |
| BUG-002 敏感内容不显示 | **数据层根治**：`blocks.content` / `materials.body` / `versions.payload` / `batches.updated_blocks` 对 `authenticated` 取消列级 SELECT，只留 `v_blocks` / `v_materials`（敏感行正文为 null）；「本次查看」走 `fn_block_reveal` / `fn_material_reveal` 并留痕；导出与备份由服务端强制排除 |
| BUG-003 导入不解析 | `js/parser.js`（6 个单测覆盖模板全字段）+ `fn_apply_import` |
| BUG-007 批次撤销死按钮 | `batches.updated_blocks/created_*_ids` + `fn_batch_undo` |
| BUG-008 回滚不存在、体积造假 | `versions.payload` 全库快照 + 真实字节 + `fn_version_rollback` |
| BUG-009 模块四入口缺失 | 总览卡片：改信息 / 上移 / 下移 / 归档 / 删除（`fn_module_*`） |
| BUG-010 双向关联未实现、目标误判 | `relations` + `fn_relations_for` 六组；目标选择与预览同源 `allNodes` |
| BUG-011 待确认不联动（固定 7 条） | 清单与计数同源：`fn_pending_list` 返回 `total` 与 `items`（`pending_items` + `nodes.status='待确认'`），`fn_stats.pendingItems` 直接取它的 total |
| BUG-012 保存不落盘 | 所有写入走 REST/RPC，刷新后从库里读；`blocks` / `nodes` 上的触发器把普通编辑保存也记进 `events`（只记字段名，不记正文），批量动作在事务内静默 |
| BUG-013 口令只挡界面 | `revoke all ... from anon` + RPC 只授权 `authenticated` |
| BUG-015 计数写死、自相矛盾 | `fn_stats` / `v_module_stats`，界面无任何常量数字 |
| BUG-016 种子标题畸形、摘要重复 | `seed.sql` 编号与标题分离；`api.js` 的 `dedupeSentences` |
| BUG-014 SSO 白名单 | 换托管后不再适用，未做改动 |

## 已知边界

- 没有多用户/协作/权限分级：单人库，登录者即库主。
- 敏感正文的"临时显示"：正文由服务端的「本次查看」动作返回，前端只保存在内存（`revealedBlocks` / `revealedMaterials`），刷新即回到占位；查看动作本身写 `events`。库里并没有"临时解密"这回事。
- 标签写在节点上（`nodes.tags`），不是区块；导入模板的写法是标题下一行 `[标签] 精益 ｜ 节拍`（也吃逗号/顿号），导出文件会原样带出这一行，可直接再导入。
- 导入解析按模板约定（`#` 层级、`[字段] 内容`、全角 `｜` 分隔）；`[标签]`、`[状态]`、`[编号]`、`[模板版本]`、`[掌握状态]` 是控制字段，不会生成同名区块。不按约定的文本会进收件箱而不是硬塞。
- 浏览器端不做全量数据缓存，每次切页都从库里取；数据量在个人笔记级别，响应足够。

## v3.2 增量（标签 + 段落级敏感）

这一版只加一个**增量迁移脚本**，`schema.sql`（738 行）保持不动：

```bash
# Supabase SQL Editor 里按顺序执行；本地真 Postgres 也是这两条 + seed
psql -f supabase/schema.sql
psql -f supabase/migration_v3.2.sql   # 可再跑一遍，幂等
psql -f supabase/seed.sql
```

- `nodes.tags text[]`（默认 `{}`，GIN 索引）：节点页可编辑标签、模块页可按标签筛（命中小节连同祖先一起保留，树不断链）。
- `blocks.is_sensitive boolean`（默认 false）：区块可「标为敏感 / 取消标敏感」。标了之后：
  - 接口层就取不到正文——`v_blocks` 给 `content=null`、`content_masked=true`，关键词搜索也搜不出来；
  - 点「本次查看」才由 `fn_block_reveal` 返回正文并写一条 `events`，刷新恢复占位；
  - 导出（`fn_export`）、备份（`fn_backup`）、版本详情（`fn_version_view`）、批次旧正文（`batches.updated_blocks`）都在服务端排除敏感正文。
- 写入也同样收在服务端：前端没有 `blocks` 的表级写权限，保存/新建走 `fn_block_save` / `fn_block_create`。
