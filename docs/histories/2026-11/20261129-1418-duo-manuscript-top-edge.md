# Duo 正文滚动到屏幕顶边

用户在左右旋转及折叠小屏上发现，滑动中的半行文字在屏幕顶边下方就被截断。原先只有工具栏横排在顶部时，正文滚动区域才延伸到顶部安全区，侧置工具栏仍沿用系统导航背景与滚动边缘效果。

Duo 现在按同一规则布局原生文本、Markdown 和多块文稿。阅读与编辑时，滚动区域都延伸到窗口顶边，页首的安全距离放在文稿内容里，随文字滚走。浮动工具栏共用透明的导航背景。实现位于 `ManuscriptEditor.swift` 与 `NomiMobileApp.swift`。

Duo 模拟器逐一滚动同一篇长 Markdown 文稿，在折叠外屏的 0°、90°、270° 和展开内屏的 0°、90°、180°、270° 均测到正文笔画抵达截图最顶行。展开内屏左右横放还分别在目录展开、收起后复测。[七种姿态的屏幕顶部截图](../../generated/verification/mobile-documents/duo-document-top-edge.png)

`testDocumentScrollsBehindFloatingButtons` 新增原生阅读、输入及 Markdown 滚动前后的顶边断言，替换原先只检查宽竖屏与目录按钮相对位置的条件。模拟器专项测试通过。开发构建已安装到配对 Duo，七向滚动验收在模拟器完成。
