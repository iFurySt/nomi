# Nomi MCP

在桌面端「设置 → MCP」中启用并复制配置。正式版使用 `nomi mcp`，开发版使用 `nomi-dev mcp`，客户端的 PATH 需要包含 `~/.local/bin`。保持对应的 App 窗口打开。

```json
{"mcpServers":{"nomi":{"command":"nomi","args":["mcp"]}}}
```

可在 args 中追加 `--read-only`。先调用 `get_context`，用 `get_block_templates` 获取原生块和画布示例。文稿修改使用 workspaceId / expectedRevision 和唯一 requestId，传输失败重试保留相同标识和参数。

`pnpm build:mcp` 构建共享 CLI 与 stdio 适配器。原 Node 24+ 的 `mcp.mjs --connection` 入口仍可用。不要将私有连接文件复制给其他人。

[CLI 命令手册](../cli/README.md) · [完整工具、权限与验证](../../docs/design-docs/local-mcp.md)
