## 2026-12-27 15:59 | 正文标题折叠

### 执行环境

Codex（GPT-6），macOS，隐藏 Electron 窗口与隔离文稿。

### 用户诉求

给 H1～H3 标题加上与列表一致的折叠交互，未悬停时隐藏箭头。

### 实现与取舍

- 有章节内容的正文标题复用列表首行定位、提示和三角动效。收起到下一个同级或更高标题，支持跨正文块、独立内容块与子章节。并排栏内的标题只控制本栏。文稿名称不参与。
- 本机折叠位置与列表共用存储和编辑位置映射。段落可见性通过 ProseMirror 装饰控制，整行内容在文稿层隐藏。保持正文原文、版本、历史、同步和本机 MCP / CLI 行为。
- 目录保留全部标题，滚动定位只计算可见标题。目录跳转和查找展开目标的祖先。收起时将章节内的光标移回标题。回车实测发现新段落会被收起，输入回到标题，已在结构更新后展开新光标所在章节并补回归。

### 主要文件

- `packages/ui/src/writing/writingFolds.ts`（原 `listFolding.ts`）、`headingFolds.ts`、`RichBlockFrame.tsx`、`RichMarkdownEditor.tsx`、`WritingOutline.tsx`、`findInNote.ts`、`useBlockSelection.ts`、`writing.css`、`code.css` 和 `packages/ui/src/pages/Notes.tsx`。
- `scripts/check-note-collections.mjs` 和 `scripts/fixtures/` 下的 `heading-folds.cjs`、`list-folds.cjs`、`fold-mouse.cjs`。同步文稿实现与 UIUX 参考。

### 验证

- 标题折叠、列表折叠和查找专项通过。覆盖三级标题、空章节、跨编辑区的文稿引用、光标、嵌套状态、目录、查找、保存重开、原文与版本、回车续写。核对浅色宽窗和深色窄窗。并排栏、图片和附件未逐项做独立折叠截图。
- `pnpm smoke:notes`、写作模块 160 项单测、`pnpm check`、`pnpm build`、后台脚本与开发版身份检查通过。已正常退出并后台重启当前开发版。
