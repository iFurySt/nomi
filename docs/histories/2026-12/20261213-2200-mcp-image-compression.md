## 2026-12-13 22:00 | MCP 批量压缩跳过未变小的图片

- Agent 为 Codex，模型为 GPT-6，运行于 macOS 本地工作区。
- 用户希望排查 WebP 压缩中一张图片无法变小导致整批拒绝的问题，同时保持另一会话使用的 MCP 可用。

### 原因与变更

- 旧版把编码正常结束却无符合条件的候选转换成异常，主机在构造替换命令时提前退出。现在通过 IPC 返回明确的跳过结果，同一原件的目标块归组列入 skipped，其他替换共用一次提交和撤销。解码失败、权限、版本、输出预算等错误仍阻止整批写入。
- 全部跳过时保留原 revision，返回空 images 与空值 changeId。仅在私有 journal 留下幂等结果，重试不再次编码，不写文稿或产生可恢复历史。
- 自动压缩只编码指定格式与画质，省去其他候选、缩略图和 WebP 不需要的透明度扫描。桌面手动压缩仍提供多档预览。保留旧原件支持撤销，未改变同步和清理策略。

### 关键文件

- `packages/ui/src/canvas/automation-image.ts`、`imageTools.ts`、`imageCodec.ts`、`image.worker.ts`
- `packages/host/src/automation-images.ts`、`automation-service.ts`、`automation-service.test.ts`
- `packages/core/src/automation/contract.ts`、`scripts/check-mcp.mjs`、[本机 MCP](../../design-docs/local-mcp.md)、[CLI 手册](../../../apps/cli/README.md)

### 验证

- 用 16 × 16 棋盘格 PNG 和临时窗口截图在旧版复现 NO_SMALLER_IMAGE。修复后真实 SDK 和 CLI 分别通过 19 个隔离场景和 38 个工具，包含混合批、全跳过、块回读及撤销。服务测试覆盖同原件多块、重建服务后的幂等重试、同键异参冲突与解码异常中止。
- `pnpm check`、`pnpm build`、`node scripts/check-desktop-dev.mjs`、`NOMI_CHECK_IMAGES=1 pnpm smoke:notes` 通过。仅正常退出并后台重启开发版。未修改已安装正式版、调用使用中的 MCP、读写真实文稿或验证云端同步。
- `pnpm test --maxWorkers=2 --exclude '.artifacts/**'` 通过 84 个源码测试文件共 601 项，`make ci` 通过。构造样本时另见 1 × 1 WebP 经 import_asset 导入被拒，压缩测试使用 PNG 输入，下文记录后续导入修复。

### 续作 · WebP 导入与 macOS 0.7.1

- 用户要求单张异常不影响批量导入，并提交、推送与发布桌面补丁。
- 复现主进程 nativeImage 拒绝 Chromium 生成的有效 WebP。改用沙箱页面 createImageBitmap 验证，保留原始文件字节和主机的文件签名、大小、路径检查。
- import_asset 原本只接收一个路径。保留单文件严格报错和结果格式，新增 paths 图片批次。成功项按输入顺序一次提交，损坏、无法读取、非普通文件、路径无效和超出预算的项按原索引报告。没有成功项时复用幂等空结果。目标、会话或保存错误仍上报。
- 涉及 `apps/desktop/src/automation.ts`、`packages/ui/src/canvas/useCanvasDocument.ts`、`packages/host/src/automation-files.ts`、工具契约、主机事务、测试及操作手册。发布只包含本任务的修复、说明与版本文件。
- 在只包含本任务改动的独立候选快照通过类型、生产构建、桌面身份与隐藏启动、斜杠菜单、图标和表格拖动预检。真实 SDK 与 CLI 各通过 20 个场景和 38 个工具，包括 1 × 1 WebP 字节回读、截断图片夹在两张有效图片之间、全部跳过、按锚点插入与撤销。
- 主机服务 14 项通过。首次并行运行源码测试时 601 项通过，两项文稿包磁盘测试超过 5 秒。单独复跑时一项通过，另一项在诊断时放宽本次命令超时后通过。未改动测试阈值或文件包实现。
- 随后在同一候选快照按原默认超时执行 `pnpm test --maxWorkers=1`，84 个文件、603 项全部通过。工作区开发版正常保存并在后台重启，正式版应用及 MCP 进程未被重启。修复提交 `713e430`，版本标签指向 `25ce0b9`。
- [桌面 0.7.1](https://github.com/iFurySt/nomi/releases/tag/desktop-v0.7.1) 已发布，两种架构的安装包和在线更新清单均通过[验收](../../DESKTOP_RELEASE.md#071-发布验收)。未主动替换本机正式版或重启使用中的 MCP。
