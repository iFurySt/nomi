# 文稿属性与交互块排版

用户选定两份对照中的右侧方案，要求桌面与 Duo 同步调整，并在 DESIGN 记录以后如何维护。

## 改动与取舍

- 在 [DESIGN](../../DESIGN.md#文稿属性与交互块) 记录字号、列宽与平台差异。通过 `packages/ui/manuscript-metrics.mjs` 和 `scripts/manuscript-metrics.mjs` 生成桌面 CSS、Duo Swift 变量和[排版表](../../generated/manuscript-metrics.md)。在 UIUX 参考与 iOS 说明中补充检查入口。
- 文稿标题下的属性采用名称 13、值 14、标签 13。通过 `property-strip.css` 共用列宽，`note-properties.css` 与 Duo 的 `propertyRows.css` 分别处理输入框内距和窄屏堆叠。Duo 的空值提示同步为「未填写」。收起和展开保持同一字号，宽栏的值从图标左缘向右 128 处开始。
- 在 `packages/ui/src/interactive/manuscript.css` 集中文稿内两代交互块的排版，移除 `learning.css` 与 `writing.css` 中重复的文稿规则。保留图表面积，精简边框与间距，隐藏无数据的数值入口。Duo 的 `interactiveSection.css` 保留触控高度。未更改属性数据、交互定义、独立画布与导出样式。

## 验证

- 隐藏 Electron 中检查属性的收起、展开、逐帧稳定性、编辑和筛选，验证交互块重算、切换步骤、重置、窄窗、深色、流程图和文稿图片回归。对照六份样稿，波形示例从 772 px 降至 489 px。类型与生成文件检查、构建和开发包身份验证通过，已在后台重启本工作区的桌面开发版。
- 在 `apps/ios/Tests/ManuscriptRenderingTests.swift` 用离线阅读器逐一检查外屏竖向、左横、右横和内屏正向、倒置、左转、右转，另测左右分屏。核对属性展开与收起、波形、温度、分词示例、触控高度与页面边界。外屏右横曾在测量时报告超宽，测试改为等待两次切换动画结束，保留宽度断言。共享模拟器曾中断，临时模拟器启动停滞后已清理。同步交互块的可见范围断言也曾失败一次。最终在空闲的 Duo 模拟器上连续两轮各 6 项通过。
- 核对真机与模拟器阅读器脚本、样式一致，已覆盖安装 Duo 真机并回查 1.3.0（48）。七种姿态的验证使用模拟器视口，真机未逐一目视检查。
- 完整单测在并发负载下出现文件操作超时，使用 `pnpm test --maxWorkers=3 --testTimeout=30000` 重跑，99 个文件 752 项全部通过。基础 CI 与差异检查通过。
