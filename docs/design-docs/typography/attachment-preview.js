"use strict";
const byId = (id) => document.getElementById(id);
const pose = byId("pose"),
  sample = byId("sample"),
  mode = byId("mode"),
  fail = byId("fail");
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
const rows = [
  ["出发", "抵达", "船名", "码头", "余票"],
  ["07:10", "07:45", "白鹭", "北堤", "12"],
  ["08:40", "09:15", "青屿", "北堤", "6"],
  ["10:20", "10:55", "飞鱼", "东港", "24"],
  ["13:00", "13:35", "白鹭", "北堤", "19"],
];
const table =
  '<div class="scroller"><table>' +
  rows
    .map((row, i) => {
      const cell = i ? "td" : "th";
      return (
        "<tr>" +
        row.map((x) => "<" + cell + ">" + x + "</" + cell + ">").join("") +
        "</tr>"
      );
    })
    .join("") +
  "</table></div>";
const prose =
  '<div class="prose"><b>北堤候船室</b>从车站沿着海岸走十分钟。白塔对面有一家面包店，七点半开门。</div>';
const samples = [
  [
    "渡轮时刻.csv",
    "2 KB",
    table,
    "CSV · TSV",
    "首行作表头，宽表横滑，长表在块内滚动。超过 100 行、32 列或取样范围时提示部分预览。",
  ],
  [
    "航班安排.xlsx",
    "18 KB",
    '<div class="media">去程　　返程</div>' + table,
    "Excel",
    "沿用桌面工作表切换与只读表格，单元格不进入正文编辑器。",
  ],
  [
    "登船须知.pdf",
    "128 KB",
    '<div style="background:white;color:#222">' +
      prose +
      '<div class="prose">登船口在开船前五分钟关闭。<br><br>北堤客运站　·　1 / 3</div></div>',
    "PDF",
    "Duo 用原生绘制的页面按需展示，保留纸张原色。打开原件可用 PDFKit 缩放。桌面沿用 PDF.js。",
  ],
  [
    "出行清单.md",
    "1 KB",
    prose,
    "Markdown · TXT · 日志",
    "短文直接读。Markdown 可切回原文，不打开附件里的外部资源。",
  ],
  [
    "航次.json",
    "340 B",
    '<pre>▾ { 3 }\n    pier    "北堤"\n    ship    "青屿"\n    seats   6</pre>',
    "JSON · 代码",
    "结构化数据可展开，代码保留高亮。长按可切回原文。",
  ],
  [
    "候船指南.docx",
    "27 KB",
    prose,
    "Word · EPUB",
    "提取可读段落，电子书连续阅读。复杂排版以原件为准。",
  ],
  [
    "岛屿介绍.pptx",
    "96 KB",
    '<div class="cover">沿着海岸走<br>North Pier</div>',
    "PowerPoint",
    "按页阅读，保留文件中的配色和图片。",
  ],
  [
    "码头广播.m4a",
    "1.3 MB",
    '<div class="media">▶　0:00<i></i>2:14</div>',
    "音频 · 视频",
    "播放控件直接操作，不自动播放。长按附件可从底栏打开原件。",
  ],
  [
    "沿岸步道.gpx",
    "26 KB",
    '<svg class="route" viewBox="0 0 320 140"><path d="M22 115L49 82L63 85L84 54L111 72L132 64L152 76L193 40L213 59L272 22L294 36" stroke="currentColor" fill="none" stroke-width="3"/><circle cx="22" cy="115" r="5" fill="currentColor"/></svg>',
    "GPX · GeoJSON · KML",
    "离线显示轨迹，无在线地图请求。",
  ],
  [
    "旅行材料.zip",
    "214 KB",
    "<pre>渡轮时刻.csv\n登船须知.pdf\n出行清单.md</pre>",
    "ZIP",
    "只列目录，不解压到磁盘。",
  ],
  [
    "旅行材料.7z",
    "160 KB",
    "<pre>渡轮时刻.csv\n出行清单.md</pre>",
    "7z",
    "桌面由本机进程列目录。Duo 保留原件卡片，仍可打开和共享。",
  ],
];
for (const [label] of poses) pose.add(new Option(label));
for (const [name] of samples) sample.add(new Option(name));
const icon = (d) =>
  '<svg viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  d +
  '"/></svg>';
const file = icon("M5 2h9l5 5v15H5ZM14 2v6h5M9 12h6M9 16h6");
const eye = icon(
  "M2 12Q12 -3 22 12Q12 27 2 12ZM15 12a3 3 0 1 0-6 0a3 3 0 1 0 6 0",
);
const dialog = document.querySelector("dialog");
let selected = false,
  timer;
