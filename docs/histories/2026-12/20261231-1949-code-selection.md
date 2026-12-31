# Duo 代码块选框与备注

用户希望去掉选中代码块时突出的蓝色外框，参考图片选择与 macOS 代码块，并补回第一行备注的左侧间距。

## 改动

- 经[同文对照](../../design-docs/typography/code-selection.html)确认，Duo 原生底栏模式下，代码块退出通用蓝色外框规则。选中时仅将 1 pt 灰边的前景色占比从 10% 提升至 32%，圆角 8 pt。图片和桌面样式不变。
- 折叠按钮移到底栏后，原先由它撑开的空间也随之消失。Reader 的代码块标题行独立保留两侧各 16 pt 内距、高度 44 pt，窄屏和英文编辑时不再预留隐藏按钮的列。
- 同步设计规范、内容块操作说明、排版工作台样稿和源码索引。对照页保留调整前的蓝框，右侧展示当前样式。

## 验证

- Duo 模拟器的 ManuscriptRenderingTests 代码块专项 9 项通过。新增 testNativeCodeSelectionAcrossDuoViewports，逐一覆盖外屏竖向、左横、右横，内屏展开、倒置、左转、右转和左右分屏。检查选中与取消、尺寸稳定、长短备注、英文空备注和窄至 260 pt 的标题行。折叠滚动测试改为测量可见标题行，避免使用隐藏按钮的零坐标。
- 核对同文 WKWebView [深色](../../generated/verification/mobile-documents/duo-code-selection-dark.png)与[浅色](../../generated/verification/mobile-documents/duo-code-selection-light.png)截图。工作台两种外观、三种备注、七种姿态及分屏共 48 组布局检查通过，排版快照已刷新并核对。
- 当前工作区开发构建 1.3.2（55）及签名校验通过。构建号仅用于本次开发包，包含工作区的并行开发内容。Duo 已配对但离线，覆盖安装未完成，未在真机回查版本或手动验收。
