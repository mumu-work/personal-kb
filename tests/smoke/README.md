# tests/smoke — 只读冒烟目录索引

**这个目录是什么**：`personal-kb` 线上只读冒烟脚本集合。这里的脚本回答「页面能开、核心区块渲染、关键按钮存在、无未捕获异常」，是每批开工/收工的门槛，不是功能验收；功能正确性仍按 `docs/QA_HANDBOOK.md` 各模块路径实测。

**怎么命名**：文件名直接写「测什么」，不看脚本内容也能判断用途；**缺陷号只作溯源字段**，保留在索引表「前身缺陷号」列和脚本头部注释里，不再用来命名文件。

**读写口径**：本目录默认只读。个别脚本含真实写入（或已因写入移出本目录），以本表「只读/写入」列**逐脚本标注**为准——不要再把「tests/smoke 全目录只读」当口径；判断某脚本会不会写库，只信这一列和脚本头部的 `[只读吗]` 行。

**新建脚本的规矩**：头部按统一信息块写 3 行（`[测什么]` / `[只读吗]｜[什么时候跑]` / `[失败看哪里]`），并在本表登记一行，缺一不可。

## 索引表

| 脚本名 | 测什么模块 | 只读/写入 | 什么时候跑 | 失败看哪里 | 前身缺陷号 |
|---|---|---|---|---|---|
| `smoke.cjs` | 登录+九模块 44 条门禁（登录/仪表盘/M1M2/M3/M5/M7/M8/M9/搜索/回收站/全局守卫） | 只读（唯一副作用为 app 固有 `node_open` 遥测） | 每批开工/收工各一轮 | QA 手册 §十二-3（读输出）、§十二-4（RPC 白名单）、§十四 | — |
| `snapshot_window_count_check.cjs` | M5 快照窗口计数与满窗挤出（chips 恒等式、满窗新增 1 条自动 −1、窗口口径提示两态） | 只读（满窗仅替换 `#snapshotList` 内存 DOM） | M5 窗口计数/chips/窗口提示改动后；批次收工复核 | QA 手册 §十二-1、§十四-2（满 50 对账）；缺陷表 BUG-239 | BUG-239 |
| `snapshot_window_tombstone_check.cjs` | M5 快照窗口墓碑回填（`p_limit = n+1+tombstoned`、窗口回满 50、缺 SQL #35 / 401 降级） | 只读（页内 `window.SB.rpc` 临时仿真，结束还原） | 快照删除/墓碑/窗口回填、`fn_version_retention_get` 改动后 | QA 手册 §十二-1、§十四-4（tombstone 计入 `p_limit` 的判据）；缺陷表 BUG-241 | BUG-241 |
| `snapshot_scope_mock_check.cjs` | M5 快照归属打标（模块页存快照发 `fn_version_scope`、b103 缺席窗口确定性复现、里程碑/自动快照/双重闸零打标） | 只读（全程本机 mock，不碰产库、不打线上站；`B246_NO_B103=1` 支持红绿双控） | 快照归属打标、模块装载链、`app/api.js createVersion` 改动后（可离线跑） | QA 手册 §十二-3、§十四-2；缺陷表 BUG-246（BUG-218 回退）；DEV 手册 缺陷模式第 19 条 | BUG-246 |
| `login_timeout_fallback_check.cjs` | 登录/请求层超时兜底（18s `ZF_TIMEOUT`、合成挂死 22s 内 lockError+busy 复位、慢 10s 504 不误触发、真实登录回归） | 只读（拦截只在页内 fetch 层；真实登录为既有账号正常会话） | `sb.js` 超时/刷新、登录流程、请求层改动后 | QA 手册 §十二-1；缺陷表 BUG-257 | BUG-257 |
| `node_create_path_check.cjs` | M2 手动新建节点的结构路径口径（`p_path` 按「模块名 / 祖先链 / 自身」派生落库、「位置说明」文本绝不进 path、编号手填与标题提取等价）+ 批344 六检查点源码锚点可定位性 | 只读（全程本机 mock RPC，不碰产库、不打线上站；`M2_NO_FIX=1` 支持红绿双控） | 建节点链路、`app/mod-m2.js`、`app.js` 注册表改动后（可离线跑） | QA 手册 M2 目录树 / M2-F03；DEV 手册 二·开工自查 模块落点；DATA_DICTIONARY §7 nodes.path 单向口径 | BUG-278 / BUG-102 / BUG-105 / BUG-079 / BUG-087（旁证锚点） |
| `boot_single_lane_check.cjs` | b388 引导器单车道运行（`ZF_B388_LANES` 覆写为单车道：无 start-error 降级、`degraded` 不置位、66 文件全走单车道、执行序保持注册序、多车道分派表达式源码锚保留） | 只读（全程本机静态服 + Supabase 桩 + 单通道桩，不碰产库、不打线上站，可离线跑；`SMOKE_DIST=<基线树>` 支持红控） | `app/boot-b388.js` 车道分派 / 引导器降级链改动后；批次收工复核 | DEV 手册 批次394 锚节；QA 手册 §十二-3；缺陷表 BUG-310 | BUG-310 |
| `narrow_screen_no_overflow_check.cjs` | M3-F24 验收②窄屏无横向滚动（登录后模块页与节点详情页在 320×800 / 360×800 视口下 `scrollWidth - innerWidth === 0`） | 只读（真实登录为既有账号正常会话，仅导航与量测；openNode 带一条 app 固有 node_open 遥测，同 smoke.cjs M3 口径） | 响应式断点 / `.module-home-grid` 栅格 / `.module-banner` 横幅 / 窄屏布局改动后；批次收工复核 | QA 手册 M3-F24 验收②；DEV 手册 批次419 锚节；缺陷表 BUG-324（同族 BUG-161/183/294） | BUG-324 |

