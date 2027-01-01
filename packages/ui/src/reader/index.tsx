import { portableTableMarkdown } from "../../../core/src/canvas/table-markdown";
import {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import {
  hydrateStudyState,
  parseInteractiveProgram,
  runStudyAction,
  setStudyValue,
  type CanvasAsset,
  type InteractiveProgram,
} from "@nomi/core";
import { ContentLanguageProvider } from "../i18n/language";
import { Markdown } from "../canvas/Markdown";
import { InteractiveRenderer } from "../interactive/InteractiveRenderer";
import { Attachment } from "../canvas/Attachment";
import { ImageLightbox } from "../canvas/ImageLightbox";
import { PreviewSkeleton } from "../canvas/PreviewSkeleton";
import { ReaderCanvas, type PublicScene } from "./ReaderCanvas";
import "../styles.css";
import "../manuscript-metrics.css";
import "../interactive/learning.css";
import "../canvas/assets.css";
import "../writing/writing.css";
import "../writing/code.css";
import "./reader.css";

export type Block = {
  type?: "markdown" | "canvas" | "file" | "interactive" | "image";
  html?: string;
  image?: string;
  caption?: string;
  width?: number;
  align?: string;
  source?: string;
  file?: Pick<CanvasAsset, "name" | "mime" | "bytes"> & { key: string };
  scene?: PublicScene;
  preview?: { width: number; height: number };
  program?: unknown;
};
type Page = { title: string; blocks: Block[] };
const zh = /^zh\b/i.test(navigator.language);
const token = location.hash.slice(1);
const base = location.pathname.endsWith("/s/") ? "../api/share/" : "./";
const read = (path: string, signal?: AbortSignal) =>
  fetch(base + path, {
    signal,
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    headers: { Authorization: "Share " + token },
  });
const unavailable = zh ? "内容暂时无法显示" : "Preview unavailable";
class Boundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p role="status">{unavailable}</p>
    ) : (
      this.props.children
    );
  }
}
function Experiment({ program }: { program: InteractiveProgram }) {
  const [state, set] = useState(() => hydrateStudyState(program));
  return (
    <div className="manuscript-interactive">
      <InteractiveRenderer
        program={program}
        state={state}
        onSet={(id, v) => set((s) => setStudyValue(program, s, id, v))}
        onAction={(id) => set((s) => runStudyAction(program, s, id))}
        onCommit={() => {}}
      />
    </div>
  );
}

