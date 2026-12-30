/**
 * basis v2 — governance app wiring (Phase 4 §5, L4 — shared shell binder).
 *
 * Binds the governance host factory to the concrete circle substrate ONCE (invariant 1),
 * so the web shell (circleApp) and the mobile shell (CircleLauncher) drive governance
 * identically. Governance events ride the one EventLog as silent system entries of kind
 * `governance` (payload = the event); the full membership is assembled from the roster op
 * plus this device's own row (listGroupRoster excludes the caller).
 */
import { causalOrder } from '@onderling/core';
import { selfRefIn } from './selfRef.js';
import { makeCircleGovernance } from './governanceHost.js';
import { removeCircleMember } from './circleMembershipHygiene.js';
import { GOVERNANCE_KIND, foldGovernance, openProposals } from './governanceLog.js';
import { HISTORY_LOADING } from './restoreHold.js';
import { refusedCarriedChanges } from './governanceReceiverGate.js';
import { denyWinsMerge } from './policyUpdateLane.js';
import { makeCircleEntryRail } from './circleEntryRail.js';
import { entryKindRegistryFromManifests } from '@onderling/item-store';
import { governanceManifest, GOVERNANCE_LANE } from './governanceManifest.js';
import { rosterBindingVerifier, makeMembershipRail, actUnprovenOnRow } from './membershipRail.js';
import { keepLinesOfTheAddressLeft } from './linesOfTheAddressLeft.js';
import { MEMBERSHIP_LANE } from './membershipManifest.js';
import { KEY_LANE } from './keyManifest.js';
import { ITEMS_LANE } from './itemsManifest.js';
import { forkViewOf, forkedActJudge } from './forkedKeyActs.js';
import { contentCutOn } from './retiredContentCut.js';
import { memberLabel } from './mandate.js';
import { SETTINGS_ENUM_AXES } from './circlePolicy.js';
import { policyChangeLines, policyChangeText } from './policyChangeWords.js';
import { trackGovernanceActs } from './governanceActs.js';
/** The words for a report only the member reported could read: both shells say them before the reason is asked. */
export { REPORT_NO_READER_KEY } from './governanceActs.js';
// the words for a policy change live in one small pure module ("Nieuw voor jou" reads them too); re-exported here
export { policyChangeLines, policyChangeText };

/**
 * The lanes a governance act may sign on. A vote or a proposal can decide at once, and what it enacts is signed elsewhere:
 * a removal and a role on the membership lane, the key change on the key lane. An act waits for all of them, or it would
 * answer "done" and close its proposal over a change that was never signed.
 */
const ENACTS_ON = Object.freeze([GOVERNANCE_KIND, MEMBERSHIP_LANE, KEY_LANE]);

/** The statement kinds the governance lane carries — DERIVED from the manifest's declared `appends` rows
 *  (the declared route: the manifest is the source; the rail enforces it at append AND ingest). They are the
 *  fold's own event vocabulary (propose/vote/resolve), so the projection needs no mapping table. */
export const GOVERNANCE_RAIL_KINDS = entryKindRegistryFromManifests(governanceManifest).kindsFor(GOVERNANCE_LANE);

/** What this lane carries that decides for others: all of it but a report being filed, which says something. */
export const decidesForOthers = (kind) => kind !== REPORT_FILE_KIND;

/**
 * Build the governance RAIL: signed, circle-scoped, chained entries on the device log.
 * Shared by the write side (bindCircleGovernance) and the receive side (circleLogReceiver) so both
 * ends verify against the same declaration + binding rules. `circleIdentityFor` is the per-circle
 * signer resolver (realAgent's surface); `myRef` the member ref it represents. The key↔ref binding
 * for FOREIGN statements verifies against the roster's proof-checked circleAddress rows.
 *
 * @param {(circleId: string) => Iterable<string>} [a.adminsOf]  with `verifyBinding`, for a rail read from inside a
 *   roster read: the admins from the rows that caller holds, so no check on this rail asks the roster. It may ignore
 *   its `circleId`: such a rail is built for one circle's read (the membership gate's), so its rows are that circle's.
 */
