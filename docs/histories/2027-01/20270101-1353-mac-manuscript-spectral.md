## 2027-01-01 13:53 | macOS 文稿西文与 Duo 统一为 Spectral

用户确认同稿对照后，要求 macOS 文稿标题、各级小标题和正文使用 Spectral，其他界面保留 DM Sans。

- 在 `packages/ui/src/styles.css` 和 `typography.css` 中只切换 macOS 工作台的文稿字体。复用本地 Spectral 常规、粗体、斜体和粗斜体，四种字形均保留 88% / 20% 的上升和下降度量。中文沿用苹方。文稿标题 28/32 px，正文 15/24 px，原生正文光标 16 px。品牌、侧栏、顶栏和其他界面沿用 DM Sans。独立只读分享页、Web 工作台、其他桌面平台与 iOS 的样式未改。
- [排版工作台](../../design-docs/typography/index.html#metrics)更新双端阅读、标题和字体度量，保留原基线实验和画板草稿。同步 DESIGN、UIUX 参考、桌面设计及[共享排版表](../../generated/manuscript-metrics.md)。[新旧字形](../../generated/verification/20270101-mac-spectral/mac.png)逐行按红通道低于 150 的像素核对。2 倍屏中文上、下留白仍为 4.5 / 5.5，英文从 6 / 3.5 变为 5.5 / 3.5，混排仍为 4.5 / 3.5。复核既有 Duo WebKit 与原生样稿，当前三行读数一致。
- 加强 `scripts/check-notes-enter-format.mjs` 和 `scripts/check-notes-navigation.mjs` 的字体断言。两项隐藏窗口回归均通过，覆盖标题、H1 至 H6、正文、四种字形、光标、换行、保存重开、导航和设置。[隔离文稿截图](../../generated/verification/20270101-mac-spectral/manuscript.png)使用合成内容，Chromium 实际字形检查确认字标为 DM Sans，标题和 H1 为 Spectral Bold 搭配苹方，正文与斜体分别为 Spectral Regular 和 Italic。
- Duo 模拟器通过 15 项 ManuscriptTypographyTests 及 testHanBaselineAcrossDuoViewports。未修改 iOS 产品，未安装真机。工作台已核对五组度量、窄窗深色、双端标题与正文、侧栏和操作界面。运行 `pnpm typography`、工作台同步及 `--check`（100 份源文件，3211 组）、`pnpm check`、`pnpm build` 和 `node scripts/check-desktop-dev.mjs` 均通过。按完整包路径和开发版标识正常退出并后台重启 Nomi(Dev)，已回查新进程和启动时间。
- 提交前单独导出本次变更并重新生成排版索引（97 份源文件，3097 组），排除工作区中其他任务的改动。隔离回归发现窗口缩至 390 px 时，测试可能在侧栏收起前就测量行距。改为等待侧栏收起再测量，原行距断言保持不变。导航回归从窄窗恢复宽窗后也等待侧栏按钮出现再点击。
