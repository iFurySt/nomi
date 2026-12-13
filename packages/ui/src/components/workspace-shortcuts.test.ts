import { defaultShortcuts } from "@nomi/core";
import { describe, expect, it } from "vitest";
import {
  formatShortcut,
  shortcutAria,
  workspaceShortcut,
} from "./workspace-shortcuts";
const key = (value: string, extras: Partial<KeyboardEvent> = {}) => ({
  key: value,
  metaKey: true,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...extras,
});
describe("workspace shortcuts", () => {
  it("matches navigation and utility commands for Mac and Control keyboards", () => {
    for (const [value, action] of [
      ["n", "new-note"],
      ["[", "back"],
      ["]", "forward"],
      ["b", "sidebar"],
      [",", "settings"],
      ["k", "search"],
      ["/", "help"],
    ]) {
      expect(workspaceShortcut(key(value), defaultShortcuts(true))).toBe(
        action,
      );
      expect(
        workspaceShortcut(
          key(value, { metaKey: false, ctrlKey: true }),
          defaultShortcuts(false),
        ),
      ).toBe(action);
    }
  });
  it("dispatches changed workbench commands and leaves native actions to Electron", () => {
    const custom = {
      ...defaultShortcuts(true),
      search: "Shift+Command+J",
      sidebar: null,
    };
    expect(workspaceShortcut(key("J", { shiftKey: true }), custom)).toBe(
      "search",
    );
    for (const value of ["k", "b", "o"])
      expect(workspaceShortcut(key(value), custom)).toBeUndefined();
    expect(
      workspaceShortcut(key("d", { altKey: true, metaKey: false }), custom),
    ).toBeUndefined();
    expect(formatShortcut(custom.search, true)).toBe("⇧⌘J");
    expect(formatShortcut(null)).toBe("");
    expect(shortcutAria(custom.search)).toBe("Shift+Meta+J");
    expect(shortcutAria(null)).toBeUndefined();
  });
  it("ignores typing, composition and additional modifiers", () => {
    for (const extras of [
      { metaKey: false },
      { shiftKey: true },
      { altKey: true },
      { ctrlKey: true },
      { isComposing: true },
    ])
      expect(
        workspaceShortcut(key("b", extras), defaultShortcuts(true)),
      ).toBeUndefined();
    expect(workspaceShortcut(key("w"), defaultShortcuts(true))).toBeUndefined();
  });
});
