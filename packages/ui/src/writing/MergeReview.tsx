import { useMemo, useState } from "react";
import type { CanvasDocument, CanvasNote } from "@nomi/core";
import type { CanvasRepository } from "@nomi/platform";
import {
  assembleText,
  type FragmentValues,
  type TextPlan,
} from "../../../core/src/sync/review-fragments";
import { useLanguage } from "../i18n/language";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CopyPlus,
  FileText,
  GitFork,
  Laptop,
  LoaderCircle,
  Pencil,
  Undo2,
  X,
} from "../components/icons";
import { Modal } from "../components/primitives";
import { Markdown } from "../canvas/Markdown";
import { CanvasContent } from "../canvas/CanvasContent";
import { NoteIcon } from "./NoteIcon";
import "./merge-review.css";

type Choice = { side: "local" | "remote" | "edit"; value: string | null };
type Selection = Record<number, Choice>;
type Props = {
  plans: TextPlan[];
  note: CanvasNote;
  doc: CanvasDocument;
  repository: CanvasRepository;
  busy: boolean;
  shared: number;
  keepBoth?(): void;
  close(): void;
  apply(values: FragmentValues[]): void;
};

// Compare graphemes so a highlight cannot split a combined character.
function Diff({ value, other }: { value: string; other: string }) {
  const parts = useMemo(() => {
    if (value.length + other.length > 8000) return ["", value, ""];
    const segmenter = new Intl.Segmenter(undefined, {
      granularity: "grapheme",
    });
    const split = (s: string) =>
      Array.from(segmenter.segment(s), (p) => p.segment);
    const a = split(value),
      b = split(other);
    let start = 0,
      end = a.length,
      j = b.length;
    while (start < end && a[start] === b[start]) start++;
    while (end > start && j > start && a[end - 1] === b[j - 1]) {
      end--;
      j--;
    }
    return [
      a.slice(0, start).join(""),
      a.slice(start, end).join(""),
      a.slice(end).join(""),
    ];
  }, [value, other]);
  return (
    <span className="review-line">
      {parts[0]}
      <mark>{parts[1]}</mark>
      {parts[2]}
    </span>
  );
}
function Preview({
  doc,
  note,
  repository,
  plans,
  answers,
}: Pick<Props, "doc" | "note" | "repository" | "plans"> & {
  answers: FragmentValues[];
}) {
  const { t } = useLanguage();
  const blocks = new Map(doc.blocks.map((b) => [b.id, b]));
  const sources = new Map(
    plans.map((plan, i) => [plan.id, assembleText(plan, answers[i])]),
  );
  return (
    <article className="writing-article">
      <div className="writing-heading" data-has-icon={!!note.icon}>
        {note.icon && (
          <span className="writing-heading-icon">
            <NoteIcon note={note} repository={repository} />
          </span>
        )}
        <h1 className="writing-title">{note.title || t("未命名文稿")}</h1>
      </div>
      {note.blocks.map((id) => {
        const block = blocks.get(id);
        if (!block) return null;
        return block.type === "markdown" ? (
          <div key={id} className="writing-block-markdown writing-protected">
            <Markdown manuscript source={sources.get(id) ?? block.source} />
          </div>
        ) : (
          <div className="merge-embed" inert key={id}>
            <CanvasContent
              document={doc}
              contentId={id}
              profile="note-merge-preview"
              repository={repository}
              editing={false}
              onEdit={() => {}}
              onAttach={() => {}}
              onInteractive={() => {}}
              endGroup={() => {}}
            />
          </div>
        );
      })}
    </article>
  );
}

