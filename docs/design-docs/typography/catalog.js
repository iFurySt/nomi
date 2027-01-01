// Values outside the shared metrics are component defaults at default text size.
// A null cell means the platform has no equivalent measurement here.
const { metrics: m, ui, nav, insets } = baseline;
const uiValue = (key) => ui["ui-" + key][0];
const sources = {
  shared: "packages/ui/manuscript-metrics.mjs",
  writing: "packages/ui/src/writing/writing.css",
  listImage: "packages/ui/src/writing/ListImage.tsx",
  mainWindow: "apps/desktop/src/main.ts",
  shell: "packages/ui/src/components/Shell.tsx",
  desktop: "packages/ui/src/desktop-metrics.css",
  pageView: "packages/ui/src/writing/note-page-view.css",
  mobile: "apps/ios/Sources/ManuscriptTypography.swift",
  reader: "apps/ios/Sources/ManuscriptPreview.swift",
  layout: "apps/ios/Sources/ManuscriptEditor.swift",
  app: "apps/ios/Sources/NomiMobileApp.swift",
  rules: "docs/UIUX_REFERENCE.md",
  format: "apps/ios/Sources/ManuscriptFormat.swift",
  dock: "apps/ios/Sources/ManuscriptDock.swift",
  act: "packages/ui/src/components/action-bar.css",
  props: "packages/ui/src/writing/note-properties.css",
  strip: "packages/ui/src/writing/property-strip.css",
  iprops: "apps/ios/Reader/propertyRows.css",
  sheet: "apps/ios/Sources/PropertyEditor.swift",
  option: "packages/ui/src/writing/property-options.css",
  ioption: "apps/ios/Sources/PropertyChoiceList.swift",
  image: "apps/ios/Reader/canvasSection.css",
  imageSection: "apps/ios/Reader/imageSection.jsx",
  skeleton: "packages/ui/src/components/skeleton.css",
  photo: "packages/ui/src/canvas/assets.css",
  compression: "packages/ui/src/canvas/image-lightbox.css",
  batch: "packages/ui/src/writing/note-compression.css",
  file: "packages/ui/src/canvas/attachment.css",
  ifile: "apps/ios/Reader/attachment.css",
  fileIcon: "packages/ui/src/canvas/attachment-icon.css",
  filePreview: "apps/ios/Reader/attachmentPreview.css",
  code: "packages/ui/src/writing/code.css",
  icode: "apps/ios/Reader/codeSection.css",
  table: "apps/ios/Reader/tableEditing.css",
  collection: "packages/ui/src/writing/collection.css",
  icollection: "apps/ios/Reader/collectionSection.css",
  lab: "packages/ui/src/interactive/manuscript.css",
  ilab: "apps/ios/Reader/interactiveSection.css",
  fonts: "packages/ui/src/typography.css",
  color: "packages/ui/src/styles.css",
  links: "packages/ui/src/writing/link-popover.css",
  ilinks: "apps/ios/Sources/ManuscriptLink.swift",
};
const groups = [];
const specs = new Map();
let current;
function group(id, title, desc, files, note) {
  current = { id, title, desc, files: files.split(" "), note, keys: [] };
  groups.push(current);
}
function add(id, label, mac, ios, unit = "", source = "组件", section = "") {
  if (
    specs.has(id) ||
    ![mac, ios].every((n) => n === null || Number.isFinite(n))
  )
    throw Error(id);
  specs.set(id, {
    id,
    label,
    mac,
    ios,
    unit,
    source,
    section,
    group: current.id,
  });
  current.keys.push(id);
}
const shared = (id, label, mac, ios, section) =>
  add(id, label, mac, ios, "", "共享参数", section);
