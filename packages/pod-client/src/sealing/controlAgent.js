// controlAgent.js — the household control-agent. Applies pod ACL grant/revoke AND group-key rotation
// TOGETHER on membership events, so "join the circle → get pod access; leave → lose it" is one operation
// no human need be online for. Wraps `sharing` (ACL, packages/pod-client/src/sharing) + the versioned key
// resources (groupKeyResource.js). The agent is itself a key-holder (a recipient of every key resource),
// so it can always unwrap to re-wrap on grant.
//
// Invariants:
//   • at least one ADMIN always remains — removing the last admin throws (unless `force`);
//   • the pod OWNER is break-glass — a `force` removal bypasses the admin guard (they hold the pod anyway).
//
// Pure orchestration: pod I/O is injected — `sharing.grant/revoke`, and a `keyStore` {read,write} that
// persists the key resource to the pod (e.g. /.keys/group-vN.json via a SealedPodClient or PodClient).
//
// THE STORED RESOURCE IS WHO HOLDS THE KEY. Every change here is computed on the resource as stored, through the
// shared key-resource write (keyResourceWrite.js: serialised in this process, compare-and-swap across devices when
// the store offers `writeIfUnchanged`). A join adds ONE key to the stored recipients; it never rebuilds the list
// from this agent's in-memory roster, which knows nothing of a device enrolled by grantRecipient, a canonical-share
// grantee, or a member another device of the founder added — a rebuild silently took the key from all of them.

import { grantMember, grantMissedVersions, sealInHolder, rotateGroupKeyResource, buildGroupKeyResource, banFromHistory, unwrapGroupKey } from './groupKeyResource.js';
import { buildKeyEvent, keysNotIn, withKeys } from './keyEventsLog.js';
import { generateGroupKey } from './envelope.js';
import { changeKeyResource } from './keyResourceWrite.js';

/** The roster could not say whether the member is still a member: the join's key change is NOT made (never a yes). */
export class MemberUnknownError extends Error {
  constructor() {
    super('the roster cannot say yet whether this member is still a member — the group key was not changed');
    this.name = 'MemberUnknownError';
    this.code = 'MEMBER_UNKNOWN';
  }
}

/** This device's history of the circle's key has not come back yet (a restored device): the key is NOT changed. */
export class KeyHistoryPendingError extends Error {
  constructor() {
    super('the circle\'s key history has not answered this device yet — the group key was not changed');
    this.name = 'KeyHistoryPendingError';
    this.code = 'KEY_HISTORY_PENDING';
  }
}

/** The stored key does not list this device's own key: it was put out, or never let in. It changes nothing in that key. */
export class NotAKeyHolderError extends Error {
  constructor() {
    super('the circle\'s key does not list this device — the group key was not changed');
    this.name = 'NotAKeyHolderError';
    this.code = 'NOT_A_KEY_HOLDER';
  }
}

