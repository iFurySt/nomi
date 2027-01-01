import { build, uiFixtureAssetLoaders } from "./ui-fixture-assets.mjs";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  root = resolve("."),
  report = resolve(".artifacts/notes-navigation");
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
await writeFile(
  join(output, "main.cjs"),
  `
const {app,BrowserWindow}=require('electron');
const {writeFileSync}=require('node:fs');
const assert=require('node:assert/strict');
app.disableHardwareAcceleration();
app.setPath('userData',${JSON.stringify(join(output, "profile"))});
app.whenReady().then(async()=>{
 const win=new BrowserWindow({width:480,height:820,show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
 const js=s=>win.webContents.executeJavaScript(s);
 const until=async(s)=>{for(let i=0;i<200;i++){if(await js(s))return;await new Promise(r=>setTimeout(r,30));}throw Error('Timeout: '+s);};
 const shot=async(name)=>{await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');writeFileSync(${JSON.stringify(report)}+'/'+name+'.png',(await win.webContents.capturePage()).toPNG());};
 try {
 await win.loadFile(${JSON.stringify(join(output, "index.html"))});

 win.webContents.debugger.attach('1.3');
 await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
 await until("document.querySelector('.notes-library')");
 const motion = value => win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{
   features:[{name:'prefers-reduced-motion',value}]
 });
 await until("innerWidth===480 && document.querySelector('.sidebar-collapsed .notes-library') && !document.querySelector('.notes-library').checkVisibility()");
 assert.notEqual(await js("localStorage.getItem('nomi.sidebar-collapsed')"),'true');
 win.setSize(1120,820);
 await until("innerWidth===1120 && document.querySelector('.notes-library').getBoundingClientRect().right===260");
 await motion('no-preference');
 const input = params => win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', params);
 const separator = "document.querySelector('.notes-library-resizer')";
 const libraryWidth = "localStorage.getItem('nomi:notes:local-device:library-width')";
 const dragDivider = (type,width) => input({
   type, x:width+3, y:140, button:'left', buttons:type==='mouseReleased'?0:1, clickCount:1
 });
 const toolbarNewNote = "document.querySelector('.window-navigation > button:has([data-icon=ComposeEditSquare])')";
 const toolbarHits = () => js(\`[...document.querySelectorAll('.window-navigation button')].filter(b=>b.checkVisibility()).map(b=>{
   const r=b.getBoundingClientRect();
   const target=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
   return b.contains(target) ? 'button' : target.className;
 })\`);
 const checkCollapsedToolbar = async () => {
   assert.ok(await js("!!document.querySelector('.sidebar-collapsed .topbar-actions')"));
   assert.deepEqual(await toolbarHits(),['button','button','button','button']);
   assert.ok(await js(toolbarNewNote + "?.checkVisibility() && " + toolbarNewNote + ".matches(':last-child')"));
   assert.equal(await js(toolbarNewNote + ".getAttribute('aria-keyshortcuts')"),await js("document.querySelector('.library-new').getAttribute('aria-keyshortcuts')"));
   assert.ok(await js("[...document.querySelectorAll('.topbar-actions :is(.search-trigger,.mobile-profile)')].every(el=>!el.checkVisibility())"), "Collapsed sidebar exposed search or account in the toolbar");
 };
 const move = (x,y=260) => input({type:'mouseMoved',x,y});
 const peek = "document.querySelector('.sidebar-collapsed[data-sidebar-peek]')";
 const hiddenTree = "!document.querySelector('.notes-library').checkVisibility()";
 const checkPeek = async (width,animated) => {
   const pane = "document.querySelector('.notes-library').nextElementSibling";
   const geometry = pane + ".getBoundingClientRect().toJSON()";
   const original = await js(geometry);
   const title = "document.querySelector('.workspace-title-slot:not(:empty),.workspace-title-fallback').getBoundingClientRect().toJSON()";
   const beforeTitle = await js(title);
   await js("window.beforePeek = document.activeElement");
   await move(4);
   await until(peek);
   if (animated) {
     const frame = await js(\`(() => {
       const anim = document.querySelector('.desktop-shell').getAnimations().find(a=>a.transitionProperty==='--library-peek');
       anim.pause();
       anim.currentTime = 50;
       const tree = document.querySelector('.notes-library');
       const edge = tree.getBoundingClientRect().right;
       const footer = document.querySelector('.sidebar-footer').getBoundingClientRect().right;
       const pane = tree.nextElementSibling.getBoundingClientRect().toJSON();
       anim.play();
       return {edge,footer,pane,title:\${title}};
     })()\`);
     assert.ok(frame.edge>0 && frame.edge<width && Math.abs(frame.edge-frame.footer-1)<0.1);
     assert.deepEqual(frame.pane,original);
     assert.deepEqual(frame.title,beforeTitle);
   } else {
     assert.equal(await js("document.querySelector('.desktop-shell').getAnimations().length"),0);
   }
   await until("document.querySelector('.notes-library').getBoundingClientRect().right==="+width);
   assert.deepEqual(await js(geometry),original);
   assert.ok(await js("document.activeElement===window.beforePeek && localStorage.getItem('nomi.sidebar-collapsed')==='true'"));
   assert.ok(await js("document.elementFromPoint(50,120).closest('.notes-library') && document.elementFromPoint(60,innerHeight-24).closest('.sidebar-footer')"));
   assert.ok(await js("!document.querySelector('.notes-library-resizer').checkVisibility()"));
   assert.deepEqual(await js(title),beforeTitle);
   assert.deepEqual(await toolbarHits(),['button','button','button','window-toolbar']);
   assert.ok(await js(toolbarNewNote+".inert && document.querySelector('.library-new').checkVisibility()"));
   if(width>beforeTitle.left+4) {
     assert.ok(await js("document.elementFromPoint(" + (beforeTitle.left+4) + ",20).matches('.window-toolbar')"),"Covered title must not receive clicks");
   }
   assert.equal(await js("document.querySelector('.sidebar-toggle button').getBoundingClientRect().left"),88);
   await move(width-16);
   await new Promise(r=>setTimeout(r,230));
   assert.ok(await js("!!"+peek));
 };
 const checkSnap = async () => {
   await input({type:'mouseMoved',x:263,y:140});
   await dragDivider('mousePressed',260);
   await dragDivider('mouseMoved',217);
   await until(separator+".getAttribute('aria-valuenow')==='240'");
   assert.ok(await js("!!document.querySelector('.app-shell[data-wide-library] .notes-workspace:not([data-narrow])')"));
   assert.equal(await js("parseFloat(getComputedStyle(document.querySelector('.window-toolbar'),'::before').left)"),240);
   await dragDivider('mouseMoved',216);
   const hidden = hiddenTree;
   await until(hidden);
   await dragDivider('mouseMoved',239);
   assert.ok(await js(hidden));
   await dragDivider('mouseMoved',240);
   await until(separator+".getBoundingClientRect().left===239");
   await dragDivider('mouseMoved',180);
   await dragDivider('mouseReleased',180);
   await until(hidden+" && !document.querySelector('[data-resizing]') && localStorage.getItem('nomi.sidebar-collapsed')==='true'");
   await checkCollapsedToolbar();
   assert.equal(await js(libraryWidth),'240');
   await checkPeek(240,true);
   await shot('peek-'+await js("document.querySelector('.notes-shell')?'notes':'canvas'"));
   await move(550);
   await until(hiddenTree);
   await checkCollapsedToolbar();
   await js("document.querySelector('.sidebar-toggle button').click()");
   await until(separator+".getBoundingClientRect().left===239");
   assert.ok(await js("!" + toolbarNewNote));
   await js(separator+".dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
   await until(separator+".getBoundingClientRect().left===259");
 };
 const checkWindowWidth = async (page) => {
   const saved = "localStorage.getItem('nomi.sidebar-collapsed')";
   const pane = "document.querySelector('.notes-library').nextElementSibling";
   const toggle = "document.querySelector('.sidebar-toggle button')";
   const resize = async (width, open) => {
     win.setSize(width,600);
     await until("innerWidth===" + width + " && " + toggle + ".ariaExpanded==='" + open + "'");
     await until(pane + ".getBoundingClientRect().left===" + (open ? 260 : 0));
     assert.ok(await js(toggle + ".checkVisibility() && document.documentElement.scrollWidth===innerWidth"));
     assert.equal(await js(pane + ".getBoundingClientRect().right"),width);
   };
   await move(360);
   await resize(721,true);
   await resize(720,false);
   await until(hiddenTree);
   await shot(page+'-720');
   await resize(600,false);
   await resize(480,false);
   await shot(page+'-480');
   await move(4);
   await until(peek + " && document.querySelector('.notes-library').getBoundingClientRect().right===240");
   assert.ok(await js("document.querySelector('.library-new').checkVisibility() && document.querySelector('.sidebar-footer').checkVisibility()"));
   assert.equal(await js(pane + ".getBoundingClientRect().width"),480);
   await shot(page+'-480-peek');
   await move(360);
   await until(hiddenTree);
   await resize(721,true);
   assert.equal(await js(saved),'false');
   assert.equal(await js(libraryWidth),'260');
   await resize(720,false);
   await until(hiddenTree);
   await js(toggle + ".click()");
   await resize(690,true);
   await js(toggle + ".click()");
   await resize(721,false);
   await until(hiddenTree);
   assert.equal(await js(saved),'true');
   await js(toggle + ".click()");
   win.setSize(1120,820);
   await until("innerWidth===1120 && " + pane + ".getBoundingClientRect().left===260");
   console.log(page + ' window width: PASS (720/721, 600, 480, peek, manual override, saved width)');
 };
 const checkSlide = async width => {
   const frames = await js(\`(async () => {
     const toggle = document.querySelector('.sidebar-toggle button');
     const tree = document.querySelector('.notes-library');
     const shell = document.querySelector('.desktop-shell');
     const footer = document.querySelector('.sidebar-footer');
     const chat = document.querySelector('.note-chat-sidebar:not([hidden])');
     const frame = () => {
       const r = tree.getBoundingClientRect();
       const icon = toggle.querySelector('svg').getBoundingClientRect();
       const pane = tree.nextElementSibling.getBoundingClientRect();
       return {
         anchor:[icon.x+icon.width/2,icon.y+icon.height/2], width:r.width, edge:r.right,
         content:pane.left, end:pane.right, chat:chat?.getBoundingClientRect().left ?? innerWidth,
         footer:footer.getBoundingClientRect().right + 1,
         visible:tree.checkVisibility()
       };
     };
     const samples = [frame()];
     for (let i = 0; i < 2; i++) {
       toggle.click();
       await Promise.resolve();
       const slide = shell.getAnimations().find(a=>a.transitionProperty==='--library-reveal');
       if (!slide) throw Error('Sidebar did not animate');
       slide.pause();
       slide.currentTime = slide.effect.getTiming().duration / 4;
       samples.push(frame());
       for (const node of [tree,footer,shell])
         for (const anim of node.getAnimations())
           if (anim===slide || anim.transitionProperty==='display') anim.finish();
       await new Promise(resolve=>requestAnimationFrame(resolve));
       samples.push(frame());
     }
     return samples;
   })()\`);
   for (const f of frames) {
     assert.deepEqual(f.anchor,[105,20]);
     assert.equal(f.end,f.chat);
     if (!f.visible) {
       assert.equal(f.content,0);
       continue;
     }
     assert.equal(f.width,width);
     assert.ok(Math.abs(f.edge-f.content)<0.1 && Math.abs(f.edge-f.footer)<0.1,JSON.stringify(f));
   }
   assert.equal(frames[2].visible,false);
   assert.deepEqual([frames[0].edge,frames[2].edge,frames[4].edge],[width,0,width]);
   assert.ok([frames[1],frames[3]].every(f=>f.edge>0 && f.edge<width && f.visible));
 };
 const assertAppFont = async selectors => {
   const family = await js("getComputedStyle(document.body).fontFamily");
   assert.ok(family.includes('Nomi DM Sans') && family.includes('PingFang SC'), 'Missing app font pair');
   for (const selector of selectors) {
     assert.equal(await js("getComputedStyle(document.querySelector(" + JSON.stringify(selector) + ")).fontFamily"), family, selector);
   }
 };
 const languageTest = async () => {
   await js("location.hash='/settings/general'");
   const picker = "document.querySelector('.setting-row .select-trigger')";
   await until(picker);
   const selectLanguage = async (label, lang) => {
     await js(picker + ".click()");
     await until("document.querySelector('[role=option]')");
     await js("[...document.querySelectorAll('[role=option]')].find(e=>e.textContent.trim()===" + JSON.stringify(label) + ").click()");
     await until("document.documentElement.lang===" + JSON.stringify(lang));
   };
   for (const [label,lang,heading] of [['English','en','General'],['简体中文','zh-Hans','通用']]) {
     await selectLanguage(label,lang);
     await until("document.querySelector('.settings-content h1').textContent===" + JSON.stringify(heading));
     assert.equal(await js(picker + ".textContent.trim()"),label);
     await assertAppFont(['.settings-content h1', '.setting-row .select-trigger']);
   }
   await new Promise(r=>{win.webContents.once('did-finish-load',r);win.reload();});
   await until(picker + "?.getAttribute('aria-label')==='应用语言' && document.documentElement.lang==='zh-Hans'");
   await js("Object.defineProperty(navigator,'languages',{configurable:true,value:['en-US']});window.dispatchEvent(new Event('languagechange'))");
   await selectLanguage('跟随系统','en');
   await js("Object.defineProperty(navigator,'languages',{configurable:true,value:['zh-TW']});window.dispatchEvent(new Event('languagechange'))");
   await until("document.documentElement.lang==='zh-Hans'");
   await selectLanguage('English','en');
   await js("location.hash='/notes'");
 };
 await languageTest();
 console.log('Desktop language: PASS (English, Simplified Chinese, follow system, live changes and reload)');
 await until("document.querySelector('.library-new')");
 assert.equal(await js('location.hash'), '#/notes');
 await js("document.querySelector('.library-new').click()");
 await until("document.querySelector('[data-save-state=saved]')");
 await js(\`(async () => {
    const repo = window.canvasFixture.repository("local-device"),
      d = await repo.load();
    const revision = d.revision;
    d.notes = [
      {
        id: "nav.root",
        title: "学习资料",
        blocks: [],
        icon: { type: "emoji", value: "📚" },
      },
      { id: "nav.middle", title: "人工智能", parentId: "nav.root", blocks: ["nav.body"] },
      {
        id: "nav.leaf",
        title: "从基础概念到交互学习的长标题示例文稿",
        parentId: "nav.middle",
        blocks: [],
        icon: { type: "emoji", value: "💡" },
      },
      ...Array.from({ length: 24 }, (_, i) => ({
        id: "nav.extra" + i,
        title: ({
          0: "设计灵感",
          1: "阅读札记",
          2: "Travel Planner",
          3: "十二月回顾",
          4: "Building a personal library of notes, highlights and reading lists",
          5: "项目计划",
          6: "Weekly review",
          20: "Personal Information",
          21: "Info",
          23: "General",
        })[i] ?? "文稿 " + i,
        blocks: [],
      })),
    ];
    d.blocks.push({ id: "nav.body", type: "markdown", source: "测试段落\\\\n\\\\n".repeat(40) + "只在正文出现的关键词 Info" });
    if (${!!process.env.NOMI_CHECK_SEARCH}) {
      d.notes.push({id:"nav.backup",title:"数据库自动备份",blocks:[]});
      for (let i = 0; i < 600; i++) {
        d.notes.push({ id: "scroll." + i, parentId: "nav.root", title: (i < 300 ? "scrolltest " : "Other ") + i, blocks: ["scroll.body." + i] });
        d.blocks.push({ id: "scroll.body." + i, type: "markdown", source: "A scrolltest match in the body." });
      }
    }
    d.board.placements = [];
    d.board.connectors = [];
    d.revision++;
    await repo.save(d, [], revision);
    location.hash = "/notes?note=nav.leaf";
  })()\`);
 await new Promise(r=>{win.webContents.once('did-finish-load',r);win.reload();});
 await until("document.querySelector('.notes-breadcrumb [aria-current=page]')?.textContent.includes('交互学习')");
 assert.equal(await js("[...document.querySelectorAll('.notes-breadcrumb button:not([aria-current]) .notes-breadcrumb-title')].map(x=>x.textContent).join('/')"),'学习资料/人工智能');
 assert.equal(await js("document.querySelector('.workspace-title-slot .notes-breadcrumb')!==null"),true);
 assert.equal(await js("document.querySelectorAll('.notes-breadcrumb').length"),1);
 assert.equal(await js("document.querySelector('.notes-topbar')===null"),true);
 const centeredSearch = "(()=>{const r=document.querySelector('.workspace-search-dialog').getBoundingClientRect();return Math.abs(r.left+r.right-innerWidth)<1 && Math.abs(r.top+r.bottom-innerHeight)<1})()";
 // The group and the entire sidebar are separate view preferences.
 const disclosure = "document.querySelector('.library-disclosure')";
 const treeVisible = "document.querySelector('#notes-tree').checkVisibility()";
 const groupControl = "document.querySelector('.library-group .group-search')";
 const revision = () => js("window.canvasFixture.repository('local-device').load().then(d=>d.revision)");
 const beforeNavigation = await revision();
 const checkBrand = async () => {
   const state = () => js("[location.href, history.length, history.state?.nomiNavigation, ...Array.from(document.querySelectorAll('.window-navigation > button'), b => b.disabled)]");
   const before = await state();
   const point = await js(\`(() => {
     const brand = document.querySelector('.library-home .brand');
     if (brand.tabIndex >= 0 || brand.closest('a,button,[title],[role=link]')) throw Error('Interactive brand');
     const r = brand.getBoundingClientRect();
     return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};
   })()\`);
   for (const type of ['mouseMove','mouseDown','mouseUp'])
     win.webContents.sendInputEvent({type,...point,button:'left',clickCount:1});
   await js("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
   assert.deepEqual(await state(),before,'Clicking Nomi changed route history');
 };
 await checkBrand();
 const checkLauncher = async () => {
   const launcher = await js(\`(() => {
     const button = document.querySelector('.note-chat-launcher');
     const r = button.getBoundingClientRect();
     const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
     return {
       icon: button.querySelector('svg')?.dataset.icon,
       target: [r.width, r.height],
       radius: getComputedStyle(button).borderRadius,
       clickable: hit?.closest('button') === button
     };
   })()\`);
   assert.deepEqual(launcher, {icon:'Sparkles', target:[44,44], radius:'50%', clickable:true});
 };
 await checkLauncher();
 assert.deepEqual(await js("Array.from(document.querySelectorAll('.library-destinations > :is(button,a)'),x=>x.textContent.trim())"), ['New note','Canvas']);
 assert.equal(await js("document.querySelector('.tool-rail')"),null);
 assert.equal(await js("getComputedStyle("+groupControl+").opacity"),'0');
 const groupPoint = await js("(()=>{const r="+disclosure+".getBoundingClientRect();return {x:Math.round(r.left+15),y:Math.round(r.top+12)}})()");
 win.webContents.sendInputEvent({type:'mouseMove',...groupPoint});
 await until("getComputedStyle("+groupControl+").opacity==='1'");
 await js("window.originalReader=document.querySelector('.writing-article');"+disclosure+".click()");
 await until("!"+treeVisible);
 assert.ok(await js("window.originalReader===document.querySelector('.writing-article') && "+disclosure+".getAttribute('aria-expanded')==='false'"));
 assert.ok(await js("document.querySelector('.sidebar-footer').checkVisibility() && document.querySelector('.library-new').checkVisibility()"));
 // Catch even a one-frame replacement of the shared layout by a lazy route.
 await js(\`(() => {
   const nav = document.querySelector('.notes-library nav');
   const fallback = '.notes-loading-library,.canvas-workspace-loading';
   const watch = new MutationObserver(changes => {
     for (const change of changes) for (const node of change.addedNodes) {
       if (node.matches?.(fallback) || node.querySelector?.(fallback)) window.showedFallback = true;
     }
   });
   watch.observe(document.querySelector('#main-content'), {subtree:true,childList:true});
   window.checkSharedNav = () => nav === document.querySelector('.notes-library nav') && nav.checkVisibility() && !window.showedFallback;
   window.stopNavWatch = () => watch.disconnect();
 })()\`);
 await js("document.querySelector('.library-destinations a[href*=canvas]').click()");
 await until("document.querySelector('.canvas-workspace') && document.querySelector('.library-destinations [aria-current=page]')");
 assert.ok(await js("window.checkSharedNav()"), 'Canvas replaced the sidebar or showed a full workspace placeholder');
 await checkBrand();
 await checkWindowWidth('canvas');
 await checkSlide(260);
 await checkSnap();
 assert.equal(await js(treeVisible),false);
 await js(disclosure+".focus()");
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'Space'});
 win.webContents.sendInputEvent({type:'keyUp',keyCode:'Space'});
 await until(treeVisible);
 assert.equal(await js("!!document.querySelector('.canvas-viewport.space-panning')"),false);
 await js("document.querySelector('[data-note-row$=leaf] .notes-list-select').click()");
 await until("document.querySelector('.notes-breadcrumb [aria-current=page]')?.textContent.includes('交互学习')");
 assert.ok(await js("window.checkSharedNav()"), 'Returning to Notes replaced the sidebar');
 await js("window.stopNavWatch()");
 assert.ok(await js(treeVisible));
 assert.ok(await js("document.querySelector('.sidebar-footer > .rail-profile:only-child')?.checkVisibility()"));
 await js("document.querySelector('.rail-profile').focus()");
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'});
 win.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'});
 const settingsItem = "Array.from(document.querySelectorAll('.workspace-menu [role=menuitem]')).find(item => item.textContent.startsWith('Settings'))";
 await until(settingsItem + "?.checkVisibility()");
 await js(settingsItem + ".click()");
 await until("document.querySelector('.settings-return')");
 await js("localStorage.setItem('nomi:notes:local-device:library-width','160');document.querySelector('.settings-return').click()");
 await until("document.querySelector('.notes-breadcrumb [aria-current=page]')?.textContent.includes('交互学习')");
 await until(libraryWidth+"==='240'");
 assert.equal(await js(separator+".getAttribute('aria-valuemin')"),'240');
 await js(separator+".dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
 assert.ok(await js("document.querySelector('.sidebar-footer .profile-avatar').offsetWidth===24 && document.querySelector('.sidebar-footer').getBoundingClientRect().left===0"));
 assert.equal(await js("[...document.querySelectorAll('.window-navigation > button')].filter(b=>b.checkVisibility()).length"),2);
 await js("document.querySelector('.library-search').click()");
 await until("document.activeElement?.matches('.workspace-search-input')");
 await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
 await until("!document.querySelector('.workspace-search-dialog')");
 assert.equal(await revision(),beforeNavigation);
 console.log('Shared sidebar: PASS (hover, collapse, Canvas, keyboard, note selection and revision)');
 const checkSidebarToggle = async expanded => {
   const geometry = await js(\`(() => {
     const button = document.querySelector('.sidebar-toggle button');
     const icon = button.querySelector('svg');
     const target = button.getBoundingClientRect();
     const ink = icon.getBBox();
     const scale = icon.getBoundingClientRect().width / icon.viewBox.baseVal.width;
     return {
       target: [target.width,target.height],
       drawing: [ink.width, ink.height].map(v => Math.round(v * scale * 10) / 10),
       expanded: button.getAttribute('aria-expanded')
     };
   })()\`);
   assert.deepEqual(geometry,{target:[34,34],drawing:[13.3,11.5],expanded:String(expanded)});
 };
 await checkSidebarToggle(true);
 await checkWindowWidth("notes");
 const checkDivider = async (key, width) => {
   if (key) {
     await js("document.querySelector('.notes-library-resizer').dispatchEvent(new KeyboardEvent('keydown',{key:'"+key+"',bubbles:true}))");
     await until("document.querySelector('.notes-library').offsetWidth==="+width);
   }
   const layout = await js(\`(() => {
     const rect = selector => document.querySelector(selector).getBoundingClientRect();
     const edge = rect('.notes-main').left;
     const toolbar = document.querySelector('.window-toolbar');
     const nav = rect('.window-navigation');
     const toggle = rect('.sidebar-toggle button');
     return {
       tree: rect('.notes-library').width,
       seam: parseFloat(getComputedStyle(toolbar,'::before').left) === edge && nav.right === edge,
       buttons: toggle.left === 88 && toggle.width === 34 &&
         toggle.left >= rect('.native-window-space').right + 4 && toggle.right <= rect('.window-navigation > button').left,
       path: rect('.workspace-title-slot').left > edge && rect('.workspace-title-slot').right <= rect('.topbar-actions').left,
       flush: rect('.notes-main').right === innerWidth && rect('.notes-main').bottom === innerHeight,
       search: document.querySelector('.library-search').checkVisibility() && !document.querySelector('.search-trigger').checkVisibility()
     };
   })()\`);
   assert.deepEqual(layout,{tree:width,seam:true,buttons:true,path:true,flush:true,search:true});
   await checkSlide(width);
 };
 await checkDivider(null,260);
 await js("document.querySelector('.note-chat-launcher').click()");
 await until("document.querySelector('.note-chat-sidebar:not([hidden])')");
 await checkSlide(260);
 await js("document.querySelector('.note-chat-sidebar header button:last-child').click()");
 await until("document.querySelector('.note-chat-launcher')");
 await checkSnap();
 // Escape restores the open state and the width from the start of the drag.
 await input({type:'mouseMoved',x:263,y:140});
 await dragDivider('mousePressed',260);
 await dragDivider('mouseMoved',180);
 await until("document.querySelector('.sidebar-collapsed')");
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});
 win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});
 await until("!document.querySelector('.sidebar-collapsed,[data-resizing]') && "+libraryWidth+"==='260'");
 await dragDivider('mouseReleased',180);
 await until(separator+".getBoundingClientRect().left===259");
 assert.equal(await revision(),beforeNavigation);
 console.log('macOS sidebar: PASS (minimum, toolbar, drag collapse, reverse, release, Escape, legacy width)');
 await checkDivider("Home",240);
 await checkDivider("End",480);
 await js("document.querySelector('.sidebar-toggle button').click()");
 await until(hiddenTree);
 await checkPeek(480,true);
 await shot('peek-over-title');
 await js("document.querySelector('.sidebar-toggle button').click()");
 await until("document.querySelector('.notes-main').getBoundingClientRect().left===480");
 assert.ok(await js("document.querySelector('.workspace-title-slot').getBoundingClientRect().left>480"));
 await js("document.querySelector('.notes-library-resizer').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
 await until("document.querySelector('.notes-library').offsetWidth===260");
 assert.equal(await js("document.querySelector('.notes-library input')===null && document.querySelector('.library-group .group-search').getAttribute('aria-label')==='Search notes'"),true);
 await js("document.querySelector('.library-group .group-search').click()");
 await until("document.activeElement?.matches('.workspace-search-input')");
 assert.equal(await js(centeredSearch),true);
 await assertAppFont(['.notes-library h1', '.notes-title-text', '.notes-breadcrumb-title', '.library-home .brand > span', '.workspace-search-input']);
 const fontRoles = await js(\`(async () => {
   const root = document.documentElement;
   const family = selector => getComputedStyle(document.querySelector(selector)).fontFamily;
   const mark = getComputedStyle(document.querySelector('.library-home .brand > span'));
   const face = await document.fonts.load('700 19px "Nomi DM Sans"', 'Nomi');
   const title = family('.writing-title');
   const readingScale = () => ['.writing-title', '.tiptap p'].map(selector => {
     const style = getComputedStyle(document.querySelector(selector));
     return style.fontSize + '/' + style.lineHeight;
   });
   const roles = { weight: mark.fontWeight, loaded: face[0]?.status, title };
   const { runtime, platform } = root.dataset;
   try {
     root.dataset.runtime = 'web';
     roles.webScale = readingScale();
     roles.web = [family('body'), family('.writing-title'), family('.tiptap p')];
     root.dataset.runtime = 'desktop';
     root.dataset.platform = 'linux';
     roles.otherDesktopScale = readingScale();
     roles.otherDesktop = [family('body'), family('.writing-title'), family('.tiptap p')];
   } finally {
     Object.assign(root.dataset, { runtime, platform });
   }
   return roles;
 })()\`);
 assert.deepEqual(fontRoles.webScale, ['28px/38px','16px/25px']);
 assert.deepEqual(fontRoles.otherDesktopScale, fontRoles.webScale);
 assert.equal(fontRoles.weight, '700');
 assert.equal(fontRoles.loaded, 'loaded');
 assert.match(fontRoles.title, /Nomi Spectral Prose.*PingFang SC/);
 for (const family of [...fontRoles.web, ...fontRoles.otherDesktop]) {
   assert.match(family, /Nomi Spectral.*PingFang SC/);
 }
 const metrics = async selector => js("(()=>{const el=document.querySelector("+JSON.stringify(selector)+"),s=getComputedStyle(el);return [s.fontSize,s.lineHeight,el.getBoundingClientRect().height]})()");
 assert.deepEqual(await metrics('.notes-library h1'),['14px','20px',30]);
 assert.deepEqual(await metrics('.notes-list-select'),['14px','20px',30]);
 assert.deepEqual(await metrics('.writing-title'),['28px','32px',32]);
 assert.deepEqual(await metrics('.workspace-search-input'),['14px','20px',44]);
 assert.equal(await js("getComputedStyle(document.querySelector('#notes-tree')).rowGap"),'1px');
 const searchHeight = "document.querySelector('.workspace-search-dialog').getBoundingClientRect().height";
 assert.equal(await js(searchHeight),504);
 if (process.env.NOMI_CHECK_SEARCH) {
   await js("window.nomiDesktop.searchWords = q => q === '数据库备份' ? Promise.resolve(['数据库','备份']) : Promise.reject(Error('Unavailable')); void 0");
   await win.webContents.insertText('数据库备份');
   await until("document.querySelector('[aria-label^=Related] .search-result-title')?.textContent === '数据库自动备份'");
   assert.equal(await js("document.querySelectorAll('.search-result-title mark').length"),2);
   await js("document.activeElement.select()");
   await win.webContents.insertText('数据库自动备份');
   await until("document.querySelector('.search-result-title mark')?.textContent === '数据库自动备份'");
   await js("delete window.nomiDesktop.searchWords;document.activeElement.select()");
 }
 await win.webContents.insertText('文稿');
 await until("document.querySelectorAll('.search-results [role=option]').length>15");
 assert.equal(await js(searchHeight),504);
 assert.ok(await js("document.querySelector('.search-results').scrollHeight > document.querySelector('.search-results').clientHeight"));
 await js("document.activeElement.select()");
 await win.webContents.insertText('zzznothing');
 await until("document.querySelector('.search-empty')");
 assert.equal(await js(searchHeight),504);
 await js("document.activeElement.select()");
 await win.webContents.insertText('只在正文出现的关键词');
 await until("document.querySelectorAll('.search-results [role=option]').length===1");
 assert.equal(await js(searchHeight),504);
 assert.equal(await js("document.querySelector('.search-results .search-result-title').textContent"),'人工智能');
 assert.equal(await js("document.querySelector('.search-snippet mark').textContent"),'只在正文出现的关键词');
 assert.equal(await js(centeredSearch),true);
 await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
 await until("location.hash.endsWith('note=nav.middle') && !document.querySelector('.workspace-search-dialog')");
 await until("CSS.highlights.has('nomi-search') && document.querySelector('.notes-scroll').scrollTop>0");
 const manuscriptBar = await js(\`(() => {
   const pane = document.querySelector('.notes-scroll');
   const style = part => getComputedStyle(pane, '::-webkit-scrollbar' + part);
   const original = document.documentElement.dataset.theme;
   try {
     return ['light','dark'].every(theme => {
       document.documentElement.dataset.theme = theme;
       const thumb = style('-thumb');
       return ['', '-track', '-track-piece'].every(part => {
         const rail = style(part);
         return rail.backgroundColor === 'rgba(0, 0, 0, 0)' && rail.backgroundImage === 'none' &&
           rail.borderLeftWidth === '0px' && rail.boxShadow === 'none';
       }) && thumb.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
         parseFloat(style('').width) - parseFloat(thumb.borderLeftWidth) - parseFloat(thumb.borderRightWidth) === 6;
     });
   } finally {
     if (original == null) delete document.documentElement.dataset.theme;
     else document.documentElement.dataset.theme = original;
   }
 })()\`);
 assert.ok(manuscriptBar, 'Manuscript scrollbar should show only a slim thumb in both themes');
 const reading = await js(\`(async () => {
   const pane = document.querySelector('.notes-scroll');
   const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
   const start = pane.scrollTop;
   const controlsVisible = () => ['.topbar-actions', '.library-search'].every(selector => {
     const control = document.querySelector(selector);
     return control?.checkVisibility({opacityProperty:true, visibilityProperty:true}) &&
       getComputedStyle(control).pointerEvents !== 'none';
   });
   if (!controlsVisible()) throw Error('Search hid document controls');
   pane.scrollTop = 0;
   await frame();
   const prose = pane.querySelector('.tiptap');
   const text = getComputedStyle(prose.querySelector('p'));
   const bold = await document.fonts.load('700 28px "Nomi Spectral Prose"', 'Notes');
   if (bold.length !== 1 || bold[0].status !== 'loaded') throw Error('Missing offline bold font');
   const faces = await document.fonts.load('15px "Nomi Spectral Prose"', 'Vibe Coding');
   if (text.fontFamily !== getComputedStyle(pane.querySelector('.writing-title')).fontFamily || faces.length !== 1 || faces[0].status !== 'loaded') throw Error('Missing offline reading font');
   const box = prose.getBoundingClientRect();
   const wheel = async deltaY => {
     pane.dispatchEvent(new WheelEvent('wheel', {deltaY, bubbles:true}));
     pane.scrollTop += deltaY;
     await frame();
   };
   await wheel(28);
   await wheel(30);
   await new Promise(r => setTimeout(r,220));
   const visibleDown = controlsVisible();
   const stable = prose.getBoundingClientRect().width === box.width && Math.abs(box.top - prose.getBoundingClientRect().top - 58) < 1;
   await wheel(-18);
   const visibleUp = controlsVisible();
   pane.scrollTop = start;
   return [text.fontSize,text.lineHeight,text.marginBottom,visibleDown,stable,visibleUp];
 })()\`);
 assert.deepEqual(reading,['15px','24px','0px',true,true,true]);
 if (process.env.NOMI_CHECK_SEARCH) {
   await js("window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',metaKey:true,bubbles:true}))");
   await until("document.activeElement?.matches('.workspace-search-input')");
   await win.webContents.insertText("scrolltest");
   const list = "document.querySelector('.search-results')";
   const active = "document.getElementById(document.activeElement.getAttribute('aria-activedescendant'))";
   const key = name => js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'" + name + "',bubbles:true}))");
   await until(list + ".scrollHeight > 26000");
   assert.ok(await js(list + ".querySelectorAll('[role=option]').length < 70"));
   const firstId = await js(active + ".id");
   await key("ArrowUp");
   await until(active + "?.getAttribute('aria-posinset')==='300' && " + list + ".scrollTop > 26000");
   assert.ok(await js(active + ".querySelector('.search-snippet mark') !== null"));
   await key("ArrowDown");
   await until(list + ".scrollTop < 50");
   assert.equal(await js(active + ".id"),firstId);
   await js(list + ".scrollTop=18000");
   const underPointer = "(()=>{const r=" + list + ".getBoundingClientRect();return document.elementFromPoint(r.left+90,r.top+160)?.closest('[role=option]')})()";
   await until(underPointer + "?.querySelector('.search-snippet mark')");
   assert.equal(await js(active + ".id"),firstId);
   const hovered = await js(underPointer + ".id");
   await js(underPointer + ".dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'mouse'}))");
   assert.equal(await js(active + ".id"),firstId);
   await js(underPointer + ".dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'mouse',movementY:3}))");
   await until(active + "?.id===" + JSON.stringify(hovered));
   assert.ok(await js(list + ".querySelectorAll('[role=option]').length < 70"));
   await key("Enter");
   await until("!document.querySelector('.workspace-search-dialog') && location.hash.endsWith(" + JSON.stringify(hovered.slice("workspace-result-note-".length)) + ")");
   console.log('Search scrolling: PASS (600 results, bounded rows, keyboard wrap, hover and Enter)');
   for (let i = 0; i < 4; i++) {
     if (i === 3) {
       await new Promise(r=>{win.webContents.once('did-finish-load',r);win.reload();});
       await until("document.querySelector('.writing-title')?.value==='Personal Information'");
     }
     await js("window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',metaKey:true,bubbles:true}))");
     await until("document.activeElement?.matches('.workspace-search-input')");
     assert.equal(await js(searchHeight),504);
     await win.webContents.insertText("info");
     await until("document.querySelector('.search-snippet mark')?.textContent==='Info'");
     assert.equal(await js(searchHeight),504);
     assert.equal(await js(centeredSearch),true);
     const first = await js("document.querySelector('.search-result-title').textContent");
     if (i === 0) {assert.equal(first,"Info"); await shot('search-info');}
     if (i === 3) {
       assert.equal(first,"Personal Information");
       await shot("search-learned");
       win.setSize(390,600);
       await until("innerWidth===390");
       const narrow = await js(searchHeight);
       assert.ok(narrow < 504);
       await js("document.activeElement.select()");
       await win.webContents.insertText("文稿");
       await until("document.querySelectorAll('.search-results [role=option]').length>15");
       assert.equal(await js(searchHeight),narrow);
       assert.equal(await js(centeredSearch),true);
       break;
     }
     await js("document.getElementById('workspace-result-note-nav.extra20').click()");
     await until("location.hash.endsWith('nav.extra20') && !document.querySelector('.workspace-search-dialog')");
   }
   console.log('Workspace search: PASS (fixed height, overflow, snippets, highlight, exact title and learned preference)');
   app.exit(0);
   return;
 }
 await js("location.hash='/notes?note=nav.leaf'");
 await until("document.querySelector('[data-note-row][data-selected]')?.dataset.noteRow==='nav.leaf'");
 // Size the viewport around the actual last row, independent of the title bar and row count.
 const originalHeight = await js('innerHeight');
 const fitHeight = await js(\`(() => {
   const tree = document.querySelector('.notes-library nav');
   tree.scrollTop = 0;
   const last = [...tree.querySelectorAll('[data-note-row]')].at(-1);
   return innerHeight + last.getBoundingClientRect().bottom - tree.getBoundingClientRect().bottom;
 })()\`);
 const afterResize = () => js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
 const sidebarFade = "getComputedStyle(document.querySelector('.notes-library'),'::after').opacity";
 const checkFade = visible => until(sidebarFade + (visible ? " === '1'" : " === '0'"));
 for (const spare of [44, 0, -1, 1]) {
   const height = fitHeight + spare;
   await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
     width:1120, height, deviceScaleFactor:0, mobile:false
   });
   await until('innerHeight===' + height);
   await afterResize();
   const { overflow, tail } = await js(\`(() => {
     const tree = document.querySelector('.notes-library nav');
     return { overflow:tree.scrollHeight > tree.clientHeight, tail:tree.querySelector('.notes-tree-end').offsetHeight };
   })()\`);
   assert.equal(overflow, spare < 0, 'Sidebar spare height: ' + spare);
   if (spare >= 0) assert.equal(tail, spare);
   await checkFade(spare < 0);
 }
 await win.webContents.debugger.sendCommand('Emulation.clearDeviceMetricsOverride');
 await until('innerHeight===' + originalHeight);
 await afterResize();
 const sidebarScroll = await js(\`(() => {
   const sidebar = document.querySelector('.notes-library');
   const tree = sidebar.querySelector('nav');
   const innerRight = sidebar.getBoundingClientRect().right - parseFloat(getComputedStyle(sidebar).borderRightWidth);
   const bounds = tree.getBoundingClientRect();
   const headerBottom = sidebar.querySelector('.library-new').getBoundingClientRect().bottom + 1;
   const innerBottom = sidebar.getBoundingClientRect().bottom - parseFloat(getComputedStyle(sidebar).paddingBottom);
   const divider = document.querySelector('.notes-library-resizer').getBoundingClientRect();
   tree.scrollTop = tree.scrollHeight;
   const scrolled = tree.scrollTop > 0;
   tree.scrollTop = 0;
   return { flush: bounds.right === innerRight, flushTop: bounds.top === headerBottom,
     flushBottom: bounds.bottom === innerBottom, accessible: divider.left >= bounds.right, scrolled };
 })()\`);
 assert.deepEqual(sidebarScroll, { flush: true, flushTop: true, flushBottom: true, accessible: true, scrolled: true });
 const sidebarPositions = () => js(\`(() => {
   const rect = selector => document.querySelector(selector).getBoundingClientRect();
   const line = getComputedStyle(document.querySelector('.library-pinned'), '::after');
   return { pinned:rect('.library-new').top, canvas:rect('.library-destinations a[href*=canvas]').top,
     notes:rect('.library-group').top, first:rect('[data-note-row]').top,
     divider:line.content !== 'none' && line.height === '1px' };
 })()\`);
 await afterResize();
 const atTop = await sidebarPositions();
 assert.equal(atTop.divider,false);
 const thumbPoint = await js(\`(() => {
   const tree = document.querySelector('.notes-library nav');
   const rect = tree.getBoundingClientRect();
   const width = parseFloat(getComputedStyle(tree, '::-webkit-scrollbar').width);
   const thumb = getComputedStyle(tree, '::-webkit-scrollbar-thumb');
   return { x: Math.floor(rect.right - width / 2), y: Math.ceil(rect.top + 12),
     visibleWidth: width - parseFloat(thumb.borderLeftWidth) - parseFloat(thumb.borderRightWidth) };
 })()\`);
 assert.equal(thumbPoint.visibleWidth, 6);
 const {x, y} = thumbPoint;
 const thumbColor = "getComputedStyle(document.querySelector('.notes-library nav'),'::-webkit-scrollbar-thumb').backgroundColor";
 const transparent = "rgba(0, 0, 0, 0)";
 await until(thumbColor + " === '" + transparent + "'");
 // Reveal the native thumb as a user would before grabbing it.
 await input({type:'mouseWheel', x:x-40, y:y+40, deltaX:0, deltaY:8});
 await until("document.querySelector('.notes-library nav[data-scrolling]')");
 const startScroll = await js("document.querySelector('.notes-library nav').scrollTop");
 await input({type:'mouseMoved',x,y});
 await input({type:'mousePressed',button:'left',buttons:1,x,y,clickCount:1});
 for (let dy=10; dy<=60; dy+=10) {
   await input({type:'mouseMoved',button:'left',buttons:1,x,y:y+dy});
 }
 await until("document.querySelector('.notes-library nav').scrollTop > " + startScroll);
 const distance = await js("document.querySelector('.notes-library nav').scrollTop");
 const down = await sidebarPositions();
 assert.equal(down.pinned,atTop.pinned);
 for (const item of ['canvas','notes','first']) assert.equal(down[item],atTop[item]-distance,item);
 assert.equal(down.divider,true);
 const pixelAt = async (x,y) => [...(await win.webContents.capturePage({x,y,width:1,height:1})).toBitmap().subarray(0,3)];
 const trackColor = await pixelAt(x+4,y+60);
 await until("getComputedStyle(document.querySelector('.notes-library nav')).getPropertyValue('--tree-thumb-color') === '" + transparent + "'");
 assert.notDeepEqual(await pixelAt(x,y+60), trackColor, 'Thumb stays visible while held');
 await input({type:'mouseReleased',button:'left',buttons:0,x,y:y+60,clickCount:1});
 await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
 assert.deepEqual(await pixelAt(x,y+60), trackColor, 'Idle thumb hides even under the pointer');
 assert.equal((await sidebarPositions()).divider,true);
 await shot('sidebar-scrolled');
 const captureFooter = async name => {
   const clip = await js("(() => {const {width,bottom} = document.querySelector('.notes-library').getBoundingClientRect();return {x:0,y:bottom-140,width,height:140};})()");
   writeFileSync(${JSON.stringify(report)}+'/'+name+'.png',(await win.webContents.capturePage(clip)).toPNG());
 };
 await captureFooter('sidebar-fade-light');
 await checkFade(true);
 assert.equal(await js("getComputedStyle(document.querySelector('.notes-library'),'::after').pointerEvents"),'none');
 const scrollPane = "document.querySelector('.notes-library nav')";
 const settledScroll = await js(scrollPane + ".scrollTop");
 assert.ok(settledScroll > 0);
 for (const [route, ready] of [['/canvas','.canvas-workspace'],['/notes?note=nav.leaf','.writing-article']]) {
   await js("location.hash="+JSON.stringify(route));
   await until("document.querySelector("+JSON.stringify(ready)+")?.checkVisibility()");
   await afterResize();
   assert.equal(await js(scrollPane + ".scrollTop"), settledScroll, 'Sidebar scroll changed on ' + route);
 }
 // A blank drop target remains below the last note. Do not hint at more content there.
 await js(scrollPane + ".scrollTop = " + scrollPane + ".scrollHeight - " + scrollPane + ".clientHeight - 30");
 await checkFade(false);
 assert.ok(await js(scrollPane + ".scrollTop + " + scrollPane + ".clientHeight < " + scrollPane + ".scrollHeight"));
 await js(scrollPane + ".scrollTop = " + scrollPane + ".scrollHeight");
 await afterResize();
 assert.equal(await js(sidebarFade),"0");
 await captureFooter('sidebar-end');
 await js("document.querySelector('.notes-library nav').scrollTop = 0");
 await afterResize();
 assert.deepEqual(await sidebarPositions(),atTop);
 await checkFade(true);
 await until(thumbColor + " !== '" + transparent + "'");
 await until(thumbColor + " === '" + transparent + "'");
 await js(disclosure + ".click()");
 await checkFade(false);
 await js(disclosure + ".click()");
 await checkFade(true);
 const parentRow = "document.querySelector('[data-note-row$=root]')";
 const leafRow = "document.querySelector('[data-note-row$=leaf]')";
 const icon = parentRow + ".querySelector('.notes-row-toggle .note-icon-image')";
 const arrow = parentRow + ".querySelector('.notes-row-toggle > svg')";
 const title = parentRow + ".querySelector('.notes-list-select')";
 const hoverRow = async row => {
   const point = await js("(() => { const r = " + row + ".getBoundingClientRect(); return {x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2)} })()");
   win.webContents.sendInputEvent({type: 'mouseMove', ...point});
   await until(row + ".matches(':hover')");
 };
 await hoverRow(leafRow);
 assert.equal(await js(leafRow + ".querySelector('.notes-row-toggle') === null"), true);
 assert.equal(await js(icon + ".checkVisibility()"), true);
 assert.equal(await js(arrow + ".checkVisibility()"), false);
 const titleLeft = await js(title + ".getBoundingClientRect().left");
 await hoverRow(parentRow);
 assert.equal(await js(arrow + ".checkVisibility()"), true);
 assert.equal(await js(icon + ".checkVisibility()"), false);
 assert.equal(await js(title + ".getBoundingClientRect().left"), titleLeft);
 await js("(async()=>{window.navRevision=(await window.canvasFixture.repository('local-device').load()).revision})()");
 const middleRow = "document.querySelector('[data-note-row$=middle]')";
 const toggle = parentRow + ".querySelector('.notes-row-toggle')";
 await js(toggle + ".click()");
 await until(parentRow + ".getAttribute('aria-expanded') === 'false' && !" + middleRow);
 assert.equal(await js("location.hash"), '#/notes?note=nav.leaf');
 await js(title + ".click()");
 await until(parentRow + ".getAttribute('aria-expanded') === 'true' && " + middleRow + " && location.hash.endsWith('note=nav.root')");
 await js(title + ".click()");
 await until(title + ".getAttribute('aria-expanded') === 'false' && !" + middleRow);
 assert.equal(await js("document.querySelector('.writing-title').value"), '学习资料');
 await js(title + ".click()");
 await until(title + ".getAttribute('aria-expanded') === 'true' && " + middleRow);
 await js(leafRow + ".querySelector('.notes-list-select').click()");
 await until("location.hash.endsWith('note=nav.leaf') && " + leafRow + ".getAttribute('aria-selected') === 'true'");
 await js(title + ".click()");
 await until("location.hash.endsWith('note=nav.root') && !" + middleRow);
 await js(toggle + ".click()");
 await until(middleRow);
 await js("location.hash='/notes?note=nav.leaf'");
 await until("document.querySelector('.notes-breadcrumb [aria-current=page]')?.textContent.includes('交互学习')");
 await shot('breadcrumb-light');
 await js("document.querySelector('.notes-breadcrumb button:not([aria-current])').click()");
 await until("document.querySelector('.writing-title')?.value==='学习资料'");
 assert.equal(await js("document.querySelectorAll('.notes-breadcrumb button:not([aria-current])').length"),0);
 assert.equal(await js("(async()=>(await window.canvasFixture.repository('local-device').load()).revision===window.navRevision)()"),true);
 await js("location.hash='/notes?note=nav.leaf'");
 await until("document.querySelector('.notes-breadcrumb [aria-current=page]')?.textContent.includes('交互学习')");
 await js("document.documentElement.dataset.theme='dark'");await shot('breadcrumb-dark');
 await checkFade(true);
 await captureFooter('sidebar-fade-dark');
 win.setSize(390,820);
 await until("innerWidth===390");
 assert.equal(await js("document.documentElement.scrollWidth===innerWidth"),true);
 await js("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
 assert.equal(await js("(()=>{const n=document.querySelector('.notes-breadcrumb'),c=n.querySelector('[aria-current=page]');return c.getBoundingClientRect().left>=n.getBoundingClientRect().left-1 && c.getBoundingClientRect().right<=n.getBoundingClientRect().right+1})()"),true);
 assert.deepEqual(await metrics('.writing-title'),['28px','32px',32]);
 await checkLauncher();
 await shot('breadcrumb-mobile');win.setSize(1120,820);
 await until("innerWidth===1120 && document.querySelector('[aria-label=\\"Collapse sidebar\\"]')");
 await motion('reduce');
 await js("document.documentElement.dataset.theme='light';document.querySelector('[aria-label=\\"Collapse sidebar\\"]').click()");
 await until("document.querySelector('.sidebar-collapsed')");
 await checkSidebarToggle(false);
 assert.equal(await js("getComputedStyle(document.querySelector('.notes-library')).display"),'none');
 await checkCollapsedToolbar();
 assert.ok(await js("document.querySelector('.notes-main').getBoundingClientRect().left===0 && !document.querySelector('.note-view-trigger') && document.querySelector('.notes-breadcrumb-current').checkVisibility() && document.querySelector('.notes-page-menu').checkVisibility()"));
 await shot('collapsed-notes');
 await move(5);
 await move(420);
 await new Promise(r=>setTimeout(r,150));
 assert.ok(await js(hiddenTree));
 await input({type:'mouseMoved',button:'left',buttons:1,x:3,y:260});
 await new Promise(r=>setTimeout(r,150));
 assert.ok(await js(hiddenTree));
 await move(420);
 await checkPeek(260,false);
 await shot('peek-default');
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});
 win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});
 await until(hiddenTree);
 await js("document.documentElement.dataset.theme='dark'");
 await checkPeek(260,false);
 await shot('peek-dark');
 await js("document.querySelector('.library-search').click()");
 await until(hiddenTree+" && document.activeElement?.matches('.workspace-search-input')");
 await move(4);
 await new Promise(r=>setTimeout(r,150));
 assert.ok(await js(hiddenTree));
 await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
 await until("!document.querySelector('.workspace-search-dialog')");
 await move(380);
 await checkPeek(260,false);
 await js("document.querySelector('.sidebar-toggle button').click()");
 await move(550);
 await until("!document.querySelector('.sidebar-collapsed') && localStorage.getItem('nomi.sidebar-collapsed')==='false'");
 assert.equal(await js("document.querySelector('.notes-main').getBoundingClientRect().left"),260);
 await js("document.documentElement.dataset.theme='light';document.querySelector('.sidebar-toggle button').click()");
 await until(hiddenTree);
 console.log('Sidebar peek: PASS (edge dwell, overlay geometry, motion, mouse exit, Escape and pinning)');
 await js("location.hash='/settings/appearance'");
 await until("document.querySelector('.settings-content h1')?.textContent==='Appearance'");
 assert.ok(await js("!" + toolbarNewNote));
 assert.equal(await js("!!document.querySelector('.sidebar-toggle,.mobile-menu')"),false);
 assert.equal(await js("getComputedStyle(document.querySelector('#workspace-sidebar')).display!=='none'"),true);
 await js("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'b',metaKey:true,bubbles:true}))");
 assert.equal(await js("!!document.querySelector('.sidebar-collapsed')"),false);
 assert.equal(await js("localStorage.getItem('nomi.sidebar-collapsed')"),'true');
 await shot('settings-light');
 win.setSize(390,820);await until("innerWidth===390");
 assert.equal(await js("document.documentElement.scrollWidth===innerWidth"),true);
 assert.equal(await js("[...document.querySelectorAll('#workspace-sidebar .settings-nav-link')].every(x=>{const r=x.getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=innerWidth})"),true);
 await shot('settings-mobile');
 await js("location.hash='/notes?note=nav.leaf'");
 await until("document.querySelector('.notes-breadcrumb')");
 assert.equal(await js("!!document.querySelector('.sidebar-collapsed')"),true);
 for (const account of ['fixture-account-a', 'fixture-account-b', '']) {
   await js('localStorage.setItem("fixture.chatgpt-account",'+JSON.stringify(account)+')');
   await new Promise(resolve=>{win.webContents.once('did-finish-load',resolve);win.reload();});
   await until("[...document.querySelectorAll('[data-note-row]')].some(e=>e.dataset.noteRow==='nav.leaf')");
   await js("location.hash='/canvas'");
   await until("document.querySelector('.canvas-workspace')");
   await js("location.hash='/notes?note=nav.leaf'");
   await until("[...document.querySelectorAll('[data-note-row][data-selected]')].some(e=>e.dataset.noteRow==='nav.leaf')");
   assert.equal(await js("document.querySelectorAll('[data-note-row]').length"),27);
 }
 // Visit more than eight documents, revisit one, then reload on another page.
 for (const id of ['nav.extra7','nav.extra6','nav.extra5','nav.extra0','nav.extra1','nav.extra2','nav.extra3','nav.extra4','nav.extra1','nav.leaf']) {
   await js("location.hash='/notes?note="+id+"'");
   await until("document.querySelector('[data-note-row][data-selected]')?.dataset.noteRow==="+JSON.stringify(id));
 }
 // A new launch URL has no hash; restore the saved note instead of Canvas.
 await until("localStorage.getItem('nomi.last-route')==='#/notes?note=nav.leaf'");
 await win.loadFile(${JSON.stringify(join(output, "index.html"))});
 await until("document.querySelector('.notes-breadcrumb [aria-current=page]')?.textContent.includes('交互学习')");
 assert.equal(await js('location.hash'), '#/notes?note=nav.leaf');
 const openRecents = async () => {
   await js("document.querySelector('.notes-breadcrumb-current').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerType:'mouse'}))");
   await until("document.querySelector('.notes-recent-menu [aria-current=page]')");
   return js("[...document.querySelectorAll('.notes-recent-menu [role=menuitem]')].map(item=>item.dataset.noteId)");
 };
 const switchRecent = async id => {
   await js("[...document.querySelectorAll('.notes-recent-menu [role=menuitem]')].find(item=>item.dataset.noteId==="+JSON.stringify(id)+").click()");
   await until("!document.querySelector('.notes-recent-menu') && document.querySelector('[data-note-row][data-selected]')?.dataset.noteRow==="+JSON.stringify(id));
 };
 const expectedNotes = ['nav.leaf','nav.extra1','nav.extra4','nav.extra3','nav.extra2','nav.extra0','nav.extra5','nav.extra6'];
 assert.deepEqual(await openRecents(),expectedNotes);
 await shot('recent-notes-narrow');
 assert.deepEqual(await metrics('.notes-breadcrumb-current'),['12px','20px',28]);
 assert.deepEqual(await metrics('.notes-recent-menu .dropdown-item'),['13px','20px',28]);
 assert.ok(await js("(()=>{const menu=document.querySelector('.notes-recent-menu'),r=menu.getBoundingClientRect();return r.left>=7 && r.right<=innerWidth-7 && menu.scrollWidth<=menu.clientWidth})()"));
 const recentTitle = "document.querySelectorAll('.notes-recent-menu .notes-breadcrumb-title')";
 assert.ok(await js(recentTitle+"[2].scrollWidth>"+recentTitle+"[2].clientWidth"));
 await js("document.documentElement.dataset.theme='dark'");
 await shot('recent-notes-dark');
 await js("document.documentElement.dataset.theme='light'");
 win.setSize(1120,820);await until("innerWidth===1120");
 await shot('recent-notes');
 const recentClip = await js("(()=>{const r=document.querySelector('.notes-recent-menu').getBoundingClientRect();return {x:Math.floor(r.left)-24,y:0,width:Math.ceil(r.width)+48,height:Math.ceil(r.bottom)+36}})()");
 writeFileSync(${JSON.stringify(report)}+'/recent-menu.png',(await win.webContents.capturePage(recentClip)).toPNG());
 await switchRecent('nav.extra1');
 assert.deepEqual(await openRecents(),['nav.extra1','nav.leaf',...expectedNotes.slice(2)]);
 await switchRecent('nav.leaf');
 await js("location.hash='/canvas'");
 await until("localStorage.getItem('nomi.last-route')==='#/canvas'");
 await win.loadFile(${JSON.stringify(join(output, "index.html"))});
 await until("document.querySelector('.canvas-workspace')");
 assert.equal(await js('location.hash'), '#/canvas');
 win.setSize(1120,820);await until("innerWidth===1120");
 await checkCollapsedToolbar();
 const openSearch = async () => {
   await js("window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',metaKey:true,bubbles:true,cancelable:true}))");
   await until("document.activeElement?.matches('.workspace-search-input')");
 };
 await openSearch();
 assert.equal(await js(centeredSearch),true);
 const recent = await js("Array.from(document.querySelectorAll('.search-results [role=group][aria-label=Notes] button'), b=>b.id)");
 assert.deepEqual(recent,['nav.leaf','nav.extra1','nav.extra4','nav.extra3','nav.extra2'].map(id=>'workspace-result-note-'+id));
 const searchWidth = "document.querySelector('.workspace-search-dialog').getBoundingClientRect().width";
 assert.equal(await js(searchWidth),768);
 win.setSize(1360,820);await until("innerWidth===1360");
 assert.equal(await js(searchWidth),768);
 assert.equal(await js(centeredSearch),true);
 await shot('workspace-search-wide');
 win.setSize(1120,820);await until("innerWidth===1120");
 assert.equal(await js("document.activeElement.getAttribute('aria-activedescendant')"),'workspace-result-action-new-note');
 await shot('workspace-search');
 // Check the composited pixels on a real backdrop, away from text and corners.
 const sample = await js("(()=>{const bg=document.createElement('div');bg.id='glass-sample';bg.style.cssText='position:fixed;inset:0;z-index:49;background:linear-gradient(to right,#111 50%,#fff 50%)';document.body.append(bg);const r=document.querySelector('.workspace-search-dialog').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+25)}})()");
 await new Promise(r=>setTimeout(r,180));
 const bitmap=await win.webContents.capturePage();
 const pixels=bitmap.toBitmap(),scale=bitmap.getSize().width/1120;
 const shade=(offset)=>pixels[4*(Math.round(sample.y*scale)*bitmap.getSize().width+Math.round((sample.x+offset)*scale))];
 assert.ok(shade(100)-shade(-100)>40 && shade(0)>shade(-100)+10 && shade(0)<shade(100)-10,'Panel should transmit and blur underlying content');
 await js("document.querySelector('#glass-sample').remove()");
 await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}))");
 assert.equal(await js("document.activeElement.getAttribute('aria-activedescendant')"),'workspace-result-note-nav.leaf');
 await win.webContents.insertText('zzz');
 await until("document.querySelector('.search-empty')?.textContent==='No matches.'");
 await js("document.activeElement.select()");
 await win.webContents.insertText('sett');
 await until("document.querySelectorAll('.search-results [role=option]').length===1");
 await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
 await until("location.hash.startsWith('#/settings') && !document.querySelector('.workspace-search-dialog')");
 await openSearch();
 win.setSize(390,600);await until("innerWidth===390");
 await js("document.documentElement.dataset.theme='dark'");
 assert.equal(await js(centeredSearch),true);
 await shot('workspace-search-narrow-dark');
 assert.equal(await js(searchWidth),366);
 await js("document.querySelector('.search-footer button').click()");
 await until("document.querySelector('[role=dialog] h2')?.textContent==='Keyboard shortcuts'");
 await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
 await until("!document.querySelector('[role=dialog]')");
 win.setSize(1120,820);await until("innerWidth===1120");
 const noteCount=()=>js("(async()=>(await window.canvasFixture.repository('local-device').load()).notes.length)()");
 const expectedCount=(await noteCount())+1;
 const bodyFocused="document.activeElement.matches('.writing-article .tiptap[contenteditable=true]')";
 let draftHash;
 for(const [origin,viaIcon] of [['canvas',true],['notes',true],['settings',false],['canvas',false],['notes',false]]){
   await js("location.hash='/"+(origin==='notes'?'notes?note=nav.leaf':origin)+"'");
   await until("document.querySelector('."+origin+"-shell')");
   if(viaIcon) await js(toolbarNewNote + ".click()");
   else await js("window.dispatchEvent(new KeyboardEvent('keydown',{key:'n',metaKey:true,bubbles:true,cancelable:true}))");
   await until("location.hash.includes('/notes?note=') && document.querySelector('.writing-title')?.value==='Untitled note'");
   await until("(async()=>(await window.canvasFixture.repository('local-device').load()).notes.length==="+expectedCount+")()");
   draftHash ??= await js("location.hash");
   assert.equal(await js("location.hash"),draftHash);
   await until(bodyFocused);
 }
 await js("location.hash='/notes?note=nav.extra23'");
 await until("document.querySelector('.writing-title')?.value==='General'");
 await openSearch();
 await js("document.querySelector('#workspace-result-action-new-note').click()");
 await until("location.hash==="+JSON.stringify(draftHash)+" && document.querySelector('.writing-title')?.value==='Untitled note'");
 assert.equal(await noteCount(),expectedCount);
 await until(bodyFocused);
 await win.webContents.insertText("Ready to write");
 await until("document.querySelector('.writing-article .tiptap').textContent==='Ready to write' && document.querySelector('[data-save-state=saved]')");
 assert.equal(await js("!!document.querySelector('.workspace-search-dialog')"),false);
 const beforeLanguageChange = await js("(async()=>{const d=await window.canvasFixture.repository('local-device').load(); return {revision:d.revision,notes:d.notes,blocks:d.blocks}})()");
 await js("location.hash='/settings/general'");
 await until("document.querySelector('.setting-row .select-trigger')");
 await js("document.querySelector('.setting-row .select-trigger').click()");
 await until("document.querySelector('[role=option]')");
 await js("[...document.querySelectorAll('[role=option]')].find(e=>e.textContent.trim()==='简体中文').click()");
 await until("document.documentElement.lang==='zh-Hans'");
 await js("location.hash='/notes?note=nav.extra23'");
 await until("document.querySelector('.writing-title')?.value==='General'");
 assert.deepEqual(await js("(async()=>{const d=await window.canvasFixture.repository('local-device').load(); return {revision:d.revision,notes:d.notes,blocks:d.blocks}})()"),beforeLanguageChange);
 console.log('Notes navigation: PASS (ancestor/current icons, root, parent navigation, recent notes, revision unchanged, dark/narrow, account menu settings, shortcut ignored, collapse preference retained)');
 app.exit(0);
 }catch(e){console.error(e);await shot('failure');app.exit(1);}
});setTimeout(()=>app.exit(1),60000);
`,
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
  child.on("exit", (code) => resolve(code ?? 1)),
);