function resize() {
  const [, w, top] = poses[pose.selectedIndex];
  const { metrics, insets } = baseline;
  const width = Math.min(
    metrics.column.duo,
    w - insets.gutter - (top ? insets.gutter : 48 + 24 + 2 * insets.railGutter),
  );
  for (const id of ["mac", "current", "next"]) {
    const el = byId(id),
      target = id === "mac" ? metrics.column.desktop : width;
    el.style.width = target + "px";
    el.style.zoom = Math.min(
      1,
      (el.parentElement.clientWidth -
        2 * parseFloat(getComputedStyle(el.parentElement).paddingLeft)) /
        target,
    );
  }
}
function render() {
  const [name, size, content, topic, hint] = samples[sample.selectedIndex];
  const fallback = fail.checked || name.endsWith(".7z");
  const meta = name.split(".").pop().toUpperCase() + " · " + size;
  mode.disabled = fallback;
  byId("topic").textContent = topic;
  byId("hint").textContent = fail.checked
    ? "解析失败时退回文件卡片。轻点仍能查看或共享原件，读取失败可重试。"
    : hint;
  byId("viewLabel").textContent =
    "初版 · " + (fallback ? "保留卡片" : mode.value);
  for (const id of ["mac", "current", "next"]) {
    const el = byId(id),
      next = id === "next";
    const view =
      id === "mac"
        ? fail.checked
          ? 1
          : 0
        : next && !fallback
          ? mode.selectedIndex
          : 1;
    const card =
      '<div class="card ' +
      (view === 2 ? "inline" : "") +
      '">' +
      file +
      "<span>" +
      name +
      (view === 2 ? "" : "<small>" + meta + "</small>") +
      "</span>" +
      icon("M9 6L15 12L9 18") +
      "</div>";
    el.innerHTML =
      '<h4>去岛上的第一天</h4>避开早班船，我们在北堤碰面。<div role="button" tabindex="0" class="block" aria-label="' +
      name +
      '">' +
      (view === 0 ? '<div class="content">' + content + "</div>" : card) +
      "</div>上岸后沿海走，午饭前到白塔。";
    const block = el.querySelector(".block");
    function open(original) {
      dialog.querySelector("strong").textContent = name + " · " + size;
      byId("large").innerHTML = original ? card : content;
      dialog.querySelector("p").textContent = original
        ? "原件入口示意。产品中打开原生预览，可共享或交给其他应用。"
        : "放大阅读示意。点完成返回原来的位置。";
      dialog.showModal();
    }
    block.onclick = () =>
      open(id === "current" || fail.checked || (next && fallback));
    block.onkeydown = (e) => {
      if (["Enter", " "].includes(e.key)) {
        e.preventDefault();
        block.click();
      }
    };
    if (!next) continue;
    block.onpointerdown = (e) => {
      const { clientX: x, clientY: y } = e;
      timer = setTimeout(() => {
        selected = true;
        render();
      }, 480);
      block.onpointermove = (m) => {
        if (Math.hypot(m.clientX - x, m.clientY - y) > 8) clearTimeout(timer);
      };
    };
    block.onpointercancel =
      block.onpointerup =
      block.onpointerleave =
        () => clearTimeout(timer);
    if (!selected) continue;
    block.style.outline = "2px solid #4d90fa";
    const dock = document.createElement("div");
    dock.className = "dock";
    el.append(dock);
    const add = (label, html, action, active = false) => {
      const b = document.createElement("button");
      b.title = label;
      b.setAttribute("aria-label", label);
      b.innerHTML = html;
      b.onclick = action;
      if (active) b.setAttribute("aria-pressed", "true");
      dock.append(b);
    };
    add("打开原件", eye, () => open(true));
    if (!fallback)
      Array.from(mode.options).forEach(({ text }, i) =>
        add(
          text,
          icon(
            [
              "M3 5h18v14H3z M7 9h10v6H7z",
              "M3 4h18v16H3z M3 12h18",
              "M4 5h16M4 10h10M4 15h16M4 20h10",
            ][i],
          ),
          () => {
            mode.selectedIndex = i;
            render();
          },
          mode.selectedIndex === i,
        ),
      );
    if (!fallback && mode.selectedIndex === 0 && /\.(md|json)$/.test(name)) {
      add("原文", icon("M7 7L2 12L7 17M17 7L22 12L17 17M14 4L10 20"), () => {
        const raw = name.endsWith("md")
          ? "## 北堤候船室\n\n从车站沿着海岸走十分钟。白塔对面有一家面包店，七点半开门。"
          : JSON.stringify({ pier: "北堤", ship: "青屿", seats: 6 }, null, 2);
        const box = block.querySelector(".content");
        if (box.dataset.raw) {
          render();
          return;
        }
        box.dataset.raw = "true";
        const pre = document.createElement("pre");
        pre.textContent = raw;
        box.replaceChildren(pre);
        dock.lastElementChild.previousElementSibling.setAttribute(
          "aria-pressed",
          "true",
        );
      });
    }
    add("完成", "✓", () => {
      selected = false;
      render();
    });
  }
  byId("select").textContent = selected ? "结束选择" : "模拟长按附件";
  resize();
}
for (const input of [mode, pose, sample, fail]) input.onchange = render;
byId("select").onclick = () => {
  selected = !selected;
  render();
};
byId("theme").onclick = (e) =>
  e.currentTarget.setAttribute(
    "aria-pressed",
    document.documentElement.classList.toggle("dark"),
  );
window.addEventListener("resize", resize);
render();
