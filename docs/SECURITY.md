# 安全默认约束

Nomi 处理个人学习、笔记、信息、知识、健康和财富等资料，并可扩展到家庭成员；真实个人及家庭资料默认按敏感数据对待。现有 server beta 的 household 全共享规则不能直接成为未来个人私有空间的默认授权。

## 桌面与本地 AI

[只读分享](design-docs/readonly-share.md)默认关闭。创建和撤销需要本人会话、当前资料库与用户激活。分享凭证可以转发，数据库明文保存以便作者再次复制，禁止记录完整链接或授权头。访客凭证仅可读单篇投影，不能访问设备接口。旧链接保持原范围。全格式授权必须在创建时明确指定，不能用重复请求扩大。图片按当前引用重新校验并转码，不回传裁剪原图。文件按当前文稿和画布放置关系重新授权，只以附件形式返回原件，保留文件名及内含元数据。图片与附件使用不同的授权键。访客预览文件不执行内嵌脚本，交互仅在本页计算。配对备份不含分享授权。

[文稿发布](design-docs/article-publishing.md)仅接受工作台主框架的指定动作。配置、发送和重发要求用户激活。Substack 会话 Cookie 由 host 从本机明文配置读取，模板创建权限 0600，远端请求不跟随重定向。Git 使用隔离目录和已配置的 SSH 身份。文稿中不能指定渠道地址、凭据和 Git 命令。本机发布记录与可能含原件的重试快照在用户目录单独保存，不随文稿同步。

公众号只向指定个人服务的 HTTPS 入口发送。个人服务复用现有登录鉴权，再核对配置的用户 ID、目标和动作。微信适配器只访问固定平台接口。AppSecret 由容器只读挂载，微信令牌只缓存在进程内，不返回客户端。PostgreSQL 回执随账号注销级联删除，包含版本摘要、时间、动作、尝试关联、错误码和平台回执等元数据。禁止在日志中记录凭据、微信请求 URL、正文或图片。

