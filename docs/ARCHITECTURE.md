# 技术架构 ARCHITECTURE

> 版本 v0.1 ｜ 更新 2026-12-02

## 1. 技术选型

| 层 | 选择 | 理由 |
| --- | --- | --- |
| 运行时 | 浏览器原生 | 零安装、零依赖 |
| 构建 | **无**（不引入 Vite/Webpack/npm 包） | 改完刷新就生效，双击可跑 |
| UI | 手写 HTML + CSS + 原生 JS | 体量小，可读可改 |
| 存储 | `localStorage`（键 `kb.data.v1`） | 零运维；不可用时自动降级内存存储 |
| 数据交换 | 单个 JSON 文件 导入/导出 | 可进 Git、可喂给 AI |
| 测试 | Node 内置 `assert`，无框架 | 不装依赖也能跑 |
| 托管（可选） | GitHub Pages / Cloudflare Pages 静态托管 | 免费，纯静态 |

## 2. 目录结构

```
/
├─ index.html              # 唯一页面（列表视图 + 编辑器视图）
├─ assets/
│  ├─ css/style.css        # 全部样式
│  └─ js/
│     ├─ store.js          # 数据层：纯逻辑，无 DOM，双端可用
│     └─ app.js            # 视图层：渲染 / 事件 / 导入导出
├─ tests/store.test.cjs    # 数据层测试
├─ docs/                   # REQUIREMENTS / ARCHITECTURE / TODO / PROGRESS / DECISIONS
└─ package.json            # 仅放 npm test 脚本，无任何依赖
```

## 3. 约定

- **无 ES Module**：`index.html` 用传统 `<script>` 顺序加载，保证 `file://` 双击可运行（ES Module 在 file:// 下会被 CORS 拦）。
- **不 fetch 本地文件**：配置与默认值内联在 JS 里，避免 `file://` 的跨域限制。
- **数据层与视图层分离**：`store.js` 不碰 DOM，可在 Node 中直接测试；`app.js` 只负责渲染和事件。
- **命名**：JS 用 `camelCase`，CSS 类用中划线，localStorage 键统一 `kb.` 前缀。
- **样式**：只用 CSS 变量定义颜色，浅色主题为唯一基准（`<user_info>` 当前为 light）。

## 4. 数据模型

`localStorage['kb.data.v1']`：

```json
{
  "version": 1,
  "notes": [
    {
      "id": "n_lq3k2a9f",
      "title": "某某需求评审复盘",
      "content": "Markdown 纯文本",
      "type": "work",
      "tags": ["需求", "评审"],
      "createdAt": "2026-12-02T09:00:00.000Z",
      "updatedAt": "2026-12-02T09:20:00.000Z"
    }
  ]
}
```

- `type` 枚举固定四类：`work` 工作 / `study` 学习 / `interview` 面试复盘 / `growth` 成长。非法值回落 `work`。
- `tags` 为字符串数组，输入时支持逗号、中文逗号、空格分隔。
- 时间统一 ISO 8601 字符串，排序按 `updatedAt` 倒序。

## 5. 模块职责

| 文件 | 职责 | 禁止 |
| --- | --- | --- |
| `store.js` | 读写、校验、排序、搜索、合并导入、统计 | 不操作 DOM、不弹窗 |
| `app.js` | 状态、渲染、事件绑定、文件下载/读取 | 不直接拼 JSON 存储格式，一律走 store |

## 6. 测试与发布

- 测试：`npm test`（等价 `node tests/store.test.cjs`），覆盖增删改查、搜索、导入合并、非法数据兜底。
- 发布：静态文件直接上传任意静态托管；或本地双击 `index.html`（推荐日常使用）。
