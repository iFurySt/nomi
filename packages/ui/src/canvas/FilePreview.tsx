import { PreviewSkeleton } from "./PreviewSkeleton";
import { PageStream } from "./PageStream";
import type { Slide } from "./slide";
import { useState, useEffect, Component, type ReactNode } from "react";

import { useLanguage } from "../i18n/language";
import { MarkdownCodeBlock } from "../writing/CodeContent";
import { Markdown } from "./Markdown";
import { publication, type Page } from "./publication";
import { tracks } from "./tracks";
import "./preview.css";

class PreviewBoundary extends Component<{
  fail: () => void;
  children: ReactNode;
}> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  componentDidCatch() {
    this.props.fail();
  }
  render() {
    return this.state.error ? null : this.props.children;
  }
}

function Tree({
  value,
  label,
  depth = 0,
}: {
  value: unknown;
  label: string;
  depth?: number;
}) {
  if (!value || typeof value !== "object" || depth >= 16)
    return (
      <div>
        {label} {JSON.stringify(value)}
      </div>
    );
  const pairs = Object.entries(value);
  return (
    <details open={depth === 0}>
      <summary>
        {label}{" "}
        {Array.isArray(value)
          ? "[ " + pairs.length + " ]"
          : "{ " + pairs.length + " }"}
      </summary>
      {pairs.map(([k, v]) => (
        <Tree key={k} label={k} value={v} depth={depth + 1} />
      ))}
    </details>
  );
}
function Track({ source }: { source: string }) {
  const { paths, count, start } = tracks(source);
  const { t } = useLanguage();
  return (
    <figure className="pv-track">
      <svg viewBox="0 0 480 176" aria-label={t("Route")}>
        {paths.map((path, i) => (
          <g key={i}>
            <polyline
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinejoin="round"
              points={path.map((p) => p.join(",")).join(" ")}
            />
            <circle cx={path[0][0]} cy={path[0][1]} r="4" fill="currentColor" />
          </g>
        ))}
      </svg>
      <figcaption>
        {t("{0} points", count)} · {start[1].toFixed(5)}, {start[0].toFixed(5)}
      </figcaption>
    </figure>
  );
}
async function readPages(blob: Blob, kind: string): Promise<Page[]> {
  if (kind === "7z") {
    const list = await window.nomiPreview!.listArchive(
      await blob.arrayBuffer(),
    );
    if (!list.length) throw Error();
    return [{ label: "7z", read: async () => list.map((s) => [s]) }];
  }
  if (["xlsx", "docx", "pptx", "epub", "zip"].includes(kind))
    return publication(blob, kind);
  const bytes = await blob.arrayBuffer();
  const bom = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 2));
  const source = new TextDecoder(
    bom[0] === 255 && bom[1] === 254
      ? "utf-16le"
      : bom[0] === 254 && bom[1] === 255
        ? "utf-16be"
        : "utf-8",
    { fatal: true },
  ).decode(bytes);
  if (source.includes("\0")) throw Error();
  return [{ label: kind, read: async () => [[source]] }];
}

