// A short note and a long run of local files and links, with empty insertion
// points between them. No remote requests or access to the user's library.
import { createCanvasDocument, type CanvasBlock } from "@nomi/core";
import { createCanvasRepository, canvasAssetDigest } from "@nomi/platform";

const repo = createCanvasRepository("local-device");
if (!(await repo.load())) {
  const doc = createCanvasDocument();
  const blob = new Blob(["First line\nSecond line"], { type: "text/plain" });
  const asset = {
    id: "perf.file",
    name: "sample.txt",
    mime: blob.type,
    bytes: blob.size,
    sha256: await canvasAssetDigest(blob),
  };
  const blocks: CanvasBlock[] = [];
  for (let i = 0; i < 14; i++) {
    blocks.push(
      { type: "markdown", id: "heading." + i, source: "## Section " + i },
      { type: "file", id: "file.a." + i, asset: asset.id },
      { type: "file", id: "file.b." + i, asset: asset.id },
      {
        type: "markdown",
        id: "link.a." + i,
        source: "https://example.org/a/" + i,
      },
      {
        type: "markdown",
        id: "link.b." + i,
        source: "https://example.org/b/" + i,
      },
    );
  }
  doc.assets = [asset];
  doc.blocks = [{ type: "markdown", id: "short", source: "Short" }, ...blocks];
  doc.notes = [
    { id: "perf.short", title: "Short", blocks: ["short"] },
    { id: "perf.rich", title: "Rich", blocks: blocks.map((block) => block.id) },
  ];
  doc.board.placements = [];
  doc.board.connectors = [];
  await repo.save(doc, [{ asset, blob }], null);
}
await import("./canvas");
