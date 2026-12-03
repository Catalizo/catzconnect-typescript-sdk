// Web push in every state (2.1.0): CatzPushKeyStore (IndexedDB), the
// service worker (catzconnect/push-sw) and CatzPush on the page, with an
// in-memory IndexedDB and a fake ServiceWorkerGlobalScope. Run after build.
import { test } from "node:test";
import assert from "node:assert/strict";
import sodium from "libsodium-wrappers-sumo";
import { FakeIDBFactory } from "./fake-indexeddb.mjs";
import {
  catzPushServiceWorker,
  CatzPushSW,
  CatzPushKeyStore,
  catzPushData,
  safeLink,
  CATZ_PUSH_TAP_MESSAGE,
} from "../dist/push-sw.mjs";
import { CatzPush, CatzPushKeyStore as PageKeyStore, generateDeviceKeys, isSealedPush } from "../dist/push.mjs";

await sodium.ready;
const B64 = sodium.base64_variants.ORIGINAL;
const ORIGIN = "https://app.example.com";
const MSG_ID = "0b9e4c1e-6f3a-4d2b-9c7e-1a2b3c4d5e6f";

/** What the server puts in FCM `data` for a sealed push to `publicKey`. */
function sealedData(publicKey, content, id = MSG_ID) {
  const box = sodium.crypto_box_seal(sodium.from_string(JSON.stringify(content)), sodium.from_base64(publicKey, B64));
  const d = { catz_v: "1", catz_sealed: sodium.to_base64(box, B64) };
  if (id) d.catz_id = id;
  return d;
}

const CONTENT = {
  title: "Order shipped",
  body: "It is on the way",
  data: { order: "A-1042" },
  image: "https://cdn.example.com/box.png",
  link: "/orders/A-1042",
};

function fakeClient(url, focused = false) {
  return {
    url,
    focused,
    focusCalls: 0,
    messages: [],
    async focus() {
      this.focusCalls++;
      return this;
    },
    postMessage(m) {
      this.messages.push(m);
    },
  };
}

function fakeScope(clients = []) {
  const listeners = {};
  const shown = [];
  const opened = [];
  return {
    listeners,
    shown,
    opened,
    clientList: clients,
    addEventListener(type, fn) {
      (listeners[type] ??= []).push(fn);
    },
    registration: {
      scope: ORIGIN + "/",
      async showNotification(title, options) {
        shown.push({ title, options });
      },
    },
    clients: {
      async matchAll(o) {
        assert.equal(o.type, "window");
        assert.equal(o.includeUncontrolled, true);
        return clients;
      },
      async openWindow(url) {
        opened.push(url);
        return null;
      },
    },
  };
}

function pushEvent(body) {
  const waits = [];
  return {
    data: body === undefined ? null : { json: () => (typeof body === "string" ? JSON.parse(body) : body) },
    waitUntil(p) {
      waits.push(p);
    },
    waits,
    done: () => Promise.all(waits),
  };
}

function clickEvent(data) {
  const waits = [];
  const notification = {
    data,
    closed: 0,
    close() {
      this.closed++;
    },
  };
  return { notification, waitUntil: (p) => waits.push(p), waits, done: () => Promise.all(waits) };
}

/** A fresh IndexedDB, key store with stored keys, and a configured service worker. */
async function setup({ clients = [], options, pageOptions, onTapUrl, onClick, storeKeys = true } = {}) {
  const idb = new FakeIDBFactory();
  const keyStore = new CatzPushKeyStore({ indexedDB: idb });
  const keys = await generateDeviceKeys();
  if (storeKeys) await keyStore.save(keys);
  if (pageOptions) await keyStore.saveOptions(pageOptions);
  const scope = fakeScope(clients);
  CatzPushSW.configure({ scope, keyStore, options, onTapUrl, onClick });
  return { idb, keyStore, keys, scope };
}

// ---------------------------------------------------------------- key store

