import type { DesktopDiagnostics } from "../../../packages/host/src/desktop-diagnostics";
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
import { CloudSyncHost } from "../../../packages/host/src/cloud-sync";
import type { DocumentStore } from "../../../packages/host/src/document-store";
import type { SyncAction } from "../../../packages/core/src/sync/settings";

export async function registerCloudSync(
  store: DocumentStore,
  expected: string,
  invoke: (method: string, params?: unknown) => Promise<unknown>,
  flush: (window: BrowserWindow) => Promise<boolean>,
  firstDocumentRead: Promise<void>,
  diagnostics?: DesktopDiagnostics,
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
  const read = async () => {
    await firstDocumentRead;
    const doc = await store.load(
      "local-device",
      "document.home",
      undefined,
      true,
    );
    if (!doc) throw Error("文稿尚未准备好。");
    return doc;
  };
  let host: CloudSyncHost | undefined;
  let startupError: string | undefined;
  try {
    const network = session.fromPartition("nomi-cloud-sync");
    host = await CloudSyncHost.open({
      diagnostics,
      request: (url, options) => network.fetch(url, options),
      folder: join(app.getPath("userData"), "cloud-sync"),
      deviceName: `${hostname()} · ${app.getName()}`,
      codec: {
        encrypt(text) {
          if (
            !safeStorage.isEncryptionAvailable() ||
            (process.platform === "linux" &&
              safeStorage.getSelectedStorageBackend() === "basic_text")
          )
            throw Error("系统安全存储暂不可用，未保存登录信息。");
          return safeStorage.encryptString(text);
        },
        decrypt(bytes) {
          return safeStorage.decryptString(bytes);
        },
      },
      library: async () => (await store.status()).path,
      prepareConnection: async () => {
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
      },
      backup: async () => {
        const doc = await read();
        await store.backup({
          profile: "local-device",
          documentId: doc.id,
          document: doc,
          assets: [],
          baseRevision: doc.revision,
        });
      },
      local: {
        read,
        verifiedToken: () =>
          store.verifiedToken("local-device", "document.home"),
        original: (library, asset, incoming) =>
          store.syncOriginal(library, asset, incoming),
        apply: async (before, document, markdown) => {
          await invoke(
            "sync-apply",
            markdown ? { before, markdown } : { before, document },
          );
        },
      },
    });
  } catch {
    startupError = "同步配置无法读取；本地文稿仍可正常使用。";
  }
  ipcMain.handle(
    "nomi:sync",
    async (event, method: SyncAction, params: unknown) => {
      if (!trusted(event)) throw Error("Sync access denied.");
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
      const p = params as Record<string, any> | undefined;
      if (method === "status") return host.status;
      if (
        ["bind", "sync", "resolve", "undoReview", "restore"].includes(method)
      ) {
        const window = BrowserWindow.fromWebContents(event.sender);
        if (!window || !(await flush(window)))
          throw Error("请先保存当前文稿。");
      }
      if (method === "cancelSignIn") return host.cancelSignIn();
      if (method === "signIn") {
        await host.signIn(
          (url) => shell.openExternal(url),
          app.getName() === "Nomi(Dev)" ||
            app.getName().startsWith("Nomi(Dev) "),
        );
        return host.status;
      }
      if (method === "configure") return host.configure(p?.server);
      if (method === "login")
        return host.login(p?.server, p?.email, p?.password);
      if (method === "deleteAccount") {
        if (p?.confirm !== "DELETE" || typeof p.sessionId !== "string")
          throw Error("Confirm account deletion first.");
        return host.deleteAccount(p.sessionId);
      }
      if (method === "logout") return host.logout();
      if (method === "spaces") return host.spaces();
      if (method === "bind")
        return host.bind(p?.mode, p?.space, p?.confirmed === true);
      if (method === "enabled") {
        if (typeof p?.enabled !== "boolean")
          throw Error("Invalid sync setting");
        return host.enabled(p.enabled);
      }
      if (method === "sync") {
        await host.tick(true);
        return host.status;
      }
      if (method === "noteReview" && typeof p?.key === "string")
        return host.noteReview(p.key);
      if (method === "conflict") return host.conflict();
      if (method === "undoReview" && typeof p?.id === "string")
        return host.undoReview(p.id);
      if (method === "resolve") {
        if (p?.target !== undefined) {
          if (
            !p.target ||
            typeof p.target.key !== "string" ||
            !["local", "remote", "both"].includes(p.target.side)
          )
            throw Error("冲突选择无效。");
          return host.resolve({}, undefined, p.reviewId, p.target);
        }
        if (
          !p?.choices ||
          typeof p.choices !== "object" ||
          Array.isArray(p.choices) ||
          Object.values(p.choices).some(
            (v) => v !== "local" && v !== "remote",
          ) ||
          (p.structural &&
            p.structural !== "local" &&
            p.structural !== "remote")
        )
          throw Error("冲突选择无效。");
        return host.resolve(p.choices, p.structural, p.reviewId);
      }
      if (method === "sessions") return host.sessions();
      if (method === "revoke") {
        if (typeof p?.id !== "string" || p.id.length > 100)
          throw Error("设备无效。");
        return host.revoke(p.id);
      }
      if (method === "noteHistory") {
        if (
          typeof p?.id !== "string" ||
          !/^[a-zA-Z][\w.-]{0,95}$/.test(p.id) ||
          !Number.isSafeInteger(p.offset) ||
          p.offset < 0 ||
          (p.offset > 0 && (!Number.isSafeInteger(p.cursor) || p.cursor < 0))
        )
          throw Error("Invalid note history request");
        return host.noteHistory(p.id, p.offset, p.cursor);
      }
      if (method === "historyItems") return host.historyItems();
      if (method === "history" || method === "restore") {
        if (typeof p?.id !== "string" || !/^[a-zA-Z][\w.-]{0,95}$/.test(p.id))
          throw Error("内容块无效。");
        if (method === "history") {
          if (
            p.before !== undefined &&
            (!Number.isSafeInteger(p.before) || p.before < 0)
          )
            throw Error("历史位置无效。");
          return host.history(p.id, p.before);
        }
        if (
          !Number.isSafeInteger(p.version) ||
          p.version < 1 ||
          !Number.isSafeInteger(p.expectedVersion) ||
          p.expectedVersion < 0 ||
          (p.noteId !== undefined && typeof p.noteId !== "string")
        )
          throw Error("恢复版本无效。");
        return host.restore(p.id, p.version, p.expectedVersion, p.noteId);
      }
      throw Error("Unknown sync action");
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
  host?.start();
  return host;
}
