import { nativeText } from "./app-language";
import { app, BrowserWindow, dialog, ipcMain, powerMonitor } from "electron";
import { join } from "node:path";
import { createRequire } from "node:module";
import type { UpdateStatus } from "../../../packages/core/src/updates";

type Bridge = {
  start(): void;
  check(): void;
  checkBackground(): void;
  state(): Omit<UpdateStatus, "version" | "available"> & {
    pendingInstall: boolean;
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
  let promptedVersion: string | undefined;
  const hour = 60 * 60 * 1000;
  const startedAt = Date.now();
  let lastCheck: number | undefined;
  let scheduled: ReturnType<typeof setTimeout> | undefined;
  const schedule = (delay: number) => {
    clearTimeout(scheduled);
    scheduled = setTimeout(() => {
      backgroundCheck();
      schedule(hour);
    }, delay);
    scheduled.unref();
  };
  const backgroundCheck = () => {
    if (!bridge) return;
    const state = bridge.state();
    if (!state.automatic || !state.canCheck) return;
    // Record attempts too: a failed request must not cause a focus/retry storm.
    lastCheck = Date.now();
    try {
      bridge.checkBackground();
    } catch (cause) {
      console.error("Nomi background update check failed:", cause);
    }
  };
  const catchUp = () => {
    if (Date.now() - (lastCheck ?? startedAt) <= hour) return;
    const previous = lastCheck;
    backgroundCheck();
    if (lastCheck !== previous) schedule(hour);
  };
  if (bridge && !probeOnly) {
    schedule(bridge.state().knownVersion ? 0 : 30_000);
    app.on("browser-window-focus", catchUp);
    app.on("activate", catchUp);
    powerMonitor.on("resume", catchUp);
  }
  const install = async () => {
    if (preparing || !bridge) return;
    if (bridge.state().phase !== "ready" && !bridge.state().pendingInstall)
      throw Error("更新尚未准备好。");
    preparing = true;
    restartAfterDownload = false;
    saveError = "";
    try {
      const saved = await Promise.all(BrowserWindow.getAllWindows().map(flush));
      if (!saved.every(Boolean))
        throw Error("文稿尚未保存，更新已暂停。请保存后重试。");
      paused = false;
      confirmedInstall = true;
      if (bridge.state().pendingInstall) bridge.resume();
      else bridge.install();
    } catch (cause) {
      paused = true;
      saveError = cause instanceof Error ? cause.message : "保存失败，请重试。";
    } finally {
      preparing = false;
    }
  };
  // Background downloads stop at Sparkle's ready reply until the user agrees.
  const confirmRestart = async (version: string) => {
    const { response } = await dialog.showMessageBox({
      type: "info",
      message: nativeText(
        `Nomi ${version} is ready to install`,
        `Nomi ${version} 已准备好安装`,
      ),
      detail: nativeText(
        "Your notes will be saved before restarting.",
        "重启前会先保存文稿。",
      ),
      buttons: [
        nativeText("Restart and install", "重启并安装"),
        nativeText("Later", "稍后"),
      ],
      defaultId: 0,
      cancelId: 1,
    });
    const current = bridge?.state();
    if (
      response === 0 &&
      current?.phase === "ready" &&
      current.nextVersion === version &&
      !paused
    )
      await install();
  };
  // Sparkle's final relaunch gate catches edits made after the initial click.
  const poll = () => {
    if (!bridge) return;
    const state = bridge.state();
    if (["idle", "error", "up-to-date"].includes(state.phase ?? "")) {
      restartAfterDownload = false;
      confirmedInstall = false;
      promptedVersion = undefined;
      if (state.canCheck) requestedVersion = undefined;
    }
    if (state.phase === "available") {
      const requested =
        !!requestedVersion && requestedVersion === state.nextVersion;
      requestedVersion = undefined;
      if (requested || (state.automatic && state.automaticInstall)) {
        bridge.download();
        restartAfterDownload =
          requested && !(state.automatic && state.automaticInstall);
        paused = false;
        saveError = "";
      }
    }
    if (
      state.phase === "ready" &&
      !restartAfterDownload &&
      !paused &&
      !state.error &&
      !preparing &&
      state.nextVersion &&
      promptedVersion !== state.nextVersion
    ) {
      promptedVersion = state.nextVersion;
      void confirmRestart(state.nextVersion).catch((cause) =>
        console.error("Nomi update prompt failed:", cause),
      );
    }
    if (
      !preparing &&
      !paused &&
      ((confirmedInstall && state.pendingInstall) ||
        (restartAfterDownload && state.phase === "ready"))
    )
      void install();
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
      version: app.getVersion(),
      available: !!bridge,
      ...state,
      ...(cached
        ? { phase: "available" as const, nextVersion: state.knownVersion }
        : {}),
      ...(preparing || (restartAfterDownload && state?.phase === "ready")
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
    if (bridge.state().canCheck) {
      lastCheck = Date.now();
      schedule(hour);
      bridge.check();
    }
    // The sidebar remains visible if a session is already downloading/ready.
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
          restartAfterDownload = !(state.automatic && state.automaticInstall);
        } else if (
          state.knownVersion &&
          ["idle", "checking", "error"].includes(state.phase ?? "")
        ) {
          // A cached badge has no live Sparkle reply. Revalidate before accepting the download.
          requestedVersion = state.knownVersion;
          if (state.canCheck) check();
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
