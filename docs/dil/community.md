# DIL 社区实现与兼容差异

2026-12-31 检索。按 [Nomi 用例](examples/README.md) 核对公开仓库、文档和关键源码。以下为静态调查，没有安装、执行或引入第三方实现。项目声明的支持范围与 ChatGPT 实际行为应分别记录。源码链接固定至本次检查的版本。

## 四个优先参考

| 项目 | 仓库许可 | 优先看什么 |
| --- | --- | --- |
| [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo) | MIT | 直接分析 ChatGPT 消息、流式更新、状态与客户端渲染。配有可运行的复刻、抓包对照测试和流式前缀测试。[分析](https://github.com/Disdjj/intelligent-ui-demo/blob/33297b8629c82fa5b7cc15dcd157ce90821463f3/ANALYSIS.md) · [编译器与测试说明](https://github.com/Disdjj/intelligent-ui-demo/blob/33297b8629c82fa5b7cc15dcd157ce90821463f3/replica/README.md) |
| [xueh0635-design/chatgpt-dil-local](https://github.com/xueh0635-design/chatgpt-dil-local) | MIT | 桌面 Obsidian 插件，保留带原始标签的 Markdown 并生成可交互的伴生笔记。沿用上一个项目的实现，增加导入和特定数学组件。[导入说明](https://github.com/xueh0635-design/chatgpt-dil-local/blob/29fb66076536b8e4034628a32b9154e3edf86be0/README.md) · [组件实现](https://github.com/xueh0635-design/chatgpt-dil-local/blob/29fb66076536b8e4034628a32b9154e3edf86be0/src/special-components.js) |
| [kkkiio/opendil](https://github.com/kkkiio/opendil) | MIT | 社区结构语法、Tree-sitter、语法语料、一致性测试和 React 实现。适合查明代码、数学与指令的分界。结构语法不负责完整的 JS 求值或流式呈现。[规范](https://github.com/kkkiio/opendil/blob/7dc40426f14f44be97da50bf77bf8306343bfc2c/spec/README.md) · [语法](https://github.com/kkkiio/opendil/blob/7dc40426f14f44be97da50bf77bf8306343bfc2c/spec/grammar.js) · [一致性测试](https://github.com/kkkiio/opendil/blob/7dc40426f14f44be97da50bf77bf8306343bfc2c/spec/conformance.test.mjs) |
| [snackbit/opendil](https://github.com/snackbit/opendil) | Apache-2.0 | 独立的同名项目，提供流式 React 渲染、给模型的创作规范、组件参数和示例。适合核对状态、条件、循环和输入事件。[语言指南](https://opendil.com/docs/language/) · [创作规范](https://github.com/snackbit/opendil/blob/746089817a437458a964ab13193db02bd542e891/spec/genui.agent.md) · [在线演示](https://opendil.com/demo/) |

## 函数演示能否直接迁入

| 用例 | 静态核对结果 | 后续验证 |
| --- | --- | --- |
| [带参数的 Graph](examples/graph.dil) | Obsidian 插件把每个条目交给单变量公式解析器。去掉 y= 后拒绝剩余等号，a=2 和 b=1 无法通过，y=ax+b 也缺少参数绑定。参见 [Graph 入口](https://github.com/xueh0635-design/chatgpt-dil-local/blob/29fb66076536b8e4034628a32b9154e3edf86be0/src/special-components.js#L39-L47)、[表达式解析](https://github.com/xueh0635-design/chatgpt-dil-local/blob/29fb66076536b8e4034628a32b9154e3edf86be0/src/math-expressions.js#L15-L51)和[测试](https://github.com/xueh0635-design/chatgpt-dil-local/blob/29fb66076536b8e4034628a32b9154e3edf86be0/tests/math-expressions.test.cjs) | 区分函数与赋值行。验证同名参数共享、参数上下界和默认值来源。NodeGraph 处理节点关系，不能据同名片段判断函数图可用 |
| [平方与分支](examples/square.dil) | snackbit 的[创作规范](https://github.com/snackbit/opendil/blob/746089817a437458a964ab13193db02bd542e891/spec/genui.agent.md)有 useState、滑块、条件和循环，未确认本例的动态 math 标签能原样展示 | 同时断言文字、公式、事件值与重置，不只测试解析成功 |
| [SVG 刻度](examples/axis.dil)及原切线图 | kkkiio 的 [SVG 映射表](https://github.com/kkkiio/opendil/blob/7dc40426f14f44be97da50bf77bf8306343bfc2c/packages/react/src/svg-map.ts#L33-L65)包含线、圆、文字和路径。该版本表内未列出原切线图使用的 clipPath。snackbit 的[图元清单](https://github.com/snackbit/opendil/blob/746089817a437458a964ab13193db02bd542e891/spec/genui.agent.md#L277-L303)也未列出它 | 先验证刻度，再用穿越边界的切线检查裁切和同页多个实例的 ID 隔离 |
| [字面量反例](examples/literal.dil) | kkkiio 的[语法说明](https://github.com/kkkiio/opendil/blob/7dc40426f14f44be97da50bf77bf8306343bfc2c/spec/README.md)区分代码、公式和普通文本，另有未闭合片段的恢复约定 | 输入完整样例和每个截断前缀，确保代码块内没有活动控件 |

## 其他线索

- [jiang585/dsh-genui](https://github.com/jiang585/dsh-genui) 在 DeepSeek Harness 中适配 Disdjj 的编译器和浏览器运行时。另一个 [yunyv/dsh-intelligent-ui](https://github.com/yunyv/dsh-intelligent-ui) 展示了交互产物的修订与持久化。两者都可作应用集成参考。
- [unikdahal/chat-mirror](https://github.com/unikdahal/chat-mirror) 介绍了从分享内容回放编译后程序的路线。此次未确认其开源许可。只作为输入渠道线索，Nomi 保持不执行外部编译代码的边界。
- [Codex 问题记录 #50329](https://github.com/openai/codex/issues/50329) 讨论读取聊天时正文缺失的情形。[问题记录 #46270](https://github.com/openai/codex/issues/46270) 提及原始标签外露。问题报告用于发现反例，不作为语言契约。

建议先用合成样例比较两个 OpenDIL 项目，再决定复用范围。记录解析树、宿主依赖、事件轨迹与不可表示的组件，避免将社区扩展直接并入 ChatGPT 语法基线。
