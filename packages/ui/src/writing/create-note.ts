import { newCanvasId, type CanvasCommand, type NoteProperty } from "@nomi/core";

export function createManuscript(
  edit: (commands: CanvasCommand[]) => void,
  source = "",
  title = "未命名文稿",
  parentId?: string,
  properties?: NoteProperty[],
) {
  const block = { id: newCanvasId("text"), type: "markdown" as const, source };
  const id = newCanvasId("note");
  edit([
    { type: "add_block", block },
    {
      type: "add_note",
      note: {
        id,
        title,
        blocks: [block.id],
        ...(properties?.length ? { properties } : {}),
        ...(parentId ? { parentId } : {}),
      },
    },
  ]);
  return id;
}
