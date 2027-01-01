## 2026-12-31 20:26 · 桌面文稿多渠道发布

Codex · GPT-6 · macOS / Electron

### 需求和取舍

参考 Ripple，为文稿增加 Substack、Blog、微信公众号的点击发布和按渠道重发。用户在[排版工作台](../../design-docs/typography/article-publishing.html)确认桌面方案。Ripple 从 Notion 页面调度，重发会改原任务并扫描待办页。Nomi 直接从已保存的当前文稿生成有界快照，每次尝试单独记录，不扫描其他文章。

### 实现

- `packages/core/src/publishing.ts`、`apps/desktop/src/publishing.ts` 和平台桥定义读取、配置、发送与重发。桌面主框架检查、用户激活和版本校验限制外发入口。MCP 和 CLI 不获得外发权限。
- `packages/host/src/publishing/` 保存本机配置、历史与重试快照，处理 Substack 网页草稿、GitHub SSH 推送及公众号草稿或提交。外部回执不确定时标记待核对。Blog 保留同篇文章路径，远端修改受保护。复用已锁定的 marked 版本。
- `packages/ui/src/pages/Notes.tsx` 与 `writing/ArticlePublishing.tsx` 提供正文右上角面板。记录包含时间、目标、版本、回执和脱敏错误。Web 和 Duo 无界面改动。同步[配置说明](../../design-docs/article-publishing.md)、设计、架构、安全边界和发布记录。

### 验证

- `pnpm check`、`pnpm build` 和 `node scripts/check-desktop-dev.mjs` 通过。仅开发版正常退出并在后台重启，回查进程和启动时间。
- 发布专项 8 项通过，使用模拟网络和隔离 Git 仓库。全量首轮有一项同步原件扫描次数检查失败，单项复跑和第二轮 `pnpm test` 均通过，共 105 文件、849 项。未改动该同步逻辑。
- `node scripts/check-publishing.mjs` 验证未配置、勾选、部分失败、只重发公众号和 480 px 窄窗重开。后台窗口规则检查通过。[实装截图](../../generated/verification/20261231-publishing/)已同步至工作台。运行 `node docs/design-docs/typography/sync.mjs` 并通过 `--check`。
- 未使用真实凭据、推送真实仓库或对外发文。Substack 网页接口、公众号账号权限和博客上线状态仍需在真实渠道核对。配置为主机本地明文，记录不跨设备。

### 22:29 · 公众号固定出口与真实草稿验证

用户希望复用 Ripple 的配置，并让公众号调用通过服务器固定出口，避免本机换网后反复修改白名单。仅在桌面开发版迁入三个渠道的配置，未修改 Ripple 和正式版。先前 Substack 已真实存草稿，公众号本机直连被 IP 白名单拒绝。按用户要求没有测试线上 Blog。

- 增加 `apps/sync-server/cmd/nomi-wechat` 和 `infra/sync/amoylab/` 下独立 systemd 单元与精确 Nginx 路由。校验个人服务的会话、指定账号和公众号，在受限目录先持久化尝试，再请求微信。保留回执与重试关联，不保存正文和图片。独立上线，未重启同步容器或迁移数据库。
- `packages/host/src/publishing/wechat.ts` 通过同步 worker 的私有调用发送和查历史。按尝试 ID 合并回执，网络中断后先查结果，明确失败才可重发。服务端配置逐项核对后，开发版本机公众号配置只保留 AppID。沿用原面板，补充登录、版本与白名单错误提示。更新渠道说明、部署、安全、架构和发布记录。
- `pnpm check`、`pnpm test`（105 文件、852 项）、`pnpm build`、桌面开发版身份检查、后台发布冒烟、后台窗口规则、排版工作台快照检查均通过。开发版正常退出后后台重启并回查。同步服务模块 `go test ./...`、公众号命令竞态测试与 vet 通过。隔离验证覆盖越权拒绝、图片、重复请求、发布重试、丢失回执与跨设备按原版本重发。
- 服务上线后未授权 POST 返回 401，个人服务健康检查返回 200。实际开发版会话首次试投收到微信 40164。用户核实白名单后沿原记录重发，成功创建一篇测试草稿，回读标题一致、正文非空，历史保留同版本先失败后成功的两条记录。真实测试未含正文插图，未调用公开发布接口。固定出口和服务端账号可用性是公众号渠道的运行依赖。
