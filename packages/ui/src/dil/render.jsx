import React, { useEffect, useState, useRef } from "react";
import {
  DilArrowDown as ArrowDown,
  DilArrowRight as ArrowRight,
  DilRefreshCw as RefreshCw,
  DilRepeat as Repeat,
  DilShuffle as Shuffle,
  DilCircleX as CircleX,
  DilCircleAlert as CircleAlert,
  DilCircleMinus as CircleMinus,
  DilHouse as House,
  DilSearch as Search,
  DilSettings as Settings,
  DilUser as User,
  DilBot as Bot,
  DilBrain as Brain,
  DilCpu as Cpu,
  DilDatabase as Database,
  DilCloud as Cloud,
  DilGlobe as Globe,
  DilTerminal as Terminal,
  DilCode as Code,
  DilCalendar as Calendar,
  DilMail as Mail,
  DilBell as Bell,
  DilClock as Clock,
  DilFolder as Folder,
  DilFileText as FileText,
  DilLayers as Layers,
  DilWorkflow as Workflow,
  DilNetwork as Network,
  DilZap as Zap,
  DilShield as Shield,
  DilActivity as Activity,
  DilCopy as Copy,
  DilMinus as Minus,
  DilPlus as Plus,
  DilInfo as Info,
  DilCircleCheck as CircleCheck,
  DilPlay as Play,
  DilPause as Pause,
  DilRotateCcw as RotateCcw,
  DilExternalLink as ExternalLink,
  DilMessageCircle as MessageCircle,
  DilCheck as Check,
  DilChevronLeft as ChevronLeft,
  DilChevronRight as ChevronRight,
  DilCircleHelp as CircleHelp,
  DilX as X,
} from "../components/icons";
import katex from "katex";
import "katex/dist/katex.min.css";
import { frame } from "../../../core/src/dil/evaluate.mjs";
import { Chart, Diagram, Graph } from "./visuals.jsx";
import { createLowlight, common } from "lowlight";
import "./dil.css";
const { typescript, python } = common;
const light = createLowlight({ typescript, python });
const icons = {
  "arrow-down": ArrowDown,
  "arrow-right": ArrowRight,
  "refresh-cw": RefreshCw,
  repeat: Repeat,
  shuffle: Shuffle,
  "x-circle": CircleX,
  "alert-circle": CircleAlert,
  "minus-circle": CircleMinus,
  "chevron-right": ChevronRight,
  "chevron-left": ChevronLeft,
  home: House,
  search: Search,
  settings: Settings,
  user: User,
  bot: Bot,
  brain: Brain,
  cpu: Cpu,
  database: Database,
  cloud: Cloud,
  globe: Globe,
  terminal: Terminal,
  code: Code,
  calendar: Calendar,
  mail: Mail,
  bell: Bell,
  clock: Clock,
  folder: Folder,
  "file-text": FileText,
  layers: Layers,
  workflow: Workflow,
  network: Network,
  zap: Zap,
  shield: Shield,
  activity: Activity,
  copy: Copy,
  minus: Minus,
  plus: Plus,
  info: Info,
  "check-circle": CircleCheck,
  play: Play,
  pause: Pause,
  "rotate-ccw": RotateCcw,
  "external-link": ExternalLink,
  "message-circle": MessageCircle,
};
function Formula({ value, block }) {
  const html = katex.renderToString(value, {
    displayMode: !!block,
    trust: false,
    maxExpand: 256,
    maxSize: 10,
    throwOnError: false,
  });
  return (
    <span
      className={block ? "formula block" : "formula"}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
function inline(s) {
  return s
    .split(/(\*\*[^*]+\*\*|\*[^*]+\*|~~[^~]+~~|\x60[^\x60]+\x60)/)
    .map((v, i) => {
      if (!v || i % 2 === 0) return v;
      const name = v.startsWith("**")
        ? "strong"
        : v.startsWith("*")
          ? "em"
          : v.startsWith("~~")
            ? "s"
            : "code";
      const n = ["strong", "s"].includes(name) ? 2 : 1;
      return React.createElement(name, { key: i }, v.slice(n, -n));
    });
}
function prose(raw, wrap = true) {
  return raw
    .trim()
    .split(/\n\s*\n/)
    .map((s, i) => {
      s = s.trim();
      if (!s) return null;
      if (wrap && /^#{1,3} /.test(s))
        return React.createElement(
          "h" + s.indexOf(" "),
          { key: i },
          inline(s.slice(s.indexOf(" ") + 1)),
        );
      if (s.startsWith("|") && s.includes("---")) {
        const [columns, align, ...rows] = s.split("\n").map((row) =>
          row
            .trim()
            .slice(1, -1)
            .split("|")
            .map((v) => v.trim()),
        );
        return (
          <div key={i} className="tableWrap">
            <table>
              <tbody>
                {[columns, ...rows].map((cells, j) => (
                  <tr key={j}>
                    {cells.map((v, k) =>
                      React.createElement(
                        j ? "td" : "th",
                        {
                          key: k,
                          style: {
                            textAlign: align[k]?.endsWith(":")
                              ? "right"
                              : "left",
                          },
                        },
                        inline(v),
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      return wrap ? (
        <p key={i}>{inline(s)}</p>
      ) : (
        <React.Fragment key={i}>{inline(s)}</React.Fragment>
      );
    });
}
function CodeBlock({ raw, language, editable, host }) {
  const [value, setValue] = useState(raw.trimEnd()),
    [editing, edit] = useState(false);
  if (language === "mermaid") return <Diagram source={value} />;
  const tokens = light.registered(language)
    ? light.highlight(language, value).children
    : [{ value }];
  const render = (a, i) =>
    a.type === "element" ? (
      <span key={i} className={a.properties.className.join(" ")}>
        {a.children.map(render)}
      </span>
    ) : (
      a.value
    );
  return (
    <div className="codeblock">
      <div>
        <Code size={16} />
        {{ typescript: "TypeScript", python: "Python" }[language] ?? language}
        <span style={{ flex: 1 }} />
        {editable && (
          <button onClick={() => edit(!editing)}>
            {editing ? "完成" : "编辑"}
          </button>
        )}
        <button aria-label="复制代码" onClick={() => host.copy(value)}>
          <Copy size={16} />
        </button>
      </div>
      {editing ? (
        <textarea
          rows={Math.max(5, value.split("\n").length)}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      ) : (
        <pre tabIndex={0}>{tokens.map(render)}</pre>
      )}
    </div>
  );
}
function Popover({ children }) {
  const [opened, toggle] = useState(false),
    ref = useRef();
  useEffect(() => {
    function outside(e) {
      if (
        e.key === "Escape" ||
        (e.type === "pointerdown" && !ref.current?.contains(e.target))
      )
        toggle(false);
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", outside);
    };
  }, []);
  return (
    <div className="popover" ref={ref}>
      <div onClick={() => toggle(!opened)}>{children[0]}</div>
      {opened && <aside>{children[1]}</aside>}
    </div>
  );
}
function Carousel({ children }) {
  const track = useRef();
  function move(d) {
    track.current.scrollBy({
      left: d * track.current.clientWidth * 0.7,
      behavior: "smooth",
    });
  }
  return (
    <div className="rail">
      <div className="carousel" ref={track}>
        {children}
      </div>
      <button aria-label="上一张" onClick={() => move(-1)}>
        <ChevronLeft />
      </button>
      <button aria-label="下一张" onClick={() => move(1)}>
        <ChevronRight />
      </button>
    </div>
  );
}
function Media({ photos, label }) {
  const [active, set] = useState(0),
    dialog = useRef();
  if (!photos.every(Boolean)) return <div className="notice">{label}</div>;
  return (
    <div className={"media " + (photos.length > 1 ? "bento" : "")}>
      {photos.map((url, i) => (
        <button
          key={i}
          onClick={() => {
            set(i);
            dialog.current.showModal();
          }}
        >
          <img src={url} alt={Array.isArray(label) ? label[i] : label} />
        </button>
      ))}
      <dialog ref={dialog} onClick={() => dialog.current.close()}>
        <img src={photos[active]} alt="图片预览" />
        <button aria-label="关闭">
          <X />
        </button>
      </dialog>
    </div>
  );
}
function MapPanel({ points, asset, spots = {} }) {
  const [selected, set] = useState(null),
    [zoom, toggle] = useState(false);
  if (!asset) return <p>{points.map((p) => p.name).join(" · ")}</p>;

  return (
    <div className="map">
      <div
        style={{
          transform: zoom ? "scale(1.6)" : "",
          transformOrigin: selected
            ? spots[selected.id].map((v) => v + "%").join(" ")
            : "center",
        }}
      >
        <img src={asset} alt="地图快照" />
        {points.map(
          (p) =>
            spots[p.id] && (
              <button
                key={p.id}
                aria-label={p.name}
                className="pin"
                style={{
                  left: spots[p.id][0] + "%",
                  top: spots[p.id][1] + "%",
                }}
                onClick={() => set(selected === p ? null : p)}
              />
            ),
        )}
      </div>
      <button
        className="mapzoom"
        aria-label="切换地图缩放"
        onClick={() => toggle(!zoom)}
      >
        {zoom ? <Minus /> : <Plus />}
      </button>
      <button className="mapnote" onClick={() => set(null)}>
        {selected
          ? selected.icon + " " + selected.address + " ×"
          : "地图快照 · 点击地点"}
      </button>
    </div>
  );
}

const color = (v) =>
  ({
    secondary: "#626262",
    success: "#296840",
    danger: "#d84b48",
    warning: "#8b461b",
    info: "#216cb2",
    default: "#151515",
    "surface-secondary": "var(--dil-surface-secondary)",
    "surface-tertiary": "var(--dil-surface-tertiary)",
    surface: "var(--dil-surface)",
  })[v] ?? v;
const times = (x) => (typeof x === "number" ? 4 * x : x);
const align = (x) =>
  ({ between: "space-between", start: "flex-start", end: "flex-end" })[x] ?? x;
function style(p, name) {
  return {
    width: p.width ?? p.size,
    height: p.height ?? p.size,
    gap: times(p.gap),
    padding: times(p.padding),
    backgroundColor: color(p.background),
    opacity: p.opacity,
    border:
      name === "box" && p.border
        ? (p.border.size ?? 1) +
          "px solid " +
          (color(p.border.color) ?? "#e2e2e2")
        : undefined,
    borderRadius: { xs: 4, sm: 6, md: 8, lg: 16, xl: 20, full: 999 }[p.radius],
    flex: p.flex,
    flexWrap: p.wrap,
    alignItems:
      name === "card"
        ? undefined
        : align(
            p.align ?? (name === "row" && p.height ? "stretch" : undefined),
          ),
    justifyContent: align(p.justify),
    overflow: p.clip ? "hidden" : undefined,
    flexDirection: p.direction === "row" ? "row" : undefined,
    gridColumn: p.span ? "span " + p.span : undefined,
  };
}
const svgTags = new Set(
  "svg circle rect polygon path text defs linearGradient radialGradient stop g line clipPath ellipse polyline".split(
    " ",
  ),
);
const svgAttrs = new Set(
  "viewBox width height x y x1 x2 y1 y2 r cx cy rx ry points fill d stroke strokeWidth fillOpacity strokeOpacity strokeDasharray transform opacity id fontSize fontWeight strokeLinecap strokeLinejoin textAnchor offset stopColor clipPath".split(
    " ",
  ),
);
function drawSVG({ name, props, children }, i, prefix) {
  if (!svgTags.has(name)) return null;
  const attrs = { key: i };
  for (const [k, v] of Object.entries(props)) {
    if (!svgAttrs.has(k)) continue;
    if (k === "id") {
      if (/^[\w-]+$/.test(v)) attrs[k] = prefix + v;
    } else if (
      ["fill", "stroke", "clipPath", "stopColor"].includes(k) &&
      /url|\\|\/\*/i.test(String(v))
    ) {
      if (/^url\(#[\w-]+\)$/.test(v)) attrs[k] = v.replace("#", "#" + prefix);
    } else attrs[k] = v;
  }
  return React.createElement(
    name,
    attrs,
    children.map((v, j) => (typeof v === "string" ? v : drawSVG(v, j, prefix))),
  );
}
function merge(items) {
  const result = [];
  for (const item of items) {
    if (typeof item === "string" && typeof result.at(-1) === "string")
      result[result.length - 1] += item;
    else result.push(item);
  }
  return result.filter((item) => typeof item !== "string" || item.trim());
}
function renderList(items, ctx, parent = "root") {
  const result = [];
  for (const [i, n] of merge(items).entries()) {
    if (typeof n === "string") {
      const wrap = [
        "root",
        "card",
        "box",
        "list-item",
        "popover-content",
        "carousel-item",
        "pressable",
      ].includes(parent);
      if (
        n.trim().endsWith("：") &&
        parent === "root" &&
        items.some((v) => v.name === "Entity")
      )
        result.push(<span key={i}>{n.trim()}</span>);
      else
        result.push(<React.Fragment key={i}>{prose(n, wrap)}</React.Fragment>);
      continue;
    }
    const { props: p, name, raw } = n;
    const children = () => renderList(n.children, ctx, name);
    const st = style(p, name);
    function render() {
      switch (name) {
        case "svg":
          return drawSVG(n, i, ctx.prefix + "-" + i + "-");
        case "math":
          return <Formula {...p} />;
        case "CodeBlock":
          return <CodeBlock raw={raw} {...p} host={ctx.host} />;
        case "Graph":
          return (
            <Graph expressions={p.expressions}>
              <Formula value={p.expressions[0].latex} />
            </Graph>
          );
        case "table":
          return (
            <div className="tableWrap">
              <table>
                <tbody>{children()}</tbody>
              </table>
            </div>
          );
        case "table-row":
          return <tr>{children()}</tr>;
        case "table-cell":
          return <td style={{ textAlign: p.align }}>{children()}</td>;
        case "Chart":
          return <Chart data={p.content} />;
        case "AsyncImage":
        case "AsyncImageGroup":
          return (
            <Media
              label={p.query}
              photos={[p.query].flat().map((q) => ctx.media.images?.[q])}
            />
          );
        case "MapWidgetV3":
          return (
            <MapPanel
              points={p.points}
              asset={ctx.media.map}
              spots={ctx.media.spots}
            />
          );
        case "Entity":
          return (
            <button
              className="entity"
              onClick={() => ctx.host.detail(p.value + " · " + p.category)}
            >
              {p.value}
            </button>
          );
        case "icon": {
          const Icon = Object.hasOwn(icons, p.name)
            ? icons[p.name]
            : CircleHelp;
          return (
            <Icon
              size={{ sm: 16, "2xl": 24, "3xl": 30 }[p.size] ?? 18}
              color={color(p.color)}
              strokeWidth={1.9}
            />
          );
        }
        case "stack-item":
          return (
            <div
              className="stack-item"
              style={{
                inset: times(p.inset ?? 0),
                alignItems: align(p.placement?.split("-")[0] ?? "center"),
                justifyContent: align(p.placement?.split("-")[1] ?? "center"),
              }}
            >
              {children()}
            </div>
          );
        case "grid":
          return (
            <div
              className="grid"
              style={{
                ...st,
                gridTemplateColumns: "repeat(" + p.columns + ",minmax(0,1fr))",
              }}
            >
              {children()}
            </div>
          );
        case "card":
        case "row":
        case "box":
        case "col":
        case "grid-item":
        case "stack":
        case "spacer":
        case "divider":
        case "carousel-item":
        case "popover-content":
        case "list":
        case "list-item":
          return (
            <div className={name} style={st}>
              {children()}
            </div>
          );
        case "carousel":
          return <Carousel>{children()}</Carousel>;
        case "popover":
          return <Popover>{children()}</Popover>;
        case "popover-trigger":
          return children();
        case "title":
        case "text":
        case "caption":
        case "label":
        case "badge":
        case "underline":
          return (
            <span
              className={name + " size-" + (p.size ?? "default")}
              style={{
                color: color(p.color),
                width: p.width,
                flexShrink: p.width ? 0 : undefined,
                textDecoration: p.lineThrough ? "line-through" : undefined,
                textAlign: p.textAlign,
                fontVariantNumeric: p.tabularNums ? "tabular-nums" : undefined,
                whiteSpace: p.preserveWhitespace ? "pre-wrap" : undefined,
                fontWeight: p.weight === "medium" ? 500 : undefined,
              }}
            >
              {children()}
            </span>
          );
        case "button":
          return (
            <button
              className={
                "action " +
                (p.variant ?? "primary") +
                (p.block ? " wide" : "") +
                (p.uniform ? " uniform" : "") +
                (p.size === "sm" ? " small" : "")
              }
              disabled={p.disabled}
              onClick={() => p.onClick?.()}
            >
              {children()}
            </button>
          );
        case "pressable":
          return (
            <button
              className="pressable"
              style={{
                ...st,
                borderColor: color(
                  p.border?.color === "default" ? "#ddd" : p.border?.color,
                ),
                borderWidth: p.border === true ? 1 : p.border?.size,
                borderStyle: p.border ? "solid" : undefined,
              }}
              onClick={() => p.onClick?.()}
            >
              {children()}
            </button>
          );
        case "slider":
          return (
            <div className="slider">
              <input
                type="range"
                aria-label={p.label ?? "数值 " + (i + 1)}
                min={p.min}
                max={p.max}
                step={p.step}
                value={p.value}
                onChange={(e) => p.onChange?.(e.target.valueAsNumber)}
              />
              {p.marks && (
                <div>
                  {p.marks.map((m) => (
                    <span key={m.value}>{m.label}</span>
                  ))}
                </div>
              )}
            </div>
          );
        case "input":
        case "textarea":
        case "date-picker": {
          const Control = name === "textarea" ? "textarea" : "input";
          return (
            <Control
              className="field"
              type={
                name === "date-picker"
                  ? "date"
                  : ["number", "email", "text", "search"].includes(p.inputType)
                    ? p.inputType
                    : "text"
              }
              placeholder={p.placeholder}
              value={p.value}
              rows={p.rows}
              onChange={(e) => p.onChange?.(e.target.value)}
            />
          );
        }
        case "checkbox":
          return (
            <label className="check">
              <input
                type="checkbox"
                checked={p.checked}
                onChange={(e) => p.onChange?.(e.target.checked)}
              />
              <span>
                <Check size={14} />
              </span>
              <span
                style={{
                  textDecoration:
                    p.checked && p.lineThrough ? "line-through" : undefined,
                }}
              >
                {children()}
              </span>
            </label>
          );
        case "radio-group":
          return (
            <div className="radios">
              {merge(n.children).map((o) => (
                <label className="check" key={o.props.value}>
                  <input
                    type="radio"
                    checked={p.value === o.props.value}
                    onChange={() => p.onChange?.(o.props.value)}
                  />
                  <span />
                  {renderList(o.children, ctx, "radio")}
                </label>
              ))}
            </div>
          );
        case "select":
          return (
            <select
              className="field"
              value={p.value}
              onChange={(e) => p.onChange?.(e.target.value)}
            >
              {p.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          );
        case "segmented-control":
          return (
            <div className="segments">
              {p.options.map((o) => (
                <button
                  aria-pressed={o.value === p.value}
                  key={o.value}
                  onClick={() => p.onChange?.(o.value)}
                >
                  {o.label}
                </button>
              ))}
            </div>
          );
        default:
          return <span className="notice">未支持 {name}</span>;
      }
    }
    result.push(<React.Fragment key={i}>{render()}</React.Fragment>);
  }
  return result;
}
export function Document({
  program,
  host,
  media = {},
  id,
  state: controlled,
  onChange,
  renderExample,
  initialState = {},
}) {
  const [local, setLocal] = useState(initialState),
    state = controlled ?? local,
    update = onChange ?? setLocal,
    [, tick] = useState(0);
  const { nodes, interval } = frame(
    program,
    state,
    (id, next, init) =>
      update((old) => ({
        ...old,
        [id]:
          typeof next === "function"
            ? next(Object.hasOwn(old, id) ? old[id] : init)
            : next,
      })),
    host,
  );
  useEffect(() => {
    if (!interval) return;
    const timer = setInterval(() => tick((t) => t + 1), interval);
    return () => clearInterval(timer);
  }, [interval]);
  if (renderExample)
    return nodes.map((node, index) =>
      renderExample(
        renderList([node], { host, media, prefix: id + "-" + index }),
        index,
      ),
    );
  // Inline math and host entities share a paragraph with surrounding prose.
  const blocks = [];
  for (const entry of nodes) {
    if (typeof entry === "string") {
      for (const part of entry.split(/(\n\s*\n)/)) {
        if (!part) continue;
        if (/^\n\s*\n$/.test(part)) {
          blocks.push([]);
          continue;
        }
        if (!blocks.length) blocks.push([]);
        blocks.at(-1).push(part);
      }
    } else {
      if (!blocks.length) blocks.push([]);
      blocks.at(-1).push(entry);
    }
  }
  return (
    <section className="dil">
      {program.title && (
        <h1>
          {id}. {program.title}
        </h1>
      )}
      {blocks.map((block, i) => {
        const inlineOnly = block.some(
          (v) => v.name === "Entity" || (v.name === "math" && !v.props.block),
        );
        return inlineOnly ? (
          <p key={i}>{renderList(block, { host, media, prefix: id }, "p")}</p>
        ) : (
          <React.Fragment key={i}>
            {renderList(block, { host, media, prefix: id })}
          </React.Fragment>
        );
      })}
    </section>
  );
}
