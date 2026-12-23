## [2026-12-23 21:04] | 折叠代码块时隐藏换行与行号按钮

### 执行环境

Codex（GPT-6），macOS / Electron。

### 用户诉求与改动

代码收起后无需调整正文布局。packages/ui/src/writing/CodeToolbar.tsx 仅在展开时渲染自动换行、显示行号和配套分隔线。折叠时保留语言选择和复制。同步 docs/design-docs/notes-authoring.md。

### 验证

scripts/check-notes-code-block.mjs 在隐藏窗口检查折叠悬停时的按钮与分隔线，并确认展开后两项开关状态保留。代码块专项、构建、开发版身份检查通过，已后台重启开发版。
