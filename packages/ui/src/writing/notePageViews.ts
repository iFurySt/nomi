import {
  defaultCollection,
  emptyRecords,
  type CollectionRecords,
  emptyCanvasScene,
  isCollectionBlock,
  newCanvasId,
  type CanvasCommand,
  type CanvasNote,
  type CollectionSettings,
  type EmbeddedCanvasBlock,
} from "@nomi/core";
import type { WritingRow } from "./writingRows";

export type ViewKind = "canvas" | "collection" | "children";
type CollectionBlock = {
  records?: CollectionRecords;
  id: string;
  collection: CollectionSettings;
};
export type PageView = { id: string; name: string } & (
  | { kind: "document" }
  | { kind: "collection"; block?: CollectionBlock }
  | { kind: "canvas"; block: EmbeddedCanvasBlock }
);

export function nextName(
  base: string,
  used: Set<string>,
  counters?: Map<string, number>,
) {
  if (!used.has(base)) return base;
  let i = counters?.get(base) ?? 2;
  while (used.has(base + " " + i)) i++;
  counters?.set(base, i + 1);
  return base + " " + i;
}

// The empty ID is the document. "children" represents a pre-existing page
// collection. Every other entry comes from a concrete block, in document order.
export function notePageViews(
  note: CanvasNote | undefined,
  rows: WritingRow[],
  t: (key: string) => string,
) {
  const views: PageView[] = [{ kind: "document", id: "", name: t("Document") }];
  if (note?.collection || note?.indexView === "children") {
    views.push({
      kind: "collection",
      id: "children",
      name: note.collection?.name?.trim() || t("Collection"),
    });
  }
  for (const { block } of rows) {
    if (block.type === "canvas") {
      const title = block.scene.title.trim();
      views.push({
        kind: "canvas",
        id: block.id,
        block,
        name: !title || title === "画布" ? t("Canvas") : title,
      });
    } else if (isCollectionBlock(block)) {
      views.push({
        kind: "collection",
        id: block.id,
        block,
        name: block.collection.name?.trim() || t("Collection"),
      });
    }
  }
  const names = new Set<string>();
  const counters = new Map<string, number>();
  for (const view of views) {
    view.name = nextName(view.name, names, counters);
    names.add(view.name);
  }
  return views;
}

export function newViewBlock(kind: ViewKind, name: string) {
  const id = newCanvasId(kind === "children" ? "collection" : kind);
  return kind === "canvas"
    ? {
        type: "canvas" as const,
        id,
        scene: { ...emptyCanvasScene(newCanvasId("scene")), title: name },
      }
    : {
        type: "markdown" as const,
        id,
        source: "",
        collection: {
          ...defaultCollection(kind === "collection" ? "table" : "list"),
          name,
        },
        ...(kind === "collection" ? { records: emptyRecords() } : {}),
      };
}

export function renameView(
  note: CanvasNote,
  view: Exclude<PageView, { kind: "document" }>,
  name: string,
): CanvasCommand {
  if (view.kind === "canvas") {
    const { block } = view;
    const scene = {
      ...block.scene,
      title: name,
      revision: block.scene.revision + 1,
    };
    return { type: "set_canvas", block: { ...block, scene } };
  }
  return {
    type: "set_collection",
    id: note.id,
    ...(view.block ? { blockId: view.id } : {}),
    settings: {
      ...(view.block?.collection ?? note.collection ?? defaultCollection()),
      name,
    },
  };
}
