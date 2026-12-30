import { writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";
import { launchSyncDesktop, until } from "./fixtures/sync-test-desktop.mjs";

const output = process.env.NOMI_SYNC_TEST_OUTPUT,
  url = process.env.NOMI_SYNC_TEST_URL,
  password = process.env.NOMI_SYNC_TEST_PASSWORD;
assert(
  output && url && password,
  "Run node scripts/check-sync-package.mjs --desktop",
);
const devices = [];
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function device(name) {
  const instance = await launchSyncDesktop(output, name);
  devices.push(instance);
  return instance;
}
const successes = [];
try {
  const a = await device("mac-a"),
    b = await device("mac-b");
  assert.equal((await a.request("status")).enabled, false);
  assert.equal((await b.request("status")).account, undefined);
  const closeAccount = async (d) => {
    await d.ui("eval", {
      source:
        "document.querySelector('[role=menu]')?.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true",
    });
  };
  const openAccount = async (d) => {
    if (
      await d.ui("eval", {
        source: "!!document.querySelector('.workspace-menu-identity')",
      })
    )
      return;
    await d.ui("eval", {
      source: `document.querySelector('[aria-label="Account menu"]').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerType:'mouse'}));true`,
    });
    await until(
      () =>
        d.ui("eval", {
          source: "!!document.querySelector('.workspace-menu-identity')",
        }),
      "account menu",
    );
  };
  const navigate = async (d, section) => {
    if (section === "account") return openAccount(d);
    await closeAccount(d);
    await d.ui("eval", {
      source: `location.hash='#/settings/${section}';true`,
    });
    await until(
      () =>
        d.ui("eval", {
          source: `document.querySelector('.settings-content > h1')?.textContent==='Cloud Sync'`,
        }),
      "settings route",
    );
  };
  const click = (d, text) =>
    until(
      () =>
        d.ui("eval", {
          source: `(()=>{const el=[...document.querySelectorAll('[role=menuitem]'),...document.querySelectorAll('button')].find(b=>b.textContent===${JSON.stringify(text)}); if(!el || el.disabled) return false; el.click();return true})()`,
        }),
      "click " + text,
    );
  const fill = (d, values) =>
    d.ui("eval", {
      source: `(()=>{for(const [name,value] of Object.entries(${JSON.stringify(values)})){const input=document.querySelector('[aria-label="'+name+'"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));}return true})()`,
    });
  const signIn = async (d, alreadyStarted = false) => {
    if (!alreadyStarted)
      await d.ui("eval", {
        source:
          "void window.nomiDesktop.requestSync('signIn').then(()=>window.dispatchEvent(new Event('nomi-account-changed')));true",
      });
    await until(() => d.ui("browserURL"), "browser login URL");
    await d.ui("webOpen");
    assert.equal(
      await d.ui("webEval", {
        source: "getComputedStyle(document.querySelector('main')).maxWidth",
      }),
      "340px",
    );
    await d.ui("webEval", {
      source: `document.querySelector('[name=email]').value='test@example.invalid';document.querySelector('[name=password]').value=${JSON.stringify(password)};document.querySelector('form').requestSubmit();true`,
    });
    await until(
      () =>
        d.ui("webEval", {
          source:
            "!!document.querySelector('a[href=\"nomi-dev://account/complete\"]')",
        }),
      "browser approved",
    );
    await until(() => d.ui("appReturn"), "automatic app return");
    await until(
      async () => !(await d.request("status")).signingIn,
      "claim completed",
    );
    await d.ui("webClose");
  };
  await navigate(a, "sync");
  await until(
    () =>
      a.ui("eval", {
        source:
          "!document.querySelector('[aria-label=\"Base URL\"]')?.disabled",
      }),
    "server settings",
  );
  assert.equal(
    await a.ui("eval", {
      source: "document.querySelector('[aria-label=\"Base URL\"]').value",
    }),
    "https://nomi.ifuryst.com",
  );
  assert.equal(
    await a.ui("eval", {
      source: "document.querySelectorAll('.settings-content input').length",
    }),
    1,
  );
  assert.equal(
    await a.ui("eval", {
      source: "!!document.querySelector('input[type=password]')",
    }),
    false,
  );
  await fill(a, { "Base URL": url + "/" });
  await a.ui("eval", {
    source:
      "document.querySelector('.cloud-sync-settings form').requestSubmit();true",
  });
  await until(
    async () => (await a.request("status")).server === url,
    "persist URL",
  );
  await until(
    () =>
      a.ui("eval", {
        source:
          "document.querySelector('.cloud-sync-settings form')?.getAttribute('aria-busy')==='false'",
      }),
    "configuration saved",
  );
  await assert.rejects(
    a.request("configure", { server: "http://example.invalid" }),
    /HTTPS/,
  );
  await assert.rejects(
    a.request("configure", { server: "https://user:pass@example.invalid" }),
  );
  // An unreachable server should leave the normal sign-in entry available.
  await a.request("configure", { server: "http://127.0.0.1:1" });
  await openAccount(a);
  await click(a, "Sign in to Nomi");
  await until(
    () =>
      a.ui("eval", {
        source:
          "document.querySelector('.toast.visible')?.textContent.includes('Couldn’t reach the sync server')",
      }),
    "connection failure toast",
  );
  assert.equal(
    await a.ui("eval", { source: "!!document.querySelector('[role=dialog]')" }),
    false,
  );
  await a.request("configure", { server: url });
  await a.stop();
  await a.launch();
  assert.equal((await a.request("status")).server, url);
  await navigate(a, "sync");
  await a.ui("capture", { path: join(output, "cloud-sync-config.png") });
  await a.ui("eval", {
    source:
      "document.querySelector('[aria-label=\"Account menu\"]').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerType:'mouse'}));true",
  });
  await until(
    () =>
      a.ui("eval", {
        source: "!!document.querySelector('.workspace-menu-identity')",
      }),
    "profile menu",
  );
  assert.equal(
    await a.ui("eval", {
      source:
        "document.querySelector('.workspace-menu-identity').textContent.includes('ChatGPT')",
    }),
    false,
  );
  await a.ui("eval", {
    source: "document.querySelector('.workspace-menu-identity').click();true",
  });
  assert.equal(
    await a.ui("eval", {
      source: "location.hash === '#/settings/account'",
    }),
    false,
  );
  const originalPage = await until(
    () => a.ui("browserURL"),
    "first login page",
  );
  await openAccount(a);
  assert.equal(
    await a.ui("eval", {
      source:
        "document.querySelector('.workspace-menu-identity').textContent.trim()",
    }),
    "Sign in to Nomi",
  );
  assert.equal(
    await a.ui("eval", {
      source:
        "/Cancel sign-in|Signing in/.test(document.querySelector('[role=menu]').textContent)",
    }),
    false,
  );
  await click(a, "Sign in to Nomi");
  await until(
    async () => (await a.ui("browserOpens")) === 2,
    "reopen login page",
  );
  assert.equal(await a.ui("browserURL"), originalPage);
  await a.ui("online", { online: false });
  await signIn(a, true);
  assert.equal((await a.request("status")).binding, undefined);
  await a.ui("eval", { source: "location.hash='#/notes';true" });
  await a.ui("online", { online: true });
  await until(
    async () => !!(await a.request("status")).binding,
    "automatic first sync",
  );
  assert.equal((await a.request("spaces")).length, 1);
  await assert.rejects(
    a.request("configure", { server: "https://example.invalid/api" }),
    /退出登录/,
  );
  assert.equal((await a.request("status")).server, url);
  await a.request("sync");
  const space = (await a.request("status")).binding.space;
  await b.request("configure", { server: url });
  await b.ui("online", { online: false });
  await b.request("login", {
    server: url + "/api",
    email: "test@example.invalid",
    password,
  });
  assert.equal((await b.request("status")).binding, undefined);
  await b.stop();
  await b.launch();
  await until(
    async () => (await b.request("status")).binding?.space === space,
    "automatic existing documents connection",
  );
  assert.equal(
    await b.ui("eval", { source: "!!document.querySelector('[role=dialog]')" }),
    false,
  );
  await b.request("sync");
  await a.request("sync");
  for (const client of [a, b]) {
    const doc = await client.ui("snapshot");
    assert(doc.notes.some((n) => n.id === "note.offline"));
    assert.equal(
      doc.blocks.find((b) => b.id === "text.offline")?.source,
      "Written before sign-in",
    );
  }
  successes.push(
    "Base URL persists and validates; profile opens Nomi account; login automatically connects new or existing documents; changing servers while signed in is rejected",
  );
  // More than one collection needs a choice; cancel leaves the local library untouched.
  const login = await (
    await fetch(url + "/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "test@example.invalid",
        password,
        deviceId: "setup-check",
        deviceName: "Setup check",
      }),
    })
  ).json();
  const headers = {
    "Content-Type": "application/json",
    Authorization: "Bearer " + login.token,
  };
  assert.equal(
    (
      await fetch(url + "/v1/spaces", {
        method: "POST",
        headers,
        body: JSON.stringify({ name: "Another collection" }),
      })
    ).status,
    200,
  );
  await fetch(url + "/v1/sessions/" + login.sessionId, {
    method: "DELETE",
    headers,
  });
  const c = await device("mac-c");
  await c.request("configure", { server: url });
  await signIn(c);
  await until(
    () =>
      c.ui("eval", {
        source: "!!document.querySelector('[aria-label=\"Cloud documents\"]')",
      }),
    "multiple documents",
  );
  assert.equal(
    await c.ui("eval", {
      source:
        "[...document.querySelectorAll('button,[role=menuitem]')].find(b=>b.textContent==='Continue').disabled",
    }),
    true,
  );
  const beforeCancel = await c.ui("snapshot");
  await click(c, "Cancel");
  assert.equal((await c.request("status")).binding, undefined);
  assert.deepEqual((await c.ui("snapshot")).blocks, beforeCancel.blocks);
  await openAccount(c);
  const menuText = () =>
    c.ui("eval", {
      source: "document.querySelector('.workspace-menu').textContent",
    });
  const signedInMenu = await menuText();
  assert.match(signedInMenu, /test@example\.invalid/);
  assert.match(signedInMenu, /Log out/);
  assert.doesNotMatch(signedInMenu, /Continue sign-in|Sign in to Nomi/);
  await navigate(c, "sync");
  await click(c, "Choose cloud library");
  await until(
    () =>
      c.ui("eval", {
        source: "!!document.querySelector('[aria-label=\"Cloud documents\"]')",
      }),
    "reopen selection",
  );
  await c.ui("eval", {
    source: `(()=>{const el=document.querySelector('[aria-label="Cloud documents"]');el.value=${JSON.stringify(space)};el.dispatchEvent(new Event('change',{bubbles:true}));return true})()`,
  });
  await click(c, "Continue");
  await until(
    async () => (await c.request("status")).binding?.space === space,
    "selected connection",
  );
  const deviceList = await a.request("sessions");
  assert.equal(deviceList.filter((d) => d.current).length, 1);
  await a.request("revoke", {
    id: deviceList.find((d) => d.deviceName.includes("mac-c")).id,
  });
  await c.request("sync");
  assert.equal((await c.request("status")).phase, "auth");
  await openAccount(c);
  await until(
    () =>
      c.ui("eval", {
        source:
          "document.querySelector('.workspace-menu-identity')?.textContent.includes('Sign in')",
      }),
    "expired session menu",
  );
  assert.doesNotMatch(await menuText(), /Log out|Continue sign-in/);
  const expiredNotes = (await c.ui("snapshot")).blocks;
  await c.request("configure", { server: "https://example.invalid/api" });
  assert.equal((await c.request("status")).account, undefined);
  assert.deepEqual((await c.ui("snapshot")).blocks, expiredNotes);
  await c.request("configure", { server: url });
  const previousOpens = await c.ui("browserOpens");
  await click(c, "Sign in to Nomi");
  await until(
    async () => (await c.ui("browserOpens")) > previousOpens,
    "fresh sign-in",
  );
  await signIn(c, true);
  await until(
    async () => (await c.request("status")).phase !== "auth",
    "signed in again",
  );
  await openAccount(c);
  await click(c, "Log out");
  await until(async () => !(await c.request("status")).account, "signed out");
  assert.equal((await c.request("status")).server, url);
  await until(
    () => c.request("configure", { server: "https://example.invalid/api" }),
    "configure after logout completes",
  );
  await c.stop();
  successes.push(
    "cancelling collection selection preserves login and notes; Cloud Sync settings reopens the library chooser; expired credentials permit a server change and fresh sign-in; the menu can log out",
  );
  await b.ui("online", { online: false });
  const beforeInput = await b.ui("syncTransfers");
  await b.ui("eval", {
    source:
      'window.dispatchEvent(new CompositionEvent("compositionstart"));true',
  });
  await a.ui("edit", {
    block: "text.one",
    text: "# 双端同步\n\n来自 A 的改动。",
  });
  await a.request("sync");
  await b.ui("online", { online: true });
  await until(
    async () => (await b.ui("syncTransfers")).checks > beforeInput.checks,
    "remote preflight during IME",
  );
  await until(
    async () => (await b.request("status")).phase !== "syncing",
    "deferred remote apply",
  );
  assert.equal((await b.ui("syncTransfers")).applies, beforeInput.applies);
  assert.equal((await b.request("status")).error, undefined);
  await b.ui("eval", {
    source: 'window.dispatchEvent(new CompositionEvent("compositionend"));true',
  });
  await until(
    async () =>
      (await b.ui("snapshot")).blocks
        .find((b) => b.id === "text.one")
        .source.includes("来自 A"),
    "background retry after composition",
  );
  successes.push(
    "active IME defers remote transfer and automatically resumes without a sync error",
  );
  successes.push(
    "real renderer transaction applies remote content and native packages persist",
  );
  await a.ui("online", { online: false });
  await b.ui("online", { online: false });
  await a.ui("edit", { block: "text.one", text: "A 离线编辑第一块" });
  await b.ui("edit", { block: "text.two", text: "B 离线编辑第二块" });
  await a.ui("online", { online: true });
  await until(async () => {
    await a.request("sync");
    return (await a.request("status")).phase === "ready";
  }, "A push");
  await b.ui("online", { online: true });
  await until(async () => {
    await b.request("sync");
    return (await b.request("status")).phase === "ready";
  }, "B merge");
  await a.request("sync");
  assert.equal(
    (await a.ui("snapshot")).blocks.find((b) => b.id === "text.two").source,
    "B 离线编辑第二块",
  );
  assert.equal(
    (await b.ui("snapshot")).blocks.find((b) => b.id === "text.one").source,
    "A 离线编辑第一块",
  );
  successes.push(
    "offline independent edits automatically merge across isolated Electron processes",
  );
  await a.ui("eval", { source: "location.hash='#/notes?note=note.sync';true" });
  await until(
    () => a.ui("eval", { source: "!!document.querySelector('.notes-scroll')" }),
    "notes undo surface",
  );
  const beforeUndo = await a.ui("snapshot");
  const undo = () =>
    a.ui("eval", {
      source:
        "document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'z',metaKey:true,bubbles:true,cancelable:true}));true",
    });
  await undo();
  await delay(100);
  assert.deepEqual((await a.ui("snapshot")).blocks, beforeUndo.blocks);
  await a.ui("edit", { block: "text.two", text: "可撤销的新输入" });
  await undo();
  await until(
    async () =>
      (await a.ui("snapshot")).blocks.find((b) => b.id === "text.two")
        .source === "B 离线编辑第二块",
    "new local undo",
  );
  await writeFile(
    join(a.folder, "library", "文稿", "同步测试.nomi", "text", "text.two.md"),
    "来自外部文件的修改",
  );
  await until(
    async () =>
      (await a.ui("snapshot")).blocks.find((b) => b.id === "text.two")
        .source === "来自外部文件的修改",
    "external file readback",
  );
  await a.request("sync");
  await b.request("sync");
  assert.equal(
    (await b.ui("snapshot")).blocks.find((b) => b.id === "text.two").source,
    "来自外部文件的修改",
  );
  successes.push(
    "remote apply clears stale whole-document Undo, new edits remain undoable, and external Markdown edits synchronize",
  );
  await a.ui("online", { online: false });
  await b.ui("online", { online: false });
  await a.ui("edit", { block: "text.one", text: "同块 A 修改" });
  await b.ui("edit", { block: "text.one", text: "同块 B 修改" });
  await a.ui("online", { online: true });
  await until(async () => {
    await a.request("sync");
    return (await a.request("status")).phase === "ready";
  }, "A competing push");
  await b.ui("online", { online: true });
  await until(async () => {
    await b.request("sync");
    return (await b.request("status")).conflicts > 0;
  }, "same-block conflict");
  await b.ui("eval", { source: "location.hash='#/settings/diagnostics';true" });
  await until(() => b.ui("eval", {
    source: "!!document.querySelector('.diagnosis [data-send-report]')",
  }), "ready to send");
  assert.equal(await b.ui("eval", {
    source: "document.querySelectorAll('.diagnosis button').length",
  }), 1);
  await b.ui("eval", {source:"document.querySelector('.diagnosis-more > summary').click();true"});
  const preview = await until(
    () =>
      b.ui("eval", {
        source: "document.querySelector('.diagnosis pre')?.textContent",
      }),
    "diagnostic preview",
  );
  assert.doesNotMatch(
    preview,
    /同块|text\.one|note\.sync|example.invalid|127\.0\.0\.1|sessionId|token/,
  );
  const report = JSON.parse(preview);
  assert.equal(report.version, "0.8.0");
  assert.ok(
    report.items.some(
      (i) =>
        i.kind === "block" &&
        i.reason === "text" &&
        i.base > 0 &&
        i.remote > i.base,
    ),
  );
  assert.ok(report.events.some((e) => e.event === "conflict.text"));
  await click(b, "Save report");
  const exported = await until(
    async () =>
      JSON.parse(await readFile(join(b.folder, "export.json"), "utf8")),
    "diagnostic export",
  );
  assert.deepEqual(exported, report);
  await click(b, "Send report");
  const id = await until(
    () =>
      b.ui("eval", {
        source: "document.querySelector('[data-report-id]')?.textContent",
      }),
    "diagnostic ID",
  );
  assert.match(id, /^NOMI-[A-Z2-7]{16}$/);
  await writeFile(
    join(output, "diagnostic-receipt.json"),
    JSON.stringify({ id, report }),
  );
  assert.equal(await b.ui("eval", {
    source: "document.querySelector('.diagnosis').innerText.includes('Copy ID') && !document.querySelector('.diagnosis-more').open && !document.querySelector('[data-send-report]')",
  }),true);
  await b.ui("capture", { path: join(output, "diagnostics.png") });
  await b.ui("eval", {
    source:
      "document.documentElement.dataset.theme='dark';document.querySelector('.diagnosis details').open=true;true",
  });
  await until(() => b.ui("eval", {
    source: "!!document.querySelector('.diagnosis-more details')",
  }), "more diagnostic options");
  await b.ui("eval", {source:"document.querySelector('.diagnosis-more details summary').click();true"});
  await b.ui("capture", {
    path: join(output, "diagnostics-narrow.png"),
    width: 420,
    height: 900,
  });
  assert.ok(
    await b.ui("eval", {
      source:
        "document.documentElement.scrollWidth<=innerWidth && document.querySelector('.diagnosis').getBoundingClientRect().right<=innerWidth",
    }),
  );
  await b.ui("eval", {
    source: "document.documentElement.dataset.theme='light';true",
  });
  await b.ui("capture", {
    path: join(output, "diagnostics-preview.png"),
    width: 1200,
    height: 850,
  });
  await click(b, "Enable for 30 minutes");
  await click(b, "Stop logging details");
  await click(b, "Clear local logs");
  await click(b, "Clear logs?");
  await until(
    () =>
      b.ui("eval", {
        source:
          "JSON.parse(document.querySelector('.diagnosis pre').textContent).events.length===0",
      }),
    "cleared diagnostic events",
  );
  assert.ok((await b.request("status")).conflicts);
  successes.push(
    "diagnostic export, explicit upload, report ID, detailed logging and clear preserve the conflict",
  );
  await openAccount(b);
  assert.equal(
    await b.ui("eval", {
      source:
        "!document.querySelector('[role=dialog]') && !document.querySelector('[role=menu]').innerText.includes('Review changes')",
    }),
    true,
  );
  await navigate(b, "sync");
  assert.equal(
    await b.ui("eval", {
      source:
        "document.querySelector('.cloud-sync-settings').innerText.includes('Sync conflicts')",
    }),
    false,
  );
  await b.ui("eval", { source: "location.hash='#/notes?note=note.sync';true" });
  await click(b, "Compare versions");
  await until(
    () =>
      b.ui("eval", {
        source:
          "!document.querySelector('[role=dialog]') && document.querySelector('.note-sync-review')?.innerText.includes('同块 A 修改') && document.body.innerText.includes('同块 B 修改')",
      }),
    "both versions",
  );
  await b.ui("capture", { path: join(output, "sync-conflict.png") });
  const reviewUI = (source) => b.ui("eval", { source });
  assert.ok(
    await reviewUI(
      "document.querySelector('.review-apply').disabled && !!document.querySelector('.review-line mark')",
    ),
  );
  await reviewUI(
    "document.querySelector('.note-sync-review [data-side=local]').click();true",
  );
  assert.ok((await b.request("status")).conflicts);
  await reviewUI(
    "document.querySelector('.note-sync-review header button').click();true",
  );
  await reviewUI(
    "document.querySelector('.note-sync-list button').click();true",
  );
  await until(
    () => reviewUI("!!document.querySelector('.review-apply')?.disabled"),
    "review stays pending after dismissal",
  );
  await reviewUI(
    "document.documentElement.dataset.theme='dark';document.querySelector('.note-sync-review [data-side=remote]').click();true",
  );
  await b.ui("capture", {
    width: 500,
    height: 750,
    path: join(output, "sync-conflict-dark.png"),
  });
  assert.ok(
    await reviewUI(
      "document.querySelector('.note-sync-review').scrollWidth<=document.querySelector('.note-sync-review').clientWidth && document.querySelector('.note-sync-review [data-side=remote]').ariaPressed==='true'",
    ),
  );
  await reviewUI(
    "document.documentElement.dataset.theme='light';document.querySelector('.review-apply').click();true",
  );
  const previewReady = () =>
    reviewUI(
      "document.querySelector('.merge-dialog .writing-article .canvas-markdown')?.innerText.includes('同块 A 修改')",
    );
  await until(previewReady, "real manuscript preview");
  await b.ui("capture", { path: join(output, "sync-preview.png") });
  await reviewUI(
    "document.querySelector('.merge-toolbar button').click();true",
  );
  await until(
    () =>
      reviewUI(
        "!document.querySelector('.merge-dialog') && !document.querySelector('.merge-card').disabled",
      ),
    "back retains choices",
  );
  assert.ok((await b.request("status")).conflicts);
  await reviewUI("document.querySelector('.merge-card').click();true");
  await until(previewReady, "second preview");
  await reviewUI("document.querySelector('.merge-confirm').click();true");
  await until(
    async () => !(await b.request("status")).conflicts,
    "UI conflict resolution",
  );
  assert.equal(
    (await b.ui("snapshot")).blocks.find((b) => b.id === "text.one").source,
    "同块 A 修改",
  );
  await until(
    () => reviewUI("!!document.querySelector('.toast-undo')"),
    "review undo",
  );
  await reviewUI("document.querySelector('.toast-undo').click();true");
  await until(
    () => reviewUI("!!document.querySelector('.note-sync-list button')"),
    "undo restores review",
  );
  assert.equal(
    (await b.ui("snapshot")).blocks.find((x) => x.id === "text.one").source,
    "同块 B 修改",
  );
  await reviewUI(
    "document.querySelector('.note-sync-list button').click();true",
  );
  await until(
    () => reviewUI("!!document.querySelector('.review-apply')"),
    "reopened review",
  );
  await reviewUI(
    "document.querySelector('.note-sync-review [data-side=remote]').click();true",
  );
  await reviewUI("document.querySelector('.review-apply').click();true");
  await until(previewReady, "preview after undo");
  await reviewUI("document.querySelector('.merge-confirm').click();true");
  await until(
    async () => !(await b.request("status")).conflicts,
    "confirmed after undo",
  );
  successes.push(
    "same-block conflict retains both sides and actual UI resolves reviewed versions",
  );
  const beforeHistory = await a.ui("snapshot");
  const historyUI = (source) => a.ui("eval", { source });
  await historyUI(
    "document.querySelector('.notes-page-menu').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerType:'mouse'}));true",
  );
  await click(a, "Version history");
  await until(
    () =>
      historyUI(
        "document.querySelector('.history-added')?.innerText.includes('同块 A 修改') && document.querySelector('.history-removed')?.innerText.includes('A 离线编辑第一块')",
      ),
    "latest cloud diff",
  );
  await a.ui("capture", { path: join(output, "history-light.png") });
  await historyUI(
    "document.querySelectorAll('.history-layout nav button')[1].click();true",
  );
  await until(
    () =>
      historyUI(
        "document.querySelector('.history-added')?.innerText.includes('来自外部文件的修改') && !!document.querySelector('.history-body del') && !!document.querySelector('.history-body ins')",
      ),
    "older cloud diff",
  );
  await historyUI("document.documentElement.dataset.theme='dark';true");
  await a.ui("capture", {
    width: 390,
    height: 700,
    path: join(output, "history-dark.png"),
  });
  assert.ok(
    await historyUI(
      "document.querySelector('.note-history').scrollWidth<=document.querySelector('.note-history').clientWidth",
    ),
  );
  await historyUI(
    "document.documentElement.dataset.theme='light';document.querySelector('.note-history [data-close]').click();true",
  );
  await until(
    () => historyUI("!document.querySelector('.note-history')"),
    "close history",
  );
  assert.deepEqual(await a.ui("snapshot"), beforeHistory);
  successes.push(
    "note history menu, consecutive version diffs, narrow dark layout and read-only close",
  );
  const historyItems = await a.request("historyItems");
  const history = await a.request("history", { id: "text.two" });
  assert.equal(
    history.find((v) => v.version === 1).data.source,
    "另一段文字。",
  );
  await a.request("restore", {
    id: "text.two",
    version: 1,
    expectedVersion: historyItems.blocks.find((b) => b.id === "text.two")
      .version,
    noteId: "note.sync",
  });
  await until(async () => {
    await a.request("sync");
    return (
      (await a.ui("snapshot")).blocks.find((b) => b.id === "text.two")
        .source === "另一段文字。"
    );
  }, "history restore");
  await b.request("sync");
  assert.equal(
    (await b.ui("snapshot")).blocks.find((b) => b.id === "text.two").source,
    "另一段文字。",
  );
  successes.push(
    "history API still restores a previous block as a new synchronized version without an account-panel entry",
  );
  await a.ui("loseAck");
  await a.ui("edit", { block: "text.one", text: "服务端成功但确认丢失" });
  await a.request("sync");
  assert.equal((await a.request("status")).phase, "error");
  await a.ui("edit", { block: "text.one", text: "恢复后新输入" });
  await a.stop();
  await a.launch();
  await until(async () => {
    await a.request("sync");
    return (await a.request("status")).phase === "ready";
  }, "replay lost acknowledgement");
  await b.request("sync");
  assert.equal(
    (await b.ui("snapshot")).blocks.find((b) => b.id === "text.one").source,
    "恢复后新输入",
  );
  const old = await a.request("history", { id: "text.one" });
  assert.equal(
    old.filter((r) => r.data?.source === "服务端成功但确认丢失").length,
    1,
  );
  successes.push(
    "real successful commit with lost response, newer input and process restart replay without duplicates",
  );
  const sessions = await a.request("sessions"),
    deviceB = sessions.find((s) => s.deviceName.includes("mac-b"));
  assert(deviceB);
  await a.request("revoke", { id: deviceB.id });
  await b.request("sync");
  assert.equal((await b.request("status")).phase, "auth");
  await b.ui("edit", { block: "text.two", text: "登录过期仍可编辑" });
  await a.ui("edit", { block: "text.one", text: "另一台设备的新内容" });
  await a.request("sync");
  await signIn(b);
  await b.request("sync");
  await a.request("sync");
  for (const device of [a, b]) {
    const { blocks } = await device.ui("snapshot");
    assert.equal(
      blocks.find((b) => b.id === "text.two").source,
      "登录过期仍可编辑",
    );
    assert.equal(
      blocks.find((b) => b.id === "text.one").source,
      "另一台设备的新内容",
    );
  }
  successes.push(
    "device revocation pauses sync while local editing survives; reauthentication resumes the same binding",
  );
  await b.stop();
  await b.launch();
  assert.equal(
    (await b.ui("snapshot")).blocks.find((b) => b.id === "text.one").source,
    "另一台设备的新内容",
  );
  assert((await b.request("status")).account);
  await b.ui("online", { online: false });
  await b.request("enabled", { enabled: false });
  await b.ui("edit", { block: "text.two", text: "同步关闭仍可写入" });
  await b.stop();
  await b.launch();
  assert.equal(
    (await b.ui("snapshot")).blocks.find((b) => b.id === "text.two").source,
    "同步关闭仍可写入",
  );
  await until(
    async () => (await b.request("status")).enabled,
    "resume previously disabled library",
  );
  successes.push(
    "process restart resumes the bound library and preserves edits made offline",
  );
  const deviceRequests = await a.ui("deviceRequests");
  await openAccount(a);
  assert.equal(
    await a.ui("eval", {
      source:
        "!!document.querySelector('[role=dialog]') || !!document.querySelector('.account-device-row')",
    }),
    false,
  );
  assert.equal(
    await a.ui("eval", {
      source:
        "document.querySelector('.workspace-menu-identity').getAttribute('role')",
    }),
    null,
  );
  assert.equal(
    await a.ui("deviceRequests"),
    deviceRequests,
    "opening menu must not fetch devices",
  );
  successes.push(
    "account identity is static; menu has direct Log out with no account dialog, devices or device fetch",
  );
  await a.ui("capture", { path: join(output, "sync-connected.png") });
  await a.ui("eval", {
    source: "document.documentElement.dataset.theme='dark';true",
  });
  await a.ui("capture", {
    path: join(output, "sync-dark-narrow.png"),
    width: 750,
    height: 850,
  });
  const credentials = await readFile(
    join(a.folder, "profile/cloud-sync/account.enc"),
  );
  assert(!credentials.includes(Buffer.from(password)));
  assert(!credentials.includes(Buffer.from("token")));
  const beforeLogout = await a.ui("snapshot");
  await click(a, "Log out");
  await until(
    async () => !(await a.request("status")).account,
    "direct menu logout",
  );
  assert.equal((await a.request("status")).enabled, false);
  assert.deepEqual((await a.ui("snapshot")).blocks, beforeLogout.blocks);
  await openAccount(a);
  await until(
    () =>
      a.ui("eval", {
        source:
          "document.querySelector('.workspace-menu-identity')?.textContent.includes('Sign in to Nomi')",
      }),
    "signed out menu",
  );
  assert.equal(
    await a.ui("eval", {
      source:
        "[...document.querySelectorAll('[role=menuitem]')].some(el=>el.textContent==='Log out')",
    }),
    false,
  );
  successes.push(
    "direct menu logout clears identity and disables sync while preserving local documents",
  );
  await a.request("login", {
    server: url + "/api",
    email: "second@example.invalid",
    password,
  });
  assert.equal((await a.request("status")).confirmAccountMerge, true);
  await assert.rejects(a.request("bind", { mode: "upload" }), /请确认/);
  assert.equal((await a.request("spaces")).length, 0);
  assert.deepEqual((await a.ui("snapshot")).blocks, beforeLogout.blocks);
  successes.push(
    "switching accounts requires explicit confirmation before publishing the local library",
  );
  await writeFile(
    join(output, "desktop-report.json"),
    JSON.stringify(
      { passed: successes, physicalMacs: false, processes: 3, profiles: 3 },
      null,
      2,
    ),
  );
  console.log("PASS: " + successes.join("; "));
} finally {
  await Promise.all(devices.map((d) => d.stop()));
}
