import { contextBridge, ipcRenderer } from "electron";

import { contentLinkURL } from "../../../packages/core/src/app-links";

// The isolated preload forwards only a user activation on rendered document links.
window.addEventListener(
  "click",
  (event) => {
    if (
      !event.isTrusted ||
      event.button !== 0 ||
      !(event.target instanceof Element)
    )
      return;
    const action = event.target.closest(
      ".pv-link a[href], .writing-link-tools a[href], .record-link-form a[href]",
    );
    const link =
      action ??
      event.target.closest(
        ".rich-writing .tiptap a[href], .canvas-markdown a[href], .collection-text a[href], .record-preview a[href], .record-input a[href]",
      );
    const url = contentLinkURL(link?.getAttribute("href"));
    if (!url) return;
    event.preventDefault();
    if (event.shiftKey || (!action && !window.getSelection()?.isCollapsed))
      return;
    // A plain click in a record opens its inline editor.
    if (
      link?.closest(".record-preview, .record-input") &&
      !event.metaKey &&
      !event.ctrlKey
    )
      return;
    ipcRenderer.send("nomi:open-content-link", url);
  },
  true,
);

ipcRenderer.on("nomi:account-changed", () =>
  window.dispatchEvent(new Event("nomi-account-changed")),
);
ipcRenderer.on("nomi:update-changed", () =>
  window.dispatchEvent(new Event("nomi-update-changed")),
);

contextBridge.exposeInMainWorld(
  "nomiDesktop",
  Object.freeze({
    shortcuts: (next?: unknown) => ipcRenderer.invoke("nomi:shortcuts", next),
    recordShortcut: (active: boolean) =>
      ipcRenderer.send("nomi:shortcut-recording", active),
    onShortcutsChanged: (callback: () => void) => {
      const changed = () => callback();
      ipcRenderer.on("nomi:shortcuts-changed", changed);
      return () =>
        ipcRenderer.removeListener("nomi:shortcuts-changed", changed);
    },
    platform: process.platform,
    supportsTranslation: process.platform === "darwin",
    searchWords:
      process.platform === "darwin"
        ? (query: string) => ipcRenderer.invoke("nomi:search-words", query)
        : undefined,
    getSystemLocale: (): Promise<string> =>
      ipcRenderer.invoke("nomi:system-locale"),
    setMenuLanguage: (language: "en" | "zh-Hans") =>
      ipcRenderer.send("nomi:menu-language", language),
    onAutomationRequest: (
      callback: (request: {
        id: string;
        method: string;
        params: unknown;
      }) => void,
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        request: { id: string; method: string; params: unknown },
      ) => callback(request);
      ipcRenderer.on("nomi:automation-request", listener);
      return () =>
        ipcRenderer.removeListener("nomi:automation-request", listener);
    },
    replyAutomation: (result: unknown) =>
      ipcRenderer.send("nomi:automation-result", result),
    requestAutomationSettings: (method: string, value?: boolean) =>
      ipcRenderer.invoke("nomi:automation-settings", method, value),
    exportReading: (request: unknown) =>
      navigator.userActivation.isActive
        ? ipcRenderer.invoke("nomi:export-reading", request)
        : Promise.reject(Error("Activation required")),
    publishArticle: (request: { method?: string }) =>
      request?.method === "status" ||
      request?.method === "receipts" ||
      navigator.userActivation.isActive
        ? ipcRenderer.invoke("nomi:publish-article", request)
        : Promise.reject(Error("Activation required")),
    requestSync: (method: string, params?: unknown) =>
      (method === "shareCreate" || method === "shareRevoke") &&
      !navigator.userActivation.isActive
        ? Promise.reject(Error("Activation required"))
        : ipcRenderer.invoke("nomi:sync", method, params),
    notifySyncActivity: () => ipcRenderer.send("nomi:sync-activity"),
    requestUpdates: (method: string, value?: boolean) =>
      ipcRenderer.invoke("nomi:updates", method, value),
    getRuntimeInfo: () => ipcRenderer.invoke("nomi:runtime-info"),
    requestDocuments: (method: string, params?: unknown) =>
      ipcRenderer.invoke("nomi:documents", method, params),
    requestChatGPT: (method: string, params?: unknown) =>
      ipcRenderer.invoke("nomi:chatgpt", method, params),
    onChatGPTDelta: (
      callback: (event: { requestId: string; text: string }) => void,
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        value: { requestId: string; text: string },
      ) => callback(value);
      ipcRenderer.on("nomi:chatgpt-delta", listener);
      return () => ipcRenderer.removeListener("nomi:chatgpt-delta", listener);
    },
  }),
);

window.addEventListener("online", () =>
  ipcRenderer.send("nomi:sync-online", true),
);
window.addEventListener("offline", () =>
  ipcRenderer.send("nomi:sync-online", false),
);

if (process.isMainFrame) {
  const activated = (channel: string, url: string) =>
    navigator.userActivation.isActive
      ? ipcRenderer.invoke(channel, url)
      : Promise.reject(Error("Activation required"));
  contextBridge.exposeInMainWorld(
    "nomiPreview",
    Object.freeze({
      heic: process.platform === "darwin"
        ? (bytes: ArrayBuffer, mode?: "compress") =>
            ipcRenderer.invoke("nomi:heic-preview", bytes, mode)
        : undefined,
      listArchive: (bytes: ArrayBuffer) =>
        ipcRenderer.invoke("nomi:archive-list", bytes),
      load: (url: string) => activated("nomi:link-preview", url),
      prepareYoutube: (url: string) => activated("nomi:youtube-preconnect", url),
      embed: (url: string) => activated("nomi:provider-embed", url),
    }),
  );
}
