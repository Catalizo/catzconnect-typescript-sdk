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

// src/push.ts
var push_exports = {};
__export(push_exports, {
  CATZ_PUSH_TAP_MESSAGE: () => CATZ_PUSH_TAP_MESSAGE,
  CatzPush: () => CatzPush,
  CatzPushKeyStore: () => CatzPushKeyStore,
  PushDevicesApi: () => PushDevicesApi,
  buildRegisterDevicePayload: () => buildRegisterDevicePayload,
  catzPushData: () => catzPushData,
  generateDeviceKeys: () => generateDeviceKeys,
  isSealedPush: () => isSealedPush,
  openPushPayload: () => openPushPayload,
  pushTopics: () => pushTopics
});
module.exports = __toCommonJS(push_exports);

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

// src/webpush/page.ts
function tapFrom(m, launchedApp) {
  if (!m || typeof m !== "object") return null;
  const o = m;
  if (o.type !== CATZ_PUSH_TAP_MESSAGE) return null;
  const data = {};
  if (o.data && typeof o.data === "object") {
    for (const [k, v] of Object.entries(o.data)) if (typeof v === "string") data[k] = v;
  }
  return {
    data,
    launchedApp,
    ...typeof o.link === "string" && o.link !== "" ? { link: o.link } : {},
    ...typeof o.messageId === "string" && o.messageId !== "" ? { messageId: o.messageId } : {}
  };
}
function pageHref() {
  const l = globalThis.location;
  return typeof l?.href === "string" ? l.href : void 0;
}
var CatzPush = class {
  /** The keys `init` loaded, created or was given. */
  static get keys() {
    return this._keys;
  }
  /** The tap that opened this page, if one did (set by `init`). */
  static get launchTap() {
    return this._launchTap;
  }
  /** True for a Catz Connect sealed push: a data map or a whole Firebase / FCM payload. */
  static isCatzMessage(input) {
    return catzPushData(input) !== null;
  }
  /**
   * Loads (or creates and stores) this device's keys, saves `options` for
   * the service worker, starts receiving taps and delivers the tap that
   * opened this page. Returns the keys — send `publicKey` to your backend
   * with the FCM token (as `device_key`). Calling it again updates keys,
   * options and `onTap`.
   */
  static async init(o = {}) {
    const store = o.keyStore ?? new CatzPushKeyStore();
    let keys;
    if (o.keys) {
      await store.save(o.keys);
      keys = o.keys;
    } else {
      keys = await store.loadOrCreate();
    }
    const options = cleanOptions(o.options);
    await store.saveOptions(options);
    this._keys = keys;
    this._options = options;
    this._onTap = o.onTap;
    const sw = o.serviceWorker ?? globalThis.navigator?.serviceWorker;
    if (sw && sw !== this._sw) {
      if (this._sw && this._onMessage) this._sw.removeEventListener("message", this._onMessage);
      this._onMessage = (e) => {
        this.handleTapMessage(e?.data);
      };
      sw.addEventListener("message", this._onMessage);
      sw.startMessages?.();
      this._sw = sw;
    }
    let pending = null;
    try {
      pending = await store.takePendingTap();
    } catch {
      pending = null;
    }
    const launch = tapFrom(pending, true);
    if (launch) {
      this._launchTap = launch;
      this.deliver(launch);
    }
    return keys;
  }
  /** Adds a tap listener (besides `onTap`). Returns a function that removes it. */
  static addTapListener(fn) {
    this._listeners.add(fn);
    return () => {
      this._listeners.delete(fn);
    };
  }
  /**
   * Delivers a tap message from the service worker. `init` listens for them
   * already; call this when your app handles `navigator.serviceWorker`
   * messages itself. False for other messages.
   */
  static handleTapMessage(message) {
    const tap = tapFrom(message, false);
    if (!tap) return false;
    this.deliver(tap);
    return true;
  }
  /**
   * Asks for permission to show notifications. True when granted. Call it
   * from a user gesture (a click): browsers ignore or block it otherwise.
   */
  static async requestPermission() {
    const N = globalThis.Notification;
    if (!N) return false;
    return await N.requestPermission() === "granted";
  }
  /**
   * Opens a sealed push and shows it — for pushes that reach the page while
   * it is in the foreground, e.g. Firebase JS SDK
   * `onMessage(messaging, (p) => CatzPush.show(p.data))`. Accepts the data
   * map or a whole payload. Uses the service worker registration's
   * `showNotification` (so clicks go through the service worker), or
   * `new Notification` when there is none.
   *
   * Resolves false — nothing shown — when it is not a Catz Connect sealed
   * push, it cannot be opened (sealed to another key), or notification
   * permission is not granted. Throws before `init`.
   */
  static async show(input) {
    const keys = this._keys;
    if (!keys) throw new Error("Call CatzPush.init() first");
    const data = catzPushData(input);
    if (!data || !isSealedPush(data)) return false;
    let content;
    try {
      content = await openPushPayload(data, keys);
    } catch {
      return false;
    }
    const N = globalThis.Notification;
    if (N && N.permission !== void 0 && N.permission !== "granted") return false;
    const base = pageHref() ?? "https://invalid.invalid/";
    const n = buildNotification(content, data, this._options, base);
    const reg = this._sw?.getRegistration ? await this._sw.getRegistration() : void 0;
    if (reg) {
      await reg.showNotification(n.title, n.options);
      return true;
    }
    const Ctor = globalThis.Notification;
    if (typeof Ctor !== "function") return false;
    const shown = new Ctor(n.title, n.options);
    const d = n.options.data;
    shown.onclick = () => {
      shown.close();
      globalThis.focus?.();
      this.deliver({
        data: d.data,
        launchedApp: false,
        ...d.link ? { link: d.link } : {},
        ...d.messageId ? { messageId: d.messageId } : {}
      });
    };
    return true;
  }
  /** Stops listening for taps and forgets keys and options (they stay in the key store). */
  static dispose() {
    if (this._sw && this._onMessage) this._sw.removeEventListener("message", this._onMessage);
    this._sw = void 0;
    this._onMessage = void 0;
    this._keys = null;
    this._options = {};
    this._onTap = void 0;
    this._listeners.clear();
    this._launchTap = null;
  }
  static deliver(tap) {
    const handlers = [...this._onTap ? [this._onTap] : [], ...this._listeners];
    if (handlers.length === 0) {
      this.defaultTap(tap);
      return;
    }
    for (const h of handlers) {
      try {
        h(tap);
      } catch (e) {
        setTimeout(() => {
          throw e;
        });
      }
    }
  }
  /** No handler: follow a same-origin link in this tab. */
  static defaultTap(tap) {
    const href = pageHref();
    if (!href || !tap.link) return;
    const link = safeLink(tap.link, href);
    if (!link || new URL(link).origin !== new URL(href).origin || link === href) return;
    globalThis.location?.assign?.(link);
  }
};
CatzPush._keys = null;
CatzPush._options = {};
CatzPush._listeners = /* @__PURE__ */ new Set();
CatzPush._launchTap = null;

