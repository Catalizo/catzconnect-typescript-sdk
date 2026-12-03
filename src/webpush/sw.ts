/**
 * The service worker side of web push: opens sealed Catz Connect pushes and
 * shows them — also when no tab of the site is open — and handles clicks.
 *
 * Browser safe: no Node built-ins, no DOM-only APIs (it runs in a
 * ServiceWorkerGlobalScope).
 */
import { openPushPayload } from "../sealed";
import type { PushContent } from "../sealed";
import { CatzPushKeyStore } from "./key-store";
import {
  buildNotification,
  catzNotificationData,
  catzPushData,
  mergeOptions,
  safeLink,
  tapMessage,
} from "./shared";
import type { CatzNotificationData, CatzNotificationOptions, CatzPushTapMessage, CatzPushWebOptions } from "./shared";

// Minimal structural types: the DOM lib has no ServiceWorkerGlobalScope,
// PushEvent or NotificationEvent, and the package does not use the WebWorker lib.

/** The parts of a `PushEvent` used here. */
export interface CatzSWPushEvent {
  readonly data: { json(): unknown } | null;
  waitUntil(p: Promise<unknown>): void;
}

/** The parts of a `NotificationEvent` used here. */
export interface CatzSWNotificationEvent {
  readonly notification: { readonly data?: unknown; close(): void };
  readonly action?: string;
  waitUntil(p: Promise<unknown>): void;
}

/** The parts of a `WindowClient` used here. */
export interface CatzSWWindowClient {
  readonly url: string;
  readonly focused?: boolean;
  focus(): Promise<unknown>;
  postMessage(message: unknown): void;
}

/** The parts of a `ServiceWorkerGlobalScope` (`self`) used here. */
export interface CatzServiceWorkerScope {
  addEventListener(type: "push", listener: (e: CatzSWPushEvent) => void): void;
  addEventListener(type: "notificationclick", listener: (e: CatzSWNotificationEvent) => void): void;
  readonly registration: {
    readonly scope: string;
    showNotification(title: string, options?: CatzNotificationOptions): Promise<unknown>;
  };
  readonly clients: {
    matchAll(options: { type: "window"; includeUncontrolled: boolean }): Promise<ReadonlyArray<CatzSWWindowClient>>;
    openWindow(url: string): Promise<unknown>;
  };
}

export interface CatzPushServiceWorkerConfig {
  /**
   * Display options. Options saved by `CatzPush.init` on the page (in
   * IndexedDB) take precedence over these.
   */
  options?: CatzPushWebOptions;
  /** Where the keys are. Default `new CatzPushKeyStore()` (same as the page's default). */
  keyStore?: CatzPushKeyStore;
  /**
   * Where a tap goes when the notification has no allowed `link`
   * (`options.defaultUrl`). Same-origin path or https URL. Default: the
   * service worker's scope (the site root for Firebase's
   * `/firebase-cloud-messaging-push-scope`).
   */
  onTapUrl?: string;
  /**
   * Called in the service worker on every click on a Catz Connect
   * notification, alongside the focus / open (awaited inside
   * `event.waitUntil`; errors are ignored). For example, report the open
   * with `PushDevicesApi.opened` when no tab may be open to do it.
   */
  onClick?: (tap: CatzPushTapMessage) => unknown;
  /** Register the `push` listener. Default true; false when Firebase's `onBackgroundMessage` calls `CatzPushSW.handleData`. */
  push?: boolean;
  /** Register the `notificationclick` listener. Default true. */
  notificationClick?: boolean;
  /** The service worker global. Default `self`. For tests. */
  scope?: CatzServiceWorkerScope;
}

interface State {
  options: CatzPushWebOptions;
  keyStore: CatzPushKeyStore;
  onClick?: (tap: CatzPushTapMessage) => unknown;
  scope?: CatzServiceWorkerScope;
}

const state: State = { options: {}, keyStore: new CatzPushKeyStore() };
const registered = new WeakMap<object, { push: boolean; click: boolean }>();

function scopeOf(): CatzServiceWorkerScope {
  const g = globalThis as unknown as { registration?: unknown; clients?: unknown };
  const s = state.scope ?? (g.registration && g.clients ? (globalThis as unknown as CatzServiceWorkerScope) : undefined);
  if (!s) throw new Error("catzconnect/push-sw runs in a service worker");
  return s;
}

async function effectiveOptions(): Promise<CatzPushWebOptions> {
  let saved: CatzPushWebOptions | null = null;
  try {
    saved = await state.keyStore.loadOptions();
  } catch {
    // IndexedDB unavailable: use the service worker's options.
  }
  return mergeOptions(state.options, saved);
}

