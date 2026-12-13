import { contextBridge, ipcRenderer } from "electron";
import type {
  TranslationCopy,
  TranslationEvent,
  TranslationOptions,
} from "../../../packages/core/src/translation";

contextBridge.exposeInMainWorld("nomiTranslation", {
  selection: () => ipcRenderer.invoke("translation:selection"),
  resize: (height: number) => ipcRenderer.send("translation:resize", height),
  translate: (id: number, text: string, options: TranslationOptions) =>
    ipcRenderer.send("translation:run", id, text, options),
  cancel: () => ipcRenderer.send("translation:cancel"),
  onResult: (receive: (id: number, result: TranslationEvent) => void) => {
    const listener = (
      _: Electron.IpcRendererEvent,
      id: number,
      result: TranslationEvent,
    ) => receive(id, result);
    ipcRenderer.on("translation:result", listener);
    return () => ipcRenderer.removeListener("translation:result", listener);
  },
  copy: (value: TranslationCopy) =>
    ipcRenderer.invoke("translation:copy", value),
  detect: (text: string) => ipcRenderer.invoke("translation:detect", text),
  pin: (value: boolean) => ipcRenderer.send("translation:pin", value),
  settings: (page: "translate" | "chatgpt") =>
    ipcRenderer.send("translation:settings", page),
  close: () => ipcRenderer.send("translation:close"),
});
