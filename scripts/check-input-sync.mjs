import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import electron from "electron";

// Production renderer, real package saves and real sync queue, no account or network.
async function exercise() {
  const {
    app,
    BrowserWindow,
    ipcMain,
    safeStorage,
    session,
  } = require("electron");
  const { mkdir, writeFile, readFile } = require("node:fs/promises");
  const { resolve, join } = require("node:path");
  const { pathToFileURL } = require("node:url");
  const assert = require("node:assert/strict");
  const {
    createDesktopDocuments,
  } = require("./apps/desktop/src/document-client");
  const {
    registerDocumentStorage,
  } = require("./apps/desktop/src/document-ipc");
  const { registerCloudSync } = require("./apps/desktop/src/cloud-sync");
  const {
    createCanvasDocument,
  } = require("./packages/core/src/canvas/document");
  const profile = join(__dirname, "profile"),
    folder = join(profile, "cloud-sync");
  app.setPath("userData", profile);
  await app.whenReady();
  const store = createDesktopDocuments(
    join(profile, "directory.json"),
    join(profile, "library"),
  );
  const doc = createCanvasDocument();
  Object.assign(doc, {
    notes: [],
    blocks: [],
    assets: [],
    board: { id: "board.home", placements: [] },
  });
  const many = process.argv.includes("--many-notes");
  const stress = process.argv.includes("--stress");
  const rounds = stress ? 90 : 14;
  for (let i = 0; i < (many ? 1200 : 120); i++) {
    const id = "b." + i;
    doc.blocks.push({
      id,
      type: "markdown",
      source: i ? "中文 English 内容测试".repeat(many ? 450 : 4500) : "正文",
    });
    doc.notes.push({ id: "n." + i, title: "测试" + i, blocks: [id] });
  }
  await store.save({
    document: doc,
    documentId: doc.id,
    profile: "local-device",
    baseRevision: null,
    assets: [],
  });
  const server = "http://127.0.0.1:1",
    user = "test";
  const binding = {
    library: (await store.status()).path,
    user,
    server,
    space: "test",
  };
  await mkdir(folder, { recursive: true });
  await writeFile(
    join(folder, "settings.json"),
    JSON.stringify({ deviceId: "device.fixture", enabled: true, binding }),
  );
  await writeFile(
    join(folder, "account.enc"),
    JSON.stringify({
      server,
      user,
      email: "test@example.invalid",
      sessionId: "session",
      token: "fixture",
    }),
  );
  const {
    documentToSync,
    SYNC_PROTOCOL,
  } = require("./packages/core/src/sync/protocol");
  const key = require("node:crypto")
    .createHash("sha256")
    .update(JSON.stringify(binding))
    .digest("hex");
  const stateFolder = join(folder, "bindings", key);
  await mkdir(stateFolder, { recursive: true });
  const base = documentToSync(doc).map((e) => ({
    ...e,
    version: 1,
    deleted: false,
    updatedAt: new Date().toISOString(),
  }));
  await writeFile(
    join(stateFolder, "state.json"),
    JSON.stringify({
      schema: "nomi-sync-state/v1",
      binding,
      initialized: true,
      base,
      cursor: 1,
    }),
  );
  safeStorage.decryptString = (bytes) => bytes.toString();
  let polls = 0,
    hang = false,
    aborted = false;
  session.fromPartition("nomi-cloud-sync").fetch = async (url, init) => {
    if (hang) {
      polls++;
      return new Promise((_, reject) =>
        init.signal.addEventListener(
          "abort",
          () => {
            aborted = true;
            reject(init.signal.reason);
          },
          { once: true },
        ),
      );
    }
    if (!url.includes("/changes?")) throw Error("Fixture offline");
    polls++;
    return Response.json({
      protocol: SYNC_PROTOCOL,
      changes: [],
      cursor: 1,
      hasMore: false,
    });
  };
  const page = pathToFileURL(resolve("apps/web/dist/index.html")).href;
  const flush = async () => true;

  const first = registerDocumentStorage(store, page, flush);
  ipcMain.handle("nomi:runtime-info", () => ({
    kind: "desktop",
    platform: process.platform,
    version: "fixture",
  }));
  ipcMain.handle("nomi:updates", () => ({
    available: false,
    version: "fixture",
  }));
  ipcMain.handle("nomi:chatgpt", () => ({ ok: false, error: "fixture" }));
  const win = new BrowserWindow({
    show: false,
    width: 1360,
    height: 950,
    webPreferences: {
      preload: resolve("apps/desktop/dist/preload.cjs"),
      backgroundThrottling: false,
      sandbox: true,
      contextIsolation: true,
    },
  });
  const run = (fn, arg) =>
    win.webContents.executeJavaScript(
      "(" + fn + ")(" + JSON.stringify(arg) + ")",
    );
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (test) => {
    for (let i = 0; i < 500; i++) {
      if (await test()) return;
      await wait(40);
    }
    throw Error("Timeout " + test);
  };
  ipcMain.handle("nomi:shortcuts", () => "unavailable");
  ipcMain.handle("nomi:system-locale", () => "zh-CN");
  const host = await registerCloudSync(
    store,
    page,
    async () => {
      throw Error("unexpected apply");
    },
    flush,
    first,
  );
  await win.loadURL(page + "#/notes?note=n.0");
  await wait(2100);
  await until(() => run(() => !!document.querySelector(".tiptap")?.editor));
  await first;
  const gaps = [],
    stalls = [];
  let last = performance.now();
  let lastCpu = process.threadCpuUsage();
  const ticker = setInterval(() => {
    const now = performance.now();
    const cpu = process.threadCpuUsage();
    const elapsed = Math.round(now - last);
    gaps.push(elapsed);
    if (elapsed > 35)
      stalls.push({
        elapsed,
        mainCpuMs: Math.round(
          (cpu.user + cpu.system - lastCpu.user - lastCpu.system) / 1000,
        ),
      });
    lastCpu = cpu;
    last = now;
  }, 5);
  assert(host);
  await until(() => polls > 0);
  await wait(300);
  assert(!(await store.sync({ type: "action", method: "status" })).value.error);
  win.webContents.debugger.attach("1.3");
  const send = (method, params) =>
    win.webContents.debugger.sendCommand(method, params);
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  // A flat, fully expanded library must not install one keyboard listener
  // per closed menu. Keyboard navigation must still reach unmounted rows.
  const tree = () => {
    const nav = document.querySelector(".notes-library nav");
    return {
      count: nav.querySelectorAll("[data-note-row]").length,
      focused:
        document.activeElement.closest("[data-note-row]")?.dataset.noteRow,
      top: nav.scrollTop,
      height: nav.scrollHeight,
    };
  };
  const initial = await run(tree);
  assert(initial.count > 0 && initial.count < 80, "Unbounded sidebar");
  await run(() => document.querySelector(".notes-list-select").focus());
  for (const [key, id] of [
    ["End", "n." + (doc.notes.length - 1)],
    ["ArrowUp", "n." + (doc.notes.length - 2)],
    ["Home", "n.0"],
  ]) {
    await run(
      (key) =>
        document.activeElement.dispatchEvent(
          new KeyboardEvent("keydown", {
            key,
            bubbles: true,
            cancelable: true,
          }),
        ),
      key,
    );
    await until(async () => (await run(tree)).focused === id);
    await wait(100);
    const current = await run(tree);
    assert.equal(current.height, initial.height);
    assert(current.count < 80);
    if (key === "Home") assert(current.top < 50);
    else assert(current.top > initial.height / 2);
  }
  await run(() => {
    window.inputLongTasks = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        window.inputLongTasks.push(Math.round(entry.duration));
    }).observe({ type: "longtask" });
  });
  const maxGaps = [],
    worstFrames = [];
  for (const field of ["title", "body"]) {
    await run((field) => {
      if (field === "title") document.querySelector(".writing-title").select();
      else document.querySelector(".tiptap").editor.commands.focus("end");
    }, field);
    await wait(150);
    await run(() => {
      window.inputLongTasks.length = 0;
    });
    gaps.length = 0;
    stalls.length = 0;
    const frames = [];
    for (let i = 0; i < rounds; i++) {
      for (const text of ["w", "wo", "我", ""]) {
        if (!text) {
          await run((field) => {
            if (field === "title") {
              const input = document.querySelector(".writing-title");
              input.setSelectionRange(
                input.value.length - 1,
                input.value.length,
              );
            } else {
              const editor = document.querySelector(".tiptap").editor;
              const to = editor.state.selection.to;
              editor.commands.setTextSelection({ from: to - 1, to });
            }
          }, field);
          await wait(stress ? 15 : 35);
        }
        const start = performance.now();
        if (!text) {
          for (const type of ["keyDown", "keyUp"])
            await send("Input.dispatchKeyEvent", {
              type,
              key: "Backspace",
              code: "Backspace",
              windowsVirtualKeyCode: 8,
            });
        } else if (text === "我") await send("Input.insertText", { text });
        else
          await send("Input.imeSetComposition", {
            text,
            selectionStart: text.length,
            selectionEnd: text.length,
          });
        await run(
          () => new Promise((r) => requestAnimationFrame(() => r(true))),
        );
        frames.push(Math.round(performance.now() - start));
        await wait(stress ? 12 : 52);
      }
      await send("Input.insertText", { text: "字" });
      if (field === "title")
        assert.equal(
          await run(() => document.querySelector(".writing-title").value),
          "字".repeat(i + 1),
          "Unexpected title after IME commit and selected deletion, round " +
            (i + 1),
        );
      if (stress ? i % 15 === 6 : i === 3 || i === 8) await wait(690);
    }
    await until(() =>
      run(() => !!document.querySelector('[data-save-state="saved"]')),
    );
    await wait(400);
    frames.sort((a, b) => a - b);
    maxGaps.push(Math.max(...gaps));
    worstFrames.push(frames.at(-1));
    console.log(field, {
      rendererLongTasksMs: await run(() => window.inputLongTasks),
      mainMaxMs: maxGaps.at(-1),
      mainOver35: stalls,
      nextFrameP95: frames[Math.floor(frames.length * 0.95)],
      nextFrameMax: frames.at(-1),
    });
  }
  clearInterval(ticker);
  const saved = await store.load("local-device", doc.id);
  assert.equal(saved.notes[0].title, "字".repeat(rounds));
  assert.match(saved.notes[0].editedAt, /Z$/);
  assert.equal(
    saved.blocks.find((b) => b.id === "b.0").source,
    "正文" + "字".repeat(rounds),
  );
  // Prove cancellation also reaches an outstanding Electron network request.
  const prior = polls;
  hang = true;
  host.online(true);
  await until(() => polls > prior);
  // Production closes the last renderer before shutting down its services.
  app.once("window-all-closed", () => {});
  win.destroy();
  await host.dispose();
  await store.dispose();
  assert(aborted, "Sync shutdown did not cancel fetch");
  const { observed } = JSON.parse(
    await readFile(join(stateFolder, "state.json"), "utf8"),
  );
  assert.equal(
    observed.find((e) => e.kind === "block" && e.id === "b.0").data.source,
    "正文" + "字".repeat(rounds),
  );
  assert.equal(
    observed.find((e) => e.kind === "note" && e.id === "n.0").data.title,
    "字".repeat(rounds),
  );
  assert.equal(
    observed.find((e) => e.kind === "note" && e.id === "n.0").data.editedAt,
    saved.notes[0].editedAt,
  );
  assert(Math.max(...worstFrames) < 80, "Input missed multiple frames");
  assert(Math.max(...maxGaps) < 50, "Main event loop stalled during typing");
}
const dir = await mkdtemp(join(tmpdir(), "nomi-sync-input-"));
try {
  const main = join(dir, "main.cjs");
  const common = { bundle: true, platform: "node", external: ["electron"] };
  await build({
    ...common,
    entryPoints: ["apps/desktop/src/document-worker.ts"],
    outfile: join(dir, "documents.cjs"),
  });
  await build({
    ...common,
    stdin: {
      contents:
        "(" +
        exercise +
        ")().then(()=>require('electron').app.exit(0),e=>{console.error(e);require('electron').app.exit(1)})",
      resolveDir: process.cwd(),
    },
    outfile: main,
  });
  const result = spawnSync(
    electron,
    [
      resolve("scripts/fixtures/background-electron.cjs"),
      main,
      ...process.argv.slice(2),
    ],
    { stdio: "inherit", timeout: 360000 },
  );
  process.exitCode = result.status ?? 1;
} finally {
  await rm(dir, { recursive: true, force: true });
}
