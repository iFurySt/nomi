import { expect, it } from "vitest";
import { textVersions, type TextPiece } from "./merge-text";
import { assembleText } from "./review-fragments";

it("keeps blank lines distinct from deleted runs when reconstructing either branch", () => {
  const pieces: TextPiece[] = [];
  const pair = textVersions(
    "a\nb\nc\nd\ne",
    "a\nc\n\ne",
    "a\nB\nc\nD\ne",
    undefined,
    pieces,
  );
  const plan = { id: "test", baseVersion: 1, version: 4, pieces };
  const disputes = pieces.filter((p) => p.fixed === undefined);
  expect(disputes.map((p) => p.local)).toEqual([null, ""]);
  expect(assembleText(plan, [null, ""])).toBe(pair.local);
  expect(assembleText(plan, ["B", "D"])).toBe(pair.remote);
  expect(assembleText(plan, [null, "D"])).toBe("a\nc\nD\ne");
  expect(() => assembleText(plan, [null, null])).toThrow();
  expect(() => assembleText(plan, ["B", "D", "extra"])).toThrow();
});
