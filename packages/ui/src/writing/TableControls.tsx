import { useLanguage } from "../i18n/language";
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { Editor } from "@tiptap/core";
import {
  CellSelection,
  TableMap,
  moveTableColumn,
  moveTableRow,
} from "@tiptap/pm/tables";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Columns3,
  GripHorizontal,
  GripVertical,
  Plus,
  Rows3,
  Trash2,
} from "../components/icons";
import { Tooltip } from "../components/Tooltip";
import { scalarFormats, type ScalarFormat } from "@nomi/core";
import { Check, ChevronRight } from "lucide-react";
import { columnKinds, ColumnValueEditor } from "./ColumnValue";
import { TableHeaderItems } from "./TableHeaderItems";
import { tableDragTransform, tableDropGuide } from "./tableDrag";

type Target = {
  cell: HTMLTableCellElement;
  table: HTMLTableElement;
  rect: DOMRect;
  tableRect: DOMRect;
  pane?: DOMRect;
  left: number;
  right: number;
};
function measureCell(cell: HTMLTableCellElement): Target {
  const table = cell.closest("table")!;
  const tableRect = table.getBoundingClientRect();
  const viewport = table.parentElement!.getBoundingClientRect();
  return {
    cell,
    table,
    tableRect,
    pane: table.closest(".notes-scroll")?.getBoundingClientRect(),
    rect: cell.getBoundingClientRect(),
    left: Math.max(viewport.left, tableRect.left),
    right: Math.min(viewport.right, tableRect.right),
  };
}
type Axis = "row" | "column";
type GripDrag = {
  pointerId: number;
  axis: Axis;
  from: number;
  x: number;
  y: number;
  moved: boolean;
  tableNode: ProseMirrorNode;
};
// Snapshot only the selected strip. Use rendered cells so inline formulas and
// formatting match the editor; the inert preview never enters the document.
function showGripPreview(
  layer: HTMLDivElement,
  table: HTMLTableElement,
  active: HTMLTableCellElement,
  axis: Axis,
) {
  const bounds = table.getBoundingClientRect();
  const cell = active.getBoundingClientRect();
  const row = axis === "row";
  const left = row ? bounds.left : cell.left;
  const top = row ? cell.top : bounds.top;
  const width = row ? bounds.width : cell.width;
  const height = row ? cell.height : bounds.height;
  Object.assign(layer.style, {
    left: left + "px",
    top: top + "px",
    width: width + "px",
    height: height + "px",
    transform: "",
  });
  const content = document.createDocumentFragment();
  const rows = row ? [active.parentElement as HTMLTableRowElement] : table.rows;
  for (const tr of rows) {
    for (const source of tr.cells) {
      const rect = source.getBoundingClientRect();
      if (rect.right <= left || rect.left >= left + width) continue;
      const copy = source.cloneNode(true) as HTMLTableCellElement;
      copy.removeAttribute("id");
      copy.classList.remove("selectedCell");
      copy.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
      const style = getComputedStyle(source);
      Object.assign(copy.style, {
        backgroundColor: style.backgroundColor,
        color: style.color,
        fontWeight: style.fontWeight,
        left: rect.left - left + "px",
        top: rect.top - top + "px",
        width: rect.width + "px",
        height: rect.height + "px",
      });
      content.append(copy);
    }
  }
  layer.replaceChildren(content);
}
type Command =
  | "addRowBefore"
  | "addRowAfter"
  | "addColumnBefore"
  | "addColumnAfter"
  | "deleteRow"
  | "deleteColumn"
  | "deleteTable";
