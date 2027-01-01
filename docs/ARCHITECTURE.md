# 架构总览

Nomi / 知己是个人一站式工作台，覆盖学习、笔记、信息 hub、知识、健康与财富管理，并可扩展到家庭成员。总体产品范围见 [个人工作台规格](product-specs/personal-workbench.md)。当前产品以 Electron 文稿 / 画布工作台为起点，独立个人同步后端 v1 已实现、完成隔离验证并部署至 amoylab；旧家庭资料 beta 已退役。

## 桌面 0.1.0 边界

桌面主窗口为 Canvas / 文稿与设置，macOS 另有选中翻译浮窗（默认 ⌥D）；`apps/cli` 提供本机文稿命令，金融 UI / Data IPC / Go 服务已删除。文稿写入由 Electron host / `.nomi` 包承担，不需要独立常驻进程。未来云端备份 / 同步应使用版本化 IPC 和显式权限，不恢复旧金融服务。ChatGPT 登录 / provider 保留，Codex CLI 不随桌面分发。正式包和 Sparkle 原生桥见 [桌面发布](DESKTOP_RELEASE.md)。

## 代码结构

- `apps/desktop/`：Electron main、sandboxed preload 与本地工作台入口。
- `apps/ios/`：SwiftUI 移动文稿客户端，Duo 自适应目录、本机文稿包和个人同步 v1；见 [移动文稿](../apps/ios/README.md)。
- `apps/web/`：Vite / React renderer，也可提供本地浏览器预览。
- `packages/ui/`：共享界面、桌面外壳、导航、主题、设置与页面。
- `packages/core/`：与 UI / host 无关的领域契约，以及DIL 解析、校验、求值与状态动作。
- `packages/interactive-native/`：独立 Foundation / Swift 参考解释器与同源 conformance，不是已接入的移动端 renderer。
- `packages/platform/`：浏览器存储及 allowlisted host 能力适配。
- `packages/host/`：Node-only 的文稿包、目录事务、凭据与 ChatGPT OAuth 适配；不进入 renderer bundle。
- `apps/cli/`：本机文稿命令与桌面连接，正式版 `nomi` 和开发版 `nomi-dev` 分开安装。见 [CLI 命令手册](../apps/cli/README.md)。
- `apps/mcp/`：本机 stdio MCP 适配器，复用桌面文稿会话与领域操作；39 个文稿、集合、内容块与画布工具，显式开启，见 [本机 MCP](design-docs/local-mcp.md)。
- `apps/sync-server/`：独立 Go 个人同步后端；不依赖旧家庭服务。

## 桌面运行拓扑

`apps/desktop` / `apps/web` 组合共享 UI；UI 依赖 core 和 platform，core 不依赖 React / Electron。renderer 无 Node 或任意 filesystem 权限；Electron top-frame IPC 只允许声明过的方法。

Node host 管理 `.nomi` 包、原件、目录切换、保存事务和 ChatGPT 注册 / 会话。桌面不启动 Go 数据服务，不携带 SQLite 研究库或 Codex CLI；可显式开启本机文稿 MCP，适配器随桌面构建携带。主导航只有 Canvas 和文稿，Settings 保留目录、外观、键盘快捷键、翻译语言、ChatGPT 连接和 Sparkle 更新。macOS 选中翻译由独立 BaseWindow 与受限 preload 承载。原生模块负责选区读取和本地语言识别，翻译复用 ChatGPT 会话及账号模型目录，使用单独的推理偏好，不创建文稿窗口。交互学习通过文稿 / 画布内容块提供。正式发布见 `docs/DESKTOP_RELEASE.md`，运行与数据路径见 `docs/DESKTOP.md`。

## 个人同步与跨端边界

