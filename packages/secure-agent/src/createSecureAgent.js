/**
 * @onderling/secure-agent — createSecureAgent factory.
 *
 * Safety-by-default composition.  This file ships the FOUNDATION
 * (S0 in the security roadmap); future slices (S1-S8) add opts
 * for mute / helloGates / signed-claim / passphrase-vault /
 * identity-resolver / capability-tokens / audit-log / groups /
 * PFS — each as a checkbox flag, not manual wiring.
 *
 * See Project Files/basis/security-roadmap-2026-05-23.md.
 *
 * # What lands in S0 (this file)
 *
 *   - Persistent identity (vault-backed) via restoreOrGenerate
 *   - Agent with auto-SecurityLayer (already core default)
 *   - Optional NknTransport, wired with useSecurityLayer + auto-HI
 *   - securityStatus diagnostic
 *
 * # What lands in S1 + S2 + S3 (also this file)
 *
 *   - muteListVaultKey   (A.1)   persistent block list (kept here, enforced by the app's direct doors: `mute.covers`)
 *   - helloGate          (A+.1)  PSK / predicate gate (+ the first-contact rate gate)
 *   - webidClaim         (A.2)   sa.claim.sign/verify/serialize/parse
 *   - passphrase         (A.3)   forwards to vault picker → VaultIndexedDB
 *   - webAuthnUnlock     (A+.5)  sa.passkey.{register,unlock} via PRF
 *   - identityResolver   (A.4)   sa.resolver.* + alias-fanout mute
 *   - trustRegistry      (A+.3)  sa.trust (vault-backed)
 *   - capabilityIssuer   (A.5)   sa.caps.issue/verify
 *   - policyEngine       (A.5b)  sa.policy (composes trust + skills)
 *   - Roles re-exported as sa.ROLES + module export
 *   - auditLog           (A.6)   sa.audit signed hash-chain + autoLog
 *   - groupManager       (A.7)   sa.groups (auto-threaded into policy)
 *   - a2aTls             (A+.4)  sa.a2aTls (A2ATransport helper)
 *   - rateLimit          (A+.8)  drops over-quota envelopes
 *   - sa.migrateVaultToPod helper bound to our identity + vault
 *   - usePerfectFwdSec   (A.8)   sa.pfs partial Double-Ratchet
 *                                      (symmetric ratchet; no DH ratchet —
 *                                      see pfs.js header for scope)
 *
 * # Future work
 *
 *   - full Double-Ratchet (DH ratchet + per-message ephemerals)
 *           — requires transport-level integration; not in current scope
 *
 * All roadmap slices S0–S8 are now wired.  STUB_OPTS is empty.
 */

import { readVersionedDoc } from './versionedDoc.js';
import {
  Agent,
  AgentIdentity,
  InternalBus,
  InternalTransport,
  RoutingStrategy,
  TRANSPORT_PRIORITY,
  firstContactRateGate,
  invokeAgentSkill,
  Parts,
  forgetHello,
  param,
  PARAM_SCOPE,
  PARAM_KIND,
} from '@onderling/core';
import { isBackgroundSend, relayAddressRefusal, resolveSenderKey, carriedSenderCredential } from '@onderling/core';
import {
  NknTransport,
  RelayTransport,
  RendezvousTransport,
} from '@onderling/transports';

import {
  tokenGate,
  TrustRegistry,
  CapabilityToken,
  PolicyEngine,
  ROLES,
  GroupManager,
  A2ATLSLayer,
} from '@onderling/core';
import { migrateVaultToPod as migrateVaultToPodFn } from '@onderling/pod-client';
import { createRateLimiter } from './rateLimit.js';
import { makePeerSkillCalls } from './peerSkillCalls.js';
import { loadPFSChain }      from './pfs.js';

import { makeBrowserVault, restoreOrGenerate } from './vault.js';
import { loadMuteSet }                          from './mute.js';
import {
  signClaim    as signClaimFn,
  verifyClaim  as verifyClaimFn,
  serializeClaim,
  parseClaim,
} from './claim.js';
import {
  registerPasskey   as registerPasskeyFn,
  unlockWithPasskey as unlockWithPasskeyFn,
  webauthnAvailable,
  PASSKEY_ERRORS,
} from './passkey.js';
import { loadAuditLog }       from './auditLog.js';
import { chunkPayloadForRoute, makeChunkReassembler } from './peerChunking.js';
import { createSeenInboundRing } from './seenInbound.js';
import { pointKey } from './pointKey.js';

/**
 * @typedef {object} CreateSecureAgentOpts
 *
 * @property {object}  [vault]                  Pre-built Vault (e.g. VaultMemory for tests)
 * @property {string}  [identityVaultPrefix]    Default 'sa-id:'
 * @property {object}  [bus]                    Pre-built InternalBus — share when this agent needs to talk to others in-process (e.g. basis's host+chat topology).  Default: factory builds its own siloed bus.
 * @property {string}  [passphrase]             wraps vault with AES-GCM via PBKDF2 (browser/IndexedDB)
 * @property {boolean|object} [webAuthnUnlock]  true | { rpId, prfSalt, userName, ... }
 *
 * @property {object}  [nknLib]                 window.nkn from CDN, or RN nkn-sdk; absent → no peer transport
 *
 * @property {string}  [muteListVaultKey]       persistent mute slot (omit = in-memory)
 * @property {Function|string|object} [helloGate] fn(envelope)=>bool, PSK string, or { token }
 * @property {object}  [webidClaim]             { webid } binds default WebID for claim.sign()
 * @property {object}  [identityResolver]       MemberMap-shape (or { memberMap }) for alias-aware mute + sa.resolver.*
 * @property {object}  [circleEnforcement]      5.7c — host-injected `{groupsIndex, getOverride, getCirclePolicy, memberMap, getCircleIdForEnv?}` accessors.  Inbound envelopes from a peer in any circle the local user has set `override.chatOff` on, OR from a peer whose MemberMap relation is `'agent'` in a circle where agents are blocked, are dropped after the existing mute-gate.  Fails OPEN on accessor throw so a broken store never silently drops inbound.
 * @property {boolean|object} [capabilityIssuer] true | { defaultExpiresIn }  exposes sa.caps
 * @property {boolean|object} [trustRegistry]    true | { vault }  exposes sa.trust
 * @property {boolean|object} [policyEngine]     true | { groupManager, isRevoked, actorResolver }  exposes sa.policy (requires trustRegistry)
 * @property {boolean|object} [auditLog]        true | { vaultKey, vault?, autoLog? }  exposes sa.audit
 * @property {boolean|object} [groupManager]    true | { vault } exposes sa.groups (auto-threaded into policy)
 * @property {boolean|object} [a2aTls]          true | { a2aAuth } exposes sa.a2aTls
 * @property {boolean|object} [rateLimit]       true | { perPeer, global, exempt(env)→bool } drops over-quota envelopes (exempt passes legitimate bursts, e.g. catch-up batches)
 * @property {boolean|object} [usePerfectFwdSec] true | { vaultKeyPrefix, maxSkip } exposes sa.pfs
 *
 * @property {Function} [onPeerMessage]         ({from, payload, ts}) => void
 * @property {object}   [podWriter]             For S2 / S6 pod-side writes
 *
 * @property {boolean}  [warnOnInsecure=true]   console.warn when a safety opt is off
 */

/**
 * Stubbed opts list — when the caller sets one of these, we warn
 * that it's not implemented yet but the API is reserved.  When the
 * corresponding S slice lands, the warning becomes an activation.
 */
const STUB_OPTS = Object.freeze([
  // passphrase        — wired in S3 (forwarded to vault picker)
  // webAuthnUnlock    — wired in S3 (exposes sa.passkey.{register,unlock})
  // muteListVaultKey  — wired in S1
  // helloGate         — wired in S1
  // webidClaim        — wired in S2
  // identityResolver  — wired in S4 (sa.resolver.* + mute-fanout)
  // capabilityIssuer  — wired in S5 (sa.caps.{issue,verify})
  // trustRegistry     — wired in S5 (sa.trust.* — vault-backed)
  // policyEngine      — wired in S5 (sa.policy)
  // auditLog          — wired in S6 (sa.audit.* signed hash-chain)
  // groupManager      — wired in S7 (sa.groups)
  // a2aTls            — wired in S7 (sa.a2aTls)
  // rateLimit         — wired in S7 (drops envelopes over quota)
  // usePerfectFwdSec  — wired in S8 (sa.pfs — partial Double-Ratchet)
]);

/**
 * Phase-2 · Piece-1 (G4) — default bound on failover attempts per send.
 * Caps how many transport tiers a single `sendToPeer` will try before it
 * gives up and lets the error propagate (to the outer handshake-retry, then
 * the app's hold/error path).  With direct→mesh (relay→NKN) only two tiers
 * exist today; the budget guards against a router that keeps yielding fresh
 * names so a truly-unreachable peer can't spin.  Override per-call with
 * `opts.failoverBudget`.
 */
const FAILOVER_ATTEMPT_BUDGET = 3;

/**
 * Phase-2 · Piece-1 (G4) — classify a send error as an APPLICATION/skill
 * error (which must NOT trigger transport failover) vs a transport-class
 * error (which does).  The secure send path performs only transport work
 * (HI handshake + one-way send), so the default is transport-class; this
 * returns `true` only for errors a different transport could not fix:
 *   - an explicit marker (`err.application` / `err.isApplicationError`, or
 *     `err.name` of `ApplicationError` / `SkillError`), or
 *   - a message that names an application-layer refusal (muted / refused /
 *     forbidden / not permitted / invalid payload).
 *
 * @param {*} err
 * @returns {boolean}
 */
function isApplicationError(err) {
  if (!err) return false;
  if (err.application === true || err.isApplicationError === true) return true;
  const name = err.name;
  if (name === 'ApplicationError' || name === 'SkillError') return true;
  return /\bmuted\b|refused|not permitted|forbidden|invalid payload/i.test(
    String(err?.message ?? err),
  );
}

/**
 * Build a secure agent + (optional) cross-peer transport.
 *
 * @param {CreateSecureAgentOpts} [opts]
 * @returns {Promise<{
 *   agent: Agent,
 *   identity: { pubKey: string, stableId: string, vault: object },
 *   peer: {
 *     connect: () => Promise<{ address: string, status: string }>,
 *     sendTo:  (addr: string, payload: any) => Promise<void>,
 *     status:  string,
 *     address: string|null,
 *   },
 *   securityStatus: () => object,
 *   shutdown: () => Promise<void>,
 *   mute: {
 *     add: (addr) => Promise<boolean>,
 *     remove: (addr) => Promise<boolean>,
 *     has: (addr) => boolean,
 *     list: () => string[],
 *     clear: () => Promise<void>,
 *     size: number,
 *   },
 *   claim: {
 *     sign: (args?: { webid?: string, nknAddr?: string, ttlMs?: number }) => object,
 *     verify: (claim, opts?) => { ok: true, body } | { ok: false, reason },
 *     serialize: (claim) => string,
 *     parse: (str) => object,
 *     boundWebid: string|null,
 *   },
 * }>}
 */
