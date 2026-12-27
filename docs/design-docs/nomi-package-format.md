# .nomi 文件包 v1 实现契约

状态：2026-10-31，桌面第一版。设计动机和后续演进见 [文件包设计](nomi-document-package.md)；本页是当前实现的准确字段和边界。底层内容语义仍为 `nomi-document-ir/draft-1`，容器 `version: 1` 与内容 schema 分开版本化。

未来可选同步见 [个人文稿云同步 v1](cloud-sync.md)：云端按块保存 PostgreSQL 内容及对象存储附件，本地继续使用本契约；同步基线 / 队列不进入便携包。该方案尚未实现，不改变本页当前保存与恢复行为。

## 目录组织

```text
Nomi/
  文稿/
    学习计划.nomi/                 # Finder 中为单个文稿，实际为目录
      document.json               # 版本、身份、顺序、源文件 / 原件 / 共享引用
      text/
        text.intro.md             # Markdown / LaTeX 原文，直接编辑即生效
      interactive/
        interactive.lab.nomi-ui.json
      assets/
        <sha256>.pdf              # 原始二进制，不做 Base64
      children/
        第一周.nomi/              # 同样完整的文稿包
          document.json
          text/...
          assets/...
    画布.nomi/                     # 本工作区画布；含显式引用的便携快照
      document.json
      text/...
      interactive/...
      assets/...
  workspaces/<scope>.nomi.json      # 最近完整检查点，可从包重建
  workspaces/<scope>.nomi.json.markdown/  # 正文增量及当前 revision
  assets/<sha256>                   # 宿主原件缓存、撤销和旧版本所需原件
  .nomi-history/                   # 旧库、暂存提交、备份及被删除包
```

未使用的目录不必创建。`ink/` 与 `previews/` 是设计预留，尚未实现独立压感笔迹文件与预览缓存；文稿内 Canvas 使用下文的独立场景。未知普通文件留在包内；不自动把任意目录识别成文稿，仅扫描根目录和 `children/` 内的 `.nomi` 包。系统文件管理器的排序不改变文稿顺序。

本机默认 scope 位于 `文稿/`；其他 profile 继续使用隔离的 `文稿-<sha256>/`。库根不是包。打开文件包不执行任何代码，GenUI 仍经过现有严格解释器。

## document.json

字段由 `packages/host/src/nomi-package.ts` 校验。自 0.1.1 起，同一版本的附加 JSON 字段忽略其语义并原样保留，已知字段继续校验；未知主版本 / 内容类型拒绝写回，不静默丢弃。示例见 [可打开的样例](nomi-package-example/README.md)。

| 字段 | 含义 |
| --- | --- |
| `format` / `version` | 固定 `nomi-package` / `1` |
| `kind` | `note` 或 `board` |
| `packageId` | note 包为根 Note ID；board 包为工作区 Document ID |
| `fileName` | 上次发布的包名，用于识别 Finder 重命名 |
| `publishedTitle` | 上次发布的标题，用于辨别内部标题 / 包名的并发修改 |
| `references` | `{ blockId: ownerPackageId }`：该块是引用快照，所有者包持有实时内容 |
| `childOrder` | 当前包子文稿 ID 顺序；board 中表示库根文稿顺序 |
| `noteOrder` | board 的全局 Note 数组顺序，保持旧工作区往返；note 包为空数组 |
| `assetPaths` | `{ assetId: "assets/<hash>.<ext>" }`，声明到原件的相对路径 |
| `document` | 内容 IR；Markdown / Interactive 的源表示按下文外置，其余语义保留 |

`document` 与现有 CanvasDocument 字段相同：`schema,id,title,revision,notes,blocks,assets,board`。note 包 `notes` 只有本篇，移除 `parentId`，真实 `children/` 位置决定父子；其 `document.id` 保留工作区身份，与 note / block 等对象 ID 不重复。note 包 title 和根 Note.title 由 App 同步；AI 可以修改其中之一，若两者同时变化且不一致则拒绝。包名与内部标题同时变化时也要求先统一，不按扫描顺序覆盖。

文稿可选字段 `columnRows` 记录混合并排行，例如 `[["text.intro","file.demo","text.link"]]`。每组至少两个块 ID，同一文稿内各组不重复引用。以 `note.blocks` 为顺序依据，只展示同组中连续且至少两个的成员。删除、拆开或由旧客户端改变顺序后，孤立成员仍按正常顺序显示。导入副本时同步重映射 ID。旧阅读器与 Markdown 导出按平面顺序读取所有内容。

