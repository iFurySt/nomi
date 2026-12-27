## [2026-12-27 23:02] | Task: 修复单击选中图片后删除键无效

### 🤖 Execution Context

- **Agent ID**: Codex
- **Base Model**: GPT-6
- **Runtime**: macOS / Electron

### 📥 User Query

> 在 macOS 文稿里单击选中图片后，按删除键应移除这张图片。

### 🛠 Changes Overview

- 图片按钮在选中状态接收 Backspace 和 Delete，复用文稿块菜单的移除操作。删除后焦点回到文稿区，不滚动页面。
- 仅读取当前文稿的最新块顺序，移除选中的一处引用，可撤销。与本机 MCP 的 `remove_blocks` 语义一致，无需新增接口。
- 隐藏窗口测试先复现删除无效，再验证两种删除键、相邻图片保留、撤销后原顺序、重复按键、输入法组字和图注退格。图片工具专项回归、类型检查、后台脚本检查、构建和开发包验证均通过，已在后台重启开发版。

### 🧠 Design Intent (Why)

单击选图时焦点在图片按钮，原有整块选区键盘处理只在文稿区持有焦点时工作。将删除处理限制在已选中的图片按钮内，避免干扰文字输入、裁剪和大图预览。

### 📁 Files Modified

- `packages/ui/src/canvas/AssetContent.tsx`
- `packages/ui/src/pages/Notes.tsx`
- `packages/ui/src/writing/ImageToolbar.tsx`
- `scripts/check-empty-boundaries.mjs`
- `docs/UIUX_REFERENCE.md`
- `docs/design-docs/notes-authoring.md`