function gap(key, label, section) {
  const v = m.gaps[key];
  shared(key, label, v.mac ?? v.desktop ?? v, v.duo ?? v, section);
}
function fields(rows, section) {
  rows.forEach(([k, label, x, y = x, unit = "", src]) =>
    add(k, label, x, y, unit, src, section),
  );
}
group(
  "reading",
  "正文与换行",
  "长段、短句、空行与独立正文块",
  "shared writing mobile reader fonts rules",
  "一次回车写入一个 LF，相邻正文行、可编辑空行之间留一份段距。两次回车保留一个完整空行，空行上下各留一份段距。Duo 输入时、移开光标和重开时，各行相对位置保持一致。独立块使用单独的间距。自动折行不写入字符。",
);
shared("size", "正文字号", m.body.mac[0], m.body.duo[0], "正文");
shared("line", "段内行高", m.body.mac[1], m.body.duo[1]);
fields([["tracking", "汉字字距", 0, 0.5]]);
gap("enter", "一次回车额外留白");
gap("paragraph", "独立正文块交界");
shared("column", "正文最大栏宽", m.column.desktop, m.column.duo, "版心");
group(
  "line-start",
  "行首按 ←",
  "macOS 文稿 · 光标在「海风」前，单按一次 ←。蓝线标出光标位置。",
  "writing rules",
  "macOS 在相邻文字块之间移动，上一行为空时停在空行，正文开头可回到文稿标题末尾。自动折行、选区、组合键和输入法组词沿用原行为。移动不改动文字或换行。Web、其他桌面平台和 Duo 保持原行为。",
);
current.keys.push("size", "line", "enter", "paragraph");
group(
  "heading",
  "标题层级",
  "文稿标题、H1 至 H6 与相邻段落",
  "shared writing reader mobile",
  "标题前后以接普通正文为例。正文第一项为标题时去掉段前距，连续标题只用上一个标题的段后距。macOS 和 iOS 的文稿标题、小标题和正文都用 Spectral 搭配苹方。macOS 操作界面用 DM Sans。",
);
for (const [key, v] of Object.entries(m.headings)) {
  const name = key === "title" ? "文稿标题" : key.toUpperCase();
  ["字号", "行高", "段前", "段后"].forEach((label, i) =>
    shared(
      key + i,
      label,
      v.mac[i] ?? v.desktop[i],
      v.duo[i],
      i === 0 ? name : "",
    ),
  );
}
for (const [key, label, id] of [
  ["title", "文稿标题", "titleWeight"],
  ["major", "H1 – H2", "majorWeight"],
  ["minor", "H3 – H6", "headWeight"],
]) {
  const { mac, duo } = m.headingWeights[key];
  add(id, label, mac, duo, "字重", "共享参数", "字重 · WebKit / CSS");
}
group(
  "layout",
  "页面与版心",
  "实际窗口宽度、正文边界与安全区",
  "shared layout mobile app writing desktop",
  "macOS 预览以文稿窗格为准，未计侧栏。Duo 采用仓库测试视口，安全区按测试值 0 计算，操作栏可占据一侧。系统安全区、滚动和动态字体会改变真机布局。",
);
current.keys.push("column");
fields([
  ["pageInset", "普通侧边距", 62, insets.gutter],
  ["top", "正文容器顶部", 8, insets.topInset],
  ["titleTop", "标题额外顶部", 32, 0],
  ["bottom", "文末留白", 120, insets.bottomInset],
  ["rail", "侧栏操作按钮", null, 48],
  ["railEdge", "按钮外侧", null, 24],
  ["railGap", "操作栏间隔", null, insets.railGutter],
  ["titleIcon", "图标与文稿标题", 10, null],
]);
group(
  "lists",
  "列表与待办",
  "普通列表、嵌套、续行与任务清单",
  "shared writing reader",
  "第 4 项特意留空。macOS 和 Duo 重新打开文稿后点入这一行时，光标落在编号之后，编号只显示一次。已有文字的普通列表项在首字前退格后与正文左缘对齐。普通列表与正文的交界、同级项、正文和空行共用一个默认间距。父子项间距与同级项相同，工作台可分别试调。待办单独控制。Duo 缩进按 1.45 em，勾选框取 16 与 1 em 的较大值。",
);
gap("list", "正文 ↔ 列表", "有序与无序");
gap("item", "同级项间距");
gap("nested", "普通列表父子项与项内分段");
fields([
  ["indent", "缩进", 24, +(m.body.duo[0] * 1.45).toFixed(2), "", "折算"],
]);
gap("task-outer", "正文 ↔ 待办", "待办");
gap("task", "待办项间距");
fields([
  ["checkbox", "勾选框边长", 14, 18],
  ["checkGap", "勾选框与文字", 9, 7.2, "", "折算"],
]);
group(
  "drop-line",
  "拖放插入线",
  "从文件夹拖入或移动文稿内的图片，靠近序号可独立插入，移到文字下半部可归入该项。macOS 从浏览器拖图时也显示相同的提示。",
  "writing listImage color",
  "macOS 与 Web 使用 2 px 直线，线端无圆点。独立插入时整行同色。归入列表时，左段为主色的 40%，留 2 px 空隙，右段从正文起点开始。浅底标出所属项。深色模式沿用浅色前景。",
);
current.keys.push("size", "line", "indent");
group(
  "list-indent",
  "Tab 缩进与行距",
  "将第 2 项缩进一级。空项和带文字的项使用相同的行高与间距。",
  "shared writing mobile reader",
  "普通列表缩进只改变层级与水平位置。父项和第一个子项之间保留一份项间距，后面的同级项保持原位。Shift+Tab 恢复原层级。",
);
current.keys.push("size", "line", "indent", "item", "nested");
group(
  "list-exit",
  "退出空列表项",
  "在空的第 4 项按回车或退格，再输入「字」。虚线标出按键前「123」的行底，每一步的位移都相对上一栏。",
  "shared writing mobile reader",
  "普通列表、可编辑空行和正文间距均为 16。退出序号、输入首字和删除首字不改变后文位置。下方保留调整前的样稿和两种早期提案。",
);
current.keys.push("size", "line", "indent", "item", "list", "enter");
group(
  "list-numbering",
  "中间项退出与续号",
  "删去第 2 项的文字后，按回车或退格退出空项。再按退格删除空行。",
  "shared writing mobile reader",
  "空行不计入序号。原第 3 项立即变为第 2 项。保留空行时文字位置不变，删掉空行后只上移一行。",
);
current.keys.push("size", "line", "indent", "item", "list");
group(
  "structure",
  "引用与分割线",
  "结构块前后、引文缩进与水平线",
  "shared writing reader",
  "结构块交界的留白只计算一次。macOS 分割线的可选区域高度为 28，Duo 按 1 em 留白。公式为排版示意，实际高度由公式内容决定。",
);
gap("structure", "结构块上下", "段落交界");
fields([
  ["quoteEdge", "引文竖线", 3, 2],
  ["quotePad", "引文内距", 1, 0.75, "em"],
  ["ruleLine", "分割线粗细", 1],
  ["ruleOpacity", "灰色不透明度", 28, 28, "%"],
  ["ruleRow", "线所在行高度", 28, null],
  ["ruleGap", "线前后", null, 1, "em"],
  ["formulaPad", "公式选中内距", null, 0.25, "em"],
]);
group(
  "code",
  "行内样式与代码",
  "粗体、斜体、链接、行内代码与代码块",
  "writing reader code icode mobile rules",
  "行内代码以深色模式规则示意。Duo 浅色内距为 0.06 / 0.22 em。Duo 原生底栏模式下，代码块标题行高 44 pt，两侧各留 16 pt。代码块正文在 Duo 使用正文的 0.91 em，行高倍率相对 pre 的字体计算。",
);
fields(
  [
    ["inline", "行内字号", 0.91, 0.91, "em"],
    ["inlineY", "垂直内距", 0.09, 0.09, "em"],
    ["inlineX", "水平内距", 0.3, 0.3, "em"],
    ["inlineR", "圆角", 4],
  ],
  "行内代码 · 深色",
);
fields(
  [
    ["codeSize", "代码字号", 13, 16.38, "", "折算"],
    ["codeLH", "行高倍数", 1.7, 1.55, "倍"],
    ["codeTitle", "工具栏字号", 13, 13.6],
    ["codeR", "代码块圆角", 8],
    ["codePad", "水平内距", 16, 14.4],
    ["codeTop", "上内距", 4, 6.3],
    ["codeBottom", "下内距", 20, 14.4],
    ["tabs", "制表宽度", 4, 4, "字符"],
  ],
  "代码块",
);
group(
  "media",
  "图片与图注",
  "单图、同排、连续图片与图注",
  "shared writing image desktop",
  "图注居中、正体。Duo 图注沿用正文字体的行高倍率。macOS 同排图片间隔为窗口宽度的 2%，最小 12，最大 22，此处按宽窗显示。",
);
gap("image-text", "正文 ↔ 图片");
gap("image-row", "连续图行");
gap("caption", "图片 ↔ 图注");
fields([
  ["photoGap", "同排图片", 22, 6],
  ["capSize", "图注字号", uiValue("text"), 13],
  ["capLine", "图注行高", uiValue("line"), 20.22, "", "折算"],
  ["capRadius", "图片圆角", 8, 0],
]);
group(
  "image-loading",
  "图片加载占位",
  "双端对照 macOS 与 Duo 当前样式。切到 iOS 查看调整前后并演示失败重试。",
  "skeleton photo imageSection image rules",
  "Duo 复用 macOS 正文图片骨架。立即按显示比例留位，未知时暂用 16∶9。等待超过 100 毫秒时显示 8 点圆角灰块，每 1.8 秒扫光一次，减弱动态效果时静止。临时网络错误自动重试两次，手动重试成功后逐张补载。桌面与 Web 不变。",
);
current.keys.push("size", "line", "image-text", "image-row", "photoGap", "caption", "capSize", "capLine");
group(
  "image-detach",
  "图片拖出并排",
  "桌面与 Web · 把第一张「晨光」拖到正文下方的通栏横线，松手后对照。",
  "writing rules",
  "桌面与 Web 在通栏横线处松手后，图片和图注独占一行，其余三张按原比例铺满原行。下一行两张不动。再拖走其中一张到另一行的竖线处，原行最后一张按原图比例占满正文宽度。Duo 保留原有长按拖放。",
);
current.keys.push("size", "line", "image-text", "image-row", "photoGap", "caption", "capSize", "capLine");
group(
  "image-delete",
  "删除并排图片",
  "桌面与 Web · 删除第一行的「远山」和第二行的「夜色」，对照两行剩图宽度。",
  "writing rules",
  "删除和拖出使用同一规则。原行剩图按原比例铺满，跨行框选时逐行计算。只剩一张时占正文全宽，保持原图比例和图注。Duo 不变。",
);
current.keys.push("image-row", "photoGap", "caption", "capSize", "capLine");
group(
  "image-external",
  "外部图片拖入分栏",
  "桌面与 Web · 从文件夹把「晨光」拖到已有图片右侧，或拖到正文段落左侧。",
  "writing rules",
  "外部图片沿用文稿内的 2 px 插入线。列表项下的两段线表示整批图片按文件顺序逐张归入该项。竖线按文件顺序在该侧并排，横线另起一行，连续多图每行最多四张。纯图片行共享缩放分隔线，超过十张时整批另起行。文字和图片用现有混合分栏。Duo 保留现有操作。",
);
current.keys.push("size", "line", "image-row", "photoGap", "caption", "capSize", "capLine");
group(
  "compression",
  "图片压缩",
  "大图选档与批量压缩",
  "compression batch desktop rules",
  "桌面与 Web 默认保留原图，选档并确认后写入。macOS 另支持 HEIC 原件转 JPEG 或 WebP。PNG 智能压缩和无损与 JPEG、WebP 各两档同列。窄窗在固定原图列补充当前选档。Duo 仅查看已有节省记录。",
);
fields([
  ["compressionLabel", "候选名称", 12, null],
  ["compressionSize", "体积与节省比例", 11, null],
  ["compressionGap", "候选间距", 3, null],
  ["batchWidth", "批量面板最大宽度", 868, null],
  ["batchCell", "批量候选高度", 46, null],
]);
group(
  "compression-manual",
  "压缩调整前后对照",
  "同一张海岸照片和一张透明插图，比较初始选档与确认写入。",
  "compression batch desktop rules",
  "现行 · macOS 从 HEIC 原件生成 JPG、WebP 高画质和均衡档。桌面与 Web 去掉智能推荐，默认原图，可逐张或点列头选档，仅替换体积变小的图片。Web 跳过 HEIC。Duo 只查看结果。",
);
current.keys.push("compressionLabel", "compressionSize", "compressionGap", "batchWidth", "batchCell");
group(
  "compression-retry",
  "批量压缩失败重试",
  "同一批照片中，第二张自动重试后仍失败。",
  "compression batch desktop rules",
  "当前 · macOS 和 Web 保留失败行和文件名，试算结束后点错误旁的 15 px 圆形箭头单独重试，重试时每 850 毫秒旋转一圈，减弱动态效果时静止。其他行的选择不变，失败行不计入应用。Duo 不提供批量压缩。",
);
current.keys.push("batchWidth", "batchCell");
group(
  "table",
  "表格与集合",
  "正文表格、表头、多行单元格与集合",
  "desktop writing table collection icollection",
  "表格用界面字体，长文字会撑高行。Duo 顶部 18 留给拖动手柄。集合行与正文表格单独排版。macOS 和 Duo 普通记录最多预览三行。Duo 点普通行编辑整条记录，表头字号为正文基准的 0.76 倍。",
);
fields(
  [
    ["tableSize", "表格字号", ui["prose-table-size"][0], 16],
    ["tableLine", "表格行高", ui["prose-table-line"][0], 23],
    ["tableRow", "最小行高", ui["prose-row-height"][0], 46],
    ["cellY", "垂直内距", ui["prose-cell-padding"][0], 11],
    ["cellX", "水平内距", ui["prose-cell-padding"][1], 15],
    ["tableR", "外框圆角", 8],
    ["cellP", "单元格段距", 6, null],
    ["tableTop", "表格顶部", null, 18],
    ["tableAfter", "表格下方", null, 14],
  ],
  "正文表格",
);
fields(
  [
    ["record", "记录字号", 14, 15.3],
    ["details", "次要信息", 13, 13.77],
    ["tabSize", "视图名称", 13, 15.3],
    ["tabHeight", "视图最小高度", 29, 44],
  ],
  "集合 · 默认字号折算",
);
group(
  "props",
  "文稿属性",
  "收起、展开与多选标签",
  "shared props strip iprops",
  "名称到值的可见距离为控件间距加两侧内距。展开列宽受容器限制，128 为宽栏目标，Duo 小于 18 rem 时上下排列。收起时多选只显示第一项和余数，只有名称在悬停时有底色。",
);
const p = m.properties;
["属性名称", "属性值", "标签", "行高"].forEach((l, i) =>
  shared("prop" + i, l, p.type[i], p.type[i], i === 0 ? "文字" : ""),
);
for (const [k, l] of Object.entries({
  row: "展开最小行高",
  offset: "宽栏值起点",
  inlineGap: "控件间距",
  inset: "控件水平内距",
  groupGap: "收起属性组间距",
  chipGap: "标签间距",
}))
  shared(
    k,
    l,
    p[k].desktop ?? p[k],
    p[k].duo ?? p[k],
    k === "row" ? "布局" : "",
  );
