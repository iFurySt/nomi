import { contentLinkURL } from "../../../packages/core/src/app-links";
import type { Menu, MenuItemConstructorOptions, WebContents } from "electron";

export function viewMenu(development: boolean): MenuItemConstructorOptions {
  return {
    label: "View",
    submenu: [
      { role: "togglefullscreen" },
      ...(development
        ? [{ type: "separator" as const }, { role: "toggleDevTools" as const }]
        : []),
    ],
  };
}

/** Keep Electron's platform-specific menu structure, accelerators and native edit roles. */
export function localizeMenuRoles(
  menu: Menu,
  chinese: boolean,
  appName: string,
) {
  const labels: Record<string, [string, string]> = {
    about: [`About ${appName}`, `关于 ${appName}`],
    services: ["Services", "服务"],
    hide: [`Hide ${appName}`, `隐藏 ${appName}`],
    hideothers: ["Hide Others", "隐藏其他应用"],
    unhide: ["Show All", "显示全部"],
    quit: [`Quit ${appName}`, `退出 ${appName}`],
    close: ["Close Window", "关闭窗口"],
    undo: ["Undo", "撤销"],
    redo: ["Redo", "重做"],
    cut: ["Cut", "剪切"],
    copy: ["Copy", "复制"],
    paste: ["Paste", "粘贴"],
    pasteandmatchstyle: ["Paste and Match Style", "粘贴并匹配样式"],
    delete: ["Delete", "删除"],
    selectall: ["Select All", "全选"],
    showsubstitutions: ["Show Substitutions", "显示替换选项"],
    togglesmartquotes: ["Smart Quotes", "智能引号"],
    togglesmartdashes: ["Smart Dashes", "智能破折号"],
    toggletextreplacement: ["Text Replacement", "文本替换"],
    startspeaking: ["Start Speaking", "开始朗读"],
    stopspeaking: ["Stop Speaking", "停止朗读"],
    Substitutions: ["Substitutions", "替换"],
    Speech: ["Speech", "语音"],
    minimize: ["Minimize", "最小化"],
    zoom: ["Zoom", "缩放"],
    front: ["Bring All to Front", "前置全部窗口"],
    togglefullscreen: ["Toggle Full Screen", "切换全屏"],
    toggledevtools: ["Toggle Developer Tools", "切换开发者工具"],
  };
  function apply(current: Menu) {
    for (const item of current.items) {
      const copy = labels[item.role ?? item.label];
      if (copy) item.label = copy[chinese ? 1 : 0];
      if (item.submenu) apply(item.submenu);
    }
  }
  apply(menu);
}

export function configureWindowInput(contents: WebContents) {
  // Keep app chrome at its designed scale, including profiles previously zoomed
  // through Electron's default menu. Canvas/PDF zoom stays in the renderer.
  contents.on("did-finish-load", () => contents.setZoomFactor(1));
  void contents.setVisualZoomLevelLimits(1, 1);
  contents.on("before-input-event", (event, input) => {
    const key = input.key.toLowerCase();
    const command = process.platform === "darwin" ? input.meta : input.control;
    const reload = key === "f5" || (command && !input.alt && key === "r");
    const pageZoom =
      command && !input.alt && ["+", "=", "-", "0"].includes(key);
    if (reload || pageZoom) event.preventDefault();
  });
}

export function configureContentLinks(
  contents: WebContents,
  rendererURL: string,
  openExternal: (url: string) => Promise<void>,
) {
  contents.ipc.on("nomi:open-content-link", (event, value: unknown) => {
    const frame = event.senderFrame;
    if (
      !frame ||
      frame !== contents.mainFrame ||
      frame.url.split("#")[0] !== rendererURL
    )
      return;
    const url = contentLinkURL(value);
    if (url)
      void openExternal(url).catch(() =>
        console.warn("Could not open document link."),
      );
  });
}