function normalizeMember(m) {
  if (!m || !m.webId || !m.publicKey) throw new Error('control-agent: member needs { webId, publicKey }');
  const out = { webId: String(m.webId), publicKey: String(m.publicKey), role: m.role === 'admin' ? 'admin' : 'member' };
  // podAgent: the Solid WebID the member's pod session signs in as. The roster ref (webId) names the member and
  // keys the group-key wrap; it is not an identity any pod session holds, so a read grant to it opens nothing.
  // When the member said their pod WebID, the ACL grant goes to it instead. It stays here, in this agent's state.
  if (typeof m.podAgent === 'string' && /^https?:\/\//.test(m.podAgent.trim())) out.podAgent = m.podAgent.trim();
  return out;
}

/** The identity the ACL grant names for a member: their pod WebID when known, else the roster ref (today's). */
const aclAgentOf = (m) => m.podAgent ?? m.webId;

/**
 * Create the household control-agent: applies pod ACL grant/revoke AND group-key rotation together
 * on membership events, so join/leave is a single operation. Enforces that at least one admin
 * remains (`force` bypasses); pure orchestration — pod I/O is injected via `sharing` + `keyStore`.
 *
 * @param {object} a
 * @param {{ grant: Function, revoke: Function, ownerOnly?: Function }} a.sharing  ACL grant/revoke (createClientSharing);
 *   `ownerOnly({ containerUri })`, when the sharing has it, makes a container writable by the pod's owner alone
 * @param {string} a.containerUri                                 the circle's shared container
 * @param {{ read: () => any, write: (res:any) => any }} a.keyStore  reads/writes the key resource on the pod
 * @param {{ publicKey: string, privateKey: string }} a.controllerKey  the agent's own keypair, always a recipient: the one
 *   of this device's address in the circle. Read at every use, so a host may hand in one that follows a re-key.
 * @param {(key: object|null) => Array<{publicKey, privateKey}>} [a.formerKeys]   pairs of this device that may open that stored
 *   key beside `controllerKey`: the one it was listed under before a re-key. A key that lists one of them and not `controllerKey` gets `controllerKey` sealed in at the next write: a re-key moves the address first.
 * @param {(pair: {publicKey, privateKey}) => any} [a.onListed]   told after each write or read here that the key lists this
 *   pair: from then on the host may let the former ones go.
 * @param {string[]} [a.modes]                                    ACL modes granted to members (default read+write)
 * @param {string} [a.keyContainerUri]                            the container holding the key resource. When given,
 *   it is made writable by the pod's owner alone (`sharing.ownerOnly`, once, before the first grant): a member reads
 *   the key through the container's grant but cannot write it, so another app version on a member's device cannot
 *   wrap the key to a key of its choosing or rotate a holder out. The pod refuses the write; nothing here has to.
 * @param {Array<{webId,publicKey,role}>} [a.roster]             initial member roster
 * @param {{ append: (event:object) => any }} [a.keyEventLog]     optional log sink — when present, every key
 *   establishment/grant/rotation ALSO emits the versioned key AS a log key-event (self-distributing, no-pod).
 *   The pod key resource is still written (defence-in-depth); the LOG is the source. Absent → pod-only, unchanged.
 * @param {string} [a.groupId]                                    circle id stamped onto emitted key-events.
 * @param {Record<string,string>} [a.podAgents]                   roster ref → pod WebID, as the host saved it
 *   (local to this device, never on the roster). A member re-added without one (a reload's roster seed) gets
 *   the saved one back, so a later removal revokes the identity the grant actually named.
 * @param {() => (number|Promise<number>)} [a.highestSeen]     the highest version this device's key lane holds: a new
 *   version is above it, as it is above the stored one.
 * @param {() => (boolean|Promise<boolean>)} [a.mayRotate]       asked before a key is taken away from anyone; anything
 *   but true → KeyHistoryPendingError, nothing changed. Absent: always.
 */
export function createControlAgent({ sharing, containerUri, keyStore, controllerKey, modes = ['read', 'write'], keyContainerUri = null, roster = [], revokeMeshProof = null, keyEventLog = null, groupId = null, podAgents = {}, mayEstablish = true, highestSeen = null, mayRotate = null, formerKeys = null, onListed = null }) {
  if (!sharing || typeof sharing.grant !== 'function' || typeof sharing.revoke !== 'function') {
    throw new Error('createControlAgent: sharing with grant/revoke required');
  }
  if (!keyStore || typeof keyStore.read !== 'function' || typeof keyStore.write !== 'function') {
    throw new Error('createControlAgent: keyStore with read/write required');
  }
  if (!controllerKey || !controllerKey.publicKey || !controllerKey.privateKey) {
    throw new Error('createControlAgent: controllerKey { publicKey, privateKey } required');
  }
  const savedPodAgents = { ...(podAgents ?? {}) };
  // A member's pod access is the circle's container as granted. The key container is the owner's alone to write: an
  // allow on it cannot narrow what the container's grant passes down (allows add up), so the sharing writes ONE deny of
  // write there for every agent but the owner, before this agent grants anyone anything (idempotent; a failure throws,
  // so no member is let in while a member could still write the key).
  let keysOwnerOnly = null;
  const keysOwnerOnlyOnce = () => {
    if (!keyContainerUri || typeof sharing.ownerOnly !== 'function') return null;
    if (!keysOwnerOnly) keysOwnerOnly = Promise.resolve(sharing.ownerOnly({ containerUri: keyContainerUri })).catch((e) => { keysOwnerOnly = null; throw e; });
    return keysOwnerOnly;
  };
  const grantAccess = async (agent) => {
    await keysOwnerOnlyOnce();
    await sharing.grant({ containerUri, agent, modes });
  };
  const revokeAccess = (agent) => sharing.revoke({ containerUri, agent, modes });
  const withSavedPodAgent = (m) => (m.podAgent || !savedPodAgents[m.webId]) ? m : normalizeMember({ ...m, podAgent: savedPodAgents[m.webId] });
  let members = roster.map(normalizeMember).map(withSavedPodAgent);
  const above = async () => (typeof highestSeen === 'function' ? (await highestSeen()) ?? 0 : 0);
  const askMayRotate = async () => { if (typeof mayRotate === 'function' && (await mayRotate()) !== true) throw new KeyHistoryPendingError(); };
  const formers = (key) => (typeof formerKeys === 'function' ? formerKeys(key) ?? [] : []).filter((k) => k?.privateKey && k.publicKey !== controllerKey.publicKey);
  /** Every private key of this device that may open the stored key: its own now first, then the ones before it. */
  const openers = (key) => [controllerKey.privateKey, ...formers(key).map((k) => k.privateKey)];
  /**
   * EVERY WRITE OF THE KEY GOES THROUGH HERE. The change is computed on the key with this device's own pair in it: sealed
   * in by a former pair where the key lists only that one, in the same write, every version that pair opens. So no change
   * depends on the steps of a re-key having been finished. When the change itself is nothing, the sealing in is still
   * written and goes out as a key event, and the caller reads "nothing written", with the key as it is now as `base`.
   *
   * ONLY A DEVICE THE KEY LISTS CHANGES IT. A device that was put out may still reach the pod, and a rotation opens
   * nothing: it would list its own key in the new version and be back in. So a change by a device that is not listed
   * after the sealing in throws (NotAKeyHolderError) and writes nothing.
   */
  async function change(compute) {
    let letIn = null;
    const { written, base } = await changeKeyResource(keyStore, async (raw) => {
      const cur = raw ? formers(raw).reduce((res, k) => sealInHolder(res, { holder: controllerKey.publicKey, openerPrivateKey: k.privateKey }), raw) : raw;
      const listed = !raw || (cur.recipients ?? []).includes(controllerKey.publicKey);
      let next;
      // a grant opens the key to wrap it, which fails by itself where this device is not listed: the same answer
      try { next = await compute(cur); } catch (err) { throw listed || err?.code ? err : new NotAKeyHolderError(); }
      if (next && !listed) throw new NotAKeyHolderError();
      letIn = !next && cur !== raw ? cur : null;
      return next ?? letIn;
    });
    const now = written ?? base; const own = { publicKey: controllerKey.publicKey, privateKey: controllerKey.privateKey };
    if (typeof onListed === 'function' && (now?.recipients ?? []).includes(own.publicKey)) await onListed(own);
    if (!written || !letIn) return { written, base };
    await emitKeyEvent(written);
    return { written: null, base: written };
  }
  const recipientsWithController = (pubs) => [...new Set([...pubs, controllerKey.publicKey])];

  /** Emit the just-written key RESOURCE as a log key-event too, so the SAME versioned key self-distributes with
   *  no pod (the resource is defence-in-depth; the log is the source). Best-effort: a sink failure never breaks
   *  the membership op — the pod resource still carries the key. No-op when no `keyEventLog` was injected. */
  async function emitKeyEvent(resource) {
    if (!keyEventLog || typeof keyEventLog.append !== 'function' || !resource) return;
    try {
      const groupKey = unwrapGroupKey(resource, controllerKey.privateKey);   // the controller is always a recipient
      await keyEventLog.append(buildKeyEvent({
        groupId, version: resource.version, groupKey, recipients: resource.recipients,
      }));
    } catch { /* the log key-event is best-effort; the pod resource remains the fallback */ }
  }

  /** Build the initial key resource for the current roster (idempotent — no-op if one exists). SINGLE-FLIGHT: the
   *  check and the write are two awaits apart, so callers that overlapped there each minted their own "version 1"
   *  key; a second caller now waits for the first instead. */
  let bootstrapping = null;
  function bootstrap() {
    if (!bootstrapping) bootstrapping = bootstrapOnce().finally(() => { bootstrapping = null; });
    return bootstrapping;
  }
  async function bootstrapOnce() {
    // a device that may not establish the circle's first key never mints one, by any path (its key comes by the key log)
    if (mayEstablish !== true) return null;
    const { written } = await change((cur) => (cur ? null : buildGroupKeyResource({
      version: 1, groupKey: generateGroupKey(), recipients: recipientsWithController(members.map((m) => m.publicKey)),
    })));
    if (written) await emitKeyEvent(written);
    return written;
  }

  /** The one write that takes device keys out (revokeRecipient, revokeRecipients). */
  async function takeOut({ publicKeys, policy, stillOut }) {
    let rotated = false; let taken = [];
    await askMayRotate();
    const { written, base } = await change(async (cur) => {
      const current = new Set(cur?.recipients ?? []);
      const past = new Set(policy === 'ban' ? (cur?.history ?? []).flatMap((h) => h?.recipients ?? []) : []);
      taken = [...new Set(publicKeys ?? [])].filter((k) => current.has(k) || past.has(k));
      if (taken.length && typeof stillOut === 'function') {
        const still = await stillOut(taken);
        taken = Array.isArray(still) ? taken.filter((k) => still.includes(k)) : [];
      }
      if (!taken.length) return null;
      rotated = taken.some((k) => current.has(k));
      for (const k of taken) current.delete(k);
      const next = rotated ? rotateGroupKeyResource({ previous: cur, recipients: recipientsWithController([...current]), above: await above() }) : cur;
      return policy !== 'ban' ? next
        : taken.reduce((res, k) => banFromHistory(res, { excludePubKey: k, controllerPrivateKey: controllerKey.privateKey }), next);
    });
    if (!written) return { keyResource: base ?? null, rotated: false, taken: [] };
    if (!rotated) return { keyResource: written, rotated: false, resealed: true, taken };
    await emitKeyEvent(written);
    return { keyResource: written, rotated: true, taken };
  }

  return {
    members: () => members.slice(),
    /** roster ref → pod WebID for every member who gave one: what the host saves locally (never on the roster). */
    podAgents: () => Object.fromEntries(members.filter((x) => x.podAgent).map((x) => [x.webId, x.podAgent])),
    bootstrap,
    /** This device's own pair sealed into the stored key where that lists only a former one (a re-key that was cut off):
     *  no rotation. Returns whether the key lists the own pair now. */
    async settleOwnKey() {
      const { base } = await change(() => null);
      return (base?.recipients ?? []).includes(controllerKey.publicKey);
    },
    /** The keys this device's key lane holds and the stored key does not (keysNotIn). */
    async lateKeys({ events }) {
      const cur = await keyStore.read();
      return cur ? keysNotIn(cur, events, openers(cur)) : [];
    },
    /** Take them into the stored key: no rotation, no key event (they came from the lane). */
    async takeLateKeys({ events }) {
      const { written } = await change((cur) => {
        const keys = openers(cur); const rows = cur ? keysNotIn(cur, events, keys) : [];
        return rows.length ? formers(cur).reduce((res, k) => sealInHolder(res, { holder: controllerKey.publicKey, openerPrivateKey: k.privateKey }), withKeys(cur, rows, keys)) : null;
      });
      return written ? 1 : 0;
    },
    /**
     * One rotation above the lane's highest version, to the current holders for whom `stays` says true (this controller
     * always): a key at or above the stored one reaches somebody who must not read on. Nothing when the stored key is
     * past `version` already.
     */
    async rotateAbove({ version, stays = () => true }) {
      await askMayRotate();
      const { written } = await change(async (cur) => (!cur || cur.version > version ? null
        : rotateGroupKeyResource({ previous: cur, recipients: recipientsWithController((cur.recipients ?? []).filter((k) => stays(k))), above: Math.max(version, await above()) })));
      if (written) await emitKeyEvent(written);
      return !!written;
    },
    /** Make the key container owner-write-only now, once per agent (the same single write a first grant makes). The key
     *  owner's audience round calls it at its start, so a circle whose members were all granted before the deny existed
     *  gets it on the owner's next start, not only at its next grant. Null when there is no key container or no
     *  `sharing.ownerOnly`; a refusal throws and the next call tries again. */
    keysOwnerOnly: keysOwnerOnlyOnce,

    /**
     * Join: grant ACL + add the member to the group key (O(1) re-wrap, or bootstrap the first key).
     *
     * `isMember` (optional) — asked on EVERY compute, so a join recomputed after a lost race on a base where the
     * member was just removed does not put them back: `true` adds, `false` drops this change (`{ dropped: true }`),
     * anything else (the roster cannot answer yet) throws MemberUnknownError — it never proceeds as a yes.
     */
    async addMember({ webId, publicKey, role = 'member', podAgent = null, isMember = null }) {
      const m = normalizeMember({ webId, publicKey, role, podAgent });
      // Idempotent: a member already holding the group key (same sealing public key) is a
      // no-op — no re-grant, no re-wrap, no roster duplication. Re-wrapping the SAME key to
      // the SAME recipient set would be harmless (same version, same group key) but would
      // duplicate the roster entry and churn the resource; skipping keeps "provision only
      // when the member set actually changed".
      const known = members.find((x) => x.publicKey === m.publicKey);
      if (known) {
        // the one change an existing member can bring: the pod WebID their read grant should name
        if (m.podAgent && known.podAgent !== m.podAgent) {
          await grantAccess(m.podAgent);
          if (known.podAgent) await revokeAccess(known.podAgent);
          members = members.map((x) => (x === known ? { ...x, podAgent: m.podAgent } : x));
        }
        return { keyResource: await keyStore.read(), members: members.slice() };
      }
      const mm = withSavedPodAgent(m);
      let dropped = false;
      const { written, base } = await change(async (cur) => {
        if (typeof isMember === 'function') {
          const answer = await isMember();
          if (answer === false) { dropped = true; return null; }   // removed meanwhile: the removal stands
          if (answer !== true) throw new MemberUnknownError();
          dropped = false;
        }
        if (!cur) {   // no key yet: the first one, sealed to this agent's roster + the joiner
          // …only on a device that may establish it; elsewhere nothing is written (the key arrives by the key log)
          if (mayEstablish !== true) return null;
          return buildGroupKeyResource({ version: 1, groupKey: generateGroupKey(), recipients: [...recipientsWithController(members.map((x) => x.publicKey)), m.publicKey] });
        }
        if ((cur.recipients ?? []).includes(m.publicKey)) return null;   // already holds this version
        return grantMember(cur, {
          newRecipient: m.publicKey, granterPrivateKey: controllerKey.privateKey,
          currentRecipients: recipientsWithController(cur.recipients ?? []),
        });
      });
      if (dropped) return { keyResource: base, members: members.slice(), dropped: true };
      // the key-event goes out as soon as the key change stands, before anything that can still throw: a retry after a
      // failed ACL grant finds the key already written and writes nothing, so an event left for later would never go
      if (written) await emitKeyEvent(written);   // the new roster's key-event — the added member is now a recipient in the log too
      // the pod access follows the key: granted only once the join stands (a dropped join opens nothing); a retry whose
      // key change was already made still grants it and takes the member in
      await grantAccess(aclAgentOf(mm));
      members = [...members, mm];
      // `added`: THIS call's write put the key in the file (it was not a recipient before) — what a holder note may follow
      return { keyResource: written ?? base, members: members.slice(), added: !!written };
    },

    /**
     * DEVICE-GRAINED audience surgery (the custody arc): a member's DEVICES each hold their own
     * sealing key (derived from their per-circle address — `sealingPublicKeyFromNetworkKey`), and
     * enrolling/revoking a device changes the key's AUDIENCE without touching the member roster
     * or the ACL — the MEMBER stays; one of their readers appears or disappears.
     */

    /** Enroll a device: wrap the current group key to one more recipient (no member-roster change). `missed`, asked on
     *  every compute: a version number also gives it the versions after that one (grantMissedVersions), each of them as
     *  a key event too; any other answer gives none. */
    async grantRecipient({ publicKey, isMember = null, missed = null } = {}) {
      if (typeof publicKey !== 'string' || !publicKey) throw new Error('grantRecipient: publicKey required');
      let dropped = false; let granted = false; let versions = [];
      const { written, base } = await change(async (cur) => {
        if (!cur) throw new Error('grantRecipient: no group key yet (bootstrap the circle first)');
        // the device's owner, asked on every compute (as a join is): out → no enrolment; no answer → nothing written
        if (typeof isMember === 'function') {
          const answer = await isMember();
          if (answer === false) { dropped = true; return null; }
          if (answer !== true) throw new MemberUnknownError();
          dropped = false;
        }
        granted = !(cur.recipients ?? []).includes(publicKey);
        const next = granted ? grantMember(cur, { newRecipient: publicKey, granterPrivateKey: controllerKey.privateKey, currentRecipients: cur.recipients ?? [] }) : cur;
        const after = typeof missed === 'function' ? await missed() : null;
        const back = Number.isFinite(after)
          ? grantMissedVersions(next, { recipient: publicKey, controllerPrivateKey: controllerKey.privateKey, after }) : { resource: next, versions: [] };
        versions = back.versions;
        return granted || versions.length ? back.resource : null;
      });
      if (!written) return { keyResource: base, granted: false, ...(dropped ? { dropped: true } : {}) };
      for (const row of versions) await emitKeyEvent(row);
      if (granted) await emitKeyEvent(written);
      return { keyResource: written, granted, ...(versions.length ? { missed: versions.length } : {}) };
    },

    /**
     * Revoke a device: rotate the group key to every current holder MINUS the device's sealing
     * key. `policy: 'ban'` additionally re-seals history to exclude it (the stolen-device
     * default — nothing pod-fetchable remains for the island; what it already downloaded cannot
     * be clawed back, by any system). A ban of a key that is in no current audience but still in the history (a
     * graceful rotation took it out first) re-seals the history without it: no rotation, no key event.
     */
    async revokeRecipient({ publicKey, policy = 'ban', stillOut = null } = {}) {
      if (typeof publicKey !== 'string' || !publicKey) throw new Error('revokeRecipient: publicKey required');
      return takeOut({ publicKeys: [publicKey], policy, stillOut: typeof stillOut === 'function' ? async (keys) => ((await stillOut()) === true ? keys : []) : null });
    },

    /**
     * Revoke several devices in ONE rotation: the group key moves once, to every holder minus all of them.
     * `stillOut(keys)`, asked on EVERY compute, answers which of them are still to go: one re-admitted between the
     * caller's read and this write is not rotated out. `taken` names the keys that left.
     */
    async revokeRecipients({ publicKeys, policy = 'ban', stillOut = null } = {}) {
      return takeOut({ publicKeys, policy, stillOut });
    },

    /**
     * Leave / remove — enforce ≥1 admin, revoke ACL + rotate the group key (forward secrecy) + revoke the
     * departed's MESH PROOF (the coupling fix: removal is complete, not just content-key rotation).
     *
     * `policy`:
     *   • `'graceful'` (default) — a normal leave/removal. Forward secrecy (no new content/mesh), but retained
     *     `history[]` is left intact, so the departed keeps access to content they ALREADY had (on their device).
     *   • `'ban'` — maximal revocation (intruder/hostile). Additionally re-seals `history[]` to EXCLUDE the
     *     departed, so no server-fetchable old key remains for them. (Content they already downloaded can't be
     *     clawed back — no system can — but everything the pod holds is denied.)
     */
    async removeMember({ webId, force = false, policy = 'graceful', publicKeys = [] }) {
      const target = members.find((x) => x.webId === String(webId));
      // `publicKeys`: the keys of the departing member's OTHER devices, which the list does not hold; never one that a
      // member who stays stands under in the list
      const staying = new Set(members.filter((x) => x !== target).map((x) => x.publicKey));
      const devices = (publicKeys ?? []).filter((k) => typeof k === 'string' && k && !staying.has(k));
      if (!target) {
        const r = devices.length ? await takeOut({ publicKeys: devices, policy, stillOut: null }) : { keyResource: await keyStore.read(), taken: [] };
        return { keyResource: r.keyResource, members: members.slice(), removed: false, taken: r.taken };
      }
      const adminCount = members.filter((x) => x.role === 'admin').length;
      if (!force && target.role === 'admin' && adminCount <= 1) {
        throw new Error('control-agent: cannot remove the last admin (≥1-admin invariant)');
      }
      await askMayRotate();
      await revokeAccess(aclAgentOf(target));
      delete savedPodAgents[target.webId];
      const remaining = members.filter((x) => x.webId !== target.webId);
      // Rotate to EVERY CURRENT KEY-HOLDER minus the departing member — not to the roster alone.
      //
      // This resource can hold recipients who are NOT roster members: an out-of-circle CANONICAL SHARE
      // (`createCanonicalShare.share`) grants by adding the recipient's sealing key here. Rotating to
      // `remaining` alone therefore evicted every such grantee as collateral whenever ANY member was removed
      // — a silent loss of access for someone unrelated to the removal (the same class as the grant-side drop
      // fixed in item-store/circleShareEnforcement; this is the third place it appeared, so the rule is:
      // a rotation's audience is derived from the CURRENT HOLDERS minus the departing party, never from the
      // roster alone). `cur.recipients` IS that holder set — every prior rotation already pruned it. And nothing
      // beside it: this agent's member list still names a device taken out since it was built, and adding the list
      // gave a lost phone the key back at the next removal of anybody.
      const gone = [...new Set([target.publicKey, ...devices])];
      const { written: next } = await change(async (cur) => {
        const holders = new Set(cur ? (cur.recipients ?? []) : remaining.map((x) => x.publicKey));
        for (const k of gone) holders.delete(k);   // the one party this rotation is meant to evict, with every device
        const rotated = rotateGroupKeyResource({ previous: cur, recipients: recipientsWithController([...holders]), above: await above() });
        return policy !== 'ban' ? rotated
          : gone.reduce((res, k) => banFromHistory(res, { excludePubKey: k, controllerPrivateKey: controllerKey.privateKey }), rotated);
      });
      // The rotation as a log key-event: sealed to the REMAINING recipients only, so the departed — absent from
      // it — never folds the new version in and cannot open post-removal content (backward secrecy, no pod).
      await emitKeyEvent(next);
      members = remaining;
      // ── Coupling: revoke the departed's mesh membership proof too (both policies). Best-effort:
      //    a failure is surfaced in the return, never silently swallowed and never left partial-then-thrown.
      let proofRevoked = false;
      if (typeof revokeMeshProof === 'function') {
        try { await revokeMeshProof(target); proofRevoked = true; }
        catch { proofRevoked = false; }
      }
      return { keyResource: next, members: members.slice(), removed: true, taken: gone, policy, banned: policy === 'ban', proofRevoked };
    },
  };
}
