const $ = (selector) => document.querySelector(selector);
const root = document.documentElement;
const fields = [
  ["每天读", "十", "二十", "三十", "页。"],
  ["读完后", "写摘要", "画思维导图", "整理成卡片", "。"],
];
const historyStack = [];
const dialog = $("dialog");
let merged = false;
const edits = fields.map(([before, original, left, right, after], i) => {
  const row = document.createElement("div");
  row.className = "columns fragment";
  const option = (
    side,
    text,
    arrow,
  ) => `<button class="option ${side}" aria-pressed="false" aria-label="第 ${i + 1} 处，${side === "local" ? "本机" : "云端"}，${before + text + after}">
 <span>${before}<mark>${text}</mark>${after}</span><svg><use href="#${arrow}"/></svg></button>`;
  const previous = before + original + after;
  row.innerHTML =
    option("local", left, "next") +
    `<label class="middle" title="原文 v1 · ${previous}"><textarea rows="1" placeholder="${previous}" aria-label="第 ${i + 1} 处结果，原文 ${previous}"></textarea><svg><use href="#pencil"/></svg></label>` +
    option("remote", right, "back");
  $("#rows").append(row);
  const input = row.querySelector("textarea");
  const options = [...row.querySelectorAll("button")];
  const paragraph = document.createElement("p");
  $("#ending").before(paragraph);
  const edit = { input, options, paragraph, choice: null };
  options.forEach((button, index) =>
    button.addEventListener("click", () => {
      if (edit.choice === index) return;
      remember();
      edit.choice = index;
      input.value = before + (index ? right : left) + after;
      update();
    }),
  );
  let saved = false;
  input.addEventListener("beforeinput", () => {
    if (!saved) {
      remember();
      saved = true;
    }
  });
  input.addEventListener("blur", () => (saved = false));
  input.addEventListener("input", () => {
    edit.choice = null;
    update();
  });
  return edit;
});
function remember() {
  historyStack.push(
    edits.map(({ input, choice }) => ({ value: input.value, choice })),
  );
}
function update() {
  const count = edits.filter((e) => e.input.value.trim()).length;
  const complete = count === edits.length;
  $("output").textContent = merged
    ? "已合并"
    : complete
      ? "已选完"
      : `待选 ${edits.length - count} 处`;
  $("output").classList.toggle("ready", complete);
  $("#undoBtn").disabled = merged || !historyStack.length;
  $("#again").hidden = !merged;
  $("#card").disabled = !complete;
  $("#snippet").textContent = complete
    ? edits.map((e) => e.input.value).join("")
    : $("#intro").textContent;
  $("#confirm").hidden = merged;
  for (const { input, options, paragraph, choice } of edits) {
    input.readOnly = merged;
    paragraph.textContent = input.value;
    options.forEach((button, i) => {
      button.disabled = merged;
      const picked = i === choice;
      button.setAttribute("aria-pressed", picked);
      button.querySelector("svg").classList.toggle("picked", picked);
      button
        .querySelector("use")
        .setAttribute("href", picked ? "#tick" : i ? "#back" : "#next");
    });
  }
}
$("#undoBtn").onclick = () => {
  const last = historyStack.pop();
  if (!last) return;
  edits.forEach((e, i) => {
    e.choice = last[i].choice;
    e.input.value = last[i].value;
  });
  update();
};
$("#again").onclick = () => {
  merged = false;
  edits.forEach((e) => {
    e.choice = null;
    e.input.value = "";
  });
  historyStack.length = 0;
  update();
  edits[0].options[0].focus();
};
$("#card").onclick = () => {
  dialog.showModal();
  $(".reading").scrollTop = 0;
};
$("#backToDiff").onclick = () => dialog.close();
$("#confirm").onclick = () => {
  merged = true;
  dialog.close();
  update();
};
dialog.onclick = (e) => {
  if (e.target !== dialog) return;
  const rect = dialog.getBoundingClientRect();
  if (
    e.clientX < rect.left ||
    e.clientX > rect.right ||
    e.clientY < rect.top ||
    e.clientY > rect.bottom
  )
    dialog.close();
};
$("#appearance").onclick = () => {
  root.dataset.theme = root.classList.toggle("dark") ? "dark" : "light";
};
const frames = [
  [1000, 0],
  [466, 678],
  [678, 466],
  [678, 466],
  [951, 669],
  [951, 669],
  [669, 951],
  [669, 951],
];
$("select").onchange = () => {
  const i = $("select").selectedIndex;
  const [width, height] = frames[i];
  root.style.setProperty("--frame", width + "px");
  root.style.setProperty("--height", height ? height + "px" : "100dvh");
  root.classList.toggle("ios", !!i);
  const { body, gaps, headings, column } = baseline.metrics;
  const duo = {
    size: body.duo[0],
    line: body.duo[1],
    width: column.duo,
    title: headings.title.duo[0],
    "title-line": headings.title.duo[1],
    "title-gap": headings.title.duo[3],
    "enter-gap": gaps.enter.duo,
  };
  for (const [name, value] of Object.entries(duo)) {
    const prop = "--prose-" + name;
    if (i) root.style.setProperty(prop, value + "px");
    else root.style.removeProperty(prop);
  }
};
update();
