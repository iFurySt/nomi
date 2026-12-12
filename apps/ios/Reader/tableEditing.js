import {
  tableDragTransform,
  tableDropGuide,
} from "../../../packages/ui/src/writing/tableDrag";
import {
  readTableLayout,
  tableWidthPrefix,
} from "../../../packages/ui/src/writing/tableMarkdown";
import "./tableEditing.css";

// Keep the layout lines in the table's source range. This lets whole-table
// operations replace it while individual cells retain their original offsets.
export function remarkTableLayout() {
  return (tree, file) => {
    const children = [];
    for (const node of tree.children) {
      // remark emits consecutive HTML comments as separate nodes. Consume
      // only an exact desktop prefix with no intervening prose or blank line.
      if (node.type === "table") {
        const columns = node.children[0].children.length;
        node.data ??= {};
        const props = (node.data.hProperties ??= {});
        props["data-columns"] = columns;
        for (const count of [2, 1]) {
          const first = children.at(-count);
          if (first?.type !== "html") continue;
          const prefix = file.value.slice(
            first.position.start.offset,
            node.position.start.offset,
          );
          const layout = readTableLayout(prefix);
          if (layout?.prefix !== prefix) continue;
          children.splice(-count);
          node.position.start = first.position.start;
          const { headers, widths } = layout;
          if (headers) props["data-headers"] = headers;
          if (widths?.length === columns)
            props["data-widths"] = JSON.stringify(widths);
          break;
        }
      }
      children.push(node);
    }
    tree.children = children;
  };
}

// Work on the selected GFM table only. Cell boundaries are UTF-16 offsets in
// the original source, including optional outer pipes and escaped literal pipes.
function rowCells(line, start) {
  const boundaries = [];
  let backslashes = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "|" && backslashes % 2 === 0) boundaries.push(i);
    backslashes = line[i] === "\\" ? backslashes + 1 : 0;
  }
  const ends = [-1, ...boundaries, line.length];
  if (boundaries.length && !line.slice(0, boundaries[0]).trim()) ends.shift();
  if (boundaries.length && !line.slice(boundaries.at(-1) + 1).trim())
    ends.pop();
  return ends.slice(1).map((end, index) => {
    const raw = line.slice(ends[index] + 1, end);
    const value = raw.trim();
    const from =
      start +
      ends[index] +
      1 +
      (value ? raw.indexOf(value) : Math.floor(raw.length / 2));
    return { value, from, to: from + value.length };
  });
}

export function readTable(source, start, end) {
  const raw = source.slice(start, end);
  const layout = readTableLayout(raw);
  const widths = layout?.widths;
  const gridStart = start + (layout?.prefix.length ?? 0);
  let offset = gridStart;
  const lines = source
    .slice(gridStart, end)
    .split("\n")
    .map((line) => {
      const cells = rowCells(line, offset);
      offset += line.length + 1;
      return cells;
    });
  const [header, divider, ...body] = lines;
  if (
    !header?.length ||
    divider?.length !== header.length ||
    !divider.every(({ value }) => /^:?-+:?$/.test(value))
  )
    return null;
  const rows = [header, ...body];
  if (rows.some((row) => row.length > header.length)) return null;
  if (widths?.length === divider.length)
    divider.forEach((cell, i) => (cell.width = widths[i]));
  return {
    start,
    headers: layout?.headers ?? "row",
    headerPrefix: layout?.headers ? raw.slice(0, raw.indexOf("\n") + 1) : "",
    gridStart,
    end,
    rows,
    divider,
    newline: raw.includes("\r\n") ? "\r\n" : "\n",
  };
}

// A header change is display-only. Keep every byte of the grid and widths.
export function toggleTableHeader(model, axis) {
  const next = axis === "row"
    ? { row: "none", column: "both", both: "column", none: "row" }
    : { row: "both", column: "none", both: "row", none: "column" };
  const headers = next[model.headers];
  const prefix = headers === "row" ? "" : `<!-- nomi-table-headers: ${headers} -->${model.newline}`;
  return { headers, prefix };
}

// The Markdown header is always the first physical row. Moving a row through
// it changes its position without dropping cell content or column alignment.
function rectangularRows(model) {
  return model.rows.map((cells) =>
    model.divider.map((_, index) => cells[index]?.value ?? ""),
  );
}

// GFM has no physical newline inside a cell. Keep the editable string and
// its UTF-16 offsets independent of the stored break and escaped pipe.
export function decodeCell(text) {
  return text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(
      /(\\+)\|/g,
      (_, slashes) => "\\".repeat(Math.floor(slashes.length / 2)) + "|",
    );
}

export function encodeCell(text) {
  return text
    .replace(/(\\*)\|/g, (_, slashes) => slashes.repeat(2) + "\\|")
    .replace(/\r\n|[\r\n]/g, "<br>");
}

