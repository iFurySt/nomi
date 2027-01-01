"use strict";
const $ = (id) => document.getElementById(id);
const esc = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const platforms = ["mac", "ios"];
const names = { mac: "macOS", ios: "iOS" };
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
const example =
  "早上七点，码头上的小店刚开门。我们买了两张船票，坐在靠窗的位置，等着雾从海面上慢慢散去。\nGood evening, a table for two, please.\nDo you have a reservation?\nNo, we don’t. Is there a table by the window?\nThe tables by the window are all taken, but if you don’t mind waiting, one should be free in about ten minutes.\nThat’s fine. Could we see the menu while we wait?\nOf course. Here you are.\n\n第二天，船准时离开了港口。";
const longExample = [
  "七点刚过，去岛上的第一班船还没来。候船室外有一排长椅，我们挑了靠海的那张坐下。从这里望出去，白塔只有铅笔尖那么大，偶尔被雾遮住，过一会儿又慢慢露出来。",
  "售票员把两张票从窗口递出来，指着背面那张很小的地图，说上岸后别急着跟人群走。沿着堤岸往东，经过一家修自行车的铺子，再往前就是旧码头。",
  "“那家铺子还开着吗？”",
  "“开着。你听见收音机就到了。”",
  "",
  "船离岸的时候，广播响了两遍。隔着玻璃，我看见长椅上多了两个人，也坐在我们刚才坐过的地方。",
].join("\n");
const openReference = location.hash === "#substack";
let page = groups.find((g) => "#" + g.id === location.hash) ?? groups[0],
  mode = "board",
  device = "both",
  sample = openReference ? longExample : example;
let draft = { mac: {}, ios: {} },
  timer;
const storageKey = "nomi.typography.draft.1";
const original = Object.fromEntries(
  platforms.map((p) => [
    p,
    Object.fromEntries([...specs].map(([id, d]) => [id, d[p]])),
  ]),
);
const changed = (p, k) => Object.hasOwn(draft[p], k);
const read = (p, k) => draft[p][k] ?? original[p][k];
const option = (value, label) =>
  `<option value="${esc(value)}">${esc(label)}</option>`;
const sourceLink = (file) =>
  `<a href="../../../${esc(file)}" target="_blank" rel="noopener">${esc(file.split("/").pop())} ↗</a>`;
