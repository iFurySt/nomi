# 文稿附件与链接预览

桌面和 Web 的普通文稿与画布共用 [AssetContent](../../packages/ui/src/canvas/AssetContent.tsx)。[PreviewProvider](../../packages/core/src/preview.ts) 用纯函数识别输入，解析与展示分开。文件按 MIME 和后缀分派，链接按协议、精确域名和路径识别。预览不改变块协议，不保存远端响应。导出继续携带原件和原始链接。

桌面和 Web 的链接摘要、文件及 PDF 加载时共用[预览骨架](../../packages/ui/src/canvas/PreviewSkeleton.tsx)。快速读取时只预留位置，超过 100 毫秒才显示占位。代码预览还会显示缩进的行。加载状态由辅助功能播报。

## iOS 文稿内的文件

[同文对照](typography/attachment-preview.html)保留原文件卡片与初版预览。[附件工具与画布](typography/attachment-tools.html)展示当前视图。普通文稿在本机和同步资料库使用同一套预览。触摸操作见 [Duo 规范](../UIUX_REFERENCE.md#duo-文稿操作栏)。不改变图片块、链接、冲突对比阅读器和文稿包格式。

- [离线阅读器](../../apps/ios/Reader/attachmentSection.jsx)复用桌面文件识别、CSV / TSV 取样、通用文件预览、按页加载与表格样式。支持下表中的文本、表格、代码、媒体、Office、EPUB、ZIP 和轨迹。代码复用桌面行号、换行与复制组件，复制走原生剪贴板。媒体用系统支持的解码器，需要手动播放。PDF 只向页面传递当前阅读范围内的页面缩略图，轻点进入 PDFKit 查看原件。7z 和未知类型默认卡片，可切换行内。
- 全屏居中展示，文件名和大小放在底栏。代码、Markdown、JSON 保留打开时的原文状态，可在全屏临时切换。正文选块与全屏均能直接共享校验过的原件副本，系统分享结束后释放临时文件。超过 100 ms 显示桌面加载骨架，加载或解析失败显示分类图标、失败提示和重试。未知类型没有重试按钮。
- [嵌入画布](../../apps/ios/Reader/canvasSection.jsx)在普通文稿阅读器中复用正文文件预览。原生端仅允许已摆放的文件块和已摆放文稿所引用的文件块，按当前画布、内部块标识及摘要验证，复用资料库原件加载器。画布缩放与连线不变，只有文件预览开放触控，不会向外层文稿发送删除或插段。没有文件加载器时保留原文件名。
- [原生通道](../../apps/ios/Sources/InlineAttachment.swift)按当前主框架、文稿块及摘要复核请求，复用本机或云库加载器，读取后再检查长度和 SHA-256。单个原件最多 20 MiB，先验证完整原件，再分段送入阅读器。正文仅加载距视口 360 px 以内的预览，最多两条并行请求，每次最多 512 KiB 原始文件数据或一张 PDF 页面。离开范围时释放预览，播放中的媒体除外。切换文稿时取消旧请求，原件路径和凭据留在原生端。
- 阅读器允许本地生成的图片数据和媒体 Blob，禁用外部资源。附件内的 Markdown 链接不跳转，表格、代码和待办均为只读。仅在本机按资料库、文稿和块记录卡片或行内偏好。全屏阅读和切换原文不写回附件。锁定文稿时，长按文件可直接打开原件。预览失败时可通过卡片访问原件，原件读取失败提供重试。

[Duo 外屏深色](../generated/verification/mobile-documents/duo-attachment-cover.png)与[内屏浅色](../generated/verification/mobile-documents/duo-attachment-inner.png)为同一份 CSV 在 iOS 模拟器中使用两种正文宽度的阅读器截图。新版本的[全屏代码](../generated/verification/mobile-documents/reader-tools-code.png)和[画布表格](../generated/verification/mobile-documents/reader-tools-canvas.png)取自开发版离线阅读器，在 Chromium 中用合成文件与模拟原生通道核对布局。

## 文件

文稿与画布的文件块共用三种显示方式。悬停或用键盘聚焦时，浮动工具栏提供全屏、下载原件和视图切换。偏好按文稿、块和附件保存在当前设备，切换视图不写入文稿。原有图片块沿用大图和图片工具栏。

- 行内视图在独立块里只显示类型图标和文件名。
- 卡片显示名称、类型和大小。可预览的文件可点卡片或眼睛临时全屏阅读，关闭后回到原视图。
- 预览视图只显示内容。音频、视频直接使用播放控件。浮栏提供全屏和下载，悬停下载按钮可确认文件名。代码、Markdown 和 JSON 的原文切换也在浮栏中。无法预览时默认回到卡片，仍可切换行内视图。

文件与图片共用 [PreviewLightbox](../../packages/ui/src/canvas/PreviewLightbox.tsx)。文件居中显示，底部浮栏显示文件名、大小、可用的原文切换和下载操作，窄窗隐藏大小。点击内容可选择文字或操作播放器，点击周围空白、右上角关闭按钮或按 Esc 返回原视图。

| 附件 | 默认视图 | 操作与边界 |
| --- | --- | --- |
| PNG、JPEG、GIF、WebP、SVG | 图片 | 原有图片块可打开大图。SVG 在图片环境显示 |
| PDF | 本机 PDF.js | 按宽度适配，纵向连续滚动。只绘制视口附近的页，离开后释放画布。无查找、页码控件和 OCR |
| CSV、TSV | 只读表格 | 固定首行，宽表可横向滚动，下载保留原始字节 |
| TXT、LOG | 纯文本 | 读取 UTF-8 或带 BOM 的 UTF-16 |
| Markdown、JSON | 安全排版、可展开树 | 切换原文。Markdown 不主动加载外部图片 |
| JS、TS、Python、SQL、YAML、XML 等 | 代码与行号 | 复用代码工具栏，支持复制和原文。语言未注册或文本较长时无高亮 |
| WAV、MP3、M4A、MOV、MP4、WebM 等 | 手动播放 | 支持取决于系统与浏览器解码器 |
| XLSX | 按名称切换只读工作表 | 最多 100 张表，每张 100 行、32 列。显示单元格缓存、文本或公式源码，不计算公式 |
| DOCX、PPTX、EPUB | 连续阅读 | DOCX、EPUB 提取标题与段落。PPTX 按页保留基本布局、文本框及单张内嵌 PNG 或 JPEG。分组、图表等复杂内容回退为可提取的文字与首图，不播放动画。最多 500 页或章节，每页 500 段 |
| ZIP、7z | 目录 | 最多显示 100 条。7z 仅 macOS 桌面，使用系统 tar 的列表操作，临时原件在操作结束后移除 |
| GeoJSON、GPX、KML | 本地坐标轨迹 | 线段、经纬度、点数，不加载地图瓦片。最多 1 MiB 和 10,000 点 |
| 其他文件或预览失败 | 通用文件卡片 | 文件名、类型、大小和原件下载。原件缺失或长度、摘要校验失败时显示错误并禁止下载 |

原件上限为 20 MiB。普通文本预览上限为 256 KiB。ZIP 中央目录最多 4096 项，Office 和 EPUB 按需解压单个部件，单项最多 3 MiB。XML 禁用外部实体。文稿可以直接拖入本地文件。

CSV 和 TSV 读取前 1 MiB，最多显示 100 行（含首行）、32 列和每格 2048 个 UTF-16 代码单元。保留前导零、引号、分隔符和字段内换行，首行固定。超限时提示截断，不展示在读取边界被截断的记录。空文件、无完整记录、无法解码或引号未闭合时回退到文件卡片。

![CSV 只读预览](../generated/verification/notes/csv-preview.png)

## 链接

链接预览加载成功后只显示播放器、文档、图片或网页摘要，浮栏保留打开原链接的入口。失败时显示原链接与重试按钮。

文稿和画布里的单个 HTTP(S) 地址或带标题的独立 Markdown 链接只占一个块。文稿在顶层空段粘贴网址时显示切换栏，铅笔回到源码编辑，离开编辑区后恢复展示。句子里的普通链接保留文字编辑交互。行内、卡片及 YouTube 预览偏好按本机、文稿库和块标识保存。重新打开文稿时，YouTube 预览恢复为可点击的封面，缺少缓存时显示标题和播放键。恢复预览不发起网络请求。其他在线预览仍需显式点按。

| 来源 | 本地识别与在线操作 |
| --- | --- |
| 通用网页、文章 | 站点卡。桌面可读取公开网页标题和摘要，另点加载封面 |
| 直链图片、PDF | 桌面点按获取后用本地图片或 PDF 阅读器预览 |
| Google Maps、Apple 地图、高德 | 识别可解析的地点、坐标或起终点。带坐标的链接可选择在 OpenStreetMap 查看。原站入口保留，坐标不做跨坐标系校正 |
| YouTube | watch、youtu.be、shorts、live、embed 等地址解析视频 ID 和起播时间。桌面主动切换到预览时按需加载封面，并与播放器站点预建连接。无需等封面即可点击播放。同一窗口内先后播放可复用连接和内存缓存，详见[会话隔离](../SECURITY.md)。官方播放器在原位启动，收到开始播放的信号后淡出封面。播放器页面就绪后也可手动显示，等待 30 秒仍未起播则自动显示，便于处理登录或播放限制。支持全屏，切回卡片或行内视图时停止。Web 显式选择预览时加载官方播放器，恢复时等点击再加载 |
| 哔哩哔哩 | 识别 BV 号时可打开播放器。短链保留原站入口 |
| Spotify、Apple Music、Apple Podcasts | 按需打开第三方播放器。能否播放取决于内容、地区和账号 |
| GitHub 仓库、Gist | 桌面读取公开 API。仓库展示语言和星标。Gist 在代码工具栏中显示首个文件的名称和说明，代码区域可滚动，保留折叠、复制、换行和行号 |
| X、微博 | 站点和账号卡，点击前往原站 |
| Figma、Google Docs、Sheets、Slides | 识别文件链接，打开提供方预览。访问限制仍由提供方决定 |

[文稿引用块](notes-authoring.md#正文文稿引用块2026-11-02)由文稿组件直接处理，只有行内与卡片两种视图。它在 Nomi 内导航，不读取目标正文，不经过外部链接或附件预览。

桌面音视频链接在预览区内使用隔离播放器。地图、设计稿及云文档等交互预览仍使用临时隔离窗口。YouTube 通过 [IFrame 播放器](https://developers.google.com/youtube/player_parameters) 的 start 参数传入秒数，按[客户端标识要求](https://developers.google.com/youtube/terms/required-minimum-functionality)使用应用包标识作为 HTTP Referer。播放器没有主窗口的本地接口。Web 版仅为指定来源提供沙箱框，网页元数据、GitHub API 和远程文件读取保留为原链接。短链接、受限内容和不支持嵌入的站点可直接打开原网页。iOS 的“打开原件”沿用[原生查看器](../../apps/ios/Sources/ManuscriptAttachment.swift)与系统 Quick Look。

## 验证

- 新增 `testEnlargedCodeToolsAcrossDuoViewports`、`testFailedPreviewRetryAndInline` 和 `testCanvasFilesAcrossDuoViewports`，检查全屏操作与尺寸、错误恢复、行内回退、画布触控与未摆放文件拒绝读取。
- Duo 运行 `ManuscriptRenderingTests/testAttachmentAcrossDuoViewports`、`testCorruptAndUnsupportedFilesStayCards`、`testSwitchToCardCancelsAttachmentLoad`、`testAudioPreviewReleasesMediaWhenHidden`、`InteractiveManuscriptTests/testLocalFilePreviewReopenAndExpand` 和 `testFileCardsOpenNativePreviews`，覆盖视图切换、横滑、原件校验、取消加载、音频元数据与资源释放、重开偏好、全屏与锁定文稿。
- `pnpm exec vitest run packages/ui/src/canvas/{previewProvider,tableSample,assetPreview}.test.ts apps/desktop/src/previewNetwork.test.ts` 覆盖识别、原件缓存、归档边界、文本与坐标、链接和网络限制。
- `NOMI_CHECK_TABLE_PREVIEW=1 node scripts/check-notes.mjs` 在隔离文稿里验证选择附件、拖放、三种视图切换、全屏开关、原件一致性、宽表滚动、异常回退和重新加载后的视图偏好。