Markdown 存储块：

```json
{ "id": "text.intro", "type": "markdown", "source": "text/text.intro.md" }
```

`source` 在文件包中是 UTF-8 原文路径，在解码后的内存 IR 中才是正文。普通正文每次回车写一个 LF，读取时 CRLF 计为一次换行。保留原文的连续和首尾换行，例如 `A\n\nB` 中间有一行空白。打开旧文稿时不批量改写原文。

交互存储块：

```json
{ "id": "interactive.lab", "type": "interactive", "source": "interactive/interactive.lab.nomi-ui.json" }
```

桌面保存 `.nomi-ui.json` 时每个顶层字段占一行，`nodes` 数组中每个节点单独占一行，节点内使用紧凑 JSON。整个文件仍是一个标准 JSON 对象。读取时兼容旧缩进格式并还原为 `program`。同一排版适用于内嵌画布的交互源文件。图片 / 文件 / 形状、Asset metadata、Placement、Connector 等继续现有 IR 定义，保留图片说明、连线类型 / 端点 / 手动路径及样式。路径拒绝绝对路径、空片段、`..` 和 symlink 逃逸；原件校验字节数与 SHA-256。

文稿的 `image` 块与引用 SVG 的 `file` 块可带 `imageWidth`，取值为 10 到 100 的有限数字，表示占正文栏的百分比，包含分摊的图间距。桌面端按块顺序把相邻图片排在同一行，累计宽度超过 100 或遇到其他块时换行。作者写入的空段落也分隔图片。省略该字段表示独占一行，按原始尺寸显示且不超过栏宽。恢复原始大小时删除该字段。调整显示宽度保留原件、说明和画布位置。可选字段 `imageAlign` 为 `left` 或 `right`，居中时省略。桌面文稿按行首图对齐，操作对齐时写入同行所有图片块。

图片和 SVG 文件块的可选字段 `imageCrop` 记录相对当前完整图片的四边内缩比例。例如 `{"left":0.1,"top":0,"right":0.1,"bottom":0.2}` 保留中间 80% 的宽度和上方 80% 的高度。四个值必须是 0 到 1 的有限数，左右之和、上下之和均须小于 1。恢复完整图片时删除该字段。修改裁剪不改变附件、`imageWidth`、对齐或图注。同一原件的不同块可独立裁剪。顺时针旋转时四边随图旋转，等比缩小或压缩时保留比例。旧客户端可能显示完整图片。

图片第一次旋转、调整像素尺寸或压缩后，`image` 块保存可选的 `imageEdit`，包含首次来源的 `originalBytes`、`originalMime` 和是否经过压缩的布尔值 `compressed`。当前格式、字节数、尺寸和摘要由当前 `asset` 指向的附件决定。后续编辑保留首次来源，随块同步。调整像素尺寸保留原格式和已有压缩状态，不单独标记为已压缩。

替换创建新附件 ID。保存成功后，宿主按旧清单和内容摘要清理已无引用的受管图片，并移除新事务已完成回放的图片暂存副本。共享引用、回收站、其他工作区和草稿依赖的原件受保护。无法确认安全时跳过清理。此操作不清扫既有事务历史、外部备份或云端历史。

## 可选文稿属性（2026-12-12）

`CanvasNote.properties` 为可选有序数组，写入当前文稿的 `document.json`，随同步协议的 `note` 记录传输。没有本地属性时省略，不改容器版本。示例

```json
[
  { "id": "field.status", "key": "Status", "type": "select", "options": ["In Progress", "Done"], "value": "In Progress" },
  { "id": "field.owner", "key": "Owner", "type": "text", "value": "Leo" }
]
```

