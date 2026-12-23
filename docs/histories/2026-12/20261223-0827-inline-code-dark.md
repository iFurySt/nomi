## [2026-12-23 08:27] 统一 Duo 和 macOS 深色文稿的行内代码

### 环境与诉求

Codex（GPT-6），Xcode / Duo 模拟器、macOS / Electron。用户选定 B 方案，希望两端的短变量与长表达式都容易辨认，保留中性灰配色。

### 实现

- 在 `ManuscriptPreview.swift` 和 `packages/ui/src/writing/writing.css` 给深色文稿的行内代码使用 #37373A 底色和 #F4F4F5 字色，保留链接颜色。每行独立绘制圆角，排除多行代码块。桌面编辑与保留原文的 Markdown 预览使用同一规则。
- 在 `ManuscriptTypography.swift`、`ManuscriptInput.swift` 和 `ManuscriptEditor.swift` 用隐藏的反引号留出间距，TextKit 按视觉行绘制。切换外观时更新排版，输入法组字期间推迟更新。原始 Markdown 和选区偏移不变。
- [阅读样式约定](../../UIUX_REFERENCE.md)已同步。浅色与增强对比度保持原样，无文稿格式、同步或 MCP 接口改动。

### 验证

- `NomiMobileTests/ManuscriptRenderingTests` 全部 45 项通过，含深浅色、原生选区、富文稿聚焦、链接、折行与多行代码隔离。使用相同测试段落并列检查原生与富文稿，[Duo 模拟器截图](../../generated/verification/mobile-documents/duo-inline-code-dark.jpg)覆盖外屏竖放、横左、横右和内屏竖放、倒竖、横左、横右。已在配对的 Duo 真机上覆盖安装当前工作区的开发版 1.2.1（44），并回查应用列表。七种姿态的视觉核对在模拟器完成。
- `pnpm build`、`node scripts/check-desktop-dev.mjs`、`node scripts/check-notes-code-block.mjs` 通过。后台 Electron 验证窄窗口、编辑样式与只读 DOM 样式、浅深外观和代码块。[桌面截图](../../generated/verification/20261223-mac-inline-code-dark.png)。已在后台正常退出和重启当前仓库的开发版。