export function makeGovernanceRail({ eventLog, circleIdentityFor, myRef, callSkill, verifyBinding = null, adminsOf = null, mayChain = null }) {
  const refIn = selfRefIn(myRef);   // in each circle, the self this device is there
  if (typeof circleIdentityFor !== 'function') return null;
  // The default binding is the SAME set-aware verifier the membership rail uses (the derived
  // roster's proven circleAddress SET, add-a-device aware). The old inline default read
  // `listGroupRoster` — whose rows are flat `{addr, role}` and carry NO circleAddress — so it
  // could never match a foreign author: every fanned statement from another member was silently
  // refused as "unverifiable key-ref binding" wherever a composition relied on the default
  // (found 2026-08-20 while putting rules-updates on this lane; the harness had been supplying
  // the binding explicitly, which is why node repros passed).
  const left = keepLinesOfTheAddressLeft();   // refused for now: a retired address's statement that came before what proves it
  const rail = makeCircleEntryRail({
    mayChain,
    eventLog,
    // …and names its author's own heads on the membership and items lanes (the mirror of the membership rail's link)
    crossLanes: [MEMBERSHIP_LANE, ITEMS_LANE],
    signerFor: async (circleId) => ({ identity: await circleIdentityFor(circleId), ref: refIn(circleId) }),
    entryKind: GOVERNANCE_KIND,
    declaredKinds: GOVERNANCE_RAIL_KINDS,
    // …and a REPORT statement lands only as its rule says (`reportLane.js`): a filed report's `by` is its author, a
    // resolution's author an admin — checked here, at ingest, so a live fan and a catch-up batch are held to it alike
    verifyBinding: withReportAdmission(verifyBinding ?? rosterBindingVerifier(callSkill, { eventLog, onAwaitingCut: left.awaiting, needsProof: decidesForOthers }), callSkill, adminsOf),
  });
  if (rail) left.on(rail);
  // A FORKED KEY'S ACTS ON OTHERS (forkedKeyActs.js): the rules and settings lanes judge what a key signed by its causal
  // place against the forks it made on EITHER lane, so this rail reads the membership lane beside its own (read only,
  // over the same device log, with that lane's own binding rule). Never from inside a roster read: it reads the roster.
  let membershipSide = null;
  if (rail) {
    rail.forkView = (circleId) => {
      membershipSide ??= makeMembershipRail({ eventLog, circleIdentityFor, myRef, callSkill, mayChain });
      return forkViewOf([rail, membershipSide], circleId);
    };
    // A CHANGE THIS DEVICE ALREADY APPLIED, AND THAT DOES NOT COUNT AFTER ALL: its statement stands on the lane here and its
    // key is one the person left without proof that it came before, or forked before it. Only these two: an admin who lost
    // the role since keeps what they changed.
    const cut = contentCutOn(eventLog);
    rail.actWithdrawn = async (circleId, hash) => {
      const body = typeof hash === 'string' && hash ? (rail.storedStatements(circleId) ?? []).find((s) => s?.body?.hash === hash)?.body : null;
      if (!body) return false;
      try {
        const rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [];
        if (rows.some((m) => (m?.webid ?? m?.addr ?? m?.ref) === body.payload?.authorRef && actUnprovenOnRow(m, body.author, hash, (...a) => cut(circleId, ...a)))) return true;
        return !forkedActJudge(await rail.forkView(circleId))({ ...body, authorKey: body.author });
      } catch { return false; }
    };
  }
  return rail;
}

/**
 * The ONE fan every shell hands `bindCircleGovernance`: a just-appended governance or report statement to the circle,
 * through pinboard's broadcast skills. The statement's hash is the message id, so a re-delivery dedups. `opts.to`
 * narrows the fan — the report channel passes the report's readers (`reportReaders`).
 *
 * @param {(app: string, op: string, args: object) => Promise<*>} callSkill
 */