const labelOf = (d) => [d.section, d.label].filter(Boolean).join(" / ");
const fmt = (n) => (n == null ? "—" : +n.toFixed(2));
function notice(msg) {
  clearTimeout(timer);
  $("status").textContent = msg;
  timer = setTimeout(() => ($("status").textContent = ""), 3000);
}
function limits(d) {
  if (d.unit === "字重") return [100, 900, 50];
  if (d.unit === "%") return [0, 100, 1];
  if (d.unit === "倍") return [1, 3, 0.05];
  if (d.unit === "em") return [0, 4, 0.01];
  if (d.unit === "字符") return [1, 12, 1];
  if (["column", "panelW", "optionW"].includes(d.id)) return [180, 1200, 1];
  if (d.group === "sidebar") return [480, 1100, 1];
  if (d.id === "tracking") return [-1, 6, 0.1];
  if (
    /字号|行高|文字|字距|图注行|名称字号/.test(d.label) ||
    d.id.startsWith("prop") ||
    /^lab\d/.test(d.id)
  )
    return [6, 128, 1];
  return [0, d.id === "offset" ? 320 : 180, 1];
}
function writeValue(p, k, n) {
  if (original[p][k] == null) return;
  if (original[p][k] === n) delete draft[p][k];
  else draft[p][k] = n;
}
function validate(snapshot) {
  const out = { mac: {}, ios: {} };
  if (!snapshot || !snapshot.mac || !snapshot.ios)
    throw Error("方案格式不正确");
  for (const p of platforms)
    for (const [k, n] of Object.entries(snapshot[p])) {
      if (!specs.has(k) || original[p][k] == null || !Number.isFinite(n))
        throw Error("无法识别的规格");
      const [lo, hi] = limits(specs.get(k));
      if (n < lo || n > hi) throw Error("数值超出范围");
      if (n !== original[p][k]) out[p][k] = n;
    }
  return out;
}
function persist() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(draft));
  } catch {
    notice("当前浏览器仅保留本次预览，请导出试调记录。");
  }
}
function refresh() {
  const count = platforms.reduce((n, p) => n + Object.keys(draft[p]).length, 0);
  $("count").textContent = count;
  $("revert").disabled = !page.keys.some((k) =>
    platforms.some((p) => changed(p, k)),
  );
  for (const b of $("pages").children) {
    b.setAttribute("aria-pressed", b.dataset.id === page.id);
    b.classList.toggle(
      "dirty",
      groups
        .find((g) => g.id === b.dataset.id)
        .keys.some((k) => platforms.some((p) => changed(p, k))),
    );
  }
  for (const input of $("fields").querySelectorAll("input")) {
    const { p, k } = input.dataset;
    if (input !== document.activeElement) input.value = read(p, k);
    input.classList.toggle("changed", changed(p, k));
    input.parentNode.lastElementChild.textContent = changed(p, k)
      ? "原 " + original[p][k]
      : "";
  }
  if (mode === "board") paint();
  else if (mode !== "metrics") list();
}
function selectPage(g, focus, platform) {
  page = g;
  $("section").value = g.id;
  $("desc").textContent = g.desc;
  $("title").textContent = g.title;
  $("notes").textContent = g.note;
  $("editText").hidden = g.id !== "reading" && g.id !== "sidebar";
  $("fields").innerHTML =
    '<div class="fields hd"><span>项目</span><span>macOS</span><span>iOS</span></div>' +
    g.keys
      .map((k) => {
        const d = specs.get(k),
          [min, max, step] = limits(d);
        const field = (p) =>
          d[p] == null
            ? "<span>—</span>"
            : `<div class="num"><input aria-label="${names[p]} ${labelOf(d)}" type="number" min="${min}" max="${max}" step="${step}" data-p="${p}" data-k="${k}" value="${read(p, k)}"><output></output></div>`;
        return (
          (d.section ? `<h3>${d.section}</h3>` : "") +
          `<div class="fields" id="f-${k}"><span>${d.label}<small>${d.unit}</small></span>${field("mac")}${field("ios")}</div>`
        );
      })
      .join("");
  $("origin").innerHTML =
    "长度按逻辑尺寸显示。核对来源" +
    g.files.map((f) => sourceLink(sources[f])).join("") +
    "<br>试调仅影响此页。蓝点代表已改动，数字下方显示原值。";
  $("inspect").scrollTop = 0;
  $("stage").scrollTop = 0;
  switchMode("board");
  if (focus) pointTo(focus, platform ?? (device === "both" ? null : device));
}
function mark(key) {
  for (const el of $("boards").querySelectorAll("[data-k]"))
    el.classList.toggle("focused", el.dataset.k === key);
  for (const el of $("fields").querySelectorAll(".fields"))
    el.classList.toggle("active", el.id === "f-" + key);
}
function pointTo(key, p) {
  const field = $("f-" + key);
  if (!field) {
    const spec = specs.get(key);
    if (spec)
      selectPage(
        groups.find((g) => g.id === spec.group),
        key,
        p,
      );
    return;
  }
  const target =
    field.querySelector(p ? `[data-p="${p}"]` : "input") ||
    field.querySelector("input");
  target.focus({ preventScroll: true });
  field.scrollIntoView({ block: "center", behavior: "instant" });
  target.select();
}
function paint() {
  if (mode !== "board") return;
  const pose = poses[+$("pose").value];
  const sidebar = page.id === "sidebar";
  const imageLoading = page.id === "image-loading";
  $("windowPreview").hidden = !sidebar;
  $("photoDemo").hidden = !imageLoading || device !== "ios";
  $("photoVariant").hidden = !imageLoading || device === "mac";
  if (imageLoading) $("notes").textContent = page.note;
  $("photoDemo").textContent = "模拟加载失败";
  $("compare").parentElement.hidden = sidebar || imageLoading;
  $("windowValue").textContent = $("windowWidth").value + " px";
  const macOnly = sidebar || ["interface", "drop-line", "image-detach", "image-delete", "image-external", "line-start"].includes(page.id);
  const active = macOnly ? ["mac"] : device === "both" ? platforms : [device];
  press("device", macOnly ? "mac" : device);
  for (const b of $("device").children)
    b.disabled = macOnly && b.dataset.v !== "mac";
  $("pose").disabled = !active.includes("ios");
  $("referenceToggle").hidden = page.id !== "reading";
  const reference = page.id === "reading" && $("reference").checked;
  $("referenceInfo").hidden = !reference;
  $("boards").classList.toggle("measuring", $("guide").checked);
  const width = $("boards").clientWidth;
  if (width < 1) return;
  const compare = imageLoading ? device === "ios" : sidebar || $("compare").checked;
  const pairs =
    compare || reference
      ? active.map((p) =>
          compare
            ? [
                [p, true],
                [p, false],
              ]
            : [[p, false]],
        )
      : [active.map((p) => [p, false])];
  const layout = page.id === "layout";
  const focus = document.activeElement?.dataset.k;
  const drawn = pairs.map((pair) => {
    const entries = pair.map(([p, before]) => {
      const v = before || (imageLoading && p === "mac") ? original[p] : { ...original[p], ...draft[p] };
      if (sidebar) {
        const w = Math.max(before ? 760 : v.windowMinimum, +$("windowWidth").value);
        const manual = $("manualClose").checked;
        const closed = manual || (!before && w <= v.windowFold);
        const column = w - (closed ? 0 : 260);
        const state = manual ? "手动收起" : closed ? "自动收起" : "展开";
        const html = specimen("sidebar", v, false, sample, [state, w, column]);
        const sub = `窗口 ${w} px · ${state} · 主区域 ${column} px`;
        return { p, w, v, before, html, padding: 0, column: w, sub };
      }
      const ios = p === "ios",
        padding = layout ? 0 : ios ? 24 : 30;
      const rail = ios && pose[3] ? v.rail + v.railEdge + 2 * v.railGap : 0;
      const available = ios
        ? Math.max(100, pose[1] - v.pageInset - (rail || v.pageInset))
        : v.column;
      const column = Math.min(v.column, available);
      const w = layout
        ? ios
          ? pose[1]
          : Math.max(800, v.column + v.pageInset * 2)
        : column + 2 * padding;
      const html = specimen(
        page.id,
        v,
        ios,
        sample,
        ios ? pose : ["", w, 0, ""],
        reference,
        before,
      );
      const sub =
        page.id === "props"
          ? "名称至值 " + fmt(v.inlineGap + 2 * v.inset)
          : page.id === "reading"
            ? `${v.size}/${v.line} · 回车 ${fmt(v.line + v.enter)} · 隔一空行 ${fmt((v.line + v.enter) * 2)} · 跨块 ${fmt(v.line + v.paragraph)}`
            : ios
              ? pose[0]
              : "宽窗 · 精细指针";
      return { p, ios, w, v, before, html, padding, column, sub };
    });
    if (reference) {
      entries.push(
        substackEntry(
          entries[0],
          pose,
          sample,
          $("sameWidth").checked,
          $("breakMode").value === "paragraph",
        ),
      );
    }
    const total = entries.reduce((n, e) => n + e.w, 0);
    const fit = $("scale").value === "auto",
      factor = fit ? 1 : Number($("scale").value);
    const pairScale = (width - 16) / total;
    const side =
      entries.length === 2 &&
      (fit
        ? pairScale >= (compare || reference ? 0.51 : 0.68)
        : pairScale >= factor);
    const widest = Math.max(...entries.map((e) => e.w));
    const scales = entries.map((e) =>
      fit
        ? Math.min(1, side ? pairScale : width / (reference || sidebar ? widest : e.w))
        : factor,
    );
    const cards = entries.map((e, i) => {
      const { p, ios, w, v, before, html, padding, column, sub } = e;
      const zoom = scales[i];
      const tag = sidebar
        ? before ? " · 调整前" : " · 当前"
        : imageLoading ? (before ? " · 调整前" : ios && $("photoIcon").checked ? " · 图标初稿" : " · 当前")
        : compare ? (before ? " · 现状" : " · 试调") : "";
      const desc = `${fmt(column)} · ${Math.round(zoom * 100)}%`;
      const adjusted = (reference || (sidebar && !before)) &&
        page.keys.some((key) => changed(p, key));
      const label = e.reference
        ? "Substack"
        : names[p] + (adjusted ? " · 试调" : tag);
      const metrics = reference
        ? `<div class="refMetrics">字号 ${v.size} · 行高 ${v.line} · 回车 +${v.enter} · ${e.reference ? "段距" : "跨块"} +${v.paragraph}</div>`
        : "";
      const face = e.reference
        ? "Spectral"
        : ios
          ? "文稿 Spectral · 苹方"
          : "文稿 Spectral · 苹方　界面 DM Sans";
      return `<div class="frame" style="width:${w * zoom}px"><div class="boardhead"><strong>${label}</strong><span>${desc}</span></div>${metrics}
        <div class="sheet"><div class="art" data-platform="${p}" data-z="${zoom}" style="width:${w}px;padding:${padding}px;transform:scale(${zoom})">${html}</div></div>
        <div class="boardhead" style="margin-top:10px"><span>${sub}</span><span>${face}</span></div></div>`;
    });
    return `<div class="pair" style="grid-template-columns:${side ? "max-content max-content" : "max-content"};justify-content:${Math.max(...entries.map((e, i) => e.w * scales[i])) > width ? "start" : "center"}">${cards.join("")}</div>`;
  });
  $("boards").innerHTML = drawn.join("");
  sizeSheets();
  if (focus) mark(focus);
}
function sizeSheets() {
  for (const art of document.querySelectorAll(".art")) {
    art.parentNode.style.height =
      Math.ceil(art.offsetHeight * Number(art.dataset.z)) + "px";
  }
}
function press(id, value) {
  for (const b of $(id).children)
    b.setAttribute("aria-pressed", b.dataset.v === value);
}
function switchMode(value) {
  mode = value;
  press("mode", mode);
  $("workspace").hidden = mode !== "board";
  $("index").hidden = mode === "board" || mode === "metrics";
  $("metricView").hidden = mode !== "metrics";
  if (mode === "metrics") return;
  if (mode === "board") {
    refresh();
    return;
  }
  const raw = mode === "source";
  $("query").value = "";
  $("query").placeholder = raw
    ? "查找文件、选择器或样式值"
    : "查找名称、参数或分组";
  $("filter").innerHTML =
    option("", raw ? "全部文件" : "全部分组") +
    (raw
      ? references.map(([path]) =>
          option(path, path.split("/").slice(-2).join("/")),
        )
      : groups.map((g) => option(g.id, g.title))
    ).join("");
  $("listTitle").textContent = raw ? "局部样式索引" : "跨端规格 · 逻辑尺寸";
  list();
}
function list() {
  const filter = $("filter").value,
    q = $("query").value.trim().toLowerCase();
  const raw = mode === "source";
  let rows = [],
    header = [];
  if (raw) {
    header = ["来源 · 起始行", "选择器 / 平台", "声明"];
    for (const [file, records] of references) {
      if (filter && file !== filter) continue;
      for (const [n, context, code] of records) {
        if (q && !(file + context + code).toLowerCase().includes(q)) continue;
        rows.push(
          `<td class="ref">${sourceLink(file)} · ${n}</td><td class="ref"><code>${esc(context || (file.endsWith(".swift") ? "Swift" : "JSX"))}</code></td><td class="raw"><code>${esc(code)}</code></td>`,
        );
      }
    }
  } else {
    header = ["分组", "项目", "macOS", "iOS", "来源"];
    for (const g of groups) {
      if (filter && filter !== g.id) continue;
      let section = "";
      for (const k of g.keys) {
        const d = specs.get(k);
        if (d.section) section = d.section;
        if (!filter && d.group !== g.id) continue;
        const name = (section ? section + " · " : "") + d.label;
        if (q && !(name + g.title + k + d.source).toLowerCase().includes(q))
          continue;
        const val = (p) =>
          d[p] == null
            ? "—"
            : fmt(d[p]) +
              (changed(p, k)
                ? ` <b class="blue">→ ${fmt(read(p, k))}</b>`
                : "");
        rows.push(
          `<td>${g.title}</td><td><button data-key="${k}" data-id="${g.id}">${name}</button> ${d.unit}</td><td>${val("mac")}</td><td>${val("ios")}</td><td>${d.source}</td>`,
        );
      }
    }
  }
  $("result").textContent = raw
    ? `${rows.length} 组 · 静态声明含条件覆盖，未计算层叠和系统默认值`
    : `${rows.length} 项 · 默认字号，箭头后为试调值，— 表示无直接对应项`;
  $("data").innerHTML = rows.length
    ? `<table class="data"><thead><tr>${header.map((x) => "<th>" + x + "</th>").join("")}</tr></thead><tbody>${rows.map((r) => "<tr>" + r + "</tr>").join("")}</tbody></table>`
    : "没有符合条件的项目";
  $("index").scrollTop = 0;
}
function modal(title, body) {
  $("popTitle").textContent = title;
  $("content").innerHTML = body;
  $("pop").showModal();
}
function changeLog() {
  const items = [];
  for (const p of platforms)
    for (const [k, value] of Object.entries(draft[p])) {
      const d = specs.get(k);
      items.push({
        p,
        k,
        value,
        from: d[p],
        label: groups.find((g) => g.id === d.group).title + " · " + labelOf(d),
        unit: d.unit || "逻辑尺寸",
      });
    }
  modal(
    "试调记录",
    `<p class="muted">此页保存数值草稿。导出只包含改动和原始参数，不包含样稿或文稿内容。</p>` +
      (items.length
        ? `<table class="data">${items.map(({ p, k, value, from, label, unit }) => `<tr><td>${names[p]}</td><td>${label}</td><td>${from} → ${value} ${unit}</td><td><button data-undo="${p}.${k}">还原</button></td></tr>`).join("")}</table>`
        : "<p>当前使用原始规格。</p>") +
      `<div class="row" style="margin-top:18px"><button class="outline" id="restore" ${items.length ? "" : "disabled"}>全部还原</button><input type="file" id="from" accept=".json" hidden><button class="outline" id="load">导入方案</button><button class="solid" id="save" ${items.length ? "" : "disabled"}>导出 JSON</button></div>`,
  );
  $("content")
    .querySelectorAll("[data-undo]")
    .forEach(
      (b) =>
        (b.onclick = () => {
          const [p, k] = b.dataset.undo.split(".");
          delete draft[p][k];
          persist();
          refresh();
          changeLog();
        }),
    );
  $("restore").onclick = () => {
    draft = { mac: {}, ios: {} };
    persist();
    refresh();
    $("pop").close();
  };
  $("save").onclick = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify({ version: 1, draft, items }, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "nomi-typography.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  $("load").onclick = () => $("from").click();
  $("from").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      if (file.size > 1024 * 1024) throw Error();
      const json = JSON.parse(await file.text());
      if (json.version !== 1) throw Error();
      const next = validate(json.draft);
      if (items.length && !confirm("用导入的方案替换当前数值草稿？")) return;
      draft = next;
      persist();
      refresh();
      changeLog();
    } catch {
      $("pop").close();
      notice("请选择本页导出的有效 JSON 方案。");
    }
  };
}
$("help").onclick = () =>
  modal(
    "查看与试调",
    `<p>画板按代码默认字号绘制。双端并列空间不足时会缩放或换行。所有长度统一按逻辑尺寸显示，100% 下每单位对应一个浏览器 CSS 像素。macOS 实现使用 CSS px，iOS 原生使用 pt。源码索引保留原始单位。</p>
<p>点样稿中的文字或间距，右侧会定位对应数字。可直接输入或用方向键微调。两端同步会把同一个新数值写入双方草稿。前后对照显示原始和试调两份样稿。标注显示行框下缘与额外留白。</p>
<p>全部规格列出可调整的常用设计值。共享参数来自文稿配置，桌面基础规格取自 CSS，组件值为人工核对的默认值或折算值。源码索引补充局部规则，包含窄窗与触控覆盖。索引按源码片段提取，无法推断所有运行时结果。</p>
<p>文稿字号与间距以本地快照为准。iOS 使用默认文字大小，系统字重、触控材质、动态字体和安全区以真机为准。编辑只影响这份预览，浏览器若允许则在本地保存数值。样稿仅当前页面可见。</p>
<p>${sourceLink("docs/DESIGN.md")}　${sourceLink("packages/ui/manuscript-metrics.mjs")}</p>`,
  );
