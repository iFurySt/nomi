# ChatGPT 学习回答的 DIL 语法与 Nomi 迁入

这里保留首批观察和 portable 行为基线。后续新增语法、用例与跨端验证统一记入 [DIL 资料库](../../dil/README.md)。

2026-12-31 · 样本研究。目标是把选中的一条回答保存为可继续操作的 Nomi 文稿，保留原有讲解顺序、公式、控件初值与因果关系。下面的三个样例已经能以 Nomi 交互定义运行。DIL 自动导入、ChatGPT 侧按钮和完整语言兼容仍待实现。

- [42 种渲染节点、属性及 Nomi 对照](catalog.md) · [逐属性出现次数](catalog.json)
- [可复用的 AI 迁入指令](handoff.md) · [验证与边界](#验证与边界)
- [一次函数](linear.nomi-ui.json) · [二次函数](quadratic.nomi-ui.json) · [抛物线与切线](tangent.nomi-ui.json)

## 拿到什么，决定能保留什么

同一条函数演示回答有三种表达。前两个图在源里只有 Graph 和初始方程，图形工具由客户端提供。第三个图在源里写明了滑块范围、状态、公式、分支和 SVG，足以重建切点与切线。只读取会话文字时，返回值与这条消息的 fallbackMarkdown 逐字符相同，图变成公式，滑块缺当前值，动态公式留下空位。这个结果仅针对本次读取路径。

| 输入 | 可以做什么 | 需要向读者说明什么 |
| --- | --- | --- |
| 原始回答正文和组件引用 | 按源顺序还原结构，提取状态、操作与公式 | 宿主默认值、外部资源、当前学习进度未必在消息里 |
| 仅有带标签的正文 | 解析可自足的组件，保留无法解析的部分 | 客户端组件可能缺少数据 |
| 只有复制文本、链接预览或 Markdown 回退 | 保存讲解，按明确公式另做实验 | 标注为重建，列出补定参数。链接本身不能证明能取到源 |
| 只有渲染代码 | 作为只读证据，优先寻找源码或回退文字 | 不将代码作为可执行附件导入 |

[OpenAI 对 Intelligent UI 的介绍](https://help.openai.com/en/articles/20001598-intelligent-ui-in-chatgpt)描述了聊天中可交互的图形和控件。下列语法来自本机样本，未找到可据以宣称完整覆盖的官方语言规范。DIL 沿用样本中的标识，未推断其全称。

## 证据范围

对本机 30 份可读的会话响应快照按会话和消息标识去重，涉及 27 个会话。12 个会话中有 44 条助手回答携带 model_dil_v2.code。快照来自会话历史，不能推断流式事件顺序、模型原始输出与服务端改写的分工。只保留结构汇总，不包含其他对话正文、标识或本机路径。缓存随时会变化，不应作为正式数据接口。

- 44 条的生成代码都通过 Babel 静态解析。遍历调用表达式，统计第一个参数为字符串、被调方为 `__dil.jsx` 的调用。得到 11,821 个调用点，42 种名字含 1 种内部占位。未把函数组件、Fragment 和动态引用算进去。没有运行来源代码。
- 单独扫描源标签、指令、状态和事件，再对照渲染语法树与组件元数据。扫描结果可能含示例或未解析标签。普通代码围栏内的 Python、JS 不能当作 DIL 能力。未将孤立的 EOS 字样列作组件。
- 44 条中，22 条含 each，18 条含 SVG，17 条含 useState，15 条含 if。17 条有状态回答全部含 each，其中 16 条含滑块、16 条含 SVG，15 条含按钮，15 条出现 GenUI.issueNewTurn。只有 2 条使用 Graph。各项有重叠，不能据此推算总体覆盖率。
- 最有价值的第一步是保证参数改变后，数值、公式、图形和结论一起更新。只复刻 Graph 会漏掉本例的切线实验。只支持 SVG 会漏掉两个依赖客户端的函数图。

### 消息结构

两种快照外层分别见到 messages 和 mapping。先选定消息分支、作者和消息 ID，再取 message。不要把历史分支拼到一起。以下频次只统计入选的 44 条。

| 路径 | 观察结果和用途 |
| --- | --- |
| content.content_type、content.parts | 目标回答为 text，字符串里混排 Markdown、LaTeX 和标签。保留每个 part 的边界，其他类型单独判断 |
| metadata.model_dil_v2 | 44 条都有 code、constants、fallbackMarkdown、fallbackMarkdownVersion、appData。constants 包含用字符串索引取出的文字、选项等。code 可看出生成阶段的变换 |
| 同对象的可选字段 | requiredComponents 出现 32 次，观察到 Cite、Link、Entity、AsyncImage、FileCite、MemoryCite。clientDefinedWidgets 出现 18 次，recoveryDiagnostics 出现 4 次。出现诊断时检查实际渲染结果 |
| metadata.genui_components | 按 type 识别宿主组件。样本含 tree_range、start_index、end_index，偏移单位与端点约定未经跨语言验证 |
| metadata.content_references | 包含 client_defined_widget 等引用。在目标样本中按 invocationId 找 clientDefinedWidgets 的 refIndex，再查引用的 data 和状态。不要假设标签与引用一一对应 |
| metadata.view_state | 目标消息里是空对象。不能由 useState 初值推断学习者最后一次操作 |

生成代码中可见 DIL.render、DIL.useConstants、DIL.useAppData、带 key 的 DIL.useState、__dil.jsx、Fragment、__dilSafe 和 __chatgptClientDefinedWidget。它们是判别生成层的线索，不能直接加入源语法。动态绘图用到 JavaScript 表达式，即使只见尖括号也不能当 HTML 加载。

## 源语法速查

以下是根据正例归纳的识别草图，供编写转换器和测试使用。没有覆盖所有词法、转义、优先级、错误恢复、状态生命周期和合法嵌套。花括号中的表达式需用带边界的词法分析器读取。不要用正则匹配到第一个右花括号就停止。

~~~ebnf
answer    = { prose | element | body | each | branch | interpolation } ;
element   = "<" name { attribute } ( "/>" | ">" answer "</" name ">" ) ;
attribute = name "=" ( quoted | interpolation ) ;
body      = "{@body" "const" binding "=" expression "}" ;
binding   = identifier | "[" identifier "," identifier "]" ;
each      = "{#each" expression "as" identifier [ "," identifier ] "}"
            answer "{/each}" ;
branch    = "{#if" expression "}" answer
            { "{:else if" expression "}" answer }
            [ "{:else}" answer ] "{/if}" ;
interpolation = "{" expression "}" ;
~~~

- prose 包括 Markdown 段落、强调、标题、列表、代码、表格与行内、块级 LaTeX。先保护代码、公式和转义，再识别组件。标签名大小写敏感处理，保留连字符、SVG 驼峰名及成对闭合关系。只在已识别的上下文解释花括号，避免误读 LaTeX。
- 观察到 509 个 body 声明，其中 249 个形似状态解构，260 个是单名绑定。状态初值有数值、字符串、布尔和数组。生成代码里另见 null，不能反推来源。限定局部作用域，区分声明、派生量、循环变量和事件参数。
- 388 个 each 中有 154 个仅绑定元素，234 个额外绑定索引。来源包括数组字面量、Array.from 和计算结果。87 个 if 有对应结束，含 else if 和 else。动态子树需要按分支处理，不要预先执行隐藏分支。
- 属性有双引号字符串、布尔和数字表达式、对象或数组、模板字符串、标识符、回调。options 与 marks 的若干静态条目有 label 和 value。保留 value 的真实类型。不能把数值字符串自动转成数值。
- 观察到 219 个 onChange 和 105 个 onClick。onChange 见于 slider、segmented-control、checkbox、radio-group、select、input。onClick 见于 pressable 和 button。处理器有 setter 引用、箭头函数、成员引用。事件可能写多个状态或依赖聊天宿主。仅将能证明是单一赋值的形态降为绑定。

### 合成的最小示意

下面只用于说明语法，未提交给 ChatGPT 客户端运行。

~~~text
<Graph expressions={[{"latex":"y=ax"},{"latex":"a=3"}]} locale_override="zh-CN"/>
{@body const [u,setU]=DIL.useState(0)}
{@body const square=u*u}
<card gap={2}>
  <slider min={-2} max={2} step={0.5} value={u} onChange={setU}/>
  <math block={true} value={`u^2=${square.toFixed(2)}`}/>
  {#if u<0}左侧{:else if u>0}右侧{:else}原点{/if}
  {#each [0,1,2] as n,i}<caption>{i} · {n*n}</caption>{/each}
</card>
~~~

### 计算与事件的观察边界

| 类别 | 观察到的形式 | 转换限制 |
| --- | --- | --- |
| 值与引用 | 数字、小数、负数、字符串、布尔、数组、对象、索引、成员、解构、展开、模板插值 | 只读已知字段，验证深度、长度、有限值和作用域 |
| 运算 | 加减乘除、余数、幂、比较、等号族、逻辑与或非、三元式。生成层另见可选链、空值合并、typeof、赋值、递增 | 生成层可能引入操作。Nomi match 只接受字符串键，不能直接实现任意比较 |
| 数学 | Math.abs、cos、exp、floor、log、log2、log10、max、min、pow、random、round、sin、sqrt、tanh | 现有 IR 直接提供基础四则、pow、min、max、sin、cos 等。随机性不可静默固定为一次结果 |
| 集合 | Array.from、map、filter、reduce、flat、slice、concat、some、includes、indexOf、findIndex、join、push | 有界纯映射可用 map，函数族可用 sampleFamily。通用折叠、突变和任意回调需单独处理 |
| 格式 | Number、String、toFixed、toPrecision、toExponential、toLocaleString、toUpperCase | number.format 支持 0 到 8 位，负零与地区格式需核对。不能把格式化后的字符串拿回去继续计算 |
| 函数与语句 | 箭头表达式、带局部声明与 return 的函数体、条件和 for 循环。还有对象字段上的函数调用 | 仅匹配已知纯计算模式。遇任意程序、动态调用或无界循环时保留原始信息并回退 |
| 宿主动作 | GenUI.issueNewTurn 在源里出现 17 次 | 保留为需要继续对话的文字提示。不得触发模型、联网、写文稿或提交数据 |

### 客户端专用标签

下表列的是源属性线索与 genui_components 的统计。源码标签数、引用数和渲染节点数可能不同。

| 标签 | 属性线索 | metadata 类型 | 记录数 |
| --- | --- | --- | ---: |
| Graph | expressions 内的 latex，locale_override | graphable_function_v2_learning_block_parameterized | 4 |
| Chart | content 中的 chartType、xKey、xAxisLabel、series、data。两个都是 line，series 含 dataKey、label，可见 valueFormat | charts_widget_v2 | 2 |
| Link | url、title | link | 27 |
| Cite | refs 或 ref | cite | 45 |
| Entity | category、value、disambig | entity | 2 |
| FileCite | ref、refs、ref_id、line_range_start、line_range_end | file_cite | 52 |
| MemoryCite | 未确认参数 | memory_cite | 2 |
| WritingBlock | id、variant | writing_block | 2 |
| AsyncImage | query、aspectRatio、fit、maxWidth | async_image | 10 |

Graph 的数学式须单独解析 LaTeX 与参数赋值，不能把任意 LaTeX 当作可求值表达式。Chart 先验证序列、字段和数值，再决定使用 Plot 或 Table。链接、引用、写作块和图片保留可读信息，缺少授权资源时不抓取、不补造来源。

### 样式与图形

[完整属性表](catalog.md)分为布局、文字、控件、SVG 和引用。以下是值的例子，不能用于推断所有枚举或 CSS 单位转换。

- 对齐见 start、center、end 和 between，方向见 row、col，间距和列数含数字。宽度见百分比与像素。字号见 3xs 至 3xl 的若干标记，字重有 medium、semibold。圆角含 full。
- 文字色见 secondary、success、default、danger、subtle、warning、info。背景有 surface、surface-secondary、surface-tertiary。图形有 currentColor、十六进制颜色、透明度和虚线。
- SVG 元素有独立坐标系。text 需按父级区分正文与图中文字。path.d 可由数组映射、模板插值和 join 生成。局部 clipPath 引用需要作用域隔离。Nomi Scene 只接受受限图元和语义色，不能无损承载完整 SVG。

## 验证与边界

三个文件都是按数学意义手工转写的 portable draft-2，未使用源代码执行器。一次和二次函数保留初始参数。原 Graph 未给出范围，示例选择 a 为 −3 到 3，b、c 为 −4 到 4，步长均为 0.1。纵轴截距用标记点表示。可视区外的曲线会裁切。没有复刻方程编辑器。

切线示例以 x 为滑块位置，t 为采样变量，初值 1，范围 −3.5 到 3.5，步长 0.1。对 i 取 0 和 1，统一采样 t² − i(t − x)²，两条曲线分别是 t² 和 2xt − x²。切点标记为 (x, x²)，斜率为 2x。用步长已知的离散网格把 10x 截到 [−1, 1] 再格式化为整数，按字符串匹配三个结论。这个技巧依赖最小非零步长，不能照搬到任意输入。视窗、辅助线、图例和布局按 Nomi 能力调整。

在仓库根目录执行以下检查。行为测试覆盖两个多项式各四组参数、切线全部 71 个位置、逐点函数值、标记、正负零结论、重置和非法输入。另以本次仓库 core 运行同样断言，合计 22,410 个采样点。在隔离 Chromium 中通过 iOS 阅读器的 InteractivePlayer 和共享 React renderer，390 与 1000 像素宽度均验证公式渲染、滑块改图、重置恢复及容器宽度。未做真机或桌面安装版验收。

~~~sh
node docs/references/chatgpt-dil/verify.mjs
~~~

[当前交互块运行时](../../design-docs/interactive-learning-runtime.md) · [平台中立契约](../../../packages/core/src/interactive/types.ts) · [函数实现](../../../packages/core/src/interactive/functions.ts) · [移动端入口](../../../apps/ios/Reader/interactiveSection.jsx) · [本机文稿工具](../../design-docs/local-mcp.md)