- 属性 ID 在一篇文稿中唯一，改名保留 ID。字段名去除首尾空白、按 Unicode NFC 规范化并转为小写后去重。字段名最多 200 个 UTF-16 代码单元，值及每个选项最多 10,000 个。单选与多选候选非空、不重复。单选空字符串代表未选择。多选的 `type` 为 `multi`，`value` 为不重复的选项字符串数组，未选为 `[]`。
- 桌面和 Web 允许 `type: "text"` 携带 `format`。可编辑格式为 `number`、`date`、`time`、`datetime`，值保留字符串写法。日期采用 YYYY-MM-DD，时间为 HH:mm，可带秒，组合使用 T 连接。切换格式不回写历史值。子页同名文本字段 ID 不同时也可使用上级显式指定的格式。
- `created` 和 `edited` 是只读格式。文稿的可选 `createdAt`、`editedAt` 是带毫秒的 UTC ISO 时间。新建时记录两者，正文、标题、属性和结构编辑更新相关文稿的修改时间，共享块更新所有引用页。撤销恢复快照，合并并发编辑时取较新的修改时间。未知创建时间不补造。创建列优先展示旧属性原文，修改列优先取文稿修改时间。计算结果不复制到子页属性值。
- 由根向下解析字段。后代只在填写时保存同 ID 的定义快照与本页值，继承值清空后移除快照。未填写的继承字段不落盘。本地独立同名字段优先。父级删除或移动后，已有快照可以独立使用。
- 单篇导出的 Nomi 快照展开可见字段，不包含上级的值。属性不回写 Markdown。同步按文稿解决属性冲突。

## 文稿集合（2026-12-12）

`CanvasNote.collection` 保存整页集合配置。集合块在 Markdown 块元数据上保存同结构的 `collection`。省略 `records` 且正文为空时，从直接子文稿推导行，兼容旧集合。

普通集合另有 `records`，含可选的首列名 `titleKey`、本块的属性定义 `fields` 和有序的 `rows`。普通行有稳定的 `id`、最长 200000 字符的 `title`、可选属性快照与创建和修改时间。升级行只存 `id` 和 `noteId`，对应文稿提供实时标题和属性。行 ID 在块内唯一。新旧记录集合通过原有块同步；字段定义一致时按行 ID 合并独立改动。

正文文件可为空，或由应用生成 Markdown 兼容表格。超过单块文本上限时保留完整元数据，正文留空。旧版阅读时升级行显示文稿 ID。若其他编辑器改写正文，优先展示改后的 Markdown，避免隐藏文字。请通过集合操作编辑记录，避免直接改写投影文件。

`CanvasNote.indexView` 指定默认视图。`children` 对应已有整页集合，其余值为本篇的集合块或画布块 ID。省略或引用失效时显示正文。改选另一默认项时，旧版只有 `children` 标记的文稿会补存整页集合配置。桌面优先恢复本机上次手动选择的有效视图，普通切换不写入此字段。

视图入口由块顺序推导。添加视图直接追加一个块。集合名称存于可选的 `collection.name`（最多 100 字符），与 `collection.views[].name` 的布局名称独立。画布名称复用 `scene.title`（最多 200 字符）。共用同一块的文稿共享该名称，各篇的默认选择独立。

配置包含 `active` 和 1 到 100 个 `views`。每个视图含唯一的 `id` 和 `layout`（`list`、`table`、`board`），可选 `name`、分组字段 `group`、隐藏字段数组 `hidden`、`filter: {field, value}` 和 `sort: {field, descending}`。字段使用属性 ID，标题排序使用 `$title`。视图与多选属性沿用 note 和 block 同步记录。桌面与 iOS 共用集合投影逻辑。iOS 本机包将集合块保存为独立的空 Markdown 文件，云库按原块 ID 读写，移除时保留其他文稿或画布引用的块。

## 可选文稿图标（2026-11-01）

`document.notes[0].icon` 可省略；无图标时展示默认文稿符号。两种值如下：

```json
{ "type": "emoji", "value": "📚" }
```

```json
{ "type": "image", "asset": "icon.study" }
```

Emoji 必须是单个 Unicode 字素，支持组合人物、肤色、旗帜。图片引用必须在 `document.assets` 中存在，MIME 为 PNG / JPEG / WebP / GIF，并有相应 `assetPaths` 与 `assets/` 原件。即使正文没有引用这张图片，包也会携带图标原件；导出和独立导入保留它，导入时重新映射 Asset ID。AI 修改 Emoji 可直接替换该字段；移除图标删除 `icon`，不写 `null`。添加图片仍按先原件、后元数据和引用的顺序操作。

