import type { EmbeddedCanvasBlock } from "./embedded-canvas";
import {
  LIBRARY_DOCUMENT_BYTES,
  LIBRARY_COLLECTION_ITEMS,
  validatedSnapshotBytes,
  validateNoteTitle,
  validateProperties,
  parseEmbeddedCanvasBlock,
  validateDocumentJSON,
  type CanvasNote,
  withImageCaption,
  type CanvasBlock,
  type CanvasDocument,
} from "./document";
import { isCollectionBlock } from "./collection";
import {
  recordSource,
  replaceRecordText,
  type RecordTextChange,
} from "./collection-records";
import { markBlockOwners, isNoteTime } from "./note-times";
import type { MarkdownChange } from "../document-storage";

const encoder = new TextEncoder();
const jsonBytes = (value: unknown) =>
  encoder.encode(JSON.stringify(value)).length;

// One comma and a fixed-width ISO timestamp. Avoid serializing all the
// properties and block IDs on every title keystroke.
const editTimeBytes = jsonBytes({ editedAt: new Date(0).toISOString() }) - 1;

/** Index an already validated, immutable document. Text edits cannot change identities,
 * references, extension fields or collection bounds. Track the JSON budget by difference. */
export class MarkdownEdits {
  private positions?: Map<string, number>;
  private bytes: number;
  constructor(
    public document: CanvasDocument,
    options?: { reuseValidatedSize: boolean },
  ) {
    const known = options?.reuseValidatedSize
      ? validatedSnapshotBytes(document)
      : undefined;
    this.bytes = known ?? jsonBytes(document);
  }

  private commit(next: CanvasDocument, bytes: number) {
    bytes +=
      String(next.revision).length - String(this.document.revision).length;
    if (bytes > LIBRARY_DOCUMENT_BYTES) throw Error("文档超过 JSON 大小限制。");
    this.bytes = bytes;
    this.document = next;
    return next;
  }

  rename(id: string, title: string, editedAt?: string) {
    const previous = this.document;
    const revision = previous.revision + 1;
    if (!Number.isSafeInteger(revision)) throw Error("文档 revision 无效。");
    validateNoteTitle(title);
    if (editedAt !== undefined && !isNoteTime(editedAt))
      throw Error("文稿时间无效。");
    const index = previous.notes.findIndex((note) => note.id === id);
    if (index < 0) throw Error("笔记已不存在。");
    const notes = previous.notes.slice();
    const note = notes[index];
    notes[index] = { ...note, title, ...(editedAt ? { editedAt } : {}) };
    return this.commit(
      { ...previous, notes, revision },
      this.bytes +
        jsonBytes(title) -
        jsonBytes(note.title) +
        (editedAt && !note.editedAt ? editTimeBytes : 0),
    );
  }

  // A record cell and its Markdown projection must be persisted together.
  // Share unmodified library objects and count just the changed block.
  recordText(change: RecordTextChange) {
    const previous = this.document;
    const { blockId, editedAt } = change;
    const index = previous.blocks.findIndex((b) => b.id === blockId);
    const old = previous.blocks[index];
    if (!isCollectionBlock(old) || !old.records) throw Error("集合编辑无效。");
    const records = replaceRecordText(old.records, change);
    return this.commitBlock(
      index,
      { ...old, records, source: recordSource(records) },
      editedAt,
    );
  }

  properties(
    id: string,
    properties: NonNullable<CanvasNote["properties"]>,
    editedAt: string,
  ) {
    const previous = this.document;
    const revision = previous.revision + 1;
    if (!Number.isSafeInteger(revision)) throw Error("文档 revision 无效。");
    if (!isNoteTime(editedAt)) throw Error("文稿时间无效。");
    const index = previous.notes.findIndex((n) => n.id === id);
    if (index < 0) throw Error("文稿已不存在。");
    validateDocumentJSON(properties, LIBRARY_DOCUMENT_BYTES, true);
    validateProperties(properties);
    const old = previous.notes[index];
    if (JSON.stringify(old.properties ?? []) === JSON.stringify(properties))
      return previous;
    const notes = previous.notes.slice();
    const note = { ...old, editedAt };
    if (properties.length) note.properties = structuredClone(properties);
    else delete note.properties;
    notes[index] = note;
    return this.commit(
      { ...previous, notes, revision },
      this.bytes + jsonBytes(note) - jsonBytes(old),
    );
  }

