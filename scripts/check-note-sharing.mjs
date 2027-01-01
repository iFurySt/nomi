import assert from "node:assert/strict";
import { join } from "node:path";
import { launchSyncDesktop, until } from "./fixtures/sync-test-desktop.mjs";
const {
  NOMI_SYNC_TEST_OUTPUT: output,
  NOMI_SYNC_TEST_URL: url,
  NOMI_SYNC_TEST_PASSWORD: password,
} = process.env;
assert(
  output && url && password && url.startsWith("http://127.0.0.1:"),
  "Run node scripts/check-sync-package.mjs --share",
);
const desktop = await launchSyncDesktop(output, "sharing");
const run = (source) => desktop.ui("eval", { source });
const guest = (source) => desktop.ui("webEval", { source });
const click = (selector) =>
  run("document.querySelector(" + JSON.stringify(selector) + ").click();true");
const idle = async () =>
  until(
    () =>
      run(
        "!!document.querySelector('.share-panel footer :is(button.primary,button.share-copy):enabled')",
      ),
    "share controls",
  );
const open = async () => {
  await until(
    () => run("!!document.querySelector('.share-trigger')"),
    "share button",
  );
  assert(
    await run(
      `!!document.querySelector('.share-trigger[aria-label] svg[data-icon="Share"][width="16"]')`,
    ),
    "Share uses the 16px OpenAI icon",
  );
  await click(".share-trigger");
  await idle();
};
const link = async () =>
  run('document.querySelector(".share-panel input")?.value');
const capture = async (name, width) =>
  desktop.ui("capture", {
    path: join(output, name + ".png"),
    width,
    height: 650,
  });
