## 2026-12-12 | iOS 文稿集合与索引页

用户希望在 iOS 沿用桌面版的文稿集合。保留同一份正文和子文稿层级，整页与内嵌共用视图配置。

- 在 `ManuscriptCollection.swift`、`Library.swift`、`CloudReplica.swift` 接入文稿和块的集合配置。本机保存空 Markdown 块和顺序，云库比对版本并保留其他引用。遇到旧端写入的非空云端正文时优先显示文字。
- `Reader/collectionSection.jsx` 与桌面复用 core 的子文稿投影、筛选、排序和分组。`ManuscriptEditor`、`ManuscriptPreview`、`NomiMobileApp` 串联原生文稿菜单、编辑锁、属性面板与保存操作。`CollectionEditor` 管理命名视图，未配置的页尾偏好只在本机记录。
- 新增 `ManuscriptCollectionTests`、`CollectionTests`，扩展 `CloudRoundTripTests` 与 `scripts/fixtures/sync-mobile.ts`。同步移动端说明、UIUX 和文稿包格式。
- iOS 27.1 Duo 模拟器折叠外屏竖向、左横、右横和展开内屏正向、倒置、左横、右横均通过集合专项。三种布局检查文稿区域宽度、点击回传、只读和整页恢复。调整看板列宽后逐一查看七种姿态。展开内屏可见完整三列，窄栏可横向滑动。[示例](../../generated/verification/mobile-documents/duo-collection.png)
- 界面回归验证从菜单进入索引、创建状态、命名、保存重开及切回正文。独立模拟器样本验证手柄拖动后分组更新，保留两个标签与作者，再从表格点击单元格打开编辑面板。隔离的 Electron、同步服务和 Duo 验证桌面分组读取、插入集合并展开后同步回桌面、正文及原有附件保留。
- 本轮未操作正式资料库或生产服务，未部署真机。仅索引直接子文稿，不引入跨库查询和日历。
- 最终单测套件 72 项中执行 70 项，零失败。隔离同步和折叠外屏竖向工具栏旋转在对应环境单独通过。集合界面测试通过。集合测宽改为等待 WebKit 与宿主宽度一致再断言。另一次展开竖向的交互块宽度检查曾失败，原样单项复跑通过。