export function makeGovernanceBroadcast(callSkill) {
  return (channel, circleId, statement, opts) => {
    if (typeof callSkill !== 'function' || !statement?.body?.hash) return;
    const op = channel === 'report' ? 'broadcastCircleReport' : 'broadcastCircleGovernance';
    const to = Array.isArray(opts?.to) ? opts.to : undefined;
    Promise.resolve(callSkill('pinboard', op, { groupId: circleId, event: statement, msgId: `gov:${statement.body.hash}`, ts: Date.now(), ...(to ? { to } : {}) }))
      .catch(() => { /* the fan is best-effort — catch-up reconciles */ });
  };
}

/** The rail's key↔ref binding, then — for a report kind only — its admission rule. */
function withReportAdmission(bind, callSkill, adminsOf = null) {
  return (q) => {
    if (!isReportStatementKind(q?.kind)) return bind(q);   // every other kind: the binding alone, unchanged
    return Promise.resolve(bind(q)).then((ok) => (ok ? reportStatementAdmissible(q, { callSkill, adminsOf }) : false));
  };
}
import { makeCircleReports } from './reportHost.js';
import { REPORT_FILE_KIND, REPORT_RESOLVE_KIND, isReportStatementKind, reportStatementAdmissible, reportReaders, reportHasReader, reportEventOf } from './reportLane.js';
import { REPORT_EVENT } from './reportModel.js';
import { keptClosesFor } from './keptCloses.js';

/**
 * The circle's membership as `{ref, role}` — the electorate every governance fold counts against.
 *
 * ONE SOURCE, ONE REF SPACE. `ref` is a **webid**, because that is what a governance statement's
 * `voter`/`by` carries. This used to read `listGroupRoster`, whose rows are per-circle ADDRESSES,
 * and map them straight into `ref` — two spaces that never meet, so any comparison against an actor
 * (`policy.admins`, an admin-vote's `isAdmin(v.voter)`) silently matched nobody. `listGroupMembers`
 * is the DERIVED roster: it carries `webid`, it folds the membership spine, and it is the same
 * source the rail's binding verifier and the rules-update apply gate read.
 *
 * The local person is NOT appended separately, and there is no "if no admin appears among the
 * others, I am the admin" fallback. Both existed because `listGroupRoster` excludes the caller;
 * `listGroupMembers` includes them, with the role the circle's own statements give them. Assuming
 * your own authority when the roster is silent is the habit this whole arc exists to remove.
 */
export async function readCircleMembers({ callSkill, circleId, myRef, getPolicy }) {
  let members = [];
  try {
    const r = await callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
    members = (Array.isArray(r?.members) ? r.members : [])
      .map((m) => ({ ref: m.webid ?? m.pubKey ?? m.ref, role: m.role === 'admin' ? 'admin' : 'member', ...(m.adminVia ? { via: m.adminVia } : {}) }))
      .filter((m) => m.ref);
  } catch { members = []; }

  // `policy.admins`, when a circle sets one, overrides the roster's role. It is compared against
  // `ref`, so it must be written in the same webid space the rows now carry.
  let policy = {};
  try { policy = (await getPolicy(circleId)) ?? {}; } catch { policy = {}; }
  const admins = Array.isArray(policy.admins) ? policy.admins : [];
  if (admins.length) {
    members = members.map((m) => ({ ...m, role: admins.includes(m.ref) ? 'admin' : 'member' }));
  }

  const seen = new Set();
  return members.filter((m) => (seen.has(m.ref) ? false : (seen.add(m.ref), true)));
}

