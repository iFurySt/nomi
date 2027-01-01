import { build, uiFixtureAssetLoaders } from "./ui-fixture-assets.mjs";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const require = createRequire(import.meta.url),
  root = fileURLToPath(new URL("../", import.meta.url));
const reports = join(root, ".artifacts/notes-enter-format");
await mkdir(reports, { recursive: true });
const output = await mkdtemp(join(reports, "run-"));
await build({
  absWorkingDir: root,
  entryPoints: ["scripts/fixtures/canvas.tsx"],
  outfile: join(output, "renderer.js"),
  bundle: true,
  format: "iife",
  jsx: "automatic",
  conditions: ["style", "browser"],
  define: { "process.env.NODE_ENV": '"development"' },
  alias: {
    "@nomi/core": join(root, "packages/core/src/index.ts"),
    "@nomi/platform": join(root, "packages/platform/src/index.ts"),
    react: join(root, "apps/web/node_modules/react"),
    "react-dom": join(root, "apps/web/node_modules/react-dom"),
  },
  loader: uiFixtureAssetLoaders,
  logLevel: "warning",
});
await writeFile(
  join(output, "index.html"),
  '<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="renderer.css"><body><div id="root"></div><script src="renderer.js"></script></body></html>',
);

async function check({ output, reading }) {
  const { app, BrowserWindow } = require("electron");
  const { writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  app.setPath("userData", join(output, "profile"));
  app.disableHardwareAcceleration();
  await app.whenReady();
  const win = new BrowserWindow({
    width: 1200,
    height: 900,
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const run = (fn, arg) =>
    win.webContents.executeJavaScript(`(${fn})(${JSON.stringify(arg)})`);
  const assert = (ok, message) => {
    if (!ok) throw Error(message);
  };
  const until = async (fn) => {
    for (let i = 0; i < 150; i++) {
      if (await fn()) return;
      await wait(40);
    }
    throw Error("Timed out");
  };
  const key = async (keyCode, modifiers = []) => {
    for (const type of ["keyDown", "keyUp"])
      win.webContents.sendInputEvent({ type, keyCode, modifiers });
    await wait(70);
  };
  try {
    await win.loadFile(join(output, "index.html"), { hash: "/notes" });
    await until(() =>
      run(() => !!document.querySelector('[aria-label="新建文稿"]')),
    );
    await run(() => document.querySelector('[aria-label="新建文稿"]').click());
    await until(() => run(() => !!document.querySelector(".tiptap")?.editor));
    win.webContents.debugger.attach("1.3");
    await win.webContents.debugger.sendCommand(
      "Emulation.setFocusEmulationEnabled",
      { enabled: true },
    );
    // macOS can clamp even a hidden window to the CI display. Measure the
    // wide reading column in a fixed CSS viewport, as in check-outline.
    await win.webContents.debugger.sendCommand(
      "Emulation.setDeviceMetricsOverride",
      { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false },
    );
    await until(() => run(() => innerWidth === 1200));
    await run(() => {
      const root = document.querySelector(".tiptap");
      const editor = root.editor;
      const hint = (row) => getComputedStyle(row, "::before").content;
      const check = (condition, label) => {
        if (!condition) throw Error(label + " " + root.innerHTML);
      };
      for (let level = 1; level <= 6; level++) {
        const label = "H" + level;
        editor.commands.setContent("<p></p><p>Body</p>", {
          contentType: "html",
        });
        editor.commands.setTextSelection(1);
        editor.view.focus();
        check(!root.querySelector("[data-heading-hint]"), "Body hint");
        editor.commands.setHeading({ level });
        const row = () => root.firstElementChild;
        check(
          row().tagName === label && hint(row()) === JSON.stringify(label),
          "Missing " + label,
        );
        const markdown = editor.getMarkdown();
        check(
          markdown.startsWith("#".repeat(level)) && !markdown.includes(label),
          "Serialized hint",
        );
        root.blur();
        check(hint(row()) === "none", "Blurred heading");
        editor.view.focus();
        editor.commands.setTextSelection(3);
        check(hint(row()) === "none", "Inactive heading");
        editor.commands.setTextSelection({ from: 1, to: 4 });
        check(hint(row()) === "none", "Range selection");
        editor.commands.setTextSelection(1);
        editor.commands.insertContent("字");
        check(hint(row()) === "none", "Populated heading");
        editor.commands.setContent(markdown, { contentType: "markdown" });
        editor.commands.setTextSelection(1);
        check(hint(row()) === JSON.stringify(label), "Reopened " + label);
      }
    });
    const originalTitle = await run(
      () => document.querySelector(".writing-title").value,
    );
    await run(() => {
      const editor = document.querySelector(".tiptap").editor;
      editor.commands.setContent("<h3>调一调右边的温度</h3>", {
        contentType: "html",
      });
      editor.commands.setTextSelection(1);
      editor.view.focus();
    });
    await key("Backspace");
    const boundary = await run(() => {
      const title = document.querySelector(".writing-title");
      const heading = document.querySelector(".tiptap > h3");
      return {
        atTitleEnd:
          title === document.activeElement &&
          title.selectionStart === title.value.length &&
          title.selectionEnd === title.value.length,
        title: title.value,
        body: heading?.textContent,
        gap:
          heading?.getBoundingClientRect().top -
          title.getBoundingClientRect().bottom,
      };
    });
    console.log("Title boundary", boundary);
    assert(
      boundary.atTitleEnd &&
        boundary.title === originalTitle &&
        boundary.body === "调一调右边的温度",
      "Backspace at the first heading must return to the title intact",
    );
    assert(
      boundary.gap === 14,
      "Unexpected title to heading gap: " + boundary.gap,
    );
    await key("Enter");
    assert(
      await run(() => {
        const body = document.querySelector(".tiptap");
        return (
          document.activeElement === body &&
          body.editor.state.selection.from === 1
        );
      }),
      "Enter from the title must return to the start of the body",
    );
    const startBody = async (html) => {
      await run((html) => {
        const editor = document.querySelector(".tiptap").editor;
        editor.commands.setContent(html, { contentType: "html" });
        editor.commands.setTextSelection(1);
        editor.view.focus();
      }, html);
    };
    for (const tag of ["ol", "ul"]) {
      await startBody(`<p>正文</p><${tag}><li>内容</li></${tag}>`);
      await run(() => document.querySelector(".tiptap").editor.commands.focus("end"));
      const measureRow = () => {
        const root = document.querySelector(".tiptap");
        const row = [...root.querySelectorAll("p")].at(-1);
        const body = root.firstElementChild;
        const { fontSize, lineHeight } = getComputedStyle(row);
        return [fontSize, lineHeight, row.getBoundingClientRect().top - body.getBoundingClientRect().top, !!row.closest("li")];
      };
      const positions = [await run(measureRow)];
      await key("Enter");
      positions.push(await run(measureRow));
      await key("Enter");
      positions.push(await run(measureRow));
      await win.webContents.insertText("继续");
      positions.push(await run(measureRow));
      await run(() => {
        const editor = document.querySelector(".tiptap").editor;
        editor.commands.setContent(editor.getMarkdown(), { contentType: "markdown" });
      });
      positions.push(await run(measureRow));
      console.log(tag, JSON.stringify(positions));
      assert(
        positions.every(([font, line, top, inList], index) =>
          font === "15px" && line === "24px" &&
          top === (index === 0 ? 40 : 80) && inList === (index < 2)),
        "List continuation, exit or reopen shifted the row " + tag + JSON.stringify(positions),
      );
    }
    // Indenting the middle item should move only its x coordinate. Verify
    // the real keyboard commands, including an empty first child on reload.
    for (const tag of ["ol", "ul"]) {
      for (const middle of ["123", ""]) {
        await startBody(`<${tag}><li>xzzx</li><li>${middle}</li><li>bb</li></${tag}>`);
        const focusMiddle = () => run(() => {
          const root = document.querySelector(".tiptap");
          const editor = root.editor;
          editor.commands.setTextSelection(editor.view.posAtDOM(root.querySelectorAll("li > p")[1], 0));
          editor.view.focus();
        });
        const checkRows = async (stage, nested, text = middle) => {
          const actual = await run(() => {
            const root = document.querySelector(".tiptap");
            const rows = [...root.querySelectorAll("li > p")];
            const first = rows[0].getBoundingClientRect();
            return rows.map((row) => {
              const rect = row.getBoundingClientRect();
              return [row.textContent, rect.x - first.x, rect.y - first.y, row.parentElement.parentElement.localName];
            });
          });
          const expected = [["xzzx", 0, 0, tag], [text, nested ? 24 : 0, 40, tag], ["bb", 0, 80, tag]];
          assert(JSON.stringify(actual) === JSON.stringify(expected),
            `${stage} ${tag} ${JSON.stringify(actual)}`);
        };
        await focusMiddle();
        await checkRows("initial", false);
        await key("Tab");
        await checkRows("indented", true);
        await key("Tab", ["shift"]);
        await checkRows("outdented", false);
        await key("Tab");
        await run(() => {
          const editor = document.querySelector(".tiptap").editor;
          editor.commands.setContent(editor.getMarkdown(), { contentType: "markdown" });
        });
        await checkRows("reopened", true);
        await focusMiddle();
        await win.webContents.insertText("字");
        await checkRows("typed", true, "字" + middle);
        await key("Tab", ["shift"]);
        await checkRows("restored", false, "字" + middle);
      }
    }
    // A caret-only check misses a jump in text below the empty item.
    for (const tag of ["ol", "ul"]) {
      for (const exit of ["Enter", "Backspace"]) {
        await startBody(`<${tag}><li>CoT</li><li>Latent Space</li><li>LT</li></${tag}><p>123</p>`);
        await run(() => {
          const editor = document.querySelector(".tiptap").editor;
          editor.state.doc.descendants((node, pos) => {
            if (node.isText && node.text === "LT")
              editor.commands.setTextSelection(pos + node.nodeSize);
          });
        });
        const checkPosition = async (stage) => {
          const result = await run(() => {
            const root = document.querySelector(".tiptap");
            const lines = [...root.querySelectorAll("p")].slice(-3);
            const y = lines.map((p) => p.getBoundingClientRect().top);
            return [
              lines[0].textContent, lines[2].textContent,
              y[1] - y[0], y[2] - y[1],
              !!lines[1].closest("li"), lines[1].textContent,
            ];
          });
          const text = stage === "typed" || stage === "reopened" ? "字" : "";
          assert(
            JSON.stringify(result) === JSON.stringify(["LT", "123", 40, 40, stage === "item", text]),
            `${tag} ${exit} ${stage}: ${JSON.stringify(result)}`,
          );
        };
        await key("Enter");
        await checkPosition("item");
        await key(exit);
        await checkPosition("exited");
        await win.webContents.insertText("字");
        await checkPosition("typed");
        await key("Backspace");
        await checkPosition("cleared");
        await win.webContents.insertText("字");
        await run(() => {
          const editor = document.querySelector(".tiptap").editor;
          editor.commands.setContent(editor.getMarkdown(), { contentType: "markdown" });
        });
        await checkPosition("reopened");
      }
    }
    // A reloaded empty item can paint its marker yet have no caret position.
    // Click the row itself, then check both the DOM selection and actual input.
    const emptyItem = await run(() => {
      const root = document.querySelector(".tiptap");
      const editor = root.editor;
      editor.commands.setContent("1. ABC\n2. \n3. ——-", { contentType: "markdown" });
      const items = root.querySelectorAll("li");
      editor.commands.setTextSelection(editor.view.posAtDOM(items[2].firstChild, 0));
      editor.view.focus();
      const rect = items[1].getBoundingClientRect();
      return { x: rect.left + 18, y: rect.top + rect.height / 2 };
    });
    for (const type of ["mousePressed", "mouseReleased"]) {
      await win.webContents.debugger.sendCommand("Input.dispatchMouseEvent", {
        type, ...emptyItem, button: "left", clickCount: 1,
      });
    }
    await wait(100);
    assert(
      await run(() => {
        const root = document.querySelector(".tiptap");
        const item = root.querySelectorAll("li")[1];
        return item.contains(getSelection().focusNode) &&
          root.editor.getMarkdown() === "1. ABC\n2. \n3. ——-";
      }),
      "Clicking the empty second item jumped to the third or lost the marker",
    );
    await win.webContents.insertText("字");
    assert(
      await run(() => document.querySelector(".tiptap").editor.getMarkdown()) ===
        "1. ABC\n2. 字\n3. ——-",
      "The first glyph must go into the clicked item",
    );
    // Soft breaks and paragraph boundaries can coexist in the same note.
    await startBody(
      "<p><strong>Bold line</strong><br>Plain after Enter</p><p>Italic line</p><p>Plain after Enter</p><p></p><p>空行之后</p>",
    );
    const measureFlow = () => {
      const lines = [...document.querySelector(".tiptap").children];
      return lines.map((line, i) => {
        const box = line.getBoundingClientRect();
        return [
          box.height,
          i ? box.top - lines[i - 1].getBoundingClientRect().bottom : 0,
        ];
      });
    };
    const flow = await run(measureFlow);
    console.log("Prose [height, preceding gap]", flow);
    writeFileSync(
      join(output, "prose.png"),
      (await win.webContents.capturePage()).toPNG(),
    );
    assert(
      flow.length === 5 &&
        flow.every(([height, gap], i) => height === (i ? 24 : 48) && gap === (i ? 16 : 0)),
      "Every paragraph including blanks gets one Return gap",
    );
    await win.webContents.debugger.sendCommand(
      "Emulation.setDeviceMetricsOverride",
      {
        width: 390,
        height: 760,
        deviceScaleFactor: 1,
        mobile: false,
      },
    );
    await run(() => (document.documentElement.dataset.theme = "dark"));
    await until(() =>
      run(() =>
        innerWidth === 390 &&
        !!document.querySelector(".sidebar-collapsed .tiptap"),
      ),
    );
    assert(
      JSON.stringify(await run(measureFlow)) === JSON.stringify(flow),
      "Narrow dark view changed the line pitch",
    );
    writeFileSync(
      join(output, "prose-dark.png"),
      (await win.webContents.capturePage()).toPNG(),
    );
    await run(() => (document.documentElement.dataset.theme = "light"));
    await win.webContents.debugger.sendCommand(
      "Emulation.setDeviceMetricsOverride",
      {
        width: 1200,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      },
    );
    await until(() => run(() => innerWidth === 1200));
    // A run of short sentences makes accidental paragraph compression obvious.
    await run((source) => {
      const editor = document.querySelector(".tiptap").editor;
      editor.commands.setContent(source, { contentType: "markdown" });
      editor.view.dom.blur();
    }, reading);
    const sentences = await run(measureFlow);
    assert(
      sentences.length === 17 &&
        sentences.every(
          ([height, gap], i) =>
            height === (i === 15 ? 64 : 24) && gap === (i ? 16 : 0),
        ),
      "Short paragraphs or list items have the wrong pitch " + sentences,
    );
    const crop = await run(async () => {
      await document.fonts.ready;
      const area = document.querySelector(".tiptap").getBoundingClientRect();
      return {
        x: Math.round(area.x) - 8,
        y: Math.round(area.y) - 8,
        width: Math.ceil(area.width) + 16,
        height: Math.ceil(area.height) + 16,
      };
    });
    writeFileSync(
      join(output, "reading.png"),
      (await win.webContents.capturePage(crop)).toPNG(),
    );
    await startBody(
      "<p>上文</p><h2>标题</h2><p>正文</p><ul><li>一</li><li>二</li></ul><p>下文</p><blockquote><p>引用</p></blockquote><p>结尾</p>",
    );
    const gaps = (await run(measureFlow)).map(([, gap]) => gap);
    assert(
      gaps.join() === "0,20,8,16,16,16,16",
      "Unexpected structural gaps " + gaps,
    );
    // The collapsed DOM range tracks Chromium's native caret without
    // depending on which phase of the blink cycle a screenshot captures.
    await startBody(
      "<h1>Title</h1><h2>Title</h2><h3>Title</h3><h4>Title</h4><h5>Title</h5><h6>Title</h6><p>abc 正文</p><p>中文</p>",
    );
    await run(async () => {
      const lines = [...document.querySelector(".tiptap").children];
      await document.fonts.ready;
      const family = "Nomi Spectral Prose";
      for (const el of [document.querySelector(".writing-title"), ...lines]) {
        if (!getComputedStyle(el).fontFamily.startsWith('"' + family + '"'))
          throw Error("Unexpected manuscript font on " + el.tagName);
      }
      for (const style of ["normal", "italic"]) {
        for (const weight of ["400", "700"]) {
          const [face] = await document.fonts.load(
            `${style} ${weight} 15px "${family}"`,
            "Spring",
          );
          if (
            face?.status !== "loaded" ||
            face.style !== style ||
            face.weight !== weight ||
            face.ascentOverride !== "88%" ||
            face.descentOverride !== "20%"
          )
            throw Error(`Unexpected manuscript face: ${style} ${weight}`);
        }
      }
      const sizes = lines.map((line) => {
        const { fontSize, lineHeight } = getComputedStyle(line);
        return fontSize + "/" + lineHeight;
      });
      if (
        sizes.join() !==
        "24px/28px,21px/26px,18px/24px,16px/23px,15px/22px,14px/21px,15px/24px,15px/24px"
      )
        throw Error("Unexpected heading and paragraph sizes: " + sizes);
      const weights = lines.map((line) => getComputedStyle(line).fontWeight);
      if (
        weights.join() !== "700,700,600,600,600,600,400,400" ||
        getComputedStyle(document.querySelector(".writing-title"))
          .fontWeight !== "700"
      )
        throw Error("Unexpected title or heading weights: " + weights);
      if (lines[6].getBoundingClientRect().width !== 656)
        throw Error("Wide reading column should remain 656px");
      for (const line of lines) {
        const range = document.createRange();
        range.setStart(line.firstChild, 1);
        range.collapse(true);
        const height = range.getBoundingClientRect().height;
        const font = parseFloat(getComputedStyle(line).fontSize);
        if (height < font - 1 || height > font * 1.14)
          throw Error(
            line.tagName + " caret height " + height + " for " + font + "px",
          );
      }
    });
    const bodyAtStart = (html) =>
      run((html) => {
        const body = document.querySelector(".tiptap");
        const { selection } = body.editor.state;
        return (
          body.editor.getHTML() === html &&
          body === document.activeElement &&
          selection.empty &&
          selection.from === 1
        );
      }, html);
    const text = "<p>abc</p><p>123</p>";
    for (const tag of ["h1", "h2", "h3", "p"]) {
      const before = "<" + tag + "></" + tag + ">" + text;
      await startBody(before);
      await key("Backspace");
      assert(
        await run(() => {
          const title = document.querySelector(".writing-title");
          return (
            title === document.activeElement &&
            title.selectionStart === title.value.length &&
            title.selectionEnd === title.value.length
          );
        }),
        "Deleting the leading " + tag + " must focus the title end",
      );
      await key("Enter");
      assert(
        await bodyAtStart(text),
        "Empty first " + tag + " was not removed in place",
      );
      if (tag === "h1") {
        await key("z", ["meta"]);
        assert(await bodyAtStart(before), "Undo must restore the empty H1");
        await key("z", ["meta", "shift"]);
        assert(await bodyAtStart(text), "Redo must remove just the empty H1");
      }
    }
    await startBody("<h1></h1>");
    await key("Backspace");
    assert(
      await bodyAtStart("<p></p>"),
      "Keep an editable paragraph in an empty note",
    );
    assert(
      (await run(() => document.querySelector(".writing-title").value)) ===
        originalTitle,
      "Removing an empty first line changed the title",
    );
    // Inspect the real save, not just the live ProseMirror tree. A Return
    // must survive even when the user closes before typing the next line.
    const savedSource = async () => {
      const id = document
        .querySelector(".tiptap")
        .closest("[data-writing-block]").dataset.writingBlock;
      const doc = await window.canvasFixture.repository("local-device").load();
      return doc.blocks.find((block) => block.id === id)?.source;
    };
    // The marker disappears on the second Backspace, the row on the third.
    // Check both the rendered counters and persisted Markdown at each boundary.
    for (const [start, exit] of [[1, "Backspace"], [8, "Enter"]]) {
      const first = start + ". 你好";
      const tail = (start + 1) + ". zzz\n" + (start + 2) + ". 末";
      const blank = first + "\n\n&nbsp;\n\n" + tail;
      const open = async (source, at) => run(({ source, at }) => {
        const root = document.querySelector(".tiptap");
        const editor = root.editor;
        editor.commands.setContent(source, { contentType: "markdown" });
        const row = root.querySelectorAll("p")[1];
        editor.commands.setTextSelection(editor.view.posAtDOM(row, 0) + at);
        editor.view.focus();
      }, { source, at });
      const verify = async (numbers, source, stage) => {
        const state = await run(() => {
          const root = document.querySelector(".tiptap");
          const rows = [...root.querySelectorAll("p")];
          const y = rows[0].getBoundingClientRect().top;
          return {
            source: root.editor.getMarkdown(),
            rows: rows.map((row) => {
              const li = row.closest("li");
              const ol = li?.parentElement;
              const number = ol ? ol.start + [...ol.children].indexOf(li) : null;
              return [number, row.getBoundingClientRect().top - y];
            }),
          };
        });
        assert(
          state.source === source &&
            JSON.stringify(state.rows) === JSON.stringify(numbers.map((n, i) => [n, i * 40])),
          stage + " " + exit + " " + JSON.stringify(state),
        );
      };
      const original = first + "\n" + (start + 1) + ". 4\n" +
        (start + 2) + ". zzz\n" + (start + 3) + ". 末";
      const sequence = [start, start + 1, start + 2, start + 3];
      await open(original, 1);
      await key("Backspace");
      await verify(sequence, original.replace(". 4\n", ". \n"), "empty item");
      await key(exit);
      const split = [start, null, start + 1, start + 2];
      await verify(split, blank, "exit");
      await until(async () => (await run(savedSource)) === blank);
      await open(await run(savedSource), 0);
      await verify(split, blank, "reopened");
      await win.webContents.insertText("字");
      await verify(split, blank.replace("&nbsp;", "字"), "prose");
      await key("Backspace");
      await verify(split, blank, "cleared");
      await key("Backspace");
      await verify([start, start + 1, start + 2], first + "\n" + tail, "joined");
      await key("Enter");
      await verify(sequence, original.replace(". 4\n", ". \n"), "reinserted");
    }
    for (const count of [1, 2, 3]) {
      await startBody("<p>A</p>");
      await run(() =>
        document.querySelector(".tiptap").editor.commands.setTextSelection(2),
      );
      const prefix = "A" + "\n".repeat(count);
      for (let i = 0; i < count; i++) await key("Enter");
      await until(async () => (await run(savedSource)) === prefix);
      const beforeTyping = await run(measureFlow);
      assert(
        beforeTyping.length === count + 1 &&
          beforeTyping.every(([height, gap], i) => height === 24 && gap === (i ? 16 : 0)),
        "Empty lines changed height " + beforeTyping,
      );
      await win.webContents.debugger.sendCommand("Input.insertText", {
        text: "B",
      });
      await until(async () => (await run(savedSource)) === prefix + "B");
      const typed = await run(measureFlow);
      assert(
        JSON.stringify(typed) === JSON.stringify(beforeTyping),
        "Single Return or authored blank has the wrong pitch " + typed,
      );
      const reopened = await run(
        (source) => {
          const editor = document.querySelector(".tiptap").editor;
          editor.commands.setContent(source, {
            contentType: "markdown",
            emitUpdate: false,
          });
          editor.commands.setTextSelection(editor.state.doc.content.size - 2);
          editor.view.focus();
          return {
            lines: [...editor.view.dom.children].map((row) => row.textContent),
            source: editor.getMarkdown(),
          };
        },
        await run(savedSource),
      );
      assert(
        reopened.lines.join("\n") === prefix + "B" &&
          reopened.source === prefix + "B",
        "Return count changed after reopen " + JSON.stringify(reopened),
      );
      assert(
        JSON.stringify(await run(measureFlow)) === JSON.stringify(typed),
        "Reopening moved a line after Return",
      );
      await key("Backspace");
      const joined = "A" + "\n".repeat(count - 1) + "B";
      await until(async () => (await run(savedSource)) === joined);
      console.log(
        "Saved and reopened",
        JSON.stringify(reopened.source),
        "Backspace",
        JSON.stringify(joined),
      );
    }
    const cases = [
      ["bold", "<p><strong>Before</strong></p>"],
      ["italic", "<p><em>Before</em></p>"],
      ["strike", "<p><s>Before</s></p>"],
      ["code", "<p><code>Before</code></p>"],
      ["combined", "<p><strong><em><s>Before</s></em></strong></p>"],
      ["bullet", "<ul><li><p><strong>Before</strong></p></li></ul>"],
      ["ordered", "<ol><li><p><em>Before</em></p></li></ol>"],
      [
        "task",
        '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p><strong>Before</strong></p></li></ul>',
      ],
      ["quote", "<blockquote><p><em>Before</em></p></blockquote>"],
      ["heading", "<h2><em>Before</em></h2>"],
      ["middle", "<p><strong>BeforeSuffix</strong></p>"],
      ["soft break", "<p><strong><em>Before</em></strong></p>", ["shift"]],
    ];
    for (const [name, html, modifiers] of cases) {
      await run((html) => {
        const editor = document.querySelector(".tiptap").editor;
        window.formatEditor = editor;
        editor.commands.setContent(html, { contentType: "html" });
        let caret;
        editor.state.doc.descendants((node, pos) => {
          if (caret === undefined && node.isText) caret = pos + "Before".length;
        });
        editor.commands.setTextSelection(caret);
        editor.view.focus();
      }, html);
      await key("Enter", modifiers);
      await win.webContents.debugger.sendCommand("Input.insertText", {
        text: "Plain",
      });
      const result = await run(() => {
        const text = [];
        window.formatEditor.state.doc.descendants((node) => {
          if (node.isText)
            text.push({
              text: node.text,
              marks: node.marks.map((m) => m.type.name),
            });
        });
        return {
          text,
          html: window.formatEditor.getHTML(),
          active: (
            window.formatEditor.state.storedMarks ??
            window.formatEditor.state.selection.$from.marks()
          ).map((m) => m.type.name),
        };
      });
      assert(
        result.text.some((n) => n.text.includes("Before") && n.marks.length),
        name + ": previous format lost",
      );
      assert(
        result.text.some((n) => n.text.includes("Plain") && !n.marks.length),
        name + ": next line inherits format " + JSON.stringify(result),
      );
      assert(!result.active.length, name + ": active marks remain");
      if (name === "middle")
        assert(
          result.text.some(
            (n) => n.text.includes("Suffix") && n.marks.includes("bold"),
          ),
          "Existing suffix formatting lost",
        );
      if (["bullet", "ordered", "task"].includes(name))
        assert(
          (result.html.match(/<li/g) ?? []).length === 2,
          name + ": list structure lost",
        );
      console.log("Passed " + name);
    }
    writeFileSync(
      join(output, "enter-format.png"),
      (await win.webContents.capturePage()).toPNG(),
    );
    console.log(
      "New lines reset typing formats; existing text and list structure preserved.",
    );
    app.exit(0);
  } catch (e) {
    console.error(e);
    writeFileSync(
      join(output, "failure.png"),
      (await win.webContents.capturePage()).toPNG(),
    );
    app.exit(1);
  }
}
const reading = (
  await readFile(join(root, "packages/ui/fixtures/reading.md"), "utf8")
).trimEnd();
await writeFile(
  join(output, "main.cjs"),
  `(${check})(${JSON.stringify({ output, reading })});setTimeout(()=>require('electron').app.exit(1),90000);`,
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
process.exitCode = await new Promise((resolve) =>
  child.once("exit", (code) => resolve(code ?? 1)),
);
console.log(output);
