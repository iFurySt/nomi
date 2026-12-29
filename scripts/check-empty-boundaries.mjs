import { gaps } from "../packages/ui/manuscript-metrics.mjs";
import { build, uiFixtureAssetLoaders } from "./ui-fixture-assets.mjs";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  root = resolve("."),
  report = resolve(".artifacts/empty-boundaries");
await mkdir(report, { recursive: true });
const output = await mkdtemp(join(report, "run-"));
await build({
  entryPoints: ["scripts/fixtures/canvas.tsx"],
  outfile: join(output, "renderer.js"),
  bundle: true,
  format: "iife",
  jsx: "automatic",
  conditions: ["style", "browser"],
  define: { "process.env.NODE_ENV": '"development"' },
  alias: {
    "@nomi/core": resolve("packages/core/src/index.ts"),
    "@nomi/platform": resolve("packages/platform/src/index.ts"),
    react: resolve("apps/web/node_modules/react"),
    "react-dom": resolve("apps/web/node_modules/react-dom"),
  },
  loader: uiFixtureAssetLoaders,
  logLevel: "warning",
});
await writeFile(
  join(output, "index.html"),
  '<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="renderer.css"><body><div id="root"></div><script src="renderer.js"></script></body></html>',
);
async function check({ output, listGap }) {
  const { app, BrowserWindow } = require("electron");
  const assert = require("node:assert/strict");
  const path = require("node:path");
  app.setPath("userData", path.join(output, "profile"));
  await app.whenReady();
  const win = new BrowserWindow({
    width: 1100,
    height: 900,
    show: false,
    webPreferences: { backgroundThrottling: false },
  });
  const js = (fn, arg) =>
    win.webContents.executeJavaScript(`(${fn})(${JSON.stringify(arg)})`);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, arg) => {
    for (let i = 0; i < 180; i++) {
      if (await js(fn, arg)) return;
      await wait(40);
    }
    throw Error("Timed out: " + fn);
  };
  const key = async (keyCode, modifiers = []) => {
    win.webContents.sendInputEvent({ type: "keyDown", keyCode, modifiers });
    win.webContents.sendInputEvent({ type: "keyUp", keyCode, modifiers });
    await wait(90);
  };
  const caret = async (id, end = false) => {
    await js(
      ({ id, end }) => {
        const el = document.querySelector(
          `[data-writing-block="${id}"] .tiptap`,
        );
        el.focus();
        const range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(!end);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
      },
      { id, end },
    );
    await wait(100);
  };
  try {
    await win.loadFile(path.join(output, "index.html"), { hash: "/notes" });
    await until(() => !!document.querySelector('[aria-label="新建文稿"]'));
    await js(() => document.querySelector('[aria-label="新建文稿"]').click());
    await wait(1200);
    await js(async () => {
      const repo = window.canvasFixture.repository("local-device"),
        doc = await repo.load(),
        rev = doc.revision;
      doc.revision++;
      const split = ["**Bold line**", "Plain after Enter", "# 标题", "## 小标题", "正文", "- 列表", "下文", "> 引用", "### 下一节", "说明"];
      const blocks = split.map((source, i) => {
        const id = "split." + i;
        doc.blocks.push({ id, type: "markdown", source });
        return id;
      });
      doc.notes.push({ id: "split.note", title: "Format reset", blocks });
      const lines = [
        "走到海边。",
        "海风吹来。",
        "",
        "- 海边\n- 路口",
        "上行\n下行",
      ];
      doc.notes.push({
        id: "left.note",
        title: "行首移动",
        blocks: lines.map((source, i) => {
          const id = "left." + i;
          doc.blocks.push({ id, type: "markdown", source });
          return id;
        }),
      });
      doc.blocks.push(
        {
          id: "boundary.before",
          type: "markdown",
          source: "Before the interactive block",
        },
        {
          id: "boundary.after",
          type: "markdown",
          source: "After the interactive block",
        },
        { id: "boundary.empty", type: "markdown", source: "" },
        { id: "boundary.peer", type: "markdown", source: "" },
        { id: "boundary.heading", type: "markdown", source: "# " },
        { id: "boundary.paste", type: "markdown", source: "Before\nAfter" },
      );
      doc.notes.push({
        id: "boundary.paste.note",
        title: "Image paste",
        blocks: ["boundary.paste"],
      });
      doc.blocks.push({
        id: "boundary.paragraphs",
        type: "markdown",
        source: "&nbsp;\n\nFollowing text",
      });
      doc.notes.push({
        id: "leading.properties",
        title: "带属性的文稿",
        properties: [
          {
            id: "status",
            key: "Status",
            type: "select",
            value: "In Progress",
            options: ["Draft", "In Progress"],
          },
        ],
        blocks: ["boundary.paragraphs"],
      });
      for (const kind of ["heading", "empty"])
        doc.notes.push({
          id: "leading." + kind,
          title: "Leading " + kind,
          blocks: ["boundary." + kind, "boundary.after"],
        });
      doc.notes.push({
        id: "boundary.note",
        title: "Empty boundary regression",
        blocks: [
          "boundary.before",
          "interactive.temperature",
          "boundary.after",
        ],
      });
      doc.notes.push({
        id: "boundary.single",
        title: "Standalone empty row",
        blocks: [
          "boundary.before",
          "interactive.temperature",
          "boundary.empty",
          "boundary.peer",
        ],
      });
      doc.notes.push({
        id: "boundary.draft",
        title: "Virtual input gaps",
        blocks: ["interactive.temperature"],
      });
      doc.blocks.push({
        id: "boundary.canvas",
        type: "canvas",
        scene: {
          schema: "nomi-document-ir/draft-1",
          id: "boundary.scene",
          title: "Canvas",
          revision: 1,
          notes: [],
          blocks: [],
          assets: [],
          board: { id: "boundary.board", placements: [] },
        },
      });
      doc.blocks.push({
        id: "boundary.link",
        type: "note-reference",
        documentId: doc.id,
        noteId: "boundary.note",
        title: "Note link",
      });
      doc.blocks.push({
        id: "boundary.link2",
        type: "note-reference",
        documentId: doc.id,
        noteId: "boundary.single",
        title: "Second link",
      });
      doc.notes.push({
        id: "boundary.links",
        title: "Navigation links",
        blocks: ["boundary.link", "boundary.link2"],
      });
      for (const [kind, source] of Object.entries({
        nbsp: "&nbsp;",
        invisible: "\u200b",
        trailing: "\u200b",
        blank: "",
      })) {
        const id = "link." + kind;
        doc.blocks.push({ id, type: "markdown", source });
        doc.notes.push({
          id: "leading." + id,
          title: "Links " + kind,
          blocks: [id, "boundary.link"],
        });
      }
      const blob = await window.canvasFixture.image();
      const sha256 = [
        ...new Uint8Array(
          await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()),
        ),
      ]
        .map((x) => x.toString(16).padStart(2, "0"))
        .join("");
      const asset = {
        id: "boundary.asset",
        name: "test.png",
        mime: "image/png",
        bytes: blob.size,
        sha256,
        width: 960,
        height: 540,
      };
      doc.assets.push(asset);
      doc.blocks.push({ id: "boundary.image", type: "image", asset: asset.id });
      doc.blocks.push({
        id: "boundary.prose",
        type: "markdown",
        source: "**abc**\n\nSecond paragraph",
      });
      doc.notes.push({
        id: "boundary.prose.note",
        title: "Image before text",
        blocks: ["boundary.image", "boundary.prose"],
      });
      for (const kind of ["canvas", "image"])
        doc.notes.push({
          id: `boundary.${kind}.note`,
          title: `${kind} boundary`,
          blocks: ["boundary.before", `boundary.${kind}`, "boundary.after"],
        });
      doc.blocks.push(
        {
          id: "nav.wrap",
          type: "markdown",
          source: "Line wrap ".repeat(45).trim(),
        },
        { id: "nav.list", type: "markdown", source: "1. One\n2. Two" },
        { id: "nav.code", type: "markdown", source: "```js\nlet x = 1\n```" },
        {
          id: "nav.table",
          type: "markdown",
          source: "| A | B |\n| --- | --- |\n| C | D |",
        },
        { id: "nav.math", type: "markdown", source: "$$\nx^2\n$$" },
        { id: "nav.bullet", type: "markdown", source: "- Point" },
      );
      doc.notes.push({
        id: "nav.note",
        title: "Keyboard navigation",
        blocks: [
          "nav.wrap",
          "nav.list",
          "boundary.image",
          "interactive.temperature",
          "boundary.canvas",
          "boundary.link",
          "nav.code",
          "nav.table",
          "nav.math",
          "nav.bullet",
          "boundary.after",
        ],
      });
      await repo.save(doc, [{ asset, blob }], rev);
      location.hash = "/notes?note=boundary.note";
    });
    await win.reload();
    await until(
      () =>
        document.querySelector(".writing-title")?.value ===
        "Empty boundary regression",
    );
    await js(() => (location.hash = "/notes?note=split.note"));
    await until(() => document.querySelectorAll(".tiptap").length === 10);
    const splitGaps = await js(() => {
      const rows = [...document.querySelectorAll(".tiptap > :first-child")];
      const box = (node) => node.getBoundingClientRect();
      return rows.slice(1).map((row, i) => box(row).top - box(rows[i]).bottom);
    });
    assert.deepEqual(splitGaps, [16, 24, 10, 8, listGap, listGap, 16, 18, 6]);
    await js(() => (location.hash = "/notes?note=boundary.note"));
    await until(() => !!document.querySelector('[data-writing-block="boundary.before"] .tiptap'));
    const spacing = await js(() => {
      const before = document
        .querySelector(
          '[data-writing-block="boundary.before"] .tiptap > :last-child',
        )
        .getBoundingClientRect();
      const embed = document
        .querySelector('[data-writing-block="interactive.temperature"]')
        .getBoundingClientRect();
      const after = document
        .querySelector(
          '[data-writing-block="boundary.after"] .tiptap > :first-child',
        )
        .getBoundingClientRect();
      return {
        above: embed.top - before.bottom,
        below: after.top - embed.bottom,
      };
    });
    assert(
      Math.abs(spacing.above - spacing.below) < 1,
      JSON.stringify(spacing),
    );
    await caret("boundary.after");
    await key("Enter");
    await key("Up");
    assert.equal(
      await js(
        () =>
          document.querySelector(
            '[data-writing-block="boundary.after"] .tiptap',
          ).childElementCount,
      ),
      2,
    );
    // IME deletion must remain owned by the IME.
    await js(() =>
      document.activeElement.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Backspace",
          bubbles: true,
          cancelable: true,
          isComposing: true,
        }),
      ),
    );
    assert.equal(
      await js(
        () =>
          document.querySelector(
            '[data-writing-block="boundary.after"] .tiptap',
          ).childElementCount,
      ),
      2,
    );
    await key("Backspace");
    assert.equal(
      await js(
        () =>
          document.querySelector(
            '[data-writing-block="boundary.after"] .tiptap',
          ).childElementCount,
      ),
      1,
    );
    await until(() =>
      document
        .querySelector('[data-writing-block="interactive.temperature"]')
        ?.hasAttribute("data-block-selected"),
    );
    assert.equal(
      await js(() => document.activeElement.classList.contains("notes-scroll")),
      true,
    );
    await js(() =>
      document.activeElement.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Backspace",
          repeat: true,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    assert.equal(
      await js(() => document.querySelectorAll(".canvas-interactive").length),
      1,
    );
    await key("Backspace");
    await until(
      () =>
        !document.querySelector(
          '[data-writing-block="interactive.temperature"]',
        ),
    );
    await key("z", ["meta"]);
    await until(
      () =>
        !!document.querySelector(
          '[data-writing-block="interactive.temperature"]',
        ),
    );
    await key("z", ["meta"]);
    await until(
      () =>
        document.querySelector('[data-writing-block="boundary.after"] .tiptap')
          .childElementCount === 2,
    );
    await key("z", ["meta", "shift"]);
    await until(
      () =>
        document.querySelector('[data-writing-block="boundary.after"] .tiptap')
          .childElementCount === 1,
    );
    // A second Backspace at nonempty start must not consume content or the interactive block.
    await caret("boundary.after");
    await key("Backspace");
    assert.equal(
      await js(
        () =>
          document.querySelector(
            '[data-writing-block="boundary.after"] .tiptap',
          ).textContent,
      ),
      "After the interactive block",
    );
    await caret("boundary.before", true);
    await key("Enter");
    await wait(100);
    await key("Delete");
    assert.equal(
      await js(
        () =>
          document.querySelector(
            '[data-writing-block="boundary.before"] .tiptap',
          ).childElementCount,
      ),
      1,
    );
    assert.equal(
      await js(() => document.querySelectorAll(".canvas-interactive").length),
      1,
    );
    await wait(1300);
    await win.reload();
    await until(
      () =>
        document.querySelector('[data-writing-block="boundary.after"] .tiptap')
          ?.childElementCount === 1,
    );
    assert.equal(
      await js(
        () =>
          document.querySelector(
            '[data-writing-block="boundary.before"] .tiptap',
          ).childElementCount,
      ),
      1,
    );
    require("node:fs").writeFileSync(
      path.join(output, "deleted-boundaries.png"),
      (await win.webContents.capturePage()).toPNG(),
    );
    await js(() =>
      document
        .querySelector('[data-writing-block="boundary.after"]')
        .scrollIntoView({ block: "center" }),
    );
    await wait(100);
    require("node:fs").writeFileSync(
      path.join(output, "deleted-trailing-boundary.png"),
      (await win.webContents.capturePage()).toPNG(),
    );
    await js(() => (location.hash = "/notes?note=boundary.single"));
    await until(
      () =>
        !!document.querySelector(
          '[data-writing-block="boundary.empty"] .tiptap',
        ),
    );
    await caret("boundary.empty");
    await key("Backspace");
    await until(
      () => !document.querySelector('[data-writing-block="boundary.empty"]'),
    );
    assert.equal(
      await js(
        () =>
          document
            .querySelector("[data-collapsed-gap]")
            ?.getBoundingClientRect().height,
      ),
      0,
    );
    assert.equal(
      await js(() =>
        document.activeElement?.classList.contains("notes-scroll"),
      ),
      true,
    );
    await key("z", ["meta"]);
    await until(
      () =>
        !!document.querySelector(
          '[data-writing-block="boundary.empty"] .tiptap',
        ),
    );
    await caret("boundary.empty");
    await key("Delete");
    await until(
      () => !document.querySelector('[data-writing-block="boundary.empty"]'),
    );
    await wait(1300);
    const order = await js(
      async () =>
        (
          await window.canvasFixture.repository("local-device").load()
        ).notes.find((n) => n.id === "boundary.single").blocks,
    );
    assert(
      !order.includes("boundary.empty") && !order.includes("boundary.peer"),
    );
    await js(() => (location.hash = "/notes?note=boundary.draft"));
    await until(
      () =>
        document.querySelector(".writing-title")?.value ===
        "Virtual input gaps",
    );
    const gaps = await js(() =>
      [...document.querySelectorAll(".writing-block-markdown")].map(
        (el) => el.dataset.writingBlock,
      ),
    );
    await caret(gaps[0]);
    await key("Delete");
    await caret(gaps[1]);
    await key("Backspace");
    assert.equal(
      await js(
        () =>
          [...document.querySelectorAll("[data-collapsed-gap]")].filter(
            (el) => el.getBoundingClientRect().height === 0,
          ).length,
      ),
      2,
    );
    // Explicitly entering a collapsed input makes writing possible again.
    await caret(gaps[1]);
    await win.webContents.insertText("a");
    await until(() =>
      [...document.querySelectorAll(".tiptap")].some(
        (el) => el.textContent === "a",
      ),
    );
    assert.equal(
      await js(() => document.querySelectorAll(".canvas-interactive").length),
      1,
    );
    for (const kind of ["canvas", "image"]) {
      await js(
        (kind) => (location.hash = `/notes?note=boundary.${kind}.note`),
        kind,
      );
      await until(
        (kind) =>
          document.querySelector(".writing-title")?.value ===
          `${kind} boundary`,
        kind,
      );
      await caret("boundary.after");
      await key("Enter");
      await key("Up");
      await key("Backspace");
      assert.equal(
        await js(
          (kind) =>
            document
              .querySelector(`[data-writing-block="boundary.${kind}"]`)
              ?.hasAttribute("data-block-selected"),
          kind,
        ),
        true,
        kind + " selected",
      );
      if (kind === "image") {
        await js(() =>
          document
            .querySelector("[data-block-selected]")
            .scrollIntoView({ block: "center" }),
        );
        await wait(100);
        require("node:fs").writeFileSync(
          path.join(output, "selected-image-boundary.png"),
          (await win.webContents.capturePage()).toPNG(),
        );
      }
      await key("Backspace");
      assert.equal(
        await js(
          (kind) =>
            !!document.querySelector(`[data-writing-block="boundary.${kind}"]`),
          kind,
        ),
        false,
        kind + " deleted",
      );
      assert.equal(
        await js(
          () =>
            document.querySelector(
              '[data-writing-block="boundary.after"] .tiptap',
            ).textContent,
        ),
        "After the interactive block",
      );
      assert.equal(
        await js(() => {
          const last = document.querySelector('[data-writing-block="boundary.before"] .tiptap > :last-child');
          const first = document.querySelector('[data-writing-block="boundary.after"] .tiptap > :first-child');
          return first.getBoundingClientRect().top - last.getBoundingClientRect().bottom;
        }),
        16,
        kind + " deletion must leave one paragraph gap",
      );
      await key("z", ["meta"]);
      assert.equal(
        await js(
          (kind) =>
            !!document.querySelector(`[data-writing-block="boundary.${kind}"]`),
          kind,
        ),
        true,
        kind + " restored",
      );
    }
    await js(() => (location.hash = "/notes?note=boundary.prose.note"));
    await until(
      () =>
        document.querySelector(".writing-title")?.value === "Image before text",
    );
    const photoState = () => {
      const image = document.querySelector(
        '[data-writing-block="boundary.image"]',
      );
      const text = document.querySelector(
        '[data-writing-block="boundary.prose"] .tiptap',
      );
      return [
        image ? image.hasAttribute("data-block-selected") : null,
        text.querySelector("strong")?.textContent,
        text.lastElementChild?.textContent,
      ];
    };
    await caret("boundary.prose");
    await key("Backspace");
    assert.deepEqual(await js(photoState), [true, "abc", "Second paragraph"]);
    await key("Backspace");
    assert.deepEqual(await js(photoState), [null, "abc", "Second paragraph"]);
    await key("z", ["meta"]);
    assert.deepEqual(await js(photoState), [false, "abc", "Second paragraph"]);
    await caret("boundary.prose");
    await key("Right");
    await key("Backspace");
    assert.deepEqual(await js(photoState), [false, "bc", "Second paragraph"]);
    await key("z", ["meta"]);
    const atTitleEnd = () => {
      const title = document.querySelector(".writing-title");
      return (
        title === document.activeElement &&
        title.selectionStart === title.value.length &&
        title.selectionEnd === title.value.length
      );
    };
    await js(() => (location.hash = "/notes?note=leading.properties"));
    await until(
      () =>
        document.querySelector(".writing-title")?.value === "带属性的文稿" &&
        document
          .querySelector(".property-strip")
          ?.textContent.includes("In Progress"),
    );
    await caret("boundary.paragraphs");
    // One legacy &nbsp; row and one empty source line. Each Backspace
    // removes a single row, preserving the following text.
    assert.equal(
      await js(() => document.querySelector(".tiptap").childElementCount),
      3,
    );
    await key("Backspace");
    assert.equal(
      await js(() => document.querySelector(".tiptap").editor.getHTML()),
      "<p></p><p>Following text</p>",
    );
    await caret("boundary.paragraphs");
    await key("Backspace");
    assert.equal(
      await js(() => document.querySelector(".tiptap").editor.getHTML()),
      "<p>Following text</p>",
    );
    assert(
      await js(atTitleEnd),
      "Backspace must move past the property strip to the title end",
    );
    assert(
      await js(
        () =>
          document.querySelector(".writing-title").value === "带属性的文稿" &&
          document
            .querySelector(".property-strip")
            .textContent.includes("In Progress"),
      ),
    );
    await key("Enter");
    await until(
      () =>
        document.activeElement === document.querySelector(".tiptap") &&
        document.activeElement.editor.state.selection.from === 1,
    );
    for (const kind of ["heading", "empty"]) {
      await js((kind) => (location.hash = "/notes?note=leading." + kind), kind);
      await until(
        (kind) =>
          document.querySelector(".writing-title")?.value === "Leading " + kind,
        kind,
      );
      await caret("boundary." + kind);
      await key("Backspace");
      assert(
        await js(atTitleEnd),
        "Leading " + kind + " must return to the title",
      );
      await key("Enter");
      await until(() => {
        const body = document.querySelector(
          '[data-writing-block="boundary.after"] .tiptap',
        );
        return (
          document.querySelectorAll(".tiptap").length === 1 &&
          document.activeElement === body &&
          body.editor.state.selection.from === 1 &&
          body.textContent === "After the interactive block"
        );
      });
    }
    win.webContents.debugger.attach("1.3");
    await win.webContents.debugger.sendCommand(
      "Emulation.setFocusEmulationEnabled",
      {
        enabled: true,
      },
    );
    await js(() => (location.hash = "/notes?note=left.note"));
    await until(
      () => document.querySelector(".writing-title")?.value === "行首移动",
    );
    const savedBlocks = async (id) => {
      const doc = await window.canvasFixture.repository("local-device").load();
      return doc.notes
        .find((n) => n.id === id)
        .blocks.map((id) => doc.blocks.find((b) => b.id === id));
    };
    const beforeLeft = await js(savedBlocks, "left.note");
    const textPosition = () => {
      const el = document.activeElement;
      const cursor = el.editor?.state.selection.$cursor;
      return [
        el.closest("[data-writing-block]")?.dataset.writingBlock,
        cursor?.parent.textContent,
        cursor?.parentOffset,
      ];
    };
    const leftTo = async (index, text, offset) => {
      await key("Left");
      assert.deepEqual(await js(textPosition), ["left." + index, text, offset]);
    };
    await caret("left.1");
    await js(() => {
      for (const guard of [
        { isComposing: true },
        { shiftKey: true },
        { metaKey: true },
        { altKey: true },
        { ctrlKey: true },
      ])
        document.activeElement.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "ArrowLeft",
            bubbles: true,
            cancelable: true,
            ...guard,
          }),
        );
    });
    assert.deepEqual(await js(textPosition), ["left.1", "海风吹来。", 0]);
    await key("Right", ["shift"]);
    await leftTo(1, "海风吹来。", 0);
    await leftTo(0, "走到海边。", 5);
    await leftTo(0, "走到海边。", 4);
    await js(() => document.activeElement.editor.commands.setTextSelection(1));
    await key("Left");
    assert(await js(atTitleEnd));
    await caret("left.3");
    await leftTo(2, "", 0);
    await leftTo(1, "海风吹来。", 5);
    await caret("left.4", true);
    await leftTo(4, "下行", 1);
    await leftTo(4, "下行", 0);
    await leftTo(4, "上行", 2);
    await caret("left.4");
    await leftTo(3, "路口", 2);
    assert.deepEqual(await js(savedBlocks, "left.note"), beforeLeft);
    console.log(
      "Left arrow PASS: text, selection, IME, shortcuts, title, blank, list and paragraph",
    );
    await js(() => (location.hash = "/notes?note=nav.note"));
    await until(
      () =>
        document.querySelector(".writing-title")?.value ===
        "Keyboard navigation",
    );
    const beforeNav = await js(savedBlocks, "nav.note");
    const position = () => {
      const active = document.activeElement;
      if (active.matches(".writing-title")) return "title";
      if (active.matches(".notes-scroll"))
        return document.querySelector("[data-block-selected]")?.dataset
          .writingBlock;
      return active.closest("[data-writing-block]")?.dataset.writingBlock;
    };
    const step = async (code, expected) => {
      await key(code);
      assert.equal(await js(position), expected, code + " to " + expected);
    };
    await caret("nav.wrap");
    await key("Right");
    await step("Up", "title");
    assert(await js(atTitleEnd));
    await step("Down", "nav.wrap");
    await step("Backspace", "title");
    await step("Delete", "nav.wrap");
    await js(() => {
      document.activeElement.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowUp",
          bubbles: true,
          isComposing: true,
          cancelable: true,
        }),
      );
    });
    assert.equal(await js(position), "nav.wrap");
    await step("Down", "nav.wrap");
    assert(
      await js(() => document.activeElement.editor.state.selection.from > 1),
    );
    await step("Up", "nav.wrap");
    await caret("nav.wrap", true);
    await js(() => getSelection().modify("move", "backward", "lineboundary"));
    await wait(100);
    const wrappedStart = (await js(textPosition))[2];
    assert(wrappedStart > 0);
    await step("Left", "nav.wrap");
    assert.equal((await js(textPosition))[2], wrappedStart - 1);
    await caret("nav.wrap", true);
    await step("Down", "nav.list");
    await key("Right");
    await step("Down", "nav.list");
    assert.equal(
      await js(
        () =>
          document.activeElement.editor.state.selection.$from.parent
            .textContent,
      ),
      "Two",
    );
    const pathDown = [
      "boundary.image",
      "interactive.temperature",
      "boundary.canvas",
      "boundary.link",
      "nav.code",
      "nav.table",
      "nav.table",
      "nav.math",
      "nav.bullet",
      "boundary.after",
    ];
    for (const id of pathDown) await step("Down", id);
    for (const id of pathDown.slice(0, -1).reverse()) await step("Up", id);
    await step("Up", "nav.list");
    assert.equal(
      await js(() => document.querySelectorAll("[data-block-selected]").length),
      0,
    );
    await step("Up", "nav.list");
    await step("Up", "nav.wrap");
    await wait(1000);
    assert.deepEqual(await js(savedBlocks, "nav.note"), beforeNav);
    await js(() => document.querySelector(".asset-image-open").click());
    await until(() => !!document.querySelector(".writing-image-toolbar"));
    await step("Up", "nav.list");
    await until(() => !document.querySelector(".writing-image-toolbar"));
    await js(() => (location.hash = "/notes?note=boundary.prose.note"));
    await until(
      () =>
        document.querySelector(".writing-title")?.value === "Image before text",
    );
    await js(() => document.querySelector(".writing-title").focus());
    await step("Down", "boundary.image");
    await step("Up", "title");
    await step("Down", "boundary.image");
    await step("Down", "boundary.prose");
    await step("Left", "boundary.prose");
    assert.deepEqual(await js(photoState), [false, "abc", "Second paragraph"]);
    await step("Up", "boundary.image");
    await step("Up", "title");
    await win.webContents.insertText("X");
    await until(
      () =>
        document.querySelector(".writing-title").value === "Image before textX",
    );
    await step("Backspace", "title");
    assert.equal(
      await js(() => document.querySelector(".writing-title").value),
      "Image before text",
    );
    console.log(
      "Vertical navigation PASS: title, wrap, lists, embeds, code, math, clicked image",
    );
    await js(() => (location.hash = "/notes?note=boundary.links"));
    await until(() => document.querySelectorAll(".note-link").length === 2);
    const gap = await js(() => {
      const [first, second] = [...document.querySelectorAll(".note-link")].map(
        (link) => link.getBoundingClientRect(),
      );
      return {
        pitch: second.top - first.top,
        space: second.top - first.bottom,
        height: first.height,
        width: first.width,
        rowWidth: document.querySelector(".writing-block-note-reference").clientWidth,
        x: Math.round(first.left + 24),
        y: Math.round((first.bottom + second.top) / 2),
      };
    });
    assert.equal(gap.space, 16, JSON.stringify(gap));
    assert.ok(gap.height <= 30, JSON.stringify(gap));
    assert.ok(gap.width < gap.rowWidth / 2, JSON.stringify(gap));
    win.webContents.sendInputEvent({ type: "mouseMove", x: gap.x, y: gap.y });
    await wait(80);
    for (const type of ["mouseDown", "mouseUp"])
      win.webContents.sendInputEvent({
        type,
        x: gap.x,
        y: gap.y,
        button: "left",
        clickCount: 1,
      });
    await until(() =>
      document.activeElement
        .closest("[data-writing-draft]")
        ?.previousElementSibling?.matches(
          '[data-writing-block="boundary.link"]',
        ),
    );
    await win.webContents.insertText("Between links");
    await until(async () => {
      const doc = await window.canvasFixture.repository("local-device").load();
      const { blocks } = doc.notes.find((n) => n.id === "boundary.links");
      return (
        blocks.length === 3 &&
        blocks[0] === "boundary.link" &&
        blocks[2] === "boundary.link2" &&
        doc.blocks.find((b) => b.id === blocks[1])?.source === "Between links"
      );
    });
    const collapsedBeforeLink = () => {
      const link = document.querySelector(
        '[data-writing-block="boundary.link"]',
      );
      return (
        link?.previousElementSibling?.hasAttribute("data-writing-draft") &&
        link.previousElementSibling.offsetHeight === 0
      );
    };
    for (const kind of ["nbsp", "invisible", "trailing", "blank"]) {
      await js(
        (kind) => (location.hash = "/notes?note=leading.link." + kind),
        kind,
      );
      await until(
        (kind) =>
          document.querySelector(".writing-title")?.value === "Links " + kind,
        kind,
      );
      await caret("link." + kind, kind === "trailing");
      await key("Backspace");
      assert(await js(collapsedBeforeLink), kind + " first line still visible");
      assert(
        await js(atTitleEnd),
        "Backspace before a link must return to the title",
      );
    }
    await until(async () => {
      const doc = await window.canvasFixture.repository("local-device").load();
      return ["nbsp", "invisible", "trailing", "blank"].every((kind) => {
        const note = doc.notes.find((n) => n.id === "leading.link." + kind);
        return (
          note.title === "Links " + kind &&
          note.blocks.length === 1 &&
          note.blocks[0] === "boundary.link"
        );
      });
    });
    await win.reload();
    await until(
      () => document.querySelector(".writing-title")?.value === "Links blank",
    );
    assert(
      await js(collapsedBeforeLink),
      "reopening restored a deleted first line",
    );
    // Enter from the title can still open a fresh paragraph before a link.
    await js(() => document.querySelector(".writing-title").focus());
    await key("Enter");
    await until(
      () =>
        document.activeElement.closest("[data-writing-draft]")?.offsetHeight >
        0,
    );
    await win.webContents.insertText("x");
    await until(
      () =>
        document.querySelector(
          ".writing-block-markdown:not([data-writing-draft]) .tiptap",
        )?.textContent === "x",
    );
    await key("Backspace");
    await key("Backspace");
    await until(collapsedBeforeLink);
    await js(() => document.querySelector(".writing-title").focus());
    await key("Enter");
    await win.webContents.insertText("Retained");
    await until(
      () =>
        document.querySelector(
          ".writing-block-markdown:not([data-writing-draft]) .tiptap",
        )?.textContent === "Retained",
    );
    await until(async () => {
      const doc = await window.canvasFixture.repository("local-device").load();
      const note = doc.notes.find((n) => n.id === "leading.link.blank");
      return (
        note.blocks.length === 2 &&
        note.blocks[1] === "boundary.link" &&
        doc.blocks.find((b) => b.id === note.blocks[0])?.source === "Retained"
      );
    });
    await win.reload();
    await until(
      () =>
        document.querySelector(".writing-block-markdown .tiptap")
          ?.textContent === "Retained",
    );
    // Remove the last remaining link in a separate note. Its former
    // leading draft must now stay visible as the note's only body input.
    await js(() => (location.hash = "/notes?note=leading.link.nbsp"));
    await until(
      () => document.querySelector(".writing-title")?.value === "Links nbsp",
    );
    await js(() => document.querySelector(".writing-title").focus());
    await key("Enter");
    await key("Backspace");
    await until(collapsedBeforeLink);
    assert(await js(atTitleEnd));
    await key("Enter");
    await key("Delete");
    await until(
      () =>
        !!document.querySelector(
          '[data-writing-block="boundary.link"][data-block-selected]',
        ),
    );
    await key("Backspace");
    await until(
      () =>
        !document.querySelector('[data-writing-block="boundary.link"]') &&
        document.querySelectorAll(".tiptap").length === 1 &&
        document.querySelector("[data-writing-draft]")?.offsetHeight > 0,
    );
    await js(() => (location.hash = "/notes?note=boundary.paste.note"));
    await until(
      () =>
        !!document.querySelector(
          '[data-writing-block="boundary.paste"] .tiptap',
        ),
    );
    await js(() => {
      const editor = document.querySelector(
        '[data-writing-block="boundary.paste"] .tiptap',
      );
      editor.focus();
      editor.editor.commands.setTextSelection(1 + "Before".length);
    });
    await key("Enter");
    await until(() => document.querySelectorAll(".tiptap > p").length === 3);
    const pasteImage = async (name) => {
      const transfer = new DataTransfer();
      transfer.items.add(
        new File([await window.canvasFixture.image()], name, {
          type: "image/png",
        }),
      );
      document.activeElement.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: transfer,
          bubbles: true,
          cancelable: true,
        }),
      );
    };
    await js(pasteImage, "paste.png");
    await until(() => !!document.querySelector(".writing-image-line img"));
    const savedPaste = async () => {
      const doc = await window.canvasFixture.repository("local-device").load();
      return doc.notes
        .find((n) => n.id === "boundary.paste.note")
        .blocks.map((id) => {
          const block = doc.blocks.find((b) => b.id === id);
          return block.type === "markdown" ? block.source : block.type;
        });
    };
    await until(async () => {
      const doc = await window.canvasFixture.repository("local-device").load();
      return (
        doc.notes.find((n) => n.id === "boundary.paste.note").blocks.length ===
        3
      );
    });
    assert.deepEqual(await js(savedPaste), ["Before", "image", "After"]);
    assert.deepEqual(
      await js(() =>
        [...document.querySelectorAll(".tiptap > p")].map((p) => p.textContent),
      ),
      ["Before", "After"],
    );
    // Continue in the trailing paragraph, then paste on a Shift+Enter row
    // and again in the draft after the new image.
    await until(() => document.activeElement.textContent === "After");
    await js(() => {
      const editor = document.activeElement.editor;
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    });
    await key("Enter", ["shift"]);
    await until(
      () =>
        !!document.activeElement.querySelector(
          "br:not(.ProseMirror-trailingBreak)",
        ),
    );
    for (const name of ["shift.png", "again.png"]) {
      await js(pasteImage, name);
      await until((file) => {
        const line = document
          .querySelector(`img[alt="${file}"]`)
          ?.closest(".writing-image-line");
        return line?.nextElementSibling?.contains(document.activeElement);
      }, name);
    }
    await until(async () => {
      const doc = await window.canvasFixture.repository("local-device").load();
      return (
        doc.notes.find((n) => n.id === "boundary.paste.note").blocks.length ===
        5
      );
    });
    assert.deepEqual(await js(savedPaste), [
      "Before",
      "image",
      "After",
      "image",
      "image",
    ]);
    const placement = await js(() => {
      const images = [...document.querySelectorAll(".writing-image-line")];
      const box = (el) => el.getBoundingClientRect();
      return {
        names: images.map((line) => line.querySelector("img").alt),
        gap: box(images[2]).top - box(images[1]).bottom,
        expected: parseFloat(
          getComputedStyle(images[1]).getPropertyValue("--prose-image-row-gap"),
        ),
      };
    });
    assert.deepEqual(placement.names, ["paste.png", "shift.png", "again.png"]);
    assert.equal(placement.gap, placement.expected);
    // Clicking an image focuses its preview button, not the marquee selection.
    const imageNames = () =>
      [...document.querySelectorAll(".asset-image-open img")].map((i) => i.alt);
    for (const code of ["Backspace", "Delete"]) {
      const point = await js(() => {
        const image = document.querySelector('img[alt="shift.png"]');
        image.scrollIntoView({ block: "center" });
        const box = image.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      });
      for (const type of ["mousePressed", "mouseReleased"])
        await win.webContents.debugger.sendCommand("Input.dispatchMouseEvent", {
          type,
          ...point,
          button: "left",
          clickCount: 1,
        });
      await until(
        () =>
          document.activeElement.matches(
            '.asset-image-open[aria-pressed="true"]',
          ) &&
          !!document.querySelector(".writing-image-toolbar"),
      );
      await js((key) => {
        for (const guard of [{ repeat: true }, { isComposing: true }])
          document.activeElement.dispatchEvent(
            new KeyboardEvent("keydown", { bubbles: true, key, ...guard }),
          );
      }, code);
      assert.deepEqual(await js(imageNames), placement.names);
      await key(code);
      assert.deepEqual(await js(imageNames), ["paste.png", "again.png"], code);
      assert(await js(() => !document.querySelector(".writing-image-toolbar")));
      await key("z", ["meta"]);
      await until(
        () => document.querySelectorAll(".asset-image-open").length === 3,
      );
      assert.deepEqual(await js(imageNames), placement.names);
    }
    await js(() => document.querySelector(".asset-image-open").click());
    await until(() => !!document.querySelector(".image-add-caption"));
    await js(() => document.querySelector(".image-add-caption").click());
    await until(() => document.activeElement.matches(".asset-caption"));
    await win.webContents.insertText("AB");
    await key("Backspace");
    assert.equal(await js(() => document.activeElement.value), "A");
    assert.equal(
      await js(() => document.querySelectorAll(".asset-image-open").length),
      3,
    );
    console.log(
      "Empty boundaries PASS: title focus across properties, first-line placeholders before links, re-entry after deletion and reload, balanced embed spacing, two-step selection/delete for interactive/canvas/image, repeat guard, leading Backspace, trailing Delete, IME guard, undo/redo, persistence, standalone empty peers, virtual gaps, explicit re-entry, inline break, consecutive image paste and clicked image delete/undo; interactive content preserved",
    );
    app.exit(0);
  } catch (e) {
    console.error(e);
    app.exit(1);
  }
}
await writeFile(
  join(output, "main.cjs"),
  `(${check})(${JSON.stringify({ output, listGap: gaps.list.mac })});setTimeout(()=>require('electron').app.exit(1),60000)`,
);
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const background = require.resolve("./fixtures/background-electron.cjs");
const child = spawn(
  require("electron"),
  [background, join(output, "main.cjs")],
  {
    env,
    stdio: "inherit",
  },
);
process.exitCode = await new Promise((r) => child.on("exit", (c) => r(c ?? 1)));
console.log(output);
