## 2026-12-27 22:10 | 按文稿记住目录固定状态

Codex · GPT-6 · macOS / Electron

用户希望在 Mac 上固定或取消固定目录时，只影响当前文稿。

- `packages/ui/src/pages/Notes.tsx` 将 profile、资料库 ID 和文稿 ID 传给 `packages/ui/src/writing/WritingOutline.tsx`。桌面和 Web 共用这组标识来保存本机偏好，切换文稿时一并重置悬停和动画状态。
- 旧全局开关无法确定对应哪篇文稿，未设置时默认不固定。取消固定仅删除本篇记录。偏好不进入文稿包、同步或本机 MCP。
- `scripts/fixtures/outline.tsx` 和 `scripts/check-outline.mjs` 增加双文稿切换、忽略旧开关及重载回归。同步更新 `docs/DESKTOP.md` 与 `docs/design-docs/notes-authoring.md`。

通过 `pnpm check`、`pnpm build`、`node scripts/check-desktop-dev.mjs` 和连续三次 `node scripts/check-outline.mjs`。另起隐藏 Electron 进程重开同一隔离测试资料，确认第一篇未固定、第二篇已固定，再切回第一篇仍未固定。已正常退出并后台重启 Nomi(Dev)，未操作正式版。
