const assert = require("node:assert/strict");

// Reuse the heading fixture's two rich editors and standalone document link.
module.exports = async ({ win, js, mouse, away }) => {
  const media = (value) =>
    win.webContents.debugger.sendCommand("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value }],
    });
  const sample = (time) =>
    js(`(()=>{
    const frame = document.querySelector(".writing-rich-frame:hover, .writing-block:hover:not(:has(.writing-rich-frame))");
    const gutter = frame.querySelector(":scope > .writing-block-gutter");
    const icons = [...frame.querySelectorAll(":scope > .writing-block-gutter > button > svg, :scope > .writing-fold > svg")];
    const moves = icons.flatMap(icon => icon.getAnimations()).filter(a => "translate" in a.effect.getKeyframes()[0]);
    const center = el => el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2;
    for(const a of moves) {
      a.pause();
      a.currentTime = ${time};
    }
    return {center:center(gutter), y:icons.map(center),
      duration:moves.map(a=>a.effect.getTiming().duration)};
  })()`);
  await media("no-preference");
  await away();
  await mouse('row("旅行计划")');
  const first = await sample(0);
  assert.deepEqual(first.duration, [], "first entry must snap");
  await mouse('row("上午")');
  const moving = await sample(55);
  assert.deepEqual(moving.duration, [160, 160, 160]);
  for (const y of moving.y) {
    assert.ok(
      y > first.center && y < moving.center,
      "expected in-flight icons",
    );
    assert.ok(Math.abs(y - moving.y[0]) < 1, "grip and arrow stay together");
  }
  await mouse('row("第一天")');
  const turn = await sample(0);
  for (const y of turn.y)
    assert.ok(
      Math.abs(y - moving.y[0]) < 1,
      "reversal starts at visual position",
    );
  await mouse("fold()");
  assert.deepEqual(
    (await sample(0)).duration,
    [],
    "hover snaps to click target",
  );
  await mouse('row("去旧书店")');
  assert.deepEqual(
    (await sample(80)).duration,
    [160, 160],
    "leaving the arrow",
  );
  await mouse('document.querySelector(".note-link")');
  const link = await sample(80);
  assert.deepEqual(link.duration, [160, 160], "entering a standalone block");
  await mouse('row("回酒店")');
  const next = await sample(0);
  assert.ok(Math.abs(next.y[0] - link.y[0]) < 1, "entering another editor");
  await away();
  await media("reduce");
  await mouse('row("第一天")');
  await mouse('row("上午")');
  assert.deepEqual((await sample(0)).duration, [], "reduced motion");
  await win.webContents.debugger.sendCommand("Emulation.setEmulatedMedia", {
    features: [],
  });
  await away();
};
