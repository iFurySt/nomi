## 2026-12-26 16:50 | 普通集合和按行升级

Codex（GPT-6），macOS，隐藏 Electron 窗口与隔离测试库。

### 诉求与实现

用户希望新建集合默认保存独立记录，需要详细正文时再将一行升级为文稿，并迁移指定的既有集合。

- 核心模型见 `packages/core/src/canvas/collection-records.ts`。列与有序记录随集合块保存，按行 ID 合并互不重叠的改动。升级一次写入子文稿和引用，长文本保留在正文。纯文本输入走局部更新。
- 桌面和 Web 的页面视图、正文集合共用 `NoteCollection`。旧集合继续展示子文稿。普通记录支持列表、表格、看板、换行、链接、编辑、升级和移除。
- 更新本机 MCP、CLI、文稿包导入与 Markdown 导出，以及相关使用说明。旧客户端可读兼容表格，改写后以外部正文为准。此次没有改动移动端交互。
- 指定集合在仓库外单独备份、核对来源和引用。先更新原块，回读匹配后才回收旧副本，复核导出的原生包和新模型读取结果。未验证远端同步。

### 验证

- `pnpm check`、`pnpm test`（688 项）、`pnpm build`、开发包检查与后台脚本检查通过。仅开发版正常退出并后台重启。
- `pnpm smoke:notes`、集合专项、`node scripts/check-note-collections.mjs` 通过。更新宽表测试，在空集合内创建独立列并模拟鼠标移动后拖动。
- `pnpm smoke:mcp` 和 `pnpm smoke:mcp --cli` 各通过 22 个场景、39 个工具。

### 17:06 普通集合的阅读和编辑体验

用户希望参考近期属性栏和侧栏的细节，优化普通集合。桌面和 Web 共用的 `NoteCollection.tsx`、`RecordText.tsx` 与 `collection.css` 改为首列优先分配宽度，长文本预览三行，聚焦后展开原生编辑区。表头加号与行尾操作共用一列，空值提示按需显示。列表将属性排在主文字下方，看板分组保留色点并格式化日期时间。`NotePageView.tsx` 使用设置页开关样式。更新桌面使用说明、界面规范和文稿设计说明。未改动用户资料或移动端。

- `NOMI_CHECK_RECORDS=1 node scripts/check-note-collections.mjs` 以隔离样稿检查混排长文、鼠标点击展开、链接命中、悬停列宽、窄窗渐变和时间分组。回看了浅色、深色、编辑、列表、看板及新建视图截图。
- `node scripts/check-note-collections.mjs`、`NOMI_CHECK_COLLECTION=1 pnpm smoke:notes`、`pnpm check`、`pnpm build`、开发包和后台验收脚本检查通过。开发版已正常退出并在后台重启。
