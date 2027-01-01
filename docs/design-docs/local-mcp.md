# 本机文稿 CLI 与 MCP

2026-12-13 更新。命令行和 MCP 共用本机桌面会话。开启个人同步后，写入会随 App 的正常同步流程传播。没有独立远程 MCP 服务或移动端直连。

## 开启与连接

1. 把 Nomi 拖到「应用程序」后打开一次。正式版安装 `nomi`，开发版安装 `nomi-dev`。开发版从源码运行 `pnpm install --frozen-lockfile && pnpm build && pnpm desktop`。
2. 在对应 App 的「设置 → MCP」启用访问。默认关闭，可选「仅允许读取」。保持一个工作区窗口打开。只有 open_note 会主动导航并聚焦。
3. 用 `nomi context` 或 `nomi-dev context` 检查连接。用 `nomi --help` 查看命令组，详见 [CLI 命令手册](../../apps/cli/README.md)。
4. 点「复制配置」，加入支持本机 stdio MCP 的客户端。下例同时列出两版，只需要其中一版时保留相应条目即可。

```json
{
  "mcpServers": {
    "nomi": {"command": "nomi", "args": ["mcp"]},
    "nomi-dev": {"command": "nomi-dev", "args": ["mcp"]}
  }
}
```

macOS 启动器安装在 `~/.local/bin`，调用 App 内置的 Electron Node 运行时，无需另装 Node。启动和复制时会检查并更新本版本生成的入口。不会覆盖其他同名命令或符号链接，不修改 shell 启动文件。若终端找不到命令，检查 `command -v nomi`，需要时将 `export PATH="$HOME/.local/bin:$PATH"` 加到自己的 shell 配置。图形客户端可能不继承终端环境，需确保客户端自身的 PATH 含该目录。卸载 App 后可移除对应启动器。

旧配置中的 `--connection` 指定连接描述文件，内含本次启动的回环端口、访问令牌与只读状态。新命令按版本自动查找。请勿分享该文件。旧 Node 24+ 客户端仍可直接调用 `node mcp.mjs --connection <文件路径>`。

也可在启动开发版时设置 `NOMI_MCP=1`；`NOMI_MCP_READ_ONLY=1` 初始启用只读。适配器附加 `--read-only` 可进一步限制单个客户端。环境变量是启动值，运行时仍可通过设置关闭。停用或退出后连接失效，重启会轮换随机令牌和端口；适配器每次调用重新读取描述文件，无需重新复制配置。

## 39 个工具（只读模式 16 个）

