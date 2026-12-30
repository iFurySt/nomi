import {
  recordSource,
  type CollectionRecords,
} from "../canvas/collection-records";
import { equivalentTable, foldTable } from "./merge-table";
import { textVersions } from "./merge-text";
import {
  documentFromSync,
  portableEntry,
  stableJSON,
  syncKey,
  type SyncEntity,
  type SyncRecord,
} from "./protocol";

export interface SyncConflict {
  key: string;
  base: SyncRecord | null;
  local: SyncEntity | null;
  remote: SyncRecord | null;
}
function content(item: SyncEntity | SyncRecord | undefined) {
  return item && !("deleted" in item && item.deleted)
    ? stableJSON(item.data)
    : null;
}
// Combine independent insertions while preserving the relative order on both devices.
// Deletions and competing moves need their shared ancestor or explicit review.
function joinOrder(ours: string[], theirs: string[], before: string[]) {
  const left = new Set(ours),
    right = new Set(theirs);
  if (before.some((id) => !left.has(id) || !right.has(id))) {
    // Respect independent deletions. Never infer deletion of a moved item.
    const original = new Set(before);
    for (const [side, present] of [
      [ours, left],
      [theirs, right],
    ] as const)
      if (
        stableJSON(side.filter((id) => original.has(id))) !==
        stableJSON(before.filter((id) => present.has(id)))
      )
        return;
    ours = ours.filter((id) => !original.has(id) || right.has(id));
    theirs = theirs.filter((id) => !original.has(id) || left.has(id));
  }
  const anchors = ours.filter((id) => right.has(id));
  const other = theirs.filter((id) => left.has(id));
  if (!same(anchors, other)) {
    // Moves can coexist with an insertion elsewhere, or a second move
    // in a disjoint region. Don't guess between competing destinations.
    if (
      !before.length ||
      before.length !== anchors.length ||
      before.some((id) => !left.has(id) || !right.has(id))
    )
      return;
    const order = [...before];
    const occupied = new Set<number>();
    for (const pointers of [anchors, other]) {
      let first = 0,
        last = before.length - 1;
      while (first <= last && before[first] === pointers[first]) first++;
      while (last >= first && before[last] === pointers[last]) last--;
      for (let k = first; k <= last; k++) {
        if (occupied.has(k)) return;
        occupied.add(k);
        order[k] = pointers[k];
      }
    }
    const common = new Set(before);
    const slots = new Map<string, string[]>();
    const head: string[] = [],
      tail: string[] = [];
    for (const side of [theirs, ours]) {
      let inserted: string[] = [],
        seen = false;
      for (const id of side) {
        if (!common.has(id)) inserted.push(id);
        else {
          if (!seen) for (const value of inserted) head.push(value);
          else if (inserted.length)
            slots.set(id, (slots.get(id) ?? []).concat(inserted));
          seen = true;
          inserted = [];
        }
      }
      for (const id of inserted) tail.push(id);
    }
    return head.concat(
      order.flatMap((id) => (slots.get(id) ?? []).concat(id)),
      tail,
    );
  }
  const result: string[] = [];
  let i = 0,
    j = 0;
  for (const anchor of anchors) {
    while (theirs[j] !== anchor) result.push(theirs[j++]);
    while (ours[i] !== anchor) result.push(ours[i++]);
    result.push(anchor);
    i++;
    j++;
  }
  return result.concat(theirs.slice(j), ours.slice(i));
}

// Match stable item identities so independent placement moves and edits
// of different properties don't force a choice for the whole container.
type Item = { id: string };
function joinItems(before: Item[], ours: Item[], theirs: Item[]) {
  const index = (items: Item[]) =>
    new Map(items.map((item) => [item.id, item]));
  const ids = (items: Item[]) => items.map((item) => item.id);
  const base = index(before),
    local = index(ours),
    remote = index(theirs);
  if (
    base.size !== before.length ||
    local.size !== ours.length ||
    remote.size !== theirs.length
  )
    return;
  const order = joinOrder(ids(ours), ids(theirs), ids(before));
  if (!order) return;
  const merged = new Map<string, Item>();
  for (const id of new Set([
    ...base.keys(),
    ...local.keys(),
    ...remote.keys(),
  ])) {
    const b = base.get(id),
      l = local.get(id),
      r = remote.get(id);
    const chosen = same(b, l) ? r : same(b, r) || same(l, r) ? l : null;
    if (chosen === null) return;
    if (chosen) merged.set(id, chosen);
  }
  if (order.length !== merged.size || order.some((id) => !merged.has(id)))
    return;
  return order.map((id) => merged.get(id)!);
}

