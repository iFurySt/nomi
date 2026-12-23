## [2026-12-22 23:40] 在 macOS 和 iOS 按代码块切换行号

### 执行环境

Codex（GPT-6），macOS / Electron、Xcode / Duo 模拟器。

### 用户诉求

> macOS 在自动换行右侧增加行号按钮。iOS 让语言和复制留在外面，自动换行和行号放进更多菜单。

### 改动与原因

- 两端共用 `packages/ui/src/writing/codeMetadata.ts`。行号默认显示，关闭时在代码围栏信息内保存 `"lineNumbers":false`，恢复显示时移除该字段。原语言、额外信息、未知字段和代码保留。只读切换不写回。
- 桌面 `CodeToolbar.tsx`、`CodeBlock.tsx`、`CodeContent.tsx` 与 `code.css` 保留原工具栏，增加行号按钮，窄容器收紧间隔。隐藏行号时释放左侧空间。
- 移动端 `apps/ios/Reader/codeSection.jsx` 和 `codeSection.css` 使用原生网页弹出层，窄容器内也能展开。菜单中的勾号代表已启用，自动换行和行号相互独立。关闭行号时移除计数和缩进。
- 沿用本机 MCP 和 CLI 的 Markdown 读写接口，无新增命令。[执行计划](../../exec-plans/completed/20261222-code-line-numbers.md)

### 验证

- 7 项桌面元数据与只读预览测试、类型检查、生产构建、开发版身份检查和后台 Electron 代码块专项通过。覆盖换行与行号组合、复制、Markdown / HTML 重开、窄窗口、浅深外观和调整高度。仅在后台正常退出并重启本仓库开发版。MCP 和 CLI 隔离冒烟均通过。
- iOS 5 项 WKWebView 渲染测试及 1 项重开界面测试通过，覆盖保存、锁定、复制、语言、折叠、换行和行号开关。Duo 模拟器折叠外屏竖屏、横左、横右和展开内屏竖屏、倒竖屏、横左、横右均核对弹出菜单与相邻代码块独立显示。[七姿态截图](../../generated/verification/mobile-documents/duo-code-options.jpg)。未安装真机。