2026-11-15 的 [个人文稿云同步 v1](design-docs/cloud-sync.md) 收敛了同步范围：桌面登录后自动连接个人资料库，未登录时使用本地文稿；正文 / DSL / 画布与同步版本存 PostgreSQL，附件以引用关联 ObjectStore，开发先使用服务器持久 disk。按 block 乐观并发检查，同块冲突保留双方；首版不采用 CRDT / Node 协作房间、Redis 或实时多人编辑。上传调度与有界历史规则以该文档为准，[开发计划](exec-plans/completed/20261115-personal-cloud-sync.md) 按内核、附件、桌面、恢复和试用推进。独立后端、原件传输、桌面可选同步、分组冲突、有界历史 / 恢复与配对灾备均已通过本机隔离验证；后端已部署 amoylab，桌面同步已随 0.4.0 于 2026-11-16 发布。运行边界见 [同步实现](design-docs/cloud-sync-runtime.md)。

笔记与无限画布以平台中立 DSL / 语义模型为契约：Note / Block 表达长文、图片、文件、手写及 InteractiveBlock，Placement 独立表达空间展示。交互块包含状态、类型化计算、组件视图与动作；Electron 可先用 React / TypeScript，未来 SwiftUI / UIKit、Compose renderer 可独立实现，不要求移动端必须运行 WebView 或 JavaScript。DSL 快照、协作历史、个人学习状态有明确边界，不设两份可相互覆盖的主状态。

交互 IR、React 温度探索器、本机独立进度与 Swift 计算参考已实现，见 [运行时说明](design-docs/interactive-learning-runtime.md)。新增 Document / Note / Block / Placement / Connector 本地内核和画布编辑器，支持基础 shape、对齐吸附与摆放端点绑定，桌面结构与附件原件在可配置目录内以 `.nomi` 文件包保存（Markdown / GenUI 源、原件及 children 子包），完整工作区投影用于恢复；浏览器使用 IndexedDB；桌面文稿层级与实际文件夹双向联动，camera / study state 单独保存，见 [画布实现](design-docs/canvas-workspace-runtime.md)。个人同步 v1 已接入，移动文稿支持 Markdown 块编辑、交互块和内嵌画布。iOS 阅读器复用 portable 程序运行时，以及桌面的画布场景、图形与连线预览组件。正文与画布内的图片共用原生加载器，从当前云库读取并校验长度和摘要后缓存。笔迹与对外 DSL 包规范仍待开发，不能混同金融 SQLite 或家庭 workspace。推荐的存储、鉴权、同步房间和手写实验见 [整体设计](design-docs/notes-infinite-canvas.md)；文档语法与往返约束见 [DSL 草案](design-docs/notes-canvas-dsl.md)。GenUI、OpenUI 复用评估、跨语言测试与温度探索器的实施顺序以 [交互内容修订](design-docs/generative-interactive-content.md) 为准。

2026-11-09 的 [交互块 v2 提案](design-docs/interactive-content-v2.md) 明确同一 DSL 共享状态、计算和交互语义，各平台分别适配布局、控件与动效。portable draft-2 已实现文本输入、数据表格、纯计算、语义图形与流式节点预览；Web 扩展及安全回退仍在设计中；HTML / JS、anime.js / Three.js 隔离执行尚未实现，不改变当前禁止执行生成代码的边界。

2026-11-15 的 [HTML 交互块隔离提案](design-docs/html-interactive-isolation.md) 建议保留 DSL，增加可选离线 Web 程序，分别由 Electron 专用容器、iOS WKWebView 和 Android WebView 承载。HTML 不要求转译为 DSL，也不承诺原生控件或像素完全一致；各端须独立通过权限、外联、停止恢复与无损回退验收后才能启用，当前没有新增执行能力。

### 交互块的目标语言

2027-01-01 起交互块只接受 [DIL](dil/README.md)。桌面与 iOS 复用同一套解析、求值和组件，工作区同步保留 `program.source`，文件包保存原文 `.dil`。旧 portable JSON 随原文稿保留，既不运行也不自动转换。读取文稿只校验结构，单个交互块在显示时判断兼容性。上文 portable 和独立 Swift 参考实现均为历史记录。详见[运行时边界](dil/runtime.md)。

## 个人同步后端

旧家庭资料 Go server、iOS beta、Swift macOS 客户端和 amoylab 自动部署入口于 2026-11-15 按用户要求退出当前代码树。历史说明仅作追溯，不是当前运行拓扑；此次不删除远端服务或生产数据。

