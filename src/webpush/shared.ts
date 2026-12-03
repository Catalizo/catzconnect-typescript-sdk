/**
 * Shared by the page (`CatzPush`, "catzconnect/push") and the service worker
 * (`catzPushServiceWorker`, "catzconnect/push-sw"): display options, the
 * notification built from a sealed push, tap messages and link checks.
 *
 * Browser safe: no Node built-ins, no DOM access at import time.
 */
import type { PushContent } from "../sealed";
import { isSealedPush } from "../sealed";

/** `type` of the `postMessage` the service worker sends a page on a tap. */
export const CATZ_PUSH_TAP_MESSAGE = "catzconnect:push-tap";

/** Default title of the neutral notification shown when a push cannot be opened. */
export const DEFAULT_FALLBACK_TITLE = "New notification";

/**
 * How sealed notifications are shown on the web. Every value is optional.
 *
 * The options given to `CatzPush.init` are saved in IndexedDB
 * (`CatzPushKeyStore`), so the service worker uses the same ones even when
 * no tab of the site is open.
 */
export interface CatzPushWebOptions {
  /** Notification icon URL (for example `/icon-192.png`). */
  icon?: string;
  /** Monochrome badge URL (Android Chrome's status bar). */
  badge?: string;
  /**
   * Show the notification's `image` (https or same-origin URLs only). Default
   * true. Chrome shows it; Firefox and Safari ignore notification images.
   */
  showImages?: boolean;
  /**
   * Title of the neutral notification shown when a sealed push cannot be
   * opened (no keys stored, sealed to another key, corrupt). Browsers
   * require every push to show a notification, so one is always shown.
   * Default "New notification".
   */
  fallbackTitle?: string;
  /** Body of the neutral notification. Default empty. */
  fallbackBody?: string;
  /** Title used when the sealed content has none. Default `fallbackTitle`. */
  defaultTitle?: string;
  /** Keep the notification until the user acts on it (Chrome desktop). */
  requireInteraction?: boolean;
  /** No sound or vibration. */
  silent?: boolean;
  /**
   * Where a tap goes when the notification has no (allowed) `link`:
   * a same-origin path or an https URL. Default: the service worker's scope
   * (the site root for Firebase's `/firebase-cloud-messaging-push-scope`).
   */
  defaultUrl?: string;
}

/** The user tapped (clicked) a sealed notification. */
export interface CatzPushTap {
  /** The notification's `link` (from `send()`), when it had an allowed one, as an absolute URL. */
  link?: string;
  /** The notification's `data` (from `send()`). */
  data: Record<string, string>;
  /** The message id (`catz_id`), for `pushDevices.opened(publishableKey, messageId, token)`. */
  messageId?: string;
  /** True when the tap opened this page (no tab of the site was open). */
  launchedApp: boolean;
}

/** The message a service worker posts to a page on a tap. */
export interface CatzPushTapMessage {
  type: typeof CATZ_PUSH_TAP_MESSAGE;
  link?: string;
  data: Record<string, string>;
  messageId?: string;
}

/** What a shown notification carries in `Notification.data`. */
export interface CatzNotificationData {
  catz: "1";
  link?: string;
  data: Record<string, string>;
  messageId?: string;
}

/** `showNotification` options (a superset of the DOM lib's, which lacks `image`). */
export interface CatzNotificationOptions {
  body?: string;
  icon?: string;
  badge?: string;
  image?: string;
  tag?: string;
  data?: CatzNotificationData;
  requireInteraction?: boolean;
  silent?: boolean;
}

const OPTION_STRINGS = ["icon", "badge", "fallbackTitle", "fallbackBody", "defaultTitle", "defaultUrl"] as const;
const OPTION_FLAGS = ["showImages", "requireInteraction", "silent"] as const;

/** Keeps the known, well-typed option values (for storing and merging). */
export function cleanOptions(o: unknown): CatzPushWebOptions {
  const out: CatzPushWebOptions = {};
  if (!o || typeof o !== "object") return out;
  const src = o as Record<string, unknown>;
  for (const k of OPTION_STRINGS) if (typeof src[k] === "string") out[k] = src[k] as string;
  for (const k of OPTION_FLAGS) if (typeof src[k] === "boolean") out[k] = src[k] as boolean;
  return out;
}

