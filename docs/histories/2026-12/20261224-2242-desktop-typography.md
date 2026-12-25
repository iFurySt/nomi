## 2026-12-24 22:42 | 校准桌面工作台的字号和间距

Codex · GPT-6 · macOS / Electron

用户希望回看 iOS 观感优化方法，结合优秀桌面产品的实践，适当缩小 macOS 字号，统一侧栏与全局间距，并抽取可复用的配置。

### 同文对照

沿用 [Duo 阅读评估](20261213-1516-reading.md) 的方法，在隐藏窗口加载同一份中英混排合成文稿。用 CSS 实测字号、行高、段距及首屏可见项数，并核对截图。保留 [Spectral、苹方和光标度量](20261215-2235-app-typography.md)。

- [Apple 的字号与层级](https://developer.apple.com/design/human-interface-guidelines/typography) 用作桌面控件可读性参考。[Linear 的导航调整](https://linear.app/changelog/2026-03-12-ui-refresh) 提供侧栏主次与跨页一致性的参考。[Notion 的页面布局](https://www.notion.com/help/writing-and-editing-basics) 将字号与栏宽分开处理。实际像素值按 Nomi 样稿校准。
- [调整前](../../generated/verification/20261224-desktop/before.png) · [调整后](../../generated/verification/20261224-desktop/reading.png) · [深色](../../generated/verification/20261224-desktop/dark.png)。1280 × 788px 内容视口，240px 侧栏。文稿树间距从 34 + 3px 收到 28 + 2px，完整可见条目从 18 条增到 23 条。树中文字从 12px 调到 13px，与路径和设置导航一致。侧栏标题从 15px 调到 14px。
- 标题从 32/42px 调到 28/38px，正文从 17/26px 调到 16/25px，段距从 18px 收至 16px。最大正文宽度从 688px 调到 656px，约可排 41 个全角字符。收紧三级标题、普通列表、待办、表格、目录和交互块。标题图标与加载骨架跟随正文几何。
- 搜索、菜单、选择器、通用弹窗、设置、AI 对话、集合、属性、历史、画布工具和翻译浮窗复用统一层级。设置单行最低 40px，宽窗标题下 24px，组间 20px。保留原生标题栏和外侧图标栏命中区、栏宽偏好、搜索虚拟滚动尺寸、代码字体及画布坐标。

### 实现与边界

- [全局配置](../../../packages/ui/src/desktop-metrics.css) 由 `styles.css` 引入。组件选用 `--ui-*` 或 `--prose-*`，粗指针和窄窗覆盖同一组变量。入口涵盖 `writing/writing.css`、`writing/notes-loading.css`、`writing/note-chat.css`、设置与控件样式、`canvas/canvas.css`、`translation-panel.css`。
- Electron 与 Web 共用 renderer。未新增设置开关，未修改 iOS 排版、离线导出格式、个人缩放或文稿数据。规范见 [UIUX 参考](../../UIUX_REFERENCE.md#桌面字体) 和 [桌面设计](../../design-docs/desktop-design.md)。

### 验证

- `pnpm check`、`pnpm build`、开发包身份和后台脚本检查通过。默认单测扫描到旧构建副本，其中一份测试缺少示例文件。使用 `pnpm test --exclude '.artifacts/**' --maxWorkers=3 --testTimeout=15000` 验证当前源码，89 个文件共 665 项通过。
- 增强 `check-notes-navigation.mjs`、`check-notes-enter-format.mjs`、`check-notes.mjs`、`check-settings.mjs` 的字号、行距、栏宽、预览、表格和控件断言。完整 Notes、两种导航路径、600 条搜索结果、九个设置分类的 1200 / 760 / 390px 窗口检查通过。首轮命中旧的表格内距和选项行高断言，核对实际样式并更新期望后重跑通过。
- 光标、模拟输入法、块选区、空行、斜杠菜单、图标、目录、只读待办、代码、属性、集合、表格拖动、AI 对话、交互块、画布生成与浮层、内嵌画布、28 种图形、翻译、快捷键、登录界面、更新与悬停提示专项通过。用构建样式复核浅色、深色和 125% 缩放。
- 按当前工作目录完整路径及 bundle ID 核对开发版，正常退出后在后台启动并确认未激活。使用合成数据隔离验收，未操作正式版、真实文稿或真实账号。未验证实体键盘输入法和真实触控设备。

### 23:08 参考桌面截图调整窗口、导航与菜单

用户要求先提交推送排版，再参考 ChatGPT 桌面工作台、弹出菜单与设置的紧凑布局。已核对远端 main 指向排版提交 `096df79`。第二轮采用合成文稿验证，用户参考截图及其中的个人信息未写入仓库。

- 在 `components/Shell.tsx`、`styles.css` 和 `writing/ResizableNotesLayout.tsx` 中让 Electron 的图标栏与侧栏连成同一背景，取消外框。宽窗的顶栏和文稿树共享实际栏宽。折叠按钮靠近系统按钮，前进后退靠近分隔线。全局搜索在图标栏显示当前快捷键提示，文稿搜索仍在树顶。Web 保留内嵌工作区和页头。
- 在 `desktop-metrics.css` 和 `writing/writing.css` 中统一菜单、文稿和设置选中项的圆角，深浅色共用语义颜色。设置内容宽度上限由 680px 放宽到 720px，大窗顶部留白由 28px 增至 48px。保留文稿字号和每行高度。
- [调整前](../../generated/verification/20261224-desktop/reading.png) · [调整后](../../generated/verification/20261224-shell/reading.png) · [深色](../../generated/verification/20261224-shell/dark.png) · [操作菜单](../../generated/verification/20261224-shell/menu.png) · [设置](../../generated/verification/20261224-shell/general-1200.png)。相同 1280 × 788px 视口仍能完整显示 23 条文稿，正文 16/25px，最大宽 656px。
- 更新 `check-notes-navigation.mjs` 的顶栏对齐、折叠与全局搜索入口断言，覆盖 160 / 240 / 480px 文稿树。更新 `check-settings.mjs` 的正文宽度、留白和分栏断言，`check-shortcuts.mjs` 增加改键与重载后的图标栏快捷键校验。九类设置在 1200 / 760 / 390px、完整导航和 600 条搜索、更新提示、快捷键、悬停提示、目录与图标均通过。
- `pnpm check`、`pnpm build`、同上源码单测 665 项、`pnpm smoke:desktop`、开发包和后台脚本检查通过。桌面冒烟的隔离环境未注册云同步处理器，未验证线上同步。按路径及包标识正常重启开发版，确认在后台运行。未操作正式版，未使用真实资料库或前台系统按钮。

### 23:26 合并桌面工作台侧栏

用户希望移除左侧图标条，顶部只放 New note 和 Canvas，下方的 Notes 分组在悬停时显示箭头及操作，允许整组折叠。

- [文稿](../../generated/verification/20261224-sidebar/reading.png) · [悬停](../../generated/verification/20261224-sidebar/hover.png) · [折叠](../../generated/verification/20261224-sidebar/collapsed.png) · [画布](../../generated/verification/20261224-sidebar/canvas.png) · [深色](../../generated/verification/20261224-sidebar/dark.png)。沿用 1280 × 788px 合成文稿视口。两项主操作和固定底部账号占用纵向空间，可见完整列表项从 23 条变为 18 条。默认横向占用由 44 + 240px 变为 260px，保留已保存栏宽与正文排版。
- Shell、SettingsSidebar 与 ProfileMenu 将全局搜索、账号和设置归入侧栏。进入设置后可返回原视图。更新进度移至顶栏。NotesLibrary、NotesWorkspace、Notes 和 ResizableNotesLayout 复用同一文稿树。悬停、键盘聚焦和触屏可访问搜索与新建。分组折叠单独记在本机，不改写正文、修订号和子文稿展开状态。未新增文稿操作或更改 CLI、MCP、iOS 及存储协议。
- 桌面启动检查改为验证新导航。首次画布恢复测试发现损坏数据被文稿错误页接管，已交还画布处理。首级图标靠近左边缘后，提示按 8px 安全距离避让。按新界面更新提示、导航、图标和设置断言。
- 类型、构建、665 项源码单测、完整桌面回归、九类设置、快捷键、更新、悬停提示、文稿图标、大纲、输入同步和两种导航测试通过。新增覆盖分组悬停与键盘操作、跨页折叠、文稿与画布切换、设置返回和修订号不变。后台正常重启开发版并核对身份。限隔离窗口与模拟输入，未在真实触屏验证，未修改正式版或真实资料库。

### 2026-12-25 10:08 顶栏折叠图标

用户希望左上角的折叠按钮更接近截图中的小尺寸图标，并确认参考图标库。OpenAI 公开的 [Apps SDK UI 图标](https://github.com/openai/apps-sdk-ui/blob/main/src/Icons.mdx)中有形状相近的 [Sidebar](https://github.com/openai/apps-sdk-ui/blob/main/src/components/Icon/svg/Sidebar.tsx)。公开资料无法确认截图中客户端的内部依赖。

- 根据用户给出的 2 倍截图，在 `components/Shell.tsx` 用圆角矩形和分隔线绘制图标。原 Lucide PanelLeft 外轮廓约 15 × 15px，现为 13 × 11px，描边由 1.5px 调至 1px。`styles.css` 仅减淡默认状态。继续使用现有按钮、快捷键与无障碍标签，未引入新依赖。
- [2 倍渲染对照](../../generated/verification/20261225-sidebar-toggle.png)使用隔离窗口和合成内容。检查浅色、深色和悬停态。扩充 `check-notes-navigation.mjs`，展开和收起时均核对图形尺寸、34px 点击范围和展开属性。类型检查、构建、开发包校验、导航回归及后台脚本检查通过。
