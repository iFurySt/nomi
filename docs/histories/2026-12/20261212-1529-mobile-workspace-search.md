## [2026-12-12 15:29] | 将文稿搜索适配到移动端

### 执行环境

Codex · GPT-6 · macOS · iOS 27.1 Duo 模拟器

### 用户诉求

先提交推送桌面搜索，再验证和实现移动端适配。

### 改动与设计

桌面搜索提交 `a79260a` 已推送。移动工作区沿用原来的底部搜索框和筛选，Swift actor 通过 JavaScriptCore 在本机调用同一倒排索引、BM25 评分、标题优先和选择反馈代码。按资料库保存聚合偏好，退出账号或切换账号时替换内存实例。正文结果可在原生与 Markdown 阅读器定位并短暂高亮，不修改正文和编辑选区。

### 关键文件

- `packages/ui/src/writing/{note-search,note-search.test,search-history}.ts`、`apps/ios/Reader/{search.js,build.mjs,reader.jsx}`、`apps/ios/project.yml`
- `apps/ios/Sources/{ManuscriptSearch,ManuscriptSearchEngine,SearchTarget,NomiMobileApp,ManuscriptEditor,ManuscriptPreview}.swift`
- `apps/ios/Tests/ManuscriptSearchTests.swift`、`apps/ios/UITests/SearchOrientationTests.swift`、`apps/ios/README.md`、[计划](../../exec-plans/completed/20261212-mobile-workspace-search.md)

### 验证

- 类型检查和 10 项共享搜索单测通过。模拟器的排序与重启持久化、混搜、资料库隔离、筛选以及原生文本和 Markdown 长文定位测试通过。既有文稿生命周期测试通过。
- 初次使用 XCUIDevice 转向时，折叠屏窗口仍保持竖向。改用 Device Hub 切换活动屏幕，逐一核对搜索文字保留、标题筛选无结果、正文筛选恢复、按钮可点和输入框没有遮挡结果。折叠外屏正向 466×678、左右横向 678×466，展开内屏正向和倒置 669×951、左右横向 951×669 均通过，最终成功点开文稿。
- 七向验证在共享工作区完成。另从干净提交只提取搜索变更，独立通过模拟器 build-for-testing 并核对离线脚本已打包。未安装至真机，未发布移动版。
