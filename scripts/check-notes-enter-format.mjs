import { build, uiFixtureAssetLoaders } from "./ui-fixture-assets.mjs";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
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

async function check({ output }) {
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
    // The collapsed DOM range tracks Chromium's native caret without
    // depending on which phase of the blink cycle a screenshot captures.
    await startBody(
      "<h1>Title</h1><h2>Title</h2><h3>Title</h3><p>abc 正文</p><p>中文</p>",
    );
    await run(async () => {
      const lines = [...document.querySelector(".tiptap").children];
      await document.fonts.ready;
      const sizes = lines.map((line) => {
        const { fontSize, lineHeight } = getComputedStyle(line);
        return fontSize + "/" + lineHeight;
      });
      if (sizes.join() !== "23px/31px,20px/28px,18px/25px,16px/25px,16px/25px")
        throw Error("Unexpected heading and paragraph sizes: " + sizes);
      if (lines[3].getBoundingClientRect().width !== 656)
        throw Error("Wide reading column should fit 41 full-width characters");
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
await writeFile(
  join(output, "main.cjs"),
  `(${check})(${JSON.stringify({ output })});setTimeout(()=>require('electron').app.exit(1),90000);`,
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
