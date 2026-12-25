## [2026-12-15 21:55] 正文首行退格优先删除空行

### 执行环境

Codex（GPT-6），macOS / Electron。

### 用户诉求

> 正文首行是空白 H1 时退格，光标跳到文稿标题，空行没有删除。

### 改动与原因

正文起点的标题跳转先于空行处理，且只对普通段落执行删除。现在退格优先删除开头的空段或空标题，光标停在后文起点。没有其他内容时保留普通输入段。首行有内容时仍可退格回到文稿标题。独立空块删除前核对当前 Markdown，兼容空标题的标记，并根据相邻块实际位置设置焦点。

### 主要文件

- `packages/ui/src/writing/RichMarkdownEditor.tsx`、`packages/ui/src/pages/Notes.tsx`
- `scripts/check-notes-enter-format.mjs`、`scripts/check-empty-boundaries.mjs`
- `docs/UIUX_REFERENCE.md`、`docs/design-docs/notes-authoring.md`

### 验证

修改前用例复现空白 H1 未删除。修复后隐藏窗口验证 H1 至 H3、普通空段、独立空块、唯一输入段、非空标题、焦点和撤销重做。类型检查、构建、格式、后台脚本、开发版身份、换行格式、内嵌块边界、输入法和拖选回归通过。确认保存后仅后台重启开发版。
