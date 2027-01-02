# 知返 · 开发手册(DEV_HANDBOOK)

读者:开发/QA。目标:不翻 app.js 即定位入口与现成调用;字段台账以云文档数据字典(E1ZgdI3ZmodwWlxMpyUcsS5rnjg)为准。

**一句话读法**：这份手册回答三件事——系统是怎么搭起来的（3 架构篇）、某个功能落在哪个文件（4 模块清单 + 附B）、出了问题先查哪里（8 排错手册）。字段、函数签名、SQL 台账不在本手册重复，一律以数据字典为准。

## 三条阅读路径（按你来干什么选一条）

- **第一次进仓库**：读 2 新人第一天（活从哪来、凭据、本地起服）→ 3 架构篇（10 分钟讲清前端组织与数据流转）→ 4 模块清单（页面×模块对照）。约半天。
- **领到一批活**：4 模块清单按模块名找到落点 → 附B 按症状/业务动作查锚 → 改完按 8 排错手册自查 → 部署按 DEPLOY 核验。
- **要动库或加字段**：附B「新增字段端到端 recipe」→ 字典 §一（SQL 台账与版本闸）→ 字典 §三（表与列的现状）。

## 编号对照（本版按 1~10 顺序重排）

其他手册（README / DEPLOY / QA_HANDBOOK）里仍可能用旧编号，按此表换算。

| 旧编号 | 新编号 | 章节 |
|-|-|-|
| 〇 | 1 | 使用说明 |
| 〇· | 2 | 新人第一天 |
| 五 | 3 | 架构篇（原 7 行扩写为完整一节） |
| 一 | 4 | 模块清单 |
| 二 | 5 | 接口手册 |
| 六 | 6 | 共通函数 |
| 三 | 7 | 数据字典速查 |
| 四 | 8 | 排错手册 |
| 七 | 9 | 工程实践：一次通过率纪律 |
| 八 | 10 | 运维与数据一致性教训 |
| 附A / 附B | 附A / 附B | 函数定位索引 / 我要改 X 看哪里（位置不变） |
| （原散落在附A 与第十章） | 附C | 批次锚索引（新增，批次号倒序） |

## 目录

- [1 使用说明](#1-使用说明)
- [2 新人第一天](#2-新人第一天)
- [3 架构篇](#3-架构篇)
- [4 模块清单](#4-模块清单)
- [5 接口手册](#5-接口手册)
- [6 共通函数](#6-共通函数)
- [7 数据字典速查](#7-数据字典速查)
- [8 排错手册](#8-排错手册)
- [9 工程实践：一次通过率纪律](#9-工程实践一次通过率纪律)
- [10 运维与数据一致性教训](#10-运维与数据一致性教训)
- [附A 函数定位索引](#附a函数定位索引)
- [附B 我要改 X 看哪里](#附b我要改-x-看哪里)
- [附C 批次锚索引](#附c批次锚索引)

## 1. 使用说明

- 开工三步:① 读第 1~4 章定位;② 查第 5~6 章拿现成调用;③ 改完按第 8 章排错手册自查
- QA 定位:附A「入口」列=页面+控件;附B「我要改 X 看哪里」按症状查锚
- 手册没覆盖才可直读源码;新发现按一行格式补回对应章节,不新建文件/云文档
- 「旧行废止」写法（批299 定）:某行结论被更晚批次推翻时,**行内就地改写为新结论**,行尾追加「【原「…」已被批次 NNN 依 #xx / TR-nnn 废止】」;确实无法就地改写的,才保留旧行并在行首加「【已被批次 NNN 废止】→ 见 …」。阅读一律以更晚批次锚与线上探测为准,任何「线上无 xx」的旧行都不得单独当作能力判断依据
- 开工自查:① 读过对应章节;② 模块落点(新代码进 app/mod-*.js,app.js 只加注册行,index.html 冻结);③ RPC 按签名探(见第 8 章排错手册);④ SQL 状态(config.schema_version);⑤ 改前 grep 附A 锚

## 2. 新人第一天

（本章批次300 补写 · 2026-12-15；批339 只改章号。）

> 本节只回答四件事:活从哪来、凭据怎么拿、本地怎么跑、资产在哪。每条只给结论与入口,细节按下文对应章节。

### 2.1 工作流入口:批次、缺陷与 diff

- 唯一台账 Base:`JrZVbY6Gla20RssocB3cNVsenSg`,四张表(行数随时间增长,**不逐表抄值**:现值一律打开 Base 实查;2026-12-17 快照 需求 167 / 用例 152 / 执行 1034 / 缺陷 295 只作当次留痕):
  - 需求追踪表 `tblnTU7B3NdBrM9W`:功能点编号(M1-F01…/A-01…/IT-xx)、范围(MVP/P1/P2/待确认)、实现状态、测试状态、验收状态
  - 测试用例表 `tblML1s1F4WlgQuR`:TC-* 用例,与需求行对应
  - 测试执行记录表 `tblTELLzfudliWi0`:TR-* 每条执行留痕(构建、结果、关联用例)
  - 缺陷表 `tbl7uC5wEl06yAa1`:BUG-* 行内写现象、复现、根因、修法与验证
- 批次怎么领:由派单方以任务形式下发,任务描述给「改什么 + 怎样算改好」,凭据与基线随批次给;批次指令不进仓库。领到先做两件事:① 去缺陷表/需求表找到对应行,编号抄进提交信息;② `git log` 看上一批动了什么,别重做。
- diff 在哪看:提交历史既是 diff 也是交付记录。`git log --oneline -20` 看批次序列,前缀统一为 `fix(bugNNN,批NNN)` / `feat(bNNN)` / `test(bNNN)` / `docs(批NNN)` / `chore(bNNN)`;单文件看 `git log -p -- app/mod-xxx.js`;跨批看 `git diff <上一批提交>..HEAD -- app/`。线上与仓库不一致只有一种解释——部署没生效,按 DEPLOY「五、部署后健康核验」四步走。
- 口径:文档与表冲突以表为准,回写文档并在改动处标日期(例:「12-15 按需求表实数订正」)。

### 2.1.1 外部协作取数指引（需求点 → 用例 → 执行结果）

外部测试 / 验收方要「需求点→用例→执行结果」三列对齐表时不必另建表——Base 里已有现成链路，按下面的关联字段拼即可（字段名 2026-12-17 实查四表，取数时别凭旧名硬拼）：

| 你要的列 | 从哪张表取 | 取哪些字段 | 怎么到下一环 |
|-|-|-|-|
| 需求点 | 需求追踪表 `tblnTU7B3NdBrM9W` | `编号`、`模块`、`功能点`、`验收标准`、`范围`、`实现状态`、`测试状态`、`验收状态` | `关联用例`（双向链接）→ 测试用例表；`关联缺陷` → 缺陷表 |
| 用例 | 测试用例表 `tblML1s1F4WlgQuR` | `用例编号`、`测试步骤`、`预期结果`、`优先级`、`用例状态` | `关联功能点` → 需求表；`执行记录` → 测试执行记录表；`关联缺陷` → 缺陷表 |
| 执行结果 | 测试执行记录表 `tblTELLzfudliWi0` | `记录编号`、`测试轮次`、`测试结果`、`测试时间`、`测试人`、`实际结果与备注`、`证据截图` | `关联用例` → 用例表 |
| 缺陷（可选第四列） | 缺陷表 `tbl7uC5wEl06yAa1` | `缺陷编号`、`描述`、`严重程度`、`缺陷状态`、`发现轮次`、`处理人` | `关联功能点` → 需求表；`关联用例` → 用例表 |

- 一对一：需求行 `关联用例` 直接给用例，用例的 `执行记录` 取最新一轮 `测试结果`，就是「需求点→用例→执行结果」三列。
- 一对多：一条需求挂多个用例 / 多轮执行时按 `关联用例` 展开，执行记录取 `测试时间` 最近的一条为「当前结果」，历史轮次留作回归对照。
- 统计口径：需求条数以需求表行数为准（2026-12-17 为 167）；「通过 / 不通过」取自需求表 `测试状态`，与执行记录 `测试结果` 对不上时以需求表为准并回写，不要两处各报一套。
- 不动 Base 结构：缺列先在需求侧提，不在取数时临时加字段、也不另建副本。

### 2.2 凭据与访问

- 测试账号/口令:由派单方随批次下发,不写进仓库任何文件,也不进提交信息。
- Supabase:`ikpksxfhngikgcnbqger`,当前 `schema_version` 见数据字典 §一（本手册不抄值；本批只读探测被 42501 拒，未取线上读数）。只读访问向派单方申请(只读连接串或临时只读角色),同样不落仓库;本地不存库密码。
- SQL:执行者不本地直连库。脚本交派单方在库上执行,是否落地只看 `config.schema_version` 与函数/视图探测(见第 7 章数据字典速查),不看回执措辞。
- 读写口径:读走 `v_*` 视图、写走 `fn_*` RPC;测试夹具带自声明前缀并即造即清(QA_HANDBOOK 一·3)。

### 2.3 本地环境怎么起

```bash
git clone <仓库地址> && cd personal-kb
git ls-remote origin HEAD      # 先确认远端 HEAD,再决定是否 fetch/rebase
python3 -m http.server 8080    # 必须用 http 起服;file:// 双击会被 CORS 挡死
```

- 免网单测:`node --test tests/parser.test.cjs`、`node tests/api_versions.test.cjs`
- 冒烟:`node tests/smoke/smoke.cjs`(需真登录凭据;45 个 check 调用点,干净跑 44 项,全过末行 `SMOKE ALL PASS (N checks)`;读法见 QA_HANDBOOK 十二;目录索引与各脚本「测什么/只读还是写入/何时跑/失败看哪里」见 `tests/smoke/README.md`)
- 连真库口径:前端只有一条数据口 `app/api.js`(读 `v_*`、写 `fn_*`)。不要改 `app/config.js` 指到自建库来「先跑起来」——所有写操作落在唯一真库,故任何写测试都必须即造即清。
- 跑不动的常见原因:沙箱出口封锁「携带有效 publishable key 的流量」,症状与绕行见第 8 章排错手册的环境坑条;先读那条,别反复硬试。

### 2.4 跨系统资产入口清单

| 资产 | 位置 | 用途 |
| --- | --- | --- |
| 线上站点 | https://mumu-work.github.io/personal-kb/ | 唯一生效的前端,核验以它为准 |
| 代码仓库 | github.com/mumu-work/personal-kb | 源码 + 提交历史(diff) |
| 工作流 Base | `JrZVbY6Gla20RssocB3cNVsenSg`(四表) | 需求 / 用例 / 执行记录 / 缺陷台账 |
| 功能设计文档 | 云文档 `EWModEux8oGkmkx3Y3qclm5VnN9` | 功能口径、验收标准、变更摘要 |
| 数据字典 | 云文档 `E1ZgdI3ZmodwWlxMpyUcsS5rnjg` ↔ `docs/DATA_DICTIONARY.md` | 表/字段/函数签名与 SQL 台账 |
| 三份手册 | `docs/DEV_HANDBOOK.md`、`docs/QA_HANDBOOK.md`、`docs/USER_GUIDE.md` | 定位与排错 / 测试口径 / 给用户讲效果 |
| 冒烟与探针 | `tests/smoke/`（索引见其 README）、`tests/interactive/`、`tools/` | 门禁冒烟、写入型专项、专项回归、线上只读探针 |
| 课件静态托管 | `courseware/` | 课件等静态 HTML 托管目录（2026-12-16 起，经「挂载 HTML 页面」流程产物），GitHub Pages 公开可访问（2026-12-16 实测两份课件 HTTP 200、content-length 与仓库字节数一致），不进前端加载链 |
| Supabase 项目 | `ikpksxfhngikgcnbqger`(只读申请) | 数据与 RLS/RPC |

- 一天怎么排(建议):README 一~五 → 定位你负责的批次行 → 按「附A 锚」读代码 → 改完按第 8 章排错手册自查、按 DEPLOY「五」核验 → 结果写进任务评论(diff 摘要 + 线上核验数字)。

## 3. 架构篇

> 本节原为「五、架构总览」的 7 行电报体，批次339 重写为完整一节。目标：读完能讲清三件事——**前端怎么组织、数据怎么流转、改东西落在哪**。函数级位置去附A，字段与 SQL 契约去数据字典。

### 3.1 一张图：系统由什么拼起来

```
浏览器
├─ index.html（「冻结页」：外壳 + 页面容器 + 内联 script 段）
│    · 18 个 #page-* 容器（dashboard / module / knowledge / … / lock）
│    · window.ZF_UI：19 条 routeTitles、navigate（切 .page active + 写 hash）、openModal / toast、popstate 回放
│    · 页面模板与一部分老逻辑写死在这里，改它风险最高
│
├─ 五个基座脚本（index.html 按固定顺序加载，无构建、无打包）
│    config.js → sb.js → parser.js → api.js → app.js
│    · config.js  ZF_CONFIG：Supabase 地址 + publishable key
│    · sb.js      会话与 rest/auth 裸调，暴露 window.SB（18s 超时兜底）
│    · parser.js  模板解析纯函数（有单测）
│    · api.js     window.ZF_API：全部 RPC / 视图包装 —— **唯一数据口**
│    · app.js     D 缓存、loadAll、renderAll、boot、登录门禁、模块加载器
│
├─ 模块群（由 app.js 运行时 append，不进 index.html）
│    注册表 ZF_MOD_FILES 共 65 条 → 对应 65 个已注册的 app/mod-*.js（仓库实有 66 个，多出的是未注册的 mod-project.js；2026-12-28 实查，模块数不在本手册抄死值，维护点见 DEPLOY.md 一「现状速查」）
│    · mod-core 最先加载，提供公共能力 ZM.u（样式注入、弹层、picker 守卫等）
│    · 其余 mod-itNN（IT 功能点）、mod-bNNN（修缺陷带号）、mod-m6x / mod-tag …
│    · 例外：mod-project.js 不在注册表里，由 app.js 末尾单独 append
│
└─ 数据口 app/api.js ──( SB.rpc / REST )──▶ Supabase 项目 ikpksxfhngikgcnbqger
      ├─ PostgREST：v_* 视图（只读出口；anon 全拒）
      ├─ RPC：fn_* 函数（security definer，写入口）
      └─ Storage：桶 node-attachments（附件）
            ↓
      Postgres：业务表（表数、列数一律以字典 §三 为准）+ config 键值表
```

一句总结：**冻结页管壳与路由，app.js 管数据与整轮渲染，模块管补丁，api.js 是唯一数据口，库里读走视图、写走函数。**

- 仓库侧静态托管目录 `courseware/`：课件等静态 HTML 托管目录（2026-12-16 起，经「挂载 HTML 页面」流程产物），由 GitHub Pages 直连公开可访问；它不进上图的加载链、不注册 `ZF_MOD_FILES`，只作为课件落点（入口见 2.4）。

### 3.2 数据怎么流：两条固定路线

- **读**：页面要数据 → `api.js` 调 `v_*` 视图 / `fn_*` 读函数 → 结果写进 `D` 缓存 → `renderAll()` 整轮重画 → 尾部广播 `render`，模块补装饰。
- **写**：用户点击 → 模块处理器（或 app.js 的 DELEGATED 委派表）→ `api.js` 调 `fn_*` → 库端函数改表 → 前端 `loadAll()` 重载 → `renderAll()`。
- **不变式**：前端不直连业务表，也不手改 DOM 当数据源。任何「页面看起来改了但库没变」都是渲染层与 `D` 脱节，按 8 排错手册查。

`loadAll()` 一次并行拉 11 份数据（modules / nodes / allBlocks / relations / pending / materials / events(40) / stats / versions / batches / links），另外两份（资料计数、待修复清单）失败只记错不拖垮主装载；`renderAll()` 依次跑 14 个 renderX 与若干 zo* 收尾函数。

### 3.3 一次操作的端到端：点「存进度快照」

一行一步，全部可在源码里逐行对上：

1. 用户点按钮 `[data-save-snapshot]`（app.js 的 DELEGATED 委派表接管，先于冻结页的 `data-toast` 假提示）。
2. `zoSaveSnapshot(el)`：先看 `zoBusy.snap` 互斥，再 `snapBusySet(el, true)` 把按钮置忙（按本次点击元素批量置/复位，外加 30s 写超时兜底）。
3. `API.createVersion('进度快照', false)`（app/api.js）。
4. api.js 内 `call('fn_create_version', {p_kind:'manual', p_label:'进度快照', p_milestone:false})`。
5. sb.js 发 `POST /rest/v1/rpc/fn_create_version`（带会话 token）。
6. 库端 `fn_create_version`（security definer）：`fn_snapshot_payload()` 组装全库快照 → `insert into versions(kind,label,is_milestone,payload,bytes)` → 顺手更新 `config.last_version_at` → 返回 `jsonb {id, bytes, createdAt}`。
7. 回到前端：若当前在模块页，再调 `fn_version_scope` 给这份快照打模块归属（`scopeCtxId` 双闸，打标失败不阻断创建）。
8. `loadAll()` 重载 → `renderAll()` 重画（快照页由 `renderSnapshots` 重铺，尾部 `emit('render')` 让 mod-b103 补装饰与窗口口径提示）→ busy 复位，toast 报版本 id。

看懂这一条，其它写操作都是同一个骨架：**点击 → 处理器 → api.js → fn_* → loadAll → renderAll**。

### 3.4 模块生命周期：一个 mod 从注册到上屏

理解模块代码的钥匙，就这七步：

1. 在 `app/app.js` 的 `ZF_MOD_FILES` 里加一行（只有名字、注释、末尾逗号）。
2. `loadMods()` 一次性 append 全部脚本，`s.async=false` 让「下载并行、执行按注册顺序」——顺序即执行顺序。
3. 每个 `mod-*.js` 是独立 IIFE，先取 `window.ZF_MOD`（模块内通常写作 `ZM`），再调 `ZM.define('名字', {init: function(){…}})`。
4. `define` 当场执行 `init(ZF.api)`（**第二参必须是带 init 的对象；写成工厂函数会静默不执行**）。
5. `init` 里做的三件事：取公共能力 `ZM.u` / 用 `ZM.api` 读 `D` 与调 `openNode` / 用 `ZM.on('render', paint)` 或 `document.addEventListener('zf:node-open', …)` 或 MutationObserver 挂重绘（共 33 个模块用 Observer）。
6. 全部脚本到齐后 `MF.ready = true` 并 `emit('ready')`、`emit('render')`；超 30s 未到齐给页顶「模块加载缓慢」横幅（不自动重载）。
7. 此后每次整轮渲染，`renderAll()` 末尾都 `emit('render')`，所有钩子按注册顺序跑一遍 —— 模块只挂钩子，不改宿主渲染函数。

> 注册红线与落点判定：见附B「新增模块 / 新功能 recipe」。`ZF_MOD_FILES` 只许「名字 + 注释 + 末尾一个逗号」，不许写函数、不许条件插入；包装类模块要排在前面（如 b271 守卫必须首位），否则时序全乱。

### 3.5 术语表（10 词，每个一句大白话）

| 术语 | 一句大白话 |
|-|-|
| `v_*` | 视图：库里的「只读整理版表」。前端能读的几乎都是它，原始表不直接暴露。 |
| `fn_*` | 库端函数（RPC）：所有写操作的正门，参数名以 api.js 源码为准。 |
| security definer | 函数用创建者权限跑，不走调用者权限——所以登录用户能借函数改零授权表，但改不了别的。 |
| RLS | 行级权限：表上「谁能看哪些行」的开关。本项目业务表 RLS 全开、anon 零权限。 |
| 冻结页 | `index.html`：外壳、页面模板、路由与登录门禁的内联段都在里面，原则上不再改。 |
| `ZM.define` | 模块注册入口：`ZM.define(name, {init: fn})`，注册即执行 init。 |
| `D` 缓存 | app.js 里的全局数据对象（D.nodes / D.blocks / D.events…），页面所有显示都从它出。 |
| `loadAll` → `renderAll` | 一对孪生动词：前者把库数据灌进 `D`，后者按 `D` 重画每一页并广播 `render`。 |
| `p_expect_rev` | 乐观锁参数：写区块/节点时带上「我看到的版本号」，不一致就报冲突而不是静默覆盖（由 mod-b94 统一注入）。 |
| 探针（probe） | 只读自检：`window.ZF_Bxxx.probe()` 之类，用来判断「库里到底有没有这个函数/列」，缺 SQL 时前端据此降级而不是假装成功。 |

### 3.6 改东西落在哪（一级判断）

| 你要改的 | 落在哪 | 顺手要做 |
|-|-|-|
| 文案、颜色、页面结构 | 冻结页 `index.html`（慎改）或对应 `mod-*.js` 的样式注入 | 先 grep 是否已有模块接管该控件 |
| 某个页面的功能细节 | 建/改 `app/mod-*.js`，在 `ZF_MOD_FILES` 加一行 | 附B 新模块 recipe + 附A 加锚 |
| 数据结构（加字段/加表） | SQL 补丁 + 字典登记 + api.js 包装 | 附B「新增字段 recipe」，版本闸只看 `config.schema_version` |
| 公共能力（弹层、picker、样式工具） | `app/mod-core.js`（`ZM.u`） | 别在业务模块里复制一份 |
| 库端逻辑（函数、视图、授权） | Supabase SQL 补丁，交派单方执行 | 字典 §一 记账，执行后看 `config.schema_version` |

## 4. 模块清单

### 4.1 页面 × 模块对照（先看这张，再看逐模块清单）

**口径**：页面清单来自 `index.html` 实测的 18 个 `#page-*` 容器（旧说法「16 页面」已过时；路由表 `routeTitles` 另有 19 条，其中 `app` 没有对应容器，属遗留项）。「谁渲染」列是 app.js `renderAll()` 里实际调到的基座渲染函数；「主要补丁模块」列按各模块的入口描述归纳（多数模块以控件选择器而非 `#page-*` 接管页面，本列**不保证穷尽**，也未逐模块跑线上验证）——跨页模块（`core` / `b94` / `b271`）与只挂 hook 的模块不一定出现在某一行；动手前先 `grep` 该页控件的选择器，确认实际接管者。

| 页面（`#page-*`） | 谁渲染 | 主要补丁模块 | 你在这里常做的事 |
|-|-|-|-|
| `dashboard` 知识总览 | `renderDashboard` | b302 最近足迹 / b86 备份提醒 / b252 待确认 / it05 ±1 图谱窄条 / it22 区块痕迹 / it18 事件流 | 看全局、点最近打开、存快照入口 |
| `module` 模块首页 | `renderModule` | b95 工具栏上下文 / b75 结构变动预演 / b273 查看原资料 / b103 快照打标 / it18 | 模块总大纲、改名/归档预演 |
| `knowledge` 节点详情 | `renderKnowledge` | b91 子树与合并 / b274 编辑入口 / b127 对比 / b77 高亮 / it02 问答对 / it03 引用三态 / it10 节点角色 / it11 出处段锚 / it12 自测 / it15 信息组 / it16 信息栏 / it20 来源 / it21 属性 / it22 表格 / it23 关联 | 读节点、改区块、挂资料 |
| `relations` 双向关联枢纽 | `renderRelations` | b236 取数节点指示条 / b84 镜像 / it04 建链 / it13 热度榜 / it19 待连接删除 / it23 失效与可信度 / it16 | 修失效关联、建链 |
| `pending` 待确认清单 | `renderPending` | b75 事件流水 / b76 撤回 / b252 乐观确认 / m6x 盲区 / it20 | 处理待确认、标记来处 |
| `snapshots` 状态与快照 | `renderSnapshots` | b103 快照治理 / b256 加载占位 / b205 流水扩窗 / b75 页签 / it18 | 存/删快照、看流水 |
| `inbox` 收件箱与资料 | `renderInbox` | b76 收件箱三出口 / b86 老化分流 / b113 逐段处置 / b252 / b273 | 资料入库、拆目录 |
| `import` 导入中心 | `renderBatches` | b84 导入确认与镜像 / b86 逐节点策略 / b75 / b76 / b74 空态模板 / b113 | 导入模板、撤销批次 |
| `interviews` 面试复盘 | M7 段（app.js）+ 模块 | b231 settle 占位 / b133 首刷假空态 / b121 搜索计数 / b139 深链 / b302 足迹 / b112 | 场次、题目、复盘总结 |
| `question-detail` 面试问题详情 | M7 段 | b127 对比 / b131 题目标签 / b134 场次总结 | 单题查看与标签 |
| `projects` 项目案例 | mod-project.js（独立加载） | mod-project / m6x 盲区卡片 / b302 / it18 | 项目列表、筛选 |
| `project-detail` 项目完整档案 | mod-project.js | mod-project / m6 自定义字段与日期闸 / m6x 产出物 / b224 盲区转新节点 / b139 深链 / b134x picker 守卫 | 项目档案、关联、产出物 |
| `search` 全库搜索 | app.js 搜索段（命令面板同源） | b77 高亮定位 / b260 竞态守卫 / b121 面试链 / tag 标签库 | 全局找东西 |
| `data` 导出与数据安全 | `renderData` | b84 完整备份 / b77 模板版本 / b86 备份提醒 | 导出、备份、脱敏 |
| `recycle` 回收站 | `renderRecycle` | 无专属模块（删除入口在 it22 / b91，恢复走 api.js） | 还原节点、清空 |
| `version` 版本只读回看 | 冻结页静态 + 模块注入 | 无专属模块（读 `fn_version_view`，回滚 `fn_version_rollback`） | 看某版快照内容 |
| `resource-detail` 原始资料详情 | 模块注入 | b76 / b86 / b272 挂载详情 / b113 | 资料原文、挂载 |
| `lock` 访问口令校验 | 冻结页登录段 + `showLock` | b112 锁屏卡残留 | 登录、忘记密码 |

> 这张表的用法：**要改某个页面上的东西，先在这一行找到「主要补丁模块」，再回 4.2 看该模块的「管什么｜入口｜读写」。** 同一控件被多个模块接管时，以更晚批次的那个为准（批次号越大越晚）。

### 4.2 逐模块清单

格式:文件｜管什么｜入口｜读写。★=带 p_expect_rev;函数级位置见附A

基座:

- config.js｜ZF_CONFIG(Supabase URL+publishable key)
- sb.js｜会话与 rest/auth 裸调,暴露 window.SB;request() 18s AbortController 超时兜底(BUG-257 批265:超时抛 code='ZF_TIMEOUT'/status=0/unconfirmed=true「未收到服务响应…结果未确认」,opts.timeout 可按调用覆盖,头像上传 60s;refresh 遇 ZF_TIMEOUT 不清会话直接上抛)
- parser.js｜模板解析纯函数 root.TemplateParser(单测 tests/parser.test.cjs)
- api.js｜window.ZF_API:全部 RPC/视图包装,唯一数据口;versions() 窗口按墓碑数放大取数(BUG-241 批242:tombstoned→p_limit=n+1+t 再 slice(0,n),retention 取不到退 n+1 兜底)
- app.js｜18 个页面容器/19 条路由+renderAll/boot/loadAll/showLock/openNode+toast/nav/when+命令面板;快照按钮 busy 态 `snapBusySet`(按本次点击元素批量置/复位 + 30s 写超时兜底, BUG-242 批244);逐函数见附A
- app.js·M7 段｜面试库+弹窗+节点页项目组｜interviews 路由｜fn_interview_*
- app.js·QA452 段｜导出脱敏(maskedBlocks)｜data 页导出｜fn_export

模块(按注册顺序):

- mod-b271｜BUG-271(批292)｜openNode 慢网就绪守卫:boot 的 await 链(schema→loadAll)未走完的有会话窗口(慢网 4-6s)内,页面已可交互但 D.active/D.modulesActive 尚未赋值——app.js var D 字面量补 `active: [], modulesActive: []` 两键从 t=0 兜住 TypeError(renderKnowledge→moduleNodes 对 undefined 取 .filter);本模块再包一层:就绪判据=D.modules/D.nodes 均非空数组(D.blocks 恒对象不作判据),未就绪时包装 ZM.api.openNode 排队、document 捕获相位拦截 .tree-node/.directory-row/[data-jump-node]/[data-rel-open]/[data-zf-bookmark-open]/[data-zf-rv-node-open]/.command-result 入口点击(可取 id 者排队、命令面板结果仅截停提示)+「仍在加载」toast,就绪后 render 广播/500ms 轮询(上限~60s 如实放弃)自动重放开节点;就绪后零干预(guarded 计数冻结、包装直通)｜全站 openNode 入口/命令面板/慢网刷新+立即点节点｜零 SQL(注册表首位,先于 b231 执行以覆盖启动窗)
- mod-b231｜BUG-231｜面试页 settle 期加载态(占位块 .zf-b231-loading,M7 真实落笔即让位,隐藏冻结假空态)｜interviews 深链/首刷｜零 SQL(注册表第二位,批292 前为首位)
- mod-b256｜BUG-250/251(批256)｜快照页加载期空态口径:boot() await 链未走完的启动空窗内 #page-snapshots 加 zfb256-loading——#snapshotList 注入「正在加载快照…」(#zfB256Note)+其余子元素隐藏、b103 chips/窗口提示整排隐藏换「快照加载中…」(#zfB256BarHint)、分布数字/进度条隐藏换「加载中…」(#zfB256DistHint);就绪判据同 b205 baseLoaded(D.stats!=null,兜底真实卡片在场),就绪即摘类让位、真·空库恢复原生「尚无快照」;纯加类/占位不动 b103 逻辑(与 BUG-247 同拍重算不叠加)｜快照页首屏/整页 reload｜零 SQL(注册表第三位,紧随 b231/b271);批281 追加 BUG-256 缓速出口——占位注入时刻起计时(state.paintedAt,摘除/让位即清零、重注入重新起表),1s 心跳超 SLOW_MS(默认 10000,window.ZF_B256_SLOW_MS 可 hook)后 #zfB256Note 副文案换「网络较慢或服务暂不可用,可稍后刷新重试」(主文案不变);挂起≠失败:只提示不重载,loadAll 整体失败仍走 boot().catch 锁屏(失败不谎称空库边界不动)
- mod-core｜公共层 ZM.u(见第 6 章共通函数)+picker 挂起守卫+遮罩穿透拦截(b138 前移,探针 U.pickerBackdropGuard)+U.openModal 开窗即按在场可见浮层最大 z+1 内联提层(批246/BUG-245,后开压先开;无更高层保持基线 z:80)
- mod-tag｜M3-F20/F22｜标签改名/合并/计数筛选｜标签库｜fn_tag_*
- mod-it04｜IT-04｜未连接提及一键建链｜关系页第三页签｜fn_relation_create；批345(BUG-291)按验收口径默认收口为「页签 disabled+标『即将支持』+不注入面板」(featureOn 门=window.ZF_IT04_ENABLE===true 才恢复原启用行为,功能本体一行未删,是否正式纳入需求待用户拍板)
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
- mod-it18｜BUG-156/180｜事件流渲染(分类/去重;project_landing_change=「变更落地边界」,批133)｜快照页流水+足迹｜读 v_events
- mod-it19｜BUG-179｜待连接删除三态门禁｜待连接每行｜fn_link_delete(#24 探测)
- mod-it20｜M3-F13/M9-F31｜区块来源四字段/推断徽标｜区块"来源"｜fn_block_source_set★(#25)
- mod-it21｜M3-F10/F26｜类型字典/块尾属性/复制/移动｜自定义扩展区｜fn_block_copy/relocate(#9v2)
- mod-it22｜M3-F11/F16/BUG-181/183｜表格行列增删/节点删除｜节点页｜fn_node_trash★
- mod-it23｜M4-F08~F11｜失效标红/可信度筛选/去重｜关系页｜fn_relation_*
- mod-b74｜M5-F04/M1-F11｜书签互斥/空态模板/快照筛选｜节点页书签钮｜fn_node_bookmark_set(#26)
- mod-b75｜M2-F10/M5-F12+BUG-194(批217)｜模块改名/归档预演/事件流水/全部视图排序事件连记显示去重(dedupSortConsecutive,it18 M3-F16 同规则)｜快照页页签｜fn_module_impact
- mod-b76｜M8/M9｜收件箱撤回/导入微调/资料提示｜收件箱+资料卡｜fn_material_add/update(#28a);撤回按 fn_pending_reopen 返回体判；**批274/BUG-259:台账置灰口径=时间轴跟随(undoAt[pid]>本行 created_at 才置灰),旧 withdrawn 连坐判定废除——同 pid 二次转出撤回入口不再被吞**
- mod-b77｜M9-F26/F35｜搜索高亮定位/导出模板版本行 v2｜搜索+数据页｜只读
- mod-b103｜M5-F11+BUG-190(批103)/217/218/219/220(批217)/239(批235)｜快照治理:删除钮+保留规则对话框(#35 探测降级)/类型 chips 五枚含「其他」(pre-delete 承载)/存量 mislabel 显示归一(kindOf)/chips 空态文案/窗口口径提示(#zfB103Win,按库内 active 判窗口)/**批244/BUG-246 起:存快照自动打标已内建到 `app/api.js`(`function scopeCtxId(`+`createVersion`),本模块 `function wrapCreateVersion(` 见 `api.createVersion.__zfScope` 即跳过二次包装、只作老 api.js 缓存兜底(探针 `window.ZF_B103_SCOPE` = builtin-api / fallback-wrap)**;导入后 label→p_kind auto;模块页存快照链 fn_version_scope 自动打标,moduleCtxId 双重闸/BUG-239 窗口挤出计数(api.versions 取 n+1 截断、chips 归口守恒)｜快照页;批250/BUG-247 doDelete 摘卡同拍 applyKindFilter+规则 active 乐观-1(refreshRule 真值随覆盖,卡片/chips/窗口提示三者同拍收敛)｜fn_version_delete/retention_*(#35 探测)+fn_version_scope,零新 SQL
- mod-b84｜BUG-184/182/185｜导入横幅/镜像双写/备份预检对账｜导入+数据页｜fn_apply_import/fn_backup_full
- mod-b86｜M8/M9｜资料拆目录/老化分流/逐节点策略(F13)/备份提醒(F22)｜首页+资料+导入+数据页｜fn_material_link/fn_stats/fn_backup_full/fn_apply_import
- mod-m6｜M6-F02/F11｜日期必填兜底包装(原生闸在 project submitForm)/自定义字段｜项目详情页｜fn_project_field_*(#29 探测)
- mod-m6x｜M6-F07/F09/F10+114｜产出物/盲区面板｜项目详情页｜deliverable_*/blind_*(探测降级)
- mod-b91｜M2/M3+BUG-206/232/233/262/263/266/267｜拖拽/复制子树(full 默认)/拆分/合并过户+移动降级同构(moveGate,见第 8 章排错手册)+合并弹窗占位 selected/方向摘要(BUG-262)与冲突锚定源·不关窗保选择(BUG-263,见批次275 锚)｜模块页节点树｜fn_node_move★/copy★/merge★(#32)+fn_block_relocate
- mod-b91·写库闸门三态｜probe=null/true/false;缺 SQL 演示+置灰+横幅;探针 ZF_B91.state(改态必须 publishState)
- mod-b94｜IT-09/IT-07+BUG-266①｜SB.rpc 乐观锁注入+冲突提示;标签层级树｜标签库"层级"｜fn_tag_parent_set(#33 探测)
- mod-b104｜M9-F36｜渲染同源/改名不改存储值/locked 禁删｜区块栏+关联弹窗｜fn_type_*(#36,缺 SQL 回退 it21)
- mod-project｜M6｜项目库主体(fmtLocalDay 见第 8 章 BUG-225;M6-F04 历史轨迹=landingHistory 批133;BUG-238 日期必填原生闸=submitForm;BUG-240 关联解除双口径=api.js projectLinkRemove 回落;BUG-244 问题页关联分区口径=wrapIvRelations 分流时留存 qNodeRels、m6QGroupPaint 同拍修 M7 标题计数(节点+项目)与空态文案(批250);BUG-278 真实点击不落 project_open=bind() 点击/键盘两路改经 openDetailViaFacade 走 window.ZF_M6.openDetail 门面(批316);BUG-275 反推入口主数据态不可达+数据源口径相反=filterBarHtml 工具栏常驻 data-zf-m6-act=reverse 入口、openReverse 改 api.js projectReverseQuestions {orphan,linked} 两组渲染(批313);BUG-283 反推口径=api.js 两处反推查询补 invalidated_at=is.null,失效关系不再挤占未归属组/不再标注已删项目名(批321))｜projects/project-detail 路由｜fn_project_*+v_projects/v_events
- mod-b113｜M9-F30｜AI 整理稿痕迹+原稿留档+批次反查｜导入后处理｜fn_apply_import/fn_material_add/fn_search
- mod-b121｜M7-F08/BUG-156｜面试搜索计数修正(ivSearch 包装)+重绘守卫｜面试页｜零 SQL
- mod-b127｜BUG-200｜题目标签补池+来源条目删除｜面试列表/来源区｜fn_block_delete(#10)
- mod-b131｜BUG-213｜题目弹窗标签多选+差量落库｜题目弹窗｜fn_interview_tag_*(#14)
- mod-b133｜BUG-214/215｜首刷假空态重放+场次标签同步｜面试页｜零 SQL
- mod-b134｜M7-F01｜整场复盘总结(≤4000)+表单标签｜场次弹窗/详情｜fn_interview_session_summary_set(#41)；BUG-284 详情页重开不渲染=ensureExt 补 ext 重探+退避重试上限3+就绪回调重绘(批323)
- mod-b134x｜BUG-221/215/234/235｜picker 穿透守卫探针+旧缓存兜底,拦截本体在 core｜M6 弹窗+日期输入｜零 SQL
- mod-b224｜BUG-224/M6-F09(批135,撞名按缺陷号命名)｜盲区面板「转新节点」:条目行注入按钮(包装 ZF_M6X2.scan+observer),弹窗→createNode→createBlock→projectLinkNode(note 必填)→resolve(库端 assign)｜项目详情页盲区面板｜fn_node_create/fn_block_create/fn_project_link_node(#17)/fn_project_blind_resolve(#31),零新 SQL
- mod-b139｜BUG-226~229(批139)+路径C/BUG-236(批142)+BUG-237①(批144)｜项目详情:深链接管/回退重放 replayPopDeep/空态清残留/横幅双态去重/下拉滤已删/isTrusted 手势闸｜项目详情页+关联弹窗｜零新 SQL
- mod-b205｜BUG-205(批205/r/s)+BUG-194(批217)｜流水扩窗破「最近40条」:v_events keyset 分页(lte 锚,每页200,零新 RPC),fullList()=基窗∪older 写回 D().events;两视图续接+见底「库内全量」;操作条五态(baseReady/ensureStyle/baseLoaded);三层接管+签名幂等;批217 续接 universeAll()=dedupSortConsecutive(fullList()),全部视图计数/操作条按去重后口径(probe.uniCount)｜快照页流水面板｜零新 SQL
- mod-b112+mod-b75+mod-b205+mod-it18+app.js｜BUG-061/208/194(批234)｜①app.js 搜索面试问答合并分支改按 iv.items 判定(fn_interview_search 回 {items,total,limit} 非数组)+摘要取 qitem.snippet(RPC 无 answer 字段);②mod-b112 真实导航侦测(捕获阶段 [data-route] 点击后比对 page/hash + .page active 翻转观察→导航即清零 .zfmod-backdrop 动态抽屉残留);③mod-b75/b205/it18 同对象排序事件去重改按 object_id 锚点(非相邻同判,±10s 且 changed 仅 sortIndex 只显首条)｜搜索页/快照页/面试深链/侧边栏导航｜零新 SQL；**BUG-267(批278)：资料删除 fn_material_delete 是二参 (p_material,p_confirm)，旧版只传 p_material → 404 PGRST202 → 「删除」永久置灰，探针/写库均已改二参且 p_confirm=逐字资料名（见批次278 锚）**
- mod-b236｜BUG-214+BUG-216(批236,M4 域收口)｜①枢纽取数节点指示条 #zfB236NodeBar:常驻「当前取数节点:编号 标题」+select 直切(optgroup 按模块、当前项禁用)+「查看该节点」,无当前节点显「总览视角」;五个类型组空但该节点有此类型入边→空态下补「另有 N 条此类型入边,见『被引用』组」(消解 129b 旁证「矛盾组 0 vs 被引用 1」计数自相矛盾)②关联删除入口三处([data-rel-id] 行内+节点页卡片同源注入/「编辑关联说明」弹窗脚 data-zf-b236-edit-del)+ZM.u.openModal 二次确认→fn_relation_delete;陈旧行「关联不存在」按已删收口刷新;it14 同款三通道触发(render/zf:node-open/hashchange+observer 60ms 去抖)幂等注入,barSig 变更才重绘｜关联枢纽页+节点页关联卡片+编辑弹窗｜零新 SQL(fn_relation_delete 已在库)
- mod-b262｜M8-F13 增强(批262,暮暮 12-14 需求)｜挂载条目「名称+知识说明」两行展示(.zf-ext-desc 无说明显「—」含内置项同口径)+点击 [data-ext-open] 开详情层 #zfB262Detail 不直接跳转、详情内「在新标签页打开」;上传面板注入 #zfExtDescWrap 说明字段(app.js extDoUpload 不感知说明→模块捕获相位 stashDesc 暂存、落库后 attachDesc 轮询按「名称+大小+时间窗」补写 desc 到 IndexedDB meta);window 捕获相位拦截先于 app.js document 捕获分发器(见批次262 锚);既有记录无 desc 优雅降级不报错;chips 悬浮 title、横条/挂载架引导文案同步改「点一下看详情」;详情层可编辑补填说明(内置只读)｜首页挂载横条+资料区挂载架+挂载面板+详情层｜零新 SQL、零服务端写入(只读写浏览器 IndexedDB zf.mounts.v1)
- mod-b260｜BUG-253(批260,M9 全局搜索竞态)｜①window 捕获相位 IME 组词守卫(b260InstallImeGuard:#commandInput/#mainSearchInput 的 input 事件 isComposing=true 即 stopPropagation,拼音组词中间态 z/zh/zhi 不再逐键触发 document 捕获相位 renderCommand/renderSearch;上屏文本走 compositionend 后的 input(isComposing=false),零行为变化)②ZF_API.search 分桶请求序号守卫(wrapSearchSeq:cmd 弹窗/搜索页/其他三桶各自 seq++,应答时序错乱时旧应答返回 never-settling Promise(不 resolve 不 reject)物理上无法覆盖新结果;cmd 桶最新失败画「搜索失败:…请检查网络后重试」诚实反馈,不再误画「没有匹配结果」)③ZF_API.ivSearch 搜索页链按最近请求词比对(wrapIvChain:reqTerm.page 与应答词不一致→never-settling,旧面试问答命中不再并入新词结果)｜全局搜索(命令面板+搜索页)｜零新 SQL(fn_search/fn_interview_search 已在库)
- mod-b272｜M8-F13 扩展(批272,用户 12-15 08:43 原话定稿)｜挂载条目自定义命名+大类归属+大类间移动+链接挂载——预置「面试文件/项目文件/学习文件」三类(可自建/重命名/删除)+兜底「未分类」(虚拟不可删);大类清单与折叠态存 localStorage zf.mountcats.v1(**IndexedDB zf.mounts.v1 schema 版本不动**——升版会让旧 app.js/mod-b262 打不开,故大类不进 IDB);条目归属存 meta.cat 字段(存量无 cat 读时归未分类=幂等迁移,不搬数据);#zfExtRows 按大类分组(标题行名称+条目数可折叠,折叠态 localStorage 跨刷新,签名幂等防自激);详情层注入名称+大类编辑区(保存即改名/移动);「挂载仓库里的网页链接」区块(url 条目无 blob,打开/删除本模块接管,#zfB272Open 替换 #zfB262Open);行显示以 IndexedDB 为真值修正 EXT.userRows 陈旧缓存(app.js 闭包缓存,url 条目不渲染、改名后陈旧)|首页挂载面板+详情层|零新 SQL、零服务端写入(纯浏览器 IndexedDB/localStorage)。**BUG-264(批276)已修**:regroup 早退守卫追加 `function domGrouped(` DOM 实况校验——app.js extPaint 整片重铺抹组后 sig/容器标记不变致坏守卫误判跳过、冷启动首开分组标题行不渲染,见批次276 锚
- mod-b355｜M8-F13 服务端链接挂载(批355b,方案A:HTML 本体留 GitHub 仓库用户手工上传,知返管清单)｜mount_links 表 REST 直连(对齐 attachments 先例,无 RPC 无视图)——挂载面板注入「链接挂载」区(#zfB355Wrap:URL/名称/描述/大类下拉+新建大类+挂载按钮)写服务端真值源;云行以 data-b355 属性与本域事件(window 捕获相位)与 b272/app.js 委派分发隔离,b272 regroup 整片重铺后 MutationObserver(80ms 去抖)补绘;面板行与总览/资料架 chip 双渲染(strong 内「云端」tag、chips 虚线边框+就地刷新改名);编辑弹窗(U.openModal 后 wrap z-index=145 压 #zfExtPanel z:141)PATCH 回读 representation;删除两次点击 armed;点击 new URL() 解析后 window.open _blank noopener;跨浏览器同步=服务端行换 profile 登录即见(与 IndexedDB 本地挂载核心差异),本地无同名大类时补 data-b355-adhoc 临时分组复用 b272 折叠通道;5s 缓存窗+busy 去重+失败 setMsg 降级;探针 window.ZF_B355{rows,reload,paint}|首页挂载面板+总览 chips+资料架 chips|零 SQL(SQL #49 表已建,schema 4.31)、app.js 仅一行 import 注册
- mod-b359｜M8-F13 内置条目收编+总览按大类分组(批359,用户 12-18 08:53 原话「六西格玛的无法选择分类还有他的描述;挂到哪个大类就出现在哪个大类,分类为了快速定位」)｜三件:①builtin:six-sigma-ch1 首次登录自动播种进 mount_links(name=六西格玛 · 第一章,url=six-sigma-ch1.html,category=学习文件,sort=0),置 ZF_B359_HIDE_BUILTIN=true→app.js extRows() 滤掉硬编码内置(DOM 零残留,b262/b272 的 builtin 分支成休眠代码),此后与云端行同套走 b355 编辑/同步——改分类/改描述/改名跨浏览器生效;localStorage zf.b359.v1{seeded:true} 防删后重播(用户删行后 builtin 回硬编码兜底;未登录恒不播种);②b272 编辑表单补 #zfB272EdDesc 描述字段(与挂载时 #zfB272UrlDesc 同 rec.desc 字段,空值 delete 语义,成功同步 #zfB262Desc);③总览 #zfExtChips+#zfExtShelfList chips 按大类分组渲染(.zf-b359-group 壳=大类小标题+组内 chips 原件搬迁;组序=mountcats cats 序→云独有大类首见序→未分类恒末;chip 归类矩阵=云行按服务端 category 名/builtin 归未分类/本地面 meta.cat 经 mountcats 映射;metaMap() 只读开 IndexedDB 不动 schema);幂等=sig+domGrouped() DOM 实况双校验(BUG-264 同型防线);探针 window.ZF_B359{hidden,seeded,flag,evaluate,group,groups}|首页总览横条+资料架+挂载面板播种|零 SQL(mount_links 已建)、app.js 三处微创(extRows 滤内置/extPaint 动态计数+导出 ZF_EXT_PAINT/ZF_MOD_FILES 注册行)；批381 BUG-308 加固:`function srvSeedRows(`(播种决策直连服务端实况,绕过 ZF_B355 缓存竞态窗)+seedNow 插前查/插后回读 reconcile,见批次381 新增锚
- mod-b364｜M8-F04① 口径升级·资料库挂标签+按标签筛选(批364,用户 12-18 14:30 原话「要挂标签的」)｜四件(全装饰不接管宿主):①#resourceView .toolbar 与 .resource-list 之间注入 #zfB364TagBar(全部+逐标签 chip 带真实计数,sig 幂等;点 chip DOM 隐藏式过滤,与宿主类型 chips AND 组合——宿主 renderInbox 已按类型出行,本模块再按标签隐藏);②资料卡 .zf-mat-meta 追加 .zf364-tags chips +「标签」编辑钮(mid 取 .zf-mat-count[data-zf-mat-count],matById 查 D.materials);③编辑弹窗 #zfB364TagModal(U.openModal 一行一签,保存走 api.materialTagsSet→fn_material_tags_set,PGRST202 如实降级「本次未写入」不冒充,already:true→refresh);④建议词 #zfB364TagList datalist=fn_tag_list 词典∪现有资料标签(空结果只缓存 15s 防「登录前空词典被 60s 锁死」);入库侧 app.js #zfMatWholeTags+mod-b76 #zfB76RawTags 两个入口,api.js materialAdd 可选第 5 参(空=旧 payload 逐位一致;带 p_tags 被 PGRST202 拒→降级重发不带+__b364TagsDropped 标记,UI 如实 toast「标签未保存(数据库脚本 #50 未执行)」);探针 window.ZF_B364{version,state,sync,setTag,tagsOf,tagCounts,openTagModal,decorated}|资料库页+导入中心整篇入库+收件箱只存原始资料|SQL #50 草稿(sql/050_material_tags.sql 待总调度执行)、改 4 文件(api.js zfTagsParse+materialTagsSet/app.js 表单+注册行/mod-b76 弹窗字段/mod-b364 新建)
- mod-b366｜合并开发批三功能单文件（批366，用户 12-18 拍板③④⑤+BUG-302选B+OBS-234选A）｜三件：①M2-F10 总览三卡（知识节点/已整理内容/待确认问题，CARD_KEYS 按 .stat-copy span 文本识别抗调序，项目卡批417 前硬编码'0'——批417 BUG-321 已接真实口径（D.projects 活跃数，app.js zoProjectActiveCount），仍无明细口径、b366 不装饰）计数可点展开 #zfB366Panel（stats-grid 后插，标题+计数+×收起，条目 .zf-b366-item data-zf-b366-act="jump"——node 走 ZM.api.openNode、pending 有 id openNode 否则 nav('pending')；countFor/itemsFor 与 renderDashboard 同一表达式 fn_stats 同源不另造口径；ZM.on('render') 重填开着面板）②OBS-B357-1 登录提示即刻清空（`function clearAuthHintNow(` 精确===HINT_LOGIN「登录后可使用云端链接清单」才清+removeAttribute('data-tone')，250ms setInterval 幂等清扫 window.ZF_B366_AUTH_MS hook——模块在 boot() 内加载、init 时 session 已就绪，「未登录→已登录」跳变等不到故改每拍清扫；b355 只在未登录态写提示，登录态出现即残留，清扫安全）③BUG-302 复制编号自动后缀（`function wrapNodeCopy(` 包 window.ZF_API.nodeCopy——!dryRun&&renames==null&&源有编号才注入 renames[id]={number:num+'-副本'}，api.__zfB366CopyWrapped 幂等；`function patchCopyPlan(` MutationObserver 修 #zfB91CopyPlan 预检文案「编号无重号，可直接复制」→如实提示跨位置同号不算冲突+副本自动命名；不改 mod-b91.js 批次文件不重叠，撞号仍走 b91 既有改名流兜底）｜总览页+登录锁页+复制弹窗｜零 SQL，app.js 一行注册
- mod-b368｜挂载素材私有存储+公开/私有双模式(批368,用户拍板方案B+双模式)｜装饰层(不接管宿主):①mount_links 可见性映射 loadMap(select=id,name,url,visibility,storage_path,列缺失 400→S.degraded=true 全公开降级不炸);②行/chip 徽标(公开/私有,chip 徽标插名字 span 前——b355 paintChips 用 span:last-child 就地刷新文本,appendChild 会抢锚把新名写进徽标);③私有打开分流(装饰摘 data-b355-open 设 data-b368-open,window 捕获自有处理器→signUrl(POST /storage/v1/object/sign/kb-materials/{path},expiresIn=300s)+blank-first window.open 防弹窗拦截,未登录 toast 拦截 return false;**批377 BUG-306 起 sign 后改 fetch 字节→Blob(text/html)→blob: 新标签渲染,60s 延迟 revoke**,平台共享域名 Storage HTML 一律改写 text/plain 直开必显源码);④私有上传子区块 #zfB368Wrap(#zfB355Wrap 后,限 .html/.htm,50MB=52428800 守卫零请求+提示,storage POST x-upsert 60s 超时,清单 insert 失败先 DELETE 回收对象不落孤儿);⑤私有编辑弹窗装饰(URL 只读+b355 保存隐藏+#zfB368EdSave 接管,PATCH 仅 name/description/category);⑥私有删除(两次点击 armed,先清单 DELETE 后 storage DELETE best-effort);内置 builtin:six-sigma-ch1 经 mod-b262 openInTab 委派 ZF_B368.openBuiltin;探针 window.ZF_B368{version,degraded,map,visOf,reloadMap,decorate,openPrivate,openBuiltin,sign,lastBlob,MAX_BYTES}|挂载面板(知识总览)云端清单区|SQL #51 草稿(sql/051_private_mount_storage.sql 待总调度执行,须先 #50)、改 6 文件(mod-b368 新建/app.js 注册行/mod-b262 委派+meta/mod-b359 播种私有载荷+分组键认 data-b368-open/mod-b355 paintChips 两键认活/data-b368-open)
- mod-b384｜BUG-289 附件自动同步资料来源标记与「已拆解」口径区分(批384,任务书默认批准前端口径方案)｜三件(全装饰不接管宿主,与 b364 并存):①资料卡 .zf-mat-meta 追加「附件自动同步」chip .zf384-src(识别契约=mod-it17 syncMaterial 正文固定短语「由节点附件上传自动同步」,批336 起线上已在写;批384 产库实测存量自动同步行 0 条,特征识别=全部兼容方案,零 SQL 零回填);②#resourceView 注入 #zfB384SrcBar(toolbar 与 resource-list 之间,sig 幂等)——「已拆解 N 条＝人工拆解 X · 附件同步 Y」拆分统计同源 D.materials 实时重算,其余状态口径零变化;③来源筛选 chips 全部/人工资料/附件同步(与宿主类型 chips、b364 标签条 AND 组合)——隐藏走 data-b384-hide 属性+CSS !important 规则,b364 的 inline display='' 压不动 !important、本模块不碰 inline style,两个过滤层互不踩踏(批205s 教训:正向命中选择器);探针 window.ZF_B384{state,counts,isAuto,sync,marked}|资料库(收件箱页 resourceTab)|零 SQL、index.html 不动
- mod-b400｜挂载体验整备 BUG-312/313/314（批400·三段式不推 main）｜三件（纯视图装饰层，零 SQL 零存储改动、index.html 不动）：①面板吸顶头 #zfB400Head（position:sticky;top:0，标题 #zfExtPanelTitle 与关闭钮 #zfExtCancel 原节点搬入——id 与 app.js extPanelClick 委派不变，任何滚动位置可关）；②大类↔版块映射 CAT2PAGE（面试文件→#page-interviews 面试复盘／项目文件→#page-projects 项目库／学习文件→#page-module 模块首页，未分类不上版块），.page-heading 后注入 #zfB400Box_<catId>「本大类挂载」盒，chip 复用三键分流：本地 data-ext-open（b262 详情层）／云端 data-b355-open（b355 直开）／私有 data-b368-open（b368 签名 blob 通道；徽标批417 BUG-322 起统一归 b368 装饰层 .zf-b368-badge、b400 不再自绘 zf-b400-priv——修前私有 chip 双「私有」）；③面板直接子节点打标 data-b400-view=add|manage，「挂载（新增）/管理（列表 · 编辑 · 删除）」双 tab（window 捕获相位先于 app.js document 分发器），[hidden]+CSS !important 显隐闸；首个 .zf-ext-note 改写为四条如实来源说明（marker data-b400-note 幂等）。防自激四闸：实况守卫（已在位零写入）/观测最小化（面板只 childList、不观察 body）/去抖收敛 80/150ms/熔断 1s>15 次断开|探针 window.ZF_B400{tab,setTab,tripped,boxes,repaint,setup}|挂载面板+面试复盘/项目库/模块首页|计数恒写（BUG-298）、签名+DOM 实况双校验幂等（BUG-264）
- mod-b302｜M1-F10 补做(批302,TR-760h 判未实现后真实现)｜最近足迹两栏「最近打开/最近修改」——chips 克隆替换杀 index.html:1776 演示监听(原仅切类+隐藏第3条);dashboard 激活时 API.events(60) 新鲜拉取(3s 节流)令「打开后进打开栏首位」成立;修改栏只收 create/update/status/node_status 服务端落库事件=「仅保存成功才进」;打开栏收 node_open/project_open/interview_open;包装 ZF_M6.openDetail/ZF_M7.openQuestion/openSession 经 fn_event_add 发射 project_open/interview_open(同类同对象去重);detail.probe===true 探针行两栏跳过;对象名解析链 detail→nodeById→ZF_M6._state.rows→ZF_M7._state→兜底|首页最近足迹区|零新 SQL、index.html 不动。坑见批次302 锚(MF.api.D 对象非函数/mod-project.js 加载时序+hookM7 覆盖/fn_event_add 对象白名单)
- mod-b273｜BUG-273(批308)｜模块页原始总大纲区「查看原资料」跳转接线——认领 index.html:1042 data-toast 占位按钮(摘属性+真 handler,data-zf-b273 幂等);来源解析=当前模块存活节点→v_material_links(relation='derived')反查资料(命中数取众数),回退 batches.created_module_ids(先 D.batches 缓存后 REST)→b113 留档资料「导入原稿·批次 <batch_id>」标题前缀匹配;跳转 nav('inbox')+点 #resourceTabBtn+复位「全部资料」chip(属性未注入按文案兜底),[data-zf-material-open]/[data-reveal-material] 行锚 scrollIntoView 居中+琥珀高亮 2.4s;定位不到诚实 toast(已跳转资料库+原因),绝不弹旧占位「待接入」|模块页原始总大纲区|零新 SQL、index.html 不动
- mod-b290｜BUG-290(批345)｜跨端建链后被引用组不实时：D.relations 仅 loadAll 装载一次、他端建链零重取通道——v_relations 轻量轮询(默认 4s,window.ZF_B290_MS hook,单拍 10s 超时兜底),签名(id/from/to/type/note/created_at 顺序拼接)有差才替换 D.relations 并精准重渲关联域(MF.api.renderRelations——app.js 本体函数,BUG-285 待连接行操作恢复逻辑在内,不走 renderAll 不打断编辑态 + #navRelCount + emit('render') 通知 it13/b236 等消费方);数据未就绪(D.stats==null)/上一拍未归跳过,**页面隐藏不跳过**(对端常是后台页签,绿侧实测 hidden 恒跳拍吃掉整个验收窗口);探针 window.ZF_B290{ticks,repaints,lastOk,lastErr}｜关系页/导航计数/跨端同步｜零 SQL(注册表 b273 之后、b274 之前)
- mod-b274｜BUG-274(批308)｜节点编辑入口寄生修复——#editNodeBtn 寄生「我的理解」区块头(index.html:1086),节点无该区块时 fillBlock 隐藏宿主、按钮 0×0 恒不可达;产库评估(2026-12-15):19 存活节点 12 无该区块(8 零区块,含 12-04 种子),真实可达=UI 新建空白骨架(app.js `if (skel === 'blank') return afterPos;`)/导入模板无该区块行/直接 API;修法=节点操作栏 .node-title-actions(固定区块 index.html:1071)注入恒可达入口 #zfB274EditBtn,点击委派 #editNodeBtn 原处理器(单一逻辑源,不复制编辑/保存逻辑),MutationObserver(class+childList) 同步 editing 态文案(编辑节点/保存理解);b95 隐藏区块→空态救援不动,两路互不依赖|知识页节点操作栏|零新 SQL、index.html 不动

## 5. 接口手册

模块间门面(ZF_AT17 等 ZF_* 探针非业务接口):

- ZF_MOD.api｜宿主:q/qa/D/current/API/toast/nav/when/nodeById/nodeLabel/moduleNodes/blockByType/blocksOf/openNode/refresh/render
- ZM.u(mod-core)｜公共工具见第 6 章共通函数
- ZF_API.call(fn,args)/read(view,query)/list｜模块调 RPC/视图三口(自带登录守卫)
- SB.rpc(fn,args)｜最底层 RPC;b94 在此注 p_expect_rev,业务走 ZF_API 不直调
- TemplateParser.parseTemplate(text)｜模板解析
- ZF_EV.label/classify/flowRows/nodeName｜事件渲染共用(it18 暴露,b75 复用)
- ZF_B121.fixIvCount/guardFlow/lastSearch｜面试搜索与流水计数守卫探针(b121,冒烟用)
- ZF_REL52.save(obj)｜关联保存统一入口(it14)
- ZF_B86_APPLY_PLAN_OVERRIDES(plan)｜导入逐节点策略例外钩子(b86 注册,b84 调用;"编号+标题"键优先)
- ZF_B86_INFO｜b86 探针:version/agingItems/backupInfo/exceptionMap/globalStrategy/state/applyOverrides
- ZF_M6｜项目库门面 openDetail/view/_state(m6/m6x 用)

RPC 清单(写函数均 security definer):

- 模块:fn_module_create/update/archive/delete/reorder/impact
- 节点:fn_node_create/update★/trash★/restore/set_status★/open/role_set★/bookmark_set(#26)/skeleton_apply/move★/merge★/copy(#32；copy 为 5 参、函数体内无 p_expect_rev，见批278 与 BUG-266 锚)
- 区块:fn_block_create/save★/rename★/move★/relocate★/delete★/restore/copy/reveal/set_sensitive/extra_set★/extra_clear★/items_set★/render_mode_set★/source_anchor_set★/source_page_set★/source_set★(#25)
- 关联:fn_relation_create/update(p_expect_note)/delete/extra_set/extra_keys/repoint/revive_one
- 待连接:fn_link_create(#22)/fn_link_delete(#24)
- 收件箱:fn_inbox_add/pending_list/pending_resolve/resolve_node/reopen/delete/restore/deleted_list
- 资料:fn_material_add/link/unlink/split(#37 四参)/recount/reveal;**update 仍未上**(#28a `fn_material_update`,2026-12-13 实测 PGRST202→置灰+点击重探);**delete 已上**(#39 落地,v2=#47 已执行 4.28→4.29,TR-916/917;二参 `(p_material uuid, p_confirm text)`;链接守卫「请先解除全部关联」+逐字确认串;不存在/已删返 `{deleted:false, already:true}`,二参空探 200 可直接点亮删除键)。【原「资料:…线上无 update/delete(PGRST202)→置灰降级」中的 **delete 半句**已被批次299 依 #39/#47 废止】
- 标签:fn_tag_list/upsert/rename/merge/delete/purge_unused/parent_set(#33)
- 附件:fn_attachment_register/list/delete;对象走 Storage API
- 版本/批次:fn_create_version/version_list/scope/note/view/rollback/batch_list/undo/template_set
- 导入导出备份:fn_apply_import/export(脱敏)/backup_full
- 搜索统计事件/复习:fn_search/stats/event_add/review_add/due_list
- 面试(#14):fn_interview_search/compare/upsert_session/question/answer/set_standard/tag_add/detach/relation_create/remove/delete/restore/purge(+#41 summary_set)
- 项目(#17/#29):fn_project_upsert/delete/restore/archive/purge(p_confirm)/result_upsert/delete/link_node/remove/search/stats/field_upsert/delete
- 预留未执行(探测降级):fn_project_deliverable_*(#30)/fn_project_blind_*(#31);前端已接线(mod-m6x b114),产库执行即激活

视图读口:各主表同名 v_*+v_block_ext/v_node_ext(含 rev)/v_pending_live/v_relation_repairs/v_tag_usage 等;anon 全拒,敏感正文只出遮罩

## 6. 共通函数

- ZF_MOD.on/emit｜ready/render 加载与重绘广播｜全部
- ZM.u.esc(s)｜HTML 转义｜全部
- ZM.u.style(id,css)｜注入 <style>(改样式合法通道)｜it16/it22
- ZM.u.openModal/close/closeAll/isOpen｜浮层骨架｜it19/b91
- ZM.u.onAct(ns,fn)｜data-* 事件分发｜各弹窗
- ZM.u.localGet/localSet｜localStorage 包装｜it13/it21/m6x
- ZM.u.ext()/extLoad(force)｜v_block_ext/v_node_ext 缓存(b94 注锁)｜it12/b94
- ZM.u.nodeOf/label/blocks/blockById/hops(id,depth)｜D 速查与 ±N 跳｜it04/it05
- ZM.u.textOf(html)｜富文本→纯文本｜搜索/命中
- ZM.u.activeRoute()/pageShown(sel)｜路由判定｜各渲染闸
- ZM.u.pickerArmed()/pickerSuppressClick()｜picker 挂起态只读查询｜b134x/mod-project
- 测试:tests/parser.test.cjs;冒烟 tools/smoke_*.cjs 不入库

## 7. 数据字典速查

**口径**：本节是「按问题找路径」的速查，不是字段台账——表数、列数、权限、版本号一律以云文档数据字典（`E1ZgdI3ZmodwWlxMpyUcsS5rnjg`）与部署文件为准，**本节不重复计数、不抄版本号**。下列六组顺序与字典 §三 一致。**「我要干这件事，该读谁、写谁、会动哪几张表」这类问题看字典 §〇 的 16 条路径表**（本节只回答「哪张表管什么」）。无标注=基线期（#1~#7），`#N`=引入该结构的 SQL 编号，「零授权」=表级不给浏览器角色授权、只能经 `fn_*` 读写。

### 7.1 逐表速查（按「你会碰到它」找表）

**内容本身**

- **modules**（界面叫「章节」）：一个模块挂一串知识节点。→ 你会碰到它：新建/归档章节、调模块顺序、查「这个模块有没有归档」时。
- **nodes**（界面叫「小节」）：每个节点一行，软删不物删，带 `rev`。→ 你会碰到它： 打开节点页、进回收站、排复习期时。
- **blocks**（界面叫「段落」）：正文事实源，带 `content_hash` 指纹与 `rev`。→ 你会碰到它： 改区块正文、导入对账、录来源四字段时。
- **materials**：原始资料原文与拆解状态。→ 你会碰到它： 拆资料成知识节点、删资料（受链接守卫）、看敏感遮罩时。
- **attachments**（#11/#23，零授权）：文件/图片/链接附件，列含 `storage_path` / `uploaded_by`。→ 你会碰到它： 节点附件上传、预览、解绑时。

**内容的结构**

- **snapshots**：模块级结构快照（书签节点 + 分布）。→ 你会碰到它： 留模块结构档、设「当前位置」时。
- **projects**（#17）：项目档案主表（公司、起止日期、背景、责任、方案…）。→ 你会碰到它： 录项目经历、改日期、归档时。
- **interviews**：早期面试题表（题目/答案/备注）。→ 你会碰到它： 旧单题录入路径；M7 主用下面的 `interview_questions`。

**内容之间的关系**

- **relations**：正式关联（七类枚举），删节点/模块只打 `invalidated_*` 标记、不删行。→ 你会碰到它： 关联枢纽、失效修复、改关联说明时。
- **pending_links**：待连接（还没确认的提及），表级不能直删。→ 你会碰到它： 一键建链、删待连接时。
- **pending_items**：待确认清单（区块/状态/收件箱/附件来源）。→ 你会碰到它： 标记已处理、转节点、看来处时。
- **material_links**（#8，零授权）：资料↔节点血缘，`relation` 取 `derived`（拆解产生）或 `reference`（引用）。→ 你会碰到它： 查「这份资料拆成了哪些节点」「这个节点挂了哪些资料」时。
- **node_alias**（#11，零授权）：节点别名。→ 你会碰到它： 别名检索、改名遗留清理时。
- **project_deliverables**（#30）：项目产出物实体。→ 你会碰到它： 项目详情产出物卡片时。
- **deliverable_refs**（#30）：产出物逐条引用（node / question 二选一）。→ 你会碰到它： 产出物挂节点或面试题时。
- **project_blind_items**（#31）：项目盲区条目（pending/assigned/dismissed）。→ 你会碰到它： 盲区面板、转新节点时。
- **version_tombstones**（#35，零授权）：版本软删墓碑。→ 你会碰到它： 想不通「这版明明删了怎么还查得到」时。

**操作历史与回收**

- **batches**：导入批次与回执（写入/跳过计数）。→ 你会碰到它： 撤销导入、按批次回查、看模板版本时。
- **versions**：版本历史（`payload` 全库快照，只读守卫禁止改 payload）。→ 你会碰到它： 存快照、回滚、版本只读回看时。
- **events**：操作流水（`object_type/object_id/action/detail`）。→ 你会碰到它： 状态流水、最近足迹、排序事件连记去重时。
- **blocks_trash**（#10，零授权）：区块回收站，删前整行载荷落 `payload`。→ 你会碰到它： 恢复被删段落、查「删因」时。
- **content_hash_ledger**（#10，零授权）：指纹账本，改正文前先入账。→ 你会碰到它： 导入对比、恢复旧指纹时。

**系统配置与字典**

- **config**：键值表，`schema_version` 与各批 `sqlN_report` 都在这。→ 你会碰到它： 判断「这补丁到底跑没跑」时——**只认这张表的读数**。
- **tags**（#9，零授权）：标签字典（唯一名、父级、合并去向）。→ 你会碰到它： 标签改名合并、用量统计时。
- **actions**（#9，零授权）：动作清单（现有 3 行），前端只认这张表。→ 你会碰到它： 区块动作按钮显隐、加新动作时。
- **type_dict**（#36，零授权）：类型字典（区块类型/关联类型），读写只经 `fn_type_*`。→ 你会碰到它： 类型下拉、停用某类型时。

**复习、面试、项目自定义字段**

- **review_log**（#16）：复习流水。→ 你会碰到它： 复习队列、到期清单对账时。
- **interview_sessions**（#14）：面试场次主表，`happened_at` 是 `timestamptz`。→ 你会碰到它： 场次详情、复盘总结、标签时。
- **interview_questions** / **interview_answers**（#14）：M7 题目与答案。→ 你会碰到它： 题目弹窗、同类问题对比时。
- **object_tags**（#14）：跨对象通用标签关系表。→ 你会碰到它： 题目标签落库时。
- **project_fields**（#29）：项目自定义字段（与 `project_id` 组唯一键，同名即改值）。→ 你会碰到它： 项目档案加自定义字段时。

### 7.2 口径注释（这几条弄错就会算错数）

- `interview_sessions.happened_at` 是 `timestamptz`：写侧「本地墙钟→UTC」（`toISOString()`），读侧按本地渲染，禁截 UTC 取日期（`m7LocalToUtcIso` / `fmtLocalDay`，见 8 排错手册 BUG-225）。
- `config` 审计键（SQL42 配套）：`sql42_report`=校正明细；`sql42_applied_at`=执行时刻兼二次闸门；`sql42_backup`=回滚快照。
- 备份双时钟（b86）：`fn_stats.lastBackupAt` 为权威，本地 `b86.backup.at` 取更晚者；`BACKUP_DAYS=7` 且超 7 天才弹。
- 导入逐节点策略（b86）：`fn_apply_import` 只认整批 `strategy`，例外由 b86 写回 `o.strategy`、由 b84 拆批；判据 = 非全局 ∧（被触碰 ∨ 有差异）。
- 已撤销批次看 `batches.receipt.undoneAt`，不要只看 `undone_at` 列（实测该列恒 null，见字典 §3.4 补录）。

### 7.3 SQL 补丁索引（编号含义；版本与执行状态只看字典 §一）

本节只给「编号 → 大致改了什么」，**不抄 schema 版本号、不抄执行状态**——这些数字的唯一来源是数据字典 §一（关键 SQL 记录），读取以线上 `config.schema_version` 为最终判据。

- **基线** `supabase/schema.sql`（13 张基表 + 13 函数 + `v_module_stats`）→ **`migration_v3.2.sql`**（+21 函数、+2 视图）
- **#8~#11 建表批**：资料血缘 / 标签与动作 / 回收站与指纹账本 / 附件与别名 + 来源四字段
- **#13~#21**：函数批与结构扩展（来源页、复习 6 列、项目库、导出脱敏、扩展视图、`rev` 乐观锁、授权整改 v3）
- **#22~#29**：待连接扩展与删除、附件 v2、置信度、来源四字段写入、书签互斥、三视图读权、verdict 白名单、项目自定义字段
- **#30~#40**：项目产出物与盲区、节点搬运三函数、标签层级、`fn_stats` 索引页口径、版本软删、类型字典、资料拆分、印章列、撤回原子化
- **#41~#48**：面试复盘总结列 / 时区校正 / 快照窗口排序 / 关联解除 dispatcher / 导入 tmp 映射 / 复制函数重写 / 资料删除 v2 / 事件来源页与打开事件滚动淘汰

> 执行纪律（不变）：一条一记账，版本闸是链式的，跳序会硬报错；执行后先看 `config.schema_version` 与函数/视图探测，不看回执措辞。

## 8. 排错手册

通用纪律:

- 部署指纹:curl --compressed 比 sha256;代理截断大响应按字节必误判;撞 HEAD 时重定基线
- ZF_TIMEOUT(批265):错误带 code='ZF_TIMEOUT'/status=0=请求层 18s 超时(平台抖动/挂死),文案「未收到服务响应…结果未确认」——超时≠操作失败,写操作可能已落库,提示用户刷新确认;排查先看 Supabase status 与网络,再看是否大负载(上传已放宽 60s);断言「条目仍在/区块仍在」类文案遇此码必须改「结果未确认」分支
- storage.* 禁直写 DELETE(42501)→Storage API+JSON body '{}';RLS 全开,零授权表只补函数(清单见 7.1 标「零授权」的表)
- p_expect_rev 由 b94 从 ZM.u.ext() 注入;冲突报「该内容已被另一处修改」;成功单点 resync 不可乐观+1(save 早退不 bump);**fn_node_merge 的 rev 比对/进位锚定 p_source(被合并方)——冲突 currentRev=源 rev,保留方零写入(批275 探针实锤,见批次275 锚)**
- 缺 SQL 探测降级:PGRST202/404→置灰+明示+点击重探,弹窗整窗替换不丢勾选;401≠缺失(探针三态留 null);具名参数空参体也报 PGRST202;参数名以 api.js 源码为准(如 fn_material_add 是 p_is_sensitive)
- 错误码必须查 `e.body.code`,不能只查 `e.code`(批372 补录,源自批364):`app/sb.js` 的 request() 抛出的错误对象只有 `e.status`+`e.body`,**从不设 `e.code`**——PGRST202(缺函数)判断必须写 `e.body.code === 'PGRST202'`,与 `e.code`、`status===404` 三查并存(api.js 降级重发与 mod-b364 `function isMissingFn(` 两处同规则);只查 `e.code` 的降级链路在真库上**永不触发**,症状是「缺 SQL 探测永远 ready、界面照常写、库内静默不落」——比报错更难查。**唯一例外**是 sb.js 自己的超时工厂 `function timeoutError(`,它显式产出 `code='ZF_TIMEOUT'`(见批次265 锚),按 `e.code` 判超时仍成立
- a.current.moduleId 占位陈旧→建子节点 P0001「父节点不存在」→取 D.nodes 该行 module_id(b91 nodeModuleId)
- 事件委托:app.js document click capture 命中即 stopPropagation→index.html 内联 handler 死代码;拦截器只挂 window(b95)
- ZF_MOD_FILES 注册行只允许「名字+注释+末尾一个逗号」;「逗号+注释+逗号」空洞→全站 404;批次号撞名先 grep,撞了按缺陷号命名(如 b224);api.js 的 call 尾部赋值暴露,grep `call:` 查不到≠没暴露
- 签名幂等守卫必须含 DOM 实况校验(BUG-264,批276):**sig 相同+容器标记在位≠DOM 里分组结构还在**——app.js 的整片重绘(innerHTML=''重铺)会抹掉模块注入的结构却不动容器属性与数据签名;任何「sig 一致即早退」的守卫都要加「目标结构确实在位」的 DOM 校验(b272 `function domGrouped(`:ghead 存在且无游离平铺行才允许跳过),否则重绘后的 regroup(false) 被误判跳过、结构永不重建。症状特征:容器带标记而 querySelector 目标结构=0 个、关闭重开不恢复、数据变更(触发 regroup(true) 换 sig)后自愈——间歇性复现的来源即「冷启动走坏守卫、操作流程换 sig 绕过」
- 冒烟:同 URL 改 hash 不重载→about:blank 再 goto(读 localStorage 抛 SecurityError 须 try/catch);登录闸等 ZF_API/ZF_MOD/#lockEmailInput;nohup/& 不真分离→双 fork;零异常用基线白名单
- 环境坑(批256 实测,2026-12-14 晚):沙箱出口策略封锁「携带有效 Supabase publishable key 的流量」——curl 代理(12388)/curl 直连/HTTP1.1/chromium 直连/挂代理 chromium/key 大小写与 query 参数变体一律黑洞(HTTP 000 挂起),而占位 key 的 401(边缘拒绝)0.3s 即回;症状差异:浏览器侧显 CORS 无 ACAO 头+net::ERR_FAILED。Supabase 平台本体正常(status 页)。此时线上登录类冒烟(tests/smoke 的 LOGIN-2/3 与一切带真实凭据的 REST)在本沙箱不可跑,勿反复硬试;只读核验(content-length/sha256/启动探针)不受影响(github.io 直连 0.8s 可用)
- 冒烟 mock:SMOKE_DIST 相对脚本所在 tools/ 解析(批127/133 踩),写错一层→静默 404 假红;跑前 ls 目标 index.html
- 门面时序(批133):ZF_MOD.ready≠后位自挂门面就位(mod-project 在 ZF_MOD_FILES 外、app.js 尾自挂载)→调 ZF_M6/ZF_B75 前 waitForFunction 等门面
- 包装时序真空(批135/BUG-238):链中段模块的 API 包装赶不上早开表单首存(mod-project 在 app.js 尾独立注入先执行)→强制校验落表单同文件(submitForm 原生闸),包装只兜底;冒烟延迟该模块 js 复现
- RPC 探测 401 退避(批135):init 早于解锁撞 401→留 null+30s 退避;冒烟显式 reprobe()
- 守卫/拦截监听禁挂串行链晚位模块(BUG-235,b134x 队尾 72s 真空)→随 core 装载,晚位只留探针;冒烟覆盖「依赖模块未注册」(请求拦截回空体)
- 写侧打标/归属链禁挂链中位模块(BUG-246,批244 回退):模块页存快照的 `fn_version_scope` 打标原在 b103(`function wrapCreateVersion(`,ZF_MOD_FILES 第 38 位),冷缓存「清空会话→直达模块页→存快照」落在包装未安装窗口→`fn_create_version` 正常回 id 但**全程零 fn_version_scope**、`scope_module=null`(QA 批243:aba911bc/759a6c9a/61172f62 三条全空)。修法=打标内建进 `app/api.js createVersion`(index.html 静态引入、先于模块链与任何交互执行⇒窗口为 0),b103 只留兜底(`__zfScope` 标记防二次打标)。判据见 tests/smoke/snapshot_scope_mock_check.cjs(原 bug246.cjs;模拟 b103 回 404 即确定性复现该窗口,红控 6 红)

删除/回收站:

- fn_block_delete 移动式(blocks 无 deleted_at,存活看 blocks);fn_node_trash 软删(已回收 P0001);v_nodes 不排除软删行,可见树=D.active,b91 subtreeCount 同(BUG-232)
- fn_block_save 拒空正文→清空走 fn_block_relocate;全选拆分 saveBlock('') 必失败(BUG-206)→全选分流 relocate,部分选区 DOM 级拆分,写前断言文字守恒
- fn_pending_reopen 重放返 {ok:false,alreadyPending:true}(不存在才 P0001)→撤销须读 events(pending_convert) detail(handled_as 恒 resolve);夹具先 reopen 后 delete

面试/时间:

- session 保存早退(批134/131):「无改动→未提交」吞「只改总结/标签」→window 捕获拦 save-session 自落库(须确认成功后;alreadyPending 提前 return 会绕过)
- 闭包计数(ZO_M7 不可达,批121):包装 API(ivSearch)+observer;多调用点校验 query 与页面 h3 一致;未复现不盲改
- BUG-200(批127):m7TagPool 只 take 已拉数据→拦 #compareAnswersBtn 拉全量 v_interview_questions 并集再 replayClick
- BUG-213(批131):observer 盯 #zoIvModalQuestion 注入 .b131-tagblock;BUG-214(批133):boot await 挂住渲染→链外幂等重放 ZF_M7.bootHash();BUG-215:m7Load(true) 不回写 tags→包装 ivTagAdd/Detach 同步
- 模块链并行(批230/BUG-230):loadMods 一次性 append 全量动态脚本,async=false 即 HTML in-order 队列(下载并行、执行仍按 ZF_MOD_FILES 有序),完成计数到齐才 ready;测冷缓存看资源并发窗口,单请求 RTT 不是模块链成本
- BUG-231(批230):b231 先往 #interviewMain 写 `.zf-b231-loading` 占位并隐藏 .position-note;凡「容器有无真实落笔」判据(b133 `function mainBlank(`)必须先把占位块剔除再判,否则占位挡死保底重放、体验修复变 BUG-214 回退;b231 `function realContent(` 同规则
- BUG-225(批137):datetime-local 原值直传→东八区墙钟存成 UTC;m7LocalToUtcIso(墙钟→toISOString)+编辑先差量;mod-project fmtLocalDay 替换 slice(0,10)(纯 date 列仍 fmtDay);存量 SQL42 校正(config sql42_* 键)
- 导入:改写 p_plan 只能包 SB.rpc(fn_apply_import);rebuildPlan 重算 newPending,回填按文本匹配;tags 仅 array 覆盖;targetId 须已存在 uuid;夹具正文用 `[原大纲]` 字段行;U.extLoad 有 !force 早退→refresh 前置 extLoad(true)(b112)

项目详情(b139/b142/b144 族):

- BUG-226~229(批139):①深链回落→boot 链外幂等重放 openDetail,id 用 init 捕获(performance entry)/M6.view 兜底;②空态残留须连 st.detail 置空(只摘 DOM 会被重注入);③横幅 deleted_at 优先;④关联下拉滤 deleted_at
- BUG-226 路径C(批142):popstate 先 fire、hashchange e.newURL 存深链原值→replayPopDeep;反复 back 弹跳但终态正确
- BUG-240(批234,2026-12-14)关联解除 400:relations 里「项目关联」两种行形态——① `subject_type='project' / to_type='node'`(from_node=项目id,fn_project_link_node 建);② `subject_type='interview_question' / to_type='project'`(from_node=面试问题id,fn_relation_create_to_project 建)。`fn_project_link_remove` 只认①,对②报 P0001「项目关联不存在：<id>」→ 问题页「解除」与项目详情「被引用的面试问题-移除」双双失败(项目→节点移除 200 正常)。修法双侧:a) 前端 api.js `projectLinkRemove` 首调原 RPC、仅 P0001「项目关联不存在」回落 `fn_relation_delete`(同表同 id、同一 relation_delete 留痕,计数随删行归零;401/403/PGRST202 原样抛出,不吞),锚 `function isProjectLinkMissing(`;b) SQL #44(草稿,见批234 交付评论待总调度执行)=原函数改名 `fn_project_link_remove_nodeonly`+新建同名 dispatcher 按 subject_type/to_type 分流,原体零改写、可回滚,schema 4.25→4.26(前置 #43)。复测锚:问题页「★ 项目关联-解除」与项目详情「被引用的面试问题-移除」两条路径各自 200+计数即时归零
- BUG-236(批142):双横幅竞态→删除态分支先去重:保留 #zfM6xArchiveBanner(按 id 自检会循环重建),摘 #zfB139DeletedBanner
- BUG-237(批144):onGesture 加 isTrusted 闸;boot 深链取 performance entry 初始 URL(实时 hash 已被推成 #lock)
- BUG-221/234 picker 穿透误关:date input pointerdown 挂起守卫,解除=外侧 click 派发完成后;b134x 挡不住更早捕获→mod-project 文件内接;非 M6 弹窗在 mod-core(U.pickerBackdropGuard)
- BUG-233(批142):openMoveConfirm 一律三态置灰(预览+#zfB91MoveGate 横幅+确认/取消);doMove 失败分三支(isAuthErr 不关窗/isMissingRpc 就地置灰/其余关窗);改内部态必须 publishState
- openForm 预填依赖 loadDetail 完成(批134):`openForm(id)` 只从 `M6.detail.project`(id 相符时)或 `M6.rows` 取行,脚本直调 openForm 若早于 loadDetail 落地→p=null→表单按空对象预填,一次编辑看似被吞(提交后字段仍原值);真实 UI 路径编辑按钮在详情渲染后才出现、界面不可触发,非缺陷但属时序已知坑——改表单预填逻辑须在 loadDetail 之后取 detail(id 不符时勿依赖 M6.detail)。锚:`mod-project.js` openForm / loadDetail

关联枢纽/删除(b236 族,批236):

- 枢纽六类型组取数口径=current.nodeId 出边+第 6 组入边(ARCH-13);「假空态」根源是口径不显性而非数据缺失→修复=显性化(指示条+切换+空组入边提示),勿改取数口径本身
- it14 `editing`/app.js `GROUP_OF` 都是闭包量:前者靠 [data-zf-rel-edit] 点击捕获(lastEditRelId)供弹窗脚删除;后者写死复制进新模块,改分组须两处同步
- 删除类二次确认统一走 ZM.u.openModal(冻结页 window.ZF_UI.openModal 只开既有弹层无返回,不能用);「关联不存在」P0001 按「已删+刷新」收口,不是失败
- 删除后必须关一并开着的编辑弹窗(#zfRelEditModal hidden)并 refresh,否则旧行残留可再点已删关联
- BUG-245(批246)入口B 遮挡回归:编辑弹窗(it14 `#zfRelEditModal`,.modal-backdrop z:100)开着时,U.openModal 二次确认弹窗(.zfmod-backdrop z:80)整体被压盖——确认/取消按钮「DOM 里有但点击全落遮罩」,elementFromPoint 命中 .modal-backdrop、fn_relation_delete 永不发出、两弹窗都不关。修=mod-core `U.openModal` 开窗即按「在场可见浮层(.zfmod-backdrop/.modal-backdrop,[hidden] 排除)computed z-index 最大值+1」内联提层(锚:`U.openModal = function` 内 `var zTop`),后开永远压先开;无更高层在场不设内联(基线 z:80 与侧栏 z:60 压盖/BUG-208 残留语义零变化),toast z:150 恒在顶不参与。选型理由:机制级一处收口,所有「确认弹窗叠在冻结弹窗上」的同类死胡同(未来任何入口B式流程)一并修好,无②案的「取消后状态还原」复杂度;影响面=仅「开窗时恰有更高层在场」的既有坏场景变好,单抽屉场景字节不动。回归锚:`tools/smoke_b246.cjs`(19 断言:入口B z>100+elementFromPoint 命中自身+真实坐标取消/删除全链路+入口A 基线 z:80+双抽屉 101/独奏 80+零异常);红控 `SMOKE_DIST=<修复前基线>` 10 红字面复现 QA 探针。坑:批236 冒烟用 `elementHandle.click()` 但未断言取消路径结果——按钮被遮盖时点击落遮罩、断言不设「关没关」就漏检(本批冒烟全部先量 computed display/rect/elementFromPoint 再 `p.mouse.click(cx,cy)` 真实坐标点,行为断言「弹窗关没关/RPC 发没发」定红绿)

流水扩窗(b205 族):

- 加载器全局名 window.ZF_MOD 非 ZM;ZM.api.D 是数据对象:`(ZM.api && ZM.api.D) || null`
- 续接起点=DOM 实测原生行数非固定帽;翻页后必须主动调 ZF_EV.paintFlow()/ZF_B75.paintAll() 否则计数停旧窗
- 首屏竞态(批205r):「数据未就绪」≠「已到底」→baseReady() 前置 atEnd、initCount 基窗首次非空才落定、未就绪显「流水加载中…」
- 注入 CSS 禁 :not() 后代选择器(批205s)→「默认 none+带类祖先正向命中」;可见性先量 getComputedStyle+rect 再真实 click(evaluate click 对 display:none 照点)
- 空库判据:baseLoaded()=D().stats!=null 或 b75 events 是数组;sig 含 baseLoaded() 否则幂等早退;observer 补 attributes+attributeFilter:['class']
- Pages「built」≠产物完整(批205s 事故):产物可截断(etag 后缀 -0)→白屏;重触发只能空提交(PAT 403)。部署核验清单(每次必跑):①app/*.js+index.html content-length 与仓库 stat 相等;②五关键文件 sha256 一致;③干净重载 ZF_MOD.ready+ZF_*≥10+解锁+零异常;④不过→空提交重触发

快照治理(b103 族,批217):

- ZM.api.current 是对象不是函数(app.js 装配 `current: current`,当函数调用 TypeError 被 try/catch 静默吞掉→自动打标这类依赖会无声失效);取模块上下文还须防 stale:current.moduleId 离开模块页不清空→moduleCtxId() 双重闸(值非空 + #page-module/#page-knowledge 带 active 类)
- fn_version_list 无 total 字段(批217 产库实测:返回 {count,items,module},count=当页条数;versions/v_versions 直读 401)→库内全量前端不可得,凡需「库内总数」一律走静态口径文案,别发明取数路径
- BUG-219 定性:fn_version_list 50 条窗口工件非裁剪——新增手动把最旧自动挤出窗口(全部恒 50、自动减 1),库内无删除路径;#zfB103Win 满窗挂「本窗口仅显示库内最近 50 条…」防再误判
- BUG-220 存量根因:api.js createVersion 硬编码 p_kind:'manual',「自动快照（导入后）」24 行 kind 误落 manual→kindOf() 显示归一+wrapCreateVersion 写侧纠偏(label 命中改走 API.call p_kind:'auto'),不动存量数据
- BUG-217 口径:pre-delete 快照计入「全部」但无 chip 承载→chips 五枚(全部/手动/自动/里程碑/其他),pre-delete 归「其他」;对账口径=全部=手动+自动+里程碑+其他
- BUG-194(批217 收口):排序事件连记(sortIndex 连写)只在 it18 paintFeed 去重,快照页流水两视图裸显重复→b75 paintAll/b205 universeAll 统一显示侧去重(同对象 object_id+相邻 ±10s+changed 仅 sortIndex 连记,保留首条;不改库、不改事件源);计数与操作条随去重口径(uniCount)
- BUG-239(批235,2026-12-14)窗口挤出计数:根因不是「并列秒 tie 组跨界」,而是 fn_version_list 旧实现(≤schema 4.24)边界不是 `limit N`,而是「offset greatest(p_limit-2,0) 那一行的 created_at >= 谓词 + 排序只有 created_at desc、无 id 次序键」→ 恒回 p_limit-1 条(产库实测 50→49、51→50、52→51、100→99、500→273,缺的总是第 L 行;L=1/2 例外)。满窗(50)新增 1 条时新旧窗口同为 50、旧函数各少 1 行→实际挤掉 2 条旧行(1 条 auto 被新 manual 顶替 + off-by-one 再挤 1 条)=「全部 50→49、自动 45→43」。**并列秒不是根因**:当前 273 行无完全相同 created_at 组,QA 看到的「同秒 5 行」微秒不同(22:15:27.579996/.599904 等)
- BUG-239 修法双侧:a) SQL #43(草稿,见批235 交付评论待总调度执行)=`order by created_at desc, id desc limit greatest(coalesce(p_limit,50),1)`,重新 create or replace 并保留 tombstone 过滤(fn_version_retention_get total274/active273,列表必须仍回 273,别把软删行放回);b) api.js `versions()` 改取 `p_limit=n+1` 再本地 `slice(0,n)`——旧实现恰好补齐 n 条、新实现多取 1 条同样截成 n 条,迁移期即修;c) b103 chips 四类外一律归「其他」(全部=分项和恒成立)、renderWinHint 用 fn_version_retention_get 的 active 与 loaded 比较判窗口态(不再只看 loaded>=50),off-by-one 态也不退回「共 49 条」;模块筛选(b74 state.snapFilter 非空)不参与 active 判定(active 是全库口径)
- BUG-239 回归锚点:`tests/smoke/snapshot_window_count_check.cjs`(原 bug239.cjs;零配置、只读;合成 50 张卡断言「全部50/手动2/自动44/其他4」与口径提示在场;含 off-by-one 49 条态断言);线上复测=满窗保存 1 条手动快照→刷新→chips 对账(基线 50=手动1+自动45+里程碑0+其他4,新增后 50=手动2+自动44+其他4)
- BUG-241(批242,2026-12-14)墓碑占窗口位:旧 fn_version_list(≤schema 4.24)先按 p_limit 取行、再排除软删墓碑,墓碑白占窗口位→窗口恒为 N-墓碑数。产库实测(2026-12-14 tombstoned=4):p_limit 50→46、51→47、52→48、54→50、60→56,即恒少 t 条(此处窗内落 3 条,t=4 的第 4 条在窗外);前端批235 的固定 `n+1` 只能抵消 1 条→快照页 50 条窗实显 47,而 #zfB103Win 仍写「最近 50 条」。**修法(仅前端,零 SQL)**:api.js `versions()` 先探 `fn_version_retention_get.tombstoned`(t),取 `p_limit=n+1+t` 再 `slice(0,n)`——旧函数 raw=p_limit-1 剔窗内 k(≤t) 条 ⇒ n+1+t-1-k ≥ n(k=t 时恰好 n);SQL #43 新函数先剔墓碑再 limit ⇒ min(p_limit,active) ≥ n,放大不过冲。retention 缺失(PGRST202/401/网络失败)退 t=0 ⇒ 等价 BUG-239 的 n+1 兜底,不回归
- BUG-241 口径边界:a) 未删除场景(t=0)窗口仍恒 50、renderWinHint 判窗口的既有口径(BUG-219/239:loaded>=WIN_CAP 或 active>loaded)一字未改;b) `fn_version_retention_get` 只作「取数放大系数」,不参与计数/筛选;c) 模块筛选(b74 `state.snapFilter`)传 p_module 时同样放大——全库 t ≥ 该模块局部墓碑数,over-fetch 被 slice 吃掉,不会少取;d) 数据页 `#versionList` 的「共 N 条」仍取 fn_stats.versions(=total,含墓碑),与 active 差 t 条属既有口径(批122),不在本批范围
- BUG-241 回归锚点:`tests/api_versions.test.cjs`(零网络零浏览器,桩化 SB.rpc:墓碑4/0、新函数、缺 #35、活跃不足、并发合并、n 上限 7 例)+ `tests/smoke/snapshot_window_tombstone_check.cjs`(原 bug241.cjs;线上只读:实测 p_limit=50+1+t、窗口 50 张、chips 对账、口径提示无矛盾、新函数/未删除/缺 #35 三态页内仿真);红绿对照:`API_SRC_PATH=<修复前 api.js> node tests/api_versions.test.cjs` 时 U1 回 46、U6 probes=0
- BUG-239 冒烟口径(批235 实测):`ZF_MOD.ready` 在解锁后仍处于模块注入期,单点采样会误判「未就绪」——断言须用限定等待(现为 60s);线上复测时点(2026-12-14)产库 fn_version_retention_get active=274/total=275/tombstoned=1,窗口 50 条=手动4/自动42/其他4(原始 kind 手动15/自动31/pre-delete4,经 BUG-220 归口),即旧 SQL 未执行前后前端 api.versions(50) 经 p_limit=51 仍回满 50;SQL #43 执行后 p_limit 直接回 N 条,chips 数字不变
- BUG-242(批244,2026-12-14,严重)快照按钮首次保存后卡死:根因=**复位命中错元素**,不是批235 回归(blame 到浅克隆最早提交 批次86 2026-12-12 即存在)。`[data-save-snapshot]` 文档序三颗(① `#page-module` 模块页「存快照」② `#page-knowledge` 节点页「存快照」③ `#page-snapshots` 快照页「保存进度快照」),三颗共用 app.js `function zoSaveSnapshot(`;旧复位 `q('[data-save-snapshot]')` 只解析到文档序第一颗(①),点 ②/③ 时被点击那颗永停 `disabled=true`+`aria-busy="true"`(`.btn:disabled`→opacity .45),disabled 又吞掉后续 click(`el.click()` 无事件)→「存不了第二份且无任何提示」;`zoBusy.snap` 若同时未释放则复点静默 return。**不是** pending 队列门控(v_events?object_type=eq.pending 轮询只是 render 频次旁证,首载 9 条时按钮可用)、不是 localStorage 持久标志、不是批235 wrapCreateVersion/versions 的 await 挂起(桩化实测复位链 1.48s 即收尾)。修法:① `function snapBusySet(` 以「本次点击 el ∪ 全部同选择器按钮」批量置/复位,不再靠文档序猜;② `finish()` 幂等,成功/失败/抛错/超时四分支必复位一次(落库即复位,不把 loadAll/renderAll 时长计入 busy);③ 30s 写超时兜底复位并 toast「可能已落库,请刷新确认;按钮已恢复可重试」,busy 期 `title`+复点 toast 给出原因(用户规则:不可用无提示即缺陷)
- BUG-242 回归锚点:`tests/interactive/snapshot_save_button_check.cjs`(原 bug242.cjs;线上;桩化 createVersion 零写入覆盖 成功/连点/失败/挂起 四分支 + 三入口逐一复位,末尾一次真实写入验「toast 版本号 = D.versions 首条 id」;红控 `B242_STOP_AFTER=4` 打到修复前代码应 2/3/4 判红);复测指引:快照页点「保存进度快照」→ 观察三颗按钮 ≤0.5s 全 busy、≤6s 全复位→再点一次仍受理→刷新后 chips 对账(手动 +1)
- BUG-244(批250,2026-12-14,轻微)M6/M7 问题页「关联知识节点与项目」分区口径不一致:根因=mod-project `function wrapIvRelations(` 把 v_interview_relations 项目端点行(node_id 空、project_id 非空)分流进 M6.qRels 自渲染、M7 只收节点行,而 app.js `m7PaintQuestion` 分区标题徽章与空态判据只看收到的 rels.length——已挂 1 条项目关联时标题仍「0 条」、空态仍「还没关联知识节点或项目」,计数与文案口径互相矛盾(批235 QA 复验任务 7718986155428973508 二次质检官实测)。修法(任务书默认方案,数据源无需拆分——分流点本就持有全量行):① 分流时同步留存节点行 `M6.qNodeRels[qid]`;② `function m6QGroupPaint(` 在 #zfM6QGroup 幂等早退**之前**同拍重打:标题徽章=节点行+项目行、空态仅在两类全零时保留原文案、仅挂项目时改述「暂无知识节点关联…已挂 N 个项目关联(见下方 ★ 项目关联)」——M7 整块重写 #zoIvQWrap 会连本模块补注一起抹掉,靠 openQuestion 包装四拍(0/300/900/2000ms)/observer/1.5s 轮询重入,每次重打(幂等)。边界:纯节点/混合/双零文案不变,仅挂项目时空态引导「补挂知识节点」
- BUG-244 回归锚点:`tools/smoke_b250.cjs` T1/T2/T3(本地桩;1 项目 0 节点→徽章「1 条」+改述空态+分组「1 个项目」、2 节点 1 项目→「3 条」无空态、双零不变量);红控 dist_before(修复前 ff73889 基线)T1×2/T2/T0a/T0b 六红字面复现;复测指引:问题页仅挂 1 条项目关联→标题徽章「1 条」、空态改述、★ 项目关联分组「1 个项目」三处口径一致
- BUG-247(批250,2026-12-14,轻微)M5 快照页删除瞬时口径:根因=mod-b103 `function doDelete(` RPC 成功后「就地摘卡」是同步 DOM 摘除,但类型 chips(#zfB103Bar)与窗口口径提示(#zfB103Win)只在 decorate()(A().refresh() 整刷后)重算——摘卡到重绘完成之间「实显卡片 49 / chips 全部 50 / 提示仍写 50」三者差 1(批243 复验任务 7719010835913247753 检查点2 两次实测),刷新后自愈。修法(展示层小改、零数据风险):摘卡后同拍 `applyKindFilter()`(按 DOM 卡片实数重计 chips 并重写 state.winLoaded→renderWinHint 同步)+缓存规则 `state.rule.active` 乐观 -1(不递减则满窗删除后 renderWinHint 仍按旧 active 判窗口写 50;afterWrite→refreshRule() 真值随后覆盖)。坑:旧版在摘卡 ~60ms 后还有一条 MutationObserver→decorateSoon 去抖重算路径,固定等待采样会落在其之后失去红控区分性——判据须用页面内 MutationObserver 微任务探针,在摘卡同步块(含修复版同拍重算)之后的微任务检查点、60ms 去抖 decorate 之前捕获,时序才确定
- BUG-247 回归锚点:`tools/smoke_b250.cjs` T5/T6/T6b/T7/T8(本地桩;50 张满窗删除 1 张,T6 探针实测 t+25ms 断言卡片/chips/提示三者同拍 49);红控 dist_before T6 字面复现 QA 现象(cards=49/chips 全部 50/提示写 50)且 T6b/T7 两侧绿(旧版去抖与整刷后亦收敛,不变量);复测指引:满窗快照页删除 1 条→不等刷新立看三处(卡片数=chips「全部 N」=提示「共 N 条」)一致
- BUG-253(批260,2026-12-14,高优)全局搜索「首搜零结果、清空重搜才出」:根因双因子——①**IME 组词竞态**:app.js document 捕获相位 handler 对 #commandInput 逐键 renderCommand(无去抖),拼音组词中间态(z→zh→zhi,isComposing=true)也被逐键发出 fn_search,中间态词零命中;②**应答时序竞态**:无请求序号守卫,慢的旧词 RPC 应答晚到覆盖新词结果(renderCommand 失败路径任何异常都画「没有匹配结果」),之后无事件再重绘→永久卡在旧词零结果(暮暮截图:输入框已上屏「指标」、结果标签仍「搜索「zhi」没有匹配结果」,即双因子叠加的字面证据)。修法(mod-b260,零 SQL):window 捕获相位 isComposing 守卫先于 document 捕获 handler 拦截 + search/ivSearch 分桶序号 + 旧应答 never-settling(`new Promise(function(){})`,调用方 .then/.catch 永不触发)。与 BUG-250/251(批256,loadAll 启动就绪)口径:fn_search/fn_interview_search 是服务端 RPC 不读本地 D 缓存,「数据未就绪」假说排除,两批同域不同机制互不冲突
- BUG-253 回归锚点:`tools/smoke_b260.cjs` 15 断言(本地桩;T1 IME 组词零 RPC/上屏一次 RPC命中、T2 旧慢新快应答不被覆盖、T3 失败诚实报错 data-zf-b260-err、T4 ivSearch 链旧词命中不并入、T5 清空重搜×3 稳定);红控 dist_b260_pre(d2a6193)9 红:T1 字面复现「搜索「zhi」」标签+零行、T2 覆盖回旧词「指」1 行、T3 旧版把失败画成「没有匹配结果」、T4 旧面试问答混入 3 行;复测指引:冷启动(禁缓存)命令面板 Ctrl+K 直接拼音输「指标」→首搜即命中(无需清空重搜);期间切碎词再输新词,结果标签与输入框终值一致;探针 ZF_B260.probe()={guardOn,searchWrapped,ivWrapped,seq,reqTermPage}
- BUG-250/251(批256,2026-12-14,一般+建议级)快照页加载期空态口径:根因=boot() await 链(schema→loadAll)未走完前页面只有 index.html 冻结静态——renderSnapshots 对初始空 D.versions 渲染「尚无快照」、分布数字由初始 null 的 D.stats 填「—」、b103 chips 按卡片实数计全「0」,三者皆把「数据未到位」表达成「库为空」;4.6~6.4s 启动空窗(BUG-250,批246 QA 六轮实测 0/6 复现「14s 仍空」,属预存在首屏直载延迟)内尤其误导(BUG-251)。修法(mod-b256,纯展示层):见模块行三处占位;就绪判据 D.stats!=null 同 b205 baseLoaded(D.stats 初始 null、loadAll 同一 Promise.all 完成才赋值,「就绪窗口」判据先问「窗口就绪了吗」教训沿用);CSS 显隐一律「默认态+带类祖先正向命中」,:not() 只落叶子目标(批205s 反写教训沿用)。边界:refresh() 期间 D.stats 非空不误回加载态;冷缓存模块链下载前的极早期窗口仍冻结静态(与 b231 同边界);loadAll 失败停「正在加载快照…」不谎称空库
- BUG-271(批292,2026-12-15,一般)openNode 慢网就绪守卫:根因/修法/红控详见「批次292 新增锚」。要点=var D 字面量缺 active/modulesActive 两键(只在 loadAll 内赋值),有会话启动窗(慢网 4-6s,不落锁页面已可交互)内经命令面板/任一 openNode 入口点节点,renderKnowledge→moduleNodes 即 `D.active.filter` 对 undefined 抛 TypeError——QA 归因「模块脚本未下载完成」是相关性非因果,真窗口是数据未就绪。修法双层=字面量补两空键(t=0 兜住)+mod-b271 就绪守卫(排队+自动重放,就绪判据 D.modules/D.nodes 非空数组)。回归锚点 `tools/smoke_b292.cjs`
- BUG-272(批292,2026-12-15,建议)ZF_API.blockTrash 命名误导:实为 v_block_trash 只读列表(参数被忽略),真实删除是 blockDelete()→fn_block_delete;改名 blockTrashList+旧名 @deprecated 别名,app.js 调用点同步(仓库内实调仅 zoBlockTrashRender 一处)。回归锚点 `tools/smoke_b292.cjs` T8/T9
- BUG-250/251 回归锚点:`tools/smoke_b256.cjs`(本地桩;fn_version_list 延迟 4s 拉开加载窗,9 断言:T1 占位可见且无原生空态/T2 chips visibility:hidden+条尾「快照加载中」/T3 分布数字 hidden/T4 收敛后卡片 3+chips 全部 3+分布数字非「—」/T5 真·空库恢复原生空态/T6 零 JS 异常);红控 dist_before(修复前 d2a6193 基线)5 红——T1「尚无快照 保存进度快照后…可见」/T2 chip「全部 0」visible/T3「—」visible 字面复现 QA 现象+T0a/T0b 源码锚缺失,全程无中断;复测指引:整页 reload 快照页→加载窗内列表「正在加载快照…」/chips 排隐藏+「快照加载中…」/分布「加载中…」(无「尚无快照/0/—」误导态)→到位后卡片/chips 计数/分布正常

- BUG-061(批234)定性:fn_interview_search 返回 jsonb 对象 {items:[…],total,limit,offset},旧码按 iv.length 判空 → 合并分支永不进入 → 搜索「面试问答」桶只剩 fn_search 的问答命中、面试问题行不渲染、跳转载体不成立;修=按 iv.items 判定并映射,摘要取 qitem.snippet(RPC 无 answer 字段,旧码取 answer 恒空)
- BUG-208(批234)定性:index.html 冻结页的 [data-route] 委托与 popstate 走的是裸 navigate(绕过 window.ZF_UI.navigate),closeModals() 只隐藏 .modal-backdrop,动态弹窗(.zfmod-backdrop)永远留在 DOM → 导航后抽屉遮罩残留(z-index 80 压住侧边栏 z-index 60,坐标点侧边栏只会命中遮罩);修=mod-b112 双层侦测(层1 捕获阶段点击 [data-route] 后 setTimeout 比对 page/hash;层2 .page 的 active 翻转观察,覆盖 popstate/hashchange/地址栏跳转)→ 导航即清零动态抽屉
- BUG-194(批234)定性:排序事件去重只与「上一条已保留行」比较,同 object_id 的重复排序事件一旦被别的对象的行隔开就漏过去重(验收口径=同 object_id ±10s 只显首条,不要求相邻);修=b75/b205/it18 三处统一改为按 object_id 维护锚点 lastKept,锚点与当前行同对象、时间差 ≤10s、双方 changed 仅 sortIndex 时丢弃当前行;计数随去重口径(probe.uniCount)
- BUG-061/208/194 回归锚点(批234):tools/smoke_b234.cjs(11 断言=源码锚点齐备/index.html 冻结基线/面试问答桶计数=2/面试问题行渲染/深链 #interviews/q/<id>/抽屉零残留×2(键盘导航+popstate)/全部事件 5→3 行/probe fullCount=5 uniCount=3/零 JS 异常);红控=修复前基线 /tmp/dist_b234_pre 8 红 3 绿(区分三缺陷),修复树 11 全绿×2 轮

## 9. 工程实践：一次通过率纪律

1. 小批次:一个 run 只装一组同源改动+一次冒烟+一次部署;撞上限只能断点续跑
2. 开工先取证:先验证任务书前提(产库状态、目标文件是否存在),凭记忆等于埋雷
3. 文档预习:先读本手册+数据字典再动手,别在 app.js 里翻函数
4. 探测降级:RPC 不存在就走降级并明示,不报错、不伪造可用;SQL 未执行不阻塞前端交付
5. 证据驱动:每条修复带「操作→观察→结果」三段证据+远端 HEAD 指纹;复验不过不标 done
6. SQL 版本链:schema_version 守卫+按版本链排序执行,单事务内可安全回滚
7. 测试夹具:夹具自声明前缀+测前测后基线对账;夹具残留不当真 bug 去修
8. 派单自带验收标准:每批写清「怎样算修好」,开发不猜、QA 不吵
9. 包装未挂载≠缺陷(b136/BUG-238 回归实测 TR-808,2026-12-14 CP2):mod-m6 `function wrapProjectUpsert(` 仅 init 调一次,`ZF_API.projectUpsert` 未就绪即静默 return(探针 `API.projectUpsert.__zfM6x` 恒 false),本加载周期不再补挂;实际拦截由 mod-project `function submitForm(` 原生闸独立完成(与表单同生同灭、缺日期即拦、零 RPC,行为无损)。故链完成后包装未挂载≠缺陷,先确认原生闸在位再判;印证批135「原生闸为主、包装为兜底」
10. 计数口径对账(批217/BUG-217/204/219):分类 chips 必须「分项相加=总数」、筛选后计数必须随筛选;「条数变少」先查窗口/分页工件(fn_version_list 50 条窗,新增挤最旧)再定性删除——库内无删除路径时一律按显示口径补提示,不造「裁剪」结论
11. 存量名实不符(批217/BUG-220):写侧硬编码与 label 语义脱节时,修=显示归一(读侧 kindOf)+写侧纠偏(包装拦 label),不回刷存量数据
12. 宿主装配形态以源码为准(批217):ZM.api.current 是对象非函数、API.versions() 被 list() 剥 total——调宿主 API 前先读装配段(app.js ZM.api 组装/api.js 尾部暴露),形态猜错会被 try/catch 静默吞掉,功能无声失效
13. 共享容器写占位须自带可剔除标记(批230/BUG-231):加载占位落在别人也会判空的容器时,唯一 class + 判据侧先剔除;否则占位=假落笔,保底链路被挡死、修体验反成功能回退
14. 同一入口承载多口径数据行必须按「行形态」分测(批234/BUG-240):解除/更新类入口只验一侧(如项目→节点)就交卷,另一侧(问题→项目)仍 400;relations 用 subject_type+to_type 区分端点语义,读写两侧口径都要对齐才叫修好
15. 窗口条数先查墓碑占位(批242/BUG-241):凡「列表恒少几条」,先按 `fn_version_retention_get` 的 `tombstoned` 算窗口(N-墓碑数)再判裁剪;取数侧放大 `p_limit=n+1+t` 后必须本地 `slice(0,n)`,放大系数只影响「取多少」、绝不影响「显多少」;放大探针失败一律退 n+1,别让降级路径把已修的 off-by-one 又退回页面
16. busy 态复位按「本次操作对象」定位、别按选择器猜(批244/BUG-242):同一处理器被多处复用(快照按钮 3 个入口)时,`q('选择器')` 只回文档序第一个——复位错元素=被点那颗永停 disabled+aria-busy,而 disabled 会吞掉后续 click,用户既不能重试也拿不到提示。规矩三条:a) 记录本次 `el` 并「el ∪ 同选择器全部」批量复位;b) 复位收敛到幂等 `finish()`,成功/失败/抛错/超时四分支都必调一次,且写成功即复位(不把 loadAll/renderAll 耗时算进 busy);c) 加写超时兜底并给可见原因与重试路径。自查:「不可用」必须同时回答「为什么不可用、怎么恢复」,否则一律按缺陷记(异步态未复位无提示=Bug 模式)
17. modal 层级管理规范(批246/BUG-245):两类弹窗并存——冻结页 `.modal-backdrop`(CSS z:100,index.html)+动态 `U.openModal` 抽屉 `.zfmod-backdrop`(CSS 基线 z:80,mod-core)。新开浮层一律走 mod-core 提层机制(开窗即按在场可见浮层最大 z+1 内联),**严禁再手写 z-index 硬压或靠「先开的总在顶」假设**;同理「确认弹窗叠在编辑弹窗上」这类流程,别用「先把下层弹窗 hidden 再恢复」自造状态机(取消还原/异常路径必漏)。自查三连:①新浮层 computed z 是否高于其下所有可见层;②elementFromPoint(按钮中心) 命中按钮自身而非任何 backdrop;③真实坐标点击后行为断言「该关的关没关、该发的 RPC 发没发」——`elementHandle.click()`/`evaluate el.click()` 对被遮盖元素照点不误,不可作唯一证据(批236 因此漏检 BUG-245)

18. 启动窗状态刷新不得连带关闭用户已显式打开的面板（批284/BUG-261）：启动链（boot/loadAll/模块链）收尾的程序化导航或整刷，若路径上有一刀切的 `closeModals()`/显隐重置，会把用户在收敛完成前 Ctrl+K/按钮打开的面板连带关闭——瞬现即收、稳定后自愈，极具欺骗性（手动复测稍慢就漏）。自查三连：①启动链上凡有自动 `navigate`/整刷，逐一问「此刻用户可能已经打开什么」；②修=程序化导航前后快照/恢复在场可见 `.modal-backdrop`（+焦点还原），**不许**改一刀切本体或给面板加「启动窗内禁止打开」；③回归必须确定性复现窗口——延迟一路 loadAll 依赖构造启动窗、窗内真实键鼠开面板、断言导航前后 hidden 采样恒 false，并跑修复前基线红控字面复现「nav 后 hidden=true」（本批 T1b：dde41eb 基线 30 次采样全 1）
19. 「打标/守卫/纠偏」类逻辑不得寄生在链中位模块（批244/BUG-246 回退，2026-12-14）：判据是「用户动作会不会早于该模块执行」。全站交互都可能在模块链完成前发生（冷缓存 40–105s），把归属打标、kind 纠偏这类**每次写都必过的横切逻辑**放进 ZF_MOD_FILES 中位模块（本例 b103 第 38 位），就等于给它开一个数十秒的静默失效窗口——症状极具欺骗性：主 RPC 200、id 正常返回、界面无报错，只是**少发一条附属 RPC**（`fn_version_scope` 零请求、列值为 null）。规矩：a) 横切写侧逻辑落在 index.html 静态引入层（api.js 的 `createVersion` 级）或 core，落在模块里的只能是纯 UI 增强/兜底；b) 迁移后必须留**双向判定**——新层打标 + 老包装见标记即跳过（`__zfScope` → `__zfb103`，否则双打），并给探针（`ZF_B103_SCOPE`）说明当期走哪条；c) 回归用例必须能**确定性复现窗口**（`tests/smoke/snapshot_scope_mock_check.cjs`（原 bug246.cjs）用 b103 回 404 模拟未装载），并跑修复前基线做红控——只在「链已完成」的页面上点一次就判通过，是本缺陷两次漏检的根因；d) 反向用例（非模块页 + moduleId 滞留 → 零 scope）与正向用例同权重，修归属必带防误标。

20. 弹层内动作按钮先验「可达性」、再验「功能」（批301 复测 TR-776，2026-12-15）：确认/提交类按钮常落在弹层滚动区之外，或被顶栏、backdrop 压住；`elementHandle.click()` / `evaluate el.click()` 对不可见或被遮挡元素照点不误，于是一份「点不动」的报告很容易被直接判成功能缺陷（批301 复测 TR-776 的真实失败原因就是确认按钮未滚入可视区，滚动到位后 `elementFromPoint` 命中 `button.btn.btn-sm.zf80-danger` 本体、批量解绑全链路 200，非功能缺陷）。自查按序四步：①先 `scrollIntoView({block:'center'})` 把目标居中；②量计算样式与渲染盒（visibility / display / opacity / 尺寸非 0）；③`elementFromPoint(按钮中心)` 必须命中按钮自身，而非任何 `backdrop` 或顶栏；④最后才按真实坐标点击，并断言「该关的关没关、该发的 RPC 发没发」。顺序不可倒：**先命中校验、后判缺陷**（与第 17 条自查三连②同源，本条补的是「按钮在弹层内滚动区外」这一具体形态）
21. 切节点必须对账「DOM 区块数 = 数据条数」（批301 候选缺陷，批302 复核中）：切换 nodeId 后若只重渲标题、不清区块容器，上一节点的 `data-block-id` 区块与「属性（N）」小节就会残留到下一节点，伪造出「无属性节点带属性」的假象（批301 观察：数据上「缺陷分类与追溯」仅 1 个块、全部无 `extra`，页面标题已切对，但 DOM 仍留 2 个 `data-block-id` 区块与上一节点的「属性（2）」小节；因未做「刷新后经左侧树真实点选」复核，未据此判 FAIL）。纪律：凡「切 nodeId → 重渲」的入口，渲染后必须断言 DOM 区块数 === `D.blocks[nodeId]` 条数、属性小节条数 === 该块 `extra` 键数；不等即判渲染残留，不许拿「看起来对」当证据
22. 提示条数按「去重后的键数」计、不按输入行数计（批301 附带低危观察）：属性/标签保存 toast 的「已保存（N 条）」若取自输入行数，就会与实际写入量脱钩——批301 实测「输入框预填 + 追加」成 3 行（含重复键）时，toast 报「已保存（3 条）」而库内 `extra` 只有 2 个键。自查：①计数口径固定为「去重后键集合大小」，行数只用于输入校验提示；②重复键要可见地归并（或明确提示已合并），不许静默吞掉；③同族扩展——凡「批量 N」类提示（勾选数 / 导入条数 / 解绑个数）一律对账「提示数 = 实际生效数」，并把该口径写进测试断言

23. **「跳转按钮 data-toast 占位未接线」**（批311 补录 · 2026-12-16，源自 BUG-273）：需求含跨页跳转的验收项，必须**真实点击并断言「路由/视图已变 + 目标记录定位正确」**；只捕获到一条 `data-toast` 提示即判未通过——占位按钮长得像能点、点完也有反馈，但处理器里根本没有 `navigate` / RPC 调用。案例：M2-F01「查看原资料」按钮，`index.html:1042`（接线链路与两路回退见「批次308 新增锚」BUG-273 条）。自查：①先 `grep` 该按钮是否只有 `data-toast` 而无跳转调用；②点击后断言目标页 `active` + 目标行（`[data-zf-material-open]`）存在；③「库内未记录来源资料」这类诚实空态提示按「未跳转」记，不算通过。

24. **「编辑入口寄生于可缺失区块」**（批311 补录 · 2026-12-16，源自 BUG-274）：编辑按钮若挂在某区块头内、而该区块本身允许不存在（新建空白骨架、导入模板缺行都会没有「我的理解」），按钮渲染盒就是 0×0，主数据态永久不可达。案例：M3-F06 `#editNodeBtn` 与「我的理解」，`index.html:1086`（产库 19 个存活节点中 12 个无该区块，评估依据见「批次308 新增锚」BUG-274 条）。自查：①验收前先确认宿主区块存在，或直接量按钮渲染盒宽高 > 0；②入口应落在结构性位置（节点操作栏），不得只靠「缺区块时的事后救援」；③「缺区块时编辑入口不可达」本身就是候选缺陷模式，别当夹具问题关掉。

25. **「空态专属入口假可用」**（批311 补录 · 2026-12-16，源自 BUG-275）：入口类需求必须在**「有数据」态**验证——只在真空态（列表为空）才渲染的入口，正常数据态下压根不出现，不计为可用入口。案例：M6-F11 反推入口仅在 `M6.rows` 为空时渲染，`mod-project.js:295`；主数据态（rows 非空）下入口数为 0。自查：①同一入口分「有数据 / 空态」两态各断言一次；②只在空态渲染的入口按「未实现」记、不按「已通过」记；③空态文案里出现的入口要标明「仅空态可见」，否则用户会照它去点却没有入口。

26. **「弹层验收只看触发按钮宽高」**（批311 补录 · 2026-12-16，候选 BUG-276）：弹层类验收必须看**弹层自身的显隐翻转**（`hidden` / class / computed display）与**层内首个控件可点**；「触发按钮可见可命中」≠「弹层能打开」。案例：M4-F07「建立关联」按钮 96×32 可见、`elementFromPoint` 也命中本体，但点后 `#relationModal` 不浮出。自查：①点击后断言弹层 `hidden` 由 true 翻 false（或 computed display 由 none 转非 none），只验触发按钮宽高一律不算通过；②层内首个控件先过七·20 的四项判据，再按真实坐标点击；③与七·17（层级规范）串联：新浮层 computed z 必须高于其下所有可见层。

27. **「页面已切、数据未切」静默错位**（批311 补录 · 2026-12-16，候选 BUG-277）：页面级切换（模块→节点）要同时校验「树节点数」与「正文 `data-block-id` 归属」，否则会出现标题已切、树已空、正文还留着上一节点内容的错位页——看着像「新页面没数据」，实为渲染残留。案例：M3-F26③ 切模块后 `tree-node=0`、正文残留 `0201`。自查：①切换后断言树节点计数 > 0 且等于目标模块节点数；②断言正文每个区块的 `data-block-id` 都属于当前 `nodeId`；③本条与七·21（切节点时 DOM 区块数 = 数据条数）并跑：七·21 管「节点→区块」层，本条管「模块→节点」层，两层都要有断言。
28. **「服务端已提交 ≠ 客户端当帧收敛」**（批316 补录 · 2026-12-16，候选 BUG-280/281 核查裁定不属实）：服务端落库（v_events 可见）只证明事务已提交，**响应回程 + 前端成功分支 + 刷新链（extLoad→loadAll→renderAll→render 广播→模块 paint）全部走完之前**，弹窗未关、徽标未换都属合法窗口，不得据此挂「缺关闭/缺重绘」缺陷。自查：①观察「成功后 UI 收敛」必须轮询到收敛或超上限（建议 ≥10s）再判，禁止当帧采样；②判「缺关闭」前先看成功分支 `.then` 首行是否已有 close（mod-b74 applyBookmark 即如此）；③判「缺重绘」先沿 refresh 链确认 render 广播会触发目标 paint（it10 角色徽标即如此，收敛在链尾）。

29. **「计数/摘要的写入门槛 = 数据非空」**（批356 补录 · 2026-12-17，源自 BUG-298）：把「有数据」当成「要不要更新文案」的开关，导致数据归零那一刻恰恰是必须回写文案的时刻——计数条永远停在最后一条数据的值。案例：mod-b355 `function updateCounts(` 用 `if (cnt2 && (S.rows||[]).length)` 当门槛，删掉最后一条云端链接后 `#zfExtCount` 停在「1 个（内置 1 个） · 云端 1 个」，行与 chip 已即时消失、等 12 秒不变、关面板重开也不变，只有整页重载恢复。自查：任何摘要/计数/徽标文案更新先问「数据归零/为空时这条文案该显示什么」，把空态写进断言集；写前比对目标串，避免重复 DOM 写喂出渲染回环。
30. **「按钮解禁 ≠ 不可用文案同步清」**（批356 补录 · 2026-12-17，源自 BUG-299）：状态提示与控件可用态不同源——登录成功后只解禁按钮、保留「登录后可使用…」提示，界面自相矛盾。案例：mod-b355 `function syncAuthHint(` 登录后立即开挂载面板，区块仍显示未登录提示而「挂载到云端清单」已可用（随后创建成功），整页重载后文案才为空。自查：状态翻转时同时校验「控件可用态 + 提示文案」两处；清理提示按**原文精确比对**，避免抹掉真实反馈（已挂载/失败原因等）。

31. **「计数条带纯文本未绑点击」**（批358 补录 · 2026-12-17，源自 BUG-293）：统计/体检条带用 innerHTML 纯文本渲染、零交互绑定，数字看着对但「可点开明细」压根不存在。案例：app.js `zoCov()` 体检条带 7 个分组计数为单个 span 纯文本，线上可交互元素数=0、cursor:auto、真实坐标点击零响应。自查：需求含「点开 / 直达明细」时，验收必须断言条带内可交互元素数 > 0 且真实坐标点击后明细层出现——只验计数数值对不算通过（既往「通过」即此口径偏窄被推翻）。

32. **「卡片固定宽度窄栏溢出」**（批358 补录 · 2026-12-17，源自 BUG-294）：卡片写死 px 宽（`.snapshot-card` 344px），320px 视口出现文档级横向滚动；宽屏侧栏列模板未钳上限也会越设计区间。自查：容器/卡片一律 `max-width:100%` 自适应 + 栅格列模板钳制上限；验收加 320×740 与 1440×900 双视口断言（scrollWidth ≤ clientWidth、栏宽在设计区间内）。

33. **「跳转文案映射缺分支」**（批358 补录 · 2026-12-17，源自 BUG-295）：dest 文案三元链漏新路由类型，命中行落默认值「搜索结果」而真实落点是详情页——功能对、文案误导。案例：app.js 搜索命中 dest 链只覆盖模块/节点页/项目案例/面试复盘/收件箱，`interview-question` 无一命中。自查：新增路由类型时同步补文案映射分支，映射表必须覆盖所有落点页；验收验「文案与落点一致」，不只验落点对。

34. **「默认窗口过小李低频事件被挤出」**（批358 补录 · 2026-12-17，源自 BUG-296）：事件面板默认只拉最近 40 条，低频的状态事件被高频写入/打开事件挤出默认窗口，渲染「共 0 条 · 暂无状态变更记录」——机制健全数据完整，用户却误判「状态变更未记录」。自查：涉及「流水可见性」的默认窗口按事件密度评估（状态事件在全表倒序第 548 位即属此型）；空态文案必须说清口径并内置扩窗入口，不许出现误导性「暂无记录」。

35. **「首渲染与启动探测时序竞态，陈旧预展文案偶发」**（批358 补录 · 2026-12-17，源自 BUG-297）：探测未完成时落预展分支，而预展文案未随事实（如 SQL #30 已落地）更新，用户偶发看到过时文案误以为功能未上线。案例：mod-m6x `injectDeliverableDbSec` 预展分支文案称「需 SQL #30 支持」。自查：探测未完成时渲染「探测中」占位而非预展文案；预展/降级文案按当前 schema_version 事实改写，事实变了文案必须跟着改。

36. **「幂等/防重标记只存本地 → 多端并发双播种」**（批372 补录 · 2026-12-18，源自 BUG-300）：播种类写入的「已播过」标记若只落在 localStorage，只防同一浏览器重播，防不了多台设备/多个浏览器首开各自 POST 一条——线上首日实测同一内置条目出现 2 条重复行，界面只是「多了一条」、没有任何报错。规矩四条：a) **播种类写入的幂等不能只靠本地标记**，必须「服务端幂等 + 启动去重自愈」双保险：服务端侧能加唯一键就加（无唯一键时至少要有可判定的自然键，如 seed 行的 url 匹配）；客户端侧每次 evaluate 都数行，检出 >1 即保留 `created_at` 最早一条、其余逐条删除后重走 evaluate（批359 `mod-b359.js` `function dedupeNow(` 即实例：`SB().remove(TABLE,'id=eq.'+id)` 逐删 → `ZF_B355.reload` → 重走 evaluate；`S.busy` 在途去重，失败 `console.warn` 下轮再试）；b) 本地标记只当「减少无效 POST」的性能优化，**不得当正确性保障**，文档里也不许把「已播种」写成「保证唯一」；c) 播种守卫必须区分「从未加载」与「加载为空」（`ZF_B355.loaded()`：`S.rows !== null`），否则加载中态会被当成空库再播一遍——这是本坑的第二个入口；d) 回归要有**多端注入用例**（同一份数据两路并发首开），断言最终行数 = 1 且自愈过程零异常（批359 `tools/smoke_b359.cjs` T7e 即此断言）；只测「本机重开不重播」不足以覆盖本模式。

37. **「静态原型行 + 启动空窗」双误导**（批372 补录 · 2026-12-18，源自 BUG-303）：`index.html` 里硬编码的演示行（如回收站页 3 条原型数据）在真实数据未到位时照常上屏，与启动空窗（BUG-250/251 族）叠加后，用户看到的是「库里有 3 条回收站记录」这种与库完全不符的事实；数据到位后又突然换成真实行，观感像「记录被删掉了」。规矩：a) **交付前必须移除硬编码演示行**——真实数据优先、加载占位次之，**演示数据一律不留**；确需留样板的，只能放 `data-zf-tpl` 模板行（渲染时排除），不得进入正常行容器；b) 数据就绪前一律渲染「加载中…」占位（对齐 mod-b256 口径：占位 / 慢提示 / 挂起横幅三层，测试侧判据见 `docs/QA_HANDBOOK.md` 速查第 5、10 条），就绪后再让位给真实列表或真实空态；c) 判据：任何列表在「未就绪」态只允许出现加载占位，出现具体条目（尤其条数固定的演示行）= FAIL；d) **空窗族成员已含 BUG-250 / BUG-251，本条把「静态原型行」并入同一族**——查启动空窗问题一律两条同时验：「占位到位了吗」+「有没有演示/编造数据混在里面」，只验前一条会漏掉本条。

38. **「高频事件/MO 链上回调无守卫 → 请求扇出打满连接池」**（批413 补录 · 2026-12-25，源自 BUG-320）：回调挂在 body 级 MutationObserver 的 sync 链上（批410 已证 ~16/s 突变风暴），每次 sync 各发一条并发读，18s 超时窗内堆出请求洪水、打满后端连接池——线上实测 40s 内 **1448 次 GET**，用户侧表象却只是「再读取间歇超时」，极易误判成后端偶发慢查询。规矩：a) **高频事件/MO 链上的回调必须自带守卫，在途合并（busy+want）、TTL 节流、有界退避重试三选至少一**，禁止每次触发各发一条并发请求；b) 批413 四道闸=有界退避重试 + 在途守卫合并 + 文案纠偏 + TTL 节流，修后同窗收敛至 **14 次**；c) debounce 在高频突变下会被反复重置而饿死——批410 的 `debounce(350ms)` 被 ~16/s body mutation 饿住、永不触发，改 **1s throttle**。自查：`grep` 模块内 observer/sync 回调逐一问「1 秒内被触发 10 次会怎样」——答案若不是「最多 1 条在途 + 后续合并」（或明确有 TTL 上界），即按缺陷记。见批次413 锚

39. **「占位写死模式」**（批417 补录 · 2026-12-28，源自 BUG-321）：统计卡/展示位在早期无数据时写死占位值（如总览第三卡 `vals[2]` 字面量 `'0'`，TR-758 时代「无项目数据」的正确期望），数据接入后忘换数据源——数字看着正常、永远停在 0。自查：凡界面展示统计数字，先 `grep` 该处是否还是字符串常量，确认取值来自真实查询。修复锚点：`app/app.js` 新增 `function zoProjectActiveCount()`（活跃口径 `!deleted_at && !archived_at`，与项目页 `paintStats`（`app/mod-project.js:252/256`）同表达式），数据源 `D.projects`（`loadAll` 读 `v_projects` 只读视图，`app/app.js:304` `D.projects = r[11] || []`），总览 `vals[2]` 改调该函数。

40. **「渲染职责重叠模式」**（批417 补录 · 2026-12-28，源自 BUG-322）：同一 UI 状态被两个模块各自绘制（`app/mod-b400.js` `function buildChip(` 自绘 `zf-b400-priv` 徽标 + `app/mod-b368.js` `function decorateEl(` 装饰层追加 `zf-b368-badge`），同一行出现双「私有」徽标。自查：同一视觉状态只许一个模块负责绘制（单事实源），新增装饰层前先 `grep` 现有绘制方（`zf-b368-badge` / `zf-b400-priv` 等标识）。修复口径：删 b400 自绘（样式与插入一并移除），徽标归口 b368 装饰层；回归断言同一行徽标数 = 1。

## 10. 运维与数据一致性教训

（批次238 补录 · 2026-12-14；批300 迁回与补录 · 2026-12-15；批339 只改章号并把批次锚移入附C。）

本章五条都来自真实事故或实测,不是推演。每条按「现象—证据—纪律—自查」写,照做即可复现结论。

条目来源:第 1~3 条为批次238 补录原文,批次300 开工核对时发现这三条的正文被误置在「附A」内(夹在 `### 批次272 新增锚` 与 `### 批次274 新增锚` 之间),本次原位迁回本章,正文除注明复量时点外未改;第 4~5 条为批次300 按同一体例补写——这两条此前只散落在第 8 章排错手册通用纪律与第 9 章工程实践第 17 条,本章一直没有成条,验收时最容易漏。

编号说明:既有引用 `§8.2-4`（其中 8 是本章旧章号「八」）指第 2 条（现 10.2）内的四步核验清单;`§8.3`(见 `tests/smoke/smoke.cjs` 白名单注释与 `docs/QA_HANDBOOK.md` §4)是历史引用,本章无对应条目——该口径(历史固有 3 项非 2xx)以 QA_HANDBOOK §4 与冒烟脚本白名单为准,批次300 只做文档、不动代码、不改该编号。

### 10.1 PostgREST 对视图列过滤静默失效——曾因此误删 25 个节点(批124)

**现象:** 对 `v_nodes` 用 `?title=eq.xxx`、`?title=like.*xxx*`、`?title=in.(a,b)` 请求,HTTP 200、无 warnings,但返回体是整个节点表,不是命中行,也不是空集。过滤条件被服务端**静默丢弃**,不是报错。

**证据:** 同一次请求里加 `?limit=1` 仍返回首行(全表首行,不是命中行),说明条件根本没参与执行。批124 QA 遍历删除时按「服务端已筛出」的假设取结果集,把 25 个节点全删;靠 `fn_node_restore` 恢复 21/21,余 4 个无快照/无备份未回。

**纪律:**
- 列表过滤**一律客户端二次过滤**:拿到全量后按同一条件在 JS 再 `filter` 一遍,并断言 `filtered.length` 与预期命中数一致;服务端过滤只当性能优化,不当正确性保障。
- 删除、覆盖、批量改写类操作,**执行前先打印命中数与 id 列表**(`hit=N ids=[...]`),与预期逐条对齐后才动手;数目不符立即中止。
- 删除只走软删除 RPC(`fn_*_delete` 一族),不直接 `DELETE`;需要真删时也是 RPC 内部按 id 精确匹配。
- 必须在服务端过滤时,改走底层表(不带视图重写)或自己写 RPC 内 `WHERE`,不要指望视图列可下推。

**自查:** 断言返回行数**严格小于**全表行数,否则按「过滤未生效」处理;写测试时对同一查询同时算服务端结果与客户端结果,两者不等即报警(`tests/smoke/` 的搜索断言即用此口径)。

### 10.2 「built ≠ 产物完整」部署健康核验(清单已存在,此处只做索引与本次复核)

核验清单在**第 8 章排错手册**的「流水扩窗(b205 族)」§5,标题为 Pages「built」≠产物完整(批205s 事故),4 步照做即可,本章不重复抄写。要点仅一句:**Pages 的 build 状态只代表构建完成,不代表文件已一致传播**;CDN 与缓存期内会拿到旧文件,必须以字节/哈希实测收尾。

本次批238 按该清单复核,结论:本地 6 个关键文件与线上 `content-length` 逐一相等——`app/app.js` 634,798 B、`app/mod-b103.js` 28,399 B、`app/mod-b112.js` 21,412 B、`app/mod-b127.js` 11,560 B、`app/mod-b134x.js` 3,059 B、`index.html` 289,862 B。以上均为**批238 时点值**;`app/app.js` 其后继续增长,2026-12-15 本批 `wc -c` 复量为 643,317 B,复核须重测,不能引用旧值。

### 10.3 大文件下载会被截断——先看 content-length 再 --retry(批239 实测)

**现象:** 线上 `app.js` 首次 `curl` 下载得到 523,180 B,当次真实长度 632,241 B,少 109,061 B;连接提前关闭时 curl 会返回部分内容,退出码仍可能是 0,肉眼与「文件存在」都发现不了。

**纪律:**
- 先 `curl -I`(或 `HEAD`)读 `content-length`,再 GET;GET 带 `--fail --retry 3 --retry-all-errors -C -`(断点续传 + 失败重试)。
- 落盘后立刻比字节数:与刚才读到的 `content-length` 不等即重试,不要拿历史值当基准(仓库 `app/app.js` 批239 当次为 634,798 B,与 523,180/632,241 都不同;2026-12-15 本批 `wc -c` 复量为 643,317 B——文件仍在增长,任何「现已」值都必须带取数时点)。
- 要强证据时比 sha256:线上可经 GitHub API `contents/<path>?ref=main` 取 blob sha,或下载后本地 `sha256sum` 与同版本比对;只比字节数只能证明长度一致,不能证明内容一致。
- 同一坑也适用于 `git clone`/`git fetch` 的半包:见本章姊妹条目外的工程记录——TLS 中断须 `http.version=HTTP/1.1` + `http.postBuffer` 调大后重来,不要在半包上直接 rebase。

**自查:** 交付里凡引用「线上文件 X B」,必须同时写出取数方式(HEAD/GET 响应头或 API 返回)与当次时间;只有本地 `wc -c` 而无线上取数,不算部署核验。

### 10.4 UI 可见性前置判据——先量计算样式与渲染盒,再按真实坐标点击(批次300 补写,源自 BUG-245/批236)

**现象:** 自动化回归里「按钮点了没反应」的假 FAIL 与「点了没反应却没被发现」的假 PASS 常常同源:点击对象其实被浮层遮住、或 `display:none`/零尺寸,脚本却认为已经点过了。前者白耗排查时间,后者让缺陷活到线上——批236 正是因此漏检 BUG-245(确认弹窗叠在编辑弹窗上,真实用户点不动,脚本一路绿)。

**证据:** `elementHandle.click()` 与 `page.evaluate(el => el.click())` 对被遮盖元素照点不误——前者按元素盒中心派发原生事件、后者直接合成 `click`,两者都不做命中测试,所以「点击后无异常」不能当可见性证据;只有 `document.elementFromPoint(中心点)` 返回的,才是该像素上真正能接收点击的元素。

**纪律:**
- 点击前四项判据全过才点:① `getComputedStyle` 满足 `display !== 'none'`、`visibility === 'visible'`、`opacity !== '0'`;② `getBoundingClientRect()` 宽高均 > 0 且落在视口内;③ `elementFromPoint(cx, cy)` 命中目标元素本身或其子孙;④ 目标在浮层内时,该浮层自己也要过①~②,且 `.zfmod-backdrop` 的 computed z 必须高于其下所有可见层。
- 点击一律走**真实坐标**:`page.mouse.click(cx, cy)`,`cx/cy` 取自②的盒子中心;脚本里不得用 `el.click()` 兜底,它会把「点不到」伪装成「点到了」。
- 选择器带 `:not()` 时只能用在**叶子目标**上(批205s 补录):`:not()` 挂在容器上会连整棵子树一起排除,取回「看似存在、实则空壳」的节点。
- 断言落在**行为**上而不是元素上:点击后必须验「该关的弹窗关没关」「该发的 RPC 发没发(查 `window.__SMOKE_RPC`)」「该变的库行变没变」;元素存在性、class 变化只作辅助,不作通过判据。

**自查:** 任何一条「点击无效果」的回归用例,先把四项判据的实际值打出来(display/visibility/opacity/rect/elementFromPoint);四项都过仍是假 FAIL,才去查业务逻辑。反过来,若脚本用的是 `el.click()` 或选择器点击,该用例的 PASS 一律按未验证记。跨章对照:第 9 章第 17 条(BUG-245 层级规范)与「四、排错手册」的 modal 层级条目。

### 10.5 `storage.*` 对 SQL 只读:系统触发器保护与自检段的写禁区(批次300 补写,源自 #23 v1 事故)

**现象:** 任何 `delete from storage.objects` 都被数据库直接拒:`ERROR 42501 Direct deletion from storage tables is not allowed`。这不是 RLS 配错、也不是权限没给足——`storage.objects` 上有 Supabase 自带的 `protect_delete` 触发器,该表上任何 `delete` 都会被它拦下。

**证据:** #23 v1 的 SQL 自检段用「直删 storage 对象」清场,整段(含 DDL/DML)在单事务内执行,触发器一拒,事务整体回滚——产库因此长时间停在 4.6,后续补丁全部无法记账;直到 v2 把自检段改成「storage 零写」(只删自己的库行、对象交给 Storage API)才全绿(详见 `docs/DATA_DICTIONARY.md` 红线 4 与 #23 v1/v2 条目)。附证:前端删对象走的也不是表——`app/sb.js` 用 `request('/storage/v1/object/avatars/' + path, { method: 'DELETE', body: {} })`,`body` 必须是 JSON `{}`(不带体或类型不对会被 Storage API 拒)。

**纪律:**
- 所有 SQL——**包括补丁脚本里的自检/清场段**——对 `storage.*` 一律只读:`select` 可取,`delete`/`update`/`insert`/`truncate` 一律禁止。要在自检里证明「对象已清」,只能查行数、或改由 Storage API 删、或在建库阶段用独立 bucket 隔离。
- 对象删除只有一条合法路径:Storage API `DELETE /storage/v1/object/<bucket>/<path>`,JSON body `{}`。服务端 RPC 只负责删自己的库行(`fn_attachment_delete` / `fn_material_delete` 一族),不得顺带碰 `storage` 表。
- 删除失败不该拖垮业务:`app/mod-b112.js` 的 `storageDelete(bucket, path)` 在对象删不掉时保留「库记录已删」的事实并提示「库记录已删、文件残留需后台清理」——宁可留孤儿文件,也不要为它回滚业务事务。
- 一次性补丁执行前先按四个模式自查 `grep`: `delete from storage` / `update storage` / `insert into storage` / `truncate storage`;命中即改,别抱「反正只在自检段」的侥幸。

**自查:** 补丁回执里出现 `42501` 且指向 `storage tables`,立即按「自检段越界」处理:先查该段是否写了 `storage.*`,再确认事务已整体回滚、`schema_version` 未推进,然后才重跑;不要改 RLS、也不要申请更高权限——这个触发器拦的就是高权限。

### 10.6 已知工程缺口清单（2026-12-17 登记，本批只登记不修）

外部测试提出的三条环境 / 工程缺口，仓库实查全部属实，如实登记；修复不在本批范围。

| 缺口 | 实查证据（2026-12-17） | 影响 | 临时绕法 |
|-|-|-|-|
| 无 `package.json` / lockfile | 仓库根与 `tests/` 下均无 `package.json`、`package-lock.json`、`yarn.lock` | 冒烟脚本依赖的 puppeteer / playwright 只能靠本机全局装，换机器无法复现同一版本，报错形态随环境漂移 | 用系统已装的 `agent-browser` / 全局 node 包跑，跑前 `node -v` 与 `npm ls -g` 留痕 |
| 冒烟脚本写死 Chromium 路径 | `tests/smoke/*.cjs` 与 `tests/interactive/snapshot_save_button_check.cjs` 均写 `process.env.SMOKE_CHROME || '/usr/bin/chromium-browser'` | 非 Linux、或 Chromium 不在该路径的机器直接启动失败；虽有 `SMOKE_CHROME` 可覆盖，但文档没写，等于没人知道要设 | 跑前设 `SMOKE_CHROME=<本机 chrome 路径>`；macOS 常见 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` |
| 无 CI | 仓库无 `.github/`，无任何 CI 配置 | 冒烟 / 交互脚本只能靠人记得跑，漏跑没有任何拦截，回归靠自觉 | 每批交付前手工跑 `tests/smoke` 并在提交信息写明结果 |

### 10.7 仓库建库脚本非最新契约，以数据字典函数台账为准（2026-12-17 补）

- `supabase/schema.sql`（基线 3.1）与 `supabase/migration_v3.2.sql` 是**建库起点**，不是线上现状：基线只有 14 表 + 13 函数 + 1 视图，`pending_items` 也只有 7 列，后续 30 余份 SQL 补丁在线上逐份叠加，仓库里没有整套补丁的合并快照。
- 所以：仓库脚本里查不到的列 / 函数，不等于线上没有。`fn_node_copy` / `fn_node_move` / `fn_node_merge` / `fn_material_delete` 在本仓库基线脚本中**整段缺失**（不是「只剩签名」），均由 SQL 补丁 #32 / #39 / #46 / #47 在线上补齐。
- **契约以数据字典为准**：列与函数的现值一律查数据字典（§一 SQL 台账、§二 函数字典、§三 字段字典），仓库脚本只作历史起点阅读。新建环境要复刻线上，必须按数据字典 §一 的补丁链顺序执行，只跑 `schema.sql` 建出来的库与线上不一致。

## 附A、函数定位索引

用法:锚=文件内唯一命中特征行(不写行号);列序=入口｜对外暴露｜关键内部函数;先查附B

### 附A.1 app.js 内部(18 页面容器·19 条路由 + 核心段)

- api.js｜`root.ZF_API = API`｜`function list(`/`function versionTombstones(`(BUG-241 墓碑探针,fn_version_retention_get.tombstoned,并发合并不跨批缓存)/`versions: function`(BUG-239+241 窗口取数: n+1+t 后 slice)/`projectLinkRemove: function`(BUG-240 双口径)
- app.js｜18 渲染锚(19 条路由含 legacy app) `function renderDashboard`/`function renderModule(`/`function renderTree`/`function renderKnowledge`/`function renderSnapshots`/`function renderSearch`/`function renderData`/`function renderGaps`(另 8 个同构 renderXxx:ModuleEmptyState/Relations/Repairs/Pending/Inbox/Recycle/ImportConflicts/Batches);总绘 `function renderAll`;启动 `async function boot`;全量 `async function loadAll`;锁屏 `function showLock`;节点 `function openNode(`;toast/nav/when;D 缓存 `var D = { modules`;注册表 `var ZF_MOD_FILES`;命令面板 `function renderCommand`;批234 增补 `Array.isArray(iv.items)`(面试问答合并分支判定);批244 增补 `function snapBusySet(`/`function zoSaveSnapshot(`(BUG-242 快照按钮 busy 态按本次点击元素批量复位、成功/失败/超时四分支必复位);批284 增补 `function bootNavKeepModals(`(BUG-261 启动窗内 boot 收尾导航快照/恢复在场可见 .modal-backdrop,命令面板不被连带关闭);批292 增补 var D 字面量两空键(BUG-271,锚 `var D = { modules` 行内 grep `modulesActive: []`)+ZO 回收站渲染调用点改 `API.blockTrashList(`(BUG-272,app.js 内 grep 唯一命中);批417 增补 `function zoProjectActiveCount(`/loadAll 第 12 路 `API.projects()` 读→`D.projects = r[11]`(BUG-321 总览项目卡真实口径,活跃=!deleted_at&&!archived_at 与项目页同源;失败 catch→[] 降级不拖垮主装载)

### 附A.2 各 mod 模块

- b271｜｜`window.ZF_B271 =`｜`function ready(`/`function queueOpen(`/`function tryReplay(`/`function armPoll(`(500ms 轮询,120 tick 上限)+捕获层 `WITH_ID =`(openNode DOM 入口选择器表)+包装 `A().openNode = function`(grep `__zfB271Wrapped`)；探针 ZF_B271.probe()={ready,queued,guarded,blocked,replayed,dropped,polls,activeIsArray,modulesActiveIsArray,apiWrapped}
- b103｜｜`ZF_B103 =`｜`function paintRule`/`function paint(`/`function openDelete`；批217 增补 `function kindOf(`(存量 mislabel 显示归一)/`function kindLabel(`/`function applyKindFilter(`(五 chips+空态)/`function renderWinHint(`(窗口口径)/`function moduleCtxId(`(页面激活双重闸)/`function wrapCreateVersion(`(导入后 p_kind 纠偏+模块页链 fn_version_scope)；批250 增补 `function doDelete(`(BUG-247 摘卡同拍 applyKindFilter()+`state.rule.active` 乐观 -1)/`function afterWrite(`(删除/清理成功后的整刷+refreshRule 链)
- b104｜｜`ZF_TD36 =`｜`function fetchDict`/`function paintBlockType`/`function probe`；批230 增补 `function paintDictNote(`(BUG-199 面板说明对齐服务端字典读数)/`function watchNote(`(zoDict 重绘后自动回正)
- b112｜｜`ZF_B112 =`｜`function openMatDel`/`function storageDelete`/`function probeMat`；批234 增补 `function bindRealNavDetector`/`function zfNavChanged`/`function zfCloseBackdrops`
- b113｜｜`ZF_B113 =`｜`function renderPanel`/`function schedulePaint`/`function paintSummary`
- b121｜｜`ZF_B121 =`｜`function fixIvCount`/`function wrapIvSearch`/`init(`
- b127｜｜`ZF_B127 =`｜`onCompareClick(`/`function doDelete`/`function fetchAllQuestions`
- b131｜｜`ZF_B131 =`｜`function inject(`/`function tick(`/`function wrapUpsert(`/`function syncDiff(`/`function loadDict(`/`function blockInner(`｜探针 ZF_B131.state
- b134｜｜`ZF_B134 =`｜`function inject(`/`function onSaveClick(`/`function paintDetail(`/`function writeAll(`/`function ensureExt(`｜探针 ZF_B134.state
- b133｜｜`ZF_B133 =`｜`function needPaint(`/`function fire(`/`function wrapTagApi(`/`function applyTag(`｜探针 ZF_B133.probe()
- b74｜｜`ZF_BT74`｜`function renderSnapshotList`/`function paint`/`function probeRpc`
- b75｜｜`ZF_B75 =`｜`function impactOf`/`function paintAll`/`function wrapApi`；批217 增补 `function dedupSortConsecutive(`/`function dedupChangedList(`(排序事件连记显示去重)；批234 增补 `function dedupSortConsecutive`(按 object_id 锚点去重,非相邻同判)
- b76｜｜`ZF_BT76`｜`BLOCK_TYPES =`/`function renderLedger`/`function doRawSave`；批274 增补 `var undoAt =`（BUG-259 时间轴置灰，renderLedger 内）/行级 `isDone =`（`undoAt[r.object_id] > rowTs` 判定）
- b77｜｜`ZF_BT77 =`｜`function searchQuery`/`TEMPLATE_VERSION =`/`function initSearchHighlight`
- b84｜｜`ZF_B84 =`｜`function rebuildPlan`/`function doImportWrite`/`function onConfirmImport`
- b86｜｜`ZF_B86_INFO`/`ZF_B86_APPLY_PLAN_OVERRIDES`｜`AGING_DAYS =`/`BACKUP_DAYS =`/`function globalStrategy`/`function exceptionMap`/`function backupInfo`/`function installBackupWatcher`
- b91｜｜`ZF_B91 =`｜`function openMoveConfirm`/`function doSplit`/`function subtreeCount`(BUG-232 滤软删)/`function moveGate`/`function applyMoveGate`(BUG-233 降级同构)/`function doMove`(失败三支)；业务动作别名:移动节点→`function openMoveConfirm(`/`function doMove(`(降级同构 `function moveGate(`)、拆分节点→`function doSplit(`
- b91·复制子树｜`function openCopyModal(`｜`function copyGate(`/`function doCopy(`/`function publishState(`/`function isAuthErr(`/`function isMissingRpc(`｜探针 ZF_B91.state；**fn_node_copy conflicts 检测口径（批374 REST dry_run 实证）=目标父下/同 module_id/同 number/非源自身/非回收站（deleted_at is null）**——跨位置（不同父或跨模块）同号不算冲突（BUG-302 拍板）；**SQL #53（BUG-309）起对 p_renames 显式编号补同口径查重 raise（P0001，文案含「重号」与冲突编号）**，b91 doCopy 既有重号分支（toast+doCopyPrecheck 重跑+按钮恢复）自然触发、前端零改动，见批次381 新增锚
- b91·合并弹窗｜`function mergeTargetOptions(`/`function paintMergeSummary(`｜`function doMerge(`(内 grep `BUG-263`/`zfConflict`)、`S.mergeKeep`(grep `mergeKeep: null`)｜BUG-262 占位 selected+disabled/方向摘要 #zfB91MergeSummary;BUG-263 冲突两路(rev-conflict 错误路+resolve 路)不关窗、保留选择复选；业务动作别名:合并节点→`function mergeTargetOptions(`/`function doMerge(`
- b94｜｜`ZF_B94 =`｜`function revOf`/`function paintTree`/`function probe`；业务动作别名:版本冲突「该内容已被另一处修改」→`function revOf`;回收站恢复走 api.js `fn_node_restore`(BUG-268 批384 已修:`var RESYNC_AFTER =`只挂成功后回读不注 `p_expect_rev`,见批次384 新增锚)
- b95｜｜`ZF_B95 =`｜`syncCheck =`/`function curMod`/`function pageModuleTitle`
- b231｜｜`window.ZF_B231 =`｜`function paint(`(settle 占位)/`function realContent(`(剔除自身占位后判落笔)/`function tryPaint(`｜探针 ZF_B231.probe()
- b256｜｜`window.ZF_B256 =`｜`var ON =`('zfb256-loading')/`function ready(`(就绪判据 D.stats!=null+真实卡片兜底)/`function update(`(加类+三占位)/`function tryUpdate(`/占位节点 id zfB256Note/zfB256BarHint/zfB256DistHint｜批281 追加锚:`var SLOW_MS`/`NOTE_SLOW`(缓速副文案)/`setInterval(function () {` 内 `state.paintedAt`(1s 心跳计时判据)｜探针 ZF_B256.probe() 回 on/ready/painted/cleared/slowShown/paintedAt/slowAt 与三占位计算样式
- core｜｜`U.pickerArmed =`/`U.pickerSuppressClick =`/`U.pickerBackdropGuard =`｜`function q(`/`function qa`/`function one`;picker 守卫 `var PICKER = { armedAt`/`releaseOnClick = true;`;遮罩拦截监听锚 `U.pickerBackdropGuard = true;` 上方 addEventListener
- b134x｜｜`ZF_B134X =`｜兼容兜底捕获守卫(锚 `function install(`)｜探针 ZF_B134X.guardOn/delegated(b138 起拦截在 core,delegated=true)
- b224｜｜ZF_B224 幂等注册 `if (window.ZF_B224) return;`｜`function inject(`/`function openTonode(`/`function doConvert(`｜探针 ZF_B224._state(lastConvert)
- b139｜｜`window.ZF_B139 = {`｜`function takeover(`/`function replayPopDeep(`/`function clearResidue(`/`function patchBanner(`/`function filterLinkDropdown(`/`function onGesture(`(isTrusted 闸)｜探针计数 B228.deduped/POP.fired/TK.untrusted
- b205｜｜`window.ZF_B205 = {`｜`function loadOlder(`(keyset翻页)/`function fullList(`(统一仓库)/`function probe(`｜竞态三件套 `function baseReady(`/`function atEnd(`/initCount;205s 增补 `function baseLoaded(`/`function ensureStyle(`；批217 增补 `function universeAll(`/`function dedupSortConsecutive(`(去重后统一仓库,fillBar totalOverride)；批234 增补 `function dedupSortConsecutive`(按 object_id 锚点去重,非相邻同判)
- b236｜｜`window.ZF_B236 = {`｜`function paintNodeBar(`/`function buildNodeOptions(`/`function patchEmptyGroupHints(`(空组入边提示)/`function confirmDelete(`/`function injectDeleteButtons(`/`function inboundByGroup(`｜`function onSwitchNode(`(select 直切)/`function ensureNodeBar(`;GROUP_OF 分组映射从 app.js 闭包写死复制、it14 `editing` 闭包量靠 [data-zf-rel-edit] 点击捕获(lastEditRelId)
- it02｜｜-｜`function renderList`/`opener`/`function openEditor`
- it03｜｜-｜`function renderEmbeds`/`function paintSelects`/`function blocksOf`
- it04｜｜-｜`function render`/`function paint`/`function ensureTab`
- it05｜｜-｜`function openGraph`/`function ensureHomeStrip`/`function ensureNodeEntry`
- it10｜｜-｜`paint(`/`function curNode`/`init: function ()`
- it11｜｜-｜`paint(`/`function blocksOfNode`/`function isSourceBlock`
- it12｜｜-｜`function paint`/`function repaint`/`function openQuiz`
- it13｜｜-｜`function ensure`/`function setOn`/`function isOn`
- it14｜｜`ZF_REL52`｜`function doCreateRelation`/`function finishSave`/`saveRelation(`
- it15｜｜-｜`function paintSrcView`/`function srcSave`/`paint(`
- it16｜｜-｜`function paintRel`/`function paintTag`/`function paint(`
- it17｜｜`ZF_AT17`｜`function storageUpload`/`function paintAll`/`function downloadRow`
- it18｜`'it18'`｜`ZF_EV = ZF_EV`｜`function paintFlow`/`function paintFeed`/`function ensureBar`；批234 增补 `function dedupSortConsecutive`(按 object_id 锚点去重,非相邻同判)
- it19｜｜`ZF_LK19`｜`function probe`/`function confirmDelete`/`function paintHint`
- it20｜｜`ZF_SRC20`｜`function srcSave`/`function paintBlocks`/`function openSrcModal`
- it21｜｜`ZF_BT21`｜`function paintTypeBar`/`function saveUserTypes`/`function openDictModal`
- it22｜｜`ZF_BT22`｜`function paintBlockTimes`/`function paintHistory`/`function openDel`
- it23｜｜`ZF_RL23 =`｜`saveWithDedup`/`function renderFilterBar`/`function probeExtraKeys`/`function refreshSqlOnlyNotes`（批318）
- m6｜`'m6'`｜`ZF_M6X = M6X`｜`function renderRows`/`function paintFields`/`function probeFields`
- m6x｜｜`ZF_M6X2 = M6X2`｜`function loadDeliverables`/`function blindDbLoad`/`function probeDeliv`
- project｜`ZF_M6 = M6`｜`ZF_M6 = {`｜`function paintStats`/`function paintRows`/`function loadList`/`function landingHistory(`(M6-F04 v_events 轨迹拉取,失败返 null)/`function landingRowText(`(旧档→新档,null→未标注)/`function submitForm(`(BUG-238 原生两日期必填闸+（必填）标签)/`function wrapIvRelations(`(BUG-244 分流项目/节点行,同步留存 M6.qRels/qNodeRels)/`function m6QGroupPaint(`(BUG-244 M7 分区标题计数=节点+项目、空态口径同拍修正,置于 #zfM6QGroup 幂等早退之前)
- tag｜｜`ZF_LK80`｜`function mergedOf`/`function paint`/`function saveDef`

## 附B、我要改 X 看哪里

附B 词条一条一行（批299 拆分自原 4,349 字符单行；文本内容未改，只换行）。按「症状」查锚；业务动作说法查本章末「业务动作 → 锚（别名索引）」:

- 导出 b77 `TEMPLATE_VERSION =`
- 搜索 b77 `function searchQuery(`
- 快照 b75 `function impactOf(`
- 标签 tag `function mergedOf(`
- 关联 it14 `function doCreateRelation(`
- 待连接 it19 `function probe(`
- 收件箱 b76 `BLOCK_TYPES =`
- 资料 b86 `AGING_DAYS =`
- 项目 project `ZF_M6 = M6;`
- 面试 b121 `function fixIvCount(`
- 对比选择器 b127 `function onCompareClick(`
- 来源条目删除 b127 `function doDelete(`
- 节点树 b91 `ZF_B91 = {`
- 区块 it21 `function paintTypeBar`
- 类型字典 b104 `function fetchDict(`
- 登录与路由 app `function showLock(`
- 乐观锁 b94 `function revOf(`
- 导入 b84 `function rebuildPlan(`
- 附件存储 it17 `function storageUpload(`
- 事件流 it18 `function paintFlow(`
- 来源视图 it20 `function srcSave(`
- 题目挂标签 b131 `function inject(`
- 题目标签落库 b131 `function syncDiff(`
- 整场总结/表单标签 b134 `function inject(`
- 面试首刷假空态 b133 `function needPaint(`
- 面试页 settle 加载占位 b231 `function paint(`
- 字典面板说明对齐 b104 `function paintDictNote(`
- 场次标签快照 b133 `function applyTag(`
- 节点来源 it15 `function paintSrcView(`
- 块历史 it22 `function paintBlockTimes(`
- 关系置信 it23 `function saveWithDedup(`
- 日期弹窗被遮罩误关 core `var PICKER = { armedAt`(遮罩拦截同文件 `U.pickerBackdropGuard =`,b134x `define('b134x'` 仅探针/旧缓存兜底
- M6 弹窗自身两条关闭路径 project `function pickerSuppress(`
- 盲区转新节点 b224 `function doConvert(`
- 复制子树 b91 `function openCopyModal(`、复制闸门/实测复探 b91 `function liveCopyProbe(`/`function copyGate(`/`function dbCodeOf(`/`function isInternalDbErr(`（BUG-266,探针 ZF_B91.state.probe+probeWhy）、材料删除二参/逐字确认 b112 `function probeMat(`/`function doMatDel(`（BUG-267,grep `p_confirm`）
- 面试时间时区 app `function m7LocalToUtcIso(`
- 项目深链接管 b139 `function takeover(`
- 历史回退深链重放 b139 `function replayPopDeep(`
- 失败空态清残留 b139 `function clearResidue(`
- 删除态横幅 b139 `function patchBanner(`
- 关联下拉滤已删 b139 `function filterLinkDropdown(`
- 导入逐节点策略例外 b86 `function exceptionList(`/`function globalStrategy(`/`function renderStrategyPanel(`/`function applyOverridesToDom(`
- 备份提醒与计时 b86 `function backupInfo(`/`function ensureBackupBanner(`/`function installBackupWatcher(`/`function dismissBackup(`
- 流水扩窗 b205 `function loadOlder(`
- 落地边界历史轨迹 project `function landingHistory(`)
- 子孙计数(复制/移动预览) b91 `function subtreeCount(`
- 移动降级闸门 b91 `function moveGate(`/`function applyMoveGate(`
- 移动失败分型 b91 `function doMove(`
- 项目日期必填 project `function submitForm(`
- 快照类型 chips 与空态 b103 `function applyKindFilter(`
- 快照窗口口径提示 b103 `function renderWinHint(`
- 存快照模块自动打标/导入后纠偏（**批244 起在数据层**）api `function scopeCtxId(`+`createVersion: function (`（老 api.js 缓存才回落 b103 `function wrapCreateVersion(`）
- 排序事件连记显示去重 b75 `function dedupSortConsecutive(`/b205 `function universeAll(`
- 项目/问题关联解除双口径 api `function isProjectLinkMissing(`+`projectLinkRemove: function`（BUG-240，回落 fn_relation_delete）
- 快照窗口放大取数 api `function versionTombstones(`+`versions: function`（BUG-241，墓碑数→p_limit）
- 存快照按钮 busy 态 app `function snapBusySet(`+`function zoSaveSnapshot(`（BUG-242，按点击元素批量复位+30s 超时兜底）
- 挂载条目说明/详情层/点击不直跳 b262 `function onWinClick(`/`function openDetail(`/`function attachDesc(`（挂载列表与上传本体在 app.js 批次十二段，锚 `var EXT_KEY = 'zf.mounts.v1'`）
- 全局搜索竞态 b260 `function b260InstallImeGuard(`+`function b260SrcOf(`+`function wrapSearchSeq(`+`function wrapIvChain(`（BUG-253，探针 ZF_B260.probe：guardOn/searchWrapped/ivWrapped/seq/reqTermPage）
- 收件箱台账二次转出置灰口径 b76 `var undoAt =`（BUG-259，renderLedger 内）
- 挂载大类归属/分组/链接挂载 b272 `function regroup(`/`function populateDetail(`/`function injectUrlBlock(`/`function metaUpdate(`/`function domGrouped(`（挂载大类面板+链接挂载+分组守卫 DOM 实况校验,探针 ZF_B272={version,cats,collapsed,state,populate}）
- 内置条目收编/总览按大类分组 b359 `function seedNow(`/`function groupBox(`/`function domGrouped(`（批359,播种六西格玛进 mount_links+ZF_B359_HIDE_BUILTIN 滤硬编码+b272 描述字段 #zfB272EdDesc+总览 chips 分组,探针 ZF_B359={hidden,seeded,flag,evaluate,group,groups}）
- 合并弹窗占位/方向摘要/冲突保选择 b91 `function mergeTargetOptions(`/`function paintMergeSummary(`（BUG-262/263,doMerge 内 grep zfConflict,S.mergeKeep grep `mergeKeep: null`）
- 快照加载缓速出口 b256 `var SLOW_MS`（BUG-256，1s 心跳按 paintedAt 计时换 NOTE_SLOW 副文案，hook ZF_B256_SLOW_MS）
- 模块加载器挂起兜底 app `loadMods` 内 grep `zfModSlowBanner`（BUG-265，pend 字典+30s 超时横幅+到齐自动撤，hook ZF_MOD_SLOW_MS）
- 启动窗命令面板驻留 app `function bootNavKeepModals(`（BUG-261，boot 内导航快照/恢复在场可见 .modal-backdrop+焦点还原，窗外零变化）
- 同模板重导入 tmp 映射 schema `fn_apply_import` 内 grep `v_tmp_map := v_tmp_map || jsonb_build_object(coalesce(r_node->>'tmp',''), v_node::text);`（BUG-258，该行只在 create 分支，update 分支须用 targetId 回登，SQL #45 已执行·4.27）
- 模块加载慢阈值 app `loadMods` 内 `var SLOW_MS =`（BUG-269，默认 30000、hook ZF_MOD_SLOW_MS，决策暂缓不改默认值）
- openNode 慢网就绪守卫 b271 `function queueOpen(`/`function ready(`（BUG-271，包装 ZM.api.openNode+捕获层排队+就绪自动重放，探针 ZF_B271.probe()）
- 回收站列表只读接口 api `blockTrashList: function`（BUG-272，旧名 blockTrash 为 @deprecated 别名，删除走 blockDelete→fn_block_delete）
- 资料挂标签+标签筛选 b364 `function ensureTagBar(`/`function decorateCards(`/`function applyFilter(`/`function openTagModal(`+`function doTagSave(`（批364 M8-F04①，#zfB364TagBar DOM 隐藏式过滤、与宿主类型 chips AND 组合、编辑走 fn_material_tags_set，探针 ZF_B364={version,state,sync,setTag,tagsOf,tagCounts,openTagModal,decorated}）
- 资料入库带标签/改标签 api `function zfTagsParse(`+`materialAdd: function`（批364 第 5 参 p_tags，PGRST202 降级重发不携 p_tags+标记 `__b364TagsDropped`，判断必须查 `e.body.code`——sb.js 错误对象无 e.code）+`materialTagsSet: function`（fn_material_tags_set 全量覆盖，SQL #50 草稿执行前 404 如实报「未写入」）
- 挂载私有可见性映射/徽标/打开分流 b368 `function loadMap(`/`function decorateEl(`/`function openPrivatePath(`+`function signUrl(`+`function fetchBytes(`（批368，degraded 降级全公开；chip 徽标插名字 span 前；signed URL 300s+blank-first window.open。**批377 BUG-306 起渲染通道改为**：sign→同页 fetch 签名 URL 取字节→Blob(text/html)→createObjectURL→新标签 blob: 同源渲染，60s 延迟 revoke；平台对共享域名 Storage HTML 一律改写 text/plain 致直开显示源码，见批次377 新增锚）
- 挂载私有上传/编辑/删除 b368 `function doUpload(`/`function savePrivateEdit(`/`function doDeletePrivate(`（批368，50MB 守卫；insert 失败回收 storage 对象；PATCH 仅三字段；删除先清单后对象 best-effort）
- 挂载 chips 清扫/重建键认 b368 装饰态 b355 `function paintChips(`（批368 两处选择器 `data-b355-open`→`||data-b368-open`——破 b355清扫×b368摘属性×b359分组三方自激循环，实测 mutPerSec 264→0）
- 总览分组键认 b368 装饰态 b359 `function groupBox(` 内 grep `data-b368-open`（批368 一行）
- 整篇进资料库带标签 app `function zoMatWholeSubmit(` 内 grep `zfMatWholeTags`（批364，输入框 #zfMatWholeTags + datalist #zfB364TagList）
- b76 只存原始资料带标签 b76 `function doRawSave(` 内 grep `zfB76RawTags`（批364 第 5 参，同 __b364TagsDropped 降级）

### 附B.1 业务动作 → 锚（别名索引，批299 补）

上面的词条按「症状 / UI 名词」写；新人常按业务动作问（「怎么合并节点」「回收站怎么恢复」），用这张表反查。左=用户嘴里的说法，右=源码里唯一命中行（查法见附A 用法）。

- 节点移动 / 移动节点 / 移动弹窗 → b91 `function openMoveConfirm(` · `function doMove(`；降级同构 `function moveGate(`
- 节点合并 / 合并节点 / 合并弹窗 → b91 `function mergeTargetOptions(` · `function doMerge(`（冲突保选择 grep `zfConflict` / `mergeKeep: null`）
- 节点拆分 / 拆出子节点 → b91 `function doSplit(`
- 节点复制 / 复制子树 → b91 `function openCopyModal(` · `function doCopy(`（`fn_node_copy` 5 参、无 `p_expect_rev`，见批278）
- 节点删除 / 挪进回收站 → api.js `trashNode:`（`fn_node_trash` 级联软删）· it22 `function openDel(`
- 区块删除 / 删段落进回收站 → api.js `blockDelete:`（`fn_block_delete` 软删，SQL #10）
- 回收站恢复 / 还原节点 → api.js `fn_node_restore`（BUG-268 批384 已修：进 b94 `var RESYNC_AFTER =`——签名无 `p_expect_rev` 不注入，成功后 resync+extLoad(true) 对齐子树级联 rev，见批次384 锚）
- 版本冲突 / 「该内容已被另一处修改」→ b94 `function revOf(`，纪律见第 8 章 `p_expect_rev` 条
- 资料删除 / 删资料 → b112 `function openMatDel(` · `function probeMat(`（#47 二参空探 200 即点亮删除键）
- 存进度快照 / 打快照 → app.js `function zoSaveSnapshot(`
- 删进度快照 → b103 `function openDelete` · `function doDelete(`
- 备份 / 备份过期提醒 → b86 `function backupInfo(` · `function installBackupWatcher(`
- 导入预检 / 导入方案 → b84 `function rebuildPlan(`
- 导入撤销 / 撤回导入 → b76 `var undoAt =`
- 挂载大类 / 挂载分组 → b272 `function metaUpdate(` · `function regroup(` · `function domGrouped(`
- 面试复盘详情 → b262 `function openDetail(`
- 标签合并 → tag `function mergedOf(`
- 模板导入导出 → b77 `TEMPLATE_VERSION =`
- 表单保存被拦 / 日期必填 → b134 `function onSaveClick(`

### 附B.2 新增字段端到端 recipe（批299 补）

第 0 步先判「落库还是落本地」——判错方向，第 1~7 步全白做；示例 B 就是落本地的反例。

1. **定落点**：要跨端 / 多人共享、要查询统计、要进备份 → 落库（新表或加列，带 CHECK / RLS / 视图 / 函数）；只是本机偏好、折叠态、面板大类 → 落本地（localStorage 或 IndexedDB），**不碰 SQL**。
2. **库内脚本**：写 SQL #N（表或列 + 约束 + RLS + `v_*` 视图 + `fn_*` 写函数），脚本头写清版本闸与依赖；登记进 DATA_DICTIONARY 一·关键 SQL 记录 与 三·字段字典（带 #N）。
3. **schema_version**：执行后 `config.schema_version` 落到目标版本（版本闸只接受相邻版本），执行回执 / 复验记进字典；手册 SQL 台账改「已执行·x→y」。
4. **RPC 契约**：写走 `fn_*`（security definer）、读走 `v_*`；参数名以 api.js 源码为准；带★的写函数要加 `p_expect_rev` 并进 b94 `var REV_TABLE =`（5 参例外 `fn_node_copy`，见批278）。
5. **api.js 包装**：加 `xxx:` 方法经 `ZF_API` 暴露；缺 SQL 按 PGRST202/404 探测降级（置灰 + 点击重探），**不许伪造成功**。
6. **UI 渲染**：代码进 `app/mod-*.js`（IIFE + ZM.define），在 app.js `ZF_MOD_FILES` 加一行注册；`index.html` 冻结不动；渲染要有 DOM 实况校验（防「sig 一致即早退」，见 b272 `function domGrouped(`）。
7. **双写手册 / 字典**：附A 加锚（入口｜对外暴露｜关键函数）、附B 加两条词条（业务动作一条 + UI 名词一条）、DATA_DICTIONARY 三·字段字典加列说明、SQL 台账加 #N。只改既有文档，不新建文件。

**示例 A（落库，完整走完 1→7）**：#29 `project_fields`——6 列、`unique(project_id, field_key)`、`fn_project_field_upsert(p jsonb)` / `fn_project_field_delete(p_field uuid)`、视图 `v_project_fields`，已执行 4.12→4.13；字段现状见 DATA_DICTIONARY 三·字段字典「project_fields」。

**示例 B（落本地，第 1 步就分流；批272 挂载大类）**：归属大类只在本机遇有用 → 大类清单＋折叠态存 localStorage `var CAT_KEY = 'zf.mountcats.v1'`（不动 IndexedDB schema 版本）；单条挂载归属用 `function metaUpdate(` 就地改 IndexedDB meta store；**不加列、不加 RPC、不动 schema_version**，第 2~5 步整段跳过；UI 由 `function regroup(` 重建分组、`function domGrouped(` 校验 DOM 实况。手册侧第 7 步照做（附A / 附B 加锚，见「批次272 新增锚」）。

### 附B.3 新增模块 / 新功能 recipe（批339 补，与上面的「新增字段 recipe」并列）

「新增字段」讲的是往已有链路里加一列；这一节讲**新功能该落在哪个文件、按什么形状写**。第 0 步判错落点，后面全白做。

**第 0 步 · 判落点（四条线）**

- **跨页公共能力**（弹层、picker 守卫、样式注入、模态提层）→ 写进 `app/mod-core.js`，挂到 `ZM.u` 上。别在业务模块里复制一份。
- **只服务一个页面 / 一个区块的功能** → 新建 `app/mod-<名字>.js`。
- **M6 项目域**（项目详情、项目列表、项目弹窗）→ `app/mod-project.js`；它是唯一例外：**不在 `ZF_MOD_FILES` 里**，由 app.js 末尾单独 append。
- **要改 `index.html` 的页面结构** → 先停一下：绝大多数「页面缺口」都能由模块注入接管（摘掉占位属性、补真 handler），冻结页原则上不动。

**第 1~9 步 · 从空文件到上线**

1. **建文件**：`app/mod-<名字>.js`，独立 IIFE，首行 `var ZM = window.ZF_MOD; if (!ZM) return;`。文件头 3 行写清「管什么 / 入口 / 零新 SQL 还是探测降级」，与既有模块同格式。
2. **注册**：`ZM.define('<名字>', {init: function () { … }})`。**第二参必须是带 `init` 的对象**——写成工厂函数（`define('x', function(){…})`）会静默不执行，因为 `define` 只查 `.init`。
3. **取能力**：`ZM.u`（公共工具：样式注入 `U.style`、`U.openModal`、`U.onAct` 等）与 `ZM.api`（`D` 缓存、`current`、`blocksOf`、`openNode`、`refresh`、`render`）。
4. **挂重绘（三种合法接法）**：`ZM.on('render', paint)`（每次整轮渲染后跑）、`document.addEventListener('zf:node-open', …)` 等自定义事件、`MutationObserver`（宿主重铺容器时补装饰）。**不要覆盖宿主渲染函数**，也不要直接改别人的模块文件。
5. **加一行注册表**：`app/app.js` 的 `ZF_MOD_FILES` 只许「`'名字'`, + 注释 + 末尾一个逗号」。**红线**：不许函数调用、不许条件插入、不许在这里写任何逻辑；表里出现的顺序就是执行顺序——守卫/包装类靠前（b271 在首位，早于其它模块执行）。
6. **命名**：修缺陷用 `bNNN`（缺陷号），功能点用 `itNN`，按域用 `m6x` / `tag`。一模块一文件；要改别人的模块就改那个文件，不新建「v2 覆盖版」。
7. **幂等与双写**：包装既有 API 前先 grep 有没有人已经包过（如 `api.createVersion.__zfScope`），自己的包装也留一个 `__zfXxx` 标记防二次包装；同一控件多模块接管时，更晚批次优先。
8. **探测降级**：需要新 SQL 的写能力，一律按签名探（`PGRST202` / `404` / `42501` 判据），缺就置灰 + 点按重探 + 明示「待执行 SQL #N」，**绝不伪造成功**；只读探针挂 `window.ZF_Bxxx = { probe: ... }` 供线上核验。
9. **不动的东西**：`index.html`、业务表直连、把 DOM 当数据源、在 app.js 里写业务逻辑（app.js 只加注册行）。

**最小骨架（照这个形状写，名字换成你的）**

```js
/* 批次NNN · 管什么：…… ｜ 入口：…… ｜ 零新 SQL（读 v_xxx，缺列时优雅降级） */
(function () {
  'use strict';
  var ZM = window.ZF_MOD; if (!ZM) return;
  var U = ZM.u || {}, DRAWER = 'zfBnnnPanel';

  function paint() {
    var page = document.getElementById('page-xxx');
    if (!page || !page.classList.contains('active')) return;
    /* 只补自己那块，容器已存在则就地更新，不整片重铺宿主内容 */
  }

  ZM.define('bnnn', {
    init: function () {
      U.style('zfBnnnCss', '…');          /* 一次注入样式，幂等 */
      ZM.on('render', paint);             /* 整轮渲染后补装饰 */
      document.addEventListener('zf:node-open', paint);
      if (typeof U.extLoad === 'function') U.extLoad().then(paint);
    }
  });
})();
```

**第 10 步 · 手册与证据双写（与代码同批交付）**

- 附A 加锚：`- bNNN｜管什么｜入口｜对外暴露（`ZF_BNNN` / 探针）｜关键函数`。
- 附B 加两条：一条按「症状」写、一条按「业务动作」写（别名索引）。
- 涉及库：字典 §一 记 `#N`（版本闸、执行前提），§三 记列与权限。
- 验收：`node --test tests/parser.test.cjs`、`node tests/smoke/smoke.cjs`（目录索引见 `tests/smoke/README.md`）、线上只读探针；部署按 DEPLOY「部署后健康核验」四步。

## 附C、批次锚索引

这里收「某批改了什么」的溯源自证：原散在附A 中段（批次238~307）与第十章尾部（批次308~336），批339 统一归口，**批次号倒序**，正文逐字未改。

读法：改代码前不必通读；先在附B 按业务动作找到锚名，再来这里按批次号核对当时的口径与坑。术语与函数名直接 `grep` 附A。

### 附C.0 索引

| 批次 | 锚节（按标题下翻） |
|-|-|
| 419 | 批次419 新增锚（BUG-324 修复批·单批端到端：沙盒修复+自验+直接部署 main（main 唯一写入入口）· M3-F24 验收② 320px 横向滚动双根因：模块页 `.module-home-grid` ≤1080 单列写 `1fr`（=minmax(auto,1fr)，子项 min-content 实测 310.4px>288px 内容盒撑破文档 +6px）→ 补 minmax(0,1fr) 钳下限；节点页 `.module-banner` 弹性行子项 min-width:auto 不收缩（meta w=138 right=348.7>320 → +29px）→ ≤780 补 flex-wrap:wrap+copy min-width:0 · mod-b352 injectStyle 落点，零 SQL、index.html 冻结不动 · 合入链 011466aa→c2de35a4（两步法① 戳=011466aa）→53abc8a6（② 钉版戳 c2de35a4）→docs-only · 验收 verify_b324 17/17+红控 3 红字面复现（d=6/d=29）+ tests/smoke 44/44 · 2027-01-02） |
| 417 | 批次417 新增锚（BUG-321/322 修复批·小修不单拆端到端：BUG-321 总览「项目与实战案例」卡写死 0 → loadAll 第 12 路 v_projects 只读读+zoProjectActiveCount 活跃口径（与项目页同源）· BUG-322 挂载 chip 双「私有」→ b400 停自绘 zf-b400-priv 徽标、统一归 b368 装饰层（span:last-child 锚位不动）· smoke_b417 12/12 + 红控 8 红（T1a/T2/T5 字面复现）· 批415 后串行，合入链见锚节 · 2026-12-28） |
| 413 | 批次413 新增锚（BUG-320 修复批·单批端到端：沙盒修复+自验+直接部署 main（main 唯一写入入口）· 台账再读取超时治理四道闸：有界重试+在途守卫+文案纠偏+TTL 节流（根因=MO 风暴读扇出打满连接池，线上实证 40s 1448 次→14 次）· 合入链 cf5b756f→4732b2e5→8a5d32ac→3e1252d1→577db32c（两轮两步法）· A 段 206/206 + B 段 9/9 sha256 + C 段探针 67/0/0/0 零 pageerror · 线上 44/44 + live_check 6/6（12 次刷新 12/12 零误导文案）· 2026-12-25） |
| 410 | 批次410 新增锚（BUG-319 修复批·单批端到端：沙盒修复+自验+直接部署 main（main 唯一写入入口）· 挂载/管理拆双入口直达 + 全站去备注腔 + 板块介绍与小按钮 title 覆盖 · 合入链 1353fd9d→74f7100d（两步法① 戳=1353fd9d）→7f157fe7（钉版戳 74f7100d）→d5dbf20e（修正① title 套用 350ms 去抖改 1s 节流）→ca114b08（钉版戳 d5dbf20e）→b720c11b（修正② 目录补 9+2 条）→b7c319c2（钉版戳 b720c11b）· A 段 204/204 CL MATCH + B 段 8/8 sha256 MATCH + C 段探针 67/0/0/0 零 pageerror readyMs 中位 7973 · 线上复验 24/24 LIVE_CHECK_B410_PASS · 2026-12-24） |
| 409 | 批次409 新增锚（集成部署批·批407 BUG-317 侧栏可达性诊断门禁 + BUG-318 版块盒 chip title 口径合入 main（main 唯一写入入口）· 合入链 76aeefb3→0e6d993a（两步法① 戳=76aeefb3）→4b86e825（两步法② 钉版戳 0e6d993a）· A 段 204/204 CL MATCH + B 段 10/10 sha256 MATCH + C 段探针 67/0/0/0 零 pageerror readyMs 中位 563 · 线上复验 40/40 + 线上 44/44 · 2026-12-24） |
| 407 | 批次407 新增锚（BUG-317 侧栏 960–1180px 可达性诊断 + BUG-318 版块盒 chip 补 title 悬浮提示） |
| 405 | 批次405 新增锚（集成部署批·批403 BUG-315/316 合入 main + 部署健康核验（main 唯一写入入口）· 合入链 13d26df→82ed7e26（两步法① 戳=13d26df）→5f4f57f（两步法② 钉版戳 82ed7e26）· A 段 200/200 CL MATCH + B 段 9/9 sha256 MATCH + C 段探针 67/0/0/0 零 pageerror readyMs 中位 2835 · 线上复验 Phase A 5/5 + Phase B 8/8（BUG-315/316 + 311/312/313/314 叠加回归）· 线上 44/44 + smoke_b403 30/30 · smoke_b336 T0e 冻结尺寸 289,862→290,394 工程卫生 · 2026-12-24） |
| 403 | 批次403 新增锚（修复批·BUG-316 建后旧模块「不见了」（建后落点改回知识总览+新卡 glow 高亮+模块页返回钮 #zfBackToModules，BUG-043 赋值语义保留）+ BUG-315 关联枢纽筛选区突兀（it23 条迁出 grid+两条 subnav 化）· smoke_b403 30/30×3 + 红控 22 红×2 + 门禁 44/44、b388 24/24、单车道 8/8 · 三段式不推 main · 2026-12-22） |
| 402 | 批次402 新增锚（集成部署批·批400 BUG-312/313/314 挂载体验整备合入 main（main 唯一写入入口）· 合入链 0dd8233→afe3743→戳订正 4a6b0ed（两步法② 钉版戳 afe3743）· A 段 199/199 CL MATCH + B 段 6/6 sha256 MATCH + C 段探针 67/0/0/0 零 pageerror readyMs 中位 4161 · 线上复验 BUG-312/313/314+BUG-311 叠加 18/18 双配置 · 线上 44/44 · 2026-12-24） |
| 400 | 批次400 新增锚（开发批·BUG-312 面板关闭钮吸顶 + BUG-313 大类↔版块联动盒 + BUG-314 挂载/管理双 tab 与来源文案 · 三段式不推 main · 2026-12-22） |
| 399 | 批次三九九 新增锚（集成部署批·批397 BUG-311 default-deny 修复合入 main（main 唯一写入入口）· 合入链 8c4a906→9680b9a→手册回写 docs-only（零 manifest 触碰、两步法不适用）· A 段 197/197 CL MATCH（dotfile 平台性 404 除外）+ B 段 8/8 sha256 MATCH + C 段探针 66/0/0/0 零 pageerror + 线上闪屏复验 NORMAL 0 帧/RED 495 帧对照 + 线上 44/44 · 2026-12-22） |
| 397 | 批次三九七 新增锚（修复批·BUG-311 未登录首屏外壳闪屏：默认锁定态 default-deny（index.html body 初始 zf-locked + 静态 gate 样式镜像）· 三段式不推 main · 2026-12-22） |
| 393 | 批次393 新增锚（集成部署批·批391 第二轮性能优化合入 main + 部署健康核验（main 唯一写入入口）· 合入链 886d326→045fdf3（两步法② 钉版戳 886d326）· 74 文件 CL 全 MATCH + 5 关键文件 sha256 MATCH + smoke_b391 8/8、门禁 44/44、smoke_b388 26/26、线上探针 10/10、readyMs 4.8~8.7s · 2026-12-20） |
| 396 | 批次396 新增锚（集成部署批·BUG-310 修复合入 main + manifest 两步法打戳 + 部署健康核验（main 唯一写入入口）· 合入链 948988e→ee5b294（终态链 948988e→ee5b294→手册回写 docs-only→终态 HEAD，两步法②终戳=本锚所在提交）· 74 文件 CL+sha256 全 MATCH + 5 关键文件 sha256 MATCH + 线上 manifest 戳 MATCH + 线上 smoke 44/44、boot_single_lane 8/8、smoke_b388 24/24、线上双配置探针 A 7/7 + B 7/7 + 红控 R 3/3 · 2026-12-20） |
| 394 | 批次394 新增锚（修复批·BUG-310 b388 引导器单车道 NaN 降级（i%0 同步抛错被兜成 start-error）· 三段式不推 main · 2026-12-20） |
| 391 | 批次391 新增锚（性能优化第二批·交互性能剖析 + app.js 体积治理评估：搜索双 RPC 并发化 + b74 切节点瘦身 + 死代码剔除 · 首搜 −31%/次搜 −42%/开节点 −24% · 三段式不推 main · 2026-12-20） |
| 388 | 批次388 新增锚（性能优化批·冷启动模块加载提速：多通道引导器 boot-b388 + loadMods v2 内联执行 · readyMs 34.3s→16.7s（限流桩同口径）· 三段式不推 main · 2026-12-19） |
| 384 | 批次384 新增锚（开发批·BUG-268 恢复后再删误报版本冲突（b94 RESYNC_AFTER）+ BUG-289 附件自动同步资料来源标记（mod-b384）· 2026-12-19） |
| 381 | 批次381 新增锚（开发批·BUG-309 fn_node_copy 改名流查重（SQL #53 草稿·只起草不执行）+ BUG-308 mod-b359 播种幂等加固 · 2026-12-19） |
| 377 | 批次377 新增锚（开发批·BUG-306 私有素材渲染通道修复（签名 URL 显示源码）+ BUG-307 冒烟基线刷新 · 2026-12-18） |
| 368 | 批次368 新增锚（开发批·挂载素材挪私有存储(方案B)+公开/私有双模式 · SQL #51 草稿 · 2026-12-18） |
| 366 | 批次366 新增锚（合并开发批：M2-F10 总览计数可点明细 + OBS-B357-1 登录提示即刻清空 + 工程基建三件套 + BUG-302 复制编号 + OBS-234 口径补录 · 2026-12-18） |
| 372 | 批次372 新增锚（知识管理批：自查清单位 36/37 + 排错手册错误码口径 · 2026-12-18） |
| 364 | 批次364 新增锚（开发批·M8-F04① 资料库挂标签+按标签筛选（用户 2026-12-18 拍板「要挂标签的」）· 2026-12-18） |
| 362 | 批次362 新增锚（开发批·M3-F22 标签定义与使用计数 + M8-F04 资料库验收②③收尾 · 定论=均已实现零代码改动 · 2026-12-18） |
| 359 | 批次359 新增锚（功能增强批：内置条目收编云端 + b272 描述可编辑 + 总览按大类分组 · 2026-12-18） |
| 356 | 批次356 新增锚（BUG-298 + BUG-299 修复 · 2026-12-17） |
| 355 | 批次355 新增锚（批355b mount_links 服务端链接挂载 UI（方案A）· 2026-12-17） |
| 352 | 批次352 新增锚（BUG-293 全库体检条带可点开明细 + BUG-294 快照卡/右栏响应式 + BUG-295 搜索落点文案 + BUG-296 事件基窗 200 + BUG-297 产出物探测竞态 · 2026-12-17） |
| 345 | 批次345 新增锚（BUG-290 跨端建链后被引用组不实时 + BUG-291 未连接提及页签验收口径收口 · 2026-12-16） |
| 344 | 批次344 新增锚（M2-F03 建节点结构路径口径派生 · 2026-12-16） |
| 336 | 批次336 新增锚（BUG-277 切模块不同步 + BUG-286 面试入口绕 b302 门面 + BUG-287 附件不同步资料库 · 2026-12-16） |
| 327 | 批次327 新增锚（BUG-285 关联枢纽待连接行「创建目标/一键激活」点击无响应 · 2026-12-16） |
| 323 | 批次323 新增锚（BUG-284 M7-F01 整场总结已入库但详情页重开不渲染 · 2026-12-16） |
| 321 | 批次321 新增锚（BUG-283 反推弹窗已失效(invalidated)关系被计入已关联组 · 2026-12-16） |
| 318 | 批次318 新增锚（BUG-282 verdict 白名单陈旧静态注 + 探测链路未生效 · 2026-12-16） |
| 316 | 批次316 新增锚（BUG-278 真实点击项目行不落 project_open + BUG-280/281 候选核查 · 2026-12-16） |
| 313 | 批次313 新增锚（BUG-275 M6-F11 反推入口主数据态不可达且数据源口径相反 · 2026-12-16） |
| 308 | 批次308 新增锚（BUG-273「查看原资料」跳转接线 + BUG-274 编辑入口寄生修复 · 2026-12-15） |
| 307 | 批次307 新增锚（BUG-110 重开两项：events.source_page 列 + 打开事件每对象 200 条滚动淘汰 · 2026-12-16） |
| 302 | 批次302 新增锚（M1-F10 最近足迹两栏补做 + BUG-180 一并核 · 2026-12-15） |
| 294 | 批次294 补充锚与缺陷模式（KM 增量 · 2026-12-15） |
| 292 | 批次292 新增锚（BUG-271 openNode 慢网就绪守卫 + BUG-272 blockTrash 命名误导 · 2026-12-15） |
| 284 | 批次284 新增锚（BUG-261 启动窗内命令面板被状态刷新连带自动隐藏 · 2026-12-15） |
| 281 | 批次281 新增锚（BUG-256 快照占位缓速出口 + BUG-265 模块加载器挂起兜底 · 2026-12-15） |
| 278 | 批次278 新增锚（BUG-266 节点复制双断点 P0 + BUG-267 材料删除签名不一致 P2 · 2026-12-15） |
| 276 | 批次276 新增锚（BUG-264 挂载面板冷启动首开分组标题行不渲染 · 2026-12-15） |
| 275 | 批次275 新增锚（BUG-262 合并弹窗下拉误选 + BUG-263 冲突文案主体错位/丢选择 · 2026-12-15） |
| 274 | 批次274 新增锚（BUG-259 同一条目二次转出后撤回入口消失 · 2026-12-15） |
| 272 | 批次272 新增锚（M8-F13 扩展：挂载大类归属+分组+链接挂载 · 2026-12-15） |
| 269 | 批次269 新增锚（BUG-269 模块加载慢判定阈值校准 · 决策=暂缓 · 2026-12-15） |
| 265 | 批次265 新增锚（BUG-257 请求层超时兜底 · 2026-12-14） |
| 262 | 批次262 新增锚（M8-F13 挂载条目说明与详情层 · 2026-12-14） |
| 258 | 批次258 新增锚（BUG-258 同模板重导入 [关联] 行 400「关联来源节点不存在」 · 2026-12-15） |
| 244 | 批次244 新增锚（BUG-246 回退修复 · 2026-12-14） |
| 238 | 近两日新增函数索引（批次238 补录 · 2026-12-14） |
### 批次344 新增锚（M2-F03 建节点结构路径口径派生 · 2026-12-16）

- mod-m2.js·结构路径派生（**全仓唯一**）｜`function zfM2StructuralPath(`｜口径：`nodes.path` 只承载结构路径 = `模块名 / 祖先「编号 标题」 / 自身「编号 标题」`，取数只认 `parent_id` 祖先链与节点自身 `number`/`title`，**绝不取用户手填的「位置说明」文本**（批次二十四单向口径）。祖先链在缓存里取不到（父节点未随本轮 `loadAll` 进来）时退化为「模块名 / 自身」，仍不掺任何用户文本
- mod-m2.js·建节点路径注入（**全仓唯一**）｜`function zfM2InstallCreateNodeWrapper(`｜包装 `window.ZF_API.createNode`（`app/api.js:702` 挂 `root.ZF_API = API`，app.js 第 6 行 `var API = window.ZF_API` 同一对象，故包装后 app.js 的 `API.createNode(...)` 调用被拦截——取属性在调用时求值）。调用方未给 `path` 时派生 `p_path` 再落库；门面不可用（`ZF_API` 缺失或非函数）则**不包装、不报错**，建节点退回改前行为（`path` 仍为 null）
- mod-m2.js·派生入口（**全仓唯一**）｜`function zfM2DeriveCreatePath(`｜入参 `{moduleId,parentId,number,title}` → 返回结构路径串；`moduleId` 缺省时回落到父节点的 `module_id`；探针 `window.ZF_M2.probe()`（version='b344'、wrapperInstalled、moduleCount、nodeCount、sampleStructuralPath、sampleStoredPath）
- app.js·模块注册｜`ZF_MOD_FILES` 数组内的 `'m2'`（app.js 第 11343 行，紧随 `'b274'` 之后）｜**app.js 本批只加这一行注册**，逻辑全部落在独立 `app/mod-m2.js`；`index.html` 冻结未动（289,862 B / sha256 `d61e0c218591a944f0c37882ae17e48f196366fbee140d579560f9b3f655724f`）
- **修前事实（批344 线上实测，2026-12-16）**：`app.js:4748` 建节点固定传 `path:null`；`fn_node_create` 收到 `p_path=null` 时服务端**不派生**，实测新节点落库 `path=null`（6/6 抽样全空）→ M2-F03 验收标准「新建后父节点子节点数 +1、**路径正确**」的「路径正确」不成立；`fn_nodes_rebuild_path` 在 36 份前端源码中**无直调点**（字典 §2.3 已记），指望后端补派生落空
- **本批只做前向修复，不做历史回填**：不回写存量 `path IS NULL` 行——回填会把顶层节点的 `path` 写成「模块名 / 自身」，而 app.js 的面包屑兜底（`else if (n.path) crumbs.push(n.path)`，第 2307 行）与书签路径行（995 / 1214 行）本就会**再拼一次模块名**，出现「模块名 / 模块名 / …」重复（种子节点上已是既有观感问题）；批量回填属产库写操作，需另行授权
- mod-project.js·门面就绪广播（**全仓唯一**）｜`document.dispatchEvent(new CustomEvent('zf:m6-ready'))`（mod-project.js IIFE 尾部、`init();` 之前，紧随 `window.ZF_M6 = {…}` 赋值）｜**修前线上事实（批344 实测，2026-12-16）**：`window.ZF_M6.openDetail.__zfb302` 始终不存在 → 真实坐标点击项目行只跳页不落 `project_open`、`v_events` 无该行、仪表盘「最近打开」首行不更新（BUG-278 原症状在线上复现）。**根因**：`mod-b302` 靠 `ZM.on('render')` 自愈补包（`function wrapOpeners(`），而 `mod-project.js` 在 `ZF_MOD_FILES` 顺序里排在 b302 **之后**执行，boot 最后一轮 `renderAll` 早于那次执行 → 补包窗口永久错过
- mod-b302.js·就绪广播补包（**全仓唯一**）｜`document.addEventListener('zf:m6-ready', …)`（mod-b302.js `ZM.define('b302')` 的 init 内，紧随首次 `wrapOpeners()`）｜两种加载顺序都覆盖：b302 先执行 → 其 init 的 `wrapOpeners()` 先包上；mod-project 先执行 → b302 的监听收到广播后补包。`wrapOpeners` 幂等（已有 `__zfb302` 标记即跳过），不重复发事件
- 冒烟｜`tests/smoke/node_create_path_check.cjs`（14 断言：源码锚可定位 9 项 / 页面加载与包装就位 / 真实坐标点击建节点并断言 `p_path` 字面等于「模块甲 / 1 根节点 / 1.1 中层节点 / 9.9 路径口径夹具」/`p_number`/`p_parent`/`p_title` / 「位置说明」文本不进 `p_path` 且落在 `fn_block_create` 的 `p_content` / 手填编号与标题提取编号等价 / 探针输出 / 零 pageerror 与 console error / index.html 冻结指纹）；红控 `M2_NO_FIX=1`（mod-m2.js 返回 404）→ **5 红**（T1、T2e、T4、T4b、T5），RPC 载荷里 `p_path: null` 字面复现改前事实
- 教训：**「口径写在字典里」不等于「口径在跑」**——`nodes.path` 的单向口径文档清楚，但真正写 `path` 的那一端（前端建节点时传什么）没人核过；派生责任必须在数据流上定位到「谁在写这个字段」，不能只读文档结论

### 批次336 新增锚（BUG-277 切模块不同步 + BUG-286 面试入口绕 b302 门面 + BUG-287 附件不同步资料库 · 2026-12-16）

- BUG-277(一般,TR-950)**根因**：app.js 模块卡点击入口（#page-dashboard 模块卡 gotoModule 路径）只赋 `current.moduleId`、不清 `current.nodeId`；姊妹项：`openNodeRaw` 只设 `current.nodeId` 不设 `current.moduleId`——跨模块点开节点树不换模块，且 `renderKnowledge()` 无模块归属校验 → 切模块后树新正文旧（残留他模块节点照渲）；点空模块时树空但正文仍是旧节点。**修法**（app/app.js）：①切模块入口赋 moduleId 后调 `function zoResetNodeToModule(`（grep 唯一）——复位 nodeId 为首节点或 null；②`renderKnowledge()` 头部加归属校验 `n.module_id !== current.moduleId → n=null`、回落首节点、无首节点走 `function renderKnowledgeEmptyState(` 且 `current.nodeId = null`（防残留他模块 Id 挂在 current 上）；③并入观察项：`zoQB36` 待确认区块（D.blocks 有但 DOM 无，`#block-pending` 内 `.zf-b336-qb` 行 + 徽标合并计数）；⑤姊妹项修法：`openNodeRaw` 内 nodeById 后同步 `current.moduleId = no.module_id`（线上 tests/smoke M3-2 实证：归属校验落地后，跨模块 openNode 不换模块会被回落掉、正文不含所点节点标题）；④it15 隐藏小节残留——`function pruneStaleBtools(`（mod-it15.js，grep 唯一）在 `paint()` 最前无条件清无 `data-block-id` 区块内旧 `.zf15-btools`（残留行 data-bid 指向上一节点区块，btag/bprop 会写错节点）。
- BUG-286(TR-952)**根因**：app.js m7Act 分发 `case 'open-session'` / `case 'open-question'` 直调内部函数，绕过 mod-b302 埋点包装的门面导出 → 三真实入口（面试库场次行 / 题目正文 p[data-m7-act=open-question] / 项目详情 b[data-zf-m6-act=open-question]）不落 interview_open。**修法**：①分发改经门面（锚 `zoS336` / `zoQ336` 变量，app.js），回落私有实现兜底；②mod-project.js hookM7 的 `M7.openQuestion.bind(M7)` 丢 `__zfb302` 函数属性 → 锚 `preBindMarked` 显式转移标记（防 b302 wrapOpeners 自愈重包失效）；③tests/smoke/smoke_b302.cjs 补 T8 三入口真实分发用例（注入元素+真实点击+断言 fn_event_add interview_open 落桩）——「入口绕门面」自此被冒烟拦截。**实测口径**：入口③（data-zf-m6-act，mod-project 分发）在修复前基线已通（该路径本就经门面导出），红控不红属预期；真正绕门面的是 app.js data-m7-act 两处（T8a/T8b 红字面复现 `clicked:true, calls:[]`）。委托绑定存活核对：m7Act 走 DELEGATED document 捕获层统一入口，动态容器重绘不丢，无需改。
- BUG-287(TR-962,M3-F12)**根因**：mod-it17.js 上传链只有 storageUpload→fn_attachment_register，全文件 0 处 fn_material* 调用——「附件同步进资料库」未实装。**修法**：锚 `function syncMaterial(`（mod-it17.js，grep 唯一）——register 成功回调内调 `fn_material_add`（p_title=附件名、p_type=image/other、p_is_sensitive=false）→ `fn_material_link`（p_node=上传节点、p_relation='derived'、p_note='附件同步：'+附件名）；失败仅 console.warn 不回滚不阻塞队列（资料同步是增强侧路，不得破坏既有 fn_node_trash 链）。
- 坑（本轮新踩）：①**注入测试元素若带应用真实类名（如 zf-iv-row），类 CSS 外边距会撑大命中框覆盖后续注入元素的坐标**——smoke_b302 T8b 点击曾实际落在 T8a 注入元素上（document 捕获探针实测 acts 只记到 open-session）；修法=每个用例点击后立即 `el.remove()`；②**冒烟一律用随机端口**——9931 被其他 task 的 static_srv 长期占用；③独立调试脚本放 /tmp 时 `DIST=__dirname` 会指向 /tmp（404 nf 白页），须显式指向仓库；④**render 钩的清理代码必须先于一切早退**——it15 paint() 有 pageActive()+curNode() 双早退，空模块/离开知识页时 paint 直接返回、nav 切页不重渲，清理只能趁每次 render 无条件执行（pruneStaleBtools 挂 paint 最前即为此）；⑤红控用例前置要自造「残留态」才有区分性——smoke_b336 T1 初版前置 nodeId=null 时基线靠既有「null→首节点」回落实测也绿，加 `api.current.nodeId=N_A2` 残留前置后基线才字面复现「树新正文旧（批336节点乙）」。
- **冒烟**：tools/smoke_b336.cjs（22 断言（含 T3c 跨模块 openNode 同步 moduleId，线上 M3-2 实证后补）：T0a~e 源码锚+冻结/T1 复位首节点/T2 空态三断言/T3 归属校验两向/T4 待确认区块+徽标/T5 btools 清理/T6 真实上传链三断言 waitForFileChooser/T7 BUG-286 复验/T8 零 JS 异常）；红控基线 f5c9c36（git archive /tmp/dist_b336_pre）17 红全程不中断（T3c 亦字面复现 moduleId 残留 M_B/树 0 行）（T1a/T1b 字面复现 nodeId 残留、T2abc 空态不清理、T4ab 待确认不进 DOM、T5 btools 残留 1、T6cd 零 material 调用、T7 零发射；T0e/T3b/T6ab/T8 绿属预期）。tools/smoke_b302.cjs 25/25（含新 T8a~d 四断言），红控基线 T8a/T8b 红。回归 b313 13/13、b316 13/13、b321 8/8、b323 10/10。

### 批次327 新增锚（BUG-285 关联枢纽待连接行「创建目标/一键激活」点击无响应 · 2026-12-16）

- BUG-285(严重,批315 QA 补验批E 实测判失败,TR-948)**根因**：app.js `renderRelations()`（锚 `function renderRelations()`）渲染「待连接」行时把两个动作按钮强制置成**坏态**——`act[0].disabled = true` / `act[1].textContent = '待接入'; act[1].disabled = true`；而唯一会恢复可用态并挂上 `data-zo-create-link` / `data-zo-activate-link` 的函数是 `b13Fix()`（锚 `function b13Fix()`），它**只在 `renderAll()` 里被调度**。真实点侧栏「关联」导航会走 `zoRelHookInit()`（锚 `function zoRelHookInit()`）在 document 捕获相位绑定的 `[data-route="relations"]` 点击 → `setTimeout(renderRelations, 30)` 重克隆模板行（=坏态），这条路径**不补跑 b13Fix** → 约 1.6s 后两个属性归零、按钮 disabled、文案回「待接入」，再点既无弹窗也无提示；跑 `ZF_MOD.api.render()`（=renderAll 全量重渲染）才恢复。QA 三段证据：真实点侧栏导航→约 1.6s 后属性归零/按钮 disabled/文案回退；真实点按钮→无任何反应；`ZF_MOD.api.render()` 后按钮恢复。
- **修法**（app/app.js 单文件，零 SQL、index.html 289,862 冻结、api.js 零改动、mod-* 零改动）：①`zoRelHookInit()` 的 30ms 回调在 `renderRelations()` 之后补 `try { b13Fix(); } catch (er) { console.error(er); }`（对齐 renderAll 的 renderRelations→b13Fix 调度模式，直接覆盖 QA 报告的复现路径）；②`renderRelations()` 的待连接行渲染循环改为**自己挂好可用态**（`act[0].disabled = false; act[0].dataset.zoCreateLink = String(i); act[0].textContent = '创建目标'` / `act[1].disabled = false; act[1].dataset.zoActivateLink = String(i); act[1].textContent = '激活关联'`）——从源头消除「坏态行」，凡走 `renderRelations()` 的路径（zoRelHookInit 的 30ms 重渲染 / `U.navigate` 包装器里的 renderRelations / `openNodeRaw`）都不再留下点不动的按钮；行下标 i 与 `D.links` 同序，`zoLinkByIndex(i)` / `zoCreateTarget(i)` / `zoActivate(i)` 按下标取链接，对齐不受影响。
- 坑：①**「渲染出坏态 + 靠另一个函数收尾修好」是隐式契约**——任何新增的 `renderRelations()` 调用点若不补 `b13Fix()` 就会复现本缺陷；根治要么在 renderRelations 内自挂可用态，要么每个调用点都补跑（②即是根治，①保留为对已报告路径的显式修复）；②`data-zo-create-link` / `data-zo-activate-link` 是 `zoCreateTarget` / `zoActivate` 的**唯一触发条件**（DELEGATED 数组 `['[data-zo-create-link]', …]` / `['[data-zo-activate-link]', …]`，分发器 `for (var i = 0; i < DELEGATED.length; i++)` 命中即 `return`），属性缺失 = 点击必然无响应，可据此反推「属性在 ⇒ 收尾修正确实跑过」；③**「待接入」文案本身就是坏态信号**——该文案只由 renderRelations 的坏态分支写入，b13Fix 会把它改回「激活关联」；④待连接行按钮模板（index.html:1159-1161，冻结）自带 `data-open="nodeModal"` / `data-activate`，与 `data-zo-*` 共存不冲突：`zoCreateTarget` 走 `window.ZF_UI.openModal('nodeModal')` 并预填 `#newNodeTitle`、注入 `#zfLinkHint`；模板上残留的 `[data-activate]` 假提示因分发器「命中即 return」且 `data-zo-activate-link` 被 unshift 到队首而不会被触发。
- **线上全链实测**（tools/live_probe_b285.cjs，12 断言全绿 LIVE_PROBE_B285_ALL_PASS，2026-12-16）：复用库内**已有活跃节点**做夹具对（不新建节点）→ 写一条待连接 → 导航前基线按钮可用 → **真实点侧栏「关联」**后两按钮保持 enabled、`data-zo-*` 有值、文案未被抹回「待接入」 → 「创建目标」点击弹 nodeModal 且标题预填（handler 真接线，非仅属性存在）→ 红控（人为造坏态后不导航时粘住 / 再真实导航后被修复）→「一键激活」点击后 `v_relations` 回读确认关联**真的建成**（不是只看 toast）→ 夹具即造即清残留 0 → 全程零未捕获 JS 异常。
- 新发现（当场补录）：①**「产库 fn_node_create 不可调用」是探针自造的假警报（已证伪）**——早前探针用 `mod.id` 传 moduleId，而模块对象**只有 `module_id`、没有 `id`**（`Object.keys` 实测：module_id/name/intro/note/sort_index/archived_at/node_count/done_count/last_updated）→ `p_module=undefined` 被 JSON 丢弃 → PostgREST 按 6 参签名找不到函数 → 报 PGRST202「Could not find the function public.fn_node_create(p_mastery, p_number, p_parent, p_path, p_status, p_title)」。用真实 `module_id` 重探（tools/dbg_node_create_res.cjs）：函数**被解析并执行**——模块 id 指向不存在 uuid → 报「模块不存在」；空标题 → 报「节点标题不能为空」；两次探针**均未落库、残留 0**（探针标题节点不进库、回收站无痕）。②**M4-F07「创建目标」→保存→自动建关联 这条腿在产库函数层是通的**（`zoLinkDone` 在 nodeModal 保存成功后按 `zoLinkStash` 建关联），但本批**未做端到端实测**（会造出软删节点进回收站，而库里无永久删除接口，只有 fn_node_trash/fn_node_restore），故只报「函数可用 + 校验可达」，**不宣称该链路已验收**。③**PGRST202 报错里列出的参数名就是排查线索**——它只列出你本次传参名拼出的候选签名；参数名拼错或漏传（少了带默认值的 p_module）会被当成「函数不存在」，下结论前必须先核对报错里的参数名与 api.js 的 `call()` 入参是否一致。④`fn_link_delete` 的 `p_from` 不能为 null（报「来源节点不能为空」），清理待连接必须带原 `from_node`。⑤**产库造夹具优先「复用已有活跃节点 + 写一条待连接 + 结束即删关系与待连接」**，不新建节点即可覆盖 M4 待连接全链路，且零残留。
- **部署**：commit `31700e0`（zoRelHookInit 补 b13Fix）+ 本批 renderRelations 源头修复（同一文件 app/app.js、净增 9 行）；零 SQL。

### 批次323 新增锚（BUG-284 M7-F01 整场总结已入库但详情页重开不渲染 · 2026-12-16）

- BUG-284(一般,批310 QA 补验批C 坐实,TR-947)**根因**：mod-b134.js `function paintDetail(` 只读 `S.ext` 缓存，`extLoad(true)` 仅 `function inject(`（编辑弹窗）路径调用——详情页首开/reload 重开后 `S.ext` 恒 null，`summaryOf` 落本机暂存（空）→ 空态「还没写整场复盘总结」+「未填」徽标常驻且幂等 key 不变永不重绘；保存链路（fn_interview_session_summary_set #41）本身正常，DB 层已持久化（QA 三段证据：保存后 REST v_interview_session_ext.review_summary 回读含标记、同刻编辑弹窗预填正确）。
- **修法**（mod-b134.js 单文件，零 SQL、index.html 289,862 冻结/app.js 零改动）：`paintDetail()` 内 `if (!sid) return;` 之后调 `function ensureExt(`——`S.ext && S.ext.ok !== null` 已有定论早退、`S.extBusy` 在途去重（防 MO 抖动并发）、失败退避重试上限 `EXT_RETRY_MAX=3`（间隔 `S.extTries*2000`ms，0s/2s/4s 三拍覆盖 ~6s 窗口）、就绪/终态回调主动 `paintDetail()` 重绘（幂等 key 防自激）；`ZF_B134` 导出补 `ensureExt`。
- 坑：①**探测型「数据就绪后重绘」在有失败终态的缓存上要回答「永久性失败怎么办」**——退避重试必须带上限，否则 PGRST 类永久失败（如 SQL 未执行）无限刷请求；终态失败后自愈链路=编辑弹窗 `extLoad(true)` 强制重探（冒烟 T6b 实证）；②**reload 后 hash 深链（#interviews/<id>）由 app.js zoM7BootHash 直渲详情不走列表路径**——冒烟 openDetail 必须先探详情直渲（`#interviewMain .zf-iv-detail [data-b134-summary]`）再回退列表路径，否则等列表行超时崩；③**冒烟断言「请求次数 ≥1 且 ≤2」防「重探成功但每帧刷请求」**——只断言 ≥1 会漏掉 MO 自激刷请求回归。
- **冒烟**：tools/smoke_b323.cjs（10 断言：T0a 源码锚/T0b index.html 冻结/T1 首开空态两侧不变量/T2 保存链路 RPC 桩恰 1 条/T3【核心区分】reload 重开渲染已入库全文且无「未填」「本机暂存」徽标/T4 ext 请求 ≥1 且 ≤2/T5 编辑弹窗预填回归/T6a ext 连续失败退避恰 3 次空态诚实/T6b 放开后编辑弹窗自愈/T7 零 JS 异常）；红控基线=修复前 HEAD（git archive 构造 /tmp/dist_b323_pre），T0a/T3/T4/T6a 预期红（T3 字面复现空态+「未填」、T4 请求 0 次、T6a 尝试 0 次）全程不中断，T1/T2/T5/T6b/T7 两侧不变量保持绿。

### 批次345 新增锚（BUG-290 跨端建链后被引用组不实时 + BUG-291 未连接提及页签验收口径收口 · 2026-12-16）

- **BUG-290(一般,M4-F13-①,批342 QA 实测)** 根因：`D.relations` 只在 `loadAll()` 装载一次，本端建链走 loadAll 全量重载能看到，他端（另一浏览器/另一页签 UI 建链、REST 直写）没有任何重取通道——批342 实测 REST 建链后双页轮询 18 次（7.8s）均 false，切页签/切取数节点强制重渲染仍不出现。修法（新模块 `app/mod-b290.js`，零 SQL、index.html 不动）：v_relations 轻量轮询（默认 4s，`window.ZF_B290_MS` hook，>0 且 <120000 生效），`sigOf`（id/from_node/to_node/type/note/created_at 顺序拼接）与内存签名比对，有差才替换 `D.relations` 并精准重渲：`MF.api.renderRelations`（app.js 本体函数，批345 经 MF.api 暴露——**刻意不走 renderAll**，避免打断知识页编辑态；BUG-285 的待连接行操作恢复逻辑就在 renderRelations 内，不复发）+ `#navRelCount` + `ZM.emit('render')`（it13 被引用榜/b236 等关联消费方同拍刷新）。单拍 10s 超时兜底（`TICK_TIMEOUT`，挂起一拍不得卡死轮询）；失败静默下拍重试。探针 `window.ZF_B290{ticks,repaints,lastOk,lastErr}`。边界：只覆盖 v_relations 正式关联，待连接（v_links）跨端口径不在本缺陷范围；轮询最坏可见延迟≈一个间隔+一次请求（默认约 4~5s），非 Realtime 推送。
- **BUG-291(口径类,M4-F13-③)** 验收口径=「MVP 不显示或标『即将支持』且不可点」，实测页签 display:flex、pointerEvents:auto、可点并由 mod-it04 注入候选面板。修法（`app/mod-it04.js` + app.js 占位文案，**it04 功能本体一行未删**）：新增 `function featureOn()`（=`window.ZF_IT04_ENABLE === true`，加载前补置 flag 即恢复原启用行为，是否正式纳入需求待用户拍板）；`switchTo()` 首行门控；`ensureTab()` 在**面板创建分支之前**门控——`if (!featureOn()) { if (tab) enforceDisabled(tab); return null; }`（绿侧首轮曾漏：页签未渲染时穿透到面板创建分支）；`enforceDisabled(tab)`=disabled+aria-disabled+data-zf-tab-disabled+innerHTML「未连接提及（即将支持）」+title，幂等（每次 render 收敛同一终态）；app.js 占位渲染文案同步改「未连接提及（即将支持）」（原「MVP 不启用」）。
- **批342 次发现核对结论（UI 建链生成待连接而非正式关联）**：**不属实，属 QA 测法假象**——relationModal 高于 900px 视口时 #saveRelationBtn 在视口外（实测 cy=979.8 > 900），elementFromPoint=null、真实坐标点击落空，弹窗不关无 toast；把按钮 scrollIntoView 后真实点击，目标精确命中（批次追溯链路=节点 4.1）即走 fn_relation_create 生成正式关联 0302→0402（tools/live_check_b345.cjs T6 红绿两侧同绿实证）。「目标不存在时=保存为待连接」是 index.html 弹窗既有下拉语义，QA 观察到的待连接行应为其操作时目标未精确命中的产物。
- **坑（本批实录）**：①**真实坐标点击前必须先 scrollIntoView 再量再点**——弹窗高过视口时按钮在视口外，rect 中心坐标数学正确但物理上点不到（KM 可见性前置判据的视口内盒一条就是防这个）；②**轮询类修复不得按 document.visibilityState 跳拍**——跨端同步的「另一端」恰恰是后台页签，hidden 恒跳拍=修复失效（T9 红转绿即删此跳拍）；浏览器自会对后台定时器降频，inflight 单飞已防堆积；③**live_check 脚本环境变量是 SMOKE_BASE 不是 BASE**——传错变量名静默回落线上站，红绿全反（本批一次「绿跑 5 红」实为误打线上），跑前先看脚本头部跑法注释；④live_check 环境变量传错导致误打线上时，写入型夹具的 finally 清退与 T11 零残留断言是最后一道防线，必须保绿。
- **冒烟/复验**：`tools/live_check_b345.cjs`（写入型，12 断言，环境变量同 tests/smoke）：T0-T2 双端就位；T3/T4 BUG-291 页签终态+真实点击无反应；T5/T6 建链弹窗+正式关联口径；T7 写路①（A 端 UI 建链→B 端被引用组 ≤12s 免刷新出现）；T8-T10 写路②（页内 RPC 直写→A 端被引用组+B 端出边组同拍出现）；T11 夹具零残留；T12 双页零 pageerror。绿版（本地 serve 修复版）12/12；红控基线=/tmp/dist_b345_pre（git archive 修复前 HEAD a68520d 构造），T3/T4/T7/T9/T10 预期红（T3 字面复现 disabled:false/pointerEvents:auto/「未连接提及」，T4 点击激活+面板注入，T7/T9/T10 对端不出现）全程不中断，T6 红绿同绿（保存链行为本就正确，非区分用例）。门禁 tests/smoke/smoke.cjs 修复版本地 serve 44/44。

### 批次321 新增锚（BUG-283 反推弹窗已失效(invalidated)关系被计入已关联组 · 2026-12-16）

- BUG-283(一般/P2,批314 QA 复验 BUG-275 时新发现,TR-945)**根因**：api.js 反推两读（`projectOrphanQuestions: function` / `projectReverseQuestions: function`）查 v_interview_relations 只加 `project_id=not.is.null`，缺 `invalidated_at=is.null`——项目软删（fn_project_delete）会把其关系行打失效标记，失效行把题目挤出「尚未归属」组、并把已删项目名标为「已关联：…」。修法：两处查询各补 `&invalidated_at=is.null`（grep `project_id=not.is.null` 恰 2 命中）；mod-project.js `openReverse` 的旧缓存回落调同一个 projectOrphanQuestions，同受修复，无需另改。零 SQL、index.html/app.js/mod-project.js 零改动。
- 口径判定基准：弹窗两组计数 = 库内**有效关系**（invalidated_at 为空）口径；删除项目走应用内路径后，其题目回到未归属组。
- 坑：①**mock 桩必须按 PostgREST 语义解析 query**——invalidated_at=is.null 仅当请求带该参数时才过滤，否则旧版不带参数照样拿到失效行、红控无区分性；②已删项目名能显示是因为 pname 取自 M6.rows 全量行（v_projects 含已删行），红控桩里已删项目要留在 v_projects 夹具里才能字面复现「已关联：已删除的夹具项目」。
- **冒烟**：tools/smoke_b321.cjs（8 断言：源码锚/主数据态活跃列表 1 行/弹窗两组有效口径+已删项目名不出现/请求 URL 证据/旧缓存回落同口径/BUG-193 闸不变量/零异常）；红控基线=修复前 HEAD（git archive 构造 /tmp/dist_b321_pre），T0a/T2/T3/T4 预期红（T2 字面复现「已关联（2）含已删项目名、未归属（1）」）全程不中断，T0b/T1/T5/T6 绿。
- **线上全链实测**（tools/live_check_b321.cjs，16 断言全绿 LIVE_CHECK_B321_PASS，2026-12-15）：建夹具项目→关联未归属题→重载开弹窗（已关联（3）含夹具题并标注夹具项目名，与 REST 有效口径逐拍一致）→fn_project_delete 软删（REST 证 invalidated_at 置位）→重载再开弹窗（夹具题回归未归属（3）、已删项目名完全消失、已关联（2））；raw 口径全程对照（4/1）证修复后弹窗不再采用。
- 新发现（当场补录）：①**fn_project_purge 的 p_confirm 必须逐字传 'PURGE'**（传项目名报「确认参数不正确：p_confirm 必须为 PURGE」）；②**purge 有 30 天保留期闸**——软删未满 30 天报「未满 30 天保留期（删除于 …），暂不能物理清理」，夹具清理的合法终态=软删（应用内删除路径），物理清理由保留期到期后执行；③**raw 口径按题目去重**——夹具题测前已有失效关系时，再新增一条失效关系不改 raw 题目数，EXP2 类断言的期望值必须按「去重后题目集合」推，不能按关系行数推；④mod-m6 的 M6-F02 日期闸 wrapProjectUpsert 拦一切 projectUpsert 调用（含页面内 API 直调）——脚本化建项目必须显式传 start_date/end_date，否则报「开始日期与结束日期均为必填（M6-F02）」。

### 批次318 新增锚（BUG-282 verdict 白名单陈旧静态注 + 探测链路未生效 · 2026-12-16）

- BUG-282(一般,批303 界面终验连带发现)「矛盾待裁决」编辑弹窗 verdict 字段静态注「（白名单待放开，未放行时暂不落库）」在白名单放行、值已落库后仍显示 + `ZF_LK23.state.verdictAllowed` 恒 null、`extraKeys['矛盾待裁决']` 为 {}。**双根因**：①`fn_relation_extra_keys` 产库返回纯字符串数组，旧写法 `r.keys || r.items` 先取到 `Array.prototype.keys` 方法（真值），keys 落成函数体、`indexOf` 抛 TypeError 被 .catch 吞掉——extraKeys[t] 存函数（JSON 序列化显 {}）、verdictAllowed 永停 null；②更深层：**probeExtraKeys 全生命周期只在模块 init 调用一次，而 init 先于登录执行**，`call()`→`guard()` 无会话抛 AuthError 被同一 .catch 吞掉，探测请求从未发到网络（RPC 日志实证只有手动直调那一条），即使解析修对 verdictAllowed 也永停 null。修法（app/mod-it23.js 单文件，app.js 零注册改动）：①解析先 `Array.isArray(r)`，对象形态再确认 .keys/.items 确为数组；②静态注改按 `state.verdictAllowed !== true` 条件渲染并加 `.zf23-sqlonly-note` 类标记，探测落地后 `refreshSqlOnlyNotes()` 原地切 display（不重建容器、不动已填值、幂等防自激 MO）；③**未知态复探双挂点**——ZM.on('render') 回调首行（登录后 boot→renderAll→emit('render') 必到）与 prefillTypeFields 弹窗预填路径，仅 `verdictAllowed === null` 触发（false 是定论不重探），失败保持 null 下轮 render 自愈
- 坑：①**「探测型一次性 init 调用」在有锁屏的 app 里必死于 guard() AuthError**——凡 init 期发 RPC 的模块都要回答「未登录时这次调用去哪了」；自愈挂点首选 render 广播（登录后必发）+ 用户动作路径（弹窗预填）；②数组的 `.keys` 是方法不是数据——对 RPC 返回值取键集一律先 Array.isArray；③冒烟同一 data-zf-rel-edit 可能命中多处入口（节点页卡片 0×0 隐藏实例 vs 关联枢纽可见实例），点击前必须遍历挑「可见且 elementFromPoint 命中自身」的实例，否则点击落空弹窗永不打开

### 批次316 新增锚（BUG-278 真实点击项目行不落 project_open + BUG-280/281 候选核查 · 2026-12-16）

- **BUG-278 根因与修法**：mod-project.js `function bind()` 的 document 捕获监听（点击 + keydown 两路）直调闭包内私有 `openDetail`，绕过 mod-b302 装在 `window.ZF_M6.openDetail` 上的 project_open 发射包装——真实点击项目行跳转正常但事件不落库、「最近打开」不置首位；正控 `window.ZF_M6.openDetail()` 则正常。修法=新增 `function openDetailViaFacade(`（mod-project.js 内唯一，grep 锚 `openDetailViaFacade`）：经 `window.ZF_M6.openDetail` 门面调用、门面未就位回落私有实现；bind() 点击/keydown 两路改调之。**route()（popstate/hashchange 深链）仍调私有 openDetail 不发射**——历史遍历不记「打开」，属既有语义未改；b142 replayPopDeep 走门面本就发射。
- **教训（门面包装绕路自检）**：凡「模块 A 在 window 门面上包装发射/拦截、模块 B 持有同函数闭包内私有引用」的组合，B 的事件入口必须经门面调用——闭包内直调私有实现会静默绕过包装。自查：grep 包装目标函数名在 B 文件内的全部调用点，区分「定义门面导出」与「事件入口调用」两类，入口类必须走 `window.<facade>`。
- **BUG-280/281 核查结论（候选观察→不属实，建议关闭）**：两条同为「服务端已提交 ≠ 客户端当帧收敛」的观察窗口径问题。①BUG-280 书签弹窗：mod-b74 `applyBookmark` 成功分支 `.then` **首行即 `U.close('zf22BookmarkModal')`**（toast/refresh 之前），关闭随 RPC 响应微任务同步发生——QA 经 v_events 看到服务端落库时响应尚在回程，当帧采样弹窗未关属合法窗口。②BUG-281 角色徽标：it10 change 成功 → toast → `ZM.api.refresh()`（b112 包装：先 extLoad(true) 重拉 v_node_ext → loadAll 11 路 → renderAll → ZM emit('render') → it10 paint 重绘徽标/下拉）——重绘在整条刷新链尾，观察窗内采到旧值属合法窗口。两条均以线上实测收敛时间佐证（tools/live_probe_b316.cjs，真实账号受控写入+测后恢复原状）：**280 弹窗于保存点击后 289ms 收敛关闭、事件 1.2s 落库**（PROBE_280_ALL_PASS 15 断言）；**281 角色两方向变更 2.3s/2.0s 内 tag+下拉收敛重绘、终态=普通**（PROBE_281_ALL_PASS 10 断言）。
- **冒烟**：tools/smoke_b316.cjs（13 断言：源码锚/真实坐标点击落 project_open/键盘 Enter 同路径/打开栏首位置换/门面缺席回落/node_open·interview_open 不回退/零异常）；红控基线=改前快照（dist_b316_pre，git show 0336a34:app/mod-project.js 可复原），T0a/T1c/T2/T3 预期红（T3 字面复现「点击后首位停留旧 node_open」）全程不中断，T4/T5/T6 绿。

### 批次313 新增锚（BUG-275 M6-F11 反推入口主数据态不可达且数据源口径相反 · 2026-12-16）

- BUG-275(严重,批312 QA 补验批D 实测判失败,TR-936)**双根因**：①反推入口只在项目库真空态渲染——paintRows 空态分支独有 `data-zf-m6-act="reverse"`，主数据态（产库 23 项目）入口数 0；②数据源 `projectOrphanQuestions()` 按定义剔除已有项目关联的问题，与 M6-F11「反推入口带出已关联问题」口径相反。修法（app/mod-project.js + app/api.js，零 SQL、index.html/app.js 零改动）：①`filterBarHtml` 工具栏常驻「从面试问题反推项目」（锚 `function filterBarHtml`，段内 `data-zf-m6-act="reverse"` 唯一命中；分发走 bind() document 捕获监听既有 `case 'reverse'`，无需新绑定；真空态空态按钮保留双入口）；②api.js 新增 `projectReverseQuestions: function`（唯一命中）——同视图同过滤两读（v_interview_questions 软删过滤 + v_interview_relations 项目端点），浏览器侧按 question_id 分 `{orphan, linked}` 两组，linked 行附 `linked_projects` id 数组；`projectOrphanQuestions` 原语义保留；③`openReverse` 改两组渲染（「尚未归属项目的面试问题（N）」/「已关联项目的面试问题（N）」，同名 radio 跨组单选、默认选中首个未归属，已关联行按 M6.rows 标注项目名），并对 projectReverseQuestions 缺席（旧缓存 api.js）回落 orphan 口径不失效；提交流 submitReverse 零改动（BUG-193 关联说明闸、mod-m6 注入日期闸 #zfM6RvStart/#zfM6RvEnd 均不动）
- 坑：①**反推弹窗的日期必填闸不在 mod-project.js**——mod-m6 `injectReverseDates` 在 `#zfM6RvName` 的 label 后 afterend 注入日期输入、`wrapProjectUpsert` 读 DOM 日期兜底拦截；反推弹窗正文重排时 `#zfM6RvName` 及其 label 结构必须保留，否则闸失效或误拦；②**入口类断言必须分「有数据/空态」两态各跑一次**（手册七·25 条同源）；③弹窗 radio 跨组单选用同一 name 即可，无需额外状态
- **冒烟**：tools/smoke_b313.cjs（13 断言：源码锚/主数据态入口可见性前置判据+真实坐标点击开弹窗/两组标题与已关联项目名标注/选已关联 Q2 走完 fn_project_upsert→fn_relation_create_to_project 落库/关联说明闸不变量/projectReverseQuestions 缺席回落/零异常）；红控基线=修复前 HEAD（git archive 构造 /tmp/dist_b313_pre），T0a/T0b/T1b/T1c/T2a/T2b/T2c/T3/T5 预期红（T1b `found:false`、T2c 真空态 `n:1` 字面复现口径相反）全程不中断，T0c/T1a/T4/T6 绿

### 批次308 新增锚（BUG-273「查看原资料」跳转接线 + BUG-274 编辑入口寄生修复 · 2026-12-15）

- BUG-273(一般,M2-F01 验收硬缺口)模块页原始总大纲区「查看原资料」=index.html:1042 data-toast 占位（BUG-049 占位未接线前科同类）。**模块↔资料无直接外键**：接线链路=当前模块存活节点 id→v_material_links(relation='derived')反查（产库实测 14 链接/13 derived，mat→mod 映射真实存在，如 mat 0fd74421→mod a1b2c3d4 ×3）；回退=batches.created_module_ids 含当前模块→b113 导入留档资料「导入原稿·批次 <batch_id>」标题前缀；两路皆空=诚实 toast「库内未记录本模块的来源资料」仍跳收件箱，**不冒充定位成功**。验收口径=真实点击→#page-inbox active+resourceView 可见+目标行 [data-zf-material-open] 存在+琥珀高亮
- BUG-274(轻微)评估结论=**真缺陷非夹具假象**：产库 REST 实测 19 存活节点 12 个无「我的理解」区块（8 个零区块），含 2026-12-04 种子节点（缺陷分类与追溯/批次追溯链路/指标口径与原子指标等，非 QA 夹具）；真实可达路径三条——①UI 新建节点空白骨架（app.js:4600 `if (skel === 'blank') return afterPos;` 只建可选位置说明块）②导入模板不含「我的理解」标题行（fn_skeleton_apply 只写标题不写占位正文）③直接 API。修法=结构性入口注入节点操作栏（非 b95 事后救援的替代，两路并存）；评估依据同时留在 mod-b274.js 头注释
- 坑：①**ZM.define 第二参是对象 {init:fn} 不是工厂函数**——写成 ZM.define('x',function(MF){...}) 静默不执行（函数无 .init），首轮冒烟 T1~T4 全红即此；②**MF.api.D 与 MF.api.current 都是数据对象不是函数**（`A.D.nodes`/`A.current.moduleId`，批205/302 同坑三连踩）；③batches 表 REST 直读权限未证实——resolveByBatch 必须先走 D.batches 缓存（随 loadAll 已拉），REST 只作兜底且 catch 归 null；④chip「全部资料」的 data-zf-mat-type 属性由 zoB18Init 运行时注入，未注入窗口选择器须按文案兜底

### 批次307 新增锚（BUG-110 重开两项：events.source_page 列 + 打开事件每对象 200 条滚动淘汰 · 2026-12-16）

- **SQL #48（4.29→4.30；**2026-12-16 04:45 由总调度直连生产库 COMMIT 执行，TR-941，回填 612 行、probe 删 2 行**，见批307 交付评论；执行侧纠偏见本段末「v_events detail 三键剥离纪律」条）**：§1 `events add column source_page text`；§2 存量回填 `coalesce(detail.source_page, detail.route)`（回填不了保持 NULL 不造数，PGlite 实测回填 2 类、edit/status_change 跳过）；§3 BEFORE INSERT 触发器 `fn_events_source_page_fill`（NEW.source_page→detail.source_page→detail.route 优先级兜底，**不改 fn_event_add/fn_node_open 签名**，覆盖含直插的全部写入路径）；§4 AFTER INSERT 触发器 `fn_events_prune_open`——仅 node_open/project_open/interview_open 按 (object_type, object_id, action) 分组 `row_number() over (order by created_at desc, id desc)` 保留最新 `config.event_retention` 条（jsonb 读取 trim(both '"')、缺省/异常兜底 200），`object_id is not distinct from` 兜 NULL 分组，部分索引 `idx_events_open_obj`；§5 批302 probe 垃圾 DELETE（detail->>'probe'='true'，首跑期望 2 行/幂等重入期望 0 行，链库实证确为 2 行 project_open+interview_open 于 nil UUID）；§6 v_events DROP+CREATE——**原 7 列逐位保持、source_page 追加第 8 列**（列序链库实证 id,object_type,object_id,action,detail,created_at,old_status），DROP 前有依赖即报错整事务回滚（天然守卫不 cascade），旧定义/属主/reloptions/grants 备份进 `config.sql48_report`，重建后 `grant select to authenticated`、security_invoker 按备份条件恢复；§7 自检（打开类 201→200 且最旧 seq=2、source_page 填充、非打开类 201 零淘汰、v_events 出列+授权、夹具清理=401 行归零）；§8 schema_version→4.30 + sql48_report 记账。版本闸 v2 白名单只接受 4.29/4.30。
- **前端配套（mod-b302.js `function emitOpen(`，本批唯一前端改动）**：detail 显式携带 `source_page`（与 route 同值 projects/interviews）——SQL 未执行时无害（detail 内多一键），执行后触发器以 detail.source_page 优先回填列；node_open 链路（api.js `nodeOpen:`→fn_node_open，detail.route='knowledge'）由服务端触发器覆盖，前端零改动。
- **链库前置探测（2026-12-16 只读实证）**：`select=source_page`→400 42703（列不存在铁证）；v_events 7 列无 source_page；fn_stats.schemaVersion='4.29'；probe 垃圾经 v_events 实查=2 行；config 表对 authenticated 42501 不可直读（schema_version 探针走 fn_stats，event_retention 由 SQL 函数内读取带 200 兜底）。
- **自测证据**：PGlite（WASM PG）产库同构 scratch 24/24 PASS（红控补丁前 201 条零淘汰+无 source_page 列；补丁后 201→200 最旧 seq=2、object_id=NULL 分组同样淘汰、event_retention=5 即时生效、幂等重入 probe=0、版本闸拦 4.28 整体回滚）——脚本 tools/ 不入库，随批307 交付评论存档；smoke_b302 扩展 T5e（detail.source_page 断言）修复版 21/21×2，红控 HEAD 旧版 T5e 独红（字面 detail 无 source_page）全程不中断。

- **v_events detail 三键剥离纪律（总调度批307 执行侧纠偏补记，必守）**：`v_events` 的 `detail` 列**必须**保持旧定义的三键剥离子查询 `((coalesce(e.detail,'{}'::jsonb)-'content')-'body')-'answer' as detail`，**不得直取 `e.detail`**——authenticated 直查 v_events 会带出 content/body/answer 正文大字段。批307 #48 草稿曾漏带（草稿 §6 直取 `e.detail`），总调度执行时回读比对 view_backup_before 发现并当场 `create or replace` 恢复（8 列不变、grants/owner 随 replace 保留），补记 `config.sql48_report.view_detail_strip_fix`。**后续任何重建 v_events 的 SQL 都必须带这个子查询；重建前把 `pg_get_viewdef` 的列表达式逐位比对，不能只看列名清单**。

### 批次302 新增锚（M1-F10 最近足迹两栏补做 + BUG-180 一并核 · 2026-12-15）

- **v_events 列口径（批302 全量探针实证）**：仅 action/created_at/detail/id/object_id/object_type/old_status 七列——**无 source_page、无 detail_json 独立列**；事件来源页只可能藏在 detail.route（node_open 有 route:'knowledge'）。BUG-110 描述的「source_page 列不存在」仍然属实（库侧未加列）；「每对象 200 条滚动淘汰」未实现（mod-b75.js 头注释明示「SQL 侧缺口：本批只报告不起草」）
- **fn_event_add 对象白名单（探针实证）**：p_object='project'/'interview' 接受落库（v_events object_type 原样存 project/interview）；p_object='nodes' 直写被服务端**静默跳过**（200 但不落行，函数注释 "external_trigger_on_nodes"）——节点打开事件唯一入口是 fn_node_open（api.js `nodeOpen: function` 自带 PGRST202 回退）
- **v_node_ext 只有三列**：id/node_role/rev——**没有 title**（IT-10 探测勿 select title，42703）
- **统计视图真名是 v_module_stats**（api.js `modules: function`），v_modules 不存在（PGRST205）
- **index.html navigate() 只切 page 类不触发 renderAll**（`function navigate(route)` 仅 classList.toggle + pushState）——任何「进某页要重绘/拉新」的模块必须 MutationObserver 盯目标页 attributes[class] 或绑 hashchange，不能只挂 ZM.on('render')
- **mod-project.js 加载时序**：app.js 尾部注入器 `s.src="app/mod-project.js"` 在 ZF_MOD_FILES 全部模块之后执行——模块 init 时刻 window.ZF_M6 不存在属预期；且 mod-project.js `function hookM7(` 会整体重赋值 window.ZF_M7.openQuestion（不保留任何包装标记）——包装 ZF_M6/ZF_M7 入口的模块必须「每次 render/激活按标记自愈重包」，不能设一次性已包装总闸
- **fn_relation_extra_keys('矛盾待裁决') 线上已含 verdict/verdict_at**（BUG-197 SQL #27 库侧实证，8 键全：conflict/a_value/b_value/deadline/confidence/meta/verdict/verdict_at）；mod-it23 探测到白名单即自动激活裁决两键
- **v_events 无 order 参数时返回序不定**（探针分布统计务必带 order=created_at.desc，否则拿到的不是最新窗口）

### 批次294 补充锚与缺陷模式（KM 增量 · 2026-12-15）

- `blockTrashList`｜`api.js`（grep `blockTrashList`）｜**回收站只读列表**接口（`read('v_block_trash','select=*&order=trashed_at.desc&limit=50')`，传参被忽略）；真实删除是 `blockDelete()` → `fn_block_delete`（软删入回收站）。`blockTrash` 保留为 `@deprecated` 别名、指向同一实现（防既有脚本/文档引用断裂），仓库内唯一实调点 `app.js` 的 `zoBlockTrashRender` 已改用新名。写自动化时「取列表」用它、「执行删除」用 blockDelete，两者不可混
- `fn_material_delete` v2｜SQL #47（4.28→4.29，2026-12-15 15:5x 生产库已执行，TR-916；见批287 交付评论）｜v1→v2 差异：① **链接守卫**——存在任一 `material_links` 关联即 400 P0001「请先解除全部关联」，材料不动；② **确认串闸**——`p_confirm` 必须逐字等于资料名，否则 400 P0001「确认串与资料名不一致」；③ 不存在/已删 id → `{deleted:false, already:true}` 幂等；④ 正常删除 → `deleted:true` + material_id。**二参签名不变、前端零改动**；二参空探（`{p_material:null,p_confirm:''}`）仍 200 且带 `already:true`，前端 `probeMat` 以此作删除按钮激活条件。批291 端到端复验 6/6 PASS（TR-917）
- 缺陷模式①·慢网就绪判据（BUG-271 家族）｜判据取 `D.modules` / `D.nodes` **是否为非空数组**（`Array.isArray(x) && x.length > 0`）；**`D.blocks` 是对象、恒不为数组，拿它当「数据已就绪」判据永远为假 → 守卫空转**。同族教训：字面量必须与消费方解构形状对齐（见本手册批292 BUG-271 行）
- 缺陷模式②·函数名探错假象（BUG-270 / BUG-267 家族）｜批量探测「某函数在不在」时写错函数名（批286 探 `fn_material_del` / `fn_material_purge` / `fn_material_trash`）→ 全部 404 PGRST202 → 得出「库内无此函数」的假结论；实际 `fn_material_delete` 一直在库（SQL #39），真缺口只是两道守卫。判据要求：函数名逐个对齐数据字典 RPC 清单，**同名函数的参数名/参数个数写错会制造同样的 404**
- 教训：**404 是「函数名 × 参数组合」的结论，不是「功能存在性」结论**——凡据 404 判缺件，先回数据字典核对函数名与签名再下结论（先例已核实：TR-900（批273，2026-12-15，记录 `reczz28lg0AWoLd3`）CP7 实测 `fn_material_delete` 实已部署、404 系探测参数名失配假象）

### 批次292 新增锚（BUG-271 openNode 慢网就绪守卫 + BUG-272 blockTrash 命名误导 · 2026-12-15）

- BUG-271(一般)慢网刷新后立即打开节点抛 TypeError: Cannot read properties of undefined (reading 'filter'):根因=**var D 字面量不含 active/modulesActive,两键只在 loadAll() 内赋值**——有会话时 start() 不落锁(页面可交互),boot 的 await 链(schema→loadAll)在慢网要走数秒,窗口内经命令面板(API.search 服务端返回,不等 loadAll)或任一 openNode 入口点节点,renderKnowledge 首行 moduleNodes() 即 `D.active.filter` 对 undefined 取 .filter。QA 归因「模块脚本未下载完成」是相关性非因果——真窗口是**数据未就绪**(模块脚本只是同窗伴影)。修法双层:①字面量补两空键(t=0 即不可能抛,模块脚本未到达的残余窗口也兜住);②mod-b271(ZF_MOD_FILES 首位)就绪守卫(判据/拦截/排队/重放见模块行)。**教训:凡「字面量只初始化部分键、loadAll 内再补」的数据缓存,首屏消费链(渲染函数)拿到的就是形状残缺对象——字面量必须与消费方解构形状对齐**(同 b205 baseLoaded「窗口就绪了吗」教训家族)
- BUG-272(建议)ZF_API.blockTrash 命名误导:实为 `read('v_block_trash','select=*&order=trashed_at.desc&limit=50')` 只读回收站列表(参数被忽略),真实删除是 blockDelete()→fn_block_delete(软删入回收站)——QA 自动化按名调用致删不掉。修法=改名 `blockTrashList: function`+旧名保留 `@deprecated` 别名(同一实现,防既有脚本/文档引用断裂),仓库内引用点(仅 app.js zoBlockTrashRender 一处实调)同步更新
- 冒烟红控｜`tools/smoke_b292.cjs`(本地桩,15 断言:v_nodes 全量拉取延迟 WIN_DELAY(默认 5000)拉开加载窗——schema 探测(select=id&limit=1)立即回、全量(select=*)才延迟;T0a-T0e 源码锚;场景A 命令面板搜「夹具」真实点击 .command-result→T1 无 filter TypeError+nodeId 未动/T2 降级 toast+blocked≥1;场景B T3 ZM.api.openNode 不抛入队;场景C T4 合成 .tree-node[data-node-id] 真实点击截停入队/T5 数据到位自动重放 nodeId=n2+replayed≥1+queued 清空;场景D T6/T7 就绪后包装与真实树点击直通(guarded 冻结,探针缺失容忍=两侧不变量);场景E T8/T9 BUG-272 双函数等价+各 1 次 v_block_trash 只读 GET+零 fn_block_delete;T10 零 JS 异常);红控基线 git archive b3a46085(修复前)→/tmp/dist_b292_pre 12 红全程不中断——T1 字面复现 `pageerror:Cannot read properties of undefined (reading 'filter')`+T3 evaluate 路同字面+T8/T9 blockTrashList undefined+T10 复现错误必然红(基线记录缺陷,属预期),T0d/T6/T7 两侧绿

### 批次284 新增锚（BUG-261 启动窗内命令面板被状态刷新连带自动隐藏 · 2026-12-15）

- app.js·启动窗面板驻留｜`function bootNavKeepModals(`（紧贴 `async function boot(` 前）｜**根因**（线上只读探针 tools/live_probe_b284.cjs hidden setter 拦截坐实）：登录完成后 loadAll/模块链未稳的启动窗内，用户 Ctrl+K 打开 #commandModal，boot() 收尾的程序化 `nav('dashboard')`/深链回放走冻结页 `navigate()`（index.html:1393，其内部 `closeModals()` 对 `.modal-backdrop` 一刀切），把面板连带 hidden——瞬现即收；启动稳定后无此问题（窗外无程序化导航）。**修法**：boot 内全部导航点（M7 深链失败回放 `nav('interviews')`、`nav('dashboard')`+`nav(bootDeep)` 合并一次）经 `bootNavKeepModals(fn)`——导航前快照在场可见 `.modal-backdrop`、导航后原样恢复 `hidden=false` 并把焦点还原给快照时 activeElement（有 id 才还原）；面板打开态由 MutationObserver 自动重渲 renderCommand，无残留。**窗外零变化**：不改冻结页、不动 closeModals 本体、不碰 BUG-250/251 占位契约与 BUG-256/265 失败出口
- 冒烟｜tools/smoke_b284.cjs（13 断言：源码锚/index 冻结/启动窗内 Ctrl+K 开面板出搜索结果后 boot nav 前后 6s 采样 hidden 恒 false/焦点还原 #commandInput/启动窗外 Esc 关+CtrlK 再开+驻留 3s+关键词搜索渲染+点结果关面板/BUG-250/251 快照占位与收敛契约/零 JS 异常）；红控 `SMOKE_DIST=/tmp/dist_b284_pre`（`git archive dde41eb`）实测 **3 红**（T0a/T1b/T2，T1b 字面复现 nav 后 hidden=true、30 次采样时间轴全 1、焦点丢失），两侧皆绿=T0b/T1a/T3~T10
- 教训：**启动窗内的「当前态」UI 判定同样要按时间轴**——程序化导航/状态刷新一刀切 closeModals 时，必须先回答「这个面板是不是用户在收敛完成前主动打开的」；凡启动链收尾有自动导航的页面，给「用户先于数据到达交互」留快照-恢复通道（同族先例：BUG-250/251 空窗、BUG-205 baseReady 首行守卫，复用 BUG-259「时间轴判态、不按全历史存在性判」思想）

### 批次281 新增锚（BUG-256 快照占位缓速出口 + BUG-265 模块加载器挂起兜底 · 2026-12-15）

- BUG-256(建议级,建议单)快照页加载占位无失败出口:弱网/服务故障「正在加载快照…」常驻 38s+ 无变化,用户无法区分「还在加载」与「加载卡死」。修法(app/mod-b256.js 纯展示层,零 SQL):**计时起点=占位注入时刻**(state.paintedAt 于 update() 注入占位分支落值;让位/摘除分支清零;重注入即重新起表——若计时起点取「页面 load」会在占位尚未注入时空耗阈值),init() 1s setInterval 心跳比对 `Date.now()-state.paintedAt >= SLOW_MS`(挂起期无渲染/DOM 变化可借触发,**必须自持计时而非借 MutationObserver**)→ #zfB256Note 副文案换 `NOTE_SLOW`(「网络较慢或服务暂不可用,可稍后刷新重试」,主文案「正在加载快照…」不动),slowShown 置位防重复改写;阈值默认 10000(8~12s 区间中值),`window.ZF_B256_SLOW_MS` hook 供冒烟提前取证;probe 增 slowShown/paintedAt/slowAt。**边界保持:挂起≠失败只提示不重载;loadAll 整体失败仍走 boot().catch→showLock() 锁屏(#lockError),失败不谎称空库路径零改动(BUG-256 修复不触碰收敛路径,数据到位即照旧摘占位)**
- BUG-265(轻微)模块加载器对脚本下载挂起无超时兜底:真挂起则 MF.ready 永不置位、页面零提示(loadingEl=0)、守卫类模块(mod-b260)延迟挂载不生效。根因=app.js loadMods 对每个模块只挂 onload/onerror,**挂起=两者都不触发的完成缺口,计数器无任何观测**。修法(app/app.js loadMods,零 SQL):`pend` 字典记在途脚本(append 前置位,fin() 到齐分支 `delete pend[name]`),全部脚本 append 后 setTimeout 30s(默认,`window.ZF_MOD_SLOW_MS` hook)检查 `done < total` → console.error 挂起计数+挂起清单(pend 残留名,「未知」兜底)+页顶横幅 #zfModSlowBanner(position:fixed;top:0;z-index:200;文案「页面模块加载缓慢(N/M 个模块未就绪),建议刷新重试;当前仍在继续等待」)+× 按钮手动关闭;**到齐自动撤横幅**(fin() 到齐分支 dropSlowBanner);挂起≠失败:超时前零干预不误杀正常慢加载,提示后继续等待不自动重载
- 冒烟红控｜`tools/smoke_b281.cjs`(本地桩;13 断言 5 场景:T0a/T0a2 app.js 源码锚+默认 30s/T0b mod-b256 锚+缓速文案+默认 10s/T0c index.html 冻结;场景一 ZF_B256_SLOW_MS=3000+fn_version_list 延迟 6000ms→T1 缓速副文案换装 slowShown=1/T2 数据到位收敛卡片 3 占位摘除;场景二无 hook+延迟 4000ms→T3 窗口中段副文案原文/T4 slowShown=0;场景三 ZF_MOD_SLOW_MS=3000+HOLD 扣 app/mod-b112.js 请求不响应→T5 横幅可见+MF.ready=false+console「脚本下载疑似挂起」含 b112/T6 releaseHold 恢复后 ready=true 横幅自动撤;场景四×按钮真实坐标点击→T7 横幅撤且 ready 仍 false;场景五正常→T8 ready=true 全程无横幅/T9 零非预期 JS 异常);红控基线 git archive 0c56dd7(修复前)7 红——T0a/T0a2/T0b 源码锚缺失+T1 slowOn=false 字面复现「占位无失败出口」+T4 基线无 slowShown 字段+T5/T7 横幅不存在字面复现「挂起零提示」,全程不中断;T0c/T2/T3/T6/T8/T9 两侧绿属预期(T6 绿=旧版无兜底、挂起期无横幅、恢复后照旧置位)
- 坑:①冒烟多场景共用一个 http 桩,**前场景的 HOLD 扣请求状态必须显式清空(HOLD=null)再进「正常零提示」场景**,否则挂起外泄→正常场景 30s 后假横幅(T8 首轮实红即此);②同 URL goto 只改 hash 不重载(批272 教训沿用)——场景页 goto 一律带 `?ts=Date.now()`;③挂起目标选 ZF_MOD_FILES 序位靠后的 b112,先序模块(b256/b103)照常装载,快照占位逻辑可独立取证;④阈值 hook 一律 `Number(window.X)>0` 守卫,防 undefined 落 NaN

### 批次278 新增锚（BUG-266 节点复制双断点 P0 + BUG-267 材料删除签名不一致 P2 · 2026-12-15）

- mod-b94·rev 注入表｜`var REV_TABLE =`（grep `BUG-266①`）｜**fn_node_copy 必须不在本表**：真实签名 5 参（p_node/p_target_parent/p_mode/p_renames/p_dry_run），函数体内无 p_expect_rev。旧版把 copy 与 move/merge 并列 → 有 rev 缓存的节点被注入第 6 参 → PostgREST 命名参数找不到匹配签名回 404 PGRST202，预检与写库全链断；而空参探测走 5 参仍回 400 P0001（函数在）→ 旧判据 `S.probe.copy = !isMissingRpc(e)` 判就绪，闸门打开＝**假就绪**。修后只 move/merge 注入（两者确有 p_expect_rev）
- mod-b91·错误码reader｜`function dbCodeOf(`/`function isBizReject(`/`function isInternalDbErr(`/`function isSignatureMismatch(`｜`app/sb.js` 的 request **只挂 err.status 与 err.body**、不挂 err.code → SQLSTATE 必须从 `e.body.code` 读（`dbCodeOf` 兼容 body 为字符串/对象两种情况）。四类判定互斥：P0001 业务拒绝=就绪；PGRST202 且 error 文本含 p_expect_rev=签名不匹配；PGRST202/404=缺 SQL；400/409/500 且非业务拒绝=**数据层内部错误**（21000 safeupdate 属此类）
- mod-b91·三态闸门扩展｜`S.probeWhy = {move:null, copy:null, merge:null}`（`function publishState(` 一并暴露）｜取值 ready/missing/signature/db/unknown —— 「缺 SQL」与「内部错误」「签名不匹配」必须可区分，否则把 21000 误报成「SQL 尚未执行」，运维会重复跑错脚本
- mod-b91·实测复探（探测即实测）｜`function liveCopyProbe(`（`openCopyModal` 尾部调用）+ `function copyGate(`/`function closeCopyGate(`/`function openCopyGate(`/`function applyCopyGate(`｜开弹窗不再用「空参探针」判就绪，而是拿**真实源节点**打一次 `p_dry_run=true`：成功才开门并渲染计划、失败按 copyErrWhy 关闸。这样「函数存在」永不再被当成「写路径可用」。安全网：`function doCopy(` 开头 `S.probe.copy === false` 直接 toast 关闸原因并 return（按钮已置灰，此处防「双击透传/脚本强点」）
- mod-b91·关闸文案分化｜`function copyErrWhy(`/`function copyErrPlanText(`/`copyGate().reasonText`｜db→「数据层内部错误：… 400 21000 『DELETE requires a WHERE clause』… 需执行 SQL #46」；signature→「多传 p_expect_rev，刷新页面载入修复版」；missing→「SQL #32 未执行」；unknown→「重新探测」
- mod-b112·材料删除二参｜`function probeMat(`/`function doMatDel(`（grep `p_confirm`）｜fn_material_delete 真实签名 (p_material, p_confirm)：旧探针/旧调用只传 p_material → 稳定 404 PGRST202 → 探针恒降级、「删除」永久置灰。修后探针 `{p_material:null, p_confirm:''}`（回 200 `already:true` 即就绪），删除带 `p_confirm = 逐字资料名`（服务端二次确认闸门，不许传空/ID）
- SQL #46（**已于 2026-12-15 13:09 由总调度直连生产库执行，schema 4.27→4.28；重写后 def_bytes=7306，执行后回读 `schema_version=4.28`、函数体内无 WHERE 的 DELETE 0 处、真实节点 `p_dry_run=true` 由 400 翻为计划 JSON `{"mode":"full","dryRun":true,"nodeCount":6,"blockCount":7}`；BUG-266 已关闭 TR-914**）｜`fn_node_copy` 函数体内 `delete from _zf30_copy_map;` 补 `where true`（Supabase safeupdate 拦截无 WHERE 的 DELETE：400 21000「DELETE requires a WHERE clause」）｜做法=**pg_get_functiondef 取线上原定义原文 → regexp_replace 只改那一句 DELETE → execute 回去**，不手抄函数体（线上定义 REST 读不到，手抄必漂移）；原定义备份到 `config.sql46_fn_node_copy_backup`（含 definition 原文，回滚 execute 回去+版本退回 4.27）；§0 守卫 4.27、§2 后置静态校验（无 WHERE DELETE 必须 0 处）、fail-closed 找不到模式即 raise；schema **4.27 → 4.28**，前置 #45（BUG-258，2026-12-15 08:47 生产库已执行、4.26→4.27 已记账）
- 观察项 **OBS-234**（复制预检三态口径，2026-12-15 产库只读实测）：① **五参全 null**（`{p_node:null,p_target_parent:null,p_mode:'full',p_renames:null,p_dry_run:true}`）→ **400 P0001「p_node 必填」** = 函数在（**不是** 404）；**注意 `{}` 空对象 ≠ 空参探针**——PostgREST 按「无参数调用」匹配失败回 404 PGRST202，会把「函数在」误判成「缺 SQL」；② 真实节点 `p_dry_run=true` → 执行 SQL #46 前必为 **400 21000**（关闸态），执行后应为 200 计划 JSON；③ 6 参（带 p_expect_rev）→ 404 PGRST202。**「404 假开门」是旧前端误判源**，线上复验务必按 ①②③ 三条分别打，不要用 404/200 二元判
- 观察项 **OBS-235**（材料删除签名口径，同日实测）：`fn_material_delete` 二参 (p_material, p_confirm)；一参调用 → 404 PGRST202；二参 null/空串 → **200 `{already:true}`**（探针可用）；正式删除 p_confirm 必须逐字等于资料标题，否则 400 P0001
- 冒烟｜tools/smoke_b278.cjs（20 断言：源码锚/index 冻结/app 注册/开窗实测 dry_run 出计划/闸门真就绪非假就绪/请求体真 5 参/写库成功 toast/21000 下关闸为 db 且横幅不含「尚未执行」/双击透传零写库/重探仍 db/修复后复开+复制成功闭环/材料二参探针+按钮不置灰+确认名逐字+删除成功/move 仍注入 rev/零 JS 异常）；红控 `SMOKE_DIST=/tmp/dist_b278_pre`（`git archive 9229dfb`）实测 **15 红**（T0a/T1a/T1b/T1c/T2a/T2b/T3a/T3b/T3c/T4a/T5a/T5b/T6a/T6c/T6d），两侧皆绿=T0b/T0c/T6b/T7a/T7b
- 教训：**「RPC 能调用」≠「写路径可用」**——凡是「空参数探测 P0001 即判就绪」的闸门，都必须再拿真实参数干跑一次（dry_run）才允许开门；且错误分类必须把「函数不存在/签名不匹配/内部执行失败」三态分开，否则运维按错文案跑错脚本（本条同时是 BUG-266 的根因与修法）

### 批次276 新增锚（BUG-264 挂载面板冷启动首开分组标题行不渲染 · 2026-12-15）

- mod-b272·分组守卫 DOM 实况校验｜`function domGrouped(`（grep 唯一，regroup 短路守卫内联调用）｜根因=regroup 早退守卫仅凭 `sig===B272.sig && data-b272-grouped=='1'` 判「已分组」跳过重排，但 app.js 的 extPaint（`rows.innerHTML=''`+append 整片重铺，openExtPanel/extLoad/extDoUpload/extDrop 全走它）会把 #zfExtRows 内分组容器抹掉、行变平铺，而容器自身属性与数据签名未变→守卫误判跳过，刷新后首开/关闭重开面板分组标题行永不重建。冷启动时序=boot extInit→extPaint#1（EXT.ready=false 仅内置）→b272 regroup 建组定 sig→openExtPanel→extPaint#2（抹组平铺）→extLoad 完成→extPaint#3→MO 触发 regroup(false) 被 sig 坏守卫短路。修法=守卫追加 domGrouped(rowsBox)：`.zf-b272-ghead` 在位**且**所有 `.zf-ext-row` 都在 `.zf-b272-group` 内（无游离平铺行）才允许跳过；任一不满足按未分组重排。修复后 O(行数) closest 检查开销可忽略；regroup 自身重排完 ghead 在位+全行包裹→domGrouped 为 true，sig 一致时仍正常早退，防自激语义不变
- 冒烟红控｜基线=git archive 9229dfb（修复前）→ T1d/T1e 两轮均红（字面 `{"grouped":"1","groups":0,"gheads":0,"flat":1}`）；T8d 基线上自愈（数据变更换 sig 绕过坏守卫）——**间歇性缺陷的红控断言必须选「数据未变的冷启动路径」承载**，走操作流程的断言会被 sig 变化自愈掉而漏红
- 教训：**「sig 一致即早退」的幂等守卫，早退条件必须包含「早退所跳过的 DOM 结构确实还在」**——app.js 整片重绘抹结构不动 sig/标记，是这类守卫的系统性盲区；修 DOM 结构渲染的模块，冒烟必须查「冷启动首开」（boot→open 面板全链，数据零变更）而不是只查操作路径

### 批次275 新增锚（BUG-262 合并弹窗下拉误选 + BUG-263 冲突文案主体错位/丢选择 · 2026-12-15）

- mod-b91·合并弹窗占位｜`function mergeTargetOptions(`｜BUG-262 根因=占位 `<option value="" disabled>` 无 selected——浏览器自动选中首个未禁用项（selectedIndex=1），`doMerge` 的 `!target` 空值守卫 UI 不可达，不改选即误并进列表首项（批254 首程已实发）。修法=占位 `selected disabled`（默认 selectedIndex=0 空 value，守卫可达；**勿去掉 selected**）；`S.mergeKeep` 有记忆时恢复复选（选项仍在列表内才恢复，grep `mergeKeep: null`）
- mod-b91·方向摘要｜`function paintMergeSummary(`/#zfB91MergeSummary｜确认前可见「源 → 保留方」，随下拉 change 实时重绘（openMergeModal 内 addEventListener）；未选时明示「未选保留方，直接确认会被拦截」
- mod-b91·冲突分支｜`function doMerge(`（grep `BUG-263`/`zfConflict`）｜**两路都修**：①生产主路=mod-b94 中央包装把 `{conflict:true,currentRev}` 转为 rev-conflict 错误抛出（`e.zfConflict`）→ 走 doMerge 错误分支，旧版 `Uclose+丢选择+文案「该内容已被另一处修改」主体含糊`；②resolve 路防御分支同理。修法=弹窗不关、`S.mergeKeep` 记忆选择（重开复选）、按钮复位、文案主体=「被合并方已被他人修改」；rev 显式改从源取（`A().nodeById(ctx.src)`，生产 v_nodes 无 rev 列实际由 b94 从 v_node_ext 注入源 rev）
- 数据字典补录：**fn_node_merge 的 p_expect_rev 比对/进位锚定 p_source（被合并方）**——2026-12-15 线上只读探针实锤（源 rev26/保留方 rev12 提交 expect 999999 → `{conflict:true,currentRev:26}`，探针零写入复验 rev 与 deleted_at 未变；批254 误并事故后源 rev=5、保留方恒 0 佐证）。冲突文案主体勿写「保留方」（保留方全程零写入）
- 冒烟｜tools/smoke_b275.cjs（15 断言：源码锚/index 冻结/验收1 默认空态+空值守卫零写入/验收3 摘要实时/验收2 正常合并 RPC 五参+定位保留方/验收4 冲突不关窗保选择+重开复选/冲突后重试 p_expect_rev=4 通过/验收5 源不在候选+零异常）；红控 SMOKE_DIST=/tmp/dist_b275_pre（git archive 7c5da9d）9 红字面复现（selectedIndex=1 直接误并、冲突关窗丢选择、文案主体错）
- 教训：**「冲突主体」类文案必须按服务端实际锚定对象写，不能按前端直觉写**——探针一次（p_expect_rev=999999 看 currentRev 归属）即可实锤锚定谁；同族排查法适用于所有 ★ 带乐观锁的 RPC

### 批次274 新增锚（BUG-259 同一条目二次转出后撤回入口消失 · 2026-12-15）

- mod-b76·台账置灰时间轴｜`var undoAt = {}`（renderLedger 内，grep 唯一）｜旧 withdrawn[pid] 连坐判定（批次115）按「pid 全历史是否存在过撤回」置灰——任一 reopen/pending_undo 留痕后该 pid 所有台账行永久灰显禁点，二次转出的撤回入口被 UI 吞掉（服务端 fn_pending_reopen 通道正常，纯前端缺陷）。修法=撤回留痕改记时间戳 undoAt[pid]（取该 pid 全部留痕最大值），行级 `undoAt[pid] > Date.parse(本行 created_at)` 才置灰——只有发生在【本笔转出之后】的撤回才灰显本笔，历史更早的转出不连坐；台账 sig 由 withdrawn 键数改为 undoAt 键:值串（新留痕落库必触发重渲）。验收口径=撤回后再转出，第二笔显示活动撤回入口；点撤回全链（fn_pending_reopen→fn_event_add pending_undo→toast→重渲置灰）与第一笔一致
- 冒烟｜tools/smoke_b259.cjs（16 断言：源码锚/index 冻结/验收1 二次转出第二笔活动+第一笔灰/验收2 点撤回全链/验收3 单笔未撤回不变量/验收4 三笔夹两撤回仅最新可撤回/活动按钮总数=3/零异常）；红控 SMOKE_DIST=<修复前基线> 8 红字面复现「badge 已撤回+btnDisabled=true」连坐置灰
- 教训：**「按历史事件集合判当前态」的 UI 判定，凡对象可复转出/复处理后，必须问一句「这笔动作之后有没有发生过反向动作」——按时间轴判，不能按存在性判**；存在性判定的连坐缺陷在「二次操作」场景必然复发（同族先例：b205 baseReady 窗口就绪、b231 占位剔除）

### 批次272 新增锚（M8-F13 扩展：挂载大类归属+分组+链接挂载 · 2026-12-15）

- mod-b272·大类存储｜`function loadState(` + `function saveState(`（均唯一）｜localStorage 键 `zf.mountcats.v1`，结构 `{v, cats:[{id,name}], collapsed:{}, seeded}`；预置三类 id 固定 `cat-preset-interview/cat-preset-project/cat-preset-study`；「未分类」是虚拟兜底 `__uncat` 不入库不可删；seeded 标记播种幂等（已有键不重播）
- mod-b272·条目归属｜`function metaUpdate(`（唯一）｜**单 readwrite 事务原子读-改-写**（get→mut→put）——与 b262 attachDesc 补写交错时先 get 后 put 会互相覆盖丢字段，改名/改大类/挂归属/删大类摘除全走此函数；存量无 cat 不搬数据，读时缺省 `__uncat`（迁移幂等，T8 直插 IDB 存量记录冷启动验证）
- mod-b272·分组渲染｜`function regroup(`（唯一）｜收集 #zfExtRows 现有行 byId（url 行以 meta 真值为准,已删行丢弃）+补建 url 行（`function buildUrlRow(`）→ 按 st.cats 顺序分组+未分类兜底 → 重建 `.zf-b272-group[data-cat]`（ghead 名称+条目数可点折叠,gbody 行容器）→ 签名幂等早退防 MutationObserver 自激（b205 同款,但见 BUG-264：早退守卫必须含 DOM 实况校验 `function domGrouped(`——ghead 在位且无游离平铺行才允许跳过,app.js extPaint 整片重铺抹组后 sig/标记不变会造成坏守卫误判）；空大类分组保留展示（0 条）——用户能看到大类存在才能把条目移进去
- mod-b272·面板注入三件套｜`function injectCatField(`（上传区大类下拉,随 #zfExtNameWrap data-on 同步显隐）+`function injectUrlBlock(`（链接挂载区,urlOk 禁 javascript:/data:/vbscript:）+`function injectCatManager(`（大类管理:新建重名拦截/重命名条目归属同步/删除两次点击 armed 确认+提示 N 条目去向）——全部幂等（存在即跳过）
- mod-b272·归属补写链｜`function stashCat(` + `function attachCat(`｜与 b262 stashDesc/attachDesc 同构：确认挂载时暂存所选大类,落库后轮询 meta 按「名称+大小+时间窗」命中即 metaUpdate 补写 cat
- mod-b272·详情层扩展｜`function populateDetail(` + `function saveDetailEdit(`（均唯一）｜populate 在 b262 render 完成后注入 #zfB272EdWrap（名称+大类编辑区,builtin 隐藏）+置换打开钮（url 条目隐藏 #zfB262Open 显 #zfB272Open 直开 URL 非 blob）；saveDetailEdit=metaUpdate 改名+改大类→regroup(true) 面板立即移动
- mod-b272·url 条目删除｜`function delUrlRow(`（唯一）｜app.js extFind 只认 EXT.userRows 缓存（url 条目不在内,删除静默 no-op）→ 本模块接管：metaDel+blobs 无、行直接摘除+regroup
- mod-b272·事件相位｜`function onWinClick(`（唯一）｜window 捕获相位与 b262 共存——b262 先注册先触发但只用 stopPropagation（**同节点监听器不受 stopPropagation 阻断,仍按注册序都执行**）,本模块照样收到事件：[data-ext-open] 只记录 lastOpenId 不拦（详情层开层由 b262 做）,自身控件（#zfB272EdSave/#zfB272Open/管理区/链接区）命中才拦
- mod-b272·**observer 批次早退坑（本批新踩,排错首查）**｜`function onMut(`（唯一）｜body observer(childList+subtree+attributes[hidden]) 同一批次里 b262 render 的 textContent 改写（childList,目标在 #zfB262Detail 内）与 hidden 翻转（attributes）混在一起——**childList 分支一旦 return 就把同批 attributes 记录跳掉,populateDetail 永不触发**（首轮冒烟 T4 假 FAIL 的根因）；修法=全程不早退,needEnhance 打标循环结束后统一 scheduleEnhance；hidden 翻 true（关详情）时复位 populatedFor/lastOpenId,同条目再开重填最新值
- 冒烟｜tools/smoke_b272.cjs（30 断言：源码锚/面板三件套/上传选类落组/链接挂载落组/详情编辑预填+钮置换+真开新标签/改名+移动落新组/管理器重命名跟随+重名拦截/删除提示去向+条目保/折叠跨刷新+存量迁移字段落位/内置回归/冷启动首开分组 T1d/关闭再重开保组 T1e/重载冷启动多行态 T8d/零异常）；红控双基线：批272 修复前基线 25 红（T0a/T0b/T1/T2 字面复现,T3~T9 门控记预期红）、**批276 BUG-264 基线（git archive 9229dfb）T1d/T1e 两轮均红**——字面复现 `{"grouped":"1","groups":0,"gheads":0,"flat":1}`（容器标记在位而分组容器实际不存在）;T8d 基线上自愈绿（T8 流程数据变更换 sig 绕过坏守卫,与 QA 线上「3 次首开 2 次复现」间歇吻合,红控结论由 T1d/T1e 承载）,全程不中断
- mod-b302·栏分类｜`function classify(`（唯一）｜打开栏=OPEN_ACTIONS（node_open/project_open/interview_open→节点/项目/面试）；修改栏=MODIFY_ACTIONS（create/update/status/node_status）且 objKind 归并命中（node/nodes/block/blocks→节点、project→项目、interview→面试）；`function skipRow(` detail.probe===true 恒跳过（批302 开发探针在产库留 2 条 nil-UUID project_open/interview_open，已披露）
- mod-b302·列表与 chips 接管｜`function paint(` + `function chipsEnsure(`（均唯一）｜paint 全量重绘 #page-dashboard .activity-list（模板=首个 .activity-item 克隆，空态如实文案）；chipsEnsure 克隆替换 [data-footprint] 杀 index.html:1776 演示监听（原脚本仅切类+隐藏第 3 条），data-zfB302='1' 幂等；**MF.api.D 是数据对象不是函数**（批205 坑本轮复踩：`A.D().events` 必 TypeError，正确 `A.D.events`）
- mod-b302·新鲜拉取与激活观察｜`function refresh(` + `function observeDash(`（均唯一）｜API.events(60)、3s 节流、仅 dashboard 在场才 paint；observeDash=MutationObserver 盯 #page-dashboard attributes[class]——**index.html navigate() 只切 page 类不触发 renderAll**，进 dashboard 的重绘/拉新必须靠 class 翻转捕获（render 钩 + 1.2s 首轮定时兜底）
- mod-b302·打开发射｜`function emitOpen(` + `function wrapOpeners(`（均唯一）｜fn_event_add p_object='project'/'interview'（**对象白名单批302 探针实证：project/interview 接受落库、'nodes' 直写被服务端静默跳过**——节点打开只能走 fn_node_open，api.js nodeOpen 自带 PGRST202 回退）；包装 try/finally 保证发射必达；lastEmit 按类型末次去重；**wrapOpeners 不设总闸、逐目标按 __zfb302 标记自愈重包**——mod-project.js 经 app.js 尾部注入器 `s.src="app/mod-project.js"` 在各模块之后执行（init 时刻 ZF_M6 不存在属预期），且其 hookM7() 整体重赋值 ZF_M7.openQuestion 不保留任何标记，必须在每次 render/激活时重包
- 冒烟｜tools/smoke_b302.cjs（20 断言：源码锚/chips 重绑+探针/打开栏首行+零修改类+三类齐/修改栏排除 open·reveal·delete+状态旧→新+三类齐/验收①新打开进首位/探针行跳过/三入口包装+project_open·interview_open 发射+去重/演示脚本失效/零异常）；红控基线 git archive 02b6272（修复前）15 红全程不中断——T1c/T2a 字面复现旧单栏混合 `["打开节点…","更新节点…","项目变更…",…]`、T6 字面复现演示脚本 `{"total":5,"hidden":1}`、T5 三入口无包装零发射
- mod-b273·按钮认领与解析｜`function findBtn(`（唯一）＋`function resolveByLinks(`（唯一）＋`function resolveByBatch(`（唯一）｜findBtn 幂等认领（data-zf-b273=1，MutationObserver childList+subtree 防 innerHTML 重建丢失）；resolveByLinks 取众数资料 id；resolveByBatch 先 D.batches 缓存（**D 是数据对象不是函数**，批205/302 同坑勿再踩）后 REST，created_module_ids 数组用 Array.isArray 判
- mod-b273·跳转定位｜`function locate(`（唯一）｜nav('inbox')→80ms→#resourceTabBtn→120ms→全部资料 chip→120ms→行锚定位；链式 setTimeout 与 b252 zoNmGoto 先例同构；高亮=outline 2px #f59e0b + boxShadow 4px rgba(245,158,11,.25)，HL_MS=2400 后复原
- mod-b274·注入与态同步｜`function inject(`（唯一）＋`function syncLabel(`（唯一）｜宿主 #page-knowledge .node-title-actions；编辑态判据=#editNodeBtn classList 含 editing（app.js ACTIONS[#editNodeBtn] toggle 的同一键，勿用文案判——保存分支文案由 span 改写）；MutationObserver attributeFilter 只盯 class 翻转，childList 变化才 ensure()，防自激循环
- 冒烟｜tools/smoke_b308.cjs（16 断言：T0 源码锚+index.html 冻结；T1 认领/可见性前置/真实点击→收件箱激活+resourceView 可见+行定位琥珀高亮+toast 如实；T2 无来源兜底仍跳转+诚实 toast；T3 零区块节点操作栏入口存在/盒模型/命中自身/点击进编辑态 contentEditable+文案同步/再点退出；T4 render 后幂等唯一；T5 零 JS 异常）；红控基线 git archive 72372f9 前态（修复前）13 红全程不中断——T1c 字面复现 hash 停 #module 零跳转、T3a 字面复现入口不存在，T0d/T1b/T5 两侧绿

### 批次269 新增锚（BUG-269 模块加载慢判定阈值校准 · 决策=暂缓 · 2026-12-15）

- app.js·慢加载阈值｜`loadMods` 内 `var SLOW_MS = (Number(window.ZF_MOD_SLOW_MS) > 0) ? Number(window.ZF_MOD_SLOW_MS) : 30000;`（**与 mod-b256 内 `var SLOW_MS` 同名，grep 必须带文件限定，否则两处混命**）｜口径=模块加载器（`loadMods`）在全部脚本 append 后 30s 仍未到齐，即 `console.error('[mod] 脚本下载疑似挂起：…')` + 页顶 `#zfModSlowBanner`（BUG-265 兜底）；QA 冷启动实测整轮模块加载 25.2s / 38.9s，后者越过 30s → **非挂起也会报「疑似挂起」并弹横幅**
- **技术决策：暂缓改默认值**（本轮不改代码）｜调高阈值会削弱真挂起的发现速度，且 30s 与冷启动 readyMs 波动上限的余量关系目前只有两点样本、没有分布；当前只保留 `window.ZF_MOD_SLOW_MS` hook 给冒烟提前取证，生产默认值维持 30000。复评条件=拿到 ≥10 轮冷启动 readyMs 分布（看 P95 再定值），届时再决定「调默认值」还是「按 `navigator.connection.effectiveType` 分档」
- 观察项｜横幅计数是**注入时刻快照**（曾出现「49/51」而实际 done=4），不是实时进度——拿横幅做断言只判「有没有」，不判「差几个」
- 相邻｜BUG-268（`fn_node_restore` 未进 b94 `REV_TABLE`，回收站恢复后再删会误报「已被他人修改」，轻微/新建）：锚沿用批次278 的 `var REV_TABLE =`，本批不改代码【**已被批次384 修复**：改进 `var RESYNC_AFTER =`（不注入、成功后 resync+extLoad(true)），见批次384 新增锚】

### 批次265 新增锚（BUG-257 请求层超时兜底 · 2026-12-14）

- sb.js·超时常量｜`var REQUEST_TIMEOUT_MS = 18000`（唯一）｜全请求默认 18s；改超时只动这一行，探针 `S.TIMEOUT_MS` 同步暴露给冒烟断言 15~20s 区间
- sb.js·超时错误工厂｜`function timeoutError(`（唯一）｜产出 code='ZF_TIMEOUT'/status=0/unconfirmed=true，文案只说「未收到服务响应…结果未确认」不暗示成败；写路径调用方按 `e.code==='ZF_TIMEOUT'` 分支给「结果未确认」口径（已落地：b127 errText、app.js 区块删除 catch）
- sb.js·request 超时段｜`var ctl = (typeof AbortController`（唯一）｜AbortController+setTimeout 覆盖「连接挂起」与「响应头已回但 body 停摆」；abort 后 catch 里以 `timedOut || e.name==='AbortError'` 归一为 ZF_TIMEOUT；timer 在 finally 必清
- sb.js·refresh 超时分支｜`if (e && e.code === 'ZF_TIMEOUT') throw e`（唯一）｜平台抖动不销毁本地会话（不踢回锁屏），其余失败维持 saveSession(null)+return false
- 冒烟｜tests/smoke/login_timeout_fallback_check.cjs（原 bug257.cjs；14 断言+1 BLOCKED 位：常量探针/合成挂死 22s 内 lockError+busy 复位+可重试/慢 10s 504 不误触发/rpc 直测 ZF_TIMEOUT/真实登录回归/零页级异常）；跨域合成响应必须带 ACAO 头并放行 OPTIONS 预检，否则 fetch 拿到 TypeError 而非 504 状态

### 批次262 新增锚（M8-F13 挂载条目说明与详情层 · 2026-12-14）

- mod-b262·点击拦截（**相位铁律**）｜`function onWinClick(`｜注册在 **window 捕获相位**——app.js 的 click 分发器在 document 捕获相位（`}, true)` 收尾的 addEventListener，批次十二段附近）且对 #zfExt* 容器 stopPropagation；同为 document 捕获则后注册者永远收不到事件，**必须上移一层到 window**。命中 `[data-ext-open]` 即 stopPropagation 阻断直跳、改开详情层；命中 `#zfExtDo` 只暂存说明不拦（真实落库仍走 app.js extDoUpload）
- mod-b262·说明补写链｜`function stashDesc(` + `function attachDesc(`｜确认挂载点击时暂存「说明+名称+大小+时间窗」，落库后每 200ms 轮询 IndexedDB meta（键 `zf.mounts.v1` / store `meta`）按「名称 normName 归一 + size + at ≥ t-2s 且 desc 为空」命中即 put 回写，最多 25 次（~5s）；未命中兜底放弃——记录仍在、仅说明未写上，详情层可补填
- mod-b262·详情层｜`function openDetail(` / `function openInTab(` / `function saveDesc(`（均 mod-b262.js 内唯一）｜详情层 DOM #zfB262Detail/#zfB262Backdrop（z-index 148/149，压挂载面板 141）；用户挂载走 blobGet→objectURL 新标签（先同步 window.open 再异步取 Blob，防非用户手势弹窗拦截，与 app.js extOpenRow 同口径）；内置项 builtinRec 只读「—」、保存钮隐藏
- mod-b262·chips 悬浮 title（BUG-260）｜`var t = d ? d : '点开看详情';`（enhanceRows 内 chips 循环，mod-b262.js 唯一命中）｜悬浮 title 给说明全文：旧版 >60 字截断加「…」（QA 批263 实证 67 字 hover 仅 61 字符）→ 去截断给全文；说明上限 200 字（#zfExtDesc maxlength）原生 tooltip 可承载；列表 .zf-ext-desc 单行省略 CSS（nowrap/ellipsis）**不变**——列表展示层设计，只改 hover title
- mod-b262·列表两行增强｜`function enhanceRows(` + `function relTarget(`｜observer 只对挂载四容器（#zfExtRows/#zfExtChips/#zfExtShelfList/面板族）的 childList 变动做 60ms 去抖增强，自身注入（.zf-ext-desc/#zfExtDescWrap）不算外来变动防自激循环；行 id 取行内 `[data-ext-open]` 属性（行本身不挂 id）
- 冒烟｜tools/smoke_b262.cjs（23 断言：源码锚/文案/说明字段显隐/两行/详情非直跳零新标签/详情内开新标签/无说明「—」/内置同口径/BUG-260 悬浮 title 全文（67 字不截断+17 字不变+详情 67/67+行高与单行省略 CSS 不变）/清理对账/零异常）；红控 SMOKE_DIST=<修复前基线> 12 红字面复现「点条目直接新标签打开」

### 批次258 新增锚（BUG-258 同模板重导入 [关联] 行 400「关联来源节点不存在」 · 2026-12-15）

- SQL 侧·导入 update 分支补登 tmp 映射｜`supabase/schema.sql` 内 `fn_apply_import` 的 `v_tmp_map := v_tmp_map || jsonb_build_object(coalesce(r_node->>'tmp',''), v_node::text);`（**`schema.sql:425`；update 分支自 `:377` 起，425 在 `else`=create 分支；同形状的模块段登记在 `:372`，故 grep 必须带 `r_node` 才唯一**，update 分支（`if coalesce(r_node->>'mode','create') = 'update'` 之后）全段没有登记动作）｜**根因**=tmp 是导入计划里跨段寻址的唯一键：模块段建 `v_tmp_map[moduleTmp]`、节点段建 `v_tmp_map[nodeTmp]`、关联段再按 `fromTmp` / `toTmp` 反查。同模板二次导入时节点行变成 `mode='update'` + `targetId`，旧版 update 分支既不复用既有节点 id 也不回登映射 → 关联段 `(v_tmp_map->>(r_rel->>'fromTmp'))::uuid` 拿到 NULL → 线上版本抛 `P0001 关联来源节点不存在：<NULL>`（**注意：这句 raise 不在仓库版函数体里，产库版本已相对 repo 漂移；repo 侧只能靠「`v_tmp_map` 注册位置」判读，不要以为 repo 搜不到 raise 就没有这个守卫**）。**修法（SQL #45，批258）**=update 分支拿 `targetId` 回登 `v_tmp_map[tmp] = targetId`，让关联段能反查既有节点；**「来源为 NULL / 不存在」仍按 P0001 拦下**，不降级成待连接（否则真错会被静默吞成一条 `pending_links`）
- 复验口径｜重导入同一模板 → 200 `updated:N`（不是 400）；重放 update 1 行、关联 1 行落**真实既有节点 id**（不是新建占位）；撤销后与基线逐文件比对（批268 实测 59/59 字节一致）、冒烟 113 项 EXIT=0
- 教训：**「同模板二次导入」是导入链的独立路径，首次导入全绿不代表它可用**——首次全走 create 分支，update 分支的 tmp 解析与 id 复用根本不在同一条代码路径上；凡导入计划新增 `mode` / 新段落，都必须回答「这个分支要不要登记 tmp 映射、能不能反查既有实体」

### 批次244 新增锚（BUG-246 回退修复 · 2026-12-14）

- api.js·存快照归属判定（**唯一，全仓只此一处**）｜`function scopeCtxId(`｜双重闸：`ZF_MOD.api.current.moduleId` 非空（对象引用取实时值）**且** `#page-module` / `#page-knowledge` 处于 `.active`。`current.moduleId` 离开模块页后滞留（只有 renderModuleEmptyState / signOut 置空），单看 moduleId 必误标非模块页 → T7b 反向用例即此闸
- api.js·写侧归属与类型纠偏｜`createVersion: function (label, milestone)`（api.js 的 API 对象成员，唯一定义处）｜`label==='自动快照（导入后）'` → `p_kind:'auto'`；`auto || milestone` 直接返回（不打标）；否则 `fn_create_version` 落库后按 `scopeCtxId()` 链 `fn_version_scope({p_version: 返回体 id, p_module})`，**打标失败静默不阻断创建**（`then(ok, ok)` 双分支都回 r）
- api.js·就绪标记｜`API.createVersion.__zfScope = 1`｜置在 `root.ZF_API = API;` 之前；mod-b103 以此判定「打标已内建」→ 跳过包装并置 `__zfb103`，避免同一快照被 `fn_version_scope` 打两次

### 近两日新增函数索引（批次238 补录 · 2026-12-14）

只列既有附A 未覆盖或描述不全的锚；已在各模块行覆盖的（b103 `function kindOf(`/`function kindLabel(`/`function applyKindFilter(`/`function renderWinHint(`/`function moduleCtxId(`/`function wrapCreateVersion(`，b75/b205 `function dedupSortConsecutive(`/`function universeAll(`，b112 `function bindRealNavDetector(`，app.js `Array.isArray(iv.items)`）不重复叙述，锚名照旧可用。三处同名函数（`dedupSortConsecutive` 在 mod-b75/mod-b205/mod-it18 各一处）必须带文件限定再 grep。

- b103·窗口阈值｜`var WIN_CAP = 50`｜满窗判据 `loaded >= WIN_CAP || (!modFiltered && act > loaded)`，与 api.js `versions: function` 的默认 p_limit=50 同源；改窗口条数须两处同步
- b112·导航接管｜`function wrapNavigate()`｜包装 window.ZF_UI.navigate（导航即 U.closeAll()）；裸 navigate（index.html 冻结页 [data-route] 委托与 popstate 不走此包装）→ 由下一条兜底
- b112·真实导航侦测（批234/BUG-208）｜`function bindRealNavDetector()`｜双层：层1 捕获阶段 [data-route] 点击后 setTimeout 比对 page/hash；层2 `.page` 的 active 翻转观察（覆盖 popstate/hashchange/地址栏跳转）；命中即 `function zfCloseBackdrops()` 清零 .zfmod-backdrop，两层共用 `function zfNavChanged()` 判变更
- b127·删除失败三档文案（批129/BUG-212）｜`function errText(`（mod-b127.js 内唯一）｜PGRST202/PGRST205/404→「删除接口未就绪（依赖 SQL 未执行），本次未删除任何内容」；42501/401/403→「没有删除权限或登录已失效，请重新登录后再试」；其余→「删除失败：<msg>（条目仍在）」。落点是弹窗内持久错误区 `function showErr(` / `.zf-b127-err`（role=alert，重试开始或关闭弹窗才消失），toast 只是 2.9s 瞬态副稿
- b134x·弹窗遮罩守卫（批134/136/138）｜`function install()`（mod-b134x.js 内唯一；探针 `window.ZF_B134X = { version:`）｜picker 挂起期命中 `.modal-backdrop`/`.zfmod-backdrop` 即 stopPropagation+preventDefault；批138 起拦截监听随 mod-core 装载（`U.pickerBackdropGuard`），本模块 `delegated=true` 只上报探针，旧 core 组合才站内兜底安装
- b75/b205·排序事件去重（批234/BUG-194）｜`function dedupSortConsecutive(events)`（按文件限定 mod-b75.js / mod-b205.js / mod-it18.js）｜按 object_id 维护锚点 lastKept：同对象 ±10s 且 changed 仅 sortIndex 时丢弃当前行，不再要求相邻；b205 `function universeAll()` 返回去重后的统一仓库，全部视图计数/操作条按 probe.uniCount
- app.js·面试问答合并分支（批234/BUG-061）｜`Array.isArray(iv.items)`（判 RPC 返回 jsonb 对象而非数组）+ `var snip = qitem.snippet`（摘要取 snippet，RPC 无 answer 字段）｜命中并入 groups.others，映射 type='面试问题'、route='interview-question'、field='面试问答'

### 批次352 新增锚（BUG-293 全库体检条带可点开明细 + BUG-294 快照卡/右栏响应式 + BUG-295 搜索落点文案 + BUG-296 事件基窗 200 + BUG-297 产出物探测竞态 · 2026-12-17）

- app.js·搜索落点文案链（**全仓唯一**）｜`var dest = it.type === '模块' ? '模块页'`（app.js `function searchRow(` 内）｜三元链顺序固定：`模块` → `it.nodeId` → **`it.route === 'interview-question'`（批352 补入，文案「问题详情」）** → `projects` → `interviews` → `inbox` → 默认「搜索结果」。面试问答合并项带 `route='interview-question'` 且无 `nodeId`（批234/BUG-061 合并分支 `Array.isArray(iv.items)`），修前因此落默认分支显示「前往：搜索结果」，而 `function gotoHit(` 实际落 V3 具体题页 → 文案与落点不符
- app.js·事件基窗（**全仓唯一**）｜`API.events(200)`（app.js `function loadAll()` 内）｜批352 由 `API.events(40)` 改为 200（api.js `events: function (limit)` 默认 40，仅此处显式传参）；基窗从 40 → 200 后，mod-b205 `function baseList()` 的「库内不足一页」阈值必须同步（`st.initCount < 200`，mod-b205.js 两处：判据与 `initCount` 注释），否则会误判「已到最早记录」
- mod-b205.js·见底判据（**全仓唯一**）｜`if (!st.older.length && st.initCount != null && st.initCount < 200) return true;`（mod-b205.js `function baseList()`）｜**批352 起 200 是基窗常量**；改基窗必须同改 mod-b205 两处 + mod-it18 空态口径
- mod-it18.js·状态流水空态口径（**全仓唯一**）｜`function paintFlow(` 内 `var b205 = (window.ZF_B205 && typeof window.ZF_B205.probe === 'function') ? window.ZF_B205.probe() : null;`｜空态三分支：① 有行但当前筛选无匹配 → 「当前筛选无匹配」；② `atEnd === true` → 「暂无状态变更记录」；③ 其余（窗口未到头）→ 「当前窗口内没有状态变更记录 + 已载入最近 N 条事件」并附「加载更早 200 条」按钮（`window.ZF_B205.loadOlder()`）。**窗口未到头时不得写「暂无状态变更记录」**——这是批352 修前的误导点（40 条窗口内状态类事件密度过低，事件面板显示「共 0 条」）
- mod-b352.js·体检条带重铺（**全仓唯一**）｜`function paintStrip()`（mod-b352.js 内唯一）｜**时序铁律**：`zoCov()`（app.js）由 `function b13Fix()` 调用，而 b13Fix 挂在 `function renderAll()` 的 `setTimeout(0)` 里 → **晚于** `emit('render')`；因此「只在 `ZM.on('render')` 里改一次」会被 b13Fix 覆写回纯文本。批352 用 `function watchStrip()` 的 MutationObserver 做重铺。**幂等判据＝「`dataset.zfB352='1'` 在位 且 当前 DOM 里仍有 `[data-zf-b352-act="open"]` chip」——不能只看标记**：`zoCov()` 是对同一元素**原地 `innerHTML` 覆写**，覆写后 dataset 标记仍在（dataset 不随 innerHTML 重建）但 chip 已被抹掉，只看标记会漏掉这次覆写、计数退回纯文本（BUG-293 复发）。以 chip 是否仍在 DOM 为准 → 覆写后由 observer 立即重铺，自愈且不自激。计数口径与 `zoCov()` 逐项同源（`fn_stats` 优先、D 缓存兜底），**不另立口径**
- mod-b352.js·动作委派（**全仓唯一**）｜`function onAct(e)`（mod-b352.js 内唯一）｜**本模块自带 capture 委派 + `data-zf-b352-act` 属性**（同 mod-m6x 的 `data-zf-m6x-act` 约定），**不用基座 `U.onAct`**。**基座属性名坑（跨批通用）**：基座 `U.onAct(ns, fn)`（app/mod-core.js `function U.onAct`）匹配的是 `[data-<ns>-act]`——ns='b352' 时只认 `data-b352-act`；写成 `data-zf-b352-act` 则**委派永不触发**（症状：chip 渲染正常、点击无反应、弹层读数 null）。改属性名必须同步核对基座命名规则
- mod-b352.js·基座缺失兜底（**全仓唯一**）｜`function localOpenModal(` / `function hasBaseModal()`（mod-b352.js 内唯一）｜`ZM.u` 由 app/mod-core.js 创建（`var U = ZM.u = {}`），app.js 基座**不带** `u`；线上实测存在模块脚本加载挂起（**17/58 个模块未就绪**，含 b352 自身）。一旦 mod-core 未就绪，`U.openModal`/`U.style`/`U.esc` 全不存在 → BUG-293 的「计数→明细清单→跳转」整链断裂。故 mod-b352 自带同构兜底：同样的 `.zfmod-backdrop/.zfmod-modal/.zfmod-body` 结构与配色，基座在位时完全走基座（不改既有行为），不在位时才用兜底；`esc()` 同步自带 HTML 转义兜底
- 线上实测探针纪律（**跨批通用**）｜`tools/live_probe_b352.cjs`（批352 新增，只读）｜**线上数据/模块加载时延波动大，固定 `sleep` 判成败会误判**：本批实测同一探针两次跑出「项目列表 rows=0」「搜索结果 n=0」等与产品无关的假失败。故探针一律改 `waitFor(p, fn, timeout)` 条件轮询（搜索结果渲染、项目行渲染、产出物区就位、chip 渲染），超时才记 FAIL 并输出 `WAIT` 标签
- mod-b352.js·体检明细跳转（**全仓唯一**）｜`function jump(`（mod-b352.js 内唯一）｜节点类 → `ZM.api.openNode`；待确认类 → 有 nodeId 直开节点、否则 `ZM.api.nav('pending')`；资料类 → `ZM.api.nav('inbox')` + 260ms 后按 `[data-zf-material-open="<id>"]` 定位并 click（找不到则如实 toast，不假装跳到）
- mod-b352.js·布局钳制（**全仓唯一**）｜`@media (min-width:1081px){.module-home-grid{grid-template-columns:minmax(0,1fr) 320px}}`（mod-b352.js `function injectStyle()`）｜**必须带 min-width:1081px 门槛**：≤1080 的单列规则属既有拍板行为；≤1380 收起大纲（`.outline-panel{display:none}`，index.html 冻结页内）本模块不碰（用户拍板，决策卡 7719842958358399943）。快照卡修法为 `#page-snapshots .snapshot-card{max-width:100%}`（index.html 冻结，CSS 只能经 `ZM.u.style` 注入）
- mod-m6x.js·产出物探测竞态（**全仓唯一**）｜`function injectDeliverablePendingSec(host)`（mod-m6x.js 内唯一）｜`S114.probe.deliv` 三态：`null`=探测未完成 → 落「探测中」占位（批352 新增，**不得落任何「待 SQL #30」文案**）；`true`=RPC 可用 → `function injectDeliverableDbSec(` 逐条追踪模式；`false`=RPC 缺失 → 项目级引用预展（降级），文案按当前事实改写为「依赖 fn_project_deliverable_* RPC，当前探测未通过」。**事实依据**：数据字典 §schema_version **4.30** 已记 SQL #30 落地（旧文案称「需 SQL #30 支持」与事实不符）
- 修前事实（批352 线上实测，2026-12-17 同一探针 tools/live_probe_b352.cjs，改前版本）｜① 面试问答命中行「前往：搜索结果」（应为「问题详情」）；② 体检条带可点元素 **0 个**（`[data-zf-b352-act]` 计数为 0，条带仍是纯文本）；③ 1440px 模块页右栏实测 **327.97px**（`.module-home-grid` 模板 `782.031px 327.969px`），越 280–320 区间；④ 事件基窗 `devLen=40`；⑤ 320px 快照页溢出须在「进度快照」页签下量（events 页签下快照卡宽 0，量不到真实溢出）
- 教训：**「竞态分支的文案」不会自己过期**——RPC 早已落地，而降级分支的文案仍写着「等 SQL 落地后自动切换」；凡是按「探测结果三态」分支的 UI，三态都要有当前事实的文案，探测未完成必须有自己的占位态，不能借用降级态的文案
- 探针假红根因·会话回落锁屏（**跨批通用**）｜`tools/probe_b352_cp6.cjs`（批352 新增，只读）｜批352 主探针一次跑出 **CP6 假红**：等待搜索结果渲染 60s 超时，读数 `active=page-lock, hash=#lock`——即**长流程跑到后段时登录会话已失效回落锁屏**（沙箱代理下 Supabase 令牌刷新不稳），搜索页根本没渲染，不是产品缺陷。**判据**：失败读数里出现 `page-lock` / `document.body.classList.contains('zf-locked')` 为 true，即判「会话掉线假红」，不记产品 FAIL；复跑口径＝**重新登录 + 单独跑该检查点**（本批据此复跑 CP6，6/6 PASS、零 JS 异常）。长流程探针应把「会话是否仍有效」作为每个检查点的前置断言
- 探针取样截断坑（**跨批通用**）｜`slice(0, 60)` 这类定长取样｜断言「前往：问题详情」时，行文本前面是题干（可长达 40+ 字），定长 60 会把「命中：面试问答 · 前往：…」整段**截掉**，导致「文案不符」的**假红**。取样长度需 ≥ 200（或按标记定位而非全文截断）
- 优雅降级边界（批352）｜mod-b352 未就绪时｜线上一轮实测 58 个模块脚本并行下载、其中 11–23 个因代理抖动「疑似挂起」（含 b352 自身），此时 **BUG-293 的 chip 层不生效**（体检条带退回 app.js `zoCov()` 的纯文本计数，仍显示数字但不可点）——BUG-265 的模块加载横幅会提示「页面模块加载缓慢，建议刷新重试」。属**加载器层**问题（批352 未改加载器），复现条件=同页并行下载 58 个脚本的弱网环境，非本批引入

### 批次355 新增锚（批355b mount_links 服务端链接挂载 UI（方案A）· 2026-12-17）

- mod-b355·URL 校验三分支｜`function urlOk(`（mod-b355.js 内唯一）｜**坑：原实现正则字符类 `[^\\s:/?#]` 不允许 `/`，把 `courseware/a.html` 这类子目录相对路径误拒（placeholder 却宣传支持）**——修法改三分支：`^https?://` 绝对地址；`^\.?\/\S*$` 站内路径（/a.html、./courseware/a.html）；`^[^\s:]+\.html?$` 含子目录相对路径；`javascript:/data:/vbscript:` 前缀一律拒。**教训：URL 校验「支持相对路径」必须先自测子目录样本，字符类排 `/` 时相对路径只剩裸文件名**
- mod-b355·云行与 b272 并存隔离｜`data-b355="1"`（云行/chip 专属属性，grep 限定 app/mod-b355.js）｜云行**不带** `data-ext-open`/`data-ext-del`——app.js 与 b272 的 document 捕获委派摸不到云行，点击走本模块 window 捕获相位（`function onWinClick(`，preventDefault+stopPropagation）；b272 `regroup()` 整片重铺后云行被抹 → MutationObserver（childList，80ms 去抖 `function enhanceAll(`）补绘。**守卫必须「sig+DOM 行数双校验」**（吸收 BUG-264 教训：extPaint/regroup 整片重铺后 sig 与容器标记不变，只看标记会漏判）
- mod-b355·分组归位与临时分组｜`data-b355-adhoc="1"` + `data-cat="b355:<name>"`（grep 限定 mod-b355.js）｜云行按 category **名称**匹配 b272 分组（localStorage zf.mountcats.v1 同键读大类清单，`function catIdByName(`）；本地无同名大类（跨浏览器场景：新浏览器无预置三类的 localStorage）→ 补 `.zf-b272-group` 临时分组 shell，ghead 挂 `data-b272-toggle` 复用 b272 折叠通道；「未分类」恒排最后
- mod-b355·chips 编辑后就地刷新｜`function paintChips(`（唯一）｜**坑：幂等补绘只建新 chip 不更新既有——编辑改名后 #zfExtChips 文本停留旧名**。修法=已存在 chip 时 `span:last-child`（回落首个 span）textContent 与 title 就地同步。**教训：幂等渲染器「存在即跳过」会把改名/改描述这类「字段更新」吞掉——存在≠内容一致**
- mod-b355·编辑弹窗压挂载面板｜`wrap.style.zIndex = '145'`（`function openEdit(` 内，grep 限定 mod-b355.js）｜U.openModal 的 BUG-245 自动提层只扫 `.zfmod-backdrop/.modal-backdrop`，压不住 `#zfExtPanel`（z:141 运行时注入不在扫描集）→ 编辑弹窗必须手动设内联 z-index
- mod-b355·REST 表直连｜`function srvList(` + `function srvCreate(` + `function srvUpdate(` + `function srvRemove(`（均唯一）｜SB.table/insert/update/remove 四件套，insert/update 带 Prefer return=representation 回读行；401 → SB.refresh() 重试一次（`function req(` 内）。对齐 attachments 先例，无 RPC 无视图
- 冒烟｜tools/smoke_b355.cjs（30 断言）｜本地 HTTP 桩（/rest/v1/mount_links GET/POST/PATCH/DELETE 全真模拟：DB.rows 服务端状态+posts/patches/deletes 写操作记录）+ app/config.js 覆盖指向 localhost；**跨浏览器=第二个 puppeteer.launch 独立实例**（evaluateOnNewDocument 种 zf.mountcats.v1 只含自建大类「资料夹甲」无三预置）→ 服务端行经 REST 回读可见+adhoc 分组兜底+桩库状态回读三重佐证。**冒烟坑：①`Array.prototype.indexOf` 是全等比较不是子串查找**——断言 DOM `strong.textContent`（名称+「云端」tag 子元素文本拼接）时必须取 `childNodes[0].textContent`（首文本节点）剥离 tag 文本，否则「码点完全一致却 indexOf===-1」的假红；②evaluate 闭包不能引用 node 侧变量（`document is not defined`），跨侧数据一律收进 evaluate 返回值对象回 node 侧比对；③http.createServer 结尾 `});` 别写成 `};`
- 红控｜dist_b355_pre（git archive 05cc0f0=基线 40a2efb）32 红 ×2 全程不中断｜T1 创建区块缺位/T2 四要素不落桩/T3 chips 缺位/T4 编辑链断/T5 打开缺位/T6 跨浏览器不可见/T7 删除缺位——全部字面复现「无 mod-b355 时功能不存在」

### 批次356 新增锚（BUG-298 + BUG-299 修复 · 2026-12-17）

- mod-b355·计数后缀回落｜`function updateCounts(`（mod-b355.js 内唯一）+ 剥后缀正则 `/ · 云端 \d+ 个$/`｜**坑：把 `(S.rows||[]).length` 当成「要不要写计数文案」的门槛——最后一条云端链接删掉后 rows 变空 → 整个 if 跳过 → `#zfExtCount` 永远停在「1 个（内置 1 个） · 云端 1 个」（BUG-298，纯展示层：行与 chip 已即时消失、chip 已即时移除、等 12 秒不变、关面板重开也不变，只有整页重载才回落）**。修法=恒写计数条：先 `replace(/ · 云端 \d+ 个$/,'')` 剥掉旧后缀，再按当前云端行数决定是否拼「 · 云端 N 个」；写前比 `textContent !== t2` 免掉重复 DOM 写（重复写会喂给本模块 MutationObserver → `schedulePaint` → `enhanceAll` 回环）。**教训：计数/摘要文案不能用「有数据才写」当门槛——数据归零那一刻恰恰是必须回写文案的时刻**
- mod-b355·未登录提示按原文精确清｜`function syncAuthHint(`（唯一）+ `var HINT_LOGIN`（唯一）+ 清空判定 `(msg.textContent||'').trim() === HINT_LOGIN`｜**坑：旧实现只在 `!authed()` 时写「登录后可使用云端链接清单」，登录成功后只解禁按钮、不清文案 → 登录后立即打开挂载面板，云端区块仍挂着未登录提示，而「挂载到云端清单」已是可用态（随后创建成功），提示与按钮自相矛盾（BUG-299，QA 两次复现；整页重载后文案才为空）**。修法=登录态就绪时**只在提示仍是这句原文时**清空（`setMsg(msg,'',null)`），不抹「已挂载到云端清单… / 挂载失败：… / 已新建大类… / 云端清单加载失败：…」等真实反馈。**教训：状态提示与控件可用态必须同源收敛——按钮解禁时同步清掉「不可用」文案；清理提示按原文精确比对，不能无条件清空**
- 调用链（影响面）｜`updateCounts(` ← `function paintAll(` ← `function maybeLoad(`；`syncAuthHint(` ← `function paintAll(` ← `function maybeLoad(`；`maybeLoad(false)` ← `ZF_MOD.on('render', …)` ← app.js `renderAll()` 末尾 `window.ZF_MOD.emit('render')`（app.js:5765）｜**因此「登录完成」「面板开合」「列表重载」三条路径都会过这两个函数**——改这两个函数须回归：登录后立即开面板、删除最后一条云端链接、关面板重开、整页刷新后首开面板（BUG-264 防线：b272 本地挂载四组标题计数不得回归）
- 基线文案来源｜b272 `function fixCount(`（mod-b272.js 内唯一）写基线「N 个（内置 M 个）」；app.js `function extPaint(` 写「N 个（内置 M 个）」｜**两者都不含「 · 云端 N 个」后缀**，故剥后缀正则只需匹配本模块自己追加的那一段，不误伤基线文案
- 自测｜workdir 内 `verify_b356.cjs`（13 断言，**不入库**：本批禁止新建仓库文件）｜本地 HTTP 桩（/rest/v1/mount_links 全 CRUD + /auth/v1/token）+ puppeteer 双 profile：A=已登录建 1 条云端链接→删除→读 `#zfExtCount` 是否还有「 · 云端 N 个」；B=走站内退出按钮（`#zfLogoutBtn`）→ `body.zf-locked` → 真登录表单（`#lockEmailInput`/`#lockPasswordInput`/`#unlockBtn`）→ 读 `#zfB355Msg` 是否为空且按钮可用 → 再建一条确认「已挂载…」真实反馈未被误清。**红控：基线 mod-b355.js（sha256 前缀 0f9e4c3b649b2f9e）T298-B / T299-B / T299-B2 三红，修后全绿**

### 批次359 新增锚（功能增强批：内置条目收编云端 + b272 描述可编辑 + 总览按大类分组 · 2026-12-18）

- mod-b359·双播种竞态自愈｜`function dedupeNow(`（mod-b359.js 内唯一）｜**localStorage flag 只防本端重播，防不了多端并发首开各 POST 一条**（线上首日实测 2 条重复即此坑）；evaluate 检出 seed 行数 >1 → dedupeNow：保留 created_at 最早一条，其余逐条 REST DELETE（`SB().remove(TABLE,'id=eq.'+id)`）→ ZF_B355.reload → 重走 evaluate；S.busy 在途去重；失败 console.warn 下轮再试。冒烟 T7e 双播种注入自愈断言
- mod-b359·播种与隐藏链｜`function seedNow(` + `function evaluate(` + `function applyHide(`（mod-b359.js 内均唯一）｜已登录（authed）且 `ZF_B355.loaded()`（**新探针，区分「从未加载 rows=null」与「加载为空 []」——播种守卫的关键，不加载就播会把加载中态误当真空态**）→ mount_links 无 seed 行（`function isSeedUrl(` 匹配 six-sigma-ch1.html）→ POST 播种 {name:'六西格玛 · 第一章',url:'six-sigma-ch1.html',category:'学习文件',sort:0} → localStorage zf.b359.v1{seeded:true} → ZF_B355.reload 重拉 → applyHide(true) 置 `window.ZF_B359_HIDE_BUILTIN` + 调 app.js 导出的 `window.ZF_EXT_PAINT()` 重铺；flag.seeded 且无 seed 行=用户已删 → applyHide(false)（builtin 回硬编码兜底，不重播）；未登录恒不播种。evaluate 未加载重试上限 50×600ms；播种失败仅 console.warn 复位 busy 下次触发重试
- mod-b359·总览分组｜`function groupBox(` + `function domGrouped(` + `function groupNow(`（均唯一）｜#zfExtChips/#zfExtShelfList 内 chips 按大类分组：`.zf-b359-group` 壳（ghead 大类名+gbody chips **原件 appendChild 搬迁非克隆**）；组序=mountcats cats 序→云独有大类首见序→未分类恒末；chip 归类三矩阵=云行（data-b355=1 按 ZF_B355.rows 服务端 category 名）/builtin（^builtin: 归未分类）/本地面（`function metaMap(` 只读开 IndexedDB 读 meta.cat→cats 映射名，不动 schema）；幂等=sig（组序+组内 chip 键）+domGrouped() DOM 实况（壳在位且无游离平铺 chip）双校验——只看 sig 会踩 BUG-264 同型坏守卫（app.js extPaint/b355 paintChips 重铺后壳被抹而 sig 不变）；MO relTarget 覆盖 #zfExtChips/#zfExtShelfList/#zfExtRows 三容器
- mod-b272·描述字段｜`#zfB272EdDesc`（populateDetail/saveDetailEdit 内均唯一）｜编辑表单第三字段 textarea maxlength 200，与挂载时 #zfB272UrlDesc 同 rec.desc 字段；保存空值=`delete r2.desc`（不留空串占位）；成功后同步 #zfB262Desc 文本域+msg 带说明已更新；刷新后 meta 持久（IndexedDB zf.mounts.v1 schema 不动）
- app.js·三处微创｜extRows() 尾部 `if (window.ZF_B359_HIDE_BUILTIN) return user;`（滤硬编码内置，DOM 零残留，b262/b272 的 builtin 分支成休眠代码）+ extPaint() 内置计数动态化（list.filter(builtin) 实数，内置 0 不写「内置 N 个」段）+ `window.ZF_EXT_PAINT = extPaint` 导出 + ZF_MOD_FILES 注册行 ,'b359'
- mod-b355·加载态探针｜`loaded: function () { return S.rows !== null; }`（ZF_B355 探针内，grep 唯一）｜区分「从未加载」与「加载为空」——b359 播种守卫依赖；S.rows 初始 null，maybeLoad 未登录置 []
- 冒烟｜tools/smoke_b359.cjs（30 断言：6 源码锚+24 交互）｜HTTP 桩同 b355 款（mount_links 全 CRUD+posts/patches/deletes 台账）；三 profile：A 主链（播种→隐藏→改名/描述/改类→本地挂载→URL 挂载→描述编辑→reload 持久→总览分组→改类即时重分组）/B 第二浏览器 authed（播种行跨端可见+builtin 隐藏+分组）/C 未登录（builtin 回硬编码+未分类组+零重播）；红控 dist_b359_pre（远端 b1c7879 基线，GitHub contents API blob 重构，无 .git 本地仓的替代法）29 红 + T0f 绿（index 冻结属预期）
- 冒烟坑（本批新踩，排错首查）｜①puppeteer `p.evaluate(() => outerFn(...))` 把箭头函数按字面序列化、node 侧外层函数不随行（`outerFn is not defined`）——跨侧逻辑必须 `p.evaluate(fn, arg1, arg2)` 传参或全内联；②**新增「自动播种」类功能必须核对所有挂载面冒烟的桩行为分岔**：smoke_b355 有真 mount_links 桩→播种 POST 真落桩，posts/DB.rows/chips/组数断言全要按 url 剔除 six-sigma-ch1.html 后再断（本批 7 处：T2a/T2c/T6a/T6d/T6e/T7c/T8a，含 builtin 隐藏后未分类组常空不渲染→组数 4→3）；b262/b272 桩对 POST 回 `{}`→SB().insert 解析非数组抛错→播种失败重试、builtin 未隐藏，旧断言反而全绿——**同一新功能在「真桩」与「回退桩」两套冒烟里走向完全不同**；③红控基线无 .git 时用 GitHub contents API 按 ref 取 blob base64 重构基线树
- 已披露边界｜①用户删播种行后换新浏览器会重播一次（无服务端墓碑，不引入新 SQL 的取舍）；②用户把播种行 url 改成不匹配 six-sigma-ch1.html → applyHide 回 false，builtin 硬编码与用户改后行并存两条；③未登录访客恒见硬编码 builtin（归未分类组）；④总览分组只作用于 #zfExtChips/#zfExtShelfList 两容器，挂载面板 #zfExtRows 分组仍由 b272/b355 原有逻辑承载


### 批次362 新增锚（开发批·M3-F22 标签定义与使用计数 + M8-F04 资料库验收②③收尾 · 定论=均已实现零代码改动 · 2026-12-18）

- **定论（本批最重要）**｜M3-F22 全量已在批80 mod-tag.js 实现（rowHtml「被 N 个节点使用」计数行 + zf80-def 一句定义输入 + saveDef→fn_tag_upsert{p_definition} + zero-only 筛选 + startBulk/doConfirm 批量解绑 fn_tag_delete 逐条）；M8-F04② 天然成立（fn_material_add 纯插入无覆盖逻辑，同名两条并存 id 不同）；M8-F04③ 已在批16 实现（app.js `function zoMatToggle(` 就地展开/收起 + `['[data-reveal-material]'` handler→fn_material_reveal 揭示留痕 + renderInbox 敏感挂 data-reveal-material/非敏感挂 data-zf-material-open）。**本批零 app 代码改动**，交付=全链实测 + 工具 + 本锚。
- 实测工具｜tools/live_check_b362.cjs（31 断言）｜REST 夹具（fn_tag_upsert 建标签A/B、fn_node_create+fn_node_update{tags} 挂标签、fn_material_add 同名两条+敏感一条）→ 浏览器登录→标签库抽屉（计数/定义预填/改定义保存/0使用筛选/批量解绑）→ REST 删节点证计数-1→资料库（同名两卡 UI 并存/就地展开/收起还原/敏感无展开钮+揭示留痕徽标）→ fn_material_delete 清理。两轮 31/31 全绿；门禁 tests/smoke 44/44 EXIT=0。
- 冒烟坑（本批新踩，排错首查）｜①**重载后只等 ZF_MOD.ready/D.modules 会抢跑**：boot 尾部 `bootNavKeepModals(function(){ nav('dashboard'); ... })` 在 loadProfile+renderAll 之后才发生，早切好的页会被兜回（症状：目标 page display:none、卡片 rect 全零、DOM 存在性断言却恒过）——**门=reload 后立即 hook `window.ZF_UI.navigate` 计数 ≥1 再切页**；不能 hook history.pushState（壳 navigate 只在 hash 变化时才调 pushState，同 hash 兜回计数恒 0）；②**html{scroll-behavior:smooth} 下 scrollIntoView 是异步动画**：evaluate 内紧跟读 rect 拿到的是滚动前坐标，mouse.click 落陈旧坐标会点中别的元素（实测点中侧栏导航把页面切走）——测点坐标一律 `scrollIntoView({block:'center',behavior:'instant'})`；③资料列表 order=created_at.desc 新在前：同名夹具点开的首张可能是后创建那条，断言别写死「第一份」；④**Node 侧常量不可进浏览器谓词**（谓词在页面上下文求值，外部 const 未定义→pageerror）；⑤#resourceView 冻结页初始 hidden：卡片渲染不依赖可见性——DOM 存在性断言对 hidden 视图恒过，可见判据必须量 rect>0（KM 可见性前置判据的又一实证）。
- 已披露边界｜①v_materials.tags 列存在但库内样本非空 0 行——「按标签可筛」无数据可筛，仅给列在位+类型 chips 6 枚在位证据；②回收站留软删夹具节点（已摘标签可恢复）；③wf 助手透传多参必须 rest 参数写法（箭头函数 arguments 指向 CommonJS 包装参数，必错传参）。

### 批次364 新增锚（开发批·M8-F04① 资料库挂标签+按标签筛选（用户 2026-12-18 拍板「要挂标签的」）· 2026-12-18）

- **定论**｜v_materials.tags 列在但未接线（批363 实查：32 行非空 0 行、fn_material_add 仅 4 参）。本批接通三链路：入库带标签（api.js materialAdd 第 5 参 p_tags，PGRST202 降级重发不携 p_tags+`__b364TagsDropped` 标记→入口 toast 如实提示）｜卡片显示标签+补挂编辑（mod-b364 装饰层，fn_material_tags_set 全量覆盖，404 时如实报「未写入」不谎称成功）｜标签筛选条 #zfB364TagBar（DOM 隐藏式过滤，与宿主类型 chips AND 组合，跳过模板行 data-zf-tpl）。**SQL #50 草稿（sql/050_material_tags.sql，4.31→4.32）交总调度执行，执行前库内仍是旧 4 参签名——一切带 p_tags 写入走降级链路，行为=验收⑤旧口径。**
- 改动清单｜sql/050_material_tags.sql（新，§0 版本闸/§1a 备份旧定义到 _zf50_state/§1 DROP+CREATE 5 参 p_tags text[] default '{}' 去重规范化 btrim/§2 fn_material_tags_set 归属校验 user_id is null or = auth.uid()/§6 自检夹具/§7 schema_version 4.32+config.sql50_report）；api.js zfTagsParse+materialAdd 5 参+materialTagsSet；app.js zoMatWhole 面板 #zfMatWholeTags+datalist 挂接+ZF_MOD_FILES ,'b364'；mod-b76.js rawModalHtml #zfB76RawTags+doRawSave 第 5 参；mod-b364.js（新模块）；docs/DATA_DICTIONARY.md 两行。
- **词典取舍**｜标签建议词=fn_tag_list 节点词典 ∪ 既有资料 tags（datalist #zfB364TagList，纯建议不强制）——资料标签是自由 text[]，节点侧词典的改名/合并/定义只作用于节点，不影响已落库资料标签；复用成本高，按施工说明允许自由文本并披露。
- 自测｜tools/smoke_b364.cjs（30 断言：T0 源码锚×6/T2 卡片 chips+编辑钮/T3 筛选条+计数+AND 组合/T4 编辑弹窗保存/T5 PGRST202 双降级如实提示/T1 整篇入库带标签/T7 旧载荷不携 p_tags/T6 b76 弹窗/T8 datalist/T9 零 pageerror）两轮全绿；红控 dist_b364_pre（git archive 551cd87 基线）**23 红 ×2 稳定不中断**、9 绿（T0e/T2a/T3e/T4c/T5c2/T7a/T7b/T6a/T9——恰为「旧链路不变」项，即验收⑤的基线不变性证据）。
- 冒烟坑（本批新踩，排错首查）｜①**模块命名空间是 `window.ZF_MOD` 不是 window.ZM**——头行写错模块静默不初始化（脚本 200 但探针 ZF_B364 undefined，仅 console.error 一行线索），对照 mod-b76.js:41 头行写法核对；②**sb.js request() 抛的错误对象只有 e.status+e.body、从不设 e.code**——PGRST202 判断必须查 `e.body.code === 'PGRST202'`（api.js 降级重发与 mod-b364 isMissingFn 两处都要 e.code/e.body.code/status 404 三查），只查 e.code 的降级链路在真库上永不触发；③**#resourceTabBtn 只翻 hidden 属性、不触发重渲不发事件**——ensureTagBar 不能以「视图当前 hidden」早退，否则首次切进资料库标签条永不出现（标签条在 #resourceView 内部随宿主显隐，提前渲染无害）；④**空结果缓存 TTL 必须分档**（非空 60s/空 15s）——登录前 fn_tag_list 抛 AuthError+materials 空→空词典被 60s 锁死，登录后 datalist 建议词迟迟不出现；⑤红控基线缺席选择器（#zfB364TagModal 按钮等）上 page.click 直接抛「No element found」中断脚本——必须 page.$ 守卫+条件点击+缺席时记 fail 断言，红控要求全程跑完两轮取稳定红集。
- 已披露边界｜①SQL #50 执行前：入库/编辑的标签均不落库但如实提示（不谎称成功），筛选条按「库内 tags 全空」渲染（全部 chip ×0+空库提示）；②标签筛选为客户端 DOM 隐藏式（仅作用于已渲染卡片，与 b76 既有类型 chips 同款口径，非服务端过滤）；③fn_tag_list 词典只做建议源，资料标签与节点标签两套数据互不同步。

### 批次366 新增锚（合并开发批：M2-F10 总览计数可点明细 + OBS-B357-1 登录提示即刻清空 + 工程基建三件套 + BUG-302 复制编号自动后缀 + OBS-234 口径补录 · 2026-12-18）

- **M2-F10 总览计数可点明细（mod-b366 段一）**｜落点=总览页 stats-grid 三卡（知识节点/已整理内容/待确认问题），项目卡批417 前硬编码 '0'——批417 BUG-321 已接真实口径（D.projects 活跃数），明细面板仍只覆盖三卡。计数与清单同一数据源：`function countFor(` / `function itemsFor(` 复用 renderDashboard 同一表达式（st.nodes/statusCounts['已整理']/st.pendingItems 优先、D 缓存兜底），fn_stats 同源不另造口径。点击计数展开 #zfB366Panel（`function openPanel(`，标题+计数+×收起钮 data-zf-b366-act="close"，条目 .zf-b366-item data-zf-b366-act="jump"）；`function jumpItem(`：node/done → ZM.api.openNode，pending 有 id 同、无 id nav('pending')。卡识别靠 `CARD_KEYS` 按 .stat-copy span 文本匹配（抗调序）。ZM.on('render') 钩重填开着面板+paintCardStates。与 BUG-293（批352 体检条带 chip 化）互补不重叠：352 管体检条带、366 管统计卡。
- **OBS-B357-1 登录提示即刻清空（mod-b366 段二）**｜`function clearAuthHintNow(`：msg textContent 精确 === HINT_LOGIN「登录后可使用云端链接清单」才清空 + removeAttribute('data-tone') + btn.disabled=false（BUG-299 口径不回归：只认原文精确比对）。**触发形态定论**：250ms setInterval 幂等清扫（`window.ZF_B366_AUTH_MS` hook 可调，>0 且 <10000 生效），登录态下每拍检查——首版「未登录→已登录跳变检测」失败原因=模块经 ZF_MOD_FILES 在 boot() 内（signIn 之后）加载，init 时 session 已就绪，跳变永远等不到；改为每拍清扫。安全性：b355 只在未登录态写 HINT_LOGIN，登录态出现即残留，清扫无副作用。实测清空时延从 7.5~8.9s 降到 ≤250ms（一个轮询拍内）。
- **BUG-302 复制编号自动后缀（mod-b366 段三，用户拍板选B）**｜**取舍**：选「自动加后缀『-副本』」而非「留空让用户填」——留空把每次复制变强制填表、空编号节点更难辨认；自动后缀零打扰可预测，撞号时服务端仍报重号、走 b91 既有改名流兜底。实现不改 mod-b91.js（批次文件不重叠纪律）：①`function wrapNodeCopy(` 包装 window.ZF_API.nodeCopy——`!dryRun && renames == null` 且源有编号才注入 `renames[id]={number:num+'-副本'}`（COPY_SUFFIX），`api.__zfB366CopyWrapped` 幂等标记，render 钩补 wrap；②`function patchCopyPlan(` MutationObserver(body,{childList,subtree,characterData}) 把 #zfB91CopyPlan 里「编号无重号，可直接复制」替换为「与源节点同号「X」——跨位置同号不算冲突（同父重号才拦截），确认复制时副本将自动命名「X-副本」」（替换后不含目标子串天然幂等）。BUG-028 口径（同父下重复编号无冲突标记）不回归：同父重号仍由服务端拦。
- **OBS-234 口径补录（设计口径，零代码改动）**｜**结论**：v_relations 视图只暴露 node↔node 子集是设计口径——关联页=节点间关系总账；材料↔节点归属在资料库血缘面板查看。**实查（2026-12-18 REST 实测）**：relations 基表 22 行（12 行 invalidated_at 置位）；v_relations 3 行 = 基表「未失效 且 双端点均在 v_nodes 现役节点集（403 行）」的子集（7 条被排除行的端点全部 MISSING 于 v_nodes）；材料↔节点归属不在 relations 基表，由 material_links 基表承载（authenticated 42501 未授权），经 v_material_links / v_node_materials 两视图暴露。本条目取代批372 锚节「OBS-234…不入手册」注记（用户 12-18 拍板选A 补录手册）。
- **工程基建三件套**｜①package.json：scripts {smoke, smoke:all（6 脚本串联）, smoke:offline（两个 mock 脚本）, test}，devDependencies {puppeteer-core:^23.0.0}，private:true；②.github/workflows/smoke.yml：push[main]+workflow_dispatch，ubuntu-latest，checkout@v4→setup-node@v4(node22)→browser-actions/setup-chrome@v1→npm install→SMOKE_CHROME=steps.setup-chrome.outputs.chrome-path、SMOKE_BASE=线上站→npm run smoke；③Chromium 路径钉死：tests/smoke/chrome_path.cjs `function resolveChrome(` 解析顺序=①env SMOKE_CHROME→②tests/smoke/smoke.local.json 的 "chrome" 字段（.gitignore 已列）→③SYSTEM_CANDIDATES（/usr/bin/chromium-browser、/usr/bin/chromium、/usr/bin/google-chrome、/usr/bin/google-chrome-stable、/snap/bin/chromium、macOS Chrome）→④puppeteer executablePath()→全落空抛带修复指引的错误；6 个冒烟脚本的 `const CHROME = ...` 全部改调 resolveChrome()。
- **冒烟坑（本批新踩，排错首查）**｜①**模块在 boot() 内加载、init 时 session 已就绪**——「未登录→已登录」跳变检测等不到，登录时延类用例必须改为「登录态每拍幂等清扫」；②**登录计时用例必须先测清空再等解锁**——先等 body.zf-locked 解除（~6s）再测清空会把测量起点推迟到解锁后，clearMs 测出 5948ms 假值（probe_auth_timing.cjs 实测提示在 1984ms session 就绪瞬间已清）；③**liveCopyProbe（开窗 dry_run）只 renderCopyPlan 不写 ctx.pre**——直接点确认时 doCopy 的 conflicts 为空、b91 改名流不触发；冲突场景须先点 [data-b91-act="copy-precheck"]（doCopyPrecheck 写 ctx.pre）再确认，断言值用输入框预填 'B361-1-副本'（≠源编号自动后缀，可区分两条链路）；④红控基线（git archive HEAD）缺席选择器上 page.click 抛「No element found」中断——page.$ 守卫+条件点击+缺席记 fail，红控须全程跑完取稳定红集。

### 批次372 新增锚（知识管理批：自查清单位 36/37 + 排错手册错误码口径 + 附C 索引补登 · 2026-12-18）

- **本批性质**｜纯文档增量（知识管理批），**零 app 代码改动、零 SQL、零新增仓库文件**；来源=2026-12-18 当日变更清单（批359 / 362 / 364 / 缺陷登记 BUG-300~303 / QA 批361·363·367 实测记录）与总调度例行派单。
- §9 新增第 36 条（BUG-300 型·幂等/防重标记只存 localStorage → 多端并发双播种）｜实例锚 `mod-b359.js` `function dedupeNow(`；判据=「服务端幂等 + 启动去重自愈」，本地标记只当性能优化；回归要有双端并发注入用例（`tools/smoke_b359.cjs` T7e）。
- §9 新增第 37 条（BUG-303 型·静态原型行 + 启动空窗双误导）｜`index.html` 硬编码演示行（回收站 3 条原型行）与 BUG-250/251 空窗叠加；判据=未就绪态只许加载占位、不许出现具体条目；**空窗族新增成员：BUG-250 / BUG-251 / BUG-303**。
- §8 排错手册通用纪律新增一条｜「错误码必须查 `e.body.code`，不能只查 `e.code`」——`app/sb.js` request() 的错误对象只有 `e.status`+`e.body`（无 `e.code`），PGRST202 判断须三查（`e.code` / `e.body.code` / `status===404`）；例外=`function timeoutError(` 自产 `code='ZF_TIMEOUT'`。**本条在批次364 锚与附B（`materialAdd` 词条）本已各自记录，本批只做「排错手册入口化」——让首查路径能命中，口径零改动。**
- 附C.0 索引补登｜原表停在 356，缺 372 / 364 / 362 / 359 / 352 / 345 六行（锚节正文早就存在，只是索引未登记）；本批只补索引行、锚节正文一字未改。
- 核对结论（本批「补漏」实测）｜批359 / 362 / 364 三批自报锚节**均已落手册**：附C「批次359 新增锚」（播种/分组/描述字段/三处微创/冒烟坑/已披露边界六类齐）、「批次362 新增锚」（定论=零代码改动 + `tools/live_check_b362.cjs` 31 断言 + 5 条冒烟坑）、「批次364 新增锚」（三链路 + SQL #50 未执行边界 + 5 条冒烟坑）；批364 的 api 侧口径另见附B `materialAdd` 词条。**未发现缺失锚节**，故本批只补索引与入口，不重写既有锚。
- 未纳入本批（如实说明）｜BUG-301（合并无审计事件，新建）、BUG-302（复制副本与源同编号，修复并入批366）在缺陷登记清单内，但派单未要求写入手册，本批不新增其条目；OBS-234（关联页=节点间关系总账、材料血缘看资料库血缘面板）属设计口径——**已由批366 按用户 12-18 拍板选A 补录，见「批次366 新增锚」。**

### 批次368 新增锚（开发批·挂载素材挪私有存储(方案B)+公开/私有双模式 · SQL #51 草稿 · 2026-12-18）

- **本批性质**｜挂载域安全批：挂载 HTML 素材从公开仓库挪 Supabase 私有桶（kb-materials，public=false，仅 authenticated 可读），挂载链路升级公开/私有双模式。**SQL #51 只起草不执行**（`sql/051_private_mount_storage.sql`，版本闸 4.32→4.33、须先跑 #50），代码对 SQL 未执行有 degraded 降级（全公开口径、上传置灰、不炸线上）。
- **打开方式裁决**｜**signed URL（POST /storage/v1/object/sign，expiresIn=300s）+ blank-first window.open**：大 HTML（1.4MB）原生流式渲染不过 JS 内存，防弹窗拦截靠先开空标签再换地址；弃「认证下载+objectURL」（大文件进内存、伪下载体验差）。
- **三方自激循环（本批最大坑，mutPerSec=264 实测）**｜b368 装饰摘 chip 的 `data-b355-open` → b355 paintChips 活跃清扫判死、顶层重建（b359 组壳外游离）→ b359 groupBox 全清重收编 → childList 又触发 b355 schedulePaint → 永动振荡（30ms/80ms 去抖接力）。**修法=b355 paintChips 两处选择器键扩展认 `data-b368-open`**（与 b359 groupBox 分组键同款一行兼容）——装饰态 chip 认活不重建，全链收敛 mutPerSec→0。教训：**跨模块装饰「摘除宿主属性」前必须查清宿主所有以该属性为键的清扫/重建/实况校验逻辑**。
- **chip 徽标位置坑**｜b355 paintChips 就地刷新改名文本用 `span:last-child` 锚——徽标 appendChild 会抢锚（新名字写进徽标）；徽标必须插名字 span **之前**。冒烟断言同步沿用 last-child 锚（双向兼容无徽标基线）。
- **冒烟三坑**｜①未登录 profile 必须独立 browser context（同 browser 同 origin 共享 localStorage，pA 种的 zf.session.v1 泄漏到 pB）；②b355 清扫重建 chip 与 b368 30ms 装饰去抖有窗口期，chip 断言前 waitForFunction 等装饰完成态；③编辑弹窗装饰失败曾永久卡半装饰态——幂等 marker 必须全部步骤成功后置位（insertBefore 参照节点错误被 try/catch 静默吞掉是根因）。
- **冒烟适配披露**｜b355/b359 冒烟 index-frozen 基线追认批370(a932d24) 合法改动（288997/974e4187）；b359 T2 编辑私有种子行改走 b368 保存钮（无 b368 基线回落原生钮，PATCH 同为三字段）；b359 ovSnap chips 文本取名字 span（徽标前缀不污染）。**本批破例改 b355 两行**（原「零改动」纪律让位于 P0 自激循环），回归 smoke_b355 30/30 为证。
- **已披露边界**｜①SQL #51 未执行前线上全公开口径（degraded），six-sigma-ch1.html 迁移+仓库删除在 SQL 执行后的下一轮；②GitHub Pages CDN 缓存——仓库删除后旧 URL 可能仍 200 一段时间，下轮如实实测；③免费版配额：存储 1GB/单文件 50MB/月出站 5GB，上传链路已有 50MB 守卫与友好提示。

### 批次377 新增锚（开发批·BUG-306 私有素材渲染通道修复（签名 URL 显示源码）+ BUG-307 冒烟基线刷新 · 2026-12-18）

- **BUG-306 平台事实（根因）**｜Supabase 对**共享域名**（*.supabase.co）Storage 的对象响应一律改写 `content-type: text/plain` + `x-content-type-options: nosniff` + CSP `default-src 'none'; sandbox`（官方 changelog 2024-10-02，防存储型 XSS/钓鱼）——签名 URL 直开 HTML 必显示源码，与鉴权/字节完整性无关（实测 six-sigma-ch1.html 取回 1,390,728B 一字不差）。**凡共享域名 Storage 存 HTML 都受此约束，直开渲染不可行**。
- **渲染通道新裁决（取代批368「signed URL 直开」）**｜openPrivatePath：sign（expiresIn=300s，登录 JWT 口径不变）→ **同页 fetch 签名 URL 取字节**（QA 实测响应带 `access-control-allow-origin:*`，跨域可读；`function fetchBytes(`，30s AbortController 超时·BUG-257 纪律）→ `new Blob([bytes],{type:'text/html'})` → `URL.createObjectURL` → blank-first 开的空标签换 blob: 地址（60s 延迟 revoke——立即回收新标签会拿死链空白页）。代价=字节过一次 JS 内存（50MB 上限内 1.4MB 实测秒级），换来 blob: 同源渲染不受平台 content-type 改写约束、不引入第三方域。
- **失败兜底口径**｜fetch 失败/非 200/超时：关掉先开的空标签 + toast 走 `stMsg` 译码（不泄裸状态码·BUG-021 纪律）；未登录侧零变化（toast 拦截 return false、sign 零调用、零新标签）。
- **BUG-307（测试债）**｜smoke_b368 T0f + snapshot_scope_mock_check U9 + node_create_path_check T7 三处硬编码 index.html 基线（288,997/974e4187、289,862/d61e0c21）随集成变更持续误报 → 统一改**相对断言**：工作树 index.html 与 `git show HEAD:index.html` 逐字节+sha256 一致（语义=「本批不动 index.html」，免每次集成手工刷）。smoke_b368 红控集因此收窄为 T0a~T0e+交互用例（T0f 不再随基线目录变红）。**其余约 20 个 tools/smoke_b*.cjs 的同型硬编码基线不在本批范围，未动**。
- **冒烟/live 坑（本批实测）**｜①红控基线无 `ZF_B368.lastBlob` 探针——evaluate 直调抛 TypeError 中断全程，探针调用必须 typeof 守卫+catch 落 null 记红；②`--single-process`  chromium 下第二个 browser context `newPage()` 断 CDP（ProtocolError），未登录对照组必须独立 browser 实例；③puppeteer 新版无 `createIncognitoBrowserContext`（改名 `createBrowserContext`），多版本并存环境需 typeof 探测；④字节对账别拿 blob 页 outerHTML 长度比（序列化后 ≠ 源字节），走 `ZF_B368.lastBlob().bytes` 探针。
- **产物**｜改 5 文件：app/mod-b368.js（fetchBytes+openPrivatePath 重写+lastBlob 探针）、tools/smoke_b368.cjs（T0f 相对断言+T2c/T2d/T2e/T10 blob 通道断言+桩 text/plain 头模拟平台）、tests/smoke/snapshot_scope_mock_check.cjs U9、tests/smoke/node_create_path_check.cjs T7（相对断言）、tools/live_check_b377.cjs（新建，12 断言线上全链：平台三头复核+blob 渲染 title/h1+字节 1,390,728 对账+未登录零回退+零 JS 异常）。

### 批次381 新增锚（开发批·BUG-309 fn_node_copy 改名流查重（SQL #53 草稿·只起草不执行）+ BUG-308 mod-b359 播种幂等加固 · 2026-12-19）

- **本批性质**｜三段式工作流：沙盒写码+自测，**不推 main、不执行 SQL**；SQL #53 草稿随交付评论全文回传（不入仓库），由总调度统一执行。仓库侧改动=mod-b359.js（BUG-308 加固）+ tools/smoke_b381.cjs（新建）+ 本手册。
- **BUG-309 根因与修法**｜fn_node_copy 既有 conflicts 检测只覆盖「源节点原编号」（dry_run 如实报重号、改名框预填「X-副本」），但用户人为把改名框改成目标位置已有编号时服务端不二次校验、同号副本直接落库（批374 QA 实测顶层落第 5 个「9」）。修法（方案A，用户默认批准）：SQL #53 在函数首 `BEGIN` 后注入自包含带标块 `<<zf53_rename_guard>>`（own DECLARE，不依赖函数局部变量），对 p_renames 显式编号按**与既有 conflicts 完全一致的口径**查重——目标父下（parent_id 对应 p_target_parent，含 null 顶层）/同 module_id（取目标父节点的 module_id；p_target_parent 为 null 时取源节点自身模块）/同 number/非源自身/非回收站——命中即 raise exception（P0001），文案含「重号」与冲突编号。**只查根副本改名键（v_rk = p_node）**：子节点的父是本事务新建节点，天然无冲突。
- **前端零改动定论**｜b91 doCopy 错误分类链：raise P0001 且文案含「重号」→ isBizReject 真 → isInternalDbErr 假 → 落 `m.indexOf('重号') >= 0` 分支 = toast(m) + doCopyPrecheck() 重跑预检 + 按钮恢复「确认复制」（mod-b91.js `function doCopy(` catch 段）。**raise 文案必须同时含「重号」（b91 匹配键）与冲突编号（复验要求）**。批366 预检文案与 BUG-028 拦截承诺至此兑现。
- **SQL #53 施工要点（#46 先例）**｜函数体 REST 不可读（config 表 authenticated 42501），采用 pg_get_functiondef 取线上定义 → regexp_replace 首 `\nBEGIN\n`（无 'g' 旗标=仅首处）注入 → CREATE OR REPLACE 写回；守卫双锚（`_zf30_copy_map where true` 与 `conflictWith` 子串必须存在，否则 raise 整体回滚 fail-closed）；备份落 `config.sql53_fn_node_copy_backup`；版本闸 4.34→4.35（config.value 一律 to_jsonb 包装写入、trim 引号读取——SQL #43 教训）；单事务 begin…commit 可重跑（4.35 重入幂等早退）；RLS 与 security definer 不动。
- **自check 六用例（草稿 §3 fixture，执行后零残留）**｜①conflicts 检测不变（恰报与既有 B 重号 1 条）；②rename '9' 显式同号 → raise 含「重号」+「9」；③rename '9-副本53' 正常路径零变化（副本落库+删除还原）；④rename '9' 复制到**另一父下** → 跨位置同号放行（BUG-302 口径不回归）；⑤目标侧同号节点在回收站（deleted_at 置位）→ 不算冲突；⑥无 renames 实跑同父同号 → BUG-028 既有 raise 保留。
- **BUG-308 根因与修法（纯前端，零 SQL）**｜mod-b359 播种决策原看 `rowsNow()`（ZF_B355 缓存行）——新鲜浏览器/多标签竞态窗内缓存未回源，两会话同判「无种子」各自 POST 一条（BUG-300 前科同型；dedupeNow 下轮自愈但属幂等缺口）。修法：新增 `function srvSeedRows(`（REST 直查 mount_links 服务端实况、isSeedUrl 过滤，绕过缓存）+ seedNow 重写为三段——**插前查**（服务端已有 1 行→采用不播（saveFlag+applyHide+reload/evaluate）；>1 行→不插、直接 dedupeNow；查询失败→不盲播、console.warn 下轮重试）→ ins(payload)（PGRST204/42703 legacy 回落保留）→ **插后回读 reconcile**（>1 行→dedupeNow；==1 行→saveFlag+toast+reload/evaluate）。dedupeNow 一字未改（保 created_at 最早一条=canonical ad49bfc3 口径不变）。
- **冒烟坑（本批实测）**｜①smoke 桩的 mount_links GET 按查询串全量回行（srvSeedRows 的 select/order 参数不影响），与真实 PostgREST 行为差异在桩侧容忍；②双会话竞态模拟用「桩侧 POST 屏障」（第一笔 POST 挂起至第二会话完成插前查再放行）才有区分性——无屏障时旧版也可能恰好串行不红；③断言终态行数必须数桩 DB 实况而非 DOM（applyHide 只影响 DOM 不影响行数）。
- **产物**｜改 3 文件：app/mod-b359.js（srvSeedRows+seedNow 重写，头注记批381）、tools/smoke_b381.cjs（新建：T0 源码锚、T1 BUG-309 前端契约（stub fn_node_copy 实跑 raise P0001 重号→toast+预检重跑+按钮恢复）、T2 双会话竞态零重复种子、T3 服务端已有种子采用不播、T4 正常播种回归、T5 dedupeNow 自愈回归、T6 零 JS 异常）、docs/DEV_HANDBOOK.md（本节+附A.2 b91 复制行+mod-b359 模块行+附C.0 索引行）。SQL #53 草稿在交付评论内联，不入仓库。

### 批次384 新增锚（开发批·BUG-268 恢复后再删误报版本冲突修复 + BUG-289 附件自动同步资料来源标记 · 三段式不推 main · 2026-12-19）

- **本批性质**｜三段式工作流：沙盒写码+自测，**不推 main、零 SQL**；改动包（git diff + 基线指纹）随交付评论内联回传，由总调度派集成部署批。仓库侧改动=app/mod-b94.js（BUG-268 最小改）+ app/mod-b384.js（新建，BUG-289）+ app/app.js（ZF_MOD_FILES 注册一行）+ 本手册。测试脚本 tools 不入仓库（三段式口径）。
- **BUG-268 根因（产库实测坐实）**｜fn_node_restore 未纳入 b94 rev 跟踪：恢复后 EXT rev 缓存滞留删除前值，trashNode 带旧 p_expect_rev 触发真实乐观锁冲突「删除失败：该内容已被另一处修改」。探针实测 rev 序列：建 0/0 → 删父 **1/1** → 恢复 **2/2**（**trash 与 restore 均级联进位整棵子树 rev，父子同幅**）；基线缓存恢复后父=1 子=0（REST 真值 2/2），带旧 rev 再删 → `{"conflict":true,"currentRev":2}` 字面复现。
- **BUG-268 修法（对任务书建议的修正）**｜任务书建议「纳入 REV_TABLE」，但 DATA_DICTIONARY 实证 fn_node_restore 签名仅 `p_node uuid`、**无 p_expect_rev 形参**——照字面纳入会被 PostgREST 打成 404 PGRST202、恢复全链断（BUG-266① fn_node_copy 同型教训）。改法：mod-b94.js 新增 `var RESYNC_AFTER = { fn_node_restore: ['p_node','node'] }` 旁路表（grep 锚 `var RESYNC_AFTER` 唯一）——**不注入期望 rev**；成功后先单点 `resync`（与 move/merge 同一路径）、**再 `extLoad(true)` 全量对齐**（级联进位下子节点 rev 也必须刷新，单点回读只够父节点），await 完成后才交还调用方。REV_TABLE 一字未动，删除乐观锁既有拦截不回归。
- **BUG-289 根因与修法（纯前端，零 SQL 零回填）**｜附件自动同步资料（mod-it17 `syncMaterial`，批336 起正文固定写「由节点附件上传自动同步」）默认 status=已拆解，与人工拆解混计。产库实测存量自动同步行 **0 条** → 特征识别即全量兼容方案，无需回填。新建 mod-b384.js：`var AUTO_RE = /由节点附件上传自动同步/` 按 body 短语识别（未来批336 后的真实同步行天然命中）；①#resourceView toolbar 与 list 之间注入来源条 #zfB384SrcBar（chips「全部/人工资料/附件同步」+ 拆分统计「已拆解 N 条＝人工拆解 X · 附件同步 Y」，与 REST 真值对照）；②自动同步卡 .zf-mat-meta 追加可见标记 `<span class="zf384-src">附件自动同步</span>`；③三态筛选用 `data-b384-hide` 属性 + CSS `!important` 规则（**不用 inline style**——b364 的 applyFilter 会 `el.style.display=''` 解除隐藏，两层过滤防踩踏；批205s 教训：正向命中选择器）。
- **验收证据（tools 外冒烟，fix 26/26 ×2 轮全绿、pre 红控 19/19 全区分）**｜fix 树：T5 恢复后缓存 rev==REST 真值（父+子 2/2）、T6 零等待再删一次成功 trashed=2、T3 恢复返回体 restored/revivedRelations 零变化、T4 恢复请求载荷无 p_expect_rev（page.on('request') 抓包）；M1 拆分统计与 REST 一致、M2 自动卡带标记人工卡不带、M3~M5 三态筛选显隐正确、M2b 与 b364 标签条并存。红控（git 基线副本）：R1 字面复现 rev-conflict「该内容已被另一处修改」、R1b 缓存陈旧（父 1<2）、R2/R3 无来源条无标记。全程零未捕获 JS 异常。
- **冒烟坑（本批实测）**｜①**同一 evaluate 里「恢复→再删」全链跑完再读 REST 真值必错**——再删成功 rev 再次进位（2→3），T5 拿「恢复后缓存」比「再删后 REST」恒假红；修法=flow 拆两段 evaluate，REST 真值在恢复后、再删前的窗口采样；②夹具资料落「已拆解」拆分口径靠 fn_material_add 时 status 传参 + link 建链，EXP 统计必须从 REST 实拉（v_materials 全量 + body 短语过滤），不写死。
- **产物**｜改 4 文件：app/mod-b94.js（RESYNC_AFTER 旁路 + wrapRpc 成功支路 extLoad 对齐 + ZF_B94 导出补 RESYNC_AFTER）、app/mod-b384.js（新建，来源识别/统计条/卡标记/三态筛选，探针 window.ZF_B384）、app/app.js（ZF_MOD_FILES 加 'b384' 一行）、docs/DEV_HANDBOOK.md（本节 + §732 行 b94 锚 + §857 行恢复锚 + 批次269 相邻 note 打「已被批次384 修复」标 + 附C.0 索引行 + 模块清单 mod-b384 行）。残留披露：冒烟/探针夹具节点（B384fix/B384pre/B384夹具父 前缀）软删留回收站 30 天保留期；资料夹具已解绑+删除零残留。

### 批次388 新增锚（性能优化批·冷启动模块加载提速：多通道引导器 boot-b388 + loadMods v2 内联执行 · 三段式不推 main · 2026-12-19）

- **本批性质**｜三段式工作流：沙盒写码+自测，**不推 main、零 SQL**；git diff 改动包随交付评论回传，由总调度派集成部署批。用户拍板优化（2026-12-19 23:47 评论），基线=批386 实测 readyMs 58.3~65.9s。
- **根因（实测坐实）**｜冷启动慢=**每连接限速 ~10KB/s × h2 单连接合并**：64 个模块（ZF_MOD_FILES 已攒到 64，b384 排末位）+ app.js（662KB）全挤在同源一条 h2 连接上，总吞吐被单流限速卡死。实测各源单流吞吐：gcore/testingcf 32KB/s、cdn 10、fastly 13、github.io 10——**多源多连接吞吐线性叠加**，这是本批方案的物理基础。旧码逐串行 `<script src>` 标签加载，Chrome 单源 6 连接上限叠加串行派发，实际可用并发更低。
- **方案（风险最小收益最大）**｜**多通道引导器**：`app/boot-b388.js`（index.html 在 `app/app.js` 标签**之前**插一行引入）先取同域 `app/mod-manifest-b388.json`（66 文件 size+sha256+commit 戳），再用 jsDelivr 四域名通道（gcore/testingcf/cdn/fastly，`/gh/<repo>@<commit>/<rel>` commit 钉版不可变）+ 同源通道**并行预取全部文本**，逐文件 sha256+size 双校验；`window.ZF_B388.take(rel,cb)` 供 app.js 取已验文本。app.js `loadMods` v2：PRE（=ZF_B388 在场且未降级）时走泵式按 ZF_MOD_FILES 注册序**内联执行**（`<script data-zf-mod>` + textContent + `\n//# sourceURL=`，等价语义、保持执行序）；text 缺席（该文件全通道失败）→ 同域 fetch 兜底，再败计 failed 跳过（**失败隔离语义保持**）。PRE 缺席走**逐字节保留**的原标签路径。mod-project 注入器同步 v2（等 ready 后 `PRE.take('app/mod-project.js')`，保持「64 模块之后」时序）。`ZM.define` 注册、fin/pend、`#zfModSlowBanner`、SLOW_MS=30000 慢速提示机制**零改动**。
- **降级链（每层可独立回退）**｜no-fetch / no-crypto.subtle / manifest 拉取或解析失败 → `degraded` + 原生 app.js 标签路径（与直引 app.js 完全等价）；单文件某通道失败 → 换下一通道；全通道败 → `texts[rel]=null` → loadMods 内同域 fetch 兜底 → 仍败计 failed 跳过。同源锚对账置 `stats.skew`（部署健康卡口，只检测不阻断）。
- **部署两步法（部署批必读）**｜manifest 的 `commit` 戳是 jsDelivr 钉版版本：①合入改动后用 `python3 tools/gen_mod_manifest_b388.py --stamp <推送前 HEAD>` 生成并推送得 commit X；②**必须**再 `--stamp X` 重打戳、推一个小提交钉正——漏②不报错但 jsDelivr 按旧戳取到的 app.js 与线上 manifest 失配，app.js 回退同源通道，每冷启动多 ~20s。生成器另有 `--repo`（默认 mumu-work/personal-kb）。
- **验收数据（同口径 clean-reload 探针，各 3 次取中位数）**｜①优化前·**真实链路**（`node tools/perf_probe_b388.cjs https://mumu-work.github.io/personal-kb/ 3`，代理出口）：31,707 / 53,854 / 77,591 → **中位 53,854ms**，64 mods、0 pageerror（与批386 的 58~66s 同口径吻合）；②优化前·**限流桩**（`THROTTLE_SERIAL=0 node tools/perf_throttle_b388.cjs before <基线树> 3`）：34,234 / 34,278 / 34,349 → **中位 34,278ms**，64 mods；③优化后·**限流桩**（`node tools/perf_throttle_b388.cjs after <修复树> 3`）：16,648 / 16,650 / 16,719 → **中位 16,650ms**（**达标 ≤20s**），64 mods、0 pageerror、`degraded:false`、`fallbacks:0`、laneOk {gcore:1(app.js 独占), testingcf:21, cdn:22, fastly:22}。**同仪器对比 34,278→16,650ms = -51.4%、2.06×**；真实链路部署批用 perf_probe_b388.cjs 复核（预期 15~25s 区间）。语义验收：`node tools/smoke_b388.cjs` 24 断言全绿（快乐路径执行序逐一对齐 manifest / A 通道全 500 降级 / 单文件双通道污染失败隔离 ready 仍到 / manifest 404 全原生回退 65 标签 / SLOW_MS=100 挂起横幅出现+恢复自动撤），红控（`SMOKE_DIST=<git archive 基线树>`）15 红无中断；tests/smoke 44 门禁修复树 44/44、基线树 44/44 零回归（44 项只依赖 ZF_MOD.ready 语义，不数 script[src] 标签）。
- **坑（本批实测）**｜①**Node 默认 keepAliveTimeout=5s 陷阱**：限流桩早期用串行信号量建模，5/6 条 keep-alive socket 闲置超 5s 被服务端关闭，Chrome 已排在那些 socket 上的请求全部死亡（before 模式 mods=34/cerr=63、间歇 300s 挂死）——**串行建模本身也是错的**：真实 h2 多路复用是逐流限速并发，仪器正确建模=每连接 10KB/s 并发（`THROTTLE_SERIAL=0`），且服务端必须放大 `keepAliveTimeout`/`headersTimeout`；②**jsDelivr 不能当页面源站**：HTML 返回 text/plain+nosniff（cdn 域 301 到 raw），只能做静态文本通道；③同浏览器 localStorage 会话跨 page 存续——冒烟登录段先查 `body.zf-locked`，已解锁跳过登录流；④**挂起类用例注意 boot 12s 超时（ZF_B388_TIMEOUT_MS）× Chrome 单源 6 连接的相互作用**：挂起 2500ms 时 11 波请求超 12s 被 abort（语义正确但非用例目的），挂起时长取「大于 SLOW 阈值、远小于超时」区间；⑤限流桩每跑有一条 500 console 噪音（before/after 同现、与模块加载无关、不影响 ready 计时，疑为应用启动期 Supabase 会话探测经沙箱代理返回 500，未逐一定位）；⑥44 门禁不指纹 index.html（本批 index.html 一行引导器引入属「index.html 冻结」惯例偏离，已在交付评论披露——app.js 静态标签物理上无法多通道，不破 20s 无他径）。
- **产物**｜改 5 文件 + 新增 4：app/app.js（loadMods v2 泵式内联 + mod-project 注入器 v2，锚 `var PRE =` / `function pump(` / `execText`）、index.html（引导器一行，1834 行处）、app/boot-b388.js（新建，引导器，锚 `function buildLanes` / `function loadFile` / `take`）、app/mod-manifest-b388.json（新建，66 文件清单+sha256+commit 戳）、tools/gen_mod_manifest_b388.py（新建，`--stamp`/`--repo`）、tools/smoke_b388.cjs（新建，24 断言）、tools/perf_probe_b388.cjs（新建，真实链路探针）、tools/perf_throttle_b388.cjs（新建，限流桩测量台）、docs/DEV_HANDBOOK.md（本节 + 附C.0 索引行）。ZF_MOD_FILES 未动（64 模块清单不变）。

### 批次391 新增锚（性能优化第二批·交互性能剖析 + app.js 体积治理评估：搜索双 RPC 并发化 + b74 切节点瘦身 + 死代码剔除 · 三段式不推 main · 2026-12-20）

- **本批性质**｜三段式：沙盒写码+自测，**不推 main、零 SQL**；git diff 改动包随交付评论回传。用户 2026-12-20 13:54 拍板「能不能再优化一下我们这个程序」，从「加载」转向「运行时交互+体积」；基线=批388→390 冷启动已收口（readyMs 中位 3.5s、fallbacks=0、64 模块零异常）。
- **剖析基线**（`node tools/perf_interact_b391.cjs local 3`，CDN 钉版 HEAD 代码、真实产库只读、CDP Profiler 200μs 采样 + 「owner 归属=样本沿父链上溯最近命名应用帧」，各 3 次中位）｜A 仪表盘→模块 264ms｜B 开节点 805ms｜C 节点→资料 94ms｜D 资料→仪表盘 183ms｜E 首搜 1361ms｜F 次搜 1320ms｜G 树展开 61ms｜H refresh 全链 2388ms。瓶颈定位到锚：①**搜索=260ms 去抖 + fn_search→fn_interview_search 串行双 RPC**（经代理各 ~400-500ms RTT，(idle) ~1s/次占墙钟 75%+）；②**openNode 触发 b74 全量 paint()**——`renderSnapshotList` 把全部快照卡在**隐藏页** #page-snapshots innerHTML 重写一遍（~55ms JS + 强制布局，快照数据只随 renderAll 变化）；③**MutationObserver 扇出**——21 个模块观察 document.body {childList,subtree}，任何 DOM 变化唤醒全部回调做全文 qSA（owner 归属 mod-it23:16 / mod-b368:30 / mod-it14:16 / mod-b236:20 / mod-b76:60 合计数十 ms/次）。**③是结构性下一杠杆，本批不动**（跨 21 模块语义风险，需专项）。
- **三处改动**｜OPT-1（app.js renderSearch，锚 `var p391Search`）：fn_search 与 fn_interview_search 同拍并发发出（`API.ivSearch(q).catch(function(){return null;})` 保持 iv 失败只少面试桶、主搜索失败仍 toast 的原 catch 语义；合并与 paintSearch 时序逐字不变）。OPT-2（mod-b74.js init，锚 `document.addEventListener('zf:node-open'`）：zf:node-open 从全量 paint() 瘦身为只 `ensureBookmarkBtn()`——快照列表/变更摘要/筛选条仍由 `ZM.on('render', paint)` 保障（快照数据只随 loadAll+renderAll 变化，切节点不产生快照数据变化，口径零变化）。OPT-3（app.js）：`zoB36Interval` 死代码剔除（剥注释后全仓零引用，418 个命名函数中唯一零引用；间隔档位取值由 `ZO_B36_LADDER` 直读处承担，口径零变化）。
- **after 数据**（同仪器同口径，`ZF_B391_ORIGIN_ONLY=1 node tools/perf_interact_b391.cjs local 3`，origin-only 通道测工作区代码）｜E 首搜 1361→**940ms（−30.9%）**、F 次搜 1320→**772ms（−41.5%）**（各省一路串行 RTT ~400-550ms，达 ≥30% 目标）；B 开节点 805→**611ms（−24.1%）**（b74 隐藏页重写消除，余量=(program) 原生布局绘制 ~330ms + MO 扇出 qSA ~137ms + scrollTo ~82ms）；H 2388→2102ms（−12%，纯网络等待主导 (idle) ~1.7s，不在前端）；A/C/D/G 平移（非目标路径无回归）。
- **app.js 体积治理评估=不拆**｜数据：app.js 666KB（shell 331K + b12-25 111K + b26-40 71K + M7 内联 110K + loader 43K），线上 gzip 传输 186KB/2432ms；拆 M7（16.5%）仅省 ~30KB gz ≈0.4s，且需重接 ~50 处闭包依赖（q/qa/D/API/current/toast/nav/when/nodeById/renderKnowledge 钩子/GATE/DELEGATED），M7 冒烟群依赖现状——**风险>收益，按任务回退条款改做热点代码级优化（即 OPT-1/2/3）**。死代码扫描全仓 418 命名函数仅 1 零引用，体积大头在活跃代码，「为拆而拆」无收益。
- **大坑（本地自测必读·本批实测坐实）**｜**b388 引导器通道顺序 jsDelivr 钉版优先——本地改动不进浏览器**：工作区改了 app.js/mod-*.js 后，boot 按 manifest 指纹从 jsDelivr 拉到的仍是 HEAD 旧码（sha256 校验通过=旧码被采信），本地自测全部假绿/假红。两种正解：①冒烟/探针起页前 `evaluateOnNewDocument` 注入 `window.ZF_B388_LANES=[{id:'origin',base:''}]`（官方覆盖通道，smoke_b388 同款机制，perf_interact_b391 的 `ZF_B391_ORIGIN_ONLY=1` 即此）；②`python3 tools/gen_mod_manifest_b388.py --stamp <HEAD>` 重盖本地哈希——CDN 取回旧字节 sha256 失配→自动回退同源（fallbacks 语义顺带实证）。本批首轮 smoke_b391 T1/T4 假红即根因①，同时构成天然红控（修复前代码 T1 串行/T4 重绘字面复现，修复后全绿）。
- **验收**｜`node tools/smoke_b391.cjs local` **8/8**（T1 双 RPC 并发时序 ivStart−searchStart=6ms、T2 合并计数不变、T3 iv 500 回落主结果照绘无错误 toast、T4 openNode 零 #snapshotList 重写（host childList=0+首子节点身份不变）、T5 书签钮 aria-pressed 与数据一致、T6 refresh() 后快照列表照常被 render 钩子重绘、T7 死代码零引用、T8 零 pageerror）；tests/smoke 44 门禁 `SMOKE_BASE=<本地伺服>` **44/44 EXIT=0**（重章 manifest 下 CDN 失配回退同源，等价顺带验证回退链路）；`node tools/smoke_b388.cjs` **24/24 EXIT=0**（多通道装载语义、执行序、降级链、SLOW 横幅零回归）。
- **产物**｜改 3 文件 + 新增 3：app/app.js（OPT-1 并发 + OPT-3 死代码剔除，666,129→666,729B）、app/mod-b74.js（OPT-2 瘦身）、app/mod-manifest-b388.json（两步法①重章：66 文件哈希随改动刷新、commit 戳=df13bcf3，集成部署批推送后须按两步法② `--stamp <新 commit>` 订正）、tools/perf_interact_b391.cjs（新建，交互剖析探针）、tools/smoke_b391.cjs（新建，8 断言）、docs/DEV_HANDBOOK.md（本节 + 附C.0 索引行）。index.html / api.js / mod-project.js 零改动，ZF_MOD_FILES 未动。
- **口径订正（批393 回写）**｜上方 after 数据的 −30.9%/−41.5%/−24.1% 为 **本地 origin-only 口径**；线上复测口径以「批次393 新增锚」为准：E 首搜 −25.9% / F 次搜 −29.2% / B 开节点 −9.1% 不显著（收益改按「削减空转 CPU」入账）。


### 批次393 新增锚（集成部署批·批391 第二轮性能优化合入 main + 部署健康核验（main 唯一写入入口）· 2026-12-20）

- **本批性质**｜集成部署批（main 唯一写入入口）：批391 三段式改动包合入 main + manifest 两步法打戳 + 部署健康核验门禁 + 线上实测；**零代码逻辑改动**（补丁 6 文件 +553/−13 逐字 apply），**未新建任何飞书云文档/文件**。
- **基线门禁**｜开工先核远端 main HEAD = `df13bcf3e5e509bc4b3eb981fef5928d316cde1b`（parent `b1f55e0`）——与任务给定基线逐字一致、无漂移 → 未停下报总调度；**一旦漂移必须停下报总调度，不得自行 rebase 强推**。
- **合入链（两步法）**｜① `886d3264c5af76540e1c9eb52a77c6030ed88ec3`（parent `df13bcf`）= 批391 改动（app/app.js、app/mod-b74.js、app/mod-manifest-b388.json、docs/DEV_HANDBOOK.md；新增 tools/smoke_b391.cjs、tools/perf_interact_b391.cjs）；② `045fdf30ffeae520ae8c44482947e03a694c8b58`（parent `886d326`）= 两步法② manifest `commit` 戳订正为 `886d326`（**1 文件 1 插入 1 删除，只动 `commit` 一行**）。线上 manifest 实测：`commit=886d326…`、66 文件、app.js `{s:666729, h:d047494f…}`。
- **手册回写（本锚即「当场补回手册」的落点）**｜本锚节 + 附C.0 索引行以 **docs-only** 提交随本批入 main（不动任何代码文件），该提交后再按两步法②把 manifest 戳订正到它——**每推一次 main 都要走完两步法**，否则 jsDelivr 钉版失配 → 每冷启动多 ~20s。
- **体积锚点**｜app.js **666,729 B**、mod-b74.js **30,368 B**（与任务给定锚点逐字一致）。
- **部署健康核验（门禁·全绿）**｜① 全量 74 文件线上 content-length == 仓库字节（CL MATCH 74/74、MISMATCH 0、unverified 0）；② 5 关键文件 sha256 逐字节 MATCH（app.js / mod-b74.js / index.html / boot-b388.js / mod-manifest-b388.json）；③ 启动探针 64 模块挂载、`ZF_MOD.ready=true`、`fallbacks=0`、零 pageerror；Pages 部署 state=success。
- **线上实测**｜smoke_b391 **8/8**；tests/smoke 门禁 **44/44**（零 pageerror）；smoke_b388 **26/26**（脚本实际断言 T0a–T5c 共 **26** 条，任务书写的「24」为笔误）；首屏→全局搜索→开节点关键路径探针 **10/10**；冷启动 readyMs 4,826 / 6,725 / 8,663 ms（区间 4.8~8.7s）。
- **收益口径修正（QA 批392 TR-1032 线上复测为准，覆盖批391 锚的本地口径声明）**｜批391 锚的 −30.9%/−41.5%/−24.1% 系 **origin-only 本地口径**；线上复测口径：**E 首搜 −25.9%**、**F 次搜 −29.2%**（分布完全分离，幅度差因复测日 RTT 水位）、**B 开节点端到端 −9.1% 不显著**——B 的收益按「**削减空转 CPU**」入账（机制成立：b74 空转自绘 ~948→~659 ms/轮），**不按时延降幅宣称**。
- **坑（本批实测·沙盒与探针）**｜① **`git fetch` 必须加 `--filter=blob:none`**：直连 fetch 在本沙盒代理下 3 连失败（60s 超时 / `Failed sending HTTP request` / `unknown value http.version`），`git fetch --depth 1 --filter=blob:none origin <sha>` 才通；pack 直连不可靠时的正解＝`api.github.com/repos/<o>/<r>/zipball/<sha>` 取 zip → `git init` → `git fetch --depth 1 <sha>` 建出带真 parent 的本地仓。② **`git push` 需 `-c http.version=HTTP/1.1 -c http.postBuffer=524288000`**（`-c` 必须写在 `push` 之前），代理抖动原样重试一次即成；**超时后先查远端 HEAD 再决定是否重推**（幂等批写：禁止整批重放；batch379 曾因 PAT 内嵌字符错位 401）。③ **线上探针的搜索结果行选择器是 `article.panel.search-result`**（index.html 模板 `data-zf-tpl`），不是 `.search-row` / `.row` / `[data-node-id]`；且 `gotoHit` 只对「知识节点/区块/关联说明」调 `openNode`（「项目/面试问题」不调）——探针须多关键词轮询直到命中可开节点结果，否则 P2d 假红（两轮假红=探针选择器问题，非产品缺陷）。

### 批次394 新增锚（修复批·BUG-310 b388 引导器单车道 NaN 降级（i%0 同步抛错被兜成 start-error）· 三段式不推 main · 2026-12-20）

- **本批性质**｜三段式工作流：沙盒写码+自测，**不推 main、零 SQL、零线上动作**；git diff 改动包随交付评论回传，由总调度派集成部署批。开工时实测远端 main HEAD=`df13bcf3`（与任务基线一致），交付前批393 集成批391 落地、HEAD 前进至 `886d3264`，**改动包已重定基到 886d3264**（boot-b388.js / tests/smoke 零冲突，手册索引区 391 占行 → 本批行置于其上）。
- **根因（批392 QA 复验走查发现，本批复现坐实）**｜boot-b388.js `start()` 车道分派 `var laneIdx = (rel === APPJS) ? 0 : (1 + (i % (lanes.length - 1)));`——单车道（`ZF_B388_LANES` 覆写为 1 条，源站自测模式）时 `lanes.length-1=0`，`i%0=NaN`，loadFile 内 `lanes[(NaN+i)%1]`=undefined，fetchLane 读 `lane.url` **同步抛 TypeError**，冒泡被入口 catch 成 `degrade('start-error')`——泵机（多主机轮换预取）整体未启动即被关闭。功能无损只因原生 script 兜底链完整（QA 实测 badReqs=0），缺陷表现是「静默失效、仅一条 start 异常日志」。批388 引入的存量缺陷（默认 5 车道永不触发），与批391 无关；BUG-310 为 boot-b388 模块首例登记缺陷。
- **修法（一行 + 注释，零 SQL）**｜`(rel === APPJS || lanes.length < 2) ? 0 : (1 + (i % (lanes.length - 1)))`——单车道全部固定首通道（轮换安全跳过）；多车道（≥2，线上四通道+同源）走原表达式，分派结果逐项不变。**否决备选** `(1+i)%lanes.length`：它让模块渗入通道0 与 app.js 争抢，违反「多车道路径行为零变化」硬约束。manifest 无需重打戳（boot-b388.js 不在清单 66 文件内，由 index.html 原生标签引入）。
- **验收**｜新增 `tests/smoke/boot_single_lane_check.cjs`（8 断言：源码锚×2 + 单车道全链×6，本机静态服+Supabase 桩+单通道桩，可离线跑）——修复树 **8/8 全绿**（df13bcf3 基线与重定基 886d3264 树各一轮均全绿）；红控 `SMOKE_DIST=<df13bcf3 基线树>` **7 红全程无中断**（`degraded:'start-error'` + `[b388] start 异常` 字面复现、done=1 只有 app.js 过泵、原生 65 标签兜底、ready 仍到 64 模块挂载——与 QA 观察逐字吻合；T0b 绿属预期：基线本有轮换表达式，无区分义务）；回归 `node tools/smoke_b388.cjs` **24/24 全绿**（T1b 通道分布 laneOk.A=1/B=65 实证多通道路径零变化，两树同口径）。
- **坑（本批实测）**｜①**JS 取模对 0 除数不抛错、静默返回 NaN**——轮换类分派必须对 `lanes.length<2` 短路，数组下标 NaN 得 undefined 后要等消费端（fetchLane 读 .url）才炸，炸点远离根因点；②该同步抛错被 start 的 try/catch 兜成 degrade，**降级链把缺陷吞成了「静默」**——单车道配置下只有 console 一行日志，无横幅无告警，冒烟断言必须显式断 `degraded===false` + 无 start 异常日志，不能只断「功能正常」；③`SMOKE_DIST` 相对脚本所在目录解析（`path.resolve(__dirname, …)`），跨目录指基线树用绝对路径，指错会让 BOOT=null、静态服全 404、页面永不 ready 的假超时；④三段式批次并行时**交付前必须复测远端 HEAD**——本批开工到交付间批393 落地使 HEAD 前进，改动包须重定基（git apply --check 逐文件验证，手册索引区是并行批高频冲突点）。
- **产物**｜改 1 + 新增 1 + 文档 2：app/boot-b388.js（锚 `lanes.length < 2`，在 `start()` 车道分派行）、tests/smoke/boot_single_lane_check.cjs（新建，8 断言）、tests/smoke/README.md（索引行）、docs/DEV_HANDBOOK.md（本节 + 附C.0 索引行）。app.js / index.html / mod-manifest-b388.json 零改动。


### 批次396 新增锚（集成部署批·BUG-310 修复合入 main + manifest 两步法打戳 + 部署健康核验（main 唯一写入入口）· 2026-12-20）

- **本批性质**｜集成部署批（main 唯一写入入口）：批394 改动包（BUG-310 修复）合入 main + manifest 两步法打戳 + 部署健康核验门禁 + 线上双配置实测；**零代码逻辑改动**（补丁 4 文件 +179/−2：3 文件逐字 apply，手册 2 处按新 HEAD 手工重放，见「坑」），**未新建任何飞书云文档/文件**。
- **基线门禁**｜开工实测远端 main HEAD = `bab78a53`（parent `ac79759`），与任务书给的 `045fdf3` 不同（批393 后续推进）→ 按「指纹以开工实测为准」放行；推送前复测 HEAD 未漂移 → **快进合入，无强推**。批394 改动（app/boot-b388.js + tests/smoke）与批391 改动（app/app.js、app/mod-b74.js）**零文件交集**，唯一冲突点在手册附C.0 索引区 → 已手工重放解决，未停下报总调度。
- **合入链（两步法·终态）**｜① `948988e5fbf79d84d02da184d6635996da982e7b`（parent `bab78a53`）= 批394 改动（app/boot-b388.js 一行 + 注释；新增 tests/smoke/boot_single_lane_check.cjs；tests/smoke/README.md、docs/DEV_HANDBOOK.md）；② `ee5b2943…`（parent `948988e`）= 两步法② manifest `commit` 戳订正为 `948988e`（**1 文件 1 插入 1 删除，只动 `commit` 一行**；66 文件哈希全不变——boot-b388.js 不在清单内、由 index.html 原生标签引入）→ **此步同时了结批391 遗留的两步法②待办**；③ **本锚所在提交** = 手册回写 docs-only（不动任何代码文件）；④ **本批终态 HEAD** = 按两步法②把 manifest 戳订正为「本锚所在提交」（**每推一次 main 都要走完两步法**，与批393 的 886d326→045fdf3／ac79759→bab78a53 同款排布）。线上 manifest 实测 `commit` ==「本锚所在提交」== 仓库侧（健康核验 MATCH）、66 文件、app.js `{s:666729, h:d047494f…}`。
- **手册回写（本锚即「当场补回手册」的落点）**｜本锚节 + 附C.0 索引行以 **docs-only** 提交随本批入 main（不动任何代码文件），该提交后再按两步法②把 manifest 戳订正到它——**每推一次 main 都要走完两步法**，否则 jsDelivr 钉版失配 → 每冷启动多 ~20s（批393 锚同款处置）。
- **手册冲突（发现即更正）**｜批393 锚写「smoke_b388 实际 26 条断言、任务书的『24』为笔误」——**实测为 24 条**（T0a–T5c 共 24：PASS 行 24 / FAIL 行 0，EXIT=0），**任务书的「24 断言」正确、批393 锚的「26」为误记**；批394 锚的 24/24 正确。本锚及后续一律以 **24** 为准。
- **部署健康核验（门禁·全绿）**｜① 全量 74 文件（`git ls-files app/` 72 + index.html + styles.css）线上 content-length == 仓库字节且 sha256 逐字节 MATCH：**MATCH 74/74、MISMATCH 0、FAIL 0**；② 5 关键文件 sha256 MATCH（app.js `d047494f…`、boot-b388.js `729b935a…`、mod-manifest-b388.json `05647518…`、index.html `8fb9b0c2…`、styles.css `f9aff4a9…`）；③ 线上 manifest `commit` 戳 ==「本锚所在提交」== 仓库侧（MATCH，随终态 HEAD 的两步法②同步订正）。核验口径：`Accept-Encoding: identity` + `?nocache=<ns>` + HTTP `Range` 131072 分块（绕沙箱出网代理截断/gzip 破坏与 CDN 旧 etag）——**整档单次 GET 会被代理吃掉（0 字节或截断），不可用**。
- **线上双配置实测（BUG-310 修复实证）**｜A 默认多车道：readyMs 9,440、64 模块挂载、`ZF_MOD.ready=true`、degraded 空、files/done=66、failed=0、**fallbacks=0**、laneOk 五通道分担（jsd-cf 17 / jsd-cdn 16 / jsd-fastly 16 / origin 16 / jsd-gcore 1）、零 pageerror、零 console.error → 7/7；B 单车道覆写 `ZF_B388_LANES=[{id:'origin',base:'/personal-kb'}]`（单通道超时放宽至 150s，见「坑」）：readyMs 82,008、64 模块、**degraded 不置位**、done=66、failed=0、fallbacks=0、laneOk 恰一键 origin=66、**零 `[b388] start 异常`** → 7/7。缺陷项「单车道覆写出现 [b388] start-error」**线上已消除**。
- **红控（线上字面复现缺陷，证明探针对 BUG-310 敏感）**｜puppeteer 请求拦截注入修复前 `boot-b388.js`（`git show 948988e^:app/boot-b388.js`）+ 同款单车道覆写 → **degraded='start-error'**、1 条 `[b388] start 异常`、预取泵 done=1/66（原生兜底链仍挂 64 模块、页面不白屏）→ 3/3。修复前后**线上对照成立**，非「脚本自说自话」。
- **回归与门禁脚本**｜线上 tests/smoke **44/44**（零 pageerror，EXIT=0）；本地 boot_single_lane_check **8/8**、smoke_b388 **24/24**；提交后工作树 clean。
- **坑（本批实测·线上单车道探针）**｜① **线上站点挂在 `/personal-kb/` 子路径下**：单车道覆写的 `base` 必须写 `/personal-kb`——写 `''` 会拼成 `/app/app.js`（站点根）→ 66 文件全 404、done=0/fallbacks=66；本地静态服用 `base:''` 正确、线上不行，**同一脚本两套 base**。② **`ZF_B388_TIMEOUT_MS` 是「单通道单次尝试超时」（默认 12s/次，非总预算）**：单车道 66 个并发请求在沙箱代理下会打满该超时（实测 done=12/failed=54 → done=59/failed=7 波动）→ 须 `evaluateOnNewDocument` 注入 `window.ZF_B388_TIMEOUT_MS=150000` 才稳定全成；另**快照前须加「泵机沉降等待」**——`ZF_MOD.ready` 翻转瞬间末位文件仍在途（sha256 未校验完，done=65/66），直接取快照会假红。③ **补丁重定基**：`git apply` 以旧基线（886d3264）为上下文，而远端已前进到 `bab78a53`（批393 加了锚节）→ 手册 hunk 上下文失配（`git apply --check` 报 DEV_HANDBOOK.md:951）；正解＝`--exclude=docs/DEV_HANDBOOK.md` 先 apply 其余 3 文件，**手册 2 处按当前文件内容手工重放**（索引行 + 锚节），最终 diff 仍为 +179/−2 与补丁声明一致。④ **`git commit` 需先配 repo-local 身份**（`user.email` / `user.name`），否则报 Author identity unknown。
### 批次三九七 新增锚（修复批·BUG-311 未登录首屏外壳闪屏：默认锁定态（default-deny）· 三段式不推 main · 2026-12-22）

- **本批性质**｜修复批（沙盒改动包，不推 main）：BUG-311 未登录打开首页，冻结外壳（侧栏/顶栏/移动遮罩）先完整渲染，app.js 到达执行 showLock() 后才隐藏——认证门生效时点晚于首屏渲染。零 SQL、app.js 零改动；改 index.html（冻结惯例第 2 次偏离，批388 先例：boot-b388.js 标签）+ 2 个既有冒烟脚本锁定判据适配；新增 tools/smoke_b397.cjs（11 断言）。
- **根因（归因修正·重要）**｜锁屏态**只能由 JS 上色**：`body.zf-locked` 类与 gate 样式（`ensureGateStyle` 注入的 `body.zf-locked #sidebar…{display:none!important}` 等 7 条）都由 app.js 运行时注入，冻结 HTML 默认态=未锁外壳。批388 前 app.js 是 body 末同步 `<script src>`（阻塞解析，但本地桩实测**同样闪 18~506ms**——下载窗口内浏览器会先绘已解析外壳）；批388 改为异步多通道拉取+校验后内联执行（线上 readyMs ~3.5s 量级），窗口被放大成用户可见缺陷。**结论：时序缺陷本就潜伏，b388 是放大器不是引入者**——按任务书疑似方向直接改 b388 时序会修错地方。pre-b388 模拟树对照（同步 app.js 标签）跑同一探针同样 FLASH，坐实归因。
- **修法（default-deny）**｜①`index.html` `<body>` → `<body class="zf-locked">`（首帧即锁定）；②`</head>` 前新增静态 `<style id="zfGateStyleStatic">`，7 条规则与 app.js `ensureGateStyle` 注入版**逐字镜像**（外壳隐藏/单列 grid/非 lock 页隐藏/lock 卡居中 flex/nav-count 隐藏）。app.js `applyLock`/`applyUnlock` 幂等翻倍无冲突；有会话路径 boot()→applyUnlock() 照常解锁；任何加载器/降级窗口（b388 多通道/原生兜底/SLOW 30s 横幅期内）首屏只有登录卡。app.js/b388 引导器/manifest 零改动——BUG-310 锚、两步法戳、SLOW 横幅语义全部不动。
- **验收**｜①未登录零闪屏：页内 10ms 采样器探针——基线树 FLASH-REPRODUCED（20 帧，窗口 21~904ms，闪屏帧 sidebar/topbar=flex），修复树 NO-FLASH（0 帧，首个带 body 帧即 locked=true 且外壳 display=none）；②已登录零回归：本地桩 A/B 各 3 轮中位——ready 915ms（修复）vs 1015ms（基线）、appjs 到达 310ms vs 576ms，无劣化；已登录 reload 期间看到锁屏卡（而非外壳）属修复设计语义，解锁时点=applyUnlock 真值；③红控：smoke_b397 基线树 T1a 红（闪屏 27 帧字面复现）/T1b 红/T0a/T0b 红（锚缺失），修复树 11/11 全绿；④回归套件：tests/smoke 44/44（本地修复树+真库）、smoke_b388 24/24、boot_single_lane 8/8，零 pageerror。
- **坑（本批实测）**｜①**冒烟「锁定判据」必须等会话判定落地再快照**：修复后 body 默认带 zf-locked，`classList.contains` 瞬时快照会把「boot 在途的已登录页」误判成未登录→登录流程与 applyUnlock 竞态超时（smoke_b388 T2 首轮实红即此）；正解=先 `waitForFunction(()=>!locked || location.hash==='#lock')`（无会话 showLock→applyLock→hash '#lock' 同步完成；有会话 applyUnlock 移除类）再快照——smoke_b388.cjs / boot_single_lane_check.cjs 两处同款适配。②**SMOKE_DIST 相对路径坑复发**：相对值按脚本 `__dirname` 解析，`SMOKE_DIST=../artifacts/repo_pre` 实指 repo/artifacts/…（不存在）→静态服全 404→app 永不启动假超时（t=6000 仍 sidebar absent/b388 false）；跨目录指基线树**一律绝对路径**（批310 已录，本批再犯，红控跑空一轮）。③已登录慢网下锁屏卡最长可见到 SLOW_MS=30s 横幅兜底——与「未登录不可见内容」口径一致，属预期。
- **产物**｜改 3 + 新增 1 + 文档 1：index.html（289,170→290,394B，两处：body 类 + 静态 gate 样式块）、tools/smoke_b388.cjs（锁定判据 settle-wait 适配）、tests/smoke/boot_single_lane_check.cjs（同款适配）、tools/smoke_b397.cjs（新建，11 断言：源码锚 2 + 未登录首帧锁定 5 + 登录解锁回归 2 + b388 语义保留 2）、docs/DEV_HANDBOOK.md（本节 + 附C.0 索引行）。app.js / boot-b388.js / mod-manifest-b388.json / styles.css 零改动（index.html 不在 manifest 66 文件清单内，无需重打戳；两步法戳随集成部署批处理）。

### 批次三九九 新增锚（集成部署批·批397 BUG-311 修复合入 main + 部署健康核验（main 唯一写入入口）· 2026-12-22）

- **本批性质**｜集成部署批：批397 改动包（云盘 D8stblsBUogVhPxyd8rchmc0nOc，5 文件 +208/−1）合入 main，批398 QA 五检查点放行（TR-1034）后开工。开工实查远端 HEAD=`8c4a9061` 与任务书基线一致、无前进；`git apply --check` 干净、零冲突；推送前 API 复查 HEAD 未漂移，Git Data API（blob→tree→commit→PATCH ref）单提交 `9680b9a8` 推 main。
- **两步法不适用（本批判定）**｜改动 5 文件逐一比对 manifest 66 文件清单：**零命中**（index.html / docs / tools / tests 均不在清单，boot-b388.js 未触碰）→ manifest 内容与其 `commit` 戳（81c84d3）指向的 66 文件逐字节不变，jsDelivr 钉版依然有效，**无需重打戳**。线上 manifest 戳核验：B 段 mod-manifest-b388.json sha256 MATCH（`723fdfb2…`）。
- **部署健康核验（门禁·全绿）**｜① **A 段**全量 198 文件线上 content-length == 仓库字节（HEAD + `Accept-Encoding: identity`，失配复探 3 次）：**MATCH 197/197 可服务文件，MISMATCH 0**；唯一不计入项=`.gitignore`（43B，Pages 平台不服务 dotfile，基线期同态 404，非截断）。② **B 段**8 关键文件全量单次 GET sha256 逐字节 MATCH：index.html `272fa844…`、app.js `d047494f…`、boot-b388.js `729b935a…`、mod-manifest-b388.json `723fdfb2…`、DEV_HANDBOOK.md `709567d3…`、boot_single_lane_check.cjs `72ae6772…`、smoke_b388.cjs `c5d3c362…`、smoke_b397.cjs `0051dda3…`。③ **C 段**启动探针（tools/perf_probe_b388.cjs 线上 3 轮）：ZF_MOD.ready=true、64 模块挂载、degraded=false、done=66、failed=0、fallbacks=0、skew=false、banner 未出现、零 pageerror；readyMs 中位 **6657ms**（4256/6657/8788，laneOk 五通道 17/16/16/16/1），对照部署前同口径 4800ms——同量级网络噪声区间，无劣化方向。
- **线上复验 BUG-311（无痕未登录逐帧）**｜页内 5ms 采样器（evaluateOnNewDocument 先于一切页内脚本注入，判据=「未锁且 sidebar/topbar 可见」帧）：**NORMAL 962 帧采样、闪屏帧 0、首个带 body 帧（t=231ms）即 locked=true 且外壳 display=none、零 pageerror → PASS**；**红控**=请求拦截把文档响应换成修复前 index.html（基线 8c4a9061 版，其余资源照常走线上）→ **字面复现闪屏 495 帧（窗口 67~3019ms，闪屏帧 sidebar/topbar=flex）→ 探针敏感、修复前后线上对照成立**。
- **回归与门禁**｜线上 tests/smoke **44/44 ALL PASS**（EXIT=0，零 pageerror，console 400 六项均在 ERRGUARD-2 白名单口径内）；smoke_b388 **24/24** 与 boot_single_lane_check **8/8** 为本地桩套件、线上不可行部分以「字节同源」覆盖——A/B 段已证线上 == 本地树，预推在同一树上 24/24+8/8 全绿；线上可行部分由 C 段探针实证（done=66/failed=0/fallbacks=0 即 b388 主路径，五通道 laneOk 即多车道语义）。
- **坑（本批实测）**｜①**A 段清单先做 dotfile 剔除**：Pages 不服务 `.gitignore` 等点文件（平台行为，无 .nojekyll 时恒 404），盘点脚本若把 `.gitignore` 规范化掉前导点（如 `lstrip('./')`）会变成对错误路径发请求并误报 MISMATCH——点文件直接从核验清单剔除并注明。②**HEAD 指纹两处核验**：开工 `GET /branches/main` 实查 + 推送前脚本内再断言一致，唯一写入口窗口内零漂移才推。③**线上闪屏红控的正确做法**：不必回滚部署——请求拦截换文档 HTML 即等价「修复前外壳 + 线上资源」，既能字面复现又不动线上态。④**44 门禁 console 400 为白名单内信息性留痕**，计数随 SQL 落地状态波动（本批 6 条），判据只看断言与 pageerror。
- **产物**｜合入提交 `9680b9a8`（5 文件 +208/−1，批397 包原样）+ 本锚 docs-only 提交（本节 + 附C.0 索引行）。线上探针脚本 artifacts 不入库（live_flash_b399.cjs：NORMAL/RED 双模式，可复用）。

### 批次400 新增锚（开发批·BUG-312/313/314 挂载体验整备 · 三段式不推 main · 2026-12-22）

- **本批性质**｜三段式工作流：沙盒写码+自测，**不推 main、零 SQL、零存储结构改动、index.html 冻结不动**；改动包（git diff + 基线指纹）经飞书云盘回传，由总调度派集成部署批。基线 HEAD 开工实查=`8c4a90619764ab155f1b704e95035dbcab8ffb04`（未前进）；**交付前复查实查=`0dd8233c`（批399 集成 `9680b9a8` + 手册回写 `34e419df` + 批406 docs-only 已推）→ 改动包重定基**：`git apply --check` 6/7 文件干净（smoke_b388.cjs / boot_single_lane_check.cjs 的计数 hunk 以 offset 4 自适应，与批397 锁定判据适配行互不重叠），**手册 3 处按当前文件手工重放**（模块清单行 / 附C.0 索引行 / 本锚——附C.0 索引区是并行批高频冲突点，批394 先例同款处置）；smoke_b400 T0d index 指纹同步订正为 290,394B / `272fa844…`（批397 default-deny 修复后的新 index.html）。用户三句原话（2026-12-22）：「关闭的按钮放在最上面，需要滑动才能关闭」（BUG-312）／「挂到大类以后在对应版块看不见…例如面试，那么在面试复盘那里就会有这个 html 的链接」（BUG-313）／「挂载就是挂载，管理 html 就是管理 html」（BUG-314）。
- **BUG-312 修法**｜#zfExtPanel 注入吸顶头 `#zfB400Head`（`position:sticky;top:0;z-index:6`，负边距吃满面板 18px 内边距、背景遮蔽滚过内容）：标题 `#zfExtPanelTitle` 与关闭钮 `#zfExtCancel` **原节点搬入**（不克隆——id、`aria-labelledby`、app.js extPanelClick 的 `closestOf(t,'#zfExtCancel')` 委派全部不受影响；实况守卫 `parentNode !== row` 才搬）。原 `.zf-ext-actions` 只留 #zfExtDo。
- **BUG-313 修法**｜`CAT2PAGE` 硬编码三映射：面试文件→#page-interviews（面试复盘）／项目文件→#page-projects（项目库）／学习文件→#page-module（模块首页——**冻结 index.html 无字面「学习区」页，此口径已在交付说明披露**；未分类 __uncat 不上版块）。对应页 `.page-heading` 之后插入 `#zfB400Box_<catId>`（.zf-b400-catbox：head 计数 small + .zf-b400-boxchips + .zf-b400-boxempty 空态）。条目两源合并：本地 IndexedDB `zf.mounts.v1` meta 按 `cat===catId`、云端 `ZF_B355.loaded()&&rows()` 按 category 名匹配；chip 打开键三认（与 b359 groupBox 同款）：本地 `data-ext-open`（b262 详情层）／云端 `data-b355-open`（b355 直开）／私有 `ZF_B368.visOf(id)==='private'` → `data-b368-open`（b368 签名 blob 通道，「私有」徽标插名字 span **之前**——b355 paintChips 认 span:last-child 锚）。重绘触发=观察 #zfExtChips/#zfExtShelfList childList（版块盒不在被观察容器内，单向链无回环）+ ZM.on('render') 钩。
- **BUG-314 修法**｜面板**直接子节点**打标 `data-b400-view=add|manage|all`：VIEW_ADD=#zfExtPick/#zfExtNameWrap/#zfExtCatWrap/#zfB272UrlWrap/#zfB355Wrap/#zfB368Wrap/#zfExtMsg/.zf-ext-actions/.zf-ext-note；VIEW_MANAGE=#zfB272Cats + 含 #zfExtRows 的匿名列表壳（按内容认）；未识别不打标=两视图都可见（安全兜底）。`#zfB400Head` 内双 tab `data-b400-tab`（**window 捕获相位**监听——app.js document 捕获分发器对面板内点击 stopPropagation，晚于 window 捕获）。显隐闸=`el.hidden` + CSS `#zfExtPanel [data-b400-view][hidden]{display:none!important}`（压住子节点自带 display 规则）。首个 .zf-ext-note 改写四条如实来源说明（本地存本机／仓库链接只存本机【现状如此】／云端换设备可见／私有需登录），marker `data-b400-note=1` 幂等；**「仓库链接是否并入云端清单」留作下一批决策，本批不动存储**。
- **防自激四闸（首轮崩溃根因=观察者自激循环的根治）**｜①实况守卫：所有搬动/写文案/写计数先查 DOM 实况，已正确即零写入（BUG-264 教训，守卫不看标记看实况）；②观测最小化：面板观察者只看 childList（不看 attributes/subtree——本模块自写 hidden/data-b400-view 不回喂），版块盒只挂两 chips 容器 childList，**不观察 document.body**；③去抖收敛：回调经 80/150ms 去抖，每次运行幂等（同状态重复触发=零写入空跑，必然收敛）；④熔断：`guardRun()` 任一驱动 1s 内运行 >15 次即断开双观察者 + console.warn，探针 `ZF_B400.tripped()` 可读。冒烟实测：repaint+setup 连发后 2s 内 body 突变总数 <100（对照 b368 自激时 mutPerSec=264）。
- **验收（全绿 EXIT=0）**｜tools/smoke_b400.cjs **26/26**（T0 源码锚×4／T1 吸顶+滚到底可关×3／T2 双 tab+文案×5／T3 三版块盒×6／T4 打开链路×2／T5 幂等×1／T6 防自激×2／T7 未登录×3／T8 零异常×1）；红控 SMOKE_DIST=`0dd8233c` 干净树 **23 红逐条字面复现**（T0a/b/c 锚红 + 交互 20 条 HAVE 门控预期红），基线同套台架零崩溃；tests/smoke **44/44**（SMOKE_BASE 指本地静态服+真库）；tools/smoke_b388.cjs **24/24**；tests/smoke/boot_single_lane_check.cjs **8/8**；tools/smoke_b368.cjs 复跑 **ALL PASS**（首轮 2 红=清单陈旧，随 manifest 重生成消除）；tools/smoke_b397.cjs 计数校准后 **11/11**（该套件随批399 进入 main，含同款硬编码计数 T2b modKeys 64→65／T3a done 66→67，属本条惯例覆盖范围）。
- **b388 门禁计数校准（新模块注册的惯例动作）**｜mod-b400 注册后清单 66→**67** 文件、模块 64→**65**：tools/smoke_b388.cjs 与 tests/smoke/boot_single_lane_check.cjs 的硬编码计数断言逐条 +1（files/done/laneOk.B/modKeys/nativeModTags 及文案），其余逻辑零改动；**并行批带入的 tools/smoke_b397.cjs 含同款硬编码（T2b/T3a），一并 +1**——重定基后跑回归发现，校验方式=干净树对照（b368 T0f 在 tarball 无 .git 树下 headLen=null 属环境性红，git 树复跑全绿）。manifest 已按两步法① `gen_mod_manifest_b388.py --stamp 0dd8233c…` 重生成（67 文件，b400 `{s:20996,h:95d35b5c…}`、app.js `{s:667436,h:7567735e…}` 与磁盘逐项一致）；两步法②（推送后重打戳）归集成批。
- **坑（本批实测）**｜①**IndexedDB 建仓口径必须逐字照抄既有方**：`zf.mounts.v1` 的 meta 带 `keyPath:'id'`、blobs **外联键无 keyPath**（app.js extDb/b272/b262 三家同一形态）——给 blobs 加 keyPath 后，app.js `blobs.put(blob, 显式key)` 会 DataError，本批开发期自查拦下（smoke_b272 T8 的 `put(blob,'mount-legacy272')` 即为外联键实证）；②**puppeteer waitForFunction 的浏览器闭包不能引用 Node 侧变量**（`ready(p, probe)` 里的 `probe` 在页面里是未定义 → `pageerror: probe is not defined` 假红）——要么硬编码要么走 waitForFunction 第三参传入；③1 核沙箱冷启动 `goto(networkidle2, 30s)` 会超时（首屏 67 文件加载+校验），改 `domcontentloaded`+自等待即稳；④`setsid nohup node server &` 起后台服会让 bash 调用超时挂死，但进程实际已存活——下轮直接 curl 验证即可，不要重杀重起。
- **产物**｜改 2 + 新增 2 + 校准 3 + 文档 1：app/mod-b400.js（新建，唯一实现文件，锚 `CAT2PAGE`/`function ensureHead(`/`function routeChildren(`/`function paintBox(`/`function guardRun(`/`window.ZF_B400`）、app/app.js（ZF_MOD_FILES 加 'b400' 一行，第 11378 行）、tools/smoke_b400.cjs（新建，26 断言）、app/mod-manifest-b388.json（两步法①重生成，stamp=`0dd8233c`）、tools/smoke_b388.cjs（计数校准 +1）、tests/smoke/boot_single_lane_check.cjs（计数校准 +1）、tools/smoke_b397.cjs（计数校准 +1，重定基后并入）、docs/DEV_HANDBOOK.md（本节+附C.0 索引行+模块清单 mod-b400 行）。

### 批次402 新增锚（集成部署批·批400 BUG-312/313/314 挂载体验整备合入 main + 部署健康核验（main 唯一写入入口）· 2026-12-24）

- **本批性质**｜集成部署批：批400 改动包（云盘 QaDobVnu1onmrExfiNeca9YNn2g，8 文件 +930/−35）合入 main，批401 QA 复验 **7/7 检查点 PASS、独立探针 49/49 全绿**（TR-1037）放行后开工。开工实查远端 HEAD=`0dd8233c`（与批400 交付补录基线一致、无前进）；`git apply --check` 干净零冲突——批400 已在交付前对 0dd8233c 重定基（手册 3 处手工重放已在包内），**合入树与 QA 验证树逐字节同源**（diff -r 全树比对实证）。预推 sanity 四套全绿：smoke_b400 26/26、smoke_b388 24/24、boot_single_lane 8/8、smoke_b397 11/11（计数校准随包生效，T3a probe 67 全成实证）。Git Data API（blob→tree→commit→PATCH ref，推前脚本内再断言 HEAD 未漂移）单提交 `afe3743` 推 main；两步法② `--stamp afe3743` 戳订正小提交 `4a6b0ed`。
- **BUG-318 处置**｜批401 建议级的「版块盒 chip 缺 title 提示」本批**不带**：集成批原则=合入树必须与 QA 验证树字节一致，任何改动都会使批401 的 49 断言失效；留后续批按三段式流程处理。
- **部署健康核验（门禁·全绿）**｜① **A 段**全量 199 文件（非 dotfile）线上 content-length == 仓库字节（HEAD + `Accept-Encoding: identity`）：**MATCH 199/199，MISMATCH 0**（199=批399 的 197 + 新增 mod-b400.js/smoke_b400.cjs）。② **B 段**关键文件全量单次 GET sha256 逐字节 MATCH：app.js `7567735e…`、boot-b388.js `729b935a…`、index.html `272fa844…`（与批400 订正后的 T0d 指纹一致）、mod-b400.js `95d35b5c…`、mod-manifest-b388.json `a104ac1b…`（戳订正版，commit=`afe3743`）、mod-project.js `3b81195c…`。③ **C 段**启动探针 3 轮：ZF_MOD.ready=true、**65 模块挂载**（b400 在册）、probe files=67/done=67/failed=0、degraded=false、fallbacks=0、skew=false、零 pageerror；readyMs 4161/4971/3546（中位 4161ms，同量级无劣化）。Pages 部署 ~60s 就绪（探针=mod-b400.js 404→200）。
- **线上复验 BUG-312/313/314 + BUG-311 叠加回归（双配置 18/18）**｜无痕未登录：A1 BUG-311 5ms 采样器 2641 帧**闪屏帧 0**、首个带 body 帧（t=265ms）即 locked（两批叠加零回归）；A2 b400 三盒零态在场、tripped=false、零 pageerror。登录态（测试账号真实登录）：B1 BUG-313 面试复盘版块盒在场、计数「1 条」==chip 实数（key `ad49bfc3…`）；B1b 三盒探针计数==chip 实数恒等（1/0/0）；B2/B3 项目库、模块首页两盒在场；B4 BUG-314 双 tab 文案精确（「挂载（新增）/管理（列表 · 编辑 · 删除）」）+ 默认挂载视图 + 吸顶头在场；B4b 四条来源文案全部在场（本地/仓库链接/云端/私有——首轮脚本判据误写「不会同步」实为「看不到」属断言文案错误非产品缺陷，修正判据后 PASS）；B5 BUG-312 管理视图滚到底关闭钮 computed display:flex、视口内、面板可视盒内、elementFromPoint 命中自身，**真实坐标点击面板与遮罩一并关闭**；B6 盒内 chip 真实点击 window.open 拦截命中（打开键与总览同键）；B7 零 pageerror。
- **线上 smoke**｜tests/smoke **44/44 ALL PASS**（EXIT=0，零 pageerror；console 400 为白名单信息性留痕）；smoke_b388/boot_single_lane 为本地桩套件线上不可行部分沿批399 口径由「A/B 段字节同源 + C 段探针实证主路径 + 预推本地全绿」覆盖。
- **坑（本批实测）**｜①**gen_mod_manifest_b388.py 裸跑即重生成、无 --help**：在 tarball 无 .git 树上任何不带 `--stamp` 的执行（含试探 `--help`）都会静默把 stamped 清单覆写成 commit=''（`git rev-parse HEAD` 失败兜底空串）——恢复法=同树态 `--stamp <原戳>` 重跑，产物逐字节复原（本批实证 sha256 `92336ef5…` 两边一致）；查生成器用法读源码头注、别拿 --help 试探。②**A 段盘点对中文文件名必须 URL percent-encode**：urllib 不自动编码非 ASCII 路径直接抛 ascii codec 错（courseware/、sql/ 下 3 个中文名文件），quote 后全 MATCH——这类 ERR 是脚本缺陷不是部署缺陷。③**沙箱网络态随批次漂移**：批281 时代 chromium 直连 github.io 45s 超时须走 12388 代理，本批 12388 通道失效（ERR_TUNNEL_CONNECTION_FAILED）而直连恢复可用——线上探针脚本保留直连/代理双形态，开工先小样本探一发再定型。④观察 A（总览/盒内 chip「私有私有」前缀重复）线上复现，b355/b368 既有装饰逻辑，批401 已判不登记，维持口径。
- **产物**｜合入提交 `afe3743`（8 文件 +930/−35，批400 包原样）+ 戳订正提交 `4a6b0ed`（两步法②，仅 manifest commit 行变化）+ 本锚 docs-only 提交（本节 + 附C.0 索引行）。线上探针脚本（live_verify_b402.js 双配置复验 / probe_c.js C 段）不入库。

### 批次403 新增锚（修复批·BUG-316 新建模块后旧模块「不见了」+ BUG-315 关联枢纽筛选区突兀（it23 条插进 grid + b236 条样式偏差）· 三段式不推 main · 2026-12-22）

- **本批性质**｜三段式工作流：沙盒写码+自测，**不推 main、零 SQL、零线上动作**；git diff 改动包随交付评论回传，由总调度派集成部署批。开工实测远端 main HEAD=`8c4a906`（与任务基线一致、无并行批漂移）；改动 3 代码文件 + manifest 重打戳（app.js / mod-it23.js / mod-b236.js 进清单 66 文件，集成批部署时须重走两步法）。
- **BUG-316 根因（已核实）**｜`#saveModuleBtn` 回调链=fn_module_create→BUG-043 赋值（`current.moduleId=r.id; justCreatedModuleId=r.id`）→closeModals→afterWrite→loadAll→renderAll；renderAll 不导航，用户停在原页——**从模块页发起新建时 renderModule 按新 moduleId 重渲，旧模块内容被整体换掉**，用户感知「原来的模块不见了」；模块卡列表实际在知识总览 renderDashboard 遍历 D.modulesActive 全量渲染（已核实无真缺陷，BUG-277/043 均非本缺陷）。修法=afterWrite 之后追加 `nav('dashboard')`+`zoMarkJustCreatedModule(createdId)`（新模块卡绿边 glow 15s+「刚刚创建」徽标+scrollIntoView），**BUG-043 赋值语义原样保留**（建后立刻建节点链路不受影响，T1c 模块页标题==新模块名实证）；另 renderModule 头部幂等注入 `#zfBackToModules`（text-link、data-route=dashboard、插 .page-heading-copy 首位，照 project-detail 页返回钮先例走外壳 [data-route] 全局分发）。
- **BUG-315 根因（已核实）**｜主源=mod-it23 `renderFilterBar()` 把 `.zf23-filter-bar` 用 `first.parentNode.insertBefore(bar, first)`（first=首个 .relation-group，父=.relation-overview **3 列 grid**）插进 grid 内部——占掉首格破坏六卡布局+裸条样式（padding:8px 0 无边框无底色）；次源=mod-b236 `.zf-b236-bar` 样式偏差（radius 10px≠subnav 12px、边框回退 #e5e7eb≠--line #e3e6df、padding 10px 14px）。修法=it23 插入点迁到 `[data-tab-panel-id="overview"]` 面板内、`.relation-overview` grid 之前（`zo23Host.insertBefore(bar, zo23Grid)`，锚字面），样式对齐 subnav 语言（--line 边/12px 圆角/surface 底/8px 12px 内边距）；b236 条同口径对齐（12px 圆角/--line 回退色/8px 12px），两条视觉一体、次序恒为 [b236 条, it23 条, grid] 不随加载先后翻转（b236 插 host.firstChild、it23 插 grid 之前，两侧插入点互不侵占）。
- **验收**｜新增 `tools/smoke_b403.cjs`（30 断言：T0 源码锚×7 + T1/T2 BUG-316×8 + T3 返回钮×6 + T4/T5 BUG-315×9 + T6 零 pageerror；本地单服桩+origin-only 车道）——修复树 **30/30 全绿三轮**；红控 `SMOKE_DIST=/tmp/dist_b403_pre`（git archive 8c4a906 基线树）**22 红两轮稳定**字面复现（T1a navLog=[]、T2 无高亮无徽标、T3a-e 无返回钮、T4b gridChildren=8+barInGridKids=true、T5a radius=0px/bw=0px/bg 透明、T5d b236 radius=10px）；T0d/T1c/T2c/T4a/T4e/T5e/T6 绿属预期（BUG-043 基线语义/桩态恒真项，无区分义务）。三门禁：tests/smoke **44/44 EXIT=0**（本地 dist+真库 SMOKE_BASE 指本机静态服 9895）、smoke_b388 **24/24**、boot_single_lane **8/8** 全绿；manifest 已本地重打（gen_mod_manifest_b388.py，66 文件哈希与磁盘一致由 smoke_b388 T0d 实证）。
- **坑（本批实测）**｜①`.relation-overview` grid 直子基线=6 组+app.js 既有 `#zfRelEmpty` 空态注记（renderRelations 注入，非本批引入）——断言 grid 直子数别写死 6，口径=「组数 6+直子无 .zf23-filter-bar 混入」；②it23 筛选条在 boot 时就创建（`#page-relations` 无 hidden 属性、render 钩的可见性判据恒真），只是页面 display:none——样式断言可在导航到页后做、存在性断言 boot 后即可做；③`SMOKE_DIST` 用绝对路径（批394 坑复用）；红控基线树 app.js 无 `zoMarkJustCreatedModule` 时 `.match()` 回 null——断言写 `(s.match(re)||[]).length` 防 null 崩脚本；④外壳 [data-route] 全局点击分发在冻结 index.html 内（document 捕获），运行时注入按钮无需自挂监听；nav 计数探针须包 `window.ZF_UI.navigate`（history.pushState 不触发 hashchange、外壳同 hash 导航不调 pushState）。
- **产物**｜改 3 + manifest + 新增 1 + 文档 1：app/app.js（4 处：saveModuleBtn 回调尾段 nav+mark、`function zoMarkJustCreatedModule(` 函数族（`var zoJustCreatedGlow`/`function zoJustCreatedStyleEnsure`/`zoJustCreatedDecorate`/`zoJustCreatedClear`，插 zoDoneRatio 之后）、renderDashboard grid 尾部 glow 重渲钩子、renderModule 头部 `#zfBackToModules` 注入）、app/mod-it23.js（样式段+renderFilterBar 插入点）、app/mod-b236.js（样式段一行）、app/mod-manifest-b388.json（本地重打，集成批须走两步法订正戳）、tools/smoke_b403.cjs（新建）、docs/DEV_HANDBOOK.md（本节+附C.0 索引行）。index.html 冻结零改动。

### 批次405 新增锚（集成部署批·批403 BUG-315/316 合入 main + 部署健康核验 + smoke_b336 T0e 冻结尺寸工程卫生（main 唯一写入入口）· 2026-12-24）

- **本批性质**｜集成部署批：批403 改动包（云盘 SGNAbEp5YopnDVxWfXdc6JionZd，6 文件 +367/−15）合入 main，批404 QA 复验 6 检查点全 PASS（TR-1036）放行后开工。开工实查远端 HEAD=`13d26df`（批402 终态、无漂移）。`git apply --check` 冲突 2 文件（mod-manifest-b388.json 戳漂移 + DEV_HANDBOOK.md 附C.0 索引区——第四手册冲突点，处置沿既定式）：`--exclude` 两文件 apply 其余 4 文件（app/app.js、app/mod-it23.js、app/mod-b236.js、tools/smoke_b403.cjs，其中 app.js +68 行合并为 671,346B sha256 `33d18155…`），manifest 不手工解、走 gen 脚本重生成，手册 3 处手工重放（附C.0 索引行、403 锚节、尾部空行；重放后 python 删锚节尾多余一空行）。工程卫生顺带提交：smoke_b336.cjs T0e 冻结尺寸断言 289,862→**290,394**（批388 冻结替换后 index.html 实际字节；任务描述口径 289,170 已过时，以基线树与线上双实测为准；本批未动 index.html，冻结门禁仍由 b388 套件与 boot_single_lane 承担）。
- **推送与两步法**｜Git Data API（blob→tree→commit→PATCH ref，直连 api.github.com，推前推后双断言 HEAD 未漂移）：集成提交（manifest 戳=预推 HEAD `13d26df`）推送得 **X=`82ed7e26`**；两步法② `--stamp 82ed7e26` 戳订正小提交推送得 **Y=`5f4f57f`（终态 HEAD）**；线上 manifest commit 字段实测=`82ed7e26`（钉版口径正确）。Pages 部署 ~80s 就绪（探针=app.js 标记 zoMarkJustCreatedModule 上线 + manifest commit 断言）。
- **部署健康核验（门禁·全绿）**｜① **A 段**全量 200 文件（批402 的 199+新增 smoke_b403.cjs；剔 dotfile，HEAD `Accept-Encoding: identity` + `git -c core.quotePath=false ls-files` + 中文路径 percent-encode）：**MATCH 200/200，MISMATCH 0，404 0**。② **B 段**关键文件全量单次 GET sha256 逐字节 MATCH **9/9**：app.js `33d18155…`、boot-b388.js、index.html（290,394B）、mod-it23.js `d179a572…`、mod-b236.js `2be5a352…`、mod-manifest-b388.json（commit=82ed7e26 订正版，9,374B）、smoke_b403.cjs、smoke_b336.cjs（工程卫生后态）、DEV_HANDBOOK.md（批403 锚节态）。③ **C 段**启动探针 3 轮：ZF_MOD.ready=true、**65 模块挂载**、`ZF_B388.probe()` files=67/done=67/failed=0、degraded=false、fallbacks=0、零 pageerror；readyMs 2835/1887/3025（中位 2835，CDN 热态，同量级无劣化）。
- **线上复验 BUG-315/316 + BUG-311/312/313/314 叠加回归（Phase A 5/5 + Phase B 8/8）**｜未登录（无痕）：BUG-311 闪屏 setInterval 5ms 采样 12s 窗口 >1200 帧**闪屏帧 0**、b400 三盒零态在场、零 pageerror。登录态（测试账号真实登录）：BUG-316 建后落回 dashboard、新卡 glow+「刚刚创建」徽标+滚动入视、基线模块全可见（n=base+1）、点新卡进模块视图、`#zfBackToModules` data-route=dashboard 真实点击回列表全链；BUG-043 侧证（模块页标题==新模块名）在合入后仍成立。BUG-315 it23 筛选条迁出 `.relation-overview` grid 且在 grid 之前、radius 12px/border 1px rgb(227,230,223)/bg rgb(255,254,250)/pad 8px 12px（subnav 基准）、b236 同口径、次序恒 [b236, it23, grid]。BUG-312 面板 `#zfB400Head` 吸顶（标题/关闭钮搬入）+滚底关闭钮 elementFromPoint 命中自身+真实点击面板与遮罩关闭；BUG-314 双 tab 默认挂载视图/管理切换/切回还原；BUG-313 登录态三盒在场计数==chip 实数。探针模块建→验→删全链（API.deleteModule 后 v_module_stats 回读 0 行，reload 卡数回基线）**零残留**；全程零 pageerror。
- **线上 smoke**｜tests/smoke **44/44 ALL PASS**（线上站直跑，EXIT=0 零 pageerror）；smoke_b403 **30/30**（修复树口径；本地树与线上字节同源由 A/B 段证明）；smoke_b388 **24/24**、boot_single_lane **8/8**（本地桩套件，线上不可行部分沿批399/402 口径由 A/B 字节同源+C 探针覆盖）。
- **坑（本批实测）**｜①**新沙箱坑——子进程 chrome 连不上本地静态服**：`execFileSync(node smoke.cjs)` 里 puppeteer goto 本地服 300s 超时且服务端零请求日志，同参数探针单页复刻却正常——改**同进程 `require` 同目录 smoke.cjs** 后 44/44 直接过；本沙箱子进程网络面受限，多套件编排一律 require 或逐套直跑，别套子进程。②**C 段探针判据口径**：`ZF_MOD.probe` 不存在，正确接口=**`window.ZF_B388.probe()`**，返回值顶层即 files/done/failed/fallbacks/degraded（无 ready/stats 包裹字段），判据写错会误报「探针缺失」。③**headless rAF 节流坑**：BUG-311 闪屏采样用 rAF 时 headless 下被节流（4s 窗口仅采 172/494 帧，判零闪屏样本不足）——改 **setInterval 5ms** 采样+窗口加宽至 12s 凑足 >1200 帧再判零。④git ls-files 中文路径默认八进制转义（`\345…`），A 段盘点须 `-c core.quotePath=false`。
- **产物**｜提交链 `13d26df`→`82ed7e26`（集成+两步法①，6 文件 +367/−15 原样 + smoke_b336 工程卫生 + 手册重放）→`5f4f57f`（两步法② 戳订正，终态 HEAD）→本锚 docs-only 提交。线上探针脚本（live_a/live_b/probe_c/health_ab）不入库。

### 批次407 新增锚（修复批·BUG-317 侧栏 960–1180px 可达性诊断（结论=设计内断点·非持久化折叠）+ BUG-318 版块盒 chip 补 title 悬浮提示 · 三段式不推 main · 2026-12-24）

- **本批性质**｜三段式工作流：沙盒写码+自测，**不推 main、零 SQL、零线上动作**；改动包随交付评论回传，由总调度派集成部署批。开工实测远端 main HEAD=`5f4f57f2`（批405 集成部署在飞、已落远端），沙盒树按 199/199 blob 逐个比对后重基线到该 HEAD；与批405 **改动区域不重叠**（405 动 app/app.js·mod-b236·mod-it23，本批动 app/mod-b400.js + 共享 manifest），仅 manifest 一处须由集成批按两步法重打戳。
- **BUG-317 诊断（已实测·结论=非 JS 自适应、非持久化折叠）**｜观察：1000px 视口下 nav-item 矩形 left=−244/right=−29。现象：与 `@media (max-width:1080px)` 离屏抽屉算式逐位吻合（侧栏宽 248 × translateX(−105%)=−260.4；nav-item padding-left 16 → left=−244.4、right=−29.4）。影响：抽屉带（≤1080px）本就以「侧栏离屏」为常态；开合入口 `#mobileMenu` 在该带内 display≠none、盒子 38×38 落在视口内、`elementFromPoint` 命中自身、真实坐标点击后 body 置 `sidebar-open`、nav-item 移至 left=16；点遮罩即收回。**任务书前提需更正两处**：①抽屉断点是 `index.html` 内联 `<style>` 的 **1080px**，不是 styles.css 的 960px；②**styles.css 根本没被 index.html 引入**（该页只引 favicon + Google Fonts）。折叠既非 JS 自适应也无 localStorage 持久化（`body.sidebar-open` 只活在 DOM；实测 9 个宽度 localStorage 均无 sidebar/drawer/collapse/nav-open 键）。据此**不改布局**：≤960px 折叠行为零改动，961–1180px 侧栏本就可达（静态位）。
- **BUG-317 QA 观察的两处自相矛盾（已核）**｜若顶栏整体被隐藏（BUG-311 的 `body.zf-locked` 会同时隐藏 #sidebar），nav-item 矩形应是 0×0 而非 −244/−29；故「顶栏隐藏」不成立。本批以 `tools/smoke_b407.cjs` T2 段做**可达性回归门禁**：9 档宽度（1440/1180/1081/1080/1000/961/960/900/320）逐档量计算样式+offsetHeight+视口内盒 → 真实坐标点击 → 断言开合，锁定「侧栏始终可达」。
- **BUG-318 根因与修法（已核实）**｜b400 `buildChip()` 修前只对「有 url 的云端条目」写 title（且用的是 name·url），本地挂载 chip（data-ext-open）**完全没有 title**；b262 的 `enhanceRows()` 只增强 `#zfExtChips`/`#zfExtShelfList`，b400 的 `.zf-b400-boxchips` 不在其观察范围 → 版块盒 chip 悬停无提示。修法：`collectEntries()` 携带 desc/category，`buildChip()` 按口径分派——本地（data-ext-open）走 b262 口径「有说明显说明、无说明显『点开看详情』」，云端/私有走 b355 口径「类别 · 链接」；`paintBox` 签名加入 desc/category，说明改了会重绘。**只改渲染层**：不动打开键、不动 IndexedDB 结构（`zf.mounts.v1` 版本号不变）、不动 index.html。
- **验收**｜新增 `tools/smoke_b407.cjs`（48 断言：T0 源码锚×4 + T1 BUG-318×8（含与首页总览逐 chip 对口径）+ T2 侧栏可达性×35 + T3 零 pageerror/console.error×2）——修复树 48/48 全绿 EXIT=0；**红控**（SMOKE_DIST=修复前基线）40/48，T0b+T1 八条红（本地 chip title=null、云端 name·url ≠ 总览 category·url），T2 全绿（证本批未动布局）。零回归：tests/smoke/smoke.cjs 44 全绿 EXIT=0（线上只读）、tools/smoke_b388.cjs 24 全绿、tests/smoke/boot_single_lane_check.cjs 8 全绿、tools/smoke_b400.cjs 26 全绿。
- **坑（本批实测）**｜①**styles.css 是死文件**，index.html 未引入；查侧栏断点必须查 index.html 内联 `<style>`（`@media (max-width:1080px)` 离屏抽屉 + `--sidebar:248px` + `.nav-item` padding-left 16px）。②首个 .nav-item 会被侧栏顶部 `BUTTON.workspace-switch` 浮层覆盖，做命中测试须逐个 nav-item 扫描取「至少一个可命中」，单点判据会误判。③b388 引导器按 manifest 的 sha256 校验，**改 app/*.js 必须同步改 manifest 对应条目的 s/h**，否则 CDN 旧副本校验失败回落同源（能跑但会打印「清单陈旧」）。④manifest 是**共享文件**：并行批同时改它时，只改自己那一条、保留对方的 s/h 与 commit 戳，集成批再按两步法重打戳。⑤沙盒 `git clone` 不可用，基线树用 `git archive <commit> | tar -x` 导出后做红控。
- **产物**｜改 3 + 新增 3 + 文档 1：app/mod-b400.js（BUG-318 title 口径 + desc/category 随签名）、app/mod-manifest-b388.json（仅 mod-b400.js 条目 s=22509/h=40178fae…）、tools/smoke_b407.cjs（48 断言验收脚本）、tools/b407_probe_lib.cjs + tools/probe_b407_sidebar.cjs + tools/probe_b407_hitstack.cjs（诊断探针）、docs/DEV_HANDBOOK.md（本节 + 附C.0 索引行）。

### 批次409 新增锚（集成部署批·批407 BUG-317 侧栏可达性 + BUG-318 版块盒 chip title 合入 main + 部署健康核验（main 唯一写入入口）· 2026-12-24）

- **本批性质**｜集成部署批：批407 改动包（云盘 Dv7GbAxd9oFIEJxUPaJca4m4nBg，batch407.patch 51,422B sha256 `037ad4df…8062ae`，7 文件 +682/−7）合入 main；批408 QA 复验五检查点全 PASS（TR-1040）放行、批405 基线（76aeefb3）终态后开工。开工实查远端 HEAD=`76aeefb3` 无漂移。
- **合入与冲突处置**｜`git apply --check` 预检冲突 1 文件：docs/DEV_HANDBOOK.md:952（批405 docs-only 提交致索引区/锚节区上下文漂移，批408 已预警）。处置沿既定式：`--exclude=docs/DEV_HANDBOOK.md` apply 其余 6 文件（app/mod-b400.js 22,509B sha256 `40178fae…` 与 manifest 条目逐位一致、app/mod-manifest-b388.json、tools/smoke_b407.cjs、b407_probe_lib.cjs、probe_b407_sidebar.cjs、probe_b407_hitstack.cjs），手册 2 处手工重放——①附C.0 索引行 `| 407 |` 插到 `| 405 |` 之前（最新在前）；②批次407 锚节插到批次405 锚节之后、「## 数据风险」之前（批次升序）。重放后回读验证索引区次序 407→405→403、锚节次序 405→407→数据风险。
- **推送与两步法**｜Git Data API（blob→tree→commit→PATCH ref，直连 api.github.com，推前推后双断言 HEAD 未漂移）：集成提交（7 文件，manifest 两步法①戳=预推 HEAD `76aeefb3`；重打戳前后 67 文件条目零漂移、仅 commit 行变化）推送得 **X=`0e6d993a`**；两步法② `--stamp 0e6d993a` 戳订正小提交推送得 **Y=`4b86e825`（终态 HEAD）**；线上 manifest commit 字段实测=`0e6d993a`（钉版口径正确）。Pages 部署 ~30s 就绪（探针=线上 manifest commit 翻转为 0e6d993a）。
- **预推 sanity**｜smoke_b407 **48/48**、smoke_b388 **24/24**（SMOKE_B388_ALL_PASS）、boot_single_lane **8/8**（BOOT_SINGLE_LANE_ALL_PASS）、smoke_b400 **26/26**，全 EXIT=0。
- **部署健康核验（门禁·全绿）**｜① **A 段**全量 **204 文件**（批405 的 200+批407 新增 4 个 tools；剔 dotfile，HEAD `Accept-Encoding: identity` + 中文路径 percent-encode + 12 路并发）：**MATCH 204/204，MISMATCH 0，NOT200 0**。② **B 段**关键文件全量单次 GET sha256 逐字节 MATCH **10/10**：app.js `33d18155…`（671,346B，与批405 后态一致零改动）、boot-b388.js、index.html（290,394B `272fa844…` 冻结未动）、mod-b400.js `40178fae…`、mod-manifest-b388.json（commit=0e6d993a 订正版，9,374B `a171222b…`）、smoke_b407.cjs、b407_probe_lib.cjs、probe_b407_sidebar.cjs、probe_b407_hitstack.cjs、DEV_HANDBOOK.md（380,021B，批405+407 双锚节态）。③ **C 段**启动探针 3 轮：ZF_MOD.ready=true、**65 模块挂载**、`ZF_B388.probe()` files=67/done=67/failed=0、degraded=false、fallbacks=0、零 pageerror；readyMs 5888/563/530（中位 563，CDN 热态，较批405 中位 2835 同量级偏优）。
- **线上复验（live_check_b409 **40/40** LIVE_CHECK_B409_PASS，真实登录+IDB 本地夹具零服务端写入）**｜**BUG-317**：抽屉带 320/960/1000/1080 四档——#mobileMenu 可见可命中、初始 body 无 sidebar-open、真实坐标点击开后 nav-item 进视口可命中、点遮罩收回、localStorage 无 /sidebar|drawer|collapse|nav-open/i 键（**960px 以下折叠不变**实证）；静态带 1180/1440——菜单隐藏、侧栏 position≠fixed、nav-item 直接视口内可命中（**960–1180px 侧栏可达**实证）。**BUG-318**：IDB 播种 4 条本地夹具（面试有/无说明、项目有说明、学习无说明）reload 后三版块盒在场；本地 chip title==说明原文/「点开看详情」（b262 口径），云端 chip title 非空且符合「类别 · 链接」（b355 口径），与首页总览 #zfExtChips 同 id 逐字一致；验毕清理夹具零残留。**BUG-315/316 合入后仍成立**：关联枢纽页 #zfB236NodeBar/.zf23-filter-bar 均在 `.relation-overview` grid 之外、宿主内次序恒 [b236, it23, grid]、两条样式=radius 12px+border rgb(227,230,223)+bg rgb(255,254,250)+pad 8px 12px；dashboard 模块列表渲染卡片>0、线上 app.js 含 zoMarkJustCreatedModule+zfBackToModules 双锚（与 B 段字节 MATCH 互证）。全程零 pageerror。
- **线上 smoke**｜tests/smoke **44/44 SMOKE ALL PASS**（线上站直跑，EXIT=0 零 pageerror，console 400 两条属白名单固有探测）；smoke_b388/boot_single_lane 为本地桩套件线上不可行，沿批399/402/405 口径由 A/B 字节同源+C 探针覆盖。
- **坑（本批实测）**｜①**mod-manifest-b388.json 结构=顶层 v/batch/commit/repo/mods/files 六键——`mods` 是文件名列表（65 项，不含 app.js/mod-project），`files` 才是 `{路径:{s,h}}` 条目 dict（67 项）**；比对脚本按 dict-of-dict 假设直接踩 TypeError，先打印结构再写比对。②**1 核沙箱串行 HEAD 204 文件 >300s 超时**——A 段盘点必须 ThreadPoolExecutor ≥12 路并发（网络 bound，加并发后秒级完成）。③主任务评论（含测试账号密码的那条）对已收官批次可能返回「任务不存在」——凭据改从长期记忆检索（本批 password grant 一次过）。
- **产物**｜提交链 `76aeefb3`→`0e6d993a`（集成，7 文件 +682/−7 原样 + 手册手工重放 + manifest 两步法①）→`4b86e825`（两步法② 戳订正，终态 HEAD）→本锚 docs-only 提交。线上复验脚本（live_check_b409.cjs）、健康核验脚本（health_ab_b409.py）、C 段探针（probe_c_b409.cjs）不入库。

### 批次410 新增锚（BUG-319 修复批·单批端到端：沙盒修复+自验+直接部署 main（main 唯一写入入口）· 2026-12-24）

- **本批性质**｜BUG-319 修复批（用户截图三诉求：①挂载/管理拆页面双独立按钮直达、面板内零 tab；②全站按钮去括号功能罗列「备注腔」、徽标配一句话口径；③全站主板块一句话介绍 + 小按钮 title 悬停覆盖只填空）。单批端到端：沙盒修复+自验+直接部署 main。开工实查远端 HEAD=基线 `1353fd9d` 无漂移。
- **合入链（Git Data API 全程双断言）**｜`1353fd9d`→`74f7100d`（集成 5 文件：mod-b400.js/mod-tag.js/manifest/smoke_b400/smoke_b410，两步法① 戳=1353fd9d）→`7f157fe7`（钉版戳 74f7100d）→`d5dbf20e`（修正① title 套用由 350ms 去抖改 1s 节流，戳=7f157fe7）→`ca114b08`（钉版戳 d5dbf20e）→`b720c11b`（修正② 目录补 9+2 条，戳=ca114b08）→`b7c319c2`（钉版戳 b720c11b）→本锚 docs-only。
- **L4 线上复验双根因（本批最大产出）**｜①**debounce 饿死亡**：线上真实数据下 body 级 DOM 突变 ~16/s（57 个 MutationObserver 同页），`debounce(350ms)` 定时器被无限重置 → titlesDebounced 永不开火 → 懒渲染按钮（m6/m7/b272 等 28 枚）永远无 title。诊断链：排除节点重渲染（diag2 sameNode=true 8s 稳定）→排除 MO 熔断（tripped=false）→排除 MO 死亡（diag4 cbCount 129→161 活跃）→坐实去抖饿死。修法=**1s 节流（保证尾沿必执行，上限 1/s 远低于 guardRun 熔断 15/s，applyTitles 幂等只写属性零回环）**。②**目录缺口**：节流化后 L4 从 28 降到 20——余下非时序问题而是 SEL/TEXT 目录无对应条目，diag5 逐页 dump 未覆盖按钮 DOM 取稳定属性钩子，补 SEL_TITLES 9 条（`[data-resolve-pending]`/`[data-restore-pending]`/`[data-m7-act="toggle-trash"]`/`#page-inbox .date-head`/`[data-zf-snap-open]`/`[data-zf-b113-act="lookup"]`/`[data-zf-b113-act="copy"]`/`[data-undo-batch]`/`[data-zf-block-trash-restore]`）+ TEXT_TITLES 2 条（#page-inbox 标记已确认/已撤回）。
- **预推 sanity**｜smoke_b410 **16/16**（T0d manifest 一致性自愈）、smoke_b400 **29/29**、smoke_b388 **24/24**、boot_single_lane **8/8**、tests/smoke **44/44**、smoke_b407 **48/48**、smoke_b397 **ALL PASS**，全 EXIT=0。
- **部署健康核验（终态 b720c11b，全绿）**｜① A 段全量 205 文件 HEAD（剔 .gitignore、Accept-Encoding: identity、中文 percent-encode、12 路并发）：**MATCH 204/204 有效**（唯一差异=USER_GUIDE.md 属本 docs-only 待推，推送后复验闭环）。② B 段 8 关键文件全量 GET sha256 MATCH **8/8**：index.html 290,394B `272fa844…` 冻结、app.js 671,346B `33d18155…` 零改动、boot-b388.js、mod-b400.js 49,100B `78cab313…`（目录终版）、mod-tag.js `beae21c1…`、manifest（commit=b720c11b 钉版）`a44c870a…`、smoke_b400/smoke_b410。③ C 段探针 3 轮：65 模块挂载、files=67/done=67/failed=0/fallbacks=0、degraded=false、零 pageerror，readyMs 7973/10681/6117（中位 7973）。
- **线上复验（live_check_b410 **24/24** LIVE_CHECK_B410_PASS，真实登录 password grant+zf.session.v1 注入+IDB 本地夹具零服务端写入）**｜L1a~d 双入口按钮在场、管理直达 manage 视图、互切链接往返、新增直达 add 视图、面板内 tabsInPanel=0；L2/L2b 13 页+面板两视图括号罗列扫描零命中、标签库按钮文案去备注腔；L3a~d 总览三卡介绍、五板块页介绍、#nodeModuleIntro 空态兜底非空、总览条徽标口径说明；L4 全站无 title 按钮白名单过滤后零漏网（目录 9+2 条生效实证）；L5a~f BUG-313 IDB 夹具三盒渲染+计数一致+chip title（b262/b355 口径）+BUG-315 次序 [b236,it23,grid] 不回潮；L6a~b BUG-312 吸顶关闭钮可见可点；L7 夹具清理零残留；L8 零 pageerror。
- **坑（本批实测）**｜①**debounce 对高频事件源会饿死**——body 级突变常发场景必须节流（保证尾沿）或去抖+最大等待；熔断守卫（guardRun 15/s）只防失控不防饿死。②**headless 下 `body.zf-locked` 判据失效**：applyUnlock 在 ZF_MOD.ready 后 ~4s 才清 lockClass（实测 t=0/2s=true、t=4s=false），登录就绪断言必须等清除不能即时读。③**ok(id,name,cond,detail) 四参签名被三参调用静默吞失败**（cond=detail JSON 串恒 truthy 全误标 PASS）——断言辅助函数签名改动后必须全量核对调用点 arity。④**沙箱 nohup/detached 起后台进程会挂死当前调用且进程不存活**——长脚本必须单次调用内跑完（live_check 全程 ~4 分钟）。⑤**headless chromium UI 解锁不可靠**，改用 password grant（curl /auth/v1/token?grant_type=password）+ evaluateOnNewDocument 注入 localStorage `zf.session.v1`（{access_token,refresh_token,expires_at:Date.now()+expires_in*1000,user}，与 app/sb.js loadSession 同构）一次过。
- **产物**｜改 2 + 测试 2 + 文档 2：app/mod-b400.js（三诉求实现 + 节流修正 + 目录 9+2，终版 49,100B sha256 `78cab313…`）、app/mod-tag.js（L231 去备注腔）、tools/smoke_b400.cjs、tools/smoke_b410.cjs（16 断言）、docs/USER_GUIDE.md（双入口互切口径 + 徽标说明）、docs/DEV_HANDBOOK.md（本节 + 附C.0 索引行）。线上复验脚本（live_check_b410.cjs）、健康核验（health_ab_b410.py）、C 段探针（probe_c_b410.cjs）、诊断链（diag~diag5）不入库。
### 批次413 新增锚（BUG-320 修复批·单批端到端：沙盒修复+自验+直接部署 main（main 唯一写入入口）· 2026-12-25）

- **本批性质**｜BUG-320 收件箱「转出记录」台账再读取间歇超时：QA 线上实测初次载入 5/5 成功，刷新/撤销触发的再读取 5 次失败 4 次（18s 超时，报「本次操作结果未确认」误导——操作实际已成功）。单批端到端两轮部署。
- **根因链（线上复验实证）**｜修后第一轮线上复验实测 40s 内 **1448 次** v_events REST GET：renderLedger 挂在 body 级 MO 的 sync 链上（批410 已证 ~16/s 突变风暴），旧版无在途守卫=每次 sync 各发一条**并发**读，18s 超时窗内堆出请求洪水打满后端连接池——「再读取时机响应不稳」的真根因是前端自伤扇出，非后端单点抖动。
- **四道闸修法（mod-b76.js）**｜①有界重试 `readLedgerWithRetry`：`isTimeoutErr`（e.code==='ZF_TIMEOUT' || e.status===0，sb.js 错误对象只有 code+status+body，别查 message）按 `ledgerRetryDelays [1.2s,3s]` 指数退避至多 2 次，v_events 只读幂等零副作用；403/404/PGRST202 确定性失败不重试保原提示。②在途守卫 `ledgerBusy`+`ledgerWant` 合并（在途期间后续触发收敛为一次补读）。③文案纠偏 `lastOpOkAt` 90s 内→「台账刷新失败（网络超时）：操作本身已成功，稍后点『刷新』即可看到最新记录」，其余超时→「台账读取超时（网络未响应）：点『刷新』重试即可；台账只是展示，不影响已保存的数据」，两条路径均不再出现「操作结果未确认」。④TTL 节流（第二轮补丁）：成功读取打点 `ledgerAt`，非强制读取 5s（LEDGER_FRESH_MS）内直接跳过——把 MO 风暴读扇出从「每 RTT 一条」压到「每 5s 至多一条」（线上实测 1448→14）；6 处转出/撤回成功点清零 ledgerAt 保证写后 sync 读到新账（批次115「失败也刷新」语义保留）。
- **配套**｜api.js `read(view, query, opts)` 第三可选参透传 sb.js request()（既有 2 参调用零变化）；sb.js `S.table` 同步透传 opts。tools/smoke_b413.cjs 新建 18 断言（`/__setfail`+`/__getfail` 桩故障注入：hangFirst/hangAll/mod/code 四模式，序号相对 setFail 生效点）；smoke_b259 T0c 冻结基线校准（289,862/d61e0c21→290,394/272fa844，批402 工程卫生口径）。
- **合入链（Git Data API 全程双断言）**｜`cf5b756f`→`4732b2e5`（集成①：6 文件，戳=cf5b756f）→`8a5d32ac`（钉①）→`3e1252d1`（TTL 补丁③：mod-b76+manifest，戳=8a5d32ac）→`577db32c`（钉③）→docs-only ⑤（本节+附C.0 索引行）。
- **验收**｜smoke_b413 **18/18 ×3**（红控 SMOKE_DIST=/tmp/dist_b413_pre **11 红全程不中断**——T3a/T3b/T4b 字面复现 QA 实测误导文案；T2/T5 红控侧绿=旧版 18s 超时窗短观察窗内失败不显现，已披露）；smoke_b259 ALL PASS、smoke_b388 **24/24**、boot_single_lane 8/8、smoke_b400 29/29、smoke_b407 48/48、smoke_b410 16/16、smoke_b403 30/30、tests/smoke 本地 44/44 + **线上 44/44**。部署健康核验（终态 577db32c）：A 段 **206/206 CL MATCH**（剔 1 dotfile）、B 段 **9/9 sha256 MATCH**（mod-b76.js 72,402B `791c58ae…`、manifest `71d8f33a…`、index.html 290,394B 冻结、app.js 零改动）、C 段探针 3 轮 files=67/done=67/failed=0/fallbacks=0、65 模块、零 pageerror，readyMs 8806/2918/3004（中位 3004）。线上复验 live_check **6/6**（真实登录只读：初始载入 5 行、12 次点刷新 12/12 成功、误导文案零出现、全程零 pageerror、总读取 n=2→14 含 12 次强制读——TTL 后无背靠背读）。
- **坑（本批实测）**｜①**b388 CDN 车道坑**：沙箱直连外网可达时 gcore 车道按 manifest.commit 从 jsdelivr 拉线上旧文件——本地树改动根本不生效，冒烟必须注入 `window.ZF_B388_LANES=[{id:'origin',base:''}]` 强制本地车道+manifest 重生成。②**红控短窗陷阱**：旧版 18s 超时才显现，短观察窗内「行数不变+无失败文案」使部分断言意外绿——红控观察窗须覆盖旧版失败显现时刻，或接受已红断言充分并披露。③**纯展示读必须 TTL 节流**：busy 守卫只把风暴压成背靠背串行（1448/40s 仍不可接受），线上复验要盯读计数——修复若引入高频读，节流闸（5s）+写操作清零是终解。④防抖饿死排查（修复方向③）：b205 debounce 只挂宿主窄 section 安全、b139 为 throttle 型、b400 已批410 修 1s 节流——全站无同类饿死模式。

### 批次417 新增锚（BUG-321/322 修复批·小修不单拆端到端：沙盒修复+自验+直接部署 main（main 唯一写入入口）· 2026-12-28）

- **本批性质**｜QA 外包验收两条展示层缺陷（BUG-321 一般 / BUG-322 轻微），按「小修不单拆」合并单批端到端，批415 后同仓串行。零 SQL、index.html 冻结不动。
- **BUG-321 根因与修法**｜`renderDashboard` 第三张卡（项目与实战案例）取值是字面量 `'0'`——TR-758（2026-12-09）时代无项目数据时的正确占位，项目数据接入后过期（项目页「活跃 2」为真值）。修法=①`loadAll` Promise.all 追加第 12 路 `API.projects()`（v_projects 只读视图读，读纪律不破）→ `D.projects = r[11] || []`，读失败 catch 降级空数组、不拖垮主装载（其余 11 路不受影响）；②新增 `function zoProjectActiveCount()`（活跃口径 `!deleted_at && !archived_at`，与 mod-project paintStats 完全同源同表达式）；③`renderDashboard` vals[2] 由 `'0'` 改 `String(zoProjectActiveCount())`。**不照抄 TR-758 旧验收口径**（彼时「0 显示 0」正确，今已过期）。
- **BUG-322 根因与修法**｜b400 `buildChip` 对私有云端条目自绘 `zf-b400-priv`「私有」徽标（CSS 规则+span 创建），b368 `decorateEl` 装饰层又对同一 chip（data-b355="1"）追加 `zf-b368-badge`——双「私有」。修法=采纳「徽标统一归 b368 装饰层」方案：b400 删自绘徽标（CSS 规则与创建块同删，`zf-b400-priv` 字面量全文件清零——含类名的注释提及不算）；priv 变量保留（打开分流 data-b368-open/data-b355-open 不动）。**锚位红线**：b355 paintChips 用 `span:last-child` 定位名字 span——b400 初建 chip 只剩名字 span、b368 徽标插名字 span 之前，锚位不破坏（smoke_b417 T2/T3 断言 lastIsName）。未采纳「b368 decorateEl 检测已有徽标即跳过」方案：检测兼容写法会掩盖未来任何重复装饰的回归信号，归口让「谁画徽标」只有一处事实源。
- **四条款防复发核对**｜BUG-306（徽标首次出现配说明——fixNote/paintStripNote 文案保留未动）、BUG-318（chip title 口径——buildChip title 逻辑未动，T2/T3 断言逐字）、BUG-298（计数恒写——未动）、BUG-264（幂等——T4 repaint+reloadMap+decorate 后徽标数不变）。b368 签名打开链路（data-b368-open 分流）零触碰。
- **产物**｜改 3 + manifest + 新增 1 + 文档 1：app/app.js（loadAll 第 12 路 + D.projects + zoProjectActiveCount + vals[2]）、app/mod-b400.js（删自绘徽标 CSS 与创建块、注释记归口）、app/mod-manifest-b388.json（两步法：①戳=预推 HEAD 9b719dea→②钉版戳=集成提交）、tools/smoke_b417.cjs（新建 12 断言）、docs/DEV_HANDBOOK.md（本节+附C.0 索引行+mod-b366/模块清单两处行内订正+mod-b400 徽标口径+app.js 渲染锚增补）。
- **验收**｜smoke_b417 修复树 **12/12 EXIT=0**；红控（SMOKE_DIST=/tmp/dist_b417_pre，HEAD 9b719dea 基线树）**8 红全程不中断**——T1a `val:'0'` 字面复现写死、T2 `badges:[zf-b400-priv,zf-b368-badge]` 字面复现双徽标、T5 未登录 maxBadge=2；T3/T1d 红控侧绿（公开 chip 基线本就单徽标、读失败降级路径基线无读）已披露不构成区分性。回归：smoke_b400 29/29、smoke_b368 24/24（T0f 环境红：tarball 树无 .git，基线树同红甄别=环境性；git 树终判另跑）、smoke_b407 48/48、smoke_b403 30/30、smoke_b413 18/18、smoke_b388 24/24（两步法①戳后）、boot_single_lane 8/8、smoke_b410 16/16、smoke_b259 ALL PASS、tests/smoke 开工基线 44/44。
- **坑（本批实测）**｜①**冒烟套件 T0 源码锚断言别拿「类名字符串」当唯一锚**——修复注释里提及类名（zf-b400-priv）会让 `indexOf<0` 断言误红：锚要取真实代码形态（CSS 规则 `zf-b400-priv{` / 类名字面量 `'zf-b400-priv'`）；②**改 app.js 后不重生成 manifest，套件会静默测到 jsdelivr 拉的线上旧文件**（console 报「清单陈旧」但断言仍按旧代码跑）——本批首轮 T1a 红即此，重生成+两步法①戳后转绿；③**puppeteer goto 同 URL 不保证重新取数**——断言「随数据变化」的场景用 `reload({waitUntil:'domcontentloaded'})` 而非 goto 同地址。


### 批次419 新增锚（BUG-324 修复批·单批端到端：沙盒修复+自验+直接部署 main（main 唯一写入入口）· 2027-01-02）

- **本批性质**｜QA 外包验收 M3-F24 验收②「320px 无横向滚动」不通过：登录后知识库打开复现节点（9.1 QA-20261229-L1-改-cmydqv6d6），节点详情页 documentElement.scrollWidth−innerWidth=29、知识库模块页=6；360/768/1440 各页均为 0，仅 320px 触发。一般缺陷不拆单，单批端到端。零 SQL、index.html 冻结不动（CSS 只经 ZM.u.style 注入，落点 mod-b352 injectStyle）。
- **定位法（线上只读探针实证）**｜320×800 视口真登录打开复现节点，取 `document.documentElement.scrollWidth−innerWidth` 差值后做 DOM walk：先沿祖先链排除 fixed 容器内元素（离屏侧栏 left=−244 不贡献文档 scrollWidth），对剩余元素按 `rect.right>innerWidth` 逐层归因到叶子。两处溢出各自独立、互不相关。
- **根因①（模块页 +6px）**｜index.html ≤1080 断点 `.module-home-grid{grid-template-columns:1fr}`——`1fr` 是 `minmax(auto,1fr)` 简写，轨道下限取子项 min-content：探针实测 grid 子项（.module-directory/.bookmark-card/.panel-pad 等）w=310.4、right=326.4 > 320 视口，delta=6。同文件 ≥1081 双列规则（批352 落点）早已写 `minmax(0,1.55fr) minmax(280px,.65fr)` 钳了下限，唯独 ≤1080 单列规则漏钳。**修法**：injectStyle 追加 `@media (max-width:1080px){.module-home-grid{grid-template-columns:minmax(0,1fr)}}`；360/768 内容可容时 `auto` 与 `0` 两写法同宽，零变化。
- **根因②（节点页 +29px）**｜`.module-banner` 弹性行（display:flex;gap:20px;padding:20px 24px）两子项 flex item 默认 `min-width:auto` 不收缩：探针实测 .module-banner-meta w=138、right=348.7（视口 320），叶子归因到 meta 内「存快照」span（left=324.6），文档 delta=29。320 触发、360 起可容纳故不现。**修法**：injectStyle 追加 `@media (max-width:780px){.module-banner{flex-wrap:wrap}.module-banner-copy{min-width:0}}`——copy 允许收缩 + wrap 兜底换行（修复后 T1d 实测 copy.top=103/meta.top=205 已换行、按钮视口内真实坐标可命中）；360/768 可容纳时 wrap 不触发、min-width:0 无表现差异，零变化。≤780 既有规则只把 banner 改 align-items:flex-start + meta>span 隐藏，未动收缩语义，本补丁与之叠加不冲突。
- **产物**｜改 2 + 文档 1：app/mod-b352.js（injectStyle 末尾两条 @media 规则+文件头 BUG-324 段，18,040→19,584B）、app/mod-manifest-b388.json（两步法：①戳=预推 HEAD 011466aa→②钉版戳=集成提交 c2de35a4，mod-b352 条目 s=19584 h=beb4719fc83c…）、docs/DEV_HANDBOOK.md（本节+附C.0 索引行）。零新增文件、零 SQL、零 index.html 改动。
- **验收**｜verify_b324（静态服+真登录真库只读+origin 单车道注入，workdir 诊断脚本不入库）修复树 **17/17 ALL PASS**：T1a 320 模块页 delta=0、T1c 320 节点页 delta=0、T1d banner wrap+min-width:0 生效且按钮视口内真实坐标可命中、T1e M3-F24①③（mainW=288≤contentW=320、visible 区块是冻结 blocks 子序列、未启用分区 offsetHeight=0）、T1f M3-F24④ 窄屏无抽屉开关、T2 360/768/1440 两页 delta=0、T3 M3-F24⑤（1440 模块页右栏∈[280,320]、节点页右栏展开正文≥480）、T4a 320 快照页 delta=0（BUG-294 域不回归）、T5 零 pageerror。红控（SMOKE_DIST=dist_pre，HEAD 011466aa 基线树）**3 红字面复现**：T1a d=6、T1c d=29、T1d（wrap:nowrap）——区分性成立。回归：tests/smoke 44/44、smoke_b388 24/24（两步法①戳后）、boot_single_lane 8/8、smoke_b417 12/12、smoke_b400 29/29、smoke_b403 30/30、smoke_b413 18/18、smoke_b410 16/16、smoke_b407 48/48；smoke_b368 T0f 环境性红（tarball 树无 .git，基线树同红甄别）已披露非回归。
- **坑（本批实测）**｜①**探针读应用状态走 `window.ZF_MOD.api.D`**——`window.D` 不暴露（app.js MF.api 含 D/current/openNode），裸取 `window.D` 得 undefined；②**DOM walk 归因横向溢出必须先排 fixed 祖先**——离屏侧栏（left=−244）内 nav-item 等 rect 全负但不贡献 documentElement.scrollWidth，不排除会被刷屏淹掉真溢出源；③**断言「区块顺序一致」别写死冻结模板列表**——线上真实数据渲染含动态块（block-answer/zfNewBlock）且未启用分区被隐藏（这正是 M3-F24③ 的通过证据），断言应写「visible 是冻结 blocks 子序列+未启用分区 offsetHeight=0」；④**`1fr` 与 `minmax(0,1fr)` 只在「内容可容」时等价**——grid/flex 的 auto 下限在窄视口是经典溢出源（BUG-183/294 同族），写响应式断点时 `1fr` 简写一律改想 `minmax(0,1fr)`。


## 数据风险与置信度说明


本手册批次339（2026-12-16）结构性重排与新写章节的证据状态如下。凡标「待核验」的，不得单独当作能力判断依据——线上能力以函数/视图探测与 `config.schema_version` 为准。

| 场景/主张 | 事实状态 | 数据风险与限制 | 置信度 | 核验方式 |
|-|-|-|-|-|
| 架构篇：五基座加载顺序、`ZF_MOD_FILES` 注册、`MF.define` 即执行 init、`boot` 的 `schema !== 'v3.3'` 闸、`loadAll` 11 路并行、`renderAll` 14 个 renderX | 已核验事实 | 结论取自 commit `795a655` 的 `index.html` / `app/app.js` / `app/api.js` 源码；源码后续被改即可能失效 | 高 | 本批逐行读取：`index.html` 五 `<script>` 段（1822–1826 行）、`app/app.js` 的 `loadMods` / `MF.define` / `boot` / `loadAll` / `renderAll` |
| 3.3 「点存进度快照」8 步链路 | 已核验事实 | 链路由前端委派表 + `api.createVersion` + `supabase/schema.sql` 的 `fn_create_version` 组装；库端其余细节（`fn_snapshot_payload` 字段）未逐列复核 | 高 | `app/app.js` 的 `zoSaveSnapshot` / `[data-save-snapshot]` 委派项；`app/api.js` 的 `createVersion`；`supabase/schema.sql:279` 函数体 |
| 页面×模块对照（18 个 `#page-*` 容器、`routeTitles` 19 条含 legacy `app`） | 已核验事实（容器与路由）/ 推演（每页由哪些模块渲染） | 「哪个模块管哪页」由各模块附A 锚的「入口」列归纳，未逐模块跑线上验证；一个 mod 可同时管多页，表按主入口归类 | 中 | `index.html` 正则清点 `id="page-*"` 得 18 个、`routeTitles` 顶层键 19 个；模块侧取自附A 各模块行 |
| 数据字典 §三 表数 32（六组标题 5/3/5/5/3/5=26，加 #30/#31/#35/#36/#29 补录 6 张） | 已核验事实（按字典文本计算） | 只是「字典已登记」口径；线上若存在未登记表，本数偏低；线上 `information_schema` 全量复核本次未做 | 中高 | `docs/DATA_DICTIONARY.md` §3.1–§3.6 标题与补录条目逐条计数 |
| 产库当前 `schema_version`（台账最后记账 **#48 = 4.30**，TR-941） | 待核验事实（执行回执已记，本批未连库复核） | 本批无法直连库：anon 探测 `fn_stats` 回 401/42501（项目设计如此），4.30 取自批307 执行回执；#48 的 `events.source_page` 列与 `v_events` 8 列形态未复核。**引用版本一律回到字典 §一，本手册不抄值** | 中高 | 批307 执行回执 TR-941（2026-12-16 04:45 直连 COMMIT，回填 612 行）；`config.sql48_report`（含 `view_detail_strip_fix`）；2026-12-16 `POST /rest/v1/rpc/fn_stats`（publishable key）回 42501 |
| 批次锚迁入附C（原散在附A 与第十章尾部） | 已核验事实 | 仅移动位置、正文逐字保留；标题未改，故旧评论里「批次NNN 锚」的称呼仍可对上 | 高 | 迁移前后文本按段比对（每段原文未编辑） |
| 「16 页面路由」「25 表」等旧数字已按实测改写 / 删除 | 已核验事实 | 旧数字来自早期批次自述，与现仓不符；本版只保留可复算值或改指字典 | 高 | `index.html` 容器与路由清点；字典 §三 计数 |
| 批372 新增：§9 第 36/37 条缺陷模式、§8「错误码查 `e.body.code`」纪律、附C 索引六行补登 | 已核验事实（锚节在册）/ 待核验事实（模式的行为细节） | 第 36 条（BUG-300 双播种）与第 37 条（BUG-303 原型行）的症状与修法取自 2026-12-18 派单清单与批359 / 批370 的自报锚；本批（知识管理批）未复跑线上复现、未逐行复核 `mod-b359.js` / `index.html` 源码。BUG-303 的修复（批370 在途）当时尚未上线，条目录的是「模式与判据」，不代表该缺陷已修复 | 中高 | 附C「批次359 新增锚」「批次364 新增锚」；第 36 条实例 `mod-b359.js` `function dedupeNow(` 与 `tools/smoke_b359.cjs` T7e；第 37 条与 QA 速查第 5、10 条交叉引用；BUG-303 修复状态以批370 交付评论为待核来源 |