type Fields = SyncEntity["data"];
function same(a: unknown, b: unknown) {
  return stableJSON(a) === stableJSON(b);
}

// Collection definitions and their dependent fields stay atomic. Properties
// may change independently when their identities and order stayed stable.
function properties(
  base: unknown,
  l: unknown,
  r: unknown,
  side: "local" | "remote",
) {
  if (!Array.isArray(base) || !Array.isArray(l) || !Array.isArray(r)) return;
  if (
    base.length !== l.length ||
    base.length !== r.length ||
    !base.every((p, i) => p.id === l[i].id && p.id === r[i].id)
  )
    return joinItems(base, l, r);
  return base.map((p, i) =>
    same(p, l[i])
      ? r[i]
      : same(p, r[i])
        ? l[i]
        : side === "local"
          ? l[i]
          : r[i],
  );
}

export function fieldVersions(
  kind: SyncEntity["kind"],
  base: Fields,
  l: Fields,
  r: Fields,
) {
  const markdown =
    kind === "block" &&
    [base, l, r].every(
      (d) => d.type === "markdown" && typeof d.source === "string",
    );
  if (kind !== "note" && !markdown) return;
  const local = { ...l },
    remote = { ...r };
  for (const field of new Set([
    ...Object.keys(base),
    ...Object.keys(l),
    ...Object.keys(r),
  ])) {
    if (same(l[field], r[field])) continue;
    if (
      kind === "note" &&
      field === "editedAt" &&
      typeof l.editedAt === "string" &&
      typeof r.editedAt === "string"
    ) {
      local.editedAt = remote.editedAt =
        l.editedAt > r.editedAt ? l.editedAt : r.editedAt;
      continue;
    }
    const from = same(base[field], l[field])
      ? r
      : same(base[field], r[field])
        ? l
        : undefined;
    if (from) {
      if (Object.hasOwn(from, field))
        local[field] = remote[field] = from[field];
      else {
        delete local[field];
        delete remote[field];
      }
    } else if (
      markdown &&
      field === "source" &&
      !base.records &&
      !l.records &&
      !r.records
    ) {
      const table = equivalentTable(String(l.source), String(r.source));
      if (table) {
        local.source = remote.source = table;
        continue;
      }
      const v = textVersions(
        String(base.source),
        String(l.source),
        String(r.source),
      );
      local.source = v.local;
      remote.source = v.remote;
    } else if (kind === "note" && field === "properties") {
      for (const side of ["local", "remote"] as const) {
        const merged = properties(
          base.properties ?? [],
          l.properties ?? [],
          r.properties ?? [],
          side,
        );
        if (merged) (side === "local" ? local : remote).properties = merged;
      }
    }
  }
  if (markdown && base.records && l.records && r.records) {
    // Treat the generated table and native rows as a single unit. Merge only
    // independent changes to rows under an identical schema.
    const [before, ours, theirs] = [base, l, r].map(
      (x) => x.records as CollectionRecords,
    );
    if (
      [before, ours, theirs].every(
        (v, i) =>
          Array.isArray(v.rows) &&
          Array.isArray(v.fields) &&
          same({ ...before, rows: [] }, { ...v, rows: [] }) &&
          [base, l, r][i].source === recordSource(v),
      )
    ) {
      const rows = joinItems(before.rows, ours.rows, theirs.rows);
      if (rows) {
        const records = { ...before, rows: rows as CollectionRecords["rows"] };
        local.records = remote.records = records;
        local.source = remote.source = recordSource(records);
      }
    }
  }
  return { local, remote };
}

export function conflictVersion(c: SyncConflict, side: "local" | "remote") {
  const chosen = c[side];
  if (!chosen?.data || !c.base?.data || !c.local || !c.remote?.data)
    return chosen;
  const versions = fieldVersions(
    chosen.kind,
    c.base.data,
    c.local.data,
    c.remote.data,
  );
  return versions ? { ...chosen, data: versions[side] } : chosen;
}

