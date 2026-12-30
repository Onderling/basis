/**
 * policyUpdateLane — a circle's POLICY travels the governance lane as a signed admin statement, and every member —
 * a joiner and a following device included — catches it up like the roster.
 *
 * The policy (storage posture, pod, features, sharing, the LLM posture, governance classes…) is CIRCLE state, but it
 * lived per device (`basis.circlePolicy.<id>`) and reached other members only through `broadcastCirclePolicy`: fired
 * when an admin SAVED settings, fire-and-forget, never caught up. So a member who joined after the founder created
 * the circle held no policy at all and read every axis at its default — a circle created sealed (p2) was sealed on
 * the founder's device and p0 on everyone else's (found 2026-09-25; Fable's ruling 2026-09-26: a lane, not a
 * bundle — a bundle is a snapshot, a lane is the truth).
 *
 * The same machinery the rules document already rides (`rulesUpdateLane.js`), one kind over:
 *
 *   write:  the shells' policy save (an admin's settings save, the create wizard's first write) calls the host's
 *           emitter, which appends a SIGNED `policy-update` statement (payload = the whole policy + a monotonic
 *           version) on the governance rail and fans it through the circle-governance broadcast.
 *   read:   the statement passes the rail's ingest gate like any governance statement; the APPLY step — kicked
 *           from the same governance onChange sites as the rules (live fan + catch-up) — re-verifies, keeps only
 *           statements whose author is an ADMIN on this device's roster (receiver-enforced authority), folds them
 *           (highest version wins; two admins at the same version: DENY-WINS per axis, the hash deciding the rest)
 *           and writes the device's policy store iff strictly newer than the head it holds.
 *   keep:   the winning ORIGINAL statement is kept beside the policy (the head store), so this device serves it at
 *           catch-up after the lane's audit window has compacted the entry — a member offline for weeks still
 *           converges, verifiably, from any peer.
 *
 * The governance fold ignores this kind (it branches on propose/vote/resolve): a policy-update is a carried fact.
 */
import { storageName } from './storageRegister.js';   // every storage name from the one register
import { judgePolicyChain, judgeWithProposals, proposalsOn } from './governanceReceiverGate.js';
import { GOVERNANCE_ACTIONS, GOVERNANCE_CLASSES, mergeCirclePolicy } from './circlePolicy.js';
import { processRefusalLog } from './refusalLog.js';
import { sealedKeyValue, jsonKv } from './localStoreSeal.js';
import { noteKeptPolicyChanges, provideKeptPolicyChanges } from './keptPolicyChanges.js';
import { forkedActJudge } from './forkedKeyActs.js';

export const POLICY_UPDATE_KIND = 'policy-update';

/**
 * Deny-wins, per axis, for two admins' statements at the SAME version: the more restrictive value wins, whoever
 * said it. Most restrictive first; a value not listed ranks after every listed one. Axes not here take the
 * hash-deciding statement's value — where no value is plainly the protective one, the convergent pick is enough.
 */
const DENY_ORDER = Object.freeze({
  storagePosture:   ['p2', 'p3', 'p1', 'p0'],        // the two CLIENT-sealed postures first (group-key, then recipient-wrap), the enclave's p1, plaintext last
  llmTool:          ['off', 'local', 'user', 'cloud'],
  sharePosture:     ['closed'],
  shareOutOfCircle: ['prohibit', 'notify', 'silent'],
  revealPolicy:     ['pairwise', 'open'],
  agents:           ['no', 'admin-approval', 'yes'],
  privateDm:        [false, true],
});

const rank = (order, v) => { const i = order.indexOf(v); return i < 0 ? order.length : i; };

/**
 * "WHO DECIDES" per act, strictest first (Opus re-reviewing the membership gate, 2026-11-13): two admins' settings at
 * one version used to take the whole `governance` part from the hash-first statement, so a tightening beside an
 * unrelated change was lost on every device by hash order alone, and the receiver gates judge by this merge. A vote of
 * all members asks the most consent; the admins together next; the drawn sample (held back) before any one admin.
 */
const GOVERNANCE_DENY_ORDER = Object.freeze(['member-vote', 'admin-quorum', 'random-sample', 'any-admin']);

