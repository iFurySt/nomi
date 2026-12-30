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
  const fuzz = process.argv.includes("--fuzz");
  const caption = fuzz || process.argv.includes("--caption");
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
  const assets = [];
  if (caption) {
    const bytes = require("electron")
      .nativeImage.createFromBitmap(Buffer.alloc(600 * 400 * 4, 255), {
        width: 600,
        height: 400,
      })
      .toPNG();
    const asset = {
      id: "photo",
      name: "photo.png",
      mime: "image/png",
      bytes: bytes.length,
      sha256: require("node:crypto")
        .createHash("sha256")
        .update(bytes)
        .digest("hex"),
    };
    assets.push({ asset, bytes });
    doc.assets.push(asset);
    const ids = Array.from({ length: 6 }, (_, i) => "photo." + i);
    for (const id of ids)
      doc.blocks.push({
        id,
        type: "image",
        asset: asset.id,
        ...(id === ids.at(-1) ? { caption: "图注" } : {}),
      });
    doc.notes[0].blocks.push(...ids);
    doc.notes[0].columnRows = [ids.slice(0, 4), ids.slice(4)];
  }
  if (fuzz) {
    doc.notes[0].properties = [
      { id: "field", key: "Field", type: "text", value: "" },
    ];
    doc.blocks.push({
      id: "box",
      type: "shape",
      shape: "rectangle",
      tone: "blue",
      text: "",
    });
    doc.board.placements.push({
      id: "placed",
      content: "box",
      x: 80,
      y: 80,
      width: 230,
      height: 130,
    });
  }
  await store.save({
    document: doc,
    documentId: doc.id,
    profile: "local-device",
    baseRevision: null,
    assets,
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
    SYNC_POLICY,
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

  const saves = { full: 0, content: 0, maxBlocks: 0, maxNotes: 0 };
  const fullSave = store.save;
  const editSave = store.saveMarkdown;
  store.save = (input) => {
    saves.full++;
    return fullSave(input);
  };
  store.saveMarkdown = (input) => {
    if (input.content) {
      saves.content++;
      saves.maxBlocks = Math.max(saves.maxBlocks, input.content.blocks.length);
      saves.maxNotes = Math.max(saves.maxNotes, input.content.notes.length);
    }
    return editSave(input);
  };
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
  const until = async (test, waitMs = 20_000) => {
    for (let i = 0; i < waitMs / 40; i++) {
      if (await test()) return;
      await wait(40);
    }
    throw Error("Timeout " + test);
  };
  ipcMain.handle("nomi:shortcuts", () => "unavailable");
  ipcMain.handle("nomi:system-locale", () => "zh-CN");
  const startSync = registerCloudSync(store, page, flush, first);
  const host = await startSync(async () => {
    throw Error("unexpected apply");
  });
  await win.loadURL(page + "#/notes?note=n.0");
  await wait(2100);
  await until(() => run(() => !!document.querySelector(".tiptap")?.editor));
  await first;
  const gaps = [],
    stalls = [];
  // Capture the timestamp before calling into the OS for CPU and fault
  // counters. Those calls can themselves be delayed under memory pressure.
  const clockMs = () => Number(process.hrtime.bigint()) / 1e6;
  let last = clockMs();
  let lastCpu = process.threadCpuUsage();
  let usage = process.resourceUsage();
  let stage = "startup";
  const ticker = setInterval(() => {
    const now = clockMs();
    const cpu = process.threadCpuUsage();
    const resources = process.resourceUsage();
    const elapsed = Math.round(now - last);
    gaps.push(elapsed);
    if (elapsed > 35)
      stalls.push({
        elapsed,
        atMs: Math.round(now),
        stage,
        majorFaults: resources.majorPageFault - usage.majorPageFault,
        minorFaults: resources.minorPageFault - usage.minorPageFault,
        involuntarySwitches:
          resources.involuntaryContextSwitches -
          usage.involuntaryContextSwitches,
        mainCpuMs: Math.round(
          (cpu.user + cpu.system - lastCpu.user - lastCpu.system) / 1000,
        ),
      });
    usage = resources;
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
  // The round trip includes IPC and scheduling on both sides. Measure the
  // renderer's own wait separately so a late reply isn't mistaken for layout.
  const nextFrame = (selector) =>
    run((s) => {
      const start = performance.now();
      return new Promise((resolve) =>
        requestAnimationFrame(() =>
          resolve({
            rafMs: Math.round(performance.now() - start),
            value: s ? document.querySelector(s)?.value : null,
          }),
        ),
      );
    }, selector);
  const maxGaps = [],
    worstFrames = [];
  const fields = ["title", "body"];
  if (caption) {
    assert.deepEqual(
      await run(() =>
        [...document.querySelectorAll(".writing-columns")].map(
          (row) => row.querySelectorAll(".asset-image-open img").length,
        ),
      ),
      [4, 2],
    );
    fields.push("caption");
  }
  for (const field of fields) {
    await run((field) => {
      if (field === "title") document.querySelector(".writing-title").select();
      else if (field === "caption")
        document.querySelector(".asset-caption").select();
      else document.querySelector(".tiptap").editor.commands.focus("end");
    }, field);
    await wait(150);
    await run(() => {
      window.inputLongTasks.length = 0;
    });
    gaps.length = 0;
    stalls.length = 0;
    const frames = [];
    const slowSteps = [];
    for (let i = 0; i < rounds; i++) {
      for (const text of ["w", "wo", "我", ""]) {
        if (!text) {
          await run((field) => {
            if (field !== "body") {
              const input = document.activeElement;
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
        stage = field + "." + i + "." + (text || "delete");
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
        const dispatched = performance.now();
        const { rafMs } = await nextFrame();
        const ms = Math.round(performance.now() - start);
        frames.push(ms);
        if (ms >= 40)
          slowSteps.push({
            stage,
            ms,
            dispatchMs: Math.round(dispatched - start),
            frameWaitMs: Math.round(performance.now() - dispatched),
            rafMs,
          });
        stage += ".pause";
        await wait(stress ? 12 : 52);
      }
      await send("Input.insertText", { text: "字" });
      if (field !== "body")
        assert.equal(
          await run(() => document.activeElement.value),
          "字".repeat(i + 1),
          "Unexpected " +
            field +
            " after IME commit and selected deletion, round " +
            (i + 1),
        );
      stage = field + "." + i + ".gap";
      if (stress ? i % 15 === 6 : i === 3 || i === 8) await wait(690);
    }
    stage = field + ".save";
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
      slowSteps,
      nextFrameP95: frames[Math.floor(frames.length * 0.95)],
      nextFrameMax: frames.at(-1),
    });
  }
  const expected = {};
  if (fuzz) {
    const seed = Number(process.env.NOMI_INPUT_SEED ?? 20261229);
    let state = seed >>> 0;
    const pick = (n) => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return Math.floor((state * n) / 4294967296);
    };
    for (const [field, selector] of [
      ["caption", ".asset-caption"],
      ["property", ".property-row input"],
      ["shape", "[data-shape-text]"],
    ]) {
      if (field === "shape") {
        await run(() => {
          location.hash = "/canvas";
        });
        await until(() =>
          run(
            () =>
              !!document.querySelector(
                "[data-placement=placed] .canvas-card-body",
              ),
          ),
        );
        await run(() =>
          document
            .querySelector("[data-placement=placed] .canvas-card-body")
            .dispatchEvent(
              new MouseEvent("dblclick", { bubbles: true, detail: 2 }),
            ),
        );
      }
      await until(() => run((s) => !!document.querySelector(s), selector));
      let value = await run((s) => {
        const el = document.querySelector(s);
        el.focus();
        return el.value;
      }, selector);
      const frames = [];
      const slowSteps = [];
      await run(() => {
        window.inputLongTasks.length = 0;
      });
      const steps = stress ? 180 : 36;
      gaps.length = stalls.length = 0;
      for (let step = 0; step < steps; step++) {
        const chars = Array.from(value);
        const a = pick(chars.length + 1),
          b = a + pick(Math.min(5, chars.length - a) + 1);
        const left = chars.slice(0, a).join(""),
          right = chars.slice(b).join("");
        const text = ["文", "A", "🌿", "粘贴".repeat(12), "", "我"][pick(6)];
        await run(
          ([s, start, end]) =>
            document.querySelector(s).setSelectionRange(start, end),
          [selector, left.length, value.length - right.length],
        );
        stage = field + ".fuzz." + step;
        const start = performance.now();
        if (!text) {
          for (const type of ["keyDown", "keyUp"])
            await send("Input.dispatchKeyEvent", {
              type,
              key: "Backspace",
              code: "Backspace",
              windowsVirtualKeyCode: 8,
            });
          value =
            (a === b ? chars.slice(0, Math.max(0, a - 1)).join("") : left) +
            right;
        } else {
          if (text === "我")
            for (const part of ["w", "wo"])
              await send("Input.imeSetComposition", {
                text: part,
                selectionStart: part.length,
                selectionEnd: part.length,
              });
          await send("Input.insertText", { text });
          value = left + text + right;
        }
        const dispatched = performance.now();
        const { rafMs, value: actual } = await nextFrame(selector);
        const ms = Math.round(performance.now() - start);
        frames.push(ms);
        if (ms >= 40)
          slowSteps.push({
            step,
            ms,
            dispatchMs: Math.round(dispatched - start),
            frameWaitMs: Math.round(performance.now() - dispatched),
            rafMs,
          });
        assert.equal(actual, value, field + " seed " + seed + " step " + step);
        await wait(15);
      }
      const rendererLongTasksMs = await run(() => window.inputLongTasks);
      stage = field + ".flush";
      expected[field] = value;
      await run(() => document.activeElement.blur());
      if (field === "shape")
        await run(() => {
          location.hash = "/notes?note=n.0";
        });
      await until(() =>
        run(() => !!document.querySelector("[data-save-state=saved]")),
      );
      frames.sort((a, b) => a - b);
      worstFrames.push(frames.at(-1));
      maxGaps.push(Math.max(...gaps));
      console.log("fuzz", field, {
        seed,
        steps,
        p95: frames[Math.floor(steps * 0.95)],
        max: frames.at(-1),
        slowSteps,
        rendererLongTasksMs,
        mainMaxMs: maxGaps.at(-1),
        stalls,
      });
    }
  }
  clearInterval(ticker);
  console.log("saves", saves);
  if (caption) {
    assert.equal(saves.full, 0, "Typing sent a full library over IPC");
    assert(saves.content > 0 && saves.maxBlocks === 1 && saves.maxNotes <= 1);
  }
  const saved = await store.load("local-device", doc.id);
  if (caption)
    assert.equal(
      saved.blocks.find((b) => b.id === "photo.5").caption ?? "",
      expected.caption ?? "字".repeat(rounds),
    );
  if (fuzz) {
    assert.equal(saved.notes[0].properties[0].value, expected.property);
    assert.equal(saved.blocks.find((b) => b.id === "box").text, expected.shape);
  }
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
  // The offline fixture rejects uploads. A long run can hit the maximum
  // retry delay (including 20% jitter) before the final cancellation check.
  await until(() => polls > prior, 20_000 + SYNC_POLICY.retryMs.at(-1) * 1.2);
  // Production closes the last renderer before shutting down its services.
  app.once("window-all-closed", () => {});
  win.destroy();
  await host.dispose();
  await store.dispose();
  assert(aborted, "Sync shutdown did not cancel fetch");
  const { observed } = JSON.parse(
    await readFile(join(stateFolder, "state.json"), "utf8"),
  );
  if (caption)
    assert.equal(
      observed.find((e) => e.kind === "block" && e.id === "photo.5").data
        .caption ?? "",
      expected.caption ?? "字".repeat(rounds),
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
  if (fuzz) {
    assert.equal(
      observed.find((e) => e.kind === "block" && e.id === "box").data.text,
      expected.shape,
    );
    assert.equal(
      observed.find((e) => e.kind === "note" && e.id === "n.0").data
        .properties[0].value,
      expected.property,
    );
  }
  const frame = Math.max(...worstFrames);
  const gap = Math.max(...maxGaps);
  assert(
    frame < 80 && gap < 50,
    "Input to next frame " + frame + " ms (<80), main loop " + gap + " ms (<50)",
  );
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
