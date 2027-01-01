# nomi

Nomi / 知己是个人一站式工作台，覆盖学习、笔记、信息 hub、知识、健康和财富管理，并可扩展到家庭成员。这个仓库采用 Agent-first 协作方式。

`AGENTS.md` 故意保持简短，只负责做导航，不负责塞满所有规则。仓库内的 `docs/` 才是本地知识的正式来源。

如果一次代码或流程变更会让某份文档过期，就在同一轮任务里顺手把它改掉。

## 每轮开始先读

- `docs/REPO_COLLAB_GUIDE.md`：仓库级协作、提交、文档同步与测试约定。
- `docs/ARCHITECTURE.md`：仓库整体结构和预期边界。
- `docs/design-docs/core-beliefs.md`：Agent-first 的工作原则和这个模板的设计出发点。

## 代码改完前要读

- `docs/HISTORY_GUIDE.md`：什么时候记 history、怎么命名、怎么脱敏。
- `docs/QUALITY_SCORE.md`：当前质量分层和主要短板。

## 按任务需要选读

- `docs/PLANS_GUIDE.md`：什么时候要写 execution plan，怎么维护。
- `docs/product-specs/personal-workbench.md`：当前产品定位、领域边界和阶段范围。
- [DIL 资料库](docs/dil/README.md) 记录交互块的目标语言。发现新用法时补脱敏样例、覆盖清单与验证结果。
- `docs/design-docs/generative-interactive-content.md`：交互块（统一产品名称）、GenUI、交互学习、平台中立 DSL 与原生 renderer 的当前架构修订。
- `docs/design-docs/notes-infinite-canvas.md`：当前笔记 / 无限画布方向、DSL、跨端和手写架构提案。
- `docs/design-docs/nomi-package-format.md`：`.nomi` 目录文件包的当前格式、AI 编辑规则、迁移、共享引用和打开边界；长期设计见相邻 `nomi-document-package.md`。
- `docs/DESKTOP_RELEASE.md`：桌面 DMG、Sparkle、签名公证与 GitHub Actions 发布。
- `docs/DESKTOP.md`：Electron 工作台、本地数据、ChatGPT 登录与迁入边界。
- `docs/PRODUCT_SENSE.md`：产品价值、取舍方式和优先级判断。
- `docs/RELIABILITY.md`：运行稳定性、观测性和上线前的基本要求。
- `docs/SECURITY.md`：认证、数据处理、外部集成等安全默认约束。
- `docs/SUPPLY_CHAIN_SECURITY.md`：依赖、SBOM、制品 provenance 和仓库级供应链安全约束。
- `docs/CICD.md`：仓库的 CI/CD 骨架以及后续如何接入真实项目。
- `docs/DEPLOYMENT.md`：独立个人同步服务、Compose、显式迁移与配对备份 / 恢复；旧 amoylab 仅保留档案。
- `docs/IOS_TESTFLIGHT_RELEASE.md`：iOS TestFlight 手动发布、Apple signing、App Store Connect 和本机 secret 存放流程。
- `docs/FRONTEND.md`：如果仓库包含前端界面，这里记录对应规范。
- `docs/UIUX_REFERENCE.md`：如果改动用户可见界面、动效、底部导航、timeline、上传 sheet 或设计 token，先读这里的 UIUX 标准和参考入口。
- `CONTRIBUTING.md`：提 PR 前后的默认检查项和协作要求。
- `docs/releases/README.md`：如何维护面向用户的发布记录。
- `docs/references/README.md`：沉淀到仓库里的外部参考资料。

## 工作规则

- 全仓库的通用操作图标统一使用 [OpenAI Apps SDK UI 图标库](docs/design-docs/desktop-design.md#workspace-icons)。新增或调整界面时，先按操作含义和实际图形核对图库，同一操作在各处复用同一图标。桌面和 Web 从 [共享图标入口](packages/ui/src/components/icons.ts) 引用，补充图标后运行 `node scripts/sync-openai-icons.mjs`。有对应图标时禁止改用 Lucide、手绘或仿制 SVG。仅在图库缺少对应图形时保留专用图标并注明原因。品牌标志、用户素材和系统原生控件保持原样。
- 任何 UI/UX 调整都先查看[排版工作台](docs/design-docs/typography/index.html)和 [DESIGN](docs/DESIGN.md)。在工作台用同一份样稿展示各受影响平台的现状与提案，说明差异，等用户明确确认方案后再修改产品。工作台尚未覆盖的场景先补对照，提案不得覆盖现行基线。
- UI/UX 实施并验证后，在同一轮把实际生效的最新规格、样稿和平台差异更新到工作台及对应设计文档，按 [DESIGN 的同步说明](docs/DESIGN.md#文稿阅读与排版)刷新并核对快照，在 history 记录变更与验证结果。多会话共用工作台时先核对现有改动，保留其他方案和草稿。
- 桌面自动化和开发版重启默认留在后台，使用隐藏窗口和 Chromium 输入模拟，不抢占键盘焦点。启动与验收方式见[桌面后台验收](docs/DESKTOP.md#桌面后台验收)。
- 修改 Duo 界面或交互时，同一功能在折叠外屏的三个方向和展开内屏的四个方向一起调整，优先共用实现。逐一验证七种姿态，在变更记录中注明验证结果和任何未覆盖的姿态。
- iOS 改动验证通过后，默认将开发版覆盖安装到 Duo 真机并回查版本，无需另行确认。用户明确要求跳过时除外。无法安装时说明原因。
- 优先选择小而清晰、对仓库和 Agent 都友好的抽象。
- prompt、规则、架构约束尽量都版本化落在仓库里。
- 复杂任务不要只靠聊天上下文，应该落 execution plan。
- 完成的代码变更要记到 `docs/histories/`。
- 用户提到 server 发版时，先检查新的个人同步服务部署说明；旧家庭 server 自动部署与 `server-v*` 流程已退役，不自动操作旧 amoylab 服务。
- 旧 iOS / TestFlight 工程已退役；当前 SwiftUI 文稿客户端与模拟器验证见 `apps/ios/README.md`，历史发布说明不作为现行操作指令。
