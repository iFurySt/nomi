import { useLanguage } from "../i18n/language";
import { useEffect, useRef, useState } from "react";
import { Button, Modal } from "../components/primitives";
import type { CloudSyncStatus } from "../../../core/src/sync/settings";
import type { SyncSpace } from "../../../core/src/sync/protocol";
import "./cloud-sync.css";
export function SyncActions({ onClose }: { onClose: () => void }) {
  const { t } = useLanguage();
  const request = window.nomiDesktop!.requestSync!;
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [spaces, setSpaces] = useState<SyncSpace[]>(),
    [space, setSpace] = useState("");
  const [mergeAccount, setMergeAccount] = useState<string>();
  const working = useRef(false),
    started = useRef(false);
  async function run(task: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      working.current = false;
      setBusy(false);
      window.dispatchEvent(new Event("nomi-account-changed"));
    }
  }
  async function prepare() {
    const status = (await request("status")) as CloudSyncStatus;
    if (!status.needsLibraryChoice) {
      onClose();
      return;
    }
    const list = (await request("spaces")) as SyncSpace[];
    if (status.confirmAccountMerge) setMergeAccount(status.account?.email);
    if (list.length === 1) setSpace(list[0].id);
    setSpaces(list);
  }
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      void run(prepare);
    }
  }, []);
  const body = (
    <>
      {busy && !spaces && <p role="status">{t("Loading sync details")}</p>}
      {error && <p role="alert">{error}</p>}
      {error && !spaces && (
        <Button onClick={() => void run(prepare)}>{t("Try again")}</Button>
      )}
      {spaces && (
        <>
          {spaces.length > 1 && (
            <label className="cloud-sync-download">
              {t("Documents")}
              <select
                aria-label={t("Cloud documents")}
                value={space}
                onChange={(e) => setSpace(e.target.value)}
                disabled={busy}
              >
                <option value="">{t("Choose…")}</option>
                {spaces.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p>
            {mergeAccount
              ? t("将本机文稿与 {0} 的文稿合并同步？", mergeAccount)
              : t("本机和云端文稿将合并同步。")}
          </p>
          <div className="cloud-sync-connect-actions">
            <Button disabled={busy} variant="ghost" onClick={onClose}>
              {t("Cancel")}
            </Button>
            <Button
              variant="primary"
              disabled={busy || (spaces.length > 0 && !space)}
              onClick={() =>
                void run(async () => {
                  await request("bind", {
                    mode: spaces.length ? "download" : "upload",
                    space,
                    confirmed: !!mergeAccount,
                  });
                  onClose();
                })
              }
            >
              {t("Continue")}
            </Button>
          </div>
        </>
      )}
    </>
  );
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open && !working.current) onClose();
      }}
      title={t("Choose your documents")}
      className="cloud-sync-connect"
    >
      {body}
    </Modal>
  );
}
