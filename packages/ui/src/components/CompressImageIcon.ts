import { createLucideIcon } from "lucide-react";

export const CompressImageIcon = createLucideIcon({
  name: "compress-image",
  size: 24,
  node: [
    ["path", { d: "M12 1.5V6m-3-3 3 3 3-3", key: "top" }],
    ["rect", { x: 3, y: 10, width: 18, height: 4, rx: 1, key: "bar" }],
    ["path", { d: "M12 22.5V18m-3 3 3-3 3 3", key: "bottom" }],
  ],
});
