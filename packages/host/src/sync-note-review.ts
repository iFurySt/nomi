import type {
  CanvasBlock,
  CanvasDocument,
} from "../../core/src/canvas/document";
import { blockAssetIds } from "../../core/src/canvas/embedded-canvas";
import {
  syncMutations,
  stableJSON,
  documentFromSync,
  syncKey,
  type SyncRecord,
  type SyncEntity,
} from "../../core/src/sync/protocol";
import type {
  SyncReviewTarget,
  SyncVersionExcerpt,
} from "../../core/src/sync/settings";
import { reconcileSync } from "../../core/src/sync/reconcile";
import type { SyncConflictBundle } from "./sync-engine";

type Entry = SyncRecord | SyncEntity;
export interface ReviewGroup extends SyncReviewTarget {
  keys: string[];
}
function live(records: Entry[]) {
  return new Map(
    records
      .filter((r) => r.data && !("deleted" in r && r.deleted))
      .map((r) => [syncKey(r), r.data!]),
  );
}

// Only references can make two valid note graphs invalid when combined.
// Unrelated text and metadata still follow the normal three-way merge.
function references(kind: string, data?: Record<string, unknown> | null) {
  if (!data) return null;
  switch (kind) {
    case "note":
      return [
        data.parentId ?? null,
        (data.icon as { asset?: string } | undefined)?.asset ?? null,
      ];
    case "order":
      return data.blocks;
    case "document":
      return data.noteOrder;
    case "board":
      return [data.placements, data.connectors];
    case "block":
      return [data.type, ...blockAssetIds(data as CanvasBlock)];
    default:
      return true;
  }
}
export function noteReviewGroups(
  bundle: Pick<
    SyncConflictBundle,
    "local" | "conflicts" | "structuralError"
  > & { remote: { records: SyncRecord[] } },
): ReviewGroup[] {
  const keys = new Set(bundle.conflicts.map((c) => c.key));
  if (bundle.structuralError) {
    const remote = live(bundle.remote.records);
    for (const change of syncMutations(bundle.local, bundle.remote.records)) {
      const key = syncKey(change);
      if (
        stableJSON(references(change.kind, change.data)) !==
        stableJSON(references(change.kind, remote.get(key)))
      )
        keys.add(key);
    }
  }
  const owners = new Map<string, Set<string>>();
  const titles = new Map<string, string>();
  const own = (key: string, id: string) => {
    if (!owners.has(key)) owners.set(key, new Set());
    owners.get(key)!.add(id);
  };
  for (const records of [bundle.remote.records, bundle.local]) {
    const index = live(records);
    for (const [key, n] of index) {
      if (!key.startsWith("note:")) continue;
      const id = String(n.id);
      titles.set(id, String(n.title || ""));
      own(key, id);
      own("order:" + id, id);
      const icon = n.icon as { asset?: string } | undefined;
      if (icon?.asset) own("asset:" + icon.asset, id);
      for (const b of (index.get("order:" + id)?.blocks ?? []) as string[]) {
        own("block:" + b, id);
        const block = index.get("block:" + b);
        if (block)
          for (const asset of blockAssetIds(block as CanvasBlock))
            own("asset:" + asset, id);
      }
    }
  }
  const groups = new Map<string, ReviewGroup>();
  for (const changedKey of keys) {
    const ids = owners.get(changedKey);
    for (const id of ids?.size ? ids : [undefined]) {
      const key = id ? "note:" + id : "library";
      if (!groups.has(key))
        groups.set(key, {
          key,
          noteId: id,
          title: id ? titles.get(id) : undefined,
          keys: [],
        });
      groups.get(key)!.keys.push(changedKey);
    }
  }
  return [...groups.values()];
}

