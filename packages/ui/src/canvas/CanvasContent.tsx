import { useComposedText } from "../writing/useComposedText";
import type { CanvasDocumentData } from "./useCanvasDocument";
import { useLanguage } from "../i18n/language";
import { useId } from "react";
import { Paperclip, ImagePlus, FlaskConical } from "../components/icons";
import type { CanvasDocument, CanvasCommand, CanvasNote } from "@nomi/core";
import type { CanvasRepository } from "@nomi/platform";
import { AssetContent } from "./AssetContent";
export { AssetContent } from "./AssetContent";
import { standaloneLink } from "../../../core/src/preview";
import { UrlPreview } from "./UrlPreview";
import { Markdown } from "./Markdown";
import { InteractiveBlock } from "./InteractiveBlock";
import { referenceAttrs } from "../writing/inlineNote";
import { NoteReference } from "../writing/NoteLink";
import { CanvasShapeContent } from "./CanvasShapeContent";
import { EmbeddedCanvasBlock } from "./EmbeddedCanvasBlock";
export function CanvasContent({
  document,
  contentId,
  profile,
  repository,
  editing,
  onEdit,
  imageEdit,
  onAttach,
  onInteractive,
  endGroup,
}: {
  document: CanvasDocument;
  contentId: string;
  profile: string;
  repository: CanvasRepository;
  editing: boolean;
  onEdit: (commands: CanvasCommand[], group?: string) => void;
  imageEdit?: CanvasDocumentData["edit"];
  onAttach: (noteId: string) => void;
  onInteractive: (noteId: string) => void;
  endGroup: () => void;
}) {
  const { t } = useLanguage();
  const prefix = useId();
  const block = (id: string) => {
    const b = document.blocks.find((b) => b.id === id)!;
    if (b.type === "canvas")
      return <EmbeddedCanvasBlock key={id} block={b} profile={profile} />;
    if (b.type === "note-reference")
      return (
        <NoteReference
          key={id}
          block={b}
          document={document}
          repository={repository}
        />
      );
    if (b.type === "markdown") {
      const link = standaloneLink(b.source);
      return editing ? (
        <div key={id} className="canvas-source-block">
          <label htmlFor={`${prefix}-${id}`}>Markdown / LaTeX</label>
          <MarkdownInput
            id={id}
            prefix={prefix}
            value={b.source}
            onEdit={onEdit}
            endGroup={endGroup}
          />
        </div>
      ) : link ? (
        <UrlPreview key={id} blockKey={document.id + "." + id} info={link} />
      ) : (
        <div key={id}>
          <Markdown
            source={b.source}
            renderReference={
              b.source.includes("](#nomi-note/")
                ? (source) => {
                    const attrs = referenceAttrs(source);
                    return (
                      attrs && (
                        <NoteReference
                          block={{ ...attrs, type: "note-reference" }}
                          document={document}
                          repository={repository}
                        />
                      )
                    );
                  }
                : undefined
            }
          />
        </div>
      );
    }
    if (b.type === "interactive")
      return (
        <InteractiveBlock
          key={id}
          program={b.program}
          profile={profile}
          documentId={document.id}
          blockId={b.id}
          onApply={(program) => {
            endGroup();
            onEdit([{ type: "set_interactive", id: b.id, program }]);
          }}
        />
      );
    if (b.type === "shape")
      return (
        <CanvasShapeContent
          key={id}
          block={b}
          editing={editing}
          onEdit={onEdit}
          endGroup={endGroup}
        />
      );
    return (
      <AssetContent
        edit={imageEdit}
        key={id}
        block={b}
        onCaptionChange={
          editing && b.type === "image"
            ? (caption) =>
                onEdit(
                  [{ type: "set_image_caption", id: b.id, caption }],
                  `caption:${b.id}`,
                )
            : undefined
        }
        onCaptionBlur={endGroup}
        document={document}
        repository={repository}
      />
    );
  };
  const note = document.notes.find((n) => n.id === contentId);
  return (
    <div
      className={`canvas-content ${editing ? "is-editing" : ""}`}
      data-canvas-scroll
    >
      {note ? (
        <>
          {note.blocks.map(block)}
          {editing && (
            <div className="canvas-note-inserts">
              <button onClick={() => onAttach(note.id)}>
                <ImagePlus size={14} />
                <Paperclip size={14} /> {t("图片或文件")}
              </button>
              <button onClick={() => onInteractive(note.id)}>
                <FlaskConical size={14} /> {t("交互块")}
              </button>
            </div>
          )}
        </>
      ) : (
        block(contentId)
      )}
    </div>
  );
}
function MarkdownInput({
  id,
  prefix,
  value,
  onEdit,
  endGroup,
}: {
  id: string;
  prefix: string;
  value: string;
  onEdit: (commands: CanvasCommand[], group?: string) => void;
  endGroup: () => void;
}) {
  const input = useComposedText(
    value,
    (source) => {
      if (source !== value) onEdit([{ type: "set_markdown", id, source }], id);
    },
    endGroup,
  );
  return (
    <textarea
      id={`${prefix}-${id}`}
      data-markdown={id}
      {...input}
      spellCheck={false}
    />
  );
}
export function NoteTitle({
  note,
  onEdit,
  endGroup,
}: {
  note: CanvasNote;
  onEdit: (commands: CanvasCommand[], group?: string) => void;
  endGroup: () => void;
}) {
  const { t } = useLanguage();
  const input = useComposedText(
    note.title,
    (title) => {
      if (title !== note.title)
        onEdit([{ type: "rename_note", id: note.id, title }], note.id);
    },
    endGroup,
  );
  return (
    <input
      className="canvas-note-title-input"
      aria-label={t("笔记标题")}
      title={t("编辑标题（可选）")}
      {...input}
      maxLength={200}
      placeholder={t("添加标题")}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (
          !event.nativeEvent.isComposing &&
          (event.key === "Enter" || event.key === "Escape")
        ) {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.blur();
        }
      }}
    />
  );
}
