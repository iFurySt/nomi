import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, CodeXml, Eye, FileText, Share, X } from "../../../packages/ui/src/components/icons";
import { AttachmentIcon } from "../../../packages/ui/src/canvas/AttachmentIcon";
import { PreviewSkeleton } from "../../../packages/ui/src/canvas/PreviewSkeleton";
import { CodeClipboard } from "../../../packages/ui/src/writing/CodeCopy";
import { fileProvider } from "../../../packages/ui/src/canvas/previewProvider";
import { DelimitedPreview } from "../../../packages/ui/src/canvas/DelimitedPreview";
import FilePreview from "../../../packages/ui/src/canvas/FilePreview";
import { PageStream } from "../../../packages/ui/src/canvas/PageStream";
import { ContentLanguageProvider } from "../../../packages/ui/src/i18n/language";
import { showTools, releaseTools } from "./blockTools";
import "./attachmentPreview.css";

const english = document.documentElement.lang === "en";
const bridge = window.webkit?.messageHandlers?.readAttachment;
const media = (kind) => kind === "audio" || kind === "video";
const delimited = (kind) => kind === "CSV" || kind === "TSV";

// Each native reply is at most one chunk or one page. Scroll cancellation
// removes queued work and cancels any matching cloud download.
const queue = [];
let running = 0,
  nextRequest = 0;
function pump() {
  while (queue.length && running < 2) {
    const job = queue.shift();
    running++;
    job().finally(() => {
      running--;
      pump();
    });
  }
}
function request(section, params, signal) {
  const message = {
    key: section.key,
    item: section.item ?? null,
    digest: section.attachment.digest,
    request: ++nextRequest,
    ...params,
  };
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const cancel = () => {
      const index = queue.indexOf(job);
      if (index >= 0) queue.splice(index, 1);
      else bridge.postMessage({ ...message, cancel: true }).catch(() => {});
      reject(signal.reason);
    };
    async function job() {
      try {
        resolve(await bridge.postMessage(message));
      } catch (error) {
        reject(error);
      } finally {
        signal.removeEventListener("abort", cancel);
      }
    }
    signal.addEventListener("abort", cancel, { once: true });
    queue.push(job);
    pump();
  });
}

async function read(section, kind, signal) {
  if (kind === "pdf")
    return { count: Number(await request(section, { page: -1 }, signal)) };
  const { bytes, mime } = section.attachment;
  // One byte past the sample lets readTableSample distinguish EOF from a clipped record.
  const limit = delimited(kind) ? Math.min(bytes, 1024 * 1024 + 1) : bytes;
  const parts = [];
  for (let offset = 0; offset < limit;) {
    const encoded = await request(
      section,
      { offset, length: limit - offset },
      signal,
    );
    const chunk = Uint8Array.fromBase64
      ? Uint8Array.fromBase64(encoded)
      : Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    if (!chunk.length) throw Error();
    parts.push(chunk);
    offset += chunk.length;
  }
  const blob = new Blob(parts, { type: mime });
  return {
    blob,
    url: media(kind) ? URL.createObjectURL(blob) : section.attachment.digest,
  };
}

function PDFPage({ section, index, fail }) {
  const [src, setSrc] = useState();
  useEffect(() => {
    const controller = new AbortController();
    request(section, { page: index }, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted)
          setSrc("data:image/jpeg;base64," + data);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail();
      });
    return () => controller.abort();
  }, [section, index, fail]);
  return src ? (
    <img
      src={src}
      alt={english ? "Page " + (index + 1) : "第 " + (index + 1) + " 页"}
      onError={fail}
    />
  ) : null;
}