## 已移出本目录的写入型脚本

| 脚本名 | 测什么模块 | 只读/写入 | 什么时候跑 | 失败看哪里 | 前身缺陷号 |
|---|---|---|---|---|---|
| `../interactive/snapshot_save_button_check.cjs` | M5「保存进度快照」按钮复位（三入口共用处理器；成功/连点/失败/超时四分支复位；落库后 toast 版本号对账） | **写入**：真实写 1 条快照（其余分支桩化零写入） | 保存快照按钮、`zoSaveSnapshot`/`snapBusySet` 复位逻辑改动后 | QA 手册 §十二-3、§十四-5；缺陷表 BUG-242 | BUG-242 |
| `../interactive/restore_retrash_and_source_bar_check.cjs` | M8 资料库来源条（`#zfB384SrcBar` 拆分统计 / 自动同步来源 chip / 来源筛选三态）+ 节点「恢复→零等待再删」版本对齐（`RESYNC_AFTER`） | **写入**：真实建节点×3 / 资料×2，测后软删节点、解绑+删除资料并回读零残留 | 节点恢复链 / `RESYNC_AFTER` / 资料库来源条与来源筛选改动后；批次收工前手动跑 fix 模式 | QA 手册 §十四-17；缺陷表 BUG-268 / BUG-289 | BUG-268 / BUG-289 |

> 移出原因：该脚本第 6 项断言会真实写入 1 条快照到产库，不配待在宣称「只读」的冒烟目录；放在 `tests/interactive/` 下，避免被当成只读门禁脚本在收工时无脑全跑。
>
> 批384 自测 `smoke_b384.cjs`（批387 入库）同理移入 `tests/interactive/`：它要真实建 3 个节点 + 2 条资料并落库，收工时若无脑全跑本目录会往产库写夹具；文件名按本目录约定改为「测什么」（`restore_retrash_and_source_bar_check.cjs`），缺陷号只作溯源。

## 怎么跑

```bash
node tests/smoke/smoke.cjs                 # 门禁主脚本（44 条只读检查）
node tests/smoke/snapshot_window_count_check.cjs
node tests/smoke/snapshot_window_tombstone_check.cjs
node tests/smoke/snapshot_scope_mock_check.cjs
node tests/smoke/login_timeout_fallback_check.cjs
node tests/smoke/narrow_screen_no_overflow_check.cjs
node tests/interactive/snapshot_save_button_check.cjs   # 写入型，确认可写再跑
FIX_ROOT=. node tests/interactive/restore_retrash_and_source_bar_check.cjs fix     # 写入型：修复树，期望 21 项全绿
PRE_ROOT=<修复前树> node tests/interactive/restore_retrash_and_source_bar_check.cjs pre  # 红控：BUG-268 字面复现红 + BUG-289 无来源条红
```

- 依赖：`npm install` 一次即可（`puppeteer-core` 已入 `package.json` devDependencies）；脚本也会自动探测运行环境已装好的 `puppeteer-core`/`puppeteer`。
- Chromium 路径（批366 起统一走 `chrome_path.cjs` 解析，先命中先用）：① 环境变量 `SMOKE_CHROME` → ② 本机私有配置 `tests/smoke/smoke.local.json` 的 `"chrome"` 字段（已 gitignore）→ ③ 系统常见路径候选 → ④ puppeteer 自带 Chrome。全落空会报带修复指引的错误，不会静默猜路径。
- 环境变量（均有默认值）：`SMOKE_BASE`（站点，默认线上站）、`SMOKE_EMAIL` / `SMOKE_PASSWORD`（测试账号）、`SMOKE_CHROME`（浏览器路径，最高优先）。
- CI：推 main 自动跑本目录主门禁（`.github/workflows/smoke.yml`，GitHub Actions 失败标红）。
- 沙箱出口若封锁「携带有效 Supabase publishable key 的流量」，线上登录类脚本会跑不动（症状与判别见 `docs/DEV_HANDBOOK.md` 四·环境坑条），读输出时按 BLOCKED 记录，不要反复硬试。
- `snapshot_scope_mock_check.cjs` 全程本机 mock，不依赖线上登录，出口受限时优先用它做回归。

## 怎么读输出

- 每条检查一行：`[PASS|FAIL] <模块>-<序号> <名称> | <失败时的证据摘要>`。
- 主脚本 `smoke.cjs` 末尾三段：`console.error` 摘要（信息性，探针 404 会出现在此，不代表失败）、未捕获异常（`pageerror`，必须为空）、总结行 `SMOKE ALL PASS (N checks)` 或 `SMOKE FAILS: n/N`。
- 失败即非零退出（任一 FAIL → `exit 1`），可直接挂批次门禁。
- FAIL 排查顺序：先看证据摘要里的选择器/计数 → 对照 QA 手册该模块「已知坑」判是判据问题还是真缺陷 → 真缺陷进缺陷表，判据问题修脚本并注明批次。
