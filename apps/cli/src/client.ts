import { request } from "node:http";
import { open, constants } from "node:fs/promises";
import {
  parseTool,
  readOnlyTools,
} from "../../../packages/core/src/automation/contract";

export class DesktopClient {
  constructor(
    private path: string,
    private readOnly = false,
  ) {}
  private async current() {
    try {
      return await connection(this.path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        throw Error(
          "MCP_UNAVAILABLE: Open the corresponding Nomi app and enable Settings → MCP.",
        );
      throw error;
    }
  }
  async restricted(): Promise<boolean> {
    return this.readOnly || (await this.current()).readOnly;
  }
  async call(name: string, args: unknown) {
    const parsed = parseTool(name, args);
    const c = await this.current();
    try {
      const result = await send(c, name, parsed, this.readOnly);
      if (name === "get_context" && this.readOnly) result.readOnly = true;
      return result;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ECONNREFUSED")
        throw Error("MCP_UNAVAILABLE: Reopen Nomi and check Settings → MCP.");
      throw error;
    }
  }
}

async function connection(path: string) {
  const f = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const st = await f.stat();
    if (
      !st.isFile() ||
      st.size > 4096 ||
      (process.platform !== "win32" &&
        ((st.mode & 0o077) !== 0 || st.uid !== process.getuid?.()))
    )
      throw Error("Connection file must be private and owned by this user.");
    const c = JSON.parse(await f.readFile("utf8"));
    if (
      c.version !== 1 ||
      !Number.isInteger(c.port) ||
      c.port < 1 ||
      c.port > 65535 ||
      !/^[a-f0-9]{64}$/.test(c.token)
    )
      throw Error("Invalid connection file.");
    return c;
  } finally {
    await f.close();
  }
}
async function send(
  c: { port: number; token: string; readOnly: boolean },
  name: string,
  args: unknown,
  readOnly: boolean,
) {
  if ((readOnly || c.readOnly) && !readOnlyTools.has(name))
    throw Error("READ_ONLY: This connection permits reading only.");
  return new Promise<any>((resolve, reject) => {
    const body = JSON.stringify({ name, arguments: args });
    const req = request(
      {
        host: "127.0.0.1",
        port: c.port,
        path: "/call",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${c.token}`,
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res) => {
        let size = 0;
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => {
          size += chunk.length;
          if (size > 8 * 1024 * 1024) {
            res.destroy(Error("Response too large"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () => {
          try {
            if (res.statusCode !== 200)
              throw Error(`Nomi connection rejected (${res.statusCode})`);
            const result = JSON.parse(Buffer.concat(chunks).toString());
            if (!result.ok) throw Error(result.error);
            resolve(result.value);
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.setTimeout(60000, () =>
      req.destroy(
        Error(
          "Nomi request timed out. Retry a write only with the SAME requestId and arguments.",
        ),
      ),
    );
    req.on("error", reject);
    req.end(body);
  });
}
