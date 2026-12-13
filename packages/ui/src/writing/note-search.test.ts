import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoteSearchIndex } from "./note-search";
import { searchHistory } from "./search-history";
import { canSegmentQuery } from "@nomi/core";

function library(rows: [string, string][]) {
  const notes = rows.map(([title], i) => ({
    id: String(i),
    title,
    blocks: ["b" + i],
  }));
  const blocks = rows.map(([, source], i) => ({
    id: "b" + i,
    type: "markdown" as const,
    source,
  }));
  const index = new NoteSearchIndex();
  index.update({ notes, blocks });
  return { notes, blocks, index };
}

describe("workspace full text", () => {
  it("only offers bounded unspaced Han queries to the optional tokenizer", () => {
    expect(canSegmentQuery("数据库备份")).toBe(true);
    expect(canSegmentQuery("nginx部署")).toBe(true);
    for (const q of [
      "部署",
      "部署 服务",
      "foo.bar",
      "服务/部署",
      "docker",
      "字".repeat(49),
      null,
    ])
      expect(canSegmentQuery(q)).toBe(false);
  });

  it("supplements literal hits with nearby words without changing the index", () => {
    const { notes, blocks, index } = library([
      ["数据库备份", "数据库备份"],
      ["自动备份数据库", ""],
      ["Guide", "数据库\n备份\n如何给数据库定期备份"],
      ["Separate", "数据库\n备份"],
      ["Distant", "数据库" + "内容".repeat(10) + "备份"],
      ["Split", "备份"],
    ]);
    const q = "数据库备份";
    const literal = index.search(notes, q);
    const related = () => index.related(notes, q, ["数据库", "备份"], literal);
    expect(literal.map((m) => m.note.id)).toEqual(["0"]);
    expect(related().map((m) => m.note.id)).toEqual(["1", "2"]);
    expect(related()[1].snippet).toBe("如何给数据库定期备份");
    expect(index.search(notes, q)).toEqual(literal);
    expect(index.search(notes, "数据库 备份")).toHaveLength(5);
    for (const parts of [[], [q], ["数据", "备份"], ["数据", "库", "备份"]])
      expect(index.related(notes, q, parts, literal)).toEqual([]);
    blocks[2].source = "更新";
    index.update({ notes, blocks });
    expect(related().map((m) => m.note.id)).toEqual(["1"]);
  });

  it("checks nearby terms within the selected field even when both fields match", () => {
    const distant = "数据库" + "内容".repeat(10) + "备份";
    const { notes, index } = library([
      ["数据库自动备份", distant],
      [distant, "定期备份生产数据库"],
    ]);
    const related = (scope: "title" | "body") =>
      index.related(
        notes,
        "数据库备份",
        ["数据库", "备份"],
        [],
        undefined,
        scope,
      );
    expect(related("title").map((m) => m.note.id)).toEqual(["0"]);
    expect(related("body").map((m) => m.note.id)).toEqual(["1"]);
    expect(related("body")[0].snippet).toBe("定期备份生产数据库");
  });

  it("restricts mobile searches to the chosen field and keeps matching body snippets", () => {
    const { notes, index } = library([
      ["Info", "Info here"],
      ["Guide", "info"],
      ["Info sheet", ""],
    ]);
    const title = index.search(notes, "info", undefined, "title");
    expect(title.map((hit) => hit.note.id)).toEqual(["0", "2"]);
    const body = index.search(notes, "info", undefined, "body");
    expect(body.map((hit) => hit.note.id).sort()).toEqual(["0", "1"]);
    expect(body.every((hit) => hit.snippet)).toBe(true);
    expect(index.search(notes, "inof", undefined, "body")).toEqual([]);
  });

  it("prefers exact titles to prefixes and body mentions, ignoring Markdown link destinations", () => {
    const { notes, index } = library([
      ["Blog Posts", "[index](https://example.info/info)"],
      ["Travel Planner", "info"],
      ["Personal Information", ""],
      ["Info sheet", "info ".repeat(100)],
      ["Info", ""],
    ]);
    expect(index.search(notes, "  INFO ").map((m) => m.note.title)).toEqual([
      "Info",
      "Info sheet",
      "Personal Information",
      "Travel Planner",
    ]);
    expect(index.search(notes, "index")[0]?.snippet).toBe("index");
  });

  it("uses term frequency, section headings and length, and retains the best passage", () => {
    const { notes, index } = library([
      ["Long", "target " + "filler ".repeat(120)],
      ["Short", "target"],
      ["Heading", "body target\n## **Target**"],
    ]);
    const hits = index.search(notes, "target");
    expect(hits.map((m) => m.note.title)).toEqual(["Heading", "Short", "Long"]);
    expect(hits[0].snippet).toBe("Target");
    expect(hits[0].passage?.blockId).toBe("b2");
  });

  it("matches mixed languages across fields in any order, with a title typo fallback only on misses", () => {
    const { index, notes } = library([
      ["NGINX笔记", "如何部署服务"],
      ["部署", "nginx反代"],
      ["Info", ""],
      ["Other", "inof"],
    ]);
    expect(index.search(notes, " 部署  nginx ")).toHaveLength(2);
    expect(index.search(notes, "nginx 署服")[0]?.note.title).toBe("NGINX笔记");
    expect(index.search(notes, "inof").map((m) => m.note.title)).toEqual([
      "Other",
    ]);
    expect(index.search(notes, "ngnix")[0]?.terms).toEqual(["nginx"]);
    expect(index.search(notes, "ngn")).toEqual([]);
  });

  it("invalidates changed, moved and deleted passages even when ids are reused", () => {
    const { index, notes, blocks } = library([
      ["Old", "before"],
      ["Deleted", "gone"],
    ]);
    blocks[0].source = "after";
    notes[0].title = "New";
    notes.pop();
    index.update({ notes, blocks });
    for (const q of ["old", "before", "gone"])
      expect(index.search(notes, q)).toEqual([]);
    expect(index.search(notes, "after")[0]?.note.title).toBe("New");
    blocks[0].id = "replacement";
    notes[0].blocks = [blocks[0].id];
    index.update({ notes, blocks });
    expect(index.search(notes, "after")[0]?.passage?.blockId).toBe(
      "replacement",
    );
  });
});

