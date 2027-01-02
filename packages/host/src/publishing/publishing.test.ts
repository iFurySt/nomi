import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtemp, rm, writeFile, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { createCanvasDocument } from "../../../core/src/canvas/document";
import type {
  PublishRequest,
  PublishTarget,
} from "../../../core/src/publishing";
import { publicationPreview } from "../../../core/src/publishing";
import { PublishingService, requestSchema } from "./service";
import { article, digest, type Snapshot, PublishingError } from "./article";
import { configuration, createConfig } from "./config";
import { pushBlog } from "./git";
import { html, richBody } from "./format";

let root: string;
const addr = {
  profile: "local-device",
  documentId: "document.home",
  noteId: "note.start",
  revision: 1,
};
const config = {
  substack: { domain: "river.substack.com", cookie: "secret-cookie" },
  wechat: { appId: "wx1", secret: "secret-token", thumbMediaId: "cover" },
  blog: { repository: "test/river", branch: "master", lang: "zh" as const },
};
const status = { ...addr, method: "status" as const };
const receipts = (scope: string) => ({
  ...addr,
  method: "receipts" as const,
  scope,
  destination: wechat.destination,
});
const doc = createCanvasDocument();
let location = "library";
const store = {
  status: async () => ({ path: location, defaultPath: "default" }),
  load: async () => doc,
  asset: async () => undefined,
};
const substack: PublishTarget = {
  channel: "substack",
  destination: config.substack.domain,
  action: "draft",
};
const wechat: PublishTarget = {
  channel: "wechat",
  destination: "wx1",
  action: "publish",
};
const blog: PublishTarget = {
  channel: "blog",
  destination: "test/river @ master / _posts",
  action: "push",
};
const command = (...targets: PublishTarget[]): PublishRequest => ({
  ...addr,
  method: "send",
  version: article(doc, addr.noteId).version,
  targets,
});
const reply = (data: unknown) => Response.json(data);
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "nomi-publish-test-"));
  Object.assign(doc, createCanvasDocument());
  location = "library";
  await writeFile(await createConfig(root), JSON.stringify(config));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

it("keeps failed versions across restarts and retries only the original channel", async () => {
  const send = vi.fn(async (_config, source, job) => {
    if (job.channel === "wechat" && !job.retryOf)
      throw new PublishingError("cover", false, 42);
    return { status: "draft" as const, remoteId: source.title };
  });
  const service = new PublishingService(root, store, send);
  const req = command(substack, wechat, blog);
  const first = await service.run(req);
  expect(first.attempts.map((a) => a.status)).toEqual([
    "draft",
    "failed",
    "draft",
  ]);
  expect(JSON.stringify(first)).not.toContain("secret-");
  await expect(service.run(req)).rejects.toThrow();
  const title = doc.notes[0].title;
  doc.notes[0].title = "edited";
  doc.revision++;
  const restarted = new PublishingService(root, store, send);
  const retry = { ...addr, method: "retry" as const, id: first.attempts[1].id };
  await writeFile(
    await createConfig(root),
    JSON.stringify({
      ...config,
      wechat: { ...config.wechat, appId: "different" },
    }),
  );
  await expect(restarted.run(retry)).rejects.toThrow();
  await writeFile(await createConfig(root), JSON.stringify(config));
  const retried = await restarted.run(retry);
  expect(send).toHaveBeenCalledTimes(4);
  expect(retried.attempts[0]).toMatchObject({
    channel: "wechat",
    remoteId: title,
    retryOf: retry.id,
  });
  expect(retried.attempts[2]).toMatchObject({ issue: "cover", code: 42 });
  await expect(restarted.run(retry)).rejects.toThrow();
  location = "other";
  expect((await restarted.run(status)).attempts).toHaveLength(0);
});

