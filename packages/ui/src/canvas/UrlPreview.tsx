import { PreviewSkeleton } from "./PreviewSkeleton";
import { useYoutubePoster } from "./youtubePoster";
import { useBlobUrl } from "./useBlobUrl";
import { DownloadLink } from "./Attachment";
import type { ViewMode } from "./ViewModes";
import { LinkFrame, LinkActions, useLinkView } from "./LinkFrame";
import { useState, useEffect, useRef, lazy, Suspense } from "react";
import {
  Eye,
  RefreshCw,
  LoaderCircle,
  FileText,
  MapPin,
  Globe,
  Play,
  Code2,
  Image as ImageIcon,
  Layers,
  MessageCircle,
} from "../components/icons";
import { useLanguage } from "../i18n/language";
import { type LinkPreview } from "../../../core/src/preview";
import { MarkdownCodeBlock } from "../writing/CodeContent";
import { Tooltip } from "../components/Tooltip";
import "./preview.css";
const PdfPreview = lazy(() => import("./PdfPreview"));
const icons = {
  web: Globe,
  video: Play,
  audio: Play,
  document: FileText,
  github: Code2,
  gist: Code2,
  design: Layers,
  map: MapPin,
  social: MessageCircle,
  image: ImageIcon,
  pdf: FileText,
};
type Content = {
  title?: string;
  detail?: string;
  image?: string;
  code?: string;
  language?: string;
  blob?: Blob;
};
const clean = (s: string) =>
  s
    .replaceAll("&amp;", "&")
    .replaceAll("&#39;", "'")
    .replaceAll("&quot;", '"')
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 420);

async function remote(url: string, info: LinkPreview): Promise<Content> {
  const response = await window.nomiPreview!.load(url);
  const { mime, bytes } = response;
  if (mime.startsWith("image/") || mime === "application/pdf")
    return { blob: new Blob([new Uint8Array(bytes)], { type: mime }) };
  const source = new TextDecoder().decode(bytes);
  if (mime === "application/json" && info.api === url) {
    const json = JSON.parse(source);
    if (info.kind === "github")
      return {
        title: String(json.full_name),
        detail: [
          json.description,
          json.language,
          "★ " + Number(json.stargazers_count).toLocaleString(),
        ]
          .filter(Boolean)
          .join(" · "),
      };
    const file = Object.values(json.files)[0] as {
      filename: string;
      language?: string;
      content: string;
    };
    return {
      title: file.filename,
      detail: String(json.description ?? ""),
      code: file.content.slice(0, 12000),
      language: file.language?.toLowerCase(),
    };
  }
  if (mime !== "text/html") throw Error();
  // Parse metadata as strings. Never insert the page into a document.
  const fields = new Map<string, string>();
  for (const tag of source.matchAll(/<meta\s[^>]{1,4096}>/gi)) {
    const attrs = new Map(
      Array.from(
        tag[0].matchAll(
          /\s(name|property|content)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
        ),
        (m) => [m[1].toLowerCase(), m[2] ?? m[3]],
      ),
    );
    fields.set(
      attrs.get("property") ?? attrs.get("name") ?? "",
      clean(attrs.get("content") ?? ""),
    );
  }
  const title =
    fields.get("og:title") ||
    clean(source.match(/<title[^>]*>([^<]{1,512})<\/title>/i)?.[1] ?? "");
  const detail = fields.get("og:description") || fields.get("description");
  const cover = fields.get("og:image") || fields.get("twitter:image");
  let image: string | undefined;
  if (cover)
    try {
      const target = new URL(cover, response.url);
      if (target.protocol === "https:") image = target.href;
    } catch {}
  if (!title && !detail && !image) throw Error();
  return { title, detail, image };
}
export function UrlPreview({
  info,
  blockKey,
  onEdit,
}: {
  info: LinkPreview;
  blockKey: string;
  onEdit?: () => void;
}) {
  return (
    <LinkBlock
      key={info.url}
      info={info}
      storageKey={"nomi.link.view." + blockKey}
      onEdit={onEdit}
    />
  );
}