// src/core/http.ts
var CatzApiError = class _CatzApiError extends Error {
  constructor(status, message, body, code) {
    super(message);
    this.name = "CatzApiError";
    this.status = status;
    this.code = code;
    this.body = body;
    try {
      const j = JSON.parse(body);
      if (j && typeof j === "object" && !Array.isArray(j)) this.details = j;
    } catch {
    }
  }
  /** Builds the error from a response body, reading `message` and `code` when it is JSON. */
  static from(status, body) {
    let message = `HTTP ${status}: ${body}`;
    let code;
    try {
      const j = JSON.parse(body);
      if (j && typeof j === "object") {
        if (typeof j.message === "string" && j.message !== "") message = j.message;
        if (typeof j.code === "string" && j.code !== "") code = j.code;
      }
    } catch {
    }
    return new _CatzApiError(status, message, body, code);
  }
};
var LOCAL_HOSTS = /* @__PURE__ */ new Set(["localhost", "127.0.0.1", "::1", "[::1]", "10.0.2.2"]);
function checkBaseUrl(raw, allowInsecure = false, what = "CATZCONNECT_BASE_URL") {
  const url = raw.trim().replace(/\/+$/, "");
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new Error(`${what} is not a valid URL: ${JSON.stringify(url)}`);
  }
  const scheme = u.protocol.toLowerCase();
  if (scheme === "https:" || scheme === "wss:") return url;
  if (scheme !== "http:" && scheme !== "ws:") {
    throw new Error(`${what} must start with https:// (got ${JSON.stringify(u.protocol)})`);
  }
  if (allowInsecure || LOCAL_HOSTS.has(u.hostname.toLowerCase())) return url;
  throw new Error(
    `${what} uses plain ${scheme.slice(0, -1)}:// to ${u.hostname}: the API key and tokens would travel unencrypted. Use https://, or set CATZCONNECT_ALLOW_INSECURE_HTTP=1 / catzconnect.setAllowInsecureHttp(true) to allow it anyway.`
  );
}
function insecureHttpFromEnv() {
  const v = (typeof process !== "undefined" ? process.env?.CATZCONNECT_ALLOW_INSECURE_HTTP : void 0) ?? "";
  return ["1", "true", "yes"].includes(v.trim().toLowerCase());
}
var DEFAULT_BASE_URL = "https://api.catzconnect.com";
function baseUrlFromEnv() {
  const v = (typeof process !== "undefined" ? process.env?.CATZCONNECT_BASE_URL : void 0) ?? "";
  return v.trim() === "" ? DEFAULT_BASE_URL : v;
}
async function postPublic(path, body, baseUrl, allowInsecure = false) {
  const base = checkBaseUrl(baseUrl ?? baseUrlFromEnv(), allowInsecure || insecureHttpFromEnv());
  const res = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  if (!res.ok) throw CatzApiError.from(res.status, text);
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new CatzApiError(res.status, `The server sent a response that is not JSON: ${text.slice(0, 200)}`, text);
  }
  if (json && typeof json === "object" && json.success === false) throw CatzApiError.from(res.status, text);
  return json;
}

