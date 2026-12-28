import { emptyDraft } from "./manuscriptLines";
import {
  noteColumnRows,
  isCollectionBlock,
  isSvgAsset,
  requireNoteBlock,
} from "@nomi/core";
import { standaloneLink } from "../../../core/src/preview";
import type { NoteBlock, CanvasDocument, CanvasNote } from "@nomi/core";
export type WritingRow = {
  block: NoteBlock;
  imageLine?: string;
  columns?: string[];
  after?: string;
  draft?: boolean;
  emptyPeers?: string[];
};
function needsGap(block?: NoteBlock) {
  if (block && "imageListItem" in block && block.imageListItem) return false;
  return (
    block?.type !== "markdown" ||
    isCollectionBlock(block) ||
    !!standaloneLink(block.source)
  );
}
/** Empty text positions are view state until the first keystroke; no read-time migration. */
export function writingRows(
  document: CanvasDocument,
  note: CanvasNote,
  draftId: (after: string) => string,
): WritingRow[] {
  const rows: WritingRow[] = [];
  const gap = (after: string) =>
    rows.push({
      block: { id: draftId(after), type: "markdown", source: "" },
      after,
      draft: true,
    });
  const blocks = new Map(document.blocks.map((block) => [block.id, block]));
  const assets = new Map(document.assets.map((asset) => [asset.id, asset]));
  const groups = new Map<string, string[]>();
  for (const group of noteColumnRows(note))
    for (const id of group) groups.set(id, group);
  let previous: NoteBlock | undefined;
  let used = 0;
  for (const id of note.blocks) {
    const block = requireNoteBlock(blocks.get(id)!);
    const columns = groups.get(id);
    const previousColumns = previous && groups.get(previous.id);
    const sameRow = columns && columns === previousColumns;
    if (
      !columns &&
      !previousColumns &&
      block.type === "markdown" &&
      !isCollectionBlock(block) &&
      emptyDraft(block.source) &&
      previous?.type === "markdown" &&
      !isCollectionBlock(previous) &&
      emptyDraft(previous.source)
    ) {
      const row = rows.at(-1)!;
      row.emptyPeers = [...(row.emptyPeers ?? []), id];
      continue;
    }
    const image =
      block.type === "image" ||
      (block.type === "file" && isSvgAsset(assets.get(block.asset)!));
    const width = image ? (block.imageWidth ?? 100) : 0;
    const line = rows.at(-1)?.imageLine;
    const join =
      !columns &&
      !previousColumns &&
      image &&
      line &&
      used + width <= 100 &&
      !block.imageListItem &&
      !(previous && "imageListItem" in previous && previous.imageListItem);
    if (!join && !sameRow && needsGap(block) && needsGap(previous))
      gap(previous?.id ?? "");
    used = join ? used + width : width;
    rows.push({
      block,
      columns,
      imageLine: image ? (join ? line : block.id) : undefined,
    });
    previous = block;
  }
  if (needsGap(previous)) gap(previous?.id ?? "");
  return rows;
}