it("rejects duplicate clicks, stale notes and malformed actions", async () => {
  let finish!: () => void, begin!: () => void;
  const waiting = new Promise<void>((r) => (finish = r));
  const started = new Promise<void>((r) => (begin = r));
  const service = new PublishingService(root, store, async () => {
    begin();
    await waiting;
    return { status: "draft", remoteId: "1" };
  });
  expect(requestSchema.safeParse({ ...addr, method: "run" }).success).toBe(
    false,
  );
  await expect(
    service.run(command({ ...substack, action: "publish" })),
  ).rejects.toThrow();
  const req = command(substack);
  const pending = service.run(req);
  await started;
  await expect(service.run(req)).rejects.toThrow("Already sending");
  expect((await service.run(status)).attempts[0].status).toBe("sending");
  expect(
    (await new PublishingService(root, store).run(status)).attempts[0].status,
  ).toBe("unknown");
  finish();
  await pending;
  doc.notes[0].title = "changed";
  await expect(service.run(req)).rejects.toThrow();
});

it("retains a WeChat draft across failed submission and never delivers Substack twice", async () => {
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    expect(init.redirect).toBe("error");
    expect(url).toBe("https://river.substack.com/api/v1/drafts");
    expect(JSON.parse(JSON.parse(String(init.body)).draft_body).type).toBe(
      "doc",
    );
    return reply({ id: 44 });
  });
  vi.stubGlobal("fetch", fetcher);
  const sent: string[] = [];
  const service = new PublishingService(
    root,
    store,
    undefined,
    async (input) => {
      if (input.op === "history") return [];
      expect(input.content).toContain("<strong>");
      expect(JSON.stringify(input)).not.toContain("secret");
      sent.push(input.id);
      if (input.retryOf) expect(input.retryOf).toBe(sent[0]);
      const receipt = {
        id: input.id,
        version: input.version,
        action: input.action,
        started: Date.now(),
      };
      return input.retryOf
        ? { ...receipt, status: "submitted", remoteId: "task-1" }
        : { ...receipt, status: "failed", remoteId: "draft-1", code: 40001 };
    },
  );
  const first = await service.run(command(wechat, substack));
  expect(first.attempts[0]).toMatchObject({
    remoteId: "draft-1",
    status: "failed",
    code: 40001,
  });
  expect(first.attempts[1]).toMatchObject({ remoteId: "44", status: "draft" });
  const resent = await service.run({
    ...addr,
    method: "retry",
    id: first.attempts[0].id,
  });
  expect(resent.attempts[0]).toMatchObject({
    status: "submitted",
    remoteId: "task-1",
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(sent).toHaveLength(2);
  const folder = (await readdir(root)).find(
    (name) => name !== "channels.json",
  )!;
  expect(await readdir(join(root, folder))).toEqual(["attempts.json"]);
  expect(
    await readFile(join(root, folder, "attempts.json"), "utf8"),
  ).not.toMatch(/secret|双击/);
});

