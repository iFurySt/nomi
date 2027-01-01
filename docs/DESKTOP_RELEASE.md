# Desktop 发布

桌面主入口仅 Canvas / 文稿；设置包含账号、通用、外观、回收站、键盘快捷键、ChatGPT、翻译、云同步、诊断与本机 MCP。不启动或分发旧金融 Go 服务，不携带 Codex CLI；个人同步后端独立部署，未登录可继续本地使用。旧家庭服务和 iOS beta 已退役，不属于桌面发行包。

## 制品与身份

- 版本：根目录和 `apps/desktop/package.json` 保持一致；发布 tag 为 `desktop-vX.Y.Z`。
- 正式 bundle id：`com.ifuryst.nomi`，应用名 Nomi；开发启动器为 `com.ifuryst.nomi.dev`、应用名 `Nomi(Dev)`。开发版独立 userData、默认文稿库与凭据，不注册正式文件关联、不启用 Sparkle，详见 [开发隔离](DESKTOP.md#开发版与正式版隔离)。
- `Nomi-X.Y.Z-mac-arm64.dmg` / `Nomi-X.Y.Z-mac-x64.dmg` 分别适用于 Apple Silicon / Intel，随包有 SHA-256。
- 正式 arm64 打包还会生成 `Nomi-X.Y.Z-reader.zip` 与 `.zip.sig`。网页包来自同一次 `pnpm build` 的访客入口，内含版本标记、脚本、样式、字体和 PDF 资源。它与 DMG 分开放置，无需安装 App 即可阅读。
- DMG 内含独立 `Nomi.app` 和 Applications 快捷入口。renderer、PDF 资源、选中翻译 preload、原生取词和更新模块全部随包，不引用 checkout；`.nomi` 包注册保持一致。
- Developer ID 签名、hardened runtime、Apple 公证及 stapling 后才能公开发布。App 和 DMG 都验证。原生嵌套 helper 必须先于 framework 主二进制签名；Apple 票据服务未就绪 / 网络错误只做有界重试，不跳过票据验证。`--unsigned` 只用于本机检查，不上传正式 Release。

## 本地构建

```sh
pnpm install --frozen-lockfile
pnpm check && pnpm test
pnpm build
# 凭据来自本机受保护环境 / Keychain，不写入命令历史或仓库。
# NOMI_SIGN_IDENTITY: Developer ID Application identity
# NOMI_NOTARY_PROFILE: notarytool Keychain profile
# 或 ASC_KEY_PATH / ASC_KEY_ID / ASC_ISSUER_ID
node scripts/package-desktop.mjs
```

需要 macOS、Xcode Command Line Tools、Node 24 headers（可通过 `NOMI_NODE_HEADERS` 指定）。输出位于 ignored `.artifacts/desktop-release/<arch>/`。默认使用 Sparkle Keychain account `nomi-desktop`；CI 通过 `SPARKLE_PRIVATE_KEY` 标准输入签名，不把私钥放进参数。公钥和下载配置版本化在 `apps/desktop/packaging/config.json`。

## 文稿交互预检

改动文稿交互后，建议在推送发布标签前从候选提交运行以下专项。斜杠菜单读取刚构建的生产页面，图标和表格使用隔离的 Electron 测试窗口。

```sh
pnpm --filter @nomi/web build &&
  NOMI_SLASH_PRODUCTION=1 node scripts/check-notes-slash.mjs &&
  node scripts/check-note-icons.mjs &&
  CI=true NOMI_CHECK_TABLE_DRAG=1 node scripts/check-notes.mjs
```

表格专项在按下鼠标前确认操作柄已移到目标行或列。若滚动或窗口变化导致操作柄消失，测试会重新测量单元格并补发一次鼠标移动。仍未命中时，错误信息会指出操作轴和单元格坐标。拖动、插入线、排序和重开检查照常执行。

## GitHub Actions

`.github/workflows/desktop-release.yml` 由 `desktop-v*` tag 触发，也可选择已存在的 tag 手动运行。macOS arm64 / Intel runner 各自安装锁定依赖、类型检查、单测、构建、隔离桌面及输入法回归，签名 / 公证 DMG，并从独立发行 App 验证 Sparkle 初始化。两个任务成功后才发布版本文件和更新 feeds。Action 固定到 commit SHA；构建 job 只有 contents read，发布 job 才有 write。

两个架构都通过后，工作流将两份 DMG、两份摘要、网页包和网页签名一起上传到版本草稿。**本机补发时也将 arm64 目录下同版网页包与签名一起上传**。核对六个版本资产后再公开。不要将网页包放到 `desktop-updates`。官网[自动验证并切换](DEPLOYMENT.md#分享网页自动更新)，无需再部署同步服务。若涉及分享接口，先发布兼容后端。

Repository secrets：

| 名称 | 内容 |
| --- | --- |
| `DESKTOP_CERTIFICATE_P12` | 指定 Developer ID identity 的 PKCS#12，base64 |
| `DESKTOP_CERTIFICATE_PASSWORD` | PKCS#12 密码 |
| `DESKTOP_ASC_PRIVATE_KEY` | 公证用 ASC API key |
| `DESKTOP_ASC_KEY_ID` / `DESKTOP_ASC_ISSUER_ID` | API key 标识 |
| `DESKTOP_SPARKLE_PRIVATE_KEY` | Sparkle Ed25519 私钥 |

Repository variable `DESKTOP_SIGN_IDENTITY` 指定身份名称。构建只使用临时 Keychain，按固定 SHA-256 检查 Apple Developer ID 中间证书，仅缺失时从 Apple 下载并校验后导入，结束始终删除 Keychain 和临时凭据。IME 回归在 CI 展示测试窗口、关闭后台节流并启用 CDP 焦点模拟，确认编辑器真正获得焦点后才开始组合输入；不依赖固定延迟或后台 requestAnimationFrame。不得在 pull_request 中导入签名 secret。私钥轮换必须先按 Sparkle 官方轮换协议规划已有安装的信任链。

若 Apple 公证返回非结构化错误，可手动运行 `desktop-notary-check.yml`，只读取公证历史以检查现有凭据 / 服务连通性，不打印历史内容；临时密钥权限为 0600，结束立即清理，错误脱敏。

版本化 DMG 发布后不可覆盖；重跑已公开版本应改版本号。`desktop-updates` 是稳定的更新清单 Release，仅其 `appcast-arm64.xml` / `appcast-x64.xml` 可替换。它不设置为 latest，因此 server 的独立 Release 不影响桌面更新地址。更新 feed 最后上传，始终先确保对应 DMG 已公开。

## Sparkle 2

固定 Sparkle 2.10.1 官方压缩包及 SHA-256，保留 framework symlink 和许可。Objective-C++ N-API 桥运行在 Electron main / AppKit 线程，已发布 0.1.0 使用 `SPUStandardUpdaterController`；0.1.1 改用 `SPUUpdater` + 自定义 `SPUUserDriver`，由侧栏与 Settings 呈现状态，下载 / 验签 / 解包 / 安装仍完全交给 Sparkle。

- Nomi 菜单「检查更新…」和 Settings → General → Updates 的检查操作打开独立 AppKit 窗口。检查和下载可取消，再次打开复用当前会话。手动检查有新版时等待用户选择安装、跳过本版或稍后提醒；无更新时用原生提示框显示当前版本。
- 发现新版本后头像上方出现下载按钮，原生偏好按当前安装版本保存 Sparkle 已验证的新版本号。重开先显示已知更新，允许自动检查时立即后台复核。缓存仅用于展示，点击后以当前 Sparkle 会话重新确认版本再下载。安装版本变化或清单已无适用更新时清除缓存。点击开始下载，圆环按已收到字节 / 总字节显示进度。未知大小、解包和安装使用不定进度。
- 仅开启自动检查时，手动点击下载即启动本次完整升级：下载圆环从顶部顺时针填满，解包与保存期间显示旋转进度，随后直接重启安装，不弹出就绪确认。下载中仍可主动取消；取消或失败清除本次自动重启意图，保存 / 退出失败只提供重试，不循环退出。
- 原生阶段与 Settings / 侧栏共享状态；信息型更新、系统不兼容、网络 / 验签失败显示错误。隐藏侧栏的窄屏通过 Settings 操作。
- 自动检查由 Nomi host 统一调度：有已知更新时启动即复核，其他情况在启动 30 秒后检查，之后每 15 分钟检查。窗口重新获得焦点、App 激活或系统休眠恢复时，距上次尝试超过 5 分钟就补查一次。离线期间跳过后台检查，主进程在原有状态轮询中发现网络恢复时立即补查。手动检查和自动补查都重排下一次定时检查，避免焦点、唤醒和联网同时触发重复请求。通用设置显示 Sparkle 的最近检查时间，独立于调度用的尝试时间。
- 手动检查不受时间间隔与自动检查开关限制，并更新最近检查时间。Sparkle 已在检查、下载或等待安装时不启动重叠会话。检查尝试（包括失败）计入时间，避免网络故障触发焦点重试风暴。
- 自动检查开关保存在原生偏好 `NomiAutomaticUpdateChecks`，首次从现有 Sparkle 偏好迁移；Sparkle 内建定时器关闭，避免两套调度。关闭自动检查会暂停启动、定时和唤醒补查。
- 「自动安装更新」是独立的本机偏好，默认关闭。原生新版窗口的勾选项与设置共用偏好，勾选时同时开启自动检查。两个开关均开启时，后台检查发现新版本后静默下载与验签，不请求 Dock 跳动。自动重启前检查所有窗口的输入法组字和待保存队列，等待全部就绪后再执行保存与重启。用户点「安装更新」仅授权当次升级，无需二次确认。
- 网络超时或断线保留已知版本，重试下载会先重新检查清单。
- 应用内公钥验证签名 DMG，清单也签名；不接受 renderer 自定义 feed / URL / 安装路径。
- 下载就绪后和原生最终重启回调各执行一次全窗口保存屏障；保存失败保持暂停，用户可重试，不循环强行安装。正常关闭也有原有保存屏障；Sparkle 等待退出超过 8 秒时恢复重试入口。
- 开发启动器不检查更新。`--smoke` 隔离文稿、账号并跳过 updater；发行包 `--update-smoke` 同样隔离数据，但验证原生 updater 初始化，不下载 / 安装更新。
- 0.1.0 是首版；“检测到无更新”验证不等于真实跨版本替换，后续版本需补一次签名升级、退出保存和重新打开原文稿的完整验收。

参考：[Sparkle programmatic setup](https://sparkle-project.org/documentation/programmatic-setup/)、[发布与签名](https://sparkle-project.org/documentation/publishing/)、[Electron 自动更新边界](https://www.electronjs.org/docs/latest/tutorial/updates)。

## 0.1.0 发布验收

[公开 Release](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.1.0) 已由 [双架构流水线](https://github.com/iFurySt/nomi/actions/runs/41308518487) 发布，源码 tag 固定为 `desktop-v0.1.0`。Apple Silicon / Intel 均通过类型、单测、IME、签名、公证、stapling 和独立 App / Sparkle 初始化验证。

从公开地址重新下载 arm64 DMG，SHA-256、DMG / App 公证票据、Gatekeeper 和 Ed25519 签名验证通过；两个架构的 appcast 签名均已验证。已安装到 Applications 并实际启动，原生 Sparkle 显示“0.1.0 已是最新版本”，[截图](generated/verification/nomi-sparkle-up-to-date-2026-11-01.png)。首次启动需在 macOS 系统提示中允许访问 Documents；未响应授权时文稿读取会等待。

## 自定义更新 UI 回归

```sh
node scripts/check-update-host.mjs
node scripts/check-update-ui.mjs
# macOS；先由 package-desktop 拉取并校验固定版本 Sparkle
node scripts/check-update-driver.mjs
```

Host 回归检查 IPC 主 frame / URL 限制、非法操作、点击下载后自动安装、全窗口保存失败与成功、并发安装去重、取消 / 失败不再自动安装、最终退出保存和手动重试，并使用模拟时钟覆盖启动 30 秒、每 15 分钟检查、5 分钟焦点 / 休眠补查边界、断网恢复与去重、手动绕过时间 / 开关限制、忙碌保护、开发版禁用和退出清理。UI fixture 只使用隔离测试状态，不下载、不安装、不访问真实文稿；检查下载 / 进度 / 取消 / 手动升级 / 后台下载后等待所有窗口保存 / 保存失败重试 / 错误及浅深色、窄屏截图。原生回归执行固定版本框架的 driver 回调契约（包括 AppKit 按钮、进度、跳过和稍后提醒、一次性 reply、信息型更新、无更新原因、退出重试）。这三项不能替代后续真实跨版本签名安装验收。

## 0.1.1 发布验收

[公开 Release](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.1.1) 已由 [双架构流水线](https://github.com/iFurySt/nomi/actions/runs/41315497158) 发布，tag 固定于 `21f6da7`。两个架构通过类型、285 单测、桌面 / IME / 图标 / 更新 UI、原生 driver、签名、公证与独立 App 更新初始化检查。Intel 首次尝试暴露 IME 测试固定延时问题，已改为等待实际持久化和重载恢复，CI 无 EGL 时使用软件渲染；重新构建通过。

公开 arm64 DMG 的 SHA-256、Sparkle Ed25519 签名与 stapled 公证票据在下载后验证通过；两个 appcast 的签名、0.1.1 版本与下载地址均通过。真实已安装 0.1.0 的 Sparkle 窗口确认发现 0.1.1，[截图](generated/verification/nomi-010-detects-011-2026-11-01.png)。保留窗口的 Install Update 入口由用户测试下载 / 重启；该结果证明更新发现，不等同已完成跨版本安装。

本版本修复新增文稿字段导致整库加载失败：已知语义继续校验，附加 JSON 元数据保留，未知版本 / 内容类型仍禁止破坏性写回。0.1.0 需要升级才能读取新增图标；本机新构建已确认文稿恢复，未修改用户正文。

## 0.1.2 发布验收

[公开 Release](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.1.2) 已由 [双架构流水线](https://github.com/iFurySt/nomi/actions/runs/41477619243) 发布，tag 固定于 `c9c8283`。两个架构通过类型、291 单测、桌面 / IME / 导航 / 子文稿集合 / 生产 bundle 斜杠菜单 / 图标 / 更新 UI、原生 driver、签名、公证与独立 App 更新初始化检查。修复旧导航顺序断言，并为无 EGL 的 CI smoke 使用软件渲染；ARM runner 曾因容量不足未获分配，重试失败任务后通过，复用了 Intel 成功制品。

从公开 Release 重新下载的 arm64 / x64 DMG 均通过 SHA-256、Sparkle Ed25519 签名、长度与 stapled 公证票据验证；两个 appcast 的签名、0.1.2 版本和下载地址均通过。挂载 arm64 DMG 后，App 的严格深度签名、公证票据、Gatekeeper 与内嵌版本检查通过。制品校验位于 ignored `.artifacts/desktop-012-verification/`。

本机开发构建的软件渲染桌面 / 更新 UI smoke 已通过。本次发布结束时 Mac 锁屏，真实窗口最终重启验收待解锁；没有替用户执行已安装版本的下载 / 重启升级，不将公开制品及更新清单验证表述为跨版本安装成功。

本版本新增文稿引用块，使用后需要 0.1.2 或更新版本读取；旧版对未知内容类型的保护仍有效，避免降级写回。普通已有文稿无需手动迁移。

## 0.1.3 发布验收

[公开 Release](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.1.3) 已由 [双架构流水线](https://github.com/iFurySt/nomi/actions/runs/41664512193) 发布，tag 固定于 `70395af`。两个架构通过类型、305 单测、既有桌面 / 文稿 / 更新回归，以及新增内嵌画布、AI 生成、ChatGPT 登录专项检查；签名、公证、stapling、原生 driver 与独立 App 更新初始化通过。首次预检发现新增画布后斜杠菜单数量断言过期，修复并验证生产 bundle 后重启尚未发布的版本流程。

从公开地址下载的 arm64 / x64 DMG 均通过长度、SHA-256、Sparkle Ed25519 签名及 stapled 公证票据验证；两个 appcast 的签名、0.1.3 版本与下载地址通过。挂载 arm64 App 后，其严格深度签名、Gatekeeper、公证票据与内嵌版本检查通过。ignored `.artifacts/desktop-013-verification/` 保存本地校验制品。

本机 0.1.3 开发 App 已重新构建、退出重启并在实际窗口确认左侧形状菜单、文稿内画布的 Close / 名称及 Esc 返回。包含内嵌画布的文稿需 0.1.3 或更新版本读取；旧版未知块的保护仍有效。此次验证没有替用户执行已安装版本的自动升级安装。

## 0.2.0 发布验收

[公开 Release](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.2.0) 已由 [双架构流水线](https://github.com/iFurySt/nomi/actions/runs/42336727087) 发布，tag 固定于 `b4d721b`。两个架构通过类型、357 单测、生产构建、桌面 / IME / 文稿 / 内嵌画布 / AI / 登录 / 更新回归，以及新增换行格式和 28 种形状指针矩阵；签名、公证、原生 driver 和独立 App 更新初始化通过。旧聚合 Canvas 脚本仍有 QUALITY_SCORE 记录的隐藏窗口命中时序限制，不列为通过项。

发行预检修正了名称失焦测试中超出窄虚拟屏幕的固定点击坐标，增加 1000px 窗口回归后重新固定未发布的 tag。Intel 的 DMG 制作曾遇到构建机 `Resource busy`，单独重试成功；没有替换已发布版本制品。

从公开地址重新下载 arm64 / x64 DMG，两者的长度、SHA-256、Sparkle Ed25519 签名、公证票据均通过；两个 appcast 的签名、0.2.0 版本与下载地址通过。挂载 arm64 App 后，其严格深度签名、公证票据、Gatekeeper 和内嵌版本检查通过。本地校验制品位于 ignored `.artifacts/desktop-020-verification/`。

本机只重启了隔离的 Nomi(Dev)，实际窗口确认已打开并加载保存内容；未操作正式版、用户 Transformer 文稿或替用户安装升级。公开更新清单验证不等同已完成用户机器上的跨版本安装。

## 0.2.1 发布验收

[公开 Release](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.2.1) 已由 [双架构流水线](https://github.com/iFurySt/nomi/actions/runs/42343928626) 发布，tag 固定于 `b2ee210`。Apple Silicon / Intel 两个架构均通过类型、361 单测、生产构建、既有桌面发布回归和新增代码块专项；签名、公证、stapling、原生 driver 与独立 App 更新初始化通过。

从公开地址重新下载 arm64 / x64 DMG，长度、SHA-256、Sparkle Ed25519 签名与公证票据均验证通过；两个 appcast 的签名、0.2.1 版本及下载地址通过。挂载 arm64 DMG 后，App 的严格深度签名、公证票据、Gatekeeper 与内嵌版本检查通过，随后已卸载验证卷。制品位于 ignored `.artifacts/desktop-021-verification/`。

本版本新增代码块说明、语言搜索切换、自动换行、逻辑行号和折叠。开发版已实际操作并重启确认设置保留；发布验证未启动、替换正式版或执行用户机器上的跨版本更新安装。后续悬停提示组件的开发不属于此 tag。

## 0.3.0 发布验收

[公开 Release](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.3.0) 已由 [双架构流水线](https://github.com/iFurySt/nomi/actions/runs/42350813356) 发布，tag 固定于 `bd4efb6`。Apple Silicon / Intel 均通过类型、368 项单测、生产构建、桌面与文稿回归、28 种形状检查，以及文稿 AI、目录和统一 Tooltip 新增门禁；签名、公证、stapling、原生 driver 与独立 App 更新初始化通过。

发行预检修正了新增 AI 后的斜杠菜单断言、共享 Tooltip 的定位等待与选择器、常驻滚动条和小屏幕下的目录测试，以及原生手势整数坐标下的缩放锚点回归。只重新固定尚未公开的版本 tag，没有覆盖已发布安装包。

从公开 Release 重新下载 arm64 / x64 DMG，长度、SHA-256、Sparkle Ed25519 签名与公证票据均通过；两个 appcast 的签名、0.3.0 版本及下载地址通过。挂载 arm64 DMG 后，App 的严格深度签名、公证票据、Gatekeeper 和内嵌版本检查通过，验证卷已卸载。校验制品位于 ignored `.artifacts/desktop-030-verification/`。

本版本包括文稿上下文 AI、可调整高度的代码块、目录留白、统一提示气泡和内嵌画布交互改进。仅保存、重启并检查隔离的 Nomi(Dev)；未操作正式版或用户正文。文稿 AI 使用隔离模拟流验证，未将其表述为真实在线推理验收；公开更新清单验证也不等同用户机器上的跨版本安装完成。

## 0.3.1 发布验收

[公开 Release](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.3.1) 已由 [双架构流水线](https://github.com/iFurySt/nomi/actions/runs/42359719101) 发布，tag 固定于 `d154896`。Apple Silicon / Intel 均通过类型、378 项单测、生产构建、桌面 / 文稿 / AI / 更新回归，以及签名、公证、stapling、原生 driver 和独立 App 更新初始化检查。

首次预检发现导航测试仍查找已合并到顶部的旧正文面包屑，已更新为共享标题槽位，并补充仅一处面包屑、旧正文栏不存在的断言；隔离 Electron 导航回归通过后重新固定尚未公开的 tag，未覆盖已发布制品。

公开下载的 arm64 / x64 DMG 均通过长度、SHA-256、Sparkle Ed25519 签名及公证票据验证；两个 appcast 的签名、0.3.1 版本和下载地址通过。挂载 arm64 DMG 后，App 的严格深度签名、公证票据、Gatekeeper 和内嵌版本检查通过，验证卷已卸载。校验制品位于 ignored `.artifacts/desktop-031-verification/`。

本版本包含公式源码复制与编辑修复、表格列宽和行列操作、顶部面包屑及轻量保存提示、加载骨架、AI 未连接入口与自动更新调度。此次发布侧会话未启动或替换正式版，公开制品校验不等同用户机器上的跨版本安装完成。

## 0.3.2 发布验收

[公开 Release](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.3.2) 已由 [双架构流水线](https://github.com/iFurySt/nomi/actions/runs/42493331537) 发布，tag 固定于 `a84110d`。Apple Silicon / Intel 均通过类型、382 项单测、生产构建、AI / 更新专项与既有发布门禁，以及签名、公证、stapling 和原生更新 driver 检查。首次预检修正了窄屏 AI 浮层定位断言与共享 Intel runner 文件系统往返测试的时间预算，仅重新固定尚未公开的 tag。

公开下载的 arm64 / x64 DMG 均通过长度、SHA-256、Sparkle Ed25519 签名和公证票据验证；两个 appcast 的签名、0.3.2 版本和地址通过。挂载 arm64 App 后，严格深度签名、公证票据、Gatekeeper 与内嵌版本检查通过，验证卷已卸载。校验制品位于 ignored `.artifacts/desktop-032-verification/`。

本版本包括文稿原生交互块 AI、就地输入与连续调整、一键下载后保存并自动重启更新。新更新交互在安装本版本后生效，从旧版升级仍使用旧版流程。仅重启 Nomi(Dev) 并确认版本和保存内容恢复；公开制品验证不等同用户机器上的跨版本安装。后续浏览器式菜单收敛不属于此 tag。

## 本机 MCP 随包入口

桌面构建额外生成 `apps/desktop/dist/mcp.mjs` 与 `mcp-LICENSES.txt`，打包时随 main / preload 携带。首次正常启动将 `nomi`（开发版 `nomi-dev`）安装到 `~/.local/bin`。CLI 和 mcp 子命令通过 ELECTRON_RUN_AS_NODE 使用随包运行时，旧 Node 配置继续兼容。仅显式启用本机 MCP 后才能访问桌面文稿。Settings → MCP 可复制连接配置，正式 / 开发 profile 分离。发布涉及此入口时运行 `pnpm smoke:mcp` 和 `pnpm smoke:mcp --cli`；详见 [本机 MCP](design-docs/local-mcp.md)。


## 0.3.3 发布验收

[公开 Release](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.3.3) 已由 [双架构流水线](https://github.com/iFurySt/nomi/actions/runs/43252212542) 发布，tag 固定于 `8e71843`。Apple Silicon / Intel 均通过类型、418 项单测、生产构建、既有桌面门禁及新增交互块 v2、复制 / DSL 创作、框选、MCP 与桌面输入专项；签名、公证、stapling、原生 driver 与独立 App 更新初始化检查通过。

预检修复了新增 MCP 后窄屏设置导航溢出，以及框选测试固定落点在窄屏进入文稿侧栏的问题；只更新尚未公开的 tag。另一次 Apple Silicon 排队因 GitHub runner 容量不足被取消，重试后恢复，没有覆盖已发布制品。

从公开地址重新下载 arm64 / x64 DMG，两者的长度、SHA-256、Sparkle Ed25519 签名和公证票据均通过；两个 appcast 的签名、0.3.3 版本和地址通过。挂载 arm64 App 后，严格深度签名、公证票据、Gatekeeper 与内嵌版本检查通过，验证卷已卸载。校验制品位于 ignored `.artifacts/desktop-033-verification/`。

本版本包含紧凑交互学习与标准创作 Skill、交互块复制和 DSL 编辑、正文留白框选与批量操作，以及默认关闭的本机 MCP。开发版已保存后重启并确认文稿恢复；未启动、替换正式版或操作用户文稿，公开制品验证不等同用户机器上的跨版本安装完成。

## 0.4.0 发布验收

[公开 Release](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.4.0) 已于 2026-11-16 由 [双架构流水线](https://github.com/iFurySt/nomi/actions/runs/43726490638) 发布，tag 固定于 `cd14d2f`。Apple Silicon / Intel 均通过类型、452 项单测、应用回归、签名、公证、stapling、原生更新 driver 和独立 App 更新初始化验证。

首轮 Apple 公证因开发者协议未生效返回 HTTP 403。11 月 16 日账户页面已显示最新 Program License Agreement 当日接受，本机只读公证诊断通过后重跑失败任务成功；没有代用户签署协议，也未移动 tag 或覆盖公开版本制品。

从公开地址重新下载的 arm64 / x64 DMG 均通过长度、SHA-256、Sparkle Ed25519 签名及 stapled 公证票据验证；两个 appcast 的签名、0.4.0 版本和地址通过。挂载 arm64 App 后，严格深度签名、公证票据、Gatekeeper 与内嵌版本检查通过，验证卷已卸载。证据位于 ignored `.artifacts/desktop-040-verification/`。

本版本新增可选个人云同步、网页登录与 App 回跳、精简账户菜单和紧凑设置，以及 BPE 分步引导交互。未登录保持本地使用，账号暂为私有分配，手机端尚未推出。开发版此前已重启并确认 0.4.0；发布校验没有启动、替换正式版或执行用户机器上的跨版本安装。

## 0.4.1 发布验收

桌面 0.4.1 于 2026-11-19（台北时间）发布，标签对应 `330c176`。Apple Silicon 和 Intel 均通过 467 项单测、桌面回归、Developer ID 签名、Apple 公证及独立 App 更新初始化检查。[公开 Release](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.4.1) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/44339613587)

从公开地址下载两个 DMG 和对应的 Sparkle 清单，核验了 SHA-256、文件长度、Ed25519 签名、公证票据、版本和下载地址。本机只读挂载 arm64 安装包，App 通过严格签名、Gatekeeper 和内嵌版本检查后卸载验证卷。记录保存在 ignored `.artifacts/desktop-041-verification/`。

## 0.4.2 发布验收

桌面 0.4.2 于 2026-11-28 发布，标签对应 `fc464c7`。两种架构均通过应用回归、Developer ID 签名、Apple 公证和独立应用的更新初始化检查。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.4.2) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/46124887630)

公开的 Apple Silicon 与 Intel 安装包均通过 SHA-256、长度、Sparkle Ed25519 签名和公证票据检查。两份稳定更新清单均通过仓库公钥验签，指向本版本对应架构。只读挂载 Apple Silicon 安装包后，Nomi.app 的版本、应用标识、严格签名、公证票据和 Gatekeeper 均通过，验证卷已卸载。

## 0.4.3 发布验收

桌面 0.4.3 于 2026-11-28 发布，标签对应 `3b4bc34`。此版本支持千篇本地文稿库和正文按块保存。Apple Silicon 与 Intel 均通过 479 项单测、桌面回归、Developer ID 签名、Apple 公证和独立应用的更新初始化检查。Intel 首轮在画布形状回归中超时，同一提交重跑通过，本机复核全部 28 种形状也通过。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.4.3) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/46151720750)

从公开 Release 下载两个安装包和稳定更新清单，核验了各架构的 SHA-256、文件长度、Sparkle Ed25519 签名、公证票据和下载地址。只读挂载 Apple Silicon 安装包后，应用版本、标识、严格签名、公证票据与 Gatekeeper 均通过，验证卷已卸载。

## 0.4.4 发布验收

桌面 0.4.4 于 2026-11-29 发布，标签对应 `db20192`。Apple Silicon 与 Intel 均通过 483 项单测、桌面回归、签名、公证及独立应用更新初始化检查。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.4.4) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/46238106158)

从公开 Release 重新下载两套 DMG 和稳定更新清单，核对版本、下载地址、文件长度、SHA-256、Ed25519 签名和公证票据。只读挂载 Apple Silicon 安装包后，应用版本、标识、严格代码签名和 Gatekeeper 均验证通过。开发版正常保存并重启后可见文稿，正式版由用户自行选择更新时间。

## 0.4.5 发布验收

桌面 0.4.5 于 2026-12-01 发布，标签对应 `8976c5f`。两个架构均通过 485 项单测、桌面回归和独立应用的更新初始化检查。Intel 首轮等待文稿 AI 错误提示时超时，本机专项复测与同一提交的 Intel 重跑均通过。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.4.5) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/46542982391)

从公开渠道下载 Apple Silicon 和 Intel 安装包及两份稳定更新清单，核验了清单签名、版本、下载地址、文件长度、SHA-256、安装包签名与公证票据。只读挂载 Apple Silicon 安装包后核对了应用标识与版本，严格代码签名、Gatekeeper 和应用公证票据均通过，验证卷已卸载。

## 0.4.6 发布验收

桌面 0.4.6 于 2026-12-01 发布，标签对应 `28da255`。Apple Silicon 与 Intel 均通过应用回归、签名公证、原生更新驱动及独立 App 更新初始化检查。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.4.6) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/46591321711)

已重新下载两份公开 DMG 和稳定更新清单，验证版本、地址、长度、SHA-256、Ed25519 签名与 DMG 公证票据。只读挂载的 Apple Silicon App 通过版本、标识、严格签名、Gatekeeper 和公证票据检查。此次验收未在日用正式版上执行安装。

## 0.4.7 发布验收

桌面 0.4.7 于 2026-12-01 发布，对应提交 `2eea3f2`。此版本在登录后自动同步资料库，支持分页接收文稿及按需上传附件原件。Apple Silicon 与 Intel 均通过应用回归、签名、公证及独立 App 更新初始化检查。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.4.7) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/46617303369)

从公开渠道下载的两份 DMG 均通过 SHA-256、长度、Sparkle Ed25519 签名及公证票据校验。两种架构的稳定更新地址均返回签名有效的 0.4.7 清单。只读挂载的 Apple Silicon App 通过版本、标识、严格代码签名、Gatekeeper 及公证票据检查。

## 0.4.8 发布验收

桌面 0.4.8 于 2026-12-01 发布，对应提交 `fb7a139`。用户可在「设置 → 云同步」按需比较冲突版本。两个架构均通过应用回归、签名公证及独立 App 更新初始化检查。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.4.8) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/46678054892)

