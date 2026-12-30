// One live target per reader. A delayed menu action must never land on
// a different block after navigation, a re-render or a change of selection.
let nextID = 0;
let target;
function report(value) {
  window.webkit.messageHandlers.manuscript.postMessage({ type: "blockTools", value, key: "" });
}
export function releaseTools(element) {
  if (!target || (element && target.element !== element)) return;
  const old = target;
  target = null;
  delete old.element.dataset.toolTarget;
  delete old.element.dataset.toolID;
  report(null);
}
export function showTools(element, state, perform) {
  if (!window.nativeBlockTools || !element?.isConnected) return;
  if (target) {
    delete target.element.dataset.toolTarget;
    delete target.element.dataset.toolID;
  }
  const id = ++nextID;
  target = { element, id, perform };
  element.dataset.toolTarget = state.kind;
  element.dataset.toolID = String(id);
  report({ ...state, id });
  return () => { if (target?.id === id) releaseTools(element); };
}
export function checkTools() {
  if (target && !target.element.isConnected) releaseTools();
}
window.performBlockTool = (id, action) => {
  checkTools();
  if (target?.id !== id || !target.element.isConnected) return;
  const current = target;
  if (action === "done") releaseTools();
  current.perform(action);
};
document.addEventListener("pointerdown", (event) => {
  if (target && !target.element.contains(event.target)) releaseTools();
}, true);
