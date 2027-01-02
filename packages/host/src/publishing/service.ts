import { relayHistory, type WechatRelay } from "./wechat";
import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import {
  latestAttempt,
  publishingChannels,
  type PublishRequest,
  type PublishAttempt,
  type PublishState,
  type PublishTarget,
} from "../../../core/src/publishing";
import { atomicFile, regularFile } from "../document-files";
import {
  article,
  digest,
  PublishingError,
  snapshot,
  type Snapshot,
  type Store,
} from "./article";
import { configuration } from "./config";
import { deliver } from "./channels";
import { richBody } from "./format";

const address = z.object({
  profile: z.string().min(1).max(256),
  documentId: z.string().min(1).max(256),
  noteId: z.string().min(1).max(256),
  revision: z.number().int().nonnegative(),
});
const target = z.object({
  channel: z.enum(publishingChannels),
  destination: z.string().max(512),
  action: z.enum(["draft", "push", "publish"]),
});
export const requestSchema = z.discriminatedUnion("method", [
  address.extend({ method: z.literal("status") }),
  address.extend({ method: z.literal("configure") }),
  address.extend({
    method: z.literal("receipts"),
    scope: z.string().regex(/^[a-f0-9]{64}$/),
    destination: z.string().max(16384),
  }),
  address.extend({
    method: z.literal("send"),
    version: z.string().regex(/^[a-f0-9]{64}$/),
    targets: z.array(target).min(1).max(3),
  }),
  address.extend({ method: z.literal("retry"), id: z.uuid() }),
]);

const changed = "The note or destination changed. Reopen the panel.";
const busy = "Already sending. Check publishing history.";
const unknown = "No receipt. Check the channel before sending again.";
const validate = (condition: unknown) => {
  if (!condition) throw new PublishingError(changed);
};

async function history(path: string): Promise<PublishAttempt[]> {
  try {
    const records = JSON.parse(
      (await regularFile(path, 16 * 1024 * 1024)).toString(),
    );
    if (!Array.isArray(records)) throw Error();
    return records;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new PublishingError("Could not read publishing history.");
  }
}

export class PublishingService {
  private active = new Set<string>();
  constructor(
    private root: string,
    private store: Store,
    private send = deliver,
    private relay?: WechatRelay,
  ) {}

