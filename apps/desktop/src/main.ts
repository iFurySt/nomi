import { registerReadingExport } from "./reading-export";
import { registerPublishing } from "./publishing";
import { DesktopDiagnostics } from "../../../packages/host/src/desktop-diagnostics";
import { nativeText, setAppLanguage, systemLocale } from "./app-language";
import { version as buildVersion } from "../package.json";
import { configurePlayerHost, registerPreviews } from "./preview";
import { registerCloudSync, type CloudSyncClient } from "./cloud-sync";
import { registerAutomation } from "./automation";
import { translationPanel } from "./translation";
import { registerSearchTokenizer } from "./search-tokenizer";
import { loadShortcuts, registerShortcuts } from "./shortcuts";
import { setupUpdates } from "./updates";
import {
  configureContentLinks,
  configureWindowInput,
  localizeMenuRoles,
  viewMenu,
} from "./window-policy";
import { createDesktopDocuments, type DesktopDocuments } from "./document-client";
import { registerDocumentStorage } from "./document-ipc";
import { defaultDataDir } from "../../../packages/host/src/data-path";
import { ChatGPTHost } from "../../../packages/host/src/chatgpt";
import { ChatGPTStore } from "../../../packages/host/src/chatgpt-store";
import {
  chatGPTMethods,
  type ChatGPTMethod,
} from "../../../packages/core/src/chatgpt";
import {
  app,
  dialog,
  BrowserWindow,
  ipcMain,
  session,
  Menu,
  nativeImage,
  shell,
} from "electron";
import { join, sep, basename } from "node:path";
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  realpathSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL, fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

import {
  isAppExternalURL,
  isAuthReturnURL,
} from "../../../packages/core/src/app-links";
import { allowsClipboardWrite } from "../../../packages/host/src/renderer-permissions";
const developmentApp = process.env.NOMI_DEV_APP === "1" || !app.isPackaged;
const applicationName = developmentApp ? "Nomi(Dev)" : "Nomi";
// The macOS development launcher is reused across Nomi releases.
const applicationVersion = developmentApp ? buildVersion : app.getVersion();
app.setName(applicationName);
// Set before requesting the single-instance lock or creating Chromium sessions.
if (developmentApp) {
  app.setPath("userData", join(app.getPath("appData"), "Nomi(Dev)"));
}
const devUrl = process.env.NOMI_DEV_URL;
const updateSmoke = process.argv.includes("--update-smoke");
const smoke = process.argv.includes("--smoke") || updateSmoke;
const backgroundLaunch = (argv: string[]) =>
  developmentApp && process.platform === "darwin" && argv.includes("--background");
if (smoke) {
  if (process.platform === "darwin") app.setActivationPolicy("prohibited");
  app.on("browser-window-focus", () => {
    console.error("Desktop smoke took native window focus.");
    app.exit(1);
  });
}
// Hosted macOS runners may not expose EGL; keep screenshot checks available.
if (smoke && process.env.CI) app.disableHardwareAcceleration();
if (devUrl && devUrl !== "http://127.0.0.1:5173") {
  throw new Error("NOMI_DEV_URL must be the local Nomi development server.");
}
// Smoke checks use a disposable profile, never the user's desktop workspace.
const smokeProfile = smoke
  ? mkdtempSync(join(tmpdir(), "nomi-smoke-"))
  : undefined;
if (smokeProfile) {
  app.setPath("userData", smokeProfile);
  app.once("quit", () => {
    try {
      rmSync(smokeProfile, { recursive: true, force: true });
    } catch {
      /* OS may retain a cache handle until exit. */
    }
  });
}

// A normal installation owns one renderer profile and ChatGPT connection.
// Smoke uses its disposable userData and must not activate the user's window.
const primaryInstance = smoke || app.requestSingleInstanceLock();
const diagnostics = new DesktopDiagnostics(
  join(app.getPath("userData"), "diagnostics"),
  applicationVersion,
);
if (primaryInstance && !smoke) {
  diagnostics.start();
  app.once("quit", () => {
    diagnostics.stop();
    diagnostics.record("quit.final");
  });
}
if (!primaryInstance) app.quit();
else
  app.on("second-instance", (_event, argv) => {
    if (backgroundLaunch(argv)) return;
    const window = BrowserWindow.getAllWindows()[0];
    if (window) {
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
    } else if (app.isReady()) void createWindow().catch(failStartup);
  });

