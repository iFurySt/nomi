import {
  documentFromSync,
  syncKey,
  syncMutations,
  equalJSON,
} from "../../../packages/core/src/sync/protocol";
import {
  textPlan,
  resolveFragments,
} from "../../../packages/core/src/sync/review-fragments";
import { reconcileSync } from "../../../packages/core/src/sync/reconcile";

// Only after a definitive version rejection. Lost receipts must replay the
// original request ID. Reconstruct every offline save against its own base.
export function rebase(input) {
  const { base, pending, remote, review, answers } = JSON.parse(input);
  const rows = new Map(base.map((row) => [syncKey(row), row]));
  const cloud = new Map(remote.map((row) => [syncKey(row), row]));
  if (
    !pending.length ||
    rows.size !== base.length ||
    cloud.size !== remote.length ||
    !documentFromSync(base, 1) ||
    !documentFromSync(remote, 1)
  )
    return;
  for (const row of [...base, ...remote]) {
    if (
      !Number.isSafeInteger(row.version) ||
      row.version < 1 ||
      typeof row.deleted !== "boolean" ||
      row.deleted !== (row.data === null)
    )
      return;
    const latest = cloud.get(syncKey(row));
    if (
      !latest ||
      latest.version < row.version ||
      (latest.version === row.version && !equalJSON(latest.data, row.data))
    )
      return;
  }
  for (const batch of pending) {
    if (batch.protocol !== "nomi-sync/v1" || !batch.mutations.length) return;
    for (const change of batch.mutations) {
      const key = syncKey(change);
      if (
        (rows.get(key)?.version ?? 0) !== change.baseVersion ||
        typeof change.deleted !== "boolean" ||
        change.deleted !== (change.data === null)
      )
        return;
      rows.set(key, { ...change, version: change.baseVersion + 1 });
    }
  }
  const local = [...rows.values()]
    .filter((row) => !row.deleted)
    .map(({ kind, id, data }) => ({ kind, id, data }));
  if (!documentFromSync(local, 1)) return;
  const result = reconcileSync(base, local, remote);
  if (result.structuralError || !result.entities.length) return;
  if (review) {
    if (!result.conflicts.length) return;
    const plans = result.conflicts.map(textPlan);
    if (plans.some((p) => !p)) return;
    return JSON.stringify({
      plans: plans.map((p) => ({
        ...p,
        pieces: p.pieces.filter((part) => part.fixed === undefined),
      })),
    });
  }
  if (answers) {
    const rows = new Map(result.entities.map((e) => [syncKey(e), e]));
    for (const block of resolveFragments(result.conflicts, answers))
      rows.set(syncKey(block), block);
    result.entities = [...rows.values()];
    if (!documentFromSync(result.entities, 1)) return;
  } else if (result.conflicts.length) return;
  const mutations = syncMutations(result.entities, remote);
  if (mutations.length > 131072) return;
  return JSON.stringify({ mutations, folded: result.folded });
}