  connectorLabel(id: string, label: string) {
    const previous = this.document;
    const revision = previous.revision + 1;
    if (!Number.isSafeInteger(revision)) throw Error("文档 revision 无效。");
    const connectors = previous.board.connectors?.slice() ?? [];
    const index = connectors.findIndex((c) => c.id === id);
    if (index < 0) throw Error("连接已不存在。");
    if (typeof label !== "string" || label.length > 200)
      throw Error("文本过长或类型错误。");
    const old = connectors[index];
    if (old.label === label) return previous;
    connectors[index] = { ...old, label };
    return this.commit(
      { ...previous, revision, board: { ...previous.board, connectors } },
      this.bytes + jsonBytes(connectors[index]) - jsonBytes(old),
    );
  }

  // Scene text edits retain every asset. Imports and structural edits
  // must still merge assets through the full document transaction.
  sceneText(block: EmbeddedCanvasBlock, editedAt: string) {
    const index = this.document.blocks.findIndex((b) => b.id === block.id);
    const old = this.document.blocks[index];
    if (old?.type !== "canvas") throw Error("画布块已不存在。");
    const next = parseEmbeddedCanvasBlock(block);
    if (JSON.stringify(old.scene.assets) !== JSON.stringify(next.scene.assets))
      throw Error("画布附件已改变。");
    return this.commitBlock(index, structuredClone(next), editedAt);
  }

  shapeText(id: string, text: string, editedAt: string) {
    const index = this.document.blocks.findIndex((b) => b.id === id);
    const old = this.document.blocks[index];
    if (old?.type !== "shape") throw Error("形状已不存在。");
    if (typeof text !== "string" || text.length > 4000)
      throw Error("文本过长或类型错误。");
    if (old.text === text) return this.document;
    return this.commitBlock(index, { ...old, text }, editedAt);
  }

  imageCaption(id: string, caption: string, editedAt: string) {
    const index = this.document.blocks.findIndex((b) => b.id === id);
    const old = this.document.blocks[index];
    const next = withImageCaption(old, caption);
    if (old === next) return this.document;
    return this.commitBlock(index, next, editedAt);
  }

  private commitBlock(index: number, block: CanvasBlock, editedAt: string) {
    const previous = this.document;
    const revision = previous.revision + 1;
    if (!Number.isSafeInteger(revision)) throw Error("文档 revision 无效。");
    if (!isNoteTime(editedAt)) throw Error("文稿时间无效。");
    const blocks = previous.blocks.slice();
    blocks[index] = block;
    const notes = markBlockOwners(
      previous.notes,
      new Map([[block.id, editedAt]]),
    );
    let bytes =
      this.bytes + jsonBytes(block) - jsonBytes(previous.blocks[index]);
    notes.forEach((note, i) => {
      if (note !== previous.notes[i] && !previous.notes[i].editedAt)
        bytes += editTimeBytes;
    });
    return this.commit({ ...previous, revision, blocks, notes }, bytes);
  }

  apply(revision: number, changes: MarkdownChange[]) {
    const previous = this.document;
    if (
      !Number.isSafeInteger(revision) ||
      revision <= previous.revision ||
      !Array.isArray(changes) ||
      !changes.length ||
      changes.length > LIBRARY_COLLECTION_ITEMS
    )
      throw Error("正文保存请求无效。");
    this.positions ??= new Map(
      previous.blocks.map((block, index) => [block.id, index]),
    );
    let bytes = this.bytes;
    const blocks = previous.blocks.slice();
    const times = new Map<string, string>();
    for (const { id, source, editedAt } of changes) {
      if (editedAt !== undefined) {
        if (!isNoteTime(editedAt)) throw Error("文稿时间无效。");
        times.set(id, editedAt);
      }
      const position = this.positions.get(id);
      const block = position === undefined ? undefined : blocks[position];
      if (
        position === undefined ||
        block?.type !== "markdown" ||
        typeof source !== "string" ||
        source.length > 200000
      )
        throw Error("正文块无效。");
      if (block.source === source) continue;
      bytes += jsonBytes(source) - jsonBytes(block.source);
      blocks[position] = { ...block, source };
    }
    const notes = markBlockOwners(previous.notes, times);
    if (times.size)
      notes.forEach((n, i) => {
        const old = previous.notes[i];
        if (n !== old && !old.editedAt) bytes += editTimeBytes;
      });
    return this.commit({ ...previous, notes, blocks, revision }, bytes);
  }
}
