<h3 align="center"><b>Chat Sidebar for DeepSeek Harness</b></h3>
<h3 align="center"><b>一个零运行时依赖的 DSH 客户端小插件</b></h3>

<h3 align="center">在左侧原生工作区上方增加独立、可折叠的「聊天」区，只集中展示<b>聊天模式</b>会话；同时保留原生工作区的重命名、置顶、归档、删除、Fork、拖拽排序、工作区管理等高级入口，并提供一个跨模式的全局搜索入口。</h3>

<p align="center">
  <a href="https://github.com/deepseek-ai/deepseek-harness"><img alt="powered by dsh" src="https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&amp;logo=deepseek&amp;logoColor=white"></a>
  <a href="LICENSE"><img alt="License: AGPL-3.0-only" src="https://img.shields.io/badge/License-AGPL--3.0--only-blue.svg"></a>
  <a href="LICENSE-MITNC-1.0"><img alt="License: MITNC-1.0" src="https://img.shields.io/badge/License-MITNC--1.0-red.svg"></a>
</p>

## 功能

### 聊天模式分区

- 识别内置的「聊天模式」会话并将其摘出来单独展示，其他预设（标准、Cordis 等）以及无法识别的会话留在原生工作区中。聊天会话不会在下方重复出现。
- 聊天区沿用Deep Seek Harness原生行为：自动隐藏已归档会话和非当前的空白草稿；当前空白聊天草稿置顶，其次按置顶顺序，再按更新时间倒序。运行中的会话在前置插槽中显示蓝点；当前主视图对应的行高亮（子会话回溯到最近的普通祖先）。
- 标题右侧的 `+` 新建聊天会话按钮，默认新建聊天模式；最上方的原生「新会话」按钮保持 DeepSeek Harness 原生行为。
- **可折叠**：点击「聊天」标题（带折叠箭头，支持键盘操作）可收起聊天区会话，再次点击即可展开；折叠只隐藏聊天区的会话列表和搜索结果，不隐藏整个侧边栏，也不影响下方原生工作区。按钮通过 `aria-expanded` / `aria-controls` 暴露状态。
- 折叠偏好只保存在本机浏览器 `localStorage` 的 `dsh-chat-sidebar:chat-collapsed` 键中，刷新或重新打开后恢复；存储不可用时仍可在当前页面内正常折叠，不报错。折叠时点击聊天区搜索或新建聊天会自动展开并继续操作。

### 原生工作区功能完整保留

- 原生「工作区」标题栏、视图选项、添加工作区按钮，以及工作区/未分组列表、空态和加载状态。
- 保留原生重命名、置顶、归档、删除、Fork、拖拽排序、工作区新建/重命名/删除/目录选择等入口。
- 传给原生组件的会话视图只过滤掉聊天根会话及其派生的 `subagent` / `side` 行；工作区、置顶/归档列表、原生 store 和磁盘数据均不改写。
- 原生「工作区」标题栏折叠态只显示「视图选项」和「添加工作区」图标；搜索按钮视觉上隐藏，但仍可通过 `Ctrl/Cmd+K` 等快捷键展开并使用，展开后的输入框、清除按钮和动画保持原生行为。

### 全局搜索入口

- 聊天区标题栏的放大镜按钮（位于「新建聊天」`+` 按钮左侧）是插件提供的统一搜索入口；点击后原位展开为搜索输入框，再次收起时恢复标题与 `+`。
- 本地匹配标题、工作区名、会话 ID（支持空格分词，不区分大小写），覆盖聊天区、工作区和归档会话；同时调用 Harness 的内容搜索。结果按会话合并去重，标明「聊天 / 其他」与「已归档」。
- 兼容 DeepSeek Harness 0.4 的流式内容搜索协议（请求对象 + 异步帧），同时保留旧版 Query/Promise 搜索协议的兼容路径。
- 内容搜索不可用或失败时，仍显示本地匹配结果并提示。
- 点击结果打开会话后收起搜索；归档会话不直接打开，而是提示。`Esc`、清除按钮以及“查询为空时点击外部”都会清空并收起；查询非空时点击外部保持展开。
- 结果最多展示 40 条，还有更多时提示缩小关键词。

## 安装与启用

### 从 GitHub Release 的发布包安装

