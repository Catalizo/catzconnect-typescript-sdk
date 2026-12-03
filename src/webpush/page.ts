/**
 * `CatzPush` on a web page: this device's keys, taps on notifications the
 * service worker showed, and showing pushes that arrive while a tab is in
 * the foreground (Firebase JS SDK `onMessage`).
 *
 * Browser safe: no Node built-ins. Nothing touches the DOM at import time.
 */
import { isSealedPush, openPushPayload } from "../sealed";
import type { DeviceKeys, PushContent } from "../sealed";
import { CatzPushKeyStore } from "./key-store";
import { CATZ_PUSH_TAP_MESSAGE, buildNotification, catzPushData, cleanOptions, safeLink } from "./shared";
import type { CatzNotificationOptions, CatzPushTap, CatzPushTapMessage, CatzPushWebOptions } from "./shared";

/** The parts of `navigator.serviceWorker` used here. */
export interface CatzServiceWorkerContainer {
  addEventListener(type: "message", listener: (e: { data: unknown }) => void): void;
  removeEventListener(type: "message", listener: (e: { data: unknown }) => void): void;
  startMessages?(): void;
  getRegistration?(): Promise<{ showNotification(title: string, options?: CatzNotificationOptions): Promise<unknown> } | undefined>;
}

export interface CatzPushInitOptions {
  /**
   * This device's keys. When omitted, the keys in `keyStore` are used, or a
   * new pair is generated and stored. Keys given here are saved to
   * `keyStore` too: the service worker reads them from there.
   */
  keys?: DeviceKeys;
  /** Where the keys live. Default `new CatzPushKeyStore()` — the service worker's default too. */
  keyStore?: CatzPushKeyStore;
  /** Display options; saved for the service worker. */
  options?: CatzPushWebOptions;
  /**
   * Called for every tap on a sealed notification: taps the service worker
   * posts to an open tab, and the tap that opened this page (before `init`
   * resolves, with `launchedApp: true`). Without `onTap` (and no
   * `addTapListener`), a tap with a same-origin `link` navigates this tab
   * there.
   */
  onTap?: (tap: CatzPushTap) => void;
  /** Default `navigator.serviceWorker`. */
  serviceWorker?: CatzServiceWorkerContainer;
}

type TapListener = (tap: CatzPushTap) => void;

function tapFrom(m: unknown, launchedApp: boolean): CatzPushTap | null {
  if (!m || typeof m !== "object") return null;
  const o = m as Partial<CatzPushTapMessage>;
  if (o.type !== CATZ_PUSH_TAP_MESSAGE) return null;
  const data: Record<string, string> = {};
  if (o.data && typeof o.data === "object") {
    for (const [k, v] of Object.entries(o.data)) if (typeof v === "string") data[k] = v;
  }
  return {
    data,
    launchedApp,
    ...(typeof o.link === "string" && o.link !== "" ? { link: o.link } : {}),
    ...(typeof o.messageId === "string" && o.messageId !== "" ? { messageId: o.messageId } : {}),
  };
}

function pageHref(): string | undefined {
  const l = (globalThis as { location?: { href?: string } }).location;
  return typeof l?.href === "string" ? l.href : undefined;
}

/**
 * Sealed (end-to-end encrypted) web push on the page. Pair it with
 * `catzPushServiceWorker()` from "catzconnect/push-sw" in your service
 * worker, which shows notifications when no tab is in the foreground or
 * none is open.
 *
 * ```ts
 * const keys = await CatzPush.init({ onTap: (t) => router.push(t.link ?? "/") });
 * // send keys.publicKey to your backend with the FCM token (device_key)
 * onMessage(messaging, (p) => CatzPush.show(p.data)); // foreground, Firebase JS SDK
 * ```
 */
export abstract class CatzPush {
  private static _keys: DeviceKeys | null = null;
  private static _options: CatzPushWebOptions = {};
  private static _onTap: TapListener | undefined;
  private static _listeners = new Set<TapListener>();
  private static _launchTap: CatzPushTap | null = null;
  private static _sw: CatzServiceWorkerContainer | undefined;
  private static _onMessage: ((e: { data: unknown }) => void) | undefined;

  /** The keys `init` loaded, created or was given. */
  static get keys(): DeviceKeys | null {
    return this._keys;
  }

  /** The tap that opened this page, if one did (set by `init`). */
  static get launchTap(): CatzPushTap | null {
    return this._launchTap;
  }

