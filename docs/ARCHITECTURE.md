# 技术架构 ARCHITECTURE

> 版本 v0.3 ｜ 更新 2026-12-03 ｜ 对应决策 D-010

## 1. 一句话

**纯静态前端 + 云数据库 + 免费静态托管。** 没有后端代码、没有构建链、没有第三方 npm 依赖；一个 `index.html` 加几个原生 JS 文件，数据存服务端 PostgreSQL，账号由服务端鉴权强制隔离。

## 2. 技术选型

| 层 | 选择 | 理由 |
| --- | --- | --- |
| 运行时 | 浏览器原生 JS（ES5 语法风格 + async/await） | 零安装、零构建，改完刷新即生效 |
| 构建 | **无**（package.json 无 dependencies） | 没有 Vite/Webpack，"构建"这个词在本项目不存在 |
| 样式 | 手写 CSS + CSS 变量（设计系统） | 暖纸底 `#f6f4ef` + 墨绿 `#1f4b3f`，1px 描边卡片 |
| 存储 | 云数据库 PostgreSQL（托管，PostgREST 风格接口） | 多设备同步，换电脑登录数据仍在 |
| 鉴权 | 云服务 Auth：邮箱 OTP / WorkBuddy 账号 OAuth | 服务端签发会话，token 不落前端可见的密钥 |
| 数据隔离 | PostgreSQL RLS，`owner_id = auth.uid()` | 隔离由数据库强制，前端根本无法绕过 |
| SDK | `workbuddy-cloud.global.js` **本地内置**（71 KB） | 不用 CDN，避免线上取不到资源 |
| 测试 | Node 内置 `assert` + CDP 驱动 Edge 无头 | 零依赖，probe / rules / ui / live 四档 |
| 托管 | 平台静态站发布（`*.app.workbuddy.host`） | 免费、HTTPS、与数据库同源 |

## 3. 目录结构

```
/
├─ index.html                    # 唯一页面；只放容器 + 按序加载脚本
├─ assets/
│  ├─ css/app.css                # 全部样式（设计系统 + 响应式 960/560）
│  ├─ js/
│  │  ├─ config.js               # 云端 endpoint / publishableKey（可公开）
│  │  ├─ sdk.js                  # 只做一次 SDK 初始化 → window.KBCloud
│  │  ├─ logic.js                # 纯函数：模板解析/树/摘要/统计/格式化（无 DOM）
│  │  ├─ q-cloud.js              # 查询适配器（线上）：PostgREST 风格
│  │  ├─ q-mem.js                # 查询适配器（测试）：内存实现，行为对齐
│  │  ├─ repo.js                 # 业务层：模块/节点/关联/版本/批次/搜索（只依赖 q）
│  │  └─ app.js                  # 界面层：登录门 / 路由 / 渲染 / 事件
│  └─ vendor/workbuddy-cloud.global.js   # 云 SDK，本地文件，不走 CDN
├─ tests/
│  ├─ probe.test.cjs             # 15 条探针：写独有标记串再从数据层读回
│  ├─ rules-check.cjs            # 项目红线自检（零依赖/分层/无密钥/工作区）
│  ├─ ui-smoke.cjs               # CDP 无头逐屏截图 + 交互验证
│  ├─ live-check.cjs             # 线上：入口/SDK/未登录读不到写不进
│  ├─ live-auth.cjs              # 线上：真实 OTP 登录 → 写入 → 清存储 → 数据仍在
│  └─ fixtures/                  # UI 冒烟用的内存仓库与种子数据
├─ docs/                         # REQUIREMENTS / ARCHITECTURE / TODO / PROGRESS / DECISIONS / COLLABORATION
└─ package.json                  # 只有 scripts，无任何依赖
```

## 4. 分层：为什么业务代码能同时在内存和云上跑

这是本轮重构的核心。业务层 `repo.js` **不认识 SQL，也不认识 HTTP**，它只依赖一个四动作接口：

```js
// q 接口（唯一契约）
select(table, { eq, in })   → 行数组
insert(table, rows)         → 写入后的行数组（服务端回填 id/created_at）
update(table, patch, where) → 受影响行
del(table, where)           → 受影响行
```

- `q-cloud.js`：把这四个动作翻译成云数据库请求。
- `q-mem.js`：用数组和对象实现同样语义（含 id 自增、`in` 过滤、受影响行数）。

