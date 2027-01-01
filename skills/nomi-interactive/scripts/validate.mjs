import { readFileSync } from "node:fs";
import { parseInteractiveProgram, prepareDil, frame } from "./runtime.mjs";
try {
  const [file, trace] = process.argv.slice(2);
  if (!file) throw Error("Usage: node validate.mjs lesson.dil [events.json]");
  const tree = prepareDil(parseInteractiveProgram(readFileSync(file, "utf8")));
  const state = Object.create(null);
  const update = (key, value, initial) => {
    state[key] =
      typeof value === "function"
        ? value(Object.hasOwn(state, key) ? state[key] : initial)
        : value;
  };
  const events = trace ? JSON.parse(readFileSync(trace, "utf8")) : [];
  if (!Array.isArray(events) || events.length > 256)
    throw Error("Invalid events");
  const render = () => frame(tree, state, update).nodes;
  let nodes = render();
  for (const event of events) {
    const action = Object.hasOwn(event, "click") ? "onClick" : "onChange";
    const handlers = [];
    function walk(list) {
      for (const n of list)
        if (typeof n !== "string") {
          if (n.props[action]) handlers.push(n.props);
          walk(n.children);
        }
    }
    walk(nodes);
    const index = event.click ?? event.change;
    if (
      !Number.isInteger(index) ||
      !handlers[index] ||
      handlers[index].disabled
    )
      throw Error("Unavailable control");
    handlers[index][action](event.value);
    nodes = render();
  }
  console.log(
    JSON.stringify({
      valid: true,
      diagnostics: tree.diagnostics,
      state,
      nodes,
    }),
  );
} catch (error) {
  console.error(
    JSON.stringify({
      valid: false,
      error: String(error.message ?? error).slice(0, 300),
    }),
  );
  process.exitCode = 1;
}
