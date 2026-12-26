import type { CanvasBlock, CanvasDocument, CanvasAsset } from "./document";

export interface EmbeddedCanvasBlock {
  id: string;
  type: "canvas";
  scene: CanvasDocument;
  /** Responsive document preview; independent of scene coordinates. */
  preview?: { width: number; height: number };
}
export function emptyCanvasScene(id: string): CanvasDocument {
  return {
    schema: "nomi-document-ir/draft-1",
    id,
    title: "画布",
    revision: 1,
    notes: [],
    blocks: [],
    assets: [],
    board: { id: "board.embedded", placements: [], connectors: [] },
  };
}
/** Local scenes keep their own identities; binary asset identities belong to the library. */
export function blockAssetIds(block: CanvasBlock): string[] {
  return block.type === "canvas"
    ? block.scene.assets.map((a) => a.id)
    : "asset" in block
      ? [block.asset]
      : [];
}
export function remapCanvasAssets(
  block: CanvasBlock,
  map: (id: string) => string,
): CanvasBlock {
  if (block.type !== "canvas")
    return "asset" in block ? { ...block, asset: map(block.asset) } : block;
  return {
    ...block,
    scene: {
      ...block.scene,
      assets: block.scene.assets.map((a) => ({ ...a, id: map(a.id) })),
      notes: block.scene.notes.map((n) => ({
        ...n,
        ...(n.icon?.type === "image"
          ? { icon: { ...n.icon, asset: map(n.icon.asset) } }
          : {}),
      })),
      blocks: block.scene.blocks.map((b) => remapCanvasAssets(b, map)),
    },
  };
}
export function mergeCanvasAssets(
  existing: CanvasAsset[],
  incoming: CanvasAsset[],
): CanvasAsset[] {
  const result = [...existing];
  for (const a of incoming) {
    const previous = result.find((p) => p.id === a.id);
    if (
      previous &&
      (previous.sha256 !== a.sha256 ||
        previous.mime !== a.mime ||
        previous.bytes !== a.bytes)
    )
      throw Error("画布附件身份冲突。");
    if (!previous) result.push(a);
  }
  return result;
}
