# iOS 文稿内预览附件

用户希望把桌面附件预览带到 iOS，在文稿里直接阅读跟随主题的 CSV 和其他文件。先在[排版工作台](../../design-docs/typography/attachment-preview.html)对照同一份文稿的 macOS、iOS 原卡片与方案，用户确认后实施。详见[执行计划](../../exec-plans/completed/20261230-ios-attachment-previews.md)。

## 变更

- 在 `apps/ios/Reader/attachmentSection.jsx` 和 `attachmentPreview.css` 接入桌面文件识别、表格取样、通用文件阅读器与按页显示。预览跟随系统主题，保留文件自身的页面配色。轻点放大，长按通过 `ManuscriptDock.swift` 切换预览、卡片、行内或打开原件。锁定文稿长按直接打开原件。7z、未知类型和预览失败保留卡片。
- `InlineAttachment.swift` 与 `ManuscriptPreview.swift` 根据当前文稿和块校验附件身份，验证原件大小与摘要后分段传输，PDF 由 PDFKit 按页绘制。限制并发、回收不可见预览并取消过期请求。原生端保留文件路径和凭据。使用系统查看器打开原件，保留共享。
- `NomiMobileApp.swift`、`MobileCloud.swift` 与 `ManuscriptEditor.swift` 衔接草稿、本机和同步文稿。显示偏好只在本机按资料库、文稿和块记录，不改附件、包格式和同步协议。
- 更新了 [iOS 说明](../../../apps/ios/README.md)、[附件设计](../../design-docs/attachment-previews.md)、块工具、DESIGN、UIUX_REFERENCE 与工作台。保留旧样稿，补充实际规格和模拟器截图。

## 验证

- 离线阅读器构建和 iOS Debug 构建通过。共享的 assetPreview、previewProvider、tableSample 共 19 项测试通过。独立 WKWebView 加载离线阅读器和模拟桥接，检查 CSV、TSV、TXT、Markdown、代码、JSON、GeoJSON、DOCX、XLSX、PPTX、EPUB 和 ZIP 样稿。
- Duo 模拟器 18 项测试通过。覆盖 `InlineAttachmentTests.swift` 与 `InteractiveManuscriptTests.swift` 中的横滑、显示偏好重开、全屏返回、锁定、PDF、无效摘要、损坏 CSV、代码不执行、取消加载、静音 WAV 时长与初始暂停、释放媒体地址，以及附件导入、相邻段落、引用和原生块工具回归。
- 逐一验证折叠外屏竖向、左横、右横，展开内屏正向、倒置、左转、右转，以及左右分屏。均使用模拟器 WKWebView 视口，覆盖深浅色。截图见[外屏深色](../../generated/verification/mobile-documents/duo-attachment-cover.png)与[内屏浅色](../../generated/verification/mobile-documents/duo-attachment-inner.png)。
- 工作台在 390 和 1512 px 宽各核对 11 组样稿与 9 个视口组合，并检查放大、视图切换和回退。运行 typography 的 sync.mjs 并通过 --check。
- 已覆盖安装 Duo 真机开发版并回查 1.3.2（50）。未逐姿态手动操作真机，云库用合成同步数据与文件加载器验证，未连接真实账户。未遍历音视频编码或实测真机播放。
