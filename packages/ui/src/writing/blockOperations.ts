import { Transform } from "@tiptap/pm/transform";
import type { Editor, JSONContent } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import {
  cutText,
  insertText,
  isListItem,
  listEntries,
  moveText,
  removeText,
  textUnit,
} from "./textStructure";
import {
  newCanvasId,
  noteColumnRows,
  type CanvasBlock,
  type CanvasCommand,
  type CanvasDocument,
  type CanvasNote,
} from "@nomi/core";

export type BlockPoint = {
  id: string;
  pos?: number;
  imageCaret?: boolean;
  after?: boolean;
  column?: { end?: number; peers?: string[] };
  listItem?: number;
  replaceTo?: number;
  // Exact captured command text; ordinary blank-line insertion defaults to empty.
  replaceText?: string;
};
export type BlockDrag = BlockPoint & { end?: number; revision: number };
export type TextSnapshot = { doc: PMNode; serialize: (node: PMNode) => string };
export function textSnapshot(editor: Editor): TextSnapshot {
  return {
    doc: editor.state.doc,
    serialize: (node) =>
      editor.markdown!.serialize(node.toJSON() as JSONContent),
  };
}
function textBlock(source: string): CanvasBlock {
  return { id: newCanvasId("text"), type: "markdown", source };
}
function setText(id: string, source: string): CanvasCommand {
  return { type: "set_markdown", id, source };
}
function cut(snapshot: TextSnapshot, from: number, to: number) {
  return cutText(snapshot.doc, from, to);
}
// A structural move bypasses the live editor transaction. insertText may
// rebuild the list item wrapper but keeps its paragraph nodes intact.
function remapListImages(
  document: CanvasDocument,
  note: CanvasNote,
  before: Map<string, PMNode>,
  after: Map<string, PMNode>,
): CanvasCommand[] {
  const changes: CanvasCommand[] = [];
  for (const image of document.blocks) {
    if (!("imageListItem" in image) || !image.imageListItem) continue;
    const anchor = image.imageListItem;
    const original = before.get(anchor.block);
    if (!original || !note.blocks.includes(image.id)) continue;
    const paragraph = listEntries(original)[anchor.item - 1]?.node.firstChild;
    if (!paragraph) continue;
    for (const [block, doc] of after) {
      const item =
        listEntries(doc).findIndex(
          (entry) => entry.node.firstChild === paragraph,
        ) + 1;
      if (!item) continue;
      if (anchor.block !== block || anchor.item !== item)
        changes.push({
          type: "set_image_list_item",
          id: image.id,
          anchor: { block, item },
        });
      break;
    }
  }
  return changes;
}

// An image replaces the visual row at a collapsed caret. Shift+Enter
// leaves a hardBreak inside the paragraph rather than a separate row.
function imagePasteRange(doc: PMNode, pos: number) {
  const $pos = doc.resolve(pos);
  const row = $pos.parent;
  // Cutting inside the first/last character of a simple list item
  // would serialize an extra empty marker on the other side of the image.
  const item =
    $pos.depth === 3 && isListItem($pos.node(2)) && $pos.node(2).childCount === 1;
  if (
    (!item && $pos.depth !== 1) ||
    !["paragraph", "heading"].includes(row.type.name)
  )
    return { from: pos, end: pos };
  const start = $pos.before(item && $pos.index(1) > 0 ? 2 : 1);
  const finish = $pos.after(
    item && $pos.index(1) + 1 < $pos.node(1).childCount ? 2 : 1,
  );
  if (
    !row.content.size ||
    (row.childCount === 1 &&
      row.firstChild?.isText &&
      !row.firstChild.marks.length &&
      /^[\s\u200b]+$/.test(row.textContent))
  )
    return { from: start, end: finish };
  // Use outer boundaries at either end to avoid empty paragraphs. Only
  // consume the immediate breaks, preserving any other authored blank lines.
  const before = $pos.nodeBefore?.type.name === "hardBreak";
  const after = $pos.nodeAfter?.type.name === "hardBreak";
  if (pos === $pos.start() && !after) return { from: start, end: start };
  if (pos === $pos.end() && !before) return { from: finish, end: finish };
  return {
    from: pos === $pos.start() ? start : pos - Number(before),
    end: pos === $pos.end() ? finish : pos + Number(after),
  };
}

