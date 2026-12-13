## [2026-12-13 22:52] 调淡文稿属性的空值提示

### 执行环境

Codex（GPT-6），macOS / Electron。

### 用户诉求

> 让 Empty 半透明一点，避免抢过字段名和正文。

### 改动与原因

桌面文稿标题下的属性栏原先用同一档灰色显示折叠状态的字段名和空值。文本、单选和多选的空值提示现在统一使用 60% 不透明度。字段名、已填值和按钮背景保持原样。系统指定对比度偏好时保留原有显示。

### 验证

通过 `NOMI_CHECK_NOTE_PROPERTIES=1 node scripts/check-notes.mjs`，检查浅色折叠和深色展开时三种空值提示的透明度，并复核浅色截图。构建和开发包检查通过，已在后台正常重启开发版。

### 相关文件

- `packages/ui/src/writing/NoteProperties.tsx`
- `packages/ui/src/writing/note-properties.css`
- `scripts/check-notes.mjs`
