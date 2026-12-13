import {
  app,
  BaseWindow,
  BrowserWindow,
  clipboard,
  globalShortcut,
  screen,
  shell,
  systemPreferences,
  WebContentsView,
} from "electron";
import { createRequire } from "node:module";
import { join } from "node:path";
import {
  type TranslationOptions,
  translationLimit,
  type TranslationSelection,
} from "../../../packages/core/src/translation";
import type { ChatGPTHost } from "../../../packages/host/src/chatgpt";
import { usesChinese } from "./app-language";
import { configureWindowInput } from "./window-policy";

const accelerator = "Alt+D";

function nativeTranslation() {
  return createRequire(__filename)(join(__dirname, "selection.node")) as {
    selectedText(limit: number): Promise<string | null>;
    detect(text: string): Promise<string | null>;
  };
}

async function currentSelection(): Promise<TranslationSelection | undefined> {
  const language = usesChinese() ? "zh-Hans" : "en";
  const focused = BrowserWindow.getFocusedWindow();
  let text: string | null;
  if (focused) {
    text = await focused.webContents.executeJavaScript(`(() => {
      const field = document.activeElement;
      if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
        if (field.type === "password" || field.selectionStart === null) return "";
        return field.value.slice(field.selectionStart, field.selectionEnd);
      }
      return window.getSelection()?.toString() || "";
    })()`);
  } else {
    // Ask as the signed app, before a panel can take focus. macOS handles
    // enrollment asynchronously and may suppress an earlier denied prompt.
    if (!systemPreferences.isTrustedAccessibilityClient(true)) {
      await shell
        .openExternal(
          "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
        )
        .catch(() => console.warn("Could not open Accessibility settings."));
      return;
    }
    text = await nativeTranslation().selectedText(translationLimit);
  }
  if (text === null || text.length > translationLimit)
    return { text: "", tooLong: true, language };
  return { text: text.trim(), language };
}

