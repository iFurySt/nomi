import { historyDiff } from "./history-diff";
import type { SyncRecord } from "../../core/src/sync/protocol";
import type { NoteChange, NoteHistoryPage } from "../../core/src/sync/settings";

const batch = 12;
const text = (value: unknown) =>
  typeof value === "string" ? value : undefined;
function excerpt(row?: SyncRecord) {
  const data = row?.data;
  return (
    text(data?.source) ??
    text(data?.caption) ??
    text(data?.text) ??
    text(data?.title)
  );
}
function members(row: SyncRecord): string[] {
  const ids = row.data?.blocks;
  if (row.deleted) return [];
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string"))
    throw Error("Invalid historical order");
  return ids;
}

// History timestamps are the time a version was replaced, not when it was created.
// Restrict both sides to membership in this note at that instant.
export async function readNoteHistory(
  records: SyncRecord[],
  id: string,
  cursor: number,
  offset: number,
  fetchHistory: (head: SyncRecord) => Promise<SyncRecord[]>,
): Promise<NoteHistoryPage> {
  const page: NoteHistoryPage = { changes: [], cursor, limited: false };
  const note = records.find(
    (r) => r.kind === "note" && r.id === id && !r.deleted,
  );
  const order = records.find(
    (r) => r.kind === "order" && r.id === id && !r.deleted,
  );
  if (!note || !order) return { ...page, unavailable: "unsynced" };
  async function chain(head: SyncRecord) {
    const rows = [head];
    if (head.version > 1) {
      for (const old of await fetchHistory(head)) {
        if (old.version !== rows.at(-1)!.version - 1) break;
        rows.push(old);
      }
      if (rows.at(-1)!.version > 1) page.limited = true;
    }
    return rows;
  }
  const orders = await chain(order);
  // The current initial order still carries its creation time. A shared block may predate it.
  const created = order.version === 1 ? Date.parse(order.updatedAt) : 0;
  const positions = orders.map(
    (row) => new Map(members(row).map((key, i) => [key, i + 1])),
  );
  const changed = new Set<string>();
  for (let i = 1; i < orders.length; i++) {
    const a = positions[i],
      b = positions[i - 1];
    for (const key of a.keys()) if (!b.has(key)) changed.add(key);
    for (const key of b.keys()) if (!a.has(key)) changed.add(key);
    if (!offset) {
      const previous = [...a.keys()].filter((k) => b.has(k));
      const next = [...b.keys()].filter((k) => a.has(k));
      const moved = next.find((k, n) => k !== previous[n]);
      if (moved)
        page.changes.push({
          at: orders[i].updatedAt,
          action: "move",
          type: "order",
          hunks: [],
          position: b.get(moved),
        });
    }
  }
  if (!offset) {
    const titles = await chain(note);
    for (let i = 1; i < titles.length; i++) {
      const old = titles[i],
        newer = titles[i - 1];
      if (old.deleted || newer.deleted) continue;
      const before = text(old.data?.title),
        after = text(newer.data?.title);
      if (before !== after)
        page.changes.push({
          at: old.updatedAt,
          type: "title",
          action: "edit",
          hunks: historyDiff(before ?? "", after ?? ""),
        });
    }
  }

  const heads = records
    .filter(
      (r) =>
        r.kind === "block" &&
        (changed.has(r.id) || (r.version > 1 && positions[0].has(r.id))),
    )
    .sort(
      (a, b) =>
        Date.parse(b.updatedAt) - Date.parse(a.updatedAt) ||
        a.id.localeCompare(b.id),
    );
  if (offset + batch < heads.length) page.next = offset + batch;
  async function scan(head: SyncRecord) {
    const rows = await chain(head);
    const versions = new Map(rows.slice(1).map((r, i) => [r.updatedAt, i + 1]));
    const times = new Set(versions.keys());
    for (let n = 1; n < orders.length; n++)
      if (positions[n].has(head.id) !== positions[n - 1].has(head.id))
        times.add(orders[n].updatedAt);
    for (const at of times) {
      const time = Date.parse(at);
      if (time < created) continue;
      let pos = 0;
      while (
        pos + 1 < orders.length &&
        Date.parse(orders[pos + 1].updatedAt) > time
      )
        pos++;
      const prev = orders[pos + 1]?.updatedAt === at ? pos + 1 : pos;
      if (pos === orders.length - 1 && orders[pos].version > 1) continue;
      const was = positions[prev].get(head.id),
        now = positions[pos].get(head.id);
      if (!was && !now) continue;
      let index = versions.get(at);
      if (index === undefined) {
        index = 0;
        while (
          index + 1 < rows.length &&
          Date.parse(rows[index + 1].updatedAt) > time
        )
          index++;
        if (index === rows.length - 1 && rows[index].version > 1) continue;
      }
      const old = was ? rows[index] : undefined;
      const newer = now
        ? rows[versions.has(at) ? index - 1 : index]
        : undefined;
      if (old?.deleted || newer?.deleted) continue;
      const action: NoteChange["action"] = !was
        ? "add"
        : !now
          ? "remove"
          : old?.data?.asset !== newer?.data?.asset
            ? "replace"
            : "edit";
      page.changes.push({
        at,
        type: text(newer?.data?.type ?? old?.data?.type) ?? "block",
        position: now ?? was,
        action,
        hunks: historyDiff(excerpt(old) ?? "", excerpt(newer) ?? ""),
      });
    }
  }
  const tasks = heads.slice(offset, offset + batch);
  for (let i = 0; i < tasks.length; i += 3)
    await Promise.all(tasks.slice(i, i + 3).map(scan));
  return page;
}
