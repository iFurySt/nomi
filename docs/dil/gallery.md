# ChatGPT 组件展示的 18 节源码对照

2026-12-31 · [资料库](README.md) · [结构统计](gallery.json) · [首批计数](../references/chatgpt-dil/catalog.json)

只分析同一 ChatGPT 会话中最后一条组件展示回复。前面的能力表只作说明。下列观察来自正文、编译代码静态语法树、恢复诊断、宿主引用和回退文本。没有运行外部程序或操作真实控件。行号按原始正文从 1 开始。仓库只保留结构和脱敏用例。

2027-01-01 补充了 [18 节原版截图与独立渲染对照](coverage.md#独立渲染器实测)。下文保留原始静态观察口径。

本条回复有 30 个状态声明。编译后有 617 个以字符串指定节点名的调用点，共 55 种节点名。与首批 42 种合并为 59 种，含内部占位。源码中另数到 53 种显式标签。两个口径不能相加。例如斜体和删除线从 Markdown 生成，代码围栏内的 TypeScript 泛型不计作标签。宿主组件也可能共用同一种占位。

## 按原文查找

| 节与起始行 | 内容 | 关键语法或可核对的预期 |
| --- | --- | --- |
| 01 · 5 | 文字 | 标题尺寸、语义色、行内代码。underline 为显式标签，italic 和 strikethrough 由 Markdown 生成 |
| 02 · 35 | 布局 | col、grid-item 的 span、stack-item 的 placement 与 inset、carousel-item 的 width |
| 03 · 96 | 卡片与数据 | badge、数值标题、Markdown 表格，以及带 connector 和 marker 的 list 时间线 |
| 04 · 156 | 图标 | 用 each 遍历 24 个名字，icon.name 取循环变量。一个调用点可产生多个实例 |
| 05 · 169 | 输入 | 9 个状态来自文本、多行文本、数值滑块、两个复选框、单选、下拉、分段和日期。JSON.stringify 生成联合预览 |
| 06 · 218 | 按钮 | 多按钮复用计数器，另有选中项。禁用按钮没有事件。pressable 通过动态边框反馈，popover 由触发器和内容组成 |
| 07 · 269 | 数学 | 行内、块级、矩阵和动态 math。初始权重 2、输入 3，按公式输出 7.00 |
| 08 · 310 | 图表 | 5 个 Chart，4 种 chartType。横向柱状图通过 bar 配合 layout="vertical" 表示 |
| 09 · 332 | 矢量图 | polygon、两类渐变、stop、局部 ID 引用。两个状态控制 g.transform 中的旋转与缩放 |
| 10 · 384 | 流程图 | 流程和时序都使用 mermaid 代码围栏，对应两条 code_block 引用 |
| 11 · 412 | 图片 | 4 个 AsyncImage 和 1 个 AsyncImageGroup。组图用 query 数组、bento-four 和 aspectRatio，另有轮播 |
| 12 · 439 | 地图 | MapWidgetV3 的 points 含 id、name、address、icon，carousel.visibility 为 hidden。源里没有经纬度 |
| 13 · 443 | 代码 | TypeScript 围栏和显式 CodeBlock。后者的 language 与 editable 也出现在组件数据里。可编辑不代表允许执行 |
| 14 · 474 | 任务联动 | 布尔数组、函数式 setter、索引和派生统计。初值 2/5，重置为 0/5。重置与恢复初值有不同含义 |
| 15 · 509 | 秒表 | 3 个状态、DIL.useNow、Date.now、同一回调连续更新状态。该节同时包含唯一一条属性恢复诊断 |
| 16 · 525 | 神经元 | 5 个状态。把 setter 放到对象数组，再通过 each 和 item.set 绑定滑块。默认加权和 2.2，sigmoid 约 0.90025，连线和公式一起变化 |
| 17 · 570 | 实体和操作 | Entity 的类别有 people、city、movie、book。GenUI.openUrl、copy、issueNewTurn 需要宿主参与 |
| 18 · 590 | 费用计算 | 4 个数值滑块和 2 个字符串状态。按示例虚构参数推算，月输入 2400、输出 2400、合计 4800，年合计 57600。两项同为零时分母回退到 1 |

## 与首批 42 种节点的差异

| 新名字分组 | 本次编译结果中出现的名字 |
| --- | --- |
| 文字 3 | italic、underline、strikethrough |
| 布局 5 | col、stack、stack-item、carousel、carousel-item |
| 控件 5 | textarea、date-picker、popover、popover-trigger、popover-content |
| SVG 4 | polygon、linearGradient、radialGradient、stop |

已有节点新增 8 对属性，分别为 grid-item.span、input.placeholder、button.uniform、circle.opacity，以及 g 的 transform、fill、textAnchor、fontSize。这里的「新增」只相对首批观察，不能推定产品发布时间。

## 对解析与保存的影响

### 裸布尔属性与丢弃属性

源里的 `<date-picker … block/>` 与 `<button uniform …>` 在编译后分别含布尔真值。首批语法草图要求所有属性有等号，应扩充为允许单独的属性名。能否省略值要按组件逐项验证。

第 516 行的 `<card align="center" gap={3}>` 产生 `unknown_prop`，处理动作为 `dropped_prop`。编译结果中 card 保留 gap，未见 align。对照 row、box 的 align 可知，不能把所有布局属性当作全局共享。导入时应保留原文，另记被忽略的属性。

### 时间、事件和状态

- `DIL.useNow(running,100)` 同时出现在正文和编译代码。开始时使用 Date.now 记起点，暂停时累加非负时间差，显示前除以 1000。参数 100 可能代表毫秒间隔，实际刷新频率、后台节流和重开行为待测。
- 第 14 节的回调把一个函数交给 setter，用前一数组计算新数组。第 16 节的回调通过对象字段传递。只接受 `onChange={setX}` 会漏掉两类行为。
- 第 18 节的 `inputType="number"` 对应初值为字符串的状态，计算处显式转 Number。不能从控件外观推断状态类型。空值、非法输入、负值和零成本都应单独验证。
- GenUI.copy 出现两次，openUrl 和 issueNewTurn 各一次。能力统计不代表执行授权。不能在导入或预览时自动触发这些操作。

### 三种记录不能按数组下标拼接

1. genui_components 有 16 个源码区间。将正文按 Unicode 码点展开，再切取左闭右开的区间，16 个都完整对应预期标签。直接用 JavaScript 字符串的 UTF-16 偏移只有 10 个完整匹配。地图中的四个补充平面字符让地图结尾和后续五个区间产生差异。这个结论只在本样本验证过。
2. clientDefinedWidgets 有 10 个已解析的条目。按 refIndex 对应 5 个图表、4 个代码块、1 个地图。代码块的四份语言分别为两份 mermaid、typescript、python。图表引用中的语言字段为 recharts-json。
3. appData.opGenui.componentResults 有 9 个已解析的结果，分别为 4 个单图、1 个组图、4 个实体。requiredComponents 只列这三类，无法代表整个回答的组件清单。

本次会话读取工具的回答文本与 fallbackMarkdown 完全一致。只剩该文本时，即使能看到 18 个主题，也不能据此还原计时、回调与输入类型。

## 图表字段

| 呈现 | 本次看到的字段 |
| --- | --- |
| 折线 | line、xKey、两个 series 条目、data |
| 柱形 | bar、xKey、series 条目中的 dataKey、label 和 valueSuffix |
| 横向柱形 | 在 bar 基础上指定 layout 为 vertical |
| 饼图 | pie、nameKey、valueKey、series、data |
| 散点 | scatter、xKey、series 和成对数值数据 |

这些字段是样本中出现的组合，必填性尚未确认。图表数据与第一个函数演示的 Graph 方程输入分开处理。
