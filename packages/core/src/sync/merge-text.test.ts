import { expect, it } from "vitest";
import { textVersions } from "./merge-text";
import { fieldVersions } from "./reconcile";

it.each([
  ["a\nb\nc", "A\nb\nc", "a\nb\nC", "A\nb\nC"],
  ["a\nb", "a\nx\nb", "a\nB", "a\nx\nB"],
  ["a\nb\nc", "a\nc", "a\nb\nC", "a\nC"],
  ["a\nb\n", "a\nb\nc\n", "A\nb\n", "A\nb\nc\n"],
  ["a\nb\nc\nd", "A\nb\nc\nD", "a\nB\nc\nd", "A\nB\nc\nD"],
  [
    "明天出发，北门集合。",
    "周六出发，北门集合。",
    "明天出发，正门集合。",
    "周六出发，正门集合。",
  ],
  ["👩‍💻 and 👋", "👩🏻‍💻 and 👋", "👩‍💻 and 👋🏻", "👩🏻‍💻 and 👋🏻"],
])("merges separate edits to %s in either direction", (base, l, r, want) => {
  for (const [a, b] of [
    [l, r],
    [r, l],
  ])
    expect(textVersions(base, a, b)).toEqual({ local: want, remote: want });
});
it.each([
  ["one", "two", "three"],
  ["a\nb", "a\nx\nb", "a\ny\nb"],
  ["a\nb", "a", "a\nB"],
  ["下午三点", "上午三点", "下午四点"],
  ["meet at 10:20", "meet at 11:20", "meet at 10:30"],
  ["price 120", "price 320", "price 129"],
])("retains overlapping edits to %s", (base, local, remote) => {
  expect(textVersions(base, local, remote)).toEqual({ local, remote });
});
it("carries independent edits through either decision", () => {
  expect(
    textVersions("a\nb\nc\nd\ne", "A\nb\nx\nd\ne", "a\nb\ny\nd\nE"),
  ).toEqual({ local: "A\nb\nx\nd\nE", remote: "A\nb\ny\nd\nE" });
});
it("combines a title, icon removal and independent property values", () => {
  const base = {
    title: "a",
    icon: { value: "x" },
    properties: [
      { id: "1", value: "a" },
      { id: "2", value: "b" },
    ],
  };
  const local = {
    title: "b",
    properties: [{ id: "1", value: "A" }, base.properties[1]],
  };
  const remote = {
    ...base,
    properties: [base.properties[0], { id: "2", value: "B" }],
  };
  const want = {
    title: "b",
    properties: [local.properties[0], remote.properties[1]],
  };
  expect(fieldVersions("note", base, local, remote)).toEqual({
    local: want,
    remote: want,
  });
});

it("keeps the latest edit time when merging independent note changes", () => {
  const earlier = "2026-01-01T00:00:00.000Z";
  const later = "2026-01-02T00:00:00.000Z";
  const result = fieldVersions(
    "note",
    {},
    { title: "A", editedAt: later },
    { parentId: "b", editedAt: earlier },
  );
  expect(result?.local).toEqual({ title: "A", parentId: "b", editedAt: later });
  expect(result?.remote).toEqual(result?.local);
});
