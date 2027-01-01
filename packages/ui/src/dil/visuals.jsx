import React, { useId, useState } from "react";
const colors = ["#579cf5", "#72c484", "#ee9154", "#f6d16b", "#a39ce1"];
function Pie({ data, tip, legend }) {
  const total = data.data.reduce((s, v) => s + v[data.valueKey], 0);
  let start = 0;
  return (
    <g transform="translate(384 193) rotate(-90)">
      {data.data.map((v, i) => {
        const value = v[data.valueKey],
          length = (value / total) * 100,
          offset = start;
        start += length;
        return (
          <circle
            key={i}
            cx="0"
            cy="0"
            r="110"
            strokeWidth="72"
            stroke={colors[legend.indexOf(v[data.nameKey])]}
            fill="none"
            pathLength="100"
            strokeDasharray={Math.max(length - 0.25, 0) + " 100"}
            strokeDashoffset={-offset}
            onMouseMove={(e) =>
              tip(
                e,
                v[data.nameKey] +
                  " · " +
                  value +
                  (data.series[0].valueSuffix ?? ""),
              )
            }
          />
        );
      })}
    </g>
  );
}
export function Chart({ data }) {
  const { chartType: type, series, xKey } = data;
  const [hover, show] = useState(null),
    [hidden, setHidden] = useState([]);
  const horizontal = data.layout === "vertical",
    bar = type === "bar",
    pie = type === "pie",
    line = type === "line";
  const legend = pie
    ? data.data.map((r) => r[data.nameKey])
    : series.map((s) => s.label);
  const rows = pie
    ? data.data.filter((_, i) => !hidden.includes(i))
    : data.data;
  const max = Math.max(
    1,
    ...rows.flatMap((row) => series.map((s) => row[s.dataKey])),
  );
  // Round up each tick interval, leaving headroom for bar and scatter values.
  const ticks =
    (line && max < 8) || (line && max >= 1000 && max < 10000) ? 3 : 4;
  const scale = (maximum) => {
    const step = (maximum * 1.05) / ticks;
    const unit =
      step >= 5000
        ? 1000
        : step >= 1000
          ? 500
          : step >= 100
            ? 50
            : step >= 10
              ? 5
              : 1;
    return Math.ceil(step / unit) * unit * ticks;
  };
  const top = scale(max);
  const scatter = type === "scatter",
    xTop = scatter ? scale(Math.max(...rows.map((r) => r[xKey]))) : 0;
  const bottom = legend.length > 1 ? 368 : 406;
  const left = horizontal ? 82 : bar || max >= 1000 ? 56 : 44,
    W = 742 - left,
    H = bottom - 14;
  const x = (r, i) =>
    left +
    (bar
      ? (i + 0.5) / rows.length
      : scatter
        ? r[xKey] / xTop
        : i / (rows.length - 1 || 1)) *
      W;
  const y = (v) => bottom - (H * v) / top;
  function tip(e, label) {
    const figure = e.currentTarget.closest("figure"),
      rect = figure.getBoundingClientRect();
    const ratio = figure.clientWidth / rect.width;
    show({
      x: Math.max(
        6,
        Math.min(figure.clientWidth - 155, (e.clientX - rect.left) * ratio + 8),
      ),
      y: (e.clientY - rect.top) * ratio - 36,
      label,
    });
  }
  return (
    <figure className="chart" onMouseLeave={() => show(null)}>
      <svg
        viewBox={legend.length > 1 ? "0 0 768 400" : "0 0 768 448"}
        role="img"
        aria-label={type}
      >
        {pie ? (
          <Pie legend={legend} data={{ ...data, data: rows }} tip={tip} />
        ) : (
          <>
            {Array.from({ length: ticks + 1 }, (_, i) => {
              const value = (i * top) / ticks,
                label =
                  (value >= 1000 ? value / 1000 + "K" : value) +
                  (series[0].valueSuffix || "");
              return horizontal ? (
                <g key={i}>
                  <text
                    x={left + (W * i) / ticks}
                    y={bottom + 28}
                    textAnchor="middle"
                  >
                    {label}
                  </text>
                </g>
              ) : (
                <g key={i}>
                  <line
                    x1={left - 10}
                    y1={y(value)}
                    x2={752}
                    y2={y(value)}
                    stroke="#eee"
                    strokeDasharray="3 3"
                  />
                  <text x={left - 20} y={y(value) + 5} textAnchor="end">
                    {label}
                  </text>
                </g>
              );
            })}
            {scatter
              ? Array.from({ length: ticks + 1 }, (_, i) => (
                  <text
                    key={i}
                    x={left + (W * i) / ticks}
                    y={bottom + 22}
                    textAnchor="middle"
                  >
                    {(i * xTop) / ticks}
                  </text>
                ))
              : rows.map((r, i) => (
                  <text
                    key={i}
                    x={horizontal ? left - 9 : x(r, i)}
                    y={
                      horizontal
                        ? 18 + (H * (i + 0.5)) / rows.length
                        : bottom + 22
                    }
                    textAnchor={horizontal ? "end" : "middle"}
                  >
                    {r[xKey]}
                  </text>
                ))}
            {series.map((s, j) =>
              hidden.includes(j) ? null : (
                <g key={j} fill={colors[j]}>
                  {line && (
                    <polyline
                      points={rows
                        .map((r, i) => x(r, i) + "," + y(r[s.dataKey]))
                        .join(" ")}
                      stroke={colors[j]}
                      fill="none"
                      strokeWidth={2}
                    />
                  )}
                  {rows.map((r, i) => {
                    const v = r[s.dataKey],
                      label =
                        r[xKey] +
                        " · " +
                        (s.label || "") +
                        " " +
                        v +
                        (s.valueSuffix || "");
                    const effect = {
                      onMouseMove: (e) => tip(e, label),
                      onClick: (e) => tip(e, label),
                    };
                    return bar ? (
                      horizontal ? (
                        <rect
                          key={i}
                          x={left}
                          y={14 + (H * (i + 0.25)) / rows.length}
                          width={(W * v) / top}
                          height={(H * 0.5) / rows.length}
                          rx={9}
                          {...effect}
                        />
                      ) : (
                        <rect
                          key={i}
                          x={x(r, i) - (W * 0.35) / rows.length}
                          y={y(v)}
                          width={(W * 0.7) / rows.length}
                          height={bottom - y(v)}
                          rx={9}
                          {...effect}
                        />
                      )
                    ) : (
                      <circle
                        key={i}
                        cx={x(r, i)}
                        cy={y(v)}
                        r={line ? 4 : 6}
                        stroke="#fff"
                        strokeWidth={2}
                        {...effect}
                      />
                    );
                  })}
                </g>
              ),
            )}
          </>
        )}
      </svg>
      {legend.length > 1 && (
        <figcaption>
          {legend.map((label, i) => (
            <button
              key={i}
              aria-pressed={!hidden.includes(i)}
              onClick={() =>
                setHidden((h) =>
                  h.includes(i)
                    ? h.filter((j) => j !== i)
                    : h.length < legend.length - 1
                      ? [...h, i]
                      : h,
                )
              }
            >
              <i style={{ background: colors[i] }} />
              {label}
            </button>
          ))}
        </figcaption>
      )}
      {hover && (
        <output style={{ left: hover.x, top: hover.y }}>{hover.label}</output>
      )}
    </figure>
  );
}