$("editText").onclick = () => {
  modal(
    "编辑中英文样稿",
    `<p>同一块内单次回车换行，连续两次保留一个空行。下方独立正文块固定用于比较。</p><textarea id="text" aria-label="正文样稿" rows="10" maxlength="12000"></textarea><div class="row"><button id="defaultText" class="outline">中英短句</button><button id="longText" class="outline">中文长文</button><button id="applyText" class="solid">更新样稿</button></div>`,
  );
  $("text").value = sample;
  $("defaultText").onclick = () => ($("text").value = example);
  $("longText").onclick = () => ($("text").value = longExample);
  $("applyText").onclick = () => {
    sample = $("text").value;
    $("pop").close();
    paint();
  };
};
$("close").onclick = () => $("pop").close();
$("changes").onclick = changeLog;
$("theme").onclick = () => document.documentElement.classList.toggle("dark");
$("revert").onclick = () => {
  for (const k of page.keys) for (const p of platforms) delete draft[p][k];
  persist();
  refresh();
};
$("fields").addEventListener("input", ({ target: t }) => {
  const { k, p } = t.dataset;
  if (!k) return;
  const n = t.valueAsNumber;
  if (!Number.isFinite(n) || n < Number(t.min) || n > Number(t.max)) return;
  writeValue(p, k, n);
  if ($("link").checked) writeValue(p === "mac" ? "ios" : "mac", k, n);
  persist();
  refresh();
});
$("fields").addEventListener("focusin", (e) => mark(e.target.dataset.k));
$("fields").addEventListener("focusout", (e) => {
  const { k, p } = e.target.dataset;
  if (k) e.target.value = read(p, k);
  mark("");
});
$("photoIcon").onchange = paint;
$("photoDemo").onclick = () => {
  if ($("boards").querySelectorAll(".photoSkeleton").length !== 3) {
    paint();
    return;
  }
  $("photoDemo").textContent = "重新加载样稿";
  $("notes").textContent = "点任一张图的「重试」。调整前只恢复点到的照片，现在会在它成功后逐张补载其余照片。";
  const skeleton = $("boards").querySelector(".photoSkeleton");
  for (const [index, art] of $("boards").querySelectorAll(".art").entries()) {
    const slots = [...art.querySelectorAll(".photoSlot")];
    async function load(slot) {
      slot.replaceChildren(...(index ? [skeleton.cloneNode(true)] : []));
      sizeSheets();
      await new Promise(resolve => setTimeout(resolve, 950));
      if (!slot.isConnected) return;
      const sky = ["#a5c4da", "#c9d5db", "#e7aaa0"][slots.indexOf(slot)];
      slot.innerHTML = `<svg viewBox="0 0 320 180" aria-label="${slot.dataset.name}" style="display:block;width:100%;background:${sky}">
        <circle cx="210" cy="58" r="22" fill="#fff3d6"/>
        <path d="M0 130L128 38L320 133V180H0Z" fill="#678095"/>
        <path d="M87 68L128 38L188 68L136 57L125 64L113 57Z" fill="#eff5fa"/>
        <path d="M0 109L135 147L320 84V180H0Z" fill="#324c61"/>
      </svg>`;
      sizeSheets();
    }
    for (const slot of slots) {
      const retry = document.createElement("button");
      retry.textContent = slot.dataset.name + ".jpg · 重试";
      retry.onclick = async () => {
        await load(slot);
        if (index) for (const other of slots) {
          if (other.isConnected && other.querySelector("button")) await load(other);
        }
      };
      slot.replaceChildren(retry);
    }
  }
  sizeSheets();
};
$("boards").onclick = (e) => {
  const el = e.target.closest("[data-k]");
  if (el) pointTo(el.dataset.k, el.closest(".art").dataset.platform);
};
$("data").onclick = (e) => {
  const { key, id } = e.target.dataset;
  if (key)
    selectPage(
      groups.find((x) => x.id === id),
      key,
    );
};
$("query").oninput = list;
$("filter").onchange = list;
$("mode").onclick = (e) => {
  const next = e.target.dataset.v;
  if (!next) return;
  if (next === "metrics" || mode === "metrics")
    history.replaceState(
      null,
      "",
      next === "metrics"
        ? "#metrics"
        : $("reference").checked
          ? "#substack"
          : location.href.split("#")[0],
    );
  switchMode(next);
};
$("device").onclick = (e) => {
  const id = e.target.dataset.v;
  if (!id) return;
  device = id;
  press("device", id);
  paint();
};
$("windowWidth").oninput = paint;
$("manualClose").onchange = paint;
$("section").innerHTML = groups.map((g) => option(g.id, g.title)).join("");
$("section").onchange = (e) =>
  selectPage(groups.find((g) => g.id === e.target.value));
