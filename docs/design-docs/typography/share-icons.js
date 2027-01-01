const byId = (id) => document.getElementById(id);
const windows = [...document.querySelectorAll(".window")];
const scenario = byId("scenario");
let english = false,
  open = true,
  expanded = false,
  copied = false,
  timer,
  version = 1;
const t = (zh, en) => (english ? en : zh);
function render() {
  const state = scenario.value,
    live = ["live", "legacy", "fail"].includes(state),
    stop = state === "stop",
    login = state === "login";
  const share = t("分享", "Share"),
    only = t("仅自己可见", "Only you"),
    stopLabel = t("停止分享", "Stop sharing"),
    copy = t("复制链接", "Copy link"),
    done = t("已复制", "Copied"),
    link = t("分享链接", "Share link"),
    create = t("创建并复制链接", "Create and copy link"),
    signIn = t("登录 Nomi", "Sign in to Nomi"),
    cancel = t("取消", "Cancel");
  const status =
    state === "fail"
      ? t(
          "复制失败，请手动复制上方链接。",
          "Copy failed. Select the link above and copy it manually.",
        )
      : state === "off"
        ? t("原链接已失效", "The old link is disabled.")
        : "";
  const address = `<input readonly aria-label="${link}" value="https://nomi.example/s/#winter-walk-demo-${version}">`;
  const scope =
    state !== "legacy"
      ? t(
          "分享正文、支持的图片、交互块、画布和附件原件。属性和子文稿不会分享。",
          "Includes text, supported images, interactive blocks, canvases and original attachments. Properties and subpages stay private.",
        )
      : t(
          "分享标题、正文和支持的图片。属性、子文稿和附件不会分享。",
          "Includes the title, text and supported images. Properties, subpages and attachments stay private.",
        );
  const button = (key, label, content, cls = "", attrs = "") =>
    `<button class="${cls}" title="${label}" aria-label="${label}" data-action="${key}" ${attrs}>${content}</button>`;
  windows.forEach((frame, compact) => {
    frame.replaceChildren(byId("sample").content.cloneNode(true));
    frame
      .querySelector(".bar")
      .insertAdjacentHTML(
        "beforeend",
        button(
          "open",
          share,
          compact ? icon("share") : share,
          compact ? "icon" : "",
          `aria-expanded="${open}"`,
        ) +
          `<span class="icon">${icon("plane")}</span><span class="icon">${icon("more")}</span>`,
      );
    const panel = frame.querySelector(".panel");
    panel.setAttribute("aria-label", share);
    panel.hidden = !open;
    const heading = stop
      ? t("停止分享这篇文稿？", "Stop sharing this note?")
      : live
        ? compact
          ? t("持链接者可阅读", "Anyone with the link")
          : t("持链接的任何人可查看", "Anyone with the link can view")
        : compact && !login
          ? only
          : t("分享只读链接", "Share a read-only link");
    const desc = stop
      ? t(
          "原链接将永久失效。再次分享会生成新链接。",
          "This link will stop working permanently. Sharing again creates a new link.",
        )
      : login
        ? t(
            "请先登录 Nomi 并同步这篇文稿，再创建只读链接。",
            "Sign in to Nomi and sync this note before sharing.",
          )
        : !compact
          ? t(
              "持链接的人无需登录即可阅读标题、正文和支持的图片。后续修改同步后也会显示。属性、子文稿和附件不会分享。",
              "Anyone with the link can read the title, text and supported images without signing in. Synced edits are visible too. Properties, subpages and attachments stay private.",
            )
          : state === "legacy"
            ? t(
                "无需登录，内容随同步更新。",
                "No sign-in required. Synced edits are visible.",
              )
            : t(
                "有链接即可免登录阅读和下载附件原件，内容随同步更新。",
                "Anyone with the link can read synced updates and download attached files without signing in.",
              );
    const controls = stop
      ? button("live", cancel, cancel) +
        button("off", stopLabel, stopLabel, "danger primary")
      : login
        ? button("private", signIn, signIn, "primary")
        : live
          ? compact
            ? `<div class="url">${address}${button("copy", copied ? done : copy, icon(copied ? "check" : "copy"), "icon")}</div>` +
              button("stop", stopLabel, icon("unlink"), "icon danger")
            : button("stop", stopLabel, stopLabel, "danger") +
              button("copy", copy, copied ? "✓ " + done : copy, "primary")
          : (compact || status ? "" : `<small>${only}</small>`) +
            button(
              "create",
              create,
              (compact ? icon("link") : "") + create,
              "primary create",
            );
    const info = compact && !stop && !login;
    panel.innerHTML = `<div class="${compact ? "heading" : "row"}">${compact ? icon(stop ? "unlink" : live ? "link" : "lock") : ""}<b>${heading}</b>${!compact ? button("open", t("关闭", "Close"), "×", "close") : info ? button("info", t("分享范围", "What’s shared"), icon("info"), "icon", `aria-expanded="${expanded}"`) : ""}</div><p>${desc}</p>${info && expanded ? `<small class="info">${scope}</small>` : ""}${live && !compact ? address : ""}${!compact && status ? `<small class="notice">${status}</small>` : ""}<div class="actions">${controls}</div>${compact && status ? `<small class="notice">${status}</small>` : ""}`;
  });
}
let previousLink = "live";
function update(next) {
  if (next === "stop")
    previousLink = scenario.value === "legacy" ? "legacy" : "live";
  if (scenario.value === "stop" && next === "live") next = previousLink;
  clearTimeout(timer);
  open = true;
  expanded = false;
  copied = false;
  if (next === "create") version++;
  if (next === "copy" || next === "create") {
    copied = true;
    next = scenario.value === "legacy" ? "legacy" : "live";
    timer = setTimeout(() => {
      copied = false;
      render();
    }, 1800);
  }
  scenario.value = next;
  render();
}
for (const frame of windows) {
  frame.addEventListener("focusin", (e) => {
    if (e.target.matches("input")) e.target.select();
  });
  frame.onclick = (e) => {
    const action = e.target.closest("button")?.dataset.action;
    if (action === "info") {
      expanded = !expanded;
      render();
      frame.querySelector("[data-action=info]").focus({ preventScroll: true });
    } else if (action === "open" || e.target.closest("article")) {
      open = action === "open" && !open;
      if (scenario.value === "stop") scenario.value = previousLink;
      expanded = false;
      render();
    } else if (action) update(action);
  };
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && open) {
    if (scenario.value === "stop") update("live");
    else {
      open = false;
      render();
    }
  }
});
scenario.onchange = () => update(scenario.value);
byId("palette").onclick = () =>
  document.documentElement.classList.toggle("dark");
byId("language").onclick = (e) => {
  english = !english;
  e.target.textContent = t("English", "中文");
  render();
};
render();