describe("local search feedback", () => {
  beforeEach(() => {
    const db = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => db.get(k),
      setItem: (k: string, v: string) => db.set(k, v),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const history = (time = 0) => searchHistory("device", "library", time);

  it("learns a repeated second choice, isolates its scope and lets old habits fade", () => {
    const { index, notes } = library([
      ["Info", ""],
      ["Personal Information", ""],
    ]);
    const first = (at = 0) =>
      index.search(notes, "info", history(at).boosts("info"))[0].note.id;
    history().choose("1", "  INFO ", 1);
    expect(first()).toBe("0");
    history().choose("1", "info", 1);
    history().choose("1", "info", 1);
    expect(first()).toBe("1");
    expect(history().boosts("inf").get("1")!.preference).toBeLessThan(
      history().boosts("info").get("1")!.preference,
    );
    expect(history().boosts("other").size).toBe(0);
    expect(searchHistory("device", "different", 0).boosts("info").size).toBe(0);
    expect(first(180 * 86400000)).toBe("0");
  });
  it("can replace an established favourite without waiting for age decay", () => {
    const { index, notes } = library([
      ["Info", ""],
      ["Personal Information", ""],
    ]);
    for (let i = 0; i < 30; i++) history().choose("0", "info", 0);
    for (let i = 0; i < 10; i++)
      history(10000 * (i + 1)).choose("1", "info", 1);
    expect(
      index.search(notes, "info", history(100000).boosts("info"))[0].note.id,
    ).toBe("1");
  });
  it("can promote a frequently chosen passage without duplicating it", () => {
    const { index, notes } = library([
      ["Info", ""],
      ["Travel", "info"],
    ]);
    for (let i = 0; i < 3; i++) history().choose("1", "info", 1);
    const hits = index.search(notes, "info", history().boosts("info"));
    expect(hits).toHaveLength(2);
    expect(hits[0]).toMatchObject({
      preferred: true,
      snippet: "info",
      note: { title: "Travel" },
    });
  });
  it("discounts a quick correction, rewards sustained reading and bounds prefix and visit bonuses", () => {
    history().choose("a", "info", 0);
    const initial = history().boosts("info").get("a")!.preference;
    history(1000).choose("b", "info", 1);
    expect(history(1000).boosts("info").get("a")!.preference).toBeLessThan(
      initial,
    );
    const chosen = history(1000).boosts("info").get("b")!.preference;
    history(16000).read("b", "info");
    expect(history(16000).boosts("info").get("b")!.preference).toBeGreaterThan(
      chosen,
    );
    for (let i = 0; i < 40; i++) {
      history().visit("c");
      history().choose("c", "info " + i, 2);
    }
    const boost = history().boosts("info").get("c")!;
    expect(boost.visits).toBeLessThan(6);
    expect(boost.preference).toBeLessThan(12);
  });
  it("keeps navigation usable without local storage", () => {
    vi.stubGlobal("localStorage", undefined);
    history().choose("a", "info", 0);
    expect(history().boosts("info").size).toBe(0);
  });
});
