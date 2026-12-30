## [2026-12-30 15:24] | 修复页面视图子菜单的单行留白

### 执行环境

Codex · GPT-6 · macOS / Electron

### 用户诉求

消除 Document 与分隔线之间多出的空白，让子菜单与主菜单的间距一致。

### 变更与原因

- `packages/ui/src/writing/note-page-view.css` 让视图列表最小高度跟随 `--ui-menu-row`。原有 40 px 下限在单行 30 px 时多留了 10 px。保留分隔线、滚动和菜单项的点击范围。
- `scripts/check-note-collections.mjs` 增加单视图菜单实际几何间距断言。
- 更新 `docs/DESIGN.md` 与排版工作台的 `catalog.js`、`samples.js`、`references.js`，保留同一菜单的调整前后对照。桌面与 Web 共用样式，Duo 原生菜单未变。

### 验证

- 隐藏 Electron 窗口在修复前测得上方 14 px、下方 4 px。修复后默认行高 30 px 和 Chromium 模拟触控行高 38 px 均为上下各 4 px。核对单视图截图，集合与多视图回归通过。
- 排版工作台实测与前后读数一致，运行 `sync.mjs` 并通过 `--check`。
- `pnpm check`、`pnpm build`、`node scripts/check-background-tests.mjs`、`node scripts/check-desktop-dev.mjs` 均通过。开发版正常退出后在后台重启并核对进程。
