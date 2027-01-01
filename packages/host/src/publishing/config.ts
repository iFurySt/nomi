import { join } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { z } from "zod";
import { regularFile } from "../document-files";
import type { Channel, PublishState } from "../../../core/src/publishing";

const field = z
  .string()
  .trim()
  .min(1)
  .max(16384)
  .regex(/^[^\r\n]+$/);
const schemas = {
  substack: z.object({
    domain: field.toLowerCase().regex(/^[a-z0-9][a-z0-9-]*\.substack\.com$/),
    cookie: field,
  }),
  blog: z.object({
    repository: field.regex(/^[\w-]+\/[\w-][\w.-]*$/),
    branch: field.regex(/^[\w-][\w.-]*$/),
    lang: z.enum(["zh", "en"]),
  }),
  wechat: z.object({
    appId: field.regex(/^[a-zA-Z0-9_-]+$/),
  }),
};
export type Config = { [K in Channel]?: z.infer<(typeof schemas)[K]> };

export async function createConfig(root: string) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const file = join(root, "channels.json");
  const template = {
    substack: { domain: "", cookie: "" },
    blog: { repository: "", branch: "master", lang: "zh" },
    wechat: { appId: "" },
  };
  try {
    await writeFile(file, JSON.stringify(template, null, 2) + "\n", {
      mode: 0o600,
      flag: "wx",
    });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
  return file;
}

export async function configuration(root: string) {
  const config: Config = {};
  let invalid = false;
  try {
    const source = JSON.parse(
      (await regularFile(join(root, "channels.json"), 65536)).toString(),
    );
    for (const key of Object.keys(schemas) as Channel[]) {
      const value = schemas[key].safeParse(source[key]);
      if (value.success) Object.assign(config, { [key]: value.data });
      else if (
        source[key] &&
        (key === "blog"
          ? source.blog.repository
          : Object.values(source[key]).some(Boolean))
      )
        invalid = true;
    }
  } catch (e) {
    invalid = (e as NodeJS.ErrnoException).code !== "ENOENT";
  }
  const destinations: PublishState["destinations"] = {};
  if (config.substack) destinations.substack = config.substack.domain;
  if (config.blog)
    destinations.blog =
      config.blog.repository +
      " @ " +
      config.blog.branch +
      " / " +
      (config.blog.lang === "en" ? "_en_posts" : "_posts");
  if (config.wechat) destinations.wechat = config.wechat.appId;
  return { config, destinations, invalid };
}
