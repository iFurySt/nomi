import { app, BrowserWindow, ipcMain, shell } from "electron";
import { join } from "node:path";
import type { PublishReply } from "../../../packages/core/src/publishing";
import { PublishingError } from "../../../packages/host/src/publishing/article";
import { createConfig } from "../../../packages/host/src/publishing/config";
import {
  PublishingService,
  requestSchema,
} from "../../../packages/host/src/publishing/service";
import type { DesktopDocuments } from "./document-client";

export function registerPublishing(
  documents: DesktopDocuments,
  expected: string,
  flush: (owner: BrowserWindow) => Promise<boolean>,
) {
  const root = join(app.getPath("userData"), "publishing");
  const service = new PublishingService(
    root,
    documents,
    undefined,
    async (request) => {
      const result = await documents.sync({ type: "wechat", request });
      return result ? result.value : { http: 401 };
    },
  );
  ipcMain.handle(
    "nomi:publish-article",
    async (event, input: unknown): Promise<PublishReply> => {
      const frame = event.senderFrame;
      const url = frame?.url.split("#")[0];
      const owner = BrowserWindow.fromWebContents(event.sender);
      const request = requestSchema.safeParse(input);
      if (
        !owner ||
        frame !== event.sender.mainFrame ||
        (url !== expected &&
          !(expected.startsWith("http:") && url === expected + "/")) ||
        !request.success
      )
        return { ok: false, issue: "Publishing access denied." };
      try {
        const req = request.data;
        if (req.method === "configure")
          shell.showItemInFolder(await createConfig(root));
        if (
          (req.method === "status" || req.method === "send") &&
          !(await flush(owner))
        )
          throw new PublishingError("Save the note before sending.");
        return { ok: true, state: await service.run(req) };
      } catch (error) {
        return {
          ok: false,
          issue:
            error instanceof PublishingError
              ? error.message
              : "Could not access local publishing data.",
        };
      }
    },
  );
}