test("CatzPushKeyStore: load / save / loadOrCreate / delete in IndexedDB", async () => {
  const idb = new FakeIDBFactory();
  const store = new CatzPushKeyStore({ indexedDB: idb });
  assert.equal(store.dbName, "catzconnect");
  assert.equal(store.store, "push");
  assert.equal(store.key, "device_keys");
  assert.equal(await store.load(), null);

  const created = await store.loadOrCreate();
  assert.match(created.publicKey, /^[A-Za-z0-9+/]{43}=$/);
  assert.deepEqual(idb.peek("catzconnect", "push", "device_keys"), created);
  assert.deepEqual(await store.loadOrCreate(), created, "a second call keeps the pair");

  // Another context (the service worker) with default settings sees the same pair.
  assert.deepEqual(await new PageKeyStore({ indexedDB: idb }).load(), created);

  const other = await generateDeviceKeys();
  await store.save(other);
  assert.deepEqual(await store.load(), other);
  await assert.rejects(store.save({ publicKey: "x" }), /publicKey and privateKey/);

  await store.delete();
  assert.equal(await store.load(), null);
});

test("CatzPushKeyStore: loadOrCreate keeps a pair another context stored first", async () => {
  const idb = new FakeIDBFactory();
  const a = new CatzPushKeyStore({ indexedDB: idb });
  const b = new CatzPushKeyStore({ indexedDB: idb });
  const [x, y] = await Promise.all([a.loadOrCreate(), b.loadOrCreate()]);
  assert.deepEqual(x, y);
});

test("CatzPushKeyStore: custom store in an existing database is added with an upgrade", async () => {
  const idb = new FakeIDBFactory();
  await new CatzPushKeyStore({ indexedDB: idb }).loadOrCreate();
  const custom = new CatzPushKeyStore({ indexedDB: idb, store: "other", key: "k" });
  const keys = await custom.loadOrCreate();
  assert.equal(idb.dbs.get("catzconnect").version, 2);
  assert.deepEqual(idb.peek("catzconnect", "other", "k"), keys);
});

test("CatzPushKeyStore: display options and pending taps", async () => {
  const idb = new FakeIDBFactory();
  const store = new CatzPushKeyStore({ indexedDB: idb });
  assert.equal(await store.loadOptions(), null);
  await store.saveOptions({ icon: "/i.png", showImages: false, evil: "x", fallbackTitle: 3 });
  assert.deepEqual(await store.loadOptions(), { icon: "/i.png", showImages: false });

  const tap = { type: CATZ_PUSH_TAP_MESSAGE, link: ORIGIN + "/a", data: { a: "1" }, messageId: MSG_ID };
  await store.savePendingTap(tap, 1000);
  assert.deepEqual(await store.takePendingTap(60_000, 2000), tap);
  assert.equal(await store.takePendingTap(60_000, 2000), null, "taken once");
  await store.savePendingTap(tap, 1000);
  assert.equal(await store.takePendingTap(60_000, 1000 + 61_000), null, "stale taps are dropped");
  assert.equal(await store.takePendingTap(60_000, 2000), null, "and deleted");
});

test("CatzPushKeyStore: FCM token for open reports", async () => {
  const store = new CatzPushKeyStore({ indexedDB: new FakeIDBFactory() });
  assert.equal(await store.loadToken(), null);
  await store.saveToken(" fcm-token-123 ");
  assert.equal(await store.loadToken(), "fcm-token-123");
  await assert.rejects(store.saveToken(""), /token is required/);
  await store.deleteToken();
  assert.equal(await store.loadToken(), null);
});

test("CatzPushKeyStore without IndexedDB fails clearly", async () => {
  await assert.rejects(new CatzPushKeyStore().load(), /IndexedDB is not available/);
});

// ------------------------------------------------------------ payload shapes

