/**
 * SecurityLayer — nacl.box encryption + Ed25519 signatures.
 *
 * Wraps every outbound envelope (encrypt + sign) and validates every inbound
 * envelope (verify sig + decrypt) on native transports.
 *
 * HI (hello) envelopes are signed but NOT encrypted — they carry the sender's
 * pubKey in plaintext so the peer can register it and set up the secure channel.
 *
 * All other envelopes: payload is nacl.box encrypted (Curve25519 DH +
 * XSalsa20-Poly1305), then the encrypted envelope is Ed25519-signed.
 *
 * Inbound checks (in order):
 *   1. Replay window: |now − _ts| ≤ REPLAY_WINDOW_MS
 *   2. Dedup cache: reject if _id was seen within DEDUP_TTL_MS
 *   3. Resolve the signing key the envelope CARRIES (`_signedBy`)
 *   4. Verify the Ed25519 signature AGAINST THAT KEY — no lookup, nothing to steer
 *   5. Authorize the proven key: the binding we already hold, then the injected roster port
 *   6. Decrypt payload (skip for HI)
 *
 * ── Decision 1 (2026-07-31) — `_from` is a routing hint, not an identity ───
 * This path used to read `_from`, look up the key held for that address, and
 * verify against it — so whoever controlled `_from` chose which key got
 * checked. It now runs the other way round: **verify against the key carried
 * with the envelope, then authorize that key.** Step 4 establishes only "the
 * holder of key K sent this"; every grain of trust is in step 5, and step 5
 * reads bindings we established out of band. `_from` still routes replies and
 * still names the address a binding hangs off — it authorizes nothing.
 *
 * Nothing mutates `#peers` before the signature check any more, so there is
 * nothing to roll back when that check fails: a rejected envelope cannot leave
 * a trace by construction rather than by unwinding one.
 *
 * ── The rules for `#peers` on the inbound path ─────────────────────────────
 * An inbound envelope may ESTABLISH a key for an address we hold none for
 * (ordinary trust-on-first-use — genuine first contact has to work), and it
 * may never CHANGE one: a different key at an address we hold is refused,
 * whatever the envelope carries (a person's key moves through the root-gated
 * ceremony a contact pulls; a circle address through its roster). Since Decision 1
 * this is defence in depth rather than the load-bearing wall it was on 07-30:
 * a substituted key no longer decides its own verification, it only fails to
 * match what we hold. Keeping it means an address whose binding was proved
 * (a roster row) still cannot be spoken from by anyone else, on any transport,
 * whether or not a roster authorizer is installed.
 *
 * ── Speaking as more than one identity (Decision 4, 2026-07-31) ────────────
 * An agent has ONE canonical identity and, in every circle it belongs to, a
 * PER-CIRCLE identity derived from the same profile seed (`circleIdentity`,
 * `../identity/circleAddress.js`).  Circle traffic is signed and sealed with
 * the per-circle one, so a relay — or any observer of the headers — cannot
 * correlate a person's circles from the keys on the wire.  Without it, the
 * routing address is per-circle while the key that signs and the key content
 * is sealed to are global, which hands back exactly the linkage per-circle
 * addressing exists to withhold.
 *
 * `addSelfIdentity(address, identity)` registers one.  Selection is by
 * ADDRESS, never by circle: outbound uses `_from` (which the transport
 * stamps from its own bound addresses, so it is ours by construction),
 * inbound uses `_to` (the key the sender sealed to).  This layer therefore
 * never learns that circles exist — it holds a set of identities of its own
 * and the addresses each answers at.
 */
import { P, canonicalize }                          from '../Envelope.js';
import { AgentIdentity }                             from '../identity/AgentIdentity.js';
import { InternalTransport }                         from '../transport/InternalTransport.js';
import { encode as b64encode, decode as b64decode }  from '../crypto/b64.js';
import { SENDER_KEY_FIELD, senderCredential, resolveSenderKey, carriedSenderCredential }
  from './senderKey.js';
import { askSenderAuthorizer }                       from './senderAuthorization.js';
import { param, PARAM_SCOPE, PARAM_KIND }            from '../params.js';
import { parseUntrustedJson } from './untrustedJson.js';
import { WIRE_VERSION, MIN_WIRE, WIRE_FIELD, wireAccepted } from '../protocol/wire.js';

