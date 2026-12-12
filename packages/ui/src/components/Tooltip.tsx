import { useEffect, useRef, useState, type ReactElement } from "react";
import * as Primitive from "@radix-ui/react-tooltip";
import "./tooltip.css";

/** Shared non-interactive hint. The child keeps its layout, ref and handlers. */
export function Tooltip({
  label,
  shortcut,
  side = "top",
  disabled = false,
  hoverOnly = false,
  children,
}: {
  label: string;
  shortcut?: string;
  side?: "top" | "right" | "bottom" | "left";
  disabled?: boolean;
  hoverOnly?: boolean;
  children: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  // Radix can finish a pending hover after pointer-down, or reopen on focus
  // restoration. A rail interaction consumes this hover until the pointer leaves.
  const hover = useRef<"idle" | "waiting" | "blocked">("idle");
  function blockHover() {
    if (hover.current === "waiting") hover.current = "blocked";
    setOpen(false);
  }
  useEffect(() => {
    if (disabled) {
      blockHover();
    }
  }, [disabled]);
  useEffect(() => {
    if (!hoverOnly) return;
    window.addEventListener("blur", blockHover);
    return () => window.removeEventListener("blur", blockHover);
  }, [hoverOnly]);
  return (
    <Primitive.Provider
      delayDuration={hoverOnly ? 500 : 200}
      skipDelayDuration={hoverOnly ? 0 : 300}
      disableHoverableContent
    >
      <Primitive.Root
        open={!disabled && open}
        onOpenChange={(next) =>
          setOpen(
            next && !disabled && (!hoverOnly || hover.current === "waiting"),
          )
        }
      >
        <Primitive.Trigger
          asChild
          onPointerMove={
            hoverOnly
              ? (event) => {
                  if (
                    disabled ||
                    event.buttons ||
                    event.pointerType === "touch" ||
                    hover.current === "blocked"
                  ) {
                    event.preventDefault();
                    return;
                  }
                  hover.current = "waiting";
                }
              : undefined
          }
          onPointerLeave={
            hoverOnly
              ? () => {
                  hover.current = "idle";
                }
              : undefined
          }
          onPointerDownCapture={hoverOnly ? blockHover : undefined}
          onClickCapture={hoverOnly ? blockHover : undefined}
          onFocus={hoverOnly ? (event) => event.preventDefault() : undefined}
        >
          {children}
        </Primitive.Trigger>
        <Primitive.Portal>
          <Primitive.Content
            className="nomi-tooltip"
            side={side}
            sideOffset={4}
            collisionPadding={8}
            hideWhenDetached
            aria-label={shortcut ? `${label} (${shortcut})` : label}
          >
            <span>{label}</span>
            {shortcut && <kbd>{shortcut}</kbd>}
          </Primitive.Content>
        </Primitive.Portal>
      </Primitive.Root>
    </Primitive.Provider>
  );
}