test("catzPushData accepts the data map, FCM's web push body and Firebase payloads", () => {
  const d = { catz_v: "1", catz_sealed: "AAAA", catz_id: MSG_ID };
  assert.deepEqual(catzPushData(d), d);
  assert.deepEqual(catzPushData({ data: d, from: "123", priority: "high", fcmMessageId: "m1" }), d);
  assert.deepEqual(catzPushData({ notification: { title: "t" }, data: d, from: "1" }), d);
  assert.equal(catzPushData({ data: { hello: "x" } }), null);
  assert.equal(catzPushData({ notification: { title: "plain" } }), null);
  assert.equal(catzPushData({ catz_v: "2", catz_sealed: "AAAA" }), null);
  assert.equal(catzPushData(null), null);
  assert.equal(catzPushData("catz"), null);
  assert.ok(isSealedPush(catzPushData({ data: d })));
});

test("safeLink allows same-origin and https only", () => {
  const base = ORIGIN + "/";
  assert.equal(safeLink("/orders/1", base), ORIGIN + "/orders/1");
  assert.equal(safeLink("https://shop.example.org/x", base), "https://shop.example.org/x");
  assert.equal(safeLink("http://localhost:3000/x", "http://localhost:3000/"), "http://localhost:3000/x");
  assert.equal(safeLink("javascript:alert(1)", base), undefined);
  assert.equal(safeLink(" JavaScript:alert(1)", base), undefined);
  assert.equal(safeLink("data:text/html,<b>x</b>", base), undefined);
  assert.equal(safeLink("http://evil.example.net/", base), undefined);
  assert.equal(safeLink("", base), undefined);
  assert.equal(safeLink(42, base), undefined);
});

// ------------------------------------------------------------ service worker: push

test("push: opens FCM's web body and shows title, body, image, link, tag and icon", async () => {
  const { keys, scope } = await setup({ options: { icon: "/sw-icon.png", badge: "/badge.png" } });
  const data = sealedData(keys.publicKey, CONTENT);
  const e = pushEvent(JSON.stringify({ data, from: "1234", priority: "high", fcmMessageId: "abc" }));
  assert.equal(CatzPushSW.handlePush(e), true);
  assert.equal(e.waits.length, 1, "waitUntil is called synchronously");
  await e.done();
  assert.equal(scope.shown.length, 1);
  const { title, options } = scope.shown[0];
  assert.equal(title, "Order shipped");
  assert.equal(options.body, "It is on the way");
  assert.equal(options.image, "https://cdn.example.com/box.png");
  assert.equal(options.icon, "/sw-icon.png");
  assert.equal(options.badge, "/badge.png");
  assert.equal(options.tag, "catz:" + MSG_ID);
  assert.deepEqual(options.data, { catz: "1", data: { order: "A-1042" }, link: ORIGIN + "/orders/A-1042", messageId: MSG_ID });
  // Nothing readable leaves in clear: the notification shows content only after opening.
  assert.doesNotMatch(JSON.stringify(data), /Order shipped/);
});

test("push: options saved by the page override the service worker's", async () => {
  const { keys, scope } = await setup({ options: { icon: "/sw.png", showImages: true }, pageOptions: { icon: "/page.png", showImages: false } });
  const e = pushEvent({ data: sealedData(keys.publicKey, CONTENT) });
  CatzPushSW.handlePush(e);
  await e.done();
  assert.equal(scope.shown[0].options.icon, "/page.png");
  assert.equal(scope.shown[0].options.image, undefined, "showImages: false");
});

test("handleData: Firebase onBackgroundMessage payload.data and a whole payload", async () => {
  const { keys, scope } = await setup();
  const data = sealedData(keys.publicKey, { body: "No title", data: {} }, null);
  assert.equal(await CatzPushSW.handleData(data), true);
  assert.equal(await CatzPushSW.handleData({ notification: { title: "x" }, data }), true);
  assert.equal(scope.shown.length, 2);
  assert.equal(scope.shown[0].title, "New notification", "no title: defaultTitle → fallbackTitle");
  assert.equal(scope.shown[0].options.body, "No title");
  assert.equal(scope.shown[0].options.tag, undefined, "no catz_id: no tag");
  assert.equal(await CatzPushSW.handleData({ data: { mine: "1" } }), false);
  assert.equal(scope.shown.length, 2);
});