  /** True for a Catz Connect sealed push: a data map or a whole Firebase / FCM payload. */
  static isCatzMessage(input: unknown): boolean {
    return catzPushData(input) !== null;
  }

  /**
   * Loads (or creates and stores) this device's keys, saves `options` for
   * the service worker, starts receiving taps and delivers the tap that
   * opened this page. Returns the keys — send `publicKey` to your backend
   * with the FCM token (as `device_key`). Calling it again updates keys,
   * options and `onTap`.
   */
  static async init(o: CatzPushInitOptions = {}): Promise<DeviceKeys> {
    const store = o.keyStore ?? new CatzPushKeyStore();
    let keys: DeviceKeys;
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

    const sw = o.serviceWorker ?? (globalThis as { navigator?: { serviceWorker?: CatzServiceWorkerContainer } }).navigator?.serviceWorker;
    if (sw && sw !== this._sw) {
      if (this._sw && this._onMessage) this._sw.removeEventListener("message", this._onMessage);
      this._onMessage = (e) => {
        this.handleTapMessage(e?.data);
      };
      sw.addEventListener("message", this._onMessage);
      // Messages that arrived before DOMContentLoaded are queued until this.
      sw.startMessages?.();
      this._sw = sw;
    }

    let pending: CatzPushTapMessage | null = null;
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
  static addTapListener(fn: TapListener): () => void {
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
  static handleTapMessage(message: unknown): boolean {
    const tap = tapFrom(message, false);
    if (!tap) return false;
    this.deliver(tap);
    return true;
  }

  /**
   * Asks for permission to show notifications. True when granted. Call it
   * from a user gesture (a click): browsers ignore or block it otherwise.
   */
  static async requestPermission(): Promise<boolean> {
    const N = (globalThis as { Notification?: { requestPermission(): Promise<string> } }).Notification;
    if (!N) return false;
    return (await N.requestPermission()) === "granted";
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
  static async show(input: unknown): Promise<boolean> {
    const keys = this._keys;
    if (!keys) throw new Error("Call CatzPush.init() first");
    const data = catzPushData(input);
    if (!data || !isSealedPush(data)) return false;

    let content: PushContent;
    try {
      content = await openPushPayload(data, keys);
    } catch {
      return false;
    }
    const N = (globalThis as { Notification?: { permission?: string } }).Notification;
    if (N && N.permission !== undefined && N.permission !== "granted") return false;

    const base = pageHref() ?? "https://invalid.invalid/";
    const n = buildNotification(content, data, this._options, base);
    const reg = this._sw?.getRegistration ? await this._sw.getRegistration() : undefined;
    if (reg) {
      await reg.showNotification(n.title, n.options);
      return true;
    }
    const Ctor = (globalThis as { Notification?: new (t: string, o?: CatzNotificationOptions) => { onclick: unknown; close(): void } }).Notification;
    if (typeof Ctor !== "function") return false;
    const shown = new Ctor(n.title, n.options);
    const d = n.options.data!;
    shown.onclick = () => {
      shown.close();
      (globalThis as { focus?: () => void }).focus?.();
      this.deliver({
        data: d.data,
        launchedApp: false,
        ...(d.link ? { link: d.link } : {}),
        ...(d.messageId ? { messageId: d.messageId } : {}),
      });
    };
    return true;
  }

  /** Stops listening for taps and forgets keys and options (they stay in the key store). */
  static dispose(): void {
    if (this._sw && this._onMessage) this._sw.removeEventListener("message", this._onMessage);
    this._sw = undefined;
    this._onMessage = undefined;
    this._keys = null;
    this._options = {};
    this._onTap = undefined;
    this._listeners.clear();
    this._launchTap = null;
  }

  private static deliver(tap: CatzPushTap): void {
    const handlers = [...(this._onTap ? [this._onTap] : []), ...this._listeners];
    if (handlers.length === 0) {
      this.defaultTap(tap);
      return;
    }
    for (const h of handlers) {
      try {
        h(tap);
      } catch (e) {
        // One failing handler must not stop the others.
        setTimeout(() => {
          throw e;
        });
      }
    }
  }

  /** No handler: follow a same-origin link in this tab. */
  private static defaultTap(tap: CatzPushTap): void {
    const href = pageHref();
    if (!href || !tap.link) return;
    const link = safeLink(tap.link, href);
    if (!link || new URL(link).origin !== new URL(href).origin || link === href) return;
    (globalThis as { location?: { assign?(u: string): void } }).location?.assign?.(link);
  }
}
