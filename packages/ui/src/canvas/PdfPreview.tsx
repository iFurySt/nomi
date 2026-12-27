import { PreviewSkeleton } from "./PreviewSkeleton";
import { useLanguage } from "../i18n/language";
import { useEffect, useRef, useState } from "react";
import { PageStream } from "./PageStream";
import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
  type PDFDocumentLoadingTask,
  type RenderTask,
  type PDFPageProxy,
} from "pdfjs-dist";

GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs/pdf.worker.min.mjs",
  document.baseURI,
).href;
const resources = new URL("pdfjs/", document.baseURI).href;

function PdfPage({
  pdf,
  index,
  name,
  onError,
  onReady,
}: {
  pdf: PDFDocumentProxy;
  index: number;
  name: string;
  onError: () => void;
  onReady: () => void;
}) {
  const { t } = useLanguage();
  const canvas = useRef<HTMLCanvasElement>(null);
  const callbacks = useRef({ onReady, onError });
  callbacks.current = { onReady, onError };
  useEffect(() => {
    const target = canvas.current!;
    const slot = target.parentElement!;
    let disposed = false,
      render: RenderTask | undefined,
      page: PDFPageProxy | undefined;
    let width = 0;
    function paint() {
      if (disposed || !page || width === slot.clientWidth || !slot.clientWidth)
        return;
      width = slot.clientWidth;
      render?.cancel();
      const base = page.getViewport({ scale: 1 });
      const scale = width / base.width;
      const ratio = Math.min(
        devicePixelRatio || 1,
        2,
        8192 / width,
        8192 / (scale * base.height),
        Math.sqrt(8000000 / (scale * width * base.height)),
      );
      const viewport = page.getViewport({ scale });
      slot.style.setProperty("--page-ratio", base.width + " / " + base.height);
      target.width = Math.ceil(viewport.width * ratio);
      target.height = Math.ceil(viewport.height * ratio);
      target.style.width = width + "px";
      target.removeAttribute("data-rendered");
      const task = page.render({
        canvas: target,
        viewport,
        transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
        annotationMode: 0,
      });
      render = task;
      void task.promise
        .then(() => {
          if (disposed || render !== task) return;
          target.dataset.rendered = "true";
          callbacks.current.onReady();
        })
        .catch(() => {
          if (!disposed && render === task) callbacks.current.onError();
        });
    }
    const resize = new ResizeObserver(paint);
    void pdf
      .getPage(index + 1)
      .then((item) => {
        if (disposed) return;
        page = item;
        paint();
        resize.observe(slot);
      })
      .catch(() => {
        if (!disposed) callbacks.current.onError();
      });
    return () => {
      disposed = true;
      resize.disconnect();
      render?.cancel();
      page?.cleanup();
      target.width = target.height = 0;
    };
  }, [pdf, index]);
  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={t("{0} · 第 {1} 页", name, index + 1)}
    />
  );
}

export default function PdfPreview({
  blob,
  name,
  onError,
}: {
  blob: Blob;
  name: string;
  onError: () => void;
}) {
  const [doc, setDoc] = useState<{ pdf: PDFDocumentProxy; ratio: number }>();
  const [busy, setBusy] = useState(true);
  const failure = useRef(onError);
  failure.current = onError;
  useEffect(() => {
    let stopped = false;
    let task: PDFDocumentLoadingTask | undefined;
    async function load() {
      const data = new Uint8Array(await blob.arrayBuffer());
      if (stopped) return;
      task = getDocument({
        data,
        cMapUrl: resources + "cmaps/",
        cMapPacked: true,
        standardFontDataUrl: resources + "standard_fonts/",
        useSystemFonts: true,
        useWasm: false,
        useWorkerFetch: false,
      });
      const pdf = await task.promise;
      if (stopped) return;
      const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
      if (!stopped) setDoc({ pdf, ratio: first.width / first.height });
    }
    void load().catch(() => {
      if (!stopped) failure.current();
    });
    return () => {
      stopped = true;
      void task?.destroy();
    };
  }, [blob]);
  if (!doc) return <PreviewSkeleton />;
  return (
    <PageStream
      className="asset-pdf"
      count={doc.pdf.numPages}
      ratio={doc.ratio}
      busy={busy}
      renderPage={(index) => (
        <PdfPage
          index={index}
          pdf={doc.pdf}
          name={name}
          onError={onError}
          onReady={() => setBusy(false)}
        />
      )}
    />
  );
}
