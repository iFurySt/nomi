import { defaultCollection } from "../canvas/collection";
import { expect, it } from "vitest";
import { createCanvasDocument } from "../canvas/document";
import { documentToSync, type SyncRecord } from "./protocol";
import { reconcileSync } from "./reconcile";
import { equivalentTable } from "./merge-table";

const plain = "| Title |\n| --- |\n| Blue sky |";
const rich =
  "<!-- nomi-table-widths: [160] -->\n| Title     |\n| --------- |\n| Blue sky  |\n\n";
function branches() {
  const doc = createCanvasDocument();
  doc.notes[0].blocks.push("text.copy");
  doc.blocks.push({ id: "text.copy", type: "markdown", source: plain });
  const base: SyncRecord[] = documentToSync(doc).map((e) => ({
    ...e,
    deleted: false,
    version: 1,
    updatedAt: "",
  }));
  const remote = structuredClone(base);
  const changed = remote.find((e) => e.id === "text.start")!;
  changed.version = 4;
  changed.data!.source = rich;
  doc.notes[0].blocks.shift();
  doc.blocks = doc.blocks.filter((e) => e.id !== "text.start");
  const local = documentToSync(doc);
  return { base, local, remote, changed };
}
it("preserves the surviving identity and layout, in either direction", () => {
  const { base, local, remote } = branches();
  const tombstones = base.map((e) => {
    const ours = local.find((r) => r.kind === e.kind && r.id === e.id);
    return { ...e, deleted: !ours, data: ours?.data ?? null, version: 2 };
  });
  for (const result of [
    reconcileSync(base, local, remote),
    reconcileSync(
      base,
      remote.map((e) => ({ ...e, data: e.data! })),
      tombstones,
    ),
  ]) {
    expect(result.conflicts).toEqual([]);
    expect(result.structuralError).toBeUndefined();
    expect(result.folded).toHaveLength(1);
    expect(result.entities.find((e) => e.id === "text.copy")?.data.source).toBe(
      rich,
    );
    expect(result.entities.some((e) => e.id === "text.start")).toBe(false);
  }
});
it("never discards different cells, alignment, incompatible widths or non-table text", () => {
  for (const source of [
    plain.replace("Blue sky", "Blue  sky"),
    plain.replace("---", ":---"),
    rich.replace("160", "161"),
    plain + "\nextra",
    plain.replace("Blue", "Blue\\|"),
    plain.replace("Blue", "Red"),
  ])
    expect(equivalentTable(rich, source)).toBeUndefined();
});
it("keeps a high-revision unique edit, unknown metadata, or shared table in review", () => {
  for (const mode of ["unique", "metadata", "shared", "ambiguous"]) {
    const { base, local, remote, changed } = branches();
    changed.version = 400;
    if (mode === "unique") changed.data!.source = rich.replace("Blue", "Red");
    if (mode === "metadata") changed.data!.future = true;
    if (mode === "shared")
      (
        remote.find((e) => e.kind === "order" && e.id === "note.questions")!
          .data!.blocks as string[]
      ).push("text.start");
    if (mode === "ambiguous")
      for (const map of [base, local, remote]) {
        (
          map.find((e) => e.kind === "order" && e.id === "note.start")!.data!
            .blocks as string[]
        ).push("text.third");
        map.push({
          kind: "block",
          id: "text.third",
          data: { id: "text.third", type: "markdown", source: plain },
          version: 1,
          updatedAt: "",
          deleted: false,
        });
      }
    const result = reconcileSync(base, local, remote);
    expect(result.folded).toEqual([]);
    expect(result.conflicts[0].key).toEqual("block:text.start");
  }
});

it("retains native rows and views instead of overwriting them with a formatted projection", () => {
  const { base, local, remote } = branches();
  const data = {
    type: "markdown",
    id: "text.copy",
    source: plain,
    collection: defaultCollection("table"),
    records: {
      titleKey: "Title",
      fields: [],
      rows: [{ id: "row.sample", title: "Blue sky" }],
    },
  };
  for (const map of [base, local, remote])
    map.find((row) => row.id === "text.copy")!.data = structuredClone(data);
  const result = reconcileSync(base, local, remote);
  expect(result.structuralError).toBeUndefined();
  expect(result.conflicts).toEqual([]);
  expect(result.entities.find((row) => row.id === "text.copy")?.data).toEqual(
    data,
  );
  expect(result.folded[0].remote?.data?.source).toEqual(rich);
  for (const map of [local, remote])
    map.find((row) => row.id === "text.copy")!.data!.records = {
      ...data.records,
      rows: [{ id: "row.sample", title: "Different" }],
    };
  expect(reconcileSync(base, local, remote).conflicts).toHaveLength(1);
});
