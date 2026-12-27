import { HintButton } from "../components/Tooltip";
import { contentLinkURL } from "@nomi/core";
import * as Popover from "@radix-ui/react-popover";
import { getMarkRange, type Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { Unlink2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Copy,
  Link,
  Pencil,
  X,
} from "../components/icons";
import { useLanguage } from "../i18n/language";
import type { TextRange } from "./SelectionToolbar";
import "./link-popover.css";

export function linkSession(
  editor: Editor,
  range: TextRange,
  anchor?: HTMLAnchorElement,
) {
  const { doc, schema } = editor.state;
  const type = schema.marks.link;
  const mark = getMarkRange(doc.resolve(range.from), type);
  const existing = mark && mark.to >= range.to ? mark : undefined;
  const { from, to } = existing ?? range;
  const node = doc.resolve(from);
  const attrs = existing
    ? type.isInSet(node.nodeAfter?.marks ?? [])?.attrs
    : undefined;
  const text = doc.textBetween(from, to, "\n", "\n");
  return {
    doc,
    from,
    to,
    text,
    attrs,
    anchor,
    href: String(attrs?.href ?? ""),
    canRename: node.sameParent(doc.resolve(to)) && !text.includes("\n"),
  };
}
export type LinkSession = ReturnType<typeof linkSession>;

export function LinkPopover({
  editor,
  session,
  close,
}: {
  editor: Editor;
  session: LinkSession;
  close: () => void;
}) {
  const { t } = useLanguage();
  const { from, to, text, href, anchor, doc, canRename } = session;
  const [editing, setEditing] = useState(!anchor);
  const [label, setLabel] = useState(text);
  const [address, setAddress] = useState(
    href || (contentLinkURL(text) ? text : ""),
  );
  const [copy, setCopy] = useState<"ready" | "done" | "failed">("ready");
  const url = address.trim();
  const valid =
    !!contentLinkURL(url) &&
    !/[\s<>]/.test(url) &&
    !/^mailto:($|\?)/i.test(url);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const virtual = useRef({
    getBoundingClientRect: () => {
      if (editor.isDestroyed || editor.state.doc !== doc) return new DOMRect();
      if (anchor) return anchor.getBoundingClientRect();
      const start = editor.view.coordsAtPos(from);
      const end = editor.view.coordsAtPos(to);
      return new DOMRect(
        start.left,
        start.top,
        end.top === start.top ? end.right - start.left : 1,
        start.bottom - start.top,
      );
    },
  });
  useEffect(() => {
    const dismiss = () => close();
    editor.on("update", dismiss);
    editor.on("selectionUpdate", dismiss);
    return () => {
      editor.off("update", dismiss);
      editor.off("selectionUpdate", dismiss);
    };
  }, [editor, close]);
  useEffect(() => {
    if (editing) {
      input.current?.focus({ preventScroll: true });
      input.current?.select();
      return;
    }
    if (!anchor || !panel.current) return;
    // Allow crossing the gap between the link and its controls.
    let timeout: number;
    const stop = () => window.clearTimeout(timeout);
    const leave = () => {
      stop();
      timeout = window.setTimeout(() => {
        if (!panel.current?.matches(":focus-within:has(:focus-visible)"))
          close();
      }, 220);
    };
    const elements = [anchor, panel.current];
    for (const el of elements) {
      el.addEventListener("pointerenter", stop);
      el.addEventListener("pointerleave", leave);
    }
    return () => {
      stop();
      for (const el of elements) {
        el.removeEventListener("pointerenter", stop);
        el.removeEventListener("pointerleave", leave);
      }
    };
  }, [anchor, editing, close]);
  function finish() {
    close();
    if (!editor.isDestroyed)
      editor.commands.focus(undefined, { scrollIntoView: false });
  }
  function apply(remove = false) {
    if (editor.isDestroyed || editor.state.doc !== doc) return close();
    const { schema, tr } = editor.state;
    const link = schema.marks.link;
    const title = label.trim() ? label : url;
    let end = to;
    if (remove) tr.removeMark(from, to, link);
    else {
      if (!valid) return;
      const mark = link.create({
        ...session.attrs,
        href: url.replaceAll("(", "%28").replaceAll(")", "%29"),
      });
      if (canRename && (from === to || title !== text)) {
        const start = doc.resolve(from);
        const marks =
          from === to ? start.marks() : (start.nodeAfter?.marks ?? []);
        tr.replaceWith(from, to, schema.text(title, mark.addToSet(marks)));
        end = from + title.length;
      } else tr.addMark(from, to, mark);
    }
    tr.setSelection(
      TextSelection.create(tr.doc, anchor || from === to ? end : from, end),
    );
    editor.view.dispatch(tr.setMeta("preventAutolink", true));
    finish();
  }
  const open = valid && (
    <a
      aria-label={t("Open link")}
      title={url}
      href={url}
      target="_blank"
      rel="noreferrer"
    >
      <ArrowUpRight size={17} />
      <span>{editing ? t("Open link") : url}</span>
    </a>
  );
  const copyLabel = t(
    copy === "done"
      ? "Copied"
      : copy === "failed"
        ? "Copy failed. Try again."
        : "Copy link",
  );
  const tools = (
    <>
      <HintButton
        type="button"
        aria-label={copyLabel}
        title={copyLabel}
        disabled={!url}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setCopy("done");
          } catch {
            setCopy("failed");
          }
        }}
      >
        {copy === "done" ? <Check size={17} /> : <Copy size={17} />}
      </HintButton>
      {!editing && (
        <HintButton
          type="button"
          aria-label={t("Edit link")}
          title={t("Edit link")}
          onClick={() => setEditing(true)}
        >
          <Pencil size={17} />
        </HintButton>
      )}
      {href && (
        <HintButton
          type="button"
          aria-label={t("Remove link")}
          title={t("Remove link")}
          onClick={() => apply(true)}
        >
          <Unlink2 size={15} />
        </HintButton>
      )}
    </>
  );
  return (
    <Popover.Root open onOpenChange={(value) => !value && close()}>
      <Popover.Anchor virtualRef={virtual} />
      <Popover.Portal>
        <Popover.Content
          ref={panel}
          className={
            "writing-link-tools " +
            (editing ? "property-popover property-editor" : "link-preview action-surface")
          }
          aria-label={t(href ? "Edit link" : "Insert link")}
          side="top"
          sideOffset={7}
          hideWhenDetached
          collisionPadding={12}
          updatePositionStrategy="always"
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => {
            e.preventDefault();
            if (editing) finish();
            else close();
          }}
        >
          {editing ? (
            <form
              className="property-form"
              onSubmit={(e) => {
                e.preventDefault();
                apply();
              }}
            >
              {canRename && (
                <div className="property-title">
                  <input
                    aria-label={t("Link text")}
                    placeholder={t("Link text")}
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                  />
                </div>
              )}
              <label className="link-destination">
                <Link size={16} />
                <input
                  ref={input}
                  aria-label={t("Link address")}
                  placeholder="https://"
                  spellCheck={false}
                  value={address}
                  aria-invalid={!!url && !valid}
                  onChange={(e) => {
                    setAddress(e.target.value);
                    setCopy("ready");
                  }}
                />
              </label>
              {!!url && !valid && (
                <small>{t("Use an http, https or mailto address.")}</small>
              )}
              <div className="property-toolbar">
                {open}
                {tools}
                <div className="property-actions">
                  <button
                    type="button"
                    className="property-cancel"
                    aria-label={t("Cancel")}
                    title={t("Cancel")}
                    onClick={finish}
                  >
                    <X size={18} />
                  </button>
                  <button
                    type="submit"
                    className="property-save"
                    aria-label={t("Save link")}
                    title={t("Save link")}
                    disabled={!valid}
                  >
                    <Check size={19} />
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <div className="action-row">
              {open || <span>{href}</span>}
              <span className="action-divider" />
              {tools}
            </div>
          )}
          {copy === "failed" && <small role="alert">{copyLabel}</small>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
