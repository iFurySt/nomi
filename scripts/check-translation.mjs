// Run after pnpm build on macOS. No real profile, clipboard, external selection
// or provider access is required.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = resolve(".artifacts/translation");
mkdirSync(root, { recursive: true });
const dir = mkdtempSync(join(root, "run-"));
const checkCopy = join(dir, "check-selection-copy");
execFileSync(
  "xcrun",
  [
    "clang++",
    "-std=c++17",
    "-fobjc-arc",
    "-framework",
    "Cocoa",
    "-framework",
    "ApplicationServices",
    "apps/desktop/native/selection-copy-test.mm",
    "-o",
    checkCopy,
  ],
  { stdio: "inherit" },
);
execFileSync(checkCopy, [], { stdio: "inherit" });
await build({
  entryPoints: ["apps/desktop/src/translation.ts"],
  outfile: join(dir, "panel.cjs"),
  bundle: true,
  platform: "node",
  external: ["electron"],
});
for (const file of ["translation.cjs", "selection.node", "preload.cjs"]) {
  copyFileSync(resolve("apps/desktop/dist", file), join(dir, file));
}
async function verify() {
  const assert = require("node:assert/strict");
  const { app, BrowserWindow, BaseWindow, ipcMain } = require("electron");
  const { translationPanel } = require("./panel.cjs");
  const path = require("node:path");
  const fs = require("node:fs");
  const url = require("node:url").pathToFileURL(
    path.resolve("apps/web/dist/index.html"),
  ).href;
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (check) => {
    for (let i = 0; i < 120; i++) {
      if (await check()) return;
      await delay(25);
    }
    throw Error("Timed out: " + check);
  };
  app.setPath("userData", path.join(__dirname, "profile"));
  app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
  app.disableHardwareAcceleration();
  await app.whenReady();
  // Exercise the real WebContentsView and resize IPC without putting the
  // always-on-top panel on the user's desktop. Track presentation requests.
  const presented = new WeakSet();
  const unexpected = [];
  BaseWindow.prototype.show = function () {
    unexpected.push("activating show");
    presented.add(this);
  };
  BaseWindow.prototype.showInactive = function () {
    if (this instanceof BrowserWindow) unexpected.push("show workspace");
    if (presented.has(this)) unexpected.push("repeated panel presentation");
    presented.add(this);
    this.contentView.webContents.focus = () => unexpected.push("focus window");
  };
  const native = require("./selection.node");
  assert.equal(typeof native.selectedText, "function");
  assert.equal(await native.detect("hello, you good?"), "en");
  assert.match(await native.detect("这是一句中文。"), /^zh/);
  assert.equal(await native.detect("日本語の文章です"), "ja");
  assert.equal(await native.detect("113"), null);
  assert.equal(await native.detect("hi"), "en");
  assert.equal(await native.detect("handy"), "en");
  assert.equal(await native.detect("Auto"), "en");
  assert.equal(await native.detect("bonjour"), "fr");
  assert.equal(await native.detect("gracias"), "es");
  assert.equal(await native.detect("ciao"), "it");
  assert.equal(await native.detect("Bonjour tout le monde"), "fr");
  const owner = new BrowserWindow({
    show: false,
    width: 1000,
    height: 760,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      backgroundThrottling: false,
    },
  });
  assert.equal(native.makePanelKey(owner.getNativeWindowHandle()), false);
  assert.equal(native.makePanelKey(Buffer.alloc(1)), false);
  const work = (code) => owner.webContents.executeJavaScript(code);
  ipcMain.handle("nomi:runtime-info", () => ({
    kind: "desktop",
    platform: "darwin",
    version: "test",
  }));
  ipcMain.handle("nomi:shortcuts", () => "unavailable");
  ipcMain.handle("nomi:system-locale", () => "zh-Hans");
  ipcMain.handle("nomi:documents", (_e, method) =>
    method === "status"
      ? { ok: true, value: { path: "Documents/Nomi" } }
      : { ok: false, error: "Offline" },
  );
  ipcMain.handle("nomi:chatgpt", (_event, method) => ({
    ok: true,
    value:
      method === "models"
        ? [
            {
              slug: "gpt-6.2-sol",
              displayName: "GPT-6.2 Sol",
              reasoningEfforts: ["medium", "low"],
            },
            {
              slug: "test",
              displayName: "Test",
              reasoningEfforts: ["high", "medium"],
            },
          ]
        : {
            activeProfileId: "test",
            welcomeSeen: true,
            profiles: [
              { id: "test", label: "Test", sharing: true, connected: true },
            ],
          },
  }));
  ipcMain.handle("nomi:updates", () => ({ available: false, version: "test" }));
  ipcMain.handle("nomi:sync", () => ({ ok: false, error: "Offline" }));
  await owner.loadURL(url + "#/settings/general");
  await until(() =>
    work(`!!document.querySelector('a[href="#/settings/translate"]')`),
  );
  assert.equal(
    await work(
      'document.querySelector(".settings-content").innerText.includes("翻译为")',
    ),
    false,
  );
  await work(
    `document.querySelector('a[href="#/settings/translate"]').click()`,
  );
  const settingsReady = () =>
    work(
      'document.querySelector(".settings-content h1")?.textContent === "翻译" && !!document.querySelector(".settings-content .select-trigger")',
    );
  await until(settingsReady);
  assert.equal(
    await work(
      'document.querySelector(".settings-content").innerText.includes("⌥D")',
    ),
    false,
  );
  const openPicker = async (label) => {
    await work(
      `document.querySelector('[aria-label="${label}"].select-trigger').click()`,
    );
    await until(() => work('!!document.querySelector(".select-option")'));
    if (label !== "推理强度") {
      await until(() =>
        work('document.activeElement.matches(".select-search input")'),
      );
      assert.equal(await work("document.activeElement.value"), "");
      assert.equal(
        await work("document.activeElement.placeholder"),
        label === "模型" ? "搜索模型" : "搜索语言",
      );
    }
  };
  const choose = async (label, option) => {
    await openPicker(label);
    await until(() =>
      work(
        `!![...document.querySelectorAll("[role=option]")].find(o=>o.textContent==="${option}")`,
      ),
    );
    await work(
      `[...document.querySelectorAll("[role=option]")].find(o=>o.textContent==="${option}").click()`,
    );
    await until(() =>
      work(
        `document.activeElement.matches('[aria-label="${label}"].select-trigger')`,
      ),
    );
  };
  const languages = () =>
    work('JSON.parse(localStorage.getItem("nomi.translation-languages"))');
  assert(
    !(await work(
      'document.querySelector(".settings-content").innerText.includes("翻译为")',
    )),
  );
  const key = (keyCode) => {
    owner.webContents.sendInputEvent({ type: "keyDown", keyCode });
    owner.webContents.sendInputEvent({ type: "keyUp", keyCode });
  };
  const search = async (query) => {
    await work("document.activeElement.select()");
    await owner.webContents.insertText(query);
  };
  await openPicker("译文语言");
  await search("Japanese");
  await until(() =>
    work('document.querySelector(".select-options").textContent==="日本語"'),
  );
  await search("不存在");
  await until(() => work('!!document.querySelector(".select-empty")'));
  key("Escape");
  await until(() =>
    work(
      'document.activeElement.matches(".translation-target .select-trigger")',
    ),
  );
  assert.equal(await languages(), null);
  await choose("译文语言", "日本語");
  await choose("译文语言", "English");
  await openPicker("母语");
  key("Down");
  await until(() =>
    work(
      'document.querySelector(".select-option[data-active]").textContent==="繁體中文"',
    ),
  );
  assert.equal(
    await work(
      'document.querySelector(".select-option[aria-selected=true]").textContent',
    ),
    "简体中文",
  );
  await search("es");
  await until(() =>
    work(
      'document.querySelector(".select-option[data-active]").textContent==="Español"',
    ),
  );
  await search("英语");
  await until(() =>
    work('document.querySelector(".select-options").textContent==="English"'),
  );
  key("Enter");
  await until(() =>
    work(
      "document.activeElement.matches('[aria-label=\"母语\"].select-trigger')",
    ),
  );
  assert.deepEqual(await languages(), { native: "en", targets: ["zh-Hans"] });
  await choose("母语", "Bahasa Indonesia");
  await openPicker("母语");
  await until(() =>
    work(`document.querySelector(".select-option[aria-selected=true]").getBoundingClientRect().bottom <=
      document.querySelector(".select-options").getBoundingClientRect().bottom`),
  );
  key("Escape");
  await until(() => work('document.activeElement.matches(".select-trigger")'));
  await choose("母语", "English");
  await choose("母语", "简体中文");
  await choose("添加语言", "日本語");
  await choose("添加语言", "한국어");
  const reorder = async (from, to, cancel = false) => {
    const point = (code) =>
      work(
        `(()=>{const r=document.querySelector('[data-code="${code}"] .translation-grip').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`,
      );
    const start = await point(from),
      end = await point(to);
    owner.webContents.sendInputEvent({
      type: "mouseDown",
      ...start,
      button: "left",
      clickCount: 1,
    });
    await until(() => work('!!document.querySelector("[data-dragging]")'));
    const preview = () =>
      work(`(()=>{
      const node = document.querySelector(".translation-target-preview");
      if(!node) return null;
      const {left,top}=node.getBoundingClientRect();
      const {opacity,pointerEvents}=getComputedStyle(node);
      return {left,top,opacity,pointerEvents};
    })()`);
    const before = await preview();
    assert.equal(before.opacity, "0.7");
    assert.equal(before.pointerEvents, "none");
    end.y -= 10;
    owner.webContents.sendInputEvent({
      type: "mouseMove",
      ...end,
      modifiers: ["leftButtonDown"],
    });
    await until(() => work('!!document.querySelector("[data-drop]")'));
    const after = await preview();
    assert.equal(after.left - before.left, end.x - start.x);
    assert.equal(after.top - before.top, end.y - start.y);
    if (cancel) {
      // Let Chromium paint the drop marker before capturing the drag.
      await work(
        "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))",
      );
      const bounds = await work(`(()=>{
        const {x,y,width,height}=document.querySelector(".translation-targets").parentElement.getBoundingClientRect();
        return {x:Math.floor(x)-12,y:Math.floor(y)-10,width:Math.ceil(width)+24,height:Math.ceil(height)+20};
      })()`);
      fs.writeFileSync(
        path.join(__dirname, "drag.png"),
        (await owner.webContents.capturePage(bounds)).toPNG(),
      );
      owner.webContents.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
      owner.webContents.sendInputEvent({ type: "keyUp", keyCode: "Escape" });
      await until(() => work('!document.querySelector("[data-dragging]")'));
    }
    owner.webContents.sendInputEvent({
      type: "mouseUp",
      ...end,
      button: "left",
      clickCount: 1,
    });
    await until(() => work('!document.querySelector("[data-dragging]")'));
    assert.equal(await preview(), null);
    assert.equal(await work('!!document.querySelector("[data-drop]")'), false);
  };
  await reorder("ko", "en", true);
  assert.deepEqual((await languages()).targets, ["en", "ja", "ko"]);
  await reorder("ja", "en");
  assert.deepEqual(await languages(), {
    native: "zh-Hans",
    targets: ["ja", "en", "ko"],
  });
  await work(
    'document.querySelector("[data-code=ja] .translation-remove").click()',
  );
  assert.deepEqual(await languages(), {
    native: "zh-Hans",
    targets: ["en", "ko"],
  });
  await choose("添加语言", "日本語");
  await reorder("ja", "ko");
  const favorites = { native: "zh-Hans", targets: ["en", "ja", "ko"] };
  assert.deepEqual(await languages(), favorites);
  const loaded = new Promise((resolve) =>
    owner.webContents.once("did-finish-load", resolve),
  );
  owner.webContents.reload();
  await loaded;
  await until(settingsReady);
  await delay(300);
  fs.writeFileSync(
    path.join(__dirname, "settings.png"),
    (await owner.webContents.capturePage()).toPNG(),
  );

  assert.deepEqual(
    await work(
      '[...document.querySelectorAll(".translation-target")].map(item=>item.dataset.code)',
    ),
    favorites.targets,
  );
  await choose("模型", "Test");
  await choose("推理强度", "高");
  const setPrompt = async () => {
    await work(
      `document.querySelector('#translate-prompt').select();document.execCommand("insertText",false,"Keep line breaks.")`,
    );
  };
  const saved = () =>
    work('JSON.parse(localStorage.getItem("nomi.translation-inference"))');
  await setPrompt();
  assert.deepEqual(await saved(), {
    version: 2,
    model: "test",
    effort: "high",
    prompt: "Keep line breaks.",
  });
  await work('document.querySelector(".translate-prompt button").click()');
  assert.equal((await saved()).prompt, undefined);
  await choose("模型", "GPT-6.2 Sol");
  assert.equal((await saved()).effort, undefined);
  await choose("推理强度", "中");
  await setPrompt();
  const source = "hello, you good?";
  const result = "嗨，你还好吗？";
  const check = "日常问候很自然，口语里可以省略 are。";
  const usage =
    "/ˈhændi/ · 常指东西方便、好用。\nThis little tool comes in handy.";
  const requests = [];
  let aborted = false,
    settingsPage;
  const open = translationPanel(
    url,
    {
      async translate(text, options, signal, emit) {
        requests.push([text, options]);
        if (text === "retry") return emit({ type: "failed" });
        if (text === "login") return emit({ type: "connect" });
        if (text === "slow") {
          await new Promise((r) =>
            signal.addEventListener("abort", r, { once: true }),
          );
          aborted = true;
          emit({ type: "done", text: "stale" });
          return;
        }
        let response = options.target === "ja" ? "やあ、元気？" : result;
        if (text === "我快到了。") {
          response = "almost there\n[[NEXT]]\nI will arrive shortly.";
        } else if (options.format === "expressions") {
          response =
            options.target === "ja"
              ? "元気にしてる？\n[[NEXT]]\nお元気でいらっしゃいますか。"
              : "hey, you good?\n[[NEXT]]\nHow are you doing?";
        } else if (options.format === "reading" && text === source) {
          response += "\n[[NEXT]]\n" + check;
        } else if (text === "handy") {
          response = "方便的，实用的\n[[NEXT]]\n" + usage;
        }
        const end = response.indexOf("[[NEXT]]") + 5;
        emit({ type: "delta", text: response.slice(0, end) });
        await delay(25);
        emit({ type: "delta", text: response.slice(end) });
        await delay(45);
        emit({
          type: "done",
          text: text.length > 1000 ? response.repeat(100) : response,
        });
      },
    },
    async (page) => {
      settingsPage = page;
    },
  );
  let contents;
  const js = (code) => contents.executeJavaScript(code);
  const show = async (text) => {
    contents = await open(async () => ({
      text,
      language: "zh-Hans",
    }));
    assert(contents);
    await until(() => js('!!document.querySelector("textarea")'));
    await until(() =>
      BaseWindow.getAllWindows().some((w) => w !== owner && presented.has(w) && !w.isVisible()),
    );
    assert.equal(BrowserWindow.getAllWindows().length, 1);
    assert.equal(await js("!!window.nomiDesktop"), false);
    assert.equal(await js('document.querySelector("textarea").value'), text);
    assert(
      await js('document.activeElement === document.querySelector("textarea")'),
    );
    assert.deepEqual(
      await js(
        "[document.activeElement.selectionStart, document.activeElement.selectionEnd]",
      ),
      [text.length, text.length],
    );
  };
  const close = async () => {
    await js(
      'window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))',
    );
    await until(() => contents.isDestroyed());
  };
  const capture = async (name) => {
    await delay(180);
    await until(async () => {
      if (
        await js('innerHeight === document.querySelector("main").offsetHeight')
      )
        return true;
      contents.invalidate();
      return false;
    });
    const size = await js(
      '[innerWidth,innerHeight,document.querySelector("main").offsetHeight]',
    );
    console.log(name, size);
    assert.equal(size[1], size[2]);
    assert.equal(
      await js(
        'getComputedStyle(document.querySelector("main")).borderTopWidth',
      ),
      "0px",
    );
    assert.equal(
      await js(
        'getComputedStyle(document.querySelector(".translation-output")).borderTopWidth',
      ),
      "1px",
    );
    assert(size[0] <= 340);
    if (name === "light") assert(size[1] <= 150);
    if (name === "dark") assert(size[1] <= 185);
    assert(
      await js(
        `getComputedStyle(document.querySelector("textarea")).color === getComputedStyle(document.querySelector(".translation-text")).color`,
      ),
    );
    fs.writeFileSync(
      path.join(__dirname, name + ".png"),
      (await contents.capturePage()).toPNG(),
    );
  };
  // An idle preloaded renderer must neither show a panel nor start inference.
  await delay(450);
  assert.equal(BaseWindow.getAllWindows().length, 1);
  assert.equal(requests.length, 0);
  await show(source);
  await until(() => js('!!document.querySelector("[aria-label=复制译文]")'));
  const firstPanel = BaseWindow.getAllWindows().find((w) => w !== owner);
  assert.equal(native.makePanelKey(firstPanel.getNativeWindowHandle()), true);
  // Keep isVisible() false, as it can be for an occluded window on macOS.
  await js("window.nomiTranslation.resize(200)");
  await until(() => firstPanel.getBounds().height === 200);
  assert.equal(owner.isVisible(), false);
  assert.equal(app.isActive(), false);
  assert.deepEqual(unexpected, []);
  await js(
    'window.nomiTranslation.resize(document.querySelector("main").offsetHeight)',
  );
  assert.deepEqual(requests, [
    [
      source,
      {
        model: "gpt-6.2-sol",
        effort: "medium",
        prompt: "Keep line breaks.",
        source: "auto",
        format: "reading",
        target: "zh-Hans",
      },
    ],
  ]);
  await until(() =>
    js('document.querySelector(".translation-hint")?.textContent==="英语"'),
  );
  assert.deepEqual(
    await js('[...document.querySelectorAll("select")].map(s=>s.value)'),
    ["auto", "auto"],
  );
  assert.deepEqual(
    await js(
      '[...document.querySelectorAll("select")].map(s=>Array.from(s.options,o=>o.value).slice(0,5))',
    ),
    Array(2).fill(["auto", "zh-Hans", "en", "ja", "ko"]),
  );
  await capture("light");
  // Dispatch inside the isolated, non-key window without moving the system cursor.
  contents.debugger.attach();
  const hover = async (selector, visible) => {
    const { x, y } = await js(
      `(() => {const r=document.querySelector("${selector}").getBoundingClientRect();return {x:Math.round(r.x+5),y:Math.round(r.y+5)}})()`,
    );
    await contents.debugger.sendCommand("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x,
      y,
    });
    await until(() =>
      js(
        `[...document.querySelectorAll('.translation-reveal')].filter(b=>getComputedStyle(b).opacity==="1").map(b=>b.ariaLabel).join()===${JSON.stringify(visible)}`,
      ),
    );
  };
  assert.equal(
    await js('document.querySelector(".translation-note").textContent'),
    check,
  );
  await hover("textarea", "复制原文");
  await hover(".translation-row", "复制译文");
  await hover(".translation-language", "翻译设置");
  await hover(".translation-note", "");
  contents.debugger.detach();
  let copied;
  const { clipboard } = require("electron");
  Object.defineProperty(clipboard, "writeText", {
    value: (text) => {
      copied = text;
    },
  });
  await js('document.querySelector("[aria-label=复制译文]").click()');
  await until(() => copied === result);
  await js('document.querySelector("[aria-label=复制原文]").click()');
  await until(() => copied === source);
  const insert = (text) =>
    js(`document.execCommand("insertText",false,${JSON.stringify(text)})`);
  await insert("!");
  assert.equal(
    await js('document.querySelector("textarea").value'),
    source + "!",
  );
  const edit = async (text) => {
    await js('document.querySelector("textarea").select()');
    await insert(text);
  };
  const enter = () =>
    js(
      'document.querySelector("textarea").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}))',
    );
  await edit("slow");
  await enter();
  await until(() => requests.length === 2);
  await edit("retry");
  await until(() => aborted);
  await enter();
  await until(() => js('!!document.querySelector("[aria-label=重试]")'));
  await close();
  await work(
    'localStorage.setItem("nomi.workspace.v1",JSON.stringify({theme:"dark"}));localStorage.removeItem("nomi.translation-languages");localStorage.setItem("nomi.translation-language","ja")',
  );
  await show("你好，你还好吗？");
  const both = () =>
    js('!!document.querySelector("[aria-label=复制正式译文]")');
  await until(both);
  assert.equal(requests.at(-1)[1].format, "expressions");
  assert.deepEqual(
    await js(
      '[...document.querySelectorAll(".translation-register")].map(el=>el.textContent)',
    ),
    ["口语", "正式"],
  );
  assert.equal(requests.at(-1)[1].target, "ja");
  await capture("dark");
  await js('document.querySelector("[aria-label=复制口语译文]").click()');
  await until(() => copied === "元気にしてる？");
  await js('document.querySelector("[aria-label=复制正式译文]").click()');
  await until(() => copied === "お元気でいらっしゃいますか。");
  await close();
  // No OS prompts or permission changes during tests. The hidden workbench
  // leaves the shortcut on the external selection path.
  const { shell, systemPreferences } = require("electron");
  const permissionCalls = [];
  Object.defineProperty(systemPreferences, "isTrustedAccessibilityClient", {
    value: (prompt) => {
      permissionCalls.push(prompt);
      return false;
    },
  });
  Object.defineProperty(shell, "openExternal", {
    value: async (url) => {
      permissionCalls.push(url);
    },
  });
  assert.equal(BrowserWindow.getFocusedWindow(), null);
  const denied = open();
  await Promise.all([denied, open()]);
  assert.deepEqual(permissionCalls, [
    true,
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
  ]);
  assert.equal(BaseWindow.getAllWindows().length, 1);
  assert.equal(requests.length, 4);
  await show("");
  assert.equal(
    await js("typeof window.nomiTranslation.permission"),
    "undefined",
  );
  assert.equal(requests.length, 4);
  await edit("login");
  await enter();
  await until(() => js('!!document.querySelector(".translation-action")'));
  await js('document.querySelector(".translation-action").click()');
  await until(() => settingsPage === "chatgpt");
  await show("slow");
  await until(() => requests.length === 6);
  aborted = false;
  await close();
  await until(() => aborted);
  await show(source.repeat(100));
  await until(() => js('!!document.querySelector("[aria-label=复制译文]")'));
  await capture("long");
  assert(
    await js(
      '[...document.querySelectorAll("textarea,.translation-text")].every(el=>el.scrollHeight>el.clientHeight)',
    ),
  );
  await edit("a".repeat(12001));
  await enter();
  await delay(100);
  assert.equal(requests.length, 7);
  assert(
    await js(
      'document.querySelector(".translation-text").textContent.includes("缩短")',
    ),
  );
  await close();
  await work(
    'localStorage.removeItem("nomi.translation-language");localStorage.removeItem("nomi.translation-inference")',
  );
  await show(source);
  const finished = () =>
    js('!!document.querySelector("[aria-label=复制译文]")');
  await until(finished);
  await until(() => js('!!document.querySelector(".translation-hint")'));
  await js('document.querySelector("[aria-label=交换语言]").click()');
  await until(() => requests.length === 9);
  assert.equal(requests.at(-1)[0], result);
  assert.equal(requests.at(-1)[1].source, "zh-Hans");
  assert.equal(requests.at(-1)[1].target, "en");
  await until(both);
  await capture("expressions");
  const pick = (index, value) =>
    js(
      `{const s=document.querySelectorAll("select")[${index}];s.value="${value}";s.dispatchEvent(new Event("change",{bubbles:true}));}`,
    );
  await pick(0, "fr");
  await until(() => requests.length === 10);
  await pick(1, "ja");
  await until(() => requests.length === 11);
  await until(finished);
  assert.equal(requests.at(-1)[1].format, "plain");
  assert.equal(requests.at(-1)[1].source, "fr");
  assert.equal(requests.at(-1)[1].target, "ja");
  assert.equal(
    await work('localStorage.getItem("nomi.translation-language")'),
    null,
  );
  await work(
    `localStorage.setItem("nomi.translation-languages",JSON.stringify({native:"fr",targets:["ja","en"]}))`,
  );
  await until(() =>
    js('document.querySelector("select").options[1].value==="fr"'),
  );
  await pick(1, "auto");
  await until(() => requests.length === 12);
  assert.equal(requests.at(-1)[1].target, "ja");
  await pick(0, "en");
  await until(() => requests.length === 13);
  assert.equal(requests.at(-1)[1].target, "fr");
  await until(finished);
  assert.equal(requests.length, 13);
  const panel = BaseWindow.getAllWindows().find((w) => w !== owner);
  await js('document.querySelector("[aria-label=固定]").click()');
  await until(() => js('!!document.querySelector("[aria-label=取消固定]")'));
  panel.emit("blur");
  assert(!panel.isDestroyed() && presented.has(panel));
  await js('document.querySelector("[aria-label=翻译设置]").click()');
  await until(() => settingsPage === "translate");
  assert(!panel.isDestroyed() && presented.has(panel));
  Object.defineProperty(panel, "isFocused", { value: () => false });
  const previousPosition = panel.getPosition();
  await show("");
  const replacement = BaseWindow.getAllWindows().find((w) => w !== owner);
  assert.deepEqual(replacement.getPosition(), previousPosition);
  await js('document.querySelector("[aria-label=取消固定]").click()');
  await until(() => js('!!document.querySelector("[aria-label=固定]")'));
  replacement.emit("blur");
  await until(() => contents.isDestroyed());
  await work('localStorage.removeItem("nomi.translation-languages")');
  await show("handy");
  await until(finished);
  assert.equal(
    await js('document.querySelector(".translation-note").textContent'),
    usage,
  );
  assert.equal(await js('window.nomiTranslation.copy("formal")'), false);
  await capture("word");
  await close();
  await show("我快到了。");
  await until(both);
  await capture("casual");
  await js('document.querySelector("[aria-label=交换语言]").click()');
  await until(finished);
  assert.equal(requests.at(-1)[0], "almost there");
  await close();
  assert.deepEqual(unexpected, []);
  console.log("Translation panel PASS", __dirname);
}
writeFileSync(
  join(dir, "run.cjs"),
  `const {app}=require("electron");setTimeout(()=>app.exit(2),60000);(${verify})().then(()=>app.exit(0),e=>{console.error(e);app.exit(1)})`,
);
const background = require.resolve("./fixtures/background-electron.cjs");
execFileSync(require("electron"), [background, join(dir, "run.cjs")], { stdio: "inherit" });