export function versionExcerpt(
  records: Entry[],
  group: ReviewGroup,
): SyncVersionExcerpt[] {
  const index = live(records);
  if (!group.noteId) {
    const header = [...index].find(([key]) => key.startsWith("document:"))?.[1];
    const order = (header?.noteOrder ?? []) as string[];
    const board = [...index].find(([key]) => key.startsWith("board:"))?.[1] as
      CanvasDocument["board"] | undefined;
    const items: SyncVersionExcerpt[] = [
      { type: "library", text: String(order.length) },
    ];
    if (group.keys.includes("document:" + header?.id))
      for (const id of order)
        items.push({
          type: "title",
          text: String(index.get("note:" + id)?.title || ""),
        });
    if (board)
      items.push({ type: "placements", text: String(board.placements.length) });
    for (const key of group.keys.filter(
      (k) => k.startsWith("asset:") || k.startsWith("block:"),
    )) {
      const item = index.get(key);
      items.push(
        item
          ? {
              type: String(item.type || "file"),
              text: String(item.source ?? item.text ?? item.name ?? ""),
            }
          : { type: "deletedItem" },
      );
    }
    return items;
  }
  const note = index.get("note:" + group.noteId);
  if (!note) return [{ type: "deleted" }];
  const items: SyncVersionExcerpt[] = [];
  const metadata = group.keys.includes("note:" + group.noteId);
  if (metadata) items.push({ type: "title", text: String(note.title || "") });
  if (metadata && note.parentId)
    items.push({
      type: "parent",
      text: String(index.get("note:" + note.parentId)?.title || ""),
    });
  if (metadata && Array.isArray(note.properties)) {
    for (const property of note.properties) {
      if (
        typeof property?.key !== "string" ||
        (typeof property.value !== "string" && !Array.isArray(property.value))
      )
        continue;
      const choices = Array.isArray(property.options)
        ? " (" + property.options.join(" / ") + ")"
        : "";
      items.push({
        type: "property",
        text: property.key + ": " + property.value + choices,
      });
    }
  }
  const icon = note.icon as { value?: string; asset?: string } | undefined;
  if (icon && (metadata || group.keys.includes("asset:" + icon.asset)))
    items.push({
      type: "icon",
      text: icon.value || String(index.get("asset:" + icon.asset)?.name || ""),
    });
  const ids = (index.get("order:" + group.noteId)?.blocks ?? []) as string[];
  for (const id of ids) {
    const b = index.get("block:" + id);
    if (!b) continue;
    if (
      !group.keys.includes("order:" + group.noteId) &&
      !group.keys.includes("block:" + id) &&
      !blockAssetIds(b as CanvasBlock).some((a) =>
        group.keys.includes("asset:" + a),
      )
    )
      continue;
    const asset = index.get("asset:" + b.asset);
    const program = b.program as { title?: string } | undefined;
    items.push({
      type: String(b.type),
      text: String(
        b.source ??
          (b.caption || asset?.name) ??
          b.text ??
          b.title ??
          program?.title ??
          asset?.name ??
          "",
      ),
    });
  }
  if (group.keys.some((k) => k.startsWith("block:") && !index.has(k)))
    items.push({ type: "deletedItem" });
  if (!items.length) items.push({ type: "empty" });
  return items;
}

