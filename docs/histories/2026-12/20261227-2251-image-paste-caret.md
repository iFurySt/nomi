## [2026-12-27 22:51] | Task: 修正文稿粘贴截图时多留一行的问题

### 🤖 Execution Context

- **Agent ID**: Codex
- **Base Model**: GPT-6
- **Runtime**: macOS / Electron

### 📥 User Query

> 在 macOS 文稿里粘贴截图时，让图片落在光标所在行。

### 🛠 Changes Overview

- 桌面端剪贴板图片按插入点处理空段落、空标题、纯空白行、段内换行和简单列表项边界，保留相邻的其他空行和文字。
- 图片挂载后把光标移到最后一张图片之后。等待图片读取时用户已改动选区或切换焦点，则不主动移焦。
- 通过类型检查、写作模块 501 项测试、隐藏窗口空行与图片回归、后台脚本检查、桌面构建及开发包检查。排版工作台快照核对通过，无排版参数变更。已在后台重新启动开发版。

### 🧠 Design Intent (Why)

段内换行符和仍然聚焦的临时输入行都可能在图片前多占一行。只消耗插入点的换行并让光标跟随图片，避免用缩减间距的方式影响其他文稿。

### 📁 Files Modified

- `packages/ui/src/pages/Notes.tsx`
- `packages/ui/src/writing/blockOperations.ts`
- `packages/ui/src/writing/blockOperations.test.ts`
- `scripts/check-empty-boundaries.mjs`
- `docs/design-docs/notes-authoring.md`
- `docs/UIUX_REFERENCE.md`