// Local Mermaid subset for directed acyclic flows and participant messages.
export function Diagram({ source }) {
  const marker = "arrow" + useId().replace(/\W/g, "");
  const lines = source
    .trim()
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
  if (lines.length > 128 || source.length > 16000) return <pre>{source}</pre>;
  const header = lines.shift();
  const sequence = header === "sequenceDiagram";
  if (!sequence && !/^(graph|flowchart) (TD|TB)$/.test(header))
    return <pre>{source}</pre>;
  const labels = new Map(),
    edges = [];
  for (const line of lines) {
    if (sequence) {
      const participant = line.match(/^participant (\w+) as (.+)/);
      if (participant) {
        labels.set(participant[1], participant[2]);
        continue;
      }
      const m = line.match(/^(\w+)(--?>>)(\w+):\s*(.*)$/);
      if (m) edges.push([m[1], m[3], m[4], m[2] === "-->>"]);
    } else {
      const ends = line.split(/\s*-->\s*/).map((s) => {
        const [, id, label] = s.match(/^(\w+)(?:[\[{](.+)[\]}])?$/) ?? [];
        if (id && (label || !labels.has(id))) labels.set(id, label ?? id);
        return id;
      });
      if (ends.length === 2) edges.push(ends);
    }
  }
  const ids = [...labels.keys()];
  if (!ids.length || edges.some(([a, b]) => !labels.has(a) || !labels.has(b)))
    return <pre>{source}</pre>;
  const depth = new Map(ids.map((id) => [id, 0]));
  if (!sequence)
    for (let i = 0; i < ids.length; i++)
      for (const [a, b] of edges)
        depth.set(b, Math.max(depth.get(a) + 1, depth.get(b)));
  if (!sequence && edges.some(([a, b]) => depth.get(a) >= depth.get(b)))
    return <pre>{source}</pre>;
  const height = sequence
    ? 160 + edges.length * 50
    : 96 + Math.max(...depth.values()) * 100;
  const pos = (id) => {
    const row = sequence
      ? ids
      : ids.filter((k) => depth.get(k) === depth.get(id));
    const x =
      384 +
      (row.indexOf(id) - (row.length - 1) / 2) *
        Math.min(sequence ? 200 : 210, 740 / row.length);
    return [x, 48 + depth.get(id) * 100];
  };
  // Give each incoming/outgoing edge a separate port and rounded bends.
  function route(a, b) {
    const [x, y] = pos(a),
      [tx, ty] = pos(b);
    const port = (center, other) => center + Math.sign(other - center) * 34;
    const left = port(x, tx),
      right = port(tx, x),
      mid = (y + ty) / 2;
    if (left === right) return `M${left} ${y + 30} V${ty - 32}`;
    const r = Math.sign(right - left) * 7;
    return `M${left} ${y + 30} V${mid - 7} Q${left} ${mid} ${left + r} ${mid} H${right - r} Q${right} ${mid} ${right} ${mid + 7} V${ty - 32}`;
  }
  return (
    <svg className="diagram" viewBox={"0 0 768 " + height}>
      <defs>
        <marker
          id={marker}
          markerWidth="7"
          markerHeight="7"
          refX="6"
          refY="3"
          orient="auto"
        >
          <path d="M0 0 L6 3 L0 6Z" fill="#888" />
        </marker>
      </defs>
      {ids.map((id) => {
        const [x, y] = pos(id),
          width = sequence
            ? 150
            : Math.max(136, labels.get(id).length * 8 + 60);
        return (
          <g key={id}>
            {sequence && (
              <line x1={x} x2={x} y1={y} y2={height - y} stroke="#777" />
            )}
            {(sequence ? [y, height - y] : [y]).map((t) => (
              <g key={t}>
                <rect
                  x={x - width / 2}
                  y={t - 30}
                  width={width}
                  height={60}
                  fill={sequence ? "#e1ebfa" : "#f6f6f6"}
                  stroke={sequence ? "#93aedf" : "#ddd"}
                  rx={sequence ? 3 : 15}
                />
                <text x={x} y={t + 5} textAnchor="middle">
                  {labels.get(id)}
                </text>
              </g>
            ))}
          </g>
        );
      })}
      {edges.map(([a, b, label, dash], i) => {
        const [x] = pos(a),
          [tx] = pos(b),
          sy = 110 + i * 50;
        return (
          <g key={i}>
            <path
              d={sequence ? "M" + x + " " + sy + " H" + tx : route(a, b)}
              strokeWidth={sequence ? 1.5 : 1}
              fill="none"
              stroke="#888"
              strokeDasharray={dash ? "5 4" : undefined}
              markerEnd={"url(#" + marker + ")"}
            />
            {label && (
              <text x={(x + tx) / 2} y={sy - 9} textAnchor="middle">
                {label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

// Only the observed equations are recognized. The client chooses a viewport.
export function Graph({ expressions, children }) {
  const [scale, setScale] = useState(1),
    [hover, setHover] = useState(null);
  const eq = expressions[0]?.latex?.replaceAll(" ", "");
  const sigmoid = eq === String.raw`y=\frac{1}{1+e^{-x}}`;
  if (!sigmoid && eq !== String.raw`y=\max(0,x)`)
    return (
      <pre className="notice">{expressions.map((x) => x.latex).join("\n")}</pre>
    );
  const fn = sigmoid ? (x) => 1 / (1 + Math.exp(-x)) : (x) => Math.max(0, x);
  const unit = 44 * scale,
    base = sigmoid ? 219 : 206,
    step = sigmoid ? 0.2 : 1;
  const label = (x) => Number(x.toFixed(3));
  const y = (x) => base - (fn(x) * unit) / step;
  const points = Array.from({ length: 193 }, (_, i) =>
    [i * 2, y((i * 2 - 192) / unit)].join(","),
  ).join(" ");
  const ticks = Array.from({ length: 41 }, (_, i) => i - 20);
  return (
    <div className="functionPlot">
      <div className="equation">
        <strong>{sigmoid ? "Sigmoid" : "ReLU"}</strong>
        {children}
        <span>
          {hover === null
            ? "移动指针查看函数值"
            : "x = " + label(hover) + "   y = " + label(fn(hover))}
        </span>
      </div>
      <svg
        viewBox="0 0 384 288"
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          setHover((((e.clientX - rect.left) * 384) / rect.width - 192) / unit);
        }}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((i) => (
          <g key={i} fill="#757575" fontSize={13}>
            <path
              d={`M${192 + i * unit} 0v288M0 ${base + i * unit}h384`}
              stroke={i ? "#e6e8ec" : "#8f9399"}
            />
            {i !== 0 && (
              <>
                <text x={192 + i * unit} y={base + 18} textAnchor="middle">
                  {i}
                </text>
                <text x={185} y={base - i * unit + 4} textAnchor="end">
                  {label(i * step)}
                </text>
              </>
            )}
          </g>
        ))}
        <polyline
          fill="none"
          stroke="#2563eb"
          strokeWidth="2"
          points={points}
        />
        {hover !== null && (
          <circle cx={192 + hover * unit} cy={y(hover)} fill="#2563eb" r="6" />
        )}
      </svg>
      <div className="zoomButtons">
        <button
          aria-label="缩小"
          disabled={scale <= 0.5}
          onClick={() => setScale(scale / 2)}
        >
          −
        </button>
        <button aria-label="还原视图" onClick={() => setScale(1)}>
          1:1
        </button>
        <button
          aria-label="放大"
          disabled={scale >= 4}
          onClick={() => setScale(scale * 2)}
        >
          +
        </button>
      </div>
    </div>
  );
}
