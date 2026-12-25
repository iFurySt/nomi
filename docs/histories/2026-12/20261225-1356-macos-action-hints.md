## 2026-12-25 13:56 | 调整 macOS 图标按钮与操作提示

Codex · GPT-6 · macOS / Electron

用户希望先提交上一轮侧栏修复，再参考所给截图调整图标按钮的圆形悬停效果，并在操作提示里显示可用快捷键。

- 在 `desktop-metrics.css` 中统一 macOS 顶栏、文稿侧栏、画布、文稿工具及快捷键设置的单图标按钮。顶栏保留 34px 点击范围，侧栏开关显示 32px 圆形底色，其他顶栏图标显示 28px 圆形底色。文字导航和菜单项沿用原有形状。
- `components/Tooltip.tsx` 和 `tooltip.css` 提供共用的按钮提示和深色胶囊样式。`Shell.tsx` 与 `NotesLibrary.tsx` 从现有绑定生成快捷键和无障碍说明。`NoteMenu.tsx` 打开菜单时收起提示。工作台快捷键可改绑或清除，选区格式命令沿用编辑器自身的按键。
- `scripts/check-tooltips.mjs` 检查点击尺寸、提示位置、键盘操作、快捷键改绑及清除、菜单互斥。同步界面规范、桌面设计及功能记录。
- 隔离 Electron 后台验收通过。覆盖浅深色、窄窗、导航、文稿、画布、文稿图标、设置和快捷键。类型检查、构建、后台脚本及开发包身份检查通过。正常退出并在后台重启开发版。
- 在静态代码预览中兼容无窗口环境。并行测试时有一项 Markdown 文件通知测试失败，排除旧验证副本后串行复测，90 个源码测试文件的 668 项全部通过。

[侧栏](../../generated/verification/20261225-actions/sidebar.png) · [文稿操作](../../generated/verification/20261225-actions/actions.png) · [深色](../../generated/verification/20261225-actions/dark.png)
