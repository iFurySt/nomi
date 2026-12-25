// This is the complete wire allowlist. Do not add free-form error or document fields.
export const diagnosticEvents = [
  "conflict.no-base",
  "conflict.deletion",
  "conflict.title",
  "conflict.text",
  "conflict.other",
  "binding.new",
  "binding.open",
  "snapshot",
  "pull",
  "pull.reset",
  "pull.failed",
  "poll",
  "save",
  "apply",
  "apply.failed",
  "baseline.saved",
  "state.failed",
  "commit",
  "commit.ack",
  "commit.failed",
  "commit.retry",
  "review",
  "review.structure",
  "review.resolved",
  "review.undo",
  "sync.failed",
  "editor.busy",
] as const;
export type DiagnosticEvent = {
  at: number;
  event: (typeof diagnosticEvents)[number];
  cursor?: number;
  count?: number;
  status?: number;
  remote?: number;
  base?: number;
};
export interface DiagnosticReport {
  schema: 1;
  at: number;
  version: string;
  platform: "darwin" | "win32" | "linux" | "other";
  phase: import("./settings").CloudSyncStatus["phase"];
  initialized: boolean;
  cursor: number;
  baseline: number;
  pending: boolean;
  conflicts: number;
  structural: boolean;
  remoteCursor?: number;
  events: DiagnosticEvent[];
  items: {
    kind: import("./protocol").SyncKind;
    note?: number;
    reason: "no-base" | "deletion" | "title" | "text" | "other";
    base?: number;
    remote?: number;
    localState: DiagnosticValue;
    remoteState: DiagnosticValue;
  }[];
}
export type DiagnosticValue = "missing" | "empty" | "default-title" | "present";
export interface DiagnosticPreview {
  token: string;
  report: DiagnosticReport;
  destination?: string;
  verboseUntil: number;
  lastId?: string;
}