test("push: an unsafe link or image is dropped", async () => {
  const { keys, scope } = await setup();
  const e = pushEvent({
    data: sealedData(keys.publicKey, { ...CONTENT, link: "javascript:alert(document.cookie)", image: "http://cdn.example.net/x.png" }),
  });
  CatzPushSW.handlePush(e);
  await e.done();
  const { options } = scope.shown[0];
  assert.equal(options.data.link, undefined);
  assert.equal(options.image, undefined);
});

test("push: a payload that cannot be opened shows the neutral fallback", async () => {
  const { scope } = await setup({ options: { fallbackTitle: "Neue Nachricht", fallbackBody: "Öffnen" } });
  const other = await generateDeviceKeys();
  // Sealed to another device's key.
  const e1 = pushEvent({ data: sealedData(other.publicKey, CONTENT) });
  assert.equal(CatzPushSW.handlePush(e1), true);
  await e1.done();
  // Corrupt box.
  const e2 = pushEvent({ data: { catz_v: "1", catz_sealed: "bm90IGEgYm94", catz_id: MSG_ID } });
  CatzPushSW.handlePush(e2);
  await e2.done();
  assert.equal(scope.shown.length, 2);
  for (const s of scope.shown) {
    assert.equal(s.title, "Neue Nachricht");
    assert.equal(s.options.body, "Öffnen");
    assert.equal(s.options.image, undefined);
    assert.equal(s.options.data.link, undefined);
    assert.doesNotMatch(JSON.stringify(s), /Order shipped|A-1042/);
  }
  assert.equal(scope.shown[1].options.data.messageId, MSG_ID);
});

test("push: no keys stored yet shows the default fallback", async () => {
  const { keys, scope } = await setup({ storeKeys: false });
  const e = pushEvent({ data: sealedData(keys.publicKey, CONTENT) });
  CatzPushSW.handlePush(e);
  await e.done();
  assert.equal(scope.shown[0].title, "New notification");
  assert.equal(scope.shown[0].options.body, "");
});

test("push: non-Catz messages are ignored (false, no waitUntil, nothing shown)", async () => {
  const { scope } = await setup();
  for (const body of [{ data: { mine: "1" } }, { notification: { title: "plain" }, data: { catz_link: "/x" } }, "not json", undefined]) {
    const e = pushEvent(body);
    assert.equal(CatzPushSW.handlePush(e), false);
    assert.equal(e.waits.length, 0);
  }
  assert.equal(scope.shown.length, 0);
});

test("catzPushServiceWorker adds push and notificationclick listeners once", async () => {
  const { keyStore, keys } = await setup();
  const scope = fakeScope();
  const sw = catzPushServiceWorker({ scope, keyStore });
  catzPushServiceWorker({ scope, keyStore });
  assert.equal(sw, CatzPushSW);
  assert.equal(scope.listeners.push.length, 1);
  assert.equal(scope.listeners.notificationclick.length, 1);
  const e = pushEvent({ data: sealedData(keys.publicKey, CONTENT) });
  scope.listeners.push[0](e);
  await e.done();
  assert.equal(scope.shown[0].title, "Order shipped");

  const only = fakeScope();
  catzPushServiceWorker({ scope: only, keyStore, push: false });
  assert.equal(only.listeners.push, undefined);
  assert.equal(only.listeners.notificationclick.length, 1);
});

// ------------------------------------------------------------ service worker: click

