import { describe, expect, it } from "vitest";
import {
  defaultShortcuts,
  shortcutFromInput,
  validBindings,
  validShortcut,
} from "./shortcuts";
describe("device shortcuts", () => {
  it("normalizes Option symbols and shifted punctuation from physical codes", () => {
    const input = {
      key: "∂",
      code: "KeyD",
      metaKey: false,
      altKey: true,
      shiftKey: false,
      ctrlKey: false,
    };
    expect(shortcutFromInput(input)).toBe("Alt+D");
    expect(shortcutFromInput({ ...input, altKey: false })).toBeUndefined();
    expect(shortcutFromInput({ ...input, isComposing: true })).toBeUndefined();
    expect(
      shortcutFromInput({
        ...input,
        metaKey: true,
        shiftKey: true,
        key: "?",
        code: "Slash",
      }),
    ).toBe("Alt+Shift+Command+/");
    expect(
      shortcutFromInput({ ...input, key: "Alt", code: "AltLeft" }),
    ).toBeUndefined();
  });
  it("only allows canonical combinations and protects common OS and editor commands", () => {
    for (const key of [
      "F5",
      "D",
      "Shift+D",
      "Alt+Alt+D",
      "Shift+Alt+D",
      "Command+V",
      "Command+Q",
      "Command+R",
      "Control+Command+F",
      "Alt+Tab",
      "Alt+",
      "Alt+__proto__",
      "Control+Shift+Z",
    ])
      expect(validShortcut(key, true), key).toBe(false);
    expect(validShortcut("Command+D", false)).toBe(false);
    expect(validShortcut("Control+Shift+P", false)).toBe(true);
    expect(validShortcut("Alt+Shift+Command+9", true)).toBe(true);
  });
  it("rejects duplicate or incomplete preferences while keeping unassigned keys", () => {
    const mac = defaultShortcuts(true);
    expect(validBindings(mac, true)).toBe(true);
    expect(validBindings(defaultShortcuts(false), false)).toBe(true);
    expect(validBindings({ ...mac, translate: null, help: null }, true)).toBe(
      true,
    );
    for (const value of [
      null,
      [],
      {},
      { ...mac, other: null },
      { ...mac, back: mac.forward },
      { ...mac, search: 5 },
      { ...mac, translate: "D" },
    ])
      expect(validBindings(value, true)).toBe(false);
  });
});