// A self address is YOUNG this long after it is first registered (its introduction may not have reached every member),
// and a send held from it re-flushes at each of these delays before falling back to the presence flush.
const YOUNG_ADDRESS_WINDOW_MS = param({ key: 'secureAgent.youngAddressWindowMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 60_000 });
const YOUNG_ADDRESS_RETRY_MS = param({ key: 'secureAgent.youngAddressRetryMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: Object.freeze([2_000, 5_000, 10_000]) });
/** How many stale envelopes one bucket (a circle) may hold while its sender check is refreshed; the oldest goes first. */
/** How long this device remembers WHICH relays took a message the sweep sent on several (`relayGaveUp`): as long as a
 *  relay may hold it (the relay's queue TTL; queueRetentionMatchesTheApp pins the two together). */
// MOST PEERS the outbox holds anything for; past it the least-recently-queued peer's whole queue goes. Sized for the alpha
// with room (five circles of fifteen are ~75 addresses, one per circle): at 64 a start that held for every absent member
// evicted queues and the boot re-fan held their lines again, ~1350 holds and ~90 evictions in a start's first 40 s on the
// seeded phone, each a write of the outbox. A held queue is small (one entry per line, 50 at most).
// HOW LONG a held message waits for its peer: a day, as long as a relay holds it (`relay.queueTtlMs`;
// queueRetentionMatchesTheApp pins the two together). `0`/negative through the option disables the TTL.
const HOLD_TTL_MS = param({ key: 'secureAgent.holdTtlMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 24 * 60 * 60 * 1000 });
// MOST messages held for ONE peer; past it the oldest is dropped (and reported).
const HOLD_MAX_PER_PEER = param({ key: 'secureAgent.holdMaxPerPeer', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 50 });
// Consecutive failed delivery attempts to one address before the attempts stop (0 through the option = never stop).
const HOLD_MAX_DELIVERY_FAILURES = param({ key: 'secureAgent.holdMaxDeliveryFailures', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 3 });
const HOLD_MAX_PEERS = param({ key: 'secureAgent.holdMaxPeers', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 256 });
// HOW LONG a send or a flush waits for the reading of the outbox a previous run left, counted from the start of the agent.
// Past it they go on without it (said once); what it holds joins the hold when the read does come, and nothing is saved
// over it meanwhile. 30 s: every shell's store answers from memory, so this is reached only by a store that hangs; long
// enough for a slow disk at a loaded start, since a send that goes before the read can go ahead of what that run held.
// `0`, a negative number or `Infinity` through the option: no bound.
const OUTBOX_RESTORE_WAIT_MS = param({ key: 'secureAgent.outboxRestoreWaitMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 30_000 });
// HOW LONG a flush waits for ONE held message to be sent (the handshake, every route it may try, every chunk). Past it the
// message stays held and the flush ends as one the address did not answer (said; not counted against the address), so a
// send joins the hold behind it where it would have waited for ever. The attempt itself is kept (`unsettled`): the
// next flush waits for it this long again and starts no second one. Two minutes: well past what a send usually takes
// (three routes of at most a 15 s handshake wait each, a paced start), so it is reached by a put that never settles, or
// by a large message on a slow route, which is then still sent once.
// `0`, a negative number or `Infinity` through the option: no bound.
const FLUSH_PUT_WAIT_MS = param({ key: 'secureAgent.flushPutWaitMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 2 * 60 * 1000 });
/** The longest delay a timer counts (a signed 32-bit number of ms, some 24.8 days): the platform's limit, not a tunable. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;
const SWEPT_COPIES_TTL_MS = param({ key: 'secureAgent.sweptCopiesTtlMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 24 * 60 * 60 * 1000 });
/** How many such messages it remembers at once; the oldest goes first (then a give-up for it is reported as before). */
const SWEPT_COPIES_MAX = param({ key: 'secureAgent.sweptCopiesMax', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 1024 });
/** How many peers the record of 'which relay they last spoke to us on' keeps (`relaySweep` tries that relay first); the one
 *  heard from longest ago goes first. 1024: a few hundred contacts' addresses; a peer dropped is simply swept in order again. */
const HEARD_ON_MAX = param({ key: 'secureAgent.heardOnMax', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 1024 });
/** An address never seen alive gets at most ONE wire attempt per this interval; a send in between joins its hold with
 *  no wire attempt and no wait. 60 s: a send to a dead address costs a full handshake wait (seconds, ~15 s on a phone),
 *  so a never-answering roster address costs at most one such wait a minute however often the device sends, while a
 *  newcomer is unaffected (the join signals them present, which drains the hold at once). */
const NOT_YET_ATTEMPT_INTERVAL_MS = param({ key: 'secureAgent.notYetAttemptIntervalMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 60_000 });
/** How many held-for ADDRESSES a flush attempts side by side (each address's own messages still go one after another,
 *  oldest first). A flush on (re)connect used to walk the addresses one by one, so K unreachable addresses cost K handshake
 *  waits in a row (~15 s each on a phone). 4: one wait per four addresses, while the handshakes on one relay socket and
 *  their key work on a phone stay few at once. */
/** How many addresses the record of 'seen alive at least once' keeps (persisted with the holds); the one longest without a
 *  sign of life goes first. Without a bound it only grows: a removed member's addresses would stay in it for ever. A time
 *  bound would be wrong: an address that answered a day ago and is dead now must still be judged dead (that is what the
 *  dead record saves a phone from: a handshake wait per dead roster address at every boot). 1024: a few hundred contacts'
 *  circle addresses, while the persisted outbox stays small. Dropped = 'not yet' again: one attempt per interval. */
const SEEN_ALIVE_MAX = param({ key: 'secureAgent.seenAliveMax', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 1024 });
const FLUSH_PARALLEL_ADDRESSES = param({ key: 'secureAgent.flushParallelAddresses', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 4 });
const STALE_PARK_MAX = param({ key: 'secureAgent.staleParkMax', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 64 });
/** How long a parked stale envelope waits for a refreshed sender check before its bucket is judged once more. */
const STALE_PARK_TTL_MS = param({ key: 'secureAgent.staleParkTtlMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 60_000 });
/** How many bytes of parked envelopes one bucket (a circle) may hold; parked input is unauthenticated, so it is capped by
 *  size as well as by count, the oldest going first. */
const STALE_PARK_MAX_BYTES = param({ key: 'secureAgent.staleParkMaxBytes', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 1_048_576 });



export async function createSecureAgent(opts = {}) {
  // warn about stubbed opts so callers know what's wired now
  // vs what they're asking for that will activate in a future slice.
  if (opts.warnOnInsecure !== false && typeof console !== 'undefined') {
    for (const key of STUB_OPTS) {
      if (opts[key] !== undefined) {
        console.warn(
          `[secure-agent] opt "${key}" is RESERVED for a future slice ` +
          `(see security-roadmap-2026-05-23.md).  Currently a no-op; the ` +
          `factory's S0 foundation has wired identity + SecurityLayer + ` +
          `auto-HI + rotation.  Your "${key}" value is preserved on the ` +
          `returned object as .pendingOpts.${key}.`,
        );
      }
    }
  }

  // Forward-declared so async ops below can fire-and-forget into the
  // audit log without caring whether it's wired or not.
  let auditLog = null;
  const audit = (event, subject, data) => {
    if (!auditLog) return;
    auditLog.append({ event, subject, data })
      .catch((err) => console.warn('[secure-agent] audit append failed', err));
  };

  // ─── Identity (persists across page loads when vault supports it) ───
  // when opts.passphrase is set, the picker promotes us from
  // VaultLocalStorage (plaintext) to VaultIndexedDB (AES-GCM via
  // PBKDF2(passphrase, dbName)).  See vault.js for the picker.
  const vault = opts.vault ?? makeBrowserVault({
    prefix:     opts.identityVaultPrefix ?? 'sa-id:',
    passphrase: opts.passphrase ?? null,
  });
  const identity = await restoreOrGenerate(vault);

  // ─── Agent on an InternalBus ─────────────────────────────────────
  // Default: factory builds its own siloed bus (single-agent topology).
  // Override: pass opts.bus when this agent must talk to other in-process
  // agents (e.g. basis's host+chat topology — chatAgent comes from
  // the factory; hostAgent is built manually; both share the bus).
  const bus = opts.bus ?? new InternalBus();
  const transport = new InternalTransport(bus, identity.pubKey);
  // ─── T5.1 (unification / OBJ-1) — ONE router shared with the core Agent ───
  // The secure-agent routes `sendToPeer` via this RoutingStrategy (T2), and we pass the SAME
  // instance to the core Agent so `agent.routing === routing`. That unifies the two routers: the
  // core Agent's hooks that pin a transport on `agent.routing` — notably `enableRendezvous` (auto
  // WebRTC upgrade) + mdns/ble registration — now take effect on the secure-agent's sendToPeer path
  // too (resolving the T3b/T4 entanglement). Transports register via `routing.addTransport(name, tx)`
  // DIRECTLY (not `agent.addTransport`, which would re-wrap security over makeReceiveHandler's wiring).
  //
  // Phase-2 · Piece-2 (B2 wiring) — attach a PeerGraph so the send path's
  // `addressFor` (route → PeerGraph.addressesOf) can resolve the
  // transport-appropriate wire address per peer (relay routes by the Ed25519
  // pubKey; NKN by its seed-derived native address — one canonical peer id,
  // two wire addresses). The app owns the peer registry, so it is normally
  // attached AFTER boot via `sa.attachPeerGraph(...)`; `opts.peerGraph` covers
  // callers (tests / pre-built topologies) that already have one at factory
  // time. With no graph, `addressesOf` has nothing to resolve and the address
  // degrades to the caller-supplied id — the pre-slice-2 behaviour.
  const routing = new RoutingStrategy({
    transports: new Map(),
    peerGraph:  opts.peerGraph ?? null,
  });
  const agent = new Agent({ identity, transport, routing });
  // Other agents' kernel task requests over this factory's transports (`acceptPeerSkillCalls`): OFF unless the
  // composition asks — `true`, or `{maxPartsBytes, perPeer}` to tune the caps. See `peerSkillCalls.js`.
  const peerSkillCalls = opts.acceptPeerSkillCalls
    ? makePeerSkillCalls({ agent, ...(typeof opts.acceptPeerSkillCalls === 'object' ? opts.acceptPeerSkillCalls : {}) })
    : null;
  await agent.start();

  // ─── persistent mute set (A.1) ───────────────────────────────
  // Match key today = NKN peer address.  S4 (identity-resolver) will
  // additionally match on stableId + webid when those mappings exist.
  const muteSet = await loadMuteSet({
    vault,
    vaultKey: opts.muteListVaultKey ?? null,
  });

  // ─── helloGate (A+.1) ────────────────────────────────────────
  // Layers, composed AND-wise (ALL must pass to accept the HI):
  //   1. mute-block gate (always): reject a muted peer's HI (the only pre-registration drop point for it).
  //   2. first-contact rate bound (always): cap how fast NEW (not-yet-known) senders register, so a flood of
  //      stranger hellos on a local transport can't grow the peer graph unboundedly. A KNOWN peer (already in
  //      the graph) is unaffected. This bounds a RESOURCE — it is NOT the authz boundary (who-may-send binds
  //      at the receive-path roster-authorize + seal). "known" reads the PEER GRAPH, not the key store,
  //      because the SecurityLayer auto-registers the HI key before this gate runs. Tunable via
  //      `opts.helloRateLimit = { maxPerWindow, windowMs }`; a no-PeerGraph agent has nothing to grow, so the
  //      bound is a no-op there (every sender reads as "known").
  //   3. user-supplied gate (optional): tokenGate(string) | groupGate | custom fn.
  const userHelloGate = resolveHelloGate(opts.helloGate);
  // A block is on a PERSON, not on an address. The envelope drop and the outbound refusal have gone
  // through `isPeerMuted` (which fans the check across a peer's known aliases — pubKey, webid, stableId)
  // since the identity resolver landed; this gate still asked the raw set, so a blocked person's HI from
  // a SECOND address walked straight in and registered, and only their envelopes were dropped afterwards.
  // Blocking one address is not blocking someone. `isPeerMuted` degrades to the same sync check when no
  // resolver is wired, so a composition without one is unchanged.
  // Refusing a blocked person is a SILENT drop — nothing is sent back, by design (an error reply
  // would confirm to them that they reached you). Silent to them, not to us: every refusal bumps
  // this counter, so "their message never arrived" can be told apart from "the transport flaked".
  let mutedDrops = 0;
  // EVERY DROP AT THE RECEIVE BOUNDARY SAYS WHY — once per reason and sender, and counted per reason (`securityStatus`).
  // A drop is silent toward the sender by design; silent toward us it is indistinguishable from "never arrived" (a
  // statement that reached a member's socket and vanished before their router cost two days to find).
  const receiveDrops = {};
  const receiveDropSaid = new Set();
  const RECEIVE_DROP_SAID_MAX = 500;
  const noteDrop = (reason, env) => {
    receiveDrops[reason] = (receiveDrops[reason] ?? 0) + 1;
    const from = String(env?._from ?? '?');
    const key = `${reason}|${from}`;
    if (receiveDropSaid.has(key)) return;
    receiveDropSaid.add(key);
    // bounded: a long-running device meets many senders (a Set iterates oldest first)
    while (receiveDropSaid.size > RECEIVE_DROP_SAID_MAX) receiveDropSaid.delete(receiveDropSaid.values().next().value);
    if (typeof console !== 'undefined') {
      console.info(`[secure-agent] dropped an inbound envelope from …${from.slice(-6)} (${reason}) — subtype ${env?.payload?.subtype ?? env?._p ?? '?'}; further drops of this kind from this sender are counted, not said`);
    }
  };
  const rl = (opts.helloRateLimit && typeof opts.helloRateLimit === 'object') ? opts.helloRateLimit : {};
  const boundGate = firstContactRateGate({
    isKnown: async (from) => !agent.peers || !!(await agent.peers.get(from)),
    maxPerWindow: rl.maxPerWindow,
    windowMs:     rl.windowMs,
  });
  // The block list is NOT a gate here (Frits 2026-11-12): a block is about DIRECT contact, and this layer cannot tell a
  // direct message from circle traffic (nothing below the app learns that a circle exists). The app's direct doors ask
  // `mute.covers(addr)`; circle traffic never does, so a block never makes one member's view of a circle drift.
  const gates = [boundGate, ...(userHelloGate ? [userHelloGate] : [])];
  const composedGate = async (env) => {
    for (const g of gates) {
      if (await g(env)) continue;
      // the first-contact limit and an app's own gate say their drops here
      if (g === boundGate) noteDrop('first-contact-limited', env);
      else noteDrop('hello-gate', env);
      return false;
    }
    return true;
  };
  agent.setHelloGate(composedGate);

  // ─── signed WebID claim (A.2) ────────────────────────────────
  // Bind the WebID once (factory-time) if the caller passed one; then
  // signClaim() can default to it.  No bound webid → caller must pass
  // it to each signClaim call.
  const boundWebid = (typeof opts.webidClaim === 'object' && opts.webidClaim)
    ? (opts.webidClaim.webid ?? null)
    : null;

  // ─── passphrase + WebAuthn (A.3 + A+.5) ──────────────────────
  // The passphrase has already been forwarded to the vault picker
  // above.  Here we record whether the vault was actually wrapped,
  // for securityStatus reporting.
  // (No way to introspect VaultIndexedDB's enc state from outside;
  //  we proxy on the user's opts + runtime support.)
  const vaultEncrypted = !!opts.passphrase
                      && typeof globalThis.indexedDB !== 'undefined'
                      && !opts.vault;

  // WebAuthn binding — config + helpers.  Accept:
  //   true                          → infer rpId from window.location.hostname
  //   { rpId, rpName, prfSalt, ... }→ explicit config
  const passkeyConfig = resolvePasskeyConfig(opts.webAuthnUnlock);

  // ─── identity-resolver (A.4) ─────────────────────────────────
  // Compose SecurityLayer (addr→pubKey) with the caller-supplied
  // MemberMap-like (pubKey/webid/stableId→member).  Either source may
  // be absent; the resolver degrades gracefully (returns null).
  //
  // identityResolver opt forms:
  //   memberMap-shape       → treat as MemberMap directly
  //   { memberMap }         → object form for future expansion
  const resolverMemberMap = pickResolverMemberMap(opts.identityResolver);

  // ── Peer identity resolution (a device-local projection) ────────────────────────────────────────────
  // Maps a volatile identifier (a per-circle address / a rotating pubKey) to the stable person, and fans a
  // mute across ALL of a peer's known aliases. It lives HERE — inlined over this factory's own sources —
  // and deliberately NOT on the MemberMap/identity layer, for a disclosure reason, not just convenience:
  // `aliasesFor` is the one place that LINKS a person's per-circle addresses back to one person, and
  // per-circle unlinkability makes that linkage device-local ("nobody else's to see"), while a MemberMap
  // can be pod-backed/shared. Its three inputs all compose here: the SecurityLayer (addr→pubKey), the
  // device-local `peerIdentityOf` alias→canonical map, and the caller's MemberMap. The mute LIST is
  // portable (opaque strings, your list); the RESOLUTION of an address to a person is not.
  //
  // addr → pubKey. The device-local identity link FIRST — since Decision 4 the SecurityLayer can no longer
  // answer "who is this" for a per-circle address (its `getPeerKey` returns that CIRCLE's signing key, a
  // different answer per circle); only `peerIdentityOf` (kept below — read at CALL time, so referencing it
  // here is safe) knows the canonical person. Then a host-supplied hook, then the SecurityLayer.
  const pubKeyForAddr = (addr) => {
    try {
      const canonical = peerIdentityOf.get?.(addr)
        ?? (typeof opts.identityResolver?.identityForAddr === 'function'
          ? opts.identityResolver.identityForAddr(addr) : null);
      if (canonical) return canonical;
    } catch { /* fall through to the SecurityLayer */ }
    if (!agent.security || typeof agent.security.getPeerKey !== 'function') return null;
    return agent.security.getPeerKey(addr);
  };
  const resolveMemberByAddr = async (addr) => {
    if (!addr) return null;
    const pubKey = pubKeyForAddr(addr);
    if (pubKey && resolverMemberMap?.resolveByPubKey) {
      const m = await resolverMemberMap.resolveByPubKey(pubKey);
      if (m) return m;
    }
    // Fallback: treat addr AS a pubKey (pubKey-addressed transports, e.g. NKN — the address IS the key).
    if (resolverMemberMap?.resolveByPubKey) {
      const m = await resolverMemberMap.resolveByPubKey(addr);
      if (m) return m;
    }
    return null;
  };
  // The SET of identifiers we believe equate to this peer — the mute-fanout input. addr + pubKey + the
  // resolved member's {pubKey, webid, stableId}, deduped.
  const aliasesForAddr = async (addr) => {
    const set = new Set();
    if (addr) set.add(addr);
    const pubKey = pubKeyForAddr(addr);
    if (pubKey) set.add(pubKey);
    const m = await resolveMemberByAddr(addr);
    if (m?.pubKey)   set.add(m.pubKey);
    if (m?.webid)    set.add(m.webid);
    if (m?.stableId) set.add(m.stableId);
    return [...set];
  };
  // The `sa.resolver` surface (the security journeys assert `aliasesFor` here). A plain projection object,
  // not a class — its logic is these closures over the factory's sources.
  const peerResolver = {
    get hasMemberMap() { return !!resolverMemberMap; },
    get hasSecurity()  { return !!agent.security; },
    pubKeyForAddr,
    /** The person behind `addr` ONLY when they proved the address (no host hook, no crypto-layer fallback), else null. */
    provenPubKeyForAddr: (addr) => (typeof addr === 'string' && addr ? (provenIdentityOf.get(addr) ?? null) : null),
    resolveByAddr:     resolveMemberByAddr,
    resolveByPubKey:   async (pubKey)   => (pubKey && resolverMemberMap?.resolveByPubKey   ? resolverMemberMap.resolveByPubKey(pubKey)     : null),
    resolveByWebid:    async (webid)    => (webid && resolverMemberMap?.resolveByWebid     ? resolverMemberMap.resolveByWebid(webid)       : null),
    resolveByStableId: async (stableId) => (stableId && resolverMemberMap?.resolveByStableId ? resolverMemberMap.resolveByStableId(stableId) : null),
    aliasesFor:        aliasesForAddr,
  };

  // ─── 5.7c — circle override enforcement (chat-off + agent-block) ──
  // Host-injected accessors let the substrate (basis v2) consult
  // its GroupsIndex + per-circle override store + per-circle policy
  // store without secure-agent knowing about them.  Only the addr→
  // webid resolution + the decision boundary live here.
  //
  // Failure model: FAIL-OPEN.  An accessor that throws — or the
  // predicate itself — is treated as "no decision" so a broken store
  // never silently drops user-facing inbound.  The audit log records
  // the throw when wired so operators can see the misconfig.
  //
  // Order vs mute-set: the receive handler runs the mute fast-path
  // FIRST (so muted peers never even reach the override layer); only
  // non-muted envelopes are evaluated against the circle gates.
  const circleEnf = pickCircleEnforcement(opts.circleEnforcement);

  /**
   * Resolve the inbound peer's webid via the identityResolver chain.
   * Returns null when the resolver/security layer don't yet know the
   * peer (e.g. a stranger pre-HI) — the caller treats null as "no
   * enforcement decision possible" and lets the envelope through.
   */
  async function peerWebidFor(addr) {
    if (!addr) return null;
    try {
      const m = await peerResolver.resolveByAddr(addr);
      return m?.webid ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Evaluate the 5.7c chat-off + agent-block gates for an inbound
   * envelope.  Returns `true` if the envelope must be DROPPED; `false`
   * otherwise.  Fails open on any error.
   */
  async function isInboundCircleBlocked(env) {
    if (!circleEnf) return false;
    const addr = env?._from;
    if (!addr) return false;
    let peerWebid = null;
    try {
      peerWebid = await peerWebidFor(addr);
    } catch (err) {
      console.warn('[secure-agent] circleEnforcement: webid resolve failed', err?.message ?? err);
      audit('circleEnforcement.error', addr, { stage: 'resolveWebid', error: String(err?.message ?? err) });
      return false;
    }
    if (!peerWebid) return false;   // unknown peer → no enforcement signal

    // 1) Chat-off — any shared-circle override silences this peer.
    try {
      const off = await isInboundChatOffLocal({
        peerWebid,
        groupsIndex: circleEnf.groupsIndex,
        getOverride: circleEnf.getOverride,
      });
      if (off) {
        audit('circleEnforcement.drop', addr, { reason: 'chatOff', peerWebid });
        return true;
      }
    } catch (err) {
      console.warn('[secure-agent] circleEnforcement: chat-off predicate threw', err?.message ?? err);
      audit('circleEnforcement.error', addr, { stage: 'chatOff', error: String(err?.message ?? err) });
      // fail open
    }

    // 2) Agent-block — needs a circleId scope; ask the host to pick.
    let circleId = null;
    try {
      circleId = typeof circleEnf.getCircleIdForEnv === 'function'
        ? circleEnf.getCircleIdForEnv(env, peerWebid)
        : null;
    } catch (err) {
      console.warn('[secure-agent] circleEnforcement: getCircleIdForEnv threw', err?.message ?? err);
      audit('circleEnforcement.error', addr, { stage: 'getCircleIdForEnv', error: String(err?.message ?? err) });
      circleId = null;
    }
    if (typeof circleId === 'string' && circleId) {
      try {
        const blocked = await isInboundAgentBlockedLocal({
          peerWebid,
          circleId,
          memberMap:       circleEnf.memberMap,
          getCirclePolicy: circleEnf.getCirclePolicy,
          getOverride:     circleEnf.getOverride,
        });
        if (blocked) {
          audit('circleEnforcement.drop', addr, { reason: 'agentBlocked', peerWebid, circleId });
          return true;
        }
      } catch (err) {
        console.warn('[secure-agent] circleEnforcement: agent-block predicate threw', err?.message ?? err);
        audit('circleEnforcement.error', addr, { stage: 'agentBlock', error: String(err?.message ?? err) });
        // fail open
      }
    }
    return false;
  }

  /**
   * Mute check with resolver fanout.  An envelope from `addr` is
   * considered muted if EITHER:
   *   - addr is in the mute set (sync fast-path), OR
   *   - any of {pubKey, webid, stableId} for addr is in the mute set.
   *
   * Without a resolver wired, this collapses to the sync fast-path.
   */
  async function isPeerMuted(addr) {
    if (!addr) return false;
    if (muteSet.has(addr)) return true;
    // The fan across a person's other addresses is what makes a block about a PERSON. It used to be
    // skipped unless a MemberMap was supplied — but `aliasesFor` never needed one: its first and most
    // important source is the device-local alias map the roster binding fills in, which is exactly
    // where a per-circle address is linked to the person who speaks from it. With that guard in
    // place, a shell that supplies no MemberMap (the app does not) got address-deep blocking only:
    // block someone from a post, and their next circle message — sent from their per-circle address —
    // arrived anyway. Ask the resolver for whatever it knows and check all of it.
    const aliases = await peerResolver.aliasesFor(addr);
    for (const a of aliases) if (muteSet.has(a)) return true;
    return false;
  }

  // ─── TrustRegistry + CapabilityTokens + PolicyEngine ─────────
  // (A.5 caps + A+.2 Roles + A+.3 Trust)
  //
  // TrustRegistry: persistent per-peer trust/tier/group/token-grant
  // records.  Vault-backed; reuses the agent's vault by default (so
  // identity + trust live side-by-side), or a separate vault may be
  // supplied for isolation (e.g. pod-mirrored trust vs local identity).
  let trustRegistry = null;
  if (opts.trustRegistry) {
    const trustVault = (typeof opts.trustRegistry === 'object' && opts.trustRegistry.vault)
      ? opts.trustRegistry.vault
      : vault;
    trustRegistry = new TrustRegistry(trustVault);
  }

  // CapabilityToken issuance + verification helpers, bound to the
  // factory's identity (signer) and pubKey (expected-agent on verify).
  const capDefaults = (typeof opts.capabilityIssuer === 'object' && opts.capabilityIssuer)
    ? opts.capabilityIssuer
    : {};
  const capsWired = !!opts.capabilityIssuer;

  // ─── GroupManager (A.7) ──────────────────────────────────────
  // Closed-group membership proofs.  Vault-backed; reuses identity
  // vault by default.  Threaded into PolicyEngine when both are wired
  // (so policy checks can consult group membership).
  let groupManager = null;
  if (opts.groupManager) {
    const gmOpts = (typeof opts.groupManager === 'object') ? opts.groupManager : {};
    const gmVault = gmOpts.vault ?? vault;
    groupManager = new GroupManager({ identity, vault: gmVault });
  }

  // PolicyEngine wiring — composed when opted in.  Requires
  // trustRegistry (created here) + agent.skills (always present).  An
  // optional actorResolver may be the same MemberMap-shape we received
  // in S4 (it must expose .resolve to satisfy PolicyEngine — we adapt
  // below).
  let policyEngine = null;
  if (opts.policyEngine) {
    if (!trustRegistry) {
      throw new Error(
        'createSecureAgent: policyEngine requires trustRegistry to also be enabled.',
      );
    }
    const peOpts = (typeof opts.policyEngine === 'object') ? opts.policyEngine : {};
    policyEngine = new PolicyEngine({
      trustRegistry,
      skillRegistry: agent.skills,
      agentPubKey:   identity.pubKey,
      // Auto-thread the GroupManager we built above unless the caller
      // explicitly supplied a different one (covers the "use my own
      // pre-built GroupManager" escape hatch).
      groupManager:  peOpts.groupManager  ?? groupManager ?? null,
      isRevoked:     peOpts.isRevoked     ?? null,
      // the allow-list beside the revocation list (fixed at construction like it): see PolicyEngine
      isAllowed:     peOpts.isAllowed     ?? null,
      actorResolver: peOpts.actorResolver ?? null,
      // told of every refused presented token (a log's way in, never a gate): see PolicyEngine
      onDenied:      peOpts.onDenied      ?? null,
      // whether the host knows an unrecorded wire caller (own devices, shared circles, contacts): absent → as before
      isKnown:       peOpts.isKnown       ?? null,
    });
    // ATTACH it to the agent — without this the engine is built + exposed as
    // `sa.policy` but `agent.policyEngine` stays null, so `runGatedSkill` never
    // consults it: a silent no-op that looks like enforcement. (The PE needs
    // `agent.skills`, hence attach-after-build.)
    agent.policyEngine = policyEngine;
  }

  // ─── A2ATLSLayer (A+.4) ──────────────────────────────────────
  // For agents that compose A2ATransport (HTTPS + Bearer JWT).  The
  // layer itself just wraps A2AAuth (which the caller supplies if any).
  let a2aTls = null;
  if (opts.a2aTls) {
    const aOpts = (typeof opts.a2aTls === 'object') ? opts.a2aTls : {};
    a2aTls = new A2ATLSLayer({ a2aAuth: aOpts.a2aAuth ?? null });
  }

  // ─── rate-limit (A+.8) ───────────────────────────────────────
  // Per-peer + global token-bucket; drops over-quota envelopes BEFORE
  // they reach onPeerMessage.  Default tuning is chat-pace; apps with
  // bursty traffic should pass explicit limits or false.
  let rateLimiter = null;
  // `exempt(env) → boolean` — an INJECTED predicate for legitimate bursts (the app's catch-up
  // replay batches: one reconnect serve is up to 1000 items, which the chat-pace buckets would
  // silently discard). The vocabulary of WHICH subtypes are burst-legitimate belongs to the app,
  // not this substrate, so it rides in rather than being read from a table here. An exempt
  // envelope neither consumes tokens nor drops. The stated trade: exempted subtypes fall back to
  // the verify gates behind them (signed-only ingest) instead of this bucket.
  let rateLimitExempt = null;
  if (opts.rateLimit) {
    const rlOpts = (typeof opts.rateLimit === 'object') ? opts.rateLimit : {};
    rateLimiter = createRateLimiter({
      perPeer: rlOpts.perPeer,
      global:  rlOpts.global,
    });
    rateLimitExempt = typeof rlOpts.exempt === 'function' ? rlOpts.exempt : null;
  }

  // ─── Perfect Forward Secrecy (A.8, partial Double-Ratchet) ──
  // Per-peer symmetric KDF chain.  Each message gets a fresh one-time
  // key derived via HKDF-SHA256; old keys are deleted after use.
  //
  // SCOPE NOTE: this implements the SYMMETRIC ratchet only.  Without
  // a DH ratchet, an attacker who later steals an identity private
  // key can recompute the chain seed (it's derived from static DH
  // over identity keys) and decrypt every message ever sent on the
  // chain.  Closing this gap is S8b (DH ratchet via per-message
  // ephemeral keys) — left as future work.  See pfs.js header.
  //
  // The chains are NOT auto-wrapped onto the transport: apps opt in
  // by passing payloads through sa.pfs.encrypt(peer, ...) before
  // sending, and sa.pfs.decrypt(peer, wire) on receive.  Auto-
  // wrapping needs the same DH ratchet to be done correctly, hence
  // S8b territory.
  const pfsEnabled = !!opts.usePerfectFwdSec;
  const pfsOpts    = (typeof opts.usePerfectFwdSec === 'object')
    ? opts.usePerfectFwdSec : {};
  const pfsChains  = new Map();   // peerPubKey → PFSChain

  async function pfsChainFor(peerPubKey) {
    if (!pfsEnabled) {
      throw new Error('sa.pfs: usePerfectFwdSec opt is off');
    }
    let c = pfsChains.get(peerPubKey);
    if (!c) {
      c = await loadPFSChain({
        identity,
        peerPubKey,
        maxSkip:  pfsOpts.maxSkip,
        vault,
        vaultKey: pfsOpts.vaultKeyPrefix
          ? `${pfsOpts.vaultKeyPrefix}${peerPubKey}`
          : null,
      });
      pfsChains.set(peerPubKey, c);
    }
    return c;
  }

  // ─── signed activity / audit log (A.6) ───────────────────────
  //
  // auditLog opt forms:
  //   true             → in-memory log, autoLog ON
  //   { vaultKey?, autoLog?, vault? }
  //                    → persistent (vault, vaultKey) + opt-in autoLog
  //
  // The autoLog flag (default true) wires fire-and-forget audit
  // entries for the security-critical actions exposed by the factory:
  // mute.add, mute.remove, caps.issue, peer.connect,
  // claim.sign.  Disable with `autoLog: false` if you want full
  // manual control via sa.audit.append.
  let auditAutoLog = false;
  if (opts.auditLog) {
    const aOpts = (typeof opts.auditLog === 'object') ? opts.auditLog : {};
    auditAutoLog = aOpts.autoLog !== false;
    auditLog = await loadAuditLog({
      identity,
      vault:    aOpts.vault    ?? vault,
      vaultKey: aOpts.vaultKey ?? null,
      // Retention at the load checkpoint: fold anything past the AUDIT window (from the shared kind table)
      // into a summary. Opt-out via `{ auditLog: { autoCompact: false } }`.
      autoCompact: aOpts.autoCompact !== false,
    });
  }

  // ─── Peer state (NKN cross-peer; stays idle until connect()) ───
  let peerTransport = null;
  const peerState = { status: 'idle', address: null, error: null };
  const personaNkn = new Map();   // a persona's pubKey → { identity, tx }: its own NKN client (addPersonaNkn)
  // Keyed by `${peerAddress}|${theAddressWeSpokeFrom}` (`helloKey`) — Decision 4. An HI announces ONE
  // of our identities: having introduced our canonical self to a peer says nothing about whether they
  // hold the per-circle key we are about to sign with, and treating it as if it did leaves them unable
  // to verify a single circle envelope. One entry per (peer, identity-we-speak-as) is the honest key.
  const helloedPeers = new Set();
  /** helloKey → the handshake currently running for that peer; later sends await it instead of starting another. */
  const hiInFlight = new Map();
  // A hello is per peer, per speaker AND per route: having introduced a circle address to a peer over one relay says
  // nothing about the other. A circle that rides two connection points sends over either; the far end on the second
  // point has never seen the address introduced there, refuses what follows (UNKNOWN_SENDER), and — before the
  // transport stopped swapping identities — only accepted it because it arrived from the main address instead.
  const routeIds = new WeakMap();
  let routeSeq = 0;
  const routeIdOf = (tx) => { if (!tx || typeof tx !== 'object') return ''; if (!routeIds.has(tx)) routeIds.set(tx, ++routeSeq); return String(routeIds.get(tx)); };
  const helloKey = (addr, sendAs = null, tx = null) => `${addr}|${sendAs ?? ''}|${routeIdOf(tx)}`;
  // Reciprocal HIs are tracked SEPARATELY from `helloedPeers`, and the difference matters.
  //
  // `helloedPeers` answers the SEND path's question: "have I announced myself to this peer, so may I
  // encrypt to them?". The receive path was reusing it to answer a different one: "have I already replied
  // to this peer?". One Set for two questions meant that once we had ever sent this peer an HI ourselves,
  // we would never answer THEIR handshake again — so a peer who lost our key (a restart, a reinstall, a new
  // per-circle address) could HI us forever and we would sit silent while they timed out into "they may be
  // offline". Found finishing the message round-trip on hardware, 2026-07-30: a walk-peer that had been up
  // for eight hours refused to answer the phone, and the phone reported the peer as offline.
  const reciprocatedPeers = new Set();

  // ─── Delivery guarantee — local sender-hold + presence-flush ───────
  // (Connectivity Phase 2, the "deliver" ladder — the offline ladder's
  // missing rung-1: hold-forward WITHOUT a companion/pod.)
  //
  // A send tagged `guarantee:'hold-forward'` (or `hold:true`) to a peer we
  // cannot reach right now is not dropped and does not hard-error — it is
  // parked in this local pending queue and re-sent the moment a PRESENCE
  // signal for that peer arrives (their inbound envelope in makeReceiveHandler,
  // or an explicit reachability/peer-joined event via `presenceSignal(addr)`).
  // Purely event-driven; there is no timer/poll here.
  //
  //   pendingHold : peerAddr → Map<holdKey, { payload, opts, ts }>
  //   holdKey     : `id:<msgId>` (a message: a repeat is deduped) · `key:<opts.holdKey>` (a slot: the
  //                 newest send supersedes the held one; it carries no order, `isSlot`) · `seq:n` (neither: every
  //                 send is its own)
  //
  // De-dup is at TWO layers: the sender collapses a repeat `msgId` here (so a
  // retry while offline doesn't double-queue), and the RECEIVER drops a repeat
  // of a message it already took, per (sender, `msgId`), in its durable inbound
  // record (`handToApp` + seenInbound.js) — before any handler, across restarts,
  // for every kind that carries an id. Flush snapshots-and-clears a peer's queue
  // atomically so two presence signals can't double-deliver.
  //
  // Later (kept for a following phase, NOT built here): the QueueStore that
  // unifies this local-pending queue with the relay + companion + pod hold
  // queues behind one port.
  //
  // ── The BOUNDS (2026-07-30) ────────────────────────────────────────────────
  // Until now this queue had no TTL, no size cap and no eviction. Entries drain only on a presence
  // signal from that identity — which, by definition, never arrives for a peer that no longer exists.
  // Found on hardware: five dead peers of abandoned test circles, three queued messages each, every one
  // of them paid for again on every later send to that address. It is in-memory, so a restart clears it;
  // that is not a bound, it is a coincidence.
  //
  // Three bounds, each answering a different way the queue grows:
  //   • TTL          — a message nobody could take for a day is not going to be taken by this queue;
  //                    catch-up (roster-driven, `sinceTs`) is the path that still repairs it.
  //   • size caps    — per peer and across peers, dropping the OLDEST first: the newest message is the
  //                    one the user is most likely still waiting on.
  //   • failure count — stop paying for a peer that keeps failing. This is the expensive one: relay/NKN
  //                    `canReach` is address-agnostic, so an address that no longer answers passes the
  //                    route check and then costs a full handshake-retry budget (~8 s) per send.
  //
  // Nothing here is a timer: the sweep runs on enqueue/flush, keeping the "purely event-driven" property
  // above intact. Every drop is REPORTED (`onHoldDropped` + a warn) — a message the user was told was
  // sent must never vanish quietly.
  const pendingHold = new Map();
  let   holdSeq     = 0;
  // THE HOLD KEEPS THE ORDER THE SENDS WERE ASKED IN (`inCallOrder`). Each held entry carries the number of its send
  // (`order`): taken when the send is asked (`sendToPeer`), kept when a flush holds it again, so an entry goes back to
  // its own place and never behind what was asked after it. What a previous run still held was asked before anything
  // of this run: it is numbered below zero, in the order it was stored.
  let   sendOrder = 0;
  let   restoredOrder = -Number.MAX_SAFE_INTEGER;
  /** Has the previous run's outbox been read (`restoreHolds`)? */
  let   outboxRead = false;
  /** What a send or a flush waits for before it looks at the hold: that reading, for at most `outboxRestoreWaitMs` from
   *  the start of the agent (`heldStayAhead`). Null once the outbox was read or the wait is over. */
  let   outboxWait = null;
  let   outboxWaitTimer = null;
  /** End that wait now (the bound was reached, or the agent stops): whoever waits goes on without the stored outbox. */
  let   endOutboxWait = () => {};
  /** Addresses that gave a sign of life in THIS run before the stored outbox was read. A "written off" the previous run
   *  stored is older than that sign, so `restoreHolds` does not bring it back. Emptied once the outbox is read; bounded
   *  as `seenAlive` is until then. */
  const aliveBeforeOutboxRead = new Set();
  /** Put a peer's queue back in the order its sends were asked in (a no-op when it already is: the usual case). */
  function inCallOrder(q) {
    let last = -Infinity;
    let sorted = true;
    for (const e of q.values()) { if (e.order < last) { sorted = false; break; } last = e.order; }
    if (sorted) return;
    const all = [...q].sort((a, b) => a[1].order - b[1].order);
    q.clear();
    for (const [k, e] of all) q.set(k, e);
  }
  // ── DURABILITY (2026-08-18, Frits) ─────────────────────────────────────────────────────────────
  // The queue above is process memory, so until now a restart silently dropped every message the
  // app had already told the user was on its way — the one failure mode a hold queue exists to
  // prevent. With a `holdStore` (any `{read,write}` DataSource) the queue is written after every
  // mutation and restored at boot, so "held" survives the thing most likely to happen to a phone.
  // Without one the behaviour is exactly as before: memory-only, for tests and callers that do not
  // want a disk. Deliberately NOT a timer — persistence rides the existing event-driven mutations.
  const holdStore   = (opts.holdStore && typeof opts.holdStore.write === 'function') ? opts.holdStore : null;
  const holdStoreUri = typeof opts.holdStoreUri === 'string' ? opts.holdStoreUri : 'mem://secure-agent/outbox.json';
  let   holdPersist = Promise.resolve();
  let   outboxRestored = Promise.resolve(0);
  /** Why the stored outbox could not be read, or null. While set, nothing is saved over it: the holds of this run live
   *  in memory only, and the shell's notice says so (`opts.onStoreNotReadable`, kind `messages`). */
  let   outboxRefused = null;

  /** Serialise the queue. `opts` is JSON round-tripped, so anything unserialisable (a callback) is
   *  dropped rather than throwing — a resend must not depend on a closure the restart cannot restore.
   *
   *  ONE WRITE PER BURST (ledger L619): the queue is serialised when its write RUNS, not when it is asked for, and a
   *  write that is still waiting serves every call made meanwhile. Before, each hold serialised the whole outbox (on a
   *  seeded phone ~200 kB, hundreds of holds in a start's first seconds) and queued a write of it. The promise is the
   *  same: once the returned promise (or `outboxFlushed()`) resolves, the durable copy holds this call's change. */
  let holdPersistWaiting = false;
  function persistHolds() {
    if (!holdStore) return holdPersist;
    if (holdPersistWaiting) return holdPersist;   // the waiting write reads the queue when it runs: this change included
    holdPersistWaiting = true;
    holdPersist = holdPersist.then(async () => {
      await outboxRestored;                       // the stored copy is read (and judged) before anything is written over it
      holdPersistWaiting = false;                 // from here on a change needs a write of its own
      if (outboxRefused) return;                  // a stored outbox this build could not read: never written over
      const snapshot = serialiseHolds();
      if (snapshot == null) return;               // a queue we cannot serialise stays in memory
      try { await holdStore.write(holdStoreUri, snapshot); }
      catch (err) { if (typeof console !== 'undefined') console.warn('[secure-agent] outbox persist failed', err?.message ?? err); }
    });
    return holdPersist;
  }
  function serialiseHolds() {
    try {
      return JSON.stringify({
        v: 1,
        peers: [...pendingHold].map(([addr, q]) => [addr, [...q].map(([k, e]) => [k, {
          payload: e.payload, opts: e.opts ?? null, ts: e.ts ?? Date.now(),
        }])]),
        // The dead-address verdict rides along: an address written off after N failures stays written off
        // across a restart (for `holdDeadTtlMs`), so every launch does not re-pay a full HI budget per dead
        // roster address (seen on the phone: three dead addresses × a 15 s wait, every boot).
        dead: [...deliveryFailures].map(([addr, f]) => [addr, { n: f.n, at: f.at }]),
        alive: [...seenAlive],
      });
    } catch { return null; }
  }

  /** Load the queue written by a previous run. Entries past the TTL are dropped on the way in and
   *  REPORTED, exactly as the live sweep does — a restart must not resurrect what had already expired. */
  async function restoreHolds() {
    if (!holdStore || typeof holdStore.read !== 'function') return 0;
    const refuse = (reason, detail = '') => {
      outboxRefused = reason;
      if (typeof console !== 'undefined') console.warn(`[secure-agent] the stored outbox is not readable by this build (${reason}) — kept as it is, not saved over`, detail);
      try { opts.onStoreNotReadable?.({ name: holdStoreUri, kind: 'messages', reason }); } catch { /* a report never breaks the outbox */ }
      return 0;
    };
    let raw;
    try { raw = await holdStore.read(holdStoreUri); }
    catch (err) { return refuse('read-failed', err?.message ?? err); }
    const { doc: parsed, notReadable } = readVersionedDoc(raw, { v: 1, valid: (d) => Array.isArray(d.peers) });
    if (notReadable) return refuse(notReadable);
    if (!parsed) return 0;
    let restored = 0;
    const now = Date.now();
    if (Array.isArray(parsed.alive)) for (const addr of parsed.alive) if (typeof addr === 'string') markSeenAlive(addr);
    if (Array.isArray(parsed.dead)) {
      for (const [addr, f] of parsed.dead) {
        if (typeof addr !== 'string' || !f || typeof f.n !== 'number') continue;
        if (holdDeadTtlMs > 0 && now - (f.at ?? 0) >= holdDeadTtlMs) continue;   // old verdicts expire
        if (aliveBeforeOutboxRead.has(addr)) continue;   // it answered in this run, before this (late) read: the verdict is older
        if (!deliveryFailures.has(addr)) deliveryFailures.set(addr, { n: f.n, at: f.at ?? now });
      }
    }
    for (const [addr, entries] of parsed.peers) {
      if (typeof addr !== 'string' || !Array.isArray(entries)) continue;
      const q = pendingHold.get(addr) ?? new Map();
      for (const [key, e] of entries) {
        if (!e || typeof key !== 'string') continue;
        if (holdTtlMs > 0 && now - (e.ts ?? now) >= holdTtlMs) { dropHeld(addr, e, 'expired'); continue; }
        if (q.has(key)) continue;            // a live enqueue during boot wins over the stored copy
        q.set(key, { payload: e.payload, opts: e.opts ?? {}, ts: e.ts ?? now, order: restoredOrder++ });
        restored += 1;
      }
      if (q.size) { inCallOrder(q); pendingHold.set(addr, q); }
    }
    if (restored && typeof console !== 'undefined') {
      console.info(`[secure-agent] outbox restored ${restored} held message(s) across ${pendingHold.size} peer(s)`);
    }
    return restored;
  }
  /** How long a held message may wait for its peer. `0`/negative disables the TTL. */
  const holdTtlMs = Number.isFinite(opts.holdTtlMs) ? opts.holdTtlMs : HOLD_TTL_MS;
  /** Most messages held for ONE peer; the oldest is dropped past this. */
  const holdMaxPerPeer = Number.isFinite(opts.holdMaxPerPeer) ? opts.holdMaxPerPeer : HOLD_MAX_PER_PEER;
  /** Most PEERS we hold anything for; the least-recently-queued peer's queue goes first. */
  const holdMaxPeers = Number.isFinite(opts.holdMaxPeers) ? opts.holdMaxPeers : HOLD_MAX_PEERS;
  /** Consecutive failed delivery attempts to one address before we stop attempting (0 = never stop). */
  const holdMaxDeliveryFailures = Number.isFinite(opts.holdMaxDeliveryFailures)
    ? opts.holdMaxDeliveryFailures : HOLD_MAX_DELIVERY_FAILURES;
  /** A wait's bound as the agent uses it: the ms, or 0 for "no bound" (0, a negative number, `Infinity`). A bound past
   *  what a timer can count is kept at that (a timer asked for more fires at once). */
  const waitBound = (given, ms) => (given === Infinity || !(ms > 0) ? 0 : Math.min(ms, LONGEST_TIMER_MS));
  /** The longest a send or a flush waits for the previous run's outbox to be read (0: no bound). */
  const outboxRestoreWaitGiven = Number.isFinite(opts.outboxRestoreWaitMs) ? opts.outboxRestoreWaitMs : OUTBOX_RESTORE_WAIT_MS;
  const outboxRestoreWaitMs = waitBound(opts.outboxRestoreWaitMs, outboxRestoreWaitGiven);
  /** The longest a flush waits for one held message to be sent (0: no bound). */
  const flushPutWaitGiven = Number.isFinite(opts.flushPutWaitMs) ? opts.flushPutWaitMs : FLUSH_PUT_WAIT_MS;
  const flushPutWaitMs = waitBound(opts.flushPutWaitMs, flushPutWaitGiven);
  /** How long one of our own addresses counts as YOUNG after it is first registered: a receiver may not have folded its
   *  introduction yet, and refuses it silently — so a send held from it is re-flushed on a back-off (below). */
  const youngAddressWindowMs = Number.isFinite(opts.youngAddressWindowMs) ? opts.youngAddressWindowMs : YOUNG_ADDRESS_WINDOW_MS;
  /** The back-off for a hold sent from a young address: one re-flush per step, then only presence flushes it. */
  const youngAddressRetryMs = Array.isArray(opts.youngAddressRetryMs) ? opts.youngAddressRetryMs : YOUNG_ADDRESS_RETRY_MS;
  const selfAddressBornAt = new Map();   // self address → when it was first registered here
  const youngReflush = new Map();        // peer address → { step, timer } while its back-off runs
  const isYoungSelfAddress = (a) => typeof a === 'string' && selfAddressBornAt.has(a) && Date.now() - selfAddressBornAt.get(a) < youngAddressWindowMs;
  /** One back-off step for a peer's hold: re-flush it without counting a failure; next step while it is still held. */
  function scheduleYoungReflush(addr) {
    const state = youngReflush.get(addr) ?? { step: 0, timer: null };
    if (state.timer || state.flushing || state.step >= youngAddressRetryMs.length) return;
    youngReflush.set(addr, state);
    state.timer = setTimeout(async () => {
      state.timer = null;
      state.step += 1;
      state.flushing = true;
      try { await flushPending(addr, { countFailures: false }); } catch { /* re-held inside */ } finally { state.flushing = false; }
      if (!(pendingHold.get(addr)?.size)) { youngReflush.delete(addr); return; }
      if (state.step < youngAddressRetryMs.length) scheduleYoungReflush(addr);
    }, youngAddressRetryMs[state.step]);
    state.timer.unref?.();
  }
  /** How long a persisted dead-address verdict holds across restarts (0 = not restored). A presence signal clears it at once. */
  const holdDeadTtlMs = Number.isFinite(opts.holdDeadTtlMs) ? opts.holdDeadTtlMs : 6 * 60 * 60 * 1000;
  /**
   * Told about every held message we give up on: `{addr, msgId, reason, ageMs}`.
   *
   * `reason` is one of `expired` · `queue-full` · `peer-evicted` · `peer-unreachable`. The HOST turns this into
   * something a person sees (the δ.2 delivery-state map keys on the same `msgId`); the agent's own duty
   * is to never drop one silently.
   */
  const onHoldDropped = typeof opts.onHoldDropped === 'function' ? opts.onHoldDropped : null;
  /** An address this agent had GIVEN UP on (`holdMaxDeliveryFailures`) showed life and is tried again. What was refused
   *  `peer-unreachable` meanwhile was never held: the caller that refused it sends it again from here. */
  const onAddressReinstated = typeof opts.onAddressReinstated === 'function' ? opts.onAddressReinstated : null;
  /** A message that was already HELD for an address is dropped because this agent gives up on that address: `{ addr, payload }`.
   *  The twin of a send refused `peer-unreachable` after it: that one's caller reads its own answer, this one's was told
   *  "held" long ago. With the payload, so its sender can send it once more at `onAddressReinstated`. */
  const onHeldRefused = typeof opts.onHeldRefused === 'function' ? opts.onHeldRefused : null;
  /** A HELD message went out after all (a flush sent it) — the twin of `onHoldDropped`: what lets a "waiting" bubble move on.
   *  `{ addr, msgId }`; never fired for a send that went out the first time (that one was never held). */
  const onHeldSent = typeof opts.onHeldSent === 'function' ? opts.onHeldSent : null;
  /**
   * The RELAY gave up on a message we had already handed it — the far-end twin of `onHoldDropped`.
   *
   * Two different give-ups, deliberately reported by two different hooks: `onHoldDropped` means it never
   * left this device, `onUndelivered` means it left, waited at the relay, and the relay's TTL or a cap
   * ended it. Both mean "this did not arrive"; only the first means "we never sent it". Collapsing them
   * would lose the distinction the retry path needs.
   */
  const onUndelivered = typeof opts.onUndelivered === 'function' ? opts.onUndelivered : null;
  // THE PRIMARY DEVICE (sync-policy §12, the DM half): is this device the one the person chose for direct messages?
  // Read at every relay socket open; `relays.setPrimaryDevice` moves it at runtime. A function so the host's choice
  // store answers live; absent → plain registrations, as before.
  let primaryDevice = typeof opts.primaryDevice === 'function' ? opts.primaryDevice : () => opts.primaryDevice === true;
  // A relay operator's tester code, per relay ADDRESS (the code is that relay's, never sent to another): read at each
  // register by the transport. A refusal of it (`NEEDS_CODE` · `BAD_CODE` · `CODE_FULL`) is handed to the host to say.
  const relayAdmissionCode = typeof opts.relayAdmissionCode === 'function' ? opts.relayAdmissionCode : () => null;
  const onRelayAdmissionRefused = typeof opts.onRelayAdmissionRefused === 'function' ? opts.onRelayAdmissionRefused : null;
  const admissionOf = (url) => () => { try { return relayAdmissionCode(url) ?? null; } catch { return null; } };
  const sayAdmission = (tx) => { if (onRelayAdmissionRefused) tx.on('admission-refused', (info) => { try { onRelayAdmissionRefused(info); } catch { /* the host's notice never breaks the socket */ } }); };
  // THE RELAY FACT CHANGED: a relay socket of this device opened or closed, or a relay was added or dropped. A host that
  // shows "connected" (`relays.list()` rows' `connected`) hears it here, at the moment, rather than on its next repaint.
  const relaysChangedListeners = new Set();
  const sayRelaysChanged = () => { for (const fn of [...relaysChangedListeners]) { try { fn(); } catch { /* a listener never breaks the socket */ } } };
  const watchRelaySocket = (tx) => { if (typeof tx?.on === 'function') { tx.on('connect', sayRelaysChanged); tx.on('disconnect', sayRelaysChanged); } };
  /** address → consecutive failed delivery attempts. Cleared by a success or a presence signal. */
  const deliveryFailures = new Map();
  /** peer address → the transport an envelope from it last arrived on (where that peer is). Overwritten per peer. */
  const heardOn = new Map();
  /**
   * A message the sweep sent on more than one relay: msgId → { relays: Set<transport>, at }. A relay's give-up for it is
   * a 'did not arrive' only when EVERY relay that took it has given up; one of several giving up says only that the
   * person was not on that relay. Cleared by a delivery receipt (`removeHeld`) and after the relay's queue TTL.
   */
  const sweptCopies = new Map();
  const sweptCopiesTtlMs = Number.isFinite(opts.sweptCopiesTtlMs) ? opts.sweptCopiesTtlMs : SWEPT_COPIES_TTL_MS;
  const sweptCopiesMax = Number.isFinite(opts.sweptCopiesMax) ? opts.sweptCopiesMax : SWEPT_COPIES_MAX;
  function noteSweptCopies(msgId, relays) {
    const now = Date.now();
    for (const [id, rec] of sweptCopies) { if (now - rec.at < sweptCopiesTtlMs) break; sweptCopies.delete(id); }
    sweptCopies.delete(msgId);
    sweptCopies.set(msgId, { relays, at: now });
    while (sweptCopiesMax > 0 && sweptCopies.size > sweptCopiesMax) sweptCopies.delete(sweptCopies.keys().next().value);
  }
  /** One relay gave up on a message we sent (`onUndelivered` from its socket): reported unless another relay still holds it. */
  function relayGaveUp(tx, info) {
    const id = info?.msgId ?? null;
    const rec = id != null ? sweptCopies.get(id) : null;
    if (rec && tx) {
      rec.relays.delete(tx);
      if (rec.relays.size > 0) {
        if (typeof console !== 'undefined') console.info(`[secure-agent] one relay gave up on ${String(id).slice(0, 12)}… (${info?.reason ?? 'unknown'}); ${rec.relays.size} other relay(s) still hold it — not reported`);
        return;
      }
      sweptCopies.delete(id);
    }
    try { onUndelivered?.(info); } catch { /* a consumer that throws must not take the socket down */ }
  }
  const heardOnMax = Number.isFinite(opts.heardOnMax) ? opts.heardOnMax : HEARD_ON_MAX;
  function noteHeardOn(addr, tx) {
    heardOn.delete(addr);
    heardOn.set(addr, tx);
    while (heardOnMax > 0 && heardOn.size > heardOnMax) heardOn.delete(heardOn.keys().next().value);
  }
  /** Addresses that have shown a sign of life at least once (an answer, a presence signal, an inbound envelope). Only
   *  these can be judged DEAD: a failure against an address never seen alive (a newcomer's fresh per-circle address,
   *  not registered yet) says 'not yet', so it holds and is not counted. Kept across a restart with the holds. */
  const seenAlive = new Set();
  const seenAliveMax = Number.isFinite(opts.seenAliveMax) ? opts.seenAliveMax : SEEN_ALIVE_MAX;
  /** A sign of life: the address moves to the young end of `seenAlive`; past `seenAliveMax` the oldest goes. */
  function markSeenAlive(addr) {
    seenAlive.delete(addr);
    seenAlive.add(addr);
    while (seenAliveMax > 0 && seenAlive.size > seenAliveMax) seenAlive.delete(seenAlive.values().next().value);
  }
  /** address never seen alive → (the address of ours it went from → when that last wire attempt was made) (`notYetWaits`).
   *  In memory: a restart may try once. */
  const notYetAttemptAt = new Map();
  const notYetAttemptIntervalMs = Number.isFinite(opts.notYetAttemptIntervalMs) ? opts.notYetAttemptIntervalMs : NOT_YET_ATTEMPT_INTERVAL_MS;
  const flushParallelAddresses = Number.isFinite(opts.flushParallelAddresses) ? opts.flushParallelAddresses : FLUSH_PARALLEL_ADDRESSES;
  /** what is being flushed right now (`flushAs`): peer address → (its lane, `laneKey`: the address of ours spoken as, and
   *  slot or message → that flush's promise). */
  const flushingNow = new Map();

  // G12 — identity pubKey → the alias addresses bound to it (`registerPeerAddress`). The hold queue is
  // keyed by the address you SENT to, but presence arrives on the address the peer SPEAKS from: a peer
  // reconnecting announces itself as its canonical pubKey, so messages held for their per-circle address
  // would never be flushed without this reverse view. Same address-vs-identity confusion the binding
  // itself exists to fix, one layer up.
  const peerAliases = new Map();

  // The same fact from the other side: alias address → the peer's CANONICAL identity pubKey.
  //
  // Kept explicitly since Decision 4 (2026-07-31). It used to be readable from the SecurityLayer —
  // `getPeerKey(circleAddress)` returned the person's canonical key — but a per-circle address is now
  // bound to that circle's SIGNING key, which is deliberately unrelated to the person. Asking the
  // crypto layer "who is this" would therefore return a different answer per circle, which is exactly
  // the unlinkability we want on the wire and exactly the wrong answer for "flush what I held for
  // them". So the identity link lives here, on the device, where it is nobody else's to see.
  const peerIdentityOf = new Map();
  // …and the subset of those links the person PROVED (the circle-link signature, checked before the roster row was
  // written): `registerPeerAddress(…, { proven: true })`. Sealing uses every link; a decision that trusts "this address
  // is my contact's other device" (the person key's allowlist) reads only these, with no fallback.
  const provenIdentityOf = new Map();

  /** Does this send opt in to the hold-forward delivery guarantee? */
  function wantsHold(sendOpts) {
    // a send that may only speak as a room key is never held: a room message does not outlive the visit
    if (sendOpts?.requireSendAs === true) return false;
    return sendOpts?.hold === true || sendOpts?.guarantee === 'hold-forward';
  }

  /** The de-dup key for a payload: its message id when it carries one, else a
   *  per-send sequence (an id-less payload is never treated as a duplicate). */
  function holdKeyFor(payload, sendOpts = null) {
    // A caller-declared key names a SLOT, not a message: the newest send under it supersedes what was
    // held. Boot-time catch-up requests are the case — one per lane per circle per boot, each making the
    // previous one pointless, and without this a peer back after a week met fifty of them at once.
    const slot = sendOpts?.holdKey;
    if (typeof slot === 'string' && slot) return `key:${slot}`;
    const id = payload?.msgId ?? payload?.id ?? payload?._id;
    return (id != null) ? `id:${id}` : `seq:${++holdSeq}`;
  }

  /**
   * Report a held message we are giving up on. Never silent: the caller was told "held", and a queue
   * that quietly forgets is indistinguishable from one that delivered.
   */
  function dropHeld(addr, entry, reason) {
    const msgId = entry?.payload?.msgId ?? entry?.payload?.id ?? entry?.payload?._id ?? null;
    if (typeof console !== 'undefined') {
      console.warn(`[secure-agent] dropping held message for ${String(addr).slice(0, 16)}… (${reason}`
        + `${msgId ? `, msgId ${msgId}` : ''})`);
    }
    try { onHoldDropped?.({ addr, msgId, reason, ageMs: entry?.ts ? Date.now() - entry.ts : null }); }
    catch { /* a report hook must never break a send */ }
  }

  /** Drop everything that outlived the TTL, across every peer. Cheap at these sizes; no timer. */
  function sweepExpiredHolds(now = Date.now()) {
    if (!(holdTtlMs > 0)) return 0;
    let dropped = 0;
    for (const [addr, q] of pendingHold) {
      for (const [key, entry] of q) {
        if (entry.flying || now - (entry.ts ?? now) < holdTtlMs) continue;   // one on the wire is judged when it is back
        q.delete(key);
        dropHeld(addr, entry, 'expired');
        dropped += 1;
      }
      if (q.size === 0) pendingHold.delete(addr);
    }
    return dropped;
  }

  /**
   * Park a message for an unreachable peer. Collapses a repeat msgId so a
   * caller that retries while the peer is offline holds it only once. Returns
   * a structured `{ held:true, ... }` result (never throws) so the send path
   * can surface "held" to the app instead of an error.
   *
   * Bounded (see the note on `pendingHold`): expired entries are swept first, then the per-peer and
   * across-peers caps are enforced by dropping the OLDEST — reported, never silently.
   */
  /** Two JSON-shaped values equal as stored (the outbox round-trips them through JSON); unserialisable: never equal. */
  function sameJson(a, b) {
    try { return JSON.stringify(a ?? null) === JSON.stringify(b ?? null); } catch { return false; }
  }
  function enqueueHold(addr, payload, sendOpts, reason = 'unreachable', order = null) {
    const msgId = payload?.msgId ?? payload?.id ?? payload?._id ?? null;
    sweepExpiredHolds();
    let q = pendingHold.get(addr);
    if (!q) { q = new Map(); pendingHold.set(addr, q); }
    const key = holdKeyFor(payload, sendOpts);
    // a held entry keeps the send's terms, not its caller's callback (the send that asked for it has already answered)
    const { onRouteTaken: _cb, ...heldOpts } = sendOpts ?? {};   // eslint-disable-line no-unused-vars
    if (q.has(key)) {
      if (!key.startsWith('key:')) {
        return { held: true, delivered: false, deduped: true, msgId, pending: q.size, reason };
      }
      // A SLOT THAT CHANGES NOTHING WRITES NOTHING (the start-writes count on the phone): every start sends the boot
      // catch-up requests again, and for a member who is not there each one is held under its slot. The same payload
      // under the same terms is the same hold: kept as it is (its age too), the outbox not written again.
      const held = q.get(key);
      if (sameJson(held?.payload, payload) && sameJson(held?.opts ?? null, heldOpts)) {
        return { held: true, delivered: false, deduped: true, msgId, pending: q.size, reason };
      }
      q.delete(key);   // a slot: the newest supersedes (re-set below keeps it at the young end)
    }
    q.set(key, { payload, opts: heldOpts, ts: Date.now(), order: order ?? ++sendOrder });
    inCallOrder(q);   // at its own place: a send whose attempt failed late, or one held again, is not behind what was asked after it
    // Per-peer cap — a Map iterates in insertion order, so the first key IS the oldest.
    while (holdMaxPerPeer > 0 && q.size > holdMaxPerPeer) {
      const [oldestKey, oldest] = [...q].find(([, e]) => !e.flying) ?? q.entries().next().value;   // not the one on the wire
      q.delete(oldestKey);
      dropHeld(addr, oldest, 'queue-full');
    }
    // Across-peers cap — evict whole queues, least-recently-queued first (same insertion order, and
    // re-inserting on each enqueue below keeps `addr` at the young end).
    pendingHold.delete(addr);
    pendingHold.set(addr, q);
    while (holdMaxPeers > 0 && pendingHold.size > holdMaxPeers) {
      // not one that is being flushed right now, while another can go: its head is on the wire
      const [oldestAddr, oldestQueue] = [...pendingHold].find(([a]) => !flushingNow.has(a)) ?? pendingHold.entries().next().value;
      pendingHold.delete(oldestAddr);
      for (const entry of oldestQueue.values()) dropHeld(oldestAddr, entry, 'peer-evicted');
    }
    if (typeof console !== 'undefined') {
      console.info(`[secure-agent] peer ${String(addr).slice(0, 16)}… unreachable — holding message (${q.size} queued)`);
    }
    persistHolds();     // durable: a restart must not lose what the caller was told is held
    // Sent AS one of our addresses that is still young: the receiver may simply not have folded its introduction yet,
    // and refuses it silently (indistinguishable from offline). That fold is usually seconds away and no presence
    // signal will announce it — so this hold also re-flushes on the short back-off, then waits for presence as any hold.
    if (isYoungSelfAddress(sendOpts?.sendAs)) scheduleYoungReflush(addr);
    return { held: true, delivered: false, deduped: false, msgId, pending: q.size, reason };
  }

  /**
   * Did a send fail because the ADDRESS did not answer (unreachable, the handshake timed out), or because of the ENTRY
   * itself: a persona of ours with no socket of its own yet, a scope that allows no route to a peer reachable otherwise,
   * an address of ours that has no identity here yet, a refusal? Only the first is evidence about the address (it counts
   * towards writing it off, and the entries held
   * behind it share its fate); the second is ours or the entry's to fix. The one test for that question.
   */
  function failureOfTheAddress(err) {
    return !isApplicationError(err) && !err?.personaNoConnection && !err?.scopedOut && !err?.sendAsUnregistered;
  }
  /** Does a send name an address of ours to speak as that has no identity here (yet)? */
  function speaksAsUnregistered(sendOpts) {
    const as = typeof sendOpts?.sendAs === 'string' && sendOpts.sendAs ? sendOpts.sendAs : null;
    return !!as && as !== identity.pubKey && !(typeof agent.security?.selfIdentityFor === 'function' && agent.security.selfIdentityFor(as));
  }

  /**
   * Record a failed delivery attempt to an address, and say whether we should stop attempting.
   *
   * "Stop attempting" is the point: an address that no longer answers still passes `canReach` on the
   * address-agnostic transports (relay, NKN), so every send to it buys the full handshake-retry budget
   * before failing. After `holdMaxDeliveryFailures` in a row we take the peer at its word until they
   * prove otherwise — any presence signal or successful send clears the count (`clearDeliveryFailures`).
   */
  function recordDeliveryFailure(addr) {
    if (!seenAlive.has(addr)) {
      // Not yet seen alive: no evidence it is dead. Hold, do not count (a newcomer's address before it answers).
      if (typeof console !== 'undefined') console.info(`[secure-agent] delivery failure for ${String(addr).slice(0, 16)}… not counted: never seen alive yet`);
      return false;
    }
    const n = (deliveryFailures.get(addr)?.n ?? 0) + 1;
    deliveryFailures.set(addr, { n, at: Date.now() });
    const writtenOff = holdMaxDeliveryFailures > 0 && n >= holdMaxDeliveryFailures;
    if (typeof console !== 'undefined') {
      console.info(`[secure-agent] delivery failure ${n}/${holdMaxDeliveryFailures} for ${String(addr).slice(0, 16)}…${writtenOff ? ' — written off until presence' : ''}`);
    }
    if (writtenOff) persistHolds();          // the verdict is worth keeping across a restart
    return writtenOff;
  }

  /**
   * Should a send to `addr` join its hold WITHOUT a wire attempt? Only for an address never seen alive whose last attempt
   * is younger than `notYetAttemptIntervalMs`: at most one attempt per interval (a fresh install or a restore holds a
   * whole roster of not-yet addresses; one handshake wait per send to each would undo the cold start). Marks the attempt.
   * Counted per address WE SEND FROM (`sendAs`): a member's door refuses an address of ours it does not know, silently, so
   * an attempt from one says nothing of another. Counted per peer alone, a restored device that looks for the address its
   * members admit sent its first ask from a retired one, and none from the right one.
   */
  function notYetWaits(addr, sendAs = null) {
    if (seenAlive.has(addr) || !(notYetAttemptIntervalMs > 0)) return false;
    const now = Date.now();
    const last = notYetAttemptAt.get(addr)?.get(sendAs ?? null);
    if (last != null && now - last < notYetAttemptIntervalMs) return true;
    markNotYetAttempt(addr, sendAs);
    return false;
  }
  function markNotYetAttempt(addr, sendAs = null) {
    let from = notYetAttemptAt.get(addr);
    if (!from) { from = new Map(); notYetAttemptAt.set(addr, from); }
    from.set(sendAs ?? null, Date.now());
  }

  /** This address answered (or announced itself) — it is not a dead address after all. */
  function clearDeliveryFailures(addr) {
    const firstSign = !seenAlive.has(addr);
    const wasGivenUp = isProbeSuppressed(addr);
    markSeenAlive(addr);
    if (!outboxRead) {
      aliveBeforeOutboxRead.add(addr);
      while (seenAliveMax > 0 && aliveBeforeOutboxRead.size > seenAliveMax) aliveBeforeOutboxRead.delete(aliveBeforeOutboxRead.values().next().value);
    }
    notYetAttemptAt.delete(addr);
    // a flush of this address that is on the wire as another address of ours: silence it meets now is no failure of the
    // address (`flushAsNow`, `noEvidence`)
    for (const under of flushingNow.get(addr)?.values() ?? []) under.alive = true;
    if (deliveryFailures.delete(addr) || firstSign) persistHolds();
    // a copy refused while it was given up on is gone from this layer: its sender sends it once more now
    if (wasGivenUp && onAddressReinstated) { try { onAddressReinstated(addr); } catch { /* the sender's retell never breaks receive */ } }
  }

  /** Have we given up on attempting delivery to this address until it shows a sign of life? */
  function isProbeSuppressed(addr) {
    return holdMaxDeliveryFailures > 0 && (deliveryFailures.get(addr)?.n ?? 0) >= holdMaxDeliveryFailures;
  }

  /**
   * PRESENCE-FLUSH — a presence signal for `addr` says the peer is reachable
   * now, so re-send everything we were holding for them. Snapshot-and-clear
   * first so a concurrent presence signal doesn't double-send; a still-failing
   * transport-class send re-holds (a later presence retries), while an
   * application refusal (e.g. muted) drops the held message (a resend can't fix
   * it). Best-effort, fire-and-forget from the receive path.
   */
  /**
   * Flush every queue belonging to the peer that just became reachable — the address presence arrived
   * on, PLUS every alias bound to the same identity. Presence is an identity fact; the hold queue is
   * per-address, so without the fan-out a per-circle send stays held forever behind a peer who is
   * demonstrably back.
   */
  /** Every address that reaches the SAME peer as `addr` — itself plus its bound aliases. */
  function addressesOfIdentity(addr) {
    const out = new Set([addr]);
    try {
      const pubKey = peerIdentityOf.get(addr) ?? agent.security?.getPeerKey?.(addr) ?? null;
      // The CANONICAL address belongs to the set too. `peerAliases` deliberately holds only the
      // per-circle aliases (registerPeerAddress skips `address === pubKey`), so resolving an ALIAS
      // used to return {alias, …other aliases} and silently omit the one address most sends target.
      // The cost was one-directional and real: presence arriving from a per-circle address — which is
      // where circle members' presence always arrives from — reinstated every alias but left the
      // canonical written off, and never flushed holds queued under it. A peer could talk to you all
      // day and stay "unreachable". (Found on a device walk: /send-file kept answering peer-unreachable
      // while the phone's circle chat was landing.) Same alias-shaped hole the mute fan had.
      if (pubKey) out.add(pubKey);
      for (const alias of (pubKey ? peerAliases.get(pubKey) ?? [] : [])) out.add(alias);
    } catch { /* the direct address is still correct */ }
    return out;
  }

  /** Are we holding anything for this PEER (under any of their addresses)? */
  function hasHoldForIdentity(addr) {
    for (const a2 of addressesOfIdentity(addr)) if (pendingHold.has(a2)) return true;
    return false;
  }

  /**
   * POSITIVE removal — the message REACHED this peer by another path (their app-level receipt says so),
   * so every copy still held for them is obsolete: keep re-sending it and the recipient pays for a
   * duplicate on every presence flush. Sweeps the peer's WHOLE identity (the address the receipt came
   * back on is whichever route their device happens to be using — the held copy may sit under another
   * of their aliases). Deliberately per-PEER, never global: in a circle, one member's receipt says
   * nothing about the copy still owed to a different, still-offline member.
   *
   * Not a drop — nothing is reported through `onHoldDropped`, because nothing was lost.
   *
   * @param {object} a
   * @param {string} a.addr   any address of the peer whose receipt arrived
   * @param {string} a.msgId  the confirmed message
   * @returns {number} how many held entries were removed
   */
  function removeHeld({ addr, msgId } = {}) {
    if (typeof addr !== 'string' || !addr || typeof msgId !== 'string' || !msgId) return 0;
    sweptCopies.delete(msgId);   // it arrived: no relay's give-up for it is a 'did not arrive'
    let removed = 0;
    for (const a2 of addressesOfIdentity(addr)) {
      const q = pendingHold.get(a2);
      if (!q) continue;
      for (const [key, entry] of q) {
        const heldId = entry?.payload?.msgId ?? entry?.payload?.id ?? entry?.payload?._id ?? null;
        if (heldId === msgId) { q.delete(key); removed += 1; }
      }
      if (q.size === 0) pendingHold.delete(a2);
    }
    if (removed) persistHolds();
    return removed;
  }

  async function flushPresence(addr) {
    let flushed = 0;
    // Presence is PROOF of life, so it also clears the give-up counter for every address of this peer —
    // otherwise a peer who went away for an hour and came back would stay written off.
    for (const t of addressesOfIdentity(addr)) {
      clearDeliveryFailures(t);
      flushed += (await flushPending(t)).flushed;
    }
    return { flushed };
  }

  /**
   * The CALLER's terms changed under the held messages — the address-fallback setting flipped, so a hold
   * the circle's own scope caused (`no-eligible-route`) is now sendable. No peer event will ever flush
   * that hold: the peer did not change, we did. Re-stamp every held entry's send options through
   * `rescope` (the hold snapshots the scope it was sent under) and re-send them all.
   */
  async function flushHeld(rescope = null) {
    const addrs = [];
    for (const [addr, q] of [...pendingHold]) {
      if (typeof rescope === 'function') {
        for (const entry of q.values()) {
          try { entry.opts = rescope(entry.opts) ?? entry.opts; } catch { /* keep the terms it was held under */ }
        }
      }
      addrs.push(addr);
    }
    return flushAddresses(addrs, (addr) => flushPending(addr));
  }

  /**
   * Flush several addresses SIDE BY SIDE, at most `flushParallelAddresses` at once; each address's own messages go one
   * after another inside `flushPending`, per address of ours they are spoken as. One address timing out holds only its
   * own slot.
   */
  async function flushAddresses(addrs, flushOne) {
    let flushed = 0;
    let next = 0;
    const width = Math.max(1, Math.min(flushParallelAddresses, addrs.length));
    const lane = async () => {
      while (next < addrs.length) {
        const addr = addrs[next++];
        try { flushed += (await flushOne(addr))?.flushed ?? 0; } catch { /* re-held inside */ }
      }
    };
    await Promise.all(Array.from({ length: width }, lane));
    return { flushed };
  }

  /** THIS device is connected again: a failure while it had no connection says nothing about a peer, so every not-yet
   *  address gets its one attempt again (`notYetWaits`), and what was held goes out (side by side, `flushHeld`). */
  async function connectivityRestored() {
    notYetAttemptAt.clear();
    return flushHeld();
  }
  /**
   * Re-send a held message once, best-effort. A message sent AS a persona goes out on that persona's own
   * sockets only — never through the general router, whose sockets would show the relay the two are one device — and a
   * persona send that does not go out throws, so the caller re-holds it.
   */
  async function resendHeld(addr, payload, opts) {
    const once = { ...opts, hold: false, guarantee: 'best-effort' };
    // held because its address of ours had no identity yet, and it still has none: it stays held (the entry's own terms)
    if (speaksAsUnregistered(opts)) {
      throw Object.assign(new Error('secure-agent: the address of ours a held message speaks as has no identity here yet'), { sendAsUnregistered: true });
    }
    const owner = (typeof opts?.personaOwner === 'string' && opts.personaOwner)
      || (typeof opts?.sendAs === 'string' && selfOwners.get(opts.sendAs)) || null;
    if (!owner) return notDeliveredThrows(await _sendWithFailover(addr, payload, once));
    const r = await sendAsPersona(addr, payload, once, owner);
    if (r?.delivered === false) {
      const err = new Error(`secure-agent: a persona's held message did not go out (${r.reason})`);
      err.personaNoConnection = r.reason === 'persona-no-connection';
      throw err;
    }
    return r;
  }
  /**
   * A route that ANSWERED `{delivered: false}` (the relay sweep's last answer when none acked) did not deliver: for a send
   * that holds, that is a failure of the address, thrown, so it is held and never counted as sent or as a sign of life.
   */
  function notDeliveredThrows(r) {
    if (r?.delivered !== false) return r;
    const err = new Error(`secure-agent: not delivered (${r?.reason ?? 'no ack'})`);
    err.notDelivered = true;
    throw err;
  }
  /** A persona's connection came up, or took a circle address: re-send what is held AS that persona (nothing counted —
   *  it is our connection that changed, not the peer's silence). */
  async function flushHeldOf(owner) {
    const addrs = [...pendingHold].filter(([, q]) => [...q.values()].some((e) => e?.opts?.personaOwner === owner)).map(([addr]) => addr);
    return flushAddresses(addrs, (addr) => flushPending(addr, { countFailures: false }));
  }
  /** The address of ours a send or a held entry speaks as (null: the default identity). */
  const spokenAs = (o) => (typeof o?.sendAs === 'string' && o.sendAs) || null;
  /** Is this send or held entry a SLOT (`holdKeyFor`: a `holdKey`, a request the next one under the same key replaces,
   *  such as a catch-up request at start)? A SLOT CARRIES NO ORDER (docs/decisions.md, the 2027-01-01 hold-order entry,
   *  added 2027-01-02): it keeps no send waiting, waits for none, and is flushed beside the messages, in a lane of its own.
   *  Why: held catch-up requests went ahead of a person's own message at start, while their order means nothing. */
  const isSlot = (o) => typeof o?.holdKey === 'string' && o.holdKey !== '';
  /** The lane a held entry is flushed in, one after another: the address of ours it speaks as, and slot or message. */
  const laneKey = (as, slot) => `${slot ? 'slot' : 'message'}|${as ?? ''}`;
  const laneOf = (o) => laneKey(spokenAs(o), isSlot(o));
  /** Is a MESSAGE held for `addr` that speaks as the same address of ours as `opts`? Order binds per address we speak AS:
   *  a member's door refuses an address of ours it does not know, in silence, so a held message from one address says
   *  nothing of a send from another, and must not keep it waiting (youngAddressRetry.test.js). A held slot keeps nothing
   *  waiting (`isSlot`). */
  function heldAsSame(addr, opts) {
    const lane = laneKey(spokenAs(opts), false);
    return [...(pendingHold.get(addr)?.values() ?? [])].some((e) => laneOf(e?.opts) === lane);
  }
  /** A send as `opts`'s address of ours was taken by `addr`: the slots held for it as that address go now, beside, not
   *  waited for (`isSlot`; an address that answers is the moment a presence signal would have sent them). */
  function flushSlotsBeside(addr, opts) {
    const lane = laneKey(spokenAs(opts), true);
    if ([...(pendingHold.get(addr)?.values() ?? [])].some((e) => laneOf(e?.opts) === lane)) kickSlotLane(addr, opts);
  }
  /**
   * NEVER AHEAD OF WHAT IS HELD for this address, spoken as the same address of ours (sendNeverOvertakesHold.test.js).
   * Slots are not in this order (`isSlot`, slotsCarryNoOrder.test.js): a held slot is not sent first, and a slot send
   * waits for nothing held.
   * Before a send makes its own attempt, what is held for the address as the same address of ours goes first, in order,
   * as a presence signal would send it (`flushAs`; a flush of it already under way is the one waited for). Answers that
   * flush's outcome when it stopped because the ADDRESS did not answer what was spoken as this address of ours: the send
   * then joins the hold behind it, without an attempt of its own (it would share its fate, or overtake it). Null
   * otherwise: nothing was ahead, or it went. An entry held on its own terms (its persona has no socket, its scope allows
   * no route, its address of ours has no identity yet) waits for nothing the address can give and keeps no send back.
   * What a previous run still held is read first (`outboxWait`): it was asked before anything of this run. That reading
   * is waited for at most `outboxRestoreWaitMs`: a store that never answers must not keep every send of the run waiting.
   * Why: order carries meaning. A restarted device sent the retirement of its old address straight to a member while
   * its rotation for that member, sent as the old address, sat in the hold; the member folded the retirement first and
   * refused the rotation at its door when the flush came.
   */
  /**
   * A SLOT SEND (`isSlot`) makes no attempt of its own where something is held, or being flushed, for `addr` as the same
   * address of ours: it joins the hold under its key (`enqueueHold` replaces the older one there) and its lane is flushed
   * now, beside the messages, not waited for (`true`). Sent straight on the wire instead, it went ahead of the older one
   * it replaces, which the flush then sent after it; and each slot of a burst to a silent address paid its own attempt and
   * counted its own failure, so one start wrote the address off. Where nothing is held as that address of ours it goes on
   * the wire itself (`false`), after it took an older one under its key, not on the wire, out of the hold.
   */
  async function slotJoinsHold(addr, opts) {
    if (outboxWait) await outboxWait;
    sweepExpiredHolds();
    const as = spokenAs(opts);
    const running = flushingNow.get(addr);
    const q = pendingHold.get(addr);
    if ([...(q?.values() ?? [])].some((e) => spokenAs(e?.opts) === as) || running?.has(laneKey(as, true)) || running?.has(laneKey(as, false))) return true;
    const key = `key:${opts.holdKey}`;
    const older = q?.get(key);
    if (older && !older.flying && unhold(addr, key, older)) persistHolds();
    return false;
  }
  /** The slot lane of `addr` as `opts`'s address of ours, flushed now and not waited for (`slotJoinsHold`). */
  function kickSlotLane(addr, opts) {
    Promise.resolve(flushAs(addr, spokenAs(opts), true).run).catch(() => { /* re-held inside */ });
  }

  async function heldStayAhead(addr, opts) {
    if (outboxWait) await outboxWait;
    if (isSlot(opts)) return null;
    sweepExpiredHolds();
    if (!heldAsSame(addr, opts)) return null;   // one on the wire is still held (`flushAsNow`)
    const r = await flushAs(addr, spokenAs(opts), false).run.catch(() => null);
    return r?.unanswered ? r : null;
  }
  /**
   * Flush what is held for `addr`. Each address of ours the held entries speak as is flushed by itself (`flushAs`), side
   * by side, and its slots beside its messages (`isSlot`): a member's door that refuses one of them in silence stops that one only, never what another address of
   * ours holds behind it. One that is already being flushed (a send that sends its held messages first, an earlier
   * flush) is not sent a second time beside it, nor waited for: that flush sends it and what joins it meanwhile, and
   * its attempt is that address's one (flushSideBySide.test.js: a reconnect during a flush costs no second attempt).
   * What a previous run still held is read first (`outboxWait`, bounded), so it goes before this run's.
   * ONE failure per address per flush, and only when nothing spoken as any of ours was answered and the silence is
   * evidence about the address (`noEvidence`: not when it gave a sign of life while the silent attempt was under way):
   * then the address may be written off, and what was left is reported and dropped (never on a flush that does not count).
   */
  async function flushPending(addr, { countFailures = true } = {}) {
    if (outboxWait) await outboxWait;
    sweepExpiredHolds();
    const q = pendingHold.get(addr);
    if (!q?.size) return { flushed: 0 };
    const lanes = new Map([...q.values()].map((e) => [laneOf(e.opts), e.opts]));
    const flushes = [...lanes.values()].map((o) => flushAs(addr, spokenAs(o), isSlot(o))).filter((f) => f.started);
    const outcomes = await Promise.all(flushes.map((f) => f.run));
    const flushed = outcomes.reduce((n, r) => n + r.flushed, 0);
    const unanswered = outcomes.filter((r) => r.unanswered);
    if (countFailures && unanswered.length && !outcomes.some((r) => r.answered)) {
      const fresh = unanswered.filter((r) => !r.counted && !r.noEvidence);
      for (const r of unanswered) r.counted = true;
      if (fresh.length && recordDeliveryFailure(addr)) {
        // written off: re-holding is just paying for it again later. Giving up is REPORTED, like every other drop.
        for (const r of unanswered) {
          for (const [key, e] of r.left) {
            if (e.unsettled) continue;   // its send is still in the transport and can arrive yet: it stays held (`flushAsNow`)
            if (!unhold(addr, key, e)) continue;
            dropHeld(addr, e, 'peer-unreachable');
            try { onHeldRefused?.({ addr, payload: e.payload }); } catch { /* a report hook must never break a flush */ }
          }
        }
        persistHolds();
      }
    }
    if (flushed && typeof console !== 'undefined') {
      console.info(`[secure-agent] presence-flush delivered ${flushed} held message(s) to ${String(addr).slice(0, 16)}…`);
    }
    return { flushed, unanswered: unanswered.length > 0 };
  }
  /** Take a held entry out of the hold, if it is still the one held under its key (a newer one may hold its slot, a
   *  receipt may have removed it). */
  function unhold(addr, key, entry) {
    const q = pendingHold.get(addr);
    if (q?.get(key) !== entry) return false;
    q.delete(key);
    if (q.size === 0) pendingHold.delete(addr);
    return true;
  }
  /**
   * The flush of what is held for `addr` as ONE address of ours, its slots or its messages (`laneKey`): the one under way
   * (`started: false`), else a new one.
   * It is listed as under way until the very step in which it finds nothing left or stops (`flushAsNow` takes it off the
   * list itself, `ended`): listed one step longer, a message held in that step was taken for part of a flush that had
   * ended, by the next flush (nothing sent) and by a send (which then went ahead of it).
   */
  function flushAs(addr, as, slot = false) {
    const lane = laneKey(as, slot);
    let running = flushingNow.get(addr);
    if (running?.has(lane)) return { run: running.get(lane).run, started: false };
    if (!running) { running = new Map(); flushingNow.set(addr, running); }
    const under = { run: null, alive: false };
    running.set(lane, under);
    under.run = flushAsNow(addr, as, slot, under, () => {
      if (running.get(lane) === under) running.delete(lane);
      if (running.size === 0 && flushingNow.get(addr) === running) flushingNow.delete(addr);
    });
    return { run: under.run, started: true };
  }
  /**
   * Send what is held for `addr` as one address of ours, oldest first, one at a time. A held entry STAYS IN THE HOLD while
   * it is on the wire (`flying`) and leaves it when it was sent: the stored outbox never lacks a message its caller was
   * told is held, a send meanwhile still finds it ahead, and a repeat of it is still the same hold. What joins the hold
   * meanwhile is taken up in its turn, while the address answers.
   * A failure that belongs to the ENTRY (`failureOfTheAddress`) says nothing about the entries behind it: it stays held
   * and the next one is tried. The address not answering stops this flush: what is left (`left`) stays held, in order,
   * and shares its fate without each paying another handshake wait. `answered`: something was sent.
   * `noEvidence`: the silence says nothing about the address, and is not counted, by the flush or by a send that waited
   * for it (`addressDidNotAnswer`). Two cases. While the attempt that met silence was under way, the address gave a sign
   * of life (it answered what was spoken as another address of ours, or something of its own came in:
   * `clearDeliveryFailures` marks `under`): the silence is the door's answer to ONE address of ours. Or the send did not
   * settle in `flushPutWaitMs`: the flush stops there as for silence, and that is ours or the transport's.
   * AN ATTEMPT THE FLUSH STOPPED WAITING FOR IS KEPT ON THE ENTRY (`unsettled`), never made again beside itself: the
   * message may be in the transport already, or half sent (a large one goes in chunks). While it has not settled, a later
   * flush waits for that same attempt, for `flushPutWaitMs` again, and sends nothing. When it settles and no flush is
   * waiting, the entry leaves the hold then and is reported as sent. Made again instead, a message in a stalled transport
   * was put there once per flush, and a transfer slower than the wait started over at each flush and never ended.
   * A put that never settles at all keeps its message held for this run (until it expires); the next run sends it.
   * `ended` is called in the same step as the last look at the hold (`flushAs`).
   */
  /** `sending`, or a rejection marked `putNeverSettled` once `flushPutWaitMs` have passed. `sending` is left to settle. */
  function settledInTime(sending) {
    if (!(flushPutWaitMs > 0)) return sending;
    let timer = null;
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error(`secure-agent: a held message's send did not settle within ${flushPutWaitMs} ms`), { putNeverSettled: true })), flushPutWaitMs);
      timer.unref?.();
    });
    return Promise.race([sending, late]).finally(() => clearTimeout(timer));
  }
  async function flushAsNow(addr, as, slot, under, ended) {
    const lane = laneKey(as, slot);
    const tried = new Set();
    let flushed = 0;
    let unanswered = false;
    let noEvidence = false;
    let left = [];
    const next = () => [...(pendingHold.get(addr) ?? [])].find(([, e]) => laneOf(e.opts) === lane && !tried.has(e)) ?? null;
    try {
      for (let at = next(); at; at = next()) {
        const [key, entry] = at;
        tried.add(entry);
        // this flush's attempt is the not-yet address's one attempt for the interval (`notYetWaits`): a send right after it
        // joins the hold instead of paying the wait again
        if (!seenAlive.has(addr)) markNotYetAttempt(addr, as);
        entry.flying = true;
        under.alive = false;   // a sign of life counts for the attempt it came in during
        const sentId = entry.payload?.msgId ?? entry.payload?.id ?? entry.payload?._id ?? null;
        const sending = entry.unsettled ?? resendHeld(addr, entry.payload, entry.opts);
        try {
          await settledInTime(sending);
          unhold(addr, key, entry);
          clearDeliveryFailures(addr);
          flushed++;
          try { onHeldSent?.({ addr, msgId: sentId }); } catch { /* a report never breaks the flush */ }
        } catch (err) {
          if (!failureOfTheAddress(err)) {
            if (isApplicationError(err)) unhold(addr, key, entry);   // a refusal: unfixable by resend → drop
            continue;                                                // its own terms: it stays held
          }
          unanswered = true;
          if (err?.putNeverSettled && !entry.unsettled) {
            // THE SEND DID NOT SETTLE IN `flushPutWaitMs`: the flush stops waiting for it and says so, once per attempt.
            // The message stays held, with its attempt (`unsettled`); that it did not settle is ours or the transport's,
            // no evidence about the address. When it settles after all: a flush that is waiting for it again ends it
            // (`flying`); with none waiting, it leaves the hold here, and what was held behind it is flushed then (not
            // at the next send, sign of life or reconnect): the put's settling is the only news that may come.
            entry.unsettled = sending;
            if (typeof console !== 'undefined') {
              console.warn(`[secure-agent] a held message for ${String(addr).slice(0, 16)}… did not settle within ${flushPutWaitMs} ms on the wire: `
                + 'it stays held, and the flush goes on without waiting for it');
            }
            sending.then(() => {
              entry.unsettled = null;
              if (entry.flying || !unhold(addr, key, entry)) return;
              clearDeliveryFailures(addr);
              try { onHeldSent?.({ addr, msgId: sentId }); } catch { /* a report never breaks the flush */ }
              persistHolds();
              if (pendingHold.get(addr)?.size) flushPending(addr, { countFailures: false }).catch(() => { /* re-held inside */ });
            }, () => { entry.unsettled = null; /* it failed after all: still held, the next flush makes a new attempt */ });
          }
          noEvidence = under.alive === true || err?.putNeverSettled === true;
          left = [...(pendingHold.get(addr) ?? [])].filter(([, e]) => laneOf(e.opts) === lane && (e === entry || !tried.has(e)));
          break;
        } finally { entry.flying = false; }
      }
    } finally { ended(); }   // in the step of the last look at the hold: no await in between
    persistHolds();     // what got through is now GONE from the durable copy, not just from memory
    return { flushed, answered: flushed > 0, unanswered, left, counted: false, noEvidence };
  }

  // Read back the previous run's queue. Kicked here rather than at declaration so every constant it
  // reads (the TTL, the drop reporter) is initialised; nothing sends before boot completes anyway,
  // and `outboxRestored()` is the await for a caller that wants to be certain.
  outboxRestored = restoreHolds().catch(() => 0).finally(() => { outboxRead = true; outboxWait = null; clearTimeout(outboxWaitTimer); aliveBeforeOutboxRead.clear(); });
  // The wait for that reading, bounded: past `outboxRestoreWaitMs` sends and flushes go on without the stored outbox, and
  // say so once. It is still not written over unread (`persistHolds` waits for the reading itself), and what it holds
  // joins the hold in its own place, ahead of this run's, when the read comes (`restoreHolds`).
  outboxWait = new Promise((resolve) => {
    endOutboxWait = () => { clearTimeout(outboxWaitTimer); if (!outboxRead) outboxWait = null; resolve(); };
    if (outboxRestoreWaitMs > 0) {
      outboxWaitTimer = setTimeout(() => {
        if (!outboxRead && typeof console !== 'undefined') {
          console.warn(`[secure-agent] the stored outbox was not read within ${outboxRestoreWaitMs} ms: sends go on without it. `
            + 'What it holds joins the hold when it is read; nothing is saved over it until then.');
        }
        endOutboxWait();
      }, outboxRestoreWaitMs);
      outboxWaitTimer.unref?.();
    }
    outboxRestored.then(resolve);
  });

  /** Could a send with NO scope reach `addr` now, on a transport whose socket is open? (Whether a circle's own narrowing,
   *  not the peer's absence, is what stops a send.) The unscoped route under a pinned transport mode names that transport
   *  whether or not its socket is open, so `canReach` is asked too. */
  async function reachableUnscoped(addr) {
    const unscoped = await route(addr).catch(() => null);
    return !!unscoped && (typeof unscoped.transport?.canReach !== 'function' || unscoped.transport.canReach(addr) === true);
  }

  /** Is there a live route to `addr` right now? (route() returns null when no
   *  connected transport reports it can reach the peer.) */
  async function hasLiveRoute(addr, scope = null) {
    try { return !!(await route(addr, scope)); }
    catch { return false; }
  }

  // ─── Relay state (WebSocket relay; stays idle until connectRelay) ───
  // A1 (2026-05-23): second cross-peer transport.  Both transports
  // share the same envelope handler (extracted into makeReceiveHandler
  // below) + the same helloed-peers cache, so a peer that HI'd via
  // NKN is also implicitly trusted on relay (same identity, same
  // SecurityLayer).  sendToPeer picks the transport based on
  // `transportMode` ('nkn' | 'relay' | 'both', default 'nkn').
  let relayTransport = null;
  const relayState = { status: 'idle', address: null, error: null, url: null };
  // How long `connectRelay` waits for the socket to actually open before reporting back. Bounded so a
  // relay that never comes up cannot hang a caller; the transport keeps reconnecting on its own either
  // way. Overridable mainly so tests do not sit here.
  const relayReadyTimeoutMs = Number.isFinite(opts.relayReadyTimeoutMs) ? opts.relayReadyTimeoutMs : 8_000;
  let transportMode = opts.transportMode ?? 'nkn';
  // T5.2a — extra transports added via addSecureTransport (mdns/ble injected by the RN app,
  // rendezvous by enableSecureRendezvous). Tracked for shutdown.
  /** How long a SPECULATIVE relay attempt waits before the next one is tried (see `_sendWithFailover`).
   *  Short on purpose: there is nothing to wait for on a relay the recipient never dialled, and the last
   *  attempt in the sweep keeps the caller's own timeout so a slow peer is still given time. */
  const SPECULATIVE_RELAY_TIMEOUT_MS = 700;

  const extraTransports = new Map();
  // A PERSONA'S OWN SOCKETS (2026-10-10): a second identity of the person dials its relays on sockets of its own, keyed
  // by (identity, url) and kept OUT of the shared router and the relay sweep — so the default identity's routes are
  // exactly what they were, and a persona's traffic can only ever leave on a socket that is the persona's.
  const personaTransports = new Map();   // `${url}@${pubKey}` → { url, identity, tx }
  // Which identity of ours owns a self address (a persona's chat key, its per-circle aliases). Absent → the default.
  const selfOwners = new Map();

  // (T2/T5.1 — `routing` is created above and shared with the core Agent; in transportMode:'both'
  // `sendToPeer` asks it for the BEST reachable route per peer. Transports register via
  // `routing.addTransport` as they connect; their security is already applied by makeReceiveHandler.)

  // v0.7.cc — rolling buffer of recent peer traffic for /debug-dump.
  // Tiny memory footprint (last 10 envelopes); diagnostic-only.
  const RECENT_LIMIT = 10;
  const recentTraffic = [];
  const recordTraffic = (entry) => {
    recentTraffic.push({ ts: Date.now(), ...entry });
    if (recentTraffic.length > RECENT_LIMIT) recentTraffic.shift();
  };

  // Late-binding hook for onPeerMessage: factory opts may not have it
  // (basis-style flow: construct first, wire UI later).  Caller
  // can pass onPeerMessage to connect() OR set it via setPeerMessageHandler().
  let onPeerMessageFn = (typeof opts.onPeerMessage === 'function')
    ? opts.onPeerMessage : null;
  // The receiving half of façade chunking (peerChunking.js): reassembles a chunked payload and hands
  // the whole to the SAME onPeerMessage fan, so the app cannot tell a chunked arrival from a plain one.
  const reassembleChunk = makeChunkReassembler({
    // the composition may bound one transfer (the largest payload it expects in chunks); else the reassembler's default
    ...(Number.isFinite(opts.chunkMaxTransferChars) ? { maxTransferChars: opts.chunkMaxTransferChars } : {}),
    // a transfer given up on is a receive-boundary drop like any other: said once per reason and sender, counted
    onDrop: (reason, env) => noteDrop(reason, env),
    onPayload: (whole, env) => {
      handToApp(env._from, whole, env._ts ?? Date.now(), env._to, provenOf(env)).catch(() => { /* handToApp says its own failures */ });
    },
  });

  // ── A MESSAGE THAT ALREADY LANDED LANDS ONCE — across a restart too ────────────────────────────────────────────
  //
  // A frame can reach this device twice: a sender re-sends after a lost acknowledgement, a hold-forward flush
  // replays, a relay hands a frame on. `seenInbound` is the device's durable record of what it has TAKEN, keyed by
  // (sender address, message id); the host injects it and keeps it across restarts. It is asked before any handler
  // and written only after the handler ACCEPTED — returned (or resolved) without throwing and without
  // `{ refused: true }` — so a frame that was refused, or whose handler failed, stays retryable. The one window
  // left: a handler that accepted and then the device died before the write; that frame lands again on its repeat.
  // A payload without a message id (a greeting, a ping, an acknowledgement) is never deduped: repeatable by design.
  // Copies of one content-addressed statement from DIFFERENT senders are each their own message here; collapsing
  // those is the fold's job (it does, by hash), not this record's.
  // The host hands either the record itself (`seenInbound`, tests) or a device-local store to keep one in
  // (`seenInboundStore`, any `{read, write}` DataSource, its own row — see seenInbound.js). Neither → no record.
  const seenInbound = (opts.seenInbound && typeof opts.seenInbound.has === 'function' && typeof opts.seenInbound.add === 'function')
    ? opts.seenInbound
    : (opts.seenInboundStore && typeof opts.seenInboundStore.write === 'function')
      ? createSeenInboundRing({ store: opts.seenInboundStore, onNotReadable: opts.onStoreNotReadable ?? null, ...(typeof opts.seenInboundUri === 'string' ? { uri: opts.seenInboundUri } : {}) })
      : null;
  const landingNow = new Set();              // keys whose handler is running: a concurrent copy is the same message
  const repeatSaid = new Set();              // say a dropped repeat once per subtype (never who), count every one
  let repeatsDropped = 0;
  function messageIdOf(payload) {
    if (!payload || typeof payload !== 'object') return null;
    // A chat turn rides the A2A message shape with its id inside the data part (`nonce`); every other kind is flat.
    const inner = (payload.type === 'message' && Array.isArray(payload.parts))
      ? (payload.parts.find((p) => p && typeof p.data === 'object')?.data ?? null) : null;
    const id = payload.msgId ?? inner?.msgId ?? inner?.nonce ?? null;
    return (typeof id === 'string' && id) ? id : null;
  }
  function inboundMessageKey(from, payload) {
    if (typeof from !== 'string' || !from) return null;
    const id = messageIdOf(payload);
    return id ? `${from}\u0000${id}` : null;
  }
  function subtypeOf(payload) {
    const inner = (payload?.type === 'message' && Array.isArray(payload.parts)) ? payload.parts.find((p) => p?.data)?.data : null;
    return inner?.subtype ?? payload?.subtype ?? payload?.type ?? '?';
  }
  // MY OWN SEND, COMING BACK. All of a persona's devices open one bare NKN address, and NKN hands a send to every client
  // there, the sender's own included (probe on real NKN, 2026-12-04). A send to that address is marked TAKEN in the same
  // record the receive path asks, under the key its return will carry (from that address, this id): the return is an
  // ordinary repeat, dropped before the app (no row, no unread mark, no notification, nothing fanned again). A sibling's
  // send has its own id and lands. A host that keeps no record (no `seenInbound`) drops nothing.
  async function markOwnEcho(ownNknAddress, addr, payload) {
    if (!seenInbound || !ownNknAddress || addr !== ownNknAddress) return;
    const key = inboundMessageKey(ownNknAddress, payload);
    if (key) { try { await seenInbound.add(key); } catch { /* the record never breaks a send */ } }
  }
  // `to`: the address this frame arrived on (one of this agent's own): it names WHICH self the message is for, the
  // same address the handshake answers from. Handed on beside the sender so the app need not guess the self.
  // `signer`: the key that signed this very envelope (the security layer checked the signature and that this key is the one
  // held for the address); `via`: the kind of transport that delivered it. On a relay the address is a key of the sender;
  // on NKN it is only where they are, and who they are is the signer.
  const arrivedBy = new WeakMap();   // envelope → the transport that delivered it
  const provenOf = (env) => ({ signer: resolveSenderKey(carriedSenderCredential(env)), via: arrivedBy.has(env) ? kindOf(arrivedBy.get(env)) : null });
  async function handToApp(from, payload, ts, to = null, { signer = null, via = null } = {}) {
    if (typeof onPeerMessageFn !== 'function') return;
    const key = seenInbound ? inboundMessageKey(from, payload) : null;
    if (key) {
      let seen = landingNow.has(key);
      if (!seen) { try { seen = !!(await seenInbound.has(key)); } catch { seen = false; } }
      if (seen) {
        repeatsDropped += 1;
        const subtype = subtypeOf(payload);
        // told as an event too (the subtype, never who): a host's walk log shows how often repeats are dropped, and a
        // frame that was recorded when it should have been refused shows up here as the repeat that never landed
        try { agent.emit('inbound-repeat', { subtype }); } catch { /* a listener that throws must not take the receive path down */ }
        if (!repeatSaid.has(subtype) && typeof console !== 'undefined') {
          repeatSaid.add(subtype);
          console.info(`[secure-agent] a repeat of a message already taken was not handed on — subtype ${subtype}; further repeats are counted, not said`);
        }
        return;
      }
      landingNow.add(key);
    }
    try {
      let verdict;
      try {
        verdict = await onPeerMessageFn({ from, payload, ts, ...(typeof to === 'string' && to ? { to } : {}), ...(signer ? { signer } : {}), ...(via ? { via } : {}) });
      } catch (err) {
        if (typeof console !== 'undefined') console.error('[secure-agent] onPeerMessage threw', err);
        return;
      }
      if (key && !(verdict && verdict.refused === true)) {
        try { await seenInbound.add(key); } catch { /* the record failed: the repeat lands again, as before this record */ }
      }
    } finally {
      if (key) landingNow.delete(key);
    }
  }

  /**
   * Wire a transport's receive-handler.  Shared by connectPeer (NKN)
   * and connectRelay (RelayTransport) so both apply the same
   * mute/rate-limit gates + reciprocal-HI + onPeerMessage fanout.
   *
   * @param {object} tx  any Transport-shaped object (NknTransport,
   *                     RelayTransport, ...) with .on('envelope', …)
   *                     and .sendHello(addr, payload).
   */
  // ── PARKED, NOT DROPPED, NOT DELIVERED ───────────────────────────────────────────────────────────────────────────
  // When the sender authorizer answers "stale" (it cannot vouch for this sender YET), the verified envelope waits here
  // under the authorizer's opaque bucket: no app handler, no ack, no receipt (the transport refused it before any of
  // those). The host is told (`onParked`) so it can refresh its snapshot, and the bucket is re-judged EXACTLY ONCE when
  // the host says so (`rejudgeParked`) or at the time limit: accepted → delivered in arrival order; still not → dropped
  // and counted, never parked a second time. Bounded per bucket, the oldest dropped first; one bucket cannot crowd out
  // another.
  const parkOpts = opts.parkStale ?? {};
  const PARK_MAX = Number.isInteger(parkOpts.max) && parkOpts.max > 0 ? parkOpts.max : STALE_PARK_MAX;
  const PARK_TTL_MS = Number.isFinite(parkOpts.ttlMs) && parkOpts.ttlMs > 0 ? parkOpts.ttlMs : STALE_PARK_TTL_MS;
  // TWO REASONS, ONE PARK: 'stale-roster' (the sender check cannot vouch for the key yet) and 'unbound-sender' (an
  // envelope to one of our circle addresses from an address whose key is not bound here yet). Same structure, same caps,
  // same host trigger, same single re-judge through the FULL check: parking admits nothing.
  const PARK_MAX_BYTES = Number.isInteger(parkOpts.maxBytes) && parkOpts.maxBytes > 0 ? parkOpts.maxBytes : STALE_PARK_MAX_BYTES;
  const parked = new Map();          // bucket → { items: [{ tx, raw, reason, size }], bytes, timer }
  const rejudging = new Set();       // envelope ids being judged the second (last) time
  const refusedAtRejudge = new Set(); // …and those of them the second judgement refused (any security error)
  const parkStats = { parked: 0, droppedOverflow: 0, droppedAfterRejudge: 0, deliveredAfterRejudge: 0, unboundSender: 0, droppedOversize: 0 };
  let onParkedFn = typeof parkOpts.onParked === 'function' ? parkOpts.onParked : null;
  // what happened to parked input, by code (no ids, no addresses): park · overflow · admit · drop, and how the re-judge
  // came (`host` = a roster read asked for it, `ttl` = the time limit, i.e. expiry)
  let onParkEventFn = typeof parkOpts.onEvent === 'function' ? parkOpts.onEvent : null;
  const parkEvent = (e) => { try { onParkEventFn?.(e); } catch { /* the host's record never breaks the receive path */ } };
  const sizeOf = (raw) => { try { return JSON.stringify(raw).length; } catch { return PARK_MAX_BYTES + 1; } };
  function parkStale(tx, raw, bucket, reason = 'stale-roster') {
    const id = raw?._id;
    if (typeof bucket !== 'string' || !bucket || typeof id !== 'string') return;
    if (rejudging.has(id)) { parkStats.droppedAfterRejudge += 1; parkEvent({ kind: 'drop', reason, cause: 'stale-again' }); return; }   // the one second chance is spent
    const size = sizeOf(raw);
    if (size > PARK_MAX_BYTES) { parkStats.droppedOversize += 1; parkEvent({ kind: 'overflow', reason, cause: 'oversize' }); return; }
    let b = parked.get(bucket);
    if (!b) {
      b = { items: [], bytes: 0, timer: setTimeout(() => rejudgeParked(bucket, 'ttl'), PARK_TTL_MS) };
      b.timer.unref?.();
      parked.set(bucket, b);
    }
    if (b.items.some((it) => it.raw?._id === id)) return;   // the same envelope twice (a relay redelivery)
    b.items.push({ tx, raw, reason, size });
    b.bytes += size;
    parkStats.parked += 1;
    if (reason === 'unbound-sender') parkStats.unboundSender += 1;
    parkEvent({ kind: 'park', reason });
    while (b.items.length > PARK_MAX || b.bytes > PARK_MAX_BYTES) {
      const cause = b.items.length > PARK_MAX ? 'count' : 'bytes';
      const out = b.items.shift();
      b.bytes -= out?.size ?? 0;
      parkStats.droppedOverflow += 1;
      parkEvent({ kind: 'overflow', reason: out?.reason ?? reason, cause });
    }
    try { onParkedFn?.(bucket, { reason }); } catch { /* the host's refresh is best-effort; the time limit still re-judges */ }
  }
  /** Judge a bucket's parked envelopes once more, in arrival order. `trigger`: 'host' (a roster read) or 'ttl' (expiry). */
  function rejudgeParked(bucket, trigger = 'host') {
    const b = parked.get(bucket);
    if (!b) return 0;
    parked.delete(bucket);
    clearTimeout(b.timer);
    for (const { tx, raw, reason } of b.items) {
      rejudging.add(raw._id);
      const before = parkStats.droppedAfterRejudge;
      let threw = false;
      try { tx._receive(raw); } catch { threw = true; /* a transport that throws on receive refuses the envelope */ }
      rejudging.delete(raw._id);
      const refused = refusedAtRejudge.delete(raw._id) || threw;
      // stale a second time is counted where it is refused (`parkStale`); refused outright is counted here; only an
      // envelope no security error stopped counts as delivered
      if (parkStats.droppedAfterRejudge !== before) continue;
      if (refused) { parkStats.droppedAfterRejudge += 1; parkEvent({ kind: 'drop', reason, cause: trigger === 'ttl' ? 'expired' : 'refused' }); }
      else { parkStats.deliveredAfterRejudge += 1; parkEvent({ kind: 'admit', reason, cause: trigger }); }
    }
    return b.items.length;
  }

  function makeReceiveHandler(tx) {
    // Auto-wire SecurityLayer so every outbound envelope is signed
    // + nacl.box encrypted with a per-peer shared secret.  HI stays
    // plaintext-but-signed so peers can bootstrap.
    tx.useSecurityLayer(agent.security);
    // A refusal is silent on the wire by design; it must not be silent HERE. The kernel re-emits a
    // transport's `security-error` on the agent when it owns the transport (`Agent.addTransport`);
    // these transports are owned by this factory instead, so until now a refused envelope — an
    // unknown sender, a bad signature, an oversize frame — reached no listener at all, and "refused"
    // was indistinguishable from "never arrived". Same event, same place an app already listens.
    tx.on('security-error', (err, raw) => {
      if (typeof raw?._id === 'string' && rejudging.has(raw._id)) refusedAtRejudge.add(raw._id);
      if (err?.code === 'SENDER_STALE') { parkStale(tx, raw, err.bucket, err.staleReason === 'unbound-sender' ? 'unbound-sender' : 'stale-roster'); return; }
      // a wire below ours (the kernel's wire gate): the agent marks the peer and answers ONE refusal frame on this transport
      if (err?.code === 'WIRE_REFUSED') { try { agent.refuseWire?.(tx, err); } catch { /* the refusal is best-effort; the gate already refused */ } }
      try { agent.emit('security-error', err, raw); } catch { /* a listener that throws must not take the receive path down */ }
    });
    // bilateral HI auto-handshake on receive.  When we
    // receive an envelope from a peer we haven't HI'd, send HI to
    // them so THEIR SecurityLayer registers our pubKey too.
    // Without this:
    //   A → B HI    : B knows A's pubKey ✓
    //   A → B OW    : encrypt requires B's pubKey at A — FAILS
    //   B → A HI    : A knows B's pubKey ✓ (only on B's first send)
    //   B → A OW    : encrypt requires A's pubKey at B — A already HI'd ✓
    // Bilateral fix: when B receives A's HI, B auto-sends HI back.
    // Now A also knows B's pubKey + can encrypt OW.
    tx.on('envelope', async (env) => {
      // a peer's refusal frame for our wire is consumed here (marked, said once, never answered); any other envelope
      // passed the wire gate, which clears a standing mark on its sender
      try { if (agent.takeWireFrame?.(env)) return; } catch { /* never breaks the receive path */ }
      // the socket a peer last spoke to us on is where they are: the relay sweep tries it first (`relaySweep`)
      if (typeof env?._from === 'string' && env._from) noteHeardOn(env._from, tx);
      if (env && typeof env === 'object') arrivedBy.set(env, tx);
      // 2026-05-27 (DM cross-device debug) — log every inbound
      // envelope so we can see HI / chat-message deliveries on the
      // other phone's Metro log.  Top-level type + subtype identify
      // the envelope shape; the from-address is truncated.
      if (typeof console !== 'undefined') {
        console.log('[secure-agent] recv envelope from=' + String(env?._from ?? '?').slice(0, 16) + '… type=' + (env?.type ?? '?') + ' subtype=' + (env?.payload?.subtype ?? 'n/a'));
      }
      // Keying — register the peer's crypto key under its CANONICAL chat
      // pubKey, not just the wire address.  A HI carries the sender's canonical
      // pubKey in `payload.pubKey`; SecurityLayer auto-registers it keyed by the
      // WIRE address (`env._from`).  On a relay/InternalTransport the wire
      // address IS the chat pubKey, so that already matches how the send path
      // resolves a peer (`getPeerKey(chatPubKey)` + encrypt-to-chatPubKey).  On
      // a mesh transport the wire address is the seed-derived native address,
      // which DIVERGES from the chat pubKey — so a lookup by the canonical
      // pubKey would miss even though the HI arrived.  Register the peer under
      // the canonical pubKey too: harmless idempotent self-mapping on relay,
      // the missing link on the mesh transport.
      //
      // Through `learnPeerKey`, not `registerPeer`: this key comes off the wire
      // (`payload.pubKey`), so it may ESTABLISH a binding but never replace
      // one.  `registerPeer` stays the overwriting setter for what WE establish
      // out of band (roster rows).
      if (env?._p === 'HI' && env?.payload?.pubKey
            && typeof agent.security?.learnPeerKey === 'function') {
        agent.security.learnPeerKey(env.payload.pubKey, env.payload.pubKey);
      }
      // 5.7c — circle override enforcement runs AFTER mute (so muted
      // peers never reach the override layer) and BEFORE rate-limit /
      // reciprocal HI / onPeerMessage.  When the local user has
      // `override.chatOff` set for any circle the peer is in, OR the
      // peer is marked relation:'agent' in a circle that blocks agents,
      // the envelope is silently dropped.  Fails open if accessors
      // throw — never silently swallow inbound on a broken store.
      if (await isInboundCircleBlocked(env)) { noteDrop('circle-blocked', env); return; }
      // rate-limit drop.  Over-quota peers are silently
      // ignored at the receive boundary (no reciprocal HI either —
      // we don't want them to make us spam them in return).  The injected
      // exemption passes legitimate bursts (catch-up batches) untouched.
      if (rateLimiter && !(rateLimitExempt?.(env)) && !rateLimiter.check(env?._from)) { noteDrop('rate-limited', env); return; }
      // A greeting that passed every gate above: say so, the way the kernel's own hello handler
      // does (`peer`, same shape). The kernel never sees a HI on these transports — they hand
      // envelopes here, not to its dispatch — so without this nothing above the substrate learns
      // that a first contact happened, and a device cannot carry the binding it just made to the
      // person's other devices.
      if (env?._p === 'HI') {
        try {
          agent.emit('peer', {
            address:      env._from,
            to:           env._to ?? null,   // which of this device's addresses it greeted
            pubKey:       env.payload?.pubKey ?? null,
            label:        env.payload?.label ?? null,
            ack:          !!env.payload?.ack,
            capabilities: env.payload?.capabilities ?? null,
          });
        } catch { /* a listener that throws must not take the receive path down */ }
      }
      // v0.7.cc — record for /debug-dump.  Size is the JSON-
      // serialised length of the envelope; matches the wire bytes
      // the transport actually received.
      recordTraffic({
        dir:     'recv',
        from:    env?._from,
        subtype: env?.payload?.subtype ?? env?.type ?? null,
        size:    JSON.stringify(env ?? {}).length,
      });
      try {
        // First-contact reciprocal HI: when we receive from a peer we
        // haven't HI'd, send ours so THEIR SecurityLayer registers our
        // pubKey.  (We do NOT re-send on every inbound HI — that
        // creates an infinite HI ping-pong between two peers who both
        // keep replying.  The real cross-device delivery asymmetry is
        // handled at the transport layer via MultiClient.)
        // An explicit HI always deserves an answer — that is the whole point of a handshake, and the peer
        // may be asking precisely because they no longer hold our key. The ping-pong the old guard was
        // protecting against is avoided by MARKING the answer (`reply: true`) instead of by refusing to
        // answer twice: a reply never provokes a reply, so the exchange terminates in one round.
        const inboundIsHi    = env?._p === 'HI';
        // A reply is an HI that names the HI it answers (`_re`) — the envelope's own reply-to atom, not a
        // flag we invented. A reply never provokes a reply, so an exchange terminates in one round.
        // …or one that SAYS it is an answer (`payload.ack`, the core hello protocol's reply). Treating a
        // core ack as a fresh HI reciprocated it, the core acked that, and so on at round-trip cadence.
        const inboundIsReply = inboundIsHi && (!!env?._re || env?.payload?.ack === true);
        const owesHi         = inboundIsHi ? !inboundIsReply : !reciprocatedPeers.has(env._from);
        // on a persona's own NKN client only what was sent to that persona is answered, as that persona: an answer in any
        // other name, there or on another route, would tell the sender which person the persona is
        const clientOf       = personaClientKey(tx);
        const owePeerAnHi    = owesHi && (!clientOf || agent.security?.selfIdentityFor?.(env._to)?.pubKey === clientOf);
        if (owePeerAnHi) {
          if (typeof console !== 'undefined') {
            console.log('[secure-agent] sending reciprocal HI to ' + String(env._from).slice(0, 16) + '…');
          }
          // Answer AS the address they dialled (G13). Without `from`, the reply carries our canonical
          // address, the peer files our key under that, and it keeps waiting for a key under the alias it
          // sent to — so a handshake to a per-circle address never completes. `Transport.sendHello`
          // validates the claim against our own addresses: one it does not hold waits to be bound, then is refused —
          // never answered as the primary.
          // Decision 4 — answer with the key that BELONGS to the address they dialled. They
          // dialled a per-circle address; replying with our canonical pubKey would hand them (and
          // the relay, in cleartext, via `_to`) the link between that address and the identity the
          // rest of our circles use — the exact linkage per-circle addressing exists to withhold.
          // Absent ⇒ the canonical key, which is right for contact/pairing traffic.
          const dialledIdentity = (typeof agent.security?.selfIdentityFor === 'function' && env._to !== identity.pubKey)
            ? agent.security.selfIdentityFor(env._to) : null;
          const answerKey = dialledIdentity?.pubKey ?? identity.pubKey;
          // `from` — answer AS the address they dialled (G13), or a handshake to a per-circle address
          // can never complete. `re` — name the envelope we are answering, which is what makes this a
          // REPLY and therefore unanswerable; no new wire field is needed for that.
          const helloArgs = [env._from, { pubKey: answerKey, ack: true }, { from: env._to, re: env._id ?? null }];
          // THE ANSWER IN AN ALIAS'S NAME NEEDS A TRANSPORT THAT CARRIES ALIASES (2026-09-19). A HI to one of
          // our per-circle addresses can arrive over an alias-blind transport (NKN routes it to the person
          // behind the alias); answering there, the transport cannot send as the alias and falls back to
          // the primary — so the peer's per-circle address receives a HI signed by the person, refuses it
          // ("a member's canonical identity where they sign per-circle"), and files nothing under the alias
          // it dialled. The send path already has this rule; the answer follows it: an alias answer is sent
          // over an alias-capable transport, or not at all — silence is retried on the next envelope, a
          // canonical answer is refused AND leaks the alias→identity link the address exists to withhold.
          const aliasAnswer = !!dialledIdentity;
          // A transport whose OWN address is the one dialled (a persona's NKN client) speaks as it natively: no alias.
          const canCarry = (t) => !aliasAnswer || (typeof t?.address === 'string' && t.address === env._to)
            || (t?.supportsAliases === true && (typeof t.holdsAddress !== 'function' || t.holdsAddress(env._to)));
          try {
            if (!canCarry(tx)) throw new Error('this transport cannot answer as a per-circle address');
            await tx.sendHello(...helloArgs);
            // NOT `helloedPeers` — answering someone is not the same as having announced ourselves to them,
            // and conflating the two also let the send path believe it had already introduced itself.
            reciprocatedPeers.add(env._from);
            if (typeof console !== 'undefined') {
              console.log('[secure-agent] reciprocal HI sent OK to ' + String(env._from).slice(0, 16) + '…');
            }
          } catch (err) {
            // ── The answer must not die with the transport it arrived on ────────────────────────────
            //
            // The reciprocal HI goes back over the transport that RECEIVED the envelope. That is normally
            // exactly right, and it is silently wrong when that transport can receive but not SEND — a
            // rendezvous route whose DataChannel never opened still delivers inbound traffic (its
            // signalling rides another transport) and then cannot answer.
            //
            // Giving up here used to be survivable because of "retry on next envelope". It is not, when
            // the peer is waiting for precisely this answer: no further envelope is coming, so the retry
            // never fires and both sides wait forever.
            //
            // Measured 2026-08-03 — this is what breaks a JOIN. The admin receives the redeem, sends its
            // HI and waits for the joiner's reciprocal HI; the joiner tries to answer over a dead
            // rendezvous channel and gives up; the admin times out ("did not respond with HI within
            // 5000ms"); the redeem RESPONSE is therefore never sent; and the joiner tells the person
            // **"no admin online"** about an admin that is online, listening, and holding their request.
            // One dead transport on the answering side, and the on-ramp closes.
            //
            // So: demote the route that could not answer, then answer over whatever the router picks
            // instead. If that also fails, the original behaviour stands — log and wait.
            try { routing.onTransportFailure?.(env._from, tx?.name ?? null); } catch { /* defensive */ }
            let recovered = false;
            try {
              const sel = await route(env._from, aliasAnswer ? { requireAliasCapable: true } : null);
              if (sel?.transport && sel.transport !== tx && canCarry(sel.transport)) {
                await sel.transport.sendHello(...helloArgs);
                reciprocatedPeers.add(env._from);
                recovered = true;
                if (typeof console !== 'undefined') {
                  console.log(
                    `[secure-agent] reciprocal HI re-routed to ${String(env._from).slice(0, 16)}… `
                    + `after ${tx?.name ?? 'the receiving transport'} could not answer`,
                  );
                }
              }
            } catch { /* fall through to the original warning */ }
            if (!recovered) {
              console.warn('[secure-agent] reciprocal HI failed (will retry on next envelope)', err?.message ?? err);
              // Don't record it — the next inbound envelope from this peer triggers another attempt.
            }
          }
        }
      } catch (err) {
        console.warn('[secure-agent] reciprocal-HI bookkeeping failed', err);
      }
      // Façade-level reassembly: a bulk-chunk envelope is buffered here — it already passed every
      // gate above (mute, circle-block, rate limit) as an ordinary envelope — and on the final chunk
      // the ORIGINAL payload is handed to the app as if it had arrived whole. Apps never see chunks.
      if (reassembleChunk(env)) return;
      // A kernel task request (another agent's `invoke`), when this composition takes them: to the kernel's own
      // gated dispatch, answered on this transport. Otherwise it stays an ordinary peer message, as before.
      if (peerSkillCalls && env?.payload?.type === 'task') { await peerSkillCalls(env, tx); return; }
      // A greeting is this channel's own handshake — answered above and told as `peer` — never a message for the app:
      // handed on, its payload (no subtype, no type) reached every router as a frame it could not route.
      // Handed on now; awaited at the end, so the presence flush below never waits on an app handler.
      const handed = env?._p !== 'HI' ? handToApp(env._from, env.payload, env._ts ?? Date.now(), env._to, provenOf(env)) : null;
      // Delivery guarantee — PRESENCE-FLUSH. Any inbound envelope from a peer
      // (their reconnect HI, or any message) proves they are reachable now, so
      // flush anything we were holding for them. Fire-and-forget: re-hold on a
      // still-failing send is handled inside flushPending.
      // The gate asks about the PEER, not one address of them: with per-circle addressing the hold sits
      // under the address we sent to, while presence arrives on the address they speak from.
      if (hasHoldForIdentity(env._from)) {
        flushPresence(env._from).catch(() => { /* re-hold handled internally */ });
      } else {
        // No holds to flush, but this peer is demonstrably alive — reinstate any address of theirs we
        // had given up attempting delivery to, or the next send would be refused on stale evidence.
        for (const t of addressesOfIdentity(env._from)) clearDeliveryFailures(t);
      }
      if (handed) await handed.catch(() => { /* handToApp says its own failures */ });
    });
  }

  /**
   * Establish the cross-peer NKN transport, wired with SecurityLayer
   * + receive-path that calls onPeerMessage.
   *
   * Both `nknLib` and `onPeerMessage` can be supplied here as overrides
   * for late-binding flows (e.g. apps that construct the agent before
   * window.nkn has loaded from a CDN).  Either takes precedence over
   * the factory-time opt.
   */
  async function connectPeer(callOpts = {}) {
    const nknLib = callOpts.nknLib ?? opts.nknLib;
    // the seed the client opens with: the persona's own (@onderling/core personaNkn.js), handed in by the agent; the
    // client's address is the one its card carries. None handed: nkn-sdk's own random seed, never one from a key.
    const nknSeed = callOpts.nknSeed ?? opts.nknSeed ?? null;
    if (callOpts.onPeerMessage) onPeerMessageFn = callOpts.onPeerMessage;
    if (!nknLib) {
      throw new Error(
        'createSecureAgent: connect() called but no nknLib provided.  ' +
        'Pass window.nkn (CDN-loaded in browser) or the RN nkn-sdk — ' +
        'either at factory time (opts.nknLib) or at connect time ' +
        '(sa.peer.connect({ nknLib })).',
      );
    }
    if (peerState.status === 'connected' || peerState.status === 'connecting') {
      return { ...peerState };
    }
    peerState.status = 'connecting';
    try {
      const tx = new NknTransport({ identity, nknLib, ...(nknSeed ? { seed: nknSeed } : {}) });
      makeReceiveHandler(tx);
      await tx.connect();
      peerTransport     = tx;
      peerState.status  = 'connected';
      peerState.address = tx.address;
      peerState.error   = null;
      routing.addTransport('nkn', tx);   // T2 — register for router-based selection ('both' mode)
      // A1 NOTE: we deliberately do NOT call agent.addTransport('nkn', tx)
      // here.  Agent.addTransport on an already-started agent re-wraps
      // useSecurityLayer + setReceiveHandler, which breaks the wiring
      // makeReceiveHandler() already set up.  secure-agent's
      // sendToPeer routes directly via peerTransport/relayTransport so
      // the Agent doesn't need to know about either transport.  If a
      // future app wants Agent-level routing (e.g. RoutingStrategy
      // picking transports per peer), this is the place to wire it.
      if (auditAutoLog) audit('peer.connect', tx.address);
      return { ...peerState };
    } catch (err) {
      peerState.status = 'error';
      peerState.error  = err?.message ?? String(err);
      throw err;
    }
  }

  /**
   * Stop the NKN client while the agent runs (NKN runs only while the person has it switched on): the client closed,
   * the router no longer offering it, the state back to idle. A later `connect()` opens a fresh client. No client: nothing.
   */
  async function disconnectPeer() {
    const tx = peerTransport;
    peerTransport = null;
    try { routing.removeTransport('nkn'); } catch { /* defensive */ }
    if (tx) { try { await tx.disconnect?.(); } catch { /* swallow */ } }
    peerState.status = 'idle';
    peerState.address = null;
    peerState.error = null;
    if (tx && auditAutoLog) audit('peer.disconnect', null);
  }

  /** One of this device's own addresses speaks as `selfIdentity` (see `registerSelfIdentity`). */
  function registerSelf(address, selfIdentity, owner = null) {
    if (typeof agent.security?.addSelfIdentity !== 'function') return false;
    // `owner`: the persona this address belongs to (its chat key). Absent → the default identity — but only while
    // no persona exists: once one does, an owner-less identity would route a persona's key as the default's without
    // anyone noticing, so it is refused and said.
    if (!owner && selfOwners.size > 0) {
      if (typeof console !== 'undefined') console.warn(`[secure-agent] refused an identity of ours without an owner (${String(address).slice(0, 16)}…) — a persona exists, so every registration names its owner`);
      return false;
    }
    if (owner && owner !== identity.pubKey) selfOwners.set(address, owner); else selfOwners.delete(address);
    if (!selfAddressBornAt.has(address)) selfAddressBornAt.set(address, Date.now());
    return agent.security.addSelfIdentity(address, selfIdentity);
  }
  /** The address is no longer one of ours (see `forgetSelfIdentity`). */
  function forgetSelf(address) {
    selfOwners.delete(address);
    selfAddressBornAt.delete(address);
    // A forgotten address (a rotated-away person key) must leave every socket too: left registered, each
    // reconnect re-presents it to the relay with a proof this device can no longer sign — a refused
    // registration per connect for an address nobody should reach here any more.
    const sockets = [relayTransport, ...extraTransports.values(), ...[...personaTransports.values()].map((p) => p.tx)];
    for (const t of sockets) { try { t?.removeAddress?.(address); } catch { /* best-effort */ } }
    if (typeof agent.security?.removeSelfIdentity !== 'function') return false;
    return agent.security.removeSelfIdentity(address);
  }

  /** Whose client this is, when it is a persona's own (it carries no aliases, so it speaks as that persona alone); else null. */
  const personaClientKey = (tx) => (tx?.supportsAliases !== true && tx?.identity?.pubKey && tx.identity.pubKey !== identity.pubKey ? tx.identity.pubKey : null);

  /**
   * A persona's OWN NKN client (decision 2026-12-03, "NKN per persona"): opened at the persona's seed, which the agent
   * derives from the persona's secret and hands in (never one nkn-sdk makes up, never one from a key). Like a persona's
   * relay socket it receives into this one agent and never joins the router, so nothing of another identity leaves on
   * it. All the persona's devices open the SAME bare address (no identifier): NKN hands every message to each of them.
   */
  async function addPersonaNkn(personaIdentity, { seed = null, nknLib: lib = null } = {}) {
    if (!personaIdentity?.pubKey) throw new Error('peer.personas.add: a persona identity is needed');
    if (!(seed instanceof Uint8Array) && !(typeof seed === 'string' && seed)) throw new Error('peer.personas.add: the persona seed is needed');
    const have = personaNkn.get(personaIdentity.pubKey);
    if (have) return { persona: personaIdentity.pubKey, address: have.tx.address ?? null };
    const nknLib = lib ?? opts.nknLib;
    if (!nknLib) throw new Error('peer.personas.add: no nknLib');
    const tx = new NknTransport({ identity: personaIdentity, nknLib, seed });
    makeReceiveHandler(tx);                 // inbound for the persona lands in this one agent
    await tx.connect();
    // its NKN address is one of the persona's own: a hello there is answered AS the persona, and what arrives there is
    // opened with the persona's key (left out, a sibling's send to it fails to open)
    if (tx.address) registerSelf(tx.address, personaIdentity, personaIdentity.pubKey);
    personaNkn.set(personaIdentity.pubKey, { identity: personaIdentity, tx });
    if (auditAutoLog) audit('peer.persona.add', null);
    return { persona: personaIdentity.pubKey, address: tx.address ?? null };
  }
  /** Close a persona's NKN client (NKN went off for it). None: nothing. */
  async function removePersonaNkn(pubKey) {
    const have = personaNkn.get(pubKey);
    if (!have) return;
    personaNkn.delete(pubKey);
    if (have.tx.address) forgetSelf(have.tx.address);
    try { await have.tx.disconnect?.(); } catch { /* swallow */ }
    if (auditAutoLog) audit('peer.persona.remove', null);
  }

  /**
   * A1 (2026-05-23) — connect the optional RelayTransport (WebSocket
   * relay).  Independent of NKN; either can be on alone, or both.
   * sendToPeer() honours `transportMode` to pick which one routes
   * outbound traffic; both transports always feed the same
   * onPeerMessage receive handler.
   *
   * @param {object} callOpts
   * @param {string} callOpts.relayUrl  ws:// or wss:// URL
   */
  /**
   * Resolve once the transport's socket is genuinely open, or after `ms` — whichever comes first.
   * Never rejects: a relay that is slow (or down) leaves the caller to carry on with whatever other
   * transport it has, which is exactly the pre-existing behaviour.
   */
  async function waitForSocket(tx, ms) {
    if (!tx || tx.connected) return tx?.connected === true;
    const deadline = Date.now() + Math.max(0, ms);
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
      if (tx.connected) return true;
    }
    return tx.connected === true;
  }

  async function connectRelay(callOpts = {}) {
    const relayUrl = callOpts.relayUrl ?? opts.relayUrl;
    if (callOpts.onPeerMessage) onPeerMessageFn = callOpts.onPeerMessage;
    if (!relayUrl) {
      throw new Error(
        'createSecureAgent: connectRelay() called but no relayUrl provided.  ' +
        'Pass relayUrl at factory time (opts.relayUrl) or call-time ' +
        '(sa.relay.connect({relayUrl})).',
      );
    }
    // A plain ws address to a public host (stored before the wss rule, or handed over) is answered, not thrown, and the
    // socket the device is on now stays: the relay transport refuses to be made for it (`relayAddressRefusal`).
    if (relayAddressRefusal(relayUrl) === 'plain-on-public-host') {
      return { ...relayState, refused: { url: relayUrl, reason: 'plain-ws-public' } };
    }
    if (relayState.status === 'connected' || relayState.status === 'connecting') {
      // Same relay ⇒ the cheap no-op this has always been. A DIFFERENT one is a MOVE, and returning the old
      // state for it is how the in-app relay setting became inert: it saved, reported success, and left the
      // socket on the previous relay until the next start (2026-09-08). Leave the EXTRA relays alone — they
      // belong to the kringen that recorded them, not to this setting.
      if (relayState.url === relayUrl) return { ...relayState };
      await disconnectRelay();
    }
    relayState.status = 'connecting';
    relayState.url    = relayUrl;
    try {
      const box = {};
      const tx = new RelayTransport({
        identity,
        relayUrl,
        primaryDevice: () => primaryDevice() === true,
        admissionCode: admissionOf(relayUrl),
        onUndelivered: (info) => relayGaveUp(box.tx, info),
      });
      box.tx = tx;
      sayAdmission(tx);
      watchRelaySocket(tx);
      makeReceiveHandler(tx);
      // A send made before this socket opened was HELD — nothing could carry it, and no peer event
      // would ever flush it (presence flushes are per peer, on THEIR inbound). The socket opening is the
      // event that makes those holds sendable, so it flushes them; whatever still cannot route re-holds.
      // Same on every reconnect. Found 2026-09-13: a fresh install that wrote to its seeded contact in
      // its first second parked the message until the contact happened to speak first.
      tx.on('connect', () => { connectivityRestored().catch(() => { /* re-hold handled inside */ }); });
      await tx.connect();
      // `connect()` only REQUESTS the socket — it deliberately does not await it, so that
      // `agent.start()` never blocks on a relay that may be unreachable. That is right for boot and
      // wrong for everyone else, because it left two facts disagreeing: `status` said 'connected' the
      // instant connect() returned, while `canReach()` (which reads the actual socket) still said no.
      //
      // Routing believes `canReach`, so it correctly skipped the relay — and callers believed `status`,
      // so they thought they were on it. On hardware that combination cost 15 seconds per join: the
      // dial reported success, the redeem was routed over NKN because the relay was not open YET, it
      // burned the full HI timeout, and only then failed over to the relay that had come up in the
      // meantime and answered instantly (S4, 2026-07-29).
      //
      // So: a caller that is about to SEND can ask to wait for the socket. Opt-in, because the
      // non-blocking default is right for boot — `agent.start()` must not stall behind a relay that may
      // be unreachable — and wrong only for callers who need the relay usable on the next line.
      // Bounded either way; the transport reconnects on its own regardless.
      if (callOpts.awaitReady === true) await waitForSocket(tx, relayReadyTimeoutMs);
      relayTransport     = tx;
      relayState.status  = 'connected';
      relayState.address = tx.address;
      relayState.error   = null;
      routing.addTransport('relay', tx);   // T2 — register for router-based selection ('both' mode)
      // Same NOTE as connectPeer: don't agent.addTransport here;
      // sendToPeer routes via relayTransport directly.
      if (auditAutoLog) audit('relay.connect', relayUrl);
      return { ...relayState };
    } catch (err) {
      relayState.status = 'error';
      relayState.error  = err?.message ?? String(err);
      throw err;
    }
  }

  /**
   * T5.2a — register ANY transport into the secure-mesh: apply the security layer
   * (`makeReceiveHandler` — sign/encrypt + mute + bilateral-HI + circle-override +
   * onPeerMessage), optionally connect it, and register it with the UNIFIED router
   * (`routing.addTransport`, which T5.1 made the same as `agent.routing`). This is
   * the one seam every non-NKN/relay transport flows through — `mdns`/`ble` built
   * + injected by the RN app (the secure-agent stays platform-neutral), `rendezvous`
   * by `enableSecureRendezvous`. We deliberately do NOT use `agent.addTransport`
   * (it re-wraps `useSecurityLayer` + `setReceiveHandler(_dispatch)` on a started
   * agent, which would CLOBBER makeReceiveHandler's secure receive wiring).
   *
   * @param {string} name  — a `TRANSPORT_PRIORITY` name ('mdns'|'ble'|'rendezvous'|…)
   * @param {object} tx     — an already-constructed Transport-shaped object
   * @param {{connect?:boolean}} [o]
   * @returns {Promise<object>} the transport
   */
  /** name → the `peer-discovered` listener `addSecureTransport` installed (removed with the transport). */
  const recoveryListeners = new Map();
  async function addSecureTransport(name, tx, { connect = true } = {}) {
    if (!name || !tx) throw new Error('addSecureTransport: name + transport required');
    makeReceiveHandler(tx);                                   // secure receive wiring (NOT agent.addTransport)
    if (connect && typeof tx.connect === 'function') await tx.connect();
    routing.addTransport(name, tx);                           // unified router selects among all transports
    extraTransports.set(name, tx);
    // A transport that rediscovers a peer (mDNS: the peer is back on the LAN) lifts the penalty a failed send left on
    // it, so the peer is routed there again at once — not after the degraded window, while the relay carries it.
    if (typeof tx.on === 'function') {
      const onFound = (peer) => { try { if (peer) routing.onTransportRecovered?.(peer, name); } catch { /* defensive */ } };
      tx.on('peer-discovered', onFound);
      recoveryListeners.set(name, onFound);
    }
    if (transportMode === 'nkn' || transportMode === 'relay') transportMode = 'both';  // let the router pick
    if (auditAutoLog) audit('transport.add', name);
    return tx;
  }

  async function removeSecureTransport(name) {
    const tx = extraTransports.get(name);
    if (tx) {
      const onFound = recoveryListeners.get(name);
      if (onFound) { try { tx.off?.('peer-discovered', onFound); } catch { /* defensive */ } recoveryListeners.delete(name); }
      try { await tx.disconnect?.(); } catch { /* swallow */ }
      try { routing.removeTransport(name); } catch { /* defensive */ }
      extraTransports.delete(name);
      contactOnlyRelays.delete(tx);
      sayRelaysChanged();
    }
  }

  /**
   * T5.2b — wire WebRTC RENDEZVOUS (direct DataChannel) into the secure-mesh, reusing the
   * core `RendezvousTransport` (signalled over an already-connected transport — peer/relay).
   * It registers via `addSecureTransport` (security-wrapped on the unified router), and pins
   * the direct route the moment a DataChannel opens (`RendezvousTransport.canReach` is true only
   * for peers with an open channel, so the router naturally prefers it once up).
   *
   * Browser: works on the native `RTCPeerConnection`. RN: pass `rtcLib` (react-native-webrtc).
   * Node: `connect()` works (registers the signalling listener); `upgradeToRendezvous` needs an rtcLib.
   *
   * T5.2c — AUTO-upgrade: by default (`auto:true`) the data path moves onto a direct WebRTC
   * DataChannel the moment a peer's hello advertises `capabilities.rendezvous`, with no manual
   * `upgradeToRendezvous` call. Two halves, mirroring core `Agent.enableRendezvous({auto})` but
   * driving the SECURE path (the secure-agent builds `rdv` directly rather than via core's
   * `enableRendezvous`, so neither half happens for free):
   *   1. set `agent._rendezvousEnabled` so `_snapshot(agent)` advertises `rendezvous:true` in our
   *      HI capabilities → the OTHER peer upgrades toward us;
   *   2. listen on the core agent's capability-bearing `'peer'` event (protocol/hello.js) and
   *      upgrade toward any peer that advertises the flag.
   *
   * @param {{signalingTransport?:object, rtcLib?:object, iceServers?:Array, auto?:boolean}} [o]
   * @returns {Promise<RendezvousTransport>}
   */
  async function enableSecureRendezvous({ signalingTransport, rtcLib, iceServers, auto = true } = {}) {
    if (extraTransports.has('rendezvous')) return extraTransports.get('rendezvous');
    const sig = signalingTransport ?? peerTransport ?? relayTransport;
    if (!sig) throw new Error('enableSecureRendezvous: a connected signalingTransport (peer/relay) is required first');
    const rdv = new RendezvousTransport({ signalingTransport: sig, identity, rtcLib, iceServers });
    // Pin/unpin the direct WebRTC route as the channel opens/closes (wire BEFORE connect so no event is missed).
    rdv.on('peer-connected',    (p) => { try { routing.setPreferredTransport(p, 'rendezvous'); } catch { /* defensive */ } });
    rdv.on('peer-disconnected', (p) => { try { routing.clearPreferredTransport(p); } catch { /* defensive */ } });
    await addSecureTransport('rendezvous', rdv);   // makeReceiveHandler + connect + routing.addTransport

    // T5.2c (1) — advertise the capability so peers auto-upgrade toward us. _snapshot(agent)
    // reads this flag into the HI `capabilities.rendezvous` field.
    agent._rendezvousEnabled = true;

    // T5.2c (2) — auto-upgrade toward a peer the instant its hello advertises rendezvous. The
    // early-return above guarantees this listener is bound at most once. Best-effort: a failed
    // upgrade (e.g. no rtcLib on this side) never bubbles — the router keeps using the
    // signalling transport. (rdv.canReach is true only once a DataChannel opens, so the router
    // naturally prefers the direct route after `peer-connected` pins it.)
    if (auto) {
      agent.on('peer', async ({ address, capabilities }) => {
        if (!capabilities?.rendezvous) return;
        if (rdv.hasOpenChannelTo?.(address)) return;     // already direct
        try { await upgradeToRendezvous(address); }
        catch (err) { try { agent.emit('rendezvous-failed', { peer: address, error: err }); } catch { /* defensive */ } }
      });
    }
    return rdv;
  }

  /** T5.2b — move the data path for `peerAddress` onto a direct WebRTC DataChannel (needs an rtcLib). */
  async function upgradeToRendezvous(peerAddress, timeout) {
    const rdv = extraTransports.get('rendezvous');
    if (!rdv) throw new Error('upgradeToRendezvous: enableSecureRendezvous() not called');
    return rdv.connectToPeer(peerAddress, timeout);
  }

  async function disconnectRelay() {
    if (relayTransport) {
      try { await relayTransport.disconnect(); } catch { /* swallow */ }
      try { agent.removeTransport?.('relay'); } catch { /* defensive */ }
      try { routing.removeTransport('relay'); } catch { /* defensive */ }   // T2 — deregister from the router
      relayTransport = null;
      sayRelaysChanged();
    }
    relayState.status = 'idle';
    relayState.address = null;
    relayState.url = null;
    relayState.error = null;
  }

  // ── More than one relay (2026-09-08) ───────────────────────────────────────────────────────────
  // `sa.relay` is the PRIMARY relay — this device's own default. A device is ALSO on every relay a circle
  // it is in rides (the circle's invite named it; the app recorded it as a connection point). Each of
  // those is one more RelayTransport, wrapped by the same receive handler and registered with the router
  // under `relay:<url>`, beside the primary. A circle-scoped send (`scope.points`) then lands on the relay
  // whose url the circle recorded — `route()` walks the primary, the extras, then NKN. An UNSCOPED send
  // (a DM, a first contact) still rides the primary: the router's name table only knows 'relay', and
  // choosing among relays for a bare address needs the map of which circles the contact shares, which the
  // app does not hand down yet. `transportMode` is left alone on purpose — adding a relay must not flip a
  // relay-only device into 'both' (that is what `addSecureTransport` does for mdns/ble, and it would route
  // unscoped sends through the shared strategy instead of the pinned relay).
  const RELAY_NAME_PREFIX = 'relay:';
  // A RELAY THIS DEVICE IS BESIDE FOR ONE CONTACT ONLY (their card named it; the person did not choose it and no circle
  // rides it). It is a stranger's choice of server, so it carries what is addressed THERE and nothing else: a send whose
  // scope names its point. No message that names no route is tried on it, the router never picks it, and the host
  // registers no further address of the person on it. `forOneContactOnly` is the ONE reading (the sweep, the scoped
  // route, the router's pick, and `relays.list()`'s `contactOnly` the host's registrations read). The mark falls when
  // the same relay is added without it: the person took the point up, or a circle of theirs rides it.
  const contactOnlyRelays = new Set();   // of transports
  const forOneContactOnly = (tx) => !!tx && contactOnlyRelays.has(tx);
  const relayNameFor = (url) => `${RELAY_NAME_PREFIX}${url}`;
  function relayEntry(url, tx, primary, socketIdentity = identity) {
    return {
      url,
      primary,
      identity: socketIdentity?.pubKey ?? null,
      get contactOnly() { return forOneContactOnly(tx); },
      get connected() { return tx?.connected === true; },
      // The alias half of the transport port, per relay — what the host's per-circle address registration
      // needs, scoped to the circles that ride THIS relay (the relay-diversity rule lives in the caller).
      port: {
        get supportsAliases() { return tx?.supportsAliases ?? false; },
        get addresses()       { return tx?.addresses ?? []; },
        /** For a diagnosis line: the addresses this socket asked the relay for, and which it acked. */
        get registrations()   { return tx?.registrations ?? null; },
        addAddress:    (a, o) => (tx
          ? Promise.resolve(tx.addAddress(a, o)).then((r) => {
            // a persona's circle address on its own socket: what it held for that circle can go out now, signed as it
            if (r?.ok !== false && socketIdentity && socketIdentity.pubKey !== identity.pubKey) flushHeldOf(socketIdentity.pubKey).catch(() => {});
            return r;
          })
          : Promise.resolve({ ok: false, reason: 'not-connected' })),
        removeAddress: (a) => { try { tx?.removeAddress(a); } catch { /* best-effort */ } },
        /** A new connection with only the addresses still ours: what was removed gives its place at the relay back. */
        renew:         async () => { try { return (await tx?.renewSocket?.()) === true; } catch { return false; } },
      },
    };
  }
  function hasRelay(url) {
    return (!!relayTransport && relayState.url === url) || extraTransports.has(relayNameFor(url));
  }
  async function addRelay(url, { awaitReady = false, identity: socketIdentity = null, forContact = false } = {}) {
    if (typeof url !== 'string' || !url) throw new Error('relays.add: url required');
    // A stored plain ws address to a public host is skipped with its reason, for the default and a persona alike; no
    // socket is made (the transport would refuse) and the caller's other relays go on.
    if (relayAddressRefusal(url) === 'plain-on-public-host') {
      return { ...relayEntry(url, null, false, socketIdentity ?? identity), ok: false, reason: 'plain-ws-public' };
    }
    if (socketIdentity && socketIdentity.pubKey !== identity.pubKey) return addPersonaRelay(url, socketIdentity, { awaitReady });
    if (relayTransport && relayState.url === url) {
      if (awaitReady) await waitForSocket(relayTransport, relayReadyTimeoutMs);
      return relayEntry(url, relayTransport, true);
    }
    const name = relayNameFor(url);
    const have = extraTransports.get(name);
    if (have) {
      if (!forContact) contactOnlyRelays.delete(have);   // asked for as one of the person's own: no longer a card's only
      if (awaitReady) await waitForSocket(have, relayReadyTimeoutMs);
      return relayEntry(url, have, false);
    }
    const box = {};
    const tx = new RelayTransport({
      identity,
      relayUrl: url,
      primaryDevice: () => primaryDevice() === true,
      admissionCode: admissionOf(url),
      onUndelivered: (info) => relayGaveUp(box.tx, info),
    });
    box.tx = tx;
    sayAdmission(tx);
    watchRelaySocket(tx);
    if (forContact) contactOnlyRelays.add(tx);   // before the socket opens: nothing may take it for one of the person's own
    makeReceiveHandler(tx);                 // the secure receive wiring — same as the primary
    await tx.connect();                     // requests the socket; never blocks boot (see connectRelay)
    routing.addTransport(name, tx);
    extraTransports.set(name, tx);
    if (auditAutoLog) audit('relay.add', url);
    if (awaitReady) await waitForSocket(tx, relayReadyTimeoutMs);
    return relayEntry(url, tx, false);
  }
  /** A persona's own socket on `url`: its identity is the socket's, it receives into this agent, it never joins the router. */
  async function addPersonaRelay(url, socketIdentity, { awaitReady = false } = {}) {
    const key = `${url}@${socketIdentity.pubKey}`;
    const have = personaTransports.get(key);
    if (have) {
      if (awaitReady) await waitForSocket(have.tx, relayReadyTimeoutMs);
      return relayEntry(url, have.tx, false, socketIdentity);
    }
    const tx = new RelayTransport({
      identity: socketIdentity,
      relayUrl: url,
      primaryDevice: () => false,
      admissionCode: admissionOf(url),
      onUndelivered: (info) => relayGaveUp(null, info),
    });
    sayAdmission(tx);
    watchRelaySocket(tx);
    makeReceiveHandler(tx);                 // inbound for the persona lands in this one agent
    // what the persona could not send while it had no socket goes out now, on this socket (`resendHeld` keeps a
    // persona's held message on that persona's sockets) — as the primary socket's connect does for the default's
    // a persona socket's connect clears ALL not-yet clocks, not only those of this persona's sends: the clocks are per
    // address, not per sender, and this device having a connection again says nothing about any peer (`connectivityRestored`)
    tx.on?.('connect', () => { notYetAttemptAt.clear(); flushHeldOf(socketIdentity.pubKey).catch(() => { /* re-hold handled inside */ }); });
    await tx.connect();
    personaTransports.set(key, { url, identity: socketIdentity, tx });
    if (auditAutoLog) audit('relay.add.persona', url);
    if (awaitReady) await waitForSocket(tx, relayReadyTimeoutMs);
    return relayEntry(url, tx, false, socketIdentity);
  }
  async function removeRelay(url, { identity: who = null } = {}) {
    // a persona's own socket on `url` — closed and forgotten; the default's sockets are not touched
    if (who && who !== identity.pubKey) {
      const key = `${url}@${who}`;
      const have = personaTransports.get(key);
      if (!have) return;
      personaTransports.delete(key);
      try { await have.tx.disconnect?.(); } catch { /* defensive */ }
      if (auditAutoLog) audit('relay.remove.persona', url);
      return;
    }
    if (relayTransport && relayState.url === url) { await disconnectRelay(); return; }
    await removeSecureTransport(relayNameFor(url));
  }
  /**
   * Every relay socket this device holds, primary first — the candidates for a message that names none.
   *
   * A circle-scoped message carries its relay in the scope, because the alias it is addressed to was
   * registered there. A DM and a receipt carry no circle, so nothing names a relay — and a relay socket
   * cannot answer the question either: `RelayTransport.canReach` returns `connected`, not "that address
   * is registered with me". Only the relay knows, and the sender has no way to ask.
   *
   * So the send tries them, rather than picking one and hoping. See `_sendWithFailover`.
   */
  /**
   * The relays a message that names no route is tried on, in order: the one the peer last spoke to us on first (where
   * they are), then the primary, then the others as added. Without the first, a relay that holds the handshake already
   * takes the message for a peer who is not on it (the handshake cache is shared between relays).
   */
  /** The transport this peer last spoke to us on: by the address sent to, else any address of the same peer (they may
   *  speak from their canonical key and be sent to at a per-circle alias, or the other way round). Null: not heard. */
  function heardFrom(addr) {
    if (!addr) return null;
    const direct = heardOn.get(addr);
    if (direct) return direct;
    for (const a of addressesOfIdentity(addr)) { const tx = heardOn.get(a); if (tx) return tx; }
    return null;
  }
  function relaySweep(addr = null) {
    const out = [];
    if (relayTransport) out.push({ name: 'relay', transport: relayTransport });
    for (const [name, tx] of extraTransports) {
      if (name.startsWith(RELAY_NAME_PREFIX) && !forOneContactOnly(tx)) out.push({ name, transport: tx });
    }
    const theirs = heardFrom(addr);
    const ordered = theirs ? [...out.filter((e) => e.transport === theirs), ...out.filter((e) => e.transport !== theirs)] : out;
    return ordered.filter(({ transport }) => (typeof transport?.canReach !== 'function' || transport.canReach() !== false));
  }

  function listRelays({ identity: who = null } = {}) {
    // a persona's sockets, when asked for one; the default's otherwise (every existing caller)
    if (who && who !== identity.pubKey) {
      return [...personaTransports.values()].filter((e) => e.identity.pubKey === who).map((e) => relayEntry(e.url, e.tx, false, e.identity));
    }
    const out = [];
    if (relayTransport) out.push(relayEntry(relayState.url, relayTransport, true));
    for (const [name, tx] of extraTransports) {
      if (name.startsWith(RELAY_NAME_PREFIX)) out.push(relayEntry(name.slice(RELAY_NAME_PREFIX.length), tx, false));
    }
    return out;
  }

  function setTransportMode(mode) {
    if (mode !== 'nkn' && mode !== 'relay' && mode !== 'both') {
      throw new Error(`setTransportMode: invalid mode "${mode}"; expected nkn|relay|both`);
    }
    transportMode = mode;
  }

  /**
   * Send an envelope to a peer.  Auto-HI on first contact so the
   * peer registers our pubKey + can decrypt the subsequent payload.
   *
   * Bilateral HI race fix (2026-05-23): the OW encrypt needs the
   * PEER's pubKey at our SecurityLayer.  We get it via their HI
   * envelope back to us — which is asynchronous.  Without waiting,
   * the first send to a never-contacted peer fails with
   * "No pubKey registered for recipient".  Solution: after sending
   * our HI, poll agent.security.getPeerKey(addr) for up to
   * `firstSendTimeoutMs` (default 5s) so the peer's bilateral HI
   * has time to arrive.  Subsequent sends to the same peer skip
   * the wait (helloedPeers cache).
   *
   * `firstSendTimeoutMs` opt at factory time lets transport-heavy
   * apps (RN, slow networks) extend the wait; set to 0 to opt out
   * (fall back to old eager-send behaviour).
   */
  /**
   * Phase-2 · Piece-1 (C1) — THE ONE routing owner for the secure send
   * path.  Folds the old `pickTransport` (which returned only a transport
   * and never surfaced the name) into a single selector that resolves a
   * complete `{ name, transport, address }` route over the SHARED
   * `RoutingStrategy` — the same instance the core Agent routes over
   * (T5.1).  The name is what makes real failover possible: it lets the
   * failover loop drive `routing.onTransportFailure(peer, name)` so the
   * degraded transport is skipped on the re-`route` (see `_sendWithFailover`).
   *
   *   'nkn'   — NknTransport only (explicit pin; no failover alternative)
   *   'relay' — RelayTransport only (explicit pin; no failover alternative)
   *   'both'  — the RoutingStrategy picks the BEST reachable, NON-DEGRADED
   *             route by canonical priority + latency; NKN is the always-on
   *             bottom tier, so a dead relay socket falls to NKN on re-route.
   *
   * `address` comes from Phase-1's per-transport address map
   * (`PeerGraph.addressesOf`, keyed by transport name) when a PeerGraph is
   * wired on the router; otherwise it degrades to the caller-supplied `addr`
   * (secure-agent does not populate a PeerGraph today, so this is inert —
   * `address === addr` — until one is wired, matching current behaviour).
   *
   * @param {string} addr  — the peer's canonical / wire address
   * @returns {Promise<{ name: string, transport: object, address: string }|null>}
   */
  /**
   * SCOPED routing — the constraint a circle's traffic carries with it.
   *
   * Routing is otherwise per-PERSON: `selectTransport(peerId)` picks the best transport for a peer from
   * one global priority list, with no idea which circle the traffic belongs to. That is the defect this
   * closes — circle content would ride whatever won for that peer, including transports the circle does
   * not live on, where its per-circle address means nothing.
   *
   * The scope arrives as **connection points** (urls), never as a circle id or a transport name: the app
   * owns points, this layer owns transports, and neither has to learn the other's vocabulary.
   *
   *   • `points` — the circle's own points. Empty ⇒ the deployment default (an unconfigured circle must
   *     mean "the default", never "nowhere"). A transport with no url cannot contradict a point, so it
   *     stays eligible.
   *   • `requireAliasCapable` — the user's address-fallback setting, inverted. With the fallback OFF we
   *     will not route a circle over a transport that cannot carry per-circle addressing, because doing
   *     so silently strips member-level unlinkability. With it ON the user has accepted that trade
   *     knowingly (this is what makes an NKN circle work — see NOTE-circle-scoped-routing.md).
   *
   * No eligible transport returns null, which the caller turns into a hold. That is honest — and it must
   * be made VISIBLE by the caller rather than left as silent holding.
   */
  function eligibleUnderScope(transport, scope) {
    return whyUnderScope(transport, scope) === 'ok';
  }
  /** Why a transport is (not) eligible under a scope: 'ok' · 'no-aliases' · 'point-mismatch' · 'contact-only' (a relay
   *  held for one contact, under a scope that does not name its point). Points compare by
   *  `pointKey`, never as raw strings: one relay reaches us under several spellings, and a raw comparison made a
   *  circle's traffic skip its own relay. */
  function whyUnderScope(transport, scope) {
    if (!transport) return 'absent';
    if (scope?.requireAliasCapable && transport.supportsAliases !== true) return 'no-aliases';
    const points = Array.isArray(scope?.points) ? scope.points.map(pointKey).filter(Boolean) : [];
    const url = typeof transport.url === 'string' && transport.url ? pointKey(transport.url) : null;
    if (forOneContactOnly(transport) && !(url && points.includes(url))) return 'contact-only';
    if (points.length === 0) return 'ok';
    return !url || points.includes(url) ? 'ok' : 'point-mismatch';
  }
  /** A transport's KIND for a record a person may read: never its name when the name carries a url. */
  function kindOf(transport, name = null) {
    if (transport && transport === relayTransport) return 'relay';
    if (transport && (transport === peerTransport || [...personaNkn.values()].some((e) => e.tx === transport))) return 'nkn';
    const n = name ?? [...extraTransports.entries()].find(([, t]) => t === transport)?.[0] ?? null;
    if (typeof n !== 'string' || !n) return 'other';
    if (n.startsWith('nkn@')) return 'nkn';                    // a persona's own NKN client (sendAsPersona)
    if (n.startsWith(RELAY_NAME_PREFIX) || (transport && typeof transport.url === 'string' && transport.url)) return 'relay';
    return /^[a-z][a-z0-9-]{0,15}$/i.test(n) ? n.toLowerCase() : 'other';
  }
  /**
   * THE ROUTE DECISION, DESCRIBED — what `route` would choose for `addr` under `scope`, and why each candidate was or
   * was not eligible, without sending. By transport KIND and short codes only (no address, no url), so the app's
   * send gate can write it into a log a person may hand over: every failure then names its branch.
   *
   * @returns {Promise<{scoped: boolean, chosen: string|null, candidates: Array<{kind: string, eligible: boolean, why: string, reach: boolean}>}>}
   */
  async function explainRoute(addr, scope = null) {
    const reachable = (t) => (typeof t?.canReach !== 'function' ? true : t.canReach(addr) === true);
    const candidates = [relayTransport, ...extraTransports.values(), peerTransport].filter(Boolean).map((t) => {
      const why = scope ? whyUnderScope(t, scope) : 'ok';
      return { kind: kindOf(t), eligible: why === 'ok', why, reach: reachable(t) };
    });
    let chosen = null;
    try {
      const sel = await route(addr, scope);
      chosen = sel ? kindOf(sel.transport, sel.name) : null;
    } catch { chosen = null; }
    return { scoped: !!scope, chosen, candidates };
  }

  async function route(addr, scope = null) {
    if (scope) {
      // The scope NARROWS the candidate set; it does not replace route selection. Reachability still
      // decides — otherwise an offline peer looks routable (their transport is not ours), the send goes
      // nowhere, and the hold-forward rung never engages. Priority: the relay the circle rides, then
      // anything else registered, then NKN last (reachable here only when the user accepted the fallback).
      const reachable = (t) => (typeof t.canReach !== 'function' ? true : t.canReach(addr) === true);
      const candidates = [relayTransport, ...extraTransports.values(), peerTransport].filter(Boolean);
      // Several may be eligible (a circle on two points): the one this member last spoke to us on is where they are. A
      // relay socket's `canReach` says only that it is connected, so the first eligible one is a guess.
      const eligible = candidates.filter((t) => eligibleUnderScope(t, scope) && reachable(t));
      const theirs = heardFrom(addr);
      const pick = eligible.find((t) => t === theirs) ?? eligible[0];
      if (!pick) return null;
      const name = pick === relayTransport ? 'relay'
        : pick === peerTransport ? 'nkn'
        : ([...extraTransports.entries()].find(([, t]) => t === pick)?.[0] ?? 'relay');
      // A transport that cannot carry per-circle addresses is only eligible here because the user
      // accepted the address fallback. "Fallback" means exactly this: the bytes go to the PERSON's own
      // address on that transport (the identity the roster bound the alias to); the envelope stays
      // sealed to the alias, so what the recipient opens is unchanged. Aiming an alias-blind transport
      // at the alias itself sends the message into the void — and NKN reports that as delivered.
      const target = pick.supportsAliases === true ? addr : (peerIdentityOf.get(addr) ?? addr);
      if (target !== addr && typeof console !== 'undefined') {
        console.info(`[secure-agent] "${name}" cannot carry per-circle addresses — under the accepted fallback, `
          + `${String(addr).slice(0, 16)}… goes to the person's own address ${String(target).slice(0, 16)}…`);
      } else if (pick.supportsAliases !== true && typeof console !== 'undefined') {
        // Said as what it is: this device holds no person identity FOR THIS ADDRESS (no roster bound it here). It is
        // not a claim about the address itself; a person's own key reads the same way, and the old wording ("no
        // identity is bound") sent a diagnosis after a mapping that was never missing.
        console.warn(`[secure-agent] "${name}" cannot carry per-circle addresses, and this device knows no person `
          + `behind ${String(addr).slice(0, 16)}… to send to instead; sending to that address as given, which may reach nobody`);
      }
      return { name, transport: pick, address: await addressFor(target, name) };
    }
    return routeUnscoped(addr);
  }

  async function routeUnscoped(addr) {
    // Explicit pin — respect a user-chosen single transport (no alternative
    // to fail over to; the failover loop degrades to a single attempt).
    if (transportMode === 'nkn') {
      return peerTransport
        ? { name: 'nkn', transport: peerTransport, address: await addressFor(addr, 'nkn') }
        : null;
    }
    if (transportMode === 'relay') {
      return relayTransport
        ? { name: 'relay', transport: relayTransport, address: await addressFor(addr, 'relay') }
        : null;
    }
    // 'both' (auto) — let the shared RoutingStrategy pick the best reachable,
    // non-degraded route for this peer (canonical priority + reachability).
    if (addr) {
      try {
        const sel = await routing.selectTransport(addr);
        if (sel?.transport && !forOneContactOnly(sel.transport)) {
          return { name: sel.name, transport: sel.transport, address: await addressFor(addr, sel.name) };
        }
      } catch { /* fall through to the static fallback */ }
    }
    // Static fallback when the router can't decide — which is the FIRST-CONTACT case: a peer we have
    // never spoken to has no PeerGraph entry and no latency history, so the strategy has nothing to go on.
    // It therefore runs far more often than "can't decide" suggests, and it must agree with the canonical
    // order rather than invent its own.
    //
    // It used to hardcode "prefer NKN then relay", which is backwards: `TRANSPORT_PRIORITY` ranks relay
    // ABOVE nkn. On hardware that cost 15 seconds per first contact — a join's redeem went out over NKN,
    // waited for the full HI timeout, and only then failed over to the relay that was up the whole time
    // and answered immediately (S4, 2026-07-29). Slow enough that people conclude the join is broken.
    for (const name of TRANSPORT_PRIORITY) {
      const t = name === 'relay' ? relayTransport
        : name === 'nkn' ? peerTransport
        : extraTransports.get(name);
      if (t) return { name, transport: t, address: await addressFor(addr, name) };
    }
    return null;
  }

  /**
   * Resolve the transport-appropriate wire address for `peerId` on the
   * transport named `name`, from Phase-1's `PeerGraph.addressesOf` map.
   * Falls back to `peerId` itself when no PeerGraph is wired on the router
   * or it has no per-transport address recorded — which is the case for
   * secure-agent today, so this never changes the observable address.
   */
  async function addressFor(peerId, name) {
    const pg = routing.peerGraph;
    if (pg && typeof pg.addressesOf === 'function') {
      try {
        const map = await pg.addressesOf(peerId);
        if (map && typeof map[name] === 'string' && map[name]) return map[name];
      } catch { /* fall through to peerId */ }
    }
    return peerId;
  }

  /**
   * The same for a send of a second persona (`owner`, its key): only what the graph answers for THAT self
   * (`addressesForSelf`). A graph that cannot tell whose an address is gives none, and the send keeps the id it was given:
   * writing to an address another persona learned would show the receiver that the two are one person.
   */
  async function addressForSelf(peerId, name, owner) {
    try {
      const at = (await routing.peerGraph?.addressesForSelf?.(peerId, owner))?.[name];
      if (typeof at === 'string' && at) return at;
    } catch { /* fall through to peerId */ }
    return peerId;
  }

  /**
   * Backward-compat shim: the pre-fold `pickTransport(addr)` returned just
   * the transport.  Kept as a thin wrapper over `route` so any incidental
   * caller keeps working; the send path now uses `route` directly.
   */
  async function pickTransport(addr) {
    return (await route(addr))?.transport ?? null;
  }

  /**
   * Public sendToPeer wraps the inner _sendToPeerOnce with retry-on-
   * handshake-error so first-contact sends survive races between
   * sendHello + the peer's reciprocal HI.  Callers no longer need
   * application-layer retry wrappers.
   *
   * Default policy: 2 retries with 3s + 5s backoff (~8s total).
   * Override via `opts.retryDelays: number[]` per-call (e.g. `[]`
   * to disable retry).  Non-handshake errors throw immediately.
   *
   * Triggered by 2026-05-24 basis user reports of:
   *   - "No pubKey registered for recipient … — send HI first"
   *   - "did not respond with HI within 5000ms"
   * Both surface because HI is asynchronous + the very first send
   * to a fresh peer races the handshake.
   */
  async function sendToPeer(addr, payload, opts = {}) {
    // `requireSendAs`: a send that may ONLY speak as `sendAs` (a Nearby room key) is refused outright when no identity
    // is registered for it: never held (a room message does not outlive the visit), never the canonical identity.
    if (opts?.requireSendAs === true) {
      const as = typeof opts?.sendAs === 'string' && opts.sendAs ? opts.sendAs : null;
      if (!as || typeof agent.security?.selfIdentityFor !== 'function' || !agent.security.selfIdentityFor(as)) {
        throw Object.assign(new Error('secure-agent: refused, no identity is registered for the address this send must speak as'),
          { code: 'SEND_AS_UNREGISTERED' });
      }
    }
    // Every other send that names WHO speaks (`sendAs`, an address of ours) and has no identity behind it is held (when
    // the caller asked to hold) or refused: never signed with the canonical identity instead, which would hand the
    // circle and the relay the person's main key, the one link a per-circle address exists to withhold.
    {
      const as = typeof opts?.sendAs === 'string' && opts.sendAs ? opts.sendAs : null;
      if (speaksAsUnregistered(opts)) {
        if (wantsHold(opts)) return enqueueHold(addr, payload, opts, 'send-as-unregistered');   // held at once: its number is now's
        throw Object.assign(new Error(`secure-agent: refused, no identity is registered for ${String(as).slice(0, 16)}… (the address this send must speak as)`),
          { code: 'SEND_AS_UNREGISTERED' });
      }
    }
    // A send that speaks as a PERSONA's address leaves on that persona's own sockets — never the default's routes.
    const owner = (typeof opts?.sendAs === 'string' && selfOwners.get(opts.sendAs)) || null;
    const order = wantsHold(opts) ? ++sendOrder : null;   // its place in the hold, should it be held (`inCallOrder`)
    if (owner) return sendAsPersona(addr, payload, opts, owner, order);
    await markOwnEcho(peerTransport?.address ?? null, addr, payload);   // the default persona's NKN is the router's
    // Delivery guarantee — hold-forward. When the caller opts in, a peer we
    // can't reach right now enqueues locally and returns "held" instead of
    // erroring; a later presence signal flushes it. Two triggers:
    //   1. PROACTIVE — no connected transport reports it can reach the peer
    //      (route() === null), so hold up front and skip the multi-second HI
    //      wait for a peer we already know is offline.
    //   2. REACTIVE — a real transport (NKN/relay canReach is address-agnostic,
    //      so offline surfaces only as a send failure) throws a transport-class
    //      error after failover → hold rather than propagate. An application
    //      refusal (muted / not permitted) still throws — a resend can't fix it.
    if (wantsHold(opts)) {
      // What the previous run left is read first: its held messages were asked before this one, and its verdicts (an
      // address written off, one seen alive) are what the steps below judge by.
      if (outboxWait) await outboxWait;
      // 0. GIVEN UP — this address has failed delivery `holdMaxDeliveryFailures` times in a row with
      //    nothing since to suggest it is alive. Neither probe nor queue it: answer honestly and
      //    immediately. `{held:false, delivered:false}` is the shape the fan-out already reads as a
      //    per-recipient `not-delivered`, which the chat surfaces as a retryable failure — so the user
      //    is told, rather than the message joining a queue for a peer that no longer exists. A presence
      //    signal (or an inbound envelope) clears the count and the peer is tried again at once.
      if (isProbeSuppressed(addr)) {
        const msgId = payload?.msgId ?? payload?.id ?? payload?._id ?? null;
        return { held: false, delivered: false, msgId, reason: 'peer-unreachable' };
      }
      if (!(await hasLiveRoute(addr, opts?.scope ?? null))) {
        // WHY we are holding matters to the caller. "No route this circle may use" is a different fact
        // from "this peer is offline": the first is a standing property of the connection that will not
        // fix itself, and the product owes the user an explanation rather than silent holding.
        //
        // The scope is to blame only when an UNSCOPED route would have worked — i.e. the peer is
        // reachable in general and the circle's own narrowing is what stopped this send. This test read
        // `!hasLiveRoute(addr)` until 2026-07-29, which is the exact opposite, and swapped both labels:
        // an ordinary offline peer was reported as `no-eligible-route` (surfacing as `blocked`, which
        // offers the address-fallback trade — a trade that cannot help someone who is simply offline),
        // while a genuinely scoped-out send was held silently as `unreachable`, so the one offer that
        // WOULD have fixed it never appeared. Found by J-CS4/CS6/CS7.
        // …and "reachable in general" has to mean a transport that can reach them NOW: the unscoped
        // route under a pinned transport mode names that transport whether or not its socket is open,
        // so a send in the first second after boot — socket still opening — used to be labelled as
        // scoped out (an offer to accept the address fallback, which cannot help) instead of offline.
        const scopedOut = !!opts?.scope && await reachableUnscoped(addr);
        return enqueueHold(addr, payload, opts, scopedOut ? 'no-eligible-route' : 'unreachable', order);
      }
      // not yet seen alive and attempted within the interval: join the hold, no wire attempt (`notYetWaits`)
      if (notYetWaits(addr, opts?.sendAs)) return enqueueHold(addr, payload, opts, 'unreachable', order);
      // never ahead of what is held for this address as the same address of ours: that goes first (`heldStayAhead`), and
      // where it cannot go because the address does not answer, this send joins the hold behind it
      if (isSlot(opts) && await slotJoinsHold(addr, opts)) {
        const held = enqueueHold(addr, payload, opts, 'unreachable', order);
        kickSlotLane(addr, opts);
        return held;
      }
      const ahead = await heldStayAhead(addr, opts);
      if (ahead) return addressDidNotAnswer(addr, payload, opts, order, ahead);
      try {
        const result = notDeliveredThrows(await _sendWithHandshakeRetry(addr, payload, opts));
        const msgId = payload?.msgId ?? payload?.id ?? payload?._id ?? null;
        clearDeliveryFailures(addr);          // it answered — not a dead address
        flushSlotsBeside(addr, opts);
        return { held: false, delivered: true, msgId, result };
      } catch (err) {
        if (isApplicationError(err)) throw err;
        // A failure of the send's own terms (`failureOfTheAddress`) is held without counting against the address.
        if (!failureOfTheAddress(err)) return enqueueHold(addr, payload, opts, 'unreachable', order);
        return addressDidNotAnswer(addr, payload, opts, order);
      }
    }
    return _sendWithHandshakeRetry(addr, payload, opts);
  }
  /** A send that holds met an address that did not answer, after the route said yes: the only evidence we get that an
   *  address is dead rather than briefly offline, so it is what the give-up counter counts. Held, or given up on.
   *  `attempt`: the flush whose attempt it was (`heldStayAhead`); ONE failure per attempt, whoever waited for it, and none
   *  when its silence is no evidence about the address (`noEvidence`: it answered another address of ours meanwhile). */
  function addressDidNotAnswer(addr, payload, opts, order, attempt = null) {
    const counts = !attempt?.counted && !attempt?.noEvidence;
    if (attempt) attempt.counted = true;
    if (counts ? recordDeliveryFailure(addr) : isProbeSuppressed(addr)) {
      const msgId = payload?.msgId ?? payload?.id ?? payload?._id ?? null;
      if (counts && typeof console !== 'undefined') {
        console.warn(`[secure-agent] giving up on ${String(addr).slice(0, 16)}… after `
          + `${holdMaxDeliveryFailures} failed deliveries — not holding (a presence signal reinstates it)`);
      }
      return { held: false, delivered: false, msgId, reason: 'peer-unreachable' };
    }
    return enqueueHold(addr, payload, opts, 'unreachable', order);
  }

  /**
   * The first-contact-race retry loop around `_sendWithFailover`: retries only
   * on a HI-handshake error (the peer's reciprocal HI racing our first send),
   * with backoff, so callers don't need an application-layer retry wrapper.
   * Non-handshake errors propagate immediately.
   */
  async function _sendWithHandshakeRetry(addr, payload, opts = {}) {
    const delays = Array.isArray(opts.retryDelays) ? opts.retryDelays : [3000, 5000];
    let lastErr = null;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        return await _sendWithFailover(addr, payload, opts);
      } catch (err) {
        lastErr = err;
        const msg = String(err?.message ?? err);
        const isHandshake = /No pubKey registered|send HI first|did not respond with HI/i.test(msg);
        if (!isHandshake) throw err;
        if (attempt === delays.length) break;
        if (typeof console !== 'undefined') {
          console.info(`[secure-agent] HI race for ${String(addr).slice(0, 16)}…, retrying in ${delays[attempt]}ms (${attempt + 1}/${delays.length})`);
        }
        await new Promise((r) => setTimeout(r, delays[attempt]));
      }
    }
    throw lastErr;
  }

  /**
   * Phase-2 · Piece-1 (G4) — REAL failover around the send.
   *
   * The old path picked ONE transport and, if its send threw, the whole
   * operation errored — `routing.onTransportFailure` (defined on the shared
   * RoutingStrategy but never driven from here) did nothing, so "try relay,
   * else NKN" was never automatic on the real send path.  This wraps the
   * per-route send: on a TRANSPORT-CLASS error (a routing/connectivity
   * failure — NOT a skill/application error) it degrades the failed
   * transport via `routing.onTransportFailure(peer, name)`, re-`route`s
   * (which now skips the degraded transport and drops to the next tier —
   * NKN is the always-on bottom), and resends.  Bounded by an attempt
   * budget so a truly-unreachable peer doesn't spin: once the budget is
   * spent (or no fresh transport remains) the last error propagates, which
   * the outer `sendToPeer` handshake-retry — and ultimately the app's
   * hold/error path — takes over.
   *
   * Transport-class vs application error: this send path does only
   * transport work (HI handshake + one-way send), so EVERY error here is
   * treated as transport-class and eligible for re-route EXCEPT those
   * explicitly marked as application/skill errors (`isApplicationError`) —
   * e.g. a muted-peer refusal or a caller-tagged `SkillError`.  Those bubble
   * unchanged; re-routing a different transport would not fix them.
   *
   * @param {string} addr
   * @param {*}      payload
   * @param {object} [opts]  — `firstSendTimeoutMs`, `failoverBudget`
   */
  /**
   * Send as a persona: over each of its own sockets that the scope allows, in turn, until one delivers. No socket at all
   * is a TYPED refusal the agent can say ({reason: 'persona-no-connection'}) — never a send on another identity's
   * socket, which would show the relay that the two are one device (the very link a persona exists to prevent).
   */
  async function sendAsPersona(addr, payload, opts, owner, order = null) {
    // points compare by pointKey, as the general route does: one relay under two spellings is one point
    const points = Array.isArray(opts?.scope?.points) && opts.scope.points.length ? new Set(opts.scope.points.map(pointKey).filter(Boolean)) : null;
    // A send AS one of the persona's circle addresses goes out only on a socket that holds that address: on one that does
    // not, the relay would see the persona's own key speak into the circle (and the circle refuses it). None yet → held.
    const speaksAs = typeof opts?.sendAs === 'string' && opts.sendAs !== owner ? opts.sendAs : null;
    // A transport whose OWN address is the one spoken as (the LAN under a persona's room key) is that persona's socket
    // too, and the only one for that address: a room key never rides a relay.
    const lan = speaksAs
      ? [...extraTransports.entries()].filter(([, t]) => t?.address === speaksAs).map(([name, t]) => [name, { tx: t }])
      : [];
    // A LAN connection where this address of the persona was PROVEN to the peer (a whisper match: a sibling, a contact)
    // carries it first; the persona's own relay sockets after.
    const proven = speaksAs && !lan.length
      ? [...extraTransports.entries()]
        .filter(([, t]) => t?.address !== speaksAs && t?.holdsAddress?.(speaksAs) === true && t?.canReach?.(addr) === true)
        .map(([name, t]) => [name, { tx: t }])
      : [];
    const sockets = lan.length ? lan : [...proven, ...[...personaTransports.entries()]
      .filter(([, e]) => e.identity.pubKey === owner && (!points || points.has(pointKey(e.url))))
      .filter(([, e]) => !speaksAs || (e.tx.addresses ?? []).includes(speaksAs))];
    // The persona's own NKN client (open only while NKN is on for it) LAST, after its relays, as the router ranks relay
    // above NKN: an NKN send cannot tell whether the address is on NKN. Not for a send held to named relays, nor one
    // spoken as a circle address (a circle rides relays and pods); spoken as the client's OWN address (a hello answered
    // there), it is the one socket that holds it.
    // …nor one that must carry the circle address (`requireAliasCapable`), as the general route's `no-aliases` rule: NKN
    // speaks as its own native address, so a join asked over it would admit an address no circle traffic reaches.
    const nkn = personaNkn.get(owner);
    const nknScopedOut = !!nkn && opts?.scope?.requireAliasCapable === true;
    if (nkn && !nknScopedOut && !lan.length && !points && (!speaksAs || speaksAs === nkn.tx.address)) {
      // NKN reaches the peer at its own NKN address, never at its key: the one the
      // caller names (`nknAddr`, from the invite this persona answers), else the one THIS persona knows
      sockets.push([`nkn@${owner}`, { tx: nkn.tx, at: opts?.nknAddr ?? await addressForSelf(addr, 'nkn', owner) }]);
    }
    const msgId = payload?.msgId ?? payload?.id ?? payload?._id ?? null;
    await markOwnEcho(personaNkn.get(owner)?.tx?.address ?? null, addr, payload);
    // Not sendable now: held on hold-forward, exactly as the general persona's send would be — and every flush re-sends
    // it through `resendHeld`, which keeps it on this persona's own sockets.
    // The owner rides in the held entry: a restored outbox can flush before the personas register again, and a held
    // message whose owner is unknown at that moment must still never leave on the general persona's sockets.
    const holdOr = (r) => (wantsHold(opts) ? { ...enqueueHold(addr, payload, { ...opts, personaOwner: owner }, r.reason, order), persona: owner } : r);
    // the reason names a route that was there but could not carry the address, as the general route says it
    if (!sockets.length) return holdOr({ held: false, delivered: false, msgId, reason: nknScopedOut ? 'no-eligible-route' : 'persona-no-connection', persona: owner });
    // never ahead of what is held for this address, as the general send (`heldStayAhead`)
    if (wantsHold(opts) && isSlot(opts) && await slotJoinsHold(addr, opts)) {
      const held = holdOr({ held: false, delivered: false, msgId, reason: 'unreachable', persona: owner });
      kickSlotLane(addr, opts);
      return held;
    }
    if (wantsHold(opts) && await heldStayAhead(addr, opts)) return holdOr({ held: false, delivered: false, msgId, reason: 'persona-unreachable', persona: owner });
    let last = null;
    for (const [key, e] of sockets) {
      try {
        const r = await _sendOverRoute(addr, payload, { name: key, transport: e.tx, address: e.at ?? addr }, opts);
        if (r?.delivered !== false) {
          routeTaken(opts, e.tx, key);
          if (wantsHold(opts)) flushSlotsBeside(addr, opts);
          return { held: false, delivered: true, msgId, result: r };
        }
        last = { held: false, delivered: false, msgId, reason: r?.reason ?? 'not-delivered', persona: owner };
      } catch (err) {
        if (isApplicationError(err)) throw err;
        last = { held: false, delivered: false, msgId, reason: 'persona-unreachable', persona: owner, error: err?.message ?? String(err) };
      }
    }
    return holdOr(last);
  }

  /** Tell the caller which KIND of route carried its send (`opts.onRouteTaken`), so a record names the route TAKEN, not
   *  one recomputed beside the send. Called once, only when a transport took the message; never with a url. */
  function routeTaken(opts, transport, name) {
    if (typeof opts?.onRouteTaken !== 'function') return;
    try { opts.onRouteTaken(kindOf(transport, name)); } catch { /* the caller's record never breaks a send */ }
  }

  async function _sendWithFailover(addr, payload, opts = {}) {

    const budget = Math.max(1, Number.isInteger(opts.failoverBudget)
      ? opts.failoverBudget
      : FAILOVER_ATTEMPT_BUDGET);
    const tried  = new Set();
    let   lastErr = null;

    // ── A MESSAGE THAT NAMES NO RELAY, ON A DEVICE THAT HOLDS SEVERAL ─────────────────────────────
    //
    // `routeUnscoped` can only ever reach the PRIMARY relay and NKN: the extra relays are keyed by url
    // and never appear in `TRANSPORT_PRIORITY`, so a circle-less message could not take one at all. Two
    // people on different relays could talk inside a shared kring — the alias carries the route — and a
    // DM between them went nowhere. Measured 2026-09-10: `{delivered: false, held: true}`, held on a
    // device that was connected to the right relay the whole time.
    //
    // The ORDER (`relaySweep`): the relay the peer last spoke to us on first, then the primary, then the others as added
    // (a contact card does not carry the person's relays yet; what they last used is what this device knows).
    // Every relay is tried ONCE (a relay's taking a message says nothing about the peer, and where they last spoke may no
    // longer be theirs), never the primary again after the sweep; a relay they are not on keeps a copy until its TTL, and
    // its give-up is not reported while another relay still holds one (`relayGaveUp`). A wrong relay costs one send
    // timeout, which is why the ordering will matter once a contact card carries the person's own relays
    // — then the first attempt is usually the right one and this becomes the fallback it should be.
    //
    // A scope with points is a route that is known, and it is used: with ONE relay of ours under it there is nothing to
    // sweep. With SEVERAL (a circle on two points) the scope does not say which one this member is on: the relay they
    // last spoke to us on carries it alone (`route`), and a member not heard from yet is tried on each relay the scope
    // allows, once, as a route-less message is. Without that every scoped send left on the first connected relay, which
    // took the frame, and a member on the other point got nothing while the sender read "delivered".
    const routeNamed = Array.isArray(opts?.scope?.points) && opts.scope.points.length > 0;
    const underScope = routeNamed ? relaySweep(addr).filter(({ transport }) => eligibleUnderScope(transport, opts.scope)) : [];
    const heardUnderScope = routeNamed && underScope.some(({ transport }) => transport === heardFrom(addr));
    const sweep = routeNamed ? (heardUnderScope ? [] : underScope) : relaySweep(addr);
    if (sweep.length > 1) {
      // ONE AT A TIME, and briefly.
      //
      // Concurrently was tried and is worse: two `_sendOverRoute` calls for the same peer at once
      // interfere — the HI handshake and the hold queue are per peer — and the message arrives nowhere.
      // So they go in turn, and the cost of a wrong relay is bounded instead of a full send timeout:
      // every attempt but the last gets a short speculative window, because there is nothing to wait
      // for on a relay the recipient never dialled. The last keeps the caller's own timeout, so a peer
      // who is simply slow still gets the patience they would have had.
      //
      // Duplicates are handled where they arrive — the chat inbox dedupes on `msgId` (LRU, cap 256) and
      // the hold queue keys on `id:<msgId>` — so a message that does reach two relays lands once.
      let lastResult = null;
      let went = null;
      const tookIt = new Set();
      for (let k = 0; k < sweep.length; k++) {
        const { name, transport } = sweep[k];
        const last = k === sweep.length - 1;
        const attemptOpts = last ? opts : { ...opts, firstSendTimeoutMs: SPECULATIVE_RELAY_TIMEOUT_MS };
        let res;
        try {
          res = await _sendOverRoute(addr, payload, { name, transport, address: await addressFor(addr, name) }, attemptOpts);
        } catch (err) {
          if (isApplicationError(err)) throw err;   // a refusal is a refusal on every relay
          lastErr = err; continue;
        }
        // WENT OUT: a relay's one-way send answers nothing when the envelope left (it throws when it did not), so a send
        // that did not throw and does not say `delivered: false` or `held` was taken. Reading only `delivered` never saw
        // a success: it sent on every relay whose handshake passed and then on the primary AGAIN, which kept a copy for
        // someone not on it and later said 'did not arrive' about a message that had arrived.
        if (res == null || (res.delivered !== false && res.held !== true)) {
          // a relay takes a message for anyone (and the handshake cache is shared between relays, so its handshake proves
          // nothing), and the relay the peer last spoke on may no longer be theirs: every relay is tried once, the heard
          // one first; never the primary again after the sweep
          went ??= { res, transport, name };
          tookIt.add(transport);
          continue;
        }
        lastResult = res;
      }
      if (went) {
        // which relays hold a copy: a give-up from one of them is not a 'did not arrive' while another still holds it
        const msgId = payload?.msgId ?? payload?.id ?? payload?._id ?? null;
        if (msgId != null && tookIt.size > 1) noteSweptCopies(msgId, tookIt);
        routeTaken(opts, went.transport, went.name);
        return went.res;
      }
      // Nobody acked: the peer is offline, or on a relay this device does not hold. The hold-forward
      // queue already has it — once, by message id — so reporting that is more honest than falling
      // through to try the primary a second time.
      if (lastResult) return lastResult;
    }

    for (let attempt = 0; attempt < budget; attempt++) {
      const sel = await route(addr, opts?.scope ?? null);
      if (!sel) {
        const err = new Error(
          `Peer transport not connected (mode=${transportMode}).  ` +
          `Call sa.peer.connect() and/or sa.relay.connect() first.`,
        );
        // the entry's own scope is what stopped it when the peer is reachable unscoped (`failureOfTheAddress`)
        err.scopedOut = !!opts?.scope && await reachableUnscoped(addr);
        throw err;
      }
      // The router keeps returning a transport we've already exhausted
      // (single-transport mode, or every alternative degraded) → no fresh
      // tier to fail over to.  Stop and surface the last error / send once.
      if (tried.has(sel.name)) {
        if (lastErr) throw lastErr;
      }
      tried.add(sel.name);

      try {
        const res = await _sendOverRoute(addr, payload, sel, opts);
        if (res?.held !== true && res?.delivered !== false) routeTaken(opts, sel.transport, sel.name);
        return res;
      } catch (err) {
        lastErr = err;
        // Application/skill error → never re-route (a different transport
        // would hit the same rejection).  Bubble unchanged.
        if (isApplicationError(err)) throw err;
        // Transport-class error → degrade this transport for the peer so the
        // next `route()` picks a different tier (NKN is the bottom), then
        // loop.  When the budget is spent the error falls through below.
        try { routing.onTransportFailure(addr, sel.name); } catch { /* defensive */ }
        if (typeof console !== 'undefined') {
          console.info(
            `[secure-agent] transport "${sel.name}" failed for ${String(addr).slice(0, 16)}… ` +
            `(${String(err?.message ?? err)}); failing over (attempt ${attempt + 1}/${budget})`,
          );
        }
      }
    }
    throw lastErr;
  }

  /**
   * Send `payload` to `addr` over ONE already-resolved route (`sel` from
   * `route()`): first-contact HI handshake (unchanged bilateral-HI + peer-key
   * wait) then the one-way send.  Extracted from the old `_sendToPeerOnce`
   * so the failover loop can drive it once per candidate transport.
   */
  /**
   * The first-contact HI handshake over ONE resolved route (the bilateral HI and the peer-key wait), shared by a
   * one-way send and a kernel task call: either needs the peer to hold our key before the first sealed envelope.
   * @returns {Promise<{tx: object, wireAddr: string, speakAs: string|null}>}
   */
  async function _handshakeOverRoute(addr, sel, opts = {}) {
    const tx      = sel.transport;
    const wireAddr = sel.address ?? addr;   // per-transport address (Phase-1 map); === addr today
    // Decision 4 — WHICH of our identities this traffic belongs to. The caller passes an ADDRESS of
    // ours (a per-circle one); the SecurityLayer holds the key behind it, so nothing about a circle
    // travels down here and no private key travels back up. Unknown/absent ⇒ the canonical identity,
    // which is the whole of today's behaviour for contact and pairing traffic.
    const sendAs = typeof opts?.sendAs === 'string' && opts.sendAs ? opts.sendAs : null;
    const sendingIdentity = (sendAs && typeof agent.security?.selfIdentityFor === 'function')
      ? agent.security.selfIdentityFor(sendAs) : null;
    if (sendAs && sendAs !== identity.pubKey && !sendingIdentity) {
      // The send path refuses this before routing (sendToPeer); here too, for any caller that reaches the handshake
      // directly: never the canonical identity in place of an address of ours that has no identity behind it.
      throw Object.assign(new Error(`secure-agent: refused, no identity is registered for ${String(sendAs).slice(0, 16)}…`),
        { code: 'SEND_AS_UNREGISTERED' });
    }
    // A transport that cannot carry per-circle addresses cannot carry one as the SENDER either: its
    // authenticated wire sender is our canonical address, and it binds the envelope's `_from` to that
    // (`senderBinding`) — a per-circle `_from` would be dropped on arrival as a spoof. Such a transport is
    // only picked for circle traffic under the accepted address fallback, whose meaning is exactly this:
    // on that transport the person speaks to the person. The payload is untouched — a circle statement
    // inside it is still signed by the circle key and still verified against the roster on landing.
    const aliasBlind = tx.supportsAliases !== true;
    // A send that may ONLY speak as `sendAs` (a Nearby room key: `requireSendAs`) never takes a transport that cannot
    // carry it: there it would speak as the canonical identity, and a stranger in the room would learn the person's main
    // address, the one thing the room key withholds. The address fallback below is the CIRCLE's consent, not a room's.
    // Refused HERE, in the handshake every send and task call goes through, so no caller can walk around it; the
    // failover loop moves on to the next transport, and a send with none left is refused (never held).
    if (opts?.requireSendAs === true && sendAs && aliasBlind) {
      throw Object.assign(new Error(`secure-agent: refused, "${sel.name}" cannot carry the address this send must speak as`),
        { code: 'SEND_AS_NOT_CARRIED', transport: sel.name });
    }
    // NKN speaks only as the identity its client was opened for (the router's slot: the default persona; a persona's
    // own client: that persona). The main-address fallback is retired for NKN (decision 2026-12-03, "NKN per persona"):
    // a send speaking as any OTHER address of ours (a circle's, a room's) never leaves on an NKN client, whatever scope
    // the caller handed; the failover loop moves on to the next transport.
    const nativeKey = tx.identity?.pubKey ?? identity.pubKey;
    if (sendAs && kindOf(tx, sel.name) === 'nkn' && sendAs !== nativeKey && sendAs !== tx.address) {
      throw Object.assign(new Error(`secure-agent: refused, NKN speaks only as its own persona, not as ${String(sendAs).slice(0, 16)}…`),
        { code: 'SEND_AS_NOT_CARRIED', transport: sel.name });
    }
    // A PERSONA'S OWN NKN CLIENT speaks as that persona, from the client's own address (`addPersonaNkn` registers the two
    // together): the canonical identity there would hand the device's main key to whoever the persona writes to.
    // With no identity registered there the send fails: never the main key instead.
    const clientOf = personaClientKey(tx);
    const ownClient = clientOf ? (tx.address ?? null) : null;
    if (clientOf && agent.security?.selfIdentityFor?.(ownClient)?.pubKey !== clientOf) {
      throw Object.assign(new Error(`secure-agent: refused, "${sel.name}" has no identity of its own registered`),
        { code: 'SEND_AS_NOT_CARRIED', transport: sel.name });
    }
    const speakAs = ownClient ?? ((sendingIdentity && !aliasBlind) ? sendAs : null);
    if (sendingIdentity && aliasBlind && !ownClient && typeof console !== 'undefined') {
      console.info(`[secure-agent] "${sel.name}" cannot carry per-circle addresses — speaking as the canonical `
        + `identity for this send (the accepted address fallback), not as ${String(sendAs).slice(0, 16)}…`);
    }
    if (!helloedPeers.has(helloKey(addr, speakAs, tx))) {
      // The peer's key is known once its reciprocal HI has registered it at our
      // SecurityLayer.  Treated as "known" when there is no SecurityLayer to
      // consult, so a plaintext transport never blocks on a handshake it can't
      // observe (matches the pre-resend behaviour).
      // NOT counted per address of ours, though a door judges each of our addresses by itself: the answer to a hello said
      // as one of them is handed to whichever of this person's devices holds that address, not always to the one that
      // asked (a circle address is held by every device of the person). Waiting for "an answer to the address that asked"
      // kept a second device's enrolment waiting for ever (apps/basis rekeyCutOffSecondDevice.relay.test.js). So a message
      // said as an address the peer's door refuses still leaves as sent once the peer's key is known: only the receiver
      // can say that it refused.
      const peerKeyKnown = () =>
        !(agent.security && typeof agent.security.getPeerKey === 'function')
        || !!agent.security.getPeerKey(addr);
      // One path for the initial HI and every propagation re-announce.
      const announceHi = async () => {
        try {
          // The HI announces the key we are about to SIGN with, from the address we will sign as —
          // the two halves of one claim. Announcing the canonical key from a per-circle address
          // would make the peer file the wrong key under it and reject everything that follows.
          await tx.sendHello(
            wireAddr,
            { pubKey: clientOf ?? (speakAs ? sendingIdentity : identity).pubKey },
            speakAs ? { from: speakAs } : {},
          );
          if (typeof console !== 'undefined') {
            console.log('[secure-agent] outbound HI sent OK to ' + String(addr).slice(0, 16) + '…');
          }
        } catch (err) {
          // Log + continue — a later re-announce (or a peer that already has our
          // pubKey from a previous session) may still let the send through.
          if (typeof console !== 'undefined') {
            console.warn('[secure-agent] HI failed (continuing)', err?.message ?? err);
          }
        }
      };
      if (typeof console !== 'undefined') {
        console.log('[secure-agent] sending outbound HI to ' + String(addr).slice(0, 16) + '…');
      }
      // ONE handshake per peer at a time. Boot fans several sends at one peer (a catch-up request per
      // lane, a statement per circle); each used to open its own HI budget — three sends to one dead peer
      // cost three 15 s waits with re-announces, in parallel. A handshake is per peer, not per message, so
      // later sends join the in-flight one and share its outcome (their delivery-failure counts still tick
      // individually, which is what retires a dead address after the FIRST shared timeout, not the third).
      const hiKey = helloKey(addr, speakAs, tx);
      const handshake = async () => {
        await announceHi();
        // Wait for the peer's reciprocal HI to register their pubKey at our
        // SecurityLayer — otherwise the OW encrypt below throws 'No pubKey
        // registered for recipient'.  A freshly-connected peer on a mesh
        // transport takes several seconds to become reachable (its presence must
        // propagate into the mesh), and the FIRST HI sent into that cold-start
        // window is simply lost.  So instead of one send + a passive wait, we
        // RE-ANNOUNCE our HI on a coarse cadence across a longer window and
        // succeed the instant the peer's key arrives.  On an always-reachable
        // transport (relay / InternalTransport) the reciprocal HI lands in well
        // under a second, so the loop breaks on an early poll tick, the
        // re-announce never fires, and that path stays fast — the extra patience
        // is gated on the mesh transport.
        const meshTransport = sel.name === 'nkn';
        const defaultWaitMs = meshTransport ? 15_000 : 5_000;
        const waitMs = typeof opts.firstSendTimeoutMs === 'number'
          ? opts.firstSendTimeoutMs : defaultWaitMs;
        const resendEveryMs = 2_500;
        if (waitMs > 0 && !peerKeyKnown()) {
          const start = Date.now();
          let lastResend = start;
          while (Date.now() - start < waitMs) {
            if (peerKeyKnown()) break;
            await new Promise((r) => setTimeout(r, 100));
            if (!peerKeyKnown() && Date.now() - lastResend >= resendEveryMs) {
              lastResend = Date.now();
              if (typeof console !== 'undefined') {
                console.log('[secure-agent] re-announcing HI to ' + String(addr).slice(0, 16) + '… (peer still propagating)');
              }
              await announceHi();
            }
          }
          if (!peerKeyKnown()) {
            // 2026-05-24 — DON'T add to helloedPeers when the wait times out.
            // Previously this happened right after the single tx.sendHello, so
            // subsequent retries skipped the HI re-send entirely and threw
            // "No pubKey registered" forever.  Leaving helloedPeers unset lets
            // the next call retry the full handshake (which may succeed once the
            // peer finishes propagating or a lost HI is re-sent).
            throw new Error(
              `secure-agent: peer "${addr}" did not respond with HI within ${waitMs}ms; ` +
              `they may be offline.  Try again after they reconnect.`,
            );
          }
        }
      };
      let inflight = hiInFlight.get(hiKey);
      if (!inflight) {
        inflight = handshake().finally(() => { if (hiInFlight.get(hiKey) === inflight) hiInFlight.delete(hiKey); });
        hiInFlight.set(hiKey, inflight);
      } else if (typeof console !== 'undefined') {
        console.log('[secure-agent] joining the in-flight HI to ' + String(addr).slice(0, 16) + '…');
      }
      await inflight;
      // Only mark as helloed after the bidirectional handshake fully
      // completed (or wasn't needed because we already had their key).
      helloedPeers.add(helloKey(addr, speakAs, tx));
      // Phase-2 · Piece-2b (population) — now that HI resolved a live route to
      // this peer, record its transport-appropriate wire address into the
      // app-owned PeerGraph attached on the shared router, so LATER sends
      // resolve `addressesOf(peer)[name]` (rather than degrading to the id).
      // `addr` is the canonical peer id (the pubKey the graph keys on); `sel.name`
      // is the transport that reached them; `wireAddr` is that transport's address.
      // Best-effort + additive: no graph / upsert failure → inert (pre-2b behaviour).
      const pg = routing.peerGraph;
      if (pg && typeof pg.upsert === 'function') {
        pg.upsert({
          pubKey:     addr,
          transports: { [sel.name]: { address: wireAddr, lastSeen: Date.now() } },
        }).catch(() => { /* population must never break a send */ });
      }
    }
    return { tx, wireAddr, speakAs };
  }

  /**
   * Call a skill on another agent over this factory's transports — the kernel's own task exchange
   * (`invokeAgentSkill`: the request, its `taskId` and ttl, the capability token — `opts.token`, else
   * `agent.tokenRegistry`'s — and the answer), on the route `route()` picks, after the same first-contact
   * handshake a send makes. The receiver takes it only if its composition accepts peer skill calls.
   * @returns {Promise<import('@onderling/core').Part[]>} the result parts; throws when the call failed
   */
  async function invokePeer(addr, skillId, input = [], opts = {}) {
    const sel = await route(addr);
    if (!sel?.transport) throw new Error(`secure-agent: no route to ${String(addr).slice(0, 16)}…`);
    await _handshakeOverRoute(addr, sel, opts);
    const task = invokeAgentSkill(agent, addr, skillId, Parts.wrap(input), { ...opts, _overrideTransport: sel.transport });
    let result;
    try { result = await task.done(); } catch (err) { result = { state: 'failed', error: err?.message ?? String(err) }; }
    if (result.state === 'failed') {
      // No answer at all: the peer may have RESTARTED and forgotten our key (a node keeps its peers' keys in memory),
      // so everything we send it is dropped unread — and since we already said hello, we never would again. Forget
      // that we did: the next call announces us once more, and a peer that is back answers it.
      if (/Timeout waiting for reply/i.test(String(result.error ?? ''))) { helloedPeers.delete(helloKey(addr, null, sel.transport)); forgetHello(agent, addr); }
      throw new Error(result.error ?? `Skill "${skillId}" failed`);
    }
    return result.parts;
  }

  async function _sendOverRoute(addr, payload, sel, opts = {}) {
    const { tx, wireAddr, speakAs } = await _handshakeOverRoute(addr, sel, opts);
    // nobody waits on a catch-up or a re-announce: a transport that paces its sends lets a person's own go first
    const background = isBackgroundSend(payload);
    // v0.7.cc — record outbound for /debug-dump diagnostic.
    recordTraffic({
      dir:     'send',
      to:      addr,
      subtype: payload?.subtype ?? payload?.type ?? null,
      size:    JSON.stringify(payload ?? {}).length,
    });
    // A payload the ROUTE cannot carry in one envelope is chunked here, automatically — each chunk is
    // an ordinary envelope through the same sendOneWay, so it is sealed, signed and size-checked like
    // any other; the receiving façade reassembles before the app sees it. The transport only DECLARES
    // its limit (`maxEnvelopeBytes` — NKN's silent ~64 KB ceiling, the relay's 256 KB); callers never
    // opt in, which is why the kernel's opt-in fileSharing sat uncalled for its whole life.
    const parts = chunkPayloadForRoute(payload, tx?.maxEnvelopeBytes);
    if (parts) {
      const sendOpts = { ...(speakAs ? { from: speakAs } : {}), ...(background ? { background: true } : {}) };
      // The transfer is the UNIT of the answer, not the chunk: the reassembler refuses a gap, so a
      // partly-delivered transfer is nothing to the receiver. Every part is still sent even when the
      // first is held — a held transfer must flush COMPLETE when the peer returns — and the verdicts
      // are folded: held if any part is held, undelivered if any part was refused, delivered only
      // when all of them went. Without this fold the chunked path answered `{chunked}` alone and
      // every caller reading `held`/`delivered` (the /send-file door) read undefined and said "sent"
      // — the 2026-05-23 "sender-side OK, receiver never told" bug, reopened one layer down by the
      // chunker itself and caught on a device walk (2026-09-03).
      let held = false, undelivered = false, reason = null;
      for (const part of parts) {
        const r = await tx.sendOneWay(wireAddr, part, sendOpts);   // sequential: ordered, and backpressure-honest
        if (r && r.held === true) { held = true; reason = reason ?? r.reason ?? null; }
        else if (r && r.delivered === false) { undelivered = true; reason = reason ?? r.reason ?? null; }
      }
      const verdict = { chunked: true, chunks: parts.length, transferId: parts[0].transferId };
      if (held)        return { ...verdict, held: true,  delivered: false, ...(reason ? { reason } : {}) };
      if (undelivered) return { ...verdict, held: false, delivered: false, ...(reason ? { reason } : {}) };
      return { ...verdict, held: false, delivered: true };
    }
    return tx.sendOneWay(wireAddr, payload, { ...(speakAs ? { from: speakAs } : {}), ...(background ? { background: true } : {}) });
  }

  /**
   * Diagnostic snapshot.  Initially reports identity + peer transport
   * state; later slices add audit log status / mute count / token
   * count / group memberships.
   */
  function securityStatus() {
    return {
      layerWired:     !!agent.security,
      identityPub:    agent.identity.pubKey,
      identityStable: agent.identity.stableId,
      peerTransportConnected: !!peerTransport,
      peerAddress:    peerState.address,
      helloedPeerCount: helloedPeers.size,
      reciprocatedPeers: [...reciprocatedPeers],
      helloedPeers:   [...helloedPeers],
      // mute state
      muteCount:       muteSet.size,
      mutedDrops,      // envelopes refused at the boundary because their sender is blocked
      receiveDrops: { ...receiveDrops },   // every receive-boundary drop, per reason (muted · circle-blocked · rate-limited)
      repeatsDropped,                      // repeats of a message already taken, not handed on again (the durable inbound record)
      mutedPeers:      muteSet.list(),
      muteIsPersistent: !!opts.muteListVaultKey,
      helloGateWired:  !!userHelloGate,
      // claim state
      claimWebidBound: boundWebid,
      // vault encryption + passkey
      vaultEncrypted,
      passkeyConfigured: !!passkeyConfig,
      passkeyAvailable:  webauthnAvailable(),
      // resolver state
      resolverWired:    !!resolverMemberMap,
      // 5.7c — circle override enforcement
      circleEnforcementWired: !!circleEnf,
      // caps + trust + policy
      trustWired:       !!trustRegistry,
      capsWired,
      policyWired:      !!policyEngine,
      // audit log
      auditWired:       !!auditLog,
      auditAutoLog,
      auditSize:        auditLog?.size ?? 0,
      // groups + a2aTls + rate-limit
      groupsWired:      !!groupManager,
      a2aTlsWired:      !!a2aTls,
      rateLimitWired:   !!rateLimiter,
      rateLimitState:   rateLimiter?.snapshot() ?? null,
      // PFS (partial)
      pfsWired:         pfsEnabled,
      pfsChainCount:    pfsChains.size,
      pfsPartial:       true,            // honest: no DH ratchet
      // STUB sections — surfaces what's reserved vs what's wired:
      pendingOpts: pickStubOpts(opts),
    };
  }

  /**
   * Close the peer transport + stop the in-process agent.
   */
  async function shutdown() {
    try { await seenInbound?.flush?.(); } catch { /* the record is best-effort; a lost save lets a repeat land again */ }
    for (const st of youngReflush.values()) if (st.timer) clearTimeout(st.timer);
    youngReflush.clear();
    endOutboxWait();   // a send or a flush that waits for the stored outbox goes on now, and ends (a cleared timer alone left it waiting for ever)
    for (const [, tx] of extraTransports) { try { await tx.disconnect?.(); } catch { /* defensive */ } }
    extraTransports.clear();
    for (const [, e] of personaTransports) { try { await e.tx.disconnect?.(); } catch { /* defensive */ } }
    personaTransports.clear();
    try { await relayTransport?.disconnect?.(); } catch { /* defensive */ }
    try { await peerTransport?.disconnect?.(); } catch { /* defensive */ }
    for (const [, e] of personaNkn) { try { await e.tx.disconnect?.(); } catch { /* defensive */ } }
    personaNkn.clear();
    try { await agent.stop?.(); } catch { /* defensive */ }
    peerTransport = null;
    peerState.status = 'idle';
    peerState.address = null;
  }

  return {
    agent,
    identity: {
      pubKey:   identity.pubKey,
      stableId: identity.stableId,
      vault,
    },
    /**
     * G12/G13 — bind an ALIAS address to a peer's identity key.
     *
     * `SecurityLayer` keys a peer's public key by **the address you send to**, and the HI handshake only
     * ever populates that under the peer's canonical pubKey. So a send to any OTHER address of the same
     * person — a per-circle address, a mesh-native address — throws `No pubKey registered`, the
     * handshake-retry loop gives up, and the message is held forever. That failure lives ABOVE the
     * transport, which is why it looks identical on relay, NKN and in-process alike.
     *
     * This is the binding half of G12 ("three key spaces, no membership record"): an alias is not a new
     * identity, it is another address for one, and the sealing key is per identity. Callers hold the two
     * facts together already — a circle roster row carries `{pubKey, circleAddress}` side by side — so
     * the app registers the mapping when it learns the roster.
     *
     * Idempotent. Re-registering after a rotation simply overwrites.
     *
     * ── Two keys, not one (Decision 4, 2026-07-31) ──────────────────────────────────────────────
     * `signingKey` is the key that actually signs and is sealed to AT that address; `pubKey` is who
     * the person is. Before per-circle signing they were the same key and one argument was enough.
     * They are now deliberately different for a circle address, and each is used for exactly one
     * thing: the crypto binding gets the signing key, the alias/presence index gets the identity.
     * Collapsing them either breaks verification (sign with one, check the other) or re-links the
     * circles locally under a key that the roster says is the same person everywhere.
     *
     * @param {string} address  the alias to make sendable (e.g. a per-circle address)
     * @param {string} pubKey   the peer's canonical identity pubKey (b64url)
     * @param {{signingKey?: string}} [opts]  the key that signs AT this address; default `pubKey`
     * @returns {boolean} whether the mapping was recorded
     */
    registerPeerAddress(address, pubKey, opts = {}) {
      if (typeof address !== 'string' || !address) return false;
      if (typeof pubKey !== 'string' || !pubKey) return false;
      if (typeof agent.security?.registerPeer !== 'function') return false;
      const signingKey = (typeof opts?.signingKey === 'string' && opts.signingKey)
        ? opts.signingKey : pubKey;
      agent.security.registerPeer(address, signingKey);
      if (address !== pubKey) {
        let set = peerAliases.get(pubKey);
        if (!set) { set = new Set(); peerAliases.set(pubKey, set); }
        set.add(address);
        peerIdentityOf.set(address, pubKey);
        // a binding is proven only as it is made now: a later unproven one replaces an earlier proof
        if (opts?.proven === true) provenIdentityOf.set(address, pubKey); else provenIdentityOf.delete(address);
      }
      return true;
    },

    /**
     * Decision 4 — install an identity of OUR OWN that this device speaks as from `address`: the
     * per-circle signing identity (`circleIdentity(profileSeed, circleId, vault)`).
     *
     * The mirror of `registerPeerAddress`: that one says "this address belongs to that peer's key",
     * this one says "this address of mine is backed by this key of mine". Once installed, a send
     * carrying `{ sendAs: address }` is signed and sealed with it, and inbound traffic sealed to it
     * opens — so BOTH directions of a circle work only if this ran, which is why it is done for
     * every circle this device is in rather than lazily on the first send.
     *
     * The key never leaves the SecurityLayer; callers hold the address and nothing else.
     *
     * @param {string} address   one of this device's own addresses (a per-circle address)
     * @param {object} identity  the AgentIdentity behind it
     * @returns {boolean}
     */
    registerSelfIdentity(address, selfIdentity, { owner = null } = {}) { return registerSelf(address, selfIdentity, owner); },

    /** Whose address this is: the chat key of the persona it was registered for, the default identity's when it named no
     *  other; null when it is not one of ours. */
    selfOwnerOf(address) { return selfOwners.get(address) ?? (agent.security?.selfIdentityFor?.(address) ? identity.pubKey : null); },

    /** Stop speaking as the identity at `address` — the circle was left. Idempotent. */
    forgetSelfIdentity(address) { return forgetSelf(address); },

    /** Diagnostic: the addresses this device holds an identity of its own for. */
    get selfIdentityAddresses() { return agent.security?.selfAddresses ?? []; },

    /** Judge one bucket's parked envelopes once more (the host refreshed its snapshot). Returns how many. */
    rejudgeParked: (bucket) => rejudgeParked(bucket),
    /** How many envelopes wait in one bucket right now. */
    parkedCount: (bucket) => parked.get(bucket)?.items.length ?? 0,
    /** Parking counters: parked, droppedOverflow, droppedAfterRejudge, deliveredAfterRejudge. */
    get parkStats() { return { ...parkStats }; },
    /** The host's hook: an envelope was parked under `bucket` (refresh the snapshot, then `rejudgeParked`). */
    onParked(fn) { onParkedFn = typeof fn === 'function' ? fn : null; },
    /** The host's record of parked input: `({ kind: park|overflow|admit|drop, reason, cause })`, codes only. */
    onParkEvent(fn) { onParkEventFn = typeof fn === 'function' ? fn : null; },
    /**
     * Decision 1 step 3 — install the ROSTER AUTHORIZE step.
     *
     * The kernel verifies an inbound envelope against the key the envelope carries, which is
     * self-consistent and establishes nothing about who the sender is. This is the step that turns
     * a proven key into a person: the caller supplies a function that answers, synchronously,
     * whether that key is on the roster of the circle the envelope was addressed to. Without one,
     * the kernel has no membership knowledge and every validly-signed envelope passes the step —
     * which is honest, counted (`agent.security.senderAuthorizationsByAbsence`), and not a
     * membership check.
     *
     * This substrate deliberately does not implement one: it holds no rosters, and inventing a
     * notion of membership here would put circle vocabulary below the app (design §2, invariant 5).
     * It passes the port through and nothing more — which is also the shape that survives L3 being
     * answered "a substrate", because then the implementation moves INTO a substrate and this line
     * still just installs it.
     *
     * @param {((context: object) => {allow: boolean, reason: string})|null} authorizer
     * @returns {boolean} whether an authorizer is now installed
     */
    setSenderAuthorizer(authorizer) {
      if (typeof agent.security?.setSenderAuthorizer !== 'function') return false;
      return agent.security.setSenderAuthorizer(authorizer);
    },

    /** Diagnostic: is anything checking circle membership on the receive path? */
    get senderAuthorizerInstalled() { return !!agent.security?.hasSenderAuthorizer; },

    /**
     * Drop an alias binding — a member who left or was removed. Their canonical pubKey mapping is
     * untouched (they may still be a contact); only the circle-scoped address stops being sealable.
     */
    forgetPeerAddress(address) {
      if (typeof address !== 'string' || !address) return false;
      if (typeof agent.security?.unregisterPeer !== 'function') return false;
      // Resolve the identity BEFORE dropping the mapping, or the reverse index leaks the alias.
      // `peerIdentityOf` first: since Decision 4 the crypto layer answers with the address's own
      // signing key, which is not the person (see `peerIdentityOf`).
      const pubKey = peerIdentityOf.get(address) ?? agent.security.getPeerKey?.(address) ?? null;
      peerIdentityOf.delete(address);
      provenIdentityOf.delete(address);
      agent.security.unregisterPeer(address);
      if (pubKey) {
        const set = peerAliases.get(pubKey);
        if (set) { set.delete(address); if (set.size === 0) peerAliases.delete(pubKey); }
      }
      return true;
    },

    peer: {
      connect: connectPeer,
      disconnect: disconnectPeer,
      /** A persona's own NKN client: `add(identity, { seed })`, `remove(pubKey)`, `list()`. */
      personas: {
        add: addPersonaNkn,
        remove: removePersonaNkn,
        list: () => [...personaNkn.entries()].map(([persona, e]) => ({ persona, address: e.tx.address ?? null })),
      },
      sendTo:  sendToPeer,
      invoke:  invokePeer,
      /** The route decision for `addr` under `scope`, described by kind without sending (see `explainRoute`). */
      explainRoute,
      /** The skills other agents' task requests reach here (`acceptPeerSkillCalls`); [] when the route is off. */
      callableSkills: () => (peerSkillCalls ? peerSkillCalls.reachableSkills() : []),
      /** Whether other agents' task requests are taken at all (the composition's `acceptPeerSkillCalls`). Off → a call
       *  from another agent is never answered; a walk reads this rather than inferring it from silence. */
      acceptsSkillCalls: Boolean(peerSkillCalls),
      get status()  { return peerState.status;  },
      get address() { return peerState.address; },
      get error()   { return peerState.error;   },
    },
    // A1 (2026-05-23) — second cross-peer transport: WebSocket relay.
    // Independent of NKN; either or both can be active.  sa.sendToPeer
    // honours `transportMode` (default 'nkn') to pick which routes.
    relay: {
      connect:    connectRelay,
      disconnect: disconnectRelay,
      get status()  { return relayState.status;  },
      // THE SOCKET, not the request: `status` says 'connected' the moment connect() returned (it does not wait),
      // while this reads the open socket routing itself trusts. A line that tells a person "connected" reads this.
      get socketOpen() { return relayTransport?.connected === true; },
      /** Be told when the CURRENT relay socket opens (its transport's `connect`); returns the unsubscribe. */
      onSocketOpen(fn) {
        const tx = relayTransport;
        if (!tx || typeof fn !== 'function' || typeof tx.on !== 'function') return () => {};
        const once = () => { try { tx.off?.('connect', once); } catch { /* already gone */ } fn(); };
        tx.on('connect', once);
        return () => { try { tx.off?.('connect', once); } catch { /* already gone */ } };
      },
      get address() { return relayState.address; },
      get url()     { return relayState.url;     },
      /** Ask the relay in use again, on its open socket (a tester code was just entered for it). */
      askAgain: () => relayTransport?.askAgain?.() === true,
      get error()   { return relayState.error;   },
      // G13 — the alias half of the transport PORT, surfaced here so a host registers per-circle
      // addresses through the facade it already holds instead of reaching for the transport (the
      // anti-pattern the surface rule exists to stop). Quacks like the port: `registerCircleAddresses`
      // accepts this object unchanged. Before connect: no aliases, adds report not-connected — and the
      // port KEEPS a failed bind for replay, so an early add is deferred, not lost.
      get supportsAliases() { return relayTransport?.supportsAliases ?? false; },
      get addresses()       { return relayTransport?.addresses ?? []; },
      // opts carries { sign } — the proof-of-possession signer for a per-circle alias. Dropping the
      // second argument here made alias registration inert: the alias is a DIFFERENT key from the
      // transport's own identity, so without the caller's signer the relay's challenge cannot be answered.
      addAddress: (a, opts) => (relayTransport
        ? relayTransport.addAddress(a, opts)
        : Promise.resolve({ ok: false, reason: 'not-connected' })),
      removeAddress: (a) => { try { relayTransport?.removeAddress(a); } catch { /* best-effort */ } },
      // The PUSH half of the transport port (offline delivery, the wake rung) — surfaced here for
      // the same reason as the alias half: a host registers its wake token through the facade it
      // already holds, never by reaching for the transport.
      registerPushToken: (a) => (relayTransport
        ? relayTransport.registerPushToken(a)
        : Promise.resolve({ ok: false, reason: 'not-connected' })),
      unregisterPushToken: () => (relayTransport
        ? relayTransport.unregisterPushToken()
        : Promise.resolve({ ok: false, reason: 'not-connected' })),
    },
    // Every relay this device is on: the primary first, then the ones its circles ride (2026-09-08).
    relays: {
      add: addRelay, remove: removeRelay, list: listRelays, has: hasRelay,
      /** Be told when the relay fact changes (a socket opened or closed, a relay added or dropped); returns the unsubscribe. */
      onChange(fn) { if (typeof fn !== 'function') return () => {}; relaysChangedListeners.add(fn); return () => relaysChangedListeners.delete(fn); },
      /** The person's choice of primary device moved: every relay socket re-registers its own address with the new flag. */
      setPrimaryDevice: async (isPrimary) => {
        primaryDevice = () => isPrimary === true;
        const txs = [relayTransport, ...extraTransports.values()].filter((t) => t && typeof t.setPrimaryDevice === 'function');
        const results = await Promise.all(txs.map((t) => t.setPrimaryDevice(isPrimary === true).catch((err) => ({ ok: false, reason: err?.message ?? String(err) }))));
        return { ok: results.every((r) => r?.ok !== false), relays: results.length };
      },
      primaryDevice: () => primaryDevice() === true,
    },
    get transportMode() { return transportMode; },
    setTransportMode,
    // Phase-2 · Piece-2 (B2 wiring) — attach (or replace) the peer registry on
    // the SHARED router so the send path resolves the transport-appropriate
    // wire address per peer (`route` → `addressFor` → `PeerGraph.addressesOf`).
    // The app owns the roster (basis's `circlePeerGraph`) and builds it after
    // boot, so it wires it here rather than at factory time.
    attachPeerGraph: (peerGraph) => routing.attachPeerGraph(peerGraph),
    get peerGraph() { return routing.peerGraph; },
    // T5.2a — register an externally-built transport (mdns/ble from the RN app, or any
    // Transport-shaped object) into the secure-mesh: security-wrapped + router-registered.
    addSecureTransport,
    removeSecureTransport,
    // T5.2b — WebRTC rendezvous (direct DataChannel), security-wrapped + auto-pinned on open.
    enableSecureRendezvous,
    upgradeToRendezvous,
    isRendezvousActive: (peer) => !!extraTransports.get('rendezvous')?.hasOpenChannelTo?.(peer),
    securityStatus,
    shutdown,

    // Delivery guarantee — hold-forward + presence-flush.
    // `presenceSignal(addr)` is the explicit reachability/peer-joined hook (the
    // inbound-envelope path in makeReceiveHandler flushes automatically); it
    // re-sends everything held for `addr` and resolves with `{ flushed }`.
    // `heldFor(addr)` reports how many messages are currently parked for a peer
    // (0 when none) for diagnostics + tests.
    presenceSignal: (addr) => flushPresence(addr),
    heldFor: (addr) => pendingHold.get(addr)?.size ?? 0,
    /** Our own terms changed (the address-fallback setting): re-stamp every held entry through `rescope`
     *  and re-send it — see `flushHeld`. Resolves `{ flushed }` across all peers. */
    flushHeld: ({ rescope = null } = {}) => flushHeld(rescope),
    /** This device is connected again (what the relay socket's 'connect' runs): the not-yet clocks clear, the holds flush. */
    connectivityRestored: () => connectivityRestored(),
    /** Receipt-keyed removal: the peer's app confirmed `msgId` arrived, so every copy still held for
     *  them (any of their addresses) is obsolete. Per-peer, never global; not a drop, so not reported. */
    removeHeld: (a) => removeHeld(a),
    /** Resolves once a persisted outbox has been read back (no-op without a `holdStore`). Callers
     *  that must not send before the previous run's queue is known await this at boot. */
    outboxRestored: () => outboxRestored,
    /** Flush any pending durable write — for a caller that wants the queue on disk before exiting. */
    outboxFlushed: () => holdPersist,
    /**
     * What the (bounded) hold queue currently holds, and the bounds it is held to. Diagnostics + tests:
     * an unbounded queue was invisible until a device got slow, and this is what makes it visible.
     */
    holdStats: () => ({
      peers: pendingHold.size,
      messages: [...pendingHold.values()].reduce((n, q) => n + q.size, 0),
      givenUpOn: [...deliveryFailures.keys()].filter(isProbeSuppressed).length,
      limits: { ttlMs: holdTtlMs, maxPerPeer: holdMaxPerPeer, maxPeers: holdMaxPeers, maxDeliveryFailures: holdMaxDeliveryFailures, outboxRestoreWaitMs, flushPutWaitMs },
    }),

    /** v0.7.cc — diagnostic snapshot of the last 10 envelopes,
     * inbound + outbound, for /debug-dump bug reports. */
    recentTraffic: () => recentTraffic.slice(),

    // mute / block list (instrumented for autoLog)
    mute: {
      async add(addr, meta = {}) {
        const r = await muteSet.add(addr, meta);   // meta: { label } — the name the person saw (never used to match)
        if (auditAutoLog && r) audit('mute.add', addr);
        return r;
      },
      async remove(addr) {
        const r = await muteSet.remove(addr);
        if (auditAutoLog && r) audit('mute.remove', addr);
        return r;
      },
      has:    (addr) => muteSet.has(addr),
      /** Is this address, or any address the resolver binds to the same person, on the block list? Asked by the app's
       *  DIRECT doors (a block is about direct contact; this layer enforces nothing). */
      covers: (addr) => isPeerMuted(addr),
      list:   ()     => muteSet.list(),
      entries: ()    => muteSet.entries(),
      clear:  ()     => muteSet.clear(),
      get size() { return muteSet.size; },
    },

    // identity-resolver (peer alias resolution + mute fanout)
    resolver: peerResolver,

    // TrustRegistry (vault-backed per-peer trust)
    trust: trustRegistry,                  // null when not opted in

    // CapabilityToken issuance + verification (autoLog issue)
    caps: capsWired ? {
      async issue(issueOpts = {}) {
        const token = await CapabilityToken.issue(identity, {
          agentId:   identity.pubKey,
          expiresIn: capDefaults.defaultExpiresIn ?? 3_600_000,
          skill:     '*',
          ...issueOpts,
        });
        if (auditAutoLog) {
          audit('caps.issue', issueOpts.subject, {
            tokenId:   token.id,
            skill:     token.skill,
            expiresAt: token.expiresAt,
          });
        }
        return token;
      },
      verify(token, vOpts = {}) {
        return CapabilityToken.verify(
          token,
          vOpts.expectedAgentId ?? identity.pubKey,
          vOpts,
        );
      },
    } : null,

    // PolicyEngine
    policy: policyEngine,                  // null when not opted in

    // Roles constants (no per-instance state)
    ROLES,

    // signed activity / audit log
    audit: auditLog,                       // null when not opted in
    auditAutoLog,                          // diagnostic: were auto-fires wired?

    // closed groups
    groups: groupManager,                  // null when not opted in

    // A2A TLS layer (for A2ATransport composition)
    a2aTls,                                // null when not opted in

    // rate limiter (the running instance, for inspection)
    rateLimit: rateLimiter,                // null when not opted in

    // 5.7c — circle override enforcement.  When `circleEnforcement`
    // wasn't opted in, `wired === false` and `isInboundBlocked` always
    // resolves false.  Exposed for tests + diagnostics; the live
    // receive handler invokes the same predicate.
    circleEnforcement: {
      get wired() { return !!circleEnf; },
      isInboundBlocked(env) { return isInboundCircleBlocked(env); },
    },

    // Perfect Forward Secrecy chains (partial Double-Ratchet)
    pfs: pfsEnabled ? {
      enabled: true,
      get partial() { return true; },     // honest about scope
      async encrypt(peerPubKey, plaintext) {
        const chain = await pfsChainFor(peerPubKey);
        return chain.encrypt(plaintext);
      },
      async decrypt(peerPubKey, wire) {
        const chain = await pfsChainFor(peerPubKey);
        return chain.decrypt(wire);
      },
      async chainFor(peerPubKey)   { return pfsChainFor(peerPubKey); },
      knownPeers() { return [...pfsChains.keys()]; },
    } : null,

    // pod-mirror identity migration (bound to our identity + vault)
    async migrateVaultToPod(args = {}) {
      if (!args.podClient || !args.podRoot || !args.mnemonic) {
        throw new Error(
          'sa.migrateVaultToPod: { podClient, podRoot, mnemonic } required.',
        );
      }
      const report = await migrateVaultToPodFn({
        vault,
        identity,
        podClient:  args.podClient,
        podRoot:    args.podRoot,
        mnemonic:   args.mnemonic,
        deviceMeta: args.deviceMeta ?? {},
        dryRun:     args.dryRun ?? false,
        force:      args.force ?? false,
      });
      if (auditAutoLog) audit('vault.migrate', args.podRoot, {
        migrated: report.migrated.length,
        skipped:  report.skipped.length,
        dryRun:   report.dryRun,
      });
      return report;
    },

    // WebAuthn / passkey unlock helpers
    passkey: {
      get available() { return webauthnAvailable(); },
      get config()    { return passkeyConfig; },
      async register(extra = {}) {
        if (!passkeyConfig) {
          throw new Error(
            'passkey.register: opt webAuthnUnlock not set at factory time.',
          );
        }
        return registerPasskeyFn({ ...passkeyConfig, ...extra });
      },
      async unlock(extra = {}) {
        if (!passkeyConfig) {
          throw new Error(
            'passkey.unlock: opt webAuthnUnlock not set at factory time.',
          );
        }
        return unlockWithPasskeyFn({ ...passkeyConfig, ...extra });
      },
      ERRORS: PASSKEY_ERRORS,
    },

    // signed WebID claim (autoLog claim.sign)
    claim: {
      sign(args = {}) {
        const webid = args.webid ?? boundWebid;
        if (!webid) {
          throw new Error(
            'claim.sign: no webid bound + none passed.  Either set ' +
            'opts.webidClaim.webid at factory time or pass {webid} here.',
          );
        }
        const c = signClaimFn(identity, { ...args, webid });
        if (auditAutoLog) audit('claim.sign', webid, { nknAddr: args.nknAddr ?? null });
        return c;
      },
      verify:    (c, vOpts) => verifyClaimFn(c, vOpts),
      serialize: (c)        => serializeClaim(c),
      parse:     (s)        => parseClaim(s),
      get boundWebid() { return boundWebid; },
    },

    // pendingOpts is the bridge between 'caller asked for X' and
    // 'X not wired yet'.  Future slices delete each entry from
    // STUB_OPTS as they activate.
    pendingOpts: pickStubOpts(opts),
  };
}

/**
 * Resolve the helloGate opt to a predicate fn.  Accepts:
 *   - function           → use as-is
 *   - string             → tokenGate(secret)
 *   - { token: 'xyz' }   → tokenGate('xyz')
 *   - null / undefined   → no user gate (mute-only base gate still applies)
 *
 * Returns null when no user gate; the factory installs only the mute
 * base gate in that case.
 */
function resolveHelloGate(opt) {
  if (opt == null) return null;
  if (typeof opt === 'function') return opt;
  if (typeof opt === 'string')   return tokenGate(opt);
  if (typeof opt === 'object' && typeof opt.token === 'string') {
    return tokenGate(opt.token);
  }
  throw new Error(
    'createSecureAgent: helloGate must be a function, a string ' +
    '(PSK), or { token: string }.  Got: ' + typeof opt,
  );
}

/**
 * Normalise the identityResolver opt to a MemberMap-shaped object,
 * or null if the opt wasn't set.
 *
 *   memberMapInstance  → used directly (must expose resolveByPubKey OR resolveByWebid)
 *   { memberMap }      → unwrapped
 */
function pickResolverMemberMap(opt) {
  if (opt == null) return null;
  const mm = (opt.memberMap && typeof opt.memberMap === 'object') ? opt.memberMap : opt;
  // Sanity check: at least one resolver method must be present.
  if (typeof mm.resolveByPubKey !== 'function'
   && typeof mm.resolveByWebid  !== 'function'
   && typeof mm.resolveByStableId !== 'function') {
    throw new Error(
      'createSecureAgent: identityResolver must expose at least one of ' +
      'resolveByPubKey / resolveByWebid / resolveByStableId.',
    );
  }
  return mm;
}

function pickStubOpts(opts) {
  const out = {};
  for (const key of STUB_OPTS) {
    if (opts[key] !== undefined) out[key] = opts[key];
  }
  return out;
}

/**
 * 5.7c — normalise the circleEnforcement opt to a `{groupsIndex,
 * getOverride, getCirclePolicy, memberMap, getCircleIdForEnv?}` bundle,
 * or null if the opt wasn't set / is empty.  Accepts a partial bundle
 * (any missing accessor degrades gracefully — the predicates handle
 * `null` / `undefined` and return false).
 */
function pickCircleEnforcement(opt) {
  if (opt == null) return null;
  if (typeof opt !== 'object') {
    throw new TypeError(
      'createSecureAgent: circleEnforcement must be an object with ' +
      '{groupsIndex, getOverride, getCirclePolicy, memberMap, ' +
      'getCircleIdForEnv?} accessors.',
    );
  }
  const {
    groupsIndex, getOverride, getCirclePolicy, memberMap, getCircleIdForEnv,
  } = opt;
  return {
    groupsIndex:     groupsIndex     ?? null,
    getOverride:     getOverride     ?? null,
    getCirclePolicy: getCirclePolicy ?? null,
    memberMap:       memberMap       ?? null,
    getCircleIdForEnv: typeof getCircleIdForEnv === 'function'
      ? getCircleIdForEnv
      : null,
  };
}

/**
 * 5.7c — inlined predicate logic.  Duplicates `isInboundChatOff` from
 * apps/basis/src/v2/circleEnforcement.js so secure-agent doesn't
 * have to depend on basis (layering: substrates may not import
 * apps).  Keep the two in sync; basis's substrate version is the
 * source of truth + has the full test matrix.
 */
async function isInboundChatOffLocal({ peerWebid, groupsIndex, getOverride } = {}) {
  if (typeof peerWebid !== 'string' || !peerWebid) return false;
  if (!groupsIndex || typeof groupsIndex.groupsFor !== 'function') return false;
  let circles;
  try { circles = groupsIndex.groupsFor(peerWebid); }
  catch { return false; }
  if (!Array.isArray(circles) || circles.length === 0) return false;
  for (const circleId of circles) {
    let ov = null;
    try { ov = await getOverride?.(circleId); }
    catch { ov = null; }
    if (ov?.chatOff === true) return true;
  }
  return false;
}

/**
 * 5.7c — inlined predicate logic mirroring `isInboundAgentBlocked`
 * from apps/basis/src/v2/circleEnforcement.js.
 */
async function isInboundAgentBlockedLocal({
  peerWebid, circleId, memberMap, getCirclePolicy, getOverride,
} = {}) {
  if (typeof peerWebid !== 'string' || !peerWebid) return false;
  if (typeof circleId  !== 'string' || !circleId)  return false;
  if (!memberMap || typeof memberMap.resolveByWebid !== 'function') return false;

  let member = null;
  try { member = await memberMap.resolveByWebid(peerWebid, circleId); }   // an agent IN this circle
  catch { member = null; }
  if (!member || member.relation !== 'agent') return false;

  let policy = null;
  try { policy = await getCirclePolicy?.(circleId); }
  catch { policy = null; }
  if (policy?.agents === 'no') return true;

  let ov = null;
  try { ov = await getOverride?.(circleId); }
  catch { ov = null; }
  if (ov?.agentsMayContactMe === false) return true;

  return false;
}

/**
 * Normalise the webAuthnUnlock opt to a config object usable by
 * the passkey helpers, or null if the opt wasn't set.
 *
 *   true         → infer rpId from window.location.hostname; userName='onderling-user'
 *   { rpId, … }  → use as-is, fill in defaults
 */
function resolvePasskeyConfig(opt) {
  if (opt == null || opt === false) return null;
  const base = (opt === true) ? {} : opt;
  const inferredRpId =
    (typeof globalThis.location !== 'undefined' && globalThis.location.hostname)
      ? globalThis.location.hostname
      : null;
  const rpId = base.rpId ?? inferredRpId;
  if (!rpId) {
    throw new Error(
      'createSecureAgent: webAuthnUnlock=true requires window.location.hostname; ' +
      'pass { rpId } explicitly outside a browser.',
    );
  }
  return {
    rpId,
    rpName:   base.rpName   ?? rpId,
    userName: base.userName ?? 'onderling-user',
    userId:   base.userId   ?? 'onderling-user',
    // Key-derivation input for the WebAuthn/passkey-backed vault. Renamed pre-launch: an existing
    // passkey now derives a different key, so a dev vault must be re-registered (accepted).
    prfSalt:  base.prfSalt  ?? 'onderling/secure-agent/v1',
    ...(base.credentialId ? { credentialId: base.credentialId } : {}),
  };
}
