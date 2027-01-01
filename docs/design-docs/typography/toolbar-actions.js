// Match the action names used in the three document toolbar samples.
const toolbarActions = {
  share: "Share",
  plane: "Send",
  more: "MoreHorizontal",
  down: "ChevronDown",
  history: "History",
  sliders: "SlidersHorizontal",
  back: "ArrowLeft",
  retry: "RotateCw",
  lock: "Lock",
  info: "Info",
  link: "Link2",
  copy: "Copy",
  unlink: "Link2Off",
  check: "Check",
  document: "FileText",
  collection: "PanelsTopLeft",
  canvas: "CanvasIcon",
  create: "Plus",
  move: "CornerDownRight",
  folder: "FolderOpen",
  properties: "SlidersHorizontal",
  remove: "Trash2",
  next: "ChevronRight",
};
function icon(key) {
  // The SDK has no batch image compression drawing.
  if (key === "compress")
    return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M12 1.5V6m-3-3 3 3 3-3"/><rect x="3" y="10" width="18" height="4" rx="1"/><path d="M12 22.5V18m-3 3 3-3 3 3"/></svg>';
  return toolbarSDK[toolbarActions[key]].replace(
    "<svg ",
    `<svg class="${key}" `,
  );
}
