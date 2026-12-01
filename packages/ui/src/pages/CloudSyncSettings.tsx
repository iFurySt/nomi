import { useLanguage } from "../i18n/language";
import { useEffect, useState } from "react";
import type { CloudSyncStatus } from "../../../core/src/sync/settings";
import { Button } from "../components/primitives";
import { SyncActions } from "./SyncActions";
import "./cloud-sync.css";

function SyncConflicts() {
  const { t } = useLanguage();
  const [expanded, setExpanded] = useState(false);
  return (
    <div>
      <Button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {t("Sync conflicts")}
      </Button>
      {expanded && (
        <SyncActions mode="conflict" onClose={() => setExpanded(false)} />
      )}
    </div>
  );
}

export function CloudSyncSettings() {
  const { t } = useLanguage();
  const request = window.nomiDesktop?.requestSync;
  const [saved, setSaved] = useState<string>();
  const [draftServer, setDraftServer] = useState<string>();
  const server = draftServer ?? saved ?? "";
  const [status, setStatus] = useState<CloudSyncStatus>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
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
        setStatus(status);
        setLoadFailed(false);
        failures = 0;
        retry = setTimeout(load, 2000);
      } catch {
        if (!active || id !== generation) return;
        if (++failures >= 3) setLoadFailed(true);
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
      {status?.needsLibraryChoice && (
        <Button
          onClick={() =>
            window.dispatchEvent(new Event("nomi-choose-sync-library"))
          }
        >
          {status.confirmAccountMerge
            ? t("Review account merge")
            : t("Choose cloud library")}
        </Button>
      )}
      {status?.account && status.phase !== "auth" && status.conflicts > 0 && (
        <SyncConflicts key={status.account.sessionId} />
      )}
      {status?.account && status.error && <p role="status">{status.error}</p>}
      {loadFailed && (
        <p role="alert">{t("Couldn’t load server settings. Retrying…")}</p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
