## [2026-12-29 22:00] 从外部拖入图片时直接并排

### 用户诉求

从文件夹拖入新图片时希望直接放在已有图片或其他内容块左右。用户确认一张或多张都可并排，按文件顺序插入，保留原有批量自动排版。

### 改动与原因

- 拖动经过文稿时，Chromium 已提供文件项类型，文件对象要到松手时才能读取。原来的左右判定只接受文稿内拖动。桌面与 Web 现在用类型和数量预览落点，在松手后沿用附件导入和文稿保存事务。若读入期间文稿版本已变，取消分栏插入。
- 纯图片行沿用等分宽度与分隔线，每图至少 10%。放不下整批时改为横线，按每行至多四张另起行。与正文并排复用已有段落分割和分栏顺序，追加文件顺序和文稿顺序保持一致。画布与交互块的内部操作区仍由各自处理。
- [排版工作台](../../design-docs/typography/index.html#image-external)对照单图、正文与多图场景。Duo 不变。未增加存储字段或 MCP、CLI 操作。已有 import_asset 可导入附件，get_note 可读回顺序与布局，鼠标命中和分栏由编辑器处理。

### 验证

- 隐藏 Electron 通过 Chromium 文件拖动事件从临时目录导入 JPEG。修复前右沿只显示横线。修复后 `NOMI_CHECK_IMAGES=1 NOMI_EXTERNAL_IMAGES=1 node scripts/check-notes.mjs` 验证左右竖线、多图顺序、前后段落保留、已有分栏追加、撤销重做、重开、六张自动分行和超限回退。未手动操作 Finder。
- 图片移出和列表图片回归通过。两个相关测试文件共 25 个单测通过。类型、构建、后台窗口和开发包检查通过。已刷新并核对工作台，单独检出暂存内容复测快照、外部导入和内部拖放。
- 开发版正常退出并于 22:06 后台重启，已确认新进程与资料库校验完成。未操作正式版。

### 相关文件

- `packages/ui/src/pages/Notes.tsx`、`packages/ui/src/writing/blockOperations.ts` 及其测试、`scripts/check-note-images.mjs`
- `docs/design-docs/typography/`、`docs/DESIGN.md`、`docs/UIUX_REFERENCE.md`、`docs/design-docs/notes-authoring.md`、`docs/releases/feature-release-notes.md`
