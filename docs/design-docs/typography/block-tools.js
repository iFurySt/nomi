"use strict";
const el = (id) => document.getElementById(id);
const poses = [
  ["外屏 · 竖向", 466, 678, "R"],
  ["外屏 · 左横", 678, 466, "L"],
  ["外屏 · 右横", 678, 466, "R"],
  ["内屏 · 展开", 951, 669, "R"],
  ["内屏 · 倒置", 951, 669, "L"],
  ["内屏 · 左转", 669, 951, ""],
  ["内屏 · 右转", 669, 951, ""],
  ["分屏 · 左", 425, 608, "L"],
  ["分屏 · 右", 425, 608, "R"],
];

// Compact strokes for the study. Labels also drive tooltips and the inventory.
const icons = {
  ai: [
    "添加到对话",
    "M10 4Q10 12 2 13Q10 14 10 22Q11 14 19 13Q11 12 10 4ZM18 2V8M15 5H21",
  ],
  bold: ["粗体", "M6 4H13A4 4 0 0 1 13 12H6M6 4V20H14A4 4 0 0 0 14 12H7"],
  italic: ["斜体", "M10 4H19M5 20H14M15 4L9 20"],
  underline: ["下划线", "M6 4V11A6 6 0 0 0 18 11V4M4 21H20"],
  strike: [
    "删除线",
    "M18 5H10Q6 5 6 9M3 12H21M14 12Q18 12 18 16Q18 20 14 20H6",
  ],
  code: ["行内代码", "M6 8L2 12L6 16M18 8L22 12L18 16M14 6L10 18"],
  link: [
    "链接",
    "M10 8L14 4A5 5 0 0 1 21 11L17 15M14 16L10 20A5 5 0 0 1 3 13L7 9M9 15L15 9",
  ],
  clear: [
    "清除文字格式",
    "M4 7V4H20V7M13 4L8 20M5 20H11M15 15L21 21M21 15L15 21",
  ],
  math: ["行内公式", "M19 7V4H5L12 12L5 20H19V17"],
  left: ["左对齐", "M3 5H21M3 10H14M3 15H21M3 20H14"],
  center: ["居中", "M3 5H21M7 10H17M3 15H21M7 20H17"],
  right: ["右对齐", "M3 5H21M10 10H21M3 15H21M10 20H21"],
  task: ["待办", "M4 6L6 8L10 3M13 6H21M3 14H9V20H3ZM13 17H21"],
  table: ["表格", "M3 4H21V20H3ZM3 10H21M11 10V20"],
  attach: [
    "插入附件",
    "M19 12L11 20A6 6 0 0 1 3 12L12 3A4 4 0 0 1 18 9L9 18A2 2 0 0 1 6 15L14 7",
  ],
  numbers: [
    "编号列表",
    "M3 5L5 4V10M3 15Q6 12 6 16L3 20H7M10 6H21M10 12H21M10 18H21",
  ],
  bullets: ["项目列表", "M3 6H4M3 12H4M3 18H4M9 6H21M9 12H21M9 18H21"],
  indent: ["增加缩进", "M3 5H21M3 19H21M11 10H21M11 14H21M3 9L6 12L3 15"],
  outdent: ["减少缩进", "M3 5H21M3 19H21M11 10H21M11 14H21M6 9L3 12L6 15"],
  quote: ["引用", "M4 4V20M9 7H21M9 12H19M9 17H16"],
  divider: ["分割线", "M3 12H21"],
  crop: ["裁剪", "M6 2V18H22M2 6H18V22"],
  caption: ["图注", "M3 4H21V20H3ZM7 12H12M7 16H17"],
  insert: ["下方插入段落", "M20 5V15H4M9 10L4 15L9 20"],
  preview: ["预览", "M3 9V3H9M15 3H21V9M3 15V21H9M15 21H21V15"],
  delete: ["删除", "M3 6H21M9 6V3H15V6M6 6L7 21H17L18 6M10 10V17M14 10V17"],
  copy: ["复制", "M9 9H21V21H9ZM5 15H3V3H15V5"],
  edit: ["编辑", "M4 16L17 3L21 7L8 20L3 21ZM14 6L18 10"],
  original: ["打开原件", "M2 12Q12 -3 22 12Q12 27 2 12ZM15 12A3 3 0 1 1 9 12A3 3 0 1 1 15 12"],
  shareFile: ["共享文件", "M12 15V2M8 6L12 2L16 6M7 10H4V21H20V10H17"],
  download: ["下载", "M12 3V16M6 10L12 16L18 10M4 20H20"],
  resize: ["调整尺寸", "M4 4H20V20H4ZM9 15L15 9M10 9H15V14"],
  rotate: ["旋转", "M3 9A9 9 0 1 1 4 17M3 3V9H9"],
  compress: ["压缩", "M3 3L10 10M4 10H10V4M21 21L14 14M14 20V14H20"],
  wrap: [
    "自动换行",
    "M3 6H21M3 12H17A3 3 0 0 1 17 18H12M15 15L12 18L15 21M3 18H7",
  ],
  lines: ["显示行号", "M9 3L6 21M18 3L15 21M4 8H21M3 16H20"],
  row: ["行操作", "M3 4H21V20H3ZM3 10H21M4 7H20"],
  column: ["列操作", "M3 4H21V20H3ZM10 4V20M6 4V20"],
  more: ["更多", "M4 12H4.2M12 12H12.2M20 12H20.2"],
  done: ["完成", "M4 12L10 18L21 6"],
  fold: ["折叠", "M5 9L12 16L19 9"],
  hide: [
    "收起键盘",
    "M2 3H22V16H2ZM6 7H6.2M10 7H10.2M14 7H14.2M18 7H18.2M7 12H17M9 20L12 22L15 20",
  ],
  plus: ["新建", "M12 4V20M4 12H20"],
  settings: [
    "视图设置",
    "M3 7H8M12 7H21M3 17H13M17 17H21M8 5H12V9H8ZM13 15H17V19H13Z",
  ],
  open: ["打开", "M5 19L19 5M6 5H19V18"],
  file: ["附件", "M5 2H14L19 7V22H5ZM14 2V7H19M8 12H16M8 16H14"],
  photo: ["图片", "M3 4H21V20H3ZM3 16L9 10L15 16L18 13L21 16M15 8H16"],
  title: ["标题", "M5 4V20M19 4V20M5 12H19"],
  Aa: ["格式"],
  language: ["代码语言"],
  name: ["代码块名称"],
  url: ["打开链接"],
  zoom: ["适应画布"],
  inlineView: ["行内视图", "M3 12H6M10 12H21"],
  cardView: ["卡片视图", "M3 4H21M3 20H21M3 8H21V16H3Z"],
  fullView: ["预览视图", "M3 20H21M3 5H21V16H3Z"],
  align: ["对齐"],
  block: ["块属性"],
  cancel: ["取消", "M5 5L19 19M5 19L19 5"],
  remove: [
    "移除链接",
    "M3 3L21 21M6 11L4 13A5 5 0 0 0 11 20L13 18M11 6L13 4A5 5 0 0 1 20 11L18 13",
  ],
  raw: ["原文"],
  smaller: ["缩小"],
  bigger: ["放大"],
  tab: ["视图"],
  newView: ["新建视图"],
};
const words = {
  Aa: "Aa",
  language: "JS ⌄",
  name: "节拍",
  url: "nomi.example",
  zoom: "100%",
  block: "¶",
  raw: "原文",
  smaller: "−",
  bigger: "＋",
  tab: "表格",
  newView: "＋",
};
const label = (k) => icons[k][0];
function glyph(k, size = 17) {
  if (words[k]) return words[k];
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="${k === "more" ? 3.6 : 1.9}"><path d="${icons[k][1]}"/></svg>`;
}

const marks = "ai bold italic strike code link clear | math";
const mobileMarks = "bold italic underline strike code link";
const home = "Aa task table attach numbers bullets";
const directions = "left center right";
const image =
  directions + " | crop caption rotate resize compress | copy download";
const photoActions = "align crop caption insert preview more";
const collection = "tab newView settings preview delete plus";
const codeTools = "fold name language wrap lines copy";

// In each row, describe desktop and Duo first, then the two proposals.
// A colon denotes a built-in row, not a standalone surface.
function entry(name, icon, mac, ios, proposedMac, proposedIos, scope, rule) {
  return { name, icon, mac, ios, proposedMac, proposedIos, scope, rule };
}
const scenes = {
  text: entry(
    "正文选区",
    "italic",
    marks,
    mobileMarks,
    "ai bold italic strike code link clear math | align",
    "bold italic underline strike align more",
    "选中几个字，试着把整段居中。下一段留在原位。",
    "粗体等只改选中文字。对齐作用于选区触及的完整段落，清除文字格式保留对齐。跨段方向不一时显示混合态，跨入不支持的块时隐藏对齐。",
  ),
  caret: entry(
    "正文光标",
    "block",
    "",
    home,
    "",
    "Aa align task table attach more",
    "只有光标时，桌面从左侧 ¶ 打开对齐。Duo 在 Aa 旁直接给出入口。",
    "桌面不常驻选区浮栏。空行仍从加号插入。Duo 合并两种列表到更多，Aa 面板也可访问段落对齐。",
  ),
  heading: entry(
    "小标题 H1–H6",
    "title",
    marks,
    mobileMarks,
    "ai bold italic strike code link clear math | align",
    "bold italic underline strike align more",
    "小标题按整行所在的标题段落对齐，层级、折叠和目录不变。",
    "文稿名称是独立字段，排除在段落对齐之外。标题回车进入正文时恢复默认左对齐。",
  ),
  quote: entry(
    "引用",
    "quote",
    marks,
    mobileMarks,
    "ai bold italic strike code link clear math | align",
    "bold italic underline strike align more",
    "对齐只改变引用里的文字，左侧竖线不动。",
    "按引用内段落计算可用宽度，保留引用嵌套层级。含有列表的选区不展示对齐。",
  ),
  list: entry(
    "列表与待办",
    "bullets",
    "",
    home,
    "",
    "Aa outdent indent task numbers bullets",
    "缩进控制层级，编号、圆点与复选框跟随行首。",
    "包含有序、无序和待办。选字仍给行内格式，不给整段居中。点复选框直接切换，不要求先选中块。",
  ),
  link: entry(
    "行内链接",
    "link",
    "url | copy edit remove",
    ":open copy remove cancel done",
    "url | copy edit remove",
    ":open copy remove cancel done",
    "桌面悬停看地址，Duo 编辑时点链接打开原生面板。",
    "面板接管输入，隐藏底栏，不叠第二条。阅读时轻点仍直接打开。这里只截取面板动作，完整表单保留取消和保存。",
  ),
  image: entry(
    "轻点图片",
    "photo",
    image,
    directions + " crop caption insert preview delete",
    image,
    photoActions,
    "选图后不用弹键盘。看右侧底栏，图片上只留选框与尺寸手柄。",
    "对齐管整行，裁剪、图注和删除只管当前一张。已裁剪才提供恢复。图注输入接替选图工具，保持居中。再次轻点预览。",
  ),
  backspace: entry(
    "退格选图",
    "insert",
    image,
    home,
    image,
    photoActions,
    "Duo 从下一行退格，保持键盘和焦点，把文字动作原位换成图片动作。",
    "模拟退格后的选中状态，不显示尺寸手柄。保留独立第二次退格删除和忽略按键连发的保护。桌面只对照相同图片工具。",
  ),
  table: entry(
    "表格单元格",
    "table",
    "",
    home,
    "",
    "table row column copy more",
    "Duo 以前有五个位置不可用。现在换成整表、当前行和当前列的操作。",
    "表格菜单保留表头行、表头列。行列手柄留在格边供定位和拖动。复制、共享、转文本和删除以整表为单位。桌面块菜单继续提供复制文本和 CSV。",
  ),
  code: entry(
    "代码块",
    "code",
    ":" + codeTools,
    ":fold name language more copy",
    ":" + codeTools,
    "fold name language wrap lines copy",
    "Duo 编辑代码时，折叠、名称、语言、换行、行号与复制集中到底栏。",
    "调整前进入代码编辑还会出现通用格式栏。现在代码头只显示名称与语言。桌面维持紧凑内嵌工具。",
  ),
  formula: entry(
    "块公式",
    "math",
    "edit | " + directions + " | copy",
    "source",
    "edit | " + directions + " | copy",
    "edit align copy",
    "保留公式自己的对齐。Duo 先选公式，点铅笔再进入 LaTeX 输入。",
    "Duo 以前直接编辑。现在先选中，原有实时预览和源码输入接替底栏。行内公式不提供独立对齐。",
  ),
  inline: entry(
    "行内公式",
    "math",
    "edit copy",
    "source",
    "edit copy",
    "edit copy",
    "行内公式跟随所在段落，只提供编辑和复制。",
    "只有进入源码输入才显示软键盘，完成后回到原位置。",
  ),
  file: entry(
    "文件附件",
    "file",
    "preview raw download | inlineView cardView fullView",
    "",
    "preview raw download | inlineView cardView fullView",
    "original shareFile fullView cardView inlineView raw insert more",
    "以 Markdown 附件为例。Duo 轻点仍可预览，长按选块时才出现底栏。",
    "两端按文件类型提供原文切换。Duo 可从底栏直接共享。卡片和行内视图不显示原文切换。音视频播放控件仍贴内容。",
  ),
  reference: entry(
    "文稿引用",
    "open",
    "inlineView cardView",
    "",
    "inlineView cardView",
    "open more",
    "轻点跳转，长按选中引用后才显示底栏。",
    "只移除这处引用，保留目标文稿。目标不可用时隐藏打开。桌面保留行内、卡片两种视图和块菜单。",
  ),
  divider: entry(
    "分割线",
    "divider",
    "",
    "",
    "",
    "insert more",
    "点击分割线附近仍可定位光标，长按线条才选中整块。",
    "仅插入下段、移动或移除。桌面继续沿用左边的块菜单。",
  ),
  collection: entry(
    "文稿集合",
    "table",
    ":" + collection,
    ":tab newView settings preview plus",
    ":" + collection,
    "newView settings preview plus more",
    "视图标签留在集合上。Duo 切换子文稿集合的视图时，只高亮当前标签，编辑命令集中到底栏。普通集合的操作留在表头。",
    "浏览切换、记录和表头仍可直接操作。移除集合不删除子文稿，编辑单元格时让位给字段编辑器。",
  ),
  canvas: entry(
    "内嵌画布",
    "resize",
    "edit download | smaller zoom bigger | preview",
    "",
    "edit download | smaller zoom bigger | preview",
    "",
    "Duo 当前只预览画布，保持阅读。桌面编辑和缩放沿用文稿内的浮栏。",
    "独立画布的工具和缩放不参与这次圆角调整。Duo 不展示尚不可用的画布编辑命令。",
  ),
  interactive: entry(
    "交互块",
    "settings",
    "copy code",
    "",
    "copy code",
    "",
    "滑杆等学习控件留在内容里。桌面作者工具改圆端，Duo 保持播放器。",
    "复制与编辑 DSL 属于作者操作，编辑入口取决于权限。操作滑杆不应唤起文稿工具。",
  ),
  read: entry(
    "只读与退出",
    "done",
    "",
    "",
    "",
    "",
    "没有编辑目标时不显示编辑栏，键盘也不占位。",
    "锁定后可以阅读、复制、跳转和预览，不能改写块。桌面示意普通阅读。",
  ),
};
const groups = {
  文字与段落: ["text", "caret", "heading", "quote", "list", "link"],
  图片与结构: [
    "image",
    "backspace",
    "table",
    "code",
    "formula",
    "inline",
    "file",
    "reference",
    "divider",
  ],
  其他内容: ["collection", "canvas", "interactive", "read"],
};
const extra = {
  text: "行内代码 链接 清除文字格式 行内公式",
  caret: "编号列表 项目列表",
  list: "行内代码 链接 清除文字格式 行内公式",
  image: "删除图片",
  backspace: "删除图片",
  table: "共享表格 转换为文本 删除表格",
  code: "自动换行 显示行号",
  file: "在下方插入段落 移除附件",
  reference: "移除引用",
  divider: "上移 下移 删除分割线",
  collection: "移除集合",
};
const isText = () => ["text", "heading", "quote"].includes(scene);
const isPhoto = () => ["image", "backspace"].includes(scene);
const hasInput = () =>
  isText() || ["caret", "list", "backspace", "table", "code"].includes(scene);
let scene, keyboard, finished, editingFormula, align, styles, menuAnchor, timer;
function choose(id) {
  scene = Object.hasOwn(scenes, id) ? id : "text";
  if (location.hash.slice(1) !== scene)
    history.replaceState(null, "", "#" + scene);
  keyboard = hasInput();
  finished = editingFormula = false;
  align = isPhoto() ? "center" : "left";
  styles = new Set(["italic"]);
  render();
}

function toolLabel(k) {
  if (scene === "collection" && k === "delete") return "移除集合";
  if (scene === "collection" && k === "tab") return "表格视图";
  if (scene === "code" && k === "name") return "修改代码块名称";
  if (k === "align")
    return (
      (isPhoto() ? "图片行" : scene === "formula" ? "公式" : "段落") + "对齐"
    );
  if (k === "block") return "段落属性";
  if (scene === "interactive" && k === "code") return "编辑 DSL";
  if (scene === "canvas" && k === "preview") return "恢复自动尺寸";
  if (scene === "table" && k === "table") return "表格操作";
  if (scene === "collection" && k === "preview") return "索引页";
  return label(k);
}
function bar(raw, ios, proposal, dock = false) {
  const inline = raw.startsWith(":");
  if (!raw) return "";
  if (raw === "source")
    return (
      '<div class="toolsRow source"><div class="formula">E = mc²</div>E = mc^2<button data-tool="finish" aria-label="完成编辑">' +
      glyph("done", 21) +
      "</button></div>"
    );
  const tools = raw.replace(":", "").split(" ");
  const photoFloat = ios && !proposal && scene === "image";
  let cls = ios
    ? photoFloat
      ? "floating"
      : inline
        ? scene === "link"
          ? "sheet"
          : "inline"
        : ""
    : "action-row " + (inline ? "action-compact" : "action-surface");
  if (ios && dock) tools.push("|", keyboard || !proposal ? "hide" : "done");
  const buttons = tools
    .map((k) => {
      if (k === "|") return '<span class="action-divider"></span>';
      const active = proposal ? align : isPhoto() ? "center" : "left";
      const isStyle =
        isText() &&
        ["bold", "italic", "underline", "strike", "code"].includes(k);
      const pressed =
        k.endsWith("View") && k !== "newView"
          ? k === (scene === "file" ? "fullView" : "inlineView")
          : directions.split(" ").includes(k)
            ? k === active
            : isStyle
              ? proposal
                ? styles.has(k)
                : k === "italic"
              : undefined;
      const title = toolLabel(k) + (k === "align" ? " · " + label(active) : "");
      const content =
        k === "align"
          ? glyph(active, ios ? 20 : 17) + glyph("fold", 10)
          : glyph(k, ios ? 20 : 17) +
            (k === "ai" && !proposal ? `<span>${title}</span>` : "");
      const disabled =
        ios && !proposal && scene === "table" && !["table", "hide"].includes(k);
      return `<button data-tool="${k}" aria-label="${title}" title="${title}" ${disabled ? "disabled" : ""} class="${["done", "hide"].includes(k) ? "end" : ""}" ${pressed === undefined ? "" : 'aria-pressed="' + pressed + '"'}>${content}</button>`;
    })
    .join("");
  return `<div class="toolsRow ${cls}" role="group" aria-label="内容操作">${buttons}</div>`;
}

// Synthetic illustration and text shared by the four boards.
function frogs() {
  return `<svg viewBox="0 0 240 104" aria-label="三只听歌的小青蛙" role="img">
    <rect width="240" height="104" fill="#eef1db"/>
    ${[-9, 0, 9]
      .map(
        (
          tilt,
          i,
        ) => `<g transform="translate(${41 + i * 79} 52) rotate(${tilt})">
      <ellipse cy="34" rx="26" ry="5" fill="#d8dfb7"/>
      <path d="M-29 4V-7a29 29 0 0 1 58 0V4" fill="none" stroke="#242826" stroke-width="6"/>
      <g fill="${["#9bb73e", "#b6cd41", "#90b948"][i]}">
        <rect x="-29" y="-19" width="58" height="52" rx="24"/>
        <circle cx="-13" cy="-16" r="13"/><circle cx="13" cy="-16" r="13"/>
      </g>
      <g fill="#222722"><circle cx="-12" cy="-18" r="3.5"/><circle cx="14" cy="-18" r="3.5"/>
      <rect x="-35" y="-8" width="11" height="23" rx="5"/><rect x="24" y="-8" width="11" height="23" rx="5"/></g>
      <path d="M-13 -4Q0 ${i === 1 ? 12 : 1} 13 -4" stroke="#252b23" stroke-width="2" fill="none" stroke-linecap="round"/>
    </g>`,
      )
      .join("")}</svg>`;
}
function sample(ios, proposal) {
  const cursor = '<span class="caret"></span>';
  const text = "戴耳机的小青蛙";
  const format = proposal ? styles : new Set(["italic"]);
  let selected = text;
  for (const [key, tag] of Object.entries({
    bold: "b",
    italic: "i",
    underline: "u",
    strike: "s",
    code: "code",
  }))
    if (format.has(key))
      selected = "<" + tag + ">" + selected + "</" + tag + ">";
  const pick = '<span class="pick">' + selected + "</span>";
  const next = '<p class="next">我给它取了个名字，叫呱呱。</p>';
  const row = (content) => '<div class="line-art">' + content + "</div>";
  if (isPhoto())
    return (
      '<div class="touched photo"><span class="illustration focus">' +
      frogs() +
      (scene === "backspace" && ios ? "" : "<i></i>") +
      "</span></div>"
    );
  switch (scene) {
    case "heading":
      return '<p class="title-line touched">' + pick + "</p>" + next;
    case "quote":
      return '<p class="quoted touched">那只' + pick + "在听什么？</p>" + next;
    case "caret":
      return (
        (!ios
          ? '<button class="gutter" data-tool="block" aria-label="段落属性">¶</button>'
          : "") +
        '<p class="touched">那只' +
        text +
        cursor +
        "。</p>" +
        next
      );
    case "list":
      return (
        "<p>•　画一副耳机" + cursor + '</p><p class="next">•　选一首歌</p>'
      );
    case "link":
      return '<p>今天的歌单来自 <span class="blue">青蛙电台</span>。</p>';
    case "table":
      return (
        '<table class="miniTable"><tr><th>名字</th><th>喜欢的音乐</th></tr><tr><td>呱呱' +
        cursor +
        "</td><td>爵士乐</td></tr></table>"
      );
    case "code":
      return (
        (ios && proposal ? '<div class="codeName">节拍　·　JS</div>' : "") +
        '<div class="snippet">const bpm = 96;' +
        cursor +
        "<br>play(bpm);</div>"
      );
    case "formula":
      return '<div class="touched equation">E = mc²</div>';
    case "inline":
      return "它的笔记里有个公式 <i>E = mc²</i>。";
    case "file":
      return row(glyph("file", 22) + " 夏夜歌单.md <small>4 KB</small>");
    case "reference":
      return row("夏夜歌单 " + glyph("open"));
    case "divider":
      return '第一首歌<hr style="border:0;border-top:1px solid #80808047;margin:16px 0">第二首歌';
    case "collection":
      return row("曲名 <span>风吹荷叶</span><span>03:24</span>");
    case "canvas":
      return row("荷塘　⟶　录音　⟶　混音");
    case "interactive":
      return row(
        '节拍 <progress value="60" max="100" style="width:42%"></progress> 96 bpm',
      );
    case "read":
      return "<p>那只" + text + "。</p>" + next;
    default:
      return '<p class="touched">那只' + pick + "。</p>" + next;
  }
}

function model(ios, proposal) {
  const spec = scenes[scene];
  let actions = ios
    ? proposal
      ? spec.proposedIos
      : spec.ios
    : proposal
      ? spec.proposedMac
      : spec.mac;
  let caption = "",
    dock = false,
    top = actions;
  if (!ios) {
    if (isText() && proposal && el("mode").value === "direct")
      top = actions.replace("align", directions);
    caption = actions.startsWith(":")
      ? "块内工具行"
      : actions
        ? proposal
          ? el("radius").value === "22"
            ? "全圆端"
            : el("radius").value + " px 圆角"
          : "9 px 圆角"
        : scene === "read"
          ? "阅读"
          : "沿用块菜单";
    if (scene === "caret")
      caption = proposal ? "¶ 菜单增加段落对齐" : "¶ 菜单无段落对齐";
    if (scene === "table") caption = "行列手柄与块菜单";
  } else {
    if (finished && proposal)
      return { top: "", dock: "", caption: "退出编辑", keys: false };
    const formula = ["formula", "inline"].includes(scene);
    if (proposal && formula && editingFormula) actions = "source";
    const keys = hasInput()
      ? keyboard
      : formula && (!proposal || editingFormula);
    dock =
      !!actions && !actions.startsWith(":") && (proposal || scene !== "image");
    if (dock) top = "";
    if (!proposal && scene === "code") {
      dock = true;
      actions = home;
    }
    caption = !actions
      ? "无编辑栏"
      : dock
        ? keys
          ? "键盘上方"
          : "正文底边"
        : "块内工具行";
    if (!proposal && scene === "image") caption = "图片旁浮栏 · 14 pt 圆角";
    if (!proposal && scene === "code") caption = "块内工具行与通用格式栏";
    if (!proposal && scene === "backspace") caption = "仍显示文字工具";
    if (formula && keys) caption = "输入 LaTeX · 实时预览";
    if (scene === "link") caption = "链接面板 · 动作摘录";
    if (!proposal && !keys && hasInput()) {
      caption = "点收键盘后退出编辑";
      dock = false;
    }
    if (proposal && dock && !keys) caption += " · 无键盘";
    return { top, dock: dock ? actions : "", caption, keys };
  }
  return { top, caption };
}
function figure(ios, proposal) {
  const { top, caption, dock, keys } = model(ios, proposal);
  const [, width, , rail] = poses[+el("pose").value];
  const railHTML =
    ios && rail
      ? '<div class="rail" aria-hidden="true"><span>' +
        glyph("more", 21) +
        "</span><span>" +
        glyph("plus", 21) +
        "</span></div>"
      : "";
  const keyHTML = keys
    ? '<div class="keys" aria-hidden="true">' +
      [..."QWERTYUIOP"].map((c) => "<span>" + c + "</span>").join("") +
      "</div>"
    : "";
  const direction = proposal ? align : isPhoto() ? "center" : "left";
  const ended =
    ios && ((finished && proposal) || (!proposal && !keys && hasInput()));
  let content = sample(ios, proposal);
  if (ended)
    content = content
      .replaceAll('class="pick"', "")
      .replaceAll('class="caret"', "")
      .replace("illustration focus", "illustration")
      .replace("<i></i>", "");
  return `<figure class="${ios ? "ios" : "mac"} ${proposal ? "proposal" : "current"}">
    <figcaption><b>${proposal ? "当前" : "调整前"}</b>${caption}</figcaption>
    <div class="screen"><div class="mock" data-rail="${ios ? rail : ""}" style="--gap:${width === 425 ? 1 : 4}px;--align:${direction};${ios ? "width:" + width + "px" : ""}">
      ${railHTML}<div class="sketch">${bar(top, ios, proposal)}
      <div class="copy">${content}</div></div>
      ${ios ? '<div class="docking">' + bar(dock, ios, proposal, true) + "</div>" : ""}${keyHTML}
    </div></div>
  </figure>`;
}
function fit() {
  for (const screen of document.querySelectorAll(".screen")) {
    const mock = screen.firstElementChild;
    const scale = Math.min(1, screen.clientWidth / mock.offsetWidth);
    mock.style.transformOrigin = "top left";
    mock.style.transform = "scale(" + scale + ")";
    screen.style.height = Math.ceil(mock.offsetHeight * scale) + "px";
  }
}
function render() {
  closeChoices();
  const { name, scope, rule } = scenes[scene];
  el("scene").textContent = name + " · 操作栏";
  el("picker").value = scene;
  el("scope").textContent = scope;
  el("rule").textContent = rule;
  document
    .querySelectorAll("[data-scene]")
    .forEach((b) => b.setAttribute("aria-pressed", b.dataset.scene === scene));
  el("layout").hidden = !isText();
  el("radius").disabled =
    !scenes[scene].proposedMac || scenes[scene].proposedMac.startsWith(":");
  document.body.style.setProperty("--corner", el("radius").value + "px");
  el("desktop").innerHTML = figure(false, false) + figure(false, true);
  el("mobile").innerHTML = figure(true, false) + figure(true, true);
  el("keyboard").hidden = !hasInput() && !finished;
  el("keyboard").textContent = finished
    ? "重新选中"
    : keyboard
      ? "收起键盘"
      : "显示键盘";
  const [, w, h] = poses[+el("pose").value];
  el("explain").textContent =
    w +
    " × " +
    h +
    " pt　" +
    (finished
      ? "点「重新选中」恢复演示。"
      : isText()
        ? "Duo 选字后保留粗斜体、下划线和删除线。点对齐图标选方向，行内代码、链接、清除和公式收进更多。"
        : scenes[scene].proposedIos
          ? "底栏按当前对象更换动作。右端收键盘或完成，原生编辑面板打开时接替底栏。"
          : "保留内容自身的阅读和交互方式。");
  fit();
}
function notify(text) {
  clearTimeout(timer);
  el("message").hidden = false;
  el("message").textContent = text;
  timer = setTimeout(() => (el("message").hidden = true), 2100);
}
function closeChoices() {
  el("choices").hidden = true;
  menuAnchor?.setAttribute("aria-expanded", "false");
  menuAnchor = null;
}
function choices(b, options) {
  const pop = el("choices");
  closeChoices();
  menuAnchor = b;
  b.setAttribute("aria-expanded", "true");
  const ios = !!b.closest(".ios");
  pop.innerHTML = options
    .map(
      ([key, title]) =>
        `<button class="${ios ? "mobileItem" : ""}" data-option="${key}">${icons[key] ? glyph(key) : ""}${title}${key === align ? "<span>✓</span>" : ""}</button>`,
    )
    .join("");
  pop.hidden = false;
  const r = b.getBoundingClientRect();
  pop.style.left =
    Math.max(
      6,
      Math.min(
        innerWidth - pop.offsetWidth - 6,
        r.left + r.width / 2 - pop.offsetWidth / 2,
      ),
    ) + "px";
  pop.style.top =
    Math.max(
      4,
      r.bottom + pop.offsetHeight + 8 < innerHeight && !ios
        ? r.bottom + 6
        : r.top - pop.offsetHeight - 6,
    ) + "px";
  pop.querySelector("button").focus({ preventScroll: true });
}
function act(b, k) {
  const proposed = !!b.closest(".proposal");
  const ios = !!b.closest(".ios");
  if (
    ios &&
    proposed &&
    ["formula", "inline"].includes(scene) &&
    ["edit", "finish"].includes(k)
  ) {
    editingFormula = k === "edit";
    render();
    return;
  }
  if (k === "hide") {
    keyboard = false;
    render();
    return;
  }
  if (k === "done" && ios && proposed && scene !== "link") {
    finished = true;
    render();
    return;
  }

  if (k === "block" && !proposed)
    return notify("现有块菜单可以转换类型、移动或删除，没有段落对齐。");
  if (["block", "align"].includes(k))
    return choices(
      b,
      directions.split(" ").map((key) => [key, label(key)]),
    );
  if (k === "row" || k === "column")
    return choices(
      b,
      (k === "row"
        ? "在上方插入 在下方插入 删除行"
        : "在左侧插入 在右侧插入 删除列"
      )
        .split(" ")
        .map((s) => [s, s]),
    );
  if (k === "more")
    return choices(
      b,
      (extra[scene] || extra.text).split(" ").map((s) => [s, s]),
    );
  if (k === "table" && scene === "table")
    return choices(
      b,
      (proposed
        ? "表头行 表头列"
        : "表头行 表头列 拷贝表格 共享表格 转换为文本 删除表格"
      )
        .split(" ")
        .map((s) => [s, s]),
    );
  if (proposed && directions.split(" ").includes(k)) {
    align = k;
  } else if (
    proposed &&
    isText() &&
    ["bold", "italic", "underline", "strike", "code", "clear"].includes(k)
  ) {
    if (k === "clear") styles.clear();
    else if (styles.has(k)) styles.delete(k);
    else styles.add(k);
  } else
    return notify(
      (icons[k] ? toolLabel(k) : k) +
        " · " +
        (proposed ? "仅展示入口" : "调整前样稿保持不变"),
    );
  render();
  const panel = document.querySelector(ios ? ".ios.proposal" : ".mac.proposal");
  (
    panel.querySelector('[data-tool="' + k + '"]') ||
    panel.querySelector(
      '[data-tool="align"],[data-tool="block"],[data-tool="more"]',
    )
  )?.focus({ preventScroll: true });
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b?.dataset.option && menuAnchor) {
    const anchor = menuAnchor;
    const k = b.dataset.option;
    closeChoices();
    anchor.focus({ preventScroll: true });
    act(anchor, { 清除文字格式: "clear", 行内代码: "code" }[k] || k);
    return;
  }
  const same = b && b === menuAnchor;
  closeChoices();
  if (!same && b?.dataset.tool) act(b, b.dataset.tool);
  if (
    !b &&
    !finished &&
    e.target.matches(".ios.proposal :is(.sketch, .docking)") &&
    el("mobile").querySelector(".proposal .docking button.end")
  ) {
    keyboard = false;
    finished = true;
    render();
  }
  if (b?.dataset.scene) {
    el("matrix").close();
    choose(b.dataset.scene);
    if (el("scene").getBoundingClientRect().top < 0) window.scrollTo(0, 0);
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && menuAnchor) {
    menuAnchor.focus({ preventScroll: true });
    closeChoices();
  }
});
function inventory() {
  const columns = Array.from(
    el("matrix").querySelectorAll("th"),
    (cell) => cell.textContent,
  );
  el("matrix").querySelector("tbody").innerHTML = Object.entries(scenes)
    .map(([id, { name, mac, ios, proposedMac, proposedIos }]) => {
      const cells = [mac, ios, proposedMac, proposedIos].map((raw, i) => {
        let text =
          raw === "source"
            ? "预览与 LaTeX 输入"
            : raw
              ? raw
                  .replace(":", "")
                  .split(" ")
                  .filter((k) => k !== "|")
                  .map((k) => label(k))
                  .join("、")
              : "—";
        if (id === "collection") text = text.replace("删除", "移除集合");
        if (id === "caret" && i === 0) text = "块菜单，无段落对齐";
        if (id === "table" && i === 1) text = "仅表格可用，其余禁用";
        if (id === "code" && i === 1) text += "，另有文字栏";
        if (id === "caret" && i === 2) text = "¶ 菜单增加对齐";
        if (id === "table" && i % 2 === 0) text = "行列手柄、块菜单";
        if (id === "interactive") text = text.replace("行内代码", "编辑 DSL");
        if (id === "canvas") text = text.replace("预览", "自动尺寸");
        if (id === "collection") text = text.replace("预览", "索引页");
        if (id === "table" && i === 3) text = text.replace("表格", "表格操作");
        if (id === "image" && i === 1) text = "图旁 · " + text;
        if (i === 3 && raw && !raw.startsWith(":")) text = "底栏 · " + text;
        if (i === 3 && raw.includes("more"))
          text += "（" + (extra[id] || extra.text).replaceAll(" ", "、") + "）";
        return `<td data-title="${columns[i + 1]}">${text}</td>`;
      });
      return (
        '<tr><td><button data-scene="' +
        id +
        '">' +
        name +
        "</button></td>" +
        cells.join("") +
        "</tr>"
      );
    })
    .join("");
}
for (const [group, ids] of Object.entries(groups)) {
  el("types").insertAdjacentHTML(
    "beforeend",
    "<b>" +
      group +
      "</b>" +
      ids
        .map(
          (id) =>
            '<button data-scene="' +
            id +
            '">' +
            (id === "caret" ? "" : glyph(scenes[id].icon, 16)) +
            scenes[id].name +
            "</button>",
        )
        .join(""),
  );
  for (const id of ids) el("picker").add(new Option(scenes[id].name, id));
}
poses.forEach(([name], i) => el("pose").add(new Option(name, i)));
for (const id of ["mode", "radius", "pose"]) el(id).onchange = render;
el("picker").onchange = (e) => choose(e.target.value);
el("keyboard").onclick = () => {
  keyboard = finished ? hasInput() : !keyboard;
  finished = false;
  render();
};
el("reset").onclick = () => {
  el("mode").selectedIndex = el("radius").selectedIndex = 0;
  choose(scene);
};
el("theme").onclick = () => document.documentElement.classList.toggle("dark");
el("list").onclick = () => {
  el("matrix").showModal();
  el("matrix").scrollTop = 0;
};
el("closeList").onclick = () => el("matrix").close();
window.addEventListener("resize", () => {
  closeChoices();
  fit();
});
window.addEventListener("scroll", closeChoices);
window.addEventListener("hashchange", () => {
  if (location.hash.slice(1) !== scene) choose(location.hash.slice(1));
});
inventory();
choose(location.hash.slice(1));
document.fonts.ready.then(fit);
