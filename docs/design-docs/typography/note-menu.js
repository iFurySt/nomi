const names = {
  more: ["Note actions", "文稿操作"],
  view: ["Page view", "页面视图"],
  document: ["Document", "正文"],
  collection: ["Collection", "集合"],
  canvas: ["Canvas", "画布"],
  add: ["Add view", "添加视图"],
  create: ["New subnote", "新建子文稿"],
  move: ["Move to…", "移动到…"],
  history: ["Version history", "版本历史"],
  compress: ["Compress images…", "批量压缩图片…"],
  finder: ["Finder", "Finder"],
  reveal: ["Show in Finder", "在 Finder 中显示"],
  folder: ["Open subnotes folder", "打开子文稿目录"],
  properties: ["Show note properties", "显示文稿属性"],
  shortProp: ["Properties", "文稿属性"],
  remove: ["Delete note", "删除文稿"],
  shortDelete: ["Delete", "删除"],
};
const tools = ["create", "move", "history", "compress"];
const views = ["document", "collection", "canvas"];
const frames = [...document.querySelectorAll(".window")];
let zh = false,
  props = true,
  current = "document";
const text = (key) => names[key][Number(zh)];
const shortcut = (key) =>
  `<button class="icon" data-key="${key}" aria-label="${text(key)}">${icon(key)}</button>`;
function row(key, glyph = key, label = key, extra = "", attrs = "") {
  return `<button class="command ${key === "remove" ? "danger" : ""}" aria-label="${text(key)}" data-key="${key}" ${attrs}>${icon(glyph)}<span class="name">${text(label)}</span>${extra}</button>`;
}
function render() {
  frames.forEach((frame, compact) => {
    frame.replaceChildren(
      document.getElementById("sample").content.cloneNode(true),
    );
    frame
      .querySelector(".bar")
      .insertAdjacentHTML(
        "beforeend",
        `<span class="icon">${icon("share")}</span><span class="icon">${icon("plane")}</span>${shortcut("more")}`,
      );
    frame
      .querySelector("[data-key=more]")
      .setAttribute("aria-expanded", "true");
    const more = 'aria-haspopup="true" aria-expanded="false"';
    const view = row(
      "view",
      current,
      compact ? current : "view",
      (compact ? "" : `<small>${text(current)}</small>`) + icon("next"),
      more,
    );
    const properties = row(
      "properties",
      "properties",
      compact ? "shortProp" : "properties",
      '<span class="toggle"></span>',
      `role="switch" aria-checked="${props}"`,
    );
    const remove = row("remove", "remove", compact ? "shortDelete" : "remove");
    const pop = frame.querySelector(".pop");
    pop.innerHTML = compact
      ? `<div class="quick">${tools.map(shortcut).join("")}</div><hr>${view}${row("finder", "folder", "finder", icon("next"), more)}${properties}<hr>${remove}`
      : view +
        "<hr>" +
        row("create") +
        row("move") +
        row("reveal", "folder") +
        row("folder") +
        "<hr>" +
        row("history") +
        row("compress") +
        properties +
        "<hr>" +
        remove;
  });
}
function closeSub(frame) {
  frame.querySelector(".fly")?.remove();
  frame
    .querySelector(".pop [aria-expanded=true]")
    ?.setAttribute("aria-expanded", "false");
}
function openSub(frame, target) {
  const key = target.dataset.key;
  if (target.getAttribute("aria-expanded") === "true") return;
  closeSub(frame);
  const fly = document.createElement("div");
  fly.className = "fly";
  fly.style.top = target.offsetTop - 6 + "px";
  fly.innerHTML =
    key === "finder"
      ? row("reveal", "document") + row("folder")
      : views
          .map((k) => row(k, k, k, k === current ? icon("check") : ""))
          .join("") +
        "<hr>" +
        row("add", "create");
  target.setAttribute("aria-expanded", "true");
  frame.querySelector(".pop").append(fly);
  if (fly.getBoundingClientRect().left < frame.getBoundingClientRect().left)
    fly.style.right = "0";
}
for (const frame of frames) {
  frame.onclick = (e) => {
    const target = e.target.closest("[data-key]");
    const key = target?.dataset.key;
    const pop = frame.querySelector(".pop");
    const trigger = frame.querySelector("[data-key=more]");
    frame.querySelector(".status").textContent = "";
    if (!key || key === "more") {
      closeSub(frame);
      pop.hidden = !key || !pop.hidden;
      trigger.setAttribute("aria-expanded", String(!pop.hidden));
      return;
    }
    if (key === "view" || key === "finder") {
      openSub(frame, target);
      return;
    }
    if (views.includes(key)) {
      current = key;
      render();
      return;
    }
    closeSub(frame);
    if (key === "properties") {
      props = !props;
      for (const el of document.querySelectorAll("[data-key=properties]"))
        el.setAttribute("aria-checked", String(props));
      return;
    }
    frame.querySelector(".status").textContent =
      (zh ? "演示 · " : "Demo · ") + text(key);
  };
  frame.onpointerover = (e) => {
    const target = e.target.closest("[data-key]");
    if (!target || target.closest(".fly")) return;
    if (target.getAttribute("aria-haspopup")) openSub(frame, target);
    else closeSub(frame);
  };
  frame.onkeydown = (e) => {
    const target = e.target.closest("[data-key]");
    if (!target) return;
    const inside = target.closest(".fly");
    const sub = frame.querySelector(".pop [aria-expanded=true]");
    const items = [
      ...(inside || frame.querySelector(".pop")).querySelectorAll("button"),
    ].filter((x) => inside || !x.closest(".fly"));
    if (e.key === "Escape" || (e.key === "ArrowLeft" && inside)) {
      if (sub) {
        closeSub(frame);
        sub.focus();
      } else {
        const trigger = frame.querySelector("[data-key=more]");
        if (!frame.querySelector(".pop").hidden) trigger.click();
        trigger.focus();
      }
    } else if (e.key === "ArrowRight" && target.hasAttribute("aria-haspopup")) {
      openSub(frame, target);
      frame.querySelector(".fly button").focus();
    } else if (
      e.key === "ArrowDown" ||
      e.key === "ArrowUp" ||
      (target.closest(".quick") && ["ArrowLeft", "ArrowRight"].includes(e.key))
    ) {
      if (!inside) closeSub(frame);
      const step = ["ArrowDown", "ArrowRight"].includes(e.key) ? 1 : -1;
      items[
        (items.indexOf(target) + items.length + step) % items.length
      ].focus();
    } else return;
    e.preventDefault();
  };
}
document.getElementById("language").onclick = (e) => {
  zh = !zh;
  e.target.textContent = zh ? "English" : "中文";
  render();
};
document.getElementById("palette").onclick = () =>
  document.documentElement.classList.toggle("dark");
document.getElementById("reset").onclick = () => {
  props = true;
  current = "document";
  render();
};
render();
