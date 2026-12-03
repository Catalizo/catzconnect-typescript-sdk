// A minimal in-memory IndexedDB for tests: open (with upgrades), object
// stores with out-of-line keys, get / put / delete, transactions that
// complete once their requests are done. Values are structured-cloned.

const later = (fn) => setImmediate(fn);

class FakeStore {
  constructor(tx, map) {
    this.tx = tx;
    this.map = map;
  }
  get(key) {
    return this.tx.request(() => (this.map.has(key) ? structuredClone(this.map.get(key)) : undefined));
  }
  put(value, key) {
    this.tx.writable();
    return this.tx.request(() => {
      this.map.set(key, structuredClone(value));
      return key;
    });
  }
  delete(key) {
    this.tx.writable();
    return this.tx.request(() => {
      this.map.delete(key);
      return undefined;
    });
  }
}

class FakeTx {
  constructor(db, map, mode) {
    this.db = db;
    this.map = map;
    this.mode = mode;
    this.pending = 0;
    this.finished = false;
    this.error = null;
    this.oncomplete = null;
    this.onerror = null;
    this.onabort = null;
    // readwrite transactions run one after another, as in IndexedDB.
    this.gate = Promise.resolve();
    this.release = () => {};
    if (mode === "readwrite") {
      const prev = db.factory.rwTail;
      let release;
      db.factory.rwTail = new Promise((r) => (release = r));
      this.release = release;
      this.gate = prev;
    }
    this.gate.then(() => later(() => this.maybeComplete()));
  }
  objectStore() {
    return new FakeStore(this, this.map);
  }
  writable() {
    if (this.mode !== "readwrite") throw new Error("ReadOnlyError");
    if (this.finished) throw new Error("TransactionInactiveError");
  }
  request(fn) {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
    this.pending++;
    this.gate.then(() => later(() => {
      try {
        req.result = fn();
        req.onsuccess?.({ target: req });
      } catch (e) {
        req.error = e;
        this.error = e;
        req.onerror?.({ target: req });
        this.finished = true;
        this.release();
        this.onerror?.();
        return;
      }
      this.pending--;
      this.maybeComplete();
    }));
    return req;
  }
  maybeComplete() {
    if (this.pending > 0 || this.finished) return;
    later(() => {
      if (this.pending > 0 || this.finished) return;
      this.finished = true;
      this.db.factory.commits++;
      this.release();
      this.oncomplete?.();
    });
  }
}

class FakeDB {
  constructor(factory, name, rec) {
    this.factory = factory;
    this.name = name;
    this.rec = rec;
    this.closed = false;
    this.upgrading = false;
    this.onversionchange = null;
    this.objectStoreNames = { contains: (n) => rec.stores.has(n) };
  }
  get version() {
    return this.rec.version;
  }
  createObjectStore(n) {
    if (!this.upgrading) throw new Error("InvalidStateError: not in an upgrade");
    this.rec.stores.set(n, new Map());
  }
  transaction(name, mode = "readonly") {
    if (this.closed) throw new Error("InvalidStateError: closed");
    if (!this.rec.stores.has(name)) throw new Error("NotFoundError: " + name);
    this.factory.open_tx++;
    return new FakeTx(this, this.rec.stores.get(name), mode);
  }
  close() {
    this.closed = true;
  }
}

export class FakeIDBFactory {
  constructor() {
    this.dbs = new Map();
    this.commits = 0;
    this.open_tx = 0;
    this.upgrades = 0;
    this.rwTail = Promise.resolve();
  }
  open(name, version) {
    const req = { result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
    later(() => {
      const rec = this.dbs.get(name) ?? { version: 0, stores: new Map() };
      const target = version ?? (rec.version === 0 ? 1 : rec.version);
      if (target < rec.version) {
        req.error = new Error("VersionError");
        req.onerror?.();
        return;
      }
      this.dbs.set(name, rec);
      const db = new FakeDB(this, name, rec);
      req.result = db;
      if (target > rec.version) {
        rec.version = target;
        this.upgrades++;
        db.upgrading = true;
        req.onupgradeneeded?.({ oldVersion: rec.version, newVersion: target });
        db.upgrading = false;
      }
      req.onsuccess?.();
    });
    return req;
  }
  /** Test helper: the raw stored value. */
  peek(db, store, key) {
    return this.dbs.get(db)?.stores.get(store)?.get(key);
  }
  /** Test helper: write a raw value (creating db/store). */
  poke(db, store, key, value) {
    const rec = this.dbs.get(db) ?? { version: 1, stores: new Map() };
    this.dbs.set(db, rec);
    if (!rec.stores.has(store)) rec.stores.set(store, new Map());
    rec.stores.get(store).set(key, structuredClone(value));
  }
}
