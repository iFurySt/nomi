import { useSyncExternalStore } from "react";
import {
  defaultShortcuts,
  shortcutCommands,
  shortcutFromInput,
  validBindings,
  type ShortcutBindings,
  type ShortcutInput,
  type ShortcutState,
} from "@nomi/core";

export const macKeys =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform);
export const defaults = defaultShortcuts(macKeys);
const storageKey = "nomi.shortcuts.v1";
const listeners = new Set<() => void>();
const initial = { ...defaults };
if (typeof window !== "undefined") {
  if (!window.nomiDesktop?.supportsTranslation) initial.translate = null;
  if (!window.nomiDesktop) initial["open-package"] = null;
}
let state: ShortcutState = { bindings: initial, unavailable: false };
function publish(next: ShortcutState) {
  state = next;
  for (const listener of listeners) listener();
}
async function read() {
  if (window.nomiDesktop?.shortcuts) {
    try {
      const next = await window.nomiDesktop.shortcuts();
      if (next !== "unavailable") publish(next);
    } catch {
      /* A limited desktop preview may not have a main process handler. */
    }
    return;
  }
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem(storageKey) || "null",
    );
    publish({
      bindings: validBindings(saved, macKeys) ? saved : initial,
      unavailable: false,
    });
  } catch {
    /* Keep defaults if browser storage is disabled. */
  }
}
export function watchShortcuts() {
  void read();
  if (window.nomiDesktop?.onShortcutsChanged)
    return window.nomiDesktop.onShortcutsChanged(read);
  const storage = (e: StorageEvent) => {
    if (!e.key || e.key === storageKey) void read();
  };
  window.addEventListener("storage", storage);
  return () => window.removeEventListener("storage", storage);
}
export async function saveShortcuts(bindings: ShortcutBindings) {
  if (!validBindings(bindings, macKeys)) throw Error("Invalid shortcut");
  if (window.nomiDesktop?.shortcuts) {
    const next = await window.nomiDesktop.shortcuts(bindings);
    if (next === "unavailable") return false;
    publish(next);
  } else {
    localStorage.setItem(storageKey, JSON.stringify(bindings));
    publish({ bindings, unavailable: false });
  }
  return true;
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function useShortcuts() {
  return useSyncExternalStore(subscribe, () => state);
}
export function visibleShortcuts() {
  return shortcutCommands.filter(({ action }) =>
    action === "translate"
      ? window.nomiDesktop?.supportsTranslation
      : action !== "open-package" || !!window.nomiDesktop,
  );
}

export function workspaceShortcut(
  event: ShortcutInput,
  bindings: ShortcutBindings,
) {
  const key = shortcutFromInput(event);
  if (!key) return;
  const match = shortcutCommands.find(({ action }) => bindings[action] === key);
  if (match)
    return match.action === "translate" || match.action === "open-package"
      ? undefined
      : match.action;
  // Preserve the workbench's secondary Control bindings for unchanged Mac defaults.
  if (macKeys && /^Control\+.$/.test(key)) {
    const alias = key.replace("Control+", "Command+");
    return shortcutCommands.find(
      ({ action }) =>
        action !== "open-package" &&
        bindings[action] === alias &&
        defaults[action] === alias,
    )?.action;
  }
}
const names: Record<string, string> = {
  Control: "⌃",
  Alt: "⌥",
  Shift: "⇧",
  Command: "⌘",
  Space: "␣",
};
export function formatShortcut(key: string | null, mac = macKeys) {
  if (!key) return "";
  return mac
    ? key
        .split("+")
        .map((part) => names[part] ?? part)
        .join("")
    : key.replace("Control+", "Ctrl+");
}
export function shortcutAria(key: string | null) {
  return key?.replace("Command+", "Meta+") ?? undefined;
}