function focusNomi() {
  const window = BrowserWindow.getAllWindows()[0];
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
  app.focus({ steal: true });
}
app.on("open-url", (event, url) => {
  event.preventDefault();
  if (
    (isAuthReturnURL(url) &&
      url === `${developmentApp ? "nomi-dev" : "nomi"}://auth/complete`) ||
    url === `${developmentApp ? "nomi-dev" : "nomi"}://account/complete`
  ) {
    if (app.isReady()) focusNomi();
    else void app.whenReady().then(focusNomi);
  }
});

let documentStore: DesktopDocuments | undefined;
const pendingPackages: string[] = [];
let openingPackage = false;
app.on("open-file", (event, path) => {
  event.preventDefault();
  pendingPackages.push(path);
  void drainPackages();
});
async function drainPackages() {
  if (!documentStore || openingPackage || !BrowserWindow.getAllWindows().length)
    return;
  openingPackage = true;
  try {
    while (pendingPackages.length) {
      const path = pendingPackages.shift()!;
      try {
        if (!path.endsWith(".nomi"))
          throw Error(
            nativeText("Choose a .nomi note package.", "请选择 .nomi 文稿包。"),
          );
        const windows = BrowserWindow.getAllWindows();
        if (
          (await Promise.all(windows.map(flushWindowDocuments))).some(
            (ok) => !ok,
          )
        )
          throw Error(
            nativeText(
              "Save your notes before opening a package.",
              "请先保存当前文稿，再打开文件包。",
            ),
          );
        const owner = windows[0];
        let found = await documentStore.locatePackage(path);
        if (!found) {
          const answer = await dialog.showMessageBox(owner, {
            type: "question",
            message: nativeText(
              "Import this package into your notes library?",
              "将这份文稿包导入文稿库？",
            ),
            detail: nativeText(
              "An editable copy will include its subnotes and attachments. The original package will stay in place.",
              "将创建可编辑的独立副本，包含子文稿和附件。原文件包保持不变。",
            ),
            buttons: [
              nativeText("Import a copy", "导入独立副本"),
              nativeText("Cancel", "取消"),
            ],
            defaultId: 0,
            cancelId: 1,
          });
          if (answer.response !== 0) continue;
          const noteId = await documentStore.importPackage(path);
          found = {
            profile: "local-device",
            documentId: "document.home",
            noteId,
          };
        }
        if (found.profile !== "local-device")
          throw Error(
            nativeText(
              "Switch to the local profile that owns this note first.",
              "请先切换到该文稿所属的本机身份。",
            ),
          );
        const hash = found.noteId
          ? "/notes?note=" + encodeURIComponent(found.noteId)
          : "/canvas";
        if (devUrl) await owner.loadURL(devUrl + "#" + hash);
        else
          await owner.loadFile(join(__dirname, "../../web/dist/index.html"), {
            hash,
          });
        owner.show();
        owner.focus();
        app.addRecentDocument(path);
      } catch (error) {
        await dialog.showMessageBox({
          type: "error",
          message: nativeText(
            "Couldn’t open the note package",
            "无法打开文稿包",
          ),
          detail: (error as Error).message,
        });
      }
    }
  } finally {
    openingPackage = false;
  }
}
async function choosePackage() {
  const result = await dialog.showOpenDialog({
    title: nativeText("Open Nomi note package", "打开 Nomi 文稿包"),
    properties: ["openFile", "openDirectory"],
    filters: [
      { name: nativeText("Nomi notes", "Nomi 文稿"), extensions: ["nomi"] },
    ],
  });
  if (!result.canceled && result.filePaths[0]) {
    pendingPackages.push(result.filePaths[0]);
    await drainPackages();
  }
}
let chatGPTHost: ChatGPTHost;
let cloudSync: CloudSyncClient;
let automation: Awaited<ReturnType<typeof registerAutomation>> | undefined;
let quitting = false;
let quitPrepared = false;
async function flushWindowDocuments(window: BrowserWindow): Promise<boolean> {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return true;
  try {
    return await window.webContents.executeJavaScript(`(async () => {
      const writes = [];
      window.dispatchEvent(new CustomEvent('nomi-flush-documents', {detail: {waitUntil: promise => writes.push(promise)}}));
      return Promise.race([
        Promise.all(writes).then(results => results.every(Boolean)),
        new Promise(resolve => setTimeout(() => resolve(false), 5000)),
      ]);
    })()`);
  } catch {
    return false;
  }
}
app.on("before-quit", (event) => {
  if (quitPrepared || !documentStore) return;
  event.preventDefault();
  if (quitting) return;
  quitting = true;
  void (async () => {
    const windows = BrowserWindow.getAllWindows();
    const saved = await diagnostics.trace("quit.flush", () =>
      Promise.all(windows.map(flushWindowDocuments)),
    );
    if (saved.some((value) => !value)) {
      diagnostics.record("quit.veto");
      quitting = false;
      windows.find((_, i) => !saved[i])?.focus();
      return;
    }
    quitPrepared = true;
    app.quit();
  })();
});
// All windows are closed. No late keystrokes or IPC can race the final save.
// Keep Node's loop alive until admitted writes and handle callbacks settle.
let draining = false;
let drained = false;
app.on("will-quit", (event) => {
  if (drained || !documentStore) return;
  event.preventDefault();
  if (draining) return;
  draining = true;
  void Promise.allSettled([
    diagnostics.trace("quit.automation", () => automation?.dispose()),
    diagnostics.trace("quit.sync", () => cloudSync?.dispose()),
    diagnostics.trace("quit.documents", () => documentStore?.dispose()),
    diagnostics.trace("quit.chat", () => chatGPTHost?.dispose()),
  ]).then((results) => {
    if (results.some((result) => result.status === "rejected"))
      console.error("Nomi could not close all background services cleanly.");
    // Promise microtasks can run inside Electron's will-quit dispatch.
    // Re-enter only after the native cancellation has unwound.
    setImmediate(() => {
      diagnostics.record("quit.ready");
      drained = true;
      app.quit();
    });
  });
});
async function createWindow(startHidden = false) {
  const window = new BrowserWindow({
    show: !smoke && !startHidden,
    title: applicationName,
    icon: join(__dirname, "brand/app-icon.png"),
    width: 1360,
    height: 1000,
    minWidth: 480,
    minHeight: 600,
    backgroundColor: "#f9f9f9",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    ...(process.platform === "darwin"
      ? { trafficLightPosition: { x: 14, y: 13 } }
      : {}),
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
      devTools: developmentApp,
      backgroundThrottling: !smoke,
    },
  });
  if (startHidden && !smoke) {
    // Only an intentional activation (e.g. a Dock click) reveals the workspace.
    const reveal = () => {
      if (!window.isVisible()) window.show();
    };
    app.once("activate", reveal);
    window.once("closed", () => app.off("activate", reveal));
  }
  configurePlayerHost(window.webContents);
  configureWindowInput(window.webContents);
  configureContentLinks(
    window.webContents,
    devUrl ? new URL(devUrl).href : pathToFileURL(join(__dirname, "../../web/dist/index.html")).href,
    (url) => shell.openExternal(url),
  );
  if (developmentApp)
    window.on("page-title-updated", (event) => {
      event.preventDefault();
      window.setTitle(applicationName);
    });
  let closePrepared = false,
    closePending = false;
  window.on("close", (event) => {
    if (quitPrepared || closePrepared) return;
    event.preventDefault();
    if (closePending) return;
    closePending = true;
    void flushWindowDocuments(window).then((saved) => {
      closePending = false;
      if (saved && !window.isDestroyed()) {
        closePrepared = true;
        window.close();
      } else if (!window.isDestroyed()) window.focus();
    });
  });
  window.webContents.on("destroyed", () => chatGPTHost?.cancelPending(true));
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isAppExternalURL(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  const restrictNavigation = (event: Electron.Event, url: string) => {
    const current = window.webContents.getURL().split("#")[0];
    if (url.split("#")[0] !== current) event.preventDefault();
  };
  window.webContents.on("will-navigate", restrictNavigation);
  window.webContents.on("will-redirect", restrictNavigation);
  window.on("unresponsive", () => diagnostics.record("renderer.unresponsive"));
  window.on("responsive", () => diagnostics.record("renderer.responsive"));
  window.webContents.on("render-process-gone", (_event, details) => {
    diagnostics.record("renderer.gone");
    console.error(`Nomi renderer stopped: ${details.reason}`);
    if (smoke) app.exit(1);
  });
  if (devUrl) await window.loadURL(devUrl);
  else await window.loadFile(join(__dirname, "../../web/dist/index.html"));
  return window;
}

