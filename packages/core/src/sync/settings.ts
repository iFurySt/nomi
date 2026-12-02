import type { SyncRecord, SyncSpace } from "./protocol";
import type { SyncConflict } from "./reconcile";
export type SyncAction =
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
  | "sessions"
  | "revoke"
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
  | AccountDeletionReceipt
  | CloudSyncStatus
  | SyncSpace[]
  | CloudSyncSession[]
  | CloudSyncConflictView
  | NoteSyncReview
  | CloudHistoryItems
  | SyncRecord[]
  | undefined;

export interface CloudHistoryItems {
  notes: { id: string; title: string }[];
  blocks: { id: string; title: string; version: number; deleted: boolean }[];
}

export interface SyncReviewTarget {
  key: string;
  title?: string;
  noteId?: string;
}
export interface SyncVersionExcerpt {
  type: string;
  text?: string;
}
export interface NoteSyncReview {
  reviewId: string;
  target: SyncReviewTarget;
  sharedWith: number;
  local: SyncVersionExcerpt[];
  remote: SyncVersionExcerpt[];
}
