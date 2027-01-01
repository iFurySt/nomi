import { z } from "zod";
import type { PublishAttempt } from "../../../core/src/publishing";
import { PublishingError, type Snapshot } from "./article";
import { html, richBody } from "./format";

type Base = { appId: string; note: string };
export type WechatRequest = Base &
  (
    | { op: "history" }
    | {
        op: "send";
        id: string;
        retryOf?: string;
        action: "draft" | "publish";
        version: string;
        title: string;
        content: string;
        images: Record<string, string>;
      }
  );
export type WechatRelay = (request: WechatRequest) => Promise<unknown>;

const receipt = z.object({
  id: z.uuid(),
  retryOf: z.uuid().optional(),
  started: z.number().int().positive(),
  version: z.string().regex(/^[0-9a-f]{64}$/),
  action: z.enum(["draft", "publish"]),
  status: z.enum(["draft", "submitted", "failed", "unknown"]),
  code: z.number().int().optional(),
  remoteId: z.string().max(512).optional(),
});
const login = "Sign in to Nomi with the authorized WeChat publishing account.";
const unknown = "No receipt. Check the channel before sending again.";
function attempt(appId: string, raw: z.infer<typeof receipt>): PublishAttempt {
  const issue =
    raw.status === "failed"
      ? raw.code === 40164
        ? "Check the server IP in this WeChat account’s allowlist."
        : "The channel rejected the request. Check the account and article."
      : raw.status === "unknown"
        ? unknown
        : undefined;
  return { ...raw, issue, channel: "wechat", destination: appId };
}

export async function relayHistory(relay: WechatRelay, base: Base) {
  const data = await relay({ ...base, op: "history" });
  return z
    .array(receipt)
    .parse(data)
    .map((row) => attempt(base.appId, row));
}

export async function sendWechat(
  relay: WechatRelay | undefined,
  note: string,
  source: Snapshot,
  job: PublishAttempt,
) {
  if (!relay || job.action === "push") throw new PublishingError(login);
  const urls = Object.fromEntries(
    Object.keys(source.images).map((hash) => [hash, "nomi-image:" + hash]),
  );
  const base = { appId: job.destination, note };
  const request: WechatRequest = {
    ...base,
    op: "send",
    action: job.action,
    id: job.id,
    version: job.version,
    retryOf: job.retryOf,
    title: source.title,
    content: html(richBody(source, urls)),
    images: source.images,
  };
  const data = await relay(request).catch(() => null);
  if (data && typeof data === "object" && "http" in data) {
    if (data.http === 401 || data.http === 403)
      throw new PublishingError(login);
    if (data.http === 400 || data.http === 413 || data.http === 404)
      throw new PublishingError(
        "The channel rejected the request. Check the account and article.",
        false,
        data.http,
      );
  }
  const result = receipt.safeParse(data);
  if (
    result.success &&
    result.data.id === job.id &&
    result.data.version === job.version &&
    result.data.action === job.action
  )
    return attempt(job.destination, result.data);
  // A lost response can follow a successful remote write. Never replay it here.
  const rows = await relayHistory(relay, base).catch(() => []);
  const match = rows.find(
    (r) =>
      r.id === job.id && r.version === job.version && r.action === job.action,
  );
  if (match) return match;
  throw new PublishingError(unknown, true);
}
