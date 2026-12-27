import { LinkFrame, useLinkView } from "../canvas/LinkFrame";
import { noteAncestors } from "@nomi/core";
import { useLanguage } from "../i18n/language";
import { FileText, ChevronRight } from "../components/icons";
import type { CanvasNote, CanvasDocument, CanvasBlock } from "@nomi/core";
import type { CanvasRepository } from "@nomi/platform";
import { NoteIcon } from "./NoteIcon";
import "./note-links.css";

export function NoteLink({
  note,
  title,
  path,
  inline,
  repository,
  onChoose,
}: {
  note?: CanvasNote;
  title?: string;
  path?: string;
  inline?: boolean;
  repository: CanvasRepository;
  onChoose: (id: string) => void;
}) {
  const { t } = useLanguage();
  const label = note?.title || title || t("未命名文稿");
  return (
    <button
      type="button"
      className="note-link"
      disabled={!note}
      title={note ? label : t("{0}（文稿不可用）", label)}
      onClick={() => note && onChoose(note.id)}
    >
      {note ? (
        <NoteIcon note={note} repository={repository} />
      ) : (
        <FileText size={18} aria-hidden="true" />
      )}
      {path ? (
        <span className="note-reference-label">
          <span className="note-link-title">{label}</span>
          <span className="note-reference-path">{path}</span>
        </span>
      ) : (
        <span className="note-link-title">{label}</span>
      )}
      {!note && <small>{t("文稿不可用")}</small>}
      {note && !inline && (
        <ChevronRight
          className="note-link-chevron"
          size={14}
          aria-hidden="true"
        />
      )}
    </button>
  );
}

export function NoteReference({
  block,
  document,
  repository,
  onChoose,
}: {
  block: Extract<CanvasBlock, { type: "note-reference" }>;
  document: CanvasDocument;
  repository: CanvasRepository;
  onChoose?: (id: string) => void;
}) {
  const target =
    block.documentId === document.id
      ? document.notes.find((n) => n.id === block.noteId)
      : undefined;
  const { t } = useLanguage();
  const key = "nomi.note-reference.view." + document.id + "." + block.id;
  const [mode, select] = useLinkView(key, "Inline");
  const card = mode === "Card";
  const choose =
    onChoose ??
    ((id: string) => {
      location.hash = `/notes?note=${encodeURIComponent(id)}`;
    });
  if (!target)
    return (
      <span className="note-reference attachment" data-view="Inline">
        <NoteLink
          title={block.title}
          inline
          repository={repository}
          onChoose={choose}
        />
      </span>
    );
  const path = card
    ? noteAncestors(document.notes, target.id)
        .map((note) => note.title || t("未命名文稿"))
        .join(" / ") || t("Top level")
    : undefined;
  return (
    <LinkFrame
      provider="note"
      mode={card ? "Card" : "Inline"}
      canPreview={false}
      onChange={select}
    >
      <NoteLink
        note={target}
        title={block.title}
        path={path}
        inline={!card}
        repository={repository}
        onChoose={choose}
      />
    </LinkFrame>
  );
}
