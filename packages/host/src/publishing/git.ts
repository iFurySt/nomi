import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PublishAttempt } from "../../../core/src/publishing";
import { PublishingError, type Snapshot } from "./article";
import type { Config } from "./config";
import { richBody } from "./format";

const exec = promisify(execFile);
export async function pushBlog(
  config: NonNullable<Config["blog"]>,
  source: Snapshot,
  version: string,
  previous?: PublishAttempt["post"],
) {
  richBody(source);
  const folder = config.lang === "en" ? "_en_posts" : "_posts";
  const slug = source.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 60)
    .replace(/^-|-$/g, "");
  const path =
    previous?.path ??
    folder +
      "/" +
      source.date +
      "-" +
      (slug || "post") +
      "-" +
      version.slice(0, 12) +
      ".md";
  const key = path.split("/")[1].slice(11, -3);
  const files = new Map<string, Buffer>();
  const body = source.parts
    .map((part) => {
      if ("markdown" in part) return part.markdown;
      const name = "assets/nomi/" + part.hash + "." + part.mime.split("/")[1];
      files.set(name, Buffer.from(source.images[part.hash], "base64"));
      const caption = part.caption
        .replace(/[\r\n]/g, " ")
        .replace(/[\\[\]*_<>]/g, "\\$&");
      return (
        "![" +
        caption +
        "](/" +
        name +
        ")" +
        (caption ? "\n\n*" + caption + "*" : "")
      );
    })
    .join("\n\n");
  if (/\{[{%]/.test(body + source.title))
    throw new PublishingError(
      "Remove Liquid templates before pushing to the blog.",
    );
  const md = [
    "---",
    "layout: post",
    "title: " + JSON.stringify(source.title),
    "date: " + path.split("/")[1].slice(0, 10) + "T08:00:00+08:00",
    "lang: " + config.lang,
    "translation_key: " + JSON.stringify(key),
    "categories: Blog",
    "toc:",
    "  sidebar: left",
    "---",
    "",
    body,
    "",
  ].join("\n");
  files.set(path, Buffer.from(md));
  const cwd = await mkdtemp(join(tmpdir(), "nomi-post-"));
  const git = async (...args: string[]) =>
    (
      await exec("git", ["-c", "core.hooksPath=/dev/null", ...args], {
        cwd,
        timeout: 60000,
        env: {
          ...process.env,
          GIT_DIR: cwd,
          GIT_INDEX_FILE: join(cwd, "index"),
          GIT_TERMINAL_PROMPT: "0",
          GIT_SSH_COMMAND: "ssh -o BatchMode=yes -o StrictHostKeyChecking=yes",
        },
      })
    ).stdout.trim();
  const url = "git@github.com:" + config.repository + ".git";
  const ref = "refs/heads/" + config.branch;
  try {
    // Work on the remote tree without checking out files, following symlinks or staging user edits.
    await git("init", "--bare", "-q");
    await git("fetch", "--depth=1", "--filter=blob:none", url, ref);
    await git("read-tree", "FETCH_HEAD");
    let blob = "";
    for (const [file, bytes] of files) {
      await writeFile(join(cwd, "content"), bytes, { mode: 0o600 });
      const hash = await git("hash-object", "-w", "--no-filters", "content");
      const existing = await git("ls-files", "--stage", "--", file);
      if (file === path) blob = hash;
      if (existing.startsWith("100644 " + hash + " ")) continue;
      if (
        file === path && previous
          ? !existing.startsWith("100644 " + previous.blob + " ")
          : !!existing
      )
        throw new PublishingError(
          "The blog file changed. Check the remote repository.",
        );
      await git(
        "update-index",
        "--add",
        "--cacheinfo",
        "100644," + hash + "," + file,
      );
    }
    const tree = await git("write-tree", "--missing-ok");
    let head = await git("rev-parse", "FETCH_HEAD");
    if (tree !== (await git("rev-parse", "FETCH_HEAD^{tree}"))) {
      head = await git(
        "commit-tree",
        tree,
        "-p",
        "FETCH_HEAD",
        "-m",
        "Publish " + path,
      );
      try {
        await git("push", url, head + ":" + ref);
      } catch {
        let remote: string;
        try {
          remote = await git("ls-remote", url, ref);
        } catch {
          throw new PublishingError(
            "Check the remote branch for the commit.",
            true,
          );
        }
        if (remote.split(/\s/)[0] !== head)
          throw new PublishingError(
            "Git push failed. Check branch permissions.",
          );
      }
    }
    return { status: "pushed" as const, remoteId: head, post: { path, blob } };
  } catch (error) {
    if (error instanceof PublishingError) throw error;
    throw new PublishingError(
      "Check the Git repository, SSH access and commit identity.",
    );
  } finally {
    await rm(cwd, { recursive: true, force: true }).catch(() => {});
  }
}