/**
 * Build a circle-governance handle wired to this shell's substrate.
 * @param {object} deps
 * @param {{query:Function, appendSilentEntry:Function}} deps.eventLog  the one circle log
 * @param {(origin:string,op:string,args:object)=>Promise<*>} deps.callSkill
 * @param {(circleId:string)=>Promise<object>} deps.getPolicy
 * @param {string|((circleId: string) => string|null)} deps.myRef  this device's member ref — or, for a device that is several
 *   selves, its self per circle (the agent's `circleSelf(cid).webid`)
 * @param {()=>string} deps.genId        fresh proposal ids
 * @param {()=>number} [deps.now]
 * @param {(channel:'governance'|'report', circleId:string, event:object, opts?:{to?:string[]})=>void} [deps.broadcast]
 *   fan a just-appended event to the circle's members (the shell wires it to the pinboard
 *   broadcastCircle{Governance,Report} skill). Absent ⇒ local-only (single-device).
 *   `opts.to` NARROWS the recipient set — the report channel passes the circle's admin refs, so a report
 *   never lands on the device of the person it is about.
 */
/**
 * THE SETTINGS ENACTOR every binding uses: write the policy to this device's store, then STATE it on the governance lane
 * so every member's device applies it (`circlePolicyLane.state`). A write that failed is not stated. Without a store
 * there is no enactor, and governance refuses the enact rather than faking one.
 * The proposal that decided the change (`meta.proposalId`) rides into the stated policy, for the receiver gate.
 * @param {{setPolicy: ((circleId: string, patch: object) => Promise<*>)|null, statePolicy: ((circleId: string, meta?: {proposalId?: string|null}) => Promise<*>)|null}} a
 * @returns {((circleId: string, patch: object, meta?: {proposalId?: string|null}) => Promise<{ok: boolean}>)|null}
 */
export function policyEnactor({ setPolicy = null, statePolicy = null, saveSettings = null } = {}) {
  // THE SHELLS' PATH: the decided settings are STATED first (with the proposal that decided them) and written here only
  // when the statement went out, the same save as an admin's settings save (`saveCircleSettings`). A statement that
  // fails is a failed enact: nothing changed on this device, and the governance panel says it failed.
  if (typeof saveSettings === 'function') {
    return async (circleId, patch, meta = {}) => {
      let r = null;
      try { r = await saveSettings(circleId, patch, { proposalId: meta?.proposalId ?? null }); } catch { r = null; }
      return r?.ok ? { ok: true, stated: true } : { ok: false, error: 'not-stated' };
    };
  }
  if (typeof setPolicy !== 'function') return null;
  return async (circleId, patch, meta = {}) => {
    try { await setPolicy(circleId, patch); } catch { return { ok: false, error: 'policy-write-failed' }; }
    if (typeof statePolicy !== 'function') return { ok: true, stated: false };
    // A change that was never STATED has nothing for the catch-up to carry: the other members would never get it (Opus,
    // reviewing). Try twice; a second failure is said (`stated: false`), never reported as a plain success. The deciding
    // proposal rides into the statement (the receiver gate checks it).
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try { if (await statePolicy(circleId, { proposalId: meta?.proposalId ?? null })) return { ok: true, stated: true }; } catch { /* tried again below */ }
    }
    return { ok: true, stated: false };
  };
}

