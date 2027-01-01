import type { ComponentProps } from "react";
import { CaretDown } from "../components/icons";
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
      <CaretDown size={10} />
    </HintButton>
  );
}
