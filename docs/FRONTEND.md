# 前端协作说明

Nomi 当前维护 Electron / Web 工作台和 SwiftUI 文稿客户端。产品定位见[个人工作台规格](product-specs/personal-workbench.md)。

修改界面先读 [UIUX 参考与标准](UIUX_REFERENCE.md)。新增文稿操作时，按[文稿编辑与选择](design-docs/editor-patterns.md)查找现有组件、示例截图与回归测试。更改共用样式时同步核对复用它的其他入口。

## Electron / Web

- `apps/desktop` 与 `apps/web` 组合 `packages/ui` 的同一 React renderer；共享契约在 core，host 能力通过 platform 适配。
- 桌面迁入自 AIFi 当前工作区，复用布局、主题和编辑能力；0.1.0 主入口收敛为 Canvas / 文稿，删除金融页面、Learn 独立页与 Data 设置。
- 桌面运行、ChatGPT 登录、测试、数据目录与迁入边界以 [DESKTOP.md](DESKTOP.md) 为准；设计细节参考 [桌面设计基线](design-docs/desktop-design.md)。
- `pnpm dev:desktop` 启动开发桌面；`pnpm build && pnpm desktop` 验证构建版本；ChatGPT 能力只在桌面开放。
- 可见文字、助手定位和新模块围绕个人工作台展开；当前本地金融工具不应被描述成已经可读所有个人或家庭资料。

## 笔记与 GenUI 协议

未来交互块由平台中立的组件 catalog、状态、表达式 / 动作和能力接口定义。首批 React / TypeScript 是参考实现，SwiftUI / UIKit / Compose 可独立实现相同语义；不把 WebView、CSS 或 React 状态作为原生客户端的必要契约。React 的第一轮已提供 Learn、通用组件映射、SVG 图表、KaTeX、定义编辑 / 导入导出和独立本机学习状态；学习页及公式依赖按路由加载。`pnpm smoke:learning` 验证真实 App 的交互、持久化和错误路径。默认 Canvas 已提供平移 / 缩放、长笔记 Markdown / LaTeX 编辑与聚焦视图、附件和交互块；结构 / 附件在 IndexedDB 保存，`pnpm smoke:canvas` 验证默认主界面与恢复。详见 [画布实现](design-docs/canvas-workspace-runtime.md)。Swift 已有计算 conformance，原生交互块 UI、手写与 OpenUI 文本前端待实现。详见 [本轮运行时](design-docs/interactive-learning-runtime.md) 与 [GenUI 与跨端 DSL](design-docs/generative-interactive-content.md)。

## 云同步入口

Nomi 登录为可选能力，登录后自动同步；未登录仍可本地编辑。左下角入口通过默认浏览器登录网站并用 App Link 返回，已登录显示静态账号信息，菜单底部直接 Log out，无账户弹窗或设备界面；Settings → Account 展示登录邮箱并提供永久注销，Cloud Sync 提供 Base URL 设置，仅在需要选择云库或确认跨账号合并时提供相应入口，ChatGPT 连接留在其独立设置。新界面与 host 边界按 [云同步设计](design-docs/cloud-sync.md) 开发。[SwiftUI 移动文稿](../apps/ios/README.md) 使用同一文稿协议。Duo 折叠外屏展开目录时，个人和搜索位于新文稿上方。内屏的搜索和个人位于目录右下角。六种布局及竖屏遮罩的点击行为见 [Duo 文稿操作栏规范](UIUX_REFERENCE.md#duo-文稿操作栏)。
