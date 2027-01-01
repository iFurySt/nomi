# 独立 DIL 对照工具

从原始文本生成一个离线 HTML。可独立运行一个样例，也可以给[组件展示](../../docs/dil/gallery.md)的每一节配一张原版截图。无需启动 Nomi 或登录 ChatGPT。独立页面与产品共用解析器、求值器和渲染组件。

## 运行

在仓库根目录使用仓库要求的 Node 和已安装的工作区依赖。输出文件会覆盖同名文件，请另选输出路径。

```sh
node --test tools/dil-lab/dil.test.mjs
node tools/dil-lab/build.mjs docs/dil/examples/square.dil /tmp/dil-square.html
```

用浏览器打开输出文件。拖动滑块可验证公式与正负分支。点击「源码」查看当前节的原始写法。切换视图保留交互状态，「重置」恢复全部初值，刷新页面也会丢弃修改。

```sh
node tools/dil-lab/build.mjs "$SOURCE" "$OUTPUT" "$REFERENCES"
```

- 前两个参数分别是 UTF-8 原文和输出 HTML。无编号标题时将整篇作为一个例子。展示稿按行首 `# 1. 标题` 分节，略过开场和末尾的「能力总结」。本工具不处理任意对话导出包或代码围栏内的同形编号标题。
- 最后一个参数可省略。提供时，每节都需要宽 768 px 的 JPEG 正文截图，格式为 `节序号-纵向偏移.jpg`，例如 `1-0.jpg`、`1-900.jpg`。按偏移升序拼接。宽屏并排对照，窄屏上下排列。18 节展示稿的差异备注按本次顺序编排。
- 截图目录内可放 `media.json`，例如 `{"images":{"查询词":"image.jpg"},"map":"map.jpg","spots":{"pointId":[50,30]}}`。图片按查询词匹配，地图热点用相对左上角的百分比。只使用目录内的 JPEG 文件。未提供时保留查询或地点文字。
- **原始文本、截图、媒体配置和输出 HTML 都放在仓库外。** HTML 内嵌源码、字体、代码及所有提供的对照图，分享时会一并分享这些内容。

## 工作方式与限制

[解析器](../../packages/core/src/dil/parse.mjs)在构建时把标签、Markdown 片段、声明、条件、循环和表达式拆成语法树。表达式经 Prettier 的 Babel 解析器读取。[求值器](../../packages/core/src/dil/evaluate.mjs)按节管理状态，解释已覆盖的运算和回调，限制层数、循环和求值次数。没有加载原会话的编译程序。只用于已检查的可信本地输入，尚无完整资源隔离或通用错误恢复。

[渲染器](../../packages/ui/src/dil/render.jsx)负责控件、SVG 和 KaTeX 等。[图形模块](../../packages/ui/src/dil/visuals.jsx)按 Chart 数据绘制，Mermaid 仅覆盖本例所用的自上而下无环流程和时序消息。未知组件显示名称。Graph 目前只识别本批的 ReLU 和 Sigmoid 方程，可查值和缩放。Python 可编辑、复制，不能运行。复制依赖浏览器许可。外链和发起对话仅预览。地图仅对快照缩放、选择地点。宿主服务和完整的 DIL 兼容性仍待验证。

## App 风格对照

独立渲染区使用 App 浅色样式。根据截图取样，页面、`surface-secondary`、`surface-tertiary` 依次为白色、`#f6f6f6`、`#f4f4f4`。章节标题采用 28/36 px，普通布局标签和格内文字为 13.33/22.5 px，`md` 圆角为 8 px。尺寸是根据截图估算的预览值。右侧保留 Web 截图供比较。在地址末尾加 `#2` 可直接打开布局一节。

## 多节学习对照

同一个构建命令可以读取以 `.lessons.json` 结尾的本地清单。该格式供工具使用，提取好的 DIL 保留在字符串中。每节对应一条回答，`declarations` 放按原顺序取得的声明，每个 `source` 放一个完整组件。下例为合成用例。

```json
{
  "title": "数值联动",
  "lessons": [{
    "title": "滑块与平方",
    "declarations": "{@body const [x,setX]=DIL.useState(1)}",
    "progress": {"x": 2},
    "examples": [
      {"source": "<card><slider min={0} max={5} step={1} value={x} onChange={setX}/></card>", "images": ["a.jpg"]},
      {"source": "<card><title>{x*x}</title></card>", "images": ["b.jpg"]}
    ]
  }]
}
```

`images` 按阅读顺序列出截图目录内的 JPEG 文件。可选的 `progress` 只恢复匹配状态声明的名字。右上角可统一恢复会话进度或重置到源码初值。切换渲染、对照和源码保持修改，刷新后恢复打开时的状态。「含声明复制」复制本节声明和该组件，保存值与截图不会复制。页面没有回写会话或提交习题的能力。离线 HTML 本身含个人进度，需要和原文一样保管。
