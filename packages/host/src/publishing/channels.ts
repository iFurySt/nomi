import { sendWechat, type WechatRelay } from "./wechat";
import type { PublishAttempt } from "../../../core/src/publishing";
import { PublishingError, type Snapshot } from "./article";
import { richBody } from "./format";
import type { Config } from "./config";
import { pushBlog } from "./git";

type Checkpoint = (id: string) => Promise<void>;
const refused =
  "The channel rejected the request. Check the account and article.";
const noReply = "No receipt. Check the channel before sending again.";
const network = "Could not connect. Check the network and try again.";
async function request(url: string, init: RequestInit, writing = false) {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
  } catch (error) {
    // A connection failure before the request is sent is safe to retry.
    const code = (error as { cause?: { code?: string } })?.cause?.code;
    const uncertain =
      writing &&
      ![
        "ENOTFOUND",
        "EAI_AGAIN",
        "ECONNREFUSED",
        "ENETUNREACH",
        "EHOSTUNREACH",
        "UND_ERR_CONNECT_TIMEOUT",
      ].includes(code ?? "");
    throw new PublishingError(uncertain ? noReply : network, uncertain);
  }
  if (!response.ok) {
    const uncertain =
      writing && (response.status >= 500 || response.status === 408);
    throw new PublishingError(
      uncertain ? noReply : refused,
      uncertain,
      response.status,
    );
  }
  try {
    const data = await response.json();
    if (!data || typeof data !== "object") throw Error();
    return data as Record<string, unknown>;
  } catch {
    throw new PublishingError(writing ? noReply : network, writing);
  }
}

function imageURL(value: unknown) {
  if (typeof value !== "string" || !/^https?:\/\//.test(value))
    throw new PublishingError("Image upload failed.");
  return value;
}

async function substack(
  config: NonNullable<Config["substack"]>,
  source: Snapshot,
  job: PublishAttempt,
  save: Checkpoint,
) {
  const origin = "https://" + config.domain;
  const api = (path: string, method = "GET", body?: unknown) =>
    request(
      origin + "/api/v1/" + path,
      {
        headers: {
          Cookie: config.cookie,
          Origin: origin,
          Referer: origin + "/publish/post",
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        method,
        body: body ? JSON.stringify(body) : undefined,
      },
      path === "drafts" || method === "PUT",
    );
  const draft = {
    draft_title: source.title,
    draft_subtitle: "",
    draft_body: JSON.stringify(richBody(source)),
    draft_bylines: [],
    draft_podcast_url: "",
    draft_podcast_duration: null,
    draft_video_upload_id: null,
    draft_podcast_upload_id: null,
    draft_podcast_preview_upload_id: null,
    draft_voiceover_upload_id: null,
    section_chosen: false,
    draft_section_id: null,
    audience: "everyone",
  };
  let id = job.remoteId;
  if (!id) {
    const result = await api("drafts", "POST", draft);
    if (!Number.isSafeInteger(result.id) || Number(result.id) <= 0)
      throw new PublishingError(noReply, true);
    id = String(result.id);
    await save(id);
  }
  if (Object.keys(source.images).length) {
    const urls: Record<string, string> = {};
    for (const part of source.parts) {
      if ("markdown" in part || urls[part.hash]) continue;
      const upload = await api("image", "POST", {
        image: "data:" + part.mime + ";base64," + source.images[part.hash],
        postId: Number(id),
      });
      urls[part.hash] = imageURL(upload.url);
    }
    const path = "drafts/" + id;
    const current = await api(path);
    if (
      current.is_published !== false ||
      !current.draft_updated_at ||
      current.draft_title !== source.title ||
      current.draft_body !== draft.draft_body
    )
      throw new PublishingError(
        "The remote draft changed. Check it before continuing.",
        true,
      );
    await api(path, "PUT", {
      ...draft,
      draft_body: JSON.stringify(richBody(source, urls)),
      draft_bylines: current.draft_bylines ?? [],
      last_updated_at: current.draft_updated_at,
    });
  }
  return { status: "draft" as const, remoteId: id };
}

export async function deliver(
  config: Config,
  source: Snapshot,
  job: PublishAttempt,
  save: Checkpoint,
  previous?: PublishAttempt["post"],
  wechat?: { relay: WechatRelay; note: string },
) {
  if (job.channel === "blog")
    return pushBlog(config.blog!, source, job.version, previous);
  richBody(source);
  if (job.channel === "substack")
    return substack(config.substack!, source, job, save);
  return sendWechat(wechat?.relay, wechat?.note ?? "", source, job);
}
