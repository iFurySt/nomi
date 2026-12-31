import {
  PropertyChip,
  PropertyChoices,
  propertyTone,
} from "../../../packages/ui/src/writing/PropertyStrip";
import React, { useState, useRef } from "react";
import {
  collectionRows,
  projectCollection,
} from "../../../packages/core/src/canvas/collection";
import { propertyValues } from "../../../packages/core/src/canvas/note-properties";
import { recordRows } from "../../../packages/core/src/canvas/collection-records";
import { formatCell } from "../../../packages/ui/src/writing/ColumnValue";
import "./collectionSection.css";

const en = document.documentElement.lang === "en";
const label = (cn, english) => (en ? english : cn);
const labels = {
  list: label("列表", "List"),
  table: label("表格", "Table"),
  board: label("看板", "Board"),
};
const icons = {
  list: "M4 5h1m4 0h11M4 12h1m4 0h11M4 19h1m4 0h11",
  board: "M3 4h18v16H3zM9 4v16M15 4v16",
  table: "M3 4h18v16H3zM3 10h18M9 10v10",
  add: "M5 12h14M12 5v14",
  settings:
    "M3 7h5m5 0h8M3 17h9m5 0h4M8 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M12 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0",
  expand: "M4 10V4h6M14 4h6v6M20 14v6h-6M10 20H4v-6",
  shrink: "M4 10h6V4M14 4v6h6M20 14h-6v6M10 20v-6H4",
  note: "M5 2h9l5 5v15H5zM14 2v6h5M9 12h6M9 16h6",
  grip: "M9 5v1m6-1v1M9 12v1m6-1v1M9 19v1m6-1v1",
};
function Icon({ name }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "grip" ? 3 : 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={icons[name]} />
    </svg>
  );
}

export function collectionData(source, fields) {
  if (!source) return null;
  const data = JSON.parse(source);
  data.rows = collectionRows(data.children, { id: "root" }, fields);
  return data;
}

function Values({ field }) {
  if (!field) return null;
  return propertyValues(field).map((value) =>
    field.type === "text" ? (
      <span key={value} title={field.key} className="collection-value">
        {formatCell(value, field.format)}
      </span>
    ) : (
      <PropertyChip
        key={value}
        value={value}
        meta={field.optionMeta}
        index={field.options.indexOf(value)}
      />
    ),
  );
}

function Title({ row }) {
  const { note, record } = row;
  if (record && !record.noteId)
    return (
      <span className="record-title">
        {note.title || label("无标题", "Untitled")}
      </span>
    );
  return (
    <span className="collection-title">
      {note.emoji ||
        (note.image ? <img src={note.image} alt="" /> : <Icon name="note" />)}
      <span>{note.title || label("无标题", "Untitled")}</span>
    </span>
  );
}

// Start only on the grip. The rest of the card remains available for swiping the board.
function Grip({ move, columns, from }) {
  const drag = useRef();
  const dragged = useRef(false);
  function end(commit) {
    const current = drag.current;
    if (!current) return;
    current.ghost.remove();
    current.target?.removeAttribute("data-over");
    drag.current = null;
    if (commit && current.target) move(current.target.dataset.lane);
  }
  React.useEffect(() => () => end(false), []);
  return (
    <PropertyChoices
      label={label("移至分组", "Move to group")}
      options={columns.filter(Boolean)}
      values={from ? [from] : []}
      empty={label("未分组", "Unassigned")}
      onChange={([to]) => move(to ?? "")}
    >
      <button
        type="button"
        className="collection-grip"
        aria-label={label("移至分组", "Move to group")}
        onClick={(e) => {
          if (dragged.current) e.preventDefault();
        }}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          const handle = e.currentTarget,
            card = handle.parentElement;
          const ghost = card.cloneNode(true),
            rect = card.getBoundingClientRect();
          dragged.current = false;
          e.target.setPointerCapture(e.pointerId);
          ghost.classList.add("collection-ghost");
          ghost.setAttribute("aria-hidden", "true");
          Object.assign(ghost.style, {
            left: rect.left + "px",
            top: rect.top + "px",
            width: rect.width + "px",
          });
          card.closest(".note-collection").appendChild(ghost);
          drag.current = { x: e.clientX, y: e.clientY, ghost };
        }}
        onPointerMove={(e) => {
          const current = drag.current;
          if (!current) return;
          if (
            Math.hypot(e.clientX - current.x, e.clientY - current.y) < 5 &&
            !dragged.current
          )
            return;
          dragged.current = true;
          const board = e.currentTarget.closest(".collection-board"),
            rect = board.getBoundingClientRect();
          current.ghost.style.transform =
            "translate(" +
            (e.clientX - current.x) +
            "px," +
            (e.clientY - current.y) +
            "px)";
          if (e.clientX < rect.left + 38) board.scrollLeft -= 14;
          if (e.clientX > rect.right - 38) board.scrollLeft += 14;
          current.target?.removeAttribute("data-over");
          current.target = Array.from(board.children).find((el) => {
            const r = el.getBoundingClientRect();
            return (
              columns.includes(el.dataset.lane) &&
              e.clientX >= r.left &&
              e.clientX <= r.right &&
              e.clientY >= rect.top &&
              e.clientY <= rect.bottom
            );
          });
          current.target?.setAttribute("data-over", "true");
        }}
        onPointerUp={() => end(true)}
        onPointerCancel={() => end(false)}
        onLostPointerCapture={() => end(false)}
      >
        <Icon name="grip" />
      </button>
    </PropertyChoices>
  );
}

