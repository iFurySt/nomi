import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AlignLeft,
  AlignCenter,
  AlignRight,
  Captions,
  CornerDownLeft,
  Expand,
  Trash2,
} from "lucide-react";

// Keep SVGs in WebKit's image context. Never inject their markup into the page.
export function ImageSection({ asset, caption, trigger, children }) {
  const src = `nomi-image://asset/${encodeURIComponent(asset.id)}/${asset.sha256}`;
  const [failed, setFailed] = useState(null);
  const photo = (
    <img
      {...trigger}
      src={src}
      alt={asset.name}
      width={asset.width}
      height={asset.height}
      draggable={false}
      decoding="async"
      onError={() => setFailed(src)}
    />
  );
  return (
    <figure className="canvas-reader-image">
      {failed === src ? (
        <button type="button" onClick={() => setFailed(null)}>
          {asset.name} ·{" "}
          {document.documentElement.lang === "en" ? "Retry" : "重试"}
        </button>
      ) : trigger ? (
        <div className="photo-frame">{photo}{children}</div>
      ) : photo}
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}

const en = document.documentElement.lang === "en";
const alignments = [
  ["left", AlignLeft, en ? "Align left" : "左对齐"],
  ["center", AlignCenter, en ? "Align center" : "居中对齐"],
  ["right", AlignRight, en ? "Align right" : "右对齐"],
];

// The desktop layout stores a share of the row including one inter-image gap.
// Preview locally during a drag and send a single edit when the user lets go.
function ResizeHandle({ side, index, items, line, notify, send, widths, setPreview }) {
  const drag = useRef(null);
  const pair = items.length > 1;
  const first = pair && side < 0 ? index - 1 : index;
  const item = items[first];
  const neighbor = pair ? items[first + 1] : null;
  function finish(commit) {
    const session = drag.current;
    if (!session) return;
    drag.current = null;
    if (commit && session.width != null && session.width !== session.start) {
      send(item.key, { action: "resize", width: session.width, neighbor: neighbor?.key ?? null });
    } else if (session.width != null) {
      setPreview({ items, widths: session.original });
    }
    notify("imageResizing", false);
  }
  useEffect(() => () => finish(false), []);
  if (!item?.image.allowsLayout || (pair && !neighbor?.image.allowsLayout)) return null;
  function start(x) {
    const row = line.current;
    const gap = parseFloat(getComputedStyle(row).columnGap);
    const unit = (row.clientWidth + gap) / 100;
    const width = widths[first] ?? (row.querySelector("img").getBoundingClientRect().width + gap) / unit;
    const total = pair ? width + widths[first + 1] : 100;
    const scale = pair ? 1 : side * (row.dataset.align === "center" ? 2 : 1);
    drag.current = { x, original: widths, start: width, total, scale: scale / unit };
    notify("imageResizing", true);
  }
  function update(delta) {
    const session = drag.current;
    const max = pair ? session.total - 10 : 100;
    const width = Math.max(10, Math.min(max, Math.round(session.start + delta)));
    if (session.width === width) return;
    session.width = width;
    const next = session.original.slice();
    next[first] = width;
    if (pair) next[first + 1] = session.total - width;
    setPreview({ items, widths: next });
  }
  return (
    <button
      type="button"
      className="photo-resize"
      data-side={side < 0 ? "left" : "right"}
      aria-label={pair ? (en ? "Resize adjacent images" : "调整相邻图片宽度")
        : side < 0 ? (en ? "Resize from left" : "从左侧调整大小")
        : (en ? "Resize from right" : "从右侧调整大小")}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        start(e.clientX);
      }}
      onPointerMove={(e) => {
        const session = drag.current;
        if (!session || !e.isPrimary) return;
        const delta = e.clientX - session.x;
        if (Math.abs(delta) >= 2 || session.width != null) update(delta * session.scale);
      }}
      onPointerUp={(e) => { if (e.isPrimary) finish(true); }}
      onLostPointerCapture={() => finish(false)}
      onPointerCancel={() => finish(false)}
      onKeyDown={(e) => {
        if (e.key === "Escape") finish(false);
        if (!["ArrowLeft", "ArrowRight"].includes(e.key) || drag.current) return;
        e.preventDefault();
        start(0);
        update((e.key === "ArrowLeft" ? -1 : 1) * (pair ? 1 : side));
        finish(true);
      }}
    />
  );
}

