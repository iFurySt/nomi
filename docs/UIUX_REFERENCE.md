# UIUX 参考与标准

Nomi 是覆盖学习、笔记、信息、知识、健康和财富管理的个人工作台，可扩展到家庭成员。桌面当前基于 AIFi 的成熟交互继续开发，先读 [桌面开发说明](DESKTOP.md) 和 [桌面设计基线](design-docs/desktop-design.md)。下面保留移动端规范与历史探索；历史截图不代表当前全产品信息架构。

这份文档同时把 Nomi 的移动端 UIUX、动画和视觉参考沉淀成可复用入口。后续只要改首页、上传、底部导航、timeline、趋势、Log、Ask 等用户可见界面，都先按需读这里，再回到具体实现。

## 桌面同步复核

[待确认](design-docs/sync-conflict-review.md)按文稿显示，侧栏给出数量和简短原因。正文区用本机、云端两张卡高亮不同内容，窄屏上下排布。选择后显示勾选和描边，底部只保留一个确认操作。上次同步内容按需展开。未选择时禁用应用，关闭保留待确认项。

## 桌面诊断

「设置 → 诊断」位于数据分组。登录后默认显示一句隐私说明和「发送报告」，使用自定义服务时同时标明发送地址。发送成功后原位显示编号和「复制编号」。未登录或发送失败时直接提供「保存报告」。预览、刷新、日志等放入「更多选项」。预览、保存和发送使用同一份快照。详细日志显示自动停止时间，清除本机日志需再次点击确认。

## 全平台文案：少即是多

用户明确偏好（2026-11-03）：界面文字保持精简，不把实现细节暴露给用户。

- 状态页优先只留一句状态和一个主要操作；不在标题、正文和页脚重复同一意思。
- 按钮能说明的操作，不再补“点击上面的按钮”等说明。帮助和技术细节按需展开。
- 用用户语言描述结果和下一步，避免授权交换、协议、内部处理流程等术语；简洁不能夸大成功状态。
- 错误提示只保留必要原因与恢复操作；首次使用的必要告知简短展示一次。
- 图标能清楚表达的状态和操作优先使用图标，名称保留在无障碍标签或按需提示中；弹层不重复常见键盘操作说明。
- UI 验收时主动删冗余文字，并检查紧凑布局、窄屏和深浅色；不要等用户逐项指出。
- 文稿正文不放“从这里开始写作 / 继续写作”等常驻占位提示，内嵌画布不显示“双击编辑”说明；保留无障碍操作名称。
- 桌面文稿左侧的块图标和六点手柄合为一个按钮。悬停时整体高亮，点击或悬停展开菜单，按住任一位置都能拖动。菜单优先显示在按钮左侧，空间不足时切换到右侧。空段落保留独立的加号。单行内容居中，换行文字和列表项对齐首行。表格、集合、代码和图片等高块的手柄中心距块顶约 24 px。表格左侧为行操作条单独留出空间。
- 文稿内画布展开后铺满 App 内容视口；工具按钮用轻底色表达键盘焦点，不显示粗黑焦点框。

英文界面统一使用 Note（文稿）和 Subnote（子文稿）。文稿列表用 Notes，集合中的子文稿列表用 Subnotes。普通文稿不自动追加子文稿列表。新建操作分别为 New note 和 New subnote。目录、旁白提示和同步提示沿用同一套称呼。

## Duo 文稿操作栏

以下约定适用于阅读状态。两横表示打开目录，× 表示收起目录。纵向操作栏跟随系统状态区换边，换到左边时仍按同样的上下顺序排列。表中【】表示共用一个按钮组。

| 屏幕姿态 | 目录 | 上方 | 下方 |
| --- | --- | --- | --- |
| 折叠外屏 | 收起 | 操作栏从上到下为两横、【分享、更多】 | 同列底端为新文稿 |
| 折叠外屏 | 展开 | 操作栏顶部为 ×，当前显示目录，隐藏正文操作组 | 同列底端从上到下为【个人、搜索】、新文稿 |
| 展开内屏横放 | 收起 | 操作栏从上到下为两横、【分享、更多】 | 同列底端为新文稿 |
| 展开内屏横放 | 展开 | 操作栏从上到下为 ×、【分享、更多】，正文和目录可同时操作 | 新文稿留在原位。目录右下角横排【搜索、个人】，与新文稿同高 |
| 展开内屏向左或向右旋转 90° 成竖屏 | 收起 | 顶栏左端为两横，右端为【分享、更多】 | 正文右下角为新文稿 |
| 展开内屏竖放 | 展开 | 临时目录覆盖正文左侧。Nomi 标志和 × 同行，× 靠目录右边 | 目录右下角横排【搜索、个人】。正文右下的新文稿留在原位 |

展开内屏左右分屏时，操作栏靠各自窗口的外侧，目录使用折叠外屏的按钮组合。系统时钟所在的窗口已有侧边安全区，另一侧也要为操作栏保留至少 84 pt。正文在操作栏一侧再留 12 pt，靠分隔条的一侧留 24 pt。标题、属性、纯文本、富文稿和编辑浮栏共用这个可用范围。紧凑目录打开时用同一底色覆盖整个窗口，包括操作栏背后。目录末尾留 24 pt，最后一行可滚到手势条上方。[左右分屏对照](generated/verification/mobile-documents/duo-split.jpg)

纵栏的上组靠顶、下组靠底，中间留空。折叠外屏横放且纵栏在右边时，底部按钮组上移一个按钮位（60 pt），避开右下角的摄像头开孔。横放内屏开合目录时，分享、更多、新文稿的位置固定，仅目录开关切换图标。内屏目录右下角的搜索和个人按钮组悬浮在文稿列表上方，正文键盘弹出时仍锚定原处。列表一直延伸到屏幕底边，文稿可从按钮后方滚过，也可从按钮旁点开。滚到末尾时，最后一项可完整停在按钮组上方。[内屏四向的悬浮按钮](generated/verification/mobile-documents/duo-sidebar-floating-actions.png)

从屏幕左缘向右滑可打开目录。完全展开时继续向右拖，目录停在原位；向左滑可收起。

目录以整行为点击目标，根文稿沿原边距排列，子文稿按层级缩进，与「移动文稿」中的层级一致。优先显示文稿自定义的 Emoji 或图片。长标题可以截断，图标应完整居中。未指定图标时，有子级的文稿用叠页图标。点父文稿会选中正文并展开子级，再点已选中的父文稿可切换展开与收起。临时目录在点父文稿后保持打开，点末级文稿后收起。

长按目录行，原行保持原位，系统菜单依次显示「新建子文稿」「移动到…」「删除文稿」。删除使用红色并再次确认。有子文稿时确认框列出全部层级的子文稿总数，并区分本机删除与同步删除。删除当前分支后优先返回上一级。所有操作都针对按住的文稿。阅读操作和属性设置保留在正文「更多」里。

Duo 侧栏以屏幕顶边定位 Nomi 标志。标志图框顶距统一为 29 pt，默认字号下图形可见上缘约为 30 pt。折叠、展开和旋转共用这条顶线。[七种姿态的顶距对照](generated/verification/mobile-documents/duo-sidebar-logo-top.png)

文稿列表从 Nomi 标志下方开始，上滑可经过标志背后，一直滚到目录顶端。文字和图标的上沿进入 Nomi 标志下方 14 pt 的范围时开始轻微模糊。到达标志下缘时已能看出柔化，继续上滑后模糊增强，选中底色也随之变淡。经过标志上方时仍保持半透明，向下滚出页头时逐渐恢复清晰。Nomi 标志保持清晰。目录开关独立浮在列表上方。折叠外屏三个方向、展开内屏四个方向共用此效果。[七种姿态的滚动截图](generated/verification/mobile-documents/duo-sidebar-scroll-fade.png)

Duo 阅读文稿时，折叠三向和展开四向的正文滚动视口均延伸至屏幕顶边与底边。工具栏位于左侧或右侧时，文字也一直滚到屏幕顶边。[七种姿态的正文顶边](generated/verification/mobile-documents/duo-document-top-edge.png)新文稿按钮悬浮在正文上。操作栏在左侧或右侧时，目录、分享、更多和新建按钮在滚动中保持可用。只有操作栏在顶部时，向下阅读 48 pt 后这组按钮才同时收起，回滚 16 pt 或回到文首恢复。操作栏位置改变时恢复按钮，重新计算滚动距离。编辑、打开抽屉、切换文稿或使用 VoiceOver 时保留操作。显隐不重新排版，已固定的侧栏保持原位。编辑时，格式按钮组在可用正文区域水平居中，外接键盘时也能直接操作；文字可以从按钮组下方滚过。主动收起键盘结束输入时，悬浮按钮组随之隐藏。展开内屏向左或向右旋转 90° 时，正文也可从顶部目录、分享与更多按钮下方滚过。使用系统按钮材质，页首、页末留白随正文滚动。[滚动中的展开内屏](generated/verification/mobile-documents/duo-floating-document-controls.png)