/**
 * Merge policies stated at the same version into one, deny-wins. `policies` are ordered by statement hash
 * (descending) so the base — and every axis without a deny order — is the same on every device.
 * @param {object[]} policies
 * @returns {object}
 */
export function denyWinsMerge(policies) {
  const [base, ...rest] = policies;
  if (!rest.length) return base;
  const out = { ...base };
  for (const [axis, order] of Object.entries(DENY_ORDER)) {
    const vals = policies.map((p) => p?.[axis]).filter((v) => v !== undefined);
    if (vals.length) out[axis] = vals.reduce((a, b) => (rank(order, b) < rank(order, a) ? b : a));
  }
  // per governed act, the strictest class any statement at this version asked (one that names none adds nothing)
  if (policies.some((p) => p?.governance && typeof p.governance === 'object')) {
    out.governance = { ...(base?.governance ?? {}) };
    for (const action of GOVERNANCE_ACTIONS) {
      const vals = policies.map((p) => p?.governance?.[action]).filter((v) => GOVERNANCE_CLASSES.includes(v));
      if (vals.length) out.governance[action] = vals.reduce((a, b) => (rank(GOVERNANCE_DENY_ORDER, b) < rank(GOVERNANCE_DENY_ORDER, a) ? b : a));
    }
  }
  // A feature is on only if every statement at this version turned it on.
  const featureKeys = new Set(policies.flatMap((p) => Object.keys(p?.features ?? {})));
  if (featureKeys.size) {
    out.features = {};
    for (const k of featureKeys) out.features[k] = policies.every((p) => p?.features?.[k] !== false);
  }
  return out;
}

/**
 * Fold a lane's verified policy-update bodies into ONE policy — pure, the part both the apply step and its tests read.
 * @param {object[]} bodies   verified statement bodies (`{kind, author, hash, payload}`)
 * @param {{admins: Set<string>}} o  the roster's current admin refs on THIS device
 * @returns {{policy: object, version: number, hash: string, key: string}|null}  `hash` = the deciding statement;
 *   `key` = every statement at the winning version — a late second admin's statement changes the merge, so the head
 *   compares on the set, not on one hash
 */
export function foldPolicyUpdates(bodies, { admins } = {}) {
  const updates = (Array.isArray(bodies) ? bodies : []).filter((b) => b?.kind === POLICY_UPDATE_KIND
    && b.payload && typeof b.payload === 'object'
    && b.payload.policy && typeof b.payload.policy === 'object'
    && Number.isFinite(Number.parseInt(b.payload.version, 10))
    && admins instanceof Set && admins.has(b.author));
  if (!updates.length) return null;
  const top = Math.max(...updates.map((b) => Number.parseInt(b.payload.version, 10)));
  const atTop = updates.filter((b) => Number.parseInt(b.payload.version, 10) === top)
    .sort((a, b) => (a.hash < b.hash ? 1 : a.hash > b.hash ? -1 : 0));
  return {
    policy: denyWinsMerge(atTop.map((b) => b.payload.policy)), version: top, hash: atTop[0].hash,
    key: atTop.map((b) => b.hash).sort().join(','),
  };
}

/**
 * The write half: append + fan one policy-update statement. Built by the host over its governance-lane rail.
 * @param {object} a
 * @param {{append: Function}} a.rail  a governance-lane rail (declared kinds include 'policy-update')
 * @param {(circleId: string, statement: object) => void|Promise<*>} [a.fan]  best-effort fan
 * @returns {(u: {groupId: string, policy: object, version: number}) => Promise<object|null>}
 */