export function bindCircleGovernance({ eventLog, callSkill, getPolicy, myRef, genId, now = () => Date.now(), broadcast = null, removeReported = null, circleIdentityFor = null, setPolicy = null, statePolicy = null, saveSettings = null, policyVersionOf = null, spineGate = null, agent = null, mayChain = null, actState = null }) {
  // Governance rides the RAIL, period: signed, circle-scoped, receiver-verified. The unsigned legacy
  // path was deleted with the cutover (one chained-statement primitive remains — signSpine); a composition
  // without a per-circle signer is a wiring bug, surfaced here rather than as silently-unsigned governance.
  // ONE answer to "who am I in this circle" for every side authority is judged on: the rail's signer, the members read, the
  // enact check, `iAmAdmin` and the report host — a persona's circle is the persona's on all of them, never the general one
  const refIn = selfRefIn(myRef);
  // the restore's hold (restoreHold.js): a restored device signs no vote it would chain from nothing
  const rail = makeGovernanceRail({ eventLog, circleIdentityFor, myRef: refIn, callSkill, mayChain: mayChain ?? agent?.restoreMayChain ?? null });
  if (!rail) throw new Error('bindCircleGovernance: circleIdentityFor is required — governance entries are signed with the per-circle key');
  const fan = (channel, circleId, event, opts = undefined) => {
    if (typeof broadcast !== 'function') return;
    try { broadcast(channel, circleId, event, opts); } catch { /* fan is best-effort — never block the local write */ }
  };
  // L3: hash-chain each event to its author's previous head before it lands, so equivocation
  // (two events by one author from the same parent) is detectable across replicas. A STABLE
  // entry id (from the chain hash) lets the local copy + any fanned/received copy collapse.
  // SPINE STATEMENTS ONLY FROM THE POINT: on a device of the person that is not the point, the act goes to the point (the
  // agent's gate), which signs it on its own head — this device signs nothing on the chained governance lane.
  const viaPoint = (channel, circleId, event) => (spineGate && typeof spineGate.isPoint === 'function' && !spineGate.isPoint(circleId)
    ? spineGate.forward({ lane: 'governance', channel, circleId, event })
    : null);
  const appendGovernanceEvent = async (circleId, event) => {
    const forwarded = await viaPoint('governance', circleId, event);
    if (forwarded) return forwarded;
    // THE RAIL: the event becomes a SIGNED chained statement — kind = the event verb, subject = the
    // proposalId, everything else rides the signed payload. The fan carries the STATEMENT; receivers
    // verify before it lands (circleLogReceiver → the rail's ingest).
    const { event: verb, proposalId, kind: _k, ...payload } = event ?? {};
    const res = await rail.append(circleId, { kind: verb, subject: proposalId, payload });
    if (!res) return null;   // no per-circle signer resolvable for THIS circle — nothing lands unsigned
    fan('governance', circleId, res.statement);
    return res.entry;
  };
  const getMembers = (circleId) => readCircleMembers({ callSkill, circleId, myRef, getPolicy });
  // The lanes the restore's hold still stops THIS device on in a circle; none on a device that is not the point
  const holdOn = mayChain ?? agent?.restoreMayChain ?? null;
  const heldLanes = async (circleId, lanes) => {
    if (typeof holdOn !== 'function' || typeof circleId !== 'string' || !circleId) return [];
    if (spineGate && typeof spineGate.isPoint === 'function' && !spineGate.isPoint(circleId)) return [];
    const open = await Promise.all(lanes.map((lane) => holdOn(circleId, lane)));
    return lanes.filter((_, i) => !open[i]);
  };

  const governance = makeCircleGovernance({
    callSkill, appendGovernanceEvent, getPolicy, getMembers,
    mayEnactNow: async (circleId) => !(await heldLanes(circleId, ENACTS_ON)).length,
    localActorRef: refIn, newProposalId: genId, now, setPolicy: policyEnactor({ setPolicy, statePolicy, saveSettings }), policyVersionOf,
    // with this device's agent, an enacted removal is the WHOLE removal the members panel makes (unbind the member's
    // circle address, re-record the authorize snapshot), not the bare substrate op
    ...(agent ? { removeMember: (circleId, memberWebid, decided = {}) => removeCircleMember({ agent, callSkill, circleId, memberWebid, ...decided }) } : {}),
    // The fold's input: VERIFIED events + the disputed (equivocator) ref set, from the rail's read.
    // …with this device's kept closes beside the events (keptCloses.js): every fold of them reads both
    readGovernanceState: async (circleId) => ({ ...((await rail.readVerified(circleId)) ?? {}), kept: keptClosesFor(rail.deviceLog, circleId) }),
    // the circle's verified membership statements: the Decisions view says how many members joined since a proposal
    ...(typeof agent?.membershipBodies === 'function' ? { readMembershipBodies: (circleId) => agent.membershipBodies(circleId) } : {}),
  });

  // §8 reporting — SIGNED on this rail (`report-file` · `report-resolve`, `reportLane.js`): who filed a report and who
  // closed it are facts the rail proves. A member-target ban routes through the governance handle above (its
  // removeMember class).
  const readReportEvents = async (circleId) => {
    let bodies = [];
    try { ({ bodies = [] } = await rail.readVerifiedBodies(circleId)); } catch { return []; }
    // in causal order: the fold's last resolution wins, and the log reads newest-first
    return causalOrder(bodies.filter((b) => isReportStatementKind(b?.kind))).map(reportEventOf).filter(Boolean);
  };
  // The circle's ADMIN refs — who a report may be shown to. Read from the same membership the governance
  // fold uses, so "admin" means one thing in this file.
  const adminRefsOf = async (circleId) => {
    try { return (await getMembers(circleId)).filter((m) => m.role === 'admin').map((m) => m.ref).filter(Boolean); }
    catch { return []; }
  };
  const iAmAdmin = async (circleId) => (await adminRefsOf(circleId)).includes(refIn(circleId));

  /** Who filed the report this event concerns, and whom it is about — a filing names both; a resolution is read through the report it closes. */
  const filingOf = async (circleId, event) => {
    if (event?.event === REPORT_EVENT.REPORT) return { by: typeof event.by === 'string' ? event.by : null, about: event.about ?? null };
    if (typeof event?.reportId !== 'string') return { by: null, about: null };
    const original = (await readReportEvents(circleId)).find((e) => e?.event === REPORT_EVENT.REPORT && e.reportId === event.reportId);
    return { by: typeof original?.by === 'string' ? original.by : null, about: original?.about ?? null };
  };

  // A report goes on the rail as a signed statement and is fanned to its READERS only — the circle's admins and the
  // person who filed it (`reportReaders`, the same rule the catch-up serve applies). Everyone else, the reported
  // person first, never receives it, also when they are an admin.
  const appendReportEvent = async (circleId, event) => {
    const forwarded = await viaPoint('report', circleId, event);
    if (forwarded) return forwarded;
    const filing = event?.event === REPORT_EVENT.REPORT;
    const res = await rail.append(circleId, filing
      ? { kind: REPORT_FILE_KIND, subject: event.reportId, payload: { targetType: event.targetType, targetRef: event.targetRef ?? null, targetLabel: event.targetLabel ?? null, reason: event.reason ?? '', by: event.by, ...(event.about ? { about: event.about } : {}), at: event.at ?? 0 } }
      : { kind: REPORT_RESOLVE_KIND, subject: event.reportId, payload: { outcome: event.outcome ?? null, at: event.at ?? 0 } });
    if (!res) return null;   // no per-circle signer for this circle — nothing lands unsigned
    const { by: reporter, about } = await filingOf(circleId, event);
    const to = await reportReaders({ circleId, reporter, about }, { callSkill });
    fan('report', circleId, res.statement, { to });
    return res.entry;
  };
  const reports = makeCircleReports({
    readReportEvents, appendReportEvent, governance, removeReported, newReportId: genId, localActorRef: refIn, now,
    isAdmin: iAmAdmin,
    hasReader: (circleId, about) => reportHasReader({ circleId, about }, { callSkill }),
  });

  // THE CHANGES MADE WITHOUT THE VOTE (the receiver gate's refusals, shown): an admin's rules or settings change this
  // device did not apply because it skipped the vote the circle requires. Judged by the same gate the applies use.
  const refusedChanges = async (circleId) => {
    let bodies = [];
    try { ({ bodies = [] } = await rail.readVerifiedBodies(circleId)); } catch { return []; }
    if (!bodies.some((b) => b?.kind === 'rules-update' || b?.kind === 'policy-update')) return [];
    let policy = {}; let members = []; let state = { events: [], disputed: new Set() };
    try { [policy, members, state] = await Promise.all([getPolicy(circleId), getMembers(circleId), rail.readVerified(circleId)]); } catch { return []; }
    const { proposals } = foldGovernance(state?.events ?? [], { policy: policy ?? {}, members, now: now(), disputed: state?.disputed ?? new Set(), kept: keptClosesFor(rail.deviceLog, circleId) });
    return refusedCarriedChanges({ bodies, policy: policy ?? {}, members, proposals, merge: denyWinsMerge });
  };
  // the view, with the refused changes beside the proposals: who made each (named like a subject), never applied
  const view = async (circleId, opts = {}) => {
    const base = await governance.view(circleId, opts);
    let refused = [];
    try { refused = await refusedChanges(circleId); } catch { refused = []; }
    const label = typeof opts?.labelForSubject === 'function' ? opts.labelForSubject : (r) => r;
    // whoever made the change is a PERSON: named as the roster names them, or 'a member who has left', never the key
    return { ...base, refused: refused.map((r) => ({ ...r, label: label(r.by, 'member') })) };
  };

  // `appendGovernanceEvent` / `appendReportEvent`: what the POINT runs for a sibling's forwarded act (the same signing,
  // fan and report readers as an act of its own)
  // a person's acts on it (propose, vote, decide, override, the reports) are told to the act strip in their own words
  // (`actState`: the shell's; none on the box's forwarding point) — the fan they set off is carrying, never the act
  // THE RESTORE'S HOLD, SAID (restoreHold.js): a person's act in a circle whose history has not answered on this restored
  // device would be held by the rail in silence, and the act ended in the strip's bare failure. It asks that circle's
  // history now and waits its window, as the retire ceremony does; still held, it signs nothing and answers
  // `history-loading`, which the strip words. A device that is not the point signs nothing here: its act goes on to the point.
  const heldAnswer = async (circleId, lanes) => {
    const held = await heldLanes(circleId, lanes);
    if (!held.length) return null;
    let still = [circleId];
    try { if (typeof agent?.restoreAwaitAnswers === 'function') still = await agent.restoreAwaitAnswers([circleId], held); } catch { still = [circleId]; }
    return Array.isArray(still) && still.length ? { ok: false, outcome: HISTORY_LOADING, error: HISTORY_LOADING } : null;
  };
  const unlessHeld = (fn, lanes = ENACTS_ON) => (typeof fn === 'function' ? async (args = {}, ...rest) => (await heldAnswer(args?.circleId, lanes)) ?? fn(args, ...rest) : fn);
  const acts = { ...governance };
  for (const k of ['propose', 'vote', 'override', 'tally']) acts[k] = unlessHeld(governance[k]);
  const heldReports = reports ? { ...reports } : reports;
  // filing and dismissing a report are statements on the governance lane alone; acting on one can remove a member
  if (heldReports) for (const k of ['file', 'dismiss', 'act']) heldReports[k] = unlessHeld(reports[k], k === 'act' ? ENACTS_ON : [GOVERNANCE_KIND]);
  return trackGovernanceActs({ ...acts, view, refusedChanges, reports: heldReports, rail, appendGovernanceEvent, appendReportEvent }, actState);
}