从公开 Release 下载的两份 DMG 均通过 SHA-256、长度、Ed25519 签名及公证票据校验。稳定更新地址返回了对应架构的签名清单，版本与下载地址正确。只读挂载的 Apple Silicon App 通过版本、应用标识、严格代码签名、Gatekeeper 及公证票据检查。

## 0.4.10 发布验收

桌面 0.4.10 对应提交 `c92f827`。表格行列拖动的半透明预览和插入线在 Apple Silicon 与 Intel 的 Electron 回归中通过，覆盖按下、拖动、松开和重新加载后的顺序。0.4.9 候选在 Apple Silicon 验证阶段停止，公开更新从 0.4.8 直接升至 0.4.10。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.4.10) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/46925760709)

从公开渠道下载两套 DMG 和稳定更新清单，核验版本、下载地址、文件长度、SHA-256、Ed25519 签名和公证票据。只读挂载的 Apple Silicon App 通过版本、标识、严格签名、Gatekeeper 与公证票据检查。

## 0.4.11 发布验收

桌面 0.4.11 于 2026-12-11 发布，对应提交 `8d23d1c`。491 项单元测试通过。Apple Silicon 与 Intel 的 Electron 回归覆盖正文 SVG 预览和导入清单勾选。Apple Silicon 首次运行表格拖动测试超时，同一提交重跑通过。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.4.11) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/48807280354)

