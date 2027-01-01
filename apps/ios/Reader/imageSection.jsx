import { showTools } from "./blockTools";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AlignLeft,
  AlignCenter,
  AlignRight,
  Captions,
  Crop,
  CornerDownLeft,
  Expand,
  Trash2,
} from "../../../packages/ui/src/components/icons";
import { fullImage } from "../../../packages/core/src/canvas/image-edit";
import { imageCropLayout } from "../../../packages/ui/src/canvas/imageCrop";
import { Skeleton, SkeletonGroup } from "../../../packages/ui/src/components/Skeleton";
import { RestoreImageIcon } from "../../../packages/ui/src/components/RestoreImageIcon";
import { ContentLanguageProvider } from "../../../packages/ui/src/i18n/language";
import { ImageCropEditor } from "../../../packages/ui/src/writing/ImageCropEditor";

// A single source can occur in several rows. Wait for React to finish
// moving them before cancelling any request that no longer has a consumer.
const detached = new Set();
function cancelDetached(src) {
  if (!detached.size) queueMicrotask(() => {
    for (const img of document.images) detached.delete(img.src);
    if (detached.size) window.webkit?.messageHandlers.cancelImages?.postMessage([...detached]);
    detached.clear();
  });
  detached.add(src);
}

// A snapshot keeps another failure from starting an endless retry chain.
// Mounted failure buttons own their entries, so leaving the page cancels the pass.
const recoverable = new Set();
let recovering = false;
async function recoverOthers() {
  if (recovering) return;
  recovering = true;
  try {
    for (const retry of [...recoverable]) {
      if (recoverable.has(retry)) await retry();
    }
  } finally {
    recovering = false;
  }
}

// Keep SVGs in WebKit's image context. Never inject their markup into the page.
export function ImageSection(props) {
  const { asset } = props;
  const src = `nomi-image://asset/${encodeURIComponent(asset.id)}/${asset.sha256}`;
  return <ReaderImage key={src} src={src} {...props} />;
}

