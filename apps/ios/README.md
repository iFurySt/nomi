# Nomi 移动文稿

SwiftUI 的 iPhone / iPad 客户端，开发与验收设备是 iPhone Duo。目录收起时按钮显示两横，展开时显示 ×。点按钮或从左边缘向内拖动都可以打开目录。外屏和分屏的临时目录展开后，新建文稿在 × 下方，个人和搜索留在底部。轻点操作栏上露出的文稿即可收起目录。文稿列表直接排在 Nomi 标志下方。资料库为空时，正文中央仅显示文稿图标，点正文空白处即可新建文稿。

展开内屏分屏时，左窗口的操作栏靠左，右窗口靠右。两边都使用临时目录，正文和编辑浮栏为操作栏留出空间。分屏、折叠外屏、横放内屏和竖放内屏的目录开合、按钮顺序与点击行为统一见 [Duo 文稿操作栏规范](../../docs/UIUX_REFERENCE.md#duo-文稿操作栏)。

纵向操作栏随系统状态区换边。分享调用系统分享面板，内容为当前文稿的标题和正文。「更多」提供锁定或解除编辑锁定、文内查找、添加属性、设为索引页或显示正文、插入普通集合、插入文稿集合、移动文稿和删除。编辑锁保存在本设备，锁定后仍可阅读、查找和分享。文内查找使用系统查找栏，可在整篇文稿的匹配处前后跳转。移动会在同一资料库内保留文稿及其子文稿，可选根目录或其他文稿作为目标。编辑时可点 ✓ 或键盘浮栏最右侧的键盘图标保存并回到阅读。当键盘或音乐播放占用操作栏空间，点系统「…」可完成编辑或撤销输入。新建文稿默认位于根层。

长按目录中的任一文稿，可选「新建子文稿」「移动到…」「删除文稿」。移动与删除共用正文「更多」的目标选择和删除确认。删除前显示所有层级的子文稿总数，并说明只从此设备删除或同步到其他设备。确认后整棵分支一起删除。要保留某个子文稿，先把它移到分支外。同步期间分支内容或成员有变动时需要重新确认。画布上的文稿卡片和相连的线一并移除，仍由其他文稿或画布使用的内容块和附件保留。

根文稿沿目录左边缘对齐。子文稿每深入一层向内缩进 12 pt，最多六级。叠页图标表示有子文稿，单页图标表示末级文稿。点父文稿会打开正文并展开子级，再点同一行会收起子级。横放内屏可同时看到目录和正文。临时目录中，点父文稿后可继续选子项，也可关闭目录阅读当前正文；点末级文稿会直接收起目录。目录记住已展开的分支，同一姿态下重新打开也保留滚动位置。父文稿正文后列出可直接打开的一级子文稿。通过正文或搜索打开后代文稿时，目录会展开它的上级。

点「更多 → 插入普通集合」，选正文开头、块间或末尾。新集合从一个表格开始。点「新建」添加记录，点首列或单元格打开整行，保存后生效，取消保留原值。点表头可改首列名称或维护文本、单选和多选列。表格横滑可找到「添加属性」。点蓝色文稿标题进入关联文稿。升级记录、配置和编辑数字与日期时间等高级列仍在桌面端完成。移除普通集合需确认，块里的普通记录随块移除，关联文稿保留。

「更多 → 插入文稿集合」列出直属子文稿。点「更多 → 设为索引页」优先展开正文中的第一块集合，无内嵌集合时查看直属子文稿。也可以从指定集合展开，点「显示正文」恢复原文。删除视图、移除文稿集合都会保留子文稿。

同步文稿中手动插入的文稿引用会按原位置显示目标的当前标题与图标。点整行即可打开，锁定阅读时也能跳转。目标已删除或不属于当前资料库时，保留引用时记录的标题，显示「文稿不可用」。

索引页和内嵌集合支持列表、表格、看板。点视图旁的加号新增视图，点调节按钮设置名称、布局、分组、筛选、排序和可见属性。配置随文稿保存。普通集合的操作留在表头，子文稿集合点视图标签后使用原生底栏。在子文稿集合中，点表格中的属性值编辑子文稿，点表头编辑父级属性。没有属性时可用「创建状态看板」添加状态选项。点列内「新建子文稿」自动填写分组，拖动卡片右侧的手柄可切换分组。多选值保留其他分组。

## 运行

离线阅读器的通用操作图标从 [共享目录](../../packages/ui/src/components/icons.ts) 引入，使用 OpenAI Apps SDK UI。附件分享复用桌面分享的 `Share`，图标 19 pt，触控区域 44 × 44 pt。集合、属性、图片、交互块和代码操作沿用各自尺寸。通过 `ManuscriptRenderingTests/testEnlargedCodeToolsAcrossDuoViewports` 核对各视口的分享、查看原件、源码及复制图标。

本地开发与回归统一复用一台 iPhone Duo 模拟器和现有的 iOS 27.1 运行时。命令行 UI 测试指定这台设备，并传入 `-parallel-testing-enabled NO`，避免 Xcode 创建模拟器副本。先在仓库根目录用 Node 24 和 `pnpm install --frozen-lockfile` 安装依赖。Xcode 构建时会把 Markdown 解析器和公式排版打入应用，阅读时可离线使用。在此目录执行以下命令，生成的工程留在本机。

```sh
xcodegen generate
open NomiMobile.xcodeproj
```

在 Xcode 选择 NomiMobile 和 iPhone Duo，运行。工程最低目标为 iOS 18，实际验收环境为 Xcode 27.2、iOS 27.1 模拟器。

## 文稿与同步

本机资料库无需账号，每篇文稿使用应用私有目录内的 v1 `.nomi` 包，子文稿存入父包的 `children/` 并更新 `childOrder`。Duo 折叠外屏从标题和正文开始。点标题或正文可在点按位置输入，点文末空白可续写。单正文块的基础段落、各级标题和简单列表在阅读和编辑时共用一个 TextKit 2 原生文本视图。无序标记在布局时显示为圆点，正文保留原始标记。属性、附件、复杂列表、引用、链接、代码块、表格和公式等仍由离线阅读器排版和编辑。占位段落显示为可编辑空行。点入后退出保留原文，输入会替换该段的占位符。代码和转义文本中的同名字面量照常显示。从其他应用切回时，如果系统已回收 Markdown 排版进程，会用当前文稿和草稿恢复正文及阅读位置。点文字可在原位输入，周围的标题、清单、表格和公式保留排版。点代码块中的文字会在该行开启输入。键盘弹出时，输入行仍完整可见就保持原位。若被键盘或工具栏遮挡，正文向上移动，露出光标行和下一行。收起键盘时保留当前位置。退格可以从文末空行接着删除上一行，也能跨过行内格式继续删除原文。普通文稿第一行是标题，回车进入正文，在原生正文首行行首退格，该行的可见文字并入标题，光标停在连接处。再次回车会在这里拆回正文，保留手动留出的空行。从正文向下拖过键盘上沿，键盘会随手指移动。完全收起后自动保存并回到阅读，操作栏的 ✓ 同时消失。编辑时旋转屏幕也会保存当前文稿、收起键盘并退出编辑。也可以点 ✓ 完成编辑，点回正文即可续写。保存失败时保留编辑内容。本机文稿在同目录原子替换，删除前确认。手机管理自己创建的 Markdown 文稿包及其中的属性和集合；桌面已有的文稿通过云库读取。

正文默认 18 pt，中文使用苹方，西文使用离线 Spectral。文稿标题和各级小标题中的西文使用 Spectral Bold，中文使用苹方半粗体。正文汉字在默认字号下增加 0.5 pt 字距，随字号等比缩放。WebKit 让汉字使用苹方的行内度量，按行框顶端对齐。原生输入框用 Core Text 单独下移汉字，默认 1 pt，随字号缩放。保留 28 pt 默认行高与 Spectral 的英文基线。用 `testHanBaselineAcrossDuoViewports` 核对折行、编辑选区和中英文切换。西文、标题、代码和表格保持原字距。文稿标题 32 pt，H1 到 H6 依次为 28、24、21、19、18、17 pt，随系统字体大小缩放。阅读和编辑时双指捏合不会缩放文稿。宽屏正文居中，每行最多占 620 pt；窄屏的外侧页边距为 24 pt，靠 Duo 操作栏的一侧从操作栏内缘留 12 pt。在系统安全区内，首行上方留 8 pt，单篇文稿末尾留 24 pt。基础文稿和富文稿共用正文行高。同一块内每次回车写入一个 LF，相邻正文行之间（含可编辑空行及跨块正文）默认增加 16 pt，随字号缩放。自动折行和段内软换行不增加留白。两个换行之间的空行可以直接点入，退格一次删一行。两行之间的留白以中线为界，上半区定位到上一行，下半区定位到下一行。保留点按的横向位置，点在短行末尾以右时光标落到该行末尾。默认正文、折行和空行都高 28 pt。标题、列表和图文间距按[跨端排版对照表](../../docs/generated/manuscript-metrics.md)执行。调整[共享参数](../../packages/ui/manuscript-metrics.mjs)后在仓库根目录执行 `pnpm typography`，由它更新 `ManuscriptMetrics.swift`、桌面 CSS 和对照表。行高和间距随字号缩放。相邻 Markdown 块之间也按正文、标题和列表的实际类型取间距，连续标题只留前一个标题的段后间距。滚动条位于屏幕最右侧。正文避开 Duo 浮动操作栏，宽表格可以横向滑到操作栏下方。点进编辑后沿用阅读时的栏宽和文字位置。[Duo 英文标题与行距对照](../../docs/generated/verification/mobile-documents/duo-reading-jd.png) · [旧版 Duo 正文间距对照](../../docs/generated/verification/mobile-documents/duo-manuscript-spacing.png) · [旧版 Duo 文稿排版与滚动条截图](../../docs/generated/verification/mobile-documents/duo-reading-typography.png)

轻点代码头或进入代码行后，原生底栏提供折叠、编辑名称、选语言、自动换行、行号和复制。代码头保留名称和语言，正文折叠后仍可复制。行号默认显示，关闭后收回左侧留白。自动识别、语言别名和语法配色与桌面共用同一套语言定义。未知语言或超过 50,000 个 UTF-16 码元的代码按纯文本显示。设置沿用桌面 Markdown 围栏的 `nomi=` 元数据。缩进代码块首次修改设置时转换为围栏形式。锁定编辑时不显示编辑底栏。搜索命中折叠内容会临时展开。

Duo 的操作栏在左侧或右侧时，向下阅读仍可使用目录、分享、更多和新建按钮。只有操作栏在顶部时，向下阅读约两行（48 pt）后才会收起这组按钮。回滚 16 pt、回到文首、切换文稿、操作栏换边或进入编辑时恢复。已固定的目录和系统状态区域保留，正文宽度不变。使用 VoiceOver 时操作按钮常驻。

正文链接在阅读和编辑时都显示为蓝字，无常驻下划线。阅读时轻点即可打开。编辑时轻点链接会先显示编辑面板，可改文字和地址、复制地址或点「打开」。橡皮擦移除链接并保留原文。点 ✓ 保存，点 × 或下滑放弃修改。选中文字后点链接图标，或在 Aa 格式面板新建链接。地址支持 http、https 和 mailto。

阅读时，标题、列表、待办、引用、表格、代码、链接和 LaTeX 公式按 Markdown 排版。点待办框可直接切换完成状态，点链接可打开目标。编辑时，格式工具在可用正文区域居中悬浮，正文可滚到按钮下方。原生底栏按焦点换按钮。正文提供 Aa、段落对齐、待办、表格、附件与更多。选字后显示行内样式和对齐，列表优先显示缩进与列表类型。键盘可见时贴上沿，右端收键盘保留选择。键盘隐藏或连接外键盘时贴正文底部，点勾结束。长按独立附件、引用和分割线可选中对象。子文稿集合的视图切换留在正文，管理动作进入底栏。普通集合可直接在表头切换和管理视图。参见[逐块对照](../../docs/design-docs/typography/block-tools.html)。点 Aa 后，「格式」（Format）面板接替键盘。可按字号预览选择标题或正文，也可在分段按钮组里叠加粗体、斜体、下划线和删除线。面板距窗口左右和底边各 8 pt，底角随折叠和旋转后的屏幕轮廓调整。可在正文中换选文字，连续应用段落和文字样式。点面板上的关闭按钮回到输入。待办、表格、编号和项目列表从工具栏直接作用于正文。表格从两行两列开始。正文表格沿用桌面端的圆角、细分隔线与表头配色。未指定列宽时平分正文栏，指定列宽时保留原值，其余列平分剩余空间。自动列按系统字号留出最小宽度，空间不足时仅表格横滑。移动列会保留该列的宽度，新增列使用自动宽度。从电子表格复制多格内容后，可从当前格开始粘贴。单格内的换行随该格一起保存和移动。点单元格直接输入，回车或 Tab 到下一格，Shift-Tab 回到上一格。末格继续前进会新增一行，在空白末行按回车可回到正文。点上方或左侧的手柄选中整列或整行，系统菜单提供插入与删除；长按手柄后拖动可调整顺序。长按生效时，整行或整列以半透明浮层显示当前内容。预览随手指自由移动，包括斜向拖动。蓝色横线标记行的插入位置，竖线标记列的插入位置。松手保存新顺序。支持触感的设备在拿起、跨过目标和放下时给出轻反馈。点正文表格任意单元格，再点键盘工具栏的表格图标，可独立开关「表头行」与「表头列」。默认只突出首行，开关只改变样式，移动数据后仍突出首行或首列。设置与桌面端共用，保留列宽。底栏提供行列操作与拷贝，更多菜单可共享、转换为文本或删除整张表。点按公式后可复制或点铅笔输入 LaTeX。块公式还可独立对齐。正文、表格和独立公式按同一内距高亮当前公式，输入框上方同步显示排版预览。独立公式上下采用正文段距。表达式尚未写完整时保留上一次的排版。点勾保存，或点另一处继续编辑。编辑锁会同时关闭格式操作和待办勾选。[Duo 正文实测截图](../../docs/generated/verification/mobile-documents/duo-rich-manuscript.png)

长按系统键盘的空格键后，上下滑动可以在正文、有序列表和无序列表之间连续移动光标。松手后可在落点直接输入。手动留出的空行可以停靠，排版间距不占一行。原生文稿的标题与首个正文块共用选区。离线阅读器中，含普通列表的连续正文块紧接标题时，光标也能进入标题再移回正文。各块独立保存，属性、表格、公式和附件沿用独立操作。

写列表时，可点键盘工具栏的有序或无序列表，也可在正文行首输入 `1.`、`1)`、`-`、`+` 或 `*` 后再输入空格。标记会立即排版，换行的文字与项目正文对齐。普通列表与正文共用字号和行高，默认 18 pt 字号、28 pt 行高。普通列表的同级项、父子项、项内独立段落以及列表与正文之间均留 16 pt，随系统字号等比缩放。项内自然折行不增加间距。回车或退格退出空项和输入第一个字时，光标保持在同一行，下文保持原位。回车开始下一项，有序列表按当前显示的序号递增，无序列表沿用原标记。点回空列表项时，光标落在标记之后，标记只显示一次。仅切换光标位置不会改写文稿。在普通有序或无序列表项的第一个字前按退格，当前项变为左对齐的正文，光标留在第一个字前，前后项目保留。与普通正文相接的一侧只去掉原先为列表保留的 Markdown 分隔，手动多留的空行保持原数。列表项只有标记时，按一次退格或回车会整组移除标记和空格，光标回到同一行的正文起点。如果空项夹在两项之间，退出后只保留一行左对齐的空白正文。连续有序列表的后续同级项立即接续编号，例如原第 3 项变为第 2 项。无序列表保留标记，空行输入的文字属于正文。此时再退格一次会移除空行，光标回到上一项末尾。写完最后一项后连按两次回车，列表末尾只留一行可写正文。此时再按一次退格就回到上一项末尾。如果空行后已有正文，退格只删当前可见空行，保留列表结束分隔。后文仍从正文左缘开始。开始输入正文时，编辑器会自动补齐 Markdown 段落分隔，保存重开后正文仍独立于列表。标题、代码块、表格和待办沿用各自的输入规则。

在斜体、粗体等格式边界退格会删除前一个可见字符。删除整个带格式的词会一并移除成对标记。删除两个同样加粗或倾斜的词之间的空格后，可以直接在两词之间续写。默认字号下正文和空行的插入光标均高 22 pt。正文和标题的光标高度随各自字号调整。

打开目录，点账号图标（Duo 外屏位于搜索按钮上方，内屏位于目录右下），使用内置邮箱密码表单登录。登录后头像打开个人设置，账号区显示邮箱。「退出登录」紧跟「通用」和「数据管理」，随列表滚动。通用设置提供跟随系统、浅色、深色外观和系统 App 语言入口；访客也可从登录页进入。点工具栏的 ⓘ 可打开支持与隐私政策，并复制当前安装版本与构建号。首次使用 Google 或 Apple 登录时，系统按已验证邮箱找到原账号，或自动创建新账号。移动端固定使用官网服务。设备会话存钥匙串。目录和搜索统一显示设备上已有的文稿以及当前账号的文稿。已有文稿继续使用原来的存储位置；登录并连接同步服务后新建的根文稿自动同步，子文稿继承父文稿的存储位置。退出登录后仍可打开设备上的独立文稿。

云库缓存以服务地址、账号、云库 ID 隔离。编辑后先原子保存待提交事务，空闲约 3 秒上传，前台每 15 秒对账，恢复前台时即检查。首次从快照建立基线，后续拉取连续的增量日志；游标过期重新读取快照。提交回执丢失时沿用请求 ID 重试。无法自动合并时保留待同步内容，在「个人设置 → 文稿同步 → 对比版本」逐段选取正文或改写。点文稿卡片用 ManuscriptPreview 阅读合并全文，再确认保存。旧预览遇到新增本机保存或云端版本变化时失效。若整组还有无法拆分的争议，仍可将本机修改另存后采用云端版本。退出登录保留隔离缓存和待提交事务。

只有提交明确返回版本冲突时才拉取快照并尝试[跨端三方合并](../../docs/design-docs/sync-conflict-review.md)。构建时打包 manuscript-sync.js，JavaScriptCore 在独立 actor 内运行共享内核。文稿通过 JSON 参数传入。校验原始版本链、云端水位、完整文稿图和提交大小，保留所有未解决的分歧。安全合并时先保存原始队列和去重恢复记录，再以新请求 ID 写入合并结果。每轮最多两次自动重试。拉取期间有新保存时保留编辑基线。专项测试为 NomiMobileTests/CloudMergeTests 和隔离服务上的 CloudRoundTripTests。

从目录打开搜索，空输入显示最近访问的文稿。可筛选「全部」「标题」「正文」。多个关键词以空格分隔，支持中英文混搜。标题和反复选择的结果优先，正文结果附匹配片段，点按可定位到普通文本或 Markdown 并短暂高亮。

与 macOS 一样，原始匹配先显示。含汉字、无空格的短查询可由系统 `NLTokenizer` 在本机拆词，直接复用已有索引，把同一标题或同一正文行中的邻近匹配追加到「相关文稿」。例如「数据库备份」也能找到「数据库自动备份」。相关结果遵守当前筛选，不重复列出原始匹配。手动加空格仍可跨段查找。系统没有给出合适分词时只显示原始结果。

搜索使用 JavaScriptCore 离线运行随应用打包的桌面检索代码。首次搜索建立内存索引，之后按变更更新。搜索偏好分资料库保存在本机，手机和电脑独立学习。切换账号时清空内存中的搜索实例。模拟器可运行 `NomiMobileTests/ManuscriptSearchTests` 验证排序、持久化与定位，在 Duo 外屏和内屏分别运行 `NomiMobileUITests/SearchOrientationTests` 检查筛选和选择结果。七向连续验证可在 xcodebuild 前设置 `TEST_RUNNER_NOMI_SEARCH_INSPECT=1`。首个姿态由测试自动操作，之后在 Device Hub 每次切换到下一姿态，点「标题」，待测试自动切回「正文」并记录结果后再切换。

目录、子文稿、搜索结果和移动目标会显示同步文稿在桌面设置的图标。Emoji 随文稿元数据读取，在统一的图标位内按字形自然尺寸居中，标题截断时仍完整显示。图片从当前云库按需加载，校验后按原色缩放显示。没有设置图标或图片不可用时显示系统文稿符号。

移动端可按块编辑桌面 Markdown，也可修改标题。同步文稿中的 [DIL 交互块](../../docs/dil/runtime.md)按原顺序离线呈现，旧 JSON 与不支持的 DIL 仅在该块内提示不兼容，可以调滑杆、输入参数或切换步骤。阅读器复用桌面端的程序校验、求值和组件。当前参数在本次打开文稿期间保留；保存旁边的文字只更新对应的 Markdown 块。超出支持范围的定义会在块内提示。[Duo 文稿中的温度实验](../../docs/generated/verification/mobile-documents/duo-interactive-manuscript.png)

同步文稿中的内嵌画布在原位置提供只读预览。形状、连线、文稿卡片和实验按桌面布局缩放，画布内图片从当前云库按需读取，校验长度与 SHA-256 后缓存。移动端可编辑画布前后的正文；调整画布内容和位置使用桌面端。[Duo 文稿中的画布预览](../../docs/generated/verification/mobile-documents/duo-canvas-manuscript.png)

在正文编辑栏轻点回形针，可从系统「文件」或照片选择器插入一个附件，也可录音。支持相机的设备可拍照或录像，支持文稿扫描的设备还可将扫描页存为 PDF，或通过设备上的文字识别插入正文。仅在使用相应功能时申请相机或麦克风权限。照片选择器只返回选中的项目。单个附件最大 20 MiB，表格单元格内不可插入附件块。

在空行插入图片或文件时，附件只占当前行，保留前后已有的空行。图片行与相邻文字行之间只保留一次图文间距。删除图片后，两侧正文按普通行距衔接，保留的空行与手动回车产生的空行等高。要在末尾图片下接着写，轻点图片下方的空白处。光标在图片下方第一段正文的首字前时，退格只选中上图，保留整段文字和格式。若该行为空，退格同时移除这一行。退格选图时保留输入焦点、键盘和文字格式栏，只显示图片蓝框。再按一次退格或 Delete 删除图片后，可直接继续输入。

附件按光标位置分开前后两段正文。点完成后，本机文稿在同一个 `.nomi` 包中保存原件，云端文稿按资料库分别保存待上传原件。同步先按摘要上传原件，收到文稿提交回执并保存记录后，才移除待上传副本。用 `ManuscriptImportTests` 检查本地重开、原件校验与同步队列，用 `AttachmentMenuTests` 检查入口和取消。

相册选择器请求当前格式，优先读取 HEIC / HEIF 照片。相机提供 HEIC 文件时保留该文件，仅提供像素时仍生成 JPEG。系统照片编辑、相册供应商或 iCloud 可能影响交付的版本。Nomi 保存并同步收到的原始字节，保留旧附件的包内路径。阅读器、画布和大图使用系统解码。运行 `ManuscriptRenderingTests/testHEICOriginalAcrossDuoViewports` 检查本机原件、重开、七种 Duo 视口与左右分屏。

正文中的图片块和图片类文件附件按文稿顺序显示，保留图注。阅读器支持 PNG、JPEG、WebP、GIF、SVG 和 HEIC / HEIF，复用画布的原件校验与缓存，单件上限为 20 MiB。SVG 只作为图片加载。图片加载失败可点文件名重试。Markdown 中的外部图片地址仍只显示替代文字。可运行 `NomiMobileTests/InteractiveManuscriptTests/testManuscriptImages` 验证真实解码、布局、拖动、重试、选中、回车聚焦和预览。

[正文图片](../../docs/design-docs/typography/index.html#image-loading)立即留位，等待超过 100 毫秒后显示与 macOS 相同的扫光骨架。每个阅读器最多同时处理三项图片请求。连接中断、超时及 HTTP 408、500、502、503、504 等临时错误自动重试两次。手动重试优先，正文图片显示成功后逐张补试同页其他临时失败的图片，每张一次。离开页面取消排队及重试。用 `ManuscriptRenderingTests` 的 `testImageSkeletonAcrossDuoViewports`、`testImageRetryAndRecovery` 和 `testCancelImageQueue` 检查占位、重试与取消。

轻点图片时结束文字输入。蓝框贴合图片内缘，图片操作栏停在正文底边，移出视口后暂时隐藏。再点同一张或直接连点两次打开预览。退格选图时保留键盘、光标和同一组图片动作，隐藏尺寸手柄。底栏支持整行左对齐、居中、右对齐，图片块可添加、修改或清空图注。点折行按钮或按外接键盘 Return 可在整行下方插入空段落并开始输入。在「更多」中删除只移除选中的图片块，其他位置的引用保留。文件类图片仅 SVG 支持排版，文件块不写入图注。锁定文稿轻点直接预览。

图片块和 SVG 文件块复用桌面的 `imageCrop` 四边内缩比例。正文、拖动预览、嵌入画布和大图预览都显示选区。大图的缩放、平移、临时旋转和图外轻点以选区边界为准。关闭按钮与文稿操作栏共用原生首位和目录的 × 图标，随窗口切换到左侧、右侧或顶部。用 `FoldedToolbarTests/testImagePreviewNavigationAction` 比较当前姿态下的按钮位置和尺寸。点图片浮栏中的裁剪按钮，在完整原图上拖动边角或移动选区，再点裁剪、按 Return 或失焦时保存，Esc 放弃。已裁剪图片可点四角框住照片的按钮恢复。裁剪只更新当前块，本地包和同步记录都保留原件。用 `ManuscriptRenderingTests/testImageCropAcrossDuoViewports` 和 `testCroppedPreviewAcrossDuoViewports` 检查七种姿态与左右分屏，用 `InteractiveManuscriptTests/testImageEditsPreserveAssetAndHistory` 和 `ManuscriptImportTests` 检查云端记录与本地包往返。

选中单图后，拖动左右任一侧的黑色短柄可等比调整显示尺寸。并排图片在相邻边缘显示拖柄，只调整相邻两张图的宽度。单张图最小宽度为正文栏的 10%。松手后保持预览尺寸并保存，取消拖动恢复原宽，不改原件。

在预览里双指捏合缩放，放大后单指拖动。点百分比恢复适应窗口，点 1:1 查看原始比例。旋转只影响本次预览。点节省比例可查看电脑端记录的压缩前后格式和大小，包括 Mac 将 HEIC / HEIF 转为 JPEG 或 WebP 的记录。移动端不替换原件，图片排版和说明通过原有文稿同步写回。

长按正文图片拖到有序或无序列表项下沿，移到文字一侧，看到该项高亮和[两段横线](../../docs/design-docs/typography/list-image-drop.html)后松手，图片归入这一项。短段标出缩进，长段起点与当前层级的文字左边对齐。再次拖动可换项，移出缩进区域后按普通块落点放置。阅读器和桌面共用 [图片列表位置](../../docs/design-docs/nomi-package-format.md)，目标丢失时独立显示图片。

在图片前增删列表项时，图片随原来的条目移动。给前一项加粗不会改变图片归属。删除图片所属项的列表标记后，图片回到独立块。用 `ManuscriptRenderingTests/testListImagesFollowItemsThroughBold` 对照直接加粗和先回车再加粗，用 `testListImageAnchorSurvivesSaveAndRemoval` 验证嵌套列表、重复文字、文稿包保存重开和原件保留，用 `testToolbarChangesOnlyImagesInEditedListBlock` 检查切换列表时其他正文块的图片位置。`testListImageAndMarkdownSavedTogetherInReplica` 检查正文与图片位置是否在同一批同步变更内。

[正文图片拖动](../../docs/generated/verification/mobile-documents/duo-image-drag.png)使用系统滑动手势与阅读器配合。手指落下就滑动会滚动文稿。按住约 0.32 秒，图片轻微浮起并给出一次轻触反馈，此时移动即可在文稿内拖图。靠近上下边缘可自动滚动。继续按住不动，约 0.7 秒时让系统接管长按菜单。开始拖动后，途中停顿也不会再弹出菜单。图注随原图一起移动，锁定文稿、画布内图片、加载失败的图片不参与排序。拖到另一张图片的左侧或右侧，出现竖线松手即可[并排](../../docs/generated/verification/mobile-documents/duo-image-lines.png)。横线表示另起一行。并排使用和桌面端相同的 `imageWidth` 百分比，普通换位仅更新顺序。可运行 `InteractiveManuscriptTests` 和同步专项验证。

本机与同步文稿中的[文件附件](../../docs/design-docs/attachment-previews.md#ios-文稿内的文件)默认在正文直接阅读。CSV / TSV、Excel 表格可横滑，文本、代码、Markdown、JSON、轨迹、Office、EPUB、ZIP 目录与支持的音视频沿用桌面预览，PDF 按需绘制页面。轻点放大，长按在底栏切换预览、卡片、行内，或打开、共享原件。显示偏好仅保存在当前设备。锁定文稿可长按附件直接打开原件。7z 和未知类型可显示卡片或行内。预览失败可在卡片上重试。

[全屏文件阅读](../../docs/design-docs/typography/attachment-tools.html)支持直接共享和打开原件，代码、Markdown、JSON 可切换原文。点关闭、点外围空白或按 Esc 返回。代码可切换行号和换行、复制内容。嵌入画布中可读的文件和画布内文稿所引用的文件也能就地预览、轻点放大，PDF 使用 PDFKit。

单件最大 20 MiB，按需读取并校验长度与 SHA-256。原件用独立临时副本打开，纯文本可复制，PDF 可缩放，其他类型交给 Quick Look。无法预览时仍可共享到其他应用，读取失败可重试。运行 `ManuscriptRenderingTests/testAttachmentAcrossDuoViewports` 检查七种姿态和左右分屏，运行 `InteractiveManuscriptTests/testLocalFilePreviewReopenAndExpand` 与 `testFileCardsOpenNativePreviews` 检查本机重开、全屏和同步文稿的原件入口。

开发构建可直接安装到已配对的 Duo 真机。本版未提供后台持续联网或 TestFlight 分发。

## 集合验收

用 `NomiMobileTests/CollectionRecordsTests` 和 `NomiMobileTests/ManuscriptCollectionTests` 检查本机包、同步副本、编辑保护和子文稿兼容。用 `ManuscriptRenderingTests/testRecordsAcrossDuoViewports` 核对七种视口及左右分屏，再运行 `NomiMobileUITests/CollectionTests` 验证插入、取消、整页重开和删除。参见[同稿对照与截图](../../docs/design-docs/typography/collection-records.html)。跨端同步专项也会回读 Duo 修改的普通行及兼容表格。

## 文稿属性

在「更多」中选择「添加属性」。保存后，普通文稿和索引页在标题下将每个属性名和值并排显示。左右滑动可查看更多属性，右侧的「＋」和展开箭头保持原位。收起时多选只显示第一项和其余项数，展开后每个属性独占一行，显示全部标签。切换时字号保持不变，属性栏高度平滑变化。开启系统「减少动态效果」时立即切换。展开时普通行在默认字号下高 36 pt，长文本和多行标签按内容增高。添加和展开按钮保留 44 pt 点击范围。

点属性名直接改名或切换类型。点名称右侧的垃圾桶并确认即可删除整个属性。外屏编辑名称时，面板保持在底部，输入时紧贴键盘上缘。点值可填写文本、选择标签或清空。单选与多选共用搜索框，输入新名称点「＋」新建并选中。按住左侧手柄拖动排序，也可以点行尾「…」改名、换色、上移、下移或删除。至少保留一个候选项。选项面板点「完成」回到草稿，点外层「✓」保存全部更改，「×」或下滑放弃。长列表可滚动，外屏仅在选项放不下时可上拉展开。

文本、单选和多选与桌面端共用 `properties` 记录。父级定义的字段和候选项自动出现在子孙文稿，值由各页填写。继承字段只能在上级修改定义，清空值后仍保留字段。移动文稿或移除上级字段时，已经填写的值随文稿保留。编辑锁也适用于属性。

「添加属性」会预览首个 Markdown 块开头的键值行，点「移至属性」后才会从正文移除。共享块、画布引用、集合块、重复键、已填值及不匹配的选项不提供转换。正文和属性在同一次保存中更新。[Duo 上的文稿属性](../../docs/generated/verification/mobile-documents/duo-note-properties.png)

在模拟器运行 `NomiMobileTests/ManuscriptPropertyTests` 与 `NomiMobileUITests/PropertyTests`。用 `ManuscriptRenderingTests/testPropertyAndInteractiveLayoutAcrossDuoViewports` 对照[属性与交互块规格](../../docs/DESIGN.md#文稿属性与交互块)，检查七种姿态和左右分屏的字号、属性列对齐、滑杆排列与触控高度。在仓库根目录运行 `NOMI_SYNC_ONLY=1 node scripts/check-sync-package.mjs --mobile` 可单独验证隔离桌面端和 Duo 间的同步往返，环境要求见下方同步专项。

## 正文标题

点有下文的小标题，左侧出现小三角。点三角收起本节，再点展开。点到其他行时隐藏三角。收起范围止于同级或更高级标题，包含下级标题和独立内容块。折叠状态只在当前视图保留，文稿和同步内容不变。见[双端对照](../../docs/design-docs/typography/heading-fold.html)。

用 `ManuscriptRenderingTests/testTextKitHeadingFoldsAcrossDuoViewports` 和 `testReaderHeadingFoldsAcrossDuoViewports` 验证七种视口及左右分屏。用 `ManuscriptTests/testHeadingFoldTap` 在模拟器点按标题和箭头，核对键盘与下文。

在键盘上方点「Aa」，可选正文或 H1 到 H6。光标所在的空标题行显示等级，输入或移开光标就隐藏。原生编辑和离线阅读器共用[排版表](../../docs/generated/manuscript-metrics.md)。运行 `ManuscriptRenderingTests/testHeadingLevelsAcrossDuoViewports` 核对七种视口与左右分屏的空标题输入、正文和 Markdown 保存内容。

## 文稿编辑代码入口

| 位置 | 职责 |
| --- | --- |
| [Sources/ManuscriptEditor.swift](Sources/ManuscriptEditor.swift) | SwiftUI 根据文稿内容选择原生输入或离线富文本，接收编辑结果。 |
| [Sources/ManuscriptCollection.swift](Sources/ManuscriptCollection.swift) 与 [Reader/collectionSection.jsx](Reader/collectionSection.jsx) | 按块区分子文稿与[普通记录](Sources/CollectionRecords.swift)。[记录面板](Sources/RecordEditor.swift)一次保存整行和兼容表格。 |
| [Sources/ManuscriptProperties.swift](Sources/ManuscriptProperties.swift) | 解析属性、继承定义、保存快照、预览键值行。 |
| [Sources/PropertyEditor.swift](Sources/PropertyEditor.swift) 与 [Reader/propertyRows.jsx](Reader/propertyRows.jsx) | 原生编辑面板与标题下的属性行，和正文选区分开。 |
| [Sources/ManuscriptTextLayout.swift](Sources/ManuscriptTextLayout.swift) | 按已保存文稿的结构选择排版路径。开发版加 `-NomiLegacyReader` 可对照迁移前的路由。见 [TextKit 2 迁移计划](../../docs/exec-plans/active/20261228-ios-textkit2.md)。 |
| [Sources/ManuscriptInput.swift](Sources/ManuscriptInput.swift) | 原生 UITextView 的回车、退格、点按定位、可见选区和光标高度。位置使用 UTF-16 偏移。 |
| [Sources/ManuscriptLink.swift](Sources/ManuscriptLink.swift) | 链接草稿、地址校验和原生编辑面板。用 `ManuscriptLinkTests` 验证新增、取消、更新与移除，用 `ManuscriptLinkSheetTests` 和 `testInlineLinkAcrossDuoViewports` 验证七种视口。 |
| [Sources/ManuscriptTypography.swift](Sources/ManuscriptTypography.swift) | 为原生文本标记标题、段距、可编辑空行和行内格式，并提供随系统字号缩放的排版尺寸。 |
| [Reader/reader.jsx](Reader/reader.jsx) | 富文稿的 Markdown 排版、WebKit 原位输入、可见行与源码选区的转换。 |
| [Reader/codeSection.jsx](Reader/codeSection.jsx) | 代码块工具栏、离线语法高亮、折叠和语言设置，沿用桌面的围栏元数据。 |
| [Sources/ManuscriptPreview.swift](Sources/ManuscriptPreview.swift) | 承载 WKWebView，将富文本编辑结果传回草稿，管理键盘开合期间的滚动位置和段落样式。 |
| [Tests](Tests) 与 [UITests/ManuscriptTests.swift](UITests/ManuscriptTests.swift) | 分别验证 TextKit、WebKit 的选区与几何，以及通过系统键盘输入、保存和重开。 |

调试空行时，应同时记录按键前后的正文、选区和光标纵坐标。尤其要在两段已有文字之间插入空行，然后在结束编辑前后各试一次退格。仅核对源码中的换行数量无法发现光标跳到了下一段。

## 验证

从仓库根目录运行。若存在同名设备，用现有 iOS 27.1 Duo 的 UDID 指定目标。

```sh
(cd apps/ios && xcodegen generate)
xcodebuild -project apps/ios/NomiMobile.xcodeproj -scheme NomiMobile \
  -destination 'platform=iOS Simulator,name=iPhone Duo,OS=27.1' -parallel-testing-enabled NO \
  -only-testing:NomiMobileUITests/ManuscriptTests/testDocumentLifecycle test
node scripts/check-sync-package.mjs --mobile
```

在 Device Hub 中用同一台 Duo 验证操作栏，把上述 `-only-testing` 的方法名换成对应测试。

验证点按进入编辑时，用一篇末段含链接和后续文字的长文，分别点末行的字和段落下方的留白。核对键盘出现前后，同一段文字在屏幕上的位置。若键盘会挡住输入行，核对光标行和下一视觉行是否出现在工具栏上方。文末只需显示最后一行。若只有下一行会被挡住，正文应保持原位。输入一个字符并保存，核对标题、链接和后续文字，确认字符写在点按位置或正文末尾。对以粗体、链接、行内代码结尾的段落也要验证续写时的换行。 另用文末带两个换行的 Markdown 样稿，在最后一行下方点按，观察插入光标是否在最后一个空行上闪烁。连续按两次回车，保存重开后核对段间和文末的空行数。 重开后点入正文中间的空行，用拼音键盘逐键输入 hao 并选「好」。从首个带下划线的字母开始核对正文字号、光标高度和下一行的位置。

用 `ManuscriptRenderingTests/testProseEditingMatchesReopen` 检查两种回车事件，逐一比较编辑时、点开标题、结束编辑、重开和重新定位时的行坐标及全文高度。用 `ManuscriptTests/testReturnTwiceAndBackspaceBetweenSavedLines` 在模拟器上向纯文本和图文文稿发送键盘输入，测量输入中及重启后各行文字的实际位置。

原生编辑器按 `NSTextStorage` 实际改动的 UTF-16 范围更新段落及相邻间距，保留文末删除的零长度位置。组合输入期间累积改动，上屏后统一处理。字号变化、存在代码或公式围栏、刚删除最后一个围栏时保留整篇排版。

在下方命令中替换测试名可运行 `ManuscriptRenderingTests/testNativeInputLatency` 和 `testIncrementalInputAcrossDuoViewports`。前者对 20 和 600 行合成文稿分别测插入、退格、组词和上屏到同步布局结束的耗时，并检查无关段落的属性保持不变。后者在七种视口及左右分屏中替换选区、删除 emoji、插入多行标题和正文，逐字符对比局部更新与完整排版的字体、段落样式、字距和换行标记。

换行随机回归使用同一批种子分别驱动原生文本视图和离线阅读器。每一步核对 Markdown 与 UTF-16 选区，原生编辑器还检查最终正文各行光标间距，阅读器在移开光标及结束时对比编辑中、提交后、重新定位的高度与光标。短正文、可编辑空行与普通列表项的行首默认相距 44 pt，自动折行与软换行相距 28 pt。列表和正文间的 Markdown 分隔只结束列表，用户额外输入的空行单独计数。

```sh
cd apps/ios
xcodegen generate
TEST_RUNNER_NOMI_LINE_FUZZ_START=0 TEST_RUNNER_NOMI_LINE_FUZZ_PER_POSE=10 \
  xcodebuild -project NomiMobile.xcodeproj -scheme NomiMobile \
  -destination 'platform=iOS Simulator,name=iPhone Duo,OS=27.1' \
  -parallel-testing-enabled NO \
  -only-testing:NomiMobileTests/ManuscriptRenderingTests/testNativeLineFuzz \
  -only-testing:NomiMobileTests/ManuscriptRenderingTests/testReaderLineFuzz test
```

默认从种子 0 开始，七个阅读器视口和左右分屏各跑 10 组，原生视图在当前模拟器姿态跑相同的 90 组。增加 `PER_POSE` 扩大覆盖。失败时保留起点和每个视口的组数即可重放原姿态，或将 `START` 设为失败种子、每个视口设为 1，在首个视口快速复查。随机测试使用临时文稿。系统键盘、保存到磁盘和重新启动另由界面测试覆盖。

图文输入回归运行 `ManuscriptRenderingTests/testPhotoInputAcrossDuoViewports`、`testPhotoInputNative` 和 `testSeededPhotoInput`。同一张图分别放在列表项内和正文下方，连续换行、退格再续写，检查图片节点、加载事件、Markdown 和光标位置。随机回归覆盖普通正文、无序列表前的 LF 和有序列表前的 CRLF。每种场景默认跑 16 个种子，每组 44 步。在 xcodebuild 前设置 `TEST_RUNNER_NOMI_IMAGE_FUZZ_SEEDS=64` 可扩到 8,448 步。失败信息包含种子、步骤和光标状态。复核文末裁切时，录制原生输入测试，逐帧检查上下两张色块，删除空行时下图应整张上移。

在软件键盘已打开时运行 `testTypingBelowPhotoWithSoftwareKeyboard`，从末图下方连续回车 20 次，触底后光标下沿应停在格式栏上方约 12 pt。检查中间帧时，图片应与正文一起单向移出视口。键盘未出现时此用例会跳过，不能计作通过。用 `testTypingViewportAcrossScrollOwners` 核对七种姿态和左右分屏的独立及嵌入式滚动，收键盘时停止跟随。

回车回归运行 `ManuscriptRenderingTests/testReturnKeepsLinePositionsThroughCommit` 和 `testReturnCanBeUndoneAndRedone`。用同一篇富文稿在正文中间、段尾、小标题和列表里按一到三次回车并续写，比较输入中、点到别处和点 ✓ 后两行文字的位置。同时核对 Markdown 换行数、光标位置，以及撤销和重做回车后的正文。

把长文稿滚到中段，打开屏幕键盘，在相邻两行之间上下移动几像素连续点按。核对光标仍在触点附近、页首没有滚入视野；再长按一个词，核对实际触到的词被选中。

`testKeyboardPreservesScrolledParagraphPosition` 在系统软件键盘上测量原生长文、Markdown 长文及带子文稿页面中的正文位置。先滚过首段，分别点按可见行、长按文字和点按将被键盘盖住的行，比较键盘出现前后共同可见的文字坐标。前两种应保持不动，第三种应刚好露出下一行。再手动滚动，收起键盘，核对正文停在手动选择的位置。真机复测时也要在文末把最后一行滑到键盘上方，再点完成。

列表双击选词用 `ManuscriptTests/testReaderListDoubleTap` 和 `testNativeListDoubleTap`。用系统手势双击中文长项之后的英文首词，替换后重新启动并检查相邻文字。用 `ManuscriptRenderingTests/testReaderListWordSelection` 在 Duo 七种视口和左右分屏核对有序、无序列表的选中内容与原文范围。WebKit 在空项和中文组字期间需要保护行首，已有文字的首词前不能常驻不可编辑的占位元素。原生文本视图仅在手动隐藏键盘后启用恢复键盘的点击识别器。

列表连续加粗用 `ManuscriptRenderingTests/testReaderBoldPreviousListItem` 在七种 Duo 视口和左右分屏验证。先加粗后一项的首词，再回到上一项选词，加粗、取消和重新加粗，逐次检查选区、草稿和最终渲染。`testListFormatRequiresLiveSelection` 覆盖未提交输入、同词不同位置、跨项和选区丢失。选词工具栏不能把无效选区当成行尾空光标写入定界符。Aa 面板仍支持在有效光标处设置格式。用 `ManuscriptTests/testReaderBoldPreviousItem` 验证系统双击、点 B 和保存重开。

列表中文输入回归用 `ManuscriptRenderingTests/testReaderListComposition` 和 `testNativeListComposition`。两条路径在 Duo 七种视口和左右分屏里，从中英文混排的长项末尾回车，在两项之间用 UIKit 的 `UITextInput` 反复替换拼音和候选文字。检查原文、选区和下一项位置。WebKit 另检查输入框始终只有一个，点标记和行末后能删空再输入，结束编辑再点入后原文一致。仅在 JavaScript 派发组字事件不会触发系统实际替换文字，不能覆盖此回归。

列表点按回归用 `testNativeListTapFuzz` 和 `testReaderListTapFuzz`。在七种 Duo 视口和左右分屏里，分别打开已有列表和用回车连续生成新项，反复点行首、行尾留白、第三项和第一项。每步比较原文、落点和各行位置，原生路径另测中文组字，离线阅读器覆盖选区事件先于点击的情况。`testTextKitListTapAfterWord` 和 `testReaderListTapAfterWord` 用系统点击和键盘输入验证文末字符，重开核对保存结果。

列表中间退出空项用 `testNativeExitMiddleListItem`、`testNativeDeleteMiddleNumberAndJoin` 和 `testReaderExitMiddleListItem`，检查有无尾空格、两种回车事件、退格、光标左缘、相邻间距、中文输入、点到下一项与重新打开。用 `testMiddleListItemExitsToEditableParagraph` 在系统键盘删空中间项、退格、输入正文并重新启动。随机测试同时覆盖已保存的空项和在前一项回车创建的空项。

`testTextKitRouting` 检查可原生排版和需要回退的样本。`testTextKitListGeometryAcrossDuoViewports` 在七个姿态及左右分屏中，用同一份内容比较原生与离线排版，并核对实际布局段落、光标和原文。`testTextKitMiddleReturnUndo` 覆盖中途插入、连续编号和撤销重做。用 `testTextKitListToolbarAndReopen`、`testTextKitReopenedListBackspace` 和 `testTextKitSpacebarAcrossList` 测试系统键盘、工具栏、退格、跨行移动和重启。旧列表用例单独运行兼容路径。

`testTrackpadCaret` 通过 WebKit 按视觉行移动选区，检查正文和列表双向移动、空项、手动空行、跨正文块、输入位置和键盘焦点。`testTrackpadAcrossTitle` 检查标题往返、顶部选区空间、删空标题和回车。`testListRunBoundaries` 检查列表附近删空和连续回车。`testTextKitSpacebarAcrossList` 和 `testSpacebarMovesBetweenListAndProse` 在系统屏幕键盘上长按空格反复跨过标题，逐行输入并重启核对结果。若模拟器把空格键报告在屏幕外，这两项手势测试会标记为跳过，需用能显示键盘的设备补测。

列表编辑用 `testNativeListExitKeepsFollowingTextInPlace` 和 `testListEditing` 核对退出空项和输入首字时的后文位置。用 `testListMarkerIndent` 检查普通正文的行首识别和代码排除，用 `testNativeListBackspaceBeforeText` 核对已有文字的列表项退出后保持正文格式。与 `testListEditing` 共用同一组 Markdown 样例，检查分隔、编辑中与重开的行距。用 `testListBackspaceKeepsFollowingProseOnNextLine` 核对软件键盘退格后紧邻正文的实际位置。用 `testNativeListReturn` 和 `testNativeListBackspace` 检查原生输入、退出时的换行数和光标位置，用 `testListEditing` 覆盖七个视口与左右分屏的缩进、序号、项目中间拆分、从正文点回空项、反复退格再回车、末尾无空格的空项和继续输入。用 `testListTypingAndToolbarKeepKeyboard` 在模拟器中连续输入，切换列表类型并重新打开文稿核对内容。

用 `testShortSentencesAndListSpacing` 对照短句、分段与列表的阅读效果。用 `testSplitMarkdownUsesTheSameHeadingAndProseGaps` 核对七个视口及左右分屏中跨块标题、正文和列表的实际留白。阅读器测试通过 `ManuscriptTypography.pageMargins` 复用编辑器的栏宽和操作栏避让。用 `testCodeFoldPositionAcrossDuoViewports` 检查七种视口下的长行、文末折叠位置和留白回收。代码块可运行 `ManuscriptRenderingTests/testCodeToolbarPreservesSourceAndCopiesLiveLines`，检查离线着色、换行、元数据、复制和锁定。用 `testCodeOptionsToggleLineNumbersWithoutChangingCode` 核对开关行号、收回留白及源码不变。用 `testCodeLanguagePickerFitsCurrentLabel` 核对不同宽度下的语言标签、箭头间距和触控区域。用 `ManuscriptTests/testCodeBlockControlsPersistAcrossLaunches` 验证语言切换、标题输入、系统菜单勾选状态、折叠、复制反馈和重新打开，再用 `testKeyboardKeepsVisibleCodeLineAtReadingPosition` 验证点入代码时的正文位置。

在 Duo 折叠正向、屏幕键盘开启时运行 `testKeyboardPreservesFormattedRows`。它逐个点按代码块中间行、有序和无序列表、两种待办、嵌套列表、引用、小标题、粗体、斜体、下划线、删除线、行内代码与表格单元格。每次先核对编辑框只包含触到的文字，再用共同可见的正文行测量上移距离，检查光标行和下一行的位置，手动滚动后收起键盘应无回弹。`testTapCodeLinePreservesViewportAndSourcePosition` 另检查点击与插入位置、下一行测量、相邻段落高度和 Markdown 保存结果。用 `testKeyboardRevealsWrappedCaretAndNextLine` 检查长段落自动折行时的实际滚动结果。公式使用独立输入框，由 `testTapRenderedFormulaAndReopen` 检查。

回归截图时，在 Duo 模拟器内发送 ⌘⇧3 触发系统截图浮层，等它消失后直接点屏幕键盘继续输入。当前 Duo 系统在缩略图停留时可能暂时只显示键盘占位，在系统备忘录也能复现。缩略图收起后，正文选区应能直接替换，表格和公式应继续写入原位置。另在阅读和 Format 面板各截一次图，确认键盘保持收起。

用 `testPinnedKeyboardDismissal` 验证收键盘与完成两种状态。用 `testNativeBlockToolsAcrossDuoViewports` 核对七种姿态和左右分屏的方向、选区、代码和公式切换，用 `testParagraphAlignmentPersists` 检查原生正文对齐后保存重开。用 `testTappingBodyAndTableKeepsReadingScale` 验证富文稿正文与表格单元格输入、收起键盘后双指放大和缩小均保持阅读比例，重开后两处改动都保留。[Duo 收起键盘按钮截图](../../docs/generated/verification/mobile-documents/duo-dismiss-keyboard.png)

用 `testImmersiveReadingInCurrentPose` 检查侧边操作栏在滚动时保持可点、顶部操作栏下滑收起并在反向滚动后恢复，显隐前后正文视口不变。用 `testDocumentScrollsBehindFloatingButtons` 检查原生文稿与 Markdown 的滚动视口，阅读时两者均从窗口顶边延伸到底部按钮下方。折叠三向、展开四向都要上滑长文，确认文字在屏幕顶边才被裁切，尤其要核对左右横屏。[七向顶部滚动截图](../../docs/generated/verification/mobile-documents/duo-document-top-edge.png)编辑时键盘覆盖在正文上。打开和收起屏幕键盘，检查格式栏是否随键盘显隐，并核对它在正文区域的水平位置。[七种姿态的编辑截图](../../docs/generated/verification/mobile-documents/duo-keyboard-formatting.png)

用 `testSidebarNoteMenu` 在隔离资料库中长按新建子文稿、移回根目录，对未选中的文稿取消和确认删除，再删除带子项的文稿并重新启动。检查弹出菜单时标题和图标无错位重影，取消后原行位置和当前文稿不变。

检查目录页头时，从屏幕顶边量到 Nomi 标志图框上缘，七种姿态都应为 40 pt。默认字号下标志高 24 pt，首行点击区从距顶 80 pt 处开始。竖放内屏时，标志左侧应留 32 pt，关闭按钮与标志垂直居中。[目录间距对照](../../docs/generated/verification/mobile-documents/duo-sidebar-neutral.jpg)验证目录滚动时，选中一篇长标题文稿，将该行缓慢拖到与 Nomi 标志同高。让标题上沿从标志下方缓缓靠近，刚进入下方 14 pt 时应轻微柔化。依次停在下缘、中间和上缘，确认笔画越来越模糊，标志本身始终清晰。反向滚动后，回到页头下方的条目应恢复清晰。展开内屏时，在右下角悬浮按钮旁点开同高的文稿，并验证最后一项可以滚到按钮上方。外屏检查竖放和左右横放，内屏检查四个方向。[七向实测截图](../../docs/generated/verification/mobile-documents/duo-sidebar-scroll-fade.png)

- 折叠外屏运行 `testFoldedSidebarActions`，检查目录开合前后的按钮顺序、轻点露出区域收起目录，以及搜索、个人和新文稿入口。
- 点「Open」后在两个横屏方向分别运行 `testWideSidebarControls`，检查侧边操作栏的位置、目录底部的按钮组，以及开合时分享、更多和新文稿是否留在原位。
- 用「Rotate Right」切换到两个竖屏方向，分别运行 `testUnfoldedPortraitControls`，检查目录页头、搜索与个人的顺序、点击露出按钮先收起目录，以及编辑时的完成按钮。

播放音乐的外屏回归使用折叠的 Duo 真机。先保持音乐播放，在上述测试命令前设置 `TEST_RUNNER_NOMI_CHECK_PLAYBACK_RAIL=1`，目标改为真机，测试项改为 `NomiMobileUITests/ManuscriptTests/testFoldedSidebarActions`，会同时检查目录按钮避开下移的 Wi-Fi 指示并可点按。播放音乐并使用英文屏幕键盘时，运行 `NomiMobileUITests/ManuscriptTests/testFoldedEditingOverflow` 验证点按「…」完成编辑和重开后的保存内容。

同步专项需要已启动的 Duo、Go、Docker、桌面 renderer / preload 构建产物（`pnpm build`）。可用 `NOMI_IOS_DEVICE` 指定模拟器 UDID。测试启动独立 PostgreSQL、Go 服务和 Electron 进程，使用测试网站账号、独立钥匙串项和目录。截图见 [Duo 文稿验收](../../docs/generated/verification/mobile-documents/)。

## 可选的 ChatGPT 翻译

iOS 18.4 起，从侧栏打开个人设置，点账号组第二行 ChatGPT 右侧的「连接」。访客也能从登录页直接连接。使用系统认证窗口授权后，这一行显示连接状态，点按可查看用量、重新授权或断开。已断开且保留注册信息时，长按可切换账号。Nomi 不提供或销售额度，退出 Nomi 不会退出 ChatGPT。设备如需交给其他人，请在此处断开。

连接后在「设置 → App → 默认 App → 翻译」选择 Nomi。在 Nomi 或其他支持系统翻译的 App 里选中文字，点系统「翻译」，可译成简体中文或英语。文稿更多菜单和键盘工具栏不提供其他入口。首次使用可能出现系统确认。首次选择「仅限本次」或「始终允许」向 OpenAI 发送选区。后者在之后点系统「翻译」时直接请求译文，选中或复制本身不发送。在个人设置的 ChatGPT 菜单里关闭「直接翻译系统选区」可撤回。可复制译文，原文保持不变。在系统设置中可切回其他翻译 App。主应用保留 iOS 18.0 最低版本。

使用 [OpenAI 开源本机流程](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)。模型目录和请求直达 OpenAI，详见[安全约束](../../docs/SECURITY.md#ios-chatgpt-翻译)。从 1.3.0 起，正式版与开发版使用独立的钥匙串项。连接前说明费用和数据边界，首次连接后提示用量管理。仅限开源、本机直连和免费使用场景，改变分发或托管方式时重新核对[适用条件](https://developers.openai.com/siwc/quickstart)。

用 NomiMobileTests/ChatGPTTests 测试合成签名、回环监听、模拟连接与翻译。NomiMobileUITests/ChatGPTPanelTests 在隔离资料库检查访客入口和选区，设置 TEST_RUNNER_NOMI_CHECK_CHATGPT_CONSENT=1 可额外打开官方登录页。实账号授权、可用模型及真实译文需由账号持有者在设备上验证。参阅[账号分组七姿态截图](../../docs/generated/verification/mobile-documents/duo-chatgpt-account.jpg)。

## 第三方登录配置

Google Cloud 项目为 `nomi-ifuryst`，OAuth 客户端类型为 iOS，绑定 `com.ifuryst.nomi`。系统认证窗口负责选择 Google 账号。服务端提供客户端 ID，App 的 URL Types 注册反向客户端 ID。测试阶段可在 Google Auth Platform 的 Audience 管理测试用户。

Apple 已在既有 App ID `com.ifuryst.nomi` 启用 Sign in with Apple，并设为主 App ID。官网的 Services ID `com.ifuryst.nomi.web` 归入该组。真机开发构建的描述文件包含 Apple 登录 entitlement。手机和网页共用同一账号匹配规则。Apple 隐藏邮箱时使用其提供的中继地址。

[Duo 账号界面截图](../../docs/generated/verification/mobile-account/)包括访客入口、登录页、已登录的设置页、数据管理、ⓘ 菜单及通用页的深浅色外观。

首版提供英文和简体中文。Nomi 使用系统中为 App 选择的语言，跟随系统时取第一首选语言。简体中文和繁体中文都显示简体中文，其他语言都显示英文。原生界面、文稿阅读器和错误提示共用这一规则。用 `testAppLanguageFallback` 检查语言优先顺序。

在同一台 Duo 上运行 `testGeneralSettings` 可核对英文界面、外观持久化和系统设置跳转。`testNativeAccount` 在隔离服务上检查注销确认与取消、信息菜单及退出登录。`testDeleteDisposableAppleAccount` 只用于本机回环服务，需另传 `TEST_RUNNER_NOMI_DISPOSABLE_APPLE_EMAIL` 指定可永久删除的 Apple 关联测试账号。

如要验证官网与 Google 的在线入口，在上述 xcodebuild 命令前设置 `TEST_RUNNER_NOMI_CHECK_GOOGLE_CONSENT=1`，将测试项改为 `NomiMobileUITests/GoogleConsentTests/testAuthorizationPage`。此项在系统认证窗口出现 Google 账号选择或登录表单时完成；个人账号授权由账号持有者操作。

## App Store 发行

发行 Scheme 为 NomiMobile。使用当前工程生成 Release archive，Bundle ID 为 `com.ifuryst.nomi`。版本号和构建号以 `project.yml` 为准。每次上传前递增构建号并重新生成工程，核对归档中的版本和离线阅读资源。登录页与个人设置提供 [隐私政策](https://nomi.ifuryst.com/privacy/) 和 [使用支持](https://nomi.ifuryst.com/support/)。已登录用户可在「个人设置 → 数据管理 → 永久注销账号」发起注销并确认。账号数据和云库从服务器移除，本机独立文稿保留。应用使用 Apple 的身份令牌核验身份，未持有 Apple 的访问令牌或刷新令牌。注销成功后为关联 Apple 的账号提供[手动撤销授权指引](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple)。