从公开渠道下载的两份 DMG 均通过长度、SHA-256、Ed25519 签名和公证票据校验。两个架构的稳定更新地址均返回与已验证签名清单一致的内容，版本与下载地址正确。只读挂载的 Apple Silicon App 通过 Gatekeeper 和公证票据检查。

## 0.4.12 发布验收

桌面 0.4.12 于 2026-12-12 发布，对应提交 `361bddb`。本版包含文稿检索、固定高度的 ⌘K 窗口和原生更新流程。Apple Silicon 与 Intel 均通过应用回归、Developer ID 签名、Apple 公证与独立应用验证。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.4.12) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/48948122661)

重新下载并验证两套 DMG 的长度、SHA-256、Sparkle Ed25519 签名与公证票据。两个稳定更新地址的清单均与已验签的清单一致，版本与下载地址正确。只读挂载 Apple Silicon 安装包，核对应用版本、标识、严格代码签名、Gatekeeper 与公证票据后卸载。未在日用正式版执行跨版本安装。

## 0.4.15 发布验收

桌面 0.4.15 于 2026-12-12 发布，对应提交 `f5892bc`。本次包含文稿属性、集合与索引页，左侧栏提示仅在持续悬停后出现。0.4.13 和 0.4.14 分别在斜杠菜单和标题图标回归中停止，公开更新从 0.4.12 升至 0.4.15。Apple Silicon 首次运行表格拖动专项超时，同一提交重跑通过。两种架构均通过应用回归、签名、公证和独立应用验收。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.4.15) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/48953834740)

