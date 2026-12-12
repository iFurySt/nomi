# Duo 代码块空标题

用户希望未命名的代码块标题栏留空，点按时去掉蓝色外框。

- 在 `apps/ios/Reader/codeSection.jsx` 取消中英文占位文字，保留标题输入区与辅助功能名称。仅对 `codeSection.css` 的标题输入框去掉 WebKit 默认轮廓，光标使用文字颜色。未修改已有标题、代码内容、围栏元数据和其他工具按钮。[点按空标题的效果](../../generated/verification/mobile-documents/duo-code-empty-caption.png)
- 同步 iOS README 和界面参考。在 `ManuscriptRenderingTests.swift` 校验未命名、锁定、焦点样式及辅助功能标签，在 `ManuscriptTests.swift` 检查空占位并保留点按后的截图。
- Duo 模拟器深色模式逐项查看外屏正向、左横、右横和内屏正向、倒竖、左横、右横，七种姿态的空标题均无占位文字，语言、换行和复制操作可见。外屏正向和左横另核对点按后的外观。展开初次截图时正文仍在加载，重新展开并等待渲染后核对内屏左横。
- 两项代码块渲染测试通过。旋转截图时编辑状态退出，停止当次输入流程。恢复外屏正向单独运行 `testCodeBlockControlsPersistAcrossLaunches` 通过，核对空标题点按、输入、换行、折叠、复制、重启后标题保留。模拟器使用硬件键盘。真机开发包构建和签名校验通过，未安装或发布。