function ReaderImage({ src, asset, caption, trigger, crop, sized, children }) {
  const [failure, setFailure] = useState(null);
  const [decoded, setDecoded] = useState(null);
  const [attempt, setAttempt] = useState("");
  const finish = useRef(null);
  const image = useRef(null);
  const manuscript = !!trigger;
  useLayoutEffect(() => () => {
    const img = image.current;
    if (img && !img.complete) cancelDetached(img.src);
    finish.current?.();
  }, []);
  useLayoutEffect(() => {
    if (!manuscript || failure !== "temporary") return;
    const retry = () => new Promise(resolve => {
      finish.current = resolve;
      setAttempt("?recovery");
      setFailure(null);
    });
    recoverable.add(retry);
    return () => recoverable.delete(retry);
  }, [failure, manuscript]);

  const size = decoded ?? asset;
  const known = size.width > 0 && size.height > 0;
  const layout = crop && known ? imageCropLayout(size, crop) : null;
  const loading = manuscript && !decoded;
  const frame = layout ? {
    width: !trigger || sized ? "100%" : layout.width,
    aspectRatio: layout.aspectRatio,
  } : loading ? {
    width: !sized && known ? size.width : "100%",
    aspectRatio: known ? size.width + " / " + size.height : "16 / 9",
  } : undefined;
  const photo = (
    <img
      {...trigger}
      ref={image}
      src={src + attempt}
      style={layout?.pixels}
      onLoad={({ currentTarget: img }) => {
        setDecoded({ width: img.naturalWidth, height: img.naturalHeight });
        finish.current?.();
        finish.current = null;
        if (manuscript && attempt === "?manual") void recoverOthers();
      }}
      alt={asset.name}
      width={asset.width}
      height={asset.height}
      draggable={false}
      decoding="async"
      onError={({ currentTarget: img }) => {
        setFailure(img.hasAttribute("data-transient") ? "temporary" : "permanent");
        finish.current?.();
        finish.current = null;
      }}
    />
  );
  return (
    <figure className="canvas-reader-image">
      {failure ? (
        <button type="button" onClick={() => {
          setAttempt("?manual");
          setFailure(null);
        }}>
          {asset.name} · {en ? "Retry" : "重试"}
        </button>
      ) : trigger || crop ? (
        <div className="photo-frame" data-cropped={layout ? "" : undefined} style={frame}>
          {loading && (
            <SkeletonGroup className="photo-loading" label={en ? "Loading image…" : "正在读取图片…"}>
              <Skeleton height="100%" />
            </SkeletonGroup>
          )}
          {photo}{children}
        </div>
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
    const width = widths[first] ?? (row.querySelector(".photo-frame").getBoundingClientRect().width + gap) / unit;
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
  const [session, setSession] = useState(null);
  const draft = current && current.key === session?.key && current.image.sha256 === session.digest
    ? session.crop : null;
  // Keep the submitted frame on screen until Swift sends back the updated row.
  const [pending, setPending] = useState(null);
  const submitted = useRef(null);
  function displayedCrop(item) {
    return pending?.image === item.image && pending.key === item.key ? pending.crop : item.image.imageCrop;
  }
  function applyCrop(value = draft) {
    if (!current || !value) return;
    // A tap can transfer focus and dispatch a click before React renders again.
    if (session && submitted.current === session) return;
    submitted.current = session;
    setSession(null);
    const before = displayedCrop(current) ?? fullImage;
    const edges = Object.keys(fullImage);
    if (edges.every(edge => before[edge] === value[edge])) return;
    const crop = edges.every(edge => value[edge] === 0) ? null : value;
    setPending({image:current.image, key:selected, crop});
    send(selected, {action:"crop", crop});
  }
  function deselect() {
    applyCrop();
    select(null);
  }
  function open(key) {
    const index = items.findIndex((item) => item.key === key);
    const img = line.current.querySelectorAll(".manuscript-image")[index]?.querySelector("img");
    if (img?.naturalWidth)
      send(key, {
        action: "preview",
        crop: (current?.key === key && draft) || displayedCrop(items[index]) || null,
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
  }
  function action(value) {
    if (!current) return;
    if (value === "crop") {
      if (draft) applyCrop();
      else setSession({key:selected, digest:current.image.sha256, crop: displayedCrop(current) ?? fullImage});
      return;
    }
    if (value === "restore") return applyCrop(fullImage);
    // Preview the current selection before saving updates the native block revision.
    if (value === "preview") {
      open(selected);
      applyCrop();
      return;
    }
    applyCrop();
    if (["insert", "caption", "delete"].includes(value)) select(null);
    send(selected, { action: value });
  }
  useLayoutEffect(() => {
    if (!current) return;
    const row = line.current;
    if (window.nativeBlockTools) {
      window.runPhotoTool = action;
      const state = {
        kind: "photo",
        align: items.every(item => item.image.allowsLayout) ? align : null,
        crop: current.image.allowsLayout ? !!draft : null,
        cropped: !!displayedCrop(current),
        caption: current.image.allowsCaption,
      };
      const run = value => value === "done" ? deselect() : action(value);
      let release = showTools(row, state, run);
      const photo = row.querySelector('img[aria-pressed="true"]');
      function update(top, bottom) {
        const rect = photo?.getBoundingClientRect();
        if (!rect || rect.bottom <= top || rect.top >= bottom) {
          release?.();
          release = null;
        } else if (!release) release = showTools(row, state, run);
      }
      const embedded = document.body.classList.contains("embedded");
      const place = () => update(0, innerHeight);
      if (embedded) {
        window.positionImageTools = update;
        notify("imageTools", true);
      } else {
        window.addEventListener("scroll", place);
        window.addEventListener("resize", place);
      }
      return () => {
        if (window.positionImageTools === update) {
          delete window.positionImageTools;
          notify("imageTools", false);
        }
        window.removeEventListener("scroll", place);
        window.removeEventListener("resize", place);
        if (window.runPhotoTool === action) delete window.runPhotoTool;
        release?.();
      };
    }
    const tools = row.querySelector(".photo-tools");
    const photo = row.querySelector('img[aria-pressed="true"]')?.closest(".photo-frame");
    const page = row.closest("#page");
    if (!photo || !page) return;
    const cropBox = photo.querySelector(".image-crop-box");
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
      photo.style.setProperty("--handle-y", (middle - image.top) + "px");
      const above = image.top - inset - height;
      const below = box.bottom + inset;
      // If neither side fits (e.g. a full-screen diagram), hug the visible
      // edge rather than following the finger through the middle of the image.
      let y = above >= top ? above
        : below + height <= bottom ? below
        : Math.min(bottom - height, Math.max(top, image.top) + inset);
      if (cropBox && above < top && below + height > bottom) {
        // On long screenshots find a free strip between the three rows of handles.
        let free = top + inset;
        for (const side of ["nw", "w", "sw"]) {
          const grip = cropBox.querySelector(`[data-crop-handle="${side}"]`).getBoundingClientRect();
          if (free + height + inset <= grip.top) break;
          free = Math.max(free, grip.bottom + inset);
        }
        if (free + height <= bottom) y = free;
      }
      const center = image.left + image.width / 2 - box.left;
      const half = tools.offsetWidth / 2;
      tools.style.left = Math.max(half, Math.min(box.width - half, center)) + "px";
      tools.style.top = y - box.top + "px";
      tools.style.visibility = "visible";
    }
    const resize = new ResizeObserver(place);
    const movement = cropBox && new MutationObserver(place);
    movement?.observe(cropBox, { attributeFilter: ["style"] });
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
      movement?.disconnect();
      if (embedded) {
        delete window.positionImageTools;
        notify("imageTools", false);
      }
      window.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [current, align, draft, pending]);
  useEffect(() => {
    if (!current) return;
    function outside(event) {
      if (!line.current?.contains(event.target)) deselect();
      else if (draft && !event.target.closest?.(".photo-tools,.image-crop-editor")) applyCrop();
    }
    function keyboard(event) {
      if (draft && !event.isComposing && !event.defaultPrevented) {
        if (event.key === "Escape") setSession(null);
        else if (event.key === "Enter") applyCrop();
        else return;
        event.preventDefault();
        return;
      }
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
    function visibility() {
      if (document.hidden) deselect();
    }
    if (draft) {
      window.addEventListener("blur", deselect);
      document.addEventListener("visibilitychange", visibility);
    }
    document.addEventListener("click", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", keyboard);
    return () => {
      window.removeEventListener("blur", deselect);
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("click", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", keyboard);
    };
  }, [current, draft]);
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
            crop={current?.key === key && draft ? null : displayedCrop(items[index])}
            sized={!!widths[index]}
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
            {current?.key === key && draft && (
              <ContentLanguageProvider language={en ? "en" : "zh-Hans"}>
                <ImageCropEditor
                  crop={draft}
                  change={crop => setSession({...session, crop})}
                  apply={() => applyCrop()}
                  onDragChange={active => notify("imageResizing", active)}
                />
              </ContentLanguageProvider>
            )}
            {current?.key === key && !draft && [-1, 1].map((side) => (
              <ResizeHandle key={side} {...{ side, index, items, line, notify, send, widths, setPreview }} />
            ))}
          </ImageSection>
        </div>
      ))}
      {current && !window.nativeBlockTools && (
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
          {current.image.allowsLayout && (
            <button type="button" data-action="crop" aria-label={en ? "Crop image" : "裁剪图片"}
              aria-pressed={!!draft} onClick={() => action("crop")}>
              <Crop />
            </button>
          )}
          {displayedCrop(current) && (
            <button type="button" data-action="restore" aria-label={en ? "Reset crop" : "恢复完整图片"}
              onClick={() => action("restore")}>
              <RestoreImageIcon />
            </button>
          )}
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
