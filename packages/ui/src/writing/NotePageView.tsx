import * as Menu from "@radix-ui/react-dropdown-menu";
import * as Popover from "@radix-ui/react-popover";
import { useLayoutEffect, useMemo, useState, type RefObject } from "react";
import type { CanvasNote } from "@nomi/core";
import {
  CanvasIcon,
  Check,
  ChevronRight,
  FileText,
  PanelsTopLeft,
  Pencil,
  Pin,
  PinFilled,
  Plus,
} from "../components/icons";
import { useLanguage } from "../i18n/language";
import type { WritingRow } from "./writingRows";
import { NoteMenu, type NoteActions } from "./NoteMenu";
import { revealBodyEvent } from "./reveal-note-body";
import {
  nextName,
  notePageViews,
  type PageView,
  type ViewKind,
} from "./notePageViews";
import "./note-page-view.css";

const icons = {
  document: FileText,
  collection: PanelsTopLeft,
  canvas: CanvasIcon,
};
const types = ["collection", "canvas"] as const;

function ViewForm({
  views,
  editing,
  onSubmit,
}: {
  views: PageView[];
  editing?: PageView;
  onSubmit: (kind: ViewKind, name: string) => void;
}) {
  const { t } = useLanguage();
  const [kind, setKind] = useState<ViewKind>(
    editing?.kind === "canvas" ? "canvas" : "collection",
  );
  const [subnotes, setSubnotes] = useState(false);
  const [value, setValue] = useState(editing?.name ?? "");
  const names = new Set(
    views.filter((v) => v.id !== editing?.id).map((v) => v.name),
  );
  const suggested = nextName(
    t(
      kind === "collection" ? (subnotes ? "Subnotes" : "Collection") : "Canvas",
    ),
    names,
  );
  const name = value.trim() || (editing ? "" : suggested);
  const duplicate = names.has(name);
  const valid =
    !!name && !duplicate && name.length <= (kind === "canvas" ? 200 : 100);
  return (
    <form
      className="note-view-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid)
          onSubmit(kind === "collection" && subnotes ? "children" : kind, name);
      }}
    >
      {!editing && (
        <div className="note-view-types">
          {types.map((type) => {
            const Icon = icons[type];
            return (
              <button
                key={type}
                type="button"
                data-kind={type}
                aria-pressed={type === kind}
                onClick={(e) => {
                  setKind(type);
                  e.currentTarget.form
                    ?.querySelector<HTMLInputElement>(".note-view-entry input")
                    ?.focus();
                }}
              >
                <Icon size={16} />
                {t(type === "collection" ? "Collection" : "Canvas")}
              </button>
            );
          })}
        </div>
      )}
      <div className="note-view-entry">
        <input
          aria-label={t("View name")}
          value={value}
          placeholder={suggested}
          maxLength={kind === "canvas" ? 200 : 100}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={duplicate}
        />
        <button
          type="submit"
          disabled={!valid}
          aria-label={t(editing ? "Save" : "Add view")}
        >
          <Check size={17} />
        </button>
      </div>
      {duplicate && <span role="alert">{t("This view name is taken.")}</span>}
      {!editing && kind === "collection" && (
        <button
          type="button"
          role="switch"
          className="note-view-subnotes"
          aria-checked={subnotes}
          onClick={() => setSubnotes(!subnotes)}
        >
          <FileText size={15} />
          {t("Use subnotes as rows")}
          <span
            className={subnotes ? "setting-switch on" : "setting-switch"}
            aria-hidden="true"
          >
            <span />
          </span>
        </button>
      )}
    </form>
  );
}