// Parameter register (#36) — the anti-replay window + dedup TTL. scope:device, kind:INTERNAL is load-bearing
// here: these are SECURITY bounds, and kind:internal makes them immutable by construction — a user can never
// widen the replay window through a set-op. `param()` returns each default unchanged.
const REPLAY_WINDOW_MS = param({ key: 'security.replayWindowMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 10 * 60 * 1_000 });  // ±10 minutes (tolerates LAN clock drift)
const DEDUP_TTL_MS     = param({ key: 'security.dedupTtlMs',     scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 10 * 60 * 1_000 });  // match replay window

// ── Error ──────────────────────────────────────────────────────────────────

/**
 * Frozen map of SecurityError codes — one per inbound envelope validation failure
 * (missing/bad signature, replay window, duplicate, unknown peer, decrypt failure).
 */
export const SEC = Object.freeze({
  MISSING_SIG:            'MISSING_SIG',
  REPLAY_WINDOW:          'REPLAY_WINDOW',
  DUPLICATE:              'DUPLICATE',
  UNKNOWN_RECIPIENT:      'UNKNOWN_RECIPIENT',
  UNKNOWN_SENDER:         'UNKNOWN_SENDER',
  // Outbound: the envelope's `_from` names no identity of ours. Refused, never signed with the main key instead.
  UNKNOWN_SPEAKER:        'UNKNOWN_SPEAKER',
  BAD_SIG:                'BAD_SIG',
  DECRYPT_FAILED:         'DECRYPT_FAILED',
  // Decision 1 — the envelope must SAY which key signed it, or there is nothing to verify against.
  MISSING_SENDER_KEY:     'MISSING_SENDER_KEY',
  // …and a valid signature by a key that is not the one we hold for that address is a valid
  // signature from someone else. Distinct from BAD_SIG on purpose: "signed by an unexpected key" is
  // a different diagnosis from "not validly signed", and conflating them hid the 07-30 breach.
  SENDER_NOT_BOUND:       'SENDER_NOT_BOUND',
  // …and a valid signature by a key no roster vouches for is a valid signature from a stranger.
  SENDER_NOT_AUTHORIZED:  'SENDER_NOT_AUTHORIZED',
  // The authorizer cannot vouch for the sender YET (its snapshot may be behind): the error carries the authorizer's
  // opaque `bucket`, and the envelope's dedup entry is released, so the host may hold it and judge it once more.
  SENDER_STALE:           'SENDER_STALE',
  // A genuinely signed envelope whose wire (`_w`, inside the signature) is missing or below this build's lowest accepted
  // wire. The error carries `from`, `to`, `envelopeId` and `peerWire`, so the agent can mark the peer and answer ONE
  // refusal frame (protocol/wire.js).
  WIRE_REFUSED:           'WIRE_REFUSED',
});

/**
 * Error thrown when an envelope fails a security check. Carries a machine-readable
 * `code` (one of the SEC constants) alongside the human-readable message.
 */
export class SecurityError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'SecurityError';
    this.code = code;
  }
}

// ── SecurityLayer ──────────────────────────────────────────────────────────

/**
 * Per-agent envelope crypto: `encrypt()` boxes + signs outbound envelopes and
 * `decryptAndVerify()` validates inbound ones (replay window, dedup, signature, authorize, decrypt).
 * Every outbound envelope carries the key that signed it, and every inbound one is verified against
 * the key IT carries — never against a key looked up by the address it claims. Peer pubkeys are
 * learned from HI envelopes — established when we hold none for that address, never replaced by one
 * (a key change arrives through the ceremony or the roster, not an envelope); HI itself is signed but
 * plaintext.
 */
export class SecurityLayer {
  /** @type {import('../identity/AgentIdentity.js').AgentIdentity} */
  #identity;
  /** Main keys replaced by `swapIdentity`: a transport still answering at one speaks as the current main identity. */
  #formerKeys = new Set();
  /** @type {Map<string, string>} address → Ed25519 pubKey (base64url) */
  #peers = new Map();
  /** Addresses adopted as in-process peers (`adoptInProcessPeer`) — this process's own, never handed to siblings. */
  #inProcessPeers = new Set();
  /** @type {Map<string, number>} _id → expiresAt (ms) */
  #dedup = new Map();
  /**
   * Count of inbound key substitutions refused (step 3 saw a DIFFERENT key
   * held for the address the envelope claims). Refusal is deliberately silent
   * on the wire, so this counter is the only signal it happened — read it in
   * tests and diagnostics ("this peer cannot get through, and here is why").
   * @type {number}
   */
  #refusedSubstitutions = 0;

  /**
   * Decision 4 — the identities this agent may speak AS, besides its canonical one, keyed by the
   * address each speaks from.  Populated with per-circle identities by the app that knows which
   * circles this device is in.
   * @type {Map<string, import('../identity/AgentIdentity.js').AgentIdentity>}
   */
  #selfIdentities = new Map();

  /**
   * The reverse view: `identity.pubKey → address`.  Kept as a SEPARATE index rather than assumed
   * equal, because whether a per-circle signing key and a per-circle address are one derivation or
   * two is an open question (`plans/DESIGN-boundary-authentication.md` §13.2).  Today they are the
   * same string and this map is an identity mapping; if they ever differ, nothing here changes.
   * @type {Map<string, string>}
   */
  #selfAddressByPubKey = new Map();

  /**
   * Decision 1 step 3 — the injected roster-authorize port. The kernel CALLS it and never
   * implements one (invariant 5: concrete membership knowledge does not live in `packages/core`).
   * Null means nobody wired a roster, which passes the step and is counted rather than hidden.
   * @type {((context: object) => {allow: boolean, reason: string})|null}
   */
  #authorizeSender = null;

