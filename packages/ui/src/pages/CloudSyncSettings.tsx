import { useLanguage } from "../i18n/language";
import { useEffect, useState } from "react";
import type { CloudSyncStatus } from "../../../core/src/sync/settings";
import { Button } from "../components/primitives";
import { SyncActions } from "./SyncActions";
import "./cloud-sync.css";

export function CloudSyncSettings() {
  const { t } = useLanguage();
  const request = window.nomiDesktop?.requestSync;
  const [saved, setSaved] = useState<string>();
  const [draftServer, setDraftServer] = useState<string>();
  const server = draftServer ?? saved ?? "";
  const [needsConnection, setNeedsConnection] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true,
      failures = 0,
      generation = 0;
    let retry: ReturnType<typeof setTimeout>;
    async function load() {
      const id = ++generation;
      clearTimeout(retry);
      if (!request) return;
      try {
        const status = (await request("status")) as CloudSyncStatus;
        if (!active || id !== generation) return;
        if (status.error && !status.server) throw Error(status.error);
        const url =
          status.server ?? status.account?.server ?? "https://nomi.ifuryst.com";
        setSaved(url);
        const canConnect =
          !!status.account &&
          status.phase !== "auth" &&
          (!status.binding || !status.enabled);
        setNeedsConnection(canConnect);
        if (!canConnect) setConnecting(false);
        setError("");
      } catch {
        if (!active || id !== generation) return;
        if (++failures >= 3)
          setError(t("Couldn’t load server settings. Retrying…"));
        retry = setTimeout(load, failures < 3 ? 500 : 3000);
      }
    }
    void load();
    const refresh = () => void load();
    window.addEventListener("nomi-account-changed", refresh);
    return () => {
      active = false;
      window.removeEventListener("nomi-account-changed", refresh);
      clearTimeout(retry);
    };
  }, [request]);
  if (!request) return <p>{t("Configure Cloud Sync in the desktop app.")}</p>;
  return (
    <section className="setting-group cloud-sync-settings">
      <form
        className="setting-card"
        aria-busy={busy}
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy || saved === undefined) return;
          setBusy(true);
          setError("");
          try {
            const status = (await request("configure", {
              server,
            })) as CloudSyncStatus;
            setSaved(status.server);
            setDraftServer(undefined);
          } catch (e) {
            setError(
              e instanceof Error
                ? e.message
                : t("Couldn’t save server settings."),
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="setting-row cloud-server-row">
          <label htmlFor="sync-base-url">{t("Base URL")}</label>
          <div className="setting-control">
            <input
              id="sync-base-url"
              aria-label={t("Base URL")}
              type="url"
              placeholder="https://nomi.ifuryst.com"
              value={server}
              disabled={busy || saved === undefined}
              onChange={(e) => setDraftServer(e.target.value)}
              spellCheck={false}
            />
            <Button
              type="submit"
              disabled={busy || saved === undefined || server === saved}
            >
              {busy ? t("Saving…") : t("Save")}
            </Button>
          </div>
        </div>
      </form>
      {needsConnection && (
        <Button onClick={() => setConnecting(true)}>
          {t("Sync this library")}
        </Button>
      )}
      {connecting && needsConnection && (
        <SyncActions mode="connect" onClose={() => setConnecting(false)} />
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
