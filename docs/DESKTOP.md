# Electron 桌面工作台

## 窗口导航

文稿和画布共用侧栏。macOS 上的 Nomi 标识仅作展示，悬停无提示，点击不改变导航历史。用后退按钮或文稿列表返回文稿。标识右侧的放大镜搜索整个工作台。下面是「新文稿」与「画布」。点击「文稿」标题可折叠列表，悬停时右侧可搜索或新建文稿。宽窗中拖动文稿列表右侧的分隔线时，顶栏的文稿路径会跟着移动。双击分隔线可恢复默认宽度。布局规则与截图见[桌面窗口与导航](UIUX_REFERENCE.md#桌面窗口与导航)。

## 应用语言

「设置 → 通用 → 应用语言」提供跟随系统、简体中文和 English。默认读取系统首选语言，中文使用简体中文，其他语言使用英语。选定后立即更新工作台界面和应用菜单。选择保存在当前设备的应用偏好中，切换语言不会改写文稿、画布内容或资料库修订号。

## 键盘快捷键

「设置 → 键盘快捷键」按全局、通用、导航和文稿分组。可输入操作名、键位或点搜索框右侧的键盘后直接按组合键。点键帽或铅笔后按新组合键立即保存，Esc 或失焦取消。垃圾桶清除绑定，弯箭头恢复该项默认值。遇到重复键或新全局键注册失败时保留原设置。快捷键帮助（默认 ⌘/）也有编辑入口。

macOS 选中翻译是全局快捷键。搜索工作台、打开设置、快捷键帮助、前进后退、切换侧栏、新建文稿和打开文稿包只在应用内生效。每个操作可设置一个组合键，编辑器和画布的上下文操作仍由各自组件处理。桌面偏好保存在当前应用用户目录的 `shortcuts.json`，Web 预览只管理七项工作台操作，保存在浏览器本地。改键不写入文稿或云端。构建后在 macOS 执行 `node scripts/check-shortcuts.mjs` 可用隔离资料和模拟全局注册表验证。

## macOS 选中翻译

Nomi 运行时，选中文字按翻译快捷键（默认 ⌥D），只弹出翻译浮窗，主窗口保持原状。浮窗上方可编辑原文，下方流式显示译文。修改后按 Enter 翻译，Shift + Enter 换行。悬停原文或某条译文可单独复制，复制内容不含标签和简评。图钉可让浮窗在失焦时保留，再次取词沿用固定状态和位置。Esc 或关闭按钮结束本次使用。点击浮窗顶部的设置图标可打开主窗口并直达「设置 → 翻译」。

在「设置 → ChatGPT」连接账号并启用订阅用量。在其他应用按翻译快捷键时，如果还没有辅助功能权限，Nomi 会请求系统授权并打开「隐私与安全性 → 辅助功能」。打开当前版本对应的开关，再回原应用按一次快捷键。若系统未列出应用，可用「+」添加。Nomi 内部取词无需此权限。已授权但外部应用不提供选区时，可以手动输入或粘贴。Nomi 不保存翻译历史。

Nomi 先通过 macOS 辅助功能读取焦点选区，包括网页文本标记、普通范围和富文本范围。取不到文字时，下列应用可尝试调用原应用的「复制」菜单，取词后尝试还原原有剪贴板。其他应用仍只用辅助功能直接取词。浏览器无需开启网页脚本或自动化权限。

| 应用 | 处理方式 |
| --- | --- |
| Safari、Chrome、Edge、Firefox、Zen | 优先读网页选区。等待复制结果通常最多约 200 毫秒，Safari 放宽至约 400 毫秒，收到就结束。 |
| Sublime Text 4、VS Code、IntelliJ IDEA Community、Xcode | 排除 Sublime 自动整行复制。VS Code 需有非空选区范围或明确的选区标记，IDEA 需有非空范围。Xcode 返回通用 AX 失败时也可尝试复制。 |
| iTerm2、Warp 正式版和预览版 | 处理选区文字为空或不支持读取的情况。 |
| Word、PowerPoint、Pages、Keynote、Numbers、无边记、微信、ChatGPT（`com.openai.chat`） | 识别标准复制命令或带 ⌘C 的本地化复制菜单。 |
| Apple Books、PDF Expert、Zotero、Foxit Reader Lite / Reader / Editor | 只取纯文本。识别到 Books 附加的完整中英文摘录说明时只翻译正文。 |

微信聊天消息等场景可能已选中文字，应用却没有向 macOS 提供焦点控件。此时，上表中除 IDEA 外的应用可用同一个前台标准窗口核对复制目标。只调用已启用的「复制」菜单，不模拟 ⌘C。Sublime Text 和 VS Code 仍需通过剪贴板标记确认选区。

安全输入、明确的空选区、复制菜单不可用或无法安全备份剪贴板时，可在浮窗手动输入。剪贴板管理器可能记录临时复制。应用版本及本地化菜单可能影响兼容性，具体标识见 [取词规则](../apps/desktop/native/selection-copy.h)，边界见[安全说明](SECURITY.md)。

原文和译文语言初始均为 Auto。原文由 macOS Natural Language 在本机识别。对只有英文字母的短词，候选语言置信度很低且英语在前五时，优先按英语处理。短词或混合文本仍可能误判。识别为母语时译为第一目标语言，其他语言或无法识别时译为母语。简繁中文均视为中文。每次翻译只发一次请求。两侧菜单都把母语和已选目标语言排在 Auto 之后，可临时切换并立即重译。中间按钮交换方向，有完整译文时使用第一条译文作为新原文。浮窗里的选择只对本次有效。

- 母语译为外语时，依次显示口语、正式两种表达。口语按朋友聊天的习惯处理句末标点，通常省去句号。
- 外语译为母语时，先给一份译文。单词补充国际音标、日常用法和例句。单句简评日常自然度与语法，必要时给出改法。段落、代码等只给译文。
- 手动选择两种外语互译或同语种转换时只给译文。模型未按约定分段时直接显示返回的纯文本。

在「设置 → 翻译」选择母语（默认简体中文）和至少一种目标语言（默认英语）。点「+」添加目标语言，拖动排序或点击语言设为首选。选中手柄后可用左右方向键排序。原有固定外语会作为首选目标，固定中文则沿用其简繁偏好作为母语。还可指定模型、推理强度，或编辑和恢复系统提示词。翻译方向和结果格式由应用按本次选择附加，设置自动保存在本机，仅影响翻译。模型和推理强度根据当前 ChatGPT 账号的可用范围选择。若其他应用或另一版本的 Nomi 已占用翻译快捷键，可在「键盘快捷键」换一个组合，或解除冲突后切回 Nomi 让应用重试注册。

预加载一个空白翻译页面，在按键后才读取选区、创建浮窗。自动模式或指定模型不可用时，翻译优先使用账号提供的 nano、mini，其次为 `gpt-6.2-sol`，再回退到首个可用模型。自动档和不受支持的档位使用模型支持的最低推理强度。翻译可复用同账号最近 30 分钟的模型列表，普通 AI 对话仍为 1 分钟。

## 文稿编辑

将鼠标移到标题上方，点击「添加属性」即可创建文本、单选或多选字段。候选项每行一个。点属性名可以改名、编辑选项或删除本页定义的字段。属性值直接填写，随文稿自动保存。

普通文稿和索引页默认在标题下横排一行属性，字段名在上、值在下。横向滚动可查看后面的字段，点右侧箭头可展开全部属性，再点收起。多选收起时只显示首项及其余项数。单选、多选和集合筛选值使用同一套彩色标签菜单。菜单只列出实际选项，「未填写」仅用作空值占位。单选点选后关闭，多选可以连续选择。再次点击已选项即可取消选择。

只想让子文稿使用这些字段时，在父文稿右上角或侧栏对应文稿的「…」菜单里关闭「显示文稿属性」。再次开启即可看到原有的字段和值。每篇文稿在本机独立记住这个开关，集合的表格和看板不受影响。

已有和新建的子文稿都会继承上级字段及候选项，各自的值初始为空。在定义字段的文稿上调整选项。导入的 Notion 文稿若以 `Status: In Progress` 这类行开头，可在「添加属性」中核对预览，再点「移至文稿属性」。可用 ⌘Z 一起还原正文和属性。

在标题按 Enter 可进入正文编辑器。在文稿第一块正文的起始位置按退格，光标回到标题末尾，保留标题、正文和段落格式。

鼠标移入正文表格，上方和左侧显示浅灰细条。指向具体一段时，该段加深并显示六点手柄和加号。按住上方手柄可拖动整列，按住左侧手柄可拖动整行。按下时显示所选行列的半透明副本，副本跟随鼠标自由移动，支持斜向拖动。高亮横线标出行的插入位置，竖线标出列的插入位置。单击手柄可打开行列菜单。

点表格左上角的表格图标，可以分别开关「表头行」和「表头列」。默认高亮首行，也可以只高亮首列、同时高亮两者或全部关闭。高亮位置随表格保存，拖动后仍指向首行或首列。

选中图片或打开大图后，点旋转旁的「调整图片尺寸」。输入最长边像素后，两侧尺寸下会显示原文件和缩小后的文件大小。拖动中间的分隔线对比左侧原图和右侧缩小结果。含小字的图片建议先保留较大的最长边。可以放大并拖动图片查看细节。预览就绪后点勾号或按回车将替换当前图片，无法撤销。保留原文件格式，支持静态 JPEG、PNG 和 WebP。若只想调整排版，单图可拖动两边的手柄。多张图并排时，鼠标移入这一行即可拖动图间分隔线，调整相邻两张图的宽度。两种排版操作均保留原文件。

在文稿右上角选择「… → 批量压缩图片…」。点列头给整批选规格，点单元格单独改档或保留原图。点缩略图打开左右对比，拖动中间的分隔线查看细节，方向键切图。带 ≈ 的总大小随本地试算更新。试算完毕后点「✓ 应用」才会替换，操作无法撤销。弹窗关闭后可继续编辑，保存状态见文稿标题栏。仅处理当前正文中未压缩过且能变小的静态图片，JPG 跳过透明图。已压缩的图片保留一行只读记录，列出压缩前后的格式和大小，不参与全选或再次压缩。

## 文稿集合与索引页

- 将鼠标移到标题上方，点「索引页」即可用整页显示直接子文稿。点集合工具栏的「显示正文」可以切回，正文和文稿层级都保留。
- 普通文稿不再自动追加子文稿列表，仍可从侧栏展开子文稿。在正文空行输入 `/集合` 可将集合插入指定位置，也可以插入多个。每个集合独立配置视图，共用同一批直接子文稿。悬停在集合块上，拖动左侧六点手柄可排序，点集合图标可选择「移出文稿」。移除集合块不会删除子文稿，可用 ⌘Z 撤销。
- 列表适合导航，表格可直接填写子文稿属性。看板按属性分列。还没有属性时，可点「创建状态看板」添加草稿、进行中和完成三项。拖动卡片会改写这篇子文稿的分组值。在列内新建会预填该列的值。
- 例如在父文稿上添加单选 Status 和多选 Platform，在表格填写各篇文稿的值。点视图旁的加号，分别创建「按状态」和「按平台」看板。用「视图设置」改名、筛选、排序或选择显示的属性。一篇文稿可同时显示在多个平台列，移动其中一张卡片保留其他平台。

## 文稿回收站

点击删除后，文稿立即从列表移除。顶部提示保留约 5.5 秒，连续删除时逐条叠放，每条都可以单独撤销。删除和撤销都可以离线进行，本机按操作顺序保存，包括删除前刚编辑的草稿。已绑定云同步的资料库会在联网后自动同步最终状态。点击「查看」可进入「设置 → 回收站」。回收站可按标题搜索，每条文稿都可以恢复或彻底删除；确认彻底删除后，该条目及其中的子文稿无法从回收站恢复。删除父文稿会一起收起整棵子树，恢复时也会一起还原。原父文稿已移走或改名时按身份找回；原父文稿仍在回收站时，单独恢复的子文稿会出现在顶层。

回收站随本机资料库保存，重启或更换资料库目录后仍可恢复。它从启用后开始记录删除，当前没有自动清理期限。

同一篇文稿在两端发生竞争修改时，在文稿中点击「比较版本」，选择保留本机或云端修改。左侧文稿栏的「同步冲突」可以找到其他待处理文稿，也能找到已在本机删除的条目。

## 来源与迁入范围

2026-10-18 从 AIFi 当日工作区迁入，包括未提交的最新源码。基于源 commit `1e1beb5beca79e30d5f87ee0bae5d934c45f65f1`，并非该 commit 的纯快照。来源及许可见根目录 `NOTICE` / `LICENSE.aifi`。

迁入 `apps/desktop`、`apps/web`、`apps/cli`、`packages/{ui,core,platform,host}`、必要运行与 smoke 脚本、依赖 lockfile、Codex 第三方声明和 [桌面设计基线](design-docs/desktop-design.md)。0.1.0 已删除迁入的金融页面、Data 设置、Go 数据 / MCP 服务及 bundled Codex CLI，仅保留 Canvas、文稿、主题、General 和 ChatGPT 连接。

源码迁入未包含源仓库的登录态、ChatGPT profiles、个人研究资料、SQLite、环境配置、Git 元数据、node_modules 或构建产物。本机验证时 npm registry 超时，离线安装后仅为补齐缺失的可选依赖，复用了本机 AIFi 已安装的精确版本 Codex ARM64 npm 平台包；它只位于 ignored node_modules，不进入版本管理。Electron 由本机包管理器下载缓存解压。品牌名称与图形均已换成 Nomi；桌面采用用户选定的 B「知己相伴」黑底白标，界面 CSS mask 随主题反转。母版与各平台导出见 `packages/ui/src/assets/brand/nomi-companion-v1/README.md`；原生 iOS 图标尚未替换。

## 运行与检查

依赖 Node.js 24+、pnpm 10+；桌面不再依赖 Go。正式 DMG 构建另需 macOS 与 Xcode 工具，见 [桌面发布](DESKTOP_RELEASE.md)。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm desktop

# 热更新桌面 / 浏览器预览（默认 loopback 5173，启动前确认未占用）
pnpm dev:desktop
pnpm dev

# 回归验证
pnpm check
pnpm test
pnpm smoke:desktop # 包含 Canvas / 文稿 / 侧栏折叠 / 存储恢复回归
pnpm smoke:canvas # 单独验证画布、长笔记、原件与错误路径
pnpm smoke:document-directory # 真实文件迁移、目录切换、附件与设置回归
pnpm smoke:notes # 富文本、表格、目录、粘贴、附件与底层离线契约
pnpm check:interactive-native # 需要 swiftc；同源 DSL 语义验证
make ci
```

`pnpm build` 构建 Web renderer、Node main/preload 和 MCP 适配器。macOS 还会编译选区读取模块，需要 Xcode Command Line Tools 与 Node 头文件（可用 `NOMI_NODE_HEADERS` 指定）。构建后可用 `node scripts/check-translation.mjs` 隔离验证翻译弹窗与语言偏好。macOS launcher 生成本地 ad-hoc 签名的 `apps/desktop/dist/Nomi(Dev).app`，可用 `pnpm desktop` 启动；它不是可分发的 notarized release。

`node scripts/check-desktop-dev.mjs` 检查开发包名称、独立登录 scheme、无正式文稿关联、旧版启动器复用、签名有效性以及不依赖启动器环境变量的直接启动。

`pnpm smoke:desktop` 使用临时 Electron profile 和空本地 store，随后运行合成交互检查；不会读取正常账号。其他 UI smoke 的合成产物位于 git ignored `.artifacts/`。真实 ChatGPT 登录和实际推理需要独立人工授权验证，合成 smoke 不代表在 Nomi 中已经完成真实账号登录。

## 桌面后台验收

- `pnpm smoke:desktop` 的桌面入口、画布和文稿均使用隐藏窗口。独立 Electron 脚本把 `scripts/fixtures/background-electron.cjs` 作为启动入口，第二个参数传入生成的主脚本绝对路径。macOS 在 ready 前禁止测试进程激活，所有平台检测原生窗口显示和聚焦。新脚本使用 `show: false`，需要持续绘制时设置 `backgroundThrottling: false`。运行 `node scripts/check-background-tests.mjs` 检查脚本，基础 CI 也会执行。
- 加载页面后按需启用 `Emulation.setFocusEmulationEnabled`，等待编辑器聚焦再通过 CDP 或 `webContents` 投递输入，截图用 `capturePage()`。仅在测试进程内拦截 MCP / CLI 打开文稿时的原生显示请求和翻译浮窗展示。此方式覆盖页面行为，不验证 macOS 的窗口层级、真实系统输入法或跨应用焦点切换。
- macOS 修改桌面 App 后先 `pnpm build` 和 `node scripts/check-desktop-dev.mjs`。按当前 checkout 的完整包路径确认开发版身份，通过正常退出等待保存并确认进程已退出，随后执行 `open -g "apps/desktop/dist/Nomi(Dev).app" --args --background`。初始窗口隐藏，用户主动点击 Dock 图标时显示。使用隔离测试截图或页面断言验收，不读取日常文稿。手动双击或 `pnpm desktop` 仍按正常方式打开。
- 仅用户要求查看时使用 `node scripts/check-note-icons.mjs --interactive` 或 `NOMI_PERF_KEEP_OPEN=1 pnpm profile:notes` 在检查结束后显示窗口。系统剪贴板专项也需单独显式启用。

## 开发版与正式版隔离

`pnpm desktop` / `pnpm dev:desktop` 默认仅启动 **Nomi(Dev)**。macOS 生成 `apps/desktop/dist/Nomi(Dev).app`，也可以双击启动；该包引用当前 checkout 的构建结果，不是独立发行包。正式 DMG 仍为 Nomi.app。

同一 checkout 复用一个已签名的开发启动器。日常构建和 Nomi 版本号变更只更新包外代码。「关于」、设置与更新状态都显示当前构建的 Nomi 版本。启动脚本兼容含有 `applicationVersion` 的旧缓存。仅当 Electron 版本、图标、入口路径或启动器结构变化，或启动器与缓存缺失、损坏时，才需要重新生成。请保留 `dist` 下的开发包及同级 `nomi-dev-runtime.json`。

macOS 的「Nomi(Dev) Safe Storage」指 [Electron 保存加密密钥的钥匙串项目](https://www.electronjs.org/docs/latest/api/safe-storage)，开发版用它保护云同步会话。macOS 会根据[代码签名要求](https://developer.apple.com/library/archive/technotes/tn2206/_index.html)识别访问方。重新签名后系统可能再次请求授权。开发版和正式版保持各自的身份及凭据，不修改系统钥匙串权限。

| 内容 | 正式版 | 开发版 |
| --- | --- | --- |
| macOS bundle ID | `com.ifuryst.nomi` | `com.ifuryst.nomi.dev` |
| Electron userData | 既有 Nomi profile | 系统 appData 下 `Nomi(Dev)` |
| 默认文稿库 | `Documents/Nomi` | `Documents/Nomi(Dev)` |
| ChatGPT 凭据 | 既有 `nomi/data` | 开发 userData 下 `data` |
| 登录回跳 | `nomi://auth/complete` | `nomi-dev://auth/complete` |
| Sparkle / 默认文稿关联 | 正式配置 | 不启用 / 不注册 |

开发版是独立空环境，不自动迁移正式文稿、目录设置、浏览器存储或登录态；测试使用合成内容。开发版凭据不采用正式版 `NOMI_DATA_DIR` 覆盖。单实例锁使用不同 userData，两版可同时运行；开发版只接受自己的登录唤醒链接。旧 `dist/Nomi.app` / `.local` 启动器保留但不再由脚本启动，不据此清理用户数据。后续验收只操作开发版，不抢用户正在使用的正式窗口。

## 原生菜单与界面缩放

桌面 View 菜单只保留全屏；开发版额外提供开发者工具，正式版禁用 DevTools。两版均不暴露浏览器刷新、强制刷新或整页缩放；拦截 Cmd/Ctrl+R、F5 与 Cmd/Ctrl +/-/0，每次加载恢复界面为 100%。这不改变画布 / PDF 自身的缩放、触控板画布手势、编辑撤销或前进后退。回归：`node scripts/check-window-input.mjs`，使用隔离 Electron 验证真实键盘事件与菜单。

## 数据与身份

- 正式 Electron 展示名 `Nomi`；本地开发版展示名 `Nomi(Dev)`、macOS bundle id `com.ifuryst.nomi.dev`，包命名空间 `@nomi/*`，preload `window.nomiDesktop`，IPC / localStorage 使用 Nomi namespace。
- Electron profile 由应用名确定；ChatGPT host 的数据目录默认是 macOS `~/Library/Application Support/nomi/data`、Windows `%APPDATA%/nomi/data`、Linux `${XDG_CONFIG_HOME:-~/.config}/nomi/data`，可用 `NOMI_DATA_DIR` 覆盖。
- 旧 SQLite / 数据源文件不会被清理代码删除，但 0.1.0 不再读取它们。ChatGPT 连接仍沿用原路径，不从 AIFi 自动迁移。
- ChatGPT 注册与可续期会话在 `chatgpt/profiles.enc`，密钥在相邻 `chatgpt/vault.key`，目录 0700、文件 0600。同一操作系统用户可读文件密钥，这是当前加密边界。
- 浏览器预览使用 IndexedDB，不启动本地数据服务；ChatGPT 登录仅在桌面可用。

## 文稿目录

Settings → General 位于 Appearance 上方，也是设置默认页。文稿、画布及附件默认保存到系统 Documents 下的 `Nomi/`（macOS 通常为 `~/Documents/Nomi/`）；点击路径打开系统文件管理器，「更改」通过原生目录选择器选择空目录。切换前等待文稿保存，完整复制受管理数据、校验后才原子切换配置；原位置保留副本。取消、非空目标、附件损坏、无法写入均不切换。

桌面使用文件作为正文真相源。编辑已有正文块时按块合并保存，直接更新所属文稿和共享副本。新增、删除、移动块或调整附件会提交完整结构。浏览器预览继续使用 IndexedDB。已有本机 profile 在首次打开时把该 profile 的文档和所有引用原件迁入，旧 IndexedDB 保留作备份，此后不再双写。磁盘已有文档优先，损坏存储不回退成空文稿。迁移是本地操作，不关联 ChatGPT 凭据或家庭服务。

目录格式与限制见 [.nomi 文件包契约](design-docs/nomi-package-format.md)。目录偏好位于 Electron userData 的 `document-directory.json`；视口、学习参数和界面偏好仍是设备状态。默认工作区的 `文稿/` 下由 `.nomi/children/` 嵌套表达文稿树；Finder 改名、移动和合法文件包的新增会读回，空普通目录不自动成为文稿。外部变化刷新与冲突草稿备份见格式契约。

## Nomi 账号与同步

左下角头像打开 Nomi 账号菜单；未登录点击 Sign in 后用默认浏览器打开网站登录页，通过 App Link 返回。官网支持 Nomi 邮箱密码、Google 和 Apple 登录。首次第三方登录按已验证邮箱匹配或创建账号，此后同一身份可跨端使用。两端共用文稿库，各自持有可单独退出的设备会话。ChatGPT 连接独立管理。Cloud Sync 可配置 Base URL（留空使用 `https://nomi.ifuryst.com`）；有效登录在启动及恢复联网时自动接入同步，只有多云库或跨账号合并需要选择，退出保留本地文稿。账号信息在菜单顶部展示，Log out 位于底部；账户弹窗和设备管理 UI 已移除，底层设备协议保留。服务 URL、自动连接、备份及历史账号迁移边界见 [同步运行说明](design-docs/cloud-sync-runtime.md)。

左下角账号菜单的「帮助」子菜单在登录前后都可用。「联系支持」和「隐私政策」用默认浏览器打开与 Duo 相同的官方页面。点按版本号可复制当前桌面版本。

「设置 → 账号」显示只读邮箱，并提供与 iOS 一致的永久注销。确认框标明邮箱。服务端确认注销后，云端文稿、附件和版本记录被删除，各设备的登录会话失效。设备上已有的本地文稿会保留。桌面版清理该账号的同步缓存，下次登录其他账号时需确认后才会合并本地文稿。

## ChatGPT 与 AI 路径

Settings → ChatGPT → **Sign in with ChatGPT**，在系统浏览器中完成 Nomi 自己的授权后返回。回调页只保留 Continue in Nomi 标题与 Open Nomi 按钮，并自动尝试唤回桌面；实际账号状态以交换凭据和身份验证完成后的 App 为准。等待状态与 Cancel 同行；首次启用订阅显示一次紧凑确认框及 Manage usage 入口，按 [官方 UI/UX 指南](https://developers.openai.com/siwc/ui-ux-guidelines) 保留说明。失败可就地重试或关闭提示，主动取消不显示连接错误；未验证的注册记录保留重试所需 client ID，但不冒充已连接账号。

正式 macOS 包声明 `nomi://auth/complete`，本地开发包声明 `nomi-dev://auth/complete`，两者仅用于唤醒窗口，不接受查询参数、不携带凭据、不导航文稿。OAuth 继续使用 `127.0.0.1` 的 HTTP callback；回调页设置 no-store / no-referrer 与 nonce CSP，并移除地址栏授权参数。参考 [Electron Deep Links](https://www.electronjs.org/docs/latest/tutorial/launch-app-from-url-in-another-app) 与 [OpenAI OSS 登录协议](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)。可管理多个账号、选择账号提供的模型与 reasoning effort；可用性取决于实际账号权限和服务响应，不保证所有账号都可用。

路径为 `React UI → allowlisted preload → ChatGPTHost`。保留 PKCE / state / nonce、回调验证、JWT 校验、刷新与撤销、加密存储及账号偏好；renderer 不拿 token。0.1.0 没有独立 Chat 页面和金融工具，不启动 Codex app-server。provider 已接通 Canvas 与文稿显式 AI 生成；文稿只发送有界的标题、选区和前后文，不接入家庭资料，见 [生成契约](design-docs/canvas-ai-generation.md)。家庭 server 的 SeedX 路径独立。

## 正式发行

0.1.0 的独立 App、DMG、Sparkle 自动检查 / 手动检查、签名与公证流程见 [DESKTOP_RELEASE.md](DESKTOP_RELEASE.md)。工具栏折叠按钮控制文稿内侧列表，保持正文编辑器实例和选中文稿；宽度 / 折叠偏好保留。

## 笔记与无限画布方向

默认入口已落实为 Canvas，可在画布内写长笔记、贴图 / 文件、摆放交互学习块并本地恢复。新建文本默认无标题，标题在顶部直接填写 / 修改 / 清空；双击笔记原位编辑，点击外部或「完成」恢复渲染，放大图标进入弹窗实时预览。所有框支持四边和四角调整宽高并保存恢复，选中时只显示四个角点。工具栏提供形状、连接与吸附；选中对象即显示四边圆形连接点，可直接拖出箭头到另一对象，也可使用连接工具，选中线下方的浮动栏提供端点标记、颜色透明度、线型 / 粗细 / 路径、文字格式和复制 / 层级 / 锁定等菜单；靠近形状显示边界锚点吸附，端点可改接，中间线段可拖动。新增形状 / 多选属性栏、框选 / 组合 / 统一缩放、六种对齐 / 等距排列及移动等间距 / 缩放同尺寸参考线，详见 [选择与布局矩阵](design-docs/canvas-selection-and-layout.md) 和 [连线编辑](design-docs/connector-editing.md)。空白左键拖动框选、空格拖动平移。Alt 临时关闭吸附，Shift 拖动锁轴，方向键微移，置顶 / 置底和复制摆放继续使用同一命令内核。右上「体验样例」可追加 11 项可编辑 / 可下载内容（含三种形状和连线），左下逐项定位；不会重置已有内容。说明与边界见 [画布实现](design-docs/canvas-workspace-runtime.md)。交互 DSL 内核、React 学习工作区与 Swift 计算 conformance 已落地，运行 `pnpm desktop` 后在左侧 Learn 进入；细节见 [运行时说明](design-docs/interactive-learning-runtime.md)。可编辑笔迹、AI 生成、原生编辑与同步仍待实现，参见 [整体设计](design-docs/notes-infinite-canvas.md)。长期支持独立原生 renderer，WebView 是兼容选项；[交互内容修订](design-docs/generative-interactive-content.md) 明确 OpenUI 复用与平台边界。本轮新增 KaTeX 用于受限 LaTeX 渲染，Canvas 原位笔记仍用 textarea 编辑、Markdown / 数学插件预览；Canvas 下方新增「文稿」入口，使用单一富文本、公式、附件与可操作的 DSL 实验，并提供悬停 / 固定目录；Markdown 切换、导入和导出入口暂时移除，底层归档与离线契约保留。详见 [文稿写作与目录](design-docs/notes-authoring.md)。未接 OpenUI 生产依赖。

## 后续边界

完整学习流程 / 笔记 / 信息 hub 模块、跨领域知识模型、个人 / 家庭权限、server 对接和同步均另立计划。本次不删除成熟功能、不启动真实数据采集或 AI 推理、不改变生产服务。

## .nomi 文件包（2026-10-31）

文稿正文及原件现在保存在自包含 `.nomi` 目录包，子文稿在 `children/` 下，画布为同库 `画布.nomi`。既有快照 / 目录自动迁移并保留恢复资料；`workspaces` 是最后接受版本的投影，不再是唯一正文来源。Finder 类型、打开 / 导入和直接编辑规则以 [v1 实现契约](design-docs/nomi-package-format.md) 为准，长期设计见 [设计基线](design-docs/nomi-document-package.md)。

## 文稿保存与输入

桌面主进程负责 IPC 来源校验、文件对话框和窗口操作。Node 工作线程 `documents.cjs` 持有 `DocumentStore` 和 `CloudSyncHost`，串行处理文件包事务、目录监听和恢复，独立读取原件预览。构建和打包需要同时包含主程序与该工作线程。正文和标题保存只向主进程返回版本号。同步观察、比较和队列落盘直接使用工作线程中的已保存快照。标题和同批正文通过 `save-title` 传递，改名仍经过完整的文件包事务和版本检查。

文稿侧栏展开超过 80 行时，仅挂载视口附近的行和选中、聚焦、操作或拖动中的行，避免隐藏菜单参与每次按键。

正文拼音选词期间保留编辑器临时内容，确认后才写入文稿历史。自动保存等待 700 ms，持续输入最长等待 3 秒触发，正在进行的写入结束后再执行。同步的自动检查遇到输入可短暂推迟，最多 3 秒，已到期的上传及手动同步不等。远端改动写回前先询问编辑器版本和输入状态，自动同步遇到组词、未保存内容或保存进行中会延后合并。详见[输入性能记录](design-docs/notes-performance.md)。

## 退出与后台工作

正常退出和更新重启先检查每个文稿窗口的持久保存结果。保存失败会中止退出，保留工作会话。窗口关闭后停止接收新的本机自动化请求，关闭目录监听，取消同步网络请求和剩余的只读扫描，等待已提交到队列的写入和正在读取的批次结束。Electron 在下一轮事件循环继续退出。这里没有强杀计时器。遇到持续不响应需采集主进程栈，区分窗口保存、服务关闭和运行时清理阶段。

### 卡顿诊断

正式版在 `~/Library/Application Support/Nomi/diagnostics/performance.jsonl` 写入本机日志，开发版目录名为 `Nomi(Dev)`。当前文件和上一份 `.1` 各限 512 KiB，新文件权限为 0600。只记录 UTC 时间、版本、进程号、固定事件名、耗时、常驻内存和 Node 活跃资源计数。计数不能代替系统级句柄清单。日志不含文稿内容、标识、文件路径或原始错误，不自动上传。写入失败时暂停一分钟再试，不阻止保存或退出。

按进程号从 `start` 开始看。目录核对和退出各阶段记录 `begin`，超过 5 秒记录 `slow`，结束记录 `done` 或 `failed`。若卡在退出，先看 `quit.flush` 和 `quit.veto`，再看 `quit.automation`、`quit.sync`、`quit.documents`、`quit.chat` 哪项尚未结束。`quit.ready` 表示即将继续退出，`quit.final` 只表示收到 Electron 的 quit 事件，进程仍可能停在后续原生清理。

平时还可对照 `renderer.unresponsive` / `responsive` / `gone`、`sync.slow` 和 `update.*`。主循环计时器延迟至少 2 秒时，恢复后才会出现 `loop.delay`，休眠也可能造成延迟。若仍卡住，在活动监视器核实主进程路径和进程号后选择「取样进程」，保留卡住时刻和附近的日志。取样可能含私人路径，分享前需脱敏。

## 长文性能验证

`node scripts/check-library-performance.mjs` 用临时大资料库分别测量首次本地读取、附件、后台核对、同步读取和保存。跨越原 60 秒缓存期限的模拟轮询和同步读取须保持文稿包文件打开次数为零。

`pnpm profile:notes --library` 用 1,200 篇合成文稿分别测量标题和正文的中文组合输入、直接输入及持久化结果。

`pnpm profile:notes` 使用生产模式 Electron 和独立合成库测长文 / 混排的打开、输入、滚动、撤销和保存，另测真实 `.nomi` 文件包读写。报告、CPU profile 与截图保留在 `.artifacts/notes-performance/`；不使用现有文稿。方法、结果和容量边界见 [长文与混排性能](design-docs/notes-performance.md)。

### 紧凑导航与更新入口（下一版本）

桌面顶部工具栏高 40px，macOS 窗口按钮垂直居中。侧栏默认宽 260px，支持拖宽、键盘微调与整栏折叠。文稿分组折叠后，顶部主入口与底部账号保持可用。macOS 侧栏底部整行打开账号菜单，从中选择「设置」，也可直接按 ⌘,。折叠整栏后，顶栏显示全局搜索与账号。设置页左上角可以返回之前的文稿或画布。移动布局保留带文字的导航抽屉。

macOS 的 Nomi 菜单依次提供关于、设置（默认 ⌘,）、检查更新和退出登录，随后保留系统服务、隐藏和退出操作。正式版从菜单或通用设置手动检查更新时打开独立原生窗口。找到新版后可选择跳过、稍后提醒或安装，也可勾选后续自动安装。已经是最新版本时，提示框显示当前版本号。

开启自动检查后，正式版启动 30 秒后检查一次，已知有新版时启动即复核。随后每 15 分钟静默检查，切回前台或唤醒时距上次检查超过 5 分钟就补查，网络恢复时立即补查。在「设置 → 通用 → 更新」可查看上次检查时间。

下载窗口与顶栏的圆环共用 Sparkle 字节进度。手动安装完成下载和验签、保存文稿后直接重启。仅开启自动检查时，发现新版显示下载入口。另开启自动安装时，后台静默下载，等待所有窗口保存完成且输入法结束组字后自动重启。保存失败保留重试入口。开发构建不连接更新源。

设置页始终展示分类导航，不显示折叠 / 打开导航按钮，切换侧栏快捷键（默认 ⌘B / Ctrl+B）不折叠设置导航；进入设置不覆盖文稿页的折叠偏好。窄屏分类改为顶部横排，保持可访问。

### 启动位置与画布导航

首次启动进入文稿；后续恢复上次有效页面（包括文稿选择、设置分区和内嵌画布）。显式文稿打开链接优先，失效页面回退文稿。位置只保存在当前运行环境的本地偏好中，开发版与正式版不共用。文稿内嵌画布进入导航历史，默认用 Cmd/Ctrl+[ 返回所属文稿，Cmd/Ctrl+] 再次进入；Close / Esc 同样退出。

## 本机 MCP

macOS 首次运行自动在 `~/.local/bin` 安装 [CLI](../apps/cli/README.md)。正式版运行 `nomi note list` 或 `nomi mcp`，开发版运行 `nomi-dev note list` 或 `nomi-dev mcp`。两版独立，使用 App 内置运行时。终端和 MCP 客户端需能在 PATH 找到相应命令。

Settings → MCP 可显式启用本机文稿工具、限制只读、复制客户端连接配置。默认关闭，正式 / 开发分别授权；文稿访问需保持对应的 App 打开。提供文稿 / 内容块 CRUD、搜索与选区、精确编辑、批量事务、属性与集合、画布、图片处理、共享引用、导入导出及桌面回收站恢复，共 38 个工具。详情与验证见 [本机文稿 MCP](design-docs/local-mcp.md)。`pnpm build` 构建并携带适配器，`pnpm smoke:mcp` 使用隔离 Electron 与真实 MCP 客户端。
