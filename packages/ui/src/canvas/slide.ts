// A local subset of DrawingML. Never insert document markup or arbitrary styles in the DOM.
export interface Slide {
  ratio: number;
  background?: string;
  boxes: {
    x: number;
    y: number;
    w: number;
    h: number;
    text: string;
    size: number;
    bold: boolean;
    center: boolean;
    middle: boolean;
    color?: string;
    fill?: string;
    image?: string;
  }[];
}

const first = (el: Element | Document | undefined, tag: string) =>
  el?.getElementsByTagNameNS("*", tag)[0];
function rgb(el?: Element) {
  const color = first(el, "srgbClr")?.getAttribute("val");
  return color && /^[\da-f]{6}$/i.test(color) ? "#" + color : undefined;
}

export function slideLayout(
  doc: Document,
  layout: Document | undefined,
  size: Element,
  image?: string,
): Slide | undefined {
  const width = Number(size.getAttribute("cx")),
    height = Number(size.getAttribute("cy"));
  const ratio = width / height;
  const tree = first(doc, "spTree");
  if (!tree || !(ratio >= 0.4 && ratio <= 4)) return;
  const boxes: Slide["boxes"] = [];
  const placeholders = Array.from(
    layout?.getElementsByTagNameNS("*", "sp") ?? [],
  );
  const template = new Map(
    placeholders.map((el) => [first(el, "ph")?.getAttribute("idx") ?? "0", el]),
  );
  let usedImage = false;
  for (const shape of tree.children) {
    if (["nvGrpSpPr", "grpSpPr"].includes(shape.localName)) continue;
    if (!["sp", "pic"].includes(shape.localName) || boxes.length >= 150) return;
    const ph = first(shape, "ph");
    const type = ph?.getAttribute("type");
    const base = ph ? template.get(ph.getAttribute("idx") ?? "0") : undefined;
    const transform = first(shape, "xfrm") ?? first(base, "xfrm");
    const off = first(transform, "off"),
      ext = first(transform, "ext");
    if (!off || !ext || transform?.hasAttribute("rot")) return;
    const x = Number(off.getAttribute("x")) / width,
      y = Number(off.getAttribute("y")) / height;
    const w = Number(ext.getAttribute("cx")) / width,
      h = Number(ext.getAttribute("cy")) / height;
    if (
      ![x, y, w, h].every((n) => Number.isFinite(n) && Math.abs(n) <= 4) ||
      w <= 0 ||
      h <= 0
    )
      return;
    const picture = shape.localName === "pic";
    if (picture && (!image || usedImage)) return;
    if (picture) usedImage = true;
    const title = type === "ctrTitle" || type === "title";
    const subtitle = type === "subTitle";
    const body = first(shape, "txBody");
    const text = Array.from(body?.getElementsByTagNameNS("*", "p") ?? [], (p) =>
      Array.from(p.getElementsByTagNameNS("*", "t"), (t) => t.textContent).join(
        "",
      ),
    ).join("\n");
    const run = first(body, "rPr") ?? first(base, "defRPr");
    const points =
      Number(run?.getAttribute("sz")) / 100 ||
      (title ? 42 : subtitle ? 28 : 20);
    const font = (points * 12700) / width;
    if (!picture && (!(font > 0 && font < 1) || text.length > 1600)) return;
    const alignment =
      first(body, "pPr")?.getAttribute("algn") ??
      first(base, "lvl1pPr")?.getAttribute("algn");
    const anchor =
      first(body, "bodyPr")?.getAttribute("anchor") ??
      first(first(base, "txBody"), "bodyPr")?.getAttribute("anchor");
    boxes.push({
      x,
      y,
      w,
      h,
      text,
      size: font,
      bold: run?.getAttribute("b") === "1",
      center: alignment ? alignment === "ctr" : title || subtitle,
      middle: anchor ? anchor === "ctr" : title,
      color: rgb(run) ?? (subtitle ? "#636363" : undefined),
      fill: rgb(first(first(shape, "spPr"), "solidFill")),
      image: picture ? image : undefined,
    });
  }
  if (!boxes.length || !!image !== usedImage) return;
  return { ratio, background: rgb(first(doc, "bg")), boxes };
}
