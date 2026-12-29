import {
  app,
  BaseWindow,
  WebContentsView,
  BrowserWindow,
  ipcMain,
  session,
  type IpcMainInvokeEvent,
  type WebContents,
} from "electron";
import { heicPreview } from "./heic-preview";
import { randomUUID } from "node:crypto";
import { archiveList, previewRequest } from "./previewNetwork";
import { linkProvider } from "../../../packages/core/src/preview";

function previewPartition(partition: string, cache = false) {
  const isolated = session.fromPartition(partition, { cache });
  isolated.on("will-download", (event) => event.preventDefault());
  return { partition, session: isolated };
}

function restrictSession(isolated: Electron.Session, target: string, youtube = false) {
  // Chromium still requires a user gesture. Never grant automatic-fullscreen.
  function allow(
    permission: string,
    frame: { isMainFrame: boolean; requestingUrl?: string },
  ) {
    return (
      youtube &&
      permission === "fullscreen" &&
      frame.isMainFrame &&
      frame.requestingUrl === target
    );
  }
  isolated.setPermissionCheckHandler((_, permission, _origin, details) =>
    allow(permission, details),
  );
  isolated.setPermissionRequestHandler((_, permission, done, details) =>
    done(allow(permission, details)),
  );
  isolated.webRequest.onBeforeRequest(
    { urls: ["<all_urls>"] },
    (details, cb) => {
      const remote = details.url.startsWith("https://");
      cb({
        cancel:
          details.resourceType === "mainFrame"
            ? details.url !== target
            : !remote && !/^(blob|data):/.test(details.url),
      });
    },
  );
}

function restrictProvider(contents: WebContents) {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event) => event.preventDefault());
  contents.on("will-redirect", (event) => event.preventDefault());
}

const pending = new Map<string, { host: WebContents; src: string }>();

// Keep one in-memory connection pool per window. Never share live guests or
// reuse a partition until its cookies and site storage have been cleared.
const youtubePools = new WeakMap<
  WebContents,
  ReturnType<typeof previewPartition> & { busy: boolean }
>();

function youtubePool(host: WebContents) {
  const existing = youtubePools.get(host);
  if (existing) return existing;
  const pool = {
    ...previewPartition("youtube-" + randomUUID(), true),
    busy: false,
  };
  youtubePools.set(host, pool);
  host.once("destroyed", () => {
    void pool.session.closeAllConnections();
    void pool.session.clearCache();
  });
  return pool;
}

// Only the originating window may attach the exact player issued for a click.
export function configurePlayerHost(host: WebContents) {
  const permittedSessions = new WeakSet<Electron.Session>();
  host.on("will-attach-webview", (event, prefs, params) => {
    const { partition, src } = params;
    const permit = pending.get(partition);
    if (
      !permit ||
      permit.host !== host ||
      permit.src !== src ||
      params.preload ||
      params.webpreferences ||
      params.allowpopups ||
      params.nodeintegration ||
      params.disablewebsecurity ||
      params.plugins
    ) {
      event.preventDefault();
      return;
    }
    pending.delete(partition);
    const youtube = new URL(src).hostname === "www.youtube-nocookie.com";
    // The one-time ticket is independent of the internal network partition.
    const pool = youtube ? youtubePool(host) : undefined;
    const selected = pool && !pool.busy ? pool : previewPartition(partition);
    if (pool === selected) pool.busy = true;
    restrictSession(selected.session, src, youtube);
    permittedSessions.add(selected.session);
    delete prefs.preload;
    Object.assign(prefs, {
      partition: selected.partition,
      session: selected.session,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      nodeIntegrationInWorker: false,
      contextIsolation: true,
      webSecurity: true,
      webviewTag: false,
      autoplayPolicy: youtube
        ? "no-user-gesture-required"
        : "document-user-activation-required",
    });
    if (youtube) {
      params.httpreferrer =
        app.isPackaged && !app.getName().includes("Dev")
          ? "https://com.ifuryst.nomi/"
          : "https://com.ifuryst.nomi.dev/";
    }
  });
  host.on("did-attach-webview", (_, guest) => {
    const isolated = guest.session;
    if (!permittedSessions.delete(isolated)) {
      guest.close();
      return;
    }
    restrictProvider(guest);
    guest.once("destroyed", async () => {
      const pool = youtubePools.get(host);
      try {
        await isolated.clearStorageData();
        if (pool?.session === isolated) pool.busy = false;
      } catch {
        // Leave the slot unavailable rather than reuse uncleared storage.
      }
    });
  });
}

