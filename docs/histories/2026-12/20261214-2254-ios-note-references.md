## [2026-12-14 22:54] | iOS 显示并打开正文中的文稿引用

### 执行环境

Codex · GPT-6 · Codex Desktop，Xcode 和 iPhone Duo 模拟器。

### 用户诉求

> 修复 iOS 中手动插入到正文的其他文稿无法显示的问题。

### 改动与取舍

- 同步副本原先把 `note-reference` 当成占位文字。现在从当前资料库的可见记录中解析标题和图标，按正文中各块的原始顺序显示。只读取目标的摘要，不递归展开目标正文，也不自动在页尾添加子文稿集合。
- 点按整行由原生端校验引用块和目标，再沿用已有的保存和打开流程。锁定阅读时也能跳转。目标已删除或属于其他资料库时保留原始标题并提示不可用。
- 阅读和跳转不改写引用。编辑相邻段落只提交变更的 Markdown 块。图片间距测试使用当前排版的段距，消除过期的 20 pt 固定值。
- 根据两端的实际图形留白，文稿引用行左侧增加 3 pt 内边距，保持箭头和点击区域不动。

### 验证

- Duo 模拟器用合成文稿检查了折叠外屏竖屏、左横屏、右横屏，展开内屏正竖屏、倒竖屏、左横屏、右横屏。七种姿态均能显示文稿标题、图标和跳转箭头。[七种姿态截图](../../generated/verification/mobile-documents/duo-note-references.jpg)
- 文稿渲染与交互、集合、图标、移动、搜索和排版共 46 项模拟器测试通过，覆盖正常和锁定阅读、目标改名与删除、跨资料库同名 ID 隔离及相邻编辑。
- 调整后重新核对上述七种姿态。在外屏竖屏截图中，多数 Emoji 左侧留白为 4–6 pt，右侧箭头留白约 5 pt。旋转时 WebKit 的 `innerWidth` 曾短暂落后于实际布局。改为对比同一根元素的 `scrollWidth` 和 `clientWidth`，七种姿态均无横向溢出。
- 真机签名构建和安装成功，未在真机打开私人文稿。

### 关键文件

- `apps/ios/Sources/CloudReplica.swift`、`Library.swift`、`ManuscriptCollection.swift`
- `apps/ios/Sources/ManuscriptPreview.swift`、`ManuscriptEditor.swift`、`NomiMobileApp.swift`
- `apps/ios/Reader/reader.jsx`、`attachment.css` 和 `apps/ios/Tests/InteractiveManuscriptTests.swift`
- `apps/ios/README.md`、`docs/UIUX_REFERENCE.md`
