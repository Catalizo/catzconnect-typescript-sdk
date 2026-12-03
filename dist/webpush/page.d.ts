import type { DeviceKeys } from "../sealed";
import { CatzPushKeyStore } from "./key-store";
import type { CatzNotificationOptions, CatzPushTap, CatzPushWebOptions } from "./shared";
/** The parts of `navigator.serviceWorker` used here. */
export interface CatzServiceWorkerContainer {
    addEventListener(type: "message", listener: (e: {
        data: unknown;
    }) => void): void;
    removeEventListener(type: "message", listener: (e: {
        data: unknown;
    }) => void): void;
    startMessages?(): void;
    getRegistration?(): Promise<{
        showNotification(title: string, options?: CatzNotificationOptions): Promise<unknown>;
    } | undefined>;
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
export declare abstract class CatzPush {
    private static _keys;
    private static _options;
    private static _onTap;
    private static _listeners;
    private static _launchTap;
    private static _sw;
    private static _onMessage;
    /** The keys `init` loaded, created or was given. */
    static get keys(): DeviceKeys | null;
    /** The tap that opened this page, if one did (set by `init`). */
    static get launchTap(): CatzPushTap | null;
    /** True for a Catz Connect sealed push: a data map or a whole Firebase / FCM payload. */
    static isCatzMessage(input: unknown): boolean;
    /**
     * Loads (or creates and stores) this device's keys, saves `options` for
     * the service worker, starts receiving taps and delivers the tap that
     * opened this page. Returns the keys — send `publicKey` to your backend
     * with the FCM token (as `device_key`). Calling it again updates keys,
     * options and `onTap`.
     */
    static init(o?: CatzPushInitOptions): Promise<DeviceKeys>;
    /** Adds a tap listener (besides `onTap`). Returns a function that removes it. */
    static addTapListener(fn: TapListener): () => void;
    /**
     * Delivers a tap message from the service worker. `init` listens for them
     * already; call this when your app handles `navigator.serviceWorker`
     * messages itself. False for other messages.
     */
    static handleTapMessage(message: unknown): boolean;
    /**
     * Asks for permission to show notifications. True when granted. Call it
     * from a user gesture (a click): browsers ignore or block it otherwise.
     */
    static requestPermission(): Promise<boolean>;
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
    static show(input: unknown): Promise<boolean>;
    /** Stops listening for taps and forgets keys and options (they stay in the key store). */
    static dispose(): void;
    private static deliver;
    /** No handler: follow a same-origin link in this tab. */
    private static defaultTap;
}
export {};
