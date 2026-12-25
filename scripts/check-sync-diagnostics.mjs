import { spawnSync } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import electron from "electron";

async function check() {
  const { app, BrowserWindow } = require("electron");
  const assert = require("node:assert/strict");
  app.setPath("userData", __dirname);
  await app.whenReady();
  const win = new BrowserWindow({
    show: false,
    width: 390,
    webPreferences: { backgroundThrottling: false },
  });
  await win.loadFile(process.argv[3]);
  const js = (source) => win.webContents.executeJavaScript(source);
  assert(
    await js(
      '!document.querySelector("#open").disabled && document.documentElement.scrollWidth <= innerWidth',
    ),
  );
  const run = async (data) => {
    const result = await js(`(async () => {
      const files = new DataTransfer();
      files.items.add(new File([${JSON.stringify(JSON.stringify(data))}],"private.json"));
      const input = document.querySelector("#file");
      input.files = files.files;
      await input.onchange();
      return [document.querySelector("textarea").value,document.querySelector("#result").hidden,document.body.innerText];
    })()`);
    assert.doesNotMatch(JSON.stringify(result), /private|Untitled/);
    return result;
  };
  const note = { kind: "note", id: "private-id", data: { title: "Untitled" } };
  const block = {
    kind: "block",
    id: "private-block",
    data: { type: "markdown", source: "" },
  };
  const order = { kind: "order", id: note.id, data: { blocks: [block.id] } };
  const local = [note, block, order];
  const records = [
    { ...note, version: 2, data: { title: "private-title" } },
    {
      ...block,
      version: 2,
      data: { type: "markdown", source: "private-content" },
    },
    { ...order, version: 1 },
  ];
  const conflict = {
    local,
    remote: { cursor: 3, records },
    conflicts: [note, block].map((item, i) => ({
      key: item.kind + ":" + item.id,
      base: null,
      local: item,
      remote: records[i],
    })),
  };
  const state = {
    schema: "nomi-sync-state/v1",
    binding: { library: "/private", user: "private" },
    initialized: true,
    base: [],
    cursor: 0,
    pending: { requestId: "private" },
    conflict,
  };
  const [report, hidden] = await run(state);
  assert(!hidden);
  assert.match(report, /2 项.*没有共同基线/);
  assert.match(report, /文稿 1 \/ 文稿 · 标题不同/);
  assert.match(report, /文稿 1 \/ 内容块 · 正文不同/);
  assert.match(report, /本机 空正文 ｜ 云端 v2 有正文/);
  conflict.conflicts[0].base = { ...note, version: 1 };
  conflict.conflicts[0].remote = {
    ...note,
    version: 3,
    deleted: true,
    data: null,
  };
  conflict.structuralError = "private-raw-error";
  const [archived] = await run(conflict);
  assert.match(archived, /历史复核副本/);
  assert.match(archived, /结构冲突有/);
  assert.match(archived, /基线 v1 .*云端 v3 已删除/);
  assert.match(
    (await run({ ...state, conflict: undefined }))[0],
    /没有待确认冲突/,
  );
  conflict.conflicts[0].key = "private";
  for (const input of [state, { schema: "private" }]) {
    const [value, hidden] = await run(input);
    assert(hidden && value === "");
  }
  console.log("Offline sync report: PASS");
  app.exit(0);
}

const dir = await mkdtemp(join(tmpdir(), "nomi-diagnostics-"));
try {
  const main = join(dir, "main.cjs");
  await writeFile(
    main,
    `(${check})().catch(e=>{ console.error(e);require("electron").app.exit(1) })`,
  );
  const result = spawnSync(
    electron,
    [
      resolve("scripts/fixtures/background-electron.cjs"),
      main,
      resolve("scripts/nomi-sync-diagnostics.html"),
    ],
    { stdio: "inherit", timeout: 30000 },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  await rm(dir, { recursive: true, force: true });
}
