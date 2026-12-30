import { heifMime } from "@nomi/core";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Image as ImageIcon,
  Images,
  LoaderCircle,
  ArrowRight,
  RotateCw,
} from "../components/icons";
import { Skeleton } from "../components/Skeleton";
import { Modal } from "../components/primitives";
import { useLanguage } from "../i18n/language";
import { assetPreview } from "../canvas/assetPreview";
import { qualityLabel } from "../canvas/imageQuality";
import { formatBytes, imageFormats, savings } from "../canvas/imageOutput";
import type { CanvasDocumentData } from "../canvas/useCanvasDocument";
import { BatchImagePreview } from "./BatchImagePreview";
import { useBlobUrl } from "../canvas/useBlobUrl";
import {
  applyImages,
  compressionSelection,
  estimateImages,
  retryImage,
  presets,
  type CompressionFailure,
  type Estimate,
  type CompressionHistory,
  type CompressionRow,
} from "./noteCompression";
import "./note-compression.css";

const formatGroups = [...new Set(presets.map((p) => p.format))].map(
  (format) => ({
    format,
    columns: presets
      .map((p, i) => ({ ...p, i }))
      .filter((p) => p.format === format),
  }),
);

export function NoteCompressionDialog({
  data,
  noteId,
  onClose,
}: {
  data: CanvasDocumentData;
  noteId: string;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const [source] = useState(() => data.current.current!);
  const [estimate, setEstimate] = useState<Estimate>();
  const [selection, select] = useState(new Map<string, number>());
  const [preview, setPreview] = useState<string>();
  const [saved, setSaved] = useState(0);
  const [state, setState] = useState<"scan" | "ready" | "saving" | "error">(
    "scan",
  );
  const applying = useRef(false);
  const retryJob = useRef<AbortController | null>(null);
  const [retrying, setRetrying] = useState<string>();
  const saving = state === "saving";
  const scanning = state === "scan" || !!retrying;
  const entries = estimate?.rows ?? [];
  const rows = entries.filter((row): row is CompressionRow => "options" in row);
  const historyOnly =
    entries.length > 0 && entries.every((row) => "history" in row);
  const { before, after, candidates } = compressionSelection(rows, selection);
  useEffect(() => {
    const job = new AbortController();
    void estimateImages(
      source,
      noteId,
      data.repository,
      job.signal,
      setEstimate,
    ).then(
      (result) => {
        if (job.signal.aborted) return;
        setEstimate(result);
        setState("ready");
      },
      () => {
        if (!job.signal.aborted) {
          setPreview(undefined);
          setState("error");
        }
      },
    );
    return () => {
      job.abort();
      retryJob.current?.abort();
      retryJob.current = null;
    };
  }, [source, noteId, data.repository]);

  async function apply() {
    if (
      !candidates.length ||
      state !== "ready" ||
      applying.current ||
      retryJob.current
    )
      return;
    applying.current = true;
    setState("saving");
    try {
      await applyImages(data, noteId, source.id, candidates, setSaved);
      onClose();
    } catch {
      setState("error");
    }
  }

  const choose = useCallback((id: string, i?: number) => {
    select((current) => {
      const next = new Map(current);
      if (i === undefined) next.delete(id);
      else next.set(id, i);
      return next;
    });
  }, []);
  async function retry(row: CompressionFailure) {
    if (!estimate || state !== "ready" || applying.current || retryJob.current)
      return;
    const job = new AbortController();
    retryJob.current = job;
    setRetrying(row.meta.id);
    // A column may have been selected while the original scan was pending.
    choose(row.meta.id);
    try {
      const result = await retryImage(
        estimate,
        row,
        source.id,
        data.repository,
        job.signal,
      );
      if (!job.signal.aborted) setEstimate(result);
    } catch {
      // Leave this row available for another attempt.
    } finally {
      if (retryJob.current === job) {
        retryJob.current = null;
        setRetrying(undefined);
      }
    }
  }
  function keepOriginals() {
    select(new Map());
  }
  function presetButton(i: number) {
    const { quality, format } = presets[i];
    const label = t(qualityLabel[quality]);
    const eligible = rows.filter((row) => row.pending || row.options[i]);
    const matches = eligible.filter(
      (row) => selection.get(row.meta.id) === i,
    ).length;
    const all = matches > 0 && matches === eligible.length;
    const title = t(
      all ? "取消全选 · {0}" : "全选 · {0}",
      format + " · " + label,
    );
    return (
      <button
        key={i}
        type="button"
        data-preset={i}
        aria-pressed={matches && !all ? "mixed" : all}
        title={title}
        aria-label={title}
        disabled={saving || (!scanning && !eligible.length)}
        onClick={() =>
          select(
            all
              ? new Map([...selection].filter(([, preset]) => preset !== i))
              : new Map(eligible.map(({ meta }) => [meta.id, i])),
          )
        }
      >
        {label}
      </button>
    );
  }
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open && !saving && !preview) onClose();
      }}
      className={
        historyOnly ? "note-compression history-only" : "note-compression"
      }
      keepEscape={saving}
      showCloseButton={!saving}
      title={t("批量压缩图片")}
    >
      {state === "error" ? (
        <p role="alert">
          {applying.current
            ? t("批量处理已停止。已保存 {0} 张，请检查文稿和保存状态。", saved)
            : t("无法在本机处理图片，请稍后重试。")}
        </p>
      ) : !estimate ? null : !scanning && !entries.length ? (
        <p role="status">
          {t(estimate?.total ? "没有可进一步压缩的图片" : "这篇文稿没有图片")}
        </p>
      ) : (
        <>
          <div className="compression-options" aria-busy={scanning}>
            <table aria-label={t(historyOnly ? "批量压缩图片" : "压缩画质")}>
              {!historyOnly && (
                <>
                  <colgroup>
                    <col className="batch-source-column" />
                  </colgroup>
                  {formatGroups.map(({ format, columns }) => (
                    <colgroup key={format} span={columns.length} />
                  ))}
                  <thead>
                    <tr>
                      <th scope="col">
                        <button
                          className="batch-reset"
                          type="button"
                          disabled={saving}
                          title={t("保留原图")}
                          onClick={keepOriginals}
                        >
                          {t("原图")}
                        </button>
                      </th>
                      {formatGroups.map(({ format, columns }) => (
                        <th
                          key={format}
                          scope="colgroup"
                          colSpan={columns.length}
                        >
                          <strong>{format}</strong>
                          <div className="batch-presets">
                            {columns.map(({ i }) => presetButton(i))}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                </>
              )}
              <tbody>
                {entries.map((row) =>
                  "history" in row ? (
                    <HistoryRow
                      key={row.meta.id}
                      row={row}
                      columns={historyOnly ? 1 : presets.length + 1}
                      repository={data.repository}
                      documentId={source.id}
                    />
                  ) : "failed" in row ? (
                    <tr className="batch-failure" key={row.meta.id}>
                      <th scope="row" title={row.meta.name}>
                        {row.meta.name}
                      </th>
                      <td colSpan={presets.length}>
                        <button
                          type="button"
                          className="batch-retry"
                          title={t("重试 {0}", row.meta.name)}
                          aria-label={t("重试 {0}", row.meta.name)}
                          aria-busy={retrying === row.meta.id}
                          disabled={saving || scanning}
                          onClick={() => void retry(row)}
                        >
                          {retrying === row.meta.id
                            ? t("正在重试…")
                            : t("处理失败")}
                          <RotateCw size={15} aria-hidden />
                        </button>
                      </td>
                    </tr>
                  ) : (
                    <ImageRow
                      key={row.meta.id}
                      row={row}
                      saving={saving}
                      selected={selection.get(row.meta.id)}
                      open={setPreview}
                      choose={choose}
                    />
                  ),
                )}
              </tbody>
            </table>
          </div>
          {!!rows.length && (
            <footer>
              <div className="batch-summary">
                <span className="batch-count">
                  <Images size={15} aria-hidden />
                  {candidates.length} / {rows.length}
                </span>
                <span>{formatBytes(before)}</span>
                {!!candidates.length && (
                  <>
                    <ArrowRight size={14} aria-hidden />
                    <strong>
                      {scanning && "≈"}
                      {formatBytes(after)}
                    </strong>
                    <b>{savings(before, after)}</b>
                  </>
                )}
              </div>
              <button
                className="button button-primary"
                disabled={state !== "ready" || scanning || !candidates.length}
                aria-busy={saving}
                title={t("应用后将替换原图，无法撤销")}
                onClick={apply}
              >
                {saving ? (
                  <LoaderCircle className="compression-spinner" size={16} />
                ) : (
                  <Check size={16} />
                )}
                {t(saving ? "正在保存图片…" : "应用")}
              </button>
            </footer>
          )}
          {preview && (
            <BatchImagePreview
              rows={rows}
              id={preview}
              selection={selection}
              choose={choose}
              open={setPreview}
              onClose={() => setPreview(undefined)}
            />
          )}
        </>
      )}
    </Modal>
  );
}

const HistoryRow = memo(function HistoryRow({
  row: { meta, history },
  columns,
  repository,
  documentId,
}: {
  row: CompressionHistory;
  columns: number;
  repository: CanvasDocumentData["repository"];
  documentId: string;
}) {
  const url = assetPreview(repository, documentId, meta).snapshot()?.url;
  return (
    <tr className="batch-history" title={meta.name}>
      <td colSpan={columns}>
        <div className="batch-history-line">
          <div className="batch-history-thumb">
            {url ? (
              <img src={url} alt={meta.name} draggable={false} loading="lazy" />
            ) : (
              <ImageIcon size={16} aria-label={meta.name} />
            )}
          </div>
          {imageFormats[history.originalMime]}{" "}
          {formatBytes(history.originalBytes)}
          <ArrowRight size={14} aria-label="→" />
          <strong>
            {imageFormats[meta.mime]} {formatBytes(meta.bytes)}
          </strong>
          {history.originalBytes > meta.bytes && (
            <small>{savings(history.originalBytes, meta.bytes)}</small>
          )}
        </div>
      </td>
    </tr>
  );
});

const ImageRow = memo(function ImageRow({
  row,
  selected,
  open,
  choose,
  saving,
}: {
  row: CompressionRow;
  selected?: number;
  open: (id: string) => void;
  choose: (id: string, i?: number) => void;
  saving: boolean;
}) {
  const { t } = useLanguage();
  const { meta, options, pending } = row;
  const thumb = useBlobUrl(row.thumbnail);
  const original = selected === undefined || (!pending && !options[selected]);
  const picked =
    selected !== undefined && options[selected] ? presets[selected] : undefined;
  return (
    <tr>
      <th scope="row">
        <div className="batch-source">
          <button
            type="button"
            className="batch-thumbnail"
            aria-label={t("预览大图 {0}", meta.name)}
            title={meta.name}
            disabled={saving || !thumb}
            onClick={() => open(meta.id)}
          >
            {thumb ? (
              <img src={thumb} alt="" draggable={false} />
            ) : (
              <Skeleton width={54} height={40} />
            )}
          </button>
          <button
            type="button"
            className="batch-original"
            aria-label={t("保留原图")}
            disabled={saving}
            aria-pressed={original}
            onClick={() => choose(meta.id)}
          >
            {formatBytes(meta.bytes)}
            <span>{imageFormats[heifMime(meta) ?? meta.mime]}</span>
            {picked && (
              <small className="batch-selected-format">
                → {picked.format} {t(qualityLabel[picked.quality])}
              </small>
            )}
          </button>
        </div>
      </th>
      {presets.map(({ format, quality }, i) => {
        const option = options[i];
        return (
          <td key={i}>
            <button
              type="button"
              data-preset={i}
              aria-pressed={!original && selected === i}
              disabled={saving || !option}
              title={format + " · " + t(qualityLabel[quality])}
              onClick={() => choose(meta.id, i)}
            >
              {option ? (
                <>
                  {formatBytes(option.blob.size)}
                  <b>{savings(meta.bytes, option.blob.size)}</b>
                </>
              ) : pending ? (
                <Skeleton width={52} height={10} />
              ) : (
                "—"
              )}
            </button>
          </td>
        );
      })}
    </tr>
  );
});
