/**
 * ForwardQueue — the single relay hold-and-forward owner.
 *
 * Before this module the relay had TWO independent copies of the same
 * store-and-forward logic:
 *   - `server.js`          — the production broker's `deliverOrEnqueue` +
 *                            per-topic bucketing + caps + push-wake + a
 *                            periodic eviction timer + register-time drain.
 *   - `WsServerTransport`  — the relay-as-a-Transport broker's `#forward` +
 *                            `#enqueue` (expiry-on-write) + `#drainQueue`.
 *
 * Both said the same thing: *deliver to a connected recipient, otherwise
 * buffer the envelope keyed by address, and replay the buffer the moment
 * that address registers; drop entries older than a TTL.* This class is
 * that one forward path. Each caller keeps ONLY its connection handling
 * and hands its buffering policy in as config, so the on-the-wire frames
 * and buffering behaviour are byte-identical to the two prior copies.
 *
 * Policy knobs (each reproduces one of the two prior behaviours exactly):
 *   - `ttlMs`         — buffer lifetime; an entry is expired once
 *                       `now - entry.at >= ttlMs` (both prior copies used
 *                       this same boundary, one via `at > cutoff`, the
 *                       other via `expiresAt > now`).
 *   - `topicAware`    — when true, buffer per (address, topic) bucket and
 *                       cap each bucket at `queueCap`; when false, a single
 *                       bucket per address (the WsServerTransport shape).
 *   - `queueCap`      — per-bucket cap (topic-aware path). `null` = uncapped.
 *   - `queueCapTotal` — global per-address safety valve. `null` = uncapped.
 *   - `queueBytesPerAddress` / `queueBytesTotal` — what the held envelopes may weigh, per offline address and over
 *                       the whole relay (bytes of their JSON). Over either an envelope is REFUSED, not queued: the
 *                       sender hears `address-bytes-full` / `relay-bytes-full` through `onGiveUp`, nothing already
 *                       held is evicted for it, and no wake fires. `null` = uncapped. The count caps alone let one
 *                       address hold ~50 MB (200 × 256 KB) and bounded nothing relay-wide (Frits 2026-12-22).
 *   - `evictOnWrite`  — drop that address's expired entries on each enqueue
 *                       (the WsServerTransport lazy-purge shape). When false,
 *                       eviction is driven externally by `evictExpired()` on
 *                       a timer (the server.js shape).
 *   - `onWake(to)`    — optional hook fired after an envelope is buffered
 *                       for an offline address (server.js push-wake).
 *   - `store`         — optional durable copy of the buffers (`SqliteForwardStore`).
 *                       Written through on every enqueue and removal, read back
 *                       once here at construction — so a relay restart no longer
 *                       drops what it was holding. The Map stays the working set.
 *
 * NOTE: this is hold-and-forward, a DIFFERENT concern from the relay's
 * `QueueStore` port (`queueStores/QueueStore.js`), which models in-flight
 * *multi-recipient request* aggregates (putRequest / addResponse /
 * closeRequest) — which is why that store could not be plugged in here. The
 * durable copy of THIS hold is `queueStores/SqliteForwardStore.js` (the
 * `store` option). A companion adapter sharing one hold-and-forward port is
 * still a later slice; this class remains the single owner.
 */

/** WebSocket.OPEN — the numeric readyState both prior copies checked against. */
const WS_OPEN = 1;

export class ForwardQueue {
  /** address → [{ envelope, topic|null, at }] */
  #buffers = new Map();

  #ttlMs;
  #topicAware;
  #queueCap;
  #queueCapTotal;
  #queueBytesPerAddress;
  #queueBytesTotal;
  #bytesTotal = 0;
  /** @type {Map<string, number>} what each offline address's held envelopes weigh */
  #bytesOf = new Map();
  #evictOnWrite;
  #onGiveUp;
  #onWake;
  #store;

