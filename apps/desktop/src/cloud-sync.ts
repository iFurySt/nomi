import type {
  NetworkReply,
  SyncService,
  SyncMenu,
  SyncRequest,
} from "./sync-bridge";
import {
  app,
  BrowserWindow,
  ipcMain,
  powerMonitor,
  safeStorage,
  session,
  shell,
} from "electron";
import { hostname } from "node:os";
import { join } from "node:path";
import type { DesktopDocuments } from "./document-client";
import type { SyncAction } from "../../../packages/core/src/sync/settings";

type Invoke = (method: string, params?: unknown) => Promise<unknown>;

export function registerCloudSync(
  store: DesktopDocuments,
  expected: string,
  flush: (window: BrowserWindow) => Promise<boolean>,
  firstDocumentRead: Promise<void> = Promise.resolve(),
  version = app.getVersion(),
) {
  const trusted = (
    event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent,
  ) => {
    const url = event.senderFrame?.url.split("#")[0];
    return (
      event.senderFrame === event.sender.mainFrame &&
      (url === expected ||
        (expected.startsWith("http:") && url === expected + "/"))
    );
  };

  // The first renderer can request status before its document session exists.
  // Install IPC now, but keep the worker behind the normal startup sequence.
  let invoke: Invoke;
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  const network = session.fromPartition("nomi-cloud-sync");
  async function service(input: SyncService) {
    switch (input.type) {
      case "readReady":
        return firstDocumentRead;
      case "flush": {
        const windows = BrowserWindow.getAllWindows().filter((window) => {
          const page = window.webContents.getURL().split("#")[0];
          return (
            page === expected ||
            (expected.startsWith("http:") && page === expected + "/")
          );
        });
        if (
          !windows.length ||
          !(await Promise.all(windows.map(flush))).every(Boolean)
        )
          throw Error("请先保存当前文稿，再继续同步。");

        return;
      }
      case "open":
        return shell.openExternal(input.url);
      case "encrypt": {
        if (
          !safeStorage.isEncryptionAvailable() ||
          (process.platform === "linux" &&
            safeStorage.getSelectedStorageBackend() === "basic_text")
        )
          throw Error("系统安全存储暂不可用，未保存登录信息。");

        return safeStorage.encryptString(input.text);
      }
      case "decrypt":
        return safeStorage.decryptString(Buffer.from(input.bytes));
      case "ready":
        await invoke("sync-ready", { revision: input.revision });
        return;
      case "apply": {
        await invoke("sync-apply", input.params);
        return;
      }
      case "request": {
        const response = await network.fetch(input.url, input.init);
        const headers: [string, string][] = [];
        response.headers.forEach((value, key) => headers.push([key, value]));
        return {
          status: response.status,
          headers,
          body: response.body,
        } satisfies NetworkReply;
      }
    }
  }
  store.handleServices(async ({ service: input, port }) => {
    try {
      const value = await service(input);
      const stream =
        value && typeof value === "object" && "body" in value && value.body;
      port.postMessage(
        { value },
        stream ? [stream as import("node:stream/web").ReadableStream] : [],
      );
    } catch (e) {
      port.postMessage({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      port.close();
    }
  });
  let status: SyncMenu | undefined;
  const action = async (method: SyncAction, params?: unknown) => {
    const result = await store.sync({ type: "action", method, params });
    if (!result) throw Error("同步服务尚未准备好。");
    status = result.menu;
    return result.value;
  };
  function notify(input: SyncRequest) {
    void store.sync(input).catch(() => {
      status = undefined;
    });
  }
  const client = {
    get status() {
      return status;
    },
    logout: () => action("logout"),
    online: (value: boolean) => notify({ type: "online", value }),
    focus: (value: boolean) => notify({ type: "focus", value }),
    activity: () => notify({ type: "activity" }),
    wake: () => notify({ type: "wake" }),
    stop: () => notify({ type: "stop" }),
    dispose: () => store.sync({ type: "dispose" }),
  };
  let host: typeof client | undefined;
  let startupError: string | undefined;
  ipcMain.handle(
    "nomi:sync",
    async (event, method: SyncAction, params: unknown) => {
      if (!trusted(event)) throw Error("Sync access denied.");
      await ready;
      if (!host) {
        if (method === "status")
          return {
            enabled: false,
            phase: "off",
            conflicts: 0,
            error: startupError,
          };
        throw Error(startupError);
      }
      if (
        [
          "bind",
          "sync",
          "resolve",
          "undoReview",
          "restore",
          "shareCreate",
        ].includes(method)
      ) {
        const window = BrowserWindow.fromWebContents(event.sender);
        if (!window || !(await flush(window)))
          throw Error("请先保存当前文稿。");
      }
      return action(method, params);
    },
  );
  ipcMain.on("nomi:sync-activity", (event) => {
    if (trusted(event)) host?.activity();
  });
  app.on("browser-window-focus", () => host?.focus(true));
  app.on("browser-window-blur", () => host?.focus(false));
  powerMonitor.on("resume", () => host?.wake());
  app.once("will-quit", () => host?.stop());
  ipcMain.on("nomi:sync-online", (event, online) => {
    if (trusted(event) && typeof online === "boolean") host?.online(online);
  });
  return async function start(call: Invoke) {
    invoke = call;
    try {
      await store.sync({
        type: "open",
        folder: join(app.getPath("userData"), "cloud-sync"),
        deviceName: `${hostname()} · ${app.getName()}`,
        name: app.getName(),
        version,
      });
      await action("status");
      host = client;
    } catch {
      startupError = "同步配置无法读取；本地文稿仍可正常使用。";
    } finally {
      release();
    }
    return host;
  };
}

export type CloudSyncClient = Awaited<
  ReturnType<ReturnType<typeof registerCloudSync>>
>;