  /**
   * The key-id resolver for `senderKey.js`. Unused by the full-key form on the wire today; it is
   * threaded so the L1 "key id" answer is a change inside `senderKey.js` and nowhere else.
   * @type {((id: string) => string|null)|null}
   */
  #senderKeyLookup = null;

  /** Count of envelopes refused because no roster vouched for the key that signed them. */
  #refusedUnauthorized = 0;

  /** Count of authorize steps that ran with no authorizer installed — the honest-absence signal. */
  #unauthorizedByAbsence = 0;
  #warnedNoAuthorizer = false;
  /**
   * envelopeId → the address whose key THIS envelope established (first contact only).
   *
   * Exists so a refusal can undo its own side effect and nothing else. Bounded and FIFO: the only
   * reader runs microseconds later in the same handler, so anything old here is already dead weight.
   */
  #establishedBy = new Map();
  /** The wire this layer stamps, and the lowest it accepts (protocol/wire.js; options only so a test can be two builds). */
  #wire = WIRE_VERSION;
  #minWire = MIN_WIRE;
  static #ESTABLISHED_MAX = 256;

  /**
   * @param {object} opts
   * @param {import('../identity/AgentIdentity.js').AgentIdentity} opts.identity
   * @param {Function} [opts.authorizeSender]  the roster-authorize port (see `setSenderAuthorizer`)
   * @param {Function} [opts.senderKeyLookup]  the L1 key-id resolver (see `senderKey.js`)
   */
  constructor({ identity, authorizeSender = null, senderKeyLookup = null, wire = WIRE_VERSION, minWire = MIN_WIRE }) {
    this.#identity = identity;
    this.#wire = wire;
    this.#minWire = minWire;
    // Auto-register self so outbound HI sigs are verifiable in loopback tests.
    this.#peers.set(identity.pubKey, identity.pubKey);
    this.setSenderAuthorizer(authorizeSender);
    this.#senderKeyLookup = typeof senderKeyLookup === 'function' ? senderKeyLookup : null;
  }

  // ── The roster-authorize port (Decision 1 step 3 — L3) ─────────────────────

  /**
   * Install the step that decides whether a PROVEN key may speak here.
   *
   * Called with `{ senderKey, from, to, ownAddress, pattern }` and must answer synchronously with
   * `allowSender(reason)` / `refuseSender(reason)` (`senderAuthorization.js`). It is asked only
   * about envelopes that have already verified, so its input is a key someone demonstrably holds —
   * never a claim. Passing anything non-callable removes it.
   *
   * @param {Function|null} authorizer
   * @returns {boolean} whether an authorizer is now installed
   */
  setSenderAuthorizer(authorizer) {
    this.#authorizeSender = typeof authorizer === 'function' ? authorizer : null;
    return !!this.#authorizeSender;
  }

  /** Whether a roster-authorize port is installed. `false` means nothing is checking membership. */
  get hasSenderAuthorizer() { return !!this.#authorizeSender; }

  /** Remember that `envelopeId` is what put a key in the map for `address`. FIFO-bounded. */
  #noteEstablished(envelopeId, address) {
    if (!envelopeId || !address) return;
    this.#establishedBy.set(envelopeId, address);
    while (this.#establishedBy.size > SecurityLayer.#ESTABLISHED_MAX) {
      this.#establishedBy.delete(this.#establishedBy.keys().next().value);
    }
  }