it("never treats a lost receipt as a safe retry", async () => {
  const fetcher = vi.fn(async () => {
    throw Error("secret");
  });
  vi.stubGlobal("fetch", fetcher);
  const service = new PublishingService(root, store);
  const first = await service.run(command(substack));
  expect(first.attempts[0].status).toBe("unknown");
  await expect(service.run(command(substack))).rejects.toThrow();
  await expect(
    service.run({ ...addr, method: "retry", id: first.attempts[0].id }),
  ).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("blocks unsafe host overrides, HTML and private links", async () => {
  await writeFile(
    await createConfig(root),
    JSON.stringify({
      ...config,
      substack: { domain: "evil.test", cookie: "secret" },
    }),
  );
  const settings = await configuration(root);
  expect(settings.destinations.substack).toBeUndefined();
  expect(settings.destinations.wechat).toBe("wx1");
  const body = (markdown: string) =>
    html(richBody({ title: "Example", parts: [{ markdown }] }));
  expect(body("## Hi\n\nA **bold** [link](https://example.org)")).toContain(
    '<strong>bold</strong> <a href="https://example.org">link</a>',
  );
  expect(body("[](#nomi-align/center)one\ntwo")).toBe("<p>one</p><p>two</p>");
  expect(body("- [x] task")).toContain("<li><p>☑ task</p></li>");
  expect(() => body("<script>bad()</script>")).toThrow();
  expect(() => body("[private](file:///local)")).toThrow();
});

it("filters unsupported blocks before versioning, reading assets and retrying", async () => {
  const bytes = Buffer.from("retained");
  const sha256 = digest(bytes);
  const image = {
    id: "photo",
    name: "photo.png",
    bytes: bytes.length,
    mime: "image/png",
    sha256,
  };
  doc.assets.push(
    image,
    { ...image, id: "original", sha256: digest("private") },
    {
      ...image,
      id: "webp",
      mime: "image/webp",
      bytes: 21 * 1024 * 1024,
      sha256: digest("webp"),
    },
    { ...image, id: "pdf", mime: "application/pdf", sha256: digest("pdf") },
  );
  doc.blocks.push(
    { id: "intro", type: "markdown", source: "Before" },
    { id: "file", type: "file", asset: "pdf" },
    {
      id: "crop",
      type: "image",
      asset: "original",
      caption: "Private",
      imageCrop: { left: 0.2, top: 0, right: 0, bottom: 0 },
    },
    { id: "unsupported", type: "image", asset: "webp" },
    { id: "picture", type: "image", asset: image.id, caption: "River" },
    { id: "board", type: "canvas", scene: createCanvasDocument() },
    {
      id: "reference",
      type: "note-reference",
      documentId: doc.id,
      noteId: "note.questions",
      title: "Private",
    },
    { id: "end", type: "markdown", source: "After" },
  );
  const note = doc.notes[0];
  note.blocks = ["intro", "picture", "end"];
  const expected = article(doc, note.id);
  note.blocks.splice(
    1,
    0,
    "file",
    "crop",
    "unsupported",
    "interactive.temperature",
  );
  note.blocks.splice(-1, 0, "board", "reference");
  const before = structuredClone(doc);
  const asset = vi.fn(async () => ({ bytes, sha256, mime: image.mime }));
  const sent: Snapshot[] = [];
  const service = new PublishingService(
    root,
    { ...store, asset },
    async (_, source, job) => {
      sent.push(source);
      if (job.channel === "wechat" && !job.retryOf)
        throw new PublishingError("retry");
      return { status: "draft", remoteId: "ok" };
    },
  );
  const state = await publicationPreview(doc, note.id);
  expect(state.issue).toBeUndefined();
  expect(state.version).toBe(expected.version);
  const batch = await service.run(command(substack, wechat, blog));
  expect(doc).toEqual(before);
  note.blocks = ["file"];
  await service.run({ ...addr, method: "retry", id: batch.attempts[1].id });
  expect(asset).toHaveBeenCalledTimes(1);
  expect(asset).toHaveBeenCalledWith(
    addr.profile,
    addr.documentId,
    image.id,
    sha256,
  );
  expect(sent).toHaveLength(4);
  for (const snapshot of sent) {
    expect(snapshot.parts).toEqual([
      { markdown: "Before" },
      { hash: sha256, mime: image.mime, caption: "River" },
      { markdown: "After" },
    ]);
    expect(snapshot.images).toEqual({ [sha256]: bytes.toString("base64") });
  }
});

it("does not publish an empty article when all blocks are skipped", async () => {
  doc.blocks.push({ id: "blank", type: "markdown", source: "  \n" });
  doc.notes[0].blocks = ["interactive.temperature", "blank"];
  const state = await publicationPreview(doc, addr.noteId);
  expect(state.issue).toBe("Add content before sending.");
  expect(state.version).toBeUndefined();
});

it("pushes only the article and images, reuses the path and refuses remote edits", async () => {
  const repo = join(root, "river");
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  vi.stubEnv("GIT_CONFIG_GLOBAL", join(root, "gitconfig"));
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  vi.stubEnv("GIT_ALLOW_PROTOCOL", "file");
  git("config", "--global", "user.name", "Test");
  git("config", "--global", "user.email", "test@example.org");
  git(
    "config",
    "--global",
    "url." + repo + ".insteadOf",
    "git@github.com:test/river.git",
  );
  git("init", "-q", "-b", "master", repo);
  git("-C", repo, "commit", "-qm", "Initial", "--allow-empty");
  git("-C", repo, "checkout", "-qb", "work");
  await writeFile(join(repo, "local.txt"), "unrelated");
  const hash = digest("png");
  const source: Snapshot = {
    date: "2026-12-31",
    title: "文章",
    parts: [
      { markdown: "Hello" },
      { hash, caption: "sample", mime: "image/png" },
    ],
    images: { [hash]: Buffer.from("png").toString("base64") },
  };
  const initial = await pushBlog(config.blog, source, digest("1"));
  expect(
    git("-C", repo, "ls-tree", "-r", "--name-only", "master").split("\n"),
  ).toEqual([initial.post.path, "assets/nomi/" + hash + ".png"]);
  expect(git("-C", repo, "show", "master:" + initial.post.path)).toContain(
    "lang: zh",
  );
  const next = await pushBlog(
    config.blog,
    { ...source, title: "修改" },
    digest("2"),
    initial.post,
  );
  expect(next.post.path).toBe(initial.post.path);
  expect(git("-C", repo, "show", "master:" + next.post.path)).toContain("修改");
  await expect(
    pushBlog(
      config.blog,
      { ...source, title: "误覆盖" },
      digest("3"),
      initial.post,
    ),
  ).rejects.toThrow("changed");
});

it("allows retry when DNS lookup failed before a POST", async () => {
  const service = new PublishingService(root, store);
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockRejectedValueOnce(new Error("dns", { cause: { code: "ENOTFOUND" } }))
      .mockResolvedValueOnce(reply({ id: 7 })),
  );
  const [failed] = (await service.run(command(substack))).attempts;
  expect(failed.status).toBe("failed");
  const resent = await service.run({ ...addr, method: "retry", id: failed.id });
  expect(resent.attempts[0]).toMatchObject({ remoteId: "7", status: "draft" });
});

it("resumes a Substack image upload using the original, verified draft and image", async () => {
  const bytes = Buffer.from("original");
  const sha256 = digest(bytes);
  doc.assets.push({
    id: "photo",
    name: "private.jpg",
    bytes: bytes.length,
    mime: "image/jpeg",
    sha256,
  });
  doc.blocks.push({
    id: "picture",
    asset: "photo",
    type: "image",
    caption: "Morning",
  });
  doc.notes[0].blocks.push("picture");
  const service = new PublishingService(root, {
    ...store,
    asset: async () => ({ bytes, sha256, mime: "image/jpeg" }),
  });
  let created = 0,
    uploads = 0,
    updates = 0;
  let original: Record<string, unknown> = {};
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/drafts")) {
      original = JSON.parse(String(init.body));
      return reply({ id: ++created });
    }
    if (url.endsWith("/image")) {
      const data = JSON.parse(String(init.body));
      expect(data.postId).toBe(1);
      expect(data.image).toBe(
        "data:image/jpeg;base64," + bytes.toString("base64"),
      );
      return ++uploads === 1
        ? new Response(null, { status: 400 })
        : reply({ url: "https://example.org/image" });
    }
    if (init.method === "GET")
      return reply({
        ...original,
        is_published: false,
        draft_updated_at: "v1",
      });
    expect(init.method).toBe("PUT");
    expect(String(init.body)).toContain("https://example.org/image");
    updates++;
    return reply({ id: 1 });
  });
  vi.stubGlobal("fetch", fetcher);
  const [first] = (await service.run(command(substack))).attempts;
  expect(first).toMatchObject({ status: "failed", remoteId: "1" });
  doc.notes[0].blocks.pop();
  const next = await service.run({ ...addr, method: "retry", id: first.id });
  expect(next.attempts[0].status).toBe("draft");
  expect([created, uploads, updates]).toEqual([1, 2, 1]);
});