test("click: focuses an open tab of the site and posts the tap", async () => {
  const other = fakeClient("https://elsewhere.example.org/");
  const tab = fakeClient(ORIGIN + "/home");
  const exact = fakeClient(ORIGIN + "/orders/A-1042");
  const { scope } = await setup({ clients: [other, tab, exact] });
  const e = clickEvent({ catz: "1", link: ORIGIN + "/orders/A-1042", data: { order: "A-1042" }, messageId: MSG_ID });
  assert.equal(CatzPushSW.handleNotificationClick(e), true);
  assert.equal(e.notification.closed, 1);
  await e.done();
  assert.equal(exact.focusCalls, 1, "the tab already at the link wins");
  assert.deepEqual(exact.messages, [{ type: CATZ_PUSH_TAP_MESSAGE, data: { order: "A-1042" }, link: ORIGIN + "/orders/A-1042", messageId: MSG_ID }]);
  assert.equal(tab.focusCalls + other.focusCalls, 0);
  assert.deepEqual(scope.opened, []);
});

test("click: prefers the focused tab, then the first one", async () => {
  const a = fakeClient(ORIGIN + "/a");
  const b = fakeClient(ORIGIN + "/b", true);
  await setup({ clients: [a, b] });
  const e = clickEvent({ catz: "1", link: ORIGIN + "/c", data: {} });
  CatzPushSW.handleNotificationClick(e);
  await e.done();
  assert.equal(b.focusCalls, 1);
  assert.equal(b.messages.length, 1);
  assert.equal(a.messages.length, 0);
});

test("click: no tab open → openWindow(link) and the page gets the tap as launchTap", async () => {
  const { scope, keyStore, idb } = await setup({ clients: [fakeClient("https://elsewhere.example.org/")] });
  const e = clickEvent({ catz: "1", link: ORIGIN + "/orders/A-1042", data: { order: "A-1042" }, messageId: MSG_ID });
  CatzPushSW.handleNotificationClick(e);
  await e.done();
  assert.deepEqual(scope.opened, [ORIGIN + "/orders/A-1042"]);

  // The page that opened: CatzPush.init delivers the tap.
  const taps = [];
  const sw = fakeContainer();
  await CatzPush.init({ keyStore: new PageKeyStore({ indexedDB: idb }), serviceWorker: sw, onTap: (t) => taps.push(t) });
  assert.deepEqual(taps, [{ data: { order: "A-1042" }, launchedApp: true, link: ORIGIN + "/orders/A-1042", messageId: MSG_ID }]);
  assert.deepEqual(CatzPush.launchTap, taps[0]);
  assert.equal(await keyStore.takePendingTap(), null, "consumed");
  CatzPush.dispose();
});

test("click: without a link opens onTapUrl, else the scope", async () => {
  const { scope } = await setup({ onTapUrl: "/inbox" });
  const e = clickEvent({ catz: "1", data: {} });
  CatzPushSW.handleNotificationClick(e);
  await e.done();
  const s2 = (await setup()).scope;
  const e2 = clickEvent({ catz: "1", data: {} });
  CatzPushSW.handleNotificationClick(e2);
  await e2.done();
  assert.deepEqual(scope.opened, [ORIGIN + "/inbox"]);
  assert.deepEqual(s2.opened, [ORIGIN + "/"]);
});

test("click: with Firebase's scope the default target is the site root", async () => {
  const { scope } = await setup();
  scope.registration.scope = ORIGIN + "/firebase-cloud-messaging-push-scope";
  const e = clickEvent({ catz: "1", data: {} });
  CatzPushSW.handleNotificationClick(e);
  await e.done();
  const e2 = clickEvent({ catz: "1", link: "orders/7", data: {} });
  CatzPushSW.handleNotificationClick(e2);
  await e2.done();
  assert.deepEqual(scope.opened, [ORIGIN + "/", ORIGIN + "/orders/7"]);
});

