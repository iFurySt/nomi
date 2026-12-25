// Run after pnpm build on macOS. The real preload and main-process controller
// use an isolated profile and a private shortcut registry, never system hotkeys.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const root = resolve(".artifacts/shortcuts");
mkdirSync(root, { recursive: true });
const dir = mkdtempSync(join(root, "run-"));
await build({
  entryPoints: ["apps/desktop/src/shortcuts.ts"],
  outfile: join(dir, "shortcuts.cjs"),
  platform: "node",
  bundle: true,
  external: ["electron"],
});
async function check() {
  const { app, BrowserWindow, ipcMain } = require("electron");
  const assert = require("node:assert/strict");
  const path = require("node:path");
  const fs = require("node:fs");
  const { registerShortcuts, loadShortcuts } = require("./shortcuts.cjs");
  app.setPath("userData", path.join(__dirname, "profile"));
  app.disableHardwareAcceleration();
  await app.whenReady();
  const registry = new Set();
  const url = require("node:url").pathToFileURL(
    path.resolve("apps/web/dist/index.html"),
  ).href;
  let opened = 0;
  let menu = loadShortcuts();
  registerShortcuts(
    url,
    menu,
    (next) => {
      menu = next;
    },
    () => opened++,
    {
      register(key) {
        if (key === "Alt+X" || registry.has(key)) return false;
        registry.add(key);
        return true;
      },
      unregister(key) {
        registry.delete(key);
      },
    },
  );
  assert(registry.has("Alt+D"));
  ipcMain.handle("nomi:runtime-info", () => ({
    kind: "desktop",
    platform: "darwin",
    version: "test",
  }));
  ipcMain.handle("nomi:system-locale", () => "en");
  ipcMain.handle("nomi:documents", (_e, method) =>
    method === "status"
      ? { ok: true, value: { path: "Documents/Nomi" } }
      : { ok: false, error: "Offline" },
  );
  for (const name of ["sync", "chatgpt", "updates"])
    ipcMain.handle("nomi:" + name, () => ({ ok: false, error: "Offline" }));
  const win = new BrowserWindow({
    show: false,
    width: 1220,
    height: 940,
    webPreferences: {
      backgroundThrottling: false,
      preload: path.resolve("apps/desktop/dist/preload.cjs"),
    },
  });
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code);
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const until = async (code) => {
    for (let i = 0; i < 120; i++) {
      if (await js(code)) return;
      await delay(20);
    }
    throw Error(
      code + "\n" + (await js("document.body.innerText.slice(0,600)")),
    );
  };
  const click = (selector) =>
    js("document.querySelector(" + JSON.stringify(selector) + ").click()");
  const key = (keyCode, modifiers = []) => {
    for (const type of ["keyDown", "keyUp"])
      wc.sendInputEvent({ type, keyCode, modifiers });
  };
  const edit = async (action) => {
    await click("[data-action=" + action + "] .shortcut-edit");
    await until(
      '!!document.querySelector(".shortcut-edit[aria-pressed=true]")',
    );
    assert.equal(registry.size, 0);
  };
  const shot = async (name) => {
    await delay(200);
    fs.writeFileSync(
      path.join(__dirname, name + ".png"),
      (await wc.capturePage()).toPNG(),
    );
  };
  await win.loadURL(url + "#/settings/general");
  await until('!!document.querySelector("a[href*=shortcuts]")');
  await click("a[href*=shortcuts]");
  const ready = 'document.querySelectorAll(".shortcut-row").length===9';
  await until(ready);
  await shot("light");
  await click(".shortcut-filters button:nth-child(2)");
  await until('document.querySelectorAll(".shortcut-row").length===1');
  await click(".shortcut-filters button:first-child");
  await click(".shortcut-search button:last-child");
  await until(
    '!!document.querySelector(".shortcut-search button[aria-pressed=true]")',
  );
  key("D", ["alt"]);
  await until(
    'document.querySelectorAll(".shortcut-row").length===1 && !!document.querySelector("[data-action=translate]")',
  );
  await click('[aria-label="Clear search"]');
  await until(ready);
  await edit("translate");
  key("K", ["meta"]);
  await until(
    'document.querySelector("[role=alert]")?.textContent.includes("Search workspace")',
  );
  assert.equal(await js('!!document.querySelector("[role=dialog]")'), false);
  key("Escape");
  await until('!document.querySelector("[role=alert]")');
  assert(registry.has("Alt+D"));
  await edit("translate");
  key("X", ["alt"]);
  await until(
    'document.querySelector("[role=alert]")?.textContent.includes("unavailable")',
  );
  assert(registry.has("Alt+D"));
  assert.equal(loadShortcuts().translate, "Alt+D");
  await edit("translate");
  key("T", ["alt", "shift"]);
  await until(
    'document.querySelector("[data-action=translate] kbd")?.textContent==="⌥⇧T"',
  );
  assert.deepEqual([...registry], ["Alt+Shift+T"]);
  assert.equal(loadShortcuts().translate, "Alt+Shift+T");
  assert.equal(opened, 0);
  key("D", ["alt"]);
  key("T", ["alt", "shift"]);
  await delay(60);
  assert.equal(opened, 1);
  await click("[data-action=translate] .shortcut-tools button:last-child");
  await until('!document.querySelector("[data-action=translate] kbd")');
  assert.equal(registry.size, 0);
  await click("[data-action=translate] .shortcut-tools button");
  await until(
    'document.querySelector("[data-action=translate] kbd")?.textContent==="⌥D"',
  );
  assert(registry.has("Alt+D"));
  await edit("open-package");
  key("P", ["meta", "shift"]);
  await until(
    'document.querySelector("[data-action=open-package] kbd")?.textContent==="⇧⌘P"',
  );
  assert.equal(menu["open-package"], "Shift+Command+P");
  await edit("search");
  key("J", ["meta", "shift"]);
  await until(
    'document.querySelector(".search-trigger")?.getAttribute("aria-keyshortcuts")==="Shift+Meta+J" && document.querySelector(".search-trigger kbd")?.textContent==="⇧⌘J"',
  );
  wc.reload();
  await until(ready);
  await until(
    'document.querySelector(".search-trigger")?.getAttribute("aria-keyshortcuts")==="Shift+Meta+J" && document.querySelector(".search-trigger kbd")?.textContent==="⇧⌘J"',
  );
  key("J", ["meta", "shift"]);
  await until('!!document.querySelector(".workspace-search-dialog")');
  key("Escape");
  await until('!document.querySelector(".workspace-search-dialog")');
  await js('localStorage.setItem("nomi.app-language","zh-Hans")');
  win.setSize(760, 780);
  wc.reload();
  await until(ready);
  await js('document.documentElement.dataset.theme="dark"');
  await edit("translate");
  await shot("dark");
  await js('window.dispatchEvent(new Event("blur"))');
  await until('!document.querySelector(".shortcut-edit[aria-pressed=true]")');
  assert(registry.has("Alt+D"));
  assert.equal(
    await js(
      'document.querySelector(".settings-main").scrollWidth<=innerWidth',
    ),
    true,
  );
  console.log("Keyboard shortcuts PASS", __dirname);
}
writeFileSync(
  join(dir, "run.cjs"),
  `const {app}=require("electron");setTimeout(()=>app.exit(2),22000);(${check})().then(()=>app.exit(0),e=>{console.error(e);app.exit(1)})`,
);
const background = require.resolve("./fixtures/background-electron.cjs");
execFileSync(require("electron"), [background, join(dir, "run.cjs")], { stdio: "inherit" });