发布后重新下载两份 DMG，核对长度、SHA-256、Sparkle Ed25519 签名及公证票据。两个公开更新源与验签后的清单逐字节一致，版本和下载地址正确。只读挂载 Apple Silicon 安装包，核对应用标识、版本、严格代码签名、Gatekeeper 和应用公证票据后卸载。未在日用正式版执行跨版本安装。

## 0.4.17 发布验收

桌面 0.4.17 于 2026-12-12 发布，对应提交 `be0beee`。0.4.16 在两个架构的跨列表格悬停回归中停止，没有发布。改为先检查操作柄已移到指针下，再检查悬停状态。0.4.17 的 Apple Silicon 和 Intel 任务均通过应用回归、签名、公证和独立应用更新初始化检查。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.4.17) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/48989999030)

从公开版本下载两种架构的安装包和校验文件，验证长度、SHA-256、Sparkle Ed25519 签名和公证票据。两份更新清单的签名、版本和下载地址均正确，稳定更新地址的内容与已验签清单逐字节一致。只读挂载 Apple Silicon 镜像检查应用标识、版本、严格代码签名、Gatekeeper 和公证票据后卸载。未在日用正式版执行跨版本安装。

## 0.4.18 发布验收

桌面 0.4.18 于 2026-12-13 发布，对应提交 `021c9c4`。本版优化 ⌘K 搜索结果滚动，并把自动检查更新间隔缩短至 15 分钟。Apple Silicon 首轮在表格拖动专项等待首个行操作柄时超时，同一提交本机连续三次通过，远端重跑通过。两个架构均通过应用回归、签名、公证和独立应用验证。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.4.18) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/49054048911)