export function makePolicyUpdateEmitter({ rail, fan = null, membershipUpToFor = null, contentUpToFor = null } = {}) {
  if (!rail || typeof rail.append !== 'function') {
    throw new Error('makePolicyUpdateEmitter: a governance-lane rail is required');
  }
  return async function emitPolicyUpdate({ groupId, policy, version, proposalId = null } = {}) {
    if (typeof groupId !== 'string' || !groupId) return null;
    const v = Number.parseInt(version, 10);
    if (!Number.isFinite(v) || v < 1) return null;
    if (!policy || typeof policy !== 'object') return null;
    let res = null;
    try {
      // the proposal that decided this change, where the circle's rule asked for one: every receiver checks it
      // `membershipUpTo`: the tip of my own membership chain in this circle — what I signed there BEFORE this change keeps
      // the settings version it carries; whatever I sign after is judged by this one or later (the receivers' line)
      let upTo = null;
      try { upTo = typeof membershipUpToFor === 'function' ? (membershipUpToFor(groupId) ?? null) : null; } catch { upTo = null; }
      // `contentUpTo`: the content lanes' tips as THIS device holds them — what they cover was made before this change and
      // keeps the settings before it (contentLine.js). A lane it cannot read FAILS the change: an empty line would put
      // nothing behind it and take back the whole history the switch covers (chat never ages out).
      let contentUpTo = null;
      try {
        const c = typeof contentUpToFor === 'function' ? contentUpToFor(groupId) : null;
        const tips = (xs) => xs.filter((h) => typeof h === 'string' && h);
        if (c && Array.isArray(c.items) && Array.isArray(c.chat)) contentUpTo = { items: tips(c.items), chat: tips(c.chat) };
      } catch { contentUpTo = null; }
      if (!contentUpTo) return null;
      res = await rail.append(groupId, { kind: POLICY_UPDATE_KIND, subject: `policy-v${v}`, payload: { policy, version: v, contentUpTo, ...(typeof proposalId === 'string' && proposalId ? { proposalId } : {}), ...(typeof upTo === 'string' && upTo ? { membershipUpTo: upTo } : {}) } });
    } catch { res = null; }
    if (!res) return null;
    if (typeof fan === 'function') {
      try { await fan(groupId, res.statement); } catch { /* fan is best-effort — catch-up reconciles */ }
    }
    return res.statement;
  };
}

/**
 * Where a device keeps the head of each circle's policy lane: the version it applied and the ORIGINAL statement.
 * Duck-typed io (`localStorage` on web, AsyncStorage on mobile), like the contact seen-marks.
 */
export const POLICY_HEAD_KEY = (circleId) => `${storageName('circlePolicyHead')}${circleId}`;
export function makePolicyHeadStore(io) {
  // one store for reads and writes: a head that does not parse is kept, the write after it refused, and said
  const kv = jsonKv(io, { name: 'the policy head', kind: 'settings' });
  return {
    async read(circleId) {
      try {
        const v = await kv.getJson(POLICY_HEAD_KEY(circleId));
        return v && typeof v === 'object' && Number.isFinite(v.version) ? v : null;
      } catch { return null; }
    },
    async write(circleId, head) {
      try { await kv.setItem(POLICY_HEAD_KEY(circleId), JSON.stringify(head)); } catch { /* the next apply retries; a kept head is not written over */ }
    },
  };
}

/**
 * The next version THIS device states for a circle — one past the head it holds (0 when it holds none).
 * @param {{read: Function}} headStore
 */
export async function nextPolicyVersion(headStore, circleId) {
  const head = await headStore?.read?.(circleId);
  return (Number.isFinite(head?.version) ? head.version : 0) + 1;
}

/**
 * The read half: fold the lane's verified policy-update statements into this device's policy store. Idempotent and
 * convergent — safe to call on every governance change signal.
 *
 * @param {object} a
 * @param {{storedStatements: Function, readVerifiedBodies: Function}} a.rail  the receive-side governance rail
 * @param {string} a.circleId
 * @param {(circleId: string) => Promise<Array<{ref: string, role: string}>>} [a.membersOf]  the circle's roster on this
 *   device (what the shells hand: a member-vote tally needs every member, not only the admins)
 * @param {() => Promise<Set<string>>} [a.adminsOf]    the admin refs alone (without `membersOf`)
 * @param {(circleId: string) => Promise<object|null>} [a.readPolicy]  the policy in force here: the receiver gate judges
 *   each change by the circle's settings rule (governanceReceiverGate.js)
 * @param {{read: Function, write: Function}} a.headStore
 * @param {(circleId: string, policy: object) => Promise<*>} a.writePolicy  replaces the device's policy for the circle
 * @returns {Promise<{applied: boolean, version?: number, skipped?: number}>}
 */
