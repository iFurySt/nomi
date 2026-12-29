# Mac 与 iOS 的 HEIC 原件

- [x] 确认 Chromium 无 HEIC 解码，iOS 已有 WKWebView 解码与原件读取，照片选择器请求兼容版本。
- [x] Mac 用受限的主窗口 IPC 和异步 ImageIO 生成内存预览。复用附件校验与缓存，原件、显示、PNG 复制分开。处理 HEIC、HEIF 和旧文件块，不扩展远程请求或为浏览器引入解码库。
- [x] iOS 相册请求当前表示，保留 HEIC 和旧附件路径。沿用图片交互。
- [x] 用真实 HEIC 核验显示、重开、下载、复制、损坏输入、MCP / CLI、Duo 模拟器和开发版安装。同步文档与 history。

[实现、验收与限制](../../histories/2026-12/20261229-2249-heic-preview.md)