  async run(req: PublishRequest): Promise<PublishState> {
    const { profile, documentId, noteId } = req;
    const location = (await this.store.status()).path;
    const key = digest(JSON.stringify([location, profile, documentId, noteId]));
    const folder = join(this.root, key);
    const path = join(folder, "attempts.json");
    const write = req.method === "send" || req.method === "retry";
    if (write) {
      if (this.active.has(key)) throw new PublishingError(busy);
      this.active.add(key);
    }
    try {
      const { config, destinations, invalid } = await configuration(this.root);
      if (req.method === "receipts")
        validate(req.scope === key && req.destination === destinations.wechat);
      const attempts = await history(path);
      // The server scopes this stable document key to the authenticated owner and publication.
      const note = digest(JSON.stringify([documentId, noteId]));
      if (
        config.wechat &&
        this.relay &&
        ((req.method === "receipts" && !this.active.has(key)) ||
          (req.method === "retry" &&
            !attempts.some(
              (row) => row.id === req.id && row.channel !== "wechat",
            )) ||
          (req.method === "send" &&
            req.targets.some((t) => t.channel === "wechat")))
      ) {
        const remote = await relayHistory(this.relay, {
          appId: config.wechat.appId,
          note,
        }).catch((error) => {
          // An unavailable refresh must not erase cached cross-device receipts.
          if (req.method === "receipts") throw error;
          return [];
        });
        for (const row of remote) {
          const index = attempts.findIndex(
            (a) => a.id === row.id && a.channel === "wechat",
          );
          if (index === -1) attempts.push(row);
          else attempts[index] = row;
        }
        if (remote.length) attempts.sort((a, b) => b.started - a.started);
      }
      const state: PublishState = {
        scope: key,
        destinations,
        attempts,
        busy: !write && this.active.has(key),
      };
      if (!state.busy) {
        // A previous process may have stopped between a remote write and its receipt.
        for (const row of attempts)
          if (row.status === "sending") {
            row.status = "unknown";
            row.issue = unknown;
          }
      }
      if (invalid) state.issue = "Check the fields in channels.json.";
      if (req.method !== "send" && req.method !== "retry") {
        validate(location === (await this.store.status()).path);
        return state;
      }
      const doc = await this.store.load(profile, documentId, undefined, true);
      validate(location === (await this.store.status()).path);
      if (!doc || !doc.notes.some((n) => n.id === noteId))
        throw new PublishingError(changed);
      let selected: ReturnType<typeof article> | undefined;
      try {
        if (doc.revision !== req.revision) throw new PublishingError(changed);
        selected = article(doc, noteId);
        richBody(selected.source);
        state.version = selected.version;
      } catch (error) {
        if (req.method === "send" || !(error instanceof PublishingError))
          throw error;
        state.issue = error.message;
      }

      let source: Snapshot;
      let version: string;
      let targets: PublishTarget[];
      let original: PublishAttempt | undefined;
      if (req.method === "retry") {
        original = attempts.find((a) => a.id === req.id);
        if (
          !original ||
          original.status !== "failed" ||
          !/^[a-f0-9]{64}$/.test(original.version)
        )
          throw new PublishingError(changed);
        version = original.version;
        targets = [original];
        const bytes = await regularFile(
          join(folder, version + ".json"),
          32 * 1024 * 1024,
        ).catch((error) => {
          if (error.code === "ENOENT" && original?.channel === "wechat")
            return null;
          throw error;
        });
        if (bytes) source = JSON.parse(bytes.toString());
        else {
          if (!selected || state.version !== version)
            throw new PublishingError(
              "Retry on the original device or restore the same article version.",
            );
          source = await snapshot(this.store, req, selected);
        }
        validate(
          digest(
            JSON.stringify({ title: source.title, parts: source.parts }),
          ) === version,
        );
        for (const [hash, value] of Object.entries(source.images))
          validate(digest(Buffer.from(value, "base64")) === hash);
      } else {
        if (!selected || req.version !== state.version)
          throw new PublishingError(changed);
        version = req.version;
        targets = req.targets;
        validate(
          new Set(targets.map((t) => t.channel)).size === targets.length,
        );
        source = await snapshot(this.store, req, selected);
      }
      const jobs: PublishAttempt[] = targets.map((t) => {
        validate(destinations[t.channel] === t.destination);
        validate(
          t.channel === "wechat"
            ? t.action !== "push"
            : t.action === (t.channel === "blog" ? "push" : "draft"),
        );
        const latest = latestAttempt(attempts, t, version);
        validate(latest === original);
        if (original && t.channel === "blog")
          validate(
            attempts.find(
              (a) => a.channel === "blog" && a.destination === t.destination,
            ) === original,
          );
        return {
          id: randomUUID(),
          version,
          channel: t.channel,
          action: t.action,
          destination: t.destination,
          started: Date.now(),
          status: "sending",
          retryOf: original?.id,
          remoteId: original?.remoteId,
        };
      });
      validate(location === (await this.store.status()).path);
      await mkdir(folder, { recursive: true, mode: 0o700 });
      const file = join(folder, version + ".json");
      await atomicFile(file, JSON.stringify(source));
      attempts.unshift(...jobs);
      // Persist the whole batch before starting any channel. Serialize checkpoints within a batch.
      let pending = Promise.resolve();
      const persist = () =>
        (pending = pending.then(() =>
          atomicFile(path, JSON.stringify(attempts)),
        ));
      await persist();
      await Promise.all(
        jobs.map(async (job) => {
          const previous = attempts.find(
            (a) =>
              a.channel === "blog" &&
              a.destination === job.destination &&
              a.status === "pushed",
          )?.post;
          try {
            const result = await this.send(
              config,
              source,
              job,
              async (id) => {
                job.remoteId = id;
                await persist();
              },
              previous,
              this.relay ? { relay: this.relay, note } : undefined,
            );
            Object.assign(job, result);
          } catch (error) {
            const failure =
              error instanceof PublishingError
                ? error
                : new PublishingError(unknown, true);
            job.status = failure.uncertain ? "unknown" : "failed";
            job.issue = failure.message;
            job.code = failure.code;
          }
          await persist().catch(() => {});
        }),
      );
      await pending;
      if (
        !attempts.some(
          (a) =>
            a.version === version &&
            a.status === "failed" &&
            latestAttempt(attempts, a, version) === a,
        )
      )
        await rm(file, { force: true }).catch(() => {});
      return state;
    } finally {
      if (write) this.active.delete(key);
    }
  }
}