  /**
   * Undo a first-contact registration — but ONLY if this envelope is what made it.
   *
   * The mute path (`hello.js`) used to call `unregisterPeer` outright, on the premise that the only
   * reason we could be holding this peer's key was the handshake we are now refusing. **That premise
   * stopped being true on 2026-07-30**, when keys began arriving from the roster, proved at join —
   * and Decision 1 narrowed first-contact registration further, so the odds that the key came from
   * somewhere else went up again.
   *
   * A mute is a social act: *I do not want to hear from you.* Deleting cryptographic material the
   * person legitimately established at join is a larger and different act — it breaks verification of
   * their past messages and makes an unmute require a fresh handshake to mean anything. So the refusal
   * undoes its own side effect and nothing else.
   *
   * @returns {boolean} whether anything was removed.
   */
  unregisterPeerIfEstablishedBy(address, envelopeId) {
    if (this.#establishedBy.get(envelopeId) !== address) return false;
    this.#establishedBy.delete(envelopeId);
    this.unregisterPeer(address);
    return true;
  }

  /** @returns {number} envelopes refused because no roster vouched for their signing key. */
  get refusedUnauthorizedSenders() { return this.#refusedUnauthorized; }

  /** @returns {number} authorize steps that passed only because no authorizer was installed. */
  get senderAuthorizationsByAbsence() { return this.#unauthorizedByAbsence; }

  /**
   * Swap the current identity (the agent's mid-flight `swapIdentity`).
   *
   * @param {import('../identity/AgentIdentity.js').AgentIdentity} newIdentity
   */
  swapIdentity(newIdentity) {
    this.#formerKeys.add(this.#identity.pubKey);
    this.#identity = newIdentity;
    this.#peers.set(newIdentity.pubKey, newIdentity.pubKey);
  }

  /** @returns {string} — current self pubkey */
  get selfPubKey() { return this.#identity.pubKey; }

  // ── Identities of our own (Decision 4) ─────────────────────────────────────

  /**
   * Also speak as `identity` when the envelope says we are `address`.
   *
   * This is how a per-circle signing identity is installed: the app derives it (`circleIdentity`)
   * and hands it over with the address it answers at.  Outbound envelopes whose `_from` is that
   * address are signed AND sealed with it; inbound envelopes sealed to its key are opened with it.
   *
   * Idempotent, and safe to call again after a re-derivation — a second call with the same address
   * replaces the identity and forgets the old key's reverse entry.
   *
   * @param {string} address
   * @param {import('../identity/AgentIdentity.js').AgentIdentity} identity
   * @returns {boolean} whether it was registered (deny-by-default on anything malformed)
   */
  addSelfIdentity(address, identity) {
    if (typeof address !== 'string' || !address) return false;
    if (!identity || typeof identity.pubKey !== 'string' || !identity.pubKey) return false;
    if (typeof identity.sign !== 'function' || typeof identity.box !== 'function') return false;
    const previous = this.#selfIdentities.get(address);
    if (previous && previous.pubKey !== identity.pubKey) {
      this.#selfAddressByPubKey.delete(previous.pubKey);
    }
    this.#selfIdentities.set(address, identity);
    this.#selfAddressByPubKey.set(identity.pubKey, address);
    // Self-register exactly as the constructor does for the canonical identity, so an envelope we
    // signed as this identity verifies on a loopback path and so we can seal to our own address.
    this.#peers.set(address, identity.pubKey);
    this.#peers.set(identity.pubKey, identity.pubKey);
    return true;
  }

  /**
   * Stop speaking as the identity registered at `address` (left a circle). Idempotent.
   * @param {string} address
   * @returns {boolean} whether something was removed
   */
  removeSelfIdentity(address) {
    const identity = this.#selfIdentities.get(address);
    if (!identity) return false;
    this.#selfIdentities.delete(address);
    this.#selfAddressByPubKey.delete(identity.pubKey);
    this.#peers.delete(address);
    return true;
  }

  /**
   * The identity of ours that answers at `addressOrPubKey`, or null — accepting EITHER the address
   * it speaks from or the key it signs with, because the outbound path knows the address (`_from`)
   * and the inbound path knows the key (`_to`, canonicalised to what the sender sealed to).
   * @param {string} addressOrPubKey
   * @returns {import('../identity/AgentIdentity.js').AgentIdentity|null}
   */
  selfIdentityFor(addressOrPubKey) {
    if (typeof addressOrPubKey !== 'string' || !addressOrPubKey) return null;
    const direct = this.#selfIdentities.get(addressOrPubKey);
    if (direct) return direct;
    const addr = this.#selfAddressByPubKey.get(addressOrPubKey);
    return addr ? (this.#selfIdentities.get(addr) ?? null) : null;
  }

  /**
   * The ADDRESS we answer at for one of our own identities — what a reply should be stamped
   * `_from`. Null when this is not one of ours (including the canonical identity, whose address is
   * the transport's own and is not this layer's to name).
   * @param {string} addressOrPubKey
   * @returns {string|null}
   */
  ownAddressFor(addressOrPubKey) {
    if (typeof addressOrPubKey !== 'string' || !addressOrPubKey) return null;
    if (this.#selfIdentities.has(addressOrPubKey)) return addressOrPubKey;
    return this.#selfAddressByPubKey.get(addressOrPubKey) ?? null;
  }

  /** Every address we hold an identity of our own for (excluding the canonical one). */
  get selfAddresses() { return [...this.#selfIdentities.keys()]; }

  // ── Peer registry ──────────────────────────────────────────────────────────

  /**
   * Register (or update) a peer's Ed25519 public key.
   * Called externally by the hello handshake (Phase 2) or manually in tests.
   * @param {string} address   — the peer's transport address
   * @param {string} pubKeyB64 — Ed25519 public key in base64url
   */
  registerPeer(address, pubKeyB64) {
    this.#peers.set(address, pubKeyB64);
  }

  /**
   * Learn a peer key from something a PEER asserted (an HI payload), as
   * opposed to something WE established out of band (a roster row, an operator
   * call — those go through `registerPeer`, which still overwrites, because a
   * proof-verified roster is entitled to be the last word).
   *
   * One rule: **establish if absent, refuse if different.**
   *   • absent    → set it (trust on first use)
   *   • identical → no-op
   *   • different → refuse; the held binding survives untouched
   *
   * A legitimate key change does not come this way at all: a person's key
   * through the root-gated ceremony, a circle address through its roster.
   *
   * Since Decision 1 `decryptAndVerify` no longer calls this: the inbound path
   * binds the key that DEMONSTRABLY signed the envelope, not one asserted in a
   * payload beside it. It remains the setter for keys learned from a peer's own
   * claim elsewhere (`createSecureAgent` files an HI's canonical `payload.pubKey`
   * under itself so a mesh peer is reachable by that key), and the establish /
   * refuse rule is the same rule step 5a applies.
   *
   * @param {string} address
   * @param {string} pubKeyB64
   * @returns {'established'|'unchanged'|'refused'}
   */
  learnPeerKey(address, pubKeyB64) {
    if (typeof address !== 'string' || !address)     return 'refused';
    if (typeof pubKeyB64 !== 'string' || !pubKeyB64) return 'refused';
    const held = this.#peers.get(address);
    if (held === undefined)   { this.#peers.set(address, pubKeyB64); return 'established'; }
    if (held === pubKeyB64)   { return 'unchanged'; }
    this.#refusedSubstitutions += 1;
    return 'refused';
  }

  /**
   * Adopt a peer that lives in THIS process: its key is read from the objects themselves instead of a sealed hello.
   * A hello between two agents in one process proves nothing — whoever can call this holds both objects already —
   * so it is replaced, not skipped: the key is bound exactly as a hello's would be (`learnPeerKey`: establish, never
   * replace), and the gate and the fast path run as after a hello.
   *
   * Refused unless every part is provably in-process: both transports are InternalTransports on the SAME bus, the
   * peer's transport is the one connected on that bus at its address, and `peerIdentity` is an AgentIdentity object
   * whose key IS that address (a key handed in as a string is refused). An adopted peer is never handed to sibling
   * devices (`peerBindings`).
   *
   * @param {InternalTransport} ownTransport   this agent's transport on the bus
   * @param {InternalTransport} peerTransport  the peer agent's transport on the same bus
   * @param {AgentIdentity}     peerIdentity   the peer agent's identity object
   * @returns {'established'|'unchanged'|'refused'}
   */
  adoptInProcessPeer(ownTransport, peerTransport, peerIdentity) {
    if (!(ownTransport instanceof InternalTransport) || !(peerTransport instanceof InternalTransport)) return 'refused';
    if (!ownTransport.bus || ownTransport.bus !== peerTransport.bus) return 'refused';
    const address = peerTransport.address;
    if (ownTransport.peerTransport(address) !== peerTransport) return 'refused';
    if (!(peerIdentity instanceof AgentIdentity) || peerIdentity.pubKey !== address) return 'refused';
    const outcome = this.learnPeerKey(address, peerIdentity.pubKey);
    if (outcome !== 'refused') this.#inProcessPeers.add(address);
    return outcome;
  }

  /**
   * The keys bound through `adoptInProcessPeer`, read now — the closed roster of this layer's bus
   * (`createInProcessSenderAuthorizer`).
   * @returns {Set<string>}
   */
  inProcessPeerKeys() {
    const keys = new Set();
    for (const address of this.#inProcessPeers) {
      const key = this.#peers.get(address);
      if (key) keys.add(key);
    }
    return keys;
  }

  /** @returns {number} — inbound key substitutions refused since construction. */
  get refusedKeySubstitutions() { return this.#refusedSubstitutions; }

  /** @returns {string|null} */
  getPeerKey(address) {
    return this.#peers.get(address) ?? null;
  }

  /**
   * Every binding this layer holds for OTHERS — what a device hands its own sibling devices, so a
   * key that greeted one of them is known to all of them. Read-only: the receiving side files each
   * row through `learnPeerKey`, which establishes and never replaces. Own identities are left out;
   * a sibling has its own.
   *
   * @returns {Array<{address: string, pubKey: string}>}
   */
  peerBindings() {
    const own = new Set([this.#identity.pubKey, ...this.#selfIdentities.keys(), ...this.#selfAddressByPubKey.keys()]);
    const out = [];
    for (const [address, pubKey] of this.#peers) {
      if (own.has(address) || own.has(pubKey) || this.#inProcessPeers.has(address)) continue;
      out.push({ address, pubKey });
    }
    return out;
  }

  /** Remove a peer's key so future sends require a fresh hello. */
  unregisterPeer(address) {
    this.#peers.delete(address);
    this.#inProcessPeers.delete(address);
  }

  // ── Outbound ───────────────────────────────────────────────────────────────

  /**
   * Encrypt (if needed) and sign an outbound envelope.
   * Synchronous — all nacl operations are synchronous.
   *
   * @param   {object} envelope — plain envelope from Transport._send
   * @param   {{address?: string|null, pubKey?: string|null}} [carrier] — the sending transport's own address and the key
   *   it was opened for: a network address (NKN) is not a key, so only the transport can say whose it is
   * @returns {object}          — signed (+ optionally encrypted) envelope
   * @throws  {SecurityError}   — UNKNOWN_RECIPIENT if peer not registered; UNKNOWN_SPEAKER if `_from` is no self of ours
   */
  encrypt(envelope, carrier = null) {
    const env = { ...envelope };

    // Decision 4 — WHICH of our identities is speaking. `_from` is stamped by the transport out of
    // the addresses it actually holds (`Transport.sendOneWay`/`sendHello` validate the claim), so
    // this is a lookup among our own keys, never something a peer can steer. Unknown ⇒ refused: the main
    // key in place of a persona's would hand the peer the link between the two.
    const sender = this.selfIdentityFor(env._from) ?? (this.#isMain(env._from, carrier) ? this.#identity : null);
    if (!sender) {
      throw new SecurityError(SEC.UNKNOWN_SPEAKER, `no identity of ours speaks from ${String(env._from).slice(0, 16)}…`);
    }

    if (env._p === P.HI) {
      // HI: sign plaintext; no encryption.
      return this.#sign(env, sender);
    }

    // All other types: encrypt payload for the recipient.
    const recipientKey = this.#peers.get(env._to);
    if (!recipientKey) {
      throw new SecurityError(
        SEC.UNKNOWN_RECIPIENT,
        `No pubKey registered for recipient "${env._to}" — send HI first`,
      );
    }

    const plaintext = new TextEncoder().encode(JSON.stringify(env.payload));
    // Sealed BY the same identity that signs it: the receiver opens the box with the key it holds
    // for `_from`, so boxing as one identity and signing as another makes the envelope undecryptable.
    const { nonce, ciphertext } = sender.box(plaintext, recipientKey);

    // Pack nonce ‖ ciphertext into a single base64url blob.
    const combined = new Uint8Array(nonce.length + ciphertext.length);
    combined.set(nonce, 0);
    combined.set(ciphertext, nonce.length);

    env.payload = { _box: b64encode(combined) };

    // Canonicalise env._to to the *pubkey* the ciphertext was actually
    // boxed for, so the receiver's decryptAndVerify picks the right
    // self-identity (the canonical one or a per-circle one).  Transport routing (_put's `to` parameter) is unaffected —
    // it still uses the address the caller passed in.
    env._to = recipientKey;

    return this.#sign(env, sender);
  }

  // ── Inbound ────────────────────────────────────────────────────────────────

  /**
   * Verify and decrypt an inbound envelope.
   * Synchronous.
   *
   * @param   {object} rawEnvelope — as received from the network
   * @returns {object}             — verified + decrypted envelope
   * @throws  {SecurityError}
   */
  decryptAndVerify(rawEnvelope) {
    const env = { ...rawEnvelope };

    // 1. Replay window.
    const age = Date.now() - env._ts;
    if (Math.abs(age) > REPLAY_WINDOW_MS) {
      throw new SecurityError(
        SEC.REPLAY_WINDOW,
        `Envelope ${env._id} outside replay window (age=${age}ms)`,
      );
    }

    // 2. Dedup.
    this.#cleanDedup();
    if (this.#dedup.has(env._id)) {
      throw new SecurityError(SEC.DUPLICATE, `Duplicate envelope ${env._id}`);
    }
    this.#dedup.set(env._id, Date.now() + DEDUP_TTL_MS);

    // 3. THE INVERSION — which key signed this? The envelope says so itself.
    //
    // There is deliberately no lookup here. The old path read `_from`, fetched the key held for
    // that address and verified against it, which meant the attacker-chosen field decided which key
    // was checked. `_signedBy` cannot do that: whatever it names, the signature must verify against
    // exactly that key, so the pair is self-consistent or the envelope is rejected. What the pair
    // does NOT establish is who the holder is — that is step 5's job, and nothing before step 5 may
    // treat this key as anyone in particular.
    //
    // The FORM of the credential (full key today, possibly a key id) is `senderKey.js`'s business
    // and nothing here knows which it is — that is the L1 seam.
    //
    // The absent-signature case is checked FIRST, because "no signature at all" is the coarser and
    // more useful diagnosis: an envelope with neither is unsigned, not mis-keyed.
    if (!env._sig) {
      throw new SecurityError(SEC.MISSING_SIG, `Envelope ${env._id} has no signature`);
    }
    const senderKey = resolveSenderKey(carriedSenderCredential(env), { lookup: this.#senderKeyLookup });
    if (!senderKey) {
      throw new SecurityError(
        SEC.MISSING_SENDER_KEY,
        `Envelope ${env._id} carries no resolvable signing key (${SENDER_KEY_FIELD})`,
      );
    }

    // 4. Verify the signature AGAINST THAT KEY.
    const sigBytes   = b64decode(env._sig);
    const withoutSig = { ...env, _sig: null };
    if (!AgentIdentity.verify(canonicalize(withoutSig), sigBytes, senderKey)) {
      throw new SecurityError(SEC.BAD_SIG, `Invalid signature on envelope ${env._id}`);
    }

    // 4b. THE WIRE GATE — the wire the sender speaks, read from inside the signature it just passed (so nobody on the
    // path lowered or stripped it). Missing or below ours = refused, before anything is registered or opened. A HIGHER
    // wire is not refused here: the newer side decides. Read HERE, refused AFTER 5a and 5b: until then this key is
    // nobody in particular, and a refusal marks the address it names and answers it. An envelope that 5a or 5b refuses
    // is refused for that, silently, whatever its wire (a throwaway key naming a contact must not cut both sides off,
    // and a stranger must not get a signed answer from a circle address).
    const wireOk = wireAccepted(env[WIRE_FIELD], this.#minWire);

    // ── Everything below runs ONLY on an envelope that is internally consistent. Nothing above
    //    touched `#peers`, so a rejection up to here leaves no trace at all — the rollback the
    //    07-31 fix needed is gone because the mutations it undid no longer happen.

    // 5a. AUTHORIZE — against the binding we already hold. Defence in depth since Decision 1: this
    // no longer decides which key verifies, it only refuses a key that is not the one we were told
    // belongs at this address. Kept because it holds with or without a roster authorizer, on every
    // transport, and it is what makes a proof-verified roster row the last word about an address.
    // There is no exception for a key that "rotated": an inline proof signed by the key we hold used to move the
    // binding, and a revoked device still holds that key. A person's key moves through the root-gated ceremony (the
    // chain a contact pulls), a circle address through its roster — never by a claim inside an envelope.
    const held = this.#peers.get(env._from);
    if (held !== undefined && held !== senderKey) {
      this.#refusedSubstitutions += 1;
      throw new SecurityError(
        SEC.SENDER_NOT_BOUND,
        `Envelope ${env._id} is validly signed, but not by the key held for "${env._from}"`,
      );
    }

    // 5b. AUTHORIZE — against the roster, through the injected port (L3). The kernel asks; it does
    // not know what a circle is. `ownAddress` is the receiver-side handle an implementation maps to
    // one: which of OUR addresses this envelope was sealed to, or null for the canonical identity
    // (out-of-circle traffic, where trust-on-first-use is still the right answer).
    const verdict = askSenderAuthorizer(this.#authorizeSender, {
      senderKey,
      from:        env._from,
      to:          env._to,
      // which envelope: a stale verdict is asked again for the same envelope at its re-judge, so a counter can count
      // envelopes, not verdicts
      id:          env._id,
      ownAddress:  this.ownAddressFor(env._to),
      pattern:     env._p,
      // a HI that answers one (`_re`) is the peer's reciprocal; a HI without is their first contact
      answering:   !!env._re || env?.payload?.ack === true,
    });
    if (!verdict.allow && verdict.stale) {
      this.#dedup.delete(env._id);   // so the same verified envelope can be judged again, once
      throw Object.assign(new SecurityError(
        SEC.SENDER_STALE,
        `Envelope ${env._id} is validly signed by a key that cannot be vouched for yet (${verdict.reason})`,
      ), { bucket: verdict.bucket });
    }
    if (!verdict.allow) {
      this.#refusedUnauthorized += 1;
      throw new SecurityError(
        SEC.SENDER_NOT_AUTHORIZED,
        `Envelope ${env._id} is validly signed by a key no roster vouches for (${verdict.reason})`,
      );
    }
    if (!this.#authorizeSender) {
      this.#unauthorizedByAbsence += 1;
      // Say it ONCE, loudly. With no authorizer installed this layer verifies that a message is genuinely
      // signed by the key it carries — and then accepts it from anyone. That is a defensible state for a
      // test rig or a single-peer tool and a serious one for an app with circles, and the difference is
      // invisible unless someone says so. Counted as well as warned (`senderAuthorizationsByAbsence`),
      // because a counter survives a lost console and a warning survives an unread counter.
      if (!this.#warnedNoAuthorizer) {
        this.#warnedNoAuthorizer = true;
        // NAME the layer. A shell boots several agents — the wire-facing peer agent and a handful of
        // in-process app agents on an internal bus — and every one has its own SecurityLayer. Five
        // identical warnings at boot (2026-08-29, on a phone) read as "the wire is unguarded" when
        // they were the in-process layers, which face no wire; the guarded one was the peer agent.
        // A warning that cannot say WHICH layer it is about is a warning nobody can act on.
        const who = typeof this.#identity?.pubKey === 'string' ? this.#identity.pubKey.slice(0, 12) + '…' : 'unnamed';
        console.warn(
          `[security] NO ROSTER AUTHORIZER INSTALLED on layer ${who} — envelopes are being accepted from any key that `
          + 'signs them correctly, with nothing checking whether that key belongs to anyone you know. '
          + 'Install one with setSenderAuthorizer(fn). This warning appears once per SecurityLayer.',
        );
      }
    }

    // 5b'. The wire refusal, for an envelope that 5a and 5b let through. It is ANSWERABLE (marked, one frame back) only
    // when it would have been accepted had its wire been current: a key we already hold for that address, or a hello
    // (first contact, which 5c would establish). Anything else is refused silently, and nothing is registered either way.
    if (!wireOk) {
      const peerWire = Number.isInteger(env[WIRE_FIELD]) ? env[WIRE_FIELD] : null;
      const answerable = held !== undefined || env._p === P.HI;
      throw Object.assign(new SecurityError(
        SEC.WIRE_REFUSED,
        `Envelope ${env._id} speaks wire ${peerWire ?? 'none'}; this build accepts ${this.#minWire} and up`,
      ), { from: env._from, to: typeof env._to === 'string' ? env._to : null, envelopeId: env._id, peerWire, answerable });
    }

    // 5c. First contact. An address we hold no key for may have one ESTABLISHED by a hello — that
    // is trust-on-first-use, and genuine first contact has to work somehow. It is confined to HI on
    // purpose: TOFU is the out-of-circle answer (contacts, pairing), never the in-circle one, where
    // the roster is the authority and an unknown key is a stranger. Anything else from an address
    // we have never heard of is refused, exactly as before Decision 1.
    if (held === undefined) {
      if (env._p === P.HI) {
        this.#peers.set(env._from, senderKey);
        this.#noteEstablished(env._id, env._from);
      } else if (verdict.allow && typeof verdict.bucket === 'string' && verdict.bucket) {
        // SENT TO ONE OF OUR SCOPED (circle) ADDRESSES, from an address whose key we have not bound YET. The roster may
        // simply be ahead of the binding (a member's address learned a moment later), so this is "cannot vouch yet",
        // not "a stranger": released for ONE more judgement and refused as stale under that bucket, so the host parks
        // it UNREAD and re-judges it through this whole check once a roster read binds the key. Not admitted by parking;
        // still unbound at the re-judge, it is dropped. Anything not to a scoped address of ours is refused below, as
        // before. (Found: a founder's post dropped at a joiner that bound her circle address a moment later.)
        this.#dedup.delete(env._id);
        throw Object.assign(new SecurityError(
          SEC.SENDER_STALE,
          `Envelope ${env._id} comes from "${env._from}", whose key is not bound here yet (held for one more judgement)`,
        ), { bucket: verdict.bucket, staleReason: 'unbound-sender' });
      } else {
        throw new SecurityError(
          SEC.UNKNOWN_SENDER,
          `No pubKey registered for sender "${env._from}" — await HI handshake first`,
        );
      }
    }

    // 6a. HI is plaintext — return as verified.
    if (env._p === P.HI) {
      return env;
    }

    // 6b. Decrypt payload.
    if (!env.payload?._box) {
      throw new SecurityError(
        SEC.DECRYPT_FAILED,
        `Envelope ${env._id} missing encrypted payload (_box field)`,
      );
    }

    const combined   = b64decode(env.payload._box);
    const nonce      = combined.slice(0, 24);
    const ciphertext = combined.slice(24);

    // Pick the right self-identity for nacl.box.open:
    //   • If env._to matches current self pubkey, use current.
    //   • Decision 4 — if env._to is one of OUR OTHER identities (a per-circle one), use that:
    //     the sender sealed to the key they hold for the address they dialled, and for circle
    //     traffic that is the per-circle key, not the canonical one.
    //   • Otherwise try current as a best-effort — nacl.box.open will
    //     fail cleanly if the recipient doesn't match.
    let unboxIdentity = this.#identity;
    if (env._to && env._to !== this.#identity.pubKey) {
      const own  = this.selfIdentityFor(env._to);
      if (own) unboxIdentity = own;
    }
    const plaintext  = unboxIdentity.unbox(ciphertext, nonce, senderKey);
    if (plaintext === null) {
      throw new SecurityError(SEC.DECRYPT_FAILED, `nacl.box.open failed on envelope ${env._id}`);
    }

    env.payload = parseUntrustedJson(new TextDecoder().decode(plaintext));
    return env;
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  /** Is `address` the main identity's: its key (or one it replaced), or the own address of a transport opened for it. */
  #isMain(address, carrier) {
    const mainKey = (k) => k === this.#identity.pubKey || this.#formerKeys.has(k);
    if (mainKey(address)) return true;
    return !!address && address === carrier?.address && (carrier.pubKey == null || mainKey(carrier.pubKey));
  }

  /**
   * Sign an envelope: stamp the signing credential, set _sig to null, sign canonical JSON, store
   * base64url. `signer` is the identity speaking (Decision 4) — the canonical one unless the
   * envelope's `_from` named one of ours.
   *
   * The credential goes on BEFORE signing, so it is inside the signed bytes: an attacker who swaps
   * it must re-sign, which is the whole point — the pair (key, signature) is self-consistent or it
   * is nothing. It buys no trust on its own; `decryptAndVerify` step 5 is where trust happens.
   */
  /** The wire this layer speaks (what its envelopes carry). */
  get wire() { return this.#wire; }

  #sign(env, signer = this.#identity) {
    const credential = senderCredential(signer);
    const unsigned   = {
      ...env,
      ...(credential ? { [SENDER_KEY_FIELD]: credential } : {}),
      [WIRE_FIELD]: this.#wire,   // inside the signed bytes: the receive gate reads a wire nobody could lower
      _sig: null,
    };
    const sig = signer.sign(canonicalize(unsigned));
    return { ...unsigned, _sig: b64encode(sig) };
  }

  /** Remove expired entries from the dedup cache. */
  #cleanDedup() {
    const now = Date.now();
    for (const [id, expires] of this.#dedup) {
      if (expires < now) this.#dedup.delete(id);
    }
  }
}
