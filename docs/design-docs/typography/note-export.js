const byId = (id) => document.getElementById(id);
const shapes = {
  share: "M12 15V2M7 7l5-5 5 5M4 11v10h16V11",
  send: "M21 3 3 10.5l7.3 3.2L13.5 21 21 3ZM10.3 13.7 21 3",
  more: "M4 12h.1M12 12h.1M20 12h.1",
  file: "M5 2h9l5 5v15H5zM14 2v6h5M9 12h6m-6 4h6",
  plus: "M4 12h16M12 4v16",
  move: "M4 4v9q0 2 2 2h14m-5-5 5 5-5 5",
  folder: "M2 18V5h7l2 3h9v3M2 19l4-8h16l-4 8z",
  history: "M3 5v5h5M3 10a9 9 0 1 1 2 8M12 7v5l3 2",
  photo: "M3 3h18v18H3zM3 17l5-5 4 4 5-6 4 5M9 8h.2",
  list: "M3 6h18M3 12h13M3 18h8",
  bin: "M3 6h18m-12 0V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  download: "M12 2v13M7 10l5 5 5-5M4 15v6h16v-6",
  next: "M9 6l6 6-6 6",
  back: "m14 6-6 6 6 6",
  check: "M4 12l5 5L20 6",
  x: "M6 6l12 12M18 6 6 18",
};
const priorIcon = (name) =>
  `<svg class="glyph" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name === "more" ? 3.5 : 1.75}" stroke-linecap="round" stroke-linejoin="round"><path d="${shapes[name]}"/></svg>`;
const params = new URLSearchParams(location.search);
const singleRow = !params.has("first") && !params.has("double");
const sdkNames = {
  html: "Code",
  epub: "BookOpen",
  pdf: "FileText",
  md: "Text",
  download: "Download",
  share: "Share",
  send: "Send",
  more: "MoreHorizontal",
  info: "Info",
  lock: "Lock",
  link: "Link2",
  settings: "SlidersHorizontal",
  history: "History",
  file: "FileText",
  photo: "Image",
  plus: "Plus",
  move: "CornerDownRight",
  list: "SlidersHorizontal",
  folder: "FolderOpen",
  next: "ChevronRight",
  bin: "Trash2",
  check: "Check",
  down: "ChevronDown",
  clip: "Paperclip",
};
function icon(name) {
  if (!singleRow) return priorIcon(name);
  const svg = toolbarSDK[sdkNames[name]];
  return svg.replace("<svg ", '<svg class="glyph" ');
}
const formats = { html: "HTML", pdf: "PDF", epub: "EPUB", md: "Markdown" };
let format = "epub",
  manual,
  screen = "panel",
  preview = false;
