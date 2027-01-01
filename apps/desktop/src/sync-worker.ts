import { parentPort, type TransferListItem } from "node:worker_threads";
import { transferableAbortSignal } from "node:util";
import { CloudSyncHost } from "../../../packages/host/src/cloud-sync";
import type { DocumentStore } from "../../../packages/host/src/document-store";
import type { DesktopDiagnostics } from "../../../packages/host/src/desktop-diagnostics";
import type { SyncAction } from "../../../packages/core/src/sync/settings";
import {
  callMain,
  type SyncRequest,
  type NetworkReply,
  type SyncService,
} from "./sync-bridge";

const main = <T>(service: SyncService, transfer: TransferListItem[] = []) =>
  callMain<T>(
    (message, list) => parentPort!.postMessage(message, list),
    service,
    transfer,
  );

// Keep the partition, proxy settings and keychain in Electron. Transfer raw
// bytes and a backpressured stream. JSON and size checks stay in this worker.
async function request(url: string, options: RequestInit) {
  const signal = options.signal && transferableAbortSignal(options.signal);
  const body =
    typeof options.body === "string"
      ? new TextEncoder().encode(options.body)
      : options.body;
  const transfer: TransferListItem[] = [];
  if (signal) transfer.push(signal);
  if (body instanceof Uint8Array) transfer.push(body.buffer as ArrayBuffer);
  const reply = await main<NetworkReply>(
    { type: "request", url, init: { ...options, signal, body } },
    transfer,
  );
  return new Response(reply.body, {
    status: reply.status,
    headers: reply.headers,
  });
}

export async function openSync(
  store: DocumentStore,
  config: Extract<SyncRequest, { type: "open" }>,
  diagnostics: Pick<DesktopDiagnostics, "record">,
) {
  const ready = main<void>({ type: "readReady" });
  const read = async () => {
    await ready;
    const doc = await store.load(
      "local-device",
      "document.home",
      undefined,
      true,
    );
    if (!doc) throw Error("文稿尚未准备好。");
    return doc;
  };
  const host = await CloudSyncHost.open({
    folder: config.folder,
    version: config.version,
    deviceName: config.deviceName,
    diagnostics,
    request,
    codec: {
      encrypt: async (text) =>
        Buffer.from(await main<Uint8Array>({ type: "encrypt", text })),
      decrypt: (bytes) => main<string>({ type: "decrypt", bytes }),
    },
    library: async () => (await store.status()).path,
    prepareConnection: () => main<void>({ type: "flush" }),
    backup: async () => {
      const doc = await read();
      await store.backup({
        profile: "local-device",
        documentId: doc.id,
        document: doc,
        assets: [],
        baseRevision: doc.revision,
      });
    },
    local: {
      read,
      verifiedToken: () => store.verifiedToken("local-device", "document.home"),
      original: (library, asset, incoming) =>
        store.syncOriginal(library, asset, incoming),
      apply: async (before, document, markdown) => {
        // A pull may finish long after it started. Don't send a library to
        // a busy renderer just to have it reject the update.
        await main<void>({ type: "ready", revision: before.revision });
        await main<void>({
          type: "apply",
          params: markdown ? { before, markdown } : { before, document },
        });
      },
    },
  });
  const development =
    config.name === "Nomi(Dev)" || config.name.startsWith("Nomi(Dev) ");
  host.start();
  return {
    saved: host.saved.bind(host),
    dispose: () => host.dispose(),
    async dispatch(input: Exclude<SyncRequest, { type: "open" }>) {
      switch (input.type) {
        case "wechat": {
          const value = await host.wechat(input.request);
          const { account, phase } = host.status;
          return { value, menu: { account, phase } };
        }
        case "action": {
          const value = await action(
            host,
            input.method,
            input.params,
            development,
          );
          const { account, phase } = host.status;
          return { value, menu: { account, phase } };
        }
        case "focus":
        case "online":
          return host[input.type](input.value);
        default:
          return host[input.type]();
      }
    },
  };
}

