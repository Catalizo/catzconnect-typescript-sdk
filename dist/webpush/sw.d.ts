import { CatzPushKeyStore } from "./key-store";
import type { CatzNotificationOptions, CatzPushTapMessage, CatzPushWebOptions } from "./shared";
/** The parts of a `PushEvent` used here. */
export interface CatzSWPushEvent {
    readonly data: {
        json(): unknown;
    } | null;
    waitUntil(p: Promise<unknown>): void;
}
/** The parts of a `NotificationEvent` used here. */
export interface CatzSWNotificationEvent {
    readonly notification: {
        readonly data?: unknown;
        close(): void;
    };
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
        matchAll(options: {
            type: "window";
            includeUncontrolled: boolean;
        }): Promise<ReadonlyArray<CatzSWWindowClient>>;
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
/**
 * The service worker API. `catzPushServiceWorker()` configures it and adds
 * the listeners; the methods are for service workers that route events
 * themselves (for example with Firebase's `firebase-messaging-sw.js`).
 */
export declare const CatzPushSW: {
    /** Sets options / key store / scope without adding listeners. */
    configure(config?: CatzPushServiceWorkerConfig): void;
    /** True for a Catz Connect sealed push in any shape `catzPushData` accepts. */
    isCatzMessage(input: unknown): boolean;
    /**
     * Opens and shows a sealed push given its data (`payload.data` from
     * Firebase's `onBackgroundMessage`) or a whole payload. Resolves false,
     * showing nothing, when it is not a Catz Connect sealed push, so you can
     * chain your own handling. When the push cannot be opened a neutral
     * fallback notification is shown (resolves true).
     */
    handleData(input: unknown): Promise<boolean>;
    /**
     * The `push` listener: for a Catz Connect push, calls `event.waitUntil`
     * with the display and returns true; returns false for anything else
     * (not JSON, not Catz Connect).
     */
    handlePush(event: CatzSWPushEvent): boolean;
    /**
     * The `notificationclick` listener: for a notification Catz Connect showed,
     * closes it, then focuses a tab of the site and posts the tap to it, or
     * opens the link (same-origin or https only) / `defaultUrl` in a new
     * window. Returns false for other notifications.
     */
    handleNotificationClick(event: CatzSWNotificationEvent): boolean;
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
export declare function catzPushServiceWorker(config?: CatzPushServiceWorkerConfig): typeof CatzPushSW;
