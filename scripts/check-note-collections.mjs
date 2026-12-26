import { build, uiFixtureAssetLoaders } from "./ui-fixture-assets.mjs";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  root = resolve("."),
  report = resolve(".artifacts/note-collections");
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
 const win=new BrowserWindow({width:1120,height:820,show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
 const js=s=>win.webContents.executeJavaScript(s);
 const until=async(s)=>{for(let i=0;i<200;i++){if(await js(s))return;await new Promise(r=>setTimeout(r,30));}throw Error('Timeout: '+s);};
 const shot=async(name)=>{await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');await new Promise(r=>setTimeout(r,180));writeFileSync(${JSON.stringify(report)}+'/'+name+'.png',(await win.webContents.capturePage()).toPNG());};
 try {
 await win.loadFile(${JSON.stringify(join(output, "index.html"))},{hash:'/notes'});
 win.webContents.debugger.attach('1.3');
 await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
 await until("document.querySelector('[aria-label=新建文稿]')");
 await js("document.querySelector('[aria-label=新建文稿]').click()");
 await until("document.querySelector('[data-save-state=saved]')");
 await js(\`(async () => {
   const repo=window.canvasFixture.repository('local-device'),d=await repo.load(), revision=d.revision;
   d.notes=[
     {id:'collection.root',title:'学习与探索',collection:{active:'list',views:['list','table','board'].map(layout=>({id:layout,layout}))},blocks:['collection.intro'],icon:{type:'emoji',value:'📚'}},
     {id:'collection.math',title:'从公式到直觉',parentId:'collection.root',blocks:[],icon:{type:'emoji',value:'🧮'}},
     {id:'collection.visual',title:'交互式学习：图像、笔记与实验',parentId:'collection.root',blocks:[],icon:{type:'emoji',value:'💡'}},
     {id:'collection.long',title:'理解复杂概念的一百种方法：用长标题验证窄窗口中的文稿列表和正文引用块',parentId:'collection.root',blocks:[]},
     {id:'collection.leaf',title:'线性代数',parentId:'collection.math',blocks:[]}
   ];
   d.blocks=[{id:'collection.intro',type:'markdown',source:'把问题写下来，让每一篇文稿成为下一次探索的起点。'}];
   d.board.placements=[];d.board.connectors=[]; d.assets=[]; d.revision++;
   await repo.save(d,[],revision);location.hash='/notes?note=collection.root';
 })()\`);
 await js("new Promise(r=>requestAnimationFrame(r))");
 await new Promise(r=>{win.webContents.once('did-finish-load',r);win.reload();});
 await until("document.querySelector('.tiptap') && document.querySelector('.note-page-actions')");
 assert.ok(await js("!document.querySelector('.note-collection')"));
 const openMenu=async()=>{
   await js("document.querySelector('.notes-page-menu').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerType:'mouse'}))");
   await until("document.querySelector('.notes-context-menu .note-view-trigger')");
   await js("document.querySelector('.notes-context-menu .note-view-trigger').click()");
   await until("document.querySelector('.note-view-menu [role=menuitemradio]')");
 };
 const action=async selector=>{
   await openMenu();
   await js("document.querySelector('.note-view-menu "+selector+"').click()");
   await until("!document.querySelector('.note-view-menu')");
 };
 const view=async kind=>{
   await action("[data-view="+kind+"]");
   await until("document.querySelector('.note-page-actions[data-view="+kind+"]')");
 };
 const reloadView=async id=>{
   await new Promise(r=>{win.webContents.once('did-finish-load',r);win.reload();});
   await until("document.querySelector('.note-page-actions')?.dataset.viewId==="+JSON.stringify(id));
 };
 const revealIntro=async()=>{
   await js("window.canvasFixture.openSearchMatch({note:{id:'collection.root'},passage:{blockId:'collection.intro',lower:'探索'},terms:['探索']})");
   await until("document.querySelector('.tiptap') && CSS.highlights.has('nomi-search')");
 };
 const saved=()=>js("(async()=>{const doc=await window.canvasFixture.repository('local-device').load();return {revision:doc.revision,board:doc.board,note:doc.notes.find(n=>n.id==='collection.root'),scene:doc.blocks.find(b=>b.type==='canvas' && b.scene.title==='结构草图')?.scene}})()");
 const showForm=async (kind)=>{
   await action(kind?".note-view-add":".note-view-rename");
   await until("document.activeElement?.matches('.note-view-form input')");
   if(kind)await js("document.querySelector('.note-view-form [data-kind="+kind+"]').click()");
 };
 const fillName=async name=>js("(()=>{const el=document.querySelector('.note-view-form input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,"+JSON.stringify(name)+");el.dispatchEvent(new Event('input',{bubbles:true}))})()");
 const confirmView=async name=>{
   await fillName(name);
   await js("document.querySelector('.note-view-form button[type=submit]').click()");
   await until("!document.querySelector('.note-view-form') && document.querySelector('.note-page-actions')?.dataset.viewName==="+JSON.stringify(name)+" && document.querySelector('[data-save-state=saved]')");
   return js("document.querySelector('.note-page-actions').dataset.viewId");
 };
 const originalPage=await saved();
 await openMenu();
 assert.deepEqual(await js("[...document.querySelectorAll('.note-view-list .note-view-name')].map(el=>el.textContent)"),["正文","集合"]);
 await js("document.querySelector('.note-view-add').click()");
 await until("document.activeElement?.matches('.note-view-form input')");
 await shot('view-add');
 await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
 await until("!document.querySelector('.note-view-dialog')");
 await view("collection");
 await reloadView("children");
 assert.deepEqual(await saved(),originalPage);
 await showForm();
 await confirmView("学习进度");
 await action(".note-view-pin");
 await until("document.querySelector('[data-save-state=saved]')");
 assert.equal((await saved()).note.indexView,"children");
 await until("document.querySelectorAll('.note-collection-blocks .note-link').length===3");
 assert.ok(await js("[...document.querySelectorAll('.note-collection .note-icon-image')].every(e=>e.getBoundingClientRect().width<=20)"));
 assert.ok(await js("(()=>{const r=document.querySelector('.note-collection .note-link');return r.querySelector('.note-link-title').getBoundingClientRect().left-r.querySelector('.note-icon-image').getBoundingClientRect().right<12})()"));
 await shot('blocks-light');
 await js("[...document.querySelectorAll('.note-collection-views button')].find(e=>e.textContent==='表格').click()");
 await until("document.querySelector('.note-collection-table')");
 assert.equal(await js("document.querySelectorAll('.note-collection-table tbody tr').length"),3);
 await until("(async()=>(await window.canvasFixture.repository('local-device').load()).notes.find(n=>n.id==='collection.root')?.collection?.active==='table')()");
 await shot('table-light');
 await js("document.documentElement.dataset.theme='dark'");await shot('table-dark');
 await js("document.documentElement.dataset.theme='light'");
 win.setSize(390,820);await until('innerWidth===390');
 await js("document.querySelector('.note-collection').scrollIntoView({block:'center'})");
 assert.ok(await js("document.documentElement.scrollWidth<=innerWidth"));
 await shot('table-narrow');
 win.setSize(1120,820);await until('innerWidth===1120');
 await js("new Promise(r=>requestAnimationFrame(r))");
 await new Promise(r=>{win.webContents.once('did-finish-load',r);win.reload();});
 await until("document.querySelector('.note-collection[data-view=table]')");
 await js("document.querySelector('[aria-label=显示正文]').click()");
 await until("document.querySelector('.tiptap') && !document.querySelector('.note-collection')");
 await showForm("collection");
 await fillName("学习进度");
 await until("document.querySelector('.note-view-form button[type=submit]:disabled')");
 const collectionId=await confirmView("阅读清单");
 await reloadView(collectionId);
 assert.ok(await js("!!document.querySelector('.note-collection[data-view=list]')"));
 await view("collection");
 await until("document.querySelector('.note-collection[data-view=table]')");
 await action("[data-view-id="+collectionId+"]");
 await until("document.querySelector('.note-collection[data-view=list]')");
 await showForm("canvas");
 const firstCanvas=await confirmView("概念图");
 await until("document.querySelector('.note-page-canvas .canvas-viewport')");
 await shot('page-canvas');
 await showForm("canvas");
 const secondCanvas=await confirmView("草图");
 assert.notEqual(firstCanvas,secondCanvas);
 await showForm();
 assert.equal(await confirmView("结构草图"),secondCanvas);
 await until("document.querySelector('.canvas-viewport')");
 await js(\`(async()=>{
   const dataTransfer=new DataTransfer();
   dataTransfer.items.add(new File([await window.canvasFixture.image()],"first.png",{type:"image/png"}));
   document.querySelector(".canvas-viewport").dispatchEvent(new DragEvent("drop",{bubbles:true,cancelable:true,dataTransfer,clientX:520,clientY:280}));
 })()\`);
 await until("(async()=>{const d=await window.canvasFixture.repository('local-device').load();return d.assets.some(a=>a.name==='first.png' && d.blocks.some(b=>b.type==='canvas' && b.scene.assets.some(x=>x.id===a.id)))})()");
 assert.deepEqual((await saved()).board,originalPage.board);
 await js("document.querySelector('.canvas-history [aria-label=撤销画布修改]').click()");
 await until("(async()=>!(await window.canvasFixture.repository('local-device').load()).blocks.some(b=>b.type==='canvas' && b.scene.board.placements.length))()");
 await until("document.querySelector('.canvas-toolbar [aria-label=新建笔记]')");
 await js("document.querySelector('.canvas-toolbar [aria-label=新建笔记]').click()");
 await until("document.querySelector('[data-save-state=saved]')");
 const edited=await saved();
 assert.equal(edited.scene.board.placements.length,1);
 assert.equal(edited.note.indexView,"children");
 assert.deepEqual(edited.board,originalPage.board);
 await js("document.querySelector('.canvas-history [aria-label=撤销画布修改]').click()");
 await until("document.querySelector('.canvas-history [aria-label=重做画布修改]:enabled') && document.querySelector('[data-save-state=saved]')");
 assert.equal((await saved()).scene.board.placements.length,0);
 await js("document.querySelector('.canvas-history [aria-label=重做画布修改]').click()");
 await until("document.querySelector('[data-save-state=saved]')");
 assert.deepEqual((await saved()).scene,edited.scene);
 const beforeSwitch=await saved();
 await action("[data-view-id="+firstCanvas+"]");
 await until("document.querySelector('.note-page-actions').dataset.viewName==='概念图'");
 await reloadView(firstCanvas);
 await revealIntro();
 await js("location.hash='/notes?note=collection.math'");
 await until("document.querySelector('[data-search-note$=math] .tiptap')");
 await js("location.hash='/notes?note=collection.root'");
 await until("document.querySelector('[data-search-note$=root] .canvas-viewport')");
 assert.equal(await js("document.querySelector('.note-page-actions').dataset.viewId"),firstCanvas);
 await action("[data-view-id="+secondCanvas+"]");
 await until("document.querySelector('.note-page-actions').dataset.viewName==='结构草图'");
 assert.deepEqual(await saved(),beforeSwitch);
 await action(".note-view-pin");
 await until("document.querySelector('[data-save-state=saved]')");
 assert.equal((await saved()).note.indexView,edited.note.blocks.at(-1));
 // Removing the remembered view from the body should restore the saved default.
 await showForm("collection");
 await confirmView("临时集合");
 await revealIntro();
 await js("[...document.querySelectorAll('[aria-label=移除集合块]')].at(-1).click()");
 await until("document.querySelectorAll('.writing-block-collection').length===1 && document.querySelector('[data-save-state=saved]')");
 await reloadView(secondCanvas);
 await until("document.querySelector('.note-page-canvas .canvas-viewport')");
 await revealIntro();
 assert.equal((await saved()).note.indexView,edited.note.blocks.at(-1));
 await js("location.hash='/notes?note=collection.math'");
 await until("document.querySelector('[data-search-note$=math] .tiptap')");
 await openMenu();
 assert.equal(await js("document.querySelectorAll('.note-view-list [role=menuitemradio]').length"),1);
 await js("document.querySelector('.note-view-add').click()");
 await until("!!document.querySelector('.note-view-form')");
 await js("document.querySelector('.note-view-form [data-kind=canvas]').click()");
 await confirmView("公式草图");
 await until("document.querySelector('.note-page-canvas .canvas-viewport')");
 await action(".note-view-pin");
 await until("document.querySelector('[data-save-state=saved]')");
 const pinnedChild=await js("(async()=>{const d=await window.canvasFixture.repository('local-device').load(); const n=d.notes.find(n=>n.id==='collection.math'); return n.blocks.includes(n.indexView) && d.blocks.some(b=>b.id===n.indexView && b.type==='canvas' && !b.scene.board.placements.length)})()");
 assert.ok(pinnedChild);
 await js("location.hash='/notes?note=collection.root'");
 await until("document.querySelector('[data-search-note$=root] .canvas-viewport')");
 await openMenu();
 assert.equal(await js("document.querySelector('.note-view-list [aria-checked=true]').dataset.viewId"),secondCanvas);
 assert.equal(await js("document.querySelectorAll('.note-view-list [role=menuitemradio]').length"),5);
 await shot('view-menu');
 await js("document.querySelector('.note-view-menu [data-view=document]').click()");
 await until("document.querySelector('.tiptap') && document.querySelector('.embedded-canvas-block')");
 await reloadView("");
 assert.equal((await saved()).note.indexView,secondCanvas);
 await action(".note-view-pin");
 await until("document.querySelector('[data-save-state=saved]')");
 assert.equal((await saved()).note.indexView,undefined);
 assert.deepEqual((await saved()).scene,edited.scene);
 await showForm("collection");
 const removed=await confirmView("资料列表");
 await action(".note-view-pin");
 await until("document.querySelector('[data-save-state=saved]')");
 assert.equal((await saved()).note.indexView,removed);
 await view("document");
 await until("document.querySelectorAll('.writing-block-collection').length===2");
 await js("[...document.querySelectorAll('[aria-label=移除集合块]')].at(-1).click()");
 await until("document.querySelectorAll('.writing-block-collection').length===1 && document.querySelector('[data-save-state=saved]')");
 await new Promise(r=>{win.webContents.once('did-finish-load',r);win.reload();});
 await until("document.querySelector('.note-page-actions[data-view=document]') && document.querySelector('.tiptap')");
 assert.equal((await saved()).note.indexView,undefined);
 await openMenu();
 assert.ok(await js("!document.querySelector('.note-view-list [data-view-id="+removed+"]')"));
 await js("document.querySelector('.note-view-list [data-view=document]').click()");
 await until("!document.querySelector('.note-view-menu')");
 const openDocumentPicker=async()=>{
 // Open the actual insertion menu in a paragraph, then select an existing document.
 await js("document.querySelector('.tiptap').focus()");
 await until("document.querySelector('.writing-block-gutter button')");
 await js("document.querySelector('.writing-block-gutter [aria-haspopup=menu]').dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}))");
 await until("document.querySelector('.writing-block-menu')");
 // Non-empty paragraphs expose insertion through the submenu.
 const add=await js("[...document.querySelectorAll('[role=menuitem]')].some(e=>e.textContent==='文稿')");
 if(!add){
   await js("(()=>{const e=[...document.querySelectorAll('[role=menuitem]')].find(e=>e.textContent.includes('在下方插入'));e.focus();e.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}))})()");
 }
 await until("[...document.querySelectorAll('[role=menuitem]')].some(e=>e.textContent==='文稿')");
 await js("[...document.querySelectorAll('[role=menuitem]')].find(e=>e.textContent==='文稿').click()");
 await until("document.querySelector('[aria-label=查找文稿]')");
 };
 await openDocumentPicker();
 await js("[...document.querySelectorAll('.note-reference-result button')].find(e=>e.textContent.includes('从公式到直觉')).click()");
 await until("document.querySelector('.writing-block-note-reference .note-link')");
 await until("document.querySelector('[data-save-state=saved]')");
 assert.equal(await js("document.querySelector('.writing-block-note-reference .note-link-title').textContent"),'从公式到直觉');
 await shot('reference-in-body');
 const referenceAction=async label=>{
   await js("document.querySelector('.writing-block-note-reference [aria-haspopup=menu]').dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}))");
   await until("document.querySelector('.writing-block-menu')");
   await js("[...document.querySelectorAll('[role=menuitem]')].find(e=>e.textContent.trim()==="+JSON.stringify(label)+").click()");
   await until("!document.querySelector('.writing-block-menu')");
 };
 await referenceAction('上移');
 await until("(async()=>{const d=await window.canvasFixture.repository('local-device').load();return d.blocks.find(b=>b.id===d.notes[0].blocks[0])?.type==='note-reference'})()");
 await referenceAction('下移');
 await until("(async()=>{const d=await window.canvasFixture.repository('local-device').load();return d.blocks.find(b=>b.id===d.notes[0].blocks[0])?.type==='markdown'})()");
 await referenceAction('移出文稿');
 await until("!document.querySelector('.writing-block-note-reference')");
 await js("document.querySelector('.writing-article').dispatchEvent(new KeyboardEvent('keydown',{key:'z',metaKey:true,bubbles:true}))");
 await until("document.querySelector('.writing-block-note-reference')");
 await js("document.querySelector('.writing-article').dispatchEvent(new KeyboardEvent('keydown',{key:'z',metaKey:true,shiftKey:true,bubbles:true}))");
 await until("!document.querySelector('.writing-block-note-reference')");
 await js("document.querySelector('.writing-article').dispatchEvent(new KeyboardEvent('keydown',{key:'z',metaKey:true,bubbles:true}))");
 await until("document.querySelector('.writing-block-note-reference')");
 await until("document.querySelector('[data-save-state=saved]')");
 await js("new Promise(r=>requestAnimationFrame(r))");
 await new Promise(r=>{win.webContents.once('did-finish-load',r);win.reload();});
 await until("document.querySelector('.writing-block-note-reference .note-link')");
 await js("document.querySelector('.writing-block-note-reference .note-link').click()");
 await until("document.querySelector('[data-search-note$=math] .canvas-viewport')");
 await view("document");
 await until("document.querySelector('[aria-label=文稿标题]')?.value==='从公式到直觉'");
 await js(\`(async()=>{const r=window.canvasFixture.repository('local-device'),d=await r.load(),rev=d.revision; d.notes=d.notes.filter(n=>!['collection.math','collection.leaf'].includes(n.id));d.revision++;await r.save(d,[],rev);location.hash='/notes?note=collection.root'})()\`);
 await js("new Promise(r=>requestAnimationFrame(r))");
 await new Promise(r=>{win.webContents.once('did-finish-load',r);win.reload();});
 await until("document.querySelector('.writing-block-note-reference .note-link:disabled')");
 assert.equal(await js("document.querySelector('.writing-block-note-reference .note-link-title').textContent"),'从公式到直觉');

 await openDocumentPicker();
 await js("(()=>{const i=document.querySelector('[aria-label=查找文稿]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'新的学习文稿');i.dispatchEvent(new Event('input',{bubbles:true}))})()");
 await until("document.querySelector('.note-reference-results').textContent.includes('没有匹配')");
 await js("document.querySelector('.note-reference-picker > button').click()");
 await until("document.querySelector('[aria-label=文稿标题]')?.value==='新的学习文稿'");
 const bodyFocused="document.activeElement.matches('.writing-article .tiptap[contenteditable=true]')";
 await until(bodyFocused);
 await until("document.querySelector('[data-save-state=saved]')");
 await js("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
 assert.ok(await js(bodyFocused), "Closing the reference dialog stole the new note's caret");
 assert.ok(await js("(async()=>{const d=await window.canvasFixture.repository('local-device').load(),n=d.notes.find(n=>n.title==='新的学习文稿');return n.parentId==='collection.root'&&d.blocks.some(b=>b.type==='note-reference'&&b.noteId===n.id&&d.notes[0].blocks.includes(b.id))})()"));
 await js("location.hash='/notes?note=collection.root'");
 await until("document.querySelector('[aria-label=文稿标题]')?.value==='学习与探索'");
 await js("document.querySelector('.writing-article').dispatchEvent(new KeyboardEvent('keydown',{key:'z',metaKey:true,bubbles:true}))");
 await until("document.querySelector('[data-save-state=saved]')");
 await until("(async()=>!(await window.canvasFixture.repository('local-device').load()).notes.some(n=>n.title==='新的学习文稿'))()");
 const snapshot=()=>js("window.canvasFixture.repository('local-device').load()");
 const before=await snapshot();
 const createAtTop=async selector=>{
   const expected=await js("(()=>{const button=document.querySelector("+JSON.stringify(selector)+");button.focus();for(let i=0;i<5;i++)button.click();return new URLSearchParams(location.hash.split('?')[1]).get('note')})()");
   await until("document.querySelector('[aria-label=文稿标题]')?.value==='未命名文稿' && document.querySelector('[data-save-state=saved]')");
   await until("document.querySelector('.writing-article')?.dataset.searchNote==="+JSON.stringify(expected));
   await until(bodyFocused);
   return expected;
 };
 const top=await createAtTop('[aria-label=新建文稿]');
 assert.equal(await js("document.querySelector('[data-note-row]').dataset.noteRow"),top);
 const childButton='[data-note-row="collection.root"] .notes-row-add';
 const child=await createAtTop(childButton);
 assert.notEqual(child,top);
 await until("document.querySelector("+JSON.stringify(childButton)+").closest('[data-note-row]').nextElementSibling?.dataset.noteRow==="+JSON.stringify(child));
 await until("(async()=> (await window.canvasFixture.repository('local-device').load()).notes.some(n=>n.id==="+JSON.stringify(child)+"))()");
 const after=await snapshot();
 assert.equal(after.notes.length,before.notes.length+2);
 assert.equal(after.revision,before.revision+2);
 assert.equal(after.notes.find(n=>!n.parentId).id,top);
 assert.equal(after.notes.find(n=>n.parentId==='collection.root').id,child);
 await new Promise(r=>{win.webContents.once('did-finish-load',r);win.reload();});
 await until("document.querySelector('[data-save-state=saved]')");
 assert.equal(await createAtTop('[aria-label=新建文稿]'),top);
 assert.equal(await createAtTop(childButton),child);
 await js("document.querySelector('.writing-title').focus()");
 assert.equal(await createAtTop(childButton),child);
 assert.equal((await snapshot()).revision,after.revision);
 await js("document.querySelector("+JSON.stringify(childButton)+").closest('[data-note-row]').querySelector('.notes-row-menu').dispatchEvent(new PointerEvent('pointerdown',{pointerType:'mouse',button:0,bubbles:true}))");
 await until("document.querySelector('.notes-context-menu [role=menuitem]')");
 await js("[...document.querySelectorAll('.notes-context-menu [role=menuitem]')].find(el=>el.textContent==='新建子文稿').click()");
 await until("!document.querySelector('.notes-context-menu') && "+bodyFocused);
 await win.webContents.insertText('直接输入正文');
 await until("(async()=>{const d=await window.canvasFixture.repository('local-device').load();const note=d.notes.find(n=>n.id==="+JSON.stringify(child)+");return note.title==='未命名文稿' && d.blocks.find(b=>b.id===note.blocks[0])?.source==='直接输入正文'})()");
 console.log('Note collections: PASS (last view per note, page views, canvas, attachments, search, defaults, compact icons, responsive, saved index, insert reference, move/remove, undo/redo, reopen, navigation, missing target, atomic child creation, prepend and reuse drafts)');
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
