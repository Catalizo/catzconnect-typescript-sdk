import {
  generateDeviceKeys,
  isSealedPush
} from "./chunk-NXH4SJXQ.mjs";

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

export {
  CATZ_PUSH_TAP_MESSAGE,
  DEFAULT_FALLBACK_TITLE,
  cleanOptions,
  mergeOptions,
  catzPushData,
  safeLink,
  buildNotification,
  catzNotificationData,
  tapMessage,
  CatzPushKeyStore
};