export async function applyPolicyUpdates({ rail, circleId, membersOf = null, adminsOf = null, readPolicy = null, headStore, writePolicy } = {}) {
  if (!rail || typeof circleId !== 'string' || !circleId || typeof writePolicy !== 'function' || !headStore) {
    return { applied: false };
  }
  let present = false;
  try { present = rail.storedStatements(circleId).some((s) => s?.body?.kind === POLICY_UPDATE_KIND); } catch { present = false; }
  // no settings change held for the circle: known, and empty (the content judge has nothing to judge by)
  if (!present) { noteKeptPolicyChanges(rail.deviceLog, circleId, []); return { applied: false }; }
  let bodies = [];
  let forkedKeys = null;
  try { ({ bodies = [], forkedKeys = null } = (await rail.readVerifiedBodies(circleId)) ?? {}); } catch { return { applied: false }; }
  // a settings change signed by a forked key at or after its fork does not count (forkedKeyActs.js)
  let view = null;
  try { view = typeof rail.forkView === 'function' ? await rail.forkView(circleId) : null; } catch { view = null; }
  const stands = forkedActJudge(view ?? { forkedKeys, statements: bodies });
  let members = [];
  try {
    members = typeof membersOf === 'function'
      ? ((await membersOf(circleId)) ?? [])
      : [...((await adminsOf?.(circleId)) ?? new Set())].map((ref) => ({ ref, role: 'admin' }));
  } catch { members = []; }
  const admins = new Set(members.filter((m) => m?.role === 'admin').map((m) => m.ref));
  // THE RECEIVER GATE: the admins' changes in version order, each judged by the policy the previous kept one produced
  // (never by the policy in force now: that rolled a legitimate tightening back); where that rule asked for a vote, a
  // change counts only with the proposal that decided it, and one that skipped it stays on the lane, never applied.
  let policy = {};
  try { policy = (typeof readPolicy === 'function' ? await readPolicy(circleId) : null) ?? {}; } catch { policy = {}; }
  const changes = bodies.filter((b) => b?.kind === POLICY_UPDATE_KIND && admins.has(b.author) && stands(b));
  const { kept, skipped } = await judgeWithProposals(
    (proposals, need) => judgePolicyChain({ bodies: changes, members, proposals, merge: denyWinsMerge, need }),
    () => proposalsOn({ rail, circleId, policy, members }),
  );
  // the kept changes are what every content statement of this circle is judged by on this device (`contentJudge.js`)
  noteKeptPolicyChanges(rail.deviceLog, circleId, kept);
  const won = foldPolicyUpdates(kept, { admins });
  // every refusal says why (L857): a settings change the circle's rule did not allow
  for (let i = 0; i < skipped.length; i += 1) processRefusalLog().note({ tag: 'gate', lane: 'governance', check: 'settings', reason: 'not allowed by the circle rule' });
  if (!won) return { applied: false, ...(skipped.length ? { skipped: skipped.length } : {}) };
  const head = await headStore.read(circleId);
  if (head && won.version === head.version && won.key === head.key) return { applied: false };
  // never below what it holds, unless what it holds does not count after all (`actWithdrawn`, governanceAppWiring.js)
  if (head && won.version < head.version && (await rail.actWithdrawn?.(circleId, head.key)) !== true) return { applied: false };
  let statement = null;
  try { statement = rail.storedStatements(circleId).find((s) => s?.body?.hash === won.hash) ?? null; } catch { statement = null; }
  try { await writePolicy(circleId, won.policy); } catch { return { applied: false }; }
  await headStore.write(circleId, { version: won.version, key: won.key, ...(statement ? { statement } : {}) });
  return { applied: true, version: won.version };
}

/**
 * The catch-up serve's durable-head hook — the preserved original statement for a circle, as an array the
 * governance catch-up appends to its batch (`extraStatementsFor`), beside the rules one.
 */
export async function preservedPolicyStatementsFor({ headStore, circleId } = {}) {
  const head = await headStore?.read?.(circleId);
  return (head?.statement?.body && typeof head.statement.sig === 'string') ? [head.statement] : [];
}

/**
 * THE ONE COMPOSITION both shells build — so "state the policy", "apply the lane" and "serve the head" are written
 * once, and a shell only injects its stores (invariant 1: a shell composes, it does not decide).
 *
 * @param {object} a
 * @param {() => Function|null} a.emitter      lazy: the agent's `emitPolicyUpdate` (bound after boot)
 * @param {{read: Function, write: Function}} a.headStore
 * @param {(circleId: string) => Promise<object|null>} a.readPolicy
 * @param {(circleId: string, policy: object) => Promise<*>} a.writePolicy
 * @param {(circleId: string) => Promise<Set<string>>} a.adminsOf
 */
