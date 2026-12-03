/**
 * `CatzPushKeyStore`: this device's push keypair (and the web display
 * options and FCM token) in IndexedDB, readable from the page AND the service worker —
 * `localStorage` does not exist in a service worker.
 *
 * Browser safe: no Node built-ins, no dependencies; a small promise wrapper
 * over `indexedDB`.
 */
import type { DeviceKeys } from "../sealed";
import { generateDeviceKeys } from "../sealed";
import type { CatzPushTapMessage, CatzPushWebOptions } from "./shared";
import { cleanOptions } from "./shared";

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

/** Record key of the display options saved by `CatzPush.init`. */
const OPTIONS_KEY = "display_options";
/** Record key of the FCM token, for verified open reports from the service worker. */
const TOKEN_KEY = "fcm_token";
/** Record key of a tap that opened a new window, for the page to pick up. */
const PENDING_TAP_KEY = "pending_tap";

function validKeys(v: unknown): v is DeviceKeys {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return typeof o.publicKey === "string" && o.publicKey !== "" && typeof o.privateKey === "string" && o.privateKey !== "";
}

function openDb(f: IDBFactory, name: string, store: string, version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = version === undefined ? f.open(name) : f.open(name, version);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
    };
    r.onsuccess = () => {
      const db = r.result;
      // Another context (page / service worker) upgrading: let it.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    r.onerror = () => reject(r.error ?? new Error(`CatzPushKeyStore: cannot open IndexedDB "${name}"`));
  });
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
export class CatzPushKeyStore {
  static readonly defaultDbName = "catzconnect";
  static readonly defaultStore = "push";
  static readonly defaultKey = "device_keys";

  readonly dbName: string;
  readonly store: string;
  readonly key: string;
  private readonly factory?: IDBFactory;

  constructor(options: CatzPushKeyStoreOptions = {}) {
    this.dbName = options.dbName || CatzPushKeyStore.defaultDbName;
    this.store = options.store || CatzPushKeyStore.defaultStore;
    this.key = options.key || CatzPushKeyStore.defaultKey;
    this.factory = options.indexedDB;
  }

  private async db(): Promise<IDBDatabase> {
    const f = this.factory ?? (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    if (!f) throw new Error("CatzPushKeyStore: IndexedDB is not available here");
    let db = await openDb(f, this.dbName, this.store);
    if (!db.objectStoreNames.contains(this.store)) {
      // The database exists without our store (a custom `store` name): add it.
      const v = db.version + 1;
      db.close();
      db = await openDb(f, this.dbName, this.store, v);
    }
    return db;
  }

  /** One transaction; resolves with what `fn` set once it commits. */
  private async run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore, set: (v: T) => void) => void): Promise<T> {
    const db = await this.db();
    return new Promise<T>((resolve, reject) => {
      let result: T;
      let tx: IDBTransaction;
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

  private get(key: string): Promise<unknown> {
    return this.run<unknown>("readonly", (s, set) => {
      const r = s.get(key);
      r.onsuccess = () => set(r.result);
    });
  }

  private put(key: string, value: unknown): Promise<void> {
    return this.run<void>("readwrite", (s) => {
      s.put(value, key);
    });
  }

  private remove(key: string): Promise<void> {
    return this.run<void>("readwrite", (s) => {
      s.delete(key);
    });
  }

  /** The stored keypair, or `null`. */
  async load(): Promise<DeviceKeys | null> {
    const v = await this.get(this.key);
    return validKeys(v) ? { publicKey: v.publicKey, privateKey: v.privateKey } : null;
  }

  /** Stores `keys`, replacing any stored pair. */
  async save(keys: DeviceKeys): Promise<void> {
    if (!validKeys(keys)) throw new Error("CatzPushKeyStore.save: keys must have publicKey and privateKey");
    await this.put(this.key, { publicKey: keys.publicKey, privateKey: keys.privateKey });
  }

  /**
   * Deletes the stored keypair (sign-out). Notifications sealed to it can no
   * longer be opened; unregister the device on your backend too.
   */
  async delete(): Promise<void> {
    await this.remove(this.key);
  }

  /**
   * The stored keypair, or a new one generated and stored. When two
   * contexts race, both get the pair stored first.
   */
  async loadOrCreate(): Promise<DeviceKeys> {
    const existing = await this.load();
    if (existing) return existing;
    const fresh = await generateDeviceKeys();
    return this.run<DeviceKeys>("readwrite", (s, set) => {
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
  async loadOptions(): Promise<CatzPushWebOptions | null> {
    const v = await this.get(OPTIONS_KEY);
    return v && typeof v === "object" ? cleanOptions(v) : null;
  }

  /** Saves display options for the service worker (unknown fields are dropped). */
  async saveOptions(options: CatzPushWebOptions): Promise<void> {
    await this.put(OPTIONS_KEY, cleanOptions(options));
  }

  /**
   * Stores this device's FCM registration token, so the service worker can
   * pass it to `PushDevicesApi.opened` (a verified open fires `push.opened`).
   */
  async saveToken(token: string): Promise<void> {
    if (typeof token !== "string" || token.trim() === "") throw new Error("CatzPushKeyStore.saveToken: token is required");
    await this.put(TOKEN_KEY, token.trim());
  }

  /** The stored FCM token, or `null`. */
  async loadToken(): Promise<string | null> {
    const v = await this.get(TOKEN_KEY);
    return typeof v === "string" && v !== "" ? v : null;
  }

  /** Deletes the stored FCM token (sign-out). */
  async deleteToken(): Promise<void> {
    await this.remove(TOKEN_KEY);
  }

  /** @internal The service worker records a tap before it opens a new window. */
  async savePendingTap(tap: CatzPushTapMessage, now = Date.now()): Promise<void> {
    await this.put(PENDING_TAP_KEY, { ...tap, at: now });
  }

  /** @internal The page takes (reads and deletes) a recent pending tap. */
  async takePendingTap(maxAgeMs = 5 * 60_000, now = Date.now()): Promise<CatzPushTapMessage | null> {
    const v = await this.run<unknown>("readwrite", (s, set) => {
      const r = s.get(PENDING_TAP_KEY);
      r.onsuccess = () => {
        set(r.result);
        if (r.result !== undefined) s.delete(PENDING_TAP_KEY);
      };
    });
    if (!v || typeof v !== "object") return null;
    const o = v as Record<string, unknown> & { at?: unknown };
    if (typeof o.at !== "number" || now - o.at > maxAgeMs || now < o.at - 60_000) return null;
    const { at: _at, ...tap } = o;
    return tap as unknown as CatzPushTapMessage;
  }
}