/** Add at a top-level text boundary, splitting only the touched Markdown block. */
export function insertAt(
  document: CanvasDocument,
  note: CanvasNote,
  point: BlockPoint,
  block: CanvasBlock,
  snapshots: Map<string, TextSnapshot>,
  initialOrder = note.blocks,
): CanvasCommand[] {
  const order = [...initialOrder],
    commands: CanvasCommand[] = [];
  const index = order.indexOf(point.id);
  if (index < 0) throw Error("插入位置已改变，请重新选择。");
  if (point.column) {
    return [
      { type: "add_block", block },
      ...placeInColumn(note, { id: block.id }, point, snapshots),
    ];
  }
  const text = snapshots.get(point.id);
  let at = index + (point.after ? 1 : 0);
  if (point.pos !== undefined && text) {
    if (point.pos < 0 || point.pos > text.doc.content.size)
      throw Error("插入位置已改变。");
    const { from, end } = point.imageCaret
      ? imagePasteRange(text.doc, point.pos)
      : { from: point.pos, end: point.replaceTo ?? point.pos };
    if (point.replaceTo !== undefined) {
      const replaced = text.doc.nodeAt(point.pos);
      if (
        replaced?.type.name !== "paragraph" ||
        replaced.textContent !== (point.replaceText ?? "") ||
        replaced.content.size !== (point.replaceText ?? "").length ||
        point.pos + replaced.nodeSize !== end
      )
        throw Error(
          point.replaceText
            ? "插入位置的文字已改变，请重新选择。"
            : "空行已改变，请重新选择。",
        );
    }
    if (from === 0 && end === text.doc.content.size && end > 0) {
      order.splice(index, 1);
      at = index;
    } else if (from === 0) {
      if (end > 0)
        commands.push(
          setText(
            point.id,
            text.serialize(cut(text, end, text.doc.content.size)),
          ),
        );
      at = index;
    } else if (end === text.doc.content.size) {
      if (end > from)
        commands.push(
          setText(point.id, text.serialize(cut(text, 0, from))),
        );
      at = index + 1;
    } else {
      const head = cut(text, 0, from),
        tail = cut(text, end, text.doc.content.size);
      const rest = textBlock(text.serialize(tail));
      if (!head.content.size) {
        commands.push(setText(point.id, text.serialize(tail)));
        at = index;
      } else if (!tail.content.size) {
        commands.push(setText(point.id, text.serialize(head)));
        at = index + 1;
      } else {
        commands.push(setText(point.id, text.serialize(head)), {
          type: "add_block",
          block: rest,
        });
        // cutText retains the order of the list items on each side.
        const count = listEntries(head).length;
        for (const image of document.blocks) {
          if (
            !("imageListItem" in image) ||
            image.imageListItem?.block !== point.id ||
            image.imageListItem.item <= count ||
            !initialOrder.includes(image.id)
          )
            continue;
          commands.push({
            type: "set_image_list_item",
            id: image.id,
            anchor: { block: rest.id, item: image.imageListItem.item - count },
          });
        }
        order.splice(index + 1, 0, rest.id);
        at = index + 1;
      }
    }
  }
  if (!document.blocks.some((b) => b.id === block.id))
    commands.push({ type: "add_block", block });
  order.splice(at, 0, block.id);
  commands.push({ type: "set_note_blocks", id: note.id, blocks: order });
  return commands;
}

export function moveBlock(
  document: CanvasDocument,
  note: CanvasNote,
  source: BlockDrag,
  target: BlockPoint,
  snapshots: Map<string, TextSnapshot>,
): CanvasCommand[] {
  if (document.revision !== source.revision)
    throw Error("拖动期间文稿已改变，请重试。");
  const original = document.blocks.find((b) => b.id === source.id);
  if (!original || !note.blocks.includes(source.id)) return [];
  const image = original.type === "image" || original.type === "file";
  const detach: CanvasCommand[] =
    image && original.imageListItem
      ? [{ type: "set_image_list_item", id: source.id, anchor: null }]
      : [];
  if (target.listItem && image) {
    const anchor = { block: target.id, item: target.listItem };
    if (
      original.imageListItem?.block === anchor.block &&
      original.imageListItem.item === anchor.item
    )
      return [];
    const blocks = note.blocks.filter((id) => id !== source.id);
    const index = blocks.indexOf(target.id);
    if (index < 0 || !snapshots.has(target.id)) return [];
    blocks.splice(index + 1, 0, source.id);
    return [
      { type: "set_image_list_item", id: source.id, anchor },
      {
        type: "set_note_blocks",
        id: note.id,
        blocks,
        columnRows: noteColumnRows(note).map((group) =>
          group.filter((id) => id !== source.id),
        ),
      },
    ];
  }
  if (target.column) {
    const moved = placeInColumn(note, source, target, snapshots);
    return moved.length ? [...detach, ...moved] : [];
  }
  const text = snapshots.get(source.id);
  if (source.pos !== undefined && source.end !== undefined && text) {
    const { pos: from, end: to } = source;
    if (source.id === target.id && target.pos !== undefined) {
      if (target.pos >= from && target.pos <= to) return [];
      const moved = moveText(text.doc, from, to, target.pos);
      if (moved.eq(text.doc)) return [];
      return [
        setText(source.id, text.serialize(moved)),
        ...remapListImages(
          document,
          note,
          new Map([[source.id, text.doc]]),
          new Map([[source.id, moved]]),
        ),
      ];
    }
    // Moving the sole node keeps its content identity and all shared references.
    const unit = textUnit(text.doc, from, to);
    if (unit.from !== 0 || unit.to !== text.doc.content.size) {
      const remaining = removeText(text.doc, from, to);
      const destination = snapshots.get(target.id);
      if (destination && target.pos !== undefined) {
        const inserted = insertText(destination.doc, target.pos, unit.content);
        return [
          setText(source.id, text.serialize(remaining)),
          setText(target.id, destination.serialize(inserted)),
          ...remapListImages(
            document,
            note,
            new Map([
              [source.id, text.doc],
              [target.id, destination.doc],
            ]),
            new Map([
              [source.id, remaining],
              [target.id, inserted],
            ]),
          ),
        ];
      }
      const moved = text.doc.copy(unit.content);
      const fragment = textBlock(text.serialize(moved));
      return [
        setText(source.id, text.serialize(remaining)),
        ...remapListImages(
          document,
          note,
          new Map([[source.id, text.doc]]),
          new Map([
            [source.id, remaining],
            [fragment.id, moved],
          ]),
        ),
        ...insertAt(document, note, target, fragment, snapshots),
      ];
    }
  }
  if (source.id === target.id) return [];
  const commands = insertAt(
    document,
    note,
    target,
    original,
    snapshots,
    note.blocks.filter((id) => id !== source.id),
  );
  const order = commands.find((c) => c.type === "set_note_blocks");
  if (order && note.columnRows)
    order.columnRows = noteColumnRows(note).map((group) =>
      group.filter((id) => id !== source.id),
    );
  return [...detach, ...commands];
}