function combine(ours: SyncEntity, theirs: SyncRecord, before?: SyncRecord) {
  const remote = theirs.data;
  if (!remote) return;
  if (before?.data) {
    const v = fieldVersions(ours.kind, before.data, ours.data, remote);
    if (v) return same(v.local, v.remote) ? v.local : undefined;
  }
  if (ours.kind === "board" && (!before || before.data)) {
    const { placements, connectors, ...header } = ours.data;
    const { placements: rp, connectors: rc, ...rh } = remote;
    if (stableJSON(header) !== stableJSON(rh)) return;
    const places = joinItems(
      (before?.data?.placements ?? []) as Item[],
      placements as Item[],
      rp as Item[],
    );
    const lines = joinItems(
      (before?.data?.connectors ?? []) as Item[],
      (connectors ?? []) as Item[],
      (rc ?? []) as Item[],
    );
    if (places && lines)
      return {
        ...rh,
        placements: places,
        ...(connectors || rc ? { connectors: lines } : {}),
      };
    return;
  }
  const field =
    ours.kind === "document"
      ? "noteOrder"
      : ours.kind === "order"
        ? "blocks"
        : undefined;
  if (!field) return;
  const { [field]: left, ...lh } = ours.data,
    { [field]: right, ...rh } = remote;
  // On first connection the two desktop/mobile library containers can have different
  // default titles. Individual manuscript titles remain independently versioned.
  if (
    !before &&
    ours.kind === "document" &&
    ["我的画布", "文稿"].includes(String(lh.title))
  )
    lh.title = rh.title;
  let header = rh;
  if (!same(lh, rh)) {
    if (!before?.data) return;
    const { [field]: _order, ...bh } = before.data;
    if (same(bh, rh)) header = lh;
    else if (!same(bh, lh)) return;
  }
  const order = joinOrder(
    left as string[],
    right as string[],
    (before?.data?.[field] ?? []) as string[],
  );
  if (order) return { ...header, [field]: order };
}

/** Three-way, whole-entity reconciliation. Deleted identities remain in the remote baseline. */
export function reconcileSync(
  base: SyncRecord[],
  local: SyncEntity[],
  remote: SyncRecord[],
) {
  const b = new Map(base.map((r) => [syncKey(r), portableEntry(r)]));
  // The board is a singleton. Older desktop and mobile stores use different IDs.
  const cloudBoard =
    !base.length &&
    remote.find((item) => item.kind === "board" && !item.deleted);
  const l = new Map(
    local.map((item) => {
      if (cloudBoard && item.kind === "board" && item.id !== cloudBoard.id)
        item = {
          ...item,
          id: cloudBoard.id,
          data: { ...item.data, id: cloudBoard.id },
        };
      return [syncKey(item), portableEntry(item)];
    }),
  );
  const r = new Map(remote.map((r) => [syncKey(r), portableEntry(r)]));
  const entities: SyncEntity[] = [],
    conflicts: SyncConflict[] = [];
  for (const key of [
    ...new Set([...b.keys(), ...l.keys(), ...r.keys()]),
  ].sort()) {
    const before = b.get(key),
      ours = l.get(key),
      theirs = r.get(key);
    const bc = content(before),
      lc = content(ours),
      rc = content(theirs);
    const localChanged = lc !== bc,
      remoteChanged = rc !== bc;
    // Matching content with a newer tombstone still has to be acknowledged explicitly.
    if (
      localChanged &&
      (remoteChanged || (!before && theirs?.deleted)) &&
      lc !== rc
    ) {
      const merged = ours && theirs && combine(ours, theirs, before);
      if (ours && merged) {
        entities.push({ ...ours, data: merged });
        continue;
      }
      conflicts.push({
        key,
        base: before ?? null,
        local: ours ?? null,
        remote: theirs ?? null,
      });
    }
    const chosen = localChanged ? ours : theirs;
    if (chosen && content(chosen) !== null)
      entities.push({ kind: chosen.kind, id: chosen.id, data: chosen.data! });
  }
  const folded = conflicts.filter((c) => foldTable(c, b, l, r, entities));
  let structuralError: string | undefined;
  try {
    documentFromSync(entities, 1);
  } catch (error) {
    structuralError = error instanceof Error ? error.message : "文稿结构冲突。";
  }
  return {
    entities,
    conflicts: conflicts.filter((c) => !folded.includes(c)),
    structuralError,
    folded,
  };
}
