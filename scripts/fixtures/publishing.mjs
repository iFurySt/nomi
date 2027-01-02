// Run only through scripts/fixtures/background-electron.cjs.
import { app, BrowserWindow, ipcMain } from "electron";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { DocumentStore } from "../../packages/host/src/document-store";
import { registerDocumentStorage } from "../../apps/desktop/src/document-ipc";
import { registerPublishing } from "../../apps/desktop/src/publishing";
import { article, digest } from "../../packages/host/src/publishing/article";
import { createConfig } from "../../packages/host/src/publishing/config";
import { createCanvasDocument } from "../../packages/core/src/canvas/document";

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
      sha256: digest(bytes),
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
    const receipts = [];
    let localGate = Promise.withResolvers();
    let remoteGate = Promise.withResolvers();
    let historyReads = 0;
    store.sync = async ({ type, request }) => {
      assert.equal(type, "wechat");
      if (request.op === "history") {
        historyReads++;
        const rows = receipts.slice();
        await remoteGate?.promise;
        return { value: rows };
      }
      assert.equal(request.action, "draft");
      assert.match(request.content, /第一班渡船.*沿河继续向北/s);
      assert.doesNotMatch(
        JSON.stringify(request),
        /private\.txt|private attachment/,
      );
      const value = {
        id: request.id,
        started: Date.now(),
        action: request.action,
        version: request.version,
        ...(++drafts === 1
          ? { status: "failed", code: 40007 }
          : { status: "draft", remoteId: "example" }),
      };
      receipts.unshift(value);
      return { value };
    };
    let publishFlushes = 0;
    const publishing = {
      status: async () => {
        await localGate.promise;
        return store.status();
      },
      load: store.load.bind(store),
      asset: store.asset.bind(store),
      sync: store.sync,
    };
    registerPublishing(publishing, url, (owner) => {
      publishFlushes++;
      return flush(owner);
    });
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
    let drafts = 0,
      posts = 0;
    globalThis.fetch = async (input) => {
      const path = new URL(input).pathname;
      if (path === "/api/v1/drafts") return Response.json({ id: ++posts });
      throw Error("Unexpected request");
    };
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
    await until('!!document.querySelector(".publish-trigger")');
    await click(".publish-trigger");
    await until(
      'document.querySelectorAll(".publish-entry input:disabled").length===3',
    );
    assert(await js(`!!document.querySelector(".publish-footer") &&
      !document.querySelector(".publish-panel :is([role=status], .publish-notice)")`));
    await capture("opening");
    localGate.resolve();
    await until('!!document.querySelector(".publish-refresh:enabled")');
    await capture("empty");
    await writeFile(
      await createConfig(join(__dirname, "publishing")),
      JSON.stringify({
        substack: { domain: "river.substack.com", cookie: "fake" },
        wechat: { appId: "wxexample" },
        blog: { repository: "demo/river", branch: "master", lang: "zh" },
      }),
    );
    receipts.push({
      id: "00000000-1111-4222-8333-444444444444",
      started: Date.now(),
      version: article(doc, doc.notes[0].id).version,
      action: "draft",
      status: "draft",
    });
    await click(".publish-refresh");
    await until(
      'document.querySelectorAll(".publish-entry input:enabled").length===3',
    );
    assert(await js('document.querySelector(".publish-submit").disabled'));
    await click(".publish-entry input");
    await click(".publish-entry:has(select) input");
    assert.equal(historyReads, 1);
    assert(await js('!!document.querySelector(".publish-submit:enabled")'));
    await capture("waiting");
    remoteGate.resolve();
    await until('!!document.querySelector(".publish-last")');
    assert(await js('document.querySelector(".publish-entry input").checked'));
    assert.equal(await js('document.querySelector(".publish-submit").textContent'), "1");
    await click(".publish-trigger");
    receipts.length = 0;
    localGate = Promise.withResolvers();
    remoteGate = undefined;
    await click(".publish-trigger");
    assert(await js('!!document.querySelector(".publish-last") && !document.querySelector(".publish-panel [role=status]")'));
    await click(".publish-entry input");
    localGate.resolve();
    await until('document.querySelectorAll(".publish-entry input:enabled").length===3');
    assert(await js('document.querySelector(".publish-entry input").checked'));
    await click(".publish-trigger");
    remoteGate = Promise.withResolvers();
    await click(".publish-trigger");
    await until('document.querySelectorAll(".publish-entry input:enabled").length===3');
    await js('document.querySelector(".publish-entry input").focus()');
    await until(
      'document.querySelector(".nomi-tooltip")?.textContent.includes("river.substack.com")',
    );
    await js("document.activeElement.blur()");
    await click(".publish-entry input");
    await click(".publish-entry:has(select) input");
    assert.equal(
      await js('document.querySelector(".publish-panel").offsetWidth'),
      278,
    );
    assert.equal(
      await js('document.querySelectorAll(".publish-mark").length'),
      3,
    );
    assert(
      await js(
        `[".publish-trigger[aria-label]",".publish-submit"].every(selector =>
           document.querySelector(selector + ' svg[data-icon="Messaging"][width="16"]'))`,
      ),
    );
    assert.equal(
      await js('document.querySelector(".publish-submit").textContent'),
      "2",
    );
    const setAction = (value) =>
      js(`(() => {
      const select = document.querySelector(".publish-action select");
      select.value = "${value}";
      select.dispatchEvent(new Event("change",{bubbles:true}));
    })()`);
    await setAction("publish");
    await until('!!document.querySelector(".publish-notice[role=alert]")');
    await capture("public");
    await setAction("draft");
    await until('!document.querySelector(".publish-notice[role=alert]")');
    await capture("choose");
    await js('document.documentElement.dataset.theme="dark"');
    await capture("dark");
    await js('document.documentElement.dataset.theme="light"');
    assert.equal(historyReads, 3);
    assert.equal(publishFlushes, 0);
    const earlier = remoteGate;
    remoteGate = undefined;
    await click(".publish-submit");
    await until('!!document.querySelector(".publish-error")');
    assert.equal(publishFlushes, 1);
    earlier.resolve();
    await capture("mixed");
    assert.equal(await js('document.querySelectorAll(".publish-record").length'), 2);
    await click(".publish-record:has(.publish-retry) summary");
    assert(
      await js(
        'document.querySelector(".publish-record details[open]").innerText.includes("40007")',
      ),
    );
    await capture("detail");
    await click(".publish-retry");
    await until('document.querySelectorAll(".publish-id").length===2');
    assert.equal(posts, 1);
    assert.equal(drafts, 2);
    await click(".publish-trigger");
    win.setContentSize(480, 600);
    await click(".publish-trigger");
    await until(
      'document.querySelectorAll(".publish-entry input:disabled").length===2',
    );
    await click(".publish-history");
    assert.equal(
      await js('document.querySelectorAll(".publish-entry").length'),
      3,
    );
    assert(
      await js(
        'document.querySelector(".publish-panel").getBoundingClientRect().right<=innerWidth',
      ),
    );
    assert.equal(
      await js('document.querySelectorAll(".publish-retry").length'),
      0,
    );
    await capture("retried");
    await click(".publish-heading button");
    await until('!!document.querySelector(".publish-history")');
    await capture("narrow");
    win.destroy();
    await store.dispose();
    app.exit(0);
  })
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