  /**
   * @param {object}   [opts]
   * @param {number}   [opts.ttlMs]           buffer lifetime in ms
   * @param {boolean}  [opts.topicAware=false]
   * @param {number|null} [opts.queueCap=null]        per-bucket cap (topic-aware)
   * @param {number|null} [opts.queueCapTotal=null]   global per-address cap
   * @param {number|null} [opts.queueBytesPerAddress=null]  bytes one offline address may have held
   * @param {number|null} [opts.queueBytesTotal=null]       bytes the whole queue may hold
   * @param {boolean}  [opts.evictOnWrite=false]      lazy-purge on enqueue
   * @param {((to: string) => void)|null} [opts.onWake=null]
   */
  constructor({
    ttlMs,
    topicAware    = false,
    queueCap      = null,
    queueCapTotal = null,
    queueBytesPerAddress = null,
    queueBytesTotal      = null,
    evictOnWrite  = false,
    onWake        = null,
    onGiveUp      = null,
    store         = null,
  } = {}) {
    this.#ttlMs         = ttlMs;
    this.#topicAware    = topicAware;
    this.#queueCap      = queueCap;
    this.#queueCapTotal = queueCapTotal;
    this.#queueBytesPerAddress = queueBytesPerAddress;
    this.#queueBytesTotal      = queueBytesTotal;
    this.#evictOnWrite  = evictOnWrite;
    this.#onWake        = onWake;
    this.#onGiveUp      = onGiveUp;
    this.#store         = store;
    // What the last run was holding, back in the working set. An entry that expired while the relay was down is
    // dropped by the next sweep like any other — its `at` is the original enqueue time, so the TTL is unchanged.
    for (const row of store?.load?.({ ttlMs }) ?? []) {
      if (!this.#buffers.has(row.address)) this.#buffers.set(row.address, []);
      const bytes = ForwardQueue.bytesOf(row.envelope);
      this.#buffers.get(row.address).push({ envelope: row.envelope, topic: row.topic ?? null, at: row.at, id: row.id, bytes });
      this.#hold(row.address, bytes);
    }
  }

  /**
   * Announce that a buffered envelope will never be delivered.
   *
   * Every path that removes an undelivered entry goes through here, so "the queue gave up" has exactly
   * one definition. Fired for the TTL sweep and for both cap evictions — NOT for `drain`, which is the
   * one removal that means success.
   */
  #giveUp(to, entry, reason) {
    this.#forget(entry);
    this.#hold(to, -(entry?.bytes ?? 0));
    try { this.#onGiveUp?.({ to, envelope: entry?.envelope ?? null, reason, at: entry?.at ?? null }); }
    catch { /* a reporting failure must never break the queue it reports on */ }
  }

  /** What an envelope weighs in the queue: the bytes of its JSON. */
  static bytesOf(envelope) {
    try { return new TextEncoder().encode(JSON.stringify(envelope) ?? '').length; } catch { return 0; }
  }

  /** Add (or, negative, give back) `bytes` held for `to`. */
  #hold(to, bytes) {
    if (!bytes) return;
    this.#bytesTotal = Math.max(0, this.#bytesTotal + bytes);
    const next = Math.max(0, (this.#bytesOf.get(to) ?? 0) + bytes);
    if (next === 0) this.#bytesOf.delete(to); else this.#bytesOf.set(to, next);
  }

  /** Why `bytes` more for `to` would not fit, or null when they do. */
  #overBytes(to, bytes) {
    if (this.#queueBytesPerAddress != null && (this.#bytesOf.get(to) ?? 0) + bytes > this.#queueBytesPerAddress) return 'address-bytes-full';
    if (this.#queueBytesTotal != null && this.#bytesTotal + bytes > this.#queueBytesTotal) return 'relay-bytes-full';
    return null;
  }

  /** The wire frame both prior forwards emitted to deliver an envelope. */
  static messageFrame(envelope) {
    return JSON.stringify({ type: 'message', envelope });
  }

  /**
   * Deliver `envelope` to `socket` when it is live, otherwise buffer it for
   * `to`. Returns `'delivered'` or `'queued'` — the outcome, for callers that
   * report on it. (`server.js` no longer reads it: the fan-out that summarised
   * a broadcast was removed 2026-07-31. `WsServerTransport` and this module's
   * own tests still do.)
   *
   * @param {string} to
   * @param {object} envelope
   * @param {object} [opts]
   * @param {object|null} [opts.socket]  the recipient's live socket, or null
   * @param {string|null} [opts.topic]
   * @param {boolean} [opts.wake=true]   fire `onWake` when this envelope is
   *   buffered for an offline recipient. Pass `false` to hold-forward WITHOUT a
   *   push wake — the relay's per-message no-wake gate for routine events
   *   (governance votes/resolves, reports). The buffering itself is unchanged;
   *   only the wake is suppressed.
   * @returns {'delivered'|'queued'|'refused'}  `refused`: over a byte cap, the sender was told (`onGiveUp`)
   */
  deliverOrEnqueue(to, envelope, { socket = null, topic = null, wake = true } = {}) {
    if (socket && socket.readyState === WS_OPEN) {
      try { socket.send(ForwardQueue.messageFrame(envelope)); }
      catch { /* socket may have raced a close */ }
      return 'delivered';
    }
    if (this.enqueue(to, envelope, topic) === 'refused') return 'refused';
    if (wake && this.#onWake) this.#onWake(to);
    return 'queued';
  }

  /**
   * Buffer an envelope for an offline address under the configured policy.
   * @returns {'queued'|'refused'}  `refused`: over a byte cap; the sender was told through `onGiveUp`
   */
  enqueue(to, envelope, topic = null) {
    if (this.#evictOnWrite) this.#dropExpired(to);
    const bytes = ForwardQueue.bytesOf(envelope);
    const over = this.#overBytes(to, bytes);
    if (over) {
      try { this.#onGiveUp?.({ to, envelope, reason: over, at: Date.now() }); }
      catch { /* see #giveUp */ }
      return 'refused';
    }
    if (!this.#buffers.has(to)) this.#buffers.set(to, []);
    const buf       = this.#buffers.get(to);
    const bucketKey = this.#topicAware ? (topic ?? null) : null;
    const at = Date.now();
    let id = null;
    try { id = this.#store?.add?.(to, bucketKey, envelope, at) ?? null; }
    catch { /* a disk failure costs durability, never the delivery path */ }
    buf.push({ envelope, topic: bucketKey, at, id, bytes });
    this.#hold(to, bytes);

    // Per-bucket cap (topic-aware path): evict the oldest entry in this bucket.
    if (this.#queueCap != null) {
      let bucketCount = 0;
      for (const m of buf) if (m.topic === bucketKey) bucketCount += 1;
      if (bucketCount > this.#queueCap) {
        const idx = buf.findIndex(m => m.topic === bucketKey);
        if (idx >= 0) this.#giveUp(to, buf.splice(idx, 1)[0], 'bucket-full');
      }
    }
    // Global per-address safety valve.
    if (this.#queueCapTotal != null) {
      while (buf.length > this.#queueCapTotal) this.#giveUp(to, buf.shift(), 'address-full');
    }
    return 'queued';
  }

  /**
   * Replay every buffered envelope for `to` to a freshly-registered `socket`,
   * then clear the buffer.
   *
   * @param {string} to
   * @param {object} socket
   * @param {object} [opts]
   * @param {boolean} [opts.evictFirst=false]  drop expired entries before replay
   * @param {((envelope: object) => void)|null} [opts.onEach=null]  per-envelope hook
   */
  drain(to, socket, { evictFirst = false, onEach = null } = {}) {
    let buf = this.#buffers.get(to) ?? [];
    if (evictFirst) buf = buf.filter(m => !this.#isExpired(m));
    this.#buffers.delete(to);
    this.#hold(to, -(this.#bytesOf.get(to) ?? 0));
    try { this.#store?.removeAddress?.(to); } catch { /* see enqueue */ }
    for (const { envelope } of buf) {
      if (socket.readyState === WS_OPEN) {
        if (onEach) onEach(envelope);
        try { socket.send(ForwardQueue.messageFrame(envelope)); }
        catch { /* socket may have raced a close */ }
      }
    }
  }

  /** Sweep every address's buffer, dropping expired entries (timer path). */
  evictExpired() {
    for (const [addr, buf] of this.#buffers) {
      const fresh = [];
      for (const m of buf) {
        if (this.#isExpired(m)) this.#giveUp(addr, m, 'expired');
        else fresh.push(m);
      }
      if (fresh.length === 0) this.#buffers.delete(addr);
      else this.#buffers.set(addr, fresh);
    }
  }

  /** What every held envelope weighs together, in bytes (introspection, the load script). */
  get bytes() {
    return this.#bytesTotal;
  }

  /** Total buffered envelopes across all addresses (introspection/tests). */
  get size() {
    let n = 0;
    for (const buf of this.#buffers.values()) n += buf.length;
    return n;
  }

  #dropExpired(to) {
    const buf = this.#buffers.get(to);
    if (!buf) return;
    const fresh = [];
    for (const m of buf) {
      if (this.#isExpired(m)) this.#giveUp(to, m, 'expired');
      else fresh.push(m);
    }
    if (fresh.length === 0) this.#buffers.delete(to);
    else this.#buffers.set(to, fresh);
  }

  /** Drop one entry's durable copy (it was delivered, evicted or given up on). */
  #forget(entry) {
    if (entry?.id == null) return;
    try { this.#store?.remove?.(entry.id); } catch { /* see enqueue */ }
  }

  #isExpired(m) {
    if (this.#ttlMs == null) return false;
    return (Date.now() - m.at) >= this.#ttlMs;
  }
}
