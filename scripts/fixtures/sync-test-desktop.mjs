import { build } from "esbuild";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url),
  root = fileURLToPath(new URL("../../", import.meta.url));
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(fn, label, attempts = 120) {
  let error;
  for (let i = 0; i < attempts; i++) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      error = e;
    }
    await delay(100);
  }
  throw error ?? Error(`Timeout: ${label}`);
}
export async function launchSyncDesktop(output, name) {
  const folder = join(output, name);
  await mkdir(folder, { recursive: true });
  await copyFile(join(root, "apps/desktop/dist/documents.cjs"), join(folder, "documents.cjs"));
  const main = `
const {app,BrowserWindow,ipcMain,Menu,shell}=require('electron');
let browserURL,web,appReturn,browserOpens=0; shell.openExternal=async url=>{browserURL=url;browserOpens++;};
require('node:os').hostname=()=> 'Test Mac';
const {createDesktopDocuments}=require(${JSON.stringify(join(root, "apps/desktop/src/document-client.ts"))});
const {createCanvasDocument}=require(${JSON.stringify(join(root, "packages/core/src/canvas/document.ts"))});
const {registerDocumentStorage}=require(${JSON.stringify(join(root, "apps/desktop/src/document-ipc.ts"))});
const {registerAutomation}=require(${JSON.stringify(join(root, "apps/desktop/src/automation.ts"))});
const {registerCloudSync}=require(${JSON.stringify(join(root, "apps/desktop/src/cloud-sync.ts"))});
const path=require('node:path'),fs=require('node:fs/promises'),{pathToFileURL}=require('node:url');
const folder=${JSON.stringify(folder)};
app.setName('Nomi(Dev) Sync ${name}');app.setPath('userData',path.join(folder,'profile'));
let checks=0,applies=0;
let win,automation,host,loseAck=false,failDeletion=false,deviceDelay=0,deviceFailure=false,deviceRequests=0;
process.on('message',async m=>{try{let value;
if(m.action==='syncTransfers')value={checks,applies};
else if(m.action==='deviceRequests')value=deviceRequests;
else if(m.action==='appReturn')value=appReturn;
else if(m.action==='browserOpens')value=browserOpens;
else if(m.action==='browserURL')value=browserURL;
else if(m.action==='webOpen'){web=new BrowserWindow({width:800,height:720,show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});web.webContents.on('will-navigate',(event,url)=>{if(url.startsWith('nomi')){event.preventDefault();appReturn=url;}});await web.loadURL(browserURL);await fs.writeFile(path.join(folder,'browser-login.png'),(await web.webContents.capturePage()).toPNG());value=true;}
else if(m.action==='reader'){
  if(!web) web=new BrowserWindow({width:960,height:720,show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  web.setSize(m.width,720);
  if(web.webContents.getURL()===m.url) {
    const done=require('node:events').once(web.webContents,'did-finish-load');
    web.webContents.reload();
    await done;
  } else await web.loadURL(m.url);
  value=true;
}
else if(m.action==='readerDrag'){
  const contents=web.webContents;
  const {x,y}=m;
  contents.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:1});
  for(let i=1;i<=8;i++) contents.sendInputEvent({type:'mouseMove',x:x+i*8,y,modifiers:['leftButtonDown']});
  contents.sendInputEvent({type:'mouseUp',x:x+64,y,button:'left',clickCount:1});
  value=true;
}
else if(m.action==='readerCapture'){await fs.writeFile(m.path,(await web.webContents.capturePage()).toPNG());value=true;}
else if(m.action==='webEval')value=await web.webContents.executeJavaScript(m.source,true);
else if(m.action==='webClose'){web.destroy();browserURL=undefined;value=true;}
else if(m.action==='eval')value=await win.webContents.executeJavaScript(m.source,true);
else if(m.action==='snapshot')value=(await automation.invoke('snapshot',{})).document;
else if(m.action==='edit'){const s=await automation.invoke('snapshot',{});const d=structuredClone(s.document);d.blocks.find(b=>b.id===m.block).source=m.text;d.revision++;await automation.invoke('commit',{document:d,expectedRevision:s.document.revision,snapshotId:s.snapshotId,assets:[]});value=true;}
else if(m.action==='deviceNetwork'){deviceDelay=m.delay||0;deviceFailure=!!m.fail;value=true;}
else if(m.action==='failNextDeletion'){failDeletion=true;value=true;}
else if(m.action==='loseAck'){loseAck=true;value=true;}
else if(m.action==='online'){host.online(m.online);value=true;}
else if(m.action==='capture'){if(m.width)win.setSize(m.width,m.height||850);await new Promise(r=>setTimeout(r,200));await win.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');await fs.writeFile(m.path,(await win.webContents.capturePage()).toPNG());value=true;}
else if(m.action==='undo'){win.webContents.undo();value=true;}
else if(m.action==='quit'){host.stop();win.destroy();app.quit();return;}
process.send({id:m.id,value});}catch(e){process.send({id:m.id,error:e.message});}});
app.whenReady().then(async()=>{
const network=require('electron').session.fromPartition('nomi-cloud-sync');
const realFetch=network.fetch.bind(network);
network.fetch=async (...args)=>{if(failDeletion && String(args[0]).endsWith('/v1/me') && args[1]?.method==='DELETE'){failDeletion=false;return new Response(null,{status:503});}if(String(args[0]).endsWith('/v1/sessions')){deviceRequests++;await new Promise(r=>setTimeout(r,deviceDelay));if(deviceFailure)throw Error('Synthetic device network unavailable');}const response=await realFetch(...args);if(loseAck&&String(args[0]).endsWith('/commit')&&response.ok){loseAck=false;await response.arrayBuffer();throw Error('Synthetic response lost after real commit');}return response;};
 require('electron').session.defaultSession.on('will-download',(event,item)=>{
  if(item.getFilename()==='nomi-diagnostics.json')item.setSavePath(path.join(folder,'export.json'));
  else event.preventDefault();
 });
 const store=createDesktopDocuments(path.join(folder,'directory.json'),path.join(folder,'library'));
 if(!await store.load('local-device','document.home')){
  const d={...createCanvasDocument(),notes:[{id:'note.sync',title:${JSON.stringify(name==="sharing"?"沿河散步的冬日":"同步测试")},blocks:['text.one','text.two']}],blocks:[{id:'text.one',type:'markdown',source:${JSON.stringify("# 双端同步\n\n本机文稿。")}},{id:'text.two',type:'markdown',source:'另一段文字。'}],assets:[],board:{id:'board.home',placements:[]}};
  if (${name === "mac-b"}) {
    d.notes.push({id:'note.offline', title:'Local note', blocks:['text.offline']});
    d.blocks.push({id:'text.offline',type:'markdown',source:'Written before sign-in'});
  }
  const assets=[];
  if (${name === "sharing"}) {
    const bytes=await fs.readFile(${JSON.stringify(join(root,"apps/sync-server/internal/syncserver/reader-logo.png"))});
    const asset={id:'asset.reader',name:'private-name.png',mime:'image/png',bytes:bytes.length,sha256:require('node:crypto').createHash('sha256').update(bytes).digest('hex'),width:64,height:64};
    d.assets.push(asset);
    d.notes[0].blocks.push('image.reader');
    d.blocks.push({id:'image.reader',type:'image',asset:asset.id,caption:'Nomi'});
    assets.push({asset,bytes});
    const csv=Buffer.from('Route,Distance\\nRiver,8 km\\n');
    const table={id:'asset.route',name:'walk.csv',mime:'text/csv',bytes:csv.length,sha256:require('node:crypto').createHash('sha256').update(csv).digest('hex')};
    const {temperatureProgram}=require(${JSON.stringify(join(root,"packages/core/src/interactive/index.ts"))});
    d.assets.push(table);
    assets.push({asset:table,bytes:csv});
    d.notes[0].blocks.push('file.route','canvas.route','lab.route','table.route');
    d.blocks.push({id:'table.route',type:'markdown',source:${JSON.stringify("<!-- nomi-table-headers: both -->\n<!-- nomi-table-widths: [140,180] -->\n| Row | Length |\n| --- | --- |\n| Riverside | 8 km |")}});
    d.blocks.push({id:'file.route',type:'file',asset:table.id},{id:'lab.route',type:'interactive',program:temperatureProgram},
     {id:'canvas.route',type:'canvas',scene:{schema:'nomi-document-ir/draft-1',id:'scene.route',revision:1,title:'Walk',notes:[],assets:[],
     blocks:[{id:'shape.river',type:'shape',shape:'rectangle',text:'渡口',tone:'sage'}],
     board:{id:'board.route',placements:[{id:'place.river',x:0,y:0,width:180,height:84,content:'shape.river'}]}}});

  }
  await store.save({profile:'local-device',documentId:d.id,document:d,baseRevision:null,assets});
 }
 const expected=pathToFileURL(${JSON.stringify(join(root, "apps/web/dist/index.html"))}).href;
 const flush=async w=>w.webContents.executeJavaScript('(async()=>{const writes=[];window.dispatchEvent(new CustomEvent("nomi-flush-documents",{detail:{waitUntil:p=>writes.push(p)}}));return (await Promise.all(writes)).every(Boolean)})()');
 const firstDocumentRead=registerDocumentStorage(store,expected,flush);
 ipcMain.handle('nomi:runtime-info',()=>({kind:'desktop',platform:process.platform,version:'sync-fixture'}));
 ipcMain.handle('nomi:updates',()=>({version:'sync-fixture',available:false,reason:'Disabled'}));
 ipcMain.handle('nomi:chatgpt',()=>({ok:false,error:'No fixture account'}));
 Menu.setApplicationMenu(Menu.buildFromTemplate([{role:'editMenu'}]));
 win=new BrowserWindow({width:1200,height:850,show:false,webPreferences:{preload:${JSON.stringify(join(root, "apps/desktop/dist/preload.cjs"))},sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
 if (${name === "sharing"}) {
  ipcMain.handle('nomi:shortcuts',()=> 'unavailable');
  ipcMain.handle('nomi:system-locale',()=> 'zh-Hans');
 }
 const startSync=registerCloudSync(store,expected,flush,firstDocumentRead,"0.8.0");
 await win.loadURL(expected+'#/settings/sync');
 if (${name === "sharing"}) {
  // Exercise focus-to-select without activating the hidden native window.
  win.webContents.debugger.attach("1.3");
  await win.webContents.debugger.sendCommand("Emulation.setFocusEmulationEnabled",{enabled:true});
 }
 // Make the very first status request race a deliberately late worker, without retrying.
 const early=win.webContents.executeJavaScript("window.nomiDesktop.requestSync('status')").then(
   value=>({value}),error=>({error})
 );
 await new Promise(r=>setTimeout(r,750));
 automation=await registerAutomation(store,expected);
 host=await startSync((method,params)=>{
  if(method==='sync-ready')checks++;
  if(method==='sync-apply')applies++;
  return automation.invoke(method,params);
 });
 const first=await early;
 if(first.error || typeof first.value?.enabled!=='boolean')throw first.error ?? Error('No initial sync status');
 if(!host)throw Error('Cloud sync failed to initialize');
 process.send({ready:true});
}).catch(e=>{console.error(e);app.exit(1)});
`;
  const path = join(folder, "main.cjs");
  await build({
    stdin: {
      contents: main,
      resolveDir: root,
      sourcefile: "sync-desktop-fixture.ts",
    },
    outfile: path,
    bundle: true,
    platform: "node",
    format: "cjs",
    external: ["electron"],
  });
  let child,
    serial = 0;
  const pending = new Map();
  const ui = (action, fields = {}) =>
    new Promise((resolve, reject) => {
      const id = ++serial;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(Error(`${name} ${action} timeout`));
      }, 70000);
      pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      child.send({ id, action, ...fields });
    });
  const launch = async () => {
    const background = require.resolve("./background-electron.cjs");
    child = spawn(require("electron"), [background, path], {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe", "ipc"],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "", NOMI_MCP: "0" },
    });
    child.stderr.on("data", (b) => {
      if (!/WARNING|property cache/.test(b.toString())) process.stderr.write(b);
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error("Electron startup timeout")),
        30000,
      );
      child.on("message", (m) => {
        if (m.ready) {
          clearTimeout(timer);
          resolve();
        } else {
          const p = pending.get(m.id);
          if (p) {
            pending.delete(m.id);
            m.error ? p.reject(Error(m.error)) : p.resolve(m.value);
          }
        }
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        reject(Error(`Electron exited ${code}`));
        for (const p of pending.values()) p.reject(Error("Electron exited"));
        pending.clear();
      });
    });
    await until(() => ui("snapshot"), "document ready");
  };
  const stop = async () => {
    if (child?.exitCode === null) {
      const done = new Promise((r) => child.once("exit", r));
      child.send({ action: "quit" });
      await done;
    }
  };
  const request = (method, params) =>
    ui("eval", {
      source: `window.nomiDesktop.requestSync(${JSON.stringify(method)},${JSON.stringify(params) ?? "undefined"})`,
    });
  const d = { ui, request, stop, launch, folder };
  await launch();
  return d;
}
