const get = (id) => document.getElementById(id);
const panel = document.querySelector(".panel");
const checks = [...document.querySelectorAll(".target input")];
const names = ["Substack", "Blog", "微信公众号"];
const attempts = [];
for (const sheet of document.querySelectorAll(".sheet")) {
  sheet.prepend(get("sample").content.cloneNode(true));
  const menu = sheet.querySelector(".menu");
  const more = sheet.querySelector(".more");
  function toggle(open) {
    menu.hidden = !open;
    more.classList.toggle("active", open);
    if (sheet.id && open) panel.hidden = true;
  }
  toggle(!sheet.id);
  more.onclick = () => toggle(menu.hidden);
  if (sheet.id) {
    const trigger = document.createElement("button");
    trigger.className = "open";
    trigger.textContent = "发布";
    trigger.onclick = () => {
      toggle(false);
      panel.hidden = !panel.hidden;
    };
    more.before(trigger);
  }
}
function refresh() {
  const count = checks.filter((c) => c.checked).length;
  get("submit").disabled = !count;
  get("submit").textContent = count ? "发送到 " + count + " 个渠道" : "发送";
  get("hint").textContent = !count
    ? "请选择渠道"
    : checks[2].checked && get("action").selectedIndex
      ? "公众号将提交公开发布"
      : "草稿需到平台完成发布";
  if (count === 1 && checks[1].checked)
    get("hint").textContent = "将推送到博客仓库";
}
function showHistory(history) {
  get("choose").setAttribute("aria-selected", !history);
  get("records").setAttribute("aria-selected", history);
  get("send").hidden = history;
  get("history").hidden = !history;
  get("log").replaceChildren();
  if (!attempts.length) get("log").textContent = "这篇文稿还没有发布记录。";
  for (const item of attempts) {
    const row = document.createElement("div");
    row.className = "entry";
    row.innerHTML =
      "<time>" +
      item.time +
      "</time><span><b>" +
      names[item.channel] +
      "</b> · " +
      item.action +
      '<small class="' +
      (item.failed ? "bad" : "") +
      '">' +
      item.result +
      "</small></span>";
    if (item.failed && !item.retried) {
      const retry = document.createElement("button");
      retry.className = "retry";
      retry.textContent = "重发";
      retry.onclick = () => {
        item.retried = true;
        attempts.unshift({
          ...item,
          failed: false,
          time: "09:44",
          result:
            item.action === "存草稿"
              ? "重发成功 · 已存草稿"
              : "重发已提交 · 等待结果",
        });
        showHistory(true);
      };
      row.append(retry);
    }
    get("log").append(row);
  }
  get("log").scrollTop = 0;
}
get("submit").onclick = () => {
  checks.forEach((check, channel) => {
    if (!check.checked) return;
    const outcome = get("scenario").value;
    attempts.unshift({
      channel,
      time: "09:42",
      action: ["存草稿", "推送 Git", get("action").value][channel],
      result: [
        "已存草稿 · 待手动发布",
        "已推送 · 等待站点构建",
        outcome === "failed"
          ? "失败 · 上传封面时连接中断"
          : outcome === "unknown"
            ? "待核对 · 未收到回执，请查看公众号后台"
            : get("action").selectedIndex
              ? "已提交 · 等待结果"
              : "已存草稿",
      ][channel],
      failed: channel === 2 && outcome === "failed",
    });
    check.checked = false;
    check.disabled = true;
  });
  get("action").disabled = checks[2].disabled;
  refresh();
  showHistory(true);
};
get("send").onchange = refresh;
get("choose").onclick = () => showHistory(false);
get("records").onclick = () => showHistory(true);
get("close").onclick = () => (panel.hidden = true);
get("mode").onclick = () => document.documentElement.classList.toggle("dark");
get("reset").onclick = () => location.reload();
showHistory(false);
refresh();
