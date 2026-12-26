## 2026-12-26 17:11 | 按需管理集合布局

Codex（GPT-6），macOS，隐藏 Electron 窗口与隔离测试库。

### 诉求与实现

用户希望集合只显示需要的布局，并从指定文稿移除看板。

- `packages/core/src/canvas/collection.ts` 只为新集合创建一项布局。普通集合从表格开始，子文稿集合从列表开始。保留已有集合的自定义配置。同步调整 `automation/manuscript.ts` 中的模板。
- `NoteCollection.tsx` 和 `CollectionViewEditor.tsx` 支持从标签右键删除视图，至少保留一个。删除未激活项时保留当前布局。点加号优先推荐还没有的布局，允许多个同类视图。
- 更新桌面说明、UIUX 参考、文稿和本机 MCP 设计说明。指定文稿在仓库外备份后，经本机 CLI 按预期版本更新原块。两次回读确认只有视图列表变化，所有记录及顺序保留。未验证跨设备同步。

### 验证

- `pnpm check`、三组单测共 22 项、`node scripts/check-note-collections.mjs` 和 `NOMI_CHECK_COLLECTION=1 pnpm smoke:notes` 通过。覆盖默认布局、添加、右键移除未选中项、重开、旧视图和内嵌集合宽度。
- `pnpm build`、开发包与后台验收脚本检查通过，仅在后台重启开发版。
- `pnpm smoke:mcp` 和 `pnpm smoke:mcp --cli` 各通过 22 个场景、39 个工具，包括对两种模板初始视图的断言。
