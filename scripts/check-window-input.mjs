// Isolated Electron regression for app chrome, not the user's running app.
import { build } from "esbuild";
import { mkdtemp, writeFile, mkdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
const require = createRequire(import.meta.url);
await mkdir(".artifacts/window-input", { recursive: true });
const output = await mkdtemp(resolve(".artifacts/window-input/run-"));
await build({
  entryPoints: ["apps/desktop/src/window-policy.ts"],
  outfile: join(output, "policy.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["electron"],
});
await build({
  entryPoints: ["apps/desktop/src/preload.ts"],
  outfile: join(output, "preload.cjs"),
  bundle: true,
  platform: "node",
  external: ["electron"],
});
await build({
  entryPoints: ["apps/desktop/src/preview.ts"],
  outfile: join(output, "preview.cjs"),
  bundle: true,
  platform: "node",
  external: ["electron"],
});
await writeFile(join(output, "links.html"), `
  <div class="rich-writing"><div class="tiptap" contenteditable>
    <a href="https://example.org/note?q=1#part"><strong>Linked text</strong></a>
  </div></div>
  <div class="canvas-markdown"><a href="mailto:notes@example.org">Email</a></div>
  <div class="writing-link-tools"><a href="https://example.org/edit">Open link</a></div>
  <div class="record-preview"><a href="https://example.org/cell">Record</a></div>
  <div class="record-link-form"><a href="https://example.org/cell">Open</a></div>
  <a href="#/notes?note=other">Another note</a>
`);
async function check() {
  const { app, BrowserWindow, Menu } = require("electron");
  const { configureContentLinks, configureWindowInput, localizeMenuRoles, viewMenu } = require("./policy.cjs");
  const assert = require("node:assert/strict");
  app.disableHardwareAcceleration();
  app.setPath("userData", require("node:path").join(__dirname, "profile"));
  await app.whenReady();
  for (const [chinese, label] of [[true, "撤销"], [false, "Undo"]]) {
    const menu = Menu.buildFromTemplate([{ role: "editMenu" }]);
    localizeMenuRoles(menu, chinese, "Nomi");
    assert.equal(menu.items[0].submenu.items.find(item => item.role === "undo").label, label);
  }
  for (const development of [false, true]) {
    const menu = Menu.buildFromTemplate([viewMenu(development)]);
    const roles = menu.items[0].submenu.items.map((item) => item.role);
    for (const role of [
      "reload",
      "forcereload",
      "resetzoom",
      "zoomin",
      "zoomout",
    ])
      assert(!roles.includes(role));
    assert.equal(roles.includes("toggledevtools"), development);
    assert(roles.includes("togglefullscreen"));
  }
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([viewMenu(false), { role: "editMenu" }]),
  );
  const win = new BrowserWindow({
    show: false,
    webPreferences: { preload: require("node:path").join(__dirname, "preload.cjs"), backgroundThrottling: false, devTools: false, webviewTag: true, disableHtmlFullscreenWindowResize: true },
  });
  const { registerPreviews, configurePlayerHost } = require("./preview.cjs");
  configurePlayerHost(win.webContents);
  // Exercise HTML fullscreen without bringing a native window to the front.
  win.webContents.on("will-attach-webview", (_, prefs) => {
    prefs.disableHtmlFullscreenWindowResize = true;
  });
  configureWindowInput(win.webContents);
  let loads = 0;
  win.webContents.on("did-finish-load", () => loads++);
  const js = (script) => win.webContents.executeJavaScript(script);
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  await win.loadURL(
    'data:text/html,<textarea autofocus>Keep this draft</textarea><script>window.keys=[];document.addEventListener("keydown",e=>window.keys.push(e.key));</script>',
  );
  win.webContents.debugger.attach("1.3");
  await win.webContents.debugger.sendCommand(
    "Emulation.setFocusEmulationEnabled",
    { enabled: true },
  );
  await js('document.querySelector("textarea").focus()');
  const cmd = process.platform === "darwin" ? "meta" : "control";
  for (const [keyCode, modifiers] of [
    ["r", [cmd]],
    ["r", [cmd, "shift"]],
    ["F5", []],
    ["F5", ["control"]],
    ["+", [cmd]],
    ["=", [cmd]],
    ["-", [cmd]],
    ["0", [cmd]],
  ]) {
    for (const type of ["keyDown", "keyUp"])
      win.webContents.sendInputEvent({ type, keyCode, modifiers });
  }
  await delay(150);
  assert.equal(loads, 1);
  assert.equal(win.webContents.getZoomFactor(), 1);
  assert.deepEqual(await js("window.keys"), []);
  for (const keyCode of ["z", "c", "v", "[", "]"]) {
    win.webContents.sendInputEvent({
      type: "keyDown",
      keyCode,
      modifiers: [cmd],
    });
    win.webContents.sendInputEvent({
      type: "keyUp",
      keyCode,
      modifiers: [cmd],
    });
  }
  await delay(100);
  const keys = await js("window.keys");
  for (const key of ["z", "c", "v", "[", "]"])
    assert(keys.includes(key), key + " must remain available");
  win.webContents.setZoomFactor(1.5);
  await new Promise((resolve) => {
    win.webContents.once("did-finish-load", resolve);
    win.reload();
  });
  assert.equal(win.webContents.getZoomFactor(), 1);
  assert.equal(win.webContents.isDevToolsOpened(), false);
  console.log(
    "Window input: PASS (production/development menus, reload/zoom blocked, editing/navigation preserved, scale restored)",
  );
  const page = require("node:path").join(__dirname, "links.html");
  registerPreviews(require("node:url").pathToFileURL(page).href);
  const opened = [];
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  configureContentLinks(win.webContents, require("node:url").pathToFileURL(page).href, async url => { opened.push(url); });
  await win.loadFile(page);
  const click = async (selector, modifiers = []) => {
    const point = await js(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) }; })()`);
    for (const type of ["mouseDown", "mouseUp"])
      win.webContents.sendInputEvent({ type, button: "left", clickCount: 1, modifiers, ...point });
    await delay(50);
  };
  await js("document.querySelector('strong').click()");
  await click("strong", ["shift"]);
  assert.deepEqual(opened, []);
  await click("strong");
  await click(".canvas-markdown a");
  await click(".writing-link-tools a");
  await click(".record-preview a");
  await click(".record-link-form a");
  await click("a[href^='#']");
  assert.deepEqual(opened, ["https://example.org/note?q=1#part", "mailto:notes@example.org", "https://example.org/edit", "https://example.org/cell"]);
  assert.equal(await js("location.hash"), "#/notes?note=other");
  console.log("Content links: PASS (editor click, preview, selection, internal navigation)");
  // Serve a local fixture in the guest partition without contacting YouTube.
  let attached = 0;
  const fixtures = new WeakSet();
  const nextPlayer = () => new Promise(resolve => {
    win.webContents.once("did-attach-webview", (_, guest) => {
      attached++;
      assert.notEqual(guest.session, win.webContents.session);
      if (!fixtures.has(guest.session)) {
        fixtures.add(guest.session);
        guest.session.protocol.handle("https", () => new Response("<p>Player</p>", {
          headers: { "Content-Type": "text/html" },
        }));
      }
      guest.once("did-finish-load", () => resolve(guest));
    });
  });
  const ready = nextPlayer();
  await win.webContents.executeJavaScript(`(async () => {
    const permit = await window.nomiPreview.embed("https://youtu.be/jNQXAC9IVRw?t=45");
    window.mountPlayer = (ticket = permit) => {
      const view = document.createElement("webview");
      view.partition = ticket.partition;
      view.src = ticket.src;
      document.body.append(view);
    };
    window.mountPlayer();
  })()`, true);
  const guest = await ready;
  assert.equal(require("electron").BaseWindow.getAllWindows().length, 1);
  const target = new URL(guest.getURL());
  assert.equal(target.hostname, "www.youtube-nocookie.com");
  assert.equal(target.searchParams.get("start"), "45");
  assert.equal(target.searchParams.get("autoplay"), "1");
  assert.deepEqual(await guest.executeJavaScript(
    "[document.body.innerText, typeof window.require, typeof window.nomiDesktop, typeof window.nomiPreview]",
  ), ["Player", "undefined", "undefined", "undefined"]);
  const fullscreen = async (enter) => {
    const action = enter ? "document.body.requestFullscreen()" : "document.exitFullscreen()";
    await guest.executeJavaScript(action + ".catch(() => {});true", true);
    for (let i = 0; i < 60; i++) {
      if (await js("document.fullscreenElement?.tagName === 'WEBVIEW'") === enter &&
          await guest.executeJavaScript("!!document.fullscreenElement") === enter) return;
      await delay(25);
    }
    assert.fail(enter ? "Player did not enter fullscreen" : "Player did not exit fullscreen");
  };
  await fullscreen(true);
  await fullscreen(false);
  const firstSession = guest.session;
  assert.equal(firstSession.isPersistent(), false);
  await guest.executeJavaScript("localStorage.test='1';document.cookie='test=1'");
  assert.equal(await guest.executeJavaScript("document.cookie"), "test=1");
  const destroyed = new Promise(resolve => guest.once("destroyed", resolve));
  await js("document.querySelector('webview').remove()");
  await destroyed;
  const replay = nextPlayer();
  await js("window.mountPlayer()");
  await delay(100);
  assert.equal(attached, 1, "Player permission must be single-use");
  const playAgain = () => win.webContents.executeJavaScript(
    'window.nomiPreview.embed("https://youtu.be/jNQXAC9IVRw?t=75").then(window.mountPlayer)', true,
  );
  await playAgain();
  const second = await replay;
  assert.equal(second.session, firstSession);
  assert.equal(new URL(second.getURL()).searchParams.get("start"), "75");
  assert.deepEqual(await second.executeJavaScript("[localStorage.length, document.cookie]"), [0, ""]);
  const concurrent = nextPlayer();
  await playAgain();
  assert.notEqual((await concurrent).session, firstSession);
  console.log("Inline player: PASS (one window, start time, isolation, fullscreen, teardown, single use, clean reuse, concurrent isolation)");
  app.exit(0);
}
await writeFile(
  join(output, "main.cjs"),
  `(${check})();setTimeout(()=>require('electron').app.exit(1),15000);process.on('unhandledRejection',e=>{console.error(e);require('electron').app.exit(1)});`,
);
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const background = require.resolve("./fixtures/background-electron.cjs");
const child = spawn(require("electron"), [background, join(output, "main.cjs")], {
  env,
  stdio: "inherit",
});
process.exitCode = await new Promise((resolve) =>
  child.on("exit", (code) => resolve(code ?? 1)),
);
