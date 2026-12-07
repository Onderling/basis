/**
 * basis v2 — governance orchestrator (Phase 4 §5, L4).
 *
 * The member-side handler that routes a governed action through its decision-class instead
 * of straight to the op. Pure orchestration over injected seams (like shareDisclosureToCircle):
 *   - appendEvent(circleId, event)      — write a governance event to the one log stream.
 *   - enact(circleId, action, subject)  — the REAL op (removeMember / setCirclePolicy / …),
 *                                         mapped by the host; called only once APPROVED.
 *   - getContext(circleId) → { policy, members, events }  — current policy + full roster +
 *                                         the folded governance events, read back off the log.
 *   - newProposalId()                   — a fresh proposal id.
 *   - now()                             — current ms (deadline evaluation).
 *
 * Flow: `any-admin` by an admin enacts immediately (with a propose+resolve audit trail);
 * `admin-quorum` / `member-vote` open a proposal (auto-casting the proposer's yes), then each
 * `vote` re-tallies and enacts the moment the threshold is met — or rejects when impossible.
 * `override` is the admin's past-deadline valve. Enacting is done via the existing op, so this
 * never reimplements removal/rotation — it gates them.
 */
import { resolveGovernance, DECISION_STATUS } from './governanceDecision.js';
import { proposeEvent, voteEvent, resolveEvent, foldGovernance } from './governanceLog.js';
import { decisionDeadlineDays } from './circlePolicy.js';