于是同一份 `repo.js`：
- 在**测试**里跑 `q-mem` → 不需要数据库、不需要网络，`node tests/probe.test.cjs` 毫秒级出结果；
- 在**线上**跑 `q-cloud` → 真实落库。

**探针测试法**（本项目验收标准）：每条用例先写入一个当次运行独有的标记串（如 `P-1733...-BUG008`），再从数据层按该串查回来。页面文案变了、按钮变了，都不算修好；只有数据层能按标记串读回来才算。

## 5. 数据模型（7 张表）

| 表 | 作用 | 关键字段 |
| --- | --- | --- |
| `modules` | 知识模块（一级分类） | `name`、`intro`、`sort`、`archived` |
| `nodes` | 知识卡片（模块内可多层） | `module_id`、`parent_id`、`code`、`title`、`outline`、`content`、`tags[]`、`status`、`mastery`、`sensitive`、`archived` |
| `links` | 双向关联（**只存一份**） | `from_id`、`to_id`、`kind` |
| `versions` | 知识卡版本快照 | `node_id`、`content`、`bytes`、`created_at` |
| `batches` | 导入批次（供精确撤销） | `source`、`node_ids[]`、`created_at` |
| `bookmarks` | 收藏 | `node_id` |
| `meta` | 元信息（最近导出时间等） | `key`、`value` |

所有表统一带 `owner_id TEXT DEFAULT auth.uid()`。

### 双向关联为什么只存一份

`A —上游→ B` 只写一条 `from=A, to=B, kind='上游'`。B 这一端要显示的「下游」不落库，读取时由 `invertKind()` 现算（上游↔下游、相似↔相似、对比↔对比、案例↔案例、引用↔引用、疑问↔疑问）。好处：改一处不会两边打架，也不可能出现「A 说是上游、B 说是相似」的脏数据。

### 版本回滚为什么可信

体积不是字段里写死的数字，而是每次保存时对**内容原文**算 UTF-8 字节数存进 `versions.bytes`；列表展示直接读这个真实值。回滚 = 把该版本 content 写回 nodes 并生成一条新版本，因此回滚本身也可回溯。

## 6. 安全模型（重点：踩过一个真坑）

三道独立门，缺一道就等于没锁：

1. **表权限（GRANT）**：只授予 `authenticated`。`anon` 已被 `REVOKE ALL` 收回表和序列权限。
2. **行级安全（RLS）**：7 张表全部 `ENABLE ROW LEVEL SECURITY`，策略限 `TO authenticated`，条件 `owner_id = auth.uid()`，写操作带 `WITH CHECK`。
3. **前端不传 owner_id**：`app.js` 里根本不出现 `owner_id` 字符串（有测试守着），归属由数据库 default 填。

> **踩过的坑（必须记住）**：本平台 `auth.uid()` 在未登录时返回的不是 `NULL`，而是字符串 `'anon'`。
> 如果策略只写 `owner_id = auth.uid()`，那么 `'anon' = 'anon'` 成立 → **匿名用户可以读写任何数据**。
> 这个洞在 `live-check` 里被打出来（未登录插入返回 rows=1），修法是：收回 anon 权限 + 策略限定 `TO authenticated`。
> 验证结果：未登录读/写均返回 `DATABASE_42501`（权限不足），是真拒绝。

## 7. 测试矩阵

| 命令 | 覆盖 | 依赖 |
| --- | --- | --- |
| `npm test` | 15 条功能探针（业务逻辑 + 数据层） | 无（内存实现） |
| `npm run test:rules` | 项目红线自检 | 无 |
| `npm run test:ui` | 9 个视图渲染 + 4 项交互，CDP 截图 | 本机 Edge |
| `node tests/live-check.cjs <url>` | 线上入口、SDK、未登录不可读写 | 已发布地址 |
| `node tests/live-auth.cjs <url> <email> [code]` | 真实 OTP 登录 → 写入 → 清存储 → 数据仍在 | 真实邮箱 |

## 8. 已知边界

- 单人使用定位：没有多租户后台、没有角色权限、没有团队共享。
- OTP 邮件由平台鉴权服务代发，收件箱真实性无法在自动化里伪造——真实登录那一步需要人工输入一次验证码。
- 静态托管域用 `sharecode` 做入口鉴权；裸 `curl` 不带 cookie 会 403，浏览器正常。
