# DIL 渲染节点和属性对照

[返回语法研究](README.md) · [机器可读的计数](catalog.json)

44 条带渲染代码的回答。每行统计静态调用 `__dil.jsx("节点名", {…})`。消息数按出现该节点的不同消息计，调用点按语法树计，循环体只计一次。属性是对象中显式出现过的键，顺序不表示优先级。空白用「无」表示。没有推定必填项、默认值、可嵌套关系或版本支持。`text` 合并了 SVG 文本和正文文本。源中的 Markdown 标题、表格、代码等也会生成节点。映射列是导入设计建议，需先检查类型、数据和动作。

## 布局

| 节点 | 消息数 | 调用点 | 观察到的属性 | Nomi 可采用的表达 |
| --- | ---: | ---: | --- | --- |
| `card` | 16 | 141 | gap | Panel |
| `box` | 27 | 656 | align, background, border, clip, direction, flex, gap, height, justify, key, padding, radius, size, width | 按语义分组，可省略纯装饰容器 |
| `row` | 24 | 450 | align, background, gap, height, justify, key, padding, radius, wrap | Row，换行由宿主决定 |
| `grid` | 25 | 94 | columns, gap | 可拆成 Row 或顺序排列 |
| `grid-item` | 23 | 180 | 无 | 按阅读顺序拆分 |
| `spacer` | 15 | 174 | 无 | 采用宿主间距 |
| `divider` | 18 | 276 | color | 保留分段 |

## 文字与结构

| 节点 | 消息数 | 调用点 | 观察到的属性 | Nomi 可采用的表达 |
| --- | ---: | ---: | --- | --- |
| `title` | 33 | 777 | color, size, tabularNums, textAlign, width | Text 的 heading 或 Markdown 标题 |
| `text` | 44 | 4021 | color, fill, fontSize, fontWeight, inline, key, lineThrough, opacity, preserveWhitespace, size, tabularNums, textAlign, textAnchor, transform, weight, width, x, y | 普通文字用 Text，SVG 内的 text 单独处理 |
| `caption` | 22 | 653 | color, textAlign | Text 或 Metric 的 label |
| `bold` | 37 | 415 | 无 | Markdown 加粗 |
| `code` | 22 | 151 | 无 | Markdown 代码 |
| `blockquote` | 2 | 2 | 无 | Markdown 引用 |
| `math` | 20 | 609 | block, key, value | 静态公式用 Markdown，动态值用 Math.source |
| `icon` | 24 | 195 | color, inline, name, size | 保留语义标签，图标集不互换 |
| `badge` | 3 | 4 | color | 文字或 Metric |
| `list` | 36 | 70 | connector, gap, marker | Markdown 列表 |
| `list-item` | 36 | 232 | 无 | Markdown 列表项 |
| `table` | 26 | 70 | 无 | 规则数据用 Table 或 Markdown |
| `table-row` | 26 | 381 | 无 | 转 rows |
| `table-cell` | 26 | 1054 | align, header | 区分表头与正文，必要时保留对齐 |

## 输入与事件

| 节点 | 消息数 | 调用点 | 观察到的属性 | Nomi 可采用的表达 |
| --- | ---: | ---: | --- | --- |
| `label` | 13 | 97 | 无 | 绑定目标控件的 label |
| `slider` | 16 | 89 | marks, max, min, onChange, step, value | Slider + 数值 state |
| `button` | 15 | 83 | block, color, disabled, onClick, size, variant | Button + 已支持动作 |
| `pressable` | 10 | 22 | align, background, border, flex, gap, onClick, padding, radius, width | 仅明确的本地操作可改为 Button |
| `segmented-control` | 13 | 34 | onChange, options, value | SegmentedControl + 枚举 state |
| `checkbox` | 13 | 25 | checked, lineThrough, onChange | 二值枚举近似，普通待办用 Markdown |
| `radio-group` | 15 | 43 | direction, onChange, value | 单选枚举近似 |
| `radio` | 15 | 144 | value | 枚举选项 |
| `input` | 1 | 1 | inputType, onChange, value | 字符串可用 TextInput，数值需另定约束 |
| `select` | 9 | 27 | onChange, options, value | 少量固定选项可改分段控件 |

## SVG 图形

| 节点 | 消息数 | 调用点 | 观察到的属性 | Nomi 可采用的表达 |
| --- | ---: | ---: | --- | --- |
| `svg` | 18 | 90 | viewBox, width, xmlns | 识别 Plot 或 Scene，保留坐标关系 |
| `rect` | 18 | 191 | fill, fillOpacity, height, opacity, rx, stroke, strokeDasharray, strokeOpacity, strokeWidth, width, x, y | Scene 的 rect，样式受限 |
| `circle` | 12 | 48 | cx, cy, fill, fillOpacity, r, stroke, strokeDasharray, strokeOpacity, strokeWidth | Scene 的 circle |
| `ellipse` | 1 | 1 | cx, cy, fill, fillOpacity, rx, ry, stroke, strokeOpacity | 无直接等价 |
| `line` | 3 | 10 | opacity, stroke, strokeDasharray, strokeOpacity, strokeWidth, x1, x2, y1, y2 | Scene 的 line |
| `polyline` | 5 | 10 | fill, opacity, points, stroke, strokeLinejoin, strokeWidth | 可判定的折线改为 Plot 或有界线段 |
| `path` | 17 | 212 | d, fill, fillOpacity, opacity, stroke, strokeDasharray, strokeLinecap, strokeOpacity, strokeWidth | 可判定的函数改为采样曲线 |
| `g` | 3 | 3 | clipPath, opacity | 只在可等价展开时处理 |
| `defs` | 2 | 2 | 无 | 无直接等价 |
| `clipPath` | 2 | 2 | id | Plot 自带视窗裁切，无任意剪裁 |

## 运行时占位

| 节点 | 消息数 | 调用点 | 观察到的属性 | Nomi 可采用的表达 |
| --- | ---: | ---: | --- | --- |
| `__chatgptClientDefinedWidget` | 18 | 82 | invocationId, key | 按结构化引用解析，缺失时回退 |