GitHub Releases 中的 `dsh-chat-sidebar-<版本>.tgz` 是 DeepSeek Harness 插件页可以直接安装的发布包，已经包含全部运行文件，不需要克隆仓库或构建。

1. 打开 [Releases](https://github.com/EvenLRs/dsh-chat-sidebar/releases) 页面，下载最新版本的 `dsh-chat-sidebar-<版本>.tgz`，或复制该资产的下载链接。
   - 当前版本的直链：`https://github.com/EvenLRs/dsh-chat-sidebar/releases/download/v0.2.6/dsh-chat-sidebar-0.2.6.tgz`
   - 通用格式：`https://github.com/EvenLRs/dsh-chat-sidebar/releases/download/v<版本>/dsh-chat-sidebar-<版本>.tgz`
2. 在 DeepSeek Harness 左侧栏点击 **插件**，再点击右上角 **添加插件**。
3. 在 **包名或地址** 中粘贴上面的 `.tgz` 下载链接，然后点击 **安装**。
   - 也可以先把 `.tgz` 下载到本机，再填入文件的绝对路径，例如 `D:\Downloads\dsh-chat-sidebar-0.2.6.tgz`。DSH 根据 `.tgz` 后缀识别 tarball。
   - 请使用 Release 中的 `.tgz` 发布包；`.zip` 不是插件页的安装格式，GitHub Releases 页面地址本身也不是 tarball，不能直接填入，请填具体 `.tgz` 资产的下载链接。
4. 等待界面显示安装完成，然后点击 **立即启用**。如果直接关闭了对话框，请在 **插件 → 已安装插件** 中打开本插件的组合包开关。
5. 启用后，左侧工作区上方会出现「聊天」区。启用了 HMR 的 profile 会立即重组并生效；如果界面提示需要重启，重启 DeepSeek Harness 即可。

如果当前版本还没有对应的 GitHub Release，请使用下面的 GitHub 仓库安装方式，或在本地运行打包脚本后使用生成的 `.tgz`。

### 在 DeepSeek Harness 中从 GitHub 仓库安装

开始前，请确认：

- 使用的 DeepSeek Harness 带有「插件」管理页（v0.2.6 在 DeepSeek Harness `0.4.0-rc.1` 上实测；v0.2.4 曾在 `0.3.0-rc.4` 上实测）。
- 电脑可以访问 GitHub，并且 `git` 与 `pnpm` 可在终端中运行。DSH 通过 Git 拉取仓库；npm「安装源」只影响注册表内的包，不能代替 GitHub 访问。

1. 在 DeepSeek Harness 左侧栏点击 **插件**。
2. 点击右上角 **添加插件**（也可以展开它旁边的箭头，再选择 **安装第三方插件**）。
3. 在 **包名或地址** 中填入仓库地址 `https://github.com/EvenLRs/dsh-chat-sidebar`，然后点击 **安装**。
   - 本插件通过 GitHub 仓库分发，没有发布到 npm；这里请填完整的仓库地址，不要只填包名 `@local/dsh-chat-sidebar`。
   - 安装过程中可以展开 **查看安装详情** 查看 DSH 的输出。
4. 等待界面显示插件安装完成，然后点击 **立即启用**。DSH 会启用组合包 `@local/dsh-chat-sidebar` 并关闭安装对话框。
   - 如果直接关闭了对话框，插件会保持「已安装但未启用」。此时在 **插件 → 已安装插件** 中找到本插件，开启它的组合包开关即可。
5. 启用后，左侧工作区上方会出现「聊天」区。启用了 HMR 的 profile 会立即重组并生效；如果界面提示需要重启，重启 DeepSeek Harness 即可。

### 从 GitHub 安装时的排错

- **无法访问 GitHub / 连接 GitHub 超时**：DSH 会在安装前通过 `git ls-remote` 检查仓库。请确认本机能访问 GitHub（必要时配置系统或 Git 代理）后重试。界面中的「改用国内镜像」只切换 npm 安装源，不会代理 GitHub 仓库。
- **提示已安装**：当前 profile 中已有同名组合包 `@local/dsh-chat-sidebar`。如果之前通过本地目录或开发链接安装过，请先在插件页卸载旧副本，再按上面的 GitHub 地址安装。
- **安装成功但侧边栏没有变化**：确认本插件的组合包开关已开启、没有「未运行」或加载错误，并检查是否需要在提示后重启 DeepSeek Harness。

## 打包发布包

发布包由仓库内的 [scripts/pack-release.mjs](scripts/pack-release.mjs) 生成。脚本先检查 `package.json#files` 白名单是否覆盖了清单中的入口（`dsh.bundle.patch`、`exports` 中的主入口、客户端入口和图标），再调用 `pnpm pack` 生成 npm/pnpm 兼容的发布包及 SHA-256 校验文件。需要 Node.js 和 `pnpm`，不需要安装任何 npm 依赖。

```sh
pnpm run pack
# 等价于
node scripts/pack-release.mjs
```

默认产物：

- `dist/dsh-chat-sidebar-<版本>.tgz`：可直接安装到 DeepSeek Harness 的发布包，压缩包根目录为 `package/`，只包含 `package.json` 和 `package.json#files` 中列出的运行文件、许可证与 README。
- `dist/dsh-chat-sidebar-<版本>.tgz.sha256`：SHA-256 校验文件，可用 `sha256sum -c` 校验。

可以用 `node scripts/pack-release.mjs --out-dir <目录>` 指定输出目录；`dist/` 和 `*.tgz` 已被 `.gitignore` 忽略，不会误提交发布产物。

### 通过 GitHub Actions 发布

[`.github/workflows/release.yml`](.github/workflows/release.yml) 会在推送与 `package.json#version` 一致的 `v*` 标签（例如 `v0.2.6`）时自动运行检查、测试和打包，然后创建或更新对应的 GitHub Release，并把 `.tgz` 与 `.sha256` 作为 Release 附件上传。之后就可以按上面的「从 GitHub Release 的发布包安装」直接安装。

在 GitHub 的 Actions 页面手动运行 `Package DSH plugin` 工作流，也会构建同样的发布包并上传为工作流 artifact；手动运行不会创建 Release。打包脚本与测试也可以通过下面的命令在本地执行：

```sh
pnpm test
pnpm run check
```

## 文件结构

```text
dsh-chat-sidebar/
├─ client.js              # 全部客户端逻辑：原生组件包装、可折叠聊天区、全局搜索、样式
├─ index.js               # 空宿主插件（inject = []、apply() {}）
├─ package.json           # bundle/客户端入口、版本与脚本
├─ cordis.patch.yml       # profile 内的插件入口
├─ icon.svg               # 插件列表图标
├─ LICENSE                # GNU AGPL v3.0 全文
├─ LICENSE-MITNC-1.0      # MIT + NO CLAUDE License 1.0 全文
└─ README.md              # 本文件：功能与使用说明
```

源码仓库中另有以下开发文件，均不随发布包分发：

- `CHANGELOG.md`：版本变更与真实界面验证记录。
- `COMPATIBILITY.md`：依赖的扩展面、降级策略、已知边界与升级 DSH 后的真实 UI 检查清单。
- `scripts/pack-release.mjs`：发布包打包脚本。
- `tests/plugin.test.cjs`：无需依赖的契约与模型测试（20 项，包含折叠状态、持久化与自动展开回归）。
- `tests/pack-release.test.cjs`：发布包内容、校验和与白名单校验的测试（2 项）。
- `.github/workflows/release.yml`：标签发布与手动打包的 GitHub Actions 工作流。

## 许可

本项目采用**同时应用模式**（两份许可证同时适用，SPDX 表达式为 `AGPL-3.0-only AND LicenseRef-MITNC-1.0`）。同一份代码同时受以下两份许可证约束；使用、复制、修改或分发时，必须同时遵守两份许可证的全部条款：

- **[AGPL-3.0-only](LICENSE)**：GNU Affero 通用公共许可证 v3.0，全文见 `LICENSE`。
- **[MITNC-1.0](LICENSE-MITNC-1.0)**：MIT + NO CLAUDE License 1.0，全文见 `LICENSE-MITNC-1.0`。该许可证基于 MIT 风格条款，但排除 Anthropic, PBC 及其关联方、代表其行事的个人，以及由其拥有、运营或控制的爬虫、模型、产品或自动化系统。许可证原文与说明见 [the-shop/mitnc](https://github.com/the-shop/mitnc)。
