import { expect, it } from "vitest";
import { sameSyncSnapshot } from "./sameSyncSnapshot";

it("checks the entire sync baseline even at the same revision", () => {
  const a = {
    revision: 7,
    blocks: [{ source: "中文", id: "a" }, { id: "b" }],
    extra: undefined,
  };
  expect(
    sameSyncSnapshot(a, {
      blocks: [{ id: "a", source: "中文" }, { id: "b" }],
      revision: 7,
    }),
  ).toBe(true);
  for (const b of [
    { ...a, extra: null },
    { ...a, blocks: a.blocks.slice().reverse() },
    { ...a, blocks: [{ id: "a", source: "改动" }, { id: "b" }] },
    { ...a, blocks: {} },
    { ...a, blocks: [{ id: "a" }, { id: "b" }] },
  ]) {
    expect(sameSyncSnapshot(a, b)).toBe(false);
    expect(sameSyncSnapshot(b, a)).toBe(false);
  }
});