it("recovers the server receipt after a lost response on another desktop", async () => {
  const rows: unknown[] = [];
  const service = new PublishingService(
    root,
    store,
    undefined,
    async (request) => {
      if (request.op === "history") return rows;
      rows.push({
        id: request.id,
        version: request.version,
        action: request.action,
        status: "draft",
        remoteId: "unique",
        started: Date.now(),
      });
      throw Error("timeout");
    },
  );
  const first = await service.run(command({ ...wechat, action: "draft" }));
  expect(first.attempts[0].status).toBe("draft");
  location = "second";
  const other = await service.run(receipts((await service.run(status)).scope));
  expect(other.attempts[0]).toMatchObject({
    remoteId: "unique",
    channel: "wechat",
  });
  expect(rows).toHaveLength(1);
});
it("does not call WeChat directly when signed out", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const service = new PublishingService(root, store, undefined, async () => ({
    http: 401,
  }));
  const result = await service.run(command(wechat));
  expect(result.attempts[0]).toMatchObject({
    status: "failed",
    issue: expect.stringContaining("Sign in"),
  });
  expect(fetcher).not.toHaveBeenCalled();
});

it("retries a failed server draft from the same version on a second device", async () => {
  const previous = {
    id: "00000000-1111-4222-8333-444444444444",
    version: article(doc, addr.noteId).version,
    started: Date.now() - 10000,
    status: "failed",
    action: "draft",
    code: 40164,
  };
  const sent: string[] = [];
  const service = new PublishingService(root, store, undefined, async (req) => {
    if (req.op === "history") return [previous];
    sent.push(req.id);
    expect(req.retryOf).toBe(previous.id);
    expect(req.version).toBe(previous.version);
    expect(req.action).toBe("draft");
    return {
      ...previous,
      started: Date.now(),
      id: req.id,
      status: "draft",
      code: undefined,
      remoteId: "one",
    };
  });
  expect((await configuration(root)).config.wechat).toEqual({ appId: "wx1" });
  const state = await service.run(receipts((await service.run(status)).scope));
  expect(state.attempts[0].issue).toContain("allowlist");
  await expect(service.run(command(wechat))).rejects.toThrow();
  const retry = { ...addr, method: "retry" as const, id: previous.id };
  const title = doc.notes[0].title;
  doc.notes[0].title = "changed";
  await expect(service.run(retry)).rejects.toThrow("original device");
  doc.notes[0].title = title;
  expect((await service.run(retry)).attempts[0].status).toBe("draft");
  await expect(service.run(retry)).rejects.toThrow();
  expect(sent).toHaveLength(1);
});

