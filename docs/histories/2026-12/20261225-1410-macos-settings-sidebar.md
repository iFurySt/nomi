## 2026-12-25 14:10 | 调整 macOS 设置侧栏

Codex · GPT-6 · macOS / Electron

用户希望参照截图微调设置分组的字号和间距，去掉底部邮箱和顶部前进、后退按钮。

- `packages/ui/src/styles.css` 只对 macOS 桌面设置生效。宽窗分组标题、分类及返回链接使用 14px 字号，分类图标 16px、行高 30px、行间距 1px，分组之间留 16px。窄窗沿用顶部换行导航。
- 隐藏账号栏和历史按钮，取消底部 48px 占位，保留「返回工作台」和原有账号会话，使同步资料库选择弹窗仍能独立挂载。文稿与画布的账号入口和导航不变。
- 更新 `scripts/check-settings.mjs`、`scripts/check-notes-navigation.mjs`、`scripts/check-update-ui.mjs`、桌面说明、设计规范和功能记录。隔离窗口检查 1200px、760px、390px 宽度和中英文、浅深色，验证设置页控件可见性与间距、返回原文稿及更新入口。类型检查、构建、后台脚本、设置、导航、更新及开发包身份检查通过。仅正常退出并后台重启开发版。

[浅色侧栏](../../generated/verification/20261225-settings/sidebar-light.png) · [深色侧栏](../../generated/verification/20261225-settings/sidebar-dark.png)
