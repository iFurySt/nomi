# Duo 直接删除带子文稿的文稿

用户希望在手机上删除含子文稿的文稿，并看懂操作提示。原本本地与同步路径都拒绝删除父文稿，同步路径还会拒绝已放入画布的文稿，通用报错标题「Manuscript library」没有说明操作失败的原因。

- `NomiMobileApp.swift` 的目录和更多菜单共用删除确认。显示文稿名、全部层级的子文稿总数、本机或同步范围。取消保留原位置。更新中英文提示及 `apps/ios/README.md`、`docs/UIUX_REFERENCE.md`。
- `Library.swift` 在确认前后核对子树成员和版本，并验证本地目录，避免删除加载遗漏的包。`CloudReplica.swift` 与 `MobileCloud.swift` 按组更新文稿、排序、画布卡片和关联连线，保留其他位置仍引用的块和资源。手机端未新增回收站或撤销。
- Duo 模拟器 `ManuscriptMoveTests` 六项、`testSidebarNoteMenu` 通过。覆盖多级删除、兄弟项保留、未读取的包、确认期间发生的修改、共享资源、取消、确认及重启。含父子文稿删除的 `CloudRoundTripTests` 通过隔离服务与桌面端往返验证。
- 模拟器逐一检查折叠正向、左横、右横和展开正向、倒置、左横、右横。[中文确认框](../../generated/verification/mobile-documents/duo-subnote-delete.png)在七种姿态均完整显示目标、数量和两个按钮。已安装到配对 Duo，未在真机资料库执行删除。