it("keeps local checks and other channels independent of WeChat receipts", async () => {
  const relay = vi.fn(async () => []);
  const load = vi.fn(store.load);
  const service = new PublishingService(
    root,
    { ...store, load },
    async () => ({
      status: "draft",
      remoteId: "ok",
    }),
    relay,
  );
  const local = await service.run(status);
  expect(load).not.toHaveBeenCalled();
  expect((await publicationPreview(doc, addr.noteId)).version).toBe(
    article(doc, addr.noteId).version,
  );
  await service.run(command(substack));
  expect(relay).not.toHaveBeenCalled();
  load.mockClear();
  const request = receipts(local.scope);
  expect(requestSchema.parse(request)).toEqual(request);
  await service.run(request);
  expect(load).not.toHaveBeenCalled();
  await expect(service.run({ ...request, destination: "new" })).rejects.toThrow(
    "changed",
  );
  location = "other";
  await expect(service.run(request)).rejects.toThrow("changed");
  expect(relay).toHaveBeenCalledTimes(1);
  location = "library";
  relay.mockRejectedValueOnce(Error("offline"));
  await expect(service.run(request)).rejects.toThrow("offline");
});

it("checks saved Markdown before delivering a previewed version", async () => {
  doc.blocks.push({
    id: "bad",
    type: "markdown",
    source: "[private](file:///x)",
  });
  doc.notes[0].blocks = ["bad"];
  const deliver = vi.fn();
  const service = new PublishingService(root, store, deliver);
  await expect(service.run(command(substack))).rejects.toThrow(
    "private or relative",
  );
  expect(deliver).not.toHaveBeenCalled();
});