test("click: an unsafe link is never opened or posted", async () => {
  const tab = fakeClient(ORIGIN + "/");
  const { scope } = await setup({ onTapUrl: "javascript:alert(1)" });
  for (const link of ["javascript:alert(1)", "data:text/html,x", "http://evil.example.net/"]) {
    const e = clickEvent({ catz: "1", link, data: {} });
    CatzPushSW.handleNotificationClick(e);
    await e.done();
  }
  assert.deepEqual(scope.opened, [ORIGIN + "/", ORIGIN + "/", ORIGIN + "/"]);

  const s2 = (await setup({ clients: [tab] })).scope;
  const e = clickEvent({ catz: "1", link: "javascript:alert(1)", data: {} });
  CatzPushSW.handleNotificationClick(e);
  await e.done();
  assert.deepEqual(s2.opened, []);
  assert.equal(tab.focusCalls, 1);
  assert.equal(tab.messages[0].link, undefined);
});

test("click: an https link on another site opens a new window; an open tab is told", async () => {
  const tab = fakeClient(ORIGIN + "/");
  const { scope } = await setup({ clients: [tab] });
  const e = clickEvent({ catz: "1", link: "https://shop.example.org/sale", data: {}, messageId: MSG_ID });
  CatzPushSW.handleNotificationClick(e);
  await e.done();
  assert.deepEqual(scope.opened, ["https://shop.example.org/sale"]);
  assert.equal(tab.focusCalls, 0);
  assert.equal(tab.messages[0].messageId, MSG_ID);
});

test("click: the onClick hook gets the tap; its failure does not stop the open", async () => {
  const seen = [];
  const { scope } = await setup({
    onClick: async (tap) => {
      seen.push(tap);
      throw new Error("report failed");
    },
  });
  const e = clickEvent({ catz: "1", link: "/x", data: { a: "1" }, messageId: MSG_ID });
  CatzPushSW.handleNotificationClick(e);
  await e.done();
  assert.deepEqual(seen, [{ type: CATZ_PUSH_TAP_MESSAGE, data: { a: "1" }, link: ORIGIN + "/x", messageId: MSG_ID }]);
  assert.deepEqual(scope.opened, [ORIGIN + "/x"]);
});

test("click: notifications Catz Connect did not show are left alone", async () => {
  const { scope } = await setup();
  for (const data of [undefined, null, { FCM_MSG: {} }, { catz: 1 }]) {
    const e = clickEvent(data);
    assert.equal(CatzPushSW.handleNotificationClick(e), false);
    assert.equal(e.notification.closed, 0);
    assert.equal(e.waits.length, 0);
  }
  assert.deepEqual(scope.opened, []);
});

// ------------------------------------------------------------ page

function fakeContainer(withRegistration = true) {
  const listeners = new Set();
  const shown = [];
  return {
    shown,
    started: 0,
    listeners,
    addEventListener(t, f) {
      if (t === "message") listeners.add(f);
    },
    removeEventListener(t, f) {
      listeners.delete(f);
    },
    startMessages() {
      this.started++;
    },
    async getRegistration() {
      return withRegistration
        ? {
            async showNotification(title, options) {
              shown.push({ title, options });
            },
          }
        : undefined;
    },
    post(data) {
      for (const f of listeners) f({ data });
    },
  };
}

