import { createRoot } from "react-dom/client";
import { CaretDown } from "../../../packages/ui/src/components/icons";
import "./headingFolds.css";

// One overlay outside the editable page. Inserting a button into the Markdown
// would change WebKit's selection endpoints and the text serialized on commit.
export function headingFolds(page, english, reserve, composing) {
  const button = document.createElement("button");
  button.className = "heading-fold";
  button.hidden = true;
  document.body.append(button);
  createRoot(button).render(<CaretDown size={20} />);
  const heading = "article[data-section] > :is(h1,h2,h3,h4,h5,h6)";
  const closed = new Set();
  const keys = new Map();
  let current;

  function position() {
    if (!current) return;
    const box = current.getBoundingClientRect();
    const line = parseFloat(getComputedStyle(current).lineHeight);
    button.style.left = Math.max(0, box.left + scrollX - 24) + "px";
    button.style.top = box.top + scrollY + line / 2 - 22 + "px";
  }
  new ResizeObserver(position).observe(page);
  window.addEventListener("resize", position);

  function show(target) {
    const row = target?.closest(heading);
    current = keys.has(row) && !row.closest(".chapter-hidden") ? row : null;
    button.hidden = !current;
    if (!current) return;
    const expanded = !closed.has(keys.get(current));
    button.setAttribute("aria-expanded", expanded);
    button.setAttribute("aria-label", expanded
      ? (english ? "Collapse section" : "收起章节")
      : (english ? "Expand section" : "展开章节"));
    position();
  }

  // A section can span several editable articles and independent embeds.
  // Preserve child folds and only open ancestors of a search or caret target.
  function layout(reveal) {
    const stack = [];
    const articles = [];
    for (const block of page.children) {
      if (block.matches("#title,.note-fields,.source-field")) continue;
      const article = block.matches("article[data-section]");
      if (article) articles.push(block);
      for (const row of article ? block.children : [block]) {
        if (row.matches(heading)) {
          const level = Number(row.tagName[1]);
          while (stack.length && stack.at(-1).level >= level) stack.pop();
          row.classList.toggle("chapter-hidden", stack.length > 0);
          const key = keys.get(row);
          if (closed.has(key)) stack.push({ level, key });
        } else row.classList.toggle("chapter-hidden", stack.length > 0);
        if (reveal && row.contains(reveal)) {
          for (const { key } of stack) if (key !== keys.get(row)) closed.delete(key);
          return layout();
        }
      }
    }
    for (const article of articles)
      article.classList.toggle("chapter-hidden", !!article.children.length &&
        [...article.children].every(row => row.classList.contains("chapter-hidden")));
  }

  function rebuild(sections) {
    show(null);
    const hadFolds = closed.size || page.querySelector(".chapter-hidden");
    keys.clear();
    let previous;
    for (const block of page.children) {
      const article = block.matches("article[data-section]");
      let index = 0;
      for (const row of article ? block.children : [block]) {
        if (row.matches("[data-paragraph-separator], [data-blank-line]")) continue;
        const title = row.matches(heading);
        if (previous && (!title || row.tagName > previous.row.tagName))
          keys.set(previous.row, previous.key);
        previous = title ? { row, key: JSON.stringify([
          sections[block.dataset.section].key, index++, row.tagName, row.textContent,
        ]) } : null;
      }
    }
    if (hadFolds) {
      const valid = new Set(keys.values());
      for (const key of closed) if (!valid.has(key)) closed.delete(key);
      layout();
    }
  }

  function reveal(target) {
    if (target?.closest(".chapter-hidden")) layout(target);
  }

  // A synthetic mouse click after touchend blurs the editing host on iOS,
  // even when pointerdown was cancelled. Consume taps before that default.
  let tap;
  button.addEventListener("touchstart", event => {
    tap = event.touches.length === 1 ? event.touches[0] : null;
  }, { passive: true });
  button.addEventListener("touchend", event => {
    const end = event.changedTouches[0];
    if (!tap || !event.cancelable) return;
    event.preventDefault();
    if (Math.hypot(end.clientX - tap.clientX, end.clientY - tap.clientY) < 10) button.click();
    tap = null;
  }, { passive: false });
  button.addEventListener("mousedown", event => event.preventDefault());
  button.addEventListener("click", event => {
    event.stopPropagation();
    if (!current || composing()) return;
    const key = keys.get(current);
    if (!closed.delete(key)) {
      reserve(page);
      closed.add(key);
    }
    layout();
    show(current);
  });
  function startParagraph() {
    if (!current) return;
    if (closed.delete(keys.get(current))) layout();
    show(null);
  }
  return { show, rebuild, reveal, startParagraph };
}
