# 个人同步活跃设备自动续期

用户希望经常使用 Nomi 的 macOS 和 iOS 设备持续保持登录。原有会话在签发 30 天后失效，两端都没有根据日常使用延长有效期。登录页打开前的网络超时是独立问题，本轮未更改代理设置。

## 实现

- `apps/sync-server/internal/syncserver/auth.go` 和 `browser_login.go` 统一密码、原生身份及桌面网页登录的设备会话签发，网页领取仍在原有事务中完成。
- 鉴权通过且距上次签发或续期满 24 小时时，按数据库时钟把该会话续至 30 天后。比较原截止时间，避免并发覆盖。更新未命中时重新鉴权，区分其他请求已续期与过期或撤销。
- macOS 和 iOS 原有同步轮询即可续期，无需新令牌、额外请求、客户端更新或数据库迁移。没有改动客户端或安装真机。详见[运行说明](../../design-docs/cloud-sync-runtime.md#设备会话续期)与[部署说明](../../DEPLOYMENT.md#身份与数据)。

## 验证

- `./scripts/test-sync-server.sh` 和服务端 `go vet ./...` 通过。隔离 PostgreSQL 18 覆盖桌面浏览器和原生身份登录后的空增量拉取、重复续期、短间隔不写入、并发、跨设备隔离、撤销和过期拒绝。
- `node scripts/check-sync-package.mjs` 与 `node scripts/check-sync-package.mjs --desktop` 通过，包含登录、撤销、重登、文稿与附件往返。
- 用 `NOMI_SYNC_ONLY=1` 的 `--mobile` 联测脚本临时副本，在其一次性测试库内将新会话缩短至 5 分钟并统计延长至 29 天以上的更新。Electron、Duo 模拟器及辅助客户端均恰好续期一次。XCTest 通过 1 项，无失败或跳过，跨端往返和退出通过。
- 以上均为隔离验证，未发布生产服务，未操作真实凭据。
