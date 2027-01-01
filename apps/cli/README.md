# Nomi CLI

macOS 首次打开 Nomi 后可用 `nomi`。开发版命令为 `nomi-dev`。两个版本分别读取自己的本机资料库。启动器位于 `~/.local/bin`，使用 App 自带的运行时。先打开对应版本，在「设置 → MCP」启用访问。只读设置同时约束 CLI 和 MCP。

```sh
nomi --help
nomi context
nomi note list --limit 10
nomi search "读书"
nomi note create "读书笔记" --markdown "## 第一章"
nomi note get "$NOTE_ID" --include-blocks
nomi block edit "$BLOCK_ID" --old-text "第一章" --new-text "导言"
nomi mcp
```

示例中的 `NOTE_ID` 和 `BLOCK_ID` 需设为查询结果中的文稿和块 ID。普通命令将结果作为 JSON 写入 stdout，失败时向 stderr 输出原因并以非零状态退出。`nomi mcp` 将标准输入输出交给 MCP 客户端，可加 `--read-only`。帮助、版本、命令表及参数结构可离线使用。

| 命令组 | 子命令 |
| --- | --- |
| 工作区 | `context`、`search`、`apply` |
| `note` | `list`、`get`、`create`、`update`、`move`、`trash`、`open`、`property`、`references`、`import`、`export` |
| `collection` | `get`、`set` |
| `block` | `templates`、`list`、`get`、`insert`、`update`、`edit`、`move`、`link`、`remove` |
| `board` | `get`、`edit` |
| `asset` | `list`、`read`、`import`、`edit-images` |
| `trash` | `list`、`restore`，对应桌面回收站 |
| `history` | `list`、`get`、`revert`、`trash`、`restore`，对应 Agent 事务 |

## 单篇阅读导出

`nomi note export "$NOTE_ID" --format epub --path "$HOME/Desktop/reading-copy"` 在新目录生成成品。支持 `html`、`pdf`、`epub` 和 `md`。图片随正文导出，`--include-originals true` 可将其他原件一同打包，HTML 和 Markdown 默认开启。返回的 `files` 列出实际路径。需要随附原生包或递归导出时，沿用 `--format markdown` 或 `--format nomi`。

## 脚本与 Agent

- `nomi --schema` 输出命令与 MCP 工具名的映射。`nomi note get --help` 显示选项，`nomi note get --schema` 返回对应工具的完整 JSON Schema。
- 命令行使用 `--note-id` 这样的选项，`--json` 接受 MCP 原始字段名（如 noteId）。数组、对象、null 按 JSON 传入。布尔选项可显式传 true / false。用 `--json -` 读取管道，适合长文或不宜写进 shell 历史的内容。
- CLI 在调用前自动取得 workspaceId 和写入所需的 expectedRevision，并生成 requestId。基于旧快照编辑时请传入读取时的 `--workspace-id` 与 `--expected-revision`，以检测读取后发生的变化。需要可重试的脚本应同时固定 `--request-id`。传输中断后保持这三个参数和操作内容不变再试，版本冲突则重新读取并规划。
- `nomi note update --note-id "$NOTE_ID" --index-view children` 将本篇的默认视图设为集合。也可以传本篇的集合块或画布块 ID，传 `null` 恢复正文。用 `nomi block insert` 添加视图，集合名称为 `collection.name`，画布名称为 `scene.title`。
- `nomi asset edit-images` 处理 PNG、JPEG、WebP 时，operation 传 `{"type":"compress"}` 自动逐张选取通过画质检查且最小的结果。macOS 上的 HEIC / HEIF 图片和照片文件块仅支持指定压缩档位，例如 `{"type":"compress","format":"jpeg","quality":"high"}`。也可选 `webp` 或 `balanced`。PNG 原图可以指定 `{"type":"compress","format":"png","quality":"smart"}` 或使用 `lossless`。原有 JPEG、WebP 指定档位仍然可用。
- `nomi asset edit-images` 批量压缩时，`images` 只列实际替换的原件，`skipped` 按原件列出没有更小候选的块 ID 和原因。全部跳过也成功退出，此时版本不变，`changeId` 为 null。按各组的 `blockIds` 统计图片块，比较 `previousAsset` 与 `asset` 查看处理前后的大小。**压缩替换无法撤销**。成功替换后返回 `reversible: false`，可用 `changeId` 查看记录，`history revert` 会拒绝回退压缩。
- `nomi asset import --note-id "$NOTE_ID" --display image --paths '["/tmp/a.webp","/tmp/b.png"]'` 可一次导入多张图片，支持 PNG、JPEG、GIF、WebP 和 AVIF，macOS 还支持 HEIC 静态照片。替换为实际绝对路径，最多 100 项，成功原件合计最多 20 MiB。按 `imported`、`skipped` 中从 0 开始的 `index` 对应输入，逐项检查跳过原因。全部跳过不增加版本。单文件继续使用 `--path`，错误会以非零状态退出。
- `apply` 的 operations 使用 MCP 的操作名。下面一次写入两篇关联文稿，仅适用于示例 ID 尚未使用的资料库。

```sh
nomi apply --json - <<'JSON'
{"operations":[
  {"type":"create_note","noteId":"reading","title":"阅读"},
  {"type":"create_note","title":"第一章","parentId":"reading"}
]}
JSON
```

安装、配置、权限与详细操作见[本机文稿 CLI 与 MCP](../../docs/design-docs/local-mcp.md)。