重新下载并验证 Apple Silicon 和 Intel 安装包的长度、SHA-256、Sparkle 签名和公证票据。两份自动更新清单的版本、签名和下载地址正确，与稳定更新地址返回的内容逐字节一致。只读挂载 Apple Silicon 镜像验证版本、应用标识、严格代码签名、Gatekeeper 和公证票据后卸载。未替换本机正式版。

## 0.4.19 发布验收

桌面 0.4.19 于 2026-12-13 发布，对应提交 `ce43658`。本版新增 macOS 选中翻译和键盘快捷键设置，统一九个设置分类的紧凑布局。Apple Silicon 和 Intel 均通过应用回归、签名、公证及独立应用验证。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.4.19) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/49071436183)

重新下载两套 DMG，验证长度、SHA-256、Sparkle Ed25519 签名和公证票据。两份自动更新清单的签名、版本及下载地址正确，稳定地址返回的内容与验签清单逐字节一致。只读挂载两套镜像，验证应用版本、标识、严格代码签名、Gatekeeper、公证票据及翻译 preload 和原生取词模块的随包情况。两份取词模块的 CPU 架构和签名均正确。未在日用正式版执行升级安装。

## 0.4.20 发布验收

桌面 0.4.20 于 2026-12-13 发布，对应提交 `540b412`。本版扩展了选中翻译的应用兼容范围，并用 macOS 系统分词补充文稿搜索结果。Apple Silicon 和 Intel 均通过应用回归、签名、公证及独立应用验证。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.4.20) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/49077424421)

重新下载两个架构的 DMG 和校验文件，验证长度、SHA-256、Sparkle Ed25519 签名和公证票据。两份自动更新清单的签名、版本和下载地址正确，稳定更新地址返回的内容与验签清单逐字节一致。只读挂载两套镜像，核对应用版本、标识、严格代码签名、Gatekeeper、公证票据、翻译 preload 以及原生取词模块架构与签名。验收后均已卸载镜像，未替换本机正式版。

## 0.5.0 发布验收

桌面 0.5.0 于 2026-12-13 发布，对应提交 `1651076`。本版调整中英文文稿的字体、段落、列表和标题间距，阅读时滚动收起操作按钮。首轮预检发现登录页回归脚本使用旧分组标题选择器，更新断言并在本地验证后重新固定未发布标签。两个架构均通过应用检查、签名和公证。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.5.0) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/49087319186)

从公开版本下载 Apple Silicon 和 Intel 安装包与 SHA-256 文件，验证两份 Sparkle 清单及安装包签名、长度、下载地址和校验和。发布时稳定更新地址返回内容与对应清单一致。两份 DMG 只读挂载后，检查应用和镜像的严格签名、公证票据，以及应用版本、标识、Gatekeeper、可执行文件架构、翻译 preload、原生取词模块签名与架构。四个 Spectral 字体文件和许可与候选构建逐字节一致。验证后均已卸载，未替换本机正式版。

## 0.6.1 发布验收

