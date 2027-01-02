# 知返 · 个人知识与复盘库 · 新人第一天指南

线上站点：https://mumu-work.github.io/personal-kb/　（把 `main` 推上去就上线，没有构建步骤）

这份文件只解决四件事：**这是什么、东西在哪、怎么跑、先读哪几份**。技术细节一律不在这里重复，指向手册对应章节。

---

## 一、三句话认识它

- **是什么**：一个人用的知识与复盘库——记材料、拆节点、建关联、存快照、做复盘。一套表、一份数据、一个邮箱账号登录。
- **什么形态**：纯静态前端（HTML + 原生 JS，**无构建、无框架、无 CDN**）+ Supabase（Postgres + RLS + RPC）。前端代码在 GitHub Pages 上，数据在你自己的 Supabase 项目里。
- **一条红线**：前端**不直连业务表**——读走 `v_*` 视图，写走 `fn_*` RPC（security definer）；页面里那把 key 只能登录，拿不到任何行数据，真正的门在库里的 RLS。

---

## 二、真实目录结构（2026-12-28 按仓库实测、2027-01-02 复测；字节数与文件数以 `DEPLOY.md` 一「现状速查」为唯一维护点，本表随实查同步）

```
index.html            290,394 B   页面入口，冻结文件（配置/登录/主界面 三道屏）；只引 app/ 五件
styles.css             37,458 B   全局样式
app/                  72 个 .js   线上唯一生效的前端目录（2026-12-28 实查 = 6 基座 + 66 mod-*）
  ├ config.js            265 B    SUPABASE_URL + publishable key（公开可嵌入，不是秘密）
  ├ sb.js             13,105 B    会话与 REST/Auth 裸调；请求层 18s 超时兜底（ZF_TIMEOUT）
  ├ parser.js         10,497 B    模板解析纯函数（可单测）
  ├ api.js            45,790 B    全部 RPC/视图包装，唯一数据口
  ├ app.js           672,385 B    16 页面路由 + 渲染 + 启动链 + 模块加载器；尾部 ZF_MOD_FILES 注册表 65 项
  ├ boot-b388.js      10,571 B    b388 多通道引导器（index.html 直引，装载 app.js 与模块清单校验）
  └ mod-*.js          66 个文件   每个功能域一个 IIFE，用 ZM.define 注册；其中 mod-project.js 由 app.js 末尾单独 append，不在注册表内
archive/                          早期停用目录归档区（批次 P0 · 2026-12-28）：js/（旧五文件结构）、preview/（静态预览副本）已从仓库根移入（零活引用扫描后 git mv；js/ 的测试引用已接线到活版），仅作历史对照，勿在其中施工
supabase/                          schema.sql / migration_v3.2.sql / seed.sql（历史基线与增量，重建依据已换快照，见 DATA_DICTIONARY 一）
sql/                              #49–#53 补丁脚本 + snapshots/schema_4.35_20261228.sql（4.35 全量结构快照，现行重建唯一起点）
courseware/                       课件等静态 HTML 托管目录（2026-12-16 起，Pages 直连公开可访问，不进模块加载链）
tests/                             parser.test.cjs / api_versions.test.cjs / smoke/
tools/                             冒烟与线上只读探针脚本（smoke_*.cjs / live_*.cjs）
docs/                              DEV_HANDBOOK（开发手册）/ DATA_DICTIONARY（数据字典）/ QA_HANDBOOK（测试手册）/ USER_GUIDE（给用户看的说明书）
```

**新人最常撞的第一个坑**：`js/`、`preview/` 看着像源码，其实是不再生效的旧结构（现已归档 `archive/`）；改 `archive/` 里的任何文件线上都不会有变化。唯一生效的是 `app/`。

---

## 三、本地跑起来

```bash
# 必须用 http 起服；file:// 双击会被 CORS 挡死
python3 -m http.server 8080
# 浏览器打开 http://localhost:8080/
```

不依赖网络的单测：

```bash
node --test tests/parser.test.cjs
node tests/api_versions.test.cjs
```

`tools/` 下的冒烟脚本要真登录凭据，且部分沙箱出口会封锁「携带有效 publishable key 的流量」（症状与判别方法见 DEV_HANDBOOK 四·「环境坑」条）——本地跑不动时先读那条，别反复硬试。

---

## 四、部署：推送即部署

- `main` 分支 push → GitHub Pages 自动 build → 约 1 分钟生效。**不需要** Cloudflare / Vercel，也没有 npm 构建。
- **每次部署都要跑健康核验**——Pages 显示 build 绿 ≠ 产物完整（历史上出现过 build 成功但产物截断、线上拿到旧文件的事故）：
  1. `app/*.js`、`index.html` 的线上 `content-length` 与仓库 `stat` 逐项相等；
  2. 关键文件 sha256 与仓库一致；
  3. 干净无缓存重载：`ZF_MOD.ready` + 能解锁 + 控制台零异常。
  清单全文在 DEV_HANDBOOK 四·「Pages「built」≠产物完整」条，照做即可。

---

## 五、阅读顺序（第一天就按这个走）

