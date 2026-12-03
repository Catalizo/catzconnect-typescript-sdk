"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/push-sw.ts
var push_sw_exports = {};
__export(push_sw_exports, {
  CATZ_PUSH_TAP_MESSAGE: () => CATZ_PUSH_TAP_MESSAGE,
  CatzPushKeyStore: () => CatzPushKeyStore,
  CatzPushSW: () => CatzPushSW,
  DEFAULT_FALLBACK_TITLE: () => DEFAULT_FALLBACK_TITLE,
  catzPushData: () => catzPushData,
  catzPushServiceWorker: () => catzPushServiceWorker,
  isSealedPush: () => isSealedPush,
  openPushPayload: () => openPushPayload,
  safeLink: () => safeLink
});
module.exports = __toCommonJS(push_sw_exports);

// src/sealed.ts
var import_libsodium_wrappers_sumo = __toESM(require("libsodium-wrappers-sumo"));
var ready = null;
async function lib() {
  if (!ready) ready = import_libsodium_wrappers_sumo.default.ready;
  await ready;
  return import_libsodium_wrappers_sumo.default;
}
var toB64 = (u) => import_libsodium_wrappers_sumo.default.to_base64(u, import_libsodium_wrappers_sumo.default.base64_variants.ORIGINAL);
var fromB64 = (s) => import_libsodium_wrappers_sumo.default.from_base64(s, import_libsodium_wrappers_sumo.default.base64_variants.ORIGINAL);
async function generateDeviceKeys() {
  const s = await lib();
  const kp = s.crypto_box_keypair();
  return { publicKey: toB64(kp.publicKey), privateKey: toB64(kp.privateKey) };
}
function isSealedPush(data) {
  return !!data && data.catz_v === "1" && typeof data.catz_sealed === "string";
}
async function openPushPayload(data, keys) {
  if (!isSealedPush(data)) {
    throw new Error("Not a sealed CatzConnect notification");
  }
  const s = await lib();
  const opened = s.crypto_box_seal_open(
    fromB64(data.catz_sealed),
    fromB64(keys.publicKey),
    fromB64(keys.privateKey)
  );
  const parsed = JSON.parse(s.to_string(opened));
  return {
    title: parsed.title ?? void 0,
    body: parsed.body,
    data: parsed.data ?? {},
    image: parsed.image ?? void 0,
    link: parsed.link ?? void 0
  };
}

// src/webpush/shared.ts
var CATZ_PUSH_TAP_MESSAGE = "catzconnect:push-tap";
var DEFAULT_FALLBACK_TITLE = "New notification";
var OPTION_STRINGS = ["icon", "badge", "fallbackTitle", "fallbackBody", "defaultTitle", "defaultUrl"];
var OPTION_FLAGS = ["showImages", "requireInteraction", "silent"];
function cleanOptions(o) {
  const out = {};
  if (!o || typeof o !== "object") return out;
  const src = o;
  for (const k of OPTION_STRINGS) if (typeof src[k] === "string") out[k] = src[k];
  for (const k of OPTION_FLAGS) if (typeof src[k] === "boolean") out[k] = src[k];
  return out;
}
function mergeOptions(...layers) {
  const out = {};
  for (const l of layers) Object.assign(out, cleanOptions(l));
  return out;
}
function stringMap(o) {
  const out = {};
  for (const [k, v] of Object.entries(o)) if (typeof v === "string") out[k] = v;
  return out;
}
function catzPushData(input) {
  if (!input || typeof input !== "object") return null;
  const o = input;
  if (isSealedPush(o)) return stringMap(o);
  const d = o.data;
  if (d && typeof d === "object" && !Array.isArray(d) && isSealedPush(d)) {
    return stringMap(d);
  }
  return null;
}
function safeLink(link, base) {
  if (typeof link !== "string" || link.trim() === "") return void 0;
  try {
    const b = new URL(base);
    const u = new URL(link.trim(), b);
    if (u.protocol === "https:") return u.href;
    if (u.protocol === "http:" && u.origin === b.origin) return u.href;
  } catch {
  }
  return void 0;
}
function buildNotification(content, data, options, base) {
  const messageId = typeof data.catz_id === "string" && data.catz_id !== "" ? data.catz_id : void 0;
  const fallbackTitle = options.fallbackTitle || DEFAULT_FALLBACK_TITLE;
  const n = {};
  if (options.icon) n.icon = options.icon;
  if (options.badge) n.badge = options.badge;
  if (options.requireInteraction !== void 0) n.requireInteraction = options.requireInteraction;
  if (options.silent !== void 0) n.silent = options.silent;
  if (messageId) n.tag = `catz:${messageId}`;
  if (!content) {
    n.body = options.fallbackBody ?? "";
    n.data = { catz: "1", data: {}, ...messageId ? { messageId } : {} };
    return { title: fallbackTitle, options: n };
  }
  n.body = content.body ?? "";
  if (options.showImages !== false && content.image) {
    const img = safeLink(content.image, base);
    if (img) n.image = img;
  }
  const link = safeLink(content.link, base);
  n.data = { catz: "1", data: { ...content.data ?? {} }, ...link ? { link } : {}, ...messageId ? { messageId } : {} };
  const title = content.title || options.defaultTitle || fallbackTitle;
  return { title, options: n };
}
function catzNotificationData(d) {
  if (!d || typeof d !== "object") return null;
  const o = d;
  if (o.catz !== "1") return null;
  return {
    catz: "1",
    data: o.data && typeof o.data === "object" ? stringMap(o.data) : {},
    ...typeof o.link === "string" ? { link: o.link } : {},
    ...typeof o.messageId === "string" ? { messageId: o.messageId } : {}
  };
}
function tapMessage(d, link) {
  return {
    type: CATZ_PUSH_TAP_MESSAGE,
    data: d.data,
    ...link ? { link } : {},
    ...d.messageId ? { messageId: d.messageId } : {}
  };
}

