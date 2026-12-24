/**
 * basis v2 — per-circle pod producer (S4 pod foundation, the structural slice).
 *
 * REMAINING-WORK §4 E2's blocker was: "basis builds one shared pinboard agent,
 * not per-circle; nothing detects storagePosture ∈ {p2,p3}, creates member sealing
 * identities, instantiates createControlAgent, or wraps the circle pod-client." This
 * is that producer: for ONE circle it composes the S4 sealing substrate into a
 * per-circle storage producer —
 *   • the device's per-circle X25519 sealing key pair (the address key's image, handed in by the agent), and
 *   • for a SEALED posture (p2/p3): a per-circle control agent over the circle's
 *     pod-client — bootstrapped, holding the recipient-wrapped group key, ready to
 *     grant/seal on join and revoke/rotate on leave (forward secrecy).
 *
 * It's the per-SCOPE producer that lives OUTSIDE the single pinboard agent (one agent
 * per service-context; per-scope state outside — CLAUDE.md invariant #6). The app
 * keeps one of these per open circle, keyed by circle id.
 *
 * Deps are INJECTED (no hard `@onderling/pod-client` / `@onderling/pseudo-pod` import) so
 * this module stays portable for Metro/RN and unit-testable: the web host passes a
 * `makePodClient` that builds an in-memory pseudo-pod client (real per-circle sealed
 * storage in the browser, NO OIDC/CSS) — a real Solid pod-client is the env-gated
 * swap later. p0/p1 circles seal nothing → `controlAgent` is null (plain storage).
 */
import { storageName } from './storageRegister.js';   // every storage name from the one register
import { createCircleControlAgent } from './circleControlAgent.js';
import { processRefusalLog } from './refusalLog.js';
import { circleHasPod } from './circleDataPolicy.js';
import { foldKeyEvents, sealingPublicKeyFromNetworkKey } from '@onderling/pod-client';
import { highestKeyVersion } from './sealHold.js';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

const SEALED_POSTURES = new Set(['p2', 'p3']);

/** How often, in one window, the round rotates past a late key because of the SAME key taken out: two admins whose rosters
 *  differ for a while would otherwise go on above each other. */
