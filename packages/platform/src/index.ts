import type {
  ShortcutBindings,
  ShortcutState,
  TranslationCopy,
  TranslationEvent,
  TranslationOptions,
  TranslationSelection,
} from "@nomi/core";
export interface RuntimeInfo {
  kind: "web" | "desktop";
  version: string;
  platform: string;
}

declare global {
  interface Window {
    nomiPreview?: {
      heic?: (bytes: ArrayBuffer, mode?: "compress") => Promise<Uint8Array | null>;
      listArchive: (bytes: ArrayBuffer) => Promise<string[]>;
      prepareYoutube?: (url: string) => Promise<void>;
      load: (
        url: string,
      ) => Promise<{ bytes: Uint8Array; mime: string; url: string }>;
      embed: (url: string) => Promise<boolean | { partition: string; src: string }>;
    };
  }
}

declare global {
  interface Window {
    nomiTranslation?: {
      selection(): Promise<TranslationSelection>;
      translate(id: number, text: string, options: TranslationOptions): void;
      cancel(): void;
      onResult(
        receive: (id: number, event: TranslationEvent) => void,
      ): () => void;
      copy(value: TranslationCopy): Promise<boolean>;
      detect(text: string): Promise<string | null>;
      pin(value: boolean): void;
      settings(page: "translate" | "chatgpt"): void;
      close(): void;
      resize(height: number): void;
    };
    nomiDesktop?: {
      shortcuts?(
        next?: ShortcutBindings,
      ): Promise<ShortcutState | "unavailable">;
      recordShortcut?(active: boolean): void;
      onShortcutsChanged?(callback: () => void): () => void;
      readonly platform?: string;
      readonly supportsTranslation?: boolean;
      searchWords?(query: string): Promise<string[]>;
      getSystemLocale?(): Promise<string>;
      setMenuLanguage?(language: "en" | "zh-Hans"): void;
      onAutomationRequest?(
        callback: (request: {
          id: string;
          method: string;
          params: any;
        }) => void,
      ): () => void;
      replyAutomation?(result: {
        id: string;
        ok: boolean;
        value?: unknown;
        error?: string;
      }): void;
      requestAutomationSettings?(
        method: "status" | "enabled" | "readOnly" | "copyConfig",
        value?: boolean,
      ): Promise<{
        enabled: boolean;
        readOnly: boolean;
        cli?: { command: string; problem?: "conflict" | "unavailable" };
      }>;
      exportReading?(
        request: import("@nomi/core").ReadingRequest,
      ): Promise<import("@nomi/core").ReadingReply>;
      publishArticle?(
        request: import("@nomi/core").PublishRequest,
      ): Promise<import("@nomi/core").PublishReply>;
      requestSync?(
        method: import("../../core/src/sync/settings").SyncAction,
        params?: unknown,
      ): Promise<import("../../core/src/sync/settings").CloudSyncReply>;
      notifySyncActivity?(): void;
      requestUpdates?(
        method: import("@nomi/core").UpdateAction,
        value?: boolean,
      ): Promise<import("@nomi/core").UpdateStatus>;
      getRuntimeInfo(): Promise<RuntimeInfo>;
      requestDocuments?(
        method: import("@nomi/core").DocumentStorageMethod,
        params?: unknown,
      ): Promise<import("@nomi/core").ChatGPTResult<unknown>>;
      requestChatGPT?(
        method: import("@nomi/core").ChatGPTMethod,
        params?: unknown,
      ): Promise<import("@nomi/core").ChatGPTResult<unknown>>;
      onChatGPTDelta(
        callback: (event: import("@nomi/core").ChatGPTDelta) => void,
      ): () => void;
    };
  }
}

export async function getRuntimeInfo(): Promise<RuntimeInfo> {
  return (
    window.nomiDesktop?.getRuntimeInfo() ?? {
      kind: "web",
      version: "0.1.0",
      platform: "browser",
    }
  );
}
export * from "./storage";
export * from "./chatgpt";
export * from "./learning";
export * from "./canvas";
export * from "./document-directory";