// src/webpush/key-store.ts
var OPTIONS_KEY = "display_options";
var TOKEN_KEY = "fcm_token";
var PENDING_TAP_KEY = "pending_tap";
function validKeys(v) {
  if (!v || typeof v !== "object") return false;
  const o = v;
  return typeof o.publicKey === "string" && o.publicKey !== "" && typeof o.privateKey === "string" && o.privateKey !== "";
}
function openDb(f, name, store, version) {
  return new Promise((resolve, reject) => {
    const r = version === void 0 ? f.open(name) : f.open(name, version);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
    };
    r.onsuccess = () => {
      const db = r.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    r.onerror = () => reject(r.error ?? new Error(`CatzPushKeyStore: cannot open IndexedDB "${name}"`));
  });
}
var _CatzPushKeyStore = class _CatzPushKeyStore {
  constructor(options = {}) {
    this.dbName = options.dbName || _CatzPushKeyStore.defaultDbName;
    this.store = options.store || _CatzPushKeyStore.defaultStore;
    this.key = options.key || _CatzPushKeyStore.defaultKey;
    this.factory = options.indexedDB;
  }
  async db() {
    const f = this.factory ?? globalThis.indexedDB;
    if (!f) throw new Error("CatzPushKeyStore: IndexedDB is not available here");
    let db = await openDb(f, this.dbName, this.store);
    if (!db.objectStoreNames.contains(this.store)) {
      const v = db.version + 1;
      db.close();
      db = await openDb(f, this.dbName, this.store, v);
    }
    return db;
  }
  /** One transaction; resolves with what `fn` set once it commits. */
  async run(mode, fn) {
    const db = await this.db();
    return new Promise((resolve, reject) => {
      let result;
      let tx;
      try {
        tx = db.transaction(this.store, mode);
      } catch (e) {
        db.close();
        reject(e);
        return;
      }
      tx.oncomplete = () => {
        db.close();
        resolve(result);
      };
      const fail = () => {
        db.close();
        reject(tx.error ?? new Error("CatzPushKeyStore: transaction failed"));
      };
      tx.onerror = fail;
      tx.onabort = fail;
      fn(tx.objectStore(this.store), (v) => {
        result = v;
      });
    });
  }
  get(key) {
    return this.run("readonly", (s, set) => {
      const r = s.get(key);
      r.onsuccess = () => set(r.result);
    });
  }
  put(key, value) {
    return this.run("readwrite", (s) => {
      s.put(value, key);
    });
  }
  remove(key) {
    return this.run("readwrite", (s) => {
      s.delete(key);
    });
  }
  /** The stored keypair, or `null`. */
  async load() {
    const v = await this.get(this.key);
    return validKeys(v) ? { publicKey: v.publicKey, privateKey: v.privateKey } : null;
  }
  /** Stores `keys`, replacing any stored pair. */
  async save(keys) {
    if (!validKeys(keys)) throw new Error("CatzPushKeyStore.save: keys must have publicKey and privateKey");
    await this.put(this.key, { publicKey: keys.publicKey, privateKey: keys.privateKey });
  }
  /**
   * Deletes the stored keypair (sign-out). Notifications sealed to it can no
   * longer be opened; unregister the device on your backend too.
   */
  async delete() {
    await this.remove(this.key);
  }
  /**
   * The stored keypair, or a new one generated and stored. When two
   * contexts race, both get the pair stored first.
   */
  async loadOrCreate() {
    const existing = await this.load();
    if (existing) return existing;
    const fresh = await generateDeviceKeys();
    return this.run("readwrite", (s, set) => {
      const r = s.get(this.key);
      r.onsuccess = () => {
        if (validKeys(r.result)) {
          set({ publicKey: r.result.publicKey, privateKey: r.result.privateKey });
        } else {
          s.put({ publicKey: fresh.publicKey, privateKey: fresh.privateKey }, this.key);
          set(fresh);
        }
      };
    });
  }
  /** The display options `CatzPush.init` saved, or `null`. */
  async loadOptions() {
    const v = await this.get(OPTIONS_KEY);
    return v && typeof v === "object" ? cleanOptions(v) : null;
  }
  /** Saves display options for the service worker (unknown fields are dropped). */
  async saveOptions(options) {
    await this.put(OPTIONS_KEY, cleanOptions(options));
  }
  /**
   * Stores this device's FCM registration token, so the service worker can
   * pass it to `PushDevicesApi.opened` (a verified open fires `push.opened`).
   */
  async saveToken(token) {
    if (typeof token !== "string" || token.trim() === "") throw new Error("CatzPushKeyStore.saveToken: token is required");
    await this.put(TOKEN_KEY, token.trim());
  }
  /** The stored FCM token, or `null`. */
  async loadToken() {
    const v = await this.get(TOKEN_KEY);
    return typeof v === "string" && v !== "" ? v : null;
  }
  /** Deletes the stored FCM token (sign-out). */
  async deleteToken() {
    await this.remove(TOKEN_KEY);
  }
  /** @internal The service worker records a tap before it opens a new window. */
  async savePendingTap(tap, now = Date.now()) {
    await this.put(PENDING_TAP_KEY, { ...tap, at: now });
  }
  /** @internal The page takes (reads and deletes) a recent pending tap. */
  async takePendingTap(maxAgeMs = 5 * 6e4, now = Date.now()) {
    const v = await this.run("readwrite", (s, set) => {
      const r = s.get(PENDING_TAP_KEY);
      r.onsuccess = () => {
        set(r.result);
        if (r.result !== void 0) s.delete(PENDING_TAP_KEY);
      };
    });
    if (!v || typeof v !== "object") return null;
    const o = v;
    if (typeof o.at !== "number" || now - o.at > maxAgeMs || now < o.at - 6e4) return null;
    const { at: _at, ...tap } = o;
    return tap;
  }
};
_CatzPushKeyStore.defaultDbName = "catzconnect";
_CatzPushKeyStore.defaultStore = "push";
_CatzPushKeyStore.defaultKey = "device_keys";
var CatzPushKeyStore = _CatzPushKeyStore;

