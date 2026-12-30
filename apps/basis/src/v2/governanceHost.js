/**
 * basis v2 — governance host factory (Phase 4 §5, L4 — shared wiring).
 *
 * Binds the pure orchestrator to the real circle substrate so both shells drive governance
 * the same way (invariant 1 — the wiring lives once). It maps each governed action to the
 * EXISTING op (removeMember / editGroupRules via callSkill; policy + key rotation via
 * injected seams — it never reimplements them), reads the context (policy + full roster +
 * the governance events folded off the one log stream), and gates enactment to admins.
 *
 * Decision A (docs/decisions.md 2026-07-25): only an admin/caretaker device enacts an
 * approved decision. `canEnact` is "am I an admin in the current roster" — and because a
 * newly-appointed caretaker IS an admin in that roster, the same rule makes it the enactor
 * with no special case.
 */
import { selfRefIn } from './selfRef.js';
import { makeGovernanceOrchestrator } from './governanceOrchestrator.js';
import { autoEnacts } from './circlePolicy.js';
import { foldGovernance } from './governanceLog.js';
import { buildGovernanceView, joinsSince, joinedNameReader } from './governanceView.js';

/**
 * @param {object} deps
 * @param {(origin:string, op:string, args:object)=>Promise<*>} deps.callSkill
 * @param {(circleId:string)=>Promise<Array<object>>} deps.readGovernanceEvents  governance entries off the log
 * @param {(circleId:string, event:object)=>Promise<*>} deps.appendGovernanceEvent  write to the log stream
 * @param {(circleId:string)=>Promise<object>} deps.getPolicy
 * @param {(circleId:string)=>Promise<Array<{ref:string, role?:string}>>} deps.getMembers  full roster
 * @param {string|((circleId: string) => string|null)} deps.localActorRef  this device's member ref in a circle (the enact-authority
 *   check) — one ref, or the self per circle for a device that is several (personas); the same one its statements sign as
 * @param {(circleId:string, patch:object)=>Promise<*>} [deps.setPolicy]   enactor for changeRule/changePolicy
 * @param {(circleId:string)=>Promise<*>} [deps.rotateKey]                 enactor for rotateKey
 * @param {()=>string} deps.newProposalId
 * @param {()=>number} [deps.now]
 */
