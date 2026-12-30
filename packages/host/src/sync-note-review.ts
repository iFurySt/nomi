import {
  createCanvasDocument,
  type CanvasBlock,
  type CanvasDocument,
} from "../../core/src/canvas/document";
import { blockAssetIds } from "../../core/src/canvas/embedded-canvas";
import {
  syncMutations,
  stableJSON,
  documentFromSync,
  documentToSync,
  syncKey,
  type SyncRecord,
  type SyncEntity,
} from "../../core/src/sync/protocol";
import type {
  SyncReviewTarget,
  SyncVersionExcerpt,
} from "../../core/src/sync/settings";
import { randomUUID } from "node:crypto";
import { textVersions } from "../../core/src/sync/merge-text";
import { historyDiff } from "./history-diff";
import { conflictVersion, reconcileSync } from "../../core/src/sync/reconcile";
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
  const left = live(bundle.local),
    right = live(bundle.remote.records);
  for (const index of [right, left]) {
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
  for (const group of groups.values()) {
    const a = left.get(group.key),
      b = right.get(group.key);
    if (group.noteId && (!a || !b)) group.reason = "deletion";
    else if (
      group.keys.some(
        (k) => k.startsWith("block:") && left.has(k) !== right.has(k),
      )
    )
      group.reason = "content";
    else if (
      group.keys.some(
        (k) => k.startsWith("document:") || k.startsWith("order:"),
      )
    )
      group.reason = "order";
    else if (group.keys.some((k) => k.startsWith("board:")))
      group.reason = "canvas";
    else if (group.keys.includes(group.key)) {
      if (a?.parentId !== b?.parentId) group.reason = "parent";
      else group.reason = a?.title !== b?.title ? "title" : "properties";
    } else
      group.reason = group.keys.every(
        (k) =>
          left.get(k)?.type === "markdown" && right.get(k)?.type === "markdown",
      )
        ? "text"
        : "content";
  }
  return [...groups.values()];
}

type Index = ReturnType<typeof live>;
type Excerpt = SyncVersionExcerpt;
function blockExcerpt(index: Index, key: string): Excerpt {
  const b = index.get(key);
  if (!b) return { type: "deletedItem" };
  const asset = index.get("asset:" + b.asset);
  const program = b.program as { title?: string } | undefined;
  return {
    type: String(b.type ?? "file"),
    text: String(
      b.source ??
        b.text ??
        b.title ??
        program?.title ??
        b.name ??
        [b.caption, asset?.name].filter(Boolean).join(" · "),
    ),
  };
}

// Only the changed neighborhood is useful, especially for library-sized lists.
function orderExcerpt(
  index: Index,
  key: string,
  orders: string[][],
): Excerpt[] {
  const notes = key.startsWith("document:");
  const ids = index.get(key)?.[notes ? "noteOrder" : "blocks"] as
    string[] | undefined;
  if (!ids?.length) return [{ type: "empty" }];
  const changed = new Set<string>();
  for (const order of orders) {
    const positions = new Map(order.map((id, i) => [id, i]));
    ids.forEach((id, i) => {
      const j = positions.get(id);
      if (
        j === undefined ||
        ids[i - 1] !== order[j - 1] ||
        ids[i + 1] !== order[j + 1]
      )
        changed.add(id);
    });
  }
  const items: Excerpt[] = [];
  let previous = -1;
  ids.forEach((id, i) => {
    if (!changed.has(id)) return;
    if (i > previous + 1) items.push({ type: "gap" });
    const item = notes
      ? { type: "title", text: String(index.get("note:" + id)?.title ?? "") }
      : blockExcerpt(index, "block:" + id);
    const text =
      item.text && item.text.length > 120
        ? item.text.slice(0, 119) + "…"
        : item.text;
    const moved = orders.some((order) => order !== ids && order[i] !== id);
    items.push({
      ...item,
      text,
      position: i + 1,
      parts: moved && text ? ["", text] : undefined,
    });
    previous = i;
  });
  if (previous < ids.length - 1) items.push({ type: "gap" });
  return items;
}

function metadata(index: Index, id: string, keys: Set<string>): Excerpt[] {
  const n = index.get("note:" + id)!;
  const items: Excerpt[] = [];
  if (keys.has("title"))
    items.push({ type: "title", text: String(n.title ?? "") });
  if (keys.has("parentId"))
    items.push(
      n.parentId
        ? {
            type: "parent",
            text: String(index.get("note:" + n.parentId)?.title ?? ""),
          }
        : { type: "root" },
    );
  if (keys.has("icon")) {
    const icon = n.icon as { value?: string; asset?: string } | undefined;
    items.push({
      type: "icon",
      text:
        icon?.value ?? String(index.get("asset:" + icon?.asset)?.name ?? "—"),
    });
  }
  if (keys.has("properties") && Array.isArray(n.properties))
    for (const f of n.properties)
      if (keys.has("property:" + f.id))
        items.push({
          type: "property",
          text:
            f.key +
            " · " +
            (String(f.value) || "—") +
            (f.options?.length ? " (" + f.options.join(" / ") + ")" : ""),
        });
  if (keys.has("collection") || keys.has("indexView"))
    items.push({ type: "collection", text: String(n.indexView ?? "") });
  return items;
}

