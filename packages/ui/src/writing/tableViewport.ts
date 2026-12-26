// Both the column resizer and collection views write the requested width on
// the table. Its rendered width can include free space from the wrapper.
export function observeTableViewport(viewport: HTMLElement) {
  const table = viewport.querySelector("table")!;
  // Include an embedded collection's border, header and block grip.
  const frame =
    viewport.closest<HTMLElement>(".writing-block-collection") ?? viewport;
  const syncWidth = () => {
    const width = table.style.width || table.style.minWidth;
    frame.style.setProperty("--table-width", width);
  };
  const syncEdges = () => {
    const end = viewport.scrollWidth - viewport.clientWidth;
    const x = viewport.scrollLeft;
    viewport.toggleAttribute("data-fade-left", end > 0 && x > 0.5);
    viewport.toggleAttribute("data-fade-right", end > 0 && end - x > 0.5);
  };

  syncWidth();
  const widths = new MutationObserver(syncWidth);
  widths.observe(table, { attributeFilter: ["style"] });
  const sizes = new ResizeObserver(syncEdges);
  sizes.observe(viewport);
  sizes.observe(table);
  viewport.addEventListener("scroll", syncEdges, { passive: true });
  return () => {
    widths.disconnect();
    sizes.disconnect();
    viewport.removeEventListener("scroll", syncEdges);
    if (frame !== viewport) frame.style.removeProperty("--table-width");
  };
}
