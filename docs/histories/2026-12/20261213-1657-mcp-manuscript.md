## 2026-12-13 16:57 | 桌面文稿 MCP 能力核对与补齐

- Agent 为 Codex，模型为 GPT-6，运行于 macOS 本地工作区。
- 用户希望确认原有 MCP 能否正常操作文稿，并将人的文稿操作同步提供给 AI。

### 变更与取舍

- 原来的 28 个工具能被发现，9 项隔离场景通过，但文稿属性、集合和桌面回收站已经超出了原有接口。增加 10 个工具，扩展 get_note 与 update_note，保留旧参数和 Agent 事务恢复语义。
- 复用属性继承、集合筛选与排序、画布命令、原生块、桌面回收站和图片 Worker。按块保护共享编辑，画布层级顺序纳入历史冲突检测，图片编码保留原件用于撤销。导出子树补齐根页继承属性，重新导入映射整页集合身份。只读客户端能看到自己的实际权限。
- 将 MCP 能力核对写入仓库协作约定。类型检查约束原生块模板，SDK 回归对比工具清单与成功调用集合。操作示例和未覆盖项见[本机 MCP](../../design-docs/local-mcp.md)。

### 关键文件

- `packages/core/src/automation/`、`packages/host/src/automation-*.ts`
- `apps/mcp/src/main.ts`、`apps/desktop/src/automation.ts`
- `packages/ui/src/canvas/automation-image.ts`、`packages/ui/src/canvas/useCanvasDocument.ts`
- `scripts/check-mcp.mjs`、`docs/REPO_COLLAB_GUIDE.md`

### 验证

- `pnpm check`、`pnpm build`、`pnpm smoke:mcp` 通过。17 个场景逐一成功调用 38 个工具，包括复制配置启动随包适配器、16 个只读工具清单、真实 UI 删除、集合渲染、图片处理与重启回读。测试使用临时文稿和隔离 profile。
- `pnpm test --maxWorkers=2` 首次误收旧产物目录的兼容性副本，另有一条文件包测试超时。按原超时运行 `pnpm test --maxWorkers=2 --exclude '.artifacts/**'`，80 个源码测试文件共 585 项全部通过。
- 确认 Nomi(Dev) 已保存后重启，复核文稿、设置页 MCP 开关、只读与复制配置入口，再返回原页。开发版和正式版均保持未启用。未接入真实账号推理、未运行正式版写入或发布。图片缩小依赖本工作区同期的图片尺寸功能。图片保留原件会增加资料库占用。

### 续作 · 安装 CLI 与简化 MCP 配置

- 用户希望正式版、开发版分别提供 `nomi`、`nomi-dev`，按功能组织全部工具，以 `mcp` 子命令启动服务，配置中去掉 Node 和绝对路径。
- `apps/cli/src/`、`apps/mcp/src/main.ts` 与 `scripts/build-mcp.mjs` 共用桌面连接和工具契约。支持离线帮助、参数结构、JSON 管道、自动版本和请求标识。按版本发现连接，保留原 Node 显式连接入口。
- `packages/host/src/cli-launcher.ts`、桌面启动与设置页在 macOS 首次正常打开和复制配置时安装或修复本版本的启动器。使用内置运行时，不覆盖第三方命令，不改 shell 配置。客户端 PATH 需要包含用户命令目录。详见[命令手册](../../../apps/cli/README.md)。
- `pnpm check`、`pnpm build`、`pnpm smoke:mcp`、`pnpm smoke:mcp --cli`、`node scripts/check-settings.mjs` 通过。两条入口各通过 18 个隔离场景、38 个工具，覆盖无系统 Node 的 PATH、两版隔离、复制配置、只读、冲突、重试与旧入口。排除旧产物副本后 81 个源码测试文件共 588 项通过。
- 确认文稿已保存后重启开发版，验证设置提示、自动安装、版本、命令表、帮助和拒绝未授权访问。真实资料库仍未开启 MCP。没有更新已安装的正式版或发布 DMG。

### macOS 0.6.0 发布准备

- 用户确认提交、推送并发布次版本。桌面与根包版本从 0.5.2 升至 0.6.0，更新用户可见的功能记录。
- 纳入文稿自动化所需的共享图片缩放内核、Worker 和单测。独立的图片编辑界面、网站和后台测试改动留在工作区。按版本标签运行双架构发布，保持原有签名、公证和更新清单验证。
