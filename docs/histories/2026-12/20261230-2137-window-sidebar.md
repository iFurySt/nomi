# 2026-12-30 21:37 · 桌面窄窗自动收起左侧栏

- 用户希望主窗口最小宽度与本机 ChatGPT 一致，缩到 720px 时收起文稿和画布的侧栏，拉宽后恢复。
- 核对 macOS ChatGPT 26.1218.102019 的主窗口尺寸和布局分支，并在隔离环境验证其断点。先在[排版工作台](../../design-docs/typography/index.html#sidebar)用同一篇文稿对照 760px 旧下限与 480px 新下限，保留调整前样稿和本地试调。
- `apps/desktop/src/main.ts` 将主窗口最小尺寸改为 480 × 600px，桌面冒烟测试检查实际下限。`packages/ui/src/components/Shell.tsx` 用媒体查询区分临时收起和手动偏好。首次窄窗或缩至 ≤ 720px 自动收起，超过 720px 仅恢复自动收起的栏。手动展开在本次窄窗内有效，手动收起仍会保存。
- `useSidebarPeek.ts`、`styles.css`、`desktop-metrics.css`、`writing.css` 和 `note-chat.css` 将桌面侧栏与 Web 窄屏抽屉分开。480px 仍能悬停看文稿树和账号，正文不移动。同步桌面、设计、UIUX 说明、工作台快照与功能记录。
- 通过 `pnpm check`、`pnpm build`、`node scripts/check-background-tests.mjs`、`node scripts/check-desktop-dev.mjs` 和 `pnpm --filter @nomi/desktop smoke`。冒烟日志出现 `nomi:sync` 未注册，测试在窗口创建期间运行，同步注册在该步骤之后。下文记录后续排查和修复。
- 隐藏窗口运行 `node scripts/check-notes-navigation.mjs` 与 `node scripts/check-settings.mjs` 通过。覆盖 480px 启动、文稿和画布在 480、600、720、721px 的实际布局、手动覆盖、保存栏宽、悬停和设置返回。[截图](../../generated/verification/20261230-window/)使用合成文稿。另用构建后的 Web 页面核对 480、600、601、720、721px 的抽屉与侧栏。工作台运行 `node docs/design-docs/typography/sync.mjs` 和 `--check`，核对同文预览。
- 已确认开发版正常退出并在后台重启，核对进程与启动记录。未操作正式版。原生验证平台为 macOS。

## 追加排查 · 桌面同步启动

用户要求确认接口注册提示是否影响正常同步，通过验证后提交推送。

- 冒烟测试原先在窗口创建期间结束，主进程还没注册同步接口。正常启动也有相同的短暂空档。界面状态会轮询重试，启动时主动发起的操作可能直接失败。
- `apps/desktop/src/cloud-sync.ts` 与 `main.ts` 分开注册接口和启动工作线程。窗口加载前注册，已验证来源的请求等待初始化结束。保留文稿加载、自动化桥接和后台同步的先后顺序，配置异常时仍结束等待并报告失败。冒烟测试改在服务启动后执行并检查新资料库状态。
- 更新 `scripts/fixtures/sync-test-desktop.mjs` 与 `scripts/check-input-sync.mjs`。多设备用例先发出一次不带重试的状态请求，再延迟 750ms 启动服务。隔离检查还覆盖了来源拒绝、启动失败和提前到达的操作。
- 修复前隔离冒烟出现 6 次同步接口未注册，修复后为 0。通过 `node scripts/check-sync-package.mjs --desktop`，使用本机临时 PostgreSQL、同步服务和三个隔离 Electron 客户端，覆盖自动连接、离线合并、冲突解决、重启恢复、丢失响应与设备撤销。未连接生产资料库。
- 通过类型检查、构建、开发版身份检查、冒烟和基础 CI。全量单测首次并行运行有 11 项超时，保持原超时限制改用 `pnpm test --maxWorkers=3`，102 个文件、792 项全部通过。确认开发版正常保存退出并在后台重启。
