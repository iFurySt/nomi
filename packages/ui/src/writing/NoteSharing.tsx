import * as Popover from "@radix-ui/react-popover";
import { useEffect, useRef, useState } from "react";
import type { NoteShare, ShareAction } from "../../../core/src/sync/settings";
import {
  Check,
  Copy,
  Info,
  Link,
  Link2Off,
  Lock,
  Share,
} from "../components/icons";
import { HintButton, Tooltip } from "../components/Tooltip";
import { useLanguage } from "../i18n/language";
import "./note-sharing.css";

const messages = {
  account: "Sign in to Nomi and sync this note before sharing.",
  sync: "Check your cloud library and finish syncing, then try again.",
  unsupported: "This server does not support sharing yet.",
  failure: "Could not confirm link status. Retry to check before sharing.",
};

export function NoteSharing({
  noteId,
  revision,
}: {
  noteId: string;
  revision: number;
}) {
  const { t } = useLanguage();
  const [state, setState] = useState<NoteShare>();
  const [confirm, setConfirm] = useState(false);
  const [showScope, setShowScope] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const current = useRef(0);
  const issue = failed
    ? "failure"
    : state && "issue" in state
      ? state.issue
      : undefined;
  const active = state && "space" in state ? state : undefined;
  const request = window.nomiDesktop!.requestSync!;
  useEffect(
    () => () => {
      current.current++;
    },
    [],
  );
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy(url: string, generation: number) {
    setNotice("");
    setCopied(false);
    try {
      await navigator.clipboard.writeText(url);
      if (generation === current.current) setCopied(true);
    } catch {
      if (generation === current.current)
        setNotice("Copy failed. Select the link above and copy it manually.");
    }
  }

  async function run(action: ShareAction | "signIn") {
    const id = ++current.current;
    setBusy(true);
    setShowScope(false);
    setConfirm(false);
    setCopied(false);
    setNotice("");
    setFailed(false);
    setState(undefined);
    try {
      if (action === "signIn") {
        try {
          await request("signIn");
        } finally {
          window.dispatchEvent(new Event("nomi-account-changed"));
        }
        if (id !== current.current) return;
        action = "shareStatus";
      }
      const result = (await request(action, {
        noteId,
        revision,
        sessionId: active?.sessionId,
        space: active?.space,
      })) as NoteShare;
      if (id !== current.current) return;
      setState(result);
      if ("issue" in result) return;
      if (action === "shareCreate" && result.url) await copy(result.url, id);
      if (action === "shareRevoke") setNotice("The old link is disabled.");
    } catch {
      if (id === current.current) setFailed(true);
    } finally {
      if (id === current.current) setBusy(false);
    }
  }
  const url = active?.url;
  const copyLabel = t(copied ? "Copied" : "Copy link");
  const StatusIcon = confirm ? Link2Off : url ? Link : Lock;
  return (
    <Popover.Root
      onOpenChange={(open) => {
        if (open) void run("shareStatus");
        else {
          current.current++;
          setState(undefined);
        }
      }}
    >
      <Tooltip label={t("Share")} side="bottom" hoverOnly>
        <Popover.Trigger className="share-trigger" aria-label={t("Share")}>
          <Share size={16} aria-hidden="true" />
        </Popover.Trigger>
      </Tooltip>
      <Popover.Portal>
        <Popover.Content
          className="dropdown-menu share-panel"
          align="end"
          sideOffset={5}
          collisionPadding={10}
          aria-label={t("Share")}
          onEscapeKeyDown={(event) => {
            if (confirm) {
              event.preventDefault();
              setConfirm(false);
            }
          }}
        >
          <header>
            <StatusIcon size={17} aria-hidden="true" />
            <b>
              {t(
                confirm
                  ? "Stop sharing this note?"
                  : !active
                    ? "Share a read-only link"
                    : url
                      ? "Anyone with the link"
                      : "Only you",
              )}
            </b>
            {active && !confirm && !busy && (
              <HintButton
                className="share-info"
                aria-label={t("What’s shared")}
                aria-expanded={showScope}
                title={t("What’s shared")}
                onClick={() => setShowScope((value) => !value)}
              >
                <Info size={17} aria-hidden="true" />
              </HintButton>
            )}
          </header>
          {!busy && (
            <p>
              {t(
                issue
                  ? messages[issue]
                  : confirm
                    ? "This link will stop working permanently. Sharing again creates a new link."
                    : url && !active?.full
                      ? "No sign-in required. Synced edits are visible."
                      : "Anyone with the link can read synced updates and download attached files without signing in.",
              )}
            </p>
          )}
          {showScope && active && !confirm && (
            <small className="share-scope">
              {t(
                url && !active.full
                  ? "Includes the title, text and supported images. Properties, subpages and attachments stay private."
                  : "Includes text, supported images, interactive blocks, canvases and original attachments. Properties and subpages stay private.",
              )}
            </small>
          )}
          <footer>
            {busy ? (
              <small role="status">{t("Loading…")}</small>
            ) : issue ? (
              <button
                className="primary"
                onClick={() =>
                  void run(issue === "account" ? "signIn" : "shareStatus")
                }
              >
                {t(issue === "account" ? "Sign in to Nomi" : "Retry")}
              </button>
            ) : confirm ? (
              <>
                <button onClick={() => setConfirm(false)}>{t("Cancel")}</button>
                <button
                  className="primary danger"
                  onClick={() => void run("shareRevoke")}
                >
                  {t("Stop sharing")}
                </button>
              </>
            ) : url ? (
              <>
                <div className="share-url">
                  <input
                    readOnly
                    aria-label={t("Share link")}
                    value={url}
                    onFocus={(event) => event.currentTarget.select()}
                  />
                  <HintButton
                    className="share-copy"
                    aria-label={copyLabel}
                    title={copyLabel}
                    data-copied={copied}
                    onClick={() => void copy(url, current.current)}
                  >
                    {copied ? <Check size={17} /> : <Copy size={17} />}
                  </HintButton>
                  <span className="sr-only" role="status">
                    {copied ? t("Copied") : ""}
                  </span>
                </div>
                <HintButton
                  className="share-stop danger"
                  aria-label={t("Stop sharing")}
                  title={t("Stop sharing")}
                  onClick={() => {
                    setNotice("");
                    setShowScope(false);
                    setConfirm(true);
                  }}
                >
                  <Link2Off size={17} aria-hidden="true" />
                </HintButton>
              </>
            ) : (
              <button
                disabled={!active}
                className="primary share-create"
                onClick={() => void run("shareCreate")}
              >
                <Link size={16} />
                {t("Create and copy link")}
              </button>
            )}
          </footer>
          {notice && (
            <small role="status" className="share-notice">
              {t(notice)}
            </small>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
