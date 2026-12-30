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
 if(process.env.NOMI_CHECK_HEADING_FOLDS){
   await require(${JSON.stringify(resolve("scripts/fixtures/heading-folds.cjs"))})({win,js,until,shot});
   app.exit(0);return;
 }
 if(process.env.NOMI_CHECK_LIST_FOLDS){
   await require(${JSON.stringify(resolve("scripts/fixtures/list-folds.cjs"))})({win,js,until,shot});
   app.exit(0);return;
 }
 if(process.env.NOMI_CHECK_FIND){
   await require(${JSON.stringify(resolve("scripts/fixtures/note-find.cjs"))})({win,js,until,shot});
   app.exit(0);return;
 }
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
 const fillName=async name=>js("(()=>{const el=document.querySelector('.note-view-entry input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,"+JSON.stringify(name)+");el.dispatchEvent(new Event('input',{bubbles:true}))})()");
 const confirmView=async name=>{
   await fillName(name);
   await js("document.querySelector('.note-view-form button[type=submit]').click()");
   await until("!document.querySelector('.note-view-form') && document.querySelector('.note-page-actions')?.dataset.viewName==="+JSON.stringify(name)+" && document.querySelector('[data-save-state=saved]')");
   return js("document.querySelector('.note-page-actions').dataset.viewId");
 };
 if(process.env.NOMI_CHECK_RECORDS){
   const id='reading.records';
   await js(\`(async()=>{
     const repo=window.canvasFixture.repository('local-device'),d=await repo.load(),rev=d.revision;
     const fields=[
       {id:'added',key:'收录时间',type:'text',format:'datetime',value:''},
       {id:'date',key:'日期',type:'text',format:'date',value:''},
       {id:'source',key:'来源',type:'text',value:''}
     ];
     const rows=[
       ['读书的时候，在页边写下自己不同意的地方。下一次翻开书，最先想看的往往是那些小小的问号。','阅读札记','2026-10-24'],
       ['A good question gives a conversation somewhere to go.','[Field notes](https://example.org)','2026-10-23'],
       ['从[一座城市的清晨](https://example.org/city)开始认识它。'+String.fromCharCode(10)+'街边的店刚开门，送报的人把自行车靠在树下。这个时候的街道还没有被匆忙的脚步填满。'+String.fromCharCode(10)+'我总觉得，走过一座桥和在地图上看见一座桥，是两件完全不同的事。地图上只有一条细细的线，真正走过去，才看见水面上那些移动的光。'+String.fromCharCode(10)+'过了桥，在街角的小店坐下来，点一份早餐。对面站台上已经排起了长队，巷子里有人慢慢地扫着落叶。我在空白的书页上画下了这条路。','在城市中散步','2026-10-21'],
       ['一张地图上最有意思的地方，也许是空白。','',''],
       ['The first draft is where I find out what I am trying to say.','On writing and rewriting the first draft of a short essay','2026-10-18'],
       ['把两件看起来毫无关联的事情写在同一页上，留一块地方给明天的自己。','笔记的方法','2026-10-16'],
       ['日落以后，窗玻璃变成了一面镜子。','[海边日记](https://example.org)',''],
       ['What would change if we had half the space?','Design notebook','2026-10-12']
     ].map(([title,source,date],i)=>({id:'row'+i,title,properties:fields.map((f,j)=>({...f,value:['2026-10-'+(28-i%3)+'T14:08',date,source][j]}))}));
     d.notes.unshift({id:'sample.reading',title:'书摘',icon:{type:'emoji',value:'📚'},indexView:'reading.records',blocks:['reading.records']});
     d.blocks.push({type:'markdown',id:'reading.records',source:'',records:{titleKey:'摘录',fields,rows},collection:{name:'阅读摘录',active:'table',views:['list','table','board'].map(layout=>({id:layout,layout}))}});
     d.revision++;
     await repo.save(d,[],rev); location.hash='/notes?note=sample.reading';
   })()\`);
   win.setSize(1280,820);
   await reloadView(id);
   await until("document.querySelectorAll('.collection-record').length===8");
   await shot('reading');
   assert.ok(await js("(()=>{const a=document.querySelector('.record-preview a'),r=a.getBoundingClientRect();return document.elementFromPoint(r.x+3,r.y+5)===a})()"));
   const measure = ()=>js("Array.from(document.querySelectorAll('thead th'),e=>e.offsetWidth)");
   const widths=await measure();
   assert.ok(widths[0]>=340 && widths[4]===66,JSON.stringify(widths));
   const longCell="document.querySelector('tbody tr:nth-child(3) .record-preview')";
   assert.ok(await js(longCell+".offsetHeight<80"));
   const point=await js("(()=>{const {x,y}= "+longCell+".getBoundingClientRect();return {x:Math.ceil(x)+170,y:Math.ceil(y)+12}})()");
   const mouse=(type)=>win.webContents.sendInputEvent({type,...point,button:'left',clickCount:1});
   const nextRow=()=>js("document.querySelector('tbody tr:nth-child(4)').getBoundingClientRect().top");
   const beforeEdit=await nextRow();
   mouse('mouseMove');
   await shot('reading-hover');
   assert.deepEqual(await measure(),widths);
   mouse('mouseDown');mouse('mouseUp');
   await until("document.activeElement.matches('.record-input') && document.activeElement.offsetHeight>100");
   assert.equal(await nextRow(),beforeEdit);
   assert.ok(await js("document.querySelector('.record-input a')?.textContent==='一座城市的清晨' && !document.querySelector('.record-input').textContent.includes('https://')"));
   await shot('reading-edit');
   const key=async(key,extra={})=>js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',"+JSON.stringify({key,bubbles:true,cancelable:true,...extra})+"))");
   await win.webContents.insertText('草稿'.repeat(450));
   await until("document.activeElement.scrollHeight>document.activeElement.clientHeight && document.activeElement.clientHeight<=Math.ceil(innerHeight*.45)");
   assert.equal(await nextRow(),beforeEdit);
   await key('Enter',{isComposing:true});
   assert.ok(await js("document.activeElement.matches('.record-input')"));
   await key('Escape');
   await until("!document.querySelector('.record-editor')");
   assert.ok(await js("!"+longCell+".textContent.includes('草稿')"));
   await js("document.querySelector('tbody tr:nth-child(2) .record-preview a').click()");
   await until("document.querySelector('.record-link-form input')?.value==='Field notes'");
   win.webContents.sendInputEvent({type:"mouseMove",x:700,y:46});
   await shot('reading-link');
   const fill=async (i,value)=>js("(()=>{const input=document.querySelectorAll('.record-link-form input')["+i+"];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,"+JSON.stringify(value)+");input.dispatchEvent(new Event('input',{bubbles:true}))})()");
   await fill(0,'随笔');await fill(1,'https://example.org/notes');
   await js("document.querySelector('.record-link-form button[type=submit]').click()");
   await until("document.querySelector('.record-input a')?.textContent==='随笔'");
   await key('Enter');
   await until("document.querySelector('.record-preview a')?.getAttribute('href')==='https://example.org/notes'");
   await until("document.querySelector('[data-save-state=saved]')");
   await reloadView(id);
   await until("document.querySelector('.record-preview a')?.textContent==='随笔'");
   await js("document.querySelector('tbody tr:nth-child(2) .record-preview a').click()");
   await until("document.querySelector('.record-link-form button[type=button]')");
   await js("document.querySelector('.record-link-form button[type=button]').click()");
   await until("document.querySelector('.record-input')?.textContent==='随笔' && !document.querySelector('.record-input a')");
   await key('Escape');
   await until("document.querySelector('.record-preview a')?.textContent==='随笔' && !document.querySelector('.record-editor')");
   const firstSource = "document.querySelector('tbody tr .property-row .record-preview')";
   await js(firstSource+".click()");
   await until("document.activeElement.matches('.record-input')");
   await key('a',{metaKey:true});
   await until("document.querySelector('.record-add-link')");
   await key('k',{metaKey:true});
   await until("document.querySelector('.record-link-form input')?.value==='阅读札记'");
   await fill(1,'javascript:bad');
   assert.ok(await js("document.querySelector('.record-link-form button[type=submit]').disabled"));
   await fill(1,'https://example.org/book');
   await js("document.querySelector('.record-link-form button[type=submit]').click()");
   await until("document.querySelector('.record-input a')?.textContent==='阅读札记'");
   await key('Enter',{shiftKey:true});
   await win.webContents.insertText('下一行');
   await until("document.querySelector('.record-input')?.textContent.includes('下一行')");
   await js("document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))");
   await until("!document.querySelector('.record-editor') && document.querySelector('[data-save-state=saved]')");
   await until("(async()=>{const d=await window.canvasFixture.repository('local-device').load();return d.blocks.find(b=>b.id==='reading.records').records.rows[0].properties.find(p=>p.id==='source').value==='[阅读札记](https://example.org/book)'+String.fromCharCode(10)+'下一行'})()");
   await js("document.documentElement.dataset.theme='dark'");
   await shot('reading-dark');
   await js(longCell+".click()");
   await until("document.activeElement.matches('.record-input')");
   await shot('reading-edit-dark');
   await key('Escape');
   await js("document.documentElement.dataset.theme='light'");
   win.setSize(845,730); await until("innerWidth===845");
   await shot('reading-narrow');
   await js(longCell+".click()");
   await until("document.activeElement.matches('.record-input')");
   assert.ok(await js("document.querySelector('.record-editor').getBoundingClientRect().right<=innerWidth"));
   await key('Escape');
   assert.ok(await js("document.documentElement.scrollWidth<=innerWidth && document.querySelector('.collection-table-scroll').hasAttribute('data-fade-right')"));
   win.setSize(1280,820);await until("innerWidth===1280");
   win.webContents.sendInputEvent({type:'mouseMove',x:700,y:46});
   for(const [index,layout] of [[0,'list'],[2,'board']]){
     await js("document.querySelectorAll('.note-collection-views button')["+index+"].click()");
     await until("document.querySelector('.note-collection[data-view="+layout+"]')");
     await shot('reading-'+layout);
     if(layout==='list'){
       const fourth=".collection-list-item:nth-child(4) .collection-list-fields ";
       const source="document.querySelector('"+fourth+".record-preview')";
       const date="document.querySelector('"+fourth+" [data-format=date]')";
       assert.equal(await js(source+".textContent"),'+ 来源');
       assert.equal(await js(date+".textContent"),'+ 日期');
       await js(source+".click()");
       await until("document.activeElement.matches('.record-input')");
       await win.webContents.insertText("随手札记");
       await until("document.querySelector('.record-input')?.textContent==='随手札记'");
       assert.ok(await js("document.querySelector('.record-editor').offsetWidth>=260"));
       await shot('reading-list-edit');
       await key('Enter');
       await until(source+".textContent==='随手札记'");
       win.setSize(720,730);
       await until("innerWidth===720");
       await js("document.querySelector('.collection-list-item:nth-child(2) .collection-list-fields a').click()");
       await until("document.querySelector('.record-link-form input')?.value==='随笔'");
       await shot('reading-list-link');
       assert.ok(await js("Math.abs(document.querySelector('.record-editor').getBoundingClientRect().left-document.querySelector('.collection-list-fields [data-editing]').getBoundingClientRect().left)<1"));
       assert.ok(await js("document.documentElement.scrollWidth<=innerWidth && ['.record-editor','.record-link-form'].every(sel=>document.querySelector(sel).getBoundingClientRect().right<=innerWidth)"));
       await key('Escape');
       await key('Escape');
       await until("!document.querySelector('.record-editor')");
       win.setSize(1280,820);
       await until("innerWidth===1280");
       await js(date+".click()");
       await until("document.querySelector('.column-date-line input')");
       await js("(()=>{const input=document.querySelector('.column-date-line input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'2026-10-20');input.dispatchEvent(new Event('input',{bubbles:true}))})()");
       await until("document.querySelector('.column-days [data-day=\\"2026-10-20\\"][aria-pressed=true]')");
       await js("document.querySelector('.column-value .property-save').click()");
       await until(date+".textContent==='2026-10-20' && document.querySelector('[data-save-state=saved]')");
       await reloadView(id);
       await until(source+"?.textContent==='随手札记' && "+date+"?.textContent==='2026-10-20'");
     }
   }
   assert.equal(await js("document.querySelector('.collection-tag').textContent"),'2026-10-28 14:08');
   console.log('Records preview: PASS');app.exit(0);return;
 }
 const originalPage=await saved();
 await openMenu();
 assert.deepEqual(await js("[...document.querySelectorAll('.note-view-list .note-view-name')].map(el=>el.textContent)"),["正文","集合"]);
 await js("document.querySelector('.note-view-add').click()");
 await until("document.activeElement?.matches('.note-view-form input')");
 await shot('view-add');
 await js("document.querySelector('.note-view-subnotes').click()");
 await until("document.querySelector('.note-view-subnotes[aria-checked=true]')");
 await js("document.querySelector('.note-view-subnotes').click()");
 await until("document.querySelector('.note-view-subnotes[aria-checked=false]')");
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
 await until("document.querySelector('.note-collection[data-records][data-view=table]')");
 assert.equal(await js("document.querySelectorAll('.note-collection-table tbody tr').length"),0);
 await js("document.querySelector('.collection-new').click()");
 await until("document.activeElement?.matches('.record-input')");
 await win.webContents.insertText('测试记录');
 await until("document.querySelector('.record-input')?.textContent==='测试记录'");
 await js("document.activeElement.blur()");
 await until("document.querySelector('[data-save-state=saved]')");
 assert.equal(await js("(async()=> (await window.canvasFixture.repository('local-device').load()).notes.length)()"),5);
 await reloadView(collectionId);
 await until("document.querySelector('.collection-record .record-preview')?.textContent==='测试记录'");
 await shot('ordinary-records');
 await js("document.querySelector('.record-actions button').click()");
 await until("document.querySelector('.note-collection .note-link-title')?.textContent==='测试记录'");
 await until("(async()=> (await window.canvasFixture.repository('local-device').load()).notes.filter(n=>n.parentId==='collection.root'&&n.title==='测试记录').length===1)()");
 const tabLabels=()=>js("Array.from(document.querySelectorAll('.note-collection-views [aria-pressed]'),b=>b.textContent)");
 const addLayout=async name=>{
   await js("document.querySelector('.note-collection-views button:last-child').click()");
   await until("document.querySelector('.collection-form .property-types [aria-pressed=true]')?.textContent==="+JSON.stringify(name));
   await js("document.querySelector('.collection-form .property-save').click()");
   await until("!document.querySelector('.collection-form') && document.querySelector('.note-collection-views [aria-pressed=true]')?.textContent==="+JSON.stringify(name)+" && document.querySelector('[data-save-state=saved]')");
 };
 assert.deepEqual(await tabLabels(),['表格']);
 await addLayout('列表');
 await addLayout('看板');
 await js("document.querySelectorAll('.note-collection-views button')[1].click()");
 await until("document.querySelector('.note-collection[data-view=list]')");
 await js("document.querySelectorAll('.note-collection-views button')[2].dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}))");
 await until("document.querySelector('.collection-view-menu .dropdown-item')");
 await js("document.querySelector('.collection-view-menu .dropdown-item').click()");
 await until("!document.querySelector('.collection-view-menu') && document.querySelector('[data-save-state=saved]')");
 await reloadView(collectionId);
 assert.deepEqual(await tabLabels(),['表格','列表']);
 await until("document.querySelector('.note-collection .note-link-title')?.textContent==='测试记录'");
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
 assert.deepEqual(await js(\`(() => {
   const menu = document.querySelector('.note-view-menu');
   const rect = selector => menu.querySelector(selector).getBoundingClientRect();
   const separator = rect('.workspace-menu-separator');
   return [
     separator.top - rect('[role=menuitemradio]').bottom,
     rect('.note-view-add').top - separator.bottom,
   ];
 })()\`), [4, 4], 'Single-view menu separator spacing');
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
 const ref='.writing-block-note-reference';
 assert.deepEqual(await js("Array.from(document.querySelectorAll('.writing-block-note-reference .attachment-tools button[data-mode]'),b=>b.dataset.mode)"),['Inline','Card']);
 const changeReference=async mode=>{
   await js("document.querySelector('"+ref+" .attachment-tools button[data-mode="+mode+"]').click()");
   await until("document.querySelector('"+ref+" .note-reference[data-view="+mode+"]')");
 };
 const originalRevision=(await saved()).revision;
 await changeReference('Card');
 assert.equal(await js("document.querySelector('.note-reference-path').textContent"),'学习与探索');
 await shot('reference-card');
 await changeReference('Inline');
 assert.equal(await js("document.querySelector('.note-reference-path')"),null);
 await changeReference('Card');
 assert.equal((await saved()).revision,originalRevision);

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
 await until("document.querySelector('.writing-block-note-reference .note-reference[data-view=Card] .note-link')");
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
