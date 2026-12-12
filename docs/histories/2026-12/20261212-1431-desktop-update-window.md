## 2026-12-12 | macOS 检查更新与自动重启

用户希望菜单直接显示检查结果和安装选择，下载进度与侧栏一致，自动更新在文稿保存后静默重启。

- 在 `apps/desktop/native/update-window.mm` 和 `update-driver.mm` 增加 AppKit 检查、版本选择、下载与结果提示。用户可取消、跳过或稍后提醒。原生勾选与通用设置共用自动安装偏好。
- `apps/desktop/src/updates.ts` 通过 preload 通知侧栏刷新。手动安装只确认一次，后台安装等待所有窗口结束组字、完成保存，再通过 Sparkle 重启。保存失败暂停并保留重试，后台检测不会请求 Dock 跳动。
- `apps/desktop/src/main.ts` 对齐应用菜单，补齐设置与退出登录，保留系统角色。文稿保存检查见 `packages/ui/src/canvas/useCanvasDocument.ts`。
- 类型、构建、491 项源码单测、原生 driver、更新 host、侧栏 UI、窗口输入与桌面 smoke 通过。默认测试命令额外收集旧版验收副本，按源码排除产物目录后通过。使用隔离的 Electron 测试包和 0.4.11 已签名清单验证从 0.4.10 发现新版，核对了原生窗口、字节进度与无更新提示。开发版已确认保存并重启，核对了菜单及通用设置。未执行真实跨版本替换或真实账号退出。
