import type { CanvasDocument } from "@nomi/core";
import type { CanvasRepository } from "@nomi/platform";
import { MergeReview } from "./MergeReview";
import { createPortal } from "react-dom";
import { useWorkspace } from "../workspace-context";
import { useEffect, useState } from "react";
import type {
  CloudSyncStatus,
  ReviewDecision,
  ReviewReason,
  NoteSyncReview as Review,
  SyncReviewTarget,
  SyncVersionExcerpt,
} from "../../../core/src/sync/settings";
import { useLanguage } from "../i18n/language";
import {
  ChevronRight,
  Check,
  Cloud,
  CloudAlert,
  CopyPlus,
  FileText,
  History,
  Laptop,
  Trash2,
  X,
  LoaderCircle,
} from "../components/icons";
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
            prev?.undoReviewId === next.undoReviewId &&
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

const reasons: Record<ReviewReason, string> = {
  text: "Text",
  deletion: "Deletion",
  order: "Order",
  parent: "Location",
  properties: "Properties",
  title: "Note title",
  canvas: "Canvas",
  content: "Content",
};
function ReviewTitle({ target }: { target: SyncReviewTarget }) {
  const { t } = useLanguage();
  return target.noteId
    ? target.title || t("未命名文稿")
    : t(
        target.reason === "order"
          ? "Note order"
          : target.reason === "canvas"
            ? "Canvas"
            : "Library and canvas",
      );
}
export function ReviewList({
  targets,
  active,
  onSelect,
}: {
  targets: SyncReviewTarget[];
  active?: string;
  onSelect: (target: SyncReviewTarget) => void;
}) {
  const { t } = useLanguage();
  return (
    <details className="note-sync-list" open>
      <summary>
        <ChevronRight size={13} />
        {t("Needs review")}
        <span>{targets.length}</span>
      </summary>
      {targets.map((target) => (
        <button
          key={target.key}
          aria-current={active === target.key}
          onClick={() => onSelect(target)}
        >
          <FileText size={15} />
          <span>
            <ReviewTitle target={target} />
          </span>
          {target.noteId && target.reason && (
            <small>{t(reasons[target.reason])}</small>
          )}
        </button>
      ))}
    </details>
  );
}
export function ReviewEntry({ onOpen }: { onOpen: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="note-sync-action">
      <button onClick={onOpen}>
        <CloudAlert size={15} />
        {t("Compare versions")}
        <ChevronRight size={14} />
      </button>
    </div>
  );
}
const types: Record<string, string> = {
  interactive: "Interactive block",
  canvas: "Canvas",
  image: "Image",
  file: "Attachment",
  "note-reference": "Note",
  collection: "Collection",
  root: "Top level",
  title: "未命名文稿",
  empty: "Empty",
  markdown: "Empty block",
};
function Excerpt({ item }: { item: SyncVersionExcerpt }) {
  const { t } = useLanguage();
  if (item.type === "deleted" || item.type === "deletedItem")
    return (
      <span className="review-deleted">
        <Trash2 size={15} />
        {t("Deleted")}
      </span>
    );
  if (item.type === "gap") return <span className="review-gap">···</span>;
  if (item.type === "placements")
    return <span>{t("{0} items on the canvas", item.text ?? "0")}</span>;
  return (
    <span dir="auto" className="review-line">
      {item.position && <small>{item.position}</small>}
      {item.type === "parent" && "↳ "}
      {item.parts?.length
        ? item.parts.map((p, i) => (i % 2 && p ? <mark key={i}>{p}</mark> : p))
        : item.text || t(types[item.type] ?? "Empty")}
    </span>
  );
}
function Excerpts({ items }: { items: SyncVersionExcerpt[] }) {
  return (
    <span className="note-sync-excerpt">
      {items.map((item, i) => (
        <Excerpt key={i} item={item} />
      ))}
    </span>
  );
}
export function NoteSyncReview({
  doc,
  repository,
  target,
  onClose,
}: {
  doc: CanvasDocument;
  repository: CanvasRepository;
  target: SyncReviewTarget;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const request = window.nomiDesktop!.requestSync!;
  const [review, setReview] = useState<Review>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [choice, pick] = useState<ReviewDecision["side"]>();
  const [expanded, expand] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    pick(undefined);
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
  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (
        event.key === "Escape" &&
        !busy &&
        !document.querySelector(".merge-dialog,.merge-copy-dialog")
      ) {
        event.preventDefault();
        onClose();
      }
    }
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [busy, onClose]);
  async function resolve(
    side: ReviewDecision["side"],
    fragments?: ReviewDecision["fragments"],
  ) {
    if (!review || busy) return;
    setBusy(true);
    setError("");
    try {
      await request("resolve", {
        reviewId: review.reviewId,
        target: { key: target.key, side, fragments },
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
  const note = review?.preview?.notes[0];
  if (
    review?.plans &&
    note &&
    review.plans.every((plan) => note.blocks.includes(plan.id))
  )
    return (
      <section className="note-sync-review" aria-label={t("Compare versions")}>
        <MergeReview
          note={note}
          doc={{ ...doc, ...review.preview, notes: doc.notes }}
          repository={repository}
          plans={review.plans}
          busy={busy}
          shared={review.sharedWith}
          close={onClose}
          apply={(values) => void resolve("local", values)}
          keepBoth={review.allowBoth ? () => void resolve("both") : undefined}
        />
      </section>
    );
  const deleting =
    choice &&
    choice !== "both" &&
    review?.[choice].some((item) => item.type === "deleted");
  const deletion = review?.target.reason === "deletion";
  return (
    <section className="note-sync-review" aria-label={t("Compare versions")}>
      <div className="review-body">
        <header>
          <h2>
            <ReviewTitle target={target} />
          </h2>
          <button
            disabled={busy}
            title={t("Close")}
            aria-label={t("Close")}
            onClick={onClose}
          >
            <X size={17} />
          </button>
        </header>
        {error ? (
          <div className="note-sync-action">
            <span role="alert">{error}</span>
            <Button onClick={() => setAttempt((a) => a + 1)}>
              {t("Try again")}
            </Button>
          </div>
        ) : !review ? (
          <div
            role="status"
            className="review-loading"
            aria-label={t("Loading sync details")}
          />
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
            <div
              className="note-sync-versions"
              role="group"
              aria-label={t("Compare versions")}
            >
              {(["local", "remote"] as const).map((side) => {
                const Source = side === "local" ? Laptop : Cloud;
                return (
                  <button
                    key={side}
                    disabled={busy}
                    data-side={side}
                    aria-pressed={choice === side || choice === "both"}
                    onClick={() => pick(side)}
                  >
                    <span className="review-source">
                      <Source size={16} />
                      {t(side === "local" ? "This device" : "Cloud version")}
                      <span className="review-radio">
                        {(choice === side || choice === "both") && (
                          <Check size={11} />
                        )}
                      </span>
                    </span>
                    <Excerpts
                      items={expanded ? review[side] : review[side].slice(0, 8)}
                    />
                  </button>
                );
              })}
            </div>
            {Math.max(review.local.length, review.remote.length) > 8 && (
              <button
                className="review-expand"
                aria-expanded={expanded}
                onClick={() => expand(!expanded)}
              >
                {t(expanded ? "Show less" : "Show all")}
                <ChevronRight size={13} />
              </button>
            )}
            {review.base && (
              <details className="review-base">
                <summary>
                  <History size={14} />
                  {t("Before changes")}
                  <ChevronRight size={13} />
                </summary>
                <Excerpts items={review.base} />
              </details>
            )}
            <footer>
              {review.allowBoth && (
                <button
                  className="review-both"
                  disabled={busy}
                  aria-pressed={choice === "both"}
                  onClick={() => pick(choice === "both" ? undefined : "both")}
                >
                  <CopyPlus size={15} />
                  {t("Keep both")}
                </button>
              )}
              <button
                className="review-apply"
                data-delete={!!deleting}
                disabled={!choice || busy}
                onClick={() => choice && void resolve(choice)}
              >
                {busy ? <LoaderCircle size={15} /> : <Check size={15} />}
                {t(
                  deleting
                    ? "Delete"
                    : deletion && choice
                      ? "Restore"
                      : choice === "both"
                        ? "Save a copy"
                        : "Apply",
                )}
              </button>
            </footer>
          </>
        )}
      </div>
    </section>
  );
}

export function ReviewUndo({ id }: { id: string }) {
  const { t } = useLanguage();
  const { notify } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), 5500);
    return () => clearTimeout(timer);
  }, []);
  async function undo() {
    setBusy(true);
    try {
      await window.nomiDesktop!.requestSync!("undoReview", { id });
    } catch {
      notify(t("Unable to undo this choice."));
    } finally {
      setVisible(false);
      window.dispatchEvent(new Event("nomi-account-changed"));
    }
  }
  return visible
    ? createPortal(
        <div className="deletion-toasts">
          <div className="note-deleted-toast">
            <Check size={16} />
            <span role="status">{t("Applied")}</span>
            <button
              className="toast-undo"
              disabled={busy}
              onClick={() => void undo()}
            >
              {t("Undo")}
            </button>
            <button
              className="toast-dismiss"
              aria-label={t("Close")}
              onClick={() => setVisible(false)}
            >
              <X size={14} />
            </button>
          </div>
        </div>,
        document.body,
      )
    : null;
}