async function verifyDesktop(window: BrowserWindow) {
  const [minWidth, minHeight] = window.getMinimumSize();
  if (minWidth !== 480 || minHeight !== 600)
    throw Error("Unexpected desktop window minimum size");
  const result = await window.webContents.executeJavaScript(`(async () => {
    const waitFor = async check => {const deadline=Date.now()+6000; while(!check()) {if(Date.now()>deadline) throw Error('Renderer did not settle: '+check); await new Promise(r=>setTimeout(r,20));}};
    const sync = await window.nomiDesktop.requestSync('status');
    if (sync.enabled !== false || sync.error) throw Error('Expected a fresh local sync profile');
    await waitFor(() => document.querySelector('.library-new'));
    document.querySelector('a[href="#/canvas"]').click();
    await waitFor(() => document.querySelector('.canvas-workspace'));
    const updates = await window.nomiDesktop.requestUpdates('status');
    const runtime = await window.nomiDesktop.getRuntimeInfo();
    if (runtime.version !== ${JSON.stringify(buildVersion)} || updates.version !== runtime.version)
      throw Error('Desktop version does not match the current build');
    if (${updateSmoke} && !updates.available) throw Error('Sparkle startup failed: '+updates.reason);
    const links = [...document.querySelectorAll('.library-home a,.library-destinations a')].map(a=>a.getAttribute('href'));
    const expectedLinks = runtime.platform === 'darwin' ? ['#/canvas'] : ['#/notes', '#/canvas'];
    if(JSON.stringify(links) !== JSON.stringify(expectedLinks)) throw Error('Unexpected main navigation');
    if(window.nomiDesktop.requestData || window.nomiDesktop.requestArena) throw Error('Legacy IPC exposed');
    document.querySelector('.window-navigation > button').click();
    await waitFor(()=>document.querySelector('article.writing-article .tiptap'));
    const safeToRestart = () => window.dispatchEvent(new Event('nomi-before-auto-update', {cancelable:true}));
    await waitFor(safeToRestart);
    window.dispatchEvent(new CompositionEvent('compositionstart'));
    if (safeToRestart()) throw Error('Automatic update ignored input composition');
    window.dispatchEvent(new CompositionEvent('compositionend'));
    if (!safeToRestart()) throw Error('Automatic update stayed blocked after composition');
    const editor = document.querySelector('.writing-article');
    const toggle = document.querySelector('.sidebar-toggle button');
    if(toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
    await waitFor(()=>getComputedStyle(document.querySelector('.notes-library')).display !== 'none');
    toggle.click();
    await waitFor(()=>getComputedStyle(document.querySelector('.notes-library')).display === 'none');
    if(editor !== document.querySelector('.writing-article')) throw Error('Fold remounted editor');
    toggle.click();
    await waitFor(()=>getComputedStyle(document.querySelector('.notes-library')).display !== 'none');
    location.hash='/settings';
    await waitFor(()=>document.querySelector('.settings-content'));
    if(document.querySelector('a[href="#/settings/storage"]')) throw Error('Data settings exposed');
    location.hash='/stocks';
    await waitFor(()=>document.querySelector('.notes-library'));
    if(location.hash !== '#/notes') throw Error('Legacy route must fall back to Notes');
    return {updates,navigation:links,sidebar:true,legacyRouteFallback:true,desktop:runtime.kind};
  })()`);
  const output = smokeProfile
    ? join(smokeProfile, "verification")
    : join(__dirname, "../../../.artifacts");
  mkdirSync(output, { recursive: true });
  // Wait for the last route/theme transition to paint before taking evidence.
  await window.webContents.executeJavaScript(`(() => {
    const still = document.createElement('style');
    still.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}';
    document.head.append(still);
  })()`);
  await delay(180);
  await window.webContents.executeJavaScript(
    "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))",
  );
  const screenshot = await window.webContents.capturePage();
  if (
    screenshot.isEmpty() ||
    window.isVisible() ||
    window.isFocused() ||
    (process.platform === "darwin" && app.isActive())
  )
    throw Error("Expected a painted, hidden desktop smoke window");
  writeFileSync(join(output, "nomi-electron.png"), screenshot.toPNG());
  writeFileSync(
    join(output, "electron-smoke.json"),
    JSON.stringify(result, null, 2),
  );
  console.log(
    "Nomi desktop smoke passed: bundled renderer, isolated bridge, local assets.",
  );
  app.quit();
}