/** Later layers win; undefined values never override. */
export function mergeOptions(...layers: Array<CatzPushWebOptions | null | undefined>): CatzPushWebOptions {
  const out: CatzPushWebOptions = {};
  for (const l of layers) Object.assign(out, cleanOptions(l));
  return out;
}

function stringMap(o: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(o)) if (typeof v === "string") out[k] = v;
  return out;
}

/**
 * The Catz Connect data of a push, or `null` when it is not a sealed Catz
 * Connect push. Accepts every shape a web app meets:
 *
 * - the data map itself (`{catz_v, catz_sealed, catz_id}`): Firebase's
 *   `onMessage` / `onBackgroundMessage` `payload.data`;
 * - FCM's web push body (`event.data.json()` in a service worker):
 *   `{data: {...}, from, fcmMessageId, ...}`, with or without `notification`;
 * - a Firebase JS SDK `MessagePayload` (`{data, notification, from, ...}`).
 */
export function catzPushData(input: unknown): Record<string, string> | null {
  if (!input || typeof input !== "object") return null;
  const o = input as Record<string, unknown>;
  if (isSealedPush(o as Record<string, string>)) return stringMap(o);
  const d = o.data;
  if (d && typeof d === "object" && !Array.isArray(d) && isSealedPush(d as Record<string, string>)) {
    return stringMap(d as Record<string, unknown>);
  }
  return null;
}

/**
 * An absolute URL for `link` when it may be opened: same-origin as `base`
 * (http or https) or any https URL. Everything else — `javascript:`,
 * `data:`, plain http to another origin, garbage — is `undefined`.
 */
export function safeLink(link: unknown, base: string): string | undefined {
  if (typeof link !== "string" || link.trim() === "") return undefined;
  try {
    const b = new URL(base);
    const u = new URL(link.trim(), b);
    if (u.protocol === "https:") return u.href;
    if (u.protocol === "http:" && u.origin === b.origin) return u.href;
  } catch {
    // not a URL
  }
  return undefined;
}

/**
 * The title and `showNotification` options for an opened push (`content`),
 * or for the neutral fallback when `content` is `null`.
 */
export function buildNotification(
  content: PushContent | null,
  data: Record<string, string>,
  options: CatzPushWebOptions,
  base: string,
): { title: string; options: CatzNotificationOptions } {
  const messageId = typeof data.catz_id === "string" && data.catz_id !== "" ? data.catz_id : undefined;
  const fallbackTitle = options.fallbackTitle || DEFAULT_FALLBACK_TITLE;
  const n: CatzNotificationOptions = {};
  if (options.icon) n.icon = options.icon;
  if (options.badge) n.badge = options.badge;
  if (options.requireInteraction !== undefined) n.requireInteraction = options.requireInteraction;
  if (options.silent !== undefined) n.silent = options.silent;
  // One notification per message: a repeated delivery replaces it.
  if (messageId) n.tag = `catz:${messageId}`;

  if (!content) {
    n.body = options.fallbackBody ?? "";
    n.data = { catz: "1", data: {}, ...(messageId ? { messageId } : {}) };
    return { title: fallbackTitle, options: n };
  }

  n.body = content.body ?? "";
  if (options.showImages !== false && content.image) {
    const img = safeLink(content.image, base);
    if (img) n.image = img;
  }
  const link = safeLink(content.link, base);
  n.data = { catz: "1", data: { ...(content.data ?? {}) }, ...(link ? { link } : {}), ...(messageId ? { messageId } : {}) };
  const title = content.title || options.defaultTitle || fallbackTitle;
  return { title, options: n };
}

/** The `CatzNotificationData` of a notification, or `null` when Catz Connect did not show it. */
export function catzNotificationData(d: unknown): CatzNotificationData | null {
  if (!d || typeof d !== "object") return null;
  const o = d as Record<string, unknown>;
  if (o.catz !== "1") return null;
  return {
    catz: "1",
    data: o.data && typeof o.data === "object" ? stringMap(o.data as Record<string, unknown>) : {},
    ...(typeof o.link === "string" ? { link: o.link } : {}),
    ...(typeof o.messageId === "string" ? { messageId: o.messageId } : {}),
  };
}

/** A tap message from notification data. */
export function tapMessage(d: CatzNotificationData, link: string | undefined): CatzPushTapMessage {
  return {
    type: CATZ_PUSH_TAP_MESSAGE,
    data: d.data,
    ...(link ? { link } : {}),
    ...(d.messageId ? { messageId: d.messageId } : {}),
  };
}