export function makeCirclePolicyLane({ emitter, headStore, readPolicy, writePolicy, membersOf = null, adminsOf = null } = {}) {
  // The receive rail this device folds the lane with — handed over by the shell when it builds it, and remembered from
  // every apply, so a SAVE can bring the head up to date before it counts one past it.
  let knownRail = null;
  // handed a rail, the lane is this device's provider of kept settings changes: a content rail that finds a circle's not
  // known asks it to apply (a quiet start brings no settings statement that would make it apply by itself)
  const know = (rail) => {
    if (!rail || rail === knownRail) return;
    knownRail = rail;
    provideKeptPolicyChanges(rail.deviceLog, (circleId) => apply(circleId));
  };
  // ONE APPLY AT A TIME PER CIRCLE: every landed statement asks for one and nobody waits, so two could overlap and the
  // one that read the lane first (before the switch-off landed) could note its older kept changes last, for good
  const applying = new Map();   // circleId → the last apply asked for
  const apply = (circleId, rail) => {
    know(rail);
    const run = (applying.get(circleId) ?? Promise.resolve()).catch(() => {})
      .then(() => applyPolicyUpdates({ rail: rail ?? knownRail, circleId, membersOf, adminsOf, readPolicy, headStore, writePolicy }));
    applying.set(circleId, run);
    run.catch(() => {}).finally(() => { if (applying.get(circleId) === run) applying.delete(circleId); });
    return run;
  };
  return {
    /**
     * State this device's current policy for the circle (an admin's save, the founder's first write).
     *
     * The policy is read FIRST — it is what the admin just saved — then the lane is applied, so the head is the
     * lane's and not only this device's: a device that had not caught up (offline, a fresh enrol) used to state
     * head+1 from its OWN head, a version the lane had passed, and its save was ignored on every device while the
     * admin saw "saved" (L144). It states one past the lane's head, makes its own statement the head, and puts the
     * saved policy back locally — applying the lane may have written the older one there, and the save is now newest.
     */
    async state(circleId, { proposalId = null, policy: given = null } = {}) {
      const emit = typeof emitter === 'function' ? emitter() : null;
      if (typeof emit !== 'function' || typeof circleId !== 'string' || !circleId) return null;
      // `given`: an admin's SAVE hands the settings it wants stated; they are written here only once the statement went
      // out (`saveCircleSettings`). Without it the policy already written here is stated (the founder's first write,
      // a decided proposal's enactor, which writes first).
      const policy = (given && typeof given === 'object') ? given : await readPolicy(circleId).catch(() => null);
      if (!policy || typeof policy !== 'object') return null;
      if (knownRail) await apply(circleId, knownRail).catch(() => {});
      const version = await nextPolicyVersion(headStore, circleId);
      let statement = null;
      try {
        statement = await emit({ groupId: circleId, policy, version, ...(proposalId ? { proposalId } : {}) });
        if (statement?.body?.hash) await headStore.write(circleId, { version, key: statement.body.hash, statement });
        // the admin's own device judges content by its own change too: the fan never comes back here, so the lane notes
        // the kept changes again now that the statement is on this device's log (the head is already this one)
        if (statement?.body?.hash && knownRail) await apply(circleId, knownRail).catch(() => {});
      } catch { statement = null; } finally {
        // The stated policy is the local truth: applying the lane above may have written an older one here. A GIVEN
        // policy that was not stated is not written: this device keeps what the circle holds, and the save says it failed.
        if (statement?.body?.hash || !given) await writePolicy(circleId, policy).catch(() => {});
      }
      return statement?.body?.hash ? statement : null;
    },
    apply,
    /** The policy in force on this device: what the rules apply's receiver gate judges an unstamped rules change by. */
    /** The settings version this device holds: a rules change it writes is stamped with it (the receiver gate). */
    headVersion: async (circleId) => (await headStore.read(circleId).catch(() => null))?.version ?? 0,
    readPolicy: (circleId) => readPolicy(circleId),
    /** The shell hands over its receive rail when it builds it. */
    useRail(rail) { know(rail); },
    preserved: (circleId) => preservedPolicyStatementsFor({ headStore, circleId }),
  };
}

