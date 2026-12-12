# Duo 正文表格对齐 macOS 外观

用户希望 iOS 正文表格和 macOS 编辑器的样式一致，表头切换后也要有清晰的层次。

## 改动

- 对照桌面端 `packages/ui/src/writing/writing.css` 和主题色，将原先散落在 `ManuscriptPreview.swift` 的正文表格样式集中到 `apps/ios/Reader/tableEditing.css`。使用 8 pt 圆角、单层细分隔线、半粗体表头和浅底色，交叉格只着色一次。[浅色和深色效果](../../generated/verification/mobile-documents/duo-table-style.png)
- 单元格上下留 11 pt、左右留 15 pt，最小行高 46 pt。移动端文字默认 16 pt，随系统字号放大。只读和输入共用排版，圆角画在单元格上，保留行列手柄的触摸区域。
- `reader.jsx` 和 `tableEditing.js` 按自动列数计算最小宽度，让窄表用满正文可用宽度，保留手动列宽，超宽时在表内横向滚动。拖动浮层保留表头颜色。未调整集合表格、桌面代码或文稿格式。
- 更新 iOS README、UIUX 参考与表格执行计划。

## 验证

- Duo 模拟器通过 38 项文稿渲染测试。新增 `ManuscriptRenderingTests.testTableAppearanceAndEditingGeometry` 检查只读和编辑布局、圆角和边框、对齐、聚焦前后位置、手柄命中、指定列宽和动态字号。
- 外屏正向使用硬件键盘，通过 3 项界面测试，覆盖行列长按拖动、表头连续切换与保存重开、插表后聚焦首格与保存。未验证真机或软键盘遮挡，未安装到真机或发布。
- [七种姿态的浅色和深色截图](../../generated/verification/mobile-documents/duo-table-style-poses.png)均使用同一份测试文稿，包含双表头三列表格及仅首列表头的两列表格。外屏正向两表均贴合正文宽度，左横和右横均避开侧边工具栏。内屏正向和倒竖的表头底色、边框与间距一致，左横和右横在展开侧栏后两表均完整显示。七种姿态均未见裁切。
