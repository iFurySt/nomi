export type UpdatePhase =
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "extracting"
  | "ready"
  | "installing"
  | "error";
export type UpdateAction =
  | "status"
  | "check"
  | "automatic"
  | "automaticInstall"
  | "download"
  | "install"
  | "cancel";
export interface UpdateStatus {
  version: string;
  available: boolean;
  canCheck?: boolean;
  automatic?: boolean;
  automaticInstall?: boolean;
  knownVersion?: string;
  lastCheckedAt?: number; // Sparkle check time in Unix milliseconds.
  reason?: string;
  phase?: UpdatePhase;
  nextVersion?: string;
  progress?: number;
  cancellable?: boolean;
  error?: string;
}
export function updateLabel(
  status: UpdateStatus | undefined = undefined,
  translate: (message: string, ...values: (string | number)[]) => string = (
    message,
    value,
  ) => (value === undefined ? message : message.replace("{0}", String(value))),
): string {
  switch (status?.phase) {
    case "checking":
      return translate("正在检查更新…");
    case "up-to-date":
      return translate("已是最新版本");
    case "available":
      return translate(
        "发现新版本{0}，点击下载",
        status.nextVersion ? " " + status.nextVersion : "",
      );
    case "downloading":
      return status.progress === undefined
        ? translate("正在下载更新…")
        : translate("正在下载更新 {0}%", Math.floor(status.progress * 100));
    case "extracting":
      return translate("正在准备更新…");
    case "ready":
      return translate("更新已下载，重启生效");
    case "installing":
      return translate("正在保存文稿并重启…");
    case "error":
      return translate(status.error || "更新失败，请重试");
    default:
      return translate(status?.reason || "检查更新");
  }
}
