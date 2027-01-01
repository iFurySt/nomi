import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { EditorState, Plugin, TextSelection } from "@tiptap/pm/state";
import { EditorView } from "@tiptap/pm/view";
import { history, redo, undo } from "@tiptap/pm/history";
import { keymap } from "@tiptap/pm/keymap";
import { baseKeymap } from "@tiptap/pm/commands";
import { Check, ExternalLink, Link2, Unlink2 } from "../components/icons";
import { useLanguage } from "../i18n/language";
import {
  recordDoc,
  recordLinkRange,
  recordSchema,
  recordSlice,
  recordSource,
  validRecordLink,
} from "./recordInline";
import "./record-editor.css";

export type EditPoint = { left?: number; top?: number; link?: number };
type LinkRange = ReturnType<typeof recordLinkRange>;

function LinkForm({
  link,
  apply,
  cancel,
}: {
  link: LinkRange;
  apply: (text: string, href: string) => void;
  cancel: () => void;
}) {
  const { t } = useLanguage();
  const [text, setText] = useState(link.text);
  const [url, setUrl] = useState(link.href);
  const href = url.trim();
  const valid = validRecordLink(href);
  return (
    <form
      className="record-link-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) apply(text || href, href);
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") {
          e.preventDefault();
          cancel();
        }
      }}
    >
      <input
        autoFocus={!link.text || !!link.href}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label={t("Link text")}
        placeholder={t("Link text")}
      />
      <div>
        <input
          autoFocus={!!link.text && !link.href}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          aria-label={t("Link address")}
          placeholder="https://"
          aria-invalid={!!href && !valid}
        />
        {valid && (
          <a
            aria-label={t("Open link")}
            title={t("Open link")}
            href={href}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink size={14} />
          </a>
        )}
        {link.href && (
          <button
            type="button"
            aria-label={t("Remove link")}
            title={t("Remove link")}
            onClick={() => apply(text || link.text, "")}
          >
            <Unlink2 size={15} />
          </button>
        )}
        <button
          type="submit"
          disabled={!valid}
          aria-label={t("Save link")}
          title={t("Save link")}
        >
          <Check size={16} />
        </button>
      </div>
    </form>
  );
}

