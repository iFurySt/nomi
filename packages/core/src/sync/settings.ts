import type { CanvasDocument } from "../canvas/document";
import type { TextPlan, FragmentValues } from "./review-fragments";
import type { SyncRecord, SyncSpace } from "./protocol";
import type { SyncConflict } from "./reconcile";
export type ShareAction = "shareStatus" | "shareCreate" | "shareRevoke";
export type NoteShare =
  | { issue: "account" | "sync" | "unsupported" }
  | { sessionId: string; space: string; url?: string; full?: boolean };
export type SyncAction =
  | ShareAction
  | "diagnostics"
  | "sendDiagnostics"
  | "status"
  | "configure"
  | "login"
  | "signIn"
  | "cancelSignIn"
  | "logout"
  | "deleteAccount"
  | "spaces"
  | "bind"
  | "enabled"
  | "sync"
  | "conflict"
  | "noteReview"
  | "resolve"
  | "undoReview"
  | "sessions"
  | "revoke"
  | "noteHistory"
  | "historyItems"
  | "history"
  | "restore";
export interface CloudSyncStatus {
  enabled: boolean;
  signingIn?: boolean;
  needsLibraryChoice?: boolean;
  confirmAccountMerge?: boolean;
  devices?: CloudSyncSession[];
  server?: string;
  account?: { email: string; server: string; sessionId: string };
  binding?: { space: string; library: string };
  phase:
    "off" | "ready" | "syncing" | "pending" | "conflict" | "error" | "auth";
  error?: string;
  lastSyncedAt?: number;
  conflicts: number;
  reviewTargets?: SyncReviewTarget[];
  undoReviewId?: string;
  reviewId?: string;
}
export interface CloudSyncConflictView {
  reviewId: string;
  conflicts: SyncConflict[];
  structuralError?: string;
  local: { kind: string; id: string; data: Record<string, unknown> }[];
  remote: { records: SyncRecord[] };
}
export interface CloudSyncSession {
  id: string;
  deviceId: string;
  deviceName: string;
  current?: boolean;
  createdAt: string;
  expiresAt: string;
}
export interface AccountDeletionReceipt {
  deleted: true;
  appleInstructions: boolean;
  cleanupPending: boolean;
}
export type CloudSyncReply =
  | NoteShare
  | import("./diagnostics").DiagnosticPreview
  | AccountDeletionReceipt
  | CloudSyncStatus
  | SyncSpace[]
  | CloudSyncSession[]
  | CloudSyncConflictView
  | NoteSyncReview
  | NoteHistoryPage
  | CloudHistoryItems
  | SyncRecord[]
  | undefined;

export interface CloudHistoryItems {
  notes: { id: string; title: string }[];
  blocks: { id: string; title: string; version: number; deleted: boolean }[];
}

export type ReviewReason =
  | "text"
  | "deletion"
  | "order"
  | "parent"
  | "properties"
  | "title"
  | "canvas"
  | "content";
export interface ReviewDecision {
  fragments?: FragmentValues[];
  key: string;
  side: "local" | "remote" | "both";
}
export interface SyncReviewTarget {
  reason?: ReviewReason;
  key: string;
  title?: string;
  noteId?: string;
}
export interface SyncVersionExcerpt {
  parts?: string[];
  position?: number;
  type: string;
  text?: string;
}
export interface NoteSyncReview {
  plans?: TextPlan[];
  preview?: Pick<CanvasDocument, "notes" | "blocks" | "assets">;
  reviewId: string;
  target: SyncReviewTarget;
  sharedWith: number;
  base?: SyncVersionExcerpt[];
  allowBoth?: boolean;
  local: SyncVersionExcerpt[];
  remote: SyncVersionExcerpt[];
}

// Read-only excerpts from adjacent cloud revisions. Never send a library snapshot to the dialog.
export interface NoteChange {
  at: string;
  type: string;
  position?: number;
  action: "add" | "remove" | "edit" | "replace" | "move";
  hunks: { line: number; before: string[]; after: string[] }[];
}
export interface NoteHistoryPage {
  changes: NoteChange[];
  next?: number;
  cursor: number;
  limited: boolean;
  unavailable?: "account" | "unsynced";
}
