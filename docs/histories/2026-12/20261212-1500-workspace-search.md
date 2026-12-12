## [2026-12-12 15:00] | 改进文稿搜索与 ⌘K 浮窗

### 执行环境

Codex · GPT-6 · macOS 本机工作区

### 用户诉求

让标题精确命中优先，支持轻量全文相关性和基于实际选择的个性化排序，保持 ⌘K 窗口高度稳定。

### 改动与设计

- 在桌面和 Web 的共用入口维护文稿级内存索引，复用未变化的文稿。正文按 BM25 加权，标题和常用结果可快速打开。展示匹配片段并滚动到对应内容，短暂高亮不改动文稿。
- 按资料库在本机聚合访问及查询选择。考虑改选、持续阅读、近期偏好和衰减，限制前缀和普通访问的加权，避免旧偏好长期压住新选择。
- 面板高度上限为 504px。窗口较小时根据可用高度缩小，改变搜索结果只滚动内部列表。

### 涉及文件

- `packages/ui/src/writing/{note-search,note-search.test,search-history,reveal-search,recent-notes}.ts`
- `packages/ui/src/components/Shell.tsx`、`packages/ui/src/pages/Notes.tsx`、`packages/ui/src/styles.css`
- `scripts/check-notes-navigation.mjs`、`docs/UIUX_REFERENCE.md`、[执行计划](../../exec-plans/completed/20261212-workspace-search.md)

### 验证

- `pnpm check`、`pnpm build`、`node scripts/check-desktop-dev.mjs` 通过。使用独立开发实例和临时资料库，保留现有运行实例。
- `pnpm test --exclude "**/.artifacts/**"` 通过 72 个文件、518 项测试。裸跑会额外加载旧构建副本，其中一份缺失测试数据。
- `NOMI_CHECK_SEARCH=1 node scripts/check-notes-navigation.mjs` 验证标题、正文定位和高亮、三次选择及重载后的排序、宽窄窗尺寸。完整导航脚本单独复测通过，过程中曾遇到侧栏滚动条捕获像素断言不稳定。