fields([
  ["colGap", "两列间距", 12],
  ["propBtn", "工具按钮", 28, 44],
  ["chipR", "标签圆角", 6],
  ["chipWeight", "标签字重", 450, 450, "字重"],
  ["chipPadX", "标签横向内距", 0.5, 0.5, "em"],
  ["chipPadY", "标签纵向内距", 0.08, 0.08, "em"],
  ["dot", "标签圆点", 0.46, 0.46, "em"],
]);
group(
  "pop",
  "属性面板",
  "名称、类型、删除与选项管理",
  "props option sheet ioption links ilinks",
  "名称直接进入两行面板，选项管理在值入口。Duo 外屏按内容定高，列表过长才允许展开。此处为组件尺寸样稿，未模拟系统键盘、材质和安全区。",
);
fields([
  ["panelW", "编辑面板宽度", 276, 420],
  ["panelPad", "名称行左右内距", 9, 20],
  ["panelR", "圆角", 18, null],
  ["panelName", "名称字号", 14, 17],
  ["panelBtn", "操作区域", 32, 44],
  ["panelTick", "保存圆底", 32, 36],
  ["panelGap", "面板行间距", 8, null],
  ["panelKey", "名称行高度", 34, 44],
  ["optionW", "选项列表宽", 292, null],
  ["optionRow", "选项行最小高度", 34, 44],
  ["optionText", "选项字号", 13, 15],
]);
group(
  "interactive",
  "交互块",
  "文稿内的标题、读数、控件与辅助文字",
  "shared lab ilab",
  "以下参数供旧版面板对照。当前文稿的交互块无外框，卡片由 DIL 自行描边。见「交互块 · DIL 双端对照」。",
);
const panel = m.interactive;
["标题与读数", "小标题", "控件标签", "辅助文字"].forEach((l, i) =>
  shared(
    "lab" + i,
    l,
    panel.type.desktop[i],
    panel.type.duo[i],
    i === 0 ? "文字" : "",
  ),
);
shared(
  "control",
  "最小按钮高度",
  panel.control.desktop,
  panel.control.duo,
  "容器与操作",
);
["垂直内距", "水平内距"].forEach((l, i) =>
  shared("pad" + i, l, panel.padding.desktop[i], panel.padding.duo[i]),
);
fields([
  ["labGap", "内容间距", 8],
  ["labR", "容器圆角", 10],
  ["labLH", "正文行高倍率", 1.45, 1.45, "倍"],
  ["labHeadLH", "标题行高倍率", 1.4, 1.4, "倍"],
  ["labRow", "按钮组间距", 6],
]);
group(
  "file",
  "文件与引用",
  "附件卡片、大小说明与文稿链接",
  "file ifile fileIcon filePreview",
  "文件卡片使用默认字号下的尺寸。Duo 的文件名和辅助文字分别为 0.94 / 0.76 rem，文稿引用沿用系统正文。分类图标底板为 36 × 40，Duo 全屏底栏的名称与说明分别为 14 和 12 px，动作触控区为 44 × 44。",
);
fields([
  ["filename", "文件名称", 14, 15.98],
  ["fileline", "名称行高", 20, 21.57],
  ["fileMeta", "文件信息", 12, 12.92],
  ["fileGap", "名称与说明", 2],
  ["fileMin", "卡片最小高", 66, 52],
  ["fileX", "横向内距", 12, 14],
  ["fileY", "纵向内距", 11, 10],
  ["fileIconGap", "图标间距", 12],
  ["refMin", "引用最小高", null, 44],
  ["refSize", "引用字号", null, 17],
]);
group(
  "nav",
  "侧栏与导航",
  "文稿树、面包屑与正文的比例",
  "desktop app rules color",
  "macOS 采用宽窗、精细指针的文稿树规则。普通导航行高 28、行距 2。Duo 侧栏沿用系统正文，字号会跟随系统偏好。",
);
fields([
  ["navSize", "文稿树字号", nav["library-text"], 17],
  ["navLine", "行高", uiValue("line"), null],
  ["navRow", "文稿树行高下限", nav["ui-nav-row"], 44],
  ["navGap", "行间距", nav["ui-nav-gap"], null],
  ["navR", "选中圆角", nav["ui-nav-radius"], null],
  ["navIcon", "导航图标", uiValue("nav-icon"), null],
  ["crumb", "路径字号", 12, null],
  ["crumbH", "路径按钮高", 28, null],
  ["crumbWeight", "当前路径字重", 500, null, "字重"],
]);
group(
  "sidebar",
  "窗口与侧栏",
  "拖动窗口宽度，对照同一篇文稿。默认侧栏宽 260 px。",
  "mainWindow shell color writing rules",
  "调整前最窄 760 px。当前最窄 480 px，文稿和画布在 720 px 及以下收起侧栏，超过 720 px 恢复先前展开的侧栏。手动收起后保持关闭。设置、Web 和 Duo 沿用各自布局。",
);
fields([
  ["windowMinimum", "窗口最小宽度", 480, null],
  ["windowFold", "自动收起宽度上限", 720, null],
]);
group(
  "actions",
  "浮栏与操作",
  "桌面快捷工具与 Duo 原生格式栏",
  "act writing format dock app rules",
  "桌面常规 32，紧凑 28。Duo 的格式工具栏和文稿边缘操作栏采用不同点击区域。",
);
fields([
  ["tool", "图标按钮", 32, 44],
  ["mini", "紧凑按钮", 28, null],
  ["toolGap", "按钮间距", 2, 2],
  ["toolPad", "工具栏内距", 5, null],
  ["toolR", "文稿单行栏圆角", 22, 22],
  ["toolRule", "分隔线高度", 18, 28],
  ["formatIcon", "格式图标", null, 19],
  ["railBtn", "操作栏按钮", null, 48],
]);
group(
  "interface",
  "桌面界面",
  "菜单、搜索、偏好设置、对话与翻译",
  "desktop pageView color rules",
  "桌面和 Web 的页面视图列表最小高度跟随菜单行高，默认 30，触控时为 38。单个视图下分隔线上下各留 4。iOS 使用原生菜单，系统字号与局部覆盖可在源码索引中查阅。",
);
for (const [k, label] of Object.entries({
  meta: "次要标记",
  caption: "说明文字",
  text: "界面正文",
  line: "界面行高",
  heading: "搜索框文字",
  "dialog-title": "对话框标题",
  "page-title": "设置页标题",
  gap: "组件间隔",
  inset: "内距",
  "panel-inset": "面板内距",
  "section-gap": "区块间隔",
  "title-gap": "标题间隔",
  "menu-row": "菜单行高",
  "menu-icon": "菜单图标",
  "menu-radius": "菜单圆角",
  "pane-radius": "窗格圆角",
  "nav-row": "通用导航行高",
  "nav-radius": "通用导航圆角",
  "nav-gap": "通用导航间距",
  "settings-row": "设置项行高",
}))
  add("ui-" + k, label, uiValue(k), null, "", "桌面变量");
fields(
  [
    ["miniControl", "紧凑控件", ui["compact-control-height"][0], null],
    ["viewSeparator", "视图分隔线上下间距", 4, null],
    ["searchHeight", "搜索框高", 44, null],
    ["chatLine", "对话行高", 1.65, null, "倍"],
    ["translationLine", "译文行高", 21, null],
  ],
  "局部规格",
);
