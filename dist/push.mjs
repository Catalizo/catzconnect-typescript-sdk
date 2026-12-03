import {
  PushDevicesApi,
  buildRegisterDevicePayload,
  pushTopics
} from "./chunk-LZKHBUKW.mjs";
import "./chunk-E2QWHFFB.mjs";
import {
  CATZ_PUSH_TAP_MESSAGE,
  CatzPushKeyStore,
  buildNotification,
  catzPushData,
  cleanOptions,
  safeLink
} from "./chunk-M75I6YMD.mjs";
import {
  generateDeviceKeys,
  isSealedPush,
  openPushPayload
} from "./chunk-NXH4SJXQ.mjs";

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
export {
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
};