export function reviewVersions(
  bundle: SyncConflictBundle,
  group: ReviewGroup,
  base: SyncRecord[],
) {
  const local = live(bundle.local),
    remote = live(bundle.remote.records),
    prior = live(base);
  const keys = new Set(group.keys);
  for (const c of bundle.conflicts) {
    if (!keys.has(c.key)) continue;
    for (const [side, index] of [
      ["local", local],
      ["remote", remote],
    ] as const) {
      const value = conflictVersion(c, side)?.data;
      if (value) index.set(c.key, value);
    }
  }
  const a = local.get(group.key),
    b = remote.get(group.key);
  const fields = new Set(
    [...Object.keys(a ?? {}), ...Object.keys(b ?? {})].filter(
      (k) => stableJSON(a?.[k]) !== stableJSON(b?.[k]),
    ),
  );
  if (fields.has("properties")) {
    const props = (n: typeof a) =>
      new Map<string, unknown>(
        Array.isArray(n?.properties) ? n.properties.map((f) => [f.id, f]) : [],
      );
    const l = props(a),
      r = props(b);
    for (const id of new Set([...l.keys(), ...r.keys()]))
      if (stableJSON(l.get(id)) !== stableJSON(r.get(id)))
        fields.add("property:" + id);
  }
  const hasBase = group.keys.some((k) => prior.has(k));
  function preview(index: Index) {
    if (group.noteId && !index.has(group.key)) return [{ type: "deleted" }];
    const out: Excerpt[] = [];
    for (const key of keys) {
      const data = index.get(key);
      if (key.startsWith("block:") || key.startsWith("asset:")) {
        if (
          group.reason === "deletion" &&
          stableJSON((a ? local : remote).get(key)) ===
            stableJSON(prior.get(key))
        )
          continue;
        out.push(blockExcerpt(index, key));
      } else if (key.startsWith("note:") && group.noteId) {
        out.push(...metadata(index, group.noteId, fields));
      } else if (key.startsWith("board:")) {
        const places = (data?.placements ??
          []) as CanvasDocument["board"]["placements"];
        out.push({ type: "placements", text: String(places.length) });
        const other = index === local ? remote : local;
        const compare = new Map(
          ((other.get(key)?.placements ?? []) as typeof places).map((p) => [
            p.id,
            p,
          ]),
        );
        for (const p of places)
          if (stableJSON(p) !== stableJSON(compare.get(p.id)))
            out.push({
              type: "position",
              text: [
                index.get("note:" + p.content)?.title ??
                  blockExcerpt(index, "block:" + p.content).text,
                Math.round(p.x) + ", " + Math.round(p.y),
              ]
                .filter(Boolean)
                .join(" · "),
            });
      } else if (
        group.reason !== "deletion" &&
        !(group.reason === "content" && key.startsWith("order:"))
      ) {
        const order = key.startsWith("document:") ? "noteOrder" : "blocks";
        const orders = [local, remote].map(
          (m) => (m.get(key)?.[order] as string[]) ?? [],
        );
        if (stableJSON(orders[0]) !== stableJSON(orders[1]))
          out.push(...orderExcerpt(index, key, orders));
        else out.push({ type: "title", text: String(data?.title ?? "") });
      }
    }
    return out.length ? out : [{ type: "empty" }];
  }
  const left: Excerpt[] = [],
    right: Excerpt[] = [],
    original: Excerpt[] = [];
  const textOnly =
    group.reason === "text" &&
    group.keys.every((key) => {
      const l = local.get(key),
        r = remote.get(key);
      return (
        l?.source !== r?.source &&
        stableJSON({ ...l, source: "" }) === stableJSON({ ...r, source: "" })
      );
    });
  if (textOnly) {
    for (const key of keys) {
      const l = String(local.get(key)!.source),
        r = String(remote.get(key)!.source);
      const before = prior.get(key)?.source;
      for (const h of historyDiff(l, r)) {
        left.push({
          type: "markdown",
          parts: h.before,
          text: h.before.join(""),
        });
        right.push({
          type: "markdown",
          parts: h.after,
          text: h.after.join(""),
        });
      }
      if (typeof before === "string") {
        const disputed: string[] = [];
        textVersions(before, l, r, disputed);
        for (const text of disputed) original.push({ type: "markdown", text });
      }
    }
  } else {
    // Large order changes can affect thousands of rows. Limit the initial
    // comparison to a neighborhood. The renderer can expand the rest.
    for (const entry of preview(local)) left.push(entry);
    for (const entry of preview(remote)) right.push(entry);
    if (hasBase) for (const entry of preview(prior)) original.push(entry);
  }
  return {
    local: left,
    remote: right,
    base: original.length ? original : undefined,
    allowBoth:
      textOnly &&
      !bundle.structuralError &&
      !!a &&
      !!b &&
      !!group.noteId &&
      group.keys.every((k) =>
        (
          local.get("order:" + group.noteId)?.blocks as string[] | undefined
        )?.includes(k.slice(6)),
      ),
  };
}

