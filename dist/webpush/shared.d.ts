/**
 * Shared by the page (`CatzPush`, "catzconnect/push") and the service worker
 * (`catzPushServiceWorker`, "catzconnect/push-sw"): display options, the
 * notification built from a sealed push, tap messages and link checks.
 *
 * Browser safe: no Node built-ins, no DOM access at import time.
 */
import type { PushContent } from "../sealed";
/** `type` of the `postMessage` the service worker sends a page on a tap. */
export declare const CATZ_PUSH_TAP_MESSAGE = "catzconnect:push-tap";
/** Default title of the neutral notification shown when a push cannot be opened. */
export declare const DEFAULT_FALLBACK_TITLE = "New notification";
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
/** Keeps the known, well-typed option values (for storing and merging). */
export declare function cleanOptions(o: unknown): CatzPushWebOptions;
/** Later layers win; undefined values never override. */
export declare function mergeOptions(...layers: Array<CatzPushWebOptions | null | undefined>): CatzPushWebOptions;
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
export declare function catzPushData(input: unknown): Record<string, string> | null;
/**
 * An absolute URL for `link` when it may be opened: same-origin as `base`
 * (http or https) or any https URL. Everything else — `javascript:`,
 * `data:`, plain http to another origin, garbage — is `undefined`.
 */
export declare function safeLink(link: unknown, base: string): string | undefined;
/**
 * The title and `showNotification` options for an opened push (`content`),
 * or for the neutral fallback when `content` is `null`.
 */
export declare function buildNotification(content: PushContent | null, data: Record<string, string>, options: CatzPushWebOptions, base: string): {
    title: string;
    options: CatzNotificationOptions;
};
/** The `CatzNotificationData` of a notification, or `null` when Catz Connect did not show it. */
export declare function catzNotificationData(d: unknown): CatzNotificationData | null;
/** A tap message from notification data. */
export declare function tapMessage(d: CatzNotificationData, link: string | undefined): CatzPushTapMessage;
