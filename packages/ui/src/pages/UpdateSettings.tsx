import { SettingGroup } from "./SettingGroup";
import { useLanguage } from "../i18n/language";
import { updateLabel } from "@nomi/core";
import { Button } from "../components/primitives";
import { useUpdates } from "../update-context";

export function UpdateSettings() {
  const { t, language } = useLanguage();
  const { status, action } = useUpdates();
  const phase = status?.phase;
  const checked = status?.lastCheckedAt ? new Date(status.lastCheckedAt) : null;
  const checkedTime = checked?.toLocaleString(language, {
    ...(checked.toDateString() === new Date().toDateString()
      ? {}
      : { dateStyle: "short" }),
    timeStyle: "short",
    hour12: false,
  });
  const retryDownload = phase === "error" && !!status?.knownVersion;
  return (
    <SettingGroup title={t("Updates")}>
      <div className="setting-card">
        <div className="setting-row">
          <div>
            <strong>Nomi {status?.version ?? ""}</strong>
            <p aria-live="polite">
              {phase === "idle" && checkedTime
                ? t("Last checked at {0}", checkedTime)
                : updateLabel(status, t)}
            </p>
            {phase !== "idle" && checkedTime && (
              <p>{t("Last checked at {0}", checkedTime)}</p>
            )}
          </div>
          <div className="setting-control">
            {phase === "available" ? (
              <Button onClick={() => void action("download")}>
                {t("下载更新")}
              </Button>
            ) : phase === "ready" ? (
              <Button variant="primary" onClick={() => void action("install")}>
                {t("重启并更新")}
              </Button>
            ) : status?.cancellable ? (
              <Button onClick={() => void action("cancel")}>{t("取消")}</Button>
            ) : (
              <Button
                disabled={!status?.available || !status.canCheck}
                onClick={() =>
                  void action(retryDownload ? "download" : "check")
                }
              >
                {t(retryDownload ? "重试下载" : "检查更新")}
              </Button>
            )}
          </div>
        </div>
        {status && (
          <>
            <div className="setting-row">
              <strong>{t("自动检查更新")}</strong>
              <button
                className={`setting-switch ${status.automatic ? "on" : ""}`}
                role="switch"
                aria-label={t("自动检查更新")}
                aria-checked={!!status.automatic}
                disabled={!status.available}
                onClick={() => void action("automatic", !status.automatic)}
              >
                <span />
              </button>
            </div>
            <div className="setting-row">
              <div>
                <strong>{t("自动安装更新")}</strong>
                <p>{t("后台下载更新，所有文稿保存后自动重启安装。")}</p>
              </div>
              <button
                className={`setting-switch ${status.automatic && status.automaticInstall ? "on" : ""}`}
                role="switch"
                aria-label={t("自动安装更新")}
                aria-checked={!!(status.automatic && status.automaticInstall)}
                disabled={!status.available || !status.automatic}
                onClick={() =>
                  void action("automaticInstall", !status.automaticInstall)
                }
              >
                <span />
              </button>
            </div>
          </>
        )}
      </div>
      {status?.error && <p role="alert">{t(status.error)}</p>}
    </SettingGroup>
  );
}