// src/devices.ts
var PUSH_TOPIC_NAME = /^[A-Za-z0-9_.~-]{1,64}$/;
var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function uuid(v, field) {
  if (typeof v !== "string" || !UUID_RE.test(v.trim())) throw new Error(`'${field}' must be a message id (UUID)`);
  return v.trim();
}
function pk(v) {
  if (typeof v !== "string" || v.trim().length < 10 || v.trim().length > 100) throw new Error("'publishableKey' is required");
  return v.trim();
}
function checkToken(v) {
  if (typeof v !== "string" || v.trim().length < 32 || v.trim().length > 4096) {
    throw new Error("'token' must be the device's FCM registration token");
  }
  return v.trim();
}
function buildRegisterDevicePayload(input) {
  if (!["ios", "android", "web"].includes(input.platform)) throw new Error("'platform' must be ios, android or web");
  const out = { publishable_key: pk(input.publishableKey), token: checkToken(input.token), platform: input.platform };
  if (input.externalUserId !== void 0) {
    const u = input.externalUserId;
    if (typeof u !== "string" || u.length < 1 || [...u].length > 128 || /[\u0000-\u001f\u007f]/.test(u)) {
      throw new Error("'externalUserId' must be 1\u2013128 characters");
    }
    out.external_user_id = u;
  }
  if (input.userHash !== void 0) out.user_hash = input.userHash;
  if (input.appVersion !== void 0) {
    if (typeof input.appVersion !== "string" || input.appVersion.length > 40) throw new Error("'appVersion' is at most 40 characters");
    out.app_version = input.appVersion;
  }
  if (input.deviceKey !== void 0) out.device_key = input.deviceKey;
  return out;
}
var PushDevicesApi = class {
  constructor(options = {}) {
    this.options = options;
  }
  post(path, body) {
    return postPublic(path, body, this.options.baseUrl, this.options.allowInsecureHttp);
  }
  /** Register or refresh a device. Resolves `{ device_id, created }`. */
  async register(input) {
    const res = await this.post("/push/register", buildRegisterDevicePayload(input));
    return res?.data ?? res;
  }
  /** Forget a token (sign-out, uninstall). Never fails for an unknown token. */
  async unregister(publishableKey, deviceToken) {
    const res = await this.post("/push/unregister", { publishable_key: pk(publishableKey), token: checkToken(deviceToken) });
    return res?.data ?? res;
  }
  /**
   * Subscribe this registered device to push topics (1–20 names of
   * `A-Z a-z 0-9 _ . ~ -`). Fails with 404 when the token was not
   * registered first. Resolves `{ topics }`.
   */
  async subscribeTopics(publishableKey, deviceToken, topics) {
    const res = await this.post("/push/topics/subscribe", { publishable_key: pk(publishableKey), token: checkToken(deviceToken), topics: pushTopics(topics) });
    return res?.data ?? res;
  }
  /** Unsubscribe this registered device from push topics. */
  async unsubscribeTopics(publishableKey, deviceToken, topics) {
    const res = await this.post("/push/topics/unsubscribe", { publishable_key: pk(publishableKey), token: checkToken(deviceToken), topics: pushTopics(topics) });
    return res?.data ?? res;
  }
  /**
   * Report that a notification was opened; `messageId` is its `catz_id` data
   * field. Pass the device's FCM registration token whenever the app has it:
   * the open is then verified (only the device the notification was
   * delivered to can report it) and the first verified report fires the
   * `push.opened` webhook. Without a token the open is still recorded (as
   * in apps built before the token was sent) but no webhook fires.
   * Resolves `{ recorded, verified }`.
   */
  async opened(publishableKey, messageId, deviceToken) {
    const body = { publishable_key: pk(publishableKey), message_id: uuid(messageId, "messageId") };
    if (deviceToken !== void 0 && deviceToken !== null && String(deviceToken).trim() !== "") body.token = checkToken(deviceToken);
    const res = await this.post("/push/opened", body);
    return res?.data ?? res;
  }
};
function pushTopics(v, max = 20) {
  if (!Array.isArray(v) || v.length === 0 || v.length > max) throw new Error(`'topics' must list 1\u2013${max} topic names`);
  return v.map((t) => pushTopic(t));
}
function pushTopic(t) {
  if (typeof t !== "string" || !PUSH_TOPIC_NAME.test(t.trim())) throw new Error("A push topic is 1\u201364 characters of letters, digits, _ . ~ -");
  return t.trim();
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  CATZ_PUSH_TAP_MESSAGE,
  CatzPush,
  CatzPushKeyStore,
  PushDevicesApi,
  buildRegisterDevicePayload,
  catzPushData,
  generateDeviceKeys,
  isSealedPush,
  openPushPayload,
  pushTopics
});
