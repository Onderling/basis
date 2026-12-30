/**
 * SealingBackend — a StorageBackend that seals on the way in and opens on the way out.
 *
 * The port already said this is how it works. `StorageBackend`'s own contract reads
 * `put(ref, ciphertext)` — "a sealed envelope — the backend never opens it" — and nothing local upheld it:
 * a list item written on this device sat in IndexedDB, in AsyncStorage and in a file as plain text.
 * Measured 2026-09-10, one item added through the real agent, `household-items.json`, 403 bytes, the words
 * in the clear. So this is not a new scheme; it is the port's own contract, finally kept, and it invents no
 * crypto — the envelope is the same `fp1:` group-key envelope the pod side already writes.
 *
 * Wrapping the BACKEND rather than each store is what makes it hold everywhere at once. Every local store —
 * a circle's items, the household list, the agent registry, the search index, the device-log snapshot —
 * reaches disk through this one interface, so one adapter covers all of them and a store added tomorrow is
 * covered without being told.
 *
 * This is the same layering `podStorageBackend` chose in @onderling/pod-client: **the seal sits ABOVE a
 * blind store**. That adapter puts a pod under the port; this one puts the seal over it. Do not wrap the
 * two around the same content — one seal, applied once, above whichever store the content lands in.
 *
 * ── The KEY, and why it is not the vault-at-rest key ────────────────────────────────────────────────
 * The obvious key was `deriveVaultAtRestKey()`, which already seals every vault holding key material. It is
 * the wrong one here, and the reason is a path that ships today: the self-enroll ceremony (a root-custody
 * device proving the phrase during a device revocation) ROTATES that key, root-derived → delegation-derived,
 * and reseals every registered vault. Vaults are small and enumerated, so rewriting them is cheap. A
 * person's circles, messages and lists are neither, and a store the ceremony did not know about would be
 * stranded under a key the next boot no longer derives.
 *
 * So content is sealed under a CONTENT KEY that never rotates: random per device, generated once, and kept
 * inside the already-sealed vault. The ceremony reseals the vault, the content key rides along, and not one
 * item byte is rewritten. The rotation stays where rotation is cheap.
 *
 * ── What this does NOT do, said plainly ─────────────────────────────────────────────────────────────
 *   • **It does not hide the keys.** `list(prefix)` is passed through untouched, because callers enumerate
 *     by ref and a sealed key would break every read. A ref names a circle and an item id, so someone with
 *     the raw store learns HOW MUCH there is and roughly of what shape — never the words. Hiding that means
 *     a different layout, not a different cipher, and it is not what this closes.
 *   • **It does not migrate.** Frits, 2026-09-10: *"All data must be sealed, but from the start."* A value
 *     already stored in plain text is returned as it is (the underlying `open` passes non-sealed text
 *     through by design), nothing walks the store at boot to reseal, and data written before this starts
 *     over — which the alpha note already tells people. A migration over live data is the one part of this
 *     that could lose someone's things, and it is deliberately absent.
 *   • **It is not the seal that protects a circle from its own members.** That is the per-circle group key.
 *     This is the at-rest layer under it: what a stolen laptop, a copied browser profile, or a phone backup
 *     hands over.
 */

/** The refs whose record would not open, per storage name, else per backend object (L1115). */
const UNOPENED = new WeakMap();
const UNOPENED_BY_NAME = new Map();

/**
 * Wrap a StorageBackend so everything written through it is sealed.
 *
 * The wrapper is a TRANSPARENT proxy: it changes exactly one thing, the `bytes` a record carries, and
 * forwards every other argument, every returned field and every other method (`subscribe`, `listDirty`,
 * `delete`, …) untouched. That matters more than it sounds — the etag and the Lamport `_v` are how the
 * replication ring resolves a conflict, and a wrapper that swallowed them would turn "sealed at rest"
 * into "sync quietly stops converging".
 *
 * The strategy is resolved LAZILY and cached, because the stores are built before the agent that holds
 * the key: the web shell constructs its search index at module scope, long before anyone has typed a
 * phrase. put/get are already async, so the first call is the natural moment to ask for the key.
 *
 * @param {object} a
 * @param {object} a.backend  the real store underneath
 * @param {() => ({seal:Function, open:Function}|null|Promise<{seal:Function, open:Function}|null>)} a.getStrategy
 *   resolves this device's content-seal strategy, or null while none is available (no identity yet).
 * @param {(msg: string, err?: unknown) => void} [a.onWarn]  where an unopenable value is reported.
 * @param {string} [a.markScope]  the storage's own name, so the refusal outlives a new wrapper over the same storage
 * @param {string} [a.bindName]  the name sealed into each row (default `markScope`): stable across a moved folder
 * @param {string[]} [a.formerNames]  names this same store's rows were sealed under before a DECLARED rename (a
 *   `.data-break.json` names them): a row of this ref bound to one of them, opened with this device's own key, is the
 *   old build's and is dropped (deleted, said), not kept as unopened. The drop happens on whichever read reaches that
 *   row, at any time, not only on a start's first read. Any other row that will not open is kept.
 * @returns {object} the same port, sealed
 */