// Limit simultaneous work even when a document has many small files.
let active = 0;
const waiting: (() => void)[] = [];
async function load(path: string, signal: AbortSignal) {
  if (active >= 3) await new Promise<void>((resolve) => waiting.push(resolve));
  active++;
  try {
    signal.throwIfAborted();
    const res = await read(path, signal);
    if (!res.ok) throw Error();
    return await res.blob();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

function Media({ block: b }: { block: Block }) {
  const [data, setData] = useState<{ url: string; blob: Blob }>();
  const [error, fail] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [view, show] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  const file = b.file;
  const key = file?.key ?? b.image!;
  useEffect(() => {
    const controller = new AbortController();
    let url = "";
    load((file ? "file/" : "image/") + key, controller.signal)
      .then((raw) => {
        if (controller.signal.aborted) return;
        if (file && raw.size !== file.bytes) throw Error();
        // Never promote an untrusted HTML / SVG file to an executable blob URL.
        const blob =
          file && /^(audio|video)\/[a-z0-9.+-]+$/i.test(file.mime)
            ? raw.slice(0, raw.size, file.mime)
            : raw;
        url = URL.createObjectURL(blob);
        setData({ url, blob });
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [file, key]);
  if (error) return <p role="status">{unavailable}</p>;
  if (!data) return <PreviewSkeleton />;
  const { url, blob } = data;
  const meta = {
    id: key,
    sha256: key,
    ...(file ?? {
      name: blob.type === "image/jpeg" ? "image.jpg" : "image.png",
      mime: blob.type,
      bytes: blob.size,
    }),
  };
  if (file)
    return (
      <Attachment
        meta={meta}
        blob={blob}
        url={url}
        storageKey={"reader.file." + key}
        failed={fallback}
        onError={() => setFallback(true)}
      />
    );
  const img = ref.current;
  return (
    <figure
      className="reader-image"
      style={{
        width: (b.width ?? 100) + "%",
        marginInlineStart: b.align === "left" ? 0 : "auto",
        marginInlineEnd: b.align === "right" ? 0 : "auto",
      }}
    >
      <img
        ref={ref}
        src={url}
        alt={b.caption ?? ""}
        onError={() => fail(true)}
        tabIndex={0}
        role="button"
        aria-label={b.caption || (zh ? "查看图片" : "Open image")}
        onClick={() => show(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            show(true);
          }
        }}
      />
      {b.caption && <figcaption>{b.caption}</figcaption>}
      {view && img && (
        <ImageLightbox
          block={{ id: key, type: "image", asset: key }}
          meta={meta}
          url={url}
          originalUrl={url}
          blob={blob}
          size={{ width: img.naturalWidth, height: img.naturalHeight }}
          onClose={() => show(false)}
        />
      )}
    </figure>
  );
}
function Body({ block: b }: { block: Block }) {
  if (b.image || b.file) return <Media block={b} />;
  if (b.type === "interactive")
    return <Experiment program={parseInteractiveProgram(b.program)} />;
  if (b.type === "canvas" && b.scene)
    return (
      <ReaderCanvas
        data={b.scene}
        preview={b.preview}
        content={(block) => (
          <Boundary>
            <Body block={block} />
          </Boundary>
        )}
      />
    );
  if (b.type === "markdown")
    return (
      <Markdown source={portableTableMarkdown(b.source ?? "")} manuscript />
    );
  // Original restricted grants still return Goldmark's sanitized HTML.
  if (b.html) return <Legacy html={b.html} />;
  return null;
}
function Legacy({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    for (const a of ref.current!.querySelectorAll("a")) {
      a.rel = "noreferrer noopener nofollow";
      a.target = "_blank";
    }
  }, []);
  return (
    <div
      ref={ref}
      className="canvas-markdown"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
function Reader() {
  const [page, setPage] = useState<Page>();
  const [error, setError] = useState("");
  const title = page?.title || (zh ? "未命名" : "Untitled");
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const theme = () =>
      (document.documentElement.dataset.theme = media.matches
        ? "dark"
        : "light");
    theme();
    media.addEventListener("change", theme);
    const invalid = () => setError(zh ? "链接已失效" : "Link unavailable");
    if (!/^(?:[a-zA-Z0-9_-]{22}|share\.[a-f0-9]{48})$/.test(token)) {
      invalid();
      return;
    }
    void read("content")
      .then(async (res) => {
        if (res.status === 404) return invalid();
        if (!res.ok) throw Error();
        setPage(await res.json());
      })
      .catch(() =>
        setError(
          zh
            ? "暂时无法打开文稿，请稍后刷新。"
            : "Unable to open. Refresh to try again.",
        ),
      );
    return () => media.removeEventListener("change", theme);
  }, []);
  useEffect(() => {
    document.title = page ? title + " · Nomi" : "Nomi";
  }, [page, title]);
  const content = useMemo(
    () =>
      page?.blocks.map((b, i) => {
        const kind = b.type ?? (b.image ? "image" : "markdown");
        return (
          <section
            key={i}
            className={
              "writing-block writing-block-" +
              kind +
              (kind === "markdown" ? " writing-protected" : "")
            }
          >
            <Boundary>
              <Body block={b} />
            </Boundary>
          </section>
        );
      }),
    [page],
  );
  return (
    <>
      <header className="reader-bar">
        <b>
          <img width="24" height="24" src="./logo.png" alt="" />
          Nomi
        </b>
      </header>
      <article
        className="writing-article"
        data-selectable-content=""
        aria-busy={!page && !error}
      >
        {page ? (
          <>
            <h1 className="writing-title">{title}</h1>
            {content}
          </>
        ) : error ? (
          <h1 className="writing-title">{error}</h1>
        ) : (
          <PreviewSkeleton />
        )}
      </article>
    </>
  );
}
document.documentElement.lang = zh ? "zh-Hans" : "en";
window.addEventListener("hashchange", () => location.reload());
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
createRoot(document.getElementById("root")!).render(
  <ContentLanguageProvider language={zh ? "zh-Hans" : "en"}>
    <Reader />
  </ContentLanguageProvider>,
);