独立后端位于 `apps/sync-server`，按 [云同步设计](design-docs/cloud-sync.md) 实施，使用新数据库与设备会话。正文 / DSL / 画布和版本存 PostgreSQL，原件通过 ObjectStore（开发为持久 disk）存储。桌面不开同步无需登录；详见 [执行计划](exec-plans/completed/20261115-personal-cloud-sync.md)。

### 文稿写作视图

[只读分享](design-docs/readonly-share.md)由桌面通过个人同步服务管理。Go 服务内嵌独立的 [React 阅读入口](../packages/ui/src/reader/index.tsx)。官网允许[桌面签名发布的静态资源](DEPLOYMENT.md#分享网页自动更新)覆盖内嵌版本。页面入口和数据访问继续由 Go 提供。它与桌面共用 Markdown、交互、画布、附件预览和排版组件，不加载工作区或本机桥。按链接创建时的范围返回单篇最新同步内容，全格式链接可读画布、交互定义和附件原件。授权与文稿内容分开存储，删除文稿时同时撤销。

[多渠道发布](design-docs/article-publishing.md)通过独立的桌面 IPC 从已保存文稿生成快照。Node host 直连 Substack 和 GitHub 上的 Jekyll 博客，按资料库和文稿保存本机尝试记录。公众号通过私有 worker 消息复用登录会话，由个人服务的[发布模块](../apps/sync-server/README.md#publishing)投递。`internal/syncserver` 统一鉴权，`internal/publishing` 管理渠道发现、版本去重和 PostgreSQL 回执，`internal/publishing/wechat` 负责微信令牌、图片、草稿和提交。后续渠道按平台新建子包，由服务启动入口注册。服务端回执与本机记录按尝试 ID 合并。发布不依赖 Ripple 或 CLI。

Canvas 上方的「文稿」复用同一 CanvasDocument / Note / Block 与平台存储（桌面文件目录 / 浏览器 IndexedDB），富文本只是 Markdown 的编辑投影，交互仍通过严格 DSL 与现有 renderer 执行。文稿提供富文本写作、内容块、可双击编辑的内嵌 Canvas、粘贴自适应、折叠目录、文稿作为父节点的子页导航与可调宽侧栏。内嵌画布使用独立场景和同一个 CanvasWorkspace，事务回到父文稿会话，正文按内容范围自适应预览；不与全局 board 混写。macOS 正文、CLI 和 MCP 共用单篇阅读导出。core 规划文件清单，host 生成文稿和 ZIP，桌面端提供原件、字体、图片转换、隔离打印和系统保存。原有 Markdown / .nomi 交换契约独立保留。详见 [文稿实现](design-docs/notes-authoring.md)。

### Canvas AI 生成

Canvas AI 入口复用 ChatGPT 订阅 provider，固定 host 提示生成受限新增 DSL，完整命令逐条校验后在画布临时层流式显示，最终整包校验后原子插入并支持撤销；Canvas 模式不读取现有内容。文稿 AI 在显式调用时携带标题、选区及前后各 1500 字符，使用独立提示词生成原生交互块与简短说明，实验拒绝静态图替代交互，明确请求架构图时用有界 Diagram 节点 / 边表达关系；右侧聊天栏支持多轮对话、原文旁输入批注和引用列表，携带最近成功结果继续调整，仅原子替换本会话生成且未被手动修改的块组。不读取其他文稿、附件或执行生成代码。能力边界与验证见 [画布 AI 生成](design-docs/canvas-ai-generation.md)。

### 本机文稿 MCP

CLI 与 MCP 共用版本化领域操作，命令行与 stdio 适配器经私有 loopback 桥接现有编辑会话，修改共用桌面 `.nomi` 保存事务。普通编辑可撤销，图片压缩与桌面手动替换一致，无法撤销。全库版本、快照身份与幂等键防止覆盖用户后续输入；回收站与 Agent 修改记录按资料库持久保存。属性、集合、画布、图片处理、导入导出等 39 个工具及边界见 [本机 MCP](design-docs/local-mcp.md)。不接入家庭 server，不执行任意生成代码。
