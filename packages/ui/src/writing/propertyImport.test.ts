import { it, expect } from "vitest";
import {
  createCanvasDocument,
  applyCanvasCommands,
  noteProperties,
} from "@nomi/core";
import { propertyImport } from "./propertyImport";

function fixture(source: string) {
  const doc = createCanvasDocument();
  const [parent, note] = doc.notes;
  note.parentId = parent.id;
  const id = note.blocks[0];
  doc.blocks[1] = { id, type: "markdown", source };
  const preview = () =>
    propertyImport(doc, note, noteProperties(doc.notes, note).fields);
  return { doc, parent, note, preview };
}
it("moves only the leading rows in one transaction, reusing inherited options", () => {
  const { doc, parent, note, preview } = fixture(
    "Status: In Progress\r\n**Owner**：Leo\n\n# Heading\n\nUntouched: body",
  );
  parent.properties = [
    {
      id: "phase",
      type: "select",
      key: "Status",
      value: "Done",
      options: ["In Progress", "Done"],
    },
  ];
  const draft = preview()!;
  expect(note.properties).toBeUndefined();
  const next = applyCanvasCommands(doc, doc.revision, draft.commands);
  expect(next.notes[1].properties).toEqual([
    { ...parent.properties[0], value: "In Progress" },
    expect.objectContaining({ key: "Owner", value: "Leo", type: "text" }),
  ]);
  expect(next.blocks[1]).toMatchObject({
    source: "# Heading\n\nUntouched: body",
  });
  expect(next.revision).toBe(doc.revision + 1);
});
it("handles separate leading blocks without modifying a shared block", () => {
  const { doc, parent, note, preview } = fixture("Owner: Leo");
  parent.blocks.push(note.blocks[0]);
  doc.blocks.push({
    type: "markdown",
    id: "more",
    source: "Link: https://example.org\n\nBody",
  });
  note.blocks.push("more");
  const next = applyCanvasCommands(doc, doc.revision, preview()!.commands);
  expect(next.notes[1].blocks).toEqual(["more"]);
  expect(next.blocks[1]).toEqual(doc.blocks[1]);
  expect(next.blocks.at(-1)).toMatchObject({ source: "Body" });
});
it.each([
  "Intro\nStatus: Draft",
  "Status: Draft\nstatus: Ready",
  "https://example.org",
  "- Task: example",
  "\u0060\u0060\u0060\nOwner: Test",
])("leaves ambiguous text alone: %s", (text) =>
  expect(fixture(text).preview()).toBeUndefined(),
);
it("does not overwrite filled fields or incompatible selections", () => {
  const { note, preview } = fixture("Owner: Leo");
  note.properties = [
    { id: "person", key: "Owner", type: "text", value: "Someone" },
  ];
  expect(preview()).toBeUndefined();
  note.properties = [
    {
      id: "person",
      key: "Owner",
      type: "select",
      options: ["Other"],
      value: "",
    },
  ];
  expect(preview()).toBeUndefined();
});