// A note deleted on one device can leave a block as the only conflicting key.
// Restore or remove its membership together with the reviewed blocks.
export function applyNoteMembership(
  map: Map<string, SyncEntity>,
  group: ReviewGroup,
  source: Entry[],
  documentId: string,
  local: SyncEntity[],
  remote: SyncRecord[],
) {
  const id = group.noteId!;
  const key = "note:" + id;
  const presentOnBoth =
    local.some((r) => syncKey(r) === key) &&
    remote.some((r) => !r.deleted && syncKey(r) === key);
  if (presentOnBoth) return;
  const chosen = live(source);
  const exists = chosen.has(key);
  const copy = (key: string) => {
    const data = chosen.get(key);
    if (!data) return;
    const [kind, id] = key.split(":") as [SyncEntity["kind"], string];
    map.set(key, { kind, id, data });
  };
  if (exists) {
    copy(key);
    copy("order:" + id);
    const icon = chosen.get(key)?.icon as { asset?: string } | undefined;
    if (icon?.asset && !map.has("asset:" + icon.asset))
      copy("asset:" + icon.asset);
    for (const b of (chosen.get("order:" + id)?.blocks as string[]) ?? []) {
      if (!map.has("block:" + b)) copy("block:" + b);
      const block = map.get("block:" + b)?.data as CanvasBlock | undefined;
      if (block)
        for (const asset of blockAssetIds(block))
          if (!map.has("asset:" + asset)) copy("asset:" + asset);
    }
  } else {
    map.delete(key);
    map.delete("order:" + id);
  }
  const header = map.get("document:" + documentId)!;
  const order = header.data.noteOrder as string[];
  if (exists !== order.includes(id)) {
    const next = order.filter((n) => n !== id);
    if (exists) {
      const wanted = chosen.get(syncKey(header))?.noteOrder as string[];
      const following = wanted
        .slice(wanted.indexOf(id) + 1)
        .find((n) => next.includes(n));
      next.splice(following ? next.indexOf(following) : next.length, 0, id);
    }
    map.set(syncKey(header), {
      ...header,
      data: { ...header.data, noteOrder: next },
    });
  }
  if (exists) {
    const board = [...map.values()].find((r) => r.kind === "board")!;
    const data = board.data as CanvasDocument["board"];
    const wanted = chosen.get(syncKey(board)) as
      CanvasDocument["board"] | undefined;
    const present = new Set(data.placements.map((p) => p.id));
    const restored =
      wanted?.placements.filter(
        (p) => p.content === id && !present.has(p.id),
      ) ?? [];
    if (restored.length) {
      const placements = [...data.placements, ...restored];
      const ids = new Set(placements.map((p) => p.id));
      const restoredIds = new Set(restored.map((p) => p.id));
      const connectors =
        wanted?.connectors?.filter(
          (c) =>
            [c.from, c.to].some(
              (e) => e.placement && restoredIds.has(e.placement),
            ) &&
            [c.from, c.to].every((e) => !e.placement || ids.has(e.placement)) &&
            !data.connectors?.some((x) => x.id === c.id),
        ) ?? [];
      map.set(syncKey(board), {
        ...board,
        data: {
          ...data,
          placements,
          ...(connectors.length && {
            connectors: [...(data.connectors ?? []), ...connectors],
          }),
        },
      });
    }
  } else {
    const board = [...map.values()].find((r) => r.kind === "board")!;
    const data = board.data as CanvasDocument["board"];
    const removed = new Set(
      data.placements
        .filter(
          (p) =>
            p.content === id ||
            (group.keys.includes("block:" + p.content) &&
              !map.has("block:" + p.content)),
        )
        .map((p) => p.id),
    );
    if (removed.size)
      map.set(syncKey(board), {
        ...board,
        data: {
          ...data,
          placements: data.placements.filter((p) => !removed.has(p.id)),
          ...(data.connectors && {
            connectors: data.connectors.filter(
              (c) =>
                ![c.from, c.to].some(
                  (e) => e.placement && removed.has(e.placement),
                ),
            ),
          }),
        },
      });
  }
}

// Keep the owning note available while an edit competes with a deletion.
// A block alone can otherwise survive the merge without any note pointing to it.
export function reconcileNotes(
  base: SyncRecord[],
  local: SyncEntity[],
  remote: SyncRecord[],
) {
  const result = reconcileSync(base, local, remote);
  if (!result.conflicts.length) return result;
  const localMap = new Map(local.map((e) => [syncKey(e), e]));
  const remoteMap = new Map(remote.map((e) => [syncKey(e), e]));
  const baseMap = new Map(base.map((e) => [syncKey(e), e]));
  const groups = noteReviewGroups({
    local,
    remote: { records: remote },
    conflicts: result.conflicts,
  }).filter(
    (group) =>
      group.noteId &&
      localMap.has(group.key) !== !!remoteMap.get(group.key)?.data,
  );
  if (!groups.length) return result;
  const map = new Map(result.entities.map((e) => [syncKey(e), e]));
  const conflicts = new Map(result.conflicts.map((c) => [c.key, c]));
  for (const group of groups) {
    const orderKey = "order:" + group.noteId;
    const order = localMap.get(orderKey)?.data ?? remoteMap.get(orderKey)?.data;
    const keys = [
      group.key,
      orderKey,
      ...((order?.blocks as string[]) ?? []).map((id) => "block:" + id),
    ];
    for (const key of keys) {
      if (
        conflicts.has(key) ||
        localMap.has(key) === !!remoteMap.get(key)?.data
      )
        continue;
      conflicts.set(key, {
        key,
        local: localMap.get(key) ?? null,
        remote: remoteMap.get(key) ?? null,
        base: baseMap.get(key) ?? null,
      });
    }
    applyNoteMembership(
      map,
      group,
      local,
      local.find((r) => r.kind === "document")!.id,
      local,
      remote,
    );
  }
  const entities = [...map.values()];
  try {
    documentFromSync(entities, 1);
  } catch {
    return {
      ...result,
      entities,
      conflicts: [...conflicts.values()],
      structuralError: "文稿结构冲突。",
    };
  }
  return {
    entities,
    conflicts: [...conflicts.values()],
    structuralError: undefined,
  };
}