这是 draft-1 的可选字段扩展；无 icon 的旧包无需迁移。0.1.0 的封闭字段校验会拒绝带 icon 的包，需要升级到 0.1.1；不能通过修改 feed 修复旧二进制。0.1.1 起，manifest、document、Note / Block / 布局上的附加 JSON 元数据在读取、普通编辑和文件包重组时保留。逐篇包独有的 document / board 元数据继续留在原包，不与工作区元数据混合。未知字段不参与渲染、资源路径解析或能力执行，仍受大小、深度和安全键限制。改变必需语义、新内容类型或新交互程序能力必须有相应 schema / 能力版本；不能依靠附加字段绕过解释器校验。

## 文稿内画布块（2026-11-03）

`shape` 只供全局画布或内嵌画布摆放。任一层的 `CanvasNote.blocks` 直接引用形状都会导致校验失败，不做迁移或文本转换。

画布块直接保存在 `document.blocks`，其独立场景复用现有 Canvas IR：

```json
{
  "id": "canvas.diagram",
  "type": "canvas",
  "scene": {
    "schema": "nomi-document-ir/draft-1",
    "id": "scene.diagram",
    "title": "画布",
    "revision": 1,
    "notes": [],
    "blocks": [],
    "assets": [],
    "board": { "id": "board.diagram", "placements": [], "connectors": [] }
  }
}
```

场景内 Block / Note / Placement / Connector 的字段和预算沿用 Canvas 契约，身份在场景内唯一。禁止场景内再嵌入 `canvas`，整份父文档仍受 2 MiB / JSON 深度与节点总预算限制。视口、选区和预览边界不进入正文。`set_canvas` 原子更新完整场景，外层撤销和文件保存负责持久化。

场景资产必须同时在父 `document.assets` 中声明，ID、摘要、字节数与 MIME 一致；原件通过现有 `assetPaths` 存在包的 `assets/` 下。内嵌 Markdown 的文件路径为 `canvases/<canvasBlockId>/text/<innerBlockId>.md`，交互程序为 `canvases/<canvasBlockId>/interactive/<innerBlockId>.nomi-ui.json`，解码时还原场景原文。外部 AI 编辑这些源文件时保持身份和引用，不直接写预览图片或相机。

文稿独立导出 / 文件包复制包含完整场景和原件。独立导入重新映射外层块与所有资产引用，场景内部身份保持局部有效，不依赖全局 board。新增类型需要支持 `canvas` 的客户端，旧客户端拒绝写回未知内容类型；没有此类型的旧文稿无需迁移。

内嵌画布必须包含 `scene` 对象。未知内容类型和缺少场景的画布会被拒绝，读取时不做转换。

## AI 直接编辑规则

1. 读取 `document.json`，检查版本和 `references`。对引用块，应查找 `ownerPackageId` 对应包，在所有者处编辑；引用快照不是第二份正文来源。
2. 修改对应 `text/<blockId>.md`，保留 block ID。LaTeX 直接写在 Markdown 中；不要把源码替换成渲染 HTML。
3. 修改交互时编辑对应 JSON 程序，保留稳定节点 ID，遵守现有 IR 类型 / 能力限制。不要放任意 JS 到声明式程序中。
4. 添加资源先写完整原件，再添加 Asset metadata、assetPaths 和内容引用。替换已有原件应新建 Asset ID，不能改原件摘要以覆盖旧身份。
5. 增加块需要同时写好源文件并更新 `document.blocks` 和 `document.notes[0].blocks` 的顺序。新增文稿需要完整合法 `.nomi/document.json`；单纯创建空目录不会自动生成笔记。
6. 不修改 `packageId`、`fileName`、`publishedTitle` 或伪造 `references` 来做重命名 / 复制。改标题可改 `document.title`；层级通过搬动包到目标 `children/` 完成；复制推荐 File → 打开文稿包后选择导入独立副本。
7. 无需手动递增 revision 或维护总内容 hash。宿主比较内容、校验并接收修改，计算新本地版本。未知版本 / 非法源 / 缺原件保留上一个可用画面和现有文件，修正后继续读取。

桌面首次显示先恢复事务，读取并校验本机投影和已提交的正文增量。仅已有 v1 文件包的资料库使用这条路径，缺少投影或需要迁移时走完整读取。投影仅供首屏展示，不能直接作为同步输入或写入基线。打开后立即在后台核对文件包，外部修改可能稍后显示。启动时同步读取让前台先进入存储队列，最长等 3 秒。校验失败会提示，不能用旧投影覆盖原件。

