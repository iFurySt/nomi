import assert from "node:assert/strict";
import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { launchSyncDesktop, until } from "./fixtures/sync-test-desktop.mjs";

const output = process.env.NOMI_SYNC_TEST_OUTPUT;
const url = process.env.NOMI_SYNC_TEST_URL;
const password = process.env.NOMI_SYNC_TEST_PASSWORD;
assert(
  output && password && /^http:\/\/127\.0\.0\.1:\d+$/.test(url),
  "Use check-sync-package.mjs --account with an isolated server.",
);
const victim = "test@example.invalid";
const other = "second@example.invalid";
const device = await launchSyncDesktop(output, "account");
const evaluate = (source) => device.ui("eval", { source });
const click = (selector) =>
  evaluate(
    "document.querySelector(" + JSON.stringify(selector) + ").click();true",
  );
const wait = (source) => until(() => evaluate(source), source);
const login = (email) =>
  device.request("login", { server: url + "/api", email, password });
const cache = join(device.folder, "profile", "cloud-sync", "bindings");
const dialog = '[role="dialog"]';
try {
  await evaluate(
    "localStorage.setItem('nomi.app-language','en');window.dispatchEvent(new StorageEvent('storage',{key:'nomi.app-language'}));location.hash='/settings/general';true",
  );
  await wait("!!document.querySelector('a[href=\"#/settings/account\"]')");
  await click('a[href="#/settings/account"]');
  await wait(
    "document.querySelector('.settings-content').textContent.includes('Sign in from the account menu')",
  );
  assert.equal(
    await evaluate("!!document.querySelector('.account-delete')"),
    false,
  );
  const keep = await login(other);
  await device.request("bind", { mode: "upload" });
  const otherCaches = await readdir(cache);
  assert.equal(otherCaches.length, 1);
  const current = await login(victim);
  await device.request("bind", { mode: "upload", confirmed: true });
  assert.equal((await readdir(cache)).length, 2);
  const local = await device.ui("snapshot");
  await assert.rejects(
    device.request("deleteAccount", {
      sessionId: keep.account.sessionId,
      confirm: "DELETE",
    }),
  );
  await assert.rejects(
    device.request("deleteAccount", { sessionId: current.account.sessionId }),
  );
  const secondSession = await fetch(url + "/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: victim,
      password,
      deviceId: "device.second",
      deviceName: "Second test device",
    }),
  });
  assert.equal(secondSession.ok, true);
  const { token } = await secondSession.json();
  const me = () =>
    fetch(url + "/v1/me", { headers: { Authorization: "Bearer " + token } });
  assert.equal((await me()).ok, true);
  await evaluate(
    "window.dispatchEvent(new Event('nomi-account-changed'));true",
  );
  await wait(
    "document.querySelector('.account-email')?.textContent==='test@example.invalid'",
  );
  await device.ui("capture", { path: join(output, "account-settings.png") });
  await click(".account-settings .account-delete");
  await wait("document.activeElement?.matches('[data-cancel]')");
  assert.ok(
    (
      await evaluate("document.querySelector('[role=dialog]').textContent")
    ).includes(victim),
  );
  await click("[data-cancel]");
  await wait("!document.querySelector('[role=dialog]')");
  assert.equal((await me()).ok, true);
  await click(".account-settings .account-delete");
  await device.ui("failNextDeletion");
  await click(dialog + " .account-delete");
  await wait("!!document.querySelector('[role=dialog] [role=alert]')");
  assert.equal((await device.request("status")).account.email, victim);
  assert.equal((await me()).ok, true);
  await click(dialog + " .account-delete");
  await wait(
    "document.querySelector('.settings-content').textContent.includes('Your Nomi account has been deleted.')",
  );
  assert.equal((await me()).status, 401);
  assert.equal((await device.request("status")).enabled, false);
  assert.equal((await device.request("status")).account, undefined);
  assert.deepEqual(await readdir(cache), otherCaches);
  await device.stop();
  await device.launch();
  assert.equal((await device.request("status")).account, undefined);
  assert.deepEqual(await device.ui("snapshot"), local);
  await assert.rejects(login(victim));
  const next = await login(other);
  assert.equal(next.account.email, other);
  assert.equal(next.confirmAccountMerge, true);
  await assert.rejects(device.request("bind", { mode: "upload" }));
  await writeFile(
    join(output, "account-report.json"),
    JSON.stringify({
      cancel: true,
      staleConfirmationRejected: true,
      retry: true,
      deleted: true,
      otherSessionRevoked: true,
      otherAccountPreserved: true,
      localNotesPreserved: true,
    }),
  );
  console.log(
    "Desktop account deletion passed with isolated accounts and local notes.",
  );
} finally {
  await device.stop();
}
