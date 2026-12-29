# 兼容性说明

本文说明 Chat Sidebar（当前版本 **v0.2.6**，在 DeepSeek Harness `0.4.0-rc.1` 的 desktop profile / Windows 上实测；v0.2.4 曾在 `0.3.0-rc.4` 上实测）与 DSH 的集成边界、降级策略和升级检查清单。

- 使用说明：[README.md](README.md)
- 版本变更与真实界面验证记录：[CHANGELOG.md](CHANGELOG.md)

## 设计目标

本插件的目标是**小依赖面、失败时退回原生**，而不是承诺“未来永不失效”。DSH 尚未承诺任意版本间的客户端内部结构不变；v0.2.6 延续 v0.2.0 的做法，只在窄接缝处与原生组件组合。

## 依赖的扩展面

| 依赖的扩展面 | 用途 | 若不存在/变化时 |
| --- | --- | --- |
| `ctx.slots.entriesOfSlot('sidebar.workspaces')`、`ctx.slots.subscribe(key, fn)`、`ctx.effect` | 观察当前胜出的工作区浏览器条目；条目变化时重新挂接；卸载时恢复 | 打印 `[dsh-chat-sidebar]` 警告并保持原生侧边栏不变 |
| 胜出插槽条目的 `component` 函数字段 | 用等价包装组件临时替换该字段；清理或不再胜出时恢复原函数 | 字段不可写或不是函数时直接放弃包装，界面仍为原生 |
| 原生 `WorkspaceBrowser` 收到的公开风格 props：`useSessions`、`useWorkspaces`、`wide`、`startSession`、`open`、`searchSessions`、`searchResultLimit`、`notifyArchivedNotOpenable`、`useContextMenu`、`useContextMenuOpener`、`renderSlot`、`renderFactorySlot` | 读取原始快照、注入过滤后的 `useSessions`、调用原生新建/打开/搜索动作；为聊天行绑定原生选项菜单和插槽 | 缺少可选字段时逐项回退：没有 `wide` 按展开处理，没有 `props.open` 时走 `uiWorkspace`，没有内容搜索时只用本地搜索；缺少 `useSessions` 时不添加聊天区；缺少菜单/插槽字段时聊天行仍可打开，只是不显示对应选项 |
| `SessionListState` / `SessionSummary` 中的 `ids`、`byId`、`projectionsBySession`、`projectionValues.agentPreset`、`origin`、`parentId`、`blank`、`running`、`formatStatus`、`updatedAt`、`title`/`displayTitle` | 聊天会话分类、排序和搜索 | 字段缺失时跳过相应的行或回退到完整投影；仍不改写数据 |
| `WorkspaceSnapshot` 中的 `items[].sessionIds`、`pinnedSessionIds`、`archivedSessionIds` | 显示标题/工作区名、置顶顺序、隐藏归档、搜索标签 | 缺失的列表按空处理 |
| 原生子插槽 `contextMenu.button`（factory）、`sidebar.workspaces.session.row.action`、`sidebar.session.row.trailing` | 恢复原生会话行操作区与菜单按钮 | 插槽不存在时不渲染该项，不阻断打开会话 |
| 原生工作区标题栏的 `data-sidebar-workspace-header` 属性及首个子 `div` 内的 `button[aria-expanded]` | 仅用 CSS 隐藏折叠态搜索按钮；搜索槽与输入框继续由原生渲染 | 如果结构变化，规则只是不匹配：原生搜索按钮重新显示，搜索功能不会受损 |
| `ctx.locale.register`、`ctx.get('uiWorkspace')` | 文案、点击回退 | 缺失时用内置词典或原生 props 的回调 |

### 宿主内容搜索协议（DSH 0.4 起）

- 0.3 及更早版本：`searchSessions(query: string, signal)` 返回 Promise `{ items, hasMore }`。
- 0.4 起：`searchSessions(request, signal)` 返回 `AsyncIterable<SessionSearchFrame>`；请求包含 `query`、`archived: 'include' | 'exclude' | 'only'` 等字段，帧为 `matches`（一批 `SessionSearchItem`）和 `done`（含 `hasMore`、`available`、`complete`）。
- v0.2.5 不导入这些类型的运行时模块，而是按结构适配两种协议。优先流式由 0.4 传入的 `useSearchRetryMs` / `useSearchRetryMaxMs` hook props 判断；无该标记时，旧协议调用若直接返回异步迭代器也会自动改用请求对象重试。结果显示前会按 `sessionId` 合并去重，并继续通过原生 props 把 `searchSessions` 原样传给原生工作区浏览器。

## 包装范围

包装只改变原生组件拿到的 `useSessions`：