export const ROTATE_PAST_MAX = param({ key: 'keys.rotatePastMax', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 3 });
/** …and how long that window is. */
export const ROTATE_PAST_WINDOW_MS = param({ key: 'keys.rotatePastWindowMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 10 * 60_000 });

/** The brake on rotating past a late key, per key taken out, for one producer: `may(keys)` asks, `did(keys)` counts. */
function createRotatePastBrake({ max = ROTATE_PAST_MAX, windowMs = ROTATE_PAST_WINDOW_MS, now = () => Date.now() } = {}) {
  const times = new Map();   // key → when the round rotated past a late key because of it
  const recent = (k) => (times.get(k) ?? []).filter((t) => now() - t < windowMs);
  return { may: (keys) => keys.every((k) => recent(k).length < max), did: (keys) => { for (const k of keys) times.set(k, [...recent(k), now()]); } };
}

/** Does this storage posture seal content on the device (p2 group key, p3 recipient seal)? */
export function isSealedPosture(posture) { return SEALED_POSTURES.has(posture); }

/**
 * Does this circle seal, by its policy: `true`, `false`, or `null` while the policy is NOT KNOWN yet (not read, or the read
 * failed). A policy that was read and names no posture is a plaintext circle (p0). Unknown is never the plaintext answer:
 * a write into a circle whose posture is not known yet is refused like a sealed one.
 * @param {object|null|undefined} policy
 * @returns {boolean|null}
 */
// a JOINED circle whose policy has not arrived yet (`policyPending`) is not known either: its writes are refused
export function sealedAnswer(policy) { return (policy == null || policy.policyPending === true) ? null : isSealedPosture(policy.storagePosture ?? 'p0'); }

/**
 * A sealed circle's producer is built only with the device's per-circle sealing key pair (the address key's image):
 * the key every member's grant wraps to. Without it there is NO producer yet — never a stand-in key. A random
 * per-circle key kept in the vault used to stand in when the agent was not up yet (a page that opened a circle before
 * its agent existed): the device then opened the circle's key with a key nobody had wrapped to ("not a recipient"),
 * and kept doing so, because the producer was cached for the page's life. The shell notes the circle and builds the
 * producer when the key pair is there (`createProducerKeyWait`).
 */
export class SealingKeyPairMissingError extends Error {
  constructor(circleId) {
    super(`circle ${String(circleId).slice(0, 12)}… is sealed and this device has no sealing key pair for it yet — no producer until it has`);
    this.name = 'SealingKeyPairMissingError';
    this.code = 'NO_SEALING_KEY_PAIR';
    this.circleId = circleId;
  }
}

/**
 * The circles whose producer waits, for this device's key pair or for an answer (ESTABLISH_NOT_KNOWN: the roster or the
 * circle's key history is not here yet), and the one re-drive: when the shell binds its agent (the moment the key pairs
 * exist) and at every answer of the restore's hold, it drains the list through its own `ensureCirclePod`. No timer: the
 * event does it. Both shells compose it (the box builds no circle producer).
 * @returns {{ note: (circleId:string, policy:object) => void, drain: (ensure:(circleId:string, policy:object)=>Promise<any>) => Promise<number>, size: () => number }}
 */
export function createProducerKeyWait() {
  const waiting = new Map();   // circleId → the policy it was asked with
  return {
    note(circleId, policy) { if (circleId) waiting.set(circleId, policy); },
    async drain(ensure) {
      const list = [...waiting.entries()];
      waiting.clear();
      let n = 0;
      for (const [circleId, policy] of list) {
        try { if (await ensure(circleId, policy)) n += 1; } catch { /* the shell's ensure reports its own failure */ }
      }
      return n;
    },
    size: () => waiting.size,
  };
}

/**
 * At every answer of the restore's hold: build the producers that waited for it, and run the round where a producer was
 * there already (it refused to rotate until now, so who left meanwhile is still in the key). Both shells compose it.
 * @param {{ onAnswer: ((fn: Function) => any)|null, build: () => Promise<any>, circles: () => Iterable<string>, router: { audienceRound: Function } }} a
 *   `onAnswer` is the agent's `onRestoreAnswer`; `circles` the circles that have a producer now
 */
export function followRestoreAnswers({ onAnswer, build, circles, router }) {
  let running = null; let again = false;
  // an answer that lands while the builds run: they may have asked just before it, so they run once more
  const buildNow = () => {
    if (running) { again = true; return running; }
    running = (async () => { try { do { again = false; await build(); } while (again); } finally { running = null; } })();
    return running;
  };
  return onAnswer?.(({ circleId = null } = {}) => {
    const live = circleId ? [circleId] : [...circles()];
    buildNow().catch(() => {});
    for (const c of live) router.audienceRound(c).catch(() => {});
  });
}

/** A no-op ACL sharing: an in-memory pseudo-pod has no ACL layer; real grant/revoke is env-gated. */
function memorySharing() {
  return { grant: async () => {}, revoke: async () => {} };
}

/** A vault value that is there but is not JSON: kept, never read as absent (a save would write over it). */
const UNREADABLE = Symbol('unreadable');
/** A JSON copy from the vault: null when absent, UNREADABLE when there but not parseable; a failed read throws through. */
async function readJsonCopy(vault, key) {
  const raw = await vault.get(key);
  if (raw == null || raw === '') return null;
  if (typeof raw !== 'string') return raw;
  try { return JSON.parse(raw); } catch { return UNREADABLE; }
}

/**
 * @param {object} deps
 * @param {string} deps.circleId
 * @param {'p0'|'p1'|'p2'|'p3'} [deps.storagePosture]      from `circlePolicy.storagePosture`.
 * @param {{ get: Function, set: Function }} deps.vault     the app's key/value vault.
 * @param {Array<{webId:string, publicKey:string, role?:string}>} [deps.roster]  initial members.
 * @param {() => {publicKey:string, privateKey:string}} [deps.generateKeypair]  REQUIRED for p2/p3.
 * @param {(circleId:string) => {read:Function, write:Function}} [deps.makePodClient]  REQUIRED for p2/p3.
 * @param {{grant:Function, revoke:Function}} [deps.sharing]  ACL (defaults to a memory no-op).
 * @param {boolean} [deps.bootstrap=true]  bootstrap the control agent's key resource immediately.
 * @param {boolean} [deps.ownsRoot=true]   this device's pod holds the circle root. False on a member's device in a
 *   central-pod circle: the root is the founder's, so the producer never writes the key resource there at boot (no
 *   restore of its vault copy over the pod's, no first key) — it reads what the owner wrote.
 * @param {{ append: (event:object) => any }} [deps.keyEventLog]  optional no-pod distribution sink — passed
 *   through to the control agent so every establish/grant/rotation ALSO fans the versioned key AS a log
 *   key-event to the then-current members (self-distributing with no pod). Absent → pod-only, unchanged.
 * @param {(() => ({publicKey:string, privateKey:string}|null))|null} [deps.sealingKeyPairNow]  this device's sealing key
 *   pair for the circle as the agent holds it NOW (after a re-key: the new address's); `sealingKeyPair` is the one at the build.
 * @param {{ events: () => Promise<Array<object>>, answered: () => (boolean|Promise<boolean>) }|null} [deps.keyLane]  this device's key
 *   lane for the circle (`keyLaneOf`, keyRail.js): the key events it holds, and whether that history is here (a restored
 *   device waits for it). Where no key file is found the key comes from it, and a first key is made only when it answered
 *   and holds nothing; until it answered no key is rotated; a new version is above every one it holds.
 * @param {string} [deps.controllerKeyPrefix]
 * @returns {Promise<{circleId, storagePosture, sealingIdentity, controlAgent:(object|null), podClient:(object|null), circleRootUri:(string|null)}>}
 */
export async function createCirclePodProducer({
  circleId,
  storagePosture = 'p0',
  vault,
  roster = [],
  generateKeypair,
  makePodClient,
  circleRootUri,
  sharing,
  bootstrap = true,
  ownsRoot = true,
  // whether THIS device may establish the circle's first key (`selfMayEstablishKey`: its self is an admin there). Absent:
  // allowed, as before (a composition that does not say). A member's device never mints a first key of its own.
  mayEstablish = null,
  keyEventLog = null,
  keyLane = null,
  rotatePast = {},   // the brake's numbers (createRotatePastBrake); a shell gives none
  sealingKeyPair = null,
  sealingKeyPairNow = null,
  leftKeys = null,   // () => the sealing keys of the addresses this device left in the circle (the agent's `sealingKeysLeftIn`)
  controllerKeyPrefix = storageName('circleControllerKey'),
  groupKeyPrefix = storageName('circleGroupKey'),
} = {}) {
  if (!circleId) throw new Error('createCirclePodProducer: circleId is required');
  if (!vault || typeof vault.get !== 'function' || typeof vault.set !== 'function') {
    throw new Error('createCirclePodProducer: a vault with get/set is required');
  }

  // p0/p1 → no client-side seal, no control agent, NO sealing identity (a plaintext
  // circle never becomes a recipient). Skipping it keeps this path crypto-free, so it
  // runs in the browser where the sealing primitives (x25519/HKDF) are deliberately
  // stubbed — see the sealed branch below.
  if (!SEALED_POSTURES.has(storagePosture)) {
    return { circleId, storagePosture, sealingIdentity: null, controlAgent: null, podClient: null, circleRootUri: null, persist: async () => {} };
  }

  // Sealed (p2/p3): a per-circle sealing identity (two circles never share one).
  // The sealing keygen is tweetnacl (`nacl.box.keyPair`) + @noble hashes — pure JS, no
  // node:crypto — so this branch is browser- and React-Native-safe: both shells inject the
  // same `generateKeypair` from @onderling/pod-client, and the real sealer pair runs under
  // happy-dom in mediaEmbed.test.js. The producer itself is proven in Node
  // (circlePodProducer.test.js) and composed live by the web media gateway; no browser-env
  // test covers the PRODUCER yet — that is the honest remaining gap, not the crypto.
  // (An earlier comment here said the keygen was node:crypto and "not yet in the browser";
  // that was true once and had gone stale — it misled a trace on 2026-09-02.)
  // ONE sealing key family (2026-09-04): the device's sealing keypair is the ed2curve image of its
  // per-circle ADDRESS key, handed in by the agent (`circleSealingKeyPairFor`). Every grant in the
  // circle already wraps to `sealingPublicKeyFromNetworkKey(address)`; opening with anything else
  // meant a member's own group key was wrapped to a key it did not hold. No key pair → no producer
  // (SealingKeyPairMissingError): there is no stand-in key.
  if (!sealingKeyPair?.publicKey || !sealingKeyPair?.privateKey) throw new SealingKeyPairMissingError(circleId);
  // THE PAIR IS READ AT USE, NOT KEPT: a re-key moves this device to a new address in the circle, and a producer is
  // built once per circle. Kept from the build, it went on opening and sealing with the pair of the address the device
  // had LEFT: under the old version until the rotation, and not at all after it. `sealingKeyPairNow` is the agent's
  // answer now; the pair handed at the build stands in while it has none.
  const pairNow = () => {
    let now = null;
    try { now = typeof sealingKeyPairNow === 'function' ? sealingKeyPairNow() : null; } catch { now = null; }
    return (now?.publicKey && now?.privateKey) ? now : sealingKeyPair;
  };
  const sealingIdentity = {
    ensure: async () => pairNow(),
    publicKey: async () => pairNow().publicKey,
    rosterEntry: async (webId, role = 'member') => ({ webId: String(webId), publicKey: pairNow().publicKey, role }),
  };
  const selfKey = await sealingIdentity.ensure();   // {publicKey, privateKey}
  if (typeof generateKeypair !== 'function' || typeof makePodClient !== 'function') {
    throw new Error('createCirclePodProducer: a sealed (p2/p3) circle needs generateKeypair + makePodClient');
  }

  // THIS DEVICE'S ONE KEY IN THE CIRCLE'S KEY is the one of its own address there (`pairNow`): it opens, grants and
  // rotates. A re-key moves the address first and changes the key after it, and the app can be closed in between: then the
  // key lists only the address left, and without a pod nobody else can repair that. So the pair the key was last SEEN to
  // list for this device is kept in the vault, and let go only when the key is seen to list the next one.
  const ownKeySlot = `${storageName('circleOwnKey')}:${circleId}`;
  const keptRead = await readJsonCopy(vault, ownKeySlot);   // a read that fails throws through: never "absent"
  let keptPair = keptRead !== UNREADABLE && keptRead?.publicKey && keptRead?.privateKey ? keptRead : null;
  const onListed = async (pair) => {
    if (keptPair?.publicKey === pair.publicKey) return;
    // THE ADDRESS LEFT NEVER COMES BACK: noted as banned before its pair is let go. A re-key that was cut off leaves it on
    // the person's row, vouched for, and the rotation past it can have been made on the key lane with no producer to note
    // the ban: the audience round then granted the new key to it, and a lost phone holds that address.
    if (keptPair) await keyHolders.ban(keptPair.publicKey);
    try { await vault.set(ownKeySlot, JSON.stringify(pair)); keptPair = pair; }
    catch (err) { console.warn(`[circlePods] the key this device holds in circle ${circleId} could not be kept:`, err?.message ?? err); }
  };
  // AN OLDER BUILD gave each device a second, random key beside its address, which no retire could name: the device that
  // made it takes it out, below. One that cannot be read is left where it is.
  const olderSlot = `${controllerKeyPrefix}:${circleId}`;
  const olderRead = await readJsonCopy(vault, olderSlot);
  const olderPair = olderRead !== UNREADABLE && olderRead?.publicKey && olderRead?.privateKey ? olderRead : null;
  const controllerKey = { get publicKey() { return pairNow().publicKey; }, get privateKey() { return pairNow().privateKey; } };

  const podClient = await makePodClient(circleId);
  // The circle's container: an in-memory pseudo-pod by default, or a REAL Solid-pod container
  // URI (e.g. `<podRoot>/circles/<id>`) when the host passes one with a real-pod makePodClient.
  const root = (circleRootUri ?? `pseudo-pod://circle-${circleId}/circle`).replace(/\/$/, '');
  const keyResourceUri = `${root}/.keys/group.json`;
  const groupKeyVaultKey = `${groupKeyPrefix}:${circleId}`;

  // DURABILITY — the per-circle pod is an EPHEMERAL pseudo-pod (its group-key resource
  // dies on reload), but the controller key + sealing identity persist in the vault. So
  // persist the group-key resource to the vault too: RESTORE it into the fresh pod BEFORE
  // bootstrap (which then finds it + no-ops, keeping the SAME group key), and SAVE it after.
  // Result: a sealed circle's group key survives a reload, so previously-sealed content
  // (the posts live in the durable pinboard store) stays decryptable. Use a durable vault
  // (VaultIndexedDB on web, VaultAsyncStorage on mobile) for cross-session durability.
  // The pod WebIDs members gave at redemption (roster ref → WebID): kept on THIS device only, never on the roster or
  // the pod, so the next boot's roster seed grants and later revokes the identity a member's pod session holds.
  const podAgentsVaultKey = `${groupKeyPrefix}:pod-agents:${circleId}`;
  // WHO EACH KEY WAS GRANTED FOR, by THIS device (the audience round's only source): written when this device's grant
  // ADDED the key to the file, never when the key was already a recipient (so presenting someone else's address finds
  // the key there and leaves no note); the first note for a key stands; this device's revoke removes it. Beside the
  // pod-agents note: this device only, never on the pod, the roster or the lane.
  const holderNotesVaultKey = `${groupKeyPrefix}:key-holders:${circleId}`;
  // A note that is THERE but does not parse is kept as it is and never saved over (read as empty, the next save wrote
  // an empty or one-entry map over it): the notes are read-only until it is mended, a note asked for is refused.
  const holderRead = await readJsonCopy(vault, holderNotesVaultKey);
  const holdersUnreadable = holderRead === UNREADABLE;
  let holderNotes = holdersUnreadable || !holderRead || typeof holderRead !== 'object' ? {} : holderRead;
  const saveHolderNotes = async () => { if (holdersUnreadable) return; try { await vault.set(holderNotesVaultKey, JSON.stringify(holderNotes)); } catch { /* best-effort */ } };
  // THE DEVICE KEYS THIS DEVICE BANNED by a ceremony's own call: the audience round grants what the roster shows, and the
  // roster may still show a lost device's address when the ban is done before its retirement folds. A banned device's
  // address never comes back (a new device has a new one). Unreadable: nothing is granted by the round.
  const bannedVaultKey = `${groupKeyPrefix}:banned-devices:${circleId}`;
  const bannedRead = await readJsonCopy(vault, bannedVaultKey);
  const bannedUnreadable = bannedRead === UNREADABLE;
  const bannedKeys = new Set(!bannedUnreadable && Array.isArray(bannedRead) ? bannedRead : []);
  // THE KEYS THE AUDIENCE ROUND TOOK OUT because their member's current person key no longer vouched for them: whose, and
  // in which stay of that member (the hash of the join it was), and out of which version. Granted again in the SAME stay,
  // such a device also gets the versions after that one; a member who left and joined again is in another stay, so never
  // what was sealed while out.
  const droppedVaultKey = `${groupKeyPrefix}:dropped-holders:${circleId}`;
  const droppedRead = await readJsonCopy(vault, droppedVaultKey);
  const droppedUnreadable = droppedRead === UNREADABLE;
  const droppedHolders = new Map(!droppedUnreadable && droppedRead && typeof droppedRead === 'object' ? Object.entries(droppedRead) : []);
  const saveDropped = async () => { if (droppedUnreadable) return; try { await vault.set(droppedVaultKey, JSON.stringify(Object.fromEntries(droppedHolders))); } catch { /* best-effort */ } };
  // THE KEYS TAKEN OUT HERE, whosever they were: a removal drops the notes about the person, and a key of the circle that
  // comes by the lane after it must still be seen to reach them. One let in again leaves the list.
  const takenVaultKey = `${groupKeyPrefix}:taken-out:${circleId}`;
  const takenRead = await readJsonCopy(vault, takenVaultKey);
  const takenUnreadable = takenRead === UNREADABLE;
  const takenKeys = new Set(!takenUnreadable && Array.isArray(takenRead) ? takenRead : []);
  const saveTaken = async () => { if (takenUnreadable) return; try { await vault.set(takenVaultKey, JSON.stringify([...takenKeys])); } catch { /* held for this session */ } };
  const keyHolders = {
    wasTakenOut: (key) => takenKeys.has(key) || bannedKeys.has(key),
    async markTakenOut(keys) { const n = takenKeys.size; for (const k of keys ?? []) takenKeys.add(k); if (takenKeys.size > n) await saveTaken(); },
    droppedIn: (key) => droppedHolders.get(key) ?? null,
    async markDropped(key, person, admission, version) { droppedHolders.set(key, { person, admission: admission ?? null, version }); await saveDropped(); },
    async clearDropped(key) { if (droppedHolders.delete(key)) await saveDropped(); },
    isBanned: (key) => bannedUnreadable || bannedKeys.has(key),
    async ban(key) {
      if (typeof key !== 'string' || !key || bannedKeys.has(key)) return;
      bannedKeys.add(key);
      if (!bannedUnreadable) { try { await vault.set(bannedVaultKey, JSON.stringify([...bannedKeys])); } catch { /* held for this session */ } }
    },
    of: (key) => (typeof holderNotes[key] === 'string' ? holderNotes[key] : null),
    /** Every key noted for this person: each of their devices this device let in. */
    keysOf: (person) => Object.keys(holderNotes).filter((k) => holderNotes[k] === person),
    async note(key, person) {
      if (takenKeys.delete(key)) await saveTaken();
      if (holdersUnreadable) return false;
      if (typeof key !== 'string' || !key || typeof person !== 'string' || !person || holderNotes[key]) return false;
      holderNotes[key] = person; await saveHolderNotes(); return true;
    },
    async forget(key) { await keyHolders.clearDropped(key); if (holdersUnreadable || !(key in holderNotes)) return false; delete holderNotes[key]; await saveHolderNotes(); return true; },
    forgetPerson: async (person) => {
      for (const [k, d] of [...droppedHolders]) if (d?.person === person) await keyHolders.clearDropped(k);
      if (holdersUnreadable) return 0; let n = 0; for (const [k, p] of Object.entries(holderNotes)) if (p === person) { delete holderNotes[k]; n += 1; } if (n) await saveHolderNotes(); return n;
    },
  };
  // …and those the agent noted before each move, also where this device had no producer here then: banned before anything
  // below reads or changes the key, so no round finds the key moved on and the address left not banned
  let leftHere = []; try { leftHere = typeof leftKeys === 'function' ? leftKeys() ?? [] : []; } catch { leftHere = []; }
  for (const k of leftHere) if (k !== pairNow().publicKey) await keyHolders.ban(k);
  const podAgentsRead = await readJsonCopy(vault, podAgentsVaultKey);
  const podAgentsUnreadable = podAgentsRead === UNREADABLE;   // kept as it is: never written back from an empty start
  const savedPodAgents = podAgentsUnreadable || !podAgentsRead || typeof podAgentsRead !== 'object' ? {} : podAgentsRead;

  // Include THIS device's own per-circle sealing identity in the bootstrap roster, so the
  // local member is a recipient of the group key and can seal/open the circle's content
  // (otherwise only the abstract controller key could). Dedupe by publicKey.
  const selfEntry = { webId: `circle:${circleId}:self`, publicKey: selfKey.publicKey, role: 'member' };
  const fullRoster = roster.some((m) => m?.publicKey === selfKey.publicKey) ? roster : [...roster, selfEntry];
  // ONLY A DEVICE THAT MAY ADMIT ESTABLISHES THE CIRCLE'S FIRST KEY. In a circle without a pod every device 'owns' the
  // root (its own local store), so a member's producer minted its own first key (at its bootstrap, and in addMember
  // when its key store was empty) and sealed under it, unreadable to the founder (2026-11-14). A member's device takes
  // the key from the key log instead (strategyFromKeyLog).
  const laneAnswered = async () => { if (!keyLane) return true; try { return (await keyLane.answered()) === true; } catch { return false; } };
  const notKnownYet = (why) => Object.assign(new Error(`createCirclePodProducer: ${why} (${circleId})`), { code: 'ESTABLISH_NOT_KNOWN' });
  let mayMint = true;
  if (typeof mayEstablish === 'function') {
    let answer = null;
    try { answer = await mayEstablish(); } catch { answer = null; }
    // CANNOT TELL (the roster not readable, or not holding this self yet): no producer YET, as a missing key pair —
    // the shell keeps nothing and asks again at the next ask (never 'may', never 'may not' kept for good)
    if (answer !== true && answer !== false) {
      throw notKnownYet('cannot tell yet whether this device may establish the circle\'s first key');
    }
    mayMint = answer;
  }
  const controlAgent = createCircleControlAgent({
    circleId, storagePosture, podClient,
    sharing: sharing ?? memorySharing(),
    controllerKey, circleRootUri: root, roster: fullRoster, podAgents: savedPodAgents, mayEstablish: mayMint,
    highestSeen: keyLane ? async () => highestKeyVersion(await keyLane.events()) : null, mayRotate: laneAnswered,
    // the older random key never lets this device in: where the own address was put out it may still be listed. Only where
    // the own address is listed does it open what else it opened (the versions before, for taking it out of them)
    formerKeys: (key) => [keptPair, (key?.recipients ?? []).includes(pairNow().publicKey) ? olderPair : null].filter(Boolean), onListed,
    // No-pod distribution: the control agent fans every versioned key AS a log key-event through this
    // sink (rotation on remove → fanned to the REMAINING members only, backward secrecy). Absent → pod-only.
    keyEventLog,
  });

  /** Save the pod's current group-key resource to the vault (call after bootstrap + each membership change). */
  async function persistGroupKey() {
    try {
      const r = await podClient.read(keyResourceUri, { decode: 'text' });
      const body = typeof r === 'string' ? r : r?.content;
      if (body != null) await vault.set(groupKeyVaultKey, typeof body === 'object' ? JSON.stringify(body) : String(body));
    } catch { /* best-effort */ }
    try { if (controlAgent?.podAgents && !podAgentsUnreadable) await vault.set(podAgentsVaultKey, JSON.stringify(controlAgent.podAgents())); } catch { /* best-effort */ }
  }

  // The vault copy goes back ONLY where the pod holds nothing (the in-memory pod after a reload); on a pod that holds the
  // file, the pod wins and the copy is refreshed from it below (persistGroupKey). Through the one key-resource write.
  if (ownsRoot && controlAgent) {
    const saved = await readJsonCopy(vault, groupKeyVaultKey);
    if (saved === UNREADABLE) {
      // a copy that cannot be read: harmless where the pod holds the file (the pod wins, the copy is refreshed from
      // it below); on an empty pod a bootstrap would mint a NEW key and save it over the copy, and every row sealed
      // under the old key would be lost. Not built, nothing changed, as an unreadable controller key.
      let podHolds = false;
      try { const r = await podClient.read(keyResourceUri, { decode: 'text' }); podHolds = (typeof r === 'string' ? r : r?.content) != null; } catch { podHolds = false; }
      if (!podHolds) {
        throw Object.assign(new Error(`The circle's key copy on this device could not be read; nothing was changed (${circleId})`), { code: 'key-unreadable', what: 'group-key-copy' });
      }
    } else if (saved) {
      try { await controlAgent.restoreIfEmpty(saved); } catch (err) { console.warn(`[circlePods] the saved copy of circle ${circleId}'s key was not put back:`, err?.message ?? err); }
      // THE COPY DID NOT GET BACK (the write failed) and there is still no file: a first key now would stand beside the
      // circle's own, and be saved over the copy. No producer yet; the shell asks again and the copy is tried again.
      if (mayMint && !(await controlAgent.keyStore.read())) throw notKnownYet('the saved copy of the circle\'s key could not be put back');
    }
    // NO KEY FILE AND NO COPY OF IT: a first start, or an owner who restored on a new phone in a circle without a pod.
    // The circle may have its key all the same, on this device's key lane: a first key made beside it would give two
    // keys one version number, and a removed member could go on reading. So the lane's, once it answered.
    if (!saved && mayMint && keyLane && !(await controlAgent.keyStore.read())) {
      if (!(await laneAnswered())) throw notKnownYet('the circle\'s key history has not answered this device yet');
      const fromLane = foldKeyEvents(await keyLane.events(), { groupId: circleId });
      if (fromLane) await controlAgent.restoreIfEmpty(fromLane);
    }
    // THE KEPT PAIR IS THERE BUT CANNOT BE READ: harmless where the key lists this device's address now (it is written anew
    // when that is seen). Where it does not, that pair was the way back in: not built, nothing written over it.
    if (keptRead === UNREADABLE || (keptRead && !keptPair)) {
      const lists = (await controlAgent.keyStore.read())?.recipients ?? null;
      if (lists && !lists.includes(pairNow().publicKey)) {
        throw Object.assign(new Error(`The key this device holds in the circle could not be read; nothing was changed (${circleId})`), { code: 'key-unreadable', what: 'own-key' });
      }
    }
  }
  if (bootstrap && ownsRoot && controlAgent && mayMint) { await controlAgent.bootstrap(); await persistGroupKey(); }
  // A re-key that was cut off: the own pair let in by the one kept, at the start. On the device that owns the root only.
  if (ownsRoot && controlAgent) {
    try {
      if (!(await controlAgent.settleOwnKey()) && (await controlAgent.keyStore.read())) console.warn(`[circlePods] circle ${circleId}'s key lists no key of this device: it can let nobody in`);
      await persistGroupKey();
    }
    catch (err) { console.warn(`[circlePods] this device's own key is not in circle ${circleId}'s key yet:`, err?.message ?? err); }
  }
  // The random key of an older build: out of every version, with one rotation, then out of the vault. While the key
  // history has not answered nothing is rotated (KEY_HISTORY_PENDING): the next start tries again.
  if (ownsRoot && controlAgent && olderPair) {
    try {
      const lists = (f) => [f, ...(f?.history ?? [])].some((v) => (v?.recipients ?? []).includes(olderPair.publicKey));
      const key = await controlAgent.keyStore.read();
      if (mayMint && lists(key) && (key.recipients ?? []).includes(pairNow().publicKey)) {
        await controlAgent.revokeRecipient({ publicKey: olderPair.publicKey, policy: 'ban' });
        await keyHolders.markTakenOut([olderPair.publicKey]);
        await persistGroupKey();
      }
      if (key && !lists(await controlAgent.keyStore.read())) await vault.delete?.(olderSlot);
    } catch (err) { console.warn(`[circlePods] the older key of this device is still in circle ${circleId}'s key:`, err?.message ?? err); }
  }

  // `keyFromLog`: a member's device of a circle whose root it holds locally (no pod) but whose first key it may not
  // establish: its key is the KEY LOG's (strategyFromKeyLog), never a copy in its own store that would not move on
  return { circleId, storagePosture, sealingIdentity, controlAgent, podClient, circleRootUri: root, persist: persistGroupKey, ownsRoot, keyFromLog: ownsRoot && !mayMint, keyHolders, keyLane,
    // asked now, not as it was at the build: an admin who was demoted keeps a key file
    mayEstablishNow: async () => { if (typeof mayEstablish !== 'function') return true; try { return await mayEstablish(); } catch { return null; } },
    rotatePast: createRotatePastBrake(rotatePast) };
}

/**
 * A control-agent ROUTER for the single pinboard agent: pinboard fires one `controlAgent`'s
 * `addMember`/`removeMember` on every membership event (carrying `groupId`), and this
 * routes each to the matching per-circle producer's control agent + persists the rotated
 * group key. This is how MULTI-member sealed circles grow: redeem → the joiner's sealing
 * public key is wrapped into that circle's group key; leave → revoked + rotated. One pinboard
 * agent, N per-circle control agents (CLAUDE.md invariant #6).
 *
 * @param {(circleId:string) => (object|Promise<object|null>)} getProducer  resolve a circle's producer.
 * @returns {{ addMember: Function, removeMember: Function }}
 */
/**
 * Keep a joiner's pod WebID in this device's pod-agents note for a circle whose producer is not built yet: the producer
 * reads the note when it is built, and the seed's grant then names that WebID. Device-local (the producer's own vault
 * key): never the roster, the lane or the pod.
 * @param {{ vault: {get: Function, set: Function}, circleId: string, webId: string, podAgent: string, groupKeyPrefix?: string }} a
 */
export async function notePodAgentFor({ vault, circleId, webId, podAgent, groupKeyPrefix = storageName('circleGroupKey') }) {
  if (!vault || !circleId || !webId || typeof podAgent !== 'string' || !podAgent) return false;
  const key = `${groupKeyPrefix}:pod-agents:${circleId}`;
  let saved = {};
  try { const raw = await vault.get(key); if (raw) saved = JSON.parse(raw) ?? {}; } catch { saved = {}; }
  if (saved[webId] === podAgent) return false;
  await vault.set(key, JSON.stringify({ ...saved, [webId]: podAgent }));
  return true;
}

export function createCircleControlAgentRouter(getProducer, { refusals = null, memberStatusOf = null, audienceCheck = null, policyOf = null, ensureCirclePod = null, notePodAgent = null } = {}) {
  // Best-effort, and LOUD when it fails. Sealing degrading gracefully is the intended posture — a
  // membership event must not fail because a circle's pod is unreachable. But this catch sat between
  // the caller and every key operation, so a control-agent that threw looked exactly like one that
  // succeeded: the join/leave returned ok and nothing anywhere said the group key had not moved. It
  // also swallowed the throw BEFORE the callers' own reporting could see it, which is why a warning
  // belongs here and not only there. `what` names the operation that did not reach the key.
  // ONLY THE DEVICE THAT OWNS THE CIRCLE'S ROOT CHANGES THE KEY ON A MEMBERSHIP EVENT (`ownerOnly`). Every device hears
  // a join or a leave. A member's device that holds the key could wrap it for the newcomer and write the key file
  // (members may write the circle's container), and would then fail on the access grant, which only the pod's owner can
  // make: a key file written by a member, a race the owner's own write can lose, and a warning on every event. So a
  // device that does not own the root does not try, and says nothing (the same test the audience check uses). This
  // holds for another admin too: an admission by an admin who is not the owner reaches the key when the OWNER's
  // device next sees the event.
  const route = async (groupId, fn, what, { ownerOnly = false } = {}) => {
    if (!groupId || typeof getProducer !== 'function') return null;
    const prod = await getProducer(groupId);
    if (!prod?.controlAgent) return null;            // circle not sealed / producer not live → no-op (null: nothing routed)
    if (ownerOnly && prod.ownsRoot !== true) return null;   // not the key's owner: not this device's change to make
    // the control agent's own answer — or `{ routed: true }` — so a caller can tell a routed act from no producer
    try {
      const out = await fn(prod.controlAgent);
      await prod.persist?.();
      // after a membership event: one audience round on the key owner's device (its own rotation is not a membership
      // event, so a revoke there never starts another round). Through runRound, never beside it: two rounds on one circle
      // at once can drop a device before the other bans a retired address (oneAudienceRoundAtATime.test.js)
      if (typeof audienceCheck === 'function' && prod.ownsRoot === true) await runRound(groupId);
      return out ?? { routed: true };
    }
    catch (err) {
      console.warn(
        `[circlePods] ${what} did not reach circle ${groupId}'s group key → the key audience is unchanged:`,
        err?.message ?? err,
      );
      // a key change that was NOT made says so in the device's log, with its reason (never an id): another device kept
      // changing the key, or the roster could not say whether the member is still a member
      const reason = { KEY_WRITE_CONTENDED: 'key-write-contended', MEMBER_UNKNOWN: 'member-unknown', KEY_WRITE_UNCONDITIONED: 'key-write-unconditioned', KEY_HISTORY_PENDING: 'key-history-pending', NOT_A_KEY_HOLDER: 'not-a-key-holder' }[err?.code] ?? null;
      if (reason) (refusals ?? processRefusalLog()).note({ tag: 'key', lane: 'key', check: String(what).split(' ')[0], reason });
    }
  };
  // one audience round per circle at a time; a call during a round asks for exactly one more after it
  const rounds = new Map();   // groupId → { again }
  const runRound = async (groupId) => {
    const cur = rounds.get(groupId);
    if (cur) { cur.again = true; return cur.done; }
    const state = { again: false, done: null };
    rounds.set(groupId, state);
    state.done = (async () => {
      try {
        do {
          state.again = false;
          const prod = await getProducer(groupId);
          if (!prod?.controlAgent || prod.ownsRoot !== true) return;
          try { await audienceCheck(groupId, prod); } catch { /* said inside */ }
        } while (state.again);
      } finally { rounds.delete(groupId); }
    })();
    return state.done;
  };
  // a circle that seals or has a pod, whose producer is not built yet: built now. Answers whether the circle SEALS (a
  // policy that could not be read: yes, it cannot be told); false where nothing had to be built or nobody can say
  const buildFirst = async (groupId) => {
    if (!groupId || typeof ensureCirclePod !== 'function' || typeof policyOf !== 'function' || (await getProducer(groupId))?.controlAgent) return false;
    let seals = true;
    try {
      const policy = await policyOf(groupId);
      seals = policy?.policyPending === true || isSealedPosture(policy?.storagePosture);
      if (policy && (seals || circleHasPod(policy.pod))) await ensureCirclePod(groupId, policy);
    } catch { /* still none: the caller sees it */ }
    return seals;
  };
  return {
    /**
     * One audience round for a circle, now, on the device that owns its root (elsewhere nothing): what the membership
     * lane changed without a key call reaching this router (a member's address retired after a lost device).
     */
    async audienceRound(groupId) {
      if (!groupId || typeof getProducer !== 'function' || typeof audienceCheck !== 'function') return;
      await runRound(groupId);
    },
    async addMember({ webId, publicKey, role, groupId, podAgent = null, admittedBy = null }) {
      if (!webId || !publicKey) return;
      // AN ADMISSION NEVER ROUTES ITS GRANT TO NOTHING. The producer is built when the circle is opened; an admission
      // before that (the circle not opened since a restart) found none: no key change, no key event, the newcomer had no
      // key (and on a pod circle the joiner's pod WebID, which travels only to this grant, was lost). So: build the
      // producer now for any circle that seals or has a pod; with still none, keep the WebID in this
      // device's pod-agents note for the seed to use when the producer is built.
      await buildFirst(groupId);
      if (podAgent && typeof notePodAgent === 'function' && !(await getProducer(groupId))?.controlAgent) {
        try { await notePodAgent(groupId, webId, podAgent); } catch { /* nothing more to keep */ }
        return;
      }
      // asked again on EVERY compute of the key change: is the member still in after the admission this grant follows
      // (`admittedBy`: the join's hash; none: their last folded join)? in → go on, out → the change is dropped (the
      // removal stands), cannot place → MemberUnknownError: nothing written, refusal-logged
      const isMember = typeof memberStatusOf === 'function'
        ? async () => { const st = await memberStatusOf(groupId, webId, admittedBy); return st === 'in' ? true : st === 'out' ? false : null; }
        : null;
      await route(groupId, async (ca) => {
        const out = await ca.addMember({ webId, publicKey, role, podAgent, isMember });
        if (out?.added) { const prod = await getProducer(groupId); await prod?.keyHolders?.note?.(publicKey, webId); }
        return out;
      }, `granting ${webId}`, { ownerOnly: true });
    },
    /**
     * Answers `keyChange` beside the control agent's own answer: 'changed' (the key file lists none of their keys any
     * more); 'not-changed' (it was this device's to do, or nobody can say whose, and a key of theirs still opens what is
     * sealed until a later round gets through); 'not-here' (no key in this circle, or the owner's device changes it).
     * `addresses`: those the member's row named before they were removed; `othersAddresses`: those of who stays.
     */
    async removeMember({ webId, force, policy, groupId, addresses = [], othersAddresses = [] }) {
      if (!webId) return undefined;
      const seals = await buildFirst(groupId);
      const prod = typeof getProducer === 'function' && groupId ? await getProducer(groupId) : null;
      if (!prod?.controlAgent) return { keyChange: seals ? 'not-changed' : 'not-here' };
      const keysAt = (list) => (list ?? []).flatMap((a) => { try { return [sealingPublicKeyFromNetworkKey(a)]; } catch { return []; } });
      const notes = prod.keyHolders;
      const noted = notes?.keysOf?.(webId) ?? [];
      const theirs = keysAt(addresses);
      // A member writes their own row and can name an address that is somebody else's there. So by the row alone a key
      // goes out only when nobody who stays stands under it, it is not noted for another person, and it is not our own.
      const others = new Set(keysAt(othersAddresses));
      let own = null; try { own = (await prod.sealingIdentity?.publicKey?.()) ?? null; } catch { own = null; }
      const byRow = theirs.filter((k) => k !== own && !others.has(k) && (notes?.of?.(k) ?? webId) === webId);
      const out = await route(groupId, async (ca) => {
        // the member's list entry names one key; the notes and the row name every device's. The notes go only after the
        // write: when it failed, the audience round still knows whose the keys are
        const r = await ca.removeMember({ webId, force, policy, publicKeys: [...new Set([...noted, ...byRow])] });
        await notes?.markTakenOut?.(r?.taken);
        if (r?.removed || r?.taken?.length) await notes?.forgetPerson?.(webId);
        return r;
      }, `revoking ${webId}`, { ownerOnly: true });
      // route: null = nothing to route to, undefined = it threw. A device that takes its key from the log has none to change
      if (!out) return { keyChange: out === undefined && prod.keyFromLog !== true ? 'not-changed' : 'not-here' };
      // by the file, not by the act: one of their keys may be in it that nothing here took out
      const known = new Set([...noted, ...byRow, ...theirs.filter((k) => k !== own && !others.has(k)), ...(out.taken ?? [])]);
      let file = out.keyResource ?? null; try { file = (await prod.controlAgent.keyStore?.read?.()) ?? file; } catch { /* as the act left it */ }
      const still = (file?.recipients ?? []).some((k) => known.has(k));
      return { ...out, keyChange: !still && (out.removed === true || known.size > 0) ? 'changed' : 'not-changed' };
    },
    // Device-grained audience surgery (the custody arc): the member stays; one of their devices'
    // sealing keys joins or leaves the group key's audience. Owner-only like a join or a leave: the key container is
    // the owner's to write (a member holds read there), so a member's device does not try. A member's own new address
    // reaches the key when the owner's device hears its announce and grants it.
    async grantRecipient({ publicKey, groupId, ownerWebId = null, ownDevice = false }) {
      if (!publicKey) return;
      // a member's DEVICE joins the key's audience only while its OWNER is in (their last join, asked on every compute).
      // Only THIS device's own address (the point granting itself, a rotation past an old address: realAgent) says so
      // explicitly and asks nothing; a grant with neither an owner nor that flag is refused, never made unasked.
      if (!ownerWebId && ownDevice !== true) {
        console.warn(`[circlePods] enrolling a device in circle ${groupId} refused: no owner named`);
        (refusals ?? processRefusalLog()).note({ tag: 'key', lane: 'key', check: 'enrolling', reason: 'member-unknown' });
        return null;
      }
      const isMember = (typeof memberStatusOf === 'function' && ownerWebId)
        ? async () => { const st = await memberStatusOf(groupId, ownerWebId, null); return st === 'in' ? true : st === 'out' ? false : null; }
        : null;
      return route(groupId, async (ca) => {
        // a banned key is not let in at the door either: its address can still be on the person's row, and announced again
        if (ownDevice !== true && (await getProducer(groupId))?.keyHolders?.isBanned?.(publicKey)) return { granted: false, banned: true };
        const out = await ca.grantRecipient?.({ publicKey, isMember });
        if (out?.granted && ownerWebId) { const prod = await getProducer(groupId); await prod?.keyHolders?.note?.(publicKey, ownerWebId); }
        return out;
      }, 'enrolling a device', { ownerOnly: true });
    },
    async revokeRecipient({ publicKey, policy, groupId }) {
      if (!publicKey) return;
      return route(groupId, async (ca) => {
        // noted before the write: the round that follows it must not grant the key back (policy: a ban by default)
        if (policy !== 'graceful') await (await getProducer(groupId))?.keyHolders?.ban?.(publicKey);
        const out = await ca.revokeRecipient?.({ publicKey, policy });
        if (out?.rotated) { const prod = await getProducer(groupId); await prod?.keyHolders?.forget?.(publicKey); }
        return out;
      }, 'revoking a device', { ownerOnly: true });
    },
  };
}

/**
 * The router's `memberStatusOf`, over the waist: pinboard's memberStatus (in / out / null). A read that fails answers
 * null (cannot say), never a yes.
 * @param {(app:string, op:string, args:object) => Promise<any>} callSkill
 * @returns {(groupId:string, webid:string, after:(string|null)) => Promise<'in'|'out'|null>}
 */
export function memberStatusReader(callSkill) {
  return async (groupId, webid, after = null) => {
    if (typeof callSkill !== 'function') return null;
    try {
      const r = await callSkill('pinboard', 'memberStatus', { groupId, webid, ...(after ? { after } : {}) });
      return r?.status === 'in' || r?.status === 'out' ? r.status : null;
    } catch { return null; }
  };
}

/**
 * Which STAY a member is in, over the waist: `{ admission }` (the join it began with; null for a founder) while they are
 * in, null when they are not or it cannot be said.
 * @param {(app:string, op:string, args:object) => Promise<any>} callSkill
 * @returns {(groupId:string, webid:string) => Promise<{admission:(string|null)}|null>}
 */
export function memberStayReader(callSkill) {
  return async (groupId, webid) => {
    try {
      const r = await callSkill('pinboard', 'memberStatus', { groupId, webid });
      return r?.status === 'in' ? { admission: r.admission ?? null } : null;
    } catch { return null; }
  };
}

/**
 * Seed a sealed circle's group-key roster with members who joined BEFORE its producer was
 * live: list the circle's members and route each through the control-agent router so the group
 * key is wrapped to them too. Idempotent-ish (re-wrapping an existing recipient is harmless).
 * Best-effort; needs a live producer for `circleId` in the router.
 *
 * A roster row carries `sealingPublicKey` only when the joiner supplied one at redemption, which
 * the live join flow does not — so this used to wrap the key for nobody and seed an empty roster.
 * The sealing key is a deterministic function of the member's network key, so `deriveSealingKey`
 * is INJECTED (the same shape `recipientAddrsFromRoster` and `shareRecipients` use) and fills in
 * whenever the row has none.
 *
 * @param {{ callSkill:Function, circleId:string, router:{addMember:Function},
 *          deriveSealingKey?:(networkKey:string)=>string }} a
 * @returns {Promise<number>} how many members were (re)wrapped.
 */
export async function seedCircleRoster({ callSkill, circleId, router, deriveSealingKey = null } = {}) {
  if (typeof callSkill !== 'function' || !circleId || typeof router?.addMember !== 'function') return 0;
  let members = [];
  try {
    const res = await callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
    members = Array.isArray(res?.members) ? res.members : [];
  } catch { return 0; }
  let n = 0;
  for (const m of members) {
    if (!m?.webid) continue;
    let publicKey = m.sealingPublicKey ?? m.sealingPubKey ?? null;
    if (!publicKey && typeof deriveSealingKey === 'function') {
      const net = m.circleAddress ?? m.pubKey ?? m.webid;
      try { publicKey = net ? deriveSealingKey(net) : null; } catch { publicKey = null; }
    }
    if (!publicKey) continue;
    try { await router.addMember({ webId: m.webid, publicKey, role: m.role, groupId: circleId }); n += 1; }
    catch { /* best-effort per member */ }
  }
  return n;
}
