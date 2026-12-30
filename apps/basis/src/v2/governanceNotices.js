/**
 * Governance notices as RENDERED projections — the same door membership notices use (2-TER).
 *
 * "A decision opened" used to be an in-app nudge APPENDED to the log by each shell's peer handler
 * (`gov-notif-…`, `type: 'notification'`, written twice). The proposal statement is already on the log;
 * the conversation renders the line from it. Nothing is written, so nothing can be said twice, and a
 * catch-up shows the line the moment the statement lands. `type: 'notification'` keeps its real job —
 * app-level things routed to threads (a calendar invite, a shared file).
 */
import { GOVERNANCE_KIND, GOV_EVENT } from './governanceLog.js';
import { removalNotice } from './removalNotice.js';

export const GOVERNANCE_NOTICE_KEYS = Object.freeze({
  decisionOpened: 'circle.governance.notify_vote_opened',
  // the same notice (one setting switches both), to the person a removal is about: it asks them nothing
  aboutYou: 'circle.governance.notify_about_you',
});

/**
 * THE LINE IS A WAY IN (L887, 2026-11-14): its one button opens the circle's Decisions screen, the same target as the
 * circle menu's entry (each shell routes this action to the screen its menu opens). A decision that has closed since is
 * on that screen too, in its settled list, so the button stays.
 */
export const GOVERNANCE_OPEN_ACTION = 'open:governance';
// both keys a shell reads a bubble button by (web routes `action`, the phone `id`): the same value
const OPEN_BUTTON = Object.freeze({ id: GOVERNANCE_OPEN_ACTION, action: GOVERNANCE_OPEN_ACTION, labelKey: 'circle.governance.open_from_notice' });

/** The decision a governance entry opens: the statement's subject, or the legacy flat id. */
const decisionOf = (payload) => payload?.body?.subject ?? payload?.proposalId ?? null;

/** What one governance entry means to THIS viewer, or null. Signed statements and the legacy flat shape. */
export function governanceNoticeFor(payload, { viewerId } = {}) {
  if (!payload || typeof payload !== 'object') return null;
  const body = payload.body && typeof payload.body === 'object' ? payload.body : null;
  const kind = body ? body.kind : payload.event;
  if (kind !== GOV_EVENT.PROPOSE) return null;
  const inner = body ? (body.payload ?? {}) : payload;
  const proposer = body ? (inner.authorRef ?? body.author ?? null) : (payload.by ?? null);
  if (viewerId && proposer === viewerId) return null;          // you opened it — you know
  const action = typeof inner.action === 'string' ? inner.action : null;
  if (!action) return null;
  const aboutYou = action === 'removeMember' && !!viewerId && inner.subject === viewerId;
  return { notice: 'decisionOpened', action, ...(aboutYou ? { aboutYou } : {}) };
}

/**
 * The governance lines a conversation shows, projected from the log — bot rows keyed by the entry id.
 * ONLY WHILE THE DECISION IS OPEN: a statement carries no time, so the log dates it when it lands, and a device that
 * catches up on an old decision would ask today for a vote that is over.
 * @param {Iterable<string>|null} [a.openDecisions]   the ids still open (openDecisions.js); null = not known yet: no line
 * Nobody who is out of the circle is asked: their removal may never close on their own device (its close is fanned after
 * they are out), and they have no vote. The member list says it, the one the removal notice reads.
 * @param {Array<object>|null} [a.members]   the roster rows; absent or empty = not known, says nothing about anybody
 * @param {(notice:string)=>boolean} [a.wants]   the per-kind setting; absent = show all
 */
export function governanceNoticeRows({ events = [], circleId, viewerId, t, wants = null, openDecisions = null, members = null } = {}) {
  if (typeof t !== 'function' || typeof circleId !== 'string' || !circleId || typeof viewerId !== 'string' || !viewerId) return [];
  if (removalNotice({ members, myRef: viewerId })) return [];
  const open = new Set(openDecisions ?? []);
  const out = [];
  for (const e of events ?? []) {
    if (!e || typeof e !== 'object' || e.type !== GOVERNANCE_KIND) continue;
    if ((e.circleId ?? e.payload?.circleId) !== circleId) continue;
    if (!open.has(decisionOf(e.payload))) continue;
    const hit = governanceNoticeFor(e.payload, { viewerId });
    if (!hit) continue;
    if (typeof wants === 'function' && !wants(hit.notice)) continue;
    const text = t(GOVERNANCE_NOTICE_KEYS[hit.aboutYou ? 'aboutYou' : hit.notice], { action: t(`circle.governance.action.${hit.action}`) });
    const id = `notice:${e.id}`;
    const ts = typeof e.ts === 'number' ? e.ts : 0;
    out.push({
      id, ts, app: 'basis', type: 'chat-message', actor: 'bot', circleId, circleName: null,
      event: { id, ts, app: 'basis', type: 'chat-message', actor: 'bot',
        payload: { circleId, kind: 'chat-message', scope: 'self', text, notice: hit.notice, buttons: [{ ...OPEN_BUTTON }] } },
    });
  }
  return out;
}