前台每 1.5 秒及窗口聚焦检查是否需要刷新，没有本地待保存修改才接受外部变化。完整核对前开始监听目录。根目录身份不变、监听正常且无文件事件时，轮询和同步复用已核对结果，不因时间经过而重新读取包。正文增量保存更新文稿版本和写入摘要，延迟到达的文件事件只比对涉及的路径。事务指针已移除时忽略迟到的删除事件。扫描期间收到变化不会把扫描结果标记为可复用。未知事件、变化过多、摘要不符、切换目录和重新打开窗口都会触发重新核对。递归监听不可用时比较包、投影、增量目录与事务指针的路径和文件元数据，变化后重新读取内容。结构保存复用本次写入前核对得到的文件树，提交前仍检查指纹。改名和移动只暂存路径变化或移除的包及其后代。
读取期间再次检查文本 / 结构文件，降低半写误读。仍不保证任意外部工具的多个文件写入是原子事务；跨文件编辑应先资源后引用。可选 AI `validate/apply` CLI 还未实现。

写入 document.json 时，带缩进的清单超过 4 MiB 就改用紧凑 JSON，避免排版空白令较旧客户端无法复核。真正的读写上限均为 32 MiB，紧凑后仍超限时停止写入。复核按初读字节数限制并逐字节比较。

后台检查首次失败自动重试，连续失败才提示重新检查。检查期间开始编辑时忽略过期结果。写入遇到文件暂时忙时原队列等待 500ms 后重试一次。冲突时保留草稿，使用“备份草稿并重新读取”入口。外部变化接受后清空旧 Undo；第一版未实现文本三方合并或精确光标映射。

## 共享、画布与可移植性

每个 Block 有唯一内容所有者，通常为引用它的第一篇 Note；既有所有者仍使用该块时保持不变。没有 Note 使用的块由画布包拥有。其它包在 `references` 中声明来源，并携带可独立解码的内容和原件快照。

库内读取优先使用存在的所有者；所有者缺失时使用便携快照。接受外部修改或 App 保存时，同步更新相关快照。引用块的备用源文件不是 AI 的编辑入口。跨包联动不依赖绝对路径。用户在已脱离原库的包上选择导入，创建独立 ID 和内容，不回写原库。

当前全局画布的布局 / 连线以 `画布.nomi` 为准。note 包携带仅涉及本篇内容的画布快照，用于独立打开 / 导入，不作为本库总画布布局的第二份权威来源。独立画布包携带完整 Notes / Blocks / Assets 的快照，即使原库不存在仍能导入。这有存储重复的代价；第一版优先保证可移植性，尚未做包间原件去重或 GC。

## 保存与恢复

编辑已有 Markdown 块时，编辑器合并连续输入，通过 IPC 发送块 ID、最终正文、编辑时间和版本。宿主从最近一次读取或结构提交建立的索引定位所有者与便携副本，核对相关包声明和源文件摘要，在同一事务内更新受影响的 Markdown 和引用文稿包清单中的修改时间。全局画布包内的文稿时间快照随下次结构保存刷新。大库的文件监视器会识别本次写入，前台轮询可跳过重复扫描。首次读取、外部结构变化和完整性复查仍会校验文稿包与附件。

打开资料库时，宿主在完整工作区快照上应用同名 `.markdown/` 目录的增量。该目录按块保存最新正文和可选编辑时间，`head` 记录基准版本、已提交版本及块数。正文、便携副本和增量通过同一份事务日志提交，短写入事务可按摘要从头重放。下次结构保存合并完整快照并把旧增量归入事务历史。更换目录时用已合并的最新快照建立目标资料库。备份资料库时应一起复制文稿包、工作区快照、增量和恢复日志。

结构移动通过 rename 保留包内未管理文件。仅新增文稿时，原路径上的包就地更新。已有包移位或删除时，结构事务暂存已识别的包再按层级放回，被删除的包保留在事务 hold 目录。当生成路径再次指向包内未被当前清单引用的文件时，桌面端在原包位置读取实际字节。不同的旧内容保存在本次事务的 `unlisted/<包 ID>/<相对路径>` 下，相同内容也会在提交时核验。发布日志前再次核对这些路径，避免在准备阶段遇到并发修改时移动目录。大事务逐步记录游标；重放发现文件与预期的新旧摘要均不匹配时停止并保留恢复资料。

