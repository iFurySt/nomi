// Run only through scripts/fixtures/background-electron.cjs.
import { app, BrowserWindow, ipcMain } from "electron";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { DocumentStore } from "../../packages/host/src/document-store";
import { registerDocumentStorage } from "../../apps/desktop/src/document-ipc";
import { verifyExport } from "./reading-export.mjs";
import { registerReadingExport } from "../../apps/desktop/src/reading-export";
import { createCanvasDocument } from "../../packages/core/src/canvas/document";

import { createHash } from "node:crypto";
const root = process.argv[3];
app.setPath("userData", __dirname);
app
  .whenReady()
  .then(async () => {
    const store = new DocumentStore(
      join(__dirname, "dir.json"),
      join(__dirname, "library"),
    );
    const doc = createCanvasDocument();
    doc.notes[0].title = "沿河散步的冬日";
    doc.blocks[0].source =
      "清晨沿河往北走，第一班渡船刚好靠岸。冬天的光落在水面上，风一吹，河里就多了无数条小路。\n\n## 桥下的声音\n\n走到桥洞底下，先听到一阵发闷的风声，再听见头顶自行车经过，车铃响了两下，声音在桥洞里绕了一圈。";
    const bytes = new TextEncoder().encode("private attachment contents");
    const asset = {
      id: "asset.private",
      name: "private.txt",
      mime: "text/plain",
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
    doc.assets.push(asset);
    doc.blocks.push(
      { id: "file.private", type: "file", asset: asset.id },
      { id: "text.end", type: "markdown", source: "沿河继续向北。" },
    );
    doc.notes[0].blocks.push("file.private", "text.end");
    await store.save({
      profile: "local-device",
      documentId: doc.id,
      document: doc,
      assets: [{ asset, bytes }],
      baseRevision: null,
    });
    const url = pathToFileURL(join(root, "apps/web/dist/index.html")).href;
    const flush = (w) =>
      w.webContents.executeJavaScript(
        '(async()=>{const writes=[];window.dispatchEvent(new CustomEvent("nomi-flush-documents",{detail:{waitUntil:p=>writes.push(p)}}));return (await Promise.all(writes)).every(Boolean)})()',
      );
    registerDocumentStorage(store, url, flush);
    registerReadingExport(store, url, flush);
    ipcMain.handle("nomi:sync", () => ({ ok: false, error: "Offline" }));
    ipcMain.handle("nomi:shortcuts", () => "unavailable");
    ipcMain.handle("nomi:system-locale", () => "zh-Hans");
    ipcMain.handle("nomi:runtime-info", () => ({
      kind: "desktop",
      platform: "darwin",
      version: "fixture",
    }));
    ipcMain.handle("nomi:updates", () => ({
      version: "fixture",
      available: false,
      reason: "Disabled",
    }));
    ipcMain.handle("nomi:chatgpt", () => ({ ok: false, error: "Offline" }));
    const win = new BrowserWindow({
      width: 1140,
      height: 790,
      show: false,
      webPreferences: {
        backgroundThrottling: false,
        preload: join(root, "apps/desktop/dist/preload.cjs"),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    const wc = win.webContents;
    await win.loadURL(url);
    wc.debugger.attach("1.3");
    await wc.debugger.sendCommand("Emulation.setFocusEmulationEnabled", {
      enabled: true,
    });
    const js = (source) => wc.executeJavaScript(source, true);
    const until = async (source) => {
      for (let i = 0; i < 160; i++) {
        if (await js(source)) return;
        await wait(40);
      }
      throw Error(
        "Timeout " +
          source +
          " " +
          (await js("document.body.innerText.slice(-600)")),
      );
    };
    const click = async (selector) => {
      await js(
        "document.querySelector(" + JSON.stringify(selector) + ").click()",
      );
      await wait(60);
    };
    const capture = async (name) => {
      await wait(160);
      const shot = await wc.capturePage();
      assert(!shot.isEmpty() && !win.isVisible() && !win.isFocused());
      await writeFile(
        join(__dirname, name + ".png"),
        shot.resize({ width: win.getContentSize()[0] }).toPNG(),
      );
    };
    await verifyExport({ click, until, capture, js, wc, win });
    win.destroy();
    await store.dispose();
    app.exit(0);
  })
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
