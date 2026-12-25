import { useCallback, useEffect, useRef, useState } from "react";
import type { DiagnosticPreview } from "../../../core/src/sync/diagnostics";
import { Button } from "../components/primitives";
import { useLanguage } from "../i18n/language";
import { SettingGroup } from "./SettingGroup";
import "./diagnostics.css";

function exportReport(json: string) {
  const a = document.createElement("a");
  const url = URL.createObjectURL(
    new Blob([json], { type: "application/json" }),
  );
  a.href = url;
  a.download = "nomi-diagnostics.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function DiagnosticsSettings() {
  const { t } = useLanguage();
  const request = window.nomiDesktop?.requestSync;
  const [data, setData] = useState<DiagnosticPreview>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [sent, setSent] = useState(false);
  const [more, setMore] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const generation = useRef(0);
  const load = useCallback(
    async (action = "refresh", token?: string) => {
      if (!request) return;
      const seq = ++generation.current;
      setBusy(action);
      setError("");
      setConfirm(false);
      setCopied(false);
      try {
        const result = (await (action === "send"
          ? request("sendDiagnostics", { token })
          : request("diagnostics", {
              action: action === "refresh" ? undefined : action,
            }))) as DiagnosticPreview;
        if (seq !== generation.current) return;
        setData(result);
        setSent(action === "send");
        if (action === "send") setMore(false);
      } catch {
        if (seq === generation.current)
          setError(
            action === "send"
              ? "Couldn’t send the report. Try again or save a copy."
              : "Couldn’t prepare the report.",
          );
      } finally {
        if (seq === generation.current) setBusy("");
      }
    },
    [request],
  );
  useEffect(() => {
    const reset = () => {
      setData(undefined);
      setMore(false);
      void load();
    };
    reset();
    window.addEventListener("nomi-account-changed", reset);
    return () => {
      generation.current++;
      window.removeEventListener("nomi-account-changed", reset);
    };
  }, [load]);
  const until = data?.verboseUntil ?? 0;
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    if (until <= Date.now()) {
      setClock(Date.now());
      return;
    }
    const timer = setTimeout(
      () => setClock(Date.now()),
      until - Date.now() + 100,
    );
    return () => clearTimeout(timer);
  }, [until]);
  if (!request) return <p>{t("Open Diagnostics in the desktop app.")}</p>;
  const verbose = until > clock;
  const id = data?.lastId;
  const destination = data?.destination;
  const json = JSON.stringify(data?.report, null, 2);
  const copyId = id && (
    <Button
      variant={sent ? "primary" : "secondary"}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(id);
          setError("");
          setCopied(true);
        } catch {
          setError("Select the ID to copy it manually.");
        }
      }}
    >
      {copied ? t("Copied") : t("Copy ID")}
    </Button>
  );
  const save = (
    <Button
      variant={destination ? "secondary" : "primary"}
      onClick={() => exportReport(json)}
    >
      {t("Save report")}
    </Button>
  );
  return (
    <SettingGroup className="diagnosis" title={t("Sync issues")}>
      {data ? (
        <>
          <div className="setting-row" role="status">
            {sent && id ? (
              <>
                <div>
                  <strong>{t("Report sent")}</strong>
                  <code data-report-id>{id}</code>
                </div>
                {copyId}
              </>
            ) : destination ? (
              <>
                <div>
                  <strong>
                    {t("Your notes are not included in the report.")}
                  </strong>
                  {destination !== "https://nomi.ifuryst.com" && (
                    <p>{t("Send to {0}", destination)}</p>
                  )}
                </div>
                <div className="setting-control">
                  {error && save}
                  <Button
                    variant="primary"
                    data-send-report
                    disabled={!!busy}
                    onClick={() => void load("send", data.token)}
                  >
                    {busy === "send" ? t("Sending report…") : t("Send report")}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div>{t("Sign in to send a report, or save it here.")}</div>
                {save}
              </>
            )}
          </div>
          {error && <p role="alert">{t(error)}</p>}
          <details
            className="diagnosis-more"
            open={more}
            onToggle={(event) => {
              setMore(event.currentTarget.open);
              if (!event.currentTarget.open) setConfirm(false);
            }}
          >
            <summary>{t("More options")}</summary>
            {more && (
              <>
                {!sent && id && (
                  <div className="setting-row">
                    <div>
                      {t("Last report ID")}
                      <code data-report-id>{id}</code>
                    </div>
                    {copyId}
                  </div>
                )}
                <div className="setting-row">
                  <div>
                    {destination && (
                      <p>
                        {destination} · {t("Reports are kept for 14 days.")}
                      </p>
                    )}
                  </div>
                  <div className="setting-control">
                    {destination && !error && save}
                    <Button disabled={!!busy} onClick={() => void load()}>
                      {sent ? t("New report") : t("Refresh")}
                    </Button>
                  </div>
                </div>
                <details>
                  <summary>{t("Preview report")}</summary>
                  <pre>{json}</pre>
                </details>
                {data.report.initialized && (
                  <div className="setting-row">
                    <div>
                      {t("Detailed logging")}
                      {verbose && (
                        <p>
                          {t(
                            "Stops at {0}",
                            new Date(until).toLocaleTimeString(),
                          )}
                        </p>
                      )}
                    </div>
                    <Button
                      disabled={!!busy}
                      onClick={() => void load(verbose ? "normal" : "verbose")}
                    >
                      {verbose
                        ? t("Stop logging details")
                        : t("Enable for 30 minutes")}
                    </Button>
                  </div>
                )}
                {data.report.events.length > 0 && (
                  <div className="setting-row">
                    {confirm && (
                      <Button onClick={() => setConfirm(false)}>
                        {t("Cancel")}
                      </Button>
                    )}
                    <Button
                      disabled={!!busy}
                      onClick={() =>
                        confirm ? void load("clear") : setConfirm(true)
                      }
                    >
                      {confirm ? t("Clear logs?") : t("Clear local logs")}
                    </Button>
                  </div>
                )}
              </>
            )}
          </details>
        </>
      ) : error ? (
        <div className="setting-row">
          <div role="alert">{t(error)}</div>
          <Button disabled={!!busy} onClick={() => void load()}>
            {t("Retry")}
          </Button>
        </div>
      ) : (
        <p role="status">{t("Preparing report…")}</p>
      )}
    </SettingGroup>
  );
}
