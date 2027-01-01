import { readingFile } from "./reading-export";
import { app, BrowserWindow, ipcMain, clipboard } from "electron";
import { isHeifMime } from "../../../packages/core/src/canvas/raster";
import { heicPreview } from "./heic-preview";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  AutomationService,
  type AutomationSnapshot,
} from "../../../packages/host/src/automation-service";
import { startAutomationServer } from "../../../packages/host/src/automation-server";
import {
  atomicFile,
  regularFile,
} from "../../../packages/host/src/document-files";
import type { DesktopDocuments } from "./document-client";
import type { DocumentAssetBytes } from "../../../packages/core/src/document-storage";
import { readOnlyTools } from "../../../packages/core/src/automation/contract";
import {
  installLauncher,
  type CliName,
} from "../../../packages/host/src/cli-launcher";
export async function registerAutomation(
  store: DesktopDocuments,
  expectedURL: string,
  launcher?: { home: string; command: CliName },
) {
  const entry = join(__dirname, "mcp.mjs");
  const install = () =>
    launcher
      ? installLauncher(
          launcher.home,
          launcher.command,
          process.execPath,
          entry,
        )
      : undefined;
  let cli = await install();
  const folder = join(app.getPath("userData"), "mcp"),
    config = join(app.getPath("userData"), "mcp-settings.json"),
    connectionFile = join(folder, "connection.json");
  let listener: Awaited<ReturnType<typeof startAutomationServer>> | undefined;
  const pending = new Map<
    string,
    {
      window: BrowserWindow;
      resolve: (v: any) => void;
      reject: (e: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const trusted = (w: BrowserWindow) => {
    const url = w.webContents.mainFrame.url.split("#")[0];
    return (
      url === expectedURL ||
      (expectedURL.startsWith("http:") && url === expectedURL + "/")
    );
  };
  let closing = false;
  const invoke = (method: string, params?: unknown): Promise<any> => {
    if (closing) return Promise.reject(Error("Nomi is quitting"));
    const windows = BrowserWindow.getAllWindows().filter(
      (w) => !w.isDestroyed() && trusted(w),
    );
    if (windows.length !== 1)
      return Promise.reject(
        Error("SESSION_UNAVAILABLE: Open one Nomi workspace window first."),
      );
    const window = windows[0],
      id = randomUUID();
    return new Promise((resolve, reject) => {
      // A first sync can create thousands of durable note packages before the renderer replies.
      const timer = setTimeout(
        () => {
          pending.delete(id);
          reject(
            Error(
              "SESSION_TIMEOUT: Inspect the change before retrying with the same requestId.",
            ),
          );
        },
        method === "sync-apply" ? 10 * 60_000 : 45_000,
      );
      pending.set(id, { window, resolve, reject, timer });
      window.webContents.send("nomi:automation-request", {
        id,
        method,
        params,
      });
    });
  };
  ipcMain.on("nomi:automation-result", (event, payload) => {
    const item = pending.get(payload?.id);
    if (
      !item ||
      event.sender !== item.window.webContents ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(item.window)
    )
      return;
    pending.delete(payload.id);
    clearTimeout(item.timer);
    if (payload.ok) item.resolve(payload.value);
    else
      item.reject(
        Error(
          typeof payload.error === "string"
            ? payload.error
            : "Session request failed",
        ),
      );
  });
  let snapshotId: string | undefined;
  const service = new AutomationService({
    journalDirectory: join(folder, "history"),
    libraryPath: async () => (await store.status()).path,
    decodeImage: async (bytes, mime) =>
      isHeifMime(mime)
        ? !!(await heicPreview(Uint8Array.from(bytes).buffer))
        : invoke("decode-image", { bytes, mime }),
    session: {
      readingFile: (doc, noteId, options) =>
        readingFile(doc, noteId, options, async (meta) => {
          const item = await store.asset(
            "local-device",
            doc.id,
            meta.id,
            meta.sha256,
          );
          if (!item) throw Error("Attachment missing");
          return item.bytes;
        }),
      async snapshot(includeSelection = false, surroundingCharacters = 1500) {
        const result = await invoke("snapshot", {
          includeSelection,
          surroundingCharacters,
        });
        snapshotId = result.snapshotId;
        return result as AutomationSnapshot;
      },
      async commit(
        document,
        expectedRevision,
        assets: DocumentAssetBytes[],
        compression,
      ) {
        await invoke("commit", {
          document,
          expectedRevision,
          assets,
          compression,
          snapshotId,
        });
      },
      listTrash: (documentId) => store.trash("local-device", documentId),
      readTrash: (documentId, noteId) =>
        store.trash("local-device", documentId, noteId),
      async encodeImage(meta, operation) {
        return invoke("encode-image", {
          meta,
          operation,
          bytes: await this.asset(meta.id),
        });
      },
      async asset(id) {
        return (
          (await store.asset("local-device", "document.home", id))?.bytes ??
          Promise.reject(Error("Attachment missing"))
        );
      },
      async open(noteId, blockId) {
        const result = await invoke("open", { noteId, blockId });
        const w = BrowserWindow.getAllWindows().find(trusted);
        w?.show();
        w?.focus();
        return result;
      },
    },
  });
  let enabled = process.env.NOMI_MCP === "1",
    readOnly = process.env.NOMI_MCP_READ_ONLY === "1";
  try {
    const settings = JSON.parse((await regularFile(config, 1024)).toString());
    enabled = enabled || settings.enabled === true;
    readOnly = readOnly || settings.readOnly === true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const start = async () => {
    if (closing) return;
    listener = await startAutomationServer(
      connectionFile,
      async (name, args) => {
        if (readOnly && !readOnlyTools.has(name))
          throw Error("READ_ONLY: Local MCP is read-only.");
        const result = await service.call(name, args);
        if (name === "get_context") return { ...(result as object), readOnly };
        return result;
      },
      readOnly,
    );
  };
  if (enabled) await start();
  let changing = false;
  ipcMain.handle("nomi:automation-settings", async (event, method, value) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window)
    )
      throw Error("Access denied");
    const status = () => ({ enabled, readOnly, cli });
    if (method === "status") return status();
    if (method === "copyConfig") {
      cli = await install();
      if (cli?.problem) return status();
      const server = cli
        ? { [cli.command]: { command: cli.command, args: ["mcp"] } }
        : {
            nomi: {
              command: "node",
              args: [entry, "--connection", connectionFile],
            },
          };
      clipboard.writeText(JSON.stringify({ mcpServers: server }, null, 2));
      return status();
    }
    if (
      (method !== "enabled" && method !== "readOnly") ||
      typeof value !== "boolean"
    )
      throw Error("Invalid MCP setting");
    if (changing) throw Error("MCP 设置正在更新，请稍后再试。");
    changing = true;
    const previous = status();
    try {
      if (listener) {
        await listener.close();
        listener = undefined;
      }
      if (method === "enabled") enabled = value;
      else readOnly = value;
      if (enabled) await start();
      await atomicFile(config, JSON.stringify({ enabled, readOnly }));
      return status();
    } catch (error) {
      // Restore the previous runtime state if starting or persisting fails.
      if (listener) {
        await listener.close();
        listener = undefined;
      }
      enabled = previous.enabled;
      readOnly = previous.readOnly;
      if (enabled) {
        try {
          await start();
        } catch {
          enabled = false;
        }
      }
      throw error;
    } finally {
      changing = false;
    }
  });
  const dispose = async () => {
    closing = true;
    const server = listener;
    listener = undefined;
    for (const item of pending.values()) {
      clearTimeout(item.timer);
      item.reject(Error("Nomi is quitting"));
    }
    pending.clear();
    await server?.close();
  };
  app.once("will-quit", () => void dispose().catch(() => {}));
  return { invoke, dispose };
}
