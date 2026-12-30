/**
 * sealedPersist — put the seal at the boundary between the cache and the disk.
 *
 * `CachingDataSource` keeps a Map of path → JSON-encoded item and persists it through an adapter
 * (`load() → Map`, `scheduleSave(map)`, `flush(map)`, …). Until now that adapter wrote the Map as it
 * stood, so a person's shopping list, tasks and posts reached a file, IndexedDB or AsyncStorage as plain
 * text — measured 2026-09-10, one item added through the real agent, the words readable in a hex dump.
 *
 * ── Why the seal goes HERE and not one layer up ─────────────────────────────────────────────────────
 * The tempting place was above the DataSource: wrap read/write, and every store is sealed at once. It is
 * wrong, and the reason is `CachingDataSource.query()` — it walks the cache and `JSON.parse`s each value
 * to filter on its fields. Feed that cache ciphertext and query silently matches nothing: no error, no
 * failed test, just a list that renders empty. Sealing at the cache boundary would have broken reading
 * while looking like it worked.
 *
 * So the split is deliberate and it is the one that matches the words "at rest": **the cache holds
 * plaintext, the disk holds ciphertext.** Nothing above this line changes behaviour — query still parses,
 * list still filters, the store is untouched — and nothing below it is readable without the key.
 *
 * KEYS ARE NOT SEALED. The Map's keys are paths (`mem://household/items/<id>`), and they stay legible
 * because every lookup is by key. Someone holding the raw file learns how many items exist and which
 * circle they belong to, never what any of them says. Hiding that is a different layout, not a different
 * cipher.
 *
 * NO MIGRATION. Frits, 2026-09-10: *"All data must be sealed, but from the start."* A value already on
 * disk in plain text opens as itself (the group-key `open` passes non-sealed text through by design), so
 * an existing install keeps reading what it has and seals from the next save onward. Nothing walks a live
 * store at boot, which is the one part of this that could have lost someone's things.
 */

/**
 * Wrap a persist adapter so what it writes is sealed and what it reads is opened.
 *
 * @param {{load:Function, save?:Function, scheduleSave?:Function, flush?:Function, cancel?:Function, close?:Function}} persist
 *   the adapter (FilePersist / IndexedDBPersist / AsyncStoragePersist — all share this surface).
 * @param {{seal:(t:string)=>string, open:(t:string)=>string}|null} strategy
 *   this device's content-seal strategy. `null` returns the adapter UNCHANGED — a host with no key
 *   behaves as it did rather than half-sealing.
 * @param {(msg:string, err?:unknown)=>void} [onWarn]  where an unopenable value is reported.
 * @param {(key:string)=>void} [onSetAside]  told the KEY of each value set aside at a load (never its content), for a
 *   caller that must treat that row as unknown rather than absent (fail closed for it)
 * @returns the same adapter surface, sealing on the way out to storage.
 */
