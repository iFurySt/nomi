# 2026-12-30 21:37 · 桌面窄窗自动收起左侧栏

- 用户希望主窗口最小宽度与本机 ChatGPT 一致，缩到 720px 时收起文稿和画布的侧栏，拉宽后恢复。
- 核对 macOS ChatGPT 26.1218.102019 的主窗口尺寸和布局分支，并在隔离环境验证其断点。先在[排版工作台](../../design-docs/typography/index.html#sidebar)用同一篇文稿对照 760px 旧下限与 480px 新下限，保留调整前样稿和本地试调。
- `apps/desktop/src/main.ts` 将主窗口最小尺寸改为 480 × 600px，桌面冒烟测试检查实际下限。`packages/ui/src/components/Shell.tsx` 用媒体查询区分临时收起和手动偏好。首次窄窗或缩至 ≤ 720px 自动收起，超过 720px 仅恢复自动收起的栏。手动展开在本次窄窗内有效，手动收起仍会保存。
- `useSidebarPeek.ts`、`styles.css`、`desktop-metrics.css`、`writing.css` 和 `note-chat.css` 将桌面侧栏与 Web 窄屏抽屉分开。480px 仍能悬停看文稿树和账号，正文不移动。同步桌面、设计、UIUX 说明、工作台快照与功能记录。
- 通过 `pnpm check`、`pnpm build`、`node scripts/check-background-tests.mjs`、`node scripts/check-desktop-dev.mjs` 和 `pnpm --filter @nomi/desktop smoke`。冒烟日志出现 `nomi:sync` 未注册，测试在窗口创建期间运行，同步注册在该步骤之后。本轮未验证云同步。
- 隐藏窗口运行 `node scripts/check-notes-navigation.mjs` 与 `node scripts/check-settings.mjs` 通过。覆盖 480px 启动、文稿和画布在 480、600、720、721px 的实际布局、手动覆盖、保存栏宽、悬停和设置返回。[截图](../../generated/verification/20261230-window/)使用合成文稿。另用构建后的 Web 页面核对 480、600、601、720、721px 的抽屉与侧栏。工作台运行 `node docs/design-docs/typography/sync.mjs` 和 `--check`，核对同文预览。
- 已确认开发版正常退出并在后台重启，核对进程与启动记录。未操作正式版。原生验证平台为 macOS。
