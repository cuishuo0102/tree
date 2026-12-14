# tree · 思维导图

轻量、素色亮主题的思维导图，数据存成服务端 JSON 文件并带版本历史。

![截图](./docs/screenshot.png)

## 交互

界面没有工具栏，全部靠节点和快捷键操作，画布保持干净。

| 操作 | 方式 |
| --- | --- |
| 新建子节点 / 同级节点 | `Tab` / `Enter` |
| 编辑节点 | 双击节点 或 `F2`，`Enter` 提交 |
| 复制 / 剪切 / 粘贴 | `⌘/Ctrl + C` / `X` / `V`（以子树为单位） |
| 折叠 / 展开 | 节点右侧圆形按钮 或 `空格` |
| 删除子树 | `Delete` / `Backspace` |
| 撤销 / 重做 | `⌘/Ctrl + Z` / `⇧⌘/Ctrl + Z` |
| 切换选中 | 方向键 |
| 保存 | `⌘/Ctrl + S`（平时也会自动保存） |
| 导出 / 导入 JSON | `⌘/Ctrl + E` / `⌘/Ctrl + O` |
| 视图 | 拖拽空白平移、`⌘ + 滚轮`缩放、双击空白或 `⌘ + 0` 适应窗口 |
| 版本历史 | 点左下角状态胶囊（`v3 · 已保存`） |
| 设置 | 点左上角齿轮；左侧 tab「节点设置」里可配置本地代码编辑器 |
| 节点类型 | 节点上右键 → 改变为 → 文本 / 本地代码 / 组激活节点 |

## 本地代码节点

节点默认是**文本**类型。右键节点 → 改变为 → **本地代码**，会先让你填代码位置（目录或文件，支持 `~`），
然后自动用设置里选好的编辑器（VSCode / VSCodium）打开该目录。

- 换算「剩余屏幕区域」：用 `window.screen` 与窗口矩形算出浏览器窗口之外的区域，把编辑器窗口摆进去；浏览器占满屏幕时退化为按整屏切分
- 右键代码节点有 **改变本地目录**：弹出输入框（预填当前路径），改好后自动用新目录重开编辑器
- **本地代码节点是叶子节点**：不能再给它加子节点/粘贴子节点，也不能把带子节点的节点转成它（会提示）
- 选中别的节点时，本应用管理的编辑器窗口会最小化（编辑器里其他窗口不受影响）；选回代码节点会重新聚焦
- 切换节点会**复用**已打开的窗口（按目录 + 窗口标题映射，映射存在 `data/editor-windows.json`），不会重复开窗，也不会有窗口越堆越多
- 没配置编辑器时会先弹出设置面板让你选择
- 窗口摆放依赖 macOS「辅助功能」权限；没授权时编辑器照常打开，只是位置不动，界面会给提示

## 组激活节点

右键 → 改变为 → **组激活节点**。它是一组本地代码节点的「启动器」：

- 右键该节点有 **布局配置**：展示所有子节点，用权重（比例）配置子节点怎么切分 rest 区域，
  支持横向 / 纵向切分，右侧实时预览每块占比
- 点击该节点时，按保存的布局把每个子节点（本地代码）的编辑器窗口摆到对应区域
- 只启动类型为「本地代码」且有 path 的子节点；没有这类子节点时会提示
- 它本身不是叶子节点，可以继续添加子节点

## 数据文件

```
data/
├── mindmap.json            # 当前文档
└── versions/
    ├── v000001.json        # 每次保存的快照
    └── v000002.json
```

文档格式：

```json
{
  "format": "tree-mindmap",
  "schemaVersion": 1,
  "version": 12,
  "updatedAt": "2026-12-14T08:10:26.668Z",
  "root": { "id": "…", "text": "思维导图", "collapsed": false, "children": [] }
}
```

- `schemaVersion` 只是格式标记：真要改结构时，会先（在改代码前）把 `data/` 里的 JSON 迁移好，不会在运行时悄悄改你的数据
- `version` 是**内容版本号**，每保存一次 +1，快照落在 `versions/`，最多保留 100 个
- 内容没变化时不会产生新版本；恢复历史版本会生成一个新版本，历史不丢

### 数据安全

- 数据文件解析失败时，服务端拒绝写入（409），界面进入只读模式，**不会**用示例数据覆盖
- 每次保存都留有快照，重要节点可随时回滚；整目录备份直接复制 `data/` 即可

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/document` | 当前文档，不存在时 `{ document: null }` |
| PUT | `/api/document` | 保存 `{ root }`，有变化则生成新版本 |
| GET | `/api/versions` | 版本列表（新→旧，含节点数） |
| GET | `/api/versions/:version` | 某个版本的内容 |
| POST | `/api/versions/:version/restore` | 恢复该版本（生成新版本） |
| GET | `/api/health` | 健康检查 |
| GET | `/api/settings` | 当前编辑器设置 + 检测到的编辑器 |
| PUT | `/api/settings` | 保存 `{ editorId }` |
| POST | `/api/editor/open` | 打开 `{ path, rect }`，并把窗口摆到 `rect` |
| POST | `/api/editor/hide` | 隐藏编辑器窗口 |

## 运行

```bash
pnpm install
pnpm dev        # API (3001) + Vite (5173)
```

- 前端：http://127.0.0.1:5173
- 后端：http://127.0.0.1:3001/api/health
- `/api/*` 由 Vite 代理到 3001

> 系统自带 node 为 v14，Vite 需要 Node 18+，请使用内置运行时：
> `export PATH="/Users/ext.cuishuo1/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin:$PATH"`

## 构建 / 生产

```bash
pnpm build      # 产物输出到 dist/
pnpm start      # Express 同时提供 API 与 dist 静态文件
```

可用环境变量：`PORT`、`HOST`、`MM_DATA_DIR`（自定义数据目录）。

## 目录

```
src/
├── mindmap/
│   ├── model.js        # 树结构与纯函数操作
│   ├── layout.js       # 节点尺寸测量 + 横向树布局
│   ├── schema.js       # JSON 文档格式与版本迁移
│   ├── api.js          # 后端接口封装
│   ├── MindMap.jsx     # 交互与渲染
│   ├── VersionPanel.jsx# 版本历史面板
│   └── mindmap.css
├── App.jsx
├── main.jsx
└── index.css
server/
├── index.js            # Express 路由 + 静态托管
└── storage.js          # JSON 文件存储与版本快照
```

![版本历史](./docs/screenshot-versions.png)