export function MergeReview({
  plans,
  note,
  doc,
  repository,
  close,
  apply,
  keepBoth,
  busy,
  shared,
}: Props) {
  const { t } = useLanguage();
  const [selection, set] = useState<Selection>({});
  const [undo, remember] = useState<Selection[]>([]);
  const [copying, confirmCopy] = useState(false);
  const [preview, open] = useState<FragmentValues[]>();
  const groups = useMemo(() => {
    let id = 0;
    const order = note.blocks;
    return plans
      .map((plan, index) => ({
        plan,
        index,
        items: plan.pieces.flatMap((piece) =>
          piece.fixed === undefined ? [{ piece, id: id++ }] : [],
        ),
      }))
      .sort((a, b) => order.indexOf(a.plan.id) - order.indexOf(b.plan.id));
  }, [plans, note.blocks]);
  const rows = groups.flatMap((g) => g.items);
  const remaining = rows.filter(({ id }) => !selection[id]).length;
  const title = note.title || t("未命名文稿");
  function choose(id: number, choice: Choice | undefined, record = true) {
    if (record) remember((prev) => [...prev.slice(-49), selection]);
    const next = { ...selection };
    if (choice) next[id] = choice;
    else delete next[id];
    set(next);
  }
  function show() {
    if (remaining) return;
    const values: FragmentValues[] = [];
    for (const { index, items } of groups)
      values[index] = items.map(({ id }) => selection[id].value);
    open(values);
  }
  return (
    <>
      <div className="merge-review">
        <header>
          <button aria-label={t("Close")} disabled={busy} onClick={close}>
            <X size={17} />
          </button>
          <h2>
            {note.icon && <NoteIcon note={note} repository={repository} />}{" "}
            {title}
          </h2>
          <span role="status">
            {remaining ? t("{0} unresolved", remaining) : t("Ready to preview")}
          </span>
          <button
            aria-label={t("Undo")}
            title={t("Undo")}
            disabled={!undo.length || busy}
            onClick={() => {
              set(undo.at(-1)!);
              remember(undo.slice(0, -1));
            }}
          >
            <Undo2 size={17} />
          </button>
        </header>
        {shared > 0 && (
          <p>{t("Shared content also appears in {0} other notes.", shared)}</p>
        )}
        {groups.map(({ plan, items }) => (
          <div key={plan.id}>
            <div className="merge-grid merge-sources">
              <span>
                <Laptop size={16} />
                {t("This device")}
                <small>{t("Based on v{0}", plan.baseVersion)}</small>
              </span>
              <span>
                <GitFork size={16} />
                {t("Merge result")}
              </span>
              <span>
                <Cloud size={16} />
                {t("Cloud version")}
                <small>v{plan.version}</small>
              </span>
            </div>
            {items.map(({ piece, id }) => {
              const chosen = selection[id];
              function side(key: "local" | "remote") {
                const mine = key === "local",
                  value = piece[key],
                  active = key === chosen?.side;
                const Icon = active ? Check : mine ? ChevronRight : ChevronLeft;
                return (
                  <button
                    data-side={key}
                    disabled={busy}
                    aria-pressed={active}
                    onClick={() => choose(id, { side: key, value })}
                  >
                    {value ? (
                      <Diff
                        value={value}
                        other={piece[mine ? "remote" : "local"] ?? ""}
                      />
                    ) : (
                      <em>{t(value === null ? "Deleted" : "Blank line")}</em>
                    )}
                    <Icon size={16} />
                  </button>
                );
              }
              return (
                <div className="merge-grid merge-row" key={id}>
                  {side("local")}
                  <label
                    data-selected={!!chosen}
                    title={
                      t("Original v{0}", plan.baseVersion) + " · " + piece.base
                    }
                  >
                    <textarea
                      rows={1}
                      disabled={busy}
                      value={chosen?.value ?? ""}
                      aria-label={t("Merge result")}
                      placeholder={
                        chosen
                          ? t(chosen.value === null ? "Deleted" : "Blank line")
                          : piece.base || t("Edit")
                      }
                      onBlur={(e) => delete e.currentTarget.dataset.editing}
                      onChange={(e) => {
                        const input = e.currentTarget;
                        choose(
                          id,
                          input.value
                            ? { side: "edit", value: input.value }
                            : undefined,
                          !input.dataset.editing,
                        );
                        input.dataset.editing = "true";
                      }}
                    />
                    <Pencil size={14} />
                  </label>
                  {side("remote")}
                </div>
              );
            })}
          </div>
        ))}
        <footer>
          <button
            className="merge-card review-apply"
            aria-haspopup="dialog"
            disabled={!!remaining || busy}
            onClick={show}
          >
            <FileText size={30} />
            <span>
              <strong>{title}</strong>
              <small>
                {rows
                  .map(({ piece, id }) =>
                    selection[id] ? selection[id].value : piece.base,
                  )
                  .filter(Boolean)
                  .join(" ") || t("Deleted")}
              </small>
            </span>
            <b>
              {t("Preview")}
              <ChevronRight size={15} />
            </b>
          </button>
          {keepBoth && (
            <button
              className="merge-both"
              disabled={busy}
              onClick={() => confirmCopy(true)}
            >
              <CopyPlus size={15} />
              {t("Keep both")}
            </button>
          )}
        </footer>
      </div>
      {keepBoth && copying && (
        <Modal
          open
          title={t("Keep both")}
          className="merge-copy-dialog"
          onOpenChange={(value) => {
            if (!busy) confirmCopy(value);
          }}
        >
          <p>
            {t(
              "Keep this device’s version and save the cloud version as a separate note?",
            )}
          </p>
          <div className="merge-toolbar">
            <button disabled={busy} onClick={() => confirmCopy(false)}>
              {t("Cancel")}
            </button>
            <button
              disabled={busy}
              className="merge-confirm"
              onClick={keepBoth}
            >
              {t("Save a copy")}
            </button>
          </div>
        </Modal>
      )}
      {preview && (
        <Modal
          open
          title={title}
          hideHeader
          showCloseButton={false}
          className="merge-dialog"
          onOpenChange={(v) => {
            if (!v && !busy) open(undefined);
          }}
        >
          <div className="merge-toolbar">
            <button disabled={busy} onClick={() => open(undefined)}>
              <ChevronLeft size={16} />
              {t("Back")}
            </button>
            <button
              className="merge-confirm"
              disabled={busy}
              onClick={() => apply(preview)}
            >
              {busy && <LoaderCircle size={15} />}
              {t(busy ? "Checking versions…" : "Merge")}
            </button>
          </div>
          <div className="merge-reading">
            <Preview
              note={note}
              doc={doc}
              repository={repository}
              plans={plans}
              answers={preview}
            />
          </div>
        </Modal>
      )}
    </>
  );
}
