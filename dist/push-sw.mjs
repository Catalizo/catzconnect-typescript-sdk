import {
  CATZ_PUSH_TAP_MESSAGE,
  CatzPushKeyStore,
  DEFAULT_FALLBACK_TITLE,
  buildNotification,
  catzNotificationData,
  catzPushData,
  mergeOptions,
  safeLink,
  tapMessage
} from "./chunk-M75I6YMD.mjs";
import {
  isSealedPush,
  openPushPayload
} from "./chunk-NXH4SJXQ.mjs";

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
export {
  CATZ_PUSH_TAP_MESSAGE,
  CatzPushKeyStore,
  CatzPushSW,
  DEFAULT_FALLBACK_TITLE,
  catzPushData,
  catzPushServiceWorker,
  isSealedPush,
  openPushPayload,
  safeLink
};
