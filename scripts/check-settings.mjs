// Run after pnpm build on macOS. All data is synthetic and the window stays hidden.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const root = resolve(".artifacts/settings");
mkdirSync(root, { recursive: true });
const dir = mkdtempSync(join(root, "run-"));

async function check() {
  const { app, BrowserWindow, ipcMain } = require("electron");
  const assert = require("node:assert/strict");
  const path = require("node:path");
  const fs = require("node:fs");
  app.setPath("userData", path.join(__dirname, "profile"));
  app.disableHardwareAcceleration();
  await app.whenReady();
  const url = require("node:url").pathToFileURL(
    path.resolve("apps/web/dist/index.html"),
  ).href;
  const runtime = { kind: "desktop", platform: "darwin", version: "0.4.18" };
  ipcMain.handle("nomi:runtime-info", () => runtime);
  ipcMain.handle("nomi:system-locale", () => "en");
  ipcMain.handle("nomi:shortcuts", () => "unavailable");
  ipcMain.handle("nomi:documents", (_, method) => {
    if (method === "status")
      return {
        ok: true,
        value: {
          path: "Documents/Workspace/Research and reading/Personal library/Nomi",
        },
      };
    if (method === "list-trash")
      return {
        ok: true,
        value: [
          {
            title: "Reading list",
            id: "reading",
            deletedAt: 1700000000000,
            count: 2,
          },
        ],
      };
    return { ok: false, error: "Offline" };
  });
  ipcMain.handle("nomi:updates", () => ({
    ...runtime,
    phase: "idle",
    available: true,
    canCheck: true,
    automatic: true,
    automaticInstall: false,
    lastCheckedAt: 1700000000000,
  }));
  ipcMain.handle("nomi:automation-settings", () => ({
    enabled: true,
    readOnly: false,
  }));
  ipcMain.handle("nomi:sync", () => ({
    phase: "idle",
    server: "https://example.com",
    account: { email: "alex@example.com", sessionId: "demo" },
  }));
  ipcMain.handle("nomi:chatgpt", (_, method) => ({
    ok: true,
    value:
      method === "models"
        ? [{ slug: "demo", displayName: "Demo", reasoningEfforts: ["low"] }]
        : {
            welcomeSeen: true,
            activeProfileId: "demo",
            profiles: ["Alex", "Sam"].map((name, i) => ({
              id: i ? "second" : "demo",
              label: name,
              name,
              email: name.toLowerCase() + "@example.com",
              connected: true,
              sharing: true,
            })),
          },
  }));
  const win = new BrowserWindow({
    show: false,
    width: 1200,
    height: 860,
    webPreferences: {
      backgroundThrottling: false,
      preload: path.resolve("apps/desktop/dist/preload.cjs"),
    },
  });
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code);
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const rows = ".setting-row,.shortcut-row,.settings-trash li";
  const counts = {
    general: 5,
    appearance: 1,
    shortcuts: 9,
    account: 2,
    chatgpt: 2,
    translate: 5,
    sync: 1,
    mcp: 3,
    trash: 1,
  };
  await win.loadURL(url + "#/settings/general");
  for (const [theme, width, language] of [
    ["light", 1200, "en"],
    ["dark", 760, "zh-Hans"],
    ["light", 390, "en"],
  ]) {
    win.setSize(width, 860);
    await js(`localStorage.setItem("nomi.app-language","${language}");
      window.dispatchEvent(new StorageEvent("storage",{key:"nomi.app-language"}));
      location.hash="/settings/appearance"`);
    const picker = `document.querySelector('[data-mode="${theme}"]')`;
    for (let n = 0; n < 80 && !(await js("!!" + picker)); n++) await delay(25);
    await js(picker + ".click()");
    for (const [section, count] of Object.entries(counts)) {
      await js(
        `document.querySelector('a[href="#/settings/${section}"]').click()`,
      );
      const ready = `innerWidth===${width} && document.querySelector(".settings-nav-link.selected")?.hash==="#/settings/${section}" && document.querySelectorAll("${rows}").length===${count}`;
      for (let n = 0; n < 80 && !(await js(ready)); n++) await delay(25);
      assert(
        await js(ready),
        section + " " + (await js("document.body.innerText.slice(0,500)")),
      );
      await delay(100);
      const issues = await js(`(()=>{
        const issues=[];
        const main=document.querySelector(".settings-main");
        if(main.scrollWidth>main.clientWidth+1)issues.push("horizontal overflow");
        if(document.documentElement.lang!=="${language}")issues.push("language");
        if(document.documentElement.dataset.theme!=="${theme}")issues.push("theme");
        for(const card of document.querySelectorAll(".setting-card")){
          const s=getComputedStyle(card);
          if(s.borderLeftWidth!=="0px" || s.borderRadius!=="0px" || s.boxShadow!=="none")issues.push("outer frame");
        }
        for(const row of document.querySelectorAll("${rows}")){
          const s=getComputedStyle(row);
          if(s.borderTopWidth!=="1px"||s.minHeight!=="44px")issues.push("divider or density");
          if(row.scrollWidth>row.clientWidth+1)issues.push("row overflow");
        }
        for(const link of document.querySelectorAll(".settings-nav-link")){
          const r=link.getBoundingClientRect();
          if(!r.width || r.x<0 || r.right>innerWidth)issues.push("navigation");
        }
        return issues;
      })()`);
      if (width !== 390 || issues.length || section === "general")
        fs.writeFileSync(
          path.join(__dirname, section + "-" + width + ".png"),
          (await wc.capturePage()).toPNG(),
        );
      assert.deepEqual(issues, [], section + " " + width + " " + issues);
    }
  }
  console.log("Settings PASS", __dirname);
}
writeFileSync(
  join(dir, "run.cjs"),
  `const {app}=require("electron");setTimeout(()=>app.exit(2),30000);(${check})().then(()=>app.exit(0),e=>{console.error(e);app.exit(1)})`,
);
execFileSync(require("electron"), [join(dir, "run.cjs")], { stdio: "inherit" });
