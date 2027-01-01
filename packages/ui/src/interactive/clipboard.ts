import { parseInteractiveProgram, type InteractiveProgram } from "@nomi/core";

/** Standard HTML survives the OS clipboard; plain DIL remains usable in other apps. */
export function interactiveClipboard(program: InteractiveProgram) {
  const text = program.source;
  const escaped = text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  return { text, html: `<pre data-nomi-interactive="dil">${escaped}</pre>` };
}

/** null means ordinary text; recognized but invalid interactive content must not silently become prose. */
export function readInteractiveClipboard(
  text: string,
  html = "",
): InteractiveProgram | null {
  let marked = false;
  if (html.length <= 4_000_000 && html.includes("data-nomi-interactive")) {
    const element = new DOMParser()
      .parseFromString(html, "text/html")
      .querySelector('pre[data-nomi-interactive="dil"]');
    if (element) {
      if (element.textContent !== text.replace(/\r\n?/g, "\n"))
        text = element.textContent ?? "";
      marked = true;
    }
  }
  const fenced = /^\s*```dil[ \t]*\r?\n([\s\S]*?)\r?\n```\s*$/i.exec(text);
  if (
    !marked &&
    !fenced &&
    !/^\{@body\s/m.test(text) &&
    !/^\s*(?:\{@body\s|<(?:card|Graph|Chart|row|col|grid|segmented-control|CodeBlock|pressable)\b)/.test(
      text,
    )
  )
    return null;
  return parseInteractiveProgram(marked ? text : (fenced?.[1] ?? text));
}

export function interactiveErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (
    /Unsupported (component|function|interactive protocol|expression|action)/i.test(
      message,
    )
  )
    return "当前版本不支持这个交互块，请更新 Nomi 后重试。";
  if (error instanceof SyntaxError) return "交互块格式有误，无法粘贴。";
  return message;
}
