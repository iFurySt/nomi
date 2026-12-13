import type { DesktopDiagnostics } from "../../../packages/host/src/desktop-diagnostics";
import { nativeText, usesChinese } from "./app-language";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  net,
  powerMonitor,
} from "electron";
import { join } from "node:path";
import { createRequire } from "node:module";
import type { UpdateStatus } from "../../../packages/core/src/updates";

type Bridge = {
  start(): void;
  check(): void;
  present(chinese: boolean): void;
  checkBackground(): void;
  state(): Omit<UpdateStatus, "version" | "available"> & {
    pendingInstall: boolean;
    presenting: boolean;
    installRequested: boolean;
  };
  automatic(enabled: boolean): void;
  automaticInstall(enabled: boolean): void;
  download(): void;
  install(): void;
  cancel(): void;
  resume(): void;
};
export function setupUpdates(
  expectedURL: string,
  flush: (window: BrowserWindow) => Promise<boolean>,
  enabled: boolean,
  probeOnly = false,
  applicationVersion = app.getVersion(),
  diagnostics?: DesktopDiagnostics,
) {
  let bridge: Bridge | undefined;
  let error = "";
  if (enabled && process.platform === "darwin") {
    try {
      bridge = createRequire(__filename)(
        join(process.resourcesPath, "sparkle.node"),
      ) as Bridge;
      bridge.start();
    } catch (cause) {
      bridge = undefined;
      error = cause instanceof Error ? cause.message : "更新服务不可用";
      console.error("Nomi updater could not initialize:", error);
    }
  }
  let preparing = false;
  let paused = false;
  let saveError = "";
  // An explicit manual download can authorize restart for this session only.
  let restartAfterDownload = false;
  let requestedVersion: string | undefined;
  let confirmedInstall = false;
  let waitingForCheck = false;
  let automaticRestart = false;
  let lastProgress = "";
  const canAutoRestart = () => {
    const state = bridge?.state();
    return (
      state?.automatic &&
      state.automaticInstall &&
      (state.pendingInstall || (state.phase === "ready" && !state.presenting))
    );
  };
  const checkInterval = 15 * 60_000;
  const catchUpAfter = 5 * 60_000;
  let online = !!bridge && !probeOnly && net.isOnline();
  const startedAt = Date.now();
  let lastCheck: number | undefined;
  let scheduled: ReturnType<typeof setTimeout> | undefined;
  const schedule = (delay: number) => {
    clearTimeout(scheduled);
    scheduled = setTimeout(() => {
      scheduled = undefined;
      backgroundCheck();
      if (!scheduled) schedule(checkInterval);
    }, delay);
    scheduled.unref();
  };
  const backgroundCheck = () => {
    if (!bridge) return;
    online = net.isOnline();
    if (!online) return;
    const state = bridge.state();
    if (!state.automatic || !state.canCheck || state.presenting) return;
    // Record attempts too: a failed request must not cause a focus/retry storm.
    lastCheck = Date.now();
    schedule(checkInterval);
    try {
      bridge.checkBackground();
    } catch (cause) {
      console.error("Nomi background update check failed:", cause);
    }
  };
  const catchUp = () => {
    if (Date.now() - (lastCheck ?? startedAt) > catchUpAfter) backgroundCheck();
  };
  if (bridge && !probeOnly) {
    schedule(bridge.state().knownVersion ? 0 : 30_000);
    app.on("browser-window-focus", catchUp);
    app.on("activate", catchUp);
    powerMonitor.on("resume", catchUp);
  }
  const install = async (automatic = false) => {
    if (preparing || !bridge) return;
    if (bridge.state().phase !== "ready" && !bridge.state().pendingInstall)
      throw Error("更新尚未准备好。");
    preparing = true;
    restartAfterDownload = false;
    saveError = "";
    try {
      const windows = BrowserWindow.getAllWindows();
      // An unattended update must wait for autosave and composition to finish.
      if (automatic) {
        const clean = await Promise.all(
          windows.map((window) =>
            window.webContents.executeJavaScript(
              "document.readyState === 'complete' && window.dispatchEvent(new Event('nomi-before-auto-update', {cancelable:true}))",
            ),
          ),
        );
        if (!clean.every(Boolean) || !canAutoRestart()) return;
      }
      const saved = await Promise.all(windows.map(flush));
      if (!saved.every(Boolean))
        throw Error("文稿尚未保存，更新已暂停。请保存后重试。");
      if (automatic && !canAutoRestart()) return;
      paused = false;
      automaticRestart = automatic;
      confirmedInstall = true;
      diagnostics?.record(automatic ? "update.auto" : "update.manual");
      if (bridge.state().pendingInstall) bridge.resume();
      else bridge.install();
    } catch (cause) {
      diagnostics?.record("update.failed");
      paused = true;
      saveError = cause instanceof Error ? cause.message : "保存失败，请重试。";
    } finally {
      preparing = false;
    }
  };
  // The menu can join a background check, an existing offer or an active download.
  const startCheck = () => {
    lastCheck = Date.now();
    schedule(checkInterval);
    bridge?.check();
  };
  const poll = () => {
    if (!bridge) return;
    // Use the existing status poll even when no renderer window is open.
    const wasOnline = online;
    online = net.isOnline();
    if (!wasOnline && online) backgroundCheck();
    const state = bridge.state();
    const progress = [
      state.phase,
      state.progress,
      state.presenting,
      state.automaticInstall,
      state.lastCheckedAt,
      paused,
    ].join("/");
    if (progress !== lastProgress) {
      lastProgress = progress;
      for (const window of BrowserWindow.getAllWindows())
        window.webContents.send("nomi:update-changed");
    }
    if (waitingForCheck) {
      if (
        !state.presenting ||
        state.phase === "available" ||
        state.phase === "ready"
      )
        waitingForCheck = false;
      else if (state.canCheck) {
        waitingForCheck = false;
        startCheck();
        return;
      }
    }
    if (["idle", "error", "up-to-date"].includes(state.phase ?? "")) {
      restartAfterDownload = false;
      confirmedInstall = false;
      automaticRestart = false;
      paused = false;
      if (state.canCheck) requestedVersion = undefined;
    }
    const automatic = state.automatic && state.automaticInstall;
    if (state.phase === "available" && !state.presenting) {
      const requested =
        !!requestedVersion && requestedVersion === state.nextVersion;
      requestedVersion = undefined;
      if (requested || automatic) {
        bridge.download();
        restartAfterDownload = requested;
        paused = false;
        saveError = "";
      }
    }
    if (preparing || paused || state.error) return;
    if (confirmedInstall && state.pendingInstall) {
      if (!automaticRestart || automatic) void install(automaticRestart);
    } else if (state.phase === "ready" && !state.presenting) {
      if (restartAfterDownload || state.installRequested) void install();
      else if (automatic) void install(true);
    }
  };
  const timer = bridge && !probeOnly ? setInterval(poll, 250) : undefined;
  timer?.unref();
  app.once("will-quit", () => {
    clearInterval(timer);
    clearTimeout(scheduled);
    app.removeListener("browser-window-focus", catchUp);
    app.removeListener("activate", catchUp);
    powerMonitor.removeListener("resume", catchUp);
  });
  const status = (): UpdateStatus => {
    const state = bridge?.state();
    const cached =
      state?.knownVersion &&
      (state.phase === "idle" || state.phase === "checking");
    return {
      version: applicationVersion,
      available: !!bridge,
      ...state,
      ...(cached
        ? { phase: "available" as const, nextVersion: state.knownVersion }
        : {}),
      ...(preparing ||
      ((restartAfterDownload || state?.installRequested) &&
        state?.phase === "ready")
        ? { phase: "installing" as const }
        : {}),
      ...(paused ? { phase: "ready" as const, error: saveError } : {}),
      reason: bridge
        ? undefined
        : error ||
          (!enabled
            ? nativeText(
                "Automatic updates are disabled in development builds.",
                "开发版本不执行自动更新",
              )
            : nativeText(
                "Automatic updates are unavailable on this platform.",
                "此平台暂不支持自动更新",
              )),
    };
  };
  const check = () => {
    if (!bridge) {
      void dialog.showMessageBox({
        type: "info",
        message: nativeText("Couldn’t check for updates", "无法检查更新"),
        detail: status().reason,
      });
      return;
    }
    const state = bridge.state();
    if (
      paused ||
      (state.pendingInstall && automaticRestart && !canAutoRestart()) ||
      (state.phase === "ready" && state.error)
    ) {
      void dialog
        .showMessageBox({
          type: "info",
          message: nativeText("Update ready to install", "更新已准备好安装"),
          detail: saveError || state.error || undefined,
          buttons: [
            nativeText("Restart and Update", "重启并更新"),
            nativeText("Later", "稍后"),
          ],
          cancelId: 1,
        })
        .then(({ response }) => {
          const current = bridge?.state();
          if (
            response === 0 &&
            (current?.pendingInstall || current?.phase === "ready")
          )
            void install();
        });
      return;
    }
    requestedVersion = undefined;
    bridge.present(usesChinese());
    if (
      [
        "available",
        "downloading",
        "extracting",
        "ready",
        "installing",
        "checking",
      ].includes(state.phase ?? "")
    )
      return;
    waitingForCheck = !state.canCheck;
    if (state.canCheck) startCheck();
  };
  ipcMain.handle(
    "nomi:updates",
    async (event, method: unknown, value?: unknown) => {
      const frame = event.senderFrame;
      if (
        frame !== event.sender.mainFrame ||
        frame?.url.split("#")[0] !== expectedURL
      )
        throw Error("Update access denied.");
      if (method === "status") return status();
      if (method === "check") check();
      else if (
        (method === "automatic" || method === "automaticInstall") &&
        typeof value === "boolean" &&
        bridge
      ) {
        bridge[method](value);
        if (method === "automaticInstall" && value && bridge.state().automatic)
          backgroundCheck();
      } else if (method === "download" && bridge) {
        const state = bridge.state();
        if (state.phase === "available") {
          bridge.download();
          restartAfterDownload = true;
        } else if (
          state.knownVersion &&
          ["idle", "checking", "error"].includes(state.phase ?? "")
        ) {
          // A cached badge has no live Sparkle reply. Revalidate before accepting the download.
          requestedVersion = state.knownVersion;
          if (state.canCheck) startCheck();
        } else throw Error("Not available to download.");

        paused = false;
        saveError = "";
      } else if (method === "install" && bridge) await install();
      else if (method === "cancel" && bridge) {
        requestedVersion = undefined;
        bridge.cancel();
        restartAfterDownload = false;
      } else throw Error("Unknown update operation.");
      return status();
    },
  );
  return { check, status };
}