// src/webpush/sw.ts
var state = { options: {}, keyStore: new CatzPushKeyStore() };
var registered = /* @__PURE__ */ new WeakMap();
function scopeOf() {
  const g = globalThis;
  const s = state.scope ?? (g.registration && g.clients ? globalThis : void 0);
  if (!s) throw new Error("catzconnect/push-sw runs in a service worker");
  return s;
}
async function effectiveOptions() {
  let saved = null;
  try {
    saved = await state.keyStore.loadOptions();
  } catch {
  }
  return mergeOptions(state.options, saved);
}
function baseUrl(scope) {
  return new URL("./", scope.registration.scope).href;
}
async function display(data) {
  const scope = scopeOf();
  const base = baseUrl(scope);
  const options = await effectiveOptions();
  let content = null;
  try {
    const keys = await state.keyStore.load();
    if (keys) content = await openPushPayload(data, keys);
  } catch {
    content = null;
  }
  const n = buildNotification(content, data, options, base);
  await scope.registration.showNotification(n.title, n.options);
  return true;
}
async function onClick(d) {
  const scope = scopeOf();
  const base = baseUrl(scope);
  const options = await effectiveOptions();
  const link = safeLink(d.link, base);
  const target = link ?? safeLink(options.defaultUrl, base) ?? base;
  const message = tapMessage(d, link);
  const hook = state.onClick ? Promise.resolve().then(() => state.onClick(message)).catch(() => void 0) : Promise.resolve();
  try {
    await route(scope, base, target, message);
  } finally {
    await hook;
  }
}
async function route(scope, base, target, message) {
  const origin = new URL(base).origin;
  const all = await scope.clients.matchAll({ type: "window", includeUncontrolled: true });
  const ours = all.filter((c) => {
    try {
      return new URL(c.url).origin === origin;
    } catch {
      return false;
    }
  });
  if (new URL(target).origin === origin) {
    if (ours.length > 0) {
      const c = ours.find((x) => x.url === target) ?? ours.find((x) => x.focused) ?? ours[0];
      try {
        await c.focus();
      } catch {
      }
      c.postMessage(message);
      return;
    }
    try {
      await state.keyStore.savePendingTap(message);
    } catch {
    }
    await scope.clients.openWindow(target);
    return;
  }
  if (ours.length > 0) ours[0].postMessage(message);
  await scope.clients.openWindow(target);
}
var CatzPushSW = {
  /** Sets options / key store / scope without adding listeners. */
  configure(config = {}) {
    state.options = mergeOptions(config.options, config.onTapUrl !== void 0 ? { defaultUrl: config.onTapUrl } : void 0);
    if (config.keyStore) state.keyStore = config.keyStore;
    if (config.scope) state.scope = config.scope;
    state.onClick = config.onClick;
  },
  /** True for a Catz Connect sealed push in any shape `catzPushData` accepts. */
  isCatzMessage(input) {
    return catzPushData(input) !== null;
  },
  /**
   * Opens and shows a sealed push given its data (`payload.data` from
   * Firebase's `onBackgroundMessage`) or a whole payload. Resolves false,
   * showing nothing, when it is not a Catz Connect sealed push, so you can
   * chain your own handling. When the push cannot be opened a neutral
   * fallback notification is shown (resolves true).
   */
  async handleData(input) {
    const data = catzPushData(input);
    if (!data) return false;
    return display(data);
  },
  /**
   * The `push` listener: for a Catz Connect push, calls `event.waitUntil`
   * with the display and returns true; returns false for anything else
   * (not JSON, not Catz Connect).
   */
  handlePush(event) {
    let json;
    try {
      json = event.data ? event.data.json() : null;
    } catch {
      return false;
    }
    const data = catzPushData(json);
    if (!data) return false;
    event.waitUntil(display(data));
    return true;
  },
  /**
   * The `notificationclick` listener: for a notification Catz Connect showed,
   * closes it, then focuses a tab of the site and posts the tap to it, or
   * opens the link (same-origin or https only) / `defaultUrl` in a new
   * window. Returns false for other notifications.
   */
  handleNotificationClick(event) {
    const d = catzNotificationData(event.notification?.data);
    if (!d) return false;
    event.notification.close();
    event.waitUntil(onClick(d));
    return true;
  }
};
function catzPushServiceWorker(config = {}) {
  CatzPushSW.configure(config);
  const scope = scopeOf();
  const done = registered.get(scope) ?? { push: false, click: false };
  if (config.push !== false && !done.push) {
    scope.addEventListener("push", (e) => {
      CatzPushSW.handlePush(e);
    });
    done.push = true;
  }
  if (config.notificationClick !== false && !done.click) {
    scope.addEventListener("notificationclick", (e) => {
      CatzPushSW.handleNotificationClick(e);
    });
    done.click = true;
  }
  registered.set(scope, done);
  return CatzPushSW;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  CATZ_PUSH_TAP_MESSAGE,
  CatzPushKeyStore,
  CatzPushSW,
  DEFAULT_FALLBACK_TITLE,
  catzPushData,
  catzPushServiceWorker,
  isSealedPush,
  openPushPayload,
  safeLink
});