桌面 0.6.1 于 2026-12-13 发布，对应提交 `ed063b1`。本版减少空闲文稿核对、合并同步检查、分阶段退出，并提供[本机卡顿诊断](DESKTOP.md#卡顿诊断)。Apple Silicon 和 Intel 均通过应用回归、签名、公证和独立应用更新初始化。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.6.1) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/49110345037)

从 GitHub Release 重新下载两套安装包和 SHA-256 文件。两份稳定更新地址的内容与发布清单逐字节相同。确认清单和安装包的 Ed25519 签名、版本、地址、长度和校验和。只读挂载后核对应用标识、版本、更新地址和公钥、主程序与原生模块架构和签名、翻译与 MCP 文件及诊断入口。镜像和应用严格签名与公证票据有效，应用通过 Gatekeeper。两套镜像均已卸载，未替换本机正式版，未实测从旧版自动安装到本版。

## 0.7.0 发布验收

桌面 0.7.0 于 2026-12-13 发布，对应提交 `d3df314`。文稿图片可按最长边等比缩小，确认前可拖动分隔线比较细节并查看实际文件大小。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.7.0) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/49118986328)

Apple Silicon 与 Intel 均通过应用回归、签名、公证和独立应用验证。从公开 Release 下载两套 DMG 与 SHA-256，按随包公钥验证更新清单及安装包的 Ed25519 签名，并核对版本、下载地址、文件长度和校验和。两份公开更新清单与发布文件一致。只读挂载后核对应用标识、版本、更新源、公钥、主程序与取词模块架构、签名及公证票据，Gatekeeper 均接受。验证后已卸载，未替换本机正式版，未实测跨版本自动安装。

## 0.7.1 发布验收

桌面 0.7.1 于 2026-12-13 发布，对应提交 `25ce0b9`。本机 MCP 和 CLI 支持批量导入图片，修复 WebP 导入和压缩无收益导致整批中止的问题。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.7.1) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/49120522448)

Apple Silicon 与 Intel 均通过应用回归、签名、公证及独立应用验证。从公开 Release 下载两份 DMG 与 SHA-256 文件，按仓库公钥核验更新清单和安装包的 Ed25519 签名、长度、校验和、下载地址及版本。两个稳定更新地址返回的清单与发布清单逐字节一致。只读挂载两份镜像，检查应用标识、版本、CPU 架构、更新源、公钥和随包 MCP 修复。镜像和应用的严格代码签名与公证票据有效，Gatekeeper 接受两套应用。已卸载镜像，未在本机正式版实测跨版本安装。

## 0.7.2 发布验收

桌面 0.7.2 于 2026-12-13 发布，对应提交 `5148ba5`。本版改善长列表中的文稿拖动，预览居中跟随鼠标，首行上方显示蓝色插入线。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.7.2) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/49126451525)

候选提交通过 614 项单测与完整文稿回归。Intel 首次运行时，回收站恢复测试超过 5 秒。本机按原限制连续复测三次通过，原提交重跑成功。两种架构均通过应用检查、签名、公证与独立应用验证。

从公开 Release 下载两份 DMG 和校验文件，验证 SHA-256、文件长度、更新清单及安装包的 Ed25519 签名、下载地址和版本。两条稳定更新地址的内容与验签清单一致。只读挂载两份镜像，核对应用版本、标识、架构、更新源、公钥及拖动预览和首行插入线样式。镜像与应用的严格签名、公证票据及应用 Gatekeeper 检查均通过。两份镜像已卸载，未替换本机正式版或实测跨版本自动安装。

## 0.7.3 发布验收

桌面 0.7.3 于 2026-12-14 发布，对应提交 `1fb045c`。修复首次同步误报，自动合并独立编辑，按文稿展示需要确认的差异。新文稿置顶并聚焦正文，可复用首篇空白草稿。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.7.3) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/49314524680)

从候选提交导出的干净源码通过 655 项单测、构建、斜杠菜单、图标、表格拖动、集合和导航回归。Apple Silicon 任务两次因托管构建机不足取消，原提交重跑通过，复用 Intel 成功制品。两个架构均通过签名、公证和独立应用验证。

重新下载两个公开 DMG，核验 SHA-256、字节数、下载地址、版本以及安装包与更新清单的 Ed25519 签名。两个稳定更新地址的清单均与验签内容一致。只读挂载核对应用标识、版本、架构、更新源、公钥与同步复核界面资源。镜像和应用的严格签名、公证票据及应用 Gatekeeper 检查通过。镜像已卸载，未替换本机正式版或实测跨版本安装。

## 0.7.4 发布验收

桌面 0.7.4 于 2026-12-22 发布，对应提交 `368c459`。修复大资料库保存时复核清单失败的问题，也包含选中翻译时保持工作区位置的修复。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.7.4) · [发布流水线](https://github.com/iFurySt/nomi/actions/runs/51080686825)

候选提交的干净源码通过类型检查、656 项测试、构建和桌面启动检查。使用合成文稿另测了超过 4 MiB 的清单，保存、重开、修改后再次保存和回读均通过。双架构流水线均通过签名、公证和独立应用验证。

从公开地址下载 Apple Silicon 与 Intel 安装包，核对 SHA-256、字节数、版本、下载地址以及安装包和更新清单的 Ed25519 签名。两个稳定更新地址与验签清单逐字节相同。只读挂载核对应用标识、版本、架构、更新源与公钥。镜像和应用通过严格签名及公证票据检查，应用通过 Gatekeeper 检查。两份镜像均已卸载，未替换本机正式版或实测跨版本安装。

## 0.7.5 发布验收

桌面 0.7.5 于 2026-12-23（北京时间）发布，对应提交 `98c71d7`。大清单按需紧凑写入，后台磁盘检查与保存错误分开提示，短暂写入失败会自动重试一次。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.7.5)

