import { createLucideIcon } from "lucide-react";

/** Show the complete landscape inside its original bounds. */
export const RestoreImageIcon = createLucideIcon({
  name: "restore-image",
  size: 24,
  node: [
    ["path", { d: "M6 2H2v4m16-4h4v4M2 18v4h4m16-4v4h-4", key: "bounds" }],
    ["rect", { x: 5, y: 6, width: 14, height: 12, rx: 1.5, key: "photo" }],
    ["circle", { cx: 9, cy: 10, r: 1, key: "sun" }],
    ["path", { d: "m8 18 6-6 5 5", key: "mountain" }],
  ],
});
