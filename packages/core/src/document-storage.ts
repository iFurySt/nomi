import type { CanvasAsset, CanvasDocument } from "./canvas/index";

export const documentStorageMethods = [
  "status",
  "choose",
  "reveal",
  "reveal-note",
  "load",
  "save",
  "save-markdown",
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
