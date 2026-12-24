# macOS 微信消息选中翻译与剪贴板还原

用户反馈在微信选中文字后能打开翻译浮窗，原文却为空。要求参考 Easydict 修复，并覆盖已有应用的同类问题。

## 定位与修复

- 对照 Easydict 2.26.0 的 SelectionWorkflow 与微信触发规则。微信 4.2.1 选中消息时「复制」可用，AXFocusedUIElement 连续返回 kAXErrorNoValue，原有名单匹配后仍无法进入菜单复制。旧测试只模拟了有焦点控件的成功路径。
- [selection-ax.h](../../../apps/desktop/native/selection-ax.h) 与 [selection.mm](../../../apps/desktop/native/selection.mm) 允许在焦点控件缺失时核对同一前台标准窗口，重新检查安全输入和菜单可用性。已有控件继续使用原判断，不发送模拟按键。保留 IDEA 非空选区、VS Code 与 Sublime Text 的剪贴板限制。未扩展应用名单。
- 微信私有格式名含下划线，NSPasteboardItem 无法读取，可能使其他应用的菜单复制也停在备份阶段。[selection-copy.h](../../../apps/desktop/native/selection-copy.h) 对此类剪贴板按原始类型读写，排除系统自动生成的格式，保留原有数据量和并发检查。构建链接 Carbon 以检测安全输入。使用边界见[桌面说明](../../DESKTOP.md#macos-选中翻译)与[安全说明](../../SECURITY.md)。

## 验证

- 用户主动选中测试消息，使用当前原生取词代码在微信 4.2.1 上执行一次真实菜单复制。在无焦点控件时得到非空文字，剪贴板变更两次，逐项比对原始格式和字节还原成功。未记录正文、调用线上模型或通过正式版触发快捷键。未逐款实测其他应用。
- [原生回归](../../../apps/desktop/native/selection-copy-test.mm)覆盖 26 个标识、焦点与窗口变化、安全输入、权限与超时、私有格式、多项目、UTF-16、不可保存标记与并发写入。独立剪贴板也验证了从工作线程调度原始格式备份与还原。
- 类型检查、构建、arm64 和 x86_64 语法检查、翻译面板、快捷键、开发包检查通过。默认 pnpm test 收入旧兼容副本，缺少参考 JSON。排除生成目录后 pnpm test --maxWorkers=3 --exclude '**/.artifacts/**' 的 89 个源码文件、665 项测试通过。
- 两轮 pnpm smoke:desktop 的主入口、画布和文稿检查均通过，入口仍输出既有的同步处理程序注册时序警告。后台正常退出并重启当前工作区的开发版，未更改快捷键设置，未操作正式版。