export function makeCircleGovernance({
  callSkill, appendGovernanceEvent, getPolicy, getMembers,
  localActorRef, setPolicy = null, rotateKey = null, newProposalId, now = () => 0,
  readGovernanceState,
  // the circle's verified membership statement bodies: the Decisions view says how many members joined since a proposal
  // (a shown hint, never a gate) and names who is no longer on the roster; absent → neither
  readMembershipBodies = null,
  // the WHOLE removal (`removeCircleMember`: the substrate op, then unbind the member's circle address and re-record the
  // authorize snapshot), when the wiring has this device's agent; else the bare pinboard op
  removeMember = null,
  // the settings version this device holds for a circle: a rules change it enacts is stamped with it, and every
  // receiving device judges that change by THAT version's rule (the receiver gate)
  policyVersionOf = null,
  // may this device sign what it enacts in a circle now? A restored device whose history has not answered may not: an
  // approved decision stays open and is enacted at a later look (restoreHold.js)
  mayEnactNow = async () => true,
}) {
  if (typeof readGovernanceState !== 'function') {
    throw new Error('makeCircleGovernance: readGovernanceState is required (the rail\'s verified events + disputed set)');
  }
  // Map a governed action to the REAL op. removeMember/editGroupRules are pinboard skills;
  // policy + key rotation are injected seams (their routing isn't a plain callSkill op).
  // `proposalId` rides into the enacted change's statement, so every receiving device can check the decision (the
  // receiver gate, governanceReceiverGate.js)
  async function enact(circleId, action, subject, proposalId = null) {
    // the decision rides what is enacted: the proposal and the settings version this device holds (the receiver gate)
    let policyVersion = null;
    try { policyVersion = typeof policyVersionOf === 'function' ? await policyVersionOf(circleId) : null; } catch { policyVersion = null; }
    const decided = { ...(proposalId ? { proposalId } : {}), ...(Number.isFinite(policyVersion) ? { policyVersion } : {}) };
    if (action === 'removeMember') {
      return typeof removeMember === 'function'
        ? removeMember(circleId, subject, decided)
        : callSkill('pinboard', 'removeMember', { groupId: circleId, memberWebid: subject, policy: 'graceful', ...decided });
    }
    if (action === 'changeRule')   return callSkill('pinboard', 'editGroupRules', { groupId: circleId, rules: subject, ...decided });
    if (action === 'changeRole')   return callSkill('pinboard', 'setMemberRole', { groupId: circleId, memberWebid: subject?.member, role: subject?.role, ...decided });
    if (action === 'changePolicy') return setPolicy ? setPolicy(circleId, subject, { proposalId }) : { ok: false, error: 'no-setPolicy' };
    if (action === 'rotateKey')    return rotateKey ? rotateKey(circleId) : { ok: false, error: 'no-rotateKey' };
    return { ok: false, error: 'unknown-action' };
  }

  async function getContext(circleId) {
    // The fold's input is the rail's VERIFIED state: signature-verified, binding-resolved events + the
    // disputed set from real fork-proofs. (The unsigned event path was deleted with the governance cutover.)
    const [policy, members, state] = await Promise.all([
      getPolicy(circleId), getMembers(circleId), readGovernanceState(circleId),
    ]);
    return {
      circleId,
      policy, members: Array.isArray(members) ? members : [],
      events: Array.isArray(state?.events) ? state.events : [],
      disputed: state?.disputed instanceof Set ? state.disputed : new Set(),
      kept: state?.kept ?? null,   // this device's kept closes (keptCloses.js)
    };
  }

  // Decision A: an admin (or the appointed caretaker, who is an admin in the roster) enacts.
  const actorIn = selfRefIn(localActorRef);   // in each circle, the self this device is there — the one its statements sign as
  const canEnact = (ctx) => (ctx.members || []).some((m) => m && m.ref === actorIn(ctx.circleId) && m.role === 'admin');

  const orch = makeGovernanceOrchestrator({
    appendEvent: appendGovernanceEvent, enact, getContext, newProposalId, now, canEnact,
  });

  /** The current governance view-model for a circle (the shells render this). */
  async function view(circleId, { labelForSubject } = {}) {
    let ctx = await getContext(circleId);
    // 'auto' enactment (circle setting): an admin device enacts an approved decision the moment it
    // SEES one, with no explicit tap. `view` is called on every governance ingest and re-render, so
    // settling here is the trigger — gated to admins by `settle`/`tally`'s own `canEnact` (a member
    // device's settle is a no-op), and to circles that chose 'auto'. The default 'settle' skips this
    // entirely: an approved decision waits, and the shell shows "waiting for an admin to enact".
    // Re-read the context afterward so the view reflects any proposal this settle just closed.
    if (autoEnacts(ctx.policy) && canEnact(ctx)) {
      try { await settle(circleId); ctx = await getContext(circleId); } catch { /* view must still render */ }
    }
    const me = (ctx.members || []).find((m) => m && m.ref === actorIn(circleId)) || null;
    const fold = foldGovernance(ctx.events, { policy: ctx.policy, members: ctx.members, now: now(), disputed: ctx.disputed, kept: ctx.kept });
    let membershipBodies = null;
    if (typeof readMembershipBodies === 'function') {
      try { const r = await readMembershipBodies(circleId); membershipBodies = Array.isArray(r) ? r : (Array.isArray(r?.bodies) ? r.bodies : null); } catch { membershipBodies = null; }
    }
    const joinedSinceOf = membershipBodies ? (p) => joinsSince(membershipBodies, p.proposedAt, ctx.members) : null;
    // a person the roster no longer holds is named as they joined (joinedNameReader); the shell's labeler asks for it last
    const joinedName = joinedNameReader(membershipBodies);
    const label = labelForSubject ? (s, action) => labelForSubject(s, action, { formerName: joinedName(s) }) : undefined;
    const base = buildGovernanceView({ fold, viewer: me, labelForSubject: label, joinedSinceOf });
    // L3: surface the disputed authors (equivocators) so the shell can prompt "review & remove".
    const disputed = [...ctx.disputed].map((ref) => ({ ref, label: label ? label(ref, 'removeMember') : ref }));
    return { ...base, disputed, hasDisputed: disputed.length > 0 };
  }

  /**
   * SETTLE — enact any decision that is already APPROVED but was never enacted (Decision B, 2026-07-26).
   *
   * Enactment only ever ran as a side effect of a LOCAL `vote()`/`override()`. So when the tipping vote was
   * cast on a MEMBER's device and merely fanned here, this device folded APPROVED and stopped: every screen
   * read "Approved" while the member was never actually removed (three-device story 3.2).
   *
   * The chosen fix is an EXPLICIT admin sweep rather than enacting on ingest — a received message must not
   * by itself cause this device to remove someone; a human stays in the loop for the irreversible act. On a
   * non-admin device this is a no-op by construction: `tally` returns `awaitingEnactment` without acting.
   *
   * Idempotent: a proposal already closed is skipped, so calling it repeatedly (e.g. whenever the panel
   * opens) is safe.
   *
   * @param {string} circleId
   * @returns {Promise<{enacted: number, results: object[]}>}
   */
  async function settle(circleId) {
    if (!(await mayEnactNow(circleId))) return { enacted: 0, results: [] };
    const ctx = await getContext(circleId);
    const fold = foldGovernance(ctx.events, { policy: ctx.policy, members: ctx.members, now: now(), disputed: ctx.disputed, kept: ctx.kept });
    const open = (fold.proposals ?? []).filter((p) => p && !p.closed);
    const results = [];
    for (const p of open) {
      try { results.push(await orch.tally({ circleId, proposalId: p.proposalId, enactor: actorIn(circleId) })); }
      catch { /* one bad proposal must not block the rest */ }
    }
    return { enacted: results.filter((r) => r?.enacted === true).length, results };
  }

  // The acting ref is ALWAYS this device's self in that circle — whatever a caller hands in: a device acts in a circle
  // only as the self it is there (a persona in its circle, never the general persona), and it is the ref its statements
  // sign as. A caller's `role` rides along; its `ref` never decides.
  const asSelf = (a = {}) => ({ ...(a.actor ?? {}), ref: actorIn(a.circleId) });
  return {
    propose: (a = {}) => orch.propose({ ...a, actor: asSelf(a) }),
    vote: (a = {}) => orch.vote({ ...a, voter: actorIn(a.circleId) }),
    override: (a = {}) => orch.override({ ...a, actor: asSelf(a) }),
    tally: (a = {}) => orch.tally({ ...a, enactor: actorIn(a.circleId) }),
    view, settle, getContext,
  };
}
