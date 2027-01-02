# 设计原则

Nomi / 知己是个人一站式工作台，涵盖学习、笔记、信息 hub、知识、健康与财富管理，并可扩展到家庭成员。功能边界见 [产品规格](product-specs/personal-workbench.md)，前端实现见 [FRONTEND.md](FRONTEND.md)。

## 体验方向

quiet、personal、less is more。让用户轻松收集、记录、整理、阅读、查询和理解自己的长期上下文。增加领域能力时，保持清楚的导航和聚焦的内容区，避免把所有模块和指标堆到首页。

## 桌面

[窗口与侧栏](design-docs/typography/index.html#sidebar)可拖动宽度对照调整前和当前布局，也可勾选「手动收起」。桌面主窗口最小 480 × 600 px。文稿和画布在窗口宽度 ≤ 720 px 时自动收起左栏，拉宽到 > 720 px 时仅恢复自动收起的侧栏。最窄时仍能从左边缘悬停查看文稿树。Web 在 600 px 及以下使用抽屉导航。设置和 Duo 维持各自布局。

沿用从 AIFi 迁入并经过迭代的 Electron 外壳、inset sidebar / document panel、导航历史、主题、搜索、设置与对话交互。细节与 token 见 [桌面设计基线](design-docs/desktop-design.md)。其中金融内容与品牌图形是迁入基线，Nomi 产品定位以当前规格为准。

保留成熟交互，再逐项改造领域页面。桌面不照搬 iPhone 底栏；窗口控制交给系统，renderer 不伪造系统三色按钮。

桌面右上角的[文稿操作菜单](design-docs/typography/note-menu.html)宽 212 px，内边距 7 px，文字行至少 37 px，分隔线上下各留 5 px。顶部快捷操作为 18 px 图标、36 px 圆形命中区，支持悬停和键盘提示。当前视图名超长时省略尾部。Finder 子菜单区分定位当前文稿和打开子文稿目录。文稿属性保留开关，删除单独放在末行。侧栏、右键菜单和 Web 保留完整文字，Duo 使用原生菜单。

桌面和 Web 的[页面视图子菜单](design-docs/typography/index.html#interface)分隔线上下各留 4 px。视图列表最小高度为一行，跟随 `--ui-menu-row`，默认 30 px，触控时为 38 px。Duo 沿用原生菜单。

## 文稿阅读与排版

[通用操作图标](design-docs/typography/toolbar-icons.html)统一使用 OpenAI Apps SDK UI。桌面顶栏的分享用 `Share`，发布和面板内发送用 `Messaging`，均为 16 px。更多菜单沿用 19 px 的 `DotsHorizontal`。Web 和 Duo 阅读器复用同一套操作图形，保留各端的按钮尺寸。Duo 全屏附件分享使用 19 pt 图标和 44 pt 按钮。品牌标志、原生控件和图库缺少的专用工具保持原样。

[只读分享](design-docs/typography/share-icons.html)使用方框上箭头，位于桌面正文右上角。入口 32 × 32 px，图标 16 px，展开时显示中性圆底。面板宽 278 px，距视口至少 10 px，上内边距 10 px，其他三边 13 px。标题 14 px，按钮 13/20 px，说明与地址 12/18 px。访问条件常驻，ⓘ 展开分享范围。复制后显示对勾，地址聚焦时全选。断链图标在原面板内打开撤销确认。[首版及访客样稿](design-docs/typography/readonly-share.html)保留供对照。[全格式分享页](design-docs/typography/rich-share.html)与桌面共用正文度量，最大栏宽 656 px，正文 16/25 px，标题 28/38 px，两侧至少 20 px。视口不超过 540 px 时正文区上边距由 36 px 缩至 24 px。[分享页页头](design-docs/typography/share-header.html)左侧保留 Nomi 图标与名称，右侧留空。访客在[正文阅读区](design-docs/typography/share-selection.html)可用浏览器原生选区跨段复制标题、正文、表格、代码和图注。画布背景拖动平移，卡片正文可选。页头和控件不参与框选。访客可缩放、平移、全屏查看画布，操作交互块和预览附件。新建前面板直接提示可下载附件，旧链接展示原范围。Web 工作台、Duo 原生界面和画布不提供管理入口。

[文稿发布](design-docs/typography/publish-icons.html)位于桌面正文右上角，纸飞机入口在分享与文稿操作之间。图标按钮 32 × 32 px，展开时显示中性圆底。面板宽 278 px，距视口至少 10 px，内边距 7 px，超高时内部滚动。每行至少 44 px，名称 14 px，动作与时间 12 px。账号在悬停或聚焦时显示，公众号公开发布有额外提示。记录、设置和发送使用图标，发送按钮显示勾选数。记录按渠道图标、状态和时间排列，展开查看目标、版本和回执。Web、Duo 和画布不展示发布入口。[打开时](design-docs/typography/publish-icons.html#opening)立即显示三行和底栏，首次本机读取完成前暂不可选。重开复用当前文稿的渠道和记录，公众号回执在后台刷新。[首版样稿](design-docs/typography/article-publishing.html)保留供对照。

[Duo 普通集合](design-docs/typography/collection-records.html)内嵌与整页共用布局。默认记录和标签 15.3 pt（0.9 rem），列标题 12.9 pt（0.76 rem），操作高度至少 44 pt。普通行预览最多三行，蓝色标题进入关联文稿。内容宽度不超过 440 pt 时收起布局图标，不超过 335 pt 时允许工具换行。表格、标签和看板分别横滑。Duo 切换集合布局时只高亮当前标签，集合外围不描边。Duo 点行打开整行面板，桌面与 Web 保留单元格内编辑。

[逐段合并与预览](design-docs/typography/merge-preview.html)采用方案 D。本机标注基线版本，云端标注当前版本。宽屏左中右依次为本机、可编辑结果、云端。内容区不宽于 790 px 或 790 pt 时，结果放在每对来源下方。选完点文稿卡片，macOS 弹出正文阅读窗，Duo 全屏阅读，返回保留选择。版本和回退边界见[同步复核](design-docs/sync-conflict-review.md)。

用浏览器打开[排版工作台](design-docs/typography/index.html)，可以并排对照 macOS 和 iOS、替换样稿、试调参数并导出差异。试调只影响预览。查看默认值用「全部规格」，查窄窗、触控和局部覆盖用「源码索引」。

[图片加载占位](design-docs/typography/index.html#image-loading)在 macOS、Web 和 Duo 正文中共用扫光样式。单张与并排图片立即按各自的显示宽度和裁剪比例留位，缺少尺寸时暂用 16∶9。图注留在下方。等待超过 100 毫秒后显示 8 点圆角灰块，1.8 秒扫光一次。开启减弱动态效果时静止。Duo 遇到临时网络错误时保留占位自动重试，手动重试成功后逐张补载同篇其他暂时失败的照片。

[图片压缩](design-docs/typography/index.html#compression)单张和批量都默认保留原图。手动选档后确认才会替换。macOS 可将静态 HEIC 原件压成 JPEG 或 WebP，Web 跳过 HEIC，Duo 仅展示压缩记录。[调整前后对照](design-docs/typography/index.html#compression-manual)使用同一张照片和一张透明插图。[批量压缩失败重试](design-docs/typography/index.html#compression-retry)在 macOS 与 Web 保留失败行和文件名。点击错误提示旁的圆形箭头只重算该图片，其他选择不变。

工作台中的字号、行高和间距统一按逻辑尺寸读数。一个单位在 macOS 桌面对应一个 CSS px，在 iOS 原生界面对应一个 pt。源码索引保留实现单位，字重、百分比与相对字号单独标注。

[字体度量校准](design-docs/typography/index.html#metrics)用同一份中文、英文和混排短句对照调整前和当前实现。macOS 和 Duo 的文稿标题、各级小标题和正文统一使用 Spectral 搭配苹方。macOS 的 Nomi 字标、侧栏和其他操作界面沿用 DM Sans。文稿上升和下降度量分别为 88% 和 20%，正文光标高 16 px。WebKit 让苹方按自身度量对齐行框，原生文本用 Core Text 将汉字下移默认 1，随字号缩放。默认字号下，中文样稿的上下留白为 macOS 4.5 / 5.5，Duo 6 / 5.7。数值取决于字形。工作台保留其他实验和画板草稿。更新正文字体时，同步复测[macOS 截图](generated/verification/20270101-mac-spectral/mac.png)、[Duo WebKit 截图](generated/verification/20261228-font-metrics/ios.png)、[Duo 原生样稿](generated/verification/20261228-font-metrics/ios-native.png)和[行框读数](design-docs/typography/font-metrics.js)。

在[正文与换行 · Substack 对照](design-docs/typography/index.html#substack)中，左栏显示 Nomi 当前值或本地试调，右栏按 [LeoTalk 文章](https://ifuryst.substack.com/p/gpt-56)的网页样式排同一份文字。宽屏正文为 19 / 30.4 px，栏宽 728 px。窄屏正文为 17 / 27.2 px，两侧各留 16 px。两种布局相邻段落都留 20 px。默认使用 Nomi 栏宽比较，取消「同栏宽」可还原对应网页栏宽。参考栏可把相邻非空行当作独立段落或段内换行，两种映射均保留空行。这是阅读对照，未改变 Nomi 的换行语义或基线。

修改排版后，在仓库根目录运行 `node docs/design-docs/typography/sync.mjs` 更新工作台的共享参数和源码索引，用 `--check` 检查快照。组件局部值和折算值需要对照来源复核 [catalog.js](design-docs/typography/catalog.js)。工作台按默认文字大小模拟，动态字体、字形和安全区仍以真机为准。

先让正文读起来舒服，再用标题和属性帮助读者找到位置。两端共用内容层级、换行语义和间距规则，字号、行高与栏宽按字体和阅读距离分别确定。对照时使用同一份中英文样稿，比较侧栏、正文和标题在各自窗口中的比例。

- **正文比侧栏大一档。** macOS 精细指针下侧栏为 14 px，正文为 15 px，行高 24 px。Duo 的侧栏跟随系统正文，默认约 17 pt，文稿正文为 18 pt，行高 28 pt。保留各自的西文字体和 Duo 的动态字号。
- **文稿标题和前两级标题加重。** macOS 的文稿标题为 28 px，Duo 为 32 pt。文稿标题与 H1、H2 的目标字重为 700，H3 至 H6 为 600。小标题逐级收小，标题与下文之间的距离小于上一节与标题之间的距离。缩窄窗口时优先让文字自然折行。
- **正文回车和空行。** 同一块内每次回车写入一个 LF。普通正文、可编辑空行和普通列表相邻时，每个交界只留一份额外间距，macOS 为 16 px，Duo 默认 16 pt 并随系统字号缩放。相邻正文块也使用该间距。同级列表项、[父项与子项](design-docs/typography/index.html#list-indent)以及普通列表项内的独立段落沿用此间距。自动折行和段内软换行不加留白。连续两次回车保留一整行空白，两段文字的行首相距 80 px 或 88 pt。[退出空列表项](design-docs/typography/index.html#list-exit)时光标回到正文左缘，下文在退出和输入首字时都保持原位。Markdown 结构分隔不占可编辑行。待办、标题、引用、代码和图片沿用各自间距。

### 文稿属性与交互块

属性和交互块各用一套文字层级。默认字号如下。属性随系统设置，DIL 卡片使用 [App 方案](design-docs/typography/dil.html)的 CSS 像素。

| 内容 | macOS 与 Web | Duo |
| --- | --- | --- |
| 属性名 / 值 / 标签 | 13 / 14 / 13 | 13 / 14 / 13 |
| DIL 默认标题与读数 | 16 | 16 |
| DIL 控件名称 / 辅助文字 | 14 / 14 | 14 / 14 |
| DIL 常规操作按钮最小高度 | 36 | 44 |
| DIL 卡片内距，常规 / 窄屏 | 16 / 13 | 16 / 13 |

**属性以值为主。** 名称、图标和「未填写」使用次要文字色。值用正文色，标签间隔 6。收起时按控件边缘量间距，属性组之间留 18。桌面名称和值各有 5 px 左右内边距，中间另留 4 px，让[悬停底色与输入框](generated/verification/20261227-properties/spacing.png)清楚分开。Duo 无水平内边距，名称与值之间留 8 pt。展开后按列对齐，宽栏的值从首个图标左缘向右 128 处开始。文字行高 20，展开的单行属性至少高 36。首行的位置和字号保持稳定，长标签允许换行。Duo 极窄分屏改为上下排列，添加和展开按钮保留 44 × 44 pt 触控范围。详见[文稿标题下的属性](UIUX_REFERENCE.md#文稿标题下的属性)。

**属性名和值分别操作。** 只有属性名在悬停、按下或面板打开时显示中性底色。保留属性值本身的标签色和键盘焦点提示。点名称直接打开[两行编辑面板](generated/verification/20261227-properties/property-key.png)。第一行可改名，右侧垃圾桶删除整个属性，删除前确认。第二行放类型、取消和保存。iOS 底部面板的[名称输入框](generated/verification/20261227-properties/iphone-key-keyboard.png)紧贴键盘上方，只有选项列表放不下时才允许上拉展开。点单选或多选的值打开[选项列表](generated/verification/20261227-properties/property-choices.png)，空值同样可点。搜索框兼顾新建，拖动左侧手柄排序，点行尾「…」进入[选项编辑](generated/verification/20261227-properties/option-details.png)。改名、换色、上移、下移和删除在同一处完成。保留至少一个选项，删除前确认。选中项用勾号标记。继承的选项由定义所在文稿管理。见[两端操作截图](design-docs/editor-patterns.md#属性面板是编辑样板)。

**不兼容的交互块**沿用块内状态提示，位置与正文顺序不变，不显示失效工具，也不遮挡其他内容。见[同稿对照](design-docs/typography/dil.html)。

**交互块使用 DIL 声明的布局。** 两端共享浅色卡片、灰色分组底、16 px 卡片圆角与 8 px 默认间距。显式尺寸和间距遵从源码。macOS、Web、只读分享页与 iOS 的文稿交互块均无外框。普通布局与正文齐边，DIL 卡片自身保留 1 px 描边，同块内后续表格和时间线在卡片外独立排版。见[交互块外框对照](design-docs/typography/dil-border.html)。视口不超过 550 px 时行允许折行，标签为 14 px，辅助文字为 12 px。Duo 滑杆和常规按钮保留 44 pt 触控高度。原排版表中的 portable 参数仅供旧稿对照。详见[交互块阅读风格](UIUX_REFERENCE.md#交互块阅读风格)。

具体数值见[跨端排版表](generated/manuscript-metrics.md)，[macOS 阅读样稿](generated/verification/20270101-mac-spectral/manuscript.png)和[两端同文对照](UIUX_REFERENCE.md#跨端文稿间距核对)用于验收。调整排版时从[共享参数](../packages/ui/manuscript-metrics.mjs)生成桌面样式、Duo 配置和对照表，运行 `pnpm typography` 后用 `pnpm check` 检查。验收覆盖阅读、进入编辑、输入、退格、保存与重开。

## 文稿写作

桌面与 Web 的[正文留白框选](design-docs/typography/block-selection.html)从左右任一侧起拖，选框碰到可见内容块时，整块立即高亮。松手后保留高亮，范围与剪切和删除一致。统一使用 12% 不透明度的 #487bff。表格从表头到末行、代码从工具栏到正文都显示选中底色。图片、附件、画布、交互块、集合和引用等独立块在内容上方显示同色高亮，保留 2 px、25% 不透明度的蓝色外沿。选中不改变排版。

桌面和 Web 的[块手柄](design-docs/typography/block-motion.html)首次悬停直接定位，跨块时沿纵向滑动 160 毫秒，缓动曲线为 `cubic-bezier(.25,.45,.25,1)`。连续换行时从画面上的当前位置转向。标题或列表有折叠箭头时，箭头随手柄一起移动。指针进入按钮即可操作，开启「减少动态效果」时直接定位。

[正文标题折叠](design-docs/typography/heading-fold.html)使用实心小三角，放在有下文的 H1 到 H6 首行左侧。Duo 点到标题行才出现，桌面和 Web 悬停标题文字或其上方留白时，[手柄与箭头同时出现](design-docs/typography/heading-fold.html#hover)，位置保持不变。点三角收起本节，箭头从朝下转到朝右，展开反向旋转，时长 160 毫秒。开启减少动态效果时直接切换。指针悬停或手指按下时只有三角变蓝。文稿名称、列表与代码块保留原操作。

[Duo 连续回车对照](design-docs/typography/typing-viewport.html)使用同一篇图文样稿展示输入位置。软件键盘已打开时，新行触底后，光标下沿距格式栏顶边约 12 pt。之后每次回车只上移实际增加的高度。正文行距仍随系统字号变化，桌面端不变。

[内容块操作栏对照](design-docs/typography/block-tools.html)保留调整前与当前的同文样稿。桌面单行文稿浮栏为 44 px 圆端，AI 按钮只有星光图标。正文、小标题和引用可按段对齐。Duo 按焦点更换同一条原生底栏的操作，收键盘后仍可使用。详见[各块动作与保存规则](design-docs/block-tools.md)。

遵循用户明确要求的 less is more：单一富文本编辑，优先粘贴自适应内容；不展示 Markdown 切换、文件导入或重复的历史按钮。macOS 通过分享左侧的下载图标[导出单篇文稿](design-docs/typography/note-export.html)。文件名和清单放进详情，底部只留一行操作。常用操作收进内容上下文，能够清晰表达的动作用图标并配可访问名称 / tooltip，不堆说明文字。保存状态安静稳定，目录默认在正文左侧收为短线、悬停展开，只有用户固定时才占据侧栏。表格以轻边框和留白服务阅读。

阅读时先看到内容，操作跟随当前对象出现。新增交互先对照[文稿编辑与选择](design-docs/editor-patterns.md)。快捷动作沿用图片浮栏，选择沿用属性选项列表，改名、改址等需要确认的操作沿用属性编辑面板。两端保持动作含义和顺序一致，分别适配鼠标、键盘与触摸。

文稿列表、更多按钮和标题输入使用轻微底色或文字反馈，标题保持纯净。鼠标点击不留下整块焦点框。键盘用户始终能看清当前位置，内容操作栏的按钮用内描边标出键盘焦点。

桌面和 Web [固定目录](design-docs/typography/outline.html)后，标题和正文在扣除目录的剩余区域居中，正文保持 656px 栏宽。目录随标题和可用空间调整，长标题单行省略。取消固定或仅悬停预览时，正文在整个阅读区居中。目录与正文以留白区分，不加竖向分割线。块属性菜单及其子菜单展开期间保持原块锚点，菜单焦点不能跟随旧正文光标切换目标。

块类型图标（空行加号）悬停即可展开，延迟收起以便进入菜单 / 子菜单；六点仅负责拖动。公式直接在附近浮层编辑并即时预览，Esc 或外部点击结束，不再使用遮罩弹窗与保存按钮。公式对齐和表格复制文本 / CSV 下载使用菜单内图标。文稿分割线横贯正文栏，两端都用 1 px 的半透明灰线，颜色为 28% 不透明度的 #808080。

空行加号在悬停 / 展开时也不描边。输入、删除或开始中文组词时隐藏所有左侧块工具，鼠标静止时不恢复；下一次鼠标移动后，只显示悬停行的工具，不因正文光标或焦点常驻。

代码块使用克制的语法颜色，复制等操作在悬停或键盘聚焦时出现，触屏保留可见入口。正文图片平时不加外框、卡片标题或文件名条。桌面与 Web [从外部拖入图片](design-docs/typography/index.html#image-external)沿用文稿内的左右竖线、上下横线和[列表缩进提示](design-docs/typography/index.html#drop-line)。拖到列表项下半部或其下方间隙的文字一侧即可直接归入该项。macOS 从浏览器拖入网页图片也沿用这一落点。将[并排图片拖到通栏横线](design-docs/typography/index.html#image-detach)时，图片连同图注独立成行，原行剩余图片按原比例铺满。拖到其他行并排或[直接删除图片](design-docs/typography/index.html#image-delete)时也遵循此规则，只剩一张时等比显示到正文全宽。图注距图片 4 px，使用 13 px 灰色正体，居中显示。阅读与编辑时保持相同的字形和位置。没有图注时不占位，主动添加后才显示输入框。段落中的链接默认只显示蓝字，桌面悬停才显示下划线。独立附件按内容选择视图，桌面 PDF 适宽连续阅读，预览不可用时仍可从文件卡片取回可用原件。

Duo [拖图到列表项](design-docs/typography/list-image-drop.html)时，当前项连同标记使用 8 pt 圆角的中性底色，浅色模式为 `#f1f1f1`，深色模式为 `#343434`。高亮止于子列表上方。两段提示线同高 2 pt，浅色模式为 `#222`，深色模式为 `#fafafa`。短段从正文块左边起，覆盖全部缩进，距当前项文字 2 pt 截止，不透明度 40%。长段从文字起点延伸至正文右边。桌面对应线高和间隔均为 2 px。

Duo 使用原生底栏时，[代码块](design-docs/typography/code-selection.html)采用 8 pt 圆角。选中后原有的 1 pt 中性边框从前景色的 10% 提高到 32%，不另画外框。标题行高 44 pt，备注与语言分别距两侧内缘 16 pt，间隔至少 10 pt。长备注在末尾省略。桌面保留行内操作。

## 移动端

[附件预览对照](design-docs/typography/attachment-preview.html)用同一份文件比较 macOS、Duo 原卡片和初版正文预览。[附件阅读与画布](design-docs/typography/attachment-tools.html)展示当前全屏工具、代码操作、加载与失败状态以及画布文件。预览只显示内容，长按文件后在原生底栏操作。CSV 表头跟随外观，宽表只在块内横滑。PDF 和演示文稿保留页面原色。具体范围见[文件预览规则](design-docs/attachment-previews.md#ios-文稿内的文件)。

iOS 延续系统控件、Dynamic Type、语义色、标准导航和 sheet。当前 SwiftUI 客户端以文稿为首页，Duo 展开横屏并排显示目录和正文，竖屏与折叠外屏使用可收起的目录。资料 / 对话 / 家庭、Today、Log 与营养 timeline 为历史探索。

## 共同原则

- 内容优先：原始材料、笔记、来源、事实与 AI 结论比装饰重要。
- 清晰优先：安静的中性色、可扫描的层级、适当留白和轻量动效。
- 低摩擦：快速收集，之后可整理和修正；空态提供一个真实可完成的动作。
- 可信：区分事实、推断、不确定性和示例，引用能回到来源；不制造焦虑、评分压力或夸大 AI 能力。
- 归属明确：个人私有、成员资料和家庭共享始终清楚；不以家庭扩展牺牲个人隐私。
- 各领域保持自己的语义；健康不是整个产品，也不把工作台做成医疗驾驶舱或自动交易界面。