快照是最后接受版本、撤销原件索引和恢复投影，不应手动编辑。删除单个 workspace 投影文件后可从包重建；损坏投影或恢复日志时保守报错，未实现一键修复界面。旧版快照和普通文稿目录首次读取时迁移为包，完整旧树保存在 `.nomi-history/<transaction>/legacy-tree`，旧 DSL 为 `before.json`；旧树中的额外普通文件保留在备份，第一版不将它们自动导入正文资产。

当前实现无跨进程强互斥 / 原生 NSFileCoordinator，文件事件尚未替代前台扫描；iCloud 与多个外部写入者的强一致协作未认证。恢复日志和备份未自动清理。

## macOS 与打开行为

App 注册 `com.ifuryst.nomi.document`、`.nomi`、`com.apple.package`，Finder 显示为单个文稿，右键可显示包内容。Nomi 文稿菜单新增“在 Finder 中显示”和“打开子文稿目录”。父子层级在 Nomi 展开，在 Finder 需进入包内容。

File → 打开文稿包 / ⌘O、Finder 双击和 Dock 打开走同一流程：库内包定位现有文稿；库外包明确询问“导入独立副本”，保留来源，递归重建 Note / Block / Asset / Placement / Connector ID。首版不支持库外包原位编辑；这是原位编辑设计完成前的明确边界，不悄悄导入。

## 验证入口

- `pnpm test --maxWorkers=2`：包含 `nomi-package.test.ts` 的真实文件往返、AI 修改、独立原件、共享引用、移动 / Undo、迁移 / 恢复与恶意路径测试。
- `pnpm smoke:document-directory`：真实 Electron / preload / host / React，旧 IndexedDB 迁移、原件、包内正文修改出现在编辑器、子包、冲突备份、目录更换和布局。
- 正式 App Computer Use：注册包外观、显示包内容、改名 / 打开、实际文字修改和退出重启，截图单独记录。


## 文稿引用块（2026-11-02）

正文可包含非递归的文稿链接，直接保存在 `document.blocks`：

```json
{
  "id": "reference.learning",
  "type": "note-reference",
  "documentId": "document.home",
  "noteId": "note.learning",
  "title": "学习计划"
}
```

`documentId` / `noteId` 标识目标，`title` 是创建时的可移植回退标题。引用解析到本工作区文稿时实时使用其标题和图标；目标缺失时保留占位，仍允许保存其他内容。引用不拥有目标正文、不创建 parentId、也不纳入共享内容 `references` 映射。单篇包可以携带指向包外的文稿引用；单独导入时不会自动导入或猜测目标。导入子树时只将同文档且目标在本次导入范围内的引用一起重映射，其余保留原引用。画布选区复制同理。

这是新增内容类型，0.1.1 不支持，旧客户端仍拒绝写回未知内容类型；没有引用块的旧文稿不受影响。AI 可按此结构创建 / 修改引用，目标 ID 不得改为文件路径或可执行 URL。


内嵌 canvas 块可含 `preview: { "width": 80, "height": 320 }`，仅控制文稿中的预览容器（宽度为正文百分比 20–100、高度为 CSS 像素 160–1200），不会缩放或重写 scene 的世界坐标。不含 preview 的旧包继续按内容自适应；AI 不需要为新增场景计算此字段。它随块元数据往返保存，恢复自动尺寸时应删除字段，不能写 undefined / null。


## 桌面本地资料库容量

开发版将本地文稿、内容块、附件索引与子文稿顺序纳入工作区预算。当前聚合 IR 的正文与元数据共 16 MiB，各集合最多 65,536 项。附件二进制按单个原件 20 MiB 单独校验。内嵌画布、交互内容及个人云同步服务分别执行各自的限制。旧桌面版本打开大型资料库前需要先升级。

较大资料库在支持递归文件监听的文件系统上按磁盘变化刷新。空闲轮询检查根目录身份和已验证版本号，收到外部变化后重新核验。有写入、显式打开或恢复请求时仍按磁盘版本处理。文件事务的 v2 日志单独记录进度游标，同时兼容恢复未完成的 v1 事务。
