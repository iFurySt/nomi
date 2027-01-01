import { build, uiFixtureAssetLoaders } from "./ui-fixture-assets.mjs";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  root = resolve("."),
  report = resolve(".artifacts/interactive-v2");
await mkdir(report, { recursive: true });
const output = await mkdtemp(join(report, "run-"));
await build({
  entryPoints: ["scripts/fixtures/interactive-v2.tsx"],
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
async function check({ output }) {
  const { app, BrowserWindow } = require("electron");
  const fs = require("node:fs");
  const path = require("node:path");
  const assert = require("node:assert/strict");
  app.disableHardwareAcceleration();
  app.setPath("userData", path.join(output, "profile"));
  await app.whenReady();
  const win = new BrowserWindow({
    width: 1020,
    height: 1000,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  const js = (fn, arg) =>
    win.webContents.executeJavaScript(`(${fn})(${JSON.stringify(arg)})`);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn) => {
    for (let i = 0; i < 100; i++) {
      if (await js(fn)) return;
      await wait(30);
    }
    throw Error("Timed out " + fn);
  };
  const shot = async (name) => {
    await wait(100);
    fs.writeFileSync(
      path.join(output, name + ".png"),
      (await win.webContents.capturePage()).toPNG(),
    );
  };
  try {
    await win.loadFile(path.join(output, "index.html"));
    await until(() => !!document.querySelector(".dil .slider input"));
    const checkCard = async () =>
      assert.deepEqual(
        await js(() => {
          const block = document.querySelector(".writing-block-interactive");
          const card = block.querySelector(".dil > .card");
          return [
            getComputedStyle(block).borderWidth,
            getComputedStyle(card).borderWidth,
            getComputedStyle(card).borderRadius,
          ];
        }),
        ["0px", "1px", "16px"],
      );
    await checkCard();
    assert.deepEqual(
      await js(() => {
        const block = document.querySelector(".writing-block-interactive");
        block.setAttribute("data-block-selected", "");
        const highlight = getComputedStyle(block).boxShadow !== "none";
        block.removeAttribute("data-block-selected");
        // The share reader mounts DIL directly, without the editing tools.
        const reader = document.createElement("section");
        reader.className = block.className;
        const dil = block.querySelector(".dil").cloneNode(true);
        reader.append(dil);
        document.body.append(reader);
        const border = () => getComputedStyle(reader).borderWidth;
        const single = border();
        dil.append(dil.querySelector(".card").cloneNode(true));
        const multiple = border();
        dil.lastElementChild.remove();
        reader.className = "writing-block writing-block-canvas";
        const embedded = border();
        reader.className = "canvas-card interactive-card";
        const canvas = border();
        reader.remove();
        return [highlight, single, multiple, embedded, canvas];
      }),
      [true, "0px", "1px", "0px", "1px"],
    );
    const probabilities = () =>
      js(() =>
        [...document.querySelectorAll(".dil .box .text")].map(
          (el) => el.textContent,
        ),
      );
    assert(
      await js(() => {
        const page = document.querySelector("main");
        const warnings = [
          ...page.querySelectorAll(".canvas-interactive [role=status]"),
        ];
        return (
          warnings.length === 2 &&
          warnings.every((w) => /不兼容|incompatible/.test(w.textContent)) &&
          page.innerText.includes("上文") &&
          page.innerText.includes("下文") &&
          page.querySelectorAll(".interactive-author-tools").length === 1
        );
      }),
    );
    const before = await probabilities();
    assert.deepEqual(before, ["66.5%", "24.5%", "9.0%"]);
    await js(() => {
      const el = document.querySelector(".dil input");
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(el, "2.5");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await until(
      () => document.querySelector(".dil .box .text")?.textContent !== "66.5%",
    );
    const changed = await probabilities();
    await win.loadFile(path.join(output, "index.html"));
    await until(() => document.querySelector(".dil input")?.value === "2.5");
    assert.deepEqual(await probabilities(), changed);
    await js(() => document.querySelector(".dil button").click());
    await until(() => document.querySelector(".dil input")?.value === "1");
    assert.deepEqual(await probabilities(), before);
    win.setSize(390, 850);
    await shot("temperature");
    await checkCard();
    assert(
      await js(() => document.documentElement.scrollWidth <= innerWidth + 1),
    );
    await js(() => window.labFixture.show("steps"));
    await until(
      () => document.querySelector(".dil button")?.textContent === "Next",
    );
    await js(() => document.querySelector(".dil button").click());
    await until(
      () => document.querySelector(".dil .text")?.textContent === "1",
    );
    await js(() => window.labFixture.show("diagram"));
    await until(() => document.querySelectorAll(".dil svg text").length >= 3);
    assert.equal(
      await js(
        () =>
          getComputedStyle(document.querySelector(".writing-block-interactive"))
            .borderWidth,
      ),
      "1px",
    );
    await shot("diagram");
    console.log(
      "DIL recompute, persistence, reset, steps, diagram and narrow layout passed",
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
  `(${check})(${JSON.stringify({ output })});setTimeout(()=>require('electron').app.exit(1),45000)`,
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
