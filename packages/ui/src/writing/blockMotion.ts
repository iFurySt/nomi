// Rich text reuses one gutter for many rows. Embeds have separate gutters,
// so keep the last visual position with the article, not the individual row.
type Motion = {
  gutter: HTMLElement;
  center: number;
  offset: number;
  animations: Animation[];
};
const motions = new WeakMap<HTMLElement, Motion>();

export function settleBlockMotion(article: HTMLElement) {
  const motion = motions.get(article);
  if (!motion) return;
  for (const animation of motion.animations) animation.cancel();
  motion.animations.length = 0;
}

export function clearBlockMotion(article: HTMLElement) {
  settleBlockMotion(article);
  motions.delete(article);
}

export function followBlock(frame: HTMLElement) {
  const article = frame.closest<HTMLElement>(".writing-article");
  const gutter = frame.querySelector<HTMLElement>(
    ":scope > .writing-block-gutter",
  );
  if (!article || !gutter) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    clearBlockMotion(article);
    return;
  }

  const box = gutter.getBoundingClientRect();
  const center = box.top + box.height / 2;
  const last = motions.get(article);
  // Sample the eased progress before cancelling. The reused gutter is
  // already laid out on its new row by the time React runs layout effects.
  const progress =
    last?.animations[0]?.effect?.getComputedTiming().progress ?? 1;
  const offset = last?.gutter.isConnected
    ? last.center + last.offset * (1 - progress) - center
    : 0;
  settleBlockMotion(article);
  const animations: Animation[] = [];
  motions.set(article, { gutter, center, offset, animations });
  const fold = gutter.previousElementSibling;
  if (
    Math.abs(offset) < 0.5 ||
    gutter.matches(":hover, [data-open]") ||
    fold?.matches(".writing-fold:hover")
  )
    return;

  // Skip the normal hover crossfade when handing off to another block.
  if (last && last.gutter !== gutter) {
    for (const el of [last.gutter, gutter])
      for (const animation of el.getAnimations())
        if (
          animation instanceof CSSTransition &&
          animation.transitionProperty === "opacity"
        )
          animation.finish();
  }

  // Only move the artwork. The buttons are immediately actionable on the
  // destination row and the caret's independent rotation uses transform.
  const icons = Array.from(gutter.querySelectorAll("button > svg"));
  if (fold?.matches(".writing-fold"))
    icons.push(...fold.querySelectorAll("svg"));
  for (const icon of icons) {
    animations.push(
      icon.animate([{ translate: `0 ${offset}px` }, { translate: "0 0" }], {
        duration: 160,
        easing: "cubic-bezier(.25,.45,.25,1)",
      }),
    );
  }
}
