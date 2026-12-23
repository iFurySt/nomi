import { createCanvasRepository } from "@nomi/platform";
import { createCanvasDocument } from "@nomi/core";
const repo = createCanvasRepository("local-device");
if (!(await repo.load())) {
  const doc = createCanvasDocument();
  doc.notes = [];
  doc.blocks = [];
  doc.assets = [];
  doc.board.placements = [];
  doc.board.connectors = [];
  const prose = "中文 English 内容测试".repeat(45);
  for (let i = 0; i < 1200; i++) {
    const blocks = [];
    for (let j = 0; j < (i === 0 ? 1 : 10); j++) {
      const id = "b." + i + "." + j;
      doc.blocks.push({ id, type: "markdown", source: i ? prose : "正文" });
      blocks.push(id);
    }
    doc.notes.push({
      id: "n." + i,
      title: "测试" + i,
      blocks,
      ...(i % 4 ? { parentId: "n." + (i - (i % 4)) } : {}),
    });
  }
  await repo.save(doc, [], null);
}
await import("./canvas");
