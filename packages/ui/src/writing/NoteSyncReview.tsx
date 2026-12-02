import { useEffect, useState } from "react";
import type {
  CloudSyncStatus,
  NoteSyncReview as Review,
  SyncReviewTarget,
  SyncVersionExcerpt,
} from "../../../core/src/sync/settings";
import { useLanguage } from "../i18n/language";
import { Button } from "../components/primitives";
import "./note-sync-review.css";

export function useNoteSyncStatus() {
  const [status, setStatus] = useState<CloudSyncStatus>();
  useEffect(() => {
    const request = window.nomiDesktop?.requestSync;
    if (!request) return;
    let generation = 0;
    async function refresh() {
      const id = ++generation;
      try {
        const next = (await request!("status")) as CloudSyncStatus;
        if (id === generation)
          setStatus((prev) =>
            prev?.reviewId === next.reviewId &&
            prev?.account?.sessionId === next.account?.sessionId
              ? prev
              : next,
          );
      } catch {
        if (id === generation) setStatus(undefined);
      }
    }
    void refresh();
    const timer = setInterval(refresh, 4000);
    window.addEventListener("nomi-account-changed", refresh);
    return () => {
      generation++;
      clearInterval(timer);
      window.removeEventListener("nomi-account-changed", refresh);
    };
  }, []);
  return status;
}

export function ReviewList({
  targets,
  onSelect,
}: {
  targets: SyncReviewTarget[];
  onSelect: (target: SyncReviewTarget) => void;
}) {
  const { t } = useLanguage();
  return (
    <details className="note-sync-list">
      <summary>
        {t("Sync conflicts")} ({targets.length})
      </summary>
      {targets.map((target) => (
        <button key={target.key} onClick={() => onSelect(target)}>
          {target.noteId
            ? target.title || t("未命名文稿")
            : t("Library and canvas")}
        </button>
      ))}
    </details>
  );
}
const types: Record<string, string> = {
  interactive: "Interactive block",
  drawing: "Drawing",
  canvas: "Canvas",
  image: "Image",
  file: "Attachment",
  shape: "Shape",
  "note-reference": "Note",
};
function Excerpt({ item }: { item: SyncVersionExcerpt }) {
  const { t } = useLanguage();
  if (item.type === "deleted") return <p>{t("This note was deleted.")}</p>;
  if (item.type === "parent")
    return <p>{t("Parent note: {0}", item.text ?? "")}</p>;
  if (item.type === "icon") return <p>{t("Icon: {0}", item.text ?? "")}</p>;
  if (item.type === "placements")
    return <p>{t("{0} items on the canvas", item.text ?? "0")}</p>;
  if (item.type === "empty") return <p>{t("No content in this version.")}</p>;
  if (item.type === "deletedItem")
    return <p>{t("This item has been deleted.")}</p>;
  if (item.type === "library") return <p>{t("{0} notes", item.text || "0")}</p>;
  if (item.type === "title")
    return <strong>{item.text || t("未命名文稿")}</strong>;
  return <p>{item.text || t(types[item.type] ?? "Empty block")}</p>;
}
export function NoteSyncReview({
  target,
  onClose,
}: {
  target: SyncReviewTarget;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const request = window.nomiDesktop!.requestSync!;
  const [review, setReview] = useState<Review>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setReview(undefined);
    setError("");
    request("noteReview", { key: target.key })
      .then((raw) => {
        if (!active) return;
        if (raw) setReview(raw as Review);
        else window.dispatchEvent(new Event("nomi-account-changed"));
      })
      .catch((e) => {
        if (active) setError(String(e.message ?? e));
      });
    return () => {
      active = false;
    };
  }, [target.key, attempt, request]);
  async function resolve(side: "local" | "remote") {
    if (!review || busy) return;
    setBusy(true);
    setError("");
    try {
      await request("resolve", {
        reviewId: review.reviewId,
        target: { key: target.key, side },
      });
      onClose();
    } catch (e) {
      setReview(undefined);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      window.dispatchEvent(new Event("nomi-account-changed"));
    }
  }
  return (
    <section className="note-sync-review" aria-label={t("Compare versions")}>
      <div className="note-sync-heading">
        <strong>
          {target.noteId
            ? target.title || t("未命名文稿")
            : t("Library and canvas")}
        </strong>
        <Button variant="ghost" disabled={busy} onClick={onClose}>
          {t("Close")}
        </Button>
      </div>
      {error ? (
        <div className="note-sync-action">
          <span role="alert">{error}</span>
          <Button onClick={() => setAttempt((a) => a + 1)}>
            {t("Try again")}
          </Button>
        </div>
      ) : !review ? (
        <p role="status">{t("Loading sync details")}</p>
      ) : (
        <>
          {review.sharedWith > 0 && (
            <p>
              {t(
                "Shared content also appears in {0} other notes.",
                review.sharedWith,
              )}
            </p>
          )}
          <div className="note-sync-versions">
            {(["local", "remote"] as const).map((side) => (
              <section key={side}>
                <h3>
                  {t(side === "local" ? "On this device" : "In the cloud")}
                </h3>
                <div className="note-sync-excerpt">
                  {review[side].map((item, i) => (
                    <Excerpt key={i} item={item} />
                  ))}
                </div>
                <Button disabled={busy} onClick={() => void resolve(side)}>
                  {t(
                    side === "local"
                      ? "Keep local version"
                      : "Use cloud version",
                  )}
                </Button>
              </section>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