- [Intel 构建](https://github.com/iFurySt/nomi/actions/runs/51091692474/job/157763118212)通过验证、签名和公证。Apple Silicon 托管机器多次排队超时。[macOS 26 备用任务](https://github.com/iFurySt/nomi/actions/runs/51099131911/job/157789276874)在搜索框高度断言读到 501.59375 px，期望 504 px。原断言在本机连续通过三次，未放宽阈值。
- Apple Silicon 改用本机从同一标签的干净源码构建。类型检查、657 项单测、构建、文稿目录回归及发布流程中的 25 项桌面检查通过。应用与镜像通过签名及 Apple 公证，独立应用启动和更新驱动检查通过。
- [Intel 制品暂存](https://github.com/iFurySt/nomi/actions/runs/51103582500)核对来源提交、构建结果和制品摘要后写入发布草稿。两个架构在草稿阶段完成验签及只读挂载检查，手动发布四个版本文件后更新两份 Sparkle 清单。临时分支已清理。
- 重新下载公开镜像，两者与发布前验收文件逐字节相同。核对 SHA-256、长度、版本、地址与两组 Ed25519 签名，稳定清单与验签文件一致。再次挂载核对应用标识、架构、版本、更新源与公钥，签名、公证票据和 Gatekeeper 检查均通过。镜像已卸载，未在本机正式版实测跨版本安装。

## 0.7.7 发布验收

桌面 0.7.7 于 2026-12-23 发布，对应提交 `aea0183`。文稿块的类型图标与六点合为一个按钮，操作菜单优先在左侧展开。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.7.7)

- 0.7.6 的两个构建都在代码块高度检查中停止，未公开发布。保留原标签，改用外框高度和实际滚动行为验证代码块，在默认及占位式滚动条下均通过。
- Apple Silicon 托管任务排队超时，本机从 0.7.7 标签的干净工作树完成类型检查、659 项单测、构建和 25 项桌面检查。应用与 DMG 均通过签名和公证，独立应用及更新驱动检查通过。
- 本机 Rosetta 下的启动检查超时，采用通过完整验证、签名、公证和独立应用检查的 [Intel 原生构建](https://github.com/iFurySt/nomi/actions/runs/51344918392/job/158625383546)。[暂存任务](https://github.com/iFurySt/nomi/actions/runs/51350759411)核对标签、提交、构建结果和制品摘要后上传到草稿。已清理临时分支。
- 两份安装包在发布前均通过验签和只读挂载检查。手动发布四个版本文件，确认公开文件摘要后再更新两份 Sparkle 清单。
- 从公开地址重新下载的两份镜像、校验文件和更新清单都与发布前文件逐字节一致。复核 SHA-256、长度、版本、下载地址及清单和镜像的 Ed25519 签名。再次挂载核对应用标识、架构、版本、更新源和公钥，签名、公证票据与 Gatekeeper 检查通过。镜像已卸载，未在本机正式版实测跨版本安装。

## 0.7.8 发布验收

桌面 0.7.8 于 2026-12-23 发布，对应提交 `b6c1a3d`。改善大资料库的标题拼音输入与正文响应，选词确认后才写入标题。[版本下载](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.7.8)

- 候选提交在隔离工作树通过类型检查、661 项单测、斜杠菜单、图标、表格拖动及 IME 回归。使用 1,200 篇合成文稿复测，标题与正文拼音输入到下一帧的 P50 分别为 4.4 ms 和 12.2 ms，保存回读通过。测试使用 Chromium 模拟输入，未计入系统候选窗延迟。
- [双架构发布流程](https://github.com/iFurySt/nomi/actions/runs/51356675405)通过应用验证、签名、公证、独立启动和 Sparkle 初始化，上传四个版本文件后更新两个稳定清单。
- 从公开地址重下两份 DMG、校验文件和稳定清单，核对 GitHub 文件摘要、大小、版本、更新地址、SHA-256 和两组 Sparkle 签名。只读挂载确认应用标识、版本、架构、公钥及更新源正确，应用及镜像的签名、公证票据和应用 Gatekeeper 检查均通过。镜像已卸载，未替换本机正式版或实测跨版本安装。

## 0.7.9 发布验收

2026-12-24 发布 [桌面 0.7.9](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.7.9)，标签对应 `d912e8a`。[发布工作流](https://github.com/iFurySt/nomi/actions/runs/51477110471) 的 Apple Silicon、Intel 构建及发布任务均通过。

- 从公开地址重新下载两份安装包、校验文件和更新清单。四个版本文件的摘要和长度与 GitHub 记录一致。两份稳定清单的版本、地址、文件长度、SHA-256、清单签名和镜像签名均已核对。
- 只读挂载确认两份应用均包含文稿存储线程入口 `documents.cjs`，应用标识、架构、版本、更新源及公钥正确。应用与镜像签名和公证票据、应用 Gatekeeper 检查均通过，已卸载镜像。仅后台重启开发版并核对版本，未替换本机正式版或实测跨版本升级。

## 0.7.11 发布验收

2026-12-24 发布 [桌面 0.7.11](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.7.11)，标签对应 `0171ab1`。0.7.10 候选版因标题取消拼音回归未发布，修复和回归用例随 0.7.11 发出。

- [发布工作流](https://github.com/iFurySt/nomi/actions/runs/51608509563) 的 Intel 任务通过。Apple Silicon 任务三次未获得托管运行器，Intel 制品也未能从 Actions 下载。两个架构都在本机独立工作树按同一标签打包，走本机签名、公证和发布流程。类型检查、665 项单测、发布清单中的桌面专项和本机三端同步验证通过。
- Apple Silicon 原生运行通过。Intel 使用 Rosetta 打包，首次独立启动检查超过 15 秒。在测试进程关闭后台降速、Sparkplug、Maglev 和优化编译后，原安装包通过同一启动检查。发行包不包含这些启动参数。
- GitHub 公开下载的两个 DMG 和校验文件已核对长度和 SHA-256。两份稳定清单的版本、地址、文件长度、清单签名和镜像签名均已核对。两份镜像只读挂载，应用架构、标识、版本、更新源、公钥及文稿线程入口正确。应用和镜像签名、公证票据及应用 Gatekeeper 检查均通过。未替换本机正式版或实测跨版本自动安装。

## 0.8.0 发布验收

2026-12-25 发布 [桌面 0.8.0](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.8.0)。标签 `desktop-v0.8.0` 对应 `02e0f78`。[双架构发布流程](https://github.com/iFurySt/nomi/actions/runs/51728539895) 已完成。主界面改用单侧栏，macOS 界面和文稿西文使用 DM Sans。

- 发布前修复内嵌画布的 Escape 处理和新建子文稿时的焦点恢复。排版测试固定宽窗视口，保留 656px 正文宽度断言。两次未发布的候选标签均在确认没有公开版本和草稿后更新。Intel 的文稿树恢复测试一次超过五秒，原时限下在本机独立复测三次通过。重跑原提交后，两个架构都通过验证、签名、公证和独立启动检查。
- 独立工作树通过类型检查、668 项单测、构建、桌面完整回归和 24 项发布专项。Sparkle 原生回调检查通过。开发版在后台重启。
- 重新下载并核验 Apple Silicon 和 Intel 安装包的 SHA-256、长度、Sparkle 签名和两份更新清单。只读挂载后确认应用版本、架构、标识、更新地址、公钥、文稿线程、翻译预加载文件、DM Sans 字体及字体和图标许可。两个架构的应用和镜像签名、公证票据及应用 Gatekeeper 检查通过。已卸载镜像，未替换本机正式版或执行跨版本自动安装。

## 0.8.1 发布验收

2026-12-25 发布[桌面 0.8.1](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.8.1)。标签对应 `134dc29`，支持从「设置 → 诊断」发送同步报告并复制编号。配套的[个人同步服务 0.1.2](DEPLOYMENT.md#2026-12-25-同步诊断上线)已先行上线。

- [发布流程](https://github.com/iFurySt/nomi/actions/runs/51758863912)中 Intel 原生任务成功，Apple Silicon 等待运行器超时，自动发布跳过。本机在同一标签的独立工作树通过类型检查、671 项单测、构建、25 项桌面检查，完成 Apple Silicon 应用和镜像签名、公证、独立启动与 Sparkle 回调验证。
- 本机访问 Actions 制品存储超时。[暂存任务](https://github.com/iFurySt/nomi/actions/runs/51760978153)核对标签、提交、Intel 构建和归档摘要，将 Intel 文件上传到草稿。临时分支已移除。两个架构均先验签和只读挂载检查，手动发布四个版本文件并核对摘要后更新两份稳定清单。
- 从公开地址重新下载两个安装包、校验文件与更新清单，和发布前文件逐字节一致。核对版本、长度、地址、SHA-256、清单及镜像的 Ed25519 签名。再次只读挂载，确认版本、架构、应用标识、公钥、更新源、诊断页面及工作线程上报入口。应用和镜像的签名、公证票据及应用 Gatekeeper 均通过，镜像已卸载。未替换本机正式版或实测跨版本安装。

## 0.8.2 发布验收

2026-12-25 发布[桌面 0.8.2](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.8.2)，标签 `desktop-v0.8.2` 对应 `20953c1`。macOS 侧栏支持拖动收起，最小展开宽度为 240px。同步调整设置导航、图标按钮与快捷键提示。

- 独立工作树通过类型检查、671 项单测、构建、导航、提示、设置、更新界面、斜杠菜单、文稿图标及表格拖动检查。[主分支 CI](https://github.com/iFurySt/nomi/actions/runs/51780317691) 和[双架构发布](https://github.com/iFurySt/nomi/actions/runs/51780317606)均通过，已发布两个安装包、校验文件和两份稳定更新清单。
- 从公开地址下载 Apple Silicon 和 Intel 安装包与清单，核验 SHA-256、版本、下载地址、长度、清单与镜像的 Ed25519 签名。只读挂载镜像后核对应用标识、架构、版本、公钥及更新源。应用和镜像的代码签名、公证票据及应用 Gatekeeper 检查通过。已卸载镜像，未替换本机正式版或执行跨版本安装。

## 0.8.4 发布验收

2026-12-26 发布[桌面 0.8.4](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.8.4)，标签 `desktop-v0.8.4` 对应 `40fa2ff`。0.8.3 候选版未发布。0.8.4 恢复了画布上方临时输入行写入内容时的正常段距，并保留原有间距检查。

- [主分支 CI](https://github.com/iFurySt/nomi/actions/runs/51910530871) 和[双架构发布](https://github.com/iFurySt/nomi/actions/runs/51910530877)均通过。两个架构的 DMG、校验文件与稳定更新清单已公开，GitHub 最新版本指向 0.8.4。
- 从公开地址下载两份 DMG 和 Sparkle 清单，核验 SHA-256、版本、下载地址、长度以及清单与镜像的 Ed25519 签名。只读挂载后核对应用标识、架构、版本、公钥和更新源。应用及镜像代码签名、公证票据、应用 Gatekeeper 检查均通过。镜像已卸载。未替换本机正式版或执行跨版本安装。

## 0.9.0 发布验收

2026-12-27 发布[桌面 0.9.0](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.9.0)。标签指向 `1167812`。应用代码来自 `69867b3`，使用独立工作树，未包含其他本地修改。文稿内查找、标题和列表折叠、集合独立记录、链接编辑、排版和导航随本版发布。

- [首轮发布](https://github.com/iFurySt/nomi/actions/runs/52082738106)在两个架构均因旧换行样本的框选断言失败，未生成公开版本或草稿。只修正了测试和记录，连续三次本机复测通过后更新未发布的候选标签。[主分支 CI](https://github.com/iFurySt/nomi/actions/runs/52084092978) 通过。
- [第二轮发布](https://github.com/iFurySt/nomi/actions/runs/52084192307)的 Intel 任务成功。Apple Silicon 因托管运行器容量不足取消，自动发布跳过。同一标签在本机完成 Apple Silicon 构建、签名、公证、独立启动和 Sparkle 回调检查。本机已验证类型检查、733 项单测、发布专项、文稿查找性能及折叠。
- 本机直连 Actions 制品存储超时。[云端暂存任务](https://github.com/iFurySt/nomi/actions/runs/52086572309)核对提交、标签、Intel 任务和归档摘要后上传至草稿。临时分支已删除。两个架构都先验签并只读挂载，手动发布四个版本文件并核对 GitHub 摘要后更新两份稳定清单。
- 从公网重新下载两份 DMG、校验文件和稳定清单，六个文件与发布前逐字节一致。核对 GitHub 摘要、长度、清单与 DMG 的 Sparkle 签名。只读挂载验证版本、架构、标识、公钥、更新地址、文稿线程入口、应用和镜像签名、公证票据与应用 Gatekeeper 检查。已卸载。未替换本机正式版或实测跨版本升级。

## 0.10.0 发布验收

2026-12-27 发布[桌面 0.10.0](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.10.0)。标签指向 `236c2dc`。以已提交的 `ae38e58` 为基础，发布预检修复了内嵌画布工具按钮聚焦时的黑框。未带入工作区的其他改动。

- [首轮候选](https://github.com/iFurySt/nomi/actions/runs/52130427360)在本机发现画布问题后取消。修复后[主分支 CI](https://github.com/iFurySt/nomi/actions/runs/52131179997) 通过。[第二轮发布](https://github.com/iFurySt/nomi/actions/runs/52131180328)双架构持续排队，取消后使用同一标签的两个独立工作树在本机签名、公证、发布。两端均通过类型检查、768 项单测、构建及 Sparkle 回调检查。
- Apple Silicon 独立启动检查通过。Intel 在 Rosetta 下运行，临时测试关闭 V8 分层优化并延长等待后，输入法、画布和图片操作断言通过。原 Intel 包的 `--update-smoke` 默认超时，调整测试进程的 V8 参数后启动与 Sparkle 断言通过，但自动退出时文稿线程已停止，进程返回 1。在独立诊断副本中等同步初始化完成再触发测试退出，返回 0。未发布诊断副本。后续应将冒烟测试的自动退出移到初始化完成之后。未在 Intel 真机验证。
- 先核对草稿中的四个文件和 GitHub 摘要，再公开版本并更新两份稳定清单。公开下载的六个文件与本地逐字节一致。核验 SHA-256、长度、下载地址及清单和镜像的 Ed25519 签名。只读挂载验证版本、架构、标识、公钥、更新源、应用与镜像签名、公证票据和应用 Gatekeeper。已卸载镜像。未替换本机应用或实测跨版本安装。

## 0.10.1 发布验收

2026-12-30（北京时间）发布[桌面 0.10.1](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.10.1)。标签指向 `0a25893`。包含 AVIF 和 HEIC 显示、手动选档、Mac 单图与批量 HEIC 压缩，以及列表、输入与图片排版改进。

- [主分支 CI](https://github.com/iFurySt/nomi/actions/runs/52553484271) 通过。[双架构工作流](https://github.com/iFurySt/nomi/actions/runs/52553666341)中 Apple Silicon 构建成功，Intel 未分配到托管运行器，自动发布跳过。两份公开 DMG 都从同一标签在本机独立工作树构建、签名及公证。两端类型检查、792 项单测与 Sparkle 回调检查通过。Intel 在 Rosetta 下首轮有四项超时，一次重试受到系统休眠影响，保持原超时设置重跑通过。
- Apple Silicon 版通过独立启动、输入法、画布、框选、斜杠菜单、图标、表格、图片、MCP 及更新界面检查。Intel 在 Rosetta 下独立启动测试超过 15 秒。仅对测试进程关闭 V8 分层优化，渲染、资源、桥接和 Sparkle 检查通过，自动退出时文稿线程已停止，进程返回 1。独立诊断副本将测试超时改为 90 秒，等同步初始化结束再退出，默认 V8 参数下通过。诊断副本未发布。未在 Intel 真机验证。
- 在草稿中核对四个制品的 GitHub 摘要，公开版本后再更新两份稳定清单。Intel 镜像首次回下载连接中断，重试成功。六个公开文件与本地逐字节一致，检查了 SHA-256、Sparkle 清单及镜像签名、版本、长度与下载地址。只读挂载核对应用标识、架构、版本、公钥、更新源、代码签名、公证票据及 Gatekeeper。已卸载镜像，未替换本机正式版或执行跨版本安装。

## 0.11.0 发布验收

2026-12-30 发布[桌面 0.11.0](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.11.0)。标签指向 `0765ea6`。正文、小标题和引用支持按段对齐，文稿独立单行浮栏改为圆端，添加到 AI 对话仅显示星光图标。

- [候选提交 CI](https://github.com/iFurySt/nomi/actions/runs/52773673765) 和[后续主分支 CI](https://github.com/iFurySt/nomi/actions/runs/52776923575) 均通过。[发布工作流](https://github.com/iFurySt/nomi/actions/runs/52773673200) 的两端均在深色行内代码换行检查停止。单独量得代码宽 337 px，正文栏宽 566 px，深色前景、背景与保护阅读一致。加长测试文本并修正选区 AI 的测试点击名称后，在标签工作树分别复测通过。测试改动随 `61d928a` 提交，标签保持原位。
- 两份 DMG 均从同一标签的独立工作树本机构建。两端类型检查、构建、811 项单测与 Sparkle 回调检查通过。Apple Silicon 通过独立启动、输入法、图标、斜杠、表格拖动、代码、框选、AI、文稿内画布、更新界面及宿主和 MCP 回归。Intel 使用 Rosetta。Electron 安装器自动选择了宿主架构，首次产物已隔离并丢弃。重新安装指定 x64 后核验真实应用架构。正式 Intel 包在 Rosetta 下未通过 15 秒启动时限，独立副本只把测试时限延长到 120 秒并重新签名，默认 V8 参数启动与 Sparkle 初始化通过。只发布原始签名包，未在 Intel 真机验证。
- 双架构 App 和 DMG 均已签名、公证并装订票据。只读挂载检查版本、架构、标识、更新地址、公钥、深度签名、票据与 Gatekeeper。草稿四个资产摘要通过后公开版本，再更新两条稳定清单。核对 GitHub 的六个资产摘要及 Sparkle 清单、安装包签名、版本、长度和 URL。
- 通过公开下载地址回读两个架构的 DMG、SHA-256 文件和更新清单。连接超时后按区间补全，六个文件与本地发布产物逐字节相同，重新核对签名通过。