/**
 * A settings change filed as a governance proposal (`changePolicy`): a member's change, or an admin's under multi-admin
 * consensus. The settings screens of both shells file it here; the handle tells the act strip (`governanceActs.js`),
 * which says what was proposed and that it waits for the votes: the screen closes, and before this nothing told the
 * person a vote was opened. No governance handle → it did not go out (`ok: false`), never a silent no-op.
 * @param {{propose: Function}|null} gov   the circle's governance handle
 * @param {{circleId: string, patch: object, asMember?: boolean}} a
 * @returns {Promise<{ok: true, patch: object, proposalId?: string}|{ok: false, error: string}>}
 */
export async function proposePolicyChange(gov, { circleId, patch, asMember = false } = {}) {
  if (!gov || typeof gov.propose !== 'function') return { ok: false, error: 'no-governance' };
  const r = await gov.propose({ circleId, action: 'changePolicy', subject: patch, actor: { role: asMember ? 'member' : 'admin' } });
  if (r?.ok === false) return { ok: false, error: r.error ?? r.reason ?? r.status ?? 'not-proposed', ...(r.outcome ? { outcome: r.outcome } : {}) };
  return { ok: true, patch, ...(r?.proposalId ? { proposalId: r.proposalId } : {}) };
}

/** Every decision still open in a circle, as this device folds it now: the one read behind the two below. */
async function openNow(gov, circleId, now) {
  const ctx = await gov.getContext(circleId);
  const fold = foldGovernance(ctx.events, {
    policy: ctx.policy, members: ctx.members, now, disputed: ctx.disputed, kept: ctx.kept,
  });
  return { ctx, open: openProposals(fold) };
}

