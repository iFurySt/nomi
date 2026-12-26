## 2026-12-26 15:52 | 调整文稿标题下的属性栏

Codex（GPT-6），本机 macOS，Electron 隐藏窗口、Duo 模拟器与开发真机。

### 诉求

改善文稿属性的间距和信息层次，同时检查 iOS。原先的等宽栏会把短字段分得太远，展开时也不易看出名称和值的对应关系。

### 改动

- 桌面、Web 和 Duo 复用 `packages/ui/src/writing/PropertyStrip.tsx` 和 `property-strip.css`。名称和值紧邻，淡化图标和标签底色，多选收起时保留首项与余数。字段可横向滚动，两侧按需渐隐，添加和展开按钮保持原位。
- `NoteProperties.tsx` 和 `note-properties.css` 调整添加入口和展开后的列宽，让值靠近名称并纵向对齐。保留无属性时的添加提示。
- `apps/ios/Reader/propertyRows.jsx` 和 `propertyRows.css` 为触控保留 44 pt 点击范围，极窄窗口展开后改用上下排列。沿用原生编辑面板和锁定规则。未改文稿数据及同步格式。
- 同步[界面规范](../../UIUX_REFERENCE.md)、[文稿写作](../../design-docs/notes-authoring.md)、[桌面说明](../../DESKTOP.md)与 [iOS 说明](../../../apps/ios/README.md)。[执行计划](../../exec-plans/completed/20261226-property-strip.md)已完成。

### 验证

- 类型检查、文稿 UI 单测 113 项、Web 与桌面构建通过。`scripts/check-notes.mjs` 的文稿属性和集合专项通过。复查明暗主题、窄屏、属性滚动、按钮位置及展开对齐。空行边界与后台脚本检查通过。桌面开发包首次启动检查遇到存储服务退出，独立复测两次通过，开发版已后台正常重启。
- Duo 模拟器的 `ManuscriptPropertyTests.swift` 四项测试和属性创建、编辑、重开 UI 测试通过。在临时测试工程逐向执行界面断言，折叠外屏竖向、横左、横右和展开内屏竖向、倒置、横左、横右全部通过，覆盖收起、展开、按钮位置、触控范围和锁定。另查内屏深色模式。
- 真机签名验证通过，覆盖安装开发版并回查 Nomi 1.3.0（48）。七种姿态的交互验证在模拟器完成。