export function CollectionSection({
  data,
  fields: parentFields,
  locked,
  block,
  send,
}) {
  const records = data.records?.[block];
  const fields = records?.fields ?? parentFields;
  const rows = React.useMemo(
    () => (records ? recordRows(data.linked, records) : data.rows),
    [records, data],
  );
  const settings = data.settings[block],
    full = data.expanded === block;
  const [browsing, setBrowsing] = useState();
  const current =
    settings.views.find(
      (v) => v.id === ((locked && browsing) || settings.active),
    ) ?? settings.views[0];
  const { visible, columns, group, filter, sort } = projectCollection(
    rows,
    fields,
    current,
  );
  const shown = fields.filter((f) => !current.hidden?.includes(f.id));
  const choices = group
    ? [...columns.keys()].filter(
        (v) => !v || group.type === "text" || group.options.includes(v),
      )
    : [];
  const act = (action, extra = {}) =>
    send({ action, block, view: current.id, ...extra });
  const open = (row) =>
    row.record
      ? act("record", { row: row.record.id })
      : act("open", { child: row.note.id });
  const details = (row) => (
    <span className="collection-details">
      {shown
        .filter((f) => f !== group)
        .map((f) => (
          <Values key={f.id} field={row.cells.get(f.id)} />
        ))}
    </span>
  );
  const create = (column) => (
    <button
      className="collection-create"
      onClick={() => act("create", group ? { column, field: group.id } : {})}
    >
      <Icon name="add" />
      {records
        ? label("新建记录", "New record")
        : label("新建子文稿", "New subnote")}
    </button>
  );
  const iconButton = (action, icon, name) => (
    <button aria-label={name} onClick={() => act(action)}>
      <Icon name={icon} />
    </button>
  );
  return (
    <section
      className="note-collection"
      data-records={records ? "" : undefined}
      data-block={block}
      data-view-id={current.id}
      aria-label={label("文稿集合", "Collection")}
    >
      {settings.name && <div className="collection-name">{settings.name}</div>}
      <div className="collection-bar">
        <div className="collection-tabs">
          {settings.views.map((v) => (
            <button
              key={v.id}
              aria-pressed={current.id === v.id}
              onClick={() =>
                locked ? setBrowsing(v.id) : act("activate", { view: v.id })
              }
            >
              <Icon name={v.layout} />
              <span>{v.name || labels[v.layout]}</span>
            </button>
          ))}
          {!locked &&
            settings.views.length < 100 &&
            iconButton("add", "add", label("新建视图", "New view"))}
        </div>
        {!locked && (
          <div className="collection-tools">
            {iconButton(
              "settings",
              "settings",
              label("视图设置", "View settings"),
            )}
            {iconButton(
              "expand",
              full ? "shrink" : "expand",
              full
                ? label("显示正文", "Show note content")
                : label("索引页", "Index page"),
            )}
            <button className="collection-new" onClick={() => act("create")}>
              {label("新建", "New")}
            </button>
          </div>
        )}
      </div>
      {(group || filter || sort) && (
        <div className="collection-hints">
          {group && <span>{group.key}</span>}
          {filter && (
            <span>
              {filter.key} · {current.filter.value || label("空", "Empty")}
            </span>
          )}
          {sort && (
            <span>
              {fields.find((f) => f.id === sort.field)?.key ||
                label("标题", "Title")}{" "}
              {sort.descending ? "↓" : "↑"}
            </span>
          )}
        </div>
      )}
      {(current.layout === "list" ||
        (current.layout === "board" && !group && (locked || records))) &&
        visible.map((row) => (
          <button
            className="collection-row"
            key={row.record?.id ?? row.note.id}
            onClick={() => open(row)}
          >
            <Title row={row} />
            {details(row)}
          </button>
        ))}
      {current.layout === "table" && (
        <div className="collection-scroll">
          <table>
            <thead>
              <tr>
                <th>
                  {records ? (
                    <button disabled={locked} onClick={() => act("titleKey")}>
                      {records.titleKey || label("名称", "Name")}
                    </button>
                  ) : (
                    label("标题", "Title")
                  )}
                </th>
                {shown.map((f) => (
                  <th key={f.id}>
                    <button
                      disabled={locked || !!(records && f.format)}
                      onClick={() => act("property", { field: f.id })}
                    >
                      {f.key}
                    </button>
                  </th>
                ))}
                {!locked && (
                  <th>
                    <button onClick={() => act("property", { field: "" })}>
                      <Icon name="add" />
                      {label("添加属性", "Add property")}
                    </button>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.record?.id ?? row.note.id}>
                  <td>
                    <button onClick={() => open(row)}>
                      <Title row={row} />
                    </button>
                  </td>
                  {shown.map((f) => {
                    const cell = row.cells.get(f.id);
                    return (
                      <td key={f.id}>
                        <button
                          disabled={
                            !records && (locked || row.note.locked || !cell)
                          }
                          aria-label={
                            f.key + " " + propertyValues(cell).join(", ")
                          }
                          onClick={() =>
                            records
                              ? open(row)
                              : act("property", {
                                  field: cell.id,
                                  child: row.note.id,
                                })
                          }
                        >
                          {propertyValues(cell).length ? (
                            <Values field={cell} />
                          ) : (
                            "—"
                          )}
                        </button>
                      </td>
                    );
                  })}
                  {!locked && <td />}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {current.layout === "board" &&
        (!group ? (
          !locked && (
            <button className="collection-create" onClick={() => act("status")}>
              <Icon name="board" />
              {label("创建状态看板", "Create status board")}
            </button>
          )
        ) : (
          <div className="collection-board">
            {[...columns].map(([name, items], i) => (
              <div
                key={name}
                className="collection-lane"
                data-tone={
                  name
                    ? ((group.type !== "text"
                        ? group.optionMeta?.[group.options.indexOf(name)]?.tone
                        : undefined) ??
                      propertyTone(name, group.options?.indexOf(name) ?? i))
                    : 0
                }
                data-lane={name}
              >
                <header>
                  <span className="collection-chip">
                    {name || label("未分组", "Unassigned")}
                  </span>
                  {items.length}
                </header>
                {items.map((row) => (
                  <div
                    key={row.record?.id ?? row.note.id}
                    className="collection-card"
                  >
                    <button onClick={() => open(row)}>
                      <Title row={row} />
                      {details(row)}
                    </button>
                    {!locked &&
                      !row.note.locked &&
                      !row.record?.noteId &&
                      !(records && group.format) && (
                        <Grip
                          columns={choices}
                          from={name}
                          move={(to) => {
                            if (to !== name)
                              act("move", {
                                ...(records
                                  ? { row: row.record.id }
                                  : { child: row.note.id }),
                                from: name,
                                column: to,
                                field: group.id,
                              });
                          }}
                        />
                      )}
                  </div>
                ))}
                {!locked &&
                  !(records && group.format) &&
                  choices.includes(name) &&
                  create(name)}
              </div>
            ))}
          </div>
        ))}
      {current.layout !== "board" && !locked && create()}
    </section>
  );
}
