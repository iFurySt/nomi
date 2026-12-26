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
    cli: { command: "nomi-dev" },
    enabled: true,
    readOnly: false,
  }));
  let signedIn = true;
  ipcMain.handle("nomi:sync", (_, method) =>
    method === "diagnostics"
      ? {
          report: { initialized: true, events: [], conflicts: 0 },
          verboseUntil: 0,
          destination: signedIn ? "https://nomi.ifuryst.com" : undefined,
        }
      : {
          phase: "idle",
          server: "https://example.com",
          account: { email: "alex@example.com", sessionId: "demo" },
        },
  );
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
    diagnostics: 1,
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
    assert.deepEqual(
      await js(
        "Array.from(document.querySelectorAll('.appearance-mode'), el => el.dataset.mode)",
      ),
      ["system", "light", "dark"],
    );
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
        if(document.querySelector('.topbar-actions :is([data-icon="Moon"],[data-icon="Sun"])'))issues.push("unexpected theme shortcut");
        const main=document.querySelector(".settings-main");
        const title=main.querySelector(".settings-content > h1");
        const bounds=title.getBoundingClientRect();
        if(!document.querySelector(".settings-return")?.checkVisibility())issues.push("missing return link");
        if([...document.querySelectorAll(".sidebar-footer, .window-navigation button")].some(el=>el.checkVisibility()))
          issues.push("unexpected account footer or history controls");
        if(innerWidth>=900){
          const nav=document.querySelector(".window-navigation").getBoundingClientRect();
          if(nav.right!==main.getBoundingClientRect().left || nav.right!==260)issues.push("settings divider");
          if(document.querySelector(".settings-search").offsetHeight!==32)issues.push("settings search");
          const sidebar=document.querySelector(".settings-sidebar");
          if(innerHeight-sidebar.getBoundingClientRect().bottom!==8)issues.push("reserved footer space");
          const groups=sidebar.querySelectorAll(".settings-nav-group");
          for(const group of groups){
            const label=group.querySelector("small");
            const first=group.querySelector(".settings-nav-link");
            if(getComputedStyle(label).fontSize!=="14px" || label.offsetHeight!==30 ||
               first.getBoundingClientRect().top-label.getBoundingClientRect().bottom!==4)
              issues.push("navigation heading");
            if(group.previousElementSibling &&
               group.getBoundingClientRect().top-group.previousElementSibling.getBoundingClientRect().bottom!==16)
              issues.push("navigation group gap");
          }
          if(bounds.width!==720 || bounds.top-main.getBoundingClientRect().top!==48)issues.push("settings column");
        }
        if(getComputedStyle(title).fontSize!=="20px")issues.push("page title size");
        const first=title.nextElementSibling.getBoundingClientRect();
        if(first.top-bounds.bottom!==(innerWidth<=600?20:24))issues.push("page title gap");
        for(const group of main.querySelectorAll(".setting-group")){
          const heading=group.querySelector(":scope > .setting-group-heading h2");
          if(!heading?.textContent.trim() || heading.id!==group.getAttribute("aria-labelledby"))
            issues.push("missing group heading");
          else if(heading.getBoundingClientRect().left!==bounds.left)issues.push("heading alignment");
          const prev=group.previousElementSibling;
          if(prev?.matches(".setting-group") &&
             group.getBoundingClientRect().top-prev.getBoundingClientRect().bottom!==(innerWidth<=600?16:20))
            issues.push("group spacing");
        }
        for(const control of main.querySelectorAll(".settings-content button:not(.setting-switch,.appearance-mode),.cloud-server-row input")){
          const r=control.getBoundingClientRect();
          if(r.height!==24)issues.push(control.className+" height "+r.height);
          if(control.matches(".translation-add,.chatgpt-account-more,.shortcut-tools button") && r.width!==r.height)
            issues.push("icon button width "+r.width);
        }
        for(const bar of main.querySelectorAll(".setting-control,.chatgpt-account-actions,.trash-actions,.setting-group-heading")){
          const rects=[...bar.children].map(el=>el.getBoundingClientRect());
          if(rects.length>1 && rects.some(r=>Math.abs(r.y+r.height/2-rects[0].y-rects[0].height/2)>1))
            issues.push(bar.className+" vertical alignment");
        }
        if(main.scrollWidth>main.clientWidth+1)issues.push("horizontal overflow");
        if(document.documentElement.lang!=="${language}")issues.push("language");
        if(document.documentElement.dataset.theme!=="${theme}")issues.push("theme");
        for(const card of document.querySelectorAll(".setting-card")){
          const s=getComputedStyle(card);
          if(s.borderLeftWidth!=="0px" || s.borderRadius!=="0px" || s.boxShadow!=="none")issues.push("outer frame");
        }
        for(const row of document.querySelectorAll("${rows}")){
          if(!row.closest(".setting-group"))issues.push("ungrouped row");
          const controls=row.querySelector(":scope > :is(.setting-control, .button, .trash-actions, .chatgpt-account-actions, .setting-switch)");
          if(controls && Math.abs(controls.getBoundingClientRect().right-bounds.right)>1)
            issues.push(row.className+" right alignment");
          const s=getComputedStyle(row);
          if(s.borderTopWidth!=="1px"||s.minHeight!=="40px")issues.push("divider or density");
          if(row.scrollWidth>row.clientWidth+1)issues.push("row overflow");
        }
        for(const link of document.querySelectorAll(".settings-nav-link")){
          const r=link.getBoundingClientRect();
          if(r.height!==(innerWidth>=900?30:28) || getComputedStyle(link).fontSize!==(innerWidth>=900?"14px":"13px"))
            issues.push("navigation density");
          if(!r.width || r.x<0 || r.right>innerWidth)issues.push("navigation");
        }
        return issues;
      })()`);
      fs.writeFileSync(
        path.join(__dirname, section + "-" + width + ".png"),
        (await wc.capturePage()).toPNG(),
      );
      assert.deepEqual(issues, [], section + " " + width + " " + issues);
      if (section === "diagnostics") {
        assert(await js("document.querySelectorAll('.diagnosis button').length===1 && !!document.querySelector('[data-send-report]') && !document.querySelector('.diagnosis-more').open"));
        if (width === 390) {
          signedIn = false;
          await js("window.dispatchEvent(new Event('nomi-account-changed'))");
          const saved = "document.querySelector('.diagnosis button')?.textContent==='Save report'";
          for (let i=0; i<80 && !(await js(saved)); i++) await delay(25);
          assert(await js(saved));
          assert(!(await js("!!document.querySelector('[data-send-report]')")));
          signedIn = true;
        }
      }
      if (section === "translate" || section === "general") {
        await js(
          'document.querySelector(".settings-main .select-trigger").click()',
        );
        const focused =
          'document.activeElement.matches(".select-search input")';
        for (let n = 0; n < 80 && !(await js(focused)); n++) await delay(25);
        assert(await js(focused), "Search should take focus");
        await js(`document.querySelector(".select-option[aria-selected=false]").dispatchEvent(
          new PointerEvent("pointermove", {bubbles:true}))`);
        await js(
          `new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`,
        );
        const popup = await js(`(()=>{
          const box=document.querySelector(".select-popover").getBoundingClientRect();
          const list=document.querySelector(".select-options");
          const selected=list.querySelector("[aria-selected=true]");
          const active=list.querySelector("[data-active]");
          return {fits:box.left>=0 && box.top>=0 && box.right<=innerWidth && box.bottom<=innerHeight,
            distinct:!!selected.querySelector("svg") && getComputedStyle(selected).backgroundColor!==getComputedStyle(active).backgroundColor,
            scrolls:list.scrollHeight>list.clientHeight, row:list.firstElementChild.offsetHeight};
        })()`);
        assert.deepEqual(popup, {
          fits: true,
          distinct: true,
          scrolls: section === "translate",
          row: 30,
        });
        if (section === "translate") {
          fs.writeFileSync(
            path.join(__dirname, "languages-" + width + ".png"),
            (await wc.capturePage()).toPNG(),
          );
        }
        await js(
          'document.querySelector(".settings-main .select-trigger").click()',
        );
      }
    }
  }
  console.log("Settings PASS", __dirname);
}
writeFileSync(
  join(dir, "run.cjs"),
  `const {app}=require("electron");setTimeout(()=>app.exit(2),30000);(${check})().then(()=>app.exit(0),e=>{console.error(e);app.exit(1)})`,
);
const background = require.resolve("./fixtures/background-electron.cjs");
execFileSync(require("electron"), [background, join(dir, "run.cjs")], { stdio: "inherit" });
