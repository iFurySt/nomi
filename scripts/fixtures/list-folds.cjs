const assert = require("node:assert/strict");
module.exports = async ({ win, js, until, shot }) => {
  const source = [
    "1. 整理行程\n   1. 周六上午\n      1. 参观博物馆\n2. 预订车票",
    "随身物品",
    "- 相机\n  - 备用电池\n- 水壶",
    "出发前",
    "- [ ] 收拾行李\n  - [ ] 放好证件\n- [ ] 关灯\n- [ ] 锁门",
  ].join("\n\n");
  const repo = "window.canvasFixture.repository('local-device')";
  await js(`(async()=>{
    const repo=${repo}, d=await repo.load(), rev=d.revision;
    d.notes[0].title="周末旅行";
    d.blocks[0].source=${JSON.stringify(source)};
    d.revision++;
    await repo.save(d,[],rev)
  })()`);
  const reload = async () => {
    await new Promise((resolve) => {
      win.webContents.once("did-finish-load", resolve);
      win.reload();
    });
    await until("document.querySelector('.tiptap li input')");
    await js(`window.row = text => [...document.querySelectorAll('.tiptap li p')].find(p=>p.textContent===text);
      window.fold = () => document.querySelector('.writing-list-fold');
      window.editor = document.querySelector('.tiptap').editor;void 0`);
  };
  await reload();
  const revision = repo + ".load().then(d=>d.revision)";
  const initial = await js(revision);
  const markdown = await js("editor.getMarkdown()");
  const mouse = require("./fold-mouse.cjs")({ win, js });
  const hover = async (label, expanded) => {
    await mouse(`row("${label}")`);
    if (expanded === undefined)
      return assert.equal(await js("!!fold()"), false, label);
    assert.equal(await js("fold()?.ariaExpanded"), String(expanded), label);
    assert.ok(
      await js(`(()=>{
      const b=fold().getBoundingClientRect(), p=row("${label}").getBoundingClientRect();
      const g=document.querySelector(".writing-block-gutter").getBoundingClientRect();
      return g.left>=0 && g.right<=b.left+1 && b.right<=p.left && Math.abs(b.top+b.height/2-p.top-p.height/2)<1;
    })()`),
      "Handle, arrow and row alignment: " + label,
    );
  };
  const toggle = async (child, visible) => {
    await mouse("fold()", true);
    assert.equal(await js(`!!row("${child}").offsetHeight`), visible, child);
    assert.equal(await js("fold()?.ariaExpanded"), String(visible));
  };
  const away = async () => {
    await mouse("document.querySelector('.writing-title')");
    assert.equal(await js("!!fold()"), false);
  };
  await away();
  await shot("fold-idle");
  await hover("预订车票");
  await hover("参观博物馆");
  await hover("周六上午", true);
  await toggle("参观博物馆", false);
  await hover("整理行程", true);
  await shot("fold-ordered");
  await toggle("周六上午", false);
  await away();
  await hover("整理行程", false);
  await toggle("周六上午", true);
  assert.equal(await js('row("参观博物馆").offsetHeight'), 0);
  await hover("周六上午", false);
  await toggle("参观博物馆", true);
  await js(
    `editor.commands.setTextSelection(editor.view.posAtDOM(row("备用电池"),0));editor.view.focus()`,
  );
  await hover("相机", true);
  await toggle("备用电池", false);
  assert.equal(
    await js("editor.state.selection.$head.parent.textContent"),
    "相机",
  );
  await hover("水壶");
  await hover("放好证件");
  await hover("收拾行李", true);
  await toggle("放好证件", false);
  await shot("fold-task");
  assert.equal(
    await js("document.querySelector('.tiptap input').checked"),
    false,
  );
  await away();
  assert.equal(await js("editor.getMarkdown()"), markdown);
  assert.equal(await js(revision), initial);
  await reload();
  assert.equal(await js("document.querySelectorAll('.list-folded').length"), 2);
  await js("document.documentElement.dataset.theme='dark'");
  await win.webContents.debugger.sendCommand(
    "Emulation.setDeviceMetricsOverride",
    { width: 490, height: 820, deviceScaleFactor: 1, mobile: false },
  );
  await until("innerWidth===490");
  await hover("相机", false);
  await shot("fold-narrow");
  await win.webContents.debugger.sendCommand(
    "Emulation.clearDeviceMetricsOverride",
  );
  await until("innerWidth>600");
  const key = (keyCode, modifiers = []) => {
    for (const type of ["keyDown", "keyUp"])
      win.webContents.sendInputEvent({ type, keyCode, modifiers });
  };
  key("F", ["meta"]);
  await until("document.activeElement.matches('.note-find input')");
  await win.webContents.insertText("备用电池");
  await until('row("备用电池").offsetHeight>0');
  assert.equal(await js('row("放好证件").offsetHeight'), 0);
  key("Escape");
  await until("!document.querySelector('.note-find input')");
  assert.equal(await js(revision), initial);
  // Moving an item with an edit above it must also move its saved fold.
  await js(
    `editor.commands.setTextSelection(editor.view.posAtDOM(row("整理行程"),0));editor.view.focus()`,
  );
  await win.webContents.insertText("提前");
  await until(
    'row("提前整理行程") && document.querySelector("[data-save-state=saved]")',
  );
  assert.equal(await js('row("放好证件").offsetHeight'), 0);
  await reload();
  await until('row("提前整理行程")');
  assert.equal(await js('row("放好证件").offsetHeight'), 0);
  await mouse("document.querySelector('.tiptap input')", true);
  await until("document.querySelector('.tiptap input').checked");
  assert.equal(await js('row("放好证件").offsetHeight'), 0);
  await hover("收拾行李", false);
  await toggle("放好证件", true);
  await hover("关灯");
  await js(
    'editor.commands.setTextSelection(editor.view.posAtDOM(row("锁门"),0));editor.view.focus()',
  );
  key("Tab");
  await until('row("锁门").closest("ul").closest("li")');
  await hover("关灯", true);
  key("Tab", ["shift"]);
  await until('!row("锁门").closest("ul").closest("li")');
  await hover("关灯");
  console.log("List folding PASS");
};
