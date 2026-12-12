import { PropertyChip, propertyTone } from "./PropertyStrip";
import { useRef, useState } from "react";
import {
  Columns3,
  ChevronDown,
  Maximize2,
  Minimize2,
  Plus,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import {
  changeGroup,
  collectionRows,
  defaultCollection,
  newCanvasId,
  noteProperties,
  projectCollection,
  propertyValues,
  withPropertyValues,
  writeNoteProperties,
  type CanvasCommand,
  type CanvasDocument,
  type CanvasNote,
  type CollectionRow,
  type CollectionSettings,
  type CollectionView,
  type NoteProperty,
} from "@nomi/core";
import type { CanvasRepository } from "@nomi/platform";
import { useLanguage } from "../i18n/language";
import { NoteLink } from "./NoteLink";
import { NoteIcon } from "./NoteIcon";
import { PropertyEditor, PropertyInput } from "./NoteProperties";
import { CollectionViewEditor, layouts } from "./CollectionViewEditor";
import { Tooltip } from "../components/Tooltip";
import "./collection.css";

type Props = {
  doc: CanvasDocument;
  parent: CanvasNote;
  profile: string;
  repository: CanvasRepository;
  onChoose: (id: string) => void;
  onCreate: (properties: NoteProperty[]) => void;
  edit: (commands: CanvasCommand[], group?: string) => void;
  endEditing: () => void;
  block?: { id: string; collection: CollectionSettings };
  onIndex: () => void;
};

function Details({
  row,
  fields,
}: {
  row: CollectionRow;
  fields: NoteProperty[];
}) {
  return (
    <span className="collection-details">
      {fields.map((f) => {
        const field = row.cells.get(f.id);
        if (!field) return null;
        return propertyValues(field).map((value) =>
          field.type === "text" ? (
            <span
              key={f.id + ":" + value}
              className="collection-text"
              title={field.key + ": " + value}
            >
              {value}
            </span>
          ) : (
            <PropertyChip
              key={f.id + ":" + value}
              value={value}
              index={field.options.indexOf(value)}
              title={field.key + ": " + value}
            />
          ),
        );
      })}
    </span>
  );
}

export function NoteCollection({
  doc,
  parent,
  profile,
  repository,
  onChoose,
  onCreate,
  edit,
  endEditing,
  block,
  onIndex,
}: Props) {
  const { t } = useLanguage();
  const preference = `nomi:notes:${profile}:${parent.id}:children-view`;
  const [initial, setInitial] = useState(() => {
    try {
      const saved = !block && localStorage.getItem(preference);
      if (saved === "table" || saved === "board")
        return defaultCollection(saved);
    } catch {
      /* Legacy device preference is optional. */
    }
    return defaultCollection();
  });
  const [drag, setDrag] = useState<{
    id: string;
    from: string;
    revision: number;
  }>();
  const [over, setOver] = useState<string>();
  const board = useRef<HTMLDivElement>(null);
  const settings = block?.collection ?? parent.collection ?? initial;
  const { views, active } = settings;
  const current = views.find((v) => v.id === active)!;
  const full = parent.indexView === (block?.id ?? "children");
  const { fields, inherited } = noteProperties(doc.notes, parent);
  const rows = collectionRows(doc.notes, parent, fields);
  if (!rows.length && !block && !parent.collection && !full) return null;
  const { visible, columns, group, filter, sort } = projectCollection(
    rows,
    fields,
    current,
  );
  const shown = fields.filter((f) => !current.hidden?.includes(f.id));
  const details = shown.filter((f) => f !== group);
  const context = { fields, doc, note: parent, edit };
  function configure(views: CollectionView[], active: string) {
    edit([
      {
        type: "set_collection",
        id: parent.id,
        ...(block ? { blockId: block.id } : {}),
        settings: { views, active },
      },
    ]);
  }
  function selectView(id: string) {
    if (active === id) return;
    // Browsing the default subnotes footer should not mark a note as edited.
    if (!block && !parent.collection && !full) {
      setInitial(defaultCollection(id));
      try {
        localStorage.setItem(preference, id);
      } catch {
        /* session only */
      }
    } else configure(views, id);
  }
  function saveView(view: CollectionView) {
    configure(
      views.some((v) => v.id === view.id)
        ? views.map((v) => (v.id === view.id ? view : v))
        : [...views, view],
      view.id,
    );
  }
  function update(row: CollectionRow, field: NoteProperty, typing = false) {
    const clear =
      !propertyValues(field).length && fields.some((f) => f.id === field.id);
    edit(
      [
        {
          type: "set_note_properties",
          id: row.note.id,
          properties: writeNoteProperties(
            row.note,
            row.fields,
            [field],
            clear ? field.id : undefined,
          ),
        },
      ],
      typing ? "cell:" + row.note.id + ":" + field.id : undefined,
    );
  }
  function create(column?: string) {
    const defaults: NoteProperty[] = [];
    if (
      filter &&
      current.filter?.value &&
      (filter !== group || column === undefined) &&
      (filter.type === "text" || filter.options.includes(current.filter.value))
    )
      defaults.push(withPropertyValues(filter, [current.filter.value]));
    if (group && column) defaults.push(withPropertyValues(group, [column]));
    onCreate(defaults);
  }
  function move(to: string) {
    if (drag && drag.revision === doc.revision && group && drag.from !== to) {
      const row = rows.find((r) => r.note.id === drag.id);
      const field = row?.cells.get(group.id);
      if (row && field) {
        const changed = changeGroup(field, drag.from, to);
        if (changed) update(row, changed);
      }
    }
    setDrag(undefined);
    setOver(undefined);
  }
  const addField = (
    <PropertyEditor {...context}>
      <button className="collection-field-add" aria-label={t("Add property")}>
        <Plus size={14} />
        {t("Add property")}
      </button>
    </PropertyEditor>
  );
  const newLabel = t("New subnote");
  const link = (row: CollectionRow) => (
    <NoteLink note={row.note} repository={repository} onChoose={onChoose} />
  );
  const toggle = t(full ? "Show note content" : "Open as index page");
  return (
    <section
      className="note-collection"
      aria-label={t("子文稿")}
      data-view={current.layout}
      data-full={full}
    >
      <header className="note-collection-header">
        {!full && (
          <strong className="note-collection-label">
            {t("子文稿")} <span>{visible.length}</span>
          </strong>
        )}
        <div
          className="note-collection-views"
          role="group"
          aria-label={t("子文稿视图")}
        >
          {views.map((view) => {
            const { icon: Icon, label } = layouts[view.layout];
            return (
              <button
                key={view.id}
                aria-pressed={view.id === active}
                onClick={() => selectView(view.id)}
              >
                <Icon size={15} />
                <span>{view.name || t(label)}</span>
              </button>
            );
          })}
          {views.length < 100 && (
            <CollectionViewEditor fields={fields} onSave={saveView}>
              <button aria-label={t("New view")} title={t("New view")}>
                <Plus size={15} />
              </button>
            </CollectionViewEditor>
          )}
        </div>
        <div className="collection-tools">
          <CollectionViewEditor
            view={current}
            fields={fields}
            onSave={saveView}
            onRemove={
              views.length > 1
                ? () => {
                    const rest = views.filter((v) => v !== current);
                    configure(rest, rest[0].id);
                  }
                : undefined
            }
          >
            <button
              aria-label={t("View settings")}
              title={t("View settings")}
              data-filtered={!!filter || !!sort}
            >
              <SlidersHorizontal size={15} />
            </button>
          </CollectionViewEditor>
          <Tooltip label={toggle}>
            <button aria-label={toggle} onClick={onIndex}>
              {full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
          </Tooltip>
          {block && !full && (
            <Tooltip label={t("Remove collection block")}>
              <button
                aria-label={t("Remove collection block")}
                onClick={() =>
                  edit([
                    {
                      type: "set_note_blocks",
                      id: parent.id,
                      blocks: parent.blocks.filter((b) => b !== block.id),
                    },
                  ])
                }
              >
                <Trash2 size={14} />
              </button>
            </Tooltip>
          )}
          <button
            className="collection-new"
            onClick={() => create()}
            aria-label={newLabel}
          >
            <Plus size={14} />
            {t("New")}
          </button>
        </div>
      </header>
      {(group || filter || sort) && (
        <div className="collection-criteria">
          {group && (
            <label>
              {t("Group by")}
              <select
                aria-label={t("Group by")}
                value={group.id}
                onChange={(e) =>
                  saveView({ ...current, group: e.target.value })
                }
              >
                {fields.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.key}
                  </option>
                ))}
              </select>
              <ChevronDown size={12} />
            </label>
          )}
          {filter && (
            <button
              onClick={() => {
                const { filter: _, ...rest } = current;
                saveView(rest);
              }}
            >
              {filter.key} · {current.filter?.value || t("Empty")} ×
            </button>
          )}
          {sort && (
            <button
              onClick={() => {
                const { sort: _, ...rest } = current;
                saveView(rest);
              }}
            >
              {fields.find((f) => f.id === sort.field)?.key ?? t("Note title")}{" "}
              {sort.descending ? "↓" : "↑"} ×
            </button>
          )}
        </div>
      )}
      {current.layout === "board" &&
        (group ? (
          <div ref={board} className="collection-board">
            {[...columns].map(([name, items], index) => {
              const retired =
                name && group.type !== "text" && !group.options.includes(name);
              return (
                <section
                  className="collection-column"
                  key={name}
                  data-tone={
                    name
                      ? propertyTone(
                          name,
                          group.type === "text"
                            ? index
                            : group.options.indexOf(name),
                        )
                      : 0
                  }
                  data-over={over === name}
                  onDragOver={(e) => {
                    if (!drag || retired) return;
                    e.stopPropagation();
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    setOver(name);
                    const pane = board.current;
                    if (pane) {
                      const rect = pane.getBoundingClientRect();
                      if (e.clientX > rect.right - 40) pane.scrollLeft += 30;
                      if (e.clientX < rect.left + 40) pane.scrollLeft -= 30;
                    }
                  }}
                  onDragLeave={(e) => {
                    if (
                      !e.currentTarget.contains(e.relatedTarget as Node | null)
                    )
                      setOver(undefined);
                  }}
                  onDrop={(e) => {
                    if (drag && !retired) {
                      e.stopPropagation();
                      e.preventDefault();
                      move(name);
                    }
                  }}
                >
                  <header>
                    <span className="collection-tag">
                      {name || t("Unassigned")}
                    </span>
                    {items.length}
                  </header>
                  {items.map((row) => (
                    <button
                      key={row.note.id}
                      className="collection-card"
                      draggable
                      data-dragging={
                        drag?.id === row.note.id && drag.from === name
                      }
                      onDragStart={(e) => {
                        e.stopPropagation();
                        e.dataTransfer.setData(
                          "application/x-nomi-collection-card",
                          row.note.id,
                        );
                        e.dataTransfer.effectAllowed = "move";
                        setDrag({
                          id: row.note.id,
                          from: name,
                          revision: doc.revision,
                        });
                      }}
                      onDragEnd={() => {
                        setDrag(undefined);
                        setOver(undefined);
                      }}
                      onClick={() => onChoose(row.note.id)}
                    >
                      <span className="collection-card-title">
                        <NoteIcon note={row.note} repository={repository} />
                        {row.note.title || t("未命名文稿")}
                      </span>
                      <Details row={row} fields={details} />
                    </button>
                  ))}
                  {!retired && (
                    <button
                      className="note-collection-create"
                      onClick={() => create(name)}
                    >
                      <Plus size={14} />
                      {newLabel}
                    </button>
                  )}
                </section>
              );
            })}
          </div>
        ) : (
          <div className="collection-setup">
            <button
              onClick={() => {
                const status: NoteProperty = {
                  id: newCanvasId("field"),
                  type: "select",
                  key: t("Status"),
                  options: [t("Draft"), t("In progress"), t("Done")],
                  value: "",
                };
                edit([
                  {
                    type: "set_note_properties",
                    id: parent.id,
                    properties: [status],
                  },
                ]);
              }}
            >
              <Columns3 size={15} />
              {t("Create status board")}
            </button>
            {addField}
          </div>
        ))}
      {current.layout === "table" && (
        <div className="collection-table-scroll">
          <table
            className="note-collection-table"
            style={{ minWidth: 340 + shown.length * 164 }}
          >
            <thead>
              <tr>
                <th>{t("名称")}</th>
                {shown.map((field) => (
                  <th key={field.id}>
                    {inherited.has(field.id) ? (
                      field.key
                    ) : (
                      <PropertyEditor {...context} field={field}>
                        <button>
                          {field.key}
                          <ChevronDown size={12} />
                        </button>
                      </PropertyEditor>
                    )}
                  </th>
                ))}
                <th>{addField}</th>
                <th>{t("子文稿")}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.note.id}>
                  <td>{link(row)}</td>
                  {shown.map((column) => {
                    const field = row.cells.get(column.id);
                    return (
                      <td key={column.id}>
                        {field && (
                          <div className="property-row">
                            <PropertyInput
                              field={field}
                              endEditing={endEditing}
                              change={(value) =>
                                update(row, value, value.type === "text")
                              }
                            />
                          </div>
                        )}
                      </td>
                    );
                  })}
                  <td />
                  <td>{row.children || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {current.layout === "list" && (
        <div className="note-collection-blocks">
          {visible.map((row) => (
            <div className="collection-list-item" key={row.note.id}>
              {link(row)}
              <Details row={row} fields={shown} />
            </div>
          ))}
        </div>
      )}
      {current.layout !== "board" && (
        <button className="note-collection-create" onClick={() => create()}>
          <Plus size={15} />
          {newLabel}
        </button>
      )}
    </section>
  );
}