竖放内屏的目录无法固定。展开时，露出的正文及其工具栏一起变暗，目录内的控件仍可用。第一次点正文、分享、更多或新文稿只收起目录。再次点相应按钮才执行操作。

Duo 正文图片随文稿滚动，保持比例，默认居中，最大宽度为正文栏宽。连续图片之间留 6 pt，图片与相邻正文之间沿用正文段距，图注距图片 4 pt。点图片不触发正文编辑。加载失败时提供文件名和「重试」。

轻点选中一张图片，描边和图标浮栏跟随该行显示。对齐作用于整行，图注只作用于选中图片块。折行按钮和外接键盘 Return 都在整行下方插入空段落并聚焦。轻点其他区域取消选中。再次轻点同一张、连点两次或点浮栏预览按钮打开大图。锁定文稿轻点直接预览。

大图预览可双指缩放，放大后单指平移，轻点图像不改变比例。底部显示缩放百分比，点百分比适应窗口，也可选择 1:1、缩小、放大或临时旋转。已有压缩记录的图片可点节省比例查看格式和体积变化。点关闭或图外空白返回。外屏三向和内屏四向复用同一套操作。

直接滑动图片滚动文稿。按住约 0.32 秒，图片略微缩小并出现阴影，同时轻震一次。开启「减弱动态效果」时不缩放。此时松手不移动图片，拖动则显示跟手的[半透明缩略图](generated/verification/mobile-documents/duo-image-drag.png)，原位淡化。拖到另一张图的左、右边缘时，竖线标出[并排插入的位置](generated/verification/mobile-documents/duo-image-lines.png)。拖到整行上方或下方时，横线表示独占一行。跨行加入或移出时重新均分行宽，同一行内换位保留各图原有宽度。靠近上下边缘时自动滚动。松手后图片和图注一起移动，取消或放回原位保持原顺序。持续静止按住约 0.7 秒后交给系统图片菜单，拖动中停顿不弹菜单。锁定文稿和画布内图片不可拖动排序。

Duo 正文的[文件附件](generated/verification/mobile-documents/duo-attachments.png)展示文件名、类型、大小和打开箭头。整行可点，长文件名换行。点按在当前文稿上方打开只读预览，锁定文稿也可用。预览提供完成与共享，读取失败可重试，不支持预览的文件可通过共享菜单保存到本机或交给其他应用。

Duo 文稿内的画布以只读预览随正文滚动。预览按作者保存的版面缩放，保留图形、连线和图片说明；点按画布不会把光标移入正文。折叠、展开和旋转共用同一个布局。[折叠外屏的画布预览](generated/verification/mobile-documents/duo-canvas-manuscript.png)

Duo 在「更多」中提供「添加属性」。无属性时标题下不占位。普通文稿和索引页的属性默认横排一行，名称在上，值在下。可横向滚动，右侧固定展开或收起按钮。收起时多选显示首个标签及剩余数量，展开后每个字段独占一行，标签可换行。单选和多选沿用桌面端的圆点和标签配色。点字段打开原生编辑面板，不激活正文键盘。锁定文稿只能查看和展开属性。[旧版内屏实机示例](generated/verification/mobile-documents/duo-note-properties.png)

Duo 正文中的单条文稿引用保留插入顺序。行首显示目标的 Emoji、图片或默认文稿图标，标题过长时截断，右侧箭头提示可进入。整行至少 44 pt 高，点按打开文稿。失效引用保留标题，以「文稿不可用」代替箭头并禁用跳转。[七种姿态示例](generated/verification/mobile-documents/duo-note-references.jpg)

Duo 的「设为索引页」保留标题，把可用宽度留给直接子文稿集合。「显示正文」恢复原有排版。内嵌集合跟随正文栏宽。视图标签、表格和看板各自横向滚动，窄屏时工具按钮可换行。点文稿标题进入子页，点单元格打开属性面板。看板只从卡片右侧手柄开始拖动，显示卡片副本和目标列高亮，也可点手柄选择分组。锁定文稿仍可打开子页。折叠三向与展开四向共用同一阅读器。[内屏看板示例](generated/verification/mobile-documents/duo-collection.png)

桌面端以独立的 `&nbsp;` 段落留出的空行在 Duo 上可直接点入续写，阅读和聚焦时均不显示占位符。

Duo 正文中文使用苹方，西文使用随包附带的 Spectral。浅色正文为 #303030，深色和增强对比度沿用系统文字颜色。默认正文 18 pt、文稿标题 27 pt，小标题逐级减小。文稿标题和各级小标题的西文使用 Spectral Bold，中文使用苹方半粗体。正文汉字在默认字号下增加 0.5 pt 字距，随字号等比缩放。西文、标题、代码和表格保持原字距。字号随系统文字大小调整。外侧页边距至少为 24 pt，有侧边操作栏时，从操作栏内缘留 12 pt，宽屏居中，最大栏宽为 620 pt。安全区内的正文上边距为 8 pt，单篇文末留 24 pt。按默认字号排版时，正文行高 28 pt，段后 22 pt，文稿标题行高 36 pt，标题后留 18 pt。三级标题字号依次为 24、21、19 pt，行高 32、29、26 pt，段前 28、24、22 pt，段后 10、8、6 pt。普通列表同级项间留 14 pt，待办项间留 8 pt，折行沿用正文行高。行高和段距按字号等比调整。Duo 操作栏浮在文稿之上。原生垂直滚动条位于右侧操作栏与屏幕右缘之间。深色文稿使用浅色指示条，浅色文稿使用深色指示条，打开文稿期间切换外观也要同步更新。段落与窄表格为按钮留白，超宽表格的横向滚动区域可以延伸至按钮下方。[折叠竖屏滚动条](generated/verification/mobile-documents/duo-scroll-behind-rail.png) · [宽表格横向滚动](generated/verification/mobile-documents/duo-wide-table-under-rail.png)

分享打开系统分享面板。「更多」中的文稿命令依次为锁定编辑（已锁定时为解除锁定）、文内查找、添加属性、设为索引页或显示正文、插入文稿集合、移动文稿、删除文稿。锁定用于防止误编辑。进入编辑后显示完成按钮，正文格式工具位于键盘上方。阅读与编辑共用正文排版。文稿阅读和编辑均禁用双指缩放，文字仍跟随系统字号。点按正文或表格单元格时沿用阅读比例，键盘弹出后可直接在原处输入。点代码块时光标落在触到的代码行，保留代码块高度与横向滚动位置。点按或长按打开键盘时，输入行完整可见就保持原位。若键盘或格式栏会挡住输入行，正文只向上移动到能看见光标行和下一行的位置，自动折行也算一行。文末只需露出最后一行。空间不足时优先显示光标行。用户可以继续滑动，收起键盘后保持最后的阅读位置。带子文稿的页面遵循相同规则。Markdown 软换行在点按和替换文字时保持阅读时的排版。基础文稿和富文稿都将段落之间的 Markdown 分隔行排为一个段距。标题、公式和待办列表各自的外边距与这个分隔行只计一次。点段距时，光标落在相邻正文上。再多留的空行可以点进去输入。原生正文的软换行沿用正文行高，分段额外留一个段距。输入、退格及保存重开后沿用同一排版。点文末留白时光标在实际末尾闪烁，连续回车的行数在保存重开后保留。独立公式上下沿用正文段距，引用和代码块分别留 12、14 pt。点按行内或独立公式时，正文用随外观变化的圆角底色包住整个公式，包括分子、分母和上下标。正文、表格单元格和独立公式的选中框均按公式排版边界向四周留出 0.25 em。选中时公式保持原位，实时编辑时底色随公式尺寸变化。键盘上方的圆角面板自动聚焦 LaTeX 源码输入框，输入框上方同步显示排版结果。截屏期间保留编辑会话和选区。[公式选中态与键盘预览](generated/verification/mobile-documents/duo-equation-live-preview.png) · [移动端实现与验收方法](../apps/ios/README.md)

Duo 和 macOS 的深色文稿中，行内代码使用中性灰底（`#37373A`）和近白等宽字（`#F4F4F5`），字号为所在段落的 91%。左右留 0.30 em，上下留 0.09 em，圆角为 4 pt（桌面为 4 px）。长代码折行后各行独立显示圆角，链接保留链接色。浅色、增强对比度和多行代码块沿用各自的样式。