function LinkBlock({
  info,
  storageKey,
  onEdit,
}: {
  info: LinkPreview;
  storageKey: string;
  onEdit?: () => void;
}) {
  const { t } = useLanguage();
  const youtube = !!info.poster;
  const [mode, setMode] = useLinkView(storageKey, "Card", youtube);
  const [webPlayer, setWebPlayer] = useState<string>();
  const [requestPoster, setRequestPoster] = useState(false);
  const [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false),
    [content, setContent] = useState<Content>({});
  const desktop = !!window.nomiPreview;
  const [player, setPlayer] = useState<{ partition: string; src: string }>();
  const [loadedPlayer, setLoadedPlayer] = useState<string>();
  const [readyPlayer, setReadyPlayer] = useState<string>();
  const playerRef = useRef<HTMLWebViewElement>(null);
  const request = useRef(0);
  useEffect(() => {
    const view = playerRef.current;
    if (!view || !player) return;
    const fail = (event?: Event) => {
      if (event && "isMainFrame" in event && !event.isMainFrame) return;
      setPlayer(undefined);
      setFailed(true);
    };
    let timeout = setTimeout(fail, 30000);
    const ready = () => {
      clearTimeout(timeout);
      setReadyPlayer(player.partition);
    };
    const loaded = () => {
      if (!youtube) return ready();
      // YouTube can show subtitles over a black surface long before playback.
      // Keep the cover until media starts, with an escape for consent or errors.
      clearTimeout(timeout);
      setLoadedPlayer(player.partition);
      timeout = setTimeout(ready, 30000);
    };
    view.addEventListener("dom-ready", loaded, { once: true });
    if (youtube)
      view.addEventListener("media-started-playing", ready, { once: true });
    view.addEventListener("did-fail-load", fail);
    view.addEventListener("render-process-gone", fail);
    return () => {
      clearTimeout(timeout);
      view.removeEventListener("dom-ready", loaded);
      view.removeEventListener("media-started-playing", ready);
      view.removeEventListener("did-fail-load", fail);
      view.removeEventListener("render-process-gone", fail);
    };
  }, [player, youtube]);
  const Icon = icons[info.kind];
  const url = new URL(info.url);
  const metadata =
    desktop &&
    !info.embed &&
    (info.api || info.url).startsWith("https:") &&
    !["map", "social", "audio", "video"].includes(info.kind);
  const canPreview = !!info.embed || metadata;
  const expanded = mode === "Preview",
    inline = mode === "Inline";
  const poster = useYoutubePoster(
    desktop && expanded ? info.poster : undefined,
    requestPoster,
  );
  const blobUrl = useBlobUrl(expanded ? (poster ?? content.blob) : undefined);
  const pdf = content.blob?.type === "application/pdf";
  const address =
    url.host +
    (url.pathname === "/" ? "" : url.pathname) +
    url.search +
    url.hash;
  const title =
    info.label ||
    content.title ||
    (info.kind === "web" || (inline && info.title === info.site)
      ? address
      : info.title);
  const pdfName = /\.pdf$/i.test(title) ? title : "Preview.pdf";
  const subtitle =
    info.coords?.map((n) => n.toFixed(5)).join(", ") ||
    (title === address ? url.host : address);
  async function load(target: string) {
    setBusy(true);
    setFailed(false);
    try {
      const result = await remote(target, info);
      setContent((old) => ({ ...old, ...result }));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  async function embed() {
    if (!info.embed || busy) return;
    if (!window.nomiPreview) {
      const src = new URL(info.embed);
      src.searchParams.set("autoplay", "1");
      setWebPlayer(src.href);
      return;
    }
    if (youtube) setRequestPoster(true);
    const id = ++request.current;
    setFailed(false);
    setBusy(true);
    try {
      const result = await window.nomiPreview.embed(info.url);
      if (request.current !== id) return;
      if (!result) setFailed(true);
      else if (typeof result === "object") {
        setPlayer(result);
        setMode("Preview");
      }
    } catch {
      if (request.current === id) setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  function change(next: ViewMode) {
    if (next === mode) return;
    request.current++;
    setPlayer(undefined);
    if (next === "Preview" && desktop && info.embed && !youtube) {
      setMode("Card");
      void embed();
      return;
    }
    setMode(next);
    setFailed(false);
    if (!desktop) {
      setWebPlayer(next === "Preview" ? info.embed : undefined);
      return;
    }
    if (youtube) {
      if (next === "Preview")
        void window.nomiPreview?.prepareYoutube?.(info.url).catch(() => {});
      setRequestPoster(next === "Preview");
      return;
    }
    if (next !== "Preview") return;
    if (!content.title && !content.blob && !busy)
      void load(info.api || info.url);
  }
  const destination = {
    href: info.url,
    target: "_blank",
    rel: "noopener noreferrer",
    draggable: false,
  } as const;
  const label = (
    <>
      <span className="pv-symbol">
        <Icon size={inline ? 16 : 19} />
      </span>
      <span className="pv-label">
        <strong>{title}</strong>
        {!inline && <small>{subtitle}</small>}
      </span>
    </>
  );
  return (
    <LinkFrame
      mode={mode}
      provider={info.kind}
      canPreview={canPreview}
      onChange={change}
      previewLabel={title}
      actions={
        <>
          <LinkActions value={info.url} onEdit={onEdit} />
          {expanded && pdf && blobUrl && (
            <DownloadLink name={pdfName} url={blobUrl} />
          )}
        </>
      }
    >
      {inline ? (
        <a className="pv-inline" {...destination} title={info.url}>
          {label}
        </a>
      ) : (
        <div className="pv-surface">
          {expanded && (
            <div className="pv-content" data-canvas-scroll>
              {!desktop && webPlayer ? (
                <iframe
                  title={info.site}
                  sandbox="allow-scripts allow-same-origin allow-presentation"
                  allow={
                    youtube
                      ? "autoplay; fullscreen; encrypted-media; picture-in-picture"
                      : "fullscreen; encrypted-media; picture-in-picture"
                  }
                  referrerPolicy="strict-origin-when-cross-origin"
                  src={webPlayer}
                />
              ) : player ? (
                <>
                  <webview
                    ref={playerRef}
                    key={player.partition}
                    title={info.site}
                    partition={player.partition}
                    src={player.src}
                    aria-busy={readyPlayer !== player.partition}
                    inert={youtube && readyPlayer !== player.partition}
                  />
                  <div
                    className="pv-player-loading"
                    hidden={readyPlayer === player.partition}
                  >
                    {blobUrl && <img src={blobUrl} alt="" />}
                    <LoaderCircle
                      className="image-spin"
                      size={24}
                      role="status"
                      aria-label={t("Loading player…")}
                    />
                    {loadedPlayer === player.partition && (
                      <button
                        type="button"
                        onClick={() => {
                          setReadyPlayer(player.partition);
                          requestAnimationFrame(() =>
                            playerRef.current?.focus(),
                          );
                        }}
                      >
                        {t("Show player")}
                      </button>
                    )}
                  </div>
                </>
              ) : youtube ? (
                <button
                  type="button"
                  className="pv-poster"
                  disabled={busy}
                  aria-label={t("Play {0}", title)}
                  onClick={() => void embed()}
                >
                  {blobUrl ? (
                    <img src={blobUrl} alt="" />
                  ) : (
                    <strong>{title}</strong>
                  )}
                  <span>
                    <Play fill="currentColor" size={27} />
                  </span>
                </button>
              ) : (
                <>
                  {busy &&
                    !content.title &&
                    !content.detail &&
                    !content.image && (
                      <PreviewSkeleton code={info.kind === "gist"} />
                    )}
                  {content.blob &&
                    blobUrl &&
                    !failed &&
                    (pdf ? (
                      <Suspense fallback={<PreviewSkeleton />}>
                        <PdfPreview
                          key={blobUrl}
                          blob={content.blob}
                          name={pdfName}
                          onError={() => setFailed(true)}
                        />
                      </Suspense>
                    ) : (
                      <img
                        src={blobUrl}
                        alt={title}
                        onError={() => setFailed(true)}
                      />
                    ))}
                  {content.code !== undefined ? (
                    <MarkdownCodeBlock
                      heading={
                        <span className="pv-gist-heading">
                          <strong title={content.title}>{content.title}</strong>
                          {content.detail && (
                            <span title={content.detail}>{content.detail}</span>
                          )}
                        </span>
                      }
                    >
                      <code
                        className={"language-" + (content.language || "auto")}
                      >
                        {content.code}
                      </code>
                    </MarkdownCodeBlock>
                  ) : (
                    (content.title || content.detail || content.image) && (
                      <div className="pv-summary">
                        <strong>{content.title || title}</strong>
                        {content.detail && <p>{content.detail}</p>}
                        {content.image && !content.blob && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void load(content.image!)}
                          >
                            {t("Load cover")}
                          </button>
                        )}
                      </div>
                    )
                  )}
                </>
              )}
            </div>
          )}
          {(!expanded || failed) && (
            <div className="pv-bookmark">
              <a {...destination} title={info.url}>
                {label}
              </a>
              {canPreview && !expanded && (
                <Tooltip label={t("Online preview")}>
                  <button
                    type="button"
                    disabled={busy}
                    className="pv-open"
                    aria-label={t("Online preview")}
                    onClick={() => change("Preview")}
                  >
                    {busy ? (
                      <LoaderCircle className="image-spin" size={16} />
                    ) : info.kind === "video" || info.kind === "audio" ? (
                      <Play size={16} />
                    ) : (
                      <Eye size={17} />
                    )}
                  </button>
                </Tooltip>
              )}
            </div>
          )}
          {failed && (
            <div className="pv-error" role="status">
              {t("Preview unavailable. Open the original link.")}
              <button
                type="button"
                aria-label={t("Retry")}
                onClick={() => {
                  setContent({});
                  if (info.embed) void embed();
                  else void load(info.api || info.url);
                }}
              >
                <RefreshCw size={14} />
              </button>
            </div>
          )}
        </div>
      )}
    </LinkFrame>
  );
}