/** The ids of the decisions still open in a circle, of any kind: what the conversation's line asks (openDecisions.js). */
export async function openDecisionIds(gov, circleId, { now = Date.now() } = {}) {
  return (await openNow(gov, circleId, now)).open.map((p) => p.proposalId);
}

/**
 * The OPEN changePolicy proposals for a circle — the settings screens' pending list + the launcher badge.
 * Folded from the governance context (rail-verified when the bind has a circle signer), so a settings
 * proposal raised on ANY admin device shows on every device: the pending list rides the log, not a
 * device-local side-store. Each row: { proposalId, subject (the policy patch), by, votes, decision }.
 */
export async function openPolicyProposals(gov, circleId, { now = Date.now() } = {}) {
  const { ctx, open } = await openNow(gov, circleId, now);
  return { proposals: open.filter((p) => p.action === 'changePolicy'), members: ctx.members };
}

/**
 * What the settings screen says under its fields about the open proposal (the first one): who proposed it, and the
 * admins whose answer it still waits on — as `{key, params}` lines each shell translates. Names by the roster
 * (`listGroupMembers` rows), an unknown ref as itself. Nothing open → no lines.
 * @param {{proposals: Array<{by?: string, votes?: Array<{voter: string}>}>, roster: object[]}} a
 * @returns {Array<{key: string, params: object}>}
 */
