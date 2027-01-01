# 供应链安全

这份文档记录仓库当前采用的供应链安全做法，以及后续重新接入自动化扫描时的要求。

## 默认控制项

- 所有 GitHub Actions 都固定到不可变的 commit SHA，而不是漂移的版本标签。
- 当前自动化发布覆盖[个人服务主分支](DEPLOYMENT.md#主分支自动上线)、桌面签名 / 公证 DMG（见 `DESKTOP_RELEASE.md`）和[签名分享网页包](DEPLOYMENT.md#分享网页自动更新)。旧家庭服务自动发布已退役。
- 通用 release、SBOM、provenance、Dependency Review 和 OSV 扫描暂不保留占位 workflow；重新接入时必须绑定真实构建产物、依赖清单和明确失败策略。

## 桌面依赖与来源

- Node / pnpm 版本和 pnpm lockfile 纳入版本管理；`pnpm install --frozen-lockfile` 安装迁入的精确依赖。
- 桌面不再分发 Codex CLI。Sparkle 2.10.1 固定官方 SHA-256，随 App 携带许可；发布文件 Ed25519 签名并经 Apple 公证。
- 迁入的 AIFi 代码及修改保留 AGPL-3.0-only；根目录 `NOTICE` 与 `LICENSE.aifi` 明确范围，既有 MIT Nomi 代码不混标。
- 不复制源仓库二进制、node_modules、账号凭据或个人数据；桌面构建在本仓库重新生成。

桌面和 Web 的 PNG 压缩使用精确锁定的 `upng-js@2.1.0` 和 `@jsquash/oxipng@2.3.0`。后者的单线程 WASM 随本地图片 Worker 打包。前者通过 [pnpm 补丁](../patches/upng-js@2.1.0.patch)直接引用包内的 pako 依赖，避免生产打包后在 Worker 里访问不存在的 window。升级时用生产构建复核静态 PNG 的两档输出与透明度。

## 当前对应关系

- `scripts/check-action-pinning.sh`：如果 workflow 里出现浮动 tag 而不是 SHA，直接让 CI 失败。
- `.github/workflows/ci.yml`：在 PR 和 main push 上运行仓库基础检查。
- `ci.yml` 的独立部署任务只下载同次运行的二进制制品。部署环境限定主分支，固定 SSH 主机公钥，专用账号只允许执行主机预装的接收程序。构建和测试任务没有生产凭据。

## 限制和前提

- Dependency Review 在 public repo 可以直接使用；private repo 通常需要 GitHub Advanced Security 或对应的代码安全能力。
- OSV、SBOM 和 provenance 的效果依赖仓库里存在可识别的依赖清单、lockfile 和真实构建产物。
- OpenSSF Scorecard 默认不启用，因为仓库还没有完整的分支保护、release 历史和 SAST 姿态可以评分；等仓库规则配置完成后再按需加回。

## 项目落地后建议继续做的事

- 锁定并提交项目真实依赖的 lockfile。
- 让构建过程尽量可重复、可验证。
- 为 server 镜像发布补 SBOM 和 provenance，并在部署前校验。
- 需要 PR 依赖门禁时，再恢复 Dependency Review / OSV workflow。
- 如果条件允许，在部署链路里增加对 provenance 的校验。
- 把 attestation 校验继续下沉到部署平台或准入层。

## 本机 MCP 依赖

本机适配器使用精确固定的 `@modelcontextprotocol/sdk@1.32.2` 与 `zod@4.6.7`，锁文件同轮更新。SDK 仅进入独立 Node stdio bundle，桌面 host 共用严格工具 schema；不新增远程服务或运行时下载。
