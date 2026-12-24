import { parentPort, workerData } from "node:worker_threads";
import { DocumentStore } from "../../../packages/host/src/document-store";
import {
  traceDesktop,
  type DesktopDiagnostics,
} from "../../../packages/host/src/desktop-diagnostics";
import type { CanvasDocument } from "../../../packages/core/src/canvas/document";
import type { DesktopDocuments, DocumentReply } from "./document-client";
import type { SyncRequest } from "./sync-bridge";
import { openSync } from "./sync-worker";

const reply = (message: DocumentReply, transfer: ArrayBuffer[] = []) =>
  parentPort!.postMessage(message, transfer);
const record: DesktopDiagnostics["record"] = (event, ms) =>
  reply({ event, ms });
const store = new DocumentStore(workerData.config, workerData.directory, {
  trace: (stage, run) => traceDesktop(record, stage, run),
});
let sync: Awaited<ReturnType<typeof openSync>> | undefined;
const observed = new Map<string, number>();
function observe(key: string, doc: CanvasDocument) {
  if (observed.get(key) === doc.revision) return;
  observed.set(key, doc.revision);
  sync?.saved(doc);
}

async function dispatch(
  method: Exclude<keyof DesktopDocuments, "handleServices">,
  args: unknown[],
) {
  if (method === "sync") {
    const input = args[0] as SyncRequest;
    if (input.type === "open") {
      sync = await openSync(store, input, { record });
      return;
    }
    return sync?.dispatch(input);
  }
  if (method === "dispose") {
    await Promise.all([sync?.dispose(), store.dispose()]);
    return;
  }
  if (method === "load") {
    const [profile, id, known, reuse] = args as Parameters<
      DocumentStore["load"]
    >;
    const key = JSON.stringify([profile, id]);
    // A checkpoint is for first paint only. Observe the first verified read
    // even if its revision matches, without copying it back to Electron.
    const verify = known !== undefined && !observed.has(key);
    const doc = await store.load(
      profile,
      id,
      verify ? undefined : known,
      verify || reuse,
    );
    if (doc) observe(key, doc);
    return doc?.revision === known ? undefined : doc;
  }
  if (method === "saveMarkdown") {
    const [input] = args as Parameters<DocumentStore["saveMarkdown"]>;
    const doc = await store.saveMarkdown(input);
    observe(JSON.stringify([input.profile, input.documentId]), doc);
    return { revision: doc.revision };
  }
  if (method === "save") {
    const [input] = args as Parameters<DocumentStore["save"]>;
    await store.save(input);
    observe(JSON.stringify([input.profile, input.documentId]), input.document);
    return;
  }
  return Reflect.apply(store[method], store, args);
}
parentPort!.on(
  "message",
  async ({
    id,
    method,
    args,
  }: {
    id: number;
    method: Parameters<typeof dispatch>[0];
    args: unknown[];
  }) => {
    try {
      const value = await dispatch(method, args);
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
