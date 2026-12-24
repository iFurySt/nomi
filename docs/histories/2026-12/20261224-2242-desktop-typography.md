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
