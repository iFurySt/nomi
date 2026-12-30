## 2026-12-30 21:48 | 缩短桌面同步冲突应用等待

### 执行环境

Codex，GPT-6，macOS，Node 24，Electron。

### 用户诉求

同步复核点击 Apply 后长时间等待，排查原因。

### 原因和改动

- 应用要等待正在执行的同步。同步暂存原件时，根目录缓存事件导致前台轮询反复读取整库。监听器现在只跳过根目录按摘要命名的原件缓存文件，保留包内原件变化检测、原件读取和写入校验。
- 新原件按摘要去重，分批并行下载，每批最多三个。失败等待同批结束，不提交文稿或推进游标。重试复用已校验缓存。
- 待确认期间的拉取、应用与撤销基于复核时的完整云端快照查询连续增量。三方合并的共同基线保持独立。日志水位过期时读取完整快照，拒绝过期选择。
- 不变更界面、服务端协议、文稿格式或本机 MCP / CLI 权限。复核仍由桌面账号会话完成。

### 验证

- 合成样本复现三次缓存写入后读取 54 次包文件，修复后为 0 次。缓存损坏和包内原件损坏仍能发现。验证同批失败、重试、重开、云端并发修改、日志过期和撤销。
- `pnpm exec tsc --noEmit`、host 专项 9 文件 121 测试、`pnpm build`、`node scripts/check-desktop-dev.mjs`、`node scripts/check-sync-package.mjs --desktop` 通过。隔离 Electron 双端实际执行选择云端、应用、撤销、再次应用及回读。按完整路径核验开发版，正常退出后后台重启并确认新进程完成文稿核对。
- 正式版只读排查，未执行用户的冲突决策，也未在日常库测量修复后时延。

### 关键文件

- `packages/host/src/document-observer.ts`、`packages/host/src/sync-engine.ts`
- `packages/host/src/nomi-package.test.ts`、`packages/host/src/sync-engine.test.ts`
- [复核说明](../../design-docs/sync-conflict-review.md)、[同步运行说明](../../design-docs/cloud-sync-runtime.md)、[文件包格式](../../design-docs/nomi-package-format.md)、[执行计划](../../exec-plans/completed/20261230-sync-review-assets.md)
