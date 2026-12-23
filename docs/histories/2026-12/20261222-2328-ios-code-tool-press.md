## [2026-12-22 23:28] 收紧 Duo 代码块按钮的按压底色

### 执行环境

Codex（GPT-6），macOS / Xcode，iOS WKWebView。

### 用户诉求

> 代码块折叠箭头按下时底色贴着左边和上边。参考 macOS，缩小内间距，在四周留白。

### 改动与原因

- 在 `apps/ios/Reader/codeSection.css` 中把折叠、换行和复制按钮的按压底色独立绘制，沿用桌面端的 28 × 28 尺寸。四边各留 8 pt，保留 44 × 44 pt 点击区域、图标位置、工具栏高度及复制分隔线。关闭这些按钮的 WebKit 默认点按高亮，避免重复覆盖。
- 更新[界面规范](../../UIUX_REFERENCE.md)。在 `ManuscriptRenderingTests.swift` 中检查三种宽度下按钮尺寸和留白，在 `ManuscriptTests.swift` 中从高亮外的留白处点击折叠按钮。

### 验证

- 使用隔离的测试文稿在 Duo 模拟器按住箭头，分别检查折叠外屏竖屏、横左、横右和展开内屏竖屏、倒竖屏、横左、横右。七种姿态下高亮均与边框分离，展开和折叠两种箭头均保持居中。[折叠时按住箭头的截图](../../generated/verification/mobile-documents/duo-code-press.jpg)
- 三项代码块渲染测试和一项重开文稿界面测试通过。点击按钮左侧约 4.4 pt 处可折叠，换行、语言、标题、复制和重开后的展开操作正常。本次未安装真机。