/**
 * AN ADMIN'S SETTINGS SAVE, the one both shells call: the settings are STATED to the circle, and written on this device
 * only when the statement went out. A save that could not be stated is not a save: this device keeps what the circle
 * holds and the screen says so (otherwise the admin's device alone would hold a change no other member ever gets).
 * `policy` is merged over the settings this device holds, as a store update merges (a recipe hands a patch; the
 * settings screen its whole working copy), and the merged settings are what is stated.
 * @param {{lane: ReturnType<typeof makeCirclePolicyLane>|null, circleId: string, policy: object}} a
 * @returns {Promise<{ok: true, policy: object}|{ok: false, error: 'not-stated'}>}
 */
export async function saveCircleSettings({ lane, circleId, policy, proposalId = null } = {}) {
  if (!lane || typeof lane.state !== 'function' || !policy || typeof policy !== 'object') return { ok: false, error: 'not-stated' };
  // the held settings: none held yet is `{}`; a read that FAILED is not "none" (a patch merged over nothing would be
  // stated as the circle's whole settings), so it is not a save
  let current = {};
  try { current = (typeof lane.readPolicy === 'function' ? await lane.readPolicy(circleId) : null) ?? {}; } catch { return { ok: false, error: 'not-stated' }; }
  const { policyPending: _pending, ...held } = current;
  const merged = mergeCirclePolicy(held, policy);
  let statement = null;
  // a decided proposal's change carries the proposal that decided it (the receiver gate checks it)
  try { statement = await lane.state(circleId, { policy: merged, ...(proposalId ? { proposalId } : {}) }); } catch { statement = null; }
  return statement ? { ok: true, policy: merged } : { ok: false, error: 'not-stated' };
}

/**
 * A policy store whose `update` is an admin's save (`saveCircleSettings`): what a settings screen and a recipe apply are
 * handed on every shell, so neither can write settings here that the circle never got. `update` answers the saved
 * policy, as the store does, or `{ok: false, error: 'not-stated'}`.
 */
export function statingPolicyStore(store, lane) {
  return {
    ...store,
    update: async (circleId, patch) => {
      const r = await saveCircleSettings({ lane, circleId, policy: patch });
      return r.ok ? r.policy : r;
    },
  };
}

/**
 * The `membersOf` every shell hands the lane: the circle's roster on THIS device (`{ref, role}`), read through the
 * roster op. One definition for web, mobile and the box. A shell whose `callSkill` binds after boot passes a wrapper
 * that reaches it lazily. An unreadable roster reads as nobody, so the lane applies nothing rather than trusting anyone.
 * @param {(app: string, op: string, args: object) => Promise<*>} callSkill
 * @returns {(circleId: string) => Promise<Array<{ref: string, role: 'admin'|'member'}>>}
 */
export function membersOfViaSkill(callSkill) {
  return async (circleId) => {
    let res = null;
    try { res = typeof callSkill === 'function' ? await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }) : null; }
    catch { res = null; }
    // `via`: how an admin holds the role (`'founder'` · `'role'` · caretaker): the founding write is a founder's
    return (res?.members ?? []).filter((m) => m?.webid).map((m) => ({ ref: m.webid, role: m.role === 'admin' ? 'admin' : 'member', ...(m.adminVia ? { via: m.adminVia } : {}) }));
  };
}

/** The admin refs alone, from the same roster read (`membersOfViaSkill`'s admins). */
export function adminsOfViaSkill(callSkill) {
  return async (circleId) => {
    let res = null;
    try { res = typeof callSkill === 'function' ? await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }) : null; }
    catch { res = null; }
    return new Set((res?.members ?? []).filter((m) => m?.role === 'admin').map((m) => m.webid).filter(Boolean));
  };
}

/** The policy-head store, SEALED at rest (ledger L1083: it keeps the circle policy's original statement), over
 *  localStorage (web) or AsyncStorage (phone). */
export function sealedPolicyHeadStore(storage) {
  return makePolicyHeadStore(sealedKeyValue(storage, { name: 'the policy head', strict: true, resealAtStart: [POLICY_HEAD_KEY('')] }));
}