export function NotePageMenu({
  actions,
  model,
  onChoose,
  onSave,
  onDefault,
}: {
  actions: NoteActions;
  model: ReturnType<typeof useNotePageView>;
  onChoose: (target: string) => void;
  onSave: (kind: ViewKind, name: string, editing?: PageView) => void;
  onDefault: () => void;
}) {
  const { t } = useLanguage();
  const { views, current, pinned } = model;
  const [form, setForm] = useState<{ renameId?: string }>();
  const Icon = icons[current.kind];
  const compact = !!window.nomiDesktop;
  const isDefault = current.id === pinned.id;
  const editing = form?.renameId ? current : undefined;
  const open = !!form && (!form.renameId || form.renameId === current.id);
  return (
    <Popover.Root
      open={open}
      onOpenChange={(open) => {
        if (!open) setForm(undefined);
      }}
    >
      <Popover.Anchor
        className="note-page-actions"
        data-view={current.kind}
        data-view-id={current.id}
        data-view-name={current.name}
      >
        <NoteMenu actions={actions} compact={compact}>
          <Menu.Sub>
            <Menu.SubTrigger
              className="dropdown-item note-view-trigger"
              aria-label={[t("Page view"), current.name].join(" · ")}
            >
              <Icon size={compact ? 16 : 15} />
              {!compact && t("Page view")}
              <span title={current.name}>{current.name}</span>
              <ChevronRight size={14} />
            </Menu.SubTrigger>
            <Menu.Portal>
              <Menu.SubContent
                className="dropdown-menu note-view-menu"
                sideOffset={10}
                collisionPadding={8}
                aria-label={t("Page view")}
              >
                <Menu.RadioGroup className="note-view-list" value={current.id}>
                  {views.map((view) => {
                    const ViewIcon = icons[view.kind];
                    return (
                      <Menu.RadioItem
                        key={view.id}
                        value={view.id}
                        data-view={view.kind}
                        data-view-id={view.id}
                        className="dropdown-item"
                        textValue={view.name}
                        onSelect={() => {
                          if (view.id !== current.id) onChoose(view.id);
                        }}
                      >
                        <ViewIcon size={16} />
                        <span className="note-view-name" title={view.name}>
                          {view.name}
                        </span>
                        {view.id === pinned.id && !isDefault && (
                          <PinFilled size={13} aria-label={t("Default view")} />
                        )}
                        <Menu.ItemIndicator className="note-view-check">
                          <Check size={15} />
                        </Menu.ItemIndicator>
                      </Menu.RadioItem>
                    );
                  })}
                </Menu.RadioGroup>
                <Menu.Separator className="workspace-menu-separator" />
                <Menu.Item
                  className="dropdown-item note-view-add"
                  onSelect={() => setForm({})}
                >
                  <Plus size={16} />
                  {t("Add view")}
                </Menu.Item>
                {current.kind !== "document" && (
                  <Menu.Item
                    className="dropdown-item note-view-rename"
                    onSelect={() => setForm({ renameId: current.id })}
                  >
                    <Pencil size={16} />
                    {t("Rename view")}
                  </Menu.Item>
                )}
                {views.length > 1 && (
                  <Menu.Item
                    className="dropdown-item note-view-pin"
                    disabled={isDefault}
                    onSelect={onDefault}
                  >
                    {isDefault ? <PinFilled size={16} /> : <Pin size={16} />}
                    {t(isDefault ? "Default view" : "Set as default view")}
                  </Menu.Item>
                )}
              </Menu.SubContent>
            </Menu.Portal>
          </Menu.Sub>
          {!compact && <Menu.Separator className="workspace-menu-separator" />}
        </NoteMenu>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          className="dropdown-menu note-view-dialog"
          align="end"
          sideOffset={5}
          collisionPadding={8}
          aria-label={t(editing ? "Rename view" : "Add view")}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.target as HTMLElement)
              .querySelector<HTMLInputElement>(".note-view-entry input")
              ?.focus();
          }}
        >
          <ViewForm
            views={views}
            editing={editing}
            onSubmit={(kind, name) => {
              onSave(kind, name, editing);
              setForm(undefined);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function useNotePageView(
  note: CanvasNote | undefined,
  rows: WritingRow[],
  pane: RefObject<HTMLDivElement | null>,
  profile: string,
  documentId: string | undefined,
) {
  const { t } = useLanguage();
  const id = note?.id;
  const key =
    id && documentId
      ? JSON.stringify(["nomi.note-view", profile, documentId, id])
      : undefined;
  const lastView = useMemo(() => {
    try {
      return key ? localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }, [key]);
  const [override, setOverride] = useState<{
    key?: string;
    target: string | null;
  }>();
  const offsets = useMemo(() => new Map<string, number>(), [key]);
  const views = useMemo(
    () => notePageViews(note, rows, t),
    [rows, note?.indexView, note?.collection, t],
  );
  const pinned = views.find((v) => v.id === note?.indexView) ?? views[0];
  // An empty ID explicitly opens the document. Only null follows the note default.
  const target = override && override.key === key ? override.target : lastView;
  const current = views.find((v) => v.id === target) ?? pinned;
  const choose = (target: string | null) => {
    setOverride({ key, target });
    if (!key) return;
    try {
      if (target === null) localStorage.removeItem(key);
      else localStorage.setItem(key, target);
    } catch {
      // Switching still works if the device cannot persist preferences.
    }
  };

  useLayoutEffect(() => {
    // Search and deep links only reveal the body for this visit.
    const showBody = () => setOverride({ key, target: "" });
    const syncRoute = () => {
      const query = new URLSearchParams(location.hash.split("?")[1]);
      if (query.get("note") === id && query.has("canvas")) showBody();
    };
    const reveal = (event: Event) => {
      if ((event as CustomEvent<string>).detail === id) showBody();
    };
    setOverride(undefined);
    syncRoute();
    window.addEventListener("hashchange", syncRoute);
    window.addEventListener(revealBodyEvent, reveal);
    return () => {
      window.removeEventListener("hashchange", syncRoute);
      window.removeEventListener(revealBodyEvent, reveal);
    };
  }, [id, key]);
  useLayoutEffect(() => {
    const el = pane.current;
    if (!el) return;
    el.scrollTop = offsets.get(current.id) ?? 0;
    const remember = () => offsets.set(current.id, el.scrollTop);
    el.addEventListener("scroll", remember);
    return () => el.removeEventListener("scroll", remember);
  }, [offsets, current.id, pane]);
  return {
    views,
    current,
    pinned,
    choose,
    reset: () => choose(null),
  };
}
