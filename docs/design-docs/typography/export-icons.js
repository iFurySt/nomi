if (!new URLSearchParams(location.search).has("first")) {
  document.body.classList.add("compact");
  byId("version").href = "note-export.html?first";
  byId("version").textContent = "菜单首版 ↗";
  const captions = document.querySelectorAll(".caption");
  captions[0].innerHTML = "<b>现行 · 分享与发布</b><span>点图标切换参考</span>";
  captions[1].innerHTML =
    "<b>提案 · 导出</b><span>新增下载图标，点 ⓘ 看文件清单</span>";
  if (singleRow) {
    document.body.classList.add("single-row");
    byId("version").textContent = "双行草稿 ↗";
    byId("version").href = "note-export.html?double";
    captions[0].innerHTML =
      '<b>上版 · 两行操作</b><select id="referencePanel" aria-label="对照面板"><option value="previous">双行草稿</option><option value="send">现行发布</option><option value="share">现行分享</option><option value="more">文稿操作</option><option value="">仅顶栏</option></select>';
    captions[1].innerHTML =
      "<b>现行 · 一行操作</b><span>OpenAI Apps SDK UI</span>";
  }
  Object.assign(shapes, {
    html: "M7 6 1 12l6 6m10-12 6 6-6 6M14 3l-4 18",
    pdf: "M5 2h10l5 5v15H5zM15 2v6h5M7.5 17q4-2 5-9-2 6 5 7-6-2-10 2Z",
    epub: "M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5Q17 3 12 6v15",
    md: "M1 5h22v14H1zM5 15V9l3 4 3-4v6m6-6v6m-2.5-2.5L17 15l2.5-2.5",
    info: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6M12 7v.25",
    lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3",
    link: "M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2",
    settings:
      "M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0m7 10a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0",
    clip: "M21 11 12 20a6 6 0 0 1-8-9l9-9a4 4 0 0 1 6 6l-9 9a2 2 0 0 1-3-3l8-8",
    download: "M12 3v12m-5-5 5 5 5-5M3 15v4q0 2 2 2h14q2 0 2-2v-4",
  });
  const names = {
    download: "导出",
    share: "分享",
    send: "发布",
    more: "文稿操作",
  };
  const open = { current: "send", proposal: "download" };
  const marks = "../../../packages/ui/src/assets/publishing/";
  let expanded = false;
  function reference(key) {
    if (key === "previous") {
      // Keep the previous panel visible for comparison without joining its inputs to the live group.
      const template = document.createElement("template");
      template.innerHTML = exportPanel(true);
      const panel = template.content.firstElementChild;
      panel.inert = true;
      panel.removeAttribute("role");
      panel.querySelectorAll("[id],[name],[aria-controls]").forEach((el) => {
        for (const attr of ["id", "name", "aria-controls"])
          el.removeAttribute(attr);
      });
      panel.querySelector(".scope").hidden = true;
      return panel.outerHTML;
    }
    if (key === "more")
      return `<div class="pop current-tools" inert>
<div class="line">${["plus", "move", "history", "photo"].map(icon).join("")}</div><hr>
<div class="line">${icon("file")}文稿<span class="push"></span>${icon("next")}</div>
<div class="line">${icon("folder")}Finder<span class="push"></span>${icon("next")}</div>
<div class="line">${icon("list")}属性<span class="switch"></span></div><hr>
<div class="line danger">${icon("bin")}删除</div></div>`;
    if (key === "share")
      return `<div class="pop dropdown-menu share-panel" style="--offset:81px" inert>
  <header>${icon("lock")}<b>仅自己可见</b><button class="share-info">${icon("info")}</button></header>
  <p>有链接即可免登录阅读和下载附件原件，内容随同步更新。</p>
  <footer><button class="primary share-create">${icon("link")}创建并复制链接</button></footer></div>`;
    const channels = [
      ["substack", "Substack", "草稿"],
      ["blog", "Blog", "推送"],
      ["wechat", "公众号", singleRow ? "草稿 " + icon("down") : "草稿 ﹀"],
    ];
    return `<div class="pop dropdown-menu publish-panel" style="--offset:47px" inert>
   ${channels.map(([key, label, action]) => `<div class="publish-entry"><label><input type="checkbox" ${key === "blog" ? "" : "checked"}><span class="publish-mark" data-channel="${key}">${key === "blog" ? "🕶️" : `<img alt="" src="${marks}${key}.svg">`}</span>${label}</label><span class="publish-action">${action}</span></div>`).join("")}
   <div class="publish-footer"><button>${icon("history")}</button><button>${icon("settings")}</button><button class="publish-submit">2 ${icon("send")}</button></div></div>`;
  }
  const sdkIcon = icon;
  function exportPanel(previous = false) {
    const original = previous || !singleRow;
    const icon = original ? priorIcon : sdkIcon;
    const r = result(format);
    const items = Object.entries(formats)
      .map(
        ([key, label]) => `<div class="publish-entry">
  <label><input type="radio" name="format" value="${key}" ${key === format ? "checked" : ""}>
   ${!original && key === format ? icon("check") : ""}
   <span class="publish-mark" data-type="${key}">${icon(key)}</span>${label}</label>
   <span class="publish-action">${result(key).zip ? "ZIP" : "." + key}</span></div>`,
      )
      .join("");
    const originalSwitch =
      original && r.other
        ? `<label class="export-options">${icon("clip")}附带 2 个原件<small>${r.originals ? "打包为 ZIP" : "仅列文件名"}</small><input id="originals" role="switch" type="checkbox" ${r.originals ? "checked" : ""}></label>`
        : "";
    const info = `<button id="info" aria-label="导出内容" title="导出内容" aria-expanded="${expanded && !previous}" aria-controls="scope">${icon("info")}</button>`;
    const save = `<button id="save" class="publish-submit" aria-label="导出 ${r.name}" title="导出 ${r.name}">${icon("download")}导出</button>`;
    const footer = original
      ? `${originalSwitch}<div class="publish-footer">${info}
      <div class="export-filename" aria-live="polite" title="${r.name}"><span>湖边来信</span>.${r.zip ? "zip" : format}</div>${save}</div>`
      : `<div class="publish-footer export-row">
        ${r.other ? `<label class="export-toggle" title="${r.originals ? "将原件与文稿打包为 ZIP" : "只保留文件名，图片随正文导出"}"><input id="originals" type="checkbox" role="switch" ${r.originals ? "checked" : ""}>附带 2 个原件</label>` : ""}
        ${info}${save}
      </div>`;
    return `<div class="pop dropdown-menu publish-panel" role="dialog" aria-label="导出文稿" style="--offset:115px">
   <div role="radiogroup" aria-label="格式">${items}</div>
   ${footer}
   <div id="scope" class="scope" ${expanded ? "" : "hidden"}>${original ? "" : `<b class="export-filename">${r.name}</b>`}<small>仅当前文稿${scenario.value === "text" ? "" : "，含图片和图注"}。不含属性和子文稿。</small>
   ${original || r.zip ? `<ul>${r.files.map((f) => `<li>${f}</li>`).join("")}</ul>` : ""}
   ${r.other && !r.originals ? "<small>仅保留船期.csv 和湖声.m4a 的文件名。</small>" : ""}</div>
  </div>`;
  }
  function draw(id, focus) {
    const frame = byId(id),
      key = open[id];
    fillSample(frame);
    const bar = frame.querySelector(".bar");
    for (const [name, label] of Object.entries(names)) {
      if (name === "download" && id === "current") {
        if (key === "previous")
          bar.insertAdjacentHTML(
            "beforeend",
            `<span class="tool active">${priorIcon("download")}</span>`,
          );
        continue;
      }
      bar.insertAdjacentHTML(
        "beforeend",
        `<button data-tool="${name}" title="${label}" aria-label="${label}" aria-expanded="${key === name}">${icon(name)}</button>`,
      );
    }
    if (key)
      frame.insertAdjacentHTML(
        "beforeend",
        key === "download" ? exportPanel() : reference(key),
      );
    if (id === "proposal" && open.current === "previous") draw("current");
    if (id === "current" && singleRow) {
      const option = byId("referencePanel");
      option.value = key;
      captions[0].querySelector("b").textContent =
        {
          previous: "上版 · 两行操作",
          share: "现行 · 分享",
          send: "现行 · 发布",
          more: "现行 · 文稿操作",
        }[key] || "现行 · 顶栏";
    }
    if (focus) frame.querySelector(focus)?.focus({ preventScroll: true });
    showFiles();
  }
  function close(id) {
    const tool = open[id];
    open[id] = "";
    draw(id, `[data-tool="${tool}"]`);
  }
  for (const id of Object.keys(open)) {
    const frame = byId(id);
    frame.onclick = (e) => {
      const tool = e.target.closest("[data-tool]")?.dataset.tool;
      if (tool) {
        if (open[id] === tool) return close(id);
        open[id] = tool;
        if (tool === "download") {
          manual = undefined;
          expanded = false;
          preview = false;
        }
        draw(
          id,
          tool === "download" ? "input:checked" : `[data-tool="${tool}"]`,
        );
      } else if (e.target.closest("#info")) {
        expanded = !expanded;
        draw(id, "#info");
        if (expanded)
          frame.querySelector(".pop").scrollTop =
            frame.querySelector(".pop").scrollHeight;
      } else if (e.target.closest("#save")) {
        preview = true;
        close(id);
      } else if (!e.target.closest(".pop") && open[id]) close(id);
    };
    frame.onkeydown = (e) => {
      if (e.key === "Escape" && open[id]) {
        if (open[id] === "download" && expanded) {
          expanded = false;
          draw(id, "#info");
        } else close(id);
      }
    };
  }
  byId("proposal").onchange = (e) => {
    if (e.target.name === "format") format = e.target.value;
    else manual = e.target.checked;
    draw(
      "proposal",
      e.target.name === "format" ? "input:checked" : "#originals",
    );
  };
  function reset() {
    manual = undefined;
    preview = false;
    expanded = false;
    format = "epub";
    open.current = singleRow ? "previous" : "send";
    open.proposal = "download";
    draw("current");
    draw("proposal");
  }
  if (singleRow)
    byId("referencePanel").onchange = (e) => {
      open.current = e.target.value;
      draw("current");
    };
  scenario.onchange = reset;
  byId("reset").onclick = () => {
    scenario.value = "mixed";
    reset();
  };
  reset();
}
