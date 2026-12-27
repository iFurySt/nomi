import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { get } from "node:https";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

const excluded = new BlockList();
for (const cidr of [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.88.99.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/3",
]) {
  const [ip, bits] = cidr.split("/");
  excluded.addSubnet(ip, Number(bits));
}
// Some desktop network tools return a synthetic benchmark address for all
// public hosts. Limit this exception to fixed services, with HTTPS hostname
// verification and all redirect checks still in effect.
const providers = new Set([
  "example.com",
  "www.w3.org",
  "api.github.com",
  "github.com",
  "gist.github.com",
  "www.youtube.com",
  "youtu.be",
  "i.ytimg.com",
  "www.bilibili.com",
  "www.google.com",
  "maps.google.com",
  "maps.apple.com",
  "uri.amap.com",
  "www.figma.com",
  "docs.google.com",
  "x.com",
  "weibo.com",
]);
export function previewAddress(host: string, address: string) {
  return (
    publicIPv4(address) ||
    (providers.has(host) &&
      isIP(address) === 4 &&
      /^198\.1[89]\./.test(address))
  );
}
export function publicIPv4(address: string) {
  return isIP(address) === 4 && !excluded.check(address);
}

// No browser session, auth headers, proxy, cookies or automatic redirects. Pin
// the validated address for this request while preserving host and TLS SNI.
export async function previewRequest(
  raw: string,
  signal = AbortSignal.timeout(18000),
  hops = 0,
): Promise<{ bytes: Buffer; mime: string; url: string }> {
  if (typeof raw !== "string" || raw.length > 4096 || hops > 3) throw Error();
  const url = new URL(raw);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    isIP(url.hostname) ||
    url.hostname.startsWith("[") ||
    !url.hostname.includes(".") ||
    /\.(local|localhost|internal)\.?$/i.test(url.hostname)
  )
    throw Error();
  const addresses = await lookup(url.hostname, { family: 4, all: true });
  if (
    !addresses.length ||
    addresses.some((a) => !previewAddress(url.hostname, a.address))
  )
    throw Error();
  return new Promise((resolve, reject) => {
    const request = get(
      url,
      {
        signal,
        agent: false,
        family: 4,
        lookup: (_name, _options, cb) => cb(null, addresses[0].address, 4),
        headers: {
          "User-Agent": "Nomi-Link-Preview",
          "Accept-Encoding": "identity",
        },
      },
      (response) => {
        response.on("error", reject);
        const status = response.statusCode ?? 0;
        if (status >= 300 && status < 400 && response.headers.location) {
          try {
            resolve(
              previewRequest(
                new URL(response.headers.location, url).href,
                signal,
                hops + 1,
              ),
            );
          } catch {
            reject(Error());
          }
          response.destroy();
          return;
        }
        const mime = (response.headers["content-type"] ?? "")
          .split(";")[0]
          .trim()
          .toLowerCase();
        const limit =
          mime === "application/pdf"
            ? 20 * 1024 * 1024
            : /^image\/(jpeg|png|gif|webp)$/.test(mime)
              ? 6 * 1024 * 1024
              : 1024 * 1024;
        if (
          status !== 200 ||
          ![
            "text/html",
            "application/json",
            "application/pdf",
            "image/jpeg",
            "image/png",
            "image/webp",
            "image/gif",
          ].includes(mime) ||
          Number(response.headers["content-length"]) > limit
        ) {
          reject(Error());
          response.destroy();
          return;
        }
        let length = 0;
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => {
          length += chunk.length;
          if (length > limit) {
            reject(Error());
            response.destroy();
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () =>
          resolve({ bytes: Buffer.concat(chunks), mime, url: url.href }),
        );
      },
    );
    request.on("error", reject);
  });
}
export function archiveList(buffer: ArrayBuffer): Promise<string[]> {
  if (
    process.platform !== "darwin" ||
    !(buffer instanceof ArrayBuffer) ||
    buffer.byteLength > 20 * 1024 * 1024 ||
    Buffer.from(buffer).subarray(0, 6).toString("hex") !== "377abcaf271c"
  )
    throw Error();
  return list7z(buffer);
}
async function list7z(buffer: ArrayBuffer) {
  // libarchive needs random access for compressed 7z headers.
  const folder = await mkdtemp(join(tmpdir(), "nomi-archive-"));
  try {
    const file = join(folder, "archive.7z");
    await writeFile(file, new Uint8Array(buffer), { mode: 0o600, flag: "wx" });
    const { stdout } = await promisify(execFile)(
      "/usr/bin/tar",
      ["-tf", file],
      { timeout: 5000, maxBuffer: 256 * 1024, env: { LANG: "en_US.UTF-8" } },
    );
    return stdout.trimEnd().split("\n").filter(Boolean).slice(0, 101);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
