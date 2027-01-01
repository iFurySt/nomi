# DIL 双端运行时

2027-01-01 启用。[资料库](README.md) · [实测清单](coverage.md) · [创作指令](../../skills/nomi-interactive/SKILL.md)

## 单一来源

- 写作时粘贴 DIL 片段或带 dil 标记的代码围栏。文稿插入菜单可导入 .dil 文件，单个导入文件上限 256 KiB，解析器上限 200000 个 UTF-16 代码单元。编辑、复制和导出文件都以作者原文为准。
- 文稿、画布、AI 命令、CLI、MCP、同步与只读分享沿用 interactive 块和块 ID。新定义的 program 只容纳 source 字符串。文件包的清单用 source 指向独立的 [UTF-8 文件](../design-docs/nomi-package-format.md)，同一块仅有一份可写定义。解析树与学习进度不进入包。旧 JSON 定义可随文稿读取、保存和同步，不能作为新交互块导入。
- [解析器](../../packages/core/src/dil/parse.mjs)将表达式交给 Babel 解析。[求值器](../../packages/core/src/dil/evaluate.mjs)只解释支持的操作和属性。初始帧在接收定义时校验，未闭合的生成字符串不会预览。每帧或事件最多 250000 次求值，循环上限 512，另限展开数、结果大小和嵌套深度。禁止执行源代码、发起新会话和打开外部地址。复制由用户操作触发。
- [共享组件](../../packages/ui/src/dil/DilPlayer.tsx)用于 macOS、离线文章、分享阅读页和 Duo 的离线 WebKit。桌面按本地资料库、文稿和块保存进度。更换源码后使用初值。iOS、访客和离线副本只保留当前打开期间的进度。静态阅读副本使用初始帧。工具页保留实验用的媒体快照和对照图，产品不读取它们。

## 不兼容的交互块

读取工作区快照、同步记录和包文件时验证文稿结构、文件安全性与 JSON 预算，交互程序留到单块显示时再解析。已有的旧版程序、含未知组件或表达式有误的 DIL 在原位置提示不兼容，不执行、不挂载进度和编辑工具。邻近的正文、有效 DIL、内嵌画布和其他文稿继续可用。静态阅读副本显示同样的提示。旧文件内容未变时，原位置保存沿用已有字节。

新建与修改定义、AI 生成、粘贴、文档源码编辑和自动化仍须验证 DIL。既有旧块无需批量迁移。缺失文件、非法路径、无效 JSON、双重来源与损坏的文稿结构仍触发文稿保护，不能通过降级提示绕过。

## 已知边界

这是根据可观察样例实现的子集。Graph 仅对 ReLU 和 Sigmoid 提供图形交互，其余显示方程。Mermaid 支持部分自上而下流程图和时序图。图片、地图、实体等依赖 ChatGPT 服务的组件在离线环境下仅保留可读信息。代码可查看或编辑，不能运行。未知标签在导入时失败。解析通过不等于每个分支和所有参数都正确。卡片使用已确认的 App 浅色布局。

独立验证可运行 `node scripts/check-interactive-skill.mjs`、`node --test tools/dil-lab/dil.test.mjs`。桌面检查使用 `node scripts/check-interactive-v2.mjs`、`node scripts/check-interactive-authoring.mjs` 与 `node scripts/check-note-generation.mjs`。Duo 测试入口见 [iOS 说明](../../apps/ios/README.md)。