// Only the active cell owns an editor. Its local history and draft are isolated
// from the document until commit, so Escape never undoes an unrelated change.
export function RecordEditor({
  anchor,
  label,
  point,
  value,
  maxLength,
  close,
}: {
  anchor: HTMLElement;
  label: string;
  point: EditPoint;
  value: string;
  maxLength: number;
  close: (next?: string) => void;
}) {
  const { t } = useLanguage();
  const panel = useRef<HTMLDivElement>(null);
  const mount = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const [link, setLink] = useState<LinkRange>();
  const [selected, setSelected] = useState(false);
  const [limit, setLimit] = useState(false);
  const latest = useRef(close);
  latest.current = close;
  const initial = useRef(value);
  const position = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    const root = panel.current!;
    const host = mount.current!;
    let finished = false;
    const doc = recordDoc(initial.current);
    function finish(save = true, restore = false) {
      if (finished) return;
      finished = true;
      if (restore) {
        anchor
          .querySelector<HTMLElement>(".record-preview")
          ?.focus({ preventScroll: true });
      }
      latest.current(
        save && !doc.eq(view.state.doc)
          ? recordSource(view.state.doc)
          : undefined,
      );
    }
    function editLink(pos?: number) {
      const range = recordLinkRange(view.state, pos);
      if (pos !== undefined)
        view.dispatch(
          view.state.tr.setSelection(
            TextSelection.create(view.state.doc, range.from, range.to),
          ),
        );
      setLink(range);
    }
    const view = new EditorView(host, {
      state: EditorState.create({
        doc,
        plugins: [
          history(),
          keymap({ "Mod-z": undo, "Mod-Shift-z": redo, "Mod-y": redo }),
          keymap(baseKeymap),
          new Plugin({
            filterTransaction(tr) {
              if (!tr.docChanged) return true;
              const tooLong = recordSource(tr.doc).length > maxLength;
              setLimit(tooLong);
              return !tooLong;
            },
          }),
        ],
      }),
      attributes: {
        role: "textbox",
        "aria-label": label,
        "aria-multiline": "true",
        class: "record-input",
      },
      dispatchTransaction(tr) {
        view.updateState(view.state.apply(tr));
        setSelected(!view.state.selection.empty);
      },
      handleKeyDown(v, e) {
        if (e.isComposing || v.composing || e.keyCode === 229) return false;
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
          editLink();
          return true;
        }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
          v.dispatch(
            v.state.tr.setSelection(
              TextSelection.create(
                v.state.doc,
                1,
                v.state.doc.content.size - 1,
              ),
            ),
          );
          return true;
        }
        if (e.key === "Escape") {
          finish(false, true);
          return true;
        }
        if (e.key === "Tab") {
          finish(true, true);
          return false;
        }
        if (e.key !== "Enter") return false;
        if (e.shiftKey)
          v.dispatch(
            v.state.tr
              .replaceSelectionWith(recordSchema.node("break"), false)
              .scrollIntoView(),
          );
        else finish(true, true);
        return true;
      },
      handleDOMEvents: {
        click(v, e) {
          const a = (e.target as Element).closest("a");
          if (!a || e.metaKey || e.ctrlKey) return false;
          e.preventDefault();
          editLink(v.posAtDOM(a, 0));
          return true;
        },
      },
      handlePaste(v, e) {
        if (!e.clipboardData) return false;
        const text = e.clipboardData
          .getData("text/plain")
          .replace(/\r\n?/g, "\n");
        if (!text) return true;
        const { from, to, empty } = v.state.selection;
        if (!empty && validRecordLink(text)) {
          v.dispatch(
            v.state.tr.addMark(
              from,
              to,
              recordSchema.mark("link", { href: text }),
            ),
          );
        } else
          v.dispatch(
            v.state.tr.replaceSelection(recordSlice(text)).scrollIntoView(),
          );
        return true;
      },
    });
    editor.current = view;
    const listField = anchor.closest(".collection-list-fields");
    const place = () => {
      const a = anchor.getBoundingClientRect();
      const cell = anchor.closest("td")?.getBoundingClientRect() ?? a;
      const style = getComputedStyle(anchor);
      root.style.fontFamily = style.fontFamily;
      root.style.fontWeight = style.fontWeight;
      root.style.fontSize = style.fontSize;
      root.style.color = style.color;
      // Expand short list fields to the right, keeping adjacent values visible.
      const width = listField
        ? Math.max(cell.width, 160, Math.min(260, innerWidth - cell.left - 10))
        : cell.width;
      root.style.width = Math.min(width, innerWidth - 20) + "px";
      root.style.left =
        Math.max(10, Math.min(cell.left, innerWidth - root.offsetWidth - 10)) +
        "px";
      view.dom.style.paddingInline =
        parseFloat(style.paddingLeft) + a.left - cell.left + "px";
      view.dom.style.paddingBlock =
        parseFloat(style.paddingTop) + a.top - cell.top + "px";
      root.style.top =
        Math.max(8, Math.min(cell.top, innerHeight - root.offsetHeight - 8)) +
        "px";
      root.toggleAttribute(
        "data-near-top",
        root.getBoundingClientRect().top < 42,
      );
      const form = root.querySelector<HTMLElement>(".record-link-form");
      if (form) {
        const bounds = view.dom.getBoundingClientRect();
        const line = view.coordsAtPos(view.state.selection.from);
        const top = Math.max(
          bounds.top,
          Math.min(line.top, bounds.bottom - 20),
        );
        form.style.left =
          Math.max(
            8,
            Math.min(line.left - 8, innerWidth - form.offsetWidth - 8),
          ) + "px";
        form.style.top =
          Math.max(
            8,
            top + 28 + form.offsetHeight < innerHeight - 8
              ? top + 28
              : top - form.offsetHeight - 7,
          ) + "px";
      }
    };
    position.current = place;
    place();
    view.focus();
    const rect =
      anchor.closest("td")?.getBoundingClientRect() ??
      anchor.getBoundingClientRect();
    const at =
      point.link ??
      (point.left !== undefined && point.top !== undefined
        ? view.posAtCoords({
            left: point.left - rect.left + root.getBoundingClientRect().left,
            top: point.top - rect.top + root.getBoundingClientRect().top,
          })?.pos
        : undefined) ??
      doc.content.size - 1;
    view.dispatch(
      view.state.tr
        .setSelection(TextSelection.create(doc, at))
        .scrollIntoView(),
    );
    if (point.link !== undefined) editLink(point.link);
    const visibility = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting && !view.isDestroyed) finish();
    });
    visibility.observe(anchor);
    const observer = new ResizeObserver(place);
    observer.observe(anchor);
    observer.observe(root);
    const outside = (e: Event) => {
      if (!root.contains(e.target as Node)) finish();
      else if (e.type === "pointerdown" && host.contains(e.target as Node))
        setLink(undefined);
    };
    const flush = () => finish();
    const blur = () =>
      queueMicrotask(() => {
        if (!view.isDestroyed && !root.contains(document.activeElement))
          finish();
      });
    root.addEventListener("focusout", blur);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    window.addEventListener("hashchange", flush, true);
    window.addEventListener("beforeunload", flush, true);
    window.addEventListener("nomi-flush-documents", flush, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      observer.disconnect();
      visibility.disconnect();
      root.removeEventListener("focusout", blur);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      window.removeEventListener("hashchange", flush, true);
      window.removeEventListener("beforeunload", flush, true);
      window.removeEventListener("nomi-flush-documents", flush, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      view.destroy();
      editor.current = null;
    };
  }, [anchor, label, maxLength, point]);
  useLayoutEffect(() => {
    position.current();
  }, [link]);
  function dismiss() {
    setLink(undefined);
    editor.current?.focus();
  }
  return createPortal(
    <div
      className="record-editor"
      ref={panel}
      role="dialog"
      aria-label={label}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div ref={mount} />
      {selected && !link && (
        <button
          className="record-add-link"
          title={t("Insert link")}
          aria-label={t("Insert link")}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setLink(recordLinkRange(editor.current!.state))}
        >
          <Link2 size={16} />
        </button>
      )}
      {limit && <span role="alert">{t("Maximum length: {0}", maxLength)}</span>}
      {link && (
        <LinkForm
          link={link}
          cancel={dismiss}
          apply={(text, href) => {
            const v = editor.current!;
            const marks = href ? [recordSchema.mark("link", { href })] : [];
            const tr = v.state.tr.replaceWith(
              link.from,
              link.to,
              recordSchema.text(text, marks),
            );
            v.dispatch(
              tr
                .setSelection(
                  TextSelection.create(tr.doc, link.from + text.length),
                )
                .scrollIntoView(),
            );
            if (v.state.doc.eq(tr.doc)) dismiss();
          }}
        />
      )}
    </div>,
    document.body,
  );
}
