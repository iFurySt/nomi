const brand = (i) =>
  `<span aria-hidden="true" class="mark ${["substack", "blog", "wechat"][i]}">${i === 1 ? "🕶️" : ""}</span>`;
const targets = ["river.example", "example/river", "wx••••1086"];
const sheets = [...document.querySelectorAll("body > main .sheet")];
const byId = (id) => document.getElementById(id);
let english = false,
  selected,
  release,
  view,
  records,
  detail;
const t = (zh, en) => (english ? en : zh);
function reset() {
  selected = [true, false, true];
  release = false;
  records = [];
  view = "choose";
  detail = -1;
  render();
}
function render(focus) {
  const count = selected.filter(Boolean).length;
  const isPublic = selected[2] && release;
  const title = t("发布", "Publish"),
    history = t("发布记录", "Publishing history"),
    settings = t("渠道配置", "Channel settings"),
    choose = t("选择渠道", "Choose channels");
  const send = count
    ? t(`发送到 ${count} 个渠道`, `Send to ${count} channel(s)`)
    : t("发送", "Send");
  const actions = [
    t("存草稿", "Save draft"),
    t("推送 Git", "Push to Git"),
    t("提交发布", "Submit for publication"),
  ];
  const result = (r) =>
    r.failed
      ? t("失败", "Failed")
      : [
          t("已存草稿", "Draft saved"),
          t("已推送 Git", "Pushed to Git"),
          t("已提交", "Submitted"),
        ][r.action];
  const warning = t(
    "公众号将提交公开发布",
    "WeChat will submit this article for public release.",
  );
  const buttons = (id, name, content, attr = "") =>
    `<button data-id="${id}" aria-label="${name}" title="${name}" ${attr}>${content}</button>`;
  const tool = (id, name, shape) =>
    buttons(id, name, icon(shape), 'class="tool"');
  sheets.forEach((sheet, compact) => {
    const names = [
      "Substack",
      "Blog",
      compact
        ? t("公众号", "WeChat")
        : t("微信公众号", "WeChat Official Account"),
    ];
    const opened = view !== "closed",
      logs = view === "history";
    sheet.replaceChildren(byId("sample").content.cloneNode(true));
    sheet
      .querySelector(".bar")
      .insertAdjacentHTML(
        "beforeend",
        `<button tabindex="-1" inert class="${compact ? "tool" : ""}" aria-label="${t("分享", "Share")}">${compact ? icon("share") : t("分享", "Share")}</button>${buttons("open", title, compact ? icon("plane") : title, `class="${compact ? "tool" : ""}" aria-expanded="${opened}"`)}<span class="tool">${icon("more")}</span>`,
      );
    const panel = sheet.querySelector(".panel");
    panel.setAttribute("aria-label", title);
    panel.hidden = !opened;
    if (!opened) return;
    let body = compact
      ? ""
      : `<div class="tabs"><button data-id="choose" aria-pressed="${!logs}">${choose}</button><button data-id="history" aria-pressed="${logs}">${history}</button><button data-id="closed" aria-label="${t("关闭", "Close")}">×</button></div>
 <b>沿河散步的冬日</b><div class="summary">${logs ? t("本机记录 · 按尝试时间倒序", "Local history · newest first") : t("只发送当前文稿的标题和正文", "Only this note’s title and body will be sent.")}</div>`;
    if (view === "settings") {
      body =
        `<div class="heading">${tool("choose", choose, "back")}${settings}</div>` +
        targets
          .map(
            (dest, i) =>
              `<div class="line">${brand(i)}${names[i]}<span>${dest}</span></div>`,
          )
          .join("");
    } else if (logs) {
      if (compact)
        body += `<div class="heading">${tool("choose", choose, "back")}${history}</div>`;
      if (!records.length)
        body += `<small class="details">${t("这篇文稿还没有发布记录。", "No publishing history yet.")}</small>`;
      records.forEach((r, j) => {
        const i = r.i;
        const retry = r.failed && !r.retried;
        const again =
          t("仅重发此版本", "Resend original version") +
          " · " +
          names[i] +
          " · " +
          actions[r.action];
        const issue = r.failed
          ? t("上传封面时连接中断", "Disconnected during cover upload")
          : "";
        const status = `<span class="${r.failed ? "bad" : ""}">${compact && r.failed ? [t("存草稿失败", "Draft failed"), t("推送失败", "Push failed"), t("发布失败", "Publish failed")][r.action] : result(r)}</span>`;
        const time = r.retry ? "09:44" : "09:42";
        const info = `${targets[i]} · 12/31 ${time} · 2d60feba${r.retry ? " · " + t("重发", "Resend") : ""}`;
        body += compact
          ? `<div class="record"><button class="pick" data-id="detail${j}" aria-expanded="${j === detail}" aria-label="${names[i]} · ${result(r)}">${brand(i)}${status}<small>${time}</small>${icon("down")}</button>${retry ? tool("retry" + j, again, "retry") : ""}</div>${j === detail ? `<small class="details">${actions[r.action]} · ${info}<br>${issue}</small>` : ""}`
          : `<div class="record"><div><small>${info}</small><b>${names[i]}</b> · ${actions[r.action]}<small>${status} ${issue}</small></div>${retry ? buttons("retry" + j, again, t("重发", "Resend")) : ""}</div>`;
      });
      if (!compact && records.some((r) => r.failed))
        body += `<small>${t("重发使用当时的版本，仅发送到原渠道。", "Resend uses the original version and channel.")}</small>`;
    } else {
      names.forEach((name, i) => {
        const prior = records.find((r) => r.i === i);
        const desc = name + " · " + targets[i];
        const check = `<input type="checkbox" data-id="ch${i}" aria-label="${desc}" ${selected[i] ? "checked" : ""} ${prior ? "disabled" : ""}>`;
        const mode = `<select data-id="action" aria-label="${t("公众号操作", "WeChat action")}"><option>${actions[0]}</option><option ${release ? "selected" : ""}>${actions[2]}</option></select>`;
        const short = [
          t("草稿", "Draft"),
          t("推送", "Push"),
          release ? t("公开发布", "Publish") : t("草稿", "Draft"),
        ][i];
        const text = compact
          ? `<span class="chip">${short}${i === 2 ? icon("down") + mode : ""}</span>`
          : i === 2
            ? mode
            : `<span>${actions[i]}</span>`;
        const pick = compact
          ? `<label class="pick" data-tip="${targets[i]}">${check}${brand(i)}${name}</label>`
          : `<label style="display:flex;align-items:center;gap:10px">${check}<span><b>${name}</b><small>${targets[i]}</small></span></label>`;
        body += `<div class="line">${pick}${prior ? buttons("history", history, result(prior)) : text}</div>`;
      });
      if (isPublic) body += `<small class="warning">${warning}</small>`;
      else if (!compact && count)
        body += `<small>${count === 1 && selected[1] ? t("将推送到博客仓库", "This will push to the blog repository.") : t("草稿需到平台完成发布", "Publish saved drafts from the channel dashboard.")}</small>`;
      body += `<div class="foot">${compact ? tool("history", history, "history") + tool("settings", settings, "sliders") : buttons("settings", settings, settings)}${buttons("send", send, compact ? (count || "") + icon("plane") : send, `class="primary ${compact ? "tool" : ""}" ${count ? "" : "disabled"}`)}</div>`;
    }
    panel.innerHTML = body;
  });
  if (view === "choose" && !records.length && !release) {
    document.querySelectorAll("#opening .sheet").forEach((sheet, i) => {
      sheet.innerHTML = sheets[1].innerHTML;
      const panel = sheet.querySelector(".panel");
      if (!i) {
        panel.textContent = t("读取中…", "Loading…");
        return;
      }
      panel.querySelectorAll("input, select").forEach((el) => {
        el.checked = false;
        el.disabled = true;
      });
      panel.querySelectorAll(".foot button").forEach((button) => (button.disabled = true));
      const submit = panel.querySelector(".primary");
      submit.innerHTML = icon("plane");
      submit.disabled = true;
    });
  }
  if (focus)
    focus.sheet
      .querySelector(`[data-id="${focus.id}"]`)
      ?.focus({ preventScroll: true });
}
for (const sheet of sheets) {
  sheet.onchange = ({ target }) => {
    const id = target.dataset.id;
    if (id === "action") release = !!target.selectedIndex;
    else selected[Number(id.slice(-1))] = target.checked;
    render({ sheet, id });
  };
  sheet.onclick = (e) => {
    const button = e.target.closest("button[data-id]");
    if (!button) {
      if (e.target.closest("article")) renderClosed(sheet);
      return;
    }
    const id = button.dataset.id;
    let next = id;
    if (id === "send") {
      selected.forEach((yes, i) => {
        if (yes)
          records.unshift({
            i,
            action: i === 1 ? 1 : i === 2 && release ? 2 : 0,
            failed: i === 2,
          });
      });
      selected.fill(false);
      view = "history";
      next = "choose";
    } else if (id.startsWith("retry")) {
      const r = records[Number(id.slice(5))];
      r.retried = true;
      records.unshift({ ...r, failed: false, retry: true });
      detail = 0;
      next = "detail0";
    } else if (id.startsWith("detail")) {
      const j = Number(id.slice(6));
      detail = detail === j ? -1 : j;
    } else {
      view = id === "open" ? (view === "closed" ? "choose" : "closed") : id;
      next = view === "closed" ? "open" : view === "choose" ? "open" : "choose";
    }
    render({ sheet, id: next });
  };
  sheet.onkeydown = (e) => {
    if (e.key === "Escape") renderClosed(sheet);
  };
}
function renderClosed(sheet) {
  view = "closed";
  render({ sheet, id: "open" });
}
byId("palette").onclick = () =>
  document.documentElement.classList.toggle("dark");
byId("language").onclick = () => {
  english = !english;
  byId("language").textContent = t("English", "中文");
  render();
};
byId("reset").onclick = reset;
reset();