async function action(
  host: CloudSyncHost,
  method: SyncAction,
  params: unknown,
  development: boolean,
) {
  const p = params as Record<string, any> | undefined;
  if (
    method === "shareStatus" ||
    method === "shareCreate" ||
    method === "shareRevoke"
  ) {
    if (
      typeof p?.noteId !== "string" ||
      !/^[a-zA-Z][a-zA-Z0-9_.-]{0,95}$/.test(p.noteId)
    )
      throw Error("Invalid note");
    return host.noteShare(method, p.noteId, p.sessionId, p.space, p.revision);
  }
  if (method === "diagnostics") return host.previewDiagnostics(p?.action);
  if (method === "sendDiagnostics") return host.sendDiagnostics(p?.token);
  if (method === "status") return host.status;
  if (method === "cancelSignIn") return host.cancelSignIn();
  if (method === "signIn") {
    await host.signIn((url) => main<void>({ type: "open", url }), development);
    return host.status;
  }
  if (method === "configure") return host.configure(p?.server);
  if (method === "login") return host.login(p?.server, p?.email, p?.password);
  if (method === "deleteAccount") {
    if (p?.confirm !== "DELETE" || typeof p.sessionId !== "string")
      throw Error("Confirm account deletion first.");
    return host.deleteAccount(p.sessionId);
  }
  if (method === "logout") return host.logout();
  if (method === "spaces") return host.spaces();
  if (method === "bind")
    return host.bind(p?.mode, p?.space, p?.confirmed === true);
  if (method === "enabled") {
    if (typeof p?.enabled !== "boolean") throw Error("Invalid sync setting");
    return host.enabled(p.enabled);
  }
  if (method === "sync") {
    await host.tick(true);
    return host.status;
  }
  if (method === "noteReview" && typeof p?.key === "string")
    return host.noteReview(p.key);
  if (method === "conflict") return host.conflict();
  if (method === "undoReview" && typeof p?.id === "string")
    return host.undoReview(p.id);
  if (method === "resolve") {
    if (p?.target !== undefined) {
      if (
        !p.target ||
        typeof p.target.key !== "string" ||
        !["local", "remote", "both"].includes(p.target.side)
      )
        throw Error("冲突选择无效。");
      return host.resolve({}, undefined, p.reviewId, p.target);
    }
    if (
      !p?.choices ||
      typeof p.choices !== "object" ||
      Array.isArray(p.choices) ||
      Object.values(p.choices).some((v) => v !== "local" && v !== "remote") ||
      (p.structural && p.structural !== "local" && p.structural !== "remote")
    )
      throw Error("冲突选择无效。");
    return host.resolve(p.choices, p.structural, p.reviewId);
  }
  if (method === "sessions") return host.sessions();
  if (method === "revoke") {
    if (typeof p?.id !== "string" || p.id.length > 100)
      throw Error("设备无效。");
    return host.revoke(p.id);
  }
  if (method === "noteHistory") {
    if (
      typeof p?.id !== "string" ||
      !/^[a-zA-Z][\w.-]{0,95}$/.test(p.id) ||
      !Number.isSafeInteger(p.offset) ||
      p.offset < 0 ||
      (p.offset > 0 && (!Number.isSafeInteger(p.cursor) || p.cursor < 0))
    )
      throw Error("Invalid note history request");
    return host.noteHistory(p.id, p.offset, p.cursor);
  }
  if (method === "historyItems") return host.historyItems();
  if (method === "history" || method === "restore") {
    if (typeof p?.id !== "string" || !/^[a-zA-Z][\w.-]{0,95}$/.test(p.id))
      throw Error("内容块无效。");
    if (method === "history") {
      if (
        p.before !== undefined &&
        (!Number.isSafeInteger(p.before) || p.before < 0)
      )
        throw Error("历史位置无效。");
      return host.history(p.id, p.before);
    }
    if (
      !Number.isSafeInteger(p.version) ||
      p.version < 1 ||
      !Number.isSafeInteger(p.expectedVersion) ||
      p.expectedVersion < 0 ||
      (p.noteId !== undefined && typeof p.noteId !== "string")
    )
      throw Error("恢复版本无效。");
    return host.restore(p.id, p.version, p.expectedVersion, p.noteId);
  }
  throw Error("Unknown sync action");
}
