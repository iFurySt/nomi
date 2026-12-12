# Duo 正文表格的表头行与表头列

用户希望选中表格后能分别控制首行与首列，和 macOS 的表头显示一致。

- 点单元格后，在键盘工具栏的「表格操作」菜单顶部放两个原生勾选项。默认只突出首行。两个开关可连续点按并即时预览，行列手柄保留插入、删除和拖动。[首行、双表头与首列](../../generated/verification/mobile-documents/duo-table-headers.png)
- `ManuscriptFormat.swift`、`ManuscriptEditor.swift` 和 `ManuscriptPreview.swift` 传递当前表格状态。表头用半粗体与淡底，交叉格只着色一次。子文稿集合的表格沿用原有交互。
- `Reader/tableEditing.js` 复用桌面 `readTableLayout`。只消费紧邻正文表格的有效注释，保留原始列宽与分隔行。拖动或粘贴后表头仍按首行、首列显示。最初重绘整个表格会在第二次切换时关闭菜单，改为在 `reader.jsx` 原位更新，补偿注释长度对后续编辑位置的影响。
- Duo 模拟器通过 37 项文稿渲染、2 项搜索及 3 项语言测试。覆盖四种表头组合、只读、保留光标和输入框、切换后编辑相邻表格、列宽、拖动、矩形粘贴、转换为文本和原样显示示例注释。外屏正向通过表格插入与保存测试，以及菜单连续切换、保存、重启核对勾选状态的界面测试。
- [Duo 七种姿态](../../generated/verification/mobile-documents/duo-table-header-poses.png)均核对了表头和菜单勾选。覆盖外屏正向、左横、右横和内屏正向、倒竖、左横、右横。展开切到内屏左横时旧菜单收起，在此姿态重新启动并完整跑通点选、连续切换和保存重开。模拟器使用硬件键盘，未做真机或屏幕键盘遮挡验证。
- 桌面端 WritingTable 和 tableOutput 共 12 项测试通过。未变更桌面代码，未发布或安装真机。