const smokeTimeout = smoke
  ? setTimeout(() => {
      console.error("Desktop smoke timed out.");
      app.exit(1);
    }, 15000)
  : undefined;
if (primaryInstance)
  void app
    .whenReady()
    .then(async () => {
      const iconPath = join(__dirname, "brand/app-icon.png");
      const brandIcon = nativeImage.createFromPath(iconPath);
      if (brandIcon.isEmpty()) throw Error("Nomi app icon is unavailable.");
      app.dock?.setIcon(brandIcon);
      app.setAboutPanelOptions({
        applicationName,
        applicationVersion,
        iconPath,
      });
      const updates = setupUpdates(
        devUrl ||
          pathToFileURL(join(__dirname, "../../web/dist/index.html")).href,
        flushWindowDocuments,
        app.isPackaged && !devUrl && (!smoke || updateSmoke) && !developmentApp,
        updateSmoke,
        applicationVersion,
        diagnostics,
      );

      let bindings = loadShortcuts();
      function installMenu(chinese: boolean) {
        const menu = Menu.buildFromTemplate([
          ...(process.platform === "darwin"
            ? [
                {
                  label: applicationName,
                  submenu: [
                    {
                      label: chinese
                        ? `关于 ${applicationName}`
                        : `About ${applicationName}`,
                      click: () => app.showAboutPanel(),
                    },
                    { type: "separator" as const },
                    {
                      label: chinese ? "设置…" : "Settings…",
                      accelerator: bindings.settings ?? undefined,
                      click: async () => {
                        const window =
                          BrowserWindow.getFocusedWindow() ??
                          BrowserWindow.getAllWindows()[0] ??
                          (await createWindow());
                        if (window.isMinimized()) window.restore();
                        window.show();
                        window.focus();
                        await window.webContents.executeJavaScript(
                          "location.hash = '/settings/general'",
                        );
                      },
                    },
                    {
                      label: chinese ? "检查更新…" : "Check for Updates…",
                      click: () => updates.check(),
                    },
                    {
                      id: "nomi-logout",
                      label: chinese ? "退出登录" : "Log Out",
                      click: async () => {
                        if (!cloudSync?.status?.account) return;
                        try {
                          await cloudSync.logout();
                          for (const window of BrowserWindow.getAllWindows())
                            window.webContents.send("nomi:account-changed");
                        } catch {
                          void dialog.showMessageBox({
                            type: "error",
                            message: nativeText(
                              "Couldn’t log out. Try again.",
                              "退出登录失败，请重试。",
                            ),
                          });
                        }
                      },
                    },
                    { type: "separator" as const },
                    { role: "services" as const },
                    { type: "separator" as const },
                    { role: "hide" as const },
                    { role: "hideOthers" as const },
                    { role: "unhide" as const },
                    { type: "separator" as const },
                    { role: "quit" as const },
                  ],
                },
              ]
            : []),
          {
            label: chinese ? "文件" : "File",
            submenu: [
              {
                label: chinese ? "打开文稿包…" : "Open Note Package…",
                accelerator: bindings["open-package"] ?? undefined,
                click: () => {
                  void choosePackage();
                },
              },
              { role: "close" },
            ],
          },
          { role: "editMenu", label: chinese ? "编辑" : "Edit" },
          { ...viewMenu(developmentApp), label: chinese ? "显示" : "View" },
          { role: "windowMenu", label: chinese ? "窗口" : "Window" },
        ]);
        localizeMenuRoles(menu, chinese, applicationName);
        const logout = menu.getMenuItemById("nomi-logout");
        if (logout) {
          menu.items[0].submenu?.on("menu-will-show", () => {
            const status = cloudSync?.status;
            logout.enabled = !!status?.account && status.phase !== "auth";
          });
        }
        Menu.setApplicationMenu(menu);
      }
      ipcMain.handle("nomi:system-locale", systemLocale);
      let chineseMenu = /^zh(?:-|$)/i.test(systemLocale());
      installMenu(chineseMenu);
      ipcMain.on("nomi:menu-language", (event, language: unknown) => {
        if (
          !BrowserWindow.fromWebContents(event.sender) ||
          event.senderFrame !== event.sender.mainFrame ||
          (language !== "en" && language !== "zh-Hans")
        )
          return;
        setAppLanguage(language);
        const chinese = language === "zh-Hans";
        if (chinese !== chineseMenu) {
          chineseMenu = chinese;
          installMenu(chinese);
        }
      });
      session.defaultSession.setPermissionRequestHandler(
        (contents, permission, callback, details) =>
          callback(
            allowsClipboardWrite(permission, {
              ...details,
              mainFrameUrl: contents.mainFrame.url,
              expectedUrl:
                devUrl ||
                pathToFileURL(join(__dirname, "../../web/dist/index.html"))
                  .href,
            }),
          ),
      );
      session.defaultSession.setPermissionCheckHandler(
        (contents, permission, _origin, details) =>
          !!contents &&
          allowsClipboardWrite(permission, {
            ...details,
            mainFrameUrl: contents.mainFrame.url,
            expectedUrl:
              devUrl ||
              pathToFileURL(join(__dirname, "../../web/dist/index.html")).href,
          }),
      );
      const assetRoot = realpathSync(join(__dirname, "../../web/dist"));
      session.defaultSession.webRequest.onBeforeRequest(
        { urls: ["<all_urls>"] },
        (details, callback) => {
          let allowed = false;
          try {
            const target = new URL(details.url);
            if (
              devUrl &&
              ["http://127.0.0.1:5173", "ws://127.0.0.1:5173"].includes(
                target.origin,
              )
            )
              allowed = true;
            else if (!devUrl && target.protocol === "file:") {
              const path = realpathSync(fileURLToPath(target));
              allowed =
                path.startsWith(assetRoot + sep) &&
                !path.split(sep).includes("chatgpt") &&
                !basename(path).startsWith("nomi-vault.") &&
                !/\.sqlite(?:-wal|-shm)?$/.test(path);
            } else if (target.protocol === "data:") allowed = true;
          } catch {
            /* Invalid or out-of-scope resources remain denied. */
          }
          callback({ cancel: !allowed });
        },
      );
      const documents = createDesktopDocuments(
        join(app.getPath("userData"), "document-directory.json"),
        smokeProfile
          ? join(smokeProfile, "Documents", "Nomi")
          : join(app.getPath("documents"), applicationName),
        diagnostics,
      );
      documentStore = documents;
      const firstDocumentRead = registerDocumentStorage(
        documents,
        devUrl ||
          pathToFileURL(join(__dirname, "../../web/dist/index.html")).href,
        flushWindowDocuments,
      );
      ipcMain.handle("nomi:runtime-info", () => ({
        kind: "desktop",
        version: applicationVersion,
        platform: process.platform,
      }));
      chatGPTHost = new ChatGPTHost(
        new ChatGPTStore(
          smokeProfile
            ? join(smokeProfile, "data")
            : developmentApp
              ? join(app.getPath("userData"), "data")
              : defaultDataDir(),
        ),
        (url) => shell.openExternal(url),
        undefined,
        undefined,
        undefined,
        developmentApp,
      );
      ipcMain.handle(
        "nomi:chatgpt",
        async (event, method: ChatGPTMethod, params?: unknown) => {
          const frame = event.senderFrame;
          const url = frame?.url.split("#")[0];
          const expected =
            devUrl ||
            pathToFileURL(join(__dirname, "../../web/dist/index.html")).href;
          if (
            frame !== event.sender.mainFrame ||
            (devUrl
              ? url !== expected && url !== expected + "/"
              : url !== expected) ||
            !chatGPTMethods.includes(method)
          )
            return { ok: false, error: "ChatGPT access denied." };
          try {
            const value = await chatGPTHost.request(method, params, (delta) => {
              if (
                !event.sender.isDestroyed() &&
                event.senderFrame === event.sender.mainFrame
              )
                event.sender.send("nomi:chatgpt-delta", delta);
            });
            if (method === "signIn") focusNomi();
            return { ok: true, value };
          } catch (error) {
            if (method === "signIn") focusNomi();
            return {
              ok: false,
              error:
                error instanceof Error
                  ? error.message
                  : "ChatGPT request failed.",
            };
          }
        },
      );
      const expectedURL =
        devUrl ||
        pathToFileURL(join(__dirname, "../../web/dist/index.html")).href;
      registerReadingExport(documents, expectedURL, flushWindowDocuments);
      registerPublishing(documents, expectedURL, flushWindowDocuments);
      registerSearchTokenizer(expectedURL);
      registerPreviews(expectedURL);
      let translate: (() => void) | undefined;
      if (process.platform === "darwin" && !smoke) {
        const open = translationPanel(expectedURL, chatGPTHost, async (page) => {
          const owner =
            BrowserWindow.getAllWindows()[0] ?? (await createWindow());
          focusNomi();
          await owner.webContents.executeJavaScript(
            page === "translate"
              ? "location.hash = '/settings/translate'"
              : "location.hash = '/settings/chatgpt'",
          );
        });
        translate = () => {
          void open();
        };
      }
      registerShortcuts(
        expectedURL,
        bindings,
        (next) => {
          bindings = next;
          installMenu(chineseMenu);
        },
        translate,
      );
      const startSync = registerCloudSync(
        documents,
        expectedURL,
        flushWindowDocuments,
        firstDocumentRead,
        applicationVersion,
      );
      const window = await createWindow(backgroundLaunch(process.argv));
      await drainPackages();
      if (quitPrepared) return;
      automation = await registerAutomation(
        documents,
        expectedURL,
        !smoke && process.platform !== "win32"
          ? {
              home: app.getPath("home"),
              command: developmentApp ? "nomi-dev" : "nomi",
            }
          : undefined,
      );
      if (quitPrepared) return automation.dispose();
      cloudSync = await startSync(automation.invoke);
      if (quitPrepared) return cloudSync?.dispose();
      if (smoke) await verifyDesktop(window);
      if (smokeTimeout) clearTimeout(smokeTimeout);
      app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0)
          void createWindow().catch(failStartup);
      });
    })
    .catch(failStartup);
function failStartup(error: unknown) {
  console.error("Nomi could not start:", error);
  app.exit(1);
}
app.on("window-all-closed", () => {
  if (process.platform !== "darwin" || smoke) app.quit();
});