function Body({
  rows,
  kind,
  name,
  raw,
}: {
  rows: string[][];
  kind: string;
  name: string;
  raw: boolean;
}) {
  const { t } = useLanguage();
  if (["xlsx", "zip", "7z"].includes(kind)) {
    const cols = Math.max(1, ...rows.map((r) => r.length));
    return (
      <>
        <div className="asset-table-scroll" data-canvas-scroll>
          <table>
            <tbody>
              {rows.slice(0, 100).map((r, i) => (
                <tr key={i}>
                  {Array.from({ length: Math.min(32, cols) }, (_, j) => (
                    <td key={j}>{r[j]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(rows.length > 100 || cols > 32) && (
          <div className="asset-table-limit">
            {t("仅显示部分数据，下载原件可查看全部内容。")}
          </div>
        )}
      </>
    );
  }
  if (["docx", "epub", "pptx"].includes(kind))
    return (
      <article className={"pv-page pv-" + kind}>
        {!rows.length
          ? t("No readable content on this page")
          : rows.slice(0, 500).map(([s, style], i) =>
              style === "picture" ? (
                <img alt="" key={i} src={s} />
              ) : (
                <p key={i} data-role={style}>
                  {s}
                </p>
              ),
            )}
        {rows.length > 500 && t("仅显示部分数据，下载原件可查看全部内容。")}
      </article>
    );
  const source = rows[0][0];
  if (kind === "geo") return <Track source={source} />;
  if (!raw) {
    if (kind === "markdown") return <Markdown source={source} />;
    if (kind === "code")
      return (
        <MarkdownCodeBlock>
          <code className={"language-" + name.split(".").pop()?.toLowerCase()}>
            {source}
          </code>
        </MarkdownCodeBlock>
      );
    if (kind === "json") {
      let n = 0;
      const value = JSON.parse(source, (_, v) => {
        if (++n > 6000) throw Error();
        return v;
      });
      return (
        <div className="pv-tree">
          <Tree label="" value={value} />
        </div>
      );
    }
  }
  return <pre>{source}</pre>;
}
function ReadPage({
  page,
  plain,
  kind,
  name,
  raw,
  url,
  onError,
}: {
  page: Page;
  plain: boolean;
  kind: string;
  name: string;
  raw: boolean;
  url: string;
  onError: (url: string) => void;
}) {
  const { t } = useLanguage();
  const [content, setContent] = useState<string[][] | Slide>();
  useEffect(() => {
    let live = true;
    void page
      .read()
      .then((result) => {
        if (plain && Array.isArray(result) && !result.length && kind !== "xlsx")
          throw Error();
        if (live) setContent(result);
      })
      .catch(() => {
        if (live) onError(url);
      });
    return () => {
      live = false;
    };
  }, [page, plain, kind, url, onError]);
  if (!content) return null;
  if (Array.isArray(content))
    return <Body rows={content} kind={kind} name={name} raw={raw} />;
  return (
    <div
      className="pv-slide"
      style={{
        aspectRatio: content.ratio,
        backgroundColor: content.background,
      }}
      aria-label={t("{0} · 第 {1} 页", name, page.label)}
    >
      {content.boxes.map((b, i) => (
        <div
          key={i}
          style={{
            left: b.x * 100 + "%",
            top: b.y * 100 + "%",
            width: b.w * 100 + "%",
            height: b.h * 100 + "%",
            fontSize: b.size * 100 + "cqw",
            fontWeight: b.bold ? 700 : 400,
            textAlign: b.center ? "center" : "start",
            justifyContent: b.middle ? "center" : "start",
            color: b.color,
            backgroundColor: b.fill,
          }}
        >
          {b.image ? <img alt="" src={b.image} /> : b.text}
        </div>
      ))}
    </div>
  );
}
export default function FilePreview({
  blob,
  url,
  name,
  kind,
  raw,
  onError,
}: {
  blob: Blob;
  url: string;
  name: string;
  kind: string;
  raw: boolean;
  onError: (url: string) => void;
}) {
  const [pages, setPages] = useState<Page[]>([]),
    [page, setPage] = useState(0);
  const media = ["image", "video", "audio"].includes(kind);
  useEffect(() => {
    if (media) return;
    let live = true;
    void readPages(blob, kind)
      .then((items) => {
        if (!items.length) throw Error();
        if (live) setPages(items);
      })
      .catch(() => {
        if (live) onError(url);
      });
    return () => {
      live = false;
    };
  }, [blob, kind, media, onError, url]);
  const continuous = kind === "epub" || kind === "pptx";
  const renderPage = (i: number) => (
    <ReadPage
      key={i}
      page={pages[i]}
      plain={pages.length === 1}
      kind={kind}
      name={name}
      raw={raw}
      url={url}
      onError={onError}
    />
  );
  const fail = () => onError(url);
  return (
    <div className="pv-file" data-preview={kind}>
      <PreviewBoundary fail={fail}>
        {kind === "xlsx" && pages.length > 1 && (
          <div className="pv-nav action-row action-compact" data-canvas-scroll>
            {pages.map(({ label }, i) => (
              <button
                type="button"
                key={i}
                aria-pressed={i === page}
                onClick={() => setPage(i)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {continuous && pages.length ? (
          <PageStream
            className={"pv-stream pv-stream-" + kind}
            count={pages.length}
            renderPage={renderPage}
          />
        ) : (
          <div className="pv-body" data-canvas-scroll>
            {kind === "audio" ? (
              <audio
                aria-label={name}
                controls
                preload="metadata"
                src={url}
                onError={fail}
              />
            ) : kind === "video" ? (
              <video
                aria-label={name}
                controls
                playsInline
                preload="metadata"
                src={url + "#t=0.01"}
                onError={fail}
              />
            ) : kind === "image" ? (
              <img src={url} alt={name} onError={fail} />
            ) : pages[page] ? (
              renderPage(page)
            ) : (
              <PreviewSkeleton code={kind === "code"} />
            )}
          </div>
        )}
      </PreviewBoundary>
    </div>
  );
}