$("pose").innerHTML = poses.map(([title], i) => option(i, title)).join("");
for (const id of ["pose", "guide", "scale", "sameWidth", "breakMode"])
  $(id).onchange = paint;
for (const id of ["compare", "reference"]) {
  $(id).onchange = () => {
    if ($(id).checked)
      $(id === "compare" ? "reference" : "compare").checked = false;
    $("stage").scrollTop = 0;
    paint();
  };
}
$("reference").checked = openReference;
$("pages").innerHTML = groups
  .map(
    (g, i) =>
      `<button data-id="${g.id}"><small>${String(i + 1).padStart(2, "0")}</small>${g.title}</button>`,
  )
  .join("");
$("pages").onclick = (e) => {
  const button = e.target.closest("button");
  if (button) selectPage(groups.find((g) => g.id === button.dataset.id));
};
try {
  draft = validate(JSON.parse(localStorage.getItem(storageKey)));
} catch {}
selectPage(page);
if (location.hash === "#metrics") switchMode("metrics");
window.addEventListener("hashchange", () => {
  if (location.hash === "#metrics") switchMode("metrics");
  else if (location.hash === "#substack") {
    $("reference").checked = true;
    $("compare").checked = false;
    if (sample === example) sample = longExample;
    selectPage(groups.find((g) => g.id === "reading"));
  } else {
    const target = groups.find((g) => "#" + g.id === location.hash);
    if (target) selectPage(target);
    else if (mode === "metrics") switchMode("board");
  }
});
let previousWidth = 0;
new ResizeObserver((entries) => {
  const width = entries[0].contentRect.width;
  if (previousWidth !== width) {
    previousWidth = width;
    requestAnimationFrame(paint);
  }
}).observe($("boards"));
document.fonts.ready.then(sizeSheets);
