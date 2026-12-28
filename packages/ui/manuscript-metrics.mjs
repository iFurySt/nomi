// Default size. Desktop uses CSS px, Duo uses pt. Run pnpm typography.
// A single value is shared. Separate columns encode deliberate differences.
export const column = { desktop: 656, duo: 620 };

// [font size, line height, space before, space after]. macOS inherits
// desktop spacing and only overrides the first two values for DM Sans.
export const headings = {
  title: { mac: [28, 32], desktop: [28, 38, 0, 14], duo: [32, 36, 0, 18] },
  h1: { mac: [24, 28], desktop: [23, 31, 24, 10], duo: [28, 32, 28, 10] },
  h2: { mac: [21, 26], desktop: [20, 28, 20, 8], duo: [24, 29, 24, 8] },
  h3: { mac: [18, 24], desktop: [18, 25, 18, 6], duo: [21, 26, 22, 6] },
  h4: { mac: [16, 23], desktop: [17, 24, 16, 6], duo: [19, 25, 20, 6] },
  h5: { mac: [15, 22], desktop: [16, 23, 14, 5], duo: [18, 24, 18, 5] },
  h6: { mac: [14, 21], desktop: [15, 22, 12, 4], duo: [17, 23, 16, 4] },
};
export const headingWeights = {
  title: { mac: 700, desktop: 650, duo: 700 },
  major: { mac: 700, desktop: 600, duo: 700 },
  minor: { mac: 600, desktop: 600, duo: 600 },
};
export const body = { mac: [15, 24], desktop: [16, 25], duo: [18, 28] };

// Exiting an empty item changes the indent but keeps its vertical position.
const rowSpacing = { mac: 16, duo: 16 };
const listSpacing = { ...rowSpacing, desktop: 10 };
export const gaps = {
  // Every editable row, including blanks. Wraps stay inside the row.
  enter: { ...rowSpacing, desktop: 0 },
  // Only independent blocks use the paragraph gap.
  paragraph: { ...rowSpacing, desktop: 16 },
  structure: { desktop: 16, duo: 22 },
  list: listSpacing,
  item: listSpacing,
  "task-outer": { desktop: 16, duo: 18 },
  task: { desktop: 6, duo: 8 },
  nested: { ...rowSpacing, desktop: 0 },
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
