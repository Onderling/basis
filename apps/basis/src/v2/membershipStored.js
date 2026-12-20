/**
 * A MEMBERSHIP STATEMENT STORED ON THIS DEVICE, whichever way it came. What follows from it (the roster read again, who may
 * speak recorded again, who this person shares a circle with) is the lane table's `membershipLanded` (circleLanes.js),
 * which runs it when a fan or a catch-up brings something NEW. A repeated answer brings nothing and runs nothing: with 20
 * members each answer built the roster again for every statement it repeated.
 *
 * So the ways that store one outside that table say it here: a statement this device signs, one that came on a redeem
 * reply, with an address or from a sibling's leave, and a history read back from the pod. Until 2026-12-19 they said
 * nothing, and the next repeated answer made up for it.
 */
import { MEMBERSHIP_LANE } from './membershipManifest.js';
import { GOVERNANCE_LANE } from './governanceManifest.js';

export function createMembershipStored() {
  let reaction = null;
  /** @param {{ shell?: boolean }} [o]  `shell: false`: the shell's own addition is left out (its own act: it repaints itself) */
  const changed = (circleId, o) => {
    if (typeof circleId !== 'string' || !circleId) return;
    try { reaction?.(circleId, o); } catch { /* what follows never breaks the storing */ }
  };
  return {
    /** The lane table hands its reaction here; a composition without one keeps none. */
    setReaction: (fn) => { reaction = typeof fn === 'function' ? fn : null; },
    changed,
    /** Let a statement in through the rail's full gate, and say it when it was new here. */
    ingest: async (rail, circleId, statement) => {
      const r = await rail?.ingest?.(circleId, statement);
      if (r?.ok && !r.existed) changed(circleId);
      return r;
    },
    /** A history was read back into the log: every circle it brought membership statements or votes for, once. */
    historyLanded: (eventLog, ids) => {
      const circles = new Set();
      for (const e of eventLog?.query?.({}) ?? []) if ((e?.type === MEMBERSHIP_LANE || e?.type === GOVERNANCE_LANE) && ids?.has?.(e.id)) circles.add(e.circleId);
      for (const c of circles) changed(c);
    },
  };
}
