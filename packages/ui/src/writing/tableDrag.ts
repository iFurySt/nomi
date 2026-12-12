// Both previews use viewport coordinates. The grab point stays under the
// pointer even when the insertion boundary only changes along one axis.
export function tableDragTransform(
  start: { x: number; y: number },
  pointer: { clientX: number; clientY: number },
) {
  return `translate(${pointer.clientX - start.x}px, ${pointer.clientY - start.y}px)`;
}

export function tableDropGuide(
  axis: "row" | "column",
  table: DOMRect,
  target: DOMRect,
  after: boolean,
) {
  const row = axis === "row";
  const x = row ? table.left : (after ? target.right : target.left) - 1;
  const y = row ? (after ? target.bottom : target.top) - 1 : table.top;
  return {
    left: x + "px",
    top: y + "px",
    width: row ? table.width + "px" : "2px",
    height: row ? "2px" : table.height + "px",
  };
}
