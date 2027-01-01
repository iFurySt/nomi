import {
  MessageChannel,
  type MessagePort,
  type TransferListItem,
} from "node:worker_threads";
import type {
  SyncAction,
  CloudSyncStatus,
} from "../../../packages/core/src/sync/settings";
import type { CanvasDocument } from "../../../packages/core/src/canvas/index";
import type { MarkdownChange } from "../../../packages/core/src/document-storage";

// Private worker protocol. The renderer only has access to the validated SyncAction handler.
export type SyncRequest =
  | {
      type: "open";
      version: string;
      folder: string;
      name: string;
      deviceName: string;
    }
  | {
      type: "wechat";
      request: import("../../../packages/host/src/publishing/wechat").WechatRequest;
    }
  | { type: "action"; method: SyncAction; params?: unknown }
  | { type: "activity" | "wake" | "stop" | "dispose" }
  | { type: "online" | "focus"; value: boolean };
export type SyncMenu = Pick<CloudSyncStatus, "account" | "phase">;
export type SyncService =
  | { type: "encrypt"; text: string }
  | { type: "decrypt"; bytes: Uint8Array }
  | { type: "readReady" | "flush" }
  | { type: "open"; url: string }
  | { type: "ready"; revision: number }
  | {
      type: "apply";
      params: { before: CanvasDocument } & (
        { markdown: MarkdownChange[] } | { document: CanvasDocument }
      );
    }
  | { type: "request"; url: string; init: RequestInit };

export type ServiceCall = { service: SyncService; port: MessagePort };
export type NetworkReply = {
  status: number;
  headers: [string, string][];
  body: Response["body"];
};

// A one-shot reply port keeps reentrant operations (e.g. flush -> save) independent.
export function callMain<T>(
  send: (call: ServiceCall, transfer: TransferListItem[]) => void,
  service: SyncService,
  transfer: TransferListItem[] = [],
) {
  return new Promise<T>((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    port1.once("message", (reply) => {
      port1.close();
      if ("error" in reply) reject(Error(reply.error));
      else resolve(reply.value);
    });
    port1.once("close", () => reject(Error("Desktop service closed")));
    try {
      send({ service, port: port2 }, [port2, ...transfer]);
    } catch (e) {
      port1.close();
      port2.close();
      reject(e);
    }
  });
}
