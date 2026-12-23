## [2026-12-23 20:36] Duo 代码块使用 iOS 系统菜单

### 环境与诉求

Codex（GPT-6），Xcode / Duo 模拟器。用户希望代码块「…」与文稿操作菜单有一致的系统外观和交互。

### 实现

- 在 `apps/ios/Reader/codeSection.jsx` 和 `codeSection.css` 移除自绘下拉层，保留原来的 44 pt 触控区域、语言选择与复制入口。
- `reader.jsx` 传递当前按钮在文稿中的位置和两项开关状态。`ManuscriptPreview.swift` 在每次点按时创建临时按钮，由 UIKit 呈现带图标和勾选状态的菜单。点选后只对发起请求的代码块生效，重复请求和文稿切换后的旧回调会被忽略。
- 保留中英文文案和既有围栏存储格式。锁定编辑时，开关只改变当前显示。同步更新 [iOS 说明](../../../apps/ios/README.md) 和[界面约定](../../UIUX_REFERENCE.md)。

### 验证

- `ManuscriptRenderingTests` 45 项和 `ManuscriptTests/testCodeBlockControlsPersistAcrossLaunches` 1 项全部通过。覆盖键盘出现时打开菜单、点外部取消、切换后重启、锁定文稿、相邻代码块和过期回调。中英文资源通过 `plutil -lint`。
- [Duo 模拟器截图](../../generated/verification/mobile-documents/duo-code-system-menu.jpg)覆盖外屏竖屏、横左、横右和内屏竖屏、倒竖屏、横左、横右。在每个方向滚动后打开菜单，确认菜单在当前按钮处展开。未安装到真机。
