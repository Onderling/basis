/**
 * basis v2 — report host (Phase 4 §8, Wave C).
 *
 * Binds the report model to the log + the governance handle. A member FILES a report; an
 * admin LISTS the open reports (the member↔admin lane), then DISMISSES or ACTS. Acting on a
 * **member** target routes through the governance `removeMember` decision-class (any-admin
 * bans immediately; a member-vote circle opens a vote) — reusing L4, never a bespoke ban.
 * Acting on a post/message closes the report `actioned`; the shell wires the item removal.
 *
 * VISIBILITY (2026-07-26, story 3.6). `list` is VIEWER-SCOPED: an admin sees every report, anyone else sees
 * only the ones they filed themselves. Until this change `list` returned every report to every caller and the
 * only barrier was an `if (isAdmin)` in each shell — presentation, not access control — so a member's device
 * would hand over the reporter's identity and the free-text reason about them on request. The fan is now
 * admin-only too (see `governanceAppWiring`), which stops the payload arriving; this is the second layer, so
 * a report that reaches a device anyway (an admin demoted after delivery, a replayed log) still is not served.
 */
import { selfRefIn } from './selfRef.js';
import { reportEvent, resolveReportEvent, foldReports, REPORT_STATUS } from './reportModel.js';
import { reportAboutOf } from './reportLane.js';

/**
 * @param {object} deps
 * @param {(circleId:string)=>Promise<Array<object>>} deps.readReportEvents
 * @param {(circleId:string, event:object)=>Promise<*>} deps.appendReportEvent
 * @param {{propose:Function}} deps.governance   the governance handle (for member bans)
 * @param {(circleId:string, targetType:string, targetRef:string)=>Promise<*>} [deps.removeReported]
 *   remove the reported post/message (the shell's delete op); called when an admin ACTS on one.
 * @param {()=>string} deps.newReportId
 * @param {string|((circleId: string) => string|null)} deps.localActorRef  this device's ref — or its self per circle (personas)
 * @param {()=>number} [deps.now]
 */
export function makeCircleReports({ readReportEvents, appendReportEvent, governance = null, removeReported = null, newReportId, localActorRef, now = () => 0, isAdmin = null, hasReader = null }) {
  const actorIn = selfRefIn(localActorRef);   // in each circle, the self this device is there
  /** May THIS device's user see everyone's reports? Absent an `isAdmin` seam, assume not (deny-by-default). */
  async function viewerIsAdmin(circleId) {
    if (typeof isAdmin !== 'function') return false;
    try { return !!(await isAdmin(circleId)); } catch { return false; }
  }

  /**
   * The reports this viewer may see. Admin ⇒ all; anyone else ⇒ only their own.
   * `{ scope: 'all' | 'own' }` is returned so a surface can say WHY a list is short rather than implying
   * the circle is quiet.
   */
  async function list(circleId) {
    const events = await readReportEvents(circleId);
    const folded = foldReports(Array.isArray(events) ? events : []);
    if (await viewerIsAdmin(circleId)) {
      // an admin sees every report but one about themselves: that one is for the other admins (reportLane's readers)
      const notMine = (rs) => (Array.isArray(rs) ? rs.filter((r) => !(r && r.about && r.about === actorIn(circleId))) : []);
      const open = notMine(folded.open);
      return { ...folded, open, resolved: notMine(folded.resolved), openCount: open.length, scope: 'all' };
    }
    const mine = (rs) => (Array.isArray(rs) ? rs.filter((r) => r && r.by === actorIn(circleId)) : []);
    const open = mine(folded.open);
    return { ...folded, open, resolved: mine(folded.resolved), openCount: open.length, scope: 'own' };
  }

  /** The UNFILTERED fold — for the code paths that act on a report the viewer is entitled to act on.
   *  Kept private: `act`/`dismiss` are already admin affordances in the shells, and scoping them through
   *  `list` would make an admin unable to act on a report they can plainly see. */
  async function listAll(circleId) {
    const events = await readReportEvents(circleId);
    return foldReports(Array.isArray(events) ? events : []);
  }

  /**
   * Can a report about this member reach anyone: is there an admin besides them? Asked before the reason is asked, so
   * the person hears it first; `file` asks again. `{ok: false, reason: 'no-reader'}`: the only admin is the one reported.
   */
  async function reaches({ circleId, targetType, targetRef = null, about = null }) {
    if (typeof hasReader !== 'function') return { ok: true };
    const who = reportAboutOf({ targetType, targetRef, about });
    let ok = true;
    try { ok = !!(await hasReader(circleId, who)); } catch { ok = true; }
    return ok ? { ok: true } : { ok: false, reason: 'no-reader' };
  }

  async function file({ circleId, targetType, targetRef, targetLabel = null, reason = '', about = null }) {
    const can = await reaches({ circleId, targetType, targetRef, about });
    if (!can.ok) return can;   // nobody but the member reported could read it: nothing is sent
    const reportId = newReportId();
    await appendReportEvent(circleId, reportEvent({ reportId, targetType, targetRef, targetLabel, reason, by: actorIn(circleId), about: reportAboutOf({ targetType, targetRef, about }), at: now() }));
    return { ok: true, reportId };
  }

  async function dismiss({ circleId, reportId }) {
    await appendReportEvent(circleId, resolveReportEvent({ reportId, outcome: REPORT_STATUS.DISMISSED, by: actorIn(circleId), at: now() }));
    return { ok: true, status: REPORT_STATUS.DISMISSED };
  }

  async function act({ circleId, reportId }) {
    const { open } = await listAll(circleId);
    const r = open.find((x) => x.reportId === reportId);
    if (!r) return { ok: false, reason: 'no-open-report' };
    // A member target → the governance removeMember class decides the ban. A post/message
    // target → remove the reported item (the injected shell op), then close it actioned.
    let governanceResult = null;
    let removed = null;
    if (r.targetType === 'member' && governance && typeof governance.propose === 'function') {
      governanceResult = await governance.propose({ circleId, action: 'removeMember', subject: r.targetRef, actor: { ref: actorIn(circleId) } });
    } else if ((r.targetType === 'post' || r.targetType === 'message') && typeof removeReported === 'function') {
      try { removed = await removeReported(circleId, r.targetType, r.targetRef); } catch { removed = { ok: false }; }
    }
    await appendReportEvent(circleId, resolveReportEvent({ reportId, outcome: REPORT_STATUS.ACTIONED, by: actorIn(circleId), at: now() }));
    return { ok: true, status: REPORT_STATUS.ACTIONED, governance: governanceResult, removed };
  }

  return { list, reaches, file, dismiss, act };
}
