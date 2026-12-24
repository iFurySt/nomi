import { Worker } from "node:worker_threads";
import { join } from "node:path";
import type { DesktopDiagnostics } from "../../../packages/host/src/desktop-diagnostics";
import type { DocumentStore } from "../../../packages/host/src/document-store";
import type { ServiceCall, SyncMenu, SyncRequest } from "./sync-bridge";

export type DesktopDocuments = Omit<
  DocumentStore,
  "defaultPath" | "verifiedToken" | "syncOriginal" | "saveMarkdown"
> & {
  saveMarkdown(
    ...args: Parameters<DocumentStore["saveMarkdown"]>
  ): Promise<{ revision: number }>;
  sync(
    input: SyncRequest,
  ): Promise<{ value: unknown; menu: SyncMenu } | undefined>;
  handleServices(listener: (call: ServiceCall) => void): void;
};

export type DocumentReply =
  | ServiceCall
  | { event: Parameters<DesktopDiagnostics["record"]>[0]; ms?: number }
  | { id: number; error: string }
  | { id: number; value: unknown };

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
    failure: Error | undefined;
  let services: ((call: ServiceCall) => void) | undefined;
  const waiting = new Map<
    number,
    {
      resolve: (value: any) => void;
      reject: (reason: Error) => void;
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
    if ("service" in reply) {
      if (services) services(reply);
      else reply.port.close();
      return;
    }
    if ("event" in reply) {
      diagnostics?.record(reply.event, reply.ms);
      return;
    }
    const request = waiting.get(reply.id);
    if (!request) return;
    waiting.delete(reply.id);
    if ("error" in reply) return request.reject(Error(reply.error));
    request.resolve(reply.value);
  });
  const call =
    <K extends keyof DesktopDocuments>(method: K) =>
    (...args: Parameters<DesktopDocuments[K]>) =>
      new Promise<Awaited<ReturnType<DesktopDocuments[K]>>>(
        (resolve, reject) => {
          if (failure) return reject(failure);
          const id = ++serial;
          waiting.set(id, { resolve, reject });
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
    handleServices: (listener) => {
      services = listener;
    },
    sync: call("sync"),
    asset: call("asset"),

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