export function makeGovernanceOrchestrator({ appendEvent, enact, getContext, newProposalId, now = () => 0, canEnact = () => true } = {}) {
  // the members a closing counted (its own tally's roster, each with its role then): signed in the resolve, so a device that joins later tallies the
  // closed decision against them and not against a roster that grew since (governanceReceiverGate)
  const countedOf = (ctx) => (Array.isArray(ctx?.members) ? ctx.members : []).map((m) => ({ ref: m?.ref, role: m?.role ?? 'member' }));

  async function enactAndClose(circleId, proposal, by, counted = null) {
    let ok = true; let result = null;
    // an op REFUSES by `{ok:false}` or by `{error}` (pinboard's skills answer the second): either is not enacted
    try { result = await enact(circleId, proposal.action, proposal.subject, proposal.proposalId); ok = result?.ok !== false && !result?.error; }
    catch { ok = false; }
    await appendEvent(circleId, resolveEvent({
      proposalId: proposal.proposalId, status: ok ? DECISION_STATUS.APPROVED : DECISION_STATUS.REJECTED, by, at: now(), counted,
    }));
    // the op's own answer rides back: what a screen says can depend on it (a role change handed to the main device)
    return { ok, result };
  }

  // Re-read the log, resolve the proposal's status, and act on a terminal result.
  async function tally({ circleId, proposalId, enactor = null }) {
    const ctx = await getContext(circleId);
    // L3: discount any equivocating author's votes (ctx.disputed from the host's foldDisputes).
    const fold = foldGovernance(ctx.events, { policy: ctx.policy, members: ctx.members, now: now(), disputed: ctx.disputed, kept: ctx.kept });
    const p = (fold.proposals ?? []).find((x) => x.proposalId === proposalId);
    if (!p) return { ok: false, reason: 'no-proposal' };
    if (p.closed) return { ok: true, status: p.status, proposalId, closed: true };
    // Decision A: only an admin/caretaker device enacts + closes. A non-admin whose vote
    // tipped the tally sees the terminal status but leaves the op + resolve to the admin.
    const mayEnact = canEnact(ctx);
    if (p.status === DECISION_STATUS.APPROVED) {
      if (!mayEnact) return { ok: true, status: DECISION_STATUS.APPROVED, proposalId, awaitingEnactment: true, tally: p.decision.tally };
      const { ok, result } = await enactAndClose(circleId, p, enactor, countedOf(ctx));
      return { ok, status: DECISION_STATUS.APPROVED, proposalId, enacted: ok, result, tally: p.decision.tally };
    }
    if (p.status === DECISION_STATUS.REJECTED) {
      if (!mayEnact) return { ok: true, status: DECISION_STATUS.REJECTED, proposalId, awaitingClose: true, tally: p.decision.tally };
      await appendEvent(circleId, resolveEvent({ proposalId, status: DECISION_STATUS.REJECTED, by: enactor, at: now(), counted: countedOf(ctx) }));
      return { ok: true, status: DECISION_STATUS.REJECTED, proposalId, closed: true, tally: p.decision.tally };
    }
    return { ok: true, status: DECISION_STATUS.PENDING, proposalId, tally: p.decision.tally, deadline: p.deadline };
  }

  async function propose({ circleId, action, subject = null, actor = null, deadline = null }) {
    const ctx = await getContext(circleId);
    const t = now();
    const immediate = resolveGovernance({ action, policy: ctx.policy, actor, members: ctx.members, votes: [], now: t });
    if (!immediate.decisionClass) return { ok: false, reason: 'unknown-action' };

    // any-admin — enact now (an admin's unilateral call), leaving a propose+resolve audit trail.
    // (a member's proposal the resolver keeps open — see MEMBER_PROPOSABLE — takes the open path below)
    if (immediate.decisionClass === 'any-admin' && immediate.status !== DECISION_STATUS.PENDING) {
      if (immediate.status !== DECISION_STATUS.APPROVED) return { ok: false, status: immediate.status, reason: immediate.reason };
      const proposalId = newProposalId();
      await appendEvent(circleId, proposeEvent({ proposalId, action, subject, by: actor?.ref, deadline: null, at: t }));
      const { ok, result } = await enactAndClose(circleId, { proposalId, action, subject }, actor?.ref, countedOf(ctx));
      return { ok, status: ok ? DECISION_STATUS.APPROVED : DECISION_STATUS.REJECTED, proposalId, enacted: ok, result };
    }

    // admin-quorum / member-vote — open the proposal, auto-cast the proposer's yes, then tally.
    // The DEADLINE defaults from the circle's own policy when the caller gives none. This is what arms the
    // admin escape hatch (story 3.3): no shell has ever passed a deadline, so before 2026-07-26 `expired`
    // was never true and a proposal short of quorum stayed open forever with nothing able to resolve it.
    // Deriving it HERE — rather than asking each shell to remember — keeps web ≡ mobile by construction.
    // `decisionDeadline: 'open-ended'` opts out and leaves the proposal open, as it was before.
    const proposalId = newProposalId();
    const days = decisionDeadlineDays(ctx.policy);
    const defaultDeadline = days > 0 ? t + (days * 86_400_000) : null;
    const effectiveDeadline = deadline ?? defaultDeadline;
    await appendEvent(circleId, proposeEvent({ proposalId, action, subject, by: actor?.ref, deadline: effectiveDeadline, at: t }));
    if (actor?.ref) await appendEvent(circleId, voteEvent({ proposalId, voter: actor.ref, choice: 'yes', at: t }));
    return tally({ circleId, proposalId, enactor: actor?.ref });
  }

  async function vote({ circleId, proposalId, voter, choice }) {
    if (choice !== 'yes' && choice !== 'no') return { ok: false, reason: 'bad-choice' };
    await appendEvent(circleId, voteEvent({ proposalId, voter, choice, at: now() }));
    return tally({ circleId, proposalId, enactor: voter });
  }

  // The admin past-deadline valve (escape-hatch b): force a still-pending member-vote.
  async function override({ circleId, proposalId, actor = null }) {
    const ctx = await getContext(circleId);
    const fold = foldGovernance(ctx.events, { policy: ctx.policy, members: ctx.members, actor, now: now(), disputed: ctx.disputed, kept: ctx.kept });
    const p = (fold.proposals ?? []).find((x) => x.proposalId === proposalId);
    if (!p || p.closed) return { ok: false, reason: 'no-open-proposal' };
    const d = resolveGovernance({
      action: p.action, policy: ctx.policy, actor, members: ctx.members, votes: p.votes,
      deadline: p.deadline, now: now(), override: true, seed: p.seed, subject: p.subject, by: p.by,
    });
    if (d.status !== DECISION_STATUS.APPROVED) return { ok: false, status: d.status, reason: d.reason };
    const { ok, result } = await enactAndClose(circleId, p, actor?.ref, countedOf(ctx));
    return { ok, status: ok ? DECISION_STATUS.APPROVED : DECISION_STATUS.REJECTED, proposalId, reason: 'admin-override', result };
  }

  return { propose, vote, override, tally };
}
