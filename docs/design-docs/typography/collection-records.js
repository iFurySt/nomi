"use strict";
const get = (id) => document.getElementById(id);
const poses = [
  ["外屏 · 竖向", 466],
  ["外屏 · 左横", 678],
  ["外屏 · 右横", 678],
  ["内屏 · 展开", 951],
  ["内屏 · 倒置", 951],
  ["内屏 · 左转", 669, true],
  ["内屏 · 右转", 669, true],
  ["分屏 · 左", 425],
  ["分屏 · 右", 425],
];
for (const [name] of poses) get("pose").add(new Option(name));
const layouts = ["表格", "列表", "看板"],
  states = ["待安排", "进行中", "已完成"];
const initial = [
  { title: "预约北堤的第一班船", state: 1 },
  { title: "查潮汐时间，留出步行到白塔的时间", state: 0 },
  {
    title: "东港骑行路线",
    state: 2,
    id: "note.east",
    text: "从东港出发，沿海岸骑行三公里，在白塔旁休息。",
  },
];
const children = [
  initial[2],
  {
    title: "民宿地址",
    state: 0,
    id: "note.stay",
    text: "北堤路 16 号，旧邮局对面。",
  },
];
let rows = structuredClone(initial),
  layout = 0;
function resize() {
  const [, width, top] = poses[get("pose").selectedIndex];
  const { insets, metrics } = baseline;
  const target = Math.min(
    metrics.column.duo,
    width - insets.gutter - (top ? insets.gutter : 72 + 2 * insets.railGutter),
  );
  for (const id of ["before", "after"]) {
    const paper = get(id).parentElement;
    get(id).style.width = target + "px";
    get(id).style.zoom = Math.min(
      1,
      (paper.clientWidth -
        2 * parseFloat(getComputedStyle(paper).paddingLeft)) /
        target,
    );
  }
}
function tag(parent, name, text, cls) {
  const node = document.createElement(name);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  parent.append(node);
  return node;
}
function action(parent, label, fn, cls) {
  const el = tag(parent, fn ? "button" : "span", label, cls);
  if (fn) el.onclick = fn;
  return el;
}
function edit(row) {
  if (row?.id) {
    const read = get("read");
    read.querySelector("h2").textContent = row.title;
    read.querySelector("p").textContent = row.text;
    read.showModal();
    return;
  }
  const dialog = get("edit"),
    title = dialog.querySelector("textarea"),
    state = dialog.querySelector("select");
  dialog.querySelector("strong").textContent = row ? "编辑记录" : "新建记录";
  title.value = row?.title ?? "";
  state.selectedIndex = row?.state ?? 0;
  get("remove").hidden = !row;
  get("remove").textContent = "删除记录";
  get("remove").onclick = () => {
    if (get("remove").textContent === "删除记录") {
      get("remove").textContent = "确认删除";
      return;
    }
    rows = rows.filter((item) => item !== row);
    dialog.close();
    render();
  };
  get("cancel").onclick = () => dialog.close();
  dialog.querySelector("form").onsubmit = (event) => {
    event.preventDefault();
    const draft = { title: title.value, state: state.selectedIndex };
    if (row) Object.assign(row, draft);
    else rows.push(draft);
    dialog.close();
    render();
  };
  dialog.showModal();
}
function collection(
  root,
  items,
  { raw = false, subnotes = false, interactive = false } = {},
) {
  const view = raw ? 0 : layout;
  const ordinary = interactive && !subnotes;
  if (!raw) {
    const bar = tag(root, "div", null, "bar");
    const tabs = tag(bar, "div", null, "tabs actions");
    layouts.forEach((name, index) => {
      const tab = action(
        tabs,
        name,
        interactive
          ? () => {
              layout = index;
              render();
            }
          : null,
      );
      tab.setAttribute("aria-pressed", index === view);
    });
    if (ordinary) {
      tag(tabs, "span", "＋");
      tag(bar, "span", "☷", "tool").title = "视图设置";
      const full = get("full");
      const toggle = action(
        bar,
        full.checked ? "↙" : "↗",
        () => {
          full.checked = !full.checked;
          render();
        },
        "tool",
      );
      toggle.title = full.checked ? "显示正文" : "索引页";
    }
    if (!interactive || ordinary)
      action(
        bar,
        subnotes ? "新建子文稿" : "新建",
        interactive && !subnotes ? () => edit() : null,
        "new",
      );
  }
  const region = tag(root, "div", null, "scroll");
  const chip = (parent, item) =>
    tag(parent, "span", states[item.state], "chip c" + item.state);
  const click = (item) => (interactive ? () => edit(item) : null);
  const name = (item) => (item.id ? "▤  " : "") + (item.title || "无标题");
  if (view === 0) {
    const table = tag(region, "table", null, raw ? "raw" : "");
    const head = tag(table, "tr");
    tag(head, "th", subnotes ? "标题" : "事项");
    tag(head, "th", "状态");
    if (ordinary) tag(head, "th", "＋ 添加属性");
    for (const item of items) {
      const tr = tag(table, "tr");
      const title = tag(tr, "td"),
        value = tag(tr, "td");
      if (raw) {
        title.textContent = item.id ? "[[" + item.id + "]]" : item.title;
        value.textContent = item.id ? "" : states[item.state];
      } else {
        action(title, name(item), click(item), item.id ? "linked" : "");
        chip(action(value, null, click(item)), item);
        if (ordinary) tag(tr, "td");
      }
    }
  } else if (view === 1) {
    for (const item of items) {
      const line = action(region, null, click(item), "entry");
      tag(line, "span", name(item), item.id ? "linked" : "");
      chip(line, item);
    }
  } else {
    region.classList.add("lanes");
    states.forEach((state, i) => {
      const lane = tag(region, "div", null, "lane");
      chip(lane, { state: i });
      for (const item of items.filter((r) => r.state === i))
        action(
          lane,
          name(item),
          click(item),
          "entry" + (item.id ? " linked" : ""),
        );
    });
  }
  if (ordinary && view !== 2) action(root, "＋ 新建记录", () => edit(), "more");
}
function render() {
  const variant = get("sample").selectedIndex;
  const [reason, result, hint] = [
    [
      "普通 Markdown 表格",
      "可编辑记录",
      "兼容表格只保存已升级行的文稿 ID。Duo 读取实时标题和属性，切换布局时保留同一组记录。",
    ],
    [
      "错列直属子文稿",
      "按块读取普通记录",
      "正文为空也可能有记录。右侧只展示集合里保存的行，未加入的「民宿地址」不会混进来。",
    ],
    [
      "只剩占位文字",
      "恢复子文稿集合",
      "集合名称与布局名称分开读取。保留旧集合的直属子文稿，点标题仍然打开文稿。",
    ],
    [
      "保留外部编辑",
      "保持原样",
      "正文与兼容表格不一致时，直接显示改过的文字，不用旧记录覆盖。",
    ],
    [
      "整个集合出现蓝框",
      "只高亮当前标签",
      "点任一侧的标签切换布局。Duo 保留选中标签的底色和原生底栏，去掉集合外框。桌面和 Web 保持原样。",
    ],
  ][variant];
  get("reason").textContent = reason;
  get("result").textContent = result;
  get("hint").textContent = hint;
  for (const id of ["before", "after", "mac"]) {
    const root = get(id),
      current = id === "before";
    const full =
      get("full").checked &&
      variant !== 3 &&
      (!current || variant === 1 || variant === 4);
    root.replaceChildren();
    tag(root, "h3", "海岛漫游");
    if (!full) tag(root, "p", "周六出发，周日傍晚回程。");
    if (variant === 3) tag(root, "p", "改乘下午的船，午饭后在北堤集合。");
    else if (current && variant === 2) tag(root, "p", "文稿集合");
    else {
      const subnotes =
        variant === 2 || variant === 4 || (current && variant === 1);
      const box =
        current && variant === 4
          ? tag(root, "div", null, "old-selection")
          : root;
      const title = subnotes ? "旅行资料" : variant === 1 ? "集合" : "行前准备";
      if ((id === "after" && variant !== 1) || box !== root)
        tag(box, "h4", title);
      if (id === "mac" && !full)
        tag(root, "h4", title + "　" + (subnotes ? children : rows).length);
      collection(box, subnotes ? children : rows, {
        raw: current && variant === 0,
        subnotes,
        interactive: id === "after" || box !== root,
      });
    }
    if (!full) tag(root, "p", "记得带上相机和备用电池。");
  }
  resize();
}
get("reset").onclick = () => {
  rows = structuredClone(initial);
  layout = 0;
  render();
};
get("theme").onclick = () => {
  get("theme").textContent = document.documentElement.classList.toggle("dark")
    ? "浅色"
    : "深色";
};
get("sample").onchange = () => {
  layout = 0;
  render();
};
get("full").onchange = render;
get("pose").onchange = resize;
window.addEventListener("resize", resize);
render();