// A BaseWindow keeps the panel out of BrowserWindow's document, sync, and MCP
// lifecycles. Its dedicated preload cannot read the selection of another app.
export function translationPanel(
  rendererURL: string,
  host: Pick<ChatGPTHost, "translate">,
  settings: (page: "translate" | "chatgpt") => Promise<void>,
) {
  let panel: BaseWindow | undefined;
  let pending = Promise.resolve();
  let opening = false;
  let stopped = false;
  let pinned = false;
  // Preload only the sandbox and its static assets. The selection promise
  // stays unresolved until the shortcut fires. Each view is used just once.
  function prepare() {
    const view = new WebContentsView({
      webPreferences: {
        preload: join(__dirname, "translation.cjs"),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        devTools: false,
        spellcheck: false,
        backgroundThrottling: false,
      },
    });
    view.setBackgroundColor("#00000000");
    const contents = view.webContents;
    const url = new URL(rendererURL);
    url.search = "?translation";
    const trusted = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) =>
      !contents.isDestroyed() &&
      e.senderFrame === contents.mainFrame &&
      e.senderFrame.url === url.href;
    configureWindowInput(contents);
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    contents.on("will-navigate", (event) => event.preventDefault());
    let present!: (selection: TranslationSelection) => void;
    const selection = new Promise<TranslationSelection>((resolve) => {
      present = resolve;
    });
    contents.ipc.handle("translation:selection", (event) =>
      trusted(event) ? selection : undefined,
    );
    const ready = contents.loadURL(url.href);
    void ready.catch(() => {
      if (!contents.isDestroyed()) contents.close();
    });
    return { view, ready, present, trusted };
  }
  let prepared: ReturnType<typeof prepare> | undefined;
  function warm() {
    if (stopped || (prepared && !prepared.view.webContents.isDestroyed()))
      return;
    prepared = prepare();
  }
  setImmediate(warm);
  app.once("will-quit", () => {
    stopped = true;
    const contents = prepared?.view.webContents;
    if (contents && !contents.isDestroyed()) contents.close();
  });
  return async function open(selection = currentSelection) {
    if (opening || panel?.isFocused()) return;
    opening = true;
    try {
      const initial = await selection();
      if (!initial || stopped) return;
      const previous = panel?.getBounds();
      const keepPin = pinned;
      panel?.close();
      pinned = keepPin;
      warm();
      if (!prepared) return;
      const area = screen.getDisplayNearestPoint(
        previous ?? screen.getCursorScreenPoint(),
      ).workArea;
      const width = Math.min(332, area.width - 24);
      const x = previous?.x ?? area.x + Math.round((area.width - width) / 2);
      const top = previous?.y ?? area.y + Math.round(area.height * 0.28);
      const win = new BaseWindow({
        type: "panel",
        width,
        height: 88,
        x,
        y: top,
        frame: false,
        transparent: true,
        show: false,
        alwaysOnTop: true,
        resizable: false,
        fullscreenable: false,
        minimizable: false,
        maximizable: false,
        skipTaskbar: true,
      });
      panel = win;
      win.setVisibleOnAllWorkspaces(true, {
        visibleOnFullScreen: true,
        skipTransformProcessType: true,
      });
      const { view, ready, present, trusted } = prepared;
      prepared = undefined;
      win.setContentView(view);
      const contents = view.webContents;
      contents.on("render-process-gone", () => win.close());
      let controller: AbortController | undefined;
      let translated = "";
      function cancel() {
        controller?.abort();
        translated = "";
      }
      win.on("blur", () => {
        if (!pinned) win.close();
      });
      win.once("closed", () => {
        cancel();
        if (panel === win) {
          panel = undefined;
          pinned = false;
        }
        if (!contents.isDestroyed()) contents.close();
        setImmediate(warm);
      });
      const ipc = contents.ipc;
      ipc.on("translation:resize", (event, size) => {
        if (!trusted(event) || !Number.isFinite(size)) return;
        const position = win.getBounds();
        const display = screen.getDisplayMatching(position).workArea;
        const height = Math.max(
          84,
          Math.min(560, Math.ceil(size), display.height - 24),
        );
        win.setBounds({
          x: position.x,
          y: Math.min(position.y, display.y + display.height - height - 12),
          width,
          height,
        });
        if (!win.isVisible()) {
          win.show();
          contents.focus();
        }
      });
      ipc.on("translation:close", (event) => {
        if (trusted(event)) win.close();
      });
      ipc.on("translation:pin", (event, value) => {
        if (trusted(event) && typeof value === "boolean") pinned = value;
      });
      ipc.on("translation:settings", (event, page) => {
        if (!trusted(event) || (page !== "translate" && page !== "chatgpt"))
          return;
        if (!pinned) win.close();
        void settings(page).catch(() =>
          console.warn("Could not open settings."),
        );
      });
      ipc.handle("translation:detect", (event, text) => {
        if (
          !trusted(event) ||
          typeof text !== "string" ||
          !text ||
          text.length > translationLimit
        )
          return null;
        return nativeTranslation().detect(text);
      });
      ipc.handle("translation:copy", (event, source) => {
        const value = source === undefined ? translated : source;
        if (
          !trusted(event) ||
          typeof value !== "string" ||
          !value ||
          (source !== undefined && value.length > translationLimit)
        )
          return false;
        clipboard.writeText(value);
        return true;
      });
      ipc.on("translation:cancel", (event) => {
        if (trusted(event)) cancel();
      });
      ipc.on(
        "translation:run",
        (event, id, text, options: TranslationOptions) => {
          if (
            !trusted(event) ||
            !Number.isSafeInteger(id) ||
            typeof text !== "string" ||
            !text.trim() ||
            text.length > translationLimit
          )
            return;
          cancel();
          controller = new AbortController();
          const { signal } = controller;
          // Wait for a cancelled stream to release the shared ChatGPT slot.
          pending = pending.then(async () => {
            if (signal.aborted) return;
            try {
              await host.translate(text, options, signal, (result) => {
                if (signal.aborted) return;
                if (result.type === "done") translated = result.text;
                contents.send("translation:result", id, result);
              });
            } catch {
              if (!signal.aborted)
                contents.send("translation:result", id, { type: "failed" });
            }
          });
        },
      );
      await ready;
      present({ ...initial, pinned });
      return contents;
    } catch {
      panel?.close();
      console.warn("Could not open translation panel.");
    } finally {
      opening = false;
    }
  };
}

export function registerTranslation(
  rendererURL: string,
  host: ChatGPTHost,
  settings: (page: "translate" | "chatgpt") => Promise<void>,
) {
  const open = translationPanel(rendererURL, host, settings);
  const register = () =>
    globalShortcut.isRegistered(accelerator) ||
    globalShortcut.register(accelerator, () => void open());
  // Keyboard events delivered directly to the workbench (including assistive
  // input) may bypass the system hotkey. Both paths share the same panel.
  app.on("browser-window-created", (_, window) => {
    window.webContents.on("before-input-event", (event, input) => {
      if (
        input.type !== "keyDown" ||
        input.code !== "KeyD" ||
        !input.alt ||
        input.control ||
        input.meta ||
        input.shift ||
        input.isComposing
      )
        return;
      event.preventDefault();
      if (!input.isAutoRepeat) void open();
    });
  });
  register();
  app.on("activate", register);
  app.on("browser-window-focus", register);
  app.once("will-quit", () => globalShortcut.unregister(accelerator));
}