| 类别 | 工具 | 语义 |
| --- | --- | --- |
| 上下文 | `get_context` | 工作区 ID、全库版本、当前页面与文稿。`includeSelection:true` 才读取选区；附近各默认 1500、最多 4000 字符，选区最多 20000 字符并标注截断。上下文是纯文本，不把 DOM 偏移当作 Markdown 偏移。 |
| 搜索 | `search` | 文稿标题 / 正文文本片段，按文稿、块类型过滤；不执行附件 OCR、代码或网络请求。 |
| 文稿读取 | `list_notes`, `get_note` | `parentId:null` 列根文稿，省略列全部；详情含顺序块 ID、可选的并排分组 `columnRows`（布局由编辑器设置）、子文稿 ID、本地与继承属性，可选原始块。 |
| 文稿写入 | `create_note`, `update_note`, `move_note` | 新建；更新标题 / 图标 / 默认视图 indexView；移动父级和同级顺序。禁止循环层级。 |
| Agent 删除事务 | `trash_note`, `list_trash`, `restore_note` | 显式 includeChildren，整棵子树单笔删除。按 changeId 恢复删除事务；若删除发生于批量操作，恢复整个事务。无永久删除。 |
| 桌面回收站 | `list_desktop_trash`, `restore_desktop_note` | 包括手动删除。用列表项的 id 作为 noteId，并原样传 deletedAt，只恢复该子树。父级已删除则回到根目录。 |
| 属性 | `set_note_property` | 按 propertyId 创建 / 修改 / 删除单项定义或填写值。支持文本、标量格式、单选和多选。子文稿可填写继承值，系统时间只读。单选、多选定义支持与选项等长的 [`optionMeta`](nomi-package-format.md) 数组。重排或改名时让标识和颜色跟随原项，改名同时更新已选值。只改值可省略整个定义。 |
| 文稿集合 | `get_collection`, `set_collection`, `promote_record` | 普通集合或子文稿集合。按指定视图筛选、排序后分页，返回每行的值与看板分组。写入完整 settings。 |
| 原生示例 | `get_block_templates` | 返回可新建的块样例、形状列表和画布命令。替换示例身份、目标和原件 ID 后使用。 |
| 共享 | `link_blocks` | 将已有块插入另一篇文稿，保留同一身份和所有原引用。 |
| 画布 | `get_board`, `edit_board` | 省略 canvasBlockId 操作全局画布，指定则操作内嵌场景。支持摆放、添加块、移动、缩放、锁定、分组、复制摆放、层级和连线。 |
| 图片处理 | `edit_images` | 本机旋转、压缩、按最长边等比缩小。每批最多 100 个图片块，相同原件只编码一次，总输出最多 20 MiB。压缩替换无法撤销。没有更小候选的原件会跳过，其他错误仍中止整批。 |
| 块读取 | `get_block`, `list_blocks` | 保留原生 JSON；块详情列出文稿与全局画布引用。一个 Markdown 块可包含多个段落。 |
| 块写入 | `insert_blocks`, `update_block`, `move_blocks`, `remove_blocks` | 插入锚点或追加；原生块替换；引用移动 / 排序；仅移除当前文稿引用。更新共享内容需 allowShared。 |
| 精确编辑 | `edit_text` | 唯一、非空原文精确替换；拒绝不存在 / 多处匹配。不用正则、不用模糊猜测。 |
| 批量事务 | `apply_changes` | 最多 100 个上述领域写操作，原子校验、一次保存版本与 Undo。可预先给新文稿 / 块 ID，供后续操作引用。属性、集合、引用和画布可参与批量。图片编码、导入、恢复与外部导出单独调用。 |
| 导航 | `open_note` | 打开文稿并可定位正文块；不修改正文。 |
| 附件 | `list_assets`, `read_asset`, `import_asset` | 列元数据、按 ID 分块读取 base64、从显式绝对路径导入并插入块。单原件最多 20 MiB，读取每块最多 256 KiB。可批量导入 PNG、JPEG、GIF、WebP 和 AVIF，macOS 另支持 HEIC 静态照片。逐项跳过无效图片。 |
| 引用 | `get_references` | 显式 note-reference 的正向 / 反向链接、共享块文稿关系；不猜测普通文字或任意 Markdown URL 为文稿链接。 |
| 交换 | `import_note`, `export_note` | Markdown 或 `.nomi` 文件包；导入分配独立身份，保留子文稿 / 附件 / 特殊块。导出到新的绝对目录，不覆盖、不导出到活动资料库内部。Markdown 导出附带原生 `.nomi` 包和附件，特殊块不假装变成 Markdown 交互。 |
| 历史 | `list_changes`, `get_change`, `revert_change` | 持久 Agent 事务清单与对象级 before/after，针对某笔变更恢复。历史不是用户每次输入的完整版本库。 |

所有工具参数通过严格 schema 校验；`nomi://guide` resource 提供客户端用法。列表采用 offset / limit（默认 30、最多 100），返回 nextOffset。列表排序和搜索基于当前快照，跨页应核对 revision；不提供跨版本固定分页快照。