export function ImageLine({ items, locked, send, notify }) {
  const [selected, select] = useState(null);
  const line = useRef(null);
  // Keep the drag widths through pointer-up. A new row from Swift atomically
  // replaces the preview, including on undo or a rejected edit.
  const [preview, setPreview] = useState(null);
  const widths = preview?.items === items ? preview.widths : items.map(item => item.image.imageWidth);
  const current = !locked && items.find((item) => item.key === selected);
  const align = items[0].image.imageAlign ?? "center";
  function open(key) {
    const img = line.current
      .querySelectorAll(".manuscript-image")
      [items.findIndex((i) => i.key === key)]?.querySelector("img");
    if (img?.naturalWidth)
      send(key, {
        action: "preview",
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
  }
  function action(value) {
    if (!current) return;
    if (value === "preview") return open(selected);
    if (["insert", "caption", "delete"].includes(value)) select(null);
    send(selected, { action: value });
  }
  useLayoutEffect(() => {
    if (!current) return;
    const row = line.current;
    const tools = row.querySelector(".photo-tools");
    const photo = row.querySelector('img[aria-pressed="true"]');
    const page = row.closest("#page");
    if (!photo || !page) return;
    const embedded = document.body.classList.contains("embedded");
    let viewport;
    function place() {
      if (embedded && !viewport) return;
      const box = row.getBoundingClientRect();
      const image = photo.getBoundingClientRect();
      const bounds = page.getBoundingClientRect();
      const height = tools.offsetHeight;
      const inset = 8;
      const top = Math.max(bounds.top, viewport?.top ?? 0);
      const bottom = Math.min(bounds.bottom, viewport?.bottom ?? innerHeight);
      if (image.bottom <= top || image.top >= bottom || bottom - top < height) {
        tools.style.visibility = "hidden";
        return;
      }
      const middle = (Math.max(top, image.top) + Math.min(bottom, image.bottom)) / 2;
      photo.parentElement.style.setProperty("--handle-y", (middle - image.top) + "px");
      const above = image.top - inset - height;
      const below = box.bottom + inset;
      // If neither side fits (e.g. a full-screen diagram), hug the visible
      // edge rather than following the finger through the middle of the image.
      const y = above >= top ? above
        : below + height <= bottom ? below
        : Math.min(bottom - height, Math.max(top, image.top) + inset);
      const center = image.left + image.width / 2 - box.left;
      const half = tools.offsetWidth / 2;
      tools.style.left = Math.max(half, Math.min(box.width - half, center)) + "px";
      tools.style.top = y - box.top + "px";
      tools.style.visibility = "visible";
    }
    const resize = new ResizeObserver(place);
    for (const node of [photo, row, tools, page]) resize.observe(node);
    if (embedded) {
      window.positionImageTools = (top, bottom) => {
        viewport = { top, bottom };
        place();
      };
      notify("imageTools", true);
    } else {
      place();
      window.addEventListener("scroll", place);
      window.addEventListener("resize", place);
    }
    return () => {
      resize.disconnect();
      if (embedded) {
        delete window.positionImageTools;
        notify("imageTools", false);
      }
      window.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [current?.key, align]);
  useEffect(() => {
    if (!current) return;
    function outside(event) {
      if (!line.current?.contains(event.target)) select(null);
    }
    function keyboard(event) {
      if (
        event.defaultPrevented || event.isComposing ||
        event.target.closest?.("button,input,textarea,[contenteditable]")
      )
        return;
      if (event.key === "Escape") select(null);
      if (event.key === "Backspace" || event.key === "Delete") {
        event.preventDefault();
        if (!event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey)
          action("delete");
      }
      if (event.key === "Enter") {
        event.preventDefault();
        action("insert");
      }
    }
    // A drag that starts outside the photo can just be a scroll.
    document.addEventListener("click", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", keyboard);
    return () => {
      document.removeEventListener("click", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", keyboard);
    };
  }, [current]);
  return (
    <aside className="image-line" ref={line} data-align={align}>
      {items.map(({ key, image }, index) => (
        <div
          key={key}
          className={widths[index] ? "manuscript-image sized" : "manuscript-image"}
          style={widths[index] ? { "--share": widths[index] / 100 } : undefined}
        >
          <ImageSection
            asset={image}
            caption={image.caption}
            trigger={{
              role: "button",
              "data-photo": key,
              tabIndex: 0,
              "aria-pressed": current?.key === key,
              onClick: (event) => {
                if (locked || current?.key === key) return open(key);
                window.endManuscriptEditing();
                event.currentTarget.focus({ preventScroll: true });
                select(key);
              },
              onKeyDown: (e) => {
                if (
                  e.key === " " ||
                  (e.key === "Enter" && current?.key !== key)
                ) {
                  e.preventDefault();
                  e.stopPropagation();
                  e.currentTarget.click();
                }
              },
            }}
          >
            {current?.key === key && [-1, 1].map((side) => (
              <ResizeHandle key={side} {...{ side, index, items, line, notify, send, widths, setPreview }} />
            ))}
          </ImageSection>
        </div>
      ))}
      {current && (
        <div
          className="photo-tools"
          role="toolbar"
          aria-label={en ? "Image tools" : "图片操作"}
        >
          {items.every((item) => item.image.allowsLayout) &&
            alignments.map(([value, Icon, label]) => (
              <button
                key={value}
                type="button"
                aria-label={label}
                aria-pressed={align === value}
                data-action={value}
                onClick={() => action(value)}
              >
                <Icon />
              </button>
            ))}
          {current.image.allowsCaption && (
            <button
              type="button"
              aria-label={en ? "Caption" : "图片说明"}
              data-action="caption"
              onClick={() => action("caption")}
            >
              <Captions />
            </button>
          )}
          <button
            type="button"
            aria-label={en ? "Insert paragraph below" : "在下方插入段落"}
            data-action="insert"
            onClick={() => action("insert")}
          >
            <CornerDownLeft />
          </button>
          <button
            type="button"
            aria-label={en ? "Preview" : "预览"}
            data-action="preview"
            onClick={() => action("preview")}
          >
            <Expand />
          </button>
          <button
            type="button"
            aria-label={en ? "Delete image" : "删除图片"}
            data-action="delete"
            onClick={() => action("delete")}
          >
            <Trash2 />
          </button>
        </div>
      )}
    </aside>
  );
}
