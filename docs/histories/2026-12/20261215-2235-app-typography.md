## [2026-12-15 22:35] 统一桌面工作台的中英文字体

### 执行环境

Codex（GPT-6），macOS / Electron。

### 用户诉求

> 将文稿正文的中英文字体统一应用到整个桌面界面，尤其是顶栏、侧栏和标题。

### 改动与原因

将 Spectral 四种字形移到共享样式入口，西文和数字使用离线 Spectral，中文优先使用苹方。标题、表格、画布和批注控件共用全局字体，移除标题空格的单独度量和通用标题的负字距。保留字号、行高、原生光标度量及代码、公式和表情的专用字体。

### 主要文件

- `packages/ui/src/typography.css`、`packages/ui/src/styles.css`
- `packages/ui/src/writing/writing.css`、`packages/ui/src/writing/note-chat.css`、`packages/ui/src/canvas/canvas.css`
- `scripts/check-notes-navigation.mjs`
- `docs/UIUX_REFERENCE.md`、`docs/design-docs/notes-authoring.md`

### 验证

- 在隔离窗口加载构建后的样式，核对深浅色截图及 Chromium 实际字形。中英文混排使用苹方和 Spectral，行内代码使用 Menlo。
- 新增设置、侧栏、顶栏、文稿标题、正文及搜索框的字体一致性检查。类型检查、构建、后台脚本、开发版身份、搜索和导航、文稿换行及光标、拖选、模拟输入法、翻译、工具提示及 28 种画布图形回归通过。
- 当前工作目录的开发版已正常退出并在后台重启。
