import { parse } from "./parse.mjs";
import { frame } from "./evaluate.mjs";

const tags = new Set(
  "card title divider text caption underline row box col grid grid-item stack stack-item carousel carousel-item icon badge list list-item label input textarea spacer slider checkbox radio-group radio select segmented-control date-picker button pressable popover popover-trigger popover-content math Chart svg circle rect polygon path defs linearGradient stop radialGradient line g CodeBlock AsyncImage AsyncImageGroup MapWidgetV3 Entity polyline table table-row table-cell clipPath Graph ellipse".split(
    " ",
  ),
);
const cache = new Map();
function check(nodes) {
  for (const node of nodes) {
    if (node.name && !tags.has(node.name))
      throw Error("Unsupported component: " + node.name);
    if (node.children) check(node.children);
    for (const branch of node.branches ?? []) check(branch.children);
  }
}

export function prepareDil({ source }) {
  if (typeof source !== "string" || source.length > 200000 || !source.trim())
    throw Error("DIL 需要 1–200000 个字符。");
  if (cache.has(source)) return cache.get(source);
  if (/^\s*\{\s*["']/.test(source))
    throw Error("请使用 DIL 源码，不能导入 JSON 定义。");
  const tree = parse(source);
  if (!tree.nodes.some((n) => n.name || n.each || n.branches || n.expr))
    throw Error("未找到 DIL 组件或表达式。");
  check(tree.nodes);
  initialFrame(tree);
  if (cache.size >= 24) cache.delete(cache.keys().next().value);
  cache.set(source, tree);
  return tree;
}

export function parseInteractiveProgram(input) {
  if (
    typeof input !== "string" &&
    (!input ||
      typeof input !== "object" ||
      Object.keys(input).join() !== "source")
  )
    throw Error("交互块只支持 DIL 源码。");
  const source = typeof input === "string" ? input : input.source;
  prepareDil({ source });
  return { source };
}

function initialFrame(tree) {
  const noop = () => {};
  return frame(tree, {}, noop, {
    copy: noop,
    openUrl: noop,
    issueNewTurn: noop,
  }).nodes;
}

export function initialDilNodes(program) {
  return initialFrame(prepareDil(program));
}

export function hasInteraction(program) {
  const visit = (nodes) =>
    nodes.some(
      (n) =>
        typeof n !== "string" &&
        ((n.name === "CodeBlock" &&
          n.props.language === "mermaid" &&
          /^(flowchart (TD|TB)|graph (TD|TB)|sequenceDiagram)\s*\n/.test(
            n.raw.trim(),
          )) ||
          ([
            "slider",
            "input",
            "textarea",
            "date-picker",
            "checkbox",
            "radio-group",
            "segmented-control",
            "select",
          ].includes(n.name) &&
            typeof n.props.onChange === "function") ||
          (["pressable", "button"].includes(n.name) &&
            typeof n.props.onClick === "function") ||
          n.name === "Graph" ||
          visit(n.children)),
    );
  return visit(initialDilNodes(program));
}
