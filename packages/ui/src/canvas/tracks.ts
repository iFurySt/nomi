import { xml, elements } from "./publication";
type Point = [number, number];
export function tracks(source: string) {
  const lines: Point[][] = [];
  let count = 0;
  function add(line: unknown[]) {
    const valid: Point[] = [];
    for (const v of line) {
      if (
        !Array.isArray(v) ||
        !Number.isFinite(v[0]) ||
        !Number.isFinite(v[1]) ||
        Math.abs(v[0]) > 180 ||
        Math.abs(v[1]) > 90
      )
        throw Error();
      if (++count > 10000) throw Error();
      valid.push([v[0], v[1]]);
    }
    if (valid.length) lines.push(valid);
  }
  if (source.trimStart().startsWith("<")) {
    const doc = xml(source);
    for (const node of elements(doc, "coordinates"))
      add(
        node
          .textContent!.trim()
          .split(/\s+/)
          .map((s) => s.split(",").map(Number)),
      );
    for (const [group, name] of [
      ["trkseg", "trkpt"],
      ["rte", "rtept"],
    ]) {
      for (const segment of elements(doc, group))
        add(elements(segment, name).map(coords));
    }
    for (const node of elements(doc, "wpt")) add([coords(node)]);
  } else {
    const walk = (node: Record<string, unknown>, level = 0) => {
      if (level > 32) throw Error();
      const c = node.coordinates as unknown[];
      switch (node.type) {
        case "FeatureCollection":
        case "GeometryCollection":
          for (const child of (node.features ??
            node.geometries) as (typeof node)[])
            walk(child, level + 1);
          break;
        case "Feature":
          walk(node.geometry as typeof node, level + 1);
          break;
        case "Point":
          add([c]);
          break;
        case "MultiPoint":
          c.forEach((p) => add([p]));
          break;
        case "LineString":
          add(c);
          break;
        case "Polygon":
        case "MultiLineString":
          (c as unknown[][]).forEach(add);
          break;
        case "MultiPolygon":
          (c as unknown[][][]).forEach((p) => p.forEach(add));
          break;
      }
    };
    walk(JSON.parse(source));
  }
  if (!count) throw Error();
  const points = lines.flat(),
    xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const left = Math.min(...xs),
    right = Math.max(...xs),
    bottom = Math.min(...ys),
    top = Math.max(...ys);
  const ratio = Math.cos(((bottom + top) * Math.PI) / 360);
  const scale = Math.min(
    440 / Math.max(0.000001, (right - left) * ratio),
    144 / Math.max(0.000001, top - bottom),
  );
  return {
    count,
    start: points[0],
    paths: lines.map((l) =>
      l.map(([x, y]) => [
        240 + (x - (right + left) / 2) * ratio * scale,
        88 - (y - (top + bottom) / 2) * scale,
      ]),
    ),
  };
}
function coords(node: Element) {
  return [
    parseFloat(node.getAttribute("lon") ?? ""),
    parseFloat(node.getAttribute("lat") ?? ""),
  ];
}