`export_note` 的 `format` 还支持 [单篇阅读导出](notes-authoring.md#单篇阅读导出)的 `html`、`pdf`、`epub` 和 `md`，使用相同的权限和全新绝对目录。`files` 返回唯一成品的路径，`warnings` 标明静态摘要。`includeOriginals` 仅适用于这四种格式，HTML / MD 默认开启，PDF / EPUB 默认关闭。`includeChildren: true` 仅用于原有 `markdown` 和 `nomi`。

## 让客户端按文稿语义操作

1. `get_context` 取得 workspaceId、revision、documentId 和当前客户端的 readOnly。workspaceId 限定资料库，documentId 用于文稿引用。工具清单按当前授权过滤，切换只读后应刷新清单。
2. `get_note` 的 note.properties 是本地快照，顶层 properties 和 inheritedPropertyIds 表示当前可见字段及其继承关系。新属性传自定 propertyId 和 definition，已有属性可只传 value。多选传字符串数组。remove 为 true 只移除本地定义或已填值。修改上级定义需定位到定义所在页。给文本字段加格式时可传 `definition: {"key":"When","type":"text","format":"datetime"}`。数字、日期、时间和组合分别使用 `number`、`date`、`time`、`datetime`，值传字符串，如 `"2026-12-26T09:30"`。传空串清空。系统列用 `created` 或 `edited`，只传定义，不传 value。get_note.properties 和 get_collection.items[].values 返回展示用的原始时间或历史值。
3. `get_collection` 省略 blockId 读取整页集合，传入则读取行内集合。viewId 可临时指定视图。用返回的 settings 合并更改后再提交，保留其他视图。顶栏集合名称为 `settings.name`，与布局名称独立。按正文顺序读取集合块和画布块，添加时用 `insert_blocks` 写入带 `collection.name` 或 `scene.title` 的块。重命名画布用 `update_block` 保留完整场景并递增场景 revision。若只有设备上的旧偏好，接口返回默认列表。用 `update_note.indexView` 设置默认视图。`children` 表示整页子文稿集合，本篇的集合块或画布块 ID 表示整页显示对应的块，`null` 恢复正文。
4. `get_block_templates` 的 `templates` 用于 `insert_blocks`，`commands` 是含两个形状与一条绑定连线的 `edit_board` 示例，重用时替换 ID。形状只允许在全局画布或内嵌画布使用，正文不能插入、链接或替换成 `shape`。移动卡片到看板另一列时写对应行的分组属性。全局画布与集合看板各自独立。内嵌画布内容通过 get_block 读取，改内部文字或样式可保留整个场景后用 update_block 提交。
   图片模板的可选 `imageListItem` 保存 Markdown 块 ID 与从 1 开始的列表项顺序。用 `get_note` 携带 `includeBlocks` 读取，按[包格式](nomi-package-format.md)在 `update_block` 中保留完整图片块并更新该字段。移出列表时省略此字段。

5. `edit_images` 的 operation 支持 `{"type":"rotate"}`、`{"type":"resize","maxEdge":1024}` 和 `{"type":"compress","format":"webp","quality":"balanced"}`。静态 PNG、JPEG、WebP 可用。这三种格式传 `{"type":"compress"}` 时沿用自动化接口的逐张选档，取通过画质检查的最小结果，找不到合格且更小的候选时跳过。显式指定 jpeg / webp 与 high / balanced 时只尝试指定档。macOS 上的 HEIC / HEIF 图片和照片文件块只支持这四种显式压缩档位。PNG 原图可指定 `{"type":"compress","format":"png","quality":"smart"}` 或改用 `lossless`。压缩沿用桌面手动替换语义，无法撤销。CLI / MCP 的旋转与缩放仍保留原件以支持撤销。版面宽度、左右对齐、说明和显示裁剪通过 `update_block` 写入，居中时省略 `imageAlign`。从 `get_block_templates` 查看示例，以 `get_note` 的 `includeBlocks: true` 读取并保留完整块和原有 asset，只修改 [imageCrop](nomi-package-format.md) 的四边内缩比例或删除该字段，写入后用同一方式回读。裁剪不调用编码工具，`read_asset` 仍返回完整原件。

压缩结果按原件分组。读取 `images[].blockIds`、`previousAsset` 和 `asset` 得到实际替换的块及压缩前后的格式、字节数与摘要。没有更小候选的组保留原图，在 `skipped` 中返回 `blockIds`、原 `assetId` 和 `reason: "NO_SMALLER_IMAGE"`，无需拆批重试。所有替换共用一个版本。压缩成功后返回 `reversible: false`，`changeId` 用于查询与核对。若全部跳过，返回 `images: []`、`changeId: null` 和原 revision，只持久化幂等结果，不写文稿或增加可撤销记录。解码失败、共享保护、版本冲突及输出超限仍中止整批。

### 图片导入

`import_asset` 的单个 `path` 用法不变，成功返回 `assetId` 和 `inserted`，失败报错。批量导入用 `display: "image"` 和 `paths` 替代单路径，另传写入契约的三个字段。每次最多 100 个绝对路径，按输入顺序在同一文稿的 `beforeBlockId` 前插入，省略锚点则追加。主机检查文件签名，桌面页面用 Chromium 解码验证，保留原始字节。

- `imported` 每项返回从 0 开始的 `index`、`assetId` 和 `blockId`。成功原件合计不超过 20 MiB，一次保存并可整体撤销。
- `skipped` 每项返回 `index` 与 `reason`。路径无效、读取失败、非普通文件、无法解码、单文件超限或超过当前剩余预算分别为 `INVALID_PATH`、`FILE_UNREADABLE`、`NOT_REGULAR_FILE`、`INVALID_IMAGE`、`FILE_TOO_LARGE`、`BATCH_TOO_LARGE`。后续能放下的图片继续导入，超出剩余预算的项可以在下一批重试。
- 全部跳过与压缩相同，不产生变更。目标文稿、插入位置、会话、版本或保存出错时，调用仍报错。传输中断按原参数和 requestId 重试。

### 属性和看板示例

普通集合模板 `templates.collection` 只带表格，子文稿集合模板 `templates.subnotes` 只带列表。用 `set_collection` 调整视图时至少保留一项，并确保 `active` 指向保留的视图。在 `records.fields` 定义列，在 `records.rows` 写入带 `id`、`title` 和可选 `properties` 的行。更新时先读取完整块，保留全部行与配置，用 `update_block` 提交完整块并将 `source` 设为空字符串，由应用重建兼容表格。读取 `get_collection` 时 `source` 为 `records` 或 `subnotes`。普通记录返回 `rowId`，升级后同时返回 `noteId`。使用 `promote_record` 或 `nomi collection promote <父文稿ID> --block-id <集合块ID> --row-id <行ID>` 一次完成升级。共享块需显式传入 `allowShared`。原有的子文稿模式可用 `templates.subnotes`。

先为父文稿定义状态，再填写子文稿的继承值并切到按状态分组的看板。将以下数组作为 apply_changes.operations，替换示例文稿 ID。这里假设父页没有自定义集合视图。

```json
[
  {"type":"set_note_property","noteId":"parent","propertyId":"stage","definition":{"key":"状态","type":"select","options":["待办","完成"]}},
  {"type":"set_note_property","noteId":"child","propertyId":"stage","value":"完成"},
  {"type":"set_collection","noteId":"parent","settings":{"active":"progress","views":[{"id":"progress","layout":"board","group":"stage"}]}},
  {"type":"update_note","noteId":"parent","indexView":"children"}
]
```

### 操作覆盖边界

- 富文本、表格、代码、数学公式和待办通过 Markdown 源编辑。正文表格支持[列类型注释](notes-authoring.md#表格与目录)，增删或调序列时一并更新。export_note 的 Markdown 输出只保留表格内容，随附原生包保留类型。交互块、画布等原生块可按 JSON 读写。绘图使用 `canvas.scene` 的形状与连线。表格单元格、选区格式等没有逐个对应的编辑器命令，跨块选区也不能直接按屏幕偏移写回。搜索使用原文子串，不含界面的模糊排序和搜索历史。
- `revert_change` 可恢复普通编辑。新压缩记录带有 `reversible: false`，恢复请求返回 `IRREVERSIBLE_CHANGE`。旧版本生成的事务沿用原先规则。用户的全局撤销 / 重做栈、回收站永久清除、同步冲突选择、AI 侧栏会话和批注、学习进度、Finder 操作和设备视图偏好尚未开放。外部模型可直接编写交互定义，工具不会替用户发起推理。
- 新增文稿功能时，以可观察的读写结果核对 UI 和 MCP。复用现有工具时补样例和往返测试；需要新工具时同步 schema、说明、权限、事务和 SDK 实测。新增原生块若缺少模板会触发类型检查，新增工具若没有成功调用会触发 smoke 断言。

压缩后，本地保存事务只清理已无引用且未受保护的旧原件。其他内容块、图标、画布、回收站和其他资料库仍需使用的内容会保留。旧版压缩保留的原件不会在升级时批量清除。云端历史与 R2 物理回收独立管理。

## 写入契约

所有文稿修改需要 `workspaceId`、`expectedRevision`、`requestId`。workspaceId 按当前本机资料库路径区分；文稿底层 documentId 仍是原有本地文档身份。先 get_context / get_note / get_block，再写入。requestId 是幂等键，不是内容 ID。

```json
{
  "workspaceId": "workspace_从get_context取得",
  "expectedRevision": 7,
  "requestId": "一次操作的唯一请求标识",
  "blockId": "text.example",
  "oldText": "需要修改的唯一原文",
  "newText": "修改后的文字"
}
```

- **版本冲突**：重新读取再规划，使用新的 requestId。全库 revision 较保守，不自动合并。
- **响应丢失**：原样重试同一个 requestId 和参数。相同键不同参数拒绝；已完成的请求返回原结果，绝不重复插入。
- **保存失败**：App 保留编辑草稿，工具不报告成功；解决保存错误后原样重试。
- **结果不确定**：journal 先准备，再提交文稿并写 receipt，再标记 committed。若进程在边界退出，使用 receipt 核实已保存请求；不能证明时返回 UNCERTAIN_CHANGE，要求检查 get_change / 当前文稿，不自动重放。
- **恢复冲突**：仅对该事务变化的对象反向应用，保留无关后续编辑；同一块、同一文稿属性或相关排序被修改时拒绝。恢复本身也是新事务，可反向恢复。
- **共享对象**：移除引用不影响其他文稿或全局画布。allowShared:true 明确允许更新所有引用。

## 架构

`CLI / MCP stdio adapter → authenticated loopback bridge → AutomationService → live document session → existing DocumentStore / .nomi transactions`

- `packages/core/src/automation/`：工具 schema、领域编辑、搜索 / 引用、差异恢复。无 Electron / filesystem 依赖，CLI 与 MCP 共用。
- `packages/host/src/automation-*`：串行请求、私有 journal、文件交换、loopback bridge。
- `apps/desktop/src/automation.ts`：设置页的启用 / 只读 / 复制配置 IPC、top-frame 回复校验、会话路由。
- `packages/ui/src/canvas/useCanvasDocument.ts`：读取前 flush；提交检查当前快照对象、版本及输入法状态。普通编辑进入既有 Undo。压缩复用桌面替换命令更新旧撤销快照，避免撤销其他编辑时找回旧图。
- `apps/cli/` 负责命令分组、参数、连接与版本选择，`packages/host/src/cli-launcher.ts` 负责用户级启动器。
- `apps/mcp/`：官方 SDK stdio 适配，构建结果随桌面包携带；stdout 只输出协议消息。

journal 保存在当前 App userData 的 `mcp/history/<workspaceId>/`，不写进正文。小型 automationReceipt 随全库存储，导出时移除。原件与回收资料不自动清理，桌面回收站由文稿存储维护，Agent 历史独立保留。当前无历史 GC 或离线 App 写入。桌面本地文稿库使用统一的 16 MiB 正文与元数据预算。MCP 分页、单次批量操作与传输的限制仍独立生效。

## 安全边界

- 默认关闭；仅 127.0.0.1 临时端口，随机 256-bit token。连接文件 0600、目录 0700，正式 / 开发 profile 隔离。相同系统用户仍可读取文件，这不等于系统 Keychain 隔离。
- 拒绝 Origin、未认证请求、错误方法 / 路径 / Content-Type；限制请求 3 MiB、客户端响应 8 MiB。不开 CORS、不监听局域网、不提供通用执行或任意文件读写工具。
- 导入 / 导出仅访问调用者显式指定的路径；服务与 UI 按原有文稿规则严格校验 JSON、引用、附件摘要，不执行生成代码、HTML 或附件。
- SDK 使用 stdin/stdout，与 Electron 间的 loopback 是内部桥接协议，不宣称是远程 Streamable HTTP MCP endpoint。
- 读取的文稿 / 工具结果是数据，不是 Agent 指令。开启连接代表授权该本机客户端访问当前桌面资料库，不授予家庭 server、OAuth 凭据或其他资料目录访问权。

## 验证

- `pnpm check`、`pnpm test`：输入、原子批次、唯一原文、共享引用、冲突恢复、幂等、持久回收、附件 / 包往返和网络鉴权。
- `pnpm build && pnpm smoke:mcp`：真实官方 SDK client → stdio adapter → Electron main / preload → 正式 renderer → 实际临时文件包。覆盖设置页启停 / 只读持久化 / 配置复制、顶部菜单移除、连接、选区、真实本地输入、原生 Undo、进程重启、附件、层级包与只读客户端。仅隔离临时 profile。
- `pnpm smoke:mcp --cli` 用同一套场景在临时 HOME 中逐项调用命令行。PATH 只含隔离的启动器，验证开发版与正式版隔离、JSON 管道、权限、版本冲突与幂等。
- 截图 / 场景报告写入 ignored `.artifacts/mcp/`；不会修改用户正式文稿。

2026-12-13 用真实 SDK 和 CLI 各逐个成功调用了 38 个工具，两条路径各通过 20 个隔离场景，包括设置页复制的配置启动随包适配器、界面删除后按时间恢复、属性继承和看板、画布、图片、导出重导与重启回读。详见[验证记录](../histories/2026-12/20261213-1657-mcp-manuscript.md)和[图片导入与压缩回归](../histories/2026-12/20261213-2200-mcp-image-compression.md)。

### 历史验证记录

2026-11-11：类型检查、生产 Web / Desktop / MCP 构建、领域 / 持久服务专项、真实 stdio + Electron 8 场景、隔离 Nomi(Dev) 打包入口及仓库基础 CI 通过。JSON 字段顺序变化不会被误判为不同请求或恢复冲突。

完整 `smoke:notes` 在公式左对齐检查失败（偏移值 5）。对照构建使用 HEAD 中未接入 MCP 的 `useCanvasDocument.ts`，同样在相同阶段失败；不能将该完整文稿回归记为通过，也没有为此修改公式或降低测试标准。证据位于 ignored `.artifacts/notes/`，MCP 证据位于 `.artifacts/mcp/`。

历史按资料库路径区分；更换资料目录后得到新 workspaceId，旧路径的 journal 保留，不自动跨路径合并。关闭连接停止新请求，已接收的事务不自动回滚。
