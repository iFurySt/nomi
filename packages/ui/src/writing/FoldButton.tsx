import type { ComponentProps } from "react";
import { HintButton } from "../components/Tooltip";

// Keep the current line in place if collapsing near the end of the document.
export function reserveFoldSpace(block: Element) {
  const article = block.closest<HTMLElement>(".writing-article");
  const pane = article?.closest<HTMLElement>(".notes-scroll");
  if (article && pane && pane.scrollTop > 0) {
    const below = pane.scrollHeight - pane.clientHeight - pane.scrollTop;
    if (block.getBoundingClientRect().height > below)
      article.style.setProperty("--fold-offset", `${pane.scrollTop}px`);
  }
}

export function FoldButton(props: ComponentProps<typeof HintButton>) {
  return (
    <HintButton type="button" {...props}>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
        <path
          d="M1 2.5h8L5 7.5Z"
          fill="currentColor"
          stroke="currentColor"
          strokeLinejoin="round"
        />
      </svg>
    </HintButton>
  );
}
