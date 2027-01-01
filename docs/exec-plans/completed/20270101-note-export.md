# 单篇文稿导出

## 目标与范围

从当前文稿导出 HTML、PDF、EPUB、Markdown。首版在 macOS 桌面正文导出，用系统保存面板选位置。[菜单初稿](../../design-docs/typography/note-export.html?first)保留对照。已采用分享左侧的下载图标。Web 与 Duo 的产品界面、在线分享、渠道发布、整库备份和子文稿递归导出不在本次提案中。用户确认[同稿对照](../../design-docs/typography/note-export.html)右侧的单行版本后实施。

## 导出规则

- 纯文字给单文件。图片和图注随正文走。HTML 单文件内嵌图片，PDF 固定分页，EPUB 内含章节导航、图片和字体，Markdown 有图片时给 ZIP，文件与 `assets/` 同级。HTML、PDF 和 EPUB 西文用 Spectral，Markdown 沿用阅读器字体。
- 有其他文件时才出现「附带原件」。HTML 和 Markdown 默认勾选，PDF 和 EPUB 默认关闭。选过后本次切换格式保持用户选择。勾选则交付一个 ZIP，含所选文稿及原件，HTML 和 Markdown 用相对链接，PDF 和 EPUB 在对应处标明文件名。关闭时只保留这些文件的名称，面板显示数量与结果扩展名。图文稿直接保存，无需解压 EPUB。
- 标题、正文、链接、列表、表格、代码、公式保持可读。交互块与内嵌画布用静态内容，缺少可读结果时提前列明。排除属性、其他文稿正文、学习记录和内部 ID。全程本机处理，不生成公开链接。

## 实施与风险

1. 核对 `packages/core/src/canvas/note-export.ts`、`packages/ui/src/writing/exportNote.ts` 现有 Markdown / Jekyll 和离线资源校验能力。旧包包含内部快照，不能直接作为对外成品。复用内容模型和资源收集，明确可导出范围，禁止跟随跨稿引用或自动下载外链。
2. 冻结当前编辑版本，共用正文与附件清单。校验资源大小与摘要、同名去重、净化路径及链接，保留原件扩展名。大图多时控制峰值内存。文件不可用、写入失败或取消时不留半成品。PDF 后台排版等待字体和图片就绪，不执行文稿脚本。
3. 对照现有 `export_note` 与 `nomi note export` 的新目录约定，保留原有 markdown / nomi 行为。为新格式共用导出实现与权限检查，明确没有桌面渲染能力时的限制。
4. 接文稿导出入口与保存流程，验证键盘返回、明暗主题、中英文、窄窗、缺件和取消。用合成文稿逐项比对文字、图注和附件，离线打开 HTML、解压验证 Markdown，检查 PDF 分页及文字层，EPUBCheck 和阅读器检查。覆盖 CLI 与 MCP 回读和两种 smoke。构建并后台验收开发版，同步工作台、文档和 history。

## 进度

- [x] 2027-01-01 核对桌面菜单、已有导出契约及各格式的附件能力。
- [x] 工作台完成[同稿对照](../../generated/verification/20270101-note-export/proposal.png)和[窄窗预览](../../generated/verification/20270101-note-export/narrow.png)。三种文稿、四种格式、深浅色及附件开关已在隐藏浏览器中验证。
- [x] 用户认可首版方向，要求参照相邻操作优化界面。保留四种格式和打包规则。新版工作台使用分享与发布的实际样式，278 px 宽，四行单选，附件开关和文件清单按需出现。[新版对照](../../generated/verification/20270101-note-export/compact.png) · [深色窄窗](../../generated/verification/20270101-note-export/compact-dark.png)
- [x] 根据反馈将[双行草稿](../../design-docs/typography/note-export.html?double)收为[一行](../../generated/verification/20270101-note-export/single-row.png)，底栏保留原件开关、详情和导出。文件名收进详情，格式行保留扩展名。使用 OpenAI Apps SDK UI 的 Code、FileDocument、BookOpen、Text 和通用操作图标。
- [x] 用户确认右侧单行版。实施时在共享图标目录加入 BookOpen，按桌面设计说明同步图标，移除工作台临时模板，改为同源快照。
- [x] macOS 正文顶栏、CLI 和 MCP 共用单篇阅读导出。SVG 按正文图片转 PNG。原始 Markdown 和 .nomi 交换保留。
- [x] 构建、860 项单测、隐藏桌面导出与发布、CLI 和 MCP、两页 PDF 与 EPUBCheck 验证通过。开发版正常退出并后台重启。结果与限制见[实施记录](../../histories/2027-01/20270101-0946-note-export.md)。
