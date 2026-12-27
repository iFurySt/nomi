import { build, uiFixtureAssetLoaders } from "./ui-fixture-assets.mjs";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  root = resolve("."),
  report = resolve(
    process.env.NOMI_SLASH_PRODUCTION
      ? ".artifacts/notes-slash-production"
      : ".artifacts/notes-slash",
  );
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
async function checkSlash({ output, report, entry }) {
  const { app, BrowserWindow } = require("electron");
  const { writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  const assert = require("node:assert/strict");
  app.disableHardwareAcceleration();
  app.setPath("userData", join(output, "profile"));
  await app.whenReady();
  const win = new BrowserWindow({
    width: 1120,
    height: 820,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  const js = (s) => win.webContents.executeJavaScript(s);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (s) => {
    for (let i = 0; i < 150; i++) {
      if (await js(s)) return;
      await wait(30);
    }
    throw Error("Timeout: " + s);
  };
  const key = async (keyCode, modifiers = []) => {
    for (const type of ["keyDown", "keyUp"])
      win.webContents.sendInputEvent({ type, keyCode, modifiers });
    await wait(80);
  };
  const type = async (text) => {
    await win.webContents.insertText(text);
    await wait(100);
  };
  const shot = async (name) => {
    await wait(220);
    writeFileSync(
      join(report, name + ".png"),
      (await win.webContents.capturePage()).toPNG(),
    );
  };
  const reset = async (
    content = { type: "doc", content: [{ type: "paragraph" }] },
  ) => {
    await js(
      `(()=>{window.ed=document.querySelector('.tiptap').editor;ed.commands.setContent(${JSON.stringify(content)});ed.commands.focus('end')})()`,
    );
    await until("document.activeElement === ed.view.dom");
  };
  const command = async (text) => {
    await reset();
    await type(text);
    await until("document.querySelector('.writing-slash-menu')");
  };
  try {
    await win.loadFile(entry, { hash: "/notes" });
    if (process.env.NOMI_SLASH_PRODUCTION) {
      await js('localStorage.setItem("nomi.app-language", "zh-Hans")');
      const loaded = new Promise((resolve) => win.webContents.once("did-finish-load", resolve));
      win.reload();
      await loaded;
    }
    await until("document.querySelector('[aria-label=新建文稿]')");
    await js("document.querySelector('[aria-label=新建文稿]').click()");
    await until("document.querySelector('.tiptap')");
    if (process.env.NOMI_SLASH_MANUAL) {
      win.setTitle("Nomi · Slash menu QA");
      console.log("Manual slash QA ready (isolated profile)");
      return;
    }
    win.webContents.debugger.attach("1.3");
    await win.webContents.debugger.sendCommand(
      "Emulation.setFocusEmulationEnabled",
      { enabled: true },
    );
    await command("/");
    const labels = await js(
      "Array.from(document.querySelectorAll('.writing-slash-menu [role=option]'), el => el.textContent.trim())",
    );
    assert.equal(labels.length, 21);
    assert.ok(labels.includes("画布"));
    assert.ok(labels.includes("文稿集合"));
    await shot("menu-light");
    await key("Down"); // AI → text
    await key("Down"); // text → heading 1
    await key("Return");
    await until("document.querySelector('.tiptap h1')");
    assert.equal(await js("ed.state.doc.textContent"), "");
    await key("z", ["meta"]);
    await until("document.querySelector('.tiptap').textContent==='/'");
    await key("z", ["meta", "shift"]);
    await until("document.querySelector('.tiptap h1')");
    await command("/标题 2");
    await key("Return");
    await until("document.querySelector('.tiptap h2')");
    for (const level of [3, 4, 5, 6]) {
      await command("/h" + level);
      await key("Return");
      await until(`document.querySelector('.tiptap h${level}[data-heading-hint="H${level}"]')`);
    }
    await shot("heading-6");
    await reset();
    await type("######");
    await type(" ");
    await until("document.querySelector('.tiptap h6[data-heading-hint]')");
    await type("小节");
    assert.equal(await js("ed.getMarkdown()"), "###### 小节");
    await command("/todo");
    await key("Return");
    await until("document.querySelector('.tiptap ul[data-type=taskList]')");
    await command("/table");
    await key("Return");
    await until("document.querySelector('.tiptap table')");
    assert.equal(
      await js("document.querySelectorAll('.tiptap table tr').length"),
      3,
    );
    await command("/notfound");
    assert.ok(await js("document.querySelector('.writing-slash-empty')"));
    await key("Escape");
    assert.equal(await js("ed.state.doc.textContent"), "/notfound");
    await type("x");
    assert.equal(
      await js("!!document.querySelector('.writing-slash-menu')"),
      false,
    );
    await reset();
    await type("https://example.com/");
    assert.equal(
      await js("!!document.querySelector('.writing-slash-menu')"),
      false,
    );
    await reset({ type: "doc", content: [{ type: "codeBlock" }] });
    await type("/");
    assert.equal(
      await js("!!document.querySelector('.writing-slash-menu')"),
      false,
    );
    await reset({
      type: "doc",
      content: [
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [{ type: "paragraph" }] }],
        },
      ],
    });
    await type("/");
    assert.deepEqual(
      await js("Array.from(document.querySelectorAll('.writing-slash-menu [role=option]'), el => el.textContent.trim())"),
      ["AI", "文稿"],
    );
    await command("/");
    await key("Up");
    assert.equal(
      await js(
        "document.querySelector('.writing-slash-menu [aria-selected=true]').textContent",
      ),
      "交互块",
    );
    await js("document.documentElement.dataset.theme='dark'");
    await shot("menu-dark");
    await js("document.documentElement.dataset.theme='light'");
    win.setSize(390, 620);
    await until("innerWidth===390");
    await js("ed.view.dom.scrollIntoView({block:'end'})");
    await wait(100);
    assert.ok(
      await js(
        "(()=>{const r=document.querySelector('.writing-slash-menu').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight})()",
      ),
    );
    await shot("menu-narrow");
    win.setSize(1120, 820);
    await until("innerWidth===1120");
    await command("/math");
    await key("Return");
    await until("document.querySelector('.writing-math-popover textarea')");
    await key("Escape");
    await until("!document.querySelector('.writing-math-popover')");
    assert.equal(await js("ed.state.doc.textContent"), "/math");
    // The math popover restores focus after closing. Wait for the editor before IME input.
    await until("!document.querySelector('.writing-math-popover')");
    await command("/");
    await until("document.activeElement === ed.view.dom");
    await win.webContents.debugger.sendCommand("Input.imeSetComposition", {
      text: "biaoti",
      selectionStart: 6,
      selectionEnd: 6,
    });
    await wait(100);
    assert.equal(
      await js("!!document.querySelector('.writing-slash-menu')"),
      false,
    );
    await win.webContents.debugger.sendCommand("Input.imeSetComposition", {
      text: "biao",
      selectionStart: 4,
      selectionEnd: 4,
    });
    await wait(100);
    assert.ok(await js("ed.view.composing"));
    await win.webContents.debugger.sendCommand("Input.insertText", {
      text: "标题",
    });
    await until(
      "document.querySelectorAll('.writing-slash-menu [role=option]').length===6",
    );
    assert.equal(await js("ed.state.doc.textContent"), "/标题");
    await key("Return");
    await until("document.querySelector('.tiptap h1')");
    // Inside prose, the same picker replaces just the command with one atom.
    await reset();
    await type("请先阅读/page");
    await until("document.querySelector('.writing-slash-menu [role=option]')");
    await key("Return");
    await until("document.querySelector('[aria-label=查找文稿]')");
    await js("document.querySelector('.note-reference-result button').click()");
    await until("document.querySelector('.tiptap p .note-reference .note-link')");
    await until("document.activeElement===ed.view.dom");
    await type("，再继续。");
    assert.equal(await js("ed.state.doc.textContent"),"请先阅读，再继续。");
    assert.equal(await js("ed.state.doc.firstChild.child(1).type.name"),"inlineNote");
    const typography = (selector) => js(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      const { fontFamily, fontSize, fontWeight, lineHeight } = getComputedStyle(el);
      return { fontFamily, fontSize, fontWeight, lineHeight };
    })()`);
    const bodyType = await typography(".tiptap p");
    const checkReferenceTools = async () => {
      const controls = await js(`Array.from(
        document.querySelectorAll(".note-reference .attachment-tools :is(a, button, .attachment-rule)"),
        el => el.dataset.mode
      )`);
      assert.deepEqual(controls, ["Inline", "Card"]);
    };
    await checkReferenceTools();
    assert.deepEqual(await typography(".tiptap .note-link-title"), bodyType);
    await shot("inline-note");
    const hover = await js("(()=>{const r=document.querySelector('.tiptap .note-link').getBoundingClientRect();return {x:Math.round(r.left+8),y:Math.round(r.top+r.height/2)}})()");
    win.webContents.sendInputEvent({type:"mouseMove", ...hover});
    await until("getComputedStyle(document.querySelector('.tiptap .attachment-dock')).visibility==='visible'");
    await shot("inline-toolbar");
    await js("document.querySelector('.tiptap .attachment-tools [data-mode=Card]').click()");
    await until("document.querySelector('.tiptap .note-reference-path')");
    await checkReferenceTools();
    await shot("inline-card");
    await js("document.querySelector('.tiptap .attachment-tools [data-mode=Inline]').click()");
    await until("document.querySelector('[data-save-state=saved]')");
    await new Promise((r) => {
      win.webContents.once("did-finish-load", r);
      win.reload();
    });
    await until("document.querySelector('.tiptap p .note-reference .note-link')");
    assert.equal(await js("document.querySelector('.tiptap').editor.state.doc.textContent"),"请先阅读，再继续。");
    await checkReferenceTools();
    // External blocks use the existing replacement transaction and cancellation semantics.
    await js("document.querySelector('[aria-label=新建文稿]').click()");
    await until("document.querySelector('.tiptap')");
    await command("/page");
    await key("Return");
    await until("document.querySelector('[aria-label=查找文稿]')");
    await js("document.querySelector('.note-reference-result button').click()");
    await until("document.querySelector('.writing-block-note-reference')");
    assert.ok(
      await js(
        "!document.querySelector('.writing-article').textContent.includes('/page')",
      ),
    );
    await until("!document.querySelector('[role=dialog]') && document.querySelector('[data-save-state=saved]')");
    const referenceLayout = () => js(`(() => {
      const link = document.querySelector(".writing-article .note-reference");
      return [".note-icon-image", ".note-link-title"].map(selector => {
        const { x, y, width, height } = link.querySelector(selector).getBoundingClientRect();
        return { x, y, width, height };
      });
    })()`);
    const resting = await referenceLayout();
    await checkReferenceTools();
    assert.deepEqual(await typography(".writing-block-note-reference .note-link-title"), bodyType);
    await shot("reference-rest");
    const beside = await js("(()=>{const r=document.querySelector('.writing-block-note-reference').getBoundingClientRect();return {x:Math.round(r.right-32),y:Math.round(r.top+r.height/2)}})()");
    for (const kind of ["mouseDown","mouseUp"])
      win.webContents.sendInputEvent({type:kind,...beside,button:"left",clickCount:1});
    await until("document.activeElement?.matches('.tiptap') && document.activeElement.querySelector('.node-inlineNote') && document.activeElement.editor.state.selection.from===2");
    assert.deepEqual(await typography(".tiptap .note-link-title"), bodyType);
    assert.deepEqual(await referenceLayout(), resting, "Entering edit mode moved the reference");
    await shot("reference-edit");
    await type("继续写");
    await until("document.querySelector('.tiptap p .note-link') && document.querySelector('.tiptap p .note-link').closest('p').textContent.endsWith('继续写')");
    await key("z", ["meta"]);
    await until("document.querySelector('.writing-block-note-reference')");
    await key("z", ["meta"]);
    // Restore focus to the writing area for shared history (picker may have no focus after insert).
    if (await js("!!document.querySelector('.writing-block-note-reference')"))
      await js(
        "document.querySelector('.writing-article').dispatchEvent(new KeyboardEvent('keydown',{key:'z',metaKey:true,bubbles:true}))",
      );
    await until("!document.querySelector('.writing-block-note-reference')");
    await until("document.querySelector('[data-save-state=saved]')");
    await new Promise((r) => {
      win.webContents.once("did-finish-load", r);
      win.reload();
    });
    await until("document.querySelector('.tiptap')?.textContent==='/page'");
    await reset();
    await js(`(() => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", "https://example.org/notes");
      ed.view.dom.dispatchEvent(new ClipboardEvent("paste", {
        bubbles: true, cancelable: true, clipboardData,
      }));
    })()`);
    await until("document.querySelector('.pv-link [data-mode=Inline]')");
    assert.equal(await js("document.querySelectorAll('.pv-link .attachment-tools .attachment-action:not([data-mode])').length"), 3);
    await js("document.querySelector('.pv-link [data-mode=Inline]').click()");
    await until("document.querySelector('.pv-inline strong')");
    assert.deepEqual(await typography(".pv-inline strong"), bodyType);
    assert.equal(await js("window.canvasFixture?.requests ?? 0"), 0);
    // A restored video preview must not silently create a third-party frame.
    await reset();
    await js(`(() => {
      window.nomiPreview = {
        prepareYoutube: async () => { window.preconnects = (window.preconnects || 0) + 1; },
        load: () => new Promise(resolve => { window.finishPoster = resolve; }),
        embed: async () => ({partition: crypto.randomUUID(), src: "about:blank"}),
      };
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", "https://youtu.be/jNQXAC9IVRw");
      ed.view.dom.dispatchEvent(new ClipboardEvent("paste", {
        bubbles: true, cancelable: true, clipboardData,
      }));
    })()`);
    await until("document.querySelector('.pv-link[data-provider=video] .pv-open')");
    assert.equal(await js("window.preconnects ?? 0"), 0);
    await js("document.querySelector('.pv-link[data-provider=video] .pv-open').click()");
    await until("!!window.finishPoster");
    assert.equal(await js("window.preconnects"), 1);
    assert.ok(await js("!!document.querySelector('.pv-poster:enabled')"), "Play must not wait for a thumbnail");
    await js("window.finishPoster({mime:'image/gif',bytes:Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='), c=>c.charCodeAt(0))})");
    await until("document.querySelector('.pv-poster img')?.naturalWidth === 1");
    // Webviews are disabled in this fixture. Drive the host lifecycle without
    // contacting YouTube, including a second attempt requiring user input.
    for (const manual of [false, true]) {
      await js("document.querySelector('.pv-poster').click()");
      await until("document.querySelector('webview[aria-busy=true]')");
      await js("document.querySelector('webview').dispatchEvent(new Event('dom-ready'))");
      await until("document.querySelector('.pv-player-loading:not([hidden]) button')");
      assert.ok(await js("!!document.querySelector('.pv-player-loading img')"));
      await js(manual
        ? "document.querySelector('.pv-player-loading button').click()"
        : "document.querySelector('webview').dispatchEvent(new Event('media-started-playing'))");
      await until("document.querySelector('webview[aria-busy=false]:not([inert])') && getComputedStyle(document.querySelector('.pv-player-loading')).display === 'none'");
      if (!manual) {
        await js("document.querySelector('.pv-link [data-mode=Card]').click()");
        await until("!document.querySelector('webview')");
        await js("document.querySelector('.pv-link .pv-open').click()");
        await until("document.querySelector('.pv-poster')");
      }
    }
    await until("document.querySelector('[data-save-state=saved]')");
    const reopen = () => new Promise((resolve) => {
      win.webContents.once("did-finish-load", resolve);
      win.reload();
    });
    await reopen();
    await until("document.querySelector('.pv-link[data-view=Preview] .pv-poster:enabled')");
    assert.equal(await js("document.querySelectorAll('.pv-link iframe,.pv-link webview').length"), 0);
    await js("document.querySelector('.pv-link [data-mode=Card]').click()");
    await until("document.querySelector('.pv-link[data-view=Card]')");
    await reopen();
    await until("document.querySelector('.pv-link[data-provider=video][data-view=Card]')");
    console.log("YouTube: PASS (explicit preconnect, nonblocking poster, playback and manual reveal, offline preview restore, return to card)");
    // Exercise an isolated public Gist response without external network access.
    await js("document.querySelector('[aria-label=新建文稿]').click()");
    await until("!document.querySelector('.pv-link') && document.querySelector('.tiptap')");
    await reset();
    await js(`(() => {
      window.nomiPreview = {
        load: () => new Promise(resolve => { window.finishGist = resolve; }),
      };
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", "https://gist.github.com/demo/abc12345");
      ed.view.dom.dispatchEvent(new ClipboardEvent("paste", {
        bubbles: true, cancelable: true, clipboardData,
      }));
    })()`);
    await until("document.querySelector('[data-provider=gist] .pv-open')");
    await js("document.querySelector('[data-provider=gist] .pv-open').click()");
    await until("!!window.finishGist && document.querySelector('.pv-loading-code')");
    assert.ok(await js(`(() => {
      const el = document.querySelector('.pv-content [role=status][aria-busy=true]');
      return el && !el.textContent && el.querySelector('.skeleton').getBoundingClientRect().left
        - el.getBoundingClientRect().left >= 14;
    })()`));
    await shot("gist-loading");
    await js(`window.finishGist({
      mime:'application/json',
      bytes: new TextEncoder().encode(JSON.stringify({
        description:'Hello world!',
        files:{demo:{filename:'hello_world.rb',language:'Ruby',content:'class HelloWorld\\n  def say_hi\\n    puts "Hello!"\\n  end\\nend'}},
      })),
    })`);
    await until("document.querySelector('.pv-gist-heading strong')?.textContent === 'hello_world.rb'");
    assert.ok(await js(`(() => {
      const el = document.querySelector('[data-provider=gist] .writing-code-block');
      const style = getComputedStyle(el);
      return !el.querySelector('.code-caption') && el.querySelector('.code-copy') &&
        el.querySelector('.hljs-keyword') && style.marginBlock === '0px' && style.borderTopWidth === '0px';
    })()`));
    await shot("gist");
    await js("document.head.appendChild(document.createElement('style')).textContent = '[data-provider=gist] { width: 280px }' ");
    assert.ok(await js(`(() => {
      const toolbar = document.querySelector('[data-provider=gist] .code-toolbar');
      return toolbar.scrollWidth <= toolbar.clientWidth &&
        toolbar.querySelector('.code-copy').getBoundingClientRect().top >=
        toolbar.querySelector('.pv-gist-heading').getBoundingClientRect().bottom;
    })()`));
    await js("document.querySelector('[data-provider=gist] .code-fold').click()");
    await until("document.querySelector('[data-provider=gist] .code-scroll[hidden]')");
    console.log("Gist: PASS (padded skeleton, single header, highlight, copy control and fold)");
    console.log(
      "Slash menu: PASS (native input, keyboard, search, conversion, table, undo/redo, escape, exclusions, viewport, themes, IME, reference, persistence)",
    );
    app.exit(0);
  } catch (e) {
    console.error(e);
    await shot("failure");
    app.exit(1);
  }
}
await writeFile(
  join(output, "main.cjs"),
  `(${checkSlash.toString()})(${JSON.stringify({ output, report, entry: process.env.NOMI_SLASH_PRODUCTION ? resolve("apps/web/dist/index.html") : join(output, "index.html") })});if(!process.env.NOMI_SLASH_MANUAL)setTimeout(()=>process.exit(1),60000);`,
);
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const background = require.resolve("./fixtures/background-electron.cjs");
const child = spawn(require("electron"), [background, join(output, "main.cjs")], {
  env,
  stdio: "inherit",
});
process.exitCode = await new Promise((resolve) =>
  child.on("exit", (code) => resolve(code ?? 1)),
);
