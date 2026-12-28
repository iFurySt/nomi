# 2026-12-28 21:48 | 文稿拖放插入线

用户希望将文稿的拖放线统一为黑色，归入列表时用左浅右深两段区分层级。原来的普通插入线带圆点，列表项的浅蓝底边和蓝色插入线分开绘制，上下错开 2 px。

- 按[工作台右栏](../../design-docs/typography/index.html#drop-line)确认稿调整 `Notes.tsx` 和 `writing.css`。文稿块插入线统一用主题主色，去掉端点圆点。[独立插入](../../generated/verification/20261228-drop-line/outside.png)显示整条实线。[归入列表](../../generated/verification/20261228-drop-line/ordered.png)时用中性底色标记目标项，沿用实际文字位置绘制等高的 2 px 线段。左段不透明度 40%，与右段相隔 2 px，[二级项](../../generated/verification/20261228-drop-line/nested.png)的左段随缩进伸长。
- macOS 与 Web 共用。拖放命中、移动事务、保存格式和 MCP 接口不变，Duo 触控样式不变。同步文稿说明、UIUX 参考、发布记录和工作台，保留调整前样稿，刷新源码索引并通过快照检查。
- `scripts/check-note-images.mjs` 新增线段颜色、位置、间隔、目标底色显示与释放清理断言。`NOMI_CHECK_IMAGES=1 NOMI_LIST_IMAGES=1 pnpm smoke:notes` 通过，覆盖浅深色、二级列表、取消、拖入有序和无序项、撤销重做、保存重开和拖出。
- `pnpm check`、`pnpm build`、开发版身份和后台测试脚本检查通过。使用隐藏窗口核对两种主题的工作台与实际拖动截图。开发版正常退出并后台重启，确认进程未激活。
- 完整图片回归 `NOMI_CHECK_IMAGES=1 pnpm smoke:notes` 通过，包括图片左右并排、分隔线缩放、拖动预览和取消。
