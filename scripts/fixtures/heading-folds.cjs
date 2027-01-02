const assert = require("node:assert/strict");
const foldMouse = require("./fold-mouse.cjs");
module.exports = async ({ win, js, until, shot }) => {
  const mouse = foldMouse({ win, js });
  const repo = "window.canvasFixture.repository('local-device')";
  const first = [
    "# 旅行计划",
    "## 第一天",
    "### 上午",
    "- 海边\n  - 白色灯塔",
    "### 下午",
    "去旧书店",
  ].join("\n\n");
  const last = [
    "回酒店",
    "## 第二天",
    "看日出",
    "#### 返程",
    "##### 交通",
    "###### 车次",
    "高铁",
    "# 预算",
    "# 行李",
    "带上相机",
    "# 备忘",
  ].join("\n\n");
  await js(`(async()=>{
    const repo=${repo},d=await repo.load(),rev=d.revision;
    d.notes[0].title="周末旅行";
    d.blocks[0].source=${JSON.stringify(first)};
    d.blocks.push({id:'link',type:'note-reference',documentId:d.id,noteId:d.notes[1].id,title:d.notes[1].title},
      {id:'last',type:'markdown',source:${JSON.stringify(last)}});
    d.notes[0].blocks.push('link','last');
    d.revision++;
    await repo.save(d,[],rev);
  })()`);
  async function reload() {
    await new Promise((resolve) => {
      win.webContents.once("did-finish-load", resolve);
      win.reload();
    });
    await until("document.querySelectorAll('.tiptap h1').length===4");
    await js(`window.row=text=>[...document.querySelectorAll(".tiptap :is(h1,h2,h3,h4,h5,h6,p)")].find(e=>e.textContent===text);
      window.fold=()=>document.querySelector(".writing-fold");
      window.ed=()=>row("第一天").closest(".tiptap").editor;void 0`);
  }
  await reload();
  const snapshot =
    repo + ".load().then(d=>[d.revision,d.blocks.map(b=>b.source)])";
  const before = await js(snapshot);
  const show = async (names, visible) => {
    for (const name of names) {
      const selector =
        name === "link"
          ? "document.querySelector('.note-link')"
          : `row("${name}")`;
      assert.equal(
        await js(`!!${selector}.getClientRects().length`),
        visible,
        name,
      );
    }
  };
  const hover = async (name, expanded) => {
    const target = `row("${name}")`;
    const rect = await js(`${target}.getBoundingClientRect().toJSON()`);
    if (rect.bottom > (await js("innerHeight")) || rect.top < 60)
      await js(`${target}.scrollIntoView({block:"center"})`);
    await mouse(target);
    if (expanded === undefined)
      return assert.equal(await js("!!fold()"), false, name);
    assert.equal(await js("fold()?.ariaExpanded"), String(expanded), name);
    assert.ok(
      await js(`(()=>{
      const el=${target}, r=el.getBoundingClientRect(), b=fold().getBoundingClientRect();
      const g=fold().nextElementSibling.getBoundingClientRect();
      return g.left>=0 && g.right<=b.left+1 && b.right<=r.left+1 && Math.abs(b.top+b.height/2-r.top-parseFloat(getComputedStyle(el).lineHeight)/2)<1;
    })()`),
      name + " alignment",
    );
  };
  const click = () => mouse("fold()", true);
  const away = async () => {
    await mouse("document.querySelector('.writing-title')");
    assert.equal(await js("!!fold()"), false);
  };
  const checkHeadingGap = async (expanded) => {
    const point = await js(`(()=>{
      const r=row("第一天").getBoundingClientRect();
      const bottom=row("旅行计划").getBoundingClientRect().bottom;
      if (r.top-bottom<2) throw Error("Expected a gap above the heading");
      return {x:Math.round(r.left+12),y:Math.round((bottom+r.top)/2)};
    })()`);
    await win.webContents.debugger.sendCommand("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      ...point,
    });
    const gutter =
      'row("第一天").closest(".writing-rich-frame").querySelector(".writing-block-gutter")';
    await until(`getComputedStyle(${gutter}).opacity === "1"`);
    assert.equal(
      await js("fold()?.ariaExpanded"),
      String(expanded),
      "heading gap",
    );
    const position = `[${gutter}, fold()].map(el => {
      const {x, y} = el.getBoundingClientRect();
      return [x, y];
    })`;
    const start = await js(position);
    await hover("第一天", expanded);
    assert.deepEqual(await js(position), start, "moving onto heading text");
    await mouse("fold()");
    assert.deepEqual(await js(position), start, "moving onto arrow");
    await mouse(`${gutter}.querySelector("[draggable]")`);
    assert.deepEqual(await js(position), start, "moving onto drag handle");
  };
  await away();
  await shot("heading-idle");
  await require("./block-motion.cjs")({ win, js, mouse, away });
  await checkHeadingGap(true);
  await away();
  for (const title of ["车次", "交通", "返程"]) {
    await hover(title, true);
    await click();
    await show(["高铁"], false);
    await show(["预算"], true);
    await hover(title, false);
    await click();
    await show(["高铁"], true);
  }
  await js("row('旅行计划').scrollIntoView({block:'center'})");
  await hover("预算");
  await hover("备忘");
  await hover("海边", true);
  await click();
  await hover("上午", true);
  await click();
  await show(["海边", "白色灯塔"], false);
  await show(["下午", "去旧书店", "link"], true);
  await away();
  await hover("上午", false);
  await click();
  await show(["海边"], true);
  await show(["白色灯塔"], false);
  await mouse('row("回酒店")', true);
  await hover("下午", true);
  await click();
  await show(["去旧书店", "link", "回酒店"], false);
  await show(["第二天", "看日出"], true);
  assert.equal(
    await js("ed().state.selection.$head.parent.textContent"),
    "下午",
  );
  // The first editor ends inside the fold and the next starts inside it.
  // The hidden link between the two must not become selected.
  await js("ed().view.focus()");
  for (const [keyCode, text] of [
    ["Down", "第二天"],
    ["Up", "下午"],
  ]) {
    for (const type of ["keyDown", "keyUp"])
      win.webContents.sendInputEvent({ type, keyCode });
    await until(
      `document.activeElement.editor?.state.selection.$head.parent.textContent === "${text}"`,
    );
    await show(["去旧书店", "link", "回酒店"], false);
  }
  await hover("第一天", true);
  await mouse("fold()");
  await until(`getComputedStyle(fold()).backgroundColor === "rgba(0, 0, 0, 0)" &&
    getComputedStyle(fold().querySelector("svg")).color === "rgb(51, 112, 255)"`);
  assert.equal(await js("fold().querySelector('svg').getBoundingClientRect().width"), 20);
  await js(`window.arrow = fold().querySelector('svg');
    window.transitions = [];
    arrow.addEventListener("transitionrun", e => transitions.push(e.propertyName)); void 0`);
  await shot("heading-hover");
  await click();
  if (await js("matchMedia('(prefers-reduced-motion: no-preference)').matches"))
    await until("transitions.includes('transform')");
  await until(`fold()?.querySelector("svg") === arrow &&
    getComputedStyle(arrow).transform === "matrix(0, -1, 1, 0, 0, 0)"`);
  await show(["上午", "下午", "海边", "link", "回酒店"], false);
  await hover("旅行计划", true);
  await click();
  await show(["第一天", "第二天", "看日出"], false);
  await show(["旅行计划", "预算", "行李"], true);
  await away();
  assert.deepEqual(await js(snapshot), before);
  await reload();
  await until('!row("第二天").offsetHeight');
  await show(["第一天", "link", "看日出"], false);
  await hover("旅行计划", false);
  await click();
  await show(["第一天", "第二天", "看日出"], true);
  await show(["上午", "下午", "回酒店"], false);
  await checkHeadingGap(false);
  await click();
  await show(["上午", "下午"], true);
  await show(["去旧书店", "link", "回酒店"], false);
  await hover("旅行计划", true);
  await click();
  await mouse("document.querySelector('.writing-outline-rail')");
  await until(
    "document.querySelector('.writing-outline-panel [role=navigation] button')",
  );
  await js(
    `[...document.querySelectorAll(".writing-outline-panel [role=navigation] button")].find(el=>el.textContent==="上午").click()`,
  );
  await show(["上午", "海边"], true);
  await show(["白色灯塔", "回酒店"], false);
  await hover("旅行计划", true);
  await click();
  const press = (keyCode, modifiers = []) => {
    for (const type of ["keyDown", "keyUp"])
      win.webContents.sendInputEvent({ type, keyCode, modifiers });
  };
  press("F", ["meta"]);
  await until("document.activeElement.matches('.note-find input')");
  await win.webContents.insertText("白色灯塔");
  await until('row("白色灯塔").offsetHeight');
  await show(["回酒店"], false);
  press("Escape");
  await until("!document.querySelector('.note-find input')");
  assert.deepEqual(await js(snapshot), before);
  await js("document.documentElement.dataset.theme='dark'");
  await win.webContents.debugger.sendCommand(
    "Emulation.setDeviceMetricsOverride",
    { width: 490, height: 920, deviceScaleFactor: 1, mobile: false },
  );
  await until("innerWidth===490");
  await hover("下午", false);
  await shot("heading-narrow");
  await click();
  await show(["去旧书店", "link", "回酒店"], true);
  await hover("第一天", true);
  await click();
  await js(
    'ed().commands.setTextSelection(ed().view.posAtDOM(row("旅行计划"),0));ed().view.focus()',
  );
  await win.webContents.insertText("春节");
  await until(
    'row("春节旅行计划") && document.querySelector("[data-save-state=saved]")',
  );
  await reload();
  await until('row("春节旅行计划") && !row("上午").offsetHeight');
  await show(["第二天"], true);
  await js(
    `ed().commands.setTextSelection(ed().view.posAtDOM(row("第一天"),row("第一天").childNodes.length));ed().view.focus()`,
  );
  press("Enter");
  await until('ed().state.selection.$head.parent.type.name==="paragraph"');
  await win.webContents.insertText("临时安排");
  await until('row("临时安排")');
  await show(["临时安排", "上午", "下午", "link"], true);
  console.log("Heading folding PASS");
};
