## [2026-12-25 13:50] 离线查看桌面同步复核依据

### 诉求与范围

无法直接访问另一台桌面设备时，需要判断版本比较为何出现，同时避免传送用户资料库。Codex 在 macOS 新增独立的离线排查工具。桌面应用、同步协议、冲突处理和服务端均保持不变，未启用遥测或上传。

### 实现与验证

- `scripts/nomi-sync-diagnostics.html` 读取所选的同步状态或历史复核副本，按白名单输出版本、共同基线、冲突类别和文稿关联。临时编号仅在摘要内有效。浏览器内容安全策略限制网络访问。
- `docs/design-docs/sync-conflict-review.md` 记录使用方法、敏感文件边界和单点快照的局限。
- `node scripts/check-sync-diagnostics.mjs` 使用隐藏 Electron 和合成数据验证缺基线、默认标题与空正文、历史副本、删除、结构冲突、无冲突、非法输入和敏感字段隔离。未操作系统剪贴板。该检查与 `node scripts/check-background-tests.mjs` 均通过。
