import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  type WebContents,
} from "electron";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  defaultShortcuts,
  shortcutFromInput,
  validBindings,
  type ShortcutBindings,
} from "../../../packages/core/src/shortcuts";

const mac = process.platform === "darwin";
const file = () => join(app.getPath("userData"), "shortcuts.json");

export function loadShortcuts() {
  try {
    const saved: unknown = JSON.parse(readFileSync(file(), "utf8"));
    if (validBindings(saved, mac)) return saved;
  } catch {
    /* Missing or invalid device preferences use the built-in keys. */
  }
  const bindings = defaultShortcuts(mac);
  if (!mac) bindings.translate = null;
  return bindings;
}

export function registerShortcuts(
  rendererURL: string,
  initial: ShortcutBindings,
  install: (next: ShortcutBindings) => void,
  translate?: () => void,
  hotkeys: Pick<
    typeof globalShortcut,
    "register" | "unregister"
  > = globalShortcut,
) {
  let bindings = initial;
  let recording: WebContents | undefined;
  let registered: string | null = null;
  const state = () => ({
    bindings,
    unavailable: !!translate && !!bindings.translate && !registered,
  });
  function release() {
    if (registered) hotkeys.unregister(registered);
    registered = null;
  }
  function claim(key: string | null) {
    if (!translate || !key || key === registered) return true;
    try {
      return hotkeys.register(key, translate);
    } catch {
      return false;
    }
  }
  function retry() {
    if (!translate || recording || registered || !bindings.translate) return;
    if (claim(bindings.translate)) {
      registered = bindings.translate;
      for (const win of BrowserWindow.getAllWindows())
        win.webContents.send("nomi:shortcuts-changed");
    }
  }
  function finish(sender: WebContents) {
    if (recording !== sender) return;
    recording = undefined;
    if (!sender.isDestroyed()) sender.setIgnoreMenuShortcuts(false);
    retry();
  }
  function trusted(sender: WebContents, frame: Electron.WebFrameMain | null) {
    return (
      frame &&
      frame === sender.mainFrame &&
      BrowserWindow.fromWebContents(sender) &&
      frame.url.split("#")[0] === new URL(rendererURL).href
    );
  }
  ipcMain.on(
    "nomi:shortcut-recording",
    ({ sender, senderFrame }, active: unknown) => {
      if (!trusted(sender, senderFrame)) return;
      if (active === false) return finish(sender);
      if (
        active !== true ||
        recording ||
        !senderFrame?.url.endsWith("#/settings/shortcuts")
      )
        return;
      recording = sender;
      sender.setIgnoreMenuShortcuts(true);
      release();
    },
  );
  ipcMain.handle("nomi:shortcuts", ({ sender, senderFrame }, next: unknown) => {
    if (!trusted(sender, senderFrame)) throw Error("Invalid shortcut sender");
    if (next === undefined) return state();
    if (
      !senderFrame?.url.endsWith("#/settings/shortcuts") ||
      !validBindings(next, mac)
    )
      throw Error("Invalid shortcut settings");
    const replace = !!translate && next.translate !== bindings.translate;
    if (replace && !claim(next.translate)) return "unavailable";
    try {
      writeFileSync(file() + ".tmp", JSON.stringify(next), { mode: 0o600 });
      renameSync(file() + ".tmp", file());
    } catch (error) {
      if (replace && next.translate) hotkeys.unregister(next.translate);
      throw error;
    }
    if (replace) {
      release();
      registered = next.translate;
    }
    const menuChanged =
      bindings.settings !== next.settings ||
      bindings["open-package"] !== next["open-package"];
    bindings = next;
    if (menuChanged) install(next);
    finish(sender);
    return state();
  });
  app.on("browser-window-created", (_, win) => {
    const contents = win.webContents;
    win.on("blur", () => finish(contents));
    contents.on("did-start-navigation", () => finish(contents));
    contents.on("render-process-gone", () => finish(contents));
    contents.on("destroyed", () => finish(contents));
    // Direct keyboard input can bypass the system hotkey on macOS.
    contents.on("before-input-event", (event, input) => {
      if (
        !translate ||
        recording ||
        input.type !== "keyDown" ||
        !bindings.translate
      )
        return;
      if (
        shortcutFromInput({
          code: input.code,
          key: input.key,
          metaKey: input.meta,
          ctrlKey: input.control,
          altKey: input.alt,
          shiftKey: input.shift,
          isComposing: input.isComposing,
        }) !== bindings.translate
      )
        return;
      event.preventDefault();
      if (!input.isAutoRepeat) translate();
    });
  });
  retry();
  app.on("activate", retry);
  app.on("browser-window-focus", retry);
  app.once("will-quit", release);
}
