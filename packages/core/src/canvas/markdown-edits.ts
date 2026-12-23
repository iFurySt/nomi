import {
  LIBRARY_DOCUMENT_BYTES,
  LIBRARY_COLLECTION_ITEMS,
  validatedSnapshotBytes,
  validateNoteTitle,
  type CanvasDocument,
} from "./document";
import type { MarkdownChange } from "../document-storage";

const encoder = new TextEncoder();
const jsonBytes = (value: unknown) =>
  encoder.encode(JSON.stringify(value)).length;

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

  rename(id: string, title: string) {
    const previous = this.document;
    const revision = previous.revision + 1;
    if (!Number.isSafeInteger(revision)) throw Error("文档 revision 无效。");
    validateNoteTitle(title);
    const index = previous.notes.findIndex((note) => note.id === id);
    if (index < 0) throw Error("笔记已不存在。");
    const notes = previous.notes.slice();
    const note = notes[index];
    notes[index] = { ...note, title };
    return this.commit(
      { ...previous, notes, revision },
      this.bytes + jsonBytes(title) - jsonBytes(note.title),
    );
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
    for (const { id, source } of changes) {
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
    return this.commit({ ...previous, blocks, revision }, bytes);
  }
}
