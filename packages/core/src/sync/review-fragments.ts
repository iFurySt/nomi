import { textVersions, type TextPiece } from "./merge-text";
import { equalJSON } from "./protocol";
import { conflictVersion, type SyncConflict } from "./reconcile";

export interface TextPlan {
  id: string;
  baseVersion: number;
  version: number;
  pieces: TextPiece[];
}
export type FragmentValues = (string | null)[];

// Never offer a text editor for a dispute about metadata, identity or membership.
export function textPlan(c: SyncConflict): TextPlan | undefined {
  const base = c.base,
    remote = c.remote;
  if (
    base?.kind !== "block" ||
    !base.data ||
    !remote?.data ||
    !c.local?.data ||
    base.version < 1 ||
    remote.version <= base.version
  )
    return;
  const data = [base.data, c.local.data, remote.data];
  if (
    !data.every(
      (d) =>
        d.type === "markdown" &&
        typeof d.source === "string" &&
        !d.records &&
        !d.collection,
    )
  )
    return;
  const a = conflictVersion(c, "local")?.data,
    b = conflictVersion(c, "remote")?.data;
  if (!a || !b || !equalJSON({ ...a, source: null }, { ...b, source: null }))
    return;
  const pieces: TextPiece[] = [];
  const pair = textVersions(
    String(base.data.source),
    String(c.local.data.source),
    String(remote.data.source),
    undefined,
    pieces,
  );
  if (
    pair.local !== a.source ||
    pair.remote !== b.source ||
    pair.local === pair.remote ||
    !pieces.some((p) => p.fixed === undefined)
  )
    return;
  return {
    id: base.id,
    baseVersion: base.version,
    version: remote.version,
    pieces,
  };
}

// A missing run deletes lines. An empty string is one actual blank line.
// Both clients rebuild fixed runs from their trusted baseline at commit.
export function assembleText(plan: TextPlan, values: FragmentValues) {
  if (!Array.isArray(values)) throw Error("缺少冲突选择。");
  const output: string[] = [];
  let i = 0;
  for (const part of plan.pieces) {
    if (part.fixed !== undefined) {
      output.push(part.fixed);
      continue;
    }
    const value = values[i++];
    if (value === null && (part.local === null || part.remote === null))
      continue;
    if (typeof value !== "string" || value.length > 2000000)
      throw Error("冲突片段无效。");
    output.push(value);
  }
  if (i !== values.length) throw Error("冲突片段已变化。");
  return output.join("\n");
}

export function resolveFragments(
  conflicts: SyncConflict[],
  answers: FragmentValues[],
) {
  if (
    !Array.isArray(answers) ||
    !answers.length ||
    conflicts.length !== answers.length
  )
    throw Error("冲突选择无效。");
  return conflicts.map((c, i) => {
    const plan = textPlan(c),
      data = conflictVersion(c, "local")?.data;
    if (!plan || !data) throw Error("冲突内容已变化，请重新查看双方内容。");
    return {
      kind: "block" as const,
      id: plan.id,
      data: { ...data, source: assembleText(plan, answers[i]) },
    };
  });
}