/**
 * The directory of the registration's scope: the base for relative links and
 * the default tap target. For Firebase's `firebase-messaging-sw.js` (scope
 * `/firebase-cloud-messaging-push-scope`) that is the site root.
 */
function baseUrl(scope: CatzServiceWorkerScope): string {
  return new URL("./", scope.registration.scope).href;
}

async function display(data: Record<string, string>): Promise<boolean> {
  const scope = scopeOf();
  const base = baseUrl(scope);
  const options = await effectiveOptions();
  let content: PushContent | null = null;
  try {
    const keys = await state.keyStore.load();
    if (keys) content = await openPushPayload(data, keys);
  } catch {
    // Sealed to another key, corrupt, or no storage: neutral fallback below.
    content = null;
  }
  const n = buildNotification(content, data, options, base);
  await scope.registration.showNotification(n.title, n.options);
  return true;
}

async function onClick(d: CatzNotificationData): Promise<void> {
  const scope = scopeOf();
  const base = baseUrl(scope);
  const options = await effectiveOptions();
  const link = safeLink(d.link, base);
  const target = link ?? safeLink(options.defaultUrl, base) ?? base;
  const message = tapMessage(d, link);
  // The app's hook runs alongside: focus / openWindow must not wait for it.
  const hook = state.onClick
    ? Promise.resolve()
        .then(() => state.onClick!(message))
        .catch(() => undefined)
    : Promise.resolve();
  try {
    await route(scope, base, target, message);
  } finally {
    await hook;
  }
}

async function route(scope: CatzServiceWorkerScope, base: string, target: string, message: CatzPushTapMessage): Promise<void> {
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
      // Focus a tab of the site and let the page route the tap (CatzPush.init's onTap).
      const c = ours.find((x) => x.url === target) ?? ours.find((x) => x.focused) ?? ours[0];
      try {
        await c.focus();
      } catch {
        // focus can be refused; the message still arrives
      }
      c.postMessage(message);
      return;
    }
    // No tab: the new page picks the tap up in CatzPush.init (launchedApp).
    try {
      await state.keyStore.savePendingTap(message);
    } catch {
      // storage unavailable: the window still opens
    }
    await scope.clients.openWindow(target);
    return;
  }

  // An https link on another site: open it; tell an open tab of ours so the
  // app can still report the open.
  if (ours.length > 0) ours[0].postMessage(message);
  await scope.clients.openWindow(target);
}

/**
 * The service worker API. `catzPushServiceWorker()` configures it and adds
 * the listeners; the methods are for service workers that route events
 * themselves (for example with Firebase's `firebase-messaging-sw.js`).
 */
export const CatzPushSW = {
  /** Sets options / key store / scope without adding listeners. */
  configure(config: CatzPushServiceWorkerConfig = {}): void {
    state.options = mergeOptions(config.options, config.onTapUrl !== undefined ? { defaultUrl: config.onTapUrl } : undefined);
    if (config.keyStore) state.keyStore = config.keyStore;
    if (config.scope) state.scope = config.scope;
    state.onClick = config.onClick;
  },

  /** True for a Catz Connect sealed push in any shape `catzPushData` accepts. */
  isCatzMessage(input: unknown): boolean {
    return catzPushData(input) !== null;
  },

  /**
   * Opens and shows a sealed push given its data (`payload.data` from
   * Firebase's `onBackgroundMessage`) or a whole payload. Resolves false,
   * showing nothing, when it is not a Catz Connect sealed push, so you can
   * chain your own handling. When the push cannot be opened a neutral
   * fallback notification is shown (resolves true).
   */
  async handleData(input: unknown): Promise<boolean> {
    const data = catzPushData(input);
    if (!data) return false;
    return display(data);
  },

  /**
   * The `push` listener: for a Catz Connect push, calls `event.waitUntil`
   * with the display and returns true; returns false for anything else
   * (not JSON, not Catz Connect).
   */
  handlePush(event: CatzSWPushEvent): boolean {
    let json: unknown;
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
  handleNotificationClick(event: CatzSWNotificationEvent): boolean {
    const d = catzNotificationData(event.notification?.data);
    if (!d) return false;
    event.notification.close();
    event.waitUntil(onClick(d));
    return true;
  },
};

/**
 * Call once at the top level of your service worker:
 *
 * ```js
 * import { catzPushServiceWorker } from "catzconnect/push-sw";
 * catzPushServiceWorker({ options: { icon: "/icon-192.png" } });
 * ```
 *
 * Adds `push` and `notificationclick` listeners to `self`. They ignore
 * messages and notifications that are not Catz Connect's, so your own
 * listeners keep working. Returns `CatzPushSW`.
 */
export function catzPushServiceWorker(config: CatzPushServiceWorkerConfig = {}): typeof CatzPushSW {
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