export function registerPreviews(expected: string) {
  function owner(e: IpcMainInvokeEvent) {
    const frame = e.senderFrame;
    const url = frame?.url.split("#")[0];
    const win = BrowserWindow.fromWebContents(e.sender);
    if (
      !win ||
      frame !== e.sender.mainFrame ||
      !(
        url === expected ||
        (expected.startsWith("http:") && url === expected + "/")
      )
    )
      throw Error();
    return win;
  }
  if (process.platform === "darwin") {
    ipcMain.handle("nomi:heic-preview", (e, bytes, mode) => {
      owner(e);
      return heicPreview(bytes, mode === "compress");
    });
  }
  ipcMain.handle("nomi:archive-list", async (e, bytes) => {
    owner(e);
    try {
      return await archiveList(bytes);
    } catch {
      return [];
    }
  });
  ipcMain.handle("nomi:link-preview", async (e, raw) => {
    owner(e);
    try {
      return await previewRequest(raw);
    } catch {
      throw Error("Preview unavailable");
    }
  });
  ipcMain.handle("nomi:youtube-preconnect", (e, raw) => {
    owner(e);
    if (typeof raw !== "string" || raw.length > 4096) return;
    if (!linkProvider.resolve(raw)?.poster) return;
    const pool = youtubePool(e.sender);
    if (pool.busy) return;
    pool.session.preconnect({
      url: "https://www.youtube-nocookie.com",
      numSockets: 1,
    });
  });
  ipcMain.handle("nomi:provider-embed", async (e, raw) => {
    const parent = owner(e);
    if (typeof raw !== "string" || raw.length > 4096) return false;
    const info = linkProvider.resolve(raw);
    if (!info?.embed) return false;
    const target = info.embed;
    if (!target.startsWith("https://")) return false;
    if (info.kind === "video" || info.kind === "audio") {
      const url = new URL(target);
      if (info.site === "YouTube") {
        url.searchParams.set("autoplay", "1");
        url.searchParams.set("playsinline", "1");
      }
      const partition = "player-" + randomUUID();
      const src = url.href;
      pending.set(partition, { host: e.sender, src });
      setTimeout(() => pending.delete(partition), 10000).unref();
      return { partition, src };
    }
    const { session: isolated } = previewPartition("preview-" + randomUUID());
    restrictSession(isolated, target);
    // Like the translation panel, a BaseWindow is excluded from the document
    // flush, activation, sync and automation loops.
    const win = new BaseWindow({
      parent,
      width: 840,
      height: 610,
      title: new URL(target).hostname,
      show: false,
    });
    const view = new WebContentsView({
      webPreferences: {
        session: isolated,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        autoplayPolicy: "document-user-activation-required",
      },
    });
    win.contentView.addChildView(view);
    function layout() {
      const { width, height } = win.getContentBounds();
      view.setBounds({ x: 0, y: 0, width, height });
    }
    layout();
    win.on("resize", layout);
    restrictProvider(view.webContents);
    win.once("closed", () => {
      if (!view.webContents.isDestroyed()) view.webContents.close();
      void isolated.clearStorageData();
    });
    try {
      await view.webContents.loadURL(target);
      if (win.isDestroyed() || parent.isDestroyed()) return false;
      win.show();
      return true;
    } catch {
      if (!win.isDestroyed()) win.destroy();
      return false;
    }
  });
}
