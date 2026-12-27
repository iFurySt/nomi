import { emptyDraft } from "./manuscriptLines";
import { isCollectionBlock, isSvgAsset, requireNoteBlock } from "@nomi/core";
import type { NoteBlock, CanvasDocument, CanvasNote } from "@nomi/core";
export type WritingRow = {
  block: NoteBlock;
  imageLine?: string;
  after?: string;
  draft?: boolean;
  emptyPeers?: string[];
};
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
  let previous: NoteBlock | undefined;
  let used = 0;
  for (const id of note.blocks) {
    const block = requireNoteBlock(blocks.get(id)!);
    if (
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
    const join = image && line && used + width <= 100;
    if (
      !join &&
      (block.type !== "markdown" || isCollectionBlock(block)) &&
      (previous?.type !== "markdown" || isCollectionBlock(previous))
    )
      gap(previous?.id ?? "");
    used = join ? used + width : width;
    rows.push(image ? { block, imageLine: join ? line : block.id } : { block });
    previous = block;
  }
  if (previous?.type !== "markdown" || isCollectionBlock(previous))
    gap(previous?.id ?? "");
  return rows;
}