const scenario = byId("scenario");
function menu(proposal) {
  const row = (key, label, extra = "") =>
    `<div class="line ${key === "bin" ? "danger" : ""}">${icon(key)}${label}${extra}</div>`;
  return `<div class="pop">${row("file", "页面视图", "<small>文稿</small>" + icon("next"))}<hr>
  ${row("plus", "新建子文稿")}${row("move", "移动到…")}${row("folder", "在 Finder 中显示")}${row("folder", "打开子文稿目录")}<hr>
  ${row("history", "版本历史")}${proposal ? `<button class="line highlight" id="export">${icon("download")}导出…</button>` : ""}
  ${row("photo", "批量压缩图片…")}${row("list", "显示文稿属性", '<span class="switch"></span>')}<hr>${row("bin", "删除文稿")}</div>`;
}
function result(type) {
  const images = scenario.value !== "text",
    other = scenario.value === "mixed";
  const originals = other && (manual ?? ["md", "html"].includes(type));
  const assets = images && (type === "md" || (type === "html" && originals));
  const zip = originals || assets;
  const filename = "湖边来信." + type;
  return {
    other,
    originals,
    zip,
    name: zip ? "湖边来信.zip" : filename,
    files: [
      filename,
      ...(assets ? ["assets/北岸.jpg"] : []),
      ...(originals ? ["files/船期.csv", "files/湖声.m4a"] : []),
    ],
  };
}
function fillSample(frame) {
  frame.replaceChildren(byId("sample").content.cloneNode(true));
  frame.querySelector("figure").hidden = scenario.value === "text";
  if (scenario.value === "mixed")
    frame.querySelector(".files").innerHTML = ["船期.csv", "湖声.m4a"]
      .map((f) => `<div class="file">${icon("file")}${f}</div>`)
      .join("");
}
function showFiles() {
  const r = result(format);
  byId("filename").textContent = r.name;
  byId("previewStatus").textContent = preview
    ? "模拟系统保存 · 未写入文件"
    : "预计保存 · " + formats[format];
  const items = r.zip
    ? ["解压后", ...r.files]
    : ["单文件", scenario.value === "text" ? "纯文字" : "内含图片和图注"];
  byId("contents").replaceChildren(
    ...items.map((text) => {
      const span = document.createElement("span");
      span.textContent = text;
      return span;
    }),
  );
}
byId("theme").onclick = (e) => {
  e.currentTarget.textContent = document.documentElement.classList.toggle(
    "dark",
  )
    ? "浅色"
    : "深色";
};
if (new URLSearchParams(location.search).has("first")) {
  function panel() {
    const r = result(format);
    const rows = Object.entries(formats)
      .map(
        ([key, label]) =>
          `<button class="option" data-format="${key}" aria-pressed="${key === format}">${label}<span>${result(key).zip ? "ZIP" : "." + key}</span><i class="tick">${key === format ? icon("check") : ""}</i></button>`,
      )
      .join("");
    return `<div class="pop panel" role="dialog" aria-label="导出文稿">
  <div class="action"><button class="icon" id="back" aria-label="返回文稿操作">${icon("back")}</button><b>导出</b><button class="icon push" id="close" aria-label="关闭">${icon("x")}</button></div>
  ${rows}<hr>
  ${
    r.other
      ? `<label class="check"><input type="checkbox" id="originals" ${r.originals ? "checked" : ""}>附带 2 个文件原件</label>
  <p class="detail">${r.originals ? "图片随正文导出，另附 CSV 和音频原件。" : "保留图片。CSV 和音频仅显示文件名。"}</p>`
      : ""
  }
  <div class="save"><span>${r.name}</span><button class="primary" id="save">导出…</button></div></div>`;
  }
  function draw(target) {
    for (const id of ["current", "proposal"]) {
      const frame = byId(id),
        proposed = id === "proposal";
      const open = proposed
        ? screen
        : frame.querySelector(".bar button")?.ariaExpanded === "false"
          ? ""
          : "menu";
      fillSample(frame);
      const bar = frame.querySelector(".bar");
      bar.insertAdjacentHTML(
        "beforeend",
        `<span class="tool">${icon("share")}</span><span class="tool">${icon("send")}</span><button aria-label="文稿操作" aria-expanded="${!!open}">${icon("more")}</button>`,
      );
      if (open)
        frame.insertAdjacentHTML(
          "beforeend",
          open === "panel" ? panel() : menu(proposed),
        );
      const trigger = bar.querySelector("button");
      trigger.onclick = () => {
        if (proposed) {
          screen = open === "menu" ? "" : "menu";
          draw(screen ? "#export" : "#proposal .bar button");
        } else {
          trigger.ariaExpanded = String(!open);
          draw("#current .bar button");
        }
      };
    }
    showFiles();
    if (target) document.querySelector(target)?.focus({ preventScroll: true });
  }
  byId("proposal").addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn || btn.closest(".bar")) return;
    preview = false;
    if (btn.dataset.format) {
      format = btn.dataset.format;
      draw(`[data-format="${format}"]`);
    } else if (btn.id === "export") {
      screen = "panel";
      draw('[aria-pressed="true"]');
    } else if (btn.id === "back") {
      screen = "menu";
      draw("#export");
    } else {
      preview = btn.id === "save";
      screen = "";
      draw("#proposal .bar button");
    }
  });
  byId("proposal").addEventListener("change", (e) => {
    if (e.target.id === "originals") {
      manual = e.target.checked;
      preview = false;
      draw("#originals");
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (byId("current").contains(e.target)) {
      if (byId("current").querySelector(".pop"))
        byId("current").querySelector("button").click();
      return;
    }
    screen = screen === "panel" ? "menu" : "";
    draw(screen ? "#export" : "#proposal .bar button");
  });
  function reset() {
    manual = undefined;
    preview = false;
    screen = "panel";
    format = "epub";
    byId("current").replaceChildren();
    draw();
  }
  scenario.onchange = reset;
  byId("reset").onclick = () => {
    scenario.value = "mixed";
    reset();
  };
  reset();
}
