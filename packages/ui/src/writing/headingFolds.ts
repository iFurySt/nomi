import {
  Extension,
  type Editor,
  type TiptapEditorHTMLElement,
} from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { toggleWritingFold } from "./writingFolds";
import { reserveFoldSpace } from "./FoldButton";

// A chapter may begin and end in different editors. Keep its visibility out of
// the schema and let ProseMirror own all attributes inside editable content.
const hidden = new PluginKey<DecorationSet>("sectionVisibility");
export const SectionVisibility = Extension.create({
  name: "sectionVisibility",
  onSelectionUpdate({ editor }) {
    if (
      !editor.isFocused ||
      hidden.getState(editor.state) === DecorationSet.empty
    )
      return;
    const { $head } = editor.state.selection;
    if (!$head.depth) return;
    const target = editor.view.nodeDOM($head.before(1));
    if (target instanceof HTMLElement) revealHeadingHit(target);
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: hidden,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, previous) =>
            tr.getMeta(hidden) ?? previous.map(tr.mapping, tr.doc),
        },
        props: { decorations: (state) => hidden.getState(state) },
      }),
    ];
  },
});

const owners = new WeakMap<Element, HTMLElement[]>();
const level = (el: Element) =>
  el.matches("h1,h2,h3,h4,h5,h6") ? Number(el.tagName[1]) : 0;
const body = (row: Element) =>
  row.querySelector<TiptapEditorHTMLElement>(
    ".writing-rich-frame .tiptap, .writing-protected > .canvas-markdown",
  );

export function hasSection(title: HTMLElement) {
  if (!level(title)) return false;
  const row = title.closest(".writing-block");
  let next = title.nextElementSibling;
  while (next?.matches("p:empty,p:has(>br:only-child),.ProseMirror-widget"))
    next = next.nextElementSibling;
  // Draft rows are insertion points. They do not create a section on their own.
  if (!next && row && !row.closest(".writing-columns")) {
    let sibling = row.nextElementSibling;
    while (sibling?.hasAttribute("data-writing-draft"))
      sibling = sibling.nextElementSibling;
    if (sibling)
      next = sibling.matches(".writing-columns")
        ? sibling
        : (body(sibling)?.firstElementChild ?? sibling);
  }
  return !!next && (!level(next) || level(next) > level(title));
}

function mark(el: HTMLElement, parents: HTMLElement[], editable = false) {
  if (parents.length) owners.set(el, parents);
  else owners.delete(el);
  if (!editable) el.classList.toggle("section-hidden", !!parents.length);
}

function layout(article: Element, editing = false) {
  if (!article.querySelector(".heading-folded,.section-hidden")) return;
  let parents: HTMLElement[] = [];
  let caret: HTMLElement | undefined;
  function section(row: HTMLElement) {
    const root = body(row);
    if (!root) return mark(row, parents);
    const editor = root.editor;
    const nodes = [...root.children].filter(
      (el): el is HTMLElement =>
        el instanceof HTMLElement && !el.matches(".ProseMirror-widget"),
    );
    const concealed = new Set<number>();
    nodes.forEach((el, index) => {
      const depth = level(el);
      if (depth) parents = parents.filter((parent) => level(parent) < depth);
      if (parents.length) concealed.add(index);
      mark(el, parents, !!editor);
      if (depth && el.classList.contains("heading-folded"))
        parents = [...parents, el];
    });
    // A fully hidden editor must not leave a margin or a floating block handle.
    row.classList.toggle(
      "section-hidden",
      nodes.length > 0 && concealed.size === nodes.length,
    );
    if (!editor || editor.isDestroyed) return;
    const { state } = editor;
    // Enter or paste below a folded heading creates a *new* selection before
    // its paragraph has a decoration. Reopen its section on this layout pass.
    const index = state.selection.$head.index(0);
    if (editing && editor.isFocused && concealed.has(index))
      caret = nodes[index];
    const decorations: Decoration[] = [];
    state.doc.forEach((node, pos, index) => {
      if (concealed.has(index))
        decorations.push(
          Decoration.node(pos, pos + node.nodeSize, {
            class: "section-hidden",
          }),
        );
    });
    const previous = hidden.getState(state)?.find() ?? [];
    if (
      previous.length !== decorations.length ||
      previous.some(
        (d, i) => d.from !== decorations[i].from || d.to !== decorations[i].to,
      )
    )
      editor.view.dispatch(
        state.tr
          .setMeta(hidden, DecorationSet.create(state.doc, decorations))
          .setMeta("addToHistory", false),
      );
  }
  for (const row of article.children) {
    if (!(row instanceof HTMLElement)) continue;
    if (row.matches(".writing-columns")) {
      mark(row, parents);
      const outer = parents;
      for (const column of row.children) {
        parents = [];
        if (column instanceof HTMLElement) section(column);
      }
      parents = outer;
    } else if (row.matches(".writing-block,.writing-image-line")) section(row);
  }
  article.dispatchEvent(new Event("section-visibility"));
  if (caret) revealHeadingHit(caret);
}

export function observeSections(article: HTMLElement) {
  const observer = new MutationObserver((records) => {
    if (
      records.some(
        ({ target }) =>
          target instanceof Element &&
          target.matches(
            ".writing-article,.writing-columns,.writing-block,.writing-rich-frame > div:first-child,.tiptap,.canvas-markdown",
          ),
      )
    )
      layout(article, true);
  });
  observer.observe(article, { childList: true, subtree: true });
  layout(article);
  return () => observer.disconnect();
}

export function revealHeadingHit(target: Element) {
  if (!target.closest(".section-hidden")) return;
  const article = target.closest(".writing-article");
  if (!article) return;
  for (
    let el: Element | null = target;
    el && el !== article;
    el = el.parentElement
  ) {
    for (const parent of owners.get(el) ?? []) {
      const editor = parent.closest<TiptapEditorHTMLElement>(".tiptap")?.editor;
      if (editor && !editor.isDestroyed && parent.matches(".heading-folded"))
        toggleWritingFold(editor, editor.view.posAtDOM(parent, 0) - 1);
    }
  }
  layout(article);
}

export function toggleHeading(editor: Editor, pos: number, title: HTMLElement) {
  const article = title.closest<HTMLElement>(".writing-article");
  if (!article || editor.isDestroyed || editor.view.composing) return;
  const closing = !title.matches(".heading-folded");
  const active = document.activeElement;
  const caret = window.getSelection()?.focusNode?.parentElement;
  if (closing) reserveFoldSpace(article);
  toggleWritingFold(editor, pos);
  layout(article);
  if (
    closing &&
    (active?.closest(".section-hidden") || caret?.closest(".section-hidden"))
  ) {
    editor.commands.setTextSelection(
      pos + editor.state.doc.nodeAt(pos)!.nodeSize - 1,
    );
    editor.view.focus();
  }
}
