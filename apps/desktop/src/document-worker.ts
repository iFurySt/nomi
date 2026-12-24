import { parentPort, workerData } from "node:worker_threads";
import { DocumentStore } from "../../../packages/host/src/document-store";
import { traceDesktop } from "../../../packages/host/src/desktop-diagnostics";
import type {
  CanvasBlock,
  CanvasDocument,
} from "../../../packages/core/src/canvas/document";
import type { DesktopDocuments, DocumentReply } from "./document-client";

const reply = (message: DocumentReply, transfer: ArrayBuffer[] = []) =>
  parentPort!.postMessage(message, transfer);
const store = new DocumentStore(workerData.config, workerData.directory, {
  trace: (stage, run) =>
    traceDesktop((event, ms) => reply({ event, ms }), stage, run),
});
let token: symbol | undefined,
  generation = 0,
  lastText: CanvasDocument | undefined;
parentPort!.on(
  "message",
  async ({
    id,
    method,
    args,
  }: {
    id: number;
    method: keyof DesktopDocuments;
    args: unknown[];
  }) => {
    try {
      const value = await Reflect.apply(store[method], store, args);
      if (method === "verifiedToken") {
        // Symbols cannot cross worker ports. Keep the identity local and expose
        // only a monotonic generation, never a durable revision.
        if (value !== token) {
          token = value;
          generation++;
        }
        reply({ id, value: token ? generation : undefined });
        return;
      }
      if (method === "saveMarkdown") {
        const previous = lastText;
        lastText = value as CanvasDocument;
        // The store creates fresh note arrays when rebuilding a checkpoint or
        // renaming a package. Only MarkdownEdits.apply shares the old array.
        if (previous && previous.notes === lastText.notes) {
          const blocks: [number, CanvasBlock][] = [];
          lastText.blocks.forEach((block, index) => {
            if (block !== previous.blocks[index]) blocks.push([index, block]);
          });
          reply({ id, revision: lastText.revision, blocks });
          return;
        }
      }
      // readOriginal owns an exact-size array and never retains the image.
      reply(
        { id, value },
        method === "asset" && value?.bytes ? [value.bytes.buffer] : [],
      );
    } catch (error) {
      reply({
        id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  },
);
