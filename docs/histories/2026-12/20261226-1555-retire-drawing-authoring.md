## [2026-12-26 15:55] 删除手绘原型与兼容逻辑

### 执行环境

Codex，GPT-6，macOS 本地工作区。

### 用户诉求

> 删除 drawing，去掉兼容代码，提交并推送。

### 变更

- 删除独立手绘块的模型、校验、公开导出、旧元素到场景的转换，以及桌面、移动、离线阅读的渲染分支和类型标签。画布直接读取原生 scene。
- 移除 CLI 与 MCP 的手绘模板。复用共享内容类型校验，删除上一轮新增的兼容写入判断。同步服务校验顶层块和场景内部的块类型。
- 含已删除类型或缺少场景的文稿会被拒绝。未批量改写历史快照或其他文稿。同步服务仅修改仓库代码，本次没有部署。

### 验证

- 独立工作树中 `pnpm check`、`pnpm test`（91 个文件，673 项测试）、`pnpm build` 和开发包检查通过。内嵌画布验证覆盖编辑、重开、窄屏与离线阅读。开发版正常退出后在后台重启。
- `pnpm smoke:mcp` 与 `pnpm smoke:mcp --cli` 各通过 21 个场景、38 个工具。测试确认模板不再返回旧块。核心测试验证顶层块、场景内部块及缺少场景的独立画布均被拒绝。
- Go 测试覆盖顶层与内嵌内容校验。Duo 模拟器临时 XCTest 逐向运行 `testCanvasSceneThroughCloudReader`。折叠外屏竖向、横左、横右以及展开内屏竖向、倒置、横左、横右全部通过，检查形状、连线、图片、交互块、空场景与无效场景提示。真机开发包签名验证和覆盖安装成功，回查为 1.3.0（48）。

### 主要文件

- `packages/core/src/canvas`、`packages/core/src/automation`、`packages/ui/src`、`scripts/check-mcp.mjs`。
- `apps/ios/Reader/canvasSection.jsx`、`apps/ios/Tests/InteractiveManuscriptTests.swift`、`apps/sync-server/internal/syncserver`。
- `docs/design-docs/{local-mcp,nomi-package-format,notes-authoring}.md`、`apps/ios/README.md`。
