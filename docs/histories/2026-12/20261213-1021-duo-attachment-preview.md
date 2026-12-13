# Duo 正文附件预览

《03 · 图片与附件》里的 TXT 和 PDF 在手机上无法点开。只读核对桌面包和同步元数据后，确认两件原件存在，TXT 可以解码，PDF 有一页。Duo 之前只为图片生成可显示的内容，其他文件退回到占位文字。

- `CloudReplica.swift` 保留同步文件块的原引用。阅读器在 `reader.jsx` 和 `attachment.css` 展示文件名、类型和大小，点按只发块键。原生层按当前文稿查找附件，锁定文稿也能打开。
- `MobileCloud.swift` 和 `CloudAPI.swift` 共用现有的资料库缓存和授权下载流程。单件上限为 20 MiB，预览前校验长度与 SHA-256。文件名取末段，必要时按 MIME 补扩展名。独立的临时副本随预览释放，不把凭据和文件路径交给正文网页。
- 初次核验时系统预览偶有空白。`ManuscriptAttachment.swift` 用可选取、只读的原生文本视图和 PDFKit 展示正文。其他类型使用 Quick Look。文件可共享，下载失败可重试。同步更新 iOS README 和界面规范。

## 验证

- Duo 模拟器[附件卡片七种姿态](../../generated/verification/mobile-documents/duo-attachment-poses.png)逐一截图。外屏浅色正向、左横、右横和内屏深色正向、倒竖、左横、右横均能看全两张卡片。[TXT 与 PDF 预览](../../generated/verification/mobile-documents/duo-attachments.png)的点按、文字与页面内容只在外屏正向用隔离样例核对。
- 隔离桌面端、同步服务与 Duo 模拟器的同步往返通过。`CloudRoundTripTests` 检查带授权的附件读取、生成副本和再次读取。桌面端确认编辑同步后文件块、元数据和原件不变。测试桌面进程另有系统语言及同步消息缺少处理器的日志，未影响本次断言。
- 真机开发包构建和签名校验通过，已覆盖安装到 Duo。没有在真机前台操作私人文稿。其他 Quick Look 格式和系统共享面板未逐项实测。
- 首轮回归遇到 WebKit 布局尚未稳定就读取宽度的情况。测试窗口在读取前成为主窗口并等待有效宽度。最终 `InteractiveManuscriptTests`、`AppLanguageTests` 与 `ManuscriptRenderingTests` 共 48 项全部通过。附件样例覆盖按需载入、只读打开、相邻编辑、内容校验失败、文件名还原和临时文件清理。
