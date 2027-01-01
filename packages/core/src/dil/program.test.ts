import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  temperatureProgram,
  parseInteractiveProgram,
  hasInteraction,
  initialDilNodes,
  readableInteractiveProgram,
} from "../interactive";
import {
  applyCanvasCommands,
  createCanvasDocument,
  parseCanvasDocument,
} from "../canvas/document";
it("keeps the author source intact from file to document and back", () => {
  const source = readFileSync(
    new URL("../../../../docs/dil/examples/temperature.dil", import.meta.url),
    "utf8",
  );
  expect(source.trim()).toBe(temperatureProgram.source);
  const program = parseInteractiveProgram(source);
  expect(program).toEqual({ source });
  expect(hasInteraction(program)).toBe(true);
  expect(JSON.stringify(initialDilNodes(program))).toContain("66.5");
  const doc = createCanvasDocument(),
    block = doc.blocks.find((b) => b.type === "interactive")!;
  block.program = program;
  expect(parseCanvasDocument(JSON.stringify(doc)).blocks).toContainEqual(block);
});
it("never accepts old definitions or executes host code", () => {
  for (const input of [
    { schema: "nomi-interactive-ir/draft-2", nodes: [] },
    { source: "<card/>", nodes: [] },
    JSON.stringify(temperatureProgram),
    "<script/>",
    '<button onClick={()=>window.open("x")}/>',
    '<card>{GenUI.copy("x")}</card>',
    "{#if false}<iframe/>{/if}",
    "<card>{Array.from({length:513},x=>1)}</card>",
    '<card>{Array.from({length:512},x=>1).join(Array.from({length:512},x=>"a").join(""))}</card>',
  ])
    expect(() => parseInteractiveProgram(input)).toThrow();
});
it("rejects dual-source definitions on document load", () => {
  const doc = createCanvasDocument();
  const b = doc.blocks.find((b) => b.type === "interactive")!;
  Object.assign(b.program, { nodes: [] });
  expect(() => parseCanvasDocument(doc)).toThrow();
});

it.each([
  { schema: "nomi-interactive-ir/draft-1", nodes: [{ component: "Text" }] },
  { source: "<card>{fetch(1)}</card>" },
  { source: "<card><Unknown/></card>" },
  { source: "<card>" },
])(
  "keeps an unreadable stored block inert through unrelated editing",
  (program) => {
    const doc = createCanvasDocument();
    const stored = { id: "unavailable", type: "interactive" as const, program };
    const parsed = parseCanvasDocument({
      ...doc,
      blocks: [...doc.blocks, stored],
    });
    const changed = applyCanvasCommands(parsed, parsed.revision, [
      { type: "set_markdown", id: "text.start", source: "after" },
    ]);
    expect(changed.blocks.at(-1)).toEqual(stored);
    expect(readableInteractiveProgram(program)).toBeUndefined();
    expect(() =>
      applyCanvasCommands(doc, doc.revision, [
        { type: "add_block", block: stored },
      ]),
    ).toThrow();
    expect(() =>
      applyCanvasCommands(doc, doc.revision, [
        {
          type: "set_interactive",
          id: "interactive.temperature",
          program: program as typeof temperatureProgram,
        },
      ]),
    ).toThrow();
  },
);
