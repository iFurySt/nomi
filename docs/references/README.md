# 外部参考资料

这个目录用于沉淀那些值得长期放进仓库、供 Agent 直接读取的外部参考材料。

适合放这里的内容包括：

- 团队会反复依赖的框架、部署或接入说明。
- 设计系统参考、API 使用约定。
- 对外标准、合作方协议或外部文档的简要整理版。

不要把大段供应商文档原样塞进来。这里应该是经过筛选和整理后的资料。

## UIUX

移动端 UIUX、动效、Apple 官方设计参考、iOS 26 Liquid Glass tab bar 文章和 LiquidGlassSwiftUI 示例入口统一维护在 `docs/UIUX_REFERENCE.md`。该文档只保留摘要、链接和项目内实现守则，避免把外部指南大段复制进仓库。

## GenUI 与跨平台协议

- [ChatGPT 学习回答的 DIL 语法与 Nomi 迁入](chatgpt-dil/README.md)整理了样本中的表达式、组件属性、宿主依赖、AI 迁入指令与三个可校验的函数实验。
- [OpenUI 与 Open Intelligent UI 源码评估](openui-genui-review.md)：2026-10-18 本地 checkout 的语言、状态、渲染、动作与持久化边界，关联笔记 / 无限画布的交互内容设计。

## 画布交互

- [选框、吸附与连接参考](canvas-interactions.md)：tldraw / Excalidraw 的官方边界与 Nomi 2026-10-20 实现选择。