const primary = async () => {
  await click(".share-panel .primary");
  await idle();
};
try {
  await run(`location.hash='#/notes?note=note.sync';
  Object.defineProperty(navigator,"clipboard",{value:{writeText:async value=>{window.copiedURL=value}},configurable:true});true`);
  await open();
  assert.match(
    await run("document.querySelector('.share-panel').innerText"),
    /Sign in|登录/,
  );
  await click(".share-trigger");
  await desktop.request("login", {
    server: url + "/api",
    email: "test@example.invalid",
    password,
  });
  await until(
    async () => !!(await desktop.request("status")).binding,
    "cloud library",
  );
  await desktop.request("sync");
  await run('window.dispatchEvent(new Event("nomi-account-changed"));true');
  await until(
    async () => !(await run('!!document.querySelector(".share-panel")')),
    "panel closed",
  );
  const sample =
    "清晨沿河往北走，第一班渡船刚好靠岸。冬天的光落在水面上，风一吹，河里就多了无数条小路。\n\n## 桥下的声音\n\n走到桥洞底下，先听到一阵发闷的风声，再听见头顶自行车经过，车铃响了两下，声音在桥洞里绕了一圈。";
  await desktop.ui("edit", { block: "text.one", text: sample });
  const stale = await desktop.request("shareCreate", {
    noteId: "note.sync",
    sessionId: "wrong",
    space: "space.wrong",
    revision: 1,
  });
  assert.equal(stale.issue, "sync");
  await open();
  assert(
    await run(`(() => {
    const trigger = document.querySelector(".share-trigger");
    return !!trigger.querySelector("svg") && !!trigger.getAttribute("aria-label") &&
      trigger.offsetWidth === 32 && trigger.offsetHeight === 32 &&
      document.querySelector(".share-panel").offsetWidth === 278;
  })()`),
  );
  await capture("private", 1040);
  const language = async (value) => {
    await run(`localStorage.setItem("nomi.app-language", "${value}");
      window.dispatchEvent(new StorageEvent("storage",{key:"nomi.app-language"}));true`);
    await until(
      () => run(`document.documentElement.lang === "${value}"`),
      "change language",
    );
  };
  await language("en");
  assert.equal(
    await run(
      'document.querySelector(".share-trigger").getAttribute("aria-label")',
    ),
    "Share",
  );
  await capture("english", 1040);
  await language("zh-Hans");
  await click(".share-info");
  assert.match(
    await run('document.querySelector(".share-scope").innerText'),
    /attachments|附件/,
  );
  await capture("scope", 1040);
  await click(".share-info");
  assert(!(await run('!!document.querySelector(".share-scope")')));
  await primary();
  if (!(await link()))
    throw Error(await run('document.querySelector(".share-panel").innerText'));
  const shared = await link();
  assert(shared.startsWith(url + "/s/#") && shared.length === url.length + 26);
  assert((await run("window.copiedURL")) === shared);
  assert(
    await run(
      'document.querySelector(".share-copy").dataset.copied === "true"',
    ),
  );
  // Mask the synthetic bearer link before recording any screenshots.
  await run(
    `document.querySelector('.share-panel input').value='https://nomi.example/s/#…';true`,
  );
  await capture("shared", 1040);
  await run(
    'navigator.clipboard.writeText=async()=>{throw Error("fixture")};true',
  );
  await click(".share-copy");
  await until(
    () => run('!!document.querySelector(".share-notice")'),
    "copy failure",
  );
  assert.match(
    await run("document.querySelector('.share-panel').innerText"),
    /Copy failed|复制失败/,
  );
  await run("document.documentElement.dataset.theme='dark';true");
  assert(
    await run(
      'document.querySelector(".share-copy").dataset.copied === "false"',
    ),
  );
  assert(
    await run(`(() => {
    const input=document.querySelector(".share-url input");
    input.blur();
    input.focus();
    const selected = input.readOnly && input.selectionStart===0 && input.selectionEnd===input.value.length;
    input.blur();
    return selected;
  })()`),
  );
  await run(
    `document.querySelector('.share-panel input').value='https://nomi.example/s/#…';true`,
  );
  await capture("narrow", 480);
  assert(
    await run(
      'document.querySelector(".share-panel").scrollWidth<=document.querySelector(".share-panel").clientWidth',
    ),
  );
  await click(".share-trigger");
  const read = async (width, word, name) => {
    await desktop.ui("reader", { url: shared, width });
    await until(
      () =>
        guest(
          'document.querySelector("article")?.getAttribute("aria-busy")==="false"',
        ),
      "reader",
    );
    assert.equal(
      await guest('document.querySelector(".reader-bar").innerText.trim()'),
      "Nomi",
    );
    if (name !== "revoked") {
      const start = await guest(`(async () => {
        await document.fonts.ready;
        const p = document.querySelector("article .canvas-markdown p");
        const r = p.getBoundingClientRect();
        return {x: Math.round(r.x + 2), y: Math.round(r.y + 10)};
      })()`);
      await desktop.ui("readerDrag", start);
      await until(
        () => guest('getSelection().toString().includes("清晨")'),
        "read-only text drag selection",
      );
      assert(
        await guest(`(() => {
          getSelection().removeAllRanges();
          return getComputedStyle(document.querySelector("article h1")).userSelect === "text"
            && getComputedStyle(document.querySelector(".reader-bar")).userSelect === "none"
            && getComputedStyle(document.querySelector(".reader-canvas")).userSelect === "none"
            && !document.querySelector("article [contenteditable=true]");
        })()`),
      );
      await until(
        () =>
          guest(
            'document.querySelector("article img")?.naturalWidth===64 && document.querySelector("article img").clientWidth>=60',
          ),
        "shared image",
      );
      await until(
        () =>
          guest(
            '!!document.querySelector(".attachment-preview td") && !!document.querySelector("[data-preview-placement]") && !!document.querySelector(".interactive-surface input[type=range]")',
          ),
        "shared table, canvas and lab",
      );
      assert(
        await guest(
          'document.querySelector(".attachment-preview").innerText.includes("8 km") && !window.nomiDesktop && !window.nomiPreview',
        ),
      );
      assert(
        await guest(
          'document.querySelector(".reader-controls button:nth-child(3)").click();true',
        ),
      );
      await until(
        () =>
          guest(
            'document.querySelector(".reader-controls").innerText.includes("125%")',
          ),
        "canvas zoom",
      );
      assert(
        await guest(
          'document.querySelector(".reader-controls button:nth-child(2)").click();true',
        ),
      );

      assert(
        await guest(
          'document.body.innerText.includes("Riverside") && !document.body.innerText.includes("nomi-table-")',
        ),
      );
      assert(
        !(await guest('document.body.innerHTML.includes("private-name.png")')),
      );
    }
    const text = await guest("document.body.innerText");
    assert.match(text, word);
    assert(
      await guest(
        '!document.querySelector("textarea,[contenteditable=true],.writing-block-tools,.share-trigger") && document.documentElement.scrollWidth<=innerWidth',
      ),
    );
    await desktop.ui("readerCapture", { path: join(output, name + ".png") });
    if (name !== "revoked") {
      await guest(
        'document.querySelector(".reader-canvas").scrollIntoView();true',
      );
      await guest("new Promise(r=>setTimeout(()=>r(true),650))");
      await desktop.ui("readerCapture", {
        path: join(output, name + "-blocks.png"),
      });
      assert(
        await guest(`(async()=>{
        const lab=document.querySelector(".interactive-surface");
        const slider=lab.querySelector("input[type=range]");
        const before=lab.innerText;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(slider,slider.value===slider.max?slider.min:slider.max);
        slider.dispatchEvent(new Event("input",{bubbles:true}));
        await new Promise(r=>setTimeout(r,100));
        return lab.innerText!==before;
      })()`),
      );
      await guest(
        'document.querySelector(".reader-controls button:last-child").click();true',
      );
      await until(
        () =>
          guest(
            '!!document.querySelector(".reader-canvas-dialog [data-preview-placement]")',
          ),
        "full screen canvas",
      );
      await guest(
        'document.querySelector(".reader-canvas-dialog button").click();true',
      );
    }
  };
  await read(960, /桥下的声音/, "reader");
  await desktop.ui("edit", { block: "text.two", text: "同步后的新段落。" });
  await desktop.request("sync");
  await read(390, /同步后的新段落/, "phone");
  await open();
  assert((await link()) === shared);
  await click(".share-stop");
  assert(await run('!!document.querySelector(".share-panel .primary.danger")'));
  await capture("confirm", 480);
  await click(".share-panel footer button:first-child");
  assert((await link()) === shared);
  await click(".share-stop");
  await primary();
  assert(!(await link()));
  await read(390, /Link unavailable|链接已失效/, "revoked");
  await desktop.ui("webClose");
  await primary();
  assert((await link()) && (await link()) !== shared);
  console.log("Read-only share smoke passed", output);
} finally {
  await desktop.stop();
}
