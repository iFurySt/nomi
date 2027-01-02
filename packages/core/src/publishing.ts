export { publicationPreview } from "./publication-content";

export const publishingChannels = ["substack", "blog", "wechat"] as const;
export type Channel = (typeof publishingChannels)[number];
export type PublishAction = "draft" | "push" | "publish";
export type PublishTarget = {
  channel: Channel;
  destination: string;
  action: PublishAction;
};
export type PublishAttempt = PublishTarget & {
  id: string;
  retryOf?: string;
  version: string;
  started: number;
  status: "sending" | "draft" | "pushed" | "submitted" | "failed" | "unknown";
  remoteId?: string;
  post?: { path: string; blob: string };
  issue?: string;
  code?: number;
};
export type Publication = {
  profile: string;
  documentId: string;
  noteId: string;
  revision: number;
};
export type PublishRequest = Publication &
  (
    | { method: "status" | "configure" }
    | { method: "receipts"; scope: string; destination: string }
    | { method: "send"; version: string; targets: PublishTarget[] }
    | { method: "retry"; id: string }
  );
export type PublishState = {
  scope: string;
  destinations: Partial<Record<Channel, string>>;
  version?: string;
  issue?: string;
  attempts: PublishAttempt[];
  busy: boolean;
};
export type PublishReply =
  { ok: true; state: PublishState } | { ok: false; issue: string };

export function latestAttempt(
  attempts: PublishAttempt[],
  target: Pick<PublishTarget, "channel" | "destination">,
  version: string,
) {
  return attempts.find(
    (item) =>
      item.channel === target.channel &&
      item.destination === target.destination &&
      item.version === version,
  );
}
