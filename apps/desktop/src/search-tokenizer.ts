import { ipcMain } from "electron";
import { createRequire } from "node:module";
import { join } from "node:path";
import { canSegmentQuery } from "../../../packages/core/src/search-query";

export function registerSearchTokenizer(rendererURL: string) {
  if (process.platform !== "darwin") return;
  ipcMain.handle("nomi:search-words", async (event, query: unknown) => {
    const frame = event.senderFrame;
    const url = frame?.url.split("#")[0];
    if (
      frame !== event.sender.mainFrame ||
      (url !== rendererURL &&
        !(rendererURL.startsWith("http:") && url === rendererURL + "/")) ||
      !canSegmentQuery(query)
    )
      return [];
    try {
      const native = createRequire(__filename)(
        join(__dirname, "selection.node"),
      );
      return await native.tokenizeSearch(query);
    } catch {
      // An absent or older optional module must not disable ordinary search.
      return [];
    }
  });
}
