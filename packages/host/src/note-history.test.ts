import { expect, it } from "vitest";
import type { SyncRecord } from "../../core/src/sync/protocol";
import { historyDiff } from "./history-diff";
import { readNoteHistory } from "./note-history";

const at = (n: number) => new Date(n * 1000).toISOString();
function row(
  kind: SyncRecord["kind"],
  id: string,
  version: number,
  stamp: number,
  data: SyncRecord["data"],
): SyncRecord {
  return { kind, id, version, updatedAt: at(stamp), deleted: !data, data };
}
const note = row("note", "n", 1, 0, { title: "Test" });
const order = (version: number, stamp: number, ...blocks: string[]) =>
  row("order", "n", version, stamp, { blocks });
const block = (
  id: string,
  version: number,
  stamp: number,
  source: string | null,
) =>
  row(
    "block",
    id,
    version,
    stamp,
    source === null ? null : { type: "markdown", source },
  );
const read = (heads: SyncRecord[], old: SyncRecord[], offset = 0) =>
  readNoteHistory(heads, "n", 7, offset, async (head) =>
    old.filter((r) => head.kind === r.kind && head.id === r.id),
  );

it("restricts the preview to changed lines and preserves grapheme boundaries", () => {
  const d = historyDiff("Heading\nA👩‍💻B\nSame\n3", "Heading\nA👨‍💻B\nSame\n4");
  expect(d).toEqual([
    { line: 2, before: ["A", "👩‍💻", "B"], after: ["A", "👨‍💻", "B"] },
    { line: 4, before: ["", "3", ""], after: ["", "4", ""] },
  ]);
  expect(historyDiff("A\nB", "A\nnew\nB")[0].before).toEqual([]);
  expect(historyDiff("A\nold\nB", "A\nB")[0].after).toEqual([]);
  expect(historyDiff("A", "A")).toEqual([]);
  const text = "x".repeat(10000);
  expect(
    historyDiff(text + "a", text + "b")[0].after.join("").length,
  ).toBeLessThan(100);
});
it("compares consecutive versions including the newest, dated by archival time", async () => {
  const page = await read(
    [
      row("note", "n", 2, 5, { title: "New" }),
      order(1, 0, "a"),
      block("a", 3, 5, "three"),
      block("other", 3, 6, "hidden"),
    ],
    [
      row("note", "n", 1, 5, { title: "Old" }),
      block("a", 2, 5, "two"),
      block("a", 1, 4, "one"),
      block("other", 2, 6, "secret"),
    ],
  );
  expect(
    page.changes.map((c) => [
      c.at,
      c.hunks[0].before.join(""),
      c.hunks[0].after.join(""),
    ]),
  ).toEqual([
    [at(5), "Old", "New"],
    [at(5), "two", "three"],
    [at(4), "one", "two"],
  ]);
});
it("never shows edits from outside the note membership window", async () => {
  const page = await read(
    [note, order(3, 6), block("a", 4, 7, "outside after")],
    [
      order(2, 6, "a"),
      order(1, 3),
      block("a", 3, 7, "edited"),
      block("a", 2, 5, "inside"),
      block("a", 1, 3, "outside before"),
    ],
  );
  expect(page.changes.map((c) => c.action).sort()).toEqual([
    "add",
    "edit",
    "remove",
  ]);
  expect(JSON.stringify(page)).not.toContain("outside");
  expect(
    page.changes.find((c) => c.action === "remove")?.hunks[0].before.join(""),
  ).toBe("edited");
});
it("handles a simultaneous block deletion, insertion and reorder", async () => {
  const page = await read(
    [
      note,
      order(2, 3, "b", "a", "new"),
      block("old", 2, 3, null),
      block("new", 1, 3, "added"),
    ],
    [order(1, 3, "a", "b", "old"), block("old", 1, 3, "removed")],
  );
  expect(page.changes.map((c) => c.action).sort()).toEqual([
    "add",
    "move",
    "remove",
  ]);
});
it("does not invent a comparison across pruned history", async () => {
  const page = await read(
    [note, order(1, 0, "a"), block("a", 4, 6, "live")],
    [block("a", 2, 5, "older")],
  );
  expect(page.limited).toBe(true);
  expect(page.changes).toEqual([]);
});
it("batches changed blocks without duplicating an earlier page", async () => {
  const ids = Array.from({ length: 14 }, (_, i) => "b" + i);
  const heads = [
    note,
    order(1, 0, ...ids),
    ...ids.map((id, i) => block(id, 2, i + 1, "new")),
  ];
  const old = ids.map((id, i) => block(id, 1, i + 1, "old"));
  const first = await read(heads, old);
  expect(first.next).toEqual(12);
  const second = await read(heads, old, first.next);
  expect(second.next).toBeUndefined();
  expect(
    new Set([...first.changes, ...second.changes].map((x) => x.position)).size,
  ).toBe(14);
});

it("omits a shared block's changes before this note existed", async () => {
  const page = await read(
    [note, order(1, 5, "a"), block("a", 3, 7, "inside")],
    [block("a", 2, 7, "shared"), block("a", 1, 3, "prior note only")],
  );
  expect(page.changes).toHaveLength(1);
  expect(JSON.stringify(page)).not.toContain("prior note only");
});

it("shows attachment replacements without returning file identifiers", async () => {
  const page = await read(
    [
      note,
      order(1, 0, "a"),
      row("block", "a", 2, 2, { type: "image", asset: "private-new" }),
    ],
    [row("block", "a", 1, 2, { type: "image", asset: "private-old" })],
  );
  expect(page.changes[0]).toMatchObject({
    type: "image",
    action: "replace",
    hunks: [],
  });
  expect(JSON.stringify(page)).not.toContain("private-");
});
