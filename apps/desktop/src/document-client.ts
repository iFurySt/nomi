import { Worker } from "node:worker_threads";
import { join } from "node:path";
import type { DesktopDiagnostics } from "../../../packages/host/src/desktop-diagnostics";
import type { DocumentStore } from "../../../packages/host/src/document-store";
import type {
  CanvasBlock,
  CanvasDocument,
} from "../../../packages/core/src/canvas/document";

export type DesktopDocuments = Omit<
  DocumentStore,
  "defaultPath" | "verifiedToken"
> & {
  verifiedToken(
    profile: string,
    documentId: string,
  ): Promise<number | undefined>;
};

export type DocumentReply =
  | { event: Parameters<DesktopDiagnostics["record"]>[0]; ms?: number }
  | { id: number; error: string }
  | { id: number; value: unknown }
  | { id: number; revision: number; blocks: [number, CanvasBlock][] };

// One store per application. Only these host calls cross the thread boundary;
// renderer permissions and file dialogs remain in document-ipc.
export function createDesktopDocuments(
  config: string,
  directory: string,
  diagnostics?: DesktopDiagnostics,
): DesktopDocuments {
  const worker = new Worker(join(__dirname, "documents.cjs"), {
    workerData: { config, directory },
  });
  let serial = 0,
    failure: Error | undefined,
    lastText: CanvasDocument | undefined;
  const waiting = new Map<
    number,
    {
      resolve: (value: any) => void;
      reject: (reason: Error) => void;
      method: string;
    }
  >();
  const stop = (error: Error) => {
    failure ??= error;
    for (const request of waiting.values()) request.reject(failure);
    waiting.clear();
  };
  worker.on("error", stop);
  worker.on("exit", () => stop(Error("文稿存储服务已停止。")));
  worker.on("message", (reply: DocumentReply) => {
    if ("event" in reply) {
      diagnostics?.record(reply.event, reply.ms);
      return;
    }
    const request = waiting.get(reply.id);
    if (!request) return;
    waiting.delete(reply.id);
    if ("error" in reply) return request.reject(Error(reply.error));
    if ("blocks" in reply) {
      // Consecutive commits from one Markdown checkpoint share everything
      // except the revision and the changed blocks. Replies arrive in order.
      if (!lastText)
        return request.reject(Error("文稿保存状态已变化，请重新读取。"));
      const blocks = lastText.blocks.slice();
      for (const [index, block] of reply.blocks) blocks[index] = block;
      lastText = { ...lastText, revision: reply.revision, blocks };
      request.resolve(lastText);
    } else {
      if (request.method === "saveMarkdown")
        lastText = reply.value as CanvasDocument;
      request.resolve(reply.value);
    }
  });
  const call =
    <K extends keyof DesktopDocuments>(method: K) =>
    (...args: Parameters<DesktopDocuments[K]>) =>
      new Promise<Awaited<ReturnType<DesktopDocuments[K]>>>(
        (resolve, reject) => {
          if (failure) return reject(failure);
          const id = ++serial;
          waiting.set(id, { resolve, reject, method });
          try {
            worker.postMessage({ id, method, args });
          } catch (error) {
            waiting.delete(id);
            reject(error);
          }
        },
      );
  let disposal: Promise<void> | undefined;
  return {
    status: call("status"),
    openDocument: call("openDocument"),
    load: call("load"),
    save: call("save"),
    saveMarkdown: call("saveMarkdown"),
    backup: call("backup"),
    verifiedToken: call("verifiedToken"),
    asset: call("asset"),
    syncOriginal: call("syncOriginal"),
    purgeTrash: call("purgeTrash"),
    trash: call("trash"),
    relocate: call("relocate"),
    notePath: call("notePath"),
    locatePackage: call("locatePackage"),
    importPackage: call("importPackage"),
    dispose: () =>
      (disposal ??= call("dispose")().finally(() => worker.terminate())),
  };
}
