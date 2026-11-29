import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld(
  "nomiDesktop",
  Object.freeze({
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
    requestSync: (method: string, params?: unknown) =>
      ipcRenderer.invoke("nomi:sync", method, params),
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