1. **本文件**（10 分钟）：知道东西在哪、怎么跑、怎么发。
2. **DEV_HANDBOOK 五·架构总览 + 一·模块清单**：系统由哪几块拼起来，每个 `mod-*.js` 管什么。
3. **附A 函数定位索引**：「锚」= 文件内唯一命中的特征行（不写行号）。先搜锚、再读代码，不要从头翻 `app.js`。
4. **附B 我要改 X 看哪里**：按症状查；按业务动作（合并 / 回收站恢复 / 版本冲突…）查，见附B 末「业务动作 → 锚（别名索引）」。
5. **你负责那条线的批次锚**：DEV_HANDBOOK 里各「批次 NNN 新增锚」小节，按批次号倒着看，最后一节通常就是你上一任改的东西。
6. **动数据之前**读 `DATA_DICTIONARY`（表、字段、函数签名、SQL 执行链以它为准）；写测试读 `QA_HANDBOOK`（冒烟速用见其第十二章）；要给用户讲效果读 `USER_GUIDE`。

---

## 六、第一次改代码的三条硬纪律（不是建议）

1. **新功能只写 `app/mod-*.js`；`app.js` 只允许改注册表那一行**（名字 + 注释 + 末尾一个逗号，「逗号+注释+逗号」的空洞会让全站 404）。`index.html` 冻结，不在这里加逻辑。
2. **写库一律走 RPC，且先探测再动手**：`PGRST202` / `404` → 置灰 + 明示 + 点击重探，**不伪造可用**。带 ★ 的写函数还要进 `mod-b94` 的 `REV_TABLE` 注入 `p_expect_rev`（`fn_node_copy` 是 5 参例外，别加，见批278 锚）。
3. **改完按 DEV_HANDBOOK 四·排错手册自查**；涉及部署的，按上面第四节的清单核验，不核验不算交付。

---

## 七、新人最容易踩的五个坑（都有实测出处，详见手册）

- 以为 `js/` 是活的 → 线上只有 `app/` 生效，`js/`、`preview/` 已归档 `archive/`（见第二节）。
- 以为 Pages build 成功就发布完成 → 可能拿到旧文件或截断产物（DEV_HANDBOOK 四）。
- 按函数名判断「库里有没有这个函数」→ 404 是「函数名 × 参数组合」的结论；`fn_material_delete` 必须二参 `(p_material, p_confirm)` 才是真函数（批278 / 批294）。
- 指望服务端对 `v_*` 视图列做过过滤 → PostgREST 会**静默丢弃**条件、照回全表，曾因此误删 25 个节点（DEV_HANDBOOK 八·1「PostgREST 对视图列过滤静默失效」）。
- 把「数据还没到」判成「库是空的」→ 空态占位家族 b231 / b256 / b205，就绪判据必须与消费方形状对齐（批292 BUG-271 家族）。

---

## 八、本文件的数据来源与核对方式

| 事实 | 取值 | 来源 / 方式 |
| --- | --- | --- |
| 线上站点可达 | HTTP 200，返回 290,394 B | `curl https://mumu-work.github.io/personal-kb/`，2026-12-28（2027-01-02 复测仍 200 / 290,394 B） |
| `index.html` 字节数 | 290,394 | `stat` 本地仓库 + 线上响应体长度，两者相等（2026-12-28 与 2027-01-02 两次实测同值） |
| `app/app.js` 字节数 | 672,385 | `stat` 本地 + 线上 `content-length`，两者相等（2027-01-02 实测；2026-12-28 记为 671,346 后，批417 commit `74103ac5` 改码 +1,039 B 未回写，批420 据实测订正） |
| `app/` 文件构成 | 72 个 `.js` = 6 基座 + 66 `mod-*.js`（另 `boot-b388.js` 见首屏加载链） | 目录列举 + 文件名分类计数，2026-12-28 |
| 注册表条目数 | 65 项 | 解析 `app/app.js` 的 `ZF_MOD_FILES` 数组（剥离 `/* */` 与 `//` 注释后计引号项；65 项各对应一个 `mod-<key>.js`，mod-project.js 另由末尾 append；模块口径以 DEV_HANDBOOK 为准） |
| 产库 schema 版本 | 不抄数值，以 `docs/DATA_DICTIONARY.md` §一 版本台账为准 | 单一事实源规则（批次 P0 · 2026-12-28 起执行）：README/DEPLOY 只链不抄 |
| 其余文件字节数 | `api.js` 45,790 / `sb.js` 13,105 / `parser.js` 10,497 / `config.js` 265 / `styles.css` 37,458 / `boot-b388.js` 10,571 / `mod-manifest-b388.json` 9,374 | `stat`，2026-12-28（2027-01-02 全量复测同值；`six-sigma-ch1.html` 已随 SQL #51 移入私有桶 kb-materials，不在仓库根） |
| `js/`、`preview/` 状态 | 早期停用目录，已归档 `archive/`（批次 P0 · 2026-12-28，零活引用扫描后 `git mv`；`js/` 的测试引用已按拍板方案①接线到活版 `app/parser.js`），勿在 `archive/` 中施工 | 批次 P0 引用扫描与接线记录 |
| 架构红线、部署核验清单、各坑出处 | 定性描述，非引用数字 | DEV_HANDBOOK 五 / 四 / 附A / 附B，DATA_DICTIONARY 一·二 |

数字只对「当日仓库快照」成立：仓库在改，字节数会变。**要核对当下值，按上表方式自己重跑一遍**；不要拿本文件的数字当断言基线。
