// Only evaluate local, bounded Nomi IR. The source conversation is not needed.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
const {outputFiles} = await build({entryPoints:[fileURLToPath(new URL("../../../packages/core/src/interactive/legacy.ts",import.meta.url))],bundle:true,write:false,format:"esm",platform:"node"});
const {
  parseInteractiveProgram,
  hydrateStudyState,
  evaluateProgram,
  validateResolvedProps,
  setStudyValue,
  runStudyAction,
} = await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));
for (const name of ["linear", "quadratic", "tangent"]) {
  const p = parseInteractiveProgram(
    readFileSync(new URL(name + ".nomi-ui.json", import.meta.url), "utf8"),
  );
  const initial = hydrateStudyState(p);
  assert.deepEqual(
    { ...initial },
    {
      linear: { a: 2, b: 1 },
      quadratic: { a: 1, b: 0, c: 0 },
      tangent: { x: 1 },
    }[name],
  );
  const values =
    name === "linear"
      ? [{}, { a: 0, b: 2 }, { a: -3, b: -4 }, { a: 3, b: 4 }]
      : name === "quadratic"
        ? [
            {},
            { a: 0, b: 1, c: -2 },
            { a: -3, b: 0, c: 4 },
            { a: 3, b: 4, c: -4 },
          ]
        : Array.from({ length: 71 }, (_, i) => ({ x: (i - 35) / 10 }));
  let count = 0;
  let state = initial;
  for (const inputs of values) {
    for (const [k, v] of Object.entries(inputs))
      state = setStudyValue(p, state, k, v);
    const r = evaluateProgram(p, state);
    for (const n of p.nodes)
      validateResolvedProps(n.component, r.props(n.id), n.version);
    const plot = r.props("plot"),
      { a, b, c, x } = state;
    const eq = (a, b) =>
      assert(Math.abs(a - b) < 1e-9, `Expected ${b}, received ${a}`);
    assert.equal(plot.series.length, name === "tangent" ? 2 : 1);
    assert.equal(plot.markers.length, 1);
    assert.equal(plot.markers[0].series, 0);
    assert.equal(plot.series[0].points.length, name === "tangent" ? 151 : 121);
    for (const [index, s] of plot.series.entries()) {
      assert.equal(s.series, index);
      const radius = name === "tangent" ? 3.9 : 3;
      for (const [i, pt] of s.points.entries()) {
        const t = pt.x;
        eq(t, -radius + (2 * radius * i) / (s.points.length - 1));
        eq(
          pt.y,
          name === "linear"
            ? a * t + b
            : name === "quadratic"
              ? a * t ** 2 + b * t + c
              : s.series === 0
                ? t ** 2
                : 2 * x * t - x ** 2,
        );
        count++;
      }
    }
    eq(
      plot.markers[0].y,
      name === "linear" ? b : name === "quadratic" ? c : x ** 2,
    );
    if (name === "tangent") {
      eq(plot.markers[0].x, x);
      eq(r.derived("slope"), 2 * x);
      assert.equal(plot.series[1].points.length, 151);
      assert(
        r
          .props("trend")
          .text.includes(x < 0 ? "为负" : x > 0 ? "为正" : "为零"),
      );
    }
    assert.deepEqual({ ...runStudyAction(p, state, "reset") }, { ...initial });
  }
  if (name === "tangent")
    for (const v of [-3.6, 0.05, 3.6])
      assert.throws(() => setStudyValue(p, initial, "x", v));
  console.log(`${name} · ${values.length} states · ${count} points`);
}
