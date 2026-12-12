# Duo 读取桌面表格列宽并统一公式选区

用户反馈桌面表格的列宽注释在手机中显示成正文，同一个字母在独立公式和单元格内选中时留白不同。

- 旧版把注释和表格作为两个独立节点。WebKit 测试中，指定首列 316 的三列表格显示为三列各 102，删除和转文字后注释仍留在正文。将桌面已有的列宽读写规则提取至 `packages/ui/src/writing/tableMarkdown.ts`，供 `WritingTable.ts` 和移动端共用。`apps/ios/Reader/tableEditing.js` 和 `reader.jsx` 将紧邻表格的有效元数据并入表格源范围，单元格仍使用原始偏移。移动列同时移动列宽，粘贴扩列使用自动宽度。纯文本转换只取一次公式内容。
- `ManuscriptPreview.swift` 消除行内文字行高给公式框带来的额外留白。原先单字母行内公式上、下留白约 8.9 和 7.9 pt，独立公式约 2 pt。现在统一以 MathML 排版边界向四边留 0.25 em。同步更新移动端 README 和界面规范。
- `ManuscriptRenderingTests` 先重现两个问题，修复后 35 项通过，覆盖只读、编辑偏移、插删列、拖动后重开、扩列、删除和转换、代码示例、行内与独立公式及嵌套分数的实时预览。桌面表格测试 8 项、类型检查和构建通过。确认开发版已保存后重启，只读核对表格未露出注释，恢复原页面。
- Duo 模拟器用隔离文稿逐项点按。折叠正向、左横、右横和展开正向、倒置、左横、右横均按列宽显示并能选中公式。折叠正向横滑可见末列。展开正向对照[独立公式](../../generated/verification/mobile-documents/duo-widths-block.png)和[单元格公式](../../generated/verification/mobile-documents/duo-widths-cell.png)，两处选框宽高差均在 1 个截图像素内。开发构建已安装到配对 Duo，未在真机操作个人文稿。