test("CatzPush.init creates and stores keys, saves options, receives taps", async () => {
  const idb = new FakeIDBFactory();
  const keyStore = new PageKeyStore({ indexedDB: idb });
  const sw = fakeContainer();
  const taps = [];
  const keys = await CatzPush.init({ keyStore, serviceWorker: sw, options: { icon: "/i.png" }, onTap: (t) => taps.push(t) });
  assert.deepEqual(await keyStore.load(), keys);
  assert.deepEqual(CatzPush.keys, keys);
  assert.deepEqual(await keyStore.loadOptions(), { icon: "/i.png" });
  assert.equal(CatzPush.launchTap, null);
  assert.equal(sw.started, 1);

  sw.post({ type: CATZ_PUSH_TAP_MESSAGE, link: ORIGIN + "/x", data: { a: "1", n: 2 }, messageId: MSG_ID });
  sw.post({ type: "something-else" });
  sw.post("hello");
  assert.deepEqual(taps, [{ data: { a: "1" }, launchedApp: false, link: ORIGIN + "/x", messageId: MSG_ID }]);

  const extra = [];
  const off = CatzPush.addTapListener((t) => extra.push(t));
  assert.equal(CatzPush.handleTapMessage({ type: CATZ_PUSH_TAP_MESSAGE, data: {} }), true);
  off();
  CatzPush.handleTapMessage({ type: CATZ_PUSH_TAP_MESSAGE, data: {} });
  assert.equal(extra.length, 1);
  assert.equal(taps.length, 3);

  // init again with the same keys: no second listener.
  const again = await CatzPush.init({ keyStore, serviceWorker: sw, onTap: (t) => taps.push(t) });
  assert.deepEqual(again, keys);
  assert.equal(sw.listeners.size, 1);
  CatzPush.dispose();
  assert.equal(sw.listeners.size, 0);
});

test("CatzPush.init with given keys saves them for the service worker", async () => {
  const idb = new FakeIDBFactory();
  const keys = await generateDeviceKeys();
  await CatzPush.init({ keys, keyStore: new PageKeyStore({ indexedDB: idb }), serviceWorker: fakeContainer() });
  assert.deepEqual(await new CatzPushKeyStore({ indexedDB: idb }).load(), keys);
  CatzPush.dispose();
});

test("CatzPush.show: foreground pushes (Firebase onMessage payload or data)", async () => {
  const idb = new FakeIDBFactory();
  const sw = fakeContainer();
  await assert.rejects(CatzPush.show({}), /init/);
  globalThis.location = { href: ORIGIN + "/page" };
  try {
    const keys = await CatzPush.init({ keyStore: new PageKeyStore({ indexedDB: idb }), serviceWorker: sw, options: { icon: "/i.png" } });
    const data = sealedData(keys.publicKey, CONTENT);
    assert.equal(await CatzPush.show({ data, from: "1", notification: undefined }), true);
    assert.equal(await CatzPush.show(data), true);
    assert.equal(sw.shown.length, 2);
    assert.equal(sw.shown[0].title, "Order shipped");
    assert.equal(sw.shown[0].options.icon, "/i.png");
    assert.equal(sw.shown[0].options.data.link, ORIGIN + "/orders/A-1042");
    assert.equal(await CatzPush.show({ data: { mine: "1" } }), false);
    const other = await generateDeviceKeys();
    assert.equal(await CatzPush.show(sealedData(other.publicKey, CONTENT)), false, "sealed to another key");
    assert.equal(CatzPush.isCatzMessage({ data }), true);
    assert.equal(CatzPush.isCatzMessage({ data: {} }), false);
  } finally {
    delete globalThis.location;
    CatzPush.dispose();
  }
});

test("CatzPush: without onTap a same-origin link navigates this tab", async () => {
  const assigned = [];
  globalThis.location = { href: ORIGIN + "/", assign: (u) => assigned.push(u) };
  try {
    const sw = fakeContainer();
    await CatzPush.init({ keyStore: new PageKeyStore({ indexedDB: new FakeIDBFactory() }), serviceWorker: sw });
    sw.post({ type: CATZ_PUSH_TAP_MESSAGE, link: ORIGIN + "/orders/1", data: {} });
    sw.post({ type: CATZ_PUSH_TAP_MESSAGE, link: "https://shop.example.org/", data: {} });
    sw.post({ type: CATZ_PUSH_TAP_MESSAGE, link: "javascript:alert(1)", data: {} });
    sw.post({ type: CATZ_PUSH_TAP_MESSAGE, link: ORIGIN + "/", data: {} });
    assert.deepEqual(assigned, [ORIGIN + "/orders/1"]);
  } finally {
    delete globalThis.location;
    CatzPush.dispose();
  }
});