export function sealedPersist(persist, strategy, onWarn = null, onSetAside = null) {
  if (!persist || typeof persist.load !== 'function') {
    throw new Error('sealedPersist: a persist adapter with load() is required');
  }
  // No strategy — a host with no content key (a test, a composition that stores nothing sensitive):
  // the adapter is returned UNCHANGED rather than half-sealed. There is no opt-out; sealing is what
  // happens whenever a key exists.
  if (!strategy || typeof strategy.seal !== 'function' || typeof strategy.open !== 'function') return persist;
  const warn = typeof onWarn === 'function' ? onWarn : (m, e) => console.warn(m, e);

  /**
   * ONLY WHAT CHANGED IS SEALED AGAIN. Per key, the plain value last sealed (or opened at load) and its sealed form: an
   * unchanged value reuses that sealed form, a changed one is always sealed fresh. Before, every save sealed every row
   * of the whole map, so one changed item re-sealed the store, and the first save after a start re-sealed every row it
   * had just opened. Reusing a ciphertext for the SAME plaintext reveals nothing the disk did not already hold (it is
   * the bytes already there); a value that changed — even back to an earlier one — never gets an older ciphertext. The
   * memory holds what the store holds: a key gone from the map leaves it. In memory only; the plain side is the very
   * string the cache above already holds. It relies on the strategy sealing under ONE key for this wrapper's life:
   * true of every caller (each passes the device content-seal strategy, whose key is read once when it is built and
   * never rewritten in a session; a ceremony that re-keys reseals the vault HOLDING that key and ends in a reload).
   * A strategy whose key could change while the wrapper lives would need this memory dropped when it does.
   */
  const sealedOf = new Map();   // key → { plain, sealed }

  /**
   * A ROW THAT WILL NOT OPEN IS KEPT, NOT DELETED (ledger L1079). A row sealed under another key (another device's, a
   * key this device no longer has) cannot be opened here, so it is never handed on as content — but before, it also
   * left the map, and the next save wrote the store without it: deleted for good as a side effect of reading. Now its
   * sealed bytes are remembered by key and written back UNCHANGED at every save, as long as the caller's map has no
   * row under that key. If the caller later writes a row under the same key, the caller's row wins and the kept bytes
   * are forgotten. A key the caller removes is a different thing: it was the caller's row, and it goes.
   */
  const unopened = new Map();   // key → the stored (sealed) bytes, exactly as read
  const warned = new Set();     // keys already said once (the key, never the content)

  /** Every value sealed (reused when unchanged); keys untouched. */
  const sealMap = (map) => {
    const out = new Map();
    for (const [k, v] of map ?? []) {
      const plain = typeof v === 'string' ? v : JSON.stringify(v);
      unopened.delete(k);   // the caller wrote this key: its row wins over bytes kept unopened
      const had = sealedOf.get(k);
      if (had && had.plain === plain) { out.set(k, had.sealed); continue; }
      const sealed = strategy.seal(plain);
      sealedOf.set(k, { plain, sealed });
      out.set(k, sealed);
    }
    if (sealedOf.size > out.size) for (const k of [...sealedOf.keys()]) if (!out.has(k)) sealedOf.delete(k);
    for (const [k, bytes] of unopened) if (!out.has(k)) out.set(k, bytes);   // kept, byte for byte
    return out;
  };

  /**
   * Every value opened. A value that will not open is NOT handed on (as ciphertext it would reach `query()`, fail to
   * parse and vanish silently): it is kept aside by key (`unopened`, above) and written back unchanged at every save,
   * and said once per key. A value that was really sealed on disk is remembered with its sealed form; one that was
   * plain (written before sealing) is not, so the next save seals it.
   */
  const openMap = (map) => {
    const out = new Map();
    sealedOf.clear();
    unopened.clear();
    for (const [k, v] of map ?? []) {
      const stored = typeof v === 'string' ? v : JSON.stringify(v);
      try {
        const plain = strategy.open(stored);
        // A PLAIN ROW ON A KEY NEWER THAN THE RULE is not content: it opened "as itself", so it was never sealed here,
        // and anyone who can write the storage could otherwise put words in a person's lists that read as their own.
        // Kept aside like a row that will not open (written back unchanged, said once). On an older key a plain row is
        // what was stored before sealing, and reads as before (sealed at the next save). The same rule as the sealed
        // key-value stores and the sealing backend (`plainRefused` on the strategy).
        if (strategy.plainRefused === true && plain === stored) throw new Error('a plain value where only sealed ones are taken');
        out.set(k, plain);
        if (typeof plain === 'string' && plain !== stored) sealedOf.set(k, { plain, sealed: stored });
      }
      catch (err) {
        unopened.set(k, stored);
        try { onSetAside?.(k); } catch { /* a listener never breaks a load */ }
        if (!warned.has(k)) { warned.add(k); warn(`[at-rest] ${k}: stored here but not openable with this device's content key — kept as it is, not read`, err?.message ?? 'not openable'); }
      }
    }
    return out;
  };

  /**
   * SEALED WHEN WRITTEN, NOT WHEN SCHEDULED (ledger L619). The adapters debounce: `scheduleSave(map)` keeps the map and
   * writes it when their timer fires, so a burst of changes is one write. Sealing at every `scheduleSave` call threw
   * nearly all of that work away: on the seeded Samsung a one-row store of ~170 kB changed 418 times in a start's first
   * 40 s and was sealed 418 times, a third of the JS thread. So a scheduled save hands the adapter a map that seals
   * itself at its FIRST read (the adapter's write) and is the sealed map from then on; a save the adapter drops
   * (a newer one replaced it, or `cancel`) is never sealed. `save` and `flush` seal at once, as before.
   */
  const sealedAtFirstRead = (map) => {
    const target = new Map();
    let sealed = false;
    const ensure = () => { if (!sealed) { sealed = true; for (const [k, v] of sealMap(map)) target.set(k, v); } };
    return new Proxy(target, {
      get(t, prop) {
        ensure();
        const v = Reflect.get(t, prop, t);   // `size` is a getter on the Map itself, never on the proxy
        return typeof v === 'function' ? v.bind(t) : v;
      },
      has(t, prop) { ensure(); return Reflect.has(t, prop); },
      ownKeys(t) { ensure(); return Reflect.ownKeys(t); },
    });
  };

  const passthrough = (name) => (typeof persist[name] === 'function'
    ? { [name]: (...a) => persist[name](...a) }
    : {});

  return {
    async load() { return openMap(await persist.load()); },
    ...(typeof persist.save         === 'function' ? { save:         (m) => persist.save(sealMap(m)) }         : {}),
    ...(typeof persist.scheduleSave === 'function' ? { scheduleSave: (m) => persist.scheduleSave(sealedAtFirstRead(m)) } : {}),
    ...(typeof persist.flush        === 'function' ? { flush:        (m) => persist.flush(sealMap(m)) }        : {}),
    ...passthrough('cancel'),
    ...passthrough('close'),
  };
}

export default sealedPersist;
