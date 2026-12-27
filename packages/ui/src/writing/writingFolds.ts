import {
  Extension,
  type Editor,
  type TiptapEditorHTMLElement,
} from "@tiptap/core";
import type { Node, ResolvedPos } from "@tiptap/pm/model";
import {
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { isList, isListItem } from "./textStructure";

type Positions = Map<number, number>;
const folds = new PluginKey<{
  positions: Positions;
  decorations: DecorationSet;
}>("writingFolds");

export function hasSublist(item: Node) {
  return isListItem(item) && item.children.some(isList);
}

// Markdown items have no persistent ID. Verify a saved position against the
// first paragraph without copying manuscript text into preferences.
function signature(item: Node) {
  const label =
    item.type.name === "heading"
      ? `h${item.attrs.level}:${item.textContent}`
      : (item.firstChild?.textContent ?? "");
  let hash = 0;
  for (let i = 0; i < label.length; i++)
    hash = (Math.imul(hash, 31) + label.charCodeAt(i)) | 0;
  return hash;
}

function isAnchor(item: Node) {
  return (
    hasSublist(item) || (item.type.name === "heading" && item.attrs.level <= 3)
  );
}

function restore(key: string, doc: Node) {
  const saved = new Map<number, number>();
  try {
    for (const [pos, hash] of JSON.parse(localStorage.getItem(key) ?? "[]")) {
      if (!Number.isInteger(pos) || pos < 0 || pos >= doc.content.size)
        continue;
      const item = doc.nodeAt(pos);
      if (item && isAnchor(item) && signature(item) === hash)
        saved.set(pos, hash);
    }
  } catch {
    // Preferences may be unavailable.
  }
  return saved;
}

function ancestors($pos: ResolvedPos) {
  const parents: number[] = [];
  for (let d = 1; d < $pos.depth; d++)
    if (isListItem($pos.node(d)) && isList($pos.node(d + 1)))
      parents.push($pos.before(d));
  return parents;
}

function decorate(doc: Node, positions: Positions) {
  const decorations = DecorationSet.create(
    doc,
    [...positions.keys()].map((pos) => {
      const node = doc.nodeAt(pos)!;
      return Decoration.node(pos, pos + node.nodeSize, {
        class: node.type.name === "heading" ? "heading-folded" : "list-folded",
      });
    }),
  );
  return { positions, decorations };
}

function remap(tr: Transaction, previous: Positions) {
  const next: Positions = new Map();
  for (const [pos, hash] of previous) {
    // Map inside the opening token so changing a checkbox retains its fold.
    const mapped = tr.mapping.mapResult(pos + 1);
    // A wholesale history restore has no mapping. Verify the original position.
    const at = mapped.deleted ? pos : mapped.pos - 1;
    if (at < 0 || at >= tr.doc.content.size) continue;
    const item = tr.doc.nodeAt(at);
    if (!item || !isAnchor(item)) continue;
    const label = signature(item);
    if (!mapped.deleted || label === hash) next.set(at, label);
  }
  return next;
}

export const WritingFolds = Extension.create({
  name: "writingFolds",
  addOptions: () => ({ storageKey: "" }),
  addProseMirrorPlugins() {
    const key = this.options.storageKey;
    return [
      new Plugin({
        key: folds,
        state: {
          init: (_, { doc }) => decorate(doc, restore(key, doc)),
          apply(tr, state) {
            const previous = state.positions;
            const toggle: number | undefined = tr.getMeta(folds);
            if (!previous.size && toggle === undefined) return state;
            const reveal =
              tr.selectionSet || tr.docChanged
                ? [
                    ...ancestors(tr.selection.$anchor),
                    ...ancestors(tr.selection.$head),
                  ]
                : [];
            if (
              !tr.docChanged &&
              toggle === undefined &&
              !reveal.some((pos) => previous.has(pos))
            )
              return state;
            const next = tr.docChanged
              ? remap(tr, previous)
              : new Map(previous);
            if (toggle !== undefined) {
              const item = tr.doc.nodeAt(toggle);
              if (!next.delete(toggle) && item && isAnchor(item))
                next.set(toggle, signature(item));
            }
            for (const pos of reveal) next.delete(pos);
            const unchanged =
              next.size === previous.size &&
              [...next].every(([pos, hash]) => previous.get(pos) === hash);
            return decorate(tr.doc, unchanged ? previous : next);
          },
        },
        props: {
          decorations: (state) => folds.getState(state)?.decorations,
        },
        view: () => ({
          update(view, previous) {
            const positions = folds.getState(view.state)?.positions;
            if (positions === folds.getState(previous)?.positions) return;
            try {
              if (positions?.size)
                localStorage.setItem(key, JSON.stringify([...positions]));
              else localStorage.removeItem(key);
            } catch {
              // Folding remains available in memory.
            }
          },
        }),
      }),
    ];
  },
});

export function toggleWritingFold(editor: Editor, pos: number) {
  if (editor.isDestroyed || editor.view.composing) return;
  const { tr, selection } = editor.state;
  const item = tr.doc.nodeAt(pos);
  if (!item || !isAnchor(item)) return;
  if (
    isListItem(item) &&
    !folds.getState(editor.state)?.positions.has(pos) &&
    [selection.$anchor, selection.$head].some((end) =>
      ancestors(end).includes(pos),
    )
  )
    tr.setSelection(
      TextSelection.create(tr.doc, pos + item.firstChild!.nodeSize),
    );
  editor.view.dispatch(tr.setMeta(folds, pos).setMeta("addToHistory", false));
}

export function revealListHit(element: HTMLElement) {
  if (!element.closest(".list-folded")) return;
  const editor = element.closest<TiptapEditorHTMLElement>(".tiptap")?.editor;
  if (!editor || editor.isDestroyed) return;
  const point = editor.view.posAtDOM(element, 0);
  for (const pos of ancestors(editor.state.doc.resolve(point)))
    if (folds.getState(editor.state)?.positions.has(pos))
      toggleWritingFold(editor, pos);
}
