# macOS 工作台排版与间距

## 目标与范围

优化文稿、导航、设置、搜索、菜单、AI、画布工具和翻译的默认密度，提供可跨组件复用的 CSS 配置。保留字体、缩放、用户栏宽和文稿数据，不修改 iOS、离线文章或画布世界坐标。

## 背景与决策

- 2026-12-24 回看 [Duo 同文对照](../../histories/2026-12/20261213-1516-reading.md) 和 [桌面字体](../../histories/2026-12/20261215-2235-app-typography.md)。继续用同宽中英文样稿区分字形、行距与段距。
- 参考 [Apple 排版](https://developer.apple.com/design/human-interface-guidelines/typography)、[Linear 导航](https://linear.app/changelog/2026-03-12-ui-refresh) 与 [Notion 页面设置](https://www.notion.com/help/writing-and-editing-basics)。按导航、控件和阅读分别校准。CSS 像素由本地渲染决定。

## 风险与验证

字号影响换行、光标、选区及表格。同步核对只读与编辑、占位、长标题、窄窗和深浅色，保留拖动区域、原生标题栏、搜索虚拟行和触控尺寸。运行类型检查、构建与隔离 Electron 专项，按 DESKTOP.md 后台重启开发版。

## 进度

- [x] 核对历史、现状与外部参考。
- [x] 截图并校准通用配置及页面。
- [x] 回归、复核截图、同步规范和历史。

## 结果

2026-12-24 已完成。侧栏与设置导航统一为 13/20px，行高至少 28px，行间留 2px。文稿采用 16/25px 和 656px 栏宽。对照中同屏多显示五条文稿，保留用户设置和原生标题栏。类型检查、构建、665 项源码测试及隔离界面验证通过，开发版已在后台重启。详见 [变更记录和验证边界](../../histories/2026-12/20261224-2242-desktop-typography.md)。