Duo [代码块](generated/verification/mobile-documents/duo-code-blocks.png) 的工具栏常显。从左到右为折叠、块内标题、语言、更多（…）和复制。点「…」打开 [iOS 系统菜单](generated/verification/mobile-documents/duo-code-system-menu.jpg)，切换「自动换行」和「显示行号」，勾号表示已开启。标题为空时显示「代码块」（Code block），点入后显示较浅的「请输入代码块名称」（Please enter the code block name）。标题文字起点距代码块左侧内缘 34 pt，窄屏英文输入时标题独占首行。保留「代码块名称」的辅助功能标签。语言名和下拉箭头间隔 4 pt，点按文字或箭头都打开系统选择器。聚焦时加深文字和箭头的颜色，不显示蓝框。窄容器允许分成两行，按钮触控区域为 44 × 44 pt。更多和复制按钮按下时，圆角底色为 28 × 28 pt。行号栏上方的实心三角按下无底框，折叠时朝右，展开时朝下，旋转 160ms，减少动态效果时直接切换。标题行保持原位，文末按需留白，向上滚动时收回。折叠仅收起代码正文，「…」菜单两项均可用。行号默认开启，跟随源码行，自动换行的续行留空。关闭后收回左侧留白。偏好按代码块保存，与桌面共用。复制保留缩进与空行，排除行号、标题和 Markdown 围栏，成功后短暂显示勾号。配色随系统外观切换，语法着色保留点按编辑所需的整行文本节点。

选中粗体中的一部分再点 B，只取消选中字的粗体。给紧邻粗体的文字加粗时，两段合并，选区仍停在所选文字上。样式边界按可见文字退格，汉字和组合 emoji 均按一个字符删除。光标高度跟随字号。点正文表格中的单元格，键盘工具栏的「表格操作」菜单首组显示「表头行」「表头列」。用顶部和左侧填充的图标区分方向，勾号表示开启，连续切换时菜单保持展开。默认突出首行，按需同时突出首列或全部关闭。[正文表格](generated/verification/mobile-documents/duo-table-style.png)沿用桌面端的 8 pt 圆角和 1 pt 细分隔线。单元格内距上下 11 pt、左右 15 pt，默认字号 16 pt、最小行高 46 pt。浅色与深色下表头均使用淡底与半粗体，交叉格只着色一次。拖动后表头样式留在首行、首列。桌面指定的列宽随列移动，自动列平分剩余空间，显示不下时横向滚动。表格手柄短按打开行列菜单，长按后整行或整列带着格内内容浮起，半透明预览保留按下时的抓取位置，随手指自由移动。插入位置变化时，在预览上方显示贯穿表格的高亮线，行用横线，列用竖线。回到原位时隐藏高亮线。触感分别对应拿起、切换目标和放下，取消手势恢复原顺序。

工具栏从插入页开始，新选区出现时平滑切到文字样式页。两页都可手动横滑。右端由细分隔线隔开的[收起键盘按钮](generated/verification/mobile-documents/duo-dismiss-keyboard.png)固定不动，点击后保存文稿并回到阅读。文字样式选中时，浅色外观使用黑底白图标，深色外观使用白底黑图标。键盘工具栏的选中图标置于 38 pt 实心圆内。Aa 打开的面板名为「格式」（Format）。其中粗体、斜体、下划线和删除线组成可多选的分段按钮组，每个已选分段整格填色，相邻分段之间保留细分隔线。段落样式用不同字号和字重预览，当前样式以胶囊标记。按钮点按高度至少为 44 pt。Aa 面板打开时收起键盘，正文保持可滚动、可选字。面板相对整个窗口定位，左右和底边各留 8 pt，侧栏展开时沿用同一边距。上方两个角采用 38 pt 连续圆角，下方两角各自跟随相邻屏幕边缘的弧度，直边侧保留 8 pt 小圆角。面板内连续应用格式时保留选区，关闭后回到输入。待办、表格、编号和项目列表使用单次点按按钮，操作后光标留在正文。待办复选框与首行文字垂直居中，续行与首行文字左侧对齐。表格行列手柄跟随当前单元格，列手柄贴上沿，行手柄贴左沿。点按后高亮整列或整行，原生编辑菜单锚定在手柄，正文位置稳定。拖动手柄可重排。编辑单元格时，键盘栏的表格按钮改为整表操作。折叠外屏和展开内屏共用这组命令。[Duo 七种姿态的格式面板边缘](generated/verification/mobile-documents/duo-format-panel-edges.jpg) · [键盘工具栏的黑白圆形选中态](generated/verification/mobile-documents/duo-format-selection-colors.png) · [Format 面板的分段选中态](generated/verification/mobile-documents/duo-format-panel-groups.png)

## iOS 个人设置

- 首页按使用目的分组。账号区只显示邮箱。「通用」和「数据管理」为导航行，下一组是随列表滚动的「退出登录」。二级页面使用系统返回，保留 Duo 自适应工具栏。
- iOS 18.4 起将账号和 [ChatGPT 连接行](generated/verification/mobile-documents/duo-chatgpt-account.jpg) 放在同一组。两行使用系统行高，分隔线与左侧文字对齐。过长的邮箱从中间截断。未授权时右侧显示「连接」，确认后才进入系统授权窗口，首次授权后提示如何设置默认翻译 App 和管理用量。翻译统一使用系统选区菜单，文稿更多菜单和键盘工具栏不重复提供翻译。设置页不显示示例文字。iOS 18.4 起可选用 [Nomi 作为默认翻译 App](generated/verification/mobile-documents/ios-default-translation.jpg)。系统选区面板先展示原文与目标语言。「始终允许」后由系统翻译命令直接触发。译文旁提供复制，切换语言时重新翻译。授权按钮随可用宽度并排或上下排列，译文只提供复制，不改写选区。
- 外观和 App 语言属于「通用」。外观用原生菜单显示当前选择，支持跟随系统、浅色和深色；语言行显示实际使用的界面语言，点按打开系统中 Nomi 的设置页。iOS 首版提供简体中文和英文。按 Nomi 的首选语言匹配，简中和繁中均显示简体中文，其他语言显示英文。
- 「数据管理」页底部单列永久注销账号，执行前确认影响。Apple 手动撤销指引在相关账号注销成功后提供。
- 工具栏 ⓘ 集中放联系支持、隐私政策和版本信息。访客可访问帮助、外观和语言。
- 新增入口先对照现有页面和同平台的成熟交互，按用户会去哪里寻找它决定归属，再选分组、菜单或二级页。只有确有独立使用目的时才增加首页分组。

## 桌面悬停提示

- 文稿顶栏和侧栏的「…」以及更改图标按钮只在指针悬停 500ms 后显示提示。按 Esc 关闭文稿菜单时焦点回到按钮。关闭菜单或图标选择器后，提示等指针移出再悬停才重新出现。
- 导航、画布、文稿图标和设置统一复用 `packages/ui/src/components/Tooltip.tsx`，不要再单独用 CSS 伪元素或 Popover 实现提示气泡。
- macOS 单图标按钮使用圆形悬停底色。顶栏保留 34px 点击范围，折叠侧栏显示 32px 圆形底色，前进、后退、新文稿和文稿操作显示 28px 圆形底色。带文字的导航行与菜单项保持原有轮廓。
- macOS 提示使用深灰色胶囊，文字 13px、行高 18px、单行总高 30px。快捷键用半透明圆角键帽，跟随工作台当前绑定，未设置时只显示操作名。向下弹出的提示距点击区域 1px，其余方向为 4px。其他平台沿用 12px 圆角、8px / 12px 内边距与 4px 间距。
- 默认悬停 200ms 或键盘聚焦显示；指针离开触发元素立即关闭，不为移入气泡保留延迟，快速切换相邻图标不得叠出两个提示；点击、Escape 或打开对应操作菜单时关闭。提示不抢焦点、不改变触发元素尺寸，通过 Portal 避免滚动容器裁切，并自动避让视口。
- 内容仅为简短名称和可选快捷键；可交互的菜单仍使用 Popover / DropdownMenu，不把操作塞进 Tooltip。

## 参考优先级

1. `docs/DESIGN.md`：产品气质和不可违背的设计原则。
2. 本文：把原则翻译成移动端 UIUX、动效和验收标准。
3. `docs/FRONTEND.md`：当前技术实现、启动和截图验证方式。
4. `docs/design-docs/`：历史视觉探索和截图参考，不代表必须照抄的信息架构。
5. Apple 官方 Human Interface Guidelines：当系统交互、布局、动效、材料、颜色、字体和 SF Symbols 有疑问时，以官方文档为准。

## 官方参考链接

