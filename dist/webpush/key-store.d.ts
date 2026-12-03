/**
 * `CatzPushKeyStore`: this device's push keypair (and the web display
 * options and FCM token) in IndexedDB, readable from the page AND the service worker —
 * `localStorage` does not exist in a service worker.
 *
 * Browser safe: no Node built-ins, no dependencies; a small promise wrapper
 * over `indexedDB`.
 */
import type { DeviceKeys } from "../sealed";
import type { CatzPushTapMessage, CatzPushWebOptions } from "./shared";
export interface CatzPushKeyStoreOptions {
    /** IndexedDB database name. Default `"catzconnect"`. */
    dbName?: string;
    /** Object store name. Default `"push"`. */
    store?: string;
    /** Record key of the keypair. Default `"device_keys"`. */
    key?: string;
    /** The `IDBFactory` to use. Default `globalThis.indexedDB` (page or service worker). */
    indexedDB?: IDBFactory;
}
/**
 * Saves, loads and deletes this device's push keypair (`DeviceKeys`) in
 * IndexedDB, plus the web display options `CatzPush.init` saves for the
 * service worker.
 *
 * Use the same settings on the page and in the service worker (the defaults
 * on both sides match). The record is
 * `indexedDB["catzconnect"].push["device_keys"] = {publicKey, privateKey}`
 * (standard base64). The private key never leaves the browser profile.
 */
export declare class CatzPushKeyStore {
    static readonly defaultDbName = "catzconnect";
    static readonly defaultStore = "push";
    static readonly defaultKey = "device_keys";
    readonly dbName: string;
    readonly store: string;
    readonly key: string;
    private readonly factory?;
    constructor(options?: CatzPushKeyStoreOptions);
    private db;
    /** One transaction; resolves with what `fn` set once it commits. */
    private run;
    private get;
    private put;
    private remove;
    /** The stored keypair, or `null`. */
    load(): Promise<DeviceKeys | null>;
    /** Stores `keys`, replacing any stored pair. */
    save(keys: DeviceKeys): Promise<void>;
    /**
     * Deletes the stored keypair (sign-out). Notifications sealed to it can no
     * longer be opened; unregister the device on your backend too.
     */
    delete(): Promise<void>;
    /**
     * The stored keypair, or a new one generated and stored. When two
     * contexts race, both get the pair stored first.
     */
    loadOrCreate(): Promise<DeviceKeys>;
    /** The display options `CatzPush.init` saved, or `null`. */
    loadOptions(): Promise<CatzPushWebOptions | null>;
    /** Saves display options for the service worker (unknown fields are dropped). */
    saveOptions(options: CatzPushWebOptions): Promise<void>;
    /**
     * Stores this device's FCM registration token, so the service worker can
     * pass it to `PushDevicesApi.opened` (a verified open fires `push.opened`).
     */
    saveToken(token: string): Promise<void>;
    /** The stored FCM token, or `null`. */
    loadToken(): Promise<string | null>;
    /** Deletes the stored FCM token (sign-out). */
    deleteToken(): Promise<void>;
    /** @internal The service worker records a tap before it opens a new window. */
    savePendingTap(tap: CatzPushTapMessage, now?: number): Promise<void>;
    /** @internal The page takes (reads and deletes) a recent pending tap. */
    takePendingTap(maxAgeMs?: number, now?: number): Promise<CatzPushTapMessage | null>;
}
