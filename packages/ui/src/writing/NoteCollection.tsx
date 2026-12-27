import * as ContextMenu from "@radix-ui/react-context-menu";
import { columnKinds, formatCell } from "./ColumnValue";
import { RecordContent, RecordText } from "./RecordText";
import { Select } from "../components/Select";
import { observeTableViewport } from "./tableViewport";
import { PropertyChip, propertyTone } from "./PropertyStrip";
import { useRef, useState } from "react";
import {
  Columns3,
  FileText,
  ChevronDown,
  Maximize2,
  Minimize2,
  Plus,
  SlidersHorizontal,
  Trash2,
} from "../components/icons";
import {
  changeGroup,
  recordRows,
  promoteRecord,
  type CollectionRecords,
  type PlainRecord,
  propertyFormat,
  isSystemFormat,
  validScalar,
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

const attachTable = (element: HTMLDivElement | null) =>
  element ? observeTableViewport(element) : undefined;

type Props = {
  doc: CanvasDocument;
  parent: CanvasNote;
  profile: string;
  repository: CanvasRepository;
  onChoose: (id: string) => void;
  onCreate: (properties: NoteProperty[]) => void;
  edit: (commands: CanvasCommand[], group?: string) => void;
  endEditing: () => void;
  block?: {
    id: string;
    collection: CollectionSettings;
    records?: CollectionRecords;
  };
  full: boolean;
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
              {row.record ? (
                <RecordContent value={formatCell(value, field.format)} />
              ) : (
                formatCell(value, field.format)
              )}
            </span>
          ) : (
            <PropertyChip
              key={f.id + ":" + value}
              value={value}
              meta={field.optionMeta} index={field.options.indexOf(value)}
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
  full,
  onIndex,
}: Props) {
  const { t } = useLanguage();
  const preference = `nomi:notes:${profile}:${parent.id}:children-view`;
  const [initial] = useState(() => {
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
  const records = block?.records;
  const [focusId, setFocusId] = useState<string>();
  const { fields, inherited } = records
    ? { fields: records.fields, inherited: new Set<string>() }
    : noteProperties(doc.notes, parent);
  const rows = records
    ? recordRows(doc.notes, records)
    : collectionRows(doc.notes, parent, fields);
  function saveRecords(next: CollectionRecords, group?: string) {
    if (block && records)
      edit(
        [
          {
            type: "set_records",
            id: parent.id,
            blockId: block.id,
            records: next,
          },
        ],
        group,
      );
  }
  function editText(rowId: string, value: string, fieldId?: string) {
    if (block)
      edit(
        [
          {
            type: "set_record_text",
            blockId: block.id,
            rowId,
            fieldId,
            value,
            editedAt: new Date().toISOString(),
          },
        ],
        fieldId ? "cell:" + rowId + ":" + fieldId : "record:" + rowId,
      );
  }
  function changeRecord(record: PlainRecord, group?: string) {
    if (records)
      saveRecords(
        {
          ...records,
          rows: records.rows.map((r) =>
            r.id === record.id
              ? { ...record, editedAt: new Date().toISOString() }
              : r,
          ),
        },
        group,
      );
  }
  const { visible, columns, group, filter, sort } = projectCollection(
    rows,
    fields,
    current,
  );
  const shown = fields.filter((f) => !current.hidden?.includes(f.id));
  // Reserve enough room for timestamps. Let the primary text use the rest.
  const widths = shown.map((field) => {
    const type = propertyFormat(field);
    if (type === "date" || type === "time" || type === "number") return 112;
    if (type === "datetime" || type === "created" || type === "edited")
      return 152;
    return 164;
  });
  const tableWidth = records
    ? (shown.length ? 366 : 210) +
      66 +
      widths.reduce((sum, width) => sum + width, 0)
    : (214 + shown.length * 174) / 0.7;
  const groupable = fields.filter((f) => !isSystemFormat(propertyFormat(f)));
  const details = shown.filter((f) => f !== group);
  const context = {
    fields,
    doc,
    note: parent,
    edit,
    onFields: records
      ? (next: NoteProperty[]) => {
          const kept = new Set(next.map((f) => f.id));
          saveRecords({
            ...records,
            fields: next,
            rows: records.rows.map((r) =>
              "noteId" in r || !r.properties
                ? r
                : {
                    ...r,
                    properties: r.properties.filter((p) => kept.has(p.id)),
                  },
            ),
          });
        }
      : undefined,
  };
  function configure(views: CollectionView[], active: string) {
    edit([
      {
        type: "set_collection",
        id: parent.id,
        ...(block ? { blockId: block.id } : {}),
        settings: { ...settings, views, active },
      },
    ]);
  }
  function selectView(id: string) {
    if (active === id) return;
    configure(views, id);
  }
  function removeView(id: string) {
    const index = views.findIndex((view) => view.id === id);
    if (index < 0 || views.length === 1) return;
    const rest = views.filter((view) => view.id !== id);
    configure(rest, active === id ? (rest[index - 1] ?? rest[0]).id : active);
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
    if (
      row.record &&
      !("noteId" in row.record) &&
      field.type === "text" &&
      !field.format &&
      row.record.properties?.some(
        (f) => f.id === field.id && f.type === "text" && !f.format,
      )
    ) {
      editText(row.record.id, field.value, field.id);
      return;
    }
    const clear =
      !propertyValues(field).length && fields.some((f) => f.id === field.id);
    const properties = writeNoteProperties(
      row.note,
      row.fields,
      [field],
      clear ? field.id : undefined,
    );
    const key = typing ? "cell:" + row.note.id + ":" + field.id : undefined;
    if (row.record && !("noteId" in row.record))
      changeRecord({ ...row.record, properties }, key);
    else
      edit([{ type: "set_note_properties", id: row.note.id, properties }], key);
  }
  function fieldEditor(row: CollectionRow, column: NoteProperty) {
    const field = row.cells.get(column.id);
    if (!field) return null;
    const list = current.layout === "list";
    const placeholder = list ? "+ " + column.key : undefined;
    return (
      <div
        key={column.id}
        className="property-row"
        title={list ? column.key : undefined}
      >
        {(records || list) && field.type === "text" && !field.format ? (
          <RecordText
            label={field.key}
            maxLength={10000}
            placeholder={placeholder ?? t("Empty")}
            value={field.value}
            change={(value) => update(row, { ...field, value }, true)}
            onBlur={endEditing}
          />
        ) : (
          <PropertyInput
            field={field}
            emptyLabel={placeholder}
            endEditing={endEditing}
            change={(value) => update(row, value, value.type === "text")}
          />
        )}
      </div>
    );
  }
  function listFields(row: CollectionRow) {
    return (
      <div className="collection-details collection-list-fields">
        {shown.map((column) => fieldEditor(row, column))}
      </div>
    );
  }
  function create(column?: string) {
    const defaults: NoteProperty[] = [];
    if (
      filter &&
      current.filter?.value &&
      (filter !== group || column === undefined) &&
      (filter.type === "text"
        ? !filter.format ||
          (!isSystemFormat(filter.format) &&
            validScalar(filter.format, current.filter.value))
        : filter.options.includes(current.filter.value))
    )
      defaults.push(withPropertyValues(filter, [current.filter.value]));
    if (group && column) {
      const field = changeGroup(group, "", column);
      if (field) defaults.push(field);
    }
    if (records) {
      const id = newCanvasId("row");
      const now = new Date().toISOString();
      saveRecords({
        ...records,
        rows: [
          ...records.rows,
          {
            id,
            title: "",
            properties: defaults,
            createdAt: now,
            editedAt: now,
          },
        ],
      });
      setFocusId(id);
    } else onCreate(defaults);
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
  const compactAdd = records && current.layout === "table";
  const addField = (
    <PropertyEditor {...context}>
      <button
        className="collection-field-add"
        aria-label={t("Add property")}
        title={compactAdd ? t("Add property") : undefined}
      >
        <Plus size={compactAdd ? 16 : 14} />
        {!compactAdd && t("Add property")}
      </button>
    </PropertyEditor>
  );
  const newLabel = t(records ? "New record" : "New subnote");
  const Card = records ? "div" : "button";
  const link = (row: CollectionRow) => {
    const r = row.record;
    if (!records || !block || !r || "noteId" in r)
      return (
        <NoteLink note={row.note} repository={repository} onChoose={onChoose} />
      );
    return (
      <div className="collection-record">
        <RecordText
          maxLength={200000}
          value={r.title}
          placeholder={t("Untitled")}
          label={records.titleKey || t("Record name")}
          autoFocus={focusId === r.id}
          onFocus={() => setFocusId(undefined)}
          change={(value) => editText(r.id, value)}
          onBlur={endEditing}
        />
      </div>
    );
  };
  const actions = (row: CollectionRow) => {
    const r = row.record;
    if (!records || !block || !r || "noteId" in r) return null;
    return (
      <div className="record-actions">
        <Tooltip label={t("Turn into note")}>
          <button
            type="button"
            aria-label={t("Turn into note")}
            onClick={() =>
              edit(
                promoteRecord(
                  parent.id,
                  block.id,
                  records,
                  r.id,
                  newCanvasId("note"),
                  newCanvasId("text"),
                ),
              )
            }
          >
            <FileText size={15} />
          </button>
        </Tooltip>
        <Tooltip label={t("Delete row")}>
          <button
            type="button"
            className="record-delete"
            aria-label={t("Delete row")}
            onClick={() =>
              saveRecords({
                ...records,
                rows: records.rows.filter((v) => v.id !== r.id),
              })
            }
          >
            <Trash2 size={14} />
          </button>
        </Tooltip>
      </div>
    );
  };
  const toggle = t(full ? "Show note content" : "Open full page");
  return (
    <section
      className="note-collection"
      data-records={records ? "" : undefined}
      aria-label={t(records ? "Collection" : "子文稿")}
      data-view={current.layout}
      data-full={full}
    >
      <header className="note-collection-header">
        {!full && (
          <strong className="note-collection-label">
            <b title={settings.name}>
              {settings.name?.trim() || t(records ? "Collection" : "子文稿")}
            </b>{" "}
            <span>{visible.length}</span>
          </strong>
        )}
        <div
          className="note-collection-views"
          role="group"
          aria-label={t(records ? "Collection" : "子文稿视图")}
        >
          {views.map((view) => {
            const { icon: Icon, label } = layouts[view.layout];
            const tab = (
              <button
                key={view.id}
                aria-pressed={view.id === active}
                onClick={() => selectView(view.id)}
              >
                <Icon size={15} />
                <span>{view.name || t(label)}</span>
              </button>
            );
            if (views.length === 1) return tab;
            return (
              <ContextMenu.Root key={view.id} modal={false}>
                <ContextMenu.Trigger asChild>{tab}</ContextMenu.Trigger>
                <ContextMenu.Portal>
                  <ContextMenu.Content
                    className="dropdown-menu collection-view-menu"
                    aria-label={view.name || t(label)}
                  >
                    <ContextMenu.Item
                      className="dropdown-item danger"
                      onSelect={() => removeView(view.id)}
                    >
                      <Trash2 size={15} />
                      {t("Delete view")}
                    </ContextMenu.Item>
                  </ContextMenu.Content>
                </ContextMenu.Portal>
              </ContextMenu.Root>
            );
          })}
          {views.length < 100 && (
            <CollectionViewEditor
              fields={fields}
              onSave={saveView}
              suggestedLayout={
                (Object.keys(layouts) as CollectionView["layout"][]).find(
                  (layout) => !views.some((v) => v.layout === layout),
                ) ?? current.layout
              }
            >
              <button aria-label={t("New view")} title={t("New view")}>
                <Plus size={15} />
              </button>
            </CollectionViewEditor>
          )}
        </div>
        <div className="collection-tools">
          <div className="action-row">
            <CollectionViewEditor
              view={current}
              fields={fields}
              onSave={saveView}
              onRemove={views.length > 1 ? () => removeView(active) : undefined}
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
          </div>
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
              <Select
                variant="subtle"
                label={t("Group by")}
                value={group.id}
                onValueChange={(group) => saveView({ ...current, group })}
                options={groupable.map((f) => ({ value: f.id, label: f.key }))}
              />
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
                      ? (group.type !== "text" ? group.optionMeta?.[group.options.indexOf(name)]?.tone : undefined) ?? propertyTone(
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
                      {(group.type === "text"
                        ? formatCell(name, group.format)
                        : name) || t("Unassigned")}
                    </span>
                    {items.length}
                  </header>
                  {items.map((row) => (
                    <Card
                      key={row.record?.id ?? row.note.id}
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
                      onClick={
                        records ? undefined : () => onChoose(row.note.id)
                      }
                    >
                      {records ? (
                        link(row)
                      ) : (
                        <span className="collection-card-title">
                          <NoteIcon note={row.note} repository={repository} />
                          {row.note.title || t("未命名文稿")}
                        </span>
                      )}
                      <Details row={row} fields={details} />
                      {actions(row)}
                    </Card>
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
                if (context.onFields)
                  return context.onFields([...fields, status]);
                edit([
                  {
                    type: "set_note_properties",
                    id: parent.id,
                    properties: writeNoteProperties(parent, fields, [status]),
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
        <div className="collection-table-scroll" ref={attachTable}>
          <table
            className="note-collection-table"
            style={{ minWidth: tableWidth }}
          >
            <thead>
              <tr>
                <th>
                  {records ? (
                    <span className="collection-inherited">
                      <columnKinds.text.icon size={14} />
                      {records.titleKey || t("名称")}
                    </span>
                  ) : (
                    t("名称")
                  )}
                </th>
                {shown.map((field, index) => {
                  const kind = columnKinds[propertyFormat(field) ?? field.type];
                  const label = (
                    <>
                      <kind.icon size={14} aria-label={t(kind.label)} />
                      {field.key}
                    </>
                  );
                  return (
                    <th
                      key={field.id}
                      style={
                        records
                          ? {
                              width: `${(widths[index] / tableWidth) * 100}%`,
                            }
                          : undefined
                      }
                    >
                      {inherited.has(field.id) ? (
                        <span className="collection-inherited">{label}</span>
                      ) : (
                        <PropertyEditor {...context} collection field={field}>
                          <button>
                            {label}
                            <ChevronDown
                              className="collection-heading-chevron"
                              size={12}
                            />
                          </button>
                        </PropertyEditor>
                      )}
                    </th>
                  );
                })}
                <th>{addField}</th>
                {!records && <th>{t("子文稿")}</th>}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.note.id}>
                  <td>{link(row)}</td>
                  {shown.map((column) => (
                    <td key={column.id}>{fieldEditor(row, column)}</td>
                  ))}
                  <td>{actions(row)}</td>
                  {!records && <td>{row.children || "—"}</td>}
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
              {records ? (
                <div className="record-summary">
                  {link(row)}
                  {listFields(row)}
                </div>
              ) : (
                <>
                  {link(row)}
                  {listFields(row)}
                </>
              )}
              {actions(row)}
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
