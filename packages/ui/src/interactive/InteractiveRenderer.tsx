import { useLanguage } from "../i18n/language";
import { InteractiveDiagram } from "./InteractiveDiagram";
import { InteractiveTokenFlow } from "./InteractiveTokenFlow";
import { InteractiveStepper } from "./InteractiveStepper";
import { useId, useMemo } from "react";
import type { ReactNode } from "react";
import katex from "katex";
import { Undo2, RotateCcw } from "../components/icons";
import { Tooltip } from "../components/Tooltip";
import { InteractiveTable } from "./InteractiveTable";
import "katex/dist/katex.min.css";
import {
  evaluateProgram,
  validateResolvedProps,
  type InteractiveProgram,
  type StudyState,
  type Value,
  type PlotSeries,
  type PlotMarker,
  type PlotAxis,
} from "../../../core/src/interactive/legacy";
const fixed = (value: number, digits = 2) => {
  const rounded = value.toFixed(digits);
  return Number(rounded) === 0 ? (0).toFixed(digits) : rounded;
};
const colors = [
  "#169e83",
  "#548ed5",
  "#d68a33",
  "#9876bd",
  "#c77b96",
  "#619db0",
  "#85954c",
  "#a48b73",
];
function Formula({ source }: { source: string }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(source, {
        throwOnError: true,
        trust: false,
        strict: "error",
        maxExpand: 200,
        maxSize: 10,
        output: "htmlAndMathml",
      });
    } catch {
      return null;
    }
  }, [source]);
  return html ? (
    <div
      className="learning-formula"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  ) : (
    <pre className="learning-formula-error" role="status">
      {source}
    </pre>
  );
}
function Plot({
  series,
  markers,
  xAxis,
  yAxis,
  seriesLabels,
}: {
  series: PlotSeries[];
  markers: PlotMarker[];
  xAxis: PlotAxis;
  yAxis: PlotAxis;
  seriesLabels: string[];
}) {
  const { t } = useLanguage();
  const clipId = useId();
  const width = 720,
    height = 390,
    left = 66,
    top = 20,
    right = 20,
    bottom = 48;
  const x = (n: number) =>
    left +
    ((n - xAxis.domain[0]) / (xAxis.domain[1] - xAxis.domain[0])) *
      (width - left - right);
  const y = (n: number) =>
    height -
    bottom -
    ((n - yAxis.domain[0]) / (yAxis.domain[1] - yAxis.domain[0])) *
      (height - top - bottom);
  const fmt = (n: number) =>
    yAxis.format === "percent" ? `${Math.round(n * 100)}%` : fixed(n);
  const rows = markers.map((m) => ({
    label: seriesLabels[m.series] ?? `Series ${m.series + 1}`,
    x: m.x,
    y: m.y,
  }));
  return (
    <figure className="learning-plot">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${xAxis.label} → ${yAxis.label}`}
      >
        <defs>
          <clipPath id={clipId}>
            <rect
              x={left}
              y={top}
              width={width - left - right}
              height={height - top - bottom}
            />
          </clipPath>
        </defs>
        {Array.from({ length: 5 }, (_, i) => {
          const n =
            yAxis.domain[0] + ((yAxis.domain[1] - yAxis.domain[0]) * i) / 4;
          return (
            <g key={`y${i}`}>
              <line
                className="learning-grid"
                x1={left}
                x2={width - right}
                y1={y(n)}
                y2={y(n)}
              />
              <text x={left - 14} y={y(n) + 5} textAnchor="end">
                {fmt(n)}
              </text>
            </g>
          );
        })}
        {Array.from({ length: 5 }, (_, i) => {
          const n =
            xAxis.domain[0] + ((xAxis.domain[1] - xAxis.domain[0]) * i) / 4;
          return (
            <g key={`x${i}`}>
              <line
                className="learning-grid"
                x1={x(n)}
                x2={x(n)}
                y1={top}
                y2={height - bottom}
              />
              <text x={x(n)} y={height - bottom + 27} textAnchor="middle">
                {Number(n.toFixed(2))}
              </text>
            </g>
          );
        })}
        <g clipPath={`url(#${clipId})`}>
          {series.map((s) => (
            <path
              key={s.series}
              data-series={s.series}
              d={s.points
                .map(
                  (p, i) =>
                    `${i ? "L" : "M"}${x(p.x).toFixed(2)},${y(p.y).toFixed(2)}`,
                )
                .join(" ")}
              fill="none"
              stroke={colors[s.series]}
              strokeWidth={3}
              strokeLinecap="round"
            />
          ))}
          {markers.map((m) => (
            <circle
              key={m.series}
              cx={x(m.x)}
              cy={y(m.y)}
              r={6}
              fill={colors[m.series]}
              stroke="var(--text)"
              strokeWidth={1.3}
            >
              <title>
                {seriesLabels[m.series]}: {fmt(m.y)}
              </title>
            </circle>
          ))}
        </g>
        <text x={left} y={14}>
          {yAxis.label}
        </text>
        <text x={width - right} y={height - 2} textAnchor="end">
          {xAxis.label}
        </text>
      </svg>
      <figcaption className="learning-legend">
        {rows.map((r, i) => (
          <span key={r.label}>
            <i style={{ background: colors[markers[i].series] }} />
            {r.label}
            <strong data-probability={markers[i].series}>
              {yAxis.format === "percent" ? `${fixed(r.y * 100)}%` : fixed(r.y)}
            </strong>
          </span>
        ))}
      </figcaption>
      <details className="learning-values">
        <summary>{t("查看数值")}</summary>
        <table>
          <thead>
            <tr>
              <th>{t("序列")}</th>
              <th>{xAxis.label}</th>
              <th>{yAxis.label}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <th>{r.label}</th>
                <td>{r.x}</td>
                <td>{fmt(r.y)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
export function InteractiveRenderer({
  program,
  state,
  onSet,
  onAction,
  onCommit,
}: {
  program: InteractiveProgram;
  state: StudyState;
  onSet: (id: string, value: Value) => void;
  onAction: (id: string) => void;
  onCommit: () => void;
}) {
  const { t } = useLanguage();
  const prefix = useId();
  const output = useMemo(() => {
    const runtime = evaluateProgram(program, state);
    const errors = new Map<string, string>();
    const props = new Map(
      program.nodes.map((n) => {
        try {
          const value = runtime.props(n.id);
          validateResolvedProps(n.component, value, n.version);
          return [n.id, value] as const;
        } catch {
          errors.set(n.id, t("请检查输入"));
          return [n.id, {}] as const;
        }
      }),
    );
    return { props, errors };
  }, [program, state, t]);
  // Group an unambiguous restart control with its lesson navigation. This is
  // presentation only: imported programs retain their original action and state.
  const stepperRestarts = new Map<string, string>();
  for (const panel of program.nodes.filter((n) => n.component === "Panel")) {
    const children = (output.props.get(panel.id)?.children ?? []) as string[];
    const siblings = program.nodes.filter((n) => children.includes(n.id));
    const steppers = siblings.filter((n) => n.component === "Stepper");
    if (steppers.length !== 1) continue;
    const rowChildren = siblings
      .filter((n) => n.component === "Row")
      .flatMap((n) => (output.props.get(n.id)?.children ?? []) as string[]);
    const restarts = program.nodes.filter(
      (n) =>
        rowChildren.includes(n.id) &&
        n.component === "Button" &&
        output.props.get(n.id)?.icon === "restart" &&
        !output.errors.has(n.id),
    );
    if (restarts.length === 1)
      stepperRestarts.set(steppers[0].id, restarts[0].id);
  }
  const relocated = new Set(stepperRestarts.values());
  const node = (id: string, inNavigation = false): ReactNode => {
    if (relocated.has(id) && !inNavigation) return null;
    const n = program.nodes.find((v) => v.id === id)!;
    const p = output.props.get(id)! as any;
    const binding = n.bind?.value;
    if (output.errors.has(id))
      return (
        <div key={id} className="learning-alert" role="status">
          {output.errors.get(id)}
        </div>
      );
    switch (n.component) {
      case "TokenFlow":
        return <InteractiveTokenFlow key={id} id={id} {...p} />;
      case "Stepper":
        return (
          <InteractiveStepper
            key={id}
            {...p}
            onAction={onAction}
            restartControl={
              stepperRestarts.has(id)
                ? node(stepperRestarts.get(id)!, true)
                : undefined
            }
          />
        );
      case "TextInput":
        return (
          <label key={id} data-node={id} className="learning-input">
            <span hidden={p.hideLabel}>{p.label}</span>
            {p.multiline ? (
              <textarea
                aria-label={p.label}
                value={String(state[binding!] ?? "")}
                maxLength={program.state[binding!].maxLength}
                rows={2}
                onChange={(e) => {
                  onSet(binding!, e.target.value);
                  for (const target of p.resetTargets ?? [])
                    onSet(target, program.state[target].default);
                }}
                onBlur={onCommit}
              />
            ) : (
              <input
                aria-label={p.label}
                value={String(state[binding!] ?? "")}
                maxLength={program.state[binding!].maxLength}
                onChange={(e) => {
                  onSet(binding!, e.target.value);
                  for (const target of p.resetTargets ?? [])
                    onSet(target, program.state[target].default);
                }}
                onBlur={onCommit}
              />
            )}
          </label>
        );
      case "Metric":
        return (
          <div key={id} className="learning-metric" data-node={id}>
            <span>{p.label}</span>
            <strong>
              {p.value}
              <small>{p.unit}</small>
            </strong>
          </div>
        );
      case "Table":
        return <InteractiveTable key={id} id={id} {...p} />;
      case "Diagram":
        return <InteractiveDiagram key={id} id={id} {...p} renderNode={node} />;
      case "Scene": {
        const color = (c: string | undefined, fallback: string) =>
          ({
            ink: "var(--text)",
            muted: "var(--muted)",
            surface: "var(--surface)",
            accent: "#5078ef",
            blue: "#548ed5",
            green: "#169e83",
            orange: "#d68a33",
            none: "none",
          })[c ?? ""] ?? fallback;
        return (
          <svg
            key={id}
            data-node={id}
            className="learning-scene"
            viewBox={`0 0 ${p.width} ${p.height}`}
            role="img"
            aria-label={p.label}
          >
            {p.items.map((q: any, i: number) => {
              const style = {
                fill: color(q.fill, q.type === "text" ? "var(--text)" : "none"),
                stroke: color(
                  q.stroke,
                  q.type === "text" ? "none" : "var(--text)",
                ),
                strokeWidth: 2,
              };
              if (q.type === "rect")
                return (
                  <rect
                    key={i}
                    x={q.x}
                    y={q.y}
                    width={q.width}
                    height={q.height}
                    rx={6}
                    {...style}
                  />
                );
              if (q.type === "circle")
                return (
                  <circle key={i} cx={q.x} cy={q.y} r={q.radius} {...style} />
                );
              if (q.type === "line")
                return (
                  <line
                    key={i}
                    x1={q.x}
                    y1={q.y}
                    x2={q.x2}
                    y2={q.y2}
                    {...style}
                  />
                );
              return (
                <text key={i} x={q.x} y={q.y} fontSize={16} {...style}>
                  {q.text}
                </text>
              );
            })}
          </svg>
        );
      }
      case "Panel":
        if (p.visible === false) return null;
        return (
          <section key={id} className="interactive-panel" data-node={id}>
            {p.children.map((child: string) => node(child))}
          </section>
        );
      case "Row":
        return (
          <div key={id} className="interactive-row" data-node={id}>
            {p.children.map((child: string) => node(child))}
          </div>
        );
      case "Text":
        return p.role === "heading" ? (
          <h2 key={id} data-node={id}>
            {p.text}
          </h2>
        ) : (
          <p key={id} data-node={id} className="interactive-text">
            {p.text}
          </p>
        );
      case "Button": {
        const Icon = p.icon === "previous" ? Undo2 : RotateCcw;
        const button = (
          <button
            className="learning-reset"
            data-node={id}
            data-variant={p.variant ?? "secondary"}
            data-icon={p.icon ? "true" : undefined}
            aria-label={p.label}
            disabled={p.disabled}
            onClick={() => n.on && onAction(n.on.activate)}
          >
            {p.icon ? <Icon size={16} aria-hidden="true" /> : p.label}
          </button>
        );
        return p.icon ? (
          <Tooltip key={id} label={p.label}>
            {button}
          </Tooltip>
        ) : (
          <span key={id} className="learning-action">
            {button}
          </span>
        );
      }
      case "SegmentedControl":
        return (
          <div
            key={id}
            className="learning-segmented"
            role="group"
            aria-label={p.label}
          >
            {p.options.map((o: { value: string; label: string }) => (
              <button
                key={o.value}
                aria-pressed={state[binding!] === o.value}
                onClick={() => {
                  onSet(binding!, o.value);
                  onCommit();
                }}
              >
                {o.label}
              </button>
            ))}
          </div>
        );
      case "Slider":
        return (
          <div key={id} className="learning-slider" data-node={id}>
            <div>
              <label htmlFor={`${prefix}-${id}`}>{p.label}</label>
              <output htmlFor={`${prefix}-${id}`}>
                {program.schema === "nomi-interactive-ir/draft-1"
                  ? Number(state[binding!]).toFixed(2)
                  : Number(state[binding!]).toLocaleString(undefined, {
                      maximumFractionDigits: 4,
                    })}
              </output>
            </div>
            <input
              id={`${prefix}-${id}`}
              aria-label={p.label}
              type="range"
              min={p.min}
              max={p.max}
              step={p.step}
              value={Number(state[binding!])}
              onChange={(e) => onSet(binding!, Number(e.target.value))}
              onPointerUp={onCommit}
              onKeyUp={onCommit}
              onBlur={onCommit}
            />
            <div className="learning-marks">
              {p.marks?.map((m: { value: number; label: string }) => (
                <span key={m.value}>
                  {m.value.toFixed(1)} · {m.label}
                </span>
              ))}
            </div>
          </div>
        );
      case "Math":
        return <Formula key={id} source={p.source} />;
      case "Plot":
        return (
          <Plot
            key={id}
            series={p.series}
            markers={p.markers}
            xAxis={p.xAxis}
            yAxis={p.yAxis}
            seriesLabels={p.seriesLabels}
          />
        );
    }
  };
  return (
    <div className="interactive-surface" data-profile={program.profile}>
      {node(program.root)}
    </div>
  );
}
