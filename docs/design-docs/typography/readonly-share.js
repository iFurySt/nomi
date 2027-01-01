const get = (id) => document.getElementById(id);
const clone = (id) => get(id).content.cloneNode(true);
for (const frame of document.querySelectorAll("#author .window")) {
  frame.prepend(clone("barDemo"), clone("sample"));
}
const trigger = document.createElement("button");
trigger.id = "share";
trigger.textContent = "分享";
trigger.setAttribute("aria-controls", "panel");
document.querySelector("#next .windowbar span").after(trigger);
const scenario = get("scenario");
const primary = get("primary");
const secondary = get("secondary");
let generation = 0;
let confirming = false;

function openPanel(open) {
  get("panel").hidden = !open;
  trigger.setAttribute("aria-expanded", String(open));
  if (!open) trigger.focus();
  confirming = false;
  render();
}

function render() {
  const state = scenario.value;
  const live = ["on", "updated", "error"].includes(state);
  const signedOut = state === "signedOut";
  get("heading").textContent = confirming
    ? "停止分享这篇文稿？"
    : live
      ? "持链接的任何人可查看"
      : "分享只读链接";
  get("description").textContent = confirming
    ? "原链接将永久失效。再次分享会生成新链接。"
    : signedOut
      ? "请先登录 Nomi 并同步这篇文稿，再创建只读链接。"
      : "持链接的人无需登录即可阅读标题、正文和支持的图片。后续修改同步后也会显示。属性、子文稿和附件不会分享。";
  get("address").hidden = !live || confirming;
  get("address").value =
    "https://nomi.example/s/#winter-walk-demo-" +
    String(generation).padStart(5, "0");
  get("status").textContent = confirming
    ? ""
    : state === "error"
      ? "复制失败，请手动复制上方链接。"
      : state === "off"
        ? "原链接已失效"
        : live
          ? ""
          : signedOut
            ? ""
            : "仅自己可见";
  secondary.hidden = !live;
  secondary.textContent = confirming ? "取消" : "停止分享";
  secondary.classList.toggle("danger", !confirming);
  primary.textContent = confirming
    ? "停止分享"
    : live
      ? "复制链接"
      : signedOut
        ? "登录 Nomi"
        : "创建并复制链接";
  primary.classList.toggle("danger", confirming);
  for (const frame of document.querySelectorAll("#visitors .window")) {
    frame.replaceChildren(clone("readerBar"));
    if (state === "off") {
      const message = document.createElement("article");
      message.innerHTML = "<h2>链接已失效</h2><p>请联系分享者获取新链接。</p>";
      frame.append(message);
    } else {
      frame.append(clone("sample"));
      if (state === "updated")
        frame.querySelector("article").append(
          Object.assign(document.createElement("p"), {
            textContent: "这一次，船上多了两个抱着花的人。",
          }),
        );
    }
  }
}
primary.onclick = () => {
  if (confirming || scenario.value === "signedOut") {
    scenario.value = confirming ? "off" : "private";
    confirming = false;
    render();
    return;
  }
  if (get("address").hidden) generation++;
  if (scenario.value !== "updated") scenario.value = "on";
  render();
  primary.textContent = "✓ 已复制";
};
secondary.onclick = () => {
  confirming = !confirming;
  render();
};
trigger.onclick = () => openPanel(get("panel").hidden);
get("close").onclick = () => openPanel(false);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !get("panel").hidden) {
    if (confirming) {
      confirming = false;
      render();
    } else openPanel(false);
  }
});
scenario.onchange = () => openPanel(true);
get("reset").onclick = () => {
  scenario.value = "private";
  openPanel(true);
};
get("themeDemo").onclick = () =>
  document.documentElement.classList.toggle("dark");
openPanel(true);
