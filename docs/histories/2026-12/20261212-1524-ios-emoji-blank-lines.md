# Duo 完整显示目录 Emoji 和桌面文稿空行

用户反馈同步文稿的侧栏 Emoji 右边被裁切，文末还出现两行桌面端不可见的 `&nbsp;`。

- `apps/ios/Sources/ManuscriptIconView.swift` 保留统一的图标位，让彩色 Emoji 按自然尺寸居中。修复前，单行标题旁的圆脸在三倍渲染测试中只有 47 × 56 像素。新测试核对黄色区域的宽高，防止再次裁边。
- `apps/ios/Sources/ManuscriptPreview.swift` 将含独立不换行空格实体的文稿交给离线 Markdown 排版。原来基础文本路径直接展示实体源码。`apps/ios/Reader/reader.jsx` 将解析后仅含不换行空格的段落映射到可编辑空行，保留其源码范围。聚焦不写回，输入替换占位符，退格合并时不把占位符带到上一段。代码和转义文本保留字面含义。没有迁移或改写用户文稿。
- 补充 `apps/ios/Tests/ManuscriptIconTests.swift` 和 `ManuscriptRenderingTests.swift`，更新 `apps/ios/README.md`、`docs/UIUX_REFERENCE.md`。

Duo 模拟器外屏正向、左横、右横和内屏正向、倒置、左横、右横逐一运行 6 项专项测试，全部通过。覆盖图标加载、渲染边缘、占位段落、空行定位、输入、退格和撤销。开发版已安装到配对 Duo，折叠正向真机对照同一文稿修改前后的侧栏与文末，确认图标两侧完整，末句保留且两行实体源码消失。其余六种姿态仅在模拟器验证。

完整回归初次在报告生成前关停了模拟器，冷启动复跑时原有图片测试未取得前台窗口。窗口就绪后重新运行文稿渲染和图标两个测试类，37 项全部通过，Xcode 成功输出测试报告。
