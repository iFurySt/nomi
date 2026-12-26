import {
  useEffect,
  useRef,
  useState,
  type RefObject,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { noteAncestors, noteSubtreeIds, type CanvasNote } from "@nomi/core";
import {
  resolveNoteDrop,
  type NoteDropMove,
  type NoteDropPosition,
} from "./note-drop";

type Session = {
  id: string;
  row: HTMLElement;
  pointer: number;
  x: number;
  y: number;
  active: boolean;
};

function hitTest(
  tree: HTMLElement,
  notes: CanvasNote[],
  drag: Session,
  bounds = tree.getBoundingClientRect(),
) {
  const { x, y, id } = drag;
  if (
    x < bounds.left ||
    x > bounds.right ||
    y < bounds.top ||
    y > bounds.bottom
  )
    return;
  const row = document
    .elementFromPoint(x, y)
    ?.closest<HTMLElement>("[data-note-row]");
  if (row && tree.contains(row)) {
    const rect = row.getBoundingClientRect();
    const ratio = (y - rect.top) / rect.height;
    const position: NoteDropPosition =
      ratio < 0.25 ? "before" : ratio > 0.75 ? "after" : "inside";
    const target = row.dataset.noteRow!;
    const next = row.nextElementSibling?.getAttribute("data-note-row");
    const move = resolveNoteDrop(
      notes,
      id,
      target,
      position,
      next ?? undefined,
    );
    // A collapsed parent can expand even if dropping inside it would be a no-op.
    const hover =
      position === "inside" &&
      row.getAttribute("aria-expanded") === "false" &&
      !noteSubtreeIds(notes, id).has(target)
        ? target
        : undefined;
    return { row, position, move, hover };
  }
  // The blank end-drop area follows the last visible row.
  const last = tree.querySelector(".notes-tree-end")?.previousElementSibling;
  if (!last || y > last.getBoundingClientRect().bottom)
    return { move: resolveNoteDrop(notes, id, null, "after") };
}

export function useNoteTreeDrag(
  nav: RefObject<HTMLElement | null>,
  notes: CanvasNote[],
  onMove: (id: string, move: NoteDropMove) => void,
  onExpand: (id: string) => void,
) {
  // React owns the icon and label. Attach their portal only for the drag.
  const [preview] = useState(() => {
    const node = document.createElement("div");
    node.className = "notes-tree-drag-preview";
    node.setAttribute("aria-hidden", "true");
    return node;
  });
  const label = useRef<HTMLSpanElement>(null);
  const current = useRef({ notes, onMove, onExpand });
  current.current = { notes, onMove, onExpand };
  const session = useRef<Session | undefined>(undefined);
  const suppressClick = useRef(false);
  const refresh = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    const tree = nav.current;
    if (!tree) return;
    let frame = 0;
    let hoverId: string | undefined;
    let hoverTimer: number | undefined;
    let clickTimer: number | undefined;
    let marker: HTMLElement | undefined;
    const mark = (
      row?: HTMLElement,
      position?: NoteDropPosition,
      parent?: string | null,
    ) => {
      if (marker !== row && marker) {
        delete marker.dataset.noteDrop;
        marker.style.removeProperty("--note-drop-depth");
      }
      marker = row;
      if (row && position) {
        if (row.dataset.noteDrop !== position) row.dataset.noteDrop = position;
        const depth =
          parent && position !== "inside"
            ? noteAncestors(current.current.notes, parent).length + 1
            : 0;
        if (row.style.getPropertyValue("--note-drop-depth") !== String(depth))
          row.style.setProperty("--note-drop-depth", String(depth));
      }
    };
    const clear = () => {
      const drag = session.current;
      session.current = undefined;
      if (!drag?.active) return;
      cancelAnimationFrame(frame);
      frame = 0;
      window.clearTimeout(hoverTimer);
      hoverId = undefined;
      mark();
      delete drag.row.dataset.noteDragging;
      delete tree.dataset.treeDragging;
      delete tree.dataset.rootDrop;
      preview.remove();
      document.body.classList.remove("notes-tree-dragging");
    };
    function schedule() {
      if (session.current?.active && !frame)
        frame = requestAnimationFrame(draw);
    }
    function draw() {
      frame = 0;
      const drag = session.current;
      if (!drag?.active || !tree) return;
      if (!tree.contains(drag.row)) return clear();
      const { x, y } = drag;
      const rect = tree.getBoundingClientRect();
      if (
        x >= rect.left &&
        x <= rect.right &&
        y >= rect.top - 24 &&
        y <= rect.bottom + 24
      ) {
        const delta =
          y < rect.top + 32
            ? -Math.min(12, (rect.top + 32 - y) / 3)
            : y > rect.bottom - 32
              ? Math.min(12, (y - rect.bottom + 32) / 3)
              : 0;
        if (delta) tree.scrollTop += delta;
      }
      const hit = hitTest(tree, current.current.notes, drag, rect);
      if (hoverId !== hit?.hover) {
        window.clearTimeout(hoverTimer);
        hoverId = hit?.hover;
        if (hoverId)
          hoverTimer = window.setTimeout(() => {
            if (hoverId) current.current.onExpand(hoverId);
          }, 650);
      }
      preview.style.translate = `${x}px ${y}px`;
      if (!preview.isConnected) document.body.append(preview);
      mark(hit?.move ? hit.row : undefined, hit?.position, hit?.move?.parentId);
      tree.toggleAttribute("data-root-drop", !!hit?.move && !hit.row);
    }
    refresh.current = schedule;
    const move = (event: PointerEvent) => {
      const drag = session.current;
      if (!drag || event.pointerId !== drag.pointer) return;
      if (!drag.active) {
        if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6)
          return;
        const source = current.current.notes.find(
          (note) => note.id === drag.id,
        );
        if (!source || !label.current) return clear();
        drag.active = true;
        tree.setPointerCapture(event.pointerId);
        document.body.classList.add("notes-tree-dragging");
        window.getSelection()?.removeAllRanges();
        tree.dataset.treeDragging = "true";
        drag.row.dataset.noteDragging = "true";
        label.current.textContent = source.title || "未命名文稿";
      }
      event.preventDefault();
      drag.x = event.clientX;
      drag.y = event.clientY;
      schedule();
    };
    const finish = (event: PointerEvent) => {
      const drag = session.current;
      if (!drag || event.pointerId !== drag.pointer) return;
      if (!drag.active) return clear();
      // A release can precede the queued frame. Resolve it from the event.
      drag.x = event.clientX;
      drag.y = event.clientY;
      const drop =
        event.type === "pointerup"
          ? hitTest(tree, current.current.notes, drag)?.move
          : undefined;
      suppressClick.current = true;
      window.clearTimeout(clickTimer);
      clickTimer = window.setTimeout(() => {
        suppressClick.current = false;
      }, 0);
      clear();
      if (drop) current.current.onMove(drag.id, drop);
    };
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape" && session.current) {
        event.preventDefault();
        event.stopPropagation();
        clear();
      }
    };
    tree.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("keydown", cancel, true);
    window.addEventListener("blur", clear);
    return () => {
      clear();
      refresh.current = undefined;
      window.clearTimeout(clickTimer);
      tree.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("keydown", cancel, true);
      window.removeEventListener("blur", clear);
    };
  }, [nav, preview]);
  // Recheck a stationary pointer after expansion or a document change.
  useEffect(() => {
    refresh.current?.();
  });
  return {
    preview,
    label,
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if (
        session.current ||
        event.button !== 0 ||
        event.pointerType === "touch"
      )
        return;
      const row = (event.target as HTMLElement)
        .closest(".notes-list-select")
        ?.closest<HTMLElement>("[data-note-row]");
      const id = row?.dataset.noteRow;
      if (!row || !id) return;
      session.current = {
        id,
        row,
        pointer: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        active: false,
      };
    },
    onClickCapture: (event: React.MouseEvent) => {
      if (suppressClick.current) {
        event.preventDefault();
        event.stopPropagation();
        suppressClick.current = false;
      }
    },
  };
}
