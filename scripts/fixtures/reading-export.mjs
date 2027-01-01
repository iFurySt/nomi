import assert from "node:assert/strict";
import { dialog, nativeImage, WebContentsView } from "electron";
import { join } from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { unzipSync, strFromU8 } from "fflate";
import { createHash } from "node:crypto";
import { createCanvasDocument } from "../../packages/core/src/canvas/document";
import { readingFile } from "../../apps/desktop/src/reading-export";

export async function verifyExport({ click, until, capture, js, wc, win }) {
  const dialogSave = dialog.showSaveDialog;
  const file = join(__dirname, "reading.zip");
  const names = [];
  try {
    dialog.showSaveDialog = async (owner, options) => {
      assert.equal(owner, win);
      names.push(options.defaultPath);
      return names.length === 1
        ? { canceled: true }
        : { canceled: false, filePath: file };
    };
    await until('!!document.querySelector(".export-trigger")');
    await click(".export-trigger");
    await until('!!document.querySelector(".export-panel")');
    assert.equal(
      await js('document.querySelector(".export-panel").offsetWidth'),
      278,
    );
    await until('document.activeElement?.value==="epub"');
    await capture("export");
    await click(".export-panel .publish-submit");
    await until(
      'document.querySelector(".export-panel .publish-submit")?.disabled===false',
    );
    assert.deepEqual(names, ["沿河散步的冬日.epub"]);
    await click(".export-panel [role=switch]");
    await click(".export-panel input[value=pdf]");
    assert(
      await js('document.querySelector(".export-panel [role=switch]").checked'),
    );
    await click(".export-panel button[aria-expanded]");
    await until(
      'document.querySelector(".export-details")?.textContent.includes("files/private.txt")',
    );
    await capture("export-details");
    const escape = () => {
      for (const type of ["keyDown", "keyUp"])
        wc.sendInputEvent({ type, keyCode: "Escape" });
    };
    escape();
    await until('!document.querySelector(".export-details")');
    await click(".export-panel input[value=md]");
    await click(".export-panel .publish-submit");
    await until('!document.querySelector(".export-panel")');
    const zip = unzipSync(await readFile(file));
    assert.equal(
      strFromU8(zip["files/private.txt"]),
      "private attachment contents",
    );
    assert.match(
      strFromU8(zip["沿河散步的冬日.md"]),
      /第一班渡船.*files\/private.txt.*沿河继续向北/s,
    );
    await click(".export-trigger");
    await js('document.documentElement.dataset.theme="dark"');
    win.setContentSize(520, 700);
    await capture("export-dark");
    assert(
      await js(
        'Array.from(document.querySelectorAll(".export-panel,.export-panel .publish-footer")).every(e=>e.scrollWidth<=e.clientWidth)',
      ),
    );
    await js(
      'localStorage.setItem("nomi.app-language","en"); window.dispatchEvent(new StorageEvent("storage"))',
    );
    await until(
      'document.querySelector(".export-panel .publish-submit")?.innerText==="Export"',
    );
    assert(
      await js(
        'document.querySelector(".export-panel .publish-footer").scrollWidth<=document.querySelector(".export-panel .publish-footer").clientWidth',
      ),
    );
    await js(
      'localStorage.removeItem("nomi.app-language"); window.dispatchEvent(new StorageEvent("storage"))',
    );
    escape();
    await until('!document.querySelector(".export-panel")');
    await js('document.documentElement.dataset.theme="light"');
    win.setContentSize(1140, 790);
  } finally {
    dialog.showSaveDialog = dialogSave;
  }

  const doc = createCanvasDocument(),
    note = doc.notes[0];
  note.title = "湖边来信 & Lake View";
  doc.blocks[0].source =
    "清晨，第一艘渡船就到了。**Hello, world.**\n\n## 湖边 & 岸上\n\n- [x] 走到湖边\n- [ ] 回家\n\n| Lake | Time |\n| --- | --- |\n| North | 7:15 |\n\n$x^2 + y^2 = 1$";
  const pixels = Buffer.alloc(360 * 120 * 4);
  for (let i = 0; i < 360 * 120; i++) {
    const x = i % 360,
      y = Math.floor(i / 360);
    pixels.writeUInt32LE(
      (x - 250) ** 2 + (y - 34) ** 2 < 19 ** 2
        ? 0xfffff5d7
        : y > 84
          ? 0xffaccac8
          : y > 60 + Math.sin(x / 60) * 22
            ? 0xff355958
            : 0xffefdcc6,
      i * 4,
    );
  }
  const bytes = nativeImage
    .createFromBitmap(pixels, { width: 360, height: 120 })
    .toPNG();
  const meta = {
    id: "asset.lake",
    name: "Lake view.png",
    mime: "image/png",
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
  doc.assets.push(meta);
  doc.blocks.push(
    {
      id: "image.lake",
      type: "image",
      asset: meta.id,
      caption: "北岸，清晨六点。",
      imageCrop: { left: 0.1, right: 0, top: 0, bottom: 0 },
    },
    {
      id: "more",
      type: "markdown",
      source:
        "## 返程\n\n" +
        "沿湖走到 Lake View，雾正慢慢散去。路旁的店铺开始营业。\n\n".repeat(32),
    },
  );
  note.blocks.push("image.lake", "more");
  for (const format of ["epub", "pdf", "html", "md"]) {
    const result = await readingFile(
      doc,
      note.id,
      { format },
      async () => bytes,
    );
    await writeFile(
      join(__dirname, "proof." + (format === "md" ? "zip" : format)),
      result.bytes,
    );
    if (format === "md") {
      const files = unzipSync(result.bytes);
      assert.equal(
        nativeImage
          .createFromBuffer(Buffer.from(files["assets/Lake view.png"]))
          .getSize().width,
        324,
      );
      assert.match(
        strFromU8(files[note.title + ".md"]),
        /assets\/Lake%20view.png/,
      );
    } else if (format === "html") {
      assert.match(strFromU8(result.bytes), /data:image\/png;base64,/);
      const offline = new WebContentsView({
        webPreferences: { sandbox: true, partition: "offline-proof" },
      });
      const page = offline.webContents;
      try {
        await page.session.enableNetworkEmulation({ offline: true });
        await page.loadFile(join(__dirname, "proof.html"));
        assert(
          await page.executeJavaScript(
            'document.fonts.ready.then(()=>document.fonts.check("18px Spectral") && document.images[0]?.naturalWidth===324 && document.querySelector("figcaption")?.textContent==="北岸，清晨六点。")',
          ),
        );
      } finally {
        page.close();
      }
    }
  }

  const svg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><circle cx="20" cy="20" r="10" fill="blue"/></svg>',
  );
  const drawing = {
    ...meta,
    id: "asset.svg",
    name: "drawing.svg",
    mime: "image/svg+xml",
    bytes: svg.length,
    sha256: createHash("sha256").update(svg).digest("hex"),
  };
  doc.assets.push(drawing);
  doc.blocks.push({ id: "file.svg", type: "file", asset: drawing.id });
  note.blocks = ["file.svg"];
  const image = await readingFile(
    doc,
    note.id,
    { format: "md", includeOriginals: false },
    async () => svg,
  );
  const png = unzipSync(image.bytes)["assets/drawing.png"];
  assert.deepEqual(nativeImage.createFromBuffer(Buffer.from(png)).getSize(), {
    width: 100,
    height: 50,
  });
}