- Electron 启用 contextIsolation、sandbox，关闭 nodeIntegration；仅 top-frame allowlist 能访问 host。renderer 不接收 OAuth token、密钥或任意文件 / 进程能力。
- 剪贴板仅允许受信任主文档的 `clipboard-sanitized-write`，供用户点击复制表格、代码和链接地址；开发入口与打包文件按完整 URL 校验，子 frame、剪贴板读取及其他浏览器权限仍拒绝。
- 桌面快捷键只允许预定义操作及受限组合键。主进程仅接受工作台主框架的请求，修改和开始录入限快捷键设置页。只有选中翻译注册全局快捷键，录入期间暂停注册，取消或离开时恢复。
- 预加载的翻译页面不读取选区、不发起推理，每次关闭浮窗后销毁该页面。按下选中翻译快捷键（默认 ⌥D）触发一次选区快照。在 Nomi 内排除密码输入，外部使用辅助功能读取前台应用的焦点选区，跳过安全文本框。仅指定应用可使用下述复制回退。翻译窗口有独立 preload 和页面来源校验，只能取本次快照，仅在点击复制后由主进程写入原文或按所选条目写入本次已完成的译文，简评不随译文复制。语言识别在本机异步处理，最多取前 2,048 个 UTF-16 代码单元，不向在线检测服务发送文字。固定浮窗保留当前内容直至关闭或下一次取词。
- 原生模块只在翻译快捷键触发、前台应用标识匹配[取词规则](../apps/desktop/native/selection-copy.h)、AX 无法直接提供文字且未报告安全输入或明确空范围时，才可在焦点检查后触发可用的「复制」菜单。无模拟按键、浏览器脚本、Apple Events、后台划词或新增网页剪贴板权限。屏幕镜像、截图辅助进程及其他未列出的应用不触发复制。
- [焦点校验](../apps/desktop/native/selection-ax.h)优先绑定控件。只有 AXFocusedUIElement 明确返回无值或属性不支持时，名单内除 IDEA 外的应用才允许绑定 AXFocusedWindow。窗口必须为标准窗口，系统未启用安全输入。备份前、复制前和取词后复核前台进程与窗口，出现控件、窗口变化或查询失败时放弃窗口取词。此路径无法判断同一窗口内未公开的控件切换，也不读取窗口正文。
- 原剪贴板含微信等应用写入的带下划线私有格式时，使用 macOS Pasteboard Manager 按原项目顺序、类型名和字节备份与还原，拒绝标记为不可保存、仅发送方可见或需显式请求的格式。私有数据仅用于还原，沿用相同的保密标记、容量和写入次数检查。
- 原剪贴板仅在内存中为还原暂存，限 64 项、总计 16 MiB，保密、临时或无法备份时跳过。只接受一次新写入的纯文本，拒绝已知来源不符、保密、临时及文件地址。Sublime、VS Code 和 IDEA 的额外检查见[桌面说明](DESKTOP.md#macos-选中翻译)。检测到并发写入时不覆盖。并非所有应用都标明写入来源，单次无来源的并发写入不能可靠区分。剪贴板读取和还原不具备原子性，超时、进程退出、焦点变化或写入失败可能使原内容无法恢复，剪贴板管理器也可观察到临时复制。
- 翻译复用当前 ChatGPT 订阅，最多 12,000 个 UTF-16 代码单元，以单条用户消息发送选区或手动提交的原文。原文和目标语言限定在预设列表。自动模式在本机根据识别结果和偏好选定一个目标语言和输出形式，双语体或简评均在同一请求内生成，不上传偏好列表。自定义系统提示词最多 4,000 个 UTF-16 代码单元，保存在本机，随翻译请求发给 ChatGPT，手选语言优先。模型和推理强度按当前账号目录校验。请求不携带文稿上下文、搜索或工具，译文只渲染为纯文本。关闭或编辑即取消请求，Nomi 不记录翻译历史。
- Nomi 使用独立 profile、本地数据目录、OAuth host ID 与注册，不复制 AIFi 登录态或数据。
- ChatGPT 注册 / 会话加密存于本地，文件密钥与密文同目录；目录 0700、文件 0600。同用户文件读取能力仍可解密，不能宣称具有系统 Keychain 等效隔离。
- 保留 PKCE / state / nonce、回调和 JWT 验证、刷新 / 撤销与显式工具审批。Codex 固定版本，运行在专属 cwd 中。
- 本机 CLI 和 MCP 共用桌面文稿权限与连接检查，默认关闭，启动器不保存令牌，命令按正式 / 开发版读取当前私有连接文件；明确只读模式、版本 / 快照冲突与幂等写入。不开远程网络，不接金融、健康、家庭 server 或 provider 凭据。文件导入 / 导出必须指定路径，不能执行代码。完整边界见 [本机 MCP](design-docs/local-mcp.md)。
- Vite 拒绝 secret / ChatGPT / SQLite 及仓库内 `.apple` / `.harness` / `.nomi` 路径；凭据、数据库、临时 profiles 和 smoke artifacts 均不提交。
- 桌面连接与 server 用户会话 / SeedX 机器凭据独立；后续接入家庭资料前先设计明确的共享授权。

## iOS ChatGPT 翻译

- 用户自带 ChatGPT 方案，开发版和正式版隔离存储，仅开发版支持测试资料库。系统认证窗口使用临时会话，随机端口只监听 127.0.0.1，匹配回调主机、路径、state 和客户端。PKCE S256 交换后按固定 OpenAI 公钥集验证 RS256、签发方、受众、有效期、nonce 及返回账号。受众可为字符串或单元素数组，仅接受当前客户端，额外受众或不匹配的授权方会被拒绝。身份令牌不能代替方案授权。
- 授权与 Nomi 同步登录相互独立。令牌仅存本机解锁可访问的独立 Keychain 项，主应用与系统翻译扩展仅共享翻译授权组。刷新和断开在两个进程间串行处理，使用前重新读取授权。断开先清除本机令牌再尝试撤销，保留本机标识与账号注册映射以便重连。网络失败提示在 ChatGPT 设置中核对。退出 Nomi 不自动断开这项设备连接。
- 翻译仅由 iOS 系统翻译命令触发。系统扩展通过独立的「仅限本次」或「始终允许」获得同意，后者记在本机翻译授权中，仅对用户调用系统翻译生效。可从 ChatGPT 菜单撤回，重新授权或断开时清除。单次翻译最多 12,000 个 UTF-16 代码单元。应用直连 OpenAI，禁止跟随 HTTP 重定向，不发文稿上下文、工具或同步凭据。无 Nomi 中转、后台推理、自动改写或译文历史。凭据不进入文稿 WebView，译文以纯文本展示，允许手动复制。系统翻译扩展不将译文回填到来源应用。

## 画布与附件

- Canvas 文档 IR 严格验证版本、ID、引用、数值与预算；旧 revision 不覆盖已保存的新版本。损坏 / 未来文档只报错，保留原始存储。
- IndexedDB 按本机 profile / document 组织；结构与附件原件同事务提交，原件 SHA-256 / 字节数匹配，已存在的 Asset 不允许换内容。
- 位图按受支持的文件头识别并解码。SVG 保留为文件附件，原件经校验后仅用 blob URL 在 `<img>` 中预览；HTML 附件仅供下载；Markdown 不执行原始 HTML，不自动抓取外部图片，公式保留受限 KaTeX。
- CSP 允许本机图片和音视频使用 blob URL，禁用 object。Web 的 frame-src 只允许指定地图、播放器和云文档来源，点击后才创建沙箱框。文件使用明确下载入口，不执行附件代码。
- [在线预览](design-docs/attachment-previews.md)只在用户主动操作后加载。桌面检查主框架和用户激活，独立 HTTPS 请求不继承登录态，只访问默认端口，最多跟随三次重定向，每跳重新检查地址并固定 DNS 结果。拦截内网、环回与链路本地地址。对固定公开服务名兼容代理返回的 198.18.0.0/15 虚拟地址，仍校验 TLS 主机名。响应上限分别为元数据 1 MiB、图片 6 MiB、PDF 20 MiB。只提取元数据文本，不插入网页 HTML。
- 从浏览器拖图到文稿列表时，仅在可信的松手事件中解析单图来源。网页片段留在未挂载的模板内，不执行脚本。无文件的公开 HTTPS 图片复用在线预览通道及其大小和地址限制，校验位图文件头后作为本地原件保存。悬停和重开文稿不请求原网址。
- 桌面音视频播放器使用文稿内的沙箱视图。主进程从链接生成播放器地址，将一次性播放许可与发起窗口和地址绑定，未使用的许可在 10 秒后失效。其他第三方交互预览沿用独立窗口。两者都在独立的临时会话内运行，没有应用 preload 或 Node 权限，禁止弹窗、下载及额外设备权限。只为本次获准的 YouTube 主框架精确地址允许用户触发的全屏，不授予自动全屏。预览服务会获得用户主动加载的目标信息。
- 用户主动切到 YouTube 预览时，桌面仅向固定播放器域名 www.youtube-nocookie.com 预建一条连接。预连接不传视频地址，封面请求另行发起。点播放后才加载播放器。每个文稿窗口可复用一个独立的 YouTube 内存分区，保留网络连接和 HTTP 缓存。播放器销毁后清理 Cookie 和站点存储，清理成功才可复用，仍在使用、清理中或清理失败时使用新的临时分区。窗口销毁时关闭连接并清空该缓存。
- 桌面端在本机的 Cache Storage 中按公开缩略图地址缓存 YouTube 封面，最多 48 张，每张不超过 512 KiB。封面缓存独立于文稿，不同步。恢复预览时不加载远程图片或播放器，缺少缓存时保留播放入口。
- 当前是本机单文档实现，不把本机 profile 键当作服务端权限；共享、同步、完整导出与彻底删除仍待实现。

## 交互 DSL 实验

- `portable.learning/draft-1` 仅允许已知 JSON 组件、纯计算和 Reset；校验版本、引用、树与预算，不执行任意 JS / HTML，不开放 host effects。
- Math 使用 KaTeX `trust:false`、严格错误与展开限制；生成的组件不能访问网络、文件或凭据。
- 定义与学习进度在 localStorage 按本机 profile 分开组织，不宣称为加密或服务端授权；未来文档、实例与家庭共享需单独设计 scope。
- 错误定义保留当前可用内容，损坏进度阻止自动覆盖；Swift reference interpreter 仅处理受信测试样例，尚未接生产导入。

以下为已退役 iOS / server beta 的历史约束，不适用于新个人同步服务。新服务边界以 [云同步设计](design-docs/cloud-sync.md) 为准；不迁入旧家庭账号或资料。

## 身份与授权

- iOS 不持有服务端共享 secret；用户使用邮箱密码登录，密码要求 6–200 位并以 bcrypt hash 保存。
- session token 使用 CSPRNG 生成，只把 SHA-256 hash 存入 Postgres；客户端原 token 存入 iOS Keychain。
- `/v1/*` 在顶层默认鉴权，handler 从服务端 session 取得 `household_id`，不得信任客户端传入 household ID。
- bootstrap code 只能创建全实例第一个 household，并通过 Postgres advisory lock 防并发重复创建。
- owner 生成的家庭邀请为随机、七天过期、一次性 token；只有 owner 可创建。
- TestFlight 审核账号只能由生产运维 CLI 创建到独立演示 household，不得使用真实家庭邀请码；这个能力不暴露 HTTP 接口。
- SeedX daemon 使用独立 Bearer key；该 key 不等同用户 session。

## 数据隔离与存储

- Store 的 people、assets、jobs、knowledge、threads、messages 查询必须带 household scope；跨家庭对象对外表现为 `404`。
- 每个家庭使用独立 workspace cwd，opaque UUID 作为目录名；路径输入必须阻止 `..`、绝对路径和分隔符穿越。
- 上传默认上限 64 MiB；nginx 与 server 都必须限制请求体。
- 原始对象由 `StorageProvider` 保存；当前 `/opt/nomi/data` 只允许 root 与 Nomi 服务账户访问。
- `raw-data/_incoming` 不进入 git；成功归档后才提交稳定 raw-data 和 ai-vault 文件。
- 删除 asset 当前会删除 Postgres projection 和 provider 对象，但已经进入版本化 workspace 的归档仍需独立的受审计删除流程；这是 private beta 的已知限制。

## 凭据

- 生产的数据库 URL、SeedX key、bootstrap code、asset signing key 只放 `/opt/nomi/.env` 或 secret manager。
- Codex auth 只放 amoylab root 的 Codex home，权限必须为 root-only；不得写入镜像、仓库、日志或 history。
- Apple 签名密钥、profile 与 App Store Connect secret 不写仓库。
- Beta App Review 随机登录凭据只保存到权限 `0600` 的生产运维文件和本机 git ignored `.apple/`，不得进入命令参数、日志、文档或 history。
- 外部分享日志、截图或 workspace 前必须另做脱敏副本。

## 受控资料迁移

- 旧知识库只可先同步到 `/opt/nomi/data/imports/` 下的独立 staging；同步不使用 `--delete`，不得改写源仓库。
- `import-legacy-workspace` 只作为容器内运维命令使用，必须用精确 household 名称和显式成员映射；它拒绝 symlink 和覆盖内容不同的目标文件。
- 正式导入前必须备份 Postgres，并确认目标 workspace 状态；命令输出只报告计数，不打印健康资料正文。
- 导入后的 App projection 继续按 session household scope 查询，审核家庭不会获得真实家庭条目。

## AI 边界

- Agent 必须区分原始事实、推断和不确定性，并为个人事实提供 workspace 相对路径引用。
- 不诊断、不处方、不调整药量、不替代急救或医生。
- Agent cwd 只指向一个 household workspace；prompt 不携带 session、密码或服务端 secret。
- 当前使用个人 Codex ChatGPT 登录态只适用于受信任家庭 private beta；扩大用户范围前要切换独立 provider、补同意、成本、保留期和审计策略。

## 当前安全债务

- 还没有登录速率限制、密码重置、邮箱验证、会话设备管理和安全事件审计表。
- 还没有完整的家庭资料导出/彻底删除工作流。
- 还没有 KMS/对象存储加密与备份恢复演练。

## Nomi 网站登录交接（2026-11-15）

桌面密码表单已移除，登录通过系统默认浏览器。网站短期请求采用 S256 proof，主进程保存内存 verifier，App Link 只有固定唤醒路径、无 token。服务端批准和领取分别原子化，5 分钟有效、领取一次后删除；会话仍使用既有 token 哈希和设备撤销机制。网页使用 no-store / no-referrer、CSRF、HTTPS Host-only Secure HttpOnly SameSite cookie 和 nonce CSP，不允许任意 redirect URI。原生应用外部浏览器与 proof 的设计参考 [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252) / [RFC 7636](https://www.rfc-editor.org/rfc/rfc7636)；当前自有轮询交接不是完整 OAuth2 实现。限流仍按直连 peer，代理后的共享配额仅适合当前私有试用。

## 移动账号身份

iOS 的密码只提交给 Nomi HTTPS 端点。Apple 通过系统授权面板取得身份令牌；Google 通过系统浏览器、随机 state 与 S256 PKCE 授权，请求 openid 和 email。Go 使用固定供应商密钥地址验证签名、签发方、受众、有效期及一次性 nonce。五分钟挑战绑定设备、供应商和发起关联的设备会话。优先按 (provider, subject) 恢复账号。首次登录仅接受已验签的 email 与 email_verified，按完整邮箱去首尾空格、转小写后匹配，找不到时创建无密码账号。Google 首次匹配还要求 Gmail 地址或经签名的 Workspace 托管域 hd，以确认当前邮箱归属。Apple 私有中继地址独立匹配。设备钥匙串只保留 Nomi 会话。

网页授权使用单独的 Google Web Client 和归入原 App ID 的 Apple Services ID。固定 HTTPS 回调通过短期、按桌面请求隔离的 Secure/HttpOnly Cookie 验证 state；nonce 和 PKCE 使用独立用途。Google 在服务端交换授权码，Apple 通过 form_post 返回已签名身份。首次登录的邮箱匹配、开户、绑定与批准桌面请求在同一事务中完成。浏览器不持有 Nomi 设备 token。