export function TableControls({
  editor,
  disabled,
}: {
  editor: Editor;
  disabled: boolean;
}) {
  const { t } = useLanguage();
  const [target, setTarget] = useState<Target>();
  const [menu, setMenu] = useState<"row" | "column" | "cell">();
  const picking = useRef(false);
  const [point, setPoint] = useState({ x: 0, y: 0 });
  const drag = useRef<GripDrag | null>(null);
  const controls = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const [guide, setGuide] = useState<CSSProperties>();
  const cancelDrag = () => {
    drag.current = null;
    preview.current?.replaceChildren();
    setGuide(undefined);
  };
  const current = useRef(target);
  current.current = target;
  const menuRef = useRef(menu);
  menuRef.current = menu;
  const activeTable = target?.table;
  useEffect(() => {
    // The sidebar and pinned outline can move the rails without a window
    // resize or an editor transaction. Only track the hovered table.
    const viewport = activeTable?.parentElement;
    if (!viewport) return;
    const resize = new ResizeObserver(() => {
      const cell = current.current?.cell;
      if (cell?.isConnected && activeTable.contains(cell))
        setTarget(measureCell(cell));
    });
    resize.observe(viewport);
    const pane = viewport.closest(".notes-scroll");
    if (pane) resize.observe(pane);
    return () => resize.disconnect();
  }, [activeTable]);
  useEffect(() => {
    if (disabled) {
      cancelDrag();
      picking.current = false;
      setTarget(undefined);
      setMenu(undefined);
      return;
    }
    if (editor.isDestroyed) return;
    const editorDOM = editor.view.dom;
    const measure = () => {
      if (editor.isDestroyed) return;
      const t = current.current;
      if (!t) return;
      if (!t.cell.isConnected) {
        cancelDrag();
        picking.current = false;
        setTarget(undefined);
        setMenu(undefined);
        return;
      }
      setTarget(measureCell(t.cell));
    };
    const move = (event: PointerEvent) => {
      if (
        editor.isDestroyed ||
        picking.current ||
        menuRef.current ||
        event.buttons
      )
        return;
      let element = event.target as Element | null;
      const rail = element?.closest<HTMLElement>("[data-table-rail]");
      if (rail && controls.current?.contains(rail) && current.current) {
        // Moving along an edge can enter another band without crossing a cell.
        // Hit-test just inside the table, so long tables need only two grips.
        if (element?.closest("button")) return;
        const row = rail.dataset.tableRail === "row";
        const { left, tableRect } = current.current;
        element = document.elementFromPoint(
          row ? left + 5 : event.clientX,
          row ? event.clientY : tableRect.top + 5,
        );
      } else if (element?.closest(".writing-table-controls,[data-table-menu]"))
        return;
      const cell = element?.closest<HTMLTableCellElement>("td,th");
      if (!cell || !editorDOM.contains(cell)) {
        const t = current.current;
        // Bridge the short gap from a cell to its outside edge controls.
        if (
          t &&
          event.clientX >= t.left - 20 &&
          event.clientX <= t.right + 2 &&
          event.clientY >= t.tableRect.top - 20 &&
          event.clientY <= t.tableRect.bottom + 2
        )
          return;
        setTarget(undefined);
        return;
      }
      if (current.current?.cell === cell) return;
      setTarget(measureCell(cell));
    };
    const context = (event: MouseEvent) => {
      const cell = (event.target as Element).closest(
        "td,th",
      ) as HTMLTableCellElement | null;
      if (!cell) return;
      event.preventDefault();
      setTarget(measureCell(cell));
      setPoint({ x: event.clientX, y: event.clientY });
      setMenu("cell");
    };
    // Hide while scrolling, avoiding a floating control detached from its table.
    const hide = () => {
      cancelDrag();
      if (!menuRef.current && !picking.current) setTarget(undefined);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && drag.current) cancelDrag();
    };
    window.addEventListener("blur", hide);
    window.addEventListener("keydown", escape);
    document.addEventListener("pointermove", move);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    editorDOM.addEventListener("contextmenu", context);
    editor.on("transaction", measure);
    return () => {
      window.removeEventListener("blur", hide);
      window.removeEventListener("keydown", escape);
      document.removeEventListener("pointermove", move);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
      editorDOM.removeEventListener("contextmenu", context);
      editor.off("transaction", measure);
    };
  }, [editor, disabled]);
  if (!target || disabled) return null;
  const locate = (element = target.cell) => {
    if (!element.isConnected || editor.isDestroyed) return;
    const $pos = editor.state.doc.resolve(editor.view.posAtDOM(element, 0));
    for (let depth = $pos.depth; depth > 0; depth--) {
      if (["tableCell", "tableHeader"].includes($pos.node(depth).type.name))
        return {
          pos: $pos.before(depth),
          start: $pos.start(depth - 2),
          table: $pos.node(depth - 2),
        };
    }
  };
  const run = (command: Command) => {
    const cell = locate();
    if (!cell) return;
    editor
      .chain()
      .focus()
      .setTextSelection(cell.pos + 2)
      [command]()
      .run();
    setMenu(undefined);
  };
  const select = (axis: "row" | "column") => {
    const cell = locate();
    if (!cell) return;
    const $cell = editor.state.doc.resolve(cell.pos);
    editor.view.focus();
    editor.view.dispatch(
      editor.state.tr.setSelection(
        axis === "row"
          ? CellSelection.rowSelection($cell)
          : CellSelection.colSelection($cell),
      ),
    );
  };
  const beginGrip = (
    event: ReactPointerEvent<HTMLButtonElement>,
    axis: Axis,
  ) => {
    if (event.button !== 0 || !event.isPrimary || event.ctrlKey) return;
    const cell = locate();
    if (!cell) return;
    event.preventDefault(); // Radix opens on pointer-down; wait for click or drag.
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = TableMap.get(cell.table).findCell(cell.pos - cell.start);
    drag.current = {
      axis,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      moved: false,
      from: axis === "row" ? rect.top : rect.left,
      tableNode: cell.table,
    };
    if (preview.current)
      showGripPreview(preview.current, target.table, target.cell, axis);
    select(axis);
  };
  const destination = (gesture: GripDrag, x: number, y: number) => {
    const bounds = target.table.getBoundingClientRect();
    // Allow dragging along either outside grip as well as across the cells.
    if (
      x < bounds.left - 20 ||
      x > bounds.right + 16 ||
      y < bounds.top - 20 ||
      y > bounds.bottom + 16
    )
      return;
    const row = gesture.axis === "row";
    const coordinate = row ? y : x;
    const bands = row
      ? Array.from(target.table.rows)
      : Array.from((target.cell.parentElement as HTMLTableRowElement).cells);
    if (!bands.length) return;
    // Pointer capture and overlays can change the hit-tested element. Each
    // boundary still belongs to the same row or column on the drag axis.
    const band =
      bands.find((element) => {
        const box = element.getBoundingClientRect();
        return coordinate < (row ? box.bottom : box.right);
      }) ?? bands[bands.length - 1];
    const box = band.getBoundingClientRect();
    const after = row
      ? y >= box.top + box.height / 2
      : x >= box.left + box.width / 2;
    let boundary: number;
    if (band instanceof HTMLTableRowElement) {
      boundary = band.rowIndex + Number(after);
    } else {
      const cell = locate(band);
      if (!cell || cell.table !== gesture.tableNode) return;
      const logical = TableMap.get(cell.table).findCell(cell.pos - cell.start);
      boundary = after ? logical.right : logical.left;
    }
    const to = boundary > gesture.from ? boundary - 1 : boundary;
    if (to === gesture.from) return;
    const style = tableDropGuide(gesture.axis, bounds, box, after);
    return { to, style };
  };
  const moveGrip = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const gesture = drag.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (
      !gesture.moved &&
      Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 4
    )
      return;
    gesture.moved = true;
    if (preview.current) {
      preview.current.style.transform = tableDragTransform(gesture, event);
    }
    setGuide(destination(gesture, event.clientX, event.clientY)?.style);
  };
  const endGrip = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const gesture = drag.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    cancelDrag();
    if (!gesture.moved) {
      setMenu(gesture.axis);
      return;
    }
    const drop = destination(gesture, event.clientX, event.clientY);
    const selection = editor.isDestroyed ? undefined : editor.state.selection;
    if (
      drop &&
      selection instanceof CellSelection &&
      selection.$anchorCell.node(-1) === gesture.tableNode
    ) {
      const move = gesture.axis === "row" ? moveTableRow : moveTableColumn;
      move({ from: gesture.from, to: drop.to })(
        editor.state,
        editor.view.dispatch,
      );
    }
  };
  const distribute = () => {
    const cell = locate();
    if (!cell) return;
    const map = TableMap.get(cell.table);
    const width = Math.max(72, Math.round(target.tableRect.width / map.width));
    const tr = editor.state.tr;
    for (const offset of new Set(map.map)) {
      const node = cell.table.nodeAt(offset)!;
      tr.setNodeMarkup(cell.start + offset, undefined, {
        ...node.attrs,
        colwidth: Array(node.attrs.colspan).fill(width),
      });
    }
    editor.view.dispatch(tr);
    setMenu(undefined);
  };
  const actions: [string, Command, typeof ArrowUp][] = [
    ["在上方插入行", "addRowBefore", ArrowUp],
    ["在下方插入行", "addRowAfter", ArrowDown],
    ["在左侧插入列", "addColumnBefore", ArrowLeft],
    ["在右侧插入列", "addColumnAfter", ArrowRight],
    ["删除行", "deleteRow", Trash2],
    ["删除列", "deleteColumn", Trash2],
  ];
  const trigger = (axis: "row" | "column") => {
    const row = axis === "row";
    const { left, right, tableRect, rect } = target;
    const start = row ? rect.top : Math.max(rect.left, left);
    const end = row ? rect.bottom : Math.min(rect.right, right);
    const rail = row
      ? {
          left: left - 14,
          top: tableRect.top,
          width: 14,
          height: tableRect.height,
        }
      : { left, top: tableRect.top - 14, width: right - left, height: 14 };
    const style = row
      ? { ...rail, top: start, height: end - start }
      : { ...rail, left: start, width: end - start };
    const insert = row ? "在下方插入行" : "在右侧插入列";
    return (
      <div className="writing-table-rail" data-table-rail={axis} style={rail}>
        <DropdownMenu.Root
          open={menu === axis}
          onOpenChange={(open) => {
            if (open) select(axis);
            setMenu(open ? axis : undefined);
          }}
        >
          <DropdownMenu.Trigger asChild>
            <button
              className="writing-table-grip"
              style={style}
              onPointerDown={(event) => beginGrip(event, axis)}
              onPointerMove={moveGrip}
              onPointerUp={endGrip}
              onLostPointerCapture={cancelDrag}
              onPointerCancel={cancelDrag}
              aria-label={row ? t("行操作") : t("列操作")}
            >
              {row ? <GripVertical size={12} /> : <GripHorizontal size={12} />}
            </button>
          </DropdownMenu.Trigger>
          {renderMenu(axis)}
        </DropdownMenu.Root>
        <Tooltip label={t(insert)}>
          <button
            className="writing-table-insert"
            aria-label={t(insert)}
            style={
              row
                ? { left: rail.left - 2, top: end - 9 }
                : { left: end - 9, top: rail.top - 2 }
            }
            onClick={() => run(row ? "addRowAfter" : "addColumnAfter")}
          >
            <Plus size={12} />
          </button>
        </Tooltip>
      </div>
    );
  };
  const activeCell = locate();
  const tableStart = activeCell?.start;
  const cellNode =
    activeCell && activeCell.table.nodeAt(activeCell.pos - activeCell.start);
  const kind = cellNode?.attrs.columnKind as ScalarFormat | null;
  const { icon: KindIcon, label: kindLabel } = columnKinds[kind ?? "text"];
  const header =
    activeCell &&
    ["row", "both"].includes(activeCell.table.attrs.headers) &&
    target.cell.parentElement === target.table.rows[0];
  const setKind = (kind: ScalarFormat | "text") => {
    if (
      !activeCell ||
      editor.isDestroyed ||
      editor.state.doc.nodeAt(activeCell.start - 1) !== activeCell.table
    )
      return;
    const { table, start, pos } = activeCell;
    const map = TableMap.get(table);
    const { left } = map.findCell(pos - start);
    const tr = editor.state.tr;
    for (let i = left; i < map.map.length; i += map.width) {
      tr.setNodeAttribute(
        start + map.map[i],
        "columnKind",
        kind === "text" ? null : kind,
      );
    }
    editor.view.dispatch(tr);
  };
  const editValue = (value: string) => {
    if (
      !activeCell ||
      !cellNode ||
      editor.isDestroyed ||
      editor.state.doc.nodeAt(activeCell.pos) !== cellNode
    )
      return;
    const from = activeCell.pos + 2;
    const to = activeCell.pos + cellNode.nodeSize - 2;
    editor.view.dispatch(editor.state.tr.insertText(value, from, to));
  };
  const canPick =
    kind &&
    !header &&
    cellNode &&
    cellNode.childCount === 1 &&
    cellNode.firstChild?.type.name === "paragraph" &&
    cellNode.firstChild.content.content.every(
      (node) => node.isText && !node.marks.length,
    );

  const renderMenu = (axis: "row" | "column" | "cell") => (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        data-table-menu
        className="writing-table-menu"
        side={axis === "row" ? "left" : "bottom"}
        sideOffset={4}
        collisionPadding={12}
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        {tableStart !== undefined && (
          <>
            {axis !== "row" &&
              activeCell &&
              TableMap.get(activeCell.table).width <= 200 && (
                <DropdownMenu.Sub>
                  <DropdownMenu.SubTrigger data-column-kind={kind ?? "text"}>
                    <KindIcon size={15} />
                    {t("Column type")}
                    <span className="table-kind-label">{t(kindLabel)}</span>
                    <ChevronRight size={14} />
                  </DropdownMenu.SubTrigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.SubContent
                      className="writing-table-menu table-kind-menu"
                      data-table-menu
                      sideOffset={4}
                      collisionPadding={10}
                    >
                      {(["text", ...scalarFormats] as const).map((type) => {
                        const { label, icon: Icon } = columnKinds[type];
                        return (
                          <DropdownMenu.CheckboxItem
                            checked={(kind ?? "text") === type}
                            key={type}
                            data-kind={type}
                            onSelect={() => setKind(type)}
                          >
                            <Icon size={15} />
                            {t(label)}
                            {(kind ?? "text") === type && (
                              <Check size={14} style={{ marginLeft: "auto" }} />
                            )}
                          </DropdownMenu.CheckboxItem>
                        );
                      })}
                    </DropdownMenu.SubContent>
                  </DropdownMenu.Portal>
                </DropdownMenu.Sub>
              )}
            <TableHeaderItems editor={editor} pos={tableStart - 1} />
            <DropdownMenu.Separator />
          </>
        )}
        {actions
          .filter(
            ([, cmd]) =>
              axis === "cell" ||
              (axis === "row" ? cmd.includes("Row") : cmd.includes("Column")),
          )
          .map(([label, cmd, Icon]) => (
            <DropdownMenu.Item key={cmd} onSelect={() => run(cmd)}>
              <Icon size={16} />
              {t(label)}
            </DropdownMenu.Item>
          ))}
        <DropdownMenu.Separator />
        <DropdownMenu.Item onSelect={() => select("row")}>
          <Rows3 size={16} />
          {t("选择整行")}
        </DropdownMenu.Item>
        <DropdownMenu.Item onSelect={() => select("column")}>
          <Columns3 size={16} />
          {t("选择整列")}
        </DropdownMenu.Item>
        <DropdownMenu.Item onSelect={distribute}>
          <Columns3 size={16} />
          {t("平均分布列宽")}
        </DropdownMenu.Item>
        <DropdownMenu.Separator />
        <DropdownMenu.Item onSelect={() => run("deleteTable")}>
          <Trash2 size={16} />
          {t("删除表格")}
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  );
  // The fixed controls bypass the pane's overflow clipping. Clip their paint
  // and hit area together, leaving menus in their own portals.
  const { pane } = target;
  return createPortal(
    <div
      ref={controls}
      className="writing-table-controls"
      style={
        pane && {
          clipPath: `inset(${pane.top}px calc(100% - ${pane.right}px) calc(100% - ${pane.bottom}px) ${pane.left}px)`,
        }
      }
      onMouseDown={(e) => e.preventDefault()}
    >
      <div
        className="writing-table-drag-preview"
        aria-hidden
        inert
        ref={preview}
      />
      {guide && (
        <div aria-hidden className="writing-table-drop-guide" style={guide} />
      )}
      {canPick && (
        <ColumnValueEditor
          key={activeCell?.pos}
          format={kind}
          value={cellNode.textContent}
          label={t(kindLabel)}
          change={editValue}
          onOpenChange={(open) => {
            picking.current = open;
          }}
        >
          <button
            type="button"
            className="writing-cell-picker"
            title={t(kindLabel)}
            aria-label={t(kindLabel)}
            style={{
              top: target.rect.top + 5,
              left: Math.min(target.rect.right, target.right) - 30,
            }}
          >
            <KindIcon size={15} />
          </button>
        </ColumnValueEditor>
      )}
      {trigger("row")}
      {trigger("column")}
      <DropdownMenu.Root
        open={menu === "cell"}
        onOpenChange={(open) => !open && setMenu(undefined)}
      >
        <DropdownMenu.Trigger
          style={{
            position: "fixed",
            left: point.x,
            top: point.y,
            width: 0,
            height: 0,
            opacity: 0,
            pointerEvents: "none",
          }}
          aria-hidden
          tabIndex={-1}
        />
        {renderMenu("cell")}
      </DropdownMenu.Root>
    </div>,
    document.body,
  );
}
