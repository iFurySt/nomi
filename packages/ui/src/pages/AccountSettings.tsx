import { useEffect, useRef, useState } from "react";
import { APPLE_SIGN_IN_HELP_URL } from "@nomi/core";
import type {
  AccountDeletionReceipt,
  CloudSyncStatus,
} from "../../../core/src/sync/settings";
import { Button, Modal } from "../components/primitives";
import { useLanguage } from "../i18n/language";

export function AccountSettings() {
  const { t } = useLanguage();
  const request = window.nomiDesktop?.requestSync;
  const [status, setStatus] = useState<CloudSyncStatus>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [target, setTarget] = useState<CloudSyncStatus["account"]>();
  const [receipt, setReceipt] = useState<AccountDeletionReceipt>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const deleting = useRef(false);

  useEffect(() => {
    if (!request) return;
    let generation = 0;
    async function refresh() {
      const id = ++generation;
      try {
        const next = (await request!("status")) as CloudSyncStatus;
        if (id !== generation) return;
        setStatus(next);
        setLoadFailed(!!next.error && !next.server);
        if (next.account) setReceipt(undefined);
        setTarget((current) =>
          current?.sessionId === next.account?.sessionId &&
          next.phase !== "auth" &&
          !next.signingIn
            ? current
            : undefined,
        );
      } catch {
        if (id === generation) {
          setLoadFailed(true);
          setTarget(undefined);
        }
      }
    }
    void refresh();
    window.addEventListener("nomi-account-changed", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      generation++;
      window.removeEventListener("nomi-account-changed", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [request]);

  async function remove() {
    if (!request || !target || deleting.current) return;
    deleting.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const result = (await request("deleteAccount", {
        sessionId: target.sessionId,
        confirm: "DELETE",
      })) as AccountDeletionReceipt;
      if (result?.deleted !== true) throw Error();
      setStatus(undefined);
      setTarget(undefined);
      setReceipt(result);
    } catch {
      setFailed(true);
    } finally {
      deleting.current = false;
      setBusy(false);
      window.dispatchEvent(new Event("nomi-account-changed"));
    }
  }

  if (receipt)
    return (
      <div role="status">
        <p>{t("Your Nomi account has been deleted.")}</p>
        {receipt.cleanupPending && (
          <p>
            {t(
              "Local sync data still needs to be cleared. Reopen Nomi to retry.",
            )}
          </p>
        )}
        {receipt.appleInstructions && (
          <a href={APPLE_SIGN_IN_HELP_URL} target="_blank" rel="noreferrer">
            {t("Manage Sign in with Apple")}
          </a>
        )}
      </div>
    );
  if (loadFailed)
    return (
      <div className="setting-row" role="alert">
        {t("Couldn’t load account details.")}{" "}
        <Button
          onClick={() =>
            window.dispatchEvent(new Event("nomi-account-changed"))
          }
        >
          {t("Retry")}
        </Button>
      </div>
    );
  if (!status && request)
    return (
      <p className="setting-row" role="status">
        {t("Loading account…")}
      </p>
    );
  const account = status?.account;
  if (!account)
    return (
      <p className="setting-row">
        {t(
          request
            ? "Sign in from the account menu to view your details."
            : "Open the desktop app to manage your account.",
        )}
      </p>
    );
  return (
    <>
      <div className="setting-card">
        <div className="setting-row">
          <strong>{t("Email")}</strong>
          <span className="account-email">{account.email}</span>
        </div>
        <div className="setting-row">
          <div>
            <strong>{t("Delete account")}</strong>
            <p>
              {t(
                status?.phase === "auth"
                  ? "Sign in again to delete your account."
                  : "Permanently delete your Nomi account and cloud data.",
              )}
            </p>
          </div>
          <Button
            className="account-delete"
            disabled={busy || status?.phase === "auth" || status?.signingIn}
            onClick={() => {
              setFailed(false);
              setTarget(account);
            }}
          >
            {t("Delete")}
          </Button>
        </div>
      </div>
      <Modal
        open={!!target}
        title={t("Permanently delete your Nomi account?")}
        initialFocus="[data-cancel]"
        onOpenChange={(open) => {
          if (!open && !deleting.current) setTarget(undefined);
        }}
      >
        <p>
          {t(
            "This deletes {0} and its cloud notes, attachments, and version history, and signs out all devices. Local copies stay on each device. This cannot be undone.",
            target?.email ?? "",
          )}
        </p>
        {failed && (
          <p role="alert">
            {t(
              "Deletion could not be confirmed. Check your connection and sign-in, then try again.",
            )}
          </p>
        )}
        <div className="account-confirm-actions">
          <Button
            data-cancel
            disabled={busy}
            onClick={() => setTarget(undefined)}
          >
            {t("Cancel")}
          </Button>
          <Button
            className="account-delete"
            disabled={busy}
            onClick={() => void remove()}
          >
            {t(busy ? "Deleting…" : "Delete account")}
          </Button>
        </div>
      </Modal>
    </>
  );
}
