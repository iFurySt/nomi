# 个人文稿同步服务部署

2026-11-15：当前后端为 `apps/sync-server`，使用 Go、PostgreSQL 和 disk 或 R2 原件存储。已在本机新数据库与隔离容器验证，并部署至 amoylab 的独立服务。桌面和移动端使用同一套 v1 API，默认本地使用。

旧家庭服务的 [amoylab 部署档案](references/legacy-family-deployment.md) 仅供追溯。旧 `server-v*` 自动部署工作流已移除，不得用旧 tag / database / volume 发布新同步服务；新服务使用下述独立制品和部署目标。本轮仅切换该域名的入口，旧服务进程、数据库和数据保留。

## 本地私有部署

从仓库根目录执行，使用 Docker Compose。配置见 [compose.yml](../infra/sync/compose.yml)，服务、数据库和两个持久卷独立；数据库不暴露宿主端口，API 仅绑定 loopback。服务器以非 root、只读根文件系统运行，原件卷可写。

从 [环境模板](../infra/sync/templates/.env.example) 创建权限 `0600` 的私有环境文件，放在已忽略的 `infra/sync/local/` 或仓库外。最小配置如下。

```dotenv
NOMI_SYNC_DB_PASSWORD=<CSPRNG 生成的十六进制密码>
NOMI_SYNC_PORT=8089
```

密码限用十六进制，避免连接 URL 转义歧义；不要提交文件或输出内容。以下 `$SYNC_ENV` 指向该文件，项目名固定为个人同步，不复用旧家庭项目。

```sh
docker compose --env-file "$SYNC_ENV" -f infra/sync/compose.yml build sync
docker compose --env-file "$SYNC_ENV" -f infra/sync/compose.yml up -d --wait postgres
docker compose --env-file "$SYNC_ENV" -f infra/sync/compose.yml run --rm -T sync migrate
python3 -c 'import getpass; print(getpass.getpass("Private account password: "))' | docker compose --env-file "$SYNC_ENV" -f infra/sync/compose.yml run --rm -T sync create-user --email you@example.com --password-stdin
docker compose --env-file "$SYNC_ENV" -f infra/sync/compose.yml up -d sync
curl --fail http://127.0.0.1:8089/health
```

`serve` 不自动迁移，启动时校验 schema / migration checksum。本地升级遇到不兼容的数据库变更时先备份、停写，再显式迁移、启动及检查 health / synthetic 往返。容器重建不删除持久卷，日常停机不使用 `down -v`。

远程使用须配置 HTTPS reverse proxy，客户端只对 loopback 放行 HTTP。上线大库同步时先升级代理及服务端，执行迁移 006 回填已有资料库的字节数，再分发支持分页的客户端。Compose 可用 `NOMI_SYNC_LIBRARY_BUDGET_MIB` 调整每库有效正文与元数据预算，默认 32 MiB。更大的服务端预算仍受客户端本地文档格式约束。代理须允许 48 MiB 原子提交和 20 MiB 单原件，超时至少覆盖服务端 60 秒；关闭鉴权响应缓存。后端不信任 forwarded IP，登录限流当前按直接 peer 计算：单代理后的用户共享限额，私有小规模试用可接受，公开运营前需单独设计可信代理与账号级限流。

## 身份与数据

运维用 `create-user` 创建密码账号。已配置的 Google / Apple 登录对首次使用的已验证邮箱自动开户；密码找回尚未开放。密码 bcrypt；服务端只保存设备令牌的哈希，用户从左下角 Log out 退出本机；单设备撤销 API 保留，当前不提供设备管理 UI。桌面凭据由 safeStorage 加密；不开同步无需登录。不要复用 ChatGPT token。

