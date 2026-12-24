import { nativeText } from "./app-language";
import { BrowserWindow, dialog, ipcMain, shell } from "electron";
import type { DesktopDocuments } from "./document-client";
import {
  documentStorageMethods,
  type DocumentStorageMethod,
  type DocumentMarkdownSave,
  type DocumentTitleSave,
  type DocumentStorageSave,
} from "../../../packages/core/src/document-storage";

export function registerDocumentStorage(
  documents: DesktopDocuments,
  expected: string,
  flushWindowDocuments: (window: BrowserWindow) => Promise<boolean>,
  saved?: (document: DocumentStorageSave["document"]) => void,
) {
  // Let the first foreground read enter the store before the sync sweep.
  // A window that never mounts must not prevent sync indefinitely.
  let release!: () => void;
  const firstRead = new Promise<void>((resolve) => {
    const timeout = setTimeout(resolve, 3000);
    release = () => {
      clearTimeout(timeout);
      resolve();
    };
  });
  let choosingDirectory = false;
  const observedRevisions = new Map<string, number>();
  ipcMain.handle(
    "nomi:documents",
    async (event, method: DocumentStorageMethod, params?: unknown) => {
      const frame = event.senderFrame;
      const url = frame?.url.split("#")[0];
      if (
        frame !== event.sender.mainFrame ||
        (url !== expected &&
          !(expected.startsWith("http:") && url === expected + "/")) ||
        !documentStorageMethods.includes(method)
      )
        return { ok: false, error: "Document access denied." };
      try {
        let value: unknown;
        const request = params as
          | {
              profile: string;
              documentId: string;
              id: string;
              deletedAt: number;
              children?: boolean;
              knownRevision?: number;
              expectedHash?: string;
              initial?: boolean;
            }
          | undefined;
        if (method === "status") value = await documents.status();
        else if (method === "purge-trash") {
          if (
            typeof request?.id !== "string" ||
            !Number.isSafeInteger(request.deletedAt)
          )
            throw Error("回收站条目无效。");
          value = await documents.purgeTrash(
            request.profile,
            request.documentId,
            request.id,
            request.deletedAt,
          );
        } else if (method === "list-trash" || method === "read-trash") {
          if (method === "read-trash" && typeof request?.id !== "string")
            throw Error("缺少回收站条目。");
          value = await documents.trash(
            request?.profile!,
            request?.documentId!,
            method === "read-trash" ? request!.id : undefined,
          );
        } else if (method === "load") {
          release();
          if (
            request?.initial === true &&
            request.knownRevision === undefined
          ) {
            const checkpoint = await documents.openDocument(
              request.profile,
              request.documentId,
            );
            if (checkpoint) return { ok: true, value: checkpoint };
          }
          const key = JSON.stringify([request?.profile, request?.documentId]);
          const verify =
            request?.knownRevision !== undefined && !observedRevisions.has(key);
          const document = await documents.load(
            request?.profile!,
            request?.documentId!,
            verify ? undefined : request?.knownRevision,
            verify,
          );
          value =
            document?.revision === request?.knownRevision
              ? undefined
              : document;
          if (document && observedRevisions.get(key) !== document.revision) {
            observedRevisions.set(key, document.revision);
            saved?.(document);
          }
        } else if (method === "save-markdown" || method === "save-title") {
          const patch = params as DocumentMarkdownSave | DocumentTitleSave;
          if (
            (method === "save-title") !==
            ("rename" in patch && patch.rename !== undefined)
          )
            throw Error("Invalid title request.");
          const document = await documents.saveMarkdown(patch);
          observedRevisions.set(
            JSON.stringify([request?.profile, request?.documentId]),
            document.revision,
          );
          saved?.(document);
        } else if (method === "save" || method === "backup") {
          if (!request) throw Error("Invalid save request.");
          if (method === "backup")
            await documents.backup(params as DocumentStorageSave);
          else {
            await documents.save(params as DocumentStorageSave);
            const savedDocument = (params as DocumentStorageSave).document;
            observedRevisions.set(
              JSON.stringify([request?.profile, request?.documentId]),
              savedDocument.revision,
            );
            saved?.(savedDocument);
          }
        } else if (method === "asset")
          value = await documents.asset(
            request?.profile!,
            request?.documentId!,
            request?.id!,
            request?.expectedHash,
          );
        else if (method === "reveal-note") {
          const owner = BrowserWindow.fromWebContents(event.sender);
          if (!owner || !(await flushWindowDocuments(owner)))
            throw Error("请先保存文稿。");
          const path = await documents.notePath(
            request?.profile!,
            request?.documentId!,
            request?.id!,
            request?.children,
          );
          if (request?.children) {
            const error = await shell.openPath(path);
            if (error) throw Error(error);
          } else shell.showItemInFolder(path);
        } else if (method === "reveal") {
          const { path } = await documents.status();
          const error = await shell.openPath(path);
          if (error)
            throw Error(
              nativeText(
                "Couldn’t open the notes folder.",
                "无法打开文稿目录。",
              ),
            );
        } else if (method === "choose") {
          if (choosingDirectory)
            throw Error(
              nativeText(
                "Finish choosing the folder first.",
                "请先完成已打开的目录选择。",
              ),
            );
          choosingDirectory = true;
          try {
            const owner = BrowserWindow.fromWebContents(event.sender);
            if (!owner)
              throw Error(nativeText("The window has closed.", "窗口已关闭。"));
            if (!(await flushWindowDocuments(owner)))
              throw Error(
                nativeText(
                  "Save your notes and try again.",
                  "文稿尚未保存成功，请先重试保存。",
                ),
              );
            const { path } = await documents.status();
            const result = await dialog.showOpenDialog(owner, {
              title: nativeText("Choose a notes folder", "选择文稿保存目录"),
              buttonLabel: nativeText("Use this folder", "使用此目录"),
              defaultPath: path,
              properties: ["openDirectory", "createDirectory"],
            });
            if (result.canceled || !result.filePaths[0]) value = null;
            else {
              if (!(await flushWindowDocuments(owner)))
                throw Error(
                  nativeText(
                    "Save your notes and try again.",
                    "文稿尚未保存成功，请先重试保存。",
                  ),
                );
              value = await documents.relocate(result.filePaths[0]);
            }
          } finally {
            choosingDirectory = false;
          }
        }
        return { ok: true, value };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : "文稿目录操作失败。",
        };
      }
    },
  );
  return firstRead;
}