export function createSealingBackend({ backend, getStrategy, onWarn = null, markScope = null, bindName = null, formerNames = [] } = {}) {
  if (!backend || typeof backend.put !== 'function' || typeof backend.get !== 'function') {
    throw new Error('createSealingBackend: a StorageBackend (put/get/list) is required');
  }
  if (typeof getStrategy !== 'function') {
    throw new Error('createSealingBackend: getStrategy must be a function');
  }
  const warn = typeof onWarn === 'function' ? onWarn : (m, e) => console.warn(m, e);

  // Resolved once and kept. A null result is NOT cached — "no identity yet" is a passing state, and
  // caching it would leave the store writing in the clear for the rest of the session.
  let cached = null;
  // THE REFS WHOSE RECORD WOULD NOT OPEN (L1115): `get` answers null for them (one bad row must not take a store down),
  // and null is what absent means, so a write to such a ref is refused until a read of it opens or it is deleted.
  // Kept per BACKEND object (not per wrapper): a store that wraps the same backend again per open still sees the mark,
  // and a delete does not lift it (delete-then-put is a save), the same rule as the key-value stores (localStoreSeal.js)
  // `markScope` (the storage's own name: an IndexedDB database, an AsyncStorage scope, a folder) keeps the mark across a
  // NEW backend object over the same storage (a circle's store is rebuilt on a posture change); else the object itself
  const markKey = typeof markScope === 'string' && markScope ? markScope : backend;
  const table = typeof markKey === 'string' ? UNOPENED_BY_NAME : UNOPENED;
  let unopened = table.get(markKey);
  if (!unopened) { unopened = new Set(); table.set(markKey, unopened); }
  const refuseOverUnopened = (ref) => {
    if (!unopened.has(ref)) return;
    warn(`[at-rest] ${ref}: a write was refused; the stored record could not be opened and is kept`, null);
    throw Object.assign(new Error(`SealingBackend: "${ref}" holds a record this device could not open; not written over`), { code: 'stored-value-unreadable', key: ref });
  };

  async function strategy() {
    if (cached) return cached;
    const s = await getStrategy();
    if (s && typeof s.seal === 'function' && typeof s.open === 'function') cached = s;
    return cached;
  }

  /**
   * A record's value goes in as one of three things and must come back as the SAME one, or a caller
   * that stored an object and got a string back breaks in a way no type checker here would catch. So
   * the type travels WITH the value inside the envelope: `s` a string, `j` anything JSON-shaped, `b`
   * raw bytes as base64. Binary is spelled out rather than left to `JSON.stringify`, which turns a
   * Uint8Array into `{"0":31,…}` — an object that parses back cleanly and is silently not the bytes.
   */
  const TAGS = { STRING: 's', JSON: 'j', BYTES: 'b' };

  function encode(value) {
    if (typeof value === 'string') return `${TAGS.STRING}${value}`;
    if (value instanceof Uint8Array) {
      let bin = '';
      for (let i = 0; i < value.length; i++) bin += String.fromCharCode(value[i]);
      return `${TAGS.BYTES}${btoa(bin)}`;
    }
    return `${TAGS.JSON}${JSON.stringify(value)}`;
  }

  // A ROW OPENS ONLY UNDER ITS OWN ID, IN ITS OWN STORE: the store's name (`markScope`) and the row's ref are sealed
  // inside the row (`onderling-row1\n<scope length>:<scope><ref length>:<ref>\n` before the tagged value), so a row's
  // sealed body put under another id, or carried from another store, does not open here. A row sealed before this
  // (unbound) or written plain is the upgrade's: read on an older content key, refused on one minted since
  // (`plainRefused` on the strategy, the same rule as the sealed key-value stores). Not rewritten on a read (a backend
  // write can mark the row for sync): it is bound at its next write.
  const BOUND = 'onderling-row1\n';
  // the store's name sealed into each row: `bindName` when the mark's scope is not a stable name (a folder path that a
  // restore may move), else the mark's scope
  const scopeName = typeof bindName === 'string' ? bindName : (typeof markScope === 'string' ? markScope : '');
  const former = new Set((Array.isArray(formerNames) ? formerNames : []).filter((n) => typeof n === 'string' && n && n !== scopeName));
  const bindRow = (ref, text) => `${BOUND}${scopeName.length}:${scopeName}${String(ref).length}:${ref}\n${text}`;
  /** The tagged text of a row opened for `ref`, or `{ refused }` when it was sealed for another row or store. */
  function unbindRow(ref, opened) {
    if (!opened.startsWith(BOUND)) return { unbound: true, text: opened };
    let rest = opened.slice(BOUND.length);
    const take = () => {
      const c = rest.indexOf(':');
      const n = c > 0 ? Number(rest.slice(0, c)) : NaN;
      if (!Number.isInteger(n) || n < 0) return null;
      const v = rest.slice(c + 1, c + 1 + n);
      rest = rest.slice(c + 1 + n);
      return v;
    };
    const scope = take();
    const at = take();
    if (scope === null || at === null || !rest.startsWith('\n')) return { refused: true };
    if (scope !== scopeName || at !== String(ref)) return { refused: true, scope, at };
    return { text: rest.slice(1) };
  }

  function decode(text) {
    const tag = text.slice(0, 1);
    const rest = text.slice(1);
    if (tag === TAGS.STRING) return rest;
    if (tag === TAGS.JSON) return JSON.parse(rest);
    if (tag === TAGS.BYTES) {
      const bin = atob(rest);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    // No tag: written before sealing began. Returned as it stands — the no-migration decision.
    return text;
  }

  const proxy = {
    /**
     * The one place a local write becomes ciphertext.
     *
     * With no key this THROWS rather than storing the plain text. There is no opt-out and no degraded
     * mode: an app that cannot seal must not quietly fall back to the behaviour this exists to end,
     * because the fallback is invisible and the promise it breaks is the one on the front page.
     */
    async put(ref, bytes, ...rest) {
      refuseOverUnopened(ref);
      const s = await strategy();
      if (!s) throw new Error(`SealingBackend: refusing to store "${ref}" unsealed — no content key yet`);
      return backend.put(ref, s.seal(bindRow(ref, encode(bytes))), ...rest);
    },

    /** The compare-and-swap write — sealed exactly as `put` (forwarding it verbatim would store plain text). */
    async putIf(ref, bytes, ifMatch) {
      refuseOverUnopened(ref);
      const s = await strategy();
      if (!s) throw new Error(`SealingBackend: refusing to store "${ref}" unsealed — no content key yet`);
      const sealed = s.seal(bindRow(ref, encode(bytes)));
      if (typeof backend.putIf === 'function') return backend.putIf(ref, sealed, ifMatch);
      const cur = await backend.get(ref);
      if ((cur?.etag ?? null) !== ifMatch) return { conflict: true };
      return backend.put(ref, sealed);
    },

    /**
     * Open on the way out, leaving the rest of the record alone. Four cases:
     *   • a sealed value opens — the ordinary path;
     *   • a PLAIN value passes through — the underlying `open` does this itself, which is what makes
     *     the no-migration decision work: pre-seal rows stay readable instead of becoming noise;
     *   • no key yet — the record is returned as it stands, as it always was;
     *   • an envelope this key cannot open yields a null record, loudly. Not the ciphertext, which a
     *     caller would parse and store onward as if it were content, and not a throw, which would take
     *     a whole store down over one bad row. Null is what an absent ref already means.
     */
    async get(ref, ...rest) {
      const rec = await backend.get(ref, ...rest);
      if (rec == null) return null;
      const s = await strategy();
      // NO KEY YET. A plain value is handed back as it always was; a SEALED one is refused, loudly.
      //
      // Returning the envelope was this file breaking its own rule two paragraphs down — "not the
      // ciphertext, which a caller would parse and store onward as if it were content". A caller did
      // exactly that: the device-log loader `JSON.parse`d `fp1:eyJ2Ijo…` and threw, and its caller
      // caught the throw and started with an empty log. The read is fixed at its source now (the agent
      // hydrates once the key exists), but a wrapper that hands out ciphertext when it cannot open it
      // will find another caller eventually.
      // Some backends hand back the value itself, others a record carrying it as `bytes`. (Read FIRST: the no-key branch
      // below needs it; it was read there before its declaration, a ReferenceError on every read before the key.)
      const carried = (rec && typeof rec === 'object' && 'bytes' in rec) ? rec.bytes : rec;
      if (!s) {
        const looksSealed = typeof carried === 'string' && carried.startsWith('fp1:');
        if (!looksSealed) return rec;
        warn(`[at-rest] ${ref}: sealed, and read before this device had its content key`, null);
        return null;
      }
      if (carried == null) return rec;
      // NOT A STRING means it was written before sealing began — binary, straight from the store. Return
      // it untouched. Coercing it with `String()` produced "91,123,34…", the comma-joined bytes: not
      // sealed, so the opener passes it through, no tag matches, and the caller gets that text.
      //
      // The one caller that writes binary is the DEVICE-LOG snapshot, and the device log is the record
      // every lane rides. Its loader `JSON.parse`s what it is given, so this threw
      // `Unexpected non-whitespace character after JSON at position 2` — and its caller catches exactly
      // that and degrades to an empty log rather than a broken boot. So an existing install's first boot
      // after the update came back with no history at all, behind one console warning: not a crash, which
      // someone would have noticed, but a device that reads as a fresh install.
      //
      // Measured both ways (the fix removed, then restored), because the first explanation of this was
      // wrong — the test that "found" it was reading the wrong ref, and the real mechanism is a throw,
      // not the null I first assumed.
      if (typeof carried !== 'string') return rec;
      try {
        // Only a value that was actually SEALED carries a type tag, so only that one is decoded. The
        // opener returns non-sealed text unchanged, which is how we can tell: `opened !== carried` means
        // it came out of an envelope. Without this check a pre-seal value beginning with `s`, `j` or `b`
        // would have its first character eaten as a tag. Nothing stored here starts that way today (these
        // are JSON bodies), which is precisely why it would have sat unnoticed until something did.
        const openedText = s.open(carried);
        const plain = openedText === carried;
        const row = plain ? { unbound: true, text: carried } : unbindRow(ref, openedText);
        // another row's or another store's body, or (on a key minted since) a plain or unbound one: not this row's
        // THIS ref, sealed with this device's key under a name the store had before a declared rename: the old build's
        // row, which nothing reads any more. Dropped (not kept as unopened), so the store is written again.
        if (row.refused && row.at === String(ref) && former.has(row.scope)) {
          warn(`[at-rest] ${ref}: sealed under this store's former name "${row.scope}" (a declared data break) — dropped`, null);
          await backend.delete?.(ref);
          unopened.delete(ref);
          return null;
        }
        if (row.refused || (row.unbound && s.plainRefused === true)) {
          warn(`[at-rest] ${ref}: a stored record that is not this row's (another id or store, or plain on a new key); kept, not written over`, null);
          unopened.add(ref);
          return null;
        }
        const opened = plain ? carried : decode(row.text);
        unopened.delete(ref);
        return (rec && typeof rec === 'object' && 'bytes' in rec) ? { ...rec, bytes: opened } : opened;
      } catch (err) {
        warn(`[at-rest] ${ref}: stored here but not openable with this device's content key; kept, not written over`, err);
        unopened.add(ref);   // null reads as absent: a write must not take that for an empty slot (L1115)
        return null;
      }
    },

    /** Forwarded; a delete does NOT lift the refusal (delete-then-put would write over it just the same). */
    async delete(ref, ...rest) {
      if (typeof backend.delete !== 'function') throw new Error('SealingBackend: this backend has no delete');
      return backend.delete(ref, ...rest);
    },
  };

  // Everything else the concrete backend offers — list, delete, subscribe, listDirty, subscribeDirty —
  // is forwarded verbatim. Refs are NOT sealed (see the header), so enumeration and subscription keep
  // working exactly as before.
  return new Proxy(backend, {
    get(target, prop, receiver) {
      if (prop in proxy) return proxy[prop];
      const v = Reflect.get(target, prop, receiver);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

export default createSealingBackend;
