import type { CanvasAsset, CanvasDocument } from "./canvas/index";

export const documentStorageMethods = [
  "status",
  "choose",
  "reveal",
  "reveal-note",
  "load",
  "save",
  "save-markdown",
  "save-title",
  "save-content",
  "backup",
  "asset",
  "list-trash",
  "read-trash",
  "purge-trash",
] as const;
export type DocumentStorageMethod = (typeof documentStorageMethods)[number];
export interface DocumentDirectoryStatus {
  path: string;
  defaultPath: string;
}
export interface DocumentAssetBytes {
  asset: CanvasAsset;
  bytes: Uint8Array;
}
export interface DocumentStorageSave {
  profile: string;
  documentId: string;
  document: CanvasDocument;
  assets: DocumentAssetBytes[];
  baseRevision: number | null;
}

export interface MarkdownChange {
  editedAt?: string;
  id: string;
  source: string;
}
export interface DocumentMarkdownSave {
  profile: string;
  documentId: string;
  baseRevision: number;
  revision: number;
  changes: MarkdownChange[];
}

export interface NoteTitleChange {
  editedAt?: string;
  id: string;
  title: string;
}
/** A title changes the package path. Only the IPC payload is incremental. */
export interface DocumentTitleSave extends DocumentMarkdownSave {
  rename: NoteTitleChange;
}

/** Already validated editor snapshots share every unchanged object. Transfer
 * only replacements to the worker, which still performs a full package save. */
export interface DocumentContentSave {
  profile: string;
  documentId: string;
  baseRevision: number;
  revision: number;
  content: Pick<CanvasDocument, "blocks" | "notes"> & {
    connectors?: CanvasDocument["board"]["connectors"];
  };
}
