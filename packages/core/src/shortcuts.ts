export const shortcutCommands = [
  { action: "translate", group: "Global", label: "Translate selection" },
  { action: "search", group: "General", label: "Search workspace" },
  { action: "settings", group: "General", label: "Settings" },
  { action: "help", group: "General", label: "Keyboard shortcuts" },
  { action: "back", group: "Navigation", label: "Go back" },
  { action: "forward", group: "Navigation", label: "Go forward" },
  { action: "sidebar", group: "Navigation", label: "Toggle sidebar" },
  { action: "new-note", group: "Notes", label: "New note" },
  { action: "open-package", group: "Notes", label: "Open note package…" },
] as const;
export type ShortcutAction = (typeof shortcutCommands)[number]["action"];
export type ShortcutBindings = Record<ShortcutAction, string | null>;
export type ShortcutState = {
  bindings: ShortcutBindings;
  unavailable: boolean;
};
export function defaultShortcuts(mac: boolean): ShortcutBindings {
  const mod = mac ? "Command+" : "Control+";
  return {
    translate: "Alt+D",
    search: mod + "K",
    settings: mod + ",",
    help: mod + "/",
    back: mod + "[",
    forward: mod + "]",
    sidebar: mod + "B",
    "new-note": mod + "N",
    "open-package": mod + "O",
  };
}

const punctuation: Record<string, string> = {
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  BracketLeft: "[",
  BracketRight: "]",
  Semicolon: ";",
  Quote: "'",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
  Space: "Space",
};
export type ShortcutInput = {
  code?: string;
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
};
// Option can change event.key into a symbol or a dead key on macOS.
export function shortcutFromInput(input: ShortcutInput) {
  if (input.isComposing || !(input.metaKey || input.ctrlKey || input.altKey))
    return;
  const code = input.code || "";
  const key = /^(Key[A-Z]|Digit[0-9])$/.test(code)
    ? code.slice(-1)
    : Object.hasOwn(punctuation, code)
      ? punctuation[code]
      : /^F([1-9]|1[0-9]|20)$/.test(code)
        ? code
        : !code && input.key.length === 1
          ? input.key.toUpperCase()
          : undefined;
  if (!key) return;
  return [
    input.ctrlKey && "Control",
    input.altKey && "Alt",
    input.shiftKey && "Shift",
    input.metaKey && "Command",
    key,
  ]
    .filter(Boolean)
    .join("+");
}
export function validShortcut(value: unknown, mac: boolean): value is string {
  if (typeof value !== "string" || value.length > 50) return false;
  const parts = value.split("+");
  const key = parts.pop()!;
  if (
    !/^[A-Z0-9]$|^F([1-9]|1[0-9]|20)$/.test(key) &&
    !Object.values(punctuation).includes(key)
  )
    return false;
  const modifiers = [
    "Control",
    "Alt",
    "Shift",
    ...(mac ? ["Command"] : []),
  ].filter((m) => parts.includes(m));
  if (
    !modifiers.some((m) => m !== "Shift") ||
    [...modifiers, key].join("+") !== value
  )
    return false;
  // Keep native edit, window and app commands available, including reload/zoom
  // combinations intercepted by the desktop window policy.
  const primary = mac ? "Command" : "Control";
  if (
    parts.includes(primary) &&
    !parts.includes("Alt") &&
    ["R", "=", "-", "0"].includes(key)
  )
    return false;
  if (key === "F5" || value === primary + "+Space" || value === "Alt+F4")
    return false;
  if (value === primary + "+" + key && "ACVXZYWQMH".includes(key)) return false;
  return ![
    "Shift+Command+Z",
    "Control+Shift+Z",
    "Alt+Command+H",
    "Alt+Command+I",
    "Control+Command+F",
    "Alt+Shift+Command+V",
    "Control+Shift+I",
  ].includes(value);
}
export function validBindings(
  input: unknown,
  mac: boolean,
): input is ShortcutBindings {
  if (
    !input ||
    typeof input !== "object" ||
    Object.keys(input).length !== shortcutCommands.length
  )
    return false;
  const seen = new Set<string>();
  for (const { action } of shortcutCommands) {
    const value = (input as Record<string, unknown>)[action];
    if (value === null) continue;
    if (!validShortcut(value, mac) || seen.has(value)) return false;
    seen.add(value);
  }
  return true;
}
