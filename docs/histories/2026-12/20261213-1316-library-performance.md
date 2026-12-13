## 2026-12-13 13:16 · 缩短桌面资料库首屏并减少重复读写

### 执行环境

Codex · GPT-6 · macOS arm64 · Electron

### 用户需求

升级后文稿骨架停留较久。连同图片一起排查桌面应用启动、文稿编辑和同步中的性能问题。

### 改动及动机

- `packages/host/src/document-store.ts` 将恢复日志和本机快照加正文增量的首读与完整文件包核对分开。前者只负责显示，立即可按摘要读本机图片。监听从核对前开始，轮询与同步共用最近已核对版本，正文保存不延长核对期限。
- `apps/desktop/src/{main,document-ipc,cloud-sync}.ts`、`packages/platform/src/canvas.ts` 和 `packages/ui/src/canvas/useCanvasDocument.ts` 优先安排首读，随后核对。外部修改、校验失败和保存竞争沿用原有冲突处理。首屏投影不触发同步。
- `packages/host/src/{nomi-package,package-transaction}.ts` 以 12 为上限分批读正文，同路径复用。保留文本和清单复核、摘要与最终指纹校验。按父级索引子项，保存时复用当次核对的文件树，仅移动路径有变化的包及后代。
- `App.tsx`、`Notes.tsx`、`NotesLibrary.tsx` 减少串行模块加载、侧栏数组复制和重复构造文稿行。嵌入画布只在导出时加载离线阅读器和字体。样式跟踪发现滚动时刻度替换触发 HTML 根节点样式失效，`WritingOutline.tsx` 复用 12 个刻度并二分定位，`EmbeddedCanvasBlock.tsx` 及样式按弹窗状态切换原生拖动区域。
- 补充文件包契约、桌面验证入口、[性能数据与限制](../../design-docs/notes-performance.md)和[执行计划](../../exec-plans/completed/20261213-library-performance.md)。

### 验证与边界

- 通过类型检查、构建、557 项单测。文稿目录专项人工阻塞核对后仍能看到侧栏与标题，通过迁移、外部更改、冲突、备份、重开和目录迁移。一次并行验收中 Finder 改名的固定等待过早，改成等待实际标题后通过。图片与嵌入画布专项通过。
- 仅用隔离合成库测量。真实桌面 IPC 读取两张约 1.2 MB 合成 JPEG，暂停整库核对后重复 5 次均正常显示，未见可见占位帧。构建后的渲染页面独立重开 3 次，未提前加载导出代码，动态加载后成功生成 ZIP。
- 开发版退出前确认已保存，正常重启并核对文稿页和保存状态。未操作正式库、线上账号或发布渠道。跨设备网络耗时不在本轮数据内。
