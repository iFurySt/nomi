import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compile, compileLessons, parse } from "./compile.mjs";
import { frame } from "../../packages/core/src/dil/evaluate.mjs";

function setup(name) {
  const source = readFileSync(
    new URL("../../docs/dil/examples/" + name + ".dil", import.meta.url),
    "utf8",
  );
  const [program] = compile(source);
  const state = {};
  const set = (id, value, initial) =>
    (state[id] =
      typeof value === "function" ? value(state[id] ?? initial) : value);
  function get(now) {
    const { nodes, interval } = frame(program, state, set, {}, now);
    const flatten = (nodes) =>
      nodes.flatMap((n) =>
        typeof n === "string" ? [n] : [n, ...flatten(n.children)],
      );
    const all = flatten(nodes);
    return {
      interval,
      text: all
        .filter((n) => typeof n === "string")
        .join("")
        .replace(/\s+/g, ""),
      find: (name) => all.filter((n) => n.name === name),
    };
  }
  return { get, program };
}

test("numbered sections keep the last character and omit surrounding prose", () => {
  const doc = "intro\n# 1. first\n{2}\n# 2. last\n{3}";
  for (const src of [doc, doc + "\n---\n# 能力总结\nignored"]) {
    const sections = compile(src);
    assert.equal(sections.length, 2);
    assert.equal(frame(sections[1], {}, () => {}).nodes.at(-1), "3");
  }
});
test("state, derived math, else-if and reset", () => {
  const { get } = setup("square");
  for (const [value, label] of [
    [-1, "负数"],
    [0, "零"],
    [0.5, "正数"],
  ]) {
    get().find("slider")[0].props.onChange(value);
    assert.ok(get().text.includes(label));
    assert.equal(
      get().find("math")[0].props.value,
      "x^2=" + (value * value).toFixed(2),
    );
  }
  get().find("button")[0].props.onClick();
  assert.equal(get().find("slider")[0].props.value, 1);
});
test("loop bindings and functional state updates", () => {
  const { get } = setup("task-list");
  const checks = get().find("checkbox");
  checks[2].props.onChange(true);
  assert.match(get().text, /2\/3/);
  checks[0].props.onChange(false);
  assert.deepEqual(
    get()
      .find("checkbox")
      .map((c) => c.props.checked),
    [false, false, true],
  );
  get().find("button")[0].props.onClick();
  assert.match(get().text, /0\/3/);
});
test("pause, resume and stop the clock", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const { get } = setup("clock");
  const click = (i = 0) => get(Date.now()).find("button")[i].props.onClick();
  click();
  assert.equal(get().interval, 100);
  t.mock.timers.tick(1000);
  click();
  t.mock.timers.tick(3000);
  assert.match(get().text, /1\.0/);
  click();
  t.mock.timers.tick(2000);
  assert.match(get().text, /3\.0/);
  click(1);
  assert.equal(get().interval, 0);
  assert.match(get().text, /0\.0/);
});
test("SVG, chart and code literals", () => {
  const axis = setup("axis").get();
  assert.deepEqual(
    axis.find("circle").map((n) => n.props.cx),
    [10, 60, 110],
  );
  const chart = setup("chart").get().find("Chart")[0].props.content;
  assert.equal(chart.layout, "vertical");
  assert.deepEqual(
    chart.data.map((r) => r.duration),
    [2, 5],
  );
  const literal = setup("literal").get();
  assert.equal(literal.find("slider").length, 0);
  assert.equal(literal.find("CodeBlock").length, 1);
  assert.equal(literal.find("math").length, 1);
});
test("recover unsupported card attribute and preserve the source", () => {
  const { get, program } = setup("prop-recovery");
  assert.equal(program.diagnostics.length, 1);
  assert.match(program.source, /align="center"/);
  assert.equal(get().find("card")[0].props.align, undefined);
  assert.equal(get().find("row")[0].props.align, "center");
  assert.equal(get().find("button")[0].props.uniform, true);
});
test("block global access, mutation, malformed syntax and automatic host actions", () => {
  const copied = [];
  const run = (s) =>
    frame(parse(s), {}, () => {}, { copy: (s) => copied.push(s) });
  for (const text of [
    "<card>",
    "{window}",
    "{[].constructor}",
    '{Math["__proto__"]}',
    "{new Date()}",
    "{a=3}",
    '{GenUI.copy("blocked")}',
  ])
    assert.throws(() => run(text));
  assert.deepEqual(copied, []);
  run('<button onClick={()=>GenUI.copy("clicked")}/>').nodes[0].props.onClick();
  assert.deepEqual(copied, ["clicked"]);
});

test("shared declarations, saved values and local numeric iteration", () => {
  const source = readFileSync(
    new URL("../../docs/dil/examples/shared.dil", import.meta.url),
    "utf8",
  );
  const [lesson] = compileLessons([
    {
      title: "example",
      declarations: source.slice(0, source.indexOf("<card")),
      progress: { n: 3, ignored: "not a binding" },
      examples: Array.from(source.matchAll(/<card\b[^]*?<\/card>/g), (m) => ({
        source: m[0],
      })),
    },
  ]);
  assert.deepEqual(lesson.saved, { n: 3 });
  const state = { ...lesson.saved };
  const run = () => frame(lesson, state, (key, v) => (state[key] = v)).nodes;
  assert.equal(run()[0].props.gap, 2);
  assert.equal(run()[1].children[1].children[0], "32 → 16 → 8 → 4");
  run()[0]
    .children.find((c) => c.name === "slider")
    .props.onChange(1);
  assert.equal(run()[1].children[1].children[0], "32 → 16");
  assert.equal(lesson.saved.n, 3);
  assert.equal(
    frame(lesson, {}, () => {}).nodes[1].children[1].children[0],
    "32 → 16 → 8",
  );
});

test("limits local work and rejects mutation outside the callback", () => {
  const run = (text) => frame(parse(text), {}, () => {});
  assert.throws(() => run("{Array.from({length:513})}"), /length/);
  assert.throws(
    () => run("{(()=>{for(let i=0;i<600;i++){}return 0})()}"),
    /limit/,
  );
  assert.throws(() => run("{@body const x=0}{(()=>{x=4})()}"), /local/);
  assert.equal(run("{Math.max(...[2,3,1])}").nodes[0], "3");
});
test("quoted math attributes decode one layer of escaped backslashes", () => {
  const matrix = String.raw`\begin{bmatrix}1&2\\3&4\end{bmatrix}`;
  const node = parse('<math value="' + matrix.replaceAll("\\", "\\\\") + '"/>')
    .nodes[0];
  assert.equal(node.attrs.value, matrix);
});
