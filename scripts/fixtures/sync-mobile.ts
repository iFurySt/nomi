import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { join, resolve } from "node:path";

import { SyncClient } from "../../packages/host/src/sync-client";
import {
  documentFromSync,
  documentToSync,
  syncMutations,
  SYNC_PROTOCOL,
} from "../../packages/core/src/sync/protocol";
import { recordSource } from "../../packages/core/src/canvas/collection-records";
import { emptyCanvasScene } from "../../packages/core/src/canvas/embedded-canvas";

const env = process.env,
  output = env.NOMI_SYNC_TEST_OUTPUT!,
  url = env.NOMI_SYNC_TEST_URL!;
const login = await new SyncClient(url).login(
  "test@example.invalid",
  env.NOMI_SYNC_TEST_PASSWORD!,
  "device.mac",
  "Mac",
);
const api = new SyncClient(url, login.token),
  space = await api.createSpace("Mobile round trip");
const doc = emptyCanvasScene("document.home");
doc.notes = [
  {
    id: "note.mac", title: "From Mac", blocks: ["text.mac", "canvas.sketch"],
    collection: {
      active: "articles",
      views: [{ id: "articles", layout: "board", group: "property.stage", name: "By stage" }],
    },
    indexView: "children",
    properties: [
      { id: "property.owner", key: "Owner", type: "text", value: "Mac" },
      { id: "property.stage", key: "阶段", type: "select", options: ["起草", "完成"], value: "起草" },
      { id: "property.tags", key: "标签", type: "multi", options: ["A", "B"], value: ["A"] },
    ],
  },
];
doc.blocks = [
  { id: "text.mac", type: "markdown", source: "Written on Mac" },
  {
    id: "canvas.sketch",
    type: "canvas",
    scene: emptyCanvasScene("scene.sketch"),
  },
];
const pdf = Buffer.from("%PDF-1.4 synthetic mobile sync fixture\n%%EOF\n");
const digest = createHash("sha256").update(pdf).digest("hex");
doc.assets.push({
  id: "asset.pdf",
  name: "reference.pdf",
  mime: "application/pdf",
  bytes: pdf.length,
  sha256: digest,
});
doc.blocks.push({ id: "file.ref", type: "file", asset: "asset.pdf" });
doc.notes[0].blocks.push("file.ref");
await api.upload(space.id, digest, pdf);
// Exercise both desktop representations and the authenticated object endpoint.
for (const [extension, mime, data] of [
  ["png", "image/png", Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64")],
  ["svg", "application/octet-stream", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><circle cx="10" cy="10" r="8"/></svg>')],
] as const) {
  const asset = "asset." + extension, id = "picture." + extension;
  const sha256 = createHash("sha256").update(data).digest("hex");
  doc.assets.push({ id: asset, name: "diagram." + extension, mime, bytes: data.length, sha256 });
  doc.blocks.push(extension === "png" ? { id, type: "image", asset, caption: "Diagram" } : { id, type: "file", asset });
  doc.notes[0].blocks.push(id);
  await api.upload(space.id, sha256, data);
}
const trip = {
  titleKey: "行程",
  fields: [{ id: "pier", key: "码头", type: "text" as const, value: "" }],
  rows: [{ id: "ferry", title: "北堤 | 早班船\n07:10" }, { id: "linked", noteId: "note.page.0" }],
};
doc.notes[0].blocks.push("trip");
doc.blocks.push({
  id: "trip", type: "markdown", records: trip, source: recordSource(trip),
  collection: { name: "行前准备", active: "table", views: [{ id: "table", layout: "table" }] },
});
const send = async (
  document: typeof doc,
  base: Awaited<ReturnType<typeof api.snapshot>>["records"],
) =>
  api.commit(space.id, {
    protocol: SYNC_PROTOCOL,
    requestId: "request." + randomUUID(),
    mutations: syncMutations(documentToSync(document), base),
  });
// Exercise the real iOS paginated snapshot reader.
const large = env.NOMI_SYNC_TEST_LARGE === "1";
for (let i = 0; i < (large ? 1001 : 90); i++) {
  doc.notes.push({
    id: `note.page.${i}`,
    title: `Fixture ${i}`,
    blocks: [`text.page.${i}`],
  });
  doc.blocks.push({
    id: `text.page.${i}`,
    type: "markdown",
    source: "Page fixture",
  });
}
const expectedNotes = [...doc.notes.map((n) => n.id), "note.sync"].sort();
await send(doc, []);
const device =
  env.NOMI_IOS_DEVICE ??
  Object.values(
    JSON.parse(
      execFileSync("xcrun", ["simctl", "list", "devices", "booted", "-j"], {
        encoding: "utf8",
      }),
    ).devices as Record<string, { name: string; udid: string }[]>,
  )
    .flat()
    .find((d) => d.name === "iPhone Duo")?.udid;
assert(device, "Boot iPhone Duo or set NOMI_IOS_DEVICE");
execFileSync("xcodegen", ["generate"], { cwd: "apps/ios" });
// Load the same sandboxed Electron renderer, preload and host used by the desktop sync smoke.
const { launchSyncDesktop, until } = await import(
  resolve("scripts/fixtures/sync-test-desktop.mjs")
);
const mac = await launchSyncDesktop(output, "mac-duo-peer");
try {
  await mac.request("configure", { server: url });
  await mac.request("login", {
    server: url + "/api",
    email: "test@example.invalid",
    password: env.NOMI_SYNC_TEST_PASSWORD,
  });
  await until(
    async () => (await mac.request("status")).binding?.space === space.id,
    "automatic desktop connection",
    large ? 1200 : 450,
  );
  await mac.request("sync");
  const run = spawn(
    "xcodebuild",
    [
      "-quiet",
      "-project",
      "apps/ios/NomiMobile.xcodeproj",
      "-scheme",
      "NomiMobile",
      "-destination",
      "platform=iOS Simulator,id=" + device,
      "-derivedDataPath",
      ".artifacts/mobile-docs/build",
      "-parallel-testing-enabled",
      "NO",
      "-only-testing:NomiMobileTests/CloudRoundTripTests",
      ...(large || env.NOMI_SYNC_ONLY === "1" ? [] : ["-only-testing:NomiMobileUITests/ManuscriptTests"]),
      "-resultBundlePath",
      join(output, "mobile.xcresult"),
      "test",
    ],
    {
      stdio: "inherit",
      env: {
        ...env,
        TEST_RUNNER_NOMI_SYNC_LARGE: large ? "1" : "0",
        TEST_RUNNER_NOMI_SYNC_TEST_URL: url,
        TEST_RUNNER_NOMI_SYNC_TEST_PASSWORD: env.NOMI_SYNC_TEST_PASSWORD!,
        TEST_RUNNER_NOMI_UI_LIBRARY: randomUUID(),
      },
    },
  );
  const done = new Promise<number | null>((resolve) =>
    run.once("exit", resolve),
  );
  let peerSnapshot = await api.snapshot(space.id);
  async function waitFor(predicate: (candidate: typeof doc) => boolean) {
    for (let i = 0; i < 360; i++) {
      const delta = await api.changes(space.id, peerSnapshot.cursor);
      if (delta.changes.length) {
        const records = new Map(
          peerSnapshot.records.map((r) => [`${r.kind}:${r.id}`, r]),
        );
        for (const c of delta.changes)
          for (const r of c.records) records.set(`${r.kind}:${r.id}`, r);
        peerSnapshot = {
          ...peerSnapshot,
          records: [...records.values()],
          cursor: delta.cursor,
        };
      }
      if (i === 0 || delta.changes.length) {
        const document = documentFromSync(peerSnapshot.records, 1)!;
        if (predicate(document)) return { document };
      }
      if (run.exitCode !== null)
        throw Error("Simulator test exited before desktop received changes");
      await new Promise((r) => setTimeout(r, 500));
    }
    throw Error("Timed out waiting for simulator");
  }
  try {
    const { document } = await waitFor((d) =>
      d.notes.some((n) => n.title === "From Duo"),
    );
    assert.deepEqual(
      document.blocks.find((b) => b.id === "canvas.sketch"),
      doc.blocks[1],
    );
    assert.equal(
      (document.blocks.find((b) => b.id === "text.mac") as { source: string })
        .source,
      "Edited on Duo",
    );
    await mac.request("sync");
    const reopened: typeof doc = await mac.ui("snapshot");
    const note = reopened.notes.find((n) => n.title === "From Duo")!;
    assert.equal(note.parentId, "note.mac");
    const parent = reopened.notes.find(n => n.id === "note.mac")!;
    assert.deepEqual(parent.collection, doc.notes[0].collection);
    const inline = reopened.blocks.find(b => b.id === parent.indexView);
    assert(inline?.type === "markdown" && inline.source === "" && inline.collection?.active === "table");
    const paragraph = reopened.blocks.find(b => b.type === "markdown" && b.source === "After the images");
    assert(paragraph);
    assert.deepEqual(parent.blocks, [
      "text.mac", inline.id, "canvas.sketch", "picture.png", "picture.svg", paragraph.id, "file.ref", "trip",
    ]);
    const tripBlock = reopened.blocks.find(b => b.id === "trip");
    assert(tripBlock?.type === "markdown" && tripBlock.records);
    assert.equal(tripBlock.collection?.name, "行前准备");
    assert.equal(tripBlock.source, recordSource(tripBlock.records));
    assert.equal(tripBlock.records.rows.length, 3);
    assert.deepEqual(tripBlock.records.rows[1], trip.rows[1]);
    assert.match(tripBlock.source, /08:40/);
    assert.match(tripBlock.source, /返程/);
    function checkImageRow(snapshot: typeof doc) {
      for (const picture of doc.blocks.filter(b => b.id.startsWith("picture."))) {
        assert.deepEqual(snapshot.blocks.find(b => b.id === picture.id), {
          ...picture, imageWidth: 50, imageAlign: "right",
          ...(picture.type === "image" ? { caption: "Diagram on Duo" } : {}),
        });
      }
    }
    checkImageRow(reopened);
    const original = doc.notes[0].properties!;
    assert.deepEqual(reopened.notes.find(n => n.id === "note.mac")?.properties,
      [original[0], { ...original[1], value: "完成" }, original[2]]);
    assert.deepEqual(note.properties, [{ ...original[2], value: ["B", "A"] }]);
    const block = reopened.blocks.find((b) => b.id === note.blocks[0]);
    assert(block?.type === "markdown" && block.source === "Created on Duo");
    await mac.ui("edit", { block: block.id, text: "Edited on Mac" });
    await mac.request("sync");
    await waitFor((d) =>
      d.notes.some((n) => n.title === "Duo received Mac edit"),
    );
    await mac.request("sync");
    await mac.ui("edit", { block: block.id, text: "Concurrent Mac edit" });
    await mac.request("sync");
    assert.equal(await done, 0, "Simulator sync tests failed");
    const final = documentFromSync((await api.snapshot(space.id)).records, 1)!;
    assert.deepEqual(final.notes.map((n) => n.id).sort(), expectedNotes);
    assert.deepEqual(
      final.blocks.find((b) => b.type === "canvas"),
      doc.blocks[1],
    );
    assert.deepEqual(final.assets, doc.assets);
    checkImageRow(final);
    assert.deepEqual(final.blocks.find(b => b.id === paragraph.id), paragraph);
    assert.deepEqual(
      final.blocks.find((b) => b.id === "file.ref"),
      doc.blocks[2],
    );
    assert.deepEqual(await api.download(space.id, digest, pdf.length), pdf);
    await mac.request("sync");
    assert.deepEqual(
      (await mac.ui("snapshot")).notes.map((n: { id: string }) => n.id).sort(),
      expectedNotes,
    );
    console.log(
      "PASS: iPhone Duo ↔ isolated Electron desktop, durable pending edits, nested canvas and attachment, stale writes, deletion and logout",
    );
  } finally {
    if (run.exitCode === null) run.kill("SIGTERM");
  }
} finally {
  await mac.stop();
}
