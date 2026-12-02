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
} from "lucide-react";
import { Tooltip } from "../components/Tooltip";

type Target = {
  cell: HTMLTableCellElement;
  table: HTMLTableElement;
  rect: DOMRect;
  tableRect: DOMRect;
};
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
      Object.assign(copy.style, {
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
  const [point, setPoint] = useState({ x: 0, y: 0 });
  const drag = useRef<GripDrag | null>(null);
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
  useEffect(() => {
    if (disabled) {
      cancelDrag();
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
        setTarget(undefined);
        setMenu(undefined);
        return;
      }
      setTarget({
        ...t,
        rect: t.cell.getBoundingClientRect(),
        tableRect: t.table.getBoundingClientRect(),
      });
    };
    const move = (event: PointerEvent) => {
      if (editor.isDestroyed || menuRef.current || event.buttons) return;
      const element = event.target as Element;
      if (element.closest?.(".writing-table-controls,[data-table-menu]"))
        return;
      const cell = element.closest?.("td,th") as HTMLTableCellElement | null;
      if (!cell || !editorDOM.contains(cell)) {
        const t = current.current;
        // Bridge the short gap from a cell to its outside edge controls.
        if (
          t &&
          event.clientX >= t.tableRect.left - 20 &&
          event.clientX <= t.tableRect.right + 2 &&
          event.clientY >= t.tableRect.top - 20 &&
          event.clientY <= t.tableRect.bottom + 2
        )
          return;
        setTarget(undefined);
        return;
      }
      if (current.current?.cell === cell) return;
      const table = cell.closest("table")!;
      setTarget({
        cell,
        table,
        rect: cell.getBoundingClientRect(),
        tableRect: table.getBoundingClientRect(),
      });
    };
    const context = (event: MouseEvent) => {
      const cell = (event.target as Element).closest(
        "td,th",
      ) as HTMLTableCellElement | null;
      if (!cell) return;
      event.preventDefault();
      const table = cell.closest("table")!;
      setTarget({
        cell,
        table,
        rect: cell.getBoundingClientRect(),
        tableRect: table.getBoundingClientRect(),
      });
      setPoint({ x: event.clientX, y: event.clientY });
      setMenu("cell");
    };
    // Hide while scrolling, avoiding a floating control detached from its table.
    const hide = () => {
      cancelDrag();
      if (!menuRef.current) setTarget(undefined);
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
    const style = row
      ? {
          left: bounds.left,
          top: (after ? box.bottom : box.top) - 1,
          width: bounds.width,
          height: 2,
        }
      : {
          left: (after ? box.right : box.left) - 1,
          top: bounds.top,
          width: 2,
          height: bounds.height,
        };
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
      const dx = gesture.axis === "column" ? event.clientX - gesture.x : 0;
      const dy = gesture.axis === "row" ? event.clientY - gesture.y : 0;
      preview.current.style.transform = `translate(${dx}px, ${dy}px)`;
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
    const style = row
      ? {
          left: target.tableRect.left - 16,
          top: target.rect.top,
          width: 14,
          height: target.rect.height,
        }
      : {
          left: target.rect.left,
          top: target.tableRect.top - 16,
          width: target.rect.width,
          height: 14,
        };
    return (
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
    );
  };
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
  return createPortal(
    <div
      className="writing-table-controls"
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
      {trigger("row")}
      {trigger("column")}
      <Tooltip label={t("在下方插入行")}>
        <button
          className="writing-table-insert"
          aria-label={t("在下方插入行")}
          style={{
            left: target.tableRect.left - 18,
            top: target.rect.bottom - 9,
          }}
          onClick={() => run("addRowAfter")}
        >
          <Plus size={12} />
        </button>
      </Tooltip>
      <Tooltip label={t("在右侧插入列")}>
        <button
          className="writing-table-insert"
          aria-label={t("在右侧插入列")}
          style={{
            left: target.rect.right - 9,
            top: target.tableRect.top - 18,
          }}
          onClick={() => run("addColumnAfter")}
        >
          <Plus size={12} />
        </button>
      </Tooltip>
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