function serialize(rows, divider, { newline, headerPrefix }) {
  const prefix = tableWidthPrefix(
    divider.map((cell) => cell.width ?? null),
    newline,
  );
  return (
    headerPrefix + prefix +
    [rows[0], divider.map((cell) => cell.value), ...rows.slice(1)]
      .map((cells) => "| " + cells.join(" | ") + " |")
      .join(newline)
  );
}

// Spreadsheet plain text uses doubled quotes to keep tabs and newlines in a cell.
export function readTabSeparated(text) {
  const rows = [];
  let row = [];
  // Recognize a quoted cell only if its closing quote is followed by a
  // separator. Literal or unmatched quotes in ordinary text stay intact.
  const cell =
    /(?:"((?:[^"]|"")*)"(?=[\t\r\n]|$)|([^\t\r\n]*))(\t|\r\n|[\r\n]|$)/gy;
  while (cell.lastIndex < text.length) {
    const [, quoted, plain, separator] = cell.exec(text);
    row.push(
      quoted === undefined
        ? plain
        : quoted.replaceAll('""', '"').replace(/\r\n?/g, "\n"),
    );
    if (separator === "\t") {
      if (cell.lastIndex === text.length) row.push("");
    } else {
      rows.push(row);
      row = [];
    }
  }
  if (row.length) rows.push(row);
  return rows;
}

// Paste the table as a rectangle, extending the grid only where necessary.
export function pasteCells(model, row, column, values) {
  const rows = rectangularRows(model);
  const divider = [...model.divider];
  const width = Math.max(
    divider.length,
    ...values.map((cells) => column + cells.length),
  );
  while (divider.length < width) divider.push({ value: "---" });
  while (rows.length < row + values.length) rows.push([]);
  for (const cells of rows) while (cells.length < width) cells.push("");
  values.forEach((cells, dy) =>
    cells.forEach((text, dx) => {
      rows[row + dy][column + dx] = encodeCell(text);
    }),
  );
  return { text: serialize(rows, divider, model), row, column };
}

export function adjustTable(model, row, column, axis, operation, destination) {
  const rows = rectangularRows(model);
  const divider = [...model.divider];
  const isRow = axis === "row";
  const count = isRow ? rows.length : divider.length;
  const selected = isRow ? row : column;
  if (!Number.isInteger(selected) || selected < 0 || selected >= count)
    return null;
  let index = selected;
  if (operation === "move") {
    if (
      !Number.isInteger(destination) ||
      destination < 0 ||
      destination >= count ||
      destination === selected
    )
      return null;
    index = destination;
    const move = (items) =>
      items.splice(index, 0, items.splice(selected, 1)[0]);
    if (isRow) move(rows);
    else {
      rows.forEach(move);
      move(divider);
    }
  } else {
    const remove = operation === "delete";
    if (!remove && operation !== "before" && operation !== "after") return null;
    if (remove && count === 1) return null;
    index += Number(operation === "after");
    if (isRow) {
      rows.splice(
        index,
        Number(remove),
        ...(remove ? [] : [divider.map(() => "")]),
      );
    } else {
      for (const cells of rows)
        cells.splice(index, Number(remove), ...(remove ? [] : [""]));
      divider.splice(
        index,
        Number(remove),
        ...(remove ? [] : [{ value: "---" }]),
      );
    }
  }
  if (isRow) row = Math.min(index, rows.length - 1);
  else column = Math.min(index, divider.length - 1);
  return {
    text: serialize(rows, divider, model),
    row,
    column,
  };
}

// Keep the live editor and pointer capture in place while the strip follows the grip.
function liftTableStrip(table, axis, index) {
  const cells =
    axis === "row"
      ? [...table.rows[index].cells]
      : Array.from(table.rows, (tr) => tr.cells[index]);
  const preview = document.createElement("div");
  preview.className = "table-drag-preview " + axis;
  preview.inert = true;
  preview.setAttribute("aria-hidden", "true");
  const origin = cells[0].getBoundingClientRect();
  preview.style.left = origin.left + "px";
  preview.style.top = origin.top + "px";
  for (const cell of cells) {
    const rect = cell.getBoundingClientRect();
    const copy = document.createElement("div");
    copy.style.width = rect.width + "px";
    copy.style.height = rect.height + "px";
    const style = getComputedStyle(cell);
    copy.style.textAlign = style.textAlign;
    copy.style.fontWeight = style.fontWeight;
    copy.style.color = style.color;
    copy.style.backgroundColor = style.backgroundColor;
    const field = cell.querySelector(".source-field");
    if (field) {
      const content = document.createElement("span");
      content.className = "cell-content";
      content.style.whiteSpace = "pre-wrap";
      content.textContent = field.innerText;
      copy.append(content);
    } else {
      copy.append(cell.querySelector(".cell-content").cloneNode(true));
      for (const el of copy.querySelectorAll("[id]")) el.removeAttribute("id");
    }
    preview.append(copy);
  }
  document.body.append(preview);
  for (const cell of cells) cell.classList.add("table-drag-source");
  const guide = document.createElement("div");
  guide.className = "table-drop-guide";
  guide.setAttribute("aria-hidden", "true");
  return {
    move(start, event, target, band) {
      preview.style.transform = tableDragTransform(start, event);
      if (target === index) {
        guide.remove();
        return;
      }
      // Edge scrolling moves the boundary even if the target hasn't changed.
      Object.assign(
        guide.style,
        tableDropGuide(
          axis,
          table.getBoundingClientRect(),
          band.getBoundingClientRect(),
          target > index,
        ),
      );
      if (!guide.isConnected) document.body.append(guide);
    },
    remove() {
      guide.remove();
      preview.remove();
      for (const cell of cells) cell.classList.remove("table-drag-source");
    },
  };
}

