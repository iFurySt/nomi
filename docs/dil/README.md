# Nomi 的 DIL 资料库

**DIL 是 macOS 和 iOS 唯一的交互块源码。** 普通正文仍用 Markdown。桌面可复制、编辑、粘贴原文或导入 UTF-8 `.dil` 文件。iOS 离线阅读并操作同步文稿里的同一份定义。首次试用可直接导入[温度实验](examples/temperature.dil)。

2027-01-01 切换。旧 portable JSON 只在已有文稿中保留。当前版本无法运行的交互块单独提示不兼容，其他内容仍可编辑。原始会话、截图和个人进度不写入示例。语法范围以[双端运行时](runtime.md)和实际测试为准。

| 需要做什么 | 从这里开始 |
| --- | --- |
| 在浏览器独立运行 DIL | [构建与验证](../../tools/dil-lab/README.md) · [本地实测](coverage.md#独立渲染器实测) |
| 对照多节交互课程、恢复进度 | [长会话验证](coverage.md#长会话学习对照) · [共享状态](examples/shared.dil) |
| 对照最新 18 节 ChatGPT 展示 | [逐节记录与 17 种新增节点](gallery.md) · [结构统计](gallery.json) |
| 查状态、表达式、条件、循环和事件 | [语法与语义](syntax.md) |
| 找特定组件的属性 | [第一批 42 种渲染节点](../references/chatgpt-dil/catalog.md) · [属性统计 JSON](../references/chatgpt-dil/catalog.json) |
| 查看最小源码与操作预期 | [用例库](examples/README.md) |
| 找缺口、补新证据 | [覆盖清单](coverage.md) · [记录模板](template.md) |
| 了解已有数据和迁移顺序 | [首批样本研究](../references/chatgpt-dil/README.md) · [迁移计划](../exec-plans/active/20261231-dil.md) |
| 现在就整理一篇学习回答 | [AI 迁入指令](../references/chatgpt-dil/handoff.md) |

以 ChatGPT 实际回答的源码、生成层与客户端表现为语法依据。社区资料仅作历史参考，不计入覆盖。

## 每次发现新用法

1. 先核对已有用例。记录日期、输入渠道、可见版本和证据层次。分开看源文本、组件引用、生成代码、实际交互和 Markdown 回退。
2. 复现最小结构，替换原文和业务数据。新用法放入 `examples/`，用[模板](template.md)记录输入、预期、实测、反例与不确定项。只提交脱敏结构或合成例子，不落对话 ID、缓存、凭据、个人数据或编译产物。
3. 在[覆盖清单](coverage.md)补相应行并链接证据。对照源语法和渲染输出，确认确属新语法后更新主题文档。相同语法出现不同表现时保留双方条件和日期。
4. 有实现后，同步补解析、求值、回退或跨端测试。写明哪些行为仍待验证。首批研究按日期保留，后续观察不要覆盖旧计数。

发现来源只有回退文字时，保留文字并注明推断。生成的 JavaScript 用于静态对照。事件应由 Nomi 识别并控制，不能因来源中出现了调用就允许发消息、联网或读写宿主资源。
