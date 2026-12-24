## 2026-12-24 23:15 | 平滑文稿待办的勾线

Codex · GPT-6 · macOS / Electron

用户反馈文稿待办框内的勾线有锯齿。用温度示例复现了原生勾线的方形端点和尖角。

- 在 `packages/ui/src/writing/writing.css` 中为富文本和导入原文预览的选中态共用圆头、圆角 SVG 蒙版。保留 14px 尺寸、原生输入和未选中外观。同步更新[文稿说明](../../design-docs/notes-authoring.md)。
- 在 `scripts/check-notes.mjs` 中检查两种视图勾选后的尺寸、矢量蒙版与前景背景色差异。完整 `pnpm smoke:notes` 和 `NOMI_CHECK_PROTECTED_TASKS=1 pnpm smoke:notes` 通过，覆盖勾选、重开和取消。
- 隐藏窗口复核浅色和深色下 80%、100%、125%、400% 的截图。模拟打印与强制颜色模式，确认恢复原生外观。`pnpm build` 和开发包检查通过，已正常退出并在后台重启 Nomi(Dev)。
