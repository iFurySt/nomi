import { createContext, useContext } from "react";
import {
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from "@tiptap/react";
import type { CanvasDocument } from "@nomi/core";
import type { CanvasRepository } from "@nomi/platform";
import { InlineNote, type ReferenceBlock } from "./inlineNote";
import { NoteReference } from "./NoteLink";

export type InlineReferenceContext = {
  document: CanvasDocument;
  repository: CanvasRepository;
  onChoose: (id: string) => void;
};
export const ReferenceContext = createContext<InlineReferenceContext | null>(
  null,
);

function InlineNoteView({ node }: NodeViewProps) {
  const context = useContext(ReferenceContext);
  return (
    <NodeViewWrapper as="span" contentEditable={false}>
      {context ? (
        <NoteReference
          document={context.document}
          repository={context.repository}
          onChoose={context.onChoose}
          block={{ ...node.attrs, type: "note-reference" } as ReferenceBlock}
        />
      ) : (
        node.attrs.title
      )}
    </NodeViewWrapper>
  );
}

export const WritingInlineNote = InlineNote.extend({
  addNodeView: () => ReactNodeViewRenderer(InlineNoteView, { as: "span" }),
});
