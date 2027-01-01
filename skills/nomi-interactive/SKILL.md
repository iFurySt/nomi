---
name: nomi-interactive
description: Create DIL experiments, diagrams and learning blocks for Nomi manuscripts and canvases. Deliver .dil source and validate local interactions.
---

# Nomi 交互块

交付一个 UTF-8 `.dil` 文件，也可用 ```dil 围栏给出可直接粘贴的原文。只有文稿命令与同步消息在外层使用 `{type:"interactive",id,program:{source}}`。保持文稿正文为 Markdown。

先读[支持的语法](references/contract.md)与[设计约定](references/design.md)。从 [温度](assets/temperature.dil)、[波形](assets/wave.dil)、[步骤](assets/steps.dil)、[图表](assets/chart.dil) 或[共享状态](assets/shared.dil)选择最接近的例子。保持回答里的关联控件在同一个源文件，各块之间无法共享变量。已有 DIL 时优先保留原文。拿不到原文时说明是根据可见内容重建。

运行 `node scripts/validate.mjs lesson.dil`。可在末尾加一个本地 JSON 文件，内容如 `[{"change":0,"value":2.5},{"click":0}]`。两类事件分别按本帧带 onChange 或 onClick 的组件从零编号。检查变化后输出、重置与初值。验证器只模拟数据和事件，实际布局需要在 Nomi 查看。交付前移除私人信息、状态快照和外部依赖。
