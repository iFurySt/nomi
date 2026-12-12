# Duo 文稿属性

用户希望在 Duo 中使用桌面端的文稿键值属性。

- 在「更多」添加第一项。已有属性在标题和正文之间显示，整行打开原生编辑面板，支持文本、单选、多选、改名、清空和删除。锁定文稿只读。正文开头的键值行先预览，确认后在同一次保存中移动到属性。只处理首个未共享且不带集合的 Markdown 块，不自动迁移。
- `apps/ios/Sources/ManuscriptProperties.swift` 对照 core 实现字段定义继承、子页独立值、已移除选项和移动后的快照。`Library.swift`、`CloudReplica.swift`、`MobileCloud.swift` 复用现有包和同步事务，保留其他元数据。未知字段类型阻止覆盖属性，正文仍可独立保存。
- `NomiMobileApp.swift`、`PropertyEditor.swift`、`ManuscriptEditor.swift` 和 `ManuscriptPreview.swift` 接入原生菜单与面板。`Reader/propertyRows.jsx`、同名 CSS 和 `reader.jsx` 负责标题下的属性行，属性点击与正文焦点分开。补充中英文、本机说明和 UIUX 规范。

## 验证

- Duo 模拟器折叠正向、左横、右横和展开正向、倒置、左横、右横，每种姿态分别运行 `ManuscriptPropertyTests` 的四项测试，覆盖字段读写、转换、继承、移动、云库冲突、属性行布局与锁定。折叠和展开正向通过 `PropertyTests` 实际新增文本属性、修改并重开。第一次测试点击已有文字时光标落在开头，改为明确点到输入框末尾再追加，复测通过。
- 内屏回归通过 64 项单测和属性 UI 测试，内屏跳过的折叠工具栏旋转测试已切回外屏补跑通过。
- 通过 `NOMI_SYNC_ONLY=1 node scripts/check-sync-package.mjs --mobile`。在隔离 Electron、PostgreSQL、同步服务和 Duo 模拟器间，`scripts/fixtures/sync-mobile.ts` 与 `CloudRoundTripTests.swift` 核对桌面字段、手机修改单选、子文稿独立多选值、正文回传、冲突及删除。
- 开发版安装至配对 Duo。展开倒置真机的隔离文稿在清单前显示四行属性，选择第三个多选标签并保存，重新启动后核对标签和清单，随后恢复日常资料库。其余六种姿态仅在模拟器验证。[实机属性区域](../../generated/verification/mobile-documents/duo-note-properties.png)