// A visible paragraph may share its Markdown record with the source and
// both neighbors. Split only at the two selected ranges, in one transaction.
function placeInColumn(
  note: CanvasNote,
  source: Pick<BlockDrag, "id" | "pos" | "end">,
  target: BlockPoint,
  snapshots: Map<string, TextSnapshot>,
): CanvasCommand[] {
  const commands: CanvasCommand[] = [];
  const blocks = [...note.blocks];
  const groups = noteColumnRows(note);
  if (!blocks.includes(target.id)) return [];
  const same = source.id === target.id;
  let moved = source.id;
  let start = target.pos,
    end = target.column?.end;
  let destination = snapshots.get(target.id);
  const text = snapshots.get(source.id);
  function add(value: string) {
    const block = textBlock(value);
    commands.push({ type: "add_block", block });
    return block.id;
  }
  if (text && source.pos !== undefined && source.end !== undefined) {
    const unit = textUnit(text.doc, source.pos, source.end);
    if (unit.from !== 0 || unit.to !== text.doc.content.size) {
      moved = add(text.serialize(text.doc.copy(unit.content)));
      const remaining = new Transform(text.doc).delete(unit.from, unit.to);
      if (same) {
        if (
          start === undefined ||
          end === undefined ||
          (start < unit.to && end > unit.from)
        )
          return [];
        start = remaining.mapping.map(start);
        end = remaining.mapping.map(end);
        destination = { ...text, doc: remaining.doc };
      } else commands.push(setText(source.id, text.serialize(remaining.doc)));
    }
  }
  if (moved === source.id) {
    if (same) return [];
    // Newly imported blocks have no previous position in the note.
    const previous = blocks.indexOf(source.id);
    if (previous >= 0) blocks.splice(previous, 1);
  }
  const peers = target.column?.peers ??
    groups.find((g) => g.includes(target.id)) ?? [target.id];
  const index = blocks.indexOf(target.id);
  const before: string[] = [],
    after: string[] = [];
  if (destination && start !== undefined && end !== undefined) {
    const { doc, serialize } = destination;
    const unit = textUnit(doc, start, end);
    if (unit.from > 0) {
      const head = cutText(doc, 0, unit.from);
      if (head.content.size) before.push(add(serialize(head)));
    }
    if (unit.to < doc.content.size) {
      const tail = cutText(doc, unit.to, doc.content.size);
      if (tail.content.size) after.push(add(serialize(tail)));
    }
    if (same || before.length || after.length)
      commands.push(setText(target.id, serialize(doc.copy(unit.content))));
  }
  const adjacent = target.after ? [target.id, moved] : [moved, target.id];
  blocks.splice(index, 1, ...before, ...adjacent, ...after);
  const joined = peers.filter((id) => id !== moved);
  joined.splice(joined.indexOf(target.id) + (target.after ? 1 : 0), 0, moved);
  const columnRows = groups
    .filter((group) => !group.includes(target.id))
    .map((group) => group.filter((id) => id !== moved));
  columnRows.push(joined);
  commands.push({ type: "set_note_blocks", id: note.id, blocks, columnRows });
  return commands;
}
