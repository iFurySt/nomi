import type { CanvasDocument } from "./document";
import { blockAssetIds, mergeCanvasAssets } from "./embedded-canvas";

export interface TrashItem {
  id: string;
  title: string;
  deletedAt: number;
  count: number;
}
export interface TrashedNotes extends TrashItem {
  notes: CanvasDocument["notes"];
  blocks: CanvasDocument["blocks"];
  assets: CanvasDocument["assets"];
  placements: CanvasDocument["board"]["placements"];
  connectors: NonNullable<CanvasDocument["board"]["connectors"]>;
  index: number;
}

/** Capture each deleted subtree independently, including fallbacks for shared content. */
export function removedNoteTrees(
  before: CanvasDocument,
  after: CanvasDocument,
): TrashedNotes[] {
  const live = new Set(after.notes.map((n) => n.id));
  const removed = before.notes.filter((n) => !live.has(n.id));
  const byId = new Map(removed.map((n) => [n.id, n]));
  const groups = new Map<string, CanvasDocument["notes"]>();
  for (const note of removed) {
    let root = note;
    while (root.parentId && byId.has(root.parentId))
      root = byId.get(root.parentId)!;
    if (!groups.has(root.id)) groups.set(root.id, []);
    groups.get(root.id)!.push(note);
  }
  return Array.from(groups, ([id, notes]) => {
    const blockIds = new Set(notes.flatMap((n) => n.blocks));
    const blocks = before.blocks.filter((b) => blockIds.has(b.id));
    const assetIds = new Set(blocks.flatMap(blockAssetIds));
    for (const n of notes)
      if (n.icon?.type === "image") assetIds.add(n.icon.asset);
    const noteIds = new Set(notes.map((n) => n.id));
    const placements = before.board.placements.filter((p) =>
      noteIds.has(p.content),
    );
    const placed = new Set(placements.map((p) => p.id));
    return {
      id,
      title: byId.get(id)!.title,
      count: notes.length,
      deletedAt: Date.now(),
      index: before.notes.findIndex((n) => n.id === id),
      notes,
      blocks,
      placements,
      assets: before.assets.filter((a) => assetIds.has(a.id)),
      connectors: (before.board.connectors ?? []).filter(
        (c) =>
          placed.has(c.from.placement ?? "") ||
          placed.has(c.to.placement ?? ""),
      ),
    };
  });
}

export function restoreNoteTree(next: CanvasDocument, entry: TrashedNotes) {
  if (!entry.notes.some((n) => n.id === entry.id))
    throw Error("回收站记录不完整。");
  const live = new Set(next.notes.map((n) => n.id));
  if (entry.notes.some((n) => live.has(n.id)))
    throw Error("这组文稿中已有文稿恢复，请刷新回收站。");
  const notes = structuredClone(entry.notes);
  const root = notes.find((n) => n.id === entry.id)!;
  if (root.parentId && !live.has(root.parentId)) delete root.parentId;
  next.notes.splice(Math.min(entry.index, next.notes.length), 0, ...notes);
  const blocks = new Set(next.blocks.map((b) => b.id));
  next.blocks.push(...entry.blocks.filter((b) => !blocks.has(b.id)));
  next.assets = mergeCanvasAssets(next.assets, entry.assets);
  const placed = new Set(next.board.placements.map((p) => p.id));
  for (const p of entry.placements)
    if (!placed.has(p.id)) {
      next.board.placements.push(p);
      placed.add(p.id);
    }
  const connected = new Set(next.board.connectors?.map((c) => c.id));
  for (const c of entry.connectors) {
    if (
      connected.has(c.id) ||
      [c.from, c.to].some((end) => end.placement && !placed.has(end.placement))
    )
      continue;
    (next.board.connectors ??= []).push(c);
  }
}