- [Apple HIG 总入口](https://developer.apple.com/design/human-interface-guidelines/)
- [Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets)
- [Modality](https://developer.apple.com/design/human-interface-guidelines/modality)
- [Layout](https://developer.apple.com/design/human-interface-guidelines/layout)
- [Materials / Liquid Glass](https://developer.apple.com/design/human-interface-guidelines/materials)
- [WWDC25 Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/)
- [WWDC25 Build a SwiftUI app with the new design](https://developer.apple.com/videos/play/wwdc2025/323/)
- [WWDC25 Get to know the new design system](https://developer.apple.com/videos/play/wwdc2025/356/)
- [WWDC26](https://developer.apple.com/cn/wwdc26/)（截至 2026-05-08，WWDC26 已公布 2026-06-08 至 2026-06-12 举办；具体设计 session 尚未发布，当前可执行设计依据仍以 iOS 26 / WWDC25 / HIG 为准。）
- [Motion](https://developer.apple.com/design/human-interface-guidelines/motion)
- [Color](https://developer.apple.com/design/human-interface-guidelines/color)
- [Typography](https://developer.apple.com/design/human-interface-guidelines/typography)
- [SF Symbols](https://developer.apple.com/design/human-interface-guidelines/sf-symbols)
- [SwiftUI Animation](https://developer.apple.com/documentation/swiftui/animation)
- [SwiftUI animation timing](https://developer.apple.com/documentation/swiftui/controlling-the-timing-and-movements-of-your-animations)

## iOS 26 Liquid Glass 外部参考

这些参考只作为入口和实现校准，不把外部文章大段复制进仓库。遇到底部导航、floating controls、tab bar 或自定义 glass 交互时，先读本节，再动代码。

- [Donny Wals - Exploring tab bars on iOS 26 with Liquid Glass](https://www.donnywals.com/exploring-tab-bars-on-ios-26-with-liquid-glass/)
  - 用途：确认底部主导航优先走 SwiftUI `TabView`。iOS 26 会给系统 tab bar 自动应用 Liquid Glass；需要右侧独立 action 时，优先检查 `TabRole.search` 这类系统 role，而不是手写浮动组。
- [Donny Wals - Grouping Liquid Glass components using glassEffectUnion on iOS 26](https://www.donnywals.com/grouping-liquid-glass-components-using-glasseffectunion-on-ios-26/)
  - 用途：只有系统 `TabView` / toolbar / sheet 不能满足形态时，才考虑 `GlassEffectContainer`、`glassEffectUnion`、`glassEffectID` 组织多个自定义 glass shape。
- [LiquidGlassSwiftUI 示例 repo](https://github.com/mertozseven/LiquidGlassSwiftUI)
  - 用途：参考系统 `.glassEffect(.clear.interactive())`、`GlassEffectContainer` 和 `glassEffectID` 的组合方式。该示例不是 tab bar 替代方案，不能据此回到手画底部导航。

## 本地视觉参考

- `docs/design-docs/mobile-uiux-less-is-more/README.md`：less-is-more 方向总览。
- `docs/design-docs/mobile-uiux-less-is-more/v3-earth-morandi/`：历史视觉探索，可参考留白和轻 surface，但当前实现已收敛到黑 / 白 / 灰系统语义色，不再沿用暖色、大地色或莫兰迪主题。
- `docs/design-docs/mobile-uiux-less-is-more/v2-consistent-system/`：一致性控制参考，尤其是 token、底部导航、卡片和多页统一导出方式。
- `docs/generated/verification/nomi-native-home-single-add-warm-2026-05-07.png`：当前原生 iOS home-only + 单 Add icon 首页截图基准。
- `docs/generated/verification/nomi-native-home-health-summary-2026-05-07.png`：当前原生 iOS 首页截图基准。
- `docs/generated/verification/nomi-native-upload-sheet-spaced-2026-05-07.png`：当前原生 iOS 上传 sheet 截图基准。
- `docs/generated/verification/nomi-native-home-sidebar-zh-2026-05-07.png`：历史原生 iOS 首页左侧 sidebar 与中文语言切换截图基准；当前 My 页语言切换已取代 sidebar。
- `docs/generated/verification/nomi-native-ios26-style-home-2026-05-08.png`：iOS 26 / WWDC25 Liquid Glass 样式统一后的首页截图。
- `docs/generated/verification/nomi-native-ios26-style-upload-sheet-2026-05-08.png`：iOS 26 / WWDC25 Liquid Glass 样式统一后的上传 sheet 截图。
- `docs/generated/verification/nomi-native-ios26-style-sidebar-zh-2026-05-08.png`：历史 iOS 26 / WWDC25 Liquid Glass 样式统一后的 sidebar 截图。
- `docs/generated/verification/nomi-native-ios26-refined-home-2026-05-08.png`：按 Contacts 风格调整右下浮动 Add 后的首页截图。
- `docs/generated/verification/nomi-native-ios26-refined-upload-sheet-2026-05-08.png`：限制单一 detent、降低 Add sheet 字号和关闭按钮后的上传 sheet 截图。
- `docs/generated/verification/nomi-native-ios26-refined-sidebar-zh-2026-05-08.png`：历史移除正文缩放 / 推动和隐藏底部 Add 后的 sidebar 截图。
- `docs/generated/verification/nomi-native-ios26-bottom-system-tabbar-2026-05-08.png`：原生 iOS 26 `TabView` Liquid Glass 底栏截图，左侧 Today / 我的为系统 tab 组，右侧 Add 使用 `TabRole.search` 分离，中间空档和选中高亮由系统处理。
- `docs/generated/verification/nomi-native-gray-home-2026-05-08.png`：黑白灰语义色收敛后的首页截图。
- `docs/generated/verification/nomi-native-system-sheet-gray-2026-05-08.png`：去掉自定义外层 sheet 圆角、使用系统 sheet 外观后的上传 sheet 截图。
- `docs/generated/verification/nomi-native-gray-my-2026-05-08.png`：只保留语言切换的黑白灰 My 页截图。
- `docs/generated/verification/nomi-native-gray-language-sheet-2026-05-08.png`：黑白灰语言切换 sheet 截图。

## 移动端 UIUX 标准

- 气质：quiet、personal、less is more、Apple-like，像私人记录本，不像医疗 dashboard、CRM、量化驾驶舱或通用 calorie tracker。
- 信息层级：首屏优先当前任务与相关资料，再给可继续收集和记录的入口；不要让 chrome、装饰、解释文案压过数据和记录。
- 历史健康首页探索：Today 总览覆盖摄入 / 卡路里、蛋白质、训练、步行、久坐、睡眠等数据；timeline 低装饰、可扫描、卡片有明确间距，时间轴圆点和卡片垂直中心对齐。
- 上传：Capture / Add 是主动作，sheet 顶部保留足够安全区；Camera / Photos / Files 使用系统 picker 边界；选择多于输入。
- 底部入口：当前 beta 使用资料 / 对话 / 家庭；早期 Today / 我的 / Add 结构仅作历史参考。自定义分组探索中，优先用原生 iOS 26 `TabView` 加 `TabRole.search` 形成左侧 tab 组和右侧独立 action。两个分组之间保留系统空档，不手画整条热区、选中胶囊或高光。
- 历史 My 探索：只保留语言切换，不添加会员、邀请、隐私等占位入口；语言选项必须始终展示目标语言自身名称，避免用户在不认识当前界面语言时找不到目标语言；后续有真实功能再逐项补。
- Log / Trends / Ask：这些入口回归前要有真实内容和明确边界；Ask 必须有来源、有边界、不过度诊断。

## Visual Tokens

当前视觉已从暖色主题收敛到 iOS 系统黑 / 白 / 灰语义色。新组件优先使用 `UIColor` / SwiftUI semantic colors，而不是手写 RGB 色板；语义一致比截图级复刻更重要。

| Token | 方向 | 用途 |
| --- | --- | --- |
| Paper | `systemGroupedBackground` | App 背景和大面积留白，自动适配浅色 / 深色模式。 |
| Surface | `systemBackground` / `secondarySystemGroupedBackground` | 卡片、列表分组、内容 surface。 |
| Fill | `tertiarySystemFill` | 选项背景、icon 底、badge、轻量分隔。 |
| Ink | `label` | 主标题、关键数值、主要 icon、主动作 tint。 |
| Muted | `secondaryLabel` / `tertiaryLabel` | 次级说明、时间、未激活导航。 |
| Hairline | `separator` 低透明 | 卡片边界、轻分隔线。 |
| Shadow | `black` 低透明 | 只用于低强度层级，不带暖色投影。 |

用色要求：

- 颜色只表达关系和状态，不制造紧迫感。
- 不使用红黄告警体系、健康风险色、强对比医疗感。
- 不靠颜色单独传达含义，必须配合文本、图标或位置。
- Home / My / Upload 默认只用黑白灰；除非出现真实状态、品牌或数据语义，不新增彩色 tint。
- 不再把 Add / Choose 固定为橙色或棕红色；主动作默认使用系统 `label` / prominent glass。

## Typography 标准

- 原生 iOS 使用系统字体（San Francisco）和 Dynamic Type text styles，不手写大量固定字号。
- 字体 token 统一放在实现里的 `NomiType` 一类集中入口；页面标题、section、card title、body、value、caption 分层使用。
- 默认 `design: .default`；不要为了“柔和”随手使用 `.rounded`。只有完整组件语言确实要求圆体时，才在局部说明理由。
- 不设置负 letter spacing，不用 viewport / 屏幕宽度推导字号；长文本优先 `lineLimit`、`minimumScaleFactor` 和内容压缩。
- 数值可以比正文重一级，但不要膨胀成 dashboard 风格大号数字。

## Layout 标准

- iPhone 优先，尊重 safe area、Dynamic Island 和底部手势区域。
- 内容宽度、卡片宽度和底栏宽度要有稳定约束，不靠内容撑开。
- 卡片之间必须有可见间距；列表项不要上下贴住。
- 时间轴、日志、指标等重复元素要优先服务扫描，不做过多装饰。
- 控件不嵌套在多层卡片里；页面 section 更像内容区域，卡片只用于记录、指标、sheet 内工具或 modal。
- 文本不得互相遮挡，不得溢出按钮、卡片和导航项；长文案优先压短，其次 `lineLimit` / `minimumScaleFactor`。

## Motion 标准

- 动效只用于反馈、空间关系和状态变化，不为了炫技。
- 优先使用 SwiftUI 系统动画、`spring` / `smooth` / `bouncy`、`matchedGeometryEffect`、`symbolEffect` 和系统 sheet 交互。
- 导航高亮、底栏拖动、上传 sheet、图片选择、进度变化要有轻微触觉感；动画时间一般控制在 `0.2s - 0.55s`。
- 拖动交互必须跟手：拖动只预览，松手才确认的场景要清楚区分 preview state 和 committed state。
- 避免循环大幅动画、过强缩放、闪烁、过量渐变、无意义漂浮装饰。
- 重要状态不能只靠动画表达，要有文本、图标或 haptic 的替代反馈。

## 组件规则

- 图标：原生 iOS 优先使用 SF Symbols；保持线性、轻量、一致 stroke。
- 按钮：明确命令使用文字或 icon+text；工具按钮优先 icon，并保证可访问 label。
- Tab / nav：底部双分组优先使用原生 `TabView` 的 iOS 26 Liquid Glass tab bar；需要右侧独立 action 时优先用 `TabRole.search`，不要自行手画选中 glass 胶囊、镜面高光或整组手势热区。只有确实不能用系统 tab bar 时，才用 `GlassEffectContainer` / `glassEffectUnion` 做小范围自定义。
- Sheet：优先系统 sheet，顶部留白充分，关闭按钮清晰，主动作靠底部但不遮挡内容。iOS 26+ 不要默认给 sheet 外层加 `.presentationCornerRadius(...)` 或整页自定义背景；让系统根据设备、detent、Liquid Glass 和安全区决定外层圆角 / 背景。若当前任务没有 full-height 需求，只提供单一 detent，避免用户上拖后进入另一套更实的系统视觉状态。
- 圆角：系统 presentation / material 承担外层裁切；内容 surface 优先用 `ConcentricRectangle` / `.concentric(minimum:)` 保持容器同心圆角，不再为每个新 surface 随手写固定 radius。Nomi 既有半径分层只用于内容层 minimum 语义：大 panel `28`、timeline card `18`、metric tile `16`。不要为 sheet 外层保留自定义 `sheet` radius token。
- Liquid Glass：优先用于 navigation / control 层，不把所有内容卡片都做成 glass。自定义 glass 控件必须显式指定 shape；icon-only 主动作优先 `.glassEffect(..., in: .circle)`，避免默认 capsule。多个 glass shape 需要融合或 morph 时放进 `GlassEffectContainer`，并控制 spacing，让相邻 shape 只在真实靠近时融合。
- Surface：内容层使用系统灰阶 surface、细 hairline 和低黑色阴影表达层级；普通内容 icon 默认灰阶，主动作默认用系统 prominent glass / label tint。
- Timeline：时间在左、rail 居中、卡片在右；圆点对齐卡片垂直中心，卡片间距稳定。
- 指标卡：少量指标、明确单位、短文案；不要做复杂环形图、风险分或医疗解释。

## iOS 26 底栏实现守则

当前 Nomi 底栏是系统实现，不是自绘控件：

- 根部使用 `TabView(selection:)`。
- Today / 我的使用普通 `Tab`。
- Add 是 action，不是内容页；用 `Tab(value:role:.search)` 放到右侧独立圆形 Liquid Glass 位置。
- Add 被点中后只打开上传 sheet，并把 `selection` 回退到上一个内容 tab。
- 保留 `bottom-today`、`bottom-me`、`bottom-add` accessibility identifiers，避免 UI test 失去稳定入口。

后续改底栏时禁止先做这些事：

- 不要新增自定义 `BottomFloatingControls`、自绘 `Capsule` / `Circle` 底座、手画选中胶囊、手画镜面高光或用 overlay 模拟系统选中态。
- 不要把整条底栏或左右分组之间的空白作为可点击 / 可拖动热区。
- 不要用固定尺寸强行复刻截图里的玻璃形状；系统 tab bar 会根据设备、安全区、文字长度和 accessibility 设置自动调整。
- 不要为了让 Add 变圆而改回普通 floating button；先确认 `TabRole.search` 是否还能满足当前信息架构。

只有在以下情况才允许自定义 glass 底栏，并且需要在 history 里写明理由：

- 系统 `TabView` 无法表达产品交互，而不是仅仅因为截图看起来差一点。
- 已验证 `TabRole.search`、toolbar、`tabViewBottomAccessory` 等系统路径不满足。
- 自定义实现必须用 `GlassEffectContainer` / `glassEffectUnion` / `glassEffectID`，并让每个可交互按钮自己承载 hit target 和 `.interactive()` glass；不得用一层手画 overlay 假装系统 glass。

## 验收清单

每次可见 UI 变更至少检查：

- 截图：iPhone simulator 首页 / 关键 sheet；明显视觉改动要保存到 `docs/generated/verification/`。
- 构建：原生 iOS 运行 `xcodebuild ... build`；触及上传真实路径时运行对应 XCUITest。
- 视觉：首屏是否能看出当前任务；卡片、timeline、底栏是否有稳定间距；文字是否溢出。
- 交互：tap、drag、release、sheet dismiss、picker 边界是否符合预期。
- 动效：是否服务状态变化；是否过慢、过强或抢内容注意力。
- 边界：没有医疗诊断、风险评分、告警色、恐吓或过度承诺。

### 文稿阅读目录（2026-11-07）

正文始终居中，目录借用左侧留白而不新增布局列；固定 / 取消固定不移动正文。当前章节以文字明暗区分，不使用底色块。图钉固定态为实心，未悬停时隐藏；键盘聚焦仍可见。留白不足时使用紧凑入口，避免覆盖正文。

### 文稿加载骨架

- 文稿模块加载和本地文稿读取共用 `NotesLoading`，不展示“正在打开文稿”等可见状态文案；读屏状态仍保留。
- 骨架复用真实文稿的可调宽度布局、侧栏折叠规则、窗口顶部路径区（正文不另设头栏）、标题字号和正文留白。侧栏展开时显示文稿行占位，折叠时不保留空列。
- 占位只做低对比呼吸，遵循减少动态效果偏好；Canvas 模块加载不闪现文稿列表骨架。读取错误仍按原有错误入口显示。

### 文稿路径与保存反馈

- 文稿完整路径只显示在 App 顶部栏，替代通用的 Nomi / 文稿；祖先可点击，当前项保留省略与完整名称提示。未配置图标的文稿不显示默认文件图标，列表中的默认图标不受影响。
- 正文不再重复显示路径或右上角保存勾号。待保存 / 保存中仅在路径末尾显示 4px 中性色呼吸圆点，完成后隐藏；指示器保留固定空间，不挤动路径或正文，不抢输入焦点。
- 减少动态效果时圆点静止。保存失败在正文底部显示紧凑的本地化浮层和重试入口，路径末尾显示警示点，保存成功后清除。只有外部修改冲突才提供“备份草稿并重新读取”。后台检查短暂失败静默恢复，持续失败时只提示重新检查。提示不推移正文，不显示底层异常或路径。
- 桌面文稿正文右侧仅显示 6px 圆角滑块，保留 10px 原生拖动区。浅色和深色模式的轨道均透明，无底色、分隔线或内阴影。系统强制配色时沿用原生样式。

### 桌面字体

macOS 的 Nomi 字标用 DM Sans Bold。界面、文稿标题、各级小标题和正文的西文及数字用 DM Sans，中文优先用苹方。文稿和界面共用字体文件，文稿单独设置光标所需的垂直度量。代码、公式和表情保留专用字体。Web 和其他桌面系统仍用 Spectral 搭配苹方。

[文稿原版 · Spectral](generated/verification/20261225-mac-font/reading-spectral.png) · [文稿试排 · DM Sans](generated/verification/20261225-mac-font/reading-dm-sans.png)

桌面与 Web 共用 [desktop-metrics.css](../packages/ui/src/desktop-metrics.css)。导航、设置、菜单、搜索、AI 侧栏和翻译使用 `--ui-*`，长文、标题和表格使用 `--prose-*`。在 `styles.css` 引入，浮层和翻译窗口都能读取。新的控件优先复用对应变量，调整间距时保留图标点击区、拖动区和用户缩放。iOS 阅读器与独立导出页不依赖这份配置。

| 元素 | 字号 / 行高 | 布局 |
| --- | --- | --- |
| macOS 宽窗侧栏主入口、文稿分组和文稿树 | 14 / 20px | 精细指针下每行 30px，相邻行留 1px |
| 其他文稿导航、设置导航 | 13 / 20px | 导航行高至少 28px，相邻行留 2px |
| 文稿顶栏路径 | 12 / 20px | 当前文稿字重 500，按钮高 28px |
| 最近访问菜单 | 13 / 20px | 常规字重，每行至少 28px，粗指针下至少 38px |
| 通用菜单 | 13 / 20px | 每项至少 30px，粗指针下至少 38px |
| 搜索框 | 14 / 20px | 高 44px，结果标题 13px，路径与摘要 12px |
| AI 对话、翻译 | 13px | 对话按 1.65 倍行高排版，译文行高 21px |
| 设置页、对话框标题 | 20px、16px | 辅助说明 12px，次要标记 11px |

### 桌面文稿阅读

顶栏路径末尾的文稿名带下拉箭头，悬停或展开时显示圆角底色。点击后直接列出最近访问的最多 8 篇文稿，每行显示图标与标题，当前项打勾。菜单按标题宽度在 220–304px 之间调整，窄窗两侧至少留 8px。仅在标题被截断时提供完整名称提示。父级路径仍可直接点击。

顶栏「更多」菜单首项为「页面视图」，旁边显示当前视图名。子菜单首项为正文，后续只列出已有的集合和画布。勾选当前项，图钉标记另一个默认项。再次打开时恢复本机上次手动选择的视图，没有有效记录时使用文稿默认项。分隔线下方可添加视图，已有块可重命名。存在多个视图时提供「设为默认视图」，已是默认时显示不可点击的「默认视图」。添加浮层用集合与画布分段选择器、名称框和确认按钮。按 Esc 取消。所有视图共用面包屑，侧栏画布始终打开全局画布。

宽窗正文最多 656px，默认字号 16px，行高 25px，段距 16px。浅色正文为 #303030，深色和增强对比度沿用主题文字颜色。文稿标题为 28px，行高 38px，下留 14px。窗口宽度不超过 600px 时标题为 24/34px。三级标题字号依次为 23、20、18px，行高 31、28、25px，段前 24、20、18px，段后 10、8、6px。相邻标题只保留前一个标题的段后间距。普通列表项间留 10px，待办项间留 6px，列表项内另起段留 6px。引用、代码块和表格上下留 16px。表格用 14/21px，单元格内距上下 9px、左右 12px，单行最低 40px。

正文、空行、文稿标题和一至三级标题保留 Chromium 原生光标，光标高度随字号变化。标题与正文的常规、粗体、斜体和粗斜体使用相同的字体垂直度量。

同一篇中英文样稿，窗口宽 1280px、侧栏宽 240px。[调整前](generated/verification/20261224-desktop/before.png) · [调整后](generated/verification/20261224-desktop/reading.png) · [深色](generated/verification/20261224-desktop/dark.png)

正文首行是空段落或空的小标题时，按一次退格删除这一行，光标直接回到文稿标题末尾，跳过属性栏。下方的文字、文稿链接或图片保持原样。重开文稿时首块上方不留空行，在标题按回车仍可在首块前输入。正文只有一个空的小标题时，退格将它改成普通空段。首行有文字时，在开头退格仍可回到文稿标题末尾。

桌面导航页中，连续文稿链接的行距为 46 px（默认字号和鼠标布局）。链接之间的 16 px 留白可以点击输入，未聚焦时不额外占用一行。

正文以文字列为界。单击文末下方的空白将光标放在末尾，按住向上拖则从末尾选字。普通段落之间的留白按距离归到较近一行，沿鼠标横向位置确定起点。正文左侧 10px 内仍可选字，更外侧保留整块框选。

桌面端和网页版滚动文稿时，顶部操作栏、已展开的侧栏和大纲入口保持可见、可用。按阅读方向自动收起顶部操作按钮的行为仅适用于 iOS。

### 桌面窗口与导航

桌面文稿和画布共用一个侧栏。macOS 顶部的 Nomi 标识仅作展示，无悬停提示，不接受键盘焦点，点击不切换页面或写入历史。右侧的放大镜搜索工作台。主入口依次为新文稿和画布，下面留 16px，再显示「文稿」分组。macOS 底部 48px 只放账号入口，整行可点。已登录和未登录时都能从账号菜单进入设置。设置侧栏上方的「返回工作台」回到进入设置前的视图。在文稿和画布中收起整个侧栏时，全局搜索和账号随侧栏隐藏。顶栏前进按钮与页面路径之间显示「新文稿」图标，悬停提示跟随快捷键设置。展开侧栏后只保留侧栏内的新建入口。全局搜索快捷键仍可用。主题仅在「设置 → 外观」中切换，支持跟随系统、浅色和深色。

分组标题默认只显示文字。鼠标悬停或键盘聚焦时显示展开箭头、文稿搜索和新建操作。粗指针设备常显操作。点击标题或按空格、回车切换分组。折叠后保留向右的箭头。分组折叠、子文稿展开、整个侧栏收起分别保存，均不改写文稿。选中项使用浅色 #EDEEEF、深色 #303032，macOS 宽窗精细指针下，文稿侧栏使用 10px 圆角，其余导航行和菜单项使用 9px 圆角。普通下拉菜单和宽窗内容区左上角为 14px。

Electron 工作台铺到窗口右侧和底部，文稿侧栏默认宽 260px，沿用本机保存的可用栏宽。macOS 宽窗的 40px 顶栏为系统按钮预留 88px。整栏折叠按钮的中心固定在距窗口左侧 105px、顶部 20px 处。收放时，文稿树与账号栏保持原宽，沿水平方向整体滑动 200ms，主区域同步伸缩。拖动分隔线或开启「减少动态效果」时不做过渡。分栏状态下，历史导航靠右，页面路径从分隔线右边 16px 开始。拖动侧栏时，分隔线与路径一起移动。macOS 最小展开宽度为 240px，保留分栏顶角。继续向左拖至 216px 时收起，按住向右拖回 240px 时展开，避免在边界反复切换。其他桌面平台的侧栏窄于 208px 时，顶栏改用连续布局。Web 保留内嵌面板与独立页头。

macOS 宽窗下，Nomi 标识和分组标题距左边缘 16px，主入口与首级文稿名距左边缘 40px。品牌行和新建入口相隔 17px。选中项用背景和文字颜色区分，保持常规字重。移动选中文稿或撤销移动时，列表跟随新的父级滚动。

[macOS 侧栏](generated/verification/20261225-sidebar/corners-reading.png) · [最小宽度](generated/verification/20261225-sidebar/minimum.png) · [整栏收放动图](generated/verification/20261225-sidebar/slide.gif) · [深色](generated/verification/20261225-sidebar/corners-dark.png) · [账号菜单](generated/verification/20261225-sidebar/corners-menu.png)

桌面和 Web 的工作台图标从 `packages/ui/src/components/icons.ts` 引用。主导航和设置分类默认用 18px，macOS 宽窗设置分类和菜单首图标用 16px，尺寸统一在 `desktop-metrics.css` 管理。新建文稿在导航、分组悬停和搜索中使用相同的方框铅笔，新增子项保留加号。固定与取消固定通过实心和空心图形区分。默认文稿图标不覆盖用户的图片和表情。

[折叠侧栏](generated/verification/20261225-actions/sidebar.png) · [文稿操作](generated/verification/20261225-actions/actions.png) · [新建文稿](generated/verification/20261225-actions/create.png) · [深色模式](generated/verification/20261225-actions/dark.png)

顶栏折叠按钮保持 34 × 34px 点击范围。OpenAI Apps SDK UI 的 Sidebar 在 16px 画布内呈现约 13.3 × 11.5px 的圆角轮廓。默认使用中性灰，悬停与键盘聚焦时跟随主题正文颜色。新增图标与许可维护见[桌面设计](design-docs/desktop-design.md#workspace-icons)。

[浅深色图标](generated/verification/20261225-icons/sheet.png) · [侧栏悬停](generated/verification/20261225-icons/hover.png) · [文稿菜单](generated/verification/20261225-icons/menu.png) · [深色文稿](generated/verification/20261225-icons/dark.png) · [画布](generated/verification/20261225-icons/canvas.png) · [设置](generated/verification/20261225-icons/settings.png) · [窄窗](generated/verification/20261225-icons/compact.png)

前一版导航对照：[文稿](generated/verification/20261224-sidebar/reading.png) · [悬停](generated/verification/20261224-sidebar/hover.png) · [分组折叠](generated/verification/20261224-sidebar/collapsed.png) · [画布](generated/verification/20261224-sidebar/canvas.png) · [深色](generated/verification/20261224-sidebar/dark.png)

### 文稿侧栏分隔线

文稿分组的放大镜只查文稿，打开后输入框自动获得焦点。文稿搜索与全局搜索面板均在整个窗口水平、垂直居中。

搜索面板保持窗口居中，最大宽度为 768px，窄窗两侧至少各留 12px。高度为 504px，矮窗限制在窗口高度的 80% 减 12px。输入框和底栏位置固定，只有中间的结果列表滚动。长列表只渲染可视区域附近的结果，保留完整的滚动范围。滚动时不强制拉回选中项，方向键跨组或首尾跳转时才跟随选中项。半透明面板实时模糊背后的工作区。空查询时，顶部 Quick actions 提供「新文稿」和 ⌘N，下方「文稿」按最近访问顺序列出最多五篇。

输入关键词后，优先显示标题匹配的文稿和针对该查询反复打开的文稿，其余正文匹配另列一组。同一篇只显示一次，保留文稿图标和父级标题。正文结果提供带高亮的片段，打开后滚动到命中位置并短暂高亮。支持用空格分隔多个关键词，顺序不限。英文单词无直接结果时尝试相近标题。

macOS 和 iOS 可用系统分词时，在原有结果后追加「相关文稿」。例如输入「数据库备份」也可以找到「数据库自动备份」。仅对含汉字、无空格和标点、由汉字及 ASCII 字母数字组成的短查询尝试本机分词。词语须在同一标题或同一正文行内邻近出现，允许倒序。移动端「标题」「正文」筛选也适用于相关文稿。原有结果先显示并保持位置。显式空格搜索继续允许跨段落，无系统分词能力时保持原有搜索。

全文索引保存在内存中，按文稿内容更新。正文排序考虑词频、文稿长度和小标题。实际打开文稿、重复选择同一搜索结果和持续阅读会提高排序，快速改选会降低先前选择的权重。每个资料库在本机最多保存 2,048 条聚合记录，权重每 30 天减半。未选择的输入不留存，搜索偏好不随文稿同步。

桌面侧栏顶部保留品牌、全局搜索和「新文稿」。从「新文稿」下沿到固定账号区上沿是同一个滚动区域，「画布」、文稿分组标题和文稿树一起滚动。离开顶部时，「新文稿」下方显示一条横贯侧栏的 1px 细线，停下后保留，回到顶部时隐藏。下方还有文稿时，账号区上方的 24px 内，文稿逐渐淡入侧栏背景。最后一行完整可见、分组折叠或拖动文稿时隐藏渐隐效果。macOS 侧栏能完整显示所有文稿时，列表末尾的右键菜单区域只占剩余空间，刚好排满时不出现滚动条。长列表、拖动文稿或键盘聚焦末尾区域时保留至少 48px 的操作空间。

macOS 的分隔线在悬停和拖动时保持 1px 中性灰。键盘聚焦时加深以提示当前位置。其他平台仍保留悬停和拖动反馈。视觉细线与拖动命中区分离，保留 8px 命中区和左右调整光标，深浅色随主题适配。

### 文稿 AI 入口

macOS 文稿右下角使用与选区工具栏、斜杠菜单一致的 Sparkles 图标。图标 20px，圆形底板 40px，距右侧和底部各 20px，保留 44px 点击区。悬停显示「打开 AI」，键盘聚焦显示轮廓。展开聊天栏时隐藏入口。

[浅色](generated/verification/20261225-sidebar/corners-reading-detail.png) · [深色](generated/verification/20261225-sidebar/corners-dark-detail.png) · [悬停](generated/verification/20261225-sidebar/corners-hover-detail.png)

### AI 未连接入口

未连接时使用紧凑卡片与明确的「连接 ChatGPT」主操作，保留悬停 / 按下反馈。打开时聚焦该操作，Enter 进入连接设置，Escape 关闭。文稿 AI 使用右侧聊天栏，宽屏与正文并排、窄屏抽屉，正文仍可操作。

### 文稿 AI 引用批注

选中文字后点击「添加到对话」，在原文旁直接输入，确认后收成聊天输入框中的数量标签。悬停 / 点击标签查看多组引用与评论，浮层限高 360px 且不越出窗口，超出内部滚动。正文蓝色编号可点击原位编辑、保存、取消或删除；不要在侧栏常驻展开大块批注编辑卡片。新草稿取消不加入请求，已有批注取消保留原值。

### 桌面更新反馈

手动检查更新使用独立的 macOS 原生窗口，保留当前工作区。检查中可取消，新版本窗口展示版本、后续自动安装选项、跳过、稍后提醒和安装按钮，已是最新版本仅显示版本号与确定按钮。下载时窗口显示字节数和进度条，顶栏圆环同步填充，未知大小、解包和保存阶段旋转。安装完成前无需再次确认。

后台检查只更新顶栏入口，不请求 Dock 跳动。启用自动安装后，后台下载且全部窗口已保存、输入法组字结束时自动重启，保存失败则暂停并提供重试。


### 交互块阅读风格

交互块使用紧凑标题、单条状态摘要和一项主操作。主按钮黑底（深色模式反转），其他控件中性灰；蓝色仅标注当前候选、关联词元或新结果。并列表格以留白和细分隔组织，避免层层卡片；长表可展开，完整数据仍保留。图标按钮复用 Tooltip 并提供可访问名称。布局依据容器宽度，窄屏保持阅读顺序堆叠。


### 云同步设置

左下角为 Nomi 账号入口，登录后自动接入同步；ChatGPT 账号仅在其设置内部连接。Cloud Sync 页面只保留 Base URL 配置，留空使用 `https://nomi.ifuryst.com`。登录打开默认浏览器的网站登录页，完成后 App Link 回跳；Settings → Account 提供只读邮箱与永久注销。确认框展示当前邮箱，说明云端数据与本地副本各自的处理。左下角菜单顶部静态展示账号信息，底部提供带退出图标的 Log out，不打开账户弹窗。设备列表和设备详情暂不提供界面，打开菜单不请求设备接口。首次登录简短告知自动同步与本机备份；多份云端文稿才要求选择。未登录和服务异常均不阻断本地编辑。

### 桌面设置密度（2026-12-25）

桌面设置分类共用 `SettingGroup`。每组有左对齐的标题，右侧可放组操作。宽度超过 1100px 时内容顶部留 48px，页面标题 20px，标题下留 24px。组间距 20px，组标题下留 6px。窗口宽度不超过 600px 时标题下留 20px，组间距 16px。组标题和行标签 13px，辅助说明 12px。每行上方一条 1px 细线，分组无外框、圆角或阴影。单行最低 40px，粗指针下至少 44px，多行说明和控件换行时自然增高。

行内文字按钮、图标按钮、选择器、目录路径和服务地址输入框共用 24px 紧凑高度。文字按钮与选择器字号 12px，图标按钮等宽等高。同一行的控件垂直居中，操作区右对齐。触控设备的紧凑控件最小高度为 38px。开关、主题预览、搜索框和多行文本框保留各自尺寸。

宽屏设置内容最大可用宽度 720px，侧栏宽 260px，搜索框高 32px，macOS 窗口宽度达到 900px 时，分组标题、分类和返回入口使用 14px 字号，分类图标 16px。分类行高 30px、行距 1px，分组之间留 16px。窄窗分类移至顶部并按可用宽度换行，保留 13px 字号和 28px 行高。macOS 设置页隐藏底部账号栏和顶栏前进、后退按钮，保留「返回工作台」。长路径省略并保留完整提示。构建后运行 `node scripts/check-settings.mjs`，检查九个分类在三种窗口下的页头与分组间距、标题、控件大小与对齐、分隔线、导航及内容溢出。

[macOS 设置侧栏](generated/verification/20261225-settings/sidebar-light.png) · [深色侧栏](generated/verification/20261225-settings/sidebar-dark.png)

此前布局参考 · [账号详情](generated/verification/20261224-sidebar/account-1200.png) · [通用设置](generated/verification/20261224-sidebar/general-1200.png) · [深色窄窗](generated/verification/20261224-sidebar/general-760.png) · [小屏布局](generated/verification/20261224-sidebar/general-390.png)

桌面共用 `Select` 默认按钮高 24px，文字与箭头相隔 4px。「添加语言」与旁边的选择器等高。菜单每项高 30px，勾号跟随已保存的值，浅底色跟随鼠标或方向键。应用语言、母语、目标语言、添加语言和翻译模型展开后自动聚焦顶部搜索框。语言可按原名、中英文名或代码查找。列表单独滚动，重新打开时显示选中项。回车确认，Esc 取消。推理强度保留直接点选。

[收起](generated/verification/20261224-desktop/translate-1200.png) · [搜索语言](generated/verification/20261224-desktop/languages-1200.png) · [深色](generated/verification/20261224-desktop/languages-760.png) · [窄窗](generated/verification/20261224-desktop/languages-390.png)

### 操作失败提示（2026-11-16）

粘贴等一次性操作失败使用顶部居中的紧凑 toast，位于窗口顶部 60px，不占正文布局、不抢输入焦点。沿用全局通知入口，180ms 轻微下滑淡入、6.5 秒后消失；减少动态效果时取消位移与过渡。深浅色与窄屏均保持可读。交互块版本不兼容提示更新应用，不暴露原始组件异常，也不把失败的 DSL 降级插入正文。保存失败、外部修改与删除撤销等需要持续处理的提示保留原入口。

### 桌面文稿图片

相邻图片行、并排图片以及图片行与普通正文段落之间统一留 12px，图片与说明输入框之间留 4px。相邻图片间的临时输入行未聚焦时只占这段间距，点击后恢复正常行高，可直接插入正文。用户写入的空段落保留。

图片立即预留位置。读取和显示超过 100 毫秒时才出现圆角骨架，沿用通用骨架动效和减少动态效果设置。加载说明只提供给辅助功能。优先按实际宽高比例及当前排版宽度预留空间，未知尺寸首次按 16∶9 占位。短时间切回文稿、拖动或调整尺寸时，已有预览直接显示。原件缺失或校验失败时显示错误，解码失败时回退为附件卡片。

悬停在单图上时，左右边缘中央各显示一条细短的缩放手柄。从任一侧拖动均保持对齐并等比缩放。多图并排时，悬停整行只在相邻两图之间显示浅灰竖线，指向分隔线时加深。沿整行高度均可拖动，左右方向键可微调。仅相邻两图的宽度此消彼长。松手保存，Esc 取消。文稿单击图片选中，出现与公式一致的图标浮栏，悬停显示提示。浮栏用两条分隔线分成三组。左侧控制整行左对齐、居中和右对齐。中间依次为图片说明、顺时针旋转 90°、调整图片尺寸和压缩比较。右侧可复制图片或下载当前文件。旋转直接作用于选中图片，保持选中，不打开大图。选中图片按 Enter 在整行下方插入空段落并聚焦。右键可复制 PNG 图片、下载原件或恢复已调整的尺寸。空说明不占位，悬停也不显示提示。右键选「添加图片说明」后自动聚焦，留空失焦时收起，已有说明可直接编辑。

再次单击已选中的图片或双击未选中的图片打开大图预览。背景轻微模糊，仍能辨认侧栏和正文轮廓。单击大图不缩放。滚轮或触控板双指捏合围绕指针缩放。底栏提供缩小、当前百分比（点击适应窗口）、放大和 1:1。放大后显示抓手，按住拖动可查看不同区域，到达图片边缘停止，松手保持当前位置。点击图片外任意空白处（包括窗口四边和浮动工具栏旁）、右上角关闭按钮或按 Esc 退出。底部深色浮动工具栏提供顺时针旋转 90°、调整图片尺寸和压缩。压缩图在压缩按钮旁显示节省比例，悬停查看原始与当前格式、大小。候选限于 JPEG、WebP 的高画质和均衡档。候选图在本机依次生成，显示真实缩略图、编码、大小和节省比例。最左侧默认选中「原图」。选中候选后，靠左出现可左右拖动的竖线，左侧为原图，右侧为压缩图。拖到两端可看完整版本。聚焦分隔线后可用方向键微调，Home / End 移到两端。两侧同步缩放和平移，切换候选保留分隔线位置。选中原图收起分隔线。悬停、聚焦和移出均不切换。底栏仅显示勾号，选中候选后才可点击应用。无障碍名称和说明保留操作含义及不可撤销提示。再次点击压缩或关闭预览取消未应用的候选。

桌面「调整图片尺寸」从图片浮栏或预览底栏进入。在预览底栏上方显示最长边像素输入框和原尺寸 → 目标尺寸。两侧尺寸下分别显示原文件及当前预览的实际大小。改值后目标大小暂显「—」，新预览生成后更新。默认建议 1920 px，原图最长边不超过 1920 px 时建议缩小一半。输入后按原比例即时计算短边，至少保留 1 px。本机生成缩小后的图片，在同一画幅中用居中分隔线对比，左侧为原图，右侧为缩小结果。拖动分隔线或用方向键调整比例，两侧同步缩放、平移。更改最长边时保留分隔线位置。无效输入、尺寸不变、放大或等待新预览时禁用确认。预览就绪后点勾号或按回车才替换，点同一工具或关闭预览取消。正文左右手柄始终只调整排版宽度。

桌面图片浮栏、大图预览和文稿菜单的压缩操作共用上下箭头压向横条的图标，区别于缩放和退出全屏。浮栏和预览使用 17px，菜单使用 15px，保留悬停提示和无障碍名称。

桌面文稿右上角「…」提供「批量压缩图片…」。每份原件一行，按文稿顺序排列。已压缩的图片用一行展示缩略图、原始格式和大小 → 当前格式和大小，以及节省比例。记录只读，跳过选档、预览切换和底部统计。仅有记录时隐藏表头和底栏。左侧合并展示缩略图、原件大小和格式，右侧按 JPG 和 WebP 分组，各有高画质和均衡两档。列间无竖线，未选中的节省比例用灰色，选中的规格用浅绿色底色，底栏突出总节省比例。点列头统一选档，无法使用该档的图片保留原图。点单元格单独改档，点「原图」列头清空全部选择。试算时显示骨架，逐格显示实际大小和节省比例。底部汇总已选数量和总大小，试算完成前显示 ≈ 并禁用应用。窄窗口可横向滚动，缩略图列固定。点缩略图打开居中分隔线对比，左右键或上下键循环切图。预览未选中的图片不自动加入批次，点预览栏中的具体规格可选中该档，仅以背景高亮区分选中状态，切换时按钮宽度保持不变。退出预览保留表格选择。点击弹窗的「✓ 应用」才会替换，最后一批交给文稿保存队列后关闭弹窗，保存状态和重试沿用文稿界面。

多选插入时，连续图片默认每行至多四张。按住图片本身或六点手柄拖动，原图留在原位淡化，半透明预览跟随鼠标。移到另一张图左侧或右侧，出现竖线时松手即可并排。按 Esc 取消。上下移动以横线提示，图片说明跟随各自图片。

### 内嵌块间距与连续删除（2026-11-17）

正文紧邻交互块、画布、图片等内嵌内容时，前一编辑区末段不叠加额外底部间距，由块外层统一提供上下留白；作者主动插入的空段落保留。下方首空行按 Backspace 删除后，高亮选中前一内嵌块，再次单独按 Backspace / Delete 才移除块；上方尾空行的 Delete 对称处理。使用既有块选区，支持复制、剪切、Esc 和撤销；按住删除键的重复事件不越过选中步骤。

### macOS 选中翻译

macOS 设置侧栏在 ChatGPT 下方单列「翻译」（Translate），「语言」组提供母语和目标语言，「模型与提示词」组提供模型、推理强度和可恢复默认的系统提示词。快捷键单独设置。只有一种目标语言时可直接更换，点「+」添加。多项时用可拖动的语言标签，首项标为默认，支持点击置顶、左右键排序与删除。按住标签时显示与表格行列拖动一致的 70% 不透明预览，原位淡化，拖动时用蓝线指示落点。松手提交，Esc 取消。模型与推理档的自动选项同时显示实际选择。跨应用未授权时直接请求系统权限并打开辅助功能设置，省去浮窗中的授权按钮。浮窗沿用桌面中性色、圆角和浅深主题，外缘只保留 macOS 窗口阴影，避免叠加描边。打开时自动聚焦原文并将光标放在末尾，后续编辑和译文更新保留用户的光标位置。顶部一行依次为固定、原文语言、交换、译文语言、设置、关闭。两侧菜单默认 Auto，优先显示母语和有序目标语言。Auto 旁用次级文字显示识别或推断出的语言。细线下方显示可选取的纯文本译文。原文与译文使用同一正文色。母语译为外语时，口语、正式各用一行小标签和正文。外语译回母语时，音标与用法或单句简评放在译文下方，用次级文字。单行原文与译文的浮窗为 332 × 111，随内容增高，达到上限后上下分别滚动。悬停工具栏时显示设置，悬停原文或单条译文时显示该行复制图标。键盘聚焦也显示对应按钮，预留位置避免跳动。请求结束后可分别复制各条译文，排除标签和简评。翻译时使用已有骨架。未固定时失焦关闭，固定后可切换应用。关闭时取消请求。

[单句简评](generated/verification/20261213-translation-light.png) · [单词用法](generated/verification/20261213-translation-word.png) · [口语和正式表达](generated/verification/20261213-translation-dark.png) · [翻译设置](generated/verification/20261213-translation-settings.png) · [目标语言拖动](generated/verification/20261213-translation-drag.png)

### 键盘快捷键

「外观」下方设置独立入口。搜索框支持文字和按键查找，下方用胶囊按钮筛选分组。各组以细线分行，左侧为操作名，中间为浅底键帽和编辑按钮，右侧可清除或恢复默认。录入、冲突提示均在原行内显示。工具栏、账户菜单、搜索、帮助及原生菜单跟随键位更新。

[浅色快捷键设置](generated/verification/20261213-shortcuts-light.png) · [深色窄窗口录入](generated/verification/20261213-shortcuts-dark.png)