export function policyProposalNote({ proposals = [], roster = [] } = {}) {
  const first = proposals[0];
  if (!first) return [];
  const refOf = (m) => m?.webid ?? m?.pubKey ?? m?.ref ?? null;
  const nameOf = (ref) => { const m = roster.find((r) => refOf(r) === ref); return (m && memberLabel({ ...m, webid: refOf(m) })) || ref; };
  const voted = new Set((first.votes ?? []).map((v) => v.voter));
  const waiting = roster.filter((m) => m?.role === 'admin' && !voted.has(refOf(m))).map((m) => nameOf(refOf(m)));
  return [
    ...(first.by ? [{ key: 'circle.settings.proposed_by', params: { who: nameOf(first.by) } }] : []),
    ...(waiting.length ? [{ key: 'circle.settings.pending_waiting', params: { who: waiting.join(', ') } }] : []),
  ];
}

/**
 * The open policy proposal an ADMIN viewer still has to answer — on their own settings screen ("Bea stelt voor: … ·
 * Overnemen / Afwijzen", the same governance vote) — or null (not an admin, nothing open, already answered).
 * @param {{proposals: object[], roster: object[], myRef: string}} a
 * @returns {{proposalId: string, who: string, changes: Array<{key: string, params: object}>}|null}
 */
export function policyProposalForAdmin({ proposals = [], roster = [], myRef = null } = {}) {
  const refOf = (m) => m?.webid ?? m?.pubKey ?? m?.ref ?? null;
  const me = roster.find((m) => refOf(m) === myRef);
  if (!myRef || me?.role !== 'admin') return null;
  const p = proposals.find((x) => !(x.votes ?? []).some((v) => v.voter === myRef));
  if (!p) return null;
  const by = roster.find((m) => refOf(m) === p.by);
  return { proposalId: p.proposalId, who: (by && memberLabel({ ...by, webid: refOf(by) })) || p.by, changes: policyChangeLines(p.subject) };
}