export function tableControls(cell, english, onMenu, onMove, onFeedback) {
  const table = cell.closest("table");
  const row = cell.parentElement.rowIndex;
  const column = cell.cellIndex;
  const controller = new AbortController();
  const handles = [];
  let selected;
  function highlight(axis, index) {
    for (const tr of table.rows) {
      for (const td of tr.cells) {
        td.classList.toggle(
          "table-selected",
          axis === "row"
            ? tr.rowIndex === index
            : axis === "column" && td.cellIndex === index,
        );
      }
    }
  }
  function handle(axis, anchor, index, label) {
    const button = document.createElement("button");
    button.className = "table-handle " + axis;
    button.type = "button";
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-haspopup", "menu");
    button.onmousedown = (event) => event.preventDefault();
    function select() {
      selected = axis;
      highlight(axis, index);
      for (const item of handles)
        item.classList.toggle("selected", item === button);
    }
    let start;
    let hold;
    let destination = null;
    let preview;
    let suppressClick = false;
    function lift() {
      if (!start || destination !== null) return;
      select();
      destination = index;
      preview = liftTableStrip(table, axis, index);
      button.classList.add("lifted");
      suppressClick = true;
      onFeedback("lift");
    }
    function stop() {
      clearTimeout(hold);
      start = null;
      destination = null;
      preview?.remove();
      preview = null;
      button.classList.remove("lifted");
    }
    controller.signal.addEventListener("abort", stop, { once: true });
    button.onpointerdown = (event) => {
      if (start || event.button !== 0 || !event.isPrimary) return;
      start = { x: event.clientX, y: event.clientY, id: event.pointerId };
      suppressClick = false;
      if (event.isTrusted) button.setPointerCapture(event.pointerId);
      hold = setTimeout(lift, 320);
    };
    button.onpointermove = (event) => {
      if (event.pointerId !== start?.id) return;
      const distance =
        axis === "row" ? event.clientY - start.y : event.clientX - start.x;
      if (destination === null && Math.abs(distance) < 6) return;
      lift();
      const strip = table.closest(".table-scroll");
      if (axis === "column") {
        const rect = strip.getBoundingClientRect();
        if (event.clientX < rect.left + 24) strip.scrollLeft -= 12;
        if (event.clientX > rect.right - 24) strip.scrollLeft += 12;
      }
      const spans = axis === "row" ? [...table.rows] : [...table.rows[0].cells];
      const coordinate = axis === "row" ? event.clientY : event.clientX;
      const next = spans.findIndex((span) => {
        const rect = span.getBoundingClientRect();
        return coordinate < (axis === "row" ? rect.bottom : rect.right);
      });
      const target = next < 0 ? spans.length - 1 : next;
      preview.move(start, event, target, spans[target]);
      if (target !== destination) {
        destination = target;
        onFeedback("step");
      }
    };
    function cancel(event) {
      if (event.pointerId !== start?.id) return;
      stop();
      clear();
    }
    button.onpointercancel = button.onlostpointercapture = cancel;
    button.oncontextmenu = (event) => event.preventDefault();
    button.onpointerup = (event) => {
      if (event.pointerId !== start?.id) return;
      const target = destination;
      stop();
      if (target !== null && target !== index) {
        onFeedback("drop");
        onMove(axis, target);
      }
    };
    button.onclick = (event) => {
      event.stopPropagation();
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      select();
      onMenu(axis, button);
    };
    anchor.append(button);
    handles.push(button);
  }
  handle(
    "row",
    table.rows[row].cells[0],
    row,
    english ? "Row actions" : "行操作",
  );
  handle(
    "column",
    table.rows[0].cells[column],
    column,
    english ? "Column actions" : "列操作",
  );
  function clear() {
    selected = null;
    highlight(null);
    for (const handle of handles) handle.classList.remove("selected");
  }
  table.addEventListener(
    "pointerdown",
    (event) => {
      if (selected && !event.target.closest(".table-handle")) clear();
    },
    { signal: controller.signal },
  );
  return () => {
    controller.abort();
    clear();
    for (const handle of handles) handle.remove();
  };
}