export function copyRemoteVersion(
  map: Map<string, SyncEntity>,
  group: ReviewGroup,
  bundle: SyncConflictBundle,
  documentId: string,
) {
  // Duplicate the reconciled note with fresh block IDs. Immutable assets are
  // reusable. Only the reviewed text takes its alternate value.
  const note = map.get(group.key)!,
    order = map.get("order:" + group.noteId)!;
  const remote = new Map(
    bundle.conflicts
      .filter((c) => group.keys.includes(c.key))
      .map((c) => [c.key, conflictVersion(c, "remote")]),
  );
  const id = "note." + randomUUID();
  const blocks = (order.data.blocks as string[]).map((old) => {
    const key = "block:" + old;
    const block = group.keys.includes(key) ? remote.get(key) : map.get(key);
    if (!block?.data) throw Error("文稿内容已变化。");
    const next = "block." + randomUUID();
    map.set("block:" + next, {
      kind: "block",
      id: next,
      data: { ...block.data, id: next },
    });
    return next;
  });
  map.set("note:" + id, {
    kind: "note",
    id,
    data: { ...note.data, id, title: String(note.data.title) + " (2)" },
  });
  map.set("order:" + id, { kind: "order", id, data: { id, blocks } });
  const header = map.get("document:" + documentId)!;
  const ids = [...(header.data.noteOrder as string[])];
  ids.splice(ids.indexOf(group.noteId!) + 1, 0, id);
  map.set(syncKey(header), {
    ...header,
    data: { ...header.data, noteOrder: ids },
  });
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
  // A fresh desktop saved the built-in examples before the user signed in.
  // Match the whole graph, not just IDs. Also covers an old first-join review
  // that never advanced the baseline because of a structural conflict.
  if (!base.length && remote.some((r) => r.kind === "document" && !r.deleted)) {
    const examples = documentToSync(createCanvasDocument());
    if (
      local.length === examples.length &&
      stableJSON(local) === stableJSON(examples)
    )
      return reconcileSync([], [], remote);
  }
  const result = reconcileSync(base, local, remote);
  if (!result.conflicts.length) return result;
  const localMap = new Map(local.map((e) => [syncKey(e), e]));
  const remoteMap = new Map(remote.map((e) => [syncKey(e), e]));
  const baseMap = new Map(base.map((e) => [syncKey(e), e]));
  const groups = noteReviewGroups({
    local,
    remote: { records: remote },
    conflicts: result.conflicts,
  }).filter((group) => group.noteId);
  if (!groups.length) return result;
  const map = new Map(result.entities.map((e) => [syncKey(e), e]));
  const conflicts = new Map(result.conflicts.map((c) => [c.key, c]));
  for (const group of groups) {
    const orderKey = "order:" + group.noteId;
    if (localMap.has(group.key) && remoteMap.get(group.key)?.data) {
      // Editing an individual block while another device removes it must
      // preserve its position, not just an orphaned block in the library.
      const disputed = new Set(
        group.keys
          .filter(
            (k) =>
              k.startsWith("block:") &&
              localMap.has(k) !== !!remoteMap.get(k)?.data,
          )
          .map((k) => k.slice(6)),
      );
      const merged = map.get(orderKey)?.data.blocks as string[] | undefined;
      const l = localMap.get(orderKey),
        r = remoteMap.get(orderKey);
      if (
        !disputed.size ||
        !merged ||
        !l ||
        !r?.data ||
        conflicts.has(orderKey)
      )
        continue;
      const membership = (order: string[]) => {
        const anchors = new Set(merged.filter((id) => !disputed.has(id)));
        const before = new Map<string, string[]>();
        let pending: string[] = [];
        for (const id of order) {
          if (disputed.has(id)) pending.push(id);
          else if (anchors.has(id) && pending.length) {
            before.set(id, pending);
            pending = [];
          }
        }
        return [...anchors]
          .flatMap((id) => (before.get(id) ?? []).concat(id))
          .concat(pending);
      };
      const mine = {
        ...l,
        data: { ...l.data, blocks: membership(l.data.blocks as string[]) },
      };
      const theirs = {
        ...r,
        data: { ...r.data, blocks: membership(r.data.blocks as string[]) },
      };
      if (stableJSON(mine.data) !== stableJSON(theirs.data)) {
        map.set(orderKey, mine);
        conflicts.set(orderKey, {
          key: orderKey,
          base: baseMap.get(orderKey) ?? null,
          local: mine,
          remote: theirs,
        });
      }
      continue;
    }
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
  if (
    conflicts.size === result.conflicts.length &&
    groups.every((g) => localMap.has(g.key) && remoteMap.get(g.key)?.data)
  )
    return result;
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
    ...result,
    entities,
    conflicts: [...conflicts.values()],
    structuralError: undefined,
  };
}
