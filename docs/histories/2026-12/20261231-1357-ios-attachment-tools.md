# iOS 附件全屏、代码工具与画布

用户要求一起完成附件预览 P0 和 P1，尽量复用 macOS 组件，PDF 保留原生。在[工作台](../../design-docs/typography/attachment-tools.html)补充同稿对照并获确认后实施。保留[初版样稿](../../design-docs/typography/attachment-preview.html)。[执行记录](../../exec-plans/completed/20261231-ios-attachment-tools.md)和[设计说明](../../design-docs/attachment-previews.md)随实现更新。

## 改动

- 从桌面 Attachment 提取共用的 AttachmentIcon 与配色。iOS 离线阅读器直接使用 PreviewSkeleton、MarkdownCodeBlock 的行号、换行、CodeCopy 和原生剪贴板通道。读取或解析失败保留卡片重试，7z 和未知类型可选行内。加载过快时不闪现骨架。
- 在 attachmentSection.jsx、attachmentPreview.css、ManuscriptDock、ManuscriptEditor 和 InlineAttachment 接入居中全屏、关闭、原文切换、打开原件和直接共享。ManuscriptAttachment 复用校验与临时文件生命周期，系统分享结束后释放副本。PDF 按页绘制和原生 PDFKit 查看路径不变。
- CanvasScenePreview 默认继续屏蔽静态缩略图的交互。canvasSection.jsx 只为画布中的文件开放触控，排除正文选块工具。ManuscriptPreview 按当前画布核对已摆放的文件、已摆放文稿内的文件及其摘要。没有改动文稿包、同步协议和 MCP 操作。在线链接与 7z 解压未纳入本次范围。

## 验证

- pnpm check、pnpm build、桌面开发版身份检查、隐藏窗口 CSV / TSV 预览与重开检查通过。共享附件识别、加载和表格取样共 19 项单测通过。只在后台重启本工作区开发版。
- iOS 真机 Debug 构建、模拟器 build-for-testing 均通过。开发版使用构建参数 54，未修改工程发版设置。已覆盖安装 Duo 并回查 1.3.2（54）。
- 取出安装包的离线阅读器，在无窗口 Chromium 中逐一设置折叠外屏竖向、左横、右横，展开内屏正向、倒置、左转、右转，以及左右分屏。九种视口均通过全屏边界、行号、换行、原文、复制和共享消息、关闭、卡片重试与行内切换、画布直接文件和文稿内文件的触控命中检查。截图见[全屏代码](../../generated/verification/mobile-documents/reader-tools-code.png)、[画布文件](../../generated/verification/mobile-documents/reader-tools-canvas.png)。脚本桥接使用合成数据，未接入真实账户。
- 独立 macOS WKWebView 复查 12 种文件样稿，检查复制、原文、共享、关闭消息，发现并修复画布静态容器拦截点击的问题。另用 Swift 单独执行当前画布资源筛选和临时文件逻辑，验证未摆放文件被排除，原件内容一致、摘要不符拒绝写入和临时文件清理。
- 工作台在 390 和 1512 px 窗宽各检查六种场景的两种外观。更新设计、UIUX_REFERENCE、iOS 说明、块工具栏样稿和来源索引，刷新并通过 typography 快照检查。
- 原生回归受阻。临时 Duo 模拟器两次启动均报告系统迁移失败。已清理该临时实例。备用 iOS 26.5 模拟器完成启动，但 CoreSimulator 一直阻塞在启动测试应用，已终止本次测试并将其恢复为关机状态。新增 XCTest 已编译，未取得运行结果。七姿态为离线阅读器视口检查，未在真机逐姿态旋转，也未实际发送文件或端到端检查系统分享面板。
