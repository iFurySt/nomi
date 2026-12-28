import { build } from "esbuild";
import { createRequire } from "node:module";
import { spawn, spawnSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  writeFile,
  readFile,
  copyFile,
} from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
const require = createRequire(import.meta.url),
  root = fileURLToPath(new URL("../", import.meta.url));
const reports = join(root, ".artifacts/mcp");
await mkdir(reports, { recursive: true });
const output = await mkdtemp(join(reports, "run-")),
  home = join(output, "CLI user's home"),
  support =
    process.platform === "darwin"
      ? join(home, "Library", "Application Support")
      : join(home, ".config"),
  profile = join(support, "Nomi(Dev)"),
  connection = join(profile, "mcp/connection.json");
const cliEnv = {
  HOME: home,
  PATH: join(home, ".local", "bin"),
  XDG_CONFIG_HOME: support,
};
function invokeCli(args, input, command = "nomi-dev") {
  const result = spawnSync(command, args, {
    env: cliEnv,
    encoding: "utf8",
    timeout: 15000,
    input,
  });
  if (result.error) throw result.error;
  return result;
}
function cli(args, input) {
  const result = invokeCli(args, input);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}
// Match the desktop layout used by Settings → Copy configuration.
await copyFile(
  join(root, "apps/desktop/dist/mcp.mjs"),
  join(output, "mcp.mjs"),
);
const main = `
const {app,BrowserWindow,ipcMain,Menu}=require('electron');
const {DocumentStore}=require(${JSON.stringify(join(root, "packages/host/src/document-store.ts"))});
const {registerDocumentStorage}=require(${JSON.stringify(join(root, "apps/desktop/src/document-ipc.ts"))});
const {installLauncher}=require(${JSON.stringify(join(root, "packages/host/src/cli-launcher.ts"))});
const {registerAutomation}=require(${JSON.stringify(join(root, "apps/desktop/src/automation.ts"))});
const {pathToFileURL}=require('node:url');const path=require('node:path'),fs=require('node:fs/promises');
const output=${JSON.stringify(output)};app.setName('Nomi(Dev) MCP verification');app.setPath('userData',${JSON.stringify(profile)});
let win, copiedText; require("electron").clipboard.writeText = text => { copiedText = text; };
process.on('message',async message=>{try{let value;if(message.action==='eval')value=await win.webContents.executeJavaScript(message.source,true);else if(message.action==='capture'){await fs.writeFile(message.path,(await win.webContents.capturePage()).toPNG());value=true;}else if(message.action==='undo'){win.webContents.sendInputEvent({type:'keyDown',keyCode:'z',modifiers:['meta']});win.webContents.sendInputEvent({type:'keyUp',keyCode:'z',modifiers:['meta']});value=true;}else if(message.action==='menu')value=Menu.getApplicationMenu().items.map(i=>i.label);else if(message.action==='clipboard')value=copiedText;else if(message.action==='quit'){win.destroy();app.quit();return;}process.send({id:message.id,value});}catch(e){process.send({id:message.id,error:e.message});}});
app.whenReady().then(async()=>{
const store=new DocumentStore(path.join(output,'directory.json'),path.join(output,'library'));
const url=pathToFileURL(${JSON.stringify(join(root, "apps/web/dist/index.html"))}).href;
registerDocumentStorage(store,url,async w=>w.webContents.executeJavaScript('(async()=>{const writes=[];window.dispatchEvent(new CustomEvent("nomi-flush-documents",{detail:{waitUntil:p=>writes.push(p)}}));return (await Promise.all(writes)).every(Boolean)})()'));
ipcMain.handle('nomi:sync',()=>({ok:false,error:'Offline'}));
ipcMain.handle('nomi:shortcuts',()=> 'unavailable');
ipcMain.handle('nomi:system-locale',()=> 'zh-Hans');
ipcMain.handle('nomi:runtime-info',()=>({kind:'desktop',platform:process.platform,version:'fixture'}));
ipcMain.handle('nomi:updates',()=>({version:'fixture',available:false,reason:'Disabled'}));
ipcMain.handle('nomi:chatgpt',()=>({ok:false,error:'No fixture account'}));
Menu.setApplicationMenu(Menu.buildFromTemplate([{role:'editMenu'}]));
win=new BrowserWindow({width:1250,height:850,show:false,webPreferences:{backgroundThrottling:false,preload:${JSON.stringify(join(root, "apps/desktop/dist/preload.cjs"))},sandbox:true,contextIsolation:true,nodeIntegration:false}});
// open_note routes through the real renderer. Only intercept the two native
// presentation requests so CLI and MCP cannot activate the user's desktop.
win.show = () => {};
win.focus = () => win.webContents.focus();
await win.loadURL(url);
win.webContents.debugger.attach("1.3");
await win.webContents.debugger.sendCommand("Emulation.setFocusEmulationEnabled",{enabled:true});
const home=${JSON.stringify(home)};
await installLauncher(home,"nomi",process.execPath,path.join(output,"mcp.mjs"));
await registerAutomation(store,url,{home,command:"nomi-dev"});process.send({ready:true});
}).catch(e=>{console.error(e);app.exit(1)});
`;
await build({
  stdin: { contents: main, resolveDir: root, sourcefile: "mcp-smoke.ts" },
  outfile: join(output, "main.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["electron"],
});
let child;
let serial = 0;
const pending = new Map();
async function launch() {
  const background = require.resolve("./fixtures/background-electron.cjs");
  child = spawn(require("electron"), [background, join(output, "main.cjs")], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe", "ipc"],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "", NOMI_MCP: "1" },
  });
  child.stderr.on("data", (b) => {
    const s = b.toString();
    if (
      !s.includes("WARNING") &&
      !s.includes("ERROR:CONSOLE") &&
      !s.includes("property cache")
    )
      process.stderr.write(s);
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error("Electron readiness timeout")),
      20000,
    );
    child.on("message", (m) => {
      if (m.ready) {
        clearTimeout(timer);
        resolve();
      } else if (pending.has(m.id)) {
        const p = pending.get(m.id);
        pending.delete(m.id);
        m.error ? p.reject(Error(m.error)) : p.resolve(m.value);
      }
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(Error(`Electron exited ${code}`));
    });
  });
}
function ui(action, fields = {}) {
  const id = ++serial;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    child.send({ id, action, ...fields });
  });
}
async function stop() {
  if (!child || child.exitCode !== null) return;
  const done = new Promise((r) => child.once("exit", r));
  child.send({ action: "quit" });
  await done;
}
let client, transport;
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn) {
  let last;
  for (let i = 0; i < 100; i++) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      last = e;
    }
    await delay(50);
  }
  throw last ?? Error("Timeout waiting for expected state");
}
const viaCli = process.argv.includes("--cli");
const commandForTool = new Map();
const called = new Set();
const successes = [];
async function call(name, args = {}) {
  if (viaCli) {
    const command = commandForTool.get(name);
    assert(command, "Missing CLI route for " + name);
    const value = cli([...command, "--json", "-"], JSON.stringify(args));
    called.add(name);
    return value;
  }
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw Error(result.content[0].text);
  called.add(name);
  return JSON.parse(result.content[0].text);
}
try {
  await launch();
  transport = new StdioClientTransport({
    command: "nomi-dev",
    args: ["mcp"],
    env: cliEnv,
    stderr: "pipe",
  });
  client = new Client({ name: "nomi-verification", version: "1" });
  await client.connect(transport);
  const routes = cli(["--schema"]);
  for (const [path, tool] of Object.entries(routes))
    commandForTool.set(tool, path.split(" "));
  const list = await client.listTools();
  assert(list.tools.length >= 38);
  assert(
    list.tools.every((t) => t.description && t.inputSchema.type === "object"),
  );
  assert(
    (
      await client.readResource({ uri: "nomi://guide" })
    ).contents[0].text.includes("expectedRevision"),
  );
  const context = await until(() => call("get_context"));
  let revision = context.revision;
  const scope = { workspaceId: context.workspaceId };
  const write = async (name, args) => {
    const result = await call(name, {
      ...scope,
      expectedRevision: revision,
      requestId: `test-${++serial}`,
      ...args,
    });
    revision = result.revision;
    return result;
  };
  assert.deepEqual(
    Object.values(routes).sort(),
    list.tools.map((t) => t.name).sort(),
  );
  assert.deepEqual(
    cli(["note", "create", "--schema"]),
    list.tools.find((t) => t.name === "create_note").inputSchema,
  );
  assert.equal(cli(["context"]).workspaceId, scope.workspaceId);
  const prod = invokeCli(["context"], undefined, "nomi");
  assert.notEqual(prod.status, 0);
  assert.match(prod.stderr, /MCP_UNAVAILABLE/);
  const cliBody = "Only via CLI\nSecond line\n\nAfter a blank line\n";
  const createArgs = [
    "note",
    "create",
    "CLI title",
    "--note-id",
    "note.cli",
    "--markdown",
    cliBody,
    "--request-id",
    "cli-1",
    "--expected-revision",
    String(revision),
  ];
  const cliNote = cli(createArgs);
  assert.equal(cliNote.revision, revision + 1);
  assert.deepEqual(cli(createArgs), cliNote);
  const stale = invokeCli([
    "note",
    "update",
    "note.cli",
    "--title",
    "Stale",
    "--expected-revision",
    String(revision),
  ]);
  assert.notEqual(stale.status, 0);
  assert.match(stale.stderr, /REVISION_CONFLICT/);
  const fromCli = cli(["note", "get", "note.cli", "--include-blocks"]);
  assert.equal(fromCli.blocks[0].source, cliBody);
  assert.equal(
    cli(["search", "Only via CLI", "--limit", "1"]).items[0].noteId,
    "note.cli",
  );
  const viaPipe = cli(
    ["apply", "--json", "-"],
    JSON.stringify({
      operations: [
        { type: "update_note", noteId: "note.cli", title: "CLI batch" },
      ],
    }),
  );
  revision = viaPipe.revision;
  assert.equal(
    (await call("get_note", { ...scope, noteId: "note.cli" })).note.title,
    "CLI batch",
  );
  successes.push(
    "CLI route/schema parity, automatic version, retry, conflict, stdin, shared session and profile isolation",
  );
  const created = await write("create_note", {
    noteId: "note.mcp",
    title: "MCP 验证",
    markdown: "Alpha unique phrase Omega",
  });
  const blockId = created.operations[0].blockIds[0];
  await call("open_note", { ...scope, noteId: "note.mcp", blockId });
  await until(() =>
    ui("eval", {
      source: 'document.body.innerText.includes("Alpha unique phrase Omega")',
    }),
  );
  successes.push("stdio discovery, native App create/read/open");
  await ui("eval", {
    source: `(()=>{const el=document.querySelector('[data-writing-block="${blockId}"] .tiptap p');const node=el.firstChild;const range=document.createRange();range.setStart(node,6);range.setEnd(node,19);const sel=getSelection();sel.removeAllRanges();sel.addRange(range);return true;})()`,
  });
  const selection = await call("get_context", { includeSelection: true });
  assert.equal(selection.selection.text, "unique phrase");
  assert.equal(selection.selection.blockId, blockId);
  successes.push("live selection and surrounding context");
  const args = {
    ...scope,
    expectedRevision: revision,
    requestId: "deduplicate",
    blockId,
    oldText: "unique phrase",
    newText: "MCP edited",
  };
  const edited = await call("edit_text", args);
  revision = edited.revision;
  assert.deepEqual(await call("edit_text", args), edited);
  await until(() =>
    ui("eval", {
      source: 'document.body.innerText.includes("Alpha MCP edited Omega")',
    }),
  );
  await assert.rejects(
    () => call("edit_text", { ...args, requestId: "stale" }),
    /REVISION_CONFLICT/,
  );
  successes.push(
    "precise edit, persistent idempotency and stale revision rejection",
  );
  await ui("eval", {
    source: `(()=>{const el=document.querySelector('[data-writing-block="${blockId}"] .tiptap');el.focus();const r=document.createRange();r.selectNodeContents(el);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);document.execCommand('insertText',false,' LOCAL');return true;})()`,
  });
  const local = await call("get_context");
  assert(local.revision > revision);
  revision = local.revision;
  const read = await call("get_block", { ...scope, blockId });
  assert(read.block.source.includes("LOCAL"));
  successes.push("local editor writes preserved and flushed before MCP reads");
  const modified = await write("edit_text", {
    blockId,
    oldText: "MCP edited",
    newText: "Remote update",
  });
  await ui("eval", { source: "document.activeElement?.blur();true" });
  await ui("undo");
  await until(async () => {
    const b = await call("get_block", { ...scope, blockId });
    return (
      b.block.source.includes("MCP edited") && b.block.source.includes("LOCAL")
    );
  });
  revision = (await call("get_context")).revision;
  successes.push("one native undo restores MCP edit and preserves local input");
  const batch = await write("apply_changes", {
    operations: [
      {
        type: "create_note",
        noteId: "note.child",
        parentId: "note.mcp",
        title: "Child",
        markdown: "Child body",
      },
      {
        type: "insert_blocks",
        noteId: "note.mcp",
        blocks: [
          { id: "block.extra", type: "markdown", source: "Extra content" },
        ],
      },
      {
        type: "move_blocks",
        noteId: "note.mcp",
        targetNoteId: "note.child",
        blockIds: ["block.extra"],
      },
    ],
  });
  assert(batch.operations.length === 3);
  await assert.rejects(
    () => write("trash_note", { noteId: "note.mcp", includeChildren: false }),
    /HAS_CHILDREN/,
  );
  const trash = await write("trash_note", {
    noteId: "note.mcp",
    includeChildren: true,
  });
  await stop();
  await launch();
  await until(() => call("get_context"));
  revision = (await call("get_context")).revision;
  const trashList = await call("list_trash", scope);
  assert(trashList.items.some((i) => i.id === trash.changeId));
  await write("restore_note", { changeId: trash.changeId });
  const restored = await call("get_note", {
    ...scope,
    noteId: "note.mcp",
    includeBlocks: true,
  });
  assert(restored.children.includes("note.child"));
  assert(restored.blocks.some((b) => b.source?.includes("LOCAL")));
  successes.push(
    "subtree trash/restore survives a full desktop process restart",
  );
  const parent = { noteId: "note.mcp" },
    childNote = { noteId: "note.child" };
  assert(
    (
      await call("list_notes", { ...scope, parentId: parent.noteId })
    ).items.some((n) => n.id === childNote.noteId),
  );
  assert(
    (await call("search", { ...scope, query: "Extra content" })).items.some(
      (hit) => hit.blockId === "block.extra",
    ),
  );
  await write("move_note", { ...childNote, parentId: null });
  await write("move_note", { ...childNote, parentId: parent.noteId });
  await write("update_block", {
    blockId: "block.extra",
    block: { type: "markdown", source: "Shared content" },
  });
  await write("link_blocks", { ...parent, blockIds: ["block.extra"] });
  assert(
    (await call("get_references", { ...scope, ...parent })).items.some(
      (r) => r.kind === "shared-block" && r.noteId === childNote.noteId,
    ),
  );
  await assert.rejects(
    () =>
      write("update_block", {
        blockId: "block.extra",
        block: { type: "markdown", source: "Forbidden" },
      }),
    /SHARED_BLOCK/,
  );
  await write("remove_blocks", { ...parent, blockIds: ["block.extra"] });
  await write("move_blocks", {
    ...childNote,
    targetNoteId: parent.noteId,
    blockIds: ["block.extra"],
  });
  assert.equal(
    (await call("list_blocks", { ...scope, ...parent })).items.at(-1).source,
    "Shared content",
  );
  successes.push("search, navigation tree, shared references, update and move");

  const examples = await call("get_block_templates", scope);
  for (const [key, layout] of [["collection", "table"], ["subnotes", "list"]]) {
    assert.deepEqual(examples.templates[key].collection, {
      active: layout,
      views: [{ id: layout, layout }],
    });
  }
  assert(!("drawing" in examples.templates));
  assert(!("shape" in examples.templates));
  await assert.rejects(
    () =>
      write("insert_blocks", {
        ...parent,
        blocks: [examples.commands[0].block],
      }),
    /形状只能放在画布中/,
  );
  await write("insert_blocks", {
    ...parent,
    blocks: [
      { ...examples.templates.subnotes, id: "mcp.inline" },
      { ...examples.templates.canvas, id: "mcp.canvas" },
      { ...examples.templates.interactive, id: "mcp.interactive" },
      { ...examples.templates["note-reference"], ...childNote, id: "mcp.link" },
    ],
  });
  await write("edit_board", {
    canvasBlockId: "mcp.canvas",
    commands: examples.commands,
  });
  assert.equal(
    (await call("get_board", { ...scope, canvasBlockId: "mcp.canvas" })).board
      .connectors[0].from.placement,
    "place.start",
  );
  const placement = {
    id: "mcp.placed",
    content: "block.extra",
    x: 30,
    y: 10,
    width: 240,
  };
  const placed = await write("edit_board", {
    commands: [{ type: "place", placement }],
  });
  assert.deepEqual(
    (await call("get_board", scope)).board.placements.at(-1),
    placement,
  );
  assert(
    (await call("list_changes", scope)).items.some(
      (c) => c.id === placed.changeId,
    ),
  );
  assert(
    (
      await call("get_change", { ...scope, changeId: placed.changeId })
    ).change.changes.some((c) => c.id === placement.id),
  );
  await write("revert_change", { changeId: placed.changeId });
  assert(
    !(await call("get_board", scope)).board.placements.some(
      (p) => p.id === placement.id,
    ),
  );
  successes.push(
    "native examples, embedded canvas, global board and change reversal",
  );

  await write("set_note_property", {
    ...parent,
    propertyId: "stage",
    definition: {
      type: "select", key: "Stage", options: ["Todo", "Done"],
      optionMeta: [{id:"todo",tone:5},{id:"done",tone:4}],
    },
  });
  await write("set_note_property", {
    ...childNote,
    propertyId: "stage",
    value: "Done",
  });
  await write("set_note_property", {
    ...parent,
    propertyId: "created",
    definition: { type: "text", key: "Created", format: "created" },
  });
  await write("set_note_property", {
    ...parent,
    propertyId: "when",
    definition: { type: "text", key: "When", format: "datetime" },
  });
  await write("set_note_property", {
    ...childNote,
    propertyId: "when",
    value: "2024-02-29T09:30",
  });
  const inherited = await call("get_note", { ...scope, ...childNote });
  assert.match(inherited.note.createdAt, /Z$/);
  assert.equal(
    inherited.properties.find((f) => f.id === "created").value,
    inherited.note.createdAt,
  );
  assert(inherited.inheritedPropertyIds.includes("stage"));
  assert.equal(inherited.properties[0].value, "Done");
  assert.deepEqual(inherited.properties[0].optionMeta[1], {id:"done", tone:4});
  const settings = {
    name: "Editorial calendar",
    active: "stages",
    views: [
      {
        id: "stages",
        layout: "board",
        group: "stage",
        filter: { field: "stage", value: "Done" },
      },
    ],
  };
  await write("set_collection", { ...parent, blockId: "mcp.inline", settings });
  await write("update_note", { ...parent, indexView: "mcp.canvas" });
  assert.equal((await call("get_note", { ...scope, ...parent })).note.indexView, "mcp.canvas");
  await write("update_note", { ...parent, indexView: "mcp.inline" });
  const collection = await call("get_collection", {
    ...scope,
    ...parent,
    blockId: "mcp.inline",
  });
  assert.equal(collection.settings.name, settings.name);
  assert.equal(collection.items[0].values.created, inherited.note.createdAt);
  assert.equal(collection.items[0].values.when, "2024-02-29T09:30");
  assert.deepEqual(collection.items[0].groups, ["Done"]);
  await call("open_note", { ...scope, ...parent });
  await until(() =>
    ui("eval", {
      source:
        'document.querySelector(".collection-card-title")?.textContent.includes("Child")',
    }),
  );
  await ui("capture", { path: join(reports, "mcp-collection.png") });
  successes.push(
    "inherited field, filtered collection and full-page board in renderer",
  );
  const sample = join(output, "sample.txt");
  await writeFile(sample, "binary attachment roundtrip");
  const asset = await write("import_asset", {
    path: sample,
    noteId: "note.mcp",
  });
  assert.equal(
    Buffer.from(
      (await call("read_asset", { ...scope, assetId: asset.assetId })).base64,
      "base64",
    ).toString(),
    "binary attachment roundtrip",
  );
  const exported = join(output, "export");
  await call("export_note", {
    ...scope,
    noteId: "note.mcp",
    path: exported,
    format: "markdown",
    includeChildren: true,
  });
  const imported = await write("import_note", {
    path: join(exported, "MCP 验证.nomi"),
    format: "nomi",
    title: "Imported MCP",
  });
  assert(imported.noteIds.length === 2);
  const importedParent = await call("get_note", {
    ...scope,
    noteId: imported.noteIds[0],
    includeBlocks: true,
  });
  const inline = importedParent.blocks.find((b) => b.collection);
  assert.equal(importedParent.note.indexView, inline.id);
  assert.notEqual(inline.id, "mcp.inline");
  assert.deepEqual(
    (
      await call("get_collection", {
        ...scope,
        noteId: importedParent.note.id,
        blockId: inline.id,
      })
    ).items[0].groups,
    ["Done"],
  );
  await write("update_note", { ...parent, indexView: null });
  successes.push("portable collection remaps inline full-page target");

  const ordinary = {noteId:importedParent.note.id,blockId:"mcp.records"};
  await write("insert_blocks",{noteId:ordinary.noteId,blocks:[{
    ...examples.templates.collection,id:ordinary.blockId,
    records:{fields:[],rows:[{id:"row.one",title:"Small record"}]},
  }]});
  const plain = await call("get_collection",{...scope,...ordinary});
  assert.equal(plain.items.length,1);
  assert.equal(plain.items[0].noteId,undefined);
  await write("promote_record",{...ordinary,rowId:plain.items[0].rowId});
  const linked = await call("get_collection",{...scope,...ordinary});
  assert.equal(linked.items.length,1);
  assert.equal(linked.items[0].rowId,"row.one");
  assert.equal((await call("get_note",{...scope,noteId:linked.items[0].noteId})).note.title,"Small record");
  successes.push("ordinary collection and single-row promotion");

  const sampleImage = join(output, "sample.png");
  await ui("capture", { path: sampleImage });
  const image = await write("import_asset", {
    ...childNote,
    path: sampleImage,
    display: "image",
  });
  const imageId = image.inserted[0].blockIds[0];
  assert(
    (await call("list_assets", { ...scope, ...childNote })).items.some(
      (a) => a.id === image.assetId,
    ),
  );
  await write("insert_blocks", {
    ...childNote,
    blocks: [{ id: "mcp.list", type: "markdown", source: "1. One\n2. Two" }],
  });
  const { imageCrop, imageListItem } = examples.templates.image;
  assert.equal(imageListItem.item, 1);
  const listAnchor = { ...imageListItem, block: "mcp.list" };
  assert.ok(imageCrop);
  await write("update_block", {
    blockId: imageId,
    block: { type: "image", asset: image.assetId, imageCrop, imageListItem: listAnchor },
  });
  const cropped = (
    await call("get_note", { ...scope, ...childNote, includeBlocks: true })
  ).blocks.find((b) => b.id === imageId);
  assert.deepEqual(cropped.imageCrop, imageCrop);
  assert.deepEqual(cropped.imageListItem, listAnchor);
  assert.equal(cropped.asset, image.assetId);
  const rotate = await write("edit_images", {
    blockIds: [imageId],
    operation: { type: "rotate" },
  });
  const rotated = rotate.images[0].asset;
  const png = await readFile(sampleImage);
  assert.equal(rotated.height, png.readUInt32BE(16));
  assert.equal(rotated.width, png.readUInt32BE(20));
  // A small two-color checkerboard costs more to encode as lossy WebP.
  const tinyPath = join(output, "tiny.png");
  const tinyData = await ui("eval", {
    source: `(() => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 16;
      const ctx = canvas.getContext("2d");
      for (let i = 0; i < 256; i++) {
        ctx.fillStyle = (i + (i >> 4)) % 2 ? "black" : "white";
        ctx.fillRect(i % 16, i >> 4, 1, 1);
      }
      return canvas.toDataURL();
    })()`,
  });
  await writeFile(tinyPath, Buffer.from(tinyData.split(",")[1], "base64"));
  const tiny = await write("import_asset", {
    ...childNote,
    path: tinyPath,
    display: "image",
  });
  const tinyId = tiny.inserted[0].blockIds[0];
  const operation = { type: "compress", format: "webp", quality: "balanced" };
  await write("update_note", {
    noteId: "note.cli",
    title: "Before compression",
  });
  const beforeCompression = revision;
  const compressed = await write("edit_images", {
    blockIds: [tinyId, imageId],
    operation,
  });
  assert.equal(compressed.revision, beforeCompression + 1);
  assert.equal(compressed.reversible, false);
  assert(compressed.changeId);
  assert.equal(compressed.images.length, 1);
  assert.equal(compressed.images[0].previousAsset.sha256, rotated.sha256);
  assert.deepEqual(compressed.images[0].blockIds, [imageId]);
  assert.equal(compressed.images[0].asset.mime, "image/webp");
  assert(compressed.images[0].asset.bytes < rotated.bytes);
  assert.deepEqual(compressed.skipped, [
    { blockIds: [tinyId], assetId: tiny.assetId, reason: "NO_SMALLER_IMAGE" },
  ]);
  const unchanged = await write("edit_images", {
    blockIds: [tinyId],
    operation,
  });
  assert.equal(unchanged.revision, compressed.revision);
  assert.equal(unchanged.changeId, null);
  assert.deepEqual(unchanged.images, []);
  assert.deepEqual(unchanged.skipped, compressed.skipped);
  assert.equal(
    (await call("get_block", { ...scope, blockId: tinyId })).block.asset,
    tiny.assetId,
  );
  successes.push("mixed WebP compression and unchanged all-skipped batch");
  const replacement = compressed.images[0].asset;
  const audit = await call("get_change", {
    ...scope,
    changeId: compressed.changeId,
  });
  assert.equal(audit.change.reversible, false);
  await assert.rejects(
    () => write("revert_change", { changeId: compressed.changeId }),
    /IRREVERSIBLE_CHANGE/,
  );
  await assert.rejects(
    () => call("read_asset", { ...scope, assetId: rotated.id, length: 16 }),
    /NOT_FOUND/,
  );
  await ui("eval", { source: "document.activeElement?.blur();true" });
  await ui("undo");
  await until(
    async () =>
      (await call("get_note", { ...scope, noteId: "note.cli" })).note.title ===
      "CLI batch",
  );
  revision = (await call("get_context")).revision;
  assert.equal(
    (await call("get_block", { ...scope, blockId: imageId })).block.asset,
    replacement.id,
  );
  successes.push(
    "compression cannot be reverted and native undo keeps the replacement",
  );
  const smaller = await write("edit_images", {
    blockIds: [imageId],
    operation: { type: "resize", maxEdge: 480 },
  });
  assert.equal(
    Math.max(smaller.images[0].asset.width, smaller.images[0].asset.height),
    480,
  );
  assert.equal(smaller.images[0].asset.mime, replacement.mime);
  await write("revert_change", { changeId: smaller.changeId });
  successes.push(
    "desktop image worker rotation, compression, proportional resize and revert",
  );

  const webpPath = join(output, "one.webp");
  const webpUrl = await ui("eval", {
    source: `(() => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      canvas.getContext("2d").fillRect(0, 0, 1, 1);
      return canvas.toDataURL("image/webp", 0.83);
    })()`,
  });
  assert(webpUrl.startsWith("data:image/webp;base64,"));
  const webp = Buffer.from(webpUrl.split(",")[1], "base64");
  await writeFile(webpPath, webp);
  const brokenPath = join(output, "truncated.webp");
  await writeFile(brokenPath, webp.subarray(0, 12));
  const single = await write("import_asset", {
    ...childNote,
    display: "image",
    path: webpPath,
  });
  const original = await call("read_asset", {
    ...scope,
    assetId: single.assetId,
  });
  assert.equal(original.asset.mime, "image/webp");
  assert.deepEqual(Buffer.from(original.base64, "base64"), webp);
  const beforeImport = revision;
  const imageBatch = await write("import_asset", {
    ...childNote,
    display: "image",
    beforeBlockId: tinyId,
    paths: [webpPath, brokenPath, tinyPath],
  });
  assert.equal(imageBatch.revision, beforeImport + 1);
  assert.deepEqual(
    imageBatch.imported.map((item) => item.index),
    [0, 2],
  );
  assert.deepEqual(imageBatch.skipped, [{ index: 1, reason: "INVALID_IMAGE" }]);
  const readOrder = async () =>
    (await call("get_note", { ...scope, ...childNote })).note.blocks;
  const order = await readOrder();
  const anchor = order.indexOf(tinyId);
  assert.deepEqual(
    order.slice(anchor - 2, anchor),
    imageBatch.imported.map((item) => item.blockId),
  );
  const empty = await write("import_asset", {
    ...childNote,
    display: "image",
    paths: [brokenPath],
  });
  assert.equal(empty.revision, imageBatch.revision);
  assert.equal(empty.changeId, null);
  assert.deepEqual(empty.imported, []);
  assert.deepEqual(empty.skipped, [{ index: 0, reason: "INVALID_IMAGE" }]);
  await write("revert_change", { changeId: imageBatch.changeId });
  const reverted = await readOrder();
  assert.deepEqual(
    reverted,
    order.filter(
      (id) => !imageBatch.imported.some((item) => item.blockId === id),
    ),
  );
  successes.push(
    "1px WebP round-trip, mixed import order, all skipped and revert",
  );

  const smart = await write("edit_images", {
    blockIds: [tinyId, single.inserted[0].blockIds[0]],
    operation: { type: "compress" },
  });
  assert.equal(smart.images.length, 1);
  assert.deepEqual(smart.images[0].blockIds, [tinyId]);
  assert.equal(smart.images[0].asset.mime, "image/png");
  assert.equal(smart.images[0].asset.width, 16);
  assert.equal(smart.skipped.length, 1);
  assert.equal((await call("read_asset", { ...scope, assetId: smart.images[0].asset.id })).asset.sha256, smart.images[0].asset.sha256);
  successes.push("smart PNG selection, per-image fallback and compressed bytes readback");
  const manual = await write("create_note", {
    title: "Manual deletion",
    markdown: "Restore from UI",
  });
  const target = manual.operations[0];
  await call("open_note", {
    ...scope,
    noteId: target.noteId,
    blockId: target.blockIds[0],
  });
  await ui("eval", {
    source:
      'document.querySelector(".workspace-actions-slot .notes-page-menu").dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,button:0,pointerType:"mouse"}));true',
  });
  await until(() =>
    ui("eval", {
      source:
        '(()=>{const item=document.querySelector(".notes-context-menu .danger");if(!item)return false;item.click();return true})()',
    }),
  );
  const row = await until(async () =>
    (await call("list_desktop_trash", scope)).items.find(
      (item) => item.id === target.noteId,
    ),
  );
  revision = (await call("get_context")).revision;
  await assert.rejects(
    () =>
      write("restore_desktop_note", {
        noteId: row.id,
        deletedAt: row.deletedAt - 1,
      }),
    /TRASH_CONFLICT/,
  );
  await write("restore_desktop_note", {
    noteId: row.id,
    deletedAt: row.deletedAt,
  });
  assert.equal(
    (await call("get_note", { ...scope, noteId: row.id })).note.title,
    "Manual deletion",
  );
  successes.push(
    "real UI deletion, stale desktop receipt rejection and subtree restore",
  );

  successes.push("attachment bytes and nested portable package export/import");
  await call("open_note", { ...scope, noteId: "note.mcp", blockId });
  await ui("capture", { path: join(reports, "mcp-desktop.png") });
  const roTransport = new StdioClientTransport({
    command: process.execPath,
    args: [
      join(root, "apps/mcp/dist/main.mjs"),
      "--connection",
      connection,
      "--read-only",
    ],
  });
  const ro = new Client({ name: "read-only-test", version: "1" });
  await ro.connect(roTransport);
  try {
    assert.deepEqual(
      (await ro.listTools()).tools.map((t) => t.name).sort(),
      list.tools
        .filter((t) => t.annotations.readOnlyHint)
        .map((t) => t.name)
        .sort(),
    );
    assert.equal(
      JSON.parse(
        (await ro.callTool({ name: "get_context", arguments: {} })).content[0]
          .text,
      ).readOnly,
      true,
    );
    const denied = await ro.callTool({
      name: "create_note",
      arguments: {
        ...scope,
        expectedRevision: revision,
        requestId: "denied",
        title: "Forbidden",
      },
    });
    assert(denied.isError);
  } finally {
    await ro.close();
  }
  successes.push("read-only adapter rejects hidden write tools");
  assert(!(await ui("menu")).includes("MCP"));
  await ui("eval", { source: 'location.hash="/settings/mcp";true' });
  await until(() =>
    ui("eval", {
      source: `!!document.querySelector('[aria-label="启用 MCP"]:not(:disabled)')`,
    }),
  );
  const setting = (method, value) =>
    ui("eval", {
      source: `window.nomiDesktop.requestAutomationSettings(${JSON.stringify(method)},${JSON.stringify(value)})`,
    });
  await assert.rejects(() => setting("enabled", "yes"), /Invalid MCP setting/);
  await assert.rejects(() => setting("unknown"), /Invalid MCP setting/);
  await ui("eval", {
    source: `document.querySelector('[aria-label="仅允许读取"]').click();true`,
  });
  await until(() =>
    ui("eval", {
      source: `!!document.querySelector('[aria-label="仅允许读取"][aria-checked="true"]:not(:disabled)')`,
    }),
  );
  await assert.rejects(
    () => write("create_note", { title: "Forbidden by settings" }),
    /READ_ONLY/,
  );
  await ui("eval", {
    source:
      '[...document.querySelectorAll("button")].find(b=>b.textContent.includes("复制配置")).click();true',
  });
  await until(() =>
    ui("eval", { source: 'document.body.innerText.includes("已复制")' }),
  );
  const copiedConfig = JSON.parse(await ui("clipboard"));
  assert.deepEqual(copiedConfig, {
    mcpServers: { "nomi-dev": { command: "nomi-dev", args: ["mcp"] } },
  });
  assert.equal(cli(["context"]).readOnly, true);
  const deniedCli = invokeCli(["note", "create", "Forbidden by settings"]);
  assert.notEqual(deniedCli.status, 0);
  assert.match(deniedCli.stderr, /READ_ONLY/);
  assert(!JSON.stringify(copiedConfig).includes("token"));
  const packaged = new Client({ name: "nomi-copied-config", version: "1" });
  await packaged.connect(
    new StdioClientTransport({
      ...copiedConfig.mcpServers["nomi-dev"],
      env: cliEnv,
    }),
  );
  try {
    const response = await packaged.callTool({
      name: "get_context",
      arguments: {},
    });
    assert.equal(JSON.parse(response.content[0].text).readOnly, true);
    assert.deepEqual(
      (await packaged.listTools()).tools.map((t) => t.name),
      list.tools.filter((t) => t.annotations.readOnlyHint).map((t) => t.name),
    );
  } finally {
    await packaged.close();
  }
  successes.push(
    "copied Settings config starts bundled adapter with desktop read-only policy",
  );
  await ui("capture", { path: join(reports, "mcp-settings.png") });
  await stop();
  await launch();
  assert.equal((await setting("status")).readOnly, true);
  await until(() => call("get_context"));
  const reopened = await call("get_note", {
    ...scope,
    noteId: importedParent.note.id,
    includeBlocks: true,
  });
  assert.equal(reopened.note.indexView, inline.id);
  assert(reopened.blocks.some((b) => b.type === "interactive"));
  assert(
    reopened.blocks.some(
      (b) => b.type === "canvas" && b.scene.board.connectors.length === 1,
    ),
  );
  assert(
    (
      await call("read_asset", {
        ...scope,
        assetId: replacement.id,
        length: 16,
      })
    ).base64,
  );
  assert.equal(
    (await call("get_block", { ...scope, blockId: imageId })).block.asset,
    replacement.id,
  );
  await assert.rejects(
    () => call("read_asset", { ...scope, assetId: rotated.id, length: 16 }),
    /NOT_FOUND/,
  );
  successes.push(
    "special blocks, collection index and image bytes survive desktop restart",
  );
  await setting("enabled", false);
  await assert.rejects(() => readFile(connection), /ENOENT/);
  const disabledCli = invokeCli(["context"]);
  assert.notEqual(disabledCli.status, 0);
  assert.equal(disabledCli.stdout, "");
  assert.match(disabledCli.stderr, /MCP_UNAVAILABLE/);
  assert.match(invokeCli(["note", "--help"]).stdout, /note create/);
  await setting("enabled", true);
  await setting("readOnly", false);
  assert.equal((await call("get_context")).readOnly, false);
  successes.push(
    "Settings page toggles, persistence, read-only enforcement, copy config and no top menu",
  );
  assert.deepEqual(
    [...called].sort(),
    list.tools.map((t) => t.name).sort(),
    "Every advertised tool must succeed at least once",
  );
  await writeFile(
    join(reports, viaCli ? "cli-result.json" : "result.json"),
    JSON.stringify(
      {
        tools: list.tools.length,
        called: [...called].sort(),
        checks: successes,
      },
      null,
      2,
    ),
  );
  console.log(
    `${viaCli ? "CLI" : "MCP"} Electron smoke passed: ${successes.length} scenarios, ${list.tools.length} tools.`,
  );
} finally {
  await client?.close();
  await stop();
}
