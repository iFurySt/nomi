# 2027-01-01 · 正文留白框选

用户希望从左右留白框选任意内容块，能看清剪切、删除的范围。按[既有规范](../../design-docs/notes-authoring.md#正文留白框选2026-11-12)复现，拖框只碰到表格的一部分时，整张表已被选中。表格单元格和代码块的不透明底色遮住了外层的浅蓝高亮。

用户确认[排版工作台](../../design-docs/typography/block-selection.html)右图后，在共享的 `writing.css` 中让选中单元统一使用 12% 的 #487bff。表格和代码在自身底色上绘制高亮，图片、附件、画布、集合、交互块和引用等独立块用不拦截鼠标的前景层。沿用原有选区与编辑命令，CLI 和 MCP 的读写及权限不变。工作台保留调整前样稿，右侧更新为实际渲染截图。

- `node scripts/check-block-selection.mjs` 与新增的 `--web` 模式均通过。在隐藏 Electron 窗口中使用桌面和 Web 入口，验证两侧框选、跨屏高亮、独立块、富文本、局部命中整表、剪切内容、删除保留相邻代码和段落、撤销及原生文字选择。Web 父子列表间距为零时直接测行内位置。剪贴板使用隔离数据。
- `NOMI_CHECK_IMAGES=1 NOMI_DELETE_IMAGES=1 node scripts/check-notes.mjs` 通过，包括并排图片框选、删除、撤销及重载。
- `pnpm check`、`pnpm test`（107 个文件、865 项）、`pnpm build`、开发包身份和启动检查、后台窗口检查通过。仅正常退出并后台重启 Nomi(Dev)，已核对新进程与启动时间。
- 刷新并核对排版快照，`sync.mjs --check` 通过。后台核对 macOS 和 Web 两套样稿的单表、多块以及拖动框开关。
