import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Check } from "lucide-react";
import * as Popover from "@radix-ui/react-popover";
import "./property-strip.css";

export function PropertyStrip({
  children,
  add,
  className,
  label,
  expand,
  collapse,
}: {
  children: ReactNode;
  add?: ReactNode;
  className: string;
  label: string;
  expand: string;
  collapse: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const previousHeight = useRef<number | undefined>(undefined);

  function toggle() {
    previousHeight.current = track.current?.getBoundingClientRect().height;
    setExpanded((open) => !open);
  }

  useLayoutEffect(() => {
    const el = track.current;
    const from = previousHeight.current;
    previousHeight.current = undefined;
    if (
      !el ||
      from === undefined ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;

    // Measure after layout so wrapped tags and narrow windows set the endpoint.
    const to = el.getBoundingClientRect().height;
    if (from === to) return;
    // Keep label and icon pixels steady while the rows are revealed.
    const motion = el.animate(
      { height: [from + "px", to + "px"] },
      { duration: 180, easing: "cubic-bezier(0.2, 0, 0, 1)" },
    );
    return () => motion.cancel();
  }, [expanded]);

  useLayoutEffect(() => {
    const el = track.current;
    if (!el || expanded) return;
    const update = () => {
      const end = el.scrollWidth - el.clientWidth;
      el.toggleAttribute("data-before", end > 0 && el.scrollLeft > 1);
      el.toggleAttribute("data-more", end - el.scrollLeft > 1);
    };
    el.scrollLeft = 0;
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    observer.observe(el.firstElementChild!);
    el.addEventListener("scroll", update);
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, [expanded]);
  return (
    <section
      className={className + " property-strip"}
      aria-label={label}
      data-expanded={expanded}
    >
      <div ref={track} className="property-track">
        <div className="property-fields">{children}</div>
      </div>
      <div className="property-tools">
        {add}
        <button
          type="button"
          title={expanded ? collapse : expand}
          className="property-disclosure"
          aria-expanded={expanded}
          aria-label={expanded ? collapse : expand}
          onClick={toggle}
        >
          <ChevronDown size={16} aria-hidden />
        </button>
      </div>
    </section>
  );
}

export function propertyTone(value: string, index: number) {
  switch (value.trim().toLowerCase()) {
    case "draft":
    case "草稿":
    case "待办":
      return 0;
    case "in progress":
    case "进行中":
      return 1;
    case "done":
    case "完成":
    case "已完成":
      return 2;
    case "cancelled":
    case "canceled":
    case "已取消":
      return 3;
    case "published":
    case "已发布":
    case "发布":
      return 4;
    default:
      return Math.max(0, index) % 5;
  }
}

export function PropertyChip({
  value,
  index,
  title,
}: {
  value: string;
  index: number;
  title?: string;
}) {
  return (
    <span
      className="property-chip"
      title={title}
      data-tone={propertyTone(value, index)}
    >
      <span>{value}</span>
    </span>
  );
}

export function PropertyChoices({
  label,
  options,
  values,
  multiple = false,
  empty,
  onChange,
  children,
}: {
  label: string;
  options: string[];
  values: string[];
  multiple?: boolean;
  // Board moves have an explicit Unassigned destination. Property values
  // instead toggle off when the user clicks the selected option again.
  empty?: string;
  onChange: (values: string[]) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const selectedValues = new Set(values);
  const chips = values.map((value) => (
    <PropertyChip key={value} value={value} index={options.indexOf(value)} />
  ));
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="property-choices"
          align="start"
          sideOffset={4}
          collisionPadding={10}
          aria-label={label}
          onKeyDown={(e) => {
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            e.preventDefault();
            const items = Array.from(
              e.currentTarget.querySelectorAll("button"),
            );
            const at = items.indexOf(e.target as HTMLButtonElement);
            items[
              (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) %
                items.length
            ]?.focus();
          }}
        >
          {chips.length > 0 && <div className="property-selected">{chips}</div>}
          {[...new Set([...options, ...values])].map((v, i) => {
            const selected = selectedValues.has(v);
            return (
              <button
                key={v}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  onChange(
                    selected && (multiple || !empty)
                      ? values.filter((x) => x !== v)
                      : multiple
                        ? [...values, v]
                        : [v],
                  );
                  if (!multiple) setOpen(false);
                }}
              >
                <PropertyChip value={v} index={i < options.length ? i : -1} />
                {selected && <Check size={15} aria-hidden />}
              </button>
            );
          })}
          {empty && (
            <button
              type="button"
              aria-pressed={!values.length}
              onClick={() => {
                onChange([]);
                setOpen(false);
              }}
            >
              {empty}
              {!values.length && <Check size={15} aria-hidden />}
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
