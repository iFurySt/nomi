# iOS 文稿英文名称对齐 macOS

用户反馈同一组子文稿在 iOS 显示 Subpages，在 macOS 显示 Subnotes，希望统一以 Note 命名。

iOS 的 `en.lproj/Localizable.strings` 将文末标题统一为 Subnotes，目录展开和收起提示沿用 subnotes。普通文稿、同步、加载、冲突和账号删除提示使用 note 或 notes。保留 New note 和 New subnote 的层级区别。中文文案、包路径、文稿内容和同步格式不变。命名约定已补入 `docs/UIUX_REFERENCE.md`。

`AppLanguageTests` 增加英文名称检查，三项测试通过。英文资源通过 plutil 校验，开发版已安装至配对 Duo，未在真机打开个人文稿。

Duo 模拟器使用隔离的英文父子文稿，折叠外屏正向、左横、右横与展开内屏正向、倒置、左横、右横均显示 Subnotes，标题和视图按钮无重叠。
