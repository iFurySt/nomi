import { BrowserWindow, WebContentsView, dialog, ipcMain } from "electron";
import { z } from "zod";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import {
  readingFormats,
  readingContent,
  readingPlan,
  isHeifMime,
  rasterMime,
  type ReadingReply,
  type CanvasAsset,
  type CanvasDocument,
  type ReadingOptions,
} from "../../../packages/core/src/canvas/index";
import { atomicFile } from "../../../packages/host/src/document-files";
import { faces, inline } from "../../../packages/host/src/reading/book";
import {
  exportReading,
  type ReadingIO,
} from "../../../packages/host/src/reading/export";
import { heicPreview } from "./heic-preview";
import type { DesktopDocuments } from "./document-client";

// No preload, active workspace session, or native window for print and image conversion.
async function isolated<T>(run: (page: Electron.WebContents) => Promise<T>) {
  const view = new WebContentsView({
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      partition: "reading-export",
      backgroundThrottling: false,
    },
  });
  const page = view.webContents;
  page.setWindowOpenHandler(() => ({ action: "deny" }));
  page.on("will-navigate", (e) => e.preventDefault());
  let timer: NodeJS.Timeout | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(Error("Reading export timed out.")),
        90000,
      );
    });
    return await Promise.race([run(page), timeout]);
  } finally {
    clearTimeout(timer);
    if (!page.isDestroyed()) page.close();
  }
}

async function print(html: string) {
  const folder = await mkdtemp(join(tmpdir(), "nomi-print-"));
  try {
    const path = join(folder, "article.html");
    await writeFile(path, html, { mode: 0o600 });
    return await isolated(async (page) => {
      await page.loadFile(path);
      await page.executeJavaScript(
        `(async()=>{if([...document.images].some(i=>!i.complete||!i.naturalWidth)) throw Error("Invalid image."); await document.fonts.ready; if([...document.fonts].some(f=>f.status==='error'))throw Error("Font unavailable")})()`,
      );
      return page.printToPDF({
        pageSize: "A4",
        printBackground: true,
        generateTaggedPDF: true,
        generateDocumentOutline: true,
        margins: { top: 0.75, bottom: 0.75, left: 0.82, right: 0.82 },
      });
    });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

const convert: ReadingIO["convert"] = async (input, crop, svg) => {
  const bytes = isHeifMime(rasterMime(input))
    ? await heicPreview(Uint8Array.from(input).buffer, true)
    : input;
  if (!bytes) throw Error("Invalid image.");
  const url = inline(svg ? "image/svg+xml" : rasterMime(bytes)!, bytes);
  return isolated(async (page) => {
    await page.loadURL(
      "data:text/html," +
        encodeURIComponent(
          `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:">`,
        ),
    );
    // Pass only an image data URL and numeric insets to a fixed decoder.
    const result = await page.executeJavaScript(`(async()=>{
    const i=new Image();
    await new Promise((ok,fail)=>{i.onload=ok;i.onerror=()=>fail(Error("Invalid image."));i.src=${JSON.stringify(url)};});
    const c=document.createElement('canvas'),w=i.naturalWidth,h=i.naturalHeight;
    if(!w||!h)throw Error("Invalid image.");
    const {left=0,top=0,right=0,bottom=0}=${JSON.stringify(crop ?? {})};
    const x=Math.round(left*w),y=Math.round(top*h);
    c.width=Math.max(1,Math.round((1-right)*w)-x);c.height=Math.max(1,Math.round((1-bottom)*h)-y);
    if(c.width*c.height>64000000)throw Error("Invalid image.");
    c.getContext("2d").drawImage(i,-x,-y);
    return c.toDataURL('image/png');
  })()`);
    if (!result.startsWith("data:image/png;base64,"))
      throw Error("Invalid image.");
    return Buffer.from(result.slice("data:image/png;base64,".length), "base64");
  });
};

async function fonts() {
  const root = join(__dirname, "brand", "spectral");
  const files: Record<string, Uint8Array> = {};
  for (const face of faces) {
    const name = "Spectral-" + face + ".ttf";
    files[name] = await readFile(join(root, name));
  }
  return { files, license: await readFile(join(root, "OFL.txt"), "utf8") };
}

export function readingFile(
  doc: CanvasDocument,
  noteId: string,
  options: ReadingOptions,
  asset: (meta: CanvasAsset) => Promise<Uint8Array>,
) {
  return exportReading(doc, noteId, options, { asset, print, convert, fonts });
}

const request = z
  .object({
    profile: z.string().min(1).max(256),
    documentId: z.string().min(1).max(256),
    noteId: z.string().min(1).max(256),
    revision: z.number().int().nonnegative(),
    format: z.enum(readingFormats),
    includeOriginals: z.boolean(),
  })
  .strict();
const failed = "Could not export this note. Try again.";
export function registerReadingExport(
  store: DesktopDocuments,
  expected: string,
  flush: (owner: BrowserWindow) => Promise<boolean>,
) {
  ipcMain.handle(
    "nomi:export-reading",
    async (event, input: unknown): Promise<ReadingReply> => {
      const owner = BrowserWindow.fromWebContents(event.sender);
      const url = event.senderFrame?.url.split("#")[0];
      const parsed = request.safeParse(input);
      if (
        !owner ||
        !parsed.success ||
        event.senderFrame !== event.sender.mainFrame ||
        (url !== expected &&
          !(expected.startsWith("http:") && url === expected + "/"))
      )
        return { ok: false, issue: failed };
      const req = parsed.data;
      try {
        if (!(await flush(owner)))
          return { ok: false, issue: "Save the note before exporting." };
        const library = (await store.status()).path;
        const doc = await store.load(
          req.profile,
          req.documentId,
          undefined,
          true,
        );
        if (
          !doc ||
          doc.revision !== req.revision ||
          library !== (await store.status()).path
        )
          return {
            ok: false,
            issue: "The note changed. Reopen Export and try again.",
          };
        const plan = readingPlan(readingContent(doc, req.noteId), req);
        const ext = plan.zip ? "zip" : req.format;
        const result = await dialog.showSaveDialog(owner, {
          defaultPath: plan.name,
          filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
        });
        if (result.canceled || !result.filePath)
          return { ok: true, canceled: true };
        const target = result.filePath;
        const root = await realpath(library);
        const dir = await realpath(dirname(target));
        if (dir === root || dir.startsWith(root + sep))
          return {
            ok: false,
            issue: "Choose a location outside your Nomi library.",
          };
        const file = await readingFile(doc, req.noteId, req, async (meta) => {
          const data = await store.asset(
            req.profile,
            req.documentId,
            meta.id,
            meta.sha256,
          );
          if (!data) throw Error("Attachment verification failed.");
          return data.bytes;
        });
        if (library !== (await store.status()).path)
          return { ok: false, issue: failed };
        await atomicFile(target, file.bytes);
        return { ok: true };
      } catch (e) {
        const message = e instanceof Error ? e.message : "";
        return {
          ok: false,
          issue: ["Attachment verification failed.", "Invalid image."].includes(
            message,
          )
            ? message
            : failed,
        };
      }
    },
  );
}
