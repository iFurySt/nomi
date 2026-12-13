import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AlignLeft,
  AlignCenter,
  AlignRight,
  Captions,
  CornerDownLeft,
  Expand,
} from "lucide-react";

// Keep SVGs in WebKit's image context. Never inject their markup into the page.
export function ImageSection({ asset, caption, trigger }) {
  const src = `nomi-image://asset/${encodeURIComponent(asset.id)}/${asset.sha256}`;
  const [failed, setFailed] = useState(null);
  return (
    <figure className="canvas-reader-image">
      {failed === src ? (
        <button type="button" onClick={() => setFailed(null)}>
          {asset.name} ·{" "}
          {document.documentElement.lang === "en" ? "Retry" : "重试"}
        </button>
      ) : (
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
      )}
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

export function ImageLine({ items, locked, send }) {
  const [selected, select] = useState(null);
  const line = useRef(null);
  const tap = useRef(null);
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
    if (value === "insert" || value === "caption") select(null);
    send(selected, { action: value });
  }
  useLayoutEffect(() => {
    if (!current) return;
    const row = line.current;
    const tools = row.querySelector(".photo-tools");
    function place() {
      const { top, bottom } = row.getBoundingClientRect();
      const height = tools.offsetHeight;
      // A long manuscript scrolls in SwiftUI, so innerHeight can be the
      // full document height. Keep the controls near the tapped region.
      const point = tap.current;
      const above = top - height - 8;
      let y =
        above >= 4
          ? above
          : bottom + 8 + height <= innerHeight - 4
            ? bottom + 8
            : Math.min(8, bottom - height);
      if (point) {
        const hit = top + point.offset;
        y =
          point.screenY < height + 80
            ? Math.min(bottom + 8, hit + 44)
            : Math.max(above, hit - height - 44);
      }
      tools.style.top = y - top + "px";
    }
    place();
    window.addEventListener("scroll", place);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [current]);
  useEffect(() => {
    if (!current) return;
    function outside(event) {
      if (!line.current?.contains(event.target)) select(null);
    }
    function keyboard(event) {
      if (
        event.isComposing ||
        event.target.closest?.("button,input,textarea,[contenteditable]")
      )
        return;
      if (event.key === "Escape") select(null);
      if (event.key === "Enter") {
        event.preventDefault();
        action("insert");
      }
    }
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", keyboard);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", keyboard);
    };
  }, [current]);
  return (
    <aside className="image-line" ref={line} data-align={align}>
      {items.map(({ key, image }) => (
        <div
          key={key}
          className={
            image.imageWidth ? "manuscript-image sized" : "manuscript-image"
          }
          style={
            image.imageWidth ? { "--share": image.imageWidth / 100 } : undefined
          }
        >
          <ImageSection
            asset={image}
            caption={image.caption}
            trigger={{
              role: "button",
              tabIndex: 0,
              "aria-pressed": current?.key === key,
              onClick: (event) => {
                if (locked || current?.key === key) return open(key);
                tap.current = event.detail
                  ? {
                      offset:
                        event.clientY -
                        line.current.getBoundingClientRect().top,
                      screenY: event.screenY,
                    }
                  : null;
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
          />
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
        </div>
      )}
    </aside>
  );
}
