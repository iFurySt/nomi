# 统一桌面与 Web 内容操作栏

用户希望所有同类操作栏都采用文稿图片浮栏的视觉与交互规则。

- 在 `packages/ui/src/components/action-bar.css` 统一浮层、按钮行、紧凑尺寸、分隔线、悬停、选中与键盘焦点。文字、图片、公式、链接、附件、交互块、内嵌画布和独立画布复用样式。代码、表格、集合与翻页操作沿用所在区域的外框。大图比较保留深色背景。规范见 [UIUX 参考](../../UIUX_REFERENCE.md)。
- 文稿菜单压缩图标使用现有 16px 菜单尺寸，浮栏保留 17px。更新 `scripts/check-note-images.mjs`。在 `scripts/check-notes.mjs`、`scripts/check-canvas.mjs` 增加实际渲染尺寸与圆角检查。
- 文稿回归暴露共享侧栏在从画布返回时会提前写回旧选中项。在 `packages/ui/src/pages/Notes.tsx` 监听 popstate，在恢复页面前读取目标，保留 hashchange 入口。已复测失效选中项、前进后退与侧栏切换。未改变文稿内容、同步协议或 MCP 操作。
- 类型检查、构建、开发包身份检查、文稿、画布、侧栏导航以及附件、图片、公式、集合、链接专项测试通过。隐藏 Electron 窗口检查了浅色、深色和窄窗截图，开发版已后台重启。未修改 iOS，未发布正式版。
