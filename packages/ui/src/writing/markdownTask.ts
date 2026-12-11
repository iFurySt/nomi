import { normalizeMathMarkdown } from "./mathDelimiters";

// List positions come from the rendered Markdown, which may use shorter or
// longer math delimiters than the saved source. Edit only the checkbox marker.
export function setMarkdownTaskChecked(
  source: string,
  listStart: number,
  checked: boolean,
) {
  let delta = 0;
  normalizeMathMarkdown(source, (offset, original, replacement) => {
    if (offset + delta < listStart)
      delta += replacement.length - original.length;
  });
  const start = listStart - delta;
  const marker = /^(?:[-+*]|\d+[.)])[ \t]+\[([ xX])\]/.exec(
    source.slice(start),
  );
  if (!marker) return source;
  const index = start + marker[0].length - 2;
  return (
    source.slice(0, index) + (checked ? "x" : " ") + source.slice(index + 1)
  );
}
