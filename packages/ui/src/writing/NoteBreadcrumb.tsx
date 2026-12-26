import { useLanguage } from "../i18n/language";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown } from "../components/icons";
import { recentLimit, recentNoteIds } from "./recent-notes";
import { useLayoutEffect, useRef } from "react";
import { noteAncestors, type CanvasNote } from "@nomi/core";
import type { CanvasRepository } from "@nomi/platform";
import { NoteIcon } from "./NoteIcon";

type BreadcrumbProps = {
  profile: string;
  documentId: string;
  notes: CanvasNote[];
  note: CanvasNote;
  repository: CanvasRepository;
  onChoose: (id: string) => void;
};

function NoteTitle({ title }: { title: string }) {
  return (
    <span
      className="notes-breadcrumb-title"
      onMouseEnter={({ currentTarget: label }) => {
        label.title = label.scrollWidth > label.clientWidth ? title : "";
      }}
    >
      {title}
    </span>
  );
}

// Only read visit history and resolve icons while the menu is mounted.
function RecentNotes({
  profile,
  documentId,
  notes,
  note,
  repository,
  onChoose,
}: BreadcrumbProps) {
  const { t } = useLanguage();
  const byId = new Map(notes.map((entry) => [entry.id, entry]));
  const ids = [
    ...new Set([note.id, ...recentNoteIds(profile, documentId)]),
  ].slice(0, recentLimit);
  return ids.map((id) => {
    const entry = byId.get(id);
    if (!entry) return null;
    const title = entry.title || t("未命名文稿");
    const current = id === note.id;
    return (
      <Menu.Item
        key={id}
        className="dropdown-item"
        data-note-id={id}
        aria-current={current ? "page" : undefined}
        textValue={title}
        onSelect={() => {
          if (!current) onChoose(id);
        }}
      >
        <NoteIcon note={entry} repository={repository} />
        <NoteTitle title={title} />
        {current && <Check size={14} aria-hidden />}
      </Menu.Item>
    );
  });
}

export function NoteBreadcrumb(props: BreadcrumbProps) {
  const { notes, note, repository, onChoose } = props;
  const { t } = useLanguage();
  const viewport = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    // Keep the current page visible in deep paths; ancestors remain scrollable.
    const element = viewport.current;
    if (!element) return;
    const revealCurrent = () => {
      element.scrollLeft = element.scrollWidth;
    };
    const observer = new ResizeObserver(revealCurrent);
    observer.observe(element);
    element.querySelectorAll("li").forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, [note.id]);
  const path = [...noteAncestors(notes, note.id), note];
  return (
    <nav className="notes-breadcrumb" aria-label={t("文稿路径")} ref={viewport}>
      <ol>
        {path.map((entry, index) => {
          const title = entry.title || t("未命名文稿");
          const content = (
            <>
              {entry.icon && <NoteIcon note={entry} repository={repository} />}
              <NoteTitle title={title} />
            </>
          );
          return (
            <li key={entry.id}>
              {index > 0 && (
                <span className="notes-breadcrumb-separator" aria-hidden="true">
                  /
                </span>
              )}
              {entry.id === note.id ? (
                <Menu.Root modal={false}>
                  <Menu.Trigger asChild>
                    <button
                      type="button"
                      className="notes-breadcrumb-current"
                      aria-current="page"
                      aria-label={title + " · " + t("Recent notes")}
                    >
                      {content}
                      <ChevronDown size={12} aria-hidden />
                    </button>
                  </Menu.Trigger>
                  <Menu.Portal>
                    <Menu.Content
                      className="dropdown-menu notes-recent-menu"
                      align="start"
                      sideOffset={5}
                      collisionPadding={8}
                      aria-label={t("Recent notes")}
                    >
                      <RecentNotes {...props} />
                    </Menu.Content>
                  </Menu.Portal>
                </Menu.Root>
              ) : (
                <button type="button" onClick={() => onChoose(entry.id)}>
                  {content}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