```text
原生 WorkspaceBrowser
  ├─ useSessions（被包装为 withoutChatSessions 后的只读视图）
  ├─ useWorkspaces、store、actions、全部子插槽  ← 原样
  └─ renderSlot / renderFactorySlot              ← 原样，仍绑定原生条目；聊天行复用会话行插槽
```

插件**没有**复制原生工作区浏览器，也**没有**注册 `sidebar.workspaces.*` 子插槽或伪造 `renderSlot`。热重载/重复启用时如果发现当前 `component` 已是本插件的包装，会先取出它保存的原生组件再包一层，避免叠加；其他代码替换过 `component` 时以外部实现为准并撤回自己的包装。

## 必须坦诚的边界

- 替换胜出插槽条目的 `component` 字段是当前原生渲染器允许、但不是正式“永久冻结”的第三方扩展协议。DSH 未来版本若改成只读条目、移动 `sidebar.workspaces`、换成非函数组件或改变 `WorkspaceBrowser` props，插件可能**不再出现聊天区/全局搜索**。设计上它会记录警告并让原生浏览器继续工作，而不是阻断侧边栏。
- JavaScript 不查询或改写原生 DOM 节点，也不读取或修改数据库、会话日志、工作区存储或 profile 配置；唯一针对原生界面的 CSS 接缝是用于隐藏折叠态搜索按钮的规则，不会改宿主样式表。不 `require` 任何 `@deepseek-ai/*` 运行时模块，`client.js` 只依赖宿主的 `react`，宿主端 `index.js` 是空插件。
- “聊天模式”以 DSH 内置预设 id `chat` 为准；自定义的其他预设即使语义上像聊天，也归为“其他”。如果 DSH 未来重命名该 id，需要更新 `client.js` 顶部的 `CHAT_PRESET`。
- 聊天区的会话行已接入原生菜单与行操作插槽：重命名、置顶、标为未读、分叉、复制 Session ID、删除、归档等由宿主菜单执行，操作后原生快照更新会反映到聊天区。未复制的交互包括：聊天区的拖拽排序（顺序仍按当前空白草稿、置顶、最近更新排列）、双击标题重命名与悬停滚动完整标题；这些仍可在原生工作区行上使用，聊天会话的菜单重命名不受影响。
- 侧边栏收起遵循 Harness 原生行为：整栏隐藏。插件不另造折叠栏。
- 聊天区自身的折叠只由插件状态控制，不依赖宿主 API：折叠状态优先写入浏览器 `localStorage`（键 `dsh-chat-sidebar:chat-collapsed`），读取/写入均做异常保护；存储被禁用时退化为当前页面内折叠，刷新后恢复默认展开。宿主 UI 或快捷搜索若隐藏了聊天区，原生工作区与 SidebarRoot 行为不受插件影响。
- 内置测试只能固定插件当前与宿主之间的契约与自己的防御逻辑，无法替代真实 Harness 升级后的 UI 回归。

## 升级 DSH 后的真实 UI 检查清单

1. 打开应用：侧边栏上方能看到「聊天」，下方仍是原生「工作区」；应用启动无白屏，浏览器控制台无非本插件的错误。
2. 聊天区里能新建聊天（预设显示聊天模式）并点击打开；工作区里的非聊天会话正常。聊天标题只有文字，没有图标。
3. 点击「聊天」标题的折叠按钮：聊天区会话列表收起，原生工作区仍可见；再次点击恢复。收起后按 F5 仍保持收起，展开后按 F5 仍保持展开；无痕/禁用本地存储时只在当前页面内切换且不抛错。收起时打开搜索或新建聊天应自动展开。
4. 原生工作区「视图选项」、工作区 `+`、行悬停菜单（重命名/置顶/归档/Fork 等）能打开；折叠态只应看到「视图选项」和「添加工作区」两个标题栏图标。
5. 聊天区标题栏「新建聊天」左侧的放大镜按钮能原位展开为搜索框并自动聚焦；输入标题/工作区关键词能同时搜到两种模式；输入只出现在会话内容里的独特关键词能返回内容命中与「已归档」标记；点击结果会打开会话并收起，`Esc`、清除按钮及空查询时点击外部也能收起。
6. 禁用插件，原生侧边栏完整恢复；启用后功能回来，会话数据不变。
7. 如果聊天区没出现：先在插件管理确认插件仍启用；在开发者工具中搜索 `[dsh-chat-sidebar]` 警告。最常见原因是新版本改了 `sidebar.workspaces` 的条目形状或 `WorkspaceBrowser` 的 props；对照本版本 DSH 的客户端 slot 注册代码更新 `client.js` 顶部的 slot 名/字段和读取辅助函数，再运行测试与检查清单。不要通过修改 DSH 安装目录中的文件来修复。
