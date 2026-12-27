// Default size. Desktop uses CSS px, Duo uses pt. Run pnpm typography.
// A single value is shared. Separate columns encode deliberate differences.
export const column = { desktop: 656, duo: 620 };

// [font size, line height, space before, space after]. macOS inherits
// desktop spacing and only overrides the first two values for DM Sans.
export const headings = {
  title: { mac: [23, 32], desktop: [28, 38, 0, 14], duo: [27, 36, 0, 18] },
  h1: { mac: [20, 28], desktop: [23, 31, 24, 10], duo: [24, 32, 28, 10] },
  h2: { mac: [18, 26], desktop: [20, 28, 20, 8], duo: [21, 29, 24, 8] },
  h3: { mac: [16, 24], desktop: [18, 25, 18, 6], duo: [19, 26, 22, 6] },
};
export const body = { mac: [15, 24], desktop: [16, 25], duo: [18, 28] };

// Both preserve editable source lines. The paragraph gap separates independent blocks.
export const gaps = {
  paragraph: { desktop: 16, duo: 0 },
  structure: { desktop: 16, duo: 22 },
  list: { desktop: 16, duo: 18 },
  item: { desktop: 10, duo: 12 },
  task: { desktop: 6, duo: 8 },
  nested: 6,
  "image-text": 6,
  "image-row": { desktop: 12, duo: 6 },
  caption: 4,
};

// [label, value, chip, line height]. The value column starts at the same
// offset from the first icon when there is room for the full label column.
export const properties = {
  type: [13, 14, 13, 20],
  row: 36,
  offset: 128,
  // Clear space between hit targets, in addition to each control's inset.
  inlineGap: { desktop: 4, duo: 8 },
  inset: { desktop: 5, duo: 0 },
  groupGap: 18,
  chipGap: 6,
};

// [heading and readout, section heading, label, caption].
export const interactive = {
  type: { desktop: [16, 14, 13, 12], duo: [17, 15, 14, 13] },
  control: { desktop: 30, duo: 44 },
  padding: { desktop: [12, 14], duo: [10, 12] },
};