function Preview({ section, kind, raw, fail }) {
  const [result, setResult] = useState();
  useEffect(() => {
    const controller = new AbortController();
    let resource;
    const dispose = () => {
      if (resource && media(kind)) URL.revokeObjectURL(resource.url);
    };
    read(section, kind, controller.signal)
      .then((value) => {
        resource = value;
        if (controller.signal.aborted) dispose();
        else setResult(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail();
      });
    return () => {
      controller.abort();
      dispose();
    };
  }, [section, kind, fail]);
  if (!result) return <PreviewSkeleton code={kind === "code"} />;
  if (kind === "pdf")
    return (
      <PageStream
        className="pdf-pages"
        count={result.count}
        renderPage={(index) => (
          <PDFPage section={section} index={index} fail={fail} />
        )}
      />
    );
  const meta = section.attachment;
  const props = { ...result, onError: fail };
  return delimited(kind) ? (
    <DelimitedPreview {...props} meta={meta} format={kind} />
  ) : (
    <FilePreview {...props} name={meta.name} kind={kind} raw={raw} />
  );
}

export function AttachmentSection({ section, notify }) {
  const root = useRef(null);
  const full = section.enlarged;
  const canvas = section.item != null;
  const file = section.attachment;
  // Parent renders rebuild the block descriptors even for unrelated edits.
  const stable = useRef(section).current;
  const kind =
    bridge && (full || section.fileMode) && file.bytes
      ? fileProvider.resolve(file)
      : null;
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(!!full);
  const [raw, setRaw] = useState(!!section.initialRaw);
  const [mode, setMode] = useState(section.fileMode || "preview");
  const fail = useCallback(() => setFailed(true), []);
  const supported = !!kind && kind !== "7z" && kind !== "image";
  const available = supported && !failed;
  const view = !available && mode === "preview" ? "card" : mode;
  const preview = view === "preview";
  const source = preview && ["code", "json", "markdown"].includes(kind);
  const send = useCallback(
    (type) => {
      notify(
        type,
        { item: stable.item ?? null, digest: stable.attachment.digest, raw },
        stable.key,
      );
    },
    [stable, notify, raw],
  );
  const open = () => {
    if (full) return;
    releaseTools(root.current);
    root.current.querySelector("audio,video")?.pause();
    send(available && kind !== "pdf" ? "enlargeAttachment" : "attachment");
  };
  const retry = () => {
    setFailed(false);
    setMode("preview");
    if (!full && !canvas) notify("attachmentMode", "preview", section.key);
  };

  useEffect(() => {
    if (!full) return;
    root.current.querySelector(".file-close")?.focus({ preventScroll: true });
    const close = (event) => {
      if (event.key === "Escape") send("closeAttachment");
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [full, send]);

  useEffect(() => {
    if (!preview || full) return;
    const el = root.current;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) {
          if (el.querySelector("audio,video")?.paused === false) return;
          el.style.setProperty(
            "--placeholder",
            Math.max(0, el.offsetHeight - 2) + "px",
          );
        }
        setVisible(entry.isIntersecting);
      },
      { rootMargin: "360px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [preview, full]);

  useEffect(() => {
    const el = root.current;
    if (full || canvas) return;
    function select() {
      showTools(
        el,
        {
          kind: "attachment",
          fileMode: view,
          canPreview: available,
          raw: source ? raw : undefined,
        },
        (action) => {
          if (action === "done") return;
          if (["preview", "inline", "card"].includes(action)) {
            setMode(action);
            notify("attachmentMode", action, section.key);
          } else if (action === "raw") setRaw(!raw);
          else {
            releaseTools(el);
            if (action === "open") send("attachment");
            if (action === "share") send("shareAttachment");
            if (action === "insert")
              notify("imageAction", { action }, section.key);
            if (action === "delete")
              notify("removeEmbed", "attachment", section.key);
          }
        },
      );
    }
    el.addEventListener("select-tools", select);
    if (el.dataset.toolTarget) select();
    return () => el.removeEventListener("select-tools", select);
  }, [available, view, raw, source, full, canvas, send, section.key, notify]);

  const card = (
    <button
      type="button"
      className="file-card"
      onClick={() => {
        if (full || !available) send("attachment");
        else open();
      }}
    >
      <AttachmentIcon
        kind={fileProvider.resolve(file)}
        small={view === "inline"}
      />
      <span>
        {file.name}
        {view !== "inline" && (
          <small>
            {file.detail}
            {failed && (english ? " · Unable to preview" : " · 无法预览")}
          </small>
        )}
      </span>
      <ChevronRight size={16} aria-hidden="true" />
    </button>
  );
  return (
    <aside
      ref={root}
      contentEditable={false}
      className="manuscript-attachment"
      data-block={canvas ? undefined : section.key}
      data-canvas-file={section.item}
      onClick={
        full
          ? (e) => {
              if (e.target === e.currentTarget) send("closeAttachment");
            }
          : undefined
      }
      data-view={view}
      data-full={full || undefined}
    >
      {full && (
        <button
          type="button"
          className="file-close"
          aria-label={english ? "Close" : "关闭"}
          onClick={() => send("closeAttachment")}
        >
          <X size={21} />
        </button>
      )}
      {preview ? (
        <div
          className="file-content"
          data-kind={kind}
          aria-label={file.name}
          role="group"
          tabIndex={full ? undefined : 0}
          onKeyDown={(e) => {
            if (
              e.target === e.currentTarget &&
              ["Enter", " "].includes(e.key)
            ) {
              e.preventDefault();
              open();
            }
          }}
          onClick={(e) => {
            if (e.target.closest("a")) e.preventDefault();
            if (
              !e.target.closest("button,summary,input,select,a,audio,video") &&
              window.getSelection()?.isCollapsed !== false
            )
              open();
          }}
        >
          <ContentLanguageProvider language={english ? "en" : "zh-Hans"}>
            {visible ? (
              <CodeClipboard.Provider
                value={async (text) => notify("copyCode", text)}
              >
                <Preview section={stable} kind={kind} raw={raw} fail={fail} />
              </CodeClipboard.Provider>
            ) : (
              <div className="file-loading" />
            )}
          </ContentLanguageProvider>
        </div>
      ) : failed && view === "card" ? (
        <div className="file-error">
          {card}
          <button type="button" onClick={retry}>
            {english ? "Retry" : "重试"}
          </button>
        </div>
      ) : (
        card
      )}
      {full && (
        <div
          className="file-actions"
          role="group"
          aria-label={english ? "File actions" : "文件操作"}
        >
          <AttachmentIcon kind={kind} small />
          <span className="file-name">
            {file.name}
            <small>{file.detail}</small>
          </span>
          {source && (
            <button
              type="button"
              aria-pressed={raw}
              aria-label={
                raw
                  ? english
                    ? "Preview"
                    : "预览"
                  : english
                    ? "Source"
                    : "原文"
              }
              onClick={() => setRaw(!raw)}
            >
              {raw ? <FileText size={20} /> : <CodeXml size={20} />}
            </button>
          )}
          <button
            type="button"
            aria-label={english ? "Share file" : "共享文件"}
            onClick={() => send("shareAttachment")}
          >
            <Share size={19} />
          </button>
          <button
            type="button"
            aria-label={english ? "Open original" : "打开原件"}
            onClick={() => send("attachment")}
          >
            <Eye size={20} />
          </button>
        </div>
      )}
    </aside>
  );
}
