## [2026-12-23 20:34] | 桌面文稿滚动时保留操作栏

### 执行环境

Codex（GPT-6），macOS / Electron。

### 用户诉求

向下滚动文稿时，电脑上的顶部和左侧操作栏应保持可用，自动收起仅用于 iOS。

### 改动与原因

- 从 `packages/ui/src/pages/Notes.tsx` 移除滚动监听入口，删除 `packages/ui/src/writing/useReadingControls.ts` 和 `packages/ui/src/writing/writing.css` 中相关淡出规则。桌面和 Web 共用此视图，iOS 的独立逻辑保持不变。
- 更新 `docs/UIUX_REFERENCE.md` 和 `scripts/check-notes-navigation.mjs`，覆盖下滚超过原阈值及回滚时顶部操作区、左侧搜索按钮的可见性与指针事件。

### 验证

隐藏窗口导航测试在修复前下滚 58px 时失败，修复后通过，正文位置和宽度符合预期。pnpm build 与开发版身份检查通过，已正常退出并后台重启开发版。
