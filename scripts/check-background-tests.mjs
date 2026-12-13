// Catch visibly launched fixtures before running Electron on a developer desktop.
// The bootstrap additionally checks the actual window events at runtime.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

let count = 0;
for (const folder of [
  new URL("./", import.meta.url),
  new URL("./fixtures/", import.meta.url),
]) {
  for (const file of readdirSync(folder)) {
    if (!file.endsWith(".mjs")) continue;
    const source = readFileSync(new URL(file, folder), "utf8");
    const windows = [
      ...source.matchAll(/new\s+BrowserWindow\s*\(\s*\{([^}]*)/g),
    ];
    if (!windows.length) continue;
    assert.match(
      source,
      /background-electron\.cjs/,
      file + " needs the background test launcher",
    );
    assert.doesNotMatch(
      source,
      /\b(?:win|window|app)\.(?:show|focus)\s*\(/,
      file + " requests native focus",
    );
    for (const [, options] of windows)
      assert.match(
        options,
        /\bshow\s*:\s*false\b/,
        file + " must start hidden",
      );
    count++;
  }
}
assert(count > 0, "No Electron fixtures found");
console.log("Background Electron fixtures checked:", count);