设备会话使用[滚动续期](design-docs/cloud-sync-runtime.md#设备会话续期)。服务端升级后，已有的有效会话会在后续请求中按同一规则续期，无需迁移数据库或更新 macOS、iOS 客户端。已经失效的会话需要重新登录。回退到旧版服务后不再续期，已写入的截止时间仍有效。

PostgreSQL 保存正文 / DSL / 画布、版本、权限、引用和收据。原件默认保存在 `objects` 卷，也可显式选择私有 Cloudflare R2。两者均需独立的异机加密备份。

## 文稿只读分享

升级至支持[只读链接](design-docs/readonly-share.md)的版本时，先验证生产 R2 能列举并保留桶配置，完成配对备份，停写后显式执行迁移 008、009，再启动服务。HTTPS 代理转发网站的 `/s/` 到阅读页，官网优先提供已验证的静态资源，`/api/` 前缀继续承载 `/api/share/` 数据及 `/api/v1/spaces/{space}/shares/{note}` 管理路径。保留 Authorization 请求头，禁止记录其内容，关闭缓存，不开放原件桶。不支持该功能的旧服务会使桌面显示暂不可用。

用 `pnpm build` 或 `pnpm --filter @nomi/web build:reader` 生成访客脚本、样式、字体和 PDF worker，之后再构建 Go 程序。Dockerfile 多阶段构建自动执行阅读页构建。单独运行 Go 构建不会生成网页资源。官网从桌面正式版自动获取网页包。没有配置自动更新的私有实例仍使用服务内嵌版本。

单独用合成账号检查创建、访客读取、图片、交互、画布、附件、同步更新和撤销。无凭证读取正文必须失败。检查代理流量和图片解码负载。回退时可先在代理停用 `/s/` 和 `/api/share/`，恢复服务前核对是否仍应保留原授权。配套备份脚本排除 `sync_note_shares` 行，恢复后需手动重新分享。自行做全库恢复时先清空恢复库里的分享授权，防止旧链接重新生效。

### 分享网页自动更新

官网每两分钟检查一次 [GitHub 正式发布](DESKTOP_RELEASE.md#github-actions)。[更新程序](../infra/sync/templates/reader.py)在最近 20 条发布中选择版本号最高的公开 `desktop-vX.Y.Z`，忽略草稿、预发布、旧版本和最后一个没有网页包的 0.11.0。要求两份 DMG 已上传、网页包与签名符合 GitHub SHA-256、桌面公钥验签通过、包内版本一致。文件数量、大小、路径及必需入口校验后才原子切换 `/var/lib/nomi-reader/current`。下载、验签失败时保留旧版，下次检查重试。轮换桌面签名公钥需同步更新服务器验签公钥。

[站点代理](../infra/sync/templates/nginx.conf)只从该目录读取 `/s/dist/` 与 `/s/pdfjs/`，缺失时回到 Go 内嵌版本。HTML、入口包装脚本、图标、授权与 API 由原服务提供。这些接口或数据库发生变化仍需单独部署。主机不持有发布私钥，桌面发布工作流不持有服务器登录权限。

首次启用时，在 Ubuntu 安装发行版的 python3-cryptography。创建无登录权限的系统用户和同名组 `nomi-reader`，将脚本安装到 `/usr/local/lib/nomi-reader/reader.py`，将[服务](../infra/sync/templates/nomi-reader.service)和[定时器](../infra/sync/templates/nomi-reader.timer)安装到 `/etc/systemd/system`。合并站点代理配置并在 `nginx -t` 通过后重载。运行 `systemctl daemon-reload` 与 `systemctl enable --now nomi-reader.timer`。脚本和服务定义由 root 管理，运行用户只写专用状态目录。

- 本地验证用 `python3 -B infra/sync/templates/test_reader.py`。运行环境需要 cryptography。线上用 `systemctl list-timers nomi-reader.timer`、`journalctl -u nomi-reader.service` 和 `readlink /var/lib/nomi-reader/current` 核对。对比公开 JS、CSS 与签名包的文件摘要，检查 PDF 预览与匿名访问。
- 回退时停止定时器及更新服务，再将 current 软链原子换回已验证的历史目录。也可只移除 current 软链恢复内嵌版。修复并发布更高版本后再启动定时器，保留所需回退目录。
- 2027-01-01 在原服务 `f1e1c33` 上启用。先核对内嵌与静态版本一致，保留 `bootstrap`，再经已有 SSH 通道校验并切换到同一源码加框选修复的 `selection`。随后仅移除访客页右侧只读标签，切换到 `header`，保留 `selection` 作为回退。未改同步容器、数据库和已有分享授权。下一次包含新工作流的桌面正式发版会自动接替。

## Cloudflare R2 原件存储

开发和生产各用一个独立的私有 Standard 桶。先联调 `nomi-assets-dev`，不要开启公开域名或对原件设置自动过期。Wrangler 登录可用于管理桶。Go 服务使用 [R2 的 S3 凭据](https://developers.cloudflare.com/r2/api/tokens/)，授权范围限定为对应桶的 Object Read & Write。不要使用 Cloudflare 全局密钥、Wrangler OAuth 令牌或客户端凭据。

在仓库外、权限 0600 的环境文件中加入以下配置。Compose 通过上文的 `--env-file` 注入，原生 CLI 读取同名进程环境变量。禁止把真实值写入仓库、命令行参数、日志或聊天。

```dotenv
NOMI_SYNC_OBJECT_BACKEND=r2
NOMI_SYNC_R2_ACCOUNT_ID=<Cloudflare 账户 ID，32 位小写十六进制>
NOMI_SYNC_R2_BUCKET=nomi-assets-dev
NOMI_SYNC_R2_ACCESS_KEY_ID=<桶级 S3 Access Key ID>
NOMI_SYNC_R2_SECRET_ACCESS_KEY=<对应的 Secret Access Key>
```

只支持标准账户端点和 `auto` 区域。服务、`export-objects`、`import-objects`、`verify` 共用后端选择。未设置或设置为 `disk` 时需要 `NOMI_SYNC_OBJECT_DIR`；选择 `r2` 时启动检查列举权限，失败直接报错。启动检查不验证写入和删除权限，`/health` 只检查数据库。

独立验证真实开发桶时，将上面的开发配置导出到当前子进程环境，再从仓库根目录运行以下命令。此测试使用随机空间上传合成原件、重复写入、读取校验并清除该空间。普通测试不会主动访问真实桶。

```sh
(cd apps/sync-server && NOMI_SYNC_TEST_R2=nomi-assets-dev go test -count=1 -run '^TestR2LiveDev$' -v ./internal/syncserver)
```

首版经 Go 代理，R2 上传前和下载后均在临时文件中校验 SHA-256。每个在途原件最多 20 MiB，重复上传核验可能同时暂存两份。容器 `/tmp` 使用 tmpfs，需按并发监控内存。HEAD 和 Range 仍会从 R2 取回完整对象。现有备份会读出全部已发布原件。

**已有资料库不能直接切换到空桶。** 停写并完成配对备份后，在独立空库和空桶演练恢复。仅迁移原件时，使用新版本 `import-objects` 读取备份中解压后的 `objects.tar.gz`，在保持停写期间用当前数据库和目标桶运行 `verify`，核对原件数、字节数及空间数后才切换。回退时须补齐切换后新增的原件并处理注销。详细步骤见[迁移计划](exec-plans/active/20261212-nomi-cloud-storage.md)。

## 同步诊断报告

上线前先按升级流程备份、停写并执行迁移 007。新服务提供已登录的 `POST /v1/diagnostics`，旧服务不支持上报。客户端仍可导出。请求体上限 64 KiB，拒绝额外字段和未知事件。每账号每进程一分钟最多 5 次请求，数据库限制滚动 24 小时最多 20 份。服务端生成 80 位随机编号。报告只在提交后 14 天内可查询，启动及每日维护删除过期记录，注销账号时级联删除。配对备份仅保留诊断表结构。

排查时先确认用户给出的编号与目标服务。获得相应运维权限后，从仓库根目录运行以下命令。只读取指定报告，编号不能直接从公网换取报告。不要把输出写入仓库或转发原始状态文件。

```sh
# 官方个人同步服务，使用现有 SSH 和 Compose 权限
./scripts/read-sync-diagnostic.sh --amoylab "$REPORT_ID"
# 本机测试服务，使用 NOMI_SYNC_DATABASE_URL 和可选 NOMI_SYNC_BINARY
./scripts/read-sync-diagnostic.sh --local "$REPORT_ID"
```

按 `events[].at`（Unix 毫秒）查看快照和增量拉取、应用、基线保存、重试和复核。先对照 `cursor` 与 `remoteCursor`，检查 `binding.new`、`pull.reset`、`state.failed`、`editor.busy`。单项 `items[].reason=no-base` 表示双方有记录且该项缺少共同基线，不能单凭这一项推断基线曾经丢失。`base` 和 `remote` 是实体版本，`note` 只在当前报告内有效。旧事件可能已轮换，诊断写入失败不阻止保存。客户端报告不能作为自动选边的依据。

## 配对备份

脚本 [backup-sync-server.sh](../scripts/backup-sync-server.sh) 支持原生 CLI 或显式容器 ID；从不猜测生产目标。需要 Python 3.8+、gzip 与匹配 PostgreSQL 主版本的 dump / restore 工具（容器模式使用数据库容器自带工具）。

```sh
export NOMI_SYNC_PG_CONTAINER="$(docker compose --env-file "$SYNC_ENV" -f infra/sync/compose.yml ps -q postgres)"
export NOMI_SYNC_SERVICE_CONTAINER="$(docker compose --env-file "$SYNC_ENV" -f infra/sync/compose.yml ps -q sync)"
./scripts/backup-sync-server.sh /private/backups/nomi-sync-NEW_TIMESTAMP
```

先取得一致性的 `database.dump`，再导出全部 ready 原件并逐个校验摘要；当前原件不可变且物理 GC 关闭，因此并发新增只会多带原件，不会遗漏 dump 引用。只有两份文件完成后才生成 SHA-256 `COMPLETE.json`。没有完成标记的目录不是有效备份；目录已有时脚本拒绝覆盖。

建议每天备份并复制到异机加密存储；备份文件包含私密正文与账号哈希，不上传公开制品。备份调度 / 异机目的地由部署环境配置，本仓库不自动创建定时任务。版本历史保留规则不等于灾备保留策略。

## 隔离恢复与回退

[restore-sync-server.sh](../scripts/restore-sync-server.sh) 要求**新的空数据库和空原件目录或专用空桶**。先检查备份完整标记与两个归档摘要，任何已有表 / 原件都拒绝覆盖；恢复后校验 schema、全部文稿引用和原件哈希。失败时保留隔离目标用于诊断，不自动删除用户数据。

原生恢复设置 `NOMI_SYNC_BINARY`、`NOMI_SYNC_DATABASE_URL` 和目标存储配置。Docker 恢复设置目标 `NOMI_SYNC_PG_CONTAINER` 和 `NOMI_SYNC_SERVICE_CONTAINER`。另一个 Compose 项目会隔离磁盘卷，**不会自动隔离 R2 桶**。先启动新 Postgres，再用独立恢复环境文件启动临时维护容器，**不要运行 migrate 或 serve**。例如：

```sh
# 新项目、新端口、新卷；使用独立恢复环境文件。
docker compose --env-file "$RESTORE_ENV" -f infra/sync/compose.yml -p nomi-sync-restore up -d --wait postgres
docker compose --env-file "$RESTORE_ENV" -f infra/sync/compose.yml -p nomi-sync-restore run -d --no-deps --name nomi-sync-recovery --entrypoint sh sync -c 'sleep 86400'
export NOMI_SYNC_PG_CONTAINER="$(docker compose --env-file "$RESTORE_ENV" -f infra/sync/compose.yml -p nomi-sync-restore ps -q postgres)"
export NOMI_SYNC_SERVICE_CONTAINER=nomi-sync-recovery
./scripts/restore-sync-server.sh /private/backups/nomi-sync-COMPLETE_TIMESTAMP
# 验证通过后移除临时维护容器，再启动新项目 sync 进行独立客户端验收。
docker rm -f nomi-sync-recovery
docker compose --env-file "$RESTORE_ENV" -f infra/sync/compose.yml -p nomi-sync-restore up -d sync
```

不提供破坏性 down migration。升级回退使用旧制品和**升级前配对备份**在新目标恢复，验收后显式切换服务地址。恢复的服务保留原 space / entity / receipt 身份；恢复后已有客户端仍需按其基线对账，旧版本竞争保留双方。回退窗口之后的云端写入不会凭空出现在旧备份里，应保留原数据库 / 原件和客户端待同步版本供恢复。

## 维护与观测

- `nomi-sync maintain` 默认 dry-run，`--apply` 执行历史 / 日志清理；服务启动与每 24 小时也执行。保留并集规则见 [设计](design-docs/cloud-sync.md)。物理对象 GC 关闭。
- `nomi-sync verify` 输出原件数、总字节和空间数，逐个校验原件与图；适合恢复后 / 定期离线演练，成本随数据量增加。
- HTTP 日志只记录操作类别、方法、状态码和耗时；按 409 / 401 / 429 / 5xx 汇总冲突 / 会话 / 限流 / 错误，不记录正文、账号、token、路径 ID。客户端设置显示待同步、错误、冲突数与最后成功时间。
- 持续监控 Postgres、对象卷容量、备份完成时间及 health；首版不接 Redis、公开 metrics 或告警平台。历史 30 天高频修改与永久收据 / tombstone 均可能增长，不把最近 50 条误当总量上限。

## 可重复验收

```sh
./scripts/test-sync-server.sh
node scripts/check-sync-package.mjs --backup
node scripts/check-sync-compose.mjs
# macOS，两套独立 Electron profile / 原生资料目录 / 设备会话
node scripts/check-sync-package.mjs --share --backup
node scripts/check-sync-package.mjs --desktop
```

均使用 synthetic 文稿与唯一临时项目，只清理自己创建的容器。产物位于忽略的 `.artifacts`。本机隔离验证不等于两个物理 Mac 或公网生产验收。

## 主分支自动上线

个人服务直接跟随 `main`。提交后推送到 GitHub 即可，无需另建发布分支、打标签或创建 Release。历史 `sync-v*` 只用于追溯。本地提交、PR 和其他分支不会触发上线。桌面正式版和 iOS 保持各自发布流程。

1. [CI](../.github/workflows/ci.yml) 验证仓库、同步协议、隔离数据库和恢复流程，构建带内嵌阅读页的 Linux 程序。每次推送均运行。部署任务只下载同次运行的程序，核对远端主分支仍指向当前提交，连续推送时跳过已被取代的旧提交。
2. [主机接收程序](../infra/sync/templates/deploy-main.sh) 串行校验运行序号、提交号、程序摘要。使用主机预置的非 root 运行镜像和 Compose 配置。只更新服务程序，保留数据库、原件后端、凭据及站点配置。基础镜像、主机脚本和部署模板变更须另行核对安装。
3. `preflight` 先检查存储连通、发布配置、迁移校验和及文稿兼容性。存在新增迁移时先运行并校验配对备份，再显式迁移并复查。线上迁移必须向后兼容，破坏性变更需分阶段完成。已有迁移被改写会阻止上线。预检不替代恢复时逐份核验原件的 `verify`。
4. 回环候选通过健康检查后临时接流，正式容器就绪且程序摘要一致后切回。若切换失败则恢复上一镜像和配置，已应用的迁移保留。若旧容器也不可用，保留可用候选并检查主机日志。日常回退用 `git revert` 后推送到主分支。失败可在 GitHub 重跑最新主分支的 CI。
5. 在 Actions 的 `deploy-sync` 查看实际提交及程序摘要。主机 `local/main-run` 保存已完成的运行序号与提交，`local/deploy.log` 仅用于私有排障。确认 `./compose ps`、公开健康检查、登录页和未授权接口拒绝。

### 首次安装或换机

- 基于下方生产目录启动已验证的个人服务。主机预置 `nomi-sync-runtime:local`，入口为非 root 的 `nomi-sync`。私有目录内的 `site` 软链指向实际 Nginx 配置，`nginx.conf` 与其一致。主机提供 `./compose` 和 `./daily-backup`，后者使用 [配对备份脚本](../scripts/backup-sync-server.sh) 并校验结果。现网的部署和备份锁共用 `backups/.daily.lock`。
- 由管理员安装接收程序到 `/usr/local/sbin/nomi-main-deploy`，归 root 所有、权限 0700。专用 `nomi-deploy` 用户不加入 Docker 组。管理员管理其公钥，使用 `restrict,command="/usr/bin/sudo -n /usr/local/sbin/nomi-main-deploy"`，sudo 仅授权该无参数命令。它只接收固定格式的运行序号、提交 SHA、SHA-256 与单个 gzip 程序，不接收远端命令或配置。
- GitHub 环境 `nomi-main` 只允许名为 `main` 的分支。环境 secrets 包括 `NOMI_DEPLOY_HOST`、专用 `NOMI_DEPLOY_KEY` 和经独立渠道确认的 `NOMI_DEPLOY_KNOWN_HOSTS`（主机别名 `nomi-main-host`）。禁止使用日常管理员密钥。重建工作流导致运行序号重置时需先核对最新线上提交和主机记录。

## 生产部署目录

使用 `main` 对应提交的构建，保留当前 PostgreSQL、原件后端和项目名。部署包不含本机配置。将 [Compose 生产覆盖文件](../infra/sync/templates/compose.yml) 叠加到 `infra/sync/compose.yml`，设置不可变的 `NOMI_SYNC_IMAGE`。个人服务和旧家庭服务使用独立目录与数据卷。

- [部署模板](../infra/sync/templates/) 中的域名为示例。复制到 `infra/sync/local/` 后替换，实际环境文件、渲染后的 Nginx 站点和主机运维笔记都放入这个已忽略目录，目录权限 0700。生产凭据保留在主机的持久 `local/`，与每版源码分开，不随归档传输。忽略规则无法保护已跟踪文件，不能往模板中写真实值。
- 网站从同一 HTTPS 入口将 `/api/` 转发到个人服务并移除前缀。修改站点前备份当前配置，执行 `nginx -t` 后平滑加载。保留登录、官网和只读分享入口。部署候选服务时先验证原件后端可访问、健康检查和未登录拒绝，等正式容器就绪后再撤下候选。
- 数据库变更前做配对备份。仅新增独立表且新旧程序均兼容时可在线迁移。其他情况按对应版本停写。运行维护、诊断、备份和恢复命令时要使用与服务启动时相同的环境文件与 Compose 组合。

公网重验使用私有文件（`server` 填完整 HTTPS API 根地址，包括官网的 `/api` 前缀，另填 `email` / `password`），仅接受 `@example.invalid` 专用账号，不读取已有文稿目录；每次创建独立 synthetic 云库，测试成功后撤销会话。失败时运维检查并撤销该测试账号的残留会话。

```sh
node scripts/check-sync-remote.mjs /private/synthetic-account.json .artifacts/sync-remote/NEW_RUN
```

## 当前网站登录部署（2026-11-15）

网页登录版本已部署，`current` 指向 `releases/browser-login-20261115-701ad76c`，镜像 `nomi-sync:browser-login-701ad76c`。这次使用范围仅含 sync-server / infra / 备份脚本的工作区源码快照（不是桌面发布），归档 SHA-256 为 `701ad76cd77c8b1fff2e1c20c2865547b434c08a14bef115f5c88713d6a12957`；release 内 `SOURCE.json` 逐文件记录摘要，原始归档位于部署根目录。Git 提交前不把该快照冒称 commit 制品。

显式应用 migration 003（短期网站登录请求），`/login` 通过 Nginx 精确路由到新服务；官网其余静态路由与 `/api/` 保留。先完成配对备份 `backups/before-browser-login-20261115`，再停写 / migrate / 健康检查；原入口及环境备份为 `nginx-before-browser-login-20261115.conf` / `env-before-browser-login-20261115`。数据库回退仍按新库恢复流程，不直接运行旧 binary 连接新 schema。

服务 healthy，原件 / 图校验通过。独立 synthetic 账号经公网 HTTPS 验证网站 CSRF 表单、S256 proof、单次领取、App Link 内容、错误 proof / 重放拒绝和会话撤销，没有真实文稿上传。可重复运行：

```sh
node scripts/check-browser-login-remote.mjs /private/synthetic-account.json
```

桌面 0.4.0 已于 2026-11-16 发布双架构签名公证 DMG，见 [发布验收](DESKTOP_RELEASE.md#040-发布验收)；周期异机备份的既有限制不变。

### 2026-11-22 移动账号

生产个人同步服务已在校验 PostgreSQL 与原件配对备份后执行迁移 004，并通过服务健康及对象完整性检查。迁移新增第三方身份关联和一次性登录请求表。移动端通过官网 `/api/auth/native/challenge`、`/api/auth/native/exchange` 和 `/api/v1/identities` 访问。Compose 的 `NOMI_GOOGLE_IOS_CLIENT_ID` 对应 Nomi 项目的公开 iOS 客户端 ID。Apple audience 使用原 App 的 Bundle ID。变更后的客户端 ID 需同步更新 iOS 回调 scheme。

### 桌面网页登录

官网 `/login` 通过桌面端短期登录请求提供密码、Google 和 Apple 登录。Google Web 客户端在 Nomi Google Cloud 项目中配置，环境变量为 `NOMI_GOOGLE_WEB_CLIENT_ID`、`NOMI_GOOGLE_WEB_CLIENT_SECRET`。Apple 使用 `NOMI_APPLE_WEB_SERVICE_ID=com.ifuryst.nomi.web`，主 App ID 为 `com.ifuryst.nomi`。官网注册的完整回调分别为 `https://nomi.ifuryst.com/api/auth/web/google` 和 `https://nomi.ifuryst.com/api/auth/web/apple`。Google 回调使用 GET，Apple 使用 POST。两者沿用关闭访问日志的 HTTPS API 代理。服务按已配置的供应商显示按钮。配置保存在主机受限环境文件，轮换后重建同步服务容器。

### 2026-11-22 第三方账号自动登录

个人同步服务已完成配对备份并发布邮箱自动匹配，沿用迁移 004。Google 和 Apple 的网页入口均已通过公网验证会请求邮箱权限。手机使用开发构建 9 或以上，初次授权即可按同一规则找回或创建账号。

### 文稿账号注销与公开支持页面

迁移 005 记录已注销空间的原件目录，数据库内容、账号、会话和身份映射在同一事务内删除。空间写锁与附件上传协调。原件删除中断后在服务启动和每日维护时重试。配对备份脚本跨数据库导出和原件导出持有共享 PostgreSQL advisory lock，注销事务取得相应的排他锁。生产备份须使用当前脚本。恢复旧备份前，应核对备份之后发生的账号注销，避免把已注销账号重新开放给客户端。

官网静态页源位于 `infra/sync/site/`。将其中的 `privacy/index.html` 和 `support/index.html` 发布到现有站点根目录的对应路径。账号注销操作只由 App 中经认证的本人确认后发起，公开支持页不收集文稿或密码。

### 2026-12-01 大资料库同步上线

个人同步服务已从 `b43e3f1` 升级到 `sync-v0.1.1`（`2eea3f2`）。升级前已生成 PostgreSQL / 原件配对备份并重新验证两个归档的 SHA-256。迁移 006 已执行，现存每个资料库的有效字节数均与逐条汇总一致。生产入口允许 48 MiB 请求，服务已通过原件和图完整性检查。独立测试账号经公网验证文稿、嵌套画布、共享块及附件往返，测试会话已撤销。上一版桌面 0.4.6 的同步客户端也已通过公网读取测试资料库。

### 2026-12-12 生产原件迁入私有 R2

个人同步服务从 `2eea3f2` 切换到 `c2d7cb0`，显式启用 `NOMI_SYNC_OBJECT_BACKEND=r2`。原 PostgreSQL 18 实例、数据库结构与客户端入口不变。生产环境文件包含桶级凭据，后续发布必须保留这些配置。禁止用默认磁盘配置覆盖生产环境。

- 先完成隔离恢复演练和一次异机加密备份。23:02（UTC+8）停写后另做配对备份并校验两份归档摘要。导入空桶耗时约 21 分钟，按数据库记录读回并校验原件与引用约 22 分钟。磁盘与 R2 的空间数、原件数和总字节数一致。
- 在仅监听回环地址的候选服务中，用临时账号的两个独立会话验证上传、重复写、下载、HEAD 与 Range。注销测试账号后，原会话失效，清理队列为空。23:46 恢复服务，确认公网健康检查与未登录拒绝，复查正式桶总数及字节数。
- 保留切换前的磁盘卷、旧配置和停写备份。磁盘卷不再接收线上写入，不能直接切回。回退前按[迁移计划](exec-plans/active/20261212-nomi-cloud-storage.md#迁移验证与回退)停写、补齐新原件、处理注销并重新校验。每日异机备份与告警仍待落实。

### 2026-12-25 同步诊断上线

个人同步服务已从 `c2d7cb0` 升级至 [sync-v0.1.2](https://github.com/iFurySt/nomi/tree/sync-v0.1.2)（`134dc29`）。升级前完成配对备份、两份归档摘要校验及原有迁移校验。停写后显式执行迁移 007，保留原 PostgreSQL 实例、私有 R2 和 HTTPS 入口。健康检查通过。

临时测试账号通过公网发送合成冲突报告，运维脚本按编号读回的内容一致。未登录提交被拒绝，登录后也无法从公网读取报告。两份独立文稿库的文稿、原件、共享块与嵌套画布往返通过。测试账号已注销，确认会话失效且测试编号无法查询。

### 2026-12-29 设备会话自动续期上线

个人同步服务从 `134dc29` 升级至 [sync-v0.1.3](https://github.com/iFurySt/nomi/tree/sync-v0.1.3)（`7b21c03`）。从上一版移植主分支 `756b322` 的会话补丁，未引入其他文稿格式变更。数据库结构不变，迁移校验通过，保留原 PostgreSQL 实例和 R2 配置。

Docker Hub 不可达。使用 Go 1.26.1 校验模块，从标签源码构建 Linux AMD64 静态程序，沿用上一版运行镜像和非 root 用户。传输前后及镜像内的二进制 SHA-256 一致。升级前用数据库快照的原件清单核对上次备份，复用 2,043 份内容和长度均相符的不可变原件，从 R2 补齐 54 份。完整配对备份的两个归档均已复核摘要。

先在本机回环端口检查候选服务，再停写切换。通过 HTTPS 测试升级前签发的两个独立会话和新登录会话。临近到期的令牌可正常读取，截止时间延长到 30 天后，重复请求不再延长，其他设备不受影响。撤销和过期均返回 401。已清理专用测试账号。健康检查只表示数据库可用，应另行验证对象存储和第三方身份服务的连通性。

**发布时的出站故障。** 宿主机原有两个 DNS 解析器超时。把通过测试的备用解析器排在首位并保留原有两项，新容器和主机均恢复解析。主机直连 R2、Google、Apple 仍超时。仅在备份和发布验收时用临时 TLS 转发连接原 R2 端点，未改桶或关闭证书校验。网络未恢复时，附件和第三方登录可能不可用。**再次重启同步服务前须确认 R2 可以列举**，否则服务会在启动检查阶段退出。现有运行进程可继续处理普通会话和文稿 API。

### 2027-01-01 全格式阅读上线

个人同步服务从 `f85f440` 升级至 `6d7fb12`（本地标签 `sync-v0.1.5`）。发布包使用上一线上服务的同步协议和当前共享 UI。配对备份验证 2158 个原件，独立启动检查通过。短暂暂停写入，迁移 009 为已有授权添加默认关闭的全格式标记。迁移命令使用了远程脚本的标准输入，后续步骤分段完成。恢复写入后在回环端口验证候选服务，Nginx 临时转发到候选容器，正式容器就绪并核对摘要后恢复原站点配置。以后通过 SSH 管道执行 Compose 命令时使用独立脚本或重定向标准输入。

公网临时账号通过访客、同步、撤销和重建验收，随后注销。随后将表格排版标记处理补丁发布为 `f1e1c33`（本地标签 `sync-v0.1.6`），无新迁移。两个版本均在本机交叉编译，核对上传归档、静态程序与运行中容器的程序摘要。回退可恢复上一镜像、发布目录和站点配置，保留兼容的 009 列。回退后已签发的全格式链接仅展示原范围，重新升级时仍按原授权生效。

### 2026-12-31 只读分享上线

个人同步服务由 `7b21c03` 升级到 `f85f440`（本地发布标签 `sync-v0.1.4`），使用上一生产版本加分享、代理和备份变更，保留既有 PostgreSQL 和私有 R2 配置。Linux AMD64 静态程序在本机构建，镜像沿用上一版非 root 运行环境。构建、传输及运行容器内的二进制摘要一致。

- 升级前按同一 PostgreSQL 快照生成数据库归档与原件清单。复用 2137 份摘要和长度一致的原件，从 R2 补齐 20 份，复核配对备份。现行备份脚本排除分享授权数据。
- 首次停写完成迁移 008。切换期间第一次健康探测未通过，自动回退到旧服务，保留兼容的迁移。另起仅监听回环端口的候选容器，验证就绪后由 Nginx 临时承接流量。主容器轮询通过后切回 8089 并停止候选容器。后续切换应等待应用就绪，涵盖容器启动期间的连接中断。
- 官网 `/s/#<短码>` 提供只读页，`/api/` 继续承载接口。公网临时账号通过桌面创建、图片读取、手机宽度刷新、撤销和重新分享。清理账号后会话返回 401，原件清理队列为空。首页、登录、隐私、支持和健康检查返回 200，无授权正文请求返回 404。桌面端只更新了开发构建。

### 微信公众号固定出口

2027-01-01 上线 `sync-v0.1.7`。公众号使用同一 `nomi-sync` 进程、设备会话、数据库与普通 API 路由。无独立发布端口或 systemd 单元。未配置渠道时同步仍可使用。

1. 先完成配对备份并显式执行迁移 010。将 [发布配置模板](../infra/sync/templates/publishing.example.json) 放到主机持久私有目录，填入授权的 Nomi 用户 ID、公众号 AppID、AppSecret 和已有封面素材 ID。目录限管理员，配置归容器服务用户（默认 UID 10001）所有、权限 0400。将主机出口 IP 加入该公众号的接口白名单。
2. 私有环境文件的 `NOMI_PUBLISHING_FILE` 指向该文件的绝对路径。启用时再叠加 [publishing.yml](../infra/sync/templates/publishing.yml)，它只读挂载该文件。原生运行时直接设置 `NOMI_PUBLISHING_CONFIG` 为可读文件路径。替换密钥文件后重新创建服务容器。
3. 从旧进程迁入时先暂停公众号入口并排空旧请求。保留旧文件名摘要作为 `note_key`，按原顺序从最早到最新导入 `publishing_attempts`，逐条核对尝试 ID、版本、重发关联、平台 ID 和状态。核对完成后才能开放新入口。
4. 检查已登录的渠道列表与历史，未登录 GET 和 POST 均应返回 401。经授权用单篇草稿验收，回读标题和正文。接口细节见[发布模块](../apps/sync-server/README.md#publishing)。切回旧版时保留新表，先关闭公众号入口，核对切换后的回执再恢复外发。数据库备份包含发布回执，凭据需另行安全备份。
