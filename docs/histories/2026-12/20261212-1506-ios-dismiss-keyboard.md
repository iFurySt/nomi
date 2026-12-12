# 文稿固定阅读比例，键盘浮栏增加收起按钮

用户在 iPhone 上双指放大文稿后难以移动页面，希望禁用缩放，并在格式浮栏右端直接收起键盘。

`apps/ios/Sources/ManuscriptPreview.swift` 原来允许 WebKit 忽略页面的最大比例，旧界面测试也要求双指张开后标题变宽。现在阅读器遵守固定的视口比例并关闭缩放回弹。富文稿和 `ManuscriptEditor.swift` 中的原生正文仅关闭捏合识别器，保留滚动、选字及系统字号设置。

`ManuscriptFormat.swift` 将收起键盘按钮放在翻页区域右边，和插入、文字样式两页共用玻璃胶囊。按钮与工具之间有细分隔线，点击区为 52 × 44 pt。沿用完成编辑的保存和错误处理，保留侧边的完成入口。补充中英文辅助功能标签和[外屏截图](../../generated/verification/mobile-documents/duo-dismiss-keyboard.png)。

`UITests/ManuscriptTests.swift` 的 `testTappingBodyAndTableKeepsReadingScale` 在折叠正向模拟器内编辑正文和表格单元格，分别用新按钮关闭，双指放大和缩小后核对标题宽度，重新打开确认两处输入仍在。该测试通过。开发版已安装到配对 Duo，折叠正向真机使用隔离富文稿，横滑至文字样式页并点右端按钮，键盘与工具栏收起，正文位置保留。已恢复日常资料库。

Duo 模拟器的外屏正向、左横、右横及内屏正向、倒置、左横、右横均通过 `testPinnedKeyboardDismissal`。逐一检查按钮在工具栏右侧、翻页后未移位、点击能收起键盘且保留文字。内屏右横的第一轮截图未能确认翻页效果，改用明确的左右坐标拖动并校验粗体按钮中心位于分页视口内，在内屏倒置和右横复测通过。双指手势及表格重开专项仅在折叠正向模拟器执行。
